/** Browser-safe ContextOS DTOs consumed natively inside ui-chat. */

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

export interface AutoGroupMeta {
  readonly kind: 'turn-process'
  readonly turn?: number
  readonly durationMs?: number
  readonly toolCount?: number
  readonly contextCount?: number
  readonly stepCount?: number
}

export type ManagedPolicy = 'auto' | 'locked'
export type EditCommitMode = 'save' | 'branch' | 'cloneBranch' | 'replaceSubtree'
export interface EditCommitAction {
  readonly mode: EditCommitMode
  readonly triggerRun: boolean
}
export interface ChildStepRef {
  readonly index: number
  readonly expectedNodeId: string
}

export type SelectionScope =
  | { readonly kind: 'root' }
  | {
      readonly kind: 'container'
      readonly ownerPlacementId: string
      readonly containerPath: readonly ChildStepRef[]
    }

export type ContextOsSummarizeErrorCode =
  | 'ALL_PINNED'
  | 'LLM_ERROR'
  | 'LLM_ABORTED'
  | 'LLM_TRUNCATED'
  | 'EMPTY_OUTPUT'
  | 'STREAM_INCOMPLETE'

export interface ContextOsErrorDiagnostics {
  readonly provider?: string
  readonly model?: string
  readonly reasoningEffort?: string
  readonly finishReason?: string
  readonly textChars?: number
  readonly reasoningChunks?: number
  readonly usage?: Readonly<Record<string, unknown>>
  readonly [key: string]: unknown
}

export type HoverPreviewIntent = null | 'group' | 'edit' | 'summarize' | 'delete'
export type ChatDisplayMode = 'context' | 'raw'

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

export interface ContextNodeOrigin {
  readonly sessionId?: string
  readonly turn?: number
  readonly step?: number
  readonly messageId?: string
  readonly requestId?: string
  readonly attemptId?: string
  readonly callIds?: readonly string[]
}

export interface ToolCallDisplayMeta {
  readonly meta?: unknown
  readonly error?: unknown
  readonly contentBlocks?: readonly unknown[]
}

export interface CommitReceipt {
  readonly revision: number
  readonly placementId?: string
  readonly nodeId: string
  readonly origin?: ContextNodeOrigin
  readonly committedAt: number
}

export interface SessionCapabilities {
  readonly editable: boolean
  readonly branchable: boolean
  readonly driver: 'native' | 'acp' | 'legacy'
  readonly initialized: boolean
  readonly reason?: string
}

export interface KvPrefixDiff {
  readonly reusableMessages: number
  readonly reusableTokens: number
  readonly invalidatedFromIndex: number | null
  readonly invalidatedTokens: number
}

export interface ToolCallView {
  readonly callId: string
  readonly name: string
  readonly arguments: string
  readonly rawEstimatedTokens?: number
  readonly projection?: ToolResultProjectionView
}

export interface ToolResultProjectionView {
  readonly source: 'explicit' | 'overlay' | 'expanded'
  readonly text: string
  readonly overlayKey: string
  readonly rule?: string
  readonly policyVersion?: string
  readonly projectedTokens: number
  readonly rawTokens: number
  readonly updatedAt?: number
}

export interface ToolResultView {
  readonly callId: string
  readonly name: string
  readonly content: string
  readonly isError?: boolean
  readonly pruned?: boolean
  readonly estimatedTokens: number
  readonly rawEstimatedTokens?: number
  readonly projection?: ToolResultProjectionView
  readonly externalArchive?: boolean
}

export interface ToolPairBody {
  readonly call: ToolCallView
  readonly result: {
    readonly callId: string
    readonly name: string
    readonly content: string
    readonly isError?: boolean
    readonly pruned?: boolean
  }
}

export interface ToolExchangeBody {
  readonly assistantText?: string
  readonly reasoning?: string
  readonly calls: readonly ToolCallView[]
  readonly results: ReadonlyArray<{
    readonly callId: string
    readonly name: string
    readonly content: string
    readonly isError?: boolean
    readonly pruned?: boolean
  }>
}

export interface FileRefConfig {
  readonly path: string
  readonly mode: 'live' | 'snapshot'
}

export interface AvailableToolInfo {
  readonly name: string
  readonly description?: string
  readonly parameters?: Readonly<Record<string, unknown>>
}

export interface ReadWorkspaceFileResult {
  readonly ok: true
  readonly path: string
  readonly resolvedPath: string
  readonly content: string
  readonly bytes: number
}

export interface SerializedBlock {
  readonly kind: ContextNodeKind
  readonly title: string
  readonly text?: string
  readonly reasoning?: string
  readonly pinned?: boolean
  readonly managed?: ManagedPolicy
  readonly fileRef?: FileRefConfig
  readonly messageSource?: Readonly<Record<string, unknown>>
  readonly messageRole?: 'user' | 'developer'
  readonly autoGroup?: AutoGroupMeta
  readonly contentBlocks?: readonly unknown[]
  readonly stepId?: string
  readonly toolPair?: ToolPairBody
  readonly toolExchange?: ToolExchangeBody
  readonly children?: readonly SerializedBlock[]
}

export interface GroupDraftNode {
  readonly slotId?: string
  readonly nodeId?: string
  readonly kind: ContextNodeKind
  readonly title: string
  readonly text?: string
  readonly reasoning?: string
  readonly pinned?: boolean
  readonly managed?: ManagedPolicy
  readonly fileRef?: FileRefConfig
  readonly messageSource?: Readonly<Record<string, unknown>>
  readonly messageRole?: 'user' | 'developer'
  readonly autoGroup?: AutoGroupMeta
  readonly contentBlocks?: readonly unknown[]
  readonly stepId?: string
  readonly toolPair?: ToolPairBody
  readonly toolExchange?: ToolExchangeBody
  readonly children?: readonly GroupDraftNode[]
}

export interface SiblingOption {
  readonly id: string
  readonly nodeId: string
  readonly label?: string
  readonly title: string
  readonly tipPlacementId: string
}

export type CrossBranchDeleteStrategy = 'requireConfirm' | 'forceDelete' | 'branchAndDelete'

export interface RemoveRangePlan {
  readonly baseRevision: number
  readonly placementIds: readonly string[]
  readonly removablePlacementIds: readonly string[]
  readonly skippedPinnedPlacementIds: readonly string[]
  readonly crossesBranchPoint: boolean
  readonly branchPointPlacementIds: readonly string[]
  readonly affectedExternalBranches: number
}

export interface ChainNodeView {
  /** A read projection only. Fetch the owning placement before consuming its full content. */
  readonly deferred?: 'frozen' | 'tool'
  readonly placementId?: string
  readonly sliceIndex?: number
  readonly slotId?: string
  readonly stepId?: string
  readonly nodeId: string
  readonly kind: ContextNodeKind
  readonly title: string
  readonly pinned: boolean
  readonly omitted: boolean
  readonly implicit?: boolean
  readonly managed?: ManagedPolicy
  readonly bodyFile?: string
  readonly bodyFilePath?: string
  readonly fileRef?: FileRefConfig
  readonly sources?: readonly string[]
  readonly compression?: { readonly summarySlotId: string; readonly frozenSlotIds: readonly string[] }
  readonly affectedBranchCount?: number
  readonly frozenTokens?: number
  readonly model?: { readonly provider: string; readonly model: string }
  readonly updatedAt: number
  readonly estimatedTokens: number
  readonly signatureStripped?: boolean
  readonly effectiveText?: string
  readonly origin?: ContextNodeOrigin
  readonly messageSource?: Readonly<Record<string, unknown>>
  readonly messageRole?: 'user' | 'developer'
  readonly trigger?: boolean
  readonly autoGroup?: AutoGroupMeta
  readonly contentBlocks?: readonly unknown[]
  readonly toolMeta?: Readonly<Record<string, ToolCallDisplayMeta>>
  readonly siblings?: {
    readonly parentId: string | null
    readonly activeIndex: number
    readonly total: number
    readonly items: readonly SiblingOption[]
  }
  readonly children?: readonly ChainNodeView[]
  readonly body: {
    readonly text?: string
    readonly reasoning?: string
    readonly toolPair?: {
      readonly call: ToolCallView
      readonly result: ToolResultView
    }
    readonly toolExchange?: {
      readonly assistantText?: string
      readonly reasoning?: string
      readonly calls: readonly ToolCallView[]
      readonly results: readonly ToolResultView[]
    }
  }
}

export interface WorkspaceViewState {
  readonly injectionNotices?: readonly import('../../injection-policy.ts').InjectionNotice[]
  /** Only chain[start … end) has bodies. Directory rows must never enter the editor. */
  readonly chatWindow?: {
    readonly start: number
    readonly end: number
    readonly total: number
    readonly directory: readonly ChainNodeView[]
  }
  readonly deleteSkipsPinned?: boolean
  readonly continuations?: ChainNodeView['siblings']
  readonly sessionId: string
  readonly exists: boolean
  readonly revision: number
  readonly capabilities?: SessionCapabilities
  readonly workspaceDir: string
  readonly recentCommits?: readonly CommitReceipt[]
  readonly activeCursor?: NonNullable<WorkspaceViewState['graph']>['activeCursor']
  readonly graph?: {
    readonly id: string
    readonly title: string
    readonly revision: number
    readonly activeCursor:
      | { readonly kind: 'placement'; readonly placementId: string }
      | { readonly kind: 'slice'; readonly sliceId: string }
      | { readonly kind: 'empty' }
    readonly placements: Readonly<Record<string, {
      readonly id: string
      readonly nodeId: string
      readonly parentId: string | null
      readonly omitted?: boolean
      readonly label?: string
    }>>
  }
  readonly budget?: {
    readonly hasUnsentSummary?: boolean
    readonly totalTokens: number
    readonly byCategory: {
      readonly system: number
      readonly user: number
      readonly assistant: number
      readonly tool: number
      readonly summary: number
      readonly other: number
    }
    readonly kvCache: KvPrefixDiff
  }
  readonly chain: readonly ChainNodeView[]
  readonly slices: ReadonlyArray<{
    readonly id: string
    readonly title: string
    readonly nodeIds: readonly string[]
    readonly active: boolean
  }>
  readonly allNodes: ReadonlyArray<{
    readonly id: string
    readonly kind: ContextNodeKind
    readonly title: string
    readonly pinned: boolean
  }>
  readonly undoRedo: {
    readonly canUndo: boolean
    readonly canRedo: boolean
  }
  readonly traceCount: number
  readonly rawProjection?: RawBranchProjection
}

export interface TraceSummaryItem {
  readonly runId: string
  readonly startedAt: number
  readonly finishedAt: number
  readonly durationMs: number
  readonly provider: string
  readonly model: string
  readonly finishReason: string
  readonly usage?: Readonly<Record<string, number>>
  readonly messageCount: number
  readonly toolNames: readonly string[]
  readonly producedNodeIds: readonly string[]
  readonly assistantPreview: string
}

export interface TraceDetailRecord {
  readonly version: 1
  readonly runId: string
  readonly workspaceId: string
  readonly startedAt: number
  readonly finishedAt: number
  readonly provider: string
  readonly model: string
  readonly request: {
    readonly messages: ReadonlyArray<{
      readonly role: 'system' | 'user' | 'assistant' | 'tool'
      readonly content: string
      readonly reasoning?: string
      readonly callId?: string
      readonly name?: string
      readonly isError?: boolean
      readonly nodeId?: string
    }>
    readonly prefixHashes: readonly string[]
    readonly toolNames: readonly string[]
  }
  readonly response: {
    readonly finishReason: string
    readonly assistantText?: string
    readonly reasoning?: string
    readonly usage?: Readonly<Record<string, number>>
  }
  readonly producedNodeIds: readonly string[]
}

export interface PendingContextJump {
  readonly sessionId: string
  readonly placementId: string
  readonly targetRevision?: number
  readonly ts: number
}

export interface SessionCapabilityHint {
  readonly agentPreset?: string
  readonly mode?: string
  readonly isAcp?: boolean
  readonly blank?: boolean
}

export interface BlockEditPayload {
  readonly title: string
  readonly text?: string
  readonly reasoning?: string
  readonly managed?: ManagedPolicy
  readonly fileRef?: FileRefConfig
  readonly stepId?: string
  readonly toolPair?: ToolPairBody
  readonly toolExchange?: ToolExchangeBody
  readonly messageRole?: 'user' | 'developer'
}

export interface GroupInitialChildPatch {
  readonly path: readonly ChildStepRef[]
  readonly fields: BlockEditPayload
}
