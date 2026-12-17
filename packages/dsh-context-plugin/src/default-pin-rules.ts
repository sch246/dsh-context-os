/** Rule kinds for new messages and compression groups. */
export const DEFAULT_PIN_KINDS = ['system', 'user', 'context', 'reasoning', 'assistant', 'tool-pair', 'compression-group'] as const

/** Compression groups are containers with compression metadata, not a separate node kind. */
export interface DefaultPinRule {
  readonly kind: typeof DEFAULT_PIN_KINDS[number]
}

/** Normalize plugin configuration into owned rules; only omission selects the defaults. */
export function normalizeDefaultPinRules(input: unknown): readonly DefaultPinRule[] {
  if (input === undefined) return [{ kind: 'system' }, { kind: 'user' }, { kind: 'compression-group' }]
  if (!Array.isArray(input)) throw new Error('defaultPinRules must be a list of rules')
  return input.map((rule: unknown) => {
    if (typeof rule !== 'object' || rule === null || !('kind' in rule)) {
      throw new Error('defaultPinRules requires a kind for each rule')
    }
    const kind = DEFAULT_PIN_KINDS.find((kind) => kind === rule.kind)
    if (kind === undefined) throw new Error('defaultPinRules contains an unsupported kind')
    if (Object.keys(rule).some((key) => key !== 'kind')) {
      throw new Error('defaultPinRules currently supports only kind rules')
    }
    return { kind }
  })
}
