/** ContextOS owns its view policy while the host retains native rendering and scrolling. */
import { useCallback, useMemo, useRef, useState } from 'react'
import { IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { ContextFlow } from './ContextFlow.tsx'
import { HostKitProvider, type ChatFlowContextOsProps, type ChatViewExtension, type ChatViewExtensionOverride, type ChatViewExtensionWrapperProps } from './host-kit.tsx'
import { deriveFallbackRawProjection, filterRawChatView } from './raw-projection.ts'
import { extractVisibleScrollOrder, reconcileContextFlowItems } from './reconcile-step.ts'
import { useContextState } from './useContextState.ts'
import type { SessionCapabilityHint } from './types.ts'
import css from './ContextOS.module.css'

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
  return { ...(input.blank ? { blank: true } : {}), ...(agentPreset ? { agentPreset } : {}), ...(mode ? { mode } : {}), ...(isAcp ? { isAcp: true } : {}) }
}

/** Adapt one native Chat view through explicitly supplied host capabilities. */
export function ContextOsChatExtensionWrapper({ input, hostKit, children }: ChatViewExtensionWrapperProps) {
  const sessionHint = useMemo(() => sessionCapabilityHint(input), [input.sessionRow, input.agentPreset, input.blank])
  const contextState = useContextState({
    sessionId: input.sessionId, running: input.running, blank: input.blank, sessionHint,
    latestChatOrderLen: input.order.length, latestTurn: input.chatSnapshot.timeline.turnOrder.at(-1),
  })
  const floatingActionsRef = useRef<{ run: () => void; openTraces: () => void } | null>(null)
  const [floatingBusy, setFloatingBusy] = useState(false)
  const registerFloatingActions = useCallback((actions: { run: () => void; openTraces: () => void } | null) => { floatingActionsRef.current = actions }, [])
  const state = contextState.state?.sessionId === input.sessionId ? contextState.state : null
  const contextModeActive = contextState.available && contextState.effectiveMode === 'context' && state !== null
  const showContextFloatingBar = contextState.available && !input.blank && Boolean(state?.exists) && state?.capabilities?.driver !== 'acp'
  const reconciledItems = useMemo(() => contextModeActive && state ? reconcileContextFlowItems({
    chain: state?.chain ?? [], chatSnapshot: input.chatSnapshot, running: input.running,
    recentCommits: state?.recentCommits, activeRunningTurn: state?.rawProjection?.activeRunningTurn,
    runningState: state?.rawProjection?.runningState, settlingTurn: contextState.settlingTurn,
  }, hostKit.utils) : [], [contextModeActive, state, input.chatSnapshot, input.running, contextState.settlingTurn, hostKit.utils])
  const contextVisibleScroll = useMemo(() => extractVisibleScrollOrder(reconciledItems), [reconciledItems])
  const filteredRawView = useMemo(() => {
    if (!showContextFloatingBar || contextModeActive || !state) return null
    const cursor = state.graph?.activeCursor
    const cursorId = cursor?.kind === 'placement' ? cursor.placementId : cursor?.kind === 'slice' ? cursor.sliceId : null
    const projection = state.rawProjection ?? deriveFallbackRawProjection(state.chain, input.chatSnapshot, input.running, state.revision, cursorId)
    return filterRawChatView({
      projection, entries: input.entries, order: input.order, chatSnapshot: input.chatSnapshot,
      readGroup: (key) => input.groupedChat?.groupSource(key)?.getSnapshot(), turnNavigationItems: input.turnNavigationItems,
    }, hostKit.utils)
  }, [showContextFloatingBar, contextModeActive, state, input, hostKit.utils])
  const floatingEditable = state?.capabilities?.editable !== false && !input.running
  const floatingTraceCount = state?.traceCount ?? 0
  const renderFloatingBar = () => (
    <div className={css.floatingBarSlot} data-chat-floating-bar="" data-text-interaction-exclude="">
      <div className={css.floatingBar} role="toolbar" aria-label="上下文视图控制">
        <div className={css.modeToggle} role="tablist" aria-label="视图模式">
          <button type="button" role="tab" aria-selected={contextModeActive} className={contextModeActive ? `${css.modeBtn} ${css.modeBtnActive}` : css.modeBtn} onClick={() => contextState.setPreferredMode('context')}>活上下文</button>
          <button type="button" role="tab" aria-selected={!contextModeActive} className={!contextModeActive ? `${css.modeBtn} ${css.modeBtnActive}` : css.modeBtn} onClick={() => contextState.setPreferredMode('raw')}>原始记录</button>
        </div>
        {contextModeActive && <>
          <span className={css.toolSep} aria-hidden="true" />
          <button type="button" className={`${css.toolBtn} ${css.toolBtnPrimary}`} disabled={floatingBusy || !floatingEditable} title="从当前游标继续生成" onClick={() => floatingActionsRef.current?.run()}><IconPlayOutlineRegular size={12} /><span>运行</span></button>
          <button type="button" className={css.toolBtn} title="查看运行轨迹" onClick={() => floatingActionsRef.current?.openTraces()}><span>轨迹</span>{floatingTraceCount > 0 && <span className={css.floatingCount}>{floatingTraceCount}</span>}</button>
        </>}
      </div>
    </div>
  )
  if (!showContextFloatingBar) return children(null)
  let override: ChatViewExtensionOverride
  if (contextModeActive && state) {
    const contextOsProps: ChatFlowContextOsProps = {
      sessionId: input.sessionId, state, reconciledItems, turnByOccurrenceKey: contextVisibleScroll.turnByOccurrenceKey,
      error: contextState.error, loading: contextState.loading, setState: contextState.setState, refresh: contextState.refresh,
      pendingScrollPlacementId: contextState.pendingScrollPlacementId, clearPendingScroll: contextState.clearPendingScroll,
      registerFloatingActions, onFloatingBusyChange: setFloatingBusy,
    }
    override = {
      hasFloatingBar: true, hideLoadOlder: true, renderFloatingBar,
      scrollOverride: { order: contextVisibleScroll.order, lastKey: contextVisibleScroll.lastKey, turns: contextVisibleScroll.turns, disableHistoryPaging: true, disableDeferCollapse: true, firstSeq: null },
      renderFlow: (flowProps, kit) => <HostKitProvider kit={kit}><ContextFlow {...flowProps} contextOs={contextOsProps} /></HostKitProvider>,
    }
  } else {
    override = { hasFloatingBar: true, renderFloatingBar, rawFilter: filteredRawView }
  }
  return children(override)
}
