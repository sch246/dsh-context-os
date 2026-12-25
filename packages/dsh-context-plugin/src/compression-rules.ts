/**
 * Unified Adaptive Compression Rule Store (L1 Ingress + Call-Side Folding + L2 Projectors).
 *
 * Follows the Gaben principle ("hire lawyers to solve problems, not to prevent action"):
 * - Any Agent or nightly reflection job may freely add, update, disable, or revert rules at any time.
 * - All three layers share ONE hot-reloaded JSON file (`compression-rules.json`) with versioned
 *   history so nightly reflection can inspect regret telemetry and adjust or roll back rules cleanly.
 * - The single hard safety invariant remains enforced in code: one `callId` NEVER folds both
 *   its input arguments and its output result.
 */

import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { IngressProjectionPolicy } from './ingress-projection.ts'

export interface CustomCompressionRule {
  readonly id: string
  readonly enabled: boolean
  /** Exact tool name, comma-separated names, or wildcard `*` / prefix `mcp_*`. */
  readonly toolPattern: string
  /** Target side: result output (default) or call arguments. */
  readonly side: 'result' | 'call'
  /** Minimum estimated tokens before triggering. */
  readonly minTokens: number
  /** Minimum steps elapsed after the tool call before L2 triggers (0 = immediate on ingress/step). */
  readonly minAgeSteps: number
  /** Optional compact preview character limit. */
  readonly previewMaxChars?: number
  /** Human/agent rationale for auditability. */
  readonly note?: string
  readonly createdAt: number
  readonly createdBy?: string
}

export interface UnifiedL1Rules {
  readonly enabled: boolean
  readonly minTokens: number
  readonly errorMinTokens: number
  readonly skipTools: readonly string[]
  readonly toolMinTokens: Readonly<Record<string, number>>
}

export interface UnifiedCallFoldRules {
  readonly enabled: boolean
  readonly echoMinTokens: number
  readonly writeMinTokens: number
  readonly extraEchoTools: readonly string[]
  readonly extraWriteTools: readonly string[]
  readonly skipTools: readonly string[]
}

export interface UnifiedL2Rules {
  readonly enabled: boolean
  /** Supersede older `read`/`read_file` when a newer read of the same path covers its line range. */
  readonly supersededRead: boolean
  /** Supersede older identical shell command outputs (same cmd + cwd). */
  readonly supersededCmd: boolean
  /** Minimum raw tokens of an older tool result to be eligible for L2 projection. */
  readonly minCandidateTokens: number
  /** Minimum total saved tokens across pending candidates to justify a suffix-rewrite batch flush. */
  readonly suffixBatchMinSaveTokens: number
  /** Expected remaining loop steps used in suffix payback calculation (`saved * steps >= suffix * mult`). */
  readonly suffixPaybackSteps: number
  /** Cache-write vs cache-read cost multiplier (default 1.25). */
  readonly cacheWriteMultiplier: number
  /** Agent-authored deterministic rules across L1/L2/call-side. */
  readonly customRules: readonly CustomCompressionRule[]
}

export interface CompressionRuleHistoryEntry {
  readonly version: number
  readonly updatedAt: number
  readonly actor: string
  readonly reason: string
  readonly snapshot: {
    readonly l1: UnifiedL1Rules
    readonly callFold: UnifiedCallFoldRules
    readonly l2: UnifiedL2Rules
  }
}

export interface UnifiedCompressionRules {
  readonly schemaVersion: 1
  readonly version: number
  readonly updatedAt: number
  readonly updatedBy: string
  readonly note?: string
  readonly l1: UnifiedL1Rules
  readonly callFold: UnifiedCallFoldRules
  readonly l2: UnifiedL2Rules
  readonly history: readonly CompressionRuleHistoryEntry[]
}

export interface CompressionRulesPatch {
  readonly l1?: Partial<UnifiedL1Rules>
  readonly callFold?: Partial<UnifiedCallFoldRules>
  readonly l2?: Partial<Omit<UnifiedL2Rules, 'customRules'>> & {
    readonly customRules?: readonly CustomCompressionRule[]
  }
  readonly upsertCustomRules?: readonly Omit<CustomCompressionRule, 'createdAt'>[]
  readonly removeCustomRuleIds?: readonly string[]
  readonly actor?: string
  readonly reason?: string
}

export const DEFAULT_UNIFIED_COMPRESSION_RULES: UnifiedCompressionRules = {
  schemaVersion: 1,
  version: 1,
  updatedAt: 0,
  updatedBy: 'default',
  l1: {
    enabled: true,
    minTokens: 1000,
    errorMinTokens: 1500,
    skipTools: [],
    toolMinTokens: {},
  },
  callFold: {
    enabled: true,
    echoMinTokens: 150,
    writeMinTokens: 600,
    extraEchoTools: [],
    extraWriteTools: [],
    skipTools: [],
  },
  l2: {
    enabled: true,
    supersededRead: true,
    supersededCmd: true,
    minCandidateTokens: 200,
    suffixBatchMinSaveTokens: 1500,
    suffixPaybackSteps: 6,
    cacheWriteMultiplier: 1.25,
    customRules: [],
  },
  history: [],
}

const MAX_HISTORY_ENTRIES = 40

export function matchesToolPattern(toolName: string, pattern: string): boolean {
  const target = toolName.trim().toLowerCase()
  const parts = pattern
    .split(',')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean)
  for (const part of parts) {
    if (part === '*') return true
    if (part.endsWith('*') && target.startsWith(part.slice(0, -1))) return true
    if (part.startsWith('*') && target.endsWith(part.slice(1))) return true
    if (part === target) return true
  }
  return false
}

function normalizeRules(raw: unknown): UnifiedCompressionRules {
  if (!raw || typeof raw !== 'object') return DEFAULT_UNIFIED_COMPRESSION_RULES
  const obj = raw as Partial<UnifiedCompressionRules>
  return {
    schemaVersion: 1,
    version: typeof obj.version === 'number' && Number.isFinite(obj.version) && obj.version >= 1 ? Math.trunc(obj.version) : 1,
    updatedAt: typeof obj.updatedAt === 'number' && Number.isFinite(obj.updatedAt) ? obj.updatedAt : 0,
    updatedBy: typeof obj.updatedBy === 'string' && obj.updatedBy.trim() ? obj.updatedBy : 'default',
    ...(typeof obj.note === 'string' ? { note: obj.note } : {}),
    l1: {
      ...DEFAULT_UNIFIED_COMPRESSION_RULES.l1,
      ...(obj.l1 ?? {}),
      skipTools: Array.isArray(obj.l1?.skipTools) ? obj.l1.skipTools.map(String) : [],
      toolMinTokens:
        obj.l1?.toolMinTokens && typeof obj.l1.toolMinTokens === 'object'
          ? { ...obj.l1.toolMinTokens }
          : {},
    },
    callFold: {
      ...DEFAULT_UNIFIED_COMPRESSION_RULES.callFold,
      ...(obj.callFold ?? {}),
      extraEchoTools: Array.isArray(obj.callFold?.extraEchoTools) ? obj.callFold.extraEchoTools.map(String) : [],
      extraWriteTools: Array.isArray(obj.callFold?.extraWriteTools) ? obj.callFold.extraWriteTools.map(String) : [],
      skipTools: Array.isArray(obj.callFold?.skipTools) ? obj.callFold.skipTools.map(String) : [],
    },
    l2: {
      ...DEFAULT_UNIFIED_COMPRESSION_RULES.l2,
      ...(obj.l2 ?? {}),
      customRules: Array.isArray(obj.l2?.customRules)
        ? obj.l2.customRules.filter((r): r is CustomCompressionRule =>
            Boolean(r && typeof r === 'object' && typeof r.id === 'string' && typeof r.toolPattern === 'string'),
          )
        : [],
    },
    history: Array.isArray(obj.history) ? obj.history.slice(-MAX_HISTORY_ENTRIES) : [],
  }
}

export function toIngressProjectionPolicy(rules: UnifiedCompressionRules): IngressProjectionPolicy {
  return {
    enabled: rules.l1.enabled || rules.callFold.enabled,
    policyVersion: `rules-v${rules.version}`,
    ingressArchiveEnabled: rules.l1.enabled,
    ingressArchiveMinTokens: rules.l1.minTokens,
    ingressArchiveErrorMinTokens: rules.l1.errorMinTokens,
    callArgFoldEnabled: rules.callFold.enabled,
    callEchoMinTokens: rules.callFold.echoMinTokens,
    callWriteMinTokens: rules.callFold.writeMinTokens,
    skipResultTools: rules.l1.skipTools,
    toolResultMinTokens: rules.l1.toolMinTokens,
    extraEchoTools: rules.callFold.extraEchoTools,
    extraWriteTools: rules.callFold.extraWriteTools,
    skipCallTools: rules.callFold.skipTools,
  }
}

export class CompressionRuleStore {
  readonly filePath: string
  private cached: UnifiedCompressionRules = DEFAULT_UNIFIED_COMPRESSION_RULES
  private cachedMtimeMs = -1

  constructor(baseDir: string) {
    this.filePath = join(baseDir, 'compression-rules.json')
  }

  get(): UnifiedCompressionRules {
    try {
      if (!existsSync(this.filePath)) {
        this.cachedMtimeMs = -1
        return this.cached
      }
      const st = statSync(this.filePath)
      if (st.mtimeMs === this.cachedMtimeMs) return this.cached
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown
      this.cached = normalizeRules(parsed)
      this.cachedMtimeMs = st.mtimeMs
      return this.cached
    } catch {
      return this.cached
    }
  }

  update(patch: CompressionRulesPatch): UnifiedCompressionRules {
    const prev = this.get()
    const now = Date.now()
    const actor = patch.actor?.trim() || 'agent'
    const reason = patch.reason?.trim() || 'adaptive update'

    let customRules: CustomCompressionRule[] = patch.l2?.customRules
      ? [...patch.l2.customRules]
      : [...prev.l2.customRules]

    if (patch.removeCustomRuleIds?.length) {
      const removeSet = new Set(patch.removeCustomRuleIds)
      customRules = customRules.filter((r) => !removeSet.has(r.id))
    }

    if (patch.upsertCustomRules?.length) {
      for (const incoming of patch.upsertCustomRules) {
        const idx = customRules.findIndex((r) => r.id === incoming.id)
        const existing = idx >= 0 ? customRules[idx] : undefined
        const resolvedCreatedBy = incoming.createdBy ?? existing?.createdBy ?? actor
        const normalized: CustomCompressionRule = {
          id: incoming.id,
          enabled: incoming.enabled ?? true,
          toolPattern: incoming.toolPattern,
          side: incoming.side === 'call' ? 'call' : 'result',
          minTokens: Math.max(20, Math.trunc(incoming.minTokens)),
          minAgeSteps: Math.max(0, Math.trunc(incoming.minAgeSteps)),
          ...(incoming.previewMaxChars !== undefined ? { previewMaxChars: Math.max(80, Math.trunc(incoming.previewMaxChars)) } : {}),
          ...(incoming.note !== undefined ? { note: incoming.note } : {}),
          createdAt: existing?.createdAt ?? now,
          createdBy: resolvedCreatedBy,
        }
        if (idx >= 0) {
          customRules[idx] = normalized
        } else {
          customRules.push(normalized)
        }
      }
    }

    const historyEntry: CompressionRuleHistoryEntry = {
      version: prev.version,
      updatedAt: prev.updatedAt || now,
      actor: prev.updatedBy,
      reason: prev.note ?? 'previous version',
      snapshot: {
        l1: prev.l1,
        callFold: prev.callFold,
        l2: prev.l2,
      },
    }

    const next: UnifiedCompressionRules = normalizeRules({
      schemaVersion: 1,
      version: prev.version + 1,
      updatedAt: now,
      updatedBy: actor,
      note: reason,
      l1: {
        ...prev.l1,
        ...(patch.l1 ?? {}),
        ...(patch.l1?.toolMinTokens !== undefined
          ? { toolMinTokens: { ...prev.l1.toolMinTokens, ...patch.l1.toolMinTokens } }
          : {}),
      },
      callFold: {
        ...prev.callFold,
        ...(patch.callFold ?? {}),
      },
      l2: {
        ...prev.l2,
        ...(patch.l2 ?? {}),
        customRules,
      },
      history: [...prev.history, historyEntry].slice(-MAX_HISTORY_ENTRIES),
    })

    this.writeAtomic(next)
    return next
  }

  revertToVersion(targetVersion: number, actor = 'reflection', reason?: string): UnifiedCompressionRules {
    const prev = this.get()
    const match = prev.history.find((h) => h.version === targetVersion)
    if (!match) {
      throw new Error(`Compression rule version ${targetVersion} not found in history.`)
    }
    return this.update({
      l1: match.snapshot.l1,
      callFold: match.snapshot.callFold,
      l2: {
        ...match.snapshot.l2,
        customRules: match.snapshot.l2.customRules,
      },
      actor,
      reason: reason ?? `revert to v${targetVersion}`,
    })
  }

  private writeAtomic(rules: UnifiedCompressionRules): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmp, `${JSON.stringify(rules, null, 2)}\n`, 'utf8')
    renameSync(tmp, this.filePath)
    this.cached = rules
    try {
      this.cachedMtimeMs = statSync(this.filePath).mtimeMs
    } catch {
      this.cachedMtimeMs = -1
    }
  }
}
