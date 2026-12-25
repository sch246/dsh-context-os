/**
 * Deterministic L2 Projectors & Suffix-Cost Batch Flush Queue + Silent-Miss Detector.
 *
 * Design principles:
 * - Zero LLM calls on the hot path.
 * - Never touches shared history before the last fork point (strictly branch-exclusive suffix).
 * - Never overwrites pinned nodes, explicit user projections, or human-expanded overlays.
 * - Strictly enforces mutual exclusion (never folds both input and output on one callId).
 * - No floor protection: flushes pending L2 candidates either on natural invalidation piggyback
 *   (0 extra cache cost) or when suffix payback batching breaks even (`saved * steps >= suffix * mult`),
 *   recording every flush as an L2 completeness metric for nightly reflection.
 */

import {
  computeToolCallOverlayKey,
  computeToolResultOverlayKey,
  effectiveChildren,
  estimateTokens,
  type ContextWorkspaceStore,
  type ToolCallEntry,
  type ToolResultEntry,
} from '@dsh-context-os/context-store'
import {
  matchesToolPattern,
  type UnifiedCompressionRules,
} from './compression-rules.ts'
import type { CompressionTelemetryLog } from './regret-telemetry.ts'

const READ_TOOLS = new Set(['read', 'read_file', 'view_file'])
const SHELL_TOOLS = new Set(['bash', 'run_command', 'shell', 'exec'])
const IDEMPOTENT_READ_SEARCH_TOOLS = new Set([
  'read',
  'read_file',
  'view_file',
  'grep',
  'glob',
  'find_by_name',
  'grep_search',
])

interface ActiveToolRecord {
  readonly entryIndex: number
  readonly nodeId: string
  readonly pinned: boolean
  readonly call: ToolCallEntry
  readonly result: ToolResultEntry
  readonly stepOrder: number
}

interface ParsedReadRange {
  readonly path: string
  readonly startLine: number
  readonly endLine: number
}

export interface PendingL2Candidate {
  readonly entryIndex: number
  readonly nodeId: string
  readonly callId: string
  readonly toolName: string
  readonly side: 'result' | 'call'
  readonly rawText: string
  readonly projectedText: string
  readonly rule: string
  readonly savedTokens: number
}

export interface L2BatchEvaluation {
  readonly candidates: readonly PendingL2Candidate[]
  readonly flushed: boolean
  readonly trigger?: 'piggyback' | 'payback-batch'
  readonly flushedCount: number
  readonly savedTokens: number
  readonly suffixTokens: number
}

function safeParseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

export function parseReadToolRange(toolName: string, rawArgs: string): ParsedReadRange | null {
  if (!READ_TOOLS.has(toolName.toLowerCase())) return null
  const obj = safeParseJsonObject(rawArgs)
  if (!obj) return null
  const pathVal = obj['path'] ?? obj['file_path'] ?? obj['Path'] ?? obj['AbsolutePath']
  if (typeof pathVal !== 'string' || !pathVal.trim()) return null
  const normPath = pathVal.trim()

  const startNum = obj['StartLine'] ?? obj['start_line'] ?? obj['start'] ?? obj['offset']
  const endNum = obj['EndLine'] ?? obj['end_line'] ?? obj['end']
  const limitNum = obj['limit']

  if (typeof startNum === 'number' && Number.isFinite(startNum)) {
    const s = Math.max(0, Math.trunc(startNum))
    if (typeof endNum === 'number' && Number.isFinite(endNum)) {
      return { path: normPath, startLine: s, endLine: Math.max(s, Math.trunc(endNum)) }
    }
    if (typeof limitNum === 'number' && Number.isFinite(limitNum) && limitNum > 0) {
      return { path: normPath, startLine: s, endLine: s + Math.trunc(limitNum) }
    }
    return { path: normPath, startLine: s, endLine: Number.POSITIVE_INFINITY }
  }
  if (typeof endNum === 'number' && Number.isFinite(endNum)) {
    return { path: normPath, startLine: 0, endLine: Math.max(0, Math.trunc(endNum)) }
  }
  // Full-file read covers all line ranges
  return { path: normPath, startLine: 0, endLine: Number.POSITIVE_INFINITY }
}

export function parseShellCommandKey(toolName: string, rawArgs: string): string | null {
  if (!SHELL_TOOLS.has(toolName.toLowerCase())) return null
  const obj = safeParseJsonObject(rawArgs)
  if (!obj) return null
  const cmd = obj['command'] ?? obj['cmd'] ?? obj['CommandLine']
  if (typeof cmd !== 'string' || !cmd.trim()) return null
  const cwd = obj['cwd'] ?? obj['Cwd'] ?? ''
  const normCmd = cmd.trim().replace(/\s+/g, ' ')
  const normCwd = typeof cwd === 'string' ? cwd.trim() : ''
  return `shell:${normCwd}::${normCmd}`
}

export function canonicalIdempotentKey(toolName: string, rawArgs: string): string | null {
  const lower = toolName.toLowerCase()
  if (!IDEMPOTENT_READ_SEARCH_TOOLS.has(lower)) return null
  const readRange = parseReadToolRange(lower, rawArgs)
  if (readRange) {
    return `read:${readRange.path}:${readRange.startLine}-${Number.isFinite(readRange.endLine) ? readRange.endLine : 'EOF'}`
  }
  const obj = safeParseJsonObject(rawArgs)
  if (!obj) return null
  const stableKeys = Object.keys(obj).sort()
  const normalized: Record<string, unknown> = {}
  for (const k of stableKeys) normalized[k] = obj[k]
  return `${lower}:${JSON.stringify(normalized)}`
}

/**
 * Find the index in active entries AFTER the last fork point (branch-exclusive suffix).
 * Any placement that has >1 child placements in the graph is a fork point.
 */
function findExclusiveStartIndex(store: ContextWorkspaceStore): number {
  const graph = store.getGraph()
  const { entries } = store.getCompiledActiveView()
  const childCountByParent = new Map<string, number>()
  for (const placement of Object.values(graph.placements)) {
    if (placement.parentId) {
      childCountByParent.set(
        placement.parentId,
        (childCountByParent.get(placement.parentId) ?? 0) + 1,
      )
    }
  }
  let exclusiveStart = 0
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!
    if (entry.kind === 'placement' && (childCountByParent.get(entry.placementId) ?? 0) > 1) {
      exclusiveStart = i + 1
    }
  }
  return exclusiveStart
}

function collectActiveTools(store: ContextWorkspaceStore): {
  entriesLength: number
  entryTokens: number[]
  tools: ActiveToolRecord[]
} {
  const graph = store.getGraph()
  const { entries } = store.getCompiledActiveView()
  const overlay = store.getProjectionOverlay()
  const tools: ActiveToolRecord[] = []
  const entryTokens: number[] = new Array(entries.length).fill(0)
  let stepOrder = 0

  const visitNode = (nodeId: string, entryIndex: number, inheritedPinned: boolean) => {
    const node = graph.nodes[nodeId]
    if (!node) return
    const pinned = inheritedPinned || Boolean(node.pinned)
    if (node.kind === 'container') {
      for (const childId of effectiveChildren(node)) {
        visitNode(childId, entryIndex, pinned)
      }
      return
    }

    const body = store.getNodeBody(node.id)
    if (node.kind === 'tool-pair' && body?.toolPair) {
      stepOrder += 1
      const { call, result } = body.toolPair
      const callOv = overlay.get(computeToolCallOverlayKey(call.callId, call.arguments))
      const resOv = overlay.get(computeToolResultOverlayKey(result.callId, result.content))
      const effCall = callOv?.state === 'projected' ? callOv.text : call.arguments
      const effRes = result.projection?.text ?? (resOv?.state === 'projected' ? resOv.text : result.content)
      entryTokens[entryIndex] = (entryTokens[entryIndex] ?? 0) + estimateTokens(effCall) + estimateTokens(effRes)
      tools.push({ entryIndex, nodeId: node.id, pinned, call, result, stepOrder })
      return
    }
    if (node.kind === 'tool-exchange' && body?.toolExchange) {
      stepOrder += 1
      const resByCall = new Map(body.toolExchange.results.map((r) => [r.callId, r]))
      for (const call of body.toolExchange.calls) {
        const result = resByCall.get(call.callId)
        if (!result) continue
        const callOv = overlay.get(computeToolCallOverlayKey(call.callId, call.arguments))
        const resOv = overlay.get(computeToolResultOverlayKey(result.callId, result.content))
        const effCall = callOv?.state === 'projected' ? callOv.text : call.arguments
        const effRes = result.projection?.text ?? (resOv?.state === 'projected' ? resOv.text : result.content)
        entryTokens[entryIndex] = (entryTokens[entryIndex] ?? 0) + estimateTokens(effCall) + estimateTokens(effRes)
        tools.push({ entryIndex, nodeId: node.id, pinned, call, result, stepOrder })
      }
      return
    }

    const txt = body?.text ?? node.inlineText ?? ''
    entryTokens[entryIndex] = (entryTokens[entryIndex] ?? 0) + estimateTokens(txt)
  }

  for (let i = 0; i < entries.length; i += 1) {
    visitNode(entries[i]!.nodeId, i, false)
  }

  return { entriesLength: entries.length, entryTokens, tools }
}

/**
 * Plan deterministic L2 projection candidates across branch-exclusive active tool nodes,
 * then decide whether to flush immediately (piggyback or suffix payback break-even).
 */
export function evaluateAndFlushL2Batch(input: {
  readonly store: ContextWorkspaceStore
  readonly sessionId: string
  readonly rules: UnifiedCompressionRules
  readonly telemetry?: CompressionTelemetryLog
  /** True when the prefix was already naturally invalidated at/before candidate points (0 extra cache cost). */
  readonly naturalInvalidation?: boolean
  /** Force evaluation flush (e.g. manual audit/test). */
  readonly forceFlush?: boolean
}): L2BatchEvaluation {
  const { store, sessionId, rules, telemetry } = input
  if (!rules.l2.enabled) {
    return { candidates: [], flushed: false, flushedCount: 0, savedTokens: 0, suffixTokens: 0 }
  }

  const exclusiveStart = findExclusiveStartIndex(store)
  const { entryTokens, tools } = collectActiveTools(store)
  if (tools.length === 0) {
    return { candidates: [], flushed: false, flushedCount: 0, savedTokens: 0, suffixTokens: 0 }
  }

  const overlay = store.getProjectionOverlay()
  const maxStepOrder = tools[tools.length - 1]!.stepOrder
  const candidatesByCallId = new Map<string, PendingL2Candidate>()

  const isResultEligible = (rec: ActiveToolRecord): boolean => {
    if (rec.pinned || rec.entryIndex < exclusiveStart) return false
    if (rec.result.projection || rec.result.pruned) return false
    const callOv = overlay.get(computeToolCallOverlayKey(rec.call.callId, rec.call.arguments))
    // Strict mutual exclusion: never fold result if call arguments are already projected!
    if (callOv && callOv.state === 'projected') return false
    const resOv = overlay.get(computeToolResultOverlayKey(rec.result.callId, rec.result.content))
    // Respect human expand & already-projected overlays
    if (resOv) return false
    return true
  }

  const isCallEligible = (rec: ActiveToolRecord): boolean => {
    if (rec.pinned || rec.entryIndex < exclusiveStart) return false
    if (rec.result.projection || rec.result.pruned) return false
    const resOv = overlay.get(computeToolResultOverlayKey(rec.result.callId, rec.result.content))
    if (resOv && resOv.state === 'projected') return false
    const callOv = overlay.get(computeToolCallOverlayKey(rec.call.callId, rec.call.arguments))
    if (callOv) return false
    return true
  }

  // 1) Deterministic projector: superseded-read
  // Strictly same path + newer non-error read range covers older read range (NEVER edit -> read!).
  if (rules.l2.supersededRead) {
    const readsByPath = new Map<string, Array<{ rec: ActiveToolRecord; range: ParsedReadRange }>>()
    for (const rec of tools) {
      const range = parseReadToolRange(rec.call.name, rec.call.arguments)
      if (!range) continue
      const list = readsByPath.get(range.path) ?? []
      list.push({ rec, range })
      readsByPath.set(range.path, list)
    }
    for (const list of readsByPath.values()) {
      if (list.length < 2) continue
      for (let i = 0; i < list.length - 1; i += 1) {
        const older = list[i]!
        if (!isResultEligible(older.rec)) continue
        const rawTokens = estimateTokens(older.rec.result.content)
        if (rawTokens < rules.l2.minCandidateTokens) continue

        // Find the newest later non-error read covering older.range
        let superseding: ActiveToolRecord | undefined
        for (let j = list.length - 1; j > i; j -= 1) {
          const newer = list[j]!
          if (newer.rec.result.isError) continue
          if (newer.range.startLine <= older.range.startLine && newer.range.endLine >= older.range.endLine) {
            superseding = newer.rec
            break
          }
        }
        if (!superseding) continue
        const projectedText =
          `[L2 已由后续读取取代 · ${older.range.path} · 详见 callId: ${superseding.call.callId} · 原文 (~${rawTokens}t) 仍可 context_read_frozen({ callId: "${older.rec.call.callId}" })]`
        const savedTokens = rawTokens - estimateTokens(projectedText)
        if (savedTokens >= 60) {
          candidatesByCallId.set(older.rec.call.callId, {
            entryIndex: older.rec.entryIndex,
            nodeId: older.rec.nodeId,
            callId: older.rec.call.callId,
            toolName: older.rec.call.name,
            side: 'result',
            rawText: older.rec.result.content,
            projectedText,
            rule: 'l2:superseded-read',
            savedTokens,
          })
        }
      }
    }
  }

  // 2) Deterministic projector: superseded-cmd (same normalized shell cmd + cwd)
  if (rules.l2.supersededCmd) {
    const cmdsByKey = new Map<string, ActiveToolRecord[]>()
    for (const rec of tools) {
      const key = parseShellCommandKey(rec.call.name, rec.call.arguments)
      if (!key) continue
      const list = cmdsByKey.get(key) ?? []
      list.push(rec)
      cmdsByKey.set(key, list)
    }
    for (const list of cmdsByKey.values()) {
      if (list.length < 2) continue
      const newest = list[list.length - 1]!
      if (newest.result.isError) continue
      for (let i = 0; i < list.length - 1; i += 1) {
        const older = list[i]!
        if (candidatesByCallId.has(older.call.callId) || !isResultEligible(older)) continue
        const rawTokens = estimateTokens(older.result.content)
        if (rawTokens < rules.l2.minCandidateTokens) continue
        const projectedText =
          `[L2 同命令重跑已取代 · ${older.call.name} · 最新结果见 callId: ${newest.call.callId} · 旧输出 (~${rawTokens}t) 仍可 context_read_frozen({ callId: "${older.call.callId}" })]`
        const savedTokens = rawTokens - estimateTokens(projectedText)
        if (savedTokens >= 60) {
          candidatesByCallId.set(older.call.callId, {
            entryIndex: older.entryIndex,
            nodeId: older.nodeId,
            callId: older.call.callId,
            toolName: older.call.name,
            side: 'result',
            rawText: older.result.content,
            projectedText,
            rule: 'l2:superseded-cmd',
            savedTokens,
          })
        }
      }
    }
  }

  // 3) Agent-authored unified custom L2 rules (Gaben principle: open to agent & nightly reflection)
  for (const custom of rules.l2.customRules) {
    if (!custom.enabled) continue
    for (const rec of tools) {
      if (candidatesByCallId.has(rec.call.callId)) continue
      if (!matchesToolPattern(rec.call.name, custom.toolPattern)) continue
      const ageSteps = maxStepOrder - rec.stepOrder
      if (ageSteps < custom.minAgeSteps) continue

      if (custom.side === 'call') {
        if (!isCallEligible(rec)) continue
        const rawTokens = estimateTokens(rec.call.arguments)
        if (rawTokens < custom.minTokens) continue
        const headChars = Math.min(custom.previewMaxChars ?? 100, 200)
        const head = rec.call.arguments.slice(0, headChars).replace(/\s+/g, ' ')
        const projectedText = JSON.stringify({
          _foldedBy: `l2:custom:${custom.id}`,
          preview: head,
          readBack: `context_read_frozen({ callId: "${rec.call.callId}", target: "arguments" })`,
        })
        const savedTokens = rawTokens - estimateTokens(projectedText)
        if (savedTokens >= 40) {
          candidatesByCallId.set(rec.call.callId, {
            entryIndex: rec.entryIndex,
            nodeId: rec.nodeId,
            callId: rec.call.callId,
            toolName: rec.call.name,
            side: 'call',
            rawText: rec.call.arguments,
            projectedText,
            rule: `l2:custom:${custom.id}`,
            savedTokens,
          })
        }
      } else {
        if (!isResultEligible(rec)) continue
        const rawTokens = estimateTokens(rec.result.content)
        if (rawTokens < custom.minTokens) continue
        const headChars = Math.min(custom.previewMaxChars ?? 240, 800)
        const head = rec.result.content.slice(0, headChars).trimEnd()
        const projectedText =
          `${head}\n[L2 自适应规则 "${custom.id}" 折叠 · 原文 ~${rawTokens}t · 回读: context_read_frozen({ callId: "${rec.call.callId}" })]`
        const savedTokens = rawTokens - estimateTokens(projectedText)
        if (savedTokens >= 60) {
          candidatesByCallId.set(rec.call.callId, {
            entryIndex: rec.entryIndex,
            nodeId: rec.nodeId,
            callId: rec.call.callId,
            toolName: rec.call.name,
            side: 'result',
            rawText: rec.result.content,
            projectedText,
            rule: `l2:custom:${custom.id}`,
            savedTokens,
          })
        }
      }
    }
  }

  const candidates = [...candidatesByCallId.values()].sort((a, b) => a.entryIndex - b.entryIndex)
  if (candidates.length === 0) {
    return { candidates: [], flushed: false, flushedCount: 0, savedTokens: 0, suffixTokens: 0 }
  }

  const earliestIndex = candidates[0]!.entryIndex
  const totalSavedTokens = candidates.reduce((acc, c) => acc + c.savedTokens, 0)
  let suffixTokens = 0
  for (let i = earliestIndex + 1; i < entryTokens.length; i += 1) {
    suffixTokens += entryTokens[i]!
  }

  // Suffix-cost payback gate (no floor protection!)
  let trigger: 'piggyback' | 'payback-batch' | undefined
  if (input.naturalInvalidation || input.forceFlush) {
    trigger = 'piggyback'
  } else if (
    totalSavedTokens >= rules.l2.suffixBatchMinSaveTokens
    && totalSavedTokens * rules.l2.suffixPaybackSteps >= suffixTokens * rules.l2.cacheWriteMultiplier
  ) {
    trigger = 'payback-batch'
  }

  if (!trigger) {
    return {
      candidates,
      flushed: false,
      flushedCount: 0,
      savedTokens: totalSavedTokens,
      suffixTokens,
    }
  }

  const ruleBreakdown: Record<string, number> = {}
  const policyVersion = `rules-v${rules.version}`
  for (const c of candidates) {
    ruleBreakdown[c.rule] = (ruleBreakdown[c.rule] ?? 0) + 1
    if (c.side === 'call') {
      store.upsertToolCallOverlay({
        callId: c.callId,
        rawArguments: c.rawText,
        text: c.projectedText,
        rule: c.rule,
        policyVersion,
      })
    } else {
      store.upsertToolResultOverlay({
        callId: c.callId,
        rawContent: c.rawText,
        text: c.projectedText,
        rule: c.rule,
        policyVersion,
      })
    }
  }

  telemetry?.record({
    kind: 'batch_flush',
    timestamp: Date.now(),
    sessionId,
    trigger,
    flushedCount: candidates.length,
    savedTokens: totalSavedTokens,
    suffixTokens,
    ruleBreakdown,
  })

  return {
    candidates,
    flushed: true,
    trigger,
    flushedCount: candidates.length,
    savedTokens: totalSavedTokens,
    suffixTokens,
  }
}

/**
 * Silent-Miss regret detector: checks whether any newly committed idempotent read/search call
 * repeats an earlier projected call (same canonical key) WITHOUT an intervening `context_read_frozen`.
 */
export function detectSilentMisses(input: {
  readonly store: ContextWorkspaceStore
  readonly sessionId: string
  readonly newCalls: readonly ToolCallEntry[]
  readonly telemetry: CompressionTelemetryLog
}): number {
  const { store, sessionId, newCalls, telemetry } = input
  if (newCalls.length === 0) return 0

  const newKeys = new Map<string, ToolCallEntry>()
  for (const call of newCalls) {
    const key = canonicalIdempotentKey(call.name, call.arguments)
    if (key) newKeys.set(key, call)
  }
  if (newKeys.size === 0) return 0

  const { tools } = collectActiveTools(store)
  const overlay = store.getProjectionOverlay()
  const readBackCallIds = new Set<string>()
  const newCallIds = new Set(newCalls.map((c) => c.callId))

  for (const rec of tools) {
    if (rec.call.name === 'context_read_frozen') {
      const parsed = safeParseJsonObject(rec.call.arguments)
      if (parsed && typeof parsed['callId'] === 'string') {
        readBackCallIds.add(parsed['callId'])
      }
    }
  }

  let detected = 0
  for (const [key, repeatCall] of newKeys.entries()) {
    // Look backwards for the most recent PRIOR projected call with the same canonical key
    for (let i = tools.length - 1; i >= 0; i -= 1) {
      const prior = tools[i]!
      if (newCallIds.has(prior.call.callId)) continue
      const priorKey = canonicalIdempotentKey(prior.call.name, prior.call.arguments)
      if (priorKey !== key) continue
      if (readBackCallIds.has(prior.call.callId)) break
      const resOv = overlay.get(computeToolResultOverlayKey(prior.result.callId, prior.result.content))
      if (resOv && resOv.state === 'projected') {
        telemetry.record({
          kind: 'silent_miss',
          timestamp: Date.now(),
          sessionId,
          priorCallId: prior.call.callId,
          repeatCallId: repeatCall.callId,
          toolName: repeatCall.name,
          canonicalKey: key,
          rule: resOv.rule,
          policyVersion: resOv.policyVersion,
        })
        detected += 1
      }
      break
    }
  }
  return detected
}
