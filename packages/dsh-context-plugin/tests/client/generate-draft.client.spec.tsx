import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { render } from './fixtures/render.tsx'
import { BlockEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { draftEditor } from '../../src/client/context-os/GenerateDraft.tsx'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const node: ChainNodeView = { kind: 'user', body: { text: '原文' }, nodeId: 'n', title: 'test', pinned: false, omitted: false, updatedAt: 1, estimatedTokens: 1 }
const generate = () => fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
const response = (text: string) => Response.json({ text: JSON.stringify({ text }) })

it('uses the current fields and replaces the draft on success without committing', async () => {
  const pending = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => pending.promise)
  vi.stubGlobal('fetch', fetch)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
  const commit = vi.fn()
  render(<BlockEditor node={node} sessionId="s" onCancel={vi.fn()} onCommit={commit} />)
  const input = screen.getByDisplayValue('原文')
  fireEvent.change(input, { target: { value: '未保存' } })
  generate()
  expect(confirm).toHaveBeenCalledTimes(1)
  expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toMatchObject({ sessionId: 's', editor: { kind: 'user', fields: { text: '未保存' } } })
  fireEvent.change(input, { target: { value: '生成中输入' } })
  pending.resolve(response('新稿'))
  await screen.findByDisplayValue('新稿')
  expect(commit).not.toHaveBeenCalled()
  fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
  expect(commit.mock.calls[0]![1].text).toBe('新稿')
})

it('ignores late responses after stop or unmount, and preserves the draft on malformed output', async () => {
  const late = Promise.withResolvers<Response>()
  const fetch = vi.fn((_url: string, _init: RequestInit) => new Promise<Response>(() => {}))
    .mockReturnValueOnce(late.promise).mockResolvedValueOnce(Response.json({ text: '{' }))
  vi.stubGlobal('fetch', fetch)
  const view = render(<BlockEditor node={node} sessionId="s" draftMode onCancel={vi.fn()} onCommit={vi.fn()} />)
  generate()
  fireEvent.click(screen.getByRole('button', { name: '停止生成' }))
  expect(fetch.mock.calls[0]![1].signal?.aborted).toBe(true)
  await act(async () => { late.resolve(response('迟到')) })
  generate()
  await screen.findByRole('alert')
  expect(screen.getByDisplayValue('原文')).toBeTruthy()
  generate()
  view.unmount()
  expect(fetch.mock.calls[2]![1].signal?.aborted).toBe(true)
})

it('omits blank summary instructions and keeps standalone summary edits on empty output', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ text: '   ' }))
  vi.stubGlobal('fetch', fetch)
  const commit = vi.fn()
  render(<BlockEditor node={{ ...node, kind: 'context', title: '已有标题', messageRole: 'developer' }}
    sessionId="s" summaryMember onCancel={vi.fn()} onCommit={commit} />)
  fireEvent.change(screen.getByLabelText('摘要生成要求'), { target: { value: '  ' } })
  generate()
  expect(JSON.parse(fetch.mock.calls[0]![1].body).editor).toEqual({ kind: 'compression-summary', fields: { text: '原文' } })
  await screen.findByRole('alert')
  expect(screen.getByDisplayValue('原文')).toBeTruthy()
  expect(screen.getByDisplayValue('已有标题')).toBeTruthy()
  expect(commit).not.toHaveBeenCalled()
})

it('limits tool edits to text fields and keeps call/result identity and flags', () => {
  const initial = { kind: 'tool-pair' as const, title: '', text: '', reasoning: '', toolPair: {
    call: { callId: 'c', name: 'tool', arguments: '{}' }, result: { callId: 'c', name: 'tool', content: '旧', isError: true },
  } }
  const { editor, parse } = draftEditor(initial)
  const output = { ...editor.fields, 'calls.0.name': 'new', 'results.0.content': '新' }
  expect(parse(JSON.stringify(output))(initial).toolPair).toEqual({
    call: { callId: 'c', name: 'new', arguments: '{}' }, result: { callId: 'c', name: 'new', content: '新', isError: true },
  })
  expect(() => parse(JSON.stringify({ ...output, callId: 'override' }))).toThrow()
})

it('shows collapsible last-line thinking disclosure when generate-draft streams reasoning SSE', async () => {
  const payload = 'event: reasoning\ndata: {"delta":"步骤一：梳理上下文\\n"}\n\n'
    + 'event: reasoning\ndata: {"delta":"## 步骤二：润色摘要正文"}\n\n'
    + 'event: done\ndata: {"text":"新生成的摘要"}\n\n'
  const sse = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload))
      controller.close()
    },
  }), { headers: { 'Content-Type': 'text/event-stream' } })
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(sse))
  render(<BlockEditor node={{ ...node, kind: 'context', title: '摘要', messageRole: 'developer' }}
    sessionId="s" summaryMember draftMode onCancel={vi.fn()} onCommit={vi.fn()} />)
  generate()
  await screen.findByDisplayValue('新生成的摘要')
  expect(screen.getByText('已思考')).toBeTruthy()
  expect(document.querySelector('[data-thinking-last-line="true"]')?.textContent).toBe('步骤二：润色摘要正文')
  fireEvent.click(screen.getByRole('button', { name: '展开已思考内容' }))
  expect(document.querySelector('[data-thinking-body="true"]')?.textContent).toContain('步骤一：梳理上下文')
  expect(document.querySelector('[data-thinking-body="true"]')?.textContent).toContain('步骤二：润色摘要正文')
})
