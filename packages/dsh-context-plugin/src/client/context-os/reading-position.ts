import type { WorkspaceViewState } from './types.ts'

export interface ReadingPosition {
  readonly sessionId: string
  readonly branch: string
  readonly tip: string | null
  readonly anchorPlacementId: string | null
  readonly anchorKey: string | null
  readonly anchorOffset: number
  readonly scrollTop: number
  readonly atBottom: boolean
}

const KEY = 'dsh-context-os:v1:reading'
const LIMIT = 64

function valid(value: unknown): value is ReadingPosition {
  const entry = value as ReadingPosition
  return !!entry && typeof entry.sessionId === 'string' && typeof entry.branch === 'string'
    && [entry.anchorKey, entry.anchorPlacementId, entry.tip].every(id => id === null || typeof id === 'string')
    && typeof entry.atBottom === 'boolean' && Number.isFinite(entry.anchorOffset) && Number.isFinite(entry.scrollTop)
}

/** Keep branch identity stable as new messages extend the current leaf. */
export function branchSignature(state: WorkspaceViewState) {
  const cursor = state.activeCursor ?? state.graph?.activeCursor
  if (cursor?.kind === 'slice') return `slice:${cursor.sliceId}`
  const parts: string[] = []
  for (const { siblings } of state.chatWindow?.directory ?? state.chain) {
    if (!siblings || siblings.total <= 1) continue
    const active = siblings.items[siblings.activeIndex]
    parts.push(`${siblings.parentId ?? '__root__'}:${active?.id ?? siblings.activeIndex}`)
  }
  return parts.join('|') || 'main'
}

export function createReadingMemory() {
  let entries: ReadingPosition[] = []
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? '[]')
    if (Array.isArray(parsed)) entries = parsed.filter(valid).slice(0, LIMIT)
  } catch { /* Private mode, corrupted storage or server render. */ }
  let dirty = false
  function flush() {
    if (!dirty) return
    try {
      window.localStorage.setItem(KEY, JSON.stringify(entries))
      dirty = false
    } catch { /* The bounded in-memory list remains usable. */ }
  }
  return {
    flush,
    save(position: ReadingPosition) {
      entries = [position, ...entries.filter(row => row.sessionId !== position.sessionId || row.branch !== position.branch)].slice(0, LIMIT)
      dirty = true
    },
    // Before the server returns the active path, the last visited branch is only a window hint.
    read(sessionId: string, branch?: string, tip?: string) {
      const i = entries.findIndex(row => row.sessionId === sessionId
        && (branch === undefined || row.branch === branch) && (tip === undefined || row.tip === tip))
      if (i < 0) return undefined
      const row = entries[i]!
      if (i !== 0 && branch !== undefined) {
        entries.splice(i, 1)
        entries.unshift(row)
        dirty = true
      }
      return row
    },
  }
}

export type ReadingMemory = ReturnType<typeof createReadingMemory>

export function capturePosition(state: WorkspaceViewState, scroller: HTMLElement, column: HTMLElement): ReadingPosition {
  const cursor = state.activeCursor ?? state.graph?.activeCursor
  const frameTop = scroller.getBoundingClientRect().top
  const atBottom = (!state.chatWindow || state.chatWindow.end === state.chatWindow.total)
    && scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 24
  const base = {
    sessionId: state.sessionId, branch: branchSignature(state), atBottom, scrollTop: scroller.scrollTop,
    tip: cursor?.kind === 'placement' ? cursor.placementId : (state.chatWindow?.directory ?? state.chain).at(-1)?.placementId ?? null,
  }
  if (!atBottom) {
    for (const el of column.querySelectorAll<HTMLElement>('[data-context-block]')) {
      if (el.parentElement?.closest('[data-context-block]')) continue
      const rect = el.getBoundingClientRect()
      if (rect.height > 0 && rect.bottom > frameTop + 8) {
        return { ...base, anchorPlacementId: el.dataset.placementId ?? null,
          anchorKey: el.dataset.contextBlock ?? null, anchorOffset: rect.top - frameTop }
      }
    }
  }
  return { ...base, anchorPlacementId: null, anchorKey: null, anchorOffset: 0 }
}

export function restorePosition(scroller: HTMLElement, column: HTMLElement, position?: ReadingPosition) {
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  let top = max
  if (position && !position.atBottom) {
    const anchor = Array.from(column.querySelectorAll<HTMLElement>('[data-context-block]')).find(el =>
      position.anchorPlacementId ? el.dataset.placementId === position.anchorPlacementId : el.dataset.contextBlock === position.anchorKey)
    if (anchor) {
      top = scroller.scrollTop + anchor.getBoundingClientRect().top - scroller.getBoundingClientRect().top - position.anchorOffset
    } else if (!position.anchorPlacementId) {
      top = position.scrollTop
    }
  }
  scroller.scrollTop = Math.max(0, Math.min(max, top))
}
