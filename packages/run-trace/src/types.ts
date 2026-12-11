import type { CanonicalMessage, ContextCursor } from '@dsh-context-os/context-store'

export interface RunTraceUsage {
  inputTokens?: number
  outputTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
  totalTokens?: number
}

export interface RunTraceRecord {
  version: 1
  runId: string
  workspaceId: string
  cursor: ContextCursor
  startedAt: number
  finishedAt: number
  provider: string
  model: string
  reasoningEffort?: string
  request: {
    messages: CanonicalMessage[]
    prefixHashes: string[]
    toolNames: string[]
  }
  response: {
    finishReason: string
    assistantText?: string
    reasoning?: string
    usage?: RunTraceUsage
    error?: { code?: string; message: string }
    /** Optional raw provider stream records preserved strictly for audit/debugging. */
    rawStream?: unknown[]
  }
  /** Nodes committed to ContextStore as output of this run. */
  producedNodeIds: string[]
}
