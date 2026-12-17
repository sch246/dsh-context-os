/**
 * Pure topology model builder for the Phase 5-R2 2D Branch-Dot & User-Bar Right Rail.
 */
import type { DraftOverlayState, DraftUserInsertion } from './highlight.ts'
import { EMPTY_DRAFT_OVERLAY, isNestedPathTruncated } from './highlight.ts'
import type { TurnRailItem } from './host-kit.tsx'
import type { ReconciledFlowItem } from './reconcile-step.ts'
import type { ChainNodeView, ChildStepRef, SiblingOption } from './types.ts'

export interface RailAtomSpan {
  readonly occurrenceKeys: readonly string[]
  readonly placementIds: readonly string[]
  readonly forkPlacementIds: readonly string[]
}

export interface RailBarAtom {
  readonly kind: 'bar'
  readonly id: string
  readonly topoOrder: number
  readonly anchorOccurrenceKey: string
  readonly placementId?: string
  readonly turn?: number
  readonly label: string
  readonly previewPrompt: string
  readonly previewResponse: string
  readonly span: RailAtomSpan
  readonly isDraft?: boolean
  readonly draftEditKey?: string
  readonly isTruncated?: boolean
}

export interface RailDraftForkAtom {
  readonly kind: 'draft-fork'
  readonly id: string
  readonly topoOrder: number
  readonly forkPlacementId: string
  readonly forkTitle: string
  readonly label: string
  readonly anchorOccurrenceKey?: string
}

export type RailSegmentEntry = RailBarAtom | RailDraftForkAtom

export interface RailForkAtom {
  readonly kind: 'fork'
  readonly id: string
  readonly topoOrder: number
  readonly forkPlacementId: string
  readonly forkTitle: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly anchorOccurrenceKey: string
  readonly span: RailAtomSpan
  readonly hasDraftBranch?: boolean
  readonly draftBranchLabel?: string
  readonly isTruncated?: boolean
}

export type RailAtom = RailBarAtom | RailForkAtom | RailDraftForkAtom

/**
 * Segment of user bars (plus optional ephemeral draft-fork slot) strictly between `forks[index - 1]` and `forks[index]`.
 * Always has `segments.length === forks.length + 1` (may contain 0 bars).
 */
export interface RailSegmentModel {
  readonly id: string
  readonly index: number
  readonly bars: readonly RailBarAtom[]
  readonly entries: readonly RailSegmentEntry[]
  readonly spanOccurrenceKeys: readonly string[]
  readonly spanPlacementIds: readonly string[]
}

export interface AccordionRailModel {
  readonly atoms: readonly RailAtom[]
  /** Always length `forks.length + 1`: `segments[0], forks[0], segments[1], ..., forks[m-1], segments[m]`. */
  readonly segments: readonly RailSegmentModel[]
  readonly forks: readonly RailForkAtom[]
  readonly topoOrderByOccurrenceKey: ReadonlyMap<string, number>
  readonly topoOrderByPlacementId: ReadonlyMap<string, number>
  readonly endTopoOrderByOccurrenceKey: ReadonlyMap<string, number>
  readonly endTopoOrderByPlacementId: ReadonlyMap<string, number>
  readonly totalBars: number
  readonly totalForks: number
  readonly hasDraftFork: boolean
  /** Maximum single-side sibling wing count across all forks (for minimal rail width). */
  readonly maxForkWing: number
  /** Stable signature of the active branch path (used for transition detection & scroll memory). */
  readonly branchSignature: string
}

interface MutableSpan {
  occurrenceKeys: string[]
  placementIds: string[]
  forkPlacementIds: string[]
}

interface MutableBarAtom {
  readonly kind: 'bar'
  readonly id: string
  readonly topoOrder: number
  readonly anchorOccurrenceKey: string
  readonly placementId?: string
  readonly turn?: number
  readonly label: string
  readonly previewPrompt: string
  previewResponse: string
  readonly span: MutableSpan
  readonly isDraft?: boolean
  readonly draftEditKey?: string
  readonly isTruncated?: boolean
}

interface MutableForkAtom {
  readonly kind: 'fork'
  readonly id: string
  readonly topoOrder: number
  readonly forkPlacementId: string
  readonly forkTitle: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly anchorOccurrenceKey: string
  readonly span: MutableSpan
  readonly hasDraftBranch?: boolean
  readonly draftBranchLabel?: string
  readonly isTruncated?: boolean
}

type MutableSegmentEntry = MutableBarAtom | RailDraftForkAtom
type MutableAtom = MutableBarAtom | MutableForkAtom | RailDraftForkAtom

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

function containerPathKey(ownerPlacementId: string, path: readonly ChildStepRef[]): string {
  if (path.length === 0) return ownerPlacementId
  return `${ownerPlacementId}/${path.map((s) => `${s.index}:${s.expectedNodeId}`).join('/')}`
}

export function buildAccordionRailModel(input: {
  readonly reconciledItems: readonly ReconciledFlowItem[]
  readonly turnByOccurrenceKey?: ReadonlyMap<string, number>
  readonly nativeRailItems?: readonly TurnRailItem[]
  readonly visibleUsers?: ReadonlySet<string>
  readonly draftOverlay?: DraftOverlayState
}): AccordionRailModel {
  const {
    reconciledItems,
    turnByOccurrenceKey,
    nativeRailItems,
    visibleUsers = EMPTY_STRING_SET,
    draftOverlay = EMPTY_DRAFT_OVERLAY,
  } = input

  const nativeByTurn = new Map<number, TurnRailItem>()
  for (const item of nativeRailItems ?? []) {
    nativeByTurn.set(item.turn, item)
  }

  const topDraftInsertionsByAfter = new Map<string | null, DraftUserInsertion[]>()
  const groupDraftInsertionsByContainer = new Map<string, Map<number, DraftUserInsertion[]>>()
  for (const ins of draftOverlay.draftUserInsertions) {
    if (ins.kind === 'topSeam') {
      const afterId = ins.afterPlacementId ?? null
      const list = topDraftInsertionsByAfter.get(afterId)
      if (list) list.push(ins)
      else topDraftInsertionsByAfter.set(afterId, [ins])
    } else if (ins.kind === 'groupSeam' && ins.ownerPlacementId !== undefined && ins.targetIndex !== undefined) {
      const cKey = containerPathKey(ins.ownerPlacementId, ins.containerPath ?? [])
      let byIdx = groupDraftInsertionsByContainer.get(cKey)
      if (!byIdx) {
        byIdx = new Map()
        groupDraftInsertionsByContainer.set(cKey, byIdx)
      }
      const list = byIdx.get(ins.targetIndex)
      if (list) list.push(ins)
      else byIdx.set(ins.targetIndex, [ins])
    }
  }

  const compressionHidden = draftOverlay.compressionHidden
  const forkPreview = draftOverlay.forkPreview
  const truncatePreview = draftOverlay.truncatePreview

  const atoms: MutableAtom[] = []
  const forks: MutableForkAtom[] = []
  const segmentBars: MutableBarAtom[][] = [[]]
  const segmentEntries: MutableSegmentEntry[][] = [[]]
  const topoOrderByOccurrenceKey = new Map<string, number>()
  const topoOrderByPlacementId = new Map<string, number>()
  const endTopoOrderByOccurrenceKey = new Map<string, number>()
  const endTopoOrderByPlacementId = new Map<string, number>()
  const seenForkIds = new Set<string>()
  const branchSigParts: string[] = []

  let topoSeq = 0
  const allocTopo = (): number => {
    const next = topoSeq
    topoSeq += 1
    return next
  }

  /** Most recent rail atom whose span absorbs subsequent non-atom flow blocks until the next atom. */
  let activeSpanAtom: MutableBarAtom | MutableForkAtom | null = null
  let placedDraftFork = false

  const pushBar = (bar: MutableBarAtom): void => {
    atoms.push(bar)
    segmentBars[segmentBars.length - 1]!.push(bar)
    segmentEntries[segmentEntries.length - 1]!.push(bar)
    activeSpanAtom = bar
  }

  const pushDraftUserBars = (insertions: readonly DraftUserInsertion[] | undefined): void => {
    if (!insertions || insertions.length === 0) return
    for (const ins of insertions) {
      const label = ins.label || '新用户消息（草稿）'
      pushBar({
        kind: 'bar',
        id: `draft-bar:${ins.id}`,
        topoOrder: allocTopo(),
        anchorOccurrenceKey: `draft:${ins.id}`,
        label,
        previewPrompt: label,
        previewResponse: '未保存草稿',
        span: { occurrenceKeys: [], placementIds: [], forkPlacementIds: [] },
        isDraft: true,
        draftEditKey: ins.id,
      })
    }
  }

  const pushDraftForkSlot = (anchorOccurrenceKey: string | undefined, forkTitle: string): void => {
    if (!forkPreview || placedDraftFork) return
    placedDraftFork = true
    const entry: RailDraftForkAtom = {
      kind: 'draft-fork',
      id: `draft-fork:${forkPreview.forkPlacementId}`,
      topoOrder: allocTopo(),
      forkPlacementId: forkPreview.forkPlacementId,
      forkTitle,
      label: forkPreview.label,
      ...(anchorOccurrenceKey !== undefined ? { anchorOccurrenceKey } : {}),
    }
    atoms.push(entry)
    segmentEntries[segmentEntries.length - 1]!.push(entry)
  }

  const pushFork = (fork: MutableForkAtom): void => {
    if (seenForkIds.has(fork.forkPlacementId)) return
    seenForkIds.add(fork.forkPlacementId)
    if (fork.hasDraftBranch) placedDraftFork = true
    atoms.push(fork)
    forks.push(fork)
    segmentBars.push([])
    segmentEntries.push([])
    activeSpanAtom = fork
  }

  const attachBlockToActiveSpan = (
    occKey: string,
    placementId?: string,
    assistantResponseSnippet?: string,
  ): void => {
    if (activeSpanAtom === null) return
    addUnique(activeSpanAtom.span.occurrenceKeys, occKey)
    addUnique(activeSpanAtom.span.placementIds, placementId)
    if (
      activeSpanAtom.kind === 'bar'
      && assistantResponseSnippet
      && activeSpanAtom.previewResponse.length === 0
    ) {
      activeSpanAtom.previewResponse = assistantResponseSnippet
    }
  }

  // Only mounted group children contribute bars. The path disambiguates repeated nodes.
  const appendUsers = (
    parent: ChainNodeView,
    key: string,
    ownerPlacementId: string | undefined,
    containerPath: readonly ChildStepRef[],
    ownerTruncated: boolean,
  ): void => {
    const children = parent.children ?? []
    const insMap = ownerPlacementId ? groupDraftInsertionsByContainer.get(containerPathKey(ownerPlacementId, containerPath)) : undefined
    children.forEach((child, index) => {
      pushDraftUserBars(insMap?.get(index))
      const occurrenceKey = `${key}/c${index}:${child.nodeId}`
      const nextPath: readonly ChildStepRef[] = [...containerPath, { index, expectedNodeId: child.nodeId }]
      if (child.kind === 'container') {
        appendUsers(child, occurrenceKey, ownerPlacementId, nextPath, ownerTruncated)
      }
      if (child.kind !== 'user' || !visibleUsers.has(occurrenceKey)) return
      if (compressionHidden?.hiddenOccurrenceKeys.has(occurrenceKey)) return
      const prompt = nodeSnippet(child) || '用户消息'
      const isTruncated = ownerTruncated
        || Boolean(truncatePreview?.nestedCut && isNestedPathTruncated(truncatePreview.nestedCut, ownerPlacementId, nextPath, false))
      pushBar({
        kind: 'bar',
        id: `bar:${occurrenceKey}`,
        topoOrder: allocTopo(),
        anchorOccurrenceKey: occurrenceKey,
        label: prompt,
        previewPrompt: prompt,
        previewResponse: '',
        span: { occurrenceKeys: [occurrenceKey], placementIds: [], forkPlacementIds: [] },
        ...(isTruncated ? { isTruncated: true } : {}),
      })
    })
    pushDraftUserBars(insMap?.get(children.length))
  }

  let prevCommittedPlacementId: string | null = null
  let sawAnyCommitted = false

  for (const item of reconciledItems) {
    if (item.kind === 'committed') {
      const node = item.node
      const turn = turnByOccurrenceKey?.get(item.occurrenceKey) ?? node.origin?.turn
      const nativeTurnInfo = turn !== undefined ? nativeByTurn.get(turn) : undefined
      const isTopTruncated = Boolean(
        node.placementId && truncatePreview?.truncatedTopPlacementIds.has(node.placementId),
      )

      const hasRealFork = Boolean(node.siblings && node.siblings.total > 1)
      const forkPlacementId = hasRealFork ? (node.siblings!.parentId ?? '__root__') : null
      const matchesDraftForkHere = Boolean(
        forkPreview
        && !placedDraftFork
        && (
          (forkPlacementId !== null && forkPreview.forkPlacementId === forkPlacementId)
          || (node.placementId !== undefined && forkPreview.anchorPlacementId === node.placementId)
        ),
      )

      if (hasRealFork && forkPlacementId !== null) {
        const activeSib = node.siblings!.items[node.siblings!.activeIndex]
        branchSigParts.push(`${forkPlacementId}:${activeSib?.id ?? node.siblings!.activeIndex}`)
        const isForkTruncated = isTopTruncated && !matchesDraftForkHere
        pushFork({
          kind: 'fork',
          id: `fork:${forkPlacementId}`,
          topoOrder: allocTopo(),
          forkPlacementId,
          forkTitle: node.title || '分叉点',
          items: node.siblings!.items,
          activeIndex: node.siblings!.activeIndex,
          anchorOccurrenceKey: item.occurrenceKey,
          span: {
            occurrenceKeys: [],
            placementIds: [],
            forkPlacementIds: [forkPlacementId],
          },
          ...(matchesDraftForkHere && forkPreview
            ? { hasDraftBranch: true, draftBranchLabel: forkPreview.label }
            : {}),
          ...(isForkTruncated ? { isTruncated: true } : {}),
        })
      } else if (matchesDraftForkHere) {
        pushDraftForkSlot(item.occurrenceKey, node.title || '分叉点')
      }

      // Inject any top-level seam draft user bar right before this committed block (after its leading fork row).
      pushDraftUserBars(topDraftInsertionsByAfter.get(prevCommittedPlacementId))
      topDraftInsertionsByAfter.delete(prevCommittedPlacementId)

      sawAnyCommitted = true
      if (node.placementId) prevCommittedPlacementId = node.placementId

      const itemStartTopo = allocTopo()
      topoOrderByOccurrenceKey.set(item.occurrenceKey, itemStartTopo)
      if (node.placementId) {
        topoOrderByPlacementId.set(node.placementId, itemStartTopo)
      }

      const isHiddenByCompression = Boolean(
        compressionHidden
        && (
          (node.placementId !== undefined && compressionHidden.hiddenPlacementIds.has(node.placementId))
          || compressionHidden.hiddenOccurrenceKeys.has(item.occurrenceKey)
        ),
      )

      // Expanded top-level user message -> horizontal bar atom (unless hidden inside collapsed compression preview)
      if (node.kind === 'user') {
        if (!isHiddenByCompression) {
          const promptText = nodeSnippet(node) || nativeTurnInfo?.prompt || '用户消息'
          pushBar({
            kind: 'bar',
            id: `bar:${item.occurrenceKey}`,
            topoOrder: allocTopo(),
            anchorOccurrenceKey: item.occurrenceKey,
            ...(node.placementId ? { placementId: node.placementId } : {}),
            ...(turn !== undefined ? { turn } : {}),
            label: promptText,
            previewPrompt: promptText,
            previewResponse: nativeTurnInfo?.response || '',
            span: {
              occurrenceKeys: [item.occurrenceKey],
              placementIds: node.placementId ? [node.placementId] : [],
              forkPlacementIds: [],
            },
            ...(isTopTruncated ? { isTruncated: true } : {}),
          })
        } else {
          attachBlockToActiveSpan(item.occurrenceKey, node.placementId, undefined)
        }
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
      attachBlockToActiveSpan(item.occurrenceKey, node.placementId, respSnippet)
      if (!isHiddenByCompression && node.kind === 'container') {
        const hasGroupDraft = Boolean(
          node.placementId && Array.from(groupDraftInsertionsByContainer.keys()).some(k => k === node.placementId || k.startsWith(`${node.placementId}/`)),
        )
        if ((node.children && visibleUsers.size) || hasGroupDraft) {
          appendUsers(node, item.occurrenceKey, node.placementId, [], isTopTruncated)
        }
      }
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
    const isLiveTruncated = Boolean(truncatePreview?.truncatedLiveOccurrenceKeys.has(item.occurrenceKey))

    if (isLiveUser) {
      const promptText = extractLiveText(item.chatNode) || nativeTurnInfo?.prompt || '用户消息'
      pushBar({
        kind: 'bar',
        id: `bar:${item.occurrenceKey}`,
        topoOrder: allocTopo(),
        anchorOccurrenceKey: item.occurrenceKey,
        ...(turn !== undefined ? { turn } : {}),
        label: promptText,
        previewPrompt: promptText,
        previewResponse: nativeTurnInfo?.response || '',
        span: {
          occurrenceKeys: [item.occurrenceKey],
          placementIds: [],
          forkPlacementIds: [],
        },
        ...(isLiveTruncated ? { isTruncated: true } : {}),
      })
    } else {
      const respSnippet =
        item.chatNode.kind === 'assistant-step'
          ? (extractLiveText(item.chatNode) || nativeTurnInfo?.response || undefined)
          : undefined
      attachBlockToActiveSpan(item.occurrenceKey, undefined, respSnippet)
    }
    endTopoOrderByOccurrenceKey.set(item.occurrenceKey, allocTopo())
  }

  // Tail seam draft fork & tail seam draft user bar (after the very last committed item, or in an empty chain)
  if (forkPreview?.afterLast && !placedDraftFork) {
    pushDraftForkSlot(undefined, '分叉点')
  }
  if (sawAnyCommitted) {
    pushDraftUserBars(topDraftInsertionsByAfter.get(prevCommittedPlacementId))
    topDraftInsertionsByAfter.delete(prevCommittedPlacementId)
  } else {
    pushDraftUserBars(topDraftInsertionsByAfter.get(null))
    topDraftInsertionsByAfter.delete(null)
  }

  // Finalize segments (strictly `forks.length + 1`)
  const segments: RailSegmentModel[] = segmentBars.map((bars, index) => {
    const entries = segmentEntries[index] ?? bars
    const spanOccurrenceKeys: string[] = []
    const spanPlacementIds: string[] = []
    for (const bar of bars) {
      for (const k of bar.span.occurrenceKeys) addUnique(spanOccurrenceKeys, k)
      for (const p of bar.span.placementIds) addUnique(spanPlacementIds, p)
    }
    return {
      id: `seg:${index}`,
      index,
      bars,
      entries,
      spanOccurrenceKeys,
      spanPlacementIds,
    }
  })

  let maxForkWing = 0
  let totalBars = 0
  let hasDraftFork = placedDraftFork
  for (const seg of segments) {
    totalBars += seg.bars.length
    if (!hasDraftFork && seg.entries.some((e) => e.kind === 'draft-fork')) hasDraftFork = true
  }
  if (hasDraftFork) maxForkWing = Math.max(maxForkWing, 1)
  for (const fork of forks) {
    const totalCount = fork.items.length + (fork.hasDraftBranch ? 1 : 0)
    const visualIdx = fork.hasDraftBranch ? fork.items.length : fork.activeIndex
    const leftWing = Math.max(0, visualIdx)
    const rightWing = Math.max(0, totalCount - 1 - visualIdx)
    const wing = Math.max(leftWing, rightWing)
    if (wing > maxForkWing) maxForkWing = wing
  }

  return {
    atoms,
    segments,
    forks,
    topoOrderByOccurrenceKey,
    topoOrderByPlacementId,
    endTopoOrderByOccurrenceKey,
    endTopoOrderByPlacementId,
    totalBars,
    totalForks: forks.length,
    hasDraftFork,
    maxForkWing,
    branchSignature: branchSigParts.join('|') || 'main',
  }
}
