/** React hook managing ContextOS workspace state, display mode, live sync, and global-tree jumps. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ContextOsUnavailableError,
  clearPendingContextJump,
  fetchWorkspaceState,
  fetchPlacementDetail,
  type ChatPage,
  readPendingContextJump,
  readSessionDisplayMode,
  writeSessionDisplayMode,
} from './api.ts'
import { containsPlacement, mergePage } from './chat-window.ts'
import { branchSignature, type ReadingMemory } from './reading-position.ts'
import type {
  ChainNodeView,
  ChatDisplayMode,
  PendingContextJump,
  SessionCapabilityHint,
  WorkspaceViewState,
} from './types.ts'

export interface UseContextStateOptions {
  readonly reading?: ReadingMemory
  readonly beforePageCommit?: (current: WorkspaceViewState, incoming: WorkspaceViewState) => void
  readonly isFollowingBottom?: () => boolean
  readonly sessionId: string
  readonly running: boolean
  readonly blank?: boolean | undefined
  readonly selectedProvider?: string | undefined
  readonly sessionHint?: SessionCapabilityHint | undefined
  readonly latestTurn?: number | undefined
  readonly latestChatOrderLen?: number | undefined
}

export interface UseContextStateResult {
  readonly loadAll: () => Promise<WorkspaceViewState>
  readonly loadDetail: (placementId: string) => Promise<ChainNodeView>
  readonly loadPage: (page: ChatPage) => Promise<WorkspaceViewState | null>
  readonly navigate: (placementId: string) => void
  readonly jumping: boolean
  readonly available: boolean
  readonly loading: boolean
  readonly error: string | null
  readonly settlingTurn: number | null
  readonly state: WorkspaceViewState | null
  readonly setState: (
    next: WorkspaceViewState | null | ((prev: WorkspaceViewState | null) => WorkspaceViewState | null),
  ) => void
  readonly effectiveMode: ChatDisplayMode
  readonly preferredMode: ChatDisplayMode
  readonly setPreferredMode: (mode: ChatDisplayMode) => void
  readonly refresh: (force?: boolean) => Promise<WorkspaceViewState | null>
  readonly pendingScrollPlacementId: string | null
  readonly clearPendingScroll: () => void
}

const STREAM_REFRESH_DEBOUNCE_MS = 180
const RUNNING_SAFETY_POLL_MS = 1800
const SETTLING_TIMEOUT_MS = 2500
const JUMP_RETRY_INTERVAL_MS = 450
const JUMP_MAX_RETRIES = 8
const JUMP_TIMEOUT_MS = 6000
const MAX_CACHED_SESSIONS = 32
// Keep rendered windows in memory. Never stringify hydrated tools or whole conversations on the UI thread.
const sessionStateCache = new Map<string, WorkspaceViewState>()

function readCachedSessionState(sessionId: string): WorkspaceViewState | null {
  if (!sessionId) return null
  const hit = sessionStateCache.get(sessionId)
  if (hit) {
    // Refresh LRU recency
    sessionStateCache.delete(sessionId)
    sessionStateCache.set(sessionId, hit)
    return hit
  }
  return null
}

function writeCachedSessionState(state: WorkspaceViewState): void {
  if (!state.sessionId) return
  sessionStateCache.delete(state.sessionId)
  sessionStateCache.set(state.sessionId, state)
  while (sessionStateCache.size > MAX_CACHED_SESSIONS) {
    const oldestKey = sessionStateCache.keys().next().value
    if (oldestKey === undefined) break
    sessionStateCache.delete(oldestKey)
  }
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message
  return String(error)
}

/**
 * Resolve a requested jump placementId to the actual rendered top-level DOM anchor placementId:
 * - Direct top-level placement -> itself
 * - Folded placement inside a summary -> the hosting summary placementId
 * - Nested child -> the hosting top-level placementId
 */
function resolveScrollTargetPlacementId(
  chain: readonly ChainNodeView[],
  targetPlacementId: string,
  hostingPlacementId?: string,
): string | null {
  for (const node of chain) {
    const currentHost = node.placementId ?? hostingPlacementId
    if (node.placementId === targetPlacementId) return node.placementId
    if (node.children !== undefined && node.children.length > 0) {
      const nested = resolveScrollTargetPlacementId(node.children, targetPlacementId, currentHost)
      if (nested !== null) return nested
    }
  }
  return null
}

function readPendingJumpFromEvent(event: Event): PendingContextJump | null {
  if (event instanceof CustomEvent && typeof event.detail === 'object' && event.detail !== null) {
    const detail = event.detail as Partial<PendingContextJump>
    if (typeof detail.sessionId === 'string' && typeof detail.placementId === 'string') {
      return {
        sessionId: detail.sessionId,
        placementId: detail.placementId,
        ...(typeof detail.targetRevision === 'number' ? { targetRevision: detail.targetRevision } : {}),
        ts: typeof detail.ts === 'number' ? detail.ts : Date.now(),
      }
    }
  }
  return readPendingContextJump()
}

export function useContextState({
  reading,
  beforePageCommit,
  isFollowingBottom,
  sessionId,
  running,
  blank,
  sessionHint,
  selectedProvider,
  latestChatOrderLen,
  latestTurn,
}: UseContextStateOptions): UseContextStateResult {
  const [settling, setSettling] = useState<{
    turn: number; sessionId: string; cursorId: string | null; revision: number
  } | null>(null)
  const initialCached = useMemo(() => readCachedSessionState(sessionId), [sessionId])
  const [available, setAvailable] = useState(true)
  const [loading, setLoading] = useState(() => sessionId.length > 0 && initialCached === null)
  const [error, setError] = useState<string | null>(null)
  const [state, setStateRaw] = useState<WorkspaceViewState | null>(() => initialCached)
  const [preferredMode, setPreferredModeRaw] = useState<ChatDisplayMode>(
    () => (sessionId ? readSessionDisplayMode(sessionId) ?? 'context' : 'context'),
  )
  const [pendingJump, setPendingJump] = useState<PendingContextJump | null>(() => {
    const existing = readPendingContextJump()
    return existing !== null && existing.sessionId === sessionId ? existing : null
  })
  const [pendingScrollPlacementId, setPendingScrollPlacementId] = useState<string | null>(null)

  const sessionIdRef = useRef(sessionId)
  const sessionGenRef = useRef(0)
  const availableRef = useRef(true)
  const stateRef = useRef<WorkspaceViewState | null>(initialCached)
  const requestGenRef = useRef(0)
  const appliedGenRef = useRef(0)
  const inFlightControllerRef = useRef<AbortController | null>(null)
  const refreshQueuedRef = useRef(false)
  const jumpRef = useRef(pendingJump)
  jumpRef.current = pendingJump
  const pageGeneration = useRef(0)
  const details = useRef(new Map<string, Promise<ChainNodeView>>())
  const jumpRetryCountRef = useRef(0)
  const lastJumpKeyRef = useRef<string | null>(null)

  const knownAcpByHint = Boolean(sessionHint?.isAcp || sessionHint?.mode === 'external')

  const hintKey = `${selectedProvider ?? ''}|${sessionHint?.agentPreset ?? ''}|${sessionHint?.mode ?? ''}|${sessionHint?.isAcp ? '1' : '0'}|${blank ?? sessionHint?.blank ? '1' : '0'}`
  const effectiveHint = useMemo<SessionCapabilityHint | undefined>(() => {
    const resolvedBlank = blank ?? sessionHint?.blank
    if (
      sessionHint?.agentPreset === undefined
      && sessionHint?.mode === undefined
      && sessionHint?.isAcp === undefined
      && resolvedBlank === undefined
    ) {
      return undefined
    }
    return {
      ...(sessionHint?.agentPreset !== undefined ? { agentPreset: sessionHint.agentPreset } : {}),
      ...(sessionHint?.mode !== undefined ? { mode: sessionHint.mode } : {}),
      ...(sessionHint?.isAcp !== undefined ? { isAcp: sessionHint.isAcp } : {}),
      ...(resolvedBlank !== undefined ? { blank: resolvedBlank } : {}),
    }
  }, [sessionHint?.agentPreset, sessionHint?.mode, sessionHint?.isAcp, sessionHint?.blank, blank])

  const effectiveHintRef = useRef<SessionCapabilityHint | undefined>(effectiveHint)
  effectiveHintRef.current = effectiveHint

  /** Single revision & session-generation guarded commit point for both GET and write responses. */
  const commitState = useCallback(
    (
      expectedSessionId: string,
      expectedSessionGen: number,
      incoming: WorkspaceViewState,
      reqGen?: number,
    ): WorkspaceViewState | null => {
      if (expectedSessionGen !== sessionGenRef.current) return null
      if (expectedSessionId !== sessionIdRef.current || incoming.sessionId !== sessionIdRef.current) return null
      if (reqGen !== undefined && reqGen < appliedGenRef.current) return stateRef.current

      const current = stateRef.current
      if (
        current !== null
        && current.sessionId === expectedSessionId
        && incoming.revision < current.revision
      ) {
        // Reject stale downgrade responses (whether from out-of-order GET, force GET, or slow write responses)
        return current
      }

      if (current && (current.chatWindow || incoming.chatWindow)
        && current.chain[0]?.placementId !== incoming.chain[0]?.placementId) beforePageCommit?.(current, incoming)
      appliedGenRef.current = reqGen !== undefined ? Math.max(appliedGenRef.current, reqGen) : ++requestGenRef.current
      stateRef.current = incoming
      writeCachedSessionState(incoming)
      setStateRaw(incoming)
      setError(null)
      setLoading(false)
      return incoming
    },
    [beforePageCommit],
  )

  const setState = useCallback<UseContextStateResult['setState']>((next) => {
    const currentSessionId = sessionIdRef.current
    const currentSessionGen = sessionGenRef.current
    const prev = stateRef.current
    const resolved = typeof next === 'function' ? next(prev) : next
    if (resolved === null) {
      if (currentSessionGen === sessionGenRef.current && currentSessionId === sessionIdRef.current) {
        stateRef.current = null
        setStateRaw(null)
      }
      return
    }
    commitState(currentSessionId, currentSessionGen, resolved)
  }, [commitState])

  // Explicit whole-side actions need the entire physical range. Do not infer it from a page boundary.
  const loadAll = useCallback(async () => {
    const snapshot = stateRef.current
    const gen = sessionGenRef.current
    if (!snapshot) throw new Error('会话已切换')
    if (!snapshot.chatWindow) return snapshot
    const full = await fetchWorkspaceState(snapshot.sessionId, effectiveHintRef.current, undefined, null)
    if (full.chatWindow || gen !== sessionGenRef.current || full.sessionId !== snapshot.sessionId
      || full.revision !== snapshot.revision || stateRef.current?.revision !== snapshot.revision) {
      throw new Error('上下文已变化，请重新选择')
    }
    commitState(snapshot.sessionId, gen, full)
    return full
  }, [commitState])

  const loadDetail = useCallback((placementId: string): Promise<ChainNodeView> => {
    const snapshot = stateRef.current
    if (!snapshot) return Promise.reject(new Error('会话已切换'))
    const { sessionId: id, revision } = snapshot
    const generation = sessionGenRef.current
    const key = JSON.stringify([generation, revision, placementId])
    const existing = details.current.get(key)
    if (existing) return existing
    const request = fetchPlacementDetail(id, placementId, revision).then(result => {
      const current = stateRef.current
      if (sessionGenRef.current !== generation || current?.sessionId !== id || current.revision !== revision
        || result.sessionId !== id || result.revision !== revision || result.node.placementId !== placementId
        || !containsPlacement(current, placementId)) throw new Error('上下文已变化，请重试')
      const chain = current.chain.map(node => node.placementId === placementId ? result.node : node)
      const next = { ...current, chain }
      stateRef.current = next
      setStateRaw(next)
      return result.node
    }).finally(() => { details.current.delete(key) })
    details.current.set(key, request)
    return request
  }, [])

  const loadPage = useCallback(async (page: ChatPage): Promise<WorkspaceViewState | null> => {
    const snapshot = stateRef.current
    if (!snapshot?.chatWindow) return null
    const gen = sessionGenRef.current
    const token = ++pageGeneration.current
    try {
      const next = await fetchWorkspaceState(snapshot.sessionId, effectiveHintRef.current, undefined, page)
      const current = stateRef.current
      if (gen !== sessionGenRef.current || token !== pageGeneration.current || !current
        || next.sessionId !== current.sessionId || current.revision !== snapshot.revision || next.revision !== current.revision) return null
      const merged = mergePage(current, next)
      if (!page.anchorPlacementId) {
        // A vanished boundary must never silently replace the viewport with the tail.
        if (merged === next) return null
      }
      return commitState(current.sessionId, gen, merged)
    } catch (err) {
      if (gen === sessionGenRef.current && token === pageGeneration.current) setError(errorMessage(err))
      return null
    }
  }, [commitState])

  const navigate = useCallback((placementId: string) => {
    setPendingJump({ sessionId: sessionIdRef.current, placementId, ts: Date.now() })
  }, [])

  const setPreferredMode = useCallback((mode: ChatDisplayMode) => {
    setPreferredModeRaw(mode)
    if (sessionIdRef.current) {
      writeSessionDisplayMode(sessionIdRef.current, mode)
    }
  }, [])

  const clearPendingScroll = useCallback(() => {
    setPendingScrollPlacementId(null)
  }, [])

  const refresh = useCallback(async (force = false): Promise<WorkspaceViewState | null> => {
    const reqSessionId = sessionIdRef.current
    const reqSessionGen = sessionGenRef.current
    if (!reqSessionId) return null
    if (!availableRef.current && !force) return null

    if (force && !availableRef.current) {
      availableRef.current = true
      setAvailable(true)
    }

    // Stream notifications must not repeatedly cancel a slow initial history request.
    if (!force && inFlightControllerRef.current) {
      refreshQueuedRef.current = true
      return stateRef.current
    }
    refreshQueuedRef.current = false
    inFlightControllerRef.current?.abort()
    const controller = new AbortController()
    inFlightControllerRef.current = controller
    const reqGen = ++requestGenRef.current

    const hasLiveState = stateRef.current !== null && stateRef.current.sessionId === reqSessionId
    if (!hasLiveState) {
      setLoading(true)
    }

    try {
      const jump = jumpRef.current?.sessionId === reqSessionId ? jumpRef.current : readPendingContextJump()
      const target = jump?.sessionId === reqSessionId ? jump.placementId : undefined
      const followingBottom = hasLiveState && Boolean(isFollowingBottom?.())
      const memory = followingBottom ? undefined : reading?.read(reqSessionId, hasLiveState ? branchSignature(stateRef.current!) : undefined)
      const hint = target ?? (followingBottom || memory?.atBottom ? undefined : memory?.anchorPlacementId ?? undefined)
      const fetchPage = (anchorPlacementId?: string) => fetchWorkspaceState(reqSessionId, effectiveHintRef.current, controller.signal, { anchorPlacementId })
      let next = await fetchPage(hint)
      if (controller.signal.aborted) return null
      if (!target && next.chatWindow && !hasLiveState) {
        // Another tab or agent can change the branch while this session is closed.
        const active = reading?.read(reqSessionId, branchSignature(next))
        const anchor = active?.atBottom ? undefined : active?.anchorPlacementId ?? undefined
        if (anchor ? !containsPlacement(next, anchor) && anchor !== hint : next.chatWindow.end < next.chatWindow.total) {
          next = await fetchPage(anchor)
          if (controller.signal.aborted) return null
        }
      }
      return commitState(reqSessionId, reqSessionGen, mergePage(stateRef.current, next), reqGen)
    } catch (err: unknown) {
      if (controller.signal.aborted || isAbortError(err)) return null
      if (reqSessionGen !== sessionGenRef.current || reqSessionId !== sessionIdRef.current) return null

      if (err instanceof ContextOsUnavailableError) {
        availableRef.current = false
        setAvailable(false)
        setError(null)
        setLoading(false)
        return null
      }

      // Preserve any already-rendered live context state on transient failure.
      setError(errorMessage(err))
      setLoading(false)
      return stateRef.current?.sessionId === reqSessionId ? stateRef.current : null
    } finally {
      if (inFlightControllerRef.current === controller) {
        inFlightControllerRef.current = null
        if (refreshQueuedRef.current) void refresh(false)
      }
    }
  }, [commitState, reading, isFollowingBottom])

  // Reset per-session state and perform initial fetch on session switch.
  useEffect(() => {
    sessionIdRef.current = sessionId
    sessionGenRef.current += 1
    refreshQueuedRef.current = false
    inFlightControllerRef.current?.abort()
    inFlightControllerRef.current = null
    requestGenRef.current += 1
    appliedGenRef.current = requestGenRef.current
    jumpRetryCountRef.current = 0
    lastJumpKeyRef.current = null

    // Re-enable availability probing on session switch (supports hot-loaded plugin or switching sessions)
    availableRef.current = true
    setAvailable(true)

    // Immediately hydrate from in-memory cache if available so switching sessions never flashes native Raw -> ContextOS.
    const cached = readCachedSessionState(sessionId)
    stateRef.current = cached
    setStateRaw(cached)
    setError(null)
    setPendingScrollPlacementId(null)
    const initialMode = sessionId ? readSessionDisplayMode(sessionId) ?? 'context' : 'context'
    setPreferredModeRaw(initialMode)

    const existingJump = readPendingContextJump()
    const hasJump = existingJump !== null && existingJump.sessionId === sessionId
    setPendingJump(hasJump ? existingJump : null)

    // Skip eager network fetch for known ACP sessions or blank sessions without a jump
    if (!sessionId || (knownAcpByHint && !hasJump)) {
      setLoading(false)
      return
    }
    setLoading(cached === null)
    void refresh(false)

    return () => {
      inFlightControllerRef.current?.abort()
      inFlightControllerRef.current = null
    }
  }, [sessionId, knownAcpByHint, refresh])

  const liveSyncActive =
    available
    && !knownAcpByHint
    && state?.capabilities?.driver !== 'acp'
    && (preferredMode === 'context' || pendingJump !== null || state?.exists === true)

  // Re-fetch when session capability hints or blank status meaningfully change.
  const prevHintKeyRef = useRef(hintKey)
  useEffect(() => {
    if (prevHintKeyRef.current === hintKey) return
    prevHintKeyRef.current = hintKey
    if (!sessionId || knownAcpByHint) return
    void refresh(true)
  }, [hintKey, sessionId, knownAcpByHint, refresh])

  // Re-fetch when user switches from raw back to context mode without fresh state.
  const prevPreferredModeRef = useRef(preferredMode)
  useEffect(() => {
    const prevMode = prevPreferredModeRef.current
    prevPreferredModeRef.current = preferredMode
    if (prevMode === 'raw' && preferredMode === 'context' && sessionId && !knownAcpByHint) {
      void refresh(true)
    }
  }, [preferredMode, sessionId, knownAcpByHint, refresh])

  // Listen for external ContextOS mutations targeting this session.
  useEffect(() => {
    if (typeof window === 'undefined' || !sessionId || !liveSyncActive) return
    const onChanged = (event: Event): void => {
      const detail = event instanceof CustomEvent ? (event.detail as { sessionId?: unknown; coordinatedSwitch?: boolean } | null) : null
      if (detail?.coordinatedSwitch) return
      if (detail?.sessionId !== undefined && detail.sessionId !== sessionId) return
      void refresh(true)
    }
    window.addEventListener('dsh-context-os:changed', onChanged)
    return () => { window.removeEventListener('dsh-context-os:changed', onChanged) }
  }, [sessionId, liveSyncActive, refresh])

  // Sync on running transitions (immediate force refresh on true -> false) and periodic safety poll while running.
  const prevRunningRef = useRef(running)
  const previousScopeRef = useRef({ sessionId, cursorId: state?.rawProjection?.cursorId ?? null })
  const lastRunningTurnRef = useRef<number | null>(null)
  const cursorId = state?.rawProjection?.cursorId ?? null
  const sameScope = previousScopeRef.current.sessionId === sessionId && previousScopeRef.current.cursorId === cursorId
  const foreignBranch = state?.rawProjection?.runningState === 'foreign'
    || (state?.rawProjection?.runningState === undefined && state?.rawProjection?.activeRunningTurn === null)
  const finishingTurn = sameScope && prevRunningRef.current && !running && !foreignBranch
    ? state?.rawProjection?.activeRunningTurn ?? lastRunningTurnRef.current ?? latestTurn ?? null
    : null
  // Derive the first stopped render synchronously; the effect retains it until the committed revision arrives.
  const settlingTurn = !running && !foreignBranch && (finishingTurn !== null
    ? true
    : settling !== null && settling.sessionId === sessionId && settling.cursorId === cursorId && settling.revision === state?.revision)
    ? finishingTurn ?? settling?.turn ?? null
    : null
  useEffect(() => {
    if (running) lastRunningTurnRef.current = state?.rawProjection?.activeRunningTurn ?? latestTurn ?? null
  }, [running, state, latestTurn])
  useEffect(() => {
    if (settling === null) return
    if (running || foreignBranch || settling.sessionId !== sessionId || settling.cursorId !== cursorId || settling.revision !== state?.revision) {
      setSettling(null)
      return
    }
    const timer = window.setTimeout(() => { setSettling(null) }, SETTLING_TIMEOUT_MS)
    return () => { window.clearTimeout(timer) }
  }, [settling, running, foreignBranch, sessionId, cursorId, state?.revision])
  useEffect(() => {
    const wasRunning = prevRunningRef.current
    prevRunningRef.current = running
    previousScopeRef.current = { sessionId, cursorId }
    if (running || !sameScope || foreignBranch) {
      setSettling(null)
      if (!sameScope) lastRunningTurnRef.current = null
    }
    if (finishingTurn !== null && stateRef.current !== null) {
      setSettling({ turn: finishingTurn, sessionId, cursorId, revision: stateRef.current.revision })
    }
    if (!sessionId || !liveSyncActive) return

    if (wasRunning && !running) {
      void refresh(true)
      return
    }
    if (!running) return
    if (!wasRunning) void refresh(false)

    const timer = window.setInterval(() => {
      if (!availableRef.current || inFlightControllerRef.current !== null) return
      void refresh(false)
    }, RUNNING_SAFETY_POLL_MS)
    return () => { window.clearInterval(timer) }
  }, [running, sessionId, liveSyncActive, refresh, cursorId])

  // Debounced refresh when chat order grows (new step/message landed or running stream progressed).
  const prevOrderLenRef = useRef<number | undefined>(latestChatOrderLen)
  const prevOrderSessionRef = useRef(sessionId)
  useEffect(() => {
    if (prevOrderSessionRef.current !== sessionId) {
      prevOrderSessionRef.current = sessionId
      prevOrderLenRef.current = latestChatOrderLen
      return
    }
    const prevLen = prevOrderLenRef.current
    prevOrderLenRef.current = latestChatOrderLen
    if (!sessionId || !liveSyncActive) return
    if (latestChatOrderLen === undefined || prevLen === undefined || latestChatOrderLen <= prevLen) return

    const timer = window.setTimeout(() => {
      void refresh(false)
    }, STREAM_REFRESH_DEBOUNCE_MS)
    return () => { window.clearTimeout(timer) }
  }, [latestChatOrderLen, sessionId, liveSyncActive, refresh])

  // Listen for global-tree jump requests targeting this session.
  useEffect(() => {
    if (typeof window === 'undefined' || !sessionId) return
    const onJump = (event: Event): void => {
      const jump = readPendingJumpFromEvent(event)
      if (jump !== null && jump.sessionId === sessionId) {
        jumpRetryCountRef.current = 0
        lastJumpKeyRef.current = null
        setPendingJump(jump)
      }
    }
    window.addEventListener('dsh-context-os:jump', onJump)
    return () => { window.removeEventListener('dsh-context-os:jump', onJump) }
  }, [sessionId])

  // Consume pending jump: switch back to context mode, wait/retry until targetRevision arrives,
  // resolve folded placements to their hosting summary DOM anchor, and clear on completion or timeout.
  useEffect(() => {
    if (pendingJump === null || pendingJump.sessionId !== sessionId) return
    if (!available) {
      setPendingJump(null)
      clearPendingContextJump()
      return
    }

    if (preferredMode !== 'context') {
      setPreferredMode('context')
    }

    const jumpKey = `${pendingJump.sessionId}:${pendingJump.placementId}:${pendingJump.targetRevision ?? ''}:${pendingJump.ts}`
    if (lastJumpKeyRef.current !== jumpKey) {
      lastJumpKeyRef.current = jumpKey
      jumpRetryCountRef.current = 0
    }

    const current = state !== null && state.sessionId === sessionId ? state : null
    const revisionReady = current !== null
      && (pendingJump.targetRevision === undefined || current.revision >= pendingJump.targetRevision)

    if (revisionReady) {
      const anchorPlacementId = resolveScrollTargetPlacementId(current.chain, pendingJump.placementId)
      if (anchorPlacementId !== null) {
        setPendingScrollPlacementId(anchorPlacementId)
        setPendingJump(null)
        clearPendingContextJump()
        return
      }
      if (current.chatWindow?.directory.some(row => row.placementId === pendingJump.placementId)) {
        if (jumpRetryCountRef.current++ < JUMP_MAX_RETRIES && Date.now() - pendingJump.ts <= JUMP_TIMEOUT_MS) {
          let cancelled = false
          void loadPage({ anchorPlacementId: pendingJump.placementId }).then(() => {
            if (!cancelled && !stateRef.current?.chain.some(node => node.placementId === pendingJump.placementId)) {
              setPendingJump(null)
              clearPendingContextJump()
            }
          })
          return () => { cancelled = true }
        }
      }
      if (!loading) {
        // Target revision is loaded, yet the placement is absent from the active chain.
        setPendingJump(null)
        clearPendingContextJump()
        return
      }
    }

    const expired = Date.now() - pendingJump.ts > JUMP_TIMEOUT_MS
    if (expired || jumpRetryCountRef.current >= JUMP_MAX_RETRIES) {
      setPendingJump(null)
      clearPendingContextJump()
      return
    }

    const delayMs = jumpRetryCountRef.current === 0 ? 0 : JUMP_RETRY_INTERVAL_MS
    const timer = window.setTimeout(() => {
      jumpRetryCountRef.current += 1
      void refresh(true)
    }, delayMs)
    return () => { window.clearTimeout(timer) }
  }, [pendingJump, sessionId, available, preferredMode, setPreferredMode, state, loading, refresh, loadPage])

  const effectiveMode: ChatDisplayMode =
    available
    && blank !== true
    && state !== null
    && state.sessionId === sessionId
    && state.exists
    && state.capabilities?.driver !== 'acp'
    && preferredMode !== 'raw'
      ? 'context'
      : 'raw'

  return {
    loadAll,
    loadDetail,
    loadPage,
    navigate,
    jumping: pendingJump?.sessionId === sessionId || pendingScrollPlacementId !== null,
    available,
    loading,
    error,
    state,
    settlingTurn,
    setState,
    effectiveMode,
    preferredMode,
    setPreferredMode,
    refresh,
    pendingScrollPlacementId,
    clearPendingScroll,
  }
}
