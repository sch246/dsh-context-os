import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  canonicalMessageHashPayload,
  computeCompiledAssistantReplayHash,
  hashContent,
} from '@dsh-context-os/context-store'
import {
  DshContextManager,
  createContextTools,
} from '../src/index.ts'
import { withTempDir } from './fixtures/plugin-harness.ts'

describe('dsh-context-plugin atomic steps, replayState & provider serialization', () => {
  it('onStepCommitted splits reasoning + assistant + 2 tool-calls into 4 atomic nodes with shared stepId & distinct slotIds, and materialize re-merges losslessly with replayState & rich toolMeta', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-a1-split-merge'
        const prep = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'System prompt',
          newUserMessages: [
            {
              id: 'u1',
              role: 'user',
              content: [{ type: 'text', text: 'Inspect two files and screenshot' }],
              source: { kind: 'user' },
            },
          ],
        })
        const mat1 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: prep.cursorId,
          renderedSystemPrompt: 'System prompt',
          provider: 'anthropic',
          model: 'claude-test',
        })

        const richToolBlocks = [
          { type: 'text', text: 'Screenshot captured' },
          { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUg==' },
        ]
        const replayToken = { signature: 'sig-step-1-abc', opaque: [1, 2, 3] }

        const commitRes = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: mat1.cursorId,
          commitKey: `${sid}:t1:s1`,
          attemptId: `${sid}:attempt-1`,
          provider: 'anthropic',
          model: 'claude-test',
          requestMessages: mat1.messages,
          prefixHashes: mat1.prefixHashes,
          toolNames: ['read', 'screenshot'],
          assistant: {
            id: 'a_step1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Let me read config and grab a screenshot first.' },
              { type: 'text', text: 'I will inspect both sources now.' },
              { type: 'tool-call', id: 'call_read_1', name: 'read', arguments: '{"path":"package.json"}' },
              { type: 'tool-call', id: 'call_shot_2', name: 'screenshot', arguments: '{"target":"main"}' },
            ],
            source: { kind: 'model', replayState: replayToken },
          },
          toolResults: [
            {
              id: 'tr_1',
              role: 'tool',
              toolCallId: 'call_read_1',
              content: [{ type: 'text', text: '{"name":"demo"}' }],
              source: { kind: 'tool', name: 'read' },
            },
            {
              id: 'tr_2',
              role: 'tool',
              toolCallId: 'call_shot_2',
              content: richToolBlocks,
              source: { kind: 'tool', name: 'screenshot' },
            },
          ],
          toolEventMeta: {
            call_read_1: { meta: { path: 'package.json', lines: 1 } },
            call_shot_2: { meta: { width: 1280, height: 720 }, content: richToolBlocks },
          },
          finishReason: 'tool-calls',
          startedAt: 1000,
          finishedAt: 1500,
        })
        assert.ok(commitRes.nextCursorId?.startsWith('placement:'))

        const state = manager.getWorkspaceViewState(sid)
        assert.deepEqual(
          state.chain.map((n) => n.kind),
          ['system', 'user', 'reasoning', 'assistant', 'tool-pair', 'tool-pair'],
        )

        const atoms = state.chain.slice(2)
        assert.equal(atoms.length, 4)
        const stepId = atoms[0]!.stepId
        assert.ok(stepId && stepId.length > 0)
        assert.ok(atoms.every((a) => a.stepId === stepId), 'all 4 atoms must share the same stepId')

        const slotIds = atoms.map((a) => a.slotId)
        assert.ok(slotIds.every((s) => typeof s === 'string' && /^c\d+$/.test(s)))
        assert.equal(new Set(slotIds).size, 4, 'each atom must have a distinct slotId')

        assert.equal(atoms[0]!.body.text, 'Let me read config and grab a screenshot first.')
        assert.equal(atoms[1]!.body.text, 'I will inspect both sources now.')
        assert.equal(atoms[2]!.body.toolPair?.call.callId, 'call_read_1')
        assert.equal(atoms[2]!.body.toolPair?.result.content, '{"name":"demo"}')
        assert.ok((atoms[2]!.body.toolPair?.result.estimatedTokens ?? 0) > 0)
        assert.equal(atoms[3]!.body.toolPair?.call.callId, 'call_shot_2')
        assert.deepEqual(atoms[3]!.toolMeta?.['call_shot_2']?.meta, { width: 1280, height: 720 })

        // RunTraceStore must record all 4 produced atom nodeIds
        const latestTrace = manager.getTraceStore(sid).latest()
        assert.deepEqual(
          latestTrace?.producedNodeIds,
          atoms.map((a) => a.nodeId),
        )

        // rawProjection must cover both callIds and turn:step
        assert.deepEqual([...state.rawProjection.ownedCallIds].sort(), ['call_read_1', 'call_shot_2'])
        assert.ok(state.rawProjection.ownedTurnSteps.includes('1:1'))
        assert.ok(state.rawProjection.ownedMessageIds.includes('a_step1'))

        // Materialize again: the 4 atoms compile back into 1 assistant (with reasoning + text + 2 calls + replayState) + 2 tool messages (with rich image block)
        const mat2 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          cursorId: commitRes.nextCursorId,
          renderedSystemPrompt: 'System prompt',
          provider: 'anthropic',
          model: 'claude-test',
        })
        // [system, user, merged assistant, tool #1, tool #2]
        assert.equal(mat2.messages.length, 5)
        assert.deepEqual(
          mat2.messages.map((m) => m.role),
          ['system', 'user', 'assistant', 'tool', 'tool'],
        )
        const mergedAst = mat2.messages[2]!
        assert.deepEqual(mergedAst.source['replayState'], replayToken)
        assert.deepEqual(mergedAst.content, [
          { type: 'reasoning', text: 'Let me read config and grab a screenshot first.' },
          { type: 'text', text: 'I will inspect both sources now.' },
          { type: 'tool-call', id: 'call_read_1', name: 'read', arguments: '{"path":"package.json"}' },
          { type: 'tool-call', id: 'call_shot_2', name: 'screenshot', arguments: '{"target":"main"}' },
        ])
        assert.equal(mat2.messages[3]!.toolCallId, 'call_read_1')
        assert.deepEqual(mat2.messages[3]!.content, [{ type: 'text', text: '{"name":"demo"}' }])
        assert.equal(mat2.messages[4]!.toolCallId, 'call_shot_2')
        assert.deepEqual(mat2.messages[4]!.content, richToolBlocks)
      } finally {
        manager.close()
      }
    })
  })

  it('onTurnEnded and seedWorkspaceFromMessages keep final step [reasoning, assistant] outside turn-process container', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        // Case 1: Single-turn plain dialogue [user, reasoning, assistant] -> NO turn-process container
        const sidPlain = 'sess-a1-turnend-plain'
        const p1 = manager.prepareStep({
          sessionId: sidPlain,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'Explain A1' }], source: { kind: 'user' } }],
        })
        const m1 = manager.materialize({
          sessionId: sidPlain,
          turn: 1,
          step: 1,
          cursorId: p1.cursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        const c1 = manager.onStepCommitted({
          sessionId: sidPlain,
          turn: 1,
          step: 1,
          cursorId: m1.cursorId,
          provider: 'p',
          model: 'm',
          requestMessages: m1.messages,
          prefixHashes: m1.prefixHashes,
          toolNames: [],
          assistant: {
            id: 'a1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Thinking about A1...' },
              { type: 'text', text: 'A1 splits each step into atomic nodes.' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [],
          finishReason: 'completed',
          startedAt: 100,
          finishedAt: 200,
        })
        manager.onTurnEnded({
          sessionId: sidPlain,
          turn: 1,
          reason: { kind: 'completed' },
          cursorId: c1.nextCursorId,
          startedAt: 100,
          finishedAt: 200,
        })
        const plainState = manager.getWorkspaceViewState(sidPlain)
        assert.deepEqual(
          plainState.chain.map((n) => n.kind),
          ['system', 'user', 'reasoning', 'assistant'],
        )
        assert.equal(plainState.chain[2]!.stepId, plainState.chain[3]!.stepId)

        // Case 2: Multi-step turn with tool call -> intermediate steps folded, final [reasoning, assistant] kept outside
        const sidMulti = 'sess-a1-turnend-multi'
        const pm1 = manager.prepareStep({
          sessionId: sidMulti,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          admittedMessages: [
            { id: 'mu1', role: 'user', content: [{ type: 'text', text: 'Check git status' }], source: { kind: 'user' } },
            { id: 'mctx1', role: 'user', content: [{ type: 'text', text: 'Time: 10:00' }], source: { kind: 'time-context' } },
          ],
          newUserMessages: [],
        })
        const mm1 = manager.materialize({
          sessionId: sidMulti,
          turn: 1,
          step: 1,
          cursorId: pm1.cursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        const cm1 = manager.onStepCommitted({
          sessionId: sidMulti,
          turn: 1,
          step: 1,
          cursorId: mm1.cursorId,
          provider: 'p',
          model: 'm',
          requestMessages: mm1.messages,
          prefixHashes: mm1.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'ma1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Need to run git status.' },
              { type: 'text', text: 'Running git status...' },
              { type: 'tool-call', id: 'c_git', name: 'bash', arguments: '{"cmd":"git status"}' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [
            { id: 'mtr1', role: 'tool', toolCallId: 'c_git', content: [{ type: 'text', text: 'clean' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 100,
          finishedAt: 200,
        })
        const mm2 = manager.materialize({
          sessionId: sidMulti,
          turn: 1,
          step: 2,
          cursorId: cm1.nextCursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        const cm2 = manager.onStepCommitted({
          sessionId: sidMulti,
          turn: 1,
          step: 2,
          cursorId: mm2.cursorId,
          provider: 'p',
          model: 'm',
          requestMessages: mm2.messages,
          prefixHashes: mm2.prefixHashes,
          toolNames: [],
          assistant: {
            id: 'ma2',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Working tree is clean, ready to answer.' },
              { type: 'text', text: 'Repository is clean.' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [],
          finishReason: 'completed',
          startedAt: 200,
          finishedAt: 5200,
        })
        const matBeforeTurnEnd = manager.materialize({
          sessionId: sidMulti,
          turn: 1,
          step: 2,
          cursorId: cm2.nextCursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        manager.onTurnEnded({
          sessionId: sidMulti,
          turn: 1,
          reason: { kind: 'completed' },
          cursorId: cm2.nextCursorId,
          startedAt: 100,
          finishedAt: 5200,
        })
        const multiState = manager.getWorkspaceViewState(sidMulti)
        assert.deepEqual(
          multiState.chain.map((n) => n.kind),
          ['system', 'user', 'container', 'reasoning', 'assistant'],
        )
        const group = multiState.chain[2]!
        assert.equal(group.autoGroup?.kind, 'turn-process')
        assert.equal(group.autoGroup?.toolCount, 1)
        assert.equal(group.autoGroup?.contextCount, 1)
        assert.deepEqual(
          group.children?.map((c) => c.kind),
          ['context', 'reasoning', 'assistant', 'tool-pair'],
        )
        assert.equal(multiState.chain[3]!.body.text, 'Working tree is clean, ready to answer.')
        assert.equal(multiState.chain[4]!.body.text, 'Repository is clean.')
        assert.equal(multiState.chain[3]!.stepId, multiState.chain[4]!.stepId)

        // KV prefix hashes remain 100% identical before vs after turn-end grouping
        const matAfterTurnEnd = manager.materialize({
          sessionId: sidMulti,
          turn: 2,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        assert.deepEqual(matAfterTurnEnd.prefixHashes, matBeforeTurnEnd.prefixHashes)

        // Case 3: Seeded history applies the exact same boundary for [reasoning, assistant]
        const sidSeed = 'sess-a1-seed-reasoning'
        manager.prepareStep({
          sessionId: sidSeed,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          seedMessages: [
            { id: 'su1', role: 'user', content: [{ type: 'text', text: 'Plain seeded Q' }], source: { kind: 'user' } },
            {
              id: 'sa1',
              role: 'assistant',
              content: [
                { type: 'reasoning', text: 'Plain seeded thought' },
                { type: 'text', text: 'Plain seeded answer' },
              ],
              source: { kind: 'model', provider: 'p', model: 'm' },
            },
            { id: 'su2', role: 'user', content: [{ type: 'text', text: 'Tool seeded Q' }], source: { kind: 'user' } },
            {
              id: 'sa2a',
              role: 'assistant',
              content: [{ type: 'tool-call', id: 'sc1', name: 'read', arguments: '{}' }],
              source: { kind: 'model', provider: 'p', model: 'm' },
            },
            { id: 'str2a', role: 'tool', toolCallId: 'sc1', content: [{ type: 'text', text: 'file body' }], source: { kind: 'tool', name: 'read' } },
            {
              id: 'sa2b',
              role: 'assistant',
              content: [
                { type: 'reasoning', text: 'Final seeded thought' },
                { type: 'text', text: 'Final seeded answer' },
              ],
              source: { kind: 'model', provider: 'p', model: 'm' },
            },
          ],
          admittedMessages: [],
          newUserMessages: [],
        })
        const seedState = manager.getWorkspaceViewState(sidSeed)
        assert.deepEqual(
          seedState.chain.map((n) => n.kind),
          ['system', 'user', 'reasoning', 'assistant', 'user', 'container', 'reasoning', 'assistant'],
        )
        assert.deepEqual(
          seedState.chain[5]?.children?.map((c) => c.kind),
          ['tool-pair'],
        )
      } finally {
        manager.close()
      }
    })
  })

  it('context_prune_tool on tool-pair preserves step replayState, while removing reasoning or a tool-pair strips replayState', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-a1-prune-replay'
        const tools = new Map(createContextTools(manager).map((t) => [t.name, t]))
        const exec = { agent: { session: { id: sid } } }
        const replayToken = { thoughtSignature: 'sig-keep-me' }

        const prep = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'Run two tools' }], source: { kind: 'user' } }],
        })
        const mat0 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: prep.cursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'google',
          model: 'gemini-test',
        })
        manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: mat0.cursorId,
          provider: 'google',
          model: 'gemini-test',
          requestMessages: mat0.messages,
          prefixHashes: mat0.prefixHashes,
          toolNames: ['read', 'grep'],
          assistant: {
            id: 'a1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Planning two tool calls.' },
              { type: 'tool-call', id: 'c_one', name: 'read', arguments: '{"path":"a.ts"}' },
              { type: 'tool-call', id: 'c_two', name: 'grep', arguments: '{"q":"foo"}' },
            ],
            source: { kind: 'model', replayState: replayToken },
          },
          toolResults: [
            { id: 'tr1', role: 'tool', toolCallId: 'c_one', content: [{ type: 'text', text: 'HUGE '.repeat(200) }], source: { kind: 'tool', name: 'read' } },
            { id: 'tr2', role: 'tool', toolCallId: 'c_two', content: [{ type: 'text', text: 'match:1' }], source: { kind: 'tool', name: 'grep' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 10,
          finishedAt: 20,
        })

        const stBefore = manager.getWorkspaceViewState(sid)
        const reasoningRow = stBefore.chain.find((c) => c.kind === 'reasoning')!
        const pairOne = stBefore.chain.find((c) => c.kind === 'tool-pair' && c.body.toolPair?.call.callId === 'c_one')!
        const pairTwo = stBefore.chain.find((c) => c.kind === 'tool-pair' && c.body.toolPair?.call.callId === 'c_two')!

        // 1. Prune pairOne via context_prune_tool -> result updated, pruned=true, step replayState PRESERVED!
        await tools.get('context_prune_tool')!.execute(
          {
            nodeId: pairOne.nodeId,
            placementId: pairOne.placementId,
            callId: 'c_one',
            content: '[pruned summary of a.ts]',
          } as never,
          exec,
        )
        const matAfterPrune = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'google',
          model: 'gemini-test',
        })
        const astAfterPrune = matAfterPrune.messages.find((m) => m.role === 'assistant')!
        assert.deepEqual(astAfterPrune.source['replayState'], replayToken)
        const toolOneMsg = matAfterPrune.messages.find((m) => m.role === 'tool' && m.toolCallId === 'c_one')!
        assert.equal(toolOneMsg.content[0]?.text, '[pruned summary of a.ts]')

        // 2. Omit/remove pairTwo -> step assistant signature mismatches -> replayState automatically STRIPPED!
        const store = manager.getStore(sid)
        store.applyOp({ type: 'placement.omit', placementId: pairTwo.placementId! })
        const matAfterRemovePair = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'google',
          model: 'gemini-test',
        })
        const astAfterRemovePair = matAfterRemovePair.messages.find((m) => m.role === 'assistant')!
        assert.equal(astAfterRemovePair.source['replayState'], undefined)

        // Restore pairTwo -> replayState comes back; then remove reasoning -> replayState stripped again
        store.applyOp({ type: 'placement.restore', placementId: pairTwo.placementId! })
        assert.deepEqual(
          manager.materialize({
            sessionId: sid,
            turn: 1,
            step: 2,
            renderedSystemPrompt: 'Sys',
            provider: 'google',
            model: 'gemini-test',
          }).messages.find((m) => m.role === 'assistant')?.source['replayState'],
          replayToken,
        )
        store.applyOp({ type: 'placement.removeRange', placementIds: [reasoningRow.placementId!] })
        const matAfterRemoveReasoning = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'google',
          model: 'gemini-test',
        })
        assert.equal(
          matAfterRemoveReasoning.messages.find((m) => m.role === 'assistant')?.source['replayState'],
          undefined,
        )
      } finally {
        manager.close()
      }
    })
  })

  it('preserves full backward compatibility for legacy tool-exchange nodes', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-a1-legacy-tool-exchange'
        const store = manager.getStore(sid)
        const richBlocks = [
          { type: 'text', text: 'legacy output' },
          { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
        ]
        const nSys = store.applyOp({ type: 'node.create', id: 'n_system', kind: 'system', title: 'System', text: 'Sys' }).createdId!
        store.applyOp({ type: 'placement.append', id: 'p_system', nodeId: nSys })
        const nLegacy = store.applyOp({
          type: 'node.create',
          kind: 'tool-exchange',
          title: 'Legacy Tool Exchange',
          toolExchange: {
            assistantText: 'Legacy step',
            calls: [{ callId: 'legacy_call_1', name: 'legacy_tool', arguments: '{"k":1}' }],
            results: [{ callId: 'legacy_call_1', name: 'legacy_tool', content: 'legacy output' }],
          },
          toolMeta: {
            legacy_call_1: {
              meta: { source: 'legacy' },
              contentBlocks: richBlocks,
            },
          },
          origin: {
            sessionId: sid,
            turn: 1,
            step: 1,
            messageId: 'm_legacy_1',
            callIds: ['legacy_call_1'],
          },
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nLegacy, moveCursor: true })

        const state = manager.getWorkspaceViewState(sid)
        const legacyView = state.chain.find((c) => c.kind === 'tool-exchange')
        assert.ok(legacyView?.body.toolExchange)
        assert.equal(legacyView.body.toolExchange.calls[0]?.callId, 'legacy_call_1')
        assert.deepEqual(legacyView.toolMeta?.['legacy_call_1']?.meta, { source: 'legacy' })
        assert.deepEqual(state.rawProjection.ownedCallIds, ['legacy_call_1'])
        assert.deepEqual(state.rawProjection.ownedTurnSteps, ['1:1'])

        const mat = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        const toolMsg = mat.messages.find((m) => m.role === 'tool')
        assert.deepEqual(toolMsg?.content, richBlocks)

        const map = manager.inspectContextMap(sid)
        assert.match(map.text, /calls:legacy_call_1:legacy_tool\(~\d+\)/)

        const tools = new Map(createContextTools(manager).map((t) => [t.name, t]))
        await tools.get('context_prune_tool')!.execute(
          { nodeId: nLegacy, callId: 'legacy_call_1', content: '[pruned legacy]' } as never,
          { agent: { session: { id: sid } } },
        )
        const prunedView = manager.getWorkspaceViewState(sid).chain.find((c) => c.kind === 'tool-exchange')
        // Non-destructive prune preserves raw content & toolMeta while projecting the model view
        assert.equal(prunedView?.body.toolExchange?.results[0]?.content, 'legacy output')
        assert.equal(prunedView?.body.toolExchange?.results[0]?.pruned, true)
        assert.equal(prunedView?.body.toolExchange?.results[0]?.projection?.source, 'explicit')
        assert.equal(prunedView?.body.toolExchange?.results[0]?.projection?.text, '[pruned legacy]')
        const prunedMat = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 3,
          renderedSystemPrompt: 'Sys',
          provider: 'p',
          model: 'm',
        })
        const prunedToolMsg = prunedMat.messages.find((m) => m.role === 'tool')
        assert.deepEqual(prunedToolMsg?.content, [{ type: 'text', text: '[pruned legacy]' }])
      } finally {
        manager.close()
      }
    })
  })

  it('losslessly preserves and replays native interleaved assistantBlocks & empty/redacted thinking + toolCall, and strips replayState + contentBlocks after edits', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        // Helper verifying the exact pi-ai replay.ts:193-205 contract
        const assertPiAiReplayCompatible = (
          msg: {
            content: readonly Array<{ type: string; [k: string]: unknown }>
            source: Record<string, unknown>
          },
        ) => {
          const replayState = msg.source['replayState'] as
            | {
                response: { provider: string; model: string }
                blocks: Array<{ type: string }>
              }
            | undefined
          assert.ok(replayState, 'expected replayState to be present')
          assert.equal(replayState.response.provider, msg.source['provider'])
          assert.equal(replayState.response.model, msg.source['model'])
          assert.equal(replayState.blocks.length, msg.content.length)
          for (let i = 0; i < replayState.blocks.length; i += 1) {
            assert.equal(replayState.blocks[i]!.type, msg.content[i]!.type)
          }
        }

        // Case A: Interleaved [text, tool-call, text]
        const sidA = 'sess-p0-3-interleaved'
        manager.prepareStep({
          sessionId: sidA,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [
            { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Inspect files' }], source: { kind: 'user' } },
          ],
        })
        const mat1 = manager.materialize({
          sessionId: sidA,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const interleavedBlocks = [
          { type: 'text', text: 'First, let me check the directory.' },
          { type: 'tool-call', id: 'call_int_1', name: 'bash', arguments: '{"cmd":"ls"}' },
          { type: 'text', text: 'Running command now.' },
        ]
        const interleavedReplayState = {
          response: {
            kind: 'pi-ai',
            version: 2,
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: 'claude-3-7',
            stopReason: 'toolUse',
          },
          blocks: [
            { type: 'text', textSignature: 'sig_t1' },
            { type: 'tool-call', thoughtSignature: 'sig_c1' },
            { type: 'text', textSignature: 'sig_t2' },
          ],
        }
        manager.onStepCommitted({
          sessionId: sidA,
          turn: 1,
          step: 1,
          cursorId: mat1.cursorId,
          provider: 'anthropic',
          model: 'claude-3-7',
          requestMessages: mat1.messages,
          prefixHashes: mat1.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'a_int_1',
            role: 'assistant',
            content: interleavedBlocks,
            source: { kind: 'model', provider: 'anthropic', model: 'claude-3-7', replayState: interleavedReplayState },
          },
          toolResults: [
            {
              id: 'tr_int_1',
              role: 'tool',
              toolCallId: 'call_int_1',
              content: [{ type: 'text', text: 'README.md' }],
              source: { kind: 'tool', name: 'bash' },
            },
          ],
          finishReason: 'tool-calls',
          startedAt: 100,
          finishedAt: 200,
        })

        const mat2 = manager.materialize({
          sessionId: sidA,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const replayedAstA = mat2.messages.find((m) => m.role === 'assistant')
        assert.ok(replayedAstA)
        assert.deepEqual(replayedAstA.content, interleavedBlocks)
        assert.deepEqual(replayedAstA.source['replayState'], interleavedReplayState)
        assertPiAiReplayCompatible(replayedAstA)

        // Editing assistant text must strip replayState and emit edited protocol-neutral blocks
        const storeA = manager.getStore(sidA)
        const astNodeId = Object.values(storeA.getGraph().nodes).find((n) => n.kind === 'assistant')!.id
        storeA.applyOp({ type: 'node.edit', nodeId: astNodeId, text: 'Edited reply text' })
        const matAfterEdit = manager.materialize({
          sessionId: sidA,
          turn: 1,
          step: 3,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const editedAst = matAfterEdit.messages.find((m) => m.role === 'assistant')
        assert.ok(editedAst)
        assert.equal(editedAst.source['replayState'], undefined)
        assert.deepEqual(editedAst.content, [
          { type: 'text', text: 'Edited reply text' },
          { type: 'tool-call', id: 'call_int_1', name: 'bash', arguments: '{"cmd":"ls"}' },
        ])

        // Case B: Empty / redacted thinking + tool-call (both onStepCommitted and seedWorkspaceFromMessages)
        const emptyThinkingBlocks = [
          { type: 'reasoning', text: '' },
          { type: 'tool-call', id: 'call_red_1', name: 'read', arguments: '{"path":"a.ts"}' },
        ]
        const emptyThinkingReplayState = {
          response: {
            kind: 'pi-ai',
            version: 2,
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: 'claude-3-7',
            stopReason: 'toolUse',
          },
          blocks: [
            { type: 'reasoning', thinkingSignature: 'sig_redacted_0', redacted: true },
            { type: 'tool-call', thoughtSignature: 'sig_tool_0' },
          ],
        }
        const sidB = 'sess-p0-3-redacted-thinking'
        manager.prepareStep({
          sessionId: sidB,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_seed', role: 'user', content: [{ type: 'text', text: 'Read a.ts' }], source: { kind: 'user' } },
            {
              id: 'a_seed',
              role: 'assistant',
              content: emptyThinkingBlocks,
              source: {
                kind: 'model',
                provider: 'anthropic',
                model: 'claude-3-7',
                replayState: emptyThinkingReplayState,
              },
            },
            {
              id: 'tr_seed',
              role: 'tool',
              toolCallId: 'call_red_1',
              content: [{ type: 'text', text: 'export const x = 1' }],
              source: { kind: 'tool', name: 'read' },
            },
          ],
        })
        const matSeed = manager.materialize({
          sessionId: sidB,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const replayedAstB = matSeed.messages.find((m) => m.role === 'assistant')
        assert.ok(replayedAstB)
        assert.deepEqual(replayedAstB.content, emptyThinkingBlocks)
        assert.deepEqual(replayedAstB.source['replayState'], emptyThinkingReplayState)
        assertPiAiReplayCompatible(replayedAstB)

        // Case C: Defensive toDshMessage check — incompatible pi-ai replayState without contentBlocks is never attached
        const toDsh = (manager as unknown as {
          toDshMessage: (
            msg: Record<string, unknown>,
            store: ReturnType<DshContextManager['getStore']>,
            fallbackModel: { provider: string; model: string },
          ) => { content: Array<{ type: string }>; source: Record<string, unknown> }
        }).toDshMessage.bind(manager)
        const downgraded = toDsh(
          {
            role: 'assistant',
            nodeId: astNodeId,
            content: 'Merged text',
            toolCalls: [{ callId: 'call_int_1', name: 'bash', arguments: '{"cmd":"ls"}' }],
            replayState: interleavedReplayState, // expects 3 blocks [text, tool-call, text]
          },
          storeA,
          { provider: 'anthropic', model: 'claude-3-7' },
        )
        assert.equal(downgraded.source['replayState'], undefined)
        assert.equal(downgraded.content.length, 2)
      } finally {
        manager.close()
      }
    })
  })

  it('duplicate [G, G] preserves rich image tool results, unique wire toolCallIds, and consistent KV prefix hashes with or without implicit runtime-context', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-p1-1-dup-rich-tools'
        const richImageBlocks = [
          { type: 'text', text: 'Screenshot captured' },
          { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==' },
        ]
        const prep = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'System prompt',
          newUserMessages: [
            { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Inspect UI and list files' }], source: { kind: 'user' } },
          ],
        })
        const mat0 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: prep.cursorId,
          renderedSystemPrompt: 'System prompt',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: mat0.cursorId,
          provider: 'anthropic',
          model: 'claude-3-7',
          requestMessages: mat0.messages,
          prefixHashes: mat0.prefixHashes,
          toolNames: ['screenshot', 'bash'],
          assistant: {
            id: 'a_dup_1',
            role: 'assistant',
            content: [
              { type: 'text', text: 'Running screenshot and bash.' },
              { type: 'tool-call', id: 'call_shot', name: 'screenshot', arguments: '{"target":"main"}' },
              { type: 'tool-call', id: 'call_txt', name: 'bash', arguments: '{"cmd":"ls"}' },
            ],
            source: { kind: 'model', provider: 'anthropic', model: 'claude-3-7' },
          },
          toolResults: [
            {
              id: 'tr_shot',
              role: 'tool',
              toolCallId: 'call_shot',
              content: richImageBlocks,
              source: { kind: 'tool', name: 'screenshot' },
            },
            {
              id: 'tr_txt',
              role: 'tool',
              toolCallId: 'call_txt',
              content: [{ type: 'text', text: 'index.ts' }],
              source: { kind: 'tool', name: 'bash' },
            },
          ],
          toolEventMeta: {
            call_shot: { meta: { width: 100, height: 100 }, content: richImageBlocks },
          },
          finishReason: 'tool-calls',
          startedAt: 100,
          finishedAt: 200,
        })

        // Group step atoms into container G, then append a second placement of G to form [G, G]
        const store = manager.getStore(sid)
        const stateBefore = manager.getWorkspaceViewState(sid)
        const stepPlacementIds = stateBefore.chain
          .filter((n) => n.kind === 'assistant' || n.kind === 'tool-pair')
          .map((n) => n.placementId!)
        assert.equal(stepPlacementIds.length, 3)

        const groupRes = store.applyOp({
          type: 'group.create',
          title: 'Step Group G',
          placementIds: stepPlacementIds,
        })
        const groupPlacementId = groupRes.createdId!
        const groupNodeId = store.getGraph().placements[groupPlacementId]!.nodeId
        store.applyOp({
          type: 'placement.append',
          nodeId: groupNodeId,
          moveCursor: true,
        })

        // Helper to assert actual wire messages + exact KV hash path for [G, G]
        const verifyMaterialized = (expectImplicitRuntime: boolean) => {
          const mat = manager.materialize({
            sessionId: sid,
            turn: 1,
            step: 2,
            renderedSystemPrompt: 'System prompt',
            provider: 'anthropic',
            model: 'claude-3-7',
          })
          assert.equal(mat.messages.length, mat.prefixHashes.length)

          const toolMessages = mat.messages.filter((m) => m.role === 'tool')
          assert.equal(toolMessages.length, 4, 'expected 4 tool messages for [G, G]')
          const wireCallIds = toolMessages.map((m) => m.toolCallId)
          assert.equal(new Set(wireCallIds).size, 4, 'all wire toolCallIds must be unique')
          assert.deepEqual(wireCallIds, ['call_shot', 'call_txt', 'call_shot__dup2', 'call_txt__dup2'])

          // Both original and __dup2 screenshot tool messages MUST keep the image block
          assert.deepEqual(toolMessages[0]!.content, richImageBlocks)
          assert.deepEqual(toolMessages[2]!.content, richImageBlocks)
          // Both text tool messages stay plain text
          assert.deepEqual(toolMessages[1]!.content, [{ type: 'text', text: 'index.ts' }])
          assert.deepEqual(toolMessages[3]!.content, [{ type: 'text', text: 'index.ts' }])

          // Both assistants carry matching unique tool-call IDs
          const astMessages = mat.messages.filter((m) => m.role === 'assistant')
          assert.equal(astMessages.length, 2)
          assert.deepEqual(
            astMessages[0]!.content.filter((b) => b.type === 'tool-call').map((b) => b.id),
            ['call_shot', 'call_txt'],
          )
          assert.deepEqual(
            astMessages[1]!.content.filter((b) => b.type === 'tool-call').map((b) => b.id),
            ['call_shot__dup2', 'call_txt__dup2'],
          )

          // Verify the duplicate rich tool result's prefixHash uses rich toolContentBlocks (NOT degraded plain text)
          const dupShotIdx = mat.messages.findIndex((m) => m.role === 'tool' && m.toolCallId === 'call_shot__dup2')
          assert.ok(dupShotIdx > 0)
          const prevHash = mat.prefixHashes[dupShotIdx - 1]!
          const richPayload = canonicalMessageHashPayload(
            {
              role: 'tool',
              callId: 'call_shot__dup2',
              originalCallId: 'call_shot',
              name: 'screenshot',
              content: 'Screenshot captured',
              nodeId: 'ignored',
            },
            { toolContentBlocks: richImageBlocks },
          )
          const textOnlyPayload = canonicalMessageHashPayload({
            role: 'tool',
            callId: 'call_shot__dup2',
            originalCallId: 'call_shot',
            name: 'screenshot',
            content: 'Screenshot captured',
            nodeId: 'ignored',
          })
          const expectedRichHash = hashContent(`${prevHash}|${JSON.stringify(richPayload)}`)
          const degradedTextHash = hashContent(`${prevHash}|${JSON.stringify(textOnlyPayload)}`)
          assert.notEqual(expectedRichHash, degradedTextHash)
          assert.equal(
            mat.prefixHashes[dupShotIdx],
            expectedRichHash,
            `dup2 rich tool hash must include image blocks (implicitRuntime=${expectImplicitRuntime})`,
          )

          if (expectImplicitRuntime) {
            assert.equal(mat.messages[1]?.role, 'user')
            assert.equal(mat.messages[1]?.source['kind'], 'runtime-context')
          }

          return mat
        }

        // 1. Without implicit runtime-context
        const matNoRuntime = verifyMaterialized(false)

        // 2. Add unplaced n_runtime_context node to trigger buildEffectiveMaterialization re-hash path
        store.applyOp({
          type: 'node.create',
          id: 'n_runtime_context',
          kind: 'runtime-context',
          title: 'Runtime Context',
          text: 'CWD: /workspace/demo',
          managed: 'auto',
          messageSource: { kind: 'runtime-context' },
        })
        const matWithRuntime = verifyMaterialized(true)
        assert.equal(matWithRuntime.messages.length, matNoRuntime.messages.length + 1)

        // 3. Budget / KV diff must also agree with the re-hashed prefixHashes & include image tokens
        manager.getTraceStore(sid).record({
          workspaceId: sid,
          startedAt: 300,
          finishedAt: 400,
          provider: 'anthropic',
          model: 'claude-3-7',
          request: {
            messages: [],
            prefixHashes: [...matWithRuntime.prefixHashes],
            toolNames: ['screenshot', 'bash'],
          },
          response: { finishReason: 'completed' },
          producedNodeIds: [],
        })
        const viewWithRuntime = manager.getWorkspaceViewState(sid)
        assert.equal(viewWithRuntime.budget?.kvCache.reusableMessages, matWithRuntime.messages.length)
        assert.equal(viewWithRuntime.budget?.kvCache.invalidatedTokens, 0)
        assert.ok((viewWithRuntime.budget?.kvCache.reusableTokens ?? 0) > 100)
      } finally {
        manager.close()
      }
    })
  })

  it('strict replay compatibility on native contentBlocks fast path and keyless real llm-pi-ai serialization', async (t) => {
    const dshEngineRoot = process.env['DSH_ENGINE_ROOT'] ?? ''
    const llmPiAiContextPath = join(dshEngineRoot, 'packages/llm/llm-pi-ai/src/context.ts')
    const llmPiAiReplayPath = join(dshEngineRoot, 'packages/llm/llm-pi-ai/src/replay.ts')
    if (!dshEngineRoot || !existsSync(llmPiAiContextPath) || !existsSync(llmPiAiReplayPath)) {
      t.skip('Set DSH_ENGINE_ROOT to run real DSH LLM provider serialization checks')
      return
    }

    const { toPiContext } = (await import(pathToFileURL(llmPiAiContextPath).href)) as {
      toPiContext: (
        options: { model: string; messages: readonly unknown[] },
        images?: undefined,
        onReplayDegrade?: (reason: string) => void,
      ) => {
        systemPrompt?: string
        messages: Array<{
          role: string
          api?: string
          provider?: string
          model?: string
          toolName?: string
          content: unknown
        }>
      }
    }
    const { toPiReplayState } = (await import(pathToFileURL(llmPiAiReplayPath).href)) as {
      toPiReplayState: (message: Record<string, unknown>, requestedModel?: string) => Record<string, unknown>
    }

    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        // 1. Valid interleaved [text, tool-call, text] + real pi-ai v2 replayState from toPiReplayState()
        const sidInterleaved = 'sess-p1-2-interleaved'
        const validInterleavedReplay = toPiReplayState(
          {
            role: 'assistant',
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: 'claude-3-7',
            stopReason: 'toolUse',
            timestamp: 0,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
            content: [
              { type: 'text', text: 'First check files.', textSignature: 'sig_t1' },
              { type: 'toolCall', id: 'call_i1', name: 'bash', arguments: { cmd: 'ls' }, thoughtSignature: 'sig_c1' },
              { type: 'text', text: 'Inspecting output.', textSignature: 'sig_t2' },
            ],
          },
          'claude-3-7',
        )
        const interleavedBlocks = [
          { type: 'text', text: 'First check files.' },
          { type: 'tool-call', id: 'call_i1', name: 'bash', arguments: '{"cmd":"ls"}' },
          { type: 'text', text: 'Inspecting output.' },
        ]
        manager.prepareStep({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } }],
        })
        const matI0 = manager.materialize({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        manager.onStepCommitted({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          cursorId: matI0.cursorId,
          provider: 'anthropic',
          model: 'claude-3-7',
          requestMessages: matI0.messages,
          prefixHashes: matI0.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'a_i1',
            role: 'assistant',
            content: interleavedBlocks,
            source: { kind: 'model', provider: 'anthropic', model: 'claude-3-7', replayState: validInterleavedReplay },
          },
          toolResults: [
            { id: 'tr_i1', role: 'tool', toolCallId: 'call_i1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 1,
          finishedAt: 2,
        })
        const matI1 = manager.materialize({
          sessionId: sidInterleaved,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const degradesInterleaved: string[] = []
        const piCtxInterleaved = toPiContext(
          { model: 'claude-3-7', messages: matI1.messages },
          undefined,
          (reason) => degradesInterleaved.push(reason),
        )
        assert.deepEqual(degradesInterleaved, [])
        const piAstI = piCtxInterleaved.messages.find((m) => m.role === 'assistant')!
        assert.equal(piAstI.api, 'anthropic-messages')
        assert.deepEqual(piAstI.content, [
          { type: 'text', text: 'First check files.', textSignature: 'sig_t1' },
          { type: 'toolCall', id: 'call_i1', name: 'bash', arguments: { cmd: 'ls' }, thoughtSignature: 'sig_c1' },
          { type: 'text', text: 'Inspecting output.', textSignature: 'sig_t2' },
        ])
        assert.equal(piCtxInterleaved.messages.find((m) => m.role === 'toolResult')?.toolName, 'bash')

        // 2. Empty / redacted thinking + tool-call -> zero degrade in real llm-pi-ai
        const sidRedacted = 'sess-p1-2-redacted'
        const validRedactedReplay = toPiReplayState(
          {
            role: 'assistant',
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: 'claude-3-7',
            stopReason: 'toolUse',
            timestamp: 0,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
            content: [
              { type: 'thinking', thinking: '', thinkingSignature: 'sig_redacted_0', redacted: true },
              { type: 'toolCall', id: 'call_r1', name: 'read', arguments: { path: 'a.ts' }, thoughtSignature: 'sig_tool_0' },
            ],
          },
          'claude-3-7',
        )
        manager.prepareStep({
          sessionId: sidRedacted,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_r', role: 'user', content: [{ type: 'text', text: 'Read a.ts' }], source: { kind: 'user' } },
            {
              id: 'a_r',
              role: 'assistant',
              content: [
                { type: 'reasoning', text: '' },
                { type: 'tool-call', id: 'call_r1', name: 'read', arguments: '{"path":"a.ts"}' },
              ],
              source: { kind: 'model', provider: 'anthropic', model: 'claude-3-7', replayState: validRedactedReplay },
            },
            { id: 'tr_r', role: 'tool', toolCallId: 'call_r1', content: [{ type: 'text', text: 'const x = 1' }], source: { kind: 'tool', name: 'read' } },
          ],
        })
        const matR = manager.materialize({
          sessionId: sidRedacted,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })
        const degradesRedacted: string[] = []
        const piCtxRedacted = toPiContext(
          { model: 'claude-3-7', messages: matR.messages },
          undefined,
          (reason) => degradesRedacted.push(reason),
        )
        assert.deepEqual(degradesRedacted, [])
        const piAstR = piCtxRedacted.messages.find((m) => m.role === 'assistant')!
        assert.equal(piAstR.api, 'anthropic-messages')
        assert.deepEqual(piAstR.content, [
          { type: 'thinking', thinking: '', thinkingSignature: 'sig_redacted_0', redacted: true },
          { type: 'toolCall', id: 'call_r1', name: 'read', arguments: { path: 'a.ts' }, thoughtSignature: 'sig_tool_0' },
        ])

        // 3. Corrupted / block-count-mismatched / unsupported-version replayState on native contentBlocks fast path
        const brokenReplayCases: Array<{ label: string; replayState: unknown }> = [
          {
            label: 'block-count-mismatch',
            replayState: {
              ...validInterleavedReplay,
              blocks: [{ type: 'text', textSignature: 'sig_t1' }, { type: 'tool-call', thoughtSignature: 'sig_c1' }],
            },
          },
          {
            label: 'unsupported-version-v1',
            replayState: {
              response: {
                ...(validInterleavedReplay['response'] as Record<string, unknown>),
                version: 1,
              },
              blocks: validInterleavedReplay['blocks'],
            },
          },
        ]

        // Baseline neutral session (no replayState) for exact degraded prefixHash equality
        const sidNeutral = 'sess-p1-2-neutral-ref'
        manager.prepareStep({
          sessionId: sidNeutral,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_n', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } },
            {
              id: 'a_n',
              role: 'assistant',
              content: interleavedBlocks,
              source: { kind: 'model', provider: 'anthropic', model: 'claude-3-7' },
            },
            { id: 'tr_n', role: 'tool', toolCallId: 'call_i1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
          ],
        })
        const matNeutral = manager.materialize({
          sessionId: sidNeutral,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })

        for (const testCase of brokenReplayCases) {
          const sidBroken = `sess-p1-2-${testCase.label}`
          manager.prepareStep({
            sessionId: sidBroken,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            newUserMessages: [],
            seedMessages: [
              { id: 'u_b', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } },
              {
                id: 'a_b',
                role: 'assistant',
                content: interleavedBlocks,
                source: {
                  kind: 'model',
                  provider: 'anthropic',
                  model: 'claude-3-7',
                  replayState: testCase.replayState,
                },
              },
              { id: 'tr_b', role: 'tool', toolCallId: 'call_i1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
            ],
          })
          const matBroken = manager.materialize({
            sessionId: sidBroken,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            provider: 'anthropic',
            model: 'claude-3-7',
          })
          const astBroken = matBroken.messages.find((m) => m.role === 'assistant')!
          assert.equal(astBroken.source['replayState'], undefined, `${testCase.label}: replayState must be stripped`)
          assert.deepEqual(
            astBroken.content,
            [
              { type: 'text', text: 'First check files.\nInspecting output.' },
              { type: 'tool-call', id: 'call_i1', name: 'bash', arguments: '{"cmd":"ls"}' },
            ],
            `${testCase.label}: must fall back to protocol-neutral blocks`,
          )
          assert.deepEqual(
            matBroken.prefixHashes,
            matNeutral.prefixHashes,
            `${testCase.label}: prefixHashes must reflect degraded neutral payload`,
          )

          const degrades: string[] = []
          const piCtx = toPiContext(
            { model: 'claude-3-7', messages: matBroken.messages },
            undefined,
            (reason) => degrades.push(reason),
          )
          assert.deepEqual(degrades, [], `${testCase.label}: stripped payload must not trigger llm-pi-ai degrade`)
          assert.equal(piCtx.messages.find((m) => m.role === 'assistant')?.api, 'dsh-foreign')
        }

        // 4. Cross-route mismatch (source.provider/model !== replayState.response.provider/model)
        const sidCrossRoute = 'sess-p1-2-cross-route'
        manager.prepareStep({
          sessionId: sidCrossRoute,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_cr', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } },
            {
              id: 'a_cr',
              role: 'assistant',
              content: interleavedBlocks,
              source: {
                kind: 'model',
                provider: 'openai',
                model: 'gpt-4o',
                replayState: validInterleavedReplay, // anthropic / claude-3-7
              },
            },
            { id: 'tr_cr', role: 'tool', toolCallId: 'call_i1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
          ],
        })
        const matCross = manager.materialize({
          sessionId: sidCrossRoute,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'openai',
          model: 'gpt-4o',
        })
        const astCross = matCross.messages.find((m) => m.role === 'assistant')!
        assert.equal(astCross.source['replayState'], undefined)
        assert.deepEqual(matCross.prefixHashes, matNeutral.prefixHashes)
        const degradesCross: string[] = []
        const piCtxCross = toPiContext(
          { model: 'gpt-4o', messages: matCross.messages },
          undefined,
          (reason) => degradesCross.push(reason),
        )
        assert.deepEqual(degradesCross, [])
        assert.equal(piCtxCross.messages.find((m) => m.role === 'assistant')?.api, 'dsh-foreign')

        // 5. Degraded empty-thinking-only node MUST NOT emit an empty assistant message and prefixHashes must exclude it
        const sidEmptyBaseline = 'sess-p1-2-empty-baseline'
        const sidEmptyOnly = 'sess-p1-2-empty-only'
        for (const s of [sidEmptyBaseline, sidEmptyOnly]) {
          manager.prepareStep({
            sessionId: s,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            newUserMessages: [{ id: 'u_e', role: 'user', content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } }],
          })
        }
        const emptyOnlyStore = manager.getStore(sidEmptyOnly)
        const emptyHash = computeCompiledAssistantReplayHash({ content: '' })
        const mismatchedEmptyReplay = {
          response: {
            kind: 'pi-ai',
            version: 2,
            api: 'anthropic-messages',
            provider: 'anthropic',
            model: 'claude-3-7',
            stopReason: 'stop',
          },
          blocks: [{ type: 'reasoning', thinkingSignature: 'sig_orphan', redacted: true }],
        }
        const orphanReasoningId = emptyOnlyStore.applyOp({
          type: 'node.create',
          kind: 'reasoning',
          title: 'Redacted Thinking Only',
          stepId: 'step_empty_only',
          text: '',
          model: { provider: 'openai', model: 'gpt-4o' }, // cross-route mismatch triggers degradation
          contentBlocks: [{ type: 'reasoning', text: '' }],
          replayState: mismatchedEmptyReplay,
          replayStateContentHash: emptyHash,
        }).createdId!
        emptyOnlyStore.applyOp({
          type: 'placement.append',
          nodeId: orphanReasoningId,
          moveCursor: true,
        })

        const matEmptyBaseline = manager.materialize({
          sessionId: sidEmptyBaseline,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'openai',
          model: 'gpt-4o',
        })
        const matEmptyOnly = manager.materialize({
          sessionId: sidEmptyOnly,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'openai',
          model: 'gpt-4o',
        })
        assert.equal(
          matEmptyOnly.messages.some((m) => m.role === 'assistant'),
          false,
          'degraded empty-thinking-only node must not emit an empty assistant message',
        )
        assert.equal(matEmptyOnly.messages.length, matEmptyOnly.prefixHashes.length)
        assert.deepEqual(matEmptyOnly.prefixHashes, matEmptyBaseline.prefixHashes)

        const degradesEmpty: string[] = []
        const piCtxEmpty = toPiContext(
          { model: 'gpt-4o', messages: matEmptyOnly.messages },
          undefined,
          (reason) => degradesEmpty.push(reason),
        )
        assert.deepEqual(degradesEmpty, [])
        assert.equal(piCtxEmpty.messages.some((m) => m.role === 'assistant'), false)
      } finally {
        manager.close()
      }
    })
  })

  it('deepseek-messages v1 envelope dispatch preserves native block order & thinking signatures and safely degrades corrupted envelopes in real llm-deepseek serialize()', async (t) => {
    const dshEngineRoot = process.env['DSH_ENGINE_ROOT'] ?? ''
    const llmDeepSeekSerializePath = join(dshEngineRoot, 'packages/llm/llm-deepseek/src/serialize.ts')
    const llmDeepSeekReplayPath = join(dshEngineRoot, 'packages/llm/llm-deepseek/src/replay.ts')
    if (!dshEngineRoot || !existsSync(llmDeepSeekSerializePath) || !existsSync(llmDeepSeekReplayPath)) {
      t.skip('Set DSH_ENGINE_ROOT to run real DSH LLM provider serialization checks')
      return
    }

    type DeepSeekWireRequest = {
      model: string
      messages: Array<{
        role: string
        content: Array<Record<string, unknown>>
      }>
      system?: string
    }
    const { serialize } = (await import(pathToFileURL(llmDeepSeekSerializePath).href)) as {
      serialize: (
        options: { model: string; system?: string; maxTokens?: number; reasoningEffort?: string },
        connection: {
          models: readonly { id: string; maxTokens?: number }[]
          defaults: { thinking?: 'enabled' | 'disabled'; reasoningEffort?: 'off' | 'low' | 'high' | 'max' }
          maxTokens: number
        },
        history: readonly unknown[],
        images: ReadonlyMap<string, unknown>,
        access: (ref: unknown) => undefined,
        onReplayDegrade?: (reason: string) => void,
      ) => DeepSeekWireRequest
    }
    const { replayState } = (await import(pathToFileURL(llmDeepSeekReplayPath).href)) as {
      replayState: (
        model: string,
        blocks: Array<{ type: 'text' | 'reasoning' | 'tool-call'; signature?: string }>,
      ) => Record<string, unknown>
    }

    const dsConnection = {
      models: [
        { id: 'deepseek-reasoner', maxTokens: 8192 },
        { id: 'deepseek-chat', maxTokens: 8192 },
      ],
      defaults: { thinking: 'enabled' as const, reasoningEffort: 'high' as const },
      maxTokens: 8192,
    }

    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        // 1. Valid same-route interleaved [text, reasoning(signature), tool-call, text] + real deepseek-messages v1 replayState
        const sidInterleaved = 'sess-ds-interleaved'
        const validInterleavedReplay = replayState('deepseek-reasoner', [
          { type: 'text' },
          { type: 'reasoning', signature: 'sig_ds_reason_1' },
          { type: 'tool-call' },
          { type: 'text' },
        ])
        const interleavedBlocks = [
          { type: 'text', text: 'Checking repository layout.' },
          { type: 'reasoning', text: 'Let me run ls first to inspect files.' },
          { type: 'tool-call', id: 'call_ds_1', name: 'bash', arguments: '{"cmd":"ls"}' },
          { type: 'text', text: 'Waiting for command output.' },
        ]
        manager.prepareStep({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [{ id: 'u_ds_1', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } }],
        })
        const matDs0 = manager.materialize({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-reasoner',
        })
        manager.onStepCommitted({
          sessionId: sidInterleaved,
          turn: 1,
          step: 1,
          cursorId: matDs0.cursorId,
          provider: 'deepseek',
          model: 'deepseek-reasoner',
          requestMessages: matDs0.messages,
          prefixHashes: matDs0.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'a_ds_1',
            role: 'assistant',
            content: interleavedBlocks,
            source: { kind: 'model', provider: 'deepseek', model: 'deepseek-reasoner', replayState: validInterleavedReplay },
          },
          toolResults: [
            { id: 'tr_ds_1', role: 'tool', toolCallId: 'call_ds_1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 1,
          finishedAt: 2,
        })
        const matDs1 = manager.materialize({
          sessionId: sidInterleaved,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-reasoner',
        })
        const astDs1 = matDs1.messages.find((m) => m.role === 'assistant')!
        assert.deepEqual(astDs1.source['replayState'], validInterleavedReplay)
        assert.deepEqual(astDs1.content, interleavedBlocks)

        const degradesInterleaved: string[] = []
        const wireInterleaved = serialize(
          { model: 'deepseek-reasoner' },
          dsConnection,
          matDs1.messages,
          new Map(),
          () => undefined,
          (reason) => degradesInterleaved.push(reason),
        )
        assert.deepEqual(degradesInterleaved, [])
        const wireAstInterleaved = wireInterleaved.messages.find((m) => m.role === 'assistant')!
        assert.deepEqual(wireAstInterleaved.content, [
          { type: 'text', text: 'Checking repository layout.' },
          { type: 'thinking', thinking: 'Let me run ls first to inspect files.', signature: 'sig_ds_reason_1' },
          { type: 'tool_use', id: 'call_ds_1', name: 'bash', input: { cmd: 'ls' } },
          { type: 'text', text: 'Waiting for command output.' },
        ])

        // 2. Empty reasoning text + signature + tool-call -> lossless preservation and exact thinking.signature in real serialize()
        const sidEmptyThinking = 'sess-ds-empty-thinking'
        const validEmptyThinkingReplay = replayState('deepseek-reasoner', [
          { type: 'reasoning', signature: 'sig_ds_empty_think' },
          { type: 'tool-call' },
        ])
        const emptyThinkingBlocks = [
          { type: 'reasoning', text: '' },
          { type: 'tool-call', id: 'call_ds_r1', name: 'read', arguments: '{"path":"a.ts"}' },
        ]
        manager.prepareStep({
          sessionId: sidEmptyThinking,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_ds_r', role: 'user', content: [{ type: 'text', text: 'Read a.ts' }], source: { kind: 'user' } },
            {
              id: 'a_ds_r',
              role: 'assistant',
              content: emptyThinkingBlocks,
              source: { kind: 'model', provider: 'deepseek', model: 'deepseek-reasoner', replayState: validEmptyThinkingReplay },
            },
            { id: 'tr_ds_r', role: 'tool', toolCallId: 'call_ds_r1', content: [{ type: 'text', text: 'const x = 1' }], source: { kind: 'tool', name: 'read' } },
          ],
        })
        const matDsEmptyThinking = manager.materialize({
          sessionId: sidEmptyThinking,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-reasoner',
        })
        const astDsEmptyThinking = matDsEmptyThinking.messages.find((m) => m.role === 'assistant')!
        assert.deepEqual(astDsEmptyThinking.source['replayState'], validEmptyThinkingReplay)
        assert.deepEqual(astDsEmptyThinking.content, emptyThinkingBlocks)

        const degradesEmptyThinking: string[] = []
        const wireEmptyThinking = serialize(
          { model: 'deepseek-reasoner' },
          dsConnection,
          matDsEmptyThinking.messages,
          new Map(),
          () => undefined,
          (reason) => degradesEmptyThinking.push(reason),
        )
        assert.deepEqual(degradesEmptyThinking, [])
        const wireAstEmptyThinking = wireEmptyThinking.messages.find((m) => m.role === 'assistant')!
        assert.deepEqual(wireAstEmptyThinking.content, [
          { type: 'thinking', thinking: '', signature: 'sig_ds_empty_think' },
          { type: 'tool_use', id: 'call_ds_r1', name: 'read', input: { path: 'a.ts' } },
        ])

        // 3. Corrupted envelopes (version: 2, model mismatch, block-count mismatch, invalid signature on non-reasoning block)
        const sidNeutral = 'sess-ds-neutral-ref'
        manager.prepareStep({
          sessionId: sidNeutral,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [],
          seedMessages: [
            { id: 'u_ds_n', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } },
            {
              id: 'a_ds_n',
              role: 'assistant',
              content: interleavedBlocks,
              source: { kind: 'model', provider: 'deepseek', model: 'deepseek-reasoner' },
            },
            { id: 'tr_ds_n', role: 'tool', toolCallId: 'call_ds_1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
          ],
        })
        const matNeutral = manager.materialize({
          sessionId: sidNeutral,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-reasoner',
        })

        const brokenDeepSeekCases: Array<{ label: string; sourceModel: string; replayState: unknown }> = [
          {
            label: 'unsupported-version-v2',
            sourceModel: 'deepseek-reasoner',
            replayState: {
              response: { kind: 'deepseek-messages', version: 2, model: 'deepseek-reasoner' },
              blocks: validInterleavedReplay['blocks'],
            },
          },
          {
            label: 'model-mismatch',
            sourceModel: 'deepseek-chat',
            replayState: validInterleavedReplay, // response.model is 'deepseek-reasoner'
          },
          {
            label: 'block-count-mismatch',
            sourceModel: 'deepseek-reasoner',
            replayState: {
              response: validInterleavedReplay['response'],
              blocks: [{ type: 'text' }, { type: 'reasoning', signature: 'sig_ds_reason_1' }],
            },
          },
          {
            label: 'signature-on-non-reasoning-block',
            sourceModel: 'deepseek-reasoner',
            replayState: {
              response: validInterleavedReplay['response'],
              blocks: [
                { type: 'text', signature: 'illegal_text_sig' },
                { type: 'reasoning', signature: 'sig_ds_reason_1' },
                { type: 'tool-call' },
                { type: 'text' },
              ],
            },
          },
        ]

        for (const testCase of brokenDeepSeekCases) {
          const sidBroken = `sess-ds-broken-${testCase.label}`
          manager.prepareStep({
            sessionId: sidBroken,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            newUserMessages: [],
            seedMessages: [
              { id: 'u_ds_b', role: 'user', content: [{ type: 'text', text: 'List files' }], source: { kind: 'user' } },
              {
                id: 'a_ds_b',
                role: 'assistant',
                content: interleavedBlocks,
                source: {
                  kind: 'model',
                  provider: 'deepseek',
                  model: testCase.sourceModel,
                  replayState: testCase.replayState,
                },
              },
              { id: 'tr_ds_b', role: 'tool', toolCallId: 'call_ds_1', content: [{ type: 'text', text: 'README.md' }], source: { kind: 'tool', name: 'bash' } },
            ],
          })
          const matBroken = manager.materialize({
            sessionId: sidBroken,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            provider: 'deepseek',
            model: testCase.sourceModel,
          })
          const astBroken = matBroken.messages.find((m) => m.role === 'assistant')!
          assert.equal(astBroken.source['replayState'], undefined, `${testCase.label}: replayState must be stripped`)
          assert.deepEqual(
            astBroken.content,
            [
              { type: 'reasoning', text: 'Let me run ls first to inspect files.' },
              { type: 'text', text: 'Checking repository layout.\nWaiting for command output.' },
              { type: 'tool-call', id: 'call_ds_1', name: 'bash', arguments: '{"cmd":"ls"}' },
            ],
            `${testCase.label}: must degrade to protocol-neutral assistant blocks`,
          )
          assert.deepEqual(
            matBroken.prefixHashes,
            matNeutral.prefixHashes,
            `${testCase.label}: prefixHashes must sync with degraded neutral payload`,
          )

          const degradesBroken: string[] = []
          const wireBroken = serialize(
            { model: testCase.sourceModel },
            dsConnection,
            matBroken.messages,
            new Map(),
            () => undefined,
            (reason) => degradesBroken.push(reason),
          )
          assert.deepEqual(degradesBroken, [], `${testCase.label}: stripped payload must not trigger onReplayDegrade`)
          const wireAstBroken = wireBroken.messages.find((m) => m.role === 'assistant')!
          assert.deepEqual(wireAstBroken.content, [
            { type: 'thinking', thinking: 'Let me run ls first to inspect files.' },
            { type: 'text', text: 'Checking repository layout.\nWaiting for command output.' },
            { type: 'tool_use', id: 'call_ds_1', name: 'bash', input: { cmd: 'ls' } },
          ])
        }

        // 4. Degraded empty-thinking-only DeepSeek node MUST NOT emit an empty assistant message
        const sidDsEmptyBaseline = 'sess-ds-empty-only-baseline'
        const sidDsEmptyOnly = 'sess-ds-empty-only'
        for (const s of [sidDsEmptyBaseline, sidDsEmptyOnly]) {
          manager.prepareStep({
            sessionId: s,
            turn: 1,
            step: 1,
            renderedSystemPrompt: 'Sys',
            newUserMessages: [{ id: 'u_ds_e', role: 'user', content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } }],
          })
        }
        const dsEmptyStore = manager.getStore(sidDsEmptyOnly)
        const emptyHash = computeCompiledAssistantReplayHash({ content: '' })
        const mismatchedDsEmptyReplay = replayState('deepseek-reasoner', [
          { type: 'reasoning', signature: 'sig_ds_orphan' },
        ])
        const orphanReasoningId = dsEmptyStore.applyOp({
          type: 'node.create',
          kind: 'reasoning',
          title: 'DeepSeek Empty Thinking Only',
          stepId: 'step_ds_empty_only',
          text: '',
          model: { provider: 'deepseek', model: 'deepseek-chat' }, // model mismatch triggers degradation
          contentBlocks: [{ type: 'reasoning', text: '' }],
          replayState: mismatchedDsEmptyReplay,
          replayStateContentHash: emptyHash,
        }).createdId!
        dsEmptyStore.applyOp({
          type: 'placement.append',
          nodeId: orphanReasoningId,
          moveCursor: true,
        })

        const matDsEmptyBaseline = manager.materialize({
          sessionId: sidDsEmptyBaseline,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-chat',
        })
        const matDsEmptyOnly = manager.materialize({
          sessionId: sidDsEmptyOnly,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-chat',
        })
        assert.equal(
          matDsEmptyOnly.messages.some((m) => m.role === 'assistant'),
          false,
          'degraded empty-thinking-only DeepSeek node must not emit an empty assistant message',
        )
        assert.equal(matDsEmptyOnly.messages.length, matDsEmptyOnly.prefixHashes.length)
        assert.deepEqual(matDsEmptyOnly.prefixHashes, matDsEmptyBaseline.prefixHashes)

        const degradesDsEmpty: string[] = []
        const wireDsEmpty = serialize(
          { model: 'deepseek-chat' },
          dsConnection,
          matDsEmptyOnly.messages,
          new Map(),
          () => undefined,
          (reason) => degradesDsEmpty.push(reason),
        )
        assert.deepEqual(degradesDsEmpty, [])
        assert.equal(wireDsEmpty.messages.some((m) => m.role === 'assistant'), false)
      } finally {
        manager.close()
      }
    })
  })
})
