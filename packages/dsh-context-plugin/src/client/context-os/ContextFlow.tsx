/** Native ContextOS live block flow hosted directly inside ui-chat's ChatView column. */
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactElement,
} from 'react'
import type { PendingSubmission } from '@deepseek-ai/dsh-api-session-controller/client'
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatFlowContextOsProps, ChatFlowSlotProps } from './host-kit.tsx'
import { useHostKit } from './host-kit.tsx'
import {
  applyContextOp,
  applyContextOps,
  ContextOsApiError,
  ContextOsUnavailableError,
  hasContextClipboard,
  insertBlockAtSeam,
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
  applyPayloadToChainNodeView,
  buildGroupDraftFromNode,
} from './BlockEditor.tsx'
import {
  ContextBlock,
  countPinnedRecursiveView,
  hasPinnedRecursiveView,
  makeBlockCollapseKey,
  type ActiveSelectionView,
  type DragMoveSource,
  type DragMoveTarget,
  type EditingTarget,
  type GroupDraftCommitTarget,
  type GroupEditControl,
  type ScopedSeamDrag,
  type ScopedSeamRef,
  type UngroupTarget,
} from './ContextBlock.tsx'
import css from './ContextOS.module.css'
import { useContextHighlight, type FlowRangeSelectTarget } from './highlight.ts'
import { InlineBranchRow } from './InlineBranchRow.tsx'
import { InlineCompressEditor, type InlineCompressForkItem } from './InlineCompressEditor.tsx'
import { getLiveNodeIndexForSnapshot } from './native-adapters.ts'
import { RunTraceDrawer } from './RunTraceDrawer.tsx'
import { selectionScopeKey, TempSelectionStickyRail } from './TempSelectionStickyRail.tsx'
import type {
  BlockEditPayload,
  ChainNodeView,
  ChildStepRef,
  ContextNodeKind,
  CrossBranchDeleteStrategy,
  EditCommitAction,
  GroupDraftNode,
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

function resolveChildAtPath(
  owner: ChainNodeView,
  path: readonly ChildStepRef[],
): ChainNodeView | null {
  if (owner.kind !== 'container' || path.length === 0) return null
  let cur: ChainNodeView = owner
  for (let i = 0; i < path.length; i += 1) {
    const step = path[i]!
    const child = cur.children?.[step.index]
    if (!child || child.nodeId !== step.expectedNodeId) {
      return null
    }
    if (i < path.length - 1 && child.kind !== 'container') {
      return null
    }
    cur = child
  }
  return cur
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

interface ActiveGroupEditSession {
  readonly targetNodeId: string
  readonly ownerPlacementId: string
  /** Path from ownerPlacementId down to the edited container ([] when editing top-level container). */
  readonly containerStepPath: readonly ChildStepRef[]
  readonly insideGroup: boolean
  readonly title: string
  /** Uncommitted child edits staged by nodeId (from 「更多」 or in-group child saves). */
  readonly pendingChildPatches: Readonly<Record<string, BlockEditPayload>>
  /** Uncommitted nested subgroup title edits staged by subgroup nodeId. */
  readonly pendingSubgroupTitles: Readonly<Record<string, string>>
}

type CommittedReconciledItem = Extract<
  ChatFlowContextOsProps['reconciledItems'][number],
  { kind: 'committed' }
>

interface ResolvedActiveGroupTarget {
  readonly ownerItem: CommittedReconciledItem
  readonly containerNode: ChainNodeView
  readonly containerStepPath: readonly ChildStepRef[]
  readonly occurrenceKey: string
}

function findNestedContainerPathByNodeId(
  owner: ChainNodeView,
  targetNodeId: string,
): readonly ChildStepRef[] | null {
  if (owner.kind !== 'container' || !owner.children?.length) return null
  const walk = (
    children: readonly ChainNodeView[],
    prefix: readonly ChildStepRef[],
  ): readonly ChildStepRef[] | null => {
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]!
      if (child.kind !== 'container') continue
      const nextPath: readonly ChildStepRef[] = [...prefix, { index: i, expectedNodeId: child.nodeId }]
      if (child.nodeId === targetNodeId) return nextPath
      if (child.children?.length) {
        const nested = walk(child.children, nextPath)
        if (nested) return nested
      }
    }
    return null
  }
  return walk(owner.children, [])
}

function resolveActiveGroupTarget(
  items: ChatFlowContextOsProps['reconciledItems'],
  session: ActiveGroupEditSession | null,
): ResolvedActiveGroupTarget | null {
  if (!session) return null
  const ownerItem = items.find(
    (it): it is CommittedReconciledItem =>
      it.kind === 'committed' && it.node.placementId === session.ownerPlacementId,
  )
  if (!ownerItem || ownerItem.node.kind !== 'container') return null

  if (!session.insideGroup || session.containerStepPath.length === 0) {
    return {
      ownerItem,
      containerNode: ownerItem.node,
      containerStepPath: [],
      occurrenceKey: ownerItem.occurrenceKey,
    }
  }

  let resolvedPath: readonly ChildStepRef[] | null = null
  let containerNode = resolveChildAtPath(ownerItem.node, session.containerStepPath)
  if (containerNode && containerNode.kind === 'container') {
    resolvedPath = session.containerStepPath
  } else {
    resolvedPath = findNestedContainerPathByNodeId(ownerItem.node, session.targetNodeId)
    containerNode = resolvedPath ? resolveChildAtPath(ownerItem.node, resolvedPath) : null
  }
  if (!resolvedPath || !containerNode || containerNode.kind !== 'container') return null

  const occurrenceKey = [
    ownerItem.occurrenceKey,
    ...resolvedPath.map((s) => `c${s.index}:${s.expectedNodeId}`),
  ].join('/')

  return {
    ownerItem,
    containerNode,
    containerStepPath: resolvedPath,
    occurrenceKey,
  }
}

function getRelativeStepsInActiveGroupEdit(
  resolved: ResolvedActiveGroupTarget | null,
  ownerPlacementId: string | undefined,
  absoluteStepPath: readonly ChildStepRef[] | undefined,
): readonly ChildStepRef[] | null {
  if (!resolved || !ownerPlacementId || ownerPlacementId !== resolved.ownerItem.node.placementId) {
    return null
  }
  const prefix = resolved.containerStepPath
  const path = absoluteStepPath ?? []
  if (path.length < prefix.length) return null
  for (let i = 0; i < prefix.length; i += 1) {
    if (
      path[i]!.index !== prefix[i]!.index
      || path[i]!.expectedNodeId !== prefix[i]!.expectedNodeId
    ) {
      return null
    }
  }
  return path.slice(prefix.length)
}

function applyGroupEditOverlay(
  containerNode: ChainNodeView,
  title: string,
  pendingChildPatches: Readonly<Record<string, BlockEditPayload>>,
  pendingSubgroupTitles: Readonly<Record<string, string>>,
): ChainNodeView {
  const applyChild = (node: ChainNodeView): ChainNodeView => {
    if (node.kind === 'container') {
      const nextChildren = (node.children ?? []).map(applyChild)
      const nextTokens = nextChildren.reduce((sum, c) => sum + c.estimatedTokens, 0)
      const patchedTitle = pendingSubgroupTitles[node.nodeId]
      return {
        ...node,
        ...(patchedTitle !== undefined ? { title: patchedTitle } : {}),
        children: nextChildren,
        estimatedTokens: nextTokens,
      }
    }
    const patch = pendingChildPatches[node.nodeId]
    return patch ? applyPayloadToChainNodeView(node, patch) : node
  }

  const nextChildren = (containerNode.children ?? []).map(applyChild)
  const nextTokens = nextChildren.reduce((sum, c) => sum + c.estimatedTokens, 0)
  return {
    ...containerNode,
    title,
    children: nextChildren,
    estimatedTokens: nextTokens,
  }
}

function replaceContainerAtPath(
  owner: ChainNodeView,
  path: readonly ChildStepRef[],
  replacement: ChainNodeView,
): ChainNodeView {
  if (path.length === 0) return replacement
  if (owner.kind !== 'container' || !owner.children) return owner
  const step = path[0]!
  const target = owner.children[step.index]
  if (!target || target.nodeId !== step.expectedNodeId) return owner
  const updatedChild = path.length === 1
    ? replacement
    : replaceContainerAtPath(target, path.slice(1), replacement)
  if (updatedChild === target) return owner
  const nextChildren = owner.children.map((c, idx) => (idx === step.index ? updatedChild : c))
  const nextTokens = nextChildren.reduce((sum, c) => sum + c.estimatedTokens, 0)
  return {
    ...owner,
    children: nextChildren,
    estimatedTokens: nextTokens,
  }
}

type PendingForceDelete =
  | {
      readonly kind: 'placement'
      readonly placementId: string
      readonly node: ChainNodeView
      readonly baseRevision: number
    }
  | {
      readonly kind: 'groupChild'
      readonly ownerPlacementId: string
      readonly path: readonly ChildStepRef[]
      readonly node: ChainNodeView
      readonly baseRevision: number
    }

interface PendingCrossBranchDelete {
  readonly placementIds: readonly string[]
  readonly respectPinned: boolean
  readonly plan: RemoveRangePlan
  readonly toastKind: 'single' | 'forceSingle' | 'batch'
  readonly totalCount: number
  readonly pinnedCount: number
}

/** Resolve fold sources against the active physical branch and current pin state. */
function resolveRootDeleteSources(
  state: ChatFlowContextOsProps['state'],
  nodes: readonly ChainNodeView[],
): { readonly placementIds: readonly string[]; readonly pinnedCount: number } | { readonly error: string } {
  const graph = state.graph as (NonNullable<ChatFlowContextOsProps['state']['graph']> & {
    readonly folds?: Readonly<Record<string, {
      readonly sources: readonly { readonly placementId: string }[]
      readonly childFoldIds?: readonly string[]
    }>>
    readonly nodes?: Readonly<Record<string, {
      readonly pinned?: boolean
      readonly children?: readonly string[]
    }>>
  }) | undefined
  const selected = new Set<string>()
  const hasFolds = nodes.some((node) => Boolean(node.fold?.foldId ?? node.foldId))
  const activeIds: string[] = []
  if (hasFolds && graph?.activeCursor.kind === 'placement') {
    let id: string | null = graph.activeCursor.placementId
    const visited = new Set<string>()
    while (id && !visited.has(id)) {
      visited.add(id)
      const placement: (typeof graph.placements)[string] | undefined = graph.placements[id]
      if (!placement) break
      if (!placement.omitted) activeIds.push(id)
      id = placement.parentId
    }
    activeIds.reverse()
  }
  const active = new Set(activeIds)
  for (const node of nodes) {
    const foldId = node.fold?.foldId ?? node.foldId
    if (!foldId) {
      if (node.placementId && !node.omitted) selected.add(node.placementId)
      continue
    }
    const sources = new Set<string>()
    const visited = new Set<string>()
    const expand = (id: string): void => {
      if (visited.has(id)) return
      visited.add(id)
      const fold = graph?.folds?.[id]
      for (const source of fold?.sources ?? []) sources.add(source.placementId)
      for (const childId of fold?.childFoldIds ?? []) expand(childId)
    }
    expand(foldId)
    for (const id of node.foldedPlacementIds ?? []) sources.add(id)
    for (const id of node.fold?.childFoldIds ?? []) expand(id)
    const alive = [...sources].filter((id) => active.has(id))
    if (alive.length === 0) return { error: `压缩块“${node.title}”没有当前分支中可删除的存活原文，请先解压清除该空压缩块` }
    for (const id of alive) selected.add(id)
  }
  const placementIds = hasFolds ? activeIds.filter((id) => selected.has(id)) : [...selected]
  const pinned = (nodeId: string, visited = new Set<string>()): boolean => {
    if (visited.has(nodeId)) return false
    visited.add(nodeId)
    const node = graph?.nodes?.[nodeId]
    return Boolean(node?.pinned || node?.children?.some((id) => pinned(id, visited)))
  }
  const pinnedCount = placementIds.filter((id) => {
    const placement = graph?.placements[id]
    if (placement && graph?.nodes) return pinned(placement.nodeId)
    const view = nodes.find((node) => node.placementId === id)
      ?? nodes.flatMap((node) => node.fold?.pinnedChildren ?? []).find((node) => node.placementId === id)
    return view ? hasPinnedRecursiveView(view) : false
  }).length
  return { placementIds, pinnedCount }
}

function getRootTargetId(node: ChainNodeView): string | null {
  if (node.placementId) return node.placementId
  const foldId = node.fold?.foldId ?? node.foldId
  if (foldId) return `fold:${foldId}`
  return null
}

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
      readonly index: number
    }

export interface ContextFlowProps extends ChatFlowSlotProps {
  readonly contextOs: ChatFlowContextOsProps
}

function extractCursorIdFromState(state: ChatFlowContextOsProps['state']): string {
  const cur = state.graph?.activeCursor
  if (cur?.kind === 'placement') return `placement:${cur.placementId}`
  if (cur?.kind === 'slice') return `slice:${cur.sliceId}`
  return 'empty'
}

export const ContextFlow = memo(function ContextFlow(props: ContextFlowProps): ReactElement {
  const { ChatNodeSeat, PendingSteeringBubble, PendingSubmissionBubble, RunningStatus } = useHostKit().components
  const {
    contextOs, pendingInputs, deferCollapse,
    useSession, useChat, useChatNode, useChatNodeBottom, useChatNodeProcess, usePresentation, useConnectionState,
    useStore, actions, renderSlot, renderFactorySlot, t, useGroupAction,
    cwd, openFile, inspectCall, forkAt, loadImage,
  } = props

  const {
    sessionId, state, reconciledItems, turnByOccurrenceKey, error, loading,
    setState, refresh, pendingScrollPlacementId, clearPendingScroll,
    registerFloatingActions, onFloatingBusyChange,
  } = contextOs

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
  const rootRef = useRef<HTMLDivElement | null>(null)
  const highlight = useContextHighlight()

  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [runRetryTarget, setRunRetryTarget] = useState<{ expectedCursorId?: string; expectedRevision?: number } | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [tracesOpen, setTracesOpen] = useState(false)
  const [collapsedMap, setCollapsedMap] = useState<Record<string, boolean>>({})
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null)
  const [activeGroupEdit, setActiveGroupEdit] = useState<ActiveGroupEditSession | null>(null)
  const [inlineEditingSubgroupKey, setInlineEditingSubgroupKey] = useState<string | null>(null)
  const [selectedIdentity, setSelectedIdentity] = useState<SelectedIdentity | null>(null)
  const [shiftAnchor, setShiftAnchor] = useState<ShiftAnchorState | null>(null)
  const [seamAnchor, setSeamAnchor] = useState<ScopedSeamRef | null>(null)
  const [hoveredSeam, setHoveredSeam] = useState<ScopedSeamRef | null>(null)
  const [hoverPreview, setHoverPreview] = useState<{ key: string; intent: HoverPreviewIntent } | null>(null)
  const [tempGroupPreview, setTempGroupPreview] = useState<HoverPreviewIntent>(null)
  const [summarizeTarget, setSummarizeTarget] = useState<{
    readonly placementIds: readonly string[]
    readonly foldIds?: readonly string[]
    readonly targetIds?: readonly string[]
    readonly pinnedCount: number
    readonly baseRevision: number
  } | null>(null)
  const [pendingForceDelete, setPendingForceDelete] = useState<PendingForceDelete | null>(null)
  const [pendingCrossBranchDelete, setPendingCrossBranchDelete] = useState<PendingCrossBranchDelete | null>(null)
  const [hasClipboard, setHasClipboard] = useState<boolean>(() => hasContextClipboard())
  const [jumpFlashId, setJumpFlashId] = useState<string | null>(null)
  const [seamDrag, setSeamDrag] = useState<ScopedSeamDrag | null>(null)

  const activeGroupEditRef = useRef<ActiveGroupEditSession | null>(null)
  activeGroupEditRef.current = activeGroupEdit
  const editingTargetRef = useRef<EditingTarget | null>(null)
  editingTargetRef.current = editingTarget
  const groupChildLivePayloadGetterRef = useRef<(() => BlockEditPayload) | null>(null)

  const dragSourceRef = useRef<DragMoveSource | null>(null)
  const seamDragRef = useRef<ScopedSeamDrag | null>(null)
  const latestSeamClientYRef = useRef<number | null>(null)
  const rafRef = useRef<number | null>(null)
  const justFinishedDragRef = useRef(false)
  const toastTimerRef = useRef<number | null>(null)

  const resolvedActiveGroup = useMemo(
    () => resolveActiveGroupTarget(reconciledItems, activeGroupEdit),
    [reconciledItems, activeGroupEdit],
  )
  const resolvedActiveGroupRef = useRef<ResolvedActiveGroupTarget | null>(null)
  resolvedActiveGroupRef.current = resolvedActiveGroup

  const effectiveReconciledItems = useMemo(() => {
    if (!activeGroupEdit || !resolvedActiveGroup) return reconciledItems
    const overlaidContainer = applyGroupEditOverlay(
      resolvedActiveGroup.containerNode,
      activeGroupEdit.title,
      activeGroupEdit.pendingChildPatches,
      activeGroupEdit.pendingSubgroupTitles,
    )
    return reconciledItems.map((item) => {
      if (item.kind !== 'committed') return item
      if (item.node.placementId !== resolvedActiveGroup.ownerItem.node.placementId) return item
      const nextNode = replaceContainerAtPath(
        item.node,
        resolvedActiveGroup.containerStepPath,
        overlaidContainer,
      )
      return nextNode === item.node ? item : { ...item, node: nextNode }
    })
  }, [reconciledItems, activeGroupEdit, resolvedActiveGroup])

  const committedItems = useMemo(
    () => effectiveReconciledItems.filter((it): it is Extract<typeof it, { kind: 'committed' }> => it.kind === 'committed'),
    [effectiveReconciledItems],
  )

  const updateActiveGroupEdit = useCallback((next: ActiveGroupEditSession | null) => {
    activeGroupEditRef.current = next
    setActiveGroupEdit(next)
  }, [])

  // Auto-close group edit frame if the edited group itself is deleted, ungrouped, or folded away.
  useEffect(() => {
    if (activeGroupEdit && !resolvedActiveGroup) {
      updateActiveGroupEdit(null)
      setInlineEditingSubgroupKey(null)
      groupChildLivePayloadGetterRef.current = null
    }
  }, [activeGroupEdit, resolvedActiveGroup, updateActiveGroupEdit])

  const flushOpenGroupChildEdit = useCallback((): ActiveGroupEditSession | null => {
    const session = activeGroupEditRef.current
    const resolved = resolvedActiveGroupRef.current
    const curEdit = editingTargetRef.current
    const getter = groupChildLivePayloadGetterRef.current
    if (!session || !resolved || !curEdit || !getter) return session
    const rel = getRelativeStepsInActiveGroupEdit(resolved, curEdit.ownerPlacementId, curEdit.childStepPath)
    if (!rel || rel.length === 0) return session
    const latestPayload = getter()
    const nextSession: ActiveGroupEditSession = {
      ...session,
      pendingChildPatches: {
        ...session.pendingChildPatches,
        [curEdit.nodeId]: latestPayload,
      },
    }
    updateActiveGroupEdit(nextSession)
    return nextSession
  }, [updateActiveGroupEdit])

  useEffect(() => {
    updateActiveGroupEdit(null)
    setEditingTarget(null)
    setInlineEditingSubgroupKey(null)
    groupChildLivePayloadGetterRef.current = null
  }, [sessionId, updateActiveGroupEdit])

  const activeCursorKey = extractCursorIdFromState(state)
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

  const selectRangeInScope = useCallback(
    (scope: SelectionScope, startIdx: number, endIdx: number) => {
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
        setSelectedIdentity({
          sessionId,
          cursorKey: activeCursorKey,
          baseRevision: state.revision,
          scope: { kind: 'root' },
          scopeKey: 'root',
          targetIds: ids,
        })
      } else {
        const childSteps: ChildStepRef[] = []
        for (let i = lo; i <= hi; i += 1) {
          const child = nodes[i]
          if (child) childSteps.push({ index: i, expectedNodeId: child.nodeId })
        }
        if (childSteps.length === 0) return
        setSelectedIdentity({
          sessionId,
          cursorKey: activeCursorKey,
          baseRevision: state.revision,
          scope,
          scopeKey: selectionScopeKey(scope),
          childSteps,
        })
      }
    },
    [committedItems, sessionId, activeCursorKey, state.revision],
  )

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
        el.scrollIntoView({ behavior: 'smooth', block: 'center' })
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

  const activeSelection = useMemo(() => {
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
      const foldIds = nodes
        .map((n) => n.fold?.foldId ?? n.foldId)
        .filter((id): id is string => Boolean(id))
      const pinnedCount = nodes.reduce((acc, n) => acc + countPinnedRecursiveView(n), 0)
      const allSelectedDirectlyPinned = nodes.length > 0 && nodes.every((n) => n.pinned)
      const canSolidify = foldIds.length === 0 && !(nodes.length === 1 && nodes[0]?.kind === 'container')
      return {
        scope: selectedIdentity.scope,
        scopeKey: 'root' as const,
        start,
        end,
        nodes,
        targetIds,
        placementIds,
        foldIds,
        pinnedCount,
        allSelectedDirectlyPinned,
        canSolidify,
        baseRevision: selectedIdentity.baseRevision,
      }
    }

    const scopeNodes = resolveScopeNodes(committedItems, selectedIdentity.scope)
    if (!scopeNodes || scopeNodes.length === 0) return null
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
  }, [selectedIdentity, committedItems, sessionId, activeCursorKey, state.revision])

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

  const applyOp = useCallback(
    async (op: Record<string, unknown>, options?: { readonly expectedRevision?: number }) => {
      const res = await runMutation(() => applyContextOp(sessionId, op, options))
      if (res) setState(res.state)
      return res
    },
    [runMutation, sessionId, setState],
  )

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
  }, [applyOp, showToast])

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

  const handleInsertAtSeam = useCallback(async (target: DragMoveTarget, kind: ContextNodeKind) => {
    const defaultTitle =
      kind === 'user'
        ? '用户消息'
        : kind === 'assistant'
          ? '助手消息'
          : kind === 'reasoning'
            ? '思考过程'
            : kind === 'tool-pair'
              ? '工具调用'
              : kind === 'context'
                ? '上下文注入'
                : kind === 'file-ref'
                  ? '文件引用'
                  : kind === 'tool-exchange'
                    ? '工具交互'
                    : kind
    const kindDefaults = {
      ...(kind === 'context' ? { messageRole: 'user' as const } : {}),
      ...(kind === 'file-ref' ? { fileRef: { path: '', mode: 'snapshot' as const } } : {}),
    }
    const res = await runMutation(() =>
      insertBlockAtSeam(
        sessionId,
        target.kind === 'topSeam'
          ? {
              afterPlacementId: target.afterPlacementId,
              kind,
              title: defaultTitle,
              text: '',
              keepTail: true,
              ...kindDefaults,
            }
          : {
              targetContainerId: target.containerNodeId,
              containerPath: target.containerPath,
              targetIndex: target.targetIndex,
              ownerPlacementId: target.ownerPlacementId,
              kind,
              title: defaultTitle,
              text: '',
              ...kindDefaults,
            },
      ),
    )
    if (!res) return
    setState(res.state)
    const createdSteps: readonly ChildStepRef[] | undefined = target.kind === 'groupSeam'
      ? [...target.containerPath, { index: target.targetIndex, expectedNodeId: res.nodeId }]
      : undefined
    const createdCollapseKey = target.kind === 'topSeam'
      ? `pl:${res.placementId ?? res.nodeId}`
      : `grp:${target.ownerPlacementId}/${createdSteps!.map((step) => `${step.index}:${step.expectedNodeId}`).join('/')}`
    setCollapsedMap((prev) => ({ ...prev, [createdCollapseKey]: false }))
    setEditingTarget({
      nodeId: res.nodeId,
      placementId: target.kind === 'topSeam' ? res.placementId : undefined,
      ownerPlacementId: target.kind === 'groupSeam' ? target.ownerPlacementId : res.placementId,
      childStepPath: createdSteps,
      baseRevision: res.state.revision,
    })
  }, [runMutation, sessionId, setState])

  const canDropAtTarget = useCallback((target: DragMoveTarget): boolean => {
    const src = dragSourceRef.current
    if (!src || !editable) return false
    if (src.kind === 'placement' && src.placementIds.length > 1 && target.kind === 'groupSeam') {
      return false
    }
    return true
  }, [editable])

  const handleDropAtTarget = useCallback(async (target: DragMoveTarget) => {
    const src = dragSourceRef.current
    dragSourceRef.current = null
    if (!src || !editable) return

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
  }, [applyOp, editable, showToast])

  const handleStartEdit = useCallback((target: EditingTarget) => {
    const currentSession = activeGroupEditRef.current
    const currentResolved = resolvedActiveGroupRef.current

    if (target.isGroup) {
      // Editing a nested sub-group inside the already-active group edit frame -> inline rename its title.
      if (currentSession && currentResolved && target.ownerPlacementId && target.childStepPath?.length) {
        const rel = getRelativeStepsInActiveGroupEdit(
          currentResolved,
          target.ownerPlacementId,
          target.childStepPath,
        )
        if (rel !== null && rel.length > 0) {
          flushOpenGroupChildEdit()
          setEditingTarget(null)
          const subCollapseKey = `grp:${target.ownerPlacementId}/${target.childStepPath.map((s) => `${s.index}:${s.expectedNodeId}`).join('/')}`
          setCollapsedMap((prev) => ({ ...prev, [subCollapseKey]: false }))
          setInlineEditingSubgroupKey(target.occurrenceKey ?? null)
          return
        }
      }

      // Opening a fresh in-place group edit overlay (top-level or nested sub-group)
      const ownerPid = target.ownerPlacementId ?? target.placementId
      if (!ownerPid) return
      const ownerItem = committedItems.find((it) => it.node.placementId === ownerPid)
      if (!ownerItem || ownerItem.node.kind !== 'container') return

      const isNested = Boolean(target.childStepPath && target.childStepPath.length > 0)
      const stepPath: readonly ChildStepRef[] = isNested ? target.childStepPath! : []
      const sourceNode = isNested ? resolveChildAtPath(ownerItem.node, stepPath) : ownerItem.node
      if (!sourceNode || sourceNode.kind !== 'container') return

      const collapseKey = makeBlockCollapseKey(sourceNode, isNested, ownerPid, isNested ? stepPath : undefined)
      setCollapsedMap((prev) => ({ ...prev, [collapseKey]: false }))
      setEditingTarget(null)
      setSelectedIdentity(null)
      setShiftAnchor(null)
      setSeamAnchor(null)
      setInlineEditingSubgroupKey(null)
      groupChildLivePayloadGetterRef.current = null
      updateActiveGroupEdit({
        targetNodeId: sourceNode.nodeId,
        ownerPlacementId: ownerPid,
        containerStepPath: stepPath,
        insideGroup: isNested,
        title: sourceNode.title,
        pendingChildPatches: {},
        pendingSubgroupTitles: {},
      })
      return
    }

    // Single block edit (may be inside the active group edit frame or outside)
    if (currentSession && currentResolved) {
      const rel = getRelativeStepsInActiveGroupEdit(
        currentResolved,
        target.ownerPlacementId,
        target.childStepPath,
      )
      if (rel !== null && rel.length > 0) {
        flushOpenGroupChildEdit()
        setInlineEditingSubgroupKey(null)
        setEditingTarget(target)
        return
      }
    }
    setEditingTarget(target)
  }, [committedItems, flushOpenGroupChildEdit, updateActiveGroupEdit])

  const handleCommitSingleEdit = useCallback(async (
    node: ChainNodeView,
    target: EditingTarget,
    action: EditCommitAction,
    payload: BlockEditPayload,
  ) => {
    const currentSession = activeGroupEditRef.current
    const currentResolved = resolvedActiveGroupRef.current
    if (currentSession && currentResolved && target.ownerPlacementId && target.childStepPath?.length) {
      const rel = getRelativeStepsInActiveGroupEdit(
        currentResolved,
        target.ownerPlacementId,
        target.childStepPath,
      )
      if (rel !== null && rel.length > 0) {
        updateActiveGroupEdit({
          ...currentSession,
          pendingChildPatches: {
            ...currentSession.pendingChildPatches,
            [node.nodeId]: payload,
          },
        })
        setEditingTarget(null)
        return
      }
    }

    if (!target.placementId) {
      const res = await applyOp(
        {
          type: 'node.edit',
          nodeId: node.nodeId,
          ...(target.ownerPlacementId ? { ownerPlacementId: target.ownerPlacementId } : {}),
          ...(target.childPath?.length ? { childPath: target.childPath } : {}),
          title: payload.title,
          ...(payload.text !== undefined ? { text: payload.text } : {}),
          ...(payload.reasoning !== undefined ? { reasoning: payload.reasoning } : {}),
          ...(payload.managed !== undefined ? { managed: payload.managed } : {}),
          ...(payload.fileRef !== undefined ? { fileRef: payload.fileRef } : {}),
          ...(payload.stepId !== undefined ? { stepId: payload.stepId } : {}),
          ...(payload.toolPair !== undefined ? { toolPair: payload.toolPair } : {}),
          ...(payload.toolExchange !== undefined ? { toolExchange: payload.toolExchange } : {}),
          ...(payload.messageRole !== undefined ? { messageRole: payload.messageRole } : {}),
        },
        { expectedRevision: target.baseRevision },
      )
      if (res) setEditingTarget(null)
      return
    }

    const res = await applyOp(
      {
        type: 'placement.editAction',
        placementId: target.placementId,
        mode: action.mode,
        title: payload.title,
        ...(payload.text !== undefined ? { text: payload.text } : {}),
        ...(payload.reasoning !== undefined ? { reasoning: payload.reasoning } : {}),
        ...(payload.managed !== undefined ? { managed: payload.managed } : {}),
        ...(payload.fileRef !== undefined ? { fileRef: payload.fileRef } : {}),
        ...(payload.stepId !== undefined ? { stepId: payload.stepId } : {}),
        ...(payload.toolPair !== undefined ? { toolPair: payload.toolPair } : {}),
        ...(payload.toolExchange !== undefined ? { toolExchange: payload.toolExchange } : {}),
        ...(payload.messageRole !== undefined ? { messageRole: payload.messageRole } : {}),
      },
      { expectedRevision: target.baseRevision },
    )
    if (!res) return
    setEditingTarget(null)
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
  }, [applyOp, showToast, startAgentRun, updateActiveGroupEdit])

  // U1 / U14: Top-level & nested sub-group draft commit (Contract 3.2)
  const handleCommitGroupDraft = useCallback(async (
    target: GroupDraftCommitTarget,
    action: EditCommitAction,
    draft: GroupDraftNode,
  ): Promise<boolean> => {
    if (target.kind === 'groupChild') {
      const res = await applyOp(
        {
          type: 'group.commitDraft',
          ownerPlacementId: target.ownerPlacementId,
          path: target.path,
          mode: 'save',
          draft,
        },
        { expectedRevision: target.baseRevision },
      )
      if (res) {
        setEditingTarget(null)
        showToast('已保存子组修改')
        return true
      }
      return false
    }

    const res = await applyOp(
      {
        type: 'group.commitDraft',
        placementId: target.placementId,
        mode: action.mode,
        draft,
      },
      { expectedRevision: target.baseRevision },
    )
    if (!res) return false
    setEditingTarget(null)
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
    return true
  }, [applyOp, showToast, startAgentRun])

  const handleChangeActiveGroupTitle = useCallback((nextTitle: string) => {
    const session = activeGroupEditRef.current
    if (!session) return
    updateActiveGroupEdit({
      ...session,
      title: nextTitle,
    })
  }, [updateActiveGroupEdit])

  const handleChangeSubgroupTitle = useCallback((subgroupNodeId: string, nextTitle: string) => {
    const session = activeGroupEditRef.current
    if (!session) return
    updateActiveGroupEdit({
      ...session,
      pendingSubgroupTitles: {
        ...session.pendingSubgroupTitles,
        [subgroupNodeId]: nextTitle,
      },
    })
  }, [updateActiveGroupEdit])

  const handleCancelGroupEdit = useCallback(() => {
    const resolved = resolvedActiveGroupRef.current
    const curEdit = editingTargetRef.current
    if (
      resolved
      && curEdit
      && getRelativeStepsInActiveGroupEdit(resolved, curEdit.ownerPlacementId, curEdit.childStepPath) !== null
    ) {
      setEditingTarget(null)
    }
    groupChildLivePayloadGetterRef.current = null
    setInlineEditingSubgroupKey(null)
    updateActiveGroupEdit(null)
  }, [updateActiveGroupEdit])

  const handleCommitActiveGroupEdit = useCallback(async (action: EditCommitAction) => {
    const latestSession = flushOpenGroupChildEdit()
    const latestResolved = resolvedActiveGroupRef.current
    if (!latestSession || !latestResolved) return
    const overlaid = applyGroupEditOverlay(
      latestResolved.containerNode,
      latestSession.title,
      latestSession.pendingChildPatches,
      latestSession.pendingSubgroupTitles,
    )
    const draft = buildGroupDraftFromNode(overlaid)
    const commitTarget: GroupDraftCommitTarget = latestSession.insideGroup
      ? {
          kind: 'groupChild',
          ownerPlacementId: latestResolved.ownerItem.node.placementId!,
          path: latestResolved.containerStepPath,
          baseRevision: state.revision,
        }
      : {
          kind: 'placement',
          placementId: latestResolved.ownerItem.node.placementId!,
          baseRevision: state.revision,
        }
    const effectiveAction: EditCommitAction = latestSession.insideGroup
      ? { mode: 'save', triggerRun: false }
      : action
    const committed = await handleCommitGroupDraft(commitTarget, effectiveAction, draft)
    if (committed) {
      groupChildLivePayloadGetterRef.current = null
      setInlineEditingSubgroupKey(null)
      updateActiveGroupEdit(null)
    }
  }, [flushOpenGroupChildEdit, handleCommitGroupDraft, state.revision, updateActiveGroupEdit])

  const handleExpandChildToTopGroup = useCallback((
    ownerPlacementId: string,
    childStepPath: readonly ChildStepRef[],
    payload: BlockEditPayload,
    baseRevision: number,
  ) => {
    if (baseRevision !== state.revision) {
      showToast(t('contextOs.expandGroupStale'))
      return
    }
    const ownerItem = committedItems.find((it) => it.node.placementId === ownerPlacementId)
    if (!ownerItem || ownerItem.node.kind !== 'container') {
      showToast(t('contextOs.expandGroupStale'))
      return
    }
    const matchedChild = resolveChildAtPath(ownerItem.node, childStepPath)
    if (!matchedChild) {
      showToast(t('contextOs.expandGroupStale'))
      return
    }

    // Ensure the top-level group and every intermediate nested sub-group along childStepPath are expanded.
    const keysToExpand: string[] = [makeBlockCollapseKey(ownerItem.node, false)]
    for (let depth = 0; depth < childStepPath.length - 1; depth += 1) {
      const prefix = childStepPath.slice(0, depth + 1)
      const ancestor = resolveChildAtPath(ownerItem.node, prefix)
      if (ancestor) {
        keysToExpand.push(makeBlockCollapseKey(ancestor, true, ownerPlacementId, prefix))
      }
    }
    setCollapsedMap((prev) => {
      const next = { ...prev }
      for (const k of keysToExpand) next[k] = false
      return next
    })
    setEditingTarget(null)
    setSelectedIdentity(null)
    setShiftAnchor(null)
    setSeamAnchor(null)
    setInlineEditingSubgroupKey(null)
    groupChildLivePayloadGetterRef.current = null
    updateActiveGroupEdit({
      targetNodeId: ownerItem.node.nodeId,
      ownerPlacementId: ownerItem.node.placementId!,
      containerStepPath: [],
      insideGroup: false,
      title: ownerItem.node.title,
      pendingChildPatches: {
        [matchedChild.nodeId]: payload,
      },
      pendingSubgroupTitles: {},
    })
  }, [committedItems, showToast, state.revision, t, updateActiveGroupEdit])

  // U7: Top-level & nested sub-group ungroup (Contract 3.2)
  const handleUngroup = useCallback((target: UngroupTarget) => {
    if (target.kind === 'placement') {
      void applyOp(
        { type: 'group.ungroup', placementId: target.placementId },
        { expectedRevision: state.revision },
      ).then((res) => {
        if (res) showToast('已解散组')
      })
      return
    }
    void applyOp(
      {
        type: 'group.ungroup',
        ownerPlacementId: target.ownerPlacementId,
        path: target.path,
      },
      { expectedRevision: state.revision },
    ).then((res) => {
      if (res) showToast('已解散子组')
    })
  }, [applyOp, showToast, state.revision])

  const finishTopLevelDeleteResult = useCallback((
    res: {
      readonly removedCount?: number
      readonly skippedPinnedCount?: number
      readonly state: ChatFlowContextOsProps['state']
    },
    meta: {
      readonly toastKind: 'single' | 'forceSingle' | 'batch'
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
      showToast('已分叉并删除所选内容（原分支已保留）')
      return
    }
    if (meta.toastKind === 'forceSingle') {
      showToast('已删除受保护片段')
      return
    }
    if (meta.toastKind === 'batch') {
      const removed = res.removedCount ?? Math.max(0, meta.totalCount - meta.pinnedCount)
      const skipped = res.skippedPinnedCount ?? meta.pinnedCount
      if (skipped > 0) {
        showToast(`已删除 ${removed} 项，跳过 ${skipped} 项已钉住保护片段`)
      } else {
        showToast(`已删除 ${removed} 项`)
      }
    }
  }, [setState, showToast])

  const executeTopLevelDelete = useCallback(async (params: {
    readonly placementIds: readonly string[]
    readonly respectPinned: boolean
    readonly expectedRevision: number
    readonly toastKind: 'single' | 'forceSingle' | 'batch'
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
            affectedFoldIds: [],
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

  const handleUnfoldFold = useCallback(async (foldId: string) => {
    const res = await applyOp(
      { type: 'range.unfold', foldId },
      { expectedRevision: state.revision },
    )
    if (!res) return
    const restored = res.restoredCount ?? 0
    const missing = res.missingSourceCount ?? 0
    if (missing > 0) {
      showToast(`已恢复 ${restored} 项（另有 ${missing} 项已被删除）`)
    } else {
      showToast(`已解压恢复 ${restored} 项`)
    }
  }, [applyOp, showToast, state.revision])

  const handleDeletePlacement = useCallback((pid: string, node: ChainNodeView) => {
    if (hasPinnedRecursiveView(node)) {
      setPendingForceDelete({
        kind: 'placement',
        placementId: pid,
        node,
        baseRevision: state.revision,
      })
      return
    }
    void executeTopLevelDelete({
      placementIds: [pid],
      respectPinned: true,
      expectedRevision: state.revision,
      toastKind: 'single',
      totalCount: 1,
      pinnedCount: 0,
    })
  }, [executeTopLevelDelete, state.revision])

  const handleDeleteGroupChild = useCallback((
    ownerPlacementId: string,
    path: readonly ChildStepRef[],
    node: ChainNodeView,
  ) => {
    if (hasPinnedRecursiveView(node)) {
      setPendingForceDelete({
        kind: 'groupChild',
        ownerPlacementId,
        path,
        node,
        baseRevision: state.revision,
      })
      return
    }
    void applyOp(
      {
        type: 'group.removeChild',
        ownerPlacementId,
        path,
        respectPinned: true,
      },
      { expectedRevision: state.revision },
    )
  }, [applyOp, state.revision])

  const handleConfirmForceDelete = useCallback(async () => {
    if (!pendingForceDelete) return
    const target = pendingForceDelete
    setPendingForceDelete(null)
    if (target.kind === 'placement') {
      await executeTopLevelDelete({
        placementIds: [target.placementId],
        respectPinned: false,
        expectedRevision: target.baseRevision,
        toastKind: 'forceSingle',
        totalCount: 1,
        pinnedCount: 1,
      })
    } else {
      const res = await applyOp(
        {
          type: 'group.removeChild',
          ownerPlacementId: target.ownerPlacementId,
          path: target.path,
          respectPinned: false,
        },
        { expectedRevision: target.baseRevision },
      )
      if (res) showToast('已从组中删除受保护片段')
    }
  }, [pendingForceDelete, executeTopLevelDelete, applyOp, showToast])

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
  const handleBatchDeleteSelection = useCallback(() => {
    setTempGroupPreview(null)
    if (!activeSelection) return
    const sel = activeSelection
    const totalCount = sel.nodes.length
    const pinnedNodesCount = sel.nodes.filter((n) => hasPinnedRecursiveView(n)).length

    if ('placementIds' in sel) {
      const sources = resolveRootDeleteSources(state, sel.nodes)
      if ('error' in sources) {
        setActionError(sources.error)
        return
      }
      const { placementIds, pinnedCount: placementPinnedCount } = sources
      if (placementIds.length === 0) {
        setActionError('选区没有当前分支中可删除的存活原文，请先刷新上下文')
        return
      }
      if (placementPinnedCount >= placementIds.length) {
        showToast(`所选 ${placementIds.length} 项均已钉住保护 📌，已全部跳过`)
        return
      }
      void executeTopLevelDelete({
        placementIds,
        respectPinned: true,
        expectedRevision: sel.baseRevision,
        toastKind: 'batch',
        totalCount: placementIds.length,
        pinnedCount: placementPinnedCount,
      })
      return
    }

    if (pinnedNodesCount >= totalCount) {
      showToast(`所选 ${totalCount} 项均已钉住保护 📌，已全部跳过`)
      return
    }

    void applyOp(
      {
        type: 'group.removeChildren',
        ownerPlacementId: sel.scope.ownerPlacementId,
        containerPath: sel.scope.containerPath,
        childSteps: sel.childSteps,
        respectPinned: true,
      },
      { expectedRevision: sel.baseRevision },
    ).then((res) => {
      if (!res) return
      setSelectedIdentity(null)
      const removed = res.removedCount ?? (totalCount - pinnedNodesCount)
      const skipped = res.skippedPinnedCount ?? pinnedNodesCount
      if (skipped > 0) {
        showToast(`已从组内删除 ${removed} 项，跳过 ${skipped} 项已钉住保护片段`)
      } else {
        showToast(`已从组内删除 ${removed} 项`)
      }
    })
  }, [activeSelection, applyOp, executeTopLevelDelete, showToast, state])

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

  const handleSelectAbove = useCallback((scope: SelectionScope, seamIdx: number) => {
    if (!editable || seamIdx <= 0) return
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!nodes || nodes.length === 0) return
    let startIdx = 0
    if (scope.kind === 'root') {
      while (
        startIdx < seamIdx
        && (nodes[startIdx]?.kind === 'system' || nodes[startIdx]?.kind === 'runtime-context')
      ) {
        startIdx += 1
      }
      if (startIdx >= seamIdx) startIdx = 0
    }
    selectRangeInScope(scope, startIdx, Math.min(nodes.length - 1, seamIdx - 1))
    setShiftAnchor(buildShiftAnchor(scope, selectionScopeKey(scope), nodes[startIdx], startIdx))
    setSeamAnchor(null)
  }, [editable, committedItems, selectRangeInScope, buildShiftAnchor])

  const handleSelectBelow = useCallback((scope: SelectionScope, seamIdx: number) => {
    if (!editable) return
    const nodes = resolveScopeNodes(committedItems, scope)
    if (!nodes || seamIdx >= nodes.length) return
    selectRangeInScope(scope, seamIdx, nodes.length - 1)
    setShiftAnchor(buildShiftAnchor(scope, selectionScopeKey(scope), nodes[seamIdx], seamIdx))
    setSeamAnchor(null)
  }, [editable, committedItems, selectRangeInScope, buildShiftAnchor])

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
    if (
      shiftAnchor.index >= 0
      && shiftAnchor.index < nodes.length
      && nodes[shiftAnchor.index]?.nodeId === shiftAnchor.expectedNodeId
    ) {
      return shiftAnchor.index
    }
    return null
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
        if (pendingForceDelete) { setPendingForceDelete(null); return }
        if (summarizeTarget) { setSummarizeTarget(null); return }
        if (tracesOpen) { setTracesOpen(false); return }
        if (editingTarget) { setEditingTarget(null); return }
        if (inlineEditingSubgroupKey) { setInlineEditingSubgroupKey(null); return }
        if (activeGroupEdit) { handleCancelGroupEdit(); return }
        if (selectedIdentity) { setSelectedIdentity(null); setShiftAnchor(null); setSeamAnchor(null); return }
      }
      if (isEditableElement(e.target)) return
      const mod = e.ctrlKey || e.metaKey
      if (!mod) return
      const key = e.key.toLowerCase()
      if (key === 'enter' && activeGroupEdit && !editingTarget && !busy) {
        e.preventDefault()
        void handleCommitActiveGroupEdit({ mode: 'save', triggerRun: false })
        return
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
    pendingCrossBranchDelete, pendingForceDelete, summarizeTarget, tracesOpen,
    editingTarget, inlineEditingSubgroupKey,
    activeGroupEdit, busy, selectedIdentity, activeSelection, editable,
    state.undoRedo.canUndo, state.undoRedo.canRedo, hoveredSeam, seamAnchor, committedItems,
    handleCopyNodes, handleCancelGroupEdit, handleCommitActiveGroupEdit,
    runMutation, sessionId, setState, showToast, pasteBlocksAtTarget,
  ])

  const groupEditControl = useMemo<GroupEditControl | null>(() => {
    if (!activeGroupEdit || !resolvedActiveGroup) return null
    return {
      occurrenceKey: resolvedActiveGroup.occurrenceKey,
      ownerPlacementId: resolvedActiveGroup.ownerItem.node.placementId!,
      containerStepPath: resolvedActiveGroup.containerStepPath,
      insideGroup: activeGroupEdit.insideGroup,
      title: activeGroupEdit.title,
      onChangeTitle: handleChangeActiveGroupTitle,
      onCommit: (action) => { void handleCommitActiveGroupEdit(action) },
      onCancel: handleCancelGroupEdit,
      livePayloadGetterRef: groupChildLivePayloadGetterRef,
      inlineEditingSubgroupKey,
      onChangeSubgroupTitle: handleChangeSubgroupTitle,
      onCloseInlineSubgroupTitle: () => setInlineEditingSubgroupKey(null),
    }
  }, [
    activeGroupEdit,
    resolvedActiveGroup,
    handleChangeActiveGroupTitle,
    handleCommitActiveGroupEdit,
    handleCancelGroupEdit,
    inlineEditingSubgroupKey,
    handleChangeSubgroupTitle,
  ])

  const isRootDragActive = seamDrag?.active === true && seamDrag.scopeKey === 'root'
  const rootDragLo = isRootDragActive ? Math.min(seamDrag.startSeam, seamDrag.currentSeam) : -1
  const rootDragHi = isRootDragActive ? Math.max(seamDrag.startSeam, seamDrag.currentSeam) : -1

  const seatProps = {
    nodeStore, useChatNode, useChatNodeBottom, useChatNodeProcess, usePresentation,
    useStore, actions, renderSlot, t, useGroupAction, deferCollapse,
    cwd, openFile, inspectCall, forkAt, loadImage,
  }

  const selectionLayoutVersion = `${state.revision}:${reconciledItems.length}:${Object.keys(collapsedMap).length}`

  const forceDeleteDescription = useMemo(() => {
    if (!pendingForceDelete) return ''
    const { node } = pendingForceDelete
    const pinnedTotal = countPinnedRecursiveView(node)
    if (node.kind === 'container') {
      return `分组「${node.title || '分组'}」包含 ${pinnedTotal} 项已钉住保护 📌 的内容。确定要强制删除整个分组吗？`
    }
    return `片段「${node.title || node.kind}」已钉住保护 📌。确定要强制删除吗？`
  }, [pendingForceDelete])

  const rootSelection = useMemo(
    () =>
      activeSelection && activeSelection.scope.kind === 'root' && activeSelection.placementIds && activeSelection.foldIds && activeSelection.targetIds
        ? {
            ...activeSelection,
            placementIds: activeSelection.placementIds,
            foldIds: activeSelection.foldIds,
            targetIds: activeSelection.targetIds,
          }
        : null,
    [activeSelection],
  )

  const inlineCompressCoverage = useMemo(() => {
    if (!summarizeTarget) return null
    const pidSet = new Set(summarizeTarget.placementIds)
    const fidSet = new Set(summarizeTarget.foldIds ?? [])
    const targetIdSet = new Set(summarizeTarget.targetIds ?? [])

    const coveredItemIndices = new Set<number>()
    const coveredOccurrenceKeys = new Set<string>()
    const coveredPlacementIds = new Set<string>(summarizeTarget.placementIds)
    const coveredFoldIds = new Set<string>(summarizeTarget.foldIds ?? [])
    const crossedForkIds = new Set<string>()
    const pinnedNodes: ChainNodeView[] = []
    let entryFork: InlineCompressForkItem | null = null
    const internalForks: InlineCompressForkItem[] = []
    const seenDraftForkIds = new Set<string>()
    let firstCoveredIdx = -1
    let firstCoveredOccurrenceKey: string | null = null

    effectiveReconciledItems.forEach((item, flowIdx) => {
      if (item.kind !== 'committed') return
      const node = item.node
      const fid = node.fold?.foldId ?? node.foldId
      const pid = node.placementId
      const itemKey = fid ? `fold:${fid}` : item.occurrenceKey
      const matched =
        (pid !== undefined && (pidSet.has(pid) || targetIdSet.has(pid)))
        || (fid !== undefined && (fidSet.has(fid) || targetIdSet.has(`fold:${fid}`) || targetIdSet.has(fid)))
      if (!matched) return

      const isFirstCovered = firstCoveredIdx < 0
      if (isFirstCovered) {
        firstCoveredIdx = flowIdx
        firstCoveredOccurrenceKey = item.occurrenceKey
      }
      coveredItemIndices.add(flowIdx)
      coveredOccurrenceKeys.add(itemKey)
      coveredOccurrenceKeys.add(item.occurrenceKey)
      if (pid) coveredPlacementIds.add(pid)
      if (fid) coveredFoldIds.add(fid)
      if (node.fold?.coveredPlacementIds) {
        for (const cpid of node.fold.coveredPlacementIds) coveredPlacementIds.add(cpid)
      }
      if (node.siblings && node.siblings.total > 1) {
        const forkId = node.siblings.parentId ?? '__root__'
        crossedForkIds.add(forkId)
        if (!seenDraftForkIds.has(forkId)) {
          seenDraftForkIds.add(forkId)
          const forkItem: InlineCompressForkItem = {
            forkPlacementId: forkId,
            items: node.siblings.items,
            activeIndex: node.siblings.activeIndex,
            ...(node.title ? { forkTitle: node.title } : {}),
          }
          if (isFirstCovered && entryFork === null) {
            entryFork = forkItem
          } else {
            internalForks.push(forkItem)
          }
        }
      }
      if (node.fold?.crossedBranches) {
        for (const cb of node.fold.crossedBranches) {
          crossedForkIds.add(cb.forkPlacementId)
          if (!seenDraftForkIds.has(cb.forkPlacementId)) {
            seenDraftForkIds.add(cb.forkPlacementId)
            const activeIdx = cb.activeSiblingId
              ? Math.max(0, cb.siblings.findIndex((s) => s.id === cb.activeSiblingId))
              : 0
            internalForks.push({
              forkPlacementId: cb.forkPlacementId,
              items: cb.siblings,
              activeIndex: activeIdx,
              ...(cb.forkNodeTitle ? { forkTitle: cb.forkNodeTitle } : {}),
            })
          }
        }
      }
      if (node.fold && node.fold.pinnedChildren.length > 0) {
        for (const pc of node.fold.pinnedChildren) pinnedNodes.push(pc)
      } else if (hasPinnedRecursiveView(node)) {
        pinnedNodes.push(node)
      }
    })

    const activeTipPid =
      state.graph?.activeCursor.kind === 'placement'
        ? state.graph.activeCursor.placementId
        : [...committedItems].reverse().find((it) => it.node.placementId)?.node.placementId ?? null

    return {
      firstCoveredIdx,
      firstCoveredOccurrenceKey,
      coveredItemIndices,
      coveredOccurrenceKeys,
      coveredPlacementIds,
      coveredFoldIds,
      crossedForkIds,
      entryFork: entryFork as InlineCompressForkItem | null,
      internalForks,
      pinnedNodes,
      commitTipPlacementId: activeTipPid,
    }
  }, [summarizeTarget, effectiveReconciledItems, state.graph?.activeCursor, committedItems])

  // Collect forkPlacementIds already owned by un-drafted top-level folds (or the active inline draft)
  // so exit forks of a fold are NEVER duplicated on the next top-level sibling block (P1-1 / P5-7).
  const claimedForkIdsByFolds = useMemo(() => {
    const claimed = new Set<string>()
    effectiveReconciledItems.forEach((item, flowIdx) => {
      if (item.kind !== 'committed') return
      if (summarizeTarget !== null && inlineCompressCoverage?.coveredItemIndices.has(flowIdx)) return
      if (item.node.fold?.crossedBranches) {
        for (const cb of item.node.fold.crossedBranches) {
          claimed.add(cb.forkPlacementId)
        }
      }
    })
    return claimed
  }, [effectiveReconciledItems, summarizeTarget, inlineCompressCoverage])

  const claimedForkIdsByDraft = useMemo(() => {
    const claimed = new Set<string>()
    if (summarizeTarget !== null && inlineCompressCoverage) {
      for (const f of inlineCompressCoverage.internalForks) {
        claimed.add(f.forkPlacementId)
      }
    }
    return claimed
  }, [summarizeTarget, inlineCompressCoverage])

  // Sync top-level selection, inline compression draft, and action preview into unified highlight layer.
  // Depend ONLY on stable setter callbacks (never the controller object) to prevent render loops (P0-1).
  const {
    setSelection,
    setDraftFold,
    setActionPreview,
    requestBranchSwitch,
    registerSelectFlowRange,
  } = highlight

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
    if (!editable || committedItems.length === 0 || summarizeTarget !== null) return
    const occSet = new Set(target.occurrenceKeys)
    const pidSet = new Set(target.placementIds)
    const foldSet = new Set(target.foldIds)
    if (occSet.size === 0 && pidSet.size === 0 && foldSet.size === 0) return

    const matchesNodeRecursivePinned = (node: ChainNodeView): boolean => {
      if (node.placementId && pidSet.has(node.placementId)) return true
      if (node.fold?.coveredPlacementIds?.some((pid) => pidSet.has(pid))) return true
      if (node.fold?.pinnedChildren?.some(matchesNodeRecursivePinned)) return true
      return false
    }

    const rawMatched: number[] = []
    for (let i = 0; i < committedItems.length; i += 1) {
      const ci = committedItems[i]!
      const node = ci.node
      if (!getRootTargetId(node)) continue
      const fid = node.fold?.foldId ?? node.foldId
      const itemKey = fid ? `fold:${fid}` : ci.occurrenceKey
      const hit =
        occSet.has(ci.occurrenceKey)
        || occSet.has(itemKey)
        || (node.placementId !== undefined && pidSet.has(node.placementId))
        || (fid !== undefined && foldSet.has(fid))
        || (node.fold !== undefined && matchesNodeRecursivePinned(node))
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

    // Keep single-focus cleanliness: close any open single-block inline editor when selecting a flow range
    setEditingTarget(null)
    setInlineEditingSubgroupKey(null)
    if (
      activeGroupEditRef.current
      && Object.keys(activeGroupEditRef.current.pendingChildPatches).length === 0
      && Object.keys(activeGroupEditRef.current.pendingSubgroupTitles).length === 0
    ) {
      updateActiveGroupEdit(null)
    }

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
    summarizeTarget,
    selectRangeInScope,
    buildShiftAnchor,
    updateActiveGroupEdit,
  ])

  useEffect(() => {
    registerSelectFlowRange(handleSelectFlowRange)
    return () => {
      registerSelectFlowRange(null)
    }
  }, [registerSelectFlowRange, handleSelectFlowRange])

  useEffect(() => {
    if (!rootSelection || summarizeTarget !== null) {
      setSelection(null)
      return
    }
    const occKeys = new Set<string>()
    for (let i = rootSelection.start; i <= rootSelection.end; i += 1) {
      const ci = committedItems[i]
      if (!ci) continue
      const fid = ci.node.fold?.foldId ?? ci.node.foldId
      occKeys.add(ci.occurrenceKey)
      if (fid) occKeys.add(`fold:${fid}`)
    }
    setSelection({
      occurrenceKeys: occKeys,
      placementIds: new Set(rootSelection.placementIds),
      foldIds: new Set(rootSelection.foldIds),
    })
  }, [setSelection, rootSelection, committedItems, summarizeTarget])

  useEffect(() => {
    if (!inlineCompressCoverage) {
      setDraftFold(null)
      return
    }
    setDraftFold({
      coveredOccurrenceKeys: inlineCompressCoverage.coveredOccurrenceKeys,
      coveredPlacementIds: inlineCompressCoverage.coveredPlacementIds,
      coveredFoldIds: inlineCompressCoverage.coveredFoldIds,
      crossedForkIds: inlineCompressCoverage.crossedForkIds,
      firstCoveredOccurrenceKey: inlineCompressCoverage.firstCoveredOccurrenceKey,
      commitTipPlacementId: inlineCompressCoverage.commitTipPlacementId,
    })
  }, [setDraftFold, inlineCompressCoverage])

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
    setDraftFold(null)
    setActionPreview(null)
  }, [setSelection, setDraftFold, setActionPreview])

  const handleConfirmInlineFold = useCallback(async (summaryTitle: string, summaryText: string) => {
    if (!summarizeTarget) return
    setBusy(true)
    setActionError(null)
    try {
      const res = await applyContextOp(
        sessionId,
        {
          type: 'range.fold',
          placementIds: summarizeTarget.placementIds,
          ...(summarizeTarget.foldIds && summarizeTarget.foldIds.length > 0
            ? { foldIds: summarizeTarget.foldIds }
            : {}),
          ...(summarizeTarget.targetIds && summarizeTarget.targetIds.length > 0
            ? { targetIds: summarizeTarget.targetIds }
            : {}),
          summaryTitle,
          summaryText,
          respectPinned: true,
        },
        { expectedRevision: summarizeTarget.baseRevision },
      )
      setState(res.state)
      setSummarizeTarget(null)
      setSelectedIdentity(null)
      showToast('已折叠为摘要')
    } finally {
      setBusy(false)
    }
  }, [sessionId, setState, showToast, summarizeTarget])

  return (
    <div
      ref={rootRef}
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

      {toast && <div className={css.toast} data-text-interaction-exclude="">{toast}</div>}

      {/* Independent stage-level overlay sticky handle for top-level multi-select ranges */}
      {rootSelection && summarizeTarget === null && (
        <TempSelectionStickyRail
          stageRef={rootRef}
          scopeKey="root"
          startIndex={rootSelection.start}
          endIndex={rootSelection.end}
          count={rootSelection.nodes.length}
          pinnedCount={rootSelection.pinnedCount}
          allSelectedDirectlyPinned={rootSelection.allSelectedDirectlyPinned}
          busy={busy}
          layoutVersion={selectionLayoutVersion}
          {...(rootSelection.foldIds.length === 0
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
          onSummarize={() => {
            setTempGroupPreview(null)
            setSummarizeTarget({
              placementIds: rootSelection.placementIds,
              ...(rootSelection.foldIds.length > 0 ? { foldIds: rootSelection.foldIds, targetIds: rootSelection.targetIds } : {}),
              pinnedCount: rootSelection.pinnedCount,
              baseRevision: rootSelection.baseRevision,
            })
          }}
          onTogglePin={handleTogglePinSelection}
          onCopy={handleCopySelection}
          onDelete={handleBatchDeleteSelection}
          onClear={handleClearSelection}
        />
      )}

      {/* Strictly ordered top-level reading anchors for ChatViewport.readVisibleTurn() (②) */}
      <div className={css.flowList} data-chat-read-anchors="true">
        {effectiveReconciledItems.flatMap((item, flowIdx): ReactElement[] => {
          if (item.kind === 'live-native') {
            const readingTurn = turnByOccurrenceKey?.get(item.occurrenceKey)
              ?? turnByOccurrenceKey?.get(item.chatNodeKey)
            return [
              <ChatNodeSeat
                {...seatProps}
                key={item.occurrenceKey}
                nodeKey={item.chatNodeKey}
                readingTurn={readingTurn}
                bypassProcessFolding
              />,
            ]
          }

          // P5-5: Converge selected range in place into the inline context compression editor
          if (summarizeTarget !== null && inlineCompressCoverage?.coveredItemIndices.has(flowIdx)) {
            if (flowIdx !== inlineCompressCoverage.firstCoveredIdx) {
              return []
            }
            const draftEntryFork =
              inlineCompressCoverage.entryFork
              && !claimedForkIdsByFolds.has(inlineCompressCoverage.entryFork.forkPlacementId)
                ? inlineCompressCoverage.entryFork
                : null
            const draftElements: ReactElement[] = []
            if (draftEntryFork) {
              draftElements.push(
                <InlineBranchRow
                  key={`fork:${draftEntryFork.forkPlacementId}`}
                  forkPlacementId={draftEntryFork.forkPlacementId}
                  items={draftEntryFork.items}
                  activeIndex={draftEntryFork.activeIndex}
                  {...(draftEntryFork.forkTitle !== undefined ? { forkTitle: draftEntryFork.forkTitle } : {})}
                  disabled={busy || loading}
                  onSelectTip={handleFallbackSwitchBranch}
                />,
              )
            }
            draftElements.push(
              <InlineCompressEditor
                key={`inline-compress:${summarizeTarget.baseRevision}`}
                sessionId={sessionId}
                placementIds={summarizeTarget.placementIds}
                {...(summarizeTarget.targetIds ? { targetIds: summarizeTarget.targetIds } : {})}
                {...(summarizeTarget.foldIds ? { foldIds: summarizeTarget.foldIds } : {})}
                pinnedCount={summarizeTarget.pinnedCount}
                pinnedNodes={inlineCompressCoverage.pinnedNodes}
                crossedForks={inlineCompressCoverage.internalForks}
                onSelectBranchTip={handleFallbackSwitchBranch}
                onCancel={() => setSummarizeTarget(null)}
                onConfirmFold={handleConfirmInlineFold}
              />,
            )
            return draftElements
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

          const afterPid = idx === 0 ? null : findPrevPlacementId(committedItems, idx)
          const itemKey = item.node.fold?.foldId || item.node.foldId
            ? `fold:${item.node.fold?.foldId ?? item.node.foldId}`
            : item.occurrenceKey

          const topLevelForkId =
            item.node.siblings && item.node.siblings.total > 1
              ? (item.node.siblings.parentId ?? '__root__')
              : null
          const rowElements: ReactElement[] = []
          if (
            topLevelForkId !== null
            && !claimedForkIdsByFolds.has(topLevelForkId)
            && !claimedForkIdsByDraft.has(topLevelForkId)
          ) {
            rowElements.push(
              <InlineBranchRow
                key={`fork:${topLevelForkId}`}
                forkPlacementId={topLevelForkId}
                items={item.node.siblings!.items}
                activeIndex={item.node.siblings!.activeIndex}
                forkTitle={item.node.title}
                disabled={busy || loading}
                onSelectTip={handleFallbackSwitchBranch}
              />,
            )
          }

          rowElements.push(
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
              editable={editable}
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
              editingTarget={editingTarget}
              groupEdit={groupEditControl}
              onStartEdit={handleStartEdit}
              onCancelEdit={() => setEditingTarget(null)}
              onCommitSingleEdit={handleCommitSingleEdit}
              onExpandChildToTopGroup={handleExpandChildToTopGroup}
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
              onHoverSeam={setHoveredSeam}
              onSeamDragStart={handleSeamDragStart}
              onSeamPointerMove={handleSeamPointerMove}
              onSeamPointerEnd={handleSeamPointerEnd}
              onSeamClick={handleSeamClick}
              onSelectAbove={handleSelectAbove}
              onSelectBelow={handleSelectBelow}
              onInsertAtSeam={(target, kind) => void handleInsertAtSeam(target, kind)}
              onPasteAtSeam={(target) => void handlePasteAtSeam(target)}
              onDragSourceStart={(src) => { dragSourceRef.current = src }}
              onDragSourceEnd={() => { dragSourceRef.current = null }}
              canDropAtTarget={canDropAtTarget}
              onDropAtTarget={(target) => void handleDropAtTarget(target)}
              baseRevision={state.revision}
              onBlockClick={handleBlockClick}
              onRecordShiftAnchor={handleRecordShiftAnchor}
              onSwitchBranch={handleFallbackSwitchBranch}
              onTogglePin={handleTogglePin}
              onUngroup={handleUngroup}
              onSummarizePlacement={(pid, pinnedCount) =>
                setSummarizeTarget({ placementIds: [pid], pinnedCount, baseRevision: state.revision })
              }
              onCopyNodes={(ids) => void handleCopyNodes(ids)}
              onDeletePlacement={handleDeletePlacement}
              onDeleteGroupChild={handleDeleteGroupChild}
              onUnfoldSummary={(pid) => void applyOp({ type: 'range.unfold', summaryPlacementId: pid })}
              onUnfoldFold={(fid) => void handleUnfoldFold(fid)}
              onSummarizeFold={(fid, pinnedCount) =>
                setSummarizeTarget({
                  placementIds: [],
                  foldIds: [fid],
                  targetIds: [`fold:${fid}`],
                  pinnedCount,
                  baseRevision: state.revision,
                })
              }
              onShowToast={showToast}
              onHoverBlockPreview={handleHoverBlockPreview}
              onTempGroupPreviewChange={setTempGroupPreview}
              onSolidifySelection={handleSolidifySelection}
              onTogglePinSelection={handleTogglePinSelection}
              onCopySelection={handleCopySelection}
              onBatchDeleteSelection={handleBatchDeleteSelection}
              onClearSelection={handleClearSelection}
            />,
          )
          return rowElements
        })}

        {/* Fallback: if summarizeTarget did not match any visible index (edge case), render inline editor at tail */}
        {summarizeTarget !== null && (inlineCompressCoverage === null || inlineCompressCoverage.firstCoveredIdx < 0) && (
          <InlineCompressEditor
            key={`inline-compress-tail:${summarizeTarget.baseRevision}`}
            sessionId={sessionId}
            placementIds={summarizeTarget.placementIds}
            {...(summarizeTarget.targetIds ? { targetIds: summarizeTarget.targetIds } : {})}
            {...(summarizeTarget.foldIds ? { foldIds: summarizeTarget.foldIds } : {})}
            pinnedCount={summarizeTarget.pinnedCount}
            pinnedNodes={inlineCompressCoverage?.pinnedNodes ?? []}
            onCancel={() => setSummarizeTarget(null)}
            onConfirmFold={handleConfirmInlineFold}
          />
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
          description="你正在尝试跨分支点删除内容，这将影响可见范围外的其它分支。"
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
            {pendingCrossBranchDelete.plan.affectedFoldIds.length > 0
              ? `；同时会使 ${pendingCrossBranchDelete.plan.affectedFoldIds.length} 个压缩块标记为来源有变，不会删除其摘要。`
              : '。'}
          </p>
        </Modal>
      )}

      {pendingForceDelete !== null && (
        <Modal
          open
          onClose={() => setPendingForceDelete(null)}
          closeLabel={t('close')}
          title="删除已钉住保护的内容"
          description={forceDeleteDescription}
          footer={(
            <>
              <Button variant="outline" onClick={() => setPendingForceDelete(null)}>
                取消
              </Button>
              <Button variant="primary" disabled={busy} onClick={() => void handleConfirmForceDelete()}>
                确认删除
              </Button>
            </>
          )}
        />
      )}

      {tracesOpen && <RunTraceDrawer sessionId={sessionId} onClose={() => setTracesOpen(false)} />}
    </div>
  )
})
