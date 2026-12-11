/** Active-branch raw transcript projection for ContextOS "原始记录" mode (R2-12). */
import type {
  ConversationGroupData, GroupKey, GroupSnapshot, RenderEntry,
} from './host-kit.tsx'
import type { ChatNode } from './host-kit.tsx'
import type { ChatSnapshot, TurnNavigationItem } from './host-kit.tsx'
import { defaultHostUtils, type ChatExtensionHostKit } from './host-kit.tsx'
import type { TurnRailItem } from './host-kit.tsx'
import type { ChainNodeView, RawBranchProjection } from './types.ts'

export interface FilteredRawChatView {
  readonly entries: readonly RenderEntry[]
  readonly order: readonly string[]
  readonly filteredGroups: ReadonlyMap<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>
  readonly filteredNodes: ReadonlyMap<string, ChatNode>
  readonly loadedTurns: readonly TurnNavigationItem[]
  readonly railItems: readonly TurnRailItem[]
}

const PROMPT_PREVIEW_LIMIT = 50
const RESPONSE_PREVIEW_LIMIT = 120

function formatNavPreview(parts: Iterable<string>, limit: number): string {
  let text = ''
  let unread = false
  for (const part of parts) {
    if (text.length >= limit * 2) {
      unread = true
      break
    }
    const clipped = part.length > limit * 2
    const chunk = clipped ? part.slice(0, limit * 2) : part
    text += text === '' ? chunk : ` ${chunk}`
    if (clipped) {
      unread = true
      break
    }
  }
  const normalized = text.replace(/\s+/gu, ' ').trim()
  if (normalized.length > limit - 1) return `${normalized.slice(0, limit - 1).trimEnd()}…`
  return unread ? `${normalized}…` : normalized
}

function extractUserPromptPreview(node: ChatNode): string {
  if (node.kind !== 'user') return ''
  const parts: string[] = []
  for (const block of node.data.content) {
    if (block.type === 'text') parts.push(block.text)
  }
  return formatNavPreview(parts, PROMPT_PREVIEW_LIMIT)
}

function extractAssistantResponsePreview(node: ChatNode): string {
  if (node.kind !== 'assistant-step') return ''
  const parts: string[] = []
  for (const block of node.data.blocks) {
    if (block.kind === 'text') parts.push(block.text)
  }
  return formatNavPreview(parts, RESPONSE_PREVIEW_LIMIT)
}

function entryMatchesFilteredNode(node: ChatNode, groupPart: string | undefined): boolean {
  if (node.kind !== 'assistant-step') return true
  if (groupPart === 'reasoning') {
    return node.data.blocks.some((b) => b.kind === 'reasoning' && b.text.trim() !== '')
  }
  if (groupPart === 'response') {
    return node.data.blocks.some((b) => b.kind !== 'reasoning')
  }
  return true
}

function isContextOsContinueSentinel(node: ChatNode): boolean {
  const data = node.data as { source?: unknown } | undefined
  const source = data?.source
  if (typeof source === 'object' && source !== null && 'kind' in source) {
    return (source as { kind?: unknown }).kind === 'context-os-continue'
  }
  return false
}

function readNodeTurn(node: ChatNode): number | undefined {
  if (node.location.kind === 'turn' || node.location.kind === 'step') {
    return node.location.turn.turn
  }
  if (node.kind === 'assistant-step') return node.data.turn
  if (node.kind === 'tool-call' && !('kind' in node.data.root)) return node.data.root.turn
  if (node.kind === 'turn-process') return node.data.turn
  if (node.kind === 'turn-tail') return node.data.turn
  if (node.kind === 'turn-error' || node.kind === 'turn-max-tokens') return node.data.turn
  if (node.kind === 'model-retry') return node.data.current.turn
  return undefined
}

function nonEmptyString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function readAssistantIdentity(
  source: {
    readonly finalNode?: { readonly messageId?: unknown; readonly attemptId?: unknown }
    readonly attemptId?: unknown
  } | null | undefined,
): { readonly msgId: string | undefined; readonly attemptId: string | undefined } {
  const msgId = nonEmptyString(source?.finalNode?.messageId)
  const attemptId = nonEmptyString(source?.finalNode?.attemptId ?? source?.attemptId)
  return { msgId, attemptId }
}

function addMapSetEntry<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  let set = map.get(key)
  if (!set) {
    set = new Set<V>()
    map.set(key, set)
  }
  set.add(value)
}

function collectToolCallIds(tool: ChatNode<'tool-call'>['data']['root'], target: string[]): void {
  target.push(tool.callId)
  for (const sub of tool.subCalls) {
    collectToolCallIds(sub, target)
  }
}

/**
 * Fallback projection derived purely from the active chain when backend `state.rawProjection` is unavailable.
 * Deliberately does NOT expand folded summary sources (matches "原始记录" active-branch escape-hatch semantics).
 */
export function deriveFallbackRawProjection(
  chain: readonly ChainNodeView[],
  chatSnapshot: ChatSnapshot,
  running: boolean,
  revision: number,
  cursorId: string | null,
): RawBranchProjection {
  const ownedMessageIds = new Set<string>()
  const ownedCallIds = new Set<string>()
  const ownedTurnSteps = new Set<string>()
  const ownedReasoningTurnSteps = new Set<string>()
  const ownedAssistantTurnSteps = new Set<string>()
  const ownedReasoningMessageIds = new Set<string>()
  const ownedAssistantMessageIds = new Set<string>()
  const ownedReasoningAttemptIds = new Set<string>()
  const ownedAssistantAttemptIds = new Set<string>()
  const fallbackReasoningTurnSteps = new Set<string>()
  const fallbackAssistantTurnSteps = new Set<string>()

  const walk = (nodes: readonly ChainNodeView[]): void => {
    for (const node of nodes) {
      if (node.omitted) continue
      const msgId = node.origin?.messageId
      const attemptId = node.origin?.attemptId
      const hasOriginIdentity = Boolean(msgId || attemptId)
      const turnStep = node.origin?.turn !== undefined && node.origin.step !== undefined
        ? `${node.origin.turn}:${node.origin.step}`
        : null

      const recordReasoningOwnership = (): void => {
        if (msgId) ownedReasoningMessageIds.add(msgId)
        if (attemptId) ownedReasoningAttemptIds.add(attemptId)
        if (turnStep !== null) {
          ownedTurnSteps.add(turnStep)
          ownedReasoningTurnSteps.add(turnStep)
          if (!hasOriginIdentity) {
            fallbackReasoningTurnSteps.add(turnStep)
          }
        }
      }

      const recordAssistantOwnership = (): void => {
        if (msgId) {
          ownedAssistantMessageIds.add(msgId)
          ownedMessageIds.add(msgId)
        }
        if (attemptId) ownedAssistantAttemptIds.add(attemptId)
        if (turnStep !== null) {
          ownedTurnSteps.add(turnStep)
          ownedAssistantTurnSteps.add(turnStep)
          if (!hasOriginIdentity) {
            fallbackAssistantTurnSteps.add(turnStep)
          }
        }
      }

      if (node.origin?.callIds) {
        for (const id of node.origin.callIds) {
          if (id) ownedCallIds.add(id)
        }
      }
      if (node.body.toolPair?.call.callId) {
        ownedCallIds.add(node.body.toolPair.call.callId)
      }
      if (node.body.toolExchange?.calls) {
        for (const call of node.body.toolExchange.calls) {
          if (call.callId) ownedCallIds.add(call.callId)
        }
      }

      if (node.kind === 'reasoning') {
        recordReasoningOwnership()
      } else if (node.kind === 'assistant') {
        recordAssistantOwnership()
        if (node.body.reasoning?.trim()) {
          recordReasoningOwnership()
        }
      } else if (node.kind === 'tool-pair') {
        if (turnStep !== null) {
          ownedTurnSteps.add(turnStep)
        }
      } else if (node.kind === 'tool-exchange') {
        if (turnStep !== null) {
          ownedTurnSteps.add(turnStep)
        }
        if (node.body.toolExchange?.reasoning?.trim()) {
          recordReasoningOwnership()
        }
        if (node.body.toolExchange?.assistantText?.trim()) {
          recordAssistantOwnership()
        }
      } else {
        if (msgId) ownedMessageIds.add(msgId)
      }

      if (node.children?.length) walk(node.children)
    }
  }
  walk(chain)

  let activeRunningTurn: number | null = null
  if (running) {
    const latestTurn = chatSnapshot.timeline.turnOrder.at(-1)
    if (latestTurn !== undefined && chatSnapshot.timeline.turns.get(latestTurn)?.status === 'open') {
      activeRunningTurn = latestTurn
    }
  }

  return {
    revision,
    cursorId,
    ownedMessageIds: [...ownedMessageIds],
    clonedInputMessageIds: [],
    ownedCallIds: [...ownedCallIds],
    ownedTurnSteps: [...ownedTurnSteps],
    ownedReasoningTurnSteps: [...ownedReasoningTurnSteps],
    ownedAssistantTurnSteps: [...ownedAssistantTurnSteps],
    ownedReasoningMessageIds: [...ownedReasoningMessageIds],
    ownedAssistantMessageIds: [...ownedAssistantMessageIds],
    ownedReasoningAttemptIds: [...ownedReasoningAttemptIds],
    ownedAssistantAttemptIds: [...ownedAssistantAttemptIds],
    fallbackReasoningTurnSteps: [...fallbackReasoningTurnSteps],
    fallbackAssistantTurnSteps: [...fallbackAssistantTurnSteps],
    activeRunningTurn,
    runningState: activeRunningTurn !== null ? 'active' : 'idle',
  }
}

function entryContainsVisibleKey(
  entry: RenderEntry,
  filteredGroups: ReadonlyMap<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>,
): string | null {
  if (entry.kind === 'node') return entry.key
  const group = filteredGroups.get(entry.key)
  return group && group.members.length > 0 ? `group:${entry.key}` : null
}

/**
 * Filter native RawChatFlow entries, ProcessGroup members & counts, scroll order,
 * and TurnNavigator items to match the active ContextOS branch line.
 */
export function filterRawChatView(input: {
  readonly projection: RawBranchProjection
  readonly entries: readonly RenderEntry[]
  readonly order: readonly string[]
  readonly chatSnapshot: ChatSnapshot
  readonly readGroup: (key: GroupKey) => GroupSnapshot<ConversationGroupData<'chat'>> | undefined
  readonly turnNavigationItems: readonly TurnNavigationItem[]
}, utils: ChatExtensionHostKit['utils'] = defaultHostUtils): FilteredRawChatView {
  const { projection, entries, order, chatSnapshot, readGroup, turnNavigationItems } = input
  const nodeStore = chatSnapshot.nodes

  const ownedMessageIds = new Set(projection.ownedMessageIds)
  const clonedInputMessageIds = new Set(projection.clonedInputMessageIds)
  const ownedCallIds = new Set(projection.ownedCallIds)
  const ownedTurnSteps = new Set(projection.ownedTurnSteps)
  const ownedReasoningTurnSteps = projection.ownedReasoningTurnSteps !== undefined
    ? new Set(projection.ownedReasoningTurnSteps)
    : null
  const ownedAssistantTurnSteps = projection.ownedAssistantTurnSteps !== undefined
    ? new Set(projection.ownedAssistantTurnSteps)
    : null
  const hasReasoningIdentitySets = projection.ownedReasoningMessageIds !== undefined
    || projection.ownedReasoningAttemptIds !== undefined
    || projection.fallbackReasoningTurnSteps !== undefined
  const hasAssistantIdentitySets = projection.ownedAssistantMessageIds !== undefined
    || projection.ownedAssistantAttemptIds !== undefined
    || projection.fallbackAssistantTurnSteps !== undefined
  const ownedReasoningMessageIds = new Set(projection.ownedReasoningMessageIds ?? [])
  const ownedAssistantMessageIds = new Set(projection.ownedAssistantMessageIds ?? [])
  const ownedReasoningAttemptIds = new Set(projection.ownedReasoningAttemptIds ?? [])
  const ownedAssistantAttemptIds = new Set(projection.ownedAssistantAttemptIds ?? [])
  const fallbackReasoningTurnSteps = new Set(projection.fallbackReasoningTurnSteps ?? [])
  const fallbackAssistantTurnSteps = new Set(projection.fallbackAssistantTurnSteps ?? [])
  const activeRunningTurn = projection.activeRunningTurn

  // Pass 0: Pre-scan native timeline to detect multi-attempt steps, retries, and known identities
  const assistantStepCountByTurnStep = new Map<string, number>()
  const unidentifiedAssistantStepCountByTurnStep = new Map<string, number>()
  const distinctMsgIdsByTurnStep = new Map<string, Set<string>>()
  const distinctAttemptIdsByTurnStep = new Map<string, Set<string>>()
  const msgIdTurnSteps = new Map<string, Set<string>>()
  const attemptIdTurnSteps = new Map<string, Set<string>>()
  const retryTurns = new Set<number>()
  const retryTurnSteps = new Set<string>()

  const recordStepIdentity = (
    turnStep: string,
    msgId: string | undefined,
    attemptId: string | undefined,
  ): void => {
    if (msgId) {
      addMapSetEntry(distinctMsgIdsByTurnStep, turnStep, msgId)
      addMapSetEntry(msgIdTurnSteps, msgId, turnStep)
    }
    if (attemptId) {
      addMapSetEntry(distinctAttemptIdsByTurnStep, turnStep, attemptId)
      addMapSetEntry(attemptIdTurnSteps, attemptId, turnStep)
    }
  }

  for (const key of order) {
    const node = nodeStore.get(key) as ChatNode | undefined
    if (!node || isContextOsContinueSentinel(node)) continue

    if (node.kind === 'assistant-step') {
      const turnStep = `${node.data.turn}:${node.data.step}`
      assistantStepCountByTurnStep.set(turnStep, (assistantStepCountByTurnStep.get(turnStep) ?? 0) + 1)
      const { msgId, attemptId } = readAssistantIdentity(node.data)
      if (!msgId && !attemptId) {
        unidentifiedAssistantStepCountByTurnStep.set(
          turnStep,
          (unidentifiedAssistantStepCountByTurnStep.get(turnStep) ?? 0) + 1,
        )
      } else {
        recordStepIdentity(turnStep, msgId, attemptId)
      }
    } else if (node.kind === 'turn-tail' && node.data.closing) {
      const closing = node.data.closing
      const closingStep = `${closing.turn}:${closing.step}`
      const { msgId, attemptId } = readAssistantIdentity(closing)
      recordStepIdentity(closingStep, msgId, attemptId)
    } else if (node.kind === 'model-retry') {
      const turn = readNodeTurn(node)
      if (turn !== undefined) retryTurns.add(turn)
      const current = node.data.current as { readonly turn?: number; readonly step?: number } | undefined
      if (current?.turn !== undefined) {
        retryTurns.add(current.turn)
        if (current.step !== undefined) {
          retryTurnSteps.add(`${current.turn}:${current.step}`)
        }
      }
      if (Array.isArray(node.data.attempts)) {
        for (const attempt of node.data.attempts) {
          const att = attempt as { readonly turn?: number; readonly step?: number } | undefined
          if (att?.turn !== undefined) {
            retryTurns.add(att.turn)
            if (att.step !== undefined) {
              retryTurnSteps.add(`${att.turn}:${att.step}`)
            }
          }
        }
      }
    }
  }

  const hasConflictingOwnedIdentity = (
    msgIds: ReadonlySet<string>,
    attemptIds: ReadonlySet<string>,
    candidateMsgId: string | undefined,
    candidateAttemptId: string | undefined,
    turnStep: string,
  ): boolean => {
    for (const id of msgIds) {
      if (id === candidateMsgId) continue
      const locations = msgIdTurnSteps.get(id)
      // Unlocated owned IDs may belong to an unloaded attempt at this turnStep;
      // only IDs positively proven to reside strictly on other turnSteps are non-conflicting.
      if (!locations || locations.has(turnStep)) {
        return true
      }
    }
    for (const id of attemptIds) {
      if (id === candidateAttemptId) continue
      const locations = attemptIdTurnSteps.get(id)
      if (!locations || locations.has(turnStep)) {
        return true
      }
    }
    return false
  }

  const canBridgeLegacyFallback = (
    kind: 'reasoning' | 'assistant',
    msgId: string | undefined,
    attemptId: string | undefined,
    turn: number,
    turnStep: string,
  ): boolean => {
    // Purely unidentified legacy candidate: safe to match legacy fallback turnStep directly.
    if (!msgId && !attemptId) {
      return true
    }

    // Identified candidate that missed exact ownership sets may only bridge to a legacy
    // fallback turnStep when the position is provably unambiguous:
    // 1. Exactly one native assistant-step exists at this turnStep, and it is not an unidentified step
    // 2. No conflicting messageId/attemptId identities appear at this turnStep
    // 3. No model-retry occurred on this turn or turnStep
    if ((assistantStepCountByTurnStep.get(turnStep) ?? 0) !== 1) return false
    if ((unidentifiedAssistantStepCountByTurnStep.get(turnStep) ?? 0) > 0) return false
    if ((distinctMsgIdsByTurnStep.get(turnStep)?.size ?? 0) > 1) return false
    if ((distinctAttemptIdsByTurnStep.get(turnStep)?.size ?? 0) > 1) return false
    if (retryTurns.has(turn) || retryTurnSteps.has(turnStep)) return false

    const sameMsgIds = kind === 'reasoning' ? ownedReasoningMessageIds : ownedAssistantMessageIds
    const sameAttemptIds = kind === 'reasoning' ? ownedReasoningAttemptIds : ownedAssistantAttemptIds
    const otherMsgIds = kind === 'reasoning' ? ownedAssistantMessageIds : ownedReasoningMessageIds
    const otherAttemptIds = kind === 'reasoning' ? ownedAssistantAttemptIds : ownedReasoningAttemptIds

    // 4. Active branch has not declared another potentially-competing identity for the same slice kind
    if (hasConflictingOwnedIdentity(sameMsgIds, sameAttemptIds, msgId, attemptId, turnStep)) {
      return false
    }

    // 5. Active branch has not declared a conflicting identity for the companion slice kind
    //    (unless this very candidate already matched the companion exact identity)
    const matchedCompanion = Boolean(
      (msgId && otherMsgIds.has(msgId)) || (attemptId && otherAttemptIds.has(attemptId)),
    )
    if (!matchedCompanion && hasConflictingOwnedIdentity(otherMsgIds, otherAttemptIds, msgId, attemptId, turnStep)) {
      return false
    }

    return true
  }

  const hasReasoningOwnership = (
    msgId: string | undefined,
    attemptId: string | undefined,
    turn: number,
    turnStep: string,
  ): boolean => {
    if (hasReasoningIdentitySets) {
      if (Boolean(msgId && ownedReasoningMessageIds.has(msgId))
        || Boolean(attemptId && ownedReasoningAttemptIds.has(attemptId))) {
        return true
      }
      if (!fallbackReasoningTurnSteps.has(turnStep)) return false
      return canBridgeLegacyFallback('reasoning', msgId, attemptId, turn, turnStep)
    }
    return ownedReasoningTurnSteps !== null
      ? ownedReasoningTurnSteps.has(turnStep)
      : ownedTurnSteps.has(turnStep)
  }

  const hasAssistantOwnership = (
    msgId: string | undefined,
    attemptId: string | undefined,
    turn: number,
    turnStep: string,
  ): boolean => {
    if (hasAssistantIdentitySets) {
      if (Boolean(msgId && ownedAssistantMessageIds.has(msgId))
        || Boolean(attemptId && ownedAssistantAttemptIds.has(attemptId))) {
        return true
      }
      if (!fallbackAssistantTurnSteps.has(turnStep)) return false
      return canBridgeLegacyFallback('assistant', msgId, attemptId, turn, turnStep)
    }
    return Boolean(msgId && ownedMessageIds.has(msgId))
      || (ownedAssistantTurnSteps !== null
        ? ownedAssistantTurnSteps.has(turnStep)
        : ownedTurnSteps.has(turnStep))
  }

  // Pass 1: Determine direct node ownership (strictly separating owned outputs from cloned-only inputs)
  const directlyAllowed = new Set<string>()
  const filteredNodes = new Map<string, ChatNode>()
  const ownedInputTurns = new Set<number>()
  const ownedOutputTurns = new Set<number>()
  const turnsWithProcessMembers = new Set<number>()

  for (const key of order) {
    const node = nodeStore.get(key) as ChatNode | undefined
    if (!node) continue
    if (isContextOsContinueSentinel(node)) continue

    const turn = readNodeTurn(node)

    switch (node.kind) {
      case 'user':
      case 'steering': {
        const msgId = node.data.messageId
        const isOwned = Boolean(msgId && ownedMessageIds.has(msgId))
        const isCloned = Boolean(msgId && clonedInputMessageIds.has(msgId))
        const isLive = activeRunningTurn !== null && turn === activeRunningTurn
        if (isOwned || isCloned || isLive) {
          directlyAllowed.add(key)
          if ((isOwned || isLive) && turn !== undefined) {
            ownedInputTurns.add(turn)
          }
        }
        break
      }
      case 'assistant-step': {
        const { msgId, attemptId } = readAssistantIdentity(node.data)
        const turnStep = `${node.data.turn}:${node.data.step}`
        const isLive = activeRunningTurn !== null && node.data.turn === activeRunningTurn
          && (node.data.status === 'running' || (node.data.status !== 'settled' && msgId === undefined))
        const hasReasoning = hasReasoningOwnership(msgId, attemptId, node.data.turn, turnStep)
        const hasText = hasAssistantOwnership(msgId, attemptId, node.data.turn, turnStep)

        if (!isLive && !hasReasoning && !hasText) {
          break
        }

        let effectiveNode: ChatNode<'assistant-step'> = node
        if (!isLive && (!hasReasoning || !hasText)) {
          const keptBlocks = node.data.blocks.filter((b) =>
            b.kind === 'reasoning' ? hasReasoning : hasText,
          )
          if (keptBlocks.length === 0) {
            break
          }
          if (keptBlocks.length !== node.data.blocks.length) {
            effectiveNode = {
              ...node,
              data: {
                ...node.data,
                blocks: keptBlocks,
                ...(node.data.finalNode !== undefined
                  ? {
                      finalNode: {
                        ...node.data.finalNode,
                        blocks: node.data.finalNode.blocks.filter((b) =>
                          b.kind === 'reasoning' ? hasReasoning : hasText,
                        ),
                      },
                    }
                  : {}),
              },
            }
            filteredNodes.set(key, effectiveNode)
          }
        }

        directlyAllowed.add(key)
        ownedOutputTurns.add(node.data.turn)
        if (effectiveNode.data.blocks.some((b) => b.kind === 'reasoning' && b.text.trim() !== '')) {
          turnsWithProcessMembers.add(node.data.turn)
        }
        break
      }
      case 'tool-call': {
        const ids: string[] = []
        collectToolCallIds(node.data.root, ids)
        const isOwned = ids.some((id) => ownedCallIds.has(id))
        const isLive = activeRunningTurn !== null && turn === activeRunningTurn
        if (isOwned || isLive) {
          directlyAllowed.add(key)
          if (turn !== undefined) {
            ownedOutputTurns.add(turn)
            turnsWithProcessMembers.add(turn)
          }
        }
        break
      }
      case 'context':
      case 'turn-trigger': {
        const isOwned = ownedMessageIds.has(node.id)
        const isLive = activeRunningTurn !== null && turn === activeRunningTurn
        if (isOwned || isLive) {
          directlyAllowed.add(key)
          if (turn !== undefined) {
            turnsWithProcessMembers.add(turn)
          }
        }
        break
      }
      case 'system-prompt': {
        // Session-level system prompt has no turn and always belongs to the active line
        if (turn === undefined) {
          directlyAllowed.add(key)
        }
        break
      }
      default:
        break
    }
  }

  // Pass 1b: Include turn-scoped context / turn-trigger rows for owned output turns before evaluating turn-process
  const allowedKeys = new Set<string>(directlyAllowed)

  for (const key of order) {
    if (allowedKeys.has(key)) continue
    const node = nodeStore.get(key) as ChatNode | undefined
    if (!node) continue
    if (isContextOsContinueSentinel(node)) continue
    if (node.kind !== 'context' && node.kind !== 'turn-trigger') continue
    const turn = readNodeTurn(node)
    if (turn !== undefined && (ownedOutputTurns.has(turn) || turn === activeRunningTurn)) {
      allowedKeys.add(key)
      turnsWithProcessMembers.add(turn)
    }
  }

  // Pass 2: Include turn-scoped structural nodes (turn-process, turn-tail, errors, retries, commands, compactions)
  // strictly for turns that belong to the active branch line (NEVER for cloned-input-only turns!).
  for (const key of order) {
    if (allowedKeys.has(key)) continue
    const node = nodeStore.get(key) as ChatNode | undefined
    if (!node) continue
    if (isContextOsContinueSentinel(node)) continue

    const turn = readNodeTurn(node)

    switch (node.kind) {
      case 'turn-process': {
        const t = node.data.turn
        if (
          (ownedOutputTurns.has(t) || t === activeRunningTurn)
          && turnsWithProcessMembers.has(t)
        ) {
          allowedKeys.add(key)
        }
        break
      }
      case 'turn-tail': {
        const t = node.data.turn
        const closing = node.data.closing
        const { msgId: closingMsgId, attemptId: closingAttemptId } = readAssistantIdentity(closing)
        const closingStep = closing ? `${closing.turn}:${closing.step}` : null
        const matchesClosing = closing !== null && closingStep !== null
          ? hasAssistantOwnership(closingMsgId, closingAttemptId, closing.turn, closingStep)
          : Boolean(
            closingMsgId
            && (hasAssistantIdentitySets
              ? ownedAssistantMessageIds.has(closingMsgId)
              : ownedMessageIds.has(closingMsgId)),
          )
        if (matchesClosing || (closing === null && (ownedOutputTurns.has(t) || t === activeRunningTurn))) {
          allowedKeys.add(key)
        }
        break
      }
      case 'turn-error':
      case 'turn-max-tokens':
      case 'model-retry': {
        if (
          turn !== undefined
          && (ownedOutputTurns.has(turn) || ownedInputTurns.has(turn) || turn === activeRunningTurn)
        ) {
          allowedKeys.add(key)
        }
        break
      }
      case 'command':
      case 'compaction':
      case 'manual-compaction': {
        if (
          turn === undefined
          || ownedOutputTurns.has(turn)
          || ownedInputTurns.has(turn)
          || turn === activeRunningTurn
        ) {
          allowedKeys.add(key)
        }
        break
      }
      default:
        break
    }
  }

  // Pass 3: Filter entries and rebuild filtered ProcessGroup snapshots (members + counts)
  const filteredEntries: RenderEntry[] = []
  const filteredGroups = new Map<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>()
  const renderedKeys = new Set<string>()
  const firstVisibleAnchorByTurn = new Map<number, string>()

  const recordTurnAnchor = (turn: number | undefined, anchorKey: string | null): void => {
    if (turn === undefined || anchorKey === null) return
    if (!firstVisibleAnchorByTurn.has(turn)) {
      firstVisibleAnchorByTurn.set(turn, anchorKey)
    }
  }

  const effectiveNodeOf = (key: string): ChatNode | undefined =>
    filteredNodes.get(key) ?? (nodeStore.get(key) as ChatNode | undefined)

  for (const entry of entries) {
    if (entry.kind === 'node') {
      if (!allowedKeys.has(entry.key)) continue
      const node = effectiveNodeOf(entry.key)
      if (!node || !entryMatchesFilteredNode(node, entry.groupPart)) continue
      filteredEntries.push(entry)
      renderedKeys.add(entry.key)
      const flowKey = entry.groupPart === undefined || entry.groupPart === 'response'
        ? node.key
        : JSON.stringify([node.key, entry.groupPart])
      recordTurnAnchor(readNodeTurn(node), flowKey)
      continue
    }

    // Group entry: filter members and recompute ProcessActivitySummary counts
    const group = readGroup(entry.key)
    if (!group) continue
    const keptMembers: typeof group.members[number][] = []
    const memberNodes: ChatNode[] = []
    for (const member of group.members) {
      if (!allowedKeys.has(member.key)) continue
      const memberNode = effectiveNodeOf(member.key)
      if (!memberNode || !entryMatchesFilteredNode(memberNode, member.groupPart)) continue
      keptMembers.push(member)
      memberNodes.push(memberNode)
      renderedKeys.add(member.key)
    }
    if (keptMembers.length === 0 || memberNodes.length === 0) continue

    const activity = utils.processActivity(memberNodes)
    const closed = group.data.closed
    const summary = closed
      ? { counts: activity.counts, running: undefined, runningDetail: '' }
      : activity

    const nextSnapshot: GroupSnapshot<ConversationGroupData<'chat'>> = {
      key: group.key,
      members: keptMembers,
      data: {
        turn: group.data.turn,
        closed,
        summary,
      },
    }
    filteredGroups.set(group.key, nextSnapshot)
    filteredEntries.push(entry)
    recordTurnAnchor(group.data.turn, entryContainsVisibleKey(entry, filteredGroups))
  }

  // Pass 4: Filter scroll order & TurnNavigator items to match rendered visible targets
  const filteredOrder = order.filter((key) => renderedKeys.has(key))

  const promptByTurn = new Map<number, string>()
  const responseByTurn = new Map<number, string>()
  const firstUserAnchorByTurn = new Map<number, string>()
  for (const key of filteredOrder) {
    const node = effectiveNodeOf(key)
    if (!node) continue
    const turn = readNodeTurn(node)
    if (turn === undefined) continue
    if (node.kind === 'user' && !firstUserAnchorByTurn.has(turn)) {
      firstUserAnchorByTurn.set(turn, node.key)
      promptByTurn.set(turn, extractUserPromptPreview(node))
    } else if (node.kind === 'assistant-step') {
      const response = extractAssistantResponsePreview(node)
      if (response !== '') {
        responseByTurn.set(turn, response)
      }
    }
  }

  const navByTurn = new Map<number, TurnNavigationItem>()
  for (const item of turnNavigationItems) {
    navByTurn.set(item.turn, item)
  }

  const visibleTurns = [...firstVisibleAnchorByTurn.keys()].sort((a, b) => a - b)
  const loadedTurns: TurnNavigationItem[] = []
  const railItems: TurnRailItem[] = []

  for (const turn of visibleTurns) {
    const existing = navByTurn.get(turn)
    const preferredAnchor = existing && renderedKeys.has(existing.anchorKey)
      ? existing.anchorKey
      : (firstUserAnchorByTurn.get(turn) ?? firstVisibleAnchorByTurn.get(turn)!)
    const prompt = promptByTurn.get(turn) ?? ''
    const response = responseByTurn.get(turn) ?? ''

    loadedTurns.push({
      turn,
      anchorKey: preferredAnchor,
      prompt,
      response,
    })
    railItems.push({
      turn,
      prompt,
      response,
      anchor: { kind: 'loaded', key: preferredAnchor },
    })
  }

  return {
    entries: filteredEntries,
    order: filteredOrder,
    filteredGroups,
    filteredNodes,
    loadedTurns,
    railItems,
  }
}
