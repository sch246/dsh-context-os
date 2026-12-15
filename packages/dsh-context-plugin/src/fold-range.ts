import type { ContextWorkspaceGraph } from '@dsh-context-os/context-store'
import { compressionChildSteps, resolveGroupTarget } from './group-tools.ts'

export interface FoldMapRow extends Record<string, unknown> {
  slotId?: string
  placementId?: string
  ownerPlacementId?: string
  childSlotPath?: string[]
  nodeId: string
  depth: number
  visible: boolean
}

// Retain occurrence identities and versions only. Tool results appended after a map
// advance the workspace revision even when the intended range is unchanged.
export function foldSnapshot(graph: ContextWorkspaceGraph, rows: FoldMapRow[]) {
  if (graph.activeCursor.kind !== 'placement') return []
  return rows.filter(row => row.visible).map(row => {
    const node = graph.nodes[row.nodeId]!
    const path = row.childSlotPath ?? []
    const owner = row.ownerPlacementId
    return {
      slot: row.slotId,
      depth: row.depth,
      placementId: row.placementId,
      owner,
      parent: path.slice(0, -1),
      version: JSON.stringify([row.placementId, owner, path, row.slotId, node.id, node.updatedAt, node.pinned, node.bodyFile]),
    }
  })
}

export type FoldSnapshot = ReturnType<typeof foldSnapshot>

function selection(rows: FoldSnapshot, start: string, end: string) {
  function locate(slot: string) {
    const i = rows.findIndex(row => row.slot === slot)
    if (!slot || i < 0 || rows.findLastIndex(row => row.slot === slot) !== i) {
      throw new Error('Missing, frozen or ambiguous slot. Check the active branch and use unique slot IDs.')
    }
    return i
  }
  const first = locate(start)
  const last = locate(end)
  if (first > last) throw new Error('context_fold requires start before end in context_map order.')
  const a = rows[first]!
  const b = rows[last]!
  if (a.depth !== b.depth || a.owner !== b.owner || JSON.stringify(a.parent) !== JSON.stringify(b.parent)) {
    throw new Error('Both slots must be direct children of the same parent or both top-level.')
  }
  // Include the complete subtree of the last member when comparing snapshots.
  let stop = last + 1
  while (stop < rows.length && rows[stop]!.depth > a.depth) stop++
  return rows.slice(first, stop)
}

export function resolveFoldRange(
  graph: ContextWorkspaceGraph, previous: FoldSnapshot | undefined, current: FoldSnapshot,
  start: string, end: string,
) {
  if (graph.activeCursor.kind !== 'placement') throw new Error('context_fold requires an active branch.')
  const now = selection(current, start, end)
  if (previous?.length) {
    const before = selection(previous, start, end)
    if (before.length !== now.length || now.some((row, i) => row.version !== before[i]!.version)) {
      throw new Error('Compression range changed. Refresh context_map and review the range.')
    }
  }

  const first = now[0]!
  const members = now.filter(row => row.depth === first.depth)
  if (first.depth === 0) {
    const placementIds = members.map(row => {
      if (!row.placementId) throw new Error('Missing placement. Refresh context_map.')
      return row.placementId
    })
    if (placementIds.some((id, i) => i > 0 && graph.placements[id]?.parentId !== placementIds[i - 1])) {
      throw new Error('Cannot compress across omitted placements. Restore them or select a shorter range.')
    }
    return { placementIds }
  }
  if (!first.owner) throw new Error('Missing parent group. Refresh context_map.')
  const { node, frozen, steps } = resolveGroupTarget(graph, { placementId: first.owner, childSlotPath: first.parent })
  if (frozen) throw new Error('Cannot compress a frozen group.')
  const slots = members.map(row => {
    if (!row.slot) throw new Error('Missing child slot. Refresh context_map.')
    return row.slot
  })
  return { ownerPlacementId: first.owner, containerPath: steps, childSteps: compressionChildSteps(node, slots) }
}
