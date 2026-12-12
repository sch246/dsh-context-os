/** ContextOS owns its view policy while the host retains native rendering and scrolling. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { AccordionBranchRail } from './AccordionBranchRail.tsx'
import { applyContextOp } from './api.ts'
import { ContextFlow } from './ContextFlow.tsx'
import {
  ContextHighlightContext,
  createForkFlipRegistry,
  EMPTY_HIGHLIGHT_STATE,
  type ActionPreviewHighlight,
  type BranchSwitchRequest,
  type BranchSwitchState,
  type ContextHighlightController,
  type ContextHighlightState,
  type DraftFoldHighlight,
  type FlowRangeSelectTarget,
  type HighlightSource,
  type LinkedHoverTarget,
  type SelectionHighlight,
  type ViewportVisibleRange,
} from './highlight.ts'
import {
  HostKitProvider,
  type ChatFlowContextOsProps,
  type ChatViewExtension,
  type ChatViewExtensionOverride,
  type ChatViewExtensionWrapperProps,
} from './host-kit.tsx'
import { deriveFallbackRawProjection, filterRawChatView } from './raw-projection.ts'
import { extractVisibleScrollOrder, reconcileContextFlowItems } from './reconcile-step.ts'
import { useContextState } from './useContextState.ts'
import type { ChainNodeView, FoldBlockView, SessionCapabilityHint, WorkspaceViewState } from './types.ts'
import css from './ContextOS.module.css'

const CLOSE_LATCH_MS = 75
const ENTER_SETTLE_MS = 195
const FLIP_EDGE_SETTLE_MS = 250

interface BranchScrollMemoryEntry {
  readonly scrollTop: number
  readonly atBottom: boolean
  readonly anchorKey: string | null
  readonly anchorOffset: number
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

function deriveBranchSignatureFromState(state: WorkspaceViewState | null): string {
  if (!state) return ''
  const parts: string[] = []
  const walkFold = (fold: FoldBlockView): void => {
    for (const branch of fold.crossedBranches) {
      if (branch.siblings.length <= 1) continue
      const activeId = branch.activeSiblingId ?? branch.siblings[0]?.id ?? '0'
      parts.push(`${branch.forkPlacementId}:${activeId}`)
    }
    for (const child of fold.pinnedChildren) {
      if (child.fold) walkFold(child.fold)
    }
  }
  for (const node of state.chain) {
    if (node.siblings && node.siblings.total > 1) {
      const fid = node.siblings.parentId ?? '__root__'
      const activeSib = node.siblings.items[node.siblings.activeIndex]
      parts.push(`${fid}:${activeSib?.id ?? node.siblings.activeIndex}`)
    }
    if (node.fold) walkFold(node.fold)
  }
  if (parts.length > 0) return parts.join('|')
  const cursor = state.graph?.activeCursor
  if (cursor?.kind === 'placement') return `cursor:${cursor.placementId}`
  if (cursor?.kind === 'slice') return `slice:${cursor.sliceId}`
  return state.chain.at(-1)?.placementId ?? ''
}

/** Register one stable wrapper in the generic Chat extension roster. */
export function createContextOsChatExtension(): ChatViewExtension {
  return { id: 'dsh-context-os', priority: 10, Wrapper: ContextOsChatExtensionWrapper }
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
  const isAcp = mode === 'external' || Boolean(agentPreset?.toLowerCase().includes('acp'))
  return {
    ...(input.blank ? { blank: true } : {}),
    ...(agentPreset ? { agentPreset } : {}),
    ...(mode ? { mode } : {}),
    ...(isAcp ? { isAcp: true } : {}),
  }
}

/** Adapt one native Chat view through explicitly supplied host capabilities. */
export function ContextOsChatExtensionWrapper({ input, hostKit, children }: ChatViewExtensionWrapperProps) {
  const sessionHint = useMemo(() => sessionCapabilityHint(input), [input.sessionRow, input.agentPreset, input.blank])
  const contextState = useContextState({
    sessionId: input.sessionId,
    running: input.running,
    blank: input.blank,
    sessionHint,
    latestChatOrderLen: input.order.length,
    latestTurn: input.chatSnapshot.timeline.turnOrder.at(-1),
  })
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
  const hostListRefObjRef = useRef<RefObject<HTMLDivElement | null> | null>(null)
  const hostColumnRefObjRef = useRef<RefObject<HTMLDivElement | null> | null>(null)
  const branchScrollMemoryRef = useRef<Map<string, BranchScrollMemoryEntry>>(new Map())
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
  }, [clearSwitchTimers, clearColumnFlip])

  useEffect(() => {
    switchTokenRef.current += 1
    clearSwitchTimers()
    clearColumnFlip()
    pendingScrollRestoreRef.current = null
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

  const captureCurrentBranchScroll = useCallback((sessionId: string, branchSig: string): void => {
    if (!sessionId || !branchSig) return
    const scroller = resolveScrollContainer()
    const col = hostColumnRefObjRef.current?.current ?? null
    if (!scroller) return
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    const atBottom = maxScroll > 0 && (maxScroll - scroller.scrollTop) <= 24
    let anchorKey: string | null = null
    let anchorOffset = 0
    if (col) {
      const scrollerRect = scroller.getBoundingClientRect()
      const blocks = col.querySelectorAll<HTMLElement>('[data-context-block]')
      for (const el of blocks) {
        if (el.parentElement?.closest('[data-context-block]') !== null) continue
        const rect = el.getBoundingClientRect()
        if (rect.height <= 0) continue
        if (rect.bottom > scrollerRect.top + 8) {
          anchorKey = el.dataset.contextBlock ?? null
          anchorOffset = rect.top - scrollerRect.top
          break
        }
      }
    }
    branchScrollMemoryRef.current.set(`${sessionId}::${branchSig}`, {
      scrollTop: scroller.scrollTop,
      atBottom,
      anchorKey,
      anchorOffset,
    })
  }, [resolveScrollContainer])

  const registerSelectFlowRange = useCallback((handler: ((target: FlowRangeSelectTarget) => void) | null) => {
    selectFlowRangeHandlerRef.current = handler
  }, [])

  const selectFlowRange = useCallback((target: FlowRangeSelectTarget) => {
    selectFlowRangeHandlerRef.current?.(target)
  }, [])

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
  const setDraftFold = useCallback((next: DraftFoldHighlight | null) => {
    setHighlightState((prev) => (prev.draftFold === next ? prev : { ...prev, draftFold: next }))
  }, [])
  const setActionPreview = useCallback((next: ActionPreviewHighlight | null) => {
    setHighlightState((prev) => (prev.actionPreview === next ? prev : { ...prev, actionPreview: next }))
  }, [])
  const setFoldExpanded = useCallback((foldId: string, expanded: boolean) => {
    setHighlightState((prev) => {
      const has = prev.expandedFoldIds.has(foldId)
      if (has === expanded) return prev
      const next = new Set(prev.expandedFoldIds)
      if (expanded) next.add(foldId)
      else next.delete(foldId)
      return { ...prev, expandedFoldIds: next }
    })
  }, [])
  const setPinnedItemExpanded = useCallback((placementId: string, expanded: boolean) => {
    setHighlightState((prev) => {
      const has = prev.expandedPinnedPlacementIds.has(placementId)
      if (has === expanded) return prev
      const next = new Set(prev.expandedPinnedPlacementIds)
      if (expanded) next.add(placementId)
      else next.delete(placementId)
      return { ...prev, expandedPinnedPlacementIds: next }
    })
  }, [])
  const setFoldPinnedGroupExpanded = useCallback((foldId: string, expanded: boolean) => {
    setHighlightState((prev) => {
      const has = prev.expandedPinnedGroupFoldIds.has(foldId)
      if (has === expanded) return prev
      const next = new Set(prev.expandedPinnedGroupFoldIds)
      if (expanded) next.add(foldId)
      else next.delete(foldId)
      return { ...prev, expandedPinnedGroupFoldIds: next }
    })
  }, [])

  const state = contextState.state?.sessionId === input.sessionId ? contextState.state : null
  const stateRef = useRef<WorkspaceViewState | null>(state)
  stateRef.current = state

  // Unified zero-flash monotonic branch switch coordinator:
  // 1. Dispatches cursor.set at 0ms (zero artificial delay, zero full-flow busy re-render).
  // 2. Buffers incoming response until the short closing beat finishes (if fast), or stays cleanly
  //    in closing/waiting state until response arrives (if slow) — never reverts to old state.
  // 3. Commits new state + releaseFollowToken + entering phase in a single batched React render.
  const requestBranchSwitch = useCallback((req: BranchSwitchRequest) => {
    const currentState = stateRef.current
    if (!currentState || input.running) return
    if (req.fromIndex === req.toIndex) return

    clearSwitchTimers()
    clearColumnFlip()

    const prevSig = deriveBranchSignatureFromState(currentState)
    captureCurrentBranchScroll(input.sessionId, prevSig)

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
      const targetBranchSig = deriveBranchSignatureFromState(nextState)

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

    void applyContextOp(
      input.sessionId,
      { type: 'cursor.set', cursor: { kind: 'placement', placementId: req.tipPlacementId } },
      { expectedRevision: currentState.revision },
    ).then((res) => {
      if (token !== switchTokenRef.current) return
      arrivedState = res.state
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
    captureCurrentBranchScroll,
    contextState.setState,
    contextState.refresh,
  ])

  // Post-commit scroll authority: runs in parent `useLayoutEffect` strictly AFTER `ChatView`/`useChatScroll`
  // and strictly BEFORE first paint, guaranteeing exact middle pinning (+ smooth edge FLIP) or rail scroll memory.
  useLayoutEffect(() => {
    const pending = pendingScrollRestoreRef.current
    if (!pending || !state) return
    if (state.revision < pending.expectedRevision) return
    pendingScrollRestoreRef.current = null

    const scroller = resolveScrollContainer()
    const col = hostColumnRefObjRef.current?.current ?? null
    if (!scroller || !col) return

    clearColumnFlip()

    if (pending.source === 'flow') {
      const forkEl = col.querySelector<HTMLElement>(
        `[data-fork-placement-id="${escapeAttrValue(pending.forkPlacementId)}"]`,
      )
      if (forkEl && pending.anchorTop !== null) {
        const nextRect = forkEl.getBoundingClientRect()
        const deltaY = nextRect.top - pending.anchorTop
        if (Math.abs(deltaY) >= 0.5) {
          scroller.scrollTop += deltaY
        }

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
            }
          })
        }
      }
      return
    }

    // source === 'rail': restore remembered scroll position for the target branch
    const mem = branchScrollMemoryRef.current.get(`${input.sessionId}::${pending.targetBranchSig}`)
    const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight)
    if (mem) {
      if (mem.atBottom) {
        scroller.scrollTop = maxScroll
      } else if (mem.anchorKey) {
        const anchorEl = col.querySelector<HTMLElement>(
          `[data-context-block="${escapeAttrValue(mem.anchorKey)}"]`,
        )
        if (anchorEl) {
          const curOffset = anchorEl.getBoundingClientRect().top - scroller.getBoundingClientRect().top
          scroller.scrollTop = Math.max(0, Math.min(maxScroll, scroller.scrollTop + curOffset - mem.anchorOffset))
        } else {
          scroller.scrollTop = Math.max(0, Math.min(maxScroll, mem.scrollTop))
        }
      } else {
        scroller.scrollTop = Math.max(0, Math.min(maxScroll, mem.scrollTop))
      }
      return
    }

    // First visit to this branch from right rail: softly place the switched fork in upper-middle view
    const forkEl = col.querySelector<HTMLElement>(
      `[data-fork-placement-id="${escapeAttrValue(pending.forkPlacementId)}"]`,
    )
    if (forkEl) {
      const scrollerRect = scroller.getBoundingClientRect()
      const curOffset = forkEl.getBoundingClientRect().top - scrollerRect.top
      const desiredOffset = Math.min(220, scrollerRect.height * 0.34)
      scroller.scrollTop = Math.max(0, Math.min(maxScroll, scroller.scrollTop + curOffset - desiredOffset))
    }
  }, [state, branchSwitch?.token, input.sessionId, resolveScrollContainer, clearColumnFlip])

  const highlightController = useMemo<ContextHighlightController>(() => ({
    state: highlightState,
    branchSwitch,
    requestBranchSwitch,
    selectFlowRange,
    registerSelectFlowRange,
    setLinkedHover,
    clearLinkedHoverIfSource,
    setViewportRange,
    setSelection,
    setDraftFold,
    setActionPreview,
    setFoldExpanded,
    setPinnedItemExpanded,
    setFoldPinnedGroupExpanded,
    flipRegistry: flipRegistryRef.current,
  }), [
    highlightState,
    branchSwitch,
    requestBranchSwitch,
    selectFlowRange,
    registerSelectFlowRange,
    setLinkedHover,
    clearLinkedHoverIfSource,
    setViewportRange,
    setSelection,
    setDraftFold,
    setActionPreview,
    setFoldExpanded,
    setPinnedItemExpanded,
    setFoldPinnedGroupExpanded,
  ])

  const bootingContextMode =
    state === null
    && contextState.loading
    && contextState.available
    && contextState.preferredMode === 'context'
    && !input.blank
    && !sessionHint.isAcp
    && Boolean(input.sessionId)
  const contextModeActive = contextState.available && contextState.effectiveMode === 'context' && state !== null
  const showContextFloatingBar =
    bootingContextMode
    || (contextState.available && !input.blank && Boolean(state?.exists) && state?.capabilities?.driver !== 'acp')
  const reconciledItems = useMemo(() => contextModeActive && state ? reconcileContextFlowItems({
    chain: state?.chain ?? [],
    chatSnapshot: input.chatSnapshot,
    running: input.running,
    recentCommits: state?.recentCommits,
    activeRunningTurn: state?.rawProjection?.activeRunningTurn,
    runningState: state?.rawProjection?.runningState,
    settlingTurn: contextState.settlingTurn,
  }, hostKit.utils) : [], [contextModeActive, state, input.chatSnapshot, input.running, contextState.settlingTurn, hostKit.utils])
  const contextVisibleScroll = useMemo(() => extractVisibleScrollOrder(reconciledItems), [reconciledItems])
  const filteredRawView = useMemo(() => {
    if (!showContextFloatingBar || contextModeActive || !state) return null
    const cursor = state.graph?.activeCursor
    const cursorId = cursor?.kind === 'placement' ? cursor.placementId : cursor?.kind === 'slice' ? cursor.sliceId : null
    const projection = state.rawProjection ?? deriveFallbackRawProjection(state.chain, input.chatSnapshot, input.running, state.revision, cursorId)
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

  const floatingEditable = state?.capabilities?.editable !== false && !input.running
  const floatingTraceCount = state?.traceCount ?? 0
  const renderFloatingBar = () => (
    <div className={css.floatingBarSlot} data-chat-floating-bar="" data-text-interaction-exclude="">
      <div className={css.floatingBar} role="toolbar" aria-label="上下文视图控制">
        <div className={css.modeToggle} role="tablist" aria-label="视图模式">
          <button
            type="button"
            role="tab"
            aria-selected={contextModeActive}
            className={contextModeActive ? `${css.modeBtn} ${css.modeBtnActive}` : css.modeBtn}
            onClick={() => contextState.setPreferredMode('context')}
          >
            活上下文
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={!contextModeActive}
            className={!contextModeActive ? `${css.modeBtn} ${css.modeBtnActive}` : css.modeBtn}
            onClick={() => contextState.setPreferredMode('raw')}
          >
            原始记录
          </button>
        </div>
        {contextModeActive && <>
          <span className={css.toolSep} aria-hidden="true" />
          <button
            type="button"
            className={`${css.toolBtn} ${css.toolBtnPrimary}`}
            disabled={floatingBusy || !floatingEditable}
            title="从当前游标继续生成"
            onClick={() => floatingActionsRef.current?.run()}
          >
            <IconPlayOutlineRegular size={12} />
            <span>运行</span>
          </button>
          <button
            type="button"
            className={css.toolBtn}
            title="查看运行轨迹"
            onClick={() => floatingActionsRef.current?.openTraces()}
          >
            <span>轨迹</span>
            {floatingTraceCount > 0 && <span className={css.floatingCount}>{floatingTraceCount}</span>}
          </button>
        </>}
      </div>
    </div>
  )

  if (!showContextFloatingBar) return children(null)

  let override: ChatViewExtensionOverride
  if (contextModeActive && state) {
    const contextOsProps: ChatFlowContextOsProps = {
      sessionId: input.sessionId,
      state,
      reconciledItems,
      turnByOccurrenceKey: contextVisibleScroll.turnByOccurrenceKey,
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
            reconciledItems={reconciledItems}
            turnByOccurrenceKey={contextVisibleScroll.turnByOccurrenceKey}
            nativeRailItems={navProps.items}
            activeTurn={navProps.activeTurn}
            busyTurn={navProps.busyTurn}
            disabled={floatingBusy || input.running}
            scrollContainerRef={navProps.scrollContainerRef}
            flowColumnRef={navProps.flowColumnRef}
            onNavigateTurn={navProps.onNavigate}
            onSwitchBranch={handleFallbackSwitchBranch}
          />
        )
      },
      renderFlow: (flowProps, kit) => (
        <HostKitProvider kit={kit}>
          <ContextFlow {...flowProps} contextOs={contextOsProps} />
        </HostKitProvider>
      ),
    }
  } else if (bootingContextMode) {
    override = {
      hasFloatingBar: true,
      hideLoadOlder: true,
      renderFloatingBar,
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
