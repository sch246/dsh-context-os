// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'
import { afterEach, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import * as api from '../../src/client/context-os/api.ts'
import { InlineCompressEditor } from '../../src/client/context-os/InlineCompressEditor.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('decodes UTF-8 SSE across arbitrary byte boundaries and rejects a missing terminal frame', async () => {
  const payload = 'event: model\ndata: {"provider":"p","model":"m","reasoningEffort":"high"}\n\n'
    + 'event: reasoning\ndata: {"delta":"第一行思考\\n"}\n\n'
    + 'event: reasoning\ndata: {"delta":"**最后一行思考**"}\n\n'
    + 'event: update\ndata: {"suggestedTitle":"标题","summaryText":"正"}\n\n'
    + 'event: done\ndata: {"ok":true,"suggestedTitle":"标题","summaryText":"正文","targetCount":1}\n\n'
  const bytes = new TextEncoder().encode(payload)
  const response = (data: Uint8Array) => new Response(new ReadableStream({ start(controller) {
    for (const byte of data) controller.enqueue(new Uint8Array([byte]))
    controller.close()
  } }), { headers: { 'Content-Type': 'text/event-stream' } })
  const fetchMock = vi.fn().mockResolvedValueOnce(response(bytes))
    .mockResolvedValueOnce(response(new TextEncoder().encode('event: update\ndata: {"suggestedTitle":"标题","summaryText":"正"}\n\n')))
  vi.stubGlobal('fetch', fetchMock)
  const onModel = vi.fn()
  const onReasoning = vi.fn()
  const onUpdate = vi.fn()
  const result = await api.requestContextualSummary('s', { placementIds: ['p'] }, undefined, { onModel, onReasoning, onUpdate })
  expect(result.summaryText).toBe('正文')
  expect(onModel).toHaveBeenCalledWith({ provider: 'p', model: 'm', reasoningEffort: 'high' })
  expect(onReasoning.mock.calls.map((c) => c[0])).toEqual(['第一行思考\n', '**最后一行思考**'])
  expect(onUpdate).toHaveBeenCalledWith({ suggestedTitle: '标题', summaryText: '正' })
  await expect(api.requestContextualSummary('s', { placementIds: ['p'] }, undefined, { onUpdate })).rejects.toMatchObject({ code: 'STREAM_INCOMPLETE' })
})

it('shows preview and actual models, streams a draft, then ignores late output after explicit stop', async () => {
  vi.spyOn(api, 'fetchSummaryModel').mockResolvedValue({ provider: 'preview', model: 'm', reasoningEffort: 'low' })
  let options: Parameters<typeof api.requestContextualSummary>[3]
  let finish: ((value: Awaited<ReturnType<typeof api.requestContextualSummary>>) => void) | undefined
  vi.spyOn(api, 'requestContextualSummary').mockImplementation((_session, _ids, _instruction, opts) => {
    options = opts
    return new Promise((resolve) => { finish = resolve })
  })
  vi.spyOn(api, 'previewCompression').mockResolvedValue({ revision: 1, frozenCount: 1, retainedCount: 0, warnings: [], branchImpact: { kind: 'none', affectedBranchCount: 1 } })
  render(<InlineCompressEditor sessionId="s" selection={{ placementIds: ['p'] }} revision={1} currentRevision={1} busy={false} onCancel={() => {}} onConfirm={async () => {}} />)
  await waitFor(() => expect(screen.getByText('将使用：preview/m · 推理 low')).toBeTruthy())
  const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
  fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '点击前的摘要草稿' } })
  fireEvent.change(screen.getByLabelText('附加要求（可选）'), { target: { value: '保留签名' } })
  fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
  expect(confirmSpy).toHaveBeenCalledTimes(1)
  const instruction = vi.mocked(api.requestContextualSummary).mock.calls[0]![2]
  expect(instruction).toContain('点击前的摘要草稿')
  expect(instruction).toContain('保留签名')
  act(() => {
    options?.onModel?.({ provider: 'actual', model: 'm2', reasoningEffort: 'high' })
    options?.onReasoning?.('第一行分析\n**正在汇总最后一行**\n')
  })
  expect(screen.getByText('思考中')).toBeTruthy()
  expect(document.querySelector('[data-thinking-last-line="true"]')?.textContent).toBe('正在汇总最后一行')
  expect(document.querySelector('[data-thinking-body="true"]')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: '展开思考中内容' }))
  expect(document.querySelector('[data-thinking-body="true"]')?.textContent).toContain('第一行分析')
  expect(document.querySelector('[data-thinking-body="true"]')?.textContent).toContain('正在汇总最后一行')
  fireEvent.click(screen.getByRole('button', { name: '收起思考中内容' }))
  expect(document.querySelector('[data-thinking-body="true"]')).toBeNull()
  act(() => {
    options?.onUpdate?.({ suggestedTitle: '流式标题', summaryText: '草稿' })
  })
  expect(screen.getByText('已思考')).toBeTruthy()
  expect(screen.getByText('实际使用：actual/m2 · 推理 high')).toBeTruthy()
  expect((screen.getByLabelText('摘要正文') as HTMLTextAreaElement).value).toBe('草稿')
  fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '我的草稿' } })
  expect(options?.signal?.aborted).toBe(false)
  fireEvent.click(screen.getByRole('button', { name: '停止生成' }))
  expect(options?.signal?.aborted).toBe(true)
  await act(async () => {
    options?.onUpdate?.({ suggestedTitle: '迟到标题', summaryText: '迟到输出' })
    finish?.({ suggestedTitle: '迟到标题', summaryText: '迟到结果', targetCount: 1, skippedPinnedCount: 0 })
  })
  expect((screen.getByLabelText('摘要正文') as HTMLTextAreaElement).value).toBe('我的草稿')
  expect(screen.getByText('已停止生成')).toBeTruthy()
})

for (const kind of ['none','middle','end'] as const) {
  it(`offers only safe compression actions for ${kind} forks`, async () => {
    vi.spyOn(api, 'previewCompression').mockResolvedValue({ revision: 4, frozenCount: 2, retainedCount: 1, warnings: ['保留组'], branchImpact: { kind, affectedBranchCount: 3 } })
    vi.spyOn(api, 'fetchSummaryModel').mockRejectedValue(new Error('manual'))
    const onConfirm = vi.fn().mockResolvedValue(undefined)
    render(<InlineCompressEditor sessionId="s" selection={{ placementIds: ['a','b','c'] }} revision={4} currentRevision={4} busy={false} onCancel={() => {}} onConfirm={onConfirm} />)
    await screen.findByText('保留组')
    fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '自然摘要' } })
    expect(Boolean(screen.queryByText('强制压缩'))).toBe(kind === 'end')
    fireEvent.click(screen.getByText(kind === 'none' ? '确认压缩' : '分支后压缩'))
    expect(onConfirm).toHaveBeenCalledWith('上下文摘要', '自然摘要', kind === 'none' ? 'requireConfirm' : 'branchAndCompress', 4)
  })
}
