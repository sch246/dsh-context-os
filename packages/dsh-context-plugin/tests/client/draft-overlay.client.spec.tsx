// @vitest-environment jsdom
import { createRef, useState, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { makeTranslate, zh } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import { testHostKit, TurnTailNodeView } from './fixtures/host.tsx'
import { ContextOsChatExtensionWrapper } from '../../src/client/context-os/ContextOsChatExtension.tsx'
import * as stateModule from '../../src/client/context-os/useContextState.ts'
import * as apiModule from '../../src/client/context-os/api.ts'
import type { ChatFlowSlotProps, ChatNode, ChatNodeViewProps, ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import type { ChainNodeView, SiblingOption, WorkspaceViewState } from '../../src/client/context-os/types.ts'

afterEach(() => {
  cleanup()
  apiModule.clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const t: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)

function mockReducedMotion(matches = true): void {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)' ? matches : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    })),
  })
}

function makeNode(overrides: Partial<ChainNodeView> & { placementId?: string; nodeId: string; kind: ChainNodeView['kind'] }): ChainNodeView {
  return {
    title: overrides.title ?? overrides.nodeId,
    pinned: overrides.pinned ?? false,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 20,
    body: overrides.body ?? { text: overrides.title ?? overrides.nodeId },
    ...overrides,
  }
}

function makeState(
  chain: readonly ChainNodeView[],
  revision = 1,
  sessionId = 'sess-draft-overlay',
): WorkspaceViewState {
  const tipId = chain.at(-1)?.placementId
  return {
    sessionId,
    exists: true,
    revision,
    capabilities: { editable: true, branchable: true, driver: 'native', initialized: true },
    workspaceDir: '/tmp/ws',
    activeCursor: tipId ? { kind: 'placement', placementId: tipId } : { kind: 'empty' },
    graph: {
      id: 'g1',
      title: 'Test',
      revision,
      activeCursor: tipId ? { kind: 'placement', placementId: tipId } : { kind: 'empty' },
      placements: {},
    },
    chain,
    slices: [],
    allNodes: [],
    undoRedo: { canUndo: false, canRedo: false },
    traceCount: 0,
  }
}

function makeSiblings(parentId: string | null, items: readonly SiblingOption[], activeIndex = 0): ChainNodeView['siblings'] {
  return {
    parentId,
    activeIndex,
    total: items.length,
    items,
  }
}

function createFlowSlotProps(running = false): ChatFlowSlotProps {
  const emptySnapshot = {
    order: [],
    nodes: { get: () => undefined, values: () => [] },
    navigation: { items: () => [] },
    timeline: { turnOrder: [], turns: new Map() },
  } as unknown as ChatSnapshot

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
    return <div data-testid={`slot-${opts?.entryKey ?? 'unknown'}`}>Slot</div>
  }) as unknown as ChatFlowSlotProps['renderSlot']

  const renderFactorySlot: ChatFlowSlotProps['renderFactorySlot'] = ((_slot: string, ownerProps: { content?: { text?: string } }) => (
    <div data-testid="user-bubble">{ownerProps.content?.text ?? ''}</div>
  )) as unknown as ChatFlowSlotProps['renderFactorySlot']

  return {
    entries: [],
    pendingInputs: [],
    lastInputTurn: undefined,
    deferCollapse: false,
    cwd: '/tmp/ws',
    openFile: vi.fn(),
    inspectCall: undefined,
    forkAt: vi.fn(),
    loadImage: vi.fn() as never,
    useSession: ((sel: (s: { running: boolean }) => unknown) => sel({ running })) as never,
    useChat: ((sel: (s: ChatSnapshot) => unknown) => sel(emptySnapshot)) as never,
    useChatNode: ((_key: string, sel?: (n: ChatNode | undefined) => unknown) => (sel ? sel(undefined) : undefined)) as never,
    useChatNodeBottom: (() => false) as never,
    useChatNodeProcess: (() => undefined) as never,
    useChatGroup: (() => undefined) as never,
    usePresentation: (() => false) as never,
    useConnectionState: (() => 'connected') as never,
    useStore: (() => false) as never,
    actions: { setTurnProcessOpen: vi.fn() } as never,
    renderSlot,
    renderFactorySlot,
    useGroupAction: (() => ({ current: null })) as never,
    useGroupHeaderAction: vi.fn() as never,
    t,
  }
}

function renderIntegratedWorkspace(initialState: WorkspaceViewState) {
  mockReducedMotion(true)
  const scrollContainerRef = createRef<HTMLDivElement>()
  const flowColumnRef = createRef<HTMLDivElement>()
  const flowProps = createFlowSlotProps(false)

  let externalSetState: ((next: WorkspaceViewState) => void) | null = null

  function Harness(): ReactElement {
    const [wsState, setWsState] = useState<WorkspaceViewState>(initialState)
    externalSetState = setWsState

    vi.spyOn(stateModule, 'useContextState').mockReturnValue({
      available: true,
      loading: false,
      error: null,
      state: wsState,
      effectiveMode: 'context',
      preferredMode: 'context',
      setPreferredMode: vi.fn(),
      setState: setWsState,
      refresh: vi.fn(),
      loadDetail: vi.fn(),
      loadAll: vi.fn(),
      loadPage: vi.fn(),
      navigate: vi.fn(),
      jumping: false,
      pendingScrollPlacementId: null,
      clearPendingScroll: vi.fn(),
      settlingTurn: null,
    } as never)

    const snapshot = {
      order: [],
      nodes: { values: () => [], get: () => undefined },
      timeline: { turnOrder: [], turns: new Map() },
      navigation: { items: () => [] },
    }
    const wrapperInput = {
      sessionId: wsState.sessionId,
      running: false,
      blank: false,
      sessionRow: undefined,
      agentPreset: undefined,
      chatSnapshot: snapshot,
      entries: [],
      order: [],
      turnNavigationItems: [],
    } as never

    return (
      <ContextOsChatExtensionWrapper input={wrapperInput} hostKit={testHostKit}>
        {(override) => (
          <div ref={scrollContainerRef} data-conversation-scroll="true">
            {override?.renderNavigator?.({
              items: [],
              activeTurn: null,
              busyTurn: null,
              scrollContainerRef,
              flowColumnRef,
              onNavigate: vi.fn(),
            })}
            <div ref={flowColumnRef}>
              {override?.renderFlow?.(flowProps, testHostKit)}
            </div>
          </div>
        )}
      </ContextOsChatExtensionWrapper>
    )
  }

  const utils = render(<Harness />)
  return {
    ...utils,
    setWorkspaceState: (next: WorkspaceViewState) => {
      act(() => {
        externalSetState?.(next)
      })
    },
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

describe('Unified DraftOverlay: flow <-> right rail sync, intent previews & dirty draft guard', () => {
  it('1. syncs draft user bar on the right rail during top-level & group seam insertion and removes it on cancel', async () => {
    const groupNode = makeNode({
      placementId: 'p-grp',
      nodeId: 'n-grp',
      kind: 'container',
      title: '工作组',
      children: [
        makeNode({ nodeId: 'n-child-u1', slotId: 'slot-u1', kind: 'user', title: '组内用户1', body: { text: '组内用户1' } }),
      ],
    })
    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '用户一', body: { text: '用户一' } }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '助手一', body: { text: '助手一' } }),
      groupNode,
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '用户二', body: { text: '用户二' } }),
    ])

    const { container } = renderIntegratedWorkspace(state)

    // Initially 2 top-level user bars on right rail, zero draft bars
    expect(container.querySelectorAll('[data-rail-bar]').length).toBe(2)
    expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(0)

    // Trigger top-level seam insert menu on seam 1 (before p2 / after p1)
    const seams = container.querySelectorAll<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')
    expect(seams.length).toBeGreaterThan(0)
    fireEvent.pointerEnter(seams[0]!)
    const insertBtn = await waitFor(() => {
      const btn = seams[0]!.querySelector<HTMLButtonElement>('button[title="插入用户消息"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.click(insertBtn)

    // Draft user bar appears on the right rail right between p1 and p3
    await waitFor(() => {
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(1)
    })
    const barsWithDraft = Array.from(container.querySelectorAll<HTMLElement>('[data-rail-bar]'))
    expect(barsWithDraft.map((el) => el.dataset.railDraftBar ?? 'real')).toEqual(['real', 'true', 'real'])

    // No spurious draft fork dot during plain idle insertion
    expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)

    // Cancel removes the draft bar smoothly
    const cancelBtn = container.querySelector<HTMLButtonElement>('[data-insertion] button[title*="取消"]')!
    fireEvent.click(cancelBtn)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(0)
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(2)
    })

    // Expand group, insert a user block at group seam 0 -> draft bar appears inside group's topological slot
    const groupToggle = screen.getByRole('button', { name: /工作组/ })
    fireEvent.click(groupToggle)
    await waitFor(() => {
      // Group child user bar becomes visible too (now 3 real bars: p1, child-u1, p3)
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(3)
    })
    const groupSeam0 = container.querySelector<HTMLElement>('[data-seam-scope^="container:"][data-seam-index="0"]')!
    fireEvent.pointerEnter(groupSeam0)
    const groupInsertBtn = await waitFor(() => {
      const btn = groupSeam0.querySelector<HTMLButtonElement>('button[title="插入用户消息"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.click(groupInsertBtn)

    await waitFor(() => {
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(1)
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(4)
    })
    const groupBars = Array.from(container.querySelectorAll<HTMLElement>('[data-rail-bar]'))
    // Order: p1 (real), group draft (true), child-u1 (real), p3 (real)
    expect(groupBars.map((el) => el.dataset.railDraftBar ?? 'real')).toEqual(['real', 'true', 'real', 'real'])

    // Cancel group insertion
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-insertion] button[title*="取消"]')!)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(0)
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(3)
    })
  })

  it('2. collapses and restores original user bars on right rail when CompressionPreview DraftGroup folds/expands', async () => {
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({
      provider: 'mock',
      model: 'mock-1',
    })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1,
      branchImpact: { kind: 'none', affectedBranchCount: 0 },
      frozenIndices: [0, 1, 2],
      frozenCount: 3,
      retainedCount: 0,
      warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一', body: { text: '问题一' } }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一', body: { text: '回答一' } }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二', body: { text: '问题二' } }),
      makeNode({ placementId: 'p4', nodeId: 'n4', kind: 'user', title: '问题三', body: { text: '问题三' } }),
      makeNode({ placementId: 'p5', nodeId: 'n5', kind: 'user', title: '问题四', body: { text: '问题四' } }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    expect(container.querySelectorAll('[data-rail-bar]').length).toBe(4)

    // Select p1..p3 via click + shift-click
    const block1 = container.querySelector<HTMLElement>('[data-placement-id="p1"]')!
    const block3 = container.querySelector<HTMLElement>('[data-placement-id="p3"]')!
    fireEvent.click(block1)
    fireEvent.click(block3, { shiftKey: true })

    // Open compression preview
    await openSelectionCompression(container)

    // DraftGroup defaults to collapsed -> p1 and p3 user bars are hidden on right rail (leaving p4 & p5 = 2 bars)
    await waitFor(() => {
      expect(container.querySelector('[data-compression-preview="true"]')).toBeTruthy()
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(2)
    })

    // Expand preview sources -> p1 and p3 bars smoothly restore on right rail (back to 4 bars)
    const toggleBtn = container.querySelector<HTMLButtonElement>('[data-compression-preview-sources="true"] button')!
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(toggleBtn)
    await waitFor(() => {
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('true')
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(4)
    })

    // Collapse preview sources again -> p1 and p3 hide again (back to 2 bars)
    fireEvent.click(toggleBtn)
    await waitFor(() => {
      expect(toggleBtn.getAttribute('aria-expanded')).toBe('false')
      expect(container.querySelectorAll('[data-rail-bar]').length).toBe(2)
    })
  })

  it('3a. shows draft fork dots for mandatory-branch compression (middle) and hover on "分支后压缩" (end)', async () => {
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({
      provider: 'mock',
      model: 'mock-1',
    })
    const previewSpy = vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1,
      branchImpact: { kind: 'middle', affectedBranchCount: 2 },
      frozenIndices: [0, 1],
      frozenCount: 2,
      retainedCount: 0,
      warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一', body: { text: '问题一' } }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一', body: { text: '回答一' } }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二', body: { text: '问题二' } }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)

    // branchImpact.kind === 'middle' -> mandatory draft branch dot appears immediately in BOTH flow & right rail
    await waitFor(() => {
      const flowDraftDots = container.querySelectorAll('[data-inline-branch-row="true"] [data-draft-branch-dot="true"]')
      const railDraftDots = container.querySelectorAll('[data-accordion-rail="true"] [data-draft-branch-dot="true"]')
      expect(flowDraftDots.length).toBe(1)
      expect(railDraftDots.length).toBe(1)
    })

    // Cancel compression -> dots disappear
    fireEvent.click(screen.getByRole('button', { name: '取消' }))
    await waitFor(() => {
      expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)
    })

    // Now test branchImpact.kind === 'end': NO draft dot initially, appears on hover "分支后压缩", clears on leave
    previewSpy.mockResolvedValue({
      revision: 1,
      branchImpact: { kind: 'end', affectedBranchCount: 2 },
      frozenIndices: [0, 1],
      frozenCount: 2,
      retainedCount: 0,
      warnings: [],
    })
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)

    const branchCompressBtn = await screen.findByRole('button', { name: '分支后压缩' })
    expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)

    fireEvent.mouseEnter(branchCompressBtn.parentElement!)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-inline-branch-row="true"] [data-draft-branch-dot="true"]').length).toBe(1)
      expect(container.querySelectorAll('[data-accordion-rail="true"] [data-draft-branch-dot="true"]').length).toBe(1)
    })

    fireEvent.mouseLeave(branchCompressBtn.parentElement!)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)
    })
  })

  it('3b. shows draft fork dots and downstream truncation dimming on 2x2 hover (top-level & nested group) and cleanly restores on leave', async () => {
    const existingForkSiblings = makeSiblings('p1', [
      { id: 'p2', nodeId: 'n2', title: '原分支2', tipPlacementId: 'p3' },
      { id: 'p2b', nodeId: 'n2b', title: '兄弟分支2', tipPlacementId: 'p2b' },
    ], 0)

    const groupNode = makeNode({
      placementId: 'p2',
      nodeId: 'n2',
      kind: 'container',
      title: '测试组',
      siblings: existingForkSiblings,
      children: [
        makeNode({ nodeId: 'n-c0', slotId: 's0', kind: 'user', title: '子用户0', body: { text: '子用户0' } }),
        makeNode({ nodeId: 'n-c1', slotId: 's1', kind: 'user', title: '子用户1', body: { text: '子用户1' } }),
      ],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '顶层用户1', body: { text: '顶层用户1' } }),
      groupNode,
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '顶层用户3', body: { text: '顶层用户3' } }),
    ])

    const { container } = renderIntegratedWorkspace(state)

    // Expand group and edit nested child 0 (n-c0)
    fireEvent.click(screen.getByRole('button', { name: /测试组/ }))
    const child0Block = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('[data-context-node="n-c0"]')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.click(child0Block.querySelector<HTMLButtonElement>('button[aria-label="编辑"]')!)

    // Idle edit: no draft fork dot, no truncation dimming
    const branchBtn = await screen.findByRole('button', { name: /分支生成/ })
    expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)
    expect(container.querySelectorAll('[data-truncate-preview="true"]').length).toBe(0)
    expect(container.querySelectorAll('[data-rail-truncate-preview="true"]').length).toBe(0)

    // Hover "分支生成" (branch + triggerRun):
    // - Appends a draft dot onto ownerPlacement p2's existing fork row (in BOTH flow & right rail)
    // - Dims nested sibling n-c1 AND top-level downstream p3 in flow & right rail
    fireEvent.mouseEnter(branchBtn)
    await waitFor(() => {
      const flowFork = container.querySelector<HTMLElement>('[data-inline-branch-row="true"][data-fork-placement-id="p1"]')!
      const railFork = container.querySelector<HTMLElement>('[data-rail-fork="p1"]')!
      expect(flowFork.querySelectorAll('button[role="tab"]').length).toBe(3)
      expect(flowFork.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy()
      expect(railFork.querySelectorAll('button').length).toBe(3)
      expect(railFork.querySelector('[data-draft-branch-dot="true"]')).toBeTruthy()

      // Nested sibling n-c1 & downstream p3 dimmed in flow
      expect(container.querySelector('[data-context-node="n-c1"]')?.getAttribute('data-truncate-preview')).toBe('true')
      expect(container.querySelector('[data-placement-id="p3"]')?.getAttribute('data-truncate-preview')).toBe('true')
      // Upstream p1 & edited n-c0 NOT dimmed
      expect(container.querySelector('[data-placement-id="p1"]')?.getAttribute('data-truncate-preview')).toBeNull()
      expect(container.querySelector('[data-context-node="n-c0"]')?.getAttribute('data-truncate-preview')).toBeNull()

      // Right rail expanded seg:1 dims downstream bars (child-1 and p3), NOT edited child-0
      const railBars = Array.from(container.querySelectorAll<HTMLElement>('[data-rail-bar]'))
      expect(railBars.map((b) => b.dataset.railTruncatePreview ?? 'no')).toEqual(['no', 'true', 'true'])
    })

    // Open branch popover via right-click/contextmenu & hover "复制并分支" (cloneBranch):
    // keeps draft fork dot, immediately clears downstream truncation dimming
    fireEvent.contextMenu(branchBtn)
    const cloneBranchItem = await screen.findByRole('menuitem', { name: /复制并分支/ })
    fireEvent.mouseEnter(cloneBranchItem)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(2)
      expect(container.querySelectorAll('[data-truncate-preview="true"]').length).toBe(0)
      expect(container.querySelectorAll('[data-rail-truncate-preview="true"]').length).toBe(0)
    })

    // Open save popover & hover "重新生成" (replaceSubtree):
    // NO draft fork dot, downstream truncation dimming activates
    const saveBtn = screen.getByRole('button', { name: /保存/ })
    fireEvent.contextMenu(saveBtn)
    const regenItem = await screen.findByRole('menuitem', { name: /重新生成/ })
    fireEvent.mouseEnter(regenItem)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)
      expect(container.querySelector('[data-context-node="n-c1"]')?.getAttribute('data-truncate-preview')).toBe('true')
      expect(container.querySelector('[data-placement-id="p3"]')?.getAttribute('data-truncate-preview')).toBe('true')
      expect(container.querySelectorAll('[data-rail-truncate-preview="true"]').length).toBe(2)
    })

    // Mouse leave clears everything with zero residue
    fireEvent.mouseLeave(regenItem)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-draft-branch-dot="true"]').length).toBe(0)
      expect(container.querySelectorAll('[data-truncate-preview="true"]').length).toBe(0)
      expect(container.querySelectorAll('[data-rail-truncate-preview="true"]').length).toBe(0)
    })
  })

  it('4. clicking the original-branch dot on a temporary draft fork dismisses the draft locally without calling cursor.set RPC', async () => {
    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp')
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1,
      branchImpact: { kind: 'middle', affectedBranchCount: 2 },
      frozenIndices: [0, 1],
      frozenCount: 2,
      retainedCount: 0,
      warnings: [],
    })

    const state = makeState([
      makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '问题一', body: { text: '问题一' } }),
      makeNode({ placementId: 'p2', nodeId: 'n2', kind: 'assistant', title: '回答一', body: { text: '回答一' } }),
      makeNode({ placementId: 'p3', nodeId: 'n3', kind: 'user', title: '问题二', body: { text: '问题二' } }),
    ])

    const { container } = renderIntegratedWorkspace(state)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)

    // Synthetic draft fork appears in both flow and right rail
    const flowOriginalDot = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>('[data-inline-branch-row="true"] [data-original-branch-dot="true"]')
      expect(btn).toBeTruthy()
      return btn!
    })

    // Clean compression preview -> clicking original-branch dot dismisses silently with ZERO cursor.set RPC and ZERO confirm
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.click(flowOriginalDot)
    await waitFor(() => {
      expect(container.querySelector('[data-compression-preview="true"]')).toBeNull()
    })
    expect(applyOpSpy).not.toHaveBeenCalled()
    expect(confirmSpy).not.toHaveBeenCalled()

    // Re-open, type dirty summary text, then click right-rail original-branch dot
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    const railOriginalDot = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>('[data-accordion-rail="true"] [data-rail-original-branch-dot="true"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.change(screen.getByLabelText('摘要正文'), { target: { value: '手写摘要内容' } })

    // Confirm cancelled -> stays open
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(railOriginalDot)
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-compression-preview="true"]')).toBeTruthy()
    expect(applyOpSpy).not.toHaveBeenCalled()

    // Confirm accepted -> dismisses locally, still zero cursor.set RPC
    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(railOriginalDot)
    await waitFor(() => {
      expect(container.querySelector('[data-compression-preview="true"]')).toBeNull()
    })
    expect(applyOpSpy).not.toHaveBeenCalled()
  })

  it('5. branch switch silently discards clean drafts without leaking edits onto shared nodes, and guards dirty drafts with confirmation', async () => {
    const forkSiblingsA = makeSiblings('p1', [
      { id: 'p2a', nodeId: 'n2a', title: '分支A', tipPlacementId: 'p2a' },
      { id: 'p2b', nodeId: 'n2b', title: '分支B', tipPlacementId: 'p2b' },
    ], 0)
    const forkSiblingsB = makeSiblings('p1', [
      { id: 'p2a', nodeId: 'n2a', title: '分支A', tipPlacementId: 'p2a' },
      { id: 'p2b', nodeId: 'n2b', title: '分支B', tipPlacementId: 'p2b' },
    ], 1)

    const sharedRoot = makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '共享前缀', body: { text: '共享前缀原文' } })
    const stateBranchA = makeState([
      sharedRoot,
      makeNode({ placementId: 'p2a', nodeId: 'n2a', kind: 'user', title: '分支A内容', body: { text: '分支A内容' }, siblings: forkSiblingsA }),
    ], 1)
    const stateBranchB = makeState([
      sharedRoot,
      makeNode({ placementId: 'p2b', nodeId: 'n2b', kind: 'user', title: '分支B内容', body: { text: '分支B内容' }, siblings: forkSiblingsB }),
    ], 2)

    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp').mockImplementation(async (_sid, op) => {
      const targetTip = (op as { cursor?: { placementId?: string } }).cursor?.placementId
      return {
        ok: true,
        state: targetTip === 'p2b' ? stateBranchB : stateBranchA,
      } as never
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const { container } = renderIntegratedWorkspace(stateBranchA)

    // 5a. Open clean edit on shared node p1 (no modifications) -> switch to Branch B via right rail
    const p1Block = container.querySelector<HTMLElement>('[data-placement-id="p1"]')!
    fireEvent.click(p1Block.querySelector<HTMLButtonElement>('button[aria-label="编辑"]')!)
    await screen.findByRole('button', { name: /分支生成/ })

    const railBranchBDot = container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!
    fireEvent.click(railBranchBDot)

    // Clean draft: NO confirm dialog, dispatches cursor.set, and shared node p1 is NOT stuck in edit mode on Branch B!
    await waitFor(() => {
      expect(screen.getByText('分支B内容')).toBeTruthy()
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(applyOpSpy).toHaveBeenCalledTimes(1)
    expect(applyOpSpy.mock.calls[0]![1]).toEqual({
      type: 'cursor.set',
      cursor: { kind: 'placement', placementId: 'p2b' },
    })
    expect(container.querySelector('[data-placement-id="p1"] textarea')).toBeNull()

    // 5b. Open edit on shared node p1 on Branch B, modify text (dirty draft) -> click Branch A in middle flow InlineBranchRow
    const p1BlockOnB = container.querySelector<HTMLElement>('[data-placement-id="p1"]')!
    fireEvent.click(p1BlockOnB.querySelector<HTMLButtonElement>('button[aria-label="编辑"]')!)
    const textarea = await waitFor(() => {
      const ta = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(ta).toBeTruthy()
      return ta!
    })
    fireEvent.change(textarea, { target: { value: '已修改的脏草稿内容' } })

    const flowBranchADot = container.querySelector<HTMLButtonElement>('[data-inline-branch-row="true"] button[title*="分支A"]')!

    // User cancels confirm -> stays on Branch B, draft and typed text preserved, no new RPC
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(flowBranchADot)
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(applyOpSpy).toHaveBeenCalledTimes(1)
    expect(screen.getByText('分支B内容')).toBeTruthy()
    expect(container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')?.value).toBe('已修改的脏草稿内容')

    // User confirms -> clears draft and switches to Branch A cleanly
    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(flowBranchADot)
    await waitFor(() => {
      expect(screen.getByText('分支A内容')).toBeTruthy()
    })
    expect(confirmSpy).toHaveBeenCalledTimes(2)
    expect(applyOpSpy).toHaveBeenCalledTimes(2)
    expect(container.querySelector('[data-placement-id="p1"] textarea')).toBeNull()

    // 5c. Empty seam insertion draft on Branch A -> switching to Branch B is silent (clean draft)
    const seam1 = container.querySelector<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')!
    fireEvent.pointerEnter(seam1)
    const plusBtn = await waitFor(() => {
      const btn = seam1.querySelector<HTMLButtonElement>('button[title="插入用户消息"]')
      expect(btn).toBeTruthy()
      return btn!
    })
    fireEvent.click(plusBtn)
    await waitFor(() => {
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(1)
    })
    const railBranchBDot2 = container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!
    fireEvent.click(railBranchBDot2)
    await waitFor(() => {
      expect(screen.getByText('分支B内容')).toBeTruthy()
      expect(container.querySelectorAll('[data-rail-draft-bar="true"]').length).toBe(0)
    })
    expect(confirmSpy).toHaveBeenCalledTimes(2)
    expect(applyOpSpy).toHaveBeenCalledTimes(3)
  })

  it('6. value-equality baseline check treats edit-then-revert and cleared new drafts as unmodified (no confirm on branch switch or auto-generate)', async () => {
    const forkSiblingsA = makeSiblings('p1', [
      { id: 'p2a', nodeId: 'n2a', title: '分支A', tipPlacementId: 'p2a' },
      { id: 'p2b', nodeId: 'n2b', title: '分支B', tipPlacementId: 'p2b' },
    ], 0)
    const forkSiblingsB = makeSiblings('p1', [
      { id: 'p2a', nodeId: 'n2a', title: '分支A', tipPlacementId: 'p2a' },
      { id: 'p2b', nodeId: 'n2b', title: '分支B', tipPlacementId: 'p2b' },
    ], 1)

    const sharedRoot = makeNode({ placementId: 'p1', nodeId: 'n1', kind: 'user', title: '共享前缀', body: { text: '原始正文' } })
    const stateBranchA = makeState([
      sharedRoot,
      makeNode({ placementId: 'p2a', nodeId: 'n2a', kind: 'user', title: '分支A内容', body: { text: '分支A内容' }, siblings: forkSiblingsA }),
    ], 1)
    const stateBranchB = makeState([
      sharedRoot,
      makeNode({ placementId: 'p2b', nodeId: 'n2b', kind: 'user', title: '分支B内容', body: { text: '分支B内容' }, siblings: forkSiblingsB }),
    ], 2)

    const applyOpSpy = vi.spyOn(apiModule, 'applyContextOp').mockImplementation(async (_sid, op) => {
      const targetTip = (op as { cursor?: { placementId?: string } }).cursor?.placementId
      return { ok: true, state: targetTip === 'p2b' ? stateBranchB : stateBranchA } as never
    })
    const genDraftSpy = vi.spyOn(apiModule, 'generateDraft').mockResolvedValue({
      text: JSON.stringify({ text: 'AI生成正文' }),
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const { container } = renderIntegratedWorkspace(stateBranchA)

    // 6a. Edit existing block -> modify -> revert back to exact original -> auto-generate does NOT confirm
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    const ta = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(ta, { target: { value: '临时改动一下' } })
    fireEvent.change(ta, { target: { value: '原始正文' } })

    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => {
      expect(genDraftSpy).toHaveBeenCalledTimes(1)
      expect(ta.value).toBe('AI生成正文')
    })
    expect(confirmSpy).not.toHaveBeenCalled()

    // Revert back to original after AI fill -> switching branch does NOT confirm!
    fireEvent.change(ta, { target: { value: '原始正文' } })
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支B"]')!)
    await waitFor(() => {
      expect(screen.getByText('分支B内容')).toBeTruthy()
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(applyOpSpy).toHaveBeenCalledTimes(1)

    // 6b. New seam insertion -> type text -> clear back to empty -> switching branch does NOT confirm!
    const seam1 = container.querySelector<HTMLElement>('[data-seam-index="1"][data-seam-scope="root"]')!
    fireEvent.pointerEnter(seam1)
    fireEvent.click(await waitFor(() => {
      const btn = seam1.querySelector<HTMLButtonElement>('button[title="插入用户消息"]')
      expect(btn).toBeTruthy()
      return btn!
    }))
    const insTa = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-insertion] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(insTa, { target: { value: '写了一半' } })
    fireEvent.change(insTa, { target: { value: '   ' } })

    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-rail-fork="p1"] button[aria-label*="分支A"]')!)
    await waitFor(() => {
      expect(screen.getByText('分支A内容')).toBeTruthy()
    })
    expect(confirmSpy).not.toHaveBeenCalled()
    expect(applyOpSpy).toHaveBeenCalledTimes(2)
  })

  it('7. auto-generate prompts confirm before overwriting non-empty modified drafts (cancel aborts, confirm overwrites) and skips confirm when cleared to empty', async () => {
    const genDraftSpy = vi.spyOn(apiModule, 'generateDraft').mockResolvedValue({
      text: JSON.stringify({ text: '模型覆盖后的正文' }),
    })
    const summaryStreamSpy = vi.spyOn(apiModule, 'requestContextualSummary').mockResolvedValue({
      suggestedTitle: 'AI标题',
      summaryText: 'AI摘要正文',
    } as never)
    vi.spyOn(apiModule, 'fetchSummaryModel').mockResolvedValue({ provider: 'mock', model: 'mock-1' })
    vi.spyOn(apiModule, 'previewCompression').mockResolvedValue({
      revision: 1,
      branchImpact: { kind: 'none', affectedBranchCount: 0 },
      frozenIndices: [0, 1],
      frozenCount: 2,
      retainedCount: 0,
      warnings: [],
    })
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)

    const compressedGroup = makeNode({
      placementId: 'p-comp',
      nodeId: 'n-comp',
      kind: 'container',
      title: '压缩组',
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

    // 7a. Plain block edit: modified non-empty -> confirm (cancel keeps draft & skips request; confirm sends request)
    fireEvent.click(container.querySelector<HTMLButtonElement>('[data-placement-id="p1"] button[aria-label="编辑"]')!)
    const p1Ta = await waitFor(() => {
      const el = container.querySelector<HTMLTextAreaElement>('[data-placement-id="p1"] textarea')
      expect(el).toBeTruthy()
      return el!
    })
    fireEvent.change(p1Ta, { target: { value: '手动精修内容' } })

    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(genDraftSpy).not.toHaveBeenCalled()
    expect(p1Ta.value).toBe('手动精修内容')

    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => {
      expect(genDraftSpy).toHaveBeenCalledTimes(1)
      expect(p1Ta.value).toBe('模型覆盖后的正文')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(2)

    // Clear to empty -> auto-generate runs immediately WITHOUT confirm!
    genDraftSpy.mockResolvedValueOnce({ text: JSON.stringify({ text: '清空后重新生成' }) })
    fireEvent.change(p1Ta, { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: '自动生成' }))
    await waitFor(() => {
      expect(genDraftSpy).toHaveBeenCalledTimes(2)
      expect(p1Ta.value).toBe('清空后重新生成')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 7b. Existing compressed group summary (compression-summary):
    // typing instruction alone does NOT confirm; modifying summary text DOES confirm; clearing skips confirm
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
    const sumGenBtns = screen.getAllByRole('button', { name: '自动生成' })
    fireEvent.click(sumGenBtns[0]!)
    expect(confirmSpy).toHaveBeenCalledTimes(3)
    expect(genDraftSpy).toHaveBeenCalledTimes(2)
    expect(sumTa.value).toBe('手动改写的摘要')

    // Clearing summary text -> generates without confirm
    fireEvent.change(sumTa, { target: { value: '' } })
    fireEvent.click(sumGenBtns[0]!)
    await waitFor(() => {
      expect(genDraftSpy).toHaveBeenCalledTimes(3)
      expect(sumTa.value).toBe('新压缩摘要正文')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(3)
    fireEvent.click(screen.getByRole('button', { name: '取消' }))

    // 7c. New compression editor (InlineCompressEditor):
    // non-empty user draft triggers confirm (cancel aborts, confirm calls stream); cleared skips confirm
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p1"]')!)
    fireEvent.click(container.querySelector<HTMLElement>('[data-placement-id="p2"]')!, { shiftKey: true })
    await openSelectionCompression(container)
    const compBodyTa = await screen.findByLabelText('摘要正文')
    const compGenBtn = await waitFor(() => {
      const btn = screen.getByRole('button', { name: '自动生成' }) as HTMLButtonElement
      expect(btn.disabled).toBe(false)
      return btn
    })

    // Type non-empty draft -> cancel confirm aborts requestContextualSummary
    fireEvent.change(compBodyTa, { target: { value: '手写压缩摘要' } })
    confirmSpy.mockReturnValueOnce(false)
    fireEvent.click(compGenBtn)
    expect(confirmSpy).toHaveBeenCalledTimes(4)
    expect(summaryStreamSpy).not.toHaveBeenCalled()
    expect((compBodyTa as HTMLTextAreaElement).value).toBe('手写压缩摘要')

    // Accept confirm -> invokes requestContextualSummary and overwrites
    confirmSpy.mockReturnValueOnce(true)
    fireEvent.click(compGenBtn)
    await waitFor(() => {
      expect(summaryStreamSpy).toHaveBeenCalledTimes(1)
      expect((compBodyTa as HTMLTextAreaElement).value).toBe('AI摘要正文')
    })
    expect(confirmSpy).toHaveBeenCalledTimes(5)

    // Clear both title and summaryText -> invokes requestContextualSummary WITHOUT confirm
    fireEvent.change(screen.getByLabelText('摘要标题'), { target: { value: '' } })
    fireEvent.change(compBodyTa, { target: { value: '' } })
    fireEvent.click(compGenBtn)
    await waitFor(() => {
      expect(summaryStreamSpy).toHaveBeenCalledTimes(2)
    })
    expect(confirmSpy).toHaveBeenCalledTimes(5)
  })
})
