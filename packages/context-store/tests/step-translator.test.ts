import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  ContextValidationError,
  ContextWorkspaceStore,
  INTERRUPTED_TOOL_RESULT_CONTENT,
  SqliteContextBackend,
  computeCompiledAssistantReplayHash,
  ingestModelStep,
  validateToolPairBody,
  validateWorkspaceGraph,
  type CanonicalMessage,
  type ContextNodeMeta,
  type ContextOp,
  type ToolCallEntry,
  type ToolPairBody,
  type ToolResultEntry,
} from '../src/index.ts'

function makeTempDir(prefix = 'context-store-a1-'): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

function stripNodeIds(messages: readonly CanonicalMessage[]): Array<Record<string, unknown>> {
  return messages.map((msg) => {
    const { nodeId: _ignored, ...rest } = msg
    return rest
  })
}

function appendAtoms(
  store: ContextWorkspaceStore,
  atoms: ReturnType<typeof ingestModelStep>,
): { nodeIds: string[]; placementIds: string[] } {
  const nodeIds: string[] = []
  const placementIds: string[] = []
  for (const atom of atoms) {
    const createdNode = store.applyOp({
      type: 'node.create',
      ...atom,
    })
    const nodeId = createdNode.createdId!
    const createdPlacement = store.applyOp({
      type: 'placement.append',
      nodeId,
    })
    nodeIds.push(nodeId)
    placementIds.push(createdPlacement.createdId!)
  }
  return { nodeIds, placementIds }
}

describe('A1: Atomic step splitting & pure bidirectional step translator', () => {
  it('ingestModelStep splits reasoning, assistant, and tool-pairs in order with replayState anchored on atom[0] and interrupted fallback', () => {
    const calls: ToolCallEntry[] = [
      { callId: 'call_1', name: 'read_file', arguments: '{"path":"src/a.ts"}' },
      { callId: 'call_2', name: 'run_cmd', arguments: '{"cmd":"pnpm test"}' },
    ]
    const results: ToolResultEntry[] = [
      { callId: 'call_1', name: 'read_file', content: 'export const a = 1' },
    ]
    const replayState = { provider: 'anthropic', signature: 'sig_step_1' }
    const atoms = ingestModelStep({
      turn: 2,
      step: 1,
      stepId: 'step_t2_s1',
      provider: 'anthropic',
      model: 'claude-sonnet-4',
      reasoning: 'First inspect src/a.ts then run tests.',
      assistantText: 'I will check src/a.ts and run tests.',
      toolCalls: calls,
      toolResults: results,
      toolEventMeta: {
        call_1: { meta: { durationMs: 12 } },
        call_2: { meta: { durationMs: 500 } },
      },
      replayState,
      origin: { sessionId: 'sess_1', messageId: 'msg_1', callIds: ['call_1', 'call_2'] },
      interrupted: true,
    })

    assert.equal(atoms.length, 4)
    assert.deepEqual(
      atoms.map((a) => a.kind),
      ['reasoning', 'assistant', 'tool-pair', 'tool-pair'],
    )
    assert.ok(atoms.every((a) => a.stepId === 'step_t2_s1'))
    assert.equal(atoms[0]!.title, 'Turn 2.1 思考')
    assert.equal(atoms[0]!.text, 'First inspect src/a.ts then run tests.')
    assert.equal(atoms[0]!.origin?.callIds, undefined)

    assert.equal(atoms[1]!.text, 'I will check src/a.ts and run tests.')
    assert.equal(atoms[1]!.origin?.callIds, undefined)

    // Tool pair #1 paired cleanly with only its own toolMeta & callId
    assert.deepEqual(atoms[2]!.toolPair?.call, calls[0])
    assert.deepEqual(atoms[2]!.toolPair?.result, results[0])
    assert.deepEqual(Object.keys(atoms[2]!.toolMeta ?? {}), ['call_1'])
    assert.deepEqual(atoms[2]!.origin?.callIds, ['call_1'])

    // Tool pair #2 missing result gets interrupted fallback error result
    assert.deepEqual(atoms[3]!.toolPair?.call, calls[1])
    assert.deepEqual(atoms[3]!.toolPair?.result, {
      callId: 'call_2',
      name: 'run_cmd',
      content: INTERRUPTED_TOOL_RESULT_CONTENT,
      isError: true,
    })
    assert.deepEqual(Object.keys(atoms[3]!.toolMeta ?? {}), ['call_2'])
    assert.deepEqual(atoms[3]!.origin?.callIds, ['call_2'])

    // replayState anchored strictly on atoms[0] with assistant-only hash (no tool_result)
    const expectedHash = computeCompiledAssistantReplayHash({
      reasoning: 'First inspect src/a.ts then run tests.',
      content: 'I will check src/a.ts and run tests.',
      toolCalls: calls,
    })
    assert.deepEqual(atoms[0]!.replayState, replayState)
    assert.equal(atoms[0]!.replayStateContentHash, expectedHash)
    assert.equal(atoms[1]!.replayState, undefined)
    assert.equal(atoms[2]!.replayState, undefined)
    assert.equal(atoms[3]!.replayState, undefined)

    // Pure reasoning step edge case
    const pureReasoning = ingestModelStep({
      turn: 3,
      step: 1,
      stepId: 'step_pure_r',
      reasoning: 'Only thinking here.',
      replayState: { sig: 'pure_r_sig' },
    })
    assert.equal(pureReasoning.length, 1)
    assert.equal(pureReasoning[0]!.kind, 'reasoning')
    assert.deepEqual(pureReasoning[0]!.replayState, { sig: 'pure_r_sig' })
    assert.equal(
      pureReasoning[0]!.replayStateContentHash,
      computeCompiledAssistantReplayHash({ reasoning: 'Only thinking here.' }),
    )

    // Empty step produces []
    assert.deepEqual(ingestModelStep({ stepId: 'step_empty' }), [])
    assert.throws(() => ingestModelStep({ stepId: '   ' }), /non-empty stepId/)
  })

  it('compiles adjacent same-stepId atoms to byte-identical CanonicalMessages and KV prefixHashes as legacy tool-exchange (including rich tool contentBlocks)', () => {
    const dirLegacy = makeTempDir('a1-legacy-')
    const dirAtomic = makeTempDir('a1-atomic-')
    try {
      const storeLegacy = ContextWorkspaceStore.create(dirLegacy, { id: 'ws_eq', title: 'Legacy' })
      const storeAtomic = ContextWorkspaceStore.create(dirAtomic, { id: 'ws_eq', title: 'Atomic' })

      const userText = 'Check package.json and render chart.'
      const reasoning = 'Read package.json first, then render the chart image.'
      const assistantText = 'Sure, inspecting both now.'
      const calls: ToolCallEntry[] = [
        { callId: 'c_read', name: 'read', arguments: '{"path":"package.json"}' },
        { callId: 'c_img', name: 'screenshot', arguments: '{"url":"http://example"}' },
      ]
      const results: ToolResultEntry[] = [
        { callId: 'c_read', name: 'read', content: '{"name":"demo"}' },
        { callId: 'c_img', name: 'screenshot', content: 'chart captured', isError: false },
      ]
      const imageBlocks = [
        { type: 'text', text: 'chart captured' },
        { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
      ]
      const replayState = { provider: 'google', thoughtSignature: 'opaque_sig_999' }

      // Legacy workspace: user + single tool-exchange
      const uLegacy = storeLegacy.applyOp({ type: 'node.create', kind: 'user', title: 'User', text: userText }).createdId!
      storeLegacy.applyOp({ type: 'placement.append', nodeId: uLegacy })
      const exLegacy = storeLegacy.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Tools',
        toolExchange: {
          assistantText,
          reasoning,
          calls,
          results,
        },
        replayState,
        toolMeta: {
          c_img: { contentBlocks: imageBlocks },
        },
      }).createdId!
      storeLegacy.applyOp({ type: 'placement.append', nodeId: exLegacy })

      // Atomic workspace: user + ingestModelStep atoms
      const uAtomic = storeAtomic.applyOp({ type: 'node.create', kind: 'user', title: 'User', text: userText }).createdId!
      storeAtomic.applyOp({ type: 'placement.append', nodeId: uAtomic })
      const atoms = ingestModelStep({
        turn: 1,
        step: 1,
        stepId: 'step_1_1',
        reasoning,
        assistantText,
        toolCalls: calls,
        toolResults: results,
        replayState,
        toolEventMeta: {
          c_img: { contentBlocks: imageBlocks },
        },
      })
      appendAtoms(storeAtomic, atoms)

      const matLegacy = storeLegacy.materialize()
      const matAtomic = storeAtomic.materialize()

      assert.equal(matAtomic.items.length, 5) // user + 4 atoms
      assert.equal(matAtomic.messages.length, 4) // user + 1 assistant + 2 tool
      assert.deepEqual(stripNodeIds(matAtomic.messages), stripNodeIds(matLegacy.messages))
      assert.deepEqual(matAtomic.prefixHashes, matLegacy.prefixHashes)

      // Each tool message points to its own tool-pair nodeId
      const toolMsgs = matAtomic.messages.filter((m) => m.role === 'tool')
      assert.equal(toolMsgs.length, 2)
      assert.notEqual(toolMsgs[0]!.nodeId, toolMsgs[1]!.nodeId)
      assert.equal(storeAtomic.getGraph().nodes[toolMsgs[0]!.nodeId]!.kind, 'tool-pair')
      assert.equal(storeAtomic.getGraph().nodes[toolMsgs[1]!.nodeId]!.kind, 'tool-pair')

      storeLegacy.close()
      storeAtomic.close()
    } finally {
      rmSync(dirLegacy, { recursive: true, force: true })
      rmSync(dirAtomic, { recursive: true, force: true })
    }
  })

  it('visual containers (single and nested) have strictly zero protocol/KV/replayState effect', () => {
    const dir = makeTempDir('a1-containers-')
    try {
      const store = ContextWorkspaceStore.create(dir, { title: 'Visual Container Invariance' })
      const u = store.applyOp({ type: 'node.create', kind: 'user', title: 'User', text: 'Run two tools' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: u })

      const atoms = ingestModelStep({
        turn: 1,
        step: 1,
        stepId: 'step_group_test',
        reasoning: 'Plan tool calls.',
        assistantText: 'Calling tools now.',
        toolCalls: [
          { callId: 'c1', name: 'glob', arguments: '{"pattern":"*.ts"}' },
          { callId: 'c2', name: 'grep', arguments: '{"q":"TODO"}' },
        ],
        toolResults: [
          { callId: 'c1', name: 'glob', content: 'a.ts\nb.ts' },
          { callId: 'c2', name: 'grep', content: 'a.ts:1: TODO' },
        ],
        replayState: { sig: 'sig_visual_zero_impact' },
      })
      const { nodeIds, placementIds } = appendAtoms(store, atoms)
      const baseline = store.materialize()

      // Group [reasoning, assistant, tool-pair #1] while leaving tool-pair #2 outside
      const outerGroupP = store.applyOp({
        type: 'group.create',
        placementIds: [placementIds[0]!, placementIds[1]!, placementIds[2]!],
        title: 'Turn 1 process',
      }).createdId!

      const afterOuterGroup = store.materialize()
      assert.deepEqual(afterOuterGroup.messages, baseline.messages)
      assert.deepEqual(afterOuterGroup.prefixHashes, baseline.prefixHashes)

      // Create nested sub-group [reasoning, assistant] inside the outer container
      store.applyOp({
        type: 'group.create',
        ownerPlacementId: outerGroupP,
        containerPath: [],
        childSteps: [
          { index: 0, expectedNodeId: nodeIds[0]! },
          { index: 1, expectedNodeId: nodeIds[1]! },
        ],
        title: 'Nested thought + reply',
      })

      const afterNestedGroup = store.materialize()
      assert.deepEqual(afterNestedGroup.messages, baseline.messages)
      assert.deepEqual(afterNestedGroup.prefixHashes, baseline.prefixHashes)
      assert.equal(afterNestedGroup.messages[1]!.role, 'assistant')
      if (afterNestedGroup.messages[1]!.role === 'assistant') {
        assert.deepEqual(afterNestedGroup.messages[1]!.replayState, { sig: 'sig_visual_zero_impact' })
      }

      // Ungroup outer container -> still byte-identical
      store.applyOp({ type: 'group.ungroup', placementId: outerGroupP })
      const afterUngroup = store.materialize()
      assert.deepEqual(afterUngroup.messages, baseline.messages)
      assert.deepEqual(afterUngroup.prefixHashes, baseline.prefixHashes)

      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('enforces granular replayState validation: preserves on tool_result edits, strips on assistant/reasoning/call/structural mutations', () => {
    const makeWorkspace = () => {
      const dir = makeTempDir('a1-replay-')
      const store = ContextWorkspaceStore.create(dir, { title: 'Replay Checks' })
      const u = store.applyOp({ type: 'node.create', kind: 'user', title: 'U', text: 'Go' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: u })
      const atoms = ingestModelStep({
        turn: 1,
        step: 1,
        stepId: 'step_r1',
        reasoning: 'Original reasoning',
        assistantText: 'Original assistant reply',
        toolCalls: [
          { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          { callId: 'c2', name: 'read', arguments: '{"path":"b.ts"}' },
        ],
        toolResults: [
          { callId: 'c1', name: 'read', content: 'huge output 1' },
          { callId: 'c2', name: 'read', content: 'huge output 2' },
        ],
        toolEventMeta: {
          c1: { meta: { lines: 100 } },
        },
        replayState: { sig: 'valid_sig_123' },
      })
      const { nodeIds, placementIds } = appendAtoms(store, atoms)
      return { dir, store, nodeIds, placementIds }
    }

    // 1. tool.rewriteResult on tool-pair preserves replayState and stepId, clears stale toolMeta
    {
      const { dir, store, nodeIds } = makeWorkspace()
      try {
        store.applyOp({
          type: 'tool.rewriteResult',
          nodeId: nodeIds[2]!,
          callId: 'c1',
          content: '[pruned summary]',
          pruned: true,
          isError: false,
        })
        const g = store.getGraph()
        assert.equal(g.nodes[nodeIds[2]!]!.stepId, 'step_r1')
        assert.equal(g.nodes[nodeIds[2]!]!.toolMeta, undefined)
        const body = store.getNodeBody(nodeIds[2]!)
        assert.equal(body?.toolPair?.result.content, '[pruned summary]')
        assert.equal(body?.toolPair?.result.pruned, true)

        const mat = store.materialize()
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg && assistantMsg.role === 'assistant')
        assert.deepEqual(assistantMsg.replayState, { sig: 'valid_sig_123' })
        assert.ok(mat.items.every((it) => !it.signatureStripped))

        // node.edit changing only toolPair.result also preserves replayState
        const pair2 = store.getNodeBody(nodeIds[3]!)!.toolPair!
        store.applyOp({
          type: 'node.edit',
          nodeId: nodeIds[3]!,
          toolPair: {
            call: pair2.call,
            result: { ...pair2.result, content: 'shortened output 2' },
          },
        })
        const mat2 = store.materialize()
        const assistantMsg2 = mat2.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg2 && assistantMsg2.role === 'assistant')
        assert.deepEqual(assistantMsg2.replayState, { sig: 'valid_sig_123' })
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // 2. Editing reasoning strips replayState
    {
      const { dir, store, nodeIds } = makeWorkspace()
      try {
        store.applyOp({
          type: 'node.edit',
          nodeId: nodeIds[0]!,
          text: 'Tampered reasoning',
        })
        const mat = store.materialize()
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg && assistantMsg.role === 'assistant')
        assert.equal(assistantMsg.replayState, undefined)
        assert.equal(assistantMsg.reasoning, 'Tampered reasoning')
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // 3. Editing assistant text strips replayState (even though replayState sits on atom[0] reasoning)
    {
      const { dir, store, nodeIds } = makeWorkspace()
      try {
        store.applyOp({
          type: 'node.edit',
          nodeId: nodeIds[1]!,
          text: 'Tampered assistant text',
        })
        const mat = store.materialize()
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg && assistantMsg.role === 'assistant')
        assert.equal(assistantMsg.replayState, undefined)
        assert.equal(mat.items[1]!.signatureStripped, true)
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // 4. Editing tool-pair call.arguments strips replayState
    {
      const { dir, store, nodeIds } = makeWorkspace()
      try {
        const pair1 = store.getNodeBody(nodeIds[2]!)!.toolPair!
        store.applyOp({
          type: 'node.edit',
          nodeId: nodeIds[2]!,
          toolPair: {
            call: { ...pair1.call, arguments: '{"path":"hacked.ts"}' },
            result: pair1.result,
          },
        })
        const mat = store.materialize()
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg && assistantMsg.role === 'assistant')
        assert.equal(assistantMsg.replayState, undefined)
        assert.equal(mat.items[1]!.signatureStripped, true)
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // 5. Removing one tool-pair strips replayState cleanly without throwing
    {
      const { dir, store, placementIds } = makeWorkspace()
      try {
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [placementIds[2]!],
        })
        const mat = store.materialize()
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg && assistantMsg.role === 'assistant')
        assert.equal(assistantMsg.replayState, undefined)
        assert.equal(assistantMsg.toolCalls?.length, 1)
        assert.equal(assistantMsg.toolCalls?.[0]?.callId, 'c2')
        assert.equal(mat.items[1]!.signatureStripped, true)
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }

    // 6. Inserting a context node between reasoning and assistant breaks adjacency:
    //    reasoning becomes an invalid-signature orphan (omitted safely), remaining atoms still compile cleanly
    {
      const { dir, store, placementIds } = makeWorkspace()
      try {
        const ctxId = store.applyOp({
          type: 'node.create',
          kind: 'context',
          title: 'Injected Note',
          text: 'Mid-step context injection',
        }).createdId!
        store.applyOp({
          type: 'placement.insertAfter',
          afterPlacementId: placementIds[0]!,
          nodeId: ctxId,
        })
        const mat = store.materialize()
        const reasoningItem = mat.items.find((it) => it.kind === 'reasoning')
        assert.ok(reasoningItem)
        assert.equal(reasoningItem.signatureStripped, true)
        assert.equal(reasoningItem.omittedAsOrphanReasoning, true)
        assert.equal(reasoningItem.messages.length, 0)

        // Final messages: user, context(user), assistant(content + 2 calls, no replayState), tool c1, tool c2
        assert.deepEqual(
          mat.messages.map((m) => m.role),
          ['user', 'user', 'assistant', 'tool', 'tool'],
        )
        const assistantMsg = mat.messages[2]!
        assert.equal(assistantMsg.role, 'assistant')
        if (assistantMsg.role === 'assistant') {
          assert.equal(assistantMsg.content, 'Original assistant reply')
          assert.equal(assistantMsg.reasoning, undefined)
          assert.equal(assistantMsg.replayState, undefined)
          assert.equal(assistantMsg.toolCalls?.length, 2)
        }
        store.close()
      } finally {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('handles orphan reasoning downgrade, valid pure-reasoning replay, and non-merging standalone atoms without stepId', () => {
    const dir = makeTempDir('a1-standalone-')
    try {
      const store = ContextWorkspaceStore.create(dir, { title: 'Standalone Atoms' })

      // 1. Standalone reasoning without replayState -> safely omitted
      const orphanR = store.applyOp({
        type: 'node.create',
        kind: 'reasoning',
        title: 'Manual thought',
        text: 'Just thinking aloud without signature',
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: orphanR })

      // 2. Standalone reasoning WITH valid replayState -> sent
      const signedR = store.applyOp({
        type: 'node.create',
        kind: 'reasoning',
        title: 'Signed thought',
        text: 'Valid signed pure thought',
        replayState: { sig: 'pure_ok' },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: signedR })

      // 3. Standalone assistant without stepId followed by standalone tool-pair without stepId -> NEVER merged
      const soloAssistant = store.applyOp({
        type: 'node.create',
        kind: 'assistant',
        title: 'Solo reply',
        text: 'Independent assistant message',
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: soloAssistant })

      const soloPair1 = store.applyOp({
        type: 'node.create',
        kind: 'tool-pair',
        title: 'Manual tool 1',
        toolPair: {
          call: { callId: 'manual_1', name: 'echo', arguments: '{"msg":"hi"}' },
          result: { callId: 'manual_1', name: 'echo', content: 'hi' },
        },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: soloPair1 })

      const soloPair2 = store.applyOp({
        type: 'node.create',
        kind: 'tool-pair',
        title: 'Manual tool 2',
        toolPair: {
          call: { callId: 'manual_2', name: 'echo', arguments: '{"msg":"bye"}' },
          result: { callId: 'manual_2', name: 'echo', content: 'bye' },
        },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: soloPair2 })

      const mat = store.materialize()
      assert.equal(mat.items[0]!.omittedAsOrphanReasoning, true)
      assert.equal(mat.items[0]!.messages.length, 0)

      assert.equal(mat.items[1]!.omittedAsOrphanReasoning, undefined)
      assert.equal(mat.items[1]!.messages.length, 1)

      // Message roles: [assistant(signedR), assistant(soloAssistant), assistant(manual_1), tool(manual_1), assistant(manual_2), tool(manual_2)]
      assert.deepEqual(
        mat.messages.map((m) => m.role),
        ['assistant', 'assistant', 'assistant', 'tool', 'assistant', 'tool'],
      )
      assert.equal(mat.messages[0]!.role === 'assistant' ? mat.messages[0]!.reasoning : undefined, 'Valid signed pure thought')
      assert.equal(mat.messages[1]!.role === 'assistant' ? mat.messages[1]!.content : undefined, 'Independent assistant message')
      assert.equal(mat.messages[2]!.role === 'assistant' ? mat.messages[2]!.toolCalls?.length : 0, 1)
      assert.equal(mat.messages[4]!.role === 'assistant' ? mat.messages[4]!.toolCalls?.length : 0, 1)

      // Different stepIds never merge either
      const s1Atoms = ingestModelStep({
        stepId: 'step_A',
        assistantText: 'Step A',
        toolCalls: [{ callId: 'a1', name: 't', arguments: '{}' }],
        toolResults: [{ callId: 'a1', name: 't', content: 'ok A' }],
      })
      const s2Atoms = ingestModelStep({
        stepId: 'step_B',
        assistantText: 'Step B',
        toolCalls: [{ callId: 'b1', name: 't', arguments: '{}' }],
        toolResults: [{ callId: 'b1', name: 't', content: 'ok B' }],
      })
      appendAtoms(store, s1Atoms)
      appendAtoms(store, s2Atoms)
      const mat2 = store.materialize()
      const tailRoles = mat2.messages.slice(-4).map((m) => m.role)
      assert.deepEqual(tailRoles, ['assistant', 'tool', 'assistant', 'tool'])

      store.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('validates ToolPairBody invariants and rejects invalid tool-pair structures', () => {
    const badIssues1 = validateToolPairBody('n_bad1', {
      call: { callId: '', name: '', arguments: '{}' },
      result: { callId: 'other', name: 'x', content: 'ok' },
    })
    assert.ok(badIssues1.some((s) => s.includes('call.callId')))
    assert.ok(badIssues1.some((s) => s.includes('call.name')))

    const badIssues2 = validateToolPairBody('n_bad2', {
      call: { callId: 'c1', name: 'read', arguments: '{}' },
      result: { callId: 'c2', name: 'read', content: 'ok' },
    })
    assert.ok(badIssues2.some((s) => s.includes('does not match')))

    const badIssues3 = validateToolPairBody('n_bad3', {
      call: { callId: 'c1', name: 'read', arguments: '{}' },
      result: { callId: 'c1', name: 'read', content: 123 as unknown as string },
    })
    assert.ok(badIssues3.some((s) => s.includes('result.content must be a string')))

    // Missing bodyFile on tool-pair rejected by validateWorkspaceGraph
    const now = Date.now()
    const badNode: ContextNodeMeta = {
      id: 'n_tp',
      kind: 'tool-pair',
      title: 'Missing bodyFile',
      createdAt: now,
      updatedAt: now,
    }
    assert.throws(
      () =>
        validateWorkspaceGraph(
          {
            version: 1,
            id: 'ws_bad',
            title: 'Bad',
            revision: 0,
            activeCursor: { kind: 'empty' },
            nodes: { n_tp: badNode },
            placements: {},
            slices: {},
          },
          () => ({
            toolPair: {
              call: { callId: 'c1', name: 'read', arguments: '{}' },
              result: { callId: 'c1', name: 'read', content: 'ok' },
            },
          }),
        ),
      ContextValidationError,
    )
  })

  it('round-trips reasoning and tool-pair through SQLite persistence, external disk edits, corruption guard, FTS5 search, paste, and undo/redo', () => {
    const dir = makeTempDir('a1-sqlite-')
    try {
      const store = ContextWorkspaceStore.create(dir, { title: 'SQLite Roundtrip' })
      const atoms = ingestModelStep({
        turn: 1,
        step: 1,
        stepId: 'step_persist',
        reasoning: '思考关键词：量子纠缠分析方案',
        assistantText: '马上执行数据库排查。',
        toolCalls: [
          { callId: 'sql_1', name: 'query_db', arguments: '{"sql":"SELECT * FROM phoenix_metrics"}' },
        ],
        toolResults: [
          { callId: 'sql_1', name: 'query_db', content: '返回结果：星云集群健康度 99.8%' },
        ],
        replayState: { sig: 'persist_sig' },
      })
      const { nodeIds } = appendAtoms(store, atoms)
      const reasoningId = nodeIds[0]!
      const toolPairId = nodeIds[2]!

      const reasoningPath = store.getNodeFilePath(reasoningId)!
      const toolPairPath = store.getNodeFilePath(toolPairId)!
      assert.ok(reasoningPath.endsWith('.md'))
      assert.ok(toolPairPath.endsWith('.tool.json'))
      assert.equal(readFileSync(reasoningPath, 'utf8'), '思考关键词：量子纠缠分析方案')
      const diskPair = JSON.parse(readFileSync(toolPairPath, 'utf8')) as ToolPairBody
      assert.equal(diskPair.call.callId, 'sql_1')

      // FTS5 search hits both Chinese reasoning and tool-pair call/args/result
      const hitReasoning = store.search('量子纠缠')
      assert.equal(hitReasoning.length, 1)
      assert.equal(hitReasoning[0]!.nodeId, reasoningId)
      assert.equal(hitReasoning[0]!.kind, 'reasoning')

      const hitToolArgs = store.search('phoenix_metrics')
      assert.equal(hitToolArgs.length, 1)
      assert.equal(hitToolArgs[0]!.nodeId, toolPairId)
      assert.equal(hitToolArgs[0]!.kind, 'tool-pair')

      const hitToolResult = store.search('星云集群')
      assert.equal(hitToolResult.length, 1)
      assert.equal(hitToolResult[0]!.nodeId, toolPairId)

      // Close & reopen from SQLite
      const beforeCloseMat = store.materialize()
      store.close()

      const reopened = ContextWorkspaceStore.open(dir)
      const afterReopenMat = reopened.materialize()
      assert.deepEqual(afterReopenMat.messages, beforeCloseMat.messages)
      assert.deepEqual(afterReopenMat.prefixHashes, beforeCloseMat.prefixHashes)
      assert.equal(reopened.getGraph().nodes[toolPairId]!.stepId, 'step_persist')

      // External valid edit to tool-pair .tool.json (result only) -> absorbed, FTS updated, replayState preserved
      const updatedPair: ToolPairBody = {
        call: diskPair.call,
        result: { ...diskPair.result, content: '外部磁盘更新：银河系延迟 12ms' },
      }
      writeFileSync(toolPairPath, `${JSON.stringify(updatedPair, null, 2)}\n`, 'utf8')
      const matAfterExternalResult = reopened.materialize()
      const toolMsg = matAfterExternalResult.messages.find((m) => m.role === 'tool')
      assert.ok(toolMsg && toolMsg.role === 'tool')
      assert.equal(toolMsg.content, '外部磁盘更新：银河系延迟 12ms')
      const assistantMsg = matAfterExternalResult.messages.find((m) => m.role === 'assistant')
      assert.ok(assistantMsg && assistantMsg.role === 'assistant')
      assert.deepEqual(assistantMsg.replayState, { sig: 'persist_sig' })
      assert.equal(reopened.search('银河系延迟').length, 1)

      // External corrupt JSON in tool-pair .tool.json -> rejected cleanly, SQLite state preserved
      const validRawBeforeCorrupt = readFileSync(toolPairPath, 'utf8')
      writeFileSync(toolPairPath, '{ broken json !!!', 'utf8')
      assert.throws(() => reopened.materialize(), ContextValidationError)

      // External mismatched callId in tool-pair .tool.json -> rejected cleanly
      writeFileSync(
        toolPairPath,
        JSON.stringify({
          call: diskPair.call,
          result: { ...diskPair.result, callId: 'wrong_call_id' },
        }),
        'utf8',
      )
      assert.throws(() => reopened.materialize(), ContextValidationError)

      // Restore valid JSON file so we can test external reasoning .md edit
      writeFileSync(toolPairPath, validRawBeforeCorrupt, 'utf8')

      // External edit to reasoning .md -> absorbed, FTS updated, replayState automatically stripped on materialize
      writeFileSync(reasoningPath, '磁盘外部改写后的思考：暗物质探测', 'utf8')
      const matAfterExternalReasoning = reopened.materialize()
      const assistantAfterReasoningEdit = matAfterExternalReasoning.messages.find((m) => m.role === 'assistant')
      assert.ok(assistantAfterReasoningEdit && assistantAfterReasoningEdit.role === 'assistant')
      assert.equal(assistantAfterReasoningEdit.reasoning, '磁盘外部改写后的思考：暗物质探测')
      assert.equal(assistantAfterReasoningEdit.replayState, undefined)
      assert.equal(matAfterExternalReasoning.items[0]!.signatureStripped, true)
      assert.equal(reopened.search('暗物质探测').length, 1)

      // Verify SqliteContextBackend.syncBodyFile direct call on tool-pair
      reopened.close()
      const backend = SqliteContextBackend.open(dir)
      const directPair: ToolPairBody = {
        call: diskPair.call,
        result: { ...diskPair.result, content: '直接 syncBodyFile 同步内容：超新星' },
      }
      writeFileSync(toolPairPath, `${JSON.stringify(directPair, null, 2)}\n`, 'utf8')
      const syncRes = backend.syncBodyFile(toolPairId)
      assert.deepEqual(syncRes.changedNodeIds, [toolPairId])
      assert.equal(backend.search('超新星').length, 1)
      backend.close()

      // Serialize & paste a tool-pair + undo/redo roundtrip
      const store2 = ContextWorkspaceStore.open(dir)
      const serialized = store2.serializeNode(toolPairId)
      assert.equal(serialized.kind, 'tool-pair')
      assert.equal(serialized.toolPair?.call.callId, 'sql_1')
      const pasteOp: ContextOp = {
        type: 'placement.paste',
        afterPlacementId: store2.getGraph().activeCursor.kind === 'placement'
          ? (store2.getGraph().activeCursor as { kind: 'placement'; placementId: string }).placementId
          : null,
        blocks: [serialized],
      }
      store2.applyOp(pasteOp)
      assert.equal(store2.materialize().items.length, 4) // 3 original + 1 pasted standalone tool-pair
      assert.equal(store2.undo(), true)
      assert.equal(store2.materialize().items.length, 3)
      assert.equal(store2.redo(), true)
      assert.equal(store2.materialize().items.length, 4)
      store2.close()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
