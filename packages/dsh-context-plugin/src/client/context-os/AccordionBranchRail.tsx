/**
 * Phase 5-R2 2D Branch-Dot & User-Bar Right Rail (`AccordionBranchRail`).
 *
 * Natural 2D extension of native DSH TurnNavigator:
 * - Pure transparent micro-grid (10px × 10px) with only horizontal user bars and branch dot rows,
 *   centered on a shared vertical axis.
 * - 3-tier bar hierarchy (no :hover specificity inversion):
 *   off-screen resting (0.6x faint) < in-viewport band (0.76x tertiary) < reading anchor (0.86x secondary)
 *   < direct rail hover or middle-flow linked hover (1.0x crisp primary) < selection.
 * - Viewport-bounded accordion with smooth rAF height/opacity segment transitions (no scroll layout jumps)
 *   and dual-layer scroll caps:
 *   1. Inner expanded zone shares native TurnNavigator's height cap; bars fade under a dynamic mask
 *      while inner branch dots float above the mask and snap flush to top/bottom edges.
 *   2. Outer secondary scroller engages only when outer dots + inner zone exceed the outer cap.
 * - Double-clicking any user bar selects its entire highlighted contiguous flow range via `selectFlowRange`.
 * - Monotonic zero-flash branch switch animation driven solely by the shared `BranchSwitchCoordinator`.
 */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactElement,
  type RefObject,
} from 'react'
import {
  EMPTY_VIEWPORT_RANGE,
  useContextHighlight,
  type ViewportVisibleRange,
} from './highlight.ts'
import { getRailJumpAlign } from '../HandleVisibilitySetting.tsx'
import { scrollElementToAlignedPosition } from './scroll-align.ts'
import type { TurnRailItem } from './host-kit.tsx'
import {
  buildAccordionRailModel,
  type AccordionRailModel,
  type RailAtom,
  type RailBarAtom,
  type RailDraftForkAtom,
  type RailForkAtom,
} from './rail-model.ts'
import type { ReconciledFlowItem } from './reconcile-step.ts'
import css from './AccordionBranchRail.module.css'

export interface AccordionBranchRailProps {
  readonly reconciledItems: readonly ReconciledFlowItem[]
  readonly turnByOccurrenceKey?: ReadonlyMap<string, number>
  readonly nativeRailItems: readonly TurnRailItem[]
  readonly activeTurn: number | null
  readonly busyTurn: number | null
  readonly disabled?: boolean
  readonly scrollContainerRef: RefObject<HTMLDivElement | null>
  readonly flowColumnRef: RefObject<HTMLDivElement | null>
  readonly onNavigatePlacement?: (placementId: string) => void
  readonly onNavigateTurn: (item: TurnRailItem) => void
  readonly onSwitchBranch: (tipPlacementId: string) => void
  readonly onReleaseFollow?: () => void
}

const PITCH_PX = 10
const FADE_BAND_PX = 24
const MAX_WING_STEPS = 5
const ACCORDION_DURATION_MS = 210
const ACCORDION_MAX_ANIM_PX = 420

interface RailPreviewInfo {
  readonly title: string
  readonly subtitle?: string
  readonly centerY: number
}

interface InnerRailItem {
  readonly atom: RailAtom
  readonly rowIndex: number
}

interface InnerForkEntry {
  readonly fork: RailForkAtom
  readonly rowIndex: number
  readonly dotIndex: number
}

interface ZoneRange {
  readonly startSeg: number
  readonly endSeg: number
}

interface ZoneLockSnapshot {
  readonly token: number
  readonly startSeg: number
  readonly endSeg: number
  readonly targetForkZone: 'topOuter' | 'inner' | 'bottomOuter' | null
}

interface SegmentAnimEntry {
  currentH: number
  currentO: number
  fromH: number
  toH: number
  fromO: number
  toO: number
  fullH: number
  startTime: number
  expanding: boolean
  settled: boolean
}

function easeOutCubic(t: number): number {
  const inv = 1 - t
  return 1 - inv * inv * inv
}

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function preferredScrollBehavior(): 'auto' | 'smooth' {
  return prefersReducedMotion() ? 'auto' : 'smooth'
}

function setsEqual(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

function viewportRangeEquals(a: ViewportVisibleRange, b: ViewportVisibleRange): boolean {
  return (
    a.anchorOccurrenceKey === b.anchorOccurrenceKey
    && a.anchorForkPlacementId === b.anchorForkPlacementId
    && setsEqual(a.occurrenceKeys, b.occurrenceKeys)
    && setsEqual(a.placementIds, b.placementIds)
    && setsEqual(a.forkPlacementIds, b.forkPlacementIds)
  )
}

function isBarInViewport(bar: RailBarAtom, vp: ViewportVisibleRange): boolean {
  if (vp.occurrenceKeys.has(bar.anchorOccurrenceKey)) return true
  if (bar.placementId !== undefined && vp.placementIds.has(bar.placementId)) return true
  for (const occ of bar.span.occurrenceKeys) {
    if (vp.occurrenceKeys.has(occ)) return true
  }
  for (const pid of bar.span.placementIds) {
    if (vp.placementIds.has(pid)) return true
  }
  return false
}

function isForkInViewport(fork: RailForkAtom, vp: ViewportVisibleRange): boolean {
  if (vp.forkPlacementIds.has(fork.forkPlacementId)) return true
  for (const occ of fork.span.occurrenceKeys) {
    if (vp.occurrenceKeys.has(occ)) return true
  }
  for (const pid of fork.span.placementIds) {
    if (vp.placementIds.has(pid)) return true
  }
  return false
}

function scrollChildIntoViewMinimal(
  container: HTMLElement,
  targetTop: number,
  targetHeight: number,
  paddingTop: number,
  paddingBottom: number,
  behavior: 'auto' | 'smooth' = 'auto',
): void {
  const viewHeight = container.clientHeight
  if (viewHeight <= 0) return
  const current = container.scrollTop
  const targetBottom = targetTop + targetHeight
  const safeTop = current + paddingTop
  const safeBottom = current + viewHeight - paddingBottom
  if (targetTop >= safeTop && targetBottom <= safeBottom) return
  const center = targetTop + targetHeight / 2
  const max = Math.max(0, container.scrollHeight - viewHeight)
  const nextTop = Math.max(0, Math.min(max, center - viewHeight / 2))
  if (Math.abs(nextTop - current) < 1) return
  if (behavior === 'smooth' && typeof container.scrollTo === 'function') {
    container.scrollTo({ top: nextTop, behavior: 'smooth' })
  } else {
    container.scrollTop = nextTop
  }
}

export const AccordionBranchRail = memo(function AccordionBranchRail({
  reconciledItems,
  turnByOccurrenceKey,
  nativeRailItems,
  busyTurn,
  disabled = false,
  scrollContainerRef,
  flowColumnRef,
  onNavigateTurn,
  onNavigatePlacement,
  onReleaseFollow,
}: AccordionBranchRailProps): ReactElement | null {
  const {
    state: highlightState,
    branchSwitch,
    requestBranchSwitch,
    dismissDraftFork,
    selectFlowRange,
    setViewportRange,
    setLinkedHover,
    clearLinkedHoverIfSource,
  } = useContextHighlight()

  const navRef = useRef<HTMLElement | null>(null)
  const outerScrollerRef = useRef<HTMLDivElement | null>(null)
  const innerViewportRef = useRef<HTMLDivElement | null>(null)
  const innerScrollerRef = useRef<HTMLDivElement | null>(null)
  const innerOverlayRef = useRef<HTMLDivElement | null>(null)
  const pointerInsideRef = useRef(false)
  const lastViewportRef = useRef<ViewportVisibleRange>(EMPTY_VIEWPORT_RANGE)
  const lastZoneByBranchRef = useRef<Map<string, ZoneRange>>(new Map())
  const latestTargetZoneRef = useRef<ZoneRange>({ startSeg: 0, endSeg: 0 })
  const pointerLockedZoneRef = useRef<{ branchSignature: string; segCount: number; startSeg: number; endSeg: number } | null>(null)
  const branchZoneLockRef = useRef<ZoneLockSnapshot | null>(null)
  const innerDotSlotRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const innerAtomElRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const segmentBandRefs = useRef<Map<number, HTMLDivElement>>(new Map())

  // rAF accordion animation state across scroll-driven segment expand/collapse & intra-segment height changes
  const segAnimMapRef = useRef<Map<number, SegmentAnimEntry>>(new Map())
  const segAnimRafRef = useRef<number | null>(null)
  const segAnimBranchSigRef = useRef<string | null>(null)
  const segAnimRunningRef = useRef(false)
  const seenBarIdsRef = useRef<Set<string>>(new Set())

  const [preview, setPreview] = useState<RailPreviewInfo | null>(null)
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null)
  const [hoveredForkId, setHoveredForkId] = useState<string | null>(null)
  const [outerFade, setOuterFade] = useState<{ top: boolean; bottom: boolean }>({ top: false, bottom: false })
  const [zoneUnlockEpoch, setZoneUnlockEpoch] = useState(0)
  const [renderedZoneState, setRenderedZoneState] = useState<ZoneRange>({ startSeg: 0, endSeg: 0 })
  const [accordionSettleEpoch, setAccordionSettleEpoch] = useState(0)

  const model = useMemo(
    () => buildAccordionRailModel({
      reconciledItems,
      ...(turnByOccurrenceKey ? { turnByOccurrenceKey } : {}),
      nativeRailItems,
      visibleUsers: highlightState.visibleUsers,
      draftOverlay: highlightState.draftOverlay,
    }),
    [
      reconciledItems,
      turnByOccurrenceKey,
      nativeRailItems,
      highlightState.visibleUsers,
      highlightState.draftOverlay,
    ],
  )

  const nativeByTurn = useMemo(() => {
    const map = new Map<number, TurnRailItem>()
    for (const item of nativeRailItems) map.set(item.turn, item)
    return map
  }, [nativeRailItems])

  // Observe visible middle-flow blocks (including visible group members) & branch rows
  // on the real outer `[data-conversation-scroll]` container so scroll events & viewport bounds are exact.
  useEffect(() => {
    const column = flowColumnRef.current
    const rawScroller = scrollContainerRef.current
    const scroller =
      column?.closest<HTMLElement>('[data-conversation-scroll]')
      ?? rawScroller?.closest<HTMLElement>('[data-conversation-scroll]')
      ?? rawScroller
    if (!scroller || !column) return

    let rafId: number | null = null

    const computeViewportRange = (): void => {
      rafId = null
      const viewRect = scroller.getBoundingClientRect()
      if (viewRect.height <= 0) return

      const rawComposerH = Number.parseFloat(
        window.getComputedStyle(scroller).getPropertyValue('--dsh-composer-height'),
      )
      const composerInset =
        Number.isFinite(rawComposerH) && rawComposerH > 0 && rawComposerH < viewRect.height * 0.6
          ? rawComposerH
          : 0

      const viewTop = viewRect.top
      const viewBottom = viewRect.bottom - composerInset
      if (viewBottom <= viewTop) return
      const readingCenter = viewTop + (viewBottom - viewTop) * 0.38

      const occurrenceKeys = new Set<string>()
      const placementIds = new Set<string>()
      const forkPlacementIds = new Set<string>()

      let anchorOccurrenceKey: string | null = null
      let bestBlockDist = Number.POSITIVE_INFINITY
      let anchorForkPlacementId: string | null = null
      let bestForkDist = Number.POSITIVE_INFINITY

      const blockEls = column.querySelectorAll<HTMLElement>('[data-context-block]:not([data-window-placeholder])')
      for (const el of blockEls) {
        const parentBlock = el.parentElement?.closest('[data-context-block]')
        if (parentBlock && el.dataset.contextKind !== 'user') continue
        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) continue
        if (rect.bottom <= viewTop + 2 || rect.top >= viewBottom - 2) continue
        const occKey = el.dataset.contextBlock
        if (occKey) {
          occurrenceKeys.add(occKey)
          {
            const center = (rect.top + rect.bottom) / 2
            const dist = Math.abs(center - readingCenter)
            if (dist < bestBlockDist) {
              bestBlockDist = dist
              anchorOccurrenceKey = occKey
            }
          }
        }
        const pid = el.dataset.placementId
        if (pid) placementIds.add(pid)
      }

      const forkEls = column.querySelectorAll<HTMLElement>('[data-fork-placement-id]')
      for (const el of forkEls) {
        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) continue
        if (rect.bottom <= viewTop + 2 || rect.top >= viewBottom - 2) continue
        const fid = el.dataset.forkPlacementId
        if (fid) {
          forkPlacementIds.add(fid)
          const center = (rect.top + rect.bottom) / 2
          const dist = Math.abs(center - readingCenter)
          if (dist < bestForkDist) {
            bestForkDist = dist
            anchorForkPlacementId = fid
          }
        }
      }

      const next: ViewportVisibleRange = {
        occurrenceKeys,
        placementIds,
        forkPlacementIds,
        anchorOccurrenceKey,
        anchorForkPlacementId,
      }
      if (!viewportRangeEquals(lastViewportRef.current, next)) {
        lastViewportRef.current = next
        setViewportRange(next)
      }
    }

    const schedule = (): void => {
      if (rafId !== null) return
      rafId = window.requestAnimationFrame(computeViewportRange)
    }

    schedule()
    scroller.addEventListener('scroll', schedule, { passive: true })
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    ro?.observe(scroller)
    ro?.observe(column)

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId)
      scroller.removeEventListener('scroll', schedule)
      ro?.disconnect()
    }
  }, [
    scrollContainerRef,
    flowColumnRef,
    setViewportRange,
    reconciledItems,
    model.branchSignature,
    branchSwitch?.phase,
    highlightState.visibleUsers,
  ])

  // Target expanded segment range [startSeg, endSeg]:
  // - Locked during active `branchSwitch` so the switched fork row never unmounts across zones mid-slide.
  // - Locked while pointer works the rail so targets never jump under the cursor.
  const targetZone = useMemo<ZoneRange>(() => {
    const segCount = model.segments.length
    const maxIdx = Math.max(0, segCount - 1)
    if (segCount <= 1) {
      branchZoneLockRef.current = null
      return { startSeg: 0, endSeg: 0 }
    }

    // 1. Hold zone steady across closing -> entering of a branch switch
    if (branchSwitch !== null) {
      if (branchZoneLockRef.current === null || branchZoneLockRef.current.token !== branchSwitch.token) {
        const cur = latestTargetZoneRef.current
        const targetIdx = model.forks.findIndex((f) => f.forkPlacementId === branchSwitch.forkPlacementId)
        let targetForkZone: ZoneLockSnapshot['targetForkZone'] = null
        if (targetIdx >= 0) {
          if (targetIdx < cur.startSeg) targetForkZone = 'topOuter'
          else if (targetIdx < cur.endSeg) targetForkZone = 'inner'
          else targetForkZone = 'bottomOuter'
        }
        branchZoneLockRef.current = {
          token: branchSwitch.token,
          startSeg: cur.startSeg,
          endSeg: cur.endSeg,
          targetForkZone,
        }
      }
      const snap = branchZoneLockRef.current
      let startSeg = Math.max(0, Math.min(maxIdx, snap.startSeg))
      let endSeg = Math.max(startSeg, Math.min(maxIdx, snap.endSeg))

      const targetIdx = model.forks.findIndex((f) => f.forkPlacementId === branchSwitch.forkPlacementId)
      if (targetIdx >= 0 && snap.targetForkZone !== null) {
        if (snap.targetForkZone === 'topOuter') {
          startSeg = Math.min(maxIdx, Math.max(startSeg, targetIdx + 1))
          endSeg = Math.max(startSeg, endSeg)
        } else if (snap.targetForkZone === 'inner') {
          startSeg = Math.min(startSeg, targetIdx)
          endSeg = Math.min(maxIdx, Math.max(endSeg, targetIdx + 1))
        } else if (snap.targetForkZone === 'bottomOuter') {
          endSeg = Math.min(endSeg, targetIdx)
          startSeg = Math.min(startSeg, endSeg)
        }
      }
      return { startSeg, endSeg }
    }
    branchZoneLockRef.current = null

    // 2. Hold zone steady while pointer is inside the rail
    const pointerLocked = pointerLockedZoneRef.current
    if (
      pointerInsideRef.current
      && pointerLocked !== null
      && pointerLocked.branchSignature === model.branchSignature
      && pointerLocked.segCount === segCount
    ) {
      return { startSeg: pointerLocked.startSeg, endSeg: pointerLocked.endSeg }
    }

    const vp = highlightState.viewport
    let minSeg = Number.POSITIVE_INFINITY
    let maxSeg = -1

    for (const seg of model.segments) {
      if (seg.bars.some((b) => isBarInViewport(b, vp))) {
        if (seg.index < minSeg) minSeg = seg.index
        if (seg.index > maxSeg) maxSeg = seg.index
      }
    }

    if (minSeg > maxSeg) {
      let firstVisFork = -1
      let lastVisFork = -1
      for (let i = 0; i < model.forks.length; i += 1) {
        if (isForkInViewport(model.forks[i]!, vp)) {
          if (firstVisFork === -1) firstVisFork = i
          lastVisFork = i
        }
      }
      if (firstVisFork !== -1) {
        const preferredStart =
          model.segments[firstVisFork + 1] && model.segments[firstVisFork + 1]!.bars.length > 0
            ? firstVisFork + 1
            : firstVisFork
        const preferredEnd =
          model.segments[lastVisFork + 1] && model.segments[lastVisFork + 1]!.bars.length > 0
            ? lastVisFork + 1
            : lastVisFork
        minSeg = Math.min(preferredStart, preferredEnd)
        maxSeg = Math.max(preferredStart, preferredEnd)
      }
    }

    if (minSeg <= maxSeg) {
      const resolved = {
        startSeg: Math.max(0, Math.min(maxIdx, minSeg)),
        endSeg: Math.max(0, Math.min(maxIdx, maxSeg)),
      }
      lastZoneByBranchRef.current.set(model.branchSignature, resolved)
      return resolved
    }

    const remembered = lastZoneByBranchRef.current.get(model.branchSignature)
    if (remembered) {
      return {
        startSeg: Math.max(0, Math.min(maxIdx, remembered.startSeg)),
        endSeg: Math.max(0, Math.min(maxIdx, remembered.endSeg)),
      }
    }

    for (let i = 0; i <= maxIdx; i += 1) {
      const seg = model.segments[i]
      if (seg?.entries.some((e) => e.kind === 'draft-fork' || e.isDraft)) {
        return { startSeg: i, endSeg: i }
      }
    }

    for (let i = maxIdx; i >= 0; i -= 1) {
      if (model.segments[i]!.entries.length > 0) {
        return { startSeg: i, endSeg: i }
      }
    }
    return { startSeg: maxIdx, endSeg: maxIdx }
  }, [
    model.segments,
    model.forks,
    model.branchSignature,
    highlightState.viewport,
    branchSwitch,
    zoneUnlockEpoch,
  ])

  latestTargetZoneRef.current = targetZone

  // Active-union rendering window: keeps expanding/collapsing segments mounted inside innerViewport
  // until their rAF accordion height settles (0px on collapse), handing off edge forks at 0.0px delta.
  const renderZone = useMemo<ZoneRange>(() => {
    const maxIdx = Math.max(0, model.segments.length - 1)
    if (
      branchSwitch !== null
      || prefersReducedMotion()
      || segAnimBranchSigRef.current === null
      || segAnimBranchSigRef.current !== model.branchSignature
    ) {
      return targetZone
    }
    const curStart = Math.max(0, Math.min(maxIdx, renderedZoneState.startSeg))
    const curEnd = Math.max(curStart, Math.min(maxIdx, renderedZoneState.endSeg))
    let lo = Math.min(targetZone.startSeg, curStart)
    let hi = Math.max(targetZone.endSeg, curEnd)
    for (const [segIdx, entry] of segAnimMapRef.current) {
      if (segIdx >= 0 && segIdx <= maxIdx && (!entry.settled || (entry.expanding && entry.currentH > 0.5))) {
        if (segIdx < lo) lo = segIdx
        if (segIdx > hi) hi = segIdx
      }
    }
    return { startSeg: lo, endSeg: hi }
  }, [targetZone, renderedZoneState, accordionSettleEpoch, model.segments.length, model.branchSignature, branchSwitch])

  // Partition into top outer collapsed dots, inner expanded/animating zone, bottom outer dots
  const { topOuterForks, innerItems, innerForks, innerSegIndices, bottomOuterForks } = useMemo(() => {
    const topOuter = model.forks.slice(0, renderZone.startSeg)
    const bottomOuter = model.forks.slice(renderZone.endSeg)
    const items: InnerRailItem[] = []
    const iForks: InnerForkEntry[] = []
    const segIndices: number[] = []

    for (let segIdx = renderZone.startSeg; segIdx <= renderZone.endSeg; segIdx += 1) {
      segIndices.push(segIdx)
      const seg = model.segments[segIdx]
      if (seg) {
        for (const entry of seg.entries) {
          items.push({ atom: entry, rowIndex: items.length })
        }
      }
      if (segIdx < renderZone.endSeg) {
        const fork = model.forks[segIdx]
        if (fork) {
          const rowIndex = items.length
          items.push({ atom: fork, rowIndex })
          iForks.push({ fork, rowIndex, dotIndex: iForks.length })
        }
      }
    }

    return {
      topOuterForks: topOuter,
      innerItems: items,
      innerForks: iForks,
      innerSegIndices: segIndices,
      bottomOuterForks: bottomOuter,
    }
  }, [model.forks, model.segments, renderZone.startSeg, renderZone.endSeg])

  // Identify the single reading-center anchor bar (receives subtle half-step Tier 1b tone)
  const anchorBarId = useMemo<string | null>(() => {
    const anchorOcc = highlightState.viewport.anchorOccurrenceKey
    if (!anchorOcc) return null
    for (const { atom } of innerItems) {
      if (atom.kind === 'bar' && atom.anchorOccurrenceKey === anchorOcc) return atom.id
    }
    for (const { atom } of innerItems) {
      if (atom.kind === 'bar' && atom.span.occurrenceKeys.includes(anchorOcc)) return atom.id
    }
    return null
  }, [highlightState.viewport.anchorOccurrenceKey, innerItems])

  const innerForksRef = useRef<readonly InnerForkEntry[]>(innerForks)
  innerForksRef.current = innerForks

  const updateOuterFade = useCallback(() => {
    const el = outerScrollerRef.current
    if (!el) {
      setOuterFade((prev) => (prev.top || prev.bottom ? { top: false, bottom: false } : prev))
      return
    }
    const top = el.scrollTop > 2
    const bottom = el.scrollTop < el.scrollHeight - el.clientHeight - 2
    setOuterFade((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }))
  }, [])

  // 0-latency synchronous DOM positioning for unmasked inner fork dots + dynamic bar edge mask.
  // Reads real DOM `offsetTop` of each placeholder/atom so dots glide in lockstep with rAF segment animations.
  const syncInnerOverlay = useCallback(() => {
    const scroller = innerScrollerRef.current
    if (!scroller) return
    const scrollTop = scroller.scrollTop
    const viewHeight = scroller.clientHeight
    const scrollHeight = scroller.scrollHeight
    const forksList = innerForksRef.current
    const K = forksList.length

    const contentRect = scroller.firstElementChild?.getBoundingClientRect() ?? null
    let topPinned = 0
    let bottomPinned = 0
    const dotClampedY: number[] = new Array<number>(K)

    for (let k = 0; k < K; k += 1) {
      const entry = forksList[k]!
      const slotEl = innerDotSlotRefs.current.get(entry.fork.forkPlacementId)
      const phEl = innerAtomElRefs.current.get(entry.fork.id)
      const naturalY =
        phEl && contentRect !== null
          ? phEl.getBoundingClientRect().top - contentRect.top
          : phEl
            ? phEl.offsetTop
            : entry.rowIndex * PITCH_PX
      const rawY = naturalY - scrollTop
      const minY = k * PITCH_PX
      const maxY = Math.max(minY, viewHeight - (K - k) * PITCH_PX)
      let clampedY = rawY
      if (rawY <= minY + 0.5) {
        clampedY = minY
        topPinned += 1
      } else if (rawY >= maxY - 0.5) {
        clampedY = maxY
        bottomPinned += 1
      }
      dotClampedY[k] = clampedY
      if (slotEl) {
        slotEl.style.transform = `translate3d(0, ${clampedY}px, 0)`
      }
    }

    const canScrollTop = scrollTop > 1
    const canScrollBottom = scrollTop < scrollHeight - viewHeight - 1
    const topClear = topPinned * PITCH_PX
    const bottomClear = bottomPinned * PITCH_PX

    let mask = ''
    if (canScrollTop || topClear > 0 || canScrollBottom || bottomClear > 0) {
      const stops: string[] = []
      if (topClear > 0) {
        stops.push(`transparent 0px`, `transparent ${topClear}px`, `#000 ${canScrollTop ? topClear + FADE_BAND_PX : topClear}px`)
      } else if (canScrollTop) {
        stops.push(`transparent 0px`, `#000 ${FADE_BAND_PX}px`)
      } else {
        stops.push('#000 0px')
      }

      if (bottomClear > 0) {
        stops.push(
          `#000 calc(100% - ${canScrollBottom ? bottomClear + FADE_BAND_PX : bottomClear}px)`,
          `transparent calc(100% - ${bottomClear}px)`,
          'transparent 100%',
        )
      } else if (canScrollBottom) {
        stops.push(`#000 calc(100% - ${FADE_BAND_PX}px)`, 'transparent 100%')
      } else {
        stops.push('#000 100%')
      }
      mask = `linear-gradient(to bottom, ${stops.join(', ')})`
    }

    scroller.style.maskImage = mask
    ;(scroller.style as CSSStyleDeclaration & { webkitMaskImage?: string }).webkitMaskImage = mask

  }, [])

  const wantHideRail = model.totalBars < 2 && model.totalForks === 0 && !model.hasDraftFork
  const canAnimateSegment =
    branchSwitch === null
    && !prefersReducedMotion()
    && segAnimBranchSigRef.current !== null
    && segAnimBranchSigRef.current === model.branchSignature

  // Smooth rAF segment accordion transition driver (scroll-driven cross-fork & intra-segment height changes)
  useLayoutEffect(() => {
    const cancelRaf = (): void => {
      if (segAnimRafRef.current !== null) {
        window.cancelAnimationFrame(segAnimRafRef.current)
        segAnimRafRef.current = null
      }
      segAnimRunningRef.current = false
    }

    const syncSeenBarIds = (): void => {
      const nextSeen = new Set<string>()
      if (!wantHideRail) {
        for (const segIdx of innerSegIndices) {
          const seg = model.segments[segIdx]
          if (!seg) continue
          for (const entry of seg.entries) nextSeen.add(entry.id)
        }
      }
      seenBarIdsRef.current = nextSeen
    }

    const isFirstOrBranchReset =
      segAnimBranchSigRef.current === null
      || segAnimBranchSigRef.current !== model.branchSignature
      || branchSwitch !== null
      || prefersReducedMotion()

    if (isFirstOrBranchReset) {
      cancelRaf()
      segAnimBranchSigRef.current = model.branchSignature
      segAnimMapRef.current.clear()

      for (const segIdx of innerSegIndices) {
        const segEl = segmentBandRefs.current.get(segIdx)
        const rawFullH = wantHideRail ? 0 : (model.segments[segIdx]?.entries.length ?? 0) * PITCH_PX
        const cappedH = Math.min(rawFullH, ACCORDION_MAX_ANIM_PX)
        const wantExpanded = !wantHideRail && segIdx >= targetZone.startSeg && segIdx <= targetZone.endSeg
        const wantVisible = wantExpanded && cappedH > 0
        if (segEl) {
          segEl.style.height = wantVisible ? '' : '0px'
          segEl.style.opacity = wantVisible ? '' : '0'
        }
        segAnimMapRef.current.set(segIdx, {
          currentH: wantVisible ? rawFullH : 0,
          currentO: wantVisible ? 1 : 0,
          fromH: wantVisible ? cappedH : 0,
          toH: wantVisible ? cappedH : 0,
          fromO: wantVisible ? 1 : 0,
          toO: wantVisible ? 1 : 0,
          fullH: wantVisible ? rawFullH : 0,
          startTime: 0,
          expanding: wantVisible,
          settled: true,
        })
      }

      syncSeenBarIds()
      if (
        renderedZoneState.startSeg !== targetZone.startSeg
        || renderedZoneState.endSeg !== targetZone.endSeg
      ) {
        setRenderedZoneState(targetZone)
      }
      syncInnerOverlay()
      updateOuterFade()
      return
    }

    const now = performance.now()
    const wasRunning = segAnimRunningRef.current
    let hasActiveAnim = false
    let settledImmediately = false

    for (const segIdx of innerSegIndices) {
      const segEl = segmentBandRefs.current.get(segIdx)
      const rawFullH = wantHideRail ? 0 : (model.segments[segIdx]?.entries.length ?? 0) * PITCH_PX
      const cappedH = Math.min(rawFullH, ACCORDION_MAX_ANIM_PX)
      const wantExpanded = !wantHideRail && segIdx >= targetZone.startSeg && segIdx <= targetZone.endSeg
      const wantVisible = wantExpanded && cappedH > 0
      const targetH = wantVisible ? cappedH : 0
      const targetO = wantVisible ? 1 : 0
      const existing = segAnimMapRef.current.get(segIdx)

      if (!existing) {
        // Brand-new segment entering the inner accordion window: start cleanly from 0px / opacity 0
        if (wantVisible) {
          if (segEl) {
            segEl.style.height = '0px'
            segEl.style.opacity = '0'
          }
          segAnimMapRef.current.set(segIdx, {
            currentH: 0,
            currentO: 0,
            fromH: 0,
            toH: targetH,
            fromO: 0,
            toO: 1,
            fullH: rawFullH,
            startTime: now,
            expanding: true,
            settled: false,
          })
          hasActiveAnim = true
        } else {
          if (segEl) {
            segEl.style.height = '0px'
            segEl.style.opacity = '0'
          }
          segAnimMapRef.current.set(segIdx, {
            currentH: 0,
            currentO: 0,
            fromH: 0,
            toH: 0,
            fromO: 0,
            toO: 0,
            fullH: 0,
            startTime: now,
            expanding: false,
            settled: true,
          })
        }
        continue
      }

      if (!existing.settled) {
        existing.expanding = wantVisible
        existing.fullH = wantVisible ? rawFullH : 0
        const targetChanged =
          Math.abs(targetH - existing.toH) >= 0.5
          || Math.abs(targetO - existing.toO) >= 0.01

        if (targetChanged) {
          if (
            Math.abs(targetH - existing.currentH) < 0.5
            && Math.abs(targetO - existing.currentO) < 0.01
          ) {
            existing.settled = true
            existing.currentH = wantVisible ? rawFullH : 0
            existing.currentO = targetO
            existing.fromH = targetH
            existing.toH = targetH
            existing.fromO = targetO
            existing.toO = targetO
            if (segEl) {
              segEl.style.height = wantVisible ? '' : '0px'
              segEl.style.opacity = wantVisible ? '' : '0'
            }
            settledImmediately = true
          } else {
            // Re-anchor interpolation cleanly from current instantaneous height/opacity
            existing.fromH = existing.currentH
            existing.toH = targetH
            existing.fromO = existing.currentO
            existing.toO = targetO
            existing.startTime = now
            if (segEl) {
              segEl.style.height = `${existing.currentH.toFixed(2)}px`
              segEl.style.opacity = existing.currentO.toFixed(3)
            }
            hasActiveAnim = true
          }
        } else {
          // Keep running animation alive without resetting its easing timeline
          if (segEl) {
            segEl.style.height = `${existing.currentH.toFixed(2)}px`
            segEl.style.opacity = existing.currentO.toFixed(3)
          }
          hasActiveAnim = true
        }
        continue
      }

      // Previously settled segment: detect cross-fork toggle OR intra-segment height change (0->N, M->N, N->0)
      const startH = existing.expanding ? Math.min(existing.fullH, ACCORDION_MAX_ANIM_PX) : 0
      const startO = existing.expanding ? 1 : 0
      const needsAnim =
        Math.abs(targetH - startH) >= 0.5
        || Math.abs(targetO - startO) >= 0.01

      if (needsAnim) {
        if (segEl) {
          segEl.style.height = `${startH}px`
          segEl.style.opacity = String(startO)
        }
        existing.currentH = startH
        existing.currentO = startO
        existing.fromH = startH
        existing.toH = targetH
        existing.fromO = startO
        existing.toO = targetO
        existing.fullH = wantVisible ? rawFullH : 0
        existing.startTime = now
        existing.expanding = wantVisible
        existing.settled = false
        hasActiveAnim = true
      } else {
        existing.fullH = wantVisible ? rawFullH : 0
        existing.currentH = existing.fullH
        existing.currentO = targetO
        existing.fromH = targetH
        existing.toH = targetH
        existing.fromO = targetO
        existing.toO = targetO
        existing.expanding = wantVisible
        if (segEl) {
          segEl.style.height = wantVisible ? '' : '0px'
          segEl.style.opacity = wantVisible ? '' : '0'
        }
      }
    }

    // Prune entries outside current renderZone
    for (const segIdx of Array.from(segAnimMapRef.current.keys())) {
      if (segIdx < renderZone.startSeg || segIdx > renderZone.endSeg) {
        segAnimMapRef.current.delete(segIdx)
      }
    }

    syncInnerOverlay()
    updateOuterFade()

    if (!hasActiveAnim) {
      cancelRaf()
      syncSeenBarIds()
      for (const [segIdx, entry] of Array.from(segAnimMapRef.current.entries())) {
        if (!entry.expanding) segAnimMapRef.current.delete(segIdx)
      }
      if (
        renderedZoneState.startSeg !== targetZone.startSeg
        || renderedZoneState.endSeg !== targetZone.endSeg
      ) {
        setRenderedZoneState(targetZone)
      }
      if (wasRunning || settledImmediately) {
        setAccordionSettleEpoch((n) => n + 1)
      }
      return
    }

    cancelRaf()
    segAnimRunningRef.current = true
    const finalTargetZone = targetZone

    const step = (frameNow: number): void => {
      let anyPending = false
      for (const [segIdx, entry] of segAnimMapRef.current) {
        if (entry.settled) continue
        const segEl = segmentBandRefs.current.get(segIdx)
        const rawT = Math.min(1, Math.max(0, (frameNow - entry.startTime) / ACCORDION_DURATION_MS))
        const eased = easeOutCubic(rawT)
        const nextH = entry.fromH + (entry.toH - entry.fromH) * eased
        const nextO = entry.fromO + (entry.toO - entry.fromO) * eased
        entry.currentH = nextH
        entry.currentO = nextO

        if (rawT >= 1) {
          entry.settled = true
          entry.currentH = entry.expanding ? entry.fullH : 0
          entry.currentO = entry.toO
          if (segEl) {
            segEl.style.height = entry.expanding ? '' : '0px'
            segEl.style.opacity = entry.expanding ? '' : '0'
          }
        } else {
          anyPending = true
          if (segEl) {
            segEl.style.height = `${nextH.toFixed(2)}px`
            segEl.style.opacity = nextO.toFixed(3)
          }
        }
      }

      syncInnerOverlay()
      updateOuterFade()

      if (anyPending) {
        segAnimRafRef.current = window.requestAnimationFrame(step)
      } else {
        segAnimRafRef.current = null
        segAnimRunningRef.current = false
        syncSeenBarIds()
        for (const [segIdx, entry] of Array.from(segAnimMapRef.current.entries())) {
          if (!entry.expanding) segAnimMapRef.current.delete(segIdx)
        }
        setRenderedZoneState((prev) =>
          prev.startSeg === finalTargetZone.startSeg && prev.endSeg === finalTargetZone.endSeg
            ? prev
            : finalTargetZone,
        )
        setAccordionSettleEpoch((n) => n + 1)
      }
    }

    segAnimRafRef.current = window.requestAnimationFrame(step)
    return () => {
      if (segAnimRafRef.current !== null) {
        window.cancelAnimationFrame(segAnimRafRef.current)
        segAnimRafRef.current = null
      }
    }
  }, [
    targetZone,
    renderZone,
    renderedZoneState,
    innerSegIndices,
    model.segments,
    model.branchSignature,
    wantHideRail,
    branchSwitch,
    syncInnerOverlay,
    updateOuterFade,
  ])

  // Also re-sync overlay when outer fork counts change or accordion animation settles/unmounts exiting bands
  useLayoutEffect(() => {
    syncInnerOverlay()
    updateOuterFade()
  }, [syncInnerOverlay, updateOuterFade, topOuterForks.length, bottomOuterForks.length, accordionSettleEpoch])

  useEffect(() => {
    const inner = innerScrollerRef.current
    const outer = outerScrollerRef.current
    if (typeof ResizeObserver !== 'function') return
    const ro = new ResizeObserver(() => {
      syncInnerOverlay()
      updateOuterFade()
    })
    if (inner) ro.observe(inner)
    if (outer) ro.observe(outer)
    return () => ro.disconnect()
  }, [syncInnerOverlay, updateOuterFade, innerItems.length > 0])

  // Auto-follow active reading position inside inner & outer scrollers while pointer is outside & idle
  useEffect(() => {
    if (pointerInsideRef.current || branchSwitch !== null || segAnimRunningRef.current) return
    const inner = innerScrollerRef.current
    const vp = highlightState.viewport

    if (inner && innerItems.length > 0) {
      let targetAtomId: string | null = null
      let targetIdx = -1
      const anchorOcc = vp.anchorOccurrenceKey
      if (anchorOcc) {
        targetIdx = innerItems.findIndex(
          ({ atom }) =>
            atom.kind === 'bar'
            && (atom.anchorOccurrenceKey === anchorOcc || atom.span.occurrenceKeys.includes(anchorOcc)),
        )
      }
      if (targetIdx === -1) {
        let firstVis = -1
        let lastVis = -1
        for (let i = 0; i < innerItems.length; i += 1) {
          const atom = innerItems[i]!.atom
          const vis = atom.kind === 'bar'
            ? isBarInViewport(atom, vp)
            : atom.kind === 'fork'
              ? isForkInViewport(atom, vp)
              : false
          if (vis) {
            if (firstVis === -1) firstVis = i
            lastVis = i
          }
        }
        if (firstVis !== -1) {
          targetIdx = Math.floor((firstVis + lastVis) / 2)
        }
      }
      if (targetIdx !== -1) {
        targetAtomId = innerItems[targetIdx]!.atom.id
        const atomEl = innerAtomElRefs.current.get(targetAtomId)
        const contentRect = inner.firstElementChild?.getBoundingClientRect() ?? null
        const targetTop =
          atomEl && contentRect
            ? atomEl.getBoundingClientRect().top - contentRect.top
            : targetIdx * PITCH_PX
        const pad = Math.max(FADE_BAND_PX, innerForks.length * PITCH_PX + 10)
        scrollChildIntoViewMinimal(inner, targetTop, PITCH_PX, pad, pad, preferredScrollBehavior())
        syncInnerOverlay()
      }
    }

    const outer = outerScrollerRef.current
    const innerVp = innerViewportRef.current
    if (outer && innerVp) {
      const top = innerVp.offsetTop
      const height = innerVp.offsetHeight
      scrollChildIntoViewMinimal(outer, top, height, 20, 20, 'auto')
      updateOuterFade()
    }
  }, [
    highlightState.viewport,
    branchSwitch,
    accordionSettleEpoch,
    innerItems,
    innerForks.length,
    syncInnerOverlay,
    updateOuterFade,
  ])

  const scrollToBar = useCallback((bar: RailBarAtom) => {
    const column = flowColumnRef.current
    if (column) {
      if (bar.isDraft && bar.draftEditKey) {
        const draftEl = column.querySelector<HTMLElement>(
          `[data-edit-key="${CSS.escape(bar.draftEditKey)}"]`,
        )
        if (draftEl) {
          onReleaseFollow?.()
          scrollElementToAlignedPosition(
            draftEl,
            scrollContainerRef.current,
            getRailJumpAlign(),
            preferredScrollBehavior(),
          )
        }
        return
      }
      const target =
        (bar.placementId
          ? column.querySelector<HTMLElement>(`[data-placement-id="${CSS.escape(bar.placementId)}"]`)
          : null)
        ?? column.querySelector<HTMLElement>(
          `[data-context-block="${CSS.escape(bar.anchorOccurrenceKey)}"]`,
        )
      // The placeholder height is an estimate. Let ContextFlow mount the real row before aligning it.
      if (target && !(target.hasAttribute('data-window-placeholder') && bar.placementId && onNavigatePlacement)) {
        onReleaseFollow?.()
        scrollElementToAlignedPosition(
          target,
          scrollContainerRef.current,
          getRailJumpAlign(),
          preferredScrollBehavior(),
        )
        return
      }
    }
    if (bar.placementId && onNavigatePlacement) {
      onReleaseFollow?.()
      onNavigatePlacement(bar.placementId)
      return
    }
    if (bar.turn !== undefined) {
      const nativeItem = nativeByTurn.get(bar.turn)
      if (nativeItem) {
        onReleaseFollow?.()
        onNavigateTurn(nativeItem)
      }
    }
  }, [flowColumnRef, scrollContainerRef, nativeByTurn, onNavigateTurn, onNavigatePlacement, onReleaseFollow])

  const scrollToFork = useCallback((fork: RailForkAtom) => {
    const column = flowColumnRef.current
    if (!column) return
    const target =
      column.querySelector<HTMLElement>(`[data-fork-placement-id="${CSS.escape(fork.forkPlacementId)}"]`)
      ?? column.querySelector<HTMLElement>(`[data-context-block="${CSS.escape(fork.anchorOccurrenceKey)}"]`)
    if (target) {
      onReleaseFollow?.()
      scrollElementToAlignedPosition(
        target,
        scrollContainerRef.current,
        getRailJumpAlign(),
        preferredScrollBehavior(),
      )
    } else {
      const child = fork.items[fork.activeIndex]
      if (child) {
        onReleaseFollow?.()
        onNavigatePlacement?.(child.id)
      }
    }
  }, [flowColumnRef, scrollContainerRef, onNavigatePlacement, onReleaseFollow])

  const showPreviewForElement = useCallback((el: HTMLElement, title: string, subtitle?: string) => {
    const navRect = navRef.current?.getBoundingClientRect()
    const elRect = el.getBoundingClientRect()
    if (!navRect) return
    const centerY = elRect.top + elRect.height / 2 - navRect.top
    setPreview({
      title,
      ...(subtitle ? { subtitle } : {}),
      centerY,
    })
  }, [])

  // Forward wheel events over unmasked inner dots overlay into innerScroller without chaining to transcript
  useEffect(() => {
    const overlay = innerOverlayRef.current
    if (!overlay) return
    const onWheel = (e: globalThis.WheelEvent): void => {
      const scroller = innerScrollerRef.current
      if (!scroller) return
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      if (maxScroll <= 0) return
      e.preventDefault()
      const nextTop = Math.max(0, Math.min(maxScroll, scroller.scrollTop + e.deltaY))
      if (nextTop !== scroller.scrollTop) {
        scroller.scrollTop = nextTop
        syncInnerOverlay()
      }
    }
    overlay.addEventListener('wheel', onWheel, { passive: false })
    return () => overlay.removeEventListener('wheel', onWheel)
  }, [syncInnerOverlay, innerForks.length > 0])

  const switchedForkTopoOrder = useMemo<number | null>(() => {
    if (!branchSwitch) return null
    const hit = model.forks.find((f) => f.forkPlacementId === branchSwitch.forkPlacementId)
    return hit ? hit.topoOrder : null
  }, [branchSwitch, model.forks])

  // Compute per-segment band mount retention & exiting visual slot counts so N->0 and M->N shrinks
  // stay mounted and smoothly collapse via rAF before unmounting.
  const segmentBandMeta = innerSegIndices.map((segIdx) => {
    const seg = model.segments[segIdx]
    const liveEntries = wantHideRail ? [] : (seg?.entries ?? [])
    const animEntry = canAnimateSegment ? segAnimMapRef.current.get(segIdx) : undefined
    const activeVisualH = animEntry
      ? animEntry.settled
        ? (animEntry.expanding ? Math.min(animEntry.fullH, ACCORDION_MAX_ANIM_PX) : 0)
        : Math.max(0, animEntry.currentH)
      : 0
    const keepForAnim =
      canAnimateSegment
      && animEntry !== undefined
      && (
        (!animEntry.settled && (animEntry.currentH > 0.5 || animEntry.toH > 0.5))
        || (animEntry.settled && animEntry.expanding && activeVisualH > 0.5)
      )
    const shouldRenderBand = liveEntries.length > 0 || keepForAnim
    const exitingBarCount =
      shouldRenderBand && canAnimateSegment && activeVisualH > 0.5
        ? Math.max(0, Math.ceil(activeVisualH / PITCH_PX) - liveEntries.length)
        : 0
    const canFadeNewBars =
      canAnimateSegment
      && animEntry !== undefined
      && activeVisualH > 0.5
      && liveEntries.length > 0
    return {
      segIdx,
      seg,
      liveEntries,
      shouldRenderBand,
      exitingBarCount,
      canFadeNewBars,
    }
  })

  const hasActiveInnerBand = segmentBandMeta.some((m) => m.shouldRenderBand)

  // Hide rail only when trivially single-item with zero forks, after any active collapse settles
  if (wantHideRail && !hasActiveInnerBand) {
    return null
  }

  // Exact width: 28px when no forks (100% native TurnNavigator parity); tight symmetric expansion for forks
  const effectiveWing = Math.min(MAX_WING_STEPS, model.maxForkWing)
  const railWidthPx = model.totalForks === 0 && !model.hasDraftFork ? 28 : Math.max(28, (effectiveWing * 2 + 1) * PITCH_PX + 2)

  const hover = highlightState.linkedHover
  const selection = highlightState.selection
  const vp = highlightState.viewport

  const getSubtreeClass = (topoOrder: number): string => {
    if (!branchSwitch || switchedForkTopoOrder === null) return ''
    if (topoOrder <= switchedForkTopoOrder) return ''
    if (branchSwitch.phase === 'closing') return css.subtreeCollapsing ?? ''
    if (branchSwitch.phase === 'entering') return css.subtreeExpanding ?? ''
    return ''
  }

  const renderForkRow = (fork: RailForkAtom): ReactElement => {
    const safeActive = fork.activeIndex >= 0 && fork.activeIndex < fork.items.length ? fork.activeIndex : 0
    const isSwitchTarget = branchSwitch !== null && branchSwitch.forkPlacementId === fork.forkPlacementId
    const hasDraftBranch = Boolean(fork.hasDraftBranch) && !isSwitchTarget

    let visualActiveIdx = hasDraftBranch ? fork.items.length : safeActive
    let dotState: 'normal' | 'extinguished' | 'ignite' = 'normal'
    if (isSwitchTarget && branchSwitch) {
      visualActiveIdx = branchSwitch.toIndex
      dotState = branchSwitch.phase === 'closing' ? 'extinguished' : 'ignite'
    }

    const inViewport = isForkInViewport(fork, vp)
    const isFlowLinkedHover =
      hover !== null
      && hover.source === 'flow'
      && (
        (hover.kind === 'fork' && hover.forkPlacementId === fork.forkPlacementId)
        || (hover.kind === 'range' && Boolean(hover.forkPlacementIds?.has(fork.forkPlacementId)))
        || (hover.kind === 'block' && (
          (hover.occurrenceKey !== undefined && fork.span.occurrenceKeys.includes(hover.occurrenceKey))
          || (hover.placementId !== undefined && fork.span.placementIds.includes(hover.placementId))
        ))
      )
    const isHovered = hoveredForkId === fork.forkPlacementId || isFlowLinkedHover

    const subtreeClass = getSubtreeClass(fork.topoOrder)

    const emitForkHover = (): void => {
      const forkIds = new Set<string>(fork.span.forkPlacementIds)
      forkIds.add(fork.forkPlacementId)
      setLinkedHover({
        source: 'rail',
        kind: 'range',
        occurrenceKeys: new Set(fork.span.occurrenceKeys),
        placementIds: new Set(fork.span.placementIds),
        forkPlacementIds: forkIds,
      })
    }

    return (
      <div
        key={fork.id}
        className={[
          css.forkRow,
          inViewport ? css.forkRowViewport : '',
          isHovered ? css.forkRowHover : '',
          isSwitchTarget ? css.forkRowSwitching : '',
          fork.isTruncated ? css.railTruncatePreview : '',
          subtreeClass,
        ].filter(Boolean).join(' ')}
        data-rail-fork={fork.forkPlacementId}
        data-rail-viewport={inViewport ? 'true' : undefined}
        data-rail-linked-hover={isHovered ? 'true' : undefined}
        data-rail-has-draft-branch={hasDraftBranch ? 'true' : undefined}
        data-rail-truncate-preview={fork.isTruncated ? 'true' : undefined}
        onPointerEnter={(e) => {
          setHoveredForkId(fork.forkPlacementId)
          showPreviewForElement(
            e.currentTarget,
            fork.forkTitle || '分叉点',
            `${fork.items.length + (hasDraftBranch ? 1 : 0)} 条分支${hasDraftBranch ? '（含草稿）' : ''}`,
          )
          emitForkHover()
        }}
        onPointerLeave={() => {
          setHoveredForkId((cur) => (cur === fork.forkPlacementId ? null : cur))
        }}
      >
        <div
          className={css.forkTrack}
          style={{ '--fork-visual-idx': String(visualActiveIdx) } as CSSProperties}
        >
          {fork.items.map((sib, idx) => {
            const isCenterDot = idx === visualActiveIdx
            const isActiveActual = idx === safeActive
            const sibLabel = `#${idx + 1}${sib.label ? ` (${sib.label})` : ''}`

            let glyphClass = css.dotGlyph
            if (dotState === 'extinguished') {
              if (idx === branchSwitch?.fromIndex || idx === branchSwitch?.toIndex) {
                glyphClass = `${css.dotGlyph} ${css.dotGlyphExtinguished}`
              }
            } else if (isCenterDot) {
              if (dotState === 'ignite') {
                glyphClass = `${css.dotGlyph} ${css.dotGlyphActive} ${css.dotGlyphIgnite}`
              } else {
                glyphClass = `${css.dotGlyph} ${css.dotGlyphActive}`
              }
            }

            return (
              <button
                key={sib.id}
                type="button"
                className={css.dotBtn}
                disabled={disabled}
                aria-label={
                  hasDraftBranch && isActiveActual
                    ? `返回原分支 ${sibLabel}（放弃草稿）`
                    : `切换到分支 ${sibLabel}：${sib.title}`
                }
                aria-current={!hasDraftBranch && isActiveActual ? 'true' : undefined}
                data-rail-original-branch-dot={hasDraftBranch && isActiveActual ? 'true' : undefined}
                onPointerEnter={(e) => {
                  e.stopPropagation()
                  setHoveredForkId(fork.forkPlacementId)
                  showPreviewForElement(
                    e.currentTarget,
                    hasDraftBranch && isActiveActual
                      ? `${sibLabel} · 返回原分支`
                      : `${sibLabel}${isActiveActual ? ' · 当前' : ''}`,
                    sib.title || fork.forkTitle,
                  )
                  emitForkHover()
                }}
                onClick={(e) => {
                  e.stopPropagation()
                  if (disabled) return
                  if (isActiveActual && hasDraftBranch) {
                    dismissDraftFork()
                    return
                  }
                  if (isActiveActual && !isSwitchTarget) {
                    scrollToFork(fork)
                    return
                  }
                  if (idx === safeActive) return
                  requestBranchSwitch({
                    source: 'rail',
                    forkPlacementId: fork.forkPlacementId,
                    fromIndex: safeActive,
                    toIndex: idx,
                    tipPlacementId: sib.tipPlacementId,
                    mode: 'top',
                  })
                }}
              >
                <span className={glyphClass} aria-hidden="true" />
              </button>
            )
          })}
          {hasDraftBranch && (
            <button
              key="__draft_branch__"
              type="button"
              className={css.dotBtn}
              disabled={disabled}
              aria-label={`草稿分支（未落库）：${fork.draftBranchLabel ?? '草稿分支'}`}
              aria-current="true"
              data-draft-branch-dot="true"
              onPointerEnter={(e) => {
                e.stopPropagation()
                setHoveredForkId(fork.forkPlacementId)
                showPreviewForElement(
                  e.currentTarget,
                  fork.draftBranchLabel || '草稿分支',
                  '未落库草稿分支预览',
                )
                emitForkHover()
              }}
              onClick={(e) => {
                e.stopPropagation()
              }}
            >
              <span className={`${css.dotGlyph} ${css.dotGlyphDraft}`} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    )
  }

  const renderDraftForkRow = (draftFork: RailDraftForkAtom, animateEnter = false): ReactElement => {
    const isHovered = hoveredForkId === draftFork.forkPlacementId
      || (hover !== null && hover.source === 'flow' && hover.kind === 'fork' && hover.forkPlacementId === draftFork.forkPlacementId)
    return (
      <div
        key={draftFork.id}
        ref={(el) => {
          if (el) innerAtomElRefs.current.set(draftFork.id, el)
          else innerAtomElRefs.current.delete(draftFork.id)
        }}
        className={[
          css.forkRow,
          animateEnter ? css.barRowEntering : '',
          isHovered ? css.forkRowHover : '',
        ].filter(Boolean).join(' ')}
        data-rail-fork={draftFork.forkPlacementId}
        data-rail-draft-fork="true"
        data-rail-has-draft-branch="true"
        onPointerEnter={(e) => {
          setHoveredForkId(draftFork.forkPlacementId)
          showPreviewForElement(e.currentTarget, draftFork.label, '未落库草稿分支预览')
        }}
        onPointerLeave={() => {
          setHoveredForkId((cur) => (cur === draftFork.forkPlacementId ? null : cur))
        }}
      >
        <div
          className={css.forkTrack}
          style={{ '--fork-visual-idx': '1' } as CSSProperties}
        >
          <button
            type="button"
            className={css.dotBtn}
            disabled={disabled}
            aria-label="返回原分支（放弃草稿）"
            data-rail-original-branch-dot="true"
            onPointerEnter={(e) => {
              e.stopPropagation()
              setHoveredForkId(draftFork.forkPlacementId)
              showPreviewForElement(e.currentTarget, '原分支', '点击放弃草稿返回原分支')
            }}
            onClick={(e) => {
              e.stopPropagation()
              if (disabled) return
              dismissDraftFork()
            }}
          >
            <span className={css.dotGlyph} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={css.dotBtn}
            disabled={disabled}
            aria-label={`草稿分支（未落库）：${draftFork.label}`}
            aria-current="true"
            data-draft-branch-dot="true"
            onPointerEnter={(e) => {
              e.stopPropagation()
              setHoveredForkId(draftFork.forkPlacementId)
              showPreviewForElement(e.currentTarget, draftFork.label, '未落库草稿分支预览')
            }}
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <span className={`${css.dotGlyph} ${css.dotGlyphDraft}`} aria-hidden="true" />
          </button>
        </div>
      </div>
    )
  }

  const renderBarRow = (bar: RailBarAtom, animateEnter = false): ReactElement => {
    const inViewport = isBarInViewport(bar, vp)
    const isAnchor = anchorBarId === bar.id
    const inSelection =
      selection !== null
      && (
        selection.occurrenceKeys.has(bar.anchorOccurrenceKey)
        || (bar.placementId !== undefined && selection.placementIds.has(bar.placementId))
      )
    const isFlowLinkedHover =
      hover !== null
      && hover.source === 'flow'
      && (
        (hover.kind === 'block' && (
          (hover.occurrenceKey !== undefined && (
            bar.anchorOccurrenceKey === hover.occurrenceKey
            || bar.span.occurrenceKeys.includes(hover.occurrenceKey)
          ))
          || (hover.placementId !== undefined && (
            bar.placementId === hover.placementId
            || bar.span.placementIds.includes(hover.placementId)
          ))
          || (
            hover.occurrenceKey === undefined
            && hover.placementId === undefined
            && hover.turn !== undefined
            && bar.turn === hover.turn
          )
        ))
        || (hover.kind === 'range' && (
          bar.span.occurrenceKeys.some((k) => hover.occurrenceKeys?.has(k))
          || bar.span.placementIds.some((p) => hover.placementIds?.has(p))
        ))
      )
    const isDirectHover = hoveredBarId === bar.id
    const isHovered = isDirectHover || isFlowLinkedHover
    const isBusy = busyTurn !== null && bar.turn !== undefined && bar.turn === busyTurn
    const subtreeClass = getSubtreeClass(bar.topoOrder)

    // Mutually exclusive tier class (zero :hover specificity inversion)
    let toneClass = ''
    if (bar.isDraft) toneClass = css.barBtnDraft ?? ''
    else if (inSelection) toneClass = css.barBtnSelection ?? ''
    else if (isHovered) toneClass = css.barBtnHover ?? ''
    else if (isAnchor) toneClass = css.barBtnAnchor ?? ''
    else if (inViewport) toneClass = css.barBtnViewport ?? ''

    const btnClasses = [css.barBtn, toneClass, isBusy ? css.barBtnBusy : ''].filter(Boolean)

    return (
      <div
        key={bar.id}
        ref={(el) => {
          if (el) innerAtomElRefs.current.set(bar.id, el)
          else innerAtomElRefs.current.delete(bar.id)
        }}
        className={[
          css.barRow,
          animateEnter ? css.barRowEntering : '',
          bar.isTruncated ? css.railTruncatePreview : '',
          subtreeClass,
        ].filter(Boolean).join(' ')}
        data-rail-bar={bar.anchorOccurrenceKey}
        data-rail-draft-bar={bar.isDraft ? 'true' : undefined}
        data-rail-truncate-preview={bar.isTruncated ? 'true' : undefined}
        data-rail-viewport={inViewport ? 'true' : undefined}
        data-rail-anchor={isAnchor ? 'true' : undefined}
        data-rail-linked-hover={isHovered ? 'true' : undefined}
      >
        <button
          type="button"
          className={btnClasses.join(' ')}
          aria-label={bar.isDraft ? `跳转到草稿 ${bar.label}` : `跳转到 ${bar.label}（双击选中整段）`}
          aria-current={isAnchor ? 'true' : undefined}
          onPointerEnter={(e) => {
            setHoveredBarId(bar.id)
            showPreviewForElement(e.currentTarget, bar.previewPrompt, bar.previewResponse)
            if (!bar.isDraft) {
              setLinkedHover({
                source: 'rail',
                kind: 'range',
                occurrenceKeys: new Set(bar.span.occurrenceKeys),
                placementIds: new Set(bar.span.placementIds),
                forkPlacementIds: new Set(bar.span.forkPlacementIds),
              })
            }
          }}
          onPointerLeave={() => {
            setHoveredBarId((cur) => (cur === bar.id ? null : cur))
          }}
          onFocus={(e) => {
            showPreviewForElement(e.currentTarget, bar.previewPrompt, bar.previewResponse)
          }}
          onBlur={() => setPreview(null)}
          onClick={() => scrollToBar(bar)}
          onDoubleClick={(e) => {
            if (bar.isDraft) return
            e.preventDefault()
            e.stopPropagation()
            selectFlowRange({
              occurrenceKeys: bar.span.occurrenceKeys,
              placementIds: bar.span.placementIds,
            })
            scrollToBar(bar)
          }}
        />
      </div>
    )
  }

  return (
    <div className={css.slot} data-accordion-rail="true" data-text-interaction-exclude="">
      <nav
        ref={navRef}
        className={css.frame}
        style={{ '--rail-width': `${railWidthPx}px` } as CSSProperties}
        aria-label="二维分支与用户消息导航轨"
        onPointerEnter={() => {
          pointerInsideRef.current = true
          pointerLockedZoneRef.current = {
            branchSignature: model.branchSignature,
            segCount: model.segments.length,
            startSeg: targetZone.startSeg,
            endSeg: targetZone.endSeg,
          }
        }}
        onPointerLeave={() => {
          pointerInsideRef.current = false
          pointerLockedZoneRef.current = null
          setHoveredBarId(null)
          setHoveredForkId(null)
          setZoneUnlockEpoch((n) => n + 1)
          setPreview(null)
          clearLinkedHoverIfSource('rail')
        }}
      >
        <div
          ref={outerScrollerRef}
          className={[
            css.outerScroller,
            outerFade.top ? css.outerFadeTop : '',
            outerFade.bottom ? css.outerFadeBottom : '',
          ].filter(Boolean).join(' ')}
          onScroll={updateOuterFade}
        >
          <div className={css.column}>
            {/* Top outer collapsed zone: pure 10px-pitched branch dot stack */}
            {topOuterForks.length > 0 && (
              <div className={css.outerDotsBand} data-rail-zone="top-outer">
                {topOuterForks.map((fork) => renderForkRow(fork))}
              </div>
            )}

            {/* Inner expanded/animating zone: smooth rAF accordion segments + unmasked sticky-snapped inner dots */}
            {(innerItems.length > 0 || hasActiveInnerBand) && (
              <div
                ref={innerViewportRef}
                className={css.innerViewport}
                style={
                  innerForks.length > 0
                    ? { minHeight: `${innerForks.length * PITCH_PX}px` }
                    : undefined
                }
                data-rail-zone="inner-expanded"
              >
                <div
                  ref={innerScrollerRef}
                  className={css.innerScroller}
                  onScroll={syncInnerOverlay}
                >
                  <div className={css.innerContent}>
                    {segmentBandMeta.map(({ segIdx, seg, liveEntries, shouldRenderBand, exitingBarCount, canFadeNewBars }, idx) => {
                      const forkAfter = idx < segmentBandMeta.length - 1 ? model.forks[segIdx] : undefined
                      return (
                        <div key={`inner-group:${segIdx}`}>
                          {shouldRenderBand && (
                            <div
                              ref={(el) => {
                                if (el) segmentBandRefs.current.set(segIdx, el)
                                else segmentBandRefs.current.delete(segIdx)
                              }}
                              className={css.segmentBand}
                              data-rail-segment={seg?.id ?? `seg:${segIdx}`}
                              data-rail-exiting={liveEntries.length === 0 ? 'true' : undefined}
                            >
                              {liveEntries.map((entry) =>
                                entry.kind === 'draft-fork'
                                  ? renderDraftForkRow(entry, canFadeNewBars && !seenBarIdsRef.current.has(entry.id))
                                  : renderBarRow(entry, canFadeNewBars && !seenBarIdsRef.current.has(entry.id)),
                              )}
                              {exitingBarCount > 0 && Array.from({ length: exitingBarCount }, (_, exitIdx) => (
                                <div
                                  key={`exit:${segIdx}:${exitIdx}`}
                                  className={`${css.barRow} ${css.barRowExiting}`}
                                  data-rail-exiting-bar="true"
                                  aria-hidden="true"
                                >
                                  <span className={css.barGhost} />
                                </div>
                              ))}
                            </div>
                          )}
                          {forkAfter && (
                            <div
                              ref={(el) => {
                                if (el) innerAtomElRefs.current.set(forkAfter.id, el)
                                else innerAtomElRefs.current.delete(forkAfter.id)
                              }}
                              className={css.innerForkPlaceholder}
                              aria-hidden="true"
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Unmasked overlay: inner branch dots always remain 100% explicit and flush-snapped */}
                {innerForks.length > 0 && (
                  <div
                    ref={innerOverlayRef}
                    className={css.innerDotsOverlay}
                    data-rail-inner-dots="true"
                  >
                    {innerForks.map(({ fork, rowIndex }) => (
                      <div
                        key={`slot:${fork.id}`}
                        ref={(el) => {
                          if (el) innerDotSlotRefs.current.set(fork.forkPlacementId, el)
                          else innerDotSlotRefs.current.delete(fork.forkPlacementId)
                        }}
                        className={css.innerDotSlot}
                        style={{ transform: `translate3d(0, ${rowIndex * PITCH_PX}px, 0)` }}
                      >
                        {renderForkRow(fork)}
                      </div>
                    ))}
                  </div>
                )}

              </div>
            )}

            {/* Bottom outer collapsed zone: pure 10px-pitched branch dot stack */}
            {bottomOuterForks.length > 0 && (
              <div className={css.outerDotsBand} data-rail-zone="bottom-outer">
                {bottomOuterForks.map((fork) => renderForkRow(fork))}
              </div>
            )}

          </div>
        </div>

        {preview !== null && (
          <div
            role="tooltip"
            className={css.preview}
            style={{ '--rail-preview-center': `${String(preview.centerY)}px` } as CSSProperties}
          >
            <div className={css.previewPrompt}>{preview.title}</div>
            {preview.subtitle && (
              <div className={css.previewResponse}>{preview.subtitle}</div>
            )}
          </div>
        )}
      </nav>
    </div>
  )
})
