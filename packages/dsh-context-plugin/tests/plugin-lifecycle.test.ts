import assert from 'node:assert/strict'
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import {
  DshContextManager,
  createContextTools,
} from '../src/index.ts'
import { mountHttpRoutes, withTempDir } from './fixtures/plugin-harness.ts'

describe('dsh-context-plugin manager lifecycle, projections, solidification & tools', () => {
  it('recovers missing tool names on tool-exchange and supports tail/minTokens filtering', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-tool-fallback'

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System instructions.',
        newUserMessages: [
          {
            id: 'u1',
            role: 'user',
            content: [{ type: 'text', text: 'Run a shell command' }],
            source: { kind: 'user' },
          },
        ],
      })

      const mat = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System instructions.',
        provider: 'test',
        model: 'test-model',
      })

      // Simulate a DSH ToolResultMessage whose source does NOT carry `name`
      manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat.cursorId,
        provider: 'test',
        model: 'test-model',
        requestMessages: mat.messages,
        prefixHashes: mat.prefixHashes,
        toolNames: ['bash'],
        assistant: {
          id: 'a1',
          role: 'assistant',
          content: [
            { type: 'text', text: 'Checking files...' },
            { type: 'tool-call', id: 'call_42', name: 'bash', arguments: '{"cmd":"ls"}' },
          ],
          source: { kind: 'model' },
        },
        toolResults: [
          {
            id: 'tr1',
            role: 'tool',
            toolCallId: 'call_42',
            content: [{ type: 'text', text: 'X'.repeat(1600) }],
            source: { kind: 'tool' }, // intentionally missing `name`
          },
        ],
        finishReason: 'tool-calls',
        startedAt: Date.now() - 50,
        finishedAt: Date.now(),
      })

      const fullMap = manager.inspectContextMap(sid)
      assert.match(fullMap.text, /call:bash\(call_42\)/)
      const fullRows = fullMap.data['rows'] as Array<{
        kind: string
        calls?: Array<{ callId: string; name: string; tokens: number }>
      }>
      const pairRow = fullRows.find((r) => r.kind === 'tool-pair')
      assert.equal(pairRow?.calls?.[0]?.callId, 'call_42')
      assert.equal(pairRow?.calls?.[0]?.name, 'bash')

      // minTokens filter should isolate the large tool-pair node
      const bigOnly = manager.inspectContextMap(sid, { minTokens: 200 })
      const bigRows = bigOnly.data['rows'] as Array<{ kind: string }>
      assert.equal(bigRows.length, 1)
      assert.equal(bigRows[0]?.kind, 'tool-pair')

      // tail filter should keep only the last row
      const tail1 = manager.inspectContextMap(sid, { tail: 1 })
      const tailRows = tail1.data['rows'] as Array<{ kind: string }>
      assert.equal(tailRows.length, 1)
      assert.equal(tailRows[0]?.kind, 'tool-pair')
      assert.match(tail1.text, /earlier rows omitted by tail=1/)
    })
  })

  it('supports context_branch, context_switch, and context_slice tools', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const tools = createContextTools(manager)
      const byName = new Map(tools.map((t) => [t.name, t]))
      const sid = 'sess-branch-slice'
      const exec = { agent: { session: { id: sid } } }

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Base system',
        newUserMessages: [
          {
            id: 'u1',
            role: 'user',
            content: [{ type: 'text', text: 'Branch A prompt' }],
            source: { kind: 'user' },
          },
        ],
      })

      const initialState = manager.getWorkspaceViewState(sid)
      const pSys = initialState.chain[0]!.placementId!
      const pUserA = initialState.chain[1]!.placementId!
      const nSys = initialState.chain[0]!.nodeId
      const nUserA = initialState.chain[1]!.nodeId

      // Branch from pSys via context_branch
      const branchRes = await byName.get('context_branch')!.execute(
        {
          fromPlacementId: pSys,
          kind: 'user',
          title: 'Branch B',
          text: 'Alternative exploration',
          label: 'plan-b',
        } as never,
        exec,
      )
      const pUserB = (branchRes.data as { placementId: string }).placementId
      assert.ok(pUserB)

      // Switch sibling back to Branch A using context_switch siblingOf + direction
      await byName.get('context_switch')!.execute(
        { siblingOf: pUserB, direction: 'prev' } as never,
        exec,
      )
      const afterSwitch = manager.getWorkspaceViewState(sid)
      assert.equal(afterSwitch.graph?.activeCursor.kind, 'placement')
      if (afterSwitch.graph?.activeCursor.kind === 'placement') {
        assert.equal(afterSwitch.graph.activeCursor.placementId, pUserA)
      }

      // Create & activate a custom slice via context_slice
      const sliceRes = await byName.get('context_slice')!.execute(
        {
          action: 'create',
          title: 'Focused Slice',
          nodeIds: [nSys, nUserA],
          activate: true,
        } as never,
        exec,
      )
      const sliceId = (sliceRes.data as { sliceId: string }).sliceId
      const sliceMap = await byName.get('context_map')!.execute({} as never, exec)
      assert.match(sliceMap.text, new RegExp(`cursor: slice:${sliceId}`))
      assert.match(sliceMap.text, /\[slice/)

      // Delete slice
      await byName.get('context_slice')!.execute({ action: 'delete', sliceId } as never, exec)
      const listRes = await byName.get('context_slice')!.execute({ action: 'list' } as never, exec)
      assert.match(listRes.text, /No slices/)
    })
  })

  it('treats System Prompt as a plain editable node and appends Runtime Context as chronological context snapshots preserving KV prefix', async () => {
    await withTempDir((dir) => {
      const liveFile = join(dir, 'live-note.txt')
      writeFileSync(liveFile, 'LIVE DISK CONTENT v1', 'utf8')

      const manager = new DshContextManager(dir)
      const sid = 'sess-runtime-align'

      manager.prepareStep({
        sessionId: sid,
        cwd: dir,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System prompt A',
        runtimeContext: {
          id: 'rt1',
          role: 'user',
          content: [{ type: 'text', text: 'Runtime env: cwd=/repo' }],
          source: {
            kind: 'runtime-context',
            form: 'snapshot',
            sections: [{ name: 'cwd', text: '/repo' }],
          },
        },
        newUserMessages: [
          {
            id: 'u1',
            role: 'user',
            content: [{ type: 'text', text: 'Hello runtime alignment' }],
            source: { kind: 'user', requestId: 'req-1' },
          },
        ],
      })

      // Add a live file-ref to verify effectiveText surfaces real disk content
      const store = manager.getStore(sid)
      const fileNodeId = store.applyOp({
        type: 'node.create',
        kind: 'file-ref',
        title: 'Live Note',
        fileRef: { path: liveFile, mode: 'live' },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: fileNodeId, moveCursor: true })

      // Issue 2: System Prompt is a normal editable system node (no managed: 'auto')
      const stateBeforeEdit = manager.getWorkspaceViewState(sid)
      assert.equal(stateBeforeEdit.chain[0]?.kind, 'system')
      assert.equal(stateBeforeEdit.chain[0]?.managed, undefined)

      // User edits System Prompt directly; subsequent prepareStep/materialize with different host prompt must NOT overwrite it
      store.applyOp({ type: 'node.edit', nodeId: 'n_system', text: 'User custom system prompt' })

      const mat1 = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Host changed system prompt v2',
        runtimeContext: {
          id: 'rt1',
          role: 'user',
          content: [{ type: 'text', text: 'Runtime env: cwd=/repo' }],
          source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: 'cwd', text: '/repo' }] },
        },
        provider: 'test',
        model: 'test-model',
      })

      const state = manager.getWorkspaceViewState(sid)
      // Order: [system, user, context(runtime-context), live file-ref]
      assert.equal(mat1.messages.length, 4)
      assert.equal(mat1.prefixHashes.length, 4)
      assert.equal(state.chain.length, 4)
      assert.equal(state.chain[0]?.kind, 'system')
      assert.equal(state.chain[0]?.body.text, 'User custom system prompt')
      assert.equal(state.chain[1]?.kind, 'user')
      assert.equal(state.chain[2]?.kind, 'context')
      assert.equal(state.chain[2]?.implicit, undefined)
      assert.equal(state.chain[2]?.messageSource?.['kind'], 'runtime-context')
      assert.equal(state.chain[2]?.effectiveText, 'Runtime env: cwd=/repo')
      assert.equal(state.chain[3]?.kind, 'file-ref')
      assert.match(state.chain[3]?.effectiveText ?? '', /LIVE DISK CONTENT v1/)

      // Materialized messages must match exact same order and preserve custom system prompt & runtime-context source
      assert.equal(mat1.messages[0]?.role, 'system')
      assert.equal(mat1.messages[0]?.content[0]?.text, 'User custom system prompt')
      assert.equal(mat1.messages[1]?.source['kind'], 'user')
      assert.equal(mat1.messages[2]?.source['kind'], 'runtime-context')
      assert.match(String(mat1.messages[3]?.content[0]?.text ?? ''), /LIVE DISK CONTENT v1/)

      // Duplicate identical runtime-context snapshot is not duplicated
      manager.prepareStep({
        sessionId: sid,
        cwd: dir,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'Host changed system prompt v2',
        runtimeContext: {
          id: 'rt1_dup',
          role: 'user',
          content: [{ type: 'text', text: 'Runtime env: cwd=/repo' }],
          source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: 'cwd', text: '/repo' }] },
        },
        newUserMessages: [],
      })
      assert.equal(manager.getWorkspaceViewState(sid).chain.length, 4)

      // When runtime-context changes in a later turn, append a new snapshot chronologically so earlier KV prefix hashes remain 100% intact!
      manager.prepareStep({
        sessionId: sid,
        cwd: dir,
        turn: 2,
        step: 2,
        renderedSystemPrompt: 'Host changed system prompt v2',
        runtimeContext: {
          id: 'rt2',
          role: 'user',
          content: [{ type: 'text', text: 'Runtime env: cwd=/repo/sub' }],
          source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: 'cwd', text: '/repo/sub' }] },
        },
        newUserMessages: [],
      })
      const mat2 = manager.materialize({
        sessionId: sid,
        turn: 2,
        step: 2,
        renderedSystemPrompt: 'Host changed system prompt v2',
        provider: 'test',
        model: 'test-model',
      })
      assert.equal(mat2.messages.length, 5)
      assert.deepEqual(mat2.prefixHashes.slice(0, 4), mat1.prefixHashes)
      assert.equal(mat2.messages[4]?.source['kind'], 'runtime-context')
      assert.equal(mat2.messages[4]?.content[0]?.text, 'Runtime env: cwd=/repo/sub')
    })
  })

  it('tracks revision, recentCommits receipts, origin, toolMeta, and persisted user contentBlocks', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-receipts-meta'

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System',
        newUserMessages: [
          {
            id: 'msg-u-img',
            role: 'user',
            content: [
              { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
            ],
            source: { kind: 'user', requestId: 'req-img-1' },
          },
        ],
      })

      const mat = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System',
        provider: 'mock',
        model: 'mock-m',
      })
      const userMsg = mat.messages.find((m) => m.role === 'user')
      assert.ok(userMsg)
      assert.equal(userMsg.content[0]?.type, 'image')

      manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat.cursorId,
        attemptId: `${sid}:1`,
        provider: 'mock',
        model: 'mock-m',
        requestMessages: mat.messages,
        prefixHashes: mat.prefixHashes,
        toolNames: ['read_file'],
        assistant: {
          id: 'msg-a-1',
          role: 'assistant',
          content: [
            { type: 'text', text: 'Reading file' },
            { type: 'tool-call', id: 'call_read_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
          ],
          source: { kind: 'model' },
        },
        toolResults: [
          {
            id: 'msg-tr-1',
            role: 'tool',
            toolCallId: 'call_read_1',
            content: [{ type: 'text', text: 'export const x = 1' }],
            source: { kind: 'tool', name: 'read_file' },
          },
        ],
        toolEventMeta: {
          call_read_1: {
            meta: { path: 'a.ts', lines: 1, totalLines: 1, lang: 'ts' },
            content: [{ type: 'text', text: 'export const x = 1' }],
          },
        },
        finishReason: 'tool-calls',
        startedAt: 100,
        finishedAt: 200,
      })

      const state = manager.getWorkspaceViewState(sid)
      assert.equal(typeof state.revision, 'number')
      assert.ok(state.revision > 0)
      assert.equal(state.recentCommits.length, 3)
      assert.equal(state.recentCommits[0]?.origin?.messageId, 'msg-u-img')
      assert.equal(state.recentCommits[0]?.origin?.requestId, 'req-img-1')
      assert.equal(state.recentCommits[1]?.origin?.attemptId, `${sid}:1`)
      assert.equal(state.recentCommits[2]?.origin?.attemptId, `${sid}:1`)
      assert.deepEqual(state.recentCommits[2]?.origin?.callIds, ['call_read_1'])

      const toolNode = state.chain.find((c) => c.kind === 'tool-pair')
      assert.ok(toolNode)
      assert.equal(toolNode.origin?.attemptId, `${sid}:1`)
      assert.deepEqual(toolNode.toolMeta?.['call_read_1']?.meta, {
        path: 'a.ts',
        lines: 1,
        totalLines: 1,
        lang: 'ts',
      })

      // Simulate restart with a fresh DshContextManager instance: image attachment must persist on disk!
      const freshManager = new DshContextManager(dir)
      const reloadedMat = freshManager.materialize({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'System',
        provider: 'mock',
        model: 'mock-m',
      })
      const reloadedUser = reloadedMat.messages.find((m) => m.role === 'user')
      assert.ok(reloadedUser)
      assert.equal(reloadedUser.content[0]?.type, 'image')
    })
  })

  it('commits step onto originating cursorId without landing on a branch switched mid-step', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-cursor-safety'

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        newUserMessages: [
          { id: 'u-a', role: 'user', content: [{ type: 'text', text: 'Branch A question' }], source: { kind: 'user' } },
        ],
      })

      const matA = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        provider: 'mock',
        model: 'mock-m',
      })
      const originPlacementId = matA.cursorId.replace(/^placement:/, '')

      // Simulate user switching activeCursor to a different branch B while Branch A is still generating
      const store = manager.getStore(sid)
      const stateBeforeSwitch = manager.getWorkspaceViewState(sid)
      const pSys = stateBeforeSwitch.chain[0]!.placementId!
      const altNodeId = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Branch B',
        text: 'Branch B question',
      }).createdId!
      const pBranchB = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pSys,
        nodeId: altNodeId,
        label: 'B',
        moveCursor: true,
      }).createdId!

      // Now Branch A finishes and commits using matA.cursorId
      manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: matA.cursorId,
        attemptId: `${sid}:1`,
        provider: 'mock',
        model: 'mock-m',
        requestMessages: matA.messages,
        prefixHashes: matA.prefixHashes,
        toolNames: [],
        assistant: {
          id: 'a-for-branch-a',
          role: 'assistant',
          content: [{ type: 'text', text: 'Answer for Branch A' }],
          source: { kind: 'model' },
        },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 100,
        finishedAt: 200,
      })

      const graphAfter = store.getGraph()
      // Active cursor must remain on Branch B (user was NOT yanked away)
      assert.deepEqual(graphAfter.activeCursor, { kind: 'placement', placementId: pBranchB })
      // The committed assistant placement must be attached under Branch A's originPlacementId, NOT pBranchB
      const receipt = manager.getWorkspaceViewState(sid).recentCommits.at(-1)
      assert.ok(receipt?.placementId)
      const committedPlacement = graphAfter.placements[receipt.placementId]
      assert.equal(committedPlacement?.parentId, originPlacementId)
      assert.notEqual(committedPlacement?.parentId, pBranchB)
    })
  })

  it('propagates turn-bound cursor across multi-step tool turns, deduplicates commitKey, seeds fork history, and guards HTTP conflicts', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-fork-multistep'

      // 1. Fork takeover with seedMessages preserves inherited parent messages on first materialize
      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'SYS',
        seedMessages: [
          { id: 'm_u0', role: 'user', content: [{ type: 'text', text: 'Inherited question' }], source: { kind: 'user' } },
          { id: 'm_a0', role: 'assistant', content: [{ type: 'text', text: 'Inherited answer' }], source: { kind: 'model', provider: 'p', model: 'm' } },
        ],
        lineage: { parentSessionId: 'sess-parent', isSeeded: true },
        newUserMessages: [
          { id: 'm_u1', role: 'user', content: [{ type: 'text', text: 'Fork follow-up' }], source: { kind: 'user' } },
        ],
      })
      const mat1 = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'SYS',
        provider: 'p',
        model: 'm',
      })
      assert.deepEqual(
        mat1.messages.map((m) => (m.content[0] as { text?: string })?.text),
        ['SYS', 'Inherited question', 'Inherited answer', 'Fork follow-up'],
      )

      // 2. Switch user cursor to an unrelated branch B mid-step, commit step 1 -> returns nextCursorId on branch A
      const store = manager.getStore(sid)
      const nB = store.applyOp({ type: 'node.create', kind: 'user', title: 'B', text: 'Branch B' }).createdId!
      store.applyOp({ type: 'placement.branch', fromPlacementId: 'p_system', nodeId: nB, moveCursor: true })

      const commit1 = manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat1.cursorId,
        commitKey: `${sid}:t1:s1:seq10`,
        provider: 'p',
        model: 'm',
        requestMessages: mat1.messages,
        prefixHashes: mat1.prefixHashes,
        toolNames: ['read'],
        assistant: {
          id: 'm_a1',
          role: 'assistant',
          content: [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }],
          source: { kind: 'model' },
        },
        toolResults: [
          { id: 'm_t1', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'file ok' }], source: { kind: 'tool', name: 'read' } },
        ],
        finishReason: 'tool-calls',
        startedAt: 1,
        finishedAt: 2,
      })
      assert.ok(commit1.nextCursorId?.startsWith('placement:'))

      // Duplicate commit with same commitKey is idempotent and returns same cursor without adding duplicate nodes
      const revBeforeDup = store.getGraph().revision
      const commit1Dup = manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat1.cursorId,
        commitKey: `${sid}:t1:s1:seq10`,
        provider: 'p',
        model: 'm',
        requestMessages: mat1.messages,
        prefixHashes: mat1.prefixHashes,
        toolNames: ['read'],
        assistant: {
          id: 'm_a1',
          role: 'assistant',
          content: [{ type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' }],
          source: { kind: 'model' },
        },
        toolResults: [
          { id: 'm_t1', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'file ok' }], source: { kind: 'tool', name: 'read' } },
        ],
        finishReason: 'tool-calls',
        startedAt: 1,
        finishedAt: 2,
      })
      assert.equal(commit1Dup.nextCursorId, commit1.nextCursorId)
      assert.equal(store.getGraph().revision, revBeforeDup)

      // Step 2 materializes using commit1.nextCursorId -> sees Branch A + tool result, NOT Branch B
      const mat2 = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 2,
        cursorId: commit1.nextCursorId,
        renderedSystemPrompt: 'SYS',
        provider: 'p',
        model: 'm',
      })
      assert.ok(mat2.messages.some((m) => m.role === 'tool' && (m.content[0] as { text?: string })?.text === 'file ok'))
      assert.ok(!mat2.messages.some((m) => (m.content[0] as { text?: string })?.text === 'Branch B'))

      // 3. HTTP atomic insert rollback & 409 expectedRevision / expectedCursorId conflict
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      const nodesBeforeBadInsert = Object.keys(store.getGraph().nodes).length
      const badInsertRes = await routes.get('/api/context-os.insert')!.fetch(
        new Request('http://localhost/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            targetContainerId: 'n_missing_container',
            kind: 'user',
            text: 'should not leak',
          }),
        }),
      )
      assert.equal(badInsertRes.status, 400)
      assert.equal(Object.keys(store.getGraph().nodes).length, nodesBeforeBadInsert)

      const staleOpRes = await routes.get('/api/context-os.op')!.fetch(
        new Request('http://localhost/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            expectedRevision: 0,
            op: { type: 'node.create', kind: 'note', title: 'stale', text: 'x' },
          }),
        }),
      )
      assert.equal(staleOpRes.status, 409)

      const staleRunRes = await routes.get('/api/context-os.run')!.fetch(
        new Request('http://localhost/api/context-os.run', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            expectedCursorId: 'placement:p_wrong',
          }),
        }),
      )
      assert.equal(staleRunRes.status, 409)

      // Path traversal sessionId must be rejected
      const badSidRes = await routes.get('/api/context-os.state')!.fetch(
        new Request('http://localhost/api/context-os.state?sessionId=..%2Fevil'),
      )
      assert.equal(badSidRes.status, 400)

      dispose()
    })
  })

  it('classifies host injections as first-class context nodes, captures rpcId, preserves waking triggers & developer messages, and round-trips messageSource', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-issue14-sources'

      const userMsg = {
        id: 'm_human_1',
        role: 'user' as const,
        content: [{ type: 'text', text: '早上好~' }],
        source: { kind: 'user', rpcId: 'rpc-morning-1', clientTimeZone: 'Asia/Shanghai' },
      }
      const agentInstructionsMsg = {
        id: 'm_instr_1',
        role: 'user' as const,
        content: [{ type: 'text', text: '<system-reminder>\nWorkspace instructions from AGENTS.md\n</system-reminder>' }],
        source: {
          kind: 'agent-instructions',
          form: 'instructions',
          baseline: true,
          changes: [{ path: '$DSH_HOME/AGENTS.md', action: 'load' }],
        },
      }
      const runtimeMsg = {
        id: 'm_rt_1',
        role: 'user' as const,
        content: [{ type: 'text', text: '<system-reminder>\nCurrent session info\n</system-reminder>' }],
        source: {
          kind: 'runtime-context',
          form: 'snapshot',
          sections: [{ name: 'session', text: 'cwd=/workspace/demo' }],
        },
      }
      const skillCatalogMsg = {
        id: 'm_skills_1',
        role: 'user' as const,
        content: [{ type: 'text', text: '<system-reminder>\nAvailable skills\n</system-reminder>' }],
        source: {
          kind: 'skill-catalog',
          form: 'catalog',
          entries: [{ name: 'rising-sea' }, { name: 'unslop' }],
        },
      }
      const timeContextMsg = {
        id: 'm_time_1',
        role: 'user' as const,
        content: [{ type: 'text', text: 'Time sampled while preparing turn 1, step 1: 2026-12-10T09:18:02+08:00' }],
        source: {
          kind: 'time-context',
          form: 'snapshot',
          sections: [{ name: 'time', text: '2026-12-10T09:18:02+08:00' }],
        },
      }

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System prompt',
        runtimeContext: runtimeMsg,
        newUserMessages: [userMsg, agentInstructionsMsg, skillCatalogMsg, timeContextMsg],
        admittedMessages: [userMsg, agentInstructionsMsg, runtimeMsg, skillCatalogMsg, timeContextMsg],
      })

      const state = manager.getWorkspaceViewState(sid)
      assert.equal(state.chain.length, 6)
      assert.equal(state.chain[0]?.kind, 'system')

      // Only the human message is kind: 'user', and rpcId is captured in origin.requestId
      assert.equal(state.chain[1]?.kind, 'user')
      assert.equal(state.chain[1]?.body.text, '早上好~')
      assert.equal(state.chain[1]?.origin?.requestId, 'rpc-morning-1')
      assert.equal(state.chain[1]?.messageSource?.['kind'], 'user')

      // All 4 host injections are first-class 'context' nodes with intact messageSource
      const injected = state.chain.slice(2)
      assert.deepEqual(
        injected.map((n) => n.kind),
        ['context', 'context', 'context', 'context'],
      )
      assert.deepEqual(
        injected.map((n) => n.messageSource?.['kind']),
        ['agent-instructions', 'runtime-context', 'skill-catalog', 'time-context'],
      )
      assert.equal(injected[0]?.title, '工作区指令 · AGENTS.md')
      assert.equal(injected[2]?.title, '技能目录 (2)')
      assert.equal(injected[3]?.title, '时间采样')

      // materialize() round-trips exact MessageSource back to LLM/host
      const mat = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System prompt',
        provider: 'mock',
        model: 'mock-1',
      })
      assert.deepEqual(
        mat.messages.map((m) => m.source['kind']),
        ['system-prompt', 'user', 'agent-instructions', 'runtime-context', 'skill-catalog', 'time-context'],
      )
      assert.equal(mat.messages[1]?.source['rpcId'], 'rpc-morning-1')

      // Turn 2: waking turn-trigger (schedule) + developer message in seeded history
      const scheduleMsg = {
        id: 'm_sched_1',
        role: 'user' as const,
        content: [{ type: 'text', text: 'Cron fired' }],
        source: { kind: 'schedule', form: 'notice', summary: 'Daily check' },
      }
      manager.prepareStep({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'System prompt',
        newUserMessages: [scheduleMsg],
        admittedMessages: [scheduleMsg],
        wakingMessageIds: ['m_sched_1'],
      })
      const afterWake = manager.getWorkspaceViewState(sid)
      const wakeNode = afterWake.chain.at(-1)
      assert.equal(wakeNode?.kind, 'context')
      assert.equal(wakeNode?.trigger, true)
      assert.equal(wakeNode?.messageSource?.['kind'], 'schedule')

      // Historical takeover with developer/message + host injections preserves roles & sources
      const seedSid = 'sess-issue14-seed'
      manager.prepareStep({
        sessionId: seedSid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        seedMessages: [
          userMsg,
          agentInstructionsMsg,
          {
            id: 'm_dev_1',
            role: 'developer',
            content: [{ type: 'tool-addition', toolName: 'send_meme' }],
            source: { kind: 'tool-registry' },
          },
          {
            id: 'm_ast_1',
            role: 'assistant',
            content: [{ type: 'text', text: '早上好呀~' }],
            source: { kind: 'model', provider: 'p', model: 'm' },
          },
        ],
        newUserMessages: [],
        admittedMessages: [],
      })
      const seedMat = manager.materialize({
        sessionId: seedSid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      assert.deepEqual(
        seedMat.messages.map((m) => ({ role: m.role, sourceKind: m.source['kind'] })),
        [
          { role: 'system', sourceKind: 'system-prompt' },
          { role: 'user', sourceKind: 'user' },
          { role: 'user', sourceKind: 'agent-instructions' },
          { role: 'developer', sourceKind: 'tool-registry' },
          { role: 'assistant', sourceKind: 'model' },
        ],
      )
      assert.deepEqual(seedMat.messages[3]?.content, [{ type: 'tool-addition', toolName: 'send_meme' }])
    })
  })

  it('auto-solidifies completed turn process into default container with zero KV drift, protects undo/abort/steering/branch-switch, and groups seeded history', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-issue13-autogroup'

      // Turn 1: human user + host injections + tool-exchange + final plain-text assistant
      const u1 = {
        id: 't1_u1',
        role: 'user' as const,
        content: [{ type: 'text', text: '早上好~' }],
        source: { kind: 'user', rpcId: 'rpc-t1' },
      }
      const instr1 = {
        id: 't1_instr',
        role: 'user' as const,
        content: [{ type: 'text', text: '<system-reminder>AGENTS.md</system-reminder>' }],
        source: { kind: 'agent-instructions', form: 'instructions', changes: [{ path: 'AGENTS.md' }] },
      }
      const rt1 = {
        id: 't1_rt',
        role: 'user' as const,
        content: [{ type: 'text', text: '<system-reminder>cwd=/workspace/demo</system-reminder>' }],
        source: { kind: 'runtime-context', form: 'snapshot', sections: [{ name: 'cwd', text: '/workspace/demo' }] },
      }

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u1, instr1, rt1],
        newUserMessages: [u1, instr1],
      })
      const mat1 = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commit1 = manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat1.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat1.messages,
        prefixHashes: mat1.prefixHashes,
        toolNames: ['send_meme'],
        assistant: {
          id: 't1_a1',
          role: 'assistant',
          content: [{ type: 'tool-call', id: 'c_meme', name: 'send_meme', arguments: '{"tag":"happy"}' }],
          source: { kind: 'model' },
        },
        toolResults: [
          {
            id: 't1_tr1',
            role: 'tool',
            toolCallId: 'c_meme',
            content: [{ type: 'text', text: 'sent meme' }],
            source: { kind: 'tool', name: 'send_meme' },
          },
        ],
        finishReason: 'tool-calls',
        startedAt: 1000,
        finishedAt: 2000,
      })

      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 2,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [],
        newUserMessages: [],
      })
      const mat2 = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 2,
        cursorId: commit1.nextCursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commit2 = manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 2,
        cursorId: mat2.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat2.messages,
        prefixHashes: mat2.prefixHashes,
        toolNames: ['send_meme'],
        assistant: {
          id: 't1_a2',
          role: 'assistant',
          content: [{ type: 'text', text: '早上好呀~' }],
          source: { kind: 'model' },
        },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 2000,
        finishedAt: 3000,
      })

      const matBeforeGroup = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 2,
        cursorId: commit2.nextCursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })

      // Trigger normal turn completion -> auto-solidifies [instr1, rt1, tool-exchange]
      manager.onTurnEnded({
        sessionId: sid,
        turn: 1,
        reason: { kind: 'completed' },
        cursorId: commit2.nextCursorId,
        startedAt: 1000,
        finishedAt: 41000,
      })

      const stateAfter = manager.getWorkspaceViewState(sid)
      assert.deepEqual(
        stateAfter.chain.map((c) => c.kind),
        ['system', 'user', 'container', 'assistant'],
      )
      const autoContainer = stateAfter.chain[2]!
      assert.equal(autoContainer.title, '已完成，用时 40 秒')
      assert.deepEqual(autoContainer.autoGroup, {
        kind: 'turn-process',
        turn: 1,
        durationMs: 40000,
        toolCount: 1,
        contextCount: 2,
        stepCount: 3,
      })
      assert.deepEqual(
        autoContainer.children?.map((c) => c.kind),
        ['context', 'context', 'tool-pair'],
      )
      assert.equal(stateAfter.chain[3]?.body.text, '早上好呀~')

      // KV cache prefix hashes & materialized messages must be 100% byte-identical before vs after auto-grouping
      const matAfterGroup = manager.materialize({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      assert.deepEqual(matAfterGroup.prefixHashes, matBeforeGroup.prefixHashes)
      assert.deepEqual(
        matAfterGroup.messages.map(({ id: _id, ...rest }) => rest),
        matBeforeGroup.messages.map(({ id: _id, ...rest }) => rest),
      )

      // Auto-grouping must NOT push an extra entry onto Undo stack: one undo reverts commit2 (final assistant), NOT just ungrouping
      const store = manager.getStore(sid)
      assert.equal(store.undo(), true)
      const afterUndoChain = manager.getWorkspaceViewState(sid).chain
      assert.ok(!afterUndoChain.some((c) => c.kind === 'assistant' && c.body.text === '早上好呀~'))
      assert.ok(!afterUndoChain.some((c) => c.kind === 'container'))
      assert.equal(store.redo(), true)

      // Turn 2: plain user -> plain assistant (zero intermediate nodes) must NOT create an empty container
      const u2 = {
        id: 't2_u1',
        role: 'user' as const,
        content: [{ type: 'text', text: 'Direct question' }],
        source: { kind: 'user' },
      }
      manager.prepareStep({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u2],
        newUserMessages: [u2],
      })
      const matT2 = manager.materialize({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commitT2 = manager.onStepCommitted({
        sessionId: sid,
        turn: 2,
        step: 1,
        cursorId: matT2.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: matT2.messages,
        prefixHashes: matT2.prefixHashes,
        toolNames: [],
        assistant: {
          id: 't2_a1',
          role: 'assistant',
          content: [{ type: 'text', text: 'Direct answer' }],
          source: { kind: 'model' },
        },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 50000,
        finishedAt: 51000,
      })
      manager.onTurnEnded({
        sessionId: sid,
        turn: 2,
        reason: { kind: 'completed' },
        cursorId: commitT2.nextCursorId,
        startedAt: 50000,
        finishedAt: 51000,
      })
      assert.deepEqual(
        manager.getWorkspaceViewState(sid).chain.map((c) => c.kind),
        ['system', 'user', 'container', 'assistant', 'user', 'assistant'],
      )

      // Turn 3: aborted turn must NOT auto-group
      const sidAbort = 'sess-issue13-abort'
      const u3 = { id: 't3_u1', role: 'user' as const, content: [{ type: 'text', text: 'Abort me' }], source: { kind: 'user' } }
      const c3 = { id: 't3_c1', role: 'user' as const, content: [{ type: 'text', text: 'Time' }], source: { kind: 'time-context' } }
      manager.prepareStep({ sessionId: sidAbort, turn: 1, step: 1, renderedSystemPrompt: 'Sys', admittedMessages: [u3, c3], newUserMessages: [u3, c3] })
      const mat3 = manager.materialize({ sessionId: sidAbort, turn: 1, step: 1, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const commit3 = manager.onStepCommitted({
        sessionId: sidAbort,
        turn: 1,
        step: 1,
        cursorId: mat3.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat3.messages,
        prefixHashes: mat3.prefixHashes,
        toolNames: [],
        assistant: { id: 't3_a1', role: 'assistant', content: [{ type: 'text', text: 'Partial' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'aborted',
        interrupted: true,
        startedAt: 1,
        finishedAt: 2,
      })
      manager.onTurnEnded({
        sessionId: sidAbort,
        turn: 1,
        reason: { kind: 'aborted', reason: { kind: 'user' } },
        cursorId: commit3.nextCursorId,
        startedAt: 1,
        finishedAt: 2,
      })
      assert.deepEqual(
        manager.getWorkspaceViewState(sidAbort).chain.map((c) => c.kind),
        ['system', 'user', 'context', 'assistant'],
      )

      // Turn 4: interleaved steering human input mid-turn must NOT auto-group
      const sidSteer = 'sess-issue13-steer'
      const u4a = { id: 't4_u1', role: 'user' as const, content: [{ type: 'text', text: 'Start' }], source: { kind: 'user' } }
      const c4 = { id: 't4_c1', role: 'user' as const, content: [{ type: 'text', text: 'Time' }], source: { kind: 'time-context' } }
      manager.prepareStep({ sessionId: sidSteer, turn: 1, step: 1, renderedSystemPrompt: 'Sys', admittedMessages: [u4a, c4], newUserMessages: [u4a, c4] })
      const mat4a = manager.materialize({ sessionId: sidSteer, turn: 1, step: 1, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const commit4a = manager.onStepCommitted({
        sessionId: sidSteer,
        turn: 1,
        step: 1,
        cursorId: mat4a.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat4a.messages,
        prefixHashes: mat4a.prefixHashes,
        toolNames: ['bash'],
        assistant: { id: 't4_a1', role: 'assistant', content: [{ type: 'tool-call', id: 'c4', name: 'bash', arguments: '{}' }], source: { kind: 'model' } },
        toolResults: [{ id: 't4_tr1', role: 'tool', toolCallId: 'c4', content: [{ type: 'text', text: 'ok' }], source: { kind: 'tool', name: 'bash' } }],
        finishReason: 'tool-calls',
        startedAt: 1,
        finishedAt: 2,
      })
      const u4Steer = { id: 't4_u2', role: 'user' as const, content: [{ type: 'text', text: 'Wait, do B instead' }], source: { kind: 'user' } }
      const prep4b = manager.prepareStep({
        sessionId: sidSteer,
        turn: 1,
        step: 2,
        cursorId: commit4a.nextCursorId,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u4Steer],
        newUserMessages: [u4Steer],
      })
      const mat4b = manager.materialize({
        sessionId: sidSteer,
        turn: 1,
        step: 2,
        cursorId: prep4b.cursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commit4b = manager.onStepCommitted({
        sessionId: sidSteer,
        turn: 1,
        step: 2,
        cursorId: mat4b.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat4b.messages,
        prefixHashes: mat4b.prefixHashes,
        toolNames: [],
        assistant: { id: 't4_a2', role: 'assistant', content: [{ type: 'text', text: 'Switched to B' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 2,
        finishedAt: 3,
      })
      manager.onTurnEnded({
        sessionId: sidSteer,
        turn: 1,
        reason: { kind: 'completed' },
        cursorId: commit4b.nextCursorId,
        startedAt: 1,
        finishedAt: 3,
      })
      // Steering user message stays visible top-level and splits the process segment cleanly without fake branches
      const steerChain = manager.getWorkspaceViewState(sidSteer).chain
      assert.deepEqual(
        steerChain.map((c) => c.kind),
        ['system', 'user', 'container', 'user', 'assistant'],
      )
      assert.equal(steerChain[3]?.body.text, 'Wait, do B instead')
      assert.ok(steerChain.every((c) => (c.siblings?.total ?? 1) === 1))

      // Turn 5: user switches activeCursor to Branch B before Branch A finishes -> Branch A auto-groups in place without hijacking Branch B
      const sidBranch = 'sess-issue13-branch'
      const u5a = { id: 't5_u1', role: 'user' as const, content: [{ type: 'text', text: 'Branch A Q' }], source: { kind: 'user' } }
      const c5a = { id: 't5_c1', role: 'user' as const, content: [{ type: 'text', text: 'Injected' }], source: { kind: 'time-context' } }
      manager.prepareStep({ sessionId: sidBranch, turn: 1, step: 1, renderedSystemPrompt: 'Sys', admittedMessages: [u5a, c5a], newUserMessages: [u5a, c5a] })
      const mat5 = manager.materialize({ sessionId: sidBranch, turn: 1, step: 1, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const branchStore = manager.getStore(sidBranch)
      const nB = branchStore.applyOp({ type: 'node.create', kind: 'user', title: 'Branch B', text: 'Other branch' }).createdId!
      const pBranchB = branchStore.applyOp({ type: 'placement.branch', fromPlacementId: 'p_system', nodeId: nB, moveCursor: true }).createdId!
      const commit5 = manager.onStepCommitted({
        sessionId: sidBranch,
        turn: 1,
        step: 1,
        cursorId: mat5.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat5.messages,
        prefixHashes: mat5.prefixHashes,
        toolNames: [],
        assistant: { id: 't5_a1', role: 'assistant', content: [{ type: 'text', text: 'Branch A Answer' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 100,
        finishedAt: 5100,
      })
      manager.onTurnEnded({
        sessionId: sidBranch,
        turn: 1,
        reason: { kind: 'completed' },
        cursorId: commit5.nextCursorId,
        startedAt: 100,
        finishedAt: 5100,
      })
      // Active cursor stays on Branch B
      assert.deepEqual(branchStore.getGraph().activeCursor, { kind: 'placement', placementId: pBranchB })
      // Switching to Branch A shows the auto-grouped container between user and assistant
      const branchAFinalPid = commit5.nextCursorId!.replace(/^placement:/, '')
      branchStore.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: branchAFinalPid } })
      assert.deepEqual(
        manager.getWorkspaceViewState(sidBranch).chain.map((c) => c.kind),
        ['system', 'user', 'container', 'assistant'],
      )

      // Historical takeover (seedMessages) synchronously applies default turn-process containers
      const sidSeed = 'sess-issue13-seed-groups'
      manager.prepareStep({
        sessionId: sidSeed,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        seedMessages: [
          // Historical Turn 1: user + context + tool-exchange + final assistant -> grouped!
          { id: 'h1_u', role: 'user', content: [{ type: 'text', text: 'Hist Q1' }], source: { kind: 'user' } },
          { id: 'h1_ctx', role: 'user', content: [{ type: 'text', text: 'AGENTS.md' }], source: { kind: 'agent-instructions' } },
          { id: 'h1_a1', role: 'assistant', content: [{ type: 'tool-call', id: 'hc1', name: 'read', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } },
          { id: 'h1_tr1', role: 'tool', toolCallId: 'hc1', content: [{ type: 'text', text: 'data' }], source: { kind: 'tool', name: 'read' } },
          { id: 'h1_a2', role: 'assistant', content: [{ type: 'text', text: 'Hist A1' }], source: { kind: 'model', provider: 'p', model: 'm' } },
          // Historical Turn 2: user + final assistant (no intermediate) -> NOT grouped
          { id: 'h2_u', role: 'user', content: [{ type: 'text', text: 'Hist Q2' }], source: { kind: 'user' } },
          { id: 'h2_a', role: 'assistant', content: [{ type: 'text', text: 'Hist A2' }], source: { kind: 'model', provider: 'p', model: 'm' } },
          // Historical Turn 3: incomplete (ends with tool-exchange) -> NOT grouped
          { id: 'h3_u', role: 'user', content: [{ type: 'text', text: 'Hist Q3' }], source: { kind: 'user' } },
          { id: 'h3_a1', role: 'assistant', content: [{ type: 'tool-call', id: 'hc3', name: 'bash', arguments: '{}' }], source: { kind: 'model', provider: 'p', model: 'm' } },
          { id: 'h3_tr1', role: 'tool', toolCallId: 'hc3', content: [{ type: 'text', text: 'out' }], source: { kind: 'tool', name: 'bash' } },
        ],
        admittedMessages: [],
        newUserMessages: [],
      })
      const seedState = manager.getWorkspaceViewState(sidSeed)
      assert.deepEqual(
        seedState.chain.map((c) => c.kind),
        ['system', 'user', 'container', 'assistant', 'user', 'assistant', 'user', 'tool-pair'],
      )
      assert.equal(seedState.chain[2]?.autoGroup?.kind, 'turn-process')
      assert.equal(seedState.chain[2]?.autoGroup?.turn, 1)
      assert.equal(seedState.chain[2]?.autoGroup?.toolCount, 1)
      assert.equal(seedState.chain[2]?.autoGroup?.contextCount, 1)
      assert.deepEqual(
        seedState.chain[2]?.children?.map((c) => c.kind),
        ['context', 'tool-pair'],
      )
    })
  })

  it('replays Step-7 progress-rules/runtime-context mid-turn injection, following vs browsing detachment, line-scoped dedup, and branch-count-preserving solidification', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )

      const sid = 'sess-r2-7-replay'
      const runId = `${sid}:t1:runA`

      // Step 1: opening user message + time-context
      const u1 = { id: 'm_u1', role: 'user' as const, content: [{ type: 'text', text: 'Run multi-step check' }], source: { kind: 'user' } }
      const t1 = { id: 'm_time1', role: 'user' as const, content: [{ type: 'text', text: '2026-12-10' }], source: { kind: 'time-context' } }
      const prep1 = manager.prepareStep({
        sessionId: sid,
        runId,
        prepareKey: `${runId}:s1`,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u1, t1],
        newUserMessages: [u1, t1],
      })
      assert.equal(prep1.receipt.addedPlacementIds.length, 2)
      // Idempotent prepareKey replay returns exact same receipt without adding duplicate nodes
      const prep1Replay = manager.prepareStep({
        sessionId: sid,
        runId,
        prepareKey: `${runId}:s1`,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u1, t1],
        newUserMessages: [u1, t1],
      })
      assert.deepEqual(prep1Replay, prep1)

      const mat1 = manager.materialize({
        sessionId: sid,
        runId,
        turn: 1,
        step: 1,
        cursorId: prep1.cursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commit1 = manager.onStepCommitted({
        sessionId: sid,
        runId,
        turn: 1,
        step: 1,
        cursorId: mat1.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat1.messages,
        prefixHashes: mat1.prefixHashes,
        toolNames: ['bash'],
        assistant: { id: 'm_a1', role: 'assistant', content: [{ type: 'tool-call', id: 'c1', name: 'bash', arguments: '{"cmd":"ls"}' }], source: { kind: 'model' } },
        toolResults: [{ id: 'm_tr1', role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: 'packages apps' }], source: { kind: 'tool', name: 'bash' } }],
        finishReason: 'tool-calls',
        startedAt: 1000,
        finishedAt: 2000,
      })

      // Step 2 (replaying R2-7 Step 7): progress-rules + runtime-context injected mid-turn!
      const progMsg = { id: 'm_prog', role: 'user' as const, content: [{ type: 'text', text: '[progress-rules] wrap up now' }], source: { kind: 'progress-rules' } }
      const rtMsg = { id: 'm_rt2', role: 'user' as const, content: [{ type: 'text', text: 'cwd=/workspace/demo' }], source: { kind: 'runtime-context' } }
      const prep2 = manager.prepareStep({
        sessionId: sid,
        runId,
        cursorId: commit1.nextCursorId,
        prepareKey: `${runId}:s2`,
        turn: 1,
        step: 2,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [progMsg, rtMsg],
        newUserMessages: [progMsg, rtMsg],
      })
      assert.notEqual(prep2.cursorId, commit1.nextCursorId)
      assert.equal(prep2.receipt.addedPlacementIds.length, 2)

      // Materialize MUST use prep2.cursorId and include BOTH progress-rules and runtime-context!
      const mat2 = manager.materialize({
        sessionId: sid,
        runId,
        turn: 1,
        step: 2,
        cursorId: prep2.cursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const mat2Texts = mat2.messages.map((m) => m.content.map((b) => b.text ?? '').join(''))
      assert.ok(mat2Texts.some((t) => t.includes('[progress-rules] wrap up now')))
      assert.ok(mat2Texts.some((t) => t.includes('cwd=/workspace/demo')))

      const commit2 = manager.onStepCommitted({
        sessionId: sid,
        runId,
        turn: 1,
        step: 2,
        cursorId: mat2.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat2.messages,
        prefixHashes: mat2.prefixHashes,
        toolNames: ['bash'],
        assistant: { id: 'm_a2', role: 'assistant', content: [{ type: 'tool-call', id: 'c2', name: 'bash', arguments: '{"cmd":"pwd"}' }], source: { kind: 'model' } },
        toolResults: [{ id: 'm_tr2', role: 'tool', toolCallId: 'c2', content: [{ type: 'text', text: '/workspace/demo' }], source: { kind: 'tool', name: 'bash' } }],
        finishReason: 'tool-calls',
        startedAt: 2000,
        finishedAt: 3000,
      })

      // Step 3: final assistant response
      const prep3 = manager.prepareStep({
        sessionId: sid,
        runId,
        cursorId: commit2.nextCursorId,
        prepareKey: `${runId}:s3`,
        turn: 1,
        step: 3,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [],
        newUserMessages: [],
      })
      assert.equal(prep3.cursorId, commit2.nextCursorId)
      const mat3 = manager.materialize({
        sessionId: sid,
        runId,
        turn: 1,
        step: 3,
        cursorId: prep3.cursorId,
        renderedSystemPrompt: 'Sys',
        provider: 'p',
        model: 'm',
      })
      const commit3 = manager.onStepCommitted({
        sessionId: sid,
        runId,
        turn: 1,
        step: 3,
        cursorId: mat3.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat3.messages,
        prefixHashes: mat3.prefixHashes,
        toolNames: [],
        assistant: { id: 'm_a3', role: 'assistant', content: [{ type: 'text', text: 'All done!' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 3000,
        finishedAt: 4000,
      })
      manager.onTurnEnded({
        sessionId: sid,
        runId,
        turn: 1,
        reason: { kind: 'completed' },
        cursorId: commit3.nextCursorId,
        startedAt: 1000,
        finishedAt: 4000,
      })

      // Verify: clean single branch (ZERO fake sibling branches!), process folded into 1 container, activeCursor on final answer
      const finalState = manager.getWorkspaceViewState(sid)
      assert.deepEqual(
        finalState.chain.map((c) => c.kind),
        ['system', 'user', 'container', 'assistant'],
      )
      assert.equal(finalState.chain[3]?.body.text, 'All done!')
      assert.ok(finalState.chain.every((c) => (c.siblings?.total ?? 1) === 1))
      assert.equal(finalState.chain[2]?.children?.length, 5) // time, tool1, progress-rules, rt2, tool2

      // --- Part 2: Following vs Browsing detachment + line-scoped runtime-context dedup + real fork split ---
      const sidBrowse = 'sess-r2-7-browse'
      const runB = `${sidBrowse}:t1:runB`
      const uB1 = { id: 'b_u1', role: 'user' as const, content: [{ type: 'text', text: 'Run on A' }], source: { kind: 'user' } }
      const rtA = { id: 'b_rtA', role: 'user' as const, content: [{ type: 'text', text: 'cwd=/branchA' }], source: { kind: 'runtime-context' } }
      const pB1 = manager.prepareStep({
        sessionId: sidBrowse,
        runId: runB,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [uB1, rtA],
        newUserMessages: [uB1, rtA],
      })
      const matB1 = manager.materialize({ sessionId: sidBrowse, runId: runB, turn: 1, step: 1, cursorId: pB1.cursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const cB1 = manager.onStepCommitted({
        sessionId: sidBrowse,
        runId: runB,
        turn: 1,
        step: 1,
        cursorId: matB1.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: matB1.messages,
        prefixHashes: matB1.prefixHashes,
        toolNames: ['bash'],
        assistant: { id: 'b_a1', role: 'assistant', content: [{ type: 'tool-call', id: 'bc1', name: 'bash', arguments: '{}' }], source: { kind: 'model' } },
        toolResults: [{ id: 'b_tr1', role: 'tool', toolCallId: 'bc1', content: [{ type: 'text', text: 'ok' }], source: { kind: 'tool', name: 'bash' } }],
        finishReason: 'tool-calls',
        startedAt: 10,
        finishedAt: 20,
      })

      // Create an alternate Branch B (with runtime-context 'cwd=/branchB') and switch via HTTP, then switch BACK to cB1 via HTTP!
      const browseStore = manager.getStore(sidBrowse)
      const nAlt = browseStore.applyOp({
        type: 'node.create',
        kind: 'context',
        title: 'RT B',
        text: 'cwd=/branchB',
        messageSource: { kind: 'runtime-context' },
      }).createdId!
      const pAlt = browseStore.applyOp({ type: 'placement.branch', fromPlacementId: 'p_system', nodeId: nAlt, moveCursor: false }).createdId!

      const opRoute = routes.get('/api/context-os.op')!
      // User switches to pAlt via HTTP
      await opRoute.fetch(new Request('http://localhost/api/context-os.op', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sidBrowse, op: { type: 'cursor.set', cursor: { kind: 'placement', placementId: pAlt } } }),
      }))
      // Even if user switches back to cB1's placement via HTTP, following MUST stay permanently detached!
      const cB1Pid = cB1.nextCursorId!.replace(/^placement:/, '')
      await opRoute.fetch(new Request('http://localhost/api/context-os.op', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sidBrowse, op: { type: 'cursor.set', cursor: { kind: 'placement', placementId: cB1Pid } } }),
      }))
      // Also attach a real manual external branch off cB1Pid to verify onTurnEnded splits around it without adding branches
      const nManualSide = browseStore.applyOp({ type: 'node.create', kind: 'note', title: 'Manual fork', text: 'side' }).createdId!
      browseStore.applyOp({ type: 'placement.branch', fromPlacementId: cB1Pid, nodeId: nManualSide, moveCursor: false })
      // Now switch back to pAlt to test line-scoped runtime-context dedup (pAlt has 'cwd=/branchB', run line has 'cwd=/branchA')
      await opRoute.fetch(new Request('http://localhost/api/context-os.op', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sidBrowse, op: { type: 'cursor.set', cursor: { kind: 'placement', placementId: pAlt } } }),
      }))

      // Step 2 injects 'cwd=/branchB' — matches browsed branch pAlt, but DIFFERS from run line ('cwd=/branchA') -> MUST be accepted on run line!
      const rtB = { id: 'b_rtB', role: 'user' as const, content: [{ type: 'text', text: 'cwd=/branchB' }], source: { kind: 'runtime-context' } }
      const pB2 = manager.prepareStep({
        sessionId: sidBrowse,
        runId: runB,
        cursorId: cB1.nextCursorId,
        turn: 1,
        step: 2,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [rtB],
        newUserMessages: [rtB],
      })
      assert.equal(pB2.receipt.addedPlacementIds.length, 1)
      // Browsed activeCursor MUST still be pAlt (NOT hijacked!)
      assert.deepEqual(browseStore.getGraph().activeCursor, { kind: 'placement', placementId: pAlt })

      const matB2 = manager.materialize({ sessionId: sidBrowse, runId: runB, turn: 1, step: 2, cursorId: pB2.cursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const cB2 = manager.onStepCommitted({
        sessionId: sidBrowse,
        runId: runB,
        turn: 1,
        step: 2,
        cursorId: matB2.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: matB2.messages,
        prefixHashes: matB2.prefixHashes,
        toolNames: [],
        assistant: { id: 'b_a2', role: 'assistant', content: [{ type: 'text', text: 'Finished A' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 20,
        finishedAt: 30,
      })

      // Count leaf branches BEFORE onTurnEnded
      const countLeaves = (g: ReturnType<typeof browseStore.getGraph>) => {
        const parents = new Set(Object.values(g.placements).map((p) => p.parentId).filter(Boolean))
        return Object.values(g.placements).filter((p) => !parents.has(p.id)).length
      }
      const leavesBefore = countLeaves(browseStore.getGraph())
      manager.onTurnEnded({
        sessionId: sidBrowse,
        runId: runB,
        turn: 1,
        reason: { kind: 'completed' },
        cursorId: cB2.nextCursorId,
        startedAt: 10,
        finishedAt: 30,
      })
      const leavesAfter = countLeaves(browseStore.getGraph())
      // MUST NOT increase branch count!
      assert.equal(leavesAfter, leavesBefore)
      // Browsed activeCursor is STILL pAlt
      assert.deepEqual(browseStore.getGraph().activeCursor, { kind: 'placement', placementId: pAlt })
      // On run line: [rtA] before cB1Pid and [rtB] after cB1Pid were solidified in-place, while cB1Pid (the fork point) stayed intact!
      const finalB2Pid = cB2.nextCursorId!.replace(/^placement:/, '')
      browseStore.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: finalB2Pid } })
      assert.deepEqual(
        manager.getWorkspaceViewState(sidBrowse).chain.map((c) => c.kind),
        ['system', 'user', 'container', 'tool-pair', 'container', 'assistant'],
      )

      dispose()
    })
  })

  it('computes exact rawProjection for active branch without leaking cloned-origin old outputs, omitted nodes, frozen originals, or other-branch streaming', () => {
    return withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      const sid = 'sess-r2-12-raw'

      // Turn 1: u1 -> a1
      const p1 = manager.prepareStep({
        sessionId: sid,
        runId: 'r1',
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [{ id: 'm_u1', role: 'user', content: [{ type: 'text', text: 'Hi' }], source: { kind: 'user' } }],
        newUserMessages: [{ id: 'm_u1', role: 'user', content: [{ type: 'text', text: 'Hi' }], source: { kind: 'user' } }],
      })
      const mat1 = manager.materialize({ sessionId: sid, runId: 'r1', turn: 1, step: 1, cursorId: p1.cursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const c1 = manager.onStepCommitted({
        sessionId: sid,
        runId: 'r1',
        turn: 1,
        step: 1,
        cursorId: mat1.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat1.messages,
        prefixHashes: mat1.prefixHashes,
        toolNames: [],
        assistant: { id: 'm_a1', role: 'assistant', content: [{ type: 'text', text: 'Hello' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 1,
        finishedAt: 2,
      })
      manager.onTurnEnded({ sessionId: sid, runId: 'r1', turn: 1, reason: { kind: 'completed' }, cursorId: c1.nextCursorId, startedAt: 1, finishedAt: 2 })

      // Turn 2: u2 ("awa") -> tool(call_t2) -> a2 ("old reply")
      const p2 = manager.prepareStep({
        sessionId: sid,
        runId: 'r2',
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [{ id: 'm_u2_awa', role: 'user', content: [{ type: 'text', text: 'awa' }], source: { kind: 'user' } }],
        newUserMessages: [{ id: 'm_u2_awa', role: 'user', content: [{ type: 'text', text: 'awa' }], source: { kind: 'user' } }],
      })
      const pU2PlacementId = p2.receipt.addedPlacementIds[0]!
      const mat2a = manager.materialize({ sessionId: sid, runId: 'r2', turn: 2, step: 1, cursorId: p2.cursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const c2a = manager.onStepCommitted({
        sessionId: sid,
        runId: 'r2',
        turn: 2,
        step: 1,
        cursorId: mat2a.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat2a.messages,
        prefixHashes: mat2a.prefixHashes,
        toolNames: ['send_meme'],
        assistant: { id: 'm_t2_ast', role: 'assistant', content: [{ type: 'tool-call', id: 'call_t2', name: 'send_meme', arguments: '{}' }], source: { kind: 'model' } },
        toolResults: [{ id: 'm_t2_res', role: 'tool', toolCallId: 'call_t2', content: [{ type: 'text', text: 'sent' }], source: { kind: 'tool', name: 'send_meme' } }],
        finishReason: 'tool-calls',
        startedAt: 10,
        finishedAt: 11,
      })
      const mat2b = manager.materialize({ sessionId: sid, runId: 'r2', turn: 2, step: 2, cursorId: c2a.nextCursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const c2b = manager.onStepCommitted({
        sessionId: sid,
        runId: 'r2',
        turn: 2,
        step: 2,
        cursorId: mat2b.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat2b.messages,
        prefixHashes: mat2b.prefixHashes,
        toolNames: [],
        assistant: { id: 'm_a2_old', role: 'assistant', content: [{ type: 'text', text: 'Old Branch 1 Reply' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 11,
        finishedAt: 12,
      })
      manager.onTurnEnded({ sessionId: sid, runId: 'r2', turn: 2, reason: { kind: 'completed' }, cursorId: c2b.nextCursorId, startedAt: 10, finishedAt: 12 })
      const branch1TipPid = c2b.nextCursorId!.replace(/^placement:/, '')

      // Branch-edit u2 ("awa" -> "喵喵喵喵喵") -> cloned origin! Then run Turn 4 on Branch 2!
      const store = manager.getStore(sid)
      const pU2Branched = store.applyOp({
        type: 'placement.editAction',
        placementId: pU2PlacementId,
        mode: 'branch',
        text: '喵喵喵喵喵',
      }).createdId!

      // Turn 4 starts with context-os-continue sentinel
      const p4 = manager.prepareStep({
        sessionId: sid,
        runId: 'r4',
        turn: 4,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [{ id: 'ctxrun_sentinel', role: 'user', content: [], source: { kind: 'context-os-continue' } }],
        newUserMessages: [],
      })
      assert.equal(p4.cursorId, `placement:${pU2Branched}`)

      // While Turn 4 is running on Branch 2: activeRunningTurn === 4 on Branch 2, null on Branch 1!
      assert.equal(manager.getWorkspaceViewState(sid).rawProjection.activeRunningTurn, 4)
      store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: branch1TipPid } })
      assert.equal(manager.getWorkspaceViewState(sid).rawProjection.activeRunningTurn, null)
      store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: pU2Branched } })
      assert.equal(manager.getWorkspaceViewState(sid).rawProjection.activeRunningTurn, 4)

      const mat4 = manager.materialize({ sessionId: sid, runId: 'r4', turn: 4, step: 1, cursorId: p4.cursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const c4 = manager.onStepCommitted({
        sessionId: sid,
        runId: 'r4',
        turn: 4,
        step: 1,
        cursorId: mat4.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat4.messages,
        prefixHashes: mat4.prefixHashes,
        toolNames: ['read'],
        assistant: { id: 'm_a4_new', role: 'assistant', content: [{ type: 'tool-call', id: 'call_t4', name: 'read', arguments: '{}' }], source: { kind: 'model' } },
        toolResults: [{ id: 'm_tr4', role: 'tool', toolCallId: 'call_t4', content: [{ type: 'text', text: 'new data' }], source: { kind: 'tool', name: 'read' } }],
        finishReason: 'tool-calls',
        startedAt: 20,
        finishedAt: 21,
      })
      const mat4b = manager.materialize({ sessionId: sid, runId: 'r4', turn: 4, step: 2, cursorId: c4.nextCursorId, renderedSystemPrompt: 'Sys', provider: 'p', model: 'm' })
      const c4b = manager.onStepCommitted({
        sessionId: sid,
        runId: 'r4',
        turn: 4,
        step: 2,
        cursorId: mat4b.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat4b.messages,
        prefixHashes: mat4b.prefixHashes,
        toolNames: [],
        assistant: { id: 'm_a4_final', role: 'assistant', content: [{ type: 'text', text: '我来啦~' }], source: { kind: 'model' } },
        toolResults: [],
        finishReason: 'completed',
        startedAt: 21,
        finishedAt: 22,
      })
      manager.onTurnEnded({ sessionId: sid, runId: 'r4', turn: 4, reason: { kind: 'completed' }, cursorId: c4b.nextCursorId, startedAt: 20, finishedAt: 22 })

      // Switch to Branch 2 tip and inspect rawProjection
      const branch2TipPid = c4b.nextCursorId!.replace(/^placement:/, '')
      store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: branch2TipPid } })
      const projB2 = manager.getWorkspaceViewState(sid).rawProjection
      assert.equal(projB2.activeRunningTurn, null)
      assert.equal(projB2.cursorId, `placement:${branch2TipPid}`)
      // Turn 4 step 1 (`m_a4_new`) only had a tool-call (tool-pair atom, no assistant text), so it owns call_t4 & 4:1, not ownedMessageIds
      assert.deepEqual(projB2.ownedMessageIds, ['m_u1', 'm_a1', 'm_a4_final'])
      assert.deepEqual(projB2.ownedAssistantTurnSteps, ['1:1', '4:2'])
      // Cloned input goes ONLY to clonedInputMessageIds and NEVER leaks old Turn 2 reply/tools!
      assert.deepEqual(projB2.clonedInputMessageIds, ['m_u2_awa'])
      assert.deepEqual(projB2.ownedCallIds, ['call_t4'])
      assert.deepEqual(projB2.ownedTurnSteps, ['1:1', '4:1', '4:2'])
      assert.ok(!projB2.ownedMessageIds.includes('ctxrun_sentinel'))
      assert.ok(!projB2.ownedMessageIds.includes('m_a2_old'))
      assert.ok(!projB2.ownedCallIds.includes('call_t2'))

      // Omitting Turn 1 assistant removes m_a1 and 1:1 from rawProjection
      const b2Chain = manager.getWorkspaceViewState(sid).chain
      const a1Pid = b2Chain.find((c) => c.origin?.messageId === 'm_a1')!.placementId!
      store.applyOp({ type: 'placement.omit', placementId: a1Pid })
      const projAfterOmit = manager.getWorkspaceViewState(sid).rawProjection
      assert.ok(!projAfterOmit.ownedMessageIds.includes('m_a1'))
      assert.ok(!projAfterOmit.ownedTurnSteps.includes('1:1'))

      // Compressing Turn 4 removes frozen tool origins from the active projection.
      const grpPid = manager.getWorkspaceViewState(sid).chain.find((c) => c.kind === 'container')!.placementId!
      store.applyOp({
        type: 'group.compress',
        placementIds: [grpPid],
        summaryTitle: 'Folded T4 process',
        summaryText: 'Summarized read call',
      })
      const projAfterFold = manager.getWorkspaceViewState(sid).rawProjection
      assert.ok(!projAfterFold.ownedCallIds.includes('call_t4'))
      assert.ok(!projAfterFold.ownedMessageIds.includes('m_a4_new'))
      assert.ok(!projAfterFold.ownedTurnSteps.includes('4:1'))
      assert.ok(projAfterFold.ownedMessageIds.includes('m_a4_final'))
    })
  })

  it('exposes independent slotIds for top-level placements, container children, and context_map output', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-slot-ids'
        const store = manager.getStore(sid)

        store.applyOps([
          { type: 'node.create', id: 'n_sys', kind: 'system', title: 'System', text: 'You are helpful.' },
          { type: 'placement.append', id: 'p_sys', nodeId: 'n_sys' },
          { type: 'node.create', id: 'n_child_a', kind: 'user', title: 'Child A', text: 'First child text' },
          { type: 'node.create', id: 'n_child_b', kind: 'assistant', title: 'Child B', text: 'Second child text' },
          {
            type: 'node.create',
            id: 'n_group',
            kind: 'container',
            title: 'Turn Group',
            children: ['n_child_a', 'n_child_b'],
          },
          { type: 'placement.append', id: 'p_group', nodeId: 'n_group' },
        ])

        const state = manager.getWorkspaceViewState(sid)
        assert.equal(state.exists, true)
        assert.equal(state.chain.length, 2)

        const sysView = state.chain[0]!
        const groupView = state.chain[1]!
        assert.ok(sysView.slotId && /^c\d+$/.test(sysView.slotId), `expected sys slotId, got ${String(sysView.slotId)}`)
        assert.ok(groupView.slotId && /^c\d+$/.test(groupView.slotId), `expected group slotId, got ${String(groupView.slotId)}`)
        assert.notEqual(sysView.slotId, groupView.slotId)

        assert.equal(groupView.children?.length, 2)
        const childA = groupView.children![0]!
        const childB = groupView.children![1]!
        assert.equal(childA.placementId, undefined)
        assert.equal(childB.placementId, undefined)
        assert.ok(childA.slotId && /^c\d+$/.test(childA.slotId), `expected childA slotId, got ${String(childA.slotId)}`)
        assert.ok(childB.slotId && /^c\d+$/.test(childB.slotId), `expected childB slotId, got ${String(childB.slotId)}`)
        // Children must NOT inherit parent placement's slotId and must be distinct from each other
        assert.notEqual(childA.slotId, groupView.slotId)
        assert.notEqual(childB.slotId, groupView.slotId)
        assert.notEqual(childA.slotId, childB.slotId)

        // Verify context_map outputs short slotIds and SQLite backend metadata
        const map = manager.inspectContextMap(sid)
        assert.equal(map.data['graphFile'], 'context.sqlite')
        assert.equal(map.data['backendKind'], 'sqlite')
        assert.match(map.text, new RegExp(`\\[${sysView.slotId}\\] p_sys`))
        assert.match(map.text, new RegExp(`\\[${groupView.slotId}\\] p_group`))
        const rows = map.data['rows'] as Array<{ placementId?: string; slotId?: string }>
        assert.equal(rows[0]?.slotId, sysView.slotId)
        assert.equal(rows[1]?.slotId, groupView.slotId)

        // Also verify slice itemSlotIds flow through getWorkspaceViewState & context_map
        const sliceRes = store.applyOp({
          type: 'slice.create',
          id: 'sl_1',
          title: 'Focused',
          nodeIds: ['n_sys', 'n_group'],
          activate: true,
        })
        assert.equal(sliceRes.createdId, 'sl_1')
        const sliceState = manager.getWorkspaceViewState(sid)
        assert.equal(sliceState.chain.length, 2)
        assert.ok(sliceState.chain[0]?.slotId && /^c\d+$/.test(sliceState.chain[0].slotId))
        assert.ok(sliceState.chain[1]?.slotId && /^c\d+$/.test(sliceState.chain[1].slotId))
        assert.notEqual(sliceState.chain[0]!.slotId, sliceState.chain[1]!.slotId)
        const sliceMap = manager.inspectContextMap(sid)
        assert.match(sliceMap.text, new RegExp(`\\[${sliceState.chain[0]!.slotId}\\] #1`))
      } finally {
        manager.close()
      }
    })
  })

  it('supports context_search FTS5 CJK trigram queries, scope=active filtering, HTTP /api/context-os.search, and manager.close()', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const tools = createContextTools(manager)
        const byName = new Map(tools.map((t) => [t.name, t]))
        const searchTool = byName.get('context_search')
        assert.ok(searchTool, 'context_search tool should be registered')

        const callRoute = async (path: string) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)
          assert.ok(route, `route ${url.pathname} should be registered`)
          const res = await route.fetch(new Request(url))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        // Uninitialized workspace returns empty hits and must NOT implicitly create a workspace
        const emptySid = 'sess-never-created'
        const emptyToolRes = await searchTool.execute({ query: '不存在' } as never, { agent: { session: { id: emptySid } } })
        assert.equal((emptyToolRes.data as { total: number }).total, 0)
        assert.equal(manager.hasWorkspace(emptySid), false)

        const emptyHttpRes = await callRoute(`/api/context-os.search?sessionId=${emptySid}&q=${encodeURIComponent('不存在')}`)
        assert.equal(emptyHttpRes.status, 200)
        assert.equal(emptyHttpRes.json['ok'], true)
        assert.equal(emptyHttpRes.json['total'], 0)
        assert.equal(manager.hasWorkspace(emptySid), false)

        // Build a workspace with an active node and an off-branch / omitted node sharing CJK keywords
        const sid = 'sess-search-cjk'
        const exec = { agent: { session: { id: sid } } }
        const store = manager.getStore(sid)
        store.applyOps([
          { type: 'node.create', id: 'n_sys', kind: 'system', title: 'System', text: 'System base prompt.' },
          { type: 'placement.append', id: 'p_sys', nodeId: 'n_sys' },
          {
            type: 'node.create',
            id: 'n_active_user',
            kind: 'user',
            title: '索引需求',
            text: '我们需要测试上下文检索引擎的中文三字分词表现。',
          },
          { type: 'placement.append', id: 'p_active', nodeId: 'n_active_user' },
          {
            type: 'node.create',
            id: 'n_omitted_note',
            kind: 'note',
            title: '历史笔记',
            text: '旧分支里的上下文检索方案已经被折叠隐藏。',
          },
          { type: 'placement.append', id: 'p_omitted', nodeId: 'n_omitted_note' },
          { type: 'placement.omit', placementId: 'p_omitted', omitted: true },
        ])

        const graph = store.getGraph()
        const activeSlotId = graph.placements['p_active']?.slotId
        assert.ok(activeSlotId && /^c\d+$/.test(activeSlotId))

        // Full workspace FTS5 3-char Chinese query ("上下文") should match both active & omitted nodes
        const allRes = await searchTool.execute({ query: '上下文' } as never, exec)
        const allData = allRes.data as {
          ok: boolean
          query: string
          total: number
          hits: Array<{
            nodeId: string
            kind: string
            inActiveView: boolean
            matchMode: string
            occurrences: Array<{ placementId: string; slotId?: string; omitted: boolean }>
          }>
        }
        assert.equal(allData.ok, true)
        assert.equal(allData.total, 2)
        assert.equal(allData.hits.every((h) => h.matchMode === 'fts5-trigram'), true)
        const activeHit = allData.hits.find((h) => h.nodeId === 'n_active_user')
        assert.ok(activeHit)
        assert.equal(activeHit.inActiveView, true)
        assert.equal(activeHit.occurrences[0]?.slotId, activeSlotId)
        assert.match(allRes.text, new RegExp(`\\[inActiveView\\] \\[${activeSlotId}\\] n_active_user`))

        // scope: 'active' should exclude omitted node
        const activeOnlyRes = await searchTool.execute({ query: '上下文', scope: 'active' } as never, exec)
        const activeOnlyData = activeOnlyRes.data as { total: number; hits: Array<{ nodeId: string }> }
        assert.equal(activeOnlyData.total, 1)
        assert.equal(activeOnlyData.hits[0]?.nodeId, 'n_active_user')

        // HTTP GET /api/context-os.search with scope, kinds, limit
        const httpAll = await callRoute(
          `/api/context-os.search?sessionId=${sid}&q=${encodeURIComponent('上下文')}&scope=all&limit=10`,
        )
        assert.equal(httpAll.status, 200)
        assert.equal(httpAll.json['ok'], true)
        assert.equal(httpAll.json['total'], 2)

        const httpActive = await callRoute(
          `/api/context-os.search?sessionId=${sid}&q=${encodeURIComponent('上下文')}&scope=active&kinds=user`,
        )
        assert.equal(httpActive.status, 200)
        assert.equal(httpActive.json['total'], 1)
        const httpHits = httpActive.json['hits'] as Array<{
          nodeId: string
          occurrences: Array<{ slotId?: string }>
        }>
        assert.equal(httpHits[0]?.nodeId, 'n_active_user')
        assert.equal(httpHits[0]?.occurrences[0]?.slotId, activeSlotId)

        // Invalid scope / limit returns 400
        const badScope = await callRoute(`/api/context-os.search?sessionId=${sid}&q=abc&scope=invalid`)
        assert.equal(badScope.status, 400)
        const badLimit = await callRoute(`/api/context-os.search?sessionId=${sid}&q=abc&limit=0`)
        assert.equal(badLimit.status, 400)

        // closeSession() and close() cleanly release SQLite handles and allow reopening
        manager.closeSession(sid)
        assert.equal(manager.hasWorkspace(sid), true)
        const reopened = manager.searchContext(sid, '上下文', { scope: 'active' })
        assert.equal(reopened.data.total, 1)
        manager.close()
        // Calling close() again is idempotent
        manager.close()
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('context_map and context_search project independent child slotIds, nested sub-groups, container token rollups, and duplicate occurrences', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-nested-slots'
        const store = manager.getStore(sid)
        store.applyOps([
          { type: 'node.create', id: 'n_sys', kind: 'system', title: 'System', text: 'Base system prompt.' },
          { type: 'placement.append', id: 'p_sys', nodeId: 'n_sys' },
          {
            type: 'node.create',
            id: 'n_leaf_a',
            kind: 'user',
            title: 'Alpha Leaf',
            text: `alpha_unique_marker ${'A'.repeat(240)}`,
          },
          {
            type: 'node.create',
            id: 'n_leaf_b',
            kind: 'tool-pair',
            title: 'Tool: grep',
            toolPair: {
              call: { callId: 'call_nested_1', name: 'grep', arguments: '{"q":"beta"}' },
              result: { callId: 'call_nested_1', name: 'grep', content: `beta_unique_marker ${'B'.repeat(400)}` },
            },
          },
          {
            type: 'node.create',
            id: 'n_sub',
            kind: 'container',
            title: 'Inner SubGroup',
            children: ['n_leaf_b'],
          },
          {
            type: 'node.create',
            id: 'n_outer',
            kind: 'container',
            title: 'Outer Group',
            // Same leaf n_leaf_a appears TWICE inside n_outer with two distinct childSlotIds
            children: ['n_leaf_a', 'n_sub', 'n_leaf_a'],
          },
          // Mount n_outer TWICE ([G, G]) on the active chain
          { type: 'placement.append', id: 'p_outer_1', nodeId: 'n_outer' },
          { type: 'placement.append', id: 'p_outer_2', nodeId: 'n_outer' },
          {
            type: 'slice.create',
            id: 'sl_mix',
            title: 'Mixed Slice',
            nodeIds: ['n_sys', 'n_outer'],
            activate: false,
          },
        ])

        const graph = store.getGraph()
        const outerNode = graph.nodes['n_outer']!
        const subNode = graph.nodes['n_sub']!
        const pOuter1Slot = graph.placements['p_outer_1']!.slotId!
        const pOuter2Slot = graph.placements['p_outer_2']!.slotId!
        const leafASlot0 = outerNode.childSlotIds![0]!
        const subSlot = outerNode.childSlotIds![1]!
        const leafASlot2 = outerNode.childSlotIds![2]!
        const leafBSlot = subNode.childSlotIds![0]!

        assert.equal(new Set([pOuter1Slot, pOuter2Slot, leafASlot0, subSlot, leafASlot2, leafBSlot]).size, 6)

        // 1. Inspect context_map
        const map = manager.inspectContextMap(sid)
        const rows = map.data['rows'] as Array<{
          placementId?: string
          ownerPlacementId?: string
          slotId?: string
          nodeId: string
          kind: string
          tokens: number
          depth: number
          childPath?: string[]
          childIndexPath?: number[]
          parentSlotId?: string
          visible?: boolean
        }>

        const outer1Row = rows.find((r) => r.placementId === 'p_outer_1')
        const outer2Row = rows.find((r) => r.placementId === 'p_outer_2')
        assert.ok(outer1Row && outer2Row)
        assert.equal(outer1Row.slotId, pOuter1Slot)
        assert.equal(outer2Row.slotId, pOuter2Slot)

        const outer1LeafARows = rows.filter((r) => r.ownerPlacementId === 'p_outer_1' && r.nodeId === 'n_leaf_a')
        assert.equal(outer1LeafARows.length, 2)
        assert.equal(outer1LeafARows[0]!.slotId, leafASlot0)
        assert.deepEqual(outer1LeafARows[0]!.childIndexPath, [0])
        assert.deepEqual(outer1LeafARows[0]!.childPath, ['n_outer', 'n_leaf_a'])
        assert.equal(outer1LeafARows[0]!.parentSlotId, pOuter1Slot)
        assert.equal(outer1LeafARows[1]!.slotId, leafASlot2)
        assert.deepEqual(outer1LeafARows[1]!.childIndexPath, [2])

        const outer1SubRow = rows.find((r) => r.ownerPlacementId === 'p_outer_1' && r.nodeId === 'n_sub')
        const outer1LeafBRow = rows.find((r) => r.ownerPlacementId === 'p_outer_1' && r.nodeId === 'n_leaf_b')
        assert.ok(outer1SubRow && outer1LeafBRow)
        assert.equal(outer1SubRow.slotId, subSlot)
        assert.equal(outer1SubRow.tokens, outer1LeafBRow.tokens)
        assert.equal(outer1LeafBRow.slotId, leafBSlot)
        assert.deepEqual(outer1LeafBRow.childPath, ['n_outer', 'n_sub', 'n_leaf_b'])
        assert.deepEqual(outer1LeafBRow.childIndexPath, [1, 0])
        assert.equal(outer1LeafBRow.parentSlotId, subSlot)
        assert.equal(outer1LeafBRow.depth, 2)

        // Container row tokens MUST be the rollup sum of all descendant leaves, never overwritten by last leaf!
        assert.equal(
          outer1Row.tokens,
          outer1LeafARows[0]!.tokens + outer1LeafBRow.tokens + outer1LeafARows[1]!.tokens,
        )
        assert.ok(outer1Row.tokens > outer1LeafARows[1]!.tokens)
        assert.equal(outer2Row.tokens, outer1Row.tokens)

        // Text map must expose independent child slotIds
        assert.match(map.text, new RegExp(`\\[${leafASlot0}\\]`))
        assert.match(map.text, new RegExp(`\\[${leafASlot2}\\]`))
        assert.match(map.text, new RegExp(`\\[${subSlot}\\]`))
        assert.match(map.text, new RegExp(`\\[${leafBSlot}\\]`))

        // 2. Inspect searchContext for repeated leaf inside [G, G] + slice
        const alphaSearch = manager.searchContext(sid, 'alpha_unique_marker')
        assert.equal(alphaSearch.data.total, 1)
        const alphaHit = alphaSearch.data.hits[0]!
        // 2 occurrences under p_outer_1 + 2 under p_outer_2 + 2 under sl_mix = 6 real occurrences
        assert.equal(alphaHit.occurrences.length, 6)
        const occSlots = new Set(alphaHit.occurrences.map((o) => o.slotId))
        assert.deepEqual([...occSlots].sort(), [leafASlot0, leafASlot2].sort())
        // Must NEVER misattribute outer container slotIds to child leaf hit
        assert.ok(!occSlots.has(pOuter1Slot))
        assert.ok(!occSlots.has(pOuter2Slot))
        assert.equal(
          alphaHit.occurrences.filter((o) => o.ownerPlacementId === 'p_outer_1' && o.visible).length,
          2,
        )
        assert.equal(
          alphaHit.occurrences.filter((o) => o.ownerPlacementId === 'p_outer_2' && o.visible).length,
          2,
        )
        assert.equal(
          alphaHit.occurrences.filter((o) => o.sliceId === 'sl_mix' && !o.visible).length,
          2,
        )
        assert.match(alphaSearch.text, new RegExp(`\\[${leafASlot0},${leafASlot2}\\] n_leaf_a`))

        // 3. Inspect searchContext with scope:'active' for deeply nested tool-pair leaf
        const betaSearch = manager.searchContext(sid, 'beta_unique_marker', { scope: 'active' })
        assert.equal(betaSearch.data.total, 1)
        const betaHit = betaSearch.data.hits[0]!
        assert.equal(betaHit.occurrences.length, 2)
        assert.ok(betaHit.occurrences.every((o) => o.visible === true && o.slotId === leafBSlot))
        assert.deepEqual(
          betaHit.occurrences.map((o) => o.ownerPlacementId),
          ['p_outer_1', 'p_outer_2'],
        )
        assert.deepEqual(betaHit.occurrences[0]!.childPath, ['n_outer', 'n_sub', 'n_leaf_b'])
        assert.equal(betaHit.occurrences[0]!.parentSlotId, subSlot)
        assert.match(betaSearch.text, new RegExp(`\\[${leafBSlot}\\] n_leaf_b`))
      } finally {
        manager.close()
      }
    })
  })

  it('implicit runtime-context placement is container-transparent when system node is packed inside a container', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-runtime-transparent'
        const store = manager.getStore(sid)
        store.applyOps([
          { type: 'node.create', id: 'n_system', kind: 'system', title: 'System', text: 'System rules.' },
          {
            type: 'node.create',
            id: 'n_runtime_context',
            kind: 'runtime-context',
            title: 'Runtime Context',
            text: 'Current date: 2026-12-10',
          },
          { type: 'node.create', id: 'n_u1', kind: 'user', title: 'User 1', text: 'Hello world' },
          { type: 'placement.append', id: 'p_sys', nodeId: 'n_system' },
          { type: 'placement.append', id: 'p_u1', nodeId: 'n_u1' },
        ])

        const matUnpacked = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'System rules.',
          provider: 'test',
          model: 'm1',
        })
        assert.deepEqual(
          matUnpacked.messages.map((m) => m.role),
          ['system', 'user', 'user'],
        )
        assert.equal(matUnpacked.messages[1]!.id, 'ctx_n_runtime_context_usr')

        // Pack [n_system, n_u1] together into a single container on a sibling root branch
        store.applyOps([
          {
            type: 'node.create',
            id: 'n_packed_all',
            kind: 'container',
            title: 'Packed Prefix',
            children: ['n_system', 'n_u1'],
          },
          {
            type: 'placement.branch',
            id: 'p_packed_all',
            fromPlacementId: null,
            nodeId: 'n_packed_all',
            moveCursor: true,
          },
        ])
        const matPackedAll = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'System rules.',
          provider: 'test',
          model: 'm1',
        })
        assert.deepEqual(matPackedAll.messages, matUnpacked.messages)
        assert.deepEqual(matPackedAll.prefixHashes, matUnpacked.prefixHashes)

        // Also verify packing only n_system inside a container in a slice
        store.applyOps([
          {
            type: 'node.create',
            id: 'n_packed_sys',
            kind: 'container',
            title: 'Packed Sys',
            children: ['n_system'],
          },
          {
            type: 'slice.create',
            id: 'sl_packed_sys',
            title: 'Slice Packed Sys',
            nodeIds: ['n_packed_sys', 'n_u1'],
            activate: true,
          },
        ])
        const matSlicePacked = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 3,
          renderedSystemPrompt: 'System rules.',
          provider: 'test',
          model: 'm1',
        })
        assert.deepEqual(matSlicePacked.messages, matUnpacked.messages)
        assert.deepEqual(matSlicePacked.prefixHashes, matUnpacked.prefixHashes)

        // UI chain projection places implicit runtime right after the leading system container
        const view = manager.getWorkspaceViewState(sid)
        assert.equal(view.chain[0]!.nodeId, 'n_packed_sys')
        assert.equal(view.chain[1]!.nodeId, 'n_runtime_context')
        assert.equal(view.chain[1]!.implicit, true)
        assert.equal(view.chain[2]!.nodeId, 'n_u1')
      } finally {
        manager.close()
      }
    })
  })

  it('onStepCommitted isolates RunTraceStore errors and defers tracker.following mutation until applyOps commits', async () => {
    await withTempDir((dir) => {
      const warnings: string[] = []
      const manager = new DshContextManager(dir, undefined, {
        warn(msg) {
          warnings.push(msg)
        },
      })
      try {
        const sid = 'sess-trace-and-recovery'
        const prep = manager.prepareStep({
          sessionId: sid,
          runId: 'run-1',
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [
            { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Hello' }], source: { kind: 'user' } },
          ],
        })
        const mat = manager.materialize({
          sessionId: sid,
          runId: 'run-1',
          turn: 1,
          step: 1,
          cursorId: prep.cursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'test',
          model: 'm1',
        })

        // 1. Failing RunTraceStore.record must NOT fail commit or drop nextCursorId
        const traceStore = manager.getTraceStore(sid)
        const origRecord = traceStore.record.bind(traceStore)
        traceStore.record = () => {
          throw new Error('simulated ENOSPC in trace store')
        }
        try {
          const revBefore = manager.getStore(sid).getGraph().revision
          const commitRes = manager.onStepCommitted({
            sessionId: sid,
            runId: 'run-1',
            turn: 1,
            step: 1,
            cursorId: mat.cursorId,
            commitKey: 'k-trace-fail-1',
            provider: 'test',
            model: 'm1',
            requestMessages: mat.messages,
            prefixHashes: mat.prefixHashes,
            toolNames: [],
            assistant: {
              id: 'a1',
              role: 'assistant',
              content: [{ type: 'text', text: 'Committed despite trace error' }],
              source: { kind: 'model' },
            },
            toolResults: [],
            finishReason: 'completed',
            startedAt: 10,
            finishedAt: 20,
          })
          assert.ok(commitRes.nextCursorId && commitRes.nextCursorId.startsWith('placement:'))
          assert.ok(manager.getStore(sid).getGraph().revision > revBefore)
          assert.equal(warnings.length, 1)
          assert.match(warnings[0]!, /simulated ENOSPC/)

          // Idempotent retry returns same cursor without throwing
          const retryRes = manager.onStepCommitted({
            sessionId: sid,
            runId: 'run-1',
            turn: 1,
            step: 1,
            cursorId: mat.cursorId,
            commitKey: 'k-trace-fail-1',
            provider: 'test',
            model: 'm1',
            requestMessages: mat.messages,
            prefixHashes: mat.prefixHashes,
            toolNames: [],
            assistant: {
              id: 'a1',
              role: 'assistant',
              content: [{ type: 'text', text: 'Committed despite trace error' }],
              source: { kind: 'model' },
            },
            toolResults: [],
            finishReason: 'completed',
            startedAt: 10,
            finishedAt: 20,
          })
          assert.equal(retryRes.nextCursorId, commitRes.nextCursorId)
        } finally {
          traceStore.record = origRecord
        }

        // 2. Failing store.applyOps during recovery must NOT prematurely flip tracker.following to false
        const sid2 = 'sess-recovery-cas'
        manager.prepareStep({
          sessionId: sid2,
          runId: 'run-2',
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [
            { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Test recovery' }], source: { kind: 'user' } },
          ],
        })
        const activeTurnsByRunId = (
          manager as unknown as { activeTurnsByRunId: Map<string, { following: boolean }> }
        ).activeTurnsByRunId
        const tracker = activeTurnsByRunId.get('run-2')!
        assert.equal(tracker.following, true)

        const store2 = manager.getStore(sid2)
        const origApplyOps = store2.applyOps.bind(store2)
        store2.applyOps = () => {
          throw new Error('simulated CAS conflict')
        }
        try {
          assert.throws(
            () =>
              manager.onStepCommitted({
                sessionId: sid2,
                runId: 'run-2',
                turn: 1,
                step: 1,
                cursorId: 'placement:p_deleted_mid_step',
                provider: 'test',
                model: 'm1',
                requestMessages: [],
                prefixHashes: [],
                toolNames: [],
                assistant: {
                  id: 'a2',
                  role: 'assistant',
                  content: [{ type: 'text', text: 'Recovered reply' }],
                  source: { kind: 'model' },
                },
                toolResults: [],
                finishReason: 'completed',
                startedAt: 10,
                finishedAt: 20,
              }),
            /simulated CAS conflict/,
          )
          // Tracker MUST still be following because applyOps failed!
          assert.equal(tracker.following, true)
        } finally {
          store2.applyOps = origApplyOps
        }

        // Now allow applyOps to succeed on recovery branch -> tracker.following flips to false AFTER commit
        const recovered = manager.onStepCommitted({
          sessionId: sid2,
          runId: 'run-2',
          turn: 1,
          step: 1,
          cursorId: 'placement:p_deleted_mid_step',
          provider: 'test',
          model: 'm1',
          requestMessages: [],
          prefixHashes: [],
          toolNames: [],
          assistant: {
            id: 'a2',
            role: 'assistant',
            content: [{ type: 'text', text: 'Recovered reply' }],
            source: { kind: 'model' },
          },
          toolResults: [],
          finishReason: 'completed',
          startedAt: 10,
          finishedAt: 20,
        })
        assert.ok(recovered.nextCursorId?.startsWith('placement:'))
        assert.equal(tracker.following, false)
      } finally {
        manager.close()
      }
    })
  })

  it('buildRawProjection separates ownedReasoningTurnSteps, ownedAssistantTurnSteps, ownedMessageIds, and ownedCallIds per surviving atom', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-raw-proj-atoms'
        const prep = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [
            { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Do work' }], source: { kind: 'user' } },
          ],
        })
        const mat = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: prep.cursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'test',
          model: 'm1',
        })
        manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: mat.cursorId,
          provider: 'test',
          model: 'm1',
          requestMessages: mat.messages,
          prefixHashes: mat.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'a_full_1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Thinking through steps' },
              { type: 'text', text: 'Running tools now.' },
              { type: 'tool-call', id: 'call_p1', name: 'bash', arguments: '{"cmd":"a"}' },
              { type: 'tool-call', id: 'call_p2', name: 'bash', arguments: '{"cmd":"b"}' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [
            { id: 'tr1', role: 'tool', toolCallId: 'call_p1', content: [{ type: 'text', text: 'ok1' }], source: { kind: 'tool', name: 'bash' } },
            { id: 'tr2', role: 'tool', toolCallId: 'call_p2', content: [{ type: 'text', text: 'ok2' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 10,
          finishedAt: 20,
        })

        const store = manager.getStore(sid)
        const stateFull = manager.getWorkspaceViewState(sid)
        assert.deepEqual(stateFull.rawProjection.ownedReasoningTurnSteps, ['1:1'])
        assert.deepEqual(stateFull.rawProjection.ownedAssistantTurnSteps, ['1:1'])
        assert.deepEqual(stateFull.rawProjection.ownedTurnSteps, ['1:1'])
        assert.ok(stateFull.rawProjection.ownedMessageIds.includes('a_full_1'))
        assert.deepEqual([...stateFull.rawProjection.ownedCallIds].sort(), ['call_p1', 'call_p2'])

        const reasoningPid = stateFull.chain.find((c) => c.kind === 'reasoning')!.placementId!
        const assistantPid = stateFull.chain.find((c) => c.kind === 'assistant')!.placementId!
        const toolPairPids = stateFull.chain.filter((c) => c.kind === 'tool-pair').map((c) => c.placementId!)

        // Omit reasoning + assistant -> only tool-pair remains
        store.applyOps([
          { type: 'placement.omit', placementId: reasoningPid },
          { type: 'placement.omit', placementId: assistantPid },
        ])
        const projToolOnly = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projToolOnly.ownedReasoningTurnSteps, [])
        assert.deepEqual(projToolOnly.ownedAssistantTurnSteps, [])
        assert.ok(!projToolOnly.ownedMessageIds.includes('a_full_1'))
        assert.deepEqual([...projToolOnly.ownedCallIds].sort(), ['call_p1', 'call_p2'])
        assert.deepEqual(projToolOnly.ownedTurnSteps, ['1:1'])

        // Restore reasoning only -> reasoning + tool-pair remain, assistant still hidden
        store.applyOp({ type: 'placement.restore', placementId: reasoningPid })
        const projReasoningAndTools = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projReasoningAndTools.ownedReasoningTurnSteps, ['1:1'])
        assert.deepEqual(projReasoningAndTools.ownedAssistantTurnSteps, [])
        assert.ok(!projReasoningAndTools.ownedMessageIds.includes('a_full_1'))

        // Leave ONLY assistant -> assistant text owned, reasoning & callIds empty
        store.applyOps([
          { type: 'placement.omit', placementId: reasoningPid },
          { type: 'placement.restore', placementId: assistantPid },
          ...toolPairPids.map((placementId) => ({ type: 'placement.omit' as const, placementId })),
        ])
        const projAssistantOnly = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projAssistantOnly.ownedReasoningTurnSteps, [])
        assert.deepEqual(projAssistantOnly.ownedAssistantTurnSteps, ['1:1'])
        assert.ok(projAssistantOnly.ownedMessageIds.includes('a_full_1'))
        assert.deepEqual(projAssistantOnly.ownedCallIds, [])
        assert.deepEqual(projAssistantOnly.ownedTurnSteps, ['1:1'])

        // Legacy tool-exchange without assistantText/reasoning only owns callIds + turnStep
        const legacyId = store.applyOp({
          type: 'node.create',
          kind: 'tool-exchange',
          title: 'Legacy Tool Only',
          toolExchange: {
            calls: [{ callId: 'legacy_c1', name: 'ls', arguments: '{}' }],
            results: [{ callId: 'legacy_c1', name: 'ls', content: 'ok' }],
          },
          origin: { sessionId: sid, turn: 2, step: 1, messageId: 'm_legacy_tool_only', callIds: ['legacy_c1'] },
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: legacyId, moveCursor: true })
        const projWithLegacy = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projWithLegacy.ownedCallIds, ['legacy_c1'])
        assert.ok(!projWithLegacy.ownedMessageIds.includes('m_legacy_tool_only'))
        assert.ok(!projWithLegacy.ownedAssistantTurnSteps?.includes('2:1'))
        assert.ok(!projWithLegacy.ownedReasoningTurnSteps?.includes('2:1'))
        assert.ok(projWithLegacy.ownedTurnSteps.includes('2:1'))
      } finally {
        manager.close()
      }
    })
  })

  it('buildRawProjection prioritizes messageId/attemptId ownership over turn:step for same-turn retries and only populates fallback*TurnSteps for legacy identity-less nodes', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-p1-3-retry-identity'
        const prep = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          newUserMessages: [
            { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Solve task' }], source: { kind: 'user' } },
          ],
        })
        const userCursorId = prep.cursorId
        const mat0 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: userCursorId,
          renderedSystemPrompt: 'Sys',
          provider: 'anthropic',
          model: 'claude-3-7',
        })

        // Attempt A at turn=1, step=1
        const commitA = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: userCursorId,
          commitKey: `${sid}:t1:s1:attempt_a`,
          attemptId: 'attempt_a',
          provider: 'anthropic',
          model: 'claude-3-7',
          requestMessages: mat0.messages,
          prefixHashes: mat0.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'msg_a',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Reasoning from attempt A' },
              { type: 'text', text: 'Answer from attempt A' },
              { type: 'tool-call', id: 'call_a1', name: 'bash', arguments: '{"cmd":"echo A"}' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [
            { id: 'tr_a1', role: 'tool', toolCallId: 'call_a1', content: [{ type: 'text', text: 'A' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 10,
          finishedAt: 20,
        })
        const tipA = commitA.nextCursorId!.slice('placement:'.length)

        // Attempt B at the EXACT SAME turn=1, step=1, branching from userCursorId
        const commitB = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: userCursorId,
          commitKey: `${sid}:t1:s1:attempt_b`,
          attemptId: 'attempt_b',
          provider: 'anthropic',
          model: 'claude-3-7',
          requestMessages: mat0.messages,
          prefixHashes: mat0.prefixHashes,
          toolNames: ['bash'],
          assistant: {
            id: 'msg_b',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Reasoning from attempt B' },
              { type: 'text', text: 'Answer from attempt B' },
              { type: 'tool-call', id: 'call_b1', name: 'bash', arguments: '{"cmd":"echo B"}' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [
            { id: 'tr_b1', role: 'tool', toolCallId: 'call_b1', content: [{ type: 'text', text: 'B' }], source: { kind: 'tool', name: 'bash' } },
          ],
          finishReason: 'tool-calls',
          startedAt: 30,
          finishedAt: 40,
        })
        const tipB = commitB.nextCursorId!.slice('placement:'.length)

        // Active branch is currently Attempt A (only owns msg_a / attempt_a, NOT msg_b / attempt_b)
        const store = manager.getStore(sid)
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tipA } })
        const stateA = manager.getWorkspaceViewState(sid)
        const projA = stateA.rawProjection
        assert.deepEqual(projA.ownedReasoningMessageIds, ['msg_a'])
        assert.deepEqual(projA.ownedAssistantMessageIds, ['msg_a'])
        assert.deepEqual(projA.ownedReasoningAttemptIds, ['attempt_a'])
        assert.deepEqual(projA.ownedAssistantAttemptIds, ['attempt_a'])
        assert.deepEqual(projA.fallbackReasoningTurnSteps, [])
        assert.deepEqual(projA.fallbackAssistantTurnSteps, [])
        assert.deepEqual(projA.ownedCallIds, ['call_a1'])
        assert.ok(!projA.ownedMessageIds.includes('msg_b'))

        // Omit Attempt A's assistant text -> only Attempt A's reasoning + tool remain owned by identity
        const astPidA = stateA.chain.find((c) => c.kind === 'assistant')!.placementId!
        store.applyOp({ type: 'placement.omit', placementId: astPidA })
        const projAReasoningOnly = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projAReasoningOnly.ownedReasoningMessageIds, ['msg_a'])
        assert.deepEqual(projAReasoningOnly.ownedReasoningAttemptIds, ['attempt_a'])
        assert.deepEqual(projAReasoningOnly.ownedAssistantMessageIds, [])
        assert.deepEqual(projAReasoningOnly.ownedAssistantAttemptIds, [])
        assert.deepEqual(projAReasoningOnly.fallbackReasoningTurnSteps, [])
        assert.deepEqual(projAReasoningOnly.fallbackAssistantTurnSteps, [])
        assert.ok(!projAReasoningOnly.ownedMessageIds.includes('msg_a'))

        // Switch to Attempt B branch -> only msg_b / attempt_b are owned, fallback*TurnSteps remain empty
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tipB } })
        const projB = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projB.ownedReasoningMessageIds, ['msg_b'])
        assert.deepEqual(projB.ownedAssistantMessageIds, ['msg_b'])
        assert.deepEqual(projB.ownedReasoningAttemptIds, ['attempt_b'])
        assert.deepEqual(projB.ownedAssistantAttemptIds, ['attempt_b'])
        assert.deepEqual(projB.fallbackReasoningTurnSteps, [])
        assert.deepEqual(projB.fallbackAssistantTurnSteps, [])
        assert.deepEqual(projB.ownedCallIds, ['call_b1'])

        // Legacy identity-less nodes (missing BOTH messageId and attemptId) MUST populate fallback*TurnSteps
        const legacyReasoningId = store.applyOp({
          type: 'node.create',
          kind: 'reasoning',
          title: 'Legacy Reasoning',
          text: 'Legacy thought',
          origin: { sessionId: sid, turn: 3, step: 2 },
        }).createdId!
        const legacyAssistantId = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Legacy Assistant',
          text: 'Legacy text',
          origin: { sessionId: sid, turn: 3, step: 2 },
        }).createdId!
        store.applyOps([
          { type: 'placement.append', nodeId: legacyReasoningId, moveCursor: true },
          { type: 'placement.append', nodeId: legacyAssistantId, moveCursor: true },
        ])
        const projWithLegacy = manager.getWorkspaceViewState(sid).rawProjection
        assert.deepEqual(projWithLegacy.fallbackReasoningTurnSteps, ['3:2'])
        assert.deepEqual(projWithLegacy.fallbackAssistantTurnSteps, ['3:2'])
        assert.ok(!projWithLegacy.fallbackReasoningTurnSteps?.includes('1:1'))
        assert.ok(!projWithLegacy.fallbackAssistantTurnSteps?.includes('1:1'))
      } finally {
        manager.close()
      }
    })
  })

  it('hot-path materialize() converts multi-message context with ZERO store.getGraph() calls', () => {
    withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-p4-hot-path-zero-graph'
        const p1 = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Hot path system prompt',
          newUserMessages: [
            { id: 'u_hot_1', role: 'user', content: [{ type: 'text', text: 'Inspect image' }], source: { kind: 'user' } },
          ],
        })
        const mat1 = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: p1.cursorId,
          renderedSystemPrompt: 'Hot path system prompt',
          provider: 'anthropic',
          model: 'claude-sonnet',
        })
        const c1 = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: mat1.cursorId,
          provider: 'anthropic',
          model: 'claude-sonnet',
          requestMessages: mat1.messages,
          prefixHashes: mat1.prefixHashes,
          toolNames: ['read_image'],
          assistant: {
            id: 'a_hot_1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'Need to inspect image' },
              { type: 'text', text: 'Reading image now' },
              { type: 'tool-call', id: 'call_img_1', name: 'read_image', arguments: '{"path":"a.png"}' },
            ],
            source: { kind: 'model' },
          },
          toolResults: [
            {
              id: 'tr_hot_1',
              role: 'tool',
              toolCallId: 'call_img_1',
              content: [
                { type: 'text', text: 'image loaded' },
                { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
              ],
              source: { kind: 'tool', name: 'read_image' },
            },
          ],
          finishReason: 'tool-calls',
          startedAt: 100,
          finishedAt: 110,
        })

        // Spy on store.getGraph() before running hot-path materialize()
        const store = manager.getStore(sid)
        let getGraphCalls = 0
        const origGetGraph = store.getGraph.bind(store)
        store.getGraph = (() => {
          getGraphCalls += 1
          return origGetGraph()
        }) as typeof store.getGraph

        const matHot = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          cursorId: c1.nextCursorId,
          renderedSystemPrompt: 'Hot path system prompt',
          provider: 'anthropic',
          model: 'claude-sonnet',
        })

        assert.equal(getGraphCalls, 0, 'hot-path materialize() must NOT invoke store.getGraph()')
        assert.equal(matHot.messages.length, 4) // system, user, assistant(reasoning+text+tool-call), tool(with rich image)
        assert.equal(matHot.messages[0]?.role, 'system')
        assert.equal(matHot.messages[1]?.role, 'user')
        assert.equal(matHot.messages[2]?.role, 'assistant')
        assert.equal(matHot.messages[3]?.role, 'tool')
        assert.ok(
          matHot.messages[3]?.content.some((b) => b.type === 'image'),
          'rich tool-result image block must be preserved on zero-getGraph hot path',
        )
      } finally {
        manager.close()
      }
    })
  })
})
