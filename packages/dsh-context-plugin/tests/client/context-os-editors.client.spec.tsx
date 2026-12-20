// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { makeTranslate, en, zh } from './fixtures/locale.ts'
import { en as commonEn } from './fixtures/common-en.ts'
import type { ChatNodeViewProps } from '../../src/client/context-os/host-kit.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import { BlockEditor, GroupDraftEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { Seam } from '../../src/client/context-os/Seam.tsx'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'
import {
  buildContextFlowElement,
  makeChainNode,
  makeWorkspaceState,
  renderContextFlow,
  revealSeamControls,
  zhTranslate as t,
} from './fixtures/context-flow.tsx'

const tEn: ChatNodeViewProps['t'] = makeTranslate(en, commonEn)

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('In-place editors, file-ref/tool autocomplete & group edit frame', () => {
  it('uses Tooltip label without empty black pill, orders reasoning before body/assistantText, and replaces note with context in insert menu', async () => {
    const toolNode = makeChainNode({
      placementId: 'pl-tool-u12',
      nodeId: 'n-tool-u12',
      kind: 'tool-exchange',
      title: 'multi_tool',
      body: {
        toolExchange: {
          reasoning: '先思考再调工具',
          assistantText: '这是附带说明',
          calls: [
            { callId: 'c1', name: 'read_file', arguments: '{"path":"a.ts"}' },
            { callId: 'c2', name: 'grep_search', arguments: '{"query":"foo"}' },
          ],
          results: [
            { callId: 'c1', name: 'read_file', content: 'ok1' },
            { callId: 'c2', name: 'grep_search', content: 'ok2' },
          ],
        },
      },
    })
    const assistantNode = makeChainNode({
      placementId: 'pl-asst-u12',
      nodeId: 'n-asst-u12',
      kind: 'assistant',
      title: '助手',
      body: { reasoning: '助手思考内容', text: '助手正文内容' },
    })

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (String(url).includes('context-os.tools')) {
        return Promise.resolve(
          new Response(JSON.stringify({ ok: true, tools: [] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(
        new Response(
          JSON.stringify({
            ok: true,
            nodeId: 'new-node',
            placementId: 'pl-new',
            state: makeWorkspaceState([toolNode, assistantNode], 2),
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderContextFlow([toolNode, assistantNode])

    // 1. Tooltip on local edit buttons renders actual label text with side="bottom" (never an empty pill)
    const editReasoningBtn = screen.getByRole('button', { name: '编辑思考与说明' })
    fireEvent.pointerEnter(editReasoningBtn, { pointerType: 'pen' })
    const reasoningTooltip = container.querySelector('[role="tooltip"]') as HTMLElement
    expect(reasoningTooltip).not.toBeNull()
    expect(reasoningTooltip.textContent?.trim()).toBe('编辑思考与说明')
    expect(reasoningTooltip.getAttribute('data-side')).toBe('bottom')
    fireEvent.pointerLeave(editReasoningBtn)

    const editSecondCallBtn = screen.getByRole('button', { name: '编辑 grep_search' })
    fireEvent.pointerEnter(editSecondCallBtn, { pointerType: 'pen' })
    const callTooltip = container.querySelector('[role="tooltip"]') as HTMLElement
    expect(callTooltip).not.toBeNull()
    expect(callTooltip.textContent?.trim()).toBe('编辑 grep_search')
    expect(callTooltip.getAttribute('data-side')).toBe('bottom')
    fireEvent.pointerLeave(editSecondCallBtn)

    // 2. ToolExchange BlockEditor puts reasoning before assistantText
    fireEvent.click(editReasoningBtn)
    const toolReasoningSection = container.querySelector('[data-editor-section="reasoning"]') as HTMLElement
    const toolAssistantSection = container.querySelector('[data-editor-section="assistantText"]') as HTMLElement
    expect(toolReasoningSection).not.toBeNull()
    expect(toolAssistantSection).not.toBeNull()
    expect(
      toolReasoningSection.compareDocumentPosition(toolAssistantSection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 3. Ordinary assistant BlockEditor puts reasoning before body textarea
    const asstBlock = container.querySelector('[data-placement-id="pl-asst-u12"]') as HTMLElement
    const asstEditBtn = asstBlock.querySelector('button[aria-label="编辑"]') as HTMLButtonElement
    fireEvent.click(asstEditBtn)
    const asstReasoningSection = container.querySelector('[data-editor-section="reasoning"]') as HTMLElement
    const asstBodySection = container.querySelector('[data-editor-section="body"]') as HTMLElement
    expect(asstReasoningSection).not.toBeNull()
    expect(asstBodySection).not.toBeNull()
    expect(
      asstReasoningSection.compareDocumentPosition(asstBodySection) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 4. Seam insert menu replaces 备注 with 上下文注入 & uses 文件引用 (default snapshot)
    const seam0 = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]') as HTMLElement
    fireEvent.pointerEnter(seam0)
    await revealSeamControls(seam0)
    const plusBtn = seam0.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
    fireEvent.contextMenu(plusBtn)

    expect(screen.getByRole('menuitem', { name: /上下文注入/ })).toBeTruthy()
    expect(screen.getByRole('menuitem', { name: /文件引用/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /备注/ })).toBeNull()
    expect(screen.queryByRole('menuitem', { name: /活文件引用/ })).toBeNull()

    fireEvent.click(screen.getByRole('menuitem', { name: /上下文注入/ }))
    fireEvent.click(container.querySelector('[data-insertion] button[title^="原地保存"]')!)
    await waitFor(() => {
      const insertCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
      expect(insertCall).toBeTruthy()
      const [body, insert] = JSON.parse(String((insertCall![1] as RequestInit).body)).ops
      expect(body.type).toBe('node.create')
      expect(insert).toMatchObject({ type: 'placement.insertAfter', nodeId: body.id })
      expect(body).toMatchObject({
        kind: 'context',
        title: '上下文注入',
        messageRole: 'user',
      })
    })
  })

  it('syncs file-ref content from disk into snapshot textarea and autocompletes tool name with JSON Schema skeleton', async () => {
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (String(url).includes('context-os.readFile')) {
        const req = JSON.parse(String(init?.body))
        if (req.path === 'src/missing.ts') {
          return Promise.resolve(
            new Response(JSON.stringify({ ok: false, error: '文件不存在：src/missing.ts' }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          )
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              path: req.path,
              resolvedPath: `/tmp/ws/${req.path}`,
              content: 'export const answer = 42\n',
              bytes: 25,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      if (String(url).includes('context-os.tools')) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              tools: [
                {
                  name: 'read_file',
                  description: '读取工作区指定文件内容',
                  parameters: {
                    type: 'object',
                    required: ['path', 'limit', 'mode'],
                    properties: {
                      path: { type: 'string' },
                      limit: { type: 'integer' },
                      mode: { type: 'string', enum: ['utf8', 'binary'] },
                      offset: { type: 'number' },
                    },
                  },
                },
              ],
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
      return Promise.resolve(new Response('{}', { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    // 1. File-ref defaults to snapshot, shows snapshot textarea, syncs disk file, and preserves content on error
    const fileRefNode = makeChainNode({
      placementId: 'pl-f1',
      nodeId: 'n-f1',
      kind: 'file-ref',
      title: '文件引用',
      fileRef: { path: 'src/index.ts', mode: 'snapshot' },
      body: { text: '' },
    })
    const { unmount } = render(
      <BlockEditor
        node={fileRefNode}
        sessionId="sess-u12-tools"
        onCommit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )
    const modeSelect = screen.getByLabelText('文件引用模式') as HTMLSelectElement
    expect(modeSelect.value).toBe('snapshot')
    const snapshotTextarea = screen.getByLabelText('快照正文') as HTMLTextAreaElement
    expect(snapshotTextarea).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '同步当前文件' }))
    await waitFor(() => {
      expect(snapshotTextarea.value).toBe('export const answer = 42\n')
      expect(screen.getByRole('status').textContent).toContain('已同步 · 25 字节')
    })

    // Error on sync shows alert without discarding existing snapshot text
    fireEvent.change(screen.getByLabelText('引用文件路径'), { target: { value: 'src/missing.ts' } })
    fireEvent.click(screen.getByRole('button', { name: '同步当前文件' }))
    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain('文件不存在')
    })
    expect(snapshotTextarea.value).toBe('export const answer = 42\n')
    unmount()

    // 2. ToolExchangeFields autocompletes tool name & auto-fills JSON Schema skeleton
    const toolNode = makeChainNode({
      placementId: 'pl-t1',
      nodeId: 'n-t1',
      kind: 'tool-exchange',
      title: '工具交互',
      body: {
        toolExchange: {
          calls: [{ callId: 'call_1', name: '', arguments: '{}' }],
          results: [{ callId: 'call_1', name: '', content: '' }],
        },
      },
    })
    render(
      <BlockEditor
        node={toolNode}
        sessionId="sess-u12-tools"
        onCommit={vi.fn()}
        onCancel={vi.fn()}
      />,
    )

    const nameInput = screen.getByLabelText('调用 #1 工具名称') as HTMLInputElement
    await waitFor(() => {
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('context-os.tools'))).toBe(true)
    })
    fireEvent.focus(nameInput)
    fireEvent.change(nameInput, { target: { value: 'read' } })

    const option = await screen.findByRole('option', { name: /read_file/ })
    // Autocomplete dropdown keeps tool description as reference
    expect(option.textContent).toContain('读取工作区指定文件内容')
    fireEvent.mouseDown(option)

    expect(nameInput.value).toBe('read_file')
    const argsTextarea = screen.getByLabelText('调用 #1 参数') as HTMLTextAreaElement
    expect(JSON.parse(argsTextarea.value)).toEqual({
      path: '',
      limit: 0,
      mode: 'utf8',
    })
    // Selected tool no longer renders a space-consuming description hint block in the card body
    expect(document.querySelector('[data-tool-schema-hint]')).toBeNull()
    expect(screen.queryByText('读取工作区指定文件内容')).toBeNull()
  })

  it.each([
    ['保存', 'save', false],
    ['分支', 'branch', false],
    ['分支生成', 'branch', true],
    ['复制并分支', 'cloneBranch', false],
    ['重新生成', 'replaceSubtree', true],
  ] as const)('dispatches nested %s at the second occurrence and runs only from the returned cursor', async (label, mode, generate) => {
    const leaf = makeChainNode({ nodeId: 'dup', placementId: undefined, kind: 'context', body: { text: '原文' } })
    const inner = makeChainNode({ kind: 'container', nodeId: 'inner', placementId: undefined, title: '内层', children: [
      { ...leaf, slotId: 'left' }, { ...leaf, slotId: 'right' },
    ] })
    const root = makeChainNode({ kind: 'container', nodeId: 'outer', placementId: 'owner', title: '外层', children: [inner] })
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ ok: true, state: makeWorkspaceState([{ ...root, placementId: 'new-tip' }], 8) }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow([root])
    fireEvent.click(screen.getByText('外层'))
    fireEvent.click(screen.getByText('内层'))
    fireEvent.click(container.querySelectorAll('[aria-label="编辑上下文"]')[1]!)
    fireEvent.change(screen.getByDisplayValue('原文'), { target: { value: '新内容' } })
    if (label === '分支' || label === '保存') fireEvent.click(screen.getByRole('button', { name: label }))
    else {
      fireEvent.keyDown(screen.getByRole('button', { name: label === '重新生成' ? '保存' : '分支' }), { key: 'ArrowDown' })
      fireEvent.click(screen.getByRole('menuitem', { name: new RegExp(label) }))
    }
    await waitFor(() => expect(screen.queryByDisplayValue('新内容')).toBeNull())
    expect(fetchMock).toHaveBeenCalledTimes(generate ? 2 : 1)
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({
      expectedRevision: 1, op: { type: 'placement.editAction', mode, placementId: 'owner', text: '新内容',
        path: [{ index: 0, expectedNodeId: 'inner' }, { index: 1, expectedNodeId: 'dup' }] },
    })
    if (generate) {
      expect(fetchMock.mock.calls[1]![0]).toContain('context-os.run')
      expect(JSON.parse(String(fetchMock.mock.calls[1]![1]?.body))).toMatchObject({ expectedCursorId: 'placement:new-tip', expectedRevision: 8 })
    }
  })

  it('never runs after a rejected branch and keeps the second occurrence editable for a group save', async () => {
    const leaf = makeChainNode({ nodeId: 'same', placementId: undefined, kind: 'user', body: { text: '旧内容' } })
    const root = makeChainNode({ nodeId: 'group', placementId: 'owner', kind: 'container', title: '重复片段',
      children: [{ ...leaf, slotId: 'one' }, { ...leaf, slotId: 'two' }] })
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: false, error: 'Revision conflict' }, { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ok: true, state: makeWorkspaceState([root], 2) }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow([root])
    fireEvent.click(screen.getByText('重复片段'))
    fireEvent.click(container.querySelectorAll('[data-context-node="same"] button[aria-label="编辑"]')[1]!)
    fireEvent.change(screen.getByLabelText('用户消息内容'), { target: { value: '只改第二处' } })
    fireEvent.click(screen.getByRole('button', { name: '分支生成' }))
    await screen.findByText(/Revision conflict/)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(screen.getByDisplayValue('只改第二处')).toBeTruthy()
    fireEvent.click(container.querySelector('button[aria-label="编辑组"]')!)
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const body = JSON.parse(fetchMock.mock.calls[1]![1].body)
    expect(body.op.draft.children.map((c: ChainNodeView & {text: string}) => [c.slotId, c.text]))
      .toEqual([['one', '旧内容'], ['two', '只改第二处']])
  })

  it('opens ancestor scopes in place and restores child fields and selection when cancelling each scope', async () => {
    const leafContext = makeChainNode({
      placementId: undefined,
      nodeId: 'leaf-ctx-1',
      kind: 'context',
      title: '上下文注入',
      messageRole: 'user',
      body: { text: '原始注入内容' },
    })
    const subGroup = makeChainNode({
      placementId: undefined,
      nodeId: 'sub-grp-1',
      kind: 'container',
      title: '内层子组',
      children: [leafContext],
    })
    const topGroup = makeChainNode({
      placementId: 'pl-top-grp',
      nodeId: 'top-grp-1',
      kind: 'container',
      title: '最外层顶层组',
      children: [subGroup],
    })

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, state: makeWorkspaceState([topGroup], 2) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderContextFlow([topGroup])

    // Expand outer group and nested sub-group, then edit the nested leaf item
    fireEvent.click(screen.getByText('最外层顶层组'))
    fireEvent.click(screen.getByText('内层子组'))
    const leafBlock = container.querySelector('[data-context-node="leaf-ctx-1"]') as HTMLElement
    const editBtn = leafBlock.querySelector('button[aria-label="编辑上下文"]') as HTMLButtonElement
    fireEvent.click(editBtn)

    expect(screen.queryByRole('button', { name: '更多' })).toBeNull()
    expect(screen.getByRole('button', { name: '分支' })).toBeTruthy()

    // Make unsaved edits to text and messageRole
    const bodyTextarea = screen.getByDisplayValue('原始注入内容') as HTMLTextAreaElement
    fireEvent.change(bodyTextarea, { target: { value: '未保存的新注入内容' } })
    const roleSelect = screen.getByLabelText('注入消息角色') as HTMLSelectElement
    fireEvent.change(roleSelect, { target: { value: 'developer' } })

    bodyTextarea.focus()
    bodyTextarea.setSelectionRange(1, 4, 'backward')
    const openGroup = (id: string) => fireEvent.click(container.querySelector(`[data-context-node="${id}"] button[aria-label="编辑组"]`)!)
    openGroup('sub-grp-1')
    expect(screen.getByDisplayValue('未保存的新注入内容')).toBe(bodyTextarea)
    const sub = screen.getByLabelText('子组标题') as HTMLInputElement
    fireEvent.change(sub, { target: { value: '中间标题' } })
    openGroup('top-grp-1')
    expect(container.querySelectorAll('[data-group-edit-frame]')).toHaveLength(2)
    expect(screen.getByDisplayValue('未保存的新注入内容')).toBe(bodyTextarea)
    fireEvent.change(bodyTextarea, { target: { value: '外层临时文本' } })
    fireEvent.change(sub, { target: { value: '外层临时标题' } })
    fireEvent.keyDown(screen.getByLabelText('固化组标题'), { key: 'Escape' })
    expect(screen.getByLabelText('子组标题')).toBe(sub)
    expect(sub.value).toBe('中间标题')
    expect(bodyTextarea.value).toBe('未保存的新注入内容')
    fireEvent.keyDown(sub, { key: 'Escape' })
    expect(document.activeElement).toBe(bodyTextarea)
    expect([bodyTextarea.selectionStart, bodyTextarea.selectionEnd, bodyTextarea.selectionDirection]).toEqual([1, 4, 'backward'])
    expect(roleSelect.value).toBe('developer')
    openGroup('top-grp-1')
    fireEvent.change(bodyTextarea, { target: { value: '临时完成' } })
    fireEvent.click(screen.getByRole('button', { name: '完成' }))
    expect(screen.queryByLabelText('注入消息角色')).toBeNull()
    fireEvent.keyDown(screen.getByLabelText('固化组标题'), { key: 'Escape' })
    expect(screen.getByDisplayValue('未保存的新注入内容')).toBe(document.activeElement)
    expect(fetchMock).not.toHaveBeenCalled()
    openGroup('top-grp-1')
    const branchBtn = screen.getByRole('button', { name: '分支' })
    // Commit via top-level 分支 -> sends group.commitDraft with updated nested leaf
    fireEvent.click(branchBtn)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const reqBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
    expect(reqBody.op).toMatchObject({
      type: 'group.commitDraft',
      placementId: 'pl-top-grp',
      mode: 'branch',
      draft: {
        kind: 'container',
        title: '最外层顶层组',
        children: [
          {
            kind: 'container',
            title: '内层子组',
            children: [
              expect.objectContaining({
                kind: 'context',
                text: '未保存的新注入内容',
                messageRole: 'developer',
              }),
            ],
          },
        ],
      },
    })
  })

  it('discards stale file-sync responses and merges valid text without overwriting newer title or path edits', async () => {
    let resolveA!: (res: Response) => void
    let resolveB!: (res: Response) => void
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { path?: string }
      if (body.path === 'src/a.ts') {
        return new Promise<Response>((resolve) => {
          resolveA = resolve
        })
      }
      if (body.path === 'src/b.ts') {
        return new Promise<Response>((resolve) => {
          resolveB = resolve
        })
      }
      return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'unexpected' }), { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const fileRefNode = makeChainNode({
      placementId: 'pl-file-race',
      nodeId: 'n-file-race',
      kind: 'file-ref',
      title: '旧标题',
      fileRef: { path: 'src/a.ts', mode: 'snapshot' },
      body: { text: '初始内容' },
    })

    const onCommit = vi.fn()
    render(
      <BlockEditor
        node={fileRefNode}
        sessionId="sess-race"
        onCommit={onCommit}
        onCancel={vi.fn()}
        t={tEn}
      />,
    )

    const titleInput = screen.getByLabelText('片段标题') as HTMLInputElement
    const pathInput = screen.getByLabelText('引用文件路径') as HTMLInputElement
    const bodyTextarea = screen.getByLabelText('快照正文') as HTMLTextAreaElement

    // 1. Start syncing A, then immediately edit title before A resolves -> A merges text while keeping new title
    fireEvent.click(screen.getByRole('button', { name: '同步当前文件' }))
    fireEvent.change(titleInput, { target: { value: '用户新标题' } })

    await act(async () => {
      resolveA(
        new Response(
          JSON.stringify({ ok: true, path: 'src/a.ts', resolvedPath: '/ws/src/a.ts', content: 'A_CONTENT', bytes: 9 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })

    await waitFor(() => {
      expect(bodyTextarea.value).toBe('A_CONTENT')
      expect(titleInput.value).toBe('用户新标题')
      expect(screen.getByRole('status').textContent).toBe('Synced · 9 bytes')
    })

    // 2. Start syncing A again, immediately switch path to B and sync B; resolve B then stale A -> stale A is ignored
    fireEvent.click(screen.getByRole('button', { name: '同步当前文件' }))
    const staleResolveA = resolveA
    fireEvent.change(pathInput, { target: { value: 'src/b.ts' } })
    fireEvent.click(screen.getByRole('button', { name: '同步当前文件' }))

    await act(async () => {
      resolveB(
        new Response(
          JSON.stringify({ ok: true, path: 'src/b.ts', resolvedPath: '/ws/src/b.ts', content: 'B_CONTENT', bytes: 9 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })
    await waitFor(() => {
      expect(bodyTextarea.value).toBe('B_CONTENT')
    })

    await act(async () => {
      staleResolveA(
        new Response(
          JSON.stringify({ ok: true, path: 'src/a.ts', resolvedPath: '/ws/src/a.ts', content: 'STALE_A_OVERWRITE', bytes: 17 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })
    await Promise.resolve()

    expect(pathInput.value).toBe('src/b.ts')
    expect(titleInput.value).toBe('用户新标题')
    expect(bodyTextarea.value).toBe('B_CONTENT')
  })

  it('preserves a stale local draft when opening an ancestor and never applies it to the wrong occurrence', async () => {
    const childA = makeChainNode({
      placementId: undefined,
      nodeId: 'child-a',
      kind: 'context',
      title: '条目 A',
      body: { text: '原始 A' },
    })
    const childB = makeChainNode({
      placementId: undefined,
      nodeId: 'child-b',
      kind: 'context',
      title: '条目 B',
      body: { text: '原始 B' },
    })
    const groupRev1 = makeChainNode({
      placementId: 'pl-grp-stale',
      nodeId: 'n-grp-stale',
      kind: 'container',
      title: '外层组',
      children: [childA, childB],
    })

    const { container, rerender } = renderContextFlow([groupRev1], vi.fn(), { revision: 1 })
    // Expand group and open inline BlockEditor on childA at rev 1
    const groupToggle = container.querySelector('[data-context-node="n-grp-stale"] button[aria-expanded]') as HTMLButtonElement
    fireEvent.click(groupToggle)
    const editBtns = container.querySelectorAll('[data-context-node="child-a"] button[aria-label]')
    const editBtn = [...editBtns].find((b) => b.getAttribute('aria-label')?.includes('编辑')) as HTMLButtonElement
    fireEvent.click(editBtn)
    fireEvent.change(screen.getByDisplayValue('原始 A'), { target: { value: '本地 A' } })
    const groupRev2SameChild = makeChainNode({
      placementId: 'pl-grp-stale',
      nodeId: 'n-grp-stale',
      kind: 'container',
      title: '外层组（已外部更新）',
      children: [childA, childB],
    })
    rerender(buildContextFlowElement([groupRev2SameChild], vi.fn(), { revision: 2 }))
    fireEvent.click(container.querySelector('[data-context-node="n-grp-stale"] button[aria-label="编辑组"]')!)
    expect(container.querySelector('[data-group-edit-frame="true"]')).toBeNull()
    expect(screen.getByDisplayValue('本地 A')).toBeTruthy()
    expect(screen.getByText(/片段打开后会话已更新/)).toBeTruthy()

    cleanup()

    // Direct GroupDraftEditor guard: mismatched child path must NOT prefill wrong row at index 0
    const groupReordered = makeChainNode({
      placementId: 'pl-grp-stale',
      nodeId: 'n-grp-stale',
      kind: 'container',
      title: '外层组',
      children: [childB, childA],
    })
    const onCommit = vi.fn()
    render(
      <GroupDraftEditor
        node={groupReordered}
        initialChildPatch={{
          path: [{ index: 0, expectedNodeId: 'child-a' }],
          fields: { title: '错误覆写标题', text: '错误覆写正文' },
        }}
        onCommit={onCommit}
        onCancel={vi.fn()}
        t={t}
      />,
    )
    expect(screen.queryByText(/错误覆写标题/)).toBeNull()
    expect(screen.queryByDisplayValue('错误覆写正文')).toBeNull()
    expect(screen.getByText(/条目 B/)).toBeTruthy()
  })

  it('renders tool-exchange edit Tooltip/ARIA labels through typed locale dictionary', () => {
    const toolExchangeNode = makeChainNode({
      placementId: 'pl-i18n-tool',
      nodeId: 'n-i18n-tool',
      kind: 'tool-exchange',
      title: 'tool-exchange',
      body: {
        toolExchange: {
          reasoning: 'Let me run two tools',
          calls: [
            { callId: 'c-en-1', name: 'read_file', arguments: '{}' },
            { callId: 'c-en-2', name: 'grep_search', arguments: '{}' },
          ],
          results: [
            { callId: 'c-en-1', name: 'read_file', content: 'ok', estimatedTokens: 2 },
            { callId: 'c-en-2', name: 'grep_search', content: 'ok', estimatedTokens: 2 },
          ],
        },
      },
    })
    renderContextFlow([toolExchangeNode], vi.fn(), { translate: tEn })
    expect(screen.getByRole('button', { name: 'Edit reasoning and notes' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Edit grep_search' })).toBeTruthy()
  })

  it('renders user-bubble WYSIWYG editor without title input or reasoning toggle, preserves attachments, and derives title from new first line', () => {
    const onCommit = vi.fn()
    const userNode = makeChainNode({
      placementId: 'pl-u14-user',
      nodeId: 'n-u14-user',
      kind: 'user',
      title: '旧问题第一行',
      contentBlocks: [
        { type: 'text', text: '旧问题第一行\n补充说明' },
        { type: 'image', attachment: { id: 'img-1', name: 'screenshot.png', mime: 'image/png', bytes: 1024 } },
      ],
      body: { text: '旧问题第一行\n补充说明' },
    })

    const { container } = render(
      <BlockEditor
        node={userNode}
        onCommit={onCommit}
        onCancel={vi.fn()}
        t={t}
      />,
    )

    expect(container.querySelector('[data-editor-variant="user-bubble"]')).not.toBeNull()
    expect(screen.queryByLabelText('片段标题')).toBeNull()
    expect(screen.queryByRole('button', { name: /思考过程/ })).toBeNull()
    expect(container.querySelector('[data-editor-attachments="true"]')).not.toBeNull()
    expect(screen.getByText('screenshot.png')).toBeTruthy()

    const textarea = screen.getByLabelText('用户消息内容') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '改写后的新首行\n第二行内容' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))

    expect(onCommit).toHaveBeenCalledWith(
      { mode: 'save', triggerRun: false },
      expect.objectContaining({
        title: '改写后的新首行',
        text: '改写后的新首行\n第二行内容',
      }),
    )
  })

  it('renders assistant-inline WYSIWYG editor hiding reasoning for pure A1 assistant while keeping it for legacy assistant with body.reasoning', () => {
    const onCommit = vi.fn()
    const pureAssistant = makeChainNode({
      placementId: 'pl-u14-asst-pure',
      nodeId: 'n-u14-asst-pure',
      kind: 'assistant',
      title: '纯回答首行',
      body: { text: '纯回答首行' },
    })

    const { container, rerender } = render(
      <BlockEditor
        node={pureAssistant}
        onCommit={onCommit}
        onCancel={vi.fn()}
        t={t}
      />,
    )

    expect(container.querySelector('[data-editor-variant="assistant-inline"]')).not.toBeNull()
    expect(screen.queryByLabelText('片段标题')).toBeNull()
    expect(container.querySelector('[data-editor-section="reasoning"]')).toBeNull()
    expect(screen.queryByRole('button', { name: /编辑思考过程/ })).toBeNull()

    const textarea = screen.getByLabelText('助手消息内容') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '新的助手回复首行\n明细' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onCommit).toHaveBeenCalledWith(
      { mode: 'save', triggerRun: false },
      expect.objectContaining({
        title: '新的助手回复首行',
        text: '新的助手回复首行\n明细',
      }),
    )

    const legacyAssistant = makeChainNode({
      placementId: 'pl-u14-asst-legacy',
      nodeId: 'n-u14-asst-legacy',
      kind: 'assistant',
      title: '旧回答',
      body: { text: '旧正文', reasoning: '旧推理内容' },
    })
    rerender(
      <BlockEditor
        key="legacy-asst"
        node={legacyAssistant}
        onCommit={onCommit}
        onCancel={vi.fn()}
        t={t}
      />,
    )
    expect(container.querySelector('[data-editor-variant="assistant-inline"]')).not.toBeNull()
    expect(container.querySelector('[data-editor-section="reasoning"]')).not.toBeNull()
    expect(screen.getByDisplayValue('旧推理内容')).toBeTruthy()
  })

  it('renders refined reasoning-inline and tool-pair-card editors with JSON validation, formatting, skeleton button, and collapsible callId', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          ok: true,
          tools: [
            {
              name: 'read_file',
              description: '读取工作区文件',
              parameters: {
                type: 'object',
                required: ['path'],
                properties: { path: { type: 'string' } },
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    // 1. reasoning-inline
    const reasoningNode = makeChainNode({
      placementId: 'pl-u14-r',
      nodeId: 'n-u14-r',
      kind: 'reasoning',
      title: '思考过程',
      body: { text: '步骤一' },
    })
    const onReasoningCommit = vi.fn()
    const { container: rContainer, unmount: unmountR } = render(
      <BlockEditor node={reasoningNode} onCommit={onReasoningCommit} onCancel={vi.fn()} t={t} />,
    )
    expect(rContainer.querySelector('[data-editor-variant="reasoning-inline"]')).not.toBeNull()
    expect(screen.queryByLabelText('片段标题')).toBeNull()
    fireEvent.change(screen.getByLabelText('思考过程'), { target: { value: '改写思考' } })
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onReasoningCommit).toHaveBeenCalledWith(
      { mode: 'save', triggerRun: false },
      expect.objectContaining({ text: '改写思考' }),
    )
    unmountR()

    // 2. tool-pair-card
    const toolPairNode = makeChainNode({
      placementId: 'pl-u14-tp',
      nodeId: 'n-u14-tp',
      kind: 'tool-pair',
      title: 'read_file',
      toolMeta: {
        call_u14: {
          contentBlocks: [{ type: 'image', attachment: { id: 'img-tool' } }],
        },
      },
      body: {
        toolPair: {
          call: { callId: 'call_u14', name: 'read_file', arguments: '{"path":"a.ts"}' },
          result: { callId: 'call_u14', name: 'read_file', content: 'ok', estimatedTokens: 4 },
        },
      },
    })
    const onToolCommit = vi.fn()
    const { container: tpContainer } = render(
      <BlockEditor node={toolPairNode} sessionId="sess-u14" onCommit={onToolCommit} onCancel={vi.fn()} t={t} />,
    )

    expect(tpContainer.querySelector('[data-editor-variant="tool-pair-card"]')).not.toBeNull()
    expect(screen.getByText(zh['contextOs.tool.richMediaAttached'])).toBeTruthy()

    // Format valid JSON button pretty-prints arguments
    const formatBtn = screen.getByRole('button', { name: zh['contextOs.tool.formatJson'] })
    fireEvent.click(formatBtn)
    const argsTextarea = screen.getByLabelText('调用参数') as HTMLTextAreaElement
    expect(argsTextarea.value).toBe('{\n  "path": "a.ts"\n}')

    // Wait for available tools and click 参数骨架 button (no bulky description block rendered)
    const skeletonBtn = await screen.findByRole('button', { name: zh['contextOs.tool.argsSkeleton'] })
    expect(tpContainer.querySelector('[data-tool-schema-hint]')).toBeNull()
    expect(screen.queryByText('读取工作区文件')).toBeNull()
    fireEvent.click(skeletonBtn)
    expect(JSON.parse(argsTextarea.value)).toEqual({ path: '' })

    // Expand callId chip to edit callId and verify paired sync on submit
    fireEvent.click(screen.getByRole('button', { name: 'call_u14' }))
    const callIdInput = screen.getByLabelText('callId') as HTMLInputElement
    fireEvent.change(callIdInput, { target: { value: 'call_u14_renamed' } })
    fireEvent.blur(callIdInput)

    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onToolCommit).toHaveBeenCalledWith(
      { mode: 'save', triggerRun: false },
      expect.objectContaining({
        toolPair: expect.objectContaining({
          call: expect.objectContaining({ callId: 'call_u14_renamed', name: 'read_file' }),
          result: expect.objectContaining({ callId: 'call_u14_renamed', name: 'read_file' }),
        }),
      }),
    )
  })

  it('aligns edit action bars by role (user footer-end, assistant footer-start, fragment header-end, and insideGroup)', () => {
    const cases: Array<{ node: ChainNodeView; insideGroup?: boolean; placement: 'header' | 'footer'; align: 'start' | 'end' }> = [
      { node: makeChainNode({ placementId: 'pl-pos-u', nodeId: 'n-pos-u', kind: 'user', body: { text: 'hi' } }), placement: 'footer', align: 'end' },
      { node: makeChainNode({ placementId: 'pl-pos-a', nodeId: 'n-pos-a', kind: 'assistant', body: { text: 'hello' } }), placement: 'footer', align: 'start' },
      { node: makeChainNode({ placementId: 'pl-pos-ctx', nodeId: 'n-pos-ctx', kind: 'context', body: { text: 'ctx' } }), placement: 'header', align: 'end' },
      { node: makeChainNode({ placementId: undefined, nodeId: 'in-user', kind: 'user', body: { text: 'x' } }), insideGroup: true, placement: 'footer', align: 'end' },
      { node: makeChainNode({ placementId: undefined, nodeId: 'in-ctx', kind: 'context', body: { text: 'x' } }), insideGroup: true, placement: 'header', align: 'end' },
    ]
    for (const tc of cases) {
      const { container, unmount } = render(
        <BlockEditor node={tc.node} insideGroup={tc.insideGroup} allowBranchActions={tc.insideGroup} onCommit={vi.fn()} onCancel={vi.fn()} t={t} />,
      )
      const bar = container.querySelector('[data-actions-placement]') as HTMLElement
      expect(bar).not.toBeNull()
      expect(bar.getAttribute('data-actions-placement')).toBe(tc.placement)
      expect(bar.getAttribute('data-actions-align')).toBe(tc.align)
      if (tc.insideGroup) expect(screen.queryByRole('button', { name: '更多' })).toBeNull()
      unmount()
    }
  })

  it('opens the compression summary by slot and only writes generated body and manual edits on group save', async () => {
    const children = ['P', 'S', 'F'].map(slotId => makeChainNode({
      kind: slotId === 'S' ? 'context' : 'user', title: `标题-${slotId}`, nodeId: slotId, slotId,
      placementId: undefined, pinned: slotId === 'P', body: { text: `正文-${slotId}` },
    }))
    const group = makeChainNode({ kind: 'container', nodeId: 'g', placementId: 'p', title: '组标题', children,
      compression: { summarySlotId: 'S', frozenSlotIds: ['F'] } })
    const pending = Promise.withResolvers<Response>()
    const fetchMock = vi.fn().mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(Response.json({ ok: true, state: makeWorkspaceState([group], 2) }))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow([group])
    const open = () => fireEvent.click(screen.getByRole('button', { name: '编辑组' }))
    open()
    fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '取消的草稿' } })
    fireEvent.click(container.querySelector('[data-group-edit-actions] button[title*="取消"]')!)
    expect(fetchMock).not.toHaveBeenCalled()
    open()
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.change(screen.getByDisplayValue('正文-S'), { target: { value: '待改写的草稿' } })
    fireEvent.change(screen.getByLabelText('摘要生成要求'), { target: { value: '保留日期' } })
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(JSON.parse(fetchMock.mock.calls[0]![1].body).editor).toEqual({
      kind: 'compression-summary', fields: { text: '待改写的草稿' }, instruction: '保留日期',
    })
    fireEvent.change(screen.getByDisplayValue('组标题'), { target: { value: '手改组标题' } })
    pending.resolve(Response.json({ text: '生成的正文' }))
    await screen.findByDisplayValue('生成的正文')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body).op).toMatchObject({
      type: 'group.commitDraft', mode: 'save', placementId: 'p', draft: { title: '手改组标题', children: [
        { slotId: 'P', text: '正文-P', pinned: true }, { slotId: 'S', title: '手改组标题', text: '生成的正文' },
      ] },
    })
  })

  it('reads two frozen runs in physical order without enabling edits or changing the workspace', () => {
    const children = ['S','A','B','C','D','E'].map((id) => makeChainNode({
      kind: id === 'S' ? 'context' : 'user', title: id, nodeId: id, slotId: id,
      placementId: undefined, pinned: id === 'C', body: { text: `body-${id}` },
    }))
    const group = makeChainNode({ kind: 'container', nodeId: 'g', placementId: 'p', title: '冻结组', children,
      compression: { summarySlotId: 'S', frozenSlotIds: ['A','B','D','E'] } })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow([group])
    fireEvent.click(screen.getByText('冻结组'))
    const toggles = screen.getAllByRole('button', { name: /2 项已压缩/ })
    expect(toggles).toHaveLength(2)
    const order = () => Array.from(container.querySelectorAll('[data-context-node]'), el => el.getAttribute('data-context-node'))
    expect(order()).toEqual(['g','S','C'])
    fireEvent.click(toggles[1]!)
    expect(order()).toEqual(['g','S','C','D','E'])
    fireEvent.click(toggles[0]!)
    expect(order()).toEqual(['g','S','A','B','C','D','E'])
    expect(container.querySelectorAll('[data-frozen=true]')).toHaveLength(4)
    expect(container.querySelector('[data-frozen=true] [aria-label="编辑"], [data-frozen=true] [data-handle-rail]')).toBeNull()
    fireEvent.click(toggles[0]!)
    expect(order()).toEqual(['g','S','C','D','E'])
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('renders minimalist same-base in-place group edit frame without badges or ↑/↓ buttons, stages child edits in pendingChildPatches, and auto-flushes open child editor on outer commit', async () => {
    const childUser = makeChainNode({
      placementId: undefined,
      nodeId: 'n-u14-g-u1',
      kind: 'user',
      title: '组内原始提问',
      body: { text: '组内原始提问' },
    })
    const childAsst = makeChainNode({
      placementId: undefined,
      nodeId: 'n-u14-g-a1',
      kind: 'assistant',
      title: '组内回答',
      body: { text: '组内原始回答' },
    })
    const topGroup = makeChainNode({
      placementId: 'pl-u14-grp',
      nodeId: 'n-u14-grp',
      kind: 'container',
      title: '研究过程组',
      children: [childUser, childAsst],
    })

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ ok: true, state: makeWorkspaceState([topGroup], 2) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderContextFlow([topGroup])

    // Open in-place group edit via group edit button
    const groupEditBtn = container.querySelector('[data-context-node="n-u14-grp"] button[aria-label="编辑组"]') as HTMLButtonElement
    fireEvent.click(groupEditBtn)

    // Same-base in-place frame: thin outline, top-right header commit actions, zero badges, zero ↑/↓ buttons, real Seam stage preserved
    const frame = container.querySelector('[data-group-edit-frame="true"]') as HTMLElement
    expect(frame).not.toBeNull()
    expect(screen.queryByText('固化组事务编辑')).toBeNull()
    expect(screen.queryByText('#1')).toBeNull()
    expect(screen.queryByText(zh['contextOs.draft.patched'])).toBeNull()
    expect(screen.queryByText(zh['contextOs.draft.modified'])).toBeNull()
    expect(screen.queryByRole('button', { name: '上移' })).toBeNull()
    expect(screen.queryByRole('button', { name: '下移' })).toBeNull()

    const headerActions = frame.querySelector('[data-group-edit-actions="true"]') as HTMLElement
    expect(headerActions).not.toBeNull()
    expect(headerActions.querySelector('[data-actions-placement="header"][data-actions-align="end"]')).not.toBeNull()
    expect(headerActions.textContent).not.toContain('删除')
    expect(headerActions.contains(screen.getByRole('button', { name: '取消' }))).toBe(true)
    expect(headerActions.contains(screen.getByRole('button', { name: '保存' }))).toBe(true)
    expect(headerActions.contains(screen.getByRole('button', { name: '分支' }))).toBe(true)
    expect(frame.querySelector('[data-scope-stage="container:pl-u14-grp:"]')).not.toBeNull()

    // Rename group inline (no "已修改" badge)
    fireEvent.change(screen.getByLabelText('固化组标题'), { target: { value: '精修过程组' } })
    expect(screen.queryByText(zh['contextOs.draft.modified'])).toBeNull()

    // Edit second child inside group edit -> clicking Save stages into pendingChildPatches (0 HTTP, closes child editor)
    const secondChildBlock = frame.querySelector('[data-context-node="n-u14-g-a1"]') as HTMLElement
    fireEvent.click(secondChildBlock.querySelector('button[aria-label="编辑"]') as HTMLButtonElement)
    expect(screen.queryByRole('button', { name: '更多' })).toBeNull()
    const asstTextarea = screen.getByLabelText('助手消息内容') as HTMLTextAreaElement
    fireEvent.change(asstTextarea, { target: { value: '暂存后的新回答' } })
    const asstEditor = asstTextarea.closest('[data-editor-variant="assistant-inline"]') as HTMLElement
    expect(asstEditor.querySelector('[data-actions-placement="footer"][data-actions-align="start"]')).not.toBeNull()
    fireEvent.click(asstEditor.querySelector('button[title*="写回外层组草稿"]') as HTMLButtonElement)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByText('暂存后的新回答')).toBeTruthy()
    expect(screen.queryByText(zh['contextOs.draft.patched'])).toBeNull()

    // Edit first user child, leave its editor OPEN without clicking Save, and click outer header "分支" directly
    const firstChildBlock = frame.querySelector('[data-context-node="n-u14-g-u1"]') as HTMLElement
    fireEvent.click(firstChildBlock.querySelector('button[aria-label="编辑"]') as HTMLButtonElement)
    expect(screen.queryByRole('button', { name: '更多' })).toBeNull()
    const userTextarea = screen.getByLabelText('用户消息内容') as HTMLTextAreaElement
    fireEvent.change(userTextarea, { target: { value: '未点完成直接提交的新提问' } })

    // Click outer top-right "分支" while child editor is still open -> auto-flushes child edits and branches cleanly!
    fireEvent.click(headerActions.querySelector('button[title*="新分支"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    const reqBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
    expect(reqBody.expectedRevision).toBe(1)
    expect(reqBody.op).toMatchObject({
      type: 'group.commitDraft',
      placementId: 'pl-u14-grp',
      mode: 'branch',
      draft: {
        kind: 'container',
        title: '精修过程组',
        children: [
          expect.objectContaining({
            nodeId: 'n-u14-g-u1',
            kind: 'user',
            title: '未点完成直接提交的新提问',
            text: '未点完成直接提交的新提问',
          }),
          expect.objectContaining({
            nodeId: 'n-u14-g-a1',
            kind: 'assistant',
            title: '组内回答',
            text: '暂存后的新回答',
          }),
        ],
      },
    })
  })

  it('previews root compression around a pin without changing the branch or saving on cancel', async () => {
    const chain = [0, 1, 2].map(i => makeChainNode({ kind: 'note', title: `原文${i}`, nodeId: `n-src-${i}`,
      placementId: `p-src-${i}`, pinned: i === 1 }))
    const fetchMock = vi.fn(async (url: string) => Response.json(url.includes('compress-preview') ? {
      revision: 1, frozenCount: 2, retainedCount: 1, frozenIndices: [0, 2], warnings: [],
      branchImpact: { kind: 'middle', affectedBranchCount: 1 },
    } : {}))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow(chain, vi.fn(), { revision: 1 })
    const seam = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]')!
    await revealSeamControls(seam)
    fireEvent.click(seam.querySelector('[data-seam-slot="below"]')!)
    fireEvent.click(container.querySelector('[data-temp-selection-rail] button')!)
    fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
    const sourceSummaryToggle = await screen.findByRole('button', { name: /3 项原消息（1 项已钉住保留 · 2 项待压缩）/ })
    expect(screen.queryByRole('button', { name: /已钉住保留$/ })).toBeNull()
    expect(container.querySelector('[data-compression-preview] [data-context-node="n-src-0"]')).toBeNull()
    expect(container.querySelector('[data-compression-preview] [data-context-node="n-src-1"]')).toBeNull()
    expect(container.querySelector('[data-compression-preview] [data-context-node="n-src-2"]')).toBeNull()
    // Expanding the single summary toggle reveals pinned items directly and collapses frozen runs on demand
    fireEvent.click(sourceSummaryToggle)
    expect(screen.queryByRole('button', { name: /已钉住保留$/ })).toBeNull()
    expect(container.querySelector('[data-compression-preview] [data-context-node="n-src-1"]')).not.toBeNull()
    const toggles = screen.getAllByRole('button', { name: /1 项待压缩/ })
    expect(toggles).toHaveLength(2)
    expect(screen.queryByRole('button', { name: '强制压缩' })).toBeNull()
    expect(screen.getByRole('button', { name: '分支后压缩' })).toBeTruthy()
    fireEvent.click(toggles[1]!)
    expect(container.querySelector('[data-context-node="n-src-0"]')).toBeNull()
    expect(container.querySelector('[data-context-node="n-src-2"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    expect(container.querySelector('[data-context-node="n-src-0"]')).not.toBeNull()
    expect(fetchMock.mock.calls.some(([url]) => url.includes('context-os.op'))).toBe(false)
  })

  it('renders non-editing compression summary without context-injection shell and avoids retained-run fragment buttons in group edit', () => {
    const normalContext = makeChainNode({
      placementId: 'pl-normal-ctx',
      nodeId: 'n-normal-ctx',
      kind: 'context',
      title: '普通注入',
      body: { text: '普通注入正文' },
    })
    const children = ['P1', 'F1', 'P2', 'S', 'F2'].map(slotId => makeChainNode({
      kind: slotId === 'S' ? 'context' : 'user',
      title: `标题-${slotId}`,
      nodeId: slotId,
      slotId,
      placementId: undefined,
      pinned: slotId === 'P1' || slotId === 'P2',
      body: { text: `正文-${slotId}` },
    }))
    const group = makeChainNode({
      kind: 'container',
      nodeId: 'g-summary-view',
      placementId: 'pl-summary-view',
      title: '压缩组视图',
      children,
      compression: { summarySlotId: 'S', frozenSlotIds: ['F1', 'F2'] },
    })
    const { container } = renderContextFlow([normalContext, group])

    // Normal context block still uses host context slot
    expect(container.querySelector('[data-context-node="n-normal-ctx"] [data-testid="slot-context"]')).not.toBeNull()
    expect(container.querySelector('[data-context-node="n-normal-ctx"] [data-summary-view="embedded"]')).toBeNull()

    // Expand compressed group in non-editing mode: summary uses dedicated embedded view (no context shell), retains actions
    fireEvent.click(screen.getByText('压缩组视图'))
    const summaryBlock = container.querySelector('[data-context-node="S"]') as HTMLElement
    expect(summaryBlock).not.toBeNull()
    expect(summaryBlock.querySelector('[data-summary-view="embedded"]')).not.toBeNull()
    expect(summaryBlock.querySelector('[data-testid="slot-context"]')).toBeNull()
    expect(summaryBlock.textContent).toContain('正文-S')
    expect(summaryBlock.querySelector('button[aria-label="编辑摘要"]')).not.toBeNull()
    expect(summaryBlock.querySelector('button[aria-label="复制片段"]')).not.toBeNull()
    expect(summaryBlock.querySelector('button[aria-label="删除"]')).not.toBeNull()

    // Enter group edit mode: pinned members render directly without interleaved "已钉住保留" fragment toggles
    fireEvent.click(container.querySelector('[data-context-node="g-summary-view"] button[aria-label="编辑组"]') as HTMLButtonElement)
    expect(container.querySelector('[data-editor-variant="summary-embedded"]')).not.toBeNull()
    expect(screen.queryByRole('button', { name: /已钉住保留/ })).toBeNull()
    expect(container.querySelector('[data-context-node="P1"]')).not.toBeNull()
    expect(container.querySelector('[data-context-node="P2"]')).not.toBeNull()
    expect(screen.getAllByRole('button', { name: /1 项已压缩/ })).toHaveLength(2)
  })

  it('keeps the start block top-level fork row outside DraftGroup during compression preview', async () => {
    const prev = makeChainNode({ kind: 'user', title: '前文', nodeId: 'n-prev', placementId: 'p-prev', body: { text: '前文' } })
    const startNode = makeChainNode({
      kind: 'note',
      title: '分叉起点',
      nodeId: 'n-fork-start',
      placementId: 'p-fork-start',
      body: { text: '分支 A 起点' },
      siblings: {
        parentId: 'p-prev',
        activeIndex: 0,
        total: 2,
        items: [
          { id: 'p-fork-start', nodeId: 'n-fork-start', title: '分支 A', tipPlacementId: 'p-fork-end' },
          { id: 'p-fork-b', nodeId: 'n-fork-b', title: '分支 B', tipPlacementId: 'p-fork-b' },
        ],
      },
    })
    const endNode = makeChainNode({ kind: 'note', title: '后续', nodeId: 'n-fork-end', placementId: 'p-fork-end', body: { text: '分支 A 后续' } })
    const fetchMock = vi.fn(async (url: string) => Response.json(url.includes('compress-preview') ? {
      revision: 1, frozenCount: 2, retainedCount: 0, frozenIndices: [0, 1], warnings: [],
      branchImpact: { kind: 'none', affectedBranchCount: 1 },
    } : {}))
    vi.stubGlobal('fetch', fetchMock)

    const { container } = renderContextFlow([prev, startNode, endNode], vi.fn(), { revision: 1 })
    const seam1 = container.querySelector('[data-seam-scope="root"][data-seam-index="1"]')!
    await revealSeamControls(seam1)
    fireEvent.click(seam1.querySelector('[data-seam-slot="below"]')!)
    fireEvent.click(container.querySelector('[data-temp-selection-rail] button')!)
    fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))

    await screen.findByRole('button', { name: /2 项原消息（全部待压缩）/ })
    const previewEl = container.querySelector('[data-compression-preview="true"]') as HTMLElement
    const forkRow = container.querySelector('[data-fork-placement-id="p-prev"]') as HTMLElement
    expect(previewEl).not.toBeNull()
    expect(forkRow).not.toBeNull()
    // Fork row must stay visible outside DraftGroup and precede it in DOM order
    expect(previewEl.contains(forkRow)).toBe(false)
    expect(Boolean(forkRow.compareDocumentPosition(previewEl) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(true)
  })

  it('auto-dismisses compression preview cleanly on branch or session switch without clobbering scrollTop, while keeping stale notice on same-branch revision bump and restoring scrollTop on manual cancel', async () => {
    const branchA = [
      makeChainNode({ kind: 'note', title: 'A0', nodeId: 'n-a0', placementId: 'p-a0', body: { text: 'A0' } }),
      makeChainNode({ kind: 'note', title: 'A1', nodeId: 'n-a1', placementId: 'p-a1', body: { text: 'A1' } }),
    ]
    const branchB = [
      makeChainNode({ kind: 'note', title: 'B0', nodeId: 'n-b0', placementId: 'p-b0', body: { text: 'B0' } }),
    ]
    let abortedCount = 0
    const pendingGenerate = Promise.withResolvers<Response>()
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('compress-preview')) {
        return Response.json({
          revision: 1, frozenCount: 2, retainedCount: 0, frozenIndices: [0, 1], warnings: [],
          branchImpact: { kind: 'none', affectedBranchCount: 1 },
        })
      }
      if (String(url).includes('summarize-model')) {
        return Response.json({ provider: 'p', model: 'm' })
      }
      if (String(url).includes('summarize')) {
        init?.signal?.addEventListener('abort', () => { abortedCount += 1 })
        return pendingGenerate.promise
      }
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const rafQueue: FrameRequestCallback[] = []
    const origRaf = window.requestAnimationFrame
    window.requestAnimationFrame = (cb: FrameRequestCallback) => {
      rafQueue.push(cb)
      return rafQueue.length
    }
    const flushRaf = () => {
      while (rafQueue.length > 0) rafQueue.shift()!(0)
    }

    try {
      const scroller = document.createElement('div')
      scroller.setAttribute('data-conversation-scroll', 'true')
      scroller.scrollTop = 320
      document.body.appendChild(scroller)

      const onSetState = vi.fn()
      const rendered = render(
        buildContextFlowElement(branchA, onSetState, { revision: 1, sessionId: 'sess-1' }),
        { container: scroller },
      )
      const openRootPreview = async () => {
        const seam = rendered.container.querySelector('[data-seam-scope="root"][data-seam-index="0"]')!
        await revealSeamControls(seam)
        fireEvent.click(seam.querySelector('[data-seam-slot="below"]')!)
        fireEvent.click(rendered.container.querySelector('[data-temp-selection-rail] button')!)
        fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
        await screen.findByRole('button', { name: /2 项原消息（全部待压缩）/ })
      }

      // 1. Open preview, edit draft, start generation, then bump revision on SAME branch -> stays open with stale notice
      await openRootPreview()
      fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '保留中的草稿' } })
      rendered.rerender(buildContextFlowElement(branchA, onSetState, { revision: 2, sessionId: 'sess-1' }))
      expect(screen.getByRole('region', { name: '上下文压缩内联编辑器' })).toBeTruthy()
      expect(screen.getByText(/上下文已变化，草稿已保留/)).toBeTruthy()
      expect((screen.getByLabelText('摘要正文') as HTMLTextAreaElement).value).toBe('保留中的草稿')

      // 2. Manual cancel restores saved scrollTop (320)
      scroller.scrollTop = 120
      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      flushRaf()
      expect(screen.queryByRole('region', { name: '上下文压缩内联编辑器' })).toBeNull()
      expect(scroller.scrollTop).toBe(320)

      // 3. Re-open preview on rev 2, start in-flight summarize stream, then switch BRANCH (activeCursorKey changes)
      fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
        if (String(url).includes('compress-preview')) {
          return Response.json({
            revision: 2, frozenCount: 2, retainedCount: 0, frozenIndices: [0, 1], warnings: [],
            branchImpact: { kind: 'none', affectedBranchCount: 1 },
          })
        }
        if (String(url).includes('summarize-model')) {
          return Response.json({ provider: 'p', model: 'm' })
        }
        if (String(url).includes('summarize')) {
          init?.signal?.addEventListener('abort', () => { abortedCount += 1 })
          return pendingGenerate.promise
        }
        return Response.json({})
      })
      scroller.scrollTop = 320
      await openRootPreview()
      fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
      // Switch branch & set new branch scrollTop = 40
      scroller.scrollTop = 40
      rendered.rerender(buildContextFlowElement(branchB, onSetState, { revision: 3, sessionId: 'sess-1' }))
      flushRaf()
      expect(screen.queryByRole('region', { name: '上下文压缩内联编辑器' })).toBeNull()
      expect(abortedCount).toBeGreaterThanOrEqual(1)
      expect(scroller.scrollTop).toBe(40)
      // New branch is immediately editable (not locked)
      expect(rendered.container.querySelector('[data-context-node="n-b0"] button[aria-label="编辑"]')).not.toBeNull()

      // 4. Re-open preview on branchB, then switch SESSION -> cleanly dismisses without touching scrollTop
      fetchMock.mockImplementation(async (url: string) => Response.json(url.includes('compress-preview') ? {
        revision: 3, frozenCount: 1, retainedCount: 0, frozenIndices: [0], warnings: [],
        branchImpact: { kind: 'none', affectedBranchCount: 1 },
      } : {}))
      scroller.scrollTop = 260
      const seamB = rendered.container.querySelector('[data-seam-scope="root"][data-seam-index="0"]')!
      await revealSeamControls(seamB)
      fireEvent.click(seamB.querySelector('[data-seam-slot="below"]')!)
      fireEvent.click(rendered.container.querySelector('[data-temp-selection-rail] button')!)
      fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
      await screen.findByRole('button', { name: /1 项原消息（全部待压缩）/ })
      scroller.scrollTop = 15
      rendered.rerender(buildContextFlowElement(branchB, onSetState, { revision: 3, sessionId: 'sess-2' }))
      flushRaf()
      expect(screen.queryByRole('region', { name: '上下文压缩内联编辑器' })).toBeNull()
      expect(scroller.scrollTop).toBe(15)
      expect(rendered.container.querySelector('[data-context-node="n-b0"] button[aria-label="编辑"]')).not.toBeNull()

      rendered.unmount()
      scroller.remove()
    } finally {
      window.requestAnimationFrame = origRaf
    }
  })

  it('accepts real drag-in, drag-out, pin, seam multi-select, and summarize while group edit frame is open, tracking latest revision and preserving uncommitted title + pendingChildPatches', async () => {
    const outsideNote = makeChainNode({
      placementId: 'pl-outside',
      nodeId: 'n-outside',
      kind: 'note',
      title: '外部条目',
      body: { text: 'from outside' },
    })
    const itemA = makeChainNode({ placementId: undefined, nodeId: 'n-live-a', slotId: 'slot-a', kind: 'note', title: '条目A', body: { text: 'A' } })
    const itemB = makeChainNode({ placementId: undefined, nodeId: 'n-live-b', kind: 'note', title: '条目B', body: { text: 'B' } })
    const topGroup = makeChainNode({
      placementId: 'pl-live-grp',
      nodeId: 'n-live-grp',
      kind: 'container',
      title: '开放编辑组',
      children: [itemA, itemB],
    })

    let currentRev = 1
    let currentChain: ChainNodeView[] = [outsideNote, topGroup]

    const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
      if (String(_url).includes('summarize-model')) return Promise.resolve(Response.json({}))
      if (String(_url).includes('compress-preview')) return Promise.resolve(Response.json({
        revision: currentRev, frozenCount: 1, retainedCount: 1, frozenIndices: [0], warnings: [], branchImpact: { kind: 'none' },
      }))
      const body = JSON.parse(String(init?.body ?? '{}'))
      const op = body.op as Record<string, unknown>
      currentRev += 1

      if (op?.type === 'placement.move') {
        const src = op.source as Record<string, unknown>
        const tgt = op.target as Record<string, unknown>
        if (src.kind === 'placement' && src.placementId === 'pl-outside' && tgt.kind === 'groupSeam') {
          // Drag outsideNote into group at index 0
          const movedIn: ChainNodeView = { ...outsideNote, placementId: undefined }
          currentChain = [
            { ...topGroup, children: [movedIn, ...(currentChain[1]!.children ?? [])] },
          ]
        } else if (src.kind === 'groupChild' && src.nodeId === 'n-live-b' && tgt.kind === 'topSeam') {
          // Drag itemB out of group to top-level
          const grp = currentChain[0]!
          const remaining = (grp.children ?? []).filter((c) => c.nodeId !== 'n-live-b')
          currentChain = [
            { ...grp, children: remaining },
            { ...itemB, placementId: 'pl-moved-out' },
          ]
        }
      } else if (op?.type === 'node.setPinned') {
        const targetId = String(op.nodeId)
        const pinned = Boolean(op.pinned)
        currentChain = currentChain.map((n) =>
          n.kind === 'container'
            ? { ...n, children: (n.children ?? []).map((c) => (c.nodeId === targetId ? { ...c, pinned } : c)) }
            : n.nodeId === targetId
              ? { ...n, pinned }
              : n,
        )
      } else if (op?.type === 'group.commitDraft') {
        // Final commit accepted
      }

      return Promise.resolve(
        new Response(
          JSON.stringify({ ok: true, state: makeWorkspaceState(currentChain, currentRev) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    let harnessRerender!: (el: ReactElement) => void
    const onSetState = vi.fn((nextState: WorkspaceViewState) => {
      harnessRerender(buildContextFlowElement(nextState.chain, onSetState, { revision: nextState.revision }))
    })
    const rendered = renderContextFlow(currentChain, onSetState, { revision: currentRev })
    harnessRerender = rendered.rerender
    const { container } = rendered

    // Enter group edit, change title, and stage a child edit for itemA
    fireEvent.click(container.querySelector('[data-context-node="n-live-grp"] button[aria-label="编辑组"]') as HTMLButtonElement)
    fireEvent.change(screen.getByLabelText('固化组标题'), { target: { value: '实时协同组' } })

    const itemABlock = container.querySelector('[data-context-node="n-live-a"]') as HTMLElement
    fireEvent.click(itemABlock.querySelector('button[aria-label="编辑"]') as HTMLButtonElement)
    fireEvent.change(screen.getByDisplayValue('A'), { target: { value: 'A-已暂存精修' } })
    fireEvent.click(itemABlock.querySelector('button[title*="写回外层组草稿"]') as HTMLButtonElement)
    expect(fetchMock).not.toHaveBeenCalled()

    // 1. Drag outside block INTO the open group edit frame -> real placement.move, rev 1 -> 2
    const outsideDraggable = container.querySelector('[data-context-node="n-outside"] [draggable="true"]') as HTMLElement
    fireEvent.dragStart(outsideDraggable, { dataTransfer: { effectAllowed: '', setData: vi.fn() } })
    const inGroupSeam0 = container.querySelector('[data-seam-scope="container:pl-live-grp:"][data-seam-index="0"]') as HTMLElement
    fireEvent.drop(inGroupSeam0, { dataTransfer: { dropEffect: '' } })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1)
    })
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body)).op).toMatchObject({
      type: 'placement.move',
      source: { kind: 'placement', placementId: 'pl-outside' },
      target: { kind: 'groupSeam', ownerPlacementId: 'pl-live-grp', targetIndex: 0 },
    })
    // Frame stays open, tracks rev 2, shows newly dragged-in item, AND preserves title + pendingChildPatches for itemA!
    expect(container.querySelector('[data-group-edit-frame="true"]')).not.toBeNull()
    expect((screen.getByLabelText('固化组标题') as HTMLInputElement).value).toBe('实时协同组')
    expect(container.querySelector('[data-group-edit-frame="true"] [data-context-node="n-outside"]')).not.toBeNull()
    expect(screen.getByText('A-已暂存精修')).toBeTruthy()

    // 2. Drag itemB OUT of the open group edit frame to top-level trailing seam -> real placement.move, rev 2 -> 3
    const itemBDraggable = container.querySelector('[data-context-node="n-live-b"] [draggable="true"]') as HTMLElement
    fireEvent.dragStart(itemBDraggable, { dataTransfer: { effectAllowed: '', setData: vi.fn() } })
    const topTrailingSeam = container.querySelector('[data-seam-scope="root"][data-seam-index="1"]') as HTMLElement
    fireEvent.drop(topTrailingSeam, { dataTransfer: { dropEffect: '' } })

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2)
    })
    expect(JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)).op).toMatchObject({
      type: 'placement.move',
      source: { kind: 'groupChild', ownerPlacementId: 'pl-live-grp', nodeId: 'n-live-b' },
      target: { kind: 'topSeam' },
    })
    expect(container.querySelector('[data-group-edit-frame="true"]')).not.toBeNull()

    // 3. Pin itemA via its real handle menu while group edit stays open -> real node.setPinned, rev 3 -> 4
    const itemAHandle = container.querySelector('[data-context-node="n-live-a"] [aria-label*="上下文把手"]') as HTMLButtonElement
    fireEvent.focus(itemAHandle)
    fireEvent.click(screen.getByRole('button', { name: /钉住/ }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(3)
    })
    expect(JSON.parse(String((fetchMock.mock.calls[2] as [string, RequestInit])[1].body)).op).toMatchObject({
      type: 'node.setPinned',
      nodeId: 'n-live-a',
      pinned: true,
    })
    expect(container.querySelector('[data-group-edit-frame="true"]')).not.toBeNull()

    // Compression is now available only from a selection. Keep the outer draft mounted.
    const seam = container.querySelector('[data-seam-scope="container:pl-live-grp:"][data-seam-index="0"]')!
    await revealSeamControls(seam)
    fireEvent.click(seam.querySelector('[data-seam-slot="below"]')!)
    fireEvent.click(container.querySelector('[data-temp-selection-rail] button')!)
    fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
    const editor = screen.getByRole('region', { name: '上下文压缩内联编辑器' })
    const sourceSummary = await screen.findByRole('button', { name: /2 项原消息（1 项已钉住保留 · 1 项待压缩）/ })
    expect(editor.closest('[data-context-node="n-live-grp"]')).not.toBeNull()
    expect(container.querySelector('[data-context-node="n-outside"]')).toBeNull()
    expect(container.querySelector('[data-context-node="n-live-a"]')).toBeNull()
    fireEvent.change(editor.querySelector('textarea')!, { target: { value: '预览草稿' } })
    fireEvent.click(sourceSummary)
    expect(container.querySelector('[data-context-node="n-outside"]')).toBeNull()
    expect(container.querySelector('[data-context-node="n-live-a"]')).not.toBeNull()
    const toggle = screen.getByRole('button', { name: /^1 项待压缩$/ })
    fireEvent.click(toggle)
    expect(container.querySelector('[data-context-node="n-outside"]')).not.toBeNull()
    expect(editor.querySelector('textarea')!.value).toBe('预览草稿')
    fireEvent.click(Array.from(editor.querySelectorAll('button')).find(b => b.textContent === '取消')!)
    expect(screen.queryByRole('region', { name: '上下文压缩内联编辑器' })).toBeNull()
    // 5. Commit outer group via top-right Save -> sends group.commitDraft with latest expectedRevision=4 and latest tree + title + pendingChildPatches
    const headerActions = container.querySelector('[data-group-edit-actions="true"]') as HTMLElement
    fireEvent.click(headerActions.querySelector('button[title*="原地保存"]') as HTMLButtonElement)

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(6)
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('context-os.op'))).toHaveLength(4)
    })
    const preview = fetchMock.mock.calls.find(([url]) => String(url).includes('compress-preview'))!
    expect(JSON.parse(String(preview[1]?.body))).toMatchObject({ expectedRevision: 4, ownerPlacementId: 'pl-live-grp', containerPath: [], childSteps: [{ index: 0, expectedNodeId: 'n-outside' }, { index: 1, expectedNodeId: 'n-live-a' }] })
    expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('summarize-model'))).toHaveLength(1)
    const finalBody = JSON.parse(String((fetchMock.mock.calls[5] as [string, RequestInit])[1].body))
    expect(finalBody.expectedRevision).toBe(4)
    expect(finalBody.op).toMatchObject({
      type: 'group.commitDraft',
      placementId: 'pl-live-grp',
      mode: 'save',
      draft: {
        kind: 'container',
        title: '实时协同组',
        children: [
          expect.objectContaining({ nodeId: 'n-outside', title: '外部条目' }),
          expect.objectContaining({ nodeId: 'n-live-a', text: 'A-已暂存精修', pinned: true }),
        ],
      },
    })
  })
})
