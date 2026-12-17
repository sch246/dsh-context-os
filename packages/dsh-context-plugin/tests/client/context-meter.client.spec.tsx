import { expect, it, vi } from 'vitest'
import { createContextMeter, type MeterSessionService } from '../../src/client/context-os/context-meter.ts'
import type { WorkspaceViewState } from '../../src/client/context-os/types.ts'

it('publishes only the edited active budget until the summary is part of a request', () => {
  let provider!: Parameters<MeterSessionService['provide']>[0]
  const publish = createContextMeter({ provide(descriptor) { provider = descriptor; return () => {} } })
  const source = (sessionId: string) => provider.resolve({ sessionId }).hooks.contextEstimate
  const current = source('s')
  const listener = vi.fn()
  const unsubscribe = current.subscribe(listener)
  const state = (revision: number, hasUnsentSummary: boolean) => ({
    sessionId: 's', revision, exists: true, traceCount: 1, chain: [],
    budget: { hasUnsentSummary, totalTokens: 150, byCategory: { system: 40, summary: 30 } },
  } as WorkspaceViewState)
  const clear = publish(state(3, true))
  expect(listener).toHaveBeenCalledOnce()
  expect(current.getSnapshot()).toEqual({ systemTokens: 40, messageTokens: 110 })
  expect(source('other').getSnapshot()).toBeUndefined()
  const clearNew = publish(state(4, false))
  expect(current.getSnapshot()).toBeUndefined()
  clear()
  expect(current.getSnapshot()).toBeUndefined()
  unsubscribe()
  clearNew()
  expect(current.getSnapshot()).toBeUndefined()
})
