// @vitest-environment jsdom
import { createRef, useMemo, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
import { mockReducedMotion } from './fixtures/context-flow.tsx'
import { AccordionBranchRail } from '../../src/client/context-os/AccordionBranchRail.tsx'
import {
  ContextHighlightContext,
  EMPTY_HIGHLIGHT_STATE,
  EMPTY_VIEWPORT_RANGE,
  createForkFlipRegistry,
  type ContextHighlightController,
  type ViewportVisibleRange,
} from '../../src/client/context-os/highlight.ts'
import type { ReconciledFlowItem } from '../../src/client/context-os/reconcile-step.ts'
import type { ChainNodeView, SiblingOption } from '../../src/client/context-os/types.ts'

interface RafController {
  now: number
  pendingCount: () => number
  advanceTo: (nextTime: number) => void
  advanceBy: (deltaMs: number) => void
  restore: () => void
}

function installControlledRaf(initialNow = 1000): RafController {
  let currentNow = initialNow
  let nextId = 1
  const callbacks = new Map<number, FrameRequestCallback>()

  const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => currentNow)
  const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
    const id = nextId++
    callbacks.set(id, cb)
    return id
  })
  const cafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id: number) => {
    callbacks.delete(id)
  })

  const runFrameAt = (nextTime: number): void => {
    currentNow = nextTime
    const batch = Array.from(callbacks.entries())
    callbacks.clear()
    for (const [, cb] of batch) cb(currentNow)
  }

  return {
    get now() { return currentNow },
    pendingCount: () => callbacks.size,
    advanceTo: (nextTime: number) => { act(() => { runFrameAt(nextTime) }) },
    advanceBy: (deltaMs: number) => { act(() => { runFrameAt(currentNow + deltaMs) }) },
    restore: () => {
      callbacks.clear()
      perfSpy.mockRestore()
      rafSpy.mockRestore()
      cafSpy.mockRestore()
    },
  }
}

function makeUserNode(id: string, text: string, extra: Partial<ChainNodeView> = {}): ChainNodeView {
  return {
    placementId: `pl-${id}`, nodeId: `node-${id}`, kind: 'user', title: text,
    pinned: true, omitted: false, updatedAt: 1_700_000_000_000, estimatedTokens: 10, body: { text },
    ...extra,
  }
}

function makeGroupWithUsers(groupId: string, childUserIds: readonly string[]): ChainNodeView {
  return {
    placementId: `pl-${groupId}`, nodeId: `node-${groupId}`, kind: 'container', title: `组 ${groupId}`,
    pinned: true, omitted: false, updatedAt: 1_700_000_000_000, estimatedTokens: 30, body: { text: `summary-${groupId}` },
    children: childUserIds.map((uid) => ({
      nodeId: `node-${uid}`, kind: 'user' as const, title: `子用户 ${uid}`,
      pinned: true, omitted: false, updatedAt: 1_700_000_000_000, estimatedTokens: 10, body: { text: `子用户 ${uid}` },
    })),
  }
}

function makeCommitted(occurrenceKey: string, node: ChainNodeView): ReconciledFlowItem {
  return { kind: 'committed', occurrenceKey, node }
}

function makeForkSiblings(parentId: string, activeIndex = 0): ChainNodeView['siblings'] {
  const items: SiblingOption[] = [
    { id: `${parentId}-a`, tipPlacementId: `${parentId}-tip-a`, title: '分支 A', active: activeIndex === 0 },
    { id: `${parentId}-b`, tipPlacementId: `${parentId}-tip-b`, title: '分支 B', active: activeIndex === 1 },
  ]
  return { parentId, activeIndex, total: items.length, items }
}

function installInnerGeometryMock(container: HTMLElement): void {
  const innerScroller = container.querySelector<HTMLElement>('.innerScroller')
  const innerContent = container.querySelector<HTMLElement>('.innerContent')
  if (!innerScroller || !innerContent) return
  Object.defineProperty(innerScroller, 'clientHeight', { configurable: true, get: () => 300 })
  Object.defineProperty(innerScroller, 'scrollHeight', { configurable: true, get: () => 160 })

  const makeRect = (top: number, height: number): DOMRect =>
    ({ top, bottom: top + height, left: 0, right: 28, width: 28, height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect

  vi.spyOn(innerContent, 'getBoundingClientRect').mockImplementation(() => makeRect(100, 160))
  const groups = Array.from(innerContent.children) as HTMLElement[]
  const computeGroupTop = (targetPlaceholder: HTMLElement): number => {
    let y = 0
    for (const group of groups) {
      const band = group.querySelector<HTMLElement>('[data-rail-segment]')
      if (band) {
        const inlineH = band.style.height
        y += inlineH && inlineH.endsWith('px') ? Number.parseFloat(inlineH) : band.querySelectorAll('.barRow').length * 10
      }
      const ph = group.querySelector<HTMLElement>('.innerForkPlaceholder')
      if (ph === targetPlaceholder) return y
      if (ph) y += 10
    }
    return y
  }
  for (const ph of Array.from(innerContent.querySelectorAll<HTMLElement>('.innerForkPlaceholder'))) {
    vi.spyOn(ph, 'getBoundingClientRect').mockImplementation(() => makeRect(100 + computeGroupTop(ph), 10))
  }
}

function RailHarness({
  items,
  visibleUsers = new Set<string>(),
  viewport = EMPTY_VIEWPORT_RANGE,
}: {
  readonly items: readonly ReconciledFlowItem[]
  readonly visibleUsers?: ReadonlySet<string>
  readonly viewport?: ViewportVisibleRange
}): ReactElement {
  const scrollContainerRef = useMemo(() => createRef<HTMLDivElement>(), [])
  const flowColumnRef = useMemo(() => createRef<HTMLDivElement>(), [])
  const flipRegistry = useMemo(() => createForkFlipRegistry(), [])

  const controller = useMemo<ContextHighlightController>(
    () => ({
      state: { ...EMPTY_HIGHLIGHT_STATE, viewport, visibleUsers },
      branchSwitch: null,
      requestBranchSwitch: () => {},
      selectFlowRange: () => {},
      registerSelectFlowRange: () => {},
      setLinkedHover: () => {},
      clearLinkedHoverIfSource: () => {},
      setViewportRange: () => {},
      setSelection: () => {},
      setActionPreview: () => {},
      setVisibleUser: () => {},
      flipRegistry,
    }),
    [viewport, visibleUsers, flipRegistry],
  )

  return (
    <ContextHighlightContext.Provider value={controller}>
      <div ref={scrollContainerRef}>
        <div ref={flowColumnRef} />
        <AccordionBranchRail
          reconciledItems={items}
          nativeRailItems={[]}
          activeTurn={null}
          busyTurn={null}
          scrollContainerRef={scrollContainerRef}
          flowColumnRef={flowColumnRef}
          onNavigateTurn={() => {}}
          onSwitchBranch={() => {}}
        />
      </div>
    </ContextHighlightContext.Provider>
  )
}

function makeViewportForKeys(keys: readonly string[], forks: readonly string[] = []): ViewportVisibleRange {
  return {
    occurrenceKeys: new Set(keys),
    placementIds: new Set(),
    forkPlacementIds: new Set(forks),
    anchorOccurrenceKey: keys[0] ?? null,
    anchorForkPlacementId: forks[0] ?? null,
  }
}

let activeRaf: RafController | null = null
let restoreMatchMedia: (() => void) | null = null

afterEach(() => {
  cleanup()
  activeRaf?.restore()
  activeRaf = null
  restoreMatchMedia?.()
  restoreMatchMedia = null
  vi.restoreAllMocks()
})

describe('AccordionBranchRail intra-segment height animations', () => {
  it('animates 0 -> N expansion, syncs inner fork dot position, and clears inline styles on settle', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(1000)

    const groupOcc = 'occ-grp-0'
    const childKeys = [`${groupOcc}/c0:node-g0`, `${groupOcc}/c1:node-g1`, `${groupOcc}/c2:node-g2`]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grp0', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分支后用户 1', { siblings: makeForkSiblings('fork-0', 0) })),
      makeCommitted('occ-u2', makeUserNode('u2', '分支后用户 2')),
    ]
    const vp = makeViewportForKeys(['occ-u1', ...childKeys], ['fork-0'])

    const { container, rerender } = render(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    activeRaf.advanceBy(16)
    expect(activeRaf.pendingCount()).toBe(0)

    const expandStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)

    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0).not.toBeNull()
    expect(seg0.style.height).toBe('0px')
    expect(activeRaf.pendingCount()).toBeGreaterThan(0)

    installInnerGeometryMock(container)
    activeRaf.advanceTo(expandStart + 105)
    const midH = Number.parseFloat(seg0.style.height)
    expect(midH).toBeGreaterThan(0)
    expect(midH).toBeLessThan(30)
    const dotSlot = container.querySelector<HTMLElement>('.innerDotSlot')!
    expect(dotSlot.style.transform).toContain(`${midH}px`)

    activeRaf.advanceTo(expandStart + 210)
    expect(seg0.style.height).toBe('')
    expect(seg0.style.opacity).toBe('')
    expect(dotSlot.style.transform).toBe('translate3d(0, 30px, 0)')
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('keeps segmentBand mounted during N -> 0 collapse and unmounts cleanly on settle (with or without forks)', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(3000)

    const groupOcc = 'occ-grp-n0'
    const childKeys = [`${groupOcc}/c0:node-g0`, `${groupOcc}/c1:node-g1`, `${groupOcc}/c2:node-g2`]
    const itemsWithFork: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grpn0', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户 1', { siblings: makeForkSiblings('fork-n0', 0) })),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-n0'])

    const { container, rerender, unmount } = render(<RailHarness items={itemsWithFork} visibleUsers={new Set(childKeys)} viewport={vp} />)
    installInnerGeometryMock(container)

    rerender(<RailHarness items={itemsWithFork} visibleUsers={new Set()} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    expect(seg0!.dataset.railExiting).toBe('true')
    expect(seg0!.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(3)

    activeRaf.advanceTo(3105)
    expect(Number.parseFloat(seg0!.style.height)).toBeLessThan(30)
    activeRaf.advanceTo(3210)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    expect(activeRaf.pendingCount()).toBe(0)
    unmount()

    // Forkless rail also stays mounted through collapse and unmounts the entire rail after settle
    const forklessItems: ReconciledFlowItem[] = [makeCommitted(groupOcc, makeGroupWithUsers('grpsingle', ['g0', 'g1', 'g2']))]
    const forklessVp = makeViewportForKeys(childKeys)
    const { container: c2, rerender: rerender2 } = render(<RailHarness items={forklessItems} visibleUsers={new Set(childKeys)} viewport={forklessVp} />)
    expect(c2.querySelector('[data-accordion-rail="true"]')).not.toBeNull()
    const collapseStart = activeRaf.now
    rerender2(<RailHarness items={forklessItems} visibleUsers={new Set()} viewport={forklessVp} />)
    expect(c2.querySelector('[data-rail-segment="seg:0"]')).not.toBeNull()
    activeRaf.advanceTo(collapseStart + 210)
    expect(c2.querySelector('[data-accordion-rail="true"]')).toBeNull()
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('reverses smoothly mid-flight on rapid N -> 0 -> N toggle without jumping or locking', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(4000)

    const groupOcc = 'occ-grp-rev'
    const childKeys = [`${groupOcc}/c0:node-g0`, `${groupOcc}/c1:node-g1`, `${groupOcc}/c2:node-g2`, `${groupOcc}/c3:node-g3`]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grprev', ['g0', 'g1', 'g2', 'g3'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户', { siblings: makeForkSiblings('fork-rev', 0) })),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-rev'])

    const { container, rerender } = render(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!

    activeRaf.advanceTo(4070)
    const midH = Number.parseFloat(seg0.style.height)
    expect(midH).toBeGreaterThan(5)
    expect(midH).toBeLessThan(35)

    // Interrupt mid-collapse by expanding back -> stays anchored near midH instead of snapping
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    expect(Number.parseFloat(seg0.style.height)).toBeCloseTo(midH, 1)
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(4)

    activeRaf.advanceTo(4175)
    expect(Number.parseFloat(seg0.style.height)).toBeGreaterThan(midH)

    activeRaf.advanceTo(4280)
    expect(seg0.style.height).toBe('')
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('skips rAF animation and snaps directly when prefers-reduced-motion is enabled', () => {
    restoreMatchMedia = mockReducedMotion(true)
    activeRaf = installControlledRaf(5000)

    const groupOcc = 'occ-grp-rm'
    const childKeys = [`${groupOcc}/c0:node-g0`, `${groupOcc}/c1:node-g1`, `${groupOcc}/c2:node-g2`]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grprm', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户', { siblings: makeForkSiblings('fork-rm', 0) })),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-rm'])

    const { container, rerender } = render(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.style.height).toBe('')
    activeRaf.advanceBy(50)
    expect(activeRaf.pendingCount()).toBe(0)

    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    activeRaf.advanceBy(50)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('does not animate on branchSignature switch or when bar counts exceed the 420px cap', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(6000)

    // 1) Branch switch snaps without spurious animation
    const branchAItems: ReconciledFlowItem[] = [
      makeCommitted('occ-a0', makeUserNode('a0', '分支 A 用户 1')),
      makeCommitted('occ-a1', makeUserNode('a1', '分支 A 用户 2')),
      makeCommitted('occ-a2', makeUserNode('a2', '分支 A 分叉后', { siblings: makeForkSiblings('fork-br', 0) })),
    ]
    const branchBItems: ReconciledFlowItem[] = [
      makeCommitted('occ-b0', makeUserNode('b0', '分支 B 用户 1')),
      makeCommitted('occ-b1', makeUserNode('b1', '分支 B 分叉后', { siblings: makeForkSiblings('fork-br', 1) })),
    ]
    const { container, rerender, unmount } = render(
      <RailHarness items={branchAItems} viewport={makeViewportForKeys(['occ-a0', 'occ-a2'], ['fork-br'])} />,
    )
    activeRaf.advanceBy(16)
    rerender(<RailHarness items={branchBItems} viewport={makeViewportForKeys(['occ-b0', 'occ-b1'], ['fork-br'])} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.style.height).toBe('')
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    activeRaf.advanceBy(50)
    expect(activeRaf.pendingCount()).toBe(0)
    unmount()

    // 2) Above 420px cap (45 -> 48 bars) does not animate
    const baseUsers = Array.from({ length: 45 }, (_, i) => makeCommitted(`occ-u-${i}`, makeUserNode(`u-${i}`, `用户 ${i}`)))
    const groupOcc = 'occ-grp-cap'
    const extraChildKeys = [`${groupOcc}/c0:node-e0`, `${groupOcc}/c1:node-e1`, `${groupOcc}/c2:node-e2`]
    const capItems: ReconciledFlowItem[] = [...baseUsers, makeCommitted(groupOcc, makeGroupWithUsers('grpcap', ['e0', 'e1', 'e2']))]
    const vp = makeViewportForKeys(['occ-u-0'])
    const { container: c2, rerender: rerender2 } = render(<RailHarness items={capItems} visibleUsers={new Set()} viewport={vp} />)
    activeRaf.advanceBy(16)
    rerender2(<RailHarness items={capItems} visibleUsers={new Set(extraChildKeys)} viewport={vp} />)
    const capSeg = c2.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(capSeg.querySelectorAll('[data-rail-bar]').length).toBe(48)
    expect(capSeg.style.height).toBe('')
    activeRaf.advanceBy(50)
    expect(activeRaf.pendingCount()).toBe(0)
  })
})
