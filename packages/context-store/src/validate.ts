import { isValidSlotId, isValidSlotSeq } from './slot-ids.ts'
import {
  CONTEXT_GRAPH_VERSION,
  type ContextNodeKind,
  type ContextWorkspaceGraph,
  type LoadedNodeContent,
  type ToolExchangeBody,
  type ToolPairBody,
} from './types.ts'

const VALID_KINDS = new Set<ContextNodeKind>([
  'system',
  'runtime-context',
  'context',
  'user',
  'assistant',
  'reasoning',
  'tool-pair',
  'tool-exchange',
  'summary',
  'container',
  'file-ref',
  'note',
])

export class ContextValidationError extends Error {
  readonly issues: readonly string[]

  constructor(issues: readonly string[]) {
    super(`Invalid context workspace:\n- ${issues.join('\n- ')}`)
    this.name = 'ContextValidationError'
    this.issues = issues
  }
}

export function validateToolExchangeBody(nodeId: string, body: ToolExchangeBody): string[] {
  const issues: string[] = []
  if (!Array.isArray(body.calls) || body.calls.length === 0) {
    issues.push(`tool-exchange node "${nodeId}" must contain at least one tool call`)
    return issues
  }
  if (!Array.isArray(body.results)) {
    issues.push(`tool-exchange node "${nodeId}" results must be an array`)
    return issues
  }

  const callIds = new Set<string>()
  for (const call of body.calls) {
    if (!call.callId || typeof call.callId !== 'string') {
      issues.push(`tool-exchange node "${nodeId}" contains a tool call without callId`)
      continue
    }
    if (callIds.has(call.callId)) {
      issues.push(`tool-exchange node "${nodeId}" has duplicate tool callId "${call.callId}"`)
    }
    callIds.add(call.callId)
  }

  const resultIds = new Set<string>()
  for (const result of body.results) {
    if (!result.callId || typeof result.callId !== 'string') {
      issues.push(`tool-exchange node "${nodeId}" contains a tool result without callId`)
      continue
    }
    if (!callIds.has(result.callId)) {
      issues.push(`tool-exchange node "${nodeId}" has orphan tool result for unknown callId "${result.callId}"`)
    }
    if (resultIds.has(result.callId)) {
      issues.push(`tool-exchange node "${nodeId}" has duplicate tool result for callId "${result.callId}"`)
    }
    resultIds.add(result.callId)
  }

  for (const callId of callIds) {
    if (!resultIds.has(callId)) {
      issues.push(`tool-exchange node "${nodeId}" is missing tool result for callId "${callId}"`)
    }
  }
  return issues
}

export function validateToolPairBody(nodeId: string, pair: ToolPairBody): string[] {
  const issues: string[] = []
  if (!pair || typeof pair !== 'object') {
    issues.push(`tool-pair node "${nodeId}" body must be an object`)
    return issues
  }
  if (!pair.call || typeof pair.call !== 'object') {
    issues.push(`tool-pair node "${nodeId}" is missing call object`)
  }
  if (!pair.result || typeof pair.result !== 'object') {
    issues.push(`tool-pair node "${nodeId}" is missing result object`)
  }
  if (issues.length > 0) {
    return issues
  }

  const callIdValid = typeof pair.call.callId === 'string' && pair.call.callId.trim().length > 0
  if (!callIdValid) {
    issues.push(`tool-pair node "${nodeId}" call.callId must be a non-empty string`)
  }
  if (typeof pair.call.name !== 'string' || pair.call.name.trim().length === 0) {
    issues.push(`tool-pair node "${nodeId}" call.name must be a non-empty string`)
  }
  if (typeof pair.call.arguments !== 'string') {
    issues.push(`tool-pair node "${nodeId}" call.arguments must be a string`)
  }

  const resultCallIdValid = typeof pair.result.callId === 'string' && pair.result.callId.trim().length > 0
  if (!resultCallIdValid) {
    issues.push(`tool-pair node "${nodeId}" result.callId must be a non-empty string`)
  } else if (callIdValid && pair.result.callId !== pair.call.callId) {
    issues.push(
      `tool-pair node "${nodeId}" result.callId "${pair.result.callId}" does not match call.callId "${pair.call.callId}"`,
    )
  }
  if (typeof pair.result.content !== 'string') {
    issues.push(`tool-pair node "${nodeId}" result.content must be a string`)
  }
  return issues
}

export const LEGACY_COMPRESSION_MESSAGE = 'Legacy fold/view data requires offline conversion before it can be opened'

export function hasLegacyViewCursor(cursor: unknown): boolean {
  return !!cursor && typeof cursor === 'object' && 'viewVersionId' in cursor && cursor.viewVersionId != null
}

function hasLegacyCompression(graph: ContextWorkspaceGraph): boolean {
  const legacy = graph as ContextWorkspaceGraph & {
    folds?: Record<string, unknown>
    viewCommits?: Record<string, unknown>
    branchHeads?: Record<string, { viewVersionId?: unknown }>
  }
  return Object.keys(legacy.folds ?? {}).length > 0
    || Object.keys(legacy.viewCommits ?? {}).length > 0
    || Object.values(legacy.branchHeads ?? {}).some(hasLegacyViewCursor)
    || hasLegacyViewCursor(graph.activeCursor)
    || Object.values(graph.placements).some((placement) => (
      placement && 'foldedPlacementIds' in placement && Array.isArray(placement.foldedPlacementIds)
      && placement.foldedPlacementIds.length > 0
    ))
}

export function validateWorkspaceGraph(
  graph: ContextWorkspaceGraph,
  readBody?: (nodeId: string) => LoadedNodeContent | undefined,
  options?: { skipBodyValidationNodeIds?: ReadonlySet<string> },
): void {
  const issues: string[] = []

  if (!graph || typeof graph !== 'object') {
    throw new ContextValidationError(['graph must be an object'])
  }
  if (graph.version !== CONTEXT_GRAPH_VERSION) {
    issues.push(`unsupported graph version: ${String((graph as { version?: unknown }).version)}`)
  }
  if (typeof graph.id !== 'string' || graph.id.length === 0) {
    issues.push('graph.id must be a non-empty string')
  }
  if (typeof graph.title !== 'string') {
    issues.push('graph.title must be a string')
  }
  if (!graph.nodes || typeof graph.nodes !== 'object') {
    issues.push('graph.nodes must be an object')
  }
  if (!graph.placements || typeof graph.placements !== 'object') {
    issues.push('graph.placements must be an object')
  }
  if (!graph.slices || typeof graph.slices !== 'object') {
    issues.push('graph.slices must be an object')
  }
  if (graph.nextSlotSeq !== undefined && !isValidSlotSeq(graph.nextSlotSeq)) {
    issues.push(
      `graph.nextSlotSeq must be a safe positive integer < Number.MAX_SAFE_INTEGER (got ${String(graph.nextSlotSeq)})`,
    )
  }
  if (issues.length > 0) {
    throw new ContextValidationError(issues)
  }

  if (hasLegacyCompression(graph)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])

  const seenSlotIds = new Map<string, string>()
  const checkSlotId = (slotId: unknown, owner: string): void => {
    if (!isValidSlotId(slotId)) {
      issues.push(`${owner} has invalid slotId "${String(slotId)}"`)
      return
    }
    const existingOwner = seenSlotIds.get(slotId)
    if (existingOwner !== undefined) {
      issues.push(`duplicate slotId "${slotId}" shared by ${existingOwner} and ${owner}`)
      return
    }
    seenSlotIds.set(slotId, owner)
  }

  // Validate nodes
  for (const [id, node] of Object.entries(graph.nodes)) {
    if (!node || typeof node !== 'object') {
      issues.push(`node "${id}" must be an object`)
      continue
    }
    if (node.id !== id) {
      issues.push(`node key "${id}" does not match node.id "${node.id}"`)
    }
    if (!VALID_KINDS.has(node.kind)) {
      issues.push(`node "${id}" has invalid kind "${String(node.kind)}"`)
    }
    if (node.bodyFile !== undefined && (node.bodyFile.startsWith('/') || node.bodyFile.includes('..'))) {
      issues.push(`node "${id}" has unsafe bodyFile path "${node.bodyFile}"`)
    }
    if (node.sources !== undefined) {
      if (!Array.isArray(node.sources)) {
        issues.push(`node "${id}" sources must be an array`)
      } else {
        for (let i = 0; i < node.sources.length; i += 1) {
          const sourceId = node.sources[i]
          if (typeof sourceId !== 'string' || sourceId.length === 0) {
            issues.push(`node "${id}" source at index ${i} must be a non-empty string`)
          } else if (sourceId === id) {
            issues.push(`node "${id}" cannot cite itself in sources`)
          } else if (!graph.nodes[sourceId]) {
            issues.push(`node "${id}" cites missing source node "${sourceId}"`)
          }
        }
      }
    }
    if (node.children !== undefined) {
      if (node.kind !== 'container') {
        issues.push(`non-container node "${id}" cannot define children`)
      }
      if (!Array.isArray(node.children)) {
        issues.push(`container "${id}" children must be an array`)
      } else {
        for (let i = 0; i < node.children.length; i += 1) {
          const childId = node.children[i]
          if (typeof childId !== 'string' || childId.length === 0) {
            issues.push(`container "${id}" child at index ${i} must be a non-empty string`)
          } else if (!graph.nodes[childId]) {
            issues.push(`container "${id}" references missing child node "${childId}"`)
          }
        }
      }
    }
    if (node.childSlotIds !== undefined) {
      if (node.kind !== 'container') {
        issues.push(`non-container node "${id}" cannot define childSlotIds`)
      } else if (!Array.isArray(node.childSlotIds)) {
        issues.push(`container "${id}" childSlotIds must be an array`)
      } else {
        const expectedLen = Array.isArray(node.children) ? node.children.length : 0
        if (node.childSlotIds.length !== expectedLen) {
          issues.push(
            `container "${id}" childSlotIds length (${node.childSlotIds.length}) must match children length (${expectedLen})`,
          )
        }
        for (let i = 0; i < node.childSlotIds.length; i += 1) {
          checkSlotId(node.childSlotIds[i], `container "${id}" child[${i}]`)
        }
      }
    }
    if (node.compression !== undefined) {
      const compression = node.compression
      const owner = `container "${id}" compression`
      if (node.kind !== 'container') {
        issues.push(`non-container node "${id}" cannot define compression`)
      } else if (!compression || typeof compression !== 'object' || Array.isArray(compression)) {
        issues.push(`${owner} must be an object`)
      } else {
        const slots = Array.isArray(node.childSlotIds) ? node.childSlotIds : []
        const children = Array.isArray(node.children) ? node.children : []
        if (!isValidSlotId(compression.summarySlotId) || compression.summarySlotId !== slots[0]) {
          issues.push(`${owner} summarySlotId must reference its first child slot`)
        } else if (graph.nodes[children[0]!]?.kind !== 'context') {
          issues.push(`${owner} summarySlotId must reference a context node`)
        }
        if (!Array.isArray(compression.frozenSlotIds) || compression.frozenSlotIds.length === 0) {
          issues.push(`${owner} frozenSlotIds must be a non-empty array`)
        } else {
          const directSlots = new Set(slots)
          const seen = new Set<string>()
          for (const frozenSlotId of compression.frozenSlotIds) {
            if (!isValidSlotId(frozenSlotId) || !directSlots.has(frozenSlotId)) {
              issues.push(`${owner} frozenSlotId "${String(frozenSlotId)}" must reference a direct child slot`)
            } else if (frozenSlotId === compression.summarySlotId) {
              issues.push(`${owner} cannot freeze its summary slot "${frozenSlotId}"`)
            } else if (seen.has(frozenSlotId)) {
              issues.push(`${owner} has duplicate frozenSlotId "${frozenSlotId}"`)
            }
            seen.add(frozenSlotId)
          }
        }
      }
    }
    if (node.stepId !== undefined && (typeof node.stepId !== 'string' || node.stepId.trim().length === 0)) {
      issues.push(`node "${id}" stepId must be a non-empty string`)
    }
    if (node.autoGroup !== undefined && node.kind !== 'container') {
      issues.push(`non-container node "${id}" cannot define autoGroup`)
    }
    if (node.messageRole !== undefined && node.messageRole !== 'user' && node.messageRole !== 'developer') {
      issues.push(`node "${id}" has invalid messageRole "${String(node.messageRole)}"`)
    }
    if (node.kind === 'file-ref') {
      if (!node.fileRef?.path) {
        issues.push(`file-ref node "${id}" requires fileRef.path`)
      }
      if (node.fileRef && node.fileRef.mode !== 'live' && node.fileRef.mode !== 'snapshot') {
        issues.push(`file-ref node "${id}" has invalid mode "${String(node.fileRef.mode)}"`)
      }
    }
    if (node.kind === 'tool-exchange' && readBody && !options?.skipBodyValidationNodeIds?.has(id)) {
      const body = readBody(id)
      if (!body?.toolExchange) {
        issues.push(`tool-exchange node "${id}" is missing its toolExchange body`)
      } else {
        issues.push(...validateToolExchangeBody(id, body.toolExchange))
      }
    }
    if (node.kind === 'tool-pair') {
      if (!node.bodyFile) {
        issues.push(`tool-pair node "${id}" requires a bodyFile`)
      }
      if (readBody && !options?.skipBodyValidationNodeIds?.has(id)) {
        const body = readBody(id)
        if (!body?.toolPair) {
          issues.push(`tool-pair node "${id}" is missing its toolPair body`)
        } else {
          issues.push(...validateToolPairBody(id, body.toolPair))
        }
      }
    }
  }

  // Detect container cycles
  const containerVisit = new Map<string, 'visiting' | 'done'>()
  const visitContainer = (id: string) => {
    const state = containerVisit.get(id)
    if (state === 'done') return
    if (state === 'visiting') {
      issues.push(`container cycle detected at node "${id}"`)
      return
    }
    containerVisit.set(id, 'visiting')
    const node = graph.nodes[id]
    if (Array.isArray(node?.children)) {
      for (const childId of node.children) {
        if (typeof childId === 'string' && graph.nodes[childId]?.kind === 'container') {
          visitContainer(childId)
        }
      }
    }
    containerVisit.set(id, 'done')
  }
  for (const node of Object.values(graph.nodes)) {
    if (node.kind === 'container') visitContainer(node.id)
  }

  // Validate placements and detect parent cycles
  for (const [id, placement] of Object.entries(graph.placements)) {
    if (!placement || typeof placement !== 'object') {
      issues.push(`placement "${id}" must be an object`)
      continue
    }
    if (placement.id !== id) {
      issues.push(`placement key "${id}" does not match placement.id "${placement.id}"`)
    }
    if (!graph.nodes[placement.nodeId]) {
      issues.push(`placement "${id}" references missing node "${placement.nodeId}"`)
    }
    if (placement.parentId !== null && !graph.placements[placement.parentId]) {
      issues.push(`placement "${id}" references missing parent placement "${placement.parentId}"`)
    }
    if (placement.slotId !== undefined) {
      checkSlotId(placement.slotId, `placement "${id}"`)
    }
    const seen = new Set<string>([id])
    let cursor = placement.parentId
    while (cursor !== null) {
      if (seen.has(cursor)) {
        issues.push(`placement parent cycle detected involving "${id}"`)
        break
      }
      seen.add(cursor)
      cursor = graph.placements[cursor]?.parentId ?? null
    }
  }

  // Validate slices
  for (const [id, slice] of Object.entries(graph.slices)) {
    if (!slice || typeof slice !== 'object') {
      issues.push(`slice "${id}" must be an object`)
      continue
    }
    if (slice.id !== id) {
      issues.push(`slice key "${id}" does not match slice.id "${slice.id}"`)
    }
    if (!Array.isArray(slice.nodeIds)) {
      issues.push(`slice "${id}" nodeIds must be an array`)
      continue
    }
    for (const nodeId of slice.nodeIds) {
      if (!graph.nodes[nodeId]) {
        issues.push(`slice "${id}" references missing node "${nodeId}"`)
      }
    }
    if (slice.itemSlotIds !== undefined) {
      if (!Array.isArray(slice.itemSlotIds)) {
        issues.push(`slice "${id}" itemSlotIds must be an array`)
      } else {
        if (slice.itemSlotIds.length !== slice.nodeIds.length) {
          issues.push(
            `slice "${id}" itemSlotIds length (${slice.itemSlotIds.length}) must match nodeIds length (${slice.nodeIds.length})`,
          )
        }
        for (let i = 0; i < slice.itemSlotIds.length; i += 1) {
          checkSlotId(slice.itemSlotIds[i], `slice "${id}" item[${i}]`)
        }
      }
    }
  }

  // Validate activeCursor
  if (!graph.activeCursor || typeof graph.activeCursor !== 'object') {
    issues.push('graph.activeCursor is required')
  } else if (graph.activeCursor.kind === 'placement') {
    if (!graph.placements[graph.activeCursor.placementId]) {
      issues.push(`activeCursor references missing placement "${graph.activeCursor.placementId}"`)
    }
  } else if (graph.activeCursor.kind === 'slice') {
    if (!graph.slices[graph.activeCursor.sliceId]) {
      issues.push(`activeCursor references missing slice "${graph.activeCursor.sliceId}"`)
    }
  } else if (graph.activeCursor.kind !== 'empty') {
    issues.push(`activeCursor has unknown kind "${String((graph.activeCursor as { kind?: unknown }).kind)}"`)
  }

  if (issues.length > 0) {
    throw new ContextValidationError(issues)
  }
}
