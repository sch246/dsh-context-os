// Minimal synchronous scalar/object observable matching client-store's sync default.
export function createSnapshotStore<T>(initial: T) {
  let value = initial
  const listeners = new Set<() => void>()
  const set = (next: T) => {
    if (Object.is(value, next)) return
    value = next
    for (const listener of [...listeners]) listener()
  }
  return {
    getSnapshot: () => value,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    set,
    update(mutator: (draft: T) => void) { const draft = structuredClone(value); mutator(draft); set(draft) },
  }
}
