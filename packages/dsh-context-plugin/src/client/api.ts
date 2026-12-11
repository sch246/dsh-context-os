import type {
  ContextNodeKind,
  FileRefConfig,
  NodeDetailResponse,
  SerializedBlock,
  ToolExchangeBody,
  ToolPairBody,
  TraceDetailRecord,
  TraceSummaryItem,
  WorkspaceGlobalTreePayload,
  WorkspaceSessionHint,
  WorkspaceViewState,
} from './types.ts'

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  const text = await res.text()
  let parsed: unknown
  try {
    parsed = text ? JSON.parse(text) : {}
  } catch {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`)
  }
  if (!res.ok) {
    const errObj = parsed as { error?: string }
    throw new Error(errObj.error || `HTTP ${res.status}`)
  }
  return parsed as T
}

export function fetchWorkspaceState(
  sessionId: string,
  hint?: Partial<WorkspaceSessionHint>,
): Promise<WorkspaceViewState> {
  const params = new URLSearchParams({ sessionId })
  if (hint?.agentPreset) params.set('agentPreset', hint.agentPreset)
  if (hint?.mode) params.set('mode', hint.mode)
  if (hint?.isAcp) params.set('isAcp', '1')
  if (hint?.blank) params.set('blank', '1')
  return requestJson<WorkspaceViewState>(`./api/context-os.state?${params.toString()}`)
}

export function fetchWorkspaceGlobalTree(payload: {
  activeSessionId?: string | null
  sessions?: WorkspaceSessionHint[]
}): Promise<WorkspaceGlobalTreePayload> {
  return requestJson<WorkspaceGlobalTreePayload>('./api/context-os.workspace-tree', {
    method: 'POST',
    body: JSON.stringify({
      ...(payload.activeSessionId ? { activeSessionId: payload.activeSessionId } : {}),
      ...(payload.sessions ? { sessions: payload.sessions } : {}),
    }),
  })
}

export async function applyContextOp(
  sessionId: string,
  op: Record<string, unknown>,
): Promise<{ createdId?: string; state: WorkspaceViewState }> {
  const res = await requestJson<{ ok: boolean; createdId?: string; state: WorkspaceViewState }>('./api/context-os.op', {
    method: 'POST',
    body: JSON.stringify({ sessionId, op }),
  })
  return { ...(res.createdId !== undefined ? { createdId: res.createdId } : {}), state: res.state }
}

export async function insertBlockAtSeam(
  sessionId: string,
  payload: {
    afterPlacementId?: string | null
    targetContainerId?: string
    targetIndex?: number
    ownerPlacementId?: string
    kind: ContextNodeKind
    title?: string
    text?: string
    fileRef?: FileRefConfig
    toolExchange?: ToolExchangeBody
    toolPair?: ToolPairBody
    stepId?: string
    keepTail?: boolean
  },
): Promise<{ nodeId: string; placementId?: string; state: WorkspaceViewState }> {
  return requestJson<{ ok: boolean; nodeId: string; placementId?: string; state: WorkspaceViewState }>(
    './api/context-os.insert',
    {
      method: 'POST',
      body: JSON.stringify({ sessionId, ...payload }),
    },
  )
}

export async function createBranchFrom(
  sessionId: string,
  payload: {
    fromPlacementId: string | null
    kind: ContextNodeKind
    title: string
    text: string
    label?: string
    moveCursor?: boolean
  },
): Promise<WorkspaceViewState> {
  const res = await requestJson<{ ok: boolean; state: WorkspaceViewState }>('./api/context-os.branch', {
    method: 'POST',
    body: JSON.stringify({ sessionId, ...payload }),
  })
  return res.state
}

export async function serializeNodes(sessionId: string, nodeIds: string[]): Promise<SerializedBlock[]> {
  const res = await requestJson<{ ok: boolean; blocks: SerializedBlock[] }>('./api/context-os.serialize', {
    method: 'POST',
    body: JSON.stringify({ sessionId, nodeIds }),
  })
  return res.blocks
}

export async function triggerAgentRun(sessionId: string): Promise<void> {
  await requestJson<{ ok: boolean }>('./api/context-os.run', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

export async function requestContextualSummary(
  sessionId: string,
  placementIds: string[],
  instruction?: string,
): Promise<{
  suggestedTitle: string
  summaryText: string
  skippedPinnedCount: number
  targetCount: number
}> {
  return requestJson<{
    ok: boolean
    suggestedTitle: string
    summaryText: string
    skippedPinnedCount: number
    targetCount: number
  }>('./api/context-os.summarize', {
    method: 'POST',
    body: JSON.stringify({ sessionId, placementIds, ...(instruction ? { instruction } : {}) }),
  })
}

export async function undoContextOp(sessionId: string): Promise<{ ok: boolean; state: WorkspaceViewState }> {
  return requestJson<{ ok: boolean; state: WorkspaceViewState }>('./api/context-os.undo', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
}

export async function redoContextOp(sessionId: string): Promise<{ ok: boolean; state: WorkspaceViewState }> {
  return requestJson<{ ok: boolean; state: WorkspaceViewState }>('./api/context-os.redo', {
    method: 'POST',
    body: JSON.stringify({ sessionId }),
  })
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

export async function fetchNodeDetail(sessionId: string, nodeId: string): Promise<NodeDetailResponse> {
  const qs = new URLSearchParams({ sessionId, nodeId }).toString()
  return requestJson<NodeDetailResponse>(`./api/context-os.node?${qs}`)
}
