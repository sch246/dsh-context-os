import type { RailJumpAlign } from '../HandleVisibilitySetting.tsx'

function resolveRealScrollContainer(target: HTMLElement, scrollerHint: HTMLElement | null): HTMLElement | null {
  const annotated =
    target.closest<HTMLElement>('[data-conversation-scroll]')
    ?? scrollerHint?.closest<HTMLElement>('[data-conversation-scroll]')
  if (annotated) return annotated

  if (scrollerHint && scrollerHint.scrollHeight > scrollerHint.clientHeight + 1) {
    return scrollerHint
  }

  let cur: HTMLElement | null = target.parentElement
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur)
    const oy = style.overflowY
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay') && cur.scrollHeight > cur.clientHeight + 1) {
      return cur
    }
    cur = cur.parentElement
  }
  return scrollerHint
}

/**
 * Scroll `target` inside the conversation viewport according to the user's preferred alignment:
 * - `'top'`: align the top edge of `target` to the top of the viewport.
 * - `'bottom-center'`: align the bottom edge of `target` to the vertical center of the viewport.
 */
export function scrollElementToAlignedPosition(
  target: HTMLElement,
  scrollerHint: HTMLElement | null,
  align: RailJumpAlign,
  behavior: ScrollBehavior,
): void {
  if (align === 'top' && typeof target.scrollIntoView === 'function') {
    target.scrollIntoView({ behavior, block: 'start', inline: 'nearest' })
    return
  }
  const scroller = resolveRealScrollContainer(target, scrollerHint)
  if (!scroller || scroller.clientHeight <= 0) {
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior, block: align === 'top' ? 'start' : 'end' })
    }
    return
  }

  const scrollerRect = scroller.getBoundingClientRect()
  const body = target.dataset.contextKind === 'user' ? target.querySelector('[data-message-bubble]')
    : target.dataset.contextKind === 'assistant' ? target.querySelector('[data-assistant-content]') : null
  const targetRect = (body ?? target).getBoundingClientRect()
  const targetTop = scroller.scrollTop + (targetRect.top - scrollerRect.top - scroller.clientTop)
  const targetBottom = targetTop + targetRect.height

  const rawTop = align === 'bottom-center'
    ? targetBottom - scroller.clientHeight / 2
    : targetTop

  const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  const nextTop = Math.max(0, Math.min(maxScroll, rawTop))

  if (typeof scroller.scrollTo === 'function') {
    scroller.scrollTo({ top: nextTop, behavior })
  } else {
    scroller.scrollTop = nextTop
  }
}
