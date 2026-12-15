import { act, cleanup, render } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { WindowedBlock } from '../../src/client/context-os/WindowedBlock.tsx'

afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('retains measured anchors, active drafts and distinct placements while scrolling', () => {
  let intersect: (entries: { target: Element; isIntersecting: boolean }[]) => void
  let resize: (entries: { target: Element; contentRect: { height: number } }[]) => void
  const disconnect = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof intersect) { intersect = callback }
    observe() {}
    unobserve() {}
    disconnect = disconnect
  })
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: typeof resize) { resize = callback }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const node = { nodeId: 'same', kind: 'user' as const, pinned: false, omitted: false, title: 'message', updatedAt: 0, estimatedTokens: 1, body: {} }
  const rows = (retain: boolean) => <>{['a', 'b'].map((pid, index) => (
    <WindowedBlock key={pid} node={{ ...node, placementId: pid }} occurrenceKey={pid} index={index}
      turn={4} initial={false} retain={retain && index === 0}>
      {() => <textarea defaultValue={pid} />}
    </WindowedBlock>
  ))}</>
  const { container, rerender, unmount } = render(rows(false))
  const first = container.querySelector('[data-placement-id="a"]')!
  expect(first.getAttribute('data-chat-turn')).toBe('4')
  act(() => intersect([{ target: first, isIntersecting: true }]))
  resize([{ target: first, contentRect: { height: 247 } }])
  const draft = first.querySelector('textarea')!
  draft.value = 'unsaved'
  rerender(rows(true))
  act(() => intersect([{ target: first, isIntersecting: false }]))
  expect(first.querySelector('textarea')?.value).toBe('unsaved')
  rerender(rows(false))
  expect(container.querySelectorAll('textarea')).toHaveLength(0)
  expect((first as HTMLElement).style.height).toBe('247px')
  act(() => intersect([{ target: first, isIntersecting: true }]))
  expect(first.querySelector('textarea')?.value).toBe('a')
  expect(container.querySelector('[data-placement-id="b"]')).toBeTruthy()
  unmount()
  expect(disconnect).toHaveBeenCalledOnce()
})


it('compensates only the remaining viewport shift as placeholders above the reader mount', () => {
  let intersect: (entries: { target: Element; isIntersecting: boolean }[]) => void
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: typeof intersect) { intersect = callback }
    observe() {}
    unobserve() {}
    disconnect() {}
  })
  const { container } = render(<div data-conversation-scroll=""><div>
    {['above', 'anchor'].map((pid, index) => (
      <WindowedBlock key={pid} node={{ nodeId: pid, placementId: pid, kind: 'assistant', title: '',
        pinned: false, omitted: false, updatedAt: 1, estimatedTokens: 1, body: {} }} occurrenceKey={pid} index={index}
        turn={1} initial={false} retain={false}>
        {() => <span>actual text</span>}
      </WindowedBlock>
    ))}
  </div></div>)
  const scroll = container.firstElementChild as HTMLElement
  const [above, anchor] = Array.from(scroll.querySelectorAll<HTMLElement>('[data-window-placeholder]'))
  scroll.scrollTop = 130
  above!.getBoundingClientRect = () => new DOMRect(0, -scroll.scrollTop, 500, above!.firstChild ? 70 : 120)
  anchor!.getBoundingClientRect = () => new DOMRect(0, (above!.firstChild ? 70 : 120) - scroll.scrollTop, 500, 70)
  act(() => {
    intersect([{ target: above!, isIntersecting: true }, { target: anchor!, isIntersecting: true }])
    scroll.scrollTop -= 20 // browser already compensated part of the 50px height difference
  })
  expect(anchor!.getBoundingClientRect().top).toBe(-10)
  expect(scroll.scrollTop).toBe(80)
})
