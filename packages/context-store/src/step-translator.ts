import { createHash } from 'node:crypto'
import type {
  ContextNodeOrigin,
  ToolCallDisplayMeta,
  ToolCallEntry,
  ToolPairBody,
  ToolResultEntry,
} from './types.ts'

export const INTERRUPTED_TOOL_RESULT_CONTENT = '[Tool execution interrupted before result was recorded]'

export interface IngestModelStepInput {
  turn?: number
  step?: number
  stepId: string
  provider?: string
  model?: string
  assistantText?: string
  reasoning?: string
  toolCalls?: readonly ToolCallEntry[]
  toolResults?: readonly ToolResultEntry[]
  toolEventMeta?: Record<string, ToolCallDisplayMeta>
  replayState?: unknown
  assistantBlocks?: unknown[]
  origin?: ContextNodeOrigin
  interrupted?: boolean
}

export interface IngestedAtomSpec {
  kind: 'reasoning' | 'assistant' | 'tool-pair'
  title: string
  stepId: string
  text?: string
  toolPair?: ToolPairBody
  replayState?: unknown
  replayStateContentHash?: string
  contentBlocks?: unknown[]
  model?: { provider: string; model: string }
  origin?: ContextNodeOrigin
  toolMeta?: Record<string, ToolCallDisplayMeta>
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

/**
 * Compute the canonical replay-signature fingerprint covering ONLY the assistant
 * half of a compiled model step (`reasoning` + `content` + `toolCalls`).
 * Deliberately excludes `tool_result` so editing or pruning tool outputs preserves
 * provider thought signatures / replayState.
 */
export function computeCompiledAssistantReplayHash(parts: {
  reasoning?: string
  content?: string
  toolCalls?: readonly ToolCallEntry[]
}): string {
  const normalizedCalls = (parts.toolCalls ?? []).map((call) => ({
    callId: call.callId,
    name: call.name,
    arguments: call.arguments,
  }))
  return sha256(
    `compiled-assistant-step:${JSON.stringify({
      reasoning: parts.reasoning ?? '',
      content: parts.content ?? '',
      toolCalls: normalizedCalls,
    })}`,
  )
}

function buildStepPrefix(turn?: number, step?: number): string | undefined {
  if (turn !== undefined && step !== undefined) return `Turn ${turn}.${step}`
  if (turn !== undefined) return `Turn ${turn}`
  if (step !== undefined) return `Step ${step}`
  return undefined
}

function summarizeAssistantTitle(text: string, turn?: number, step?: number): string {
  const firstNonEmptyLine = text
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .find((line) => line.length > 0)
  if (firstNonEmptyLine) {
    return firstNonEmptyLine.length > 60 ? `${firstNonEmptyLine.slice(0, 60)}…` : firstNonEmptyLine
  }
  const prefix = buildStepPrefix(turn, step)
  return prefix ? `${prefix} 回复` : 'Assistant'
}

function buildAtomOrigin(
  baseOrigin: ContextNodeOrigin | undefined,
  turn: number | undefined,
  step: number | undefined,
  callId?: string,
): ContextNodeOrigin | undefined {
  const origin: ContextNodeOrigin = baseOrigin ? structuredClone(baseOrigin) : {}
  if (origin.turn === undefined && turn !== undefined) origin.turn = turn
  if (origin.step === undefined && step !== undefined) origin.step = step
  if (callId !== undefined) {
    origin.callIds = [callId]
  } else {
    delete origin.callIds
  }
  return Object.keys(origin).length > 0 ? origin : undefined
}

/**
 * Pure receive-side translator: splits one runtime model step into ordered atomic
 * context-node creation specs (`reasoning` -> `assistant` -> `tool-pair` * N) sharing
 * the same `stepId`, anchoring `replayState` + step-level assistant fingerprint on `atoms[0]`.
 */
export function ingestModelStep(input: IngestModelStepInput): IngestedAtomSpec[] {
  if (typeof input.stepId !== 'string' || input.stepId.trim().length === 0) {
    throw new Error('ingestModelStep requires a non-empty stepId')
  }

  const atoms: IngestedAtomSpec[] = []
  const stepPrefix = buildStepPrefix(input.turn, input.step)
  const modelAttr =
    input.provider && input.model
      ? { provider: input.provider, model: input.model }
      : undefined
  const reasoningText = typeof input.reasoning === 'string' && input.reasoning.length > 0 ? input.reasoning : undefined
  const assistantText =
    typeof input.assistantText === 'string' && input.assistantText.length > 0 ? input.assistantText : undefined
  const toolCalls = Array.isArray(input.toolCalls) ? input.toolCalls : []
  const toolResults = Array.isArray(input.toolResults) ? input.toolResults : []

  if (reasoningText !== undefined) {
    const origin = buildAtomOrigin(input.origin, input.turn, input.step)
    atoms.push({
      kind: 'reasoning',
      title: stepPrefix ? `${stepPrefix} 思考` : '思考',
      stepId: input.stepId,
      text: reasoningText,
      ...(modelAttr !== undefined ? { model: { ...modelAttr } } : {}),
      ...(origin !== undefined ? { origin } : {}),
    })
  }

  if (assistantText !== undefined) {
    const origin = buildAtomOrigin(input.origin, input.turn, input.step)
    atoms.push({
      kind: 'assistant',
      title: summarizeAssistantTitle(assistantText, input.turn, input.step),
      stepId: input.stepId,
      text: assistantText,
      ...(modelAttr !== undefined ? { model: { ...modelAttr } } : {}),
      ...(origin !== undefined ? { origin } : {}),
    })
  }

  if (toolCalls.length > 0) {
    const resultsByCallId = new Map<string, ToolResultEntry>()
    for (const res of toolResults) {
      if (res && typeof res.callId === 'string' && res.callId.length > 0) {
        resultsByCallId.set(res.callId, res)
      }
    }

    for (const call of toolCalls) {
      const clonedCall: ToolCallEntry = {
        callId: call.callId,
        name: call.name,
        arguments: call.arguments,
      }
      const matched = resultsByCallId.get(call.callId)
      const pairedResult: ToolResultEntry = matched
        ? {
            callId: matched.callId,
            name: matched.name || call.name,
            content: matched.content,
            ...(matched.isError !== undefined ? { isError: matched.isError } : {}),
            ...(matched.pruned !== undefined ? { pruned: matched.pruned } : {}),
          }
        : {
            callId: call.callId,
            name: call.name,
            content: INTERRUPTED_TOOL_RESULT_CONTENT,
            isError: true,
          }

      const rawMeta = input.toolEventMeta?.[call.callId]
      const singleToolMeta = rawMeta !== undefined ? { [call.callId]: structuredClone(rawMeta) } : undefined
      const origin = buildAtomOrigin(input.origin, input.turn, input.step, call.callId)

      atoms.push({
        kind: 'tool-pair',
        title: `Tool: ${call.name}`,
        stepId: input.stepId,
        toolPair: {
          call: clonedCall,
          result: pairedResult,
        },
        ...(modelAttr !== undefined ? { model: { ...modelAttr } } : {}),
        ...(origin !== undefined ? { origin } : {}),
        ...(singleToolMeta !== undefined ? { toolMeta: singleToolMeta } : {}),
      })
    }
  }

  const hasAssistantBlocks = Array.isArray(input.assistantBlocks) && input.assistantBlocks.length > 0
  if (input.replayState !== undefined && atoms.length === 0 && hasAssistantBlocks) {
    const origin = buildAtomOrigin(input.origin, input.turn, input.step)
    atoms.push({
      kind: 'reasoning',
      title: stepPrefix ? `${stepPrefix} 思考` : '思考',
      stepId: input.stepId,
      text: '',
      ...(modelAttr !== undefined ? { model: { ...modelAttr } } : {}),
      ...(origin !== undefined ? { origin } : {}),
    })
  }

  if (input.replayState !== undefined && atoms.length > 0) {
    const replayHash = computeCompiledAssistantReplayHash({
      ...(reasoningText !== undefined ? { reasoning: reasoningText } : {}),
      ...(assistantText !== undefined ? { content: assistantText } : {}),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    })
    atoms[0]!.replayState = structuredClone(input.replayState)
    atoms[0]!.replayStateContentHash = replayHash
    if (hasAssistantBlocks) {
      atoms[0]!.contentBlocks = structuredClone(input.assistantBlocks!)
    }
  }

  return atoms
}
