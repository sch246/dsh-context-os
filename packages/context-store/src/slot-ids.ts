import type { ContextWorkspaceGraph } from './types.ts'

const STANDARD_SLOT_ID_RE = /^c([1-9]\d*)$/

/** Maximum allowed `nextSlotSeq` value (strictly less than `Number.MAX_SAFE_INTEGER`). */
export const MAX_SAFE_SLOT_SEQ = Number.MAX_SAFE_INTEGER - 1

export function isValidSlotSeq(value: unknown): value is number {
  return (
    typeof value === 'number'
    && Number.isSafeInteger(value)
    && value >= 1
    && value < Number.MAX_SAFE_INTEGER
  )
}

/**
 * Validate a slot ID format: non-empty string with no whitespace or path traversal characters.
 */
export function isValidSlotId(value: unknown): value is string {
  return (
    typeof value === 'string'
    && value.length > 0
    && !/\s/.test(value)
    && !value.includes('/')
    && !value.includes('\\')
    && !value.includes('..')
  )
}

/**
 * Extract the positive numeric sequence from a standard slot ID (e.g. "c12" -> 12).
 */
export function parseSlotSeq(slotId: string): number | undefined {
  const match = STANDARD_SLOT_ID_RE.exec(slotId)
  if (!match) return undefined
  const num = Number(match[1])
  return Number.isSafeInteger(num) && num >= 1 && num < Number.MAX_SAFE_INTEGER ? num : undefined
}

/**
 * Collect all slot IDs currently present anywhere in the workspace graph
 * (across placements, container children, and slice items).
 */
export function collectUsedSlotIds(graph: ContextWorkspaceGraph): Set<string> {
  const used = new Set<string>()
  for (const p of Object.values(graph.placements)) {
    if (typeof p.slotId === 'string' && p.slotId.length > 0) {
      used.add(p.slotId)
    }
  }
  for (const node of Object.values(graph.nodes)) {
    if (Array.isArray(node.childSlotIds)) {
      for (const sid of node.childSlotIds) {
        if (typeof sid === 'string' && sid.length > 0) {
          used.add(sid)
        }
      }
    }
  }
  for (const slice of Object.values(graph.slices)) {
    if (Array.isArray(slice.itemSlotIds)) {
      for (const sid of slice.itemSlotIds) {
        if (typeof sid === 'string' && sid.length > 0) {
          used.add(sid)
        }
      }
    }
  }
  for (const fold of Object.values(graph.folds ?? {})) {
    if (typeof fold.slotId === 'string' && fold.slotId.length > 0) {
      used.add(fold.slotId)
    }
  }
  return used
}

/**
 * Compute the minimum valid `nextSlotSeq` strictly greater than every existing `c<N>` slot ID
 * and at least `Math.max(1, graph.nextSlotSeq ?? 1)`.
 */
export function computeMinNextSlotSeq(
  graph: ContextWorkspaceGraph,
  used: ReadonlySet<string> = collectUsedSlotIds(graph),
): number {
  if (graph.nextSlotSeq !== undefined && !isValidSlotSeq(graph.nextSlotSeq)) {
    throw new RangeError(
      `Invalid graph.nextSlotSeq (${String(graph.nextSlotSeq)}): must be a safe positive integer < Number.MAX_SAFE_INTEGER`,
    )
  }
  let next = graph.nextSlotSeq ?? 1
  for (const sid of used) {
    const seq = parseSlotSeq(sid)
    if (seq !== undefined && seq >= next) {
      if (seq + 1 >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError(
          `Slot sequence overflow: existing slot "${sid}" leaves no safe integer < Number.MAX_SAFE_INTEGER`,
        )
      }
      next = seq + 1
    }
  }
  return next
}

/**
 * Allocate the next permanent workspace-unique slot ID (`c1`, `c2`, ...),
 * skipping any already-used slot ID and advancing `graph.nextSlotSeq`.
 * Throws RangeError if `nextSlotSeq` is invalid or would overflow safe integer bounds.
 */
export function allocateSlotId(graph: ContextWorkspaceGraph, used?: Set<string>): string {
  if (graph.nextSlotSeq !== undefined && !isValidSlotSeq(graph.nextSlotSeq)) {
    throw new RangeError(
      `Invalid graph.nextSlotSeq (${String(graph.nextSlotSeq)}): must be a safe positive integer < Number.MAX_SAFE_INTEGER`,
    )
  }
  const occupied = used ?? collectUsedSlotIds(graph)
  let seq = graph.nextSlotSeq ?? 1
  let candidate = `c${seq}`
  while (occupied.has(candidate)) {
    if (seq + 1 >= Number.MAX_SAFE_INTEGER) {
      throw new RangeError('Slot ID sequence overflow: exceeded Number.MAX_SAFE_INTEGER')
    }
    seq += 1
    candidate = `c${seq}`
  }
  if (seq + 1 >= Number.MAX_SAFE_INTEGER) {
    throw new RangeError('Slot ID sequence overflow: nextSlotSeq would reach Number.MAX_SAFE_INTEGER')
  }
  occupied.add(candidate)
  graph.nextSlotSeq = seq + 1
  return candidate
}

/**
 * Deterministically assign permanent slot IDs to every placement, container child edge,
 * and slice item that is missing one, and advance `graph.nextSlotSeq` above all existing
 * `c<N>` sequences.
 *
 * Ordering is strictly deterministic:
 * 1. Placements ordered by `(createdAt, id)`
 * 2. Containers ordered by `id`, then child index `0..n-1`
 * 3. Slices ordered by `id`, then item index `0..n-1`
 *
 * Returns `true` if any slot ID or `nextSlotSeq` was populated or updated.
 */
export function ensureGraphSlotIds(graph: ContextWorkspaceGraph): boolean {
  let changed = false
  const used = collectUsedSlotIds(graph)
  const minNext = computeMinNextSlotSeq(graph, used)
  if (graph.nextSlotSeq !== minNext) {
    graph.nextSlotSeq = minNext
    changed = true
  }

  // 1. Placements ordered by (createdAt, id)
  const sortedPlacements = Object.values(graph.placements).sort(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  )
  for (const placement of sortedPlacements) {
    if (!placement.slotId) {
      placement.slotId = allocateSlotId(graph, used)
      changed = true
    }
  }

  // 2. Containers ordered by id
  const sortedContainers = Object.values(graph.nodes)
    .filter((n) => n.kind === 'container' && Array.isArray(n.children))
    .sort((a, b) => a.id.localeCompare(b.id))
  for (const container of sortedContainers) {
    const children = container.children ?? []
    if (children.length === 0) {
      if (container.childSlotIds !== undefined && container.childSlotIds.length > 0) {
        delete container.childSlotIds
        changed = true
      }
      continue
    }
    const current = Array.isArray(container.childSlotIds) ? container.childSlotIds : undefined
    let needsUpdate = !current || current.length !== children.length
    const nextSlots: string[] = new Array<string>(children.length)
    for (let i = 0; i < children.length; i += 1) {
      const existing = current?.[i]
      if (typeof existing === 'string' && existing.length > 0) {
        nextSlots[i] = existing
      } else {
        nextSlots[i] = allocateSlotId(graph, used)
        needsUpdate = true
      }
    }
    if (needsUpdate) {
      container.childSlotIds = nextSlots
      changed = true
    }
  }

  // 3. Slices ordered by id
  const sortedSlices = Object.values(graph.slices).sort((a, b) => a.id.localeCompare(b.id))
  for (const slice of sortedSlices) {
    const nodeIds = slice.nodeIds
    if (nodeIds.length === 0) {
      if (slice.itemSlotIds !== undefined && slice.itemSlotIds.length > 0) {
        delete slice.itemSlotIds
        changed = true
      }
      continue
    }
    const current = Array.isArray(slice.itemSlotIds) ? slice.itemSlotIds : undefined
    let needsUpdate = !current || current.length !== nodeIds.length
    const nextSlots: string[] = new Array<string>(nodeIds.length)
    for (let i = 0; i < nodeIds.length; i += 1) {
      const existing = current?.[i]
      if (typeof existing === 'string' && existing.length > 0) {
        nextSlots[i] = existing
      } else {
        nextSlots[i] = allocateSlotId(graph, used)
        needsUpdate = true
      }
    }
    if (needsUpdate) {
      slice.itemSlotIds = nextSlots
      changed = true
    }
  }

  // 4. Folds ordered by (createdAt, id)
  const sortedFolds = Object.values(graph.folds ?? {}).sort(
    (a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id),
  )
  for (const fold of sortedFolds) {
    if (!fold.slotId) {
      fold.slotId = allocateSlotId(graph, used)
      changed = true
    }
  }

  const finalMinNext = computeMinNextSlotSeq(graph, used)
  if (graph.nextSlotSeq === undefined || graph.nextSlotSeq < finalMinNext) {
    graph.nextSlotSeq = finalMinNext
    changed = true
  }

  return changed
}
