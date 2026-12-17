import { waitFor as waitForSeam } from '@testing-library/react'
// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { NativeLeadingHandle } from './fixtures/leading-handle.tsx'
import { makeTranslate } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import { en as commonEn } from './fixtures/common-en.ts'
import type { ConversationGroupData, GroupKey, GroupSnapshot, NodeKey, RenderEntry } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ChatNode } from '../../src/client/context-os/host-kit.tsx'
import type { ChatNodeViewProps, ChatFlowSlotProps } from '../../src/client/context-os/host-kit.tsx'
import type { ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { ChatViewport } from './fixtures/viewport.ts'
import { MessageIconActions } from './fixtures/host.tsx'
import { TurnTailNodeView } from './fixtures/host.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import { BlockEditor, GroupDraftEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { ContextFlow } from '../../src/client/context-os/ContextFlow.tsx'
import { EditActionCluster } from '../../src/client/context-os/EditActionCluster.tsx'
import {
  buildNativeAssistantNode,
  buildNativeToolPairNode,
  getLiveNodeIndex,
  getLiveNodeIndexForSnapshot,
} from '../../src/client/context-os/native-adapters.ts'
import { deriveFallbackRawProjection, filterRawChatView } from '../../src/client/context-os/raw-projection.ts'
import { extractVisibleScrollOrder, reconcileContextFlowItems, type ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import { Seam } from '../../src/client/context-os/Seam.tsx'
import type { ChainNodeView, RawBranchProjection, WorkspaceViewState } from '../../src/client/context-os/types.ts'
import { en, zh } from './fixtures/locale.ts'

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const t: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)
const tEn: ChatNodeViewProps['t'] = makeTranslate(en, commonEn)

function makeChainNode(overrides: Partial<ChainNodeView> = {}): ChainNodeView {
  return {
    placementId: 'pl-1',
    nodeId: 'node-1',
    kind: 'user',
    title: '用户消息',
    pinned: false,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 20,
    body: { text: '你好' },
    ...overrides,
  }
}

function makeWorkspaceState(chain: readonly ChainNodeView[], revision = 1): WorkspaceViewState {
  return {
    sessionId: 'sess-r3',
    exists: true,
    revision,
    capabilities: { editable: true, branchable: true, driver: 'native', initialized: true },
    workspaceDir: '/tmp/ws',
    graph: {
      id: 'g1',
      title: 'Test',
      revision,
      activeCursor: chain.at(-1)?.placementId
        ? { kind: 'placement', placementId: chain.at(-1)!.placementId! }
        : { kind: 'empty' },
      placements: {},
    },
    chain,
    slices: [],
    allNodes: [],
    undoRedo: { canUndo: false, canRedo: false },
    traceCount: 0,
  }
}

function makeReconciled(chain: readonly ChainNodeView[]): readonly ReconciledFlowItem[] {
  return chain.map((node, topIndex) => ({
    kind: 'committed',
    occurrenceKey: `pl:${node.placementId ?? node.nodeId}`,
    topIndex,
    node,
  }))
}

function buildContextFlowHarnessElement(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  options?: {
    readonly sessionId?: string
    readonly revision?: number
    readonly reconciledItems?: readonly ReconciledFlowItem[]
    readonly chatNodes?: ReadonlyMap<string, ChatNode>
    readonly chatSnapshot?: ChatSnapshot
    readonly running?: boolean
    readonly rawProjection?: RawBranchProjection
    readonly translate?: ChatNodeViewProps['t']
  },
) {
  const effectiveSessionId = options?.sessionId ?? 'sess-r3'
  const baseState = { ...makeWorkspaceState(chain, options?.revision ?? 1), sessionId: effectiveSessionId }
  const state: WorkspaceViewState = options?.rawProjection !== undefined
    ? { ...baseState, rawProjection: options.rawProjection }
    : baseState
  const reconciledItems = options?.reconciledItems ?? makeReconciled(chain)
  const scrollOrder = extractVisibleScrollOrder(reconciledItems)
  const chatNodes = options?.chatNodes ?? new Map<string, ChatNode>()
  const effectiveT = options?.translate ?? t
  const emptySnapshot = options?.chatSnapshot ?? ({
    order: [...chatNodes.keys()],
    nodes: { get: (k: string) => chatNodes.get(k), values: () => [...chatNodes.values()] },
    navigation: { items: () => [] },
    timeline: { turnOrder: [], turns: new Map() },
  } as unknown as ChatSnapshot)

  const renderSlot: ChatFlowSlotProps['renderSlot'] = ((_slot: string, ownerProps: Record<string, unknown>, opts?: { entryKey?: string }) => {
    if (opts?.entryKey === 'turn-tail') {
      return (
        <TurnTailNodeView
          node={ownerProps['node'] as never}
          openFile={vi.fn()}
          forkAt={vi.fn()}
          renderSlot={(() => null) as never}
          renderFactorySlot={(() => null) as never}
          t={t}
          useAccess={(() => true) as never}
          useChat={((sel: (s: ChatSnapshot) => unknown) => sel(emptySnapshot)) as never}
          usePerformanceUsage={(() => 'summary') as never}
          leadingTailActions={ownerProps['leadingTailActions'] as never}
          extraTailActions={ownerProps['extraTailActions'] as never}
          trailingTailActions={ownerProps['trailingTailActions'] as never}
          fallbackUsageAction={ownerProps['fallbackUsageAction'] as never}
          tailActionsReveal={ownerProps['tailActionsReveal'] as never}
        />
      )
    }
    if (opts?.entryKey === 'assistant-step') {
      const asstNode = ownerProps['node'] as { data?: { blocks?: Array<{ kind: string; text?: string }> } } | undefined
      const reasoningBlock = asstNode?.data?.blocks?.find((b) => b.kind === 'reasoning')
      const textBlock = asstNode?.data?.blocks?.find((b) => b.kind === 'text')
      return (
        <div
          data-testid="assistant-body"
          data-has-reasoning={reasoningBlock ? 'true' : undefined}
          data-has-text={textBlock ? 'true' : undefined}
        >
          {reasoningBlock?.text ?? textBlock?.text ?? 'Assistant reply'}
        </div>
      )
    }
    if (opts?.entryKey === 'tool-call') {
      const toolNode = ownerProps['node'] as { data?: { root?: { callId?: string; name?: string } } } | undefined
      return (
        <div
          data-testid="slot-tool-call"
          data-call-id={toolNode?.data?.root?.callId}
          data-tool-name={toolNode?.data?.root?.name}
        >
          {toolNode?.data?.root?.name ?? 'Slot'}
        </div>
      )
    }
    return <div data-testid={`slot-${opts?.entryKey ?? 'unknown'}`}>Slot</div>
  }) as unknown as ChatFlowSlotProps['renderSlot']

  const renderFactorySlot: ChatFlowSlotProps['renderFactorySlot'] = ((_slot: string, ownerProps: { content?: { text?: string } }) => (
    <div data-testid="user-bubble">{ownerProps.content?.text ?? ''}</div>
  )) as unknown as ChatFlowSlotProps['renderFactorySlot']

  return (
    <ContextFlow
      entries={[]}
      pendingInputs={[]}
      lastInputTurn={undefined}
      deferCollapse={false}
      cwd="/tmp/ws"
      openFile={vi.fn()}
      inspectCall={undefined}
      forkAt={vi.fn()}
      loadImage={vi.fn() as never}
      useSession={((sel: (s: { running: boolean }) => unknown) => sel({ running: options?.running ?? false })) as never}
      useChat={((sel: (s: ChatSnapshot) => unknown) => sel(emptySnapshot)) as never}
      useChatNode={((key: string, sel?: (n: ChatNode | undefined) => unknown) => {
        const node = chatNodes.get(key)
        return sel ? sel(node) : node
      }) as never}
      useChatNodeBottom={(() => false) as never}
      useChatNodeProcess={(() => undefined) as never}
      useChatGroup={(() => undefined) as never}
      usePresentation={(() => false) as never}
      useConnectionState={(() => 'connected') as never}
      useStore={(() => false) as never}
      actions={{ setTurnProcessOpen: vi.fn() } as never}
      renderSlot={renderSlot}
      renderFactorySlot={renderFactorySlot}
      useGroupAction={(() => ({ current: null })) as never}
      useGroupHeaderAction={vi.fn() as never}
      t={effectiveT}
      contextOs={{
        active: true,
        sessionId: effectiveSessionId,
        state,
        reconciledItems,
        turnByOccurrenceKey: scrollOrder.turnByOccurrenceKey,
        error: null,
        loading: false,
        preferredMode: 'context',
        setPreferredMode: vi.fn(),
        setState: onSetState,
        refresh: vi.fn().mockResolvedValue(state),
        pendingScrollPlacementId: null,
        clearPendingScroll: vi.fn(),
      }}
    />
  )
}

function renderContextFlowHarness(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  options?: {
    readonly revision?: number
    readonly reconciledItems?: readonly ReconciledFlowItem[]
    readonly chatNodes?: ReadonlyMap<string, ChatNode>
    readonly chatSnapshot?: ChatSnapshot
    readonly running?: boolean
    readonly rawProjection?: RawBranchProjection
    readonly translate?: ChatNodeViewProps['t']
  },
) {
  return render(buildContextFlowHarnessElement(chain, onSetState, options))
}

describe('ContextOS R3 Stage ① + ②', () => {
  it('cancels an insertion without a write and branches from the same editor in one transaction', async () => {
    const node = makeChainNode()
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, state: makeWorkspaceState([node], 6) })))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = renderContextFlowHarness([node], vi.fn(), { revision: 5 })
    const seam = container.querySelector('[data-seam-index="1"]')!
    const start = async () => {
      await revealControls(seam)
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
  describe('U1: Group edit entry & nested sub-group GroupDraftEditor', () => {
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

      const { container } = renderContextFlowHarness([topGroup])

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

  describe('U2: Handle sticky hit-bridge & hover retention', () => {
    it('renders sticky-height bridge and retains handle state while moving from block into handle menu', () => {
      vi.useFakeTimers()
      const userNode = makeChainNode({ placementId: 'pl-u1', nodeId: 'u1', kind: 'user', body: { text: 'hi' } })
      const { container } = renderContextFlowHarness([userNode])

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

  describe('U3 + U4 + U5: Always-visible message edit, inline 3-button fragments, zero-space floating delete', () => {
    it('renders Copy, Edit, and Delete inline together for fragments without requiring secondary hover on Edit', () => {
      const onCopy = vi.fn()
      const onEdit = vi.fn()
      const onDelete = vi.fn()
      render(
        <EditActionCluster
          variant="fragment"
          editable
          canDelete
          onCopy={onCopy}
          onEdit={onEdit}
          onDelete={onDelete}
        />,
      )

      const copyBtn = screen.getByRole('button', { name: '复制片段' })
      const editBtn = screen.getByRole('button', { name: '编辑' })
      const deleteBtn = screen.getByRole('button', { name: '删除' })

      expect(copyBtn.tabIndex).not.toBe(-1)
      expect(editBtn.tabIndex).not.toBe(-1)
      expect(deleteBtn.tabIndex).not.toBe(-1)

      fireEvent.click(copyBtn)
      fireEvent.click(editBtn)
      fireEvent.click(deleteBtn)
      expect(onCopy).toHaveBeenCalledTimes(1)
      expect(onEdit).toHaveBeenCalledTimes(1)
      expect(onDelete).toHaveBeenCalledTimes(1)
    })

    it('renders floating Delete portal on right (auto-flipping near right edge) for user message with zero layout space', () => {
      const onDelete = vi.fn()
      const { container } = render(
        <EditActionCluster
          variant="message"
          size="action"
          editable
          canDelete
          alwaysVisible
          deletePlacement="right"
          onEdit={vi.fn()}
          onDelete={onDelete}
        />,
      )

      const cluster = container.querySelector('[data-edit-cluster="message"]') as HTMLElement
      expect(cluster.getAttribute('data-always-visible')).toBe('true')
      expect(cluster.getAttribute('data-delete-placement')).toBe('right')
      // Only the Edit button lives in flow; Delete is NOT mounted in-flow
      expect(cluster.querySelectorAll('button')).toHaveLength(1)

      const editBtn = screen.getByRole('button', { name: '编辑' })
      vi.spyOn(editBtn, 'getBoundingClientRect').mockReturnValue(new DOMRect(300, 200, 28, 28))

      fireEvent.mouseEnter(cluster)
      const popover = document.body.querySelector('[data-delete-popover="true"]') as HTMLElement
      expect(popover).not.toBeNull()
      expect(popover.getAttribute('data-delete-side')).toBe('right')
      expect(cluster.querySelectorAll('button')).toHaveLength(1)

      // Near right viewport edge -> auto-flips vertically above Edit
      vi.spyOn(editBtn, 'getBoundingClientRect').mockReturnValue(new DOMRect(995, 200, 28, 28))
      fireEvent(window, new Event('resize'))
      expect(popover.getAttribute('data-delete-side')).toBe('top')

      fireEvent.click(screen.getByRole('button', { name: '删除' }))
      expect(onDelete).toHaveBeenCalledTimes(1)
    })

    it('places Agent final reply Edit immediately after Copy (before Branch/clock/model) with vertical floating Delete', () => {
      const assistantNode = makeChainNode({
        placementId: 'pl-a1',
        nodeId: 'a1',
        kind: 'assistant',
        title: '助手',
        origin: { turn: 1, step: 1 },
        model: { provider: 'deepseek', model: 'deepseek-chat' },
        body: { text: '你好世界' },
      })
      const { container } = renderContextFlowHarness([assistantNode])

      const copyBtn = screen.getByRole('button', { name: '复制' })
      const editBtn = screen.getByRole('button', { name: '编辑' })
      const modelHint = screen.getByText(/deepseek-chat/)
      const editCluster = editBtn.closest('[data-edit-cluster="message"]') as HTMLElement

      // Edit is always visible and sits right after Copy, before model hint
      expect(editCluster.getAttribute('data-always-visible')).toBe('true')
      expect(editCluster.getAttribute('data-delete-placement')).toBe('vertical')
      expect(copyBtn.compareDocumentPosition(editBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(editBtn.compareDocumentPosition(modelHint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

      // Outer assistant reveal is always visible
      expect(container.querySelector('[data-actions-reveal="always"]')).not.toBeNull()

      // Hovering Edit opens vertical floating Delete above Edit when vertical space is available
      vi.spyOn(editBtn, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 200, 28, 28))
      fireEvent.mouseEnter(editCluster)
      const popover = document.body.querySelector('[data-delete-popover="true"]') as HTMLElement
      expect(popover).not.toBeNull()
      expect(popover.getAttribute('data-delete-side')).toBe('top')

      // Near top edge -> flips below Edit
      vi.spyOn(editBtn, 'getBoundingClientRect').mockReturnValue(new DOMRect(200, 12, 28, 28))
      fireEvent(window, new Event('resize'))
      expect(popover.getAttribute('data-delete-side')).toBe('bottom')
    })

    it('keeps MessageIconActions ordering Copy -> extraActions -> Branch -> endInfo -> trailingActions', () => {
      render(
        <MessageIconActions
          text="reply"
          time={1_700_000_000_000}
          clock="end"
          onBranch={vi.fn()}
          extraActions={<span data-testid="edit-slot">EDIT</span>}
          trailingActions={<span data-testid="model-slot">MODEL</span>}
          t={t}
        />,
      )
      const copyBtn = screen.getByRole('button', { name: '复制' })
      const editSlot = screen.getByTestId('edit-slot')
      const branchBtn = screen.getByRole('button', { name: '在新对话中分支' })
      const modelSlot = screen.getByTestId('model-slot')
      expect(copyBtn.compareDocumentPosition(editSlot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(editSlot.compareDocumentPosition(branchBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(branchBtn.compareDocumentPosition(modelSlot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('U6: Seam 3-point layout (1/3 ↑, 1/2 +, 2/3 ↓) and narrow fallback', () => {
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
      await revealControls(container.querySelector('[data-seam-index]')!)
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
      await revealControls(container.querySelector('[data-seam-index]')!)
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
      await revealControls(container.querySelector('[data-seam-index]')!)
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
      await revealControls(seamEl)
      const plusBtn = screen.getByRole('button', { name: /插入用户消息/ })
      fireEvent.contextMenu(plusBtn)
      const narrowBox = document.body.querySelector('[data-seam-narrow-select="true"]')
      expect(narrowBox).not.toBeNull()
      fireEvent.click(screen.getByRole('menuitem', { name: /选择上方全部/ }))
      expect(onSelectAbove).toHaveBeenCalledWith(1)
    })
  })

  describe('U7: In-group seam ↑/↓, multi-select, recursive subgroup create/delete/ungroup', () => {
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

      const { container } = renderContextFlowHarness([topGroup, topAfter])

      // Expand outer group
      fireEvent.click(screen.getByText('工作组'))

      // Hover seam index 2 inside container (between childB and childC) and click ↑
      const groupSeam2 = container.querySelector('[data-seam-scope="container:pl-grp:"][data-seam-index="2"]') as HTMLElement
      expect(groupSeam2).not.toBeNull()
      fireEvent.pointerEnter(groupSeam2)
      await revealControls(groupSeam2)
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
      await revealControls(groupSeam1)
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

      renderContextFlowHarness([topGroup])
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

      const { container } = renderContextFlowHarness([topGroup])
      fireEvent.click(screen.getByText('顶层容器'))
      fireEvent.click(screen.getByText('一级子组'))

      // Hover bottom seam (index 2) inside sub-lvl1 and click ↑ to select [deepA, deepB]
      const deepScopeKey = 'container:pl-root-grp:0:sub-lvl1'
      const deepSeam = container.querySelector(`[data-seam-scope="${deepScopeKey}"][data-seam-index="2"]`) as HTMLElement
      expect(deepSeam).not.toBeNull()
      fireEvent.pointerEnter(deepSeam)
      await revealControls(deepSeam)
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

  describe('② Reading anchors & ChatViewport.readVisibleTurn() with ContextFlow', () => {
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

  describe('R3 Audit Regressions (P1 #1/#4/#5/#7, P2 #12/#13/#14/#15)', () => {
    it('P1 #1: passes exact sourcePath & containerPath when moving/inserting across duplicate sub-groups [G, G]', async () => {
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

      const { container } = renderContextFlowHarness([parentGroup], vi.fn(), { revision: 2 })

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
      await revealControls(secondGroupSeam1)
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

    it('P1 #4: freezes baseRevision on single-block editor open, tracks latest revision in live group edit, and preserves draft on 409 conflict', async () => {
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
      const { container, rerender } = renderContextFlowHarness([topNote, topGroup], onSetState, { revision: 5 })

      // 1. Single-block editor freezes baseRevision=5 even after external update bumps revision to 6
      const noteEditBtn = container.querySelector('[data-context-node="n-note-rev"] button[aria-label="编辑"]') as HTMLButtonElement
      fireEvent.click(noteEditBtn)
      fireEvent.change(screen.getByLabelText('片段标题'), { target: { value: '本地笔记标题' } })
      rerender(buildContextFlowHarnessElement([topNote, topGroup], onSetState, { revision: 6 }))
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
      rerender(buildContextFlowHarnessElement([topNote, topGroup], onSetState, { revision: 7 }))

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

    it('P1 #5: cancels active seam drag and drops stale Shift anchor when revision changes', () => {
      const u1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-dup', kind: 'note', title: '块1', body: { text: '1' } })
      const u2 = makeChainNode({ placementId: 'pl-2', nodeId: 'n-dup', kind: 'note', title: '块2', body: { text: '2' } })
      const u3 = makeChainNode({ placementId: 'pl-3', nodeId: 'n-3', kind: 'note', title: '块3', body: { text: '3' } })
      const onSetState = vi.fn()

      const { container, rerender } = renderContextFlowHarness([u1, u2], onSetState, { revision: 1 })

      // Start dragging from seam 0 at revision 1
      const seam0 = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]') as HTMLElement
      fireEvent.pointerDown(seam0, { button: 0, pointerId: 1, clientY: 10 })

      // Revision advances concurrently while dragging
      rerender(buildContextFlowHarnessElement([u3, u1, u2], onSetState, { revision: 2 }))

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
      rerender(buildContextFlowHarnessElement([dupGroupRev2], onSetState, { revision: 3 }))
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
      rerender(buildContextFlowHarnessElement([dupGroupRev4], onSetState, { revision: 4 }))
      const thirdChild = container.querySelector('[data-context-block="pl:pl-g/c2:other"]') as HTMLElement
      fireEvent.click(thirdChild, { shiftKey: true })

      const rail = container.querySelector('[data-temp-selection-rail="true"]') as HTMLElement
      expect(rail).not.toBeNull()
      // Only the newly clicked item (index 2) is selected because stale anchor from rev 3 was cleared
      expect(rail.textContent).toContain('1')
    })

    it('P2 #12: batch pin submits deduplicated ops in one atomic request with expectedRevision', async () => {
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

      const { container } = renderContextFlowHarness([a, b, c], vi.fn(), { revision: 7 })
      const bottomSeam = container.querySelector('[data-seam-scope="root"][data-seam-index="3"]') as HTMLElement
      fireEvent.pointerEnter(bottomSeam)
      await revealControls(bottomSeam)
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

    it('P2 #13: keeps container target after clicking in-group seam and moving mouse away before Ctrl+V paste', async () => {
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

      const { container } = renderContextFlowHarness([parentGroup])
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

    it('P2 #14: anchors folded groups with new real turns and aligns live-native ChatNodeSeat data-chat-turn with turns[]', () => {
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

      const { container } = renderContextFlowHarness(chain, vi.fn(), {
        reconciledItems: items,
        chatNodes: new Map([[liveChatNode.key, liveChatNode]]),
      })
      const liveSeat = container.querySelector(`[data-chat-node-key="${liveChatNode.key}"]`) as HTMLElement
      expect(liveSeat).not.toBeNull()
      // Mapped reading turn is 4 (matching turns[]), NOT raw native turn 3
      expect(liveSeat.getAttribute('data-chat-turn')).toBe('4')
    })

    it('P2 #15: keeps floating Delete closed after Escape focus return and closes when scrolled out of visible area', () => {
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

    it('U11: retains idle active-branch model-retry and turn-error rows without leaking foreign branches', () => {
      const userTurn1 = makeChainNode({
        placementId: 'pl-u1',
        nodeId: 'n-u1',
        kind: 'user',
        body: { text: '你好' },
        origin: { turn: 1, seq: 1 },
      })
      const activeRetry = {
        key: 'retry:1:1',
        id: 'retry-1',
        kind: 'model-retry',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: { turn: 1, attempt: 2, maxAttempts: 5, delayMs: 1000, error: '503' },
      } as unknown as ChatNode
      const activeError = {
        key: 'err:1',
        id: 'err-1',
        kind: 'turn-error',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: { turn: 1, error: '503 model_not_found' },
      } as unknown as ChatNode
      const foreignUser = {
        key: 'user:2',
        id: 'user-2',
        kind: 'user',
        target: 'chat',
        anchorSeq: 10,
        location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
        visibility: 'visible',
        data: { turn: 2, messageId: 'foreign-msg-2' },
      } as unknown as ChatNode
      const foreignError = {
        key: 'err:2',
        id: 'err-2',
        kind: 'turn-error',
        target: 'chat',
        anchorSeq: 11,
        location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
        visibility: 'visible',
        data: { turn: 2, error: 'foreign branch error' },
      } as unknown as ChatNode

      const snapshot = {
        order: [activeRetry.key, activeError.key, foreignUser.key, foreignError.key],
        nodes: new Map<string, ChatNode>([
          [activeRetry.key, activeRetry],
          [activeError.key, activeError],
          [foreignUser.key, foreignUser],
          [foreignError.key, foreignError],
        ]),
        locations: { getTurn: () => [] },
        timeline: {
          turnOrder: [1, 2],
          turns: new Map([
            [1, { turn: 1, status: 'closed' }],
            [2, { turn: 2, status: 'closed' }],
          ]),
        },
      } as unknown as ChatSnapshot

      const reconciled = reconcileContextFlowItems({
        chain: [userTurn1],
        chatSnapshot: snapshot,
        running: false,
      })
      const liveKeys = reconciled
        .filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')
        .map((it) => it.chatNodeKey)

      expect(liveKeys).toEqual(['retry:1:1', 'err:1'])
      // Diagnostic rows stay anchored on turn 1 rather than creating blank navigator turns
      const scrollOrder = extractVisibleScrollOrder(reconciled)
      expect(scrollOrder.turns.map((item) => item.turn)).toEqual([1])
      expect(scrollOrder.turnByOccurrenceKey.get('live:retry:1:1')).toBe(1)
      expect(scrollOrder.turnByOccurrenceKey.get('live:err:1')).toBe(1)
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

      renderContextFlowHarness([toolNode])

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

  describe('U12: Tooltip label, reasoning-first ordering, 4A context insert, file-ref sync, tool autocomplete & nested edit scopes', () => {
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

      const { container } = renderContextFlowHarness([toolNode, assistantNode])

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
      await revealControls(seam0)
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
      const { container } = renderContextFlowHarness([root])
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
      const { container } = renderContextFlowHarness([root])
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

      const { container } = renderContextFlowHarness([topGroup])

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
  })

  describe('U13: Delete/Edit hover preview persistence & unified frameless container style', () => {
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

      const { container } = renderContextFlowHarness([pinnedUser, manualGroup])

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

  describe('A1: Atomic [reasoning, assistant, tool-pair #1, tool-pair #2] rows, editors, seam insert & 1:N handoff', () => {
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
      const flow = buildContextFlowHarnessElement(chain)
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

      const { container } = renderContextFlowHarness(chain)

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

      const { container } = renderContextFlowHarness([userNode])
      const seam0 = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]') as HTMLElement
      fireEvent.pointerEnter(seam0)
      await revealControls(seam0)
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
      await revealControls(seam0)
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

    it('reconciles 1:N atomic step commit [reasoning, tool-pair #1, tool-pair #2] deduplicating settled step 1 while preserving streaming step 2', () => {
      const userTurn1 = makeChainNode({
        placementId: 'pl-u1',
        nodeId: 'n-u1',
        kind: 'user',
        origin: { turn: 1, messageId: 'msg-u1' },
        body: { text: '查一下两个文件' },
      })
      const step1Reasoning = makeChainNode({
        placementId: 'pl-r1',
        stepId: 'step-1',
        nodeId: 'n-r1',
        kind: 'reasoning',
        title: '思考过程',
        origin: { turn: 1, step: 1, messageId: 'msg-s1' },
        body: { text: '同时调用两个工具' },
      })
      const step1Pair1 = makeChainNode({
        placementId: 'pl-tp1',
        stepId: 'step-1',
        nodeId: 'n-tp1',
        kind: 'tool-pair',
        title: 'read_file',
        origin: { turn: 1, step: 1, callIds: ['call_1'] },
        body: {
          toolPair: {
            call: { callId: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
            result: { callId: 'call_1', name: 'read_file', content: 'A', estimatedTokens: 5 },
          },
        },
      })
      const step1Pair2 = makeChainNode({
        placementId: 'pl-tp2',
        stepId: 'step-1',
        nodeId: 'n-tp2',
        kind: 'tool-pair',
        title: 'grep',
        origin: { turn: 1, step: 1, callIds: ['call_2'] },
        body: {
          toolPair: {
            call: { callId: 'call_2', name: 'grep', arguments: '{"pattern":"x"}' },
            result: { callId: 'call_2', name: 'grep', content: 'X', estimatedTokens: 5 },
          },
        },
      })

      const liveUser = {
        key: 'user:1',
        id: 'user-1',
        kind: 'user',
        target: 'chat',
        anchorSeq: 1,
        location: { kind: 'turn', turn: { turn: 1, status: 'open' } },
        visibility: 'visible',
        data: { messageId: 'msg-u1', content: [{ type: 'text', text: '查一下两个文件' }] },
      } as unknown as ChatNode
      const settledAsstStep1 = {
        key: 'asst:1:1',
        id: 'asst-1-1',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 1,
          step: 1,
          blocks: [{ kind: 'reasoning', text: '同时调用两个工具' }],
          finalNode: { messageId: 'msg-s1' },
        },
      } as unknown as ChatNode
      const settledTool1 = {
        key: 'tool:call_1',
        id: 'call_1',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
        visibility: 'visible',
        data: { root: { kind: 'tool-result', callId: 'call_1', name: 'read_file', content: [{ type: 'text', text: 'A' }], isError: false, subCalls: [] } },
      } as unknown as ChatNode
      const settledTool2 = {
        key: 'tool:call_2',
        id: 'call_2',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 4,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
        visibility: 'visible',
        data: { root: { kind: 'tool-result', callId: 'call_2', name: 'grep', content: [{ type: 'text', text: 'X' }], isError: false, subCalls: [] } },
      } as unknown as ChatNode
      const streamingAsstStep2 = {
        key: 'asst:1:2',
        id: 'asst-1-2',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 5,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
        visibility: 'visible',
        data: {
          status: 'running',
          turn: 1,
          step: 2,
          blocks: [{ kind: 'text', text: '正在整理结果…' }],
        },
      } as unknown as ChatNode
      const runningTool3 = {
        key: 'tool:call_3',
        id: 'call_3',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 6,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
        visibility: 'visible',
        data: { root: { callId: 'call_3', name: 'bash', turn: 1, step: 2, subCalls: [] } },
      } as unknown as ChatNode

      const snapshot = {
        order: [liveUser.key, settledAsstStep1.key, settledTool1.key, settledTool2.key, streamingAsstStep2.key, runningTool3.key],
        nodes: new Map<string, ChatNode>([
          [liveUser.key, liveUser],
          [settledAsstStep1.key, settledAsstStep1],
          [settledTool1.key, settledTool1],
          [settledTool2.key, settledTool2],
          [streamingAsstStep2.key, streamingAsstStep2],
          [runningTool3.key, runningTool3],
        ]),
        locations: { getTurn: () => [liveUser.key, settledAsstStep1.key, settledTool1.key, settledTool2.key, streamingAsstStep2.key, runningTool3.key] },
        timeline: {
          turnOrder: [1],
          turns: new Map([[1, { turn: 1, status: 'open' }]]),
        },
      } as unknown as ChatSnapshot

      const reconciled = reconcileContextFlowItems({
        chain: [userTurn1, step1Reasoning, step1Pair1, step1Pair2],
        chatSnapshot: snapshot,
        running: true,
      })

      const committed = reconciled.filter((it): it is Extract<ReconciledFlowItem, { kind: 'committed' }> => it.kind === 'committed')
      const live = reconciled.filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')

      expect(committed.map((c) => c.occurrenceKey)).toEqual([
        'origin:msg:msg-u1',
        'origin:reasoning:1:1',
        'origin:call:call_1',
        'origin:call:call_2',
      ])
      // Settled step 1 assistant-step & both tool-calls are completely deduplicated;
      // streaming step 2 assistant-step and running tool-call #3 are preserved untouched!
      expect(live.map((l) => l.chatNodeKey)).toEqual(['asst:1:2', 'tool:call_3'])
    })
  })

  describe('Phase 3B / A1 P1 & P2 acceptance fixes', () => {
    it('filters partial assistant-step blocks by atomic ownership and derives TurnNavigator previews strictly from filtered nodes', () => {
      const userNode = {
        key: 'k-u1',
        id: 'u1',
        kind: 'user',
        target: 'chat',
        anchorSeq: 1,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: { messageId: 'msg-u1', content: [{ type: 'text', text: '隐藏前的问题' }] },
      } as unknown as ChatNode
      const asstStep = {
        key: 'k-a1',
        id: 'a1',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 1,
          step: 1,
          blocks: [
            { kind: 'reasoning', text: '私密思考步骤' },
            { kind: 'text', text: '最终文本回复' },
          ],
          finalNode: {
            kind: 'assistant',
            messageId: 'msg-a1',
            blocks: [
              { kind: 'reasoning', text: '私密思考步骤' },
              { kind: 'text', text: '最终文本回复' },
            ],
          },
        },
      } as unknown as ChatNode
      const toolNode = {
        key: 'k-t1',
        id: 'call-1',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          root: {
            kind: 'tool-result',
            callId: 'call-1',
            name: 'read_file',
            call: { name: 'read_file', argsRaw: '{}' },
            content: [{ type: 'text', text: 'ok' }],
            isError: false,
            subCalls: [],
          },
        },
      } as unknown as ChatNode
      const tailNode = {
        key: 'k-tail1',
        id: 'tail1',
        kind: 'turn-tail',
        target: 'chat',
        anchorSeq: 4,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: {
          turn: 1,
          closing: {
            turn: 1,
            step: 1,
            blocks: [{ kind: 'text', text: '最终文本回复' }],
            finalNode: { messageId: 'msg-a1' },
          },
        },
      } as unknown as ChatNode

      const allNodes = [userNode, asstStep, toolNode, tailNode]
      const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
      const snapshot = {
        order: allNodes.map((n) => n.key),
        nodes: { get: (k: string) => nodeMap.get(k), values: () => allNodes },
        timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
      } as unknown as ChatSnapshot

      const procGroupKey = 'g-1' as GroupKey
      const procGroup: GroupSnapshot<ConversationGroupData<'chat'>> = {
        key: procGroupKey,
        members: [
          { kind: 'node', key: 'k-a1' as NodeKey, groupPart: 'reasoning' },
          { kind: 'node', key: 'k-t1' as NodeKey },
        ],
        data: {
          turn: 1,
          closed: true,
          summary: {
            counts: [{ kind: 'read', count: 1 }],
            running: undefined,
            runningDetail: '',
          },
        },
      }
      const entries: readonly RenderEntry[] = [
        { kind: 'node', key: 'k-u1' as NodeKey },
        { kind: 'group', key: procGroupKey },
        { kind: 'node', key: 'k-a1' as NodeKey, groupPart: 'response' },
        { kind: 'node', key: 'k-tail1' as NodeKey },
      ]
      const unfilteredNav = [
        { turn: 1, anchorKey: 'k-u1', prompt: '隐藏前的问题', response: '最终文本回复' },
      ]

      // Case 1: Only tool-pair remains on active branch (reasoning, assistant text, and user are shadowed)
      const toolOnlyView = filterRawChatView({
        projection: {
          revision: 2,
          cursorId: 'pl-t1',
          ownedMessageIds: [],
          clonedInputMessageIds: [],
          ownedCallIds: ['call-1'],
          ownedTurnSteps: ['1:1'],
          ownedReasoningTurnSteps: [],
          ownedAssistantTurnSteps: [],
          activeRunningTurn: null,
        },
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      expect(toolOnlyView.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual(['group:g-1'])
      expect(toolOnlyView.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-t1'])
      expect(toolOnlyView.order).toEqual(['k-t1'])
      expect(toolOnlyView.loadedTurns).toEqual([
        { turn: 1, anchorKey: 'group:g-1', prompt: '', response: '' },
      ])

      // Case 2: Only assistant text remains (reasoning shadowed) -> filteredNodes strips reasoning block
      const textOnlyView = filterRawChatView({
        projection: {
          revision: 3,
          cursorId: 'pl-a1',
          ownedMessageIds: ['msg-u1', 'msg-a1'],
          clonedInputMessageIds: [],
          ownedCallIds: ['call-1'],
          ownedTurnSteps: ['1:1'],
          ownedReasoningTurnSteps: [],
          ownedAssistantTurnSteps: ['1:1'],
          activeRunningTurn: null,
        },
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      const filteredTextAsst = textOnlyView.filteredNodes.get('k-a1') as ChatNode<'assistant-step'> | undefined
      expect(filteredTextAsst?.data.blocks).toEqual([{ kind: 'text', text: '最终文本回复' }])
      expect(textOnlyView.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-t1'])
      expect(textOnlyView.loadedTurns[0]).toMatchObject({
        turn: 1,
        prompt: '隐藏前的问题',
        response: '最终文本回复',
      })

      // Case 3: Only reasoning remains (assistant text shadowed) -> filteredNodes keeps reasoning only, response preview empty
      const reasoningOnlyView = filterRawChatView({
        projection: {
          revision: 4,
          cursorId: 'pl-r1',
          ownedMessageIds: ['msg-u1'],
          clonedInputMessageIds: [],
          ownedCallIds: [],
          ownedTurnSteps: ['1:1'],
          ownedReasoningTurnSteps: ['1:1'],
          ownedAssistantTurnSteps: [],
          activeRunningTurn: null,
        },
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      const filteredReasoningAsst = reasoningOnlyView.filteredNodes.get('k-a1') as ChatNode<'assistant-step'> | undefined
      expect(filteredReasoningAsst?.data.blocks).toEqual([{ kind: 'reasoning', text: '私密思考步骤' }])
      expect(reasoningOnlyView.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
        'k-u1',
        'group:g-1',
      ])
      expect(reasoningOnlyView.loadedTurns[0]).toMatchObject({
        turn: 1,
        prompt: '隐藏前的问题',
        response: '',
      })

      // Case 4: deriveFallbackRawProjection matches atomic ownership rules (reasoning with origin.messageId does NOT grant text)
      const fallback = deriveFallbackRawProjection(
        [
          makeChainNode({
            placementId: 'pl-r1',
            nodeId: 'n-r1',
            kind: 'reasoning',
            origin: { turn: 1, step: 1, messageId: 'msg-a1' },
            body: { text: '私密思考步骤' },
          }),
          makeChainNode({
            placementId: 'pl-tp1',
            nodeId: 'n-tp1',
            kind: 'tool-pair',
            origin: { turn: 1, step: 1, callIds: ['call-1'] },
            body: {
              toolPair: {
                call: { callId: 'call-1', name: 'read_file', arguments: '{}' },
                result: { callId: 'call-1', name: 'read_file', content: 'ok', estimatedTokens: 2 },
              },
            },
          }),
        ],
        snapshot,
        false,
        5,
        'pl-tp1',
      )
      expect(fallback.ownedReasoningTurnSteps).toEqual(['1:1'])
      expect(fallback.ownedAssistantTurnSteps).toEqual([])
      expect(fallback.ownedMessageIds).toEqual([])
      expect(fallback.ownedCallIds).toEqual(['call-1'])
    })

    it('binds streaming handoff and RunningStatus to activeRunningTurn so sibling branches never leak foreign live tails', () => {
      const activeBranchUser = makeChainNode({
        placementId: 'pl-u1',
        nodeId: 'n-u1',
        kind: 'user',
        origin: { turn: 1, messageId: 'msg-u1' },
        body: { text: '主分支提问' },
      })
      const foreignLiveUser = {
        key: 'user:2',
        id: 'u2',
        kind: 'user',
        target: 'chat',
        anchorSeq: 10,
        location: { kind: 'turn', turn: { turn: 2, status: 'open' } },
        visibility: 'visible',
        data: { messageId: 'msg-u2', content: [{ type: 'text', text: '异支正在运行的问题' }] },
      } as unknown as ChatNode
      const foreignLiveAsst = {
        key: 'asst:2:1',
        id: 'a2-1',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 11,
        location: { kind: 'step', turn: { turn: 2, status: 'open' }, step: { step: 1 } },
        visibility: 'visible',
        data: { status: 'running', turn: 2, step: 1, blocks: [{ kind: 'text', text: '异支流式输出…' }] },
      } as unknown as ChatNode
      const foreignLiveTool = {
        key: 'tool:call_foreign',
        id: 'call_foreign',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 12,
        location: { kind: 'step', turn: { turn: 2, status: 'open' }, step: { step: 1 } },
        visibility: 'visible',
        data: { root: { callId: 'call_foreign', name: 'bash', turn: 2, step: 1, subCalls: [] } },
      } as unknown as ChatNode
      const foreignLiveRetry = {
        key: 'retry:2:1',
        id: 'retry-2',
        kind: 'model-retry',
        target: 'chat',
        anchorSeq: 13,
        location: { kind: 'turn', turn: { turn: 2, status: 'open' } },
        visibility: 'visible',
        data: { current: { turn: 2, step: 1, retryState: 'scheduled' } },
      } as unknown as ChatNode

      const foreignSnapshot = {
        order: [foreignLiveUser.key, foreignLiveAsst.key, foreignLiveTool.key, foreignLiveRetry.key],
        nodes: new Map<string, ChatNode>([
          [foreignLiveUser.key, foreignLiveUser],
          [foreignLiveAsst.key, foreignLiveAsst],
          [foreignLiveTool.key, foreignLiveTool],
          [foreignLiveRetry.key, foreignLiveRetry],
        ]),
        locations: { getTurn: (turn: number) => (turn === 2 ? [foreignLiveUser.key, foreignLiveAsst.key, foreignLiveTool.key, foreignLiveRetry.key] : []) },
        timeline: { turnOrder: [1, 2], turns: new Map([[1, { turn: 1, status: 'closed' }], [2, { turn: 2, status: 'open' }]]) },
      } as unknown as ChatSnapshot

      // Viewing non-running sibling branch while session is globally running -> activeRunningTurn === null
      const isolated = reconcileContextFlowItems({
        chain: [activeBranchUser],
        chatSnapshot: foreignSnapshot,
        running: true,
        activeRunningTurn: null,
      })
      expect(isolated.filter((it) => it.kind === 'live-native')).toEqual([])

      // Switching to the running branch (activeRunningTurn === 2) -> attaches turn 2 streaming tail & diagnostics
      const ownedLive = reconcileContextFlowItems({
        chain: [activeBranchUser],
        chatSnapshot: foreignSnapshot,
        running: true,
        activeRunningTurn: 2,
      })
      expect(
        ownedLive
          .filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')
          .map((it) => it.chatNodeKey),
      ).toEqual(['user:2', 'asst:2:1', 'tool:call_foreign', 'retry:2:1'])

      // ContextFlow omits RunningStatus when viewing a non-running sibling branch (activeRunningTurn === null)
      const { container } = renderContextFlowHarness([activeBranchUser], vi.fn(), {
        running: true,
        reconciledItems: isolated,
        rawProjection: {
          revision: 1,
          cursorId: 'pl-u1',
          ownedMessageIds: ['msg-u1'],
          clonedInputMessageIds: [],
          ownedCallIds: [],
          ownedTurnSteps: [],
          activeRunningTurn: null,
        },
      })
      expect(container.textContent).not.toContain(zh['chat.deepDiving'])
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

    it('caches live node index per snapshot (avoiding O(N^2) scans) and compares full rich content before reusing native nodes', () => {
      const liveTool1 = {
        key: 'tool:c1',
        id: 'c1',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 1,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          root: {
            kind: 'tool-result',
            callId: 'c1',
            name: 'read_image',
            call: { name: 'read_image', argsRaw: '{"path":"a.png"}' },
            content: [
              { type: 'text', text: 'same caption' },
              { type: 'image', attachment: { id: 'img-A', mediaType: 'image/png' } },
            ],
            isError: false,
            subCalls: [],
          },
        },
      } as unknown as ChatNode<'tool-call'>
      const liveTool2 = {
        key: 'tool:c2',
        id: 'c2',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          root: {
            kind: 'tool-result',
            callId: 'c2',
            name: 'bash',
            call: { name: 'bash', argsRaw: '{}' },
            content: [{ type: 'text', text: 'ok' }],
            isError: false,
            subCalls: [],
          },
        },
      } as unknown as ChatNode<'tool-call'>
      const liveAsst = {
        key: 'asst:1:2',
        id: 'asst-1-2',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 2 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 1,
          step: 2,
          blocks: [
            { kind: 'text', text: '看这张图' },
            { kind: 'image', attachment: { id: 'img-live-1', mediaType: 'image/png' } },
          ],
          finalNode: { messageId: 'msg-asst-rich', blocks: [] },
        },
      } as unknown as ChatNode<'assistant-step'>

      const stableValues = [liveTool1, liveTool2, liveAsst]
      const valuesSpy = vi.fn(() => stableValues)
      const store = {
        get: (k: string) => stableValues.find((n) => n.key === k),
        values: valuesSpy,
      } as unknown as ChatSnapshot['nodes']
      const snapshot = {
        order: stableValues.map((n) => n.key),
        nodes: store,
        navigation: { items: () => [] },
        timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
      } as unknown as ChatSnapshot

      // 1. Repeated calls for the same snapshot hit WeakMap in O(1) without rescanning
      const idx1 = getLiveNodeIndexForSnapshot(snapshot)
      const idx2 = getLiveNodeIndexForSnapshot(snapshot)
      expect(idx1).toBe(idx2)
      expect(valuesSpy).toHaveBeenCalledTimes(1)
      // Direct store lookup against the same stable values() array reuses the exact cached LiveNodeIndex
      const idx3 = getLiveNodeIndex(store)
      expect(idx3).toBe(idx1)

      // 2. Tool-pair with matching text AND matching image reuses liveNode; different image rebuilds from ContextOS data
      const matchingPair = makeChainNode({
        placementId: 'pl-c1-same',
        nodeId: 'n-c1-same',
        kind: 'tool-pair',
        body: {
          toolPair: {
            call: { callId: 'c1', name: 'read_image', arguments: '{"path":"a.png"}' },
            result: { callId: 'c1', name: 'read_image', content: 'same caption', estimatedTokens: 4 },
          },
        },
        toolMeta: {
          c1: {
            contentBlocks: [
              { type: 'text', text: 'same caption' },
              { type: 'image', attachment: { id: 'img-A', mediaType: 'image/png' } },
            ],
          },
        },
      })
      const reused = buildNativeToolPairNode(matchingPair, store, idx1)
      expect(reused?.chatNode).toBe(liveTool1)

      const differentImagePair = makeChainNode({
        placementId: 'pl-c1-diff',
        nodeId: 'n-c1-diff',
        kind: 'tool-pair',
        body: {
          toolPair: {
            call: { callId: 'c1', name: 'read_image', arguments: '{"path":"a.png"}' },
            result: { callId: 'c1', name: 'read_image', content: 'same caption', estimatedTokens: 4 },
          },
        },
        toolMeta: {
          c1: {
            contentBlocks: [
              { type: 'text', text: 'same caption' },
              { type: 'image', attachment: { id: 'img-B', mediaType: 'image/png' } },
            ],
          },
        },
      })
      const rebuiltTool = buildNativeToolPairNode(differentImagePair, store, idx1)
      expect(rebuiltTool?.chatNode).not.toBe(liveTool1)
      expect(rebuiltTool?.chatNode.data.root).toMatchObject({
        content: [
          { type: 'text', text: 'same caption' },
          { type: 'image', attachment: { id: 'img-B', mediaType: 'image/png' } },
        ],
      })

      // 3. Assistant node with same text but different image attachment does NOT reuse liveAsst
      const differentAsst = makeChainNode({
        placementId: 'pl-asst-diff',
        nodeId: 'n-asst-diff',
        kind: 'assistant',
        origin: { turn: 1, step: 2, messageId: 'msg-asst-rich' },
        body: { text: '看这张图' },
        contentBlocks: [
          { type: 'text', text: '看这张图' },
          { type: 'image', attachment: { id: 'img-new-2', mediaType: 'image/png' } },
        ],
      })
      const rebuiltAsst = buildNativeAssistantNode(differentAsst, store, idx1)
      expect(rebuiltAsst).not.toBe(liveAsst)
      expect(rebuiltAsst.data.blocks).toEqual([
        { kind: 'text', text: '看这张图' },
        { kind: 'image', attachment: { id: 'img-new-2', mediaType: 'image/png' } },
      ])

      // 4. ContextFlow rendering multiple tool-pairs builds live index only once per ChatSnapshot
      const flowValuesSpy = vi.fn(() => [liveTool1, liveTool2])
      const flowSnapshot = {
        order: ['tool:c1', 'tool:c2'],
        nodes: { get: (k: string) => stableValues.find((n) => n.key === k), values: flowValuesSpy },
        navigation: { items: () => [] },
        timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
      } as unknown as ChatSnapshot
      renderContextFlowHarness([matchingPair, differentImagePair], vi.fn(), { chatSnapshot: flowSnapshot })
      expect(flowValuesSpy).toHaveBeenCalledTimes(1)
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

      const { container, rerender } = renderContextFlowHarness([groupRev1], vi.fn(), { revision: 1 })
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
      rerender(buildContextFlowHarnessElement([groupRev2SameChild], vi.fn(), { revision: 2 }))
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
      renderContextFlowHarness([toolExchangeNode], vi.fn(), { translate: tEn })
      expect(screen.getByRole('button', { name: 'Edit reasoning and notes' })).toBeTruthy()
      expect(screen.getByRole('button', { name: 'Edit grep_search' })).toBeTruthy()
    })

    it('isolates same-turn:step retry attempts by messageId/attemptId, keeps U11 retry diagnostics without leaking unowned text, guards settled isLive, and supports legacy fallbackTurnSteps', () => {
      const userNode = {
        key: 'k-u1',
        id: 'u1',
        kind: 'user',
        target: 'chat',
        anchorSeq: 1,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: { messageId: 'msg-u1', content: [{ type: 'text', text: '重试隔离问题' }] },
      } as unknown as ChatNode

      const attempt1Asst = {
        key: 'k-a1-att1',
        id: 'a1-att1',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 1,
          step: 1,
          blocks: [
            { kind: 'reasoning', text: '第一次尝试思考' },
            { kind: 'text', text: '第一次尝试失败正文' },
          ],
          finalNode: {
            kind: 'assistant',
            messageId: 'msg_attempt_1',
            blocks: [
              { kind: 'reasoning', text: '第一次尝试思考' },
              { kind: 'text', text: '第一次尝试失败正文' },
            ],
          },
        },
      } as unknown as ChatNode

      const retryDiag = {
        key: 'k-retry-1',
        id: 'retry-1',
        kind: 'model-retry',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: {
          attempts: [{ turn: 1, step: 1, retryState: 'scheduled' }],
          current: { turn: 1, step: 1, retryState: 'scheduled' },
        },
      } as unknown as ChatNode

      const attempt2Asst = {
        key: 'k-a1-att2',
        id: 'a1-att2',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 4,
        location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 1,
          step: 1,
          blocks: [
            { kind: 'reasoning', text: '第二次尝试思考' },
            { kind: 'text', text: '第二次尝试成功正文' },
          ],
          finalNode: {
            kind: 'assistant',
            messageId: 'msg_attempt_2',
            blocks: [
              { kind: 'reasoning', text: '第二次尝试思考' },
              { kind: 'text', text: '第二次尝试成功正文' },
            ],
          },
        },
      } as unknown as ChatNode

      const tailAttempt1 = {
        key: 'k-tail-att1',
        id: 'tail-att1',
        kind: 'turn-tail',
        target: 'chat',
        anchorSeq: 5,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: {
          turn: 1,
          closing: {
            turn: 1,
            step: 1,
            blocks: [{ kind: 'text', text: '第一次尝试失败正文' }],
            finalNode: { messageId: 'msg_attempt_1' },
          },
        },
      } as unknown as ChatNode

      const tailAttempt2 = {
        key: 'k-tail-att2',
        id: 'tail-att2',
        kind: 'turn-tail',
        target: 'chat',
        anchorSeq: 6,
        location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
        visibility: 'visible',
        data: {
          turn: 1,
          closing: {
            turn: 1,
            step: 1,
            blocks: [{ kind: 'text', text: '第二次尝试成功正文' }],
            finalNode: { messageId: 'msg_attempt_2' },
          },
        },
      } as unknown as ChatNode

      const allNodes = [userNode, attempt1Asst, retryDiag, attempt2Asst, tailAttempt1, tailAttempt2]
      const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
      const snapshot = {
        order: allNodes.map((n) => n.key),
        nodes: { get: (k: string) => nodeMap.get(k), values: () => allNodes },
        timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
      } as unknown as ChatSnapshot

      const procGroupKey = 'g-retry-1' as GroupKey
      const procGroup: GroupSnapshot<ConversationGroupData<'chat'>> = {
        key: procGroupKey,
        members: [
          { kind: 'node', key: 'k-a1-att1' as NodeKey, groupPart: 'reasoning' },
          { kind: 'node', key: 'k-a1-att2' as NodeKey, groupPart: 'reasoning' },
        ],
        data: {
          turn: 1,
          closed: true,
          summary: {
            counts: [],
            running: undefined,
            runningDetail: '',
          },
        },
      }
      const entries: readonly RenderEntry[] = [
        { kind: 'node', key: 'k-u1' as NodeKey },
        { kind: 'group', key: procGroupKey },
        { kind: 'node', key: 'k-a1-att1' as NodeKey, groupPart: 'response' },
        { kind: 'node', key: 'k-retry-1' as NodeKey },
        { kind: 'node', key: 'k-a1-att2' as NodeKey, groupPart: 'response' },
        { kind: 'node', key: 'k-tail-att1' as NodeKey },
        { kind: 'node', key: 'k-tail-att2' as NodeKey },
      ]
      const unfilteredNav = [
        { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '第一次尝试失败正文' },
      ]

      // 1. Active branch owns ONLY msg_attempt_2 text (no reasoning, no msg_attempt_1)
      const projOwnAtt2Text = deriveFallbackRawProjection(
        [
          makeChainNode({
            placementId: 'pl-u1',
            nodeId: 'n-u1',
            kind: 'user',
            origin: { turn: 1, messageId: 'msg-u1' },
            body: { text: '重试隔离问题' },
          }),
          makeChainNode({
            placementId: 'pl-att2',
            nodeId: 'n-att2',
            kind: 'assistant',
            origin: { turn: 1, step: 1, messageId: 'msg_attempt_2' },
            body: { text: '第二次尝试成功正文' },
          }),
        ],
        snapshot,
        false,
        10,
        'pl-att2',
      )
      expect(projOwnAtt2Text.ownedAssistantMessageIds).toEqual(['msg_attempt_2'])
      expect(projOwnAtt2Text.ownedReasoningMessageIds).toEqual([])
      expect(projOwnAtt2Text.fallbackAssistantTurnSteps).toEqual([])
      expect(projOwnAtt2Text.fallbackReasoningTurnSteps).toEqual([])

      const viewAtt2Text = filterRawChatView({
        projection: projOwnAtt2Text,
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      // msg_attempt_1 text/reasoning & tailAttempt1 are strictly excluded; U11 retry diag is preserved; msg_attempt_2 text & tailAttempt2 remain
      expect(viewAtt2Text.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
        'k-u1',
        'k-retry-1',
        'k-a1-att2',
        'k-tail-att2',
      ])
      expect(viewAtt2Text.order).toEqual(['k-u1', 'k-retry-1', 'k-a1-att2', 'k-tail-att2'])
      expect(viewAtt2Text.filteredGroups.has(procGroupKey)).toBe(false)
      expect((viewAtt2Text.filteredNodes.get('k-a1-att2') as ChatNode<'assistant-step'> | undefined)?.data.blocks).toEqual([
        { kind: 'text', text: '第二次尝试成功正文' },
      ])
      expect(viewAtt2Text.loadedTurns).toEqual([
        { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '第二次尝试成功正文' },
      ])
      expect(viewAtt2Text.railItems[0]?.response).toBe('第二次尝试成功正文')

      // 2. Active branch owns ONLY msg_attempt_1 reasoning (no text, no msg_attempt_2)
      const projOwnAtt1Reasoning = deriveFallbackRawProjection(
        [
          makeChainNode({
            placementId: 'pl-u1',
            nodeId: 'n-u1',
            kind: 'user',
            origin: { turn: 1, messageId: 'msg-u1' },
            body: { text: '重试隔离问题' },
          }),
          makeChainNode({
            placementId: 'pl-r-att1',
            nodeId: 'n-r-att1',
            kind: 'reasoning',
            origin: { turn: 1, step: 1, messageId: 'msg_attempt_1' },
            body: { text: '第一次尝试思考' },
          }),
        ],
        snapshot,
        false,
        11,
        'pl-r-att1',
      )
      expect(projOwnAtt1Reasoning.ownedReasoningMessageIds).toEqual(['msg_attempt_1'])
      expect(projOwnAtt1Reasoning.ownedAssistantMessageIds).toEqual([])
      expect(projOwnAtt1Reasoning.ownedMessageIds).toEqual(['msg-u1'])
      expect(projOwnAtt1Reasoning.fallbackReasoningTurnSteps).toEqual([])

      const viewAtt1Reasoning = filterRawChatView({
        projection: projOwnAtt1Reasoning,
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      // Only msg_attempt_1 reasoning (inside procGroup) and U11 retry diag are kept; neither attempt's text nor msg_attempt_2 reasoning leaks!
      expect(viewAtt1Reasoning.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
        'k-u1',
        'group:g-retry-1',
        'k-retry-1',
      ])
      expect(viewAtt1Reasoning.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-a1-att1'])
      expect((viewAtt1Reasoning.filteredNodes.get('k-a1-att1') as ChatNode<'assistant-step'> | undefined)?.data.blocks).toEqual([
        { kind: 'reasoning', text: '第一次尝试思考' },
      ])
      expect(viewAtt1Reasoning.order).toEqual(['k-u1', 'k-a1-att1', 'k-retry-1'])
      expect(viewAtt1Reasoning.loadedTurns).toEqual([
        { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '' },
      ])

      // 3. Even while turn 1 is actively running (activeRunningTurn === 1), settled unowned msg_attempt_1 must NOT slip through isLive,
      //    while a genuinely running streaming step in turn 1 is still admitted.
      const streamingStep2 = {
        key: 'k-a1-live',
        id: 'a1-live',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 7,
        location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
        visibility: 'visible',
        data: {
          status: 'running',
          turn: 1,
          step: 2,
          blocks: [{ kind: 'text', text: '正在流式生成中' }],
        },
      } as unknown as ChatNode
      const liveNodes = [...allNodes, streamingStep2]
      const liveNodeMap = new Map<string, ChatNode>(liveNodes.map((n) => [n.key, n]))
      const liveSnapshot = {
        order: liveNodes.map((n) => n.key),
        nodes: { get: (k: string) => liveNodeMap.get(k), values: () => liveNodes },
        timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'open' }]]) },
      } as unknown as ChatSnapshot
      const liveEntries: readonly RenderEntry[] = [
        ...entries,
        { kind: 'node', key: 'k-a1-live' as NodeKey, groupPart: 'response' },
      ]

      const liveView = filterRawChatView({
        projection: { ...projOwnAtt2Text, activeRunningTurn: 1 },
        entries: liveEntries,
        order: liveSnapshot.order,
        chatSnapshot: liveSnapshot,
        readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
        turnNavigationItems: unfilteredNav,
      })
      expect(liveView.order).not.toContain('k-a1-att1')
      expect(liveView.order).toContain('k-a1-att2')
      expect(liveView.order).toContain('k-a1-live')

      // 4. AttemptId-only isolation when messageId is absent
      const attId1Node = {
        key: 'k-attid-1',
        id: 'attid-1',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 20,
        location: { kind: 'step', turn: { turn: 2, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 2,
          step: 1,
          blocks: [{ kind: 'text', text: '旧 attemptId 文本' }],
          finalNode: { kind: 'assistant', attemptId: 'att_1', blocks: [{ kind: 'text', text: '旧 attemptId 文本' }] },
        },
      } as unknown as ChatNode
      const attId2Node = {
        key: 'k-attid-2',
        id: 'attid-2',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 21,
        location: { kind: 'step', turn: { turn: 2, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 2,
          step: 1,
          blocks: [{ kind: 'text', text: '新 attemptId 文本' }],
          finalNode: { kind: 'assistant', attemptId: 'att_2', blocks: [{ kind: 'text', text: '新 attemptId 文本' }] },
        },
      } as unknown as ChatNode
      const attNodes = [attId1Node, attId2Node]
      const attNodeMap = new Map<string, ChatNode>(attNodes.map((n) => [n.key, n]))
      const attSnapshot = {
        order: attNodes.map((n) => n.key),
        nodes: { get: (k: string) => attNodeMap.get(k), values: () => attNodes },
        timeline: { turnOrder: [2], turns: new Map([[2, { turn: 2, status: 'closed' }]]) },
      } as unknown as ChatSnapshot
      const projAttId2 = deriveFallbackRawProjection(
        [
          makeChainNode({
            placementId: 'pl-attid-2',
            nodeId: 'n-attid-2',
            kind: 'assistant',
            origin: { turn: 2, step: 1, attemptId: 'att_2' },
            body: { text: '新 attemptId 文本' },
          }),
        ],
        attSnapshot,
        false,
        12,
        'pl-attid-2',
      )
      expect(projAttId2.ownedAssistantAttemptIds).toEqual(['att_2'])
      expect(projAttId2.fallbackAssistantTurnSteps).toEqual([])
      const attView = filterRawChatView({
        projection: projAttId2,
        entries: [
          { kind: 'node', key: 'k-attid-1' as NodeKey, groupPart: 'response' },
          { kind: 'node', key: 'k-attid-2' as NodeKey, groupPart: 'response' },
        ],
        order: attSnapshot.order,
        chatSnapshot: attSnapshot,
        readGroup: () => undefined,
        turnNavigationItems: [],
      })
      expect(attView.order).toEqual(['k-attid-2'])
      expect(attView.loadedTurns).toEqual([
        { turn: 2, anchorKey: 'k-attid-2', prompt: '', response: '新 attemptId 文本' },
      ])

      // 5. Legacy data lacking origin.messageId & origin.attemptId falls back via fallback*TurnSteps
      const legacyAsst = {
        key: 'k-legacy-asst',
        id: 'legacy-asst',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 30,
        location: { kind: 'step', turn: { turn: 3, status: 'closed' }, step: { step: 1 } },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 3,
          step: 1,
          blocks: [
            { kind: 'reasoning', text: '旧数据思考' },
            { kind: 'text', text: '旧数据正文' },
          ],
          finalNode: {
            kind: 'assistant',
            blocks: [
              { kind: 'reasoning', text: '旧数据思考' },
              { kind: 'text', text: '旧数据正文' },
            ],
          },
        },
      } as unknown as ChatNode
      const legacySnapshot = {
        order: ['k-legacy-asst'],
        nodes: { get: (k: string) => (k === 'k-legacy-asst' ? legacyAsst : undefined), values: () => [legacyAsst] },
        timeline: { turnOrder: [3], turns: new Map([[3, { turn: 3, status: 'closed' }]]) },
      } as unknown as ChatSnapshot
      const legacyProj = deriveFallbackRawProjection(
        [
          makeChainNode({
            placementId: 'pl-legacy-r',
            nodeId: 'n-legacy-r',
            kind: 'reasoning',
            origin: { turn: 3, step: 1 },
            body: { text: '旧数据思考' },
          }),
          makeChainNode({
            placementId: 'pl-legacy-a',
            nodeId: 'n-legacy-a',
            kind: 'assistant',
            origin: { turn: 3, step: 1 },
            body: { text: '旧数据正文' },
          }),
        ],
        legacySnapshot,
        false,
        13,
        'pl-legacy-a',
      )
      expect(legacyProj.ownedReasoningMessageIds).toEqual([])
      expect(legacyProj.ownedAssistantMessageIds).toEqual([])
      expect(legacyProj.fallbackReasoningTurnSteps).toEqual(['3:1'])
      expect(legacyProj.fallbackAssistantTurnSteps).toEqual(['3:1'])
      const legacyView = filterRawChatView({
        projection: legacyProj,
        entries: [{ kind: 'node', key: 'k-legacy-asst' as NodeKey }],
        order: legacySnapshot.order,
        chatSnapshot: legacySnapshot,
        readGroup: () => undefined,
        turnNavigationItems: [],
      })
      expect(legacyView.order).toEqual(['k-legacy-asst'])
      expect(legacyView.filteredNodes.has('k-legacy-asst')).toBe(false)
      expect(legacyView.loadedTurns).toEqual([
        { turn: 3, anchorKey: 'k-legacy-asst', prompt: '', response: '旧数据正文' },
      ])
    })
  })

  describe('U14: In-place WYSIWYG editors & native group edit frame', () => {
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

    it('aligns edit action bars in-place across every node kind (user footer-end, assistant footer-start, fragments & groups header-end with downward popovers)', () => {
      const cases: Array<{
        readonly node: ChainNodeView
        readonly expectedPlacement: 'header' | 'footer'
        readonly expectedAlign: 'start' | 'end'
        readonly expectedPopoverSide: 'up' | 'down'
      }> = [
        {
          node: makeChainNode({ placementId: 'pl-pos-u', nodeId: 'n-pos-u', kind: 'user', body: { text: 'hi' } }),
          expectedPlacement: 'footer',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-a', nodeId: 'n-pos-a', kind: 'assistant', body: { text: 'hello' } }),
          expectedPlacement: 'footer',
          expectedAlign: 'start',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-r', nodeId: 'n-pos-r', kind: 'reasoning', body: { text: 'think' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({
            placementId: 'pl-pos-tp',
            nodeId: 'n-pos-tp',
            kind: 'tool-pair',
            body: {
              toolPair: {
                call: { callId: 'c1', name: 'read_file', arguments: '{}' },
                result: { callId: 'c1', name: 'read_file', content: 'ok', estimatedTokens: 2 },
              },
            },
          }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({
            placementId: 'pl-pos-tx',
            nodeId: 'n-pos-tx',
            kind: 'tool-exchange',
            body: {
              toolExchange: {
                calls: [{ callId: 'c1', name: 'read_file', arguments: '{}' }],
                results: [{ callId: 'c1', name: 'read_file', content: 'ok', estimatedTokens: 2 }],
              },
            },
          }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({
            placementId: 'pl-pos-fr',
            nodeId: 'n-pos-fr',
            kind: 'file-ref',
            fileRef: { path: 'a.ts', mode: 'snapshot' },
            body: { text: 'x' },
          }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-ctx', nodeId: 'n-pos-ctx', kind: 'context', body: { text: 'ctx' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-rt', nodeId: 'n-pos-rt', kind: 'runtime-context', managed: 'auto', body: { text: 'rt' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-sys', nodeId: 'n-pos-sys', kind: 'system', body: { text: 'sys' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-sum', nodeId: 'n-pos-sum', kind: 'summary', body: { text: 'sum' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
        {
          node: makeChainNode({ placementId: 'pl-pos-note', nodeId: 'n-pos-note', kind: 'note', body: { text: 'note' } }),
          expectedPlacement: 'header',
          expectedAlign: 'end',
          expectedPopoverSide: 'down',
        },
      ]

      for (const tc of cases) {
        const { container, unmount } = render(
          <BlockEditor node={tc.node} onCommit={vi.fn()} onCancel={vi.fn()} t={t} />,
        )
        const actionBars = container.querySelectorAll('[data-actions-placement]')
        expect(actionBars.length).toBe(1)
        const bar = actionBars[0] as HTMLElement
        expect(bar.getAttribute('data-actions-placement')).toBe(tc.expectedPlacement)
        expect(bar.getAttribute('data-actions-align')).toBe(tc.expectedAlign)
        expect(bar.getAttribute('data-popover-side')).toBe(tc.expectedPopoverSide)
        const saveBtn = screen.getByRole('button', { name: '保存' })
        expect(saveBtn.textContent).toContain(tc.expectedPopoverSide === 'down' ? '▾' : '▴')
        unmount()
      }

      // Direct local edits use the same action matrix at every depth.
      const childChecks: Array<{ kind: ChainNodeView['kind']; placement: 'header' | 'footer'; align: 'start' | 'end' }> = [
        { kind: 'user', placement: 'footer', align: 'end' },
        { kind: 'assistant', placement: 'footer', align: 'start' },
        { kind: 'reasoning', placement: 'header', align: 'end' },
        { kind: 'context', placement: 'header', align: 'end' },
      ]
      for (const cc of childChecks) {
        const { container, unmount } = render(
          <BlockEditor
            node={makeChainNode({ placementId: undefined, nodeId: `in-${cc.kind}`, kind: cc.kind, body: { text: 'x' } })}
            insideGroup
            allowBranchActions
            onCommit={vi.fn()}
            onCancel={vi.fn()}
            t={t}
          />,
        )
        const bar = container.querySelector('[data-actions-placement]') as HTMLElement
        expect(bar).not.toBeNull()
        expect(bar.getAttribute('data-actions-placement')).toBe(cc.placement)
        expect(bar.getAttribute('data-actions-align')).toBe(cc.align)
        expect(screen.queryByRole('button', { name: '更多' })).toBeNull()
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
      const { container } = renderContextFlowHarness([group])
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
      const { container } = renderContextFlowHarness([group])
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

      const { container } = renderContextFlowHarness([topGroup])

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
      const { container } = renderContextFlowHarness(chain, vi.fn(), { revision: 1 })
      const seam = container.querySelector('[data-seam-scope="root"][data-seam-index="0"]')!
      await revealControls(seam)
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
      const { container } = renderContextFlowHarness([normalContext, group])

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

      const { container } = renderContextFlowHarness([prev, startNode, endNode], vi.fn(), { revision: 1 })
      const seam1 = container.querySelector('[data-seam-scope="root"][data-seam-index="1"]')!
      await revealControls(seam1)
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
          buildContextFlowHarnessElement(branchA, onSetState, { revision: 1, sessionId: 'sess-1' }),
          { container: scroller },
        )
        const openRootPreview = async () => {
          const seam = rendered.container.querySelector('[data-seam-scope="root"][data-seam-index="0"]')!
          await revealControls(seam)
          fireEvent.click(seam.querySelector('[data-seam-slot="below"]')!)
          fireEvent.click(rendered.container.querySelector('[data-temp-selection-rail] button')!)
          fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
          await screen.findByRole('button', { name: /2 项原消息（全部待压缩）/ })
        }

        // 1. Open preview, edit draft, start generation, then bump revision on SAME branch -> stays open with stale notice
        await openRootPreview()
        fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '保留中的草稿' } })
        rendered.rerender(buildContextFlowHarnessElement(branchA, onSetState, { revision: 2, sessionId: 'sess-1' }))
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
        rendered.rerender(buildContextFlowHarnessElement(branchB, onSetState, { revision: 3, sessionId: 'sess-1' }))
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
        await revealControls(seamB)
        fireEvent.click(seamB.querySelector('[data-seam-slot="below"]')!)
        fireEvent.click(rendered.container.querySelector('[data-temp-selection-rail] button')!)
        fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
        await screen.findByRole('button', { name: /1 项原消息（全部待压缩）/ })
        scroller.scrollTop = 15
        rendered.rerender(buildContextFlowHarnessElement(branchB, onSetState, { revision: 3, sessionId: 'sess-2' }))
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
        harnessRerender(buildContextFlowHarnessElement(nextState.chain, onSetState, { revision: nextState.revision }))
      })
      const rendered = renderContextFlowHarness(currentChain, onSetState, { revision: currentRev })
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
      await revealControls(seam)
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
})

async function revealControls(seam: Element) {
  fireEvent.pointerEnter(seam)
  await waitForSeam(() => expect(seam.querySelector('[data-seam-slot]')).not.toBeNull())
}
