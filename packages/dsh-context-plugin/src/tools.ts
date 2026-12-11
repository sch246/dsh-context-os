import type { ContextNodeKind } from '@dsh-context-os/context-store'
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

export function createContextTools(manager: DshContextManager) {
  return [
    {
      name: 'context_map',
      description:
        'Inspect a compact, low-token map of the current mutable ContextOS workspace: active branch chain (including nested container children with their independent short slotIds and container token rollups), per-node token estimates, tool callIds (ready for context_prune_tool), KV cache reuse, and relative file paths under workspaceDir (which you can read/edit directly or mutate via context_* tools).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          includeOmitted: {
            type: 'boolean',
            description: 'Include omitted/folded placements in the listing (default false to save tokens).',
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
      name: 'context_fold',
      description:
        'Fold a contiguous span of placements and/or active folds into a concise branch-tail summary block while retaining pinned items and full provenance (reversible via context_unfold).',
      parameters: {
        type: 'object',
        additionalProperties: false,
        required: ['summaryTitle', 'summaryText'],
        properties: {
          placementIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Ordered contiguous placement IDs along the active branch.',
          },
          foldIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional active fold IDs to include in a nested fold.',
          },
          targetIds: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional ordered active view target IDs (placementId or foldId) to fold together.',
          },
          summaryTitle: { type: 'string', description: 'Short title for the folded summary node.' },
          summaryText: { type: 'string', description: 'Concise distilled summary text.' },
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
          placementIds?: string[]
          foldIds?: string[]
          targetIds?: string[]
          summaryTitle: string
          summaryText: string
        },
        exec?: ExecContext,
      ) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const hasPlacements = Array.isArray(args.placementIds) && args.placementIds.length > 0
        const hasFolds = Array.isArray(args.foldIds) && args.foldIds.length > 0
        const hasTargets = Array.isArray(args.targetIds) && args.targetIds.length > 0
        if (!hasPlacements && !hasFolds && !hasTargets) {
          throw new Error('context_fold requires at least one of placementIds, foldIds, or targetIds')
        }
        const store = manager.getStore(sessionId)
        const res = store.applyOp({
          type: 'range.fold',
          ...(hasPlacements ? { placementIds: args.placementIds! } : {}),
          ...(hasFolds ? { foldIds: args.foldIds! } : {}),
          ...(hasTargets ? { targetIds: args.targetIds! } : {}),
          summaryTitle: args.summaryTitle,
          summaryText: args.summaryText,
        })
        const foldId = res.meta?.foldId ?? res.createdId
        const coveredCount = res.meta?.coveredCount ?? args.placementIds?.length ?? args.targetIds?.length ?? 0
        return textResult(
          `Folded ${coveredCount} items into fold ${foldId}.`,
          {
            ok: true,
            foldId,
            summaryPlacementId: res.createdId,
            ...(res.meta?.summaryNodeId !== undefined ? { summaryNodeId: res.meta.summaryNodeId } : {}),
            ...(res.meta?.coveredCount !== undefined ? { coveredCount: res.meta.coveredCount } : {}),
            ...(res.meta?.pinnedCount !== undefined ? { pinnedCount: res.meta.pinnedCount } : {}),
          },
        )
      },
    },
    {
      name: 'context_unfold',
      description: 'Reversibly unfold a branch-tail fold (by foldId) or legacy summary placement (by summaryPlacementId) back to its original items.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          foldId: { type: 'string', description: 'The branch-tail fold ID to unfold on the active branch.' },
          summaryPlacementId: { type: 'string', description: 'Legacy summary placement ID (or fold ID) to unfold.' },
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
      async execute(args: { foldId?: string; summaryPlacementId?: string }, exec?: ExecContext) {
        const sessionId = requireSessionId(exec)
        await manager.assertWritable(sessionId)
        const targetId = args.foldId?.trim() || args.summaryPlacementId?.trim()
        if (!targetId) {
          throw new Error('context_unfold requires foldId or summaryPlacementId')
        }
        const store = manager.getStore(sessionId)
        const res = store.applyOp({
          type: 'range.unfold',
          ...(args.foldId ? { foldId: args.foldId } : {}),
          ...(args.summaryPlacementId ? { summaryPlacementId: args.summaryPlacementId } : {}),
        })
        return textResult(
          `Unfolded ${res.meta?.unfoldedFoldId ?? targetId}.`,
          {
            ok: true,
            ...(res.meta?.unfoldedFoldId !== undefined ? { unfoldedFoldId: res.meta.unfoldedFoldId } : {}),
            ...(res.meta?.restoredCount !== undefined ? { restoredCount: res.meta.restoredCount } : {}),
            ...(res.meta?.missingSourceCount !== undefined ? { missingSourceCount: res.meta.missingSourceCount } : {}),
          },
        )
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
        'Read-only full-text search across the current ContextOS workspace (powered by SQLite FTS5 trigram index + substring fallback). Returns matching nodes, active view status, real per-occurrence edge short slotIds (including container child slots and slice item slots), owner placement/child path metadata, and snippets.',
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
            description: 'Search entire workspace ("all", default) or only nodes in the active view ("active").',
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
