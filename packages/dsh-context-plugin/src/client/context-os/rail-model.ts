/**
 * Pure topology model builder for the Phase 5-R2 2D Branch-Dot & User-Bar Right Rail.
 *
 * Design invariants:
 * - Only two visible atom kinds live on the 10px × 10px micro-grid:
 *   1. `bar`: currently expanded, readable user messages (top-level user/live-user messages,
 *      plus Level-2 expanded pinned user messages inside Level-1 expanded folds).
 *   2. `fork`: every branch point (top-level forks and fold-crossed branch points, 1:1 with middle flow).
 * - Fold blocks never occupy rail height; each fold records a zero-height `RailFoldAnchor`
 *   with a monotonic `topoOrder` so hover/draft gold seams land cleanly between adjacent atoms.
 * - Every rail atom owns a continuous `span` of middle-flow blocks from itself up to (but excluding)
 *   the next rail atom, powering both Rail -> Flow range hover and viewport active tracking.
 */
import type { TurnRailItem } from './host-kit.tsx'
import type { ReconciledFlowItem } from './reconcile-step.ts'
import type { ChainNodeView, FoldBlockView, FoldCrossedBranchView, SiblingOption } from './types.ts'

export interface RailAtomSpan {
  readonly occurrenceKeys: readonly string[]
  readonly placementIds: readonly string[]
  readonly foldIds: readonly string[]
  readonly forkPlacementIds: readonly string[]
}

export interface RailBarAtom {
  readonly kind: 'bar'
  readonly id: string
  readonly topoOrder: number
  readonly anchorOccurrenceKey: string
  readonly placementId?: string
  readonly turn?: number
  /** Enclosing fold IDs when this bar is a Level-2 expanded pinned user message inside fold(s). */
  readonly coveredByFoldIds: readonly string[]
  readonly isPinnedInFold: boolean
  readonly label: string
  readonly previewPrompt: string
  readonly previewResponse: string
  readonly span: RailAtomSpan
}

export interface RailForkAtom {
  readonly kind: 'fork'
  readonly id: string
  readonly topoOrder: number
  readonly forkPlacementId: string
  readonly forkTitle: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  /** Enclosing fold IDs when this fork is crossed inside one or more folds. */
  readonly coveredByFoldIds: readonly string[]
  readonly anchorOccurrenceKey: string
  readonly span: RailAtomSpan
}

export type RailAtom = RailBarAtom | RailForkAtom

/** Zero-height timeline anchor for a fold block (drives the 0-height horizontal gold seam at its commit boundary). */
export interface RailFoldAnchor {
  readonly foldId: string
  readonly occurrenceKey: string
  readonly topoOrder: number
  readonly title: string
  readonly coveredPlacementIds: readonly string[]
  readonly crossedForkIds: readonly string[]
  readonly ownerFoldIds: readonly string[]
  readonly commitTipPlacementId?: string
}

/**
 * Segment of user bars strictly between `forks[index - 1]` and `forks[index]`.
 * Always has `segments.length === forks.length + 1` (may contain 0 bars).
 */
export interface RailSegmentModel {
  readonly id: string
  readonly index: number
  readonly bars: readonly RailBarAtom[]
  readonly spanOccurrenceKeys: readonly string[]
  readonly spanPlacementIds: readonly string[]
  readonly spanFoldIds: readonly string[]
}

export interface AccordionRailModel {
  readonly atoms: readonly RailAtom[]
  /** Always length `forks.length + 1`: `segments[0], forks[0], segments[1], ..., forks[m-1], segments[m]`. */
  readonly segments: readonly RailSegmentModel[]
  readonly forks: readonly RailForkAtom[]
  readonly foldAnchors: readonly RailFoldAnchor[]
  readonly foldAnchorById: ReadonlyMap<string, RailFoldAnchor>
  readonly topoOrderByOccurrenceKey: ReadonlyMap<string, number>
  readonly topoOrderByPlacementId: ReadonlyMap<string, number>
  readonly topoOrderByFoldId: ReadonlyMap<string, number>
  readonly endTopoOrderByOccurrenceKey: ReadonlyMap<string, number>
  readonly endTopoOrderByPlacementId: ReadonlyMap<string, number>
  readonly endTopoOrderByFoldId: ReadonlyMap<string, number>
  readonly totalBars: number
  readonly totalForks: number
  /** Maximum single-side sibling wing count across all forks (for minimal rail width). */
  readonly maxForkWing: number
  /** Stable signature of the active branch path (used for transition detection & scroll memory). */
  readonly branchSignature: string
}

interface MutableSpan {
  occurrenceKeys: string[]
  placementIds: string[]
  foldIds: string[]
  forkPlacementIds: string[]
}

interface MutableBarAtom {
  readonly kind: 'bar'
  readonly id: string
  readonly topoOrder: number
  readonly anchorOccurrenceKey: string
  readonly placementId?: string
  readonly turn?: number
  readonly coveredByFoldIds: readonly string[]
  readonly isPinnedInFold: boolean
  readonly label: string
  readonly previewPrompt: string
  previewResponse: string
  readonly span: MutableSpan
}

interface MutableForkAtom {
  readonly kind: 'fork'
  readonly id: string
  readonly topoOrder: number
  readonly forkPlacementId: string
  readonly forkTitle: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly coveredByFoldIds: readonly string[]
  readonly anchorOccurrenceKey: string
  readonly span: MutableSpan
}

type MutableAtom = MutableBarAtom | MutableForkAtom

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>()

function firstLinePreview(text: string | undefined, maxLen = 84): string {
  if (!text) return ''
  const line = text
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.length > 0)
  if (!line) return ''
  return line.length > maxLen ? `${line.slice(0, maxLen - 1)}…` : line
}

function nodeSnippet(node: ChainNodeView): string {
  if (node.kind === 'summary' || node.fold) {
    return firstLinePreview(node.title || node.effectiveText || node.body.text || '上下文摘要')
  }
  if (node.kind === 'tool-exchange') {
    return firstLinePreview(node.body.toolExchange?.assistantText ?? node.effectiveText ?? node.body.text ?? node.title)
  }
  return firstLinePreview(node.effectiveText ?? node.body.text ?? node.title)
}

function extractLiveText(chatNode: Extract<ReconciledFlowItem, { kind: 'live-native' }>['chatNode']): string {
  if (chatNode.kind === 'user' || chatNode.kind === 'steering') {
    const parts: string[] = []
    for (const block of chatNode.data.content) {
      if (typeof block === 'object' && block !== null) {
        const rec = block as { type?: unknown; text?: unknown }
        if (rec.type === 'text' && typeof rec.text === 'string') {
          parts.push(rec.text)
        }
      }
    }
    return firstLinePreview(parts.join(''))
  }
  if (chatNode.kind === 'assistant-step') {
    const parts: string[] = []
    for (const block of chatNode.data.blocks) {
      if (block.kind === 'text') parts.push(block.text)
    }
    return firstLinePreview(parts.join(''))
  }
  return ''
}

function addUnique(list: string[], value: string | undefined): void {
  if (value && !list.includes(value)) list.push(value)
}

function resolveCrossedBranchActiveIndex(branch: FoldCrossedBranchView): number {
  if (branch.activeSiblingId) {
    const idx = branch.siblings.findIndex((s) => s.id === branch.activeSiblingId)
    if (idx >= 0) return idx
  }
  return 0
}

export function buildAccordionRailModel(input: {
  readonly reconciledItems: readonly ReconciledFlowItem[]
  readonly turnByOccurrenceKey?: ReadonlyMap<string, number>
  readonly nativeRailItems?: readonly TurnRailItem[]
  readonly expandedFoldIds?: ReadonlySet<string>
  readonly expandedPinnedPlacementIds?: ReadonlySet<string>
  readonly expandedPinnedGroupFoldIds?: ReadonlySet<string>
}): AccordionRailModel {
  const {
    reconciledItems,
    turnByOccurrenceKey,
    nativeRailItems,
    expandedFoldIds = EMPTY_STRING_SET,
    expandedPinnedPlacementIds = EMPTY_STRING_SET,
    expandedPinnedGroupFoldIds = EMPTY_STRING_SET,
  } = input

  const nativeByTurn = new Map<number, TurnRailItem>()
  for (const item of nativeRailItems ?? []) {
    nativeByTurn.set(item.turn, item)
  }

  interface MutableFoldAnchor {
    readonly foldId: string
    readonly occurrenceKey: string
    topoOrder: number
    readonly title: string
    readonly coveredPlacementIds: readonly string[]
    readonly crossedForkIds: readonly string[]
    readonly ownerFoldIds: readonly string[]
    readonly commitTipPlacementId?: string
  }

  const atoms: MutableAtom[] = []
  const forks: MutableForkAtom[] = []
  const segmentBars: MutableBarAtom[][] = [[]]
  const foldAnchors: MutableFoldAnchor[] = []
  const foldAnchorById = new Map<string, MutableFoldAnchor>()
  const topoOrderByOccurrenceKey = new Map<string, number>()
  const topoOrderByPlacementId = new Map<string, number>()
  const topoOrderByFoldId = new Map<string, number>()
  const endTopoOrderByOccurrenceKey = new Map<string, number>()
  const endTopoOrderByPlacementId = new Map<string, number>()
  const endTopoOrderByFoldId = new Map<string, number>()
  const seenForkIds = new Set<string>()
  const branchSigParts: string[] = []

  let topoSeq = 0
  const allocTopo = (): number => {
    const next = topoSeq
    topoSeq += 1
    return next
  }

  /** Most recent rail atom whose span absorbs subsequent non-atom flow blocks until the next atom. */
  let activeSpanAtom: MutableAtom | null = null

  const pushBar = (bar: MutableBarAtom): void => {
    atoms.push(bar)
    segmentBars[segmentBars.length - 1]!.push(bar)
    activeSpanAtom = bar
  }

  const pushFork = (fork: MutableForkAtom): void => {
    if (seenForkIds.has(fork.forkPlacementId)) return
    seenForkIds.add(fork.forkPlacementId)
    atoms.push(fork)
    forks.push(fork)
    segmentBars.push([])
    activeSpanAtom = fork
  }

  const attachBlockToActiveSpan = (
    occKey: string,
    placementId?: string,
    foldId?: string,
    assistantResponseSnippet?: string,
  ): void => {
    if (activeSpanAtom === null) return
    addUnique(activeSpanAtom.span.occurrenceKeys, occKey)
    addUnique(activeSpanAtom.span.placementIds, placementId)
    addUnique(activeSpanAtom.span.foldIds, foldId)
    if (
      activeSpanAtom.kind === 'bar'
      && assistantResponseSnippet
      && activeSpanAtom.previewResponse.length === 0
    ) {
      activeSpanAtom.previewResponse = assistantResponseSnippet
    }
  }

  const emitCrossedBranchFork = (
    branch: FoldCrossedBranchView,
    foldOccurrenceKey: string,
    coveredByFoldIds: readonly string[],
  ): void => {
    if (branch.siblings.length <= 1) return
    const activeIdx = resolveCrossedBranchActiveIndex(branch)
    const activeSib = branch.siblings[activeIdx]
    branchSigParts.push(`${branch.forkPlacementId}:${activeSib?.id ?? activeIdx}`)
    pushFork({
      kind: 'fork',
      id: `fork:${branch.forkPlacementId}`,
      topoOrder: allocTopo(),
      forkPlacementId: branch.forkPlacementId,
      forkTitle: branch.forkNodeTitle || '压缩内分叉点',
      items: branch.siblings,
      activeIndex: activeIdx,
      coveredByFoldIds,
      anchorOccurrenceKey: foldOccurrenceKey,
      span: {
        occurrenceKeys: [],
        placementIds: [],
        foldIds: [],
        forkPlacementIds: [branch.forkPlacementId],
      },
    })
  }

  const walkFold = (
    fold: FoldBlockView,
    foldTitle: string,
    foldOccurrenceKey: string,
    ownerFoldIds: readonly string[],
  ): boolean => {
    const allFoldIds = [...ownerFoldIds, fold.foldId]
    const atomsBefore = atoms.length
    const isFoldExpanded = expandedFoldIds.has(fold.foldId)

    const registerFoldAnchor = (): void => {
      // Place anchor AFTER all internal covered items & crossed fork dots so the gold seam lands at the
      // fold's real commit boundary (below all forks whose switching would invalidate this fold).
      const foldEndTopo = allocTopo()
      const anchor: MutableFoldAnchor = {
        foldId: fold.foldId,
        occurrenceKey: foldOccurrenceKey,
        topoOrder: foldEndTopo,
        title: foldTitle || '上下文摘要',
        coveredPlacementIds: [...(fold.coveredPlacementIds ?? [])],
        crossedForkIds: fold.crossedBranches.map((b) => b.forkPlacementId),
        ownerFoldIds,
        ...(fold.commitTipPlacementId ? { commitTipPlacementId: fold.commitTipPlacementId } : {}),
      }
      foldAnchors.push(anchor)
      foldAnchorById.set(fold.foldId, anchor)
      topoOrderByFoldId.set(fold.foldId, foldEndTopo)
      endTopoOrderByFoldId.set(fold.foldId, foldEndTopo)
      endTopoOrderByOccurrenceKey.set(foldOccurrenceKey, foldEndTopo)
    }

    if (!isFoldExpanded || (fold.pinnedChildren.length > 0 && !expandedPinnedGroupFoldIds.has(fold.foldId))) {
      // Level 0 (collapsed), or Level 1 with all pinned items folded into one summary row:
      // show ONLY crossed branch dot rows stacked (0 atoms if none), no pinned bars.
      for (const branch of fold.crossedBranches) {
        emitCrossedBranchFork(branch, foldOccurrenceKey, allFoldIds)
      }
      registerFoldAnchor()
      return atoms.length > atomsBefore
    }

    // Level 2 (pinned group expanded): interleave pinned children & crossed branch rows in true topological order,
    // mirroring ContextBlock's slot placement (`afterPinnedIndex`, recursive nested folds).
    const pinnedChildren = fold.pinnedChildren
    const renderedPinnedChildFoldIds = new Set<string>()
    for (const pc of pinnedChildren) {
      if (pc.fold?.foldId) renderedPinnedChildFoldIds.add(pc.fold.foldId)
    }
    const directCrossedBranches = fold.crossedBranches.filter(
      (b) => !b.ownerChildFoldId || !renderedPinnedChildFoldIds.has(b.ownerChildFoldId),
    )
    const branchesBySlot = new Map<number, FoldCrossedBranchView[]>()
    for (const branch of directCrossedBranches) {
      const rawSlot = branch.afterPinnedIndex ?? -1
      const clampedSlot = Math.max(-1, Math.min(pinnedChildren.length - 1, rawSlot))
      const list = branchesBySlot.get(clampedSlot) ?? []
      list.push(branch)
      branchesBySlot.set(clampedSlot, list)
    }

    const emitSlotBranches = (slotIdx: number): void => {
      const list = branchesBySlot.get(slotIdx)
      if (!list) return
      for (const branch of list) {
        emitCrossedBranchFork(branch, foldOccurrenceKey, allFoldIds)
      }
    }

    emitSlotBranches(-1)

    for (let pIdx = 0; pIdx < pinnedChildren.length; pIdx += 1) {
      const pinnedChild = pinnedChildren[pIdx]!
      const pinnedOccKey = `${foldOccurrenceKey}/pin:${pIdx}:${pinnedChild.fold?.foldId ?? pinnedChild.nodeId}`
      const childStartTopo = allocTopo()
      topoOrderByOccurrenceKey.set(pinnedOccKey, childStartTopo)
      if (pinnedChild.placementId) {
        topoOrderByPlacementId.set(pinnedChild.placementId, childStartTopo)
      }

      if (pinnedChild.kind === 'summary' && pinnedChild.fold) {
        const prevChildSpanAtom: MutableAtom | null = activeSpanAtom
        const emittedChild = walkFold(pinnedChild.fold, pinnedChild.title, pinnedOccKey, allFoldIds)
        if (!emittedChild) {
          activeSpanAtom = prevChildSpanAtom
          if (atoms.length > atomsBefore) {
            attachBlockToActiveSpan(pinnedOccKey, pinnedChild.placementId, pinnedChild.fold.foldId)
          }
        }
      } else if (pinnedChild.kind === 'user') {
        const isLevel2Expanded =
          (pinnedChild.placementId !== undefined && expandedPinnedPlacementIds.has(pinnedChild.placementId))
          || expandedPinnedPlacementIds.has(pinnedChild.nodeId)
          || expandedPinnedPlacementIds.has(pinnedOccKey)

        if (isLevel2Expanded) {
          const promptText = nodeSnippet(pinnedChild) || '用户消息'
          pushBar({
            kind: 'bar',
            id: `bar:pin:${pinnedChild.placementId ?? pinnedOccKey}`,
            topoOrder: allocTopo(),
            anchorOccurrenceKey: pinnedOccKey,
            ...(pinnedChild.placementId ? { placementId: pinnedChild.placementId } : {}),
            ...(pinnedChild.origin?.turn !== undefined ? { turn: pinnedChild.origin.turn } : {}),
            coveredByFoldIds: allFoldIds,
            isPinnedInFold: true,
            label: promptText,
            previewPrompt: promptText,
            previewResponse: '',
            span: {
              occurrenceKeys: [pinnedOccKey],
              placementIds: pinnedChild.placementId ? [pinnedChild.placementId] : [],
              foldIds: [],
              forkPlacementIds: [],
            },
          })
        } else if (atoms.length > atomsBefore) {
          attachBlockToActiveSpan(pinnedOccKey, pinnedChild.placementId)
        }
      } else if (atoms.length > atomsBefore) {
        const resp = pinnedChild.kind === 'assistant' || pinnedChild.kind === 'tool-exchange'
          ? nodeSnippet(pinnedChild)
          : undefined
        attachBlockToActiveSpan(pinnedOccKey, pinnedChild.placementId, undefined, resp)
      }

      const childEndTopo = allocTopo()
      endTopoOrderByOccurrenceKey.set(pinnedOccKey, childEndTopo)
      if (pinnedChild.placementId) {
        endTopoOrderByPlacementId.set(pinnedChild.placementId, childEndTopo)
      }

      emitSlotBranches(pIdx)
    }

    registerFoldAnchor()
    return atoms.length > atomsBefore
  }

  for (const item of reconciledItems) {
    if (item.kind === 'committed') {
      const node = item.node
      const turn = turnByOccurrenceKey?.get(item.occurrenceKey) ?? node.origin?.turn
      const nativeTurnInfo = turn !== undefined ? nativeByTurn.get(turn) : undefined

      // Top-level fork directly preceding this node (emitted BEFORE allocating the item's own topoOrder
      // so gold seams for folds with an entry fork land cleanly AFTER the entry fork dots).
      if (node.siblings && node.siblings.total > 1) {
        const forkPlacementId = node.siblings.parentId ?? '__root__'
        const activeSib = node.siblings.items[node.siblings.activeIndex]
        branchSigParts.push(`${forkPlacementId}:${activeSib?.id ?? node.siblings.activeIndex}`)
        pushFork({
          kind: 'fork',
          id: `fork:${forkPlacementId}`,
          topoOrder: allocTopo(),
          forkPlacementId,
          forkTitle: node.title || '分叉点',
          items: node.siblings.items,
          activeIndex: node.siblings.activeIndex,
          coveredByFoldIds: [],
          anchorOccurrenceKey: item.occurrenceKey,
          span: {
            occurrenceKeys: [],
            placementIds: [],
            foldIds: [],
            forkPlacementIds: [forkPlacementId],
          },
        })
      }

      const itemStartTopo = allocTopo()
      topoOrderByOccurrenceKey.set(item.occurrenceKey, itemStartTopo)
      if (node.placementId) {
        topoOrderByPlacementId.set(node.placementId, itemStartTopo)
      }

      // Compression fold block: 0 height on rail, only emits crossed forks & Level-2 pinned user bars
      if (node.kind === 'summary' && node.fold) {
        const prevSpanAtom: MutableAtom | null = activeSpanAtom
        const emittedInside = walkFold(node.fold, node.title, item.occurrenceKey, [])
        if (!emittedInside) {
          // Fold emitted 0 rail atoms, so it sits between the preceding atom and the next atom.
          activeSpanAtom = prevSpanAtom
          attachBlockToActiveSpan(item.occurrenceKey, node.placementId, node.fold.foldId)
        }
        if (node.placementId) {
          const foldEnd = endTopoOrderByFoldId.get(node.fold.foldId) ?? allocTopo()
          endTopoOrderByPlacementId.set(node.placementId, foldEnd)
        }
        continue
      }

      // Expanded top-level user message -> horizontal black bar atom
      if (node.kind === 'user') {
        const promptText = nodeSnippet(node) || nativeTurnInfo?.prompt || '用户消息'
        pushBar({
          kind: 'bar',
          id: `bar:${item.occurrenceKey}`,
          topoOrder: allocTopo(),
          anchorOccurrenceKey: item.occurrenceKey,
          ...(node.placementId ? { placementId: node.placementId } : {}),
          ...(turn !== undefined ? { turn } : {}),
          coveredByFoldIds: [],
          isPinnedInFold: false,
          label: promptText,
          previewPrompt: promptText,
          previewResponse: nativeTurnInfo?.response || '',
          span: {
            occurrenceKeys: [item.occurrenceKey],
            placementIds: node.placementId ? [node.placementId] : [],
            foldIds: [],
            forkPlacementIds: [],
          },
        })
        const endTopo = allocTopo()
        endTopoOrderByOccurrenceKey.set(item.occurrenceKey, endTopo)
        if (node.placementId) endTopoOrderByPlacementId.set(node.placementId, endTopo)
        continue
      }

      // Non-user top-level block (assistant / reasoning / tool / container / context / note):
      // never creates a rail bar; absorbed into the preceding rail atom's continuous span.
      const respSnippet =
        node.kind === 'assistant' || node.kind === 'tool-exchange'
          ? nodeSnippet(node)
          : (nativeTurnInfo?.response || undefined)
      attachBlockToActiveSpan(item.occurrenceKey, node.placementId, node.foldId, respSnippet)
      const endTopo = allocTopo()
      endTopoOrderByOccurrenceKey.set(item.occurrenceKey, endTopo)
      if (node.placementId) endTopoOrderByPlacementId.set(node.placementId, endTopo)
      continue
    }

    // Live native item (streaming / diagnostic)
    const liveStartTopo = allocTopo()
    topoOrderByOccurrenceKey.set(item.occurrenceKey, liveStartTopo)
    const turn = turnByOccurrenceKey?.get(item.occurrenceKey)
    const nativeTurnInfo = turn !== undefined ? nativeByTurn.get(turn) : undefined
    const isLiveUser = item.chatNode.kind === 'user' || item.chatNode.kind === 'steering'

    if (isLiveUser) {
      const promptText = extractLiveText(item.chatNode) || nativeTurnInfo?.prompt || '用户消息'
      pushBar({
        kind: 'bar',
        id: `bar:${item.occurrenceKey}`,
        topoOrder: allocTopo(),
        anchorOccurrenceKey: item.occurrenceKey,
        ...(turn !== undefined ? { turn } : {}),
        coveredByFoldIds: [],
        isPinnedInFold: false,
        label: promptText,
        previewPrompt: promptText,
        previewResponse: nativeTurnInfo?.response || '',
        span: {
          occurrenceKeys: [item.occurrenceKey],
          placementIds: [],
          foldIds: [],
          forkPlacementIds: [],
        },
      })
    } else {
      const respSnippet =
        item.chatNode.kind === 'assistant-step'
          ? (extractLiveText(item.chatNode) || nativeTurnInfo?.response || undefined)
          : undefined
      attachBlockToActiveSpan(item.occurrenceKey, undefined, undefined, respSnippet)
    }
    endTopoOrderByOccurrenceKey.set(item.occurrenceKey, allocTopo())
  }

  // Reconcile each fold anchor to its true branch-tail commit boundary (`commitTipPlacementId`) when
  // the commit tip lives downstream on the active chain; otherwise keep its post-coverage end boundary.
  for (const anchor of foldAnchors) {
    if (anchor.commitTipPlacementId) {
      const tipEndTopo = endTopoOrderByPlacementId.get(anchor.commitTipPlacementId)
      if (tipEndTopo !== undefined && tipEndTopo > anchor.topoOrder) {
        anchor.topoOrder = tipEndTopo
        topoOrderByFoldId.set(anchor.foldId, tipEndTopo)
        endTopoOrderByFoldId.set(anchor.foldId, tipEndTopo)
      }
    }
  }

  // Finalize segments (strictly `forks.length + 1`)
  const segments: RailSegmentModel[] = segmentBars.map((bars, index) => {
    const spanOccurrenceKeys: string[] = []
    const spanPlacementIds: string[] = []
    const spanFoldIds: string[] = []
    for (const bar of bars) {
      for (const k of bar.span.occurrenceKeys) addUnique(spanOccurrenceKeys, k)
      for (const p of bar.span.placementIds) addUnique(spanPlacementIds, p)
      for (const f of bar.span.foldIds) addUnique(spanFoldIds, f)
    }
    return {
      id: `seg:${index}`,
      index,
      bars,
      spanOccurrenceKeys,
      spanPlacementIds,
      spanFoldIds,
    }
  })

  let maxForkWing = 0
  let totalBars = 0
  for (const seg of segments) totalBars += seg.bars.length
  for (const fork of forks) {
    const leftWing = Math.max(0, fork.activeIndex)
    const rightWing = Math.max(0, fork.items.length - 1 - fork.activeIndex)
    const wing = Math.max(leftWing, rightWing)
    if (wing > maxForkWing) maxForkWing = wing
  }

  return {
    atoms,
    segments,
    forks,
    foldAnchors,
    foldAnchorById,
    topoOrderByOccurrenceKey,
    topoOrderByPlacementId,
    topoOrderByFoldId,
    endTopoOrderByOccurrenceKey,
    endTopoOrderByPlacementId,
    endTopoOrderByFoldId,
    totalBars,
    totalForks: forks.length,
    maxForkWing,
    branchSignature: branchSigParts.join('|') || 'main',
  }
}
