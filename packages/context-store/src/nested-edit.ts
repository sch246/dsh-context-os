import type { ChildStepRef, ContextNodeMeta, ContextWorkspaceGraph, EditCommitMode } from './types.ts'

interface NestedEditPlan {
  nodeIds: string[]
  childIndices: number[]
  truncate: boolean
  /** Ancestors whose summaries must be removed, in outer-to-inner order. */
  decompressNodeIds: string[]
}

export function planNestedEdit(
  graph: ContextWorkspaceGraph,
  ownerNodeId: string,
  path: readonly ChildStepRef[],
  mode: EditCommitMode,
  conflict: (message: string) => Error,
): NestedEditPlan {
  if (path.length === 0) throw conflict('Nested edit requires a non-empty child path')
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
    const children = [...parent.children!]
    children[cutIndex] = childId
    if (truncate) {
      const slots = writes.childSlots(parent)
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
    } else if (parent.children![cutIndex] !== childId) {
      writes.setChildren(parent, children, writes.childSlots(parent))
    }
    writes.updateParent(parent)
    childId = parent.id
  }
  return editedId
}
