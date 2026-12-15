import { useSyncExternalStore, type SetStateAction } from 'react'
import type { NodeFieldsValue } from './BlockEditor.tsx'

// Inputs subscribe independently. Typing never projects the group or rerenders the flow.
export function createFields(initial: NodeFieldsValue) {
  let value = initial
  const listeners = new Set<() => void>()
  return {
    read: () => value,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    write(next: SetStateAction<NodeFieldsValue>) {
      value = typeof next === 'function' ? next(value) : next
      for (const listener of listeners) listener()
    },
  }
}

export type Fields = ReturnType<typeof createFields>

export function useFields(source: Fields) {
  return useSyncExternalStore(source.subscribe, source.read)
}
