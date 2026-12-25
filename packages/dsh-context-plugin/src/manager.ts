import { injectionSource, injectionSources, readSetting, type Audience, type InjectionKey, type InjectionNotice, type Setting } from './injection-policy.ts'
import { randomUUID } from 'node:crypto'
import { Worker } from 'node:worker_threads'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  canonicalMessageHashPayload,
  compareBranchOrder,
  indexBranchTips,
  effectiveChildren, planCompressionInGraph, retainForCompression,
  type ChildStepRef,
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
  resolveToolCallProjection,
  resolveToolResultProjection,
  type AutoGroupMeta,
  type AutoProjectionState,
  type CanonicalMessage,
  type CompiledActiveView,
  type ContextCursor,
  type ContextNodeKind,
  type ContextNodeOrigin,
  type ContextOp,
  type ContextSearchHit,
  type ContextSearchOccurrence,
  type ContextSearchOptions,
  type ContextWorkspaceGraph,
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
import { listReadingSessions, readView, type WorkspaceOptions, type ReadOptions } from './reading.ts'
import { RunTraceStore } from '@dsh-context-os/run-trace'
import { foldSnapshot, type FoldMapRow, type FoldSnapshot } from './fold-range.ts'
import { normalizeDefaultPinRules, type DefaultPinRule } from './default-pin-rules.ts'
import { collectLlmTextStream, isValidModelSelection, parseSummarizeProtocolOutput, type HostRuntimeBridge } from './http.ts'
import { askTask, isolatedTurn, compressionPrompt, type ContextAnnotation, type ContextAskInput, type ContextAskResult } from './context-ask.ts'
import { renderAskMap } from './ask-map.ts'
import { detectExternalArchiveMarker } from './competing-compressors.ts'
import {
  DEFAULT_INGRESS_PROJECTION_POLICY,
  planStepIngressProjections,
  type IngressProjectionPolicy,
} from './ingress-projection.ts'
import {
  CompressionRuleStore,
  toIngressProjectionPolicy,
  type CompressionRulesPatch,
  type UnifiedCompressionRules,
} from './compression-rules.ts'
import {
  CompressionTelemetryLog,
  type CompressionAuditReport,
} from './regret-telemetry.ts'
import {
  detectSilentMisses,
  evaluateAndFlushL2Batch,
  type L2BatchEvaluation,
} from './l2-projector.ts'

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
  resolveCompaction?(sessionId: string, provider: string, manual: boolean): Promise<'provider' | 'external' | 'unsupported' | 'unavailable'>
  takeStepOwner?: (sessionId: string) => boolean | undefined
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

// Native tool rendering reconstructs a single plain text block from the result itself.
function chatToolMeta(meta: Record<string, ToolCallDisplayMeta>): Record<string, ToolCallDisplayMeta> {
  const result: Record<string, ToolCallDisplayMeta> = {}
  for (const [id, entry] of Object.entries(meta)) {
    const { contentBlocks, ...rest } = entry
    const block = contentBlocks?.[0] as DshContentBlock | undefined
    result[id] = contentBlocks?.length === 1 && block?.type === 'text'
      && Object.keys(block).length === 2 && typeof block.text === 'string' ? rest : entry
  }
  return result
}

function previewToolCall(call: { callId: string; name: string; arguments: string }) {
  if (call.arguments.length <= 2048) return call
  // Never hand the native argument parser a broken JSON prefix. Keep only bounded display hints.
  const hints: Record<string, string> = {}
  try {
    const args = JSON.parse(call.arguments)
    for (const key of ['description', 'title', 'path', 'file_path', 'command', 'query', 'pattern', 'url']) {
      if (typeof args?.[key] === 'string') hints[key] = args[key].slice(0, 180)
    }
  } catch { /* Invalid arguments are available verbatim through the detail endpoint. */ }
  return { ...call, arguments: JSON.stringify(hints) }
}

function indexSiblings(graph: ContextWorkspaceGraph): Map<string | null, Placement[]> {
  const groups = new Map<string | null, Placement[]>()
  for (const placement of Object.values(graph.placements)) {
    const siblings = groups.get(placement.parentId)
    if (siblings) siblings.push(placement)
    else groups.set(placement.parentId, [placement])
  }
  for (const siblings of groups.values()) {
    if (siblings.length > 1) siblings.sort(compareBranchOrder)
  }
  return groups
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
  /** Maps sessionId -> (replaced placementId -> replacement placementId) from non-fork compress/decompress ops. */
  private readonly compressedPlacementRedirects = new Map<string, Map<string, string>>()
  private runtimeBridge: HostRuntimeBridge | undefined
  private compactKeepRecentTurns: number | { get(): number | undefined } = 2
  private autoCompactThresholdTokens: number | { get(): number | undefined } = 0
  private readonly lastPressureAttempt = new Map<string, { revision: number; threshold: number }>()
  compactInstruction: Setting<string> = ''
  compactPrompt: Setting<string> = ''
  injectionSettings: Partial<Record<InjectionKey, Setting<Audience>>> = {}
  private readonly notices = new WeakMap<ContextWorkspaceStore, { turn: number; anchor: string | undefined; items: InjectionNotice[] }>()

  private summaryPrompt(extra?: string, pinnedOnly = false) {
    const defaults = readSetting(this.compactInstruction)
    return compressionPrompt([defaults?.trim(), extra?.trim()].filter(Boolean).join('\n'), pinnedOnly, readSetting(this.compactPrompt))
  }
  private deletePinSetting: boolean | { get(): boolean | undefined } = false

  setDeleteSkipsPinned(value: boolean | { get(): boolean | undefined } = false): void {
    this.deletePinSetting = value
  }

  get deleteSkipsPinned(): boolean {
    return typeof this.deletePinSetting === 'boolean' ? this.deletePinSetting : this.deletePinSetting.get() === true
  }

  private defaultPinRules: readonly DefaultPinRule[] | { get(): readonly DefaultPinRule[] | undefined } = normalizeDefaultPinRules(undefined)
  private ingressProjectionPolicy: Partial<IngressProjectionPolicy> | { get(): Partial<IngressProjectionPolicy> | undefined } | undefined = undefined
  private readonly compressionRuleStore: CompressionRuleStore
  private readonly compressionTelemetry: CompressionTelemetryLog

  setIngressProjectionPolicy(
    policy: Partial<IngressProjectionPolicy> | { get(): Partial<IngressProjectionPolicy> | undefined } | undefined,
  ): void {
    this.ingressProjectionPolicy = policy
  }

  getIngressProjectionPolicy(): IngressProjectionPolicy {
    const rulePolicy = toIngressProjectionPolicy(this.compressionRuleStore.get())
    const raw =
      typeof this.ingressProjectionPolicy === 'object'
      && this.ingressProjectionPolicy !== null
      && 'get' in this.ingressProjectionPolicy
      && typeof this.ingressProjectionPolicy.get === 'function'
        ? this.ingressProjectionPolicy.get()
        : (this.ingressProjectionPolicy as Partial<IngressProjectionPolicy> | undefined)
    if (!raw) return rulePolicy
    return {
      ...DEFAULT_INGRESS_PROJECTION_POLICY,
      ...rulePolicy,
      ...raw,
      // Plugin-level toggles act as hard kill switches (false disables); when true/unset, respect unified rule store.
      ingressArchiveEnabled: raw.ingressArchiveEnabled === false ? false : rulePolicy.ingressArchiveEnabled,
      callArgFoldEnabled: raw.callArgFoldEnabled === false ? false : rulePolicy.callArgFoldEnabled,
    }
  }

  getCompressionRules(): UnifiedCompressionRules {
    return this.compressionRuleStore.get()
  }

  updateCompressionRules(patch: CompressionRulesPatch): UnifiedCompressionRules {
    return this.compressionRuleStore.update(patch)
  }

  revertCompressionRules(version: number, actor = 'agent', reason?: string): UnifiedCompressionRules {
    return this.compressionRuleStore.revertToVersion(version, actor, reason)
  }

  getCompressionAuditReport(windowHours = 24): CompressionAuditReport {
    return this.compressionTelemetry.buildAuditReport(this.compressionRuleStore.get(), windowHours)
  }

  recordReflectionAudit(actor: string, note: string, changes?: readonly string[]): void {
    const rules = this.compressionRuleStore.get()
    this.compressionTelemetry.record({
      kind: 'reflection_audit',
      timestamp: Date.now(),
      actor,
      ruleVersion: rules.version,
      note,
      ...(changes !== undefined ? { changes } : {}),
    })
  }

  recordFrozenReadback(
    sessionId: string,
    info: {
      readonly callId: string
      readonly toolName: string
      readonly target: 'result' | 'arguments' | 'both'
      readonly hadQuery: boolean
      readonly hadLines: boolean
    },
  ): void {
    let rule: string | undefined
    let policyVersion: string | undefined
    if (this.hasWorkspace(sessionId)) {
      const overlay = this.getStore(sessionId).getProjectionOverlay()
      for (const entry of overlay.values()) {
        if (entry.callId === info.callId && entry.state === 'projected') {
          rule = entry.rule
          policyVersion = entry.policyVersion
          break
        }
      }
    }
    this.compressionTelemetry.record({
      kind: 'frozen_readback',
      timestamp: Date.now(),
      sessionId,
      callId: info.callId,
      toolName: info.toolName,
      target: info.target,
      ...(rule !== undefined ? { rule } : {}),
      ...(policyVersion !== undefined ? { policyVersion } : {}),
      hadQuery: info.hadQuery,
      hadLines: info.hadLines,
    })
  }

  runL2BatchPass(
    sessionId: string,
    opts?: { readonly naturalInvalidation?: boolean; readonly forceFlush?: boolean },
  ): L2BatchEvaluation {
    const store = this.getStore(sessionId)
    return evaluateAndFlushL2Batch({
      store,
      sessionId,
      rules: this.compressionRuleStore.get(),
      telemetry: this.compressionTelemetry,
      ...(opts?.naturalInvalidation !== undefined ? { naturalInvalidation: opts.naturalInvalidation } : {}),
      ...(opts?.forceFlush !== undefined ? { forceFlush: opts.forceFlush } : {}),
    })
  }
  private hostInspector: HostSessionInspector | undefined
  private readonly logger: { warn(msg: string): void } | undefined

  private readonly sessionsRoot: string

  constructor(rootDir: string, hostInspector?: HostSessionInspector, logger?: { warn(msg: string): void },
    reading: { sessionsRoot?: string; readOnly?: boolean } = {}) {
    this.rootDir = resolve(rootDir)
    this.hostInspector = hostInspector
    this.logger = logger
    this.sessionsRoot = reading.sessionsRoot ?? resolve(rootDir, '../sessions')
    if (!reading.readOnly) mkdirSync(this.rootDir, { recursive: true })
    this.compressionRuleStore = new CompressionRuleStore(this.rootDir)
    this.compressionTelemetry = new CompressionTelemetryLog(this.rootDir)
  }

  readingProjectRoot(sessionId: string) {
    const dir = this.getWorkspaceDir(sessionId)
    return existsSync(join(dir, SQLITE_DB_FILENAME)) ? SqliteContextBackend.describeWorkspace(dir).projectRoot : undefined
  }

  private readingSource(cwd: string) {
    return { cwd: resolve(cwd), rootDir: this.rootDir, sessionsRoot: this.sessionsRoot, workspaceDir: (id: string) => this.getWorkspaceDir(id) }
  }

  listReadingSessions(cwd: string, options: WorkspaceOptions = {}) {
    return listReadingSessions(this.readingSource(cwd), options)
  }

  readContextView(cwd: string, options: ReadOptions) {
    return readView(this.readingSource(cwd), options)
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

  private isPinnedByDefault(kind: ContextNodeKind | 'compression-group'): boolean {
    const rules = 'get' in this.defaultPinRules ? normalizeDefaultPinRules(this.defaultPinRules.get()) : this.defaultPinRules
    return rules.some((rule) => rule.kind === kind)
  }

  setCompactKeepRecentTurns(turns: number | { get(): number | undefined }): void {
    if (typeof turns === 'number' && (!Number.isSafeInteger(turns) || turns < 0)) {
      throw new Error('compactKeepRecentTurns must be a non-negative integer')
    }
    this.compactKeepRecentTurns = turns
  }

  setAutoCompactThresholdTokens(tokens: number | { get(): number | undefined }): void {
    if (typeof tokens === 'number' && (!Number.isSafeInteger(tokens) || tokens < 0)) {
      throw new Error('autoCompactThresholdTokens must be a non-negative integer')
    }
    this.autoCompactThresholdTokens = tokens
    this.lastPressureAttempt.clear()
  }

  private resolveAutoCompactThresholdTokens(): number {
    const raw = typeof this.autoCompactThresholdTokens === 'number'
      ? this.autoCompactThresholdTokens
      : this.autoCompactThresholdTokens.get()
    if (raw === undefined || raw === 0) return 0
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 0) {
      this.logger?.warn(
        `[dsh-context-os] Invalid autoCompactThresholdTokens (${String(raw)}); disabling auto-compaction`,
      )
      return 0
    }
    return raw
  }

  /** Ask about the active view without appending a turn or moving its cursor. */
  async ask(input: ContextAskInput): Promise<ContextAskResult> {
    const { sessionId } = input
    input.signal?.throwIfAborted()
    assertValidSessionId(sessionId)
    if (!input.prompt.trim()) throw new Error('Missing context question')
    if (this.isExternalSession(sessionId)) throw new ContextForbiddenError('外部代理会话不支持独立上下文推理')
    if (!this.hasWorkspace(sessionId)) throw new Error(`Workspace "${sessionId}" not initialized`)
    const runtime = this.runtimeBridge
    if (!runtime?.streamLlm) throw new Error('Context ask requires the host LLM streaming service')
    const selection = input.model ?? [
      runtime.getAgent?.(sessionId)?.model?.current?.(),
      this.getLastModelSelection(sessionId),
      runtime.getDefaultModel?.(),
    ].find(isValidModelSelection)
    if (!isValidModelSelection(selection)) throw new ContextSummarizeError('No model available for context ask', 'NO_MODEL_AVAILABLE')
    const store = this.getStore(sessionId)
    // Finish the read transaction before starting any asynchronous work.
    const { sourceRevision, messages } = store.runInReadSnapshot(() => this.readAsk(store, input, selection))
    const signal = input.signal ?? new AbortController().signal
    const { text, reasoning, finishReason, usage } = await collectLlmTextStream(runtime.streamLlm({
      ...selection, ...isolatedTurn(sessionId), messages, signal,
      ...(input.maxTokens !== undefined ? { maxTokens: input.maxTokens } : {}),
    }), undefined, input.onText, input.onReasoning)
    signal.throwIfAborted()
    return {
      sourceRevision,
      text,
      ...(reasoning ? { reasoning } : {}),
      ...(finishReason && { finishReason }),
      ...(usage && { usage }),
    }
  }

  private readAsk(store: ContextWorkspaceStore, input: ContextAskInput, fallbackModel: { provider: string; model: string }) {
    const sourceRevision = store.getGraph().revision ?? 0
    if (input.expectedRevision !== undefined && input.expectedRevision !== sourceRevision) {
      throw new ContextConflictError('上下文已更新，请重新预览')
    }
    const { mat } = this.buildEffectiveMaterialization(store, { fallbackModel })
    const messages = mat.messages.map(m => this.toDshMessage(m, store, fallbackModel))
      .filter((m): m is DshMessage => m !== null)
    let mapText: string | undefined
    if (input.map) {
      const full = input.map.mode === 'full'
      const map = this.readContextMap(store, input.sessionId, { detailed: full })
      const annotated = input.map.annotations?.length ? renderAskMap(map.data, input.map.annotations) : undefined
      mapText = annotated && full ? `${annotated}\n${map.text}` : annotated ?? map.text
    }
    messages.push(askTask(input.prompt, sourceRevision, mapText))
    return { sourceRevision, messages }
  }

  /** Compress older active entries without modifying shared history. */
  async compactSession(input: ContextCompactSessionInput): Promise<ContextCompactSessionOutput | null> {
    input.signal.throwIfAborted()
    const { sessionId, trigger } = input
    if (this.isExternalSession(sessionId) || !this.hasWorkspace(sessionId)) return null
    const pressureThreshold = trigger === 'pressure' ? this.resolveAutoCompactThresholdTokens() : 0
    if (trigger === 'pressure' && pressureThreshold <= 0) return null

    const store = this.getStore(sessionId)
    store.reload()
    const materialized = store.materialize()
    const graph = store.getGraph()
    if (graph.activeCursor.kind !== 'placement') return null
    const { entries } = store.getCompiledActiveView()
    if (entries.length === 0) return null
    const expectedRevision = graph.revision ?? 0
    if (trigger === 'pressure') {
      const previous = this.lastPressureAttempt.get(sessionId)
      if (previous && previous.revision === expectedRevision && pressureThreshold >= previous.threshold) {
        return null
      }
      const tools = this.runtimeBridge?.listToolSchemas?.(sessionId)
      const toolTokens = tools?.length ? estimateTokens(JSON.stringify(tools)) : 0
      const effectiveTokens = materialized.totalEstimatedTokens + toolTokens
      if (effectiveTokens < pressureThreshold) return null
      this.lastPressureAttempt.set(sessionId, { revision: expectedRevision, threshold: pressureThreshold })
    }
    const setting = this.compactKeepRecentTurns
    const recent = typeof setting === 'number' ? setting : setting.get() ?? 2
    const keepTurns = trigger === 'context-overflow' ? Math.min(recent, 1) : recent
    const userIndices = entries.flatMap((entry, index) =>
      entry.kind === 'placement' && graph.nodes[entry.nodeId]?.kind === 'user' ? [index] : [])
    if (keepTurns > 0 && userIndices.length <= keepTurns) return null
    const cutIdxInit = keepTurns === 0 ? entries.length : userIndices[userIndices.length - keepTurns]!
    let startIdx = 0
    while (startIdx < cutIdxInit) {
      const entry = entries[startIdx]!
      const node = graph.nodes[entry.nodeId]
      if (entry.kind !== 'placement' || !node || !(
        node.kind === 'system' || node.kind === 'runtime-context'
        || node.messageSource?.['kind'] === 'runtime-context'
      )) break
      startIdx += 1
    }
    let cutIdx = cutIdxInit
    if (trigger === 'pressure') {
      const activePids = this.collectActiveCursorPlacementIds(sessionId)
      if (activePids.size > 0) {
        for (let i = startIdx; i < cutIdx; i += 1) {
          const entry = entries[i]!
          if (entry.kind === 'placement' && activePids.has(entry.placementId)) {
            cutIdx = i
            break
          }
        }
      }
    }
    const targetEntries = entries.slice(startIdx, cutIdx)
    if (targetEntries.length === 0) return null
    if (targetEntries.length === 1) {
      const entry = targetEntries[0]!
      if (graph.nodes[entry.nodeId]?.compression || retainForCompression(graph, entry.nodeId)) return null
    }
    const placementIds = targetEntries.flatMap((entry) => entry.kind === 'placement' ? [entry.placementId] : [])
    if (placementIds.length !== targetEntries.length) return null
    if (placementIds.some((id,i) => i && graph.placements[id]?.parentId !== placementIds[i-1])) return null
    const plan = planCompressionInGraph(graph, placementIds)
    if (!plan.frozenCount || plan.branchImpact.kind !== 'none') {
      console.info('[dsh-context-os] compaction skipped:', plan.frozenCount ? 'shared branch' : 'all pinned')
      return null
    }
    const targetSet = new Set(plan.frozenPlacementIds)
    const beforeTokens = materialized.items.reduce((sum, item) =>
      targetSet.has(item.placementId ?? '') ? sum + item.estimatedTokens : sum, 0)

    const retained = entries.flatMap(entry => entry.kind === 'placement' && !targetSet.has(entry.placementId) ? [entry.placementId] : [])
    const collected = await this.ask({
      sessionId, expectedRevision, signal: input.signal,
      prompt: this.summaryPrompt(),
      map: { mode: 'compact', annotations: [
        { label: 'REMOVE', placementIds: plan.frozenPlacementIds },
        { label: 'KEEP', placementIds: retained },
      ] },
    })
    input.signal.throwIfAborted()
    const reason = collected.finishReason
    if (!reason || !['stop', 'end_turn', 'end-turn', 'completed'].includes(reason.kind)) {
      const detail = reason?.failure?.message?.trim() || reason?.message?.trim() || reason?.error?.trim()
      const code = reason?.failure?.code
      const fallback = `Context compaction summary did not complete (${reason?.kind ?? 'incomplete stream'})`
      throw new ContextSummarizeError(`${code ? `[${code}] ` : ''}${detail || fallback}`, code || 'LLM_ERROR', reason?.failure?.status)
    }
    const parsed = parseSummarizeProtocolOutput(collected.text.trim(), `Summary (${plan.frozenCount} items)`, 1)
    if (!parsed?.summaryText.trim()) {
      throw new ContextSummarizeError('Context compaction returned an empty summary', 'EMPTY_OUTPUT')
    }
    const summary = parsed.summaryText.trim()
    const compressRes = store.applyOp({
      type: 'group.compress', placementIds,
      summaryTitle: parsed.suggestedTitle, summaryText: summary,
    }, { expectedRevision })
    this.recordPlacementRemap(sessionId, store, compressRes.meta?.placementRemap)
    if (trigger === 'pressure') {
      const nextRevision = store.getGraph().revision ?? expectedRevision
      this.lastPressureAttempt.set(sessionId, { revision: nextRevision, threshold: pressureThreshold })
    }
    return { foldedCount: plan.frozenCount, freedTokens: Math.max(0, beforeTokens - estimateTokens(summary)), summary }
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
    this.lastPressureAttempt.delete(sessionId)
    this.compressedPlacementRedirects.delete(sessionId)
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
    this.lastPressureAttempt.clear()
    this.compressedPlacementRedirects.clear()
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
      store.pinNewCompressionGroup = () => this.isPinnedByDefault('compression-group')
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

  /** Resolve the selected model independently of the loop's one-shot step decision. */
  async resolveCompaction(sessionId: string, provider: string, manual: boolean) {
    if (this.hostInspector?.resolveCompaction) {
      return this.hostInspector.resolveCompaction(sessionId, provider, manual)
    }
    return this.isExternalSession(sessionId) ? 'unsupported' : 'provider'
  }

  handlesSession(sessionId: string): boolean {
    const stepExternal = this.hostInspector?.takeStepOwner?.(sessionId)
    return stepExternal === undefined ? !this.isExternalSession(sessionId) : !stepExternal
  }

  private isExternalSession(sessionId: string): boolean {
    const meta = this.hostInspector?.inspectSync?.(sessionId) ?? this.hostMetaCache.get(sessionId)
    if (meta) this.hostMetaCache.set(sessionId, meta)
    return Boolean(meta?.isAcp)
  }

  async inspectHostSession(sessionId: string): Promise<HostSessionMetadata | undefined> {
    assertValidSessionId(sessionId)
    const meta = this.hostInspector?.inspectSync?.(sessionId) ?? await this.hostInspector?.inspect?.(sessionId)
    if (meta) this.hostMetaCache.set(sessionId, meta)
    return meta ?? this.hostMetaCache.get(sessionId)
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

  private collectActiveCursorPlacementIds(sessionId: string): Set<string> {
    const pids = new Set<string>()
    for (const tracker of this.activeTurns.values()) {
      if (tracker.sessionId === sessionId && tracker.writeCursorId.startsWith('placement:')) {
        pids.add(tracker.writeCursorId.slice('placement:'.length))
      }
    }
    for (const tracker of this.activeTurnsByRunId.values()) {
      if (tracker.sessionId === sessionId && tracker.writeCursorId.startsWith('placement:')) {
        pids.add(tracker.writeCursorId.slice('placement:'.length))
      }
    }
    return pids
  }

  private resolveLiveRedirectedPlacementId(
    sessionId: string,
    store: ContextWorkspaceStore,
    placementId: string,
  ): string | undefined {
    const redirects = this.compressedPlacementRedirects.get(sessionId)
    if (!redirects || redirects.size === 0) return undefined
    const graph = store.getGraph()

    // Forward walk: stop at the FIRST node that is alive in the current graph
    // (so P -> G1 -> G2 after undoing G2 stops at live G1 instead of overshooting to dead G2).
    if (redirects.has(placementId)) {
      let current = placementId
      const visited = new Set<string>([current])
      while (redirects.has(current)) {
        const next = redirects.get(current)!
        if (visited.has(next)) break
        visited.add(next)
        if (graph.placements[next]) return next
        current = next
      }
    }

    // Reverse walk: if a forward target (e.g. G2) died because undo restored its predecessors,
    // collect reachable live frontier candidates (stopping expansion past live nodes) and pick the
    // deepest one on the actual placement chain (using Map recency only as a tie-breaker).
    const reverse = new Map<string, string[]>()
    for (const [oldPid, newPid] of redirects.entries()) {
      let list = reverse.get(newPid)
      if (!list) {
        list = []
        reverse.set(newPid, list)
      }
      list.push(oldPid)
    }
    const queue = [placementId]
    const seen = new Set<string>([placementId])
    const liveCandidates: string[] = []
    while (queue.length > 0) {
      const cur = queue.shift()!
      const preds = reverse.get(cur)
      if (!preds) continue
      for (let i = preds.length - 1; i >= 0; i -= 1) {
        const pred = preds[i]!
        if (seen.has(pred)) continue
        seen.add(pred)
        if (graph.placements[pred]) {
          liveCandidates.push(pred)
        } else {
          queue.push(pred)
        }
      }
    }
    if (liveCandidates.length === 0) return undefined
    let bestPid = liveCandidates[0]!
    let bestDepth = store.getCompiledActiveView({ kind: 'placement', placementId: bestPid }).totalChainLength
    for (let i = 1; i < liveCandidates.length; i += 1) {
      const cand = liveCandidates[i]!
      const depth = store.getCompiledActiveView({ kind: 'placement', placementId: cand }).totalChainLength
      if (depth > bestDepth) {
        bestDepth = depth
        bestPid = cand
      }
    }
    return bestPid
  }

  /**
   * Records old->new placement redirects after non-fork compress/decompress/ungroup operations and
   * updates active turn trackers whose write cursor was replaced.
   */
  recordPlacementRemap(
    sessionId: string,
    store: ContextWorkspaceStore,
    remap?: Record<string, string>,
  ): void {
    if (!remap) return
    const entries = Object.entries(remap)
    if (entries.length === 0) return
    let sessionMap = this.compressedPlacementRedirects.get(sessionId)
    if (!sessionMap) {
      sessionMap = new Map()
      this.compressedPlacementRedirects.set(sessionId, sessionMap)
    }
    for (const [oldPid, newPid] of entries) {
      if (oldPid && newPid && oldPid !== newPid) {
        // Delete first so overwritten keys move to the end (recency tie-breaker).
        sessionMap.delete(oldPid)
        sessionMap.set(oldPid, newPid)
      }
    }
    const graph = store.getGraph()
    const activeCursorId = formatCursorId(store.getActiveCursor())
    const cursorEpoch = store.getCursorEpoch()
    const syncTracker = (tracker: ActiveTurnTracker): void => {
      if (tracker.sessionId !== sessionId || !tracker.writeCursorId.startsWith('placement:')) return
      const pid = tracker.writeCursorId.slice('placement:'.length)
      if (graph.placements[pid]) return
      const target = this.resolveLiveRedirectedPlacementId(sessionId, store, pid)
      if (!target) return
      const nextCursorId = `placement:${target}`
      tracker.writeCursorId = nextCursorId
      if (tracker.following && activeCursorId === nextCursorId) {
        tracker.lastFollowingCursorEpoch = cursorEpoch
      }
    }
    for (const tracker of this.activeTurns.values()) syncTracker(tracker)
    for (const tracker of this.activeTurnsByRunId.values()) syncTracker(tracker)
  }

  /**
   * Reconciles active turn trackers after undo/redo when a previously tracked placement disappears
   * and its live predecessor (or redo target) is now present in the graph.
   */
  reconcileActiveCursorsAfterUndo(sessionId: string, store: ContextWorkspaceStore): void {
    const graph = store.getGraph()
    const syncTracker = (tracker: ActiveTurnTracker): void => {
      if (tracker.sessionId !== sessionId || !tracker.writeCursorId.startsWith('placement:')) return
      const pid = tracker.writeCursorId.slice('placement:'.length)
      if (graph.placements[pid]) return
      const target = this.resolveLiveRedirectedPlacementId(sessionId, store, pid)
      if (!target) return
      tracker.writeCursorId = `placement:${target}`
    }
    for (const tracker of this.activeTurns.values()) syncTracker(tracker)
    for (const tracker of this.activeTurnsByRunId.values()) syncTracker(tracker)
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

  /** Return null for an owned branch with no known author. Never borrow a sibling's request header. */
  previousAssistantModel(sessionId: string) {
    if (this.isExternalSession(sessionId) || !this.hasWorkspace(sessionId)) return undefined
    const store = this.getStore(sessionId)
    const visited = new Set<string>()
    const visit = (id: string): { provider: string; model: string } | null | undefined => {
      if (visited.has(id)) return undefined
      visited.add(id)
      const node = store.getNodeMeta(id)
      if (node?.kind === 'container') {
        for (const child of effectiveChildren(node).slice().reverse()) {
          const found = visit(child)
          if (found !== undefined) return found
        }
      }
      if (node?.kind !== 'assistant' && node?.kind !== 'tool-pair' && node?.kind !== 'tool-exchange') return undefined
      return isValidModelSelection(node.model) ? node.model : null
    }
    const { entries } = store.getCompiledActiveView()
    for (let i = entries.length - 1; i >= 0; i--) {
      const previous = visit(entries[i]!.nodeId)
      if (previous !== undefined) return { previous }
    }
    return { previous: null }
  }

  private getLatestRuntimeContextText(store: ContextWorkspaceStore, cursor?: ContextCursor): string | undefined {
    const compiledView = store.getCompiledActiveView(cursor)
    const scanNode = (nodeId: string, visited = new Set<string>()): string | undefined => {
      if (visited.has(nodeId)) return undefined
      visited.add(nodeId)
      const node = store.getNodeMeta(nodeId)
      if (!node) return undefined
      if (node.kind === 'container') {
        const children = effectiveChildren(node)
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
        return effectiveChildren(node).some((cid) => checkNode(cid, visited))
      }
      return false
    }
    for (const entry of compiledView.entries) {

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

  private readonly openingHistory = new Map<string, Promise<void>>()

  /** Share concurrent opens. A live turn that creates the workspace always wins. */
  async openHistory(sessionId: string, runtime: HostRuntimeBridge): Promise<void> {
    assertValidSessionId(sessionId)
    const pending = this.openingHistory.get(sessionId)
    if (pending) return pending
    if (!runtime.readActiveHistory || this.hasWorkspace(sessionId) || runtime.getAgent?.(sessionId)?.status === 'running') return
    const job = runtime.readActiveHistory(sessionId).then(async history => {
      if (!history || this.hasWorkspace(sessionId) || runtime.getAgent?.(sessionId)?.status === 'running') return
      const system = history.messages.findLast(message => message.role === 'system')
      if (!system || !history.messages.some(message => message.role === 'user')) return
      const dir = this.getWorkspaceDir(sessionId)
      // Never expose a half-seeded SQLite workspace to prepareStep, even on import failure.
      const staging = mkdtempSync(join(this.rootDir, '.import-'))
      try {
        const rules = 'get' in this.defaultPinRules ? this.defaultPinRules.get() : this.defaultPinRules
        const url = new URL(import.meta.url.endsWith('.ts') ? './history-worker.ts' : './history-worker.js', import.meta.url)
        await new Promise<void>((resolve, reject) => {
          const worker = new Worker(url, {
            workerData: { staging, sessionId, rules, history, prompt: extractText(system.content) },
            execArgv: [],
          })
          worker.once('error', reject)
          worker.once('exit', code => code === 0 ? resolve() : reject(new Error(`History import exited with ${code}`)))
        })
        if (this.hasWorkspace(sessionId) || runtime.getAgent?.(sessionId)?.status === 'running') return
        renameSync(join(staging, sanitizeSessionDir(sessionId)), dir)
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
    }).finally(() => this.openingHistory.delete(sessionId))
    this.openingHistory.set(sessionId, job)
    return job
  }

  /** Build in a private root owned by the history worker. */
  seedHistory(sessionId: string, prompt: string, history: { messages: readonly DshMessage[]; cwd?: string }): void {
    const store = this.getStore(sessionId, history.cwd)
    this.ensureSystemRoot(store, sessionId, prompt)
    this.seedWorkspaceFromMessages(store, sessionId, history.messages)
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

    if (isFreshWorkspace && input.lineage?.parentSessionId && this.hasWorkspace(input.lineage.parentSessionId)) {
      try {
        this.getStore(input.lineage.parentSessionId).copyProjectionOverlayTo(store.dir)
      } catch {
        // Best-effort overlay inheritance for derived/forked sessions
      }
    }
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
        ? (this.parseCursorIdFromStore(store, input.cursorId, input.sessionId) ?? { kind: 'empty' })
        : tracker !== undefined
          ? (this.parseCursorIdFromStore(store, tracker.writeCursorId, input.sessionId) ?? activeCursor)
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

    const previousNotices = this.notices.get(store)
    const sameTurn = previousNotices?.turn === input.turn
    const notices = sameTurn ? [...previousNotices.items] : []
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

      // Choose the audience once, at admission. Never apply new preferences to old turns.
      const source = classified.kind === 'context' && !classified.trigger && msg.role === 'user'
        ? injectionSource(classified.messageSource['kind']) : undefined
      if (source) {
        const audience = readSetting(this.injectionSettings[injectionSources[source]])
        if (audience === 'ignore') continue
        if (audience === 'user') {
          const summary = readNonEmptyString(classified.messageSource, 'summary')
          if (shouldFollow && !notices.some(item => item.id === msg.id)) {
            const notice = { id: msg.id, source, text: classified.text, ...(summary ? { summary } : {}) }
            const previous = notices.findIndex(item => item.source === source)
            if (previous < 0) notices.push(notice)
            else notices[previous] = notice
          }
          continue
        }
        if (audience === 'model') classified.messageSource['contextOsAudience'] = 'model'
      }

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

    if (shouldFollow) {
      const anchor = addedRecords.find(record => record.kind === 'user' || record.trigger)?.origin.messageId
        ?? (sameTurn ? previousNotices.anchor : undefined)
      this.notices.set(store, { turn: input.turn, anchor, items: notices })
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
    if (msg.role === 'system') {
      return {
        id: `ctx_${msg.nodeId}_sys`,
        role: 'system',
        content: [{ type: 'text', text: msg.content }],
        source: { kind: 'system-prompt' },
      }
    }
    if (msg.role === 'developer' || msg.role === 'user') {
      const node = store.getNodeMeta(msg.nodeId)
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

      const userSource: Record<string, unknown> = node?.messageSource
        ? structuredClone(node.messageSource)
        : { kind: node?.kind === 'runtime-context' ? 'runtime-context' : 'user' }
      delete userSource['contextOsAudience']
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
    // Reuse the blocks validated for hashing. Reopening each body here rescans the whole session.
    const toolContent = msg.contentBlocks as DshContentBlock[] | undefined
    return {
      id: `ctx_${msg.nodeId}_tool_${msg.callId}`,
      role: 'tool',
      toolCallId: msg.callId,
      ...(msg.isError ? { isError: true } : {}),
      content: toolContent ?? [{ type: 'text', text: msg.content }],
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
        messageEstimatedTokens.push(estimateCanonicalMessageTokens(msg))
        const payload = canonicalMessageHashPayload(msg)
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

  private parseCursorIdFromStore(
    store: ContextWorkspaceStore,
    cursorId?: string,
    sessionId?: string,
  ): ContextCursor | undefined {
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
      if (sessionId) {
        const redirected = this.resolveLiveRedirectedPlacementId(sessionId, store, pid)
        if (redirected) {
          const redirectedView = store.getCompiledActiveView({ kind: 'placement', placementId: redirected })
          if (redirectedView.totalChainLength > 0) {
            return { kind: 'placement', placementId: redirected }
          }
        }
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

    const explicitCursor = this.parseCursorIdFromStore(store, input.cursorId, input.sessionId)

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
        const rawTargetPlacementId = input.cursorId.slice('placement:'.length)
        const redirectedTargetId = !graph.placements[rawTargetPlacementId]
          ? this.resolveLiveRedirectedPlacementId(input.sessionId, store, rawTargetPlacementId)
          : undefined
        const targetPlacementId =
          redirectedTargetId && graph.placements[redirectedTargetId]
            ? redirectedTargetId
            : rawTargetPlacementId
        const effectiveCursorId = `placement:${targetPlacementId}`
        const targetExists = Boolean(graph.placements[targetPlacementId])
        const shouldMoveCursor = tracker
          ? this.checkTrackerStillFollowing(store, tracker, effectiveCursorId)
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
      if (toolCalls.length > 0 || normalizedToolResults.length > 0) {
        if (toolCalls.length > 0) {
          detectSilentMisses({
            store,
            sessionId: input.sessionId,
            newCalls: toolCalls,
            telemetry: this.compressionTelemetry,
          })
        }
        const pinnedCallIds = new Set<string>()
        for (const entry of atomEntries) {
          const metaNode = committed.graph.nodes[entry.nodeId]
          if (metaNode?.pinned && entry.atom.toolPair?.call.callId) {
            pinnedCallIds.add(entry.atom.toolPair.call.callId)
          }
        }
        const plan = planStepIngressProjections({
          calls: toolCalls,
          results: normalizedToolResults,
          toolMeta: toolEventMetaForIngest,
          pinnedCallIds,
          replayState,
          policy: this.getIngressProjectionPolicy(),
        })
        for (const cp of plan.callProjections) {
          store.upsertToolCallOverlay({
            callId: cp.callId,
            rawArguments: cp.rawArguments,
            text: cp.text,
            rule: cp.rule,
            policyVersion: cp.policyVersion,
          })
        }
        for (const rp of plan.resultProjections) {
          store.upsertToolResultOverlay({
            callId: rp.callId,
            rawContent: rp.rawContent,
            text: rp.text,
            rule: rp.rule,
            policyVersion: rp.policyVersion,
          })
        }
        evaluateAndFlushL2Batch({
          store,
          sessionId: input.sessionId,
          rules: this.compressionRuleStore.get(),
          telemetry: this.compressionTelemetry,
        })
      }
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
    for (const pl of Object.values(graph.placements)) {
      if (pl.parentId !== null) {
        const list = childrenByParent.get(pl.parentId) ?? []
        list.push(pl.id)
        childrenByParent.set(pl.parentId, list)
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

    const groupOps: ContextOp[] = store.runInReadSnapshot(() => safeSegments.map((seg): ContextOp => {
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
    }))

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
      frozen: boolean
      childSlotPath: string[]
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
      visible: root.visible && !root.omitted && !nested?.frozen,
      onActivePath: root.visible,
      ...(nested ? { frozen: nested.frozen, childSlotPath: nested.childSlotPath } : {}),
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
            frozen: Boolean(nested?.frozen || childSlotId && node.compression?.frozenSlotIds.includes(childSlotId)),
            childSlotPath: [...(nested?.childSlotPath ?? []), ...(childSlotId ? [childSlotId] : [])],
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
    options: { includeOmitted?: boolean; tail?: number; minTokens?: number; detailed?: boolean } = {},
  ): { text: string; data: Record<string, unknown>; snapshot: FoldSnapshot } {
    const store = this.getStore(sessionId)
    return store.runInReadSnapshot(() => this.readContextMap(store, sessionId, options))
  }

  private readContextMap(
    store: ContextWorkspaceStore,
    sessionId: string,
    options: { includeOmitted?: boolean; tail?: number; minTokens?: number; detailed?: boolean },
  ) {
    const traceStore = this.getTraceStore(sessionId)
    const graph = store.getGraph()
    const siblingsByParent = indexSiblings(graph)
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

    let omittedCount = 0
    interface MapRow {
      line: string
      tokens: number
      data: FoldMapRow
    }
    const allRows: MapRow[] = []

    const overlay = store.getProjectionOverlay()
    const formatToolMeta = (nodeId: string, kind: ContextNodeKind) => {
      if (kind === 'tool-pair') {
        const pair = store.getNodeBody(nodeId)?.toolPair
        if (!pair) return undefined
        const name = pair.result.name || pair.call.name || 'tool'
        const resolved = resolveToolResultProjection(pair.result, overlay)
        const tokens = estimateTokens(resolved.text)
        const isProjected = resolved.source !== 'raw'
        const toolCallsMeta = [
          {
            callId: pair.call.callId,
            name,
            tokens,
            ...(pair.result.pruned || isProjected ? { pruned: true } : {}),
          },
        ]
        const suffix = ` | call:${pair.call.name}(${pair.call.callId})${pair.result.pruned || isProjected ? ' [pruned]' : ''}`
        return { toolCallsMeta, suffix }
      }
      if (kind === 'tool-exchange') {
        const ex = store.getNodeBody(nodeId)?.toolExchange
        if (!ex) return undefined
        const callNameById = new Map(ex.calls.map((c) => [c.callId, c.name]))
        const toolCallsMeta = ex.results.map((r) => {
          const resolved = resolveToolResultProjection(r, overlay)
          const isProjected = resolved.source !== 'raw'
          return {
            callId: r.callId,
            name: r.name || callNameById.get(r.callId) || 'tool',
            tokens: estimateTokens(resolved.text),
            ...(r.pruned || isProjected ? { pruned: true } : {}),
          }
        })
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
          if (child.occurrence.frozen) continue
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

    const preview = (text: string) => {
      const chars = Array.from(text.trimStart().slice(0, 160).replace(/\s+/g, ' ').trimEnd())
      return chars.length > 48 ? `${chars.slice(0, 48).join('')}…` : chars.join('')
    }

    const emitResolvedTree = (resolved: ResolvedTreeTokens): void => {
      const occ = resolved.node.occurrence
      const node = graph.nodes[occ.nodeId]
      if (!node) return
      const tok = resolved.tokens

      const flags: string[] = []
      const compression = node.compression && occ.visible && occ.placementId ? {
        frozenCount: node.compression.frozenSlotIds.length, summarySlotId: node.compression.summarySlotId,
        target: { placementId: occ.placementId, childSlotPath: occ.childSlotPath ?? [] },
      } : undefined
      if (compression) flags.push(`frozen:${compression.frozenCount} | context_read_frozen placementId=${compression.target.placementId} childSlotPath=${JSON.stringify(compression.target.childSlotPath)}`)
      if (occ.sliceId !== undefined && occ.depth === 0) flags.push('slice')
      if (node.pinned) flags.push('pin')
      if (occ.omitted) flags.push('omitted')
      if (node.managed) flags.push(node.managed)
      if (node.autoGroup) flags.push(`autoGroup:${node.autoGroup.kind}`)
      if (node.kind === 'context' && typeof node.messageSource?.['kind'] === 'string') {
        flags.push(`src:${node.messageSource['kind']}`)
      }
      if (occ.depth === 0 && occ.placementId !== undefined) {
        const siblings = siblingsByParent.get(graph.placements[occ.placementId]!.parentId)!
        if (siblings.length > 1) {
          flags.push(`branch:${siblings.findIndex(p => p.id === occ.placementId) + 1}/${siblings.length}`)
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

      const title = preview(node.title)
      const original = occ.visible && (node.kind === 'user' || node.kind === 'assistant')
        ? store.getNodeBody(node.id)?.text ?? node.inlineText
        : undefined
      const anchor = (original && preview(original)) || title
      // Indentation and slot IDs identify children. Filtered views may omit the parent.
      const showOwner = !occ.depth || !slotTag || tail !== undefined || minTokens !== undefined
      const compactFlags = flags.filter(flag => !flag.startsWith('src:') && !flag.startsWith('autoGroup:')
        && (showOwner || !flag.startsWith('in:')))
      const line = options.detailed
        ? `${indent}${slotTag}${locationLabel} | ${occ.nodeId} | ${node.kind} | ~${tok}t`
          + (flags.length > 0 ? ` | [${flags.join(',')}]` : '')
          + (relFile ? ` | ${relFile}` : '')
          + ` | ${node.title}`
          + (toolInfo?.suffix ?? '')
        : `${indent}${slotTag}${showOwner ? `${locationLabel} ` : ''}${node.kind} ~${tok}t`
          + (compactFlags.length ? ` [${compactFlags.join(',')}]` : '')
          + (toolInfo?.suffix || ` ${title || anchor}`)

      const rowData: FoldMapRow = {
        anchor,
        ...(compression ? { compression } : {}),
        ...(occ.childSlotPath ? { childSlotPath: occ.childSlotPath } : {}),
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

    if (graph.activeCursor.kind === 'placement') {
      const physicalChain = resolvePlacementChain(graph, graph.activeCursor.placementId)
      const omittedPlacements = physicalChain.filter((p) => p.omitted)
      omittedCount = omittedPlacements.length

      for (const entry of compiledView.entries) {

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
    if (options.detailed) lines.push(`workspace: ${store.dir}`)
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
    if (options.detailed && slices.length > 0) {
      lines.push(`slices: ${slices.map((s) => `${s.id}:${s.title}(${s.itemCount})`).join(', ')}`)
    }

    const backendKind = store.getBackendKind()
    return {
      // Filters only affect the tool output. Keep intervening rows for stale range checks.
      snapshot: foldSnapshot(graph, allRows.map(row => row.data)),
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
        frozen: Boolean(occ.frozen), onActivePath: Boolean(occ.onActivePath),
        ...(occ.childSlotPath ? { childSlotPath: occ.childSlotPath } : {}),
        visible: occ.visible,
        ...(occ.label !== undefined ? { label: occ.label } : {}),
      }))
      return {
        ...hit,
        inActiveView: occurrences.some(o => o.visible),
        occurrences,
      }
    }).filter(hit => !activeOnly || hit.inActiveView)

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
          if (!occ.slotId) continue
          const location = occ.frozen
            ? `${occ.slotId}:frozen@${occ.placementId ?? occ.sliceId}:${occ.onActivePath ? 'current' : 'other'}`
            : occ.slotId
          if (!seenSlots.has(location)) {
            seenSlots.add(location)
            slotIds.push(location)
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

  private selectedChildren(graph: ContextWorkspaceGraph, input: SummarizeTargetInput): string[] | undefined {
    if (!input.ownerPlacementId) return undefined
    const owner = graph.placements[input.ownerPlacementId]
    if (!owner || input.placementIds?.length || !Array.isArray(input.containerPath) || !input.childSteps?.length) {
      throw new ContextConflictError('组内选区无效，请重新选择')
    }
    let parentId = owner.nodeId
    function child(step: ChildStepRef) {
      const node = graph.nodes[parentId]
      const id = node?.children?.[step.index]
      const slot = node?.childSlotIds?.[step.index]
      if (!Number.isInteger(step.index) || !id || id !== step.expectedNodeId || !node ||
          (node.compression && (!slot || node.compression.frozenSlotIds.includes(slot)))) {
        throw new ContextConflictError('选区已变化或包含冻结原文')
      }
      return id
    }
    for (const step of input.containerPath) parentId = child(step)
    const first = input.childSteps[0]!.index
    return input.childSteps.map((step, i) => {
      if (step.index !== first + i || graph.nodes[parentId]?.compression && step.index === 0) {
        throw new ContextConflictError('请选择连续成员，避开本层摘要')
      }
      return child(step)
    })
  }

  previewCompression(sessionId: string, input: SummarizeTargetInput) {
    assertValidSessionId(sessionId)
    if (this.isExternalSession(sessionId) || !this.hasWorkspace(sessionId)) throw new ContextForbiddenError('此会话无法压缩')
    const store = this.getStore(sessionId)
    const graph = store.getGraph()
    const revision = graph.revision ?? 0
    if (input.expectedRevision !== undefined && input.expectedRevision !== revision) throw new ContextConflictError('上下文已更新，请重新预览')
    const ids = input.ownerPlacementId ? [input.ownerPlacementId] : [...(input.placementIds ?? [])]
    const active = new Set(store.getCompiledActiveView(graph.activeCursor).entries.flatMap(e => e.kind === 'placement' ? [e.placementId] : []))
    if (!ids.length || ids.some(id => !active.has(id))) throw new ContextConflictError('选区已不在当前分支')
    const { branchImpact, frozenCount, retainedCount, warnings, frozenPlacementIds } = planCompressionInGraph(graph, ids)
    const children = this.selectedChildren(graph, input)
    if (!children) {
      const frozen = new Set(frozenPlacementIds)
      const frozenIndices = ids.flatMap((id, index) => frozen.has(id) ? [index] : [])
      return { branchImpact, frozenCount, retainedCount, warnings, revision, frozenIndices }
    }
    const frozenIndices = children.flatMap((id, index) => retainForCompression(graph, id) ? [] : [index])
    return { revision, branchImpact, frozenIndices, frozenCount: frozenIndices.length, retainedCount: children.length - frozenIndices.length,
      warnings: frozenIndices.some(index => hasPinnedRecursive(graph, children[index]!)) ? ['选中组内的钉住项也会随组冻结。'] : [] }
  }

  /** Prepare the same isolated turn for an editable, streaming selection preview. */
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

    const rawPlacementIds = input.ownerPlacementId ? [input.ownerPlacementId] : input.placementIds ?? []
    if (rawPlacementIds.length === 0) {
      throw new Error('Missing placementIds')
    }
    assertValidSessionId(sessionId)
    if (this.isExternalSession(sessionId)) {
      throw new ContextForbiddenError('ACP 外部代理会话不支持上下文总结')
    }
    if (!this.hasWorkspace(sessionId)) {
      throw new Error(`Workspace for session "${sessionId}" not initialized`)
    }

    const store = this.getStore(sessionId)
    return store.runInReadSnapshot(() => this.readSummarizeMessages(store, sessionId, input, rawPlacementIds))
  }

  private readSummarizeMessages(
    store: ContextWorkspaceStore,
    sessionId: string,
    input: SummarizeTargetInput,
    rawPlacementIds: readonly string[],
  ) {
    const effectiveInstruction = input.instruction?.trim() || undefined
    const graph = store.getGraph()
    const compiledView = store.getCompiledActiveView(graph.activeCursor)

    if (input.expectedRevision !== undefined && input.expectedRevision !== (graph.revision ?? 0)) throw new ContextConflictError('上下文已更新，请重新预览')
    const selectedChildren = this.selectedChildren(graph, input)
    const placementEntryIdx = new Map<string, number>()
    for (let i = 0; i < compiledView.entries.length; i += 1) {
      const entry = compiledView.entries[i]!
      if (entry.kind === 'placement') {
        placementEntryIdx.set(entry.placementId, i)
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

    if (selectedEntryIndices.size === 0) {
      throw new Error('No active targets selected to summarize')
    }

    const annotations: ContextAnnotation[] = []
    let pinnedCount = 0
    const remove: string[] = []
    const pinnedSelection: string[] = []
    const keep: string[] = []
    for (const [placementId, idx] of placementEntryIdx) {
      if (!selectedEntryIndices.has(idx)) {
        keep.push(placementId)
      } else if (selectedChildren) {
        const path = input.containerPath!.map(step => step.index)
        selectedChildren.forEach((id, i) => {
          const pinned = retainForCompression(graph, id)
          if (pinned) pinnedCount++
          annotations.push({ placementIds: [placementId], label: pinned ? 'KEEP' : 'REMOVE',
            childIndexPath: [...path, input.childSteps![i]!.index] })
        })
      } else if (retainForCompression(graph, compiledView.entries[idx]!.nodeId)) {
        pinnedCount++
        pinnedSelection.push(placementId)
      } else {
        remove.push(placementId)
      }
    }
    const targetCount = selectedChildren?.length ?? selectedEntryIndices.size
    const pinnedOnly = pinnedCount === targetCount
    if (pinnedOnly) for (const annotation of annotations) annotation.label = 'KEEP-SELECTED'
    annotations.push(
      { label: 'REMOVE', placementIds: remove },
      { label: pinnedOnly ? 'KEEP-SELECTED' : 'KEEP', placementIds: pinnedSelection },
      { label: 'KEEP', placementIds: keep },
    )
    const { messages } = this.readAsk(store, {
      sessionId, prompt: this.summaryPrompt(effectiveInstruction, pinnedOnly), map: { mode: 'compact', annotations },
    }, this.getLastModelSelection(sessionId) ?? { provider: 'unknown', model: 'unknown' })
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
    // Client hints only restrict this call. Route switches must immediately lift old restrictions.
    if (this.isExternalSession(sessionId) || hint?.isAcp || hint?.mode === 'external') {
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
        for (const childId of effectiveChildren(node)) {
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
    return store.planRemoveRange(placementIds, { respectPinned: options?.respectPinned ?? this.deleteSkipsPinned })
  }

  /** O(P) sibling lookup shared by full views, chat windows and on-demand detail reads. */
  private createBranchOptions(graph: ContextWorkspaceGraph): (
    parentId: string | null,
    activeId?: string,
  ) => WorkspaceNodeView['siblings'] {
    const allSiblingsByParent = indexSiblings(graph)
    const branchTips = indexBranchTips(graph)
    return (parentId: string | null, activeId?: string): WorkspaceNodeView['siblings'] => {
      const sibs = allSiblingsByParent.get(parentId)
      if (!sibs?.length) return undefined
      return {
        parentId,
        activeIndex: activeId === undefined ? -1 : sibs.findIndex(p => p.id === activeId),
        total: sibs.length,
        items: sibs.map((s) => ({
          id: s.id,
          nodeId: s.nodeId,
          ...(s.label !== undefined ? { label: s.label } : {}),
          title: graph.nodes[s.nodeId]?.title ?? s.nodeId,
          tipPlacementId: branchTips.get(s.id)?.id ?? s.id,
        })),
      }
    }
  }

  /** Count external branch tips once per snapshot (independent of the body reads). */
  private computeBranchCounts(graph: ContextWorkspaceGraph): Map<string, number> {
    const branchCounts = new Map<string, number>()
    if (graph.activeCursor.kind === 'placement') {
      const active = new Set<string>()
      let id: string | null = graph.activeCursor.placementId
      while (id && !active.has(id)) {
        active.add(id)
        id = graph.placements[id]?.parentId ?? null
      }
      const parents = new Set(Object.values(graph.placements).map(p => p.parentId))
      for (const leaf of Object.values(graph.placements)) {
        if (parents.has(leaf.id) || active.has(leaf.id)) continue
        let fork = leaf.parentId
        while (fork && !active.has(fork)) fork = graph.placements[fork]?.parentId ?? null
        if (fork) branchCounts.set(fork, (branchCounts.get(fork) ?? 0) + 1)
      }
    }
    return branchCounts
  }

  /** Index materialized token/effective-text facts by node (and top-level placement occurrence). */
  private buildActiveTokenIndex(mat: MaterializedContext): {
    activeByNode: Map<string, ActiveNodeTokenInfo>
    activeByPlacementNode: Map<string, ActiveNodeTokenInfo>
  } {
    const activeByNode = new Map<string, ActiveNodeTokenInfo>()
    const activeByPlacementNode = new Map<string, ActiveNodeTokenInfo>()
    for (const item of mat.items) {
      const effectiveText =
        item.kind === 'tool-exchange'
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
    return { activeByNode, activeByPlacementNode }
  }

  /**
   * Build the recursive node view mapper shared by `view=chat`, `view=full` and the detail route.
   * `slim` only applies to the windowed chat projection: tools keep folded metadata (empty
   * text placeholders) and frozen direct children keep an order-preserving light shell
   * without serializing their bodies.
   */
  private createNodeViewBuilder(input: {
    store: ContextWorkspaceStore
    graph: ContextWorkspaceGraph
    projection: 'full' | 'chat'
    activeByNode: Map<string, ActiveNodeTokenInfo>
    activeByPlacementNode: Map<string, ActiveNodeTokenInfo>
    branchOptions: (parentId: string | null, activeId?: string) => WorkspaceNodeView['siblings']
    branchCounts: Map<string, number>
  }): (
    nodeId: string,
    opts?: NodeViewBuildOptions,
    visited?: Set<string>,
  ) => WorkspaceNodeView {
    const { store, graph, projection, activeByNode, activeByPlacementNode, branchOptions, branchCounts } = input
    const overlay = store.getProjectionOverlay()
    const formatToolCallView = (
      c: ToolCallEntry,
    ): NonNullable<WorkspaceNodeView['body']['toolPair']>['call'] => {
      const resolved = resolveToolCallProjection(c, overlay)
      const rawTokens = estimateTokens(c.arguments)
      const effectiveTokens = estimateTokens(resolved.text)
      const overlayEntry = overlay.get(resolved.overlayKey)
      let projectionView: ToolResultProjectionView | undefined
      if (resolved.source === 'overlay') {
        projectionView = {
          source: 'overlay',
          text: resolved.text,
          overlayKey: resolved.overlayKey,
          ...(resolved.rule !== undefined ? { rule: resolved.rule } : {}),
          ...(resolved.policyVersion !== undefined ? { policyVersion: resolved.policyVersion } : {}),
          projectedTokens: effectiveTokens,
          rawTokens,
          ...(resolved.updatedAt !== undefined ? { updatedAt: resolved.updatedAt } : {}),
        }
      } else if (overlayEntry && overlayEntry.state === 'expanded') {
        projectionView = {
          source: 'expanded',
          text: overlayEntry.text,
          overlayKey: overlayEntry.key,
          rule: overlayEntry.rule,
          policyVersion: overlayEntry.policyVersion,
          projectedTokens: estimateTokens(overlayEntry.text),
          rawTokens,
          updatedAt: overlayEntry.updatedAt,
        }
      }
      return {
        callId: c.callId,
        name: c.name,
        arguments: c.arguments,
        ...(projectionView !== undefined ? { rawEstimatedTokens: rawTokens, projection: projectionView } : {}),
      }
    }
    const formatToolResultView = (
      r: ToolResultEntry,
      fallbackName: string,
    ): NonNullable<WorkspaceNodeView['body']['toolPair']>['result'] => {
      const resolved = resolveToolResultProjection(r, overlay)
      const rawTokens = estimateTokens(r.content)
      const effectiveTokens = estimateTokens(resolved.text)
      const externalArchive = detectExternalArchiveMarker(r.content)
      const overlayEntry = overlay.get(resolved.overlayKey)
      let projectionView: ToolResultProjectionView | undefined
      if (resolved.source === 'explicit') {
        projectionView = {
          source: 'explicit',
          text: resolved.text,
          overlayKey: resolved.overlayKey,
          ...(resolved.rule !== undefined ? { rule: resolved.rule } : {}),
          ...(resolved.policyVersion !== undefined ? { policyVersion: resolved.policyVersion } : {}),
          projectedTokens: effectiveTokens,
          rawTokens,
          ...(resolved.updatedAt !== undefined ? { updatedAt: resolved.updatedAt } : {}),
        }
      } else if (resolved.source === 'overlay') {
        projectionView = {
          source: 'overlay',
          text: resolved.text,
          overlayKey: resolved.overlayKey,
          ...(resolved.rule !== undefined ? { rule: resolved.rule } : {}),
          ...(resolved.policyVersion !== undefined ? { policyVersion: resolved.policyVersion } : {}),
          projectedTokens: effectiveTokens,
          rawTokens,
          ...(resolved.updatedAt !== undefined ? { updatedAt: resolved.updatedAt } : {}),
        }
      } else if (overlayEntry && overlayEntry.state === 'expanded') {
        projectionView = {
          source: 'expanded',
          text: overlayEntry.text,
          overlayKey: overlayEntry.key,
          rule: overlayEntry.rule,
          policyVersion: overlayEntry.policyVersion,
          projectedTokens: estimateTokens(overlayEntry.text),
          rawTokens,
          updatedAt: overlayEntry.updatedAt,
        }
      }
      return {
        callId: r.callId,
        name: r.name || fallbackName || 'tool',
        content: r.content,
        ...(r.isError ? { isError: true } : {}),
        ...(r.pruned ? { pruned: true } : {}),
        estimatedTokens: effectiveTokens,
        ...(projectionView !== undefined ? { rawEstimatedTokens: rawTokens, projection: projectionView } : {}),
        ...(externalArchive ? { externalArchive: true } : {}),
      }
    }
    const formatBody = (nodeId: string, loaded: LoadedNodeContent | undefined) => {
      const node = graph.nodes[nodeId]
      if (node?.kind === 'tool-pair' && loaded?.toolPair) {
        const pair = loaded.toolPair
        return {
          toolPair: {
            call: formatToolCallView(pair.call),
            result: formatToolResultView(pair.result, pair.call.name),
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
            calls: ex.calls.map((c) => formatToolCallView(c)),
            results: ex.results.map((r) => formatToolResultView(r, callNameById.get(r.callId) ?? 'tool')),
          },
        }
      }
      return {
        text: loaded?.text ?? node?.inlineText ?? '',
        ...(node?.reasoning ? { reasoning: node.reasoning } : {}),
      }
    }
    /**
     * Token figures must match the legacy full view even for frozen subtrees, which are absent
     * from the active materialization. This walks the same body-based estimation as the full
     * builder and returns both the node token total and its own frozen-token total.
     */
    const computeNodeTokenInfo = (
      nodeId: string,
      placementId: string | undefined,
      visited: Set<string>,
    ): { estimatedTokens: number; frozenTokens: number } => {
      const node = graph.nodes[nodeId]
      if (!node) return { estimatedTokens: 0, frozenTokens: 0 }
      const localVisited = new Set(visited)
      localVisited.add(nodeId)
      if (node.kind === 'container') {
        const frozen = new Set(node.compression?.frozenSlotIds)
        let estimatedTokens = 0
        let frozenTokens = 0
        const childIds = node.children ?? []
        for (let idx = 0; idx < childIds.length; idx += 1) {
          const cid = childIds[idx]
          if (!cid || !graph.nodes[cid] || localVisited.has(cid)) continue
          const child = computeNodeTokenInfo(cid, placementId, localVisited)
          const slotId = node.childSlotIds?.[idx]
          if (slotId !== undefined && frozen.has(slotId)) frozenTokens += child.estimatedTokens
          else estimatedTokens += child.estimatedTokens
        }
        return { estimatedTokens, frozenTokens }
      }
      const activeInfo = (placementId ? activeByPlacementNode.get(`${placementId}::${nodeId}`) : undefined)
        ?? activeByNode.get(nodeId)
      let estimatedTokens = activeInfo?.tokens ?? 0
      if (estimatedTokens === 0) {
        const loaded = store.getNodeBody(nodeId)
        if (node.kind === 'tool-pair' && loaded?.toolPair) {
          const pair = loaded.toolPair
          const resolvedCall = resolveToolCallProjection(pair.call, overlay)
          const resolved = resolveToolResultProjection(pair.result, overlay)
          estimatedTokens = estimateTokens(`${pair.call.name}:${resolvedCall.text}\n${resolved.text}`)
        } else {
          const rawText = loaded?.text ?? node.inlineText ?? ''
          if (rawText) estimatedTokens = estimateTokens(rawText)
        }
      }
      return { estimatedTokens, frozenTokens: 0 }
    }
    const toolBodyTextChars = (body: WorkspaceNodeView['body']): number => {
      let chars = 0
      if (body.toolPair) {
        chars += body.toolPair.call.arguments.length + body.toolPair.result.content.length
      } else if (body.toolExchange) {
        chars += (body.toolExchange.assistantText?.length ?? 0)
        chars += (body.toolExchange.reasoning?.length ?? 0)
        for (const call of body.toolExchange.calls) chars += call.arguments.length
        for (const result of body.toolExchange.results) chars += result.content.length
      }
      return chars
    }

    const buildNodeView = (
      nodeId: string,
      opts: NodeViewBuildOptions = {},
      visited = new Set<string>(),
    ): WorkspaceNodeView => {
      const node = graph.nodes[nodeId]!
      const nextVisited = new Set(visited)
      nextVisited.add(nodeId)
      const slim = opts.slim === true

      if (opts.frozenShell) {
        // Frozen direct child: keep order/slot identity but no body. Token figures match the
        // legacy full view so the container's frozenTokens/summary totals do not collapse to 0.
        const tokens = computeNodeTokenInfo(nodeId, opts.placementId, visited)
        return {
          ...(opts.slotId !== undefined ? { slotId: opts.slotId } : {}),
          nodeId: node.id,
          kind: node.kind,
          title: node.title,
          ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
          pinned: Boolean(node.pinned),
          omitted: Boolean(opts.omitted),
          ...(node.origin !== undefined ? { origin: node.origin } : {}),
          ...(node.autoGroup !== undefined ? { autoGroup: node.autoGroup } : {}),
          ...(node.compression ? { compression: node.compression, frozenTokens: tokens.frozenTokens } : {}),
          updatedAt: node.updatedAt,
          estimatedTokens: tokens.estimatedTokens,
          body: {},
        }
      }

      const loaded = store.getNodeBody(nodeId)
      const activeInfo =
        (opts.placementId ? activeByPlacementNode.get(`${opts.placementId}::${nodeId}`) : undefined)
        ?? activeByNode.get(nodeId)

      let frozenTokens = 0
      let children: WorkspaceNodeView[] | undefined
      let estimatedTokens = activeInfo?.tokens ?? 0

      if (node.kind === 'container') {
        children = []
        const frozen = new Set(node.compression?.frozenSlotIds)
        let sumTokens = 0
        const childIds = node.children ?? []
        for (let idx = 0; idx < childIds.length; idx += 1) {
          const cid = childIds[idx]!
          if (!graph.nodes[cid] || nextVisited.has(cid)) continue
          const childSlotId = node.childSlotIds?.[idx]
          const frozenChild = childSlotId !== undefined && frozen.has(childSlotId)
          const childView = buildNodeView(
            cid,
            {
              ...(opts.placementId !== undefined ? { placementId: opts.placementId } : {}),
              ...(childSlotId !== undefined ? { slotId: childSlotId } : {}),
              ...(opts.omitted ? { omitted: true } : {}),
              ...(slim ? { slim: true } : {}),
              ...(slim && frozenChild ? { frozenShell: true } : {}),
            },
            nextVisited,
          )
          // Strip top-level placementId from nested container children so only top-level occurrence carries placementId
          const { placementId: _childPid, siblings: _childSibs, ...nestedChild } = childView
          children.push(nestedChild)
          if (childSlotId && frozen.has(childSlotId)) frozenTokens += childView.estimatedTokens
          else sumTokens += childView.estimatedTokens
        }
        estimatedTokens = sumTokens
      } else if (estimatedTokens === 0) {
        if (node.kind === 'tool-pair' && loaded?.toolPair) {
          const pair = loaded.toolPair
          const resolvedCall = resolveToolCallProjection(pair.call, overlay)
          const resolved = resolveToolResultProjection(pair.result, overlay)
          estimatedTokens = estimateTokens(`${pair.call.name}:${resolvedCall.text}\n${resolved.text}`)
        } else {
          const rawText = opts.effectiveTextOverride ?? loaded?.text ?? node.inlineText ?? ''
          if (rawText) estimatedTokens = estimateTokens(rawText)
        }
      }

      const bodyFilePath = node.bodyFile ? join(store.dir, node.bodyFile) : undefined

      let siblings: WorkspaceNodeView['siblings']
      if (opts.placementId) {
        siblings = branchOptions(graph.placements[opts.placementId]!.parentId, opts.placementId)
      }

      const effectiveText =
        opts.effectiveTextOverride
        ?? activeInfo?.effectiveText
        ?? (node.kind !== 'container' && node.kind !== 'tool-exchange' && node.kind !== 'tool-pair'
          ? (loaded?.text ?? node.inlineText ?? '')
          : undefined)

      const view: WorkspaceNodeView = {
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
          return validToolMeta !== undefined ? { toolMeta: projection === 'chat' ? chatToolMeta(validToolMeta) : validToolMeta } : {}
        })(),
        ...(effectiveText !== undefined && (projection === 'full' || effectiveText !== loaded?.text) ? { effectiveText } : {}),
        updatedAt: node.updatedAt,
        estimatedTokens,
        ...(activeInfo?.signatureStripped ? { signatureStripped: true } : {}),
        ...(siblings !== undefined ? { siblings } : {}),
        ...(children !== undefined ? { children, affectedBranchCount: opts.placementId ? branchCounts.get(opts.placementId) ?? 0 : 0 } : {}),
        ...(node.compression ? { compression: node.compression, frozenTokens } : {}),
        body: formatBody(node.id, loaded),
      }

      if (slim && (node.kind === 'tool-pair' || node.kind === 'tool-exchange')) {
        // Only large tool payloads are deferred; small tools keep the exact first-screen shape.
        // Length checks are cheap and short-circuit before serializing rich blocks/metadata.
        let payloadChars = toolBodyTextChars(view.body)
        if (payloadChars <= CHAT_DEFER_TOOL_CHARS) {
          if (node.contentBlocks !== undefined) payloadChars += JSON.stringify(node.contentBlocks).length
          if (payloadChars <= CHAT_DEFER_TOOL_CHARS && node.toolMeta !== undefined) {
            payloadChars += JSON.stringify(node.toolMeta).length
          }
        }
        if (payloadChars > CHAT_DEFER_TOOL_CHARS) {
          const { contentBlocks, toolMeta, effectiveText, ...rest } = view
          // Native folded cards use the call arguments for their subtitle. Assistant text in an
          // exchange is visible independently of the tool disclosure and must stay on screen.
          const pair = view.body.toolPair
          const exchange = view.body.toolExchange
          if (pair) return { ...rest, deferred: 'tool', body: { toolPair: {
            call: previewToolCall(pair.call), result: { ...pair.result, content: '' },
          } } }
          if (exchange) return { ...rest, deferred: 'tool', body: { toolExchange: {
            ...exchange,
            calls: exchange.calls.map(previewToolCall),
            results: exchange.results.map(result => ({ ...result, content: '' })),
          } } }
        }
      }

      if (slim && node.kind === 'container' && node.compression) {
        return { ...view, deferred: 'frozen' }
      }
      return view
    }
    return buildNodeView
  }

  /**
   * Light top-level chain directory for chat windows: no children recursion and no body
   * reads except a truncated user/assistant preview (identity for rail/selection/anchors).
   */
  private buildChainDirectory(
    graph: ContextWorkspaceGraph,
    store: ContextWorkspaceStore,
    plan: readonly ChainPlanEntry[],
    activeByNode: Map<string, ActiveNodeTokenInfo>,
    activeByPlacementNode: Map<string, ActiveNodeTokenInfo>,
    branchOptions: (parentId: string | null, activeId?: string) => WorkspaceNodeView['siblings'],
  ): WorkspaceNodeView[] {
    const activeTokens = (nodeId: string, placementId?: string): number => {
      const node = graph.nodes[nodeId]
      if (!node) return 0
      if (node.kind === 'container') {
        const frozen = new Set(node.compression?.frozenSlotIds)
        let sum = 0
        const childIds = node.children ?? []
        for (let idx = 0; idx < childIds.length; idx += 1) {
          const cid = childIds[idx]
          if (!cid || !graph.nodes[cid]) continue
          const slotId = node.childSlotIds?.[idx]
          if (slotId !== undefined && frozen.has(slotId)) continue
          sum += activeTokens(cid, placementId)
        }
        return sum
      }
      const info = placementId ? activeByPlacementNode.get(`${placementId}::${nodeId}`) : undefined
      return (info ?? activeByNode.get(nodeId))?.tokens ?? 0
    }
    return plan.map((entry) => {
      const node = graph.nodes[entry.nodeId]!
      const activeInfo = entry.placementId
        ? activeByPlacementNode.get(`${entry.placementId}::${node.id}`) ?? activeByNode.get(node.id)
        : activeByNode.get(node.id)
      let estimatedTokens = activeTokens(node.id, entry.placementId)
      if (node.kind !== 'container' && estimatedTokens === 0 && activeInfo === undefined) {
        // Only omitted / un-materialized top-level entries reach this fallback; matches the full view's token.
        const loaded = store.getNodeBody(node.id)
        if (node.kind === 'tool-pair' && loaded?.toolPair) {
          const pair = loaded.toolPair
          const resolved = resolveToolResultProjection(pair.result, store.getProjectionOverlay())
          estimatedTokens = estimateTokens(`${pair.call.name}:${pair.call.arguments}\n${resolved.text}`)
        } else {
          const rawText = loaded?.text ?? node.inlineText ?? ''
          if (rawText) estimatedTokens = estimateTokens(rawText)
        }
      }
      let body: WorkspaceNodeView['body'] = {}
      if (node.kind === 'user' || node.kind === 'assistant') {
        const loaded = node.bodyFile ? store.getNodeBody(node.id) : undefined
        const raw = loaded?.text ?? node.inlineText ?? ''
        if (raw) {
          body = {
            text: raw.length > CHAT_DIRECTORY_PREVIEW_CHARS
              ? `${raw.slice(0, CHAT_DIRECTORY_PREVIEW_CHARS)}…`
              : raw,
          }
        }
      }
      const siblings = entry.placementId
        ? branchOptions(graph.placements[entry.placementId]!.parentId, entry.placementId)
        : undefined
      return {
        ...(entry.placementId !== undefined ? { placementId: entry.placementId } : {}),
        ...(entry.sliceIndex !== undefined ? { sliceIndex: entry.sliceIndex } : {}),
        ...(entry.slotId !== undefined ? { slotId: entry.slotId } : {}),
        ...(entry.implicit ? { implicit: true } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
        pinned: Boolean(node.pinned),
        omitted: Boolean(entry.omitted),
        ...(node.managed !== undefined ? { managed: node.managed } : {}),
        ...(node.model !== undefined ? { model: node.model } : {}),
        ...(node.origin !== undefined ? { origin: node.origin } : {}),
        ...(siblings !== undefined ? { siblings } : {}),
        ...(node.compression ? { compression: node.compression } : {}),
        ...(activeInfo?.signatureStripped ? { signatureStripped: true } : {}),
        updatedAt: node.updatedAt,
        estimatedTokens,
        body,
      }
    })
  }

  /** Resolve the chat window range over the full top-level chain plan. */
  private resolveChatWindowRange(
    plan: readonly ChainPlanEntry[],
    query: ChatWindowQuery,
  ): { start: number; end: number } {
    const total = plan.length
    const size = Math.max(1, Math.min(MAX_CHAT_WINDOW_SIZE, Math.trunc(query.size)))
    const indexOfAnchor = (id: string | undefined): number => {
      if (!id) return -1
      const byPlacement = plan.findIndex(e => e.placementId === id)
      if (byPlacement >= 0) return byPlacement
      // Implicit runtime node (no placementId) may be used as an anchor by paging clients.
      return plan.findIndex(e => e.placementId === undefined && e.nodeId === id && e.implicit === true)
    }
    const anchorIdx = indexOfAnchor(query.anchorPlacementId)
    const beforeIdx = indexOfAnchor(query.beforePlacementId)
    const afterIdx = indexOfAnchor(query.afterPlacementId)
    if (query.anchorPlacementId && anchorIdx >= 0) {
      let start = anchorIdx - Math.floor(size / 2)
      start = Math.max(0, Math.min(start, total - size))
      return { start, end: Math.min(total, start + size) }
    }
    if (query.beforePlacementId && beforeIdx >= 0) {
      return { start: Math.max(0, beforeIdx - size), end: Math.min(beforeIdx, total) }
    }
    if (query.afterPlacementId && afterIdx >= 0) {
      const start = afterIdx + 1
      return { start, end: Math.min(total, start + size) }
    }
    return { start: Math.max(0, total - size), end: total }
  }

  /** Build the top-level chain plan (including the implicit runtime entry) without reading bodies. */
  private buildChainPlan(
    graph: ContextWorkspaceGraph,
    compiledView: CompiledActiveView,
    implicitRuntime: {
      effectiveText: string
      leadingSystemNodeId?: string
      leadingSystemPlacementId?: string
    } | undefined,
  ): ChainPlanEntry[] {
    const plan: ChainPlanEntry[] = []
    for (const entry of compiledView.entries) {
      if (entry.kind === 'placement') {
        if (!graph.nodes[entry.nodeId]) continue
        const p = graph.placements[entry.placementId]
        plan.push({
          nodeId: entry.nodeId,
          placementId: entry.placementId,
          ...(entry.slotId !== undefined
            ? { slotId: entry.slotId }
            : p?.slotId !== undefined
              ? { slotId: p.slotId }
              : {}),
          ...(p ? { omitted: Boolean(p.omitted) } : {}),
        })
        continue
      }
      if (entry.kind === 'slice-item') {
        if (!graph.nodes[entry.nodeId]) continue
        plan.push({
          nodeId: entry.nodeId,
          sliceIndex: entry.index,
          ...(entry.slotId !== undefined ? { slotId: entry.slotId } : {}),
        })
      }
    }
    if (implicitRuntime && graph.nodes[RUNTIME_NODE_ID]) {
      let insertChainIdx = 0
      if (implicitRuntime.leadingSystemPlacementId !== undefined) {
        const ownerIdx = plan.findIndex((c) => c.placementId === implicitRuntime.leadingSystemPlacementId)
        if (ownerIdx >= 0) insertChainIdx = ownerIdx + 1
      } else if (implicitRuntime.leadingSystemNodeId !== undefined) {
        const ownerIdx = plan.findIndex(
          (c) => !c.omitted && graphNodeContains(graph, c.nodeId, implicitRuntime.leadingSystemNodeId!),
        )
        if (ownerIdx >= 0) insertChainIdx = ownerIdx + 1
      }
      plan.splice(insertChainIdx, 0, {
        nodeId: RUNTIME_NODE_ID,
        implicit: true,
        effectiveTextOverride: implicitRuntime.effectiveText,
      })
    }
    return plan
  }

  /**
   * On-demand full detail for one top-level placement. A revision mismatch is reported so
   * the client can refresh before retrying; the node keeps its top-level placementId/siblings
   * and carries recursive children with full bodies/contentBlocks/toolMeta.
   */
  getPlacementDetail(sessionId: string, placementId: string, expectedRevision: number):
    | { ok: true; sessionId: string; revision: number; node: WorkspaceNodeView }
    | {
      ok: false
      code: 'WORKSPACE_NOT_INITIALIZED' | 'PLACEMENT_NOT_FOUND' | 'REVISION_MISMATCH'
      error: string
      revision: number
    } {
    assertValidSessionId(sessionId)
    if (!this.hasWorkspace(sessionId)) {
      return { ok: false, code: 'WORKSPACE_NOT_INITIALIZED', error: 'Workspace not initialized', revision: 0 }
    }
    const store = this.getStore(sessionId)
    return store.runInReadSnapshot(() => {
      const graph = store.getGraph()
      const revision = graph.revision ?? 0
      if (revision !== expectedRevision) {
        return {
          ok: false,
          code: 'REVISION_MISMATCH',
          error: `Revision mismatch: requested ${expectedRevision}, current ${revision}`,
          revision,
        }
      }
      const placement = graph.placements[placementId]
      if (!placement || !graph.nodes[placement.nodeId]) {
        return {
          ok: false,
          code: 'PLACEMENT_NOT_FOUND',
          error: `Placement "${placementId}" not found`,
          revision,
        }
      }
      const branchOptions = this.createBranchOptions(graph)
      const branchCounts = this.computeBranchCounts(graph)
      const lastModel = this.getLastModelSelection(sessionId)
      const { mat } = this.buildEffectiveMaterialization(
        store,
        lastModel ? { fallbackModel: lastModel } : undefined,
      )
      const { activeByNode, activeByPlacementNode } = this.buildActiveTokenIndex(mat)
      const buildNodeView = this.createNodeViewBuilder({
        store,
        graph,
        projection: 'full',
        activeByNode,
        activeByPlacementNode,
        branchOptions,
        branchCounts,
      })
      const node = buildNodeView(placement.nodeId, {
        placementId,
        ...(placement.slotId !== undefined ? { slotId: placement.slotId } : {}),
        omitted: Boolean(placement.omitted),
      })
      return { ok: true, sessionId, revision, node }
    })
  }

  getWorkspaceViewState(sessionId: string, hint?: WorkspaceSessionHint, projection: 'full' | 'chat' = 'full', chatWindowQuery?: ChatWindowQuery): {
    sessionId: string
    exists: boolean
    revision: number
    injectionNotices?: InjectionNotice[]
    recentCommits: CommitReceipt[]
    capabilities: SessionCapabilities
    workspaceDir: string
    graph?: ContextWorkspaceGraph
    activeCursor?: ContextCursor
    budget?: {
      hasUnsentSummary?: boolean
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
    deleteSkipsPinned?: boolean
    continuations?: WorkspaceNodeView['siblings']
    chain: Array<WorkspaceNodeView>
    chatWindow?: ChatWindowView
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
    const branchOptions = this.createBranchOptions(graph)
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
    let messageCount = 0
    let hasUnsentSummary = false
    for (const item of mat.items) {
      messageCount += item.messages.length
      if (item.kind === 'summary' && item.messages.length && messageCount > kvCache.reusableMessages) hasUnsentSummary = true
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

    const { activeByNode, activeByPlacementNode } = this.buildActiveTokenIndex(mat)

    const branchCounts = this.computeBranchCounts(graph)
    const buildNodeView = this.createNodeViewBuilder({
      store,
      graph,
      projection,
      activeByNode,
      activeByPlacementNode,
      branchOptions,
      branchCounts,
    })

    const chainPlan = this.buildChainPlan(graph, compiledView, implicitRuntime)
    const chain: WorkspaceNodeView[] = []
    let chatWindow: ChatWindowView | undefined
    const buildPlanNode = (entry: ChainPlanEntry, slim: boolean): WorkspaceNodeView => buildNodeView(entry.nodeId, {
      ...(entry.placementId !== undefined ? { placementId: entry.placementId } : {}),
      ...(entry.sliceIndex !== undefined ? { sliceIndex: entry.sliceIndex } : {}),
      ...(entry.slotId !== undefined ? { slotId: entry.slotId } : {}),
      ...(entry.omitted ? { omitted: true } : {}),
      ...(entry.implicit ? { implicit: true } : {}),
      ...(entry.effectiveTextOverride !== undefined ? { effectiveTextOverride: entry.effectiveTextOverride } : {}),
      ...(slim ? { slim: true } : {}),
    })
    // Placement anchors only make sense for placement cursors; slice/empty keep the legacy response.
    const windowEnabled = projection === 'chat'
      && chatWindowQuery !== undefined
      && graph.activeCursor.kind === 'placement'
    if (windowEnabled && chatWindowQuery) {
      const { start, end } = this.resolveChatWindowRange(chainPlan, chatWindowQuery)
      chain.push(...chainPlan.slice(start, end).map(entry => buildPlanNode(entry, true)))
      chatWindow = {
        start,
        end,
        total: chainPlan.length,
        directory: this.buildChainDirectory(
          graph,
          store,
          chainPlan,
          activeByNode,
          activeByPlacementNode,
          branchOptions,
        ),
      }
    } else {
      chain.push(...chainPlan.map(entry => buildPlanNode(entry, false)))
    }

    const slices = projection === 'chat' ? [] : Object.values(graph.slices).map((s) => ({
      id: s.id,
      title: s.title,
      nodeIds: s.nodeIds,
      active: graph.activeCursor.kind === 'slice' && graph.activeCursor.sliceId === s.id,
    }))

    const allNodes = projection === 'chat' ? [] : Object.values(graph.nodes)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((n) => ({
        id: n.id,
        kind: n.kind,
        title: n.title,
        pinned: Boolean(n.pinned),
      }))

    // Deleting a whole suffix can leave the cursor at a fork with no active child.
    const continuations = graph.activeCursor.kind === 'slice' ? undefined
      : branchOptions(graph.activeCursor.kind === 'placement' ? graph.activeCursor.placementId : null)
    const rawProjection = this.buildRawProjection(sessionId, store, graph, compiledView)
    const notices = this.notices.get(store)

    return {
      sessionId,
      exists: true,
      injectionNotices: notices && (!notices.anchor || rawProjection.ownedMessageIds.includes(notices.anchor)) ? notices.items : [],
      deleteSkipsPinned: this.deleteSkipsPinned,
      ...(continuations ? { continuations } : {}),
      revision: graph.revision ?? 0,
      recentCommits,
      capabilities,
      workspaceDir: store.dir,
      ...(projection === 'chat' ? { activeCursor: graph.activeCursor } : { graph }),
      budget: {
        totalTokens: mat.totalEstimatedTokens,
        byCategory,
        hasUnsentSummary,
        kvCache,
      },
      chain,
      ...(chatWindow ? { chatWindow } : {}),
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

  setToolResultProjectionState(input: {
    sessionId: string
    nodeId?: string
    callId: string
    side?: 'result' | 'call'
    action: 'expand' | 'project' | 'clear-explicit'
    overlayKey?: string
    placementId?: string
    ownerPlacementId?: string
    childPath?: string[]
  }): { changed: boolean; source: 'overlay' | 'explicit' | 'none' } {
    const store = this.getStore(input.sessionId)
    const body = input.nodeId ? store.getNodeBody(input.nodeId) : undefined
    const targetCall = body?.toolPair?.call.callId === input.callId
      ? body.toolPair.call
      : body?.toolExchange?.calls.find((c) => c.callId === input.callId)
    if (input.side === 'call') {
      const nextState: AutoProjectionState = input.action === 'expand' ? 'expanded' : 'projected'
      const updated = input.overlayKey
        ? store.setToolResultOverlayState(input.overlayKey, nextState)
        : targetCall !== undefined
          ? store.setToolCallOverlayStateForCall(input.callId, targetCall.arguments, nextState)
          : undefined
      if (updated && input.action === 'expand') {
        this.compressionTelemetry.record({
          kind: 'human_expand',
          timestamp: Date.now(),
          sessionId: input.sessionId,
          callId: input.callId,
          ...(input.nodeId !== undefined ? { nodeId: input.nodeId } : {}),
          side: 'call',
          ...(targetCall?.name !== undefined ? { toolName: targetCall.name } : {}),
          rule: updated.rule,
          policyVersion: updated.policyVersion,
          ...(targetCall?.arguments !== undefined ? { rawTokens: estimateTokens(targetCall.arguments) } : {}),
          projectedTokens: estimateTokens(updated.text),
        })
      }
      return { changed: updated !== undefined, source: updated !== undefined ? 'overlay' : 'none' }
    }
    const targetResult = body?.toolPair?.result.callId === input.callId
      ? body.toolPair.result
      : body?.toolExchange?.results.find((r) => r.callId === input.callId)

    if (input.action === 'clear-explicit' || (input.action === 'expand' && targetResult?.projection !== undefined)) {
      if (!input.nodeId || !targetResult || targetResult.projection === undefined) {
        return { changed: false, source: 'none' }
      }
      const prevProj = targetResult.projection
      store.applyOp({
        type: 'tool.rewriteResult',
        nodeId: input.nodeId,
        callId: input.callId,
        projection: null,
        pruned: false,
        ...(input.placementId !== undefined ? { placementId: input.placementId } : {}),
        ...(input.ownerPlacementId !== undefined ? { ownerPlacementId: input.ownerPlacementId } : {}),
        ...(input.childPath !== undefined ? { childPath: input.childPath } : {}),
      })
      if (input.action === 'expand') {
        this.compressionTelemetry.record({
          kind: 'human_expand',
          timestamp: Date.now(),
          sessionId: input.sessionId,
          callId: input.callId,
          nodeId: input.nodeId,
          side: 'result',
          ...(targetCall?.name !== undefined ? { toolName: targetCall.name } : {}),
          ...(prevProj.rule !== undefined ? { rule: prevProj.rule } : {}),
          ...(prevProj.policyVersion !== undefined ? { policyVersion: prevProj.policyVersion } : {}),
          rawTokens: estimateTokens(targetResult.content),
          projectedTokens: estimateTokens(prevProj.text),
        })
      }
      return { changed: true, source: 'explicit' }
    }

    const nextState: AutoProjectionState = input.action === 'expand' ? 'expanded' : 'projected'
    const updated = input.overlayKey
      ? store.setToolResultOverlayState(input.overlayKey, nextState)
      : targetResult !== undefined
        ? store.setToolResultOverlayStateForResult(input.callId, targetResult.content, nextState)
        : undefined
    if (updated && input.action === 'expand') {
      this.compressionTelemetry.record({
        kind: 'human_expand',
        timestamp: Date.now(),
        sessionId: input.sessionId,
        callId: input.callId,
        ...(input.nodeId !== undefined ? { nodeId: input.nodeId } : {}),
        side: 'result',
        ...(targetCall?.name !== undefined ? { toolName: targetCall.name } : {}),
        rule: updated.rule,
        policyVersion: updated.policyVersion,
        ...(targetResult?.content !== undefined ? { rawTokens: estimateTokens(targetResult.content) } : {}),
        projectedTokens: estimateTokens(updated.text),
      })
    }
    return { changed: updated !== undefined, source: updated !== undefined ? 'overlay' : 'none' }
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
        store.runInReadSnapshot(() => {
        const graph = store.getGraph()
        const branchTips = indexBranchTips(graph)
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
            tipPlacementId: branchTips.get(p.id)?.id ?? p.id,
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
      deleteSkipsPinned: this.deleteSkipsPinned,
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
  deleteSkipsPinned: boolean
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
  frozen?: boolean
  childSlotPath?: string[]
  onActivePath?: boolean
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
  frozen?: boolean
  childSlotPath?: string[]
  onActivePath?: boolean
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


export interface SummarizeTargetInput {
  expectedRevision?: number
  ownerPlacementId?: string
  containerPath?: readonly ChildStepRef[]
  childSteps?: readonly ChildStepRef[]
  placementIds?: readonly string[]
  instruction?: string
}

export type ChainNodeView = WorkspaceNodeView

/** Maximum top-level entries returned by a windowed chat read. Larger requests are clamped. */
export const MAX_CHAT_WINDOW_SIZE = 200
/** Longest user/assistant preview kept in the light chain directory. */
const CHAT_DIRECTORY_PREVIEW_CHARS = 160
/** Tools whose body + rich blocks + display metadata exceed this are served lazily in chat windows. */
const CHAT_DEFER_TOOL_CHARS = 16 * 1024

export interface ChatWindowQuery {
  /** Desired number of top-level chain entries in the window. */
  size: number
  anchorPlacementId?: string
  beforePlacementId?: string
  afterPlacementId?: string
}

export interface ChatWindowView {
  /** Inclusive start index in the full top-level chain. */
  start: number
  /** Exclusive end index in the full top-level chain. */
  end: number
  /** Total top-level chain entries (same indexing as `directory`). */
  total: number
  /** Whole-chain light skeleton: top-level entries only, no big bodies. */
  directory: WorkspaceNodeView[]
}

interface ActiveNodeTokenInfo {
  tokens: number
  signatureStripped?: boolean
  effectiveText?: string
}

interface NodeViewBuildOptions {
  placementId?: string
  sliceIndex?: number
  slotId?: string
  omitted?: boolean
  implicit?: boolean
  effectiveTextOverride?: string
  /** Chat-window slim projection: defer tools and frozen children. */
  slim?: boolean
  /** Emit identity and token counts only, without serializing the frozen subtree. */
  frozenShell?: boolean
}

interface ChainPlanEntry {
  nodeId: string
  placementId?: string
  sliceIndex?: number
  slotId?: string
  omitted?: boolean
  implicit?: boolean
  effectiveTextOverride?: string
}

export interface ToolResultProjectionView {
  source: 'explicit' | 'overlay' | 'expanded'
  text: string
  overlayKey: string
  rule?: string
  policyVersion?: string
  projectedTokens: number
  rawTokens: number
  updatedAt?: number
}

export interface WorkspaceNodeView {
  /** Read projection hint: full content must be fetched through the detail route. */
  deferred?: 'frozen' | 'tool'
  compression?: { summarySlotId: string; frozenSlotIds: string[] }
  frozenTokens?: number
  affectedBranchCount?: number
  placementId?: string
  sliceIndex?: number
  slotId?: string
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
      call: {
        callId: string
        name: string
        arguments: string
        rawEstimatedTokens?: number
        projection?: ToolResultProjectionView
      }
      result: {
        callId: string
        name: string
        content: string
        isError?: boolean
        pruned?: boolean
        estimatedTokens: number
        rawEstimatedTokens?: number
        projection?: ToolResultProjectionView
        externalArchive?: boolean
      }
    }
    toolExchange?: {
      assistantText?: string
      reasoning?: string
      calls: Array<{
        callId: string
        name: string
        arguments: string
        rawEstimatedTokens?: number
        projection?: ToolResultProjectionView
      }>
      results: Array<{
        callId: string
        name: string
        content: string
        isError?: boolean
        pruned?: boolean
        estimatedTokens: number
        rawEstimatedTokens?: number
        projection?: ToolResultProjectionView
        externalArchive?: boolean
      }>
    }
  }
}
