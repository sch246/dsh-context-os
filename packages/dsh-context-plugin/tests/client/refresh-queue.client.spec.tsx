import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useContextState } from '../../src/client/context-os/useContextState.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('commits a slow first response and coalesces subsequent refreshes without cancelling it', async () => {
  const requests: Array<{ signal: AbortSignal; reply: (revision: number) => void }> = []
  const sessionId = 'slow-initial-state'
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => new Promise<Response>(resolve => {
    requests.push({
      signal: init.signal!,
      reply: revision => resolve(new Response(JSON.stringify({ sessionId, revision, exists: true, chain: [] }))),
    })
  }))
  const { result } = renderHook(() => useContextState({ sessionId, running: false }))
  act(() => {
    void result.current.refresh()
    void result.current.refresh()
  })
  expect(requests).toHaveLength(1)
  expect(requests[0]!.signal.aborted).toBe(false)
  await act(async () => requests[0]!.reply(1))
  await waitFor(() => expect(result.current.state?.revision).toBe(1))
  expect(requests).toHaveLength(2)
  await act(async () => requests[1]!.reply(2))
  await waitFor(() => expect(result.current.state?.revision).toBe(2))
  expect(requests).toHaveLength(2)
})
