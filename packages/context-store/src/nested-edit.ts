import type { ChildStepRef, ContextNodeMeta, ContextWorkspaceGraph, EditCommitMode } from './types.ts'
import { allocateSlotId } from './slot-ids.ts'

interface NestedEditPlan {
  nodeIds: string[]
  childIndices: number[]
  truncate: boolean
  insert?: boolean
  /** Ancestors whose summaries must be removed, in outer-to-inner order. */
  decompressNodeIds: string[]
}

export function planNestedEdit(
  graph: ContextWorkspaceGraph,
  ownerNodeId: string,
  path: readonly ChildStepRef[],
  mode: EditCommitMode,
  conflict: (message: string) => Error,
  insertion?: { targetIndex: number; nodeId: string },
): NestedEditPlan {
  if (!path.length && !insertion) throw conflict('Nested edit requires a non-empty child path')
  const plan: NestedEditPlan = {
    nodeIds: [ownerNodeId],
    childIndices: [],
    truncate: mode === 'branch' || mode === 'replaceSubtree',
    decompressNodeIds: [],
  }
  let parentId = ownerNodeId
  for (const { index, expectedNodeId } of path) {
    const parent = graph.nodes[parentId]
    const childId = parent?.children?.[index]
    if (
      parent?.kind !== 'container' || !Number.isInteger(index) || index < 0 ||
      childId !== expectedNodeId || !graph.nodes[expectedNodeId]
    ) {
      throw conflict(`Stale nested edit path: expected child "${expectedNodeId}" at index ${index} of "${parentId}"`)
    }
    const compression = parent.compression
    if (compression) {
      const slotId = parent.childSlotIds?.[index]
      if (!slotId) throw conflict(`Missing child slot at index ${index} of compressed group "${parentId}"`)
      if (compression.frozenSlotIds.includes(slotId)) {
        throw conflict(`Cannot edit frozen child "${expectedNodeId}" in group "${parentId}"`)
      }
      if (plan.truncate) {
        if (compression.summarySlotId === slotId) {
          throw conflict(`Cannot truncate at the compression summary of group "${parentId}". Decompress the group first.`)
        }
        plan.decompressNodeIds.push(parentId)
      }
    }
    plan.nodeIds.push(expectedNodeId)
    plan.childIndices.push(index)
    parentId = expectedNodeId
  }
  if (insertion) {
    const parent = graph.nodes[parentId]
    const { targetIndex, nodeId } = insertion
    if (parent?.kind !== 'container' || !Number.isInteger(targetIndex) ||
        targetIndex < 0 || targetIndex > (parent.children?.length ?? 0) ||
        !graph.nodes[nodeId] || graph.nodes[nodeId]?.kind === 'container') {
      throw conflict('Invalid group insertion')
    }
    if (parent.compression && plan.truncate) plan.decompressNodeIds.push(parentId)
    plan.insert = true
    plan.childIndices.push(targetIndex)
    plan.nodeIds.push(nodeId)
  }
  return plan
}

interface NestedEditWrites {
  isolatePath: (nodeIds: string[], childIndices: number[]) => string[]
  editTarget: (nodeId: string) => string
  childSlots: (parent: ContextNodeMeta) => string[]
  setChildren: (parent: ContextNodeMeta, children: string[], slots: string[]) => void
  restoreFrozenChildren: (children: string[], indices: number[]) => void
  updateParent: (parent: ContextNodeMeta) => void
}

/** Apply the planned edit after the caller has isolated the owner placement. */
export function applyNestedEditPath(
  graph: ContextWorkspaceGraph,
  plan: NestedEditPlan,
  isolateTarget: boolean,
  writes: NestedEditWrites,
): string {
  const { nodeIds, childIndices, truncate } = plan
  const parentCount = childIndices.length
  const isolatedPath = isolateTarget
    ? writes.isolatePath(nodeIds, childIndices)
    : writes.isolatePath(nodeIds.slice(0, -1), childIndices.slice(0, -1))
  const targetId = isolateTarget ? isolatedPath[parentCount]! : nodeIds[parentCount]!
  const editedId = writes.editTarget(targetId)

  let childId = editedId
  for (let depth = parentCount - 1; depth >= 0; depth--) {
    const parent = graph.nodes[isolatedPath[depth]!]!
    const cutIndex = childIndices[depth]!
    const children = [...(parent.children ?? [])]
    const inserting = plan.insert && depth === parentCount - 1
    if (!inserting && !truncate && children[cutIndex] === childId) {
      writes.updateParent(parent)
      childId = parent.id
      continue
    }
    const slots = inserting ? [...writes.childSlots(parent)] : writes.childSlots(parent)
    if (inserting) {
      children.splice(cutIndex, 0, childId)
      slots.splice(cutIndex, 0, allocateSlotId(graph))
    } else {
      children[cutIndex] = childId
    }
    if (truncate) {
      // CoW can change slot IDs. Read the summary slot from the isolated parent.
      const compression = parent.compression
      const frozenSlots = new Set(compression?.frozenSlotIds)
      const retainedChildren: string[] = []
      const retainedSlots: string[] = []
      const restoredIndices: number[] = []
      for (let index = 0; index <= cutIndex; index++) {
        const slotId = slots[index]!
        if (slotId === compression?.summarySlotId) continue
        if (frozenSlots.has(slotId)) restoredIndices.push(retainedChildren.length)
        retainedChildren.push(children[index]!)
        retainedSlots.push(slotId)
      }
      delete parent.compression
      if (restoredIndices.length) writes.restoreFrozenChildren(retainedChildren, restoredIndices)
      writes.setChildren(parent, retainedChildren, retainedSlots)
    } else {
      writes.setChildren(parent, children, slots)
    }
    writes.updateParent(parent)
    childId = parent.id
  }
  return editedId
}
