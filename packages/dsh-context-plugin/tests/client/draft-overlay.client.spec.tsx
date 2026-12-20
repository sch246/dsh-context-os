// @vitest-environment jsdom
import { createRef, useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { testHostKit } from './fixtures/host.tsx'
import {
  createFlowSlotProps,
  makeChainNode,
  makeEmptySnapshot,
  makeWorkspaceState,
  mockReducedMotion,
} from './fixtures/context-flow.tsx'
import { ContextOsChatExtensionWrapper } from '../../src/client/context-os/ContextOsChatExtension.tsx'
import * as stateModule from '../../src/client/context-os/useContextState.ts'
import * as apiModule from '../../src/client/context-os/api.ts'
import type { ChainNodeView, SiblingOption, WorkspaceViewState } from '../../src/client/context-os/types.ts'

afterEach(() => {
  cleanup()
  apiModule.clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

function makeNode(overrides: Partial<ChainNodeView> & { placementId?: string; nodeId: string; kind: ChainNodeView['kind'] }): ChainNodeView {
  return makeChainNode({
    title: overrides.title ?? overrides.nodeId,
    body: overrides.body ?? { text: overrides.title ?? overrides.nodeId },
    ...overrides,
  })
}

function makeState(chain: readonly ChainNodeView[], revision = 1, sessionId = 'sess-draft-overlay'): WorkspaceViewState {
  return makeWorkspaceState(chain, revision, { sessionId })
}

function makeSiblings(parentId: string | null, items: readonly SiblingOption[], activeIndex = 0): ChainNodeView['siblings'] {
  return { parentId, activeIndex, total: items.length, items }
}

function makeTwoBranchStates(rootText = '共享前缀原文') {
  const mkSiblings = (activeIndex: number) => makeSiblings('p1', [
    { id: 'p2a', nodeId: 'n2a', title: '分支A', tipPlacementId: 'p2a' },
    { id: 'p2b', nodeId: 'n2b', title: '分支B', tipPlacementId: 'p2b' },
  ], activeIndex)
  const sharedRoot = makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '共享前缀', body: { text: rootText } })
  const stateBranchA = makeState([
    sharedRoot,
    makeNode({ placementId: 'p2a', nodeId: 'n2a', kind: 'user', title: '分支A内容', body: { text: '分支A内容' }, siblings: mkSiblings(0) }),
  ], 1)
  const stateBranchB = makeState([
    sharedRoot,
    makeNode({ placementId: 'p2b', nodeId: 'n2b', kind: 'user', title: '分支B内容', body: { text: '分支B内容' }, siblings: mkSiblings(1) }),
  ], 2)
  return { stateBranchA, stateBranchB }
}

function renderIntegratedWorkspace(initialState: WorkspaceViewState) {
  mockReducedMotion(true)
  const scrollContainerRef = createRef<HTMLDivElement>()
  const flowColumnRef = createRef<HTMLDivElement>()
  const flowProps = createFlowSlotProps({ running: false })

  let externalSetState: ((next: WorkspaceViewState) => void) | null = null

  function Harness(): ReactElement {
    const [wsState, setWsState] = useState<WorkspaceViewState>(initialState)
    externalSetState = setWsState

    vi.spyOn(stateModule, 'useContextState').mockReturnValue({
      available: true, loading: false, error: null, state: wsState,
      effectiveMode: 'context', preferredMode: 'context',
      setPreferredMode: vi.fn(), setState: setWsState, refresh: vi.fn(),
      loadDetail: vi.fn(), loadAll: vi.fn(), loadPage: vi.fn(), navigate: vi.fn(),
      jumping: false, pendingScrollPlacementId: null, clearPendingScroll: vi.fn(), settlingTurn: null,
    } as never)

    const wrapperInput = {
      sessionId: wsState.sessionId, running: false, blank: false,
      sessionRow: undefined, agentPreset: undefined,
      chatSnapshot: makeEmptySnapshot(), entries: [], order: [], turnNavigationItems: [],
    } as never

    return (
      <ContextOsChatExtensionWrapper input={wrapperInput} hostKit={testHostKit}>
        {(override) => (
          <div ref={scrollContainerRef} data-conversation-scroll="true">
            {override?.renderNavigator?.({
              items: [], activeTurn: null, busyTurn: null, scrollContainerRef, flowColumnRef, onNavigate: vi.fn(),
            })}
            <div ref={flowColumnRef}>{override?.renderFlow?.(flowProps, testHostKit)}</div>
          </div>
        )}
      </ContextOsChatExtensionWrapper>
    )
  }

  const utils = render(<Harness />)
  return {
    ...utils,
    setWorkspaceState: (next: WorkspaceViewState) => { act(() => { externalSetState?.(next) }) },
  }
}

async function openSelectionCompression(container: HTMLElement): Promise<void> {
  const selTrigger = await waitFor(() => {
    const btn = container.querySelector<HTMLButtonElement>('[data-temp-selection-rail="true"] button')
    expect(btn).toBeTruthy()
    return btn!
  })
  fireEvent.click(selTrigger)
  fireEvent.click(await screen.findByRole('menuitem', { name: /压缩/ }))
}

async function openSeamInsert(seam: HTMLElement): Promise<void> {
  fireEvent.pointerEnter(seam)
  const btn = await waitFor(() => {
    const el = seam.querySelector<HTMLButtonElement>('button[title="插入用户消息"]')
    expect(el).toBeTruthy()
    return el!
  })
  fireEvent.click(btn)
}

describe('Unified DraftOverlay: insertion/compression previews & dirty draft guards', () => {
  it('syncs draft user insertion on right rail (top-level & group seam) and removes it on cancel', async () => {
    const groupNode = makeNode({
      placementId: 'p-grp', nodeId: 'n-grp', kind: 'container', title: '工作组',
      children: [makeNode({ nodeId: 'n-child-u1', slotId: 'slot-u1', kind: 'user', title: '组内用户1', body: { text: '组内用户1' } })],
    })
    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '用户一' }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '助手一' }),
      groupNode,
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '用户二' }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeNull()

    await openSeamInsert(container.querySelector<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')!)
    await waitFor(() => expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeTruthy())
    expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeNull()

    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-insertion] button[title*="取消"]')!)
    await waitFor(() => expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeNull())

    // Group seam insertion also adds and clears a draft bar
    fireEvent.click(screen.getByRole('button', { name: /工作组/ }))
    await waitFor(() => expect(container.querySelector('[data-seam-scope^="container:"][data-seam-index="0"]')).toBeTruthy())
    await openSeamInsert(container.querySelector<HTMLElement>('[data-seam-scope^="container:"][data-seam-index="0"]')!)
    await waitFor(() => expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeTruthy())

    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-insertion] button[title*="取消"]')!)
    await waitFor(() => expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeNull())
  })

  it('folds and expands CompressionPreview source bars on right rail', async () => {
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1, branchImpact: { kind: 'none', affectedBranchCount: 0 },
      frozenIndices: [0, 1, 2], frozenCount: 3, retainedCount: 0, warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一' }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一' }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二' }),
      makeNode({ placementId: 'p4', nodeId: 'n4', kind: 'user', title: '问题三' }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    const initialBars = container.querySelectorAll('[data-rail-bar]').length
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p3"]')!, { shiftKey: true })
    await openSelectionCompression(container)

    await waitFor(() => {
      expect(container.querySelector('[data-compression-preview="true"]')).toBeTruthy()
      expect(container.querySelectorAll('[data-rail-bar]').length).toBeLessThan(initialBars)
    })

    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-compression-preview-sources="true"] button')!
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggleBtn)
    await waitFor(() => {
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(initialBars)
    })
  })

  it('shows draft fork dots for middle/end compression and downstream truncation preview on 2x2 action hover', async () => {
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    const previewSpy = vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1, branchImpact: { kind: 'middle', affectedBranchCount: 2 },
      frozenIndices: [0, 1], frozenCount: 2, retainedCount: 0, warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一' }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一' }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二' }),
    ])

    const { container, unmount } = renderIntegratedWorkspace(state)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    await waitFor(() => expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeNull())

    // branchImpact.kind === 'end': draft dot appears only on hovering "分支后压缩"
    previewSpy.mockResolvedValue({
      revision: 1, branchImpact: { kind: 'end', affectedBranchCount: 2 },
      frozenIndices: [0, 1], frozenCount: 2, retainedCount: 0, warnings: [],
    })
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    const branchCompressBtn = await screen.findByRole('button', { name: '分支后压缩' })
    expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeNull()
    fireEvent.mouseEnter(branchCompressBtn.parentElement!)
    await waitFor(() => expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy())
    fireEvent.mouseLeave(branchCompressBtn.parentElement!)
    await waitFor(() => expect(container.querySelector('[data-draft-branch-dot="true"]')).toBeNull())
    unmount()

    // Nested 2x2 hover previews: branch dims downstream, cloneBranch keeps dot without dimming, replaceSubtree dims without dot
    const existingForkSiblings = makeSiblings('p1', [
      { id: 'p2', nodeId: 'n2', title: '原分支2', tipPlacementId: 'p3' },
      { id: 'p2b', nodeId: 'n2b', title: '兄弟分支2', tipPlacementId: 'p2b' },
    ], 0)
    const nestedState = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '顶层用户1' }),
      makeNode({
        placementId: 'p2', nodeId: 'n2', kind: 'container', title: '测试组', siblings: existingForkSiblings,
        children: [
          makeNode({ nodeId: 'n-c0', slotId: 's0', kind: 'user', title: '子用户0' }),
          makeNode({ nodeId: 'n-c1', slotId: 's1', kind: 'user', title: '子用户1' }),
        ],
      }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '顶层用户3' }),
    ])
    const { container: c2 } = renderIntegratedWorkspace(nestedState)
    fireEvent.click(screen.getByRole('button', { name: /测试组/ }))
    const child0Block = await waitFor(() => {
      const el = c2.querySelector<HTMLElement>('[data-context-node="n-c0"]')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.click(child0Block.querySelector<HTMLButtonElement>('button[aria-label="编辑"]')!)
    const branchBtn = await screen.findByRole('button', { name: /分支生成/ })

    fireEvent.mouseEnter(branchBtn)
    await waitFor(() => {
      expect(c2.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy()
      expect(c2.querySelector('[data-context-node="n-c1"]')?.getAttribute('data-truncate-preview')).toBe('true')
      expect(c2.querySelector('[data-placement-id="p3"]')?.getAttribute('data-truncate-preview')).toBe('true')
      expect(c2.querySelector('[data-placement-id="p1"]')?.getAttribute('data-truncate-preview')).toBeNull()
    })

    fireEvent.contextMenu(branchBtn)
    fireEvent.mouseEnter(await screen.findByRole('menuitem', { name: /复制并分支/ }))
    await waitFor(() => {
      expect(c2.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy()
      expect(c2.querySelector('[data-truncate-preview="true"]')).toBeNull()
    })

    fireEvent.contextMenu(screen.getByRole('button', { name: /保存/ }))
    const regenItem = await screen.findByRole('menuitem', { name: /重新生成/ })
    fireEvent.mouseEnter(regenItem)
    await waitFor(() => {
      expect(c2.querySelector('[data-draft-branch-dot="true"]')).toBeNull()
      expect(c2.querySelector('[data-placement-id="p3"]')?.getAttribute('data-truncate-preview')).toBe('true')
    })

    fireEvent.mouseLeave(regenItem)
    await waitFor(() => expect(c2.querySelector('[data-truncate-preview="true"]')).toBeNull())
  })

  it('dismisses clean draft fork locally without RPC and guards dirty draft fork with confirm', async () => {
    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp')
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1, branchImpact: { kind: 'middle', affectedBranchCount: 2 },
      frozenIndices: [0, 1], frozenCount: 2, retainedCount: 0, warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一' }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一' }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二' }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)

    const flowOriginalDot = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>('[data-inline-branch-row="true"] [data-original-branch-dot="true"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(flowOriginalDot)
    await waitFor(() => expect(container.querySelector('[data-compression-preview="true"]')).toBeNull())
    expect(applyOpSpy).not.toHaveBeenCalled()
    expect(confirmSpy).not.toHaveBeenCalled()

    // Dirty draft -> confirm guards dismissal, still zero cursor.set RPC
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    const railOriginalDot = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>('[data-accordion-rail="true"] [data-rail-original-branch-dot="true"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '手写摘要内容' } })

    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(railOriginalDot)
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-compression-preview="true"]')).toBeTruthy()

    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(railOriginalDot)
    await waitFor(() => expect(container.querySelector('[data-compression-preview="true"]')).toBeNull())
    expect(applyOpSpy).not.toHaveBeenCalled()
  })

  it('silently discards clean drafts on branch switch and guards dirty drafts with confirm', async () => {
    const { stateBranchA, stateBranchB } = makeTwoBranchStates()
    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp').mockImplementation(async (_sid, op) => {
      const targetTip = (op as { cursor?: { placementId?: string } }).cursor?.placementId
      return { ok: true, state: targetTip === 'p2b' ? stateBranchB : stateBranchA } as never
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const { container } = renderIntegratedWorkspace(stateBranchA)

    // Clean edit on shared node p1 -> switch to Branch B silently without leaking edit state
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    await screen.findByRole('button', { name: /分支生成/ })
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!)
    await waitFor(() => expect(screen.getByText('分支B内容')).toBeTruthy())
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(applyOpSpy.mock.calls[0]![1]).toEqual({ type: 'cursor.set', cursor: { kind: 'placement', placementId: 'p2b' } })
    expect(container.querySelector('[data-placement-id="p1"] textarea')).toBeNull()

    // Dirty edit on shared node p1 -> cancel keeps draft, confirm switches to Branch A
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    const textarea = await waitFor(() => {
      const ta = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(ta).toBeTruthy()
      return ta!
    })
    fireEvent.change(textarea, { target: { value: '已修改的脏草稿内容' } })
    const flowBranchADot = container.querySelector<HTMLButtonElement>('[data-inline-branch-row="true"] button[title*="分支A"]')!

    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(flowBranchADot)
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(applyOpSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')?.value).toBe('已修改的脏草稿内容')

    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(flowBranchADot)
    await waitFor(() => expect(screen.getByText('分支A内容')).toBeTruthy())
    expect(container.querySelector('[data-placement-id="p1"] textarea')).toBeNull()

    // Empty seam insertion draft -> branch switch is silent
    await openSeamInsert(container.querySelector<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')!)
    await waitFor(() => expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeTruthy())
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!)
    await waitFor(() => {
      expect(screen.getByText('分支B内容')).toBeTruthy()
      expect(container.querySelector('[data-rail-draft-bar="true"]')).toBeNull()
    })
    expect(confirmSpy).toHaveBeenCalledTimes(2)
  })

  it('treats reverted edits and whitespace-cleared new drafts as clean on branch switch and auto-generate', async () => {
    const { stateBranchA, stateBranchB } = makeTwoBranchStates('原始正文')
    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp').mockImplementation(async (_sid, op) => {
      const targetTip = (op as { cursor?: { placementId?: string } }).cursor?.placementId
      return { ok: true, state: targetTip === 'p2b' ? stateBranchB : stateBranchA } as never
    })
    const genDraftSpy = vi.spyOn(apiModule, 'generateDraft').mockResolvedValue({ text: JSON.stringify({ text: 'AI生成正文' }) })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const { container } = renderIntegratedWorkspace(stateBranchA)
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    const ta = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(ta, { target: { value: '临时改动一下' } })
    fireEvent.change(ta, { target: { value: '原始正文' } })
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => expect(ta.value).toBe('AI生成正文'))
    expect(genDraftSpy).toHaveBeenCalledTimes(1)
    expect(confirmSpy).not.toHaveBeenCalled()

    // Revert back to original -> branch switch skips confirm
    fireEvent.change(ta, { target: { value: '原始正文' } })
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!)
    await waitFor(() => expect(screen.getByText('分支B内容')).toBeTruthy())
    expect(confirmSpy).not.toHaveBeenCalled()

    // Cleared new seam insertion -> branch switch skips confirm
    await openSeamInsert(container.querySelector<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')!)
    const insTa = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-insertion] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(insTa, { target: { value: '写了一半' } })
    fireEvent.change(insTa, { target: { value: '   ' } })
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支A"]')!)
    await waitFor(() => expect(screen.getByText('分支A内容')).toBeTruthy())
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(applyOpSpy).toHaveBeenCalledTimes(2)
  })

  it('guards auto-generate overwrite with confirm on modified drafts (block, summary, compression) and skips when empty', async () => {
    const genDraftSpy = vi.spyOn(apiModule, 'generateDraft').mockResolvedValue({ text: JSON.stringify({ text: '模型覆盖后的正文' }) })
    const summaryStreamSpy = vi.spyOn(apiModule, 'requestContextualSummary').mockResolvedValue({
      suggestedTitle: 'AI标题', summaryText: 'AI摘要正文',
    } as never)
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1, branchImpact: { kind: 'none', affectedBranchCount: 0 },
      frozenIndices: [0, 1], frozenCount: 2, retainedCount: 0, warnings: [],
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const compressedGroup = makeNode({
      placementId: 'p-comp', nodeId: 'n-comp', kind: 'container', title: '压缩组',
      compression: { summarySlotId: 'slot-sum', frozenSlotIds: ['slot-f1'] },
      children: [
        makeNode({ nodeId: 'n-sum', slotId: 'slot-sum', kind: 'context', title: '压缩组', body: { text: '原摘要正文' }, messageRole: 'developer' }),
        makeNode({ nodeId: 'n-f1', slotId: 'slot-f1', kind: 'user', title: '被压缩原文', body: { text: '被压缩原文' } }),
      ],
    })
    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一', body: { text: '原始问题' } }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一', body: { text: '原始回答' } }),
      compressedGroup,
    ])

    const { container } = renderIntegratedWorkspace(state)

    // 1) Block edit
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    const p1Ta = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(p1Ta, { target: { value: '手动精修内容' } })
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    expect(genDraftSpy).not.toHaveBeenCalled()
    expect(p1Ta.value).toBe('手动精修内容')

    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => expect(p1Ta.value).toBe('模型覆盖后的正文'))

    genDraftSpy.mockResolvedValueOnce({ text: JSON.stringify({ text: '清空后重新生成' }) })
    fireEvent.change(p1Ta, { target: { value: '   ' } })
    const beforeEmptyBlock = confirmSpy.mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => expect(p1Ta.value).toBe('清空后重新生成'))
    expect(confirmSpy).toHaveBeenCalledTimes(beforeEmptyBlock)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 2) Existing compressed group summary
    genDraftSpy.mockResolvedValue({ text: '新压缩摘要正文' })
    fireEvent.click(screen.getByRole('button', { name: /压缩组/ }))
    const summaryEditBtn = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>('[data-context-node="n-sum"] button[aria-label="编辑摘要"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.click(summaryEditBtn)
    const sumTa = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-context-node="n-sum"] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(screen.getByLabelText('摘要生成要求'), { target: { value: '突出结论' } })
    fireEvent.change(sumTa, { target: { value: '手动改写的摘要' } })
    confirmSpy.mockReturnValueOnce(false)
    const sumGenBtn = screen.getAllByRole('button', { name: '自动生成' })[0]!
    fireEvent.click(sumGenBtn)
    expect(sumTa.value).toBe('手动改写的摘要')

    fireEvent.change(sumTa, { target: { value: '' } })
    const beforeEmptySum = confirmSpy.mock.calls.length
    fireEvent.click(sumGenBtn)
    await waitFor(() => expect(sumTa.value).toBe('新压缩摘要正文'))
    expect(confirmSpy).toHaveBeenCalledTimes(beforeEmptySum)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 3) New compression editor (InlineCompressEditor)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    const compBodyTa = await screen.findByLabelText('摘要正文') as HTMLTextAreaElement
    const compGenBtn = await waitFor(() => {
      const btn = screen.getByRole('button', { name: '自动生成' }) as HTMLButtonElement
      expect(btn.disabled).toBe(false)
      return btn
    })

    fireEvent.change(compBodyTa, { target: { value: '手写压缩摘要' } })
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(compGenBtn)
    expect(summaryStreamSpy).not.toHaveBeenCalled()

    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(compGenBtn)
    await waitFor(() => expect(compBodyTa.value).toBe('AI摘要正文'))

    fireEvent.change(screen.getByLabelText('摘要标题'), { target: { value: '' } })
    fireEvent.change(compBodyTa, { target: { value: '' } })
    const beforeEmptyComp = confirmSpy.mock.calls.length
    fireEvent.click(compGenBtn)
    await waitFor(() => expect(summaryStreamSpy).toHaveBeenCalledTimes(2))
    expect(confirmSpy).toHaveBeenCalledTimes(beforeEmptyComp)
  })
})
