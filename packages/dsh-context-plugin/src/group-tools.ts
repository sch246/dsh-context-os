import { createHash } from 'node:crypto'
import {
  resolvePlacementChain,
  type ChildStepRef,
  type ContextNodeMeta,
  type ContextWorkspaceGraph,
  type ContextWorkspaceStore,
  type LoadedNodeContent,
  type ToolCallEntry,
  type ToolResultEntry,
} from '@dsh-context-os/context-store'
import { buildJsonSkeleton, buildTextOutlineSkeleton } from './ingress-projection.ts'

export interface GroupTarget {
  placementId: string
  childSlotPath?: string[]
}

export interface ReadFrozenArgs {
  /** Group target placement ID (for reading frozen members of a compressed group). */
  placementId?: string
  childSlotPath?: string[]
  /** Stable tool call ID (for reading the lossless raw content/arguments of a projected tool call). */
  callId?: string
  /** Which side to read in callId mode: 'result' (default), 'arguments', or 'both'. */
  target?: 'result' | 'arguments' | 'both'
  /** Case-insensitive literal search query returning matching lines + surrounding context with line numbers. */
  query?: string
  /** Number of surrounding context lines around each query match (0..10, default 2). */
  contextLines?: number
  /** 1-indexed inclusive line range [start, end] to slice from raw text with line numbers. */
  lines?: [number, number]
  /** Presentation view: 'text' (default) or 'skeleton' (JSON structure / code outline). */
  view?: 'text' | 'skeleton'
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

interface TextSliceResult {
  text: string
  totalLines: number
  matchCount?: number
}

function applyTextReadOptions(
  raw: string,
  opts: Pick<ReadFrozenArgs, 'query' | 'contextLines' | 'lines' | 'view'>,
): TextSliceResult {
  const allLines = raw.split(/\r?\n/)
  const totalLines = allLines.length

  if (opts.view === 'skeleton') {
    const jsonSkel = buildJsonSkeleton(raw, PAGE_CHAR_LIMIT)
    return {
      text: jsonSkel !== null ? jsonSkel : buildTextOutlineSkeleton(raw, PAGE_CHAR_LIMIT),
      totalLines,
    }
  }

  if (opts.query !== undefined && opts.query.length > 0) {
    const needle = opts.query.toLowerCase()
    const ctxLines = Math.max(0, Math.min(10, Math.trunc(opts.contextLines ?? 2)))
    const matchedIndices: number[] = []
    for (let i = 0; i < allLines.length; i += 1) {
      if (allLines[i]!.toLowerCase().includes(needle)) {
        matchedIndices.push(i)
      }
    }
    if (matchedIndices.length === 0) {
      return {
        text: `[No matches for "${opts.query}" in ${totalLines} lines]`,
        totalLines,
        matchCount: 0,
      }
    }
    const ranges: Array<[number, number]> = []
    for (const idx of matchedIndices) {
      const start = Math.max(0, idx - ctxLines)
      const end = Math.min(allLines.length - 1, idx + ctxLines)
      const prev = ranges[ranges.length - 1]
      if (prev && start <= prev[1] + 1) {
        prev[1] = Math.max(prev[1], end)
      } else {
        ranges.push([start, end])
      }
    }
    const formatMatchedLine = (line: string, lineNo: number): string => {
      if (line.length <= 600) return `L${lineNo}: ${line}`
      const lower = line.toLowerCase()
      const snippets: string[] = []
      let pos = 0
      const radius = 200
      while (snippets.length < 5) {
        const hit = lower.indexOf(needle, pos)
        if (hit === -1) break
        const winStart = Math.max(0, hit - radius)
        const winEnd = Math.min(line.length, hit + needle.length + radius)
        const prefix = winStart > 0 ? '…' : ''
        const suffix = winEnd < line.length ? '…' : ''
        snippets.push(`${prefix}${line.slice(winStart, winEnd)}${suffix}`)
        pos = Math.max(hit + needle.length, winEnd)
      }
      if (snippets.length === 0) return `L${lineNo}: ${line.slice(0, 600)}…`
      return `L${lineNo} (${line.length} chars): ${snippets.join(' | ')}`
    }
    const blocks = ranges.map(([start, end]) =>
      allLines
        .slice(start, end + 1)
        .map((line, offset) => formatMatchedLine(line, start + offset + 1))
        .join('\n'),
    )
    return {
      text: blocks.join('\n---\n'),
      totalLines,
      matchCount: matchedIndices.length,
    }
  }

  if (opts.lines !== undefined) {
    if (
      !Array.isArray(opts.lines)
      || opts.lines.length !== 2
      || !Number.isSafeInteger(opts.lines[0])
      || !Number.isSafeInteger(opts.lines[1])
      || opts.lines[0] < 1
      || opts.lines[1] < opts.lines[0]
    ) {
      throw new Error('lines must be a [start, end] tuple of 1-indexed integers with start <= end.')
    }
    const [start, end] = opts.lines
    const sliceStart = Math.min(start - 1, totalLines)
    const sliceEnd = Math.min(end, totalLines)
    const numbered = allLines
      .slice(sliceStart, sliceEnd)
      .map((line, idx) => `L${sliceStart + idx + 1}: ${line}`)
      .join('\n')
    return {
      text: numbered,
      totalLines,
    }
  }

  return { text: raw, totalLines }
}

function findCallInWorkspace(
  store: ContextWorkspaceStore,
  graph: ContextWorkspaceGraph,
  callId: string,
): { nodeId: string; call?: ToolCallEntry; result?: ToolResultEntry } | undefined {
  const inspectNode = (nodeId: string, visited: Set<string>): { nodeId: string; call?: ToolCallEntry; result?: ToolResultEntry } | undefined => {
    if (visited.has(nodeId)) return undefined
    visited.add(nodeId)
    const node = graph.nodes[nodeId]
    if (!node) return undefined
    if (node.kind === 'container') {
      for (const childId of node.children ?? []) {
        const hit = inspectNode(childId, visited)
        if (hit) return hit
      }
      return undefined
    }
    if (node.kind !== 'tool-pair' && node.kind !== 'tool-exchange') return undefined
    const body = store.getNodeBody(node.id)
    if (body?.toolPair) {
      if (body.toolPair.call.callId === callId || body.toolPair.result.callId === callId) {
        return { nodeId: node.id, call: body.toolPair.call, result: body.toolPair.result }
      }
    }
    if (body?.toolExchange) {
      const call = body.toolExchange.calls.find((c) => c.callId === callId)
      const result = body.toolExchange.results.find((r) => r.callId === callId)
      if (call || result) {
        return { nodeId: node.id, ...(call ? { call } : {}), ...(result ? { result } : {}) }
      }
    }
    return undefined
  }

  const visited = new Set<string>()
  // Prefer active branch placements first (most recent version on current branch)
  if (graph.activeCursor.kind === 'placement') {
    const chain = resolvePlacementChain(graph, graph.activeCursor.placementId)
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const hit = inspectNode(chain[i]!.nodeId, visited)
      if (hit) return hit
    }
  } else if (graph.activeCursor.kind === 'slice') {
    const slice = graph.slices[graph.activeCursor.sliceId]
    for (let i = (slice?.nodeIds.length ?? 0) - 1; i >= 0; i -= 1) {
      const hit = inspectNode(slice!.nodeIds[i]!, visited)
      if (hit) return hit
    }
  }
  // Fallback across all graph nodes so stable callId works across CoW/archived branches
  for (const nodeId of Object.keys(graph.nodes)) {
    const hit = inspectNode(nodeId, visited)
    if (hit) return hit
  }
  return undefined
}

function readProjectedCall(
  store: ContextWorkspaceStore,
  sessionId: string,
  args: ReadFrozenArgs & { callId: string },
) {
  const graph = store.getGraph()
  const found = findCallInWorkspace(store, graph, args.callId)
  if (!found) {
    throw new Error(`Tool call "${args.callId}" was not found in this workspace.`)
  }
  const target = args.target ?? 'result'
  let rawText: string
  if (target === 'arguments') {
    rawText = found.call?.arguments ?? ''
  } else if (target === 'both') {
    rawText = JSON.stringify({ call: found.call, result: found.result }, null, 2)
  } else {
    rawText = found.result?.content ?? ''
  }

  const sliced = applyTextReadOptions(rawText, args)
  const fingerprint = createHash('sha256')
    .update(JSON.stringify([sessionId, 'call', args.callId, target, args.query ?? null, args.lines ?? null, args.view ?? 'text', sliced.text.length]))
    .digest('hex')

  let charOffset = 0
  if (args.cursor !== undefined) {
    const match = /^([0-9a-f]{64})\.(\d+)\.(\d+)$/.exec(args.cursor)
    if (match?.[1] !== fingerprint) {
      throw new Error('The frozen cursor is stale or invalid. Start reading this callId again.')
    }
    charOffset = Number(match[3])
  }
  if (!Number.isSafeInteger(charOffset) || charOffset < 0 || charOffset > sliced.text.length) {
    throw new Error('Frozen read position is out of range.')
  }

  let end = Math.min(charOffset + PAGE_CHAR_LIMIT, sliced.text.length)
  if (end > charOffset && end < sliced.text.length && /[\uDC00-\uDFFF]/.test(sliced.text[end]!)) end--
  const pageText = sliced.text.slice(charOffset, end)
  const truncated = end < sliced.text.length
  const nextCursor = truncated ? `${fingerprint}.0.${end}` : null

  return {
    mode: 'call' as const,
    callId: args.callId,
    nodeId: found.nodeId,
    toolName: found.result?.name ?? found.call?.name ?? 'tool',
    target,
    view: args.view ?? 'text',
    totalLines: sliced.totalLines,
    totalChars: sliced.text.length,
    charOffset,
    text: pageText,
    truncated,
    nextCursor,
    ...(sliced.matchCount !== undefined ? { matchCount: sliced.matchCount } : {}),
    ...(args.lines !== undefined ? { lines: args.lines } : {}),
  }
}

/**
 * Unified lossless reader for both frozen compression groups (`placementId` + `childSlotPath`)
 * and projected tool call/result records (`callId`). Never mutates graph revision or cursor.
 */
export function readFrozen(store: ContextWorkspaceStore, sessionId: string, args: ReadFrozenArgs) {
  return store.runInReadSnapshot(() => {
    if (typeof args.callId === 'string' && args.callId.trim().length > 0 && !args.placementId) {
      return readProjectedCall(store, sessionId, { ...args, callId: args.callId.trim() })
    }
    if (!args.placementId) {
      throw new Error('context_read_frozen requires either placementId (for a compressed group) or callId (for a projected tool call/result).')
    }

    const graph = store.getGraph()
    const target = { placementId: args.placementId, childSlotPath: args.childSlotPath ?? [] }
    const { node: group, placement, frozen } = resolveGroupTarget(graph, target)
    if (!group.compression && !frozen) throw new Error('The group has no frozen members.')
    const members = frozenMembers(group, frozen)
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([sessionId, target, placement.slotId, group.id, members, args.query ?? null, args.lines ?? null, args.view ?? 'text']))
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
      const rawContent = historicalText(node, node.kind === 'container' ? undefined : store.getNodeBody(node.id))
      const hasSliceOpts = args.query !== undefined || args.lines !== undefined || args.view !== undefined
      const sliced = hasSliceOpts && rawContent.length > 0
        ? applyTextReadOptions(rawContent, args)
        : { text: rawContent, totalLines: rawContent ? rawContent.split(/\r?\n/).length : 0 }
      if (args.query !== undefined && args.query.length > 0 && sliced.matchCount === 0 && node.kind !== 'container') {
        offset++
        charOffset = 0
        continue
      }
      const content = sliced.text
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
        ...(sliced.matchCount !== undefined ? { matchCount: sliced.matchCount } : {}),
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
