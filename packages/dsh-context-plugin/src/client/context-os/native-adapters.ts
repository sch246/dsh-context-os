/** Pure adapters converting ContextOS ChainNodeView records into native ui-chat / ui-tool ChatNode structures. */
import type { ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import type { MessageId } from '@deepseek-ai/dsh-llm/brand'
import type { ContentBlock } from '@deepseek-ai/dsh-llm/types'
import { defaultHostUtils, type ChatExtensionHostKit } from './host-kit.tsx'
import type { ChatNode } from './host-kit.tsx'
import type {
  AssistantBlock,
  AssistantMessageNode,
  ChatNodeStore,
  ChatSnapshot,
  CompactionSummaryNode,
  ContextMessageNode,
  ToolResultNode,
} from './host-kit.tsx'
import type { ChainNodeView, ToolCallView, ToolResultView } from './types.ts'

export interface NativeToolNodeEntry {
  readonly callId: string
  readonly chatNode: ChatNode<'tool-call'>
}

/** Single-pass indexed view of live ChatNodes for O(1) adapter lookups across ContextBlocks. */
export interface LiveNodeIndex {
  readonly toolsByCallId: ReadonlyMap<string, ChatNode<'tool-call'>>
  readonly assistantByMessageId: ReadonlyMap<string, ChatNode<'assistant-step'>>
  readonly settledAssistantByTurnStep: ReadonlyMap<string, ChatNode<'assistant-step'>>
  readonly turnTailByMessageId: ReadonlyMap<string, ChatNode<'turn-tail'>>
  readonly closingTurnTailByTurn: ReadonlyMap<number, ChatNode<'turn-tail'>>
  readonly contextById: ReadonlyMap<string, ChatNode<'context' | 'turn-trigger'>>
  readonly turnElapsedMsByTurn: ReadonlyMap<number, number | undefined>
}

const indexByValuesCache = new WeakMap<readonly unknown[], LiveNodeIndex>()
const indexBySnapshotCache = new WeakMap<ChatSnapshot, LiveNodeIndex>()

function buildLiveNodeIndexFromValues(values: Iterable<unknown>): LiveNodeIndex {
  const toolsByCallId = new Map<string, ChatNode<'tool-call'>>()
  const assistantByMessageId = new Map<string, ChatNode<'assistant-step'>>()
  const settledAssistantByTurnStep = new Map<string, ChatNode<'assistant-step'>>()
  const turnTailByMessageId = new Map<string, ChatNode<'turn-tail'>>()
  const closingTurnTailByTurn = new Map<number, ChatNode<'turn-tail'>>()
  const contextById = new Map<string, ChatNode<'context' | 'turn-trigger'>>()
  const turnElapsedMsByTurn = new Map<number, number | undefined>()

  for (const candidate of values) {
    const typed = candidate as ChatNode
    const loc = typed.location
    if (loc.kind === 'turn' || loc.kind === 'step') {
      const turnNumber = loc.turn.turn
      if (!turnElapsedMsByTurn.has(turnNumber)) {
        if (loc.turn.status !== 'closed') {
          turnElapsedMsByTurn.set(turnNumber, undefined)
        } else {
          const startTime = loc.turn.start?.time
          const endTime = loc.turn.end?.time
          turnElapsedMsByTurn.set(
            turnNumber,
            startTime !== undefined && endTime !== undefined
              ? Math.max(1000, endTime - startTime)
              : undefined,
          )
        }
      }
    }

    switch (typed.kind) {
      case 'tool-call': {
        toolsByCallId.set(typed.data.root.callId, typed)
        break
      }
      case 'assistant-step': {
        const messageId = typed.data.finalNode?.messageId
        if (messageId !== undefined && messageId.length > 0 && !assistantByMessageId.has(messageId)) {
          assistantByMessageId.set(messageId, typed)
        }
        if (typed.data.status !== 'running') {
          const turnStep = `${typed.data.turn}:${typed.data.step}`
          if (!settledAssistantByTurnStep.has(turnStep)) {
            settledAssistantByTurnStep.set(turnStep, typed)
          }
        }
        break
      }
      case 'turn-tail': {
        const closingMsgId = typed.data.closing?.finalNode.messageId
        if (closingMsgId !== undefined && closingMsgId.length > 0 && !turnTailByMessageId.has(closingMsgId)) {
          turnTailByMessageId.set(closingMsgId, typed)
        }
        if (typed.data.closing !== null && !closingTurnTailByTurn.has(typed.data.turn)) {
          closingTurnTailByTurn.set(typed.data.turn, typed)
        }
        break
      }
      case 'context':
      case 'turn-trigger': {
        if (!contextById.has(typed.id)) {
          contextById.set(typed.id, typed)
        }
        break
      }
      default:
        break
    }
  }

  return {
    toolsByCallId,
    assistantByMessageId,
    settledAssistantByTurnStep,
    turnTailByMessageId,
    closingTurnTailByTurn,
    contextById,
    turnElapsedMsByTurn,
  }
}

/**
 * Return a cached single-pass index over `liveNodeStore.values()`.
 * `MutableChatNodeStore.values()` returns an identity-stable array until the next mutation,
 * so repeated lookups within the same snapshot hit the WeakMap in O(1).
 */
export function getLiveNodeIndex(liveNodeStore: ChatNodeStore): LiveNodeIndex {
  const values = liveNodeStore.values()
  if (Array.isArray(values)) {
    const cached = indexByValuesCache.get(values)
    if (cached !== undefined) return cached
    const built = buildLiveNodeIndexFromValues(values)
    indexByValuesCache.set(values, built)
    return built
  }
  return buildLiveNodeIndexFromValues(values)
}

/** Return a cached single-pass index scoped to one immutable `ChatSnapshot`. */
export function getLiveNodeIndexForSnapshot(snapshot: ChatSnapshot): LiveNodeIndex {
  const cached = indexBySnapshotCache.get(snapshot)
  if (cached !== undefined) return cached
  const built = getLiveNodeIndex(snapshot.nodes)
  indexBySnapshotCache.set(snapshot, built)
  return built
}

function sameJsonValue(a: unknown, b: unknown, depth = 0): boolean {
  if (Object.is(a, b)) return true
  if (depth > 16) return false
  if (typeof a !== 'object' || a === null || typeof b !== 'object' || b === null) {
    return false
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (!sameJsonValue(a[i], b[i], depth + 1)) return false
    }
    return true
  }
  const aRec = a as Record<string, unknown>
  const bRec = b as Record<string, unknown>
  const aKeys = Object.keys(aRec).filter((k) => aRec[k] !== undefined)
  const bKeys = Object.keys(bRec).filter((k) => bRec[k] !== undefined)
  if (aKeys.length !== bKeys.length) return false
  for (const key of aKeys) {
    if (!(key in bRec) || !sameJsonValue(aRec[key], bRec[key], depth + 1)) {
      return false
    }
  }
  return true
}

function isReasoningOrToolCallContentBlock(block: unknown): boolean {
  if (!isRecord(block)) return false
  return block.type === 'reasoning' || block.type === 'tool-call'
}

function buildExpectedAssistantContentBlocks(
  rawBlocks: readonly unknown[] | undefined,
  effectiveText: string,
): AssistantBlock[] {
  const blocks: AssistantBlock[] = []
  if (rawBlocks !== undefined && rawBlocks.length > 0) {
    const rawTextMatches = extractTextFromBlocks(rawBlocks) === effectiveText
    let textInserted = false
    for (const block of rawBlocks) {
      if (isReasoningOrToolCallContentBlock(block)) continue
      if (isTextBlock(block)) {
        if (rawTextMatches) {
          blocks.push({ kind: 'text', text: block.text })
          textInserted = true
        } else if (!textInserted) {
          if (effectiveText.length > 0) {
            blocks.push({ kind: 'text', text: effectiveText })
          }
          textInserted = true
        }
        continue
      }
      if (isImageContentBlock(block)) {
        blocks.push({ kind: 'image', attachment: block.attachment })
        continue
      }
      blocks.push({ kind: 'other', block })
    }
    if (!textInserted && effectiveText.length > 0) {
      blocks.push({ kind: 'text', text: effectiveText })
    }
    return blocks
  }
  if (effectiveText.length > 0) {
    blocks.push({ kind: 'text', text: effectiveText })
  }
  return blocks
}

function assistantDisplayPayloadMatches(
  liveBlocks: readonly AssistantBlock[],
  expectedContentBlocks: readonly AssistantBlock[],
  effectiveText: string,
  hasExplicitContentBlocks: boolean,
): boolean {
  const liveContentBlocks = liveBlocks.filter((b) => b.kind !== 'reasoning' && b.kind !== 'tool-call')
  if (hasExplicitContentBlocks) {
    return sameJsonValue(liveContentBlocks, expectedContentBlocks)
  }
  // Without explicit ContextOS contentBlocks, never reuse a live node that carries rich non-text blocks.
  if (liveContentBlocks.some((b) => b.kind !== 'text')) {
    return false
  }
  return extractAssistantText(liveContentBlocks) === effectiveText
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTextBlock(block: unknown): block is { readonly type: 'text'; readonly text: string } {
  return isRecord(block) && block.type === 'text' && typeof block.text === 'string'
}

function isImageContentBlock(block: unknown): block is { readonly type: 'image'; readonly attachment: ImageAttachmentRef } {
  return isRecord(block) && block.type === 'image' && isRecord(block.attachment)
}

function extractTextFromBlocks(blocks: readonly unknown[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (isTextBlock(block)) {
      parts.push(block.text)
    }
  }
  return parts.join('')
}

function extractAssistantText(blocks: readonly AssistantBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.kind === 'text') parts.push(block.text)
  }
  return parts.join('')
}

function extractAssistantReasoning(blocks: readonly AssistantBlock[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block.kind === 'reasoning') parts.push(block.text)
  }
  return parts.join('')
}

function parseToolError(
  raw: unknown,
): { name: string; code: string; reason?: string } | undefined {
  if (!isRecord(raw)) return undefined
  if (typeof raw.name !== 'string' || typeof raw.code !== 'string') return undefined
  return {
    name: raw.name,
    code: raw.code,
    ...(typeof raw.reason === 'string' ? { reason: raw.reason } : {}),
  }
}

function findMatchingLiveAssistant(
  node: ChainNodeView,
  liveIndex: LiveNodeIndex,
): ChatNode<'assistant-step'> | undefined {
  const messageId = node.origin?.messageId
  if (messageId !== undefined && messageId.length > 0) {
    return liveIndex.assistantByMessageId.get(messageId)
  }
  const originTurn = node.origin?.turn
  const originStep = node.origin?.step
  if (originTurn === undefined || originStep === undefined) {
    return undefined
  }
  return liveIndex.settledAssistantByTurnStep.get(`${originTurn}:${originStep}`)
}

/**
 * Build native user message content blocks for `UserStyleBubble` / `conversation.chat.user.content`.
 * Preserves persisted image/file attachment blocks while keeping edited text in sync.
 */
export function buildNativeUserContent(node: ChainNodeView): readonly unknown[] {
  const effectiveText = node.effectiveText ?? node.body.text ?? ''
  const rawBlocks = node.contentBlocks
  if (rawBlocks === undefined || rawBlocks.length === 0) {
    return [{ type: 'text', text: effectiveText }]
  }

  const existingText = extractTextFromBlocks(rawBlocks)
  if (existingText === effectiveText) {
    return rawBlocks
  }

  const updated: unknown[] = []
  let textInserted = false
  for (const block of rawBlocks) {
    if (isTextBlock(block)) {
      if (!textInserted) {
        if (effectiveText.length > 0) {
          updated.push({ type: 'text', text: effectiveText })
        }
        textInserted = true
      }
      continue
    }
    updated.push(block)
  }

  if (!textInserted && effectiveText.length > 0) {
    updated.unshift({ type: 'text', text: effectiveText })
  }

  return updated.length > 0 ? updated : [{ type: 'text', text: effectiveText }]
}

/**
 * Build or reuse a native `ChatNode<'assistant-step'>` consumable by `renderSlot('conversation.chat.node', ..., { entryKey: 'assistant-step' })`.
 */
export function buildNativeAssistantNode(
  node: ChainNodeView,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
): ChatNode<'assistant-step'> {
  const effectiveText = node.kind === 'tool-exchange'
    ? (node.body.toolExchange?.assistantText ?? node.effectiveText ?? node.body.text ?? '')
    : (node.effectiveText ?? node.body.text ?? '')
  const effectiveReasoning = node.kind === 'tool-exchange'
    ? (node.body.toolExchange?.reasoning ?? node.body.reasoning ?? '')
    : (node.body.reasoning ?? '')
  const hasExplicitContentBlocks = node.contentBlocks !== undefined
  const expectedContentBlocks = buildExpectedAssistantContentBlocks(node.contentBlocks, effectiveText)

  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  const liveMatch = findMatchingLiveAssistant(node, resolvedIndex)
  if (liveMatch !== undefined) {
    const liveReasoning = extractAssistantReasoning(liveMatch.data.blocks)
    if (
      liveReasoning === effectiveReasoning
      && assistantDisplayPayloadMatches(
        liveMatch.data.blocks,
        expectedContentBlocks,
        effectiveText,
        hasExplicitContentBlocks,
      )
    ) {
      return liveMatch
    }
  }

  const blocks: AssistantBlock[] = []
  if (effectiveReasoning.trim().length > 0) {
    blocks.push({ kind: 'reasoning', text: effectiveReasoning })
  }
  blocks.push(...expectedContentBlocks)
  if (blocks.length === 0) {
    blocks.push({ kind: 'text', text: effectiveText })
  }

  const turn = node.origin?.turn ?? 0
  const step = node.origin?.step ?? 0
  const messageId = node.origin?.messageId
  const finalNode: AssistantMessageNode = {
    kind: 'assistant',
    seq: 0,
    ...(messageId !== undefined && messageId.length > 0 ? { messageId: messageId as MessageId } : {}),
    time: node.updatedAt,
    turn,
    step,
    blocks,
    ...(node.model !== undefined
      ? { providerMetadata: { provider: node.model.provider, model: node.model.model } }
      : {}),
  }

  const stableId = node.placementId ?? node.nodeId
  return {
    key: `context-os:assistant:${stableId}`,
    id: stableId,
    kind: 'assistant-step',
    target: 'chat',
    anchorSeq: 0,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data: {
      status: 'settled',
      turn,
      step,
      blocks,
      time: node.updatedAt,
      finalNode,
    },
  }
}

/**
 * Build a native `ChatNode<'assistant-step'>` containing only a single reasoning block so
 * `renderSlot('conversation.chat.node', ..., { entryKey: 'assistant-step' })` reuses DSH's native `ReasoningRow`.
 */
export function buildNativeReasoningNode(
  node: ChainNodeView,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
): ChatNode<'assistant-step'> | null {
  if (node.kind !== 'reasoning') return null
  const effectiveReasoning = node.effectiveText ?? node.body.text ?? node.body.reasoning ?? ''
  if (effectiveReasoning.trim().length === 0) return null

  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  const liveMatch = findMatchingLiveAssistant(node, resolvedIndex)
  const blocks: AssistantBlock[] = [{ kind: 'reasoning', text: effectiveReasoning }]
  const turn = node.origin?.turn ?? liveMatch?.data.turn ?? 0
  const step = node.origin?.step ?? liveMatch?.data.step ?? 0
  const messageId = node.origin?.messageId ?? liveMatch?.data.finalNode?.messageId
  const time = liveMatch?.data.time ?? node.updatedAt
  const finalNode: AssistantMessageNode = {
    kind: 'assistant',
    seq: liveMatch?.data.finalNode?.seq ?? 0,
    ...(messageId !== undefined && messageId.length > 0 ? { messageId: messageId as MessageId } : {}),
    time,
    turn,
    step,
    blocks,
    ...(node.model !== undefined
      ? { providerMetadata: { provider: node.model.provider, model: node.model.model } }
      : liveMatch?.data.finalNode?.providerMetadata !== undefined
        ? { providerMetadata: liveMatch.data.finalNode.providerMetadata }
        : {}),
  }

  const stableId = node.placementId ?? node.nodeId
  return {
    key: `context-os:reasoning:${stableId}`,
    id: stableId,
    kind: 'assistant-step',
    target: 'chat',
    anchorSeq: liveMatch?.anchorSeq ?? 0,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data: {
      status: 'settled',
      turn,
      step,
      blocks,
      time,
      finalNode,
    },
  }
}

function buildSingleNativeToolEntry(
  node: ChainNodeView,
  call: ToolCallView,
  result: ToolResultView | undefined,
  liveToolsByCallId: ReadonlyMap<string, ChatNode<'tool-call'>>,
  utils: ChatExtensionHostKit['utils'],
): NativeToolNodeEntry {
  const stableId = node.placementId ?? node.nodeId
  const displayMeta = node.toolMeta?.[call.callId]
  const liveNode = liveToolsByCallId.get(call.callId)
  // Non-destructive projections keep raw `result.content` and rich `displayMeta` intact for human reading.
  const isRawRewrittenPrune = result?.pruned === true && result.projection === undefined

  const hasMetaContentBlocks =
    !isRawRewrittenPrune
    && displayMeta?.contentBlocks !== undefined
    && displayMeta.contentBlocks.length > 0
    && (result === undefined || extractTextFromBlocks(displayMeta.contentBlocks) === result.content)

  const parsedError = isRawRewrittenPrune ? undefined : parseToolError(displayMeta?.error)
  const preservedMeta = isRawRewrittenPrune ? undefined : displayMeta?.meta

  // Fast path: reuse untouched settled native ToolChatData (preserves subCalls, timing, rich card meta & trajectory)
  // ONLY when text, error, metadata, and rich content blocks (identity, count, order) all match.
  if (
    liveNode !== undefined
    && 'kind' in liveNode.data.root
    && !isRawRewrittenPrune
  ) {
    const liveRoot = liveNode.data.root
    const sameCall = liveRoot.name === call.name
      && (liveRoot.call === null || liveRoot.call.argsRaw === call.arguments)
    const expectedError = result?.isError === true
    const liveResultText = extractTextFromBlocks(liveRoot.content)
    const sameText = result === undefined ? liveResultText === '' : liveResultText === result.content
    const sameRichContent = hasMetaContentBlocks
      ? sameJsonValue(liveRoot.content, displayMeta!.contentBlocks)
      : !liveRoot.content.some((block) => !isTextBlock(block))
    const sameMeta = preservedMeta === undefined || sameJsonValue(liveRoot.meta, preservedMeta)
    const sameErrorDetail = parsedError === undefined || sameJsonValue(liveRoot.error, parsedError)
    const sameResult = liveRoot.isError === expectedError
      && sameText
      && sameRichContent
      && sameMeta
      && sameErrorDetail

    if (sameCall && sameResult) {
      return { callId: call.callId, chatNode: liveNode }
    }
  }

  // Rebuild path: historical reload, pruned output, rich-content mismatch, or manually edited/inserted tool node.
  let content: readonly ContentBlock[]
  if (hasMetaContentBlocks) {
    content = displayMeta!.contentBlocks as readonly ContentBlock[]
  } else if (result !== undefined && result.content.length > 0) {
    content = [{ type: 'text', text: result.content }]
  } else {
    content = []
  }

  const root: ToolResultNode = {
    kind: 'tool-result',
    seq: 0,
    time: node.updatedAt,
    callId: call.callId,
    name: call.name,
    args: utils.PartialArguments.fromText(call.arguments),
    call: { name: call.name, argsRaw: call.arguments },
    callTime: null,
    content,
    isError: result?.isError === true,
    ...(parsedError !== undefined ? { error: parsedError } : {}),
    ...(preservedMeta !== undefined ? { meta: preservedMeta } : {}),
    subCalls: [],
  }

  const chatNode: ChatNode<'tool-call'> = {
    key: `context-os:tool:${stableId}:${call.callId}`,
    id: call.callId,
    kind: 'tool-call',
    target: 'chat',
    anchorSeq: 0,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data: { root },
  }

  return { callId: call.callId, chatNode }
}

/**
 * Build or reuse a single native `ChatNode<'tool-call'>` entry for an atomic `tool-pair` node.
 */
export function buildNativeToolPairNode(
  node: ChainNodeView,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
  utils: ChatExtensionHostKit['utils'] = defaultHostUtils,
): NativeToolNodeEntry | null {
  if (node.kind !== 'tool-pair') return null
  const pair = node.body.toolPair
  if (pair === undefined) return null
  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  return buildSingleNativeToolEntry(node, pair.call, pair.result, resolvedIndex.toolsByCallId, utils)
}

/**
 * Build or reuse native `ChatNode<'tool-call'>` entries in original call order, consumable by
 * `renderSlot('conversation.chat.node', ..., { entryKey: 'tool-call' })` -> `ToolCallTree`.
 */
export function buildNativeToolNodes(
  node: ChainNodeView,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
  utils: ChatExtensionHostKit['utils'] = defaultHostUtils,
): Array<NativeToolNodeEntry> {
  const exchange = node.body.toolExchange
  if (exchange === undefined || exchange.calls.length === 0) {
    return []
  }

  const resultsByCallId = new Map<string, ToolResultView>()
  for (const result of exchange.results) {
    resultsByCallId.set(result.callId, result)
  }

  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  const entries: Array<NativeToolNodeEntry> = []

  for (const call of exchange.calls) {
    const result = resultsByCallId.get(call.callId)
    entries.push(buildSingleNativeToolEntry(node, call, result, resolvedIndex.toolsByCallId, utils))
  }

  return entries
}

/**
 * Convert a ContextOS `summary` ChainNodeView into the native `CompactionSummaryNode` consumed by `CompactionItem`.
 */
export function buildNativeCompactionNode(node: ChainNodeView): CompactionSummaryNode {
  const rawSummary = node.effectiveText ?? node.body.text ?? ''
  const summary = rawSummary.trim().length > 0 ? rawSummary : null
  const sourceCount = node.sources?.length ?? node.sources?.length ?? 0
  const shadowedItemCount = sourceCount > 0 ? sourceCount : null
  const shadowedTokenCount = shadowedItemCount !== null && Number.isFinite(node.estimatedTokens)
    ? node.estimatedTokens
    : null

  return {
    kind: 'compaction',
    seq: 0,
    time: node.updatedAt,
    summary,
    summaryEventSeq: null,
    shadowedItemCount,
    shadowedTokenCount,
  }
}

function findMatchingLiveTurnTail(
  node: ChainNodeView,
  liveIndex: LiveNodeIndex,
  allowTurnFallback: boolean,
): ChatNode<'turn-tail'> | undefined {
  const messageId = node.origin?.messageId
  if (messageId !== undefined && messageId.length > 0) {
    const byMsg = liveIndex.turnTailByMessageId.get(messageId)
    if (byMsg !== undefined) return byMsg
  }
  const originTurn = node.origin?.turn
  if (allowTurnFallback && originTurn !== undefined) {
    return liveIndex.closingTurnTailByTurn.get(originTurn)
  }
  return undefined
}

/**
 * Build or reuse a native `ChatNode<'turn-tail'>` for an assistant ContextBlock so the full native
 * footer slot chain (`conversation.chat.turnTail`, `conversation.chat.assistant-actions`,
 * `TurnUsagePanel`, branch & clock) works identically to raw mode.
 */
export function buildNativeTurnTailNode(
  node: ChainNodeView,
  nativeAssistant: ChatNode<'assistant-step'>,
  liveNodeStore: ChatNodeStore,
  allowTurnFallback: boolean,
  liveIndex?: LiveNodeIndex,
): { readonly chatNode: ChatNode<'turn-tail'>; readonly hasNativeUsage: boolean; readonly matchedLive: boolean } {
  const effectiveText = node.effectiveText ?? node.body.text ?? ''
  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  const liveMatch = findMatchingLiveTurnTail(node, resolvedIndex, allowTurnFallback)
  if (liveMatch !== undefined && liveMatch.data.closing !== null) {
    const liveText = extractAssistantText(liveMatch.data.closing.blocks)
    if (liveText === effectiveText && sameJsonValue(liveMatch.data.closing.blocks, nativeAssistant.data.blocks)) {
      return {
        chatNode: liveMatch,
        hasNativeUsage: liveMatch.data.tokenUsage !== undefined,
        matchedLive: true,
      }
    }
    // Keep native turn/seq/usage/messageId intact while updating copied blocks to match ContextOS node state.
    return {
      chatNode: {
        ...liveMatch,
        data: {
          ...liveMatch.data,
          closing: {
            ...liveMatch.data.closing,
            blocks: nativeAssistant.data.blocks,
          },
        },
      },
      hasNativeUsage: liveMatch.data.tokenUsage !== undefined,
      matchedLive: true,
    }
  }

  const stableId = node.placementId ?? node.nodeId
  const turn = node.origin?.turn ?? 0
  const messageId = node.origin?.messageId
  const finalNode: AssistantMessageNode = nativeAssistant.data.finalNode ?? {
    kind: 'assistant',
    seq: 0,
    ...(messageId !== undefined && messageId.length > 0 ? { messageId: messageId as MessageId } : {}),
    time: node.updatedAt,
    turn,
    step: node.origin?.step ?? 0,
    blocks: nativeAssistant.data.blocks,
    ...(node.model !== undefined
      ? { providerMetadata: { provider: node.model.provider, model: node.model.model } }
      : {}),
  }

  const synthetic: ChatNode<'turn-tail'> = {
    key: `context-os:turn-tail:${stableId}`,
    id: `turn-tail:${stableId}`,
    kind: 'turn-tail',
    target: 'chat',
    anchorSeq: 0,
    location: { kind: 'unresolved' },
    visibility: 'visible',
    data: {
      turn,
      seq: 0,
      time: node.updatedAt,
      closing: {
        status: 'settled',
        turn,
        step: nativeAssistant.data.step,
        blocks: nativeAssistant.data.blocks,
        time: node.updatedAt,
        finalNode,
      },
      branchUnavailable: true,
    },
  }
  return { chatNode: synthetic, hasNativeUsage: false, matchedLive: false }
}

const TURN_TRIGGER_SOURCE_KINDS = new Set<string>([
  'goal',
  'agent-message',
  'team-message',
  'subagent-settled',
  'webhook',
  'schedule',
  'tool-jobs',
  'cordis-host-runner',
])

export type NativeContextRenderTarget =
  | { readonly kind: 'context'; readonly chatNode: ChatNode<'context'> }
  | { readonly kind: 'turn-trigger'; readonly chatNode: ChatNode<'turn-trigger'> }

/**
 * Convert a ContextOS first-class `context` node into a native `context` or `turn-trigger` ChatNode
 * for `ContextInjectionRow` / `TurnTriggerNodeView`.
 */
export function buildNativeContextNode(
  node: ChainNodeView,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
  utils: ChatExtensionHostKit['utils'] = defaultHostUtils,
): NativeContextRenderTarget {
  const effectiveText = node.effectiveText ?? node.body.text ?? ''
  const messageId = node.origin?.messageId
  const rawBlocks = node.contentBlocks
  const hasExplicitBlocks = rawBlocks !== undefined
    && rawBlocks.length > 0
    && extractTextFromBlocks(rawBlocks) === effectiveText

  if (messageId !== undefined && messageId.length > 0) {
    const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
    const typed = resolvedIndex.contextById.get(messageId)
    if (typed !== undefined) {
      const liveText = extractTextFromBlocks(typed.data.content)
      const samePayload = hasExplicitBlocks
        ? sameJsonValue(typed.data.content, rawBlocks)
        : (liveText === effectiveText && !typed.data.content.some((b) => !isTextBlock(b)))
      if (samePayload) {
        return typed.kind === 'turn-trigger'
          ? { kind: 'turn-trigger', chatNode: typed }
          : { kind: 'context', chatNode: typed }
      }
    }
  }

  const content: readonly ContentBlock[] = hasExplicitBlocks
    ? (rawBlocks as readonly ContentBlock[])
    : (effectiveText.length > 0 ? [{ type: 'text', text: effectiveText }] : [])

  const source: Record<string, unknown> | null = node.messageSource
    ? { ...node.messageSource }
    : null
  const sourceKind = typeof source?.kind === 'string' ? source.kind : ''
  const isTurnTrigger = node.trigger !== undefined
    ? node.trigger === true
    : (TURN_TRIGGER_SOURCE_KINDS.has(sourceKind) || (sourceKind === 'retry' && content.length === 0))

  const data: ContextMessageNode = {
    kind: 'context',
    seq: 0,
    time: node.updatedAt,
    content,
    source,
    producer: utils.contextProducer(source),
    form: utils.contextForm(source),
  }

  const stableId = node.placementId ?? node.nodeId
  if (isTurnTrigger) {
    return {
      kind: 'turn-trigger',
      chatNode: {
        key: `context-os:turn-trigger:${stableId}`,
        id: stableId,
        kind: 'turn-trigger',
        target: 'chat',
        anchorSeq: 0,
        location: { kind: 'unresolved' },
        visibility: 'visible',
        data,
      },
    }
  }

  return {
    kind: 'context',
    chatNode: {
      key: `context-os:context:${stableId}`,
      id: stableId,
      kind: 'context',
      target: 'chat',
      anchorSeq: 0,
      location: { kind: 'unresolved' },
      visibility: 'visible',
      data,
    },
  }
}

/**
 * Look up a closed turn's elapsed wall-clock duration in milliseconds from the live ChatNodeStore
 * as a fallback when an auto turn-process container does not carry an explicit `durationMs`.
 */
export function findTurnElapsedMs(
  turnNumber: number | undefined,
  liveNodeStore: ChatNodeStore,
  liveIndex?: LiveNodeIndex,
): number | undefined {
  if (turnNumber === undefined) return undefined
  const resolvedIndex = liveIndex ?? getLiveNodeIndex(liveNodeStore)
  return resolvedIndex.turnElapsedMsByTurn.get(turnNumber)
}
