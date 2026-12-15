import type {
  ContextCursor,
  ContextNodeKind,
  ContextNodeMeta,
  ContextWorkspaceGraph,
  LoadedNodeContent,
  Placement,
  RemoveRangePlan,
} from './types.ts'

export type CompiledActiveEntry =
  | {
      kind: 'placement'
      placementId: string
      nodeId: string
      slotId?: string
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
  totalChainLength: number
  visibleCount: number
  entries: CompiledActiveEntry[]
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

/** Keep physical child indices for editing. Only these children enter model requests. */
export function effectiveChildren(node: ContextNodeMeta): string[] {
  const children = node.children ?? []
  if (!node.compression) return children
  const frozen = new Set(node.compression.frozenSlotIds)
  const slots = node.childSlotIds
  if (!slots || slots.length !== children.length || frozen.size === 0 ||
    !slots.includes(node.compression.summarySlotId) || frozen.has(node.compression.summarySlotId)) {
    throw new Error(`Invalid compression slots on ${node.id}`)
  }
  const active = children.filter((_, i) => !frozen.has(slots[i]!))
  if (active.length + frozen.size !== children.length) throw new Error(`Missing frozen slots on ${node.id}`)
  return active
}

/** Inner compression is atomic. Pin its group explicitly to keep it visible in the next layer. */
export function retainForCompression(graph: ContextWorkspaceGraph, nodeId: string): boolean {
  const node = graph.nodes[nodeId]
  if (!node) throw new Error(`Missing compression target ${nodeId}`)
  if (node.pinned) return true
  return node.kind === 'container' && !node.compression &&
    (node.children ?? []).some(id => retainForCompression(graph, id))
}

export function planCompressionInGraph(graph: ContextWorkspaceGraph, placementIds: string[]) {
  const plan = planRemoveRangeInGraph(graph, placementIds, { respectPinned: false, includeOmitted: true })
  const frozenPlacementIds = placementIds.filter(id => !retainForCompression(graph, graph.placements[id]!.nodeId))
  const kind = plan.branchPointPlacementIds.length === 0 ? 'none' as const
    : plan.branchPointPlacementIds.some(id => id !== placementIds.at(-1)) ? 'middle' as const : 'end' as const
  const warnings: string[] = []
  if (frozenPlacementIds.some(id => hasPinnedRecursiveGraph(graph, graph.placements[id]!.nodeId))) {
    warnings.push('已有压缩组将整体冻结，其中的钉住项也会暂时退出上下文。')
  }
  return {
    branchImpact: { kind, affectedBranchCount: plan.affectedExternalBranches },
    frozenPlacementIds, frozenCount: frozenPlacementIds.length,
    retainedCount: placementIds.length - frozenPlacementIds.length, warnings,
  }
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
    for (const childId of effectiveChildren(node)) {
      if (hasPinnedRecursiveGraph(graph, childId, visited)) return true
    }
  }
  return false
}

export function makeActiveViewCacheKey(cursor: ContextCursor): string {
  const prefix = 'v3'
  if (cursor.kind === 'empty') return `${prefix}:empty`
  if (cursor.kind === 'slice') return `${prefix}:slice:${cursor.sliceId}`
  return `${prefix}:placement:${cursor.placementId}`
}

export function compareBranchOrder(a: Placement, b: Placement): number {
  return a.createdAt - b.createdAt || a.id.localeCompare(b.id)
}

// Resolve each subtree once, without recursing down a potentially very long conversation.
export function indexBranchTips(graph: ContextWorkspaceGraph): Map<string, Placement> {
  const placements = Object.values(graph.placements)
  const remaining = new Map<string, number>()
  for (const p of placements) {
    if (p.parentId !== null && !p.omitted) remaining.set(p.parentId, (remaining.get(p.parentId) ?? 0) + 1)
  }
  const ready = placements.filter(p => !remaining.has(p.id))
  const tips = new Map<string, Placement>()
  while (ready.length > 0) {
    const p = ready.pop()!
    const tip = tips.get(p.id) ?? p
    tips.set(p.id, tip)
    if (p.parentId === null || p.omitted) continue
    const parent = graph.placements[p.parentId]
    if (!parent) continue
    const best = tips.get(parent.id)
    if (!best || compareBranchOrder(tip, best) > 0) {
      tips.set(parent.id, tip)
    }
    const count = remaining.get(parent.id)! - 1
    remaining.set(parent.id, count)
    if (count === 0) ready.push(parent)
  }
  return tips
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
 * Pure reference compiler that projects the selected placement chain or slice
 * into ordered visible entries.
 */
export function compileActiveView(
  graph: ContextWorkspaceGraph,
  cursor?: ContextCursor,
): CompiledActiveView {
  const effectiveCursor = cursor ?? graph.activeCursor
  if (effectiveCursor.kind === 'empty') {
    return {
      cursor: effectiveCursor,
      totalChainLength: 0,
      visibleCount: 0,
      entries: [],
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
      totalChainLength: entries.length,
      visibleCount: entries.length,
      entries,
    }
  }

  const physicalChain = resolvePhysicalChain(graph, effectiveCursor.placementId)
  const entries: CompiledActiveEntry[] = physicalChain.filter(p => !p.omitted).map(p => ({
    kind: 'placement',
    placementId: p.id,
    nodeId: p.nodeId,
    ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
  }))
  return {
    cursor: effectiveCursor,
    totalChainLength: physicalChain.length,
    visibleCount: entries.length,
    entries,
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
  options: { respectPinned?: boolean; includeOmitted?: boolean } = {},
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
    if (p.parentId === null || (!options.includeOmitted && p.omitted)) continue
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

  return {
    baseRevision: graph.revision ?? 0,
    placementIds: [...placementIds],
    removablePlacementIds,
    skippedPinnedPlacementIds,
    crossesBranchPoint: branchPointPlacementIds.length > 0,
    branchPointPlacementIds,
    affectedExternalBranches,
  }
}
