import { useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { ChainNodeView } from './types.ts'

type VisibilityListener = (visible: boolean) => void

export function shouldWindowBlocks(count: number): boolean {
  return count > 80 && typeof IntersectionObserver === 'function' && typeof ResizeObserver === 'function'
}

// Rows have the same list parent. Resolve its scroll container once per list.
const windows = new WeakMap<Element, {
  anchor?: { element: Element; scroller: HTMLElement; viewportTop: number }
  observer: IntersectionObserver
  sizes: ResizeObserver
  listeners: Map<Element, VisibilityListener>
  heights: Map<Element, { current: number }>
}>()

function observeRow(element: HTMLElement, listener: VisibilityListener, height: { current: number }) {
  const key = element.parentElement!
  let group = windows.get(key)
  if (!group) {
    let root: HTMLElement | null = key.closest('[data-conversation-scroll]') ?? key
    while (root && !root.hasAttribute('data-conversation-scroll') && !/^(auto|scroll|overlay)$/.test(getComputedStyle(root).overflowY)) root = root.parentElement
    const listeners = new Map<Element, VisibilityListener>()
    const heights = new Map<Element, { current: number }>()
    const observer = new IntersectionObserver(entries => {
      // The body's page commit and the subsequent placeholder swaps are separate layouts.
      // Measure only the residual viewport shift after native scroll anchoring, once per batch.
      // Never pin a top anchor while the reader is following the bottom of the transcript.
      if (root && group && entries.some(entry => entry.isIntersecting && entry.target.hasAttribute('data-window-placeholder'))) {
        const hasOverflow = root.scrollHeight > root.clientHeight + 1
        const followingBottom =
          Boolean(root.closest('[data-chat-following-tail]'))
          || (hasOverflow && root.scrollHeight - root.clientHeight - root.scrollTop <= 24)
        if (!followingBottom) {
          const top = root.getBoundingClientRect().top
          const anchor = Array.from(key.children).find(row => listeners.has(row) && row.getBoundingClientRect().bottom > top)
          if (anchor) group.anchor = { element: anchor, scroller: root, viewportTop: anchor.getBoundingClientRect().top }
        }
      }
      for (const entry of entries) listeners.get(entry.target)?.(entry.isIntersecting)
    }, { root, rootMargin: '600px 0px' })
    const sizes = new ResizeObserver(entries => {
      for (const entry of entries) {
        const measured = heights.get(entry.target)
        if (measured && entry.contentRect.height) measured.current = entry.contentRect.height
      }
    })
    group = { observer, sizes, listeners, heights }
    windows.set(key, group)
  }
  group.listeners.set(element, listener)
  group.heights.set(element, height)
  group.observer.observe(element)
  group.sizes.observe(element)
  return () => {
    group.observer.unobserve(element)
    group.sizes.unobserve(element)
    group.heights.delete(element)
    group.listeners.delete(element)
    if (group.listeners.size === 0) {
      group.observer.disconnect()
      group.sizes.disconnect()
      windows.delete(key)
    }
  }
}

interface WindowedBlockProps {
  node: ChainNodeView
  occurrenceKey: string
  index: number
  turn: number | undefined
  initial: boolean
  retain: boolean
  children: () => ReactElement
}

/** Keep the host's scroll and selection anchors addressable even when a row is unmounted. */
export function WindowedBlock({ node, occurrenceKey, index, turn, initial, retain, children }: WindowedBlockProps) {
  const ref = useRef<HTMLDivElement>(null)
  const height = useRef(node.kind === 'assistant' ? 120 : node.kind === 'user' ? 72 : 32)
  const [visible, setVisible] = useState(initial)
  const mounted = retain || visible

  useLayoutEffect(() => observeRow(ref.current!, setVisible, height), [])
  useLayoutEffect(() => {
    const group = windows.get(ref.current!.parentElement!)
    if (!group?.anchor) return
    const { element, scroller, viewportTop } = group.anchor
    delete group.anchor
    if (!element.isConnected) return
    const delta = element.getBoundingClientRect().top - viewportTop
    if (Math.abs(delta) >= 0.5) scroller.scrollTop += delta
  }, [mounted])

  return mounted ? <div ref={ref}>{children()}</div> : (
    <div ref={ref} style={{ height: height.current }} data-window-placeholder=""
      data-context-block={occurrenceKey} data-chat-anchor-key={occurrenceKey} data-chat-flow-key={occurrenceKey}
      data-placement-id={node.placementId} data-chat-turn={turn ?? node.origin?.turn}
      data-top-block-index={index} data-scope-key="root" data-scope-index={index} />
  )
}
