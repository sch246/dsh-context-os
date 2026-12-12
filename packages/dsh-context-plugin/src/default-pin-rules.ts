/** Node kinds supported by the default pin policy for incoming messages. */
const DEFAULT_PIN_KINDS = ['system', 'user', 'context', 'reasoning', 'assistant', 'tool-pair'] as const

/** Match a newly created message node by its existing kind. */
export interface DefaultPinRule {
  readonly kind: typeof DEFAULT_PIN_KINDS[number]
}

/** Normalize plugin configuration into owned rules; omission preserves system/user defaults. */
export function normalizeDefaultPinRules(input: unknown): readonly DefaultPinRule[] {
  if (input === undefined) return [{ kind: 'system' }, { kind: 'user' }]
  if (!Array.isArray(input)) throw new Error('defaultPinRules must be a list of rules')
  return input.map((rule: unknown) => {
    if (typeof rule !== 'object' || rule === null || !('kind' in rule)) {
      throw new Error('defaultPinRules requires a kind for each rule')
    }
    const kind = DEFAULT_PIN_KINDS.find((kind) => kind === rule.kind)
    if (kind === undefined) throw new Error('defaultPinRules contains an unsupported message node kind')
    if (Object.keys(rule).some((key) => key !== 'kind')) {
      throw new Error('defaultPinRules currently supports only kind rules')
    }
    return { kind }
  })
}
