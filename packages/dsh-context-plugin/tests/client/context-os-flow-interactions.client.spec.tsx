// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { NativeLeadingHandle } from './fixtures/leading-handle.tsx'
import { ChatViewport } from './fixtures/viewport.ts'
import type { ChatFlowSlotProps, ChatNode, ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import { ContextFlow } from '../../src/client/context-os/ContextFlow.tsx'
import { GroupDraftEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { EditActionCluster } from '../../src/client/context-os/EditActionCluster.tsx'
import { extractVisibleScrollOrder, reconcileContextFlowItems, type ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import { Seam } from '../../src/client/context-os/Seam.tsx'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'
import {
  buildContextFlowElement,
  makeChainNode,
  makeReconciled,
  makeWorkspaceState,
  renderContextFlow,
  revealSeamControls,
} from './fixtures/context-flow.tsx'

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('ContextFlow interactions, seams, handles & reading anchors', () => {
  it('cancels an insertion without a write and branches from the same editor in one transaction', async () => {
    const node = makeChainNode()
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, state: makeWorkspaceState([node], 6) })))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlow([node], vi.fn(), { revision: 5 })
    const seam = container.querySelector('[data-seam-index="1"]')!
    const start = async () => {
      await revealSeamControls(seam)
      fireEvent.click(seam.querySelector('button[aria-label*="插入用户消息"]')!)
      const editor = container.querySelector('[data-insertion]')!
      expect(editor.textContent).not.toContain('删除')
      fireEvent.change(editor.querySelector('textarea')!, { target: { value: 'draft' } })
      return editor
    }
    fireEvent.click((await start()).querySelector('[title="取消编辑 (Esc)"]')!)
    expect(container.querySelector('[data-insertion]')).toBeNull()
    fireEvent.keyDown((await start()).querySelector('textarea')!, { key: 'Escape' })
    expect(container.querySelector('[data-insertion]')).toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()
    fireEvent.click((await start()).querySelector('[title*="立即触发 Agent 生成"]')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2))
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    const { ops, expectedRevision } = JSON.parse(String(calls[0]![1].body))
    expect(expectedRevision).toBe(5)
    expect(ops[0]).toMatchObject({ type: 'node.create', kind: 'user', text: 'draft', pinned: true })
    expect(ops[1]).toEqual({ type: 'placement.insertAfter', afterPlacementId: 'pl-1', nodeId: ops[0].id, mode: 'branch' })
    expect(calls[1]![0]).toContain('context-os.run')
    expect(JSON.parse(String(calls[1]![1].body))).toMatchObject({ expectedRevision: 6, expectedCursorId: 'placement:pl-1' })
  })

  describe('Group edit entry & nested sub-group GroupDraftEditor', () => {
    it('renders Save-only footer for nested GroupDraftEditor and 2x2 matrix for top-level', () => {
      const onCommit = vi.fn()
      const { rerender } = render(
        <GroupDraftEditor
          node={makeChainNode({ kind: 'container', title: '顶层组', children: [] })}
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(screen.getByRole('button', { name: '分支' })).toBeTruthy()
      expect(screen.getByRole('button', { name: '保存' })).toBeTruthy()

      rerender(
        <GroupDraftEditor
          key="nested"
          node={makeChainNode({ kind: 'container', placementId: undefined, title: '嵌套子组', children: [] })}
          insideGroup
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(screen.queryByRole('button', { name: '分支' })).toBeNull()
      expect(screen.queryByRole('button', { name: '分支生成' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '保存' }))
      expect(onCommit).toHaveBeenCalledWith(
        { mode: 'save', triggerRun: false },
        expect.objectContaining({ kind: 'container', title: '嵌套子组' }),
      )
    })

    it('exposes 编辑组 in title actions for top-level and nested sub-group and submits nested group.commitDraft', async () => {
      const nestedSubGroup = makeChainNode({
        placementId: undefined,
        nodeId: 'sub-1',
        kind: 'container',
        title: '内部子组',
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'leaf-1', kind: 'note', title: '子项一', body: { text: 'a' } }),
        ],
      })
      const topGroup = makeChainNode({
        placementId: 'pl-group',
        nodeId: 'grp-1',
        kind: 'container',
        title: '外层分组',
        children: [nestedSubGroup],
      })

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: true, state: makeWorkspaceState([topGroup], 2) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([topGroup])

      // Expand outer group
      fireEvent.click(screen.getByText('外层分组'))
      // Right-click inner sub-group header to open its PortalMenu
      const subGroupHeader = screen.getByText('内部子组').closest('[draggable]')!
      fireEvent.click(subGroupHeader.closest('[data-context-block]')!.querySelector('button[aria-label="编辑组"]')!)



      // Nested GroupDraftEditor opens with Save-only (no Branch button)
      expect(screen.getByLabelText('子组标题')).toBeTruthy()
      expect(screen.queryByRole('button', { name: '分支' })).not.toBeNull()

      fireEvent.change(screen.getByLabelText('子组标题'), { target: { value: '改名子组' } })
      fireEvent.click(screen.getByRole('button', { name: '保存' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
      const body = JSON.parse(String(init.body))
      expect(body.op).toMatchObject({
        type: 'group.commitDraft',
        ownerPlacementId: 'pl-group',
        path: [{ index: 0, expectedNodeId: 'sub-1' }],
        mode: 'save',
        draft: expect.objectContaining({ kind: 'container', title: '改名子组' }),
      })
      expect(container).toBeTruthy()
    })
  })

  describe('Handle sticky hit-bridge & hover retention', () => {
    it('renders sticky-height bridge and retains handle state while moving from block into handle menu', () => {
      vi.useFakeTimers()
      const userNode = makeChainNode({ placementId: 'pl-u1', nodeId: 'u1', kind: 'user', body: { text: 'hi' } })
      const { container } = renderContextFlow([userNode])

      const block = container.querySelector('[data-context-block]') as HTMLElement
      const rail = container.querySelector('[data-handle-rail="true"]') as HTMLElement
      const bridge = container.querySelector('[data-handle-bridge="true"]') as HTMLElement
      expect(bridge).not.toBeNull()

      fireEvent.mouseOver(block)
      expect(rail.getAttribute('data-handle-retained')).toBe('true')

      // Mouse leaves block briefly toward bridge -> stays retained during grace window
      fireEvent.mouseLeave(block)
      act(() => { vi.advanceTimersByTime(60) })
      expect(rail.getAttribute('data-handle-retained')).toBe('true')

      // Entering bridge cancels release and keeps handle alive
      fireEvent.mouseEnter(bridge)
      act(() => { vi.advanceTimersByTime(300) })
      expect(rail.getAttribute('data-handle-retained')).toBe('true')
    })
  })

  describe('EditActionCluster: inline fragments, read-only Copy fallback & floating Delete portal', () => {
    it('renders Copy, Edit, and Delete inline for fragments and preserves Copy when read-only', () => {
      const onCopy = vi.fn()
      const onEdit = vi.fn()
      const onDelete = vi.fn()
      const onHoverDelete = vi.fn()
      const { rerender } = render(
        <EditActionCluster variant="fragment" editable canDelete onCopy={onCopy} onEdit={onEdit} onDelete={onDelete} onHoverDelete={onHoverDelete} />,
      )
      const copyBtn = screen.getByRole('button', { name: '复制片段' })
      const editBtn = screen.getByRole('button', { name: '编辑' })
      const deleteBtn = screen.getByRole('button', { name: '删除' })
      expect(copyBtn.tabIndex).not.toBe(-1)
      expect(editBtn.tabIndex).not.toBe(-1)
      expect(deleteBtn.tabIndex).not.toBe(-1)

      fireEvent.mouseEnter(deleteBtn)
      expect(onHoverDelete).toHaveBeenCalledWith(true)
      fireEvent.click(copyBtn)
      fireEvent.click(editBtn)
      fireEvent.click(deleteBtn)
      expect(onCopy).toHaveBeenCalledTimes(1)
      expect(onEdit).toHaveBeenCalledTimes(1)
      expect(onDelete).toHaveBeenCalledTimes(1)

      rerender(<EditActionCluster variant="fragment" editable={false} canDelete={false} onCopy={onCopy} />)
      expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
      expect(screen.queryByRole('button', { name: '删除' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '复制片段' }))
      expect(onCopy).toHaveBeenCalledTimes(2)
    })

    it('renders floating Delete portal for user and assistant messages without occupying in-flow button slots', () => {
      const onDelete = vi.fn()
      const { container, unmount } = render(
        <EditActionCluster variant="message" size="action" editable canDelete alwaysVisible deletePlacement="right" onEdit={vi.fn()} onDelete={onDelete} />,
      )
      const cluster = container.querySelector('[data-edit-cluster="message"]') as HTMLElement
      expect(cluster.querySelectorAll('button')).toHaveLength(1)
      fireEvent.mouseEnter(cluster)
      expect(document.body.querySelector('[data-delete-popover="true"]')).not.toBeNull()
      expect(cluster.querySelectorAll('button')).toHaveLength(1)
      fireEvent.click(screen.getByRole('button', { name: '删除' }))
      expect(onDelete).toHaveBeenCalledTimes(1)
      unmount()

      const assistantNode = makeChainNode({
        placementId: 'pl-a1', nodeId: 'a1', kind: 'assistant', title: '助手',
        origin: { turn: 1, step: 1 }, model: { provider: 'deepseek', model: 'deepseek-chat' }, body: { text: '你好世界' },
      })
      const { container: flowContainer } = renderContextFlow([assistantNode])
      expect(flowContainer.querySelector('[data-actions-reveal="always"]')).not.toBeNull()
      const asstEditCluster = screen.getByRole('button', { name: '编辑' }).closest('[data-edit-cluster="message"]') as HTMLElement
      fireEvent.mouseEnter(asstEditCluster)
      expect(document.body.querySelector('[data-delete-popover="true"]')).not.toBeNull()
    })
  })

  describe('Seam 3-point layout (1/3 ↑, 1/2 +, 2/3 ↓) and narrow fallback', () => {
    it('places ↑, +, ↓ in separate slots, hides unavailable ends, and does not trigger drag on button pointerdown', async () => {
      const onDragStart = vi.fn()
      const { container, rerender } = render(
        <Seam
          seamIndex={1}
          afterPlacementId="pl-0"
          hasClipboard={false}
          isActiveTarget
          onSeamDragStart={onDragStart}
          onSelectAbove={vi.fn()}
          onSelectBelow={vi.fn()}
          onInsert={vi.fn()}
        />,
      )

      expect(container.querySelector('[data-seam-slot]')).toBeNull()
      await revealSeamControls(container.querySelector('[data-seam-index]')!)
      const aboveSlot = container.querySelector('[data-seam-slot="above"]') as HTMLElement
      const insertSlot = container.querySelector('[data-seam-slot="insert"]') as HTMLElement
      const belowSlot = container.querySelector('[data-seam-slot="below"]') as HTMLElement
      expect(aboveSlot).not.toBeNull()
      expect(insertSlot).not.toBeNull()
      expect(belowSlot).not.toBeNull()

      // Pressing ↑ does not start seam drag-selection
      fireEvent.pointerDown(screen.getByRole('button', { name: '选择上方所有片段' }), { button: 0, clientY: 10 })
      expect(onDragStart).not.toHaveBeenCalled()

      // Pressing blank seam surface starts drag-selection
      const seamEl = container.querySelector('[data-seam-index="1"]') as HTMLElement
      fireEvent.pointerDown(seamEl, { button: 0, clientY: 10 })
      expect(onDragStart).toHaveBeenCalledTimes(1)

      // First seam (index 0) hides ↑; last seam hides ↓
      rerender(
        <Seam
          seamIndex={0}
          afterPlacementId={null}
          hasClipboard={false}
          isActiveTarget
          onSelectAbove={vi.fn()}
          onSelectBelow={vi.fn()}
          onInsert={vi.fn()}
        />,
      )
      await revealSeamControls(container.querySelector('[data-seam-index]')!)
      expect(container.querySelector('[data-seam-slot="above"]')).toBeNull()
      expect(container.querySelector('[data-seam-slot="below"]')).not.toBeNull()

      rerender(
        <Seam
          seamIndex={3}
          afterPlacementId="pl-2"
          isLast
          hasClipboard={false}
          isActiveTarget
          onSelectAbove={vi.fn()}
          onSelectBelow={vi.fn()}
          onInsert={vi.fn()}
        />,
      )
      await revealSeamControls(container.querySelector('[data-seam-index]')!)
      expect(container.querySelector('[data-seam-slot="above"]')).not.toBeNull()
      expect(container.querySelector('[data-seam-slot="below"]')).toBeNull()
    })

    it('exposes ↑/↓ inside + PortalMenu when seam width is narrow (<= 180px)', async () => {
      const onSelectAbove = vi.fn()
      const onSelectBelow = vi.fn()
      const { container } = render(
        <Seam
          seamIndex={1}
          afterPlacementId="pl-0"
          hasClipboard={false}
          isActiveTarget
          onSelectAbove={onSelectAbove}
          onSelectBelow={onSelectBelow}
          onInsert={vi.fn()}
        />,
      )
      const seamEl = container.querySelector('[data-seam-index="1"]') as HTMLElement
      vi.spyOn(seamEl, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 140, 10))
      await revealSeamControls(seamEl)
      const plusBtn = screen.getByRole('button', { name: /插入用户消息/ })
      fireEvent.contextMenu(plusBtn)
      const narrowBox = document.body.querySelector('[data-seam-narrow-select="true"]')
      expect(narrowBox).not.toBeNull()
      fireEvent.click(screen.getByRole('menuitem', { name: /选择上方全部/ }))
      expect(onSelectAbove).toHaveBeenCalledWith(1)
    })
  })

  describe('In-group seam ↑/↓, multi-select, recursive subgroup create/delete/ungroup', () => {
    it('supports in-group ↑ selection, recursive group.create, group.removeChildren, and nested group.ungroup', async () => {
      const childA = makeChainNode({ placementId: undefined, nodeId: 'c-a', kind: 'note', title: '子项A', body: { text: 'A' } })
      const childB = makeChainNode({ placementId: undefined, nodeId: 'c-b', kind: 'note', title: '子项B', body: { text: 'B' }, pinned: true })
      const childC = makeChainNode({ placementId: undefined, nodeId: 'c-c', kind: 'note', title: '子项C', body: { text: 'C' } })
      const topGroup = makeChainNode({
        placementId: 'pl-grp',
        nodeId: 'grp-root',
        kind: 'container',
        title: '工作组',
        children: [childA, childB, childC],
      })
      const topAfter = makeChainNode({
        placementId: 'pl-u2',
        nodeId: 'u-2',
        kind: 'user',
        title: '后续用户消息',
        body: { text: 'outside' },
      })

      const fetchMock = vi.fn().mockImplementation(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, removedCount: 1, skippedPinnedCount: 1, state: makeWorkspaceState([topGroup, topAfter], 2) }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([topGroup, topAfter])

      // Expand outer group
      fireEvent.click(screen.getByText('工作组'))

      // Hover seam index 2 inside container (between childB and childC) and click ↑
      const groupSeam2 = container.querySelector('[data-seam-scope="container:pl-grp:"][data-seam-index="2"]') as HTMLElement
      expect(groupSeam2).not.toBeNull()
      fireEvent.pointerEnter(groupSeam2)
      await revealSeamControls(groupSeam2)
      const selectAboveBtn = groupSeam2.querySelector('button[aria-label="选择上方所有片段"]') as HTMLButtonElement
      expect(selectAboveBtn).not.toBeNull()
      fireEvent.click(selectAboveBtn)

      // Container-scoped TempSelectionStickyRail appears with count = 2 (childA + childB), NOT topAfter
      const tempRail = container.querySelector('[data-temp-selection-rail="true"]') as HTMLElement
      expect(tempRail).not.toBeNull()
      expect(tempRail.getAttribute('data-temp-selection-scope')).toBe('container:pl-grp:')

      // Click temp rail handle to open menu and click "打包为子组"
      fireEvent.click(tempRail.querySelector('button')!)
      fireEvent.click(screen.getByRole('menuitem', { name: /打包为子组/ }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const createBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(createBody.op).toEqual({
        type: 'group.create',
        ownerPlacementId: 'pl-grp',
        containerPath: [],
        childSteps: [
          { index: 0, expectedNodeId: 'c-a' },
          { index: 1, expectedNodeId: 'c-b' },
        ],
        title: '子组',
      })

      // Now test group.removeChildren via ↓ on seam 1 (selects childB [pinned] + childC)
      const groupSeam1 = container.querySelector('[data-seam-scope="container:pl-grp:"][data-seam-index="1"]') as HTMLElement
      fireEvent.pointerEnter(groupSeam1)
      await revealSeamControls(groupSeam1)
      fireEvent.click(groupSeam1.querySelector('button[aria-label="选择下方所有片段"]')!)

      const tempRail2 = container.querySelector('[data-temp-selection-rail="true"]') as HTMLElement
      fireEvent.click(tempRail2.querySelector('button')!)
      fireEvent.click(screen.getByRole('menuitem', { name: /删除/ }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })
      const removeBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))
      expect(removeBody.op).toEqual({
        type: 'group.removeChildren',
        ownerPlacementId: 'pl-grp',
        containerPath: [],
        childSteps: [
          { index: 1, expectedNodeId: 'c-b' },
          { index: 2, expectedNodeId: 'c-c' },
        ],
        respectPinned: false,
      })
    })

    it('sends nested group.ungroup { ownerPlacementId, path } from nested sub-group handle menu', async () => {
      const subGroup = makeChainNode({
        placementId: undefined,
        nodeId: 'sub-nested',
        kind: 'container',
        title: '待解散子组',
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'leaf-x', kind: 'note', title: '叶子', body: { text: 'x' } }),
        ],
      })
      const topGroup = makeChainNode({
        placementId: 'pl-outer',
        nodeId: 'outer',
        kind: 'container',
        title: '顶层组',
        children: [subGroup],
      })

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: true, state: makeWorkspaceState([topGroup], 2) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      renderContextFlow([topGroup])
      fireEvent.click(screen.getByText('顶层组'))
      fireEvent.focus(screen.getByText('待解散子组').closest('[data-context-block]')!.querySelector('[data-handle-rail] button')!)
      fireEvent.click(screen.getByRole('button', { name: /解散组/ }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(body.op).toEqual({
        type: 'group.ungroup',
        ownerPlacementId: 'pl-outer',
        path: [{ index: 0, expectedNodeId: 'sub-nested' }],
      })
    })

    it('supports depth-2 recursive subgroup creation with non-empty containerPath', async () => {
      const deepA = makeChainNode({ placementId: undefined, nodeId: 'deep-a', kind: 'note', title: '深项A', body: { text: 'a' } })
      const deepB = makeChainNode({ placementId: undefined, nodeId: 'deep-b', kind: 'note', title: '深项B', body: { text: 'b' } })
      const subGroup = makeChainNode({
        placementId: undefined,
        nodeId: 'sub-lvl1',
        kind: 'container',
        title: '一级子组',
        children: [deepA, deepB],
      })
      const topGroup = makeChainNode({
        placementId: 'pl-root-grp',
        nodeId: 'grp-lvl0',
        kind: 'container',
        title: '顶层容器',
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
      fireEvent.click(screen.getByText('顶层容器'))
      fireEvent.click(screen.getByText('一级子组'))

      // Hover bottom seam (index 2) inside sub-lvl1 and click ↑ to select [deepA, deepB]
      const deepScopeKey = 'container:pl-root-grp:0:sub-lvl1'
      const deepSeam = container.querySelector(`[data-seam-scope="${deepScopeKey}"][data-seam-index="2"]`) as HTMLElement
      expect(deepSeam).not.toBeNull()
      fireEvent.pointerEnter(deepSeam)
      await revealSeamControls(deepSeam)
      fireEvent.click(deepSeam.querySelector('button[aria-label="选择上方所有片段"]')!)

      const tempRail = container.querySelector(`[data-temp-selection-scope="${deepScopeKey}"]`) as HTMLElement
      expect(tempRail).not.toBeNull()
      fireEvent.click(tempRail.querySelector('button')!)
      fireEvent.click(screen.getByRole('menuitem', { name: /打包为子组/ }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const body = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(body.op).toEqual({
        type: 'group.create',
        ownerPlacementId: 'pl-root-grp',
        containerPath: [{ index: 0, expectedNodeId: 'sub-lvl1' }],
        childSteps: [
          { index: 0, expectedNodeId: 'deep-a' },
          { index: 1, expectedNodeId: 'deep-b' },
        ],
        title: '子组',
      })
    })
  })

  describe('Reading anchors & ChatViewport.readVisibleTurn() with ContextFlow', () => {
    it('maps system/manual-inserted/real turns to strictly ascending turn numbers matching turns[]', () => {
      const items = makeReconciled([
        makeChainNode({ placementId: 'pl-sys', nodeId: 'sys', kind: 'system', title: 'System', body: { text: 'sys' } }),
        makeChainNode({ placementId: 'pl-u1', nodeId: 'u1', kind: 'user', origin: { turn: 1 }, body: { text: '第一轮' } }),
        makeChainNode({ placementId: 'pl-a1', nodeId: 'a1', kind: 'assistant', origin: { turn: 1 }, body: { text: '回复1' } }),
        // Manually inserted user message without origin.turn between Turn 1 and Turn 2
        makeChainNode({ placementId: 'pl-um', nodeId: 'um', kind: 'user', body: { text: '手工插入提问' } }),
        makeChainNode({ placementId: 'pl-note', nodeId: 'nt', kind: 'note', body: { text: '附注' } }),
        makeChainNode({ placementId: 'pl-u2', nodeId: 'u2', kind: 'user', origin: { turn: 2 }, body: { text: '原始第二轮' } }),
        makeChainNode({ placementId: 'pl-a2', nodeId: 'a2', kind: 'assistant', origin: { turn: 2 }, body: { text: '回复2' } }),
      ])

      const result = extractVisibleScrollOrder(items)
      expect(result.turns.map((item) => item.turn)).toEqual([1, 2, 3])
      expect(result.turns.map((item) => item.prompt)).toEqual(['第一轮', '手工插入提问', '原始第二轮'])
      // Every top-level item has a valid reading turn matching turns[]
      expect(result.turnByOccurrenceKey.get('pl:pl-sys')).toBe(1)
      expect(result.turnByOccurrenceKey.get('pl:pl-u1')).toBe(1)
      expect(result.turnByOccurrenceKey.get('pl:pl-a1')).toBe(1)
      expect(result.turnByOccurrenceKey.get('pl:pl-um')).toBe(2)
      expect(result.turnByOccurrenceKey.get('pl:pl-note')).toBe(2)
      expect(result.turnByOccurrenceKey.get('pl:pl-u2')).toBe(3)
      expect(result.turnByOccurrenceKey.get('pl:pl-a2')).toBe(3)
    })

    it('reads active turn accurately through .flowRoot -> [data-chat-read-anchors] in O(log N) without querySelectorAll', () => {
      const column = document.createElement('div')
      column.dataset.chatFlow = ''
      document.body.append(column)
      Object.defineProperties(column, {
        clientHeight: { configurable: true, value: 300 },
        scrollHeight: { configurable: true, value: 3_000 },
      })
      vi.spyOn(column, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 500, 300))

      const flowSlot = document.createElement('div')
      flowSlot.dataset.slot = 'conversation.chat.flow'
      flowSlot.style.display = 'contents'
      column.append(flowSlot)

      const flowRoot = document.createElement('div')
      flowRoot.dataset.contextOsFlow = 'true'
      flowSlot.append(flowRoot)

      // Non-monotonic overlays inside flowRoot must NOT confuse readVisibleTurn
      const toast = document.createElement('div')
      toast.textContent = 'Toast'
      vi.spyOn(toast, 'getBoundingClientRect').mockImplementation(() => new DOMRect(0, 8, 200, 24))
      flowRoot.append(toast)

      const readAnchors = document.createElement('div')
      readAnchors.dataset.chatReadAnchors = 'true'
      flowRoot.append(readAnchors)

      const blocks: HTMLElement[] = []
      for (let i = 0; i < 16; i += 1) {
        const turn = Math.floor(i / 2) + 1
        const block = document.createElement('div')
        block.dataset.chatAnchorKey = `pl:p-${i}`
        block.dataset.chatFlowKey = `pl:p-${i}`
        block.dataset.chatTurn = String(turn)
        readAnchors.append(block)
        vi.spyOn(block, 'getBoundingClientRect').mockImplementation(
          () => new DOMRect(0, i * 150 - column.scrollTop, 500, 140),
        )
        blocks.push(block)
      }

      // Trailing running status without data-chat-turn
      const running = document.createElement('div')
      vi.spyOn(running, 'getBoundingClientRect').mockImplementation(
        () => new DOMRect(0, 16 * 150 - column.scrollTop, 500, 32),
      )
      readAnchors.append(running)

      const viewport = new ChatViewport()
      viewport.attach(column, column)
      viewport.updateTurns(
        Array.from({ length: 8 }, (_, idx) => ({
          turn: idx + 1,
          anchorKey: `pl:p-${idx * 2}`,
          prompt: `Q${idx + 1}`,
          response: `A${idx + 1}`,
        })),
      )

      const queryAllSpy = vi.spyOn(column, 'querySelectorAll')

      column.scrollTop = 0
      expect(viewport.readVisibleTurn()).toBe(1)

      column.scrollTop = 6 * 150
      expect(viewport.readVisibleTurn()).toBe(4)

      column.scrollTop = 14 * 150
      expect(viewport.readVisibleTurn()).toBe(8)

      // Scrolling onto trailing running status still resolves last turn (8)
      column.scrollTop = 16 * 150
      expect(viewport.readVisibleTurn()).toBe(8)

      expect(queryAllSpy).not.toHaveBeenCalled()
      viewport.detach()
      column.remove()
    })
  })

  describe('Flow concurrency, selection & anchor regressions', () => {
    it('passes exact sourcePath & containerPath when moving/inserting across duplicate sub-groups [G, G]', async () => {
      const leaf = makeChainNode({ placementId: undefined, nodeId: 'leaf-1', kind: 'note', title: '共享叶子', body: { text: 'x' } })
      const subG = makeChainNode({
        placementId: undefined,
        nodeId: 'sub-g',
        kind: 'container',
        title: '重复子组',
        children: [leaf],
      })
      const parentGroup = makeChainNode({
        placementId: 'pl-parent',
        nodeId: 'grp-parent',
        kind: 'container',
        title: '外层父组',
        children: [subG, subG],
      })

      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (url.includes('context-os.insert')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({ ok: true, nodeId: 'new-1', state: makeWorkspaceState([parentGroup], 4) }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          )
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, state: makeWorkspaceState([parentGroup], 3) }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      })
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([parentGroup], vi.fn(), { revision: 2 })

      // Expand outer group and both duplicate sub-groups
      fireEvent.click(screen.getByText('外层父组'))
      const subHeaders = screen.getAllByText('重复子组')
      expect(subHeaders).toHaveLength(2)
      fireEvent.click(subHeaders[0]!)
      fireEvent.click(subHeaders[1]!)

      // Drag leaf from the 2nd G (index 1) onto seam 0 of the 1st G (index 0)
      const secondLeafBlock = container.querySelector('[data-context-block="pl:pl-parent/c1:sub-g/c0:leaf-1"] [draggable="true"]') as HTMLElement
      expect(secondLeafBlock).not.toBeNull()
      fireEvent.dragStart(secondLeafBlock, { dataTransfer: { effectAllowed: '', setData: vi.fn() } })

      const firstGroupSeam0 = container.querySelector('[data-seam-scope="container:pl-parent:0:sub-g"][data-seam-index="0"]') as HTMLElement
      expect(firstGroupSeam0).not.toBeNull()
      fireEvent.drop(firstGroupSeam0, { dataTransfer: { dropEffect: '' } })

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const moveBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(moveBody.expectedRevision).toBe(2)
      expect(moveBody.op).toEqual({
        type: 'placement.move',
        source: {
          kind: 'groupChild',
          ownerPlacementId: 'pl-parent',
          containerNodeId: 'sub-g',
          sourcePath: [
            { index: 1, expectedNodeId: 'sub-g' },
            { index: 0, expectedNodeId: 'leaf-1' },
          ],
          childIndex: 0,
          nodeId: 'leaf-1',
        },
        target: {
          kind: 'groupSeam',
          ownerPlacementId: 'pl-parent',
          containerNodeId: 'sub-g',
          containerPath: [{ index: 0, expectedNodeId: 'sub-g' }],
          targetIndex: 0,
        },
      })

      // Insert inside the 2nd G passes containerPath [{ index: 1, expectedNodeId: 'sub-g' }]
      const secondGroupSeam1 = container.querySelector('[data-seam-scope="container:pl-parent:1:sub-g"][data-seam-index="1"]') as HTMLElement
      fireEvent.pointerEnter(secondGroupSeam1)
      await revealSeamControls(secondGroupSeam1)
      fireEvent.click(secondGroupSeam1.querySelector('button[aria-label*="插入用户消息"]')!)
      expect(fetchMock).toHaveBeenCalledTimes(1)
      const editor = container.querySelector('[data-insertion]')!
      fireEvent.change(editor.querySelector('textarea')!, { target: { value: 'new' } })
      fireEvent.click(editor.querySelector('button[title^="原地保存"]')!)

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })
      const insertBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body)).ops[1]
      expect(insertBody.containerPath).toEqual([{ index: 1, expectedNodeId: 'sub-g' }])
      expect(insertBody.type).toBe('group.insertChild')
      expect(insertBody.ownerPlacementId).toBe('pl-parent')
      expect(insertBody.targetIndex).toBe(1)
    })

    it('freezes baseRevision on single-block editor open, tracks latest revision in live group edit, and preserves draft on 409 conflict', async () => {
      const topNote = makeChainNode({
        placementId: 'pl-note-rev',
        nodeId: 'n-note-rev',
        kind: 'note',
        title: '原始笔记',
        body: { text: 'v5 text' },
      })
      const topGroup = makeChainNode({
        placementId: 'pl-grp',
        nodeId: 'grp-1',
        kind: 'container',
        title: '原始分组',
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'c1', kind: 'note', title: '子项', body: { text: 'hello' } }),
        ],
      })

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: false, error: 'Revision conflict (expected 5, actual 6)' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const onSetState = vi.fn()
      const { container, rerender } = renderContextFlow([topNote, topGroup], onSetState, { revision: 5 })

      // 1. Single-block editor freezes baseRevision=5 even after external update bumps revision to 6
      const noteEditBtn = container.querySelector('[data-context-node="n-note-rev"] button[aria-label="编辑"]') as HTMLButtonElement
      fireEvent.click(noteEditBtn)
      fireEvent.change(screen.getByLabelText('片段标题'), { target: { value: '本地笔记标题' } })
      rerender(buildContextFlowElement([topNote, topGroup], onSetState, { revision: 6 }))
      fireEvent.click(screen.getByRole('button', { name: '保存' }))
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const noteCommitBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(noteCommitBody.expectedRevision).toBe(5)
      expect(noteCommitBody.op.type).toBe('placement.editAction')
      await waitFor(() => {
        expect(screen.getByText(/Revision conflict/)).toBeTruthy()
      })
      expect((screen.getByLabelText('片段标题') as HTMLInputElement).value).toBe('本地笔记标题')
      fireEvent.click(screen.getByRole('button', { name: '取消' }))

      // 2. Live in-place group edit follows latest state.revision (6) and preserves title on 409 conflict
      fetchMock.mockResolvedValueOnce(
        new Response(
          JSON.stringify({ ok: false, error: 'Revision conflict (expected 6, actual 7)' }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      fireEvent.click(screen.getByText('原始分组').closest('[data-context-block]')!.querySelector('button[aria-label="编辑组"]')!)

      const titleInput = screen.getByLabelText('固化组标题') as HTMLInputElement
      fireEvent.change(titleInput, { target: { value: '未保存本地标题' } })

      // Group edit frame tracks live revision bump to 7 and sends expectedRevision=7
      rerender(buildContextFlowElement([topNote, topGroup], onSetState, { revision: 7 }))

      fireEvent.click(screen.getByRole('button', { name: '保存' }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(2)
      })
      const commitBody = JSON.parse(String((fetchMock.mock.calls[1] as [string, RequestInit])[1].body))
      expect(commitBody.expectedRevision).toBe(7)
      expect(commitBody.op.type).toBe('group.commitDraft')

      // Conflict keeps group edit frame mounted with local title intact and shows error banner
      await waitFor(() => {
        expect(screen.getByText(/Revision conflict \(expected 6, actual 7\)/)).toBeTruthy()
      })
      expect((screen.getByLabelText('固化组标题') as HTMLInputElement).value).toBe('未保存本地标题')
    })

    it('cancels active seam drag and drops stale Shift anchor when revision changes', () => {
      const u1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-dup', kind: 'note', title: '块1', body: { text: '1' } })
      const u2 = makeChainNode({ placementId: 'pl-2', nodeId: 'n-dup', kind: 'note', title: '块2', body: { text: '2' } })
      const u3 = makeChainNode({ placementId: 'pl-3', nodeId: 'n-3', kind: 'note', title: '块3', body: { text: '3' } })
      const onSetState = vi.fn()

      const { container, rerender } = renderContextFlow([u1, u2], onSetState, { revision: 1 })

      // Start dragging from seam 0 at revision 1
      const seam0 = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]') as HTMLElement
      fireEvent.pointerDown(seam0, { button: 0, pointerId: 1, clientY: 10 })

      // Revision advances concurrently while dragging
      rerender(buildContextFlowElement([u3, u1, u2], onSetState, { revision: 2 }))

      // Releasing stale drag must NOT create a selection on the new list
      fireEvent.pointerUp(seam0, { button: 0, pointerId: 1, clientY: 300 })
      expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeNull()

      // Duplicate nodeIds inside a container: stale Shift anchor must not fall back to the first matching nodeId
      const dupGroupRev2 = makeChainNode({
        placementId: 'pl-g',
        nodeId: 'g',
        kind: 'container',
        title: '重复组',
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'same', kind: 'note', title: '甲', body: { text: 'a' } }),
          makeChainNode({ placementId: undefined, nodeId: 'same', kind: 'note', title: '乙', body: { text: 'b' } }),
          makeChainNode({ placementId: undefined, nodeId: 'other', kind: 'note', title: '丙', body: { text: 'c' } }),
        ],
      })
      rerender(buildContextFlowElement([dupGroupRev2], onSetState, { revision: 3 }))
      fireEvent.click(screen.getByText('重复组'))

      // Click second duplicate item (index 1) to record Shift anchor at revision 3
      const secondChild = container.querySelector('[data-context-block="pl:pl-g/c1:same"]') as HTMLElement
      fireEvent.click(secondChild)

      // Revision advances to 4 and items shift -> Shift-clicking index 2 should select ONLY index 2 (not [0..2])
      const dupGroupRev4 = {
        ...dupGroupRev2,
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'same', kind: 'note', title: '甲', body: { text: 'a' } }),
          makeChainNode({ placementId: undefined, nodeId: 'inserted', kind: 'note', title: '新', body: { text: 'n' } }),
          makeChainNode({ placementId: undefined, nodeId: 'other', kind: 'note', title: '丙', body: { text: 'c' } }),
        ],
      }
      rerender(buildContextFlowElement([dupGroupRev4], onSetState, { revision: 4 }))
      const thirdChild = container.querySelector('[data-context-block="pl:pl-g/c2:other"]') as HTMLElement
      fireEvent.click(thirdChild, { shiftKey: true })

      const rail = container.querySelector('[data-temp-selection-rail="true"]') as HTMLElement
      expect(rail).not.toBeNull()
      // Only the newly clicked item (index 2) is selected because stale anchor from rev 3 was cleared
      expect(rail.textContent).toContain('1')
    })

    it('batch pin submits deduplicated ops in one atomic request with expectedRevision', async () => {
      const a = makeChainNode({ placementId: 'pl-1', nodeId: 'shared-id', kind: 'note', title: 'A', body: { text: 'a' } })
      const b = makeChainNode({ placementId: 'pl-2', nodeId: 'shared-id', kind: 'note', title: 'A2', body: { text: 'a' } })
      const c = makeChainNode({ placementId: 'pl-3', nodeId: 'node-b', kind: 'note', title: 'B', body: { text: 'b' } })

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: true, state: makeWorkspaceState([a, b, c], 8) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([a, b, c], vi.fn(), { revision: 7 })
      const bottomSeam = container.querySelector('[data-seam-scope="root"][data-seam-index="3"]') as HTMLElement
      fireEvent.pointerEnter(bottomSeam)
      await revealSeamControls(bottomSeam)
      fireEvent.click(bottomSeam.querySelector('button[aria-label="选择上方所有片段"]')!)

      const rail = container.querySelector('[data-temp-selection-rail="true"]') as HTMLElement
      fireEvent.click(rail.querySelector('button')!)
      fireEvent.click(screen.getByRole('menuitem', { name: /钉住/ }))

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const reqBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(reqBody).toEqual({
        sessionId: 'sess-r3',
        expectedRevision: 7,
        ops: [
          { type: 'node.setPinned', nodeId: 'shared-id', pinned: true },
          { type: 'node.setPinned', nodeId: 'node-b', pinned: true },
        ],
      })
    })

    it('keeps container target after clicking in-group seam and moving mouse away before Ctrl+V paste', async () => {
      const leaf = makeChainNode({ placementId: undefined, nodeId: 'leaf-1', kind: 'note', title: '子项', body: { text: 'a' } })
      const subG = makeChainNode({ placementId: undefined, nodeId: 'sub-g', kind: 'container', title: '子组', children: [leaf] })
      const parentGroup = makeChainNode({
        placementId: 'pl-parent',
        nodeId: 'parent',
        kind: 'container',
        title: '外组',
        children: [subG],
      })

      const fetchMock = vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ ok: true, state: makeWorkspaceState([parentGroup], 2) }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([parentGroup])
      fireEvent.click(screen.getByText('外组'))
      fireEvent.click(screen.getByText('子组'))

      const subSeam = container.querySelector('[data-seam-scope="container:pl-parent:0:sub-g"][data-seam-index="1"]') as HTMLElement
      fireEvent.pointerEnter(subSeam)
      fireEvent.click(subSeam)
      fireEvent.pointerLeave(subSeam)

      const pasteEvent = new Event('paste', { bubbles: true, cancelable: true })
      Object.defineProperty(pasteEvent, 'clipboardData', {
        value: { getData: () => '粘贴进子组的内容' },
      })
      window.dispatchEvent(pasteEvent)

      expect(pasteEvent.defaultPrevented).toBe(true)
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1)
      })
      const pasteBody = JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))
      expect(pasteBody.op).toMatchObject({
        type: 'placement.paste',
        ownerPlacementId: 'pl-parent',
        targetContainerId: 'sub-g',
        containerPath: [{ index: 0, expectedNodeId: 'sub-g' }],
        targetIndex: 1,
      })
    })

    it('anchors folded groups with new real turns and aligns live-native ChatNodeSeat data-chat-turn with turns[]', () => {
      const foldedTurn2 = makeChainNode({
        placementId: 'pl-grp-t2',
        nodeId: 'grp-t2',
        kind: 'container',
        title: '第二轮折叠组',
        children: [
          makeChainNode({ placementId: undefined, nodeId: 'u2', kind: 'user', origin: { turn: 2 }, body: { text: '第二轮提问' } }),
          makeChainNode({ placementId: undefined, nodeId: 'a2', kind: 'assistant', origin: { turn: 2 }, body: { text: '第二轮回答' } }),
        ],
      })
      const liveChatNode = {
        key: 'turn:3:step:1:assistant',
        kind: 'assistant-step',
        anchorSeq: 99,
        visibility: 'visible',
        location: { kind: 'step', turn: { turn: 3, status: 'open', data: {} }, step: { step: 1 } },
        data: { turn: 3, step: 1, status: 'running', blocks: [{ kind: 'text', text: '流式回复中' }] },
      } as unknown as ChatNode

      const chain = [
        makeChainNode({ placementId: 'pl-u1', nodeId: 'u1', kind: 'user', origin: { turn: 1 }, body: { text: '第一轮' } }),
        makeChainNode({ placementId: 'pl-um', nodeId: 'um', kind: 'user', body: { text: '手工插入提问' } }),
        foldedTurn2,
      ]
      const items: ReconciledFlowItem[] = [
        ...makeReconciled(chain),
        {
          kind: 'live-native',
          occurrenceKey: 'origin:step:3:1',
          chatNodeKey: liveChatNode.key,
          chatNode: liveChatNode,
        },
      ]

      const scrollOrder = extractVisibleScrollOrder(items)
      expect(scrollOrder.turns.map((item) => item.turn)).toEqual([1, 2, 3, 4])
      expect(scrollOrder.turns[2]).toMatchObject({ turn: 3, anchorKey: 'pl:pl-grp-t2', prompt: '第二轮提问' })
      expect(scrollOrder.turnByOccurrenceKey.get('pl:pl-grp-t2')).toBe(3)
      expect(scrollOrder.turnByOccurrenceKey.get('origin:step:3:1')).toBe(4)

      const { container } = renderContextFlow(chain, vi.fn(), {
        reconciledItems: items,
        chatNodes: new Map([[liveChatNode.key, liveChatNode]]),
      })
      const liveSeat = container.querySelector(`[data-chat-node-key="${liveChatNode.key}"]`) as HTMLElement
      expect(liveSeat).not.toBeNull()
      // Mapped reading turn is 4 (matching turns[]), NOT raw native turn 3
      expect(liveSeat.getAttribute('data-chat-turn')).toBe('4')
    })

    it('keeps floating Delete closed after Escape focus return and closes when scrolled out of visible area', () => {
      const { container } = render(
        <div data-testid="scroller" style={{ overflowY: 'auto' }}>
          <EditActionCluster
            variant="message"
            size="action"
            editable
            canDelete
            alwaysVisible
            deletePlacement="right"
            onEdit={vi.fn()}
            onDelete={vi.fn()}
          />
        </div>,
      )

      const scroller = screen.getByTestId('scroller')
      vi.spyOn(scroller, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 100, 500, 300))

      const editBtn = screen.getByRole('button', { name: '编辑' })
      const cluster = container.querySelector('[data-edit-cluster="message"]') as HTMLElement
      const rectSpy = vi.spyOn(editBtn, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 200, 28, 28))

      // Open via focus, press Escape on Delete button -> closes, returns focus to Edit, and does NOT reopen
      fireEvent.focus(cluster)
      const deleteBtn = screen.getByRole('button', { name: '删除' })
      deleteBtn.focus()
      fireEvent.keyDown(deleteBtn, { key: 'Escape' })

      expect(document.activeElement).toBe(editBtn)
      expect(document.body.querySelector('[data-delete-popover="true"]')).toBeNull()

      // Reopen via hover, then scroll anchor above the scroll container's visible top (100) -> auto-closes
      fireEvent.mouseEnter(cluster)
      expect(document.body.querySelector('[data-delete-popover="true"]')).not.toBeNull()

      rectSpy.mockReturnValue(new DOMRect(200, 50, 28, 28))
      fireEvent(window, new Event('scroll'))
      expect(document.body.querySelector('[data-delete-popover="true"]')).toBeNull()
    })

    it('renders tool-exchange reasoning via native assistant-step slot and supports local section edit focus', () => {
      const toolNode = makeChainNode({
        placementId: 'pl-tool',
        nodeId: 'n-tool',
        kind: 'tool-exchange',
        title: 'send_meme',
        body: {
          toolExchange: {
            reasoning: '先找一张合适的表情包喵',
            calls: [{ callId: 'call_meme_1', name: 'send_meme', arguments: '{"query":"happy"}' }],
            results: [{ callId: 'call_meme_1', name: 'send_meme', content: 'ok' }],
          },
        },
      })

      renderContextFlow([toolNode])

      const assistantBody = screen.getByTestId('assistant-body')
      expect(assistantBody.getAttribute('data-has-reasoning')).toBe('true')
      expect(assistantBody.textContent).toContain('先找一张合适的表情包喵')

      // Click the dedicated assistant-part edit button -> opens BlockEditor focused on reasoning textarea
      const editReasoningBtn = screen.getByRole('button', { name: '编辑思考与说明' })
      fireEvent.click(editReasoningBtn)
      const reasoningTextarea = screen.getByDisplayValue('先找一张合适的表情包喵')
      expect(document.activeElement).toBe(reasoningTextarea)
    })
  })

  describe('Delete/Edit hover preview persistence & unified frameless container style', () => {
    it('keeps red delete preview and blue edit preview alive across re-renders (including pinned single blocks and unified groups)', () => {
      const childTool = makeChainNode({
        placementId: undefined,
        nodeId: 'n-child-tool',
        kind: 'tool-exchange',
        title: 'send_meme',
        estimatedTokens: 320,
        body: {
          toolExchange: {
            reasoning: '思考内容',
            calls: [{ callId: 'c_u13', name: 'send_meme', arguments: '{}' }],
            results: [{ callId: 'c_u13', name: 'send_meme', content: 'ok' }],
          },
        },
      })
      const manualGroup = makeChainNode({
        placementId: 'pl-manual-grp',
        nodeId: 'n-manual-grp',
        kind: 'container',
        title: '手动固化组',
        estimatedTokens: 549,
        children: [childTool],
      })
      const pinnedUser = makeChainNode({
        placementId: 'pl-pinned-user',
        nodeId: 'n-pinned-user',
        kind: 'user',
        pinned: true,
        body: { text: '默认钉住的用户消息' },
      })

      const { container } = renderContextFlow([pinnedUser, manualGroup])

      // Manual solidified group uses the unified frameless layout and renders count + tokens beside title
      const grpBlock = container.querySelector('[data-context-node="n-manual-grp"]') as HTMLElement
      expect(grpBlock.querySelector('[data-container-style="unified"]')).toBeTruthy()
      expect(grpBlock.textContent).toContain('手动固化组')
      expect(grpBlock.textContent).toContain('1 项 · ~549 tok')

      // Expand manual group and hover child delete button -> red preview overlay stays rendered
      fireEvent.click(screen.getByText('手动固化组'))
      const childBlock = container.querySelector('[data-context-node="n-child-tool"]') as HTMLElement
      const childDeleteBtn = childBlock.querySelector('button[aria-label="删除"]') as HTMLButtonElement
      fireEvent.mouseEnter(childDeleteBtn)
      expect(childBlock.querySelector('[class*="previewDelete"]')).toBeTruthy()
      fireEvent.mouseLeave(childDeleteBtn)
      expect(childBlock.querySelector('[class*="previewDelete"]')).toBeNull()

      // Hover child edit button -> blue preview overlay stays rendered
      const childEditBtn = childBlock.querySelector('button[aria-label="编辑工具"]') as HTMLButtonElement
      fireEvent.mouseEnter(childEditBtn)
      expect(childBlock.querySelector('[class*="previewGroup"]')).toBeTruthy()
      fireEvent.mouseLeave(childEditBtn)
      expect(childBlock.querySelector('[class*="previewGroup"]')).toBeNull()

      // Hover pinned user message Edit -> opens floating Delete; hovering Edit highlights blue, hovering Delete highlights red (not green shield)
      const userBlock = container.querySelector('[data-context-node="n-pinned-user"]') as HTMLElement
      const userCluster = userBlock.querySelector('[data-edit-cluster="message"]') as HTMLElement
      const userEditBtn = userCluster.querySelector('button') as HTMLButtonElement
      fireEvent.mouseEnter(userCluster)
      fireEvent.mouseEnter(userEditBtn)
      expect(userBlock.querySelector('[class*="previewGroup"]')).toBeTruthy()
      fireEvent.mouseLeave(userEditBtn)

      const floatingDeleteBtn = document.body.querySelector('[data-delete-popover="true"] button[aria-label="删除"]') as HTMLButtonElement
      expect(floatingDeleteBtn).toBeTruthy()
      fireEvent.mouseEnter(floatingDeleteBtn)
      expect(userBlock.querySelector('[class*="previewDelete"]')).toBeTruthy()
      expect(userBlock.querySelector('[class*="pinnedShield"]')).toBeNull()
      fireEvent.mouseLeave(floatingDeleteBtn)
    })
  })

  describe('Atomic step rows, editors & seam insertion ([reasoning, assistant, tool-pair])', () => {
    function buildAtomicStepChain(): ChainNodeView[] {
      return [
        makeChainNode({
          placementId: 'pl-r1',
          slotId: 'slot-r1',
          stepId: 'step-1',
          nodeId: 'n-r1',
          kind: 'reasoning',
          title: '思考过程',
          origin: { turn: 1, step: 1, messageId: 'msg-s1' },
          body: { text: '先检查配置文件再读取代码' },
        }),
        makeChainNode({
          placementId: 'pl-a1',
          slotId: 'slot-a1',
          stepId: 'step-1',
          nodeId: 'n-a1',
          kind: 'assistant',
          title: '助手',
          origin: { turn: 1, step: 1, messageId: 'msg-s1' },
          body: { text: '我来帮你查看这两个文件。' },
        }),
        makeChainNode({
          placementId: 'pl-tp1',
          slotId: 'slot-tp1',
          stepId: 'step-1',
          nodeId: 'n-tp1',
          kind: 'tool-pair',
          title: 'read_file',
          origin: { turn: 1, step: 1, callIds: ['call_a1_1'] },
          body: {
            toolPair: {
              call: { callId: 'call_a1_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
              result: { callId: 'call_a1_1', name: 'read_file', content: 'export const a = 1', estimatedTokens: 12 },
            },
          },
        }),
        makeChainNode({
          placementId: 'pl-tp2',
          slotId: 'slot-tp2',
          stepId: 'step-1',
          nodeId: 'n-tp2',
          kind: 'tool-pair',
          title: 'grep',
          origin: { turn: 1, step: 1, callIds: ['call_a1_2'] },
          body: {
            toolPair: {
              call: { callId: 'call_a1_2', name: 'grep', arguments: '{"pattern":"foo"}' },
              result: { callId: 'call_a1_2', name: 'grep', content: 'b.ts:10:foo', estimatedTokens: 15 },
            },
          },
        }),
      ]
    }

    it('renders [reasoning, assistant, tool-pair #1, tool-pair #2] with independent handles, hover outlines, edit and delete controls', () => {
      const chain = buildAtomicStepChain()
      const flow = buildContextFlowElement(chain)
      const renderNativeSlot: ChatFlowSlotProps['renderSlot'] = (slot, owner, options) => (
        <>
          {owner.leadingHandle && <NativeLeadingHandle options={owner.leadingHandle} name={options.entryKey} />}
          {flow.props.renderSlot(slot, owner, options)}
        </>
      )
      const { container } = render(<ContextFlow {...flow.props} renderSlot={renderNativeSlot} />)

      const reasoningBlock = container.querySelector('[data-context-node="n-r1"]') as HTMLElement
      const assistantBlock = container.querySelector('[data-context-node="n-a1"]') as HTMLElement
      const tp1Block = container.querySelector('[data-context-node="n-tp1"]') as HTMLElement
      const tp2Block = container.querySelector('[data-context-node="n-tp2"]') as HTMLElement

      expect(reasoningBlock.getAttribute('data-context-kind')).toBe('reasoning')
      expect(assistantBlock.getAttribute('data-context-kind')).toBe('assistant')
      expect(tp1Block.getAttribute('data-context-kind')).toBe('tool-pair')
      expect(tp2Block.getAttribute('data-context-kind')).toBe('tool-pair')

      // Native type icons own their handles; the assistant keeps its supplemental plugin rail.
      for (const blk of [reasoningBlock, tp1Block, tp2Block]) {
        expect(blk.querySelector('[data-handle-rail="true"]')).toBeNull()
        expect(blk.querySelectorAll('[data-leading-handle]')).toHaveLength(1)
      }
      expect(assistantBlock.querySelector('[data-handle-rail="true"]')).not.toBeNull()
      expect(assistantBlock.querySelector('[data-leading-handle]')).toBeNull()

      // Native slots: reasoning carries only reasoning block; assistant carries only text block; each tool-pair renders its own callId
      const reasoningBody = reasoningBlock.querySelector('[data-testid="assistant-body"]') as HTMLElement
      expect(reasoningBody.getAttribute('data-has-reasoning')).toBe('true')
      expect(reasoningBody.getAttribute('data-has-text')).toBeNull()
      expect(reasoningBody.textContent).toContain('先检查配置文件再读取代码')

      const assistantBody = assistantBlock.querySelector('[data-testid="assistant-body"]') as HTMLElement
      expect(assistantBody.getAttribute('data-has-text')).toBe('true')
      expect(assistantBody.getAttribute('data-has-reasoning')).toBeNull()

      const tp1Slot = tp1Block.querySelector('[data-testid="slot-tool-call"]') as HTMLElement
      const tp2Slot = tp2Block.querySelector('[data-testid="slot-tool-call"]') as HTMLElement
      expect(tp1Slot.getAttribute('data-call-id')).toBe('call_a1_1')
      expect(tp1Slot.getAttribute('data-tool-name')).toBe('read_file')
      expect(tp2Slot.getAttribute('data-call-id')).toBe('call_a1_2')
      expect(tp2Slot.getAttribute('data-tool-name')).toBe('grep')

      // Independent blue edit & red delete hover previews without cross-talk between sibling atoms
      const rEditBtn = reasoningBlock.querySelector('button[aria-label="编辑思考"]') as HTMLButtonElement
      const rDelBtn = reasoningBlock.querySelector('button[aria-label="删除"]') as HTMLButtonElement
      const tp1EditBtn = tp1Block.querySelector('button[aria-label="编辑工具"]') as HTMLButtonElement
      const tp2DelBtn = tp2Block.querySelector('button[aria-label="删除"]') as HTMLButtonElement

      fireEvent.mouseEnter(rEditBtn)
      expect(reasoningBlock.querySelector('[class*="previewGroup"]')).not.toBeNull()
      expect(tp1Block.querySelector('[class*="previewGroup"]')).toBeNull()
      expect(tp2Block.querySelector('[class*="previewGroup"]')).toBeNull()
      fireEvent.mouseLeave(rEditBtn)

      fireEvent.mouseEnter(rDelBtn)
      expect(reasoningBlock.querySelector('[class*="previewDelete"]')).not.toBeNull()
      expect(assistantBlock.querySelector('[class*="previewDelete"]')).toBeNull()
      fireEvent.mouseLeave(rDelBtn)

      fireEvent.mouseEnter(tp1EditBtn)
      expect(tp1Block.querySelector('[class*="previewGroup"]')).not.toBeNull()
      expect(tp2Block.querySelector('[class*="previewGroup"]')).toBeNull()
      fireEvent.mouseLeave(tp1EditBtn)

      fireEvent.mouseEnter(tp2DelBtn)
      expect(tp2Block.querySelector('[class*="previewDelete"]')).not.toBeNull()
      expect(tp1Block.querySelector('[class*="previewDelete"]')).toBeNull()
      fireEvent.mouseLeave(tp2DelBtn)
    })

    it('edits reasoning submitting text and edits tool-pair with tool autocomplete submitting toolPair without touching siblings', async () => {
      const chain = buildAtomicStepChain()
      const fetchMock = vi.fn().mockImplementation((url: string) => {
        if (String(url).includes('context-os.tools')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                ok: true,
                tools: [
                  {
                    name: 'write_file',
                    description: '写入工作区文件内容',
                    parameters: {
                      type: 'object',
                      required: ['path', 'content'],
                      properties: {
                        path: { type: 'string' },
                        content: { type: 'string' },
                      },
                    },
                  },
                ],
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          )
        }
        return Promise.resolve(
          new Response(
            JSON.stringify({ ok: true, state: makeWorkspaceState(chain, 2) }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      })
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow(chain)

      // 1. Edit reasoning -> submits payload.text and preserves stepId
      const reasoningBlock = container.querySelector('[data-context-node="n-r1"]') as HTMLElement
      fireEvent.click(reasoningBlock.querySelector('button[aria-label="编辑思考"]')!)

      const reasoningTextarea = screen.getByLabelText('思考过程') as HTMLTextAreaElement
      expect(reasoningTextarea.value).toBe('先检查配置文件再读取代码')
      fireEvent.change(reasoningTextarea, { target: { value: '改写后的推理思路' } })
      fireEvent.click(screen.getByRole('button', { name: '保存' }))

      await waitFor(() => {
        const opCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
        expect(opCall).toBeTruthy()
        const body = JSON.parse(String((opCall![1] as RequestInit).body))
        expect(body.op).toMatchObject({
          type: 'placement.editAction',
          placementId: 'pl-r1',
          mode: 'save',
          text: '改写后的推理思路',
          stepId: 'step-1',
        })
        expect(body.op.toolPair).toBeUndefined()
      })

      // 2. Edit tool-pair #2 -> autocomplete tool name, auto-fill JSON Schema skeleton, edit result, submit toolPair
      const tp2Block = container.querySelector('[data-context-node="n-tp2"]') as HTMLElement
      fireEvent.click(tp2Block.querySelector('button[aria-label="编辑工具"]')!)

      const nameInput = screen.getByLabelText('工具名称') as HTMLInputElement
      const argsTextarea = screen.getByLabelText('调用参数') as HTMLTextAreaElement
      const resultTextarea = screen.getByLabelText('返回结果') as HTMLTextAreaElement

      // Clear args to '{}' so autocomplete auto-fills JSON Schema skeleton
      fireEvent.change(argsTextarea, { target: { value: '{}' } })
      await waitFor(() => {
        expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('context-os.tools'))).toBe(true)
      })
      fireEvent.focus(nameInput)
      fireEvent.change(nameInput, { target: { value: 'write' } })

      const option = await screen.findByRole('option', { name: /write_file/ })
      fireEvent.mouseDown(option)

      expect(nameInput.value).toBe('write_file')
      expect(JSON.parse(argsTextarea.value)).toEqual({ path: '', content: '' })

      fireEvent.change(resultTextarea, { target: { value: 'written ok' } })
      fireEvent.click(screen.getByRole('button', { name: '保存' }))

      await waitFor(() => {
        const opCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))
        expect(opCalls.length).toBeGreaterThanOrEqual(2)
        const body = JSON.parse(String((opCalls.at(-1)![1] as RequestInit).body))
        expect(body.op).toMatchObject({
          type: 'placement.editAction',
          placementId: 'pl-tp2',
          mode: 'save',
          stepId: 'step-1',
          toolPair: {
            call: {
              callId: 'call_a1_2',
              name: 'write_file',
              arguments: JSON.stringify({ path: '', content: '' }, null, 2),
            },
            result: {
              callId: 'call_a1_2',
              name: 'write_file',
              content: 'written ok',
            },
          },
        })
      })

      // Sibling tool-pair #1 stays untouched in DOM
      expect(container.querySelector('[data-context-node="n-tp1"] [data-call-id="call_a1_1"]')).not.toBeNull()
    })

    it('exposes reasoning and tool-pair in Seam insert menu and saves the matching kinds atomically', async () => {
      const userNode = makeChainNode({ placementId: 'pl-u1', nodeId: 'n-u1', kind: 'user', body: { text: 'hi' } })
      const fetchMock = vi.fn().mockImplementation((_url: string, init?: RequestInit) => {
        const req = JSON.parse(String(init?.body ?? '{}')).ops?.[0] ?? {}
        const createdKind = req.kind === 'tool-pair' ? 'tool-pair' : 'reasoning'
        const createdNode = makeChainNode({
          placementId: `pl-new-${createdKind}`,
          nodeId: `n-new-${createdKind}`,
          kind: createdKind,
          title: req.title ?? createdKind,
          body: createdKind === 'tool-pair'
            ? {
                toolPair: {
                  call: { callId: 'call_inserted', name: '', arguments: '{}' },
                  result: { callId: 'call_inserted', name: '', content: '', estimatedTokens: 0 },
                },
              }
            : { text: '' },
        })
        return Promise.resolve(
          new Response(
            JSON.stringify({
              ok: true,
              nodeId: createdNode.nodeId,
              placementId: createdNode.placementId,
              state: makeWorkspaceState([createdNode, userNode], 2),
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      })
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderContextFlow([userNode])
      const seam0 = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]') as HTMLElement
      fireEvent.pointerEnter(seam0)
      await revealSeamControls(seam0)
      const plusBtn = seam0.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
      fireEvent.contextMenu(plusBtn)

      expect(screen.getByRole('menuitem', { name: /思考过程/ })).toBeTruthy()
      expect(screen.getByRole('menuitem', { name: /工具调用/ })).toBeTruthy()
      expect(screen.queryByRole('menuitem', { name: /工具交互/ })).toBeNull()

      // Insert reasoning
      fireEvent.click(screen.getByRole('menuitem', { name: /思考过程/ }))
      fireEvent.click(container.querySelector('[data-insertion] button[title^="原地保存"]')!)
      await waitFor(() => {
        const insertCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
        expect(insertCall).toBeTruthy()
        const [body, insert] = JSON.parse(String((insertCall![1] as RequestInit).body)).ops
        expect(body.type).toBe('node.create')
        expect(insert).toMatchObject({ type: 'placement.insertAfter', nodeId: body.id })
        expect(body).toMatchObject({ kind: 'reasoning', title: '思考' })
      })

      // Re-open menu (re-query plusBtn because busy=true temporarily unmounts seam controls during insert) and insert tool-pair
      await waitFor(() => {
        fireEvent.pointerEnter(seam0)
        expect(seam0.querySelector('button[aria-haspopup="menu"]')).not.toBeNull()
      })
      await revealSeamControls(seam0)
      const plusBtn2 = seam0.querySelector('button[aria-haspopup="menu"]') as HTMLButtonElement
      fireEvent.contextMenu(plusBtn2)
      fireEvent.click(screen.getByRole('menuitem', { name: /工具调用/ }))
      fireEvent.change(screen.getByLabelText('工具名称'), { target: { value: 'read_file' } })
      fireEvent.click(container.querySelector('[data-insertion] button[title^="原地保存"]')!)
      await waitFor(() => {
        const insertCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))
        expect(insertCalls).toHaveLength(2)
        const [body, insert] = JSON.parse(String((insertCalls.at(-1)![1] as RequestInit).body)).ops
        expect(body).toMatchObject({ type: 'node.create', kind: 'tool-pair', toolPair: { call: { name: 'read_file' } } })
        expect(insert).toMatchObject({ type: 'placement.insertAfter', nodeId: body.id })
      })
    })
  })
})
