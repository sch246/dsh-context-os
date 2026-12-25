/**
 * Regret Telemetry & Nightly Reflection Audit Digest for ContextOS Compression.
 *
 * Captures the 4 signal classes + batch-flush completeness metric in an append-only
 * JSONL file (`compression-telemetry.jsonl`):
 * 1. `human_expand`: user clicked "放回上下文" or decompressed a group (strongest signal)
 * 2. `silent_miss`: model re-ran an identical idempotent tool without reading back the projected call
 * 3. `frozen_readback`: model called `context_read_frozen(callId)` on a projected tool call
 * 4. `batch_flush`: L2 suffix-cost batch flush frequency & rule breakdown (L2 completeness metric!)
 * 5. `reflection_audit`: nightly reflection audit checkpoint / rule tuning record
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { UnifiedCompressionRules } from './compression-rules.ts'

export type CompressionTelemetryEvent =
  | {
      readonly kind: 'human_expand'
      readonly timestamp: number
      readonly sessionId: string
      readonly callId?: string
      readonly nodeId?: string
      readonly side?: 'result' | 'call'
      readonly toolName?: string
      readonly rule?: string
      readonly policyVersion?: string
      readonly rawTokens?: number
      readonly projectedTokens?: number
    }
  | {
      readonly kind: 'silent_miss'
      readonly timestamp: number
      readonly sessionId: string
      readonly priorCallId: string
      readonly repeatCallId: string
      readonly toolName: string
      readonly canonicalKey: string
      readonly rule?: string
      readonly policyVersion?: string
    }
  | {
      readonly kind: 'frozen_readback'
      readonly timestamp: number
      readonly sessionId: string
      readonly callId: string
      readonly toolName: string
      readonly target: 'result' | 'arguments' | 'both'
      readonly rule?: string
      readonly policyVersion?: string
      readonly hadQuery: boolean
      readonly hadLines: boolean
    }
  | {
      readonly kind: 'batch_flush'
      readonly timestamp: number
      readonly sessionId: string
      readonly trigger: 'piggyback' | 'payback-batch'
      readonly flushedCount: number
      readonly savedTokens: number
      readonly suffixTokens: number
      readonly ruleBreakdown: Readonly<Record<string, number>>
    }
  | {
      readonly kind: 'reflection_audit'
      readonly timestamp: number
      readonly actor: string
      readonly ruleVersion: number
      readonly note: string
      readonly changes?: readonly string[]
    }

export interface RuleRegretStats {
  readonly rule: string
  readonly humanExpands: number
  readonly silentMisses: number
  readonly frozenReadbacks: number
  readonly totalRegretScore: number
  readonly topTools: readonly { readonly toolName: string; readonly count: number }[]
}

export interface CompressionAuditReport {
  readonly generatedAt: number
  readonly windowHours: number
  readonly activeRuleVersion: number
  readonly totalEvents: number
  readonly counts: {
    readonly humanExpand: number
    readonly silentMiss: number
    readonly frozenReadback: number
    readonly batchFlush: number
    readonly reflectionAudit: number
  }
  readonly batchCompleteness: {
    readonly totalFlushes: number
    readonly paybackBatchFlushes: number
    readonly piggybackFlushes: number
    readonly totalFlushedItems: number
    readonly totalSavedTokens: number
    readonly ruleBreakdown: Readonly<Record<string, number>>
  }
  readonly byRule: readonly RuleRegretStats[]
  readonly recentRegrets: readonly CompressionTelemetryEvent[]
  readonly suggestions: readonly string[]
}

export class CompressionTelemetryLog {
  readonly filePath: string

  constructor(baseDir: string) {
    this.filePath = join(baseDir, 'compression-telemetry.jsonl')
  }

  record(event: CompressionTelemetryEvent): void {
    try {
      mkdirSync(dirname(this.filePath), { recursive: true })
      appendFileSync(this.filePath, `${JSON.stringify(event)}\n`, 'utf8')
    } catch {
      // Telemetry is best-effort and must never break request/step paths
    }
  }

  readEvents(opts?: { sinceMs?: number; limit?: number }): CompressionTelemetryEvent[] {
    if (!existsSync(this.filePath)) return []
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const lines = raw.split(/\r?\n/).filter(Boolean)
      const sinceMs = opts?.sinceMs ?? 0
      const events: CompressionTelemetryEvent[] = []
      for (const line of lines) {
        try {
          const parsed = JSON.parse(line) as CompressionTelemetryEvent
          if (parsed && typeof parsed.timestamp === 'number' && parsed.timestamp >= sinceMs) {
            events.push(parsed)
          }
        } catch {
          // Skip malformed lines
        }
      }
      const limit = opts?.limit
      if (limit !== undefined && events.length > limit) {
        return events.slice(-limit)
      }
      return events
    } catch {
      return []
    }
  }

  buildAuditReport(rules: UnifiedCompressionRules, windowHours = 24): CompressionAuditReport {
    const now = Date.now()
    const sinceMs = windowHours > 0 ? now - windowHours * 3600 * 1000 : 0
    const events = this.readEvents({ sinceMs, limit: 5000 })

    let humanExpand = 0
    let silentMiss = 0
    let frozenReadback = 0
    let batchFlush = 0
    let reflectionAudit = 0

    let paybackBatchFlushes = 0
    let piggybackFlushes = 0
    let totalFlushedItems = 0
    let totalSavedTokens = 0
    const batchRuleBreakdown: Record<string, number> = {}

    const ruleMap = new Map<
      string,
      { humanExpands: number; silentMisses: number; frozenReadbacks: number; tools: Map<string, number> }
    >()
    const bumpRule = (ruleName: string | undefined, kind: 'human' | 'miss' | 'readback', toolName?: string) => {
      const key = ruleName?.trim() || 'unknown'
      let bucket = ruleMap.get(key)
      if (!bucket) {
        bucket = { humanExpands: 0, silentMisses: 0, frozenReadbacks: 0, tools: new Map() }
        ruleMap.set(key, bucket)
      }
      if (kind === 'human') bucket.humanExpands += 1
      else if (kind === 'miss') bucket.silentMisses += 1
      else bucket.frozenReadbacks += 1
      if (toolName) {
        bucket.tools.set(toolName, (bucket.tools.get(toolName) ?? 0) + 1)
      }
    }

    const recentRegrets: CompressionTelemetryEvent[] = []

    for (const ev of events) {
      switch (ev.kind) {
        case 'human_expand':
          humanExpand += 1
          bumpRule(ev.rule, 'human', ev.toolName)
          recentRegrets.push(ev)
          break
        case 'silent_miss':
          silentMiss += 1
          bumpRule(ev.rule, 'miss', ev.toolName)
          recentRegrets.push(ev)
          break
        case 'frozen_readback':
          frozenReadback += 1
          bumpRule(ev.rule, 'readback', ev.toolName)
          recentRegrets.push(ev)
          break
        case 'batch_flush':
          batchFlush += 1
          if (ev.trigger === 'payback-batch') paybackBatchFlushes += 1
          else piggybackFlushes += 1
          totalFlushedItems += ev.flushedCount
          totalSavedTokens += ev.savedTokens
          for (const [r, c] of Object.entries(ev.ruleBreakdown)) {
            batchRuleBreakdown[r] = (batchRuleBreakdown[r] ?? 0) + c
          }
          break
        case 'reflection_audit':
          reflectionAudit += 1
          break
      }
    }

    const byRule: RuleRegretStats[] = [...ruleMap.entries()]
      .map(([rule, b]) => ({
        rule,
        humanExpands: b.humanExpands,
        silentMisses: b.silentMisses,
        frozenReadbacks: b.frozenReadbacks,
        // Weighted regret score: human expand (5) > silent miss (3) > frozen readback (1)
        totalRegretScore: b.humanExpands * 5 + b.silentMisses * 3 + b.frozenReadbacks,
        topTools: [...b.tools.entries()]
          .sort((a, c) => c[1] - a[1])
          .slice(0, 5)
          .map(([toolName, count]) => ({ toolName, count })),
      }))
      .sort((a, b) => b.totalRegretScore - a.totalRegretScore)

    const suggestions: string[] = []
    for (const stat of byRule) {
      if (stat.humanExpands >= 2) {
        const topTool = stat.topTools[0]?.toolName
        suggestions.push(
          `规则 "${stat.rule}" 出现 ${stat.humanExpands} 次人工放回${topTool ? `（集中在 ${topTool}）` : ''}，建议调高该规则/工具的 minTokens 阈值或加入 skipTools。`,
        )
      }
      if (stat.silentMisses >= 2) {
        const topTool = stat.topTools[0]?.toolName
        suggestions.push(
          `规则 "${stat.rule}" 出现 ${stat.silentMisses} 次静默漏读（Silent Miss${topTool ? `，常见于 ${topTool}` : ''}），说明预览信息不足或过度裁切，建议放宽阈值或丰富预览锚点。`,
        )
      }
    }
    if (paybackBatchFlushes >= 5) {
      suggestions.push(
        `近 ${windowHours}h 触发了 ${paybackBatchFlushes} 次 L2 兜底批量清队（共省 ~${totalSavedTokens}t），可检查 batchCompleteness.ruleBreakdown 将高频模式前移到 L1 入站或调用侧规则以减少后缀重写。`,
      )
    }

    return {
      generatedAt: now,
      windowHours,
      activeRuleVersion: rules.version,
      totalEvents: events.length,
      counts: {
        humanExpand,
        silentMiss,
        frozenReadback,
        batchFlush,
        reflectionAudit,
      },
      batchCompleteness: {
        totalFlushes: batchFlush,
        paybackBatchFlushes,
        piggybackFlushes,
        totalFlushedItems,
        totalSavedTokens,
        ruleBreakdown: batchRuleBreakdown,
      },
      byRule,
      recentRegrets: recentRegrets.slice(-30),
      suggestions,
    }
  }
}
