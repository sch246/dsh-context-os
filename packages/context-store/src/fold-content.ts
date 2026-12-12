import type { CompiledFoldState, CompiledPinnedSource } from './active-view.ts'

/** UI occurrence keys are accepted at boundaries; graph IDs remain bare. */
export function normalizeFoldTargetId(targetId: string): string {
  return targetId.startsWith('fold:') ? targetId.slice(5) : targetId
}

export type RetainedFoldItem =
  | { kind: 'placement'; source: CompiledPinnedSource }
  | { kind: 'fold'; state: CompiledFoldState }

/** Only direct children: pinnedSources also contains descendants owned by child folds. */
export function orderedFoldPins(state: CompiledFoldState): RetainedFoldItem[] {
  const sources = new Map(state.pinnedSources.map((source) => [source.placementId, source]))
  const folds = new Map((state.pinnedChildFolds ?? []).map((child) => [child.foldId, child]))
  const order = state.pinnedOrder ?? [
    ...state.pinnedSources.map((source) => ({ kind: 'placement' as const, placementId: source.placementId })),
    ...(state.pinnedChildFolds ?? []).map((child) => ({ kind: 'fold' as const, foldId: child.foldId })),
  ]
  const seen = new Set<string>()
  const items: RetainedFoldItem[] = []
  for (const item of order) {
    const key = item.kind === 'fold' ? `fold:${item.foldId}` : `placement:${item.placementId}`
    if (seen.has(key)) continue
    seen.add(key)
    if (item.kind === 'fold') {
      const child = folds.get(item.foldId)
      if (child) items.push({ kind: 'fold', state: child })
    } else {
      const source = sources.get(item.placementId)
      if (source) items.push({ kind: 'placement', source })
    }
  }
  return items
}

/** Shared preorder for compiled fold contents and browser draft previews. */
export function* walkRetainedItems<T>(
  items: Iterable<T>,
  keyOf: (item: T) => string,
  childrenOf: (item: T) => Iterable<T>,
  seen = new Set<string>(),
): Generator<T> {
  for (const item of items) {
    const key = keyOf(item)
    if (seen.has(key)) continue
    seen.add(key)
    yield item
    yield* walkRetainedItems(childrenOf(item), keyOf, childrenOf, seen)
  }
}

/** Preorder: a retained fold emits its summary, then its retained contents, once each. */
export function* walkFoldPins(state: CompiledFoldState): Generator<RetainedFoldItem> {
  yield* walkRetainedItems(
    orderedFoldPins(state),
    (item) => item.kind === 'fold' ? `fold:${item.state.foldId}` : `placement:${item.source.placementId}`,
    (item) => item.kind === 'fold' ? orderedFoldPins(item.state) : [],
    new Set([`fold:${state.foldId}`]),
  )
}
