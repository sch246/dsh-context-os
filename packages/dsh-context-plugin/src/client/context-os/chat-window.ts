import type { ReconciledFlowItem } from './reconcile-step.ts'
import type { WorkspaceViewState } from './types.ts'

/** Reconcile once in global order so occurrence keys and synthetic turns survive prepends. */
export function navigationChain(state: WorkspaceViewState) {
  const page = state.chatWindow
  return page ? page.directory.map((row, i) => state.chain[i - page.start] ?? row) : state.chain
}

/** ContextFlow indexes selection and drag targets in the local, contiguous body window. */
export function visibleItems(items: readonly ReconciledFlowItem[], page: WorkspaceViewState['chatWindow']) {
  if (!page) return items
  const result: ReconciledFlowItem[] = []
  let index = -1
  for (const item of items) {
    if (item.kind === 'committed') {
      index = item.topIndex
      if (index >= page.start && index < page.end) result.push({ ...item, topIndex: index - page.start })
    } else if ((index >= page.start && index < page.end) || (index < 0 && page.end === page.total)) {
      result.push(item)
    }
  }
  return result
}

/** Merge only touching windows of one revision. Never join over a hole or reuse obsolete bodies. */
export function mergePage(previous: WorkspaceViewState | null, incoming: WorkspaceViewState): WorkspaceViewState {
  const a = previous?.chatWindow
  const b = incoming.chatWindow
  if (!previous || !a || !b || previous.sessionId !== incoming.sessionId || previous.revision !== incoming.revision
    || a.total !== b.total || a.end < b.start || b.end < a.start) return incoming
  const start = Math.min(a.start, b.start)
  const end = Math.max(a.end, b.end)
  const chain = b.directory.slice(start, end).map((_, offset) => {
    const i = offset + start
    // The existing window may contain fully hydrated details, and should keep its object identities.
    return previous.chain[i - a.start] ?? incoming.chain[i - b.start]!
  })
  return { ...incoming, chain, chatWindow: { ...b, start, end } }
}

export function containsPlacement(state: WorkspaceViewState, id: string) {
  return state.chain.some(node => node.placementId === id)
}
