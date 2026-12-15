export type ContextNodeKind =
  | 'system'
  | 'runtime-context'
  | 'context'
  | 'user'
  | 'assistant'
  | 'reasoning'
  | 'tool-pair'
  | 'tool-exchange'
  | 'summary'
  | 'container'
  | 'file-ref'
  | 'note'

export type ManagedPolicy = 'auto' | 'locked'
export type EditCommitMode = 'save' | 'branch' | 'cloneBranch' | 'replaceSubtree'
export type HoverPreviewIntent = null | 'group' | 'summarize' | 'delete'

export interface KvPrefixDiff {
  reusableMessages: number
  reusableTokens: number
  invalidatedFromIndex: number | null
  invalidatedTokens: number
}

export interface ToolCallView {
  callId: string
  name: string
  arguments: string
}

export interface ToolResultView {
  callId: string
  name: string
  content: string
  isError?: boolean
  pruned?: boolean
  estimatedTokens: number
}

export interface ToolPairBody {
  call: ToolCallView
  result: {
    callId: string
    name: string
    content: string
    isError?: boolean
    pruned?: boolean
  }
}

export interface ToolExchangeBody {
  assistantText?: string
  reasoning?: string
  calls: ToolCallView[]
  results: Array<{
    callId: string
    name: string
    content: string
    isError?: boolean
    pruned?: boolean
  }>
}

export interface FileRefConfig {
  path: string
  mode: 'live' | 'snapshot'
}

export interface ContextNodeOrigin {
  sessionId?: string
  turn?: number
  step?: number
  messageId?: string
  requestId?: string
  attemptId?: string
  callIds?: string[]
}

export interface ToolCallDisplayMeta {
  meta?: unknown
  error?: unknown
  contentBlocks?: unknown[]
}

export interface CommitReceipt {
  revision: number
  placementId?: string
  nodeId: string
  origin?: ContextNodeOrigin
  committedAt: number
}

export interface PendingContextJump {
  sessionId: string
  placementId: string
  targetRevision?: number
  ts: number
}

export interface SerializedBlock {
  kind: ContextNodeKind
  title: string
  text?: string
  reasoning?: string
  pinned?: boolean
  managed?: ManagedPolicy
  fileRef?: FileRefConfig
  toolExchange?: ToolExchangeBody
  toolPair?: ToolPairBody
  stepId?: string
  contentBlocks?: unknown[]
  children?: SerializedBlock[]
}

export interface GroupDraftNode {
  nodeId?: string
  kind: ContextNodeKind
  title: string
  text?: string
  reasoning?: string
  pinned?: boolean
  managed?: ManagedPolicy
  fileRef?: FileRefConfig
  toolExchange?: ToolExchangeBody
  toolPair?: ToolPairBody
  stepId?: string
  children?: GroupDraftNode[]
}

export interface SiblingOption {
  id: string
  nodeId: string
  label?: string
  title: string
  tipPlacementId: string
}

export interface ChainNodeView {
  placementId?: string
  sliceIndex?: number
  readonly slotId?: string
  implicit?: boolean
  nodeId: string
  kind: ContextNodeKind
  title: string
  stepId?: string
  pinned: boolean
  omitted: boolean
  managed?: ManagedPolicy
  bodyFile?: string
  bodyFilePath?: string
  fileRef?: FileRefConfig
  sources?: string[]
  foldedPlacementIds?: string[]
  model?: { provider: string; model: string }
  origin?: ContextNodeOrigin
  contentBlocks?: unknown[]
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
  /** Recursive children when kind === 'container'. */
  children?: ChainNodeView[]
  body: {
    text?: string
    reasoning?: string
    toolPair?: {
      call: ToolCallView
      result: ToolResultView
    }
    toolExchange?: {
      assistantText?: string
      reasoning?: string
      calls: ToolCallView[]
      results: ToolResultView[]
    }
  }
}

export interface SliceSummaryView {
  id: string
  title: string
  nodeIds: string[]
  active: boolean
}

export interface NodeIndexEntry {
  id: string
  kind: ContextNodeKind
  title: string
  pinned: boolean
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
  deleteSkipsPinned?: boolean
  ok: true
  activeSessionId: string | null
  sessions: GlobalTreeSessionNode[]
}

export interface RawBranchProjection {
  readonly revision: number
  readonly cursorId: string | null
  readonly ownedMessageIds: readonly string[]
  readonly clonedInputMessageIds: readonly string[]
  readonly ownedCallIds: readonly string[]
  readonly ownedTurnSteps: readonly string[]
  readonly ownedReasoningTurnSteps?: readonly string[]
  readonly ownedAssistantTurnSteps?: readonly string[]
  readonly ownedReasoningMessageIds?: readonly string[]
  readonly ownedAssistantMessageIds?: readonly string[]
  readonly ownedReasoningAttemptIds?: readonly string[]
  readonly ownedAssistantAttemptIds?: readonly string[]
  readonly fallbackReasoningTurnSteps?: readonly string[]
  readonly fallbackAssistantTurnSteps?: readonly string[]
  readonly activeRunningTurn: number | null
  readonly runningState?: 'idle' | 'active' | 'foreign'
}

export interface WorkspaceViewState {
  sessionId: string
  exists: boolean
  revision: number
  recentCommits: CommitReceipt[]
  capabilities?: SessionCapabilities
  workspaceDir: string
  graph?: {
    id: string
    title: string
    revision?: number
    activeCursor:
      | { kind: 'placement'; placementId: string }
      | { kind: 'slice'; sliceId: string }
      | { kind: 'empty' }
    placements: Record<string, { id: string; nodeId: string; parentId: string | null; omitted?: boolean; label?: string }>
  }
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
  chain: ChainNodeView[]
  slices: SliceSummaryView[]
  allNodes: NodeIndexEntry[]
  undoRedo: {
    canUndo: boolean
    canRedo: boolean
  }
  traceCount: number
  rawProjection?: RawBranchProjection
}

export interface TraceSummaryItem {
  runId: string
  startedAt: number
  finishedAt: number
  durationMs: number
  provider: string
  model: string
  finishReason: string
  usage?: Record<string, number>
  messageCount: number
  toolNames: string[]
  producedNodeIds: string[]
  assistantPreview: string
}

export interface TraceDetailRecord {
  version: 1
  runId: string
  workspaceId: string
  startedAt: number
  finishedAt: number
  provider: string
  model: string
  request: {
    messages: Array<{
      role: 'system' | 'user' | 'assistant' | 'tool'
      content: string
      reasoning?: string
      callId?: string
      name?: string
      isError?: boolean
      nodeId?: string
    }>
    prefixHashes: string[]
    toolNames: string[]
  }
  response: {
    finishReason: string
    assistantText?: string
    reasoning?: string
    usage?: Record<string, number>
  }
  producedNodeIds: string[]
}

export interface NodeDetailResponse {
  ok: boolean
  node: {
    id: string
    kind: ContextNodeKind
    title: string
    bodyFile?: string
    pinned?: boolean
    sources?: string[]
    updatedAt: number
  }
  body: ChainNodeView['body']
}

export interface StreamingSnapshot {
  text: string
  reasoning: string
  runningTools: Array<{ callId: string; name: string; status: string }>
}

export interface LiveSessionBridge {
  getRunning: () => boolean
  getStreamingText: () => StreamingSnapshot | null
  getSessionHint?: () => WorkspaceSessionHint
  subscribe: (listener: () => void) => () => void
  openFile?: (path: string) => void
  openNativeChat?: () => void
  openGlobalTree?: () => void
}

export interface GlobalTreeBridge {
  getActiveSessionId: () => string | null
  listWorkspaceSessions: () => WorkspaceSessionHint[]
  subscribe: (listener: () => void) => () => void
  openSession: (sessionId: string, jumpToPlacementId?: string, targetRevision?: number) => void
}
