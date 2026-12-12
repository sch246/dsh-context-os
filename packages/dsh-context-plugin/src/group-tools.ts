import { createHash } from 'node:crypto'
import {
  resolvePlacementChain,
  type ChildStepRef,
  type ContextNodeMeta,
  type ContextWorkspaceGraph,
  type ContextWorkspaceStore,
  type LoadedNodeContent,
} from '@dsh-context-os/context-store'

export interface GroupTarget {
  placementId: string
  childSlotPath?: string[]
}

export interface ReadFrozenArgs extends GroupTarget {
  offset?: number
  limit?: number
  cursor?: string
}

const DEFAULT_MEMBER_LIMIT = 5
const MAX_MEMBER_LIMIT = 20
const PAGE_CHAR_LIMIT = 4000

export function activePlacement(graph: ContextWorkspaceGraph, placementId: string) {
  const cursor = graph.activeCursor
  const placement = cursor.kind === 'placement'
    ? resolvePlacementChain(graph, cursor.placementId).find((entry) => entry.id === placementId && !entry.omitted)
    : undefined
  if (!placement) throw new Error(`Placement "${placementId}" is not on the active branch or is omitted. Refresh context_map.`)
  return placement
}

function childAtSlot(parent: ContextNodeMeta, slotId: string): ChildStepRef {
  const slots = parent.childSlotIds
  const index = slots?.indexOf(slotId) ?? -1
  const nodeId = parent.children?.[index]
  if (parent.kind !== 'container' || !slots || !nodeId || slots.lastIndexOf(slotId) !== index) {
    throw new Error(`Child slot "${slotId}" is stale or ambiguous. Refresh context_map or reread the parent group.`)
  }
  return { index, expectedNodeId: nodeId }
}

/** Resolve an occurrence from its active placement and exact child slots. */
export function resolveGroupTarget(graph: ContextWorkspaceGraph, target: GroupTarget) {
  const placement = activePlacement(graph, target.placementId)
  let node = graph.nodes[placement.nodeId]
  let frozen = false
  const steps: ChildStepRef[] = []
  const visited = new Set<string>()
  for (const slot of target.childSlotPath ?? []) {
    if (!node || visited.has(node.id)) throw new Error('Invalid container path. Refresh context_map.')
    visited.add(node.id)
    const step = childAtSlot(node, slot)
    frozen ||= node.compression?.frozenSlotIds.includes(slot) ?? false
    steps.push(step)
    node = graph.nodes[step.expectedNodeId]
  }
  if (node?.kind !== 'container' || visited.has(node.id)) throw new Error('The target position is not a group. Refresh context_map.')
  return { node, placement, frozen, steps }
}

export function compressionChildSteps(node: ContextNodeMeta, slots: string[]): ChildStepRef[] {
  if (slots.length === 0) throw new Error('context_fold requires at least one child slot.')
  return slots.map((slot, index) => {
    if (node.compression?.frozenSlotIds.includes(slot) || node.compression?.summarySlotId === slot) {
      throw new Error(`Cannot compress frozen member or summary slot "${slot}".`)
    }
    const step = childAtSlot(node, slot)
    if (index > 0 && step.index !== childAtSlot(node, slots[index - 1]!).index + 1) {
      throw new Error('context_fold requires contiguous child slots in physical order.')
    }
    return step
  })
}

function frozenMembers(group: ContextNodeMeta, inheritedFrozen: boolean) {
  const children = group.children ?? []
  if (children.length === 0) return []
  const slots = group.childSlotIds
  if (!slots || slots.length !== children.length || new Set(slots).size !== slots.length) {
    throw new Error('Group child slots are missing or ambiguous.')
  }
  const frozen = new Set(group.compression?.frozenSlotIds)
  if ([...frozen].some((slot) => !slots.includes(slot))) throw new Error('Group frozen slots are stale.')
  return children.flatMap((nodeId, index) => {
    const slotId = slots[index]!
    return inheritedFrozen || frozen.has(slotId) ? [{ nodeId, index, slotId }] : []
  })
}

function historicalText(node: ContextNodeMeta, body: LoadedNodeContent | undefined): string {
  if (node.fileRef?.mode === 'live') throw new Error('Frozen file reference has no saved snapshot.')
  if (node.kind === 'container') return ''
  if (node.bodyFile && !body) throw new Error('Frozen body is unavailable.')
  if (body?.toolPair) return JSON.stringify({ recordedCall: body.toolPair.call, recordedResult: body.toolPair.result })
  if (body?.toolExchange) {
    const { assistantText, reasoning, calls, results } = body.toolExchange
    return JSON.stringify({ assistantText, reasoning, recordedCalls: calls, recordedResults: results })
  }
  const text = body?.text ?? node.inlineText ?? ''
  return node.reasoning && node.reasoning !== text
    ? JSON.stringify({ text, reasoning: node.reasoning })
    : text
}

/** Read one bounded page of historical records without materializing messages or moving the cursor. */
export function readFrozen(store: ContextWorkspaceStore, sessionId: string, args: ReadFrozenArgs) {
  return store.runInReadSnapshot(() => {
    const graph = store.getGraph()
    const target = { placementId: args.placementId, childSlotPath: args.childSlotPath ?? [] }
    const { node: group, placement, frozen } = resolveGroupTarget(graph, target)
    if (!group.compression && !frozen) throw new Error('The group has no frozen members.')
    const members = frozenMembers(group, frozen)
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([sessionId, target, placement.slotId, group.id, members]))
      .digest('hex')
    const limit = args.limit ?? DEFAULT_MEMBER_LIMIT
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > MAX_MEMBER_LIMIT) {
      throw new Error(`limit must be an integer from 1 to ${MAX_MEMBER_LIMIT}.`)
    }
    let offset = args.offset ?? 0
    let charOffset = 0
    if (args.cursor !== undefined) {
      if (args.offset !== undefined) throw new Error('Use either cursor or offset.')
      const match = /^([0-9a-f]{64})\.(\d+)\.(\d+)$/.exec(args.cursor)
      if (match?.[1] !== fingerprint) throw new Error('The frozen cursor is stale or invalid. Start reading the group again.')
      offset = Number(match[2])
      charOffset = Number(match[3])
    }
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > members.length || !Number.isSafeInteger(charOffset)) {
      throw new Error('Frozen read position is out of range.')
    }

    const rows = []
    let remainingChars = PAGE_CHAR_LIMIT
    for (const member of members.slice(offset, offset + limit)) {
      const node = graph.nodes[member.nodeId]
      if (!node) throw new Error(`Frozen member at slot "${member.slotId}" is missing.`)
      const path = [...target.childSlotPath, member.slotId]
      const content = historicalText(node, node.kind === 'container' ? undefined : store.getNodeBody(node.id))
      if (charOffset > content.length) throw new Error('Frozen member offset is stale. Start reading the group again.')
      let end = Math.min(charOffset + remainingChars, content.length)
      // Keep a UTF-16 surrogate pair together across continuation pages.
      if (end > charOffset && end < content.length && /[\uDC00-\uDFFF]/.test(content[end]!)) end--
      if (end === charOffset && end < content.length) break
      const text = content.slice(charOffset, end)
      const truncated = end < content.length
      const nestedCount = node.kind === 'container' ? node.children?.length ?? 0 : 0
      rows.push({
        ...member,
        childSlotPath: path,
        kind: node.kind,
        title: node.title.slice(0, 160),
        ...(node.title.length > 160 ? { titleTruncated: true } : {}),
        text,
        charOffset,
        truncated,
        ...(node.contentBlocks?.length ? { hasContentBlocks: true } : {}),
        ...(nestedCount > 0 ? { frozenCount: nestedCount, readTarget: { placementId: target.placementId, childSlotPath: path } } : {}),
      })
      remainingChars -= text.length
      if (truncated) {
        charOffset = end
        break
      }
      offset++
      charOffset = 0
      if (remainingChars === 0) break
    }
    const nextCursor = offset < members.length ? `${fingerprint}.${offset}.${charOffset}` : null
    return { target, total: members.length, rows, nextCursor }
  })
}
