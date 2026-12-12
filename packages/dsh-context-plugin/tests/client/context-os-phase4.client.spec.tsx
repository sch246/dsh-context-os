// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { makeTranslate } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import type { ChatNode } from '../../src/client/context-os/host-kit.tsx'
import type { ChatFlowSlotProps, ChatNodeViewProps } from '../../src/client/context-os/host-kit.tsx'
import type { ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { TurnTailNodeView } from './fixtures/host.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import { ContextFlow } from '../../src/client/context-os/ContextFlow.tsx'
import { extractVisibleScrollOrder, reconcileContextFlowItems, type ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import type {
  ChainNodeView,
  FoldBlockView,
  FoldPeekResult,
  RemoveRangePlan,
  WorkspaceViewState,
} from '../../src/client/context-os/types.ts'
import { zh } from './fixtures/locale.ts'
import { useContextState } from '../../src/client/context-os/useContextState.ts'

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const t: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)

function makeChainNode(overrides: Partial<ChainNodeView> = {}): ChainNodeView {
  return {
    placementId: 'pl-1',
    nodeId: 'node-1',
    kind: 'user',
    title: '用户消息',
    pinned: false,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 40,
    body: { text: '你好' },
    ...overrides,
  }
}

function makeWorkspaceState(chain: readonly ChainNodeView[], revision = 5): WorkspaceViewState {
  return {
    sessionId: 'sess-p4',
    exists: true,
    revision,
    capabilities: { editable: true, branchable: true, driver: 'native', initialized: true },
    workspaceDir: '/tmp/ws-p4',
    graph: {
      id: 'g-p4',
      title: 'Phase 4 Test',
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

function makeEmptySnapshot(): ChatSnapshot {
  return {
    order: [],
    nodes: { get: () => undefined, values: () => [] },
    navigation: { items: () => [] },
    timeline: { turnOrder: [], turns: new Map() },
  } as unknown as ChatSnapshot
}

function renderFlow(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  revision = 5,
) {
  const state = makeWorkspaceState(chain, revision)
  const emptySnapshot = makeEmptySnapshot()
  const reconciledItems: readonly ReconciledFlowItem[] = reconcileContextFlowItems({
    chain,
    chatSnapshot: emptySnapshot,
    running: false,
  })
  const scrollOrder = extractVisibleScrollOrder(reconciledItems)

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
      const textBlock = asstNode?.data?.blocks?.find((b) => b.kind === 'text')
      return <div data-testid="assistant-body">{textBlock?.text ?? 'Assistant'}</div>
    }
    if (opts?.entryKey === 'tool-call') {
      const toolNode = ownerProps['node'] as { data?: { root?: { name?: string } } } | undefined
      return <div data-testid="slot-tool-call">{toolNode?.data?.root?.name ?? 'Tool'}</div>
    }
    return <div data-testid={`slot-${opts?.entryKey ?? 'unknown'}`}>Slot</div>
  }) as unknown as ChatFlowSlotProps['renderSlot']

  const renderFactorySlot: ChatFlowSlotProps['renderFactorySlot'] = ((_slot: string, ownerProps: { content?: { text?: string } }) => (
    <div data-testid="user-bubble">{ownerProps.content?.text ?? ''}</div>
  )) as unknown as ChatFlowSlotProps['renderFactorySlot']

  return render(
    <ContextFlow
      entries={[]}
      pendingInputs={[]}
      lastInputTurn={undefined}
      deferCollapse={false}
      cwd="/tmp/ws-p4"
      openFile={vi.fn()}
      inspectCall={undefined}
      forkAt={vi.fn()}
      loadImage={vi.fn() as never}
      useSession={((sel: (s: { running: boolean }) => unknown) => sel({ running: false })) as never}
      useChat={((sel: (s: ChatSnapshot) => unknown) => sel(emptySnapshot)) as never}
      useChatNode={((_key: string, sel?: (n: ChatNode | undefined) => unknown) => (sel ? sel(undefined) : undefined)) as never}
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
      t={t}
      contextOs={{
        active: true,
        sessionId: 'sess-p4',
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
    />,
  )
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makeFoldBlockView(overrides: Partial<FoldBlockView> = {}): FoldBlockView {
  return {
    foldId: 'fold-1',
    summaryNodeId: 'n-sum-1',
    slotId: 'c_010',
    commitTipPlacementId: 'pl-tip',
    totalSourceCount: 5,
    aliveSourceCount: 4,
    missingSourceCount: 1,
    changedSourceCount: 1,
    stale: true,
    crossedBranchCount: 2,
    crossedBranches: [
      {
        forkPlacementId: 'pl-fork-1',
        forkNodeTitle: '选择数据库方案',
        activeSiblingId: 'sib-a',
        siblings: [
          { id: 'sib-a', nodeId: 'n-a', label: 'SQLite 方案', title: 'SQLite 方案', tipPlacementId: 'pl-tip-a' },
          { id: 'sib-b', nodeId: 'n-b', label: 'Postgres 方案', title: 'Postgres 方案', tipPlacementId: 'pl-tip-b' },
        ],
      },
    ],
    pinnedChildren: [
      makeChainNode({
        placementId: 'pl-pin-1',
        nodeId: 'n-pin-1',
        kind: 'note',
        title: '核心架构约束',
        pinned: true,
        body: { text: '请勿修改线上生产配置' },
      }),
    ],
    ...overrides,
  }
}

describe('ContextOS R3 Phase ④: Cross-Branch Delete, Fold Blocks, Peek Modal & Pinned-Preserving Summarize', () => {
  describe('1. Cross-branch delete planning & 3-button confirmation modal', () => {
    it('deletes immediately with forceDelete without modal when plan.crossesBranchPoint is false', async () => {
      const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '备注一', body: { text: 'A' } })
      const nextState = makeWorkspaceState([], 6)

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('context-os.plan-remove')) {
          const plan: RemoveRangePlan = {
            baseRevision: 5,
            placementIds: ['pl-1'],
            removablePlacementIds: ['pl-1'],
            skippedPinnedPlacementIds: [],
            crossesBranchPoint: false,
            branchPointPlacementIds: [],
            affectedExternalBranches: 0,
            affectedFoldIds: [],
          }
          return jsonResponse({ ok: true, plan })
        }
        if (url.includes('context-os.op')) {
          return jsonResponse({ ok: true, removedCount: 1, skippedPinnedCount: 0, state: nextState })
        }
        return jsonResponse({ ok: false }, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const onSetState = vi.fn()
      const { container } = renderFlow([n1], onSetState, 5)
      const deleteBtn = container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement
      expect(deleteBtn).toBeTruthy()
      fireEvent.click(deleteBtn)

      await waitFor(() => {
        expect(onSetState).toHaveBeenCalledWith(nextState)
      })

      expect(screen.queryByRole('dialog')).toBeNull()
      expect(fetchMock).toHaveBeenCalledTimes(2)
      expect(String(fetchMock.mock.calls[0]?.[0])).toContain('context-os.plan-remove')
      const opCall = fetchMock.mock.calls[1]
      expect(String(opCall?.[0])).toContain('context-os.op')
      const opBody = JSON.parse(String(opCall?.[1]?.body))
      expect(opBody.expectedRevision).toBe(5)
      expect(opBody.op).toEqual({
        type: 'placement.removeRange',
        placementIds: ['pl-1'],
        respectPinned: true,
        crossBranchStrategy: 'forceDelete',
      })
    })

    it('opens 3-button confirmation modal when crossesBranchPoint is true and dispatches cancel / branchAndDelete / forceDelete', async () => {
      const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '分叉点备注', body: { text: 'A' } })
      const nextState = makeWorkspaceState([], 8)
      const plan: RemoveRangePlan = {
        baseRevision: 7,
        placementIds: ['pl-1'],
        removablePlacementIds: ['pl-1'],
        skippedPinnedPlacementIds: [],
        crossesBranchPoint: true,
        branchPointPlacementIds: ['pl-1'],
        affectedExternalBranches: 2,
        affectedFoldIds: ['fold-x'],
      }

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('context-os.plan-remove')) {
          return jsonResponse({ ok: true, plan })
        }
        if (url.includes('context-os.op')) {
          return jsonResponse({ ok: true, removedCount: 1, skippedPinnedCount: 0, state: nextState })
        }
        return jsonResponse({ ok: false }, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const onSetState = vi.fn()
      const { container } = renderFlow([n1], onSetState, 7)
      const deleteBtn = container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement

      // 1) Open modal and click 取消 -> zero mutation
      fireEvent.click(deleteBtn)
      await waitFor(() => {
        expect(screen.getByRole('dialog')).toBeTruthy()
      })
      expect(screen.getByText('跨分支点删除确认')).toBeTruthy()
      expect(screen.getByText('你正在尝试跨分支点删除内容，这将影响可见范围外的其他分支。')).toBeTruthy()
      expect(screen.getByText(/1 个分支点、2 条可见范围外的其他分支/)).toBeTruthy()
      expect(screen.getByText(/同时会使 1 个压缩块标记为来源有变/)).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))).toHaveLength(0)

      // 2) Open modal and click 分支后删除 -> branchAndDelete
      fireEvent.click(deleteBtn)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '分支后删除' })).toBeTruthy()
      })
      fireEvent.click(screen.getByRole('button', { name: '分支后删除' }))

      await waitFor(() => {
        expect(onSetState).toHaveBeenCalledTimes(1)
      })
      const branchOpCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
      const branchOpBody = JSON.parse(String(branchOpCall?.[1]?.body))
      expect(branchOpBody.expectedRevision).toBe(7)
      expect(branchOpBody.op).toEqual({
        type: 'placement.removeRange',
        placementIds: ['pl-1'],
        respectPinned: true,
        crossBranchStrategy: 'branchAndDelete',
      })

      // 3) Open modal and click 我确定 -> forceDelete
      fireEvent.click(deleteBtn)
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '我确定' })).toBeTruthy()
      })
      fireEvent.click(screen.getByRole('button', { name: '我确定' }))

      await waitFor(() => {
        expect(onSetState).toHaveBeenCalledTimes(2)
      })
      const opCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))
      expect(opCalls).toHaveLength(2)
      const forceOpBody = JSON.parse(String(opCalls[1]?.[1]?.body))
      expect(forceOpBody.op.crossBranchStrategy).toBe('forceDelete')
    })

    it('falls back to requireConfirm 409 CROSS_BRANCH_DELETE_CONFIRM_REQUIRED when plan-remove returns 404', async () => {
      const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '兜底测试', body: { text: 'A' } })
      const fallbackPlan: RemoveRangePlan = {
        baseRevision: 5,
        placementIds: ['pl-1'],
        removablePlacementIds: ['pl-1'],
        skippedPinnedPlacementIds: [],
        crossesBranchPoint: true,
        branchPointPlacementIds: ['pl-1'],
        affectedExternalBranches: 3,
        affectedFoldIds: [],
      }

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('context-os.plan-remove')) {
          return jsonResponse({ error: 'Not Found' }, 404)
        }
        if (url.includes('context-os.op')) {
          const body = JSON.parse(String(init?.body ?? '{}'))
          if (body.op?.crossBranchStrategy === 'requireConfirm') {
            return jsonResponse(
              {
                error: 'Cross-branch delete confirmation required',
                code: 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED',
                plan: fallbackPlan,
              },
              409,
            )
          }
          return jsonResponse({ ok: true, removedCount: 1, state: makeWorkspaceState([], 6) })
        }
        return jsonResponse({}, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderFlow([n1], vi.fn(), 5)
      fireEvent.click(container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement)

      await waitFor(() => {
        expect(screen.getByText('跨分支点删除确认')).toBeTruthy()
        expect(screen.getByText(/1 个分支点、3 条可见范围外的其他分支/)).toBeTruthy()
      })
    })

    it('preserves multi-selection on cancel during cross-branch batch delete and clears on confirm', async () => {
      const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'user', body: { text: '第一句' } })
      const n2 = makeChainNode({ placementId: 'pl-2', nodeId: 'n-2', kind: 'user', body: { text: '第二句' } })
      const plan: RemoveRangePlan = {
        baseRevision: 5,
        placementIds: ['pl-1', 'pl-2'],
        removablePlacementIds: ['pl-1', 'pl-2'],
        skippedPinnedPlacementIds: [],
        crossesBranchPoint: true,
        branchPointPlacementIds: ['pl-1'],
        affectedExternalBranches: 1,
        affectedFoldIds: [],
      }

      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('context-os.plan-remove')) {
          return jsonResponse({ ok: true, plan })
        }
        if (url.includes('context-os.op')) {
          return jsonResponse({ ok: true, removedCount: 2, skippedPinnedCount: 0, state: makeWorkspaceState([], 6) })
        }
        return jsonResponse({}, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const onSetState = vi.fn()
      const { container } = renderFlow([n1, n2], onSetState, 5)
      const el1 = container.querySelector('[data-placement-id="pl-1"]') as HTMLElement
      const el2 = container.querySelector('[data-placement-id="pl-2"]') as HTMLElement

      fireEvent.click(el1)
      fireEvent.click(el2, { shiftKey: true })

      // Open selection rail menu and click 删除
      const railBtn = container.querySelector('[data-temp-selection-rail="true"] button') as HTMLButtonElement
      expect(railBtn).toBeTruthy()
      fireEvent.click(railBtn)
      fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))

      await waitFor(() => {
        expect(screen.getByText('跨分支点删除确认')).toBeTruthy()
      })

      // Cancel preserves selection rail
      fireEvent.click(screen.getByRole('button', { name: '取消' }))
      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull()
      })
      expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeTruthy()

      // Retry delete and confirm with 分支后删除
      fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button') as HTMLButtonElement)
      fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '分支后删除' })).toBeTruthy()
      })
      fireEvent.click(screen.getByRole('button', { name: '分支后删除' }))

      await waitFor(() => {
        expect(onSetState).toHaveBeenCalledTimes(1)
      })
      expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeNull()
    })
  })

  describe('2. New fold block rendering, inline editing, branch switching, unfold & peek modal', () => {
    it('renders group-like expandable fold block with summary + pinned children, stale badge, branch switcher, inline edit & unfold', async () => {
      const foldView = makeFoldBlockView()
      const foldNode = makeChainNode({
        placementId: undefined,
        foldId: 'fold-1',
        fold: foldView,
        nodeId: 'n-sum-1',
        kind: 'summary',
        title: '第一阶段架构讨论摘要',
        estimatedTokens: 180,
        body: { text: '结论：采用方案 A 并保留文件正文。' },
      })

      const unfoldedState = makeWorkspaceState([
        makeChainNode({ placementId: 'pl-restored', nodeId: 'n-restored', kind: 'user', body: { text: '已恢复' } }),
      ], 6)

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('context-os.op')) {
          const body = JSON.parse(String(init?.body ?? '{}'))
          if (body.op?.type === 'range.unfold') {
            return jsonResponse({
              ok: true,
              restoredCount: 4,
              missingSourceCount: 1,
              state: unfoldedState,
            })
          }
          if (body.op?.type === 'node.edit' || body.op?.type === 'cursor.set') {
            return jsonResponse({ ok: true, state: makeWorkspaceState([foldNode], 6) })
          }
        }
        return jsonResponse({}, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const onSetState = vi.fn()
      const { container } = renderFlow([foldNode], onSetState, 5)

      const foldBlock = container.querySelector('[data-fold-block="fold-1"]') as HTMLElement
      expect(foldBlock).toBeTruthy()
      expect(foldBlock.getAttribute('data-fold-stale')).toBe('true')

      // Header displays meta, non-blocking stale badge, compact peek/unfold icon buttons (Phase 5 retires N处分支 dropdown)
      expect(foldBlock.textContent).toContain('第一阶段架构讨论摘要')
      expect(foldBlock.textContent).toContain('覆盖 5 项')
      expect(foldBlock.textContent).toContain('含 1 项钉住')
      expect(foldBlock.querySelector('[data-fold-branch-badge="true"]')).toBeNull()
      expect(foldBlock.textContent).toContain('缺 1 项')

      // Collapsed fold stacks crossed branch dot rows below the horizontal rule (P5-7)
      const stackedBranches = foldBlock.querySelector('[data-fold-stacked-branches="fold-1"]') as HTMLElement
      expect(stackedBranches).toBeTruthy()
      expect(stackedBranches.querySelectorAll('[data-inline-branch-row="true"]').length).toBe(2)

      // Clicking header expands collapsible summary injection block + pinned children even when stale
      const toggleBtn = foldBlock.querySelector('button[aria-expanded]') as HTMLButtonElement
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
      fireEvent.click(toggleBtn)
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
      expect(foldBlock.querySelector('[data-fold-stacked-branches="fold-1"]')).toBeNull()

      // P5-8: Summary starts collapsed as a compact context-injection row so pinned sub-region stays visible
      const summaryBody = foldBlock.querySelector('[data-fold-summary-body="true"]') as HTMLElement
      expect(summaryBody.getAttribute('data-fold-summary-open')).toBe('false')
      const summaryToggle = summaryBody.querySelector('button[aria-expanded]') as HTMLButtonElement
      fireEvent.click(summaryToggle)
      expect(summaryBody.getAttribute('data-fold-summary-open')).toBe('true')
      expect(summaryBody.textContent).toContain('采用方案 A 并保留文件正文')

      const pinnedList = foldBlock.querySelector('[data-fold-pinned-list="true"]') as HTMLElement
      expect(pinnedList).toBeTruthy()
      expect(pinnedList.textContent).toContain('核心架构约束')

      // Clicking green pin indicator inside fold explains unfold-first rule
      const pinBtn = pinnedList.querySelector('button[aria-label*="已钉住项"]') as HTMLButtonElement
      fireEvent.click(pinBtn)
      expect(screen.getByText('当前分支需先解压压缩块后才可取消钉住')).toBeTruthy()

      // Clicking a sibling dot in the migrated inline branch row switches branch without unfolding
      const pgDot = foldBlock.querySelector('button[aria-label*="Postgres 方案"]') as HTMLButtonElement
      expect(pgDot).toBeTruthy()
      fireEvent.click(pgDot)

      await waitFor(() => {
        const switchCall = fetchMock.mock.calls.find((c) => {
          if (!String(c[0]).includes('context-os.op')) return false
          const body = JSON.parse(String(c[1]?.body ?? '{}'))
          return body.op?.type === 'cursor.set'
        })
        expect(switchCall).toBeTruthy()
        expect(JSON.parse(String(switchCall?.[1]?.body)).op).toEqual({
          type: 'cursor.set',
          cursor: { kind: 'placement', placementId: 'pl-tip-b' },
        })
      })

      // Inline summary edit saves via node.edit without touching fold topology
      const editBtn = foldBlock.querySelector('button[aria-label="编辑摘要"]') as HTMLButtonElement
      fireEvent.click(editBtn)
      const titleInput = foldBlock.querySelector('input[aria-label="摘要标题"]') as HTMLInputElement
      const textInput = foldBlock.querySelector('textarea[aria-label="摘要正文"]') as HTMLTextAreaElement
      expect(titleInput.value).toBe('第一阶段架构讨论摘要')
      fireEvent.change(titleInput, { target: { value: '更新后的摘要标题' } })
      fireEvent.change(textInput, { target: { value: '更新后的 Markdown 正文' } })
      fireEvent.click(foldBlock.querySelector('[data-fold-summary-editor="true"] button:last-child') as HTMLButtonElement)

      await waitFor(() => {
        const editCall = fetchMock.mock.calls.find((c) => {
          if (!String(c[0]).includes('context-os.op')) return false
          const body = JSON.parse(String(c[1]?.body ?? '{}'))
          return body.op?.type === 'node.edit'
        })
        expect(editCall).toBeTruthy()
        expect(JSON.parse(String(editCall?.[1]?.body)).op).toEqual({
          type: 'node.edit',
          nodeId: 'n-sum-1',
          title: '更新后的摘要标题',
          text: '更新后的 Markdown 正文',
        })
      })

      // Clicking 解压 sends range.unfold({ foldId }) and toasts missing count
      const unfoldBtn = foldBlock.querySelector('button[aria-label="解压"]') as HTMLButtonElement
      fireEvent.click(unfoldBtn)

      await waitFor(() => {
        const unfoldCall = fetchMock.mock.calls.find((c) => {
          if (!String(c[0]).includes('context-os.op')) return false
          const body = JSON.parse(String(c[1]?.body ?? '{}'))
          return body.op?.type === 'range.unfold'
        })
        expect(unfoldCall).toBeTruthy()
        expect(JSON.parse(String(unfoldCall?.[1]?.body)).op).toEqual({
          type: 'range.unfold',
          foldId: 'fold-1',
        })
      })
      expect(screen.getByText('已恢复 4 项（另有 1 项已被删除）')).toBeTruthy()
    })

    it('opens read-only FoldPeekModal rendering alive items, missing items, branch shortcuts, and unfold action', async () => {
      const foldNode = makeChainNode({
        placementId: undefined,
        foldId: 'fold-peek-1',
        fold: makeFoldBlockView({ foldId: 'fold-peek-1', pinnedChildren: [] }),
        nodeId: 'n-sum-peek',
        kind: 'summary',
        title: '调试排查摘要',
        body: { text: '排查了数据库锁问题。' },
      })

      const peekPage1: FoldPeekResult = {
        foldId: 'fold-peek-1',
        summaryNodeId: 'n-sum-peek',
        summaryTitle: '调试排查摘要',
        slotId: 'c_010',
        commitTipPlacementId: 'pl-tip',
        stale: true,
        totalSourceCount: 2,
        aliveSourceCount: 1,
        missingSourceCount: 1,
        changedSourceCount: 1,
        offset: 0,
        limit: 30,
        hasMore: false,
        items: [
          {
            status: 'alive',
            index: 0,
            placementId: 'pl-src-1',
            slotId: 'c_001',
            nodeId: 'n-src-1',
            kind: 'tool-pair',
            title: '读取配置文件',
            pinned: true,
            changed: true,
            textPreview: '简短预览内容',
            fullText: '完整的长正文内容，包含详细配置说明。',
            toolPair: {
              call: { callId: 'call-1', name: 'read_file', arguments: '{"path":"config.yaml"}' },
              result: { callId: 'call-1', name: 'read_file', content: 'port: 8080' },
            },
          },
          {
            status: 'missing',
            index: 1,
            placementId: 'pl-src-2',
            slotId: 'c_002',
            nodeId: 'n-src-2',
            kind: 'user',
            title: '被删除的用户追问',
            pinnedAtFold: true,
          },
        ],
        crossedBranches: foldNode.fold!.crossedBranches,
      }

      const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.includes('context-os.fold-peek')) {
          return jsonResponse({ ok: true, result: peekPage1 })
        }
        if (url.includes('context-os.op')) {
          const body = JSON.parse(String(init?.body ?? '{}'))
          if (body.op?.type === 'range.unfold') {
            return jsonResponse({ ok: true, restoredCount: 1, missingSourceCount: 1, state: makeWorkspaceState([], 6) })
          }
        }
        return jsonResponse({}, 404)
      })
      vi.stubGlobal('fetch', fetchMock)

      const { container } = renderFlow([foldNode], vi.fn(), 5)
      const peekBtn = container.querySelector('button[aria-label="查看原文"]') as HTMLButtonElement
      fireEvent.click(peekBtn)

      await waitFor(() => {
        expect(screen.getByText(/查看原文 · 调试排查摘要/)).toBeTruthy()
      })

      // Alive item shows slotId, pinned, changed, and expands fullText + toolPair
      const aliveCard = document.body.querySelector('[data-peek-status="alive"]') as HTMLElement
      expect(aliveCard).toBeTruthy()
      expect(aliveCard.textContent).toContain('c_001')
      expect(aliveCard.textContent).toContain('已钉住')
      expect(aliveCard.textContent).toContain('已修改')
      expect(aliveCard.textContent).toContain('简短预览内容')

      fireEvent.click(screen.getByRole('button', { name: /展开全文/ }))
      expect(aliveCard.textContent).toContain('完整的长正文内容')
      expect(aliveCard.textContent).toContain('read_file')
      expect(aliveCard.textContent).toContain('port: 8080')

      // Missing item renders dashed card with explicit notice
      const missingCard = document.body.querySelector('[data-peek-status="missing"]') as HTMLElement
      expect(missingCard).toBeTruthy()
      expect(missingCard.textContent).toContain('被删除的用户追问')
      expect(missingCard.textContent).toContain('压缩时已钉住')
      expect(missingCard.textContent).toContain('该原文已在其他分支被删除')

      // Unfold from modal footer triggers range.unfold
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: '解压' }))
      await waitFor(() => {
        const unfoldCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
        expect(unfoldCall).toBeTruthy()
        expect(JSON.parse(String(unfoldCall?.[1]?.body)).op).toEqual({
          type: 'range.unfold',
          foldId: 'fold-peek-1',
        })
      })
    })
  })

})


describe('P5R4 natural fold recursion', () => {
  it('offers pin only and preserves the pinned fold in a larger compression draft', async () => {
    const fold = makeChainNode({ placementId: undefined, nodeId: 'n-inner', kind: 'summary', title: '内层摘要', pinned: true,
      foldId: 'inner', fold: makeFoldBlockView({ foldId: 'inner', summaryNodeId: 'n-inner', crossedBranches: [] }), body: { text: 'INNER_SUMMARY' } })
    const tail = makeChainNode({ placementId: 'tail', nodeId: 'n-tail', kind: 'assistant', title: '尾部消息' })
    const requests: Array<{ url: string; body: Record<string, unknown> }> = []
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), body: JSON.parse(String(init?.body ?? '{}')) })
      if (String(input).includes('summarize-model')) return jsonResponse({ ok: true, provider: 'p', model: 'm' })
      return jsonResponse({ ok: true, suggestedTitle: '外层摘要', summaryText: 'OUTER_SUMMARY', targetCount: 2, state: makeWorkspaceState([fold, tail]) })
    }))
    const { container } = renderFlow([fold, tail])
    const block = container.querySelector('[data-context-node="n-inner"]') as HTMLElement
    const handle = block.querySelector('[aria-label*="上下文把手"]') as HTMLButtonElement
    fireEvent.contextMenu(handle)
    expect(screen.getByRole('menuitem', { name: /取消钉住/ })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: /解压|二次压缩/ })).toBeNull()
    expect(block.querySelector('button[aria-label="解压"]')).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    fireEvent.click(block)
    fireEvent.click(container.querySelector('[data-context-node="n-tail"]')!, { shiftKey: true })
    fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button')!)
    fireEvent.click(screen.getByRole('menuitem', { name: /压缩/ }))
    const draft = container.querySelector('[data-inline-compress-editor="true"]') as HTMLElement
    expect(draft).toBeTruthy()
    expect(draft.textContent).toContain('内层摘要')
    expect(draft.textContent).toContain('核心架构约束')
    fireEvent.click(screen.getByRole('button', { name: /AI 生成摘要/ }))
    await waitFor(() => expect(requests.some((request) => request.url.includes('context-os.summarize') && !request.url.includes('summarize-model'))).toBe(true))
    const summary = requests.find((request) => request.url.includes('context-os.summarize') && !request.url.includes('summarize-model'))!
    expect(summary.body.targetIds).toEqual(['inner', 'tail'])
    await waitFor(() => expect(screen.getByDisplayValue('OUTER_SUMMARY')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: '确认压缩' }))
    await waitFor(() => expect(requests.some((request) => request.url.includes('context-os.op'))).toBe(true))
    const op = requests.find((request) => request.url.includes('context-os.op'))!.body.op as { targetIds: string[] }
    expect(op.targetIds).toEqual(['inner', 'tail'])
  })
})

describe('P4-1 streaming handoff without blank frames', () => {
  function streamingSnapshot(open: boolean): ChatSnapshot {
    const turn = { turn: 2, status: open ? 'open' : 'closed' } as const
    const user = {
      key: 'user:2', id: 'u2', kind: 'user', target: 'chat', anchorSeq: 10,
      location: { kind: 'turn', turn }, visibility: 'visible',
      data: { messageId: 'msg-u2', content: [{ type: 'text', text: '新问题' }] },
    } as ChatNode
    const assistant = {
      key: 'asst:2:1', id: 'a2', kind: 'assistant-step', target: 'chat', anchorSeq: 11,
      location: { kind: 'step', turn, step: { step: 1 } }, visibility: 'visible',
      data: { status: open ? 'running' : 'settled', turn: 2, step: 1, time: 0,
        blocks: [{ kind: 'text', text: '最新回复' }] },
    } as ChatNode
    return {
      ...makeEmptySnapshot(), order: [user.key, assistant.key],
      locations: { getTurn: () => [user.key, assistant.key], getStep: () => [assistant.key] },
      nodes: { ...makeEmptySnapshot().nodes, get: key => key === user.key ? user : key === assistant.key ? assistant : undefined,
        values: () => [user, assistant] },
      timeline: { turnOrder: [2], turns: new Map([[2, turn]]) },
    } as ChatSnapshot
  }
  const chain = [makeChainNode({ origin: { turn: 1, messageId: 'old-user' } })]
  const liveKeys = (items: readonly ReconciledFlowItem[]) => items.flatMap(item => item.kind === 'live-native' ? [item.chatNodeKey] : [])

  it('keeps new user and assistant nodes while the server projection is still idle', () => {
    expect(liveKeys(reconcileContextFlowItems({ chain, chatSnapshot: streamingSnapshot(true), running: true,
      runningState: 'idle', activeRunningTurn: null }))).toEqual(['user:2', 'asst:2:1'])
  })

  it('never attaches foreign streams, including when a settling hint is present', () => {
    expect(liveKeys(reconcileContextFlowItems({ chain, chatSnapshot: streamingSnapshot(true), running: true,
      runningState: 'foreign', activeRunningTurn: null, settlingTurn: 2 }))).toEqual([])
  })

  it('does not revive a known foreign closed turn from an idle projection', () => {
    expect(liveKeys(reconcileContextFlowItems({ chain, chatSnapshot: streamingSnapshot(false), running: true,
      runningState: 'idle', activeRunningTurn: null }))).toEqual([])
  })

  it('retains the closed reply until its committed chain takes over without duplicate nodes', () => {
    const snapshot = streamingSnapshot(false)
    const before = reconcileContextFlowItems({ chain, chatSnapshot: snapshot, running: false,
      runningState: 'idle', activeRunningTurn: null, settlingTurn: 2 })
    expect(liveKeys(before)).toEqual(['user:2', 'asst:2:1'])
    const committed = [...chain,
      makeChainNode({ placementId: 'u2', nodeId: 'u2', origin: { turn: 2, messageId: 'msg-u2' } }),
      makeChainNode({ placementId: 'a2', nodeId: 'a2', kind: 'assistant', origin: { turn: 2, step: 1 }, body: { text: '最新回复' } }),
    ]
    const after = reconcileContextFlowItems({ chain: committed, chatSnapshot: snapshot, running: false,
      runningState: 'idle', activeRunningTurn: null, settlingTurn: 2 })
    expect(liveKeys(after)).toEqual([])
    expect(after.filter(item => item.kind === 'committed')).toHaveLength(3)
  })

  function hookState(revision = 5, cursorId = 'main', runningState: 'active' | 'idle' | 'foreign' = 'active'): WorkspaceViewState {
    return { ...makeWorkspaceState(chain, revision), rawProjection: { revision, cursorId,
      ownedMessageIds: [], clonedInputMessageIds: [], ownedCallIds: [], ownedTurnSteps: [],
      runningState, activeRunningTurn: runningState === 'active' ? 2 : null } }
  }

  it('refreshes immediately on start and retains settling until a newer revision arrives', async () => {
    let response = hookState()
    const fetchMock = vi.fn(async () => jsonResponse(response))
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(({ running }) => useContextState({ sessionId: 'sess-p4', running, latestTurn: 2 }),
      { initialProps: { running: false } })
    await waitFor(() => expect(result.current.state?.revision).toBe(5))
    const calls = fetchMock.mock.calls.length
    rerender({ running: true })
    expect(fetchMock.mock.calls.length).toBe(calls + 1)
    await act(async () => {})
    rerender({ running: false })
    expect(result.current.settlingTurn).toBe(2)
    await act(async () => {})
    expect(result.current.settlingTurn).toBe(2)
    response = hookState(6, 'main', 'idle')
    await act(async () => { await result.current.refresh() })
    expect(result.current.settlingTurn).toBeNull()
  })

  it('expires settling on timeout, branch switches and a new run', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(hookState())))
    const { result, rerender } = renderHook(({ running }) => useContextState({ sessionId: 'sess-p4', running, latestTurn: 2 }),
      { initialProps: { running: true } })
    await waitFor(() => expect(result.current.state).not.toBeNull())
    vi.useFakeTimers()
    rerender({ running: false })
    expect(result.current.settlingTurn).toBe(2)
    await act(async () => { await vi.advanceTimersByTimeAsync(2500) })
    expect(result.current.settlingTurn).toBeNull()
    rerender({ running: true })
    rerender({ running: false })
    expect(result.current.settlingTurn).toBe(2)
    act(() => { result.current.setState(hookState(5, 'sibling', 'foreign')) })
    expect(result.current.settlingTurn).toBeNull()
    act(() => { result.current.setState(hookState()) })
    rerender({ running: true })
    expect(result.current.settlingTurn).toBeNull()
  })
})
