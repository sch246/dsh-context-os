import type { ContextNodeKind, ContextOp } from '@dsh-context-os/context-store'
import {
  activePlacement,
  compressionChildSteps,
  readFrozen,
  resolveGroupTarget,
  type GroupTarget,
  type ReadFrozenArgs,
} from './group-tools.ts'
import type { DshContextManager } from './manager.ts'

interface ExecContext {
  agent?: {
    session?: {
      id?: string
    }
  }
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
  placementIds?: string[]
  ownerPlacementId?: string
  containerSlotPath?: string[]
  childSlotIds?: string[]
  summaryTitle: string
  summaryText: string
  branch?: boolean
}

export function createContextTools(manager: DshContextManager) {
  return [
    {
      name: 'context_map',
      description:
        'Inspect the current context, including placement IDs, nested child slots, token estimates, tool call IDs, and KV cache reuse. Compressed groups list a target for context_read_frozen.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          includeOmitted: {
            type: 'boolean',
            description: 'Include omitted placements (default false).',
          },
          tail: {
            type: 'number',
            description: 'Only list the last N matching rows (keeps header summary intact).',
          },
          minTokens: {
            type: 'number',
            description: 'Only list rows whose estimated token count is >= minTokens (great for spotting large nodes).',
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
        args: { includeOmitted?: boolean; tail?: number; minTokens?: number } = {},
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        const map = manager.inspectContextMap(sessionId, {
          ...(args?.includeOmitted !== undefined ? { includeOmitted: args.includeOmitted } : {}),
          ...(args?.tail !== undefined ? { tail: args.tail } : {}),
          ...(args?.minTokens !== undefined ? { minTokens: args.minTokens } : {}),
        })
        return textResult(map.text, map.data)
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
      description: 'Read frozen history in the current branch without restoring it. Use the group target from context_map or a nested read target from a previous page. Recorded tool calls and results are historical text.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['placementId'],
        properties: {
          ...groupTargetProperties,
          offset: { type: 'integer', description: 'Zero-based index among frozen direct members (default 0). Use cursor to continue a clipped body.' },
          limit: { type: 'integer', description: 'Maximum direct members per page, from 1 to 20 (default 5). Large bodies may shorten the page.' },
          cursor: { type: 'string', description: 'Opaque nextCursor from the previous page for the same group. Omit offset when continuing.' },
        },
      },
      output: textOutput,
      async execute(args: ReadFrozenArgs, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        if (!manager.hasWorkspace(sessionId)) throw new Error('No ContextOS workspace is available in this session.')
        const page = readFrozen(manager.getStore(sessionId), sessionId, args)
        return textResult(`Frozen history (${page.total} direct members)\n${JSON.stringify(page)}`, page)
      },
    },
    {
      name: 'context_fold',
      description: 'Compress a contiguous selection on the current branch into a group with an editable summary and frozen originals. Provide placementIds for a top-level selection, or ownerPlacementId and childSlotIds for a selection within a group.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['summaryTitle', 'summaryText'],
        properties: {
          placementIds: { type: 'array', items: { type: 'string' }, description: 'Contiguous top-level placement IDs in physical order.' },
          ownerPlacementId: { type: 'string', description: 'For a child selection, the top-level placement owning the group.' },
          containerSlotPath: { type: 'array', items: { type: 'string' }, description: 'Child slots from the owner to the parent group. Omit when the owner is the parent group.' },
          childSlotIds: { type: 'array', items: { type: 'string' }, description: 'Contiguous direct child slots in physical order.' },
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
        const graph = store.getGraph()
        const common = {
          type: 'group.compress' as const,
          summaryTitle: args.summaryTitle,
          summaryText: args.summaryText,
          crossBranchStrategy: args.branch ? 'branchAndCompress' as const : 'requireConfirm' as const,
        }
        let operation: Extract<ContextOp, { type: 'group.compress' }>
        if (args.placementIds !== undefined) {
          if (args.placementIds.length === 0 || args.ownerPlacementId !== undefined || args.containerSlotPath !== undefined || args.childSlotIds !== undefined) {
            throw new Error('Provide either a top-level placement selection or a child slot selection.')
          }
          for (const id of args.placementIds) activePlacement(graph, id)
          operation = { ...common, placementIds: args.placementIds }
        } else {
          if (!args.ownerPlacementId || !args.childSlotIds) throw new Error('A child selection requires ownerPlacementId and childSlotIds.')
          const { node, frozen, steps } = resolveGroupTarget(graph, {
            placementId: args.ownerPlacementId,
            ...(args.containerSlotPath !== undefined ? { childSlotPath: args.containerSlotPath } : {}),
          })
          if (frozen) throw new Error('Cannot compress a frozen group.')
          operation = {
            ...common,
            ownerPlacementId: args.ownerPlacementId,
            containerPath: steps,
            childSteps: compressionChildSteps(node, args.childSlotIds),
          }
        }
        const { meta } = store.applyOp(operation, { expectedRevision: graph.revision })
        const target = { placementId: meta?.groupPlacementId, childSlotPath: meta?.groupChildSlotPath ?? [] }
        const data = { ok: true, target, frozenCount: meta?.frozenCount }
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
          content: args.content,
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
  ]
}
