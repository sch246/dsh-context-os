import {
  estimateTokens,
  isStrongSignatureReplayState,
  type ToolCallDisplayMeta,
  type ToolCallEntry,
  type ToolResultEntry,
} from '@dsh-context-os/context-store'
import { detectExternalArchiveMarker } from './competing-compressors.ts'

export interface IngressProjectionPolicy {
  readonly enabled: boolean
  readonly policyVersion: string
  /** Enable L1 ingress archiving of oversized tool results. Default true. */
  readonly ingressArchiveEnabled: boolean
  /** Minimum raw result estimated tokens for L1 ingress archive. Default 1000. */
  readonly ingressArchiveMinTokens: number
  /** Higher token threshold for error tool results so stack traces stay visible. Default 1500. */
  readonly ingressArchiveErrorMinTokens: number
  /** Enable call-side argument folding for context_* echo and large write/edit tools. Default true. */
  readonly callArgFoldEnabled: boolean
  /** Minimum argument estimated tokens to fold context_fold/context_edit/context_prune_tool echo. Default 150. */
  readonly callEchoMinTokens: number
  /** Minimum argument estimated tokens to fold write/edit tool input arguments. Default 600. */
  readonly callWriteMinTokens: number
  /** Optional adaptive skip list for L1 result archiving (from unified rule store). */
  readonly skipResultTools?: readonly string[]
  /** Optional per-tool L1 minTokens override map (toolName -> minTokens). */
  readonly toolResultMinTokens?: Readonly<Record<string, number>>
  /** Optional extra tool names treated as echo-folding targets. */
  readonly extraEchoTools?: readonly string[]
  /** Optional extra tool names treated as write/edit argument-folding targets. */
  readonly extraWriteTools?: readonly string[]
  /** Optional adaptive skip list for call-side argument folding. */
  readonly skipCallTools?: readonly string[]
}

export const DEFAULT_INGRESS_PROJECTION_POLICY: IngressProjectionPolicy = {
  enabled: true,
  policyVersion: 'l1-v2',
  ingressArchiveEnabled: true,
  ingressArchiveMinTokens: 1000,
  ingressArchiveErrorMinTokens: 1500,
  callArgFoldEnabled: true,
  callEchoMinTokens: 150,
  callWriteMinTokens: 600,
}

const CONTEXT_ECHO_TOOLS = new Set([
  'context_fold',
  'context_edit',
  'context_prune_tool',
])

const CONTEXT_OWN_EXCLUDED_RESULT_TOOLS = new Set([
  'context_read_frozen',
  'context_map',
  'context_search',
  'context_sessions',
  'context_fold',
  'context_unfold',
  'context_edit',
  'context_prune_tool',
  'context_pin',
  'context_omit',
  'context_restore',
  'context_undo',
  'context_branch',
  'context_switch',
  'context_slice',
])

const LARGE_WRITE_EDIT_TOOLS = new Set([
  'write',
  'write_file',
  'edit',
  'edit_file',
  'patch_file',
  'replace_file_content',
  'multi_replace_file_content',
  'write_to_file',
])

const SHELL_LIKE_TOOLS = new Set([
  'bash',
  'run_command',
  'shell',
  'exec',
  'remote_exec',
  'terminal',
])

const FILE_READ_TOOLS = new Set([
  'read',
  'read_file',
  'view_file',
  'cat',
])

function clampText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text
  return `${text.slice(0, maxChars)}…`
}

function summarizeJsonValue(value: unknown, depth: number, maxDepth: number): unknown {
  if (value === null || typeof value === 'boolean' || typeof value === 'number') {
    return value
  }
  if (typeof value === 'string') {
    return value.length > 80 ? `<string:${value.length} chars> ${value.slice(0, 60)}…` : value
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return []
    if (depth >= maxDepth) return `<array:${value.length} items>`
    const sampleCount = Math.min(value.length, 2)
    const sample = value.slice(0, sampleCount).map((item) => summarizeJsonValue(item, depth + 1, maxDepth))
    if (value.length > sampleCount) {
      sample.push(`… (+${value.length - sampleCount} more items)`)
    }
    return sample
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>)
    if (keys.length === 0) return {}
    if (depth >= maxDepth) return `<object:${keys.length} keys: ${keys.slice(0, 6).join(', ')}${keys.length > 6 ? ', …' : ''}>`
    const out: Record<string, unknown> = {}
    const maxKeys = depth === 0 ? 20 : 10
    for (const key of keys.slice(0, maxKeys)) {
      out[key] = summarizeJsonValue((value as Record<string, unknown>)[key], depth + 1, maxDepth)
    }
    if (keys.length > maxKeys) {
      out['…'] = `(+${keys.length - maxKeys} more keys)`
    }
    return out
  }
  return String(value)
}

/**
 * Deterministic structural JSON skeleton for both L1 ingress previews and
 * `context_read_frozen({ view: 'skeleton' })`. Returns null if input is not valid JSON.
 */
export function buildJsonSkeleton(raw: string, maxChars = 1800): string | null {
  const trimmed = raw.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return null
  try {
    const parsed = JSON.parse(trimmed) as unknown
    const skeleton = summarizeJsonValue(parsed, 0, 2)
    const formatted = JSON.stringify(skeleton, null, 2)
    return clampText(formatted, maxChars)
  } catch {
    return null
  }
}

const OUTLINE_LINE_PATTERN =
  /^\s*(?:#{1,4}\s+\S|export\s+(?:default\s+)?(?:async\s+)?(?:function|class|interface|type|const|enum)\s+\w+|(?:async\s+)?function\s+\w+|class\s+\w+|def\s+\w+|interface\s+\w+|type\s+\w+\s*=|describe\(|it\()/

/**
 * Deterministic outline skeleton for code / markdown / log text.
 */
export function buildTextOutlineSkeleton(raw: string, maxChars = 1800): string {
  const lines = raw.split(/\r?\n/)
  const hits: string[] = []
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!
    if (OUTLINE_LINE_PATTERN.test(line)) {
      hits.push(`L${i + 1}: ${clampText(line.trimEnd(), 120)}`)
      if (hits.length >= 40) break
    }
  }
  if (hits.length === 0) {
    const head = lines.slice(0, 12).map((l, idx) => `L${idx + 1}: ${clampText(l, 120)}`)
    const tailStart = Math.max(head.length, lines.length - 8)
    const tail = lines.slice(tailStart).map((l, idx) => `L${tailStart + idx + 1}: ${clampText(l, 120)}`)
    const body = tailStart > head.length
      ? [...head, `… (${tailStart - head.length} lines omitted) …`, ...tail].join('\n')
      : head.join('\n')
    return clampText(`Lines: ${lines.length}\n${body}`, maxChars)
  }
  return clampText(
    `Total lines: ${lines.length} | Outline (${hits.length} landmarks):\n${hits.join('\n')}`,
    maxChars,
  )
}

function hasNonTextRichBlocks(meta: ToolCallDisplayMeta | undefined): boolean {
  const blocks = meta?.contentBlocks
  if (!Array.isArray(blocks) || blocks.length === 0) return false
  return blocks.some((b) => {
    if (!b || typeof b !== 'object') return false
    const type = (b as { type?: unknown }).type
    return type !== undefined && type !== 'text'
  })
}

function buildL1ResultPreview(call: ToolCallEntry, result: ToolResultEntry): { text: string; rule: string } {
  const raw = result.content
  const lines = raw.split(/\r?\n/)
  const totalLines = lines.length
  const totalChars = raw.length
  const rawTokens = estimateTokens(raw)
  const footer =
    `\n[L1 归档预览 · 原文 ${totalLines} 行 / ${totalChars} chars (~${rawTokens}t) 已完整保留 · 按需回读: context_read_frozen({ callId: "${result.callId}", lines: [1, 80] | query: "..." | view: "skeleton" })]`

  const jsonSkel = buildJsonSkeleton(raw, 1200)
  if (jsonSkel !== null) {
    return {
      rule: 'l1-ingress:json',
      text: `[JSON 结构视图]\n${jsonSkel}${footer}`,
    }
  }

  const toolName = (result.name || call.name).toLowerCase()

  if (SHELL_LIKE_TOOLS.has(toolName) || result.isError) {
    const headCount = 10
    const tailCount = result.isError ? 24 : 16
    const head = lines.slice(0, headCount)
    const middleStart = headCount
    const middleEnd = Math.max(headCount, totalLines - tailCount)
    const signalLines: string[] = []
    for (let i = middleStart; i < middleEnd; i += 1) {
      const l = lines[i]!
      if (/\b(?:FAIL|ERROR|Error|Exception|AssertionError|exit code|passed|failed)\b|✖|✗|✓/.test(l)) {
        signalLines.push(`L${i + 1}: ${clampText(l, 140)}`)
        if (signalLines.length >= 10) break
      }
    }
    const tail = lines.slice(middleEnd)
    const sections: string[] = [head.join('\n')]
    if (middleEnd > headCount) {
      sections.push(`… (省略中间 ${middleEnd - headCount} 行) …`)
    }
    if (signalLines.length > 0) {
      sections.push(`[关键诊断行]\n${signalLines.join('\n')}`)
    }
    if (tail.length > 0 && middleEnd > 0) {
      sections.push(tail.join('\n'))
    }
    const previewBody = clampText(sections.join('\n'), 1600)
    return {
      rule: result.isError ? 'l1-ingress:error' : 'l1-ingress:shell',
      text: `${previewBody}${footer}`,
    }
  }

  if (FILE_READ_TOOLS.has(toolName)) {
    const head = lines.slice(0, 16).join('\n')
    const tailStart = Math.max(16, totalLines - 6)
    const tail = tailStart < totalLines ? lines.slice(tailStart).join('\n') : ''
    const outlineHits: string[] = []
    for (let i = 16; i < tailStart; i += 1) {
      const l = lines[i]!
      if (OUTLINE_LINE_PATTERN.test(l)) {
        outlineHits.push(`L${i + 1}: ${clampText(l.trimEnd(), 100)}`)
        if (outlineHits.length >= 12) break
      }
    }
    const parts = [head]
    if (outlineHits.length > 0) {
      parts.push(`[符号大纲]\n${outlineHits.join('\n')}`)
    }
    if (tail) {
      parts.push(`… (省略中间内容) …\n${tail}`)
    }
    return {
      rule: 'l1-ingress:file',
      text: `${clampText(parts.join('\n'), 1600)}${footer}`,
    }
  }

  // Generic high-volume tool output (grep / glob / web_fetch / MCP)
  const head = lines.slice(0, 14).join('\n')
  const tailStart = Math.max(14, totalLines - 8)
  const tail = tailStart < totalLines ? lines.slice(tailStart).join('\n') : ''
  const body = tail
    ? `${head}\n… (省略中间 ${tailStart - 14} 行) …\n${tail}`
    : head
  return {
    rule: 'l1-ingress:text',
    text: `${clampText(body, 1500)}${footer}`,
  }
}

/**
 * Fold context compression/edit tool call arguments to eliminate echo duplication
 * while preserving target identifiers and a leading summary/content prefix (~160 chars)
 * so the model immediately perceives the correspondence with the compressed/edited block.
 */
function buildContextEchoCallProjection(call: ToolCallEntry): string | null {
  try {
    const parsed = JSON.parse(call.arguments) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const next: Record<string, unknown> = {}
    let foldedAny = false
    for (const [k, v] of Object.entries(parsed)) {
      if (
        typeof v === 'string'
        && estimateTokens(v) >= 80
        && (k === 'summaryText' || k === 'content' || k === 'text' || k === 'reasoning')
      ) {
        const lineCount = v.split(/\r?\n/).length
        const rawTok = estimateTokens(v)
        const prefix = clampText(v.trim().replace(/\s+/g, ' '), 100)
        next[k] = `${prefix} [回声已折叠 · ${lineCount}行/~${rawTok}t · 回读: context_read_frozen({ callId: "${call.callId}", target: "arguments" })]`
        foldedAny = true
      } else {
        next[k] = v
      }
    }
    if (!foldedAny) return null
    const projected = JSON.stringify(next)
    return estimateTokens(projected) + 40 < estimateTokens(call.arguments) ? projected : null
  } catch {
    return null
  }
}

/**
 * Fold oversized write/edit tool input arguments into compact valid JSON while
 * keeping path/target metadata and a brief head snippet. Strictly paired with
 * mutual-exclusion so the tool's output stays completely un-archived!
 */
function buildLargeWriteCallProjection(call: ToolCallEntry): string | null {
  try {
    const parsed = JSON.parse(call.arguments) as Record<string, unknown>
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const next: Record<string, unknown> = {}
    let foldedAny = false
    for (const [k, v] of Object.entries(parsed)) {
      if (
        typeof v === 'string'
        && estimateTokens(v) >= 120
        && /^(?:content|Content|new_string|old_string|Replacement|Target|ReplacementContent|TargetContent|CodeContent|patch|diff)$/i.test(k)
      ) {
        const lines = v.split(/\r?\n/).length
        const rawTok = estimateTokens(v)
        const head = clampText(v.trim().replace(/\s+/g, ' '), 80)
        next[k] = `[写入参数已折叠 · ${lines}行/~${rawTok}t · 首段: ${head} · 回读: context_read_frozen({ callId: "${call.callId}", target: "arguments" })]`
        foldedAny = true
      } else if (Array.isArray(v) && /^(?:Edits|edits|ReplacementChunks)$/i.test(k) && estimateTokens(JSON.stringify(v)) >= 250) {
        next[k] = `[${v.length} 处编辑已折叠 · 回读: context_read_frozen({ callId: "${call.callId}", target: "arguments" })]`
        foldedAny = true
      } else {
        next[k] = v
      }
    }
    if (!foldedAny) return null
    const projected = JSON.stringify(next)
    return estimateTokens(projected) + 80 < estimateTokens(call.arguments) ? projected : null
  } catch {
    return null
  }
}

export interface StepIngressProjectionInput {
  readonly calls: readonly ToolCallEntry[]
  readonly results: readonly ToolResultEntry[]
  readonly toolMeta?: Readonly<Record<string, ToolCallDisplayMeta>> | undefined
  readonly pinnedCallIds?: ReadonlySet<string> | undefined
  readonly replayState?: unknown
  readonly policy?: Partial<IngressProjectionPolicy> | undefined
}

export interface PlannedCallProjection {
  readonly callId: string
  readonly rawArguments: string
  readonly text: string
  readonly rule: string
  readonly policyVersion: string
}

export interface PlannedResultProjection {
  readonly callId: string
  readonly rawContent: string
  readonly text: string
  readonly rule: string
  readonly policyVersion: string
}

export interface StepIngressProjectionPlan {
  readonly callProjections: readonly PlannedCallProjection[]
  readonly resultProjections: readonly PlannedResultProjection[]
  readonly strongSignatureDetected: boolean
}

/**
 * Pure, deterministic planner run during `onStepCommitted` (0 suffix, 0 LLM, 0 cache break).
 * Enforces the strict mutual-exclusion invariant: a single tool call NEVER folds both its
 * input arguments and its output result.
 */
export function planStepIngressProjections(
  input: StepIngressProjectionInput,
): StepIngressProjectionPlan {
  const policy: IngressProjectionPolicy = {
    ...DEFAULT_INGRESS_PROJECTION_POLICY,
    ...(input.policy ?? {}),
  }
  const strongSignatureDetected = isStrongSignatureReplayState(input.replayState)
  if (!policy.enabled) {
    return { callProjections: [], resultProjections: [], strongSignatureDetected }
  }

  const callById = new Map<string, ToolCallEntry>(input.calls.map((c) => [c.callId, c]))
  const resultById = new Map<string, ToolResultEntry>(input.results.map((r) => [r.callId, r]))

  const callProjections: PlannedCallProjection[] = []
  const resultProjections: PlannedResultProjection[] = []
  const callFoldedIds = new Set<string>()

  const skipCallSet = new Set((policy.skipCallTools ?? []).map((s) => s.toLowerCase()))
  const extraEchoSet = new Set((policy.extraEchoTools ?? []).map((s) => s.toLowerCase()))
  const extraWriteSet = new Set((policy.extraWriteTools ?? []).map((s) => s.toLowerCase()))
  const skipResultSet = new Set((policy.skipResultTools ?? []).map((s) => s.toLowerCase()))
  const perToolResultMin = new Map<string, number>(
    Object.entries(policy.toolResultMinTokens ?? {}).map(([k, v]) => [k.toLowerCase(), v]),
  )

  // 1) Evaluate call-side argument folding first
  if (policy.callArgFoldEnabled) {
    for (const call of input.calls) {
      if (!call.callId || input.pinnedCallIds?.has(call.callId)) continue
      const result = resultById.get(call.callId)
      if (!result || result.isError) continue

      const lowerName = call.name.toLowerCase()
      if (skipCallSet.has(lowerName)) continue
      const argTokens = estimateTokens(call.arguments)
      if ((CONTEXT_ECHO_TOOLS.has(lowerName) || extraEchoSet.has(lowerName)) && argTokens >= policy.callEchoMinTokens) {
        const projectedArgs = buildContextEchoCallProjection(call)
        if (projectedArgs !== null) {
          callProjections.push({
            callId: call.callId,
            rawArguments: call.arguments,
            text: projectedArgs,
            rule: strongSignatureDetected ? 'call-echo:strong-sig' : 'call-echo',
            policyVersion: policy.policyVersion,
          })
          callFoldedIds.add(call.callId)
        }
        continue
      }

      if (
        (LARGE_WRITE_EDIT_TOOLS.has(lowerName) || extraWriteSet.has(lowerName))
        && argTokens >= policy.callWriteMinTokens
        && result.content.trim().length > 0
      ) {
        const projectedArgs = buildLargeWriteCallProjection(call)
        if (projectedArgs !== null) {
          callProjections.push({
            callId: call.callId,
            rawArguments: call.arguments,
            text: projectedArgs,
            rule: strongSignatureDetected ? 'call-write:strong-sig' : 'call-write',
            policyVersion: policy.policyVersion,
          })
          callFoldedIds.add(call.callId)
        }
      }
    }
  }

  // 2) Evaluate L1 ingress result archiving — STRICTLY EXCLUDING any callId whose arguments were folded!
  if (policy.ingressArchiveEnabled) {
    for (const result of input.results) {
      if (!result.callId) continue
      if (callFoldedIds.has(result.callId)) continue // Mutual-exclusion invariant
      if (input.pinnedCallIds?.has(result.callId)) continue
      const call = callById.get(result.callId)
      const toolName = (result.name || call?.name || '').toLowerCase()
      if (CONTEXT_OWN_EXCLUDED_RESULT_TOOLS.has(toolName) || skipResultSet.has(toolName)) continue
      if (hasNonTextRichBlocks(input.toolMeta?.[result.callId])) continue
      if (detectExternalArchiveMarker(result.content)) continue

      const toolOverride = perToolResultMin.get(toolName)
      const thresholdTokens = toolOverride !== undefined
        ? toolOverride
        : result.isError
          ? policy.ingressArchiveErrorMinTokens
          : policy.ingressArchiveMinTokens
      const rawTokens = estimateTokens(result.content)
      if (rawTokens < thresholdTokens) continue

      const preview = buildL1ResultPreview(
        call ?? { callId: result.callId, name: result.name, arguments: '{}' },
        result,
      )
      // Only project if preview actually saves meaningful tokens
      if (estimateTokens(preview.text) + 80 >= rawTokens) continue
      resultProjections.push({
        callId: result.callId,
        rawContent: result.content,
        text: preview.text,
        rule: preview.rule,
        policyVersion: policy.policyVersion,
      })
    }
  }

  return {
    callProjections,
    resultProjections,
    strongSignatureDetected,
  }
}
