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



describe('ContextOS R3 Phase ④: Cross-Branch Delete', () => {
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
        respectPinned: false,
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
      expect(screen.queryByText(/来源有变/)).toBeNull()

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
        respectPinned: false,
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
    const isolatedId = 'settling-isolated'
    const isolatedState = (...args: Parameters<typeof hookState>) => ({ ...hookState(...args), sessionId: isolatedId })
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(isolatedState())))
    const { result, rerender } = renderHook(({ running }) => useContextState({ sessionId: isolatedId, running, latestTurn: 2 }),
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
    act(() => { result.current.setState(isolatedState(5, 'sibling', 'foreign')) })
    expect(result.current.state?.rawProjection?.cursorId).toBe('sibling')
    expect(result.current.settlingTurn).toBeNull()
    act(() => { result.current.setState(isolatedState()) })
    rerender({ running: true })
    expect(result.current.settlingTurn).toBeNull()
  })
})
