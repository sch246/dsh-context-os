import { cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useContextState } from '../../src/client/context-os/useContextState.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('restores the editor after leaving ACP even with the same revision and an ACP-like preset name', async () => {
  const sessionId = 'route-switch'
  let driver = 'acp'
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({
    sessionId, revision: 3, exists: true, chain: [], capabilities: { driver },
  })))
  const { result, rerender } = renderHook((selectedProvider: string) => useContextState({
    sessionId, running: false, selectedProvider, sessionHint: { agentPreset: 'my-acp-test' },
  }), { initialProps: 'remote' })
  await waitFor(() => expect(result.current.state?.capabilities?.driver).toBe('acp'))
  expect(result.current.effectiveMode).toBe('raw')
  driver = 'native'
  rerender('acp-local')
  await waitFor(() => expect(result.current.effectiveMode).toBe('context'))
})
