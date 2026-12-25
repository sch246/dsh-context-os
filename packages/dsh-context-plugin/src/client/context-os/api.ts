import type { CompressionSelection } from './InlineCompressEditor.tsx'
/** Browser HTTP & clipboard bridge for ContextOS routes inside ui-chat. */
import type {
  AvailableToolInfo,
  ChainNodeView,
  ContextOsErrorDiagnostics,
  PendingContextJump,
  ReadWorkspaceFileResult,
  RemoveRangePlan,
  SerializedBlock,
  SessionCapabilityHint,
  TraceDetailRecord,
  TraceSummaryItem,
  WorkspaceViewState,
} from './types.ts'

const CLIPBOARD_STORAGE_KEY = 'dsh.context-os.clipboard.v1'
const LEGACY_CLIPBOARD_STORAGE_KEY = 'dsh.contextos.clipboard.v1'
const MODE_PREF_PREFIX = 'dsh.contextos.mode.'
const MARKER_PREFIX = '<!-- DSH_CONTEXT_OS_CLIPBOARD_V1:'
const MARKER_SUFFIX = ' -->'

const VALID_CLIPBOARD_KINDS = new Set<string>([
  'system',
  'runtime-context',
  'context',
  'user',
  'assistant',
  'reasoning',
  'tool-pair',
  'tool-exchange',
  'summary',
  'container',
  'file-ref',
  'note',
])

function isValidSerializedBlock(value: unknown, depth = 0): value is SerializedBlock {
  if (depth > 32 || !value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  if (typeof rec['kind'] !== 'string' || !VALID_CLIPBOARD_KINDS.has(rec['kind'])) return false
  if (typeof rec['title'] !== 'string') return false
  if (rec['children'] !== undefined) {
    if (!Array.isArray(rec['children'])) return false
    if (!rec['children'].every((ch) => isValidSerializedBlock(ch, depth + 1))) return false
  }
  return true
}

function extractValidatedBlocks(parsed: unknown): SerializedBlock[] | null {
  if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((b) => isValidSerializedBlock(b))) {
    return parsed
  }
  if (parsed && typeof parsed === 'object') {
    const rec = parsed as { version?: unknown; blocks?: unknown }
    if (
      rec.version === 1
      && Array.isArray(rec.blocks)
      && rec.blocks.length > 0
      && rec.blocks.every((b) => isValidSerializedBlock(b))
    ) {
      return rec.blocks
    }
  }
  return null
}

interface ClipboardEnvelope {
  readonly version: 1
  readonly copiedAt: number
  readonly plainText: string
  readonly blocks: readonly SerializedBlock[]
}

let inMemoryClipboard: ClipboardEnvelope | null = null

export class ContextOsUnavailableError extends Error {
  constructor(message = 'ContextOS HTTP routes are unavailable') {
    super(message)
    this.name = 'ContextOsUnavailableError'
  }
}

export class ContextOsApiError extends Error {
  readonly status: number
  readonly code: string | undefined
  readonly diagnostics: ContextOsErrorDiagnostics | undefined
  readonly plan: RemoveRangePlan | undefined

  constructor(
    message: string,
    status: number,
    code?: string,
    diagnostics?: ContextOsErrorDiagnostics,
    plan?: RemoveRangePlan,
  ) {
    super(message)
    this.name = 'ContextOsApiError'
    this.status = status
    this.code = code
    this.diagnostics = diagnostics
    this.plan = plan
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  if (res.status === 404) {
    throw new ContextOsUnavailableError(`Route not found: ${url}`)
  }
  const text = await res.text()
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : {}
  } catch {
    throw new ContextOsApiError(`HTTP ${res.status}: ${text.slice(0, 200)}`, res.status)
  }
  if (!res.ok) {
    const errObj = parsed as {
      error?: string
      code?: string
      diagnostics?: ContextOsErrorDiagnostics
      plan?: RemoveRangePlan
    }
    throw new ContextOsApiError(
      errObj.error || `HTTP ${res.status}`,
      res.status,
      typeof errObj.code === 'string' ? errObj.code : undefined,
      errObj.diagnostics && typeof errObj.diagnostics === 'object' ? errObj.diagnostics : undefined,
      errObj.plan && typeof errObj.plan === 'object' ? errObj.plan : undefined,
    )
  }
  return parsed as T
}

export async function generateDraft(
  sessionId: string,
  editor: object,
  signal: AbortSignal,
  options?: { readonly onReasoning?: (delta: string) => void },
): Promise<{ text: string }> {
  if (!options?.onReasoning) {
    return requestJson<{ text: string }>('./api/context-os.generate-draft', {
      method: 'POST', body: JSON.stringify({ sessionId, editor }), signal,
    })
  }
  const response = await fetch('./api/context-os.generate-draft', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
    body: JSON.stringify({ sessionId, editor }),
    signal,
  })
  const data = await readSummaryStream(response, undefined, undefined, options.onReasoning)
  return { text: typeof data.text === 'string' ? data.text : '' }
}

export interface ChatPage {
  readonly anchorPlacementId?: string | undefined
  readonly beforePlacementId?: string
  readonly afterPlacementId?: string
}

export const CHAT_WINDOW_SIZE = 32

function chatParams(page: ChatPage): URLSearchParams {
  const params = new URLSearchParams({ view: 'chat', windowSize: String(CHAT_WINDOW_SIZE) })
  if (page.anchorPlacementId) params.set('anchorPlacementId', page.anchorPlacementId)
  if (page.beforePlacementId) params.set('beforePlacementId', page.beforePlacementId)
  if (page.afterPlacementId) params.set('afterPlacementId', page.afterPlacementId)
  return params
}

export function fetchPlacementDetail(sessionId: string, placementId: string, revision: number) {
  const params = new URLSearchParams({ sessionId, placementId, revision: String(revision) })
  return requestJson<{ sessionId: string; node: ChainNodeView; revision: number }>(`./api/context-os.detail?${params}`)
}

export function fetchWorkspaceState(
  sessionId: string,
  hint?: SessionCapabilityHint,
  signal?: AbortSignal,
  page: ChatPage | null = {},
): Promise<WorkspaceViewState> {
  const params = page ? chatParams(page) : new URLSearchParams({ view: 'chat' })
  params.set('sessionId', sessionId)
  if (hint?.agentPreset) params.set('agentPreset', hint.agentPreset)
  if (hint?.mode) params.set('mode', hint.mode)
  if (hint?.isAcp) params.set('isAcp', '1')
  if (hint?.blank) params.set('blank', '1')
  const open = !hint?.blank && !hint?.isAcp && readSessionDisplayMode(sessionId) !== 'raw'
  return requestJson<WorkspaceViewState>(`./api/context-os.state?${params.toString()}`, {
    ...(open ? { method: 'POST', body: '{}' } : {}),
    ...(signal ? { signal } : {}),
  })
}

export async function applyContextOp(
  sessionId: string,
  op: Record<string, unknown>,
  options?: { readonly expectedRevision?: number; readonly page?: ChatPage },
): Promise<{
  createdId?: string
  removedCount?: number
  skippedPinnedCount?: number
  restoredCount?: number
  missingSourceCount?: number
  state: WorkspaceViewState
}> {
  const res = await requestJson<{
    ok: boolean
    createdId?: string
    removedCount?: number
    skippedPinnedCount?: number
    restoredCount?: number
    missingSourceCount?: number
    state: WorkspaceViewState
  }>(options?.page ? `./api/context-os.op?${chatParams(options.page)}` : './api/context-os.op', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      op,
      ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
    }),
  })
  // Branch switches have a coordinated commit after the closing transition.
  notifyContextChanged(sessionId, options?.page !== undefined)
  return {
    ...(res.createdId !== undefined ? { createdId: res.createdId } : {}),
    ...(res.removedCount !== undefined ? { removedCount: res.removedCount } : {}),
    ...(res.skippedPinnedCount !== undefined ? { skippedPinnedCount: res.skippedPinnedCount } : {}),
    ...(res.restoredCount !== undefined ? { restoredCount: res.restoredCount } : {}),
    ...(res.missingSourceCount !== undefined ? { missingSourceCount: res.missingSourceCount } : {}),
    state: res.state,
  }
}

export async function applyContextOps(
  sessionId: string,
  ops: readonly Record<string, unknown>[],
  options?: { readonly expectedRevision?: number },
): Promise<{
  createdId?: string
  removedCount?: number
  skippedPinnedCount?: number
  restoredCount?: number
  missingSourceCount?: number
  state: WorkspaceViewState
}> {
  const res = await requestJson<{
    ok: boolean
    createdId?: string
    removedCount?: number
    skippedPinnedCount?: number
    restoredCount?: number
    missingSourceCount?: number
    state: WorkspaceViewState
  }>('./api/context-os.op', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      ops,
      ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
    }),
  })
  notifyContextChanged(sessionId)
  return {
    ...(res.createdId !== undefined ? { createdId: res.createdId } : {}),
    ...(res.removedCount !== undefined ? { removedCount: res.removedCount } : {}),
    ...(res.skippedPinnedCount !== undefined ? { skippedPinnedCount: res.skippedPinnedCount } : {}),
    ...(res.restoredCount !== undefined ? { restoredCount: res.restoredCount } : {}),
    ...(res.missingSourceCount !== undefined ? { missingSourceCount: res.missingSourceCount } : {}),
    state: res.state,
  }
}

export async function planContextRemove(
  sessionId: string,
  placementIds: readonly string[],
  options?: { readonly respectPinned?: boolean },
): Promise<RemoveRangePlan> {
  const res = await requestJson<RemoveRangePlan | { readonly ok?: boolean; readonly plan: RemoveRangePlan }>(
    './api/context-os.plan-remove',
    {
      method: 'POST',
      body: JSON.stringify({
        sessionId,
        placementIds,
        ...(options?.respectPinned !== undefined ? { respectPinned: options.respectPinned } : {}),
      }),
    },
  )
  return 'plan' in res && res.plan ? res.plan : (res as RemoveRangePlan)
}

export function previewCompression(sessionId: string, selection: CompressionSelection, expectedRevision: number, signal: AbortSignal) {
  return requestJson<{
    revision: number
    branchImpact: { kind: 'none' | 'end' | 'middle'; affectedBranchCount: number }
    frozenIndices: number[]
    frozenCount: number
    retainedCount: number
    warnings: string[]
  }>('./api/context-os.compress-preview', {
    method: 'POST', signal, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, expectedRevision, ...selection }),
  })
}


export async function serializeNodes(sessionId: string, nodeIds: readonly string[]): Promise<SerializedBlock[]> {
  const res = await requestJson<{ ok: boolean; blocks: SerializedBlock[] }>('./api/context-os.serialize', {
    method: 'POST',
    body: JSON.stringify({ sessionId, nodeIds }),
  })
  return res.blocks
}

export function runDraftTool(sessionId: string, name: string, args: string, signal: AbortSignal) {
  return requestJson<{ content: string; isError: boolean }>('./api/context-os.runTool', {
    method: 'POST', body: JSON.stringify({ sessionId, name, arguments: args }), signal,
  })
}

export async function triggerAgentRun(
  sessionId: string,
  options?: { readonly expectedCursorId?: string; readonly expectedRevision?: number },
): Promise<void> {
  await requestJson<{ ok: boolean }>('./api/context-os.run', {
    method: 'POST',
    body: JSON.stringify({
      sessionId,
      ...(options?.expectedCursorId !== undefined ? { expectedCursorId: options.expectedCursorId } : {}),
      ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
    }),
  })
}

/** Strip an accidental bare `TITLE: ...` protocol header line before validating summary body text. */
export function stripResidualTitleHeader(text: string): string {
  return text.replace(/^\s*TITLE\s*:[^\r\n]*(?:\r?\n|$)/i, '').trim()
}

export interface SummaryModelSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

export function fetchSummaryModel(sessionId: string, signal?: AbortSignal): Promise<SummaryModelSelection> {
  return requestJson(`./api/context-os.summarize-model?${new URLSearchParams({ sessionId })}`, signal ? { signal } : undefined)
}

/** Fetch-based SSE so POST payloads, cancellation and HTTP failures retain their existing semantics. */
async function readSummaryStream(
  response: Response,
  onModel?: (selection: SummaryModelSelection) => void,
  onUpdate?: (draft: { suggestedTitle: string; summaryText: string }) => void,
  onReasoning?: (delta: string) => void,
): Promise<Record<string, unknown>> {
  if (!response.headers.get('content-type')?.includes('text/event-stream')) {
    const data = await response.json()
    if (!response.ok) throw new ContextOsApiError(data.error || `HTTP ${response.status}`, response.status, data.code, data.diagnostics)
    return data
  }
  if (!response.body) throw new ContextOsApiError('摘要响应缺少流', 502, 'STREAM_INCOMPLETE')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let result: Record<string, unknown> | undefined
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n')
      let boundary: number
      while ((boundary = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        const lines = frame.split('\n')
        const event = lines.find((line) => line.startsWith('event:'))?.slice(6).trim()
        const raw = lines.filter((line) => line.startsWith('data:')).map((line) => line.slice(5).trimStart()).join('\n')
        if (!raw) continue
        const data = JSON.parse(raw)
        if (event === 'model') onModel?.(data)
        if (event === 'reasoning' && typeof data?.delta === 'string' && data.delta) onReasoning?.(data.delta)
        if (event === 'update') onUpdate?.(data)
        if (event === 'error') throw new ContextOsApiError(data.error || '摘要生成失败', data.status || 502, data.code, data.diagnostics)
        if (event === 'done') result = data
      }
      if (done) break
    }
    if (!result) throw new ContextOsApiError('摘要流提前结束', 502, 'STREAM_INCOMPLETE')
    return result
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

export async function requestContextualSummary(
  sessionId: string,
  selection: CompressionSelection,
  instruction?: string,
  options?: {
    readonly expectedRevision?: number
    readonly signal?: AbortSignal
    readonly onModel?: (selection: SummaryModelSelection) => void
    readonly onUpdate?: (draft: { suggestedTitle: string; summaryText: string }) => void
    readonly onReasoning?: (delta: string) => void
  },
): Promise<{
  modelSelection?: SummaryModelSelection
  suggestedTitle: string
  summaryText: string
  segmentSummaries?: Array<{ title: string; text: string }>
  segmentCount?: number
  skippedPinnedCount: number
  pinnedCount?: number
  targetCount: number
}> {
  type SummaryResponse = {
    provider?: string
    model?: string
    reasoningEffort?: string
    ok: boolean
    error?: string
    code?: string
    diagnostics?: ContextOsErrorDiagnostics
    suggestedTitle?: string
    summaryText?: string
    segmentSummaries?: Array<{ title: string; text: string }>
    segmentCount?: number
    skippedPinnedCount?: number
    pinnedCount?: number
    targetCount?: number
  }
  const init: RequestInit = {
    method: 'POST',
    ...(options?.signal ? { signal: options.signal } : {}),
    body: JSON.stringify({
      sessionId,
      ...selection,
      ...(options?.expectedRevision !== undefined ? { expectedRevision: options.expectedRevision } : {}),
      ...(instruction ? { instruction } : {}),
      ...(options?.onUpdate || options?.onReasoning ? { stream: true } : {}),
    }),
  }
  const streaming = Boolean(options?.onUpdate || options?.onModel || options?.onReasoning)
  const res = streaming
    ? await readSummaryStream(await fetch('./api/context-os.summarize', {
        ...init, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      }), options?.onModel, options?.onUpdate, options?.onReasoning) as unknown as SummaryResponse
    : await requestJson<SummaryResponse>('./api/context-os.summarize', init)

  if (res.ok === false) {
    throw new ContextOsApiError(
      res.error || 'AI 摘要生成失败，请稍后重试',
      422,
      typeof res.code === 'string' ? res.code : undefined,
      res.diagnostics,
    )
  }

  const summaryText = typeof res.summaryText === 'string' ? stripResidualTitleHeader(res.summaryText) : ''
  const segmentSummaries = Array.isArray(res.segmentSummaries)
    ? res.segmentSummaries.map((seg) => ({
        title: typeof seg?.title === 'string' ? seg.title : '',
        text: typeof seg?.text === 'string' ? stripResidualTitleHeader(seg.text) : '',
      }))
    : undefined
  const hasNonEmptySegments = ('placementIds' in selection ? selection.placementIds.length : selection.childSteps.length)

  return {
    ...(res.provider && res.model ? { modelSelection: { provider: res.provider, model: res.model, ...(res.reasoningEffort ? { reasoningEffort: res.reasoningEffort } : {}) } } : {}),
    suggestedTitle: typeof res.suggestedTitle === 'string' && res.suggestedTitle.trim().length > 0
      ? res.suggestedTitle
      : '上下文摘要',
    summaryText,
    ...(segmentSummaries !== undefined ? { segmentSummaries } : {}),
    ...(res.segmentCount !== undefined ? { segmentCount: res.segmentCount } : {}),
    skippedPinnedCount: typeof res.skippedPinnedCount === 'number' ? res.skippedPinnedCount : 0,
    ...(typeof res.pinnedCount === 'number' ? { pinnedCount: res.pinnedCount } : {}),
    targetCount: typeof res.targetCount === 'number' ? res.targetCount : ('placementIds' in selection ? selection.placementIds.length : selection.childSteps.length),
  }
}

export async function setToolResultProjection(input: {
  sessionId: string
  nodeId?: string | undefined
  callId: string
  side?: 'result' | 'call' | undefined
  action: 'expand' | 'project' | 'clear-explicit'
  overlayKey?: string | undefined
  placementId?: string | undefined
  ownerPlacementId?: string | undefined
  childPath?: readonly string[] | undefined
}): Promise<{ ok: boolean; changed: boolean; source: 'overlay' | 'explicit' | 'none'; state: WorkspaceViewState }> {
  const res = await requestJson<{
    ok: boolean
    changed: boolean
    source: 'overlay' | 'explicit' | 'none'
    state: WorkspaceViewState
  }>('./api/context-os.projection', {
    method: 'POST',
    body: JSON.stringify(input),
  })
  notifyContextChanged(input.sessionId)
  return res
}

export async function undoContextOp(sessionId: string): Promise<{ ok: boolean; state: WorkspaceViewState }> {
  const res = await requestJson<{ ok: boolean; state: WorkspaceViewState }>('./api/context-os.undo', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
  notifyContextChanged(sessionId)
  return res
}

export async function redoContextOp(sessionId: string): Promise<{ ok: boolean; state: WorkspaceViewState }> {
  const res = await requestJson<{ ok: boolean; state: WorkspaceViewState }>('./api/context-os.redo', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
  notifyContextChanged(sessionId)
  return res
}

export async function fetchTraces(sessionId: string, limit = 40): Promise<TraceSummaryItem[]> {
  const qs = new URLSearchParams({ sessionId, limit: String(limit) }).toString()
  const res = await requestJson<{ traces: TraceSummaryItem[] }>(`./api/context-os.traces?${qs}`)
  return res.traces
}

export async function fetchTraceDetail(sessionId: string, runId: string): Promise<TraceDetailRecord> {
  const qs = new URLSearchParams({ sessionId, runId }).toString()
  const res = await requestJson<{ trace: TraceDetailRecord }>(`./api/context-os.trace?${qs}`)
  return res.trace
}

const TOOLS_CACHE_TTL_MS = 30_000
const availableToolsCache = new Map<string, { readonly tools: AvailableToolInfo[]; readonly expiresAt: number }>()

export function clearAvailableToolsCache(): void {
  availableToolsCache.clear()
}

export async function fetchAvailableTools(sessionId?: string): Promise<AvailableToolInfo[]> {
  const cacheKey = sessionId ?? '__default__'
  const cached = availableToolsCache.get(cacheKey)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tools
  }
  try {
    const qs = sessionId ? `?${new URLSearchParams({ sessionId }).toString()}` : ''
    const res = await requestJson<{ ok?: boolean; tools?: unknown }>(`./api/context-os.tools${qs}`)
    if (res.ok === false || !Array.isArray(res.tools)) {
      return []
    }
    const tools: AvailableToolInfo[] = []
    for (const item of res.tools) {
      if (!item || typeof item !== 'object') continue
      const rec = item as Record<string, unknown>
      if (typeof rec['name'] !== 'string' || rec['name'].trim().length === 0) continue
      tools.push({
        name: rec['name'],
        ...(typeof rec['description'] === 'string' ? { description: rec['description'] } : {}),
        ...(rec['parameters'] && typeof rec['parameters'] === 'object' && !Array.isArray(rec['parameters'])
          ? { parameters: rec['parameters'] as Record<string, unknown> }
          : {}),
      })
    }
    availableToolsCache.set(cacheKey, {
      tools,
      expiresAt: Date.now() + TOOLS_CACHE_TTL_MS,
    })
    return tools
  } catch {
    return []
  }
}

export async function readWorkspaceFile(
  sessionId: string,
  path: string,
): Promise<ReadWorkspaceFileResult> {
  const res = await requestJson<
    | ReadWorkspaceFileResult
    | { readonly ok: false; readonly error?: string }
  >('./api/context-os.readFile', {
    method: 'POST',
    body: JSON.stringify({ sessionId, path }),
  })
  if (res.ok === false) {
    throw new ContextOsApiError(res.error || '读取文件失败', 422)
  }
  return res
}

export function notifyContextChanged(sessionId: string, coordinatedSwitch = false): void {
  try {
    window.dispatchEvent(new CustomEvent('dsh-context-os:changed', { detail: { sessionId, coordinatedSwitch } }))
  } catch {
    // Ignore SSR / non-window contexts
  }
}

export function openGlobalContextTree(): void {
  const g = window as unknown as {
    __DSH_CONTEXT_OS__?: { openGlobalTree?: () => void }
  }
  g.__DSH_CONTEXT_OS__?.openGlobalTree?.()
}

export function hasGlobalContextTreeBridge(): boolean {
  const g = window as unknown as {
    __DSH_CONTEXT_OS__?: { openGlobalTree?: () => void }
  }
  return typeof g.__DSH_CONTEXT_OS__?.openGlobalTree === 'function'
}

export function readPendingContextJump(): PendingContextJump | null {
  const g = window as unknown as { __DSH_CONTEXT_OS_PENDING_JUMP__?: PendingContextJump }
  const pending = g.__DSH_CONTEXT_OS_PENDING_JUMP__
  if (!pending) return null
  if (Date.now() - pending.ts > 30_000) {
    delete g.__DSH_CONTEXT_OS_PENDING_JUMP__
    return null
  }
  return pending
}

export function clearPendingContextJump(): void {
  const g = window as unknown as { __DSH_CONTEXT_OS_PENDING_JUMP__?: PendingContextJump }
  delete g.__DSH_CONTEXT_OS_PENDING_JUMP__
}

export function readSessionDisplayMode(sessionId: string): 'context' | 'raw' | null {
  try {
    const val = window.localStorage.getItem(`${MODE_PREF_PREFIX}${sessionId}`)
    return val === 'raw' || val === 'context' ? val : null
  } catch {
    return null
  }
}

export function writeSessionDisplayMode(sessionId: string, mode: 'context' | 'raw'): void {
  try {
    window.localStorage.setItem(`${MODE_PREF_PREFIX}${sessionId}`, mode)
  } catch {
    // Ignore storage quota errors
  }
}

function flattenBlockText(block: SerializedBlock): string {
  if (block.kind === 'container' && block.children?.length) {
    return block.children.map(flattenBlockText).filter(Boolean).join('\n\n')
  }
  if (block.kind === 'tool-pair' && block.toolPair) {
    const { call, result } = block.toolPair
    return `[tool:${call.name}] ${call.arguments}\n[result:${result.name}] ${result.content}`
  }
  if (block.kind === 'tool-exchange' && block.toolExchange) {
    const lines: string[] = []
    if (block.toolExchange.assistantText) lines.push(block.toolExchange.assistantText)
    for (const c of block.toolExchange.calls) lines.push(`[tool:${c.name}] ${c.arguments}`)
    for (const r of block.toolExchange.results) lines.push(`[result:${r.name}] ${r.content}`)
    return lines.join('\n')
  }
  return block.text ?? block.title
}

function readLocalEnvelope(): ClipboardEnvelope | null {
  for (const key of [CLIPBOARD_STORAGE_KEY, LEGACY_CLIPBOARD_STORAGE_KEY]) {
    try {
      const raw = window.localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as Partial<ClipboardEnvelope>
      if (
        parsed?.version === 1
        && Array.isArray(parsed.blocks)
        && parsed.blocks.length > 0
        && parsed.blocks.every((b) => isValidSerializedBlock(b))
      ) {
        const envelope: ClipboardEnvelope = {
          version: 1,
          copiedAt: typeof parsed.copiedAt === 'number' ? parsed.copiedAt : 0,
          plainText: typeof parsed.plainText === 'string' ? parsed.plainText : '',
          blocks: parsed.blocks,
        }
        if (!inMemoryClipboard || envelope.copiedAt >= inMemoryClipboard.copiedAt) {
          inMemoryClipboard = envelope
        }
      }
    } catch {
      // Ignore
    }
  }
  return inMemoryClipboard && inMemoryClipboard.blocks.length > 0 ? inMemoryClipboard : null
}

export function hasContextClipboard(): boolean {
  return readLocalEnvelope() !== null
}

export async function writeContextClipboard(blocks: readonly SerializedBlock[]): Promise<void> {
  const plainText = blocks.map(flattenBlockText).filter(Boolean).join('\n\n---\n\n')
  const envelope: ClipboardEnvelope = {
    version: 1,
    copiedAt: Date.now(),
    plainText,
    blocks,
  }
  inMemoryClipboard = envelope
  try {
    window.localStorage.setItem(CLIPBOARD_STORAGE_KEY, JSON.stringify(envelope))
  } catch {
    // Ignore
  }
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      const encoded = JSON.stringify({ version: 1, blocks }).replace(/-->/g, '--\\u003e')
      const tagged = plainText ? `${plainText}\n\n${MARKER_PREFIX}${encoded}${MARKER_SUFFIX}` : `${MARKER_PREFIX}${encoded}${MARKER_SUFFIX}`
      await navigator.clipboard.writeText(tagged)
    }
  } catch {
    // System clipboard unavailable
  }
}

export function parseContextClipboardText(rawText: string): SerializedBlock[] | null {
  const trimmed = rawText.trim()
  if (!trimmed) return null
  const start = rawText.lastIndexOf(MARKER_PREFIX)
  if (start !== -1) {
    const end = rawText.indexOf(MARKER_SUFFIX, start + MARKER_PREFIX.length)
    if (end === -1) {
      throw new Error('剪贴板中的 ContextOS 结构标记不完整，无法还原结构化上下文块')
    }
    const jsonStr = rawText.slice(start + MARKER_PREFIX.length, end).trim().replace(/--\\u003e/g, '-->')
    let parsed: unknown
    try {
      parsed = JSON.parse(jsonStr) as unknown
    } catch {
      throw new Error('剪贴板中的 ContextOS 结构数据已损坏，无法还原结构化上下文块')
    }
    const blocks = extractValidatedBlocks(parsed)
    if (!blocks) {
      throw new Error('剪贴板中的 ContextOS 结构格式无效，无法还原结构化上下文块')
    }
    return blocks
  }
  const local = readLocalEnvelope()
  if (local && local.plainText.trim() === trimmed) {
    return [...local.blocks]
  }
  return [
    {
      kind: 'user',
      title: trimmed.split('\n')[0]?.slice(0, 60) || 'Pasted Message',
      text: rawText,
    },
  ]
}

export async function readContextClipboardForPaste(): Promise<SerializedBlock[] | null> {
  let sysText: string | undefined
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      sysText = await navigator.clipboard.readText()
    }
  } catch {
    // Permission denied or headless context -> fallback to local envelope
  }
  if (sysText && sysText.trim().length > 0) {
    return parseContextClipboardText(sysText)
  }
  const local = readLocalEnvelope()
  return local ? [...local.blocks] : null
}
