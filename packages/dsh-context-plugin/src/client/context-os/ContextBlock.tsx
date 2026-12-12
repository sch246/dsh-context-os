/** Native ContextOS block wrapper delegating body rendering to real ui-chat / ui-tool slots. */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { LeadingHandleOptions } from '@deepseek-ai/dsh-client-ui-primitives'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  IconApiOutlineRegular,
  IconBrowseOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronUpOutlineRegular,
  IconDataOutlineRegular,
  IconContextInjectionOutlineRegular,
  IconDeliverDocRegular,
  IconDragHandleOutlineRegular,
  IconEditOutlineRegular,
  IconLayersOutlineRegular,
  IconListPenOutlineRegular,
  IconPinFillRegular,
  IconRightUpOutlineRegular,
  IconThinkOutlineRegular,
  IconUnarchiveOutlineRegular,
  IconWarningOutlineRegular,
  MarkdownText,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatNode } from './host-kit.tsx'
import type {
  ChatFlowSlotProps,
  ChatNodeHookContext,
  UseDisclosure,
  UserContentAttachment,
  UserContentData,
} from './host-kit.tsx'
import type { ChatNodeStore, UserMessageNode } from './host-kit.tsx'
import { useHostKit } from './host-kit.tsx'
import {
  ActionMatrix2x2,
  BlockEditor,
  type ToolExchangeEditFocus,
} from './BlockEditor.tsx'
import { InlineBranchRow } from './InlineBranchRow.tsx'
import { resolveBlockHighlight, useContextHighlight } from './highlight.ts'
import css from './ContextOS.module.css'
import { EditActionCluster, type DeletePopoverPlacement } from './EditActionCluster.tsx'
import {
  buildNativeAssistantNode,
  buildNativeCompactionNode,
  buildNativeContextNode,
  buildNativeReasoningNode,
  buildNativeToolNodes,
  buildNativeToolPairNode,
  buildNativeTurnTailNode,
  buildNativeUserContent,
  findTurnElapsedMs,
  type LiveNodeIndex,
  type NativeToolNodeEntry,
} from './native-adapters.ts'
import { PortalMenu } from './PortalMenu.tsx'
import { Seam } from './Seam.tsx'
import { selectionScopeKey, TempSelectionStickyRail } from './TempSelectionStickyRail.tsx'
import type {
  BlockEditPayload,
  ChainNodeView,
  ChildStepRef,
  ContextNodeKind,
  EditCommitAction,
  HoverPreviewIntent,
  SelectionScope,
} from './types.ts'

export type DragMoveSource =
  | { readonly kind: 'placement'; readonly placementIds: readonly string[]; readonly baseRevision: number }
  | {
      readonly kind: 'groupChild'
      readonly ownerPlacementId: string
      readonly containerNodeId: string
      readonly sourcePath: readonly ChildStepRef[]
      readonly childIndex: number
      readonly nodeId: string
      readonly baseRevision: number
    }

export type DragMoveTarget =
  | { readonly kind: 'topSeam'; readonly afterPlacementId: string | null }
  | {
      readonly kind: 'groupSeam'
      readonly ownerPlacementId: string
      readonly containerNodeId: string
      readonly containerPath: readonly ChildStepRef[]
      readonly targetIndex: number
    }

export interface EditingTarget {
  readonly occurrenceKey?: string | undefined
  readonly nodeId: string
  readonly placementId?: string | undefined
  readonly ownerPlacementId?: string | undefined
  readonly childPath?: readonly string[] | undefined
  readonly childStepPath?: readonly ChildStepRef[] | undefined
  readonly isGroup?: boolean | undefined
  readonly baseRevision: number
  readonly initialToolFocus?: ToolExchangeEditFocus | undefined
}

export interface GroupEditControl {
  readonly occurrenceKey: string
  readonly ownerPlacementId: string
  readonly containerStepPath: readonly ChildStepRef[]
  readonly insideGroup: boolean
  readonly title: string
  readonly onChangeTitle: (nextTitle: string) => void
  readonly onCommit: (action: EditCommitAction) => void
  readonly onCancel: () => void
  readonly livePayloadGetterRef: MutableRefObject<(() => BlockEditPayload) | null>
  readonly inlineEditingSubgroupKey: string | null
  readonly onChangeSubgroupTitle: (subgroupNodeId: string, nextTitle: string) => void
  readonly onCloseInlineSubgroupTitle: () => void
}

export type GroupDraftCommitTarget =
  | { readonly kind: 'placement'; readonly placementId: string; readonly baseRevision: number }
  | {
      readonly kind: 'groupChild'
      readonly ownerPlacementId: string
      readonly path: readonly ChildStepRef[]
      readonly baseRevision: number
    }

export type UngroupTarget =
  | { readonly kind: 'placement'; readonly placementId: string }
  | { readonly kind: 'groupChild'; readonly ownerPlacementId: string; readonly path: readonly ChildStepRef[] }

export interface ScopedSeamRef {
  readonly scope: SelectionScope
  readonly scopeKey: string
  readonly seamIndex: number
  readonly containerNodeId?: string | undefined
  readonly containerPath?: readonly ChildStepRef[] | undefined
}

export interface ScopedSeamDrag {
  readonly sessionId: string
  readonly cursorKey: string
  readonly baseRevision: number
  readonly scope: SelectionScope
  readonly scopeKey: string
  readonly startSeam: number
  readonly currentSeam: number
  readonly active: boolean
}

export interface ActiveSelectionView {
  readonly scope: SelectionScope
  readonly scopeKey: string
  readonly start: number
  readonly end: number
  readonly count: number
  readonly pinnedCount: number
  readonly allSelectedDirectlyPinned: boolean
  readonly canSolidify: boolean
  readonly previewIntent: HoverPreviewIntent
}

export interface ContextBlockProps {
  readonly sessionId: string
  readonly occurrenceKey: string
  readonly node: ChainNodeView
  readonly topIndex?: number | undefined
  /** Resolved reading-anchor turn number for top-level blocks (syncs with TurnNavigator). */
  readonly chatTurn?: number | undefined
  readonly afterPlacementId?: string | null | undefined
  readonly isLastTop?: boolean | undefined
  readonly isLastUser?: boolean | undefined
  readonly isLastAssistantInTurn?: boolean | undefined
  readonly insideGroup?: boolean | undefined
  readonly inFoldPinned?: boolean | undefined
  readonly ownerPlacementId?: string | undefined
  readonly childPath?: readonly string[] | undefined
  readonly childStepPath?: readonly ChildStepRef[] | undefined
  readonly childIndex?: number | undefined
  readonly parentContainerId?: string | undefined
  readonly blockScope?: SelectionScope | undefined
  readonly blockIndex?: number | undefined
  readonly editable: boolean
  readonly busy: boolean
  readonly hasClipboard: boolean
  readonly nodeStore: ChatNodeStore
  readonly liveNodeIndex?: LiveNodeIndex | undefined
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly renderFactorySlot: ChatFlowSlotProps['renderFactorySlot']
  readonly useGroupAction: ChatFlowSlotProps['useGroupAction']
  readonly t: ChatFlowSlotProps['t']
  readonly cwd: ChatFlowSlotProps['cwd']
  readonly openFile: ChatFlowSlotProps['openFile']
  readonly inspectCall: ChatFlowSlotProps['inspectCall']
  readonly forkAt: ChatFlowSlotProps['forkAt']
  readonly loadImage: ChatFlowSlotProps['loadImage']
  readonly collapsedMap: Readonly<Record<string, boolean>>
  readonly onSetCollapsed: (collapseKey: string, collapsed: boolean) => void
  readonly editingTarget: EditingTarget | null
  readonly groupEdit: GroupEditControl | null
  readonly onStartEdit: (target: EditingTarget) => void
  readonly onCancelEdit: () => void
  readonly onCommitSingleEdit: (
    node: ChainNodeView,
    target: EditingTarget,
    action: EditCommitAction,
    payload: BlockEditPayload,
  ) => Promise<void>
  readonly onExpandChildToTopGroup: (
    ownerPlacementId: string,
    childStepPath: readonly ChildStepRef[],
    payload: BlockEditPayload,
    baseRevision: number,
  ) => void
  readonly selectedPosition?: 'none' | 'single' | 'first' | 'middle' | 'last' | undefined
  readonly dragSelecting?: boolean | undefined
  readonly jumpFlashing?: boolean | undefined
  readonly previewIntent?: HoverPreviewIntent | undefined
  readonly activeSelection: ActiveSelectionView | null
  readonly hoverPreviewKey?: string | null | undefined
  readonly hoverPreviewIntent?: HoverPreviewIntent | undefined
  readonly selectionLayoutVersion: string
  readonly hoveredSeam: ScopedSeamRef | null
  readonly seamAnchor: ScopedSeamRef | null
  readonly seamDragState: ScopedSeamDrag | null
  readonly onHoverSeam: (seam: ScopedSeamRef | null) => void
  readonly onSeamDragStart: (scope: SelectionScope, seamIdx: number, clientY: number, pointerId: number) => void
  readonly onSeamPointerMove: (scope: SelectionScope, seamIdx: number, clientY: number) => void
  readonly onSeamPointerEnd: (scope: SelectionScope, seamIdx: number, cancelled: boolean, clientY?: number) => void
  readonly onSeamClick: (seam: ScopedSeamRef, e: MouseEvent<HTMLDivElement>) => void
  readonly onSelectAbove: (scope: SelectionScope, seamIdx: number) => void
  readonly onSelectBelow: (scope: SelectionScope, seamIdx: number) => void
  readonly onInsertAtSeam: (target: DragMoveTarget, kind: ContextNodeKind) => void
  readonly onPasteAtSeam: (target: DragMoveTarget) => void
  readonly onDragSourceStart: (source: DragMoveSource) => void
  readonly onDragSourceEnd: () => void
  readonly canDropAtTarget?: (target: DragMoveTarget) => boolean
  readonly onDropAtTarget: (target: DragMoveTarget) => void
  readonly baseRevision: number
  readonly onBlockClick: (scope: SelectionScope, idx: number, e: MouseEvent) => void
  readonly onRecordShiftAnchor: (scope: SelectionScope, idx: number) => void
  readonly onSwitchBranch: (tipPlacementId: string) => void
  readonly onTogglePin: (
    node: ChainNodeView,
    context?: { readonly ownerPlacementId?: string | undefined; readonly childStepPath?: readonly ChildStepRef[] | undefined },
  ) => void
  readonly onUngroup: (target: UngroupTarget) => void
  readonly onSummarizePlacement: (placementId: string, pinnedCount: number) => void
  readonly onCopyNodes: (nodeIds: readonly string[]) => void
  readonly onDeletePlacement: (placementId: string, node: ChainNodeView) => void
  readonly onDeleteGroupChild: (
    ownerPlacementId: string,
    path: readonly ChildStepRef[],
    node: ChainNodeView,
  ) => void
  readonly onUnfoldSummary: (placementId: string) => void
  readonly onUnfoldFold?: (foldId: string) => void
  readonly onPeekFold?: (foldId: string) => void
  readonly onShowToast?: (message: string) => void
  readonly onHoverBlockPreview: (key: string | null, intent: HoverPreviewIntent) => void
  readonly onTempGroupPreviewChange: (intent: HoverPreviewIntent) => void
  readonly onSolidifySelection: () => void
  readonly onTogglePinSelection: () => void
  readonly onCopySelection: () => void
  readonly onBatchDeleteSelection: () => void
  readonly onClearSelection: () => void
}

const EMPTY_DISCLOSURE_RESET = createSnapshotStore(0)
const EMPTY_TEXT_FACTS = {} as const
const MENU_HOVER_OPEN_MS = 180
const MENU_HOVER_CLOSE_MS = 150
const HANDLE_RETAIN_GRACE_MS = 180
const ROOT_SCOPE: SelectionScope = { kind: 'root' }

function sameStepPath(
  a: readonly ChildStepRef[] | undefined,
  b: readonly ChildStepRef[] | undefined,
): boolean {
  if (!a || !b || a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i]!.index !== b[i]!.index || a[i]!.expectedNodeId !== b[i]!.expectedNodeId) {
      return false
    }
  }
  return true
}

function getRelativeStepsInGroupEdit(
  groupEdit: GroupEditControl | null,
  insideGroup: boolean,
  ownerPlacementId: string | undefined,
  childStepPath: readonly ChildStepRef[] | undefined,
): readonly ChildStepRef[] | null {
  if (!groupEdit || !insideGroup || !ownerPlacementId || ownerPlacementId !== groupEdit.ownerPlacementId) {
    return null
  }
  const path = childStepPath ?? []
  const prefix = groupEdit.containerStepPath
  if (path.length <= prefix.length) return null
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

type UserImageBlock = Extract<UserMessageNode['content'][number], { type: 'image' }>
type UserFileBlock = Extract<UserMessageNode['content'][number], { type: 'file' }>

function splitUserContent(content: readonly unknown[]): UserContentData {
  const texts: string[] = []
  const attachments: UserContentAttachment[] = []
  const extraBlocks: unknown[] = []
  for (const block of content) {
    const b = block as { type?: string; text?: string; attachment?: unknown }
    if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text)
    else if (b.type === 'image' && b.attachment !== undefined) {
      attachments.push({ type: 'image', image: { attachment: (b as UserImageBlock).attachment } })
    } else if (b.type === 'file' && b.attachment !== undefined) {
      attachments.push({ type: 'file', file: (b as UserFileBlock).attachment })
    } else {
      extraBlocks.push(block)
    }
  }
  return { text: texts.join(''), attachments, extraBlocks }
}

export function hasPinnedRecursiveView(node: ChainNodeView): boolean {
  if (node.pinned) return true
  if (node.kind === 'container' && node.children?.length) {
    return node.children.some(hasPinnedRecursiveView)
  }
  if (node.fold?.pinnedChildren?.length) {
    return node.fold.pinnedChildren.some(hasPinnedRecursiveView)
  }
  return false
}

export function countPinnedRecursiveView(node: ChainNodeView): number {
  let count = node.pinned ? 1 : 0
  if (node.kind === 'container' && node.children?.length) {
    for (const child of node.children) {
      count += countPinnedRecursiveView(child)
    }
  }
  if (node.fold?.pinnedChildren?.length) {
    for (const child of node.fold.pinnedChildren) {
      count += countPinnedRecursiveView(child)
    }
  }
  return count
}

/** Stable occurrence-based collapse key (never collides across duplicate nodeIds). */
export function makeBlockCollapseKey(
  node: ChainNodeView,
  insideGroup: boolean,
  ownerPlacementId?: string,
  childStepPath?: readonly ChildStepRef[],
): string {
  if (!insideGroup) {
    const foldId = node.fold?.foldId ?? node.foldId
    if (foldId) return `fold:${foldId}`
    return `pl:${node.placementId ?? node.nodeId}`
  }
  const stepSig = childStepPath?.length
    ? childStepPath.map((step) => `${step.index}:${step.expectedNodeId}`).join('/')
    : node.nodeId
  return `grp:${ownerPlacementId ?? 'root'}/${stepSig}`
}

export function makeToolCallCollapseKey(blockCollapseKey: string, callId: string): string {
  return `${blockCollapseKey}:call:${callId}`
}

export function isBlockCollapsed(
  node: ChainNodeView,
  map: Readonly<Record<string, boolean>>,
  collapseKey?: string,
): boolean {
  const foldId = node.fold?.foldId ?? node.foldId
  const key = collapseKey ?? (foldId ? `fold:${foldId}` : `pl:${node.placementId ?? node.nodeId}`)
  if (map[key] !== undefined) return map[key]!
  return (
    node.kind === 'system'
    || node.kind === 'runtime-context'
    || node.kind === 'context'
    || node.kind === 'reasoning'
    || node.kind === 'tool-pair'
    || node.kind === 'tool-exchange'
    || node.kind === 'summary'
    || node.kind === 'file-ref'
    || node.kind === 'container'
  )
}

function formatTokens(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

function kindLabel(kind: ContextNodeKind): string {
  switch (kind) {
    case 'system': return 'System Prompt'
    case 'runtime-context': return 'Runtime Context'
    case 'context': return '上下文注入'
    case 'user': return '用户'
    case 'assistant': return '助手'
    case 'reasoning': return '思考过程'
    case 'tool-pair': return '工具调用'
    case 'tool-exchange': return '工具交互'
    case 'summary': return '摘要'
    case 'container': return '分组'
    case 'file-ref': return '文件引用'
    case 'note': return '备注'
  }
}

function disclosureIconForKind(kind: ContextNodeKind): ReactElement {
  switch (kind) {
    case 'system':
      return <IconBrowseOutlineRegular size={14} />
    case 'runtime-context':
    case 'context':
      return <IconContextInjectionOutlineRegular size={14} />
    case 'reasoning':
      return <IconThinkOutlineRegular size={14} />
    case 'tool-pair':
      return <IconApiOutlineRegular size={14} />
    case 'file-ref':
      return <IconDeliverDocRegular size={14} />
    case 'note':
      return <IconListPenOutlineRegular size={14} />
    case 'container':
      return <IconLayersOutlineRegular size={14} />
    default:
      return <IconApiOutlineRegular size={14} />
  }
}

/** Detect legacy titles like "组 (11 项)" so we never duplicate the item count beside the title. */
function titleAlreadyHasCount(title: string, count: number): boolean {
  return title.includes(`(${count} 项)`) || title.includes(`（${count} 项）`) || /\(\d+\s*项\)/.test(title)
}

/** Bridges one native ReasoningRow's useDisclosure() hook to ContextOS's single collapse state map. */
const ControlledReasoningSlot = memo(function ControlledReasoningSlot({
  chatNode,
  open,
  onOpenChange,
  renderSlot,
  useGroupAction,
  cwd,
  openFile,
  inspectCall,
  forkAt,
  loadImage,
  leadingHandle,
}: {
  readonly chatNode: ChatNode<'assistant-step'>
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly useGroupAction: ChatFlowSlotProps['useGroupAction']
  readonly cwd: ChatFlowSlotProps['cwd']
  readonly openFile: ChatFlowSlotProps['openFile']
  readonly inspectCall: ChatFlowSlotProps['inspectCall']
  readonly forkAt: ChatFlowSlotProps['forkAt']
  readonly loadImage: ChatFlowSlotProps['loadImage']
  readonly leadingHandle?: LeadingHandleOptions | undefined
}): ReactElement {
  const { bindControlledDisclosure } = useHostKit().utils
  const openStoreRef = useRef<ReturnType<typeof createSnapshotStore<boolean>> | null>(null)
  if (openStoreRef.current === null) {
    openStoreRef.current = createSnapshotStore(open)
  }
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  useLayoutEffect(() => {
    if (openStoreRef.current && openStoreRef.current.getSnapshot() !== open) {
      openStoreRef.current.set(open)
    }
  }, [open])

  const useDisclosureOverride = useMemo<UseDisclosure>(() => {
    const store = openStoreRef.current!
    return bindControlledDisclosure(EMPTY_DISCLOSURE_RESET, store, (next) => {
      store.set(next)
      onOpenChangeRef.current(next)
    })
  }, [bindControlledDisclosure])

  const hookContext = useMemo<ChatNodeHookContext>(() => ({
    turnData: undefined,
    disclosureReset: EMPTY_DISCLOSURE_RESET,
    useGroupAction,
    useDisclosureOverride,
  }), [useGroupAction, useDisclosureOverride])

  return (
    <>
      {renderSlot(
        'conversation.chat.node',
        { node: chatNode, cwd, openFile, inspectCall, forkAt, loadImage, leadingHandle },
        { entryKey: 'assistant-step', hookContext },
      )}
    </>
  )
})

/** Bridges one native ToolRow's useDisclosure() hook to ContextOS's single collapse state map. */
const ControlledToolCallSlot = memo(function ControlledToolCallSlot({
  entry,
  open,
  onOpenChange,
  renderSlot,
  useGroupAction,
  cwd,
  openFile,
  inspectCall,
  forkAt,
  loadImage,
  leadingHandle,
}: {
  readonly entry: NativeToolNodeEntry
  readonly open: boolean
  readonly onOpenChange: (open: boolean) => void
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly useGroupAction: ChatFlowSlotProps['useGroupAction']
  readonly cwd: ChatFlowSlotProps['cwd']
  readonly openFile: ChatFlowSlotProps['openFile']
  readonly inspectCall: ChatFlowSlotProps['inspectCall']
  readonly forkAt: ChatFlowSlotProps['forkAt']
  readonly loadImage: ChatFlowSlotProps['loadImage']
  readonly leadingHandle?: LeadingHandleOptions | undefined
}): ReactElement {
  const { bindControlledDisclosure } = useHostKit().utils
  const openStoreRef = useRef<ReturnType<typeof createSnapshotStore<boolean>> | null>(null)
  if (openStoreRef.current === null) {
    openStoreRef.current = createSnapshotStore(open)
  }
  const onOpenChangeRef = useRef(onOpenChange)
  onOpenChangeRef.current = onOpenChange

  useLayoutEffect(() => {
    if (openStoreRef.current && openStoreRef.current.getSnapshot() !== open) {
      openStoreRef.current.set(open)
    }
  }, [open])

  const useDisclosureOverride = useMemo<UseDisclosure>(() => {
    const store = openStoreRef.current!
    return bindControlledDisclosure(EMPTY_DISCLOSURE_RESET, store, (next) => {
      store.set(next)
      onOpenChangeRef.current(next)
    })
  }, [bindControlledDisclosure])

  const hookContext = useMemo<ChatNodeHookContext>(() => ({
    turnData: undefined,
    disclosureReset: EMPTY_DISCLOSURE_RESET,
    useGroupAction,
    useDisclosureOverride,
  }), [useGroupAction, useDisclosureOverride])

  return (
    <>
      {renderSlot(
        'conversation.chat.node',
        { node: entry.chatNode, cwd, openFile, inspectCall, forkAt, loadImage, leadingHandle },
        { entryKey: 'tool-call', hookContext },
      )}
    </>
  )
})

function collectPinnedPlacementIdsRecursive(nodes: readonly ChainNodeView[], out: Set<string>): void {
  for (const child of nodes) {
    if (child.placementId) out.add(child.placementId)
    if (child.fold?.coveredPlacementIds) {
      for (const pid of child.fold.coveredPlacementIds) out.add(pid)
    }
    if (child.fold?.pinnedChildren?.length) {
      collectPinnedPlacementIdsRecursive(child.fold.pinnedChildren, out)
    }
  }
}

/**
 * Level 2 body for one non-fold pinned item inside an expanded compression fold.
 * Mounted only while the fold's pinned group is expanded; registers the item with the right rail via
 * `setPinnedItemExpanded(placementId, true)` so pinned user messages appear as black bars.
 */
const FoldPinnedItemBody = memo(function FoldPinnedItemBody({
  pinnedChild,
  pinnedOccKey,
  pinnedStepPath,
  pIdx,
  parentFoldId,
  parentNodeId,
  parentProps,
}: {
  readonly pinnedChild: ChainNodeView
  readonly pinnedOccKey: string
  readonly pinnedStepPath: readonly ChildStepRef[]
  readonly pIdx: number
  readonly parentFoldId: string
  readonly parentNodeId: string
  readonly parentProps: ContextBlockProps
}): ReactElement {
  const { setPinnedItemExpanded } = useContextHighlight()
  // rail-model accepts placementId, nodeId or occurrence key; prefer placementId, fall back to nodeId.
  const pinnedRailKey = pinnedChild.placementId ?? pinnedChild.nodeId

  useEffect(() => {
    setPinnedItemExpanded(pinnedRailKey, true)
    return () => {
      setPinnedItemExpanded(pinnedRailKey, false)
    }
  }, [pinnedRailKey, setPinnedItemExpanded])

  return (
    <div
      className={css.foldPinnedRow}
      data-fold-pinned-item={pinnedChild.nodeId}
      data-fold-pinned-expanded="true"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        className={css.foldPinnedPinBtn}
        aria-label="已钉住项（当前分支需先解压压缩块后才可取消钉住）"
        title="当前分支需先解压压缩块后才可取消钉住"
        onClick={(e) => {
          e.stopPropagation()
          parentProps.onShowToast?.('当前分支需先解压压缩块后才可取消钉住')
        }}
      >
        <IconPinFillRegular size={12} aria-hidden="true" />
      </button>
      <div className={css.foldPinnedRowBody} data-fold-pinned-body={pinnedChild.nodeId}>
        <ContextBlock
          {...parentProps}
          occurrenceKey={pinnedOccKey}
          node={pinnedChild}
          topIndex={undefined}
          chatTurn={undefined}
          afterPlacementId={null}
          isLastTop={false}
          isLastUser={false}
          isLastAssistantInTurn={false}
          insideGroup
          inFoldPinned
          ownerPlacementId={`fold:${parentFoldId}`}
          childPath={[parentNodeId]}
          childStepPath={pinnedStepPath}
          childIndex={pIdx}
          parentContainerId={parentNodeId}
          blockScope={undefined}
          blockIndex={undefined}
          editable={false}
          editingTarget={null}
          groupEdit={null}
          selectedPosition="none"
          dragSelecting={false}
          jumpFlashing={false}
          previewIntent={null}
        />
      </div>
    </div>
  )
})

export const ContextBlock = memo(function ContextBlock(props: ContextBlockProps): ReactElement {
  const { components, utils: hostUtils, styles } = useHostKit()
  const { CompactionItem, MessageIconActions } = components
  const { markdownLabels, formatRunDuration } = hostUtils
  const { messageItem: msgCss, turnProcessNodeView: turnProcessCss } = styles
  const {
    sessionId, occurrenceKey, node, topIndex, chatTurn, afterPlacementId = null, isLastTop = false,
    isLastAssistantInTurn = false,
    insideGroup = false, inFoldPinned = false, ownerPlacementId, childPath, childStepPath, childIndex, parentContainerId,
    blockScope, blockIndex,
    editable, busy, hasClipboard, nodeStore, liveNodeIndex, renderSlot, renderFactorySlot, useGroupAction,
    t, cwd, openFile, inspectCall, forkAt, loadImage,
    collapsedMap, onSetCollapsed, editingTarget, groupEdit, onStartEdit, onCancelEdit,
    onCommitSingleEdit, onExpandChildToTopGroup,
    selectedPosition = 'none', dragSelecting = false, jumpFlashing = false,
    previewIntent = null,
    activeSelection, hoverPreviewKey, hoverPreviewIntent, selectionLayoutVersion,
    hoveredSeam, seamAnchor, seamDragState,
    onHoverSeam, onSeamDragStart, onSeamPointerMove, onSeamPointerEnd, onSeamClick,
    onSelectAbove, onSelectBelow, onInsertAtSeam, onPasteAtSeam,
    onDragSourceStart, onDragSourceEnd, canDropAtTarget, onDropAtTarget, baseRevision,
    onBlockClick, onRecordShiftAnchor,
    onSwitchBranch, onTogglePin, onUngroup, onSummarizePlacement,
    onCopyNodes, onDeletePlacement, onDeleteGroupChild, onUnfoldSummary,
    onUnfoldFold, onShowToast, onHoverBlockPreview,
    onTempGroupPreviewChange, onSolidifySelection, onTogglePinSelection, onCopySelection,
    onBatchDeleteSelection, onClearSelection,
  } = props

  const [menuOpen, setMenuOpen] = useState(false)
  const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement | null>(null)
  const [foldEditTitle, setFoldEditTitle] = useState('')
  const [foldEditText, setFoldEditText] = useState('')
  const [dragging, setDragging] = useState(false)
  const [handleRetained, setHandleRetained] = useState(false)

  const highlight = useContextHighlight()
  const {
    branchSwitch, setFoldExpanded, setFoldPinnedGroupExpanded, setLinkedHover, clearLinkedHoverIfSource, flipRegistry,
  } = highlight
  const blockRef = useRef<HTMLDivElement | null>(null)
  const childrenStageRef = useRef<HTMLDivElement | null>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const handleLeaveTimerRef = useRef<number | null>(null)

  const clearMenuTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const clearHandleLeaveTimer = useCallback(() => {
    if (handleLeaveTimerRef.current !== null) {
      window.clearTimeout(handleLeaveTimerRef.current)
      handleLeaveTimerRef.current = null
    }
  }, [])

  useEffect(() => () => {
    clearMenuTimers()
    clearHandleLeaveTimer()
  }, [clearMenuTimers, clearHandleLeaveTimer])

  const retainHandle = useCallback(() => {
    clearHandleLeaveTimer()
    setHandleRetained(true)
  }, [clearHandleLeaveTimer])

  const releaseHandleSoon = useCallback(() => {
    clearHandleLeaveTimer()
    handleLeaveTimerRef.current = window.setTimeout(() => {
      handleLeaveTimerRef.current = null
      setHandleRetained(false)
    }, HANDLE_RETAIN_GRACE_MS)
  }, [clearHandleLeaveTimer])

  const hasHandleMenuItems = editable && !node.implicit

  const closeMenuImmediate = useCallback(() => {
    clearMenuTimers()
    setMenuOpen(false)
    onHoverBlockPreview(null, null)
  }, [clearMenuTimers, onHoverBlockPreview])

  const openMenuAt = useCallback((el: HTMLElement | null) => {
    if (!el || !hasHandleMenuItems) return
    clearMenuTimers()
    retainHandle()
    setMenuAnchorEl(el)
    setMenuOpen(true)
  }, [clearMenuTimers, hasHandleMenuItems, retainHandle])

  const scheduleOpenMenuAt = useCallback((el: HTMLElement | null, delay = MENU_HOVER_OPEN_MS) => {
    if (!el || !hasHandleMenuItems) return
    retainHandle()
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (menuOpen && menuAnchorEl === el) return
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setMenuAnchorEl(el)
      setMenuOpen(true)
    }, delay)
  }, [hasHandleMenuItems, menuAnchorEl, menuOpen, retainHandle])

  const scheduleCloseMenu = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setMenuOpen(false)
      onHoverBlockPreview(null, null)
    }, MENU_HOVER_CLOSE_MS)
  }, [onHoverBlockPreview])

  const cancelPendingClose = useCallback(() => {
    retainHandle()
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [retainHandle])

  const collapseKey = useMemo(
    () => makeBlockCollapseKey(node, insideGroup, ownerPlacementId, childStepPath),
    [node, insideGroup, ownerPlacementId, childStepPath],
  )
  const collapsed = isBlockCollapsed(node, collapsedMap, collapseKey)
  const pinnedProtected = hasPinnedRecursiveView(node)
  const effectiveOwnerPlacementId = ownerPlacementId ?? node.placementId
  const currentChildPath = useMemo(
    () => (childPath ? [...childPath, node.nodeId] : [node.nodeId]),
    [childPath, node.nodeId],
  )

  const effectiveBlockScope: SelectionScope | undefined = blockScope ?? (!insideGroup ? ROOT_SCOPE : undefined)
  const effectiveBlockIndex: number | undefined = blockIndex ?? (!insideGroup ? topIndex : childIndex)

  const relativeStepsInGroupEdit = getRelativeStepsInGroupEdit(
    groupEdit,
    insideGroup,
    effectiveOwnerPlacementId,
    childStepPath,
  )
  const isInsideActiveGroupDraft = relativeStepsInGroupEdit !== null
  const isGroupEditingThis =
    node.kind === 'container'
    && groupEdit !== null
    && groupEdit.occurrenceKey === occurrenceKey
  const isInlineSubgroupTitleEditing =
    !isGroupEditingThis
    && isInsideActiveGroupDraft
    && node.kind === 'container'
    && groupEdit !== null
    && groupEdit.inlineEditingSubgroupKey === occurrenceKey

  const isEditingThis = editingTarget !== null && !editingTarget.isGroup && (
    editingTarget.occurrenceKey !== undefined
      ? editingTarget.occurrenceKey === occurrenceKey
      : editingTarget.nodeId === node.nodeId
        && (editingTarget.placementId === undefined || editingTarget.placementId === node.placementId)
        && (editingTarget.childStepPath === undefined || sameStepPath(editingTarget.childStepPath, childStepPath))
  )

  const mdLabels = useMemo(() => markdownLabels(t), [markdownLabels, t])
  const nodeHookContext = useMemo<ChatNodeHookContext>(() => ({
    turnData: undefined,
    disclosureReset: EMPTY_DISCLOSURE_RESET,
    useGroupAction,
  }), [useGroupAction])

  const preparedUser = useMemo(
    () => (node.kind === 'user' ? splitUserContent(buildNativeUserContent(node)) : null),
    [node],
  )
  const nativeAssistant = useMemo(
    () => (node.kind === 'assistant' ? buildNativeAssistantNode(node, nodeStore, liveNodeIndex) : null),
    [node, nodeStore, liveNodeIndex],
  )
  const nativeReasoning = useMemo(
    () => (node.kind === 'reasoning' ? buildNativeReasoningNode(node, nodeStore, liveNodeIndex) : null),
    [node, nodeStore, liveNodeIndex],
  )
  const nativeTurnTail = useMemo(
    () => (node.kind === 'assistant' && nativeAssistant !== null
      ? buildNativeTurnTailNode(node, nativeAssistant, nodeStore, isLastAssistantInTurn, liveNodeIndex)
      : null),
    [node, nativeAssistant, nodeStore, isLastAssistantInTurn, liveNodeIndex],
  )
  const nativeToolPair = useMemo(
    () => (node.kind === 'tool-pair' ? buildNativeToolPairNode(node, nodeStore, liveNodeIndex, hostUtils) : null),
    [node, nodeStore, liveNodeIndex, hostUtils],
  )
  const nativeTools = useMemo(
    () => (node.kind === 'tool-exchange' ? buildNativeToolNodes(node, nodeStore, liveNodeIndex, hostUtils) : []),
    [node, nodeStore, liveNodeIndex, hostUtils],
  )
  const nativeToolAssistant = useMemo(() => {
    if (node.kind !== 'tool-exchange') return null
    const ex = node.body.toolExchange
    const hasAssistantPart = Boolean(
      (ex?.reasoning && ex.reasoning.trim().length > 0)
      || (ex?.assistantText && ex.assistantText.trim().length > 0),
    )
    return hasAssistantPart ? buildNativeAssistantNode(node, nodeStore, liveNodeIndex) : null
  }, [node, nodeStore, liveNodeIndex])
  const nativeCompaction = useMemo(
    () => (node.kind === 'summary' ? buildNativeCompactionNode(node) : null),
    [node],
  )
  const nativeContext = useMemo(
    () => (node.kind === 'context' ? buildNativeContextNode(node, nodeStore, liveNodeIndex, hostUtils) : null),
    [node, nodeStore, liveNodeIndex, hostUtils],
  )

  const isTurnProcessGroup = node.kind === 'container' && node.autoGroup?.kind === 'turn-process'
  const turnProcessDurationMs = useMemo(() => {
    if (!isTurnProcessGroup) return undefined
    if (typeof node.autoGroup?.durationMs === 'number' && Number.isFinite(node.autoGroup.durationMs)) {
      return Math.max(1000, node.autoGroup.durationMs)
    }
    return findTurnElapsedMs(node.autoGroup?.turn ?? node.origin?.turn, nodeStore, liveNodeIndex)
  }, [isTurnProcessGroup, node.autoGroup?.durationMs, node.autoGroup?.turn, node.origin?.turn, nodeStore, liveNodeIndex])

  const isFoldBlock = node.kind === 'summary' && node.fold !== undefined
  const foldIdForSync = isFoldBlock ? node.fold?.foldId : undefined
  const foldExpandedForSync = isFoldBlock && !(isEditingThis ? false : collapsed)

  useEffect(() => {
    if (!foldIdForSync) return
    setFoldExpanded(foldIdForSync, foldExpandedForSync)
    return () => {
      setFoldExpanded(foldIdForSync, false)
    }
  }, [foldIdForSync, foldExpandedForSync, setFoldExpanded])

  // P5R3-2: all pinned items of an expanded fold collapse into ONE row; the row toggles every pinned item
  // at once. Stored in collapsedMap (absent = collapsed) so it is remembered across Level 0 <-> 1 toggles.
  const pinnedGroupKey = `${collapseKey}::pinned-group`
  const pinnedGroupExpanded = collapsedMap[pinnedGroupKey] === false
  const pinnedGroupExpandedForSync = foldExpandedForSync && pinnedGroupExpanded

  useEffect(() => {
    if (!foldIdForSync) return
    setFoldPinnedGroupExpanded(foldIdForSync, pinnedGroupExpandedForSync)
    return () => {
      setFoldPinnedGroupExpanded(foldIdForSync, false)
    }
  }, [foldIdForSync, pinnedGroupExpandedForSync, setFoldPinnedGroupExpanded])

  useEffect(() => {
    if (isFoldBlock && isEditingThis) {
      setFoldEditTitle(node.title)
      setFoldEditText(node.effectiveText ?? node.body.text ?? '')
    }
  }, [isFoldBlock, isEditingThis, node.title, node.effectiveText, node.body.text])

  const canDragBlock = editable && !busy && !node.implicit && !isFoldBlock && !inFoldPinned
  const canDeleteBlock = editable && !node.implicit && !isFoldBlock && !inFoldPinned && (
    insideGroup
      ? Boolean(effectiveOwnerPlacementId && childStepPath && childStepPath.length > 0)
      : Boolean(node.placementId)
  )
  const canUngroupBlock = editable && !node.implicit && !inFoldPinned && node.kind === 'container' && (
    insideGroup
      ? Boolean(effectiveOwnerPlacementId && childStepPath && childStepPath.length > 0)
      : Boolean(node.placementId)
  )

  const primaryToolCallKey = node.kind === 'tool-exchange' && nativeTools.length > 0
    ? makeToolCallCollapseKey(collapseKey, nativeTools[0]!.callId)
    : null
  const primaryToolOpen = primaryToolCallKey !== null
    ? (collapsedMap[primaryToolCallKey] !== undefined ? !collapsedMap[primaryToolCallKey]! : false)
    : false
  const effectiveOpen = primaryToolCallKey !== null ? primaryToolOpen : !collapsed

  const toggleBlockDisclosure = useCallback(() => {
    if (primaryToolCallKey !== null) {
      onSetCollapsed(primaryToolCallKey, primaryToolOpen)
      return
    }
    onSetCollapsed(collapseKey, !collapsed)
  }, [primaryToolCallKey, primaryToolOpen, collapseKey, collapsed, onSetCollapsed])

  const openEditorWithFocus = useCallback((initialToolFocus?: ToolExchangeEditFocus) => {
    if (!editable || busy || node.implicit) return
    closeMenuImmediate()
    onStartEdit({
      occurrenceKey,
      nodeId: node.nodeId,
      placementId: insideGroup ? undefined : node.placementId,
      ownerPlacementId: effectiveOwnerPlacementId,
      childPath: insideGroup ? currentChildPath : undefined,
      childStepPath: insideGroup ? childStepPath : undefined,
      isGroup: node.kind === 'container',
      baseRevision,
      ...(initialToolFocus !== undefined ? { initialToolFocus } : {}),
    })
  }, [
    editable, busy, node.implicit, node.nodeId, node.placementId, node.kind,
    closeMenuImmediate, onStartEdit, occurrenceKey, insideGroup,
    effectiveOwnerPlacementId, currentChildPath, childStepPath, baseRevision,
  ])

  const openEditor = useCallback(() => {
    openEditorWithFocus(undefined)
  }, [openEditorWithFocus])

  const handleDeleteBlock = useCallback(() => {
    if (!canDeleteBlock) return
    closeMenuImmediate()
    if (insideGroup && effectiveOwnerPlacementId && childStepPath && childStepPath.length > 0) {
      onDeleteGroupChild(effectiveOwnerPlacementId, childStepPath, node)
    } else if (!insideGroup && node.placementId) {
      onDeletePlacement(node.placementId, node)
    }
  }, [canDeleteBlock, closeMenuImmediate, insideGroup, effectiveOwnerPlacementId, childStepPath, onDeleteGroupChild, node, onDeletePlacement])

  const handleUngroupBlock = useCallback(() => {
    if (!canUngroupBlock) return
    closeMenuImmediate()
    if (insideGroup && effectiveOwnerPlacementId && childStepPath && childStepPath.length > 0) {
      onUngroup({ kind: 'groupChild', ownerPlacementId: effectiveOwnerPlacementId, path: childStepPath })
    } else if (!insideGroup && node.placementId) {
      onUngroup({ kind: 'placement', placementId: node.placementId })
    }
  }, [canUngroupBlock, closeMenuImmediate, insideGroup, effectiveOwnerPlacementId, childStepPath, onUngroup, node.placementId])

  const handleEditHover = useCallback((hovering: boolean) => {
    onHoverBlockPreview(hovering ? occurrenceKey : null, hovering ? 'edit' : null)
  }, [occurrenceKey, onHoverBlockPreview])

  const handleDeleteHover = useCallback((hovering: boolean) => {
    onHoverBlockPreview(hovering ? occurrenceKey : null, hovering ? 'delete' : null)
  }, [occurrenceKey, onHoverBlockPreview])

  const handleCopyBlock = useCallback(() => {
    onCopyNodes([node.nodeId])
  }, [node.nodeId, onCopyNodes])

  const handleDragStart = useCallback((e: DragEvent<HTMLElement>) => {
    if (!canDragBlock) {
      e.preventDefault()
      return
    }
    closeMenuImmediate()
    setDragging(true)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', node.placementId ?? node.nodeId)
    if (!insideGroup && node.placementId) {
      onDragSourceStart({ kind: 'placement', placementIds: [node.placementId], baseRevision })
    } else if (insideGroup && effectiveOwnerPlacementId && parentContainerId && childIndex !== undefined) {
      const sourcePath: readonly ChildStepRef[] =
        childStepPath && childStepPath.length > 0
          ? childStepPath
          : [{ index: childIndex, expectedNodeId: node.nodeId }]
      onDragSourceStart({
        kind: 'groupChild',
        ownerPlacementId: effectiveOwnerPlacementId,
        containerNodeId: parentContainerId,
        sourcePath,
        childIndex,
        nodeId: node.nodeId,
        baseRevision,
      })
    }
  }, [canDragBlock, closeMenuImmediate, node.placementId, node.nodeId, insideGroup, onDragSourceStart, baseRevision, effectiveOwnerPlacementId, parentContainerId, childIndex, childStepPath])

  const handleDragEnd = useCallback(() => {
    setDragging(false)
    onDragSourceEnd()
  }, [onDragSourceEnd])

  const handleTriggerClick = useCallback((e: MouseEvent<HTMLElement>, disclosure?: { readonly key: string; readonly open: boolean }) => {
    clearMenuTimers()
    setMenuOpen(false)
    if (e.shiftKey && effectiveBlockScope && effectiveBlockIndex !== undefined && editable) {
      e.preventDefault()
      e.stopPropagation()
      onBlockClick(effectiveBlockScope, effectiveBlockIndex, e)
      return
    }
    e.stopPropagation()
    if (effectiveBlockScope && effectiveBlockIndex !== undefined) {
      onRecordShiftAnchor(effectiveBlockScope, effectiveBlockIndex)
    }
    if (isFoldBlock) {
      const flowRoot = (blockRef.current?.closest('[data-context-flow-root]') as HTMLElement | null) ?? blockRef.current
      flipRegistry.snapshot(flowRoot)
    }
    if (disclosure) onSetCollapsed(disclosure.key, disclosure.open)
    else toggleBlockDisclosure()
  }, [clearMenuTimers, effectiveBlockScope, effectiveBlockIndex, editable, flipRegistry, isFoldBlock, onBlockClick, onRecordShiftAnchor, onSetCollapsed, toggleBlockDisclosure])

  const handleTriggerContextMenu = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!hasHandleMenuItems) return
    e.preventDefault()
    e.stopPropagation()
    const targetEl = e.currentTarget
    if (menuOpen && menuAnchorEl === targetEl) {
      closeMenuImmediate()
    } else {
      openMenuAt(targetEl)
    }
  }, [hasHandleMenuItems, menuOpen, menuAnchorEl, closeMenuImmediate, openMenuAt])

  const hasTypeIconHandle = node.kind === 'system'
    || node.kind === 'runtime-context'
    || node.kind === 'file-ref'
    || node.kind === 'note'
  const hasSupplementalHandle = node.kind === 'user'
    || node.kind === 'assistant'
    || node.kind === 'container'
  const nativeToolHasReasoning = nativeToolAssistant?.data.blocks.some((block) => block.kind === 'reasoning') === true
  const hasHostLeadingHandle = (node.kind === 'context' && nativeContext !== null)
    || (node.kind === 'reasoning' && nativeReasoning !== null)
    || (node.kind === 'tool-pair' && nativeToolPair !== null)
    || (node.kind === 'tool-exchange' && (nativeTools.length > 0 || nativeToolHasReasoning))
  const showHandle = !inFoldPinned && !isEditingThis && selectedPosition === 'none'
  const showLeftStickyRail = showHandle && !hasHostLeadingHandle
  const hostLeadingHandle: LeadingHandleOptions | undefined = showHandle && hasHostLeadingHandle ? {
    label: hasHandleMenuItems ? '上下文把手（点击折叠/展开、拖拽移动、悬浮或右键更多操作）' : '上下文把手（点击折叠/展开）',
    pinned: node.pinned,
    style: {
      '--dsh-leading-handle-sticky-top': 'var(--dsh-context-sticky-top, 46px)',
      '--dsh-leading-handle-left': '-28px',
      '--dsh-leading-handle-narrow-left': '-26px',
      '--dsh-leading-handle-narrow-inset': '0px',
      '--dsh-leading-handle-z-index': menuOpen || handleRetained ? 6 : 4,
      '--dsh-leading-handle-pinned-color': '#22c55e',
    },
    buttonProps: {
      title: hasHandleMenuItems ? '点击折叠/展开 · 拖拽移动 · 悬浮/右键更多操作' : '点击折叠/展开',
      onClick: handleTriggerClick,
      onContextMenu: handleTriggerContextMenu,
      onMouseEnter: (event) => scheduleOpenMenuAt(event.currentTarget),
      onMouseLeave: () => { releaseHandleSoon(); scheduleCloseMenu() },
      onFocus: retainHandle,
      onBlur: releaseHandleSoon,
      draggable: canDragBlock,
      onDragStart: (event) => { event.stopPropagation(); handleDragStart(event) },
      onDragEnd: (event) => { event.stopPropagation(); handleDragEnd() },
    },
  } : undefined

  const blockClasses = [
    css.blockItem,
    showLeftStickyRail ? css.blockItemWithRail : '',
    showHandle && hasHostLeadingHandle ? css.blockItemWithHostHandle : '',
    node.omitted ? css.blockItemOmitted : '',
    dragging ? css.blockItemDragging : '',
    jumpFlashing ? css.jumpFlash : '',
    selectedPosition !== 'none' || dragSelecting ? css.blockSelected : '',
    selectedPosition === 'single' ? css.blockSelectedSingle : '',
    selectedPosition === 'first' ? css.blockSelectedFirst : '',
    selectedPosition === 'last' ? css.blockSelectedLast : '',
  ].filter(Boolean).join(' ')

  const isRootDragActive = seamDragState?.active === true && seamDragState.scopeKey === 'root'
  const rootDragLo = isRootDragActive ? Math.min(seamDragState.startSeam, seamDragState.currentSeam) : -1
  const rootDragHi = isRootDragActive ? Math.max(seamDragState.startSeam, seamDragState.currentSeam) : -1

  const blockHighlight = resolveBlockHighlight(highlight.state, {
    occurrenceKey,
    ...(node.placementId !== undefined ? { placementId: node.placementId } : {}),
    ...(node.fold?.foldId !== undefined ? { foldId: node.fold.foldId } : node.foldId !== undefined ? { foldId: node.foldId } : {}),
    inSelection: selectedPosition !== 'none',
    fallbackIntent: previewIntent,
  })
  const effectivePreviewIntent = blockHighlight.previewIntent

  // Single-block delete hover always shows the red delete preview outline (single trash click deletes directly);
  // green pinned shield applies to group-level protections (batch multi-select delete & summarize).
  const showShield = pinnedProtected && (
    effectivePreviewIntent === 'summarize'
    || (effectivePreviewIntent === 'delete' && selectedPosition !== 'none')
  )
  const overlayClass = showShield
    ? css.pinnedShield
    : effectivePreviewIntent === 'group' || effectivePreviewIntent === 'edit'
      ? css.previewGroup
      : effectivePreviewIntent === 'summarize'
        ? css.previewSummarize
        : effectivePreviewIntent === 'delete'
          ? css.previewDelete
          : blockHighlight.isLinkedHover
            ? css.previewLinkHover
            : null

  const renderFragmentActionCluster = (
    editLabel: string,
    onEditOverride?: () => void,
  ): ReactElement | null => (
    <EditActionCluster
      variant="fragment"
      size="row"
      editable={editable && !node.implicit}
      canDelete={canDeleteBlock}
      canCopy
      busy={busy}
      editLabel={editLabel}
      onEdit={onEditOverride ?? openEditor}
      onCopy={handleCopyBlock}
      onDelete={handleDeleteBlock}
      onHoverEdit={handleEditHover}
      onHoverDelete={handleDeleteHover}
    />
  )

  const renderMessageActionCluster = (
    editLabel: string,
    alwaysVisible: boolean,
    deletePlacement: DeletePopoverPlacement,
  ): ReactElement | null => (
    <EditActionCluster
      variant="message"
      size="action"
      editable={editable && !node.implicit}
      canDelete={canDeleteBlock}
      canCopy={false}
      alwaysVisible={alwaysVisible}
      deletePlacement={deletePlacement}
      busy={busy}
      editLabel={editLabel}
      onEdit={openEditor}
      onDelete={handleDeleteBlock}
      onHoverEdit={handleEditHover}
      onHoverDelete={handleDeleteHover}
    />
  )

  /** Native-style disclosure title; visible outer rails own the leading type or supplemental handle. */
  const renderIntegratedDisclosureHeader = (options: {
    readonly icon: ReactElement
    readonly title: string
    readonly subtitle?: string | undefined
    readonly open: boolean
    readonly rightControls?: ReactNode
    readonly headerClassName?: string | undefined
  }): ReactElement => {
    const { icon, title, subtitle, open, rightControls, headerClassName } = options
    return (
      <div
        className={[css.disclosureHeader, headerClassName ?? ''].filter(Boolean).join(' ')}
        data-open={open || undefined}
        draggable={canDragBlock}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onContextMenu={handleTriggerContextMenu}
      >
        <div
          className={css.disclosureRow}
          role="button"
          tabIndex={0}
          aria-expanded={open}
          title={hasHandleMenuItems ? '点击折叠/展开 · 拖拽移动 · 右键打开菜单' : '点击折叠/展开'}
          onClick={handleTriggerClick}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              toggleBlockDisclosure()
            }
          }}
        >
          {!(showLeftStickyRail && (hasTypeIconHandle || hasSupplementalHandle)) && (
            <span
              className={node.pinned ? `${css.disclosureLeading} ${css.disclosureLeadingPinned}` : css.disclosureLeading}
              onMouseEnter={(e) => scheduleOpenMenuAt(e.currentTarget)}
              onMouseLeave={scheduleCloseMenu}
            >
              {hasTypeIconHandle ? icon : node.pinned ? (
                <IconPinFillRegular size={13} />
              ) : open ? (
                <IconChevronUpOutlineRegular size={14} />
              ) : (
                <>
                  <span className={css.disclosureIconIdle}>{icon}</span>
                  <IconChevronDownOutlineRegular size={14} className={css.disclosureChevronHover} />
                </>
              )}
            </span>
          )}
          <span className={css.disclosureTitle}>{title}</span>
          {subtitle && (
            <>
              <span className={css.sep} aria-hidden="true" />
              <span className={css.summary}>{subtitle}</span>
            </>
          )}
        </div>
        {rightControls && (
          <div className={css.rowRightControls} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
            {rightControls}
          </div>
        )}
      </div>
    )
  }

  /** Zero-height edge seams & scoped multi-selection stage for group children (U7). */
  const renderGroupChildren = (children: readonly ChainNodeView[], className: string): ReactElement => {
    const containerPath: readonly ChildStepRef[] = childStepPath ?? []
    const childScope: SelectionScope | null = effectiveOwnerPlacementId
      ? {
          kind: 'container',
          ownerPlacementId: effectiveOwnerPlacementId,
          containerPath,
        }
      : null
    const childScopeKey = childScope ? selectionScopeKey(childScope) : null
    const isThisScopeSelected = childScopeKey !== null && activeSelection?.scopeKey === childScopeKey
    const isThisScopeDragActive =
      childScopeKey !== null
      && seamDragState?.active === true
      && seamDragState.scopeKey === childScopeKey
    const childDragLo = isThisScopeDragActive ? Math.min(seamDragState.startSeam, seamDragState.currentSeam) : -1
    const childDragHi = isThisScopeDragActive ? Math.max(seamDragState.startSeam, seamDragState.currentSeam) : -1

    return (
      <div
        ref={childrenStageRef}
        className={className}
        data-scope-stage={childScopeKey ?? undefined}
      >
        {isThisScopeSelected && activeSelection && childScopeKey && (
          <TempSelectionStickyRail
            stageRef={childrenStageRef}
            scopeKey={childScopeKey}
            insideContainer
            startIndex={activeSelection.start}
            endIndex={activeSelection.end}
            count={activeSelection.count}
            pinnedCount={activeSelection.pinnedCount}
            allSelectedDirectlyPinned={activeSelection.allSelectedDirectlyPinned}
            busy={busy}
            layoutVersion={selectionLayoutVersion}
            onHoverIntent={onTempGroupPreviewChange}
            canSolidify={activeSelection.canSolidify}
            onSolidify={onSolidifySelection}
            onTogglePin={onTogglePinSelection}
            onCopy={onCopySelection}
            onDelete={onBatchDeleteSelection}
            onClear={onClearSelection}
          />
        )}

        {children.length === 0 ? (
          effectiveOwnerPlacementId && editable && childScope && childScopeKey ? (
            <div className={css.emptyGroupDropZone}>
              <Seam
                seamIndex={0}
                afterPlacementId={null}
                position="inline"
                insideContainer
                scopeKey={childScopeKey}
                isLast
                containerTitle={node.title}
                hasClipboard={hasClipboard}
                isActiveTarget={hoveredSeam?.scopeKey === childScopeKey && hoveredSeam.seamIndex === 0}
                isAnchor={seamAnchor?.scopeKey === childScopeKey && seamAnchor.seamIndex === 0}
                disabled={busy}
                onHoverSeam={(idx) =>
                  onHoverSeam(
                    idx === null
                      ? null
                      : {
                          scope: childScope,
                          scopeKey: childScopeKey,
                          seamIndex: idx,
                          containerNodeId: node.nodeId,
                          containerPath,
                        },
                  )
                }
                onSeamClick={(idx, e) =>
                  onSeamClick(
                    {
                      scope: childScope,
                      scopeKey: childScopeKey,
                      seamIndex: idx,
                      containerNodeId: node.nodeId,
                      containerPath,
                    },
                    e,
                  )
                }
                onInsert={(kind) =>
                  onInsertAtSeam(
                    {
                      kind: 'groupSeam',
                      ownerPlacementId: effectiveOwnerPlacementId,
                      containerNodeId: node.nodeId,
                      containerPath,
                      targetIndex: 0,
                    },
                    kind,
                  )
                }
                onPaste={() =>
                  onPasteAtSeam({
                    kind: 'groupSeam',
                    ownerPlacementId: effectiveOwnerPlacementId,
                    containerNodeId: node.nodeId,
                    containerPath,
                    targetIndex: 0,
                  })
                }
                {...(canDropAtTarget
                  ? {
                      canAcceptDrop: () =>
                        canDropAtTarget({
                          kind: 'groupSeam',
                          ownerPlacementId: effectiveOwnerPlacementId,
                          containerNodeId: node.nodeId,
                          containerPath,
                          targetIndex: 0,
                        }),
                    }
                  : {})}
                onDropReorder={() =>
                  onDropAtTarget({
                    kind: 'groupSeam',
                    ownerPlacementId: effectiveOwnerPlacementId,
                    containerNodeId: node.nodeId,
                    containerPath,
                    targetIndex: 0,
                  })
                }
              />
            </div>
          ) : null
        ) : (
          children.map((child, cIdx) => {
            const nextStepPath: readonly ChildStepRef[] = [
              ...(childStepPath ?? []),
              { index: cIdx, expectedNodeId: child.nodeId },
            ]
            const childOccKey = `${occurrenceKey}/c${cIdx}:${child.nodeId}`
            const childInSel =
              isThisScopeSelected
              && activeSelection !== null
              && cIdx >= activeSelection.start
              && cIdx <= activeSelection.end
            const childSelPos = !childInSel || !activeSelection
              ? 'none'
              : activeSelection.start === activeSelection.end
                ? 'single'
                : cIdx === activeSelection.start
                  ? 'first'
                  : cIdx === activeSelection.end
                    ? 'last'
                    : 'middle'
            const childInDrag = isThisScopeDragActive && cIdx >= childDragLo && cIdx < childDragHi
            const childPreview = childInSel && activeSelection
              ? activeSelection.previewIntent
              : hoverPreviewKey === childOccKey
                ? (hoverPreviewIntent ?? null)
                : null

            return (
              <div
                key={`${node.nodeId}:${child.nodeId}:${cIdx}`}
                className={css.groupChildItem}
                data-scope-key={childScopeKey ?? undefined}
                data-scope-index={cIdx}
              >
                {effectiveOwnerPlacementId && editable && childScope && childScopeKey && (
                  <Seam
                    seamIndex={cIdx}
                    afterPlacementId={null}
                    position="before"
                    insideContainer
                    scopeKey={childScopeKey}
                    containerTitle={node.title}
                    hasClipboard={hasClipboard}
                    isDragActive={Boolean(seamDragState?.active)}
                    isDragInRange={isThisScopeDragActive && cIdx >= childDragLo && cIdx <= childDragHi}
                    isActiveTarget={hoveredSeam?.scopeKey === childScopeKey && hoveredSeam.seamIndex === cIdx}
                    isAnchor={seamAnchor?.scopeKey === childScopeKey && seamAnchor.seamIndex === cIdx}
                    disabled={busy}
                    onHoverSeam={(idx) =>
                      onHoverSeam(
                        idx === null
                          ? null
                          : {
                              scope: childScope,
                              scopeKey: childScopeKey,
                              seamIndex: idx,
                              containerNodeId: node.nodeId,
                              containerPath,
                            },
                      )
                    }
                    onSeamDragStart={(idx, y, pid) => onSeamDragStart(childScope, idx, y, pid)}
                    onSeamPointerMove={(idx, y) => onSeamPointerMove(childScope, idx, y)}
                    onSeamPointerEnd={(idx, cancelled, y) => onSeamPointerEnd(childScope, idx, cancelled, y)}
                    onSeamClick={(idx, e) =>
                      onSeamClick(
                        {
                          scope: childScope,
                          scopeKey: childScopeKey,
                          seamIndex: idx,
                          containerNodeId: node.nodeId,
                          containerPath,
                        },
                        e,
                      )
                    }
                    onSelectAbove={(idx) => onSelectAbove(childScope, idx)}
                    onSelectBelow={(idx) => onSelectBelow(childScope, idx)}
                    onInsert={(kind) =>
                      onInsertAtSeam(
                        {
                          kind: 'groupSeam',
                          ownerPlacementId: effectiveOwnerPlacementId,
                          containerNodeId: node.nodeId,
                          containerPath,
                          targetIndex: cIdx,
                        },
                        kind,
                      )
                    }
                    onPaste={() =>
                      onPasteAtSeam({
                        kind: 'groupSeam',
                        ownerPlacementId: effectiveOwnerPlacementId,
                        containerNodeId: node.nodeId,
                        containerPath,
                        targetIndex: cIdx,
                      })
                    }
                    {...(canDropAtTarget
                      ? {
                          canAcceptDrop: () =>
                            canDropAtTarget({
                              kind: 'groupSeam',
                              ownerPlacementId: effectiveOwnerPlacementId,
                              containerNodeId: node.nodeId,
                              containerPath,
                              targetIndex: cIdx,
                            }),
                        }
                      : {})}
                    onDropReorder={() =>
                      onDropAtTarget({
                        kind: 'groupSeam',
                        ownerPlacementId: effectiveOwnerPlacementId,
                        containerNodeId: node.nodeId,
                        containerPath,
                        targetIndex: cIdx,
                      })
                    }
                  />
                )}
                <ContextBlock
                  {...props}
                  occurrenceKey={childOccKey}
                  node={child}
                  topIndex={undefined}
                  chatTurn={undefined}
                  afterPlacementId={null}
                  isLastTop={false}
                  isLastUser={false}
                  isLastAssistantInTurn={false}
                  insideGroup
                  ownerPlacementId={effectiveOwnerPlacementId}
                  childPath={currentChildPath}
                  childStepPath={nextStepPath}
                  childIndex={cIdx}
                  parentContainerId={node.nodeId}
                  blockScope={childScope ?? undefined}
                  blockIndex={cIdx}
                  selectedPosition={childSelPos}
                  dragSelecting={childInDrag}
                  jumpFlashing={false}
                  previewIntent={childPreview}
                />
                {effectiveOwnerPlacementId && editable && childScope && childScopeKey && cIdx === children.length - 1 && (
                  <Seam
                    seamIndex={children.length}
                    afterPlacementId={null}
                    position="after"
                    insideContainer
                    scopeKey={childScopeKey}
                    containerTitle={node.title}
                    isLast
                    hasClipboard={hasClipboard}
                    isDragActive={Boolean(seamDragState?.active)}
                    isDragInRange={isThisScopeDragActive && children.length >= childDragLo && children.length <= childDragHi}
                    isActiveTarget={hoveredSeam?.scopeKey === childScopeKey && hoveredSeam.seamIndex === children.length}
                    isAnchor={seamAnchor?.scopeKey === childScopeKey && seamAnchor.seamIndex === children.length}
                    disabled={busy}
                    onHoverSeam={(idx) =>
                      onHoverSeam(
                        idx === null
                          ? null
                          : {
                              scope: childScope,
                              scopeKey: childScopeKey,
                              seamIndex: idx,
                              containerNodeId: node.nodeId,
                              containerPath,
                            },
                      )
                    }
                    onSeamDragStart={(idx, y, pid) => onSeamDragStart(childScope, idx, y, pid)}
                    onSeamPointerMove={(idx, y) => onSeamPointerMove(childScope, idx, y)}
                    onSeamPointerEnd={(idx, cancelled, y) => onSeamPointerEnd(childScope, idx, cancelled, y)}
                    onSeamClick={(idx, e) =>
                      onSeamClick(
                        {
                          scope: childScope,
                          scopeKey: childScopeKey,
                          seamIndex: idx,
                          containerNodeId: node.nodeId,
                          containerPath,
                        },
                        e,
                      )
                    }
                    onSelectAbove={(idx) => onSelectAbove(childScope, idx)}
                    onInsert={(kind) =>
                      onInsertAtSeam(
                        {
                          kind: 'groupSeam',
                          ownerPlacementId: effectiveOwnerPlacementId,
                          containerNodeId: node.nodeId,
                          containerPath,
                          targetIndex: children.length,
                        },
                        kind,
                      )
                    }
                    onPaste={() =>
                      onPasteAtSeam({
                        kind: 'groupSeam',
                        ownerPlacementId: effectiveOwnerPlacementId,
                        containerNodeId: node.nodeId,
                        containerPath,
                        targetIndex: children.length,
                      })
                    }
                    {...(canDropAtTarget
                      ? {
                          canAcceptDrop: () =>
                            canDropAtTarget({
                              kind: 'groupSeam',
                              ownerPlacementId: effectiveOwnerPlacementId,
                              containerNodeId: node.nodeId,
                              containerPath,
                              targetIndex: children.length,
                            }),
                        }
                      : {})}
                    onDropReorder={() =>
                      onDropAtTarget({
                        kind: 'groupSeam',
                        ownerPlacementId: effectiveOwnerPlacementId,
                        containerNodeId: node.nodeId,
                        containerPath,
                        targetIndex: children.length,
                      })
                    }
                  />
                )}
              </div>
            )
          })
        )}
      </div>
    )
  }

  const renderBody = (): ReactElement => {
    if (isEditingThis && editingTarget && !isFoldBlock) {
      return (
        <BlockEditor
          node={node}
          sessionId={sessionId}
          insideGroup={insideGroup}
          busy={busy}
          {...(isInsideActiveGroupDraft && groupEdit
            ? { livePayloadGetterRef: groupEdit.livePayloadGetterRef }
            : {})}
          {...(editingTarget.initialToolFocus !== undefined
            ? { initialToolFocus: editingTarget.initialToolFocus }
            : {})}
          {...(!isInsideActiveGroupDraft && insideGroup && effectiveOwnerPlacementId && childStepPath && childStepPath.length > 0
            ? {
                onExpandToTopGroup: (payload: BlockEditPayload) =>
                  onExpandChildToTopGroup(
                    effectiveOwnerPlacementId,
                    childStepPath,
                    payload,
                    editingTarget.baseRevision,
                  ),
              }
            : {})}
          onOpenFile={(p) => openFile(p)}
          onCancel={onCancelEdit}
          onCommit={(action, payload) => onCommitSingleEdit(node, editingTarget, action, payload)}
          t={t}
        />
      )
    }

    if (node.kind === 'user' && preparedUser) {
      const firstLine = (preparedUser.text || node.title).split('\n')[0]?.slice(0, 80) || '用户消息'
      return collapsed ? (
        renderIntegratedDisclosureHeader({
          icon: <IconListPenOutlineRegular size={14} />,
          title: '用户',
          subtitle: firstLine,
          open: false,
          rightControls: renderFragmentActionCluster('编辑'),
        })
      ) : (
        <div
          className={`${msgCss.userRow} ${css.userBlockBody}`}
          data-actions-reveal="always"
        >
          {renderFactorySlot('conversation.chat.user.content', {
            content: preparedUser,
            loadImage,
            facts: EMPTY_TEXT_FACTS,
            interactive: true,
          })}
          <div
            className={css.userActionsRow}
            data-text-interaction-exclude=""
          >
            <MessageIconActions
              text={preparedUser.text}
              time={node.updatedAt}
              clock="start"
              trailingActions={renderMessageActionCluster('编辑', true, 'right')}
              t={t}
            />
          </div>
        </div>
      )
    }

    if (node.kind === 'context' && nativeContext) {
      const isContextOpen = !collapsed
      const handleContextOpenChange = (nextOpen: boolean): void => {
        onSetCollapsed(collapseKey, !nextOpen)
      }
      const rowEl = nativeContext.kind === 'turn-trigger'
        ? renderSlot(
            'conversation.chat.node',
            {
              node: nativeContext.chatNode,
              cwd,
              openFile,
              inspectCall,
              forkAt,
              loadImage,
              disclosureOpen: isContextOpen,
              onDisclosureOpenChange: handleContextOpenChange,
              leadingHandle: hostLeadingHandle,
            },
            { entryKey: 'turn-trigger', hookContext: nodeHookContext },
          )
        : renderSlot(
            'conversation.chat.node',
            {
              node: nativeContext.chatNode,
              cwd,
              openFile,
              inspectCall,
              forkAt,
              loadImage,
              disclosureOpen: isContextOpen,
              onDisclosureOpenChange: handleContextOpenChange,
              leadingHandle: hostLeadingHandle,
            },
            { entryKey: 'context', hookContext: nodeHookContext },
          )
      return (
        <div
          className={css.compactRowWrap}
          draggable={canDragBlock}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={handleTriggerContextMenu}
        >
          <div className={css.compactRowMain}>{rowEl}</div>
          <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
            {renderFragmentActionCluster('编辑上下文')}
          </div>
        </div>
      )
    }

    if (node.kind === 'assistant' && nativeAssistant && nativeTurnTail) {
      const preview = (node.effectiveText ?? node.body.text ?? node.title).split('\n')[0]?.slice(0, 80) || '助手回复'
      if (collapsed) {
        return renderIntegratedDisclosureHeader({
          icon: <IconBrowseOutlineRegular size={14} />,
          title: '助手',
          subtitle: preview,
          open: false,
          rightControls: renderFragmentActionCluster('编辑'),
        })
      }

      // U3 + U5: Final assistant reply keeps Edit always visible, placed immediately after Copy
      // (first in extraTailActions) with vertical floating Delete; fallback model hint stays at tail end.
      const isAlwaysVisibleReply = !insideGroup
      const editTailAction = renderMessageActionCluster('编辑', isAlwaysVisibleReply, 'vertical')
      const showFallbackModel = !node.origin?.messageId && Boolean(node.model?.model)
      const trailingModelHint = showFallbackModel
        ? <span className={css.fallbackModelHint}>• {node.model!.model}</span>
        : undefined
      const fallbackUsageAction = !nativeTurnTail.hasNativeUsage && node.estimatedTokens > 0
        ? <span className={css.fallbackTokenHint}>~{formatTokens(node.estimatedTokens)} tok</span>
        : undefined
      const tailActionsReveal: 'always' | 'hover' | undefined =
        isAlwaysVisibleReply || isLastTop ? 'always' : (nativeTurnTail.matchedLive ? undefined : 'hover')

      return (
        <div
          className={css.assistantBlockBody}
          data-actions-reveal={tailActionsReveal}
        >
          {renderSlot(
            'conversation.chat.node',
            { node: nativeAssistant, cwd, openFile, inspectCall, forkAt, loadImage },
            { entryKey: 'assistant-step', hookContext: nodeHookContext },
          )}
          <div className={css.assistantTailWrap} data-text-interaction-exclude="">
            {renderSlot(
              'conversation.chat.node',
              {
                node: nativeTurnTail.chatNode,
                cwd,
                openFile,
                inspectCall,
                forkAt,
                loadImage,
                ...(editTailAction !== null ? { extraTailActions: editTailAction } : {}),
                ...(trailingModelHint !== undefined ? { trailingTailActions: trailingModelHint } : {}),
                ...(fallbackUsageAction !== undefined ? { fallbackUsageAction } : {}),
                ...(tailActionsReveal !== undefined ? { tailActionsReveal } : {}),
              },
              { entryKey: 'turn-tail', hookContext: nodeHookContext },
            )}
          </div>
        </div>
      )
    }

    if (node.kind === 'reasoning') {
      return (
        <div
          className={css.compactRowWrap}
          draggable={canDragBlock}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={handleTriggerContextMenu}
        >
          <div className={css.compactRowMain}>
            {nativeReasoning !== null ? (
              <ControlledReasoningSlot
                leadingHandle={hostLeadingHandle}
                chatNode={nativeReasoning}
                open={!collapsed}
                onOpenChange={(nextOpen) => onSetCollapsed(collapseKey, !nextOpen)}
                renderSlot={renderSlot}
                useGroupAction={useGroupAction}
                cwd={cwd}
                openFile={openFile}
                inspectCall={inspectCall}
                forkAt={forkAt}
                loadImage={loadImage}
              />
            ) : (
              <span className={css.summary}>{node.title || '思考过程'}（空）</span>
            )}
          </div>
          <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
            {renderFragmentActionCluster('编辑思考')}
          </div>
        </div>
      )
    }

    if (node.kind === 'tool-pair') {
      return (
        <div
          className={css.compactRowWrap}
          draggable={canDragBlock}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={handleTriggerContextMenu}
        >
          <div className={css.compactRowMain}>
            {nativeToolPair !== null ? (
              <ControlledToolCallSlot
                leadingHandle={hostLeadingHandle}
                entry={nativeToolPair}
                open={!collapsed}
                onOpenChange={(nextOpen) => onSetCollapsed(collapseKey, !nextOpen)}
                renderSlot={renderSlot}
                useGroupAction={useGroupAction}
                cwd={cwd}
                openFile={openFile}
                inspectCall={inspectCall}
                forkAt={forkAt}
                loadImage={loadImage}
              />
            ) : (
              <span className={css.summary}>{node.title || '工具调用'}（无调用记录）</span>
            )}
          </div>
          <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
            {renderFragmentActionCluster('编辑工具')}
          </div>
        </div>
      )
    }

    if (node.kind === 'tool-exchange') {
      const hasCalls = nativeTools.length > 0
      const canEditLocal = editable && !node.implicit

      return (
        <div
          className={css.toolBlockWrap}
          draggable={canDragBlock}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={handleTriggerContextMenu}
        >
          {nativeToolAssistant !== null && (
            <div className={`${css.compactRowWrap} ${css.toolAssistantRow}`}>
              <div className={css.compactRowMain}>
                <ControlledReasoningSlot
                  chatNode={nativeToolAssistant}
                  open={!collapsed}
                  onOpenChange={(nextOpen) => onSetCollapsed(collapseKey, !nextOpen)}
                  leadingHandle={nativeToolHasReasoning && hostLeadingHandle ? {
                    ...hostLeadingHandle,
                    buttonProps: {
                      ...hostLeadingHandle.buttonProps,
                      onClick: (event) => handleTriggerClick(event, { key: collapseKey, open: !collapsed }),
                    },
                  } : undefined}
                  renderSlot={renderSlot}
                  useGroupAction={useGroupAction}
                  cwd={cwd}
                  openFile={openFile}
                  inspectCall={inspectCall}
                  forkAt={forkAt}
                  loadImage={loadImage}
                />
              </div>
              <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
                {hasCalls ? (
                  canEditLocal && (
                    <Tooltip label={t('contextOs.editReasoningAndNotes')} side="bottom">
                      <button
                        type="button"
                        className={`${css.rowIconBtn} ${css.rowHoverUtilityBtn}`}
                        disabled={busy}
                        aria-label={t('contextOs.editReasoningAndNotes')}
                        onMouseEnter={() => handleEditHover(true)}
                        onMouseLeave={() => handleEditHover(false)}
                        onFocus={() => handleEditHover(true)}
                        onBlur={() => handleEditHover(false)}
                        onClick={() => {
                          handleEditHover(false)
                          openEditorWithFocus({ section: 'assistant' })
                        }}
                      >
                        <IconEditOutlineRegular size={14} />
                      </button>
                    </Tooltip>
                  )
                ) : (
                  renderFragmentActionCluster(t('contextOs.editReasoningAndNotes'), () => openEditorWithFocus({ section: 'assistant' }))
                )}
              </div>
            </div>
          )}
          {hasCalls ? (
            <div className={css.toolListWrap}>
              {nativeTools.map((entry, idx) => {
                const callKey = makeToolCallCollapseKey(collapseKey, entry.callId)
                const callOpen = collapsedMap[callKey] !== undefined ? !collapsedMap[callKey]! : false
                return (
                  <div
                    key={entry.callId}
                    className={css.compactRowWrap}
                  >
                    <div className={css.compactRowMain}>
                      <ControlledToolCallSlot
                        leadingHandle={hostLeadingHandle ? {
                          ...hostLeadingHandle,
                          buttonProps: {
                            ...hostLeadingHandle.buttonProps,
                            onClick: (event) => handleTriggerClick(event, { key: callKey, open: callOpen }),
                          },
                        } : undefined}
                        entry={entry}
                        open={callOpen}
                        onOpenChange={(nextOpen) => onSetCollapsed(callKey, !nextOpen)}
                        renderSlot={renderSlot}
                        useGroupAction={useGroupAction}
                        cwd={cwd}
                        openFile={openFile}
                        inspectCall={inspectCall}
                        forkAt={forkAt}
                        loadImage={loadImage}
                      />
                    </div>
                    <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
                      {idx === 0 ? (
                        renderFragmentActionCluster('编辑工具', () => openEditorWithFocus({ section: 'call', callId: entry.callId }))
                      ) : canEditLocal ? (
                        <Tooltip label={t('contextOs.editToolNamed', { name: entry.chatNode.data.root.name })} side="bottom">
                          <button
                            type="button"
                            className={`${css.rowIconBtn} ${css.rowHoverUtilityBtn}`}
                            disabled={busy}
                            aria-label={t('contextOs.editToolNamed', { name: entry.chatNode.data.root.name })}
                            onMouseEnter={() => handleEditHover(true)}
                            onMouseLeave={() => handleEditHover(false)}
                            onFocus={() => handleEditHover(true)}
                            onBlur={() => handleEditHover(false)}
                            onClick={() => {
                              handleEditHover(false)
                              openEditorWithFocus({ section: 'call', callId: entry.callId })
                            }}
                          >
                            <IconEditOutlineRegular size={14} />
                          </button>
                        </Tooltip>
                      ) : null}
                    </div>
                  </div>
                )
              })}
            </div>
          ) : nativeToolAssistant === null ? (
            <div>
              {renderIntegratedDisclosureHeader({
                icon: <IconApiOutlineRegular size={14} />,
                title: node.title || '工具交互',
                open: !collapsed,
                rightControls: renderFragmentActionCluster('编辑工具'),
              })}
              {!collapsed && (
                <div className={css.disclosureBody}>
                  <MarkdownText text={node.effectiveText ?? node.body.text ?? '(无调用记录)'} labels={mdLabels} />
                </div>
              )}
            </div>
          ) : null}
        </div>
      )
    }

    if (node.kind === 'summary' && node.fold) {
      const fold = node.fold
      const effectiveFoldCollapsed = isEditingThis ? false : collapsed
      const pinnedChildren = fold.pinnedChildren
      const metaParts: string[] = [`覆盖 ${fold.totalSourceCount} 项`]
      if (pinnedChildren.length > 0) {
        metaParts.push(`含 ${pinnedChildren.length} 项钉住`)
      }
      if (node.estimatedTokens > 0) {
        metaParts.push(`~${formatTokens(node.estimatedTokens)} tok`)
      }
      const metaText = metaParts.join(' · ')

      const openFoldSummaryEditor = (): void => {
        if (!editable || busy || node.implicit) return
        if (collapsed) {
          onSetCollapsed(collapseKey, false)
        }
        setFoldEditTitle(node.title)
        setFoldEditText(node.effectiveText ?? node.body.text ?? '')
        openEditor()
      }

      const submitFoldSummaryEdit = (): void => {
        if (!editingTarget || busy) return
        const finalTitle = foldEditTitle.trim() || '上下文摘要'
        void onCommitSingleEdit(
          node,
          { ...editingTarget, placementId: undefined },
          { mode: 'save', triggerRun: false },
          { title: finalTitle, text: foldEditText },
        )
      }

      return (
        <div
          className={isEditingThis ? `${css.turnProcessWrap} ${css.turnProcessWrapEditing} ${css.foldBlockWrap}` : `${css.turnProcessWrap} ${css.foldBlockWrap}`}
          data-fold-block={fold.foldId}
          data-fold-stale={fold.stale ? 'true' : undefined}
        >
          <div
            className={`${css.turnProcessBarRow} ${css.foldBarRow}`}
            data-open={!effectiveFoldCollapsed || undefined}
            onContextMenu={handleTriggerContextMenu}
          >
            <button
              type="button"
              className={`${turnProcessCss.root} ${css.turnProcessBtn} ${css.foldHeaderBtn}`}
              data-open={!effectiveFoldCollapsed || undefined}
              aria-expanded={!effectiveFoldCollapsed}
              title="点击折叠/展开压缩块"
              onClick={handleTriggerClick}
            >
              <IconDataOutlineRegular size={14} className={css.foldLeadIcon} aria-hidden="true" />
              <span className={turnProcessCss.label}>{node.title || '上下文摘要'}</span>
              <span className={css.turnProcessMeta}> · {metaText}</span>
              <span
                className={css.turnProcessChevronHit}
                onMouseEnter={(e) => scheduleOpenMenuAt(e.currentTarget)}
                onMouseLeave={scheduleCloseMenu}
              >
                <IconChevronDownOutlineRegular className={turnProcessCss.chevron} />
              </span>
            </button>

            <div
              className={`${css.turnProcessRight} ${css.foldHeaderRight}`}
              data-text-interaction-exclude=""
              onClick={(e) => e.stopPropagation()}
            >
              {fold.stale && (
                <Tooltip
                  label={
                    fold.missingSourceCount > 0
                      ? `压缩原文在其他分支有改动（缺 ${fold.missingSourceCount} 项）`
                      : '压缩原文在其他分支有改动'
                  }
                  side="bottom"
                >
                  <span
                    className={css.foldStaleBadge}
                    data-fold-stale-badge="true"
                  >
                    <IconWarningOutlineRegular size={12} aria-hidden="true" />
                    <span>
                      {fold.missingSourceCount > 0 ? `缺 ${fold.missingSourceCount} 项` : '来源有变'}
                    </span>
                  </span>
                </Tooltip>
              )}

              {editable && onUnfoldFold && (
                <Tooltip label="解压并恢复原文到当前上下文" side="bottom">
                  <button
                    type="button"
                    className={`${css.rowIconBtn} ${css.rowHoverUtilityBtn} ${css.foldIconActionBtn}`}
                    disabled={busy}
                    aria-label="解压"
                    onClick={() => onUnfoldFold(fold.foldId)}
                  >
                    <IconUnarchiveOutlineRegular size={14} aria-hidden="true" />
                  </button>
                </Tooltip>
              )}

              {!isEditingThis && renderFragmentActionCluster('编辑摘要', openFoldSummaryEditor)}
            </div>
          </div>

          {/* Level 0 (Collapsed): stack crossed branch dot rows directly BELOW the fold horizontal rule */}
          {effectiveFoldCollapsed && fold.crossedBranches.length > 0 && (
            <div className={css.foldStackedBranches} data-fold-stacked-branches={fold.foldId}>
              {fold.crossedBranches.map((branch) => {
                const activeIdx = branch.activeSiblingId
                  ? Math.max(0, branch.siblings.findIndex((s) => s.id === branch.activeSiblingId))
                  : 0
                return (
                  <InlineBranchRow
                    key={branch.forkPlacementId}
                    forkPlacementId={branch.forkPlacementId}
                    items={branch.siblings}
                    activeIndex={activeIdx}
                    foldId={fold.foldId}
                    forkTitle={branch.forkNodeTitle}
                    compact
                    disabled={busy}
                    onSelectTip={onSwitchBranch}
                  />
                )
              })}
            </div>
          )}

          {/* Level 1 (Expanded): Summary first (bounded scrollable, dsh-meme exempt), pinned items collapsed to single rows */}
          {!effectiveFoldCollapsed && (() => {
            const summaryTextBody = node.effectiveText ?? node.body.text ?? ''

            // Identify nested pinned child folds rendered inside pinnedChildren so their branches
            // migrate recursively to those child folds instead of duplicating here (global uniqueness).
            const renderedPinnedChildFoldIds = new Set<string>()
            for (const pc of pinnedChildren) {
              if (pc.fold?.foldId) renderedPinnedChildFoldIds.add(pc.fold.foldId)
            }
            const directCrossedBranches = fold.crossedBranches.filter(
              (b) => !b.ownerChildFoldId || !renderedPinnedChildFoldIds.has(b.ownerChildFoldId),
            )
            const branchesBySlot = new Map<number, typeof directCrossedBranches>()
            for (const branch of directCrossedBranches) {
              const rawSlot = branch.afterPinnedIndex ?? -1
              const clampedSlot = Math.max(-1, Math.min(pinnedChildren.length - 1, rawSlot))
              const list = branchesBySlot.get(clampedSlot) ?? []
              list.push(branch)
              branchesBySlot.set(clampedSlot, list)
            }
            const renderCompactBranchRow = (branch: (typeof fold.crossedBranches)[number]): ReactElement => {
              const activeIdx = branch.activeSiblingId
                ? Math.max(0, branch.siblings.findIndex((s) => s.id === branch.activeSiblingId))
                : 0
              return (
                <InlineBranchRow
                  key={branch.forkPlacementId}
                  forkPlacementId={branch.forkPlacementId}
                  items={branch.siblings}
                  activeIndex={activeIdx}
                  foldId={fold.foldId}
                  forkTitle={branch.forkNodeTitle}
                  compact
                  disabled={busy}
                  onSelectTip={onSwitchBranch}
                />
              )
            }
            const renderSlotBranches = (slotIdx: number): ReactElement | null => {
              const list = branchesBySlot.get(slotIdx)
              if (!list || list.length === 0) return null
              return (
                <div className={css.foldSlotBranches}>
                  {list.map(renderCompactBranchRow)}
                </div>
              )
            }

            const togglePinnedGroup = (fromEl: HTMLElement): void => {
              const flowRoot = (fromEl.closest('[data-context-flow-root]') as HTMLElement | null) ?? fromEl
              flipRegistry.snapshot(flowRoot)
              if (!pinnedGroupExpanded) {
                // First reveal opens each pinned item's own body (nested pinned folds keep starting at Level 0).
                pinnedChildren.forEach((pc, pIdx) => {
                  if (pc.fold) return
                  const childKey = makeBlockCollapseKey(pc, true, `fold:${fold.foldId}`, [
                    { index: pIdx, expectedNodeId: pc.nodeId },
                  ])
                  if (collapsedMap[childKey] === undefined) onSetCollapsed(childKey, false)
                })
              }
              onSetCollapsed(pinnedGroupKey, pinnedGroupExpanded)
            }

            return (
              <div className={`${css.turnProcessChildren} ${css.foldChildren}`}>
                {/* P5R2-6: Summary is primary at Level 1 — custom bounded scrollable region with dsh-meme exemption */}
                <div
                  className={css.foldSummaryPanel}
                  data-fold-summary-body="true"
                  data-fold-summary-open="true"
                >
                  {isEditingThis && editingTarget ? (
                    <div
                      className={css.foldInlineEditor}
                      data-fold-summary-editor="true"
                      data-text-interaction-exclude=""
                      onClick={(e) => e.stopPropagation()}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault()
                          e.stopPropagation()
                          if (!busy) onCancelEdit()
                        } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault()
                          e.stopPropagation()
                          submitFoldSummaryEdit()
                        }
                      }}
                    >
                      <input
                        type="text"
                        className={css.editorInput}
                        value={foldEditTitle}
                        disabled={busy}
                        aria-label="摘要标题"
                        placeholder="摘要标题"
                        onChange={(e) => setFoldEditTitle(e.target.value)}
                      />
                      <textarea
                        className={css.editorTextarea}
                        rows={5}
                        value={foldEditText}
                        disabled={busy}
                        aria-label="摘要正文"
                        placeholder="编辑压缩摘要 Markdown 正文..."
                        onChange={(e) => setFoldEditText(e.target.value)}
                      />
                      <div className={css.foldInlineEditorActions}>
                        <span className={css.editHint}>Esc 取消 · Ctrl/⌘ + Enter 保存</span>
                        <div className={css.matrix}>
                          <button
                            type="button"
                            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                            disabled={busy}
                            onClick={onCancelEdit}
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
                            disabled={busy || foldEditText.trim().length === 0}
                            onClick={submitFoldSummaryEdit}
                          >
                            保存
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={css.foldSummaryScroll}
                      data-variant="others"
                    >
                      <MarkdownText text={summaryTextBody || '(空摘要)'} labels={mdLabels} />
                    </div>
                  )}
                </div>

                {/* P5R3-2: Level 1 folds ALL pinned items into one summary row (crossed branch dots stacked
                    right below it); clicking the row toggles every pinned item at once (Level 2), laying them
                    out in true topological order with branch rows dropped into their real slots. */}
                {pinnedChildren.length === 0 ? (
                  fold.crossedBranches.length > 0 && (
                    <div className={css.foldStackedBranches} data-fold-stacked-branches={fold.foldId}>
                      {fold.crossedBranches.map(renderCompactBranchRow)}
                    </div>
                  )
                ) : (
                  <div
                    className={css.foldPinnedList}
                    data-fold-pinned-list="true"
                    data-fold-pinned-group-open={pinnedGroupExpanded ? 'true' : 'false'}
                  >
                    <button
                      type="button"
                      className={css.foldPinnedCollapseRow}
                      data-fold-pinned-group={fold.foldId}
                      aria-expanded={pinnedGroupExpanded}
                      data-open={pinnedGroupExpanded || undefined}
                      title={pinnedGroupExpanded ? '收起全部钉住内容' : '展开全部钉住内容'}
                      onClick={(e) => {
                        e.stopPropagation()
                        togglePinnedGroup(e.currentTarget)
                      }}
                    >
                      <span className={css.foldPinnedPinBtn} aria-hidden="true">
                        <IconPinFillRegular size={12} aria-hidden="true" />
                      </span>
                      <span className={css.foldPinnedPreviewText}>{pinnedChildren.length} 项钉住内容</span>
                      <IconChevronDownOutlineRegular
                        size={12}
                        className={[
                          css.foldPinnedChevron,
                          pinnedGroupExpanded ? css.foldPinnedChevronOpen : '',
                        ].filter(Boolean).join(' ')}
                        aria-hidden="true"
                      />
                    </button>
                    {pinnedGroupExpanded ? (
                      <div className={css.foldPinnedExpandedBody} data-fold-pinned-group-body={fold.foldId}>
                        {renderSlotBranches(-1)}
                        {pinnedChildren.map((pinnedChild, pIdx) => {
                          const pinnedOccKey = `${occurrenceKey}/pin:${pIdx}:${pinnedChild.fold?.foldId ?? pinnedChild.nodeId}`
                          const pinnedStepPath: readonly ChildStepRef[] = [
                            { index: pIdx, expectedNodeId: pinnedChild.nodeId },
                          ]
                          return (
                            <div key={pinnedOccKey} className={css.foldPinnedSlot}>
                              {pinnedChild.fold ? (
                                <div
                                  className={css.foldPinnedRow}
                                  data-fold-pinned-item={pinnedChild.nodeId}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <button
                                    type="button"
                                    className={css.foldPinnedPinBtn}
                                    aria-label="已钉住嵌套压缩块（当前分支需先解压外层压缩块后才可取消钉住）"
                                    title="当前分支需先解压压缩块后才可取消钉住"
                                    onClick={(e) => {
                                      e.stopPropagation()
                                      onShowToast?.('当前分支需先解压压缩块后才可取消钉住')
                                    }}
                                  >
                                    <IconPinFillRegular size={12} aria-hidden="true" />
                                  </button>
                                  <div className={css.foldPinnedRowBody}>
                                    <ContextBlock
                                      {...props}
                                      occurrenceKey={pinnedOccKey}
                                      node={pinnedChild}
                                      topIndex={undefined}
                                      chatTurn={undefined}
                                      afterPlacementId={null}
                                      isLastTop={false}
                                      isLastUser={false}
                                      isLastAssistantInTurn={false}
                                      insideGroup
                                      inFoldPinned
                                      ownerPlacementId={`fold:${fold.foldId}`}
                                      childPath={[node.nodeId]}
                                      childStepPath={pinnedStepPath}
                                      childIndex={pIdx}
                                      parentContainerId={node.nodeId}
                                      blockScope={undefined}
                                      blockIndex={undefined}
                                      editable={false}
                                      editingTarget={null}
                                      groupEdit={null}
                                      selectedPosition="none"
                                      dragSelecting={false}
                                      jumpFlashing={false}
                                      previewIntent={null}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <FoldPinnedItemBody
                                  pinnedChild={pinnedChild}
                                  pinnedOccKey={pinnedOccKey}
                                  pinnedStepPath={pinnedStepPath}
                                  pIdx={pIdx}
                                  parentFoldId={fold.foldId}
                                  parentNodeId={node.nodeId}
                                  parentProps={props}
                                />
                              )}
                              {renderSlotBranches(pIdx)}
                            </div>
                          )
                        })}
                      </div>
                    ) : fold.crossedBranches.length > 0 && (
                      <div className={css.foldStackedBranches} data-fold-stacked-branches={fold.foldId}>
                        {fold.crossedBranches.map(renderCompactBranchRow)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })()}
        </div>
      )
    }

    if (node.kind === 'summary' && nativeCompaction) {
      const hasUnfold = editable && Boolean(node.placementId) && Boolean(node.foldedPlacementIds?.length || node.sources?.length)
      return (
        <div
          className={css.compactRowWrap}
          draggable={canDragBlock}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onContextMenu={handleTriggerContextMenu}
        >
          <div className={css.compactRowMain}>
            <CompactionItem
              node={nativeCompaction}
              title={node.title}
              t={t}
              open={!collapsed}
              onOpenChange={(nextOpen) => onSetCollapsed(collapseKey, !nextOpen)}
            />
          </div>
          <div className={css.compactRowRight} data-text-interaction-exclude="" onClick={(e) => e.stopPropagation()}>
            {hasUnfold && (
              <button
                type="button"
                className={`${css.btn} ${css.btnSm} ${css.btnGhost} ${css.rowHoverUtilityBtn}`}
                disabled={busy}
                onClick={() => onUnfoldSummary(node.placementId!)}
              >
                解压
              </button>
            )}
            {renderFragmentActionCluster('编辑摘要')}
          </div>
        </div>
      )
    }

    if (node.kind === 'container') {
      const children = node.children ?? []
      const durationParts = isTurnProcessGroup && turnProcessDurationMs !== undefined
        ? formatRunDuration(turnProcessDurationMs, t)
        : undefined
      const customTitle = node.title.trim()
      const isGenericProcessTitle =
        isTurnProcessGroup && (
          customTitle === ''
          || customTitle === '分组'
          || customTitle === '过程'
          || /^组\s*\(\d+\s*项\)$/.test(customTitle)
          || /^已完成/.test(customTitle)
        )
      const displayTitleText = isTurnProcessGroup ? customTitle : (customTitle || '分组')
      const metaParts: string[] = []
      if (!isGenericProcessTitle || durationParts !== undefined || children.length === 0) {
        if (!titleAlreadyHasCount(displayTitleText, children.length)) {
          metaParts.push(`${children.length} 项`)
        }
      }
      metaParts.push(`~${formatTokens(node.estimatedTokens)} tok`)
      const metaText = metaParts.join(' · ')

      // All container groups (auto turn-process, user solidified groups, nested sub-groups)
      // share the same frameless horizontal-rule + indented left-guide layout (U13).
      // In-place group edit (U14) adds only a thin outline and swaps the top-right action slot
      // without replacing renderGroupChildren, Seams, selection, or drag-and-drop.
      const effectiveGroupCollapsed = isGroupEditingThis ? false : collapsed
      const isEditingHeader = isGroupEditingThis || isInlineSubgroupTitleEditing

      return (
        <div
          className={isGroupEditingThis ? `${css.turnProcessWrap} ${css.turnProcessWrapEditing}` : css.turnProcessWrap}
          data-container-style="unified"
          data-group-edit-frame={isGroupEditingThis ? 'true' : undefined}
          onKeyDown={isGroupEditingThis && groupEdit ? (e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              if (!busy) groupEdit.onCancel()
              return
            }
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              if (!busy) groupEdit.onCommit({ mode: 'save', triggerRun: false })
            }
          } : undefined}
        >
          <div
            className={isEditingHeader ? `${css.turnProcessBarRow} ${css.turnProcessBarRowEditing}` : css.turnProcessBarRow}
            data-open={!effectiveGroupCollapsed || undefined}
            draggable={!isEditingHeader && canDragBlock}
            onDragStart={!isEditingHeader ? handleDragStart : undefined}
            onDragEnd={!isEditingHeader ? handleDragEnd : undefined}
            onContextMenu={(e) => {
              if (e.target instanceof HTMLInputElement) return
              handleTriggerContextMenu(e)
            }}
          >
            {isGroupEditingThis && groupEdit ? (
              <div
                className={css.turnProcessEditTitleWrap}
                data-text-interaction-exclude=""
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  className={css.groupEditTitleInput}
                  value={groupEdit.title}
                  onChange={(e) => groupEdit.onChangeTitle(e.target.value)}
                  placeholder={insideGroup ? '子组标题' : '固化组标题'}
                  aria-label={insideGroup ? '子组标题' : '固化组标题'}
                />
                <span className={css.turnProcessMeta}>
                  {children.length} 项 · ~{formatTokens(node.estimatedTokens)} tok
                </span>
              </div>
            ) : isInlineSubgroupTitleEditing && groupEdit ? (
              <div
                className={css.turnProcessEditTitleWrap}
                data-text-interaction-exclude=""
                onClick={(e) => e.stopPropagation()}
              >
                <input
                  type="text"
                  className={css.groupEditTitleInput}
                  value={node.title}
                  autoFocus
                  onChange={(e) => groupEdit.onChangeSubgroupTitle(node.nodeId, e.target.value)}
                  onBlur={() => groupEdit.onCloseInlineSubgroupTitle()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === 'Escape') {
                      e.preventDefault()
                      e.stopPropagation()
                      groupEdit.onCloseInlineSubgroupTitle()
                    }
                  }}
                  placeholder="子组标题"
                  aria-label="子组标题"
                />
                <span className={css.turnProcessMeta}>
                  {children.length} 项 · ~{formatTokens(node.estimatedTokens)} tok
                </span>
              </div>
            ) : (
              <button
                type="button"
                className={`${turnProcessCss.root} ${css.turnProcessBtn}`}
                data-open={!effectiveGroupCollapsed || undefined}
                aria-expanded={!effectiveGroupCollapsed}
                title={hasHandleMenuItems ? '点击折叠/展开 · 拖拽移动 · 右键打开菜单' : '点击折叠/展开'}
                onClick={handleTriggerClick}
              >
                <span className={turnProcessCss.label}>
                  {isTurnProcessGroup && isGenericProcessTitle ? (
                    durationParts !== undefined ? (
                      <>
                        {t('message.turnProcess.took')}
                        {durationParts.map((part, index) => (
                          <span key={index} className={part.numeric ? turnProcessCss.durationNumber : undefined}>
                            {part.text}
                          </span>
                        ))}
                      </>
                    ) : children.length > 0 ? (
                      `${t('message.turnProcess.worked')} · ${children.length} 步`
                    ) : (
                      t('message.turnProcess.worked')
                    )
                  ) : (
                    displayTitleText
                  )}
                </span>
                {metaText && (
                  <span className={css.turnProcessMeta}> · {metaText}</span>
                )}
                <span
                  className={css.turnProcessChevronHit}
                  onMouseEnter={(e) => scheduleOpenMenuAt(e.currentTarget)}
                  onMouseLeave={scheduleCloseMenu}
                >
                  <IconChevronDownOutlineRegular className={turnProcessCss.chevron} />
                </span>
              </button>
            )}

            <div
              className={css.turnProcessRight}
              data-group-edit-actions={isGroupEditingThis ? 'true' : undefined}
              data-text-interaction-exclude=""
              onClick={(e) => e.stopPropagation()}
            >
              {isGroupEditingThis && groupEdit ? (
                !insideGroup ? (
                  <ActionMatrix2x2
                    nodeKind="container"
                    busy={busy}
                    inline
                    placement="header"
                    align="end"
                    onSelect={groupEdit.onCommit}
                    onCancel={groupEdit.onCancel}
                  />
                ) : (
                  <div
                    className={`${css.editActions} ${css.editActionsInline} ${css.editActionsEnd}`}
                    data-actions-placement="header"
                    data-actions-align="end"
                  >
                    <div className={css.matrix}>
                      <button
                        type="button"
                        className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                        disabled={busy}
                        title="取消编辑 (Esc)"
                        onClick={groupEdit.onCancel}
                      >
                        取消
                      </button>
                      <button
                        type="button"
                        className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
                        disabled={busy}
                        title="保存子组修改 (Ctrl/Cmd+Enter)"
                        onClick={() => groupEdit.onCommit({ mode: 'save', triggerRun: false })}
                      >
                        保存
                      </button>
                    </div>
                  </div>
                )
              ) : isInlineSubgroupTitleEditing && groupEdit ? (
                <button
                  type="button"
                  className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => groupEdit.onCloseInlineSubgroupTitle()}
                >
                  完成
                </button>
              ) : (
                renderFragmentActionCluster('编辑组')
              )}
            </div>
          </div>
          {!effectiveGroupCollapsed && renderGroupChildren(children, css.turnProcessChildren ?? '')}
        </div>
      )
    }

    // system / runtime-context / file-ref / note -> integrated native-rhythm disclosure row
    const textBody = node.effectiveText ?? node.body.text ?? ''
    const subtitleParts: string[] = []
    if (node.fileRef?.path) subtitleParts.push(`${node.fileRef.path} (${node.fileRef.mode})`)
    if (node.kind === 'runtime-context' && node.managed) {
      subtitleParts.push(node.managed === 'locked' ? '已锁定' : '自动同步')
    }
    if (node.implicit) subtitleParts.push('隐式注入')
    subtitleParts.push(`~${formatTokens(node.estimatedTokens)} tok`)

    return (
      <div className={css.disclosureWrap}>
        {renderIntegratedDisclosureHeader({
          icon: disclosureIconForKind(node.kind),
          title: node.title || kindLabel(node.kind),
          subtitle: subtitleParts.join(' · '),
          open: !collapsed,
          rightControls: (
            <>
              {node.fileRef?.path && (
                <Tooltip label={`打开文件：${node.fileRef.path}`} side="bottom">
                  <button
                    type="button"
                    className={`${css.rowIconBtn} ${css.rowHoverUtilityBtn}`}
                    aria-label="打开文件"
                    onClick={() => openFile(node.fileRef!.path)}
                  >
                    <IconRightUpOutlineRegular size={14} />
                  </button>
                </Tooltip>
              )}
              {renderFragmentActionCluster('编辑')}
            </>
          ),
        })}
        {!collapsed && (
          <div className={css.disclosureBody}>
            <MarkdownText text={textBody || '(空)'} labels={mdLabels} />
          </div>
        )}
      </div>
    )
  }

  const resolvedTopTurn = !insideGroup ? (chatTurn ?? node.origin?.turn) : undefined
  const foldSwitchPhase =
    !insideGroup
    && isFoldBlock
    && node.fold
    && branchSwitch !== null
    && branchSwitch.mode === 'fold'
    && node.fold.crossedBranches.some((b) => b.forkPlacementId === branchSwitch.forkPlacementId)
      ? branchSwitch.phase
      : undefined

  const isPinnedUserInFold = inFoldPinned && node.kind === 'user' && Boolean(node.placementId)

  const emitOwnFlowHover = (): void => {
    if (!insideGroup) {
      if (isFoldBlock && node.fold) {
        const coveredPids = new Set<string>(node.fold.coveredPlacementIds ?? [])
        collectPinnedPlacementIdsRecursive(node.fold.pinnedChildren, coveredPids)
        setLinkedHover({
          source: 'flow',
          kind: 'fold',
          foldId: node.fold.foldId,
          occurrenceKey,
          coveredPlacementIds: coveredPids,
          crossedForkIds: new Set(node.fold.crossedBranches.map((b) => b.forkPlacementId)),
          commitTipPlacementId: node.fold.commitTipPlacementId,
        })
      } else {
        setLinkedHover({
          source: 'flow',
          kind: 'block',
          occurrenceKey,
          ...(node.placementId !== undefined ? { placementId: node.placementId } : {}),
          ...(resolvedTopTurn !== undefined ? { turn: resolvedTopTurn } : {}),
        })
      }
    } else if (isPinnedUserInFold && node.placementId) {
      setLinkedHover({
        source: 'flow',
        kind: 'block',
        occurrenceKey,
        placementId: node.placementId,
      })
    }
  }

  return (
    <div
      ref={blockRef}
      className={blockClasses}
      data-context-block={occurrenceKey}
      data-chat-anchor-key={occurrenceKey}
      data-chat-flow-key={occurrenceKey}
      {...(node.placementId ? { 'data-placement-id': node.placementId } : {})}
      {...(node.fold?.foldId || node.foldId ? { 'data-fold-id': node.fold?.foldId ?? node.foldId } : {})}
      {...(!insideGroup && topIndex !== undefined
        ? { 'data-top-block-index': topIndex, 'data-scope-key': 'root', 'data-scope-index': topIndex }
        : {})}
      data-context-node={node.nodeId}
      data-context-kind={node.kind}
      data-linked-hover={blockHighlight.isLinkedHover ? 'true' : undefined}
      data-fold-switch-phase={foldSwitchPhase}
      {...(resolvedTopTurn !== undefined ? { 'data-chat-turn': resolvedTopTurn } : {})}
      onPointerEnter={!insideGroup || isPinnedUserInFold ? () => {
        emitOwnFlowHover()
      } : undefined}
      onPointerOver={!insideGroup ? (e) => {
        const targetEl = e.target instanceof HTMLElement ? e.target : null
        if (targetEl?.closest('[data-inline-branch-row]')) return
        if (isFoldBlock && targetEl?.closest('[data-fold-pinned-body] [data-context-kind="user"]')) return
        const cur = highlight.state.linkedHover
        if (isFoldBlock && node.fold) {
          if (cur?.source === 'flow' && cur.kind === 'fold' && cur.foldId === node.fold.foldId) return
        } else if (cur?.source === 'flow' && cur.kind === 'block' && cur.occurrenceKey === occurrenceKey) {
          return
        }
        emitOwnFlowHover()
      } : undefined}
      onPointerLeave={!insideGroup ? () => {
        clearLinkedHoverIfSource('flow')
      } : isPinnedUserInFold ? (e) => {
        if (e.relatedTarget instanceof Node) {
          const parentFold = blockRef.current?.closest('[data-fold-id]')
          if (parentFold && parentFold.contains(e.relatedTarget)) return
        }
        clearLinkedHoverIfSource('flow')
      } : undefined}
      onMouseOver={(e) => {
        if (inFoldPinned) return
        const owner = (e.target as HTMLElement | null)?.closest('[data-context-block]')
        if (owner === blockRef.current) {
          retainHandle()
        } else {
          releaseHandleSoon()
        }
      }}
      onMouseLeave={inFoldPinned ? undefined : releaseHandleSoon}
      onClick={(e) => {
        if (inFoldPinned) return
        if (effectiveBlockScope && effectiveBlockIndex !== undefined) {
          onBlockClick(effectiveBlockScope, effectiveBlockIndex, e)
        }
      }}
    >
      {/* Top seam inside .blockItem (zero flex height) */}
      {!insideGroup && editable && topIndex !== undefined && (
        <Seam
          seamIndex={topIndex}
          afterPlacementId={afterPlacementId}
          position="before"
          scopeKey="root"
          hasClipboard={hasClipboard}
          isDragActive={Boolean(seamDragState?.active)}
          isDragInRange={isRootDragActive && topIndex >= rootDragLo && topIndex <= rootDragHi}
          isActiveTarget={hoveredSeam?.scopeKey === 'root' && hoveredSeam.seamIndex === topIndex}
          isAnchor={seamAnchor?.scopeKey === 'root' && seamAnchor.seamIndex === topIndex}
          disabled={busy}
          onHoverSeam={(idx) =>
            onHoverSeam(idx === null ? null : { scope: ROOT_SCOPE, scopeKey: 'root', seamIndex: idx })
          }
          onSeamDragStart={(idx, y, pid) => onSeamDragStart(ROOT_SCOPE, idx, y, pid)}
          onSeamPointerMove={(idx, y) => onSeamPointerMove(ROOT_SCOPE, idx, y)}
          onSeamPointerEnd={(idx, cancelled, y) => onSeamPointerEnd(ROOT_SCOPE, idx, cancelled, y)}
          onSeamClick={(idx, e) => onSeamClick({ scope: ROOT_SCOPE, scopeKey: 'root', seamIndex: idx }, e)}
          onSelectAbove={(idx) => onSelectAbove(ROOT_SCOPE, idx)}
          onSelectBelow={(idx) => onSelectBelow(ROOT_SCOPE, idx)}
          onInsert={(kind) => onInsertAtSeam({ kind: 'topSeam', afterPlacementId }, kind)}
          onPaste={() => onPasteAtSeam({ kind: 'topSeam', afterPlacementId })}
          {...(canDropAtTarget ? { canAcceptDrop: () => canDropAtTarget({ kind: 'topSeam', afterPlacementId }) } : {})}
          onDropReorder={() => onDropAtTarget({ kind: 'topSeam', afterPlacementId })}
        />
      )}

      {/* Full-height left sticky handle rail with unbroken sticky-height hit-bridge (U2) */}
      {showLeftStickyRail && (
        <div
          className={[
            css.handleRail,
            hasSupplementalHandle ? css.handleRailSupplemental : hasTypeIconHandle ? css.handleRailTypeIcon : css.handleRailLegacy,
            menuOpen ? css.handleRailOpen : '',
            handleRetained ? css.handleRailRetained : '',
          ].filter(Boolean).join(' ')}
          data-handle-rail="true"
          data-handle-retained={handleRetained || menuOpen ? 'true' : undefined}
          data-text-interaction-exclude=""
        >
          <div
            className={css.handleSticky}
            data-handle-bridge="true"
            onMouseEnter={retainHandle}
            onMouseLeave={releaseHandleSoon}
          >
            <button
              type="button"
              className={[
                css.handleBtn,
                node.pinned ? css.handleBtnPinned : '',
                menuOpen ? css.handleBtnActive : '',
              ].filter(Boolean).join(' ')}
              draggable={canDragBlock}
              aria-label={hasHandleMenuItems ? '上下文把手（点击折叠/展开、拖拽移动、右键打开菜单）' : '上下文把手（点击折叠/展开）'}
              aria-haspopup={hasHandleMenuItems ? 'menu' : undefined}
              aria-expanded={hasHandleMenuItems && menuOpen ? true : effectiveOpen}
              title={hasHandleMenuItems ? '点击折叠/展开 · 拖拽移动 · 右键打开菜单' : '点击折叠/展开'}
              onMouseEnter={(e) => scheduleOpenMenuAt(e.currentTarget)}
              onMouseLeave={scheduleCloseMenu}
              onFocus={retainHandle}
              onBlur={releaseHandleSoon}
              onDragStart={handleDragStart}
              onDragEnd={handleDragEnd}
              onClick={handleTriggerClick}
              onContextMenu={handleTriggerContextMenu}
            >
              {hasTypeIconHandle ? disclosureIconForKind(node.kind) : node.pinned ? (
                <IconPinFillRegular size={13} />
              ) : (
                <IconDragHandleOutlineRegular size={14} />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Portal handle menu: Pin / Edit Group (U1) / Ungroup (top-level & nested, U7) / Summarize */}
      {hasHandleMenuItems && (
        <PortalMenu
          open={menuOpen}
          anchorEl={menuAnchorEl}
          placement={menuAnchorEl?.closest('[data-handle-rail], [data-leading-handle]') ? 'left-start' : 'bottom-start'}
          gap={4}
          ariaLabel="上下文块操作菜单"
          onClose={closeMenuImmediate}
          onMouseEnter={cancelPendingClose}
          onMouseLeave={() => {
            releaseHandleSoon()
            scheduleCloseMenu()
          }}
        >
          <button
            type="button"
            role="menuitem"
            className={css.handleMenuItem}
            disabled={busy}
            title={node.pinned ? '取消钉住' : '钉住'}
            onClick={() => {
              closeMenuImmediate()
              onTogglePin(
                node,
                insideGroup ? { ownerPlacementId: effectiveOwnerPlacementId, childStepPath } : undefined,
              )
            }}
          >
            {node.pinned ? '📌 取消钉住' : '📌 钉住'}
          </button>
          {node.kind === 'container' && !isGroupEditingThis && (
            <button
              type="button"
              role="menuitem"
              className={`${css.handleMenuItem} ${css.handleMenuItemPrimary}`}
              disabled={busy}
              onMouseEnter={() => onHoverBlockPreview(occurrenceKey, 'edit')}
              onMouseLeave={() => onHoverBlockPreview(null, null)}
              onFocus={() => onHoverBlockPreview(occurrenceKey, 'edit')}
              onBlur={() => onHoverBlockPreview(null, null)}
              onClick={() => openEditor()}
            >
              ✎ 编辑组
            </button>
          )}
          {canUngroupBlock && (
            <button
              type="button"
              role="menuitem"
              className={`${css.handleMenuItem} ${css.handleMenuItemPrimary}`}
              disabled={busy}
              onMouseEnter={() => onHoverBlockPreview(occurrenceKey, 'group')}
              onMouseLeave={() => onHoverBlockPreview(null, null)}
              onClick={handleUngroupBlock}
            >
              ⊞ 解散组
            </button>
          )}
          {!insideGroup && node.placementId && (
            <button
              type="button"
              role="menuitem"
              className={`${css.handleMenuItem} ${css.handleMenuItemWarn}`}
              disabled={busy}
              onMouseEnter={() => onHoverBlockPreview(occurrenceKey, 'summarize')}
              onMouseLeave={() => onHoverBlockPreview(null, null)}
              onClick={() => {
                closeMenuImmediate()
                onSummarizePlacement(node.placementId!, countPinnedRecursiveView(node))
              }}
            >
              ✦ 压缩
            </button>
          )}
        </PortalMenu>
      )}

      {/* Main native body */}
      <div className={css.blockBody}>{renderBody()}</div>

      {/* Semantic preview overlay (blue/yellow/red or green pinned shield) */}
      {overlayClass && (
        <div className={`${css.selectionOverlay} ${overlayClass}`} aria-hidden="true">
          {showShield && <span className={css.pinnedShieldBadge}>📌 已钉住</span>}
        </div>
      )}

      {/* Bottom seam on last top-level block */}
      {!insideGroup && editable && isLastTop && topIndex !== undefined && (
        <Seam
          seamIndex={topIndex + 1}
          afterPlacementId={node.placementId ?? null}
          position="after"
          scopeKey="root"
          isLast
          hasClipboard={hasClipboard}
          isDragActive={Boolean(seamDragState?.active)}
          isDragInRange={isRootDragActive && topIndex + 1 >= rootDragLo && topIndex + 1 <= rootDragHi}
          isActiveTarget={hoveredSeam?.scopeKey === 'root' && hoveredSeam.seamIndex === topIndex + 1}
          isAnchor={seamAnchor?.scopeKey === 'root' && seamAnchor.seamIndex === topIndex + 1}
          disabled={busy}
          onHoverSeam={(idx) =>
            onHoverSeam(idx === null ? null : { scope: ROOT_SCOPE, scopeKey: 'root', seamIndex: idx })
          }
          onSeamDragStart={(idx, y, pid) => onSeamDragStart(ROOT_SCOPE, idx, y, pid)}
          onSeamPointerMove={(idx, y) => onSeamPointerMove(ROOT_SCOPE, idx, y)}
          onSeamPointerEnd={(idx, cancelled, y) => onSeamPointerEnd(ROOT_SCOPE, idx, cancelled, y)}
          onSeamClick={(idx, e) => onSeamClick({ scope: ROOT_SCOPE, scopeKey: 'root', seamIndex: idx }, e)}
          onSelectAbove={(idx) => onSelectAbove(ROOT_SCOPE, idx)}
          onInsert={(kind) => onInsertAtSeam({ kind: 'topSeam', afterPlacementId: node.placementId ?? null }, kind)}
          onPaste={() => onPasteAtSeam({ kind: 'topSeam', afterPlacementId: node.placementId ?? null })}
          {...(canDropAtTarget
            ? { canAcceptDrop: () => canDropAtTarget({ kind: 'topSeam', afterPlacementId: node.placementId ?? null }) }
            : {})}
          onDropReorder={() => onDropAtTarget({ kind: 'topSeam', afterPlacementId: node.placementId ?? null })}
        />
      )}
    </div>
  )
})
