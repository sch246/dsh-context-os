/** Three-state streaming handoff & deduplication engine between ContextOS chain and live native ChatSnapshot. */
import { defaultHostUtils, type ChatExtensionHostKit, type ChatNode } from './host-kit.tsx'
import type { ChatSnapshot, TurnNavigationItem } from './host-kit.tsx'
import type { ChainNodeView, CommitReceipt, ContextNodeOrigin } from './types.ts'

export type ReconciledFlowItem =
  | {
      readonly kind: 'committed'
      readonly occurrenceKey: string
      readonly topIndex: number
      readonly node: ChainNodeView
    }
  | {
      readonly kind: 'live-native'
      readonly occurrenceKey: string
      readonly chatNodeKey: string
      readonly chatNode: ChatNode
    }

export interface ReconcileContextFlowInput {
  readonly chain: readonly ChainNodeView[]
  readonly chatSnapshot: ChatSnapshot
  readonly running: boolean
  readonly recentCommits?: readonly CommitReceipt[] | undefined
  /**
   * Authoritative active-branch running turn from `workspaceState.rawProjection.activeRunningTurn`.
   * - `number`: this active branch owns the running turn with this number.
   * - `null`: no owned tracker; when runningState is absent, preserves legacy foreign-branch isolation.
   * - `undefined`: projection unavailable (transitional / legacy fallback to latest turn when running).
   */
  readonly activeRunningTurn?: number | null | undefined
  readonly runningState?: 'idle' | 'active' | 'foreign' | undefined
  readonly settlingTurn?: number | null | undefined
}

export interface VisibleScrollOrder {
  readonly order: readonly string[]
  readonly lastKey: string | null
  readonly lastIsUser: boolean
  readonly turns: readonly TurnNavigationItem[]
  /** Top-level occurrenceKey -> resolved turn number matching `turns` (for `data-chat-turn` reading anchors). */
  readonly turnByOccurrenceKey: ReadonlyMap<string, number>
}

const MAX_PREVIEW_LEN = 120

const DIAGNOSTIC_KINDS: ReadonlySet<ChatNode['kind']> = new Set([
  'model-retry',
  'turn-error',
  'turn-max-tokens',
])

const LIVE_TAIL_KINDS: ReadonlySet<ChatNode['kind']> = new Set([
  'user',
  'steering',
  'assistant-step',
  'tool-call',
  'turn-error',
  'turn-max-tokens',
  'model-retry',
])

interface CommittedCoverage {
  readonly messageIds: Set<string>
  readonly callIds: Set<string>
  readonly requestIds: Set<string>
  readonly attemptIds: Set<string>
  readonly assistantTurnSteps: Set<string>
  readonly userTurns: Set<number>
  readonly committedNodeKinds: Map<string, ChainNodeView['kind']>
  hasOrigin: boolean
  maxCommittedTurn: number | undefined
}

function recordTurn(coverage: CommittedCoverage, turn: number | undefined): void {
  if (turn === undefined) return
  if (coverage.maxCommittedTurn === undefined || turn > coverage.maxCommittedTurn) {
    coverage.maxCommittedTurn = turn
  }
}

function recordOrigin(
  coverage: CommittedCoverage,
  origin: ContextNodeOrigin | undefined,
  kind: ChainNodeView['kind'] | undefined,
): void {
  if (origin === undefined) return
  const hasAny =
    origin.messageId !== undefined
    || origin.requestId !== undefined
    || origin.attemptId !== undefined
    || (origin.callIds !== undefined && origin.callIds.length > 0)
    || origin.turn !== undefined
  if (hasAny) coverage.hasOrigin = true

  if (origin.messageId) coverage.messageIds.add(origin.messageId)
  if (origin.requestId) coverage.requestIds.add(origin.requestId)
  if (origin.attemptId) coverage.attemptIds.add(origin.attemptId)
  if (origin.callIds) {
    for (const id of origin.callIds) {
      if (id) coverage.callIds.add(id)
    }
  }
  recordTurn(coverage, origin.turn)

  if (origin.turn !== undefined) {
    if (kind === 'user') {
      coverage.userTurns.add(origin.turn)
    } else if (
      origin.step !== undefined
      && (
        kind === 'assistant'
        || kind === 'reasoning'
        || kind === 'tool-pair'
        || kind === 'tool-exchange'
        || kind === undefined
      )
    ) {
      // Only treat turn:step as assistant/reasoning/tool step coverage when not exclusively a user node.
      coverage.assistantTurnSteps.add(`${origin.turn}:${origin.step}`)
    }
  }
}

function walkChainCoverage(nodes: readonly ChainNodeView[], coverage: CommittedCoverage): void {
  for (const node of nodes) {
    coverage.committedNodeKinds.set(node.nodeId, node.kind)
    recordOrigin(coverage, node.origin, node.kind)
    const pairCallId = node.body.toolPair?.call.callId
    if (pairCallId) {
      coverage.callIds.add(pairCallId)
    }
    const calls = node.body.toolExchange?.calls
    if (calls !== undefined) {
      for (const call of calls) {
        if (call.callId) coverage.callIds.add(call.callId)
      }
    }
    if (node.children !== undefined && node.children.length > 0) {
      walkChainCoverage(node.children, coverage)
    }
  }
}

function buildCommittedCoverage(
  chain: readonly ChainNodeView[],
  recentCommits?: readonly CommitReceipt[],
): CommittedCoverage {
  const coverage: CommittedCoverage = {
    messageIds: new Set(),
    callIds: new Set(),
    requestIds: new Set(),
    attemptIds: new Set(),
    assistantTurnSteps: new Set(),
    userTurns: new Set(),
    committedNodeKinds: new Map(),
    hasOrigin: false,
    maxCommittedTurn: undefined,
  }
  walkChainCoverage(chain, coverage)
  if (recentCommits !== undefined) {
    for (const receipt of recentCommits) {
      // Only let receipts whose node actually lives on the active chain suppress live-tail rows,
      // preventing receipts from another branch from hiding uncommitted live rows on this branch.
      const kind = coverage.committedNodeKinds.get(receipt.nodeId)
      if (kind !== undefined) {
        recordOrigin(coverage, receipt.origin, kind)
      }
    }
  }
  return coverage
}

function readNodeTurn(node: ChatNode): number | undefined {
  if (node.location.kind === 'turn' || node.location.kind === 'step') {
    return node.location.turn.turn
  }
  if (node.kind === 'assistant-step') return node.data.turn
  if (node.kind === 'tool-call' && !('kind' in node.data.root)) return node.data.root.turn
  if (node.kind === 'turn-error' || node.kind === 'turn-max-tokens') return node.data.turn
  if (node.kind === 'model-retry') return node.data.current.turn
  return undefined
}

function readNodeStep(node: ChatNode): number | undefined {
  if (node.location.kind === 'step') return node.location.step.step
  if (node.kind === 'assistant-step') return node.data.step
  if (node.kind === 'tool-call' && !('kind' in node.data.root)) return node.data.root.step
  if (node.kind === 'turn-error' || node.kind === 'turn-max-tokens') return node.data.step
  if (node.kind === 'model-retry') return node.data.current.step
  return undefined
}

function readUserRpcId(source: unknown): string | undefined {
  if (typeof source !== 'object' || source === null) return undefined
  const rec = source as { kind?: unknown; rpcId?: unknown }
  return rec.kind === 'user' && typeof rec.rpcId === 'string' && rec.rpcId.length > 0
    ? rec.rpcId
    : undefined
}

function extractTextFromContentBlocks(content: readonly unknown[]): string {
  const parts: string[] = []
  for (const item of content) {
    if (typeof item === 'object' && item !== null) {
      const block = item as { type?: unknown; text?: unknown }
      if (block.type === 'text' && typeof block.text === 'string') {
        parts.push(block.text)
      }
    }
  }
  return parts.join('')
}

function findLatestTurn(chatSnapshot: ChatSnapshot): number | undefined {
  const fromTimeline = chatSnapshot.timeline.turnOrder.at(-1)
  if (fromTimeline !== undefined) return fromTimeline
  for (let i = chatSnapshot.order.length - 1; i >= 0; i -= 1) {
    const key = chatSnapshot.order[i]
    if (key === undefined) continue
    const node = chatSnapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined) continue
    const turn = readNodeTurn(node)
    if (turn !== undefined) return turn
  }
  return undefined
}

function deriveCommittedBaseKey(node: ChainNodeView): string {
  const foldId = node.foldId ?? node.fold?.foldId
  if (foldId) {
    return `fold:${foldId}`
  }
  if (node.kind === 'tool-pair') {
    const callId = node.body.toolPair?.call.callId ?? node.origin?.callIds?.[0]
    if (callId) return `origin:call:${callId}`
  }
  if (node.kind === 'tool-exchange') {
    const firstCallId = node.body.toolExchange?.calls[0]?.callId ?? node.origin?.callIds?.[0]
    if (firstCallId) return `origin:call:${firstCallId}`
  }
  if (node.kind === 'reasoning') {
    if (node.origin?.turn !== undefined && node.origin.step !== undefined) {
      return `origin:reasoning:${node.origin.turn}:${node.origin.step}`
    }
    return `pl:${node.placementId ?? node.nodeId}`
  }
  if (node.kind === 'user' || node.kind === 'context') {
    if (node.origin?.messageId) return `origin:msg:${node.origin.messageId}`
    if (node.origin?.requestId) return `origin:req:${node.origin.requestId}`
  }
  if (node.kind === 'assistant') {
    if (node.origin?.turn !== undefined && node.origin.step !== undefined) {
      return `origin:step:${node.origin.turn}:${node.origin.step}`
    }
    if (node.origin?.messageId) return `origin:msg:${node.origin.messageId}`
    if (node.origin?.attemptId) return `origin:att:${node.origin.attemptId}`
    if (node.origin?.requestId) return `origin:req:${node.origin.requestId}`
  }
  return `pl:${node.placementId ?? node.nodeId}`
}

function deriveLiveBaseKey(chatNodeKey: string, chatNode: ChatNode): string {
  if (chatNode.kind === 'tool-call') {
    return `origin:call:${chatNode.data.root.callId}`
  }
  if (chatNode.kind === 'user' || chatNode.kind === 'steering') {
    if (chatNode.data.messageId) return `origin:msg:${chatNode.data.messageId}`
    const rpcId = readUserRpcId(chatNode.data.source)
    if (rpcId) return `origin:req:${rpcId}`
    return `live:${chatNodeKey}`
  }
  if (chatNode.kind === 'assistant-step') {
    return `origin:step:${chatNode.data.turn}:${chatNode.data.step}`
  }
  return `live:${chatNodeKey}`
}

function allocateUniqueKey(baseKey: string, fallbackSuffix: string, usedKeys: Set<string>): string {
  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey)
    return baseKey
  }
  let candidate = `${baseKey}#${fallbackSuffix}`
  let counter = 2
  while (usedKeys.has(candidate)) {
    candidate = `${baseKey}#${fallbackSuffix}:${counter}`
    counter += 1
  }
  usedKeys.add(candidate)
  return candidate
}

function isLiveNodeCovered(
  chatNode: ChatNode,
  coverage: CommittedCoverage,
  maxCommittedSeq: number | undefined,
  lastCommittedUserText: string | undefined,
  running: boolean,
  utils: ChatExtensionHostKit['utils'],
): boolean {
  switch (chatNode.kind) {
    case 'user':
    case 'steering': {
      const messageId = chatNode.data.messageId
      if (messageId && coverage.messageIds.has(messageId)) return true
      const rpcId = readUserRpcId(chatNode.data.source)
      if (rpcId && coverage.requestIds.has(rpcId)) return true
      const turn = readNodeTurn(chatNode)
      if (turn !== undefined && coverage.userTurns.has(turn) && chatNode.kind === 'user') {
        return true
      }
      if (maxCommittedSeq !== undefined && chatNode.anchorSeq <= maxCommittedSeq) {
        return true
      }
      // Legacy fallback when a running session starts on an older graph without origin metadata.
      if (!coverage.hasOrigin && running && lastCommittedUserText !== undefined) {
        const liveText = extractTextFromContentBlocks(chatNode.data.content)
        if (liveText.length > 0 && liveText === lastCommittedUserText) return true
      }
      return false
    }
    case 'assistant-step': {
      const messageId = chatNode.data.finalNode?.messageId
      if (messageId && coverage.messageIds.has(messageId)) return true
      // Never hide a still-streaming assistant-step solely because a turn:step match exists
      if (chatNode.data.status === 'running') return false
      const turnStepKey = `${chatNode.data.turn}:${chatNode.data.step}`
      if (coverage.assistantTurnSteps.has(turnStepKey)) return true
      if (maxCommittedSeq !== undefined && chatNode.anchorSeq <= maxCommittedSeq) {
        return true
      }
      return false
    }
    case 'tool-call': {
      const callId = chatNode.data.root.callId
      if (callId && coverage.callIds.has(callId)) return true
      if (!utils.isRunningTool(chatNode.data.root)) {
        const turn = readNodeTurn(chatNode)
        const step = readNodeStep(chatNode)
        if (turn !== undefined && step !== undefined && coverage.assistantTurnSteps.has(`${turn}:${step}`)) {
          return true
        }
        if (maxCommittedSeq !== undefined && chatNode.anchorSeq <= maxCommittedSeq) {
          return true
        }
      }
      return false
    }
    case 'turn-error':
    case 'turn-max-tokens':
    case 'model-retry': {
      // Runtime diagnostic nodes never enter the ContextOS graph; visibility is governed by branch turn ownership.
      return false
    }
    default:
      return true
  }
}

function computeMaxCommittedSeq(
  chatSnapshot: ChatSnapshot,
  coverage: CommittedCoverage,
): number | undefined {
  let maxSeq: number | undefined
  const record = (seq: number): void => {
    if (maxSeq === undefined || seq > maxSeq) maxSeq = seq
  }
  for (const key of chatSnapshot.order) {
    const node = chatSnapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined) continue
    if (node.kind === 'user' || node.kind === 'steering') {
      const rpcId = readUserRpcId(node.data.source)
      if ((node.data.messageId && coverage.messageIds.has(node.data.messageId))
        || (rpcId && coverage.requestIds.has(rpcId))) {
        record(node.anchorSeq)
      }
    } else if (node.kind === 'assistant-step') {
      const turnStep = `${node.data.turn}:${node.data.step}`
      if ((node.data.finalNode?.messageId && coverage.messageIds.has(node.data.finalNode.messageId))
        || coverage.assistantTurnSteps.has(turnStep)) {
        record(node.anchorSeq)
      }
    } else if (node.kind === 'tool-call') {
      if (coverage.callIds.has(node.data.root.callId)) {
        record(node.anchorSeq)
      }
    }
  }
  return maxSeq
}

function findLastCommittedUserText(chain: readonly ChainNodeView[]): string | undefined {
  for (let i = chain.length - 1; i >= 0; i -= 1) {
    const node = chain[i]
    if (node === undefined) continue
    if (node.kind === 'user') return node.effectiveText ?? node.body.text ?? ''
    if (node.children !== undefined) {
      const nested = findLastCommittedUserText(node.children)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}

function hasLiveRunningNodesInTurn(chatSnapshot: ChatSnapshot, targetTurn: number, utils: ChatExtensionHostKit['utils']): boolean {
  const keys = chatSnapshot.locations.getTurn(targetTurn)
  const scanKeys = keys.length > 0 ? keys : chatSnapshot.order
  for (const key of scanKeys) {
    const node = chatSnapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined || node.visibility !== 'visible') continue
    if (readNodeTurn(node) !== targetTurn) continue
    if (node.kind === 'assistant-step' && node.data.status === 'running') return true
    if (node.kind === 'tool-call' && utils.isRunningTool(node.data.root)) return true
    if (node.kind === 'model-retry' && node.data.current.retryState === 'scheduled') return true
  }
  return false
}

function collectTurnsInChainNode(node: ChainNodeView, out: Set<number>): void {
  if (node.origin?.turn !== undefined) out.add(node.origin.turn)
  if (node.autoGroup?.turn !== undefined) out.add(node.autoGroup.turn)
  if (node.children !== undefined) {
    for (const child of node.children) {
      collectTurnsInChainNode(child, out)
    }
  }
}

interface SnapshotTurnOwnership {
  readonly hasUser: boolean
  readonly hasUserIdentity: boolean
  readonly userMatchesCoverage: boolean
  readonly anyNodeMatchesCoverage: boolean
}

function collectSnapshotTurnOwnership(
  chatSnapshot: ChatSnapshot,
  coverage: CommittedCoverage,
): Map<number, SnapshotTurnOwnership> {
  const byTurn = new Map<number, {
    hasUser: boolean
    hasUserIdentity: boolean
    userMatchesCoverage: boolean
    anyNodeMatchesCoverage: boolean
  }>()
  const ensure = (turn: number) => {
    let entry = byTurn.get(turn)
    if (entry === undefined) {
      entry = { hasUser: false, hasUserIdentity: false, userMatchesCoverage: false, anyNodeMatchesCoverage: false }
      byTurn.set(turn, entry)
    }
    return entry
  }

  for (const key of chatSnapshot.order) {
    const node = chatSnapshot.nodes.get(key) as ChatNode | undefined
    if (node === undefined) continue
    const turn = readNodeTurn(node)
    if (turn === undefined) continue
    if (node.kind === 'user') {
      const entry = ensure(turn)
      entry.hasUser = true
      const messageId = node.data.messageId
      const rpcId = readUserRpcId(node.data.source)
      if (messageId || rpcId) {
        entry.hasUserIdentity = true
        if ((messageId && coverage.messageIds.has(messageId)) || (rpcId && coverage.requestIds.has(rpcId))) {
          entry.userMatchesCoverage = true
          entry.anyNodeMatchesCoverage = true
        }
      } else if (coverage.userTurns.has(turn)) {
        entry.userMatchesCoverage = true
        entry.anyNodeMatchesCoverage = true
      }
    } else if (node.kind === 'assistant-step') {
      const mid = node.data.finalNode?.messageId
      if (mid && coverage.messageIds.has(mid)) {
        ensure(turn).anyNodeMatchesCoverage = true
      }
    } else if (node.kind === 'tool-call') {
      if (coverage.callIds.has(node.data.root.callId)) {
        ensure(turn).anyNodeMatchesCoverage = true
      }
    }
  }
  return byTurn
}

function doesTurnBelongToActiveChain(
  turn: number,
  lastCommittedIndexByTurn: ReadonlyMap<number, number>,
  turnOwnership: ReadonlyMap<number, SnapshotTurnOwnership>,
  coverage: CommittedCoverage,
): boolean {
  if (!lastCommittedIndexByTurn.has(turn)) return false
  const info = turnOwnership.get(turn)
  if (info?.anyNodeMatchesCoverage) return true
  if (info?.hasUser && info.hasUserIdentity && (coverage.messageIds.size > 0 || coverage.requestIds.size > 0)) {
    return info.userMatchesCoverage
  }
  return true
}

export function reconcileContextFlowItems({
  chain,
  chatSnapshot,
  running,
  recentCommits,
  activeRunningTurn,
  runningState,
  settlingTurn,
}: ReconcileContextFlowInput, utils: ChatExtensionHostKit['utils'] = defaultHostUtils): readonly ReconciledFlowItem[] {
  const coverage = buildCommittedCoverage(chain, recentCommits)
  const usedKeys = new Set<string>()
  const emittedChatNodeKeys = new Set<string>()

  // Map each turn present on the active branch chain to its last top-level committed index.
  const lastCommittedIndexByTurn = new Map<number, number>()
  for (let topIndex = 0; topIndex < chain.length; topIndex += 1) {
    const node = chain[topIndex]
    if (node === undefined) continue
    const nodeTurns = new Set<number>()
    collectTurnsInChainNode(node, nodeTurns)
    for (const t of nodeTurns) {
      lastCommittedIndexByTurn.set(t, topIndex)
    }
  }

  const latestTurn = findLatestTurn(chatSnapshot)
  const latestTurnState = latestTurn !== undefined ? chatSnapshot.timeline.turns.get(latestTurn) : undefined
  const latestTurnOpen = latestTurnState?.status === 'open'
  const latestTurnHasRunningNode = latestTurn !== undefined && hasLiveRunningNodesInTurn(chatSnapshot, latestTurn, utils)

  const hasAuthoritativeBranchRunning = runningState !== undefined || activeRunningTurn !== undefined
  const foreignRunning = runningState === 'foreign'
    || (runningState === undefined && activeRunningTurn === null)
  const turnOwnership = collectSnapshotTurnOwnership(chatSnapshot, coverage)
  const latestInfo = latestTurn !== undefined ? turnOwnership.get(latestTurn) : undefined
  const knownForeignClosedTurn = !latestTurnOpen && !latestTurnHasRunningNode
    && chain.length > 0 && latestInfo?.hasUser === true && !latestInfo.anyNodeMatchesCoverage
  const branchRunning = running && !foreignRunning
    && !(runningState === 'idle' && knownForeignClosedTurn)
  const settling = !running && !foreignRunning && settlingTurn != null
  const targetLiveTurn: number | undefined = foreignRunning
    ? undefined
    : settling
      ? settlingTurn
      : runningState === 'idle'
        ? (branchRunning ? latestTurn : undefined)
        : hasAuthoritativeBranchRunning
          ? (branchRunning ? activeRunningTurn ?? latestTurn : undefined)
          : latestTurn
  const targetTurnOpen = targetLiveTurn !== undefined
    && chatSnapshot.timeline.turns.get(targetLiveTurn)?.status === 'open'
  const hasRunningNode = targetLiveTurn !== undefined && hasLiveRunningNodesInTurn(chatSnapshot, targetLiveTurn, utils)
  const holdingSettledTurn = settling && targetLiveTurn === settlingTurn

  // Collect runtime diagnostic nodes (model-retry, turn-error, turn-max-tokens) belonging to this branch.
  // They never enter the ContextOS graph, so they must survive turn closure and reload.
  const diagnosticsAfterTopIndex = new Map<number, Array<{ readonly chatNodeKey: string; readonly chatNode: ChatNode }>>()
  const tailDiagnostics: Array<{ readonly chatNodeKey: string; readonly chatNode: ChatNode }> = []

  for (const chatNodeKey of chatSnapshot.order) {
    const chatNode = chatSnapshot.nodes.get(chatNodeKey) as ChatNode | undefined
    if (chatNode === undefined || chatNode.visibility !== 'visible') continue
    if (!DIAGNOSTIC_KINDS.has(chatNode.kind)) continue
    const turn = readNodeTurn(chatNode)
    if (turn !== undefined && doesTurnBelongToActiveChain(turn, lastCommittedIndexByTurn, turnOwnership, coverage)) {
      const anchorIdx = lastCommittedIndexByTurn.get(turn)!
      let bucket = diagnosticsAfterTopIndex.get(anchorIdx)
      if (bucket === undefined) {
        bucket = []
        diagnosticsAfterTopIndex.set(anchorIdx, bucket)
      }
      bucket.push({ chatNodeKey, chatNode })
      emittedChatNodeKeys.add(chatNodeKey)
      continue
    }
    // Live diagnostic for an active running turn owned by THIS branch before its first commit:
    if (
      hasAuthoritativeBranchRunning
      && branchRunning
      && targetLiveTurn !== undefined
      && turn === targetLiveTurn
      && !lastCommittedIndexByTurn.has(targetLiveTurn)
    ) {
      tailDiagnostics.push({ chatNodeKey, chatNode })
      emittedChatNodeKeys.add(chatNodeKey)
      continue
    }
    // Never pull running/open diagnostics from a foreign running branch when backend says activeRunningTurn === null.
    if (hasAuthoritativeBranchRunning && (running || latestTurnOpen || latestTurnHasRunningNode)) {
      continue
    }
    // Latest turn that failed/retried before committing any node to the chain (e.g. branch regeneration or empty chain):
    // show at tail unless it clearly belongs to a foreign branch (has a user message absent from this chain while idle).
    if (latestTurn !== undefined && turn === latestTurn && !lastCommittedIndexByTurn.has(latestTurn)) {
      const latestInfo = turnOwnership.get(latestTurn)
      const isForeignClosedBranch =
        !branchRunning
        && !latestTurnOpen
        && !latestTurnHasRunningNode
        && chain.length > 0
        && latestInfo?.hasUser === true
        && !latestInfo.anyNodeMatchesCoverage
      const atOrAfterChainTip = coverage.maxCommittedTurn === undefined || latestTurn >= coverage.maxCommittedTurn
      if (!isForeignClosedBranch && atOrAfterChainTip) {
        tailDiagnostics.push({ chatNodeKey, chatNode })
        emittedChatNodeKeys.add(chatNodeKey)
      }
    }
  }

  const items: ReconciledFlowItem[] = []
  for (let topIndex = 0; topIndex < chain.length; topIndex += 1) {
    const node = chain[topIndex]
    if (node === undefined) continue
    const baseKey = deriveCommittedBaseKey(node)
    const fallbackSuffix = node.foldId ?? node.fold?.foldId ?? node.placementId ?? `${node.nodeId}:${topIndex}`
    const occurrenceKey = allocateUniqueKey(baseKey, fallbackSuffix, usedKeys)
    items.push({
      kind: 'committed',
      occurrenceKey,
      topIndex,
      node,
    })
    const bucket = diagnosticsAfterTopIndex.get(topIndex)
    if (bucket !== undefined) {
      for (const diag of bucket) {
        const diagBaseKey = deriveLiveBaseKey(diag.chatNodeKey, diag.chatNode)
        const diagOccKey = allocateUniqueKey(diagBaseKey, diag.chatNodeKey, usedKeys)
        items.push({
          kind: 'live-native',
          occurrenceKey: diagOccKey,
          chatNodeKey: diag.chatNodeKey,
          chatNode: diag.chatNode,
        })
      }
    }
  }

  const appendTailDiagnostics = (): void => {
    for (const diag of tailDiagnostics) {
      const diagBaseKey = deriveLiveBaseKey(diag.chatNodeKey, diag.chatNode)
      const diagOccKey = allocateUniqueKey(diagBaseKey, diag.chatNodeKey, usedKeys)
      items.push({
        kind: 'live-native',
        occurrenceKey: diagOccKey,
        chatNodeKey: diag.chatNodeKey,
        chatNode: diag.chatNode,
      })
    }
  }

  if (targetLiveTurn === undefined) {
    appendTailDiagnostics()
    return items
  }

  const hasNewerTurn = coverage.maxCommittedTurn !== undefined && targetLiveTurn > coverage.maxCommittedTurn
  const hasReceipt = recentCommits !== undefined && recentCommits.length > 0

  // When the session is completely idle and the target turn is closed with no running nodes,
  // ContextOS's active branch chain is the single source of truth for conversation content —
  // never append closed user/assistant/tool nodes from another historical branch whose turn number is higher.
  if (!branchRunning && !targetTurnOpen && !hasRunningNode && !holdingSettledTurn) {
    if (chain.length > 0) {
      appendTailDiagnostics()
      return items
    }
    if (!coverage.hasOrigin && !hasReceipt) {
      appendTailDiagnostics()
      return items
    }
  }

  const shouldScanLatestTurn =
    holdingSettledTurn
    || branchRunning
    || targetTurnOpen
    || hasRunningNode
    || (!hasAuthoritativeBranchRunning && (
      hasNewerTurn
      || (coverage.hasOrigin && targetLiveTurn >= (coverage.maxCommittedTurn ?? 0))
    ))

  if (!shouldScanLatestTurn) {
    appendTailDiagnostics()
    return items
  }

  const maxCommittedSeq = computeMaxCommittedSeq(chatSnapshot, coverage)
  const lastCommittedUserText = coverage.hasOrigin ? undefined : findLastCommittedUserText(chain)

  for (const chatNodeKey of chatSnapshot.order) {
    if (emittedChatNodeKeys.has(chatNodeKey)) continue
    const chatNode = chatSnapshot.nodes.get(chatNodeKey) as ChatNode | undefined
    if (chatNode === undefined || chatNode.visibility !== 'visible') continue
    if (!LIVE_TAIL_KINDS.has(chatNode.kind)) continue

    const turn = readNodeTurn(chatNode)
    // Only inspect the active running turn owned by this branch to avoid pulling foreign/historical turns into the tail.
    if (turn !== undefined && turn !== targetLiveTurn) continue
    if (turn === undefined && !branchRunning && !targetTurnOpen) continue

    if (isLiveNodeCovered(chatNode, coverage, maxCommittedSeq, lastCommittedUserText, branchRunning, utils)) {
      continue
    }

    const baseKey = deriveLiveBaseKey(chatNodeKey, chatNode)
    const occurrenceKey = allocateUniqueKey(baseKey, chatNodeKey, usedKeys)
    items.push({
      kind: 'live-native',
      occurrenceKey,
      chatNodeKey,
      chatNode,
    })
  }

  appendTailDiagnostics()
  return items
}

function truncatePreview(text: string): string {
  const collapsed = text.replace(/\s+/gu, ' ').trim()
  if (collapsed.length <= MAX_PREVIEW_LEN) return collapsed
  return `${collapsed.slice(0, MAX_PREVIEW_LEN - 1)}…`
}

function committedNodeTurn(node: ChainNodeView): number | undefined {
  if (node.origin?.turn !== undefined) return node.origin.turn
  if (node.autoGroup?.turn !== undefined) return node.autoGroup.turn
  if (node.children !== undefined) {
    for (const child of node.children) {
      const nested = committedNodeTurn(child)
      if (nested !== undefined) return nested
    }
  }
  return undefined
}

function committedNodePreview(node: ChainNodeView): string {
  if (node.kind === 'tool-exchange') {
    const text = node.body.toolExchange?.assistantText ?? node.effectiveText ?? node.body.text ?? ''
    return truncatePreview(text)
  }
  if (node.kind === 'tool-pair') {
    return truncatePreview(node.body.toolPair?.call.name ?? node.title)
  }
  if (node.kind === 'reasoning') {
    return truncatePreview(node.effectiveText ?? node.body.text ?? node.body.reasoning ?? node.title)
  }
  return truncatePreview(node.effectiveText ?? node.body.text ?? node.title)
}

function extractContainerTurnPreview(node: ChainNodeView): { prompt: string; response: string } {
  let prompt = ''
  let response = ''
  const walk = (children: readonly ChainNodeView[]): void => {
    for (const child of children) {
      if (child.kind === 'user' && prompt === '') {
        prompt = committedNodePreview(child)
      } else if (child.kind === 'assistant' || child.kind === 'tool-exchange') {
        const preview = committedNodePreview(child)
        if (preview.length > 0) response = preview
      } else if (child.children !== undefined && child.children.length > 0) {
        walk(child.children)
      }
    }
  }
  if (node.children !== undefined && node.children.length > 0) {
    walk(node.children)
  }
  return { prompt, response }
}

function liveNodePreview(chatNode: ChatNode): string {
  if (chatNode.kind === 'user' || chatNode.kind === 'steering') {
    return truncatePreview(extractTextFromContentBlocks(chatNode.data.content))
  }
  if (chatNode.kind === 'assistant-step') {
    const texts = chatNode.data.blocks
      .filter((b): b is Extract<typeof b, { kind: 'text' }> => b.kind === 'text')
      .map(b => b.text)
      .join('')
    return truncatePreview(texts)
  }
  return ''
}

export function extractVisibleScrollOrder(items: readonly ReconciledFlowItem[]): VisibleScrollOrder {
  const order: string[] = []
  const turns: Array<{ turn: number; anchorKey: string; prompt: string; response: string }> = []
  const turnIndexByNumber = new Map<number, number>()
  const explicitToAssignedTurn = new Map<number, number>()
  const usedAssignedTurns = new Set<number>()
  const turnByOccurrenceKey = new Map<string, number>()
  const unassignedLeadingKeys: string[] = []
  let syntheticTurn = 0
  let currentTurnIndex = -1

  const allocateTurnNumber = (explicitTurn: number | undefined, allowReuseExisting: boolean): number => {
    if (explicitTurn !== undefined) {
      const mapped = explicitToAssignedTurn.get(explicitTurn)
      if (mapped !== undefined) {
        if (allowReuseExisting) return mapped
      } else if (!usedAssignedTurns.has(explicitTurn) && explicitTurn > syntheticTurn) {
        syntheticTurn = explicitTurn
        usedAssignedTurns.add(explicitTurn)
        explicitToAssignedTurn.set(explicitTurn, explicitTurn)
        return explicitTurn
      }
      // Collides with an earlier synthetic/reordered turn: allocate next strictly ascending integer
      // so TurnNavigator sorting stays in visual order and data-chat-turn stays monotonic.
      syntheticTurn += 1
      usedAssignedTurns.add(syntheticTurn)
      if (mapped === undefined) {
        explicitToAssignedTurn.set(explicitTurn, syntheticTurn)
      }
      return syntheticTurn
    }
    syntheticTurn += 1
    usedAssignedTurns.add(syntheticTurn)
    return syntheticTurn
  }

  const recordItemTurn = (
    occurrenceKey: string,
    turnNumber: number | undefined,
    aliasKey?: string,
  ): void => {
    const resolved = turnNumber ?? (currentTurnIndex >= 0 ? turns[currentTurnIndex]?.turn : undefined)
    if (resolved !== undefined) {
      turnByOccurrenceKey.set(occurrenceKey, resolved)
      if (aliasKey !== undefined && aliasKey !== occurrenceKey) {
        turnByOccurrenceKey.set(aliasKey, resolved)
      }
    } else {
      unassignedLeadingKeys.push(occurrenceKey)
      if (aliasKey !== undefined && aliasKey !== occurrenceKey) {
        unassignedLeadingKeys.push(aliasKey)
      }
    }
  }

  for (const item of items) {
    // Live native rows render through ChatNodeSeat whose DOM data-chat-node uses chatNodeKey.
    const scrollAnchorKey = item.kind === 'live-native' ? item.chatNodeKey : item.occurrenceKey
    order.push(scrollAnchorKey)

    if (item.kind === 'committed') {
      const { node } = item
      const explicitTurn = committedNodeTurn(node)
      if (node.kind === 'user') {
        const turnNumber = allocateTurnNumber(explicitTurn, true)
        const existingIdx = turnIndexByNumber.get(turnNumber)
        if (existingIdx !== undefined) {
          const entry = turns[existingIdx]
          if (entry !== undefined && entry.prompt === '') {
            entry.prompt = committedNodePreview(node)
          }
          currentTurnIndex = existingIdx
        } else {
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          turns.push({
            turn: turnNumber,
            anchorKey: item.occurrenceKey,
            prompt: committedNodePreview(node),
            response: '',
          })
          currentTurnIndex = nextIdx
        }
        recordItemTurn(item.occurrenceKey, turnNumber)
      } else if (node.kind === 'assistant' || node.kind === 'tool-exchange') {
        const preview = committedNodePreview(node)
        const mappedTurn = explicitTurn !== undefined ? explicitToAssignedTurn.get(explicitTurn) : undefined
        const targetIdx = mappedTurn !== undefined
          ? (turnIndexByNumber.get(mappedTurn) ?? currentTurnIndex)
          : currentTurnIndex
        if (targetIdx >= 0 && (explicitTurn === undefined || mappedTurn !== undefined)) {
          const entry = turns[targetIdx]
          if (entry !== undefined && preview.length > 0) entry.response = preview
          recordItemTurn(item.occurrenceKey, entry?.turn)
        } else if (explicitTurn !== undefined) {
          const turnNumber = allocateTurnNumber(explicitTurn, true)
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          turns.push({
            turn: turnNumber,
            anchorKey: item.occurrenceKey,
            prompt: '',
            response: preview,
          })
          currentTurnIndex = nextIdx
          recordItemTurn(item.occurrenceKey, turnNumber)
        } else {
          recordItemTurn(item.occurrenceKey, undefined)
        }
      } else {
        const mappedTurn = explicitTurn !== undefined ? explicitToAssignedTurn.get(explicitTurn) : undefined
        if (mappedTurn !== undefined) {
          recordItemTurn(item.occurrenceKey, mappedTurn)
        } else if (explicitTurn !== undefined) {
          // A folded group (or other block) carrying an explicit, not-yet-allocated turn establishes
          // a new turn anchor first instead of being absorbed into an earlier turn.
          const turnNumber = allocateTurnNumber(explicitTurn, true)
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          const containerPreview = node.kind === 'container' ? extractContainerTurnPreview(node) : null
          turns.push({
            turn: turnNumber,
            anchorKey: item.occurrenceKey,
            prompt: containerPreview
              ? (containerPreview.prompt || (containerPreview.response ? '' : committedNodePreview(node)))
              : node.kind === 'summary'
                ? committedNodePreview(node)
                : '',
            response: containerPreview ? containerPreview.response : '',
          })
          currentTurnIndex = nextIdx
          recordItemTurn(item.occurrenceKey, turnNumber)
        } else if (currentTurnIndex >= 0) {
          recordItemTurn(item.occurrenceKey, turns[currentTurnIndex]?.turn)
        } else {
          recordItemTurn(item.occurrenceKey, undefined)
        }
      }
    } else {
      const { chatNode } = item
      const explicitTurn = readNodeTurn(chatNode)
      if (chatNode.kind === 'user' || chatNode.kind === 'steering') {
        const turnNumber = allocateTurnNumber(explicitTurn, true)
        const existingIdx = turnIndexByNumber.get(turnNumber)
        if (existingIdx !== undefined) {
          const entry = turns[existingIdx]
          if (entry !== undefined && entry.prompt === '') {
            entry.prompt = liveNodePreview(chatNode)
          }
          currentTurnIndex = existingIdx
        } else {
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          turns.push({
            turn: turnNumber,
            anchorKey: scrollAnchorKey,
            prompt: liveNodePreview(chatNode),
            response: '',
          })
          currentTurnIndex = nextIdx
        }
        recordItemTurn(item.occurrenceKey, turnNumber, scrollAnchorKey)
      } else if (chatNode.kind === 'assistant-step') {
        const preview = liveNodePreview(chatNode)
        const mappedTurn = explicitTurn !== undefined ? explicitToAssignedTurn.get(explicitTurn) : undefined
        const targetIdx = mappedTurn !== undefined
          ? (turnIndexByNumber.get(mappedTurn) ?? currentTurnIndex)
          : currentTurnIndex
        if (targetIdx >= 0 && (explicitTurn === undefined || mappedTurn !== undefined)) {
          const entry = turns[targetIdx]
          if (entry !== undefined && preview.length > 0) entry.response = preview
          recordItemTurn(item.occurrenceKey, entry?.turn, scrollAnchorKey)
        } else if (explicitTurn !== undefined) {
          const turnNumber = allocateTurnNumber(explicitTurn, true)
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          turns.push({
            turn: turnNumber,
            anchorKey: scrollAnchorKey,
            prompt: '',
            response: preview,
          })
          currentTurnIndex = nextIdx
          recordItemTurn(item.occurrenceKey, turnNumber, scrollAnchorKey)
        } else {
          recordItemTurn(item.occurrenceKey, undefined, scrollAnchorKey)
        }
      } else {
        const mappedTurn = explicitTurn !== undefined ? explicitToAssignedTurn.get(explicitTurn) : undefined
        if (mappedTurn !== undefined) {
          recordItemTurn(item.occurrenceKey, mappedTurn, scrollAnchorKey)
        } else if (DIAGNOSTIC_KINDS.has(chatNode.kind) && currentTurnIndex >= 0) {
          // Pure diagnostic rows from a failed branch-regen without a new user message stay anchored to the active turn.
          recordItemTurn(item.occurrenceKey, turns[currentTurnIndex]?.turn, scrollAnchorKey)
        } else if (explicitTurn !== undefined) {
          const turnNumber = allocateTurnNumber(explicitTurn, true)
          const nextIdx = turns.length
          turnIndexByNumber.set(turnNumber, nextIdx)
          turns.push({
            turn: turnNumber,
            anchorKey: scrollAnchorKey,
            prompt: '',
            response: '',
          })
          currentTurnIndex = nextIdx
          recordItemTurn(item.occurrenceKey, turnNumber, scrollAnchorKey)
        } else {
          recordItemTurn(item.occurrenceKey, undefined, scrollAnchorKey)
        }
      }
    }
  }

  // Project leading blocks before the first turn (e.g. system prompt / runtime-context) onto the first turn.
  const firstTurn = turns[0]?.turn
  if (firstTurn !== undefined && unassignedLeadingKeys.length > 0) {
    for (const key of unassignedLeadingKeys) {
      turnByOccurrenceKey.set(key, firstTurn)
    }
  }

  const lastItem = items.at(-1)
  const lastIsUser = lastItem === undefined
    ? false
    : lastItem.kind === 'committed'
      ? lastItem.node.kind === 'user'
      : lastItem.chatNode.kind === 'user' || lastItem.chatNode.kind === 'steering'

  return {
    order,
    lastKey: lastItem === undefined ? null : (lastItem.kind === 'live-native' ? lastItem.chatNodeKey : lastItem.occurrenceKey),
    lastIsUser,
    turns,
    turnByOccurrenceKey,
  }
}
