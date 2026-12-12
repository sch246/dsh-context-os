import { estimateCanonicalMessageTokens, estimateTokens, type ContextOp, type MaterializedContext } from '@dsh-context-os/context-store'

interface EditModelSelection {
  provider: string
  model: string
}

export interface EditBudgetFacts {
  selection: EditModelSelection
  contextWindow?: number
  completionTokens: number
  toolTokens: number
}

export interface EditBudgetModelInfo {
  context?: { contextWindow: number }
  defaultMaxTokens?: number
}

interface EditBudgetRequestHeader {
  config: { maxTokens?: number }
  adapterDefaults?: { maxTokens?: boolean }
  tools?: readonly unknown[]
}

interface EditBudgetCounts {
  beforeTokens: number
  afterTokens: number
  deltaTokens: number
}

export type EditBudgetEstimate = EditBudgetCounts & (
  | { status: 'unknown'; reason: 'model-unavailable' | 'context-window-unavailable'; selection?: EditModelSelection }
  | { status: 'within-limit' | 'exceeded'; selection: EditModelSelection; contextWindow: number; completionTokens: number; inputLimit: number }
)

/** Return whether an edit cuts a path inside an owning placement. */
export function isNestedTruncation(op: ContextOp): boolean {
  if (op.type !== 'placement.editAction' && op.type !== 'group.commitDraft') return false
  if (op.mode !== 'branch' && op.mode !== 'replaceSubtree') return false
  return op.type === 'placement.editAction' ? Boolean(op.path?.length) : 'ownerPlacementId' in op
}

/** Resolve the next route's context window and output reservation using the adapter's facts. */
export function createEditBudgetFacts(
  selection: EditModelSelection,
  info: EditBudgetModelInfo,
  header: EditBudgetRequestHeader | undefined,
  initialMaxTokens?: number,
  tools: readonly unknown[] | undefined = header?.tools,
): EditBudgetFacts {
  // AgentLoop removes values marked adapter-derived before applying the next route's defaults.
  const explicitMaxTokens = header === undefined ? initialMaxTokens
    : header.adapterDefaults?.maxTokens === true ? undefined : header.config.maxTokens
  return {
    selection,
    ...(info.context === undefined ? {} : { contextWindow: info.context.contextWindow }),
    completionTokens: explicitMaxTokens ?? info.defaultMaxTokens ?? 0,
    toolTokens: tools?.length ? estimateTokens(JSON.stringify(tools)) : 0,
  }
}

type EffectiveMessages = Pick<MaterializedContext, 'messages' | 'messageEstimatedTokens'>

function messageTokens(materialized: EffectiveMessages): number {
  const { messages, messageEstimatedTokens } = materialized
  if (messageEstimatedTokens?.length === messages.length) {
    return messageEstimatedTokens.reduce((sum, tokens) => sum + tokens, 0)
  }
  return messages.reduce((sum, message) => sum + estimateCanonicalMessageTokens(message), 0)
}

/** Compare effective candidate messages and known tool schemas with the routed model's input allowance. */
export function estimateEditBudget(
  before: EffectiveMessages,
  after: EffectiveMessages,
  facts?: EditBudgetFacts,
): EditBudgetEstimate {
  const toolTokens = facts?.toolTokens ?? 0
  const beforeTokens = messageTokens(before) + toolTokens
  const afterTokens = messageTokens(after) + toolTokens
  const counts = { beforeTokens, afterTokens, deltaTokens: afterTokens - beforeTokens }
  if (!facts) return { ...counts, status: 'unknown', reason: 'model-unavailable' }
  const { contextWindow, completionTokens, selection } = facts
  if (contextWindow === undefined) {
    return { ...counts, status: 'unknown', reason: 'context-window-unavailable', selection }
  }
  const inputLimit = contextWindow - completionTokens
  return {
    ...counts,
    status: afterTokens > inputLimit ? 'exceeded' : 'within-limit',
    selection,
    contextWindow,
    completionTokens,
    inputLimit,
  }
}

export class EditBudgetExceededError extends Error {
  readonly code = 'CONTEXT_EDIT_BUDGET_EXCEEDED'

  readonly budget: EditBudgetEstimate

  constructor(budget: EditBudgetEstimate) {
    super('截断后的上下文估算超过当前模型输入预算。')
    this.name = 'EditBudgetExceededError'
    this.budget = budget
  }
}
