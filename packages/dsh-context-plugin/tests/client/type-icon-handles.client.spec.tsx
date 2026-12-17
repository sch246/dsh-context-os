// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ContextBlock, type ContextBlockProps } from '../../src/client/context-os/ContextBlock.tsx'
import { DiagnosticBlockRow } from '../../src/client/context-os/DiagnosticBlockRow.tsx'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'
import { NativeLeadingHandle } from './fixtures/leading-handle.tsx'
import { makeTranslate, zh } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>()
  return {
    ...original,
    IconBrowseOutlineRegular: () => <span data-testid="system-icon" />,
    IconContextInjectionOutlineRegular: () => <span data-testid="runtime-icon" />,
    IconDeliverDocRegular: () => <span data-testid="file-icon" />,
    IconListPenOutlineRegular: () => <span data-testid="note-icon" />,
    IconPinFillRegular: () => <span data-testid="pin-icon" />,
  }
})

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers() })

function propsFor(kind: ChainNodeView['kind'], pinned = false): ContextBlockProps {
  return {
    sessionId: 'handles', occurrenceKey: 'pl:one', topIndex: 0,
    node: { kind, nodeId: 'one', placementId: 'one', title: 'Type title', pinned,
      omitted: false, updatedAt: 1, estimatedTokens: 5, body: { text: 'Type body' } },
    editable: true, busy: false, hasClipboard: false,
    nodeStore: { get: () => undefined, values: () => [] } as never,
    renderSlot: (() => null) as never, renderFactorySlot: (() => null) as never,
    useGroupAction: (() => ({ current: null })) as never,
    t: makeTranslate(zh, commonZh), cwd: '/tmp', openFile: vi.fn(), inspectCall: undefined,
    forkAt: vi.fn(), loadImage: vi.fn() as never,
    collapsedMap: {}, onSetCollapsed: vi.fn(), edits: new Map(), editKey: 'one',
    onStartEdit: vi.fn(), onCancelEdit: vi.fn(), onCommitEdit: vi.fn(), onDeleteSide: vi.fn(),
    activeSelection: null, selectionLayoutVersion: '1',
    hoveredSeam: null, seamAnchor: null, seamDragState: null,
    onHoverSeam: vi.fn(), onSeamDragStart: vi.fn(), onSeamPointerMove: vi.fn(), onSeamPointerEnd: vi.fn(),
    onSeamClick: vi.fn(), onSelectAbove: vi.fn(), onSelectBelow: vi.fn(), onInsertAtSeam: vi.fn(), onPasteAtSeam: vi.fn(),
    onDragSourceStart: vi.fn(), onDragSourceEnd: vi.fn(), onDropAtTarget: vi.fn(), baseRevision: 1,
    onBlockClick: vi.fn(), onRecordShiftAnchor: vi.fn(), onSwitchBranch: vi.fn(), onTogglePin: vi.fn(),
    onUngroup: vi.fn(), onSummarizePlacement: vi.fn(), onCopyNodes: vi.fn(), onDeletePlacement: vi.fn(),
    onDeleteGroupChild: vi.fn(), onUnfoldSummary: vi.fn(), onHoverBlockPreview: vi.fn(),
    onTempGroupPreviewChange: vi.fn(), onSolidifySelection: vi.fn(), onTogglePinSelection: vi.fn(),
    onCopySelection: vi.fn(), onBatchDeleteSelection: vi.fn(), onClearSelection: vi.fn(),
  }
}

describe('message handles', () => {
  function message(role: 'user' | 'assistant', height: number) {
    const props = propsFor(role)
    vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockReturnValue(height)
    const { container } = render(
      <div data-conversation-scroll="">
        <ContextBlock {...props} collapsedMap={{ 'pl:one': true }}
          renderFactorySlot={() => <div data-message-bubble="">用户正文</div>}
          renderSlot={() => <div>助手正文</div>} />
      </div>,
    )
    const handle = screen.getByRole('button', { name: /上下文把手/ })
    const rail = handle.closest<HTMLElement>('[data-handle-rail]')!
    rail.scrollIntoView = vi.fn()
    vi.spyOn(container.firstElementChild!, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 80, 600, 400))
    const position = vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 79, 28, height))
    return { props, handle, rail, position, container }
  }

  it.each(['user', 'assistant'] as const)('locates a scrolled %s before toggling its preview', role => {
    const { props, handle, rail, position, container } = message(role, 600)
    if (role === 'user') fireEvent.click(screen.getByRole('button', { name: '展开完整消息' }))
    expect(screen.queryByRole('button', { name: '收起消息' })).toBeNull()
    fireEvent.click(handle)
    expect(rail.scrollIntoView).toHaveBeenCalledOnce()
    expect(container.querySelector('[data-message-preview]')).toBeNull()
    position.mockReturnValue(new DOMRect(0, 80, 28, 600))
    fireEvent.click(handle)
    expect(container.querySelector('[data-message-preview]')).toBeTruthy()
    expect(screen.getByRole('button', { name: '展开完整消息' })).toBeTruthy()
    fireEvent.click(handle)
    expect(container.querySelector('[data-message-preview]')).toBeNull()
    expect(props.onSetCollapsed).not.toHaveBeenCalled()
  })

  it.each([['user', 168], ['assistant', 288]] as const)('only locates %s at the threshold', (role, height) => {
    const { props, handle, rail, position, container } = message(role, height)
    position.mockReturnValue(new DOMRect(0, 150, 28, height))
    fireEvent.click(handle)
    expect(rail.scrollIntoView).toHaveBeenCalledOnce()
    expect(handle.hasAttribute('aria-expanded')).toBe(false)
    expect(container.querySelector('[data-message-bubble], [data-assistant-content]')).toBeTruthy()
    expect(container.querySelector('[data-message-preview]')).toBeNull()
    expect(props.onSetCollapsed).not.toHaveBeenCalled()
  })

  it('offers just one inline dismissal for diagnostics', () => {
    const dismiss = vi.fn()
    const { container } = render(<DiagnosticBlockRow occurrenceKey="one" dismissKey="retry" kindLabel="重试" onDismiss={dismiss}>重试中</DiagnosticBlockRow>)
    expect(container.querySelector('[data-handle-rail]')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /删除此重试/ }))
    expect(dismiss).toHaveBeenCalledWith('retry')
  })
})

describe('host leading handle integration', () => {
  const call = (callId: string) => ({ callId, name: 'read', arguments: '{}' })
  const cases: readonly [ChainNodeView['kind'], Partial<ChainNodeView>, string][] = [
    ['reasoning', {}, 'assistant-step'],
    ['context', {}, 'context'],
    ['context', { trigger: true, messageSource: { kind: 'schedule' } }, 'turn-trigger'],
    ['tool-pair', { body: { toolPair: { call: call('c1'), result: { callId: 'c1', name: 'read', content: 'result' } } } }, 'tool-call'],
    ['tool-exchange', { body: { toolExchange: { calls: [call('c1'), call('c2')], results: [], reasoning: 'thinking' } } }, 'tool-call'],
  ]

  function hostProps(kind: ChainNodeView['kind'], overrides: Partial<ChainNodeView> = {}) {
    const base = propsFor(kind, true)
    const props = { ...base, node: { ...base.node, ...overrides } }
    const received: Array<{ entryKey: string; leadingHandle: unknown }> = []
    props.renderSlot = (_slot, owner, options) => {
      received.push({ entryKey: options.entryKey, leadingHandle: owner.leadingHandle })
      const name = owner.node.kind === 'tool-call' ? owner.node.data.root.callId : options.entryKey
      return <NativeLeadingHandle options={owner.leadingHandle} name={name} />
    }
    return { props, received }
  }

  it.each(cases)('passes %s original-icon handles through the host slot without a duplicate plugin rail', (kind, overrides, entryKey) => {
    const { props, received } = hostProps(kind, overrides)
    const { container } = render(<ContextBlock {...props} />)
    expect(received.some((row) => row.entryKey === entryKey && row.leadingHandle)).toBe(true)
    expect(container.querySelector('[data-handle-rail]')).toBeNull()
    const handle = container.querySelector<HTMLButtonElement>('[data-leading-handle]')!
    expect(handle).toBeTruthy()
    expect(handle.hasAttribute('data-pinned')).toBe(true)
    expect(handle.draggable).toBe(true)
    expect(handle.closest<HTMLElement>('[data-leading-handle-rail]')!.style.getPropertyValue('--dsh-leading-handle-sticky-top')).toBe('var(--dsh-context-sticky-top, 8px)')
    fireEvent.click(handle)
    expect(props.onSetCollapsed).toHaveBeenCalledOnce()
    expect(props.onRecordShiftAnchor).toHaveBeenCalledOnce()
    fireEvent.click(handle, { shiftKey: true })
    expect(props.onSetCollapsed).toHaveBeenCalledOnce()
    expect(props.onBlockClick).toHaveBeenCalledOnce()
    fireEvent.focus(handle)
    fireEvent.click(screen.getByRole('button', { name: /取消钉住/ }))
    expect(props.onTogglePin).toHaveBeenCalledOnce()
  })

  it('anchors the host icon menu left, retains its hover grace and dispatches drag once', () => {
    vi.useFakeTimers()
    const { props } = hostProps('reasoning')
    const { container } = render(<ContextBlock {...props} />)
    const handle = container.querySelector<HTMLButtonElement>('[data-leading-handle]')!
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(new DOMRect(500, 100, 22, 22))
    fireEvent.mouseEnter(handle)
    act(() => vi.advanceTimersByTime(180))
    const menu = screen.getByRole('menu')
    expect(menu.style.left).toBe('496px')
    expect(menu.style.top).toBe('100px')
    fireEvent.mouseLeave(handle)
    act(() => vi.advanceTimersByTime(100))
    fireEvent.mouseEnter(menu)
    act(() => vi.advanceTimersByTime(180))
    expect(screen.getByRole('menu')).toBe(menu)
    const dataTransfer = { setData: vi.fn(), effectAllowed: '' }
    fireEvent.dragStart(handle, { dataTransfer })
    expect(props.onDragSourceStart).toHaveBeenCalledOnce()
    fireEvent.dragEnd(handle)
    expect(props.onDragSourceEnd).toHaveBeenCalledOnce()
  })

  it('keeps each legacy tool root tied to its own disclosure key', () => {
    const { props } = hostProps('tool-exchange', { body: { toolExchange: { calls: [call('first'), call('second')], results: [] } } })
    const { container } = render(<ContextBlock {...props} />)
    const handles = container.querySelectorAll<HTMLButtonElement>('[data-leading-handle]')
    expect(handles.length).toBe(2)
    fireEvent.click(handles[0]!)
    fireEvent.click(handles[1]!)
    const calls = vi.mocked(props.onSetCollapsed).mock.calls
    expect(calls[0]![0]).not.toBe(calls[1]![0])
    expect(calls[0]![0]).toContain('first')
    expect(calls[1]![0]).toContain('second')
  })

  it('scrolls to the clicked tool only when its native icon is stuck', () => {
    const { props } = hostProps('tool-exchange', { body: { toolExchange: { calls: [call('first'), call('second')], results: [] } } })
    const { container } = render(<ContextBlock {...props} />)
    const handle = container.querySelector<HTMLElement>('[data-native-leading="second"]')!
    const rail = handle.closest<HTMLElement>('[data-leading-handle-rail]')!
    rail.scrollIntoView = vi.fn()
    vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -340, 28, 800))
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 47, 22, 22))
    fireEvent.click(handle)
    expect(rail.scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: 'start' }))
    expect(props.onSetCollapsed).not.toHaveBeenCalled()
  })

  it.each([{ implicit: true }, { editable: false }])('preserves host icon disclosure but refuses unavailable menus', (constraint) => {
    const { props } = hostProps('context', 'implicit' in constraint ? { implicit: true } : {})
    if ('editable' in constraint) props.editable = false
    const { container } = render(<ContextBlock {...props} />)
    const handle = container.querySelector<HTMLButtonElement>('[data-leading-handle]')!
    expect(handle.draggable).toBe(false)
    fireEvent.focus(handle)
    expect(screen.queryByRole('menu')).toBeNull()
    fireEvent.click(handle)
    expect(props.onSetCollapsed).toHaveBeenCalledOnce()
  })
})

describe('plugin type icon handles', () => {
  it('returns to the start before folding, preserving Shift selection while stuck', () => {
    const props = propsFor('note')
    render(<ContextBlock {...props} />)
    const handle = screen.getByRole('button', { name: /上下文把手/ })
    const rail = handle.closest<HTMLElement>('[data-handle-rail]')!
    rail.scrollIntoView = vi.fn()
    const position = vi.spyOn(rail, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, -80, 28, 600))
    vi.spyOn(handle, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 47, 22, 22))
    fireEvent.click(handle, { shiftKey: true })
    expect(props.onBlockClick).toHaveBeenCalledOnce()
    expect(rail.scrollIntoView).not.toHaveBeenCalled()
    fireEvent.click(handle)
    expect(rail.scrollIntoView).toHaveBeenCalledOnce()
    expect(props.onSetCollapsed).not.toHaveBeenCalled()
    expect(props.onRecordShiftAnchor).not.toHaveBeenCalled()
    position.mockReturnValue(new DOMRect(0, 46, 28, 600))
    fireEvent.click(handle)
    expect(props.onSetCollapsed).toHaveBeenCalledOnce()
    expect(rail.scrollIntoView).toHaveBeenCalledOnce()
  })

  it.each([
    ['system', 'system-icon'], ['runtime-context', 'runtime-icon'], ['file-ref', 'file-icon'], ['note', 'note-icon'],
  ] as const)('keeps %s type identity on its single outer handle when pinned and collapsed', (kind, icon) => {
    const props = propsFor(kind, true)
    const view = render(<ContextBlock {...props} />)
    const handle = screen.getByRole('button', { name: /上下文把手/ })
    expect(handle.querySelector(`[data-testid="${icon}"]`)).toBeTruthy()
    expect(screen.queryByTestId('pin-icon')).toBeNull()
    expect(screen.getAllByTestId(icon)).toHaveLength(1)
    expect(handle.closest('[data-handle-rail]')).toBeTruthy()
    expect(handle.draggable).toBe(true)
    fireEvent.click(handle)
    expect(props.onSetCollapsed).toHaveBeenCalledOnce()
    const [key, collapsed] = vi.mocked(props.onSetCollapsed).mock.calls[0]!
    view.rerender(<ContextBlock {...props} collapsedMap={{ [key]: collapsed }} />)
    expect(screen.getAllByTestId(icon)).toHaveLength(1)
    expect(screen.getByRole('button', { name: /上下文把手/ }).closest('[data-handle-rail]')).toBeTruthy()
    fireEvent.focus(screen.getByRole('button', { name: /上下文把手/ }))
    fireEvent.click(screen.getByRole('button', { name: /取消钉住/ }))
    expect(props.onTogglePin).toHaveBeenCalledOnce()
  })

  it('preserves Shift selection and hover-menu grace across the outside gap', () => {
    vi.useFakeTimers()
    const props = propsFor('note')
    render(<ContextBlock {...props} />)
    const handle = screen.getByRole('button', { name: /上下文把手/ })
    fireEvent.click(handle, { shiftKey: true })
    expect(props.onBlockClick).toHaveBeenCalledOnce()
    expect(props.onSetCollapsed).not.toHaveBeenCalled()
    fireEvent.mouseEnter(handle)
    act(() => vi.advanceTimersByTime(180))
    const menu = screen.getByRole('menu')
    fireEvent.mouseLeave(handle)
    act(() => vi.advanceTimersByTime(100))
    expect(screen.getByRole('menu')).toBe(menu)
    fireEvent.mouseEnter(menu)
    act(() => vi.advanceTimersByTime(180))
    expect(screen.getByRole('menu')).toBe(menu)
  })

  it('leaves implicit runtime context without a menu or drag source', () => {
    const props = propsFor('runtime-context')
    render(<ContextBlock {...props} node={{ ...props.node, implicit: true }} />)
    const handle = screen.getByRole('button', { name: /上下文把手/ })
    expect(handle.draggable).toBe(false)
    expect(handle.hasAttribute('aria-haspopup')).toBe(false)
    fireEvent.focus(handle)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(screen.getAllByTestId('runtime-icon')).toHaveLength(1)
  })
})
