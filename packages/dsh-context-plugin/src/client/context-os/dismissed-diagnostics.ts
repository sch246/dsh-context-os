import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ChatNode } from './host-data.ts'

const MAX_TRACKED_SESSIONS = 200

type DismissedMap = Readonly<Record<string, readonly string[]>>

export const dismissedDiagnosticsStore = createSnapshotStore<DismissedMap>({}, {
  persist: { name: 'dsh.context-os.dismissedDiagnostics.v1' },
})

export function isDiagnosticChatNode(node: ChatNode): boolean {
  return node.kind === 'turn-error' || node.kind === 'model-retry' || node.kind === 'turn-max-tokens'
}

/**
 * Deterministic key derived from persisted session events so dismissed errors/retries
 * stay hidden across reloads and session switches.
 */
export function getDiagnosticDismissKey(node: ChatNode): string | null {
  if (node.kind === 'turn-error') {
    return `turn-error:${node.data.turn}:${node.data.step ?? 'x'}:${node.anchorSeq}`
  }
  if (node.kind === 'turn-max-tokens') {
    return `turn-max-tokens:${node.data.turn}:${node.data.step ?? 'x'}:${node.anchorSeq}`
  }
  if (node.kind === 'model-retry') {
    const cur = node.data.current
    return `model-retry:${cur.turn}:${cur.step}:${cur.retryId || node.anchorSeq}`
  }
  return null
}

export function dismissDiagnosticForSession(sessionId: string, dismissKey: string): void {
  if (!sessionId || !dismissKey) return
  const prev = dismissedDiagnosticsStore.getSnapshot()
  const existing = prev[sessionId] ?? []
  if (existing.includes(dismissKey)) return

  const next: Record<string, readonly string[]> = {}
  const keys = Object.keys(prev).filter((k) => k !== sessionId)
  const keptKeys = keys.slice(-Math.max(0, MAX_TRACKED_SESSIONS - 1))
  for (const k of keptKeys) {
    next[k] = prev[k]!
  }
  next[sessionId] = [...existing, dismissKey]
  dismissedDiagnosticsStore.set(next)
}
