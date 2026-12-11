// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'

import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { makeTranslate } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import type { ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import type { ContextFlowProps } from '../../src/client/context-os/ContextFlow.tsx'
import { ContextFlow } from '../../src/client/context-os/ContextFlow.tsx'
import type { ChainNodeView, WorkspaceViewState } from '../../src/client/context-os/types.ts'
import { zh } from './fixtures/locale.ts'

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

function node(id: string): ChainNodeView {
  return { placementId: id, nodeId: `n-${id}`, kind: 'note', title: id, pinned: false, omitted: false, updatedAt: 1, estimatedTokens: 1, body: { text: id } }
}

function fixture(emptyFold = false) {
  const fold: ChainNodeView = { ...node('outer'), placementId: undefined, kind: 'summary', foldId: 'outer' }
  const chain = [fold, node('p3')]
  const graph = {
    id: 'g', title: 'test', revision: 5,
    activeCursor: { kind: 'placement' as const, placementId: 'p3' },
    placements: {
      p1: { id: 'p1', nodeId: 'n-p1', parentId: null },
      p2: { id: 'p2', nodeId: 'n-p2', parentId: 'p1' },
      omitted: { id: 'omitted', nodeId: 'n-omitted', parentId: 'p2', omitted: true },
      p3: { id: 'p3', nodeId: 'n-p3', parentId: 'omitted' },
      external: { id: 'external', nodeId: 'n-external', parentId: 'p1' },
    },
    nodes: { 'n-p1': { pinned: false }, 'n-p2': { children: ['pinned-child'] }, 'pinned-child': { pinned: true }, 'n-p3': {} },
    folds: {
      outer: { sources: emptyFold ? [] : [{ placementId: 'p2' }, { placementId: 'omitted' }, { placementId: 'external' }, { placementId: 'missing' }], childFoldIds: emptyFold ? [] : ['inner'] },
      inner: { sources: [{ placementId: 'p1' }, { placementId: 'p2' }], childFoldIds: ['deep'] },
      deep: { sources: [{ placementId: 'p1' }] },
    },
  }
  const state: WorkspaceViewState = { sessionId: 'delete', exists: true, revision: 5, workspaceDir: '/tmp', graph, chain, slices: [], allNodes: [], undoRedo: { canUndo: false, canRedo: false }, traceCount: 0 }
  const snapshot = { nodes: { get: () => undefined, values: () => [] }, navigation: { items: () => [] }, timeline: { turnOrder: [], turns: new Map() } } as never as ChatSnapshot
  const setState = vi.fn()
  const props: ContextFlowProps = {
    entries: [], pendingInputs: [], lastInputTurn: undefined, deferCollapse: false, cwd: '/tmp', openFile: vi.fn(), inspectCall: undefined, forkAt: vi.fn(), loadImage: vi.fn() as never,
    useSession: ((select: (value: { running: boolean }) => unknown) => select({ running: false })) as never,
    useChat: ((select: (value: ChatSnapshot) => unknown) => select(snapshot)) as never,
    useChatNode: ((_key: string, select?: (value: undefined) => unknown) => select?.(undefined)) as never,
    useChatNodeBottom: (() => false) as never, useChatNodeProcess: (() => undefined) as never, useChatGroup: (() => undefined) as never,
    usePresentation: (() => false) as never, useConnectionState: (() => 'connected') as never, useStore: (() => false) as never,
    actions: { setTurnProcessOpen: vi.fn() } as never, renderSlot: (() => null) as never, renderFactorySlot: (() => null) as never,
    useGroupAction: (() => ({ current: null })) as never, useGroupHeaderAction: vi.fn() as never, t: makeTranslate(zh, commonZh),
    contextOs: { active: true, sessionId: 'delete', state, reconciledItems: chain.map((item, topIndex) => ({ kind: 'committed' as const, occurrenceKey: `item-${topIndex}`, topIndex, node: item })), turnByOccurrenceKey: new Map(), error: null, loading: false, preferredMode: 'context', setPreferredMode: vi.fn(), setState, refresh: vi.fn().mockResolvedValue(state), pendingScrollPlacementId: null, clearPendingScroll: vi.fn() },
  }
  return { props, state, setState }
}

async function selectDelete(container: HTMLElement): Promise<void> {
  fireEvent.click(container.querySelector('[data-fold-id="outer"]')!)
  fireEvent.click(container.querySelector('[data-placement-id="p3"]')!, { shiftKey: true })
  fireEvent.click(container.querySelector('[data-temp-selection-rail="true"] button')!)
  fireEvent.click(await screen.findByRole('menuitem', { name: /删除/ }))
}

function json(body: unknown, status = 200): Response { return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }) }

it('expands nested folds into ordered unique live sources and counts current recursive pins', async () => {
  const { props, state, setState } = fixture()
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('plan-remove')
    ? json({ ok: true, plan: { baseRevision: 5, placementIds: ['p1', 'p2', 'p3'], removablePlacementIds: ['p1', 'p3'], skippedPinnedPlacementIds: ['p2'], crossesBranchPoint: false, branchPointPlacementIds: [], affectedExternalBranches: 0, affectedFoldIds: ['outer'] } })
    : json({ ok: true, state }))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<ContextFlow {...props} />)
  await selectDelete(container)
  await waitFor(() => expect(setState).toHaveBeenCalledOnce())
  expect(JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body))).toMatchObject({ placementIds: ['p1', 'p2', 'p3'], respectPinned: true })
  expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ op: { type: 'placement.removeRange', placementIds: ['p1', 'p2', 'p3'], respectPinned: true, crossBranchStrategy: 'forceDelete' }, expectedRevision: 5 })
  expect(screen.getByText('已删除 2 项，跳过 1 项已钉住保护片段')).toBeTruthy()
})

it('shows plan 400 validation errors and keeps selection without sending a delete mutation', async () => {
  const { props, setState } = fixture()
  const fetchMock = vi.fn(async () => json({ error: '删除范围不连续，请重新选择', code: 'INVALID_RANGE' }, 400))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<ContextFlow {...props} />)
  await selectDelete(container)
  expect(await screen.findByText('删除范围不连续，请重新选择')).toBeTruthy()
  expect(fetchMock).toHaveBeenCalledOnce()
  expect(setState).not.toHaveBeenCalled()
  expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeTruthy()
})

it('reports a fold without live sources and does not delete the other selected placement', async () => {
  const { props } = fixture(true)
  const fetchMock = vi.fn()
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<ContextFlow {...props} />)
  await selectDelete(container)
  expect(await screen.findByText(/没有当前分支中可删除的存活原文/)).toBeTruthy()
  expect(fetchMock).not.toHaveBeenCalled()
})

it('uses requireConfirm fallback only when the planning route returns 404', async () => {
  const { props, state, setState } = fixture()
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => String(input).includes('plan-remove') ? json({}, 404) : json({ ok: true, state }))
  vi.stubGlobal('fetch', fetchMock)
  const { container } = render(<ContextFlow {...props} />)
  await selectDelete(container)
  await waitFor(() => expect(setState).toHaveBeenCalledOnce())
  expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toMatchObject({ op: { crossBranchStrategy: 'requireConfirm', placementIds: ['p1', 'p2', 'p3'] } })
})
