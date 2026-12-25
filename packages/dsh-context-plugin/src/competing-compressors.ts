export const COMPETING_COMPRESSOR_NAMES = [
  'billion-context',
  'bili-native',
  'dsh-live-compact',
  'penro-loop',
  'dsh-lcm',
  'dsh-compaction-weave',
] as const

const COMPETING_NAME_SET = new Set<string>(COMPETING_COMPRESSOR_NAMES)

export interface LoaderEntryLike {
  id?: string
  name?: string
  disabled?: boolean
}

function normalizePluginName(raw: string | undefined): string {
  if (typeof raw !== 'string') return ''
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return ''
  const slashIdx = trimmed.lastIndexOf('/')
  return slashIdx >= 0 ? trimmed.slice(slashIdx + 1) : trimmed
}

/**
 * Detect active competing context-compression plugins mounted in the same DSH profile.
 * Plugins like `billion-context`, `dsh-live-compact`, `penro-loop`, `dsh-lcm`, and
 * `dsh-compaction-weave` mutate tool outputs in `tools/post-execute` or monkey-patch
 * `llm.stream` / wire transport, conflicting directly with ContextOS's mutable graph.
 */
export function detectCompetingCompressors(
  entries: Iterable<LoaderEntryLike> | undefined,
): string[] {
  if (!entries) return []
  const detected: string[] = []
  const seen = new Set<string>()
  for (const entry of entries) {
    if (entry.disabled) continue
    const candidates = [entry.name, entry.id]
    for (const raw of candidates) {
      const normalized = normalizePluginName(raw)
      if (!normalized || !COMPETING_NAME_SET.has(normalized)) continue
      const label = typeof entry.name === 'string' && entry.name.trim().length > 0
        ? entry.name.trim()
        : normalized
      if (!seen.has(label)) {
        seen.add(label)
        detected.push(label)
      }
      break
    }
  }
  return detected
}

const EXTERNAL_ARCHIVE_PATTERNS: readonly RegExp[] = [
  /\[shadow:ingress:/i,
  /Live Compact ingress preview/i,
]

/**
 * Runtime fallback detector for tool outputs already rewritten by an external compressor
 * (e.g. when a competing compressor was renamed or force-enabled alongside ContextOS).
 */
export function detectExternalArchiveMarker(content: string | undefined): boolean {
  if (typeof content !== 'string' || content.length === 0) return false
  for (const pattern of EXTERNAL_ARCHIVE_PATTERNS) {
    if (pattern.test(content)) return true
  }
  return false
}
