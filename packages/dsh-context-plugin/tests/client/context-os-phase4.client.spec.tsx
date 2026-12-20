// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from '@testing-library/react'
import type { ChatNode, ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import { reconcileContextFlowItems, type ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import type { ChainNodeView, RemoveRangePlan, WorkspaceViewState } from '../../src/client/context-os/types.ts'
import { useContextState } from '../../src/client/context-os/useContextState.ts'
import {
  jsonResponse,
  makeChainNode,
  makeEmptySnapshot,
  makeWorkspaceState,
  renderContextFlow,
} from './fixtures/context-flow.tsx'

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function renderPhase4Flow(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  revision = 5,
  extra?: {
    readonly deleteSkipsPinned?: boolean
    readonly graphOverrides?: Partial<WorkspaceViewState['graph']>
    readonly stateOverrides?: Partial<WorkspaceViewState>
  },
) {
  const reconciledItems = reconcileContextFlowItems({
    chain,
    chatSnapshot: makeEmptySnapshot(),
    running: false,
  })
  return renderContextFlow(chain, onSetState, {
    sessionId: 'sess-p4',
    revision,
    reconciledItems,
    deleteSkipsPinned: extra?.deleteSkipsPinned,
    graphOverrides: extra?.graphOverrides,
    stateOverrides: extra?.stateOverrides,
  })
}

function makeCompressedDeleteFixture(allPinned = false, deleteSkipsPinned = true) {
  const plain = (id: string): ChainNodeView => makeChainNode({
    placementId: id, nodeId: `n-${id}`, kind: 'note', title: id, pinned: false, updatedAt: 1, estimatedTokens: 1, body: { text: id },
  })
  const group: ChainNodeView = {
    ...plain('outer'),
    kind: 'container',
    compression: { summarySlotId: 's', frozenSlotIds: ['a'] },
    children: [
      { ...plain('summary'), slotId: 's', kind: 'context' },
      { ...plain('original'), slotId: 'a' },
      { ...plain('live'), slotId: 'b', pinned: true },
    ],
  }
  const chain: ChainNodeView[] = [group, { ...plain('p3'), pinned: allPinned }]
  const graphOverrides: Partial<WorkspaceViewState['graph']> = {
    placements: {
      outer: { id: 'outer', nodeId: 'n-outer', parentId: null },
      p3: { id: 'p3', nodeId: 'n-p3', parentId: 'outer' },
    },
    nodes: {
      'n-outer': { children: ['n-summary', 'n-original', 'n-live'] },
      'n-live': { pinned: true },
      'n-p3': { pinned: allPinned },
    },
  }
  const state = makeWorkspaceState(chain, 5, { sessionId: 'sess-p4', deleteSkipsPinned, graphOverrides })
  return { chain, state, deleteSkipsPinned, graphOverrides }
}

async function selectOuterAndP3Delete(container: HTMLElement): Promise<void> {
  fireEvent.click(container.querySelector('[data-placement-id="outer"]')!)
  fireEvent.click(container.querySelector('[data-placement-id="p3"]')!, { shiftKey: true })
  fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button')!)
  fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))
}

describe('Cross-branch delete planning, confirmation & compressed-group boundaries', () => {
  it('deletes immediately with forceDelete without modal when plan.crossesBranchPoint is false', async () => {
    const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '备注一', body: { text: 'A' } })
    const nextState = makeWorkspaceState([], 6, { sessionId: 'sess-p4' })
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('context-os.plan-remove')) {
        const plan: RemoveRangePlan = {
          baseRevision: 5, placementIds: ['pl-1'], removablePlacementIds: ['pl-1'],
          skippedPinnedPlacementIds: [], crossesBranchPoint: false, branchPointPlacementIds: [], affectedExternalBranches: 0,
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
    const { container } = renderPhase4Flow([n1], onSetState, 5)
    fireEvent.click(container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement)

    await waitFor(() => expect(onSetState).toHaveBeenCalledWith(nextState))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      expectedRevision: 5,
      op: { type: 'placement.removeRange', placementIds: ['pl-1'], respectPinned: false, crossBranchStrategy: 'forceDelete' },
    })
  })

  it('opens 3-button confirmation modal when crossesBranchPoint is true and dispatches cancel / branchAndDelete / forceDelete', async () => {
    const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '分叉点备注', body: { text: 'A' } })
    const nextState = makeWorkspaceState([], 8, { sessionId: 'sess-p4' })
    const plan: RemoveRangePlan = {
      baseRevision: 7, placementIds: ['pl-1'], removablePlacementIds: ['pl-1'],
      skippedPinnedPlacementIds: [], crossesBranchPoint: true, branchPointPlacementIds: ['pl-1'], affectedExternalBranches: 2,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('context-os.plan-remove')) return jsonResponse({ ok: true, plan })
      if (url.includes('context-os.op')) return jsonResponse({ ok: true, removedCount: 1, skippedPinnedCount: 0, state: nextState })
      return jsonResponse({ ok: false }, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const onSetState = vi.fn()
    const { container } = renderPhase4Flow([n1], onSetState, 7)
    const deleteBtn = container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement

    // 1) Cancel -> zero mutation
    fireEvent.click(deleteBtn)
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy())
    expect(screen.getByText('跨分支点删除确认')).toBeTruthy()
    expect(screen.getByText(/1 个分支点、2 条可见范围外的其他分支/)).toBeTruthy()
    expect(screen.queryByText(/来源有变/)).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))).toHaveLength(0)

    // 2) 分支后删除 -> branchAndDelete
    fireEvent.click(deleteBtn)
    fireEvent.click(await screen.findByRole('button', { name: '分支后删除' }))
    await waitFor(() => expect(onSetState).toHaveBeenCalledTimes(1))
    const branchOpCall = fetchMock.mock.calls.find((c) => String(c[0]).includes('context-os.op'))
    expect(JSON.parse(String(branchOpCall?.[1]?.body))).toMatchObject({
      expectedRevision: 7,
      op: { type: 'placement.removeRange', placementIds: ['pl-1'], respectPinned: false, crossBranchStrategy: 'branchAndDelete' },
    })

    // 3) 我确定 -> forceDelete
    fireEvent.click(deleteBtn)
    fireEvent.click(await screen.findByRole('button', { name: '我确定' }))
    await waitFor(() => expect(onSetState).toHaveBeenCalledTimes(2))
    const opCalls = fetchMock.mock.calls.filter((c) => String(c[0]).includes('context-os.op'))
    expect(JSON.parse(String(opCalls[1]?.[1]?.body)).op.crossBranchStrategy).toBe('forceDelete')
  })

  it('falls back to requireConfirm on 404 plan-remove (both 409 confirmation prompt and direct 200)', async () => {
    const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'note', title: '兜底测试', body: { text: 'A' } })
    const fallbackPlan: RemoveRangePlan = {
      baseRevision: 5, placementIds: ['pl-1'], removablePlacementIds: ['pl-1'],
      skippedPinnedPlacementIds: [], crossesBranchPoint: true, branchPointPlacementIds: ['pl-1'], affectedExternalBranches: 3,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('context-os.plan-remove')) return jsonResponse({ error: 'Not Found' }, 404)
      if (url.includes('context-os.op')) {
        const body = JSON.parse(String(init?.body ?? '{}'))
        if (body.op?.crossBranchStrategy === 'requireConfirm') {
          return jsonResponse({ error: 'Cross-branch delete confirmation required', code: 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED', plan: fallbackPlan }, 409)
        }
        return jsonResponse({ ok: true, removedCount: 1, state: makeWorkspaceState([], 6, { sessionId: 'sess-p4' }) })
      }
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const { container, unmount } = renderPhase4Flow([n1], vi.fn(), 5)
    fireEvent.click(container.querySelector('[data-context-node="n-1"] button[aria-label="删除"]') as HTMLButtonElement)
    await waitFor(() => {
      expect(screen.getByText('跨分支点删除确认')).toBeTruthy()
      expect(screen.getByText(/1 个分支点、3 条可见范围外的其他分支/)).toBeTruthy()
    })
    unmount()

    // Direct 200 on requireConfirm when 404 hits a non-branching range
    const fx = makeCompressedDeleteFixture()
    const onSetState = vi.fn()
    const directFetch = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('plan-remove') ? jsonResponse({}, 404) : jsonResponse({ ok: true, state: fx.state }))
    vi.stubGlobal('fetch', directFetch)
    const { container: c2 } = renderContextFlow(fx.chain, onSetState, { state: fx.state })
    await selectOuterAndP3Delete(c2)
    await waitFor(() => expect(onSetState).toHaveBeenCalledOnce())
    expect(JSON.parse(String(directFetch.mock.calls[1]?.[1]?.body))).toMatchObject({
      op: { crossBranchStrategy: 'requireConfirm', placementIds: ['outer', 'p3'] },
    })
  })

  it('preserves multi-selection on cancel during cross-branch batch delete and clears on confirm', async () => {
    const n1 = makeChainNode({ placementId: 'pl-1', nodeId: 'n-1', kind: 'user', body: { text: '第一句' } })
    const n2 = makeChainNode({ placementId: 'pl-2', nodeId: 'n-2', kind: 'user', body: { text: '第二句' } })
    const plan: RemoveRangePlan = {
      baseRevision: 5, placementIds: ['pl-1', 'pl-2'], removablePlacementIds: ['pl-1', 'pl-2'],
      skippedPinnedPlacementIds: [], crossesBranchPoint: true, branchPointPlacementIds: ['pl-1'], affectedExternalBranches: 1,
    }
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('context-os.plan-remove')) return jsonResponse({ ok: true, plan })
      if (url.includes('context-os.op')) return jsonResponse({ ok: true, removedCount: 2, skippedPinnedCount: 0, state: makeWorkspaceState([], 6, { sessionId: 'sess-p4' }) })
      return jsonResponse({}, 404)
    })
    vi.stubGlobal('fetch', fetchMock)

    const onSetState = vi.fn()
    const { container } = renderPhase4Flow([n1, n2], onSetState, 5)
    fireEvent.click(container.querySelector('[data-placement-id="pl-1"]')!)
    fireEvent.click(container.querySelector('[data-placement-id="pl-2"]')!, { shiftKey: true })

    fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button')!)
    fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))
    await waitFor(() => expect(screen.getByText('跨分支点删除确认')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeTruthy()

    fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button')!)
    fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))
    fireEvent.click(await screen.findByRole('button', { name: '分支后删除' }))
    await waitFor(() => expect(onSetState).toHaveBeenCalledTimes(1))
    expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeNull()
  })

  it('plans deletion against group placements without expanding frozen originals, handles plan 400, and short-circuits all-pinned', async () => {
    // 1) Group placement delete without expanding frozen children
    const fx = makeCompressedDeleteFixture()
    const onSetState = vi.fn()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => String(input).includes('plan-remove')
      ? jsonResponse({ ok: true, plan: { baseRevision: 5, placementIds: ['outer', 'p3'], removablePlacementIds: ['p3'], skippedPinnedPlacementIds: ['outer'], crossesBranchPoint: false, branchPointPlacementIds: [], affectedExternalBranches: 0 } })
      : jsonResponse({ ok: true, state: fx.state }))
    vi.stubGlobal('fetch', fetchMock)
    const { container, unmount } = renderContextFlow(fx.chain, onSetState, { state: fx.state })
    await selectOuterAndP3Delete(container)
    await waitFor(() => expect(onSetState).toHaveBeenCalledOnce())
    expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ placementIds: ['outer', 'p3'], respectPinned: true })
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({
      op: { type: 'placement.removeRange', placementIds: ['outer', 'p3'], respectPinned: true, crossBranchStrategy: 'forceDelete' },
      expectedRevision: 5,
    })
    expect(screen.getByText('已删除 1 项，跳过 1 项已钉住片段')).toBeTruthy()
    unmount()

    // 2) Plan 400 validation error keeps selection without mutation
    const onSetState2 = vi.fn()
    const errFetch = vi.fn(async () => jsonResponse({ error: '删除范围不连续，请重新选择', code: 'INVALID_RANGE' }, 400))
    vi.stubGlobal('fetch', errFetch)
    const { container: c2, unmount: unmount2 } = renderContextFlow(fx.chain, onSetState2, { state: fx.state })
    await selectOuterAndP3Delete(c2)
    expect(await screen.findByText('删除范围不连续，请重新选择')).toBeTruthy()
    expect(errFetch).toHaveBeenCalledOnce()
    expect(onSetState2).not.toHaveBeenCalled()
    expect(c2.querySelector('[data-temp-selection-rail="true"]')).toBeTruthy()
    unmount2()

    // 3) Entirely pinned selection skips network request
    const allPinnedFx = makeCompressedDeleteFixture(true)
    const zeroFetch = vi.fn()
    vi.stubGlobal('fetch', zeroFetch)
    const { container: c3 } = renderContextFlow(allPinnedFx.chain, vi.fn(), { state: allPinnedFx.state })
    await selectOuterAndP3Delete(c3)
    expect(await screen.findByText(/均已钉住/)).toBeTruthy()
    expect(zeroFetch).not.toHaveBeenCalled()
  })

  it('previews requested seam side with pin shield, respects frozen-child boundary, and deletes pinned when deleteSkipsPinned is off', async () => {
    // 1) Root seam preview respects pin shield and clears cleanly without requests
    const fx = makeCompressedDeleteFixture()
    const zeroFetch = vi.fn()
    vi.stubGlobal('fetch', zeroFetch)
    const { container, unmount } = renderContextFlow(fx.chain, vi.fn(), { state: fx.state })
    const seam = container.querySelector('[data-seam-index="1"][data-seam-scope="root"]')!
    fireEvent.pointerEnter(seam)
    const below = await screen.findByTitle('删除下方所有片段')
    fireEvent.mouseEnter(below)
    expect(container.querySelector('[data-placement-id="p3"] > .previewDelete')).toBeTruthy()
    expect(container.querySelector('[data-placement-id="outer"] > .selectionOverlay')).toBeNull()
    fireEvent.mouseLeave(below)
    expect(container.querySelector('.selectionOverlay')).toBeNull()
    const above = screen.getByTitle('删除上方所有片段')
    fireEvent.focus(above)
    expect(container.querySelector('[data-placement-id="outer"] > .pinnedShield')).toBeTruthy()
    expect(container.querySelector('.previewDelete')).toBeNull()
    fireEvent.blur(above)
    expect(container.querySelector('.selectionOverlay')).toBeNull()
    expect(zeroFetch).not.toHaveBeenCalled()
    unmount()

    // 2) In-group seam limits preview to direct live children and rejects ranges crossing compressed summary
    const fxOff = makeCompressedDeleteFixture(false, false)
    const { container: c2, unmount: unmount2 } = renderContextFlow(fxOff.chain, vi.fn(), { state: fxOff.state })
    const childSeam = '[data-seam-index="2"]:not([data-seam-scope="root"])'
    if (!c2.querySelector(childSeam)) fireEvent.click(screen.getByText('outer'))
    fireEvent.pointerEnter(c2.querySelector(childSeam)!)
    const childBelow = await screen.findByTitle('删除组内下方所有片段')
    fireEvent.mouseEnter(childBelow)
    expect(c2.querySelectorAll('.previewDelete')).toHaveLength(1)
    expect(c2.querySelector('[data-context-node="n-live"] > .previewDelete')).toBeTruthy()
    fireEvent.mouseLeave(childBelow)
    fireEvent.mouseEnter(screen.getByTitle('删除组内上方所有片段'))
    expect(c2.querySelector('.selectionOverlay')).toBeNull()
    unmount2()

    // 3) deleteSkipsPinned=false deletes both below and above including pinned items
    const fxAllOff = makeCompressedDeleteFixture(true, false)
    const onSetState = vi.fn()
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).includes('plan-remove') ? jsonResponse({ baseRevision: 5, crossesBranchPoint: false }) : jsonResponse({ ok: true, state: fxAllOff.state }))
    vi.stubGlobal('fetch', fetchMock)
    const { container: c3 } = renderContextFlow(fxAllOff.chain, onSetState, { state: fxAllOff.state })
    const seam3 = c3.querySelector('[data-seam-index="1"][data-seam-scope="root"]')!
    fireEvent.pointerEnter(seam3)
    const below3 = await screen.findByTitle('删除下方所有片段')
    fireEvent.mouseEnter(below3)
    expect(c3.querySelector('[data-placement-id="p3"] > .previewDelete')).toBeTruthy()
    fireEvent.click(below3)
    expect(c3.querySelector('.previewDelete')).toBeNull()
    await waitFor(() => expect(onSetState).toHaveBeenCalledOnce())
    expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body)).op).toMatchObject({ placementIds: ['p3'], respectPinned: false })
    fireEvent.pointerEnter(seam3)
    fireEvent.click(await screen.findByTitle('删除上方所有片段'))
    await waitFor(() => expect(onSetState).toHaveBeenCalledTimes(2))
    expect(JSON.parse(String(fetchMock.mock.calls[3]?.[1]?.body)).op).toMatchObject({ placementIds: ['outer'], respectPinned: false })
  })

  it('keeps a single continuation clickable when no child is active', () => {
    const fx = makeCompressedDeleteFixture()
    const continuations = {
      parentId: 'p3',
      activeIndex: -1,
      total: 1,
      items: [{ id: 'side', nodeId: 'n-side', tipPlacementId: 'tip', title: 'other' }],
    }
    renderContextFlow(fx.chain, vi.fn(), { state: { ...fx.state, continuations } })
    const tab = screen.getByRole('tab', { name: /other/ })
    expect(tab.getAttribute('aria-selected')).toBe('false')
    expect(tab.hasAttribute('disabled')).toBe(false)
  })
})

describe('Streaming handoff without blank frames', () => {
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
      data: {
        status: open ? 'running' : 'settled', turn: 2, step: 1, time: 0,
        blocks: [{ kind: 'text', text: '最新回复' }],
      },
    } as ChatNode
    return {
      ...makeEmptySnapshot(),
      order: [user.key, assistant.key],
      locations: { getTurn: () => [user.key, assistant.key], getStep: () => [assistant.key] },
      nodes: {
        ...makeEmptySnapshot().nodes,
        get: (key: string) => (key === user.key ? user : key === assistant.key ? assistant : undefined),
        values: () => [user, assistant],
      },
      timeline: { turnOrder: [2], turns: new Map([[2, turn]]) },
    } as ChatSnapshot
  }
  const chain = [makeChainNode({ origin: { turn: 1, messageId: 'old-user' } })]
  const liveKeys = (items: readonly ReconciledFlowItem[]) =>
    items.flatMap((item) => (item.kind === 'live-native' ? [item.chatNodeKey] : []))

  it('keeps new user and assistant nodes while the server projection is still idle', () => {
    expect(liveKeys(reconcileContextFlowItems({
      chain, chatSnapshot: streamingSnapshot(true), running: true, runningState: 'idle', activeRunningTurn: null,
    }))).toEqual(['user:2', 'asst:2:1'])
  })

  it('never attaches foreign streams, including when a settling hint is present', () => {
    expect(liveKeys(reconcileContextFlowItems({
      chain, chatSnapshot: streamingSnapshot(true), running: true, runningState: 'foreign', activeRunningTurn: null, settlingTurn: 2,
    }))).toEqual([])
  })

  it('does not revive a known foreign closed turn from an idle projection', () => {
    expect(liveKeys(reconcileContextFlowItems({
      chain, chatSnapshot: streamingSnapshot(false), running: true, runningState: 'idle', activeRunningTurn: null,
    }))).toEqual([])
  })

  it('retains the closed reply until its committed chain takes over without duplicate nodes', () => {
    const snapshot = streamingSnapshot(false)
    const before = reconcileContextFlowItems({
      chain, chatSnapshot: snapshot, running: false, runningState: 'idle', activeRunningTurn: null, settlingTurn: 2,
    })
    expect(liveKeys(before)).toEqual(['user:2', 'asst:2:1'])
    const committed = [
      ...chain,
      makeChainNode({ placementId: 'u2', nodeId: 'u2', origin: { turn: 2, messageId: 'msg-u2' } }),
      makeChainNode({ placementId: 'a2', nodeId: 'a2', kind: 'assistant', origin: { turn: 2, step: 1 }, body: { text: '最新回复' } }),
    ]
    const after = reconcileContextFlowItems({
      chain: committed, chatSnapshot: snapshot, running: false, runningState: 'idle', activeRunningTurn: null, settlingTurn: 2,
    })
    expect(liveKeys(after)).toEqual([])
    expect(after.filter((item) => item.kind === 'committed')).toHaveLength(3)
  })

  function hookState(revision = 5, cursorId = 'main', runningState: 'active' | 'idle' | 'foreign' = 'active'): WorkspaceViewState {
    return {
      ...makeWorkspaceState(chain, revision, { sessionId: 'sess-p4' }),
      rawProjection: {
        revision, cursorId, ownedMessageIds: [], clonedInputMessageIds: [], ownedCallIds: [], ownedTurnSteps: [],
        runningState, activeRunningTurn: runningState === 'active' ? 2 : null,
      },
    }
  }

  it('refreshes immediately on start and retains settling until a newer revision arrives', async () => {
    let response = hookState()
    const fetchMock = vi.fn(async () => jsonResponse(response))
    vi.stubGlobal('fetch', fetchMock)
    const { result, rerender } = renderHook(
      ({ running }) => useContextState({ sessionId: 'sess-p4', running, latestTurn: 2 }),
      { initialProps: { running: false } },
    )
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
    const { result, rerender } = renderHook(
      ({ running }) => useContextState({ sessionId: isolatedId, running, latestTurn: 2 }),
      { initialProps: { running: true } },
    )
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
