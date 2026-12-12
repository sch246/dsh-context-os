import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  canonicalMessageHashPayload,
  normalizeFoldTargetId,
  orderedFoldPins,
  walkFoldPins,
  ContextConflictError,
  ContextWorkspaceStore,
  SQLITE_DB_FILENAME,
  SafeFileReadError,
  SqliteContextBackend,
  diffKvPrefix,
  estimateCanonicalMessageTokens,
  estimateTokens,
  filterValidToolMeta,
  hasPinnedRecursive,
  hashContent,
  ingestModelStep,
  readSafeWorkspaceFile,
  resolvePlacementChain,
  type AutoGroupMeta,
  type CanonicalMessage,
  type CompiledActiveEntry,
  type CompiledActiveView,
  type CompiledFoldState,
  type ContextCursor,
  type ContextNodeKind,
  type ContextNodeOrigin,
  type ContextOp,
  type ContextSearchHit,
  type ContextSearchOccurrence,
  type ContextSearchOptions,
  type ContextWorkspaceGraph,
  type CrossedBranchPoint,
  type FoldPeekItem,
  type FoldRecord,
  type KvPrefixDiff,
  type LoadedNodeContent,
  type MaterializedContext,
  type MaterializedItem,
  type Placement,
  type RemoveRangePlan,
  type SafeWorkspaceFileReadResult,
  type ToolCallDisplayMeta,
  type ToolCallEntry,
  type ToolResultEntry,
} from '@dsh-context-os/context-store'
import { RunTraceStore } from '@dsh-context-os/run-trace'
import { normalizeDefaultPinRules, type DefaultPinRule } from './default-pin-rules.ts'
import { collectLlmTextStream, isValidModelSelection, parseSummarizeProtocolOutput, type HostRuntimeBridge } from './http.ts'

export type ContextCompactionTrigger = 'manual' | 'pressure' | 'context-overflow'

export interface ContextCompactSessionInput {
  readonly sessionId: string
  readonly trigger: ContextCompactionTrigger
  readonly signal: AbortSignal
}

export interface ContextCompactSessionOutput {
  readonly foldedCount: number
  readonly freedTokens?: number
  readonly summary?: string
}

export interface HostSessionMetadata {
  readonly sessionId: string
  readonly isAcp?: boolean
  readonly agentPreset?: string
  readonly parentSessionId?: string
  readonly isSeeded?: boolean
  readonly origin?: 'main' | 'subagent'
  readonly cwd?: string
}

export interface HostSessionInspector {
  /** Fast synchronous lookup for live in-memory sessions/agents. */
  inspectSync?: (sessionId: string) => HostSessionMetadata | undefined
  /** Authoritative async lookup consulting durable session persistence + preset registry. */
  inspect?: (sessionId: string) => Promise<HostSessionMetadata | undefined>
}

/** Minimal structural DSH message shapes (import-free from DSH internals). */
export interface DshContentBlock {
  type: string
  text?: string
  id?: string
  name?: string
  arguments?: string
  [key: string]: unknown
}

export interface DshMessage {
  readonly id: string
  readonly role: 'system' | 'developer' | 'user' | 'assistant' | 'tool'
  readonly content: readonly DshContentBlock[]
  readonly source: Record<string, unknown>
  readonly toolCallId?: string
  readonly isError?: boolean
}

export interface DshPrepareStepInput {
  readonly sessionId: string
  readonly runId?: string
  readonly cursorId?: string
  readonly prepareKey?: string
  readonly cwd?: string
  readonly turn: number
  readonly step: number
  readonly renderedSystemPrompt: string
  readonly runtimeContext?: DshMessage
  readonly newUserMessages: readonly DshMessage[]
  readonly admittedMessages?: readonly DshMessage[]
  readonly wakingMessageIds?: readonly string[]
  readonly seedMessages?: readonly DshMessage[]
  readonly lineage?: {
    readonly parentSessionId?: string
    readonly isSeeded?: boolean
  }
}

export interface DshPrepareStepReceipt {
  readonly runId?: string
  readonly cursorId: string
  readonly revision: number
  readonly addedPlacementIds: readonly string[]
  readonly addedNodeIds: readonly string[]
}

export interface DshPrepareStepOutput {
  readonly cursorId: string
  readonly revision: number
  readonly receipt: DshPrepareStepReceipt
}

export interface DshTurnEndInput {
  readonly sessionId: string
  readonly runId?: string
  readonly turn: number
  readonly reason: {
    readonly kind: string
    readonly [key: string]: unknown
  }
  readonly cursorId?: string
  readonly startedAt: number
  readonly finishedAt: number
}

export interface DshMaterializeInput {
  readonly sessionId: string
  readonly runId?: string
  readonly turn: number
  readonly step: number
  readonly cursorId?: string
  readonly renderedSystemPrompt: string
  readonly runtimeContext?: DshMessage
  readonly provider: string
  readonly model: string
}

export interface DshMaterializeOutput {
  readonly messages: readonly DshMessage[]
  readonly cursorId: string
  readonly prefixHashes: readonly string[]
}

export interface DshToolEventMeta {
  readonly meta?: unknown
  readonly error?: unknown
  readonly content?: readonly unknown[]
}

export interface DshStepCommitInput {
  readonly sessionId: string
  readonly runId?: string
  readonly turn: number
  readonly step: number
  readonly cursorId: string
  readonly commitKey?: string
  readonly attemptId?: string
  readonly provider: string
  readonly model: string
  readonly requestMessages: readonly DshMessage[]
  readonly prefixHashes: readonly string[]
  readonly toolNames: readonly string[]
  readonly assistant: DshMessage
  readonly toolResults: readonly DshMessage[]
  readonly toolEventMeta?: Readonly<Record<string, DshToolEventMeta>>
  readonly usage?: Record<string, number>
  readonly finishReason: string
  readonly interrupted?: boolean
  readonly startedAt: number
  readonly finishedAt: number
}

export interface DshStepCommitOutput {
  readonly nextCursorId?: string
}

export interface CommitReceipt {
  revision: number
  placementId?: string
  nodeId: string
  origin?: ContextNodeOrigin
  committedAt: number
}

const SYSTEM_NODE_ID = 'n_system'
const RUNTIME_NODE_ID = 'n_runtime_context'

function extractText(blocks: readonly DshContentBlock[]): string {
  return blocks
    .filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text as string)
    .join('\n')
}

function extractReasoning(blocks: readonly DshContentBlock[]): string | undefined {
  const parts = blocks
    .filter((b) => b.type === 'reasoning' && typeof b.text === 'string')
    .map((b) => b.text as string)
  return parts.length > 0 ? parts.join('\n') : undefined
}

function extractNonTextBlocks(blocks: readonly DshContentBlock[]): DshContentBlock[] {
  return blocks.filter((b) => b.type !== 'text' && b.type !== 'reasoning' && b.type !== 'tool-call')
}

type IngestModelStepInputWithBlocks = Parameters<typeof ingestModelStep>[0] & {
  assistantBlocks?: unknown[]
}

type IngestedAtomSpecWithBlocks = ReturnType<typeof ingestModelStep>[number] & {
  contentBlocks?: unknown[]
}

type CanonicalAssistantMessage = Extract<CanonicalMessage, { role: 'assistant' }>
type CanonicalToolMessage = Extract<CanonicalMessage, { role: 'tool' }>

type CanonicalAssistantMessageWithBlocks = CanonicalAssistantMessage & {
  contentBlocks?: unknown[]
}

const PI_AI_REPLAY_SUPPORTED_VERSION = 2
const PI_AI_REPLAY_STOP_REASONS = new Set(['stop', 'length', 'toolUse', 'error', 'aborted'])
const DEEPSEEK_MESSAGES_REPLAY_SUPPORTED_VERSION = 1
const REPLAY_BLOCK_TYPES = new Set(['text', 'reasoning', 'tool-call'])

function isStructuredReplayEnvelope(rec: Record<string, unknown>): boolean {
  return 'response' in rec || 'blocks' in rec || 'kind' in rec || 'version' in rec
}

function isValidReplayWireBlock(block: DshContentBlock | undefined): boolean {
  if (!block || typeof block !== 'object') return false
  if (block.type === 'text' || block.type === 'reasoning') {
    return typeof block.text === 'string'
  }
  if (block.type === 'tool-call') {
    return (
      typeof block.id === 'string'
      && typeof block.name === 'string'
      && typeof block.arguments === 'string'
    )
  }
  return false
}

function isPiAiReplayCompatibleWithBlocks(
  response: Record<string, unknown>,
  rec: Record<string, unknown>,
  blocks: readonly DshContentBlock[],
  source?: { provider: string; model: string },
): boolean {
  if (response['version'] !== PI_AI_REPLAY_SUPPORTED_VERSION) return false
  for (const key of ['api', 'provider', 'model'] as const) {
    if (typeof response[key] !== 'string' || (response[key] as string).length === 0) {
      return false
    }
  }
  if (typeof response['stopReason'] !== 'string' || !PI_AI_REPLAY_STOP_REASONS.has(response['stopReason'])) {
    return false
  }
  for (const optKey of ['responseModel', 'responseId', 'providerThinkingLevel', 'prefixDigest'] as const) {
    if (response[optKey] !== undefined && typeof response[optKey] !== 'string') {
      return false
    }
  }
  if (source !== undefined) {
    if (response['provider'] !== source.provider || response['model'] !== source.model) {
      return false
    }
  }
  const rawBlocks = rec['blocks']
  if (!Array.isArray(rawBlocks) || rawBlocks.length !== blocks.length) {
    return false
  }
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const rb = rawBlocks[i]
    if (typeof rb !== 'object' || rb === null || Array.isArray(rb)) return false
    const rbRec = rb as Record<string, unknown>
    const rbType = rbRec['type']
    if (typeof rbType !== 'string' || !REPLAY_BLOCK_TYPES.has(rbType)) return false
    for (const sigKey of ['textSignature', 'thinkingSignature', 'thoughtSignature', 'namespace'] as const) {
      if (rbRec[sigKey] !== undefined && typeof rbRec[sigKey] !== 'string') return false
    }
    if (rbRec['redacted'] !== undefined && typeof rbRec['redacted'] !== 'boolean') return false
    const wireBlock = blocks[i]
    if (!isValidReplayWireBlock(wireBlock) || wireBlock!.type !== rbType) return false
  }
  return blocks.length > 0
}

function isDeepSeekMessagesReplayCompatibleWithBlocks(
  response: Record<string, unknown>,
  rec: Record<string, unknown>,
  blocks: readonly DshContentBlock[],
  source?: { provider: string; model: string },
): boolean {
  if (response['version'] !== DEEPSEEK_MESSAGES_REPLAY_SUPPORTED_VERSION) return false
  if (typeof response['model'] !== 'string' || response['model'].length === 0) return false
  if (source !== undefined && response['model'] !== source.model) return false
  const rawBlocks = rec['blocks']
  if (!Array.isArray(rawBlocks) || rawBlocks.length !== blocks.length || blocks.length === 0) {
    return false
  }
  for (let i = 0; i < rawBlocks.length; i += 1) {
    const rb = rawBlocks[i]
    if (typeof rb !== 'object' || rb === null || Array.isArray(rb)) return false
    const rbRec = rb as Record<string, unknown>
    const rbType = rbRec['type']
    if (typeof rbType !== 'string' || !REPLAY_BLOCK_TYPES.has(rbType)) return false
    if (
      rbRec['signature'] !== undefined
      && (rbType !== 'reasoning' || typeof rbRec['signature'] !== 'string')
    ) {
      return false
    }
    const wireBlock = blocks[i]
    if (!isValidReplayWireBlock(wireBlock) || wireBlock!.type !== rbType) return false
  }
  return true
}

function isReplayStateCompatibleWithBlocks(
  replayState: unknown,
  blocks: readonly DshContentBlock[],
  source?: { provider: string; model: string },
): boolean {
  if (
    replayState === undefined
    || replayState === null
    || typeof replayState !== 'object'
    || Array.isArray(replayState)
  ) {
    return false
  }
  const rec = replayState as Record<string, unknown>

  if (isStructuredReplayEnvelope(rec)) {
    const rawResponse = rec['response']
    if (typeof rawResponse !== 'object' || rawResponse === null || Array.isArray(rawResponse)) {
      return false
    }
    const response = rawResponse as Record<string, unknown>
    switch (response['kind']) {
      case 'pi-ai':
        return isPiAiReplayCompatibleWithBlocks(response, rec, blocks, source)
      case 'deepseek-messages':
        return isDeepSeekMessagesReplayCompatibleWithBlocks(response, rec, blocks, source)
      default:
        return false
    }
  }

  // Opaque non-structured adapter replay token: require non-empty blocks and reject empty-thinking-only payloads.
  if (blocks.length === 0) return false
  return blocks.some((b) => !(b.type === 'reasoning' && (!b.text || b.text.length === 0)))
}

/**
 * Shared rich tool-result block resolver used by wire serialization (`toDshMessage`),
 * effective materialization re-hashing, and token budgeting. Looks up `toolMeta` by
 * `msg.originalCallId ?? msg.callId` so deduplicated `[G, G]` copies preserve rich blocks
 * while keeping their unique wire `callId`.
 */
function resolveToolResultContentBlocks(
  store: ContextWorkspaceStore,
  msg: CanonicalToolMessage,
): DshContentBlock[] | undefined {
  const node = store.getNodeMeta(msg.nodeId)
  if (!node) return undefined
  const loadedBody = store.getNodeBody(msg.nodeId)
  const validMeta = filterValidToolMeta(node, loadedBody?.toolExchange ?? loadedBody?.toolPair)
  const lookupCallId = msg.originalCallId ?? msg.callId
  const toolMetaBlocks = validMeta?.[lookupCallId]?.contentBlocks as readonly DshContentBlock[] | undefined
  if (
    Array.isArray(toolMetaBlocks)
    && toolMetaBlocks.length > 0
    && extractNonTextBlocks(toolMetaBlocks).length > 0
    && extractText(toolMetaBlocks) === msg.content
  ) {
    return toolMetaBlocks.map((b) => structuredClone(b))
  }
  return undefined
}

function buildProtocolNeutralAssistantBlocks(msg: CanonicalAssistantMessage): DshContentBlock[] {
  const blocks: DshContentBlock[] = []
  if (msg.reasoning && msg.reasoning.length > 0) {
    blocks.push({ type: 'reasoning', text: msg.reasoning })
  }
  if (msg.content.length > 0) {
    blocks.push({ type: 'text', text: msg.content })
  }
  if (msg.toolCalls) {
    for (const call of msg.toolCalls) {
      blocks.push({
        type: 'tool-call',
        id: call.callId,
        name: call.name,
        arguments: call.arguments,
      })
    }
  }
  return blocks
}

function resolveAssistantWirePayload(
  msg: CanonicalAssistantMessage,
  store: ContextWorkspaceStore,
  fallbackModel?: { provider: string; model: string },
): {
  canonical: CanonicalAssistantMessage | null
  dshMessage: DshMessage | null
  degraded: boolean
} {
  const node = store.getNodeMeta(msg.nodeId)
  const sourceModel = node?.model ?? fallbackModel
  const wireModel = sourceModel ?? { provider: 'unknown', model: 'unknown' }
  const assistantMsg = msg as CanonicalAssistantMessageWithBlocks
  const nativeBlocks =
    Array.isArray(assistantMsg.contentBlocks) && assistantMsg.contentBlocks.length > 0
      ? (structuredClone(assistantMsg.contentBlocks) as DshContentBlock[])
      : undefined

  let nativeReplayRejected = false
  if (assistantMsg.replayState !== undefined && nativeBlocks !== undefined) {
    if (isReplayStateCompatibleWithBlocks(assistantMsg.replayState, nativeBlocks, sourceModel)) {
      return {
        canonical: msg,
        dshMessage: {
          id: `ctx_${msg.nodeId}_ast`,
          role: 'assistant',
          content: nativeBlocks,
          source: {
            kind: 'model',
            provider: wireModel.provider,
            model: wireModel.model,
            replayState: structuredClone(assistantMsg.replayState),
          },
        },
        degraded: false,
      }
    }
    nativeReplayRejected = true
  }

  const blocks = buildProtocolNeutralAssistantBlocks(msg)
  const canAttachReplayState =
    !nativeReplayRejected
    && msg.replayState !== undefined
    && isReplayStateCompatibleWithBlocks(msg.replayState, blocks, sourceModel)

  if (blocks.length === 0) {
    return {
      canonical: null,
      dshMessage: null,
      degraded: true,
    }
  }

  const degraded =
    nativeReplayRejected
    || (msg.replayState !== undefined && !canAttachReplayState)
    || (assistantMsg.contentBlocks !== undefined && assistantMsg.contentBlocks.length > 0)

  const canonical: CanonicalAssistantMessage = degraded
    ? {
        role: 'assistant',
        content: msg.content,
        ...(msg.reasoning !== undefined ? { reasoning: msg.reasoning } : {}),
        ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
        nodeId: msg.nodeId,
      }
    : msg

  return {
    canonical,
    dshMessage: {
      id: `ctx_${msg.nodeId}_ast`,
      role: 'assistant',
      content: blocks,
      source: {
        kind: 'model',
        provider: wireModel.provider,
        model: wireModel.model,
        ...(canAttachReplayState ? { replayState: structuredClone(msg.replayState) } : {}),
      },
    },
    degraded,
  }
}

function graphNodeContains(
  graph: ContextWorkspaceGraph,
  rootNodeId: string,
  targetNodeId: string,
  ancestors = new Set<string>(),
): boolean {
  if (rootNodeId === targetNodeId) return true
  if (ancestors.has(rootNodeId)) return false
  const node = graph.nodes[rootNodeId]
  if (!node || node.kind !== 'container' || !node.children?.length) return false
  const nextAncestors = new Set(ancestors)
  nextAncestors.add(rootNodeId)
  return node.children.some((cid) => graphNodeContains(graph, cid, targetNodeId, nextAncestors))
}

function shortTitle(prefix: string, text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim()
  if (!oneLine) return prefix
  return oneLine.length <= 42 ? `${prefix}: ${oneLine}` : `${prefix}: ${oneLine.slice(0, 42)}…`
}

function readNonEmptyString(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key]
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function collectSourceListField(record: Record<string, unknown>, listKey: string, fieldKey: string): string[] {
  const list = record[listKey]
  if (!Array.isArray(list)) return []
  const seen: string[] = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const val = readNonEmptyString(item as Record<string, unknown>, fieldKey)
    if (val && !seen.includes(val)) seen.push(val)
  }
  return seen
}

function baseFileName(filePath: string): string {
  const parts = filePath.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? filePath
}

function formatContextNodeTitle(source: Record<string, unknown>, role: DshMessage['role']): string {
  const kind = readNonEmptyString(source, 'kind')
  if (kind === 'agent-instructions') {
    const paths = collectSourceListField(source, 'changes', 'path').map(baseFileName)
    if (paths.length > 0) {
      const joined = paths.slice(0, 3).join(', ') + (paths.length > 3 ? ` 等 ${paths.length} 项` : '')
      return `工作区指令 · ${joined}`
    }
    return '工作区指令'
  }
  if (kind === 'skill-catalog') {
    const entries = Array.isArray(source['entries']) ? source['entries'] : undefined
    return entries ? `技能目录 (${entries.length})` : '技能目录'
  }
  if (kind === 'skill-invocation') {
    const name = readNonEmptyString(source, 'name')
    return name ? `技能加载 · ${name}` : '技能加载'
  }
  if (kind === 'runtime-context') {
    const sections = collectSourceListField(source, 'sections', 'name')
    if (sections.length > 0) {
      const joined = sections.slice(0, 3).join(', ') + (sections.length > 3 ? ` +${sections.length - 3}` : '')
      return `运行环境 · ${joined}`
    }
    return '运行环境'
  }
  if (kind === 'time-context') return '时间采样'
  if (kind === 'tmux-context') return '终端环境'
  if (kind === 'session-reference') {
    const labels = collectSourceListField(source, 'references', 'label')
    return labels.length > 0 ? `会话召回 · ${labels.slice(0, 2).join(', ')}` : '会话召回'
  }
  if (kind === 'tool-registry') return '工具变更'
  if (kind === 'schedule') return '定时触发'
  if (kind === 'tool-jobs') return '后台任务通知'
  if (kind === 'subagent-settled') return '子代理完成'
  if (kind === 'agent-message') return '代理消息'
  if (kind === 'team-message') return '团队消息'
  if (kind === 'webhook') return 'Webhook 触发'
  if (kind === 'retry') return '重试触发'
  const summary = readNonEmptyString(source, 'summary')
  if (summary) {
    const clipped = summary.length <= 36 ? summary : `${summary.slice(0, 36)}…`
    return kind ? `${kind} · ${clipped}` : clipped
  }
  if (kind) return `上下文 · ${kind}`
  return role === 'developer' ? '开发者上下文' : '上下文注入'
}

type ClassifiedInputMessage =
  | { action: 'skip' }
  | {
      action: 'create'
      kind: 'user' | 'context'
      title: string
      text: string
      contentBlocks?: DshContentBlock[]
      messageSource: Record<string, unknown>
      messageRole?: 'developer'
      trigger?: true
      requestId?: string
    }

function classifyDshMessage(
  msg: DshMessage,
  options: {
    wakingIds?: ReadonlySet<string>
    userTitlePrefix: string
  },
): ClassifiedInputMessage {
  const source = msg.source && typeof msg.source === 'object' ? msg.source : {}
  const sourceKind = readNonEmptyString(source, 'kind')
  if (msg.role === 'system' || sourceKind === 'context-os-continue') {
    return { action: 'skip' }
  }
  if (msg.role !== 'user' && msg.role !== 'developer') {
    return { action: 'skip' }
  }

  const text = extractText(msg.content)
  const extras = extractNonTextBlocks(msg.content)

  // Strict allowlist matching native DSH ui-chat: only role==='user' && source.kind==='user' is a human message
  if (msg.role === 'user' && sourceKind === 'user') {
    if (text.length === 0 && extras.length === 0) return { action: 'skip' }
    const requestId = readNonEmptyString(source, 'rpcId') ?? readNonEmptyString(source, 'requestId')
    return {
      action: 'create',
      kind: 'user',
      title: shortTitle(options.userTitlePrefix, text || '[Attachment]'),
      text,
      ...(extras.length > 0 ? { contentBlocks: msg.content.map((b) => structuredClone(b)) } : {}),
      messageSource: structuredClone(source),
      ...(requestId !== undefined ? { requestId } : {}),
    }
  }

  const isEmptyRetry = msg.role === 'user' && sourceKind === 'retry' && msg.content.length === 0
  const isWaking = isEmptyRetry || Boolean(msg.id && options.wakingIds?.has(msg.id))
  if (!isEmptyRetry && text.length === 0 && extras.length === 0) {
    return { action: 'skip' }
  }

  return {
    action: 'create',
    kind: 'context',
    title: formatContextNodeTitle(source, msg.role),
    text,
    ...(extras.length > 0 ? { contentBlocks: msg.content.map((b) => structuredClone(b)) } : {}),
    messageSource: structuredClone(source),
    ...(msg.role === 'developer' ? { messageRole: 'developer' } : {}),
    ...(isWaking ? { trigger: true } : {}),
  }
}

function formatAutoGroupTitle(durationMs?: number): string {
  if (durationMs === undefined || durationMs <= 0) return '已完成'
  if (durationMs < 1000) return '已完成，用时 <1 秒'
  const totalSeconds = Math.round(durationMs / 1000)
  if (totalSeconds < 60) return `已完成，用时 ${totalSeconds} 秒`
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return seconds > 0 ? `已完成，用时 ${minutes} 分 ${seconds} 秒` : `已完成，用时 ${minutes} 分`
}

function formatCursorId(cursor: ContextCursor): string {
  if (cursor.kind === 'placement') return `placement:${cursor.placementId}`
  if (cursor.kind === 'slice') return `slice:${cursor.sliceId}`
  return 'empty'
}

interface ActiveTurnTracker {
  sessionId: string
  runId: string
  turn: number
  startedAt: number
  writeCursorId: string
  following: boolean
  lastFollowingCursorEpoch: number
  openingPlacementId?: string
  turnPlacementIds: string[]
  steeringPlacementIds: Set<string>
  hasInterleavedInput: boolean
  lastCommittedPlacementId?: string
  stepCount: number
  preparedReceipts: Map<string, DshPrepareStepOutput>
}

function assertValidSessionId(sessionId: string): void {
  if (
    typeof sessionId !== 'string'
    || sessionId.trim().length === 0
    || sessionId === '.'
    || sessionId === '..'
    || sessionId.includes('/')
    || sessionId.includes('\\')
    || sessionId.includes('..')
    || /[\x00-\x1f\x7f]/.test(sessionId)
  ) {
    throw new Error(`Invalid sessionId "${String(sessionId)}"`)
  }
}

function sanitizeSessionDir(sessionId: string): string {
  assertValidSessionId(sessionId)
  if (/^[a-zA-Z0-9._-]+$/.test(sessionId) && sessionId !== '.' && sessionId !== '..') {
    return sessionId
  }
  const safePrefix = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 48) || 'sess'
  const digest = hashContent(sessionId).slice(0, 12)
  return `${safePrefix}__${digest}`
}

function isAcpPresetName(preset?: string): boolean {
  const lower = (preset ?? '').toLowerCase()
  return (
    lower.includes('acp')
    || lower.startsWith('claude-code')
    || lower.startsWith('codex-acp')
  )
}

const MAX_RECENT_COMMITS = 20

export class DshContextManager {
  readonly rootDir: string
  private readonly stores = new Map<string, ContextWorkspaceStore>()
  private readonly traces = new Map<string, RunTraceStore>()
  /** Remembers last known model attribution (including reasoningEffort) for assistant nodes and summarize fallback. */
  private readonly lastModel = new Map<string, { provider: string; model: string; reasoningEffort?: string }>()
  /** Recent commit receipts per session for zero-flicker streaming handoff in native ui-chat. */
  private readonly recentCommitsBySession = new Map<string, CommitReceipt[]>()
  /** Tracks authoritative ACP sessions verified via host services (never polluted by unverified client hints). */
  private readonly authoritativeAcpSessions = new Set<string>()
  /** Tracks authoritative host metadata cache keyed by sessionId. */
  private readonly hostMetaCache = new Map<string, HostSessionMetadata>()
  /** Idempotency registry for onStepCommitted keyed by commitKey -> resulting nextCursorId. */
  private readonly committedStepKeys = new Map<string, string | undefined>()
  /** Non-destructive memory of the latest host-rendered system prompt per session. */
  private readonly latestHostSystemPrompt = new Map<string, string>()
  /** Per-turn trackers keyed by `${sessionId}:${turn}` for run cursor ownership & turn-end solidification. */
  private readonly activeTurns = new Map<string, ActiveTurnTracker>()
  /** Secondary index of active runs keyed by `runId`. */
  private readonly activeTurnsByRunId = new Map<string, ActiveTurnTracker>()
  private runtimeBridge: HostRuntimeBridge | undefined
  private compactKeepRecentTurns = 2
  private defaultPinRules: readonly DefaultPinRule[] | { get(): readonly DefaultPinRule[] | undefined } = normalizeDefaultPinRules(undefined)
  private hostInspector: HostSessionInspector | undefined
  private readonly logger: { warn(msg: string): void } | undefined

  constructor(rootDir: string, hostInspector?: HostSessionInspector, logger?: { warn(msg: string): void }) {
    this.rootDir = resolve(rootDir)
    this.hostInspector = hostInspector
    this.logger = logger
    mkdirSync(this.rootDir, { recursive: true })
  }

  setRuntimeBridge(bridge: HostRuntimeBridge): void {
    this.runtimeBridge = bridge
  }

  /** Change defaults for future message nodes without modifying existing pins; live sources are read on creation. */
  setDefaultPinRules(rules: readonly DefaultPinRule[] | { get(): readonly DefaultPinRule[] | undefined } | undefined): void {
    if (rules !== undefined && 'get' in rules) {
      normalizeDefaultPinRules(rules.get())
      this.defaultPinRules = rules
    } else {
      this.defaultPinRules = normalizeDefaultPinRules(rules)
    }
  }

  private isPinnedByDefault(kind: ContextNodeKind): boolean {
    const rules = 'get' in this.defaultPinRules ? normalizeDefaultPinRules(this.defaultPinRules.get()) : this.defaultPinRules
    return rules.some((rule) => rule.kind === kind)
  }

  setCompactKeepRecentTurns(turns: number): void {
    if (!Number.isSafeInteger(turns) || turns < 0) {
      throw new Error('compactKeepRecentTurns must be a non-negative integer')
    }
    this.compactKeepRecentTurns = turns
  }

  /** Fold older active conversation entries into a reversible branch-tail summary. */
  async compactSession(input: ContextCompactSessionInput): Promise<ContextCompactSessionOutput | null> {
    input.signal.throwIfAborted()
    const { sessionId, trigger } = input
    if (!this.handlesSession(sessionId) || !this.hasWorkspace(sessionId) || trigger === 'pressure') return null

    const store = this.getStore(sessionId)
    store.reload()
    const materialized = store.materialize()
    const graph = store.getGraph()
    if (graph.activeCursor.kind !== 'placement') return null
    // The store compiler supplies SQLite body hashes for fold staleness checks.
    const { entries } = store.getCompiledActiveView()
    if (entries.length === 0) return null
    const expectedRevision = graph.revision ?? 0
    const keepTurns = trigger === 'context-overflow'
      ? Math.min(this.compactKeepRecentTurns, 1)
      : this.compactKeepRecentTurns
    const userIndices = entries.flatMap((entry, index) =>
      entry.kind === 'placement' && graph.nodes[entry.nodeId]?.kind === 'user' ? [index] : [])
    if (keepTurns > 0 && userIndices.length <= keepTurns) return null
    const cutIdx = keepTurns === 0 ? entries.length : userIndices[userIndices.length - keepTurns]!
    let startIdx = 0
    while (startIdx < cutIdx) {
      const entry = entries[startIdx]!
      const node = graph.nodes[entry.nodeId]
      if (entry.kind !== 'placement' || !node || !(
        node.kind === 'system' || node.kind === 'runtime-context'
        || node.messageSource?.['kind'] === 'runtime-context'
      )) break
      startIdx += 1
    }
    const targetEntries = entries.slice(startIdx, cutIdx)
    if (targetEntries.length === 0) return null
    if (targetEntries.length === 1) {
      const entry = targetEntries[0]!
      if (entry.kind === 'fold' || hasPinnedRecursive(graph, entry.nodeId)) return null
    }
    const placementIds = targetEntries.flatMap((entry) => entry.kind === 'placement' ? [entry.placementId] : [])
    const foldIds = targetEntries.flatMap((entry) => entry.kind === 'fold' ? [entry.foldId] : [])
    const targetIds = targetEntries.map((entry) => entry.kind === 'fold' ? entry.foldId : entry.kind === 'placement' ? entry.placementId : '')
    const targetSet = new Set(targetIds)
    const beforeTokens = materialized.items.reduce((sum, item) =>
      targetSet.has(item.foldId ?? item.placementId ?? '') ? sum + item.estimatedTokens : sum, 0)

    const runtime = this.runtimeBridge
    if (!runtime?.streamLlm) {
      throw new Error('Context compaction requires the host LLM streaming service')
    }
    const selection = [
      runtime.getAgent?.(sessionId)?.model?.current?.(),
      this.getLastModelSelection(sessionId),
      runtime.getDefaultModel?.(),
    ].find(isValidModelSelection)
    if (!selection) throw new ContextSummarizeError('No model available for context compaction; select a session model first', 'NO_MODEL_AVAILABLE')
    const built = this.buildSummarizeMessages(sessionId, { placementIds, foldIds, targetIds })
    input.signal.throwIfAborted()
    const collected = await collectLlmTextStream(runtime.streamLlm({
      ...selection,
      messages: built.messages,
      maxTokens: 4096,
      sessionId,
      signal: input.signal,
    }))
    input.signal.throwIfAborted()
    const finishKind = collected.finishReason?.kind
    if (!finishKind || !['stop', 'end_turn', 'end-turn', 'completed'].includes(finishKind)) {
      throw new ContextSummarizeError(`Context compaction summary did not complete (${finishKind ?? 'incomplete stream'})`, 'LLM_ERROR')
    }
    const parsed = parseSummarizeProtocolOutput(collected.text.trim(), built.defaultTitle, built.segmentCount)
    if (!parsed?.summaryText.trim()) {
      throw new ContextSummarizeError('Context compaction returned an empty summary', 'EMPTY_OUTPUT')
    }
    const summary = parsed.summaryText.trim()
    store.applyOp({
      type: 'range.fold', placementIds, foldIds, targetIds,
      summaryTitle: parsed.suggestedTitle, summaryText: summary,
    }, { expectedRevision })
    return { foldedCount: targetEntries.length, freedTokens: Math.max(0, beforeTokens - estimateTokens(summary)), summary }
  }

  setHostInspector(inspector: HostSessionInspector): void {
    this.hostInspector = inspector
  }

  getWorkspaceDir(sessionId: string): string {
    return join(this.rootDir, sanitizeSessionDir(sessionId))
  }

  hasWorkspace(sessionId: string): boolean {
    try {
      const dir = this.getWorkspaceDir(sessionId)
      return SqliteContextBackend.exists(dir) || existsSync(join(dir, 'graph.yaml'))
    } catch {
      return false
    }
  }

  closeSession(sessionId: string): void {
    const store = this.stores.get(sessionId)
    this.stores.delete(sessionId)
    this.traces.delete(sessionId)
    if (store) {
      try {
        store.close()
      } catch {
        // Ignore already-closed handle
      }
    }
  }

  close(): void {
    for (const store of this.stores.values()) {
      try {
        store.close()
      } catch {
        // Ignore already-closed handle
      }
    }
    this.stores.clear()
    this.traces.clear()
  }

  getStore(sessionId: string, cwd?: string): ContextWorkspaceStore {
    assertValidSessionId(sessionId)
    let store = this.stores.get(sessionId)
    if (!store) {
      const dir = this.getWorkspaceDir(sessionId)
      store = ContextWorkspaceStore.openOrCreate(dir, {
        id: sessionId,
        title: `Session ${sessionId}`,
        ...(cwd !== undefined ? { projectRoot: cwd } : {}),
      })
      this.stores.set(sessionId, store)
    }
    return store
  }

  getTraceStore(sessionId: string): RunTraceStore {
    assertValidSessionId(sessionId)
    let trace = this.traces.get(sessionId)
    if (!trace) {
      trace = new RunTraceStore(this.getWorkspaceDir(sessionId))
      this.traces.set(sessionId, trace)
    }
    return trace
  }

  /** Resolve the last model used by this session (in-memory first, then persisted RunTrace). */
  getLastModelSelection(
    sessionId: string,
  ): { provider: string; model: string; reasoningEffort?: string } | undefined {
    const cached = this.lastModel.get(sessionId)
    if (cached && cached.provider && cached.model && cached.provider !== 'unknown' && cached.model !== 'unknown') {
      return { ...cached }
    }
    if (!this.hasWorkspace(sessionId)) return undefined
    const latest = this.getTraceStore(sessionId).latest()
    if (latest?.provider && latest?.model && latest.provider !== 'unknown' && latest.model !== 'unknown') {
      const selection: { provider: string; model: string; reasoningEffort?: string } = {
        provider: latest.provider,
        model: latest.model,
        ...(latest.reasoningEffort ? { reasoningEffort: latest.reasoningEffort } : {}),
      }
      this.lastModel.set(sessionId, selection)
      return { ...selection }
    }
    return undefined
  }

  handlesSession(sessionId: string): boolean {
    const meta = this.hostInspector?.inspectSync?.(sessionId) ?? this.hostMetaCache.get(sessionId)
    if (meta) {
      this.hostMetaCache.set(sessionId, meta)
      if (meta.isAcp || isAcpPresetName(meta.agentPreset)) {
        this.authoritativeAcpSessions.add(sessionId)
        return false
      }
    }
    if (this.authoritativeAcpSessions.has(sessionId)) {
      return false
    }
    return true
  }

  async inspectHostSession(sessionId: string): Promise<HostSessionMetadata | undefined> {
    assertValidSessionId(sessionId)
    const syncMeta = this.hostInspector?.inspectSync?.(sessionId)
    if (syncMeta) {
      this.hostMetaCache.set(sessionId, syncMeta)
      if (syncMeta.isAcp || isAcpPresetName(syncMeta.agentPreset)) {
        this.authoritativeAcpSessions.add(sessionId)
      }
      return syncMeta
    }
    if (this.hostInspector?.inspect) {
      try {
        const asyncMeta = await this.hostInspector.inspect(sessionId)
        if (asyncMeta) {
          this.hostMetaCache.set(sessionId, asyncMeta)
          if (asyncMeta.isAcp || isAcpPresetName(asyncMeta.agentPreset)) {
            this.authoritativeAcpSessions.add(sessionId)
          }
          return asyncMeta
        }
      } catch {
        // Fall through to cached state on transient inspection failure
      }
    }
    return this.hostMetaCache.get(sessionId)
  }

  /**
   * Safely read a UTF-8 text file within the session's allowed workspace/project root.
   * Reuses the same realpath containment, regular-file, binary, and 512 KiB guards as live file-ref materialization.
   */
  async readWorkspaceFile(sessionId: string, filePath: string): Promise<SafeWorkspaceFileReadResult> {
    assertValidSessionId(sessionId)
    const trimmedPath = typeof filePath === 'string' ? filePath.trim() : ''
    if (!trimmedPath) {
      throw new SafeFileReadError('EMPTY_PATH', 400, 'File path cannot be empty')
    }

    let projectRoot: string | undefined
    let workspaceRoot: string | undefined
    if (this.hasWorkspace(sessionId)) {
      const store = this.getStore(sessionId)
      const graph = store.getGraph()
      projectRoot = graph.projectRoot
      workspaceRoot = store.dir
    }

    const hostMeta = await this.inspectHostSession(sessionId)
    const sessionCwd = hostMeta?.cwd

    const baseRoot = projectRoot ?? workspaceRoot ?? sessionCwd
    const allowedRoots: string[] = []
    for (const candidate of [projectRoot, workspaceRoot, sessionCwd]) {
      if (candidate && candidate.trim().length > 0 && !allowedRoots.includes(candidate)) {
        allowedRoots.push(candidate)
      }
    }

    if (!baseRoot || allowedRoots.length === 0) {
      throw new SafeFileReadError(
        'NO_ROOT',
        400,
        '当前会话尚未初始化工作区且未提供工作目录，无法读取文件',
      )
    }

    return readSafeWorkspaceFile(trimmedPath, {
      baseRoot,
      allowedRoots,
    })
  }

  /** Authoritative write permission check covering HTTP routes and context_* tools. */
  async assertWritable(sessionId: string, hint?: WorkspaceSessionHint): Promise<void> {
    assertValidSessionId(sessionId)
    const caps = await this.resolveSessionCapabilitiesAsync(sessionId, hint)
    if (caps.driver === 'acp') {
      throw new ContextForbiddenError(caps.reason || 'ACP 外部代理会话不支持改写上下文')
    }
  }

  assertWritableSync(sessionId: string, hint?: WorkspaceSessionHint): void {
    assertValidSessionId(sessionId)
    const caps = this.resolveSessionCapabilities(sessionId, hint)
    if (caps.driver === 'acp') {
      throw new ContextForbiddenError(caps.reason || 'ACP 外部代理会话不支持改写上下文')
    }
  }

  private ensureSystemRoot(
    store: ContextWorkspaceStore,
    sessionId: string,
    renderedSystemPrompt: string,
  ): void {
    this.latestHostSystemPrompt.set(sessionId, renderedSystemPrompt)
    if (!store.getNodeMeta(SYSTEM_NODE_ID)) {
      const activeCursor = store.getActiveCursor()
      store.applyOps(
        [
          {
            type: 'node.create',
            id: SYSTEM_NODE_ID,
            kind: 'system',
            title: 'System Prompt',
            text: renderedSystemPrompt,
            pinned: this.isPinnedByDefault('system'),
          },
          {
            type: 'placement.append',
            id: 'p_system',
            nodeId: SYSTEM_NODE_ID,
            parentId: null,
            moveCursor: activeCursor.kind === 'empty',
          },
        ],
        { recordUndo: false },
      )
    }
  }

  /**
   * Permanently detach UI `activeCursor` following for all in-flight runs on `sessionId`.
   * Called whenever the user navigates branches/slices/cursor via HTTP; even navigating back
   * to the same placement later will not automatically re-attach following.
   */
  notifyUserNavigation(sessionId: string): void {
    for (const tracker of this.activeTurns.values()) {
      if (tracker.sessionId === sessionId) {
        tracker.following = false
      }
    }
    for (const tracker of this.activeTurnsByRunId.values()) {
      if (tracker.sessionId === sessionId) {
        tracker.following = false
      }
    }
  }

  private findActiveTurnTracker(sessionId: string, turn: number, runId?: string): ActiveTurnTracker | undefined {
    if (runId) {
      const byRun = this.activeTurnsByRunId.get(runId)
      if (byRun) return byRun
    }
    return this.activeTurns.get(`${sessionId}:${turn}`)
  }

  private checkTrackerStillFollowing(
    store: ContextWorkspaceStore,
    tracker: ActiveTurnTracker,
    expectedCursorId?: string,
  ): boolean {
    if (!tracker.following) return false
    const activeId = formatCursorId(store.getActiveCursor())
    const targetId = expectedCursorId ?? tracker.writeCursorId
    return store.getCursorEpoch() === tracker.lastFollowingCursorEpoch && activeId === targetId
  }

  private isTrackerStillFollowing(
    store: ContextWorkspaceStore,
    tracker: ActiveTurnTracker,
    expectedCursorId?: string,
  ): boolean {
    const stillFollowing = this.checkTrackerStillFollowing(store, tracker, expectedCursorId)
    if (!stillFollowing) {
      tracker.following = false
    }
    return stillFollowing
  }

  private getLatestRuntimeContextText(store: ContextWorkspaceStore, cursor?: ContextCursor): string | undefined {
    const compiledView = store.getCompiledActiveView(cursor)
    const scanNode = (nodeId: string, visited = new Set<string>()): string | undefined => {
      if (visited.has(nodeId)) return undefined
      visited.add(nodeId)
      const node = store.getNodeMeta(nodeId)
      if (!node) return undefined
      if (node.kind === 'container') {
        const children = node.children ?? []
        for (let i = children.length - 1; i >= 0; i -= 1) {
          const hit = scanNode(children[i]!, visited)
          if (hit !== undefined) return hit
        }
        return undefined
      }
      if (
        node.kind === 'runtime-context'
        || (node.kind === 'context' && node.messageSource?.['kind'] === 'runtime-context')
      ) {
        return store.getNodeBody(node.id)?.text ?? node.inlineText ?? ''
      }
      return undefined
    }

    for (let i = compiledView.entries.length - 1; i >= 0; i -= 1) {
      const entry = compiledView.entries[i]!
      if (entry.kind === 'fold') {
        for (let j = entry.state.pinnedSources.length - 1; j >= 0; j -= 1) {
          const hit = scanNode(entry.state.pinnedSources[j]!.nodeId)
          if (hit !== undefined) return hit
        }
        continue
      }
      const hit = scanNode(entry.nodeId)
      if (hit !== undefined) return hit
    }
    return undefined
  }

  private hasActiveMessageId(store: ContextWorkspaceStore, messageId: string, cursor?: ContextCursor): boolean {
    if (!messageId) return false
    const compiledView = store.getCompiledActiveView(cursor)
    const checkNode = (nodeId: string, visited = new Set<string>()): boolean => {
      if (visited.has(nodeId)) return false
      visited.add(nodeId)
      const node = store.getNodeMeta(nodeId)
      if (!node) return false
      if (node.origin?.messageId === messageId) return true
      if (node.kind === 'container') {
        return (node.children ?? []).some((cid) => checkNode(cid, visited))
      }
      return false
    }
    for (const entry of compiledView.entries) {
      if (entry.kind === 'fold') {
        if (entry.state.pinnedSources.some((ps) => checkNode(ps.nodeId))) return true
        if (entry.fold.sources.some((s) => checkNode(s.nodeId))) return true
        continue
      }
      if (checkNode(entry.nodeId)) return true
    }
    return false
  }

  private recordCommitReceipt(sessionId: string, receipt: CommitReceipt): void {
    let list = this.recentCommitsBySession.get(sessionId)
    if (!list) {
      list = []
      this.recentCommitsBySession.set(sessionId, list)
    }
    list.push(receipt)
    if (list.length > MAX_RECENT_COMMITS) {
      list.splice(0, list.length - MAX_RECENT_COMMITS)
    }
  }

  private seedWorkspaceFromMessages(
    store: ContextWorkspaceStore,
    sessionId: string,
    seedMessages: readonly DshMessage[],
  ): void {
    interface SeedEntry {
      nodeId: string
      kind: 'user' | 'context' | 'reasoning' | 'assistant' | 'tool-pair' | 'tool-exchange'
      stepId?: string
      trigger?: boolean
      toolCallCount?: number
      createOp: ContextOp
    }

    const entries: SeedEntry[] = []
    let seedStepSeq = 0
    let i = 0
    while (i < seedMessages.length) {
      const msg = seedMessages[i]!
      if (msg.role === 'system') {
        i += 1
        continue
      }
      if (msg.role === 'user' || msg.role === 'developer') {
        const classified = classifyDshMessage(msg, { userTitlePrefix: 'Imported User' })
        if (classified.action === 'skip') {
          i += 1
          continue
        }
        const nid = `n_seed_${randomUUID().slice(0, 8)}`
        entries.push({
          nodeId: nid,
          kind: classified.kind,
          ...(classified.trigger ? { trigger: true } : {}),
          createOp: {
            type: 'node.create',
            id: nid,
            kind: classified.kind,
            pinned: this.isPinnedByDefault(classified.kind),
            title: classified.title,
            text: classified.text,
            ...(classified.contentBlocks !== undefined ? { contentBlocks: classified.contentBlocks } : {}),
            messageSource: classified.messageSource,
            ...(classified.messageRole !== undefined ? { messageRole: classified.messageRole } : {}),
            ...(classified.trigger ? { trigger: true } : {}),
            origin: {
              sessionId,
              ...(msg.id ? { messageId: msg.id } : {}),
              ...(classified.requestId !== undefined ? { requestId: classified.requestId } : {}),
            },
          },
        })
        i += 1
        continue
      }
      if (msg.role === 'assistant') {
        const assistantText = extractText(msg.content)
        const reasoning = extractReasoning(msg.content)
        const replayState = msg.source['replayState']
        const toolCalls: ToolCallEntry[] = msg.content
          .filter((b) => b.type === 'tool-call')
          .map((b) => ({
            callId: String(b.id ?? ''),
            name: String(b.name ?? ''),
            arguments: String(b.arguments ?? '{}'),
          }))
        const modelInfo =
          typeof msg.source['provider'] === 'string' && typeof msg.source['model'] === 'string'
            ? { provider: msg.source['provider'], model: msg.source['model'] }
            : undefined

        let nextIdx = i + 1
        const toolResults: ToolResultEntry[] = []
        if (toolCalls.length > 0) {
          const callNameById = new Map(toolCalls.map((c) => [c.callId, c.name]))
          while (nextIdx < seedMessages.length && seedMessages[nextIdx]!.role === 'tool') {
            const tm = seedMessages[nextIdx]!
            const cid = tm.toolCallId ?? ''
            if (cid) {
              const sourceName =
                typeof tm.source['name'] === 'string' && tm.source['name'].trim().length > 0
                  ? tm.source['name']
                  : typeof tm.source['toolName'] === 'string' && tm.source['toolName'].trim().length > 0
                    ? tm.source['toolName']
                    : undefined
              toolResults.push({
                callId: cid,
                name: sourceName ?? callNameById.get(cid) ?? '',
                content: extractText(tm.content),
                ...(tm.isError ? { isError: true } : {}),
              })
            }
            nextIdx += 1
          }
        }

        const rawAssistantBlocks =
          Array.isArray(msg.content) && msg.content.length > 0
            ? (structuredClone(msg.content) as DshContentBlock[])
            : undefined

        if (
          assistantText.length > 0
          || (reasoning && reasoning.length > 0)
          || toolCalls.length > 0
          || (rawAssistantBlocks !== undefined && replayState !== undefined)
        ) {
          seedStepSeq += 1
          const stepId = `seed_step_${seedStepSeq}_${randomUUID().slice(0, 6)}`
          const ingestInput: IngestModelStepInputWithBlocks = {
            stepId,
            ...(modelInfo ? { provider: modelInfo.provider, model: modelInfo.model } : {}),
            ...(assistantText.length > 0 ? { assistantText } : {}),
            ...(reasoning !== undefined && reasoning.length > 0 ? { reasoning } : {}),
            ...(toolCalls.length > 0 ? { toolCalls, toolResults } : {}),
            ...(rawAssistantBlocks !== undefined ? { assistantBlocks: structuredClone(rawAssistantBlocks) } : {}),
            ...(replayState !== undefined ? { replayState } : {}),
            origin: {
              sessionId,
              ...(msg.id ? { messageId: msg.id } : {}),
            },
          }
          const atoms = ingestModelStep(ingestInput) as IngestedAtomSpecWithBlocks[]
          for (const atom of atoms) {
            const nid = `n_seed_${randomUUID().slice(0, 8)}`
            entries.push({
              nodeId: nid,
              kind: atom.kind,
              stepId: atom.stepId,
              ...(atom.kind === 'tool-pair' ? { toolCallCount: 1 } : {}),
              createOp: {
                type: 'node.create',
                id: nid,
                ...atom,
                pinned: this.isPinnedByDefault(atom.kind),
                ...(atom.contentBlocks !== undefined
                  ? { contentBlocks: structuredClone(atom.contentBlocks) }
                  : {}),
              },
            })
          }
        }
        i = nextIdx
        continue
      }
      i += 1
    }

    if (entries.length === 0) return

    // Group completed historical turns' intermediate process entries into default turn-process containers
    const isOpeningInput = (entry: SeedEntry): boolean =>
      entry.kind === 'user' || (entry.kind === 'context' && Boolean(entry.trigger))

    const ops: ContextOp[] = []
    let turnNumber = 0
    let idx = 0
    while (idx < entries.length) {
      const current = entries[idx]!
      if (!isOpeningInput(current)) {
        ops.push(current.createOp)
        ops.push({ type: 'placement.append', nodeId: current.nodeId, moveCursor: true })
        idx += 1
        continue
      }

      turnNumber += 1
      let nextOpeningIdx = idx + 1
      while (nextOpeningIdx < entries.length && !isOpeningInput(entries[nextOpeningIdx]!)) {
        nextOpeningIdx += 1
      }

      const segment = entries.slice(idx + 1, nextOpeningIdx)
      ops.push(current.createOp)
      ops.push({ type: 'placement.append', nodeId: current.nodeId, moveCursor: true })

      const lastInSegment = segment[segment.length - 1]
      if (lastInSegment?.kind === 'assistant') {
        const prevInSegment = segment.length >= 2 ? segment[segment.length - 2] : undefined
        const keepPrevReasoningOutside =
          prevInSegment?.kind === 'reasoning'
          && prevInSegment.stepId !== undefined
          && lastInSegment.stepId !== undefined
          && prevInSegment.stepId === lastInSegment.stepId
        const finalStartIdx = keepPrevReasoningOutside ? segment.length - 2 : segment.length - 1
        const middle = segment.slice(0, finalStartIdx)
        const tailEntries = segment.slice(finalStartIdx)

        if (middle.length >= 1) {
          const childIds: string[] = []
          let toolCount = 0
          let contextCount = 0
          for (const item of middle) {
            ops.push(item.createOp)
            childIds.push(item.nodeId)
            if (item.kind === 'tool-pair') toolCount += 1
            else if (item.kind === 'tool-exchange') toolCount += item.toolCallCount ?? 1
            else if (item.kind === 'context') contextCount += 1
          }
          const groupId = `n_seed_grp_${randomUUID().slice(0, 8)}`
          const autoGroup: AutoGroupMeta = {
            kind: 'turn-process',
            turn: turnNumber,
            toolCount,
            contextCount,
            stepCount: middle.length,
          }
          ops.push({
            type: 'node.create',
            id: groupId,
            kind: 'container',
            title: '已完成',
            children: childIds,
            autoGroup,
          })
          ops.push({ type: 'placement.append', nodeId: groupId, moveCursor: true })
          for (const tailEntry of tailEntries) {
            ops.push(tailEntry.createOp)
            ops.push({ type: 'placement.append', nodeId: tailEntry.nodeId, moveCursor: true })
          }
        } else {
          for (const item of segment) {
            ops.push(item.createOp)
            ops.push({ type: 'placement.append', nodeId: item.nodeId, moveCursor: true })
          }
        }
      } else {
        for (const item of segment) {
          ops.push(item.createOp)
          ops.push({ type: 'placement.append', nodeId: item.nodeId, moveCursor: true })
        }
      }

      idx = nextOpeningIdx
    }

    if (ops.length > 0) {
      store.applyOps(ops, { recordUndo: false })
    }
  }

  prepareStep(input: DshPrepareStepInput): DshPrepareStepOutput {
    const hadWorkspaceBefore = this.hasWorkspace(input.sessionId)
    const store = this.getStore(input.sessionId, input.cwd)
    const isFreshWorkspace =
      !hadWorkspaceBefore && store.getActiveCursor().kind === 'empty' && store.getRevision() === 0
    this.ensureSystemRoot(store, input.sessionId, input.renderedSystemPrompt)

    if (isFreshWorkspace && input.seedMessages && input.seedMessages.length > 0) {
      this.seedWorkspaceFromMessages(store, input.sessionId, input.seedMessages)
    }
    if (input.lineage && (input.lineage.parentSessionId || input.lineage.isSeeded)) {
      const existing = this.hostMetaCache.get(input.sessionId)
      this.hostMetaCache.set(input.sessionId, {
        ...existing,
        sessionId: input.sessionId,
        ...(input.lineage.parentSessionId !== undefined
          ? { parentSessionId: input.lineage.parentSessionId }
          : {}),
        ...(input.lineage.isSeeded ? { isSeeded: true } : {}),
      })
    }

    const turnKey = `${input.sessionId}:${input.turn}`
    const runId = input.runId ?? `${input.sessionId}:t${input.turn}`
    let tracker = this.findActiveTurnTracker(input.sessionId, input.turn, input.runId)

    if (tracker && input.prepareKey && tracker.preparedReceipts.has(input.prepareKey)) {
      return tracker.preparedReceipts.get(input.prepareKey)!
    }

    const activeCursor = store.getActiveCursor()
    const targetCursor: ContextCursor =
      input.cursorId !== undefined
        ? (this.parseCursorIdFromStore(store, input.cursorId) ?? { kind: 'empty' })
        : tracker !== undefined
          ? (this.parseCursorIdFromStore(store, tracker.writeCursorId) ?? activeCursor)
          : activeCursor
    const targetCursorId = formatCursorId(targetCursor)

    if (!tracker) {
      const startsFollowing =
        input.cursorId === undefined || targetCursorId === formatCursorId(activeCursor)
      tracker = {
        sessionId: input.sessionId,
        runId,
        turn: input.turn,
        startedAt: Date.now(),
        writeCursorId: targetCursorId,
        following: startsFollowing,
        lastFollowingCursorEpoch: startsFollowing ? store.getCursorEpoch() : -1,
        turnPlacementIds: [],
        steeringPlacementIds: new Set(),
        hasInterleavedInput: false,
        stepCount: 0,
        preparedReceipts: new Map(),
      }
      this.activeTurns.set(turnKey, tracker)
      this.activeTurnsByRunId.set(runId, tracker)
    } else {
      this.isTrackerStillFollowing(store, tracker, targetCursorId)
      tracker.writeCursorId = targetCursorId
    }

    const shouldFollow = this.isTrackerStillFollowing(store, tracker, targetCursorId)
    const preStepPlacementId = targetCursor.kind === 'placement' ? targetCursor.placementId : undefined

    const wakingIds = input.wakingMessageIds && input.wakingMessageIds.length > 0
      ? new Set(input.wakingMessageIds)
      : undefined

    const incomingMessages: DshMessage[] = input.admittedMessages !== undefined
      ? [...input.admittedMessages]
      : [
          ...input.newUserMessages,
          ...(input.runtimeContext
            && !input.newUserMessages.some((m) => m.id === input.runtimeContext!.id)
            ? [input.runtimeContext]
            : []),
        ]

    const seenBatchMessageIds = new Set<string>()
    let latestRuntimeTextLoaded = false
    let latestRuntimeText: string | undefined

    const ops: ContextOp[] = []
    const addedPlacementIds: string[] = []
    const addedNodeIds: string[] = []
    const addedRecords: Array<{
      placementId?: string
      nodeId: string
      kind: 'user' | 'context'
      trigger?: true
      origin: ContextNodeOrigin
    }> = []

    let parentPlacementId: string | null = targetCursor.kind === 'placement' ? targetCursor.placementId : null
    const targetSlice = targetCursor.kind === 'slice' ? store.getGraph().slices[targetCursor.sliceId] : undefined
    const sliceNewNodeIds: string[] = []

    for (const msg of incomingMessages) {
      if (msg.id) {
        if (seenBatchMessageIds.has(msg.id) || this.hasActiveMessageId(store, msg.id, targetCursor)) {
          continue
        }
      }
      const classified = classifyDshMessage(msg, {
        ...(wakingIds !== undefined ? { wakingIds } : {}),
        userTitlePrefix: `Turn ${input.turn} User`,
      })
      if (classified.action === 'skip') continue

      // Avoid appending duplicate identical runtime-context snapshots back-to-back on THIS running line
      if (
        classified.kind === 'context'
        && classified.messageSource['kind'] === 'runtime-context'
        && classified.text.length > 0
      ) {
        if (!latestRuntimeTextLoaded) {
          latestRuntimeText = this.getLatestRuntimeContextText(store, targetCursor)
          latestRuntimeTextLoaded = true
        }
        if (latestRuntimeText === classified.text) continue
        latestRuntimeText = classified.text
      }

      if (msg.id) seenBatchMessageIds.add(msg.id)

      const origin: ContextNodeOrigin = {
        sessionId: input.sessionId,
        turn: input.turn,
        step: input.step,
        ...(msg.id ? { messageId: msg.id } : {}),
        ...(classified.requestId !== undefined ? { requestId: classified.requestId } : {}),
      }
      const newNodeId = `n_${randomUUID().slice(0, 8)}`
      ops.push({
        type: 'node.create',
        id: newNodeId,
        kind: classified.kind,
        title: classified.title,
        text: classified.text,
        origin,
        messageSource: classified.messageSource,
        pinned: this.isPinnedByDefault(classified.kind),
        ...(classified.messageRole !== undefined ? { messageRole: classified.messageRole } : {}),
        ...(classified.trigger ? { trigger: true } : {}),
        ...(classified.contentBlocks !== undefined ? { contentBlocks: classified.contentBlocks } : {}),
      })
      addedNodeIds.push(newNodeId)

      let committedPlacementId: string | undefined
      if (targetSlice) {
        sliceNewNodeIds.push(newNodeId)
      } else {
        committedPlacementId = `p_${randomUUID().slice(0, 8)}`
        ops.push({
          type: 'placement.append',
          id: committedPlacementId,
          nodeId: newNodeId,
          parentId: parentPlacementId,
          moveCursor: shouldFollow,
        })
        parentPlacementId = committedPlacementId
        addedPlacementIds.push(committedPlacementId)
      }

      addedRecords.push({
        ...(committedPlacementId !== undefined ? { placementId: committedPlacementId } : {}),
        nodeId: newNodeId,
        kind: classified.kind,
        ...(classified.trigger ? { trigger: true } : {}),
        origin,
      })
    }

    if (targetSlice && sliceNewNodeIds.length > 0) {
      ops.push({
        type: 'slice.setItems',
        sliceId: targetSlice.id,
        nodeIds: [...targetSlice.nodeIds, ...sliceNewNodeIds],
      })
    }

    let finalRevision = store.getRevision()
    if (ops.length > 0) {
      const committed = store.applyOps(ops)
      finalRevision = committed.graph.revision ?? 0
      if (targetSlice) {
        tracker.writeCursorId = `slice:${targetSlice.id}`
      } else if (parentPlacementId !== null) {
        tracker.writeCursorId = `placement:${parentPlacementId}`
      }
      if (shouldFollow) {
        tracker.lastFollowingCursorEpoch = store.getCursorEpoch()
      }
      const committedAt = Date.now()
      for (const rec of addedRecords) {
        if (rec.placementId !== undefined) {
          tracker.turnPlacementIds.push(rec.placementId)
          if (input.step === 1 && (rec.kind === 'user' || rec.trigger)) {
            tracker.openingPlacementId = rec.placementId
          } else if (input.step > 1 && rec.kind === 'user') {
            tracker.hasInterleavedInput = true
            tracker.steeringPlacementIds.add(rec.placementId)
          }
        }
        this.recordCommitReceipt(input.sessionId, {
          revision: finalRevision,
          ...(rec.placementId !== undefined ? { placementId: rec.placementId } : {}),
          nodeId: rec.nodeId,
          origin: rec.origin,
          committedAt,
        })
      }
    }

    if (input.step === 1 && tracker.openingPlacementId === undefined && preStepPlacementId !== undefined) {
      tracker.openingPlacementId = preStepPlacementId
    }

    const output: DshPrepareStepOutput = {
      cursorId: tracker.writeCursorId,
      revision: finalRevision,
      receipt: {
        runId,
        cursorId: tracker.writeCursorId,
        revision: finalRevision,
        addedPlacementIds,
        addedNodeIds,
      },
    }
    if (input.prepareKey) {
      tracker.preparedReceipts.set(input.prepareKey, output)
    }
    return output
  }

  private toDshMessage(
    msg: CanonicalMessage,
    store: ContextWorkspaceStore,
    fallbackModel: { provider: string; model: string },
  ): DshMessage | null {
    const node = store.getNodeMeta(msg.nodeId)
    if (msg.role === 'system') {
      return {
        id: `ctx_${msg.nodeId}_sys`,
        role: 'system',
        content: [{ type: 'text', text: msg.content }],
        source: { kind: 'system-prompt' },
      }
    }
    if (msg.role === 'developer' || msg.role === 'user') {
      const storedBlocks = (
        Array.isArray(msg.contentBlocks) && msg.contentBlocks.length > 0
          ? msg.contentBlocks
          : Array.isArray(node?.contentBlocks) && node.contentBlocks.length > 0
            ? node.contentBlocks
            : undefined
      ) as readonly DshContentBlock[] | undefined

      let blocks: DshContentBlock[] = []
      if (storedBlocks && storedBlocks.length > 0) {
        const storedHasText = storedBlocks.some((b) => b.type === 'text')
        const storedText = extractText(storedBlocks)
        if (storedHasText && storedText === msg.content) {
          blocks = storedBlocks.map((b) => structuredClone(b))
        } else {
          const nonText = storedBlocks.filter((b) => b.type !== 'text').map((b) => structuredClone(b))
          if (msg.content.length > 0) blocks.push({ type: 'text', text: msg.content })
          blocks.push(...nonText)
        }
      } else {
        if (msg.content.length > 0) blocks.push({ type: 'text', text: msg.content })
      }

      if (msg.role === 'developer') {
        const devSource = node?.messageSource
          ? structuredClone(node.messageSource)
          : { kind: 'tool-registry' }
        return {
          id: `ctx_${msg.nodeId}_dev`,
          role: 'developer',
          content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }],
          source: devSource,
        }
      }

      const userSource = node?.messageSource
        ? structuredClone(node.messageSource)
        : { kind: node?.kind === 'runtime-context' ? 'runtime-context' : 'user' }
      return {
        id: `ctx_${msg.nodeId}_usr`,
        role: 'user',
        content: blocks.length > 0 ? blocks : [{ type: 'text', text: '' }],
        source: userSource,
      }
    }
    if (msg.role === 'assistant') {
      return resolveAssistantWirePayload(msg, store, fallbackModel).dshMessage
    }
    // tool: share the exact same rich-block resolver (lookup by originalCallId ?? callId)
    // as effective materialization re-hashing & token budgeting, while preserving wire callId.
    const toolMetaBlocks = resolveToolResultContentBlocks(store, msg)
    const toolContent: DshContentBlock[] = toolMetaBlocks ?? [{ type: 'text', text: msg.content }]
    return {
      id: `ctx_${msg.nodeId}_tool_${msg.callId}`,
      role: 'tool',
      toolCallId: msg.callId,
      ...(msg.isError ? { isError: true } : {}),
      content: toolContent,
      source: { kind: 'tool', name: msg.name },
    }
  }

  /**
   * Single source of truth for effective context materialization shared across
   * `materialize()`, `getWorkspaceViewState()`, and `inspectContextMap()`.
   * Incorporates the implicit `n_runtime_context` right after the flattened leading `system`
   * message (container-transparent so packing `system` inside a container never alters wire order or prefix hashes),
   * enforces strict replay compatibility & empty-assistant omission, and re-hashes using the exact
   * same rich tool-result resolver as wire emission.
   */
  private buildEffectiveMaterialization(
    store: ContextWorkspaceStore,
    options?: {
      cursor?: ContextCursor
      managedOverrides?: {
        system?: string
        runtimeContext?: string
      }
      fallbackModel?: { provider: string; model: string }
    },
  ): {
    mat: MaterializedContext
    implicitRuntime?: {
      item: MaterializedItem
      effectiveText: string
      insertItemIndex: number
      leadingSystemNodeId?: string
      leadingSystemPlacementId?: string
    }
  } {
    const baseMat = store.materialize({
      ...(options?.cursor ? { cursor: options.cursor } : {}),
      ...(options?.managedOverrides ? { managedOverrides: options.managedOverrides } : {}),
    })

    const runtimeNode = store.getNodeMeta(RUNTIME_NODE_ID)
    const runtimeInItems = baseMat.items.some((i) => i.nodeId === RUNTIME_NODE_ID)
    let runtimeExplicitlyPlaced = runtimeInItems
    if (runtimeNode && !runtimeExplicitlyPlaced) {
      const graph = store.getGraph()
      const effectiveCursor = options?.cursor ?? graph.activeCursor
      runtimeExplicitlyPlaced =
        (effectiveCursor.kind === 'placement'
          && resolvePlacementChain(graph, effectiveCursor.placementId).some((p) =>
            graphNodeContains(graph, p.nodeId, RUNTIME_NODE_ID),
          ))
        || (effectiveCursor.kind === 'slice'
          && Boolean(
            graph.slices[effectiveCursor.sliceId]?.nodeIds.some((nid) =>
              graphNodeContains(graph, nid, RUNTIME_NODE_ID),
            ),
          ))
    }

    let workingItems: MaterializedItem[] = [...baseMat.items]
    let implicitRuntime:
      | {
          item: MaterializedItem
          effectiveText: string
          insertItemIndex: number
          leadingSystemNodeId?: string
          leadingSystemPlacementId?: string
        }
      | undefined

    if (runtimeNode && !runtimeExplicitlyPlaced) {
      const effectiveRuntime =
        runtimeNode.managed === 'auto' && options?.managedOverrides?.runtimeContext !== undefined
          ? options.managedOverrides.runtimeContext
          : store.getNodeBody(RUNTIME_NODE_ID)?.text ?? runtimeNode.inlineText ?? ''

      if (effectiveRuntime.length > 0) {
        const runtimeMsg: CanonicalMessage = {
          role: 'user',
          content: effectiveRuntime,
          nodeId: RUNTIME_NODE_ID,
        }
        const runtimeItem: MaterializedItem = {
          nodeId: RUNTIME_NODE_ID,
          kind: 'runtime-context',
          title: runtimeNode.title,
          pinned: Boolean(runtimeNode.pinned),
          contentHash: hashContent(`runtime-context:${effectiveRuntime}:`),
          estimatedTokens: estimateTokens(effectiveRuntime),
          messages: [runtimeMsg],
        }

        // Container-transparent insertion point: inspect the flattened protocol prefix so wrapping
        // the leading `system` node inside a container never changes wire message order or prefixHashes.
        const firstMsgItemIdx = baseMat.items.findIndex((item) => item.messages.length > 0)
        const leadingSystemItem =
          firstMsgItemIdx >= 0 && baseMat.items[firstMsgItemIdx]!.messages[0]?.role === 'system'
            ? baseMat.items[firstMsgItemIdx]!
            : undefined
        const insertItemIndex = leadingSystemItem !== undefined ? firstMsgItemIdx + 1 : 0
        workingItems.splice(insertItemIndex, 0, runtimeItem)
        implicitRuntime = {
          item: runtimeItem,
          effectiveText: effectiveRuntime,
          insertItemIndex,
          ...(leadingSystemItem !== undefined ? { leadingSystemNodeId: leadingSystemItem.nodeId } : {}),
          ...(leadingSystemItem?.placementId !== undefined
            ? { leadingSystemPlacementId: leadingSystemItem.placementId }
            : {}),
        }
      }
    }

    // Validate/normalize assistant replay compatibility & drop empty-thinking-only degraded assistants
    let anyAssistantNormalized = false
    const normalizedItems: MaterializedItem[] = workingItems.map((item) => {
      if (item.messages.length === 0) return item
      let itemChanged = false
      let itemDegraded = false
      let itemOmittedEmpty = false
      const nextMessages: CanonicalMessage[] = []
      for (const msg of item.messages) {
        if (msg.role === 'assistant') {
          const resolved = resolveAssistantWirePayload(msg, store, options?.fallbackModel)
          if (resolved.canonical === null) {
            itemChanged = true
            itemDegraded = true
            itemOmittedEmpty = true
            continue
          }
          if (resolved.degraded) {
            itemChanged = true
            itemDegraded = true
          }
          nextMessages.push(resolved.canonical)
        } else {
          nextMessages.push(msg)
        }
      }
      if (!itemChanged) return item
      anyAssistantNormalized = true
      return {
        ...item,
        messages: nextMessages,
        ...(itemDegraded ? { signatureStripped: true } : {}),
        ...(itemOmittedEmpty && item.kind === 'reasoning' ? { omittedAsOrphanReasoning: true } : {}),
      }
    })

    if (!implicitRuntime && !anyAssistantNormalized) {
      return { mat: baseMat }
    }

    const messages: CanonicalMessage[] = []
    const prefixHashes: string[] = []
    const messageEstimatedTokens: number[] = []
    let totalEstimatedTokens = 0
    let runningHash = 'root'

    for (const item of normalizedItems) {
      totalEstimatedTokens += item.estimatedTokens
      for (const msg of item.messages) {
        messages.push(msg)
        const toolContentBlocks =
          msg.role === 'tool' ? resolveToolResultContentBlocks(store, msg) : undefined
        messageEstimatedTokens.push(
          estimateCanonicalMessageTokens(
            msg,
            toolContentBlocks !== undefined ? { toolContentBlocks } : undefined,
          ),
        )
        const payload = canonicalMessageHashPayload(
          msg,
          toolContentBlocks !== undefined ? { toolContentBlocks } : undefined,
        )
        runningHash = hashContent(`${runningHash}|${JSON.stringify(payload)}`)
        prefixHashes.push(runningHash)
      }
    }

    return {
      mat: {
        cursor: baseMat.cursor,
        items: normalizedItems,
        messages,
        totalEstimatedTokens,
        prefixHashes,
        messageEstimatedTokens,
      },
      ...(implicitRuntime !== undefined ? { implicitRuntime } : {}),
    }
  }

  private parseCursorIdFromStore(store: ContextWorkspaceStore, cursorId?: string): ContextCursor | undefined {
    if (!cursorId) return undefined
    const active = store.getActiveCursor()
    if (cursorId === formatCursorId(active)) {
      return active.kind === 'empty' ? undefined : active
    }
    if (cursorId.startsWith('placement:')) {
      const pid = cursorId.slice('placement:'.length)
      const view = store.getCompiledActiveView({ kind: 'placement', placementId: pid })
      if (view.totalChainLength > 0) {
        return { kind: 'placement', placementId: pid }
      }
      throw new ContextConflictError(
        `Turn execution cursor placement "${pid}" no longer exists (deleted or undone mid-turn)`,
      )
    }
    if (cursorId.startsWith('slice:')) {
      const sid = cursorId.slice('slice:'.length)
      try {
        store.getCompiledActiveView({ kind: 'slice', sliceId: sid })
        return { kind: 'slice', sliceId: sid }
      } catch {
        throw new ContextConflictError(
          `Turn execution cursor slice "${sid}" no longer exists`,
        )
      }
    }
    return undefined
  }

  materialize(input: DshMaterializeInput): DshMaterializeOutput {
    const store = this.getStore(input.sessionId)
    this.ensureSystemRoot(store, input.sessionId, input.renderedSystemPrompt)
    const prevModel = this.lastModel.get(input.sessionId)
    this.lastModel.set(input.sessionId, {
      provider: input.provider,
      model: input.model,
      ...(prevModel
      && prevModel.provider === input.provider
      && prevModel.model === input.model
      && prevModel.reasoningEffort
        ? { reasoningEffort: prevModel.reasoningEffort }
        : {}),
    })

    const explicitCursor = this.parseCursorIdFromStore(store, input.cursorId)

    const fallbackModel = { provider: input.provider, model: input.model }
    const { mat } = this.buildEffectiveMaterialization(store, {
      ...(explicitCursor ? { cursor: explicitCursor } : {}),
      fallbackModel,
    })

    const messages: DshMessage[] = mat.messages
      .map((m) => this.toDshMessage(m, store, fallbackModel))
      .filter((m): m is DshMessage => m !== null)

    const cursorId =
      mat.cursor.kind === 'placement'
        ? `placement:${mat.cursor.placementId}`
        : mat.cursor.kind === 'slice'
          ? `slice:${mat.cursor.sliceId}`
          : 'empty'

    return {
      messages,
      cursorId,
      prefixHashes: mat.prefixHashes,
    }
  }

  onStepCommitted(input: DshStepCommitInput): DshStepCommitOutput {
    if (input.commitKey && this.committedStepKeys.has(input.commitKey)) {
      const prevCursor = this.committedStepKeys.get(input.commitKey)
      return prevCursor !== undefined ? { nextCursorId: prevCursor } : {}
    }

    const store = this.getStore(input.sessionId)

    const rawAssistantBlocks =
      Array.isArray(input.assistant.content) && input.assistant.content.length > 0
        ? (structuredClone(input.assistant.content) as DshContentBlock[])
        : undefined
    const assistantText = extractText(input.assistant.content)
    const reasoning = extractReasoning(input.assistant.content)
    const replayState = input.assistant.source['replayState']
    const toolCalls: ToolCallEntry[] = input.assistant.content
      .filter((b) => b.type === 'tool-call')
      .map((b) => ({
        callId: String(b.id ?? ''),
        name: String(b.name ?? ''),
        arguments: String(b.arguments ?? '{}'),
      }))

    const baseOrigin: ContextNodeOrigin = {
      sessionId: input.sessionId,
      turn: input.turn,
      step: input.step,
      ...(input.assistant.id ? { messageId: input.assistant.id } : {}),
      ...(input.attemptId ? { attemptId: input.attemptId } : {}),
    }

    const normalizedToolResults: ToolResultEntry[] = []
    let toolEventMetaForIngest: Record<string, ToolCallDisplayMeta> | undefined
    if (toolCalls.length > 0) {
      const callNameById = new Map(toolCalls.map((c) => [c.callId, c.name]))
      const rawResultByCall = new Map<string, DshMessage>()
      for (const r of input.toolResults) {
        const callId = r.toolCallId ?? ''
        if (!callId) continue
        rawResultByCall.set(callId, r)
        const sourceName =
          typeof r.source['name'] === 'string' && r.source['name'].trim().length > 0
            ? r.source['name']
            : typeof r.source['toolName'] === 'string' && r.source['toolName'].trim().length > 0
              ? r.source['toolName']
              : undefined
        normalizedToolResults.push({
          callId,
          name: sourceName ?? callNameById.get(callId) ?? '',
          content: extractText(r.content),
          ...(r.isError ? { isError: true } : {}),
        })
      }

      const builtToolMeta: Record<string, ToolCallDisplayMeta> = {}
      for (const call of toolCalls) {
        const evMeta = input.toolEventMeta?.[call.callId]
        const rawResult = rawResultByCall.get(call.callId)
        const contentBlocks =
          evMeta?.content && evMeta.content.length > 0
            ? [...evMeta.content]
            : rawResult && Array.isArray(rawResult.content) && rawResult.content.length > 0
              ? [...rawResult.content]
              : undefined
        if (evMeta?.meta !== undefined || evMeta?.error !== undefined || contentBlocks !== undefined) {
          builtToolMeta[call.callId] = {
            ...(evMeta?.meta !== undefined ? { meta: evMeta.meta } : {}),
            ...(evMeta?.error !== undefined ? { error: evMeta.error } : {}),
            ...(contentBlocks !== undefined ? { contentBlocks } : {}),
          }
        }
      }
      if (Object.keys(builtToolMeta).length > 0) {
        toolEventMetaForIngest = builtToolMeta
      }
    }

    const stepId = input.commitKey
      ? `step_${input.turn}_${input.step}_${hashContent(input.commitKey).slice(0, 8)}`
      : `step_${input.turn}_${input.step}_${randomUUID().slice(0, 8)}`

    const ingestInput: IngestModelStepInputWithBlocks = {
      turn: input.turn,
      step: input.step,
      stepId,
      provider: input.provider,
      model: input.model,
      ...(assistantText.length > 0 ? { assistantText } : {}),
      ...(reasoning !== undefined && reasoning.length > 0 ? { reasoning } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
      ...(normalizedToolResults.length > 0 ? { toolResults: normalizedToolResults } : {}),
      ...(toolEventMetaForIngest !== undefined ? { toolEventMeta: toolEventMetaForIngest } : {}),
      ...(rawAssistantBlocks !== undefined ? { assistantBlocks: structuredClone(rawAssistantBlocks) } : {}),
      ...(replayState !== undefined ? { replayState } : {}),
      origin: baseOrigin,
      ...(input.interrupted ? { interrupted: true } : {}),
    }
    const atoms = ingestModelStep(ingestInput) as IngestedAtomSpecWithBlocks[]

    const producedNodeIds: string[] = []
    let committedPlacementId: string | undefined
    let nextCursorId: string | undefined = input.cursorId
    let committedSliceId: string | undefined

    if (atoms.length > 0) {
      const atomEntries = atoms.map((atom) => {
        const nodeId = `n_${randomUUID().slice(0, 8)}`
        producedNodeIds.push(nodeId)
        return {
          nodeId,
          atom,
          placementId: undefined as string | undefined,
        }
      })

      const graph = store.getGraph()
      const tracker = this.findActiveTurnTracker(input.sessionId, input.turn, input.runId)
      const ops: ContextOp[] = atomEntries.map(({ nodeId, atom }) => ({
        type: 'node.create',
        id: nodeId,
        ...atom,
        pinned: this.isPinnedByDefault(atom.kind),
        ...(atom.contentBlocks !== undefined ? { contentBlocks: structuredClone(atom.contentBlocks) } : {}),
      }))
      let movedActiveCursor = false
      let shouldDetachFollowing = false

      const appendChainedPlacements = (initialParentId: string | null, shouldMoveCursor: boolean): string => {
        let parentId = initialParentId
        for (let idx = 0; idx < atomEntries.length; idx += 1) {
          const entry = atomEntries[idx]!
          const pid = `p_${randomUUID().slice(0, 8)}`
          const isLast = idx === atomEntries.length - 1
          ops.push({
            type: 'placement.append',
            id: pid,
            nodeId: entry.nodeId,
            parentId,
            moveCursor: isLast ? shouldMoveCursor : false,
          })
          entry.placementId = pid
          parentId = pid
        }
        return parentId!
      }

      const appendRecoveryBranch = (): string => {
        const recoveryParentId = graph.placements['p_system'] ? 'p_system' : null
        let parentId: string | null = recoveryParentId
        for (let idx = 0; idx < atomEntries.length; idx += 1) {
          const entry = atomEntries[idx]!
          const pid = `p_${randomUUID().slice(0, 8)}`
          if (idx === 0) {
            ops.push({
              type: 'placement.branch',
              id: pid,
              fromPlacementId: recoveryParentId,
              nodeId: entry.nodeId,
              label: 'recovered',
              moveCursor: false,
            })
          } else {
            ops.push({
              type: 'placement.append',
              id: pid,
              nodeId: entry.nodeId,
              parentId,
              moveCursor: false,
            })
          }
          entry.placementId = pid
          parentId = pid
        }
        shouldDetachFollowing = true
        return parentId!
      }

      if (input.cursorId.startsWith('placement:')) {
        const targetPlacementId = input.cursorId.slice('placement:'.length)
        const targetExists = Boolean(graph.placements[targetPlacementId])
        const shouldMoveCursor = tracker
          ? this.checkTrackerStillFollowing(store, tracker, input.cursorId)
          : (graph.activeCursor.kind === 'placement' && graph.activeCursor.placementId === targetPlacementId)
        if (tracker && tracker.following && !shouldMoveCursor) {
          shouldDetachFollowing = true
        }

        if (targetExists) {
          committedPlacementId = appendChainedPlacements(targetPlacementId, shouldMoveCursor)
          movedActiveCursor = shouldMoveCursor
          nextCursorId = `placement:${committedPlacementId}`
        } else {
          // Originating placement was deleted/undone mid-step: attach to a recovery branch off p_system (or root)
          // without silently contaminating whichever unrelated branch the user switched to.
          committedPlacementId = appendRecoveryBranch()
          nextCursorId = `placement:${committedPlacementId}`
        }
      } else if (input.cursorId.startsWith('slice:')) {
        const targetSliceId = input.cursorId.slice('slice:'.length)
        const targetSlice = graph.slices[targetSliceId]
        if (targetSlice) {
          committedSliceId = targetSlice.id
          ops.push({
            type: 'slice.setItems',
            sliceId: targetSlice.id,
            nodeIds: [...targetSlice.nodeIds, ...producedNodeIds],
          })
          nextCursorId = `slice:${targetSlice.id}`
        } else {
          committedPlacementId = appendRecoveryBranch()
          nextCursorId = `placement:${committedPlacementId}`
        }
      } else if (graph.activeCursor.kind === 'slice') {
        const slice = graph.slices[graph.activeCursor.sliceId]
        if (slice) {
          committedSliceId = slice.id
          ops.push({
            type: 'slice.setItems',
            sliceId: slice.id,
            nodeIds: [...slice.nodeIds, ...producedNodeIds],
          })
          nextCursorId = `slice:${slice.id}`
        }
      } else {
        const shouldMoveCursor = tracker ? this.checkTrackerStillFollowing(store, tracker) : true
        if (tracker && tracker.following && !shouldMoveCursor) {
          shouldDetachFollowing = true
        }
        const initialParentId =
          graph.activeCursor.kind === 'placement' ? graph.activeCursor.placementId : null
        committedPlacementId = appendChainedPlacements(initialParentId, shouldMoveCursor)
        movedActiveCursor = shouldMoveCursor
        nextCursorId = `placement:${committedPlacementId}`
      }

      const committed = store.applyOps(ops)
      const committedRevision = committed.graph.revision ?? 0
      const committedAt = Date.now()
      if (tracker) {
        if (shouldDetachFollowing) {
          tracker.following = false
        }
        if (nextCursorId !== undefined) {
          tracker.writeCursorId = nextCursorId
        }
        if (movedActiveCursor) {
          tracker.lastFollowingCursorEpoch = store.getCursorEpoch()
        }
        for (const entry of atomEntries) {
          if (entry.placementId !== undefined) {
            tracker.turnPlacementIds.push(entry.placementId)
          }
        }
        if (committedPlacementId !== undefined) {
          tracker.lastCommittedPlacementId = committedPlacementId
        }
        tracker.stepCount += 1
      }
      for (const entry of atomEntries) {
        this.recordCommitReceipt(input.sessionId, {
          revision: committedRevision,
          ...(entry.placementId !== undefined ? { placementId: entry.placementId } : {}),
          nodeId: entry.nodeId,
          ...(entry.atom.origin !== undefined ? { origin: entry.atom.origin } : {}),
          committedAt,
        })
      }
    }

    if (input.commitKey) {
      this.committedStepKeys.set(input.commitKey, nextCursorId)
      if (this.committedStepKeys.size > 500) {
        const oldest = this.committedStepKeys.keys().next().value
        if (oldest !== undefined) this.committedStepKeys.delete(oldest)
      }
    }

    // Write immutable audit trace independently of working context;
    // trace I/O failures must never fail an already-committed step or drop nextCursorId.
    try {
      const traceStore = this.getTraceStore(input.sessionId)
      const canonicalReq: CanonicalMessage[] = input.requestMessages.map((m) => {
        if (m.role === 'system') return { role: 'system', content: extractText(m.content), nodeId: m.id }
        if (m.role === 'developer') return { role: 'developer', content: extractText(m.content), nodeId: m.id }
        if (m.role === 'tool') {
          return {
            role: 'tool',
            callId: m.toolCallId ?? '',
            name: String(m.source['name'] ?? ''),
            content: extractText(m.content),
            ...(m.isError ? { isError: true } : {}),
            nodeId: m.id,
          }
        }
        if (m.role === 'assistant') {
          const r = extractReasoning(m.content)
          return {
            role: 'assistant',
            content: extractText(m.content),
            ...(r !== undefined ? { reasoning: r } : {}),
            nodeId: m.id,
          }
        }
        return { role: 'user', content: extractText(m.content), nodeId: m.id }
      })

      const graphNow = store.getGraph()
      const traceCursor: ContextCursor = committedPlacementId
        ? { kind: 'placement', placementId: committedPlacementId }
        : committedSliceId
          ? { kind: 'slice', sliceId: committedSliceId }
          : input.cursorId.startsWith('placement:') && graphNow.placements[input.cursorId.slice('placement:'.length)]
            ? { kind: 'placement', placementId: input.cursorId.slice('placement:'.length) }
            : input.cursorId.startsWith('slice:')
              ? { kind: 'slice', sliceId: input.cursorId.slice('slice:'.length) }
              : graphNow.activeCursor
      traceStore.record({
        workspaceId: graphNow.id,
        cursor: traceCursor,
        startedAt: input.startedAt,
        finishedAt: input.finishedAt,
        provider: input.provider,
        model: input.model,
        request: {
          messages: canonicalReq,
          prefixHashes: [...input.prefixHashes],
          toolNames: [...input.toolNames],
        },
        response: {
          finishReason: input.finishReason,
          ...(assistantText ? { assistantText } : {}),
          ...(reasoning ? { reasoning } : {}),
          ...(input.usage ? { usage: input.usage } : {}),
        },
        producedNodeIds,
      })
    } catch (traceErr: unknown) {
      const msg = traceErr instanceof Error ? traceErr.message : String(traceErr)
      const warning = `[dsh-context-os] Failed to record run trace for session "${input.sessionId}" (step ${input.turn}.${input.step}): ${msg}`
      if (this.logger) {
        this.logger.warn(warning)
      } else {
        console.warn(warning)
      }
    }

    return nextCursorId !== undefined ? { nextCursorId } : {}
  }

  /**
   * Automatically solidify intermediate turn process nodes (host context injections, tool exchanges,
   * intermediate assistant steps) between the opening user/trigger input and the final plain-text
   * assistant answer into real ContextOS container group(s) strictly in place on normal turn completion.
   * Never increases branch count: splits around steering user inputs, real external forks, or
   * placements referenced by other cursors/runs, and only solidifies safe contiguous segments in place.
   * Commits with `recordUndo: false` so the user's Undo stack is never polluted.
   */
  onTurnEnded(input: DshTurnEndInput): void {
    const turnKey = `${input.sessionId}:${input.turn}`
    const tracker = this.findActiveTurnTracker(input.sessionId, input.turn, input.runId)
    this.activeTurns.delete(turnKey)
    if (tracker) {
      this.activeTurnsByRunId.delete(tracker.runId)
    }
    if (input.runId) {
      this.activeTurnsByRunId.delete(input.runId)
    }

    if (input.reason.kind !== 'completed') return
    if (!tracker) return
    if (!this.hasWorkspace(input.sessionId)) return

    const finalPlacementId = input.cursorId?.startsWith('placement:')
      ? input.cursorId.slice('placement:'.length)
      : tracker.writeCursorId.startsWith('placement:')
        ? tracker.writeCursorId.slice('placement:'.length)
        : tracker.lastCommittedPlacementId
    if (!finalPlacementId || !tracker.openingPlacementId) return

    const store = this.getStore(input.sessionId)
    const graph = store.getGraph()
    const finalPlacement = graph.placements[finalPlacementId]
    if (!finalPlacement || finalPlacement.omitted) return
    const finalNode = graph.nodes[finalPlacement.nodeId]
    if (!finalNode || finalNode.kind !== 'assistant') return

    const isFollowing = this.isTrackerStillFollowing(store, tracker, `placement:${finalPlacementId}`)

    const chain = resolvePlacementChain(graph, finalPlacementId)
    const openIdx = chain.findIndex((p) => p.id === tracker.openingPlacementId)
    if (openIdx < 0) return

    // Keep final step's paired reasoning atom outside the turn-process group together with the final assistant
    let finalStartIdx = chain.length - 1
    if (finalStartIdx - 1 > openIdx) {
      const prevPlacement = chain[finalStartIdx - 1]!
      const prevNode = graph.nodes[prevPlacement.nodeId]
      if (
        !prevPlacement.omitted
        && prevNode?.kind === 'reasoning'
        && prevNode.stepId !== undefined
        && finalNode.stepId !== undefined
        && prevNode.stepId === finalNode.stepId
      ) {
        finalStartIdx -= 1
      }
    }

    const middlePlacements = chain.slice(openIdx + 1, finalStartIdx)
    if (middlePlacements.length === 0) return
    const afterMiddlePlacementId = chain[finalStartIdx]!.id

    // Build topology guards so auto-solidification NEVER creates a new sibling branch
    const childrenByParent = new Map<string, string[]>()
    const foldedRefPids = new Set<string>()
    for (const pl of Object.values(graph.placements)) {
      if (pl.parentId !== null) {
        const list = childrenByParent.get(pl.parentId) ?? []
        list.push(pl.id)
        childrenByParent.set(pl.parentId, list)
      }
      if (pl.foldedPlacementIds) {
        for (const fpid of pl.foldedPlacementIds) foldedRefPids.add(fpid)
      }
    }

    const otherActiveCursorPid =
      !isFollowing && graph.activeCursor.kind === 'placement' ? graph.activeCursor.placementId : undefined
    const otherRunCursorPids = new Set<string>()
    for (const other of this.activeTurnsByRunId.values()) {
      if (other.sessionId === input.sessionId && other.writeCursorId.startsWith('placement:')) {
        otherRunCursorPids.add(other.writeCursorId.slice('placement:'.length))
      }
    }

    // Partition middlePlacements into maximal contiguous segments that are 100% safe to replace in-place
    const safeSegments: Placement[][] = []
    let currentSegment: Placement[] = []

    for (let k = 0; k < middlePlacements.length; k += 1) {
      const p = middlePlacements[k]!
      const nextOnChainId = k + 1 < middlePlacements.length ? middlePlacements[k + 1]!.id : afterMiddlePlacementId
      const node = graph.nodes[p.nodeId]
      const childrenOfP = childrenByParent.get(p.id) ?? []
      const hasExternalChild = childrenOfP.some((cid) => cid !== nextOnChainId)

      const isBoundary =
        !node
        || Boolean(p.omitted)
        || node.kind === 'system'
        || node.kind === 'user'
        || node.kind === 'container'
        || Boolean(node.trigger)
        || p.id === otherActiveCursorPid
        || otherRunCursorPids.has(p.id)
        || foldedRefPids.has(p.id)
        || hasExternalChild

      if (isBoundary) {
        if (currentSegment.length > 0) {
          safeSegments.push(currentSegment)
          currentSegment = []
        }
      } else {
        currentSegment.push(p)
      }
    }
    if (currentSegment.length > 0) {
      safeSegments.push(currentSegment)
    }

    if (safeSegments.length === 0) return

    const durationMs = Math.max(0, input.finishedAt - input.startedAt)
    const isSingleFullSegment =
      safeSegments.length === 1 && safeSegments[0]!.length === middlePlacements.length

    const groupOps: ContextOp[] = safeSegments.map((seg) => {
      let toolCount = 0
      let contextCount = 0
      for (const p of seg) {
        const node = graph.nodes[p.nodeId]!
        if (node.kind === 'tool-pair') {
          toolCount += 1
        } else if (node.kind === 'tool-exchange') {
          const body = store.getNodeBody(node.id)?.toolExchange
          toolCount += body ? body.calls.length : 1
        } else if (node.kind === 'context' || node.kind === 'runtime-context') {
          contextCount += 1
        }
      }
      const autoGroup: AutoGroupMeta = {
        kind: 'turn-process',
        turn: input.turn,
        ...(isSingleFullSegment ? { durationMs } : {}),
        toolCount,
        contextCount,
        stepCount: isSingleFullSegment ? Math.max(tracker.stepCount, seg.length) : seg.length,
      }
      return {
        type: 'group.create',
        placementIds: seg.map((p) => p.id),
        title: formatAutoGroupTitle(isSingleFullSegment ? durationMs : undefined),
        autoGroup,
        branchTipPlacementId: finalPlacementId,
        inPlaceOnly: true,
      }
    })

    try {
      store.applyOps(groupOps, { recordUndo: false })
    } catch {
      // Best-effort solidification: never disrupt turn teardown if user mutated the branch concurrently
    }
  }

  /**
   * Recursively project one root occurrence (top-level placement or slice item) into a tree
   * of real occurrences, capturing each nested child's independent edge `slotId` (`childSlotIds[idx]`),
   * `ownerPlacementId`, `childPath`, `childIndexPath`, parent container info, and visibility.
   * Path-scoped cycle detection preserves duplicate occurrences (`[G, G]` or repeated children).
   */
  private projectOccurrenceTree(
    graph: ContextWorkspaceGraph,
    nodeId: string,
    root: {
      placementId?: string
      sliceId?: string
      sliceIndex?: number
      slotId?: string
      omitted: boolean
      label?: string
      visible: boolean
    },
    nested?: {
      depth: number
      childPath: string[]
      childIndexPath: number[]
      parentSlotId?: string
      parentContainerId?: string
      parentContainerTitle?: string
    },
    ancestors = new Set<string>(),
  ): ProjectedOccurrenceNode | undefined {
    if (ancestors.has(nodeId)) return undefined
    const node = graph.nodes[nodeId]
    if (!node) return undefined

    const depth = nested?.depth ?? 0
    const occurrence: ProjectedOccurrence = {
      ...(root.placementId !== undefined ? { placementId: root.placementId } : {}),
      ...(depth > 0 && root.placementId !== undefined ? { ownerPlacementId: root.placementId } : {}),
      ...(root.sliceId !== undefined ? { sliceId: root.sliceId } : {}),
      ...(root.sliceIndex !== undefined ? { sliceIndex: root.sliceIndex } : {}),
      ...(root.slotId !== undefined ? { slotId: root.slotId } : {}),
      nodeId: node.id,
      kind: node.kind,
      title: node.title,
      depth,
      ...(nested !== undefined ? { childPath: nested.childPath, childIndexPath: nested.childIndexPath } : {}),
      ...(nested?.parentSlotId !== undefined ? { parentSlotId: nested.parentSlotId } : {}),
      ...(nested?.parentContainerId !== undefined ? { parentContainerId: nested.parentContainerId } : {}),
      ...(nested?.parentContainerTitle !== undefined ? { parentContainerTitle: nested.parentContainerTitle } : {}),
      omitted: root.omitted,
      ...(root.label !== undefined ? { label: root.label } : {}),
      visible: root.visible,
    }

    const children: ProjectedOccurrenceNode[] = []
    if (node.kind === 'container' && node.children && node.children.length > 0) {
      const nextAncestors = new Set(ancestors)
      nextAncestors.add(node.id)
      const basePath = nested ? nested.childPath : [node.id]
      const baseIdxPath = nested ? nested.childIndexPath : []
      for (let idx = 0; idx < node.children.length; idx += 1) {
        const cid = node.children[idx]!
        const childSlotId = node.childSlotIds?.[idx]
        const childTree = this.projectOccurrenceTree(
          graph,
          cid,
          {
            ...(root.placementId !== undefined ? { placementId: root.placementId } : {}),
            ...(root.sliceId !== undefined ? { sliceId: root.sliceId } : {}),
            ...(root.sliceIndex !== undefined ? { sliceIndex: root.sliceIndex } : {}),
            ...(childSlotId !== undefined ? { slotId: childSlotId } : {}),
            omitted: root.omitted,
            ...(root.label !== undefined ? { label: root.label } : {}),
            visible: root.visible,
          },
          {
            depth: depth + 1,
            childPath: [...basePath, cid],
            childIndexPath: [...baseIdxPath, idx],
            ...(root.slotId !== undefined ? { parentSlotId: root.slotId } : {}),
            parentContainerId: node.id,
            parentContainerTitle: node.title,
          },
          nextAncestors,
        )
        if (childTree) children.push(childTree)
      }
    }

    return { occurrence, children }
  }

  /**
   * Unified workspace-wide occurrence index shared across `inspectContextMap` and `searchContext`.
   * Maps every `nodeId` to all of its true edge occurrences across placements, nested containers, and slices.
   */
  private buildWorkspaceOccurrenceIndex(
    store: ContextWorkspaceStore,
    graph: ContextWorkspaceGraph,
    cursor?: ContextCursor,
  ): Map<string, ProjectedOccurrence[]> {
    const effectiveCursor = cursor ?? graph.activeCursor
    const compiledView = store.getCompiledActiveView(effectiveCursor)
    const activePlacementIds = new Set<string>()
    for (const entry of compiledView.entries) {
      if (entry.kind === 'placement') {
        activePlacementIds.add(entry.placementId)
      } else if (entry.kind === 'fold') {
        for (const ps of entry.state.pinnedSources) {
          activePlacementIds.add(ps.placementId)
        }
      }
    }
    const activeSliceId = effectiveCursor.kind === 'slice' ? effectiveCursor.sliceId : undefined

    const byNodeId = new Map<string, ProjectedOccurrence[]>()
    const collectTree = (tree: ProjectedOccurrenceNode): void => {
      const list = byNodeId.get(tree.occurrence.nodeId) ?? []
      list.push(tree.occurrence)
      byNodeId.set(tree.occurrence.nodeId, list)
      for (const child of tree.children) {
        collectTree(child)
      }
    }

    const sortedPlacements = Object.values(graph.placements).sort(
      (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
    )
    for (const p of sortedPlacements) {
      const tree = this.projectOccurrenceTree(graph, p.nodeId, {
        placementId: p.id,
        ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
        omitted: Boolean(p.omitted),
        ...(p.label !== undefined ? { label: p.label } : {}),
        visible: activePlacementIds.has(p.id),
      })
      if (tree) collectTree(tree)
    }

    const sortedSlices = Object.values(graph.slices).sort((a, b) => a.id.localeCompare(b.id))
    for (const slice of sortedSlices) {
      const isSliceActive = activeSliceId === slice.id
      for (let idx = 0; idx < slice.nodeIds.length; idx += 1) {
        const nodeId = slice.nodeIds[idx]!
        const itemSlotId = slice.itemSlotIds?.[idx]
        const tree = this.projectOccurrenceTree(graph, nodeId, {
          sliceId: slice.id,
          sliceIndex: idx,
          ...(itemSlotId !== undefined ? { slotId: itemSlotId } : {}),
          omitted: false,
          visible: isSliceActive,
        })
        if (tree) collectTree(tree)
      }
    }

    return byNodeId
  }

  /** Build a compact, low-token context map including relative paths, tool callIds, nested child slotIds, and KV cache diff. */
  inspectContextMap(
    sessionId: string,
    options: { includeOmitted?: boolean; tail?: number; minTokens?: number } = {},
  ): { text: string; data: Record<string, unknown> } {
    const store = this.getStore(sessionId)
    const traceStore = this.getTraceStore(sessionId)
    const graph = store.getGraph()
    const compiledView = store.getCompiledActiveView(graph.activeCursor)
    const lastModel = this.getLastModelSelection(sessionId)
    const { mat, implicitRuntime } = this.buildEffectiveMaterialization(
      store,
      lastModel ? { fallbackModel: lastModel } : undefined,
    )
    const kvDiff = diffKvPrefix(traceStore.latestPrefixHashes(), mat)

    const includeOmitted = options.includeOmitted ?? false
    const minTokens = options.minTokens !== undefined && options.minTokens > 0 ? options.minTokens : undefined
    const tail = options.tail !== undefined && options.tail > 0 ? Math.floor(options.tail) : undefined

    // Materialized leaf items excluding any spliced implicit runtime item align 1:1 in DFS order
    // with the active compiled view entries (even under repeated `[G, G]` / duplicate children).
    const nonImplicitMatItems = implicitRuntime
      ? mat.items.filter((item) => item !== implicitRuntime.item)
      : mat.items
    const matItemByFoldId = new Map<string, MaterializedItem>()
    for (const item of nonImplicitMatItems) {
      if (item.foldId) matItemByFoldId.set(item.foldId, item)
    }

    let omittedCount = 0
    interface MapRow {
      line: string
      tokens: number
      data: Record<string, unknown>
    }
    const allRows: MapRow[] = []

    const formatToolMeta = (nodeId: string, kind: ContextNodeKind) => {
      if (kind === 'tool-pair') {
        const pair = store.getNodeBody(nodeId)?.toolPair
        if (!pair) return undefined
        const name = pair.result.name || pair.call.name || 'tool'
        const tokens = estimateTokens(pair.result.content)
        const toolCallsMeta = [
          {
            callId: pair.call.callId,
            name,
            tokens,
            ...(pair.result.pruned ? { pruned: true } : {}),
          },
        ]
        const suffix = ` | call:${pair.call.name}(${pair.call.callId})${pair.result.pruned ? ' [pruned]' : ''}`
        return { toolCallsMeta, suffix }
      }
      if (kind === 'tool-exchange') {
        const ex = store.getNodeBody(nodeId)?.toolExchange
        if (!ex) return undefined
        const callNameById = new Map(ex.calls.map((c) => [c.callId, c.name]))
        const toolCallsMeta = ex.results.map((r) => ({
          callId: r.callId,
          name: r.name || callNameById.get(r.callId) || 'tool',
          tokens: estimateTokens(r.content),
          ...(r.pruned ? { pruned: true } : {}),
        }))
        const callsSummary = toolCallsMeta
          .map((c) => `${c.callId}:${c.name}(~${c.tokens}${c.pruned ? ',pruned' : ''})`)
          .join(',')
        return {
          toolCallsMeta,
          suffix: callsSummary ? ` | calls:${callsSummary}` : '',
        }
      }
      return undefined
    }

    interface ResolvedTreeTokens {
      node: ProjectedOccurrenceNode
      tokens: number
      children: ResolvedTreeTokens[]
    }

    let matCursor = 0
    const resolveTreeTokens = (tree: ProjectedOccurrenceNode): ResolvedTreeTokens => {
      const occ = tree.occurrence
      const meta = graph.nodes[occ.nodeId]
      if (meta?.kind === 'container') {
        let rollup = 0
        const resolvedChildren: ResolvedTreeTokens[] = []
        for (const child of tree.children) {
          const resolvedChild = resolveTreeTokens(child)
          rollup += resolvedChild.tokens
          resolvedChildren.push(resolvedChild)
        }
        return { node: tree, tokens: rollup, children: resolvedChildren }
      }
      let tok = 0
      if (occ.visible && !occ.omitted) {
        if (matCursor < nonImplicitMatItems.length && nonImplicitMatItems[matCursor]!.nodeId === occ.nodeId) {
          tok = nonImplicitMatItems[matCursor]!.estimatedTokens
          matCursor += 1
        } else {
          const fallback = nonImplicitMatItems.find(
            (m) => m.nodeId === occ.nodeId && (occ.placementId === undefined || m.placementId === occ.placementId),
          )
          tok = fallback?.estimatedTokens ?? 0
        }
      }
      return { node: tree, tokens: tok, children: [] }
    }

    const emitResolvedTree = (resolved: ResolvedTreeTokens): void => {
      const occ = resolved.node.occurrence
      const node = graph.nodes[occ.nodeId]
      if (!node) return
      const tok = resolved.tokens

      const flags: string[] = []
      if (occ.sliceId !== undefined && occ.depth === 0) flags.push('slice')
      if (node.pinned) flags.push('pin')
      if (occ.omitted) flags.push('omitted')
      if (node.managed) flags.push(node.managed)
      if (node.autoGroup) flags.push(`autoGroup:${node.autoGroup.kind}`)
      if (node.kind === 'context' && typeof node.messageSource?.['kind'] === 'string') {
        flags.push(`src:${node.messageSource['kind']}`)
      }
      if (occ.depth === 0 && occ.placementId !== undefined) {
        const siblings = store.listSiblings(occ.placementId)
        if (siblings.siblings.length > 1) {
          flags.push(`branch:${siblings.activeIndex + 1}/${siblings.siblings.length}`)
        }
      }
      if (occ.depth > 0) {
        const parentRef = occ.parentSlotId ?? occ.parentContainerId
        if (parentRef) flags.push(`in:${parentRef}`)
      }

      const toolInfo =
        node.kind === 'tool-exchange' || node.kind === 'tool-pair'
          ? formatToolMeta(occ.nodeId, node.kind)
          : undefined
      const relFile = node.bodyFile
      const slotTag = occ.slotId ? `[${occ.slotId}] ` : ''
      const indent = '  '.repeat(occ.depth)

      let locationLabel: string
      if (occ.depth === 0) {
        locationLabel =
          occ.placementId !== undefined
            ? occ.placementId
            : `#${(occ.sliceIndex ?? 0) + 1}`
      } else {
        const idxSuffix = `[${(occ.childIndexPath ?? []).join('.')}]`
        locationLabel =
          occ.ownerPlacementId !== undefined
            ? `${occ.ownerPlacementId}${idxSuffix}`
            : `#${(occ.sliceIndex ?? 0) + 1}${idxSuffix}`
      }

      const line =
        `${indent}${slotTag}${locationLabel} | ${occ.nodeId} | ${node.kind} | ~${tok}t`
        + (flags.length > 0 ? ` | [${flags.join(',')}]` : '')
        + (relFile ? ` | ${relFile}` : '')
        + ` | ${node.title}`
        + (toolInfo?.suffix ?? '')

      const rowData: Record<string, unknown> = {
        ...(occ.depth === 0 && occ.placementId !== undefined ? { placementId: occ.placementId } : {}),
        ...(occ.ownerPlacementId !== undefined ? { ownerPlacementId: occ.ownerPlacementId } : {}),
        ...(occ.sliceIndex !== undefined ? { sliceIndex: occ.sliceIndex } : {}),
        ...(occ.slotId ? { slotId: occ.slotId } : {}),
        nodeId: occ.nodeId,
        kind: node.kind,
        tokens: tok,
        depth: occ.depth,
        visible: occ.visible,
        ...(occ.childPath !== undefined ? { childPath: occ.childPath } : {}),
        ...(occ.childIndexPath !== undefined ? { childIndexPath: occ.childIndexPath } : {}),
        ...(occ.parentSlotId !== undefined ? { parentSlotId: occ.parentSlotId } : {}),
        ...(occ.parentContainerId !== undefined ? { parentContainerId: occ.parentContainerId } : {}),
        ...(occ.parentContainerTitle !== undefined ? { parentContainerTitle: occ.parentContainerTitle } : {}),
        ...(node.kind === 'container' ? { childCount: node.children?.length ?? 0 } : {}),
        ...(relFile !== undefined ? { file: relFile } : {}),
        ...(flags.length > 0 ? { flags } : {}),
        ...(toolInfo ? { calls: toolInfo.toolCallsMeta } : {}),
      }

      allRows.push({ line, tokens: tok, data: rowData })
      for (const child of resolved.children) {
        emitResolvedTree(child)
      }
    }

    const emitFoldEntry = (entry: Extract<CompiledActiveEntry, { kind: 'fold' }>): void => {
      const summaryNode = graph.nodes[entry.summaryNodeId]
      const matItem =
        (matCursor < nonImplicitMatItems.length && nonImplicitMatItems[matCursor]?.foldId === entry.foldId
          ? nonImplicitMatItems[matCursor++]
          : matItemByFoldId.get(entry.foldId))
      const tok =
        matItem?.estimatedTokens
        ?? estimateTokens(store.getNodeBody(entry.summaryNodeId)?.text ?? summaryNode?.inlineText ?? '')

      const flags: string[] = [
        'fold',
        `src:${entry.state.aliveSourceCount}/${entry.state.totalSourceCount}`,
      ]
      if (entry.state.pinnedSources.length > 0) {
        flags.push(`pin:${entry.state.pinnedSources.length}`)
      }
      if (entry.state.stale) {
        flags.push('stale')
      }
      if (entry.state.crossedBranchPoints.length > 0) {
        flags.push(`branches:${entry.state.crossedBranchPoints.length}`)
      }

      const relFile = summaryNode?.bodyFile
      const slotTag = entry.slotId ? `[${entry.slotId}] ` : ''
      const title = summaryNode?.title ?? entry.foldId
      const line =
        `${slotTag}fold:${entry.foldId} | ${entry.summaryNodeId} | summary | ~${tok}t`
        + ` | [${flags.join(',')}]`
        + (relFile ? ` | ${relFile}` : '')
        + ` | ${title}`

      const rowData: Record<string, unknown> = {
        foldId: entry.foldId,
        slotId: entry.slotId,
        nodeId: entry.summaryNodeId,
        kind: 'summary',
        tokens: tok,
        depth: 0,
        visible: true,
        totalSourceCount: entry.state.totalSourceCount,
        aliveSourceCount: entry.state.aliveSourceCount,
        missingSourceCount: entry.state.missingSourceCount,
        changedSourceCount: entry.state.changedSourceCount,
        pinnedCount: entry.state.pinnedSources.length,
        stale: entry.state.stale,
        ...(entry.state.crossedBranchPoints.length > 0
          ? { crossedBranchCount: entry.state.crossedBranchPoints.length }
          : {}),
        ...(relFile !== undefined ? { file: relFile } : {}),
        flags,
      }
      allRows.push({ line, tokens: tok, data: rowData })
    }

    if (graph.activeCursor.kind === 'placement') {
      const physicalChain = resolvePlacementChain(graph, graph.activeCursor.placementId)
      const omittedPlacements = physicalChain.filter((p) => p.omitted)
      omittedCount = omittedPlacements.length

      for (const entry of compiledView.entries) {
        if (entry.kind === 'fold') {
          emitFoldEntry(entry)
          continue
        }
        if (entry.kind === 'placement') {
          const p = graph.placements[entry.placementId]
          const tree = this.projectOccurrenceTree(graph, entry.nodeId, {
            placementId: entry.placementId,
            ...(entry.slotId !== undefined
              ? { slotId: entry.slotId }
              : p?.slotId !== undefined
                ? { slotId: p.slotId }
                : {}),
            omitted: false,
            ...(p?.label !== undefined ? { label: p.label } : {}),
            visible: true,
          })
          if (!tree) continue
          emitResolvedTree(resolveTreeTokens(tree))
        }
      }

      if (includeOmitted && omittedPlacements.length > 0) {
        for (const p of omittedPlacements) {
          const tree = this.projectOccurrenceTree(graph, p.nodeId, {
            placementId: p.id,
            ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
            omitted: true,
            ...(p.label !== undefined ? { label: p.label } : {}),
            visible: false,
          })
          if (!tree) continue
          emitResolvedTree(resolveTreeTokens(tree))
        }
      }
    } else if (graph.activeCursor.kind === 'slice') {
      for (const entry of compiledView.entries) {
        if (entry.kind !== 'slice-item') continue
        const tree = this.projectOccurrenceTree(graph, entry.nodeId, {
          sliceId: entry.sliceId,
          sliceIndex: entry.index,
          ...(entry.slotId !== undefined ? { slotId: entry.slotId } : {}),
          omitted: false,
          visible: true,
        })
        if (!tree) continue
        emitResolvedTree(resolveTreeTokens(tree))
      }
    }

    let filtered = allRows
    let filteredByTokens = 0
    if (minTokens !== undefined) {
      const next = filtered.filter((r) => r.tokens >= minTokens)
      filteredByTokens = filtered.length - next.length
      filtered = next
    }
    let truncatedHead = 0
    if (tail !== undefined && filtered.length > tail) {
      truncatedHead = filtered.length - tail
      filtered = filtered.slice(-tail)
    }

    const cursorLabel =
      graph.activeCursor.kind === 'placement'
        ? graph.activeCursor.placementId
        : graph.activeCursor.kind === 'slice'
          ? `slice:${graph.activeCursor.sliceId}`
          : 'empty'

    const lines: string[] = []
    lines.push(`workspace: ${store.dir}`)
    lines.push(
      `cursor: ${cursorLabel} | tokens: ~${mat.totalEstimatedTokens} | kvReuse: ${kvDiff.reusableMessages} msgs (~${kvDiff.reusableTokens} tok)`
      + (kvDiff.invalidatedFromIndex !== null ? ` | kvBreakAt: #${kvDiff.invalidatedFromIndex}` : ''),
    )
    if (truncatedHead > 0) {
      lines.push(`(... ${truncatedHead} earlier rows omitted by tail=${tail})`)
    }
    for (const row of filtered) {
      lines.push(row.line)
    }
    if (filteredByTokens > 0) {
      lines.push(`(${filteredByTokens} rows below minTokens=${minTokens} hidden)`)
    }
    if (omittedCount > 0 && !includeOmitted) {
      lines.push(`(${omittedCount} omitted placements hidden; pass includeOmitted:true to list them)`)
    }

    const slices = Object.values(graph.slices).map((s) => ({
      id: s.id,
      title: s.title,
      itemCount: s.nodeIds.length,
    }))
    if (slices.length > 0) {
      lines.push(`slices: ${slices.map((s) => `${s.id}:${s.title}(${s.itemCount})`).join(', ')}`)
    }

    const backendKind = store.getBackendKind()
    return {
      text: lines.join('\n'),
      data: {
        workspaceDir: store.dir,
        graphFile: backendKind === 'sqlite' ? SQLITE_DB_FILENAME : 'graph.yaml',
        backendKind,
        cursor: cursorLabel,
        totalEstimatedTokens: mat.totalEstimatedTokens,
        kvCachePreview: kvDiff,
        omittedCount,
        totalRowCount: allRows.length,
        activeCount: filtered.length,
        ...(filteredByTokens > 0 ? { filteredByTokens } : {}),
        ...(truncatedHead > 0 ? { truncatedHead } : {}),
        rows: filtered.map((r) => r.data),
        ...(slices.length > 0 ? { slices } : {}),
      },
    }
  }

  /**
   * Read-only full-text / substring search across a session workspace via SQLite FTS5.
   * Never implicitly initializes an empty workspace if none exists on disk.
   */
  searchContext(
    sessionId: string,
    query: string,
    options?: ContextSearchOptions,
  ): {
    text: string
    data: {
      ok: true
      query: string
      total: number
      hits: ContextSearchHitWithSlots[]
    }
  } {
    const trimmed = query.trim()
    if (!this.hasWorkspace(sessionId)) {
      return {
        text: `No matches for "${trimmed}" (workspace not initialized).`,
        data: {
          ok: true,
          query: trimmed,
          total: 0,
          hits: [],
        },
      }
    }

    const store = this.getStore(sessionId)
    const rawHits = store.search(trimmed, options)
    const graph = store.getGraph()
    const occurrenceIndex = this.buildWorkspaceOccurrenceIndex(store, graph, options?.cursor)
    const activeOnly = options?.scope === 'active'

    const hits: ContextSearchHitWithSlots[] = rawHits.map((hit) => {
      const projected = occurrenceIndex.get(hit.nodeId) ?? []
      const scoped = activeOnly ? projected.filter((occ) => occ.visible) : projected
      // Present active/visible occurrences first while preserving deterministic graph order within each bucket
      const ordered = [...scoped].sort((a, b) => Number(b.visible) - Number(a.visible))
      const occurrences: ContextSearchOccurrenceWithSlot[] = ordered.map((occ) => ({
        ...(occ.placementId !== undefined ? { placementId: occ.placementId } : {}),
        ...(occ.ownerPlacementId !== undefined ? { ownerPlacementId: occ.ownerPlacementId } : {}),
        ...(occ.sliceId !== undefined ? { sliceId: occ.sliceId } : {}),
        ...(occ.sliceIndex !== undefined ? { sliceIndex: occ.sliceIndex } : {}),
        ...(occ.slotId !== undefined ? { slotId: occ.slotId } : {}),
        ...(occ.childPath !== undefined ? { childPath: occ.childPath } : {}),
        ...(occ.childIndexPath !== undefined ? { childIndexPath: occ.childIndexPath } : {}),
        ...(occ.parentSlotId !== undefined ? { parentSlotId: occ.parentSlotId } : {}),
        ...(occ.parentContainerId !== undefined ? { parentContainerId: occ.parentContainerId } : {}),
        ...(occ.parentContainerTitle !== undefined ? { parentContainerTitle: occ.parentContainerTitle } : {}),
        depth: occ.depth,
        omitted: occ.omitted,
        visible: occ.visible,
        ...(occ.label !== undefined ? { label: occ.label } : {}),
      }))
      return {
        ...hit,
        occurrences,
      }
    })

    const lines: string[] = []
    if (hits.length === 0) {
      lines.push(`No matches for "${trimmed}".`)
    } else {
      lines.push(`search: "${trimmed}" | hits: ${hits.length}`)
      for (const hit of hits) {
        const viewTag = hit.inActiveView ? '[inActiveView]' : '[inactive]'
        const slotIds: string[] = []
        const seenSlots = new Set<string>()
        for (const occ of hit.occurrences) {
          if (occ.slotId && !seenSlots.has(occ.slotId)) {
            seenSlots.add(occ.slotId)
            slotIds.push(occ.slotId)
          }
        }
        const slotTag = slotIds.length > 0 ? `[${slotIds.join(',')}] ` : ''
        const snippet = hit.snippet.replace(/\s+/g, ' ').trim()
        lines.push(
          `${viewTag} ${slotTag}${hit.nodeId} | ${hit.kind} | ${hit.title}`
          + (snippet ? ` | ${snippet}` : ''),
        )
      }
    }

    return {
      text: lines.join('\n'),
      data: {
        ok: true,
        query: trimmed,
        total: hits.length,
        hits,
      },
    }
  }

  /**
   * Build messages for contextual AI summarization on the frozen compiled active view:
   * - Includes full preceding effective context as prefix messages (preserving KV cache & keeping earlier folds collapsed)
   * - Includes clearly delimited `<target_segment>` annotating each item as `[RETAIN-VERBATIM / PINNED]` or `[REPLACE]`
   *   without splitting around pinned items or rejecting all-pinned selections
   * - Includes `<subsequent_context>` when entries follow the target range as read-only reference for disambiguation/dependencies
   * - Enforces a strict scope firewall (prefix/system/runtime/subsequent are read-only), historical tense + open-objectives
   *   carry-forward, KEEP VERBATIM/DROP fidelity rules, language preservation, and automatic Tier 2 distillation for nested folds
   * - Preserves full tool call arguments, budgets verbose tool outputs to 4000 chars, and annotates non-text contentBlocks.
   */
  buildSummarizeMessages(
    sessionId: string,
    targetOrPlacementIds: readonly string[] | SummarizeTargetInput,
    customInstruction?: string,
  ): {
    messages: DshMessage[]
    pinnedCount: number
    skippedPinnedCount: number
    targetCount: number
    segmentCount: number
    defaultTitle: string
  } {
    const isIdArray = (v: readonly string[] | SummarizeTargetInput): v is readonly string[] => Array.isArray(v)
    const input: SummarizeTargetInput = isIdArray(targetOrPlacementIds)
      ? {
          placementIds: targetOrPlacementIds,
          ...(customInstruction !== undefined ? { instruction: customInstruction } : {}),
        }
      : {
          ...targetOrPlacementIds,
          ...(customInstruction !== undefined && targetOrPlacementIds.instruction === undefined
            ? { instruction: customInstruction }
            : {}),
        }

    const rawPlacementIds = input.placementIds ?? []
    const rawFoldIds = input.foldIds ?? []
    const rawTargetIds = input.targetIds ?? []
    const effectiveInstruction = input.instruction?.trim() || undefined

    if (rawPlacementIds.length === 0 && rawFoldIds.length === 0 && rawTargetIds.length === 0) {
      throw new Error('Missing placementIds')
    }
    assertValidSessionId(sessionId)
    if (!this.handlesSession(sessionId)) {
      throw new ContextForbiddenError('ACP 外部代理会话不支持上下文总结')
    }
    if (!this.hasWorkspace(sessionId)) {
      throw new Error(`Workspace for session "${sessionId}" not initialized`)
    }

    const store = this.getStore(sessionId)
    const graph = store.getGraph()
    const compiledView = store.getCompiledActiveView(graph.activeCursor)

    const placementEntryIdx = new Map<string, number>()
    const foldEntryIdx = new Map<string, number>()
    for (let i = 0; i < compiledView.entries.length; i += 1) {
      const entry = compiledView.entries[i]!
      if (entry.kind === 'placement') {
        placementEntryIdx.set(entry.placementId, i)
      } else if (entry.kind === 'fold') {
        foldEntryIdx.set(entry.foldId, i)
      }
    }

    const selectedEntryIndices = new Set<number>()
    for (const pid of rawPlacementIds) {
      const idx = placementEntryIdx.get(pid)
      if (idx !== undefined) {
        selectedEntryIndices.add(idx)
        continue
      }
      if (!graph.placements[pid]) {
        throw new Error(`Placement "${pid}" not found`)
      }
      throw new ContextConflictError(`Placement "${pid}" is not on the active chain`)
    }

    for (const fid of rawFoldIds) {
      const idx = foldEntryIdx.get(fid)
      if (idx !== undefined) {
        selectedEntryIndices.add(idx)
        continue
      }
      if (!graph.folds?.[fid]) {
        throw new Error(`Fold "${fid}" not found`)
      }
      throw new ContextConflictError(`Fold "${fid}" is not active on the current branch`)
    }

    for (const rawTargetId of rawTargetIds) {
      const tid = normalizeFoldTargetId(rawTargetId)
      const pIdx = placementEntryIdx.get(tid)
      if (pIdx !== undefined) {
        selectedEntryIndices.add(pIdx)
        continue
      }
      const fIdx = foldEntryIdx.get(tid)
      if (fIdx !== undefined) {
        selectedEntryIndices.add(fIdx)
        continue
      }
      if (graph.placements[tid] || graph.folds?.[tid]) {
        throw new ContextConflictError(`Target "${tid}" is not active on the current branch`)
      }
      throw new Error(`Target "${tid}" not found`)
    }

    const orderedTargetIndices = [...selectedEntryIndices].sort((a, b) => a - b)
    if (orderedTargetIndices.length === 0) {
      throw new Error('No active targets selected to summarize')
    }

    const firstTargetIdx = orderedTargetIndices[0]!
    const lastTargetIdx = orderedTargetIndices[orderedTargetIndices.length - 1]!
    const fallbackModel = this.getLastModelSelection(sessionId) ?? { provider: 'unknown', model: 'unknown' }

    // Build prefix messages from the frozen compiled active view (keeping earlier folds collapsed)
    const prefixMessages: DshMessage[] = []
    if (firstTargetIdx > 0) {
      const { mat, implicitRuntime } = this.buildEffectiveMaterialization(store, { fallbackModel })
      for (const item of mat.items) {
        if (implicitRuntime && item === implicitRuntime.item) {
          for (const m of item.messages) {
            const converted = this.toDshMessage(m, store, fallbackModel)
            if (converted) prefixMessages.push(converted)
          }
          continue
        }
        const entryIdx =
          item.foldId !== undefined
            ? foldEntryIdx.get(item.foldId)
            : item.placementId !== undefined
              ? placementEntryIdx.get(item.placementId)
              : undefined
        if (entryIdx !== undefined && entryIdx < firstTargetIdx) {
          for (const m of item.messages) {
            const converted = this.toDshMessage(m, store, fallbackModel)
            if (converted) prefixMessages.push(converted)
          }
        }
      }
    }

    const MAX_TOOL_RESULT_CHARS = 4000
    const formatBudgetedToolOutput = (raw: string): string => {
      if (raw.length <= MAX_TOOL_RESULT_CHARS) return raw
      return `${raw.slice(0, MAX_TOOL_RESULT_CHARS)}\n...[truncated, total ${raw.length} chars]`
    }

    const formatNonTextBlocksSummary = (blocks: readonly unknown[] | undefined): string => {
      if (!Array.isArray(blocks) || blocks.length === 0) return ''
      const counts = new Map<string, number>()
      for (const blk of blocks) {
        if (!blk || typeof blk !== 'object') continue
        const t = (blk as { type?: unknown }).type
        if (typeof t !== 'string' || t === 'text' || t === 'reasoning' || t === 'tool-call') continue
        counts.set(t, (counts.get(t) ?? 0) + 1)
      }
      if (counts.size === 0) return ''
      const parts = [...counts.entries()].map(([type, count]) => `${type}×${count}`)
      return `[Non-text blocks: ${parts.join(', ')}]`
    }

    const renderNodeRecursive = (nodeId: string, depth = 0): string => {
      const node = graph.nodes[nodeId]
      if (!node) return ''
      const indent = '  '.repeat(depth)
      if (node.kind === 'container') {
        const inner = (node.children ?? [])
          .map((cid) => renderNodeRecursive(cid, depth + 1))
          .filter((s) => s.length > 0)
          .join('\n')
        return `${indent}[Group: ${node.title}]\n${inner}`
      }
      const loaded = store.getNodeBody(nodeId)
      if (node.kind === 'tool-pair' && loaded?.toolPair) {
        const pair = loaded.toolPair
        const name = pair.call.name || pair.result.name || 'tool'
        const validMeta = filterValidToolMeta(node, pair)
        const attachNote = formatNonTextBlocksSummary(validMeta?.[pair.call.callId]?.contentBlocks)
        const errTag = pair.result.isError ? ' [ERROR]' : ''
        const lines = [
          `${indent}[tool-pair: ${node.title}]`,
          `${indent}Call: ${name}(${pair.call.arguments})`,
          `${indent}Result${errTag}: ${formatBudgetedToolOutput(pair.result.content)}`,
        ]
        if (attachNote) lines.push(`${indent}${attachNote}`)
        return lines.join('\n')
      }
      if (node.kind === 'tool-exchange' && loaded?.toolExchange) {
        const ex = loaded.toolExchange
        const validMeta = filterValidToolMeta(node, ex)
        const resultByCallId = new Map(ex.results.map((r) => [r.callId, r]))
        const matchedCallIds = new Set<string>()
        const lines: string[] = [`${indent}[tool-exchange: ${node.title}]`]
        if (ex.assistantText) lines.push(`${indent}Assistant: ${ex.assistantText}`)
        for (const call of ex.calls) {
          matchedCallIds.add(call.callId)
          const res = resultByCallId.get(call.callId)
          const errTag = res?.isError ? ' [ERROR]' : ''
          lines.push(`${indent}Call: ${call.name}(${call.arguments})`)
          if (res) {
            lines.push(`${indent}Result${errTag}: ${formatBudgetedToolOutput(res.content)}`)
          }
          const attachNote = formatNonTextBlocksSummary(validMeta?.[call.callId]?.contentBlocks)
          if (attachNote) lines.push(`${indent}${attachNote}`)
        }
        for (const res of ex.results) {
          if (matchedCallIds.has(res.callId)) continue
          const errTag = res.isError ? ' [ERROR]' : ''
          lines.push(`${indent}Result(${res.name || res.callId})${errTag}: ${formatBudgetedToolOutput(res.content)}`)
          const attachNote = formatNonTextBlocksSummary(validMeta?.[res.callId]?.contentBlocks)
          if (attachNote) lines.push(`${indent}${attachNote}`)
        }
        return lines.join('\n')
      }
      const text = loaded?.text ?? node.inlineText ?? ''
      const attachNote = formatNonTextBlocksSummary(node.contentBlocks)
      const lines = [`${indent}[${node.kind}: ${node.title}]`]
      if (text.length > 0) lines.push(text)
      if (attachNote) lines.push(`${indent}${attachNote}`)
      return lines.join('\n')
    }

    const renderFoldEntryCompact = (
      entry: Extract<CompiledActiveEntry, { kind: 'fold' }>,
      annotatePinnedForTarget: boolean,
    ): string => {
      const summaryNode = graph.nodes[entry.summaryNodeId]
      const summaryBody = store.getNodeBody(entry.summaryNodeId)
      const summaryText = summaryBody?.text ?? summaryNode?.inlineText ?? ''
      const title = summaryNode?.title ?? entry.foldId
      const lines: string[] = [
        `[summary (folded ${entry.slotId}, covers ${entry.state.aliveSourceCount}/${entry.state.totalSourceCount}): ${title}]`,
      ]
      if (summaryText.length > 0) lines.push(summaryText)
      const retained = [...walkFoldPins(entry.state)]
      if (retained.length > 0) {
        lines.push('Retained pinned items inside this fold:')
        for (const item of retained) {
          const prefix = annotatePinnedForTarget ? '[RETAIN-VERBATIM / PINNED] ' : '[PINNED] '
          const nodeId = item.kind === 'fold' ? item.state.summaryNodeId : item.source.nodeId
          lines.push(`${prefix}${renderNodeRecursive(nodeId, 1)}`)
        }
      }
      return lines.join('\n')
    }

    const targetSections: string[] = []
    let pinnedCount = 0
    let targetCount = 0
    let nestedSummaryCount = 0
    let rawTargetCount = 0
    let replaceCount = 0

    for (const idx of orderedTargetIndices) {
      const entry = compiledView.entries[idx]!
      if (entry.kind === 'fold') {
        targetCount += 1
        nestedSummaryCount += 1
        const summaryNode = graph.nodes[entry.summaryNodeId]
        const foldPinnedCount =
          [...walkFoldPins(entry.state)].length + (summaryNode?.pinned ? 1 : 0)
        pinnedCount += foldPinnedCount
        const isFoldSummaryPinned = Boolean(summaryNode?.pinned)
        if (!isFoldSummaryPinned) replaceCount += 1
        const tag = isFoldSummaryPinned ? '[RETAIN-VERBATIM / PINNED]' : '[REPLACE]'
        targetSections.push(`${tag}\n${renderFoldEntryCompact(entry, true)}`)
        continue
      }

      const node = graph.nodes[entry.nodeId]
      if (!node) continue
      targetCount += 1
      if (node.kind === 'summary') {
        nestedSummaryCount += 1
      } else {
        rawTargetCount += 1
      }
      const isPinned = hasPinnedRecursive(graph, node.id)
      if (isPinned) {
        pinnedCount += 1
      } else {
        replaceCount += 1
      }
      const tag = isPinned ? '[RETAIN-VERBATIM / PINNED]' : '[REPLACE]'
      targetSections.push(`${tag}\n${renderNodeRecursive(node.id)}`)
    }

    if (targetCount === 0) {
      throw new Error('No active targets selected to summarize')
    }

    // Build subsequent context (entries after lastTargetIdx) keeping folds collapsed
    const subsequentSections: string[] = []
    for (let i = lastTargetIdx + 1; i < compiledView.entries.length; i += 1) {
      const entry = compiledView.entries[i]!
      if (entry.kind === 'fold') {
        subsequentSections.push(renderFoldEntryCompact(entry, false))
      } else if (graph.nodes[entry.nodeId]) {
        subsequentSections.push(renderNodeRecursive(entry.nodeId))
      }
    }

    const bodyForPrompt = targetSections.join('\n\n---\n\n')
    const hasPrefixContext = prefixMessages.length > 0
    const hasSubsequentContext = subsequentSections.length > 0
    const hasNestedSummaries = nestedSummaryCount > 0
    const isPureDistillation = hasNestedSummaries && rawTargetCount === 0

    const subsequentBlock = hasSubsequentContext
      ? '\n\n以下 <subsequent_context> 为选区之后的只读参照对话（会继续保留在上下文中），仅用于消歧与判断依赖，严禁将其内容写入本摘要：\n'
        + `<subsequent_context>\n${subsequentSections.join('\n\n---\n\n')}\n</subsequent_context>`
      : ''

    const outsideSources: string[] = ['系统提示词、运行环境与工具说明']
    if (hasPrefixContext) outsideSources.push('上面的前文对话')
    if (hasSubsequentContext) outsideSources.push('下方 <subsequent_context> 中的后续对话')

    const referenceRuleLine =
      hasPrefixContext && hasSubsequentContext
        ? '- 只读参照的唯一用途：① 消歧 <target_segment> 中的指代与背景；② 判断 <target_segment> 中哪些细节仍被后文依赖（应保留）或已被后文消耗/推翻（可精简或标明）。'
        : hasPrefixContext
          ? '- 只读参照的唯一用途：消歧 <target_segment> 中的指代与背景，切勿将前文内容本身写进本摘要。'
          : hasSubsequentContext
            ? '- 只读参照的唯一用途：消歧 <target_segment> 中的指代，并判断 <target_segment> 中哪些细节仍被后文依赖（应保留）或已被后文消耗/推翻（可精简或标明）。'
            : null

    const itemRoleLines: string[] = []
    if (replaceCount > 0) {
      itemRoleLines.push('- [REPLACE] 条目在压缩后将移出后续输入，本摘要将成为其唯一记录。')
    }
    if (pinnedCount > 0) {
      itemRoleLines.push('- [RETAIN-VERBATIM / PINNED] 条目将原样保留在折叠块中，摘要只需一笔带过其主题与上下文衔接，不必重复抄写全文。')
    }

    const scopeFirewallBlock = [
      '【范围防火墙（最高优先级）】',
      '- 只总结 <target_segment> 内部实际发生的内容。',
      `- 位于 <target_segment> 之外的一切内容（包括${outsideSources.join('、')}）都会继续保留在上下文中，仅作为只读参照（READ-ONLY），严禁将其中的设定、环境信息、已有事实、任务或后续进展抄写、概括或固化进本摘要。`,
      ...(referenceRuleLine ? [referenceRuleLine] : []),
      '- 按 <target_segment> 的实际信息量如实概括：若选区仅包含简短寒暄、确认或单一微操作，用 1–2 行如实概括即可，严禁为了凑结构而编造章节或从范围外抓取信息充数。',
    ].join('\n')

    const temporalAndObjectivesBlock = [
      '【条目语义、历史时态与未完成目标】',
      ...itemRoleLines,
      '- 历史时态纪律：摘要记录的是该选区覆盖期间的历史事实，涉及任务进度须标注为历史状态（如「截至本段状态：…」），绝不写成活着的「当前待执行指令」；引用用户短原话须忠实原文，切勿编造或把转述伪装成原话。',
      '- 未完成目标延续：若 <target_segment> 内存在截至选区末尾仍未完成且未被推翻的用户目标（且未被后续对话完成或取代），须单列一行「未完成目标：」（英文语境用 Open objectives:）清晰列出；若无此类目标则不要输出此行。',
    ].join('\n')

    const compressionDisciplineBlock = isPureDistillation
      ? [
          '【二次蒸馏纪律（Tier 2 Distillation）】',
          '<target_segment> 中的条目均为已压缩的历史摘要，请进一步蒸馏——只保留对后续工作有长期价值的沉淀，舍弃历史过程：',
          '- 保留（KEEP）：',
          '  1. 最终决策及理由（「选 X 而非 Y，因为 Z」，“因为”不可丢）、终态结果（版本/PR/修复或延后结论）、关键教训（「尝试 X，因 Y 失败」）与硬约束；',
          '  2. 涉及的核心模块路径与函数/类/类型名（足以定位代码即可，不保留细碎行号与完整签名）；',
          '  3. 探索性内容仅留一行结论；若内容已被推翻或废弃，仅留一行标记（如「[已过时/已被替代：原因]」）并舍弃旧细节；',
          '  4. 源摘要中所有仍未完成且未被推翻的用户目标，必须原样延续至「未完成目标：」（或 Open objectives:），绝不可在蒸馏中丢失；源摘要中残留的旧「当前任务」须改写为历史状态。',
          '- 丢弃（DROP）：精确行号、diff 与冗长代码片段、构建/测试/评审过程细节、中间排查步骤与冗长日志。',
          '- 合并综合：以结果开头而非过程开头；跨源块属于同一主题的内容合并为一组要点并去重。',
        ].join('\n')
      : [
          '【高保真压缩纪律】',
          '- 高保真保留（KEEP VERBATIM，勿随意改写或省略）：',
          '  1. 用户目标、硬约束、优先级、验收标准，以及选区内的目标转向（如「原目标 X → 因 Y 转向 Z」）与关键动作的目的；',
          '  2. 关键决策及其理由（「选 X 而非 Y，因为 Z」，“因为”不可丢），以及核心结论、量化对比数据与机制；',
          '  3. 精确技术事实：带目录前缀的完整文件路径与行号（不简写为裸文件名）、关键函数/类/类型签名及承载结论的关键代码行、原始报错与关键堆栈、精确版本号/配置键/阈值；',
          '  4. 仍开放的问题与未决 TODO。',
          '- 精准丢弃（DROP，提炼信号、舍弃过程容器）：',
          '  - 已提取出报错或结果的冗长构建/测试/命令日志、重复文件读取与状态检查、已收敛的来回讨论与自我纠错过程；',
          '  - 死胡同试错仅留一行教训（「尝试 X，因 Y 失败」）；',
          '  - 丢弃大段工具输出、脚本或长分析时，补一行内容覆盖面说明（说明其覆盖了哪些维度/测试，而不只写路径），便于按相关性决定是否解压回看。',
          '- 篇幅紧张时的保留优先级：用户目标/转向与硬约束 > 决策与理由 > 精确技术事实（路径/签名/报错/数值） > 结论与发现 > 失败教训。',
          ...(hasNestedSummaries
            ? ['- 嵌套摘要处理：选区中包含已压缩的 [summary ...] 块，对它们按蒸馏原则保留最终决策、结论、约束、教训与未完成目标，舍弃旧过程细节，并与选区内的同主题内容合并去重。']
            : []),
        ].join('\n')

    const formatBlock = [
      '【语言与输出格式】',
      '- 语言保真：使用 <target_segment> 对话的主语言撰写标题与摘要，不擅自翻译；混合语言保留各自语段语言；代码、命令、文件路径、标识符与原始报错保持原样；直接输出真实字符，不要照抄工具输出中的 \\uXXXX 转义串。',
      '- 表达风格：用紧凑、易扫读的要点表达（多主题时可用简短小标题分组，内容简短时直接 1–2 行概括），不写冗长流水账，不模仿前文旧摘要的格式。',
      '- 输出协议（严格遵守）：第一行直接以 "TITLE: <不超过20字的简短标题>" 开头（不要加 Markdown 标题符、加粗或代码块围栏），空一行后直接输出摘要正文。',
      ...(effectiveInstruction
        ? [`- 附加要求（在遵守上述范围边界与输出协议的前提下优先满足）：${effectiveInstruction}`]
        : []),
    ].join('\n')

    const promptText = [
      '你的唯一任务：仅将下方 <target_segment> 内的内容压缩为一份准确、凝练的摘要。',
      scopeFirewallBlock,
      temporalAndObjectivesBlock,
      compressionDisciplineBlock,
      formatBlock,
      `<target_segment>\n${bodyForPrompt}\n</target_segment>${subsequentBlock}`,
    ].join('\n\n')

    const messages: DshMessage[] = [
      ...prefixMessages,
      {
        id: `ctx_summarize_${randomUUID().slice(0, 8)}`,
        role: 'user',
        content: [{ type: 'text', text: promptText }],
        source: { kind: 'user' },
      },
    ]

    return {
      messages,
      pinnedCount,
      skippedPinnedCount: pinnedCount,
      targetCount,
      segmentCount: 1,
      defaultTitle: `Summary (${targetCount} items)`,
    }
  }

  /** Rich UI state payload for the ContextOS live chat frontend view (with recursive container trees). */
  listWorkspaceIds(): string[] {
    if (!existsSync(this.rootDir)) return []
    try {
      const ids: string[] = []
      for (const entry of readdirSync(this.rootDir, { withFileTypes: true })) {
        if (!entry.isDirectory()) continue
        const wsId = ContextWorkspaceStore.readWorkspaceId(join(this.rootDir, entry.name))
        if (wsId) ids.push(wsId)
      }
      return ids
    } catch {
      return []
    }
  }

  resolveSessionCapabilities(sessionId: string, hint?: WorkspaceSessionHint): SessionCapabilities {
    const initialized = this.hasWorkspace(sessionId)
    const hostMeta = this.hostInspector?.inspectSync?.(sessionId) ?? this.hostMetaCache.get(sessionId)
    if (hostMeta) {
      this.hostMetaCache.set(sessionId, hostMeta)
      if (hostMeta.isAcp || isAcpPresetName(hostMeta.agentPreset)) {
        this.authoritativeAcpSessions.add(sessionId)
      }
    }
    const authoritativeAcp =
      this.authoritativeAcpSessions.has(sessionId)
      || Boolean(hostMeta?.isAcp || isAcpPresetName(hostMeta?.agentPreset))
    // Client hints may mark ACP for the current read/display call ONLY without poisoning process-wide cache
    const hintAcp = Boolean(
      hint?.isAcp
      || hint?.mode === 'external'
      || isAcpPresetName(hint?.agentPreset),
    )
    if (authoritativeAcp || hintAcp) {
      return {
        editable: false,
        branchable: false,
        driver: 'acp',
        initialized,
        reason: 'ACP 外部代理会话由外部进程维护上下文，不支持原地改写与分叉，已自动切至原生只读视图。',
      }
    }
    if (initialized) {
      return {
        editable: true,
        branchable: true,
        driver: 'native',
        initialized: true,
      }
    }
    if (hint?.blank) {
      return {
        editable: true,
        branchable: true,
        driver: 'native',
        initialized: false,
      }
    }
    return {
      editable: false,
      branchable: false,
      driver: 'legacy',
      initialized: false,
      reason: '该历史会话尚未生成 ContextOS 上下文树（发出下一条消息后将自动接管）。',
    }
  }

  async resolveSessionCapabilitiesAsync(
    sessionId: string,
    hint?: WorkspaceSessionHint,
  ): Promise<SessionCapabilities> {
    await this.inspectHostSession(sessionId)
    return this.resolveSessionCapabilities(sessionId, hint)
  }

  private buildRawProjection(
    sessionId: string,
    store: ContextWorkspaceStore,
    graph: ContextWorkspaceGraph,
    compiledView?: CompiledActiveView,
  ): RawBranchProjection {
    const cursorId =
      graph.activeCursor.kind === 'placement'
        ? `placement:${graph.activeCursor.placementId}`
        : graph.activeCursor.kind === 'slice'
          ? `slice:${graph.activeCursor.sliceId}`
          : null

    const ownedMessageIds = new Set<string>()
    const clonedInputMessageIds = new Set<string>()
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

    const visitNode = (nodeId: string, visited = new Set<string>()): void => {
      if (visited.has(nodeId)) return
      visited.add(nodeId)
      const node = graph.nodes[nodeId]
      if (!node) return
      if (node.kind === 'container') {
        for (const childId of node.children ?? []) {
          visitNode(childId, visited)
        }
        return
      }
      // Summary nodes do NOT expand folded sources; manual/system/note/file-ref have no host raw output
      if (node.kind === 'summary' || node.kind === 'note' || node.kind === 'file-ref' || node.kind === 'system') {
        return
      }
      const origin = node.origin
      if (!origin) return
      if (origin.sessionId !== undefined && origin.sessionId !== sessionId) return

      if (node.kind === 'user' || node.kind === 'context' || node.kind === 'runtime-context') {
        if (origin.messageId) {
          if (origin.cloned) {
            if (!ownedMessageIds.has(origin.messageId)) {
              clonedInputMessageIds.add(origin.messageId)
            }
          } else {
            ownedMessageIds.add(origin.messageId)
            clonedInputMessageIds.delete(origin.messageId)
          }
        }
        return
      }

      const msgId =
        typeof origin.messageId === 'string' && origin.messageId.length > 0
          ? origin.messageId
          : undefined
      const attemptId =
        typeof origin.attemptId === 'string' && origin.attemptId.length > 0
          ? origin.attemptId
          : undefined
      const hasOriginIdentity = msgId !== undefined || attemptId !== undefined
      const turnStepKey =
        typeof origin.turn === 'number' && typeof origin.step === 'number'
          ? `${origin.turn}:${origin.step}`
          : undefined

      const recordReasoningOwnership = (): void => {
        if (msgId) ownedReasoningMessageIds.add(msgId)
        if (attemptId) ownedReasoningAttemptIds.add(attemptId)
        if (turnStepKey) {
          ownedReasoningTurnSteps.add(turnStepKey)
          ownedTurnSteps.add(turnStepKey)
          if (!hasOriginIdentity) {
            fallbackReasoningTurnSteps.add(turnStepKey)
          }
        }
      }

      const recordAssistantOwnership = (): void => {
        if (msgId) {
          ownedAssistantMessageIds.add(msgId)
          ownedMessageIds.add(msgId)
          clonedInputMessageIds.delete(msgId)
        }
        if (attemptId) ownedAssistantAttemptIds.add(attemptId)
        if (turnStepKey) {
          ownedAssistantTurnSteps.add(turnStepKey)
          ownedTurnSteps.add(turnStepKey)
          if (!hasOriginIdentity) {
            fallbackAssistantTurnSteps.add(turnStepKey)
          }
        }
      }

      if (node.kind === 'reasoning') {
        recordReasoningOwnership()
        return
      }

      if (node.kind === 'assistant') {
        recordAssistantOwnership()
        if (typeof node.reasoning === 'string' && node.reasoning.length > 0) {
          recordReasoningOwnership()
        }
        return
      }

      if (node.kind === 'tool-pair') {
        if (Array.isArray(origin.callIds) && origin.callIds.length > 0) {
          for (const cid of origin.callIds) {
            if (cid) ownedCallIds.add(cid)
          }
        } else {
          const pair = store.getNodeBody(node.id)?.toolPair
          if (pair?.call.callId) ownedCallIds.add(pair.call.callId)
        }
        if (turnStepKey) {
          ownedTurnSteps.add(turnStepKey)
        }
        return
      }

      if (node.kind === 'tool-exchange') {
        const ex = store.getNodeBody(node.id)?.toolExchange
        if (Array.isArray(origin.callIds) && origin.callIds.length > 0) {
          for (const cid of origin.callIds) {
            if (cid) ownedCallIds.add(cid)
          }
        } else {
          for (const call of ex?.calls ?? []) {
            if (call.callId) ownedCallIds.add(call.callId)
          }
        }
        if (turnStepKey) {
          ownedTurnSteps.add(turnStepKey)
        }
        const hasReasoning =
          (typeof ex?.reasoning === 'string' && ex.reasoning.length > 0)
          || (typeof node.reasoning === 'string' && node.reasoning.length > 0)
        if (hasReasoning) {
          recordReasoningOwnership()
        }
        const hasAssistantText = typeof ex?.assistantText === 'string' && ex.assistantText.length > 0
        if (hasAssistantText) {
          recordAssistantOwnership()
        }
      }
    }

    const activeView = compiledView ?? store.getCompiledActiveView(graph.activeCursor)
    for (const entry of activeView.entries) {
      if (entry.kind === 'fold') {
        for (const ps of entry.state.pinnedSources) {
          visitNode(ps.nodeId)
        }
        continue
      }
      visitNode(entry.nodeId)
    }

    let activeRunningTurn: number | null = null
    let runningState: NonNullable<RawBranchProjection['runningState']> = 'idle'
    for (const tracker of this.activeTurnsByRunId.values()) {
      if (tracker.sessionId !== sessionId) continue
      if (tracker.writeCursorId === cursorId) {
        runningState = 'active'
        activeRunningTurn = Math.max(activeRunningTurn ?? tracker.turn, tracker.turn)
      } else if (runningState !== 'active') {
        runningState = 'foreign'
      }
    }

    return {
      revision: graph.revision ?? 0,
      cursorId,
      ownedMessageIds: [...ownedMessageIds],
      clonedInputMessageIds: [...clonedInputMessageIds],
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
      runningState,
    }
  }

  private buildFoldCrossedBranches(
    store: ContextWorkspaceStore,
    graph: ContextWorkspaceGraph,
    crossedBranchPoints: readonly CrossedBranchPoint[],
    activeChainIds?: ReadonlySet<string>,
  ): FoldCrossedBranchView[] {
    if (crossedBranchPoints.length === 0) return []
    const nonOmittedChildrenByParent = new Map<string, Placement[]>()
    for (const p of Object.values(graph.placements)) {
      if (p.parentId === null || p.omitted) continue
      const list = nonOmittedChildrenByParent.get(p.parentId) ?? []
      list.push(p)
      nonOmittedChildrenByParent.set(p.parentId, list)
    }

    const result: FoldCrossedBranchView[] = []
    for (const cp of crossedBranchPoints) {
      const forkPlacement = graph.placements[cp.forkPlacementId]
      const forkNodeTitle =
        (forkPlacement ? graph.nodes[forkPlacement.nodeId]?.title : undefined)
        ?? cp.forkPlacementId
      const directChildren = (nonOmittedChildrenByParent.get(cp.forkPlacementId) ?? []).sort(
        (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
      )
      const siblingPlacements =
        directChildren.length > 0
          ? store.listSiblings(directChildren[0]!.id).siblings.filter((s) => !s.omitted)
          : directChildren
      const siblings: SiblingOption[] = siblingPlacements.map((s) => ({
        id: s.id,
        nodeId: s.nodeId,
        ...(s.label !== undefined ? { label: s.label } : {}),
        title: graph.nodes[s.nodeId]?.title ?? s.nodeId,
        tipPlacementId: store.findBranchTip(s.id),
      }))
      const activeSiblingId = activeChainIds
        ? siblings.find((s) => activeChainIds.has(s.id))?.id
        : undefined
      result.push({
        forkPlacementId: cp.forkPlacementId,
        forkNodeTitle,
        ...(activeSiblingId !== undefined ? { activeSiblingId } : {}),
        siblings,
        ...(cp.afterPinnedIndex !== undefined ? { afterPinnedIndex: cp.afterPinnedIndex } : {}),
        ...(cp.ownerChildFoldId !== undefined ? { ownerChildFoldId: cp.ownerChildFoldId } : {}),
      })
    }
    return result
  }

  /**
   * Read-only topological plan for removing a range of placements, reporting whether
   * the deletion crosses any branch point with external branches and which folds are affected.
   */
  planRemoveRange(
    sessionId: string,
    placementIds: readonly string[],
    options?: { respectPinned?: boolean },
  ): RemoveRangePlan {
    assertValidSessionId(sessionId)
    if (!this.hasWorkspace(sessionId)) {
      throw new Error(`Workspace for session "${sessionId}" not initialized`)
    }
    if (!Array.isArray(placementIds) || placementIds.length === 0) {
      throw new Error('Missing placementIds')
    }
    const store = this.getStore(sessionId)
    return store.planRemoveRange(placementIds, options)
  }

  /**
   * Read-only paginated inspection of a branch-tail fold's original covered sources
   * (alive items + deleted gaps) enriched with jumpable crossed-branch sibling options.
   */
  peekFold(
    sessionId: string,
    foldId: string,
    options?: { offset?: number; limit?: number },
  ): EnrichedFoldPeekResult {
    assertValidSessionId(sessionId)
    if (!this.hasWorkspace(sessionId)) {
      throw new Error(`Workspace for session "${sessionId}" not initialized`)
    }
    if (typeof foldId !== 'string' || foldId.trim().length === 0) {
      throw new Error('Missing foldId')
    }
    const store = this.getStore(sessionId)
    const raw = store.peekFold(foldId.trim(), options)

    let crossedBranches: FoldCrossedBranchView[] = []
    if (raw.crossedBranchPoints.length > 0) {
      const graph = store.getGraph()
      const activeChainIds =
        graph.activeCursor.kind === 'placement'
          ? new Set(resolvePlacementChain(graph, graph.activeCursor.placementId).map((p) => p.id))
          : undefined
      crossedBranches = this.buildFoldCrossedBranches(
        store,
        graph,
        raw.crossedBranchPoints,
        activeChainIds,
      )
    }

    return {
      foldId: raw.foldId,
      summaryNodeId: raw.summaryNodeId,
      summaryTitle: raw.title,
      summaryText: raw.summaryText,
      slotId: raw.slotId,
      commitTipPlacementId: raw.commitTipPlacementId,
      stale: raw.stale,
      totalSourceCount: raw.totalSourceCount,
      aliveSourceCount: raw.aliveSourceCount,
      missingSourceCount: raw.missingSourceCount,
      changedSourceCount: raw.changedSourceCount,
      offset: raw.offset,
      limit: raw.limit,
      hasMore: raw.hasMore,
      items: raw.items,
      crossedBranches,
    }
  }

  getWorkspaceViewState(sessionId: string, hint?: WorkspaceSessionHint): {
    sessionId: string
    exists: boolean
    revision: number
    recentCommits: CommitReceipt[]
    capabilities: SessionCapabilities
    workspaceDir: string
    graph?: ContextWorkspaceGraph
    budget?: {
      totalTokens: number
      byCategory: {
        system: number
        user: number
        assistant: number
        tool: number
        summary: number
        other: number
      }
      kvCache: KvPrefixDiff
    }
    chain: Array<WorkspaceNodeView>
    slices: Array<{
      id: string
      title: string
      nodeIds: string[]
      active: boolean
    }>
    allNodes: Array<{
      id: string
      kind: ContextNodeKind
      title: string
      pinned: boolean
    }>
    undoRedo: {
      canUndo: boolean
      canRedo: boolean
    }
    traceCount: number
    rawProjection: RawBranchProjection
  } {
    const dir = this.getWorkspaceDir(sessionId)
    const capabilities = this.resolveSessionCapabilities(sessionId, hint)
    const recentCommits = [...(this.recentCommitsBySession.get(sessionId) ?? [])]
    if (!this.hasWorkspace(sessionId)) {
      return {
        sessionId,
        exists: false,
        revision: 0,
        recentCommits,
        capabilities,
        workspaceDir: dir,
        chain: [],
        slices: [],
        allNodes: [],
        undoRedo: { canUndo: false, canRedo: false },
        traceCount: 0,
        rawProjection: {
          revision: 0,
          cursorId: null,
          ownedMessageIds: [],
          clonedInputMessageIds: [],
          ownedCallIds: [],
          ownedTurnSteps: [],
          ownedReasoningTurnSteps: [],
          ownedAssistantTurnSteps: [],
          ownedReasoningMessageIds: [],
          ownedAssistantMessageIds: [],
          ownedReasoningAttemptIds: [],
          ownedAssistantAttemptIds: [],
          fallbackReasoningTurnSteps: [],
          fallbackAssistantTurnSteps: [],
          activeRunningTurn: null,
          runningState: [...this.activeTurnsByRunId.values()].some(tracker => tracker.sessionId === sessionId) ? 'foreign' : 'idle',
        },
      }
    }

    const store = this.getStore(sessionId)
    return store.runInReadSnapshot(() => {
    const traceStore = this.getTraceStore(sessionId)
    const graph = store.getGraph()
    const compiledView = store.getCompiledActiveView(graph.activeCursor)

    // Pre-build O(P) sibling & branch-tip index once for the entire view snapshot
    const allSiblingsByParent = new Map<string, Placement[]>()
    const nonOmittedChildrenByParent = new Map<string, Placement[]>()
    for (const p of Object.values(graph.placements)) {
      const parentKey = p.parentId ?? '__root__'
      const sibList = allSiblingsByParent.get(parentKey)
      if (sibList) sibList.push(p)
      else allSiblingsByParent.set(parentKey, [p])
      if (p.parentId !== null && !p.omitted) {
        const chList = nonOmittedChildrenByParent.get(p.parentId)
        if (chList) chList.push(p)
        else nonOmittedChildrenByParent.set(p.parentId, [p])
      }
    }
    for (const list of allSiblingsByParent.values()) {
      if (list.length > 1) {
        list.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      }
    }
    const tipMemo = new Map<string, { tipId: string; maxCreatedAt: number }>()
    const resolveBranchTipFast = (pid: string, visiting = new Set<string>()): { tipId: string; maxCreatedAt: number } => {
      const cached = tipMemo.get(pid)
      if (cached) return cached
      const self = graph.placements[pid]
      if (!self) return { tipId: pid, maxCreatedAt: 0 }
      const children = (nonOmittedChildrenByParent.get(pid) ?? []).filter((c) => !visiting.has(c.id))
      if (children.length === 0) {
        const leaf = { tipId: pid, maxCreatedAt: self.createdAt }
        tipMemo.set(pid, leaf)
        return leaf
      }
      visiting.add(pid)
      let best: { tipId: string; maxCreatedAt: number } | undefined
      for (const ch of children) {
        const cand = resolveBranchTipFast(ch.id, visiting)
        if (
          !best
          || cand.maxCreatedAt > best.maxCreatedAt
          || (cand.maxCreatedAt === best.maxCreatedAt && cand.tipId.localeCompare(best.tipId) > 0)
        ) {
          best = cand
        }
      }
      visiting.delete(pid)
      const res = best ?? { tipId: pid, maxCreatedAt: self.createdAt }
      tipMemo.set(pid, res)
      return res
    }
    const resolveSiblingsFast = (placementId: string): WorkspaceNodeView['siblings'] => {
      const target = graph.placements[placementId]
      if (!target) return undefined
      const sibs = allSiblingsByParent.get(target.parentId ?? '__root__') ?? []
      const activeIndex = sibs.findIndex((p) => p.id === placementId)
      return {
        parentId: target.parentId,
        activeIndex,
        total: sibs.length,
        items: sibs.map((s) => ({
          id: s.id,
          nodeId: s.nodeId,
          ...(s.label !== undefined ? { label: s.label } : {}),
          title: graph.nodes[s.nodeId]?.title ?? s.nodeId,
          tipPlacementId: resolveBranchTipFast(s.id).tipId,
        })),
      }
    }
    const lastModel = this.getLastModelSelection(sessionId)
    const { mat, implicitRuntime } = this.buildEffectiveMaterialization(
      store,
      lastModel ? { fallbackModel: lastModel } : undefined,
    )
    const kvCache = diffKvPrefix(traceStore.latestPrefixHashes(), mat)

    const byCategory = {
      system: 0,
      user: 0,
      assistant: 0,
      tool: 0,
      summary: 0,
      other: 0,
    }
    for (const item of mat.items) {
      if (item.kind === 'system' || item.kind === 'runtime-context' || item.kind === 'context') {
        byCategory.system += item.estimatedTokens
      } else if (item.kind === 'user') {
        byCategory.user += item.estimatedTokens
      } else if (item.kind === 'assistant' || item.kind === 'reasoning') {
        byCategory.assistant += item.estimatedTokens
      } else if (item.kind === 'tool-exchange' || item.kind === 'tool-pair') {
        byCategory.tool += item.estimatedTokens
      } else if (item.kind === 'summary') {
        byCategory.summary += item.estimatedTokens
      } else {
        byCategory.other += item.estimatedTokens
      }
    }

    const activeByNode = new Map<
      string,
      { tokens: number; signatureStripped?: boolean; effectiveText?: string }
    >()
    const activeByPlacementNode = new Map<
      string,
      { tokens: number; signatureStripped?: boolean; effectiveText?: string }
    >()
    const activeByFoldId = new Map<string, MaterializedItem>()
    for (const item of mat.items) {
      if (item.foldId) {
        activeByFoldId.set(item.foldId, item)
      }
      const effectiveText =
        item.foldId !== undefined
        || item.kind === 'tool-exchange'
        || item.kind === 'tool-pair'
        || item.kind === 'reasoning'
        || item.kind === 'assistant'
          ? undefined
          : item.messages[0]?.content
      const prev = activeByNode.get(item.nodeId)
      activeByNode.set(item.nodeId, {
        tokens: (prev?.tokens ?? 0) + item.estimatedTokens,
        ...(item.signatureStripped || prev?.signatureStripped ? { signatureStripped: true } : {}),
        ...(effectiveText !== undefined ? { effectiveText } : prev?.effectiveText !== undefined ? { effectiveText: prev.effectiveText } : {}),
      })
      if (item.placementId) {
        const key = `${item.placementId}::${item.nodeId}`
        const prevP = activeByPlacementNode.get(key)
        activeByPlacementNode.set(key, {
          tokens: (prevP?.tokens ?? 0) + item.estimatedTokens,
          ...(item.signatureStripped || prevP?.signatureStripped ? { signatureStripped: true } : {}),
          ...(effectiveText !== undefined ? { effectiveText } : prevP?.effectiveText !== undefined ? { effectiveText: prevP.effectiveText } : {}),
        })
      }
    }

    const formatBody = (nodeId: string, loaded: LoadedNodeContent | undefined) => {
      const node = graph.nodes[nodeId]
      if (node?.kind === 'tool-pair' && loaded?.toolPair) {
        const pair = loaded.toolPair
        return {
          toolPair: {
            call: {
              callId: pair.call.callId,
              name: pair.call.name,
              arguments: pair.call.arguments,
            },
            result: {
              callId: pair.result.callId,
              name: pair.result.name || pair.call.name || 'tool',
              content: pair.result.content,
              ...(pair.result.isError ? { isError: true } : {}),
              ...(pair.result.pruned ? { pruned: true } : {}),
              estimatedTokens: estimateTokens(pair.result.content),
            },
          },
        }
      }
      if (node?.kind === 'tool-exchange' && loaded?.toolExchange) {
        const ex = loaded.toolExchange
        const callNameById = new Map(ex.calls.map((c) => [c.callId, c.name]))
        return {
          toolExchange: {
            ...(ex.assistantText ? { assistantText: ex.assistantText } : {}),
            ...(ex.reasoning ? { reasoning: ex.reasoning } : {}),
            calls: ex.calls,
            results: ex.results.map((r) => ({
              callId: r.callId,
              name: r.name || callNameById.get(r.callId) || 'tool',
              content: r.content,
              ...(r.isError ? { isError: true } : {}),
              ...(r.pruned ? { pruned: true } : {}),
              estimatedTokens: estimateTokens(r.content),
            })),
          },
        }
      }
      return {
        text: loaded?.text ?? node?.inlineText ?? '',
        ...(node?.reasoning ? { reasoning: node.reasoning } : {}),
      }
    }

    const buildNodeView = (
      nodeId: string,
      opts: {
        placementId?: string
        sliceIndex?: number
        slotId?: string
        omitted?: boolean
        implicit?: boolean
        effectiveTextOverride?: string
        foldedPlacementIds?: string[]
      } = {},
      visited = new Set<string>(),
    ): WorkspaceNodeView => {
      const node = graph.nodes[nodeId]!
      const nextVisited = new Set(visited)
      nextVisited.add(nodeId)
      const loaded = store.getNodeBody(nodeId)
      const activeInfo =
        (opts.placementId ? activeByPlacementNode.get(`${opts.placementId}::${nodeId}`) : undefined)
        ?? activeByNode.get(nodeId)

      let children: WorkspaceNodeView[] | undefined
      let estimatedTokens = activeInfo?.tokens ?? 0

      if (node.kind === 'container') {
        children = []
        let sumTokens = 0
        const childIds = node.children ?? []
        for (let idx = 0; idx < childIds.length; idx += 1) {
          const cid = childIds[idx]!
          if (!graph.nodes[cid] || nextVisited.has(cid)) continue
          const childSlotId = node.childSlotIds?.[idx]
          const childView = buildNodeView(
            cid,
            {
              ...(opts.placementId !== undefined ? { placementId: opts.placementId } : {}),
              ...(childSlotId !== undefined ? { slotId: childSlotId } : {}),
              ...(opts.omitted ? { omitted: true } : {}),
            },
            nextVisited,
          )
          // Strip top-level placementId from nested container children so only top-level occurrence carries placementId
          const { placementId: _childPid, siblings: _childSibs, ...nestedChild } = childView
          children.push(nestedChild)
          sumTokens += childView.estimatedTokens
        }
        estimatedTokens = sumTokens
      } else if (estimatedTokens === 0) {
        if (node.kind === 'tool-pair' && loaded?.toolPair) {
          const pair = loaded.toolPair
          estimatedTokens = estimateTokens(`${pair.call.name}:${pair.call.arguments}\n${pair.result.content}`)
        } else {
          const rawText = opts.effectiveTextOverride ?? loaded?.text ?? node.inlineText ?? ''
          if (rawText) estimatedTokens = estimateTokens(rawText)
        }
      }

      const bodyFilePath = node.bodyFile ? join(store.dir, node.bodyFile) : undefined

      let siblings: WorkspaceNodeView['siblings']
      if (opts.placementId) {
        siblings = resolveSiblingsFast(opts.placementId)
      }

      const effectiveText =
        opts.effectiveTextOverride
        ?? activeInfo?.effectiveText
        ?? (node.kind !== 'container' && node.kind !== 'tool-exchange' && node.kind !== 'tool-pair'
          ? (loaded?.text ?? node.inlineText ?? '')
          : undefined)

      return {
        ...(opts.placementId !== undefined ? { placementId: opts.placementId } : {}),
        ...(opts.sliceIndex !== undefined ? { sliceIndex: opts.sliceIndex } : {}),
        ...(opts.slotId !== undefined ? { slotId: opts.slotId } : {}),
        ...(opts.implicit ? { implicit: true } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
        pinned: Boolean(node.pinned),
        omitted: Boolean(opts.omitted),
        ...(node.managed !== undefined ? { managed: node.managed } : {}),
        ...(node.bodyFile !== undefined ? { bodyFile: node.bodyFile } : {}),
        ...(bodyFilePath !== undefined ? { bodyFilePath } : {}),
        ...(node.fileRef !== undefined ? { fileRef: node.fileRef } : {}),
        ...(node.sources !== undefined ? { sources: node.sources } : {}),
        ...(opts.foldedPlacementIds !== undefined ? { foldedPlacementIds: opts.foldedPlacementIds } : {}),
        ...(node.model !== undefined ? { model: node.model } : {}),
        ...(node.origin !== undefined ? { origin: node.origin } : {}),
        ...(node.contentBlocks !== undefined ? { contentBlocks: node.contentBlocks } : {}),
        ...(node.messageSource !== undefined ? { messageSource: node.messageSource } : {}),
        ...(node.messageRole !== undefined ? { messageRole: node.messageRole } : {}),
        ...(node.trigger ? { trigger: true } : {}),
        ...(node.autoGroup !== undefined ? { autoGroup: node.autoGroup } : {}),
        ...(() => {
          const validToolMeta =
            node.kind === 'tool-exchange'
              ? filterValidToolMeta(node, loaded?.toolExchange)
              : node.kind === 'tool-pair'
                ? filterValidToolMeta(node, loaded?.toolPair)
                : node.toolMeta
          return validToolMeta !== undefined ? { toolMeta: validToolMeta } : {}
        })(),
        ...(effectiveText !== undefined ? { effectiveText } : {}),
        updatedAt: node.updatedAt,
        estimatedTokens,
        ...(activeInfo?.signatureStripped ? { signatureStripped: true } : {}),
        ...(siblings !== undefined ? { siblings } : {}),
        ...(children !== undefined ? { children } : {}),
        body: formatBody(node.id, loaded),
      }
    }

    const chain: WorkspaceNodeView[] = []
    const activeChainIds =
      graph.activeCursor.kind === 'placement'
        ? new Set(resolvePlacementChain(graph, graph.activeCursor.placementId).map((p) => p.id))
        : undefined

    for (const entry of compiledView.entries) {
      if (entry.kind === 'placement') {
        const p = graph.placements[entry.placementId]
        if (!graph.nodes[entry.nodeId]) continue
        chain.push(
          buildNodeView(entry.nodeId, {
            placementId: entry.placementId,
            ...(entry.slotId !== undefined
              ? { slotId: entry.slotId }
              : p?.slotId !== undefined
                ? { slotId: p.slotId }
                : {}),
            omitted: Boolean(p?.omitted),
            ...(p?.foldedPlacementIds !== undefined ? { foldedPlacementIds: p.foldedPlacementIds } : {}),
          }),
        )
        continue
      }

      if (entry.kind === 'slice-item') {
        if (!graph.nodes[entry.nodeId]) continue
        chain.push(
          buildNodeView(entry.nodeId, {
            sliceIndex: entry.index,
            ...(entry.slotId !== undefined ? { slotId: entry.slotId } : {}),
          }),
        )
        continue
      }

      // entry.kind === 'fold': new branch-tail FoldRecord view (supports recursive pinned child folds)
      const buildFoldWorkspaceNode = (
        foldState: CompiledFoldState,
        foldRec?: FoldRecord,
        isTopLevel = false,
      ): WorkspaceNodeView | null => {
        const summaryNode = graph.nodes[foldState.summaryNodeId]
        if (!summaryNode) return null
        const summaryBody = store.getNodeBody(summaryNode.id)
        const summaryText = summaryBody?.text ?? summaryNode.inlineText ?? ''
        const matItem = activeByFoldId.get(foldState.foldId)
        const estimatedTokens = matItem?.estimatedTokens ?? estimateTokens(summaryText)
        const bodyFilePath = summaryNode.bodyFile ? join(store.dir, summaryNode.bodyFile) : undefined

        const pinnedChildren: WorkspaceNodeView[] = []
        for (const item of orderedFoldPins(foldState)) {
          if (item.kind === 'fold') {
            const nestedNode = buildFoldWorkspaceNode(item.state, graph.folds?.[item.state.foldId], false)
            if (nestedNode) pinnedChildren.push(nestedNode)
          } else {
            const ps = item.source
            if (!graph.nodes[ps.nodeId]) continue
            pinnedChildren.push(buildNodeView(ps.nodeId, {
              placementId: ps.placementId,
              ...(ps.slotId !== undefined ? { slotId: ps.slotId } : {}),
              omitted: false,
            }))
          }
        }

        const crossedBranches = this.buildFoldCrossedBranches(
          store,
          graph,
          foldState.crossedBranchPoints,
          activeChainIds,
        )

        // P5-7 / P0-2: Inherit entry fork siblings (including virtual root parentId === null)
        // from the first surviving covered placement so folding never swallows its entry branch row.
        let entrySiblings: WorkspaceNodeView['siblings']
        const firstCoveredPid = foldState.coveredPlacementIds?.[0]
        if (isTopLevel && firstCoveredPid && graph.placements[firstCoveredPid]) {
          const sib = resolveSiblingsFast(firstCoveredPid)
          if (sib && sib.total > 1) {
            entrySiblings = sib
          }
        }

        const foldView: FoldBlockView = {
          foldId: foldState.foldId,
          summaryNodeId: foldState.summaryNodeId,
          slotId: foldState.slotId,
          commitTipPlacementId: foldState.commitTipPlacementId,
          totalSourceCount: foldState.totalSourceCount,
          aliveSourceCount: foldState.aliveSourceCount,
          missingSourceCount: foldState.missingSourceCount,
          changedSourceCount: foldState.changedSourceCount,
          stale: foldState.stale,
          crossedBranchCount: crossedBranches.length,
          crossedBranches,
          pinnedChildren,
          ...(foldState.coveredPlacementIds !== undefined
            ? { coveredPlacementIds: [...foldState.coveredPlacementIds] }
            : {}),
          ...(foldRec?.childFoldIds && foldRec.childFoldIds.length > 0
            ? { childFoldIds: [...foldRec.childFoldIds] }
            : {}),
        }

        return {
          slotId: foldState.slotId,
          foldId: foldState.foldId,
          fold: foldView,
          nodeId: summaryNode.id,
          kind: 'summary',
          title: summaryNode.title,
          pinned: Boolean(summaryNode.pinned),
          omitted: false,
          ...(summaryNode.managed !== undefined ? { managed: summaryNode.managed } : {}),
          ...(summaryNode.bodyFile !== undefined ? { bodyFile: summaryNode.bodyFile } : {}),
          ...(bodyFilePath !== undefined ? { bodyFilePath } : {}),
          ...(summaryNode.sources !== undefined ? { sources: summaryNode.sources } : {}),
          ...(entrySiblings !== undefined ? { siblings: entrySiblings } : {}),
          effectiveText: summaryText,
          updatedAt: summaryNode.updatedAt,
          estimatedTokens,
          body: formatBody(summaryNode.id, summaryBody),
        }
      }

      const foldNodeView = buildFoldWorkspaceNode(entry.state, entry.fold, true)
      if (foldNodeView) {
        chain.push(foldNodeView)
      }
    }

    // Splice implicit n_runtime_context into chain aligned with buildEffectiveMaterialization()
    if (implicitRuntime && graph.nodes[RUNTIME_NODE_ID]) {
      const runtimeView = buildNodeView(RUNTIME_NODE_ID, {
        implicit: true,
        effectiveTextOverride: implicitRuntime.effectiveText,
      })
      let insertChainIdx = 0
      if (implicitRuntime.leadingSystemPlacementId !== undefined) {
        const ownerIdx = chain.findIndex((c) => c.placementId === implicitRuntime.leadingSystemPlacementId)
        if (ownerIdx >= 0) insertChainIdx = ownerIdx + 1
      } else if (implicitRuntime.leadingSystemNodeId !== undefined) {
        const ownerIdx = chain.findIndex(
          (c) => !c.omitted && graphNodeContains(graph, c.nodeId, implicitRuntime.leadingSystemNodeId!),
        )
        if (ownerIdx >= 0) insertChainIdx = ownerIdx + 1
      }
      chain.splice(insertChainIdx, 0, runtimeView)
    }

    const slices = Object.values(graph.slices).map((s) => ({
      id: s.id,
      title: s.title,
      nodeIds: s.nodeIds,
      active: graph.activeCursor.kind === 'slice' && graph.activeCursor.sliceId === s.id,
    }))

    const allNodes = Object.values(graph.nodes)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        pinned: Boolean(n.pinned),
      }))

    const rawProjection = this.buildRawProjection(sessionId, store, graph, compiledView)

    return {
      sessionId,
      exists: true,
      revision: graph.revision ?? 0,
      recentCommits,
      capabilities,
      workspaceDir: store.dir,
      graph,
      budget: {
        totalTokens: mat.totalEstimatedTokens,
        byCategory,
        kvCache,
      },
      chain,
      slices,
      allNodes,
      undoRedo: {
        canUndo: store.canUndo(),
        canRedo: store.canRedo(),
      },
      traceCount: traceStore.count(),
      rawProjection,
    }
    })
  }

  /**
   * Build the workspace-wide global context tree across all main & subagent sessions,
   * distinguishing solid Context Lineage edges (shared context / fork) from dashed
   * Invocation / Spawn edges (fresh/rootless subagents and read-only ACP subagents).
   */
  buildWorkspaceGlobalTree(input: {
    activeSessionId?: string
    sessions?: WorkspaceSessionHint[]
  } = {}): WorkspaceGlobalTreePayload {
    const hintMap = new Map<string, WorkspaceSessionHint>()
    for (const s of input.sessions ?? []) {
      if (s.sessionId) hintMap.set(s.sessionId, s)
    }

    // If caller didn't pass workspace session list, fall back to disk workspaces
    if (hintMap.size === 0) {
      for (const id of this.listWorkspaceIds()) {
        hintMap.set(id, { sessionId: id })
      }
      if (input.activeSessionId && !hintMap.has(input.activeSessionId)) {
        hintMap.set(input.activeSessionId, { sessionId: input.activeSessionId })
      }
    } else if (input.activeSessionId && !hintMap.has(input.activeSessionId)) {
      hintMap.set(input.activeSessionId, { sessionId: input.activeSessionId })
    }

    // Pre-build per-session placement trees & tool-call lookup tables for matching subagent spawn edges
    const placementCache = new Map<
      string,
      {
        revision: number
        placements: GlobalTreePlacementNode[]
        rootPlacementIds: string[]
        activeCursorPlacementId: string | null
        totalTokens: number
        branchCount: number
        nodeCount: number
        toolPlacements: Array<{
          placementId: string
          callIds: string[]
          toolNames: string[]
          haystack: string
        }>
      }
    >()

    for (const [sid] of hintMap) {
      if (!this.hasWorkspace(sid)) continue
      let ephemeralStore: ContextWorkspaceStore | undefined
      try {
        const cachedStore = this.stores.get(sid)
        const store = cachedStore ?? (() => {
          assertValidSessionId(sid)
          ephemeralStore = ContextWorkspaceStore.open(this.getWorkspaceDir(sid))
          return ephemeralStore
        })()
        const graph = store.getGraph()
        const { mat } = this.buildEffectiveMaterialization(store)
        const activeChain =
          graph.activeCursor.kind === 'placement' && graph.activeCursor.placementId
            ? resolvePlacementChain(graph, graph.activeCursor.placementId)
            : []
        const activePlacementIds = new Set(activeChain.map((p) => p.id))
        const activeCursorPlacementId =
          graph.activeCursor.kind === 'placement' ? graph.activeCursor.placementId : null

        const tokenByNode = new Map<string, number>()
        for (const item of mat.items) {
          tokenByNode.set(item.nodeId, (tokenByNode.get(item.nodeId) ?? 0) + item.estimatedTokens)
        }

        const childrenByParent = new Map<string | null, string[]>()
        for (const p of Object.values(graph.placements)) {
          const list = childrenByParent.get(p.parentId) ?? []
          list.push(p.id)
          childrenByParent.set(p.parentId, list)
        }
        for (const list of childrenByParent.values()) {
          list.sort((a, b) => (graph.placements[a]?.createdAt ?? 0) - (graph.placements[b]?.createdAt ?? 0))
        }

        const placements: GlobalTreePlacementNode[] = []
        const toolPlacements: Array<{
          placementId: string
          callIds: string[]
          toolNames: string[]
          haystack: string
        }> = []

        let leafCount = 0
        for (const p of Object.values(graph.placements)) {
          const node = graph.nodes[p.nodeId]
          if (!node) continue
          const childIds = childrenByParent.get(p.id) ?? []
          if (childIds.length === 0) leafCount += 1

          let toolNames: string[] | undefined
          if (node.kind === 'tool-exchange') {
            const loaded = store.getNodeBody(node.id)
            const ex = loaded?.toolExchange
            if (ex) {
              const callIds = ex.calls.map((c) => c.callId)
              toolNames = ex.calls.map((c) => c.name)
              const haystack = [
                ...ex.calls.map((c) => `${c.callId} ${c.name} ${c.arguments}`),
                ...ex.results.map((r) => `${r.callId} ${r.name} ${r.content.slice(0, 600)}`),
              ].join('\n')
              toolPlacements.push({ placementId: p.id, callIds, toolNames, haystack })
            }
          } else if (node.kind === 'tool-pair') {
            const loaded = store.getNodeBody(node.id)
            const pair = loaded?.toolPair
            if (pair) {
              const callIds = [pair.call.callId]
              toolNames = [pair.call.name]
              const haystack = [
                `${pair.call.callId} ${pair.call.name} ${pair.call.arguments}`,
                `${pair.result.callId} ${pair.result.name} ${pair.result.content.slice(0, 600)}`,
              ].join('\n')
              toolPlacements.push({ placementId: p.id, callIds, toolNames, haystack })
            }
          }

          let est = tokenByNode.get(node.id) ?? 0
          if (est === 0) {
            const loaded = store.getNodeBody(node.id)
            if (node.kind === 'tool-pair' && loaded?.toolPair) {
              const pair = loaded.toolPair
              est = estimateTokens(`${pair.call.name}:${pair.call.arguments}\n${pair.result.content}`)
            } else {
              est = estimateTokens(loaded?.text ?? node.inlineText ?? '')
            }
          }

          placements.push({
            placementId: p.id,
            parentId: p.parentId,
            childIds,
            nodeId: node.id,
            kind: node.kind,
            title: node.title,
            ...(p.label ? { label: p.label } : {}),
            pinned: Boolean(node.pinned),
            omitted: Boolean(p.omitted),
            estimatedTokens: est,
            isOnActivePath: activePlacementIds.has(p.id),
            isCursor: activeCursorPlacementId === p.id,
            tipPlacementId: store.findBranchTip(p.id),
            createdAt: p.createdAt,
            ...(toolNames ? { toolNames } : {}),
            ...(node.kind === 'container' ? { childNodeCount: node.children?.length ?? 0 } : {}),
          })
        }

        placements.sort((a, b) => a.createdAt - b.createdAt)
        const rootPlacementIds = childrenByParent.get(null) ?? []

        placementCache.set(sid, {
          revision: graph.revision ?? 0,
          placements,
          rootPlacementIds,
          activeCursorPlacementId,
          totalTokens: mat.totalEstimatedTokens,
          branchCount: Math.max(1, leafCount),
          nodeCount: placements.length,
          toolPlacements,
        })
      } catch {
        // Skip corrupt/unreadable workspace without breaking global tree
      } finally {
        if (ephemeralStore) {
          try {
            ephemeralStore.close()
          } catch {
            // Ignore close failure on ephemeral store
          }
        }
      }
    }

    const sessions: GlobalTreeSessionNode[] = []
    for (const [sid, hint] of hintMap) {
      const capabilities = this.resolveSessionCapabilities(sid, hint)
      const cached = placementCache.get(sid)

      let connection: GlobalTreeConnection = { kind: 'root' }
      const hostMeta = this.hostMetaCache.get(sid)
      const effectiveParentId = hostMeta?.parentSessionId ?? hint.parentSessionId
      if (effectiveParentId && hintMap.has(effectiveParentId)) {
        const isForkLineage =
          hostMeta?.isSeeded !== undefined
            ? hostMeta.isSeeded
            : hint.spawnKind === 'fork' || hint.mode === 'fork'
        const parentTree = placementCache.get(effectiveParentId)
        let matchedPlacementId: string | undefined
        let matchedToolName: string | undefined

        if (parentTree && hint.spawnCallId) {
          // Match strictly by structured callId; never guess mount points from tool text substrings
          const hit = parentTree.toolPlacements.find((tp) => tp.callIds.includes(hint.spawnCallId!))
          if (hit) {
            matchedPlacementId = hit.placementId
            matchedToolName = hit.toolNames[0]
          }
        }

        if (isForkLineage) {
          connection = {
            kind: 'lineage',
            parentSessionId: effectiveParentId,
            ...(matchedPlacementId ? { parentPlacementId: matchedPlacementId } : {}),
            label: '上下文继承 (Fork)',
          }
        } else {
          connection = {
            kind: 'spawn',
            parentSessionId: effectiveParentId,
            ...(matchedPlacementId ? { parentPlacementId: matchedPlacementId } : {}),
            ...(hint.spawnCallId ? { callId: hint.spawnCallId } : {}),
            ...(matchedToolName ? { toolName: matchedToolName } : {}),
            label:
              capabilities.driver === 'acp'
                ? 'ACP 子代理调用（无源 · 只读）'
                : '子代理调用（无源上下文）',
          }
        }
      }

      sessions.push({
        sessionId: sid,
        title: hint.title?.trim() || (sid === input.activeSessionId ? '当前会话' : sid.slice(0, 18)),
        ...(hint.cwd ? { cwd: hint.cwd } : {}),
        origin: hint.origin ?? 'main',
        ...(hint.parentSessionId ? { parentSessionId: hint.parentSessionId } : {}),
        ...(hint.agentPreset ? { agentPreset: hint.agentPreset } : {}),
        running: Boolean(hint.running),
        blank: Boolean(hint.blank),
        updatedAt: hint.updatedAt ?? 0,
        isActive: sid === input.activeSessionId,
        capabilities,
        connection,
        ...(cached
          ? {
              tree: {
                revision: cached.revision,
                placements: cached.placements,
                rootPlacementIds: cached.rootPlacementIds,
                activeCursorPlacementId: cached.activeCursorPlacementId,
                totalTokens: cached.totalTokens,
                branchCount: cached.branchCount,
                nodeCount: cached.nodeCount,
              },
            }
          : {}),
      })
    }

    // Sort: active session first, then roots by updatedAt desc, then children
    sessions.sort((a, b) => {
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1
      if ((a.connection.kind === 'root') !== (b.connection.kind === 'root')) {
        return a.connection.kind === 'root' ? -1 : 1
      }
      return b.updatedAt - a.updatedAt
    })

    return {
      ok: true,
      activeSessionId: input.activeSessionId ?? null,
      sessions,
    }
  }
}

export class ContextForbiddenError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContextForbiddenError'
  }
}

export class ContextSummarizeError extends Error {
  readonly code: string
  readonly status: number

  constructor(message: string, code: string, status = 400) {
    super(message)
    this.name = 'ContextSummarizeError'
    this.code = code
    this.status = status
  }
}

export interface SessionCapabilities {
  editable: boolean
  branchable: boolean
  driver: 'native' | 'acp' | 'legacy'
  initialized: boolean
  reason?: string
}

export interface WorkspaceSessionHint {
  sessionId: string
  title?: string
  cwd?: string
  origin?: 'main' | 'subagent'
  parentSessionId?: string
  agentPreset?: string
  mode?: string
  spawnKind?: 'spawn' | 'fork'
  spawnCallId?: string
  isAcp?: boolean
  running?: boolean
  blank?: boolean
  updatedAt?: number
}

export interface GlobalTreePlacementNode {
  placementId: string
  parentId: string | null
  childIds: string[]
  nodeId: string
  kind: ContextNodeKind
  title: string
  label?: string
  pinned: boolean
  omitted: boolean
  estimatedTokens: number
  isOnActivePath: boolean
  isCursor: boolean
  tipPlacementId: string
  createdAt: number
  toolNames?: string[]
  childNodeCount?: number
}

export type GlobalTreeConnection =
  | { kind: 'root' }
  | { kind: 'lineage'; parentSessionId: string; parentPlacementId?: string; label?: string }
  | {
      kind: 'spawn'
      parentSessionId: string
      parentPlacementId?: string
      callId?: string
      toolName?: string
      label?: string
    }

export interface GlobalTreeSessionNode {
  sessionId: string
  title: string
  cwd?: string
  origin: 'main' | 'subagent'
  parentSessionId?: string
  agentPreset?: string
  running: boolean
  blank: boolean
  updatedAt: number
  isActive: boolean
  capabilities: SessionCapabilities
  connection: GlobalTreeConnection
  tree?: {
    revision?: number
    placements: GlobalTreePlacementNode[]
    rootPlacementIds: string[]
    activeCursorPlacementId: string | null
    totalTokens: number
    branchCount: number
    nodeCount: number
  }
}

export interface WorkspaceGlobalTreePayload {
  ok: true
  activeSessionId: string | null
  sessions: GlobalTreeSessionNode[]
}

export interface RawBranchProjection {
  readonly revision: number
  readonly cursorId: string | null
  /** Active effective chain (skipping omitted, not expanding folded summary sources) owned host messageIds. */
  readonly ownedMessageIds: readonly string[]
  /** Cloned edit-derived input messageIds shown for reference without authorizing old-branch outputs/tools. */
  readonly clonedInputMessageIds: readonly string[]
  /** Active effective chain owned tool callIds. */
  readonly ownedCallIds: readonly string[]
  /** Active effective chain owned assistant/tool "turn:step" keys (union across reasoning/assistant/tool-pair/tool-exchange). */
  readonly ownedTurnSteps: readonly string[]
  /** Active effective chain owned reasoning "turn:step" keys. */
  readonly ownedReasoningTurnSteps?: readonly string[]
  /** Active effective chain owned assistant text "turn:step" keys. */
  readonly ownedAssistantTurnSteps?: readonly string[]
  /** Active effective chain owned reasoning host messageIds (primary identity over turn:step). */
  readonly ownedReasoningMessageIds?: readonly string[]
  /** Active effective chain owned assistant text host messageIds (primary identity over turn:step). */
  readonly ownedAssistantMessageIds?: readonly string[]
  /** Active effective chain owned reasoning attemptIds (primary identity over turn:step). */
  readonly ownedReasoningAttemptIds?: readonly string[]
  /** Active effective chain owned assistant text attemptIds (primary identity over turn:step). */
  readonly ownedAssistantAttemptIds?: readonly string[]
  /** Fallback reasoning "turn:step" keys ONLY for legacy nodes lacking both origin.messageId and origin.attemptId. */
  readonly fallbackReasoningTurnSteps?: readonly string[]
  /** Fallback assistant text "turn:step" keys ONLY for legacy nodes lacking both origin.messageId and origin.attemptId. */
  readonly fallbackAssistantTurnSteps?: readonly string[]
  /** Active running turn belonging to the currently selected active line, or null. */
  readonly activeRunningTurn: number | null
  /** Whether this session is idle, running on this cursor, or running on another cursor. */
  readonly runningState?: 'idle' | 'active' | 'foreign'
}

export interface ProjectedOccurrence {
  placementId?: string
  ownerPlacementId?: string
  sliceId?: string
  sliceIndex?: number
  slotId?: string
  nodeId: string
  kind: ContextNodeKind
  title: string
  depth: number
  childPath?: string[]
  childIndexPath?: number[]
  parentSlotId?: string
  parentContainerId?: string
  parentContainerTitle?: string
  omitted: boolean
  label?: string
  visible: boolean
}

interface ProjectedOccurrenceNode {
  occurrence: ProjectedOccurrence
  children: ProjectedOccurrenceNode[]
}

export interface ContextSearchOccurrenceWithSlot extends Partial<ContextSearchOccurrence> {
  placementId?: string
  ownerPlacementId?: string
  sliceId?: string
  sliceIndex?: number
  slotId?: string
  childPath?: string[]
  childIndexPath?: number[]
  parentSlotId?: string
  parentContainerId?: string
  parentContainerTitle?: string
  depth?: number
  omitted: boolean
  visible?: boolean
  label?: string
}

export interface ContextSearchHitWithSlots extends Omit<ContextSearchHit, 'occurrences'> {
  occurrences: ContextSearchOccurrenceWithSlot[]
}

export interface SiblingOption {
  id: string
  nodeId: string
  label?: string
  title: string
  tipPlacementId: string
}

export interface FoldCrossedBranchView {
  forkPlacementId: string
  forkNodeTitle: string
  activeSiblingId?: string
  siblings: SiblingOption[]
  afterPinnedIndex?: number
  ownerChildFoldId?: string
}

export interface FoldBlockView {
  foldId: string
  summaryNodeId: string
  slotId: string
  commitTipPlacementId: string
  totalSourceCount: number
  aliveSourceCount: number
  missingSourceCount: number
  changedSourceCount: number
  stale: boolean
  crossedBranchCount: number
  crossedBranches: FoldCrossedBranchView[]
  pinnedChildren: WorkspaceNodeView[]
  coveredPlacementIds?: string[]
  childFoldIds?: string[]
}

export interface EnrichedFoldPeekResult {
  foldId: string
  summaryNodeId: string
  summaryTitle: string
  summaryText: string
  slotId: string
  commitTipPlacementId: string
  stale: boolean
  totalSourceCount: number
  aliveSourceCount: number
  missingSourceCount: number
  changedSourceCount: number
  offset: number
  limit: number
  hasMore: boolean
  items: FoldPeekItem[]
  crossedBranches: FoldCrossedBranchView[]
}

export interface SummarizeTargetInput {
  placementIds?: readonly string[]
  foldIds?: readonly string[]
  targetIds?: readonly string[]
  instruction?: string
}

export type ChainNodeView = WorkspaceNodeView

export interface WorkspaceNodeView {
  placementId?: string
  sliceIndex?: number
  slotId?: string
  foldId?: string
  fold?: FoldBlockView
  implicit?: boolean
  nodeId: string
  kind: ContextNodeKind
  title: string
  stepId?: string
  pinned: boolean
  omitted: boolean
  managed?: 'auto' | 'locked'
  bodyFile?: string
  bodyFilePath?: string
  fileRef?: { path: string; mode: 'live' | 'snapshot' }
  sources?: string[]
  foldedPlacementIds?: string[]
  model?: { provider: string; model: string }
  origin?: ContextNodeOrigin
  contentBlocks?: unknown[]
  messageSource?: Record<string, unknown>
  messageRole?: 'user' | 'developer'
  trigger?: boolean
  autoGroup?: AutoGroupMeta
  toolMeta?: Record<string, ToolCallDisplayMeta>
  effectiveText?: string
  updatedAt: number
  estimatedTokens: number
  signatureStripped?: boolean
  siblings?: {
    parentId: string | null
    activeIndex: number
    total: number
    items: SiblingOption[]
  }
  children?: WorkspaceNodeView[]
  body: {
    text?: string
    reasoning?: string
    toolPair?: {
      call: { callId: string; name: string; arguments: string }
      result: {
        callId: string
        name: string
        content: string
        isError?: boolean
        pruned?: boolean
        estimatedTokens: number
      }
    }
    toolExchange?: {
      assistantText?: string
      reasoning?: string
      calls: Array<{ callId: string; name: string; arguments: string }>
      results: Array<{
        callId: string
        name: string
        content: string
        isError?: boolean
        pruned?: boolean
        estimatedTokens: number
      }>
    }
  }
}
