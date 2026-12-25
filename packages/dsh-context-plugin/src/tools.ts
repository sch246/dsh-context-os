import type { ContextNodeKind, ContextWorkspaceStore } from '@dsh-context-os/context-store'
import {
  readFrozen,
  resolveGroupTarget,
  type GroupTarget,
  type ReadFrozenArgs,
} from './group-tools.ts'
import { resolveFoldRange, type FoldSnapshot } from './fold-range.ts'
import { renderRead, renderSessions, type ReadOptions, type WorkspaceOptions } from './reading.ts'
import type { DshContextManager } from './manager.ts'

interface ExecContext {
  agent?: {
    session?: {
      id?: string
      header?: { cwd?: string }
    }
  }
}

function readingCwd(manager: DshContextManager, exec?: ExecContext): string {
  const session = exec?.agent?.session
  const cwd = session?.header?.cwd || (session?.id && manager.readingProjectRoot(session.id))
  if (!cwd) throw new Error('Reading requires a session working directory.')
  return cwd
}

function requireSessionId(exec: ExecContext | undefined): string {
  const id = exec?.agent?.session?.id
  if (!id) throw new Error('context_* tools require an active agent session')
  return id
}

function toLosslessJson(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value))
}

function textResult(text: string, data: unknown) {
  return {
    text,
    data: toLosslessJson(data),
  }
}

const groupTargetProperties = {
  placementId: { type: 'string', description: 'Top-level placement ID on the active branch.' },
  childSlotPath: {
    type: 'array',
    items: { type: 'string' },
    description: 'Ordered direct child slot IDs from the placement to the group. Omit for a top-level group.',
  },
}

const textOutput = {
  schema: {
    type: 'object',
    additionalProperties: false,
    required: ['text', 'data'],
    properties: { text: { type: 'string' }, data: { type: 'object' } },
  },
  render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
}

type CompressArgs = {
  start: string
  end: string
  summaryTitle: string
  summaryText: string
  branch?: boolean
}

export function createContextTools(manager: DshContextManager) {
  const foldMaps = new WeakMap<ContextWorkspaceStore, FoldSnapshot>()
  return [
    {
      name: 'context_map',
      description:
        'Map [slot] placement, nested slots, tokens, calls, KV reuse and context_read_frozen targets.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          detailed: {
            type: 'boolean',
            description: 'Add node IDs, paths, full titles and slices.',
          },
          includeOmitted: {
            type: 'boolean',
            description: 'Include omitted placements.',
          },
          tail: {
            type: 'number',
            description: 'Last N matching rows.',
          },
          minTokens: {
            type: 'number',
            description: 'Minimum estimated tokens per row.',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: {
            text: { type: 'string' },
            data: { type: 'object' },
          },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: { includeOmitted?: boolean; tail?: number; minTokens?: number; detailed?: boolean } = {},
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        const store = manager.getStore(sessionId)
        return store.runInReadSnapshot(() => {
          const map = manager.inspectContextMap(sessionId, args)
          foldMaps.set(store, map.snapshot)
          return textResult(map.text, map.data)
        })
      },
    },
    {
      name: 'context_edit',
      description:
        'Edit a context node title, text, or managed policy (auto/locked), including assistant and reasoning nodes. Automatically strips stale provider thought signatures when assistant or reasoning text changes.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['nodeId'],
        properties: {
          nodeId: { type: 'string', description: 'Target node ID from context_map.' },
          placementId: { type: 'string', description: 'Optional placement ID on the active branch for CoW isolation.' },
          title: { type: 'string', description: 'Optional updated node title.' },
          text: { type: 'string', description: 'Optional replacement body text.' },
          managed: {
            type: 'string',
            enum: ['auto', 'locked'],
            description: 'Optional managed policy for legacy auto-managed nodes.',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: {
            text: { type: 'string' },
            data: { type: 'object' },
          },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: { nodeId: string; placementId?: string; title?: string; text?: string; managed?: 'auto' | 'locked' },
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        const res = store.applyOp({
          type: 'node.edit',
          nodeId: args.nodeId,
          ...(args.placementId !== undefined ? { placementId: args.placementId } : {}),
          ...(args.title !== undefined ? { title: args.title } : {}),
          ...(args.text !== undefined ? { text: args.text } : {}),
          ...(args.managed !== undefined ? { managed: args.managed } : {}),
        })
        const effectiveNodeId = res.createdId ?? args.nodeId
        const summary = { ok: true, nodeId: effectiveNodeId, bodyFile: store.getNodeFilePath(effectiveNodeId) }
        return textResult(`Updated node ${effectiveNodeId}.`, summary)
      },
    },
    {
      name: 'context_omit',
      description:
        'Hide a placement from the model-visible context without deleting its node (reversible via context_restore).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['placementId'],
        properties: {
          placementId: { type: 'string', description: 'Placement ID to omit.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(args: { placementId: string }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        store.applyOp({ type: 'placement.omit', placementId: args.placementId })
        return textResult(`Omitted placement ${args.placementId} from active context.`, {
          ok: true,
          placementId: args.placementId,
        })
      },
    },
    {
      name: 'context_restore',
      description: 'Restore a previously omitted placement back into the model-visible context.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['placementId'],
        properties: {
          placementId: { type: 'string', description: 'Placement ID to restore.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(args: { placementId: string }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        store.applyOp({ type: 'placement.restore', placementId: args.placementId })
        return textResult(`Restored placement ${args.placementId} to active context.`, {
          ok: true,
          placementId: args.placementId,
        })
      },
    },
    {
      name: 'context_read_frozen',
      description: 'Read frozen/projected history in the current workspace without restoring it or bumping revision. Pass either `callId` (for L1-archived/projected tool results or folded call arguments) or `placementId` (for a compressed group from context_map). Supports literal `query` search with line numbers, `lines: [start, end]`, `view: "skeleton"` (JSON structure / outline), and `cursor` pagination.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ...groupTargetProperties,
          callId: { type: 'string', description: 'Stable tool callId of a projected/archived tool output or folded call arguments.' },
          target: { type: 'string', enum: ['result', 'arguments', 'both'], description: 'In callId mode: which side to inspect (default "result").' },
          query: { type: 'string', description: 'Case-insensitive literal search query returning matching lines with line numbers and surrounding context.' },
          contextLines: { type: 'integer', description: 'Surrounding context lines around each query match (0-10, default 2).' },
          lines: {
            type: 'array',
            items: { type: 'integer' },
            minItems: 2,
            maxItems: 2,
            description: '1-indexed inclusive line range [start, end] to read with line numbers.',
          },
          view: { type: 'string', enum: ['text', 'skeleton'], description: '"text" (default) or "skeleton" (JSON structural view / code outline).' },
          offset: { type: 'integer', description: 'Zero-based index among frozen direct members in group mode (default 0). Use cursor to continue a clipped body.' },
          limit: { type: 'integer', description: 'Maximum direct members per page in group mode, from 1 to 20 (default 5). Large bodies may shorten the page.' },
          cursor: { type: 'string', description: 'Opaque nextCursor from the previous page. Omit offset when continuing.' },
        },
      },
      output: textOutput,
      async execute(args: ReadFrozenArgs, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        if (!manager.hasWorkspace(sessionId)) throw new Error('No ContextOS workspace is available in this session.')
        const page = readFrozen(manager.getStore(sessionId), sessionId, args)
        if ('callId' in page) {
          manager.recordFrozenReadback(sessionId, {
            callId: page.callId,
            toolName: page.toolName,
            target: page.target,
            hadQuery: Boolean(args.query),
            hadLines: Array.isArray(args.lines),
          })
          return textResult(
            `Frozen tool ${page.target} for callId=${page.callId} (${page.toolName}, ${page.totalLines} lines)\n${JSON.stringify(page)}`,
            page,
          )
        }
        return textResult(`Frozen history (${page.total} direct members)\n${JSON.stringify(page)}`, page)
      },
    },
    {
      name: 'context_fold',
      description: 'Compress an inclusive range on the active branch. Use known slot IDs directly or look them up with context_map. Filters only affect what the map shows. The range includes intervening rows hidden by filters. Use the first and last bracketed slot IDs in display order, never numeric order. Both must be top-level or direct siblings in one group. Set start=end for one item.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['start', 'end', 'summaryTitle', 'summaryText'],
        properties: {
          start: { type: 'string', description: 'First slot ID, e.g. c70, without brackets.' },
          end: { type: 'string', description: 'Last slot ID, inclusive, e.g. c82.' },
          summaryTitle: { type: 'string', description: 'Short title for the summary.' },
          summaryText: { type: 'string', description: 'Distilled summary of the content being compressed.' },
          branch: { type: 'boolean', description: 'Allow a new branch when the selection shares history. Without it, an operation affecting other branches is rejected.' },
        },
      },
      output: textOutput,
      async execute(args: CompressArgs, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        if (!args.summaryText?.trim()) throw new Error('context_fold requires a non-empty summaryText.')
        const store = manager.getStore(sessionId)
        if (typeof args.start !== 'string' || typeof args.end !== 'string' ||
            ['placementIds', 'childSlotIds', 'ownerPlacementId', 'containerSlotPath'].some(key => key in args)) {
          throw new Error('context_fold requires start and end slot IDs. ID lists are no longer supported.')
        }
        const { revision, range } = store.runInReadSnapshot(() => {
          const graph = store.getGraph()
          const current = manager.inspectContextMap(sessionId).snapshot
          return {
            revision: graph.revision,
            range: resolveFoldRange(graph, foldMaps.get(store), current, args.start, args.end),
          }
        })
        const { meta } = store.applyOp({
          type: 'group.compress',
          ...range,
          summaryTitle: args.summaryTitle,
          summaryText: args.summaryText,
          crossBranchStrategy: args.branch ? 'branchAndCompress' : 'requireConfirm',
        }, { expectedRevision: revision })
        manager.recordPlacementRemap(sessionId, store, meta?.placementRemap)
        const target = { placementId: meta?.groupPlacementId, childSlotPath: meta?.groupChildSlotPath ?? [] }
        const data = { ok: true, start: args.start, end: args.end, target, frozenCount: meta?.frozenCount }
        return textResult(`Compressed group. ${JSON.stringify(data)}`, data)
      },
    },
    {
      name: 'context_unfold',
      description: 'Restore a compressed group on the current branch and remove its summary, including any summary edits.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['placementId'],
        properties: {
          ...groupTargetProperties,
          dissolve: { type: 'boolean', description: 'Also dissolve the restored group (default false).' },
          branch: { type: 'boolean', description: 'Allow a new branch when the group shares history. Without it, an operation affecting other branches is rejected.' },
        },
      },
      output: textOutput,
      async execute(args: GroupTarget & { dissolve?: boolean; branch?: boolean }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        const graph = store.getGraph()
        const { node, frozen } = resolveGroupTarget(graph, args)
        if (frozen) throw new Error('Cannot decompress a frozen group. Restore its enclosing group first.')
        if (!node.compression) throw new Error('The selected group is not compressed.')
        const { meta } = store.applyOp({
          type: 'group.decompress',
          placementId: args.placementId,
          ...(args.childSlotPath !== undefined ? { childSlotPath: args.childSlotPath } : {}),
          dissolve: args.dissolve ?? false,
          crossBranchStrategy: args.branch ? 'branchAndDecompress' : 'requireConfirm',
        }, { expectedRevision: graph.revision })
        manager.recordPlacementRemap(sessionId, store, meta?.placementRemap)
        const data = {
          ok: true,
          restoredCount: meta?.restoredCount,
          dissolved: args.dissolve ?? false,
          ...(!args.dissolve && meta?.groupPlacementId !== undefined ? {
            target: { placementId: meta.groupPlacementId, childSlotPath: meta.groupChildSlotPath ?? [] },
          } : {}),
        }
        return textResult(`Restored group members. ${JSON.stringify(data)}`, data)
      },
    },
    {
      name: 'context_prune_tool',
      description:
        'Replace a verbose tool result inside a tool-pair or tool-exchange node with a concise distilled output while keeping tool_call/tool_result pairing valid and preserving step replayState.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['nodeId', 'callId', 'content'],
        properties: {
          nodeId: { type: 'string', description: 'tool-pair or tool-exchange node ID.' },
          placementId: { type: 'string', description: 'Optional placement ID on the active branch for CoW isolation.' },
          callId: { type: 'string', description: 'Exact callId inside the tool-pair or tool-exchange node.' },
          content: { type: 'string', description: 'Replacement concise result text.' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(args: { nodeId: string; placementId?: string; callId: string; content: string }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        const res = store.applyOp({
          type: 'tool.rewriteResult',
          nodeId: args.nodeId,
          ...(args.placementId !== undefined ? { placementId: args.placementId } : {}),
          callId: args.callId,
          projection: {
            text: args.content,
            rule: 'prune',
          },
          pruned: true,
        })
        const effectiveNodeId = res.createdId ?? args.nodeId
        return textResult(`Pruned tool result ${args.callId} on node ${effectiveNodeId}.`, { ok: true, nodeId: effectiveNodeId })
      },
    },
    {
      name: 'context_pin',
      description: 'Pin or unpin a high-value node so compaction policies preserve it.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['nodeId', 'pinned'],
        properties: {
          nodeId: { type: 'string' },
          pinned: { type: 'boolean' },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(args: { nodeId: string; pinned: boolean }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        store.applyOp({ type: 'node.setPinned', nodeId: args.nodeId, pinned: args.pinned })
        return textResult(`Set pinned=${String(args.pinned)} on node ${args.nodeId}.`, { ok: true })
      },
    },
    {
      name: 'context_undo',
      description: 'Undo the last structural context operation on this session workspace.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {},
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(_args: unknown, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        const ok = store.undo()
        if (ok) manager.reconcileActiveCursorsAfterUndo(sessionId, store)
        return textResult(ok ? 'Undid last context operation.' : 'Nothing to undo.', { ok })
      },
    },
    {
      name: 'context_branch',
      description:
        'Create a zero-copy sibling branch from an existing placement (or null for a new root), attaching either an existing nodeId or creating a new node inline.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['fromPlacementId'],
        properties: {
          fromPlacementId: {
            type: ['string', 'null'],
            description: 'Parent placement ID to branch from, or null to start a new root.',
          },
          nodeId: {
            type: 'string',
            description: 'Optional existing node ID to mount on the new branch.',
          },
          kind: {
            type: 'string',
            enum: ['user', 'assistant', 'note', 'summary', 'system'],
            description: 'Node kind when creating a new node (default "note").',
          },
          title: {
            type: 'string',
            description: 'Title when creating a new node.',
          },
          text: {
            type: 'string',
            description: 'Body text when creating a new node.',
          },
          pinned: {
            type: 'boolean',
            description: 'Optional pinned protection override when creating a new node (user nodes default to true).',
          },
          label: {
            type: 'string',
            description: 'Optional short branch label shown in branch switchers.',
          },
          moveCursor: {
            type: 'boolean',
            description: 'Switch activeCursor to the new branch immediately (default true).',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: {
          fromPlacementId: string | null
          nodeId?: string
          kind?: 'user' | 'assistant' | 'note' | 'summary' | 'system'
          title?: string
          text?: string
          pinned?: boolean
          label?: string
          moveCursor?: boolean
        },
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)
        let targetNodeId = args.nodeId
        if (!targetNodeId) {
          if (args.text === undefined && args.title === undefined) {
            throw new Error('context_branch requires either nodeId or (title/text) to create a new node')
          }
          const createdNodeId = `n_${Math.random().toString(36).slice(2, 10)}`
          const kind = args.kind ?? 'note'
          const effectivePinned = args.pinned !== undefined ? args.pinned : kind === 'user' ? true : undefined
          const branched = store.applyOps([
            {
              type: 'node.create',
              id: createdNodeId,
              kind,
              title: args.title ?? `Branch (${args.label ?? 'alt'})`,
              text: args.text ?? '',
              ...(effectivePinned !== undefined ? { pinned: effectivePinned } : {}),
            },
            {
              type: 'placement.branch',
              fromPlacementId: args.fromPlacementId,
              nodeId: createdNodeId,
              ...(args.label !== undefined ? { label: args.label } : {}),
              moveCursor: args.moveCursor ?? true,
            },
          ])
          return textResult(
            `Created branch placement ${branched.createdId} (node ${createdNodeId}) from ${args.fromPlacementId ?? 'root'}.`,
            {
              ok: true,
              placementId: branched.createdId,
              nodeId: createdNodeId,
              fromPlacementId: args.fromPlacementId,
            },
          )
        }
        const branched = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: args.fromPlacementId,
          nodeId: targetNodeId,
          ...(args.label !== undefined ? { label: args.label } : {}),
          moveCursor: args.moveCursor ?? true,
        })
        return textResult(
          `Created branch placement ${branched.createdId} (node ${targetNodeId}) from ${args.fromPlacementId ?? 'root'}.`,
          {
            ok: true,
            placementId: branched.createdId,
            nodeId: targetNodeId,
            fromPlacementId: args.fromPlacementId,
          },
        )
      },
    },
    {
      name: 'context_switch',
      description:
        'Switch the active context cursor to a specific placementId, a sliceId, or navigate between sibling branches at a fork point.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          placementId: {
            type: 'string',
            description: 'Target placement ID to activate (follows to branch tip if followTip is true).',
          },
          sliceId: {
            type: 'string',
            description: 'Target slice ID to activate as the active context view.',
          },
          siblingOf: {
            type: 'string',
            description: 'Current placement ID at a branch fork point; combine with siblingIndex or direction.',
          },
          siblingIndex: {
            type: 'number',
            description: '0-based sibling index at siblingOf.',
          },
          direction: {
            type: 'string',
            enum: ['prev', 'next'],
            description: 'Step to previous or next sibling branch at siblingOf.',
          },
          followTip: {
            type: 'boolean',
            description: 'When switching by siblingOf or placementId, automatically advance to the latest tip of that branch (default true for siblingOf, false for explicit placementId).',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: {
          placementId?: string
          sliceId?: string
          siblingOf?: string
          siblingIndex?: number
          direction?: 'prev' | 'next'
          followTip?: boolean
        } = {},
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const store = manager.getStore(sessionId)

        if (args.sliceId) {
          store.applyOp({
            type: 'cursor.set',
            cursor: { kind: 'slice', sliceId: args.sliceId },
          })
          return textResult(`Switched active cursor to slice ${args.sliceId}.`, {
            ok: true,
            cursor: { kind: 'slice', sliceId: args.sliceId },
          })
        }

        let targetPlacementId = args.placementId
        let shouldFollowTip = args.followTip ?? false

        if (args.siblingOf) {
          const sib = store.listSiblings(args.siblingOf)
          if (sib.siblings.length === 0) {
            throw new Error(`No siblings found for placement "${args.siblingOf}"`)
          }
          let idx = sib.activeIndex
          if (args.siblingIndex !== undefined) {
            idx = Math.max(0, Math.min(sib.siblings.length - 1, Math.floor(args.siblingIndex)))
          } else if (args.direction === 'prev') {
            idx = (sib.activeIndex - 1 + sib.siblings.length) % sib.siblings.length
          } else if (args.direction === 'next') {
            idx = (sib.activeIndex + 1) % sib.siblings.length
          }
          targetPlacementId = sib.siblings[idx]!.id
          shouldFollowTip = args.followTip ?? true
        }

        if (!targetPlacementId) {
          throw new Error('context_switch requires one of: placementId, sliceId, or siblingOf')
        }

        const finalPlacementId = shouldFollowTip ? store.findBranchTip(targetPlacementId) : targetPlacementId
        store.applyOp({
          type: 'cursor.set',
          cursor: { kind: 'placement', placementId: finalPlacementId },
        })
        return textResult(`Switched active cursor to placement ${finalPlacementId}.`, {
          ok: true,
          cursor: { kind: 'placement', placementId: finalPlacementId },
        })
      },
    },
    {
      name: 'context_slice',
      description:
        'Create, update, activate, list, or delete a ContextSlice — a custom ordered list of nodeIds assembled across any branches.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: {
            type: 'string',
            enum: ['list', 'create', 'set_items', 'activate', 'delete'],
          },
          sliceId: {
            type: 'string',
            description: 'Slice ID (required for set_items/activate/delete; optional custom ID for create).',
          },
          title: {
            type: 'string',
            description: 'Slice title (required for create).',
          },
          nodeIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ordered node IDs included in the slice (for create/set_items).',
          },
          activate: {
            type: 'boolean',
            description: 'Activate the newly created slice immediately (default true for create).',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: { text: { type: 'string' }, data: { type: 'object' } },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: {
          action: 'list' | 'create' | 'set_items' | 'activate' | 'delete'
          sliceId?: string
          title?: string
          nodeIds?: string[]
          activate?: boolean
        },
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        if (args.action !== 'list') {
          await manager.assertWritable(sessionId)
        }
        const store = manager.getStore(sessionId)

        if (args.action === 'list') {
          const graph = store.getGraph()
          const slices = Object.values(graph.slices).map((s) => ({
            id: s.id,
            title: s.title,
            nodeIds: s.nodeIds,
            active: graph.activeCursor.kind === 'slice' && graph.activeCursor.sliceId === s.id,
          }))
          const summary =
            slices.length === 0
              ? 'No slices in this workspace.'
              : slices.map((s) => `${s.id} (${s.active ? 'active, ' : ''}${s.nodeIds.length} nodes): ${s.title}`).join('\n')
          return textResult(summary, { slices })
        }

        if (args.action === 'create') {
          if (!args.title) throw new Error('context_slice create requires title')
          if (!args.nodeIds || args.nodeIds.length === 0) {
            throw new Error('context_slice create requires non-empty nodeIds')
          }
          const activate = args.activate ?? true
          const created = store.applyOp({
            type: 'slice.create',
            ...(args.sliceId !== undefined ? { id: args.sliceId } : {}),
            title: args.title,
            nodeIds: args.nodeIds,
            activate,
          })
          return textResult(
            `Created slice ${created.createdId} (${args.nodeIds.length} nodes)${activate ? ' and activated it' : ''}.`,
            { ok: true, sliceId: created.createdId, active: activate },
          )
        }

        if (!args.sliceId) {
          throw new Error(`context_slice ${args.action} requires sliceId`)
        }

        if (args.action === 'set_items') {
          if (!args.nodeIds) throw new Error('context_slice set_items requires nodeIds')
          store.applyOp({
            type: 'slice.setItems',
            sliceId: args.sliceId,
            nodeIds: args.nodeIds,
          })
          return textResult(`Updated slice ${args.sliceId} with ${args.nodeIds.length} nodes.`, {
            ok: true,
            sliceId: args.sliceId,
            nodeCount: args.nodeIds.length,
          })
        }

        if (args.action === 'activate') {
          store.applyOp({
            type: 'cursor.set',
            cursor: { kind: 'slice', sliceId: args.sliceId },
          })
          return textResult(`Activated slice ${args.sliceId}.`, { ok: true, sliceId: args.sliceId })
        }

        store.applyOp({ type: 'slice.delete', sliceId: args.sliceId })
        return textResult(`Deleted slice ${args.sliceId}.`, { ok: true, sliceId: args.sliceId })
      },
    },
    {
      name: 'context_sessions',
      description: 'Browse recent sessions including native history. Use short labels with context_read in the same workspace.',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          workspace: { type: 'string', description: 'Workspace path, relative to the session cwd or absolute. Defaults to the current workspace.' },
          main: { type: 'boolean', description: 'Only show main sessions.' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
          offset: { type: 'integer', minimum: 0 },
        },
      },
      output: textOutput,
      async execute(args: WorkspaceOptions = {}, exec?: ExecContext) {
        const page = await manager.listReadingSessions(readingCwd(manager, exec), args)
        return textResult(renderSessions(page), page)
      },
    },
    {
      name: 'context_read',
      description: 'Read or search across sessions without switching context. Supply session ids or exact refs from earlier results. Groups open in physical order including frozen originals. A query alone searches the workspace. Follow previous, next, parent, group and alsoAt refs to explore. Repeat to refresh.',
      parameters: {
        type: 'object', additionalProperties: false,
        properties: {
          workspace: { type: 'string', description: 'Limit to this workspace path (absolute or relative to session cwd). Omit for current workspace or a unique full session ID across workspaces.' },
          main: { type: 'boolean', description: 'Only main sessions. Use with kinds=["user"] to avoid subagent task prompts.' },
          from: { type: 'array', items: { type: 'string' }, description: 'Session ids, unique short labels or refs. Omit to search the workspace.' },
          query: { type: 'string', description: 'Case-insensitive substring. Search and surrounding rows show previews. Reopen any ref without query to read its full body.' },
          kinds: { type: 'array', items: { type: 'string' }, description: 'Filter anchors, e.g. user, summary, assistant, container, tool, tool-pair, tool-exchange, context.' },
          allBranches: { type: 'boolean', description: 'Include side branches, omitted and slices. Defaults to true for search, false for reading a session.' },
          around: { type: 'integer', minimum: 0, maximum: 50, description: 'Also show this many neighbouring rows before and after each match.' },
          limit: { type: 'integer', minimum: 1, maximum: 100, description: 'Rows per page (default 16).' },
          budget: { type: 'integer', minimum: 2, maximum: 100000, description: 'Body characters per page (default 6000).' },
          cursor: { type: 'string', description: 'Continue nextCursor with the same workspace, main, from, query, kinds, allBranches and around.' },
        },
      },
      output: textOutput,
      async execute(args: ReadOptions, exec?: ExecContext) {
        const page = await manager.readContextView(readingCwd(manager, exec), args)
        return textResult(renderRead(page), page)
      },
    },
    {
      name: 'context_search',
      description:
        'Search current or historical workspace text. Results indicate which occurrences are effective in the current context, frozen, or on another branch.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['query'],
        properties: {
          query: {
            type: 'string',
            description: 'Search query text (supports CJK and ASCII terms).',
          },
          scope: {
            type: 'string',
            enum: ['all', 'active'],
            description: 'Search the whole workspace including frozen history ("all", default), or only effective context ("active").',
          },
          kinds: {
            type: 'array',
            items: {
              type: 'string',
              enum: [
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
              ],
            },
            description: 'Optional filter restricting results to specific node kinds.',
          },
          limit: {
            type: 'number',
            description: 'Maximum number of hits to return (default 50).',
          },
        },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          required: ['text', 'data'],
          properties: {
            text: { type: 'string' },
            data: { type: 'object' },
          },
        },
        render: (_args: unknown, value: { text: string }) => [{ type: 'text', text: value.text }],
      },
      async execute(
        args: {
          query: string
          scope?: 'all' | 'active'
          kinds?: ContextNodeKind[]
          limit?: number
        },
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        const res = manager.searchContext(sessionId, args.query, {
          ...(args.scope !== undefined ? { scope: args.scope } : {}),
          ...(args.kinds !== undefined ? { kinds: args.kinds } : {}),
          ...(args.limit !== undefined ? { limit: args.limit } : {}),
        })
        return textResult(res.text, res.data)
      },
    },
    {
      name: 'context_compression_rules',
      description:
        'Inspect, add, update, or revert unified adaptive ContextOS compression rules (covering L1 ingress archive, call-side argument folding, and L2 deterministic projectors + suffix batching). Any agent or nightly reflection job may freely tune rules; regret telemetry + version history provide rollback safety.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['action'],
        properties: {
          action: { type: 'string', enum: ['get', 'update', 'revert'] },
          l1: { type: 'object', description: 'Partial L1 ingress rules (enabled, minTokens, errorMinTokens, skipTools, toolMinTokens).' },
          callFold: { type: 'object', description: 'Partial call-side folding rules (enabled, echoMinTokens, writeMinTokens, extraEchoTools, extraWriteTools, skipTools).' },
          l2: { type: 'object', description: 'Partial L2 rules (enabled, supersededRead, supersededCmd, minCandidateTokens, suffixBatchMinSaveTokens, suffixPaybackSteps, cacheWriteMultiplier).' },
          upsertCustomRules: {
            type: 'array',
            items: { type: 'object' },
            description: 'Add or update custom deterministic rules { id, enabled, toolPattern, side, minTokens, minAgeSteps, previewMaxChars?, note? }.',
          },
          removeCustomRuleIds: { type: 'array', items: { type: 'string' }, description: 'Custom rule IDs to remove.' },
          revertVersion: { type: 'integer', description: 'Target rule version for action="revert".' },
          actor: { type: 'string', description: 'Actor label (e.g. "agent", "nightly-reflection").' },
          reason: { type: 'string', description: 'Short rationale recorded in rule version history.' },
        },
      },
      output: textOutput,
      async execute(args: {
        action: 'get' | 'update' | 'revert'
        l1?: Record<string, unknown>
        callFold?: Record<string, unknown>
        l2?: Record<string, unknown>
        upsertCustomRules?: unknown[]
        removeCustomRuleIds?: string[]
        revertVersion?: number
        actor?: string
        reason?: string
      }) {
        if (args.action === 'get') {
          const rules = manager.getCompressionRules()
          return textResult(`Compression rules v${rules.version}\n${JSON.stringify(rules, null, 2)}`, rules)
        }
        if (args.action === 'revert') {
          if (typeof args.revertVersion !== 'number') {
            throw new Error('action="revert" requires numeric revertVersion.')
          }
          const rules = manager.revertCompressionRules(args.revertVersion, args.actor ?? 'agent', args.reason)
          return textResult(`Reverted compression rules to v${args.revertVersion} (now v${rules.version}).\n${JSON.stringify(rules)}`, rules)
        }
        const rules = manager.updateCompressionRules({
          ...(args.l1 !== undefined ? { l1: args.l1 as never } : {}),
          ...(args.callFold !== undefined ? { callFold: args.callFold as never } : {}),
          ...(args.l2 !== undefined ? { l2: args.l2 as never } : {}),
          ...(args.upsertCustomRules !== undefined ? { upsertCustomRules: args.upsertCustomRules as never } : {}),
          ...(args.removeCustomRuleIds !== undefined ? { removeCustomRuleIds: args.removeCustomRuleIds } : {}),
          ...(args.actor !== undefined ? { actor: args.actor } : {}),
          ...(args.reason !== undefined ? { reason: args.reason } : {}),
        })
        return textResult(`Updated compression rules to v${rules.version}.\n${JSON.stringify(rules)}`, rules)
      },
    },
    {
      name: 'context_compression_audit',
      description:
        'Read the ContextOS compression regret telemetry & L2 batch-flush completeness audit digest (human expands, silent misses, frozen readbacks, batch-flush frequency & tuning suggestions) for nightly reflection or live inspection.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          windowHours: { type: 'number', description: 'Lookback window in hours (default 24; 0 = all history).' },
          recordCheckpointNote: { type: 'string', description: 'Optional reflection audit note to log as a reflection_audit event.' },
          actor: { type: 'string', description: 'Optional actor name when logging a checkpoint.' },
        },
      },
      output: textOutput,
      async execute(args: { windowHours?: number; recordCheckpointNote?: string; actor?: string }) {
        if (args.recordCheckpointNote?.trim()) {
          manager.recordReflectionAudit(args.actor ?? 'reflection', args.recordCheckpointNote.trim())
        }
        const report = manager.getCompressionAuditReport(args.windowHours ?? 24)
        return textResult(
          `Compression audit (${report.windowHours}h, rules v${report.activeRuleVersion}, events=${report.totalEvents})\n${JSON.stringify(report, null, 2)}`,
          report,
        )
      },
    },
  ]
}
