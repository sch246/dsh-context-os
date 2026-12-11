import { createHash } from 'node:crypto'
import type {
  ContextCursor,
  ContextNodeKind,
  ContextWorkspaceGraph,
  FoldRecord,
  FoldSourceSnapshot,
  LoadedNodeContent,
  Placement,
  RemoveRangePlan,
  ToolExchangeBody,
  ToolPairBody,
  ViewCommit,
} from './types.ts'

export interface CompiledPinnedSource {
  placementId: string
  nodeId: string
  slotId?: string
  kind: ContextNodeKind
  title: string
  fromFoldId?: string
}

export interface CrossedBranchPoint {
  forkPlacementId: string
  siblingsCount: number
  externalBranchTipIds: string[]
  /** Index in `pinnedOrder` immediately preceding this branch point; -1 means before the first pinned item. */
  afterPinnedIndex?: number
  /** Immediate pinned nested child fold ID that owns this branch point when expanded. */
  ownerChildFoldId?: string
}

export type CompiledPinnedOrderItem =
  | { kind: 'placement'; placementId: string }
  | { kind: 'fold'; foldId: string }

export interface CompiledFoldState {
  foldId: string
  summaryNodeId: string
  slotId: string
  commitTipPlacementId: string
  pinnedSources: CompiledPinnedSource[]
  /** Interleaved topological order of direct pinned placements and pinned nested child folds. */
  pinnedOrder?: CompiledPinnedOrderItem[]
  /** Recursively compiled states for immediate pinned child folds. */
  pinnedChildFolds?: CompiledFoldState[]
  /** Surviving placement IDs covered by this fold in topological order (zero body disk reads). */
  coveredPlacementIds?: string[]
  stale: boolean
  changedSourceCount: number
  missingSourceCount: number
  aliveSourceCount: number
  totalSourceCount: number
  crossedBranchPoints: CrossedBranchPoint[]
}

export type CompiledActiveEntry =
  | {
      kind: 'placement'
      placementId: string
      nodeId: string
      slotId?: string
    }
  | {
      kind: 'fold'
      foldId: string
      summaryNodeId: string
      nodeId: string
      slotId: string
      fold: FoldRecord
      state: CompiledFoldState
    }
  | {
      kind: 'slice-item'
      sliceId: string
      index: number
      nodeId: string
      slotId?: string
    }

export interface CompiledActiveView {
  cursor: ContextCursor
  effectiveViewVersionId: string | null
  totalChainLength: number
  visibleCount: number
  entries: CompiledActiveEntry[]
  activeFoldIds: string[]
}

export interface CompileActiveViewOptions {
  /** Optional body-file content hash provider (e.g. SQLite node_body_files.content_hash) for zero-disk-read staleness checks. */
  getBodyHash?: (nodeId: string) => string | undefined
  /** Optional fallback body reader used to compute body hashes when `getBodyHash` is omitted. */
  readNodeBody?: (nodeId: string) => LoadedNodeContent | undefined
}

export interface FoldPeekAliveItem {
  status: 'alive'
  index: number
  placementId: string
  slotId?: string
  nodeId: string
  kind: ContextNodeKind
  title: string
  pinned: boolean
  changed: boolean
  textPreview: string
  fullText: string
  toolPair?: ToolPairBody
  toolExchange?: ToolExchangeBody
}

export interface FoldPeekMissingItem {
  status: 'missing'
  index: number
  placementId: string
  slotId?: string
  nodeId: string
  kind: ContextNodeKind
  title: string
  pinnedAtFold: boolean
}

export type FoldPeekItem = FoldPeekAliveItem | FoldPeekMissingItem

export interface FoldPeekResult {
  foldId: string
  summaryNodeId: string
  slotId: string
  title: string
  summaryText: string
  commitTipPlacementId: string
  stale: boolean
  changedSourceCount: number
  missingSourceCount: number
  aliveSourceCount: number
  totalSourceCount: number
  offset: number
  limit: number
  hasMore: boolean
  items: FoldPeekItem[]
  crossedBranchPoints: CrossedBranchPoint[]
}

export class CrossBranchDeleteConfirmError extends Error {
  readonly code = 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED' as const
  readonly plan: RemoveRangePlan

  constructor(plan: RemoveRangePlan, message?: string) {
    super(
      message
        ?? `Deleting range crosses ${plan.branchPointPlacementIds.length} branch point(s) affecting ${plan.affectedExternalBranches} external branch(es); confirmation required`,
    )
    this.name = 'CrossBranchDeleteConfirmError'
    this.plan = plan
  }
}

function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

/**
 * Canonical serialization of node body content matching persisted disk files
 * (`nodes/*.md` and `nodes/*.tool.json`), so in-memory hashes match SQLite `node_body_files.content_hash`.
 */
export function serializeNodeBodyContent(
  kind: ContextNodeKind,
  body: LoadedNodeContent | undefined,
): string {
  if (kind === 'tool-exchange') {
    return `${JSON.stringify(body?.toolExchange ?? {}, null, 2)}\n`
  }
  if (kind === 'tool-pair') {
    return `${JSON.stringify(body?.toolPair ?? {}, null, 2)}\n`
  }
  return body?.text ?? ''
}

export function hasPinnedRecursiveGraph(
  graph: ContextWorkspaceGraph,
  nodeId: string,
  visited = new Set<string>(),
): boolean {
  if (visited.has(nodeId)) return false
  visited.add(nodeId)
  const node = graph.nodes[nodeId]
  if (!node) return false
  if (node.pinned) return true
  if (node.kind === 'container' && node.children) {
    for (const childId of node.children) {
      if (hasPinnedRecursiveGraph(graph, childId, visited)) return true
    }
  }
  return false
}

export function computeNodeSnapshotHash(
  graph: ContextWorkspaceGraph,
  nodeId: string,
  getBodyHash: (nodeId: string) => string | undefined,
  visited = new Set<string>(),
): string {
  if (visited.has(nodeId)) return `cycle:${nodeId}`
  const node = graph.nodes[nodeId]
  if (!node) return `missing:${nodeId}`
  const nextVisited = new Set(visited)
  nextVisited.add(nodeId)

  if (node.kind === 'container') {
    const childHashes = (node.children ?? []).map((cid) =>
      computeNodeSnapshotHash(graph, cid, getBodyHash, nextVisited),
    )
    return sha256(
      JSON.stringify({
        kind: node.kind,
        title: node.title,
        pinned: Boolean(node.pinned),
        children: childHashes,
      }),
    )
  }

  const bodyHash = node.bodyFile ? (getBodyHash(nodeId) ?? '') : ''
  return sha256(
    JSON.stringify({
      kind: node.kind,
      title: node.title,
      pinned: Boolean(node.pinned),
      inlineText: node.inlineText ?? '',
      reasoning: node.reasoning ?? '',
      fileRef: node.fileRef ?? null,
      contentBlocks: node.contentBlocks ?? null,
      messageRole: node.messageRole ?? null,
      bodyHash,
    }),
  )
}

export const ACTIVE_VIEW_CACHE_VERSION = 2

export function makeActiveViewCacheKey(
  cursor: ContextCursor,
  effectiveViewVersionId: string | null,
): string {
  const prefix = `v${ACTIVE_VIEW_CACHE_VERSION}`
  if (cursor.kind === 'empty') return `${prefix}:empty`
  if (cursor.kind === 'slice') return `${prefix}:slice:${cursor.sliceId}`
  return `${prefix}:placement:${cursor.placementId}:v:${effectiveViewVersionId ?? 'null'}`
}

export function resolveEffectiveViewVersionId(
  graph: ContextWorkspaceGraph,
  cursor: ContextCursor,
): string | null {
  if (cursor.kind !== 'placement') return null
  if (cursor.viewVersionId !== undefined) return cursor.viewVersionId
  return graph.branchHeads?.[cursor.placementId]?.viewVersionId ?? null
}

/**
 * Walk `viewCommits` from `viewVersionId` back to root and replay `fold`/`unfold` commits
 * in chronological order to produce the active fold ID set for this branch head.
 */
export function resolveActiveFoldIds(
  graph: ContextWorkspaceGraph,
  viewVersionId: string | null,
): Set<string> {
  const active = new Set<string>()
  if (!viewVersionId || !graph.viewCommits) return active

  const history: Array<{ kind: 'fold' | 'unfold'; foldId: string }> = []
  const visited = new Set<string>()
  let cur: string | null = viewVersionId
  while (cur !== null) {
    if (visited.has(cur)) break
    visited.add(cur)
    const vc: ViewCommit | undefined = graph.viewCommits[cur]
    if (!vc) break
    history.push({ kind: vc.kind, foldId: vc.foldId })
    cur = vc.parentId
  }

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const commit = history[i]!
    if (commit.kind === 'fold') {
      if (graph.folds?.[commit.foldId]) {
        active.add(commit.foldId)
      }
    } else {
      active.delete(commit.foldId)
    }
  }
  return active
}

export interface FlattenedFoldSnapshotEntry {
  snapshot: FoldSourceSnapshot
  /** Child fold ID that originally owned this snapshot (undefined for direct sources). */
  fromFoldId?: string
}

/**
 * Collect ordered covered source snapshots for a fold, including any child folds in its DAG
 * (deduplicated by placementId while tracking `fromFoldId` provenance for nested folds).
 */
export function collectFoldSnapshotEntries(
  graph: ContextWorkspaceGraph,
  fold: FoldRecord,
): FlattenedFoldSnapshotEntry[] {
  // Build placement -> immediate child fold provenance map via DFS over childFoldIds
  const childSourceOwner = new Map<string, string>()
  const extraChildSnapshots: FlattenedFoldSnapshotEntry[] = []
  const visitedFolds = new Set<string>([fold.id])

  const walkChild = (childFoldId: string, topChildFoldId: string): void => {
    if (visitedFolds.has(childFoldId)) return
    visitedFolds.add(childFoldId)
    const childFold = graph.folds?.[childFoldId]
    if (!childFold) return
    for (const snap of childFold.sources) {
      if (!childSourceOwner.has(snap.placementId)) {
        childSourceOwner.set(snap.placementId, topChildFoldId)
      }
      extraChildSnapshots.push({ snapshot: snap, fromFoldId: topChildFoldId })
    }
    for (const nestedId of childFold.childFoldIds ?? []) {
      walkChild(nestedId, topChildFoldId)
    }
  }

  for (const childFoldId of fold.childFoldIds ?? []) {
    walkChild(childFoldId, childFoldId)
  }

  const seenPlacements = new Set<string>()
  const result: FlattenedFoldSnapshotEntry[] = []

  for (const snap of fold.sources) {
    if (seenPlacements.has(snap.placementId)) continue
    seenPlacements.add(snap.placementId)
    const owner = childSourceOwner.get(snap.placementId)
    result.push({
      snapshot: snap,
      ...(owner !== undefined ? { fromFoldId: owner } : {}),
    })
  }

  for (const entry of extraChildSnapshots) {
    if (seenPlacements.has(entry.snapshot.placementId)) continue
    seenPlacements.add(entry.snapshot.placementId)
    result.push(entry)
  }

  return result
}

function collectTransitiveChildFoldIds(
  graph: ContextWorkspaceGraph,
  rootFoldId: string,
  out: Set<string>,
  visiting = new Set<string>(),
): void {
  if (visiting.has(rootFoldId)) return
  visiting.add(rootFoldId)
  const fold = graph.folds?.[rootFoldId]
  if (!fold?.childFoldIds) return
  for (const childId of fold.childFoldIds) {
    out.add(childId)
    collectTransitiveChildFoldIds(graph, childId, out, visiting)
  }
}

export function findBranchTipInGraph(
  graph: ContextWorkspaceGraph,
  placementId: string,
  childrenByParent?: ReadonlyMap<string, Placement[]>,
): string {
  if (!graph.placements[placementId]) return placementId
  let map = childrenByParent
  if (!map) {
    const built = new Map<string, Placement[]>()
    for (const p of Object.values(graph.placements)) {
      if (p.parentId === null || p.omitted) continue
      const list = built.get(p.parentId) ?? []
      list.push(p)
      built.set(p.parentId, list)
    }
    map = built
  }

  const memo = new Map<string, { tipId: string; maxCreatedAt: number }>()
  const resolveBest = (pid: string, visiting: Set<string>): { tipId: string; maxCreatedAt: number } => {
    const cached = memo.get(pid)
    if (cached) return cached
    const self = graph.placements[pid]!
    const children = (map!.get(pid) ?? []).filter((c) => !visiting.has(c.id))
    if (children.length === 0) {
      const leaf = { tipId: pid, maxCreatedAt: self.createdAt }
      memo.set(pid, leaf)
      return leaf
    }
    visiting.add(pid)
    let best: { tipId: string; maxCreatedAt: number } | undefined
    for (const ch of children) {
      const cand = resolveBest(ch.id, visiting)
      if (
        !best
        || cand.maxCreatedAt > best.maxCreatedAt
        || (cand.maxCreatedAt === best.maxCreatedAt && cand.tipId.localeCompare(best.tipId) > 0)
      ) {
        best = cand
      }
    }
    visiting.delete(pid)
    const res = best ?? { tipId: pid, maxCreatedAt: self.createdAt }
    memo.set(pid, res)
    return res
  }

  return resolveBest(placementId, new Set()).tipId
}

function resolvePhysicalChain(graph: ContextWorkspaceGraph, placementId: string): Placement[] {
  const chain: Placement[] = []
  const seen = new Set<string>()
  let cur: Placement | undefined = graph.placements[placementId]
  while (cur) {
    if (seen.has(cur.id)) break
    seen.add(cur.id)
    chain.push(cur)
    cur = cur.parentId === null ? undefined : graph.placements[cur.parentId]
  }
  chain.reverse()
  return chain
}

/**
 * Determine whether a newly created branch tip `tipPlacementId` may safely inherit `viewVersionId`:
 * every active fold in `viewVersionId` must either have been committed at an ancestor of `tipPlacementId`
 * or have all of its surviving covered placements within `tipPlacementId`'s ancestor chain.
 */
export function canInheritViewVersion(
  graph: ContextWorkspaceGraph,
  tipPlacementId: string,
  viewVersionId: string | null,
): boolean {
  if (!viewVersionId) return false
  if (!graph.viewCommits?.[viewVersionId]) return false
  const chainIds = new Set(resolvePhysicalChain(graph, tipPlacementId).map((p) => p.id))
  const activeFolds = resolveActiveFoldIds(graph, viewVersionId)
  return [...activeFolds].every((foldId) => {
    const fold = graph.folds?.[foldId]
    return !fold || isFoldCoveredByChain(graph, fold, chainIds)
  })
}

/** A fold may follow a fork only when its commit, surviving sources, or empty-source anchor fits. */
export function isFoldCoveredByChain(
  graph: ContextWorkspaceGraph,
  fold: FoldRecord,
  chainIds: ReadonlySet<string>,
): boolean {
  if (fold.commitTipPlacementId && chainIds.has(fold.commitTipPlacementId)) return true
  const surviving = collectFoldSnapshotEntries(graph, fold)
    .filter((e) => Boolean(graph.placements[e.snapshot.placementId]))
  if (surviving.length > 0) return surviving.every((e) => chainIds.has(e.snapshot.placementId))
  return (fold.anchorBeforePlacementId !== null && chainIds.has(fold.anchorBeforePlacementId))
    || (fold.anchorAfterPlacementId !== null && chainIds.has(fold.anchorAfterPlacementId))
}

/**
 * Find the newest ancestor ViewCommit of `candidateViewVersionId` whose active folds are strictly
 * scoped within `prefixChainIds` (safe to carry onto a freshly forked branch rooted at that prefix).
 */
export function findInheritablePrefixViewVersion(
  graph: ContextWorkspaceGraph,
  prefixChainIds: ReadonlySet<string>,
  candidateViewVersionId: string | null,
): string | null {
  if (!candidateViewVersionId || !graph.viewCommits || prefixChainIds.size === 0) return null
  const visited = new Set<string>()
  let cur: string | null = candidateViewVersionId
  while (cur !== null) {
    if (visited.has(cur)) break
    visited.add(cur)
    const vc: ViewCommit | undefined = graph.viewCommits[cur]
    if (!vc) break
    const activeFolds = resolveActiveFoldIds(graph, cur)
    if ([...activeFolds].every((fid) => {
      const fold = graph.folds?.[fid]
      return !fold || isFoldCoveredByChain(graph, fold, prefixChainIds)
    })) return cur
    cur = vc.parentId
  }
  return null
}

/**
 * Pure reference compiler that projects a physical placement tree + branch-tail fold commits
 * (or slice / empty cursor) into the ordered visible entries for the active branch.
 */
export function compileActiveView(
  graph: ContextWorkspaceGraph,
  cursor?: ContextCursor,
  readNodeBodyOrOptions?:
    | ((nodeId: string) => LoadedNodeContent | undefined)
    | CompileActiveViewOptions,
): CompiledActiveView {
  const effectiveCursor = cursor ?? graph.activeCursor
  const options: CompileActiveViewOptions =
    typeof readNodeBodyOrOptions === 'function'
      ? { readNodeBody: readNodeBodyOrOptions }
      : (readNodeBodyOrOptions ?? {})

  if (effectiveCursor.kind === 'empty') {
    return {
      cursor: effectiveCursor,
      effectiveViewVersionId: null,
      totalChainLength: 0,
      visibleCount: 0,
      entries: [],
      activeFoldIds: [],
    }
  }

  if (effectiveCursor.kind === 'slice') {
    const slice = graph.slices[effectiveCursor.sliceId]
    if (!slice) throw new Error(`Missing slice "${effectiveCursor.sliceId}"`)
    const entries: CompiledActiveEntry[] = slice.nodeIds.map((nodeId, index) => {
      const slotId = slice.itemSlotIds?.[index]
      return {
        kind: 'slice-item',
        sliceId: slice.id,
        index,
        nodeId,
        ...(slotId !== undefined ? { slotId } : {}),
      }
    })
    return {
      cursor: effectiveCursor,
      effectiveViewVersionId: null,
      totalChainLength: entries.length,
      visibleCount: entries.length,
      entries,
      activeFoldIds: [],
    }
  }

  // Placement cursor
  const physicalChain = resolvePhysicalChain(graph, effectiveCursor.placementId)
  const visiblePhysicalChain = physicalChain.filter((p) => !p.omitted)
  const effectiveViewVersionId = resolveEffectiveViewVersionId(graph, effectiveCursor)
  const activeFoldIdSet = resolveActiveFoldIds(graph, effectiveViewVersionId)

  // Fast path: no active folds on this branch
  if (activeFoldIdSet.size === 0) {
    const entries: CompiledActiveEntry[] = visiblePhysicalChain.map((p) => ({
      kind: 'placement',
      placementId: p.id,
      nodeId: p.nodeId,
      ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
    }))
    return {
      cursor: effectiveCursor,
      effectiveViewVersionId,
      totalChainLength: physicalChain.length,
      visibleCount: entries.length,
      entries,
      activeFoldIds: [],
    }
  }

  // Exclude active folds that are swallowed as childFoldIds of another active fold
  const swallowedFoldIds = new Set<string>()
  for (const fid of activeFoldIdSet) {
    collectTransitiveChildFoldIds(graph, fid, swallowedFoldIds)
  }
  const topLevelFolds: FoldRecord[] = []
  for (const fid of activeFoldIdSet) {
    if (swallowedFoldIds.has(fid)) continue
    const fold = graph.folds?.[fid]
    if (fold) topLevelFolds.push(fold)
  }
  topLevelFolds.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))

  // Build hash helper (prefers zero-disk-read getBodyHash; falls back to readNodeBody)
  const bodyHashMemo = new Map<string, string | undefined>()
  const getBodyHash = (nodeId: string): string | undefined => {
    if (bodyHashMemo.has(nodeId)) return bodyHashMemo.get(nodeId)
    let h: string | undefined
    if (options.getBodyHash) {
      h = options.getBodyHash(nodeId)
    } else if (options.readNodeBody) {
      const node = graph.nodes[nodeId]
      if (node?.bodyFile) {
        const body = options.readNodeBody(nodeId)
        h = sha256(serializeNodeBodyContent(node.kind, body))
      }
    }
    bodyHashMemo.set(nodeId, h)
    return h
  }

  const physicalIndexById = new Map<string, number>()
  for (let i = 0; i < physicalChain.length; i += 1) {
    physicalIndexById.set(physicalChain[i]!.id, i)
  }
  const visibleIndexById = new Map<string, number>()
  for (let i = 0; i < visiblePhysicalChain.length; i += 1) {
    visibleIndexById.set(visiblePhysicalChain[i]!.id, i)
  }

  // Lazily build non-omitted children adjacency map for crossedBranchPoints
  const childrenByParent = new Map<string, Placement[]>()
  for (const p of Object.values(graph.placements)) {
    if (p.parentId === null || p.omitted) continue
    const list = childrenByParent.get(p.parentId) ?? []
    list.push(p)
    childrenByParent.set(p.parentId, list)
  }

  // Evaluate each top-level active fold
  const suppressedVisibleIndices = new Set<number>()
  const replaceAtVisibleIndex = new Map<number, CompiledActiveEntry[]>()
  const beforeVisibleIndex = new Map<number, CompiledActiveEntry[]>()
  const afterVisibleIndex = new Map<number, CompiledActiveEntry[]>()
  const headDetachedFolds: CompiledActiveEntry[] = []

  const pushMapEntry = (map: Map<number, CompiledActiveEntry[]>, idx: number, entry: CompiledActiveEntry): void => {
    const list = map.get(idx) ?? []
    list.push(entry)
    map.set(idx, list)
  }

  const compileFoldStateRecursive = (
    targetFold: FoldRecord,
    visitingFolds: Set<string>,
  ): {
    state: CompiledFoldState
    coveredVisibleIndices: number[]
    firstSurvivingVisibleIdx: number
  } => {
    const nextVisiting = new Set(visitingFolds)
    nextVisiting.add(targetFold.id)

    // Detect immediate child folds whose summary node itself is pinned (recursive sub-regions)
    const pinnedChildFoldStates = new Map<string, CompiledFoldState>()
    const placementOwnerPinnedChildFold = new Map<string, string>()
    for (const childFoldId of targetFold.childFoldIds ?? []) {
      if (nextVisiting.has(childFoldId)) continue
      const childFold = graph.folds?.[childFoldId]
      if (!childFold) continue
      const childSummaryNode = graph.nodes[childFold.summaryNodeId]
      if (!childSummaryNode || !hasPinnedRecursiveGraph(graph, childSummaryNode.id)) continue
      const childCompiled = compileFoldStateRecursive(childFold, nextVisiting)
      pinnedChildFoldStates.set(childFoldId, childCompiled.state)
      for (const { snapshot } of collectFoldSnapshotEntries(graph, childFold)) {
        if (!placementOwnerPinnedChildFold.has(snapshot.placementId)) {
          placementOwnerPinnedChildFold.set(snapshot.placementId, childFoldId)
        }
      }
    }

    const snapshotEntries = collectFoldSnapshotEntries(graph, targetFold)
    const pinnedSources: CompiledPinnedSource[] = []
    const pinnedOrder: CompiledPinnedOrderItem[] = []
    const emittedPinnedChildFoldIds = new Set<string>()
    const crossedBranchPoints: CrossedBranchPoint[] = []
    const seenForkIds = new Set<string>()
    let changedSourceCount = 0
    let missingSourceCount = 0
    let aliveSourceCount = 0
    const totalSourceCount = snapshotEntries.length

    let firstSurvivingVisibleIdx = Number.POSITIVE_INFINITY
    const coveredVisibleIndices: number[] = []
    const coveredPlacementIds: string[] = []

    for (const { snapshot, fromFoldId } of snapshotEntries) {
      const visIdx = visibleIndexById.get(snapshot.placementId)
      const placement = graph.placements[snapshot.placementId]
      const isAliveOnChain = placement !== undefined && !placement.omitted && visIdx !== undefined
      if (!isAliveOnChain) {
        missingSourceCount += 1
        continue
      }

      aliveSourceCount += 1
      coveredVisibleIndices.push(visIdx)
      coveredPlacementIds.push(placement.id)
      if (visIdx < firstSurvivingVisibleIdx) {
        firstSurvivingVisibleIdx = visIdx
      }

      const ownerChildFoldId = placementOwnerPinnedChildFold.get(placement.id)
      if (ownerChildFoldId !== undefined && !emittedPinnedChildFoldIds.has(ownerChildFoldId)) {
        emittedPinnedChildFoldIds.add(ownerChildFoldId)
        pinnedOrder.push({ kind: 'fold', foldId: ownerChildFoldId })
      }

      const node = graph.nodes[placement.nodeId]
      const currentPinned = node ? hasPinnedRecursiveGraph(graph, node.id) : false
      const currentHash = node ? computeNodeSnapshotHash(graph, node.id, getBodyHash) : `missing:${placement.nodeId}`
      if (
        placement.nodeId !== snapshot.nodeId
        || currentHash !== snapshot.contentHash
        || currentPinned !== snapshot.pinnedAtFold
      ) {
        changedSourceCount += 1
      }

      if (currentPinned && node) {
        pinnedSources.push({
          placementId: placement.id,
          nodeId: node.id,
          ...(placement.slotId !== undefined ? { slotId: placement.slotId } : {}),
          kind: node.kind,
          title: node.title,
          ...(fromFoldId !== undefined ? { fromFoldId } : {}),
        })
        if (ownerChildFoldId === undefined) {
          pinnedOrder.push({ kind: 'placement', placementId: placement.id })
        }
      }

      // Check crossed branch points on this surviving source placement
      const physIdx = physicalIndexById.get(placement.id)
      const nextOnChainId =
        physIdx !== undefined && physIdx + 1 < physicalChain.length
          ? physicalChain[physIdx + 1]!.id
          : undefined
      const directChildren = childrenByParent.get(placement.id) ?? []
      const externalChildren = directChildren.filter((ch) => ch.id !== nextOnChainId)
      if (externalChildren.length > 0 && !seenForkIds.has(placement.id)) {
        seenForkIds.add(placement.id)
        const externalBranchTipIds = [
          ...new Set(externalChildren.map((ch) => findBranchTipInGraph(graph, ch.id, childrenByParent))),
        ]
        crossedBranchPoints.push({
          forkPlacementId: placement.id,
          siblingsCount: directChildren.length,
          externalBranchTipIds,
          afterPinnedIndex: pinnedOrder.length - 1,
          ...(ownerChildFoldId !== undefined ? { ownerChildFoldId } : {}),
        })
      }
    }

    // Preserve any pinned child fold whose covered placements were all deleted elsewhere (non-blocking staleness)
    for (const childFoldId of pinnedChildFoldStates.keys()) {
      if (!emittedPinnedChildFoldIds.has(childFoldId)) {
        emittedPinnedChildFoldIds.add(childFoldId)
        pinnedOrder.push({ kind: 'fold', foldId: childFoldId })
      }
    }

    const pinnedChildFolds = pinnedChildFoldStates.size > 0 ? [...pinnedChildFoldStates.values()] : undefined

    const state: CompiledFoldState = {
      foldId: targetFold.id,
      summaryNodeId: targetFold.summaryNodeId,
      slotId: targetFold.slotId,
      commitTipPlacementId: targetFold.commitTipPlacementId,
      pinnedSources,
      ...(pinnedOrder.length > 0 ? { pinnedOrder } : {}),
      ...(pinnedChildFolds !== undefined ? { pinnedChildFolds } : {}),
      coveredPlacementIds,
      stale: missingSourceCount > 0 || changedSourceCount > 0,
      changedSourceCount,
      missingSourceCount,
      aliveSourceCount,
      totalSourceCount,
      crossedBranchPoints,
    }

    return { state, coveredVisibleIndices, firstSurvivingVisibleIdx }
  }

  for (const fold of topLevelFolds) {
    const { state, coveredVisibleIndices, firstSurvivingVisibleIdx } = compileFoldStateRecursive(
      fold,
      new Set<string>(),
    )

    const foldEntry: CompiledActiveEntry = {
      kind: 'fold',
      foldId: fold.id,
      summaryNodeId: fold.summaryNodeId,
      nodeId: fold.summaryNodeId,
      slotId: fold.slotId,
      fold,
      state,
    }

    if (coveredVisibleIndices.length > 0 && Number.isFinite(firstSurvivingVisibleIdx)) {
      for (const idx of coveredVisibleIndices) {
        suppressedVisibleIndices.add(idx)
      }
      pushMapEntry(replaceAtVisibleIndex, firstSurvivingVisibleIdx, foldEntry)
    } else {
      // All sources were truly deleted -> non-blocking anchor positioning
      const beforeIdx =
        fold.anchorBeforePlacementId !== null ? visibleIndexById.get(fold.anchorBeforePlacementId) : undefined
      const afterIdx =
        fold.anchorAfterPlacementId !== null ? visibleIndexById.get(fold.anchorAfterPlacementId) : undefined
      if (beforeIdx !== undefined) {
        pushMapEntry(afterVisibleIndex, beforeIdx, foldEntry)
      } else if (afterIdx !== undefined) {
        pushMapEntry(beforeVisibleIndex, afterIdx, foldEntry)
      } else {
        headDetachedFolds.push(foldEntry)
      }
    }
  }

  // Emit ordered entries
  const entries: CompiledActiveEntry[] = [...headDetachedFolds]
  for (let i = 0; i < visiblePhysicalChain.length; i += 1) {
    const beforeList = beforeVisibleIndex.get(i)
    if (beforeList) entries.push(...beforeList)

    const replacements = replaceAtVisibleIndex.get(i)
    if (replacements) {
      entries.push(...replacements)
    } else if (!suppressedVisibleIndices.has(i)) {
      const p = visiblePhysicalChain[i]!
      entries.push({
        kind: 'placement',
        placementId: p.id,
        nodeId: p.nodeId,
        ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
      })
    }

    const afterList = afterVisibleIndex.get(i)
    if (afterList) entries.push(...afterList)
  }

  return {
    cursor: effectiveCursor,
    effectiveViewVersionId,
    totalChainLength: physicalChain.length,
    visibleCount: entries.length,
    entries,
    activeFoldIds: topLevelFolds.map((f) => f.id),
  }
}

function countExternalLeafTips(
  rootId: string,
  childrenByParent: ReadonlyMap<string, Placement[]>,
  visiting = new Set<string>(),
): number {
  if (visiting.has(rootId)) return 0
  visiting.add(rootId)
  const children = childrenByParent.get(rootId) ?? []
  if (children.length === 0) {
    visiting.delete(rootId)
    return 1
  }
  let count = 0
  for (const ch of children) {
    count += countExternalLeafTips(ch.id, childrenByParent, visiting)
  }
  visiting.delete(rootId)
  return count
}

/**
 * Pure topology planner for `placement.removeRange`.
 * Checks the full physical selection for external branches, including pinned fork points
 * crossed after a removable shared ancestor.
 */
export function planRemoveRangeInGraph(
  graph: ContextWorkspaceGraph,
  placementIds: readonly string[],
  options: { respectPinned?: boolean } = {},
): RemoveRangePlan {
  if (placementIds.length === 0) {
    throw new Error('placement.removeRange requires placementIds')
  }
  const activeChain =
    graph.activeCursor.kind === 'placement'
      ? resolvePhysicalChain(graph, graph.activeCursor.placementId)
      : []
  const activeIndexById = new Map<string, number>()
  for (let i = 0; i < activeChain.length; i += 1) {
    activeIndexById.set(activeChain[i]!.id, i)
  }

  const placements: Placement[] = []
  for (let i = 0; i < placementIds.length; i += 1) {
    const pid = placementIds[i]!
    const p = graph.placements[pid]
    if (!p) throw new Error(`Placement "${pid}" not found`)
    if (i > 0 && p.parentId !== placementIds[i - 1]) {
      throw new Error('placement.removeRange placementIds must form a contiguous chain')
    }
    placements.push(p)
  }

  const respectPinned = options.respectPinned ?? true
  const removablePlacementIds: string[] = []
  const skippedPinnedPlacementIds: string[] = []
  for (const p of placements) {
    if (respectPinned && hasPinnedRecursiveGraph(graph, p.nodeId)) {
      skippedPinnedPlacementIds.push(p.id)
    } else {
      removablePlacementIds.push(p.id)
    }
  }

  const childrenByParent = new Map<string, Placement[]>()
  for (const p of Object.values(graph.placements)) {
    if (p.parentId === null || p.omitted) continue
    const list = childrenByParent.get(p.parentId) ?? []
    list.push(p)
    childrenByParent.set(p.parentId, list)
  }

  const branchPointPlacementIds: string[] = []
  let affectedExternalBranches = 0
  const removableSet = new Set(removablePlacementIds)
  const firstRemovableIdx = placements.findIndex((p) => removableSet.has(p.id))
  for (let i = 0; i < placements.length; i += 1) {
    const pid = placements[i]!.id
    const activeIdx = activeIndexById.get(pid)
    const activeNextId =
      activeIdx !== undefined && activeIdx + 1 < activeChain.length
        ? activeChain[activeIdx + 1]!.id
        : undefined
    const directChildren = childrenByParent.get(pid) ?? []
    const externalChildren = directChildren.filter((ch) => ch.id !== activeNextId)
    if (externalChildren.length > 0
      && (removableSet.has(pid) || (firstRemovableIdx >= 0 && firstRemovableIdx < i))) {
      branchPointPlacementIds.push(pid)
      for (const ext of externalChildren) {
        affectedExternalBranches += countExternalLeafTips(ext.id, childrenByParent)
      }
    }
  }

  const affectedFoldIds: string[] = []
  if (removableSet.size > 0 && graph.folds) {
    for (const fold of Object.values(graph.folds)) {
      if (fold.sources.some((s) => removableSet.has(s.placementId))) {
        affectedFoldIds.push(fold.id)
      }
    }
    affectedFoldIds.sort()
  }

  return {
    baseRevision: graph.revision ?? 0,
    placementIds: [...placementIds],
    removablePlacementIds,
    skippedPinnedPlacementIds,
    crossesBranchPoint: branchPointPlacementIds.length > 0,
    branchPointPlacementIds,
    affectedExternalBranches,
    affectedFoldIds,
  }
}
