// Shared ContextFlow adapter harness for isolated plugin client specs.
// Avoids repeating 100+ lines of ChatFlowSlotProps / WorkspaceViewState boilerplate per spec.
import { vi } from 'vitest'
import { fireEvent, waitFor } from '@testing-library/react'
import { render } from './render.tsx'
import { makeTranslate, zh } from './locale.ts'
import { zh as commonZh } from './common-zh.ts'
import { TurnTailNodeView } from './host.tsx'
import type { ChatFlowSlotProps, ChatNode, ChatNodeViewProps, ChatSnapshot } from '../../../src/client/context-os/host-kit.tsx'
import { ContextFlow } from '../../../src/client/context-os/ContextFlow.tsx'
import { extractVisibleScrollOrder, type ReconciledFlowItem } from '../../../src/client/context-os/reconcile-step.ts'
import type { ChainNodeView, RawBranchProjection, WorkspaceViewState } from '../../../src/client/context-os/types.ts'

export const zhTranslate: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

export function mockReducedMotion(matches = true): () => void {
  const orig = window.matchMedia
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
  return () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: orig,
    })
  }
}

export async function revealSeamControls(seam: Element): Promise<void> {
  fireEvent.pointerEnter(seam)
  await waitFor(() => {
    if (!seam.querySelector('[data-seam-slot]')) {
      throw new Error('seam controls not revealed yet')
    }
  })
}

export function makeChainNode(overrides: Partial<ChainNodeView> = {}): ChainNodeView {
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

export function makeWorkspaceState(
  chain: readonly ChainNodeView[],
  revision = 1,
  options?: {
    readonly sessionId?: string
    readonly deleteSkipsPinned?: boolean
    readonly graphOverrides?: Partial<WorkspaceViewState['graph']>
    readonly stateOverrides?: Partial<WorkspaceViewState>
  },
): WorkspaceViewState {
  const tipId = chain.at(-1)?.placementId
  const activeCursor = tipId
    ? { kind: 'placement' as const, placementId: tipId }
    : { kind: 'empty' as const }
  return {
    sessionId: options?.sessionId ?? 'sess-test',
    exists: true,
    revision,
    capabilities: { editable: true, branchable: true, driver: 'native', initialized: true },
    workspaceDir: '/tmp/ws',
    ...(options?.deleteSkipsPinned !== undefined ? { deleteSkipsPinned: options.deleteSkipsPinned } : {}),
    activeCursor,
    graph: {
      id: 'g1',
      title: 'Test',
      revision,
      activeCursor,
      placements: {},
      ...options?.graphOverrides,
    },
    chain,
    slices: [],
    allNodes: [],
    undoRedo: { canUndo: false, canRedo: false },
    traceCount: 0,
    ...options?.stateOverrides,
  }
}

export function makeEmptySnapshot(chatNodes?: ReadonlyMap<string, ChatNode>): ChatSnapshot {
  const nodes = chatNodes ?? new Map<string, ChatNode>()
  return {
    order: [...nodes.keys()],
    nodes: { get: (k: string) => nodes.get(k), values: () => [...nodes.values()] },
    navigation: { items: () => [] },
    timeline: { turnOrder: [], turns: new Map() },
  } as unknown as ChatSnapshot
}

export function makeReconciled(chain: readonly ChainNodeView[]): readonly ReconciledFlowItem[] {
  return chain.map((node, topIndex) => ({
    kind: 'committed',
    occurrenceKey: `pl:${node.placementId ?? node.nodeId}`,
    topIndex,
    node,
  }))
}

export function createFlowSlotProps(options?: {
  readonly running?: boolean
  readonly chatNodes?: ReadonlyMap<string, ChatNode>
  readonly chatSnapshot?: ChatSnapshot
  readonly translate?: ChatNodeViewProps['t']
  readonly cwd?: string
}): ChatFlowSlotProps {
  const chatNodes = options?.chatNodes ?? new Map<string, ChatNode>()
  const snapshot = options?.chatSnapshot ?? makeEmptySnapshot(chatNodes)
  const effectiveT = options?.translate ?? zhTranslate

  const renderSlot: ChatFlowSlotProps['renderSlot'] = ((_slot: string, ownerProps: Record<string, unknown>, opts?: { entryKey?: string }) => {
    if (opts?.entryKey === 'turn-tail') {
      return (
        <TurnTailNodeView
          node={ownerProps['node'] as never}
          openFile={vi.fn()}
          forkAt={vi.fn()}
          renderSlot={(() => null) as never}
          renderFactorySlot={(() => null) as never}
          t={effectiveT}
          useAccess={(() => true) as never}
          useChat={((sel: (s: ChatSnapshot) => unknown) => sel(snapshot)) as never}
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

  return {
    entries: [],
    pendingInputs: [],
    lastInputTurn: undefined,
    deferCollapse: false,
    cwd: options?.cwd ?? '/tmp/ws',
    openFile: vi.fn(),
    inspectCall: undefined,
    forkAt: vi.fn(),
    loadImage: vi.fn() as never,
    useSession: ((sel: (s: { running: boolean }) => unknown) => sel({ running: options?.running ?? false })) as never,
    useChat: ((sel: (s: ChatSnapshot) => unknown) => sel(snapshot)) as never,
    useChatNode: ((key: string, sel?: (n: ChatNode | undefined) => unknown) => {
      const node = chatNodes.get(key)
      return sel ? sel(node) : node
    }) as never,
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
    t: effectiveT,
  }
}

export interface ContextFlowHarnessOptions {
  readonly sessionId?: string
  readonly revision?: number
  readonly state?: WorkspaceViewState
  readonly reconciledItems?: readonly ReconciledFlowItem[]
  readonly chatNodes?: ReadonlyMap<string, ChatNode>
  readonly chatSnapshot?: ChatSnapshot
  readonly running?: boolean
  readonly rawProjection?: RawBranchProjection
  readonly translate?: ChatNodeViewProps['t']
  readonly deleteSkipsPinned?: boolean
  readonly stateOverrides?: Partial<WorkspaceViewState>
  readonly graphOverrides?: Partial<WorkspaceViewState['graph']>
}

export function buildContextFlowElement(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  options?: ContextFlowHarnessOptions,
) {
  const effectiveSessionId = options?.sessionId ?? options?.state?.sessionId ?? 'sess-r3'
  const baseState = options?.state ?? makeWorkspaceState(chain, options?.revision ?? 1, {
    sessionId: effectiveSessionId,
    deleteSkipsPinned: options?.deleteSkipsPinned,
    graphOverrides: options?.graphOverrides,
    stateOverrides: options?.stateOverrides,
  })
  const state: WorkspaceViewState = options?.rawProjection !== undefined
    ? { ...baseState, rawProjection: options.rawProjection }
    : baseState
  const reconciledItems = options?.reconciledItems ?? makeReconciled(chain)
  const scrollOrder = extractVisibleScrollOrder(reconciledItems)
  const slotProps = createFlowSlotProps({
    running: options?.running,
    chatNodes: options?.chatNodes,
    chatSnapshot: options?.chatSnapshot,
    translate: options?.translate,
  })

  return (
    <ContextFlow
      {...slotProps}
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

export function renderContextFlow(
  chain: readonly ChainNodeView[],
  onSetState = vi.fn(),
  options?: ContextFlowHarnessOptions,
) {
  return render(buildContextFlowElement(chain, onSetState, options))
}
