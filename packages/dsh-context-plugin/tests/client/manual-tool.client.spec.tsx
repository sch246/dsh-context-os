import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from './fixtures/render.tsx'
import { BlockEditor } from '../../src/client/context-os/BlockEditor.tsx'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

for (const kind of ['tool-pair', 'tool-exchange'] as const) {
  it('runs only the selected ' + kind + ' call and leaves the result in its draft', async () => {
    const call = { callId: 'b', name: 'echo', arguments: '{}' }
    const result = { callId: 'b', name: 'echo', content: 'old', estimatedTokens: 1, pruned: true }
    const body = kind === 'tool-pair' ? { toolPair: { call, result } } : { toolExchange: {
      calls: [{...call, callId: 'a', name: 'other'}, call],
      results: [{...result, callId: 'a', name: 'other', content: 'keep'}, result],
    } }
    const node: ChainNodeView = { kind, body, nodeId: 'n', title: 'test', pinned: false, omitted: false, updatedAt: 1, estimatedTokens: 1 }
    const commit = vi.fn()
    const response = Promise.withResolvers<Response>()
    const fetchMock = vi.fn((url: string) => url.includes('runTool') ? response.promise : Promise.resolve(Response.json({ tools: [] })))
    vi.stubGlobal('fetch', fetchMock)
    render(<BlockEditor sessionId="s" node={node} onCancel={vi.fn()} onCommit={commit} />)
    const button = screen.getByRole('button', { name: '运行工具 echo' })
    const args = screen.getAllByDisplayValue('{}').at(-1)!
    fireEvent.change(args, { target: { value: '{' } })
    fireEvent.click(button)
    expect(screen.getByText('参数需要是 JSON 对象')).toBeTruthy()
    fireEvent.change(args, { target: { value: '{"x":2}' } })
    fireEvent.click(button)
    fireEvent.click(button)
    response.resolve(Response.json({ ok: true, content: 'fresh', isError: false }))
    expect(await screen.findByDisplayValue('fresh')).toBeTruthy()
    expect(commit).not.toHaveBeenCalled()
    const requests = fetchMock.mock.calls.filter(([url]) => url.includes('runTool'))
    expect(requests).toHaveLength(1)
    expect(JSON.parse((requests[0] as unknown as [string, RequestInit])[1].body as string)).toEqual({
      sessionId: 's', name: 'echo', arguments: '{"x":2}',
    })
    if (kind === 'tool-exchange') expect(screen.getByDisplayValue('keep')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    const payload = commit.mock.calls[0]![1]
    expect(payload.toolPair?.result ?? payload.toolExchange.results[1]).toMatchObject({ callId: 'b', content: 'fresh', pruned: false })
  })
}
