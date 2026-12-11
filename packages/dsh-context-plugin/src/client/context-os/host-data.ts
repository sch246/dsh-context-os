/** Engine-independent structural vocabulary borrowed by the ContextOS chat extension. */
import type { PartialArguments } from './host-kit.tsx'

export type MessageId = string
export type CommandId = string
export type SessionId = string
export type SessionSeq = number
export type GroupKey = string
export type NodeKey = string
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue }
export interface ObservableSnapshot<T> {
  readonly getSnapshot: () => T
  readonly subscribe: (listener: () => void) => () => void
}
export interface SnapshotStore<T> extends ObservableSnapshot<T> { set(value: T): void }
export interface ImageAttachmentRef {
  attachmentId: string
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'
  bytes: number
  width: number
  height: number
  name?: string
  originalDimensions?: { width: number; height: number }
}
export interface FileAttachmentRef { attachmentId: string; name: string; bytes: number }
export type ContentBlock =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'reasoning'; readonly text: string }
  | { readonly type: 'image'; readonly attachment: ImageAttachmentRef; readonly offloaded?: true }
  | { readonly type: 'file'; readonly attachment: FileAttachmentRef }
  | { readonly type: 'tool-call'; readonly id: string; readonly name: string; readonly arguments: string }
  | { readonly type: 'tool-addition'; readonly toolName: string; readonly tool?: never }
  | { readonly type: 'tool-removal'; readonly toolName: string }
export type KnownContextForm = 'instructions' | 'catalog' | 'snapshot' | 'notice' | 'relay' | 'recall'
export interface ContextProducerView { readonly role: 'inject' | 'recall'; readonly label: string | null }
export type LlmRetryEventData = {
  readonly retryId: string
  readonly turn: number
  readonly step: number
  readonly provider: string
  readonly policyKey: string
  readonly retry: number
  readonly delayMs: number
  readonly failure: { readonly code?: string; readonly message: string }
} & ({ readonly mode: 'normal'; readonly maxRetries: number } | { readonly mode: 'always' })
export interface TodoItem { readonly content: string; readonly status: 'pending' | 'in_progress' | 'completed' }
export interface ConversationTurnDataMap {}
export interface ConversationStepDataMap {}
export interface ConversationLocationDataStore<DataMap extends object> {
  get<Key extends keyof DataMap & string>(key: Key): Readonly<DataMap[Key]> | undefined
  source<Key extends keyof DataMap & string>(key: Key): ObservableSnapshot<Readonly<DataMap[Key]> | undefined>
}
export type TurnEndReason =
  | { readonly kind: 'completed' | 'blocked' | 'max-tokens' | 'interrupted' | 'forked' }
  | { readonly kind: 'aborted'; readonly reason: { readonly kind: 'user' | 'parent' | 'disposed' | 'legacy' } | { readonly kind: 'hook'; readonly reason: string } }
  | { readonly kind: 'error'; readonly error: { readonly message: string; readonly code: string } }
export interface BoundaryEvent<Type extends string, Data> {
  readonly type: Type
  readonly seq: number
  readonly time: number
  readonly data: Data
  readonly ignorable?: true
  readonly surfaceOp?: never
  readonly sourceEventSeqs?: never
}
export interface TurnLocation {
  readonly turn: number
  readonly start: BoundaryEvent<'turn/start', { readonly turn: number }> | undefined
  readonly end: BoundaryEvent<'turn/end', { readonly turn: number; readonly reason: TurnEndReason }> | undefined
  readonly status: 'open' | 'closed' | 'unknown'
  readonly steps: readonly StepLocation[]
  readonly data: ConversationLocationDataStore<ConversationTurnDataMap>
}
export interface StepLocation {
  readonly turn: number
  readonly step: number
  readonly start: BoundaryEvent<'step/start', { readonly turn: number; readonly step: number }> | undefined
  readonly end: BoundaryEvent<'step/end', { readonly turn: number; readonly step: number }> | undefined
  readonly status: 'open' | 'closed' | 'unknown'
  readonly data: ConversationLocationDataStore<ConversationStepDataMap>
}
export type ConversationLocation =
  | { readonly kind: 'session' }
  | { readonly kind: 'turn'; readonly turn: TurnLocation }
  | { readonly kind: 'step'; readonly turn: TurnLocation; readonly step: StepLocation }
  | { readonly kind: 'unresolved' }
export interface ConversationTimelineSnapshot {
  readonly turnOrder: readonly number[]
  readonly turns: ReadonlyMap<number, TurnLocation>
}
export interface ConversationViewNode {
  readonly key: string
  readonly kind: string
  readonly id: string
  readonly target: string
  readonly data: unknown
}
export interface NodeReference { readonly kind: 'node'; readonly key: NodeKey; readonly groupPart?: string }
export interface GroupReference { readonly kind: 'group'; readonly key: GroupKey }
export type RenderEntry = NodeReference | GroupReference
export interface GroupSnapshot<Data> { readonly key: GroupKey; readonly data: Data; readonly members: readonly NodeReference[] }
export interface ConversationGroupedView<Data> {
  readonly entries: readonly RenderEntry[]
  groupSource(key: GroupKey): ObservableSnapshot<GroupSnapshot<Data> | undefined>
}
export type ProcessActivity = 'read' | 'readImage' | 'search' | 'write' | 'edit' | 'commands' | 'code'
  | 'webSearch' | 'webFetch' | 'subagents' | 'plan' | 'questions' | 'tools' | 'context'
export type RunningProcessActivity = Exclude<ProcessActivity, 'context'>
export interface ProcessActivitySummary {
  readonly counts: readonly { readonly kind: ProcessActivity; readonly count: number }[]
  readonly running: RunningProcessActivity | undefined
  readonly runningDetail: string
  readonly preparing?: true
}
export interface ProcessGroupData { readonly turn: number; readonly closed: boolean; readonly summary: ProcessActivitySummary }
export type ConversationGroupData<Target extends string> = Target extends 'chat' ? ProcessGroupData : never
export type ChatGroupTree = 'exchange' | 'input' | 'turn' | 'process'
export interface ChatConversationViewNode extends ConversationViewNode {
  readonly target: 'chat'
  readonly anchorSeq: number
  readonly location: ConversationLocation
  readonly visibility: 'visible' | 'hidden'
  readonly groupTree?: ChatGroupTree | undefined
}
export interface ChatNodeDataMap {
  user: UserMessageNode & { readonly referenceLabels?: readonly string[]; readonly skillNames?: readonly string[] }
  steering: SteeringMessageNode & { readonly referenceLabels?: readonly string[]; readonly skillNames?: readonly string[]; readonly batchStart?: true }
  context: ContextMessageNode
  'turn-trigger': ContextMessageNode
  'assistant-step': AssistantChatData
  'tool-call': ToolChatData
  'turn-tail': TurnTailChatData
  'turn-process': TurnProcessChatData
  compaction: CompactionSummaryNode
  command: CommandNode
  'manual-compaction': ManualCompactionChatData
  'model-retry': RetryChatData
  'turn-error': TurnErrorNode
  'turn-max-tokens': TurnMaxTokensNode
  unknown: UnknownSurfaceNode
  'system-prompt': SystemPromptChatData
}
export interface SystemPromptChatData { readonly text: string; readonly update?: true }
export type ChatNodeKind = Extract<keyof ChatNodeDataMap, string>
export type ChatNode<Kind extends ChatNodeKind = ChatNodeKind> = {
  [RegisteredKind in Kind]: ChatConversationViewNode & {
    readonly kind: RegisteredKind
    readonly data: ChatNodeDataMap[RegisteredKind]
  }
}[Kind]
export interface AssistantChatData {
  readonly status: 'running' | 'settled' | 'interrupted'
  readonly turn: number
  readonly step: number
  readonly blocks: readonly AssistantBlock[]
  readonly time: number
  readonly usage?: unknown
  readonly finalNode?: AssistantMessageNode
}
export type FinalAssistantChatData = AssistantChatData & { readonly finalNode: AssistantMessageNode }
export interface ToolChatData { readonly root: ToolCallBlock }
export interface ManualCompactionChatData { readonly command: CommandNode; readonly compaction: CompactionSummaryNode | null }
export interface RetryChatData { readonly attempts: readonly ModelRetryNode[]; readonly current: ModelRetryNode }
export interface TurnTokenUsageRoute { readonly provider: string; readonly model: string }
export interface TurnTokenUsage {
  readonly uncachedInputTokens: number
  readonly outputTokens: number
  readonly totalTokens: number
  readonly cacheReadTokens?: number
  readonly cacheWriteTokens?: number
  readonly reasoningTokens?: number
  readonly routes?: readonly TurnTokenUsageRoute[]
}
export interface TurnTailChatData {
  readonly turn: number
  readonly seq: number
  readonly time: number
  readonly closing: FinalAssistantChatData | null
  readonly branchUnavailable: boolean
  readonly tokenUsage?: TurnTokenUsage
}
export interface TurnProcessChatData {
  readonly turn: number
  readonly controlAnchorSeq: number
  readonly processStartSeq: number
  readonly answerAnchorSeq: number | null
  readonly answerStep: number | null
  readonly inlineReasoning: boolean
  readonly messageCount: number
  readonly toolCallCount: number
  readonly subagentCount: number
}
export type TurnProcessSpec = TurnProcessChatData
export interface ChatTurnProcessPresentation {
  readonly turn: number
  readonly spec: TurnProcessSpec
  readonly turnStarted: boolean
  readonly turnClosed: boolean
  readonly hasExternalProcess: boolean
  readonly hasNonReplyProcess: boolean
  readonly hasInterleavedInput: boolean
}
export type ChatNodeSource = ObservableSnapshot<ChatConversationViewNode | undefined>
export type ChatNodeProcessSource = ObservableSnapshot<ChatTurnProcessPresentation | undefined>
export interface ChatNodeStore {
  get(key: string): ChatConversationViewNode | undefined
  source(key: string): ChatNodeSource
  bottomSource(key: string): ObservableSnapshot<boolean>
  turnDataSource<Kind extends ChatNodeKind>(turn: number, kind: Kind): ObservableSnapshot<readonly ChatNodeDataMap[Kind][]>
  processSource(key: string): ChatNodeProcessSource
  values(): readonly ChatConversationViewNode[]
}
export interface TurnNavigationItem { readonly turn: number; readonly anchorKey: string; readonly prompt: string; readonly response: string }
export interface TurnRailItem {
  readonly turn: number
  readonly prompt: string
  readonly response: string
  readonly anchor: { readonly kind: 'loaded'; readonly key: string } | { readonly kind: 'unloaded'; readonly seq: SessionSeq }
}
export interface ChatLocationNodeIndex { getTurn(turn: number): readonly string[]; getStep(turn: number, step: number): readonly string[] }
export interface ChatTurnNavigationIndex { items(): readonly TurnNavigationItem[] }
export interface LegacyConversationSlice {
  readonly nodes: readonly ConversationNode[]
  readonly turnTimings: ReadonlyMap<number, { readonly startTime: number; readonly endTime?: number }>
  readonly turnEnds: ReadonlyMap<number, number>
  readonly partial: PartialAssistant | null
  readonly runningCalls: readonly RunningToolCall[]
}
export interface ChatSnapshot {
  readonly order: readonly string[]
  readonly nodes: ChatNodeStore
  readonly locations: ChatLocationNodeIndex
  readonly navigation: ChatTurnNavigationIndex
  readonly timeline: ConversationTimelineSnapshot
  readonly legacy: LegacyConversationSlice
}
export interface PendingSubmission {
  readonly requestId: string
  readonly placement: 'transcript' | 'queued' | 'steering'
  readonly time: number
  readonly text: string
  readonly attachments: readonly (
    | { readonly type: 'image'; readonly value: { readonly previewUrl: string; readonly name?: string; readonly width?: number; readonly height?: number } }
    | { readonly type: 'file'; readonly value: FileAttachmentRef }
  )[]
}
export interface PendingSteeringInput { readonly id: MessageId; readonly role: 'user'; readonly content: readonly ContentBlock[]; readonly source: unknown }
export type MessageImageSource =
  | { readonly attachment: ImageAttachmentRef; readonly label?: string }
  | { readonly preview: { readonly url: string; readonly name?: string; readonly width?: number; readonly height?: number } }
export type MessageImageLoader = ((attachment: ImageAttachmentRef) => Promise<string>) & { peek?: (attachment: ImageAttachmentRef) => string | undefined }
export type UserContentAttachment = { readonly type: 'image'; readonly image: MessageImageSource } | { readonly type: 'file'; readonly file: FileAttachmentRef }
export interface UserContentData {
  readonly text: string
  readonly attachments: readonly UserContentAttachment[]
  readonly extraBlocks: readonly unknown[]
  readonly referenceLabels?: readonly string[]
}

/** Request configuration recorded for one provider call. */
export interface AssistantRequestConfig {
  provider: string
  model: string
  purpose?: string
  thinking?: string
  reasoningEffort?: string
  temperature?: number
  maxTokens?: number
  stop?: readonly string[]
}

/** Stable provider/model identity reported for one completed request. */
export interface AssistantProviderMetadataView {
  provider: string
  model: string
}

/** Assistant content blocks sorted by what a UI target presents. */
export type AssistantBlock =
  | { kind: 'text'; text: string }
  | { kind: 'reasoning'; text: string }
  | { kind: 'image'; attachment: ImageAttachmentRef }
  | { kind: 'tool-call'; callId: string; name: string; argsRaw: string }
  | { kind: 'other'; block: unknown }

/** A finalized user message. */
export interface UserMessageNode {
  kind: 'user'
  /** Durable identity, absent only in synthetic projections. */
  messageId?: MessageId
  seq: number
  /** Unix epoch ms from the source session event. */
  time: number
  content: readonly ContentBlock[]
  source: unknown
}

/** Recorded boundaries used to derive assistant latency and throughput. */
export interface AssistantTiming {
  /** Matching step/start timestamp, or null when it is outside the current event window. */
  stepStartTime: number | null
  /** First non-empty text/reasoning/tool delta timestamp, or null when no token delta was recorded. */
  firstTokenTime: number | null
  /** Final assistant/message timestamp. */
  completedTime: number
}

/** A finalized assistant message or an interruption-frozen streaming prefix. */
export interface AssistantMessageNode {
  kind: 'assistant'
  seq: number
  /**
   * Stable identity carried from the `assistant/message` event. Absent only on
   * synthetic interruption fallbacks assembled from chunks without a durable
   * assistant message.
   */
  messageId?: MessageId
  /** Unix epoch ms from the source session event (or turn/end when frozen from a partial). */
  time: number
  turn: number
  step: number
  blocks: readonly AssistantBlock[]
  usage?: unknown
  providerMetadata?: AssistantProviderMetadataView
  requestConfig?: AssistantRequestConfig
  /** Timing derived from the recorded step/chunk/message event sequence. */
  timing?: AssistantTiming
  /** Prefix of an aborted turn, rendered with a 已停止 marker. A durable
   *  finalized prefix uses its event seq; a chunk-only fallback uses a fractional
   *  seq derived from the closing boundary to keep it ordered inside the flow. */
  interrupted?: true
}

/** A human message admitted from the next-step inbox while a turn was running. */
export interface SteeringMessageNode {
  kind: 'steering'
  /** Stable message identity shared with its pre-admission inbox occurrence. */
  messageId: MessageId
  seq: number
  /** Unix epoch ms from the source session event. */
  time: number
  content: readonly ContentBlock[]
  source: unknown
}

/** A context/system injection surfaced in the flow. */
export interface ContextMessageNode {
  kind: 'context'
  seq: number
  /** Unix epoch ms from the source session event. */
  time: number
  content: readonly ContentBlock[]
  source: unknown
  /** Role and producer name projected from `source` by the target. */
  producer: ContextProducerView
  /** Producer-declared information form supported by the target; null presents as opaque. */
  form: KnownContextForm | null
}

/** Durable notice that a closed failed step is waiting for a model-request retry. */
export type ModelRetryNode = LlmRetryEventData & {
  kind: 'model-retry'
  seq: number
  /** Unix epoch ms from the llm/retry session event. */
  time: number
  /**
   * Client-derived lifecycle: scheduled until a retry turn starts, started
   * once it does, or cancelled when the failed turn aborts first.
   */
  retryState: 'scheduled' | 'started' | 'cancelled'
}

/**
 * Durable terminal notice for a turn that ended with an error, a sign-out
 * cancellation, or an interruption by a DSH stop; the turn's settled retry
 * chain renders separately and never replaces this node.
 */
export interface TurnErrorNode {
  kind: 'turn-error'
  /** Seq of the owning turn/end event. */
  seq: number
  /** Unix epoch ms from the turn/end event. */
  time: number
  turn: number
  step: number
  /** Sanitized provider message; empty when a known code owns localized copy. */
  message: string
  /**
   * Stable provider failure code when recorded, or a Client display code:
   * `ACCOUNT_SIGNED_OUT` for a sign-out cancellation, `INTERRUPTED` for a
   * turn closed after DSH stopped.
   */
  code?: string
}

/** Durable notice for a turn ended by the per-request output-token cap. */
export interface TurnMaxTokensNode {
  kind: 'turn-max-tokens'
  /** Seq of the owning turn/end event. */
  seq: number
  /** Unix epoch ms from the turn/end event. */
  time: number
  turn: number
  step: number
}

/** A tool result paired (when in-window) with its call head. */
export interface ToolResultNode {
  kind: 'tool-result'
  seq: number
  /** Unix epoch ms from the tool/result session event. */
  time: number
  callId: string
  /** Parent Tool call for a PTC dispatch result; absent on a root Session result. */
  parentCallId?: string
  /** Wire tool name from the paired tool/call; empty when that call left the loaded window. */
  name: string
  /** The argument view of the paired call; see {@link ToolArgs}. */
  args: ToolArgs
  /** Call head backfilled from the in-window tool/call; null when window truncation left the call outside (card head shows callId). */
  call: { name: string; argsRaw: string } | null
  /** Unix epoch ms of the paired tool/call when the call is still in-window; used for call-row duration. */
  callTime: number | null
  content: readonly ContentBlock[]
  isError: boolean
  error?: { name: string; code: string; reason?: string }
  meta?: unknown
  /** Child calls owned by this call, in dispatch order. */
  subCalls: readonly ToolCallBlock[]
}

/**
 * One landed compaction, marked at the checkpoint's own log position. The
 * conversation it shadowed on the model surface stays in the transcript above
 * it: the marker reports where the model stopped seeing that history, it does
 * not replace it. The framed checkpoint payload is an instruction envelope
 * written for the model and never renders.
 */
export interface CompactionSummaryNode {
  kind: 'compaction'
  /** Seq of the replacement `user/message` that landed the checkpoint. */
  seq: number
  /** Unix epoch ms of the checkpoint event. */
  time: number
  /** Summary text from the checkpoint's cited `compaction/summary` event; null when
   *  the window cut left that event outside (the marker is then not expandable). */
  summary: string | null
  /** Seq of the loaded `compaction/summary` event, or null when that event is outside the window. */
  summaryEventSeq: number | null
  /** Number of surface items replaced, or null when the summary event is unavailable or malformed. */
  shadowedItemCount: number | null
  /** Estimated token price of the replaced items, or null when the summary event is unavailable or malformed. */
  shadowedTokenCount: number | null
}

/**
 * Fallback for unclaimed append-surface events. The merge-extensible
 * SessionEventMap permits unfamiliar events to retain a raw presentation.
 * Known unsupported developer events throw before fallback selection.
 */
export interface UnknownSurfaceNode {
  kind: 'unknown'
  seq: number
  /** Unix epoch ms from the source session event when known. */
  time: number
  type: string
  data: unknown
}

/**
 * One slash-command lifecycle folded from the log-only `command/run` /
 * `command/done` pair (paired by commandId, mirroring tool call↔result).
 * Log-only events are not surface events, so the command Definition indexes
 * them separately and the Chat builder orders the resulting node by seq. A window cut
 * between the pair soft-falls like tool pairs: a done with no in-window run
 * still builds a node (name/args null), and a run with no done renders as
 * still executing.
 */
export interface CommandNode {
  kind: 'command'
  /** Seq of the command/run event; the done event's seq when only the done is in-window. */
  seq: number
  /** Unix epoch ms of the anchoring event. */
  time: number
  /** Pairing id minted by the host executor. */
  commandId: CommandId
  /** Command name (run payload's structured field); null when the run fell outside the window. */
  name: string | null
  /**
   * Verbatim rawInput after the name, including separator whitespace; null
   * when omitted by the command or when the run fell outside the window.
   */
  args: string | null
  /** Settlement outcome (done payload); null while the command is still executing. */
  outcome: {
    kind: 'success' | 'error'
    text?: string
    /** Earlier authoritative domain event for a richer client-computed presentation. */
    sourceEventSeq?: number
  } | null
}

/** Finalized conversation node union (kind discriminates; seq is the React key). */
export type ConversationNode =
  | UserMessageNode
  | AssistantMessageNode
  | SteeringMessageNode
  | ContextMessageNode
  | ModelRetryNode
  | TurnErrorNode
  | TurnMaxTokensNode
  | ToolResultNode
  | CommandNode
  | CompactionSummaryNode
  | UnknownSurfaceNode

/** Identity and placement shared by tool preparation and dispatch. */
interface ToolCallHead {
  callId: string
  /** Parent Tool call for a PTC dispatch start; absent on a root Session call. */
  parentCallId?: string
  name: string
  turn: number
  step: number
  /** Unix epoch ms when this stage began. */
  time: number
  /** Child calls owned by this call, in dispatch order. */
  subCalls: readonly ToolCallBlock[]
  /** The argument view; see {@link ToolArgs}. */
  args: ToolArgs
}

/**
 * Lazy top-level argument readers shared by preparing, start, and result;
 * {@link PartialArguments} defines field, prefix, length, and completion reads.
 * A preparing view grows in place. Read it during render or view construction,
 * not into independent state keyed only by the args or block object identity.
 * The Definition publishes the initial named block, then republishes when an
 * observed answer changes. Unread fields alone do not request republication.
 * Dispatched views are sealed over finished text or parsed values. The view is
 * empty for a result whose `tool/call` left the loaded window.
 */
export type ToolArgs = PartialArguments

/** A named model call whose complete arguments are not yet available to tool views. */
export interface PreparingToolCall extends ToolCallHead {
  readonly phase: 'preparing'
}

/** A dispatched tool call with complete arguments and no result yet. */
export interface StartedToolCall extends ToolCallHead {
  readonly phase: 'start'
  readonly argsRaw: string
}

/** A tool still preparing or awaiting its result. */
export type RunningToolCall = PreparingToolCall | StartedToolCall

/** One preparing, dispatched, or settled call, recursively owning its child calls. */
export type ToolCallBlock = RunningToolCall | ToolResultNode

/** In-progress assistant output (chunk accumulator product). */
export interface PartialAssistant {
  turn: number
  step: number
  blocks: readonly AssistantBlock[]
}
