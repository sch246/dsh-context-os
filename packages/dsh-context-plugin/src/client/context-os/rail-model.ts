/**
 * Pure topology model builder for the Phase 5-R2 2D Branch-Dot & User-Bar Right Rail.
 */
import type { TurnRailItem } from './host-kit.tsx'
import type { ReconciledFlowItem } from './reconcile-step.ts'
import type { ChainNodeView, SiblingOption } from './types.ts'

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
}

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
}

export type RailAtom = RailBarAtom | RailForkAtom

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

export function buildAccordionRailModel(input: {
  readonly reconciledItems: readonly ReconciledFlowItem[]
  readonly turnByOccurrenceKey?: ReadonlyMap<string, number>
  readonly nativeRailItems?: readonly TurnRailItem[]
  readonly visibleUsers?: ReadonlySet<string>
}): AccordionRailModel {
  const {
    reconciledItems,
    turnByOccurrenceKey,
    nativeRailItems,
    visibleUsers = EMPTY_STRING_SET,
  } = input

  const nativeByTurn = new Map<number, TurnRailItem>()
  for (const item of nativeRailItems ?? []) {
    nativeByTurn.set(item.turn, item)
  }

  const atoms: MutableAtom[] = []
  const forks: MutableForkAtom[] = []
  const segmentBars: MutableBarAtom[][] = [[]]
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
  const appendUsers = (parent: ChainNodeView, key: string): void => {
    parent.children?.forEach((child, index) => {
      const occurrenceKey = `${key}/c${index}:${child.nodeId}`
      if (child.kind === 'container') appendUsers(child, occurrenceKey)
      if (child.kind !== 'user' || !visibleUsers.has(occurrenceKey)) return
      const prompt = nodeSnippet(child) || '用户消息'
      pushBar({
        kind: 'bar', id: `bar:${occurrenceKey}`, topoOrder: allocTopo(), anchorOccurrenceKey: occurrenceKey,
        label: prompt, previewPrompt: prompt, previewResponse: '',
        span: { occurrenceKeys: [occurrenceKey], placementIds: [], forkPlacementIds: [] },
      })
    })
  }

  for (const item of reconciledItems) {
    if (item.kind === 'committed') {
      const node = item.node
      const turn = turnByOccurrenceKey?.get(item.occurrenceKey) ?? node.origin?.turn
      const nativeTurnInfo = turn !== undefined ? nativeByTurn.get(turn) : undefined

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
          anchorOccurrenceKey: item.occurrenceKey,
          span: {
            occurrenceKeys: [],
            placementIds: [],
            forkPlacementIds: [forkPlacementId],
          },
        })
      }

      const itemStartTopo = allocTopo()
      topoOrderByOccurrenceKey.set(item.occurrenceKey, itemStartTopo)
      if (node.placementId) {
        topoOrderByPlacementId.set(node.placementId, itemStartTopo)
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
          label: promptText,
          previewPrompt: promptText,
          previewResponse: nativeTurnInfo?.response || '',
          span: {
            occurrenceKeys: [item.occurrenceKey],
            placementIds: node.placementId ? [node.placementId] : [],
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
      attachBlockToActiveSpan(item.occurrenceKey, node.placementId, respSnippet)
      if (node.children && visibleUsers.size) appendUsers(node, item.occurrenceKey)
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
        label: promptText,
        previewPrompt: promptText,
        previewResponse: nativeTurnInfo?.response || '',
        span: {
          occurrenceKeys: [item.occurrenceKey],
          placementIds: [],
          forkPlacementIds: [],
        },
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

  // Finalize segments (strictly `forks.length + 1`)
  const segments: RailSegmentModel[] = segmentBars.map((bars, index) => {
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
      spanOccurrenceKeys,
      spanPlacementIds,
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
    topoOrderByOccurrenceKey,
    topoOrderByPlacementId,
    endTopoOrderByOccurrenceKey,
    endTopoOrderByPlacementId,
    totalBars,
    totalForks: forks.length,
    maxForkWing,
    branchSignature: branchSigParts.join('|') || 'main',
  }
}
