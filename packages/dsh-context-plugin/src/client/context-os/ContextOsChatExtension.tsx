/** ContextOS owns its view policy while the host retains native rendering and scrolling. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { ContextToolbar } from './ContextToolbar.tsx'
import type { ComponentType } from 'react'
import { AccordionBranchRail } from './AccordionBranchRail.tsx'
import { applyContextOp, fetchWorkspaceState, type ChatPage } from './api.ts'
import { ContextFlow } from './ContextFlow.tsx'
import { CompactNotice } from './CompactNotice.tsx'
import { InjectionNotices } from './InjectionNotices.tsx'
import { createContextMeter, type MeterSessionService } from './context-meter.ts'
import {
  ContextHighlightContext,
  createForkFlipRegistry,
  EMPTY_HIGHLIGHT_STATE,
  type ActionPreviewHighlight,
  type BranchSwitchRequest,
  type BranchSwitchState,
  type ContextHighlightController,
  type ContextHighlightState,
  type DraftGuard,
  type DraftOverlayState,
  type FlowRangeSelectTarget,
  type HighlightSource,
  type LinkedHoverTarget,
  type SelectionHighlight,
  type ViewportVisibleRange,
} from './highlight.ts'
import {
  HostKitProvider,
  type ChatFlowContextOsProps,
  type ChatNode,
  type ChatViewExtension,
  type ChatViewExtensionOverride,
  type ChatViewExtensionWrapperProps,
} from './host-kit.tsx'
import { deriveFallbackRawProjection, filterRawChatView } from './raw-projection.ts'
import { extractVisibleScrollOrder, reconcileContextFlowItems } from './reconcile-step.ts'
import { useContextState } from './useContextState.ts'
import type { SessionCapabilityHint, WorkspaceViewState } from './types.ts'
import { containsPlacement, navigationChain, visibleItems } from './chat-window.ts'
import { branchSignature, capturePosition, createReadingMemory, restorePosition, type ReadingPosition } from './reading-position.ts'

const CLOSE_LATCH_MS = 75
const ENTER_SETTLE_MS = 195
const FLIP_EDGE_SETTLE_MS = 250
const BOTTOM_FOLLOW_THRESHOLD = 24
const PROGRAMMATIC_SCROLL_GRACE_MS = 80
const USER_UP_INTENT_GRACE_MS = 400
const SCROLL_UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home'])
const SCROLL_DOWN_KEYS = new Set(['ArrowDown', 'PageDown', 'End'])

function chatPagingMargin(scroller: HTMLElement): number {
  return Math.min(320, scroller.clientHeight / 2)
}

function isAtTailPage(state: WorkspaceViewState): boolean {
  return !state.chatWindow || state.chatWindow.end === state.chatWindow.total
}

function makeBottomReadingPosition(state: WorkspaceViewState, scrollTop: number): ReadingPosition {
  const cursor = state.activeCursor ?? state.graph?.activeCursor
  return {
    sessionId: state.sessionId,
    branch: branchSignature(state),
    tip: cursor?.kind === 'placement' ? cursor.placementId : (state.chatWindow?.directory ?? state.chain).at(-1)?.placementId ?? null,
    anchorPlacementId: null,
    anchorKey: null,
    anchorOffset: 0,
    scrollTop,
    atBottom: true,
  }
}

function hasRestorableNonBottomAnchor(col: HTMLElement, scroller: HTMLElement, mem: ReadingPosition): boolean {
  if (mem.atBottom) return false
  if (mem.anchorPlacementId) {
    return Array.from(col.querySelectorAll<HTMLElement>('[data-context-block]'))
      .some(el => el.dataset.placementId === mem.anchorPlacementId)
  }
  if (mem.anchorKey) {
    return Array.from(col.querySelectorAll<HTMLElement>('[data-context-block]'))
      .some(el => el.dataset.contextBlock === mem.anchorKey)
  }
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
  return mem.scrollTop < max - BOTTOM_FOLLOW_THRESHOLD
}

function isEditableEventTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function canInnerAncestorScrollUp(target: EventTarget | null, scroller: HTMLElement): boolean {
  let cur = target instanceof HTMLElement ? target : null
  if (!cur || !scroller.contains(cur)) return false
  while (cur && cur !== scroller) {
    const oy = window.getComputedStyle(cur).overflowY
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay')
      && cur.scrollHeight > cur.clientHeight + 1
      && cur.scrollTop > 0) {
      return true
    }
    cur = cur.parentElement
  }
  return false
}

function canInnerAncestorScrollDown(target: EventTarget | null, scroller: HTMLElement): boolean {
  let cur = target instanceof HTMLElement ? target : null
  if (!cur || !scroller.contains(cur)) return false
  while (cur && cur !== scroller) {
    const oy = window.getComputedStyle(cur).overflowY
    if ((oy === 'auto' || oy === 'scroll' || oy === 'overlay')
      && cur.scrollHeight > cur.clientHeight + 1
      && cur.scrollTop + cur.clientHeight < cur.scrollHeight - 1) {
      return true
    }
    cur = cur.parentElement
  }
  return false
}

interface PendingScrollRestore {
  readonly token: number
  readonly source: HighlightSource
  readonly forkPlacementId: string
  readonly anchorTop: number | null
  readonly targetBranchSig: string
  readonly expectedRevision: number
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function escapeAttrValue(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') {
    return CSS.escape(value)
  }
  return value.replace(/["\\]/g, '\\$&')
}

/** Register one stable wrapper in the generic Chat extension roster. */
export function createContextOsChatExtension(Settings?: ComponentType, uiSession?: MeterSessionService): ChatViewExtension {
  const meter = uiSession?.provide ? createContextMeter(uiSession) : undefined
  return { id: 'dsh-context-os', priority: 10, Wrapper: props => <ContextOsChatExtensionWrapper {...props} Settings={Settings} meter={meter} /> }
}

/** Derive ContextOS capability hints without depending on the host's Session row types. */
function sessionCapabilityHint(input: ChatViewExtensionWrapperProps['input']): SessionCapabilityHint {
  const row = input.sessionRow as {
    projections?: { agentPreset?: unknown; mode?: unknown }
    projectionValues?: { agentPreset?: unknown; mode?: unknown }
  } | undefined
  const rawPreset = input.agentPreset ?? row?.projectionValues?.agentPreset ?? row?.projections?.agentPreset
  const agentPreset = typeof rawPreset === 'string' && rawPreset.length > 0 ? rawPreset : undefined
  const rawMode = row?.projectionValues?.mode ?? row?.projections?.mode
  const mode = typeof rawMode === 'string' && rawMode.length > 0 ? rawMode : undefined
  const isAcp = mode === 'external'
  return {
    ...(input.blank ? { blank: true } : {}),
    ...(agentPreset ? { agentPreset } : {}),
    ...(mode ? { mode } : {}),
    ...(isAcp ? { isAcp: true } : {}),
  }
}

/** Adapt one native Chat view through explicitly supplied host capabilities. */
export function ContextOsChatExtensionWrapper({ input, hostKit, children, Settings, meter }: ChatViewExtensionWrapperProps & {
  Settings?: ComponentType | undefined
  meter?: ReturnType<typeof createContextMeter> | undefined
}) {
  const sessionHint = useMemo(() => sessionCapabilityHint(input), [input.sessionRow, input.agentPreset, input.blank])
  const floatingActionsRef = useRef<{ run: () => void; openTraces: () => void } | null>(null)
  const [floatingBusy, setFloatingBusy] = useState(false)
  const registerFloatingActions = useCallback((actions: { run: () => void; openTraces: () => void } | null) => {
    floatingActionsRef.current = actions
  }, [])

  // Shared 3-tier highlight coordinator + FLIP registry bridging middle ContextFlow and right AccordionBranchRail
  const [highlightState, setHighlightState] = useState<ContextHighlightState>(EMPTY_HIGHLIGHT_STATE)
  const [branchSwitch, setBranchSwitch] = useState<BranchSwitchState | null>(null)
  const [releaseFollowToken, setReleaseFollowToken] = useState(0)

  const flipRegistryRef = useRef(createForkFlipRegistry())
  const selectFlowRangeHandlerRef = useRef<((target: FlowRangeSelectTarget) => void) | null>(null)
  const draftGuardRef = useRef<DraftGuard | null>(null)
  const hostListRefObjRef = useRef<RefObject<HTMLDivElement | null> | null>(null)
  const hostColumnRefObjRef = useRef<RefObject<HTMLDivElement | null> | null>(null)
  const [reading] = useState(createReadingMemory)
  const pagePosition = useRef<ReadingPosition | null>(null)
  const settlePositionRef = useRef<ReadingPosition | null>(null)
  const lastJumpReleaseRef = useRef<string | null>(null)
  const opened = useRef<string | null>(null)
  const followingBottomRef = useRef(true)
  const lastScrollHeightRef = useRef(0)
  const lastObservedTopRef = useRef(0)
  const programmaticTopRef = useRef<{ top: number; until: number } | null>(null)
  const userUpIntentUntilRef = useRef(0)
  const ownInputTrackerRef = useRef<{ sessionId: string; branch: string; key: string | null; total: number } | null>(null)
  const pagingRef = useRef(false)
  const pagingTokenRef = useRef(0)
  const autoFillPendingRef = useRef(false)
  const stalledAutoFillKeysRef = useRef(new Set<string>())
  const pendingScrollRestoreRef = useRef<PendingScrollRestore | null>(null)
  const switchTokenRef = useRef(0)
  const switchTimersRef = useRef<number[]>([])
  const flipCleanupTimerRef = useRef<number | null>(null)
  const flipRafRef = useRef<number | null>(null)
  const settleRafRef = useRef<number | null>(null)

  const clearSwitchTimers = useCallback(() => {
    for (const id of switchTimersRef.current) {
      window.clearTimeout(id)
    }
    switchTimersRef.current = []
  }, [])

  const clearColumnFlip = useCallback(() => {
    if (flipRafRef.current !== null) {
      window.cancelAnimationFrame(flipRafRef.current)
      flipRafRef.current = null
    }
    if (settleRafRef.current !== null) {
      window.cancelAnimationFrame(settleRafRef.current)
      settleRafRef.current = null
    }
    if (flipCleanupTimerRef.current !== null) {
      window.clearTimeout(flipCleanupTimerRef.current)
      flipCleanupTimerRef.current = null
    }
    const col = hostColumnRefObjRef.current?.current ?? null
    if (col) {
      col.style.transition = ''
      col.style.transform = ''
      col.style.willChange = ''
    }
  }, [])

  useEffect(() => () => {
    clearSwitchTimers()
    clearColumnFlip()
    pagingTokenRef.current += 1
    pagingRef.current = false
    autoFillPendingRef.current = false
  }, [clearSwitchTimers, clearColumnFlip])

  useEffect(() => {
    switchTokenRef.current += 1
    clearSwitchTimers()
    clearColumnFlip()
    pagingTokenRef.current += 1
    pagingRef.current = false
    autoFillPendingRef.current = false
    stalledAutoFillKeysRef.current.clear()
    pendingScrollRestoreRef.current = null
    settlePositionRef.current = null
    lastJumpReleaseRef.current = null
    setBranchSwitch(null)
    setHighlightState(EMPTY_HIGHLIGHT_STATE)
  }, [input.sessionId, clearSwitchTimers, clearColumnFlip])

  const resolveScrollContainer = useCallback((): HTMLElement | null => {
    const col = hostColumnRefObjRef.current?.current ?? null
    if (col) {
      const outer = col.closest<HTMLElement>('[data-conversation-scroll]')
      if (outer) return outer
    }
    const list = hostListRefObjRef.current?.current ?? null
    if (list) {
      return list.closest<HTMLElement>('[data-conversation-scroll]') ?? list
    }
    if (typeof document !== 'undefined') {
      return document.querySelector<HTMLElement>('[data-conversation-scroll]')
    }
    return null
  }, [])

  const resolveColumn = useCallback(() => hostColumnRefObjRef.current?.current
    ?? resolveScrollContainer()?.querySelector<HTMLElement>('[data-context-os-flow]') ?? null, [resolveScrollContainer])
  const recordScrollGeometry = useCallback((scroller: HTMLElement, markProgrammatic = false) => {
    lastScrollHeightRef.current = scroller.scrollHeight
    lastObservedTopRef.current = scroller.scrollTop
    if (markProgrammatic) {
      programmaticTopRef.current = { top: scroller.scrollTop, until: Date.now() + PROGRAMMATIC_SCROLL_GRACE_MS }
    }
  }, [])
  const pinToBottom = useCallback((scroller: HTMLElement, current?: WorkspaceViewState | null, saveMemory = false) => {
    if (current && !isAtTailPage(current)) return false
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (Math.abs(scroller.scrollTop - max) >= 0.5) {
      scroller.scrollTop = max
    }
    recordScrollGeometry(scroller, true)
    if (saveMemory && current) {
      reading.save(makeBottomReadingPosition(current, scroller.scrollTop))
    }
    return true
  }, [reading, recordScrollGeometry])
  const releaseFollowForNavigation = useCallback(() => {
    followingBottomRef.current = false
    setReleaseFollowToken(n => n + 1)
  }, [])
  const isFollowingBottom = useCallback(() => followingBottomRef.current, [])
  const position = useCallback((current: WorkspaceViewState) => {
    const scroller = resolveScrollContainer()
    const column = resolveColumn()
    return scroller && column ? capturePosition(current, scroller, column) : null
  }, [resolveColumn, resolveScrollContainer])
  const beforePageCommit = useCallback((current: WorkspaceViewState, incoming: WorkspaceViewState) => {
    if (pendingScrollRestoreRef.current || !opened.current) return
    if (followingBottomRef.current && isAtTailPage(incoming)) return
    pagePosition.current = position(current)
    setReleaseFollowToken(n => n + 1)
  }, [position])
  const contextState = useContextState({
    reading, beforePageCommit, isFollowingBottom,
    sessionId: input.sessionId,
    running: input.running,
    blank: input.blank,
    sessionHint,
    selectedProvider: (input.sessionRow as { projectionValues?: { modelSelection?: { next?: { provider?: string } } } } | undefined)
      ?.projectionValues?.modelSelection?.next?.provider,
    latestChatOrderLen: input.order.length,
    latestTurn: input.chatSnapshot.timeline.turnOrder.at(-1),
  })
  const contextModeActive = contextState.available && contextState.effectiveMode === 'context'
    && contextState.state?.sessionId === input.sessionId

  const registerSelectFlowRange = useCallback((handler: ((target: FlowRangeSelectTarget) => void) | null) => {
    selectFlowRangeHandlerRef.current = handler
  }, [])

  const pendingRange = useRef<{ sessionId: string; revision: number; target: FlowRangeSelectTarget } | null>(null)
  const selectFlowRange = useCallback((target: FlowRangeSelectTarget) => {
    const current = contextState.state
    if (current?.chatWindow && target.placementIds.some(id => !current.chain.some(row => row.placementId === id))) {
      const range = { sessionId: current.sessionId, revision: current.revision, target }
      pendingRange.current = range
      void contextState.loadAll().catch(() => {
        if (pendingRange.current === range) pendingRange.current = null
      })
      return
    }
    selectFlowRangeHandlerRef.current?.(target)
  }, [contextState.state, contextState.loadAll])
  useEffect(() => {
    const range = pendingRange.current
    const current = contextState.state
    if (!range || current?.chatWindow) return
    pendingRange.current = null
    if (current?.sessionId === range.sessionId && current.revision === range.revision) {
      selectFlowRangeHandlerRef.current?.(range.target)
    }
  }, [contextState.state])

  const setLinkedHover = useCallback((next: LinkedHoverTarget | null) => {
    setHighlightState((prev) => (prev.linkedHover === next ? prev : { ...prev, linkedHover: next }))
  }, [])
  const clearLinkedHoverIfSource = useCallback((source: HighlightSource) => {
    setHighlightState((prev) =>
      prev.linkedHover && prev.linkedHover.source === source
        ? { ...prev, linkedHover: null }
        : prev,
    )
  }, [])
  const setViewportRange = useCallback((next: ViewportVisibleRange) => {
    setHighlightState((prev) => ({ ...prev, viewport: next }))
  }, [])
  const setSelection = useCallback((next: SelectionHighlight | null) => {
    setHighlightState((prev) => (prev.selection === next ? prev : { ...prev, selection: next }))
  }, [])
  const setActionPreview = useCallback((next: ActionPreviewHighlight | null) => {
    setHighlightState((prev) => (prev.actionPreview === next ? prev : { ...prev, actionPreview: next }))
  }, [])
  const setVisibleUser = useCallback((occurrenceKey: string, expanded: boolean) => {
    setHighlightState((prev) => {
      const has = prev.visibleUsers.has(occurrenceKey)
      if (has === expanded) return prev
      const next = new Set(prev.visibleUsers)
      if (expanded) next.add(occurrenceKey)
      else next.delete(occurrenceKey)
      return { ...prev, visibleUsers: next }
    })
  }, [])
  const setDraftOverlay = useCallback((next: DraftOverlayState) => {
    setHighlightState((prev) => (prev.draftOverlay === next ? prev : { ...prev, draftOverlay: next }))
  }, [])
  const registerDraftGuard = useCallback((guard: DraftGuard | null) => {
    draftGuardRef.current = guard
  }, [])
  const dismissDraftFork = useCallback(() => {
    const guard = draftGuardRef.current
    if (!guard?.hasDraft()) return
    if (guard.isDirty()) {
      const confirmed = window.confirm('当前有未保存的草稿，返回原分支将放弃这些更改。确定放弃并回到原分支吗？')
      if (!confirmed) return
    }
    guard.clearAllDrafts()
  }, [])

  const state = contextState.state?.sessionId === input.sessionId ? contextState.state : null
  const stateRef = useRef<WorkspaceViewState | null>(state)
  stateRef.current = state
  const contextModeActiveRef = useRef(contextModeActive)
  contextModeActiveRef.current = contextModeActive
  const sessionIdRef = useRef(input.sessionId)
  sessionIdRef.current = input.sessionId
  const jumpingRef = useRef(contextState.jumping)
  jumpingRef.current = contextState.jumping
  const pendingScrollPlacementIdRef = useRef(contextState.pendingScrollPlacementId)
  pendingScrollPlacementIdRef.current = contextState.pendingScrollPlacementId
  const loadingRef = useRef(contextState.loading)
  loadingRef.current = contextState.loading
  const branchSwitchPhaseRef = useRef(branchSwitch?.phase ?? null)
  branchSwitchPhaseRef.current = branchSwitch?.phase ?? null

  const maybeAutoFillRef = useRef<() => void>(() => {})

  const requestPageLoad = useCallback((
    current: WorkspaceViewState,
    request: ChatPage,
    source: 'auto' | 'user',
  ): boolean => {
    const page = current.chatWindow
    if (!page || pagingRef.current) return false
    const direction = request.beforePlacementId ? 'before' : request.afterPlacementId ? 'after' : 'anchor'
    const windowKey = `${current.sessionId}:${current.revision}:${page.start}:${page.end}:${page.total}:${direction}`
    if (source === 'auto' && stalledAutoFillKeysRef.current.has(windowKey)) return false

    const token = ++pagingTokenRef.current
    pagingRef.current = true
    autoFillPendingRef.current = false
    const startBefore = page.start
    const endBefore = page.end
    const revisionBefore = current.revision
    const sessionBefore = current.sessionId

    void Promise.resolve(contextState.loadPage(request)).then((committed) => {
      if (pagingTokenRef.current !== token) return
      pagingRef.current = false
      const advanced = Boolean(
        committed
        && committed.sessionId === sessionBefore
        && committed.revision === revisionBefore
        && committed.chatWindow
        && (committed.chatWindow.start < startBefore || committed.chatWindow.end > endBefore),
      )
      if (advanced) {
        stalledAutoFillKeysRef.current.clear()
        if (autoFillPendingRef.current) {
          autoFillPendingRef.current = false
          maybeAutoFillRef.current()
        }
        return
      }
      const after = stateRef.current
      if (
        after
        && after.sessionId === sessionBefore
        && after.revision === revisionBefore
        && after.chatWindow
        && after.chatWindow.start === startBefore
        && after.chatWindow.end === endBefore
      ) {
        stalledAutoFillKeysRef.current.add(windowKey)
        autoFillPendingRef.current = false
        return
      }
      if (autoFillPendingRef.current) {
        autoFillPendingRef.current = false
        maybeAutoFillRef.current()
      }
    }, () => {
      if (pagingTokenRef.current !== token) return
      pagingRef.current = false
      stalledAutoFillKeysRef.current.add(windowKey)
      autoFillPendingRef.current = false
    })
    return true
  }, [contextState.loadPage])

  const maybeAutoFillWindow = useCallback(() => {
    if (!contextModeActiveRef.current || loadingRef.current) return
    const current = stateRef.current
    if (!current || current.sessionId !== sessionIdRef.current) return
    if (
      pendingScrollRestoreRef.current
      || settlePositionRef.current
      || jumpingRef.current
      || pendingScrollPlacementIdRef.current
      || branchSwitchPhaseRef.current === 'closing'
    ) return
    const page = current.chatWindow
    if (!page || (page.start === 0 && page.end >= page.total)) return
    const scroller = resolveScrollContainer()
    if (!scroller || scroller.clientHeight <= 0) return
    const margin = chatPagingMargin(scroller)
    if (scroller.scrollHeight > scroller.clientHeight + margin) return
    if (pagingRef.current) {
      autoFillPendingRef.current = true
      return
    }
    const first = current.chain[0]
    const last = current.chain.at(-1)
    if (page.start > 0 && first) {
      if (requestPageLoad(current, { beforePlacementId: first.placementId ?? first.nodeId }, 'auto')) return
    }
    if (page.start === 0 && page.end < page.total && last) {
      requestPageLoad(current, { afterPlacementId: last.placementId ?? last.nodeId }, 'auto')
    }
  }, [resolveScrollContainer, requestPageLoad])
  maybeAutoFillRef.current = maybeAutoFillWindow

  // Unified zero-flash monotonic branch switch coordinator:
  // 1. Dispatches cursor.set at 0ms (zero artificial delay, zero full-flow busy re-render).
  // 2. Buffers incoming response until the short closing beat finishes (if fast), or stays cleanly
  //    in closing/waiting state until response arrives (if slow) — never reverts to old state.
  // 3. Commits new state + releaseFollowToken + entering phase in a single batched React render.
  const requestBranchSwitch = useCallback((req: BranchSwitchRequest) => {
    const currentState = stateRef.current
    if (!currentState || input.running) return
    if (req.fromIndex === req.toIndex) return

    const guard = draftGuardRef.current
    if (guard?.hasDraft()) {
      if (guard.isDirty()) {
        const confirmed = window.confirm('当前有未保存的草稿，切换分支将放弃这些更改。确定放弃并切换分支吗？')
        if (!confirmed) return
      }
      guard.clearAllDrafts()
    }

    clearSwitchTimers()
    clearColumnFlip()
    settlePositionRef.current = null

    const previous = position(currentState)
    if (previous) {
      reading.save(previous)
      reading.flush()
    }

    const token = switchTokenRef.current + 1
    switchTokenRef.current = token
    const reduced = prefersReducedMotion()
    const mode = req.mode ?? 'top'
    const anchorTop = req.anchorTop ?? null

    if (!reduced) {
      setBranchSwitch({
        token,
        source: req.source,
        forkPlacementId: req.forkPlacementId,
        fromIndex: req.fromIndex,
        toIndex: req.toIndex,
        phase: 'closing',
        mode,
        anchorTop,
      })
    }

    let minCloseDone = reduced
    let arrivedState: WorkspaceViewState | null = null
    let committed = false

    const tryCommit = (): void => {
      if (committed || token !== switchTokenRef.current) return
      if (!minCloseDone || arrivedState === null) return
      committed = true

      const nextState = arrivedState
      const targetBranchSig = branchSignature(nextState)

      pendingScrollRestoreRef.current = {
        token,
        source: req.source,
        forkPlacementId: req.forkPlacementId,
        anchorTop,
        targetBranchSig,
        expectedRevision: nextState.revision,
      }

      // Batched single commit: tell host scroll to release tail-follow, commit new branch state,
      // and advance animation monotonically to entering.
      setReleaseFollowToken((n) => n + 1)
      contextState.setState(nextState)
      if (!reduced) {
        setBranchSwitch((prev) =>
          prev && prev.token === token ? { ...prev, phase: 'entering' } : prev,
        )
        const settleTimer = window.setTimeout(() => {
          setBranchSwitch((prev) => (prev && prev.token === token ? null : prev))
        }, ENTER_SETTLE_MS)
        switchTimersRef.current.push(settleTimer)
      }
    }

    if (!reduced) {
      const closeTimer = window.setTimeout(() => {
        minCloseDone = true
        tryCommit()
      }, CLOSE_LATCH_MS)
      switchTimersRef.current.push(closeTimer)
    }

    // The fork row belongs to the selected child (also works for the synthetic root fork).
    const fork = (currentState.chatWindow?.directory ?? currentState.chain).find(node => node.siblings
      && (node.siblings.parentId ?? '__root__') === req.forkPlacementId)
    const forkChild = fork?.siblings?.items[req.toIndex]?.id ?? req.forkPlacementId
    const remembered = req.source === 'rail' ? reading.read(input.sessionId, undefined, req.tipPlacementId) : undefined
    const anchorPlacementId = remembered?.atBottom ? undefined : remembered?.anchorPlacementId ?? forkChild
    void applyContextOp(
      input.sessionId,
      { type: 'cursor.set', cursor: { kind: 'placement', placementId: req.tipPlacementId } },
      { expectedRevision: currentState.revision, page: { anchorPlacementId } },
    ).then(async (res) => {
      if (token !== switchTokenRef.current) return
      let next = res.state
      // A different tab may have extended this leaf since it was last visited. The tip is
      // a request hint only. Verify the actual path before committing the rail transition.
      if (req.source === 'rail' && next.chatWindow) {
        const actual = reading.read(input.sessionId, branchSignature(next))
        const target = actual?.atBottom ? undefined : actual?.anchorPlacementId ?? forkChild
        if (target !== anchorPlacementId && (target ? !containsPlacement(next, target) : next.chatWindow.end < next.chatWindow.total)) {
          const page = await fetchWorkspaceState(input.sessionId, sessionHint, undefined, { anchorPlacementId: target })
          if (token !== switchTokenRef.current || page.revision !== next.revision) throw new Error('分支已变化')
          next = page
        }
      }
      arrivedState = next
      tryCommit()
    }).catch(() => {
      if (token !== switchTokenRef.current) return
      pendingScrollRestoreRef.current = null
      setBranchSwitch((prev) => (prev && prev.token === token ? null : prev))
      void contextState.refresh(true)
    })
  }, [
    input.running,
    input.sessionId,
    clearSwitchTimers,
    clearColumnFlip,
    position, reading, sessionHint,
    contextState.setState,
    contextState.refresh,
  ])

  // Post-commit scroll authority: runs in parent `useLayoutEffect` strictly AFTER `ChatView`/`useChatScroll`
  // and strictly BEFORE first paint, guaranteeing exact middle pinning (+ smooth edge FLIP) or rail scroll memory.
  useLayoutEffect(() => {
    if (!contextModeActive || !state) {
      opened.current = null
      pagePosition.current = null
      settlePositionRef.current = null
      lastJumpReleaseRef.current = null
      return
    }
    const pending = pendingScrollRestoreRef.current
    const scroller = resolveScrollContainer()
    const col = resolveColumn()
    if (!scroller || !col) return
    const first = opened.current !== input.sessionId
    opened.current = input.sessionId
    if (first) {
      programmaticTopRef.current = null
      userUpIntentUntilRef.current = 0
      ownInputTrackerRef.current = null
    }
    const saved = pagePosition.current
    pagePosition.current = null
    if (contextState.jumping || contextState.pendingScrollPlacementId) {
      pendingScrollRestoreRef.current = null
      settlePositionRef.current = null
      followingBottomRef.current = false
      const jumpKey = `${input.sessionId}:${contextState.pendingScrollPlacementId ?? 'jumping'}`
      if (lastJumpReleaseRef.current !== jumpKey) {
        lastJumpReleaseRef.current = jumpKey
        setReleaseFollowToken(n => n + 1)
      }
      return
    }
    lastJumpReleaseRef.current = null
    if (!pending) {
      const settle = settlePositionRef.current
      if (settle && settle.sessionId === input.sessionId) {
        settlePositionRef.current = null
        followingBottomRef.current = false
        restorePosition(scroller, col, settle)
        recordScrollGeometry(scroller, true)
      } else if (first) {
        const mem = reading.read(input.sessionId, branchSignature(state))
        if (mem && hasRestorableNonBottomAnchor(col, scroller, mem)) {
          followingBottomRef.current = false
          restorePosition(scroller, col, mem)
          recordScrollGeometry(scroller, true)
          settlePositionRef.current = mem
          setReleaseFollowToken(n => n + 1)
        } else {
          followingBottomRef.current = true
          pinToBottom(scroller, state, Boolean(mem && !mem.atBottom))
        }
      } else if (saved && saved.sessionId === input.sessionId) {
        restorePosition(scroller, col, saved)
        recordScrollGeometry(scroller, true)
      } else if (followingBottomRef.current && isAtTailPage(state)) {
        pinToBottom(scroller, state, true)
      } else {
        recordScrollGeometry(scroller, false)
      }
      return
    }
    if (state.revision < pending.expectedRevision) return
    pendingScrollRestoreRef.current = null

    clearColumnFlip()

    if (pending.source === 'flow') {
      followingBottomRef.current = false
      const forkEl = col.querySelector<HTMLElement>(
        `[data-fork-placement-id="${escapeAttrValue(pending.forkPlacementId)}"]`,
      )
      if (forkEl && pending.anchorTop !== null) {
        const nextRect = forkEl.getBoundingClientRect()
        const deltaY = nextRect.top - pending.anchorTop
        if (Math.abs(deltaY) >= 0.5) {
          scroller.scrollTop += deltaY
        }
        recordScrollGeometry(scroller, true)

        const settledTop = forkEl.getBoundingClientRect().top
        const residual = pending.anchorTop - settledTop
        const maxVisualShift = Math.max(120, scroller.clientHeight * 0.85)

        if (!prefersReducedMotion() && Math.abs(residual) >= 2) {
          // Physical scroll boundary hit (top or bottom edge): keep fork visually anchored on frame 0
          // via FLIP transform, then smoothly glide with the user's eye to its true boundary resting spot.
          const clampedResidual = Math.max(-maxVisualShift, Math.min(maxVisualShift, residual))
          col.style.transition = 'none'
          col.style.willChange = 'transform'
          col.style.transform = `translate3d(0, ${clampedResidual}px, 0)`
          void col.offsetHeight
          flipRafRef.current = window.requestAnimationFrame(() => {
            flipRafRef.current = null
            const liveCol = hostColumnRefObjRef.current?.current ?? null
            if (!liveCol) return
            liveCol.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
            liveCol.style.transform = 'translate3d(0, 0, 0)'
          })
          flipCleanupTimerRef.current = window.setTimeout(() => {
            flipCleanupTimerRef.current = null
            clearColumnFlip()
          }, FLIP_EDGE_SETTLE_MS)
        } else {
          // One-frame async layout settle check (e.g. markdown/image sizing) when not user-scrolled
          const lockedScrollTop = scroller.scrollTop
          const targetAnchorTop = pending.anchorTop
          const forkId = pending.forkPlacementId
          settleRafRef.current = window.requestAnimationFrame(() => {
            settleRafRef.current = null
            if (Math.abs(scroller.scrollTop - lockedScrollTop) >= 1) return
            const latestFork = hostColumnRefObjRef.current?.current?.querySelector<HTMLElement>(
              `[data-fork-placement-id="${escapeAttrValue(forkId)}"]`,
            )
            if (!latestFork) return
            const drift = latestFork.getBoundingClientRect().top - targetAnchorTop
            if (Math.abs(drift) >= 1) {
              scroller.scrollTop += drift
              recordScrollGeometry(scroller, true)
            }
          })
        }
      }
      return
    }

    // source === 'rail': restore remembered scroll position for the target branch
    const mem = reading.read(input.sessionId, pending.targetBranchSig)
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (mem && (!mem.anchorPlacementId || mem.atBottom || containsPlacement(state, mem.anchorPlacementId))) {
      if (mem.atBottom || !hasRestorableNonBottomAnchor(col, scroller, mem)) {
        followingBottomRef.current = true
        pinToBottom(scroller, state, true)
      } else {
        followingBottomRef.current = false
        restorePosition(scroller, col, mem)
        recordScrollGeometry(scroller, true)
      }
      return
    }

    // First visit to this branch from right rail: softly place the switched fork in upper-middle view
    const forkEl = col.querySelector<HTMLElement>(
      `[data-fork-placement-id="${escapeAttrValue(pending.forkPlacementId)}"]`,
    )
    if (forkEl) {
      followingBottomRef.current = false
      const scrollerRect = scroller.getBoundingClientRect()
      const curOffset = forkEl.getBoundingClientRect().top - scrollerRect.top
      const desiredOffset = Math.min(220, scrollerRect.height * 0.34)
      scroller.scrollTop = Math.max(0, Math.min(maxScroll, scroller.scrollTop + curOffset - desiredOffset))
      recordScrollGeometry(scroller, true)
    } else {
      followingBottomRef.current = true
      pinToBottom(scroller, state, true)
    }
  }, [state, branchSwitch?.token, releaseFollowToken, input.sessionId, resolveScrollContainer, resolveColumn, clearColumnFlip,
    contextModeActive, contextState.jumping, contextState.pendingScrollPlacementId, reading, pinToBottom, recordScrollGeometry])

  useLayoutEffect(() => {
    if (!contextModeActive) return
    const scroller = resolveScrollContainer()
    if (!scroller) return
    const col = resolveColumn()
    let writing: number | undefined
    let visibilityRaf: number | null = null
    let touchStartY: number | null = null
    let pointerDownOnScroller = false
    const flush = () => {
      window.clearTimeout(writing)
      reading.flush()
    }
    const scheduleFlush = () => {
      window.clearTimeout(writing)
      writing = window.setTimeout(flush, 150)
    }
    const markUserScrollUp = () => {
      userUpIntentUntilRef.current = Date.now() + USER_UP_INTENT_GRACE_MS
      if (followingBottomRef.current) {
        followingBottomRef.current = false
      }
    }
    const tryEdgePage = (direction: 'up' | 'down') => {
      const current = stateRef.current
      if (
        !current
        || current.sessionId !== input.sessionId
        || pendingScrollRestoreRef.current
        || settlePositionRef.current
        || contextState.jumping
        || contextState.pendingScrollPlacementId
      ) return
      const page = current.chatWindow
      if (!page || pagingRef.current || scroller.clientHeight <= 0) return
      const margin = chatPagingMargin(scroller)
      if (direction === 'up') {
        const first = current.chain[0]
        if (first && page.start > 0 && scroller.scrollTop <= margin) {
          requestPageLoad(current, { beforePlacementId: first.placementId ?? first.nodeId }, 'user')
        }
      } else {
        const last = current.chain.at(-1)
        const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
        const distToBottom = max - scroller.scrollTop
        if (last && page.end < page.total && distToBottom <= margin) {
          requestPageLoad(current, { afterPlacementId: last.placementId ?? last.nodeId }, 'user')
        }
      }
    }
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0 && !canInnerAncestorScrollUp(event.target, scroller)) {
        markUserScrollUp()
        tryEdgePage('up')
      } else if (event.deltaY > 0 && !canInnerAncestorScrollDown(event.target, scroller)) {
        tryEdgePage('down')
      }
    }
    const onTouchStart = (event: TouchEvent) => {
      touchStartY = event.touches[0]?.clientY ?? null
    }
    const onTouchMove = (event: TouchEvent) => {
      const y = event.touches[0]?.clientY
      if (touchStartY !== null && y !== undefined) {
        if (y - touchStartY > 4 && !canInnerAncestorScrollUp(event.target, scroller)) {
          markUserScrollUp()
          tryEdgePage('up')
        } else if (touchStartY - y > 4 && !canInnerAncestorScrollDown(event.target, scroller)) {
          tryEdgePage('down')
        }
      }
      if (y !== undefined) touchStartY = y
    }
    const onTouchEnd = () => {
      touchStartY = null
    }
    const onPointerDown = (event: PointerEvent) => {
      // Clicking directly on the scroll container (e.g. dragging the native scrollbar thumb)
      if (event.target === scroller) {
        pointerDownOnScroller = true
        userUpIntentUntilRef.current = Date.now() + USER_UP_INTENT_GRACE_MS
      }
    }
    const onPointerRelease = () => {
      pointerDownOnScroller = false
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (isEditableEventTarget(event.target)) return
      if (SCROLL_UP_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey)) {
        if (!canInnerAncestorScrollUp(event.target, scroller)) {
          markUserScrollUp()
          tryEdgePage('up')
        }
      } else if (SCROLL_DOWN_KEYS.has(event.key) || (event.key === ' ' && !event.shiftKey)) {
        if (!canInnerAncestorScrollDown(event.target, scroller)) {
          tryEdgePage('down')
        }
      }
    }
    const onScroll = () => {
      const current = stateRef.current
      if (!current || current.sessionId !== input.sessionId || pendingScrollRestoreRef.current || settlePositionRef.current || contextState.jumping) return
      const now = Date.now()
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      const top = scroller.scrollTop
      const distToBottom = max - top
      const atTail = isAtTailPage(current)
      const prog = programmaticTopRef.current
      const isProgrammatic = prog !== null && now <= prog.until && Math.abs(top - prog.top) < 1
      if (isProgrammatic) {
        programmaticTopRef.current = null
        if (followingBottomRef.current && atTail && distToBottom >= 0.5 && !pointerDownOnScroller && now > userUpIntentUntilRef.current) {
          pinToBottom(scroller, current, true)
        } else {
          recordScrollGeometry(scroller, false)
        }
        return
      }
      const prevHeight = lastScrollHeightRef.current
      const prevTop = lastObservedTopRef.current
      const heightChanged = Math.abs(scroller.scrollHeight - prevHeight) > 0.5
      const movedUp = top < prevTop - 2
      const hasUserUpIntent = pointerDownOnScroller || now <= userUpIntentUntilRef.current

      if (followingBottomRef.current) {
        if (atTail && distToBottom <= BOTTOM_FOLLOW_THRESHOLD && !hasUserUpIntent) {
          recordScrollGeometry(scroller, false)
          reading.save(makeBottomReadingPosition(current, top))
          scheduleFlush()
          return
        }
        // Only treat this scroll as reader leaving the bottom when there is explicit upward intent
        // or the scrollTop dropped while content height stayed unchanged (e.g. scrollbar drag / synthetic scroll).
        if (hasUserUpIntent || (movedUp && !heightChanged)) {
          followingBottomRef.current = false
        } else if (atTail) {
          // Layout growth/shrink or overflow-anchor drift while following bottom: re-pin without writing atBottom=false.
          pinToBottom(scroller, current, true)
          scheduleFlush()
          return
        }
      } else if (atTail && distToBottom <= BOTTOM_FOLLOW_THRESHOLD && !hasUserUpIntent && !movedUp) {
        followingBottomRef.current = true
        recordScrollGeometry(scroller, false)
        reading.save(makeBottomReadingPosition(current, top))
        scheduleFlush()
        return
      }

      recordScrollGeometry(scroller, false)
      const here = position(current)
      if (here) {
        reading.save(here)
        scheduleFlush()
      }
      const page = current.chatWindow
      if (!page || pagingRef.current || !scroller.clientHeight) return
      const margin = chatPagingMargin(scroller)
      const first = current.chain[0]
      const last = current.chain.at(-1)
      const request = !followingBottomRef.current && first && page.start > 0 && top <= margin
        ? { beforePlacementId: first.placementId ?? first.nodeId }
        : last && page.end < page.total && distToBottom <= margin
          ? { afterPlacementId: last.placementId ?? last.nodeId } : null
      if (request) {
        requestPageLoad(current, request, 'user')
      }
    }
    const onResize = () => {
      const current = stateRef.current
      if (!current || current.sessionId !== input.sessionId || pendingScrollRestoreRef.current || settlePositionRef.current || contextState.jumping) return
      if (followingBottomRef.current && isAtTailPage(current) && !pointerDownOnScroller && Date.now() > userUpIntentUntilRef.current) {
        pinToBottom(scroller, current, true)
      } else {
        lastScrollHeightRef.current = scroller.scrollHeight
      }
      maybeAutoFillWindow()
    }
    let resizeObserver: ResizeObserver | null = null
    if (typeof ResizeObserver === 'function') {
      resizeObserver = new ResizeObserver(onResize)
      resizeObserver.observe(scroller)
      if (col) resizeObserver.observe(col)
    }
    // Sync when host re-enables tail following (e.g. user clicked host's return-to-bottom button).
    const hostRoot = scroller.closest<HTMLElement>('[data-chat-following-tail]') ?? scroller.parentElement
    let prevHostFollowing = Boolean(hostRoot?.hasAttribute('data-chat-following-tail'))
    let hostAttrObserver: MutationObserver | null = null
    if (hostRoot && typeof MutationObserver === 'function') {
      hostAttrObserver = new MutationObserver(() => {
        const nextHostFollowing = hostRoot.hasAttribute('data-chat-following-tail')
        const turnedOn = !prevHostFollowing && nextHostFollowing
        prevHostFollowing = nextHostFollowing
        if (!turnedOn) return
        const current = stateRef.current
        if (!current || current.sessionId !== input.sessionId || pendingScrollRestoreRef.current || contextState.jumping) return
        followingBottomRef.current = true
        userUpIntentUntilRef.current = 0
        if (!isAtTailPage(current)) {
          reading.save(makeBottomReadingPosition(current, scroller.scrollTop))
          scheduleFlush()
          void contextState.refresh(true)
        } else {
          pinToBottom(scroller, current, true)
          scheduleFlush()
        }
      })
      hostAttrObserver.observe(hostRoot, { attributes: true, attributeFilter: ['data-chat-following-tail'] })
    }
    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return
      const current = stateRef.current
      if (!current || current.sessionId !== input.sessionId || pendingScrollRestoreRef.current || settlePositionRef.current || contextState.jumping) return
      if (followingBottomRef.current && isAtTailPage(current)) {
        pinToBottom(scroller, current, true)
        if (visibilityRaf !== null) window.cancelAnimationFrame(visibilityRaf)
        visibilityRaf = window.requestAnimationFrame(() => {
          visibilityRaf = null
          const latest = stateRef.current
          if (latest && latest.sessionId === input.sessionId && followingBottomRef.current && isAtTailPage(latest)) {
            pinToBottom(scroller, latest, true)
          }
        })
      }
    }
    scroller.addEventListener('wheel', onWheel, { passive: true })
    scroller.addEventListener('touchstart', onTouchStart, { passive: true })
    scroller.addEventListener('touchmove', onTouchMove, { passive: true })
    scroller.addEventListener('touchend', onTouchEnd, { passive: true })
    scroller.addEventListener('touchcancel', onTouchEnd, { passive: true })
    scroller.addEventListener('pointerdown', onPointerDown, { passive: true })
    window.addEventListener('pointerup', onPointerRelease, { passive: true })
    window.addEventListener('pointercancel', onPointerRelease, { passive: true })
    window.addEventListener('keydown', onKeyDown, { passive: true })
    scroller.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', flush)
    return () => {
      scroller.removeEventListener('wheel', onWheel)
      scroller.removeEventListener('touchstart', onTouchStart)
      scroller.removeEventListener('touchmove', onTouchMove)
      scroller.removeEventListener('touchend', onTouchEnd)
      scroller.removeEventListener('touchcancel', onTouchEnd)
      scroller.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('pointerup', onPointerRelease)
      window.removeEventListener('pointercancel', onPointerRelease)
      window.removeEventListener('keydown', onKeyDown)
      scroller.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      window.removeEventListener('pagehide', flush)
      resizeObserver?.disconnect()
      hostAttrObserver?.disconnect()
      if (visibilityRaf !== null) window.cancelAnimationFrame(visibilityRaf)
      flush()
    }
  }, [contextModeActive, input.sessionId, contextState.jumping, contextState.pendingScrollPlacementId, contextState.refresh,
    position, reading, resolveColumn, resolveScrollContainer, pinToBottom, recordScrollGeometry, requestPageLoad, maybeAutoFillWindow])

  const highlightController = useMemo<ContextHighlightController>(() => ({
    state: highlightState,
    branchSwitch,
    requestBranchSwitch,
    dismissDraftFork,
    registerDraftGuard,
    setDraftOverlay,
    selectFlowRange,
    registerSelectFlowRange,
    setLinkedHover,
    clearLinkedHoverIfSource,
    setViewportRange,
    setSelection,
    setActionPreview,
    setVisibleUser,
    flipRegistry: flipRegistryRef.current,
  }), [
    highlightState,
    branchSwitch,
    requestBranchSwitch,
    dismissDraftFork,
    registerDraftGuard,
    setDraftOverlay,
    selectFlowRange,
    registerSelectFlowRange,
    setLinkedHover,
    clearLinkedHoverIfSource,
    setViewportRange,
    setSelection,
    setActionPreview,
    setVisibleUser,
  ])

  const bootingContextMode =
    state === null
    && contextState.loading
    && contextState.available
    && contextState.preferredMode === 'context'
    && !input.blank
    && !sessionHint.isAcp
    && Boolean(input.sessionId)
  const showContextFloatingBar =
    bootingContextMode
    || (contextState.available && !input.blank && Boolean(state?.exists) && state?.capabilities?.driver !== 'acp')
  useLayoutEffect(() => {
    if (showContextFloatingBar && state?.sessionId === input.sessionId) return meter?.(state)
  }, [meter, showContextFloatingBar, state, input.sessionId])

  // Raw view has no CompactNotice. A command can finish without changing chat.order.
  useEffect(() => {
    if (!meter || contextModeActive || !showContextFloatingBar) return
    const key = input.chatSnapshot.order.at(-1)
    if (!key) return
    const source = input.chatSnapshot.nodes.source(key)
    const readCommand = () => {
      const node = source.getSnapshot() as ChatNode | undefined
      if (node?.kind === 'manual-compaction') return node.data.command
      return node?.kind === 'command' && node.data.name === 'compact' ? node.data : undefined
    }
    const command = readCommand()
    if (!command || command.outcome) return
    return source.subscribe(() => {
      const settled = readCommand()
      if (settled?.commandId === command.commandId && settled.outcome?.kind === 'success') void contextState.refresh(true)
    })
  }, [meter, contextModeActive, showContextFloatingBar, input.chatSnapshot, contextState.refresh])
  const railItems = useMemo(() => contextModeActive && state ? reconcileContextFlowItems({
    chain: navigationChain(state),
    chatSnapshot: input.chatSnapshot,
    running: input.running,
    recentCommits: state?.recentCommits,
    activeRunningTurn: state?.rawProjection?.activeRunningTurn,
    runningState: state?.rawProjection?.runningState,
    settlingTurn: contextState.settlingTurn,
  }, hostKit.utils) : [], [contextModeActive, state, input.chatSnapshot, input.running, contextState.settlingTurn, hostKit.utils])
  const reconciledItems = useMemo(() => visibleItems(railItems, state?.chatWindow), [railItems, state?.chatWindow])
  const contextVisibleScroll = useMemo(() => extractVisibleScrollOrder(reconciledItems), [reconciledItems])
  const navigation = useMemo(() => railItems === reconciledItems ? contextVisibleScroll : extractVisibleScrollOrder(railItems),
    [railItems, reconciledItems, contextVisibleScroll])

  // Keep bottom pinned as live streaming items arrive or when the user sends a new message.
  useLayoutEffect(() => {
    if (!contextModeActive || !state) return
    const scroller = resolveScrollContainer()
    if (!scroller) return
    const branch = branchSignature(state)
    const ownKey = contextVisibleScroll.lastIsUser ? contextVisibleScroll.lastKey : null
    const currentTotal = state.chatWindow?.total ?? state.chain.length
    const isLiveUserTail = reconciledItems.at(-1)?.kind === 'live-native' && contextVisibleScroll.lastIsUser
    const tracker = ownInputTrackerRef.current
    if (!tracker || tracker.sessionId !== input.sessionId || tracker.branch !== branch) {
      if (opened.current === input.sessionId) {
        ownInputTrackerRef.current = { sessionId: input.sessionId, branch, key: ownKey, total: currentTotal }
      }
    } else if (ownKey !== null && ownKey !== tracker.key) {
      const isNewSubmission = isLiveUserTail || (isAtTailPage(state) && currentTotal > tracker.total)
      ownInputTrackerRef.current = { sessionId: input.sessionId, branch, key: ownKey, total: currentTotal }
      if (isNewSubmission && !pendingScrollRestoreRef.current && !contextState.jumping) {
        followingBottomRef.current = true
        userUpIntentUntilRef.current = 0
        if (!isAtTailPage(state)) {
          reading.save(makeBottomReadingPosition(state, scroller.scrollTop))
          void contextState.refresh(true)
          return
        }
        pinToBottom(scroller, state, true)
        return
      }
    } else if (tracker.total !== currentTotal) {
      ownInputTrackerRef.current = { sessionId: input.sessionId, branch, key: ownKey, total: currentTotal }
    }
    if (pendingScrollRestoreRef.current || settlePositionRef.current || contextState.jumping || contextState.pendingScrollPlacementId) return
    if (followingBottomRef.current && isAtTailPage(state) && Date.now() > userUpIntentUntilRef.current) {
      pinToBottom(scroller, state, true)
    }
    maybeAutoFillWindow()
  }, [contextModeActive, state, input.sessionId, reconciledItems, contextVisibleScroll.lastIsUser, contextVisibleScroll.lastKey,
    branchSwitch?.phase, releaseFollowToken, contextState.jumping, contextState.pendingScrollPlacementId, contextState.loading,
    contextState.refresh, reading, resolveScrollContainer, pinToBottom, maybeAutoFillWindow])
  const filteredRawView = useMemo(() => {
    if (!showContextFloatingBar || contextModeActive || !state) return null
    const cursor = state.activeCursor ?? state.graph?.activeCursor
    const cursorId = cursor?.kind === 'placement' ? cursor.placementId : cursor?.kind === 'slice' ? cursor.sliceId : null
    const projection = state.rawProjection ?? deriveFallbackRawProjection(navigationChain(state), input.chatSnapshot, input.running, state.revision, cursorId)
    return filterRawChatView({
      projection,
      entries: input.entries,
      order: input.order,
      chatSnapshot: input.chatSnapshot,
      readGroup: (key) => input.groupedChat?.groupSource(key)?.getSnapshot(),
      turnNavigationItems: input.turnNavigationItems,
    }, hostKit.utils)
  }, [showContextFloatingBar, contextModeActive, state, input, hostKit.utils])

  const handleFallbackSwitchBranch = useCallback((tipPlacementId: string) => {
    requestBranchSwitch({
      source: 'rail',
      forkPlacementId: '',
      fromIndex: -1,
      toIndex: 0,
      tipPlacementId,
    })
  }, [requestBranchSwitch])

  const renderFloatingBar = () => (
    <ContextToolbar active={contextModeActive} setMode={contextState.setPreferredMode}
      runDisabled={floatingBusy || state?.capabilities?.editable === false || input.running}
      run={() => floatingActionsRef.current?.run()} traces={() => floatingActionsRef.current?.openTraces()}
      count={state?.traceCount ?? 0} Settings={Settings} />
  )

  if (!showContextFloatingBar) return children(null)

  let override: ChatViewExtensionOverride
  if (contextModeActive && state) {
    const contextOsProps: ChatFlowContextOsProps = {
      sessionId: input.sessionId,
      state,
      reconciledItems,
      turnByOccurrenceKey: navigation.turnByOccurrenceKey,
      loadDetail: contextState.loadDetail,
      loadAll: contextState.loadAll,
      error: contextState.error,
      loading: contextState.loading,
      setState: contextState.setState,
      refresh: contextState.refresh,
      pendingScrollPlacementId: contextState.pendingScrollPlacementId,
      clearPendingScroll: contextState.clearPendingScroll,
      registerFloatingActions,
      onFloatingBusyChange: setFloatingBusy,
    }
    override = {
      hasFloatingBar: true,
      hideLoadOlder: true,
      renderFloatingBar,
      scrollOverride: {
        order: contextVisibleScroll.order,
        lastKey: contextVisibleScroll.lastKey,
        turns: contextVisibleScroll.turns,
        disableHistoryPaging: true,
        disableDeferCollapse: true,
        firstSeq: null,
        releaseFollowToken,
      },
      renderNavigator: (navProps) => {
        hostListRefObjRef.current = navProps.scrollContainerRef
        hostColumnRefObjRef.current = navProps.flowColumnRef
        return (
          <AccordionBranchRail
            reconciledItems={railItems}
            turnByOccurrenceKey={navigation.turnByOccurrenceKey}
            onNavigatePlacement={contextState.navigate}
            nativeRailItems={navProps.items}
            activeTurn={navProps.activeTurn}
            busyTurn={navProps.busyTurn}
            disabled={floatingBusy || input.running}
            scrollContainerRef={navProps.scrollContainerRef}
            flowColumnRef={navProps.flowColumnRef}
            onNavigateTurn={navProps.onNavigate}
            onSwitchBranch={handleFallbackSwitchBranch}
            onReleaseFollow={releaseFollowForNavigation}
          />
        )
      },
      renderFlow: (flowProps, kit) => (
        <HostKitProvider kit={kit}>
          <ContextFlow {...flowProps} contextOs={contextOsProps}>
            <InjectionNotices state={state} />
            <CompactNotice chat={input.chatSnapshot} state={state} refresh={contextState.refresh} navigate={contextState.navigate} />
          </ContextFlow>
        </HostKitProvider>
      ),
    }
  } else if (bootingContextMode) {
    override = {
      hasFloatingBar: true,
      hideLoadOlder: true,
      renderFloatingBar,
      scrollOverride: {
        order: [],
        lastKey: null,
        turns: [],
        disableHistoryPaging: true,
        disableDeferCollapse: true,
        firstSeq: null,
        releaseFollowToken,
      },
      renderNavigator: () => null,
      renderFlow: () => (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: '40vh',
            color: 'var(--dsw-alias-label-tertiary, #94a3b8)',
            fontSize: '13px',
          }}
          data-context-os-booting="true"
        >
          正在载入活上下文…
        </div>
      ),
    }
  } else {
    override = { hasFloatingBar: true, renderFloatingBar, rawFilter: filteredRawView }
  }

  return (
    <ContextHighlightContext.Provider value={highlightController}>
      {children(override)}
    </ContextHighlightContext.Provider>
  )
}
