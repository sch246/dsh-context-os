import type { NodeFieldsValue } from './BlockEditor.tsx'

/** Canonical projection of NodeFieldsValue for deterministic value-equality checks. */
function canonicalNodeFields(value: NodeFieldsValue): Record<string, unknown> {
  return {
    kind: value.kind,
    title: value.title,
    text: value.text,
    reasoning: value.reasoning,
    managed: value.managed ?? null,
    fileRef: value.fileRef ?? null,
    stepId: value.stepId ?? null,
    toolPair: value.toolPair ?? null,
    toolExchange: value.toolExchange ?? null,
    messageRole: value.messageRole ?? null,
  }
}

/** Deep value equality for plain JSON-like structures & string field maps. */
export function valuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (!valuesEqual(a[i], b[i])) return false
    }
    return true
  }
  const recA = a as Record<string, unknown>
  const recB = b as Record<string, unknown>
  const keysA = Object.keys(recA)
  const keysB = Object.keys(recB)
  if (keysA.length !== keysB.length) return false
  for (const key of keysA) {
    if (!Object.hasOwn(recB, key) || !valuesEqual(recA[key], recB[key])) return false
  }
  return true
}

/** Compare two NodeFieldsValue snapshots by value (edited then reverted === equal === unmodified). */
export function nodeFieldsEqual(a: NodeFieldsValue, b: NodeFieldsValue): boolean {
  if (a === b) return true
  return valuesEqual(canonicalNodeFields(a), canonicalNodeFields(b))
}

/**
 * For a newly inserted/created block draft, returns true when current values either equal the
 * initial baseline OR all authored fields have been cleared to empty/whitespace.
 */
export function isNewDraftFieldsUnmodified(value: NodeFieldsValue, baseline: NodeFieldsValue): boolean {
  if (nodeFieldsEqual(value, baseline)) return true
  const titleEmptyOrDefault = value.title.trim().length === 0 || value.title === baseline.title
  if (!titleEmptyOrDefault) return false
  if (value.text.trim().length > 0 || value.reasoning.trim().length > 0) return false
  if (value.fileRef && value.fileRef.path.trim().length > 0 && !valuesEqual(value.fileRef, baseline.fileRef)) {
    return false
  }
  if (value.toolPair) {
    const p = value.toolPair
    const bp = baseline.toolPair
    const callEmpty =
      (p.call.name.trim().length === 0 || p.call.name === bp?.call.name)
      && (p.call.arguments.trim().length === 0 || p.call.arguments.trim() === '{}' || p.call.arguments === bp?.call.arguments)
    const resultEmpty = p.result.content.trim().length === 0
    if (!callEmpty || !resultEmpty) return false
  }
  if (value.toolExchange) {
    const ex = value.toolExchange
    if ((ex.assistantText?.trim().length ?? 0) > 0 || (ex.reasoning?.trim().length ?? 0) > 0) return false
    if (ex.calls.some((c) => c.name.trim().length > 0 || (c.arguments.trim().length > 0 && c.arguments.trim() !== '{}'))) {
      return false
    }
    if (ex.results.some((r) => r.content.trim().length > 0)) return false
  }
  return true
}

export interface CompressionDraftSnapshot {
  readonly title: string
  readonly summaryText: string
  readonly instruction: string
}

export const EMPTY_COMPRESSION_DRAFT: CompressionDraftSnapshot = {
  title: '',
  summaryText: '',
  instruction: '',
}

/** Value comparison for compression drafts against their opening baseline (empty-trimmed === empty). */
export function hasCompressionDraftChanges(
  current: CompressionDraftSnapshot,
  baseline: CompressionDraftSnapshot = EMPTY_COMPRESSION_DRAFT,
): boolean {
  if (valuesEqual(current, baseline)) return false
  const baselineEmpty =
    baseline.title.trim().length === 0
    && baseline.summaryText.trim().length === 0
    && baseline.instruction.trim().length === 0
  const currentEmpty =
    current.title.trim().length === 0
    && current.summaryText.trim().length === 0
    && current.instruction.trim().length === 0
  if (baselineEmpty && currentEmpty) return false
  return true
}

/**
 * Shared guard predicate before auto-generation overwrites draft fields:
 * Confirm ONLY when the target fields to be overwritten:
 * 1. Have actual value changes relative to `baselineFields`, AND
 * 2. Are currently non-empty (at least one target field has `value.trim().length > 0`).
 */
export function shouldConfirmOverwriteGeneratedFields(
  currentFields: Readonly<Record<string, string>>,
  baselineFields: Readonly<Record<string, string>>,
): boolean {
  if (valuesEqual(currentFields, baselineFields)) return false
  return Object.values(currentFields).some((v) => v.trim().length > 0)
}
