// @vitest-environment jsdom
import { createRef, useMemo, type ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup } from '@testing-library/react'
import { render } from './fixtures/render.tsx'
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
  flushAll: (stepMs?: number, maxSteps?: number) => void
  restore: () => void
}

function installControlledRaf(initialNow = 1000): RafController {
  let currentNow = initialNow
  let nextId = 1
  const callbacks = new Map<number, FrameRequestCallback>()

  const perfSpy = vi.spyOn(performance, 'now').mockImplementation(() => currentNow)
  const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
    const id = nextId
    nextId += 1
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
    for (const [, cb] of batch) {
      cb(currentNow)
    }
  }

  return {
    get now() {
      return currentNow
    },
    pendingCount: () => callbacks.size,
    advanceTo: (nextTime: number) => {
      act(() => {
        runFrameAt(nextTime)
      })
    },
    advanceBy: (deltaMs: number) => {
      act(() => {
        runFrameAt(currentNow + deltaMs)
      })
    },
    flushAll: (stepMs = 70, maxSteps = 20) => {
      for (let i = 0; i < maxSteps && callbacks.size > 0; i += 1) {
        act(() => {
          runFrameAt(currentNow + stepMs)
        })
      }
    },
    restore: () => {
      callbacks.clear()
      perfSpy.mockRestore()
      rafSpy.mockRestore()
      cafSpy.mockRestore()
    },
  }
}

function mockReducedMotion(matches: boolean): () => void {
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

function makeUserNode(id: string, text: string, extra: Partial<ChainNodeView> = {}): ChainNodeView {
  return {
    placementId: `pl-${id}`,
    nodeId: `node-${id}`,
    kind: 'user',
    title: text,
    pinned: true,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 10,
    body: { text },
    ...extra,
  }
}

function makeGroupWithUsers(groupId: string, childUserIds: readonly string[]): ChainNodeView {
  return {
    placementId: `pl-${groupId}`,
    nodeId: `node-${groupId}`,
    kind: 'container',
    title: `组 ${groupId}`,
    pinned: true,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 30,
    body: { text: `summary-${groupId}` },
    children: childUserIds.map((uid) => ({
      nodeId: `node-${uid}`,
      kind: 'user' as const,
      title: `子用户 ${uid}`,
      pinned: true,
      omitted: false,
      updatedAt: 1_700_000_000_000,
      estimatedTokens: 10,
      body: { text: `子用户 ${uid}` },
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
  return {
    parentId,
    activeIndex,
    total: items.length,
    items,
  }
}

/**
 * Make jsdom `.innerContent` and `.innerForkPlaceholder` report realistic Y positions
 * derived from preceding `.segmentBand` inline animated height (or live bar count * 10px),
 * so tests verify `syncInnerOverlay()` moves `.innerDotSlot` in lockstep with rAF frames.
 */
function installInnerGeometryMock(container: HTMLElement): void {
  const innerScroller = container.querySelector<HTMLElement>('.innerScroller')
  const innerContent = container.querySelector<HTMLElement>('.innerContent')
  if (!innerScroller || !innerContent) return

  Object.defineProperty(innerScroller, 'clientHeight', { configurable: true, get: () => 300 })
  Object.defineProperty(innerScroller, 'scrollHeight', { configurable: true, get: () => 160 })

  const makeRect = (top: number, height: number): DOMRect =>
    ({
      top,
      bottom: top + height,
      left: 0,
      right: 28,
      width: 28,
      height,
      x: 0,
      y: top,
      toJSON: () => ({}),
    }) as DOMRect

  vi.spyOn(innerContent, 'getBoundingClientRect').mockImplementation(() => makeRect(100, 160))

  const groups = Array.from(innerContent.children) as HTMLElement[]
  const computeGroupTop = (targetPlaceholder: HTMLElement): number => {
    let y = 0
    for (const group of groups) {
      const band = group.querySelector<HTMLElement>('[data-rail-segment]')
      if (band) {
        const inlineH = band.style.height
        if (inlineH && inlineH.endsWith('px')) {
          y += Number.parseFloat(inlineH)
        } else {
          const rows = band.querySelectorAll('.barRow').length
          y += rows * 10
        }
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

interface RailHarnessProps {
  readonly items: readonly ReconciledFlowItem[]
  readonly visibleUsers?: ReadonlySet<string>
  readonly viewport?: ViewportVisibleRange
}

function RailHarness({
  items,
  visibleUsers = new Set<string>(),
  viewport = EMPTY_VIEWPORT_RANGE,
}: RailHarnessProps): ReactElement {
  const scrollContainerRef = useMemo(() => createRef<HTMLDivElement>(), [])
  const flowColumnRef = useMemo(() => createRef<HTMLDivElement>(), [])
  const flipRegistry = useMemo(() => createForkFlipRegistry(), [])

  const controller = useMemo<ContextHighlightController>(
    () => ({
      state: {
        ...EMPTY_HIGHLIGHT_STATE,
        viewport,
        visibleUsers,
      },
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
  it('animates 0 -> N smoothly within the same expanded segment and syncs lower inner fork dot position', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(1000)

    const groupOcc = 'occ-grp-0'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grp0', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分支后用户 1', { siblings: makeForkSiblings('fork-0', 0) })),
      makeCommitted('occ-u2', makeUserNode('u2', '分支后用户 2')),
    ]
    // Keep both seg:0 and seg:1 inside targetZone by making fork-0 and occ-u1 visible,
    // and ensure seg:0 starts at 0 bars while seg:1 has 2 bars.
    const initialVp = makeViewportForKeys(['occ-u1', ...childKeys], ['fork-0'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set()} viewport={initialVp} />,
    )

    // Initial mount should not schedule segment height rAF animation (only viewport observer's one-shot rAF)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    expect(container.querySelector('[data-rail-segment="seg:1"]')).not.toBeNull()
    activeRaf.advanceBy(16)
    expect(activeRaf.pendingCount()).toBe(0)

    // Expand group inside seg:0 -> seg:0 transitions 0 -> 3 bars (0px -> 30px)
    // Both seg:0 and seg:1 are in viewport so targetZone covers [0, 1] and innerForks contains fork-0
    const expandStart = activeRaf.now
    rerender(
      <RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={initialVp} />,
    )

    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    // Immediately locked at 0px / opacity 0 before first rAF tick to prevent flash
    expect(seg0!.style.height).toBe('0px')
    expect(seg0!.style.opacity).toBe('0')
    expect(activeRaf.pendingCount()).toBeGreaterThan(0)

    installInnerGeometryMock(container)

    // Mid-flight frame at +105ms (t = 0.5, easeOutCubic(0.5) = 0.875 => 26.25px)
    activeRaf.advanceTo(expandStart + 105)
    expect(Number.parseFloat(seg0!.style.height)).toBeCloseTo(26.25, 1)
    expect(Number.parseFloat(seg0!.style.opacity)).toBeCloseTo(0.875, 2)
    expect(activeRaf.pendingCount()).toBeGreaterThan(0)
    const dotSlot = container.querySelector<HTMLElement>('.innerDotSlot')
    expect(dotSlot).not.toBeNull()
    expect(dotSlot!.style.transform).toBe('translate3d(0, 26.25px, 0)')

    // Final settle frame at +210ms (t = 1.0)
    activeRaf.advanceTo(expandStart + 210)
    expect(seg0!.style.height).toBe('')
    expect(seg0!.style.opacity).toBe('')
    expect(dotSlot!.style.transform).toBe('translate3d(0, 30px, 0)')
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('animates M -> N grow and N -> M shrink smoothly, keeping opacity stable and cleaning exiting bars after settle', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(2000)

    const groupOcc = 'occ-grp-m'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted('occ-u0', makeUserNode('u0', '顶部用户 0')),
      makeCommitted(groupOcc, makeGroupWithUsers('grpm', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '顶部用户 1')),
      makeCommitted('occ-u2', makeUserNode('u2', '分叉后用户', { siblings: makeForkSiblings('fork-m', 0) })),
    ]
    const vp = makeViewportForKeys(['occ-u0', 'occ-u1', 'occ-u2'], ['fork-m'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set()} viewport={vp} />,
    )

    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(2)
    expect(seg0.style.height).toBe('')
    activeRaf.advanceBy(16)
    expect(activeRaf.pendingCount()).toBe(0)

    // Grow 2 -> 5 bars (20px -> 50px)
    const growStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(5)
    expect(seg0.style.height).toBe('20px')
    expect(seg0.style.opacity).toBe('1')
    expect(seg0.querySelectorAll('.barRowEntering').length).toBe(3)
    expect(activeRaf.pendingCount()).toBeGreaterThan(0)

    activeRaf.advanceTo(growStart + 105)
    // 20 + (50 - 20) * 0.875 = 46.25
    expect(Number.parseFloat(seg0.style.height)).toBeCloseTo(46.25, 1)
    expect(Number.parseFloat(seg0.style.opacity)).toBeCloseTo(1, 2)

    activeRaf.advanceTo(growStart + 210)
    expect(seg0.style.height).toBe('')
    expect(seg0.style.opacity).toBe('')
    expect(seg0.querySelectorAll('.barRowEntering').length).toBe(0)

    // Shrink 5 -> 2 bars (50px -> 20px)
    const shrinkStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(2)
    // 3 non-interactive visual exiting bars fill the collapsing region
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(3)
    expect(seg0.style.height).toBe('50px')
    expect(seg0.style.opacity).toBe('1')

    activeRaf.advanceTo(shrinkStart + 105)
    // 50 + (20 - 50) * 0.875 = 23.75
    expect(Number.parseFloat(seg0.style.height)).toBeCloseTo(23.75, 1)

    activeRaf.advanceTo(shrinkStart + 210)
    expect(seg0.style.height).toBe('')
    expect(seg0.style.opacity).toBe('')
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('keeps segmentBand mounted during N -> 0 collapse and unmounts only after height reaches 0', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(3000)

    const groupOcc = 'occ-grp-n0'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grpn0', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户 1', { siblings: makeForkSiblings('fork-n0', 0) })),
      makeCommitted('occ-u2', makeUserNode('u2', '分叉后用户 2')),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-n0'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />,
    )

    const seg0Initial = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0Initial).not.toBeNull()
    expect(seg0Initial!.querySelectorAll('[data-rail-bar]').length).toBe(3)
    installInnerGeometryMock(container)

    // Collapse group: seg:0 drops from 3 -> 0 bars
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)

    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    // Must stay mounted on frame 0 instead of unmounting immediately
    expect(seg0).not.toBeNull()
    expect(seg0!.dataset.railExiting).toBe('true')
    expect(seg0!.querySelectorAll('[data-rail-bar]').length).toBe(0)
    expect(seg0!.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(3)
    expect(seg0!.style.height).toBe('30px')
    expect(seg0!.style.opacity).toBe('1')

    // Mid-collapse frame: height and opacity interpolate smoothly, fork dot glides upward
    activeRaf.advanceTo(3105)
    expect(Number.parseFloat(seg0!.style.height)).toBeCloseTo(3.75, 1)
    expect(Number.parseFloat(seg0!.style.opacity)).toBeCloseTo(0.125, 2)
    const dotSlot = container.querySelector<HTMLElement>('.innerDotSlot')
    expect(dotSlot).not.toBeNull()
    expect(dotSlot!.style.transform).toBe('translate3d(0, 3.75px, 0)')

    // After settle: seg:0 band is cleanly unmounted and dot rests at 0px
    activeRaf.advanceTo(3210)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    expect(dotSlot!.style.transform).toBe('translate3d(0, 0px, 0)')
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('reverses smoothly mid-flight when rapidly toggling N -> 0 -> N without jumping or locking', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(4000)

    const groupOcc = 'occ-grp-rev'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
      `${groupOcc}/c3:node-g3`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grprev', ['g0', 'g1', 'g2', 'g3'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户', { siblings: makeForkSiblings('fork-rev', 0) })),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-rev'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />,
    )

    // Start collapse 4 -> 0 (40px -> 0px) at t = 4000
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.style.height).toBe('40px')

    // Advance 70ms (rawT = 1/3, eased = 1 - (2/3)^3 = 19/27 ≈ 0.7037 => h ≈ 11.85px, o ≈ 0.296)
    activeRaf.advanceTo(4070)
    const midH = Number.parseFloat(seg0.style.height)
    const midO = Number.parseFloat(seg0.style.opacity)
    expect(midH).toBeGreaterThan(5)
    expect(midH).toBeLessThan(35)
    expect(midO).toBeGreaterThan(0.1)
    expect(midO).toBeLessThan(0.9)

    // Interrupt mid-collapse by expanding back to 4 bars at t = 4070
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    // Must stay anchored at midH/midO instead of snapping to 0px or 40px
    expect(Number.parseFloat(seg0.style.height)).toBeCloseTo(midH, 1)
    expect(Number.parseFloat(seg0.style.opacity)).toBeCloseTo(midO, 2)
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(4)

    // Advance 105ms into the reversed animation: should move monotonically up toward 40px
    activeRaf.advanceTo(4175)
    const reversedMidH = Number.parseFloat(seg0.style.height)
    expect(reversedMidH).toBeGreaterThan(midH)
    expect(reversedMidH).toBeLessThan(40)

    // Finish reversed animation at 4070 + 210 = 4280
    activeRaf.advanceTo(4280)
    expect(seg0.style.height).toBe('')
    expect(seg0.style.opacity).toBe('')
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('skips rAF animation and snaps directly when prefers-reduced-motion is enabled', () => {
    restoreMatchMedia = mockReducedMotion(true)
    activeRaf = installControlledRaf(5000)

    const groupOcc = 'occ-grp-rm'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grprm', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '分叉后用户', { siblings: makeForkSiblings('fork-rm', 0) })),
    ]
    const vp = makeViewportForKeys([...childKeys, 'occ-u1'], ['fork-rm'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set()} viewport={vp} />,
    )
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()

    // 0 -> 3 snaps immediately without scheduling a multi-frame height animation
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    expect(seg0!.style.height).toBe('')
    expect(seg0!.style.opacity).toBe('')
    activeRaf.advanceBy(50)
    expect(seg0!.style.height).toBe('')
    expect(activeRaf.pendingCount()).toBe(0)

    // 3 -> 0 unmounts immediately without exiting placeholder or rAF height loop
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    activeRaf.advanceBy(50)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('does not trigger spurious height animation when branchSignature changes', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(6000)

    const branchAItems: ReconciledFlowItem[] = [
      makeCommitted('occ-a0', makeUserNode('a0', '分支 A 用户 1')),
      makeCommitted('occ-a1', makeUserNode('a1', '分支 A 用户 2')),
      makeCommitted('occ-a2', makeUserNode('a2', '分支 A 用户 3')),
      makeCommitted('occ-a3', makeUserNode('a3', '分支 A 分叉后', { siblings: makeForkSiblings('fork-br', 0) })),
    ]
    const branchBItems: ReconciledFlowItem[] = [
      makeCommitted('occ-b0', makeUserNode('b0', '分支 B 用户 1')),
      makeCommitted('occ-b1', makeUserNode('b1', '分支 B 分叉后', { siblings: makeForkSiblings('fork-br', 1) })),
    ]

    const { container, rerender } = render(
      <RailHarness
        items={branchAItems}
        viewport={makeViewportForKeys(['occ-a0', 'occ-a3'], ['fork-br'])}
      />,
    )
    activeRaf.advanceBy(16)
    expect(activeRaf.pendingCount()).toBe(0)

    // Switch branchSignature (activeIndex 0 -> 1) with different seg:0 bar count (3 -> 1)
    rerender(
      <RailHarness
        items={branchBItems}
        viewport={makeViewportForKeys(['occ-b0', 'occ-b1'], ['fork-br'])}
      />,
    )
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    expect(seg0!.querySelectorAll('[data-rail-bar]').length).toBe(1)
    expect(seg0!.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    expect(seg0!.style.height).toBe('')
    activeRaf.advanceBy(50)
    expect(seg0!.style.height).toBe('')
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('does not bounce when bar count changes above the 420px animation cap (e.g. 45 -> 48 bars)', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(7000)

    const baseUsers = Array.from({ length: 45 }, (_, i) =>
      makeCommitted(`occ-u-${i}`, makeUserNode(`u-${i}`, `用户 ${i}`)),
    )
    const groupOcc = 'occ-grp-cap'
    const extraChildKeys = [
      `${groupOcc}/c0:node-e0`,
      `${groupOcc}/c1:node-e1`,
      `${groupOcc}/c2:node-e2`,
    ]
    const items: ReconciledFlowItem[] = [
      ...baseUsers,
      makeCommitted(groupOcc, makeGroupWithUsers('grpcap', ['e0', 'e1', 'e2'])),
    ]
    const vp = makeViewportForKeys(['occ-u-0'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set()} viewport={vp} />,
    )
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(45)
    activeRaf.advanceBy(16)
    expect(activeRaf.pendingCount()).toBe(0)

    // Expand 45 -> 48 bars: both exceed 420px cap, so no redundant shrink-to-420 bounce should run
    rerender(<RailHarness items={items} visibleUsers={new Set(extraChildKeys)} viewport={vp} />)
    expect(seg0.querySelectorAll('[data-rail-bar]').length).toBe(48)
    expect(seg0.style.height).toBe('')
    activeRaf.advanceBy(50)
    expect(seg0.style.height).toBe('')
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('smoothly collapses forkless single-segment rail on N -> 0 before unmounting rail', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(8000)

    const groupOcc = 'occ-grp-single'
    const childKeys = [
      `${groupOcc}/c0:node-s0`,
      `${groupOcc}/c1:node-s1`,
      `${groupOcc}/c2:node-s2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grpsingle', ['s0', 's1', 's2'])),
    ]
    const vp = makeViewportForKeys(childKeys)

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />,
    )
    expect(container.querySelector('[data-accordion-rail="true"]')).not.toBeNull()

    // Collapse the only group -> totalBars drops from 3 to 0 (no forks)
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    expect(seg0!.style.height).toBe('30px')
    expect(seg0!.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(3)

    activeRaf.advanceTo(8105)
    expect(Number.parseFloat(seg0!.style.height)).toBeCloseTo(3.75, 1)

    activeRaf.advanceTo(8210)
    expect(container.querySelector('[data-accordion-rail="true"]')).toBeNull()
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('reverses smoothly mid-flight on M -> N -> M without snapping and cleans exiting bars', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(9000)

    const groupOcc = 'occ-grp-mnm'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted('occ-u0', makeUserNode('u0', '顶部用户 0')),
      makeCommitted(groupOcc, makeGroupWithUsers('grpmnm', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '顶部用户 1')),
    ]
    const vp = makeViewportForKeys(['occ-u0', 'occ-u1'])

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set()} viewport={vp} />,
    )
    activeRaf.advanceBy(16)

    const growStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />)
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')!
    expect(seg0.style.height).toBe('20px')

    // Mid-grow at +70ms -> between 20px and 50px
    activeRaf.advanceTo(growStart + 70)
    const midH = Number.parseFloat(seg0.style.height)
    expect(midH).toBeGreaterThan(25)
    expect(midH).toBeLessThan(48)

    // Reverse back to 2 bars mid-flight
    const reverseStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)
    expect(Number.parseFloat(seg0.style.height)).toBeCloseTo(midH, 1)
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBeGreaterThan(0)

    activeRaf.advanceTo(reverseStart + 105)
    const backMidH = Number.parseFloat(seg0.style.height)
    expect(backMidH).toBeLessThan(midH)
    expect(backMidH).toBeGreaterThan(20)

    activeRaf.advanceTo(reverseStart + 210)
    expect(seg0.style.height).toBe('')
    expect(seg0.querySelectorAll('[data-rail-exiting-bar="true"]').length).toBe(0)
    expect(activeRaf.pendingCount()).toBe(0)
  })

  it('keeps innerViewport mounted during N -> 0 when bottomOuterForks sit below and innerForks is empty', () => {
    restoreMatchMedia = mockReducedMotion(false)
    activeRaf = installControlledRaf(10000)

    const groupOcc = 'occ-grp-outer'
    const childKeys = [
      `${groupOcc}/c0:node-g0`,
      `${groupOcc}/c1:node-g1`,
      `${groupOcc}/c2:node-g2`,
    ]
    const items: ReconciledFlowItem[] = [
      makeCommitted(groupOcc, makeGroupWithUsers('grpouter', ['g0', 'g1', 'g2'])),
      makeCommitted('occ-u1', makeUserNode('u1', '下方分支用户', { siblings: makeForkSiblings('fork-outer', 0) })),
    ]
    // Only seg:0 bars are in viewport -> targetZone = [0, 0], fork-outer is in bottomOuterForks
    const vp = makeViewportForKeys(childKeys)

    const { container, rerender } = render(
      <RailHarness items={items} visibleUsers={new Set(childKeys)} viewport={vp} />,
    )
    expect(container.querySelector('[data-rail-zone="inner-expanded"]')).not.toBeNull()
    expect(container.querySelector('[data-rail-zone="bottom-outer"]')).not.toBeNull()
    expect(container.querySelector('[data-rail-inner-dots="true"]')).toBeNull()
    activeRaf.advanceBy(16)

    // Collapse seg:0 from 3 -> 0 while targetZone remains [0, 0] (innerItems becomes empty)
    const collapseStart = activeRaf.now
    rerender(<RailHarness items={items} visibleUsers={new Set()} viewport={vp} />)

    expect(container.querySelector('[data-rail-zone="inner-expanded"]')).not.toBeNull()
    const seg0 = container.querySelector<HTMLElement>('[data-rail-segment="seg:0"]')
    expect(seg0).not.toBeNull()
    expect(seg0!.style.height).toBe('30px')

    activeRaf.advanceTo(collapseStart + 105)
    expect(Number.parseFloat(seg0!.style.height)).toBeCloseTo(3.75, 1)

    activeRaf.advanceTo(collapseStart + 210)
    expect(container.querySelector('[data-rail-segment="seg:0"]')).toBeNull()
    expect(container.querySelector('[data-rail-zone="inner-expanded"]')).toBeNull()
    expect(container.querySelector('[data-rail-zone="bottom-outer"]')).not.toBeNull()
    expect(activeRaf.pendingCount()).toBe(0)
  })
})
