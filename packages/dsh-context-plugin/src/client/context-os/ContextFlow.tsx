/** Native ContextOS live block flow hosted directly inside ui-chat's ChatView column. */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatFlowContextOsProps, ChatFlowSlotProps } from './host-kit.tsx'
import { useHostKit } from './host-kit.tsx'
import { getRailJumpAlign } from '../HandleVisibilitySetting.tsx'
import { scrollElementToAlignedPosition } from './scroll-align.ts'
import { DiagnosticBlockRow } from './DiagnosticBlockRow.tsx'
import {
  dismissDiagnosticForSession,
  dismissedDiagnosticsStore,
  getDiagnosticDismissKey,
  isDiagnosticChatNode,
} from './dismissed-diagnostics.ts'
import {
  applyContextOp,
  applyContextOps,
  ContextOsApiError,
  ContextOsUnavailableError,
  hasContextClipboard,
  parseContextClipboardText,
  planContextRemove,
  readContextClipboardForPaste,
  redoContextOp,
  serializeNodes,
  triggerAgentRun,
  undoContextOp,
  writeContextClipboard,
} from './api.ts'
import {
  buildPayloadFromFields,
  buildGroupDraftFromNode,
} from './BlockEditor.tsx'
import {
  ContextBlock,
  countPinnedRecursiveView,
  hasDeferredDetail,
  hasPinnedRecursiveView,
  isBlockCollapsed,
  makeBlockCollapseKey,
  resolveChildPathView,
  type ActiveSelectionView,
  type DragMoveSource,
  type DragMoveTarget,
  type EditingTarget,
  type ScopedSeamDrag,
  type ScopedSeamRef,
  type UngroupTarget,
} from './ContextBlock.tsx'
import {
  childKey, closeEdit, emptySession, hasEditSessionChanges, hasOpenParent, openEdit, projectDraft, rootKey, type Bookmark,
} from './edit-session.ts'
import { hasCompressionDraftChanges } from './draft-compare.ts'
import css from './ContextOS.module.css'
import {
  EMPTY_DRAFT_OVERLAY,
  useContextHighlight,
  type DraftCompressionHidden,
  type DraftForkPreview,
  type DraftOverlayState,
  type DraftTruncatePreview,
  type DraftUserInsertion,
  type FlowRangeSelectTarget,
} from './highlight.ts'
import { InlineBranchRow } from './InlineBranchRow.tsx'
import { createPortal } from 'react-dom'
import { PreviewContext, previewRows, type CompressionPreview } from './CompressionPreview.tsx'
import {
  InlineCompressEditor,
  type CompressionBranchImpact,
  type CompressionDraftReader,
  type CompressionSelection,
} from './InlineCompressEditor.tsx'
import { getLiveNodeIndexForSnapshot } from './native-adapters.ts'
import { branchSignature } from './reading-position.ts'
import { RunTraceDrawer } from './RunTraceDrawer.tsx'
import { shouldWindowBlocks, WindowedBlock } from './WindowedBlock.tsx'
import { selectionScopeKey, TempSelectionStickyRail } from './TempSelectionStickyRail.tsx'
import type {
  BlockEditPayload,
  ChainNodeView,
  ChildStepRef,
  CrossBranchDeleteStrategy,
  EditCommitAction,
  HoverPreviewIntent,
  RemoveRangePlan,
  SelectionScope,
  SerializedBlock,
} from './types.ts'

type PendingInput = ChatFlowSlotProps['pendingInputs'][number]

function isLocalSubmission(item: PendingInput): item is PendingSubmission {
  return 'requestId' in item
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return Boolean(
    target.closest('button, a, input, textarea, select, summary, [contenteditable="true"], [data-text-interaction-exclude]'),
  )
}

function escapeAttrValue(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/"/g, '\\"')
}

function findAncestorContainerCollapseKeys(
  chain: readonly ChainNodeView[],
  placementId: string,
): string[] {
  for (const item of chain) {
    if (item.placementId === placementId) return []
    if (item.kind === 'container' && item.children?.length) {
      const topKey = makeBlockCollapseKey(item, false)
      const ownerPid = item.placementId
      const stack: string[] = []
      const walk = (nodes: readonly ChainNodeView[], prefixSteps: readonly ChildStepRef[]): boolean => {
        for (let i = 0; i < nodes.length; i += 1) {
          const n = nodes[i]!
          if (n.placementId === placementId || n.nodeId === placementId) return true
          if (n.kind === 'container' && n.children?.length) {
            const nextSteps: readonly ChildStepRef[] = [...prefixSteps, { index: i, expectedNodeId: n.nodeId }]
            const subKey = makeBlockCollapseKey(n, true, ownerPid, nextSteps)
            stack.push(subKey)
            if (walk(n.children, nextSteps)) return true
            stack.pop()
          }
        }
        return false
      }
      if (walk(item.children, [])) {
        return [topKey, ...stack]
      }
    }
  }
  return []
}

function bookmark(element: EventTarget | null): Bookmark | undefined {
  if (!(element instanceof HTMLTextAreaElement || element instanceof HTMLInputElement)) return
  const block = element.closest<HTMLElement>('[data-edit-key]')
  if (!block?.dataset.editKey) return
  const field = Array.from(block.querySelectorAll('input,textarea')).indexOf(element)
  return { key: block.dataset.editKey, field, start: element.selectionStart, end: element.selectionEnd,
    direction: element.selectionDirection, scrollTop: element.scrollTop }
}

function resolveScopeNodes(
  committedItems: ReadonlyArray<{ readonly node: ChainNodeView }>,
  scope: SelectionScope,
): readonly ChainNodeView[] | null {
  if (scope.kind === 'root') {
    return committedItems.map((it) => it.node)
  }
  const owner = committedItems.find((it) => it.node.placementId === scope.ownerPlacementId)?.node
  if (!owner || owner.kind !== 'container') return null
  let cur: ChainNodeView = owner
  for (const step of scope.containerPath) {
    const child = cur.children?.[step.index]
    if (!child || child.nodeId !== step.expectedNodeId || child.kind !== 'container') {
      return null
    }
    cur = child
  }
  return cur.children ?? []
}

interface PendingCrossBranchDelete {
  readonly placementIds: readonly string[]
  readonly respectPinned: boolean
  readonly plan: RemoveRangePlan
  readonly toastKind: 'single' | 'batch'
  readonly totalCount: number
  readonly pinnedCount: number
}

function getRootTargetId(node: ChainNodeView) { return node.placementId }

function findPrevPlacementId(
  items: ReadonlyArray<{ readonly node: ChainNodeView }>,
  idx: number,
): string | null {
  for (let i = idx - 1; i >= 0; i -= 1) {
    const pid = items[i]?.node.placementId
    if (pid) return pid
  }
  return null
}

/**
 * The first visible seam is appending "after" its global predecessor, never at the root.
 * The directory is the only global skeleton available while the chain is a local window.
 */
function windowStartPredecessorId(
  state: ChatFlowContextOsProps['state'],
  firstLoadedPlacementId: string | undefined,
): string | null {
  const page = state.chatWindow
  if (!page || page.start <= 0) return null
  if (firstLoadedPlacementId) {
    const index = page.directory.findIndex(row => row.placementId === firstLoadedPlacementId)
    if (index > 0) return page.directory[index - 1]?.placementId ?? null
  }
  return page.directory[page.start - 1]?.placementId ?? null
}

type SelectedIdentity =
  | {
      readonly sessionId: string
      readonly cursorKey: string
      readonly baseRevision: number
      readonly scope: { readonly kind: 'root' }
      readonly scopeKey: 'root'
      readonly targetIds: readonly string[]
    }
  | {
      readonly sessionId: string
      readonly cursorKey: string
      readonly baseRevision: number
      readonly scope: {
        readonly kind: 'container'
        readonly ownerPlacementId: string
        readonly containerPath: readonly ChildStepRef[]
      }
      readonly scopeKey: string
      readonly childSteps: readonly ChildStepRef[]
    }

type PendingFullSideOp = {
  readonly op: 'selectAbove' | 'selectBelow' | 'deleteAbove' | 'deleteBelow'
  readonly globalSeamIndex: number
  readonly revision: number
  readonly sessionId: string
}

type ShiftAnchorState =
  | {
      readonly sessionId: string
      readonly cursorKey: string
      readonly baseRevision: number
      readonly scope: { readonly kind: 'root' }
      readonly scopeKey: 'root'
      readonly targetId: string
      readonly index: number
    }
  | {
      readonly sessionId: string
      readonly cursorKey: string
      readonly baseRevision: number
      readonly scope: {
        readonly kind: 'container'
        readonly ownerPlacementId: string
        readonly containerPath: readonly ChildStepRef[]
      }
      readonly scopeKey: string
      readonly expectedNodeId: string
      readonly expectedSlotId?: string | undefined
      readonly index: number
    }

type EphemeralEditorIntent =
  | { readonly source: 'edit'; readonly editKey: string; readonly action: EditCommitAction }
  | { readonly source: 'compression'; readonly willBranch: true }

function numberSetsEqual(a: ReadonlySet<number> | null, b: ReadonlySet<number> | null): boolean {
  if (a === b) return true
  if (!a || !b || a.size !== b.size) return false
  for (const item of a) {
    if (!b.has(item)) return false
  }
  return true
}

function isContainerChainExpanded(
  chain: ReadonlyArray<{ readonly node: ChainNodeView }>,
  ownerPlacementId: string,
  containerPath: readonly ChildStepRef[],
  collapsedMap: Readonly<Record<string, boolean>>,
): boolean {
  const owner = chain.find((ci) => ci.node.placementId === ownerPlacementId)?.node
  if (!owner || owner.kind !== 'container') return false
  const ownerKey = makeBlockCollapseKey(owner, false)
  if (isBlockCollapsed(owner, collapsedMap, ownerKey)) return false
  let cur: ChainNodeView = owner
  const steps: ChildStepRef[] = []
  for (const step of containerPath) {
    const child = cur.children?.[step.index]
    if (!child || child.nodeId !== step.expectedNodeId || child.kind !== 'container') return false
    steps.push(step)
    const subKey = makeBlockCollapseKey(child, true, ownerPlacementId, steps)
    if (isBlockCollapsed(child, collapsedMap, subKey)) return false
    cur = child
  }
  return true
}

export interface ContextFlowProps extends ChatFlowSlotProps {
  readonly children?: ReactNode
  readonly contextOs: ChatFlowContextOsProps
}

function extractCursorIdFromState(state: ChatFlowContextOsProps['state']): string {
  const cur = state.activeCursor ?? state.graph?.activeCursor
  if (cur?.kind === 'placement') return `placement:${cur.placementId}`
  if (cur?.kind === 'slice') return `slice:${cur.sliceId}`
  return 'empty'
}

export const ContextFlow = memo(function ContextFlow(props: ContextFlowProps): ReactElement {
  const { ChatNodeSeat, PendingSteeringBubble, PendingSubmissionBubble, RunningStatus } = useHostKit().components
  const {
    contextOs, pendingInputs, deferCollapse, children,
    useSession, useChat, useChatNode, useChatNodeBottom, useChatNodeProcess, usePresentation, useConnectionState,
    useStore, actions, renderSlot, renderFactorySlot, t, useGroupAction,
    cwd, openFile, inspectCall, forkAt, loadImage,
  } = props

  const {
    sessionId, state, reconciledItems, turnByOccurrenceKey, error, loading,
    setState, refresh, loadDetail, loadAll, pendingScrollPlacementId, clearPendingScroll,
    registerFloatingActions, onFloatingBusyChange,
  } = contextOs

  const dismissedDiagnosticsMap = useSyncExternalStore(
    dismissedDiagnosticsStore.subscribe,
    dismissedDiagnosticsStore.getSnapshot,
  )
  const dismissedDiagnosticKeys = useMemo(
    () => new Set(dismissedDiagnosticsMap[sessionId] ?? []),
    [dismissedDiagnosticsMap, sessionId],
  )
  const handleDismissDiagnostic = useCallback((dismissKey: string) => {
    dismissDiagnosticForSession(sessionId, dismissKey)
  }, [sessionId])

  const chatSnapshot = useChat((s) => s)
  const nodeStore = chatSnapshot.nodes
  const liveNodeIndex = useMemo(() => getLiveNodeIndexForSnapshot(chatSnapshot), [chatSnapshot])
  const running = useSession((s) => s.running)
  const branchOwnsRunning = state.rawProjection?.runningState !== undefined
    ? state.rawProjection.runningState !== 'foreign'
    : state.rawProjection === undefined || state.rawProjection.activeRunningTurn !== null
  const branchRunning = running && branchOwnsRunning
  const disconnected = useConnectionState((s) => s === 'disconnected' || s === 'connecting')
  const latestTurnAnchor = useChat((s) => s.navigation.items().at(-1)?.anchorKey)
  const runningStartTime = useChatNode(latestTurnAnchor ?? '', (node) => {
    const loc = node?.location
    return loc?.kind === 'turn' || loc?.kind === 'step'
      ? loc.turn.status === 'open' ? loc.turn.start?.time : undefined
      : undefined
  })
  const latestTurnOpen = useChatNode(latestTurnAnchor ?? '', (node) => {
    const loc = node?.location
    return (loc?.kind === 'turn' || loc?.kind === 'step') && loc.turn.status === 'open'
  })
  const holding = !running && latestTurnOpen && branchOwnsRunning

  const editable = state.capabilities?.editable !== false && !running
  const windowStartAfterPlacementId = windowStartPredecessorId(state, state.chain[0]?.placementId)
  const windowTruncatedAbove = (state.chatWindow?.start ?? 0) > 0
  const windowTruncatedBelow = state.chatWindow !== undefined && state.chatWindow.end < state.chatWindow.total
  const rootRef = useRef<HTMLDivElement | null>(null)
  const highlight = useContextHighlight()

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [runRetryTarget, setRunRetryTarget] = useState<{ expectedCursorId?: string; expectedRevision?: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [tracesOpen, setTracesOpen] = useState(false)
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})
  const [edits, setEdits] = useState(emptySession)
  const lastFocus = useRef<Bookmark>()
  const restoreFocus = useRef<Bookmark>()
  const [selectedIdentity, setSelectedIdentity] = useState<SelectedIdentity | null>(null)
  const [shiftAnchor, setShiftAnchor] = useState<ShiftAnchorState | null>(null)
  const [seamAnchor, setSeamAnchor] = useState<ScopedSeamRef | null>(null)
  const [hoveredSeam, setHoveredSeam] = useState<(ScopedSeamRef & { deleteSide?: 'above' | 'below' }) | null>(null)
  const handleHoverSeam = useCallback((seam: ScopedSeamRef | null, deleteSide?: 'above' | 'below') => {
    setHoveredSeam(seam && deleteSide ? { ...seam, deleteSide } : seam)
  }, [])
  const [hoverPreview, setHoverPreview] = useState<{ key: string; intent: HoverPreviewIntent } | null>(null)
  const [tempGroupPreview, setTempGroupPreview] = useState<HoverPreviewIntent>(null)
  const activeCursorKey = extractCursorIdFromState(state)
  const activeBranchSignature = useMemo(() => branchSignature(state), [state])
  const branchSwitching = highlight.branchSwitch?.phase === 'closing'
  const previewFallback = useRef<HTMLDivElement>(null)
  const [summarizeTarget, setSummarizeTarget] = useState<{
    sessionId: string
    cursorKey: string
    selection: CompressionSelection
    baseRevision: number
    preview: CompressionPreview
    scroller: HTMLElement | null
    scrollTop: number
  } | null>(null)
  const compressDraftReaderRef = useRef<CompressionDraftReader | null>(null)
  const [compressionHiddenIndices, setCompressionHiddenIndices] = useState<ReadonlySet<number> | null>(null)
  const [compressionBranchImpact, setCompressionBranchImpact] = useState<CompressionBranchImpact | null>(null)
  const [ephemeralIntent, setEphemeralIntent] = useState<EphemeralEditorIntent | null>(null)
  const activeSummarizeTarget =
    summarizeTarget
    && !branchSwitching
    && summarizeTarget.sessionId === sessionId
    && summarizeTarget.cursorKey === activeCursorKey
      ? summarizeTarget
      : null
  const updatePreview = useCallback((frozenIndices: readonly number[] | undefined, revision: number) => {
    setSummarizeTarget(target => target && target.preview.frozenIndices !== frozenIndices
      ? { ...target, preview: { ...target.preview, frozenIndices: revision === state.revision ? frozenIndices : undefined } }
      : target)
  }, [state.revision])
  const handleCompressionHiddenChange = useCallback((next: ReadonlySet<number>) => {
    setCompressionHiddenIndices((prev) => (numberSetsEqual(prev, next) ? prev : next))
  }, [])
  const handleHoverEditAction = useCallback((editKey: string, action: EditCommitAction | null) => {
    setEphemeralIntent((prev) => {
      if (action && (action.mode === 'branch' || action.mode === 'cloneBranch' || action.mode === 'replaceSubtree')) {
        if (
          prev?.source === 'edit'
          && prev.editKey === editKey
          && prev.action.mode === action.mode
          && prev.action.triggerRun === action.triggerRun
        ) {
          return prev
        }
        return { source: 'edit', editKey, action }
      }
      if (prev?.source === 'edit' && prev.editKey === editKey) {
        return null
      }
      return prev
    })
  }, [])
  const handleHoverBranchCompress = useCallback((hovering: boolean) => {
    setEphemeralIntent((prev) => {
      if (hovering) {
        return prev?.source === 'compression' ? prev : { source: 'compression', willBranch: true }
      }
      return prev?.source === 'compression' ? null : prev
    })
  }, [])
  // Auto-dismiss on branch/session change without touching scroller.scrollTop.
  const clearAllDrafts = useCallback(() => {
    setEdits(emptySession)
    setSummarizeTarget(null)
    setCompressionHiddenIndices(null)
    setCompressionBranchImpact(null)
    setEphemeralIntent(null)
    compressDraftReaderRef.current = null
    lastFocus.current = undefined
    restoreFocus.current = undefined
  }, [])
  // Manual cancel (Esc / Cancel button) restores the saved scrollTop.
  const cancelCompression = useCallback(() => {
    const { scroller, scrollTop } = activeSummarizeTarget ?? {}
    setSummarizeTarget(null)
    setCompressionHiddenIndices(null)
    setCompressionBranchImpact(null)
    setEphemeralIntent((prev) => (prev?.source === 'compression' ? null : prev))
    compressDraftReaderRef.current = null
    if (scroller && scrollTop !== undefined) requestAnimationFrame(() => { scroller.scrollTop = scrollTop })
  }, [activeSummarizeTarget])
  useEffect(() => {
    if (!summarizeTarget) return
    if (
      branchSwitching
      || summarizeTarget.sessionId !== sessionId
      || summarizeTarget.cursorKey !== activeCursorKey
    ) {
      setSummarizeTarget(null)
      setCompressionHiddenIndices(null)
      setCompressionBranchImpact(null)
      setEphemeralIntent((prev) => (prev?.source === 'compression' ? null : prev))
      compressDraftReaderRef.current = null
    }
  }, [summarizeTarget, branchSwitching, sessionId, activeCursorKey])
  useEffect(() => {
    if (!activeSummarizeTarget) {
      setCompressionHiddenIndices(null)
      setCompressionBranchImpact(null)
      setEphemeralIntent((prev) => (prev?.source === 'compression' ? null : prev))
    }
  }, [activeSummarizeTarget])
  const [deleteSkipsPinned, setDeleteSkipsPinned] = useState(state.deleteSkipsPinned === true)
  useEffect(() => {
    setDeleteSkipsPinned(state.deleteSkipsPinned === true)
  }, [state])
  useEffect(() => {
    const update = (event: Event) => setDeleteSkipsPinned((event as CustomEvent<boolean>).detail)
    window.addEventListener('context-os:delete-skips-pinned', update)
    return () => window.removeEventListener('context-os:delete-skips-pinned', update)
  }, [])
  const [pendingCrossBranchDelete, setPendingCrossBranchDelete] = useState<PendingCrossBranchDelete | null>(null)
  const [hasClipboard, setHasClipboard] = useState<boolean>(() => hasContextClipboard())
  const [jumpFlashId, setJumpFlashId] = useState<string | null>(null)
  const [seamDrag, setSeamDrag] = useState<ScopedSeamDrag | null>(null)
  const [pendingFullSideOp, setPendingFullSideOp] = useState<PendingFullSideOp | null>(null)

  const dragSourceRef = useRef<DragMoveSource | null>(null)
  const seamDragRef = useRef<ScopedSeamDrag | null>(null)
  const previousWindowRef = useRef<{
    readonly sessionId: string
    readonly revision: number
    readonly start: number
    readonly end: number
  } | null>(null)
  const latestSeamClientYRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const justFinishedDragRef = useRef(false)
  const toastTimerRef = useRef<number | null>(null)

  const editingOwners = useMemo(() => new Set(Array.from(edits.values(), e => e.target.ownerPlacementId)), [edits])
  const effectiveReconciledItems = useMemo(() => {
    if (!edits.size || !Array.from(edits.values()).some(entry => !entry.before)) return reconciledItems
    return reconciledItems.map(item => {
      if (item.kind !== 'committed' || !item.node.placementId || !editingOwners.has(item.node.placementId)) return item
      const node = projectDraft(edits, rootKey(item.node.placementId), item.node)
      return node === item.node ? item : { ...item, node }
    })
  }, [edits, editingOwners, reconciledItems])

  const committedItems = useMemo(
    () => effectiveReconciledItems.filter((it): it is Extract<typeof it, { kind: 'committed' }> => it.kind === 'committed'),
    [effectiveReconciledItems],
  )

  useEffect(() => {
    setEdits(emptySession)
    setEphemeralIntent(null)
    lastFocus.current = undefined
    restoreFocus.current = undefined
  }, [sessionId, activeBranchSignature])

  useEffect(() => {
    if (!branchSwitching) return
    setEdits(emptySession)
    setEphemeralIntent(null)
    lastFocus.current = undefined
    restoreFocus.current = undefined
  }, [branchSwitching])

  useEffect(() => {
    setEphemeralIntent((prev) => {
      if (prev?.source === 'edit' && !edits.get(prev.editKey)?.before) {
        return null
      }
      return prev
    })
  }, [edits])

  useLayoutEffect(() => {
    const saved = restoreFocus.current
    if (!saved) return
    restoreFocus.current = undefined
    const block = rootRef.current?.querySelector(`[data-edit-key="${escapeAttrValue(saved.key)}"]`)
    const input = block?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input,textarea')[saved.field]
    if (!input) return
    input.focus({ preventScroll: true })
    if (saved.start !== null) input.setSelectionRange(saved.start, saved.end, saved.direction ?? undefined)
    input.scrollTop = saved.scrollTop
  }, [edits])

  const contextVersionRef = useRef({
    sessionId,
    cursorKey: activeCursorKey,
    revision: state.revision,
  })
  contextVersionRef.current = {
    sessionId,
    cursorKey: activeCursorKey,
    revision: state.revision,
  }

  const cancelActiveSeamDrag = useCallback(() => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    seamDragRef.current = null
    latestSeamClientYRef.current = null
    setSeamDrag(null)
  }, [])

  const buildShiftAnchor = useCallback(
    (scope: SelectionScope, scopeKey: string, node: ChainNodeView | undefined, index: number): ShiftAnchorState | null => {
      if (!node) return null
      if (scope.kind === 'root') {
        const targetId = getRootTargetId(node)
        if (!targetId) return null
        return {
          sessionId,
          cursorKey: activeCursorKey,
          baseRevision: state.revision,
          scope: { kind: 'root' },
          scopeKey: 'root',
          targetId,
          index,
        }
      }
      return {
        sessionId,
        cursorKey: activeCursorKey,
        baseRevision: state.revision,
        scope,
        scopeKey,
        expectedNodeId: node.nodeId,
        ...(node.slotId !== undefined ? { expectedSlotId: node.slotId } : {}),
        index,
      }
    },
    [sessionId, activeCursorKey, state.revision],
  )

  // Clear stale selection/anchor/drag state whenever session, active branch cursor, or revision changes
  useEffect(() => {
    setSelectedIdentity((prev) => (
      prev
      && prev.sessionId === sessionId
      && prev.cursorKey === activeCursorKey
      && prev.baseRevision === state.revision
        ? prev
        : null
    ))
    setShiftAnchor(null)
    setSeamAnchor(null)
    setHoveredSeam(null)
    cancelActiveSeamDrag()
    dragSourceRef.current = null
  }, [sessionId, state.revision, activeCursorKey, cancelActiveSeamDrag])

  // Window paging keeps global items but changes their local indexes. Re-anchor root seams by the
  // start delta, validate container seams against the new window, and drop anchors across a jump.
  useEffect(() => {
    const page = state.chatWindow
    const next = {
      sessionId,
      revision: state.revision,
      start: page?.start ?? 0,
      end: page?.end ?? state.chain.length,
    }
    const previous = previousWindowRef.current
    previousWindowRef.current = next
    if (!previous || previous.sessionId !== next.sessionId || previous.revision !== next.revision) return
    if (previous.start === next.start && previous.end === next.end) return
    const overlaps = Math.max(previous.start, next.start) < Math.min(previous.end, next.end)
    if (!overlaps) {
      setSeamAnchor(null)
      setHoveredSeam(null)
      cancelActiveSeamDrag()
      return
    }
    const delta = previous.start - next.start
    function relocalize<T extends ScopedSeamRef>(seam: T | null): T | null {
      if (!seam) return null
      const scope = seam.scope
      if (scope.kind === 'root') {
        const seamIndex = seam.seamIndex + delta
        if (seamIndex < 0 || seamIndex > committedItems.length) return null
        return seamIndex === seam.seamIndex ? seam : { ...seam, seamIndex }
      }
      return committedItems.some(item => item.node.placementId === scope.ownerPlacementId) ? seam : null
    }
    setSeamAnchor(relocalize)
    setHoveredSeam(relocalize)
    const activeDrag = seamDragRef.current
    if (activeDrag) {
      let updated: ScopedSeamDrag | null = activeDrag
      const dragScope = activeDrag.scope
      if (dragScope.kind === 'root') {
        const startSeam = activeDrag.startSeam + delta
        const currentSeam = activeDrag.currentSeam + delta
        updated = startSeam < 0 || currentSeam < 0 || startSeam > committedItems.length || currentSeam > committedItems.length
          ? null
          : { ...activeDrag, startSeam, currentSeam }
      } else if (!committedItems.some(item => item.node.placementId === dragScope.ownerPlacementId)) {
        updated = null
      }
      if (!updated) cancelActiveSeamDrag()
      else if (updated !== activeDrag) {
        seamDragRef.current = updated
        setSeamDrag(updated)
      }
    }
  }, [sessionId, state.revision, state.chatWindow, state.chain.length, committedItems, cancelActiveSeamDrag])

  const rangeIdentity = useCallback(
    (scope: SelectionScope, startIdx: number, endIdx: number): SelectedIdentity | undefined => {
      const nodes = resolveScopeNodes(committedItems, scope)
      if (!nodes || nodes.length === 0) return
      const lo = Math.max(0, Math.min(startIdx, endIdx))
      const hi = Math.min(nodes.length - 1, Math.max(startIdx, endIdx))
      if (lo > hi) return

      if (scope.kind === 'root') {
        const ids = nodes
          .slice(lo, hi + 1)
          .map((n) => getRootTargetId(n))
          .filter((id): id is string => Boolean(id))
        if (ids.length === 0) return
        return {
          sessionId,
          cursorKey: activeCursorKey,
          baseRevision: state.revision,
          scope: { kind: 'root' },
          scopeKey: 'root',
          targetIds: ids,
        }
      } else {
        const childSteps: ChildStepRef[] = []
        for (let i = lo; i <= hi; i += 1) {
          const child = nodes[i]
          if (child) childSteps.push({ index: i, expectedNodeId: child.nodeId })
        }
        if (childSteps.length === 0) return
        return {
          sessionId,
          cursorKey: activeCursorKey,
          baseRevision: state.revision,
          scope,
          scopeKey: selectionScopeKey(scope),
          childSteps,
        }
      }
    },
    [committedItems, sessionId, activeCursorKey, state.revision],
  )

  const selectRangeInScope = useCallback((scope: SelectionScope, start: number, end: number) => {
    const identity = rangeIdentity(scope, start, end)
    if (identity) setSelectedIdentity(identity)
  }, [rangeIdentity])

  const handleHoverBlockPreview = useCallback((key: string | null, intent: HoverPreviewIntent) => {
    setHoverPreview(key && intent ? { key, intent } : null)
  }, [])

  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 2600)
  }, [])

  useEffect(() => () => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current)
  }, [])

  // Handle global tree jump positioning once target revision mounts; retry briefly until DOM element exists
  useEffect(() => {
    if (!pendingScrollPlacementId) return
    const ancestorKeys = findAncestorContainerCollapseKeys(state.chain, pendingScrollPlacementId)
    if (ancestorKeys.length > 0) {
      setCollapsedMap((prev) => {
        const next = { ...prev }
        for (const key of ancestorKeys) next[key] = false
        return next
      })
    }
    let cancelled = false
    let attempts = 0
    let timerId: number | null = null
    let flashTimerId: number | null = null
    const tryScroll = (): void => {
      if (cancelled) return
      const el = rootRef.current?.querySelector<HTMLElement>(
        `[data-placement-id="${escapeAttrValue(pendingScrollPlacementId)}"]`,
      )
      if (el) {
        scrollElementToAlignedPosition(el, null, getRailJumpAlign(), 'smooth')
        setJumpFlashId(pendingScrollPlacementId)
        flashTimerId = window.setTimeout(() => setJumpFlashId(null), 1600)
        clearPendingScroll()
        return
      }
      attempts += 1
      if (attempts < 8) {
        timerId = window.setTimeout(tryScroll, 80)
      } else {
        clearPendingScroll()
      }
    }
    timerId = window.setTimeout(tryScroll, 50)
    return () => {
      cancelled = true
      if (timerId !== null) window.clearTimeout(timerId)
      if (flashTimerId !== null) window.clearTimeout(flashTimerId)
    }
  }, [pendingScrollPlacementId, state.chain, clearPendingScroll])

  const resolveSelection = useCallback((selectedIdentity: SelectedIdentity | null) => {
    if (!selectedIdentity || committedItems.length === 0) return null
    if (
      selectedIdentity.sessionId !== sessionId
      || selectedIdentity.cursorKey !== activeCursorKey
      || selectedIdentity.baseRevision !== state.revision
    ) {
      return null
    }

    if ('targetIds' in selectedIdentity) {
      const indexByTarget = new Map<string, number>()
      for (let i = 0; i < committedItems.length; i += 1) {
        const tid = getRootTargetId(committedItems[i]!.node)
        if (tid) indexByTarget.set(tid, i)
      }
      const indices: number[] = []
      for (const tid of selectedIdentity.targetIds) {
        const idx = indexByTarget.get(tid)
        if (idx === undefined) return null
        indices.push(idx)
      }
      if (indices.length === 0) return null
      indices.sort((a, b) => a - b)
      const start = indices[0]!
      const end = indices[indices.length - 1]!
      if (end - start + 1 !== indices.length) return null
      const slice = committedItems.slice(start, end + 1)
      const nodes = slice.map((it) => it.node)
      const targetIds = nodes.map((n) => getRootTargetId(n)).filter((id): id is string => Boolean(id))
      if (targetIds.length !== selectedIdentity.targetIds.length) return null
      const placementIds = nodes.map((n) => n.placementId).filter((id): id is string => Boolean(id))
      const pinnedCount = nodes.reduce((acc, n) => acc + countPinnedRecursiveView(n), 0)
      const allSelectedDirectlyPinned = nodes.length > 0 && nodes.every((n) => n.pinned)
      const canSolidify = !(nodes.length === 1 && nodes[0]?.kind === 'container')
      return {
        scope: selectedIdentity.scope,
        scopeKey: 'root' as const,
        start,
        end,
        nodes,
        targetIds,
        placementIds,
        pinnedCount,
        allSelectedDirectlyPinned,
        canSolidify,
        baseRevision: selectedIdentity.baseRevision,
      }
    }

    const scopeNodes = resolveScopeNodes(committedItems, selectedIdentity.scope)
    if (!scopeNodes || scopeNodes.length === 0) return null
    const selectedScope = selectedIdentity.scope
    let selectedParent = committedItems.find(item => item.node.placementId === selectedScope.ownerPlacementId)?.node
    for (const step of selectedScope.containerPath) selectedParent = selectedParent?.children?.[step.index]
    const protectedSlots = selectedParent?.compression
    if (protectedSlots && selectedIdentity.childSteps.some(step => {
      const slot = selectedParent?.children?.[step.index]?.slotId
      return !slot || protectedSlots.frozenSlotIds.includes(slot) || slot === protectedSlots.summarySlotId
    })) return null
    const sortedSteps = [...selectedIdentity.childSteps].sort((a, b) => a.index - b.index)
    if (sortedSteps.length === 0) return null
    const start = sortedSteps[0]!.index
    const end = sortedSteps[sortedSteps.length - 1]!.index
    if (end - start + 1 !== sortedSteps.length || start < 0 || end >= scopeNodes.length) return null
    const nodes: ChainNodeView[] = []
    for (const step of sortedSteps) {
      const child = scopeNodes[step.index]
      if (!child || child.nodeId !== step.expectedNodeId) return null
      nodes.push(child)
    }
    const pinnedCount = nodes.filter((n) => hasPinnedRecursiveView(n)).length
    const allSelectedDirectlyPinned = nodes.length > 0 && nodes.every((n) => n.pinned)
    const canSolidify = !(nodes.length === 1 && nodes[0]?.kind === 'container')
    return {
      scope: selectedIdentity.scope,
      scopeKey: selectedIdentity.scopeKey,
      start,
      end,
      nodes,
      childSteps: sortedSteps,
      pinnedCount,
      allSelectedDirectlyPinned,
      canSolidify,
      baseRevision: selectedIdentity.baseRevision,
    }
  }, [committedItems, sessionId, activeCursorKey, state.revision])

  const activeSelection = useMemo(() => resolveSelection(selectedIdentity), [resolveSelection, selectedIdentity])

  const activeSelectionView = useMemo<ActiveSelectionView | null>(() => {
    if (!activeSelection) return null
    return {
      scope: activeSelection.scope,
      scopeKey: activeSelection.scopeKey,
      start: activeSelection.start,
      end: activeSelection.end,
      count: activeSelection.nodes.length,
      pinnedCount: activeSelection.pinnedCount,
      allSelectedDirectlyPinned: activeSelection.allSelectedDirectlyPinned,
      canSolidify: activeSelection.canSolidify,
      previewIntent: tempGroupPreview,
    }
  }, [activeSelection, tempGroupPreview])

  const runMutation = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    setActionError(null)
    try {
      return await fn()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])

  /** Whole-side root actions must never be clipped to the loaded window; run them after the full chain rendered. */
  const deferSideOpToFullChain = useCallback((op: PendingFullSideOp['op'], seamIndex: number): void => {
    if (!loadAll) {
      showToast('当前上下文尚未加载完整，请先滚动加载后再试')
      return
    }
    const expectedSessionId = sessionId
    const expectedRevision = state.revision
    const globalSeamIndex = (state.chatWindow?.start ?? 0) + seamIndex
    void runMutation(async () => {
      const full = await loadAll()
      return full.sessionId === expectedSessionId && full.revision === expectedRevision ? full : undefined
    }).then(full => {
      if (!full) return
      if (full.chatWindow && (full.chatWindow.start > 0 || full.chatWindow.end < full.chatWindow.total)) {
        showToast('上下文过大，未能加载完整链，整侧操作已取消')
        return
      }
      setPendingFullSideOp({ op, globalSeamIndex, revision: expectedRevision, sessionId: expectedSessionId })
    })
  }, [loadAll, runMutation, sessionId, showToast, state.chatWindow, state.revision])

  const applyOp = useCallback(
    async (op: Record<string, unknown>, options?: { readonly expectedRevision?: number }) => {
      const res = await runMutation(() => applyContextOp(sessionId, op, options))
      if (res) setState(res.state)
      return res
    },
    [runMutation, sessionId, setState],
  )

  const isUnanchoredWindowTop = useCallback((target: DragMoveTarget): boolean =>
    target.kind === 'topSeam' && target.afterPlacementId === null && windowTruncatedAbove,
  [windowTruncatedAbove])

  const startAgentRun = useCallback(
    async (
      afterEdit: false | 'branch' | 'edit' = false,
      target?: { readonly expectedCursorId?: string; readonly expectedRevision?: number },
    ) => {
      const effectiveTarget = target ?? {
        expectedCursorId: activeCursorKey,
        expectedRevision: state.revision,
      }
      setRunRetryTarget(null)
      const ok = await runMutation(async () => {
        await triggerAgentRun(sessionId, effectiveTarget)
        return true
      })
      if (ok) {
        showToast('已从当前游标触发 Agent 生成')
      } else if (afterEdit !== false) {
        setRunRetryTarget(effectiveTarget)
        setActionError(
          afterEdit === 'branch'
            ? '分支已创建，但生成未能启动，可点击右侧重试生成'
            : '编辑已保存，但生成未能启动，可点击右侧重试生成',
        )
      }
    },
    [activeCursorKey, runMutation, sessionId, showToast, state.revision],
  )

  useEffect(() => {
    onFloatingBusyChange?.(busy || loading)
  }, [busy, loading, onFloatingBusyChange])

  useEffect(() => {
    registerFloatingActions?.({
      run: () => { void startAgentRun(false) },
      openTraces: () => { setTracesOpen(true) },
    })
    return () => {
      registerFloatingActions?.(null)
    }
  }, [registerFloatingActions, startAgentRun])

  const lastAssistantIdxByTurn = useMemo(() => {
    const map = new Map<number, number>()
    for (let i = 0; i < committedItems.length; i += 1) {
      const node = committedItems[i]?.node
      if (node?.kind === 'assistant' && node.origin?.turn !== undefined) {
        map.set(node.origin.turn, i)
      }
    }
    return map
  }, [committedItems])

  const lastUserTopIndex = useMemo(() => {
    for (let i = committedItems.length - 1; i >= 0; i -= 1) {
      if (committedItems[i]?.node.kind === 'user') return i
    }
    return -1
  }, [committedItems])

  const handleSetCollapsed = useCallback((collapseKey: string, nextCollapsed: boolean) => {
    setCollapsedMap((prev) => (
      prev[collapseKey] === nextCollapsed ? prev : { ...prev, [collapseKey]: nextCollapsed }
    ))
  }, [])

  const handleCopyNodes = useCallback(async (nodeIds: readonly string[]) => {
    if (nodeIds.length === 0) return
    const blocks = await runMutation(() => serializeNodes(sessionId, nodeIds))
    if (!blocks) return
    await writeContextClipboard(blocks)
    setHasClipboard(true)
    showToast(`已复制 ${blocks.length} 个上下文片段`)
  }, [runMutation, sessionId, showToast])

  const pasteBlocksAtTarget = useCallback(async (target: DragMoveTarget, blocks: readonly SerializedBlock[]) => {
    if (blocks.length === 0) return
    if (isUnanchoredWindowTop(target)) {
      showToast('上方仍有未加载内容，请先滚动到已有片段再插入')
      return
    }
    const res = await applyOp(
      target.kind === 'topSeam'
        ? { type: 'placement.paste', afterPlacementId: target.afterPlacementId, blocks }
        : {
            type: 'placement.paste',
            targetContainerId: target.containerNodeId,
            containerPath: target.containerPath,
            targetIndex: target.targetIndex,
            ownerPlacementId: target.ownerPlacementId,
            blocks,
          },
    )
    if (res) showToast(`已粘贴 ${blocks.length} 个上下文片段`)
  }, [applyOp, showToast, isUnanchoredWindowTop])

  const handlePasteAtSeam = useCallback(async (target: DragMoveTarget) => {
    try {
      const blocks = await readContextClipboardForPaste()
      if (!blocks || blocks.length === 0) {
        showToast('剪贴板为空')
        return
      }
      await pasteBlocksAtTarget(target, blocks)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    }
  }, [pasteBlocksAtTarget, showToast])

  const canDropAtTarget = useCallback((target: DragMoveTarget): boolean => {
    const src = dragSourceRef.current
    if (!src || !editable) return false
    if (src.kind === 'placement' && src.placementIds.length > 1 && target.kind === 'groupSeam') {
      return false
    }
    if (isUnanchoredWindowTop(target)) return false
    return true
  }, [editable, isUnanchoredWindowTop])

  const handleDropAtTarget = useCallback(async (target: DragMoveTarget) => {
    const src = dragSourceRef.current
    dragSourceRef.current = null
    if (!src || !editable) return
    if (isUnanchoredWindowTop(target)) {
      showToast('上方仍有未加载内容，请先滚动到已有片段再拖入')
      return
    }

    if (src.kind === 'placement' && src.placementIds.length > 1) {
      if (target.kind === 'topSeam') {
        const res = await applyOp(
          {
            type: 'placement.reorder',
            sourcePlacementIds: src.placementIds,
            targetAfterPlacementId: target.afterPlacementId,
          },
          { expectedRevision: src.baseRevision },
        )
        if (res) {
          setSelectedIdentity(null)
          showToast('已调整顺序')
        }
      }
      return
    }

    const singleSource =
      src.kind === 'placement'
        ? { kind: 'placement' as const, placementId: src.placementIds[0]! }
        : {
            kind: 'groupChild' as const,
            ownerPlacementId: src.ownerPlacementId,
            containerNodeId: src.containerNodeId,
            sourcePath: src.sourcePath,
            childIndex: src.childIndex,
            nodeId: src.nodeId,
          }

    const res = await applyOp(
      {
        type: 'placement.move',
        source: singleSource,
        target,
      },
      { expectedRevision: src.baseRevision },
    )
    if (res) {
      setSelectedIdentity(null)
      showToast('已移动片段')
    }
  }, [applyOp, editable, showToast, isUnanchoredWindowTop])

  const handleStartEdit = useCallback((key: string, node: ChainNodeView, target: EditingTarget) => {
    const focus = bookmark(document.activeElement) ?? lastFocus.current
    const next = openEdit(edits, key, node, target, focus)
    if (next === edits) {
      showToast('片段打开后会话已更新，请先处理当前草稿')
      return
    }
    if (target.isGroup) {
      const collapseKey = makeBlockCollapseKey(node, Boolean(target.childStepPath?.length), target.ownerPlacementId, target.childStepPath)
      setCollapsedMap(prev => ({ ...prev, [collapseKey]: false }))
      setSelectedIdentity(null)
      setShiftAnchor(null)
      setSeamAnchor(null)
    }
    setEdits(next)
  }, [edits, showToast])

  const handleCancelEdit = useCallback((key: string) => {
    restoreFocus.current = edits.get(key)?.before?.focus
    setEdits(closeEdit(edits, key, 'cancel'))
  }, [edits])

  const confirmEdit = useCallback((pid: string, path: readonly ChildStepRef[], action: EditCommitAction, inserting = false) => {
    let node = committedItems.find(item => item.node.placementId === pid)?.node
    if (!node) return false
    if (action.mode === 'save' || action.mode === 'replaceSubtree') {
      if ((node.affectedBranchCount ?? 1) > 1 && !window.confirm(`此操作会影响 ${node.affectedBranchCount} 条分支。若只改当前路径，请取消后选择分支操作。`)) return false
    }
    if (action.mode === 'save' || action.mode === 'cloneBranch') return true
    const titles: string[] = []
    let tokens = 0
    for (const step of path) {
      const child: ChainNodeView | undefined = node.children?.[step.index]
      if (!child || child.nodeId !== step.expectedNodeId) return false
      if (node.compression) {
        if (child.slotId === node.compression.summarySlotId) { showToast('截断摘要的后续前请先解压'); return false }
        titles.push(node.title)
        tokens += node.frozenTokens ?? 0
      }
      node = child
    }
    if (inserting && node.compression) {
      titles.push(node.title)
      tokens += node.frozenTokens ?? 0
    }
    return !titles.length || window.confirm(`将解压「${titles.join('」「')}」再截断后续。恢复原文预计增加约 ${tokens} tokens，是否继续？`)
  }, [committedItems, showToast])

  const submitEdit = useCallback(async (key: string, action: EditCommitAction, payload?: BlockEditPayload) => {
    const entry = edits.get(key)
    if (!entry?.before || busy) return
    if (hasOpenParent(edits, key)) {
      setEdits(closeEdit(edits, key, 'stage'))
      return
    }
    const { target } = entry
    if (target.insertion) {
      const { at, node } = target.insertion
      if (at.kind === 'topSeam' && at.afterPlacementId === null && windowTruncatedAbove) {
        showToast('上方仍有未加载内容，请先滚动到已有片段再插入')
        return
      }
      if (at.kind === 'groupSeam' && !confirmEdit(at.ownerPlacementId, at.containerPath, action, true)) return
      const nodeId = 'n_' + crypto.randomUUID().slice(0, 8)
      const create = {
        type: 'node.create', id: nodeId, kind: node.kind,
        ...(node.pinned ? { pinned: true } : {}),
        ...(payload ?? buildPayloadFromFields(entry.fields.read(), node)),
      }
      const insert = at.kind === 'topSeam'
        ? { type: 'placement.insertAfter', afterPlacementId: at.afterPlacementId, nodeId, mode: action.mode }
        : { type: 'group.insertChild', ownerPlacementId: at.ownerPlacementId, containerPath: at.containerPath,
            targetIndex: at.targetIndex, nodeId, mode: action.mode }
      const result = await runMutation(() => applyContextOps(sessionId, [create, insert], { expectedRevision: target.baseRevision }))
      if (result) setState(result.state)
      return result
    }
    const pid = target.ownerPlacementId ?? target.placementId
    if (!pid) return
    let node = committedItems.find(item => item.node.placementId === pid)?.node
    let currentKey = rootKey(pid)
    const path = target.childStepPath ?? []
    for (const step of path) {
      node = node?.children?.[step.index]
      if (!node) break
      currentKey = childKey(currentKey, node, step.index)
    }
    if (!node || currentKey !== key || (path.length && node.nodeId !== target.nodeId)) {
      showToast('编辑位置已变化，请重新打开对应片段')
      return
    }
    if (hasDeferredDetail(node)) {
      if (!loadDetail) {
        showToast('当前无法加载片段详情，请刷新后重试')
        return
      }
      try {
        const top = await loadDetail(pid)
        const detailed = path.length > 0 ? resolveChildPathView(top, path) : top
        if (!detailed) {
          showToast('片段详情与当前窗口不一致，请刷新后重试')
          return
        }
        node = detailed
      } catch (err) {
        setActionError(err instanceof Error ? err.message : String(err))
        return
      }
    }
    if (!confirmEdit(pid, path, action)) return
    const op = target.isGroup
      ? {
          type: 'group.commitDraft', mode: action.mode,
          ...(path.length ? { ownerPlacementId: pid, path } : { placementId: pid }),
          draft: buildGroupDraftFromNode(projectDraft(edits, key, node, true)),
        }
      : {
          type: 'placement.editAction', mode: action.mode, placementId: pid,
          ...(path.length ? { path } : {}),
          ...(payload ?? buildPayloadFromFields(entry.fields.read(), node)),
        }
    return applyOp(op, { expectedRevision: target.isGroup ? state.revision : target.baseRevision })
  }, [edits, busy, committedItems, confirmEdit, applyOp, state.revision, showToast, sessionId, runMutation, setState, windowTruncatedAbove, loadDetail])

  const handleCommitEdit = useCallback(async (key: string, action: EditCommitAction, payload?: BlockEditPayload) => {
    const res = await submitEdit(key, action, payload)
    if (!res) return
    setEdits(prev => closeEdit(prev, key, 'commit'))
    if (action.triggerRun) {
      await startAgentRun(action.mode === 'branch' ? 'branch' : 'edit', {
        expectedCursorId: extractCursorIdFromState(res.state),
        expectedRevision: res.state.revision,
      })
    } else if (action.mode === 'branch') {
      showToast('已切换到新分支')
    } else if (action.mode === 'cloneBranch') {
      showToast('已复制并切换到新分支')
    }
  }, [submitEdit, showToast, startAgentRun])

  // U7: Top-level & nested sub-group ungroup (Contract 3.2)
  const sharedStrategy = useCallback((pid: string): CrossBranchDeleteStrategy | null => {
    const count = committedItems.find(item => item.node.placementId === pid)?.node.affectedBranchCount ?? 1
    if (count <= 1) return 'requireConfirm'
    if (window.confirm(`此操作会影响 ${count} 条分支。是否修改全部分支？取消后可另选新分支。`)) return 'forceDelete'
    return window.confirm('保留原路径，仅在新分支上修改？') ? 'branchAndDelete' : null
  }, [committedItems])

  const handleUngroup = useCallback((target: UngroupTarget) => {
    const pid = target.kind === 'placement' ? target.placementId : target.ownerPlacementId
    const crossBranchStrategy = sharedStrategy(pid)
    if (!crossBranchStrategy) return
    if (target.kind === 'placement') {
      void applyOp(
        { type: 'group.ungroup', ...(crossBranchStrategy === 'requireConfirm' ? {} : { crossBranchStrategy }), placementId: target.placementId },
        { expectedRevision: state.revision },
      ).then((res) => {
        if (res) showToast('已解散组')
      })
      return
    }
    void applyOp(
      {
        type: 'group.ungroup', ...(crossBranchStrategy === 'requireConfirm' ? {} : { crossBranchStrategy }),
        ownerPlacementId: target.ownerPlacementId,
        path: target.path,
      },
      { expectedRevision: state.revision },
    ).then((res) => {
      if (res) showToast('已解散子组')
    })
  }, [applyOp, sharedStrategy, showToast, state.revision])

  const finishTopLevelDeleteResult = useCallback((
    res: {
      readonly removedCount?: number
      readonly skippedPinnedCount?: number
      readonly state: ChatFlowContextOsProps['state']
    },
    meta: {
      readonly toastKind: 'single' | 'batch'
      readonly totalCount: number
      readonly pinnedCount: number
      readonly strategy: CrossBranchDeleteStrategy
    },
  ) => {
    setState(res.state)
    if (meta.toastKind === 'batch') {
      setSelectedIdentity(null)
    }
    if (meta.strategy === 'branchAndDelete') {
      showToast('已分叉并删除所选内容')
      return
    }
    if (meta.toastKind === 'batch') {
      const removed = res.removedCount ?? Math.max(0, meta.totalCount - meta.pinnedCount)
      const skipped = res.skippedPinnedCount ?? meta.pinnedCount
      if (skipped > 0) {
        showToast(`已删除 ${removed} 项，跳过 ${skipped} 项已钉住片段`)
      } else {
        showToast(`已删除 ${removed} 项`)
      }
    }
  }, [setState, showToast])

  const executeTopLevelDelete = useCallback(async (params: {
    readonly placementIds: readonly string[]
    readonly respectPinned: boolean
    readonly expectedRevision: number
    readonly toastKind: 'single' | 'batch'
    readonly totalCount: number
    readonly pinnedCount: number
  }): Promise<void> => {
    const { placementIds, respectPinned, expectedRevision, toastKind, totalCount, pinnedCount } = params
    if (placementIds.length === 0) return

    setBusy(true)
    setActionError(null)
    try {
      let plan: RemoveRangePlan | null = null
      try {
        plan = await planContextRemove(sessionId, placementIds, { respectPinned })
      } catch (err) {
        if (!(err instanceof ContextOsUnavailableError)
          && !(err instanceof ContextOsApiError && err.status === 404)) throw err
      }

      if (plan !== null) {
        if (plan.crossesBranchPoint) {
          setPendingCrossBranchDelete({
            placementIds,
            respectPinned,
            plan,
            toastKind,
            totalCount,
            pinnedCount,
          })
          return
        }
        const res = await applyContextOp(
          sessionId,
          {
            type: 'placement.removeRange',
            placementIds,
            respectPinned,
            crossBranchStrategy: 'forceDelete',
          },
          { expectedRevision: plan.baseRevision },
        )
        finishTopLevelDeleteResult(res, {
          toastKind,
          totalCount,
          pinnedCount,
          strategy: 'forceDelete',
        })
        return
      }

      // Fallback when plan-remove endpoint is unavailable: send requireConfirm and catch 409 confirm error
      try {
        const res = await applyContextOp(
          sessionId,
          {
            type: 'placement.removeRange',
            placementIds,
            respectPinned,
            crossBranchStrategy: 'requireConfirm',
          },
          { expectedRevision },
        )
        finishTopLevelDeleteResult(res, {
          toastKind,
          totalCount,
          pinnedCount,
          strategy: 'requireConfirm',
        })
      } catch (err) {
        if (err instanceof ContextOsApiError && err.code === 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED') {
          const fallbackPlan: RemoveRangePlan = err.plan ?? {
            baseRevision: expectedRevision,
            placementIds,
            removablePlacementIds: placementIds,
            skippedPinnedPlacementIds: [],
            crossesBranchPoint: true,
            branchPointPlacementIds: [],
            affectedExternalBranches: 1,
          }
          setPendingCrossBranchDelete({
            placementIds,
            respectPinned,
            plan: fallbackPlan,
            toastKind,
            totalCount,
            pinnedCount,
          })
          return
        }
        throw err
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }, [finishTopLevelDeleteResult, sessionId])

  const handleConfirmCrossBranchDelete = useCallback(async (strategy: 'branchAndDelete' | 'forceDelete') => {
    if (!pendingCrossBranchDelete) return
    const target = pendingCrossBranchDelete
    setPendingCrossBranchDelete(null)
    const res = await runMutation(() =>
      applyContextOp(
        sessionId,
        {
          type: 'placement.removeRange',
          placementIds: target.placementIds,
          respectPinned: target.respectPinned,
          crossBranchStrategy: strategy,
        },
        { expectedRevision: target.plan.baseRevision },
      ),
    )
    if (res) {
      finishTopLevelDeleteResult(res, {
        toastKind: target.toastKind,
        totalCount: target.totalCount,
        pinnedCount: target.pinnedCount,
        strategy,
      })
    }
  }, [finishTopLevelDeleteResult, pendingCrossBranchDelete, runMutation, sessionId])

  const handleDecompress = useCallback((group: ChainNodeView, placementId: string, path: readonly ChildStepRef[], dissolve: boolean) => {
    let parent = committedItems.find(item => item.node.placementId === placementId)?.node
    const affected = parent?.affectedBranchCount ?? 1
    const childSlotPath: string[] = []
    for (const step of path) {
      parent = parent?.children?.[step.index]
      if (!parent?.slotId || parent.nodeId !== step.expectedNodeId) return
      childSlotPath.push(parent.slotId)
    }
    if (!parent?.compression || parent.nodeId !== group.nodeId) return
    const crossBranchStrategy = affected <= 1 ? 'requireConfirm'
      : window.confirm(`此组由 ${affected} 条分支共享。是否修改全部分支？取消后可另选新分支。`)
        ? 'forceDecompress' : window.confirm('保留原路径，仅在新分支上修改？') ? 'branchAndDecompress' : null
    if (!crossBranchStrategy) return
    void applyOp({ type: 'group.decompress', placementId, childSlotPath, dissolve, crossBranchStrategy }, { expectedRevision: state.revision })
  }, [applyOp, committedItems, state.revision])

  const handleDeletePlacement = useCallback((pid: string, node: ChainNodeView) => {
    if (deleteSkipsPinned && hasPinnedRecursiveView(node)) {
      showToast('已跳过钉住的片段')
      return
    }
    void executeTopLevelDelete({
      placementIds: [pid],
      respectPinned: deleteSkipsPinned,
      expectedRevision: state.revision,
      toastKind: 'single',
      totalCount: 1,
      pinnedCount: 0,
    })
  }, [executeTopLevelDelete, state.revision, deleteSkipsPinned, showToast])

  const handleDeleteGroupChild = useCallback((
    ownerPlacementId: string,
    path: readonly ChildStepRef[],
    node: ChainNodeView,
  ) => {
    if (deleteSkipsPinned && hasPinnedRecursiveView(node)) {
      showToast('已跳过钉住的片段')
      return
    }
    const strategy = sharedStrategy(ownerPlacementId)
    if (!strategy) return
    void applyOp(
      {
        type: 'group.removeChild',
        ...(strategy === 'requireConfirm' ? {} : { crossBranchStrategy: strategy }),
        ownerPlacementId,
        path,
        respectPinned: deleteSkipsPinned,
      },
      { expectedRevision: state.revision },
    )
  }, [applyOp, sharedStrategy, state.revision, deleteSkipsPinned, showToast])

  // U7: Solidify selection into a top-level group or nested sub-group (Contract 3.2)
  const handleSolidifySelection = useCallback(() => {
    setTempGroupPreview(null)
    if (!activeSelection || !activeSelection.canSolidify) return
    if (activeSelection.scope.kind === 'root') {
      void applyOp(
        {
          type: 'group.create',
          placementIds: activeSelection.placementIds,
          title: '分组',
        },
        { expectedRevision: activeSelection.baseRevision },
      ).then((res) => {
        if (res) {
          setSelectedIdentity(null)
          showToast('已打包为组')
        }
      })
      return
    }
    void applyOp(
      {
        type: 'group.create',
        ownerPlacementId: activeSelection.scope.ownerPlacementId,
        containerPath: activeSelection.scope.containerPath,
        childSteps: activeSelection.childSteps,
        title: '子组',
      },
      { expectedRevision: activeSelection.baseRevision },
    ).then((res) => {
      if (res) {
        setSelectedIdentity(null)
        showToast('已打包为子组')
      }
    })
  }, [activeSelection, applyOp, showToast])

  const handleCopySelection = useCallback(() => {
    if (!activeSelection) return
    void handleCopyNodes(activeSelection.nodes.map((n) => n.nodeId))
  }, [activeSelection, handleCopyNodes])

  const handleTogglePin = useCallback((
    node: ChainNodeView,
  ) => {
    void applyOp({ type: 'node.setPinned', nodeId: node.nodeId, pinned: !node.pinned })
  }, [applyOp])

  const handleTogglePinSelection = useCallback(() => {
    if (!activeSelection) return
    const targetPinned = !activeSelection.allSelectedDirectlyPinned
    const uniqueIds = [...new Set(activeSelection.nodes.map((n) => n.nodeId))]
    if (uniqueIds.length === 0) return
    const ops = uniqueIds.map((nodeId) => ({
      type: 'node.setPinned',
      nodeId,
      pinned: targetPinned,
    }))
    void runMutation(async () => {
      const res = await applyContextOps(sessionId, ops, {
        expectedRevision: activeSelection.baseRevision,
      })
      setState(res.state)
      showToast(targetPinned ? `已钉住 ${uniqueIds.length} 项` : `已取消钉住 ${uniqueIds.length} 项`)
    })
  }, [activeSelection, runMutation, sessionId, setState, showToast])

  const handleClearSelection = useCallback(() => {
    setSelectedIdentity(null)
    setShiftAnchor(null)
    setSeamAnchor(null)
    setTempGroupPreview(null)
  }, [])

  // U7: Batch delete for both root placements and nested container children (Contract 3.2)
  const deleteSelection = useCallback((sel: typeof activeSelection) => {
    setTempGroupPreview(null)
    if (!sel) return
    const totalCount = sel.nodes.length
    const pinnedNodesCount = deleteSkipsPinned ? sel.nodes.filter(hasPinnedRecursiveView).length : 0

    if (sel.placementIds) {
      const placementIds = sel.placementIds
      if (placementIds.length === 0) {
        setActionError('选区没有当前分支中可删除的存活原文，请先刷新上下文')
        return
      }
      if (pinnedNodesCount >= placementIds.length) {
        showToast(`所选 ${placementIds.length} 项均已钉住，已全部跳过`)
        return
      }
      void executeTopLevelDelete({
        placementIds,
        respectPinned: deleteSkipsPinned,
        expectedRevision: sel.baseRevision,
        toastKind: 'batch',
        totalCount: placementIds.length,
        pinnedCount: pinnedNodesCount,
      })
      return
    }

    if (pinnedNodesCount >= totalCount) {
      showToast(`所选 ${totalCount} 项均已钉住，已全部跳过`)
      return
    }

    const strategy = sharedStrategy(sel.scope.ownerPlacementId)
    if (!strategy) return
    void applyOp(
      {
        type: 'group.removeChildren',
        ...(strategy === 'requireConfirm' ? {} : { crossBranchStrategy: strategy }),
        ownerPlacementId: sel.scope.ownerPlacementId,
        containerPath: sel.scope.containerPath,
        childSteps: sel.childSteps,
        respectPinned: deleteSkipsPinned,
      },
      { expectedRevision: sel.baseRevision },
    ).then((res) => {
      if (!res) return
      setSelectedIdentity(null)
      const removed = res.removedCount ?? (totalCount - pinnedNodesCount)
      const skipped = res.skippedPinnedCount ?? pinnedNodesCount
      if (skipped > 0) {
        showToast(`已从组内删除 ${removed} 项，跳过 ${skipped} 项已钉住片段`)
      } else {
        showToast(`已从组内删除 ${removed} 项`)
      }
    })
  }, [sharedStrategy, deleteSkipsPinned, applyOp, executeTopLevelDelete, showToast])

  const handleBatchDeleteSelection = useCallback(() => deleteSelection(activeSelection), [activeSelection, deleteSelection])

  // Scoped seam drag-selection using rAF-throttled latest clientY midpoint lookup, clamped to current scope
  const computeSeamFromClientY = useCallback((scope: SelectionScope, clientY: number): number => {
    const rootEl = rootRef.current
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!rootEl || !nodes || nodes.length === 0) return 0
    const sKey = selectionScopeKey(scope)
    const escapedKey = escapeAttrValue(sKey)
    const stageEl = scope.kind === 'root'
      ? rootEl
      : rootEl.querySelector<HTMLElement>(`[data-scope-stage="${escapedKey}"]`)
    if (!stageEl) return 0
    const els = stageEl.querySelectorAll<HTMLElement>(`[data-scope-key="${escapedKey}"]`)
    for (let i = 0; i < els.length; i += 1) {
      const el = els[i]!
      const rect = el.getBoundingClientRect()
      if (clientY < rect.top + rect.height / 2) {
        const raw = el.dataset['scopeIndex']
        return raw !== undefined ? Number(raw) : i
      }
    }
    return nodes.length
  }, [committedItems])

  const handleSeamDragStart = useCallback((scope: SelectionScope, seamIdx: number, clientY: number, _pointerId: number) => {
    if (!editable || busy) return
    setSelectedIdentity(null)
    setSeamAnchor(null)
    window.getSelection()?.removeAllRanges()
    latestSeamClientYRef.current = clientY
    const next: ScopedSeamDrag = {
      sessionId,
      cursorKey: activeCursorKey,
      baseRevision: state.revision,
      scope,
      scopeKey: selectionScopeKey(scope),
      startSeam: seamIdx,
      currentSeam: seamIdx,
      active: true,
    }
    seamDragRef.current = next
    setSeamDrag(next)
  }, [editable, busy, sessionId, activeCursorKey, state.revision])

  const handleSeamPointerMove = useCallback((_scope: SelectionScope, _seamIdx: number, clientY: number) => {
    if (!seamDragRef.current) return
    latestSeamClientYRef.current = clientY
    if (rafRef.current !== null) return
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null
      const cur = seamDragRef.current
      const latestY = latestSeamClientYRef.current
      if (!cur || latestY === null) return
      const v = contextVersionRef.current
      if (
        cur.sessionId !== v.sessionId
        || cur.cursorKey !== v.cursorKey
        || cur.baseRevision !== v.revision
      ) {
        seamDragRef.current = null
        latestSeamClientYRef.current = null
        setSeamDrag(null)
        return
      }
      const nextSeam = computeSeamFromClientY(cur.scope, latestY)
      if (nextSeam !== cur.currentSeam) {
        const updated = { ...cur, currentSeam: nextSeam }
        seamDragRef.current = updated
        setSeamDrag(updated)
      }
    })
  }, [computeSeamFromClientY])

  const handleSeamPointerEnd = useCallback((_scope: SelectionScope, _seamIdx: number, cancelled: boolean, clientY?: number) => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    const cur = seamDragRef.current
    seamDragRef.current = null
    const finalY = clientY ?? latestSeamClientYRef.current
    latestSeamClientYRef.current = null
    setSeamDrag(null)
    if (!cur || cancelled) return
    const v = contextVersionRef.current
    if (
      cur.sessionId !== v.sessionId
      || cur.cursorKey !== v.cursorKey
      || cur.baseRevision !== v.revision
    ) {
      return
    }
    const nodes = resolveScopeNodes(committedItems, cur.scope)
    if (!nodes || nodes.length === 0) return
    const endSeam = finalY !== null ? computeSeamFromClientY(cur.scope, finalY) : cur.currentSeam
    const lo = Math.min(cur.startSeam, endSeam)
    const hi = Math.max(cur.startSeam, endSeam)
    if (hi > lo) {
      justFinishedDragRef.current = true
      window.setTimeout(() => { justFinishedDragRef.current = false }, 0)
      selectRangeInScope(cur.scope, lo, Math.min(nodes.length - 1, hi - 1))
      setShiftAnchor(buildShiftAnchor(cur.scope, cur.scopeKey, nodes[lo], lo))
      setSeamAnchor(null)
    }
  }, [committedItems, computeSeamFromClientY, selectRangeInScope, buildShiftAnchor])

  const sideRange = useCallback((scope: SelectionScope, seamIdx: number, side: 'above' | 'below') => {
    const length = scope.kind === 'root' ? committedItems.length : resolveScopeNodes(committedItems, scope)?.length
    if (!length) return null
    let start = side === 'above' ? 0 : seamIdx
    const end = side === 'above' ? seamIdx - 1 : length - 1
    if (scope.kind === 'root' && side === 'above') {
      while (start < seamIdx) {
        const kind = committedItems[start]?.node.kind
        if (kind !== 'system' && kind !== 'runtime-context') break
        start++
      }
      if (start === seamIdx) start = 0
    }
    return end < start ? null : { start, end }
  }, [committedItems])

  const deletePreview = useMemo(() => {
    if (!hoveredSeam?.deleteSide || !editable || busy || loading) return null
    const { scope, scopeKey, seamIndex, deleteSide } = hoveredSeam
    const range = sideRange(scope, seamIndex, deleteSide)
    if (!range) return null
    // A group range touching frozen slots or its summary cannot be deleted.
    if (scope.kind !== 'root' && !resolveSelection(rangeIdentity(scope, range.start, range.end) ?? null)) return null
    return { scopeKey, ...range }
  }, [hoveredSeam, editable, busy, loading, sideRange, rangeIdentity, resolveSelection])

  const handleDeleteSide = useCallback((scope: SelectionScope, seamIdx: number, side: 'above' | 'below') => {
    if (!editable || busy || loading) return
    if (scope.kind === 'root' && (side === 'above' ? windowTruncatedAbove : windowTruncatedBelow)) {
      deferSideOpToFullChain(side === 'above' ? 'deleteAbove' : 'deleteBelow', seamIdx)
      return
    }
    const range = sideRange(scope, seamIdx, side)
    if (!range) return
    const selection = resolveSelection(rangeIdentity(scope, range.start, range.end) ?? null)
    if (!selection) {
      showToast('该范围包含无法直接删除的片段')
      return
    }
    deleteSelection(selection)
  }, [editable, busy, loading, sideRange, rangeIdentity, resolveSelection, deleteSelection, showToast, windowTruncatedAbove, windowTruncatedBelow, deferSideOpToFullChain])

  const handleSelectAbove = useCallback((scope: SelectionScope, seamIdx: number) => {
    if (!editable) return
    if (scope.kind === 'root' && windowTruncatedAbove) {
      deferSideOpToFullChain('selectAbove', seamIdx)
      return
    }
    if (seamIdx <= 0) return
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!nodes || nodes.length === 0) return
    const range = sideRange(scope, seamIdx, 'above')
    if (!range) return
    const startIdx = range.start
    selectRangeInScope(scope, startIdx, range.end)
    setShiftAnchor(buildShiftAnchor(scope, selectionScopeKey(scope), nodes[startIdx], startIdx))
    setSeamAnchor(null)
  }, [editable, committedItems, sideRange, selectRangeInScope, buildShiftAnchor, windowTruncatedAbove, deferSideOpToFullChain])

  const handleSelectBelow = useCallback((scope: SelectionScope, seamIdx: number) => {
    if (!editable) return
    if (scope.kind === 'root' && windowTruncatedBelow) {
      deferSideOpToFullChain('selectBelow', seamIdx)
      return
    }
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!nodes || seamIdx >= nodes.length) return
    selectRangeInScope(scope, seamIdx, nodes.length - 1)
    setShiftAnchor(buildShiftAnchor(scope, selectionScopeKey(scope), nodes[seamIdx], seamIdx))
    setSeamAnchor(null)
  }, [editable, committedItems, selectRangeInScope, buildShiftAnchor, windowTruncatedBelow, deferSideOpToFullChain])

  // Run a deferred whole-side action only once the full chain has rendered (never against stale window indexes).
  useEffect(() => {
    const pending = pendingFullSideOp
    if (!pending) return
    if (pending.sessionId !== sessionId || pending.revision !== state.revision) {
      setPendingFullSideOp(null)
      return
    }
    if (windowTruncatedAbove || windowTruncatedBelow) return
    setPendingFullSideOp(null)
    const root: SelectionScope = { kind: 'root' }
    const localSeam = pending.globalSeamIndex - (state.chatWindow?.start ?? 0)
    if (pending.op === 'selectAbove') handleSelectAbove(root, localSeam)
    else if (pending.op === 'selectBelow') handleSelectBelow(root, localSeam)
    else handleDeleteSide(root, localSeam, pending.op === 'deleteAbove' ? 'above' : 'below')
  }, [
    pendingFullSideOp, sessionId, state.revision, state.chatWindow, windowTruncatedAbove, windowTruncatedBelow,
    handleSelectAbove, handleSelectBelow, handleDeleteSide,
  ])

  const resolveShiftAnchorIndex = useCallback((scope: SelectionScope): number | null => {
    const sKey = selectionScopeKey(scope)
    if (
      !shiftAnchor
      || shiftAnchor.scopeKey !== sKey
      || shiftAnchor.sessionId !== sessionId
      || shiftAnchor.cursorKey !== activeCursorKey
      || shiftAnchor.baseRevision !== state.revision
    ) {
      return null
    }
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!nodes || nodes.length === 0) return null
    if ('targetId' in shiftAnchor) {
      const idx = nodes.findIndex((n) => getRootTargetId(n) === shiftAnchor.targetId)
      return idx >= 0 ? idx : null
    }
    // Prepend shifts indexes; resolve the anchor by stable slot or node identity instead.
    if (shiftAnchor.expectedSlotId !== undefined) {
      const bySlot = nodes.findIndex((n) =>
        n.slotId === shiftAnchor.expectedSlotId && n.nodeId === shiftAnchor.expectedNodeId)
      if (bySlot >= 0) return bySlot
    }
    if (nodes[shiftAnchor.index]?.nodeId === shiftAnchor.expectedNodeId) {
      return shiftAnchor.index
    }
    const byNode = nodes.findIndex((n) => n.nodeId === shiftAnchor.expectedNodeId)
    return byNode >= 0 ? byNode : null
  }, [committedItems, shiftAnchor, sessionId, activeCursorKey, state.revision])

  const handleRecordShiftAnchor = useCallback((scope: SelectionScope, idx: number) => {
    const nodes = resolveScopeNodes(committedItems, scope)
    const node = nodes?.[idx]
    if (!node) return
    setShiftAnchor(buildShiftAnchor(scope, selectionScopeKey(scope), node, idx))
    setSeamAnchor(null)
  }, [committedItems, buildShiftAnchor])

  const handleBlockClick = useCallback((scope: SelectionScope, idx: number, e: MouseEvent) => {
    if (!editable || justFinishedDragRef.current) return
    if (isInteractiveTarget(e.target) && !e.shiftKey) return
    const nodes = resolveScopeNodes(committedItems, scope)
    const clickedNode = nodes?.[idx]
    if (!clickedNode) return
    const sKey = selectionScopeKey(scope)

    if (e.shiftKey) {
      e.preventDefault()
      e.stopPropagation()
      window.getSelection()?.removeAllRanges()
      const resolvedAnchor = resolveShiftAnchorIndex(scope)
      const anchor = resolvedAnchor ?? idx
      if (resolvedAnchor === null) {
        setShiftAnchor(buildShiftAnchor(scope, sKey, nodes[anchor] ?? clickedNode, anchor))
      }
      setSeamAnchor(null)
      selectRangeInScope(scope, Math.min(anchor, idx), Math.max(anchor, idx))
      return
    }

    const selText = window.getSelection()?.toString().trim()
    e.stopPropagation()
    if (selText) return
    setShiftAnchor(buildShiftAnchor(scope, sKey, clickedNode, idx))
    setSeamAnchor(null)
    if (selectedIdentity) setSelectedIdentity(null)
  }, [editable, committedItems, resolveShiftAnchorIndex, buildShiftAnchor, selectRangeInScope, selectedIdentity])

  const handleSeamClick = useCallback((seam: ScopedSeamRef, e: MouseEvent<HTMLDivElement>) => {
    if (!editable || justFinishedDragRef.current) return
    const { scope, scopeKey: sKey, seamIndex: seamIdx } = seam
    const nodes = resolveScopeNodes(committedItems, scope)
    if (e.shiftKey && nodes && nodes.length > 0) {
      e.preventDefault()
      window.getSelection()?.removeAllRanges()
      if (seamAnchor && seamAnchor.scopeKey === sKey) {
        const lo = Math.min(seamAnchor.seamIndex, seamIdx)
        const hi = Math.max(seamAnchor.seamIndex, seamIdx)
        if (hi > lo) {
          selectRangeInScope(scope, lo, Math.min(nodes.length - 1, hi - 1))
          setShiftAnchor(buildShiftAnchor(scope, sKey, nodes[lo], lo))
        }
        return
      }
      const anchorIdx = resolveShiftAnchorIndex(scope)
      if (anchorIdx !== null) {
        const lo = Math.min(anchorIdx, seamIdx)
        const hi = Math.max(anchorIdx + 1, seamIdx)
        if (hi > lo) selectRangeInScope(scope, lo, Math.min(nodes.length - 1, hi - 1))
        return
      }
    }
    setSeamAnchor(seam)
    if (selectedIdentity) setSelectedIdentity(null)
  }, [editable, committedItems, seamAnchor, resolveShiftAnchorIndex, selectRangeInScope, buildShiftAnchor, selectedIdentity])

  // Scoped keyboard shortcuts & native paste (works in both root and container scopes)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pendingCrossBranchDelete) { setPendingCrossBranchDelete(null); return }
        if (activeSummarizeTarget) { cancelCompression(); return }
        if (tracesOpen) { setTracesOpen(false); return }
        const latest = Array.from(edits).reverse().find(([, entry]) => entry.before)
        if (latest && !busy) { handleCancelEdit(latest[0]); return }
        if (selectedIdentity) { setSelectedIdentity(null); setShiftAnchor(null); setSeamAnchor(null); return }
      }
      if (isEditableElement(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 'enter' && edits.size && !busy) {
        const latest = Array.from(edits).reverse().find(([, entry]) => entry.before)
        if (latest) {
          e.preventDefault()
          void handleCommitEdit(latest[0], { mode: 'save', triggerRun: false })
          return
        }
      }
      if (key === 'c' && activeSelection) {
        const nativeSel = window.getSelection()?.toString().trim()
        if (nativeSel) return
        e.preventDefault()
        void handleCopyNodes(activeSelection.nodes.map((n) => n.nodeId))
        return
      }
      if (key === 'z' && !e.shiftKey && editable && state.undoRedo.canUndo) {
        e.preventDefault()
        void runMutation(async () => {
          const r = await undoContextOp(sessionId)
          setState(r.state)
          showToast('已撤销')
        })
        return
      }
      if (((key === 'z' && e.shiftKey) || key === 'y') && editable && state.undoRedo.canRedo) {
        e.preventDefault()
        void runMutation(async () => {
          const r = await redoContextOp(sessionId)
          setState(r.state)
          showToast('已重做')
        })
      }
    }

    const onPaste = (e: ClipboardEvent) => {
      if (!editable || isEditableElement(e.target)) return
      const targetSeam = hoveredSeam ?? seamAnchor
      if (targetSeam === null) return

      let pasteTarget: DragMoveTarget | null = null
      if (targetSeam.scope.kind === 'root') {
        const afterId = targetSeam.seamIndex === 0
          ? null
          : findPrevPlacementId(committedItems, targetSeam.seamIndex)
        pasteTarget = { kind: 'topSeam', afterPlacementId: afterId }
      } else if (targetSeam.containerNodeId) {
        pasteTarget = {
          kind: 'groupSeam',
          ownerPlacementId: targetSeam.scope.ownerPlacementId,
          containerNodeId: targetSeam.containerNodeId,
          containerPath: targetSeam.containerPath ?? targetSeam.scope.containerPath,
          targetIndex: targetSeam.seamIndex,
        }
      }
      if (!pasteTarget) return

      const raw = e.clipboardData?.getData('text/plain')
      if (!raw) return
      let blocks: SerializedBlock[] | null
      try {
        blocks = parseContextClipboardText(raw)
      } catch (err) {
        e.preventDefault()
        setActionError(err instanceof Error ? err.message : String(err))
        return
      }
      if (!blocks || blocks.length === 0) return
      e.preventDefault()
      void pasteBlocksAtTarget(pasteTarget, blocks)
    }

    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [
    pendingCrossBranchDelete, activeSummarizeTarget, cancelCompression, tracesOpen,
    edits, busy, selectedIdentity, activeSelection, editable,
    state.undoRedo.canUndo, state.undoRedo.canRedo, hoveredSeam, seamAnchor, committedItems,
    handleCopyNodes, handleCancelEdit, handleCommitEdit,
    runMutation, sessionId, setState, showToast, pasteBlocksAtTarget,
  ])

  const isRootDragActive = seamDrag?.active === true && seamDrag.scopeKey === 'root'
  const windowed = shouldWindowBlocks(committedItems.length)
  const rootDragLo = isRootDragActive ? Math.min(seamDrag.startSeam, seamDrag.currentSeam) : -1
  const rootDragHi = isRootDragActive ? Math.max(seamDrag.startSeam, seamDrag.currentSeam) : -1

  const seatProps = {
    nodeStore, useChatNode, useChatNodeBottom, useChatNodeProcess, usePresentation,
    useStore, actions, renderSlot, t, useGroupAction, deferCollapse,
    cwd, openFile, inspectCall, forkAt, loadImage,
  }

  const selectionLayoutVersion = `${state.revision}:${reconciledItems.length}:${Object.keys(collapsedMap).length}`

  const rootSelection = useMemo(
    () =>
      activeSelection && activeSelection.scope.kind === 'root' && activeSelection.placementIds && activeSelection.targetIds
        ? {
            ...activeSelection,
            placementIds: activeSelection.placementIds,
            targetIds: activeSelection.targetIds,
          }
        : null,
    [activeSelection],
  )

  // Sync top-level selection, unified DraftOverlay, draft guard, and action preview into highlight layer.
  // Depend ONLY on stable setter callbacks (never the controller object) to prevent render loops (P0-1).
  const {
    setSelection,
    setActionPreview,
    setDraftOverlay,
    registerDraftGuard,
    dismissDraftFork,
    requestBranchSwitch,
    registerSelectFlowRange,
  } = highlight

  const editsRef = useRef(edits)
  editsRef.current = edits
  const activeSummarizeTargetRef = useRef(activeSummarizeTarget)
  activeSummarizeTargetRef.current = activeSummarizeTarget

  useEffect(() => {
    registerDraftGuard({
      hasDraft: () => editsRef.current.size > 0 || activeSummarizeTargetRef.current !== null,
      isDirty: () => {
        if (hasEditSessionChanges(editsRef.current)) return true
        if (activeSummarizeTargetRef.current !== null) {
          const snap = compressDraftReaderRef.current?.()
          if (snap && (snap.generating || hasCompressionDraftChanges(snap.current, snap.baseline))) {
            return true
          }
        }
        return false
      },
      clearAllDrafts,
    })
    return () => registerDraftGuard(null)
  }, [registerDraftGuard, clearAllDrafts])

  const draftOverlay = useMemo<DraftOverlayState>(() => {
    const draftUserInsertions: DraftUserInsertion[] = []
    for (const [key, entry] of edits) {
      const ins = entry.target.insertion
      if (!ins || ins.node.kind !== 'user') continue
      if (ins.at.kind === 'topSeam') {
        draftUserInsertions.push({
          id: key,
          kind: 'topSeam',
          afterPlacementId: ins.at.afterPlacementId,
          label: ins.node.title || '新用户消息（草稿）',
        })
      } else if (
        isContainerChainExpanded(committedItems, ins.at.ownerPlacementId, ins.at.containerPath, collapsedMap)
      ) {
        draftUserInsertions.push({
          id: key,
          kind: 'groupSeam',
          ownerPlacementId: ins.at.ownerPlacementId,
          containerPath: ins.at.containerPath,
          targetIndex: ins.at.targetIndex,
          label: ins.node.title || '新用户消息（草稿）',
        })
      }
    }

    let compressionHidden: DraftCompressionHidden | null = null
    if (activeSummarizeTarget && compressionHiddenIndices && compressionHiddenIndices.size > 0) {
      const hiddenPlacementIds = new Set<string>()
      const hiddenOccurrenceKeys = new Set<string>()
      if ('placementIds' in activeSummarizeTarget.selection) {
        const pids = activeSummarizeTarget.selection.placementIds
        for (const selIdx of compressionHiddenIndices) {
          const pid = pids[selIdx]
          if (pid) hiddenPlacementIds.add(pid)
        }
        for (const ci of committedItems) {
          if (ci.node.placementId && hiddenPlacementIds.has(ci.node.placementId)) {
            hiddenOccurrenceKeys.add(ci.occurrenceKey)
          }
        }
      } else {
        const { ownerPlacementId, containerPath, childSteps } = activeSummarizeTarget.selection
        const ownerItem = committedItems.find((ci) => ci.node.placementId === ownerPlacementId)
        if (ownerItem) {
          let prefix = ownerItem.occurrenceKey
          for (const step of containerPath) {
            prefix = `${prefix}/c${step.index}:${step.expectedNodeId}`
          }
          for (const selIdx of compressionHiddenIndices) {
            const step = childSteps[selIdx]
            if (step) {
              hiddenOccurrenceKeys.add(`${prefix}/c${step.index}:${step.expectedNodeId}`)
            }
          }
        }
      }
      if (hiddenPlacementIds.size > 0 || hiddenOccurrenceKeys.size > 0) {
        compressionHidden = { hiddenPlacementIds, hiddenOccurrenceKeys }
      }
    }

    const resolveTopForkAnchor = (pid: string): {
      idx: number
      forkPlacementId: string
      anchorPlacementId: string
    } | null => {
      const idx = committedItems.findIndex((ci) => ci.node.placementId === pid)
      if (idx < 0) return null
      const node = committedItems[idx]!.node
      const prevPid = idx === 0 ? windowStartAfterPlacementId : findPrevPlacementId(committedItems, idx)
      const forkPlacementId = node.siblings?.parentId ?? prevPid ?? '__root__'
      return { idx, forkPlacementId, anchorPlacementId: pid }
    }

    const collectTopTruncatedFrom = (fromCommittedIdx: number): {
      truncatedTopPlacementIds: Set<string>
      truncatedLiveOccurrenceKeys: Set<string>
    } => {
      const truncatedTopPlacementIds = new Set<string>()
      const truncatedLiveOccurrenceKeys = new Set<string>()
      for (let i = Math.max(0, fromCommittedIdx); i < committedItems.length; i += 1) {
        const pid = committedItems[i]?.node.placementId
        if (pid) truncatedTopPlacementIds.add(pid)
      }
      let passedBoundary = fromCommittedIdx <= 0
      for (const item of effectiveReconciledItems) {
        if (item.kind === 'committed') {
          if (item.topIndex >= fromCommittedIdx) passedBoundary = true
        } else if (passedBoundary) {
          truncatedLiveOccurrenceKeys.add(item.occurrenceKey)
        }
      }
      return { truncatedTopPlacementIds, truncatedLiveOccurrenceKeys }
    }

    let forkPreview: DraftForkPreview | null = null
    let truncatePreview: DraftTruncatePreview | null = null

    if (ephemeralIntent?.source === 'edit') {
      const entry = edits.get(ephemeralIntent.editKey)
      if (entry?.before) {
        const { mode } = ephemeralIntent.action
        const willBranch = mode === 'branch' || mode === 'cloneBranch'
        const truncatesTail = mode === 'branch' || mode === 'replaceSubtree'
        const label = mode === 'cloneBranch' ? '复制并分支' : '草稿分支'

        if (entry.target.insertion?.at.kind === 'topSeam') {
          const afterPid = entry.target.insertion.at.afterPlacementId
          const afterIdx = afterPid === null
            ? -1
            : committedItems.findIndex((ci) => ci.node.placementId === afterPid)
          const nextIdx = afterPid === null ? 0 : afterIdx >= 0 ? afterIdx + 1 : committedItems.length
          const nextItem = committedItems[nextIdx]

          if (willBranch) {
            if (nextItem?.node.placementId) {
              const forkPlacementId = nextItem.node.siblings?.parentId ?? afterPid ?? '__root__'
              forkPreview = {
                forkPlacementId,
                anchorPlacementId: nextItem.node.placementId,
                label,
                sourceKind: 'edit',
                editKey: ephemeralIntent.editKey,
                persistent: false,
              }
            } else {
              forkPreview = {
                forkPlacementId: afterPid ?? '__root__',
                afterLast: true,
                label,
                sourceKind: 'edit',
                editKey: ephemeralIntent.editKey,
                persistent: false,
              }
            }
          }
          if (truncatesTail) {
            const { truncatedTopPlacementIds, truncatedLiveOccurrenceKeys } = collectTopTruncatedFrom(nextIdx)
            if (truncatedTopPlacementIds.size > 0 || truncatedLiveOccurrenceKeys.size > 0) {
              truncatePreview = { truncatedTopPlacementIds, truncatedLiveOccurrenceKeys }
            }
          }
        } else if (entry.target.insertion?.at.kind === 'groupSeam') {
          const at = entry.target.insertion.at
          const anchor = resolveTopForkAnchor(at.ownerPlacementId)
          if (anchor) {
            if (willBranch) {
              forkPreview = {
                forkPlacementId: anchor.forkPlacementId,
                anchorPlacementId: anchor.anchorPlacementId,
                label,
                sourceKind: 'edit',
                editKey: ephemeralIntent.editKey,
                persistent: false,
              }
            }
            if (truncatesTail) {
              const { truncatedTopPlacementIds, truncatedLiveOccurrenceKeys } = collectTopTruncatedFrom(anchor.idx + 1)
              truncatePreview = {
                truncatedTopPlacementIds,
                truncatedLiveOccurrenceKeys,
                nestedCut: {
                  ownerPlacementId: at.ownerPlacementId,
                  ancestorSteps: at.containerPath,
                  leafInsertionIndex: at.targetIndex,
                },
              }
            }
          }
        } else {
          const pid = entry.target.ownerPlacementId ?? entry.target.placementId
          const anchor = pid ? resolveTopForkAnchor(pid) : null
          if (anchor && pid) {
            if (willBranch) {
              forkPreview = {
                forkPlacementId: anchor.forkPlacementId,
                anchorPlacementId: anchor.anchorPlacementId,
                label,
                sourceKind: 'edit',
                editKey: ephemeralIntent.editKey,
                persistent: false,
              }
            }
            if (truncatesTail) {
              const { truncatedTopPlacementIds, truncatedLiveOccurrenceKeys } = collectTopTruncatedFrom(anchor.idx + 1)
              const hasNestedPath = Boolean(entry.target.childStepPath?.length)
              if (truncatedTopPlacementIds.size > 0 || truncatedLiveOccurrenceKeys.size > 0 || hasNestedPath) {
                truncatePreview = {
                  truncatedTopPlacementIds,
                  truncatedLiveOccurrenceKeys,
                  ...(hasNestedPath
                    ? {
                        nestedCut: {
                          ownerPlacementId: pid,
                          ancestorSteps: entry.target.childStepPath!,
                        },
                      }
                    : {}),
                }
              }
            }
          }
        }
      }
    }

    if (
      !forkPreview
      && activeSummarizeTarget
      && (compressionBranchImpact?.kind === 'middle' || ephemeralIntent?.source === 'compression')
    ) {
      const anchorPid = 'placementIds' in activeSummarizeTarget.selection
        ? activeSummarizeTarget.selection.placementIds[0]
        : activeSummarizeTarget.selection.ownerPlacementId
      const anchor = anchorPid ? resolveTopForkAnchor(anchorPid) : null
      if (anchor) {
        forkPreview = {
          forkPlacementId: anchor.forkPlacementId,
          anchorPlacementId: anchor.anchorPlacementId,
          label: '分支后压缩',
          sourceKind: 'compression',
          persistent: compressionBranchImpact?.kind === 'middle',
        }
      }
    }

    if (
      draftUserInsertions.length === 0
      && compressionHidden === null
      && forkPreview === null
      && truncatePreview === null
    ) {
      return EMPTY_DRAFT_OVERLAY
    }
    return {
      draftUserInsertions,
      compressionHidden,
      forkPreview,
      truncatePreview,
    }
  }, [
    edits,
    committedItems,
    effectiveReconciledItems,
    collapsedMap,
    activeSummarizeTarget,
    compressionHiddenIndices,
    compressionBranchImpact,
    ephemeralIntent,
    windowStartAfterPlacementId,
  ])

  useEffect(() => {
    setDraftOverlay(draftOverlay)
  }, [setDraftOverlay, draftOverlay])

  const handleFallbackSwitchBranch = useCallback((tipPlacementId: string) => {
    requestBranchSwitch({
      source: 'flow',
      forkPlacementId: '',
      fromIndex: -1,
      toIndex: 0,
      tipPlacementId,
    })
  }, [requestBranchSwitch])

  // Respond to right-rail double-click on a bar: select the matching contiguous top-level range in flow.
  const handleSelectFlowRange = useCallback((target: FlowRangeSelectTarget) => {
    if (!editable || committedItems.length === 0 || activeSummarizeTarget !== null) return
    const occSet = new Set(target.occurrenceKeys)
    const pidSet = new Set(target.placementIds)
    if (occSet.size === 0 && pidSet.size === 0) return

    const rawMatched: number[] = []
    for (let i = 0; i < committedItems.length; i += 1) {
      const ci = committedItems[i]!
      const node = ci.node
      if (!getRootTargetId(node)) continue
      const hit =
        occSet.has(ci.occurrenceKey)
        || (node.placementId !== undefined && pidSet.has(node.placementId))
      if (hit) rawMatched.push(i)
    }
    if (rawMatched.length === 0) return

    // Automatically skip protected system/runtime-context headers when non-system blocks exist in the match
    const nonSystemMatched = rawMatched.filter((i) => {
      const kind = committedItems[i]?.node.kind
      return kind !== 'system' && kind !== 'runtime-context'
    })
    const effectiveMatched = nonSystemMatched.length > 0 ? nonSystemMatched : rawMatched
    const startIdx = effectiveMatched[0]!
    const endIdx = effectiveMatched[effectiveMatched.length - 1]!

    const rootScope: SelectionScope = { kind: 'root' }
    selectRangeInScope(rootScope, startIdx, endIdx)
    setShiftAnchor(buildShiftAnchor(rootScope, 'root', committedItems[startIdx]?.node, startIdx))
    setSeamAnchor(null)

    // Smoothly ensure the start of the selected range is comfortably visible in the scroll viewport
    const startEl = rootRef.current?.querySelector<HTMLElement>(`[data-top-block-index="${startIdx}"]`)
    if (startEl) {
      const scroller = startEl.closest<HTMLElement>('[data-conversation-scroll]')
      const rect = startEl.getBoundingClientRect()
      const viewTop = scroller ? scroller.getBoundingClientRect().top : 0
      const viewBottom = scroller ? scroller.getBoundingClientRect().bottom : window.innerHeight
      const completelyOutside = rect.bottom < viewTop + 24 || rect.top > viewBottom - 24
      const clippedNearEdge = rect.top < viewTop + 44 || rect.top > viewBottom - 72
      if (completelyOutside) {
        startEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      } else if (clippedNearEdge) {
        startEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      }
    }
  }, [
    editable,
    committedItems,
    activeSummarizeTarget,
    selectRangeInScope,
    buildShiftAnchor,
  ])

  useEffect(() => {
    registerSelectFlowRange(handleSelectFlowRange)
    return () => {
      registerSelectFlowRange(null)
    }
  }, [registerSelectFlowRange, handleSelectFlowRange])

  useEffect(() => {
    if (!rootSelection || activeSummarizeTarget !== null) {
      setSelection(null)
      return
    }
    const occKeys = new Set<string>()
    for (let i = rootSelection.start; i <= rootSelection.end; i += 1) {
      const ci = committedItems[i]
      if (!ci) continue
      occKeys.add(ci.occurrenceKey)
    }
    setSelection({
      occurrenceKeys: occKeys,
      placementIds: new Set(rootSelection.placementIds),
    })
  }, [setSelection, rootSelection, committedItems, activeSummarizeTarget])


  useEffect(() => {
    if (tempGroupPreview !== null) {
      setActionPreview({ targetKey: null, inSelection: true, intent: tempGroupPreview })
    } else if (hoverPreview !== null && hoverPreview.intent !== null) {
      setActionPreview({ targetKey: hoverPreview.key, inSelection: false, intent: hoverPreview.intent })
    } else {
      setActionPreview(null)
    }
  }, [setActionPreview, hoverPreview, tempGroupPreview])

  useEffect(() => () => {
    setSelection(null)
    setActionPreview(null)
    setDraftOverlay(EMPTY_DRAFT_OVERLAY)
  }, [setSelection, setActionPreview, setDraftOverlay])

  const openCompression = useCallback(() => {
    if (!activeSelection || activeSummarizeTarget) return
    const { scope, nodes, start } = activeSelection
    const selection = scope.kind === 'root'
      ? { placementIds: nodes.map(node => node.placementId!) }
      : { ownerPlacementId: scope.ownerPlacementId, containerPath: scope.containerPath,
          childSteps: nodes.map((node, i) => ({ index: start + i, expectedNodeId: node.nodeId })) }
    const host = document.createElement('div')
    const scroller = rootRef.current?.closest<HTMLElement>('[data-conversation-scroll]') ?? null
    setSummarizeTarget({
      sessionId,
      cursorKey: activeCursorKey,
      selection,
      baseRevision: state.revision,
      scroller,
      scrollTop: scroller?.scrollTop ?? 0,
      preview: { host, fallback: previewFallback, scopeKey: activeSelection.scopeKey, start, count: nodes.length },
    })
    setSelectedIdentity(null)
  }, [activeSelection, sessionId, activeCursorKey, state.revision, activeSummarizeTarget])

  const draftPreview = useMemo(() => {
    if (!activeSummarizeTarget) return null
    const { selection, preview } = activeSummarizeTarget
    if (!('placementIds' in selection)) {
      return { ...preview, onHiddenSelectionIndicesChange: handleCompressionHiddenChange }
    }
    const ids = selection.placementIds
    if (ids.length === 0) return null
    // Live non-diagnostic rows do not have placement IDs and must never get hidden with an unrelated selection,
    // while diagnostic rows (error / retry / max-tokens, even when dismissed) may sit between selected blocks.
    const start = effectiveReconciledItems.findIndex(row => row.kind === 'committed' && row.node.placementId === ids[0])
    if (start < 0) return null
    const rowSelectionIndices: (number | null)[] = []
    let matched = 0
    let end = start - 1
    for (let i = start; i < effectiveReconciledItems.length && matched < ids.length; i += 1) {
      const row = effectiveReconciledItems[i]!
      if (row.kind === 'committed') {
        if (row.node.placementId !== ids[matched]) return null
        rowSelectionIndices.push(matched)
        matched += 1
        end = i
      } else if (isDiagnosticChatNode(row.chatNode)) {
        rowSelectionIndices.push(null)
      } else {
        return null
      }
    }
    if (matched !== ids.length) return null
    return {
      ...preview,
      start,
      count: end - start + 1,
      rowSelectionIndices,
      onHiddenSelectionIndicesChange: handleCompressionHiddenChange,
    }
  }, [activeSummarizeTarget, effectiveReconciledItems, handleCompressionHiddenChange])
  useLayoutEffect(() => {
    const host = activeSummarizeTarget?.preview.host
    if (host && !host.isConnected) previewFallback.current?.append(host)
  }, [activeSummarizeTarget, draftPreview])
  const previewHost = activeSummarizeTarget?.preview.host
  useLayoutEffect(() => () => { previewHost?.remove() }, [previewHost])


  return (
    <div
      ref={rootRef}
      onBlurCapture={e => {
        const saved = bookmark(e.target)
        if (saved) lastFocus.current = saved
      }}
      className={css.flowRoot}
      data-context-os-flow="true"
      data-context-flow-root="true"
      onClick={(e) => {
        if (justFinishedDragRef.current) return
        if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) return
        if (selectedIdentity || seamAnchor !== null) {
          setSelectedIdentity(null)
          setShiftAnchor(null)
          setSeamAnchor(null)
        }
      }}
    >
      {(error || actionError) && (
        <div className={`${css.statusBanner} ${css.statusBannerError}`} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
          <span>{actionError ?? error}</span>
          <div style={{ display: 'flex', gap: 6 }}>
            {runRetryTarget && (
              <button
                type="button"
                className={`${css.btn} ${css.btnSm}`}
                onClick={() => void startAgentRun('branch', runRetryTarget)}
              >
                重试生成
              </button>
            )}
            <button type="button" className={`${css.btn} ${css.btnSm} ${css.btnGhost}`} onClick={() => { setActionError(null); void refresh(true) }}>
              重试
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className={css.toastAnchor} data-text-interaction-exclude="">
          <div className={css.toast} role="status">{toast}</div>
        </div>
      )}

      {/* Independent stage-level overlay sticky handle for top-level multi-select ranges */}
      {rootSelection && activeSummarizeTarget === null && (
        <TempSelectionStickyRail
          stageRef={rootRef}
          scopeKey="root"
          startIndex={rootSelection.start}
          endIndex={rootSelection.end}
          count={rootSelection.nodes.length}
          deleteSkipsPinned={deleteSkipsPinned}
          pinnedCount={rootSelection.pinnedCount}
          allSelectedDirectlyPinned={rootSelection.allSelectedDirectlyPinned}
          busy={busy}
          layoutVersion={selectionLayoutVersion}
           {...(rootSelection.placementIds.length > 0
            ? {
                onDragStart: (e: DragEvent<HTMLButtonElement>) => {
                  e.dataTransfer.effectAllowed = 'move'
                  e.dataTransfer.setData('text/plain', rootSelection.placementIds.join(','))
                  dragSourceRef.current = {
                    kind: 'placement',
                    placementIds: rootSelection.placementIds,
                    baseRevision: rootSelection.baseRevision,
                  }
                },
              }
            : {})}
          onDragEnd={() => { dragSourceRef.current = null }}
          onHoverIntent={setTempGroupPreview}
          canSolidify={rootSelection.canSolidify}
          onSolidify={handleSolidifySelection}
           onSummarize={openCompression}
          onTogglePin={handleTogglePinSelection}
          onCopy={handleCopySelection}
          onDelete={handleBatchDeleteSelection}
          onClear={handleClearSelection}
        />
      )}

      {/* Strictly ordered top-level reading anchors for ChatViewport.readVisibleTurn() (②) */}
      <div className={css.flowList} data-chat-read-anchors="true">
        <PreviewContext.Provider value={draftPreview?.scopeKey === 'root' ? null : draftPreview}>
        {(() => {
          const hasRootPreview = Boolean(
            draftPreview
            && draftPreview.scopeKey === 'root'
            && draftPreview.start >= 0
            && draftPreview.start + draftPreview.count <= effectiveReconciledItems.length,
          )
          let startLeadingFork: ReactElement | null = null
          const rows = effectiveReconciledItems.map((item, flowIdx): ReactElement[] => {
          if (item.kind === 'live-native') {
            const liveTruncated = Boolean(
              draftOverlay.truncatePreview?.truncatedLiveOccurrenceKeys.has(item.occurrenceKey),
            )
            const readingTurn = turnByOccurrenceKey?.get(item.occurrenceKey)
              ?? turnByOccurrenceKey?.get(item.chatNodeKey)
            if (isDiagnosticChatNode(item.chatNode)) {
              const dismissKey = getDiagnosticDismissKey(item.chatNode)
              if (dismissKey && dismissedDiagnosticKeys.has(dismissKey)) {
                return []
              }
              const kindLabel = item.chatNode.kind === 'model-retry'
                ? '重试提示'
                : item.chatNode.kind === 'turn-max-tokens'
                  ? '截断提示'
                  : '报错提示'
              return [
                <div
                  key={item.occurrenceKey}
                  className={liveTruncated ? css.blockTruncatePreview : undefined}
                  data-truncate-preview={liveTruncated ? 'true' : undefined}
                >
                  <DiagnosticBlockRow
                    occurrenceKey={item.occurrenceKey}
                    dismissKey={dismissKey ?? item.occurrenceKey}
                    kindLabel={kindLabel}
                    onDismiss={handleDismissDiagnostic}
                  >
                    <ChatNodeSeat
                      {...seatProps}
                      nodeKey={item.chatNodeKey}
                      readingTurn={readingTurn}
                      bypassProcessFolding
                    />
                  </DiagnosticBlockRow>
                </div>,
              ]
            }
            const seatEl = (
              <ChatNodeSeat
                {...seatProps}
                key={item.occurrenceKey}
                nodeKey={item.chatNodeKey}
                readingTurn={readingTurn}
                bypassProcessFolding
              />
            )
            return liveTruncated
              ? [
                  <div
                    key={item.occurrenceKey}
                    className={css.blockTruncatePreview}
                    data-truncate-preview="true"
                  >
                    {seatEl}
                  </div>,
                ]
              : [seatEl]
          }

          const idx = item.topIndex
          const inSel = rootSelection !== null && idx >= rootSelection.start && idx <= rootSelection.end
          const selPos = !inSel || !rootSelection
            ? 'none'
            : rootSelection.start === rootSelection.end
              ? 'single'
              : idx === rootSelection.start
                ? 'first'
                : idx === rootSelection.end
                  ? 'last'
                  : 'middle'

          const inDrag = isRootDragActive && idx >= rootDragLo && idx < rootDragHi
          const blockPreview = inSel
            ? tempGroupPreview
            : hoverPreview?.key === item.occurrenceKey
              ? hoverPreview.intent
              : null

          const afterPid = idx === 0 ? windowStartAfterPlacementId : findPrevPlacementId(committedItems, idx)
          const itemKey = item.occurrenceKey

          const topLevelForkId =
            item.node.siblings && item.node.siblings.total > 1
              ? (item.node.siblings.parentId ?? '__root__')
              : null
          const draftForkPreview = draftOverlay.forkPreview
          const matchesExistingFork = Boolean(
            topLevelForkId !== null
            && draftForkPreview
            && (
              draftForkPreview.forkPlacementId === topLevelForkId
              || (item.node.placementId !== undefined && draftForkPreview.anchorPlacementId === item.node.placementId)
            ),
          )
          const matchesSyntheticDraftFork = Boolean(
            topLevelForkId === null
            && draftForkPreview
            && !draftForkPreview.afterLast
            && item.node.placementId !== undefined
            && draftForkPreview.anchorPlacementId === item.node.placementId,
          )
          const isForkTruncated = Boolean(
            item.node.placementId
            && draftOverlay.truncatePreview?.truncatedTopPlacementIds.has(item.node.placementId)
            && !matchesExistingFork
            && !matchesSyntheticDraftFork,
          )
          const rowElements: ReactElement[] = []
          if (topLevelForkId !== null) {
            const forkEl = (
              <InlineBranchRow
                key={`fork:${topLevelForkId}`}
                forkPlacementId={topLevelForkId}
                items={item.node.siblings!.items}
                activeIndex={item.node.siblings!.activeIndex}
                forkTitle={item.node.title}
                disabled={busy || loading}
                draftBranch={
                  matchesExistingFork && draftForkPreview
                    ? { label: draftForkPreview.label, onDismissDraft: dismissDraftFork }
                    : null
                }
                truncatedPreview={isForkTruncated}
                onSelectTip={handleFallbackSwitchBranch}
              />
            )
            if (hasRootPreview && draftPreview && flowIdx === draftPreview.start) {
              startLeadingFork = forkEl
            } else {
              rowElements.push(forkEl)
            }
          } else if (matchesSyntheticDraftFork && draftForkPreview) {
            const syntheticForkEl = (
              <InlineBranchRow
                key={`draft-fork:${draftForkPreview.forkPlacementId}`}
                forkPlacementId={draftForkPreview.forkPlacementId}
                items={[
                  {
                    id: item.node.placementId ?? item.occurrenceKey,
                    nodeId: item.node.nodeId,
                    title: item.node.title || '原分支',
                    tipPlacementId: '',
                  },
                ]}
                activeIndex={0}
                forkTitle={item.node.title}
                disabled={busy || loading}
                draftBranch={{
                  label: draftForkPreview.label,
                  onDismissDraft: dismissDraftFork,
                  ephemeralOverlay: !draftForkPreview.persistent,
                }}
              />
            )
            if (hasRootPreview && draftPreview && flowIdx === draftPreview.start) {
              startLeadingFork = syntheticForkEl
            } else {
              rowElements.push(syntheticForkEl)
            }
          }

          const renderBlock = () => (
            <ContextBlock
              key={itemKey}
              sessionId={sessionId}
              occurrenceKey={itemKey}
              node={item.node}
              topIndex={idx}
              chatTurn={turnByOccurrenceKey?.get(item.occurrenceKey)}
              afterPlacementId={afterPid}
              isLastTop={idx === committedItems.length - 1}
              isLastUser={idx === lastUserTopIndex}
              isLastAssistantInTurn={
                item.node.kind === 'assistant'
                && item.node.origin?.turn !== undefined
                && lastAssistantIdxByTurn.get(item.node.origin.turn) === idx
              }
              editable={editable && !activeSummarizeTarget}
              busy={busy || loading}
              hasClipboard={hasClipboard}
              nodeStore={nodeStore}
              liveNodeIndex={liveNodeIndex}
              renderSlot={renderSlot}
              renderFactorySlot={renderFactorySlot}
              useGroupAction={useGroupAction}
              t={t}
              cwd={cwd}
              openFile={openFile}
              inspectCall={inspectCall}
              forkAt={forkAt}
              loadImage={loadImage}
              collapsedMap={collapsedMap}
              onSetCollapsed={handleSetCollapsed}
              onLoadDetail={loadDetail}
              editKey={rootKey(item.node.placementId ?? itemKey)}
              edits={edits}
              onStartEdit={handleStartEdit}
              onCancelEdit={handleCancelEdit}
              onCommitEdit={handleCommitEdit}
              onHoverEditAction={handleHoverEditAction}
              selectedPosition={selPos}
              dragSelecting={inDrag}
              jumpFlashing={jumpFlashId !== null && item.node.placementId === jumpFlashId}
              previewIntent={blockPreview}
              activeSelection={activeSelectionView}
              hoverPreviewKey={hoverPreview?.key ?? null}
              hoverPreviewIntent={hoverPreview?.intent ?? null}
              selectionLayoutVersion={selectionLayoutVersion}
              hoveredSeam={hoveredSeam}
              seamAnchor={seamAnchor}
              seamDragState={seamDrag}
              onHoverSeam={handleHoverSeam}
              deletePreview={deletePreview}
              onSeamDragStart={handleSeamDragStart}
              onSeamPointerMove={handleSeamPointerMove}
              onSeamPointerEnd={handleSeamPointerEnd}
              onSeamClick={handleSeamClick}
              deleteSkipsPinned={deleteSkipsPinned}
              onDeleteSide={handleDeleteSide}
              onSelectAbove={handleSelectAbove}
              onSelectBelow={handleSelectBelow}
              onPasteAtSeam={(target) => void handlePasteAtSeam(target)}
              onDragSourceStart={(src) => { dragSourceRef.current = src }}
              onDragSourceEnd={() => { dragSourceRef.current = null }}
              canDropAtTarget={canDropAtTarget}
              onDropAtTarget={(target) => void handleDropAtTarget(target)}
              baseRevision={state.revision}
              onBlockClick={handleBlockClick}
              onRecordShiftAnchor={handleRecordShiftAnchor}
              onTogglePin={handleTogglePin}
              onUngroup={handleUngroup}
               onDecompress={handleDecompress}
               onSummarizeSelection={openCompression}
              onCopyNodes={(ids) => void handleCopyNodes(ids)}
              onDeletePlacement={handleDeletePlacement}
              onDeleteGroupChild={handleDeleteGroupChild}
              onHoverBlockPreview={handleHoverBlockPreview}
              onTempGroupPreviewChange={setTempGroupPreview}
              onSolidifySelection={handleSolidifySelection}
              onTogglePinSelection={handleTogglePinSelection}
              onCopySelection={handleCopySelection}
              onBatchDeleteSelection={handleBatchDeleteSelection}
              onClearSelection={handleClearSelection}
            />
          )
          const pid = item.node.placementId
          const editing = pid !== undefined && editingOwners.has(pid)
          const jumping = pid !== undefined && (pid === pendingScrollPlacementId || pid === jumpFlashId)
          const selectionEdge = selPos === 'first' || selPos === 'last' || selPos === 'single'
          rowElements.push(windowed ? (
            <WindowedBlock key={itemKey} node={item.node} occurrenceKey={itemKey} index={idx}
              turn={turnByOccurrenceKey?.get(itemKey)} initial={idx >= committedItems.length - 32}
              retain={editing || jumping || selectionEdge || (!!activeSummarizeTarget && 'ownerPlacementId' in activeSummarizeTarget.selection && pid === activeSummarizeTarget.selection.ownerPlacementId)}>
              {renderBlock}
            </WindowedBlock>
          ) : renderBlock())
          return rowElements
          })
          return previewRows(rows, 'root', draftPreview, startLeadingFork).flat()
        })()}
        </PreviewContext.Provider>

        {state.continuations && !windowTruncatedBelow ? (
          <InlineBranchRow
            forkPlacementId={state.continuations.parentId ?? '__root__'}
            items={state.continuations.items}
            activeIndex={-1}
            disabled={busy || loading}
            draftBranch={
              draftOverlay.forkPreview?.afterLast
                ? { label: draftOverlay.forkPreview.label, onDismissDraft: dismissDraftFork }
                : null
            }
            truncatedPreview={Boolean(draftOverlay.truncatePreview && !draftOverlay.forkPreview?.afterLast)}
            onSelectTip={handleFallbackSwitchBranch}
          />
        ) : draftOverlay.forkPreview?.afterLast ? (
          <InlineBranchRow
            forkPlacementId={draftOverlay.forkPreview.forkPlacementId}
            items={[
              {
                id: '__tail_origin__',
                nodeId: '__tail_origin__',
                title: '当前分支末尾',
                tipPlacementId: '',
              },
            ]}
            activeIndex={0}
            disabled={busy || loading}
            draftBranch={{
              label: draftOverlay.forkPreview.label,
              onDismissDraft: dismissDraftFork,
              ephemeralOverlay: true,
            }}
          />
        ) : null}

        <div ref={previewFallback} style={{ display: 'contents' }} />
        {activeSummarizeTarget && createPortal(
          <InlineCompressEditor sessionId={sessionId} busy={busy} selection={activeSummarizeTarget.selection}
            revision={activeSummarizeTarget.baseRevision} currentRevision={state.revision}
            draftReaderRef={compressDraftReaderRef}
            onPreview={updatePreview}
            onBranchImpactChange={setCompressionBranchImpact}
            onHoverBranchCompress={handleHoverBranchCompress}
            onCancel={cancelCompression}
            onConfirm={async (summaryTitle, summaryText, crossBranchStrategy, expectedRevision) => {
              const res = await applyOp({ type: 'group.compress', ...activeSummarizeTarget.selection, summaryTitle, summaryText, crossBranchStrategy }, { expectedRevision })
              if (res) {
                setSummarizeTarget(null)
                setCompressionHiddenIndices(null)
                setCompressionBranchImpact(null)
                setEphemeralIntent((prev) => (prev?.source === 'compression' ? null : prev))
                compressDraftReaderRef.current = null
              }
            }} />, activeSummarizeTarget.preview.host
        )}
        {/* Shared native pending echoes and running status tail */}
        {pendingInputs.map((item) =>
          isLocalSubmission(item) ? (
            <PendingSubmissionBubble
              key={item.requestId}
              submission={item}
              loadImage={loadImage}
              renderFactorySlot={renderFactorySlot}
              t={t}
            />
          ) : (
            <PendingSteeringBubble
              key={item.id}
              content={item.content}
              loadImage={loadImage}
              renderFactorySlot={renderFactorySlot}
              t={t}
            />
          ),
        )}
        {(branchRunning || holding) && (
          <RunningStatus key="running" startTime={runningStartTime} paused={disconnected} holding={holding} t={t} />
        )}
        {children}
      </div>

      {pendingCrossBranchDelete !== null && (
        <Modal
          open
          tone="warning"
          onClose={() => {
            if (!busy) setPendingCrossBranchDelete(null)
          }}
          closeLabel={t('close')}
          title="跨分支点删除确认"
          description="你正在尝试跨分支点删除内容，这将影响可见范围外的其他分支。"
          footer={(
            <>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => setPendingCrossBranchDelete(null)}
              >
                取消
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void handleConfirmCrossBranchDelete('branchAndDelete')}
              >
                分支后删除
              </Button>
              <Button
                variant="primary"
                className={css.btnDangerPrimary}
                disabled={busy}
                onClick={() => void handleConfirmCrossBranchDelete('forceDelete')}
              >
                我确定
              </Button>
            </>
          )}
        >
          <p className={css.crossBranchDeleteDetail} data-cross-branch-detail="true">
            将涉及 {pendingCrossBranchDelete.plan.branchPointPlacementIds.length} 个分支点、
            {pendingCrossBranchDelete.plan.affectedExternalBranches} 条可见范围外的其他分支
             。
          </p>
        </Modal>
      )}

      {tracesOpen && <RunTraceDrawer sessionId={sessionId} onClose={() => setTracesOpen(false)} />}
    </div>
  )
})
