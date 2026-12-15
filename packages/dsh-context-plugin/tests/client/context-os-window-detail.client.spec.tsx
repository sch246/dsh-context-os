// @vitest-environment jsdom
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, waitFor } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { makeTranslate } from './fixtures/locale.ts'
import { zh } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import type {
  ChatFlowSlotProps, ChatNode, ChatNodeHookContext, ChatNodeViewProps, ChatSnapshot,
} from '../../src/client/context-os/host-kit.tsx'
import { ContextFlow } from '../../src/client/context-os/ContextFlow.tsx'
import type { ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import type { ChainNodeView, WorkspaceViewState } from '../../src/client/context-os/types.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
})

const t: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)

function makeNode(overrides: Partial<ChainNodeView> = {}): ChainNodeView {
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

function makeReconciled(chain: readonly ChainNodeView[]): readonly ReconciledFlowItem[] {
  return chain.map((node, topIndex) => ({
    kind: 'committed' as const,
    occurrenceKey: `pl:${node.placementId ?? node.nodeId}`,
    topIndex,
    node,
  }))
}

/** Nested children carry no placementId/siblings in the real window contract. */
function makeChildNode(overrides: Partial<ChainNodeView>): ChainNodeView {
  const { placementId: _placementId, ...child } = makeNode(overrides)
  return child
}

function makeState(
  chain: readonly ChainNodeView[],
  options: {
    readonly revision?: number
    readonly chatWindow?: WorkspaceViewState['chatWindow']
    readonly continuations?: WorkspaceViewState['continuations']
  } = {},
): WorkspaceViewState {
  return {
    sessionId: 'sess-window',
    exists: true,
    revision: options.revision ?? 1,
    capabilities: { editable: true, branchable: true, driver: 'native', initialized: true },
    workspaceDir: '/tmp/ws',
    ...(options.chatWindow !== undefined ? { chatWindow: options.chatWindow } : {}),
    ...(options.continuations !== undefined ? { continuations: options.continuations } : {}),
    graph: {
      id: 'g1',
      title: 'Test',
      revision: options.revision ?? 1,
      activeCursor: { kind: 'empty' },
      placements: {},
    },
    chain,
    slices: [],
    allNodes: [],
    undoRedo: { canUndo: false, canRedo: false },
    traceCount: 0,
  }
}

const emptySnapshot = {
  order: [],
  nodes: { get: () => undefined, values: () => [] },
  navigation: { items: () => [] },
  timeline: { turnOrder: [], turns: new Map() },
} as unknown as ChatSnapshot

function ToolDisclosureStub({ hookContext, name, callId, content }: {
  readonly hookContext: ChatNodeHookContext
  readonly name: string
  readonly callId: string
  readonly content: string
}) {
  const useControlledDisclosure = hookContext.useDisclosureOverride
  if (!useControlledDisclosure) throw new Error('tool row requires a controlled disclosure')
  const disclosure = useControlledDisclosure()
  return (
    <div
      data-testid="slot-tool-call"
      data-call-id={callId}
      data-tool-name={name}
      data-expanded={disclosure.expanded ? 'true' : 'false'}
    >
      <button type="button" aria-label={`工具详情 ${callId}`} onClick={disclosure.toggle}>{name}</button>
      {disclosure.expanded && <div data-testid="tool-details">{content}</div>}
    </div>
  )
}

const renderSlot: ChatFlowSlotProps['renderSlot'] = ((_slot: string, ownerProps: Record<string, unknown>, opts?: {
  entryKey?: string
  hookContext?: ChatNodeHookContext
}) => {
  if (opts?.entryKey === 'tool-call') {
    const toolNode = ownerProps['node'] as {
      data?: {
        root?: {
          callId?: string
          name?: string
          content?: readonly { readonly text?: string }[]
        }
      }
    } | undefined
    const root = toolNode?.data?.root
    const content = Array.isArray(root?.content)
      ? root.content.map(block => block.text ?? '').join('')
      : ''
    if (opts.hookContext) {
      return (
        <ToolDisclosureStub
          hookContext={opts.hookContext}
          name={root?.name ?? 'Slot'}
          callId={root?.callId ?? 'call'}
          content={content}
        />
      )
    }
    return (
      <div
        data-testid="slot-tool-call"
        data-call-id={root?.callId}
        data-tool-name={root?.name}
      >
        {root?.name ?? 'Slot'}
      </div>
    )
  }
  return <div data-testid={`slot-${opts?.entryKey ?? 'unknown'}`}>Slot</div>
}) as unknown as ChatFlowSlotProps['renderSlot']

const renderFactorySlot: ChatFlowSlotProps['renderFactorySlot'] = ((_slot: string, ownerProps: { content?: { text?: string } }) => (
  <div data-testid="user-bubble">{ownerProps.content?.text ?? ''}</div>
)) as unknown as ChatFlowSlotProps['renderFactorySlot']

interface Expose {
  setState?: (next: WorkspaceViewState | ((previous: WorkspaceViewState) => WorkspaceViewState)) => void
}

function FlowHost({ initial, loadDetailFor, loadAllFor, expose }: {
  readonly initial: WorkspaceViewState
  readonly loadDetailFor?: (placementId: string) => Promise<ChainNodeView>
  readonly loadAllFor?: () => Promise<WorkspaceViewState>
  readonly expose?: Expose
}) {
  const [state, setState] = useState(initial)
  if (expose) expose.setState = setState
  const reconciledItems = makeReconciled(state.chain)

  const loadAll = loadAllFor
    ? async (): Promise<WorkspaceViewState> => {
        const full = await loadAllFor()
        setState(full)
        return full
      }
    : undefined

  const loadDetail = loadDetailFor
    ? async (placementId: string): Promise<ChainNodeView> => {
        const full = await loadDetailFor(placementId)
        setState(previous => ({
          ...previous,
          chain: previous.chain.map(node => node.placementId === placementId ? full : node),
        }))
        return full
      }
    : undefined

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
      useSession={((sel: (s: { running: boolean }) => unknown) => sel({ running: false })) as never}
      useChat={((sel: (s: ChatSnapshot) => unknown) => sel(emptySnapshot)) as never}
      useChatNode={(() => undefined) as never}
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
        sessionId: 'sess-window',
        state,
        reconciledItems,
        turnByOccurrenceKey: new Map(),
        error: null,
        loading: false,
        preferredMode: 'context',
        setPreferredMode: vi.fn(),
        setState,
        refresh: vi.fn().mockResolvedValue(state),
        pendingScrollPlacementId: null,
        clearPendingScroll: vi.fn(),
        ...(loadDetail ? { loadDetail } : {}),
        ...(loadAll ? { loadAll } : {}),
      }}
    />
  )
}

async function revealControls(seam: Element) {
  fireEvent.pointerEnter(seam)
  await waitFor(() => expect(seam.querySelector('[data-seam-slot]')).not.toBeNull())
}

function firstFrozenToggle(container: HTMLElement): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll('button'))
    .find(button => button.textContent?.includes('项已压缩')) as HTMLButtonElement | undefined
}

describe('ContextOS windowed details', () => {
  it('anchors the first seam to the directory predecessor and keeps the continuation bar off a truncated tail', async () => {
    const directory = Array.from({ length: 7 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const state = makeState(directory.slice(2, 5), {
      chatWindow: { start: 2, end: 5, total: 7, directory },
      continuations: {
        parentId: null,
        activeIndex: -1,
        total: 2,
        items: [
          { id: 'c1', nodeId: 'cn1', title: 'continuation', tipPlacementId: 'c1' },
          { id: 'c2', nodeId: 'cn2', title: 'continuation 2', tipPlacementId: 'c2' },
        ],
      },
    })
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, state })))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<FlowHost initial={state} />)

    expect(container.querySelectorAll('[data-context-block][data-placement-id]')).toHaveLength(3)
    expect(container.querySelector('[data-fork-placement-id="__root__"]')).toBeNull()

    const seam = container.querySelector('[data-seam-index="0"]')!
    await revealControls(seam)
    fireEvent.click(seam.querySelector('button[aria-label*="插入用户消息"]')!)
    const editor = container.querySelector('[data-insertion]')!
    fireEvent.change(editor.querySelector('textarea')!, { target: { value: 'draft' } })
    fireEvent.click(editor.querySelector('button[title^="原地保存修改"]')!)

    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    const body = JSON.parse(String(calls[0]![1].body)) as { ops: Array<Record<string, unknown>> }
    expect(body.ops[1]).toMatchObject({ type: 'placement.insertAfter', afterPlacementId: 'p1' })
  })

  it('shows the continuation bar again once the window reaches the real tail', () => {
    const directory = Array.from({ length: 4 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const state = makeState(directory.slice(2, 4), {
      chatWindow: { start: 2, end: 4, total: 4, directory },
      continuations: {
        parentId: null,
        activeIndex: -1,
        total: 2,
        items: [
          { id: 'c1', nodeId: 'cn1', title: 'continuation', tipPlacementId: 'c1' },
          { id: 'c2', nodeId: 'cn2', title: 'continuation 2', tipPlacementId: 'c2' },
        ],
      },
    })
    const { container } = render(<FlowHost initial={state} />)
    expect(container.querySelector('[data-fork-placement-id="__root__"]')).not.toBeNull()
  })

  it('loads frozen detail before revealing frozen children', async () => {
    const summary = makeChildNode({
      nodeId: 'sum', slotId: 'sum', title: '摘要', body: { text: 'SUMMARY' },
    })
    const childA = makeChildNode({ nodeId: 'fa', slotId: 'f1', title: 'FrozenA', body: { text: 'FULL_A' } })
    const childB = makeChildNode({ nodeId: 'fb', slotId: 'f2', title: 'FrozenB', body: { text: 'FULL_B' } })
    const full = makeNode({
      placementId: 'top',
      nodeId: 'group',
      kind: 'container',
      title: 'Group',
      children: [summary, childA, childB],
      compression: { summarySlotId: 'sum', frozenSlotIds: ['f1', 'f2'] },
      estimatedTokens: 60,
      body: {},
    })
    const frozen = {
      ...full,
      deferred: 'frozen' as const,
      children: [
        summary,
        makeChildNode({
          nodeId: 'fa', slotId: 'f1', title: 'FrozenA', estimatedTokens: 25, body: {},
        }),
        makeChildNode({
          nodeId: 'fb', slotId: 'f2', title: 'FrozenB', estimatedTokens: 25, body: {},
        }),
      ],
    }
    const state = makeState([frozen])
    let release!: (node: ChainNodeView) => void
    const detail = new Promise<ChainNodeView>(resolve => { release = resolve })
    const loadDetailFor = vi.fn(() => detail)
    const { container } = render(<FlowHost initial={state} loadDetailFor={loadDetailFor} />)

    const groupHeader = container.querySelector('[data-container-style="unified"] button[aria-expanded="false"]')!
    fireEvent.click(groupHeader)
    const toggle = await waitFor(() => {
      const found = firstFrozenToggle(container)
      expect(found).toBeTruthy()
      return found!
    })
    expect(container.textContent).not.toContain('FULL_A')
    fireEvent.click(toggle)
    await waitFor(() => expect(loadDetailFor).toHaveBeenCalledWith('top'))
    expect(container.textContent).not.toContain('FULL_A')

    await act(async () => { release(full) })
    await waitFor(() => expect(container.textContent).toContain('FULL_A'))
    expect(container.textContent).toContain('FULL_B')
  })

  it('waits for deferred tool detail before opening the editor, then edits the full node', async () => {
    const light = makeNode({
      placementId: 'tool-top',
      nodeId: 'tool-node',
      kind: 'tool-pair',
      title: '工具调用',
      deferred: 'tool',
      estimatedTokens: 50,
      body: {
        toolPair: {
          call: { callId: 'call-1', name: 'grep', arguments: '' },
          result: { callId: 'call-1', name: 'grep', content: '', isError: false, estimatedTokens: 50 },
        },
      },
    })
    const full = makeNode({
      ...light,
      body: {
        toolPair: {
          call: { callId: 'call-1', name: 'grep', arguments: '{"q":"needle"}' },
          result: { callId: 'call-1', name: 'grep', content: 'FULL_RESULT', isError: false, estimatedTokens: 50 },
        },
      },
    })
    delete (full as { deferred?: string }).deferred
    const state = makeState([light])
    let release!: (node: ChainNodeView) => void
    const detail = new Promise<ChainNodeView>(resolve => { release = resolve })
    const loadDetailFor = vi.fn(() => detail)
    const { container } = render(<FlowHost initial={state} loadDetailFor={loadDetailFor} />)

    const edit = container.querySelector('button[aria-label="编辑工具"]') as HTMLButtonElement
    expect(edit).toBeTruthy()
    fireEvent.click(edit)
    await waitFor(() => expect(loadDetailFor).toHaveBeenCalledWith('tool-top'))
    expect(container.querySelector('[data-edit-key]')).toBeNull()

    await act(async () => { release(full) })
    await waitFor(() => expect(container.querySelector('[data-edit-key]')).not.toBeNull())
    const values = Array.from(container.querySelectorAll('textarea, input'))
      .map(element => (element as HTMLTextAreaElement | HTMLInputElement).value)
    expect(values.some(value => value.includes('FULL_RESULT'))).toBe(true)
  })

  it('loads deferred tool detail from the real tool-card disclosure button before expanding', async () => {
    const light = makeNode({
      placementId: 'tool-top',
      nodeId: 'tool-node',
      kind: 'tool-pair',
      title: '工具调用',
      deferred: 'tool',
      estimatedTokens: 50,
      body: {
        toolPair: {
          call: { callId: 'call-1', name: 'grep', arguments: '' },
          result: { callId: 'call-1', name: 'grep', content: '', isError: false, estimatedTokens: 50 },
        },
      },
    })
    const full = makeNode({
      ...light,
      body: {
        toolPair: {
          call: { callId: 'call-1', name: 'grep', arguments: '{"q":"needle"}' },
          result: { callId: 'call-1', name: 'grep', content: 'FULL_TOOL_DETAIL', isError: false, estimatedTokens: 50 },
        },
      },
    })
    delete (full as { deferred?: string }).deferred
    const state = makeState([light])
    let release!: (node: ChainNodeView) => void
    const detail = new Promise<ChainNodeView>(resolve => { release = resolve })
    const loadDetailFor = vi.fn(() => detail)
    const { container } = render(<FlowHost initial={state} loadDetailFor={loadDetailFor} />)

    const card = () => container.querySelector('[data-testid="slot-tool-call"]')
    expect(card()?.getAttribute('data-expanded')).toBe('false')
    fireEvent.click(container.querySelector('button[aria-label="工具详情 call-1"]')!)
    await waitFor(() => expect(loadDetailFor).toHaveBeenCalledWith('tool-top'))
    // The controlled disclosure must not optimistically open an empty body while detail is pending.
    expect(card()?.getAttribute('data-expanded')).toBe('false')
    expect(container.querySelector('[data-testid="tool-details"]')).toBeNull()

    await act(async () => { release(full) })
    await waitFor(() => {
      expect(card()?.getAttribute('data-expanded')).toBe('true')
      expect(container.querySelector('[data-testid="tool-details"]')?.textContent).toContain('FULL_TOOL_DETAIL')
    })
  })

  it('copies a deferred node through server serialize and stores the full block', async () => {
    const light = makeNode({
      placementId: 'tool-top',
      nodeId: 'tool-node',
      kind: 'tool-pair',
      title: '工具调用',
      deferred: 'tool',
      estimatedTokens: 50,
      body: {
        toolPair: {
          call: { callId: 'call-1', name: 'grep', arguments: '' },
          result: { callId: 'call-1', name: 'grep', content: '', isError: false, estimatedTokens: 50 },
        },
      },
    })
    const loadDetailFor = vi.fn(async () => { throw new Error('copy must not hydrate detail') })
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes('context-os.serialize')) {
        return Response.json({
          ok: true,
          blocks: [{
            kind: 'tool-pair',
            title: '工具调用',
            toolPair: {
              call: { callId: 'call-1', name: 'grep', arguments: '{"q":"copied"}' },
              result: { callId: 'call-1', name: 'grep', content: 'FULL_SERIALIZED', isError: false },
            },
          }],
        })
      }
      return Response.json({ ok: true })
    })
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<FlowHost initial={makeState([light])} loadDetailFor={loadDetailFor} />)

    fireEvent.click(container.querySelector('button[aria-label="复制片段"]')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    const serializeCall = calls.find(([url]) => String(url).includes('context-os.serialize'))
    expect(serializeCall).toBeTruthy()
    const body = JSON.parse(String(serializeCall![1].body)) as { nodeIds: string[] }
    expect(body.nodeIds).toEqual(['tool-node'])
    await waitFor(() => {
      const raw = localStorage.getItem('dsh.context-os.clipboard.v1')
      expect(raw).toBeTruthy()
      const envelope = JSON.parse(raw!) as {
        blocks: Array<{ toolPair?: { result?: { content?: string } } }>
      }
      expect(envelope.blocks[0]?.toolPair?.result?.content).toBe('FULL_SERIALIZED')
    })
    expect(loadDetailFor).not.toHaveBeenCalled()
  })

  it('keeps a root shift anchor stable when the window prepends older items', async () => {
    const nodes = Array.from({ length: 5 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const directory = nodes
    const expose: Expose = {}
    const { container } = render(
      <FlowHost initial={makeState(nodes.slice(2, 5), {
        chatWindow: { start: 2, end: 5, total: 5, directory },
      })} expose={expose} />,
    )
    const block = (pid: string) => container.querySelector(`[data-context-block][data-placement-id="${pid}"]`)!
    const selectedCountLabel = () => container.querySelector('[data-temp-selection-rail="true"] button')?.getAttribute('aria-label')
    fireEvent.click(block('p3'))
    fireEvent.click(block('p4'), { shiftKey: true })
    await waitFor(() => expect(container.querySelector('[data-temp-selection-rail="true"]')).not.toBeNull())
    expect(selectedCountLabel()).toContain('已选 2 项')

    await act(async () => {
      expose.setState?.(makeState(nodes, {
        revision: 1,
        chatWindow: { start: 0, end: 5, total: 5, directory },
      }))
    })
    await waitFor(() => expect(container.querySelectorAll('[data-context-block][data-placement-id]')).toHaveLength(5))

    fireEvent.click(block('p1'), { shiftKey: true })
    await waitFor(() => expect(selectedCountLabel()).toContain('已选 3 项'))
  })

  it('re-localizes an anchored seam after a window prepend', async () => {
    const nodes = Array.from({ length: 7 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const expose: Expose = {}
    const { container } = render(
      <FlowHost initial={makeState(nodes.slice(2, 5), {
        chatWindow: { start: 2, end: 5, total: 7, directory: nodes },
      })} expose={expose} />,
    )
    const seamAt = (index: number) => container.querySelector(`[data-seam-index="${index}"]`)!
    fireEvent.click(seamAt(2))
    await act(async () => {
      expose.setState?.(makeState(nodes.slice(0, 5), {
        revision: 1,
        chatWindow: { start: 0, end: 5, total: 7, directory: nodes },
      }))
    })
    await waitFor(() => expect(container.querySelectorAll('[data-context-block][data-placement-id]')).toHaveLength(5))

    // The anchored seam moved from local 2 to local 4; Shift-click seam 1 must span p1..p3.
    fireEvent.click(seamAt(1), { shiftKey: true })
    await waitFor(() => {
      const label = container.querySelector('[data-temp-selection-rail="true"] button')?.getAttribute('aria-label')
      expect(label).toContain('已选 3 项')
    })
  })

  it('clears seam anchors when the window jumps to a disjoint range', async () => {
    const nodes = Array.from({ length: 8 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const expose: Expose = {}
    const { container } = render(
      <FlowHost initial={makeState(nodes.slice(2, 5), {
        chatWindow: { start: 2, end: 5, total: 8, directory: nodes },
      })} expose={expose} />,
    )
    fireEvent.click(container.querySelector('[data-seam-index="2"]')!)
    await act(async () => {
      expose.setState?.(makeState(nodes.slice(5, 8), {
        revision: 1,
        chatWindow: { start: 5, end: 8, total: 8, directory: nodes },
      }))
    })
    await waitFor(() => expect(container.querySelectorAll('[data-context-block][data-placement-id]')).toHaveLength(3))

    await act(async () => {
      fireEvent.click(container.querySelector('[data-seam-index="1"]')!, { shiftKey: true })
    })
    expect(container.querySelector('[data-temp-selection-rail="true"]')).toBeNull()
  })

  it('commits a group draft with full tool bodies, not deferred placeholders', async () => {
    const lightTool = makeChildNode({
      nodeId: 'tool-child',
      kind: 'tool-pair',
      title: '工具调用',
      deferred: 'tool',
      estimatedTokens: 50,
      body: {
        toolPair: {
          call: { callId: 'call-g', name: 'grep', arguments: '' },
          result: { callId: 'call-g', name: 'grep', content: '', isError: false, estimatedTokens: 50 },
        },
      },
    })
    const fullTool = makeChildNode({
      nodeId: 'tool-child',
      kind: 'tool-pair',
      title: '工具调用',
      estimatedTokens: 50,
      body: {
        toolPair: {
          call: { callId: 'call-g', name: 'grep', arguments: '{"q":"group"}' },
          result: { callId: 'call-g', name: 'grep', content: 'FULL_GROUP_RESULT', isError: false, estimatedTokens: 50 },
        },
      },
    })
    const lightGroup = makeNode({
      placementId: 'group-top',
      nodeId: 'group-node',
      kind: 'container',
      title: 'Group',
      children: [lightTool],
      body: {},
      estimatedTokens: 80,
    })
    const fullGroup = makeNode({
      ...lightGroup,
      children: [fullTool],
    })
    const state = makeState([lightGroup])
    let release!: (node: ChainNodeView) => void
    const detail = new Promise<ChainNodeView>(resolve => { release = resolve })
    const loadDetailFor = vi.fn(() => detail)
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, state: makeState([fullGroup]) })))
    vi.stubGlobal('fetch', fetchMock)
    const { container } = render(<FlowHost initial={state} loadDetailFor={loadDetailFor} />)

    fireEvent.click(container.querySelector('button[aria-label="编辑组"]')!)
    await waitFor(() => expect(loadDetailFor).toHaveBeenCalledWith('group-top'))
    expect(container.querySelector('[data-group-edit-frame="true"]')).toBeNull()

    await act(async () => { release(fullGroup) })
    await waitFor(() => expect(container.querySelector('[data-group-edit-frame="true"]')).not.toBeNull())
    fireEvent.click(container.querySelector('button[title^="原地保存修改"]')!)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const calls = fetchMock.mock.calls as unknown as [string, RequestInit][]
    const body = JSON.parse(String(calls[0]![1].body)) as { op: { draft: unknown } }
    expect(JSON.stringify(body.op.draft)).toContain('FULL_GROUP_RESULT')
  })

  it('loads the full chain before selecting everything above a truncated window', async () => {
    const nodes = Array.from({ length: 7 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const initial = makeState(nodes.slice(2, 5), {
      chatWindow: { start: 2, end: 5, total: 7, directory: nodes },
    })
    const full = makeState(nodes, {
      chatWindow: { start: 0, end: 7, total: 7, directory: nodes },
    })
    const loadAllFor = vi.fn(async () => full)
    const { container } = render(<FlowHost initial={initial} loadAllFor={loadAllFor} />)

    const seam = container.querySelector('[data-seam-index="2"]')!
    await revealControls(seam)
    fireEvent.click(seam.querySelector('button[aria-label="选择上方所有片段"]')!)
    await waitFor(() => expect(loadAllFor).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      const label = container.querySelector('[data-temp-selection-rail="true"] button')?.getAttribute('aria-label')
      expect(label).toContain('已选 4 项')
    })
  })

  it('loads the full chain before deleting everything below a truncated window', async () => {
    const nodes = Array.from({ length: 5 }, (_, index) => makeNode({
      placementId: `p${index}`,
      nodeId: `n${index}`,
      title: `T${index}`,
      body: { text: `T${index}` },
    }))
    const initial = makeState(nodes.slice(0, 3), {
      chatWindow: { start: 0, end: 3, total: 5, directory: nodes },
    })
    const full = makeState(nodes, {
      chatWindow: { start: 0, end: 5, total: 5, directory: nodes },
    })
    const calls: Array<[string, RequestInit]> = []
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      calls.push([String(url), init])
      if (String(url).includes('context-os.plan-remove')) {
        return new Response(JSON.stringify({
          ok: true,
          plan: {
            baseRevision: 1,
            placementIds: ['p1', 'p2', 'p3', 'p4'],
            removablePlacementIds: ['p1', 'p2', 'p3', 'p4'],
            skippedPinnedPlacementIds: [],
            crossesBranchPoint: false,
            branchPointPlacementIds: [],
            affectedExternalBranches: 0,
          },
        }))
      }
      return new Response(JSON.stringify({ ok: true, state: full }))
    }))
    const loadAllFor = vi.fn(async () => full)
    const { container } = render(<FlowHost initial={initial} loadAllFor={loadAllFor} />)

    const seam = container.querySelector('[data-seam-index="1"]')!
    await revealControls(seam)
    fireEvent.click(seam.querySelector('button[aria-label="删除下方所有片段"]')!)
    await waitFor(() => expect(loadAllFor).toHaveBeenCalledTimes(1))
    await waitFor(() => {
      const planCall = calls.find(([url]) => url.includes('context-os.plan-remove'))
      expect(planCall).toBeTruthy()
      const body = JSON.parse(String(planCall![1].body)) as { placementIds: string[] }
      expect(body.placementIds).toEqual(['p1', 'p2', 'p3', 'p4'])
    })
  })
})
