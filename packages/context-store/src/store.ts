import { randomUUID } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  statSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import YAML from 'yaml'
import {
  compileActiveView,
  compareBranchOrder,
  indexBranchTips,
  effectiveChildren,
  CrossBranchDeleteConfirmError,
  planRemoveRangeInGraph,
  planCompressionInGraph,
  retainForCompression,
  type CompiledActiveView,
} from './active-view.ts'
import {
  computeLegacyToolExchangeReplayHash,
  computeToolCallFingerprint,
  computeToolExchangeReplayHash,
  hashContent,
  materializeGraph,
  readSafeWorkspaceFile,
  type MaterializeOptions,
} from './materialize.ts'
import { applyNestedEditPath, planNestedEdit } from './nested-edit.ts'
import {
  ProjectionOverlayStore,
  type UpsertAutoProjectionInput,
  type UpsertCallAutoProjectionInput,
} from './projection-overlay.ts'
import { allocateSlotId, ensureGraphSlotIds, isValidSlotId } from './slot-ids.ts'
import { computeCompiledAssistantReplayHash } from './step-translator.ts'
import { parseRawBodyFile } from './sqlite/sqlite-backend.ts'
import {
  importYamlWorkspaceToSqlite,
  SQLITE_DB_FILENAME,
  SqliteConflictError,
  SqliteContextBackend,
  type ContextSearchHit,
  type ContextSearchOptions,
  type ExternalSyncResult,
  type ReconcileBodyFilesOptions,
} from './sqlite/index.ts'
import {
  CONTEXT_GRAPH_VERSION,
  type AutoGroupMeta,
  type AutoProjectionEntry,
  type AutoProjectionState,
  type ChildStepRef,
  type ContextCursor,
  type EditCommitMode,
  type ContextNodeKind,
  type ContextNodeMeta,
  type ContextNodeOrigin,
  type ContextOp,
  type ContextWorkspaceGraph,
  type FileRefConfig,
  type GroupDraftNode,
  type LoadedNodeContent,
  type ManagedPolicy,
  type MaterializedContext,
  type Placement,
  type RemoveRangePlan,
  type SerializedBlock,
  type SiblingBranchInfo,
  type ToolCallDisplayMeta,
  type ToolExchangeBody,
  type ToolPairBody,
  type ToolResultEntry,
} from './types.ts'
import {
  ContextValidationError,
  validateToolExchangeBody,
  validateToolPairBody,
  validateWorkspaceGraph,
} from './validate.ts'

const GRAPH_FILENAME = 'graph.yaml'
const NODES_DIR = 'nodes'
const MAX_UNDO_HISTORY = 50

interface WorkspaceSnapshot {
  graph: ContextWorkspaceGraph
  bodies: Map<string, LoadedNodeContent>
}

export interface CreateWorkspaceOptions {
  id?: string
  title?: string
  projectRoot?: string
}

export interface ApplyOpMeta {
  removedCount?: number
  skippedPinnedCount?: number
  dissolvedGroup?: boolean
  restoredCount?: number
  groupPlacementId?: string
  groupChildSlotPath?: string[]
  frozenCount?: number
  /** Original compression group node IDs opened by an edit cut. */
  decompressNodeIds?: string[]
  /** Maps replaced placement IDs (non-fork compress/decompress) to their surviving replacement placement ID. */
  placementRemap?: Record<string, string>
}

export interface ApplyOpResult {
  createdId?: string
  meta?: ApplyOpMeta
  graph: ContextWorkspaceGraph
}

export interface ApplyOpsResult {
  createdId?: string
  createdIds: Array<string | undefined>
  meta?: ApplyOpMeta
  opMetas?: Array<ApplyOpMeta | undefined>
  graph: ContextWorkspaceGraph
}

type CandidateMaterializeOptions = Pick<MaterializeOptions, 'managedOverrides' | 'allowExternalFileRefs' | 'maxLiveFileBytes'>

export interface ApplyOpOptions {
  /** Optional optimistic concurrency guard; rejects with ContextConflictError if disk/memory revision differs. */
  expectedRevision?: number
  /** Whether to push this mutation onto the undo stack (default true; set false for automatic system bookkeeping). */
  recordUndo?: boolean
  /** Inspect a validated mutation synchronously before writing it. Throw to abort the mutation. */
  inspectCandidate?: (candidate: {
    opMetas: readonly (ApplyOpMeta | undefined)[]
    materializeBefore: (options?: CandidateMaterializeOptions) => MaterializedContext
    materializeAfter: (options?: CandidateMaterializeOptions) => MaterializedContext
  }) => void
  /** Optional test barrier invoked after pre-writing new body files and immediately before SQLite BEGIN IMMEDIATE. */
  beforeCommitTx?: (createdFiles: readonly string[]) => void
}

export class ContextConflictError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ContextConflictError'
  }
}

function assertSafeId(kind: string, id: string): void {
  if (!id || id.trim().length === 0 || id.includes('/') || id.includes('\\') || id.includes('..') || /\s/.test(id)) {
    throw new Error(`Invalid ${kind} id "${id}"`)
  }
}

function stampToolMetaHashes(
  toolMeta: Record<string, ToolCallDisplayMeta> | undefined,
  body: ToolExchangeBody | ToolPairBody | undefined,
): Record<string, ToolCallDisplayMeta> | undefined {
  if (!toolMeta || !body) return toolMeta
  const calls = 'call' in body ? [body.call] : body.calls
  const results = 'result' in body ? [body.result] : body.results
  const callsById = new Map(calls.map((c) => [c.callId, c]))
  const resultsById = new Map(results.map((r) => [r.callId, r]))
  const stamped: Record<string, ToolCallDisplayMeta> = {}
  for (const [callId, entry] of Object.entries(toolMeta)) {
    const call = callsById.get(callId)
    const result = resultsById.get(callId)
    if (!call || !result) continue
    stamped[callId] = {
      ...structuredClone(entry),
      contentHash: entry.contentHash ?? computeToolCallFingerprint(call, result),
    }
  }
  return Object.keys(stamped).length > 0 ? stamped : undefined
}

function makeId(prefix: string): string {
  return `${prefix}_${randomUUID().slice(0, 8)}`
}

function ensureContainerChildSlotIds(graph: ContextWorkspaceGraph, container: ContextNodeMeta): string[] {
  const children = container.children ?? []
  if (children.length === 0) {
    delete container.childSlotIds
    return []
  }
  const existing = Array.isArray(container.childSlotIds) ? container.childSlotIds : []
  const aligned: string[] = new Array<string>(children.length)
  for (let i = 0; i < children.length; i += 1) {
    const sid = existing[i]
    aligned[i] = typeof sid === 'string' && sid.length > 0 ? sid : allocateSlotId(graph)
  }
  container.childSlotIds = aligned
  return aligned
}

function setContainerChildrenWithSlots(
  container: ContextNodeMeta,
  children: string[],
  childSlotIds: string[],
): void {
  if (container.compression) {
    const { summarySlotId, frozenSlotIds } = container.compression
    if (childSlotIds[0] !== summarySlotId) {
      throw new ContextConflictError('Decompress the group before removing or moving its summary')
    }
    const oldSlots = container.childSlotIds!
    let lastOld = -2
    let lastNew = -1
    for (const slot of frozenSlotIds) {
      const oldIndex = oldSlots.indexOf(slot)
      const newIndex = childSlotIds.indexOf(slot)
      if (newIndex <= lastNew || children[newIndex] !== container.children![oldIndex] ||
          (oldIndex === lastOld + 1 && newIndex !== lastNew + 1)) {
        throw new ContextConflictError('Decompress the group before changing its frozen members')
      }
      lastOld = oldIndex
      lastNew = newIndex
    }
  }
  container.children = children
  if (children.length > 0) {
    container.childSlotIds = childSlotIds
  } else {
    delete container.childSlotIds
  }
}

function validateExplicitSlotIdsAgainstOwner(
  oldNodeIds: readonly string[],
  oldSlotIds: readonly string[] | undefined,
  newNodeIds: readonly string[],
  explicitSlotIds: readonly (string | undefined)[] | undefined,
  ownerLabel: string,
  origNodeIdKeys: readonly string[] = newNodeIds,
): Map<number, string> {
  const claimedByIndex = new Map<number, string>()
  if (explicitSlotIds === undefined) return claimedByIndex
  if (explicitSlotIds.length !== newNodeIds.length) {
    throw new ContextValidationError([
      `${ownerLabel}: explicit slotIds length (${explicitSlotIds.length}) must match items length (${newNodeIds.length})`,
    ])
  }

  const ownedSlotToNodeId = new Map<string, string>()
  if (oldSlotIds) {
    for (let i = 0; i < oldNodeIds.length; i += 1) {
      const sid = oldSlotIds[i]
      if (sid) {
        ownedSlotToNodeId.set(sid, oldNodeIds[i]!)
      }
    }
  }

  const seenExplicit = new Set<string>()
  for (let idx = 0; idx < newNodeIds.length; idx += 1) {
    const reqSlot = explicitSlotIds[idx]
    if (reqSlot === undefined) continue
    if (!isValidSlotId(reqSlot)) {
      throw new ContextValidationError([
        `${ownerLabel}: invalid explicit slotId "${String(reqSlot)}" at index ${idx}`,
      ])
    }
    if (seenExplicit.has(reqSlot)) {
      throw new ContextValidationError([
        `${ownerLabel}: duplicate explicit slotId "${reqSlot}" at index ${idx}`,
      ])
    }
    const ownedNodeId = ownedSlotToNodeId.get(reqSlot)
    if (ownedNodeId === undefined) {
      throw new ContextConflictError(
        `${ownerLabel}: explicit slotId "${reqSlot}" does not belong to this owner`,
      )
    }
    const expectedNodeId = origNodeIdKeys[idx]!
    if (ownedNodeId !== expectedNodeId) {
      throw new ContextConflictError(
        `${ownerLabel}: explicit slotId "${reqSlot}" belongs to node "${ownedNodeId}", not "${expectedNodeId}"`,
      )
    }
    seenExplicit.add(reqSlot)
    claimedByIndex.set(idx, reqSlot)
  }

  return claimedByIndex
}

function resolveReplacedSlotIds(
  graph: ContextWorkspaceGraph,
  oldNodeIds: readonly string[],
  oldSlotIds: readonly string[] | undefined,
  newNodeIds: readonly string[],
  explicitSlotIds: readonly (string | undefined)[] | undefined,
  ownerLabel: string,
  origNodeIdKeys: readonly string[] = newNodeIds,
): string[] | undefined {
  const claimedByIndex = validateExplicitSlotIdsAgainstOwner(
    oldNodeIds,
    oldSlotIds,
    newNodeIds,
    explicitSlotIds,
    ownerLabel,
    origNodeIdKeys,
  )
  if (newNodeIds.length === 0) return undefined

  const claimedSlots = new Set<string>(claimedByIndex.values())
  const fallbackPool = new Map<string, string[]>()
  if (oldSlotIds) {
    for (let i = 0; i < oldNodeIds.length; i += 1) {
      const nid = oldNodeIds[i]!
      const sid = oldSlotIds[i]
      if (!sid || claimedSlots.has(sid)) continue
      const list = fallbackPool.get(nid) ?? []
      list.push(sid)
      fallbackPool.set(nid, list)
    }
  }

  return newNodeIds.map((_nid, idx) => {
    const explicit = claimedByIndex.get(idx)
    if (explicit !== undefined) return explicit
    const key = origNodeIdKeys[idx]!
    const reused = fallbackPool.get(key)?.shift()
    return reused ?? allocateSlotId(graph)
  })
}

function collectActiveNodeIds(graph: ContextWorkspaceGraph): Set<string> {
  const active = new Set<string>()
  const queue = compileActiveView(graph, graph.activeCursor).entries.map((entry) => entry.nodeId)
  while (queue.length > 0) {
    const nid = queue.pop()!
    if (active.has(nid)) continue
    active.add(nid)
    const node = graph.nodes[nid]
    if (node?.kind === 'container' && Array.isArray(node.children)) {
      for (const cid of effectiveChildren(node)) {
        if (!active.has(cid)) queue.push(cid)
      }
    }
  }
  return active
}

class LazyBodyMap extends Map<string, LoadedNodeContent> {
  private readonly loadedOnDemand = new Set<string>()
  private readonly backend: SqliteContextBackend
  private readonly origGraph: ContextWorkspaceGraph
  private readonly prevSnapshotBodies: Map<string, LoadedNodeContent>

  constructor(
    initial: ReadonlyMap<string, LoadedNodeContent>,
    backend: SqliteContextBackend,
    origGraph: ContextWorkspaceGraph,
    prevSnapshotBodies: Map<string, LoadedNodeContent>,
  ) {
    super()
    this.backend = backend
    this.origGraph = origGraph
    this.prevSnapshotBodies = prevSnapshotBodies
    for (const [k, v] of initial.entries()) {
      super.set(k, structuredClone(v))
    }
  }

  override get(nodeId: string): LoadedNodeContent | undefined {
    if (super.has(nodeId)) return super.get(nodeId)
    if (!this.loadedOnDemand.has(nodeId) && this.origGraph.nodes[nodeId]?.bodyFile) {
      this.loadedOnDemand.add(nodeId)
      const diskBody = this.backend.readNodeBody(nodeId, { syncExternal: false })
      if (diskBody !== undefined) {
        this.prevSnapshotBodies.set(nodeId, structuredClone(diskBody))
        super.set(nodeId, structuredClone(diskBody))
        return super.get(nodeId)
      }
    }
    return undefined
  }
}

function detachDissolvedContainerSlots(nextGraph: ContextWorkspaceGraph, containerId: string): void {
  const container = nextGraph.nodes[containerId]
  if (!container || container.kind !== 'container') return
  if (countPlacementRefs(nextGraph, containerId) > 0) return
  const citedAsSource = Object.values(nextGraph.nodes).some((n) => n.sources?.includes(containerId))
  if (!citedAsSource) {
    delete nextGraph.nodes[containerId]
  } else {
    delete container.childSlotIds
  }
}

function cloneBodies(bodies: ReadonlyMap<string, LoadedNodeContent>): Map<string, LoadedNodeContent> {
  const copy = new Map<string, LoadedNodeContent>()
  for (const [k, v] of bodies.entries()) {
    copy.set(k, structuredClone(v))
  }
  return copy
}

function computeBodyHash(node: ContextNodeMeta, body?: LoadedNodeContent): string {
  if (node.kind === 'tool-exchange') {
    return computeToolExchangeReplayHash(body?.toolExchange)
  }
  if (node.kind === 'tool-pair') {
    return computeCompiledAssistantReplayHash({
      toolCalls: body?.toolPair ? [body.toolPair.call] : [],
    })
  }
  if (node.kind === 'reasoning') {
    const text = body?.text ?? node.inlineText ?? ''
    return computeCompiledAssistantReplayHash({ reasoning: text })
  }
  if (node.kind === 'assistant' && typeof node.stepId === 'string' && node.stepId.length > 0) {
    const text = body?.text ?? node.inlineText ?? ''
    return computeCompiledAssistantReplayHash({
      ...(node.reasoning !== undefined && node.reasoning.length > 0 ? { reasoning: node.reasoning } : {}),
      content: text,
    })
  }
  const text = body?.text ?? node.inlineText ?? ''
  const reasoningForHash = node.kind === 'assistant' ? (node.reasoning ?? '') : ''
  return hashContent(`${node.kind}:${text}:${reasoningForHash}`)
}

function recomputeAutoGroupStats(
  graph: ContextWorkspaceGraph,
  bodies: ReadonlyMap<string, LoadedNodeContent>,
  container: ContextNodeMeta,
): void {
  if (!container.autoGroup) return
  let toolCount = 0
  let contextCount = 0
  let stepCount = 0
  const walk = (ids: readonly string[], visited = new Set<string>()): void => {
    for (const cid of ids) {
      if (visited.has(cid)) continue
      const child = graph.nodes[cid]
      if (!child) continue
      if (child.kind === 'container') {
        const nextVisited = new Set(visited)
        nextVisited.add(cid)
        walk(child.children ?? [], nextVisited)
        continue
      }
      stepCount += 1
      if (child.kind === 'tool-exchange') {
        const ex = bodies.get(child.id)?.toolExchange
        toolCount += ex ? ex.calls.length : 1
      } else if (child.kind === 'tool-pair') {
        toolCount += 1
      } else if (child.kind === 'context' || child.kind === 'runtime-context') {
        contextCount += 1
      }
    }
  }
  walk(container.children ?? [])
  container.autoGroup = {
    ...container.autoGroup,
    toolCount,
    contextCount,
    stepCount,
  }
}

function getActiveChain(graph: ContextWorkspaceGraph): Placement[] {
  if (graph.activeCursor.kind !== 'placement') return []
  const chain: Placement[] = []
  let current: Placement | undefined = graph.placements[graph.activeCursor.placementId]
  while (current) {
    chain.push(current)
    current = current.parentId === null ? undefined : graph.placements[current.parentId]
  }
  chain.reverse()
  return chain
}

function countPlacementRefs(graph: ContextWorkspaceGraph, nodeId: string): number {
  let count = 0
  for (const p of Object.values(graph.placements)) {
    if (p.nodeId === nodeId) count += 1
  }
  for (const n of Object.values(graph.nodes)) {
    for (const cid of n.children ?? []) {
      if (cid === nodeId) count += 1
    }
  }
  for (const s of Object.values(graph.slices)) {
    for (const nid of s.nodeIds) {
      if (nid === nodeId) count += 1
    }
  }
  return count
}

/**
 * If `placementId` lies on the active chain and either it or any downstream placement
 * on the active chain is shared with an external sibling/child branch, fork the active chain
 * starting at `placementId` so mutations to `placementId` (e.g. CoW re-pointing or container edits)
 * never bleed into sibling branches.
 */
function ensureIsolatedPlacementOnActiveChain(
  nextGraph: ContextWorkspaceGraph,
  placementId: string,
  now: number,
): { placementId: string; placementRemap: Map<string, string> } {
  const placementRemap = new Map<string, string>()
  const activeChain = getActiveChain(nextGraph)
  const idx = activeChain.findIndex((p) => p.id === placementId)
  if (idx < 0) return { placementId, placementRemap }
  const suffix = activeChain.slice(idx)
  const hasExternal = rangeHasExternalBranches(
    nextGraph,
    suffix.map((p) => p.id),
    undefined,
  )
  if (!hasExternal) return { placementId, placementRemap }

  let prev: string | null = suffix[0]!.parentId
  for (const orig of suffix) {
    const clonedId = makeId('p')
    nextGraph.placements[clonedId] = {
      id: clonedId,
      nodeId: orig.nodeId,
      parentId: prev,
      slotId: allocateSlotId(nextGraph),
      ...(orig.omitted ? { omitted: true } : {}),
      ...(orig.label !== undefined ? { label: orig.label } : {}),
      createdAt: now,
    }
    placementRemap.set(orig.id, clonedId)
    prev = clonedId
  }
  if (prev !== null) {
    nextGraph.activeCursor = { kind: 'placement', placementId: prev }
  }
  return { placementId: placementRemap.get(placementId) ?? placementId, placementRemap }
}

/**
 * Recursively check whether `nodeId` or any nested descendant inside `container.children` is pinned.
 */
export function hasPinnedRecursive(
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
      if (hasPinnedRecursive(graph, childId, visited)) return true
    }
  }
  return false
}

function isNodeOrDescendant(
  graph: ContextWorkspaceGraph,
  ancestorNodeId: string,
  candidateNodeId: string,
  visited = new Set<string>(),
): boolean {
  if (ancestorNodeId === candidateNodeId) return true
  if (visited.has(ancestorNodeId)) return false
  visited.add(ancestorNodeId)
  const node = graph.nodes[ancestorNodeId]
  if (!node || node.kind !== 'container') return false
  for (const childId of node.children ?? []) {
    if (isNodeOrDescendant(graph, childId, candidateNodeId, visited)) return true
  }
  return false
}

interface UniqueNodePathResult {
  nodePath: string[]
  stepIndices: number[]
}

/**
 * Find the unique occurrence path from `rootNodeId` down to `targetNodeId`.
 * Uses per-branch `visiting` (not a global visited set) so duplicate references like `[G, G]`
 * are accurately detected as `'ambiguous'` instead of silently picking the first occurrence.
 */
function findUniqueContainerNodePath(
  graph: ContextWorkspaceGraph,
  rootNodeId: string,
  targetNodeId: string,
): UniqueNodePathResult | 'ambiguous' | null {
  let found: UniqueNodePathResult | null = null
  let ambiguous = false

  const dfs = (
    currentId: string,
    nodePath: string[],
    stepIndices: number[],
    visiting: Set<string>,
  ): void => {
    if (ambiguous) return
    if (currentId === targetNodeId) {
      if (found) {
        ambiguous = true
        return
      }
      found = { nodePath: [...nodePath], stepIndices: [...stepIndices] }
      return
    }
    if (visiting.has(currentId)) return
    const node = graph.nodes[currentId]
    if (!node || node.kind !== 'container') return
    visiting.add(currentId)
    const children = node.children ?? []
    for (let idx = 0; idx < children.length; idx += 1) {
      const childId = children[idx]!
      nodePath.push(childId)
      stepIndices.push(idx)
      dfs(childId, nodePath, stepIndices, visiting)
      stepIndices.pop()
      nodePath.pop()
      if (ambiguous) break
    }
    visiting.delete(currentId)
  }

  dfs(rootNodeId, [rootNodeId], [], new Set())
  if (ambiguous) return 'ambiguous'
  return found
}

function nodePathToUniqueIndexPath(graph: ContextWorkspaceGraph, path: readonly string[]): number[] {
  const indices: number[] = []
  for (let i = 1; i < path.length; i += 1) {
    const parent = graph.nodes[path[i - 1]!]
    const children = parent?.children ?? []
    let matchIdx = -1
    for (let idx = 0; idx < children.length; idx += 1) {
      if (children[idx] === path[i]) {
        if (matchIdx >= 0) {
          throw new ContextConflictError(
            `Ambiguous child "${path[i]}" appears multiple times in container "${path[i - 1]}"; provide explicit occurrence path`,
          )
        }
        matchIdx = idx
      }
    }
    if (matchIdx < 0) {
      throw new Error(`Node "${path[i]}" is not a direct child of container "${path[i - 1]}"`)
    }
    indices.push(matchIdx)
  }
  return indices
}

function arraysEqual(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false
  }
  return true
}

function resolveIndexPathToNodePath(
  graph: ContextWorkspaceGraph,
  rootNodeId: string,
  indexPath: readonly number[],
): string[] {
  const path = [rootNodeId]
  let current = rootNodeId
  for (const idx of indexPath) {
    const parent = graph.nodes[current]
    const childId = parent?.children?.[idx]
    if (!parent || parent.kind !== 'container' || !childId) {
      throw new Error(`Invalid child index ${idx} in container "${current}"`)
    }
    path.push(childId)
    current = childId
  }
  return path
}

/**
 * Copy-on-Write along a container path rooted at `ownerPlacementId`.
 * If any node on `path` is shared across multiple placements/containers (`countPlacementRefs > 1`),
 * clones every node from the first shared ancestor down to the target node and re-points
 * `ownerPlacementId.nodeId` so sibling/other branches remain byte-for-byte unchanged.
 */
function cowAlongOwnerPath(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  ownerPlacementId: string,
  path: readonly string[],
  now: number,
  stepIndices?: readonly number[],
): string[] {
  if (path.length === 0) throw new Error('CoW path cannot be empty')
  const ownerPlacement = nextGraph.placements[ownerPlacementId]
  if (!ownerPlacement) throw new Error(`Owner placement "${ownerPlacementId}" not found`)
  if (ownerPlacement.nodeId !== path[0]) {
    throw new Error(
      `Owner placement "${ownerPlacementId}" node "${ownerPlacement.nodeId}" does not match path root "${path[0]}"`,
    )
  }
  for (let i = 0; i < path.length; i += 1) {
    const nid = path[i]!
    const node = nextGraph.nodes[nid]
    if (!node) throw new Error(`Node "${nid}" in CoW path not found`)
    if (i === path.length - 1) assertWritableNode(nextGraph, nid)
    if (i > 0) {
      const parent = nextGraph.nodes[path[i - 1]!]!
      const exactIdx = stepIndices?.[i - 1]
      if (exactIdx !== undefined) {
        if (parent.kind !== 'container' || parent.children?.[exactIdx] !== nid) {
          throw new Error(`Node "${nid}" is not child at index ${exactIdx} of container "${parent.id}"`)
        }
      } else if (parent.kind !== 'container' || !(parent.children ?? []).includes(nid)) {
        throw new Error(`Node "${nid}" is not a direct child of container "${parent.id}"`)
      }
    }
  }

  let firstSharedIdx = -1
  for (let i = 0; i < path.length; i += 1) {
    if (countPlacementRefs(nextGraph, path[i]!) > 1) {
      firstSharedIdx = i
      break
    }
  }
  if (firstSharedIdx === -1) {
    return [...path]
  }

  const nextPath = [...path]
  for (let i = firstSharedIdx; i < nextPath.length; i += 1) {
    const oldId = nextPath[i]!
    const clonedId = cloneNodeDraft(nextGraph, nextBodies, oldId, now)
    nextPath[i] = clonedId
    if (i === 0) {
      ownerPlacement.nodeId = clonedId
    } else {
      const parentId = nextPath[i - 1]!
      const parentNode = nextGraph.nodes[parentId]!
      const exactIdx = stepIndices?.[i - 1]
      const nextChildren = [...(parentNode.children ?? [])]
      if (exactIdx !== undefined) {
        if (nextChildren[exactIdx] !== oldId) {
          throw new ContextConflictError(
            `CoW child at index ${exactIdx} in container "${parentId}" is "${String(nextChildren[exactIdx])}", expected "${oldId}"`,
          )
        }
        nextChildren[exactIdx] = clonedId
      } else {
        let singleIdx = -1
        for (let idx = 0; idx < nextChildren.length; idx += 1) {
          if (nextChildren[idx] === oldId) {
            if (singleIdx >= 0) {
              throw new ContextConflictError(
                `Ambiguous CoW edge: child "${oldId}" appears multiple times in container "${parentId}"; provide explicit occurrence path`,
              )
            }
            singleIdx = idx
          }
        }
        if (singleIdx < 0) {
          throw new ContextConflictError(`Child "${oldId}" not found in container "${parentId}" during CoW`)
        }
        nextChildren[singleIdx] = clonedId
      }
      parentNode.children = nextChildren
      parentNode.updatedAt = now
    }
  }
  return nextPath
}

interface ResolvedContainerPath {
  activeChain: Placement[]
  ownerPlacement: Placement
  containerNodePath: string[]
  stepIndices: number[]
}

function resolveContainerPath(
  graph: ContextWorkspaceGraph,
  ownerPlacementId: string,
  containerPath: readonly ChildStepRef[],
  opName: string,
): ResolvedContainerPath {
  const ownerPlacement = graph.placements[ownerPlacementId]
  if (!ownerPlacement) {
    throw new ContextConflictError(`Owner placement "${ownerPlacementId}" not found or stale`)
  }
  const activeChain = getActiveChain(graph)
  if (!activeChain.some((p) => p.id === ownerPlacementId)) {
    throw new ContextConflictError(`Owner placement "${ownerPlacementId}" is not on the active chain`)
  }
  const rootNode = graph.nodes[ownerPlacement.nodeId]
  if (!rootNode || rootNode.kind !== 'container') {
    throw new ContextConflictError(`Owner placement "${ownerPlacementId}" is not a container`)
  }

  let curContainerId = rootNode.id
  const containerNodePath: string[] = [curContainerId]
  const stepIndices: number[] = []
  for (let i = 0; i < containerPath.length; i += 1) {
    const step = containerPath[i]!
    const curContainer = graph.nodes[curContainerId]
    if (!curContainer || curContainer.kind !== 'container') {
      throw new ContextConflictError(`${opName}: node "${curContainerId}" at path depth ${i} is not a container`)
    }
    const children = curContainer.children ?? []
    if (!Number.isInteger(step.index) || step.index < 0 || step.index >= children.length) {
      throw new ContextConflictError(
        `${opName}: invalid child index ${step.index} in container "${curContainerId}" (length ${children.length})`,
      )
    }
    const actualNodeId = children[step.index]!
    if (actualNodeId !== step.expectedNodeId) {
      throw new ContextConflictError(
        `${opName}: child at index ${step.index} in container "${curContainerId}" is "${actualNodeId}", expected "${step.expectedNodeId}"`,
      )
    }
    const nextNode = graph.nodes[actualNodeId]
    if (!nextNode || nextNode.kind !== 'container') {
      throw new ContextConflictError(
        `${opName}: child "${actualNodeId}" at index ${step.index} is not a container`,
      )
    }
    curContainerId = actualNodeId
    containerNodePath.push(curContainerId)
    stepIndices.push(step.index)
  }

  return { activeChain, ownerPlacement, containerNodePath, stepIndices }
}

export function spliceDissolvedContainerChild(
  parentId: string,
  children: string[],
  slots: string[],
  stepIdx: number | undefined,
  cid: string,
): number {
  if (stepIdx !== undefined && children[stepIdx] === cid) {
    children.splice(stepIdx, 1)
    slots.splice(stepIdx, 1)
    return stepIdx
  }
  const actual = stepIdx !== undefined ? (children[stepIdx] ?? 'missing') : 'undefined'
  throw new ContextConflictError(
    `Cannot dissolve empty container "${cid}": parent "${parentId}" child at index ${String(stepIdx)} is "${actual}"`,
  )
}

function dissolveEmptyIntermediateAndRecomputeAutoGroups(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: ReadonlyMap<string, LoadedNodeContent>,
  cowContainerPath: readonly string[],
  stepIndices: readonly number[],
  now: number,
  respectPinned = false,
): void {
  const dissolvedSet = new Set<string>()
  for (let i = cowContainerPath.length - 1; i >= 1; i -= 1) {
    const cid = cowContainerPath[i]!
    const cNode = nextGraph.nodes[cid]!
    if ((cNode.children ?? []).length > 0) break
    if (respectPinned && cNode.pinned) break
    dissolvedSet.add(cid)
    const parentId = cowContainerPath[i - 1]!
    const parentNode = nextGraph.nodes[parentId]!
    const stepIdx = stepIndices[i - 1]!
    const nextParentChildren = [...(parentNode.children ?? [])]
    const nextParentSlots = [...ensureContainerChildSlotIds(nextGraph, parentNode)]
    spliceDissolvedContainerChild(parentId, nextParentChildren, nextParentSlots, stepIdx, cid)
    setContainerChildrenWithSlots(parentNode, nextParentChildren, nextParentSlots)
    parentNode.updatedAt = now
    detachDissolvedContainerSlots(nextGraph, cid)
  }

  for (const cid of cowContainerPath) {
    if (dissolvedSet.has(cid)) continue
    const cNode = nextGraph.nodes[cid]
    if (cNode?.autoGroup) {
      recomputeAutoGroupStats(nextGraph, nextBodies, cNode)
    }
  }
}

function rewriteActiveChain(
  nextGraph: ContextWorkspaceGraph,
  oldChain: readonly Placement[],
  newChain: readonly Placement[],
  now: number,
): { placementRemap: Map<string, string>; newTipId: string | null } {
  const placementRemap = new Map<string, string>()
  let firstDiff = 0
  while (
    firstDiff < oldChain.length
    && firstDiff < newChain.length
    && oldChain[firstDiff]!.id === newChain[firstDiff]!.id
  ) {
    firstDiff += 1
  }
  if (firstDiff === oldChain.length && firstDiff === newChain.length) {
    const tip = oldChain.length > 0 ? oldChain[oldChain.length - 1]!.id : null
    return { placementRemap, newTipId: tip }
  }

  const affectedOld = oldChain.slice(firstDiff)
  const affectedNew = newChain.slice(firstDiff)
  const anchorParentId = firstDiff > 0 ? oldChain[firstDiff - 1]!.id : null

  const needsBranch =
    affectedOld.length > 0
      ? rangeHasExternalBranches(
          nextGraph,
          affectedOld.map((p) => p.id),
          undefined,
        )
      : false

  const oldIds = new Set(oldChain.map((p) => p.id))
  const newIds = new Set(newChain.map((p) => p.id))

  if (needsBranch) {
    let prev: string | null = anchorParentId
    for (const orig of affectedNew) {
      if (!oldIds.has(orig.id)) {
        nextGraph.placements[orig.id] = {
          ...orig,
          parentId: prev,
        }
        prev = orig.id
      } else {
        const clonedId = makeId('p')
        nextGraph.placements[clonedId] = {
          id: clonedId,
          nodeId: orig.nodeId,
          parentId: prev,
          slotId: allocateSlotId(nextGraph),
          ...(orig.omitted ? { omitted: true } : {}),
          ...(orig.label !== undefined ? { label: orig.label } : {}),
          createdAt: now,
        }
        placementRemap.set(orig.id, clonedId)
        prev = clonedId
      }
    }
    const newTipId = prev ?? anchorParentId
    nextGraph.activeCursor = newTipId !== null
      ? { kind: 'placement', placementId: newTipId }
      : { kind: 'empty' }
    return { placementRemap, newTipId }
  }

  for (const oldP of affectedOld) {
    if (!newIds.has(oldP.id)) {
      delete nextGraph.placements[oldP.id]
    }
  }
  let prev: string | null = anchorParentId
  for (const p of affectedNew) {
    const entry: Placement = nextGraph.placements[p.id] ?? p
    entry.parentId = prev
    nextGraph.placements[entry.id] = entry
    prev = entry.id
  }
  const newTipId = prev ?? anchorParentId
  nextGraph.activeCursor = newTipId !== null
    ? { kind: 'placement', placementId: newTipId }
    : { kind: 'empty' }
  return { placementRemap, newTipId }
}

function invalidateStaleToolMeta(
  node: ContextNodeMeta,
  prevExchange: ToolExchangeBody | undefined,
  nextExchange: ToolExchangeBody,
): void {
  if (!node.toolMeta) return
  if (!prevExchange) {
    delete node.toolMeta
    return
  }
  const prevCalls = new Map(prevExchange.calls.map((c) => [c.callId, c]))
  const nextCalls = new Map(nextExchange.calls.map((c) => [c.callId, c]))
  const prevResults = new Map(prevExchange.results.map((r) => [r.callId, r]))
  const nextResults = new Map(nextExchange.results.map((r) => [r.callId, r]))

  for (const callId of Object.keys(node.toolMeta)) {
    const pc = prevCalls.get(callId)
    const nc = nextCalls.get(callId)
    const pr = prevResults.get(callId)
    const nr = nextResults.get(callId)
    if (
      !nc
      || !nr
      || pc?.name !== nc.name
      || pc?.arguments !== nc.arguments
      || pr?.name !== nr.name
      || pr?.content !== nr.content
      || pr?.isError !== nr.isError
      || (pr?.pruned !== nr.pruned && !pr?.projection && !nr.projection)
    ) {
      delete node.toolMeta[callId]
    }
  }
  if (Object.keys(node.toolMeta).length === 0) {
    delete node.toolMeta
  }
}

function invalidateStaleToolPairMeta(
  node: ContextNodeMeta,
  prevPair: ToolPairBody | undefined,
  nextPair: ToolPairBody,
): void {
  if (!node.toolMeta) return
  if (!prevPair) {
    delete node.toolMeta
    return
  }
  const nextCallId = nextPair.call.callId
  for (const callId of Object.keys(node.toolMeta)) {
    if (
      callId !== nextCallId
      || prevPair.call.callId !== nextPair.call.callId
      || prevPair.call.name !== nextPair.call.name
      || prevPair.call.arguments !== nextPair.call.arguments
      || prevPair.result.callId !== nextPair.result.callId
      || prevPair.result.name !== nextPair.result.name
      || prevPair.result.content !== nextPair.result.content
      || prevPair.result.isError !== nextPair.result.isError
      || (prevPair.result.pruned !== nextPair.result.pruned && !prevPair.result.projection && !nextPair.result.projection)
    ) {
      delete node.toolMeta[callId]
    }
  }
  if (Object.keys(node.toolMeta).length === 0) {
    delete node.toolMeta
  }
}

function directChildrenOf(graph: ContextWorkspaceGraph, parentId: string | null): Placement[] {
  return Object.values(graph.placements).filter((p) => p.parentId === parentId)
}

/**
 * Check if any placement in `rangeIds` has child placements outside the active continuation.
 * When true, structural edits (group/remove/reorder) must linearize onto a fresh branch
 * rooted at `rangeIds[0].parentId` so existing sibling/child branches are preserved untouched.
 */
function rangeHasExternalBranches(
  graph: ContextWorkspaceGraph,
  rangeIds: readonly string[],
  activeNextAfterRangeId: string | undefined,
): boolean {
  for (let i = 0; i < rangeIds.length; i += 1) {
    const pid = rangeIds[i]!
    const expectedNext = i + 1 < rangeIds.length ? rangeIds[i + 1] : activeNextAfterRangeId
    const children = directChildrenOf(graph, pid)
    for (const ch of children) {
      if (ch.id !== expectedNext) return true
    }
  }
  return false
}

function clonePlacementChain(
  graph: ContextWorkspaceGraph,
  placements: readonly Placement[],
  initialParentId: string | null,
  now: number,
): string | null {
  let parentId = initialParentId
  for (const orig of placements) {
    const newId = makeId('p')
    graph.placements[newId] = {
      id: newId,
      nodeId: orig.nodeId,
      parentId,
      slotId: allocateSlotId(graph),
      ...(orig.omitted ? { omitted: true } : {}),
      ...(orig.label !== undefined ? { label: orig.label } : {}),
      createdAt: now,
    }
    parentId = newId
  }
  return parentId
}

/** Apply the four placement transitions shared by top-level edits and nested edits. */
function editPlacementDraft(
  graph: ContextWorkspaceGraph,
  target: Placement,
  mode: EditCommitMode,
  branchLabel: string | undefined,
  now: number,
  edit: (placement: Placement) => void,
): string {
  if (mode === 'save') {
    // All descendants share this placement. Only independent references to its node need CoW.
    edit(target)
    return target.id
  }

  const activeChain = getActiveChain(graph)
  const targetIdx = activeChain.findIndex((p) => p.id === target.id)
  const tailAfter = targetIdx >= 0 ? activeChain.slice(targetIdx + 1) : []
  const fork = mode !== 'replaceSubtree' || rangeHasExternalBranches(
    graph,
    [target.id, ...tailAfter.map((p) => p.id)],
    undefined,
  )
  const placement: Placement = fork
    ? {
        id: makeId('p'),
        nodeId: target.nodeId,
        parentId: target.parentId,
        slotId: allocateSlotId(graph),
        ...(branchLabel !== undefined ? { label: branchLabel } : {}),
        createdAt: now,
      }
    : target
  graph.placements[placement.id] = placement
  edit(placement)
  const tipId = mode === 'cloneBranch'
    ? clonePlacementChain(graph, tailAfter, placement.id, now) ?? placement.id
    : placement.id
  if (!fork) {
    for (const tail of tailAfter) delete graph.placements[tail.id]
  }
  graph.activeCursor = { kind: 'placement', placementId: tipId }
  return placement.id
}

function editNestedPlacementDraft(
  graph: ContextWorkspaceGraph,
  bodies: Map<string, LoadedNodeContent>,
  ownerPlacementId: string,
  path: readonly ChildStepRef[],
  mode: EditCommitMode,
  branchLabel: string | undefined,
  now: number,
  edit: (nodeId: string) => string,
  isolateTarget: boolean,
  validateTarget?: (nodeId: string) => void,
  insertion?: { targetIndex: number; nodeId: string },
): { placementId: string; nodeId: string; decompressNodeIds: string[] } {
  const owner = graph.placements[ownerPlacementId]
  if (!owner || owner.omitted || !getActiveChain(graph).some((p) => p.id === owner.id)) {
    throw new ContextConflictError(`Owner placement "${ownerPlacementId}" is not on the active chain`)
  }
  const plan = planNestedEdit(graph, owner.nodeId, path, mode, (message) => new ContextConflictError(message), insertion)
  const targetNodeId = plan.nodeIds[plan.nodeIds.length - 1]!
  validateTarget?.(targetNodeId)
  let nodeId = targetNodeId
  const placementId = editPlacementDraft(graph, owner, mode, branchLabel, now, (placement) => {
    nodeId = applyNestedEditPath(graph, plan, isolateTarget, {
      isolatePath: (ids, indices) => cowAlongOwnerPath(graph, bodies, placement.id, ids, now, indices),
      editTarget: edit,
      childSlots: (parent) => ensureContainerChildSlotIds(graph, parent),
      setChildren: setContainerChildrenWithSlots,
      restoreFrozenChildren: (children, indices) => restoreFrozenChildren(graph, bodies, children, indices, now),
      updateParent: (parent) => {
        parent.updatedAt = now
        if (parent.autoGroup) recomputeAutoGroupStats(graph, bodies, parent)
      },
    })
  })
  return { placementId, nodeId, decompressNodeIds: plan.decompressNodeIds }
}

function createNodeDraft(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  spec: {
    id?: string
    kind: ContextNodeKind
    title: string
    text?: string
    toolExchange?: ToolExchangeBody
    toolPair?: ToolPairBody
    reasoning?: string
    replayState?: unknown
    replayStateContentHash?: string
    pinned?: boolean
    sources?: string[]
    children?: string[]
    childSlotIds?: string[]
    stepId?: string
    fileRef?: FileRefConfig
    managed?: ManagedPolicy
    model?: { provider: string; model: string }
    origin?: ContextNodeOrigin
    contentBlocks?: unknown[]
    toolMeta?: Record<string, ToolCallDisplayMeta>
    messageSource?: Record<string, unknown>
    messageRole?: 'user' | 'developer'
    trigger?: boolean
    autoGroup?: AutoGroupMeta
    externalFile?: boolean
  },
  now: number,
): string {
  const id = spec.id ?? makeId('n')
  assertSafeId('node', id)
  if (nextGraph.nodes[id]) throw new Error(`Node "${id}" already exists`)
  const useExternal =
    spec.externalFile
    ?? (spec.kind === 'tool-exchange'
      || spec.kind === 'tool-pair'
      || (spec.kind !== 'container' && spec.text !== undefined && spec.text.length > 0))
  let bodyFile: string | undefined
  let inlineText: string | undefined

  if (spec.kind === 'tool-exchange') {
    if (!spec.toolExchange) throw new Error('tool-exchange node requires toolExchange body')
    const toolIssues = validateToolExchangeBody(id, spec.toolExchange)
    if (toolIssues.length > 0) throw new ContextValidationError(toolIssues)
    bodyFile = `${NODES_DIR}/${id}.tool.json`
    nextBodies.set(id, { toolExchange: structuredClone(spec.toolExchange) })
  } else if (spec.kind === 'tool-pair') {
    if (!spec.toolPair) throw new Error('tool-pair node requires toolPair body')
    const pairIssues = validateToolPairBody(id, spec.toolPair)
    if (pairIssues.length > 0) throw new ContextValidationError(pairIssues)
    bodyFile = `${NODES_DIR}/${id}.tool.json`
    nextBodies.set(id, { toolPair: structuredClone(spec.toolPair) })
  } else if (spec.kind === 'container') {
    // Container nodes store structure in SQLite container_children
  } else if (useExternal) {
    bodyFile = `${NODES_DIR}/${id}.md`
    nextBodies.set(id, { text: spec.text ?? '' })
  } else if (spec.text !== undefined) {
    inlineText = spec.text
  }

  let resolvedChildSlotIds: string[] | undefined
  if (spec.kind === 'container' && spec.children !== undefined && spec.children.length > 0) {
    if (spec.childSlotIds !== undefined && spec.childSlotIds.length === spec.children.length) {
      resolvedChildSlotIds = [...spec.childSlotIds]
    } else {
      resolvedChildSlotIds = spec.children.map(() => allocateSlotId(nextGraph))
    }
  }

  const meta: ContextNodeMeta = {
    id,
    kind: spec.kind,
    title: spec.title,
    ...(bodyFile !== undefined ? { bodyFile } : {}),
    ...(inlineText !== undefined ? { inlineText } : {}),
    ...(spec.reasoning !== undefined && spec.reasoning.length > 0 ? { reasoning: spec.reasoning } : {}),
    ...(spec.replayState !== undefined ? { replayState: structuredClone(spec.replayState) } : {}),
    ...(spec.pinned !== undefined ? { pinned: spec.pinned } : {}),
    ...(spec.sources !== undefined ? { sources: [...spec.sources] } : {}),
    ...(spec.children !== undefined ? { children: [...spec.children] } : {}),
    ...(resolvedChildSlotIds !== undefined ? { childSlotIds: resolvedChildSlotIds } : {}),
    ...(spec.stepId !== undefined && spec.stepId.length > 0 ? { stepId: spec.stepId } : {}),
    ...(spec.fileRef !== undefined
      ? { fileRef: { ...spec.fileRef, mode: spec.fileRef.mode ?? 'snapshot' } }
      : {}),
    ...(spec.managed !== undefined ? { managed: spec.managed } : {}),
    ...(spec.model !== undefined ? { model: { ...spec.model } } : {}),
    ...(spec.origin !== undefined ? { origin: structuredClone(spec.origin) } : {}),
    ...(spec.contentBlocks !== undefined ? { contentBlocks: structuredClone(spec.contentBlocks) } : {}),
    ...(spec.toolMeta !== undefined
      ? (() => {
          const stamped = stampToolMetaHashes(spec.toolMeta, spec.toolExchange ?? spec.toolPair)
          return stamped ? { toolMeta: stamped } : {}
        })()
      : {}),
    ...(spec.messageSource !== undefined ? { messageSource: structuredClone(spec.messageSource) } : {}),
    ...(spec.messageRole !== undefined ? { messageRole: spec.messageRole } : {}),
    ...(spec.trigger ? { trigger: true } : {}),
    ...(spec.autoGroup !== undefined ? { autoGroup: structuredClone(spec.autoGroup) } : {}),
    createdAt: now,
    updatedAt: now,
  }
  if (meta.replayState !== undefined) {
    meta.replayStateContentHash =
      spec.replayStateContentHash !== undefined && spec.replayStateContentHash.length > 0
        ? spec.replayStateContentHash
        : computeBodyHash(meta, nextBodies.get(id))
  }
  nextGraph.nodes[id] = meta
  return id
}

function cloneNodeDraft(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  sourceNodeId: string,
  now: number,
): string {
  const orig = nextGraph.nodes[sourceNodeId]
  if (!orig) throw new Error(`Node "${sourceNodeId}" not found`)
  const origBody = nextBodies.get(sourceNodeId)
  // Note: When cloning a container node, childSlotIds is intentionally omitted so createNodeDraft
  // allocates brand-new globally unique slot IDs for the cloned container's edges.
  const clonedId = createNodeDraft(
    nextGraph,
    nextBodies,
    {
      kind: orig.kind,
      title: orig.title,
      ...(origBody?.text !== undefined
        ? { text: origBody.text }
        : orig.inlineText !== undefined
          ? { text: orig.inlineText }
          : {}),
      ...(origBody?.toolExchange !== undefined ? { toolExchange: structuredClone(origBody.toolExchange) } : {}),
      ...(origBody?.toolPair !== undefined ? { toolPair: structuredClone(origBody.toolPair) } : {}),
      ...(orig.reasoning !== undefined ? { reasoning: orig.reasoning } : {}),
      ...(orig.replayState !== undefined ? { replayState: structuredClone(orig.replayState) } : {}),
      ...(orig.replayStateContentHash !== undefined ? { replayStateContentHash: orig.replayStateContentHash } : {}),
      ...(orig.pinned !== undefined ? { pinned: orig.pinned } : {}),
      ...(orig.sources !== undefined ? { sources: [...orig.sources] } : {}),
      ...(orig.children !== undefined ? { children: [...orig.children] } : {}),
      ...(orig.stepId !== undefined ? { stepId: orig.stepId } : {}),
      ...(orig.fileRef !== undefined ? { fileRef: { ...orig.fileRef } } : {}),
      ...(orig.managed !== undefined ? { managed: orig.managed } : {}),
      ...(orig.model !== undefined ? { model: { ...orig.model } } : {}),
      ...(orig.origin !== undefined ? { origin: { ...structuredClone(orig.origin), cloned: true } } : {}),
      ...(orig.contentBlocks !== undefined ? { contentBlocks: structuredClone(orig.contentBlocks) } : {}),
      ...(orig.toolMeta !== undefined ? { toolMeta: structuredClone(orig.toolMeta) } : {}),
      ...(orig.messageSource !== undefined ? { messageSource: structuredClone(orig.messageSource) } : {}),
      ...(orig.messageRole !== undefined ? { messageRole: orig.messageRole } : {}),
      ...(orig.trigger ? { trigger: true } : {}),
      ...(orig.autoGroup !== undefined ? { autoGroup: structuredClone(orig.autoGroup) } : {}),
    },
    now,
  )
  if (orig.compression) {
    const slots = nextGraph.nodes[clonedId]!.childSlotIds!
    const slotMap = new Map(orig.childSlotIds!.map((slot, i) => [slot, slots[i]!]))
    nextGraph.nodes[clonedId]!.compression = {
      summarySlotId: slotMap.get(orig.compression.summarySlotId)!,
      frozenSlotIds: orig.compression.frozenSlotIds.map((slot) => slotMap.get(slot)!),
    }
  }
  if (orig.replayState !== undefined && orig.replayStateContentHash !== undefined) {
    nextGraph.nodes[clonedId]!.replayStateContentHash = orig.replayStateContentHash
  }
  return clonedId
}

function frozenNodeIds(graph: ContextWorkspaceGraph): Set<string> {
  const frozen = new Set<string>()
  const visit = (id: string): void => {
    if (frozen.has(id)) return
    frozen.add(id)
    graph.nodes[id]?.children?.forEach(visit)
  }
  for (const node of Object.values(graph.nodes)) {
    if (!node.compression) continue
    const slots = new Set(node.compression.frozenSlotIds)
    node.children?.forEach((id, index) => {
      if (slots.has(node.childSlotIds![index]!)) visit(id)
    })
  }
  return frozen
}

function assertWritableNode(graph: ContextWorkspaceGraph, id: string): void {
  if (frozenNodeIds(graph).has(id)) {
    throw new ContextConflictError(`Node "${id}" is frozen; decompress its group first`)
  }
}

function snapshotCompressionMember(
  graph: ContextWorkspaceGraph,
  bodies: Map<string, LoadedNodeContent>,
  id: string,
  now: number,
): string {
  const source = graph.nodes[id]!
  if (source.bodyFile && !bodies.get(id)) {
    throw new ContextConflictError(`Cannot freeze "${source.title}" (${id}): body is unavailable`)
  }
  const copy = graph.nodes[cloneNodeDraft(graph, bodies, id, now)]!
  if (source.children) {
    copy.children = source.children.map((child) => snapshotCompressionMember(graph, bodies, child, now))
  }
  if (source.fileRef?.mode === 'live') {
    const baseRoot = graph.projectRoot ?? process.cwd()
    try {
      const { content } = readSafeWorkspaceFile(source.fileRef.path, { baseRoot, allowedRoots: [baseRoot] })
      copy.fileRef = { ...source.fileRef, mode: 'snapshot' }
      if (content.length > 0) {
        copy.bodyFile = `${NODES_DIR}/${copy.id}.md`
        delete copy.inlineText
        bodies.set(copy.id, { text: content })
      } else {
        delete copy.bodyFile
        copy.inlineText = ''
        bodies.delete(copy.id)
      }
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new ContextConflictError(`Cannot freeze "${source.title}" (${id}): ${detail}`)
    }
  }
  return copy.id
}

function restoreFrozenChildren(
  graph: ContextWorkspaceGraph,
  bodies: Map<string, LoadedNodeContent>,
  children: string[],
  indices: number[],
  now: number,
): void {
  const stillFrozen = frozenNodeIds(graph)
  for (const i of indices) {
    const id = children[i]!
    if (stillFrozen.has(id)) children[i] = snapshotCompressionMember(graph, bodies, id, now)
  }
}

function createCompressionGroup(
  graph: ContextWorkspaceGraph,
  bodies: Map<string, LoadedNodeContent>,
  members: string[],
  slots: string[],
  frozen: boolean[],
  pinned: boolean,
  title: string,
  text: string,
  now: number,
): string {
  if (!frozen.some(Boolean)) throw new ContextConflictError('No eligible members to compress')
  const summary = createNodeDraft(graph, bodies, { kind: 'context', title, text }, now)
  const summarySlotId = allocateSlotId(graph)
  const children = members.map((id, i) => frozen[i] ? snapshotCompressionMember(graph, bodies, id, now) : id)
  const id = createNodeDraft(graph, bodies, {
    kind: 'container', title, pinned, children: [summary, ...children], childSlotIds: [summarySlotId, ...slots],
  }, now)
  graph.nodes[id]!.compression = { summarySlotId, frozenSlotIds: slots.filter((_, i) => frozen[i]) }
  return id
}

function compressionNeedsBranch(
  impact: ReturnType<typeof planCompressionInGraph>['branchImpact'],
  strategy: string | undefined,
): boolean {
  if (impact.kind === 'none') return false
  if (strategy === 'branchAndCompress' || strategy === 'branchAndDecompress') return true
  if (impact.kind === 'end' && (strategy === 'forceCompress' || strategy === 'forceDecompress')) return false
  throw new ContextConflictError(
    `Compression operation affects ${impact.affectedBranchCount} external branch(es) at the ${impact.kind} of the selection; ` +
    (impact.kind === 'middle' ? 'create a branch to continue' : 'confirm force or create a branch'),
  )
}

function replaceCompressionPlacements(
  graph: ContextWorkspaceGraph,
  selected: readonly Placement[],
  replacements: readonly Placement[],
  fork: boolean,
  now: number,
): Record<string, string> | undefined {
  const last = selected.at(-1)!
  const activeChain = getActiveChain(graph)
  const lastIndex = activeChain.findIndex((placement) => placement.id === last.id)
  const tail = activeChain.slice(lastIndex + 1)
  const parent = selected[0]!.parentId
  let prev = parent
  for (const placement of replacements) {
    graph.placements[placement.id] = { ...placement, parentId: prev }
    prev = placement.id
  }
  if (fork) {
    const tip = clonePlacementChain(graph, tail, prev, now) ?? prev
    if (tip) {
      graph.activeCursor = { kind: 'placement', placementId: tip }
    }
    return undefined
  }
  for (const child of directChildrenOf(graph, last.id)) child.parentId = prev
  const remapTarget = replacements.at(-1)?.id
  const placementRemap: Record<string, string> = {}
  for (const placement of selected) {
    delete graph.placements[placement.id]
    if (remapTarget && remapTarget !== placement.id) {
      placementRemap[placement.id] = remapTarget
    }
  }
  const tip = tail.at(-1)?.id ?? prev
  if (tip) {
    graph.activeCursor = { kind: 'placement', placementId: tip }
  } else {
    graph.activeCursor = { kind: 'empty' }
  }
  return Object.keys(placementRemap).length > 0 ? placementRemap : undefined
}

function childSlotsAlongPath(graph: ContextWorkspaceGraph, path: string[], indices: number[]): string[] {
  return indices.map((index, i) => graph.nodes[path[i]!]!.childSlotIds![index]!)
}

function applyNodeEditsInPlace(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  nodeId: string,
  patch: {
    title?: string
    text?: string
    reasoning?: string
    managed?: ManagedPolicy
    toolExchange?: ToolExchangeBody
    toolPair?: ToolPairBody
    stepId?: string
    fileRef?: FileRefConfig
    contentBlocks?: unknown[]
    messageSource?: Record<string, unknown>
    messageRole?: 'user' | 'developer'
    trigger?: boolean
  },
  now: number,
): void {
  const node = nextGraph.nodes[nodeId]
  if (!node) throw new Error(`Node "${nodeId}" not found`)
  if (patch.title !== undefined) {
    if (node.kind === 'container' && node.autoGroup && patch.title !== node.title) {
      delete node.autoGroup
    }
    node.title = patch.title
  }
  if (patch.managed !== undefined) node.managed = patch.managed
  if (patch.stepId !== undefined) {
    if (patch.stepId.length === 0) delete node.stepId
    else node.stepId = patch.stepId
  }
  if (patch.fileRef !== undefined) {
    node.fileRef = { ...patch.fileRef, mode: patch.fileRef.mode ?? node.fileRef?.mode ?? 'snapshot' }
  }
  if (patch.messageSource !== undefined) node.messageSource = structuredClone(patch.messageSource)
  if (patch.messageRole !== undefined) node.messageRole = patch.messageRole
  if (patch.trigger !== undefined) {
    if (patch.trigger) node.trigger = true
    else delete node.trigger
  }
  let replaySensitiveChanged = false
  if (patch.contentBlocks !== undefined) {
    if (JSON.stringify(patch.contentBlocks) !== JSON.stringify(node.contentBlocks)) {
      replaySensitiveChanged = true
    }
    node.contentBlocks = structuredClone(patch.contentBlocks)
  }
  if (patch.reasoning !== undefined) {
    const nextReasoning = patch.reasoning.length === 0 ? undefined : patch.reasoning
    if (nextReasoning !== node.reasoning) {
      if (nextReasoning === undefined) {
        delete node.reasoning
      } else {
        node.reasoning = nextReasoning
      }
      replaySensitiveChanged = true
    }
  }
  if (patch.toolExchange !== undefined) {
    if (node.kind !== 'tool-exchange') {
      throw new Error(`Node "${nodeId}" is not a tool-exchange node`)
    }
    const toolIssues = validateToolExchangeBody(nodeId, patch.toolExchange)
    if (toolIssues.length > 0) throw new ContextValidationError(toolIssues)
    const prevExchange = nextBodies.get(nodeId)?.toolExchange
    const prevAssistantHash = computeToolExchangeReplayHash(prevExchange)
    const nextAssistantHash = computeToolExchangeReplayHash(patch.toolExchange)
    if (prevAssistantHash !== nextAssistantHash) {
      replaySensitiveChanged = true
    } else if (
      node.replayState !== undefined
      && node.replayStateContentHash !== undefined
      && node.replayStateContentHash === computeLegacyToolExchangeReplayHash(prevExchange)
    ) {
      // Upgrade legacy full-JSON hash to narrowed assistant-only hash when only tool results changed.
      node.replayStateContentHash = nextAssistantHash
    }
    invalidateStaleToolMeta(node, prevExchange, patch.toolExchange)
    if (!node.bodyFile) node.bodyFile = `${NODES_DIR}/${nodeId}.tool.json`
    nextBodies.set(nodeId, { toolExchange: structuredClone(patch.toolExchange) })
  }
  if (patch.toolPair !== undefined) {
    if (node.kind !== 'tool-pair') {
      throw new Error(`Node "${nodeId}" is not a tool-pair node`)
    }
    const pairIssues = validateToolPairBody(nodeId, patch.toolPair)
    if (pairIssues.length > 0) throw new ContextValidationError(pairIssues)
    const prevPair = nextBodies.get(nodeId)?.toolPair
    const callChanged =
      !prevPair
      || prevPair.call.callId !== patch.toolPair.call.callId
      || prevPair.call.name !== patch.toolPair.call.name
      || prevPair.call.arguments !== patch.toolPair.call.arguments
    if (callChanged) {
      replaySensitiveChanged = true
    }
    invalidateStaleToolPairMeta(node, prevPair, patch.toolPair)
    if (!node.bodyFile) node.bodyFile = `${NODES_DIR}/${nodeId}.tool.json`
    nextBodies.set(nodeId, { toolPair: structuredClone(patch.toolPair) })
  }
  if (patch.text !== undefined) {
    if (node.kind === 'tool-exchange' || node.kind === 'tool-pair') {
      throw new Error(`Use ${node.kind === 'tool-pair' ? 'toolPair' : 'toolExchange'} or tool.rewriteResult to edit ${node.kind} nodes`)
    }
    const prevText = nextBodies.get(node.id)?.text ?? node.inlineText ?? ''
    if (patch.text !== prevText) replaySensitiveChanged = true
    if (node.bodyFile) {
      nextBodies.set(node.id, { text: patch.text })
    } else if (patch.text.length > 0) {
      node.bodyFile = `${NODES_DIR}/${node.id}.md`
      delete node.inlineText
      nextBodies.set(node.id, { text: patch.text })
    } else {
      node.inlineText = patch.text
    }
  }
  if (replaySensitiveChanged && node.replayState !== undefined) {
    delete node.replayState
    delete node.replayStateContentHash
  }
  node.updatedAt = now
}

function createNodesFromSerialized(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  blocks: readonly SerializedBlock[],
  now: number,
  frozenParent = false,
  frozenIndices = new Set<number>(),
): string[] {
  const ids: string[] = []
  for (const [index, blk] of blocks.entries()) {
    const frozen = frozenParent || frozenIndices.has(index)
    if (frozen && blk.fileRef?.mode === 'live') {
      throw new ContextConflictError(`Frozen serialized member "${blk.title}" must contain a file snapshot`)
    }
    const indices = blk.compression?.frozenChildIndices
    const childBlocks = blk.children ?? []
    if (indices && (blk.kind !== 'container' || !indices.length || new Set(indices).size !== indices.length ||
        indices.some((i) => !Number.isInteger(i) || i < 1 || i >= childBlocks.length))) {
      throw new ContextConflictError('Invalid serialized compression slots')
    }
    const children = blk.kind === 'container'
      ? createNodesFromSerialized(nextGraph, nextBodies, childBlocks, now, frozen, new Set(indices))
      : undefined
    const id = createNodeDraft(
      nextGraph,
      nextBodies,
      {
        kind: blk.kind,
        title: blk.title,
        ...(blk.text !== undefined ? { text: blk.text } : {}),
        ...(blk.reasoning !== undefined ? { reasoning: blk.reasoning } : {}),
        ...(blk.pinned !== undefined ? { pinned: blk.pinned } : {}),
        ...(blk.managed !== undefined ? { managed: blk.managed } : {}),
        ...(blk.fileRef !== undefined ? { fileRef: blk.fileRef } : {}),
        ...(blk.toolExchange !== undefined ? { toolExchange: blk.toolExchange } : {}),
        ...(blk.toolPair !== undefined ? { toolPair: blk.toolPair } : {}),
        ...(blk.stepId !== undefined ? { stepId: blk.stepId } : {}),
        ...(blk.contentBlocks !== undefined ? { contentBlocks: blk.contentBlocks } : {}),
        ...(blk.messageSource !== undefined ? { messageSource: blk.messageSource } : {}),
        ...(blk.messageRole !== undefined ? { messageRole: blk.messageRole } : {}),
        ...(blk.trigger ? { trigger: true } : {}),
        ...(children !== undefined ? { children } : {}),
      },
      now,
    )
    if (indices) {
      const slots = nextGraph.nodes[id]!.childSlotIds!
      nextGraph.nodes[id]!.compression = {
        summarySlotId: slots[0]!,
        frozenSlotIds: slots.filter((_, i) => indices.includes(i)),
      }
    }
    ids.push(id)
  }
  return ids
}

function validateDraftSubtreeAgainstOriginal(
  graph: ContextWorkspaceGraph,
  originalRootNodeId: string,
  draft: GroupDraftNode,
): void {
  const originalRoot = graph.nodes[originalRootNodeId]
  if (!originalRoot) {
    throw new ContextConflictError(`group.commitDraft: target node "${originalRootNodeId}" not found`)
  }
  if (draft.nodeId !== undefined && draft.nodeId !== originalRootNodeId) {
    throw new ContextConflictError(
      `group.commitDraft: draft root nodeId "${draft.nodeId}" does not match target "${originalRootNodeId}"`,
    )
  }
  if (draft.kind !== originalRoot.kind) {
    throw new ContextConflictError(
      `group.commitDraft: draft root kind "${draft.kind}" does not match target kind "${originalRoot.kind}"`,
    )
  }

  // Collect all legitimate descendant nodeIds reachable from originalRootNodeId (excluding root itself).
  const allowedDescendants = new Set<string>()
  const collectDescendants = (containerId: string, visiting: Set<string>): void => {
    const node = graph.nodes[containerId]
    if (!node || node.kind !== 'container') return
    for (const childId of node.children ?? []) {
      if (childId === originalRootNodeId || visiting.has(childId)) continue
      allowedDescendants.add(childId)
      if (graph.nodes[childId]?.kind === 'container') {
        visiting.add(childId)
        collectDescendants(childId, visiting)
        visiting.delete(childId)
      }
    }
  }
  collectDescendants(originalRootNodeId, new Set([originalRootNodeId]))

  const validateDescendant = (node: GroupDraftNode, ancestorIds: Set<string>): void => {
    if (node.nodeId !== undefined) {
      const existing = graph.nodes[node.nodeId]
      if (!existing || !allowedDescendants.has(node.nodeId)) {
        throw new ContextConflictError(
          `group.commitDraft: draft descendant nodeId "${node.nodeId}" is not in original subtree "${originalRootNodeId}"`,
        )
      }
      if (existing.kind !== node.kind) {
        throw new ContextConflictError(
          `group.commitDraft: draft node "${node.nodeId}" kind "${node.kind}" does not match existing kind "${existing.kind}"`,
        )
      }
      if (ancestorIds.has(node.nodeId)) {
        throw new ContextConflictError(
          `group.commitDraft: draft node "${node.nodeId}" introduces a cycle with an ancestor`,
        )
      }
    }
    if (node.kind === 'container' && node.children) {
      const nextAncestors = new Set(ancestorIds)
      if (node.nodeId !== undefined) nextAncestors.add(node.nodeId)
      for (const ch of node.children) {
        validateDescendant(ch, nextAncestors)
      }
    }
  }

  if (draft.kind === 'container' && draft.children) {
    const rootAncestors = new Set<string>([originalRootNodeId])
    for (const ch of draft.children) {
      validateDescendant(ch, rootAncestors)
    }
  }
}

function materializeDraftTreeNode(
  nextGraph: ContextWorkspaceGraph,
  nextBodies: Map<string, LoadedNodeContent>,
  draft: GroupDraftNode,
  forceNewNodes: boolean,
  now: number,
  claimedInPlaceIds = new Set<string>(),
): string {
  if (draft.nodeId) assertWritableNode(nextGraph, draft.nodeId)
  if (draft.kind === 'container') {
    const existingContainer = draft.nodeId ? nextGraph.nodes[draft.nodeId] : undefined
    const isSharedContainer = Boolean(
      existingContainer && (countPlacementRefs(nextGraph, existingContainer.id) > 1 || claimedInPlaceIds.has(existingContainer.id)),
    )
    const childForceNew = forceNewNodes || isSharedContainer
    const prevChildren = existingContainer ? [...(existingContainer.children ?? [])] : []
    const prevChildSlots =
      existingContainer ? [...ensureContainerChildSlotIds(nextGraph, existingContainer)] : []
    const compression = existingContainer?.compression
    const draftChildren = [...(draft.children ?? [])]
    const frozenSlots = new Set(compression?.frozenSlotIds)
    const frozenIndices = new Set<number>()
    if (compression) {
      const summaryId = prevChildren[prevChildSlots.indexOf(compression.summarySlotId)]
      if (draftChildren[0]?.nodeId !== summaryId) {
        throw new ContextConflictError('Decompress the group before removing or moving its summary')
      }
      const frozenIds = new Set(prevChildren.filter((_, i) => frozenSlots.has(prevChildSlots[i]!)))
      if (draftChildren.some((child) => frozenSlots.has(child.slotId ?? '') || frozenIds.has(child.nodeId ?? ''))) {
        throw new ContextConflictError('Frozen members cannot be edited through a group draft')
      }
      // Anchor each hidden run after the closest preceding visible occurrence kept by the draft.
      const frozenAfter = new Map<number, GroupDraftNode[]>()
      let anchor = 0
      for (const [i, slot] of prevChildSlots.entries()) {
        const nodeId = prevChildren[i]!
        if (!frozenSlots.has(slot)) {
          const index = draftChildren.findIndex((child, j) => j > anchor &&
            (child.slotId !== undefined ? child.slotId === slot : child.nodeId === nodeId))
          if (index >= 0) anchor = index
          continue
        }
        const hidden = frozenAfter.get(anchor) ?? []
        hidden.push({ nodeId, slotId: slot, kind: nextGraph.nodes[nodeId]!.kind, title: '' })
        frozenAfter.set(anchor, hidden)
      }
      const visible = draftChildren.splice(0)
      for (const [i, child] of visible.entries()) {
        draftChildren.push(child)
        for (const frozen of frozenAfter.get(i) ?? []) {
          frozenIndices.add(draftChildren.length)
          draftChildren.push(frozen)
        }
      }
    }
    const hasExplicitChildSlots = draftChildren.some((ch) => ch.slotId !== undefined)
    const explicitChildSlots = hasExplicitChildSlots ? draftChildren.map((ch) => ch.slotId) : undefined

    if (hasExplicitChildSlots) {
      if (!existingContainer) {
        throw new ContextConflictError(
          `group.commitDraft: cannot specify explicit child slotId on a newly created container "${draft.title}"`,
        )
      }
      const origKeys = draftChildren.map((ch) => ch.nodeId ?? '')
      validateExplicitSlotIdsAgainstOwner(
        prevChildren,
        prevChildSlots,
        draftChildren.map((ch) => ch.nodeId ?? ''),
        explicitChildSlots,
        `container "${existingContainer.id}"`,
        origKeys,
      )
    }

    const childIds = draftChildren.map((ch, i) => frozenIndices.has(i)
      ? ch.nodeId!
      : materializeDraftTreeNode(nextGraph, nextBodies, ch, childForceNew, now, claimedInPlaceIds),
    )
    if (!forceNewNodes && !isSharedContainer && existingContainer) {
      claimedInPlaceIds.add(existingContainer.id)
      const origKeys = draftChildren.map((ch, idx) => ch.nodeId ?? childIds[idx]!)
      const nextSlots =
        resolveReplacedSlotIds(
          nextGraph,
          prevChildren,
          prevChildSlots,
          childIds,
          explicitChildSlots,
          `container "${existingContainer.id}"`,
          origKeys,
        ) ?? []
      existingContainer.title = draft.title
      setContainerChildrenWithSlots(existingContainer, childIds, nextSlots)
      delete existingContainer.autoGroup
      if (draft.pinned !== undefined) existingContainer.pinned = draft.pinned
      existingContainer.updatedAt = now
      return existingContainer.id
    }
    if (existingContainer) {
      const clonedId = cloneNodeDraft(nextGraph, nextBodies, existingContainer.id, now)
      const cloned = nextGraph.nodes[clonedId]!
      cloned.title = draft.title
      const nextSlots = childIds.map(() => allocateSlotId(nextGraph))
      delete cloned.compression
      setContainerChildrenWithSlots(cloned, childIds, nextSlots)
      if (compression) {
        cloned.compression = {
          summarySlotId: nextSlots[0]!,
          frozenSlotIds: nextSlots.filter((_, i) => frozenIndices.has(i)),
        }
      }
      delete cloned.autoGroup
      if (draft.pinned !== undefined) cloned.pinned = draft.pinned
      cloned.updatedAt = now
      return clonedId
    }
    return createNodeDraft(
      nextGraph,
      nextBodies,
      {
        kind: 'container',
        title: draft.title,
        children: childIds,
        ...(draft.pinned !== undefined ? { pinned: draft.pinned } : {}),
      },
      now,
    )
  }

  if (draft.nodeId && nextGraph.nodes[draft.nodeId]) {
    const canUpdateInPlace =
      !forceNewNodes
      && !claimedInPlaceIds.has(draft.nodeId)
      && countPlacementRefs(nextGraph, draft.nodeId) <= 1
    let targetId: string
    if (canUpdateInPlace) {
      claimedInPlaceIds.add(draft.nodeId)
      targetId = draft.nodeId
    } else {
      targetId = cloneNodeDraft(nextGraph, nextBodies, draft.nodeId, now)
    }
    applyNodeEditsInPlace(
      nextGraph,
      nextBodies,
      targetId,
      {
        title: draft.title,
        ...(draft.text !== undefined ? { text: draft.text } : {}),
        ...(draft.reasoning !== undefined ? { reasoning: draft.reasoning } : {}),
        ...(draft.managed !== undefined ? { managed: draft.managed } : {}),
        ...(draft.toolExchange !== undefined ? { toolExchange: draft.toolExchange } : {}),
        ...(draft.toolPair !== undefined ? { toolPair: draft.toolPair } : {}),
        ...(draft.stepId !== undefined ? { stepId: draft.stepId } : {}),
        ...(draft.fileRef !== undefined ? { fileRef: draft.fileRef } : {}),
        ...(draft.contentBlocks !== undefined ? { contentBlocks: draft.contentBlocks } : {}),
        ...(draft.messageSource !== undefined ? { messageSource: draft.messageSource } : {}),
        ...(draft.messageRole !== undefined ? { messageRole: draft.messageRole } : {}),
        ...(draft.trigger !== undefined ? { trigger: draft.trigger } : {}),
      },
      now,
    )
    if (draft.pinned !== undefined) {
      nextGraph.nodes[targetId]!.pinned = draft.pinned
    }
    return targetId
  }

  const effectivePinned =
    draft.pinned !== undefined
      ? draft.pinned
      : draft.kind === 'user'
        ? true
        : undefined

  return createNodeDraft(
    nextGraph,
    nextBodies,
    {
      kind: draft.kind,
      title: draft.title,
      ...(draft.text !== undefined ? { text: draft.text } : {}),
      ...(draft.reasoning !== undefined ? { reasoning: draft.reasoning } : {}),
      ...(effectivePinned !== undefined ? { pinned: effectivePinned } : {}),
      ...(draft.managed !== undefined ? { managed: draft.managed } : {}),
      ...(draft.fileRef !== undefined ? { fileRef: draft.fileRef } : {}),
      ...(draft.toolExchange !== undefined ? { toolExchange: draft.toolExchange } : {}),
      ...(draft.toolPair !== undefined ? { toolPair: draft.toolPair } : {}),
      ...(draft.stepId !== undefined ? { stepId: draft.stepId } : {}),
      ...(draft.contentBlocks !== undefined ? { contentBlocks: draft.contentBlocks } : {}),
      ...(draft.messageSource !== undefined ? { messageSource: draft.messageSource } : {}),
      ...(draft.messageRole !== undefined ? { messageRole: draft.messageRole } : {}),
      ...(draft.trigger ? { trigger: true } : {}),
    },
    now,
  )
}

export class ContextWorkspaceStore {
  readonly dir: string
  /** Read the host policy at creation time, including on cached workspaces. */
  pinNewCompressionGroup: () => boolean = () => false
  private backend: SqliteContextBackend
  private graph: ContextWorkspaceGraph
  private bodies: Map<string, LoadedNodeContent>
  private diskStamps: Map<string, string>
  private bodyContentHashes: Map<string, string>
  private undoStack: WorkspaceSnapshot[] = []
  private redoStack: WorkspaceSnapshot[] = []
  private cursorEpoch = 0
  private readSnapshotDepth = 0
  private snapshotFrozenIds: Set<string> | undefined
  // Keep read-only bodies out of edit drafts and undo history.
  private verifiedBodies = new Map<string, { stamp: string; body: LoadedNodeContent }>()
  private projectionCache: { graph: ContextWorkspaceGraph; overlayStamp: number; result: MaterializedContext } | undefined
  private readonly projectionOverlay: ProjectionOverlayStore
  private overlayStamp = 0

  private constructor(
    dir: string,
    backend: SqliteContextBackend,
    graph: ContextWorkspaceGraph,
    bodies: Map<string, LoadedNodeContent>,
    diskStamps: Map<string, string>,
    bodyContentHashes: Map<string, string>,
  ) {
    this.dir = resolve(dir)
    this.backend = backend
    this.graph = graph
    this.bodies = bodies
    this.diskStamps = diskStamps
    this.bodyContentHashes = bodyContentHashes
    this.projectionOverlay = new ProjectionOverlayStore(this.dir)
  }

  getProjectionOverlay(): ReadonlyMap<string, AutoProjectionEntry> {
    if (this.projectionOverlay.reloadIfChanged()) {
      this.overlayStamp += 1
    }
    return this.projectionOverlay.getAll()
  }

  getToolResultOverlay(callId: string, rawContent: string): AutoProjectionEntry | undefined {
    return this.projectionOverlay.getForResult(callId, rawContent)
  }

  getToolCallOverlay(callId: string, rawArguments: string): AutoProjectionEntry | undefined {
    return this.projectionOverlay.getForCall(callId, rawArguments)
  }

  upsertToolResultOverlay(input: UpsertAutoProjectionInput): AutoProjectionEntry {
    const entry = this.projectionOverlay.upsert(input)
    this.overlayStamp += 1
    this.projectionCache = undefined
    return entry
  }

  upsertToolCallOverlay(input: UpsertCallAutoProjectionInput): AutoProjectionEntry {
    const entry = this.projectionOverlay.upsertForCall(input)
    this.overlayStamp += 1
    this.projectionCache = undefined
    return entry
  }

  setToolResultOverlayState(key: string, state: AutoProjectionState): AutoProjectionEntry | undefined {
    const entry = this.projectionOverlay.setState(key, state)
    if (entry) {
      this.overlayStamp += 1
      this.projectionCache = undefined
    }
    return entry
  }

  setToolResultOverlayStateForResult(
    callId: string,
    rawContent: string,
    state: AutoProjectionState,
  ): AutoProjectionEntry | undefined {
    const entry = this.projectionOverlay.setStateForResult(callId, rawContent, state)
    if (entry) {
      this.overlayStamp += 1
      this.projectionCache = undefined
    }
    return entry
  }

  setToolCallOverlayStateForCall(
    callId: string,
    rawArguments: string,
    state: AutoProjectionState,
  ): AutoProjectionEntry | undefined {
    const entry = this.projectionOverlay.setStateForCall(callId, rawArguments, state)
    if (entry) {
      this.overlayStamp += 1
      this.projectionCache = undefined
    }
    return entry
  }

  deleteToolResultOverlay(key: string): boolean {
    const deleted = this.projectionOverlay.delete(key)
    if (deleted) {
      this.overlayStamp += 1
      this.projectionCache = undefined
    }
    return deleted
  }

  exportProjectionOverlay(): AutoProjectionEntry[] {
    return this.projectionOverlay.exportEntries()
  }

  importProjectionOverlay(entries: readonly AutoProjectionEntry[]): void {
    this.projectionOverlay.importEntries(entries)
    this.overlayStamp += 1
    this.projectionCache = undefined
  }

  copyProjectionOverlayTo(targetDir: string): void {
    this.projectionOverlay.copyTo(targetDir)
  }

  static create(dir: string, options: CreateWorkspaceOptions = {}): ContextWorkspaceStore {
    const absDir = resolve(dir)
    const graph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: options.id ?? makeId('ws'),
      title: options.title ?? 'Context Workspace',
      revision: 0,
      nextSlotSeq: 1,
      ...(options.projectRoot !== undefined ? { projectRoot: options.projectRoot } : {}),
      activeCursor: { kind: 'empty' },
      nodes: {},
      placements: {},
      slices: {},
    }
    const backend = SqliteContextBackend.create(absDir, graph, new Map())
    return new ContextWorkspaceStore(absDir, backend, graph, new Map(), new Map(), new Map())
  }

  static open(dir: string): ContextWorkspaceStore {
    const absDir = resolve(dir)
    if (!SqliteContextBackend.exists(absDir)) {
      const legacyYamlPath = join(absDir, GRAPH_FILENAME)
      if (!existsSync(legacyYamlPath)) {
        throw new ContextValidationError([`Missing ${SQLITE_DB_FILENAME} or ${GRAPH_FILENAME} in "${absDir}"`])
      }
      // Transparently import legacy graph.yaml workspace into context.sqlite using
      // atomic single-winner linkSync publish while leaving original graph.yaml and nodes/* untouched.
      importYamlWorkspaceToSqlite(absDir)
    }
    const backend = SqliteContextBackend.open(absDir)
    try {
      const { graph, bodies, stamps, contentHashes } = ContextWorkspaceStore.loadFromBackend(backend)
      return new ContextWorkspaceStore(absDir, backend, graph, bodies, stamps, contentHashes)
    } catch (error) {
      try {
        backend.close()
      } catch {
        // ignore close error on failed open
      }
      throw error
    }
  }

  static openOrCreate(dir: string, options: CreateWorkspaceOptions = {}): ContextWorkspaceStore {
    const absDir = resolve(dir)
    if (SqliteContextBackend.exists(absDir) || existsSync(join(absDir, GRAPH_FILENAME))) {
      return ContextWorkspaceStore.open(absDir)
    }
    return ContextWorkspaceStore.create(absDir, options)
  }

  /** Lightweight read of the persisted workspace ID from SQLite (falling back to legacy graph.yaml). */
  static readWorkspaceId(dir: string): string | undefined {
    const absDir = resolve(dir)
    const sqliteId = SqliteContextBackend.readWorkspaceIdFromDisk(absDir)
    if (sqliteId !== undefined) return sqliteId
    const graphPath = join(absDir, GRAPH_FILENAME)
    if (!existsSync(graphPath)) return undefined
    try {
      const parsed = YAML.parse(readFileSync(graphPath, 'utf8')) as { id?: unknown } | null
      if (parsed && typeof parsed.id === 'string' && parsed.id.trim().length > 0) {
        return parsed.id
      }
      return undefined
    } catch {
      return undefined
    }
  }

  private static fileStamp(filePath: string): string {
    const st = statSync(filePath)
    return `${st.mtimeMs}:${st.size}`
  }

  /**
   * Load consistent topology snapshot and persisted `node_body_files` metadata from SQLite
   * WITHOUT eagerly reading hidden/omitted/side-branch body files on disk.
   * This isolates corrupt hidden files from breaking `open()` or active-chain sends and
   * preserves persisted SQLite hashes for cold-open FTS freshness detection.
   */
  private static loadFromBackend(backend: SqliteContextBackend): {
    graph: ContextWorkspaceGraph
    bodies: Map<string, LoadedNodeContent>
    stamps: Map<string, string>
    contentHashes: Map<string, string>
  } {
    const graph = backend.loadGraph()
    validateWorkspaceGraph(graph)
    const bodies = new Map<string, LoadedNodeContent>()
    const stamps = new Map<string, string>()
    const contentHashes = new Map<string, string>()

    const bodyRecords = backend.getAllBodyFileRecords()
    for (const [id, rec] of bodyRecords.entries()) {
      stamps.set(rec.relPath, `${rec.mtimeMs}:${rec.byteSize}`)
      contentHashes.set(id, rec.contentHash)
    }

    return { graph, bodies, stamps, contentHashes }
  }

  close(): void {
    this.backend.close()
  }

  getBackendKind(): 'sqlite' {
    return 'sqlite'
  }

  getDatabaseFilePath(): string {
    return this.backend.dbPath
  }

  /**
   * Explicit offline maintenance GC: sweep unreferenced internal body files under `nodes/`,
   * always preserving active SQLite references, undo/redo snapshots, `graph.yaml` backups,
   * and any non-internal user sidecar files.
   */
  gcUnreferencedFiles(): string[] {
    const preserveRelPaths = this.collectPreservedBodyFiles(this.undoStack, this.redoStack)
    return this.backend.gcUnreferencedFiles({ preserveRelPaths })
  }

  private detectExternalBodyChanges(forSnapshot = false): {
    activeChangedIds: string[]
    nonActiveChangedIds: string[]
    sqliteIndexChanged: boolean
  } {
    const activeNodeIds = collectActiveNodeIds(this.graph)
    for (const id of this.verifiedBodies.keys()) {
      if (!activeNodeIds.has(id)) this.verifiedBodies.delete(id)
    }
    const frozen = frozenNodeIds(this.graph)
    if (forSnapshot) this.snapshotFrozenIds = frozen
    const dbRecords = this.backend.getAllBodyFileRecords()
    const activeChangedIds: string[] = []
    const nonActiveChangedIds: string[] = []
    let sqliteIndexChanged = false

    for (const [id, node] of Object.entries(this.graph.nodes)) {
      if (!node.bodyFile || frozen.has(id)) continue
      const isActive = activeNodeIds.has(id)
      const knownHash = this.bodyContentHashes.get(id)
      const dbRec = dbRecords.get(id)

      // Detect external edits already absorbed into SQLite node_body_files (e.g. via materialize/search/another conn).
      if (dbRec && (dbRec.relPath !== node.bodyFile || (knownHash !== undefined && dbRec.contentHash !== knownHash))) {
        sqliteIndexChanged = true
      }

      if (isActive) {
        const full = join(this.dir, node.bodyFile)
        const stat = statSync(full, { throwIfNoEntry: false })
        if (!stat) {
          activeChangedIds.push(id)
          continue
        }
        const expectedStamp = this.diskStamps.get(node.bodyFile)
        const actualStamp = `${stat.mtimeMs}:${stat.size}`
        if (actualStamp !== expectedStamp) {
          activeChangedIds.push(id)
          continue
        }
        // A rename changes the inode. Restoring the mtime after an equal-length edit changes ctime.
        if (dbRec || knownHash !== undefined) {
          const stamp = `${node.kind}:${stat.ino}:${stat.ctimeMs}:${actualStamp}:${knownHash}`
          if (this.verifiedBodies.get(id)?.stamp === stamp) continue
          const raw = readFileSync(full, 'utf8')
          const actualHash = hashContent(raw)
          if ((dbRec && dbRec.contentHash !== actualHash) || (knownHash !== undefined && knownHash !== actualHash)) {
            activeChangedIds.push(id)
          } else if (forSnapshot) {
            this.verifiedBodies.set(id, { stamp, body: parseRawBodyFile(id, node.kind, node.bodyFile, raw) })
          }
        }
      } else if (this.bodies.has(id)) {
        // For non-active nodes explicitly loaded/touched by this store, check lightweight stat only.
        const full = join(this.dir, node.bodyFile)
        const expectedStamp = this.diskStamps.get(node.bodyFile)
        if (!existsSync(full) || ContextWorkspaceStore.fileStamp(full) !== expectedStamp) {
          nonActiveChangedIds.push(id)
        }
      }
    }

    return { activeChangedIds, nonActiveChangedIds, sqliteIndexChanged }
  }

  /** Detect external edits (either concurrent SQLite revisions or direct Agent edits to active/loaded body files). */
  hasDiskChanges(): boolean {
    if (this.backend.getRevision() !== (this.graph.revision ?? 0)) {
      return true
    }
    const { activeChangedIds, nonActiveChangedIds, sqliteIndexChanged } = this.detectExternalBodyChanges()
    return sqliteIndexChanged || activeChangedIds.length > 0 || nonActiveChangedIds.length > 0
  }

  private applyReloadedState(
    loaded: {
      graph: ContextWorkspaceGraph
      bodies: Map<string, LoadedNodeContent>
      stamps: Map<string, string>
      contentHashes: Map<string, string>
    },
    invalidateHistory: boolean,
  ): void {
    if (JSON.stringify(loaded.graph.activeCursor) !== JSON.stringify(this.graph.activeCursor)) {
      this.cursorEpoch += 1
    }
    this.graph = loaded.graph
    this.verifiedBodies.clear()
    this.snapshotFrozenIds = undefined
    this.bodies = loaded.bodies
    this.diskStamps = loaded.stamps
    this.bodyContentHashes = loaded.contentHashes
    if (invalidateHistory) {
      this.undoStack = []
      this.redoStack = []
    }
  }

  /**
   * Execute a synchronous read-only batch against a single consistent reloaded snapshot.
   * Performs exactly one `reload()` on outermost entry; nested calls to `reload()`,
   * `getNodeBody()`, `listSiblings()`, `findBranchTip()`, and `materialize()` inside `fn`
   * reuse the freshly synced in-memory state instead of re-hashing every active disk file.
   */
  runInReadSnapshot<T>(fn: () => T): T {
    if (this.readSnapshotDepth === 0) {
      this.syncFromDisk(true)
    }
    this.readSnapshotDepth += 1
    try {
      return fn()
    } finally {
      this.readSnapshotDepth -= 1
      if (this.readSnapshotDepth === 0) this.snapshotFrozenIds = undefined
    }
  }

  /**
   * Reload from SQLite and absorb any external edits to active disk body files.
   * - Active corrupt body files throw ContextValidationError while preserving SQLite and last valid state.
   * - Hidden/non-active corrupt body files are isolated and skipped so they never crash main-chain operations.
   * - Absorbing any external revision or body change invalidates `undoStack` and `redoStack`.
   */
  reload(): boolean {
    return this.syncFromDisk(false)
  }

  private syncFromDisk(forSnapshot: boolean): boolean {
    if (this.readSnapshotDepth > 0) {
      return false
    }
    const revChanged = this.backend.getRevision() !== (this.graph.revision ?? 0)
    const { activeChangedIds, nonActiveChangedIds, sqliteIndexChanged } = this.detectExternalBodyChanges(forSnapshot)
    if (!revChanged && !sqliteIndexChanged && activeChangedIds.length === 0 && nonActiveChangedIds.length === 0) {
      return false
    }

    if (activeChangedIds.length > 0) {
      this.backend.syncNodeBodyFiles(activeChangedIds, { skipCorrupt: false })
    }
    if (nonActiveChangedIds.length > 0) {
      this.backend.syncNodeBodyFiles(nonActiveChangedIds, { skipCorrupt: true })
    }

    const loaded = ContextWorkspaceStore.loadFromBackend(this.backend)
    this.applyReloadedState(loaded, true)
    return true
  }

  search(query: string, options?: ContextSearchOptions): ContextSearchHit[] {
    // Reconcile disk files against SQLite's persisted `node_body_files` (never relying on open()-time memory stamps)
    // so cold-open external edits are immediately searchable on the very first query, without bumping topology revision
    // and while skipping corrupt hidden/unreferenced body files.
    const syncRes = this.backend.reconcileAllBodyFiles({ skipCorrupt: true })
    const revChanged = this.backend.getRevision() !== (this.graph.revision ?? 0)
    if (revChanged || syncRes.changedNodeIds.length > 0) {
      const loaded = ContextWorkspaceStore.loadFromBackend(this.backend)
      this.applyReloadedState(loaded, true)
    }
    return this.backend.search(query, options)
  }

  exportYaml(): string {
    this.reload()
    return this.backend.exportYaml()
  }

  reconcileExternalFiles(options?: ReconcileBodyFilesOptions): ExternalSyncResult {
    const res = this.backend.reconcileAllBodyFiles(options)
    const revChanged = this.backend.getRevision() !== (this.graph.revision ?? 0)
    const loaded = ContextWorkspaceStore.loadFromBackend(this.backend)
    this.applyReloadedState(loaded, revChanged || res.changedNodeIds.length > 0)
    return res
  }

  getRevision(): number {
    return this.backend.getRevision()
  }

  getActiveCursor(): ContextCursor {
    return this.backend.getActiveCursor()
  }

  getNodeMeta(nodeId: string): ContextNodeMeta | undefined {
    if (this.readSnapshotDepth > 0) return structuredClone(this.graph.nodes[nodeId])
    return this.backend.getNodeMeta(nodeId)
  }

  getCompiledActiveView(cursor?: ContextCursor): CompiledActiveView {
    if (this.readSnapshotDepth > 0) return compileActiveView(this.graph, structuredClone(cursor ?? this.graph.activeCursor))
    return this.backend.getCompiledActiveView(cursor)
  }

  planRemoveRange(
    placementIds: readonly string[],
    options?: { respectPinned?: boolean },
  ): RemoveRangePlan {
    return this.backend.planRemoveRange(placementIds, options)
  }

  getCursorEpoch(): number {
    this.reload()
    return this.cursorEpoch
  }

  getGraph(): ContextWorkspaceGraph {
    this.reload()
    return structuredClone(this.graph)
  }

  getNodeBody(nodeId: string): LoadedNodeContent | undefined {
    this.reload()
    const node = this.graph.nodes[nodeId]
    if (!node) return undefined
    if (!node.bodyFile) {
      const cached = this.bodies.get(nodeId)
      return cached ? structuredClone(cached) : undefined
    }
    const frozen = this.readSnapshotDepth > 0
      ? this.snapshotFrozenIds ??= frozenNodeIds(this.graph)
      : frozenNodeIds(this.graph)
    if (frozen.has(nodeId)) {
      return this.backend.readNodeBody(nodeId, { syncExternal: false })
    }
    if (this.readSnapshotDepth > 0) {
      const cached = this.verifiedBodies.get(nodeId)?.body ?? this.bodies.get(nodeId)
      if (cached !== undefined) return structuredClone(cached)
      return this.backend.readNodeBody(nodeId, { syncExternal: false })
    }
    const prevHash = this.bodyContentHashes.get(nodeId)
    const body = this.backend.readNodeBody(nodeId, { syncExternal: true })
    const rec = this.backend.getBodyFileRecord(nodeId)
    if (rec) {
      this.diskStamps.set(rec.relPath, `${rec.mtimeMs}:${rec.byteSize}`)
      this.bodyContentHashes.set(nodeId, rec.contentHash)
      if (prevHash !== undefined && rec.contentHash !== prevHash) {
        this.undoStack = []
        this.redoStack = []
      }
    }
    if (body !== undefined) {
      this.bodies.set(nodeId, structuredClone(body))
      return structuredClone(body)
    }
    return undefined
  }

  getNodeFilePath(nodeId: string): string | undefined {
    this.reload()
    const rel = this.graph.nodes[nodeId]?.bodyFile
    return rel ? join(this.dir, rel) : undefined
  }

  getGraphFilePath(): string {
    return join(this.dir, GRAPH_FILENAME)
  }

  /** Export a node (or nested container group) as a self-contained SerializedBlock for clipboard copy/paste. */
  serializeNode(nodeId: string, visited = new Set<string>()): SerializedBlock {
    this.reload()
    if (visited.has(nodeId)) throw new Error(`Cycle while serializing node "${nodeId}"`)
    const node = this.graph.nodes[nodeId]
    if (!node) throw new Error(`Node "${nodeId}" not found`)
    const nextVisited = new Set(visited)
    nextVisited.add(nodeId)
    const body = node.bodyFile && frozenNodeIds(this.graph).has(nodeId)
      ? this.backend.readNodeBody(nodeId, { syncExternal: false })
      : this.bodies.get(nodeId)
        ?? (node.bodyFile ? this.backend.readNodeBody(nodeId, { syncExternal: false }) : undefined)
    if (node.kind === 'container') {
      return {
        kind: 'container',
        title: node.title,
        ...(node.pinned ? { pinned: true } : {}),
        children: (node.children ?? []).map((cid) => this.serializeNode(cid, nextVisited)),
        ...(node.compression ? {
          compression: {
            frozenChildIndices: node.compression.frozenSlotIds.map((slot) => node.childSlotIds!.indexOf(slot)),
          },
        } : {}),
      }
    }
    return {
      kind: node.kind,
      title: node.title,
      ...(body?.text !== undefined
        ? { text: body.text }
        : node.inlineText !== undefined
          ? { text: node.inlineText }
          : {}),
      ...(node.reasoning !== undefined ? { reasoning: node.reasoning } : {}),
      ...(node.pinned ? { pinned: true } : {}),
      ...(node.managed !== undefined ? { managed: node.managed } : {}),
      ...(node.fileRef !== undefined ? { fileRef: { ...node.fileRef } } : {}),
      ...(body?.toolExchange !== undefined ? { toolExchange: structuredClone(body.toolExchange) } : {}),
      ...(body?.toolPair !== undefined ? { toolPair: structuredClone(body.toolPair) } : {}),
      ...(node.contentBlocks !== undefined ? { contentBlocks: structuredClone(node.contentBlocks) } : {}),
      ...(node.messageSource !== undefined ? { messageSource: structuredClone(node.messageSource) } : {}),
      ...(node.messageRole !== undefined ? { messageRole: node.messageRole } : {}),
      ...(node.trigger ? { trigger: true } : {}),
    }
  }

  listSiblings(placementId: string): SiblingBranchInfo {
    this.reload()
    const target = this.graph.placements[placementId]
    if (!target) throw new Error(`Placement "${placementId}" not found`)
    const siblings = Object.values(this.graph.placements)
      .filter((p) => p.parentId === target.parentId)
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const activeIndex = siblings.findIndex((p) => p.id === placementId)
    return {
      parentId: target.parentId,
      siblings: structuredClone(siblings),
      activeIndex,
    }
  }

  materialize(options: {
    cursor?: ContextCursor
    managedOverrides?: { system?: string; runtimeContext?: string }
    allowExternalFileRefs?: boolean
    maxLiveFileBytes?: number
    onBodyFileRead?: (nodeId: string, relPath: string) => void
    onActiveViewCacheRead?: (info: { hit: boolean; cacheKey: string; rowCount: number }) => void
  } = {}): MaterializedContext {
    const projectionOverlay = this.getProjectionOverlay()
    if (this.readSnapshotDepth > 0 && Object.keys(options).length === 0) {
      if (this.projectionCache?.graph === this.graph && this.projectionCache.overlayStamp === this.overlayStamp) {
        return structuredClone(this.projectionCache.result)
      }
      const result = materializeGraph(this.graph, {
        cursor: structuredClone(this.graph.activeCursor),
        workspaceRoot: this.dir,
        projectionOverlay,
        readNodeBody: id => this.verifiedBodies.get(id)?.body ?? this.getNodeBody(id),
      })
      // A live file can change without a graph edit. Never cache that projection.
      this.projectionCache = result.items.some(item => this.graph.nodes[item.nodeId]?.fileRef?.mode === 'live')
        ? undefined : { graph: this.graph, overlayStamp: this.overlayStamp, result }
      return structuredClone(result)
    }
    // Delegate directly to SqliteContextBackend.materialize() so hot-path materialization
    // reads ONLY active visible leaf files (zero hidden/side-branch reads) while still
    // validating and absorbing any direct Agent edits to active body files.
    let externalAbsorbed = false
    const result = this.backend.materialize({
      ...(options.cursor !== undefined ? { cursor: options.cursor } : {}),
      ...(options.managedOverrides !== undefined ? { managedOverrides: options.managedOverrides } : {}),
      ...(options.allowExternalFileRefs !== undefined ? { allowExternalFileRefs: options.allowExternalFileRefs } : {}),
      ...(options.maxLiveFileBytes !== undefined ? { maxLiveFileBytes: options.maxLiveFileBytes } : {}),
      ...(options.onBodyFileRead !== undefined ? { onBodyFileRead: options.onBodyFileRead } : {}),
      ...(options.onActiveViewCacheRead !== undefined ? { onActiveViewCacheRead: options.onActiveViewCacheRead } : {}),
      projectionOverlay,
      syncActiveFiles: this.readSnapshotDepth === 0,
      onExternalBodyAbsorbed: () => {
        externalAbsorbed = true
      },
    })
    if (externalAbsorbed || this.backend.getRevision() !== (this.graph.revision ?? 0)) {
      const loaded = ContextWorkspaceStore.loadFromBackend(this.backend)
      this.applyReloadedState(loaded, true)
    }
    return result
  }

  applyOp(op: ContextOp, options?: ApplyOpOptions): ApplyOpResult {
    const res = this.applyOps([op], options)
    return {
      ...(res.createdId !== undefined ? { createdId: res.createdId } : {}),
      ...(res.meta !== undefined ? { meta: res.meta } : {}),
      graph: res.graph,
    }
  }

  applyOps(ops: readonly ContextOp[], options?: ApplyOpOptions): ApplyOpsResult {
    if (ops.length === 0) {
      throw new Error('applyOps requires at least one operation')
    }
    // Pick up any direct Agent/user file edits first so we never clobber them.
    this.reload()

    if (
      options?.expectedRevision !== undefined
      && options.expectedRevision !== (this.graph.revision ?? 0)
    ) {
      throw new ContextConflictError(
        `Revision conflict: expected ${options.expectedRevision}, actual ${this.graph.revision ?? 0}`,
      )
    }

    const prevSnapshot: WorkspaceSnapshot = {
      graph: structuredClone(this.graph),
      bodies: cloneBodies(this.bodies),
    }

    const prevCursorJson = JSON.stringify(this.graph.activeCursor)
    const hasExplicitCursorOp = ops.some((op) => op.type === 'cursor.set')

    const nextGraph = structuredClone(this.graph)
    const nextBodies = new LazyBodyMap(this.bodies, this.backend, this.graph, prevSnapshot.bodies)
    const now = Date.now()
    const createdIds: Array<string | undefined> = []
    const opMetas: Array<ApplyOpMeta | undefined> = []
    let anyMutated = false

    for (const op of ops) {
      const outcome = this.applySingleOpDraft(nextGraph, nextBodies, op, now)
      if (outcome.mutated) anyMutated = true
      createdIds.push(outcome.createdId)
      opMetas.push(outcome.meta)
    }

    const lastCreatedId = createdIds[createdIds.length - 1]
    let lastMeta: ApplyOpMeta | undefined
    for (let i = opMetas.length - 1; i >= 0; i -= 1) {
      if (opMetas[i] !== undefined) {
        lastMeta = opMetas[i]
        break
      }
    }

    if (!anyMutated) {
      return {
        ...(lastCreatedId !== undefined ? { createdId: lastCreatedId } : {}),
        createdIds,
        ...(lastMeta !== undefined ? { meta: lastMeta } : {}),
        ...(opMetas.some((m) => m !== undefined) ? { opMetas } : {}),
        graph: structuredClone(this.graph),
      }
    }

    const untouchedBodyNodeIds = new Set<string>()
    for (const node of Object.values(nextGraph.nodes)) {
      if (node.bodyFile && !nextBodies.has(node.id) && this.graph.nodes[node.id]?.bodyFile === node.bodyFile) {
        untouchedBodyNodeIds.add(node.id)
      }
    }

    const isPureCursorSwitch = ops.every((op) => op.type === 'cursor.set')
    const recordUndo = options?.recordUndo !== false
    const combinedUndo = recordUndo ? [...this.undoStack, prevSnapshot] : this.undoStack
    const evictedUndoSnapshots =
      recordUndo && combinedUndo.length > MAX_UNDO_HISTORY
        ? combinedUndo.slice(0, combinedUndo.length - MAX_UNDO_HISTORY)
        : []
    const nextUndoStack = recordUndo ? combinedUndo.slice(-MAX_UNDO_HISTORY) : this.undoStack
    const discardedSnapshots: WorkspaceSnapshot[] = [
      ...this.redoStack,
      ...evictedUndoSnapshots,
    ]

    if (
      isPureCursorSwitch
      && !options?.inspectCandidate
      && discardedSnapshots.length === 0
      && typeof this.backend.commitCursorOnly === 'function'
    ) {
      const prevRevision = this.graph.revision ?? 0
      nextGraph.revision = prevRevision + 1
      try {
        this.backend.commitCursorOnly(
          prevRevision,
          nextGraph.revision,
          nextGraph.activeCursor,
          options?.beforeCommitTx ? () => options.beforeCommitTx!([]) : undefined,
        )
      } catch (err) {
        if (err instanceof SqliteConflictError) {
          throw new ContextConflictError(
            `Revision conflict: expected ${err.expectedRevision}, actual ${err.actualRevision}`,
          )
        }
        throw err
      }
      this.cursorEpoch += 1
      this.graph = nextGraph
      if (recordUndo) {
        this.undoStack = nextUndoStack
      }
      this.redoStack = []
      return {
        ...(lastCreatedId !== undefined ? { createdId: lastCreatedId } : {}),
        createdIds,
        ...(lastMeta !== undefined ? { meta: lastMeta } : {}),
        ...(opMetas.some((m) => m !== undefined) ? { opMetas } : {}),
        graph: structuredClone(this.graph),
      }
    }

    ensureGraphSlotIds(nextGraph)
    validateWorkspaceGraph(
      nextGraph,
      (id) => nextBodies.get(id),
      untouchedBodyNodeIds.size > 0 ? { skipBodyValidationNodeIds: untouchedBodyNodeIds } : undefined,
    )

    if (options?.inspectCandidate) {
      const readBefore = (id: string): LoadedNodeContent | undefined =>
        prevSnapshot.bodies.get(id) ?? (prevSnapshot.graph.nodes[id]?.bodyFile
          ? this.backend.readNodeBody(id, { syncExternal: false })
          : undefined)
      options.inspectCandidate({
        opMetas: structuredClone(opMetas),
        materializeBefore: (projectionOptions) => structuredClone(materializeGraph(prevSnapshot.graph, {
          ...projectionOptions,
          workspaceRoot: this.dir,
          readNodeBody: readBefore,
        })),
        materializeAfter: (projectionOptions) => structuredClone(materializeGraph(nextGraph, {
          ...projectionOptions,
          workspaceRoot: this.dir,
          readNodeBody: (id) => untouchedBodyNodeIds.has(id) ? readBefore(id) : nextBodies.get(id),
        })),
      })
    }

    const preserveRelPaths = this.collectPreservedBodyFiles(nextUndoStack, [])

    nextGraph.revision = (this.graph.revision ?? 0) + 1
    const { stamps: newStamps, contentHashes: newContentHashes } = this.persistGraphDraft(
      this.graph,
      nextGraph,
      nextBodies,
      preserveRelPaths,
      discardedSnapshots,
      untouchedBodyNodeIds,
      options?.beforeCommitTx,
    )

    if (hasExplicitCursorOp || JSON.stringify(nextGraph.activeCursor) !== prevCursorJson) {
      this.cursorEpoch += 1
    }

    this.graph = nextGraph
    this.bodies = new Map(nextBodies.entries())
    this.diskStamps = newStamps
    this.bodyContentHashes = newContentHashes

    if (recordUndo) {
      this.undoStack = nextUndoStack
    }
    this.redoStack = []

    return {
      ...(lastCreatedId !== undefined ? { createdId: lastCreatedId } : {}),
      createdIds,
      ...(lastMeta !== undefined ? { meta: lastMeta } : {}),
      ...(opMetas.some((m) => m !== undefined) ? { opMetas } : {}),
      graph: structuredClone(this.graph),
    }
  }

  private applySingleOpDraft(
    nextGraph: ContextWorkspaceGraph,
    nextBodies: Map<string, LoadedNodeContent>,
    op: ContextOp,
    now: number,
  ): { createdId?: string; meta?: ApplyOpMeta; mutated: boolean } {
    let createdId: string | undefined
    let meta: ApplyOpMeta | undefined
    let mutated = true

    switch (op.type) {
      case 'node.create': {
        for (const child of op.children ?? []) assertWritableNode(nextGraph, child)
        createdId = createNodeDraft(nextGraph, nextBodies, op, now)
        break
      }

      case 'node.edit': {
        assertWritableNode(nextGraph, op.nodeId)
        let targetNodeId = op.nodeId
        if (!nextGraph.nodes[targetNodeId]) throw new Error(`Node "${targetNodeId}" not found`)
        const explicitOwnerId = op.ownerPlacementId ?? op.placementId
        if (explicitOwnerId) {
          if (!nextGraph.placements[explicitOwnerId]) {
            throw new ContextConflictError(`Owner placement "${explicitOwnerId}" not found or stale`)
          }
          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            explicitOwnerId,
            now,
          )
          const ownerP = nextGraph.placements[effectiveOwnerId]!
          let cowPath: string[] | null = null
          let cowSteps: number[] | undefined
          if (op.childPath && op.childPath.length > 0) {
            if (op.childPath[op.childPath.length - 1] !== targetNodeId) {
              throw new ContextConflictError(
                `node.edit childPath tail "${op.childPath[op.childPath.length - 1]}" does not match nodeId "${targetNodeId}"`,
              )
            }
            if (op.childPath[0] !== ownerP.nodeId) {
              throw new ContextConflictError(
                `node.edit childPath root "${op.childPath[0]}" does not match owner placement "${effectiveOwnerId}"`,
              )
            }
            cowPath = [...op.childPath]
            cowSteps = nodePathToUniqueIndexPath(nextGraph, cowPath)
          } else if (ownerP.nodeId === targetNodeId) {
            cowPath = [targetNodeId]
            cowSteps = []
          } else {
            const unique = findUniqueContainerNodePath(nextGraph, ownerP.nodeId, targetNodeId)
            if (unique === 'ambiguous') {
              throw new ContextConflictError(
                `node.edit: node "${targetNodeId}" appears multiple times under owner placement "${explicitOwnerId}"`,
              )
            }
            if (unique) {
              cowPath = unique.nodePath
              cowSteps = unique.stepIndices
            }
          }
          if (!cowPath) {
            throw new ContextConflictError(`Node "${targetNodeId}" is not under owner placement "${explicitOwnerId}"`)
          }
          const nextPath = cowAlongOwnerPath(nextGraph, nextBodies, ownerP.id, cowPath, now, cowSteps)
          targetNodeId = nextPath[nextPath.length - 1]!
        } else if (!op.global) {
          // Auto-detect CoW when editing a shared node on the active chain (top-level or nested inside a container)
          const activeChain = getActiveChain(nextGraph)
          let isolatedViaChain = false
          for (const p of activeChain) {
            let foundPath: string[] | null = null
            let foundSteps: number[] | undefined
            if (p.nodeId === targetNodeId) {
              foundPath = [targetNodeId]
              foundSteps = []
            } else if (op.childPath && op.childPath.length > 1 && op.childPath[0] === p.nodeId) {
              foundPath = [...op.childPath]
              foundSteps = nodePathToUniqueIndexPath(nextGraph, foundPath)
            } else {
              const unique = findUniqueContainerNodePath(nextGraph, p.nodeId, targetNodeId)
              if (unique === 'ambiguous') {
                throw new ContextConflictError(
                  `node.edit: node "${targetNodeId}" appears multiple times under placement "${p.id}"`,
                )
              }
              if (unique) {
                foundPath = unique.nodePath
                foundSteps = unique.stepIndices
              }
            }
            if (foundPath && foundPath.some((nid) => countPlacementRefs(nextGraph, nid) > 1)) {
              const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(nextGraph, p.id, now)
              const nextPath = cowAlongOwnerPath(nextGraph, nextBodies, effectiveOwnerId, foundPath, now, foundSteps)
              targetNodeId = nextPath[nextPath.length - 1]!
              isolatedViaChain = true
              break
            }
          }
          if (!isolatedViaChain && countPlacementRefs(nextGraph, targetNodeId) > 1) {
            throw new ContextConflictError(
              `Node "${targetNodeId}" is shared across multiple branches/slices; provide ownerPlacementId/placementId or set global:true`,
            )
          }
        }
        applyNodeEditsInPlace(nextGraph, nextBodies, targetNodeId, op, now)
        createdId = targetNodeId
        break
      }

      case 'placement.editAction': {
        if (op.path?.length) {
          const edited = editNestedPlacementDraft(
            nextGraph, nextBodies, op.placementId, op.path, op.mode, op.branchLabel, now,
            (nodeId) => {
              applyNodeEditsInPlace(nextGraph, nextBodies, nodeId, op, now)
              return nodeId
            },
            true,
          )
          createdId = edited.placementId
          if (edited.decompressNodeIds.length > 0) meta = { decompressNodeIds: edited.decompressNodeIds }
          break
        }
        const target = nextGraph.placements[op.placementId]
        if (!target) throw new Error(`Placement "${op.placementId}" not found`)
        createdId = editPlacementDraft(nextGraph, target, op.mode, op.branchLabel, now, (placement) => {
          if (countPlacementRefs(nextGraph, placement.nodeId) > 1) {
            placement.nodeId = cloneNodeDraft(nextGraph, nextBodies, placement.nodeId, now)
          }
          applyNodeEditsInPlace(nextGraph, nextBodies, placement.nodeId, op, now)
        })
        break
      }

      case 'group.insertChild': {
        assertWritableNode(nextGraph, op.nodeId)
        const edited = editNestedPlacementDraft(
          nextGraph, nextBodies, op.ownerPlacementId, op.containerPath, op.mode, undefined, now,
          id => id, false, undefined, op,
        )
        createdId = edited.placementId
        if (edited.decompressNodeIds.length) meta = { decompressNodeIds: edited.decompressNodeIds }
        break
      }

      case 'placement.insertAfter': {
        assertWritableNode(nextGraph, op.nodeId)
        if (!nextGraph.nodes[op.nodeId]) throw new Error(`Node "${op.nodeId}" not found`)
        if (op.afterPlacementId !== null && !nextGraph.placements[op.afterPlacementId]) {
          throw new Error(`Placement "${op.afterPlacementId}" not found`)
        }
        const activeChain = getActiveChain(nextGraph)
        const afterIdx = op.afterPlacementId === null ? -1 : activeChain.findIndex((p) => p.id === op.afterPlacementId)
        const tailAfter = afterIdx >= 0 || op.afterPlacementId === null ? activeChain.slice(afterIdx + 1) : []
        const mode = op.mode ?? (op.keepTail === false ? 'branch' : 'save')

        const newId = makeId('p')
        nextGraph.placements[newId] = {
          id: newId,
          nodeId: op.nodeId,
          parentId: op.afterPlacementId,
          slotId: allocateSlotId(nextGraph),
          ...(op.label !== undefined ? { label: op.label } : {}),
          createdAt: now,
        }

        if (mode === 'branch' || mode === 'replaceSubtree' || tailAfter.length === 0) {
          if (mode === 'replaceSubtree' && !rangeHasExternalBranches(nextGraph, tailAfter.map(p => p.id), undefined)) {
            for (const tail of tailAfter) delete nextGraph.placements[tail.id]
          }
          nextGraph.activeCursor = { kind: 'placement', placementId: newId }
        } else {
          const nextOnChain = tailAfter[0]!
          const siblingsAtInsert = directChildrenOf(nextGraph, op.afterPlacementId).filter((p) => p.id !== newId)
          if (mode === 'cloneBranch' || siblingsAtInsert.length > 1) {
            // Multiple branches hang off afterPlacementId -> linearize active tail onto newId without touching siblings
            const newTip = clonePlacementChain(nextGraph, tailAfter, newId, now) ?? newId
            nextGraph.activeCursor = { kind: 'placement', placementId: newTip }
          } else {
            nextOnChain.parentId = newId
          }
        }
        createdId = newId
        break
      }

      case 'placement.removeRange': {
        const plan = planRemoveRangeInGraph(nextGraph, op.placementIds, {
          ...(op.respectPinned !== undefined ? { respectPinned: op.respectPinned } : {}),
        })
        if (plan.removablePlacementIds.length === 0) {
          throw new Error(
            plan.skippedPinnedPlacementIds.length === 1
              ? 'Selected placement is pinned and protected from deletion'
              : `All ${plan.skippedPinnedPlacementIds.length} selected placements are pinned and protected from deletion`,
          )
        }
        meta = {
          removedCount: plan.removablePlacementIds.length,
          skippedPinnedCount: plan.skippedPinnedPlacementIds.length,
        }

        const strategy = op.crossBranchStrategy ?? 'branchAndDelete'
        if (plan.crossesBranchPoint && strategy === 'requireConfirm') {
          throw new CrossBranchDeleteConfirmError(plan)
        }

        const placements = op.placementIds.map((pid) => nextGraph.placements[pid]!)
        const first = placements[0]!
        const last = placements[placements.length - 1]!
        const removeSet = new Set(plan.removablePlacementIds)
        const keptInRange = placements.filter((p) => !removeSet.has(p.id))

        if (!plan.crossesBranchPoint || strategy === 'forceDelete') {
          // A contiguous range can contain pinned islands. Resolve each removed
          // placement's surviving parent once, in chain order, before detaching it.
          const parents = new Map<string, string | null>()
          let parent = first.parentId
          for (const p of placements) {
            if (removeSet.has(p.id)) parents.set(p.id, parent)
            else parent = p.id
          }
          const cursor = nextGraph.activeCursor
          const losingCursor = cursor.kind === 'placement' && removeSet.has(cursor.placementId)
          const wholeBranch = losingCursor && cursor.placementId === last.id && !keptInRange.length && !plan.crossesBranchPoint
          let left: Placement | undefined
          let right: Placement | undefined
          for (const p of Object.values(nextGraph.placements)) {
            if (removeSet.has(p.id)) continue
            if (wholeBranch && p.parentId === first.parentId && !p.omitted) {
              if (compareBranchOrder(p, first) > 0) {
                if (!right || compareBranchOrder(p, right) < 0) right = p
              } else if (!left || compareBranchOrder(p, left) > 0) left = p
            }
            if (p.parentId !== null && parents.has(p.parentId)) p.parentId = parents.get(p.parentId)!
          }
          for (const pid of removeSet) delete nextGraph.placements[pid]
          if (losingCursor) {
            const adjacent = right ?? left
            const tip = adjacent ? indexBranchTips(nextGraph).get(adjacent.id)!.id : parents.get(cursor.placementId)
            nextGraph.activeCursor = tip ? { kind: 'placement', placementId: tip } : { kind: 'empty' }
          }

        } else {
          // strategy === 'branchAndDelete':
          // Fork cleanly at first.parentId, clone keptInRange (pinned items), and recursively clone
          // the ENTIRE descendant subtree below last.id (zero-copy nodeId sharing, fresh placement/slot IDs),
          // leaving original branch and all external side branches completely untouched.
          const origChildrenByParent = new Map<string, Placement[]>()
          for (const p of Object.values(nextGraph.placements)) {
            if (p.parentId === null) continue
            const list = origChildrenByParent.get(p.parentId) ?? []
            list.push(p)
            origChildrenByParent.set(p.parentId, list)
          }
          for (const list of origChildrenByParent.values()) {
            list.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
          }
          const origCurId =
            nextGraph.activeCursor.kind === 'placement' ? nextGraph.activeCursor.placementId : undefined

          const clonedIdMap = new Map<string, string>()
          const cloneOnePlacement = (orig: Placement, parentId: string | null): string => {
            const newId = makeId('p')
            nextGraph.placements[newId] = {
              id: newId,
              nodeId: orig.nodeId,
              parentId,
              slotId: allocateSlotId(nextGraph),
              ...(orig.omitted ? { omitted: true } : {}),
              ...(orig.label !== undefined ? { label: orig.label } : {}),
              createdAt: now,
            }
            clonedIdMap.set(orig.id, newId)
            return newId
          }

          let attachParentId: string | null = first.parentId
          for (const kept of keptInRange) {
            attachParentId = cloneOnePlacement(kept, attachParentId)
          }

          // BFS/DFS recursive clone of the entire subtree below last.id
          const queue: Array<{ orig: Placement; newParentId: string | null }> = (
            origChildrenByParent.get(last.id) ?? []
          ).map((ch) => ({ orig: ch, newParentId: attachParentId }))
          while (queue.length > 0) {
            const { orig, newParentId } = queue.shift()!
            const clonedId = cloneOnePlacement(orig, newParentId)
            const children = origChildrenByParent.get(orig.id) ?? []
            for (const ch of children) {
              queue.push({ orig: ch, newParentId: clonedId })
            }
          }

          if (origCurId !== undefined && clonedIdMap.has(origCurId)) {
            const newTipId = clonedIdMap.get(origCurId)!
            nextGraph.activeCursor = { kind: 'placement', placementId: newTipId }
            createdId = newTipId
          } else if (attachParentId !== null) {
            nextGraph.activeCursor = { kind: 'placement', placementId: attachParentId }
            createdId = attachParentId
          } else {
            nextGraph.activeCursor = { kind: 'empty' }
          }
        }
        break
      }

      case 'placement.reorder': {
        if (op.sourcePlacementIds.length === 0) throw new Error('placement.reorder requires sourcePlacementIds')
        const activeChain = getActiveChain(nextGraph)
        const sourceSet = new Set(op.sourcePlacementIds)
        if (op.targetAfterPlacementId !== null && sourceSet.has(op.targetAfterPlacementId)) {
          // No-op when dropping onto itself
          mutated = false
          break
        }
        const sources = op.sourcePlacementIds.map((pid) => {
          const p = nextGraph.placements[pid]
          if (!p) throw new Error(`Placement "${pid}" not found`)
          return p
        })
        // Check if activeChain contains all sources
        const remaining = activeChain.filter((p) => !sourceSet.has(p.id))
        let insertIndex = 0
        if (op.targetAfterPlacementId !== null) {
          const idx = remaining.findIndex((p) => p.id === op.targetAfterPlacementId)
          if (idx < 0) throw new Error(`Target placement "${op.targetAfterPlacementId}" not on active chain`)
          insertIndex = idx + 1
        }
        const reordered: Placement[] = [
          ...remaining.slice(0, insertIndex),
          ...sources,
          ...remaining.slice(insertIndex),
        ]
        // Find earliest diverging index from current activeChain
        let firstDiff = 0
        while (firstDiff < activeChain.length && activeChain[firstDiff]?.id === reordered[firstDiff]?.id) {
          firstDiff += 1
        }
        if (firstDiff === activeChain.length) {
          mutated = false
          break
        }

        const affectedOld = activeChain.slice(firstDiff)
        const affectedNew = reordered.slice(firstDiff)
        const anchorParentId = firstDiff > 0 ? activeChain[firstDiff - 1]!.id : null
        const needsBranch = rangeHasExternalBranches(
          nextGraph,
          affectedOld.map((p) => p.id),
          undefined,
        )

        if (needsBranch) {
          const newTip = clonePlacementChain(nextGraph, affectedNew, anchorParentId, now)
          if (newTip) nextGraph.activeCursor = { kind: 'placement', placementId: newTip }
          createdId = newTip ?? undefined
        } else {
          let prev = anchorParentId
          for (const p of affectedNew) {
            p.parentId = prev
            prev = p.id
          }
          if (prev) nextGraph.activeCursor = { kind: 'placement', placementId: prev }
        }
        break
      }

      case 'placement.paste': {
        if (op.blocks.length === 0) {
          mutated = false
          break
        }

        if (op.targetContainerId || op.containerPath !== undefined) {
          let containerId: string
          if (op.containerPath !== undefined) {
            if (!op.ownerPlacementId) {
              throw new Error('placement.paste with containerPath requires ownerPlacementId')
            }
            const { containerNodePath, stepIndices } = resolveContainerPath(
              nextGraph,
              op.ownerPlacementId,
              op.containerPath,
              'placement.paste',
            )
            const resolvedContainerId = containerNodePath[containerNodePath.length - 1]!
            if (op.targetContainerId !== undefined && op.targetContainerId !== resolvedContainerId) {
              throw new ContextConflictError(
                `placement.paste: targetContainerId "${op.targetContainerId}" does not match containerPath target "${resolvedContainerId}"`,
              )
            }
            const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
              nextGraph,
              op.ownerPlacementId,
              now,
            )
            const cowPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveOwnerId,
              containerNodePath,
              now,
              stepIndices,
            )
            containerId = cowPath[cowPath.length - 1]!
          } else {
            containerId = op.targetContainerId!
            const container = nextGraph.nodes[containerId]
            if (!container || container.kind !== 'container') {
              throw new Error(`Target container "${containerId}" not found`)
            }
            if (op.ownerPlacementId) {
              if (!nextGraph.placements[op.ownerPlacementId]) {
                throw new ContextConflictError(`Owner placement "${op.ownerPlacementId}" not found or stale`)
              }
              const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
                nextGraph,
                op.ownerPlacementId,
                now,
              )
              const ownerP = nextGraph.placements[effectiveOwnerId]!
              const unique = findUniqueContainerNodePath(nextGraph, ownerP.nodeId, containerId)
              if (unique === 'ambiguous') {
                throw new ContextConflictError(
                  `placement.paste: target container "${containerId}" appears multiple times under owner placement "${op.ownerPlacementId}"; provide explicit containerPath`,
                )
              }
              if (!unique) {
                throw new ContextConflictError(
                  `Target container "${containerId}" is not under owner placement "${op.ownerPlacementId}"`,
                )
              }
              const cowPath = cowAlongOwnerPath(
                nextGraph,
                nextBodies,
                ownerP.id,
                unique.nodePath,
                now,
                unique.stepIndices,
              )
              containerId = cowPath[cowPath.length - 1]!
            } else if (countPlacementRefs(nextGraph, containerId) > 1) {
              throw new ContextConflictError(
                `Target container "${containerId}" is shared; provide ownerPlacementId for CoW isolation`,
              )
            }
          }
          assertWritableNode(nextGraph, containerId)
          const newNodeIds = createNodesFromSerialized(nextGraph, nextBodies, op.blocks, now)
          const targetContainer = nextGraph.nodes[containerId]!
          const existing = [...(targetContainer.children ?? [])]
          const existingSlots = [...ensureContainerChildSlotIds(nextGraph, targetContainer)]
          const idx = Math.max(0, Math.min(existing.length, op.targetIndex ?? existing.length))
          const newSlotIds = newNodeIds.map(() => allocateSlotId(nextGraph))
          existing.splice(idx, 0, ...newNodeIds)
          existingSlots.splice(idx, 0, ...newSlotIds)
          setContainerChildrenWithSlots(targetContainer, existing, existingSlots)
          delete targetContainer.autoGroup
          targetContainer.updatedAt = now
          createdId = newNodeIds[0]
          break
        }

        const newNodeIds = createNodesFromSerialized(nextGraph, nextBodies, op.blocks, now)

        const afterId = op.afterPlacementId ?? null
        if (afterId !== null && !nextGraph.placements[afterId]) {
          throw new Error(`Placement "${afterId}" not found`)
        }
        const activeChain = getActiveChain(nextGraph)
        const afterIdx = afterId === null ? -1 : activeChain.findIndex((p) => p.id === afterId)
        const tailAfter = afterIdx >= 0 || afterId === null ? activeChain.slice(afterIdx + 1) : []

        let prev: string | null = afterId
        const insertedIds: string[] = []
        for (const nid of newNodeIds) {
          const pid = makeId('p')
          nextGraph.placements[pid] = {
            id: pid,
            nodeId: nid,
            parentId: prev,
            slotId: allocateSlotId(nextGraph),
            createdAt: now,
          }
          insertedIds.push(pid)
          prev = pid
        }

        if (tailAfter.length === 0) {
          if (prev) nextGraph.activeCursor = { kind: 'placement', placementId: prev }
        } else {
          const existingChildren = directChildrenOf(nextGraph, afterId).filter((p) => p.id !== insertedIds[0])
          if (existingChildren.length > 1) {
            const newTip = clonePlacementChain(nextGraph, tailAfter, prev, now) ?? prev
            if (newTip) nextGraph.activeCursor = { kind: 'placement', placementId: newTip }
          } else {
            tailAfter[0]!.parentId = prev
          }
        }
        createdId = insertedIds[0]
        break
      }

      case 'group.compress': {
        const title = op.summaryTitle.trim() || 'Compressed context'
        if ('ownerPlacementId' in op) {
          const { containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph, op.ownerPlacementId, op.containerPath, 'group.compress',
          )
          const parent = nextGraph.nodes[containerNodePath.at(-1)!]!
          const start = op.childSteps[0]?.index
          if (nextGraph.placements[op.ownerPlacementId]!.omitted) {
            throw new ContextConflictError('Cannot compress omitted placements; restore them first')
          }
          if (start === undefined || op.childSteps.some((step, i) =>
            step.index !== start + i || parent.children?.[step.index] !== step.expectedNodeId)) {
            throw new ContextConflictError('group.compress requires a contiguous current child selection')
          }
          assertWritableNode(nextGraph, parent.id)
          const protectedSlots = new Set([parent.compression?.summarySlotId, ...parent.compression?.frozenSlotIds ?? []])
          if (op.childSteps.some((step) => protectedSlots.has(parent.childSlotIds?.[step.index]))) {
            throw new ContextConflictError('Cannot compress a frozen member or compression summary in place')
          }
          const frozen = op.childSteps.map((step) => !retainForCompression(nextGraph, step.expectedNodeId))
          const impact = planCompressionInGraph(nextGraph, [op.ownerPlacementId]).branchImpact
          const fork = compressionNeedsBranch(impact, op.crossBranchStrategy)
          const owner = fork
            ? ensureIsolatedPlacementOnActiveChain(nextGraph, op.ownerPlacementId, now).placementId
            : op.ownerPlacementId
          const path = cowAlongOwnerPath(nextGraph, nextBodies, owner, containerNodePath, now, stepIndices)
          const cowParent = nextGraph.nodes[path.at(-1)!]!
          const children = [...cowParent.children!]
          const slots = [...ensureContainerChildSlotIds(nextGraph, cowParent)]
          const group = createCompressionGroup(nextGraph, nextBodies,
            children.slice(start, start + frozen.length), slots.slice(start, start + frozen.length),
            frozen, this.pinNewCompressionGroup(), title, op.summaryText, now)
          const groupSlot = allocateSlotId(nextGraph)
          children.splice(start, frozen.length, group)
          slots.splice(start, frozen.length, groupSlot)
          setContainerChildrenWithSlots(cowParent, children, slots)
          cowParent.updatedAt = now
          for (const id of path) recomputeAutoGroupStats(nextGraph, nextBodies, nextGraph.nodes[id]!)
          createdId = group
          meta = {
            groupPlacementId: owner,
            groupChildSlotPath: [...childSlotsAlongPath(nextGraph, path, stepIndices), groupSlot],
            frozenCount: frozen.filter(Boolean).length,
          }
          break
        }

        const plan = planCompressionInGraph(nextGraph, op.placementIds)
        const activeIds = new Set(getActiveChain(nextGraph).map((placement) => placement.id))
        if (op.placementIds.some((id) => !activeIds.has(id))) {
          throw new ContextConflictError('Compression selection must be on the active branch')
        }
        const fork = compressionNeedsBranch(plan.branchImpact, op.crossBranchStrategy)
        const selected = op.placementIds.map((id) => nextGraph.placements[id]!)
        if (selected.some((placement) => placement.omitted)) {
          throw new ContextConflictError('Cannot compress omitted placements; restore them first')
        }
        const frozen = new Set(plan.frozenPlacementIds)
        const group = createCompressionGroup(nextGraph, nextBodies,
          selected.map((placement) => placement.nodeId),
          selected.map((placement) => (!fork && placement.slotId) || allocateSlotId(nextGraph)),
          selected.map((placement) => frozen.has(placement.id)), this.pinNewCompressionGroup(), title, op.summaryText, now)
        createdId = makeId('p')
        const placementRemap = replaceCompressionPlacements(nextGraph, selected, [{
          id: createdId, nodeId: group, parentId: null, slotId: allocateSlotId(nextGraph), createdAt: now,
        }], fork, now)
        meta = {
          groupPlacementId: createdId,
          groupChildSlotPath: [],
          frozenCount: plan.frozenCount,
          ...(placementRemap ? { placementRemap } : {}),
        }
        break
      }

      case 'group.decompress': {
        const steps: ChildStepRef[] = []
        const placement = nextGraph.placements[op.placementId]
        if (!placement || placement.omitted) throw new ContextConflictError('Compression group placement is unavailable')
        let target = nextGraph.nodes[placement.nodeId]!
        for (const slot of op.childSlotPath ?? []) {
          const index = target.childSlotIds?.indexOf(slot) ?? -1
          const child = target.children?.[index]
          if (!child) throw new ContextConflictError(`Compression group path has stale slot "${slot}"`)
          steps.push({ index, expectedNodeId: child })
          target = nextGraph.nodes[child]!
        }
        if (!target.compression) throw new ContextConflictError(`Node "${target.id}" is not a compression group`)
        assertWritableNode(nextGraph, target.id)
        const resolved = resolveContainerPath(nextGraph, placement.id, steps, 'group.decompress')
        const impact = planCompressionInGraph(nextGraph, [placement.id]).branchImpact
        const fork = compressionNeedsBranch(impact, op.crossBranchStrategy)
        const originalSummaryIndex = target.childSlotIds!.indexOf(target.compression.summarySlotId)
        const restoredCount = target.compression.frozenSlotIds.length
        if (op.dissolve && steps.length === 0) {
          const carry = !fork && countPlacementRefs(nextGraph, target.id) === 1
          const replacements = target.children!.flatMap((id, i): Placement[] => i === originalSummaryIndex ? [] : [{
            id: makeId('p'),
            nodeId: target.compression!.frozenSlotIds.includes(target.childSlotIds![i]!) && !carry
              ? snapshotCompressionMember(nextGraph, nextBodies, id, now) : id,
            slotId: carry ? target.childSlotIds![i]! : allocateSlotId(nextGraph),
            parentId: null,
            createdAt: now,
          }])
          const placementRemap = replaceCompressionPlacements(nextGraph, [placement], replacements, fork, now)
          if (carry) {
            delete target.compression
            detachDissolvedContainerSlots(nextGraph, target.id)
          }
          createdId = replacements[0]?.id
          meta = {
            restoredCount,
            dissolvedGroup: true,
            ...(placementRemap ? { placementRemap } : {}),
          }
          break
        }
        const owner = fork
          ? ensureIsolatedPlacementOnActiveChain(nextGraph, placement.id, now).placementId
          : placement.id
        const path = cowAlongOwnerPath(nextGraph, nextBodies, owner, resolved.containerNodePath, now, resolved.stepIndices)
        const group = nextGraph.nodes[path.at(-1)!]!
        const slots = [...group.childSlotIds!]
        const children = [...group.children!]
        const summaryIndex = slots.indexOf(group.compression!.summarySlotId)
        const frozenSlots = new Set(group.compression!.frozenSlotIds)
        children.splice(summaryIndex, 1)
        slots.splice(summaryIndex, 1)
        delete group.compression
        const restoredIndices = slots.flatMap((slot, i) => frozenSlots.has(slot) ? [i] : [])
        restoreFrozenChildren(nextGraph, nextBodies, children, restoredIndices, now)
        setContainerChildrenWithSlots(group, children, slots)
        group.updatedAt = now
        if (op.dissolve) {
          const parent = nextGraph.nodes[path.at(-2)!]!
          const index = resolved.stepIndices.at(-1)!
          const parentChildren = [...parent.children!]
          const parentSlots = [...parent.childSlotIds!]
          parentChildren.splice(index, 1, ...children)
          parentSlots.splice(index, 1, ...slots)
          setContainerChildrenWithSlots(parent, parentChildren, parentSlots)
          parent.updatedAt = now
          detachDissolvedContainerSlots(nextGraph, group.id)
        }
        for (const id of path) {
          const node = nextGraph.nodes[id]
          if (node) recomputeAutoGroupStats(nextGraph, nextBodies, node)
        }
        createdId = owner
        meta = { groupPlacementId: owner, restoredCount, dissolvedGroup: Boolean(op.dissolve),
          ...(!op.dissolve ? { groupChildSlotPath: childSlotsAlongPath(nextGraph, path, resolved.stepIndices) } : {}),
        }
        break
      }

      case 'group.create': {
        if ('ownerPlacementId' in op) {
          if (!Array.isArray(op.containerPath)) {
            throw new Error('group.create with ownerPlacementId requires containerPath')
          }
          if (!Array.isArray(op.childSteps) || op.childSteps.length === 0) {
            throw new Error('group.create with ownerPlacementId requires non-empty childSteps')
          }
          const { containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph,
            op.ownerPlacementId,
            op.containerPath,
            'group.create',
          )
          const parentContainerId = containerNodePath[containerNodePath.length - 1]!
          const parentChildren = nextGraph.nodes[parentContainerId]!.children ?? []
          for (let i = 0; i < op.childSteps.length; i += 1) {
            const step = op.childSteps[i]!
            if (!Number.isInteger(step.index) || step.index < 0 || step.index >= parentChildren.length) {
              throw new ContextConflictError(
                `group.create: invalid child index ${step.index} in container "${parentContainerId}" (length ${parentChildren.length})`,
              )
            }
            if (i > 0 && step.index !== op.childSteps[i - 1]!.index + 1) {
              throw new Error('group.create childSteps must be strictly contiguous and increasing')
            }
            const actualNodeId = parentChildren[step.index]!
            if (actualNodeId !== step.expectedNodeId) {
              throw new ContextConflictError(
                `group.create: child at index ${step.index} in container "${parentContainerId}" is "${actualNodeId}", expected "${step.expectedNodeId}"`,
              )
            }
          }

          // Anti-nesting rule: selecting a single existing sub-container returns it as-is
          if (
            op.childSteps.length === 1
            && nextGraph.nodes[op.childSteps[0]!.expectedNodeId]?.kind === 'container'
          ) {
            createdId = op.childSteps[0]!.expectedNodeId
            mutated = false
            break
          }

          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            op.ownerPlacementId,
            now,
          )
          const cowContainerPath = cowAlongOwnerPath(
            nextGraph,
            nextBodies,
            effectiveOwnerId,
            containerNodePath,
            now,
            stepIndices,
          )
          const cowParent = nextGraph.nodes[cowContainerPath[cowContainerPath.length - 1]!]!
          const startIdx = op.childSteps[0]!.index
          const nextChildren = [...(cowParent.children ?? [])]
          const nextParentSlots = [...ensureContainerChildSlotIds(nextGraph, cowParent)]
          const carriedChildSlots = nextParentSlots.slice(startIdx, startIdx + op.childSteps.length)
          const childNodeIds = op.childSteps.map((s) => s.expectedNodeId)
          const subContainerId = createNodeDraft(
            nextGraph,
            nextBodies,
            {
              kind: 'container',
              title: op.title.trim() || `Group (${childNodeIds.length})`,
              children: childNodeIds,
              childSlotIds: carriedChildSlots,
            },
            now,
          )
          const subContainerEdgeSlotId = allocateSlotId(nextGraph)
          nextChildren.splice(startIdx, op.childSteps.length, subContainerId)
          nextParentSlots.splice(startIdx, op.childSteps.length, subContainerEdgeSlotId)
          setContainerChildrenWithSlots(cowParent, nextChildren, nextParentSlots)
          cowParent.updatedAt = now

          for (const cid of cowContainerPath) {
            const cNode = nextGraph.nodes[cid]
            if (cNode?.autoGroup) {
              recomputeAutoGroupStats(nextGraph, nextBodies, cNode)
            }
          }
          createdId = subContainerId
          break
        }

        if (op.placementIds.length === 0) throw new Error('group.create requires placementIds')
        const placements: Placement[] = []
        for (let i = 0; i < op.placementIds.length; i += 1) {
          const pid = op.placementIds[i]!
          const p = nextGraph.placements[pid]
          if (!p) throw new Error(`Placement "${pid}" not found`)
          if (i > 0 && p.parentId !== op.placementIds[i - 1]) {
            throw new Error('group.create placementIds must form a contiguous chain')
          }
          placements.push(p)
        }

        // Anti-nesting rule: selecting a single existing container selects it as-is without wrapping
        if (placements.length === 1 && nextGraph.nodes[placements[0]!.nodeId]?.kind === 'container') {
          createdId = placements[0]!.id
          mutated = false
          break
        }

        const first = placements[0]!
        const last = placements[placements.length - 1]!
        const activeChain = getActiveChain(nextGraph)
        let targetChain = activeChain
        let moveActiveCursorOnBranch = true
        let lastIdx = activeChain.findIndex((p) => p.id === last.id)
        if (lastIdx < 0 && op.branchTipPlacementId && nextGraph.placements[op.branchTipPlacementId]) {
          const tipChain: Placement[] = []
          let cur: Placement | undefined = nextGraph.placements[op.branchTipPlacementId]
          while (cur) {
            tipChain.push(cur)
            cur = cur.parentId === null ? undefined : nextGraph.placements[cur.parentId]
          }
          tipChain.reverse()
          const tipLastIdx = tipChain.findIndex((p) => p.id === last.id)
          if (tipLastIdx >= 0) {
            targetChain = tipChain
            lastIdx = tipLastIdx
            moveActiveCursorOnBranch = false
          }
        }
        const tailAfter = lastIdx >= 0 ? targetChain.slice(lastIdx + 1) : []
        const activeNextId = tailAfter[0]?.id

        const needsBranch = rangeHasExternalBranches(
          nextGraph,
          placements.map((p) => p.id),
          activeNextId,
        )
        if (op.inPlaceOnly && needsBranch) {
          throw new ContextConflictError('Cannot solidify group in place: range contains external branches')
        }

        // Ensure duplicate nodeIds inside one container are cloned so container.children stays unique.
        // Preserve each grouped placement's permanent slotId when grouping in place (needsBranch === false);
        // allocate fresh slotIds when branching so the untouched original branch keeps its original slotIds.
        const childNodeIds: string[] = []
        const childSlotIds: string[] = []
        const seenChild = new Set<string>()
        for (const p of placements) {
          let nid = p.nodeId
          if (seenChild.has(nid)) {
            nid = cloneNodeDraft(nextGraph, nextBodies, nid, now)
          }
          seenChild.add(nid)
          childNodeIds.push(nid)
          childSlotIds.push(!needsBranch && p.slotId ? p.slotId : allocateSlotId(nextGraph))
        }

        const containerNodeId = createNodeDraft(
          nextGraph,
          nextBodies,
          {
            kind: 'container',
            title: op.title.trim() || `Group (${childNodeIds.length})`,
            children: childNodeIds,
            childSlotIds,
            ...(op.autoGroup !== undefined ? { autoGroup: op.autoGroup } : {}),
          },
          now,
        )
        const groupPlacementId = makeId('p')
        nextGraph.placements[groupPlacementId] = {
          id: groupPlacementId,
          nodeId: containerNodeId,
          parentId: first.parentId,
          slotId: allocateSlotId(nextGraph),
          createdAt: now,
        }

        if (needsBranch) {
          // Linearize onto a new branch starting at first.parentId so existing branches stay intact
          const newTip = clonePlacementChain(nextGraph, tailAfter, groupPlacementId, now) ?? groupPlacementId
          if (moveActiveCursorOnBranch) {
            nextGraph.activeCursor = { kind: 'placement', placementId: newTip }
          }
        } else {
          for (const ch of directChildrenOf(nextGraph, last.id)) {
            if (ch.id !== groupPlacementId) ch.parentId = groupPlacementId
          }
          for (const p of placements) {
            delete nextGraph.placements[p.id]
          }
          const activeCurId =
            nextGraph.activeCursor.kind === 'placement' ? nextGraph.activeCursor.placementId : undefined
          if (activeCurId !== undefined && placements.some((p) => p.id === activeCurId)) {
            nextGraph.activeCursor = { kind: 'placement', placementId: groupPlacementId }
          }
        }
        createdId = groupPlacementId
        break
      }

      case 'group.removeChild': {
        if (!Array.isArray(op.path) || op.path.length === 0) {
          throw new Error('group.removeChild requires non-empty path')
        }
        const ownerPlacement = nextGraph.placements[op.ownerPlacementId]
        if (!ownerPlacement) {
          throw new ContextConflictError(`Owner placement "${op.ownerPlacementId}" not found or stale`)
        }
        const activeChain = getActiveChain(nextGraph)
        if (!activeChain.some((p) => p.id === op.ownerPlacementId)) {
          throw new ContextConflictError(`Owner placement "${op.ownerPlacementId}" is not on the active chain`)
        }
        const rootNode = nextGraph.nodes[ownerPlacement.nodeId]
        if (!rootNode || rootNode.kind !== 'container') {
          throw new ContextConflictError(`Owner placement "${op.ownerPlacementId}" is not a container`)
        }

        let curContainerId = rootNode.id
        const containerNodePath: string[] = [curContainerId]
        for (let i = 0; i < op.path.length; i += 1) {
          const step = op.path[i]!
          const curContainer = nextGraph.nodes[curContainerId]
          if (!curContainer || curContainer.kind !== 'container') {
            throw new ContextConflictError(`Node "${curContainerId}" at path depth ${i} is not a container`)
          }
          const children = curContainer.children ?? []
          if (!Number.isInteger(step.index) || step.index < 0 || step.index >= children.length) {
            throw new ContextConflictError(
              `Invalid child index ${step.index} in container "${curContainerId}" (length ${children.length})`,
            )
          }
          const actualNodeId = children[step.index]!
          if (actualNodeId !== step.expectedNodeId) {
            throw new ContextConflictError(
              `Child at index ${step.index} in container "${curContainerId}" is "${actualNodeId}", expected "${step.expectedNodeId}"`,
            )
          }
          if (i < op.path.length - 1) {
            curContainerId = actualNodeId
            containerNodePath.push(curContainerId)
          }
        }

        const targetStep = op.path[op.path.length - 1]!
        const targetNodeId = targetStep.expectedNodeId
        assertWritableNode(nextGraph, targetNodeId)
        const targetIndex = targetStep.index
        const respectPinned = op.respectPinned ?? true
        if (respectPinned && hasPinnedRecursive(nextGraph, targetNodeId)) {
          throw new Error(`Child node "${targetNodeId}" is pinned and protected from deletion`)
        }

        const willDissolveRoot =
          containerNodePath.every((cid) => (nextGraph.nodes[cid]?.children?.length ?? 0) === 1)
          && (!respectPinned || containerNodePath.every((cid) => !nextGraph.nodes[cid]?.pinned))

        if (willDissolveRoot) {
          const newChain = activeChain.filter((p) => p.id !== op.ownerPlacementId)
          rewriteActiveChain(nextGraph, activeChain, newChain, now)
          meta = {
            removedCount: 1,
            skippedPinnedCount: 0,
            dissolvedGroup: true,
          }
          break
        }

        const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
          nextGraph,
          op.ownerPlacementId,
          now,
        )
        const cowContainerPath = cowAlongOwnerPath(
          nextGraph,
          nextBodies,
          effectiveOwnerId,
          containerNodePath,
          now,
          op.path.slice(0, -1).map((s) => s.index),
        )
        const immediateParent = nextGraph.nodes[cowContainerPath[cowContainerPath.length - 1]!]!
        const updatedChildren = [...(immediateParent.children ?? [])]
        const updatedSlots = [...ensureContainerChildSlotIds(nextGraph, immediateParent)]
        updatedChildren.splice(targetIndex, 1)
        updatedSlots.splice(targetIndex, 1)
        setContainerChildrenWithSlots(immediateParent, updatedChildren, updatedSlots)
        immediateParent.updatedAt = now

        dissolveEmptyIntermediateAndRecomputeAutoGroups(
          nextGraph,
          nextBodies,
          cowContainerPath,
          op.path.slice(0, -1).map((s) => s.index),
          now,
          respectPinned,
        )

        createdId = effectiveOwnerId
        meta = {
          removedCount: 1,
          skippedPinnedCount: 0,
          dissolvedGroup: false,
        }
        break
      }

      case 'group.removeChildren': {
        if (!Array.isArray(op.containerPath)) {
          throw new Error('group.removeChildren requires containerPath')
        }
        if (!Array.isArray(op.childSteps) || op.childSteps.length === 0) {
          throw new Error('group.removeChildren requires non-empty childSteps')
        }
        const { activeChain, containerNodePath, stepIndices } = resolveContainerPath(
          nextGraph,
          op.ownerPlacementId,
          op.containerPath,
          'group.removeChildren',
        )
        const parentContainerId = containerNodePath[containerNodePath.length - 1]!
        const parentChildren = nextGraph.nodes[parentContainerId]!.children ?? []
        const seenIndices = new Set<number>()
        const validatedSteps: ChildStepRef[] = []
        for (const step of op.childSteps) {
          if (!Number.isInteger(step.index) || step.index < 0 || step.index >= parentChildren.length) {
            throw new ContextConflictError(
              `group.removeChildren: invalid child index ${step.index} in container "${parentContainerId}" (length ${parentChildren.length})`,
            )
          }
          if (seenIndices.has(step.index)) {
            throw new Error(`group.removeChildren: duplicate child index ${step.index}`)
          }
          const actualNodeId = parentChildren[step.index]!
          if (actualNodeId !== step.expectedNodeId) {
            throw new ContextConflictError(
              `group.removeChildren: child at index ${step.index} in container "${parentContainerId}" is "${actualNodeId}", expected "${step.expectedNodeId}"`,
            )
          }
          assertWritableNode(nextGraph, actualNodeId)
          seenIndices.add(step.index)
          validatedSteps.push(step)
        }

        const respectPinned = op.respectPinned ?? true
        const toRemoveIndices = new Set<number>()
        let skippedPinnedCount = 0
        for (const step of validatedSteps) {
          if (respectPinned && hasPinnedRecursive(nextGraph, step.expectedNodeId)) {
            skippedPinnedCount += 1
          } else {
            toRemoveIndices.add(step.index)
          }
        }
        if (toRemoveIndices.size === 0) {
          throw new Error(
            skippedPinnedCount === 1
              ? 'Selected child node is pinned and protected from deletion'
              : `All ${skippedPinnedCount} selected child nodes are pinned and protected from deletion`,
          )
        }

        const willDissolveRoot =
          parentChildren.length - toRemoveIndices.size === 0
          && containerNodePath.slice(0, -1).every((cid) => (nextGraph.nodes[cid]?.children?.length ?? 0) === 1)
          && (!respectPinned || containerNodePath.every((cid) => !nextGraph.nodes[cid]?.pinned))

        if (willDissolveRoot) {
          const newChain = activeChain.filter((p) => p.id !== op.ownerPlacementId)
          rewriteActiveChain(nextGraph, activeChain, newChain, now)
          meta = {
            removedCount: toRemoveIndices.size,
            skippedPinnedCount,
            dissolvedGroup: true,
          }
          break
        }

        const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
          nextGraph,
          op.ownerPlacementId,
          now,
        )
        const cowContainerPath = cowAlongOwnerPath(
          nextGraph,
          nextBodies,
          effectiveOwnerId,
          containerNodePath,
          now,
          stepIndices,
        )
        const immediateParent = nextGraph.nodes[cowContainerPath[cowContainerPath.length - 1]!]!
        const prevChildren = immediateParent.children ?? []
        const prevSlots = ensureContainerChildSlotIds(nextGraph, immediateParent)
        const nextChildren = prevChildren.filter((_, idx) => !toRemoveIndices.has(idx))
        const nextSlots = prevSlots.filter((_, idx) => !toRemoveIndices.has(idx))
        setContainerChildrenWithSlots(immediateParent, nextChildren, nextSlots)
        immediateParent.updatedAt = now

        dissolveEmptyIntermediateAndRecomputeAutoGroups(
          nextGraph,
          nextBodies,
          cowContainerPath,
          stepIndices,
          now,
          respectPinned,
        )

        createdId = effectiveOwnerId
        meta = {
          removedCount: toRemoveIndices.size,
          skippedPinnedCount,
          dissolvedGroup: false,
        }
        break
      }

      case 'group.ungroup': {
        if ('ownerPlacementId' in op) {
          if (!Array.isArray(op.path) || op.path.length === 0) {
            throw new Error('group.ungroup with ownerPlacementId requires non-empty path')
          }
          const parentPath = op.path.slice(0, -1)
          const targetStep = op.path[op.path.length - 1]!
          const { activeChain, containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph,
            op.ownerPlacementId,
            parentPath,
            'group.ungroup',
          )
          const parentContainerId = containerNodePath[containerNodePath.length - 1]!
          const parentChildren = nextGraph.nodes[parentContainerId]!.children ?? []
          if (!Number.isInteger(targetStep.index) || targetStep.index < 0 || targetStep.index >= parentChildren.length) {
            throw new ContextConflictError(
              `group.ungroup: invalid child index ${targetStep.index} in container "${parentContainerId}" (length ${parentChildren.length})`,
            )
          }
          const actualNodeId = parentChildren[targetStep.index]!
          if (actualNodeId !== targetStep.expectedNodeId) {
            throw new ContextConflictError(
              `group.ungroup: child at index ${targetStep.index} in container "${parentContainerId}" is "${actualNodeId}", expected "${targetStep.expectedNodeId}"`,
            )
          }
          const targetNode = nextGraph.nodes[actualNodeId]
          if (!targetNode || targetNode.kind !== 'container') {
            throw new ContextConflictError(
              `group.ungroup: child "${actualNodeId}" at index ${targetStep.index} is not a container`,
            )
          }
          assertWritableNode(nextGraph, targetNode.id)
          if (targetNode.compression) throw new ContextConflictError('Decompress the group before dissolving it')
          const grandChildren = [...(targetNode.children ?? [])]

          const willDissolveRoot =
            grandChildren.length === 0
            && parentChildren.length === 1
            && containerNodePath.slice(0, -1).every((cid) => (nextGraph.nodes[cid]?.children?.length ?? 0) === 1)

          if (willDissolveRoot) {
            const newChain = activeChain.filter((p) => p.id !== op.ownerPlacementId)
            rewriteActiveChain(nextGraph, activeChain, newChain, now)
            meta = { dissolvedGroup: true }
            break
          }

          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            op.ownerPlacementId,
            now,
          )
          const cowParentPath = cowAlongOwnerPath(
            nextGraph,
            nextBodies,
            effectiveOwnerId,
            containerNodePath,
            now,
            stepIndices,
          )
          const cowParent = nextGraph.nodes[cowParentPath[cowParentPath.length - 1]!]!
          const nextChildren = [...(cowParent.children ?? [])]
          const nextSlots = [...ensureContainerChildSlotIds(nextGraph, cowParent)]
          const targetContainerAfterCow = nextGraph.nodes[nextChildren[targetStep.index]!]!
          const exclusiveSubContainer = countPlacementRefs(nextGraph, targetContainerAfterCow.id) === 1
          const existingGrandSlots = exclusiveSubContainer
            ? [...ensureContainerChildSlotIds(nextGraph, targetContainerAfterCow)]
            : undefined
          const carriedGrandSlots =
            existingGrandSlots && existingGrandSlots.length === grandChildren.length
              ? existingGrandSlots
              : grandChildren.map(() => allocateSlotId(nextGraph))
          nextChildren.splice(targetStep.index, 1, ...grandChildren)
          nextSlots.splice(targetStep.index, 1, ...carriedGrandSlots)
          setContainerChildrenWithSlots(cowParent, nextChildren, nextSlots)
          cowParent.updatedAt = now
          if (exclusiveSubContainer) {
            detachDissolvedContainerSlots(nextGraph, targetContainerAfterCow.id)
          }

          dissolveEmptyIntermediateAndRecomputeAutoGroups(
            nextGraph,
            nextBodies,
            cowParentPath,
            stepIndices,
            now,
          )
          createdId = effectiveOwnerId
          meta = { dissolvedGroup: false }
          break
        }

        const groupPlacement = nextGraph.placements[op.placementId]
        if (!groupPlacement) throw new Error(`Placement "${op.placementId}" not found`)
        const containerNode = nextGraph.nodes[groupPlacement.nodeId]
        if (!containerNode || containerNode.kind !== 'container') {
          throw new Error(`Placement "${op.placementId}" is not a container group`)
        }
        assertWritableNode(nextGraph, containerNode.id)
        if (containerNode.compression) throw new ContextConflictError('Decompress the group before dissolving it')
        const childNodeIds = containerNode.children ?? []
        const activeChain = getActiveChain(nextGraph)
        const groupIdx = activeChain.findIndex((p) => p.id === groupPlacement.id)
        const tailAfter = groupIdx >= 0 ? activeChain.slice(groupIdx + 1) : []
        const activeNextId = tailAfter[0]?.id
        const needsBranch = rangeHasExternalBranches(nextGraph, [groupPlacement.id], activeNextId)
        const canCarryChildSlots = !needsBranch && countPlacementRefs(nextGraph, containerNode.id) === 1
        const existingChildSlots = canCarryChildSlots ? [...ensureContainerChildSlotIds(nextGraph, containerNode)] : undefined

        let prev: string | null = groupPlacement.parentId
        let firstCreated: string | undefined
        for (let i = 0; i < childNodeIds.length; i += 1) {
          const nid = childNodeIds[i]!
          const pid = makeId('p')
          const carriedSlot = existingChildSlots?.[i]
          nextGraph.placements[pid] = {
            id: pid,
            nodeId: nid,
            parentId: prev,
            slotId: carriedSlot ?? allocateSlotId(nextGraph),
            createdAt: now,
          }
          if (!firstCreated) firstCreated = pid
          prev = pid
        }

        if (needsBranch) {
          const newTip = clonePlacementChain(nextGraph, tailAfter, prev, now) ?? prev
          if (newTip) nextGraph.activeCursor = { kind: 'placement', placementId: newTip }
          else nextGraph.activeCursor = { kind: 'empty' }
        } else {
          for (const ch of directChildrenOf(nextGraph, groupPlacement.id)) {
            ch.parentId = prev
          }
          delete nextGraph.placements[groupPlacement.id]
          if (canCarryChildSlots) {
            detachDissolvedContainerSlots(nextGraph, containerNode.id)
          }
          if (
            nextGraph.activeCursor.kind === 'placement'
            && nextGraph.activeCursor.placementId === groupPlacement.id
          ) {
            if (prev) nextGraph.activeCursor = { kind: 'placement', placementId: prev }
            else nextGraph.activeCursor = { kind: 'empty' }
          }
          if (childNodeIds.length > 0 && prev && prev !== groupPlacement.id) {
            meta = {
              ...(meta ?? {}),
              placementRemap: { [groupPlacement.id]: prev },
            }
          }
        }
        createdId = firstCreated
        break
      }

      case 'group.setChildren': {
        const origContainerId = op.containerNodeId
        assertWritableNode(nextGraph, origContainerId)
        const frozen = frozenNodeIds(nextGraph)
        const previousChildren = nextGraph.nodes[origContainerId]?.children ?? []
        for (const child of new Set(op.children)) {
          if (frozen.has(child) && op.children.filter((id) => id === child).length >
              previousChildren.filter((id) => id === child).length) {
            throw new ContextConflictError(`Node "${child}" is frozen; decompress its group first`)
          }
        }
        let containerId = origContainerId
        const existing = nextGraph.nodes[containerId]
        if (!existing || existing.kind !== 'container') {
          throw new Error(`Container node "${containerId}" not found`)
        }
        const origPrevChildren = [...(existing.children ?? [])]
        const origPrevSlots = [...ensureContainerChildSlotIds(nextGraph, existing)]
        const nextChildren = [...op.children]
        if (op.childSlotIds !== undefined) {
          validateExplicitSlotIdsAgainstOwner(
            origPrevChildren,
            origPrevSlots,
            nextChildren,
            op.childSlotIds,
            `container "${origContainerId}"`,
          )
        }
        if (op.containerPath !== undefined) {
          if (!op.ownerPlacementId) {
            throw new Error('group.setChildren with containerPath requires ownerPlacementId')
          }
          const { containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph,
            op.ownerPlacementId,
            op.containerPath,
            'group.setChildren',
          )
          const resolvedContainerId = containerNodePath[containerNodePath.length - 1]!
          if (resolvedContainerId !== containerId) {
            throw new ContextConflictError(
              `group.setChildren: containerNodeId "${containerId}" does not match containerPath target "${resolvedContainerId}"`,
            )
          }
          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            op.ownerPlacementId,
            now,
          )
          const cowPath = cowAlongOwnerPath(
            nextGraph,
            nextBodies,
            effectiveOwnerId,
            containerNodePath,
            now,
            stepIndices,
          )
          containerId = cowPath[cowPath.length - 1]!
        } else if (op.ownerPlacementId) {
          if (!nextGraph.placements[op.ownerPlacementId]) {
            throw new ContextConflictError(`Owner placement "${op.ownerPlacementId}" not found or stale`)
          }
          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            op.ownerPlacementId,
            now,
          )
          const ownerP = nextGraph.placements[effectiveOwnerId]!
          const unique = findUniqueContainerNodePath(nextGraph, ownerP.nodeId, containerId)
          if (unique === 'ambiguous') {
            throw new ContextConflictError(
              `group.setChildren: container "${containerId}" appears multiple times under owner placement "${op.ownerPlacementId}"; provide explicit containerPath`,
            )
          }
          if (!unique) {
            throw new ContextConflictError(
              `Container "${containerId}" is not under owner placement "${op.ownerPlacementId}"`,
            )
          }
          const cowPath = cowAlongOwnerPath(
            nextGraph,
            nextBodies,
            ownerP.id,
            unique.nodePath,
            now,
            unique.stepIndices,
          )
          containerId = cowPath[cowPath.length - 1]!
        } else if (countPlacementRefs(nextGraph, containerId) > 1) {
          throw new ContextConflictError(
            `Container "${containerId}" is shared; provide ownerPlacementId for CoW isolation`,
          )
        }
        const target = nextGraph.nodes[containerId]!
        const cowCloned = containerId !== origContainerId
        const nextSlots = cowCloned
          ? nextChildren.map(() => allocateSlotId(nextGraph))
          : (resolveReplacedSlotIds(
              nextGraph,
              origPrevChildren,
              origPrevSlots,
              nextChildren,
              op.childSlotIds,
              `container "${containerId}"`,
            ) ?? [])
        setContainerChildrenWithSlots(target, nextChildren, nextSlots)
        delete target.autoGroup
        target.updatedAt = now
        createdId = containerId
        break
      }

      case 'group.commitDraft': {
        if ('ownerPlacementId' in op) {
          if (op.draft.kind !== 'container') {
            throw new Error('group.commitDraft with ownerPlacementId requires a container draft')
          }
          const edited = editNestedPlacementDraft(
            nextGraph, nextBodies, op.ownerPlacementId, op.path, op.mode, op.branchLabel, now,
            (nodeId) => materializeDraftTreeNode(
              nextGraph, nextBodies, { ...op.draft, nodeId }, op.mode === 'branch' || op.mode === 'cloneBranch', now,
            ),
            false,
            (nodeId) => validateDraftSubtreeAgainstOriginal(nextGraph, nodeId, op.draft),
          )
          createdId = edited.nodeId
          if (edited.decompressNodeIds.length > 0) meta = { decompressNodeIds: edited.decompressNodeIds }
          break
        }

        const target = nextGraph.placements[op.placementId]
        if (!target) throw new Error(`Placement "${op.placementId}" not found`)
        validateDraftSubtreeAgainstOriginal(nextGraph, target.nodeId, op.draft)
        const draft = nextGraph.nodes[target.nodeId]?.compression ? { ...op.draft, nodeId: target.nodeId } : op.draft
        const activeChain = getActiveChain(nextGraph)
        const targetIdx = activeChain.findIndex((p) => p.id === target.id)
        const tailAfter = targetIdx >= 0 ? activeChain.slice(targetIdx + 1) : []

        if (op.mode === 'save') {
          target.nodeId = materializeDraftTreeNode(nextGraph, nextBodies, draft, false, now)
          createdId = target.id
          break
        }

        if (op.mode === 'branch') {
          const newNodeId = materializeDraftTreeNode(nextGraph, nextBodies, draft, true, now)
          const newPlacementId = makeId('p')
          nextGraph.placements[newPlacementId] = {
            id: newPlacementId,
            nodeId: newNodeId,
            parentId: target.parentId,
            slotId: allocateSlotId(nextGraph),
            ...(op.branchLabel !== undefined ? { label: op.branchLabel } : {}),
            createdAt: now,
          }
          nextGraph.activeCursor = { kind: 'placement', placementId: newPlacementId }
          createdId = newPlacementId
          break
        }

        if (op.mode === 'cloneBranch') {
          const newNodeId = materializeDraftTreeNode(nextGraph, nextBodies, draft, true, now)
          const newPlacementId = makeId('p')
          nextGraph.placements[newPlacementId] = {
            id: newPlacementId,
            nodeId: newNodeId,
            parentId: target.parentId,
            slotId: allocateSlotId(nextGraph),
            ...(op.branchLabel !== undefined ? { label: op.branchLabel } : {}),
            createdAt: now,
          }
          const tipId = clonePlacementChain(nextGraph, tailAfter, newPlacementId, now) ?? newPlacementId
          nextGraph.activeCursor = { kind: 'placement', placementId: tipId }
          createdId = newPlacementId
          break
        }

        // replaceSubtree
        const hasExternalTailBranch = rangeHasExternalBranches(
          nextGraph,
          [target.id, ...tailAfter.map((p) => p.id)],
          undefined,
        )
        if (hasExternalTailBranch) {
          const newNodeId = materializeDraftTreeNode(nextGraph, nextBodies, draft, true, now)
          const newPlacementId = makeId('p')
          nextGraph.placements[newPlacementId] = {
            id: newPlacementId,
            nodeId: newNodeId,
            parentId: target.parentId,
            slotId: allocateSlotId(nextGraph),
            ...(op.branchLabel !== undefined ? { label: op.branchLabel } : {}),
            createdAt: now,
          }
          nextGraph.activeCursor = { kind: 'placement', placementId: newPlacementId }
          createdId = newPlacementId
        } else {
          const updatedNodeId = materializeDraftTreeNode(nextGraph, nextBodies, draft, false, now)
          target.nodeId = updatedNodeId
          for (const tailP of tailAfter) {
            delete nextGraph.placements[tailP.id]
          }
          nextGraph.activeCursor = { kind: 'placement', placementId: target.id }
          createdId = target.id
        }
        break
      }

      case 'node.setPinned': {
        assertWritableNode(nextGraph, op.nodeId)
        const node = nextGraph.nodes[op.nodeId]
        if (!node) throw new Error(`Node "${op.nodeId}" not found`)
        node.pinned = op.pinned
        node.updatedAt = now
        break
      }

      case 'node.delete': {
        assertWritableNode(nextGraph, op.nodeId)
        if (!nextGraph.nodes[op.nodeId]) throw new Error(`Node "${op.nodeId}" not found`)
        const referencedByPlacement = Object.values(nextGraph.placements).some((p) => p.nodeId === op.nodeId)
        const referencedBySlice = Object.values(nextGraph.slices).some((s) => s.nodeIds.includes(op.nodeId))
        const referencedByNode = Object.values(nextGraph.nodes).some(
          (n) => n.sources?.includes(op.nodeId) || n.children?.includes(op.nodeId),
        )
        if (referencedByPlacement || referencedBySlice || referencedByNode) {
          throw new Error(`Node "${op.nodeId}" is still referenced and cannot be deleted`)
        }
        delete nextGraph.nodes[op.nodeId]
        nextBodies.delete(op.nodeId)
        break
      }

      case 'placement.append': {
        assertWritableNode(nextGraph, op.nodeId)
        if (!nextGraph.nodes[op.nodeId]) throw new Error(`Node "${op.nodeId}" not found`)
        const id = op.id ?? makeId('p')
        if (nextGraph.placements[id]) throw new Error(`Placement "${id}" already exists`)
        const parentId =
          op.parentId !== undefined
            ? op.parentId
            : nextGraph.activeCursor.kind === 'placement'
              ? nextGraph.activeCursor.placementId
              : null
        const placement: Placement = {
          id,
          nodeId: op.nodeId,
          parentId,
          slotId: allocateSlotId(nextGraph),
          ...(op.label !== undefined ? { label: op.label } : {}),
          createdAt: now,
        }
        nextGraph.placements[id] = placement
        if (op.moveCursor ?? true) {
          nextGraph.activeCursor = { kind: 'placement', placementId: id }
        }
        createdId = id
        break
      }

      case 'placement.branch': {
        assertWritableNode(nextGraph, op.nodeId)
        if (!nextGraph.nodes[op.nodeId]) throw new Error(`Node "${op.nodeId}" not found`)
        if (op.fromPlacementId !== null && !nextGraph.placements[op.fromPlacementId]) {
          throw new Error(`Branch source placement "${op.fromPlacementId}" not found`)
        }
        const id = op.id ?? makeId('p')
        if (nextGraph.placements[id]) throw new Error(`Placement "${id}" already exists`)
        nextGraph.placements[id] = {
          id,
          nodeId: op.nodeId,
          parentId: op.fromPlacementId,
          slotId: allocateSlotId(nextGraph),
          ...(op.label !== undefined ? { label: op.label } : {}),
          createdAt: now,
        }
        if (op.moveCursor ?? true) {
          nextGraph.activeCursor = { kind: 'placement', placementId: id }
        }
        createdId = id
        break
      }

      case 'placement.omit': {
        const p = nextGraph.placements[op.placementId]
        if (!p) throw new Error(`Placement "${op.placementId}" not found`)
        p.omitted = true
        break
      }

      case 'placement.restore': {
        const p = nextGraph.placements[op.placementId]
        if (!p) throw new Error(`Placement "${op.placementId}" not found`)
        delete p.omitted
        break
      }

      case 'placement.move': {
        const activeChain = getActiveChain(nextGraph)
        const { source, target } = op

        // 1. Resolve source & validate
        let movedNodeId: string
        let movedSlotId: string | undefined
        let srcPath: string[] | undefined
        let srcIndexPath: number[] | undefined
        let srcChildIndex = -1
        if (source.kind === 'placement') {
          const srcPlacement = nextGraph.placements[source.placementId]
          if (!srcPlacement) throw new Error(`Placement "${source.placementId}" not found`)
          if (!activeChain.some((p) => p.id === source.placementId)) {
            throw new Error(`Source placement "${source.placementId}" is not on the active chain`)
          }
          movedNodeId = srcPlacement.nodeId
          movedSlotId = srcPlacement.slotId
        } else if (source.sourcePath !== undefined) {
          if (!Array.isArray(source.sourcePath) || source.sourcePath.length === 0) {
            throw new Error('placement.move source.sourcePath must be a non-empty array')
          }
          const parentPath = source.sourcePath.slice(0, -1)
          const childStep = source.sourcePath[source.sourcePath.length - 1]!
          const { containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph,
            source.ownerPlacementId,
            parentPath,
            'placement.move',
          )
          const srcContainerId = containerNodePath[containerNodePath.length - 1]!
          if (source.containerNodeId !== undefined && source.containerNodeId !== srcContainerId) {
            throw new ContextConflictError(
              `placement.move: source containerNodeId "${source.containerNodeId}" does not match sourcePath parent "${srcContainerId}"`,
            )
          }
          const srcChildren = nextGraph.nodes[srcContainerId]?.children ?? []
          if (!Number.isInteger(childStep.index) || childStep.index < 0 || childStep.index >= srcChildren.length) {
            throw new ContextConflictError(
              `placement.move: invalid source child index ${childStep.index} in container "${srcContainerId}" (length ${srcChildren.length})`,
            )
          }
          const actualNodeId = srcChildren[childStep.index]!
          if (actualNodeId !== childStep.expectedNodeId) {
            throw new ContextConflictError(
              `placement.move: child at index ${childStep.index} in container "${srcContainerId}" is "${actualNodeId}", expected "${childStep.expectedNodeId}"`,
            )
          }
          if (source.childIndex !== undefined && source.childIndex !== childStep.index) {
            throw new ContextConflictError(
              `placement.move: source childIndex ${source.childIndex} does not match sourcePath index ${childStep.index}`,
            )
          }
          if (source.nodeId !== undefined && source.nodeId !== actualNodeId) {
            throw new ContextConflictError(
              `placement.move: source nodeId "${source.nodeId}" does not match "${actualNodeId}"`,
            )
          }
          srcPath = containerNodePath
          srcIndexPath = stepIndices
          srcChildIndex = childStep.index
          movedNodeId = actualNodeId
          movedSlotId = nextGraph.nodes[srcContainerId]?.childSlotIds?.[childStep.index]
        } else {
          const srcOwner = nextGraph.placements[source.ownerPlacementId]
          if (!srcOwner) throw new ContextConflictError(`Source owner placement "${source.ownerPlacementId}" not found`)
          if (!activeChain.some((p) => p.id === source.ownerPlacementId)) {
            throw new ContextConflictError(`Source owner placement "${source.ownerPlacementId}" is not on the active chain`)
          }
          if (!source.containerNodeId) {
            throw new Error('placement.move source requires containerNodeId or sourcePath')
          }
          const srcContainer = nextGraph.nodes[source.containerNodeId]
          if (!srcContainer || srcContainer.kind !== 'container') {
            throw new Error(`Source container "${source.containerNodeId}" not found`)
          }
          const uniqueSrc = findUniqueContainerNodePath(nextGraph, srcOwner.nodeId, source.containerNodeId)
          if (uniqueSrc === 'ambiguous') {
            throw new ContextConflictError(
              `placement.move: source container "${source.containerNodeId}" appears multiple times under owner placement "${source.ownerPlacementId}"; provide explicit sourcePath`,
            )
          }
          if (!uniqueSrc) {
            throw new ContextConflictError(
              `Source container "${source.containerNodeId}" is not under owner placement "${source.ownerPlacementId}"`,
            )
          }
          const srcChildren = srcContainer.children ?? []
          if (
            source.childIndex === undefined
            || !Number.isInteger(source.childIndex)
            || source.childIndex < 0
            || source.childIndex >= srcChildren.length
          ) {
            throw new ContextConflictError(
              `Invalid source childIndex ${String(source.childIndex)} for container "${source.containerNodeId}"`,
            )
          }
          if (source.nodeId !== undefined && srcChildren[source.childIndex] !== source.nodeId) {
            throw new ContextConflictError(
              `Source child at index ${source.childIndex} in "${source.containerNodeId}" does not match expected node "${source.nodeId}"`,
            )
          }
          srcPath = uniqueSrc.nodePath
          srcIndexPath = uniqueSrc.stepIndices
          srcChildIndex = source.childIndex
          movedNodeId = srcChildren[source.childIndex]!
          movedSlotId = srcContainer.childSlotIds?.[source.childIndex]
        }

        assertWritableNode(nextGraph, movedNodeId)

        // 2. Validate target & forbid moving a container into itself or any descendant
        let tgtIndexPath: number[] | undefined
        if (target.kind === 'topSeam') {
          if (target.afterPlacementId !== null) {
            if (!nextGraph.placements[target.afterPlacementId]) {
              throw new Error(`Target placement "${target.afterPlacementId}" not found`)
            }
            if (!activeChain.some((p) => p.id === target.afterPlacementId)) {
              throw new Error(`Target placement "${target.afterPlacementId}" is not on the active chain`)
            }
          }
        } else if (target.containerPath !== undefined) {
          const { containerNodePath, stepIndices } = resolveContainerPath(
            nextGraph,
            target.ownerPlacementId,
            target.containerPath,
            'placement.move',
          )
          const tgtContainerId = containerNodePath[containerNodePath.length - 1]!
          if (target.containerNodeId !== undefined && target.containerNodeId !== tgtContainerId) {
            throw new ContextConflictError(
              `placement.move: target containerNodeId "${target.containerNodeId}" does not match containerPath target "${tgtContainerId}"`,
            )
          }
          if (isNodeOrDescendant(nextGraph, movedNodeId, tgtContainerId)) {
            throw new Error(
              `Cannot move container "${movedNodeId}" into itself or descendant "${tgtContainerId}"`,
            )
          }
          tgtIndexPath = stepIndices
        } else {
          const tgtOwner = nextGraph.placements[target.ownerPlacementId]
          if (!tgtOwner) throw new ContextConflictError(`Target owner placement "${target.ownerPlacementId}" not found`)
          if (!activeChain.some((p) => p.id === target.ownerPlacementId)) {
            throw new ContextConflictError(`Target owner placement "${target.ownerPlacementId}" is not on the active chain`)
          }
          if (!target.containerNodeId) {
            throw new Error('placement.move target requires containerNodeId or containerPath')
          }
          const tgtContainer = nextGraph.nodes[target.containerNodeId]
          if (!tgtContainer || tgtContainer.kind !== 'container') {
            throw new Error(`Target container "${target.containerNodeId}" not found`)
          }
          const uniqueTgt = findUniqueContainerNodePath(nextGraph, tgtOwner.nodeId, target.containerNodeId)
          if (uniqueTgt === 'ambiguous') {
            throw new ContextConflictError(
              `placement.move: target container "${target.containerNodeId}" appears multiple times under owner placement "${target.ownerPlacementId}"; provide explicit containerPath`,
            )
          }
          if (!uniqueTgt) {
            throw new ContextConflictError(
              `Target container "${target.containerNodeId}" is not under owner placement "${target.ownerPlacementId}"`,
            )
          }
          if (isNodeOrDescendant(nextGraph, movedNodeId, target.containerNodeId)) {
            throw new Error(
              `Cannot move container "${movedNodeId}" into itself or descendant "${target.containerNodeId}"`,
            )
          }
          tgtIndexPath = uniqueTgt.stepIndices
        }

        const dissolveEmptySubContainers = (
          cowPath: readonly string[],
          stepIndices: readonly number[],
        ): Array<{ parentId: string; removedChildId: string; removedIndex: number }> => {
          const dissolved: Array<{ parentId: string; removedChildId: string; removedIndex: number }> = []
          for (let i = cowPath.length - 1; i >= 1; i -= 1) {
            const cid = cowPath[i]!
            const cNode = nextGraph.nodes[cid]!
            if ((cNode.children ?? []).length > 0) break
            const parentId = cowPath[i - 1]!
            const parentNode = nextGraph.nodes[parentId]!
            const nextChildren = [...(parentNode.children ?? [])]
            const nextSlots = [...ensureContainerChildSlotIds(nextGraph, parentNode)]
            const expectedIdx = stepIndices[i - 1]
            const removedIndex = spliceDissolvedContainerChild(parentId, nextChildren, nextSlots, expectedIdx, cid)
            setContainerChildrenWithSlots(parentNode, nextChildren, nextSlots)
            parentNode.updatedAt = now
            detachDissolvedContainerSlots(nextGraph, cid)
            if (removedIndex >= 0) {
              dissolved.push({ parentId, removedChildId: cid, removedIndex })
            }
          }
          return dissolved
        }

        const insertChildIntoContainer = (
          containerNodeId: string,
          nodeIdToInsert: string,
          targetIndex: number,
          slotIdToCarry?: string,
        ): string => {
          const container = nextGraph.nodes[containerNodeId]!
          const existing = [...(container.children ?? [])]
          const existingSlots = [...ensureContainerChildSlotIds(nextGraph, container)]
          const actualNodeId = existing.includes(nodeIdToInsert)
            ? cloneNodeDraft(nextGraph, nextBodies, nodeIdToInsert, now)
            : nodeIdToInsert
          const clampedIdx = Math.max(0, Math.min(existing.length, targetIndex))
          const effectiveSlotId = slotIdToCarry ?? allocateSlotId(nextGraph)
          existing.splice(clampedIdx, 0, actualNodeId)
          existingSlots.splice(clampedIdx, 0, effectiveSlotId)
          setContainerChildrenWithSlots(container, existing, existingSlots)
          delete container.autoGroup
          container.updatedAt = now
          return actualNodeId
        }

        // 3. Execute atomic move
        if (source.kind === 'placement' && target.kind === 'topSeam') {
          if (target.afterPlacementId === source.placementId) {
            createdId = source.placementId
            mutated = false
            break
          }
          const srcPlacement = nextGraph.placements[source.placementId]!
          const remaining = activeChain.filter((p) => p.id !== source.placementId)
          let insertIdx = 0
          if (target.afterPlacementId !== null) {
            const idx = remaining.findIndex((p) => p.id === target.afterPlacementId)
            if (idx < 0) throw new Error(`Target placement "${target.afterPlacementId}" not found on active chain`)
            insertIdx = idx + 1
          }
          const newChain = [...remaining.slice(0, insertIdx), srcPlacement, ...remaining.slice(insertIdx)]
          if (newChain.every((p, i) => activeChain[i]?.id === p.id)) {
            createdId = source.placementId
            mutated = false
            break
          }
          const { placementRemap } = rewriteActiveChain(nextGraph, activeChain, newChain, now)
          createdId = placementRemap.get(source.placementId) ?? source.placementId
          break
        }

        if (source.kind === 'placement' && target.kind === 'groupSeam') {
          const newChain = activeChain.filter((p) => p.id !== source.placementId)
          const { placementRemap } = rewriteActiveChain(nextGraph, activeChain, newChain, now)
          const canCarrySlot = !nextGraph.placements[source.placementId]
          const remappedTgtOwnerId = placementRemap.get(target.ownerPlacementId) ?? target.ownerPlacementId
          const { placementId: effectiveTgtOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            remappedTgtOwnerId,
            now,
          )
          const effectiveTgtOwner = nextGraph.placements[effectiveTgtOwnerId]!
          const resolvedTgtPath = resolveIndexPathToNodePath(nextGraph, effectiveTgtOwner.nodeId, tgtIndexPath!)
          const cowTgtPath = cowAlongOwnerPath(
            nextGraph,
            nextBodies,
            effectiveTgtOwnerId,
            resolvedTgtPath,
            now,
            tgtIndexPath!,
          )
          createdId = insertChildIntoContainer(
            cowTgtPath[cowTgtPath.length - 1]!,
            movedNodeId,
            target.targetIndex,
            canCarrySlot ? movedSlotId : undefined,
          )
          break
        }

        if (source.kind === 'groupChild' && target.kind === 'topSeam') {
          const origSrcContainerId = srcPath![srcPath!.length - 1]!
          const willDissolveRoot = srcPath!.every((cid) => (nextGraph.nodes[cid]?.children?.length ?? 0) === 1)
          const newPlacementId = makeId('p')
          const newPlacement: Placement = {
            id: newPlacementId,
            nodeId: movedNodeId,
            parentId: null,
            createdAt: now,
          }
          let insertIdx = 0
          if (target.afterPlacementId !== null) {
            const idx = activeChain.findIndex((p) => p.id === target.afterPlacementId)
            insertIdx = idx + 1
          }
          const withInserted = [
            ...activeChain.slice(0, insertIdx),
            newPlacement,
            ...activeChain.slice(insertIdx),
          ]
          const newChain = willDissolveRoot
            ? withInserted.filter((p) => p.id !== source.ownerPlacementId)
            : withInserted
          const { placementRemap } = rewriteActiveChain(nextGraph, activeChain, newChain, now)

          let carriedSlotId: string | undefined
          if (willDissolveRoot) {
            const rootOwnerRemoved = !nextGraph.placements[source.ownerPlacementId]
            if (rootOwnerRemoved && countPlacementRefs(nextGraph, origSrcContainerId) === 0) {
              carriedSlotId = movedSlotId
              for (let i = srcPath!.length - 1; i >= 0; i -= 1) {
                detachDissolvedContainerSlots(nextGraph, srcPath![i]!)
              }
            }
          } else {
            const remappedSrcOwnerId = placementRemap.get(source.ownerPlacementId) ?? source.ownerPlacementId
            const { placementId: effectiveSrcOwnerId } = ensureIsolatedPlacementOnActiveChain(
              nextGraph,
              remappedSrcOwnerId,
              now,
            )
            const effectiveSrcOwner = nextGraph.placements[effectiveSrcOwnerId]!
            const resolvedSrcPath = resolveIndexPathToNodePath(nextGraph, effectiveSrcOwner.nodeId, srcIndexPath!)
            const cowSrcPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveSrcOwnerId,
              resolvedSrcPath,
              now,
              srcIndexPath!,
            )
            const cowSrcContainer = nextGraph.nodes[cowSrcPath[cowSrcPath.length - 1]!]!
            const updatedChildren = [...(cowSrcContainer.children ?? [])]
            const updatedSlots = [...ensureContainerChildSlotIds(nextGraph, cowSrcContainer)]
            updatedChildren.splice(srcChildIndex, 1)
            const [splicedSlot] = updatedSlots.splice(srcChildIndex, 1)
            carriedSlotId = splicedSlot
            setContainerChildrenWithSlots(cowSrcContainer, updatedChildren, updatedSlots)
            delete cowSrcContainer.autoGroup
            cowSrcContainer.updatedAt = now
            dissolveEmptySubContainers(cowSrcPath, srcIndexPath!)
          }
          const createdPlacement = nextGraph.placements[newPlacementId]
          if (createdPlacement) {
            createdPlacement.slotId = carriedSlotId ?? allocateSlotId(nextGraph)
          }
          createdId = newPlacementId
          break
        }

        if (source.kind === 'groupChild' && target.kind === 'groupSeam') {
          const origSrcContainerId = srcPath![srcPath!.length - 1]!
          const sameContainerOccurrence =
            source.ownerPlacementId === target.ownerPlacementId && arraysEqual(srcIndexPath!, tgtIndexPath!)
          if (sameContainerOccurrence) {
            const adjustedIdx = target.targetIndex > srcChildIndex ? target.targetIndex - 1 : target.targetIndex
            const origContainer = nextGraph.nodes[origSrcContainerId]!
            const origLen = origContainer.children?.length ?? 0
            const clampedPreview = Math.max(0, Math.min(Math.max(0, origLen - 1), adjustedIdx))
            if (clampedPreview === srcChildIndex) {
              createdId = movedNodeId
              mutated = false
              break
            }
            const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
              nextGraph,
              source.ownerPlacementId,
              now,
            )
            const ownerP = nextGraph.placements[effectiveOwnerId]!
            const resolvedPath = resolveIndexPathToNodePath(nextGraph, ownerP.nodeId, srcIndexPath!)
            const cowPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveOwnerId,
              resolvedPath,
              now,
              srcIndexPath!,
            )
            const container = nextGraph.nodes[cowPath[cowPath.length - 1]!]!
            const children = [...(container.children ?? [])]
            const childSlots = [...ensureContainerChildSlotIds(nextGraph, container)]
            const [item] = children.splice(srcChildIndex, 1)
            const [itemSlot] = childSlots.splice(srcChildIndex, 1)
            const clampedIdx = Math.max(0, Math.min(children.length, adjustedIdx))
            children.splice(clampedIdx, 0, item!)
            childSlots.splice(clampedIdx, 0, itemSlot ?? allocateSlotId(nextGraph))
            setContainerChildrenWithSlots(container, children, childSlots)
            delete container.autoGroup
            container.updatedAt = now
            createdId = item!
            break
          }

          if (source.ownerPlacementId === target.ownerPlacementId) {
            const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
              nextGraph,
              source.ownerPlacementId,
              now,
            )
            const ownerP = nextGraph.placements[effectiveOwnerId]!
            const initSrcPath = resolveIndexPathToNodePath(nextGraph, ownerP.nodeId, srcIndexPath!)
            cowAlongOwnerPath(nextGraph, nextBodies, ownerP.id, initSrcPath, now, srcIndexPath!)
            const resolvedTgtPath = resolveIndexPathToNodePath(nextGraph, ownerP.nodeId, tgtIndexPath!)
            const cowTgtPath = cowAlongOwnerPath(nextGraph, nextBodies, ownerP.id, resolvedTgtPath, now, tgtIndexPath!)
            const finalSrcPath = resolveIndexPathToNodePath(nextGraph, ownerP.nodeId, srcIndexPath!)
            const cowSrcContainer = nextGraph.nodes[finalSrcPath[finalSrcPath.length - 1]!]!
            const updatedSrcChildren = [...(cowSrcContainer.children ?? [])]
            const updatedSrcSlots = [...ensureContainerChildSlotIds(nextGraph, cowSrcContainer)]
            updatedSrcChildren.splice(srcChildIndex, 1)
            const [splicedSlot] = updatedSrcSlots.splice(srcChildIndex, 1)
            setContainerChildrenWithSlots(cowSrcContainer, updatedSrcChildren, updatedSrcSlots)
            delete cowSrcContainer.autoGroup
            cowSrcContainer.updatedAt = now

            const dissolved = dissolveEmptySubContainers(finalSrcPath, srcIndexPath!)
            const targetContainerId = cowTgtPath[cowTgtPath.length - 1]!
            let effectiveTargetIndex = target.targetIndex
            for (const d of dissolved) {
              if (d.parentId === targetContainerId && d.removedIndex < effectiveTargetIndex) {
                effectiveTargetIndex -= 1
              }
            }

            createdId = insertChildIntoContainer(
              targetContainerId,
              movedNodeId,
              effectiveTargetIndex,
              splicedSlot,
            )
            break
          }

          const willDissolveRoot = srcPath!.every((cid) => (nextGraph.nodes[cid]?.children?.length ?? 0) === 1)
          if (willDissolveRoot) {
            const newChain = activeChain.filter((p) => p.id !== source.ownerPlacementId)
            const { placementRemap } = rewriteActiveChain(nextGraph, activeChain, newChain, now)
            let carriedSlotId: string | undefined
            if (!nextGraph.placements[source.ownerPlacementId] && countPlacementRefs(nextGraph, origSrcContainerId) === 0) {
              carriedSlotId = movedSlotId
              for (let i = srcPath!.length - 1; i >= 0; i -= 1) {
                detachDissolvedContainerSlots(nextGraph, srcPath![i]!)
              }
            }
            const remappedTgtOwnerId = placementRemap.get(target.ownerPlacementId) ?? target.ownerPlacementId
            const { placementId: effectiveTgtOwnerId } = ensureIsolatedPlacementOnActiveChain(
              nextGraph,
              remappedTgtOwnerId,
              now,
            )
            const effectiveTgtOwner = nextGraph.placements[effectiveTgtOwnerId]!
            const resolvedTgtPath = resolveIndexPathToNodePath(nextGraph, effectiveTgtOwner.nodeId, tgtIndexPath!)
            const cowTgtPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveTgtOwnerId,
              resolvedTgtPath,
              now,
              tgtIndexPath!,
            )
            createdId = insertChildIntoContainer(
              cowTgtPath[cowTgtPath.length - 1]!,
              movedNodeId,
              target.targetIndex,
              carriedSlotId,
            )
          } else {
            // Isolate earliest owner on active chain first so downstream remaps remain valid
            const srcChainIdx = activeChain.findIndex((p) => p.id === source.ownerPlacementId)
            const tgtChainIdx = activeChain.findIndex((p) => p.id === target.ownerPlacementId)
            let effectiveSrcOwnerId = source.ownerPlacementId
            let effectiveTgtOwnerId = target.ownerPlacementId
            if (srcChainIdx <= tgtChainIdx) {
              const isoSrc = ensureIsolatedPlacementOnActiveChain(nextGraph, effectiveSrcOwnerId, now)
              effectiveSrcOwnerId = isoSrc.placementId
              effectiveTgtOwnerId = isoSrc.placementRemap.get(effectiveTgtOwnerId) ?? effectiveTgtOwnerId
              const isoTgt = ensureIsolatedPlacementOnActiveChain(nextGraph, effectiveTgtOwnerId, now)
              effectiveTgtOwnerId = isoTgt.placementId
            } else {
              const isoTgt = ensureIsolatedPlacementOnActiveChain(nextGraph, effectiveTgtOwnerId, now)
              effectiveTgtOwnerId = isoTgt.placementId
              effectiveSrcOwnerId = isoTgt.placementRemap.get(effectiveSrcOwnerId) ?? effectiveSrcOwnerId
              const isoSrc = ensureIsolatedPlacementOnActiveChain(nextGraph, effectiveSrcOwnerId, now)
              effectiveSrcOwnerId = isoSrc.placementId
            }

            const srcOwnerAfter = nextGraph.placements[effectiveSrcOwnerId]!
            const resolvedSrcPath = resolveIndexPathToNodePath(nextGraph, srcOwnerAfter.nodeId, srcIndexPath!)
            const cowSrcPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveSrcOwnerId,
              resolvedSrcPath,
              now,
              srcIndexPath!,
            )
            const cowSrcContainer = nextGraph.nodes[cowSrcPath[cowSrcPath.length - 1]!]!
            const updatedSrcChildren = [...(cowSrcContainer.children ?? [])]
            const updatedSrcSlots = [...ensureContainerChildSlotIds(nextGraph, cowSrcContainer)]
            updatedSrcChildren.splice(srcChildIndex, 1)
            const [splicedSlot] = updatedSrcSlots.splice(srcChildIndex, 1)
            setContainerChildrenWithSlots(cowSrcContainer, updatedSrcChildren, updatedSrcSlots)
            delete cowSrcContainer.autoGroup
            cowSrcContainer.updatedAt = now
            dissolveEmptySubContainers(cowSrcPath, srcIndexPath!)

            const tgtOwner = nextGraph.placements[effectiveTgtOwnerId]!
            const resolvedTgtPath = resolveIndexPathToNodePath(nextGraph, tgtOwner.nodeId, tgtIndexPath!)
            const cowTgtPath = cowAlongOwnerPath(
              nextGraph,
              nextBodies,
              effectiveTgtOwnerId,
              resolvedTgtPath,
              now,
              tgtIndexPath!,
            )
            createdId = insertChildIntoContainer(
              cowTgtPath[cowTgtPath.length - 1]!,
              movedNodeId,
              target.targetIndex,
              splicedSlot,
            )
          }
        }
        break
      }

      case 'tool.rewriteResult': {
        assertWritableNode(nextGraph, op.nodeId)
        let targetNodeId = op.nodeId
        const initialNode = nextGraph.nodes[targetNodeId]
        if (!initialNode || (initialNode.kind !== 'tool-exchange' && initialNode.kind !== 'tool-pair')) {
          throw new Error(`tool-exchange or tool-pair node "${op.nodeId}" not found`)
        }
        const explicitOwnerId = op.ownerPlacementId ?? op.placementId
        if (explicitOwnerId) {
          if (!nextGraph.placements[explicitOwnerId]) {
            throw new ContextConflictError(`Owner placement "${explicitOwnerId}" not found or stale`)
          }
          const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(
            nextGraph,
            explicitOwnerId,
            now,
          )
          const ownerP = nextGraph.placements[effectiveOwnerId]!
          let cowPath: string[] | null = null
          let cowSteps: number[] | undefined
          if (op.childPath && op.childPath.length > 0) {
            cowPath = [...op.childPath]
            cowSteps = nodePathToUniqueIndexPath(nextGraph, cowPath)
          } else if (ownerP.nodeId === targetNodeId) {
            cowPath = [targetNodeId]
            cowSteps = []
          } else {
            const unique = findUniqueContainerNodePath(nextGraph, ownerP.nodeId, targetNodeId)
            if (unique === 'ambiguous') {
              throw new ContextConflictError(
                `tool.rewriteResult: node "${targetNodeId}" appears multiple times under owner placement "${explicitOwnerId}"`,
              )
            }
            if (unique) {
              cowPath = unique.nodePath
              cowSteps = unique.stepIndices
            }
          }
          if (!cowPath || cowPath[0] !== ownerP.nodeId || cowPath[cowPath.length - 1] !== targetNodeId) {
            throw new ContextConflictError(
              `Tool node "${targetNodeId}" is not under owner placement "${explicitOwnerId}"`,
            )
          }
          const nextPath = cowAlongOwnerPath(nextGraph, nextBodies, ownerP.id, cowPath, now, cowSteps)
          targetNodeId = nextPath[nextPath.length - 1]!
        } else if (!op.global && countPlacementRefs(nextGraph, targetNodeId) > 1) {
          const activeChain = getActiveChain(nextGraph)
          let isolated = false
          for (const p of activeChain) {
            let foundPath: string[] | null = null
            let foundSteps: number[] | undefined
            if (p.nodeId === targetNodeId) {
              foundPath = [targetNodeId]
              foundSteps = []
            } else {
              const unique = findUniqueContainerNodePath(nextGraph, p.nodeId, targetNodeId)
              if (unique === 'ambiguous') {
                throw new ContextConflictError(
                  `tool.rewriteResult: node "${targetNodeId}" appears multiple times under placement "${p.id}"`,
                )
              }
              if (unique) {
                foundPath = unique.nodePath
                foundSteps = unique.stepIndices
              }
            }
            if (foundPath) {
              const { placementId: effectiveOwnerId } = ensureIsolatedPlacementOnActiveChain(nextGraph, p.id, now)
              const nextPath = cowAlongOwnerPath(nextGraph, nextBodies, effectiveOwnerId, foundPath, now, foundSteps)
              targetNodeId = nextPath[nextPath.length - 1]!
              isolated = true
              break
            }
          }
          if (!isolated) {
            throw new ContextConflictError(
              `Tool node "${targetNodeId}" is shared across branches/slices; provide placementId/ownerPlacementId or set global:true`,
            )
          }
        }
        const node = nextGraph.nodes[targetNodeId]!
        const projectionOnly = op.projection !== undefined && op.content === undefined
        const applyTargetResult = (targetResult: ToolResultEntry): void => {
          if (op.projection !== undefined) {
            if (op.projection === null) {
              delete targetResult.projection
              if (op.pruned === undefined) {
                delete targetResult.pruned
              }
            } else {
              targetResult.projection = {
                text: op.projection.text,
                ...(op.projection.rule !== undefined ? { rule: op.projection.rule } : {}),
                ...(op.projection.policyVersion !== undefined ? { policyVersion: op.projection.policyVersion } : {}),
                updatedAt: op.projection.updatedAt ?? now,
              }
            }
          }
          if (op.content !== undefined) {
            targetResult.content = op.content
          }
          if (op.pruned !== undefined) targetResult.pruned = op.pruned
          if (op.isError !== undefined) targetResult.isError = op.isError
        }
        if (node.kind === 'tool-pair') {
          const pair = nextBodies.get(targetNodeId)?.toolPair
          if (!pair) throw new Error(`Missing toolPair body for "${targetNodeId}"`)
          if (pair.result.callId !== op.callId) {
            throw new Error(`Tool result for callId "${op.callId}" not found in "${targetNodeId}"`)
          }
          applyTargetResult(pair.result)
        } else {
          const body = nextBodies.get(targetNodeId)?.toolExchange
          if (!body) throw new Error(`Missing toolExchange body for "${targetNodeId}"`)
          const target = body.results.find((r) => r.callId === op.callId)
          if (!target) throw new Error(`Tool result for callId "${op.callId}" not found in "${targetNodeId}"`)
          // Tool result edits/projections never touch the assistant turn (assistantText/reasoning/calls),
          // so preserve replayState and upgrade any legacy full-JSON hash before mutating result.
          if (
            node.replayState !== undefined
            && node.replayStateContentHash !== undefined
            && node.replayStateContentHash === computeLegacyToolExchangeReplayHash(body)
          ) {
            node.replayStateContentHash = computeToolExchangeReplayHash(body)
          }
          applyTargetResult(target)
        }
        // Only invalidate cached rich display metadata when raw result content/isError was actually rewritten.
        if (!projectionOnly && node.toolMeta && op.callId in node.toolMeta) {
          delete node.toolMeta[op.callId]
          if (Object.keys(node.toolMeta).length === 0) {
            delete node.toolMeta
          }
        }
        node.updatedAt = now
        createdId = targetNodeId
        break
      }

      case 'slice.create': {
        for (const id of op.nodeIds) assertWritableNode(nextGraph, id)
        const id = op.id ?? makeId('s')
        if (nextGraph.slices[id]) throw new Error(`Slice "${id}" already exists`)
        const itemSlotIds =
          op.nodeIds.length > 0 ? op.nodeIds.map(() => allocateSlotId(nextGraph)) : undefined
        nextGraph.slices[id] = {
          id,
          title: op.title,
          nodeIds: [...op.nodeIds],
          ...(itemSlotIds !== undefined ? { itemSlotIds } : {}),
          createdAt: now,
          updatedAt: now,
        }
        if (op.activate) {
          nextGraph.activeCursor = { kind: 'slice', sliceId: id }
        }
        createdId = id
        break
      }

      case 'slice.setItems': {
        for (const id of op.nodeIds) assertWritableNode(nextGraph, id)
        const slice = nextGraph.slices[op.sliceId]
        if (!slice) throw new Error(`Slice "${op.sliceId}" not found`)
        const prevNodeIds = [...slice.nodeIds]
        const prevSlots = slice.itemSlotIds ? [...slice.itemSlotIds] : undefined
        const nextNodeIds = [...op.nodeIds]
        const nextSlots = resolveReplacedSlotIds(
          nextGraph,
          prevNodeIds,
          prevSlots,
          nextNodeIds,
          op.itemSlotIds,
          `slice "${op.sliceId}"`,
        )
        slice.nodeIds = nextNodeIds
        if (nextSlots !== undefined) {
          slice.itemSlotIds = nextSlots
        } else {
          delete slice.itemSlotIds
        }
        slice.updatedAt = now
        break
      }

      case 'slice.delete': {
        if (!nextGraph.slices[op.sliceId]) throw new Error(`Slice "${op.sliceId}" not found`)
        delete nextGraph.slices[op.sliceId]
        if (nextGraph.activeCursor.kind === 'slice' && nextGraph.activeCursor.sliceId === op.sliceId) {
          nextGraph.activeCursor = { kind: 'empty' }
        }
        break
      }

      case 'cursor.set': {
        nextGraph.activeCursor = structuredClone(op.cursor)
        break
      }
    }

    return {
      ...(createdId !== undefined ? { createdId } : {}),
      ...(meta !== undefined ? { meta } : {}),
      mutated,
    }
  }

  canUndo(): boolean {
    return this.undoStack.length > 0
  }

  canRedo(): boolean {
    return this.redoStack.length > 0
  }

  /**
   * Follow the latest non-omitted descendant chain from a placement so switching
   * to a sibling branch naturally lands at that branch's most recently active tip.
   */
  findBranchTip(placementId: string): string {
    this.reload()
    if (!this.graph.placements[placementId]) {
      throw new Error(`Placement "${placementId}" not found`)
    }
    const childrenByParent = new Map<string, Placement[]>()
    for (const p of Object.values(this.graph.placements)) {
      if (p.parentId === null || p.omitted) continue
      const list = childrenByParent.get(p.parentId) ?? []
      list.push(p)
      childrenByParent.set(p.parentId, list)
    }
    const memo = new Map<string, { tipId: string; maxCreatedAt: number }>()
    const resolveBest = (pid: string, visiting: Set<string>): { tipId: string; maxCreatedAt: number } => {
      const cached = memo.get(pid)
      if (cached) return cached
      const self = this.graph.placements[pid]!
      const children = (childrenByParent.get(pid) ?? []).filter((c) => !visiting.has(c.id))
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

  undo(): boolean {
    if (this.hasDiskChanges()) {
      this.reload()
      this.undoStack = []
      this.redoStack = []
      throw new ContextConflictError('Workspace was modified externally; undo history was invalidated')
    }
    const previous = this.undoStack[this.undoStack.length - 1]
    if (!previous) return false
    const nextRevision = (this.graph.revision ?? 0) + 1
    const restoredGraph = structuredClone(previous.graph)
    restoredGraph.revision = nextRevision
    // Preserve monotonically increasing nextSlotSeq so slot IDs are never reused across undo/redo.
    restoredGraph.nextSlotSeq = Math.max(restoredGraph.nextSlotSeq ?? 1, this.graph.nextSlotSeq ?? 1)
    ensureGraphSlotIds(restoredGraph)
    const restoredBodies = cloneBodies(previous.bodies)

    const currentSnapshot: WorkspaceSnapshot = {
      graph: structuredClone(this.graph),
      bodies: cloneBodies(this.bodies),
    }
    const nextUndoStack = this.undoStack.slice(0, -1)
    const nextRedoStack = [...this.redoStack, currentSnapshot]
    const preserveRelPaths = this.collectPreservedBodyFiles(nextUndoStack, nextRedoStack)
    const untouchedBodyNodeIds = new Set<string>()
    for (const node of Object.values(restoredGraph.nodes)) {
      if (node.bodyFile && !restoredBodies.has(node.id) && this.graph.nodes[node.id]?.bodyFile === node.bodyFile) {
        untouchedBodyNodeIds.add(node.id)
      }
    }
    this.hydrateMissingSnapshotBodies(restoredGraph, restoredBodies, untouchedBodyNodeIds)

    const { stamps: newStamps, contentHashes: newContentHashes } = this.persistGraphDraft(
      this.graph,
      restoredGraph,
      restoredBodies,
      preserveRelPaths,
      [previous],
      untouchedBodyNodeIds,
    )

    if (JSON.stringify(restoredGraph.activeCursor) !== JSON.stringify(this.graph.activeCursor)) {
      this.cursorEpoch += 1
    }
    this.undoStack = nextUndoStack
    this.redoStack = nextRedoStack
    this.graph = restoredGraph
    this.bodies = restoredBodies
    this.diskStamps = newStamps
    this.bodyContentHashes = newContentHashes
    return true
  }

  redo(): boolean {
    if (this.hasDiskChanges()) {
      this.reload()
      this.undoStack = []
      this.redoStack = []
      throw new ContextConflictError('Workspace was modified externally; redo history was invalidated')
    }
    const next = this.redoStack[this.redoStack.length - 1]
    if (!next) return false
    const nextRevision = (this.graph.revision ?? 0) + 1
    const restoredGraph = structuredClone(next.graph)
    restoredGraph.revision = nextRevision
    // Preserve monotonically increasing nextSlotSeq so slot IDs are never reused across undo/redo.
    restoredGraph.nextSlotSeq = Math.max(restoredGraph.nextSlotSeq ?? 1, this.graph.nextSlotSeq ?? 1)
    ensureGraphSlotIds(restoredGraph)
    const restoredBodies = cloneBodies(next.bodies)

    const currentSnapshot: WorkspaceSnapshot = {
      graph: structuredClone(this.graph),
      bodies: cloneBodies(this.bodies),
    }
    const nextRedoStack = this.redoStack.slice(0, -1)
    const nextUndoStack = [...this.undoStack, currentSnapshot]
    const preserveRelPaths = this.collectPreservedBodyFiles(nextUndoStack, nextRedoStack)
    const untouchedBodyNodeIds = new Set<string>()
    for (const node of Object.values(restoredGraph.nodes)) {
      if (node.bodyFile && !restoredBodies.has(node.id) && this.graph.nodes[node.id]?.bodyFile === node.bodyFile) {
        untouchedBodyNodeIds.add(node.id)
      }
    }
    this.hydrateMissingSnapshotBodies(restoredGraph, restoredBodies, untouchedBodyNodeIds)

    const { stamps: newStamps, contentHashes: newContentHashes } = this.persistGraphDraft(
      this.graph,
      restoredGraph,
      restoredBodies,
      preserveRelPaths,
      [next],
      untouchedBodyNodeIds,
    )

    if (JSON.stringify(restoredGraph.activeCursor) !== JSON.stringify(this.graph.activeCursor)) {
      this.cursorEpoch += 1
    }
    this.redoStack = nextRedoStack
    this.undoStack = nextUndoStack
    this.graph = restoredGraph
    this.bodies = restoredBodies
    this.diskStamps = newStamps
    this.bodyContentHashes = newContentHashes
    return true
  }

  private collectPreservedBodyFiles(
    undoStack: readonly WorkspaceSnapshot[],
    redoStack: readonly WorkspaceSnapshot[],
  ): Set<string> {
    const preserved = new Set<string>()
    for (const snap of undoStack) {
      for (const node of Object.values(snap.graph.nodes)) {
        if (node.bodyFile) preserved.add(node.bodyFile)
      }
    }
    for (const snap of redoStack) {
      for (const node of Object.values(snap.graph.nodes)) {
        if (node.bodyFile) preserved.add(node.bodyFile)
      }
    }
    return preserved
  }

  /**
   * Collect ONLY internal body file paths explicitly retired by this commit (replaced/deleted from
   * `oldGraph` relative to `nextGraph`, plus paths from discarded redo/evicted undo snapshots).
   */
  private collectRetiredBodyFiles(
    oldGraph: ContextWorkspaceGraph | null,
    nextGraph: ContextWorkspaceGraph,
    discardedSnapshots: readonly WorkspaceSnapshot[],
  ): Set<string> {
    const nextActiveFiles = new Set<string>()
    for (const node of Object.values(nextGraph.nodes)) {
      if (node.bodyFile) nextActiveFiles.add(node.bodyFile)
    }
    const retired = new Set<string>()
    if (oldGraph) {
      for (const node of Object.values(oldGraph.nodes)) {
        if (node.bodyFile && !nextActiveFiles.has(node.bodyFile)) {
          retired.add(node.bodyFile)
        }
      }
    }
    for (const snap of discardedSnapshots) {
      for (const node of Object.values(snap.graph.nodes)) {
        if (node.bodyFile && !nextActiveFiles.has(node.bodyFile)) {
          retired.add(node.bodyFile)
        }
      }
    }
    return retired
  }

  private hydrateMissingSnapshotBodies(
    restoredGraph: ContextWorkspaceGraph,
    restoredBodies: Map<string, LoadedNodeContent>,
    untouchedBodyNodeIds: ReadonlySet<string>,
  ): void {
    for (const node of Object.values(restoredGraph.nodes)) {
      if (!node.bodyFile || restoredBodies.has(node.id) || untouchedBodyNodeIds.has(node.id)) {
        continue
      }
      const fullPath = join(this.dir, node.bodyFile)
      if (!existsSync(fullPath)) continue
      const raw = readFileSync(fullPath, 'utf8')
      if (node.kind === 'tool-exchange') {
        const parsed = JSON.parse(raw) as ToolExchangeBody
        const issues = validateToolExchangeBody(node.id, parsed)
        if (issues.length > 0) throw new ContextValidationError(issues)
        restoredBodies.set(node.id, { toolExchange: parsed })
      } else if (node.kind === 'tool-pair') {
        const parsed = JSON.parse(raw) as ToolPairBody
        const issues = validateToolPairBody(node.id, parsed)
        if (issues.length > 0) throw new ContextValidationError(issues)
        restoredBodies.set(node.id, { toolPair: parsed })
      } else {
        restoredBodies.set(node.id, { text: raw })
      }
    }
  }

  /**
   * Plan A crash-safe atomic commit via SqliteContextBackend:
   * 1. Write new/changed node bodies to immutable no-clobber versioned files & fsync.
   * 2. Atomically commit topology, metadata, slot IDs, and FTS5 inside SQLite BEGIN IMMEDIATE with CAS revision check.
   * 3. Reclaim ONLY explicitly retired internal body paths from this commit/discarded stacks, while excluding live
   *    SQLite references, undo/redo `preserveRelPaths`, and `graph.yaml` backup references (zero directory sweep).
   */
  private persistGraphDraft(
    oldGraph: ContextWorkspaceGraph | null,
    nextGraph: ContextWorkspaceGraph,
    nextBodies: ReadonlyMap<string, LoadedNodeContent>,
    preserveRelPaths: ReadonlySet<string>,
    discardedSnapshots: readonly WorkspaceSnapshot[],
    untouchedBodyNodeIds: ReadonlySet<string>,
    beforeCommitTx?: (createdFiles: readonly string[]) => void,
  ): { stamps: Map<string, string>; contentHashes: Map<string, string> } {
    try {
      this.backend.commitGraph(oldGraph, nextGraph, nextBodies, {
        ...(oldGraph !== null ? { expectedRevision: oldGraph.revision ?? 0 } : {}),
        keepObsoleteBodyFiles: true,
        ...(untouchedBodyNodeIds.size > 0 ? { untouchedBodyNodeIds } : {}),
        ...(beforeCommitTx !== undefined ? { beforeCommitTx } : {}),
      })
    } catch (error) {
      if (error instanceof SqliteConflictError) {
        throw new ContextConflictError(error.message)
      }
      throw error
    }

    // Compute retired paths AFTER commitGraph has updated `nextGraph.nodes[id].bodyFile` to the
    // final published immutable paths, considering ONLY previously committed paths from `oldGraph`
    // and discarded undo/redo snapshots (never caller placeholder paths).
    const allRetired = this.collectRetiredBodyFiles(oldGraph, nextGraph, discardedSnapshots)
    if (allRetired.size > 0) {
      this.backend.reclaimObsoleteBodyFiles(allRetired, { preserveRelPaths })
    }

    const bodyRecords = this.backend.getAllBodyFileRecords()
    const newStamps = new Map<string, string>()
    const newContentHashes = new Map<string, string>()
    for (const [id, rec] of bodyRecords.entries()) {
      newStamps.set(rec.relPath, `${rec.mtimeMs}:${rec.byteSize}`)
      newContentHashes.set(id, rec.contentHash)
    }
    return { stamps: newStamps, contentHashes: newContentHashes }
  }
}
