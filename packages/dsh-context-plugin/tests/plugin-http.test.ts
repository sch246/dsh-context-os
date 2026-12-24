import assert from 'node:assert/strict'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import {
  DshContextManager,
  collectLlmTextStream,
  createContextTools,
  type LlmStreamChunk,
} from '../src/index.ts'
import { mountHttpRoutes, withTempDir } from './fixtures/plugin-harness.ts'

describe('dsh-context-plugin HTTP routes, summarize, plan-remove & compression API', () => {
  it('serves authenticated HTTP routes for state, ops, branch, undo/redo, node, and traces', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )

      const sid = 'sess-http'
      const callRoute = async (path: string, init?: RequestInit) => {
        const url = new URL(`http://localhost${path}`)
        const route = routes.get(url.pathname)
        assert.ok(route, `route ${url.pathname} should be registered`)
        const res = await route.fetch(new Request(url, init))
        return { status: res.status, json: (await res.json()) as Record<string, unknown> }
      }

      // Non-existent workspace should report exists: false without creating files
      const empty = await callRoute(`/api/context-os.state?sessionId=${sid}`)
      assert.equal(empty.status, 200)
      assert.equal(empty.json['exists'], false)
      assert.equal(manager.hasWorkspace(sid), false)

      // Seed one turn + trace
      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys prompt',
        newUserMessages: [
          { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Hello ContextOS' }], source: { kind: 'user' } },
        ],
      })
      const mat = manager.materialize({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys prompt',
        provider: 'p',
        model: 'm',
      })
      manager.onStepCommitted({
        sessionId: sid,
        turn: 1,
        step: 1,
        cursorId: mat.cursorId,
        provider: 'p',
        model: 'm',
        requestMessages: mat.messages,
        prefixHashes: mat.prefixHashes,
        toolNames: [],
        assistant: {
          id: 'a1',
          role: 'assistant',
          content: [{ type: 'text', text: 'Hi human!' }],
          source: { kind: 'model' },
        },
        toolResults: [],
        usage: { promptTokens: 20, completionTokens: 5 },
        finishReason: 'stop',
        startedAt: 1000,
        finishedAt: 1120,
      })

      const stateRes = await callRoute(`/api/context-os.state?sessionId=${sid}`)
      assert.equal(stateRes.status, 200)
      assert.equal(stateRes.json['exists'], true)
      assert.equal(stateRes.json['traceCount'], 1)
      const chain = stateRes.json['chain'] as Array<{ placementId: string; nodeId: string }>
      assert.equal(chain.length, 3)

      // Edit node via POST /api/context-os.op
      const editRes = await callRoute('/api/context-os.op', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          op: { type: 'node.edit', nodeId: chain[1]!.nodeId, text: 'Edited via HTTP' },
        }),
      })
      assert.equal(editRes.status, 200)
      const editedChain = (editRes.json['state'] as { chain: Array<{ body: { text?: string } }> }).chain
      assert.equal(editedChain[1]?.body.text, 'Edited via HTTP')

      // Undo & redo
      const undoRes = await callRoute('/api/context-os.undo', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid }),
      })
      assert.equal(undoRes.json['ok'], true)
      const undoneChain = (undoRes.json['state'] as { chain: Array<{ body: { text?: string } }> }).chain
      assert.equal(undoneChain[1]?.body.text, 'Hello ContextOS')

      const redoRes = await callRoute('/api/context-os.redo', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid }),
      })
      assert.equal(redoRes.json['ok'], true)

      // Traces list & detail
      const tracesRes = await callRoute(`/api/context-os.traces?sessionId=${sid}`)
      const traces = tracesRes.json['traces'] as Array<{ runId: string }>
      assert.equal(traces.length, 1)
      const traceDetailRes = await callRoute(
        `/api/context-os.trace?sessionId=${sid}&runId=${encodeURIComponent(traces[0]!.runId)}`,
      )
      assert.equal(traceDetailRes.status, 200)
      assert.equal(traceDetailRes.json['ok'], true)

      // Node lookup
      const nodeRes = await callRoute(`/api/context-os.node?sessionId=${sid}&nodeId=${chain[2]!.nodeId}`)
      assert.equal(nodeRes.status, 200)
      assert.equal((nodeRes.json['body'] as { text?: string }).text, 'Hi human!')

      // Insert at seam + serialize
      const insertRes = await callRoute('/api/context-os.insert', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          afterPlacementId: chain[1]!.placementId,
          kind: 'note',
          title: 'Inserted Note',
          text: 'Middle note',
        }),
      })
      assert.equal(insertRes.status, 200)
      const insertedNodeId = insertRes.json['nodeId'] as string
      const serRes = await callRoute('/api/context-os.serialize', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, nodeIds: [insertedNodeId] }),
      })
      assert.equal(serRes.status, 200)
      const serBlocks = serRes.json['blocks'] as Array<{ title: string }>
      assert.equal(serBlocks[0]?.title, 'Inserted Note')

      dispose()
      assert.equal(routes.size, 0)
    })
  })

  it('supports /api/context-os.run and contextual /api/context-os.summarize with full prefix', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const followups: Array<Record<string, unknown>> = []
      const seenLlmMessages: Array<readonly unknown[]> = []

      const { routes, dispose } = mountHttpRoutes(manager,
        {
          getAgent: (sid) => ({
            id: sid,
            status: 'idle',
            model: { current: () => ({ provider: 'mock', model: 'mock-1' }) },
            followup: (msg) => {
              followups.push(msg as unknown as Record<string, unknown>)
            },
          }),
          async *streamLlm(opts) {
            seenLlmMessages.push(opts.messages)
            yield { type: 'text-delta', index: 0, text: 'TITLE: Key Findings\n\nDistilled summary with prefix awareness.' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        },
      )

      const sid = 'sess-run-sum'
      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'System Rule',
        newUserMessages: [
          { id: 'u1', role: 'user', content: [{ type: 'text', text: 'Prefix context background' }], source: { kind: 'user' } },
          { id: 'u2', role: 'user', content: [{ type: 'text', text: 'Segment to compress' }], source: { kind: 'user' } },
        ],
      })
      // Ensure empty waking message is ignored by prepareStep
      manager.prepareStep({
        sessionId: sid,
        turn: 2,
        step: 1,
        renderedSystemPrompt: 'System Rule',
        newUserMessages: [
          { id: 'w1', role: 'user', content: [], source: { kind: 'context-os-continue' } },
        ],
      })
      const st = manager.getWorkspaceViewState(sid)
      assert.equal(st.chain.length, 3)

      const runRoute = routes.get('/api/context-os.run')!
      const runRes = await runRoute.fetch(
        new Request('http://localhost/api/context-os.run', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid }),
        }),
      )
      assert.equal(runRes.status, 200)
      assert.equal(followups.length, 1)

      const sumRoute = routes.get('/api/context-os.summarize')!
      // Phase 4: pinned user nodes are retained verbatim inside the fold rather than rejected with ALL_PINNED
      const pinnedOnlySumRes = await sumRoute.fetch(
        new Request('http://localhost/api/context-os.summarize', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            placementIds: [st.chain[2]!.placementId!],
          }),
        }),
      )
      assert.equal(pinnedOnlySumRes.status, 200)
      const pinnedJson = (await pinnedOnlySumRes.json()) as {
        ok: boolean
        suggestedTitle: string
        summaryText: string
        pinnedCount: number
        skippedPinnedCount: number
        segmentCount: number
      }
      assert.equal(pinnedJson.ok, true)
      assert.equal(pinnedJson.pinnedCount, 1)
      assert.equal(pinnedJson.skippedPinnedCount, 1)
      assert.equal(pinnedJson.segmentCount, 1)
      assert.equal(pinnedJson.suggestedTitle, 'Key Findings')
      assert.match(pinnedJson.summaryText, /Distilled summary/)
      // Pinned items remain visible
      const pinnedPromptMsg = seenLlmMessages[0]![seenLlmMessages[0]!.length - 1] as {
        content?: Array<{ text?: string }>
      }
      assert.match(pinnedPromptMsg.content?.[0]?.text ?? '', /KEEP/)

      // Unpin u2 (or summarize an unpinned segment) -> contextual summarize succeeds with full prefix
      manager.getStore(sid).applyOp({
        type: 'node.setPinned',
        nodeId: st.chain[2]!.nodeId,
        pinned: false,
      })
      const sumRes = await sumRoute.fetch(
        new Request('http://localhost/api/context-os.summarize', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            placementIds: [st.chain[2]!.placementId!],
          }),
        }),
      )
      assert.equal(sumRes.status, 200)
      const sumJson = (await sumRes.json()) as { suggestedTitle: string; summaryText: string; pinnedCount: number }
      assert.equal(sumJson.suggestedTitle, 'Key Findings')
      assert.equal(sumJson.pinnedCount, 0)
      assert.match(sumJson.summaryText, /Distilled summary/)
      // Full prefix (system + u1) PLUS the summarize prompt must have been sent
      assert.equal(seenLlmMessages.length, 2)
      assert.ok((seenLlmMessages[1]?.length ?? 0) >= 3)

      dispose()
    })
  })

  it('reports session capabilities (native vs ACP) and builds workspace global tree distinguishing lineage vs spawn edges', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes: rawRoutes, dispose } = mountHttpRoutes(manager)
      const routes = new Map(Array.from(rawRoutes, ([k, v]) => [k, v.fetch]))

      const mainId = 'sess-main'
      const spawnSubId = 'sess-sub-spawn'
      const forkSubId = 'sess-sub-fork'
      const acpSubId = 'sess-sub-acp'

      // Populate main session with a user message + a tool-exchange that spawns subagent + a branch
      const mainStore = manager.getStore(mainId)
      const u1 = mainStore.applyOp({ type: 'node.create', kind: 'user', title: 'Main Goal', text: 'Plan work' }).createdId!
      const p1 = mainStore.applyOp({ type: 'placement.append', nodeId: u1, moveCursor: true }).createdId!
      const t1 = mainStore.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Invoke Subagent',
        toolExchange: {
          calls: [{ callId: 'call_sub_1', name: 'invoke_subagent', arguments: '{"role":"Researcher"}' }],
          results: [{ callId: 'call_sub_1', name: 'invoke_subagent', content: `Spawned ${spawnSubId}` }],
        },
      }).createdId!
      const pTool = mainStore.applyOp({ type: 'placement.append', nodeId: t1, moveCursor: true }).createdId!
      const altNode = mainStore.applyOp({ type: 'node.create', kind: 'user', title: 'Alt Branch', text: 'Try B' }).createdId!
      mainStore.applyOp({ type: 'placement.branch', fromPlacementId: p1, nodeId: altNode, label: 'Alt', moveCursor: false })

      // Populate spawn subagent with its own fresh workspace
      const subStore = manager.getStore(spawnSubId)
      const su1 = subStore.applyOp({ type: 'node.create', kind: 'user', title: 'Subagent Brief', text: 'Research X' }).createdId!
      subStore.applyOp({ type: 'placement.append', nodeId: su1, moveCursor: true })

      // 1. Check /api/context-os.state capabilities for ACP vs native
      const acpStateRes = await routes.get('/api/context-os.state')!(
        new Request(`http://localhost/api/context-os.state?sessionId=${acpSubId}&isAcp=1`),
      )
      const acpState = (await acpStateRes.json()) as {
        exists: boolean
        capabilities: { editable: boolean; branchable: boolean; driver: string }
      }
      assert.equal(acpState.exists, false)
      assert.equal(acpState.capabilities.editable, false)
      assert.equal(acpState.capabilities.branchable, false)
      assert.equal(acpState.capabilities.driver, 'acp')

      // 2. Check /api/context-os.workspace-tree
      const treeRes = await routes.get('/api/context-os.workspace-tree')!(
        new Request('http://localhost/api/context-os.workspace-tree', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            activeSessionId: mainId,
            sessions: [
              { sessionId: mainId, title: 'Main Session', origin: 'main', updatedAt: 300 },
              {
                sessionId: spawnSubId,
                title: 'Researcher Subagent',
                origin: 'subagent',
                parentSessionId: mainId,
                spawnKind: 'spawn',
                spawnCallId: 'call_sub_1',
                updatedAt: 250,
              },
              {
                sessionId: forkSubId,
                title: 'Forked Subagent',
                origin: 'subagent',
                parentSessionId: mainId,
                spawnKind: 'fork',
                updatedAt: 200,
              },
              {
                sessionId: acpSubId,
                title: 'Claude Code ACP',
                origin: 'subagent',
                parentSessionId: mainId,
                mode: 'external',
                isAcp: true,
                updatedAt: 150,
              },
            ],
          }),
        }),
      )
      const treePayload = (await treeRes.json()) as {
        ok: boolean
        sessions: Array<{
          sessionId: string
          capabilities: { editable: boolean; driver: string }
          connection: { kind: string; parentSessionId?: string; parentPlacementId?: string; toolName?: string }
          tree?: { branchCount: number; nodeCount: number }
        }>
      }
      assert.equal(treePayload.ok, true)
      const byId = new Map(treePayload.sessions.map((s) => [s.sessionId, s]))

      const mainEntry = byId.get(mainId)!
      assert.equal(mainEntry.connection.kind, 'root')
      assert.equal(mainEntry.capabilities.editable, true)
      assert.equal(mainEntry.tree?.branchCount, 2)

      const spawnEntry = byId.get(spawnSubId)!
      assert.equal(spawnEntry.connection.kind, 'spawn')
      assert.equal(spawnEntry.connection.parentSessionId, mainId)
      assert.equal(spawnEntry.connection.parentPlacementId, pTool)
      assert.equal(spawnEntry.connection.toolName, 'invoke_subagent')
      assert.equal(spawnEntry.capabilities.editable, true)

      const forkEntry = byId.get(forkSubId)!
      assert.equal(forkEntry.connection.kind, 'lineage')
      assert.equal(forkEntry.connection.parentSessionId, mainId)

      const acpEntry = byId.get(acpSubId)!
      assert.equal(acpEntry.connection.kind, 'spawn')
      assert.equal(acpEntry.connection.parentPlacementId, undefined)
      assert.equal(acpEntry.capabilities.editable, false)
      assert.equal(acpEntry.capabilities.driver, 'acp')

      dispose()
    })
  })

  it('listWorkspaceIds discovers SQLite and legacy graph.yaml workspaces and ignores graph.json-only and empty dirs', async () => {
    await withTempDir((dir) => {
      const manager = new DshContextManager(dir)
      try {
        manager.getStore('sess-alpha')
        manager.getStore('sess-beta')
        assert.equal(manager.hasWorkspace('sess-alpha'), true)
        assert.equal(manager.hasWorkspace('sess-beta'), true)

        // Legacy graph.yaml workspace directory (before SQLite import)
        mkdirSync(join(dir, 'sess-legacy-yaml'), { recursive: true })
        writeFileSync(join(dir, 'sess-legacy-yaml', 'graph.yaml'), 'version: 1\nid: sess-legacy-yaml\ntitle: Legacy\n', 'utf8')
        assert.equal(manager.hasWorkspace('sess-legacy-yaml'), true)

        // Ignored directories
        mkdirSync(join(dir, 'legacy-json-only'), { recursive: true })
        writeFileSync(join(dir, 'legacy-json-only', 'graph.json'), '{}', 'utf8')
        mkdirSync(join(dir, 'empty-dir'), { recursive: true })
        assert.equal(manager.hasWorkspace('legacy-json-only'), false)
        assert.equal(manager.hasWorkspace('empty-dir'), false)

        const ids = manager.listWorkspaceIds().sort()
        assert.deepEqual(ids, ['sess-alpha', 'sess-beta', 'sess-legacy-yaml'])
      } finally {
        manager.close()
      }
    })
  })

  it('shares the same callId between calls[0] and results[0] on default /api/context-os.insert tool-exchange', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )

      const sid = 'sess-insert-tool'
      const insertRoute = routes.get('/api/context-os.insert')!
      const res = await insertRoute.fetch(
        new Request('http://localhost/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            afterPlacementId: null,
            kind: 'tool-exchange',
            title: 'Manual Tool Block',
          }),
        }),
      )
      assert.equal(res.status, 200)
      const payload = (await res.json()) as {
        ok: boolean
        state: {
          chain: Array<{
            kind: string
            body: {
              toolExchange?: {
                calls: Array<{ callId: string }>
                results: Array<{ callId: string }>
              }
            }
          }>
        }
      }
      assert.equal(payload.ok, true)
      const toolRow = payload.state.chain.find((c) => c.kind === 'tool-exchange')
      assert.ok(toolRow?.body.toolExchange)
      assert.equal(toolRow.body.toolExchange.calls.length, 1)
      assert.equal(toolRow.body.toolExchange.results.length, 1)
      assert.ok(toolRow.body.toolExchange.calls[0]!.callId.length > 0)
      assert.equal(
        toolRow.body.toolExchange.calls[0]!.callId,
        toolRow.body.toolExchange.results[0]!.callId,
      )

      dispose()
    })
  })

  it('enforces authoritative ACP write protection on cold start, prevents client hint poisoning, and guards tools', async () => {
    await withTempDir(async (dir) => {
      const acpSid = 'sess-acp-coldstart'
      const acpPreexistingSid = 'sess-acp-preexisting'
      const nativeSid = 'sess-native-clean'

      // Authoritative host inspector simulating persisted session headers across server restarts
      const manager = new DshContextManager(dir, {
        async inspect(sessionId) {
          if (sessionId === acpSid || sessionId === acpPreexistingSid) {
            return { sessionId, agentPreset: 'acp-antigravity', isAcp: true }
          }
          return { sessionId, agentPreset: 'default', isAcp: false }
        },
      })
      const { routes, dispose } = mountHttpRoutes(manager,
      )

      // Pre-create workspace for acpPreexistingSid to verify ACP precedence over existing workspace
      manager.getStore(acpPreexistingSid)
      assert.equal(manager.hasWorkspace(acpPreexistingSid), true)

      // 1. Cold-start write request to ACP session WITHOUT any client hint must return 403 and NOT create a workspace
      const coldRes = await routes.get('/api/context-os.op')!.fetch(
        new Request('http://localhost/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: acpSid,
            op: { type: 'node.create', kind: 'note', title: 'x', text: 'y' },
          }),
        }),
      )
      assert.equal(coldRes.status, 403)
      assert.equal(manager.hasWorkspace(acpSid), false)

      // 2. All 6 write routes reject authoritative ACP session even with pre-existing workspace & no client hints
      const writeChecks: Array<[string, Record<string, unknown>]> = [
        ['/api/context-os.op', { sessionId: acpPreexistingSid, op: { type: 'node.create', kind: 'note', title: 'x', text: 'y' } }],
        ['/api/context-os.insert', { sessionId: acpPreexistingSid, kind: 'note', text: 'y' }],
        ['/api/context-os.branch', { sessionId: acpPreexistingSid, fromPlacementId: null, text: 'y' }],
        ['/api/context-os.run', { sessionId: acpPreexistingSid }],
        ['/api/context-os.undo', { sessionId: acpPreexistingSid }],
        ['/api/context-os.redo', { sessionId: acpPreexistingSid }],
      ]
      for (const [path, body] of writeChecks) {
        const res = await routes.get(path)!.fetch(
          new Request(`http://localhost${path}`, {
            method: 'POST',
            body: JSON.stringify(body),
          }),
        )
        assert.equal(res.status, 403, `${path} should return 403 for authoritative ACP session`)
      }

      // 3. Client hint `isAcp=1` on a native session must NOT poison subsequent normal requests for that native session
      const spoofedState = await routes.get('/api/context-os.state')!.fetch(
        new Request(`http://localhost/api/context-os.state?sessionId=${nativeSid}&isAcp=1`),
      )
      assert.equal(spoofedState.status, 200)
      const normalWrite = await routes.get('/api/context-os.op')!.fetch(
        new Request('http://localhost/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: nativeSid,
            op: { type: 'node.create', kind: 'note', title: 'ok', text: 'allowed' },
          }),
        }),
      )
      assert.equal(normalWrite.status, 200)

      // 4. Explicit readOnly flag on a native session must return 403
      const roRes = await routes.get('/api/context-os.op')!.fetch(
        new Request('http://localhost/api/context-os.op?readOnly=1', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: nativeSid,
            op: { type: 'node.create', kind: 'note', title: 'x', text: 'y' },
          }),
        }),
      )
      assert.equal(roRes.status, 403)

      // 5. Mutable context_* tools also reject authoritative ACP sessions
      const tools = createContextTools(manager)
      const editTool = tools.find((t) => t.name === 'context_edit')!
      await assert.rejects(
        () =>
          editTool.execute(
            { nodeId: 'n_any', text: 'nope' } as never,
            { agent: { session: { id: acpSid } } },
          ),
        /ACP/,
      )

      dispose()
    })
  })

  it('defaults pinned:true on all business user-node creation paths, applies defaults to first import, preserves clone/paste, and exposes HTTP removeRange/removeChild meta', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      const tools = new Map(createContextTools(manager).map((t) => [t.name, t]))

      const sid = 'sess-r2-8-pin'
      const u1 = { id: 'pin_u1', role: 'user' as const, content: [{ type: 'text', text: 'Human msg' }], source: { kind: 'user' } }
      const ctx1 = { id: 'pin_ctx1', role: 'user' as const, content: [{ type: 'text', text: 'Host ctx' }], source: { kind: 'time-context' } }
      manager.prepareStep({
        sessionId: sid,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        admittedMessages: [u1, ctx1],
        newUserMessages: [u1, ctx1],
      })
      const st1 = manager.getWorkspaceViewState(sid)
      assert.equal(st1.chain[1]?.kind, 'user')
      assert.equal(st1.chain[1]?.pinned, true)
      assert.equal(st1.chain[2]?.kind, 'context')
      assert.equal(st1.chain[2]?.pinned, false)

      // HTTP /insert defaults pinned:true for user, respects explicit pinned:false, keeps note unpinned
      const insertRoute = routes.get('/api/context-os.insert')!
      const insUser = (await (await insertRoute.fetch(new Request('http://localhost/api/context-os.insert', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, afterPlacementId: st1.chain[2]!.placementId, kind: 'user', text: 'Inserted user' }),
      }))).json()) as { nodeId: string }
      assert.equal(manager.getStore(sid).getGraph().nodes[insUser.nodeId]?.pinned, true)

      const insUserUnpinned = (await (await insertRoute.fetch(new Request('http://localhost/api/context-os.insert', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, afterPlacementId: st1.chain[2]!.placementId, kind: 'user', text: 'Explicit false', pinned: false }),
      }))).json()) as { nodeId: string }
      assert.equal(manager.getStore(sid).getGraph().nodes[insUserUnpinned.nodeId]?.pinned, false)

      // HTTP /branch defaults pinned:true for user, respects explicit pinned:false
      const branchRoute = routes.get('/api/context-os.branch')!
      const brUser = (await (await branchRoute.fetch(new Request('http://localhost/api/context-os.branch', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, fromPlacementId: 'p_system', kind: 'user', text: 'Branched user', moveCursor: false }),
      }))).json()) as { nodeId: string }
      assert.equal(manager.getStore(sid).getGraph().nodes[brUser.nodeId]?.pinned, true)

      const brUserFalse = (await (await branchRoute.fetch(new Request('http://localhost/api/context-os.branch', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, fromPlacementId: 'p_system', kind: 'user', text: 'Branched unpinned', pinned: false, moveCursor: false }),
      }))).json()) as { nodeId: string }
      assert.equal(manager.getStore(sid).getGraph().nodes[brUserFalse.nodeId]?.pinned, false)

      // context_branch tool defaults pinned:true for user, respects pinned:false
      const execCtx = { agent: { session: { id: sid } } }
      const toolBr = (await tools.get('context_branch')!.execute(
        { fromPlacementId: 'p_system', kind: 'user', title: 'Tool U', text: 'Tool user', moveCursor: false } as never,
        execCtx,
      )) as { data: { nodeId: string } }
      assert.equal(manager.getStore(sid).getGraph().nodes[toolBr.data.nodeId]?.pinned, true)

      // Paste preserves unpinned user node (does NOT force-pin back to true)
      const serializedUnpinned = manager.getStore(sid).serializeNode(insUserUnpinned.nodeId)
      const pastedPid = manager.getStore(sid).applyOp({
        type: 'placement.paste',
        afterPlacementId: st1.chain[2]!.placementId!,
        blocks: [serializedUnpinned],
      }).createdId!
      const pastedNodeId = manager.getStore(sid).getGraph().placements[pastedPid]!.nodeId
      assert.equal(Boolean(manager.getStore(sid).getGraph().nodes[pastedNodeId]?.pinned), false)

      // First import applies current defaults to previously untracked messages
      const sidSeed = 'sess-r2-8-seed'
      manager.prepareStep({
        sessionId: sidSeed,
        turn: 1,
        step: 1,
        renderedSystemPrompt: 'Sys',
        seedMessages: [{ id: 'su1', role: 'user', content: [{ type: 'text', text: 'Legacy user' }], source: { kind: 'user' } }],
        admittedMessages: [],
        newUserMessages: [],
      })
      assert.equal(manager.getWorkspaceViewState(sidSeed).chain[1]?.pinned, true)

      // HTTP /api/context-os.op returns removedCount & skippedPinnedCount when pin protection is enabled.
      manager.setDeleteSkipsPinned(true)
      const opRoute = routes.get('/api/context-os.op')!
      const curState = manager.getWorkspaceViewState(sid)
      const rangeIds = [curState.chain[1]!.placementId!, curState.chain[2]!.placementId!]
      const delRes = (await (await opRoute.fetch(new Request('http://localhost/api/context-os.op', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          op: { type: 'placement.removeRange', placementIds: rangeIds },
        }),
      }))).json()) as { ok: boolean; removedCount?: number; skippedPinnedCount?: number }
      assert.equal(delRes.ok, true)
      assert.equal(delRes.removedCount, 1)
      assert.equal(delRes.skippedPinnedCount, 1)

      dispose()
    })
  })

  it('/api/context-os.summarize handles block-merging, error/aborted/truncated/empty/incomplete streams, ALL_PINNED, and sanitized logging', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const logs: string[] = []
      const seenCalls: Array<{
        provider: string
        model: string
        maxTokens?: number
        sessionId?: string
      }> = []
      let currentChunks: LlmStreamChunk[] = []

      const { routes, dispose } = mountHttpRoutes(manager,
        {
          getAgent: (sid) => ({
            id: sid,
            status: 'idle',
            model: { current: () => ({ provider: 'deepseek', model: 'deepseek-reasoner', reasoningEffort: 'high' }) },
          }),
          async *streamLlm(opts) {
            seenCalls.push({
              provider: opts.provider,
              model: opts.model,
              maxTokens: opts.maxTokens,
              sessionId: opts.sessionId,
            })
            for (const ch of currentChunks) {
              yield ch
            }
          },
          logger: {
            info: (msg) => logs.push(`INFO: ${msg}`),
            warn: (msg) => logs.push(`WARN: ${msg}`),
            error: (msg) => logs.push(`ERROR: ${msg}`),
          },
        },
      )

      const sid = 'sess-p0-summarize'
      const store = manager.getStore(sid)
      const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'System prompt' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nSys })
      const nPinned = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Pinned Question',
        text: 'SECRET_USER_PROMPT_DO_NOT_LOG',
        pinned: true,
      }).createdId!
      const pPinned = store.applyOp({ type: 'placement.append', nodeId: nPinned }).createdId!
      const nTarget = store.applyOp({
        type: 'node.create',
        kind: 'assistant',
        title: 'Verbose Answer',
        text: 'Detailed investigation log to summarize.',
      }).createdId!
      const pTarget = store.applyOp({ type: 'placement.append', nodeId: nTarget }).createdId!
      // Create an off-chain sibling placement to verify active-chain validation
      const nOffChain = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Off', text: 'off' }).createdId!
      const pOffChain = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pPinned,
        nodeId: nOffChain,
        moveCursor: false,
      }).createdId!

      const callSummarize = async (placementIds: string[]) => {
        const route = routes.get('/api/context-os.summarize')!
        const res = await route.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({ sessionId: sid, placementIds }),
          }),
        )
        return { status: res.status, json: (await res.json()) as Record<string, unknown> }
      }

      // 1. All pinned -> Phase 4 allows summarizing pinned-only selections (single unified summary)
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: 钉住摘要\n\n概览已钉住的问题主题。' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const allPinned = await callSummarize([pPinned])
      assert.equal(allPinned.status, 200)
      assert.equal(allPinned.json['ok'], true)
      assert.equal(allPinned.json['pinnedCount'], 1)
      assert.equal(allPinned.json['skippedPinnedCount'], 1)
      assert.equal(allPinned.json['segmentCount'], 1)
      assert.equal(allPinned.json['suggestedTitle'], '钉住摘要')

      // Off-chain placement -> 409 conflict
      const offChain = await callSummarize([pOffChain])
      assert.equal(offChain.status, 409)
      assert.equal(offChain.json['ok'], false)

      // 2. Normal Chinese generation with reasoning + text-delta + block-end (MUST NOT duplicate text!)
      currentChunks = [
        { type: 'block-start', index: 0, blockType: 'reasoning' },
        { type: 'reasoning-delta', index: 0, text: 'PRIVATE_REASONING_NEVER_LOG' },
        { type: 'block-end', index: 0, block: { type: 'reasoning', text: 'PRIVATE_REASONING_NEVER_LOG' } },
        { type: 'block-start', index: 1, blockType: 'text' },
        { type: 'text-delta', index: 1, text: 'TITLE: 排查结论\n\n' },
        { type: 'text-delta', index: 1, text: '已完成根因定位与修复。SECRET_SUMMARY_BODY' },
        {
          type: 'block-end',
          index: 1,
          block: { type: 'text', text: 'TITLE: 排查结论\n\n已完成根因定位与修复。SECRET_SUMMARY_BODY' },
        },
        { type: 'usage', usage: { inputTokens: 120, outputTokens: 45, reasoningTokens: 20 } },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const okZh = await callSummarize([pTarget])
      assert.equal(okZh.status, 200)
      assert.equal(okZh.json['ok'], true)
      assert.equal(okZh.json['suggestedTitle'], '排查结论')
      assert.equal(okZh.json['summaryText'], '已完成根因定位与修复。SECRET_SUMMARY_BODY')
      // Verify no hardcoded maxTokens cap is sent and a distinct isolated session is used
      assert.equal(seenCalls[0]?.maxTokens, undefined)
      assert.match(seenCalls[0]?.sessionId ?? '', /^context-ask-/)

      // 3. Normal English generation via end_turn
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: Root Cause\n\nFixed stream collector.' },
        { type: 'finish', reason: { kind: 'end_turn' } },
      ]
      const okEn = await callSummarize([pTarget])
      assert.equal(okEn.status, 200)
      assert.equal(okEn.json['ok'], true)
      assert.equal(okEn.json['suggestedTitle'], 'Root Cause')
      assert.equal(okEn.json['summaryText'], 'Fixed stream collector.')

      // 4. block-end-only adapter (no text-delta emitted) -> supplements from block-end.block.text
      currentChunks = [
        { type: 'block-start', index: 0, blockType: 'text' },
        { type: 'block-end', index: 0, block: { type: 'text', text: 'TITLE: Block End Only\n\nRecovered cleanly.' } },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const blockEndOnly = await callSummarize([pTarget])
      assert.equal(blockEndOnly.status, 200)
      assert.equal(blockEndOnly.json['ok'], true)
      assert.equal(blockEndOnly.json['suggestedTitle'], 'Block End Only')
      assert.equal(blockEndOnly.json['summaryText'], 'Recovered cleanly.')

      // 5. Whitespace-only output with normal stop -> 422 EMPTY_OUTPUT
      currentChunks = [
        { type: 'text-delta', index: 0, text: '   \n\t  ' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const emptyOut = await callSummarize([pTarget])
      assert.equal(emptyOut.status, 422)
      assert.equal(emptyOut.json['ok'], false)
      assert.equal(emptyOut.json['code'], 'EMPTY_OUTPUT')
      assert.equal((emptyOut.json['diagnostics'] as Record<string, unknown>)['finishReason'], 'stop')

      // 6. Reasoning-only + length (and max-tokens) -> 422 LLM_TRUNCATED with reasoning budget diagnosis
      currentChunks = [
        { type: 'reasoning-delta', index: 0, text: 'thinking...' },
        { type: 'reasoning-delta', index: 0, text: 'still thinking...' },
        { type: 'usage', usage: { inputTokens: 200, outputTokens: 4096, reasoningTokens: 4096 } },
        { type: 'finish', reason: { kind: 'length' } },
      ]
      const truncLen = await callSummarize([pTarget])
      assert.equal(truncLen.status, 422)
      assert.equal(truncLen.json['ok'], false)
      assert.equal(truncLen.json['code'], 'LLM_TRUNCATED')
      assert.match(String(truncLen.json['error']), /思考/)
      assert.deepEqual(truncLen.json['diagnostics'], {
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        reasoningEffort: 'high',
        finishReason: 'length',
        textChars: 0,
        reasoningChunks: 2,
        usage: { inputTokens: 200, outputTokens: 4096, reasoningTokens: 4096 },
      })

      currentChunks = [
        { type: 'reasoning-delta', index: 0, text: 'thinking...' },
        { type: 'finish', reason: { kind: 'max-tokens' } },
      ]
      const truncMaxTokens = await callSummarize([pTarget])
      assert.equal(truncMaxTokens.status, 422)
      assert.equal(truncMaxTokens.json['code'], 'LLM_TRUNCATED')

      // 7. finish(error) -> 502 LLM_ERROR including failure message
      currentChunks = [
        { type: 'finish', reason: { kind: 'error', failure: { message: 'HTTP 429 rate limit exceeded', code: 'RATE_LIMIT' } } },
      ]
      const errFinish = await callSummarize([pTarget])
      assert.equal(errFinish.status, 502)
      assert.equal(errFinish.json['ok'], false)
      assert.equal(errFinish.json['code'], 'LLM_ERROR')
      assert.match(String(errFinish.json['error']), /HTTP 429 rate limit exceeded/)

      // 8. finish(aborted) -> 422 LLM_ABORTED
      currentChunks = [
        { type: 'finish', reason: { kind: 'aborted', failure: { message: 'Request aborted', code: 'ABORTED' } } },
      ]
      const abortedFinish = await callSummarize([pTarget])
      assert.equal(abortedFinish.status, 422)
      assert.equal(abortedFinish.json['ok'], false)
      assert.equal(abortedFinish.json['code'], 'LLM_ABORTED')

      // 9. Partial text followed by finish(error) -> MUST NOT succeed!
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: Half Done\n\nPartial text before crash' },
        { type: 'finish', reason: { kind: 'error', failure: { message: 'Upstream socket reset', code: 'NETWORK' } } },
      ]
      const partialErr = await callSummarize([pTarget])
      assert.equal(partialErr.status, 502)
      assert.equal(partialErr.json['ok'], false)
      assert.equal(partialErr.json['code'], 'LLM_ERROR')
      assert.ok(((partialErr.json['diagnostics'] as Record<string, unknown>)['textChars'] as number) > 0)

      // 10. Missing finish chunk -> 502 STREAM_INCOMPLETE even if text arrived
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: Cut Off\n\nNever got finish chunk' },
      ]
      const incomplete = await callSummarize([pTarget])
      assert.equal(incomplete.status, 502)
      assert.equal(incomplete.json['ok'], false)
      assert.equal(incomplete.json['code'], 'STREAM_INCOMPLETE')
      assert.equal((incomplete.json['diagnostics'] as Record<string, unknown>)['finishReason'], null)

      // 11. Sanitized logging: logs exist, include route/finish, and NEVER leak user prompt, summary text, or reasoning
      assert.ok(logs.length >= 9)
      const allLogs = logs.join('\n')
      assert.match(allLogs, /route=deepseek\/deepseek-reasoner/)
      assert.match(allLogs, /reasoningEffort=high/)
      assert.ok(!allLogs.includes('SECRET_USER_PROMPT_DO_NOT_LOG'))
      assert.ok(!allLogs.includes('SECRET_SUMMARY_BODY'))
      assert.ok(!allLogs.includes('PRIVATE_REASONING_NEVER_LOG'))

      dispose()
    })
  })

  it('summarize title-only 422, conflicting finish lock, throw diagnostics, cold-start reasoningEffort cache, NO_MODEL_AVAILABLE, ACP exclusion, usage allowlist, and insert containerPath', async () => {
    await withTempDir(async (dir) => {
      const acpSid = 'sess-acp-blocked'
      const manager = new DshContextManager(dir, {
        async inspect(sessionId) {
          if (sessionId === acpSid) {
            return { sessionId, isAcp: true, agentPreset: 'claude-code-acp' }
          }
          return undefined
        },
      })
      const logs: string[] = []
      let streamMode: 'chunks' | 'throwAfterPartial' = 'chunks'
      let currentChunks: LlmStreamChunk[] = []
      let liveModel: { provider: string; model: string; reasoningEffort?: string } | undefined = {
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        reasoningEffort: 'high',
      }
      let llmCalls = 0
      const seenReasoningEfforts: Array<string | undefined> = []

      const { routes, dispose } = mountHttpRoutes(manager,
        {
          getAgent: (sid) =>
            liveModel
              ? {
                  id: sid,
                  status: 'idle',
                  model: { current: () => liveModel },
                }
              : undefined,
          inspectSession: async (sessionId) =>
            sessionId === acpSid ? { sessionId, isAcp: true, agentPreset: 'claude-code-acp' } : undefined,
          async *streamLlm(opts) {
            llmCalls += 1
            seenReasoningEfforts.push(opts.reasoningEffort)
            if (streamMode === 'throwAfterPartial') {
              yield { type: 'reasoning-delta', index: 0, text: 'thinking' }
              yield { type: 'text-delta', index: 1, text: 'partial body before socket drop' }
              yield {
                type: 'usage',
                usage: { inputTokens: 15, outputTokens: 8, secretNote: 'SHOULD_BE_STRIPPED' },
              }
              throw new Error('Upstream stream aborted mid-flight')
            }
            for (const ch of currentChunks) {
              yield ch
            }
          },
          logger: {
            info: (msg) => logs.push(`INFO: ${msg}`),
            warn: (msg) => logs.push(`WARN: ${msg}`),
            error: (msg) => logs.push(`ERROR: ${msg}`),
          },
        },
      )

      const summarizeRoute = routes.get('/api/context-os.summarize')!
      const insertRoute = routes.get('/api/context-os.insert')!

      // --- P2 #10: ACP session rejected BEFORE workspace creation or LLM call ---
      const acpRes = await summarizeRoute.fetch(
        new Request('http://localhost/api/context-os.summarize', {
          method: 'POST',
          body: JSON.stringify({ sessionId: acpSid, placementIds: ['p_nonexistent'] }),
        }),
      )
      assert.equal(acpRes.status, 403)
      assert.equal(manager.hasWorkspace(acpSid), false)
      assert.equal(llmCalls, 0)

      // Prepare normal session with 2 foldable segments separated by a pinned node
      const sid = 'sess-r3-audit-http'
      const store = manager.getStore(sid)
      const n1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'seg1 content' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const nPin = store.applyOp({ type: 'node.create', kind: 'user', title: 'Pin', text: 'pinned', pinned: true }).createdId!
      const pPin = store.applyOp({ type: 'placement.append', nodeId: nPin }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A2', text: 'seg2 content' }).createdId!
      const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!

      const callSum = async (placementIds: string[]) => {
        const res = await summarizeRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({ sessionId: sid, placementIds }),
          }),
        )
        return { status: res.status, json: (await res.json()) as Record<string, unknown> }
      }

      // --- P1 #7: Title-only / empty-segment outputs MUST return 422 EMPTY_OUTPUT, plain text still returns 200 ---
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: Only title\n' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const titleOnly = await callSum([p1])
      assert.equal(titleOnly.status, 422)
      assert.equal(titleOnly.json['ok'], false)
      assert.equal(titleOnly.json['code'], 'EMPTY_OUTPUT')

      // Empty segment marker output without any body -> 422 EMPTY_OUTPUT
      currentChunks = [
        { type: 'text-delta', index: 0, text: '===SEGMENT 1===\nTITLE: S1 Only\n' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const segMissingBody = await callSum([p1, pPin, p2])
      assert.equal(segMissingBody.status, 422)
      assert.equal(segMissingBody.json['code'], 'EMPTY_OUTPUT')

      currentChunks = [
        { type: 'text-delta', index: 0, text: 'Plain text summary without TITLE header.' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const plainOk = await callSum([p1])
      assert.equal(plainOk.status, 200)
      assert.equal(plainOk.json['ok'], true)
      assert.equal(plainOk.json['summaryText'], 'Plain text summary without TITLE header.')

      // --- P2 #8: Conflicting finish (error -> stop) stays locked as failure; mid-stream throw preserves diagnostics ---
      const directCollected = await collectLlmTextStream(
        (async function* () {
          yield { type: 'text-delta', index: 0, text: 'partial' }
          yield { type: 'finish', reason: { kind: 'error', failure: { message: 'boom' } } }
          yield { type: 'finish', reason: { kind: 'stop' } }
        })(),
      )
      assert.equal(directCollected.finishReason?.kind, 'error')

      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: T\n\npartial' },
        { type: 'finish', reason: { kind: 'error', failure: { message: 'upstream fail' } } },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      const conflictErr = await callSum([p1])
      assert.equal(conflictErr.status, 502)
      assert.equal(conflictErr.json['code'], 'LLM_ERROR')

      // --- P2 #8 + #11: Mid-stream throw preserves textChars/reasoningChunks AND usage allowlist strips extra fields ---
      streamMode = 'throwAfterPartial'
      const thrownRes = await callSum([p1])
      assert.equal(thrownRes.status, 502)
      assert.equal(thrownRes.json['code'], 'LLM_ERROR')
      const thrownDiag = thrownRes.json['diagnostics'] as Record<string, unknown>
      assert.equal(thrownDiag['textChars'], 'partial body before socket drop'.length)
      assert.equal(thrownDiag['reasoningChunks'], 1)
      assert.deepEqual(thrownDiag['usage'], { inputTokens: 15, outputTokens: 8 })
      assert.ok(!logs.join('\n').includes('SHOULD_BE_STRIPPED'))
      streamMode = 'chunks'

      // --- P2 #9: Cold-start getLastModelSelection caches full selection (including reasoningEffort) & NO_MODEL_AVAILABLE ---
      liveModel = undefined
      const noModelRes = await callSum([p1])
      assert.equal(noModelRes.status, 400)
      assert.equal(noModelRes.json['ok'], false)
      assert.equal(noModelRes.json['code'], 'NO_MODEL_AVAILABLE')

      // Record a RunTrace with reasoningEffort and verify cold-start manager caches it across repeated calls
      manager.getTraceStore(sid).record({
        runId: 'run-cold-1',
        sessionId: sid,
        startedAt: 1,
        finishedAt: 2,
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        reasoningEffort: 'medium',
        request: { messages: [], prefixHashes: [], toolNames: [] },
        response: { finishReason: 'stop', assistantText: 'hi' },
        producedNodeIds: [],
      })
      const coldManager = new DshContextManager(dir)
      assert.deepEqual(coldManager.getLastModelSelection(sid), {
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        reasoningEffort: 'medium',
      })
      assert.deepEqual(coldManager.getLastModelSelection(sid), {
        provider: 'deepseek',
        model: 'deepseek-reasoner',
        reasoningEffort: 'medium',
      })

      // Also verify via HTTP summarize repeated calls preserve reasoningEffort from trace cache
      currentChunks = [
        { type: 'text-delta', index: 0, text: 'TITLE: Cold\n\nRecovered body' },
        { type: 'finish', reason: { kind: 'stop' } },
      ]
      seenReasoningEfforts.length = 0
      assert.equal((await callSum([p1])).status, 200)
      assert.equal((await callSum([p1])).status, 200)
      assert.deepEqual(seenReasoningEfforts, ['medium', 'medium'])

      // --- P1 #1: POST /api/context-os.insert with containerPath targets exact occurrence in [G, G] ---
      const nLeaf = store.applyOp({ type: 'node.create', kind: 'note', title: 'Leaf', text: 'leaf' }).createdId!
      const nDupG = store.applyOp({ type: 'node.create', kind: 'container', title: 'DupG', children: [nLeaf] }).createdId!
      const nDupRoot = store.applyOp({ type: 'node.create', kind: 'container', title: 'DupRoot', children: [nDupG, nDupG] }).createdId!
      const pDupRoot = store.applyOp({ type: 'placement.append', nodeId: nDupRoot }).createdId!

      // Ambiguous insert without containerPath returns 409 conflict
      const ambigInsert = await insertRoute.fetch(
        new Request('http://localhost/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            ownerPlacementId: pDupRoot,
            targetContainerId: nDupG,
            targetIndex: 1,
            kind: 'note',
            text: 'ambig',
          }),
        }),
      )
      assert.equal(ambigInsert.status, 409)

      // Exact insert with containerPath modifies ONLY the second occurrence
      const exactInsert = await insertRoute.fetch(
        new Request('http://localhost/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            ownerPlacementId: pDupRoot,
            targetContainerId: nDupG,
            containerPath: [{ index: 1, expectedNodeId: nDupG }],
            targetIndex: 1,
            kind: 'note',
            text: 'inserted-in-second',
          }),
        }),
      )
      assert.equal(exactInsert.status, 200)
      const gAfterInsert = store.getGraph()
      assert.equal(gAfterInsert.nodes[nDupRoot]!.children![0], nDupG)
      assert.deepEqual(gAfterInsert.nodes[nDupG]!.children, [nLeaf])
      const secondGId = gAfterInsert.nodes[nDupRoot]!.children![1]!
      assert.notEqual(secondGId, nDupG)
      assert.equal(gAfterInsert.nodes[secondGId]!.children!.length, 2)

      dispose()
    })
  })

  it('exposes sorted /api/context-os.tools, safe /api/context-os.readFile, context/file-ref insert defaults, and group.commitDraft messageRole propagation', async () => {
    await withTempDir(async (dir) => {
      const wsRoot = join(dir, 'workspaces')
      const projectDir = join(dir, 'project')
      const outsideDir = join(dir, 'outside')
      mkdirSync(projectDir, { recursive: true })
      mkdirSync(outsideDir, { recursive: true })

      const targetFile = join(projectDir, 'AGENTS.md')
      const outsideFile = join(outsideDir, 'secret.txt')
      const hugeFile = join(projectDir, 'huge.txt')
      writeFileSync(targetFile, 'Hello Snapshot v1', 'utf8')
      writeFileSync(outsideFile, 'TOP SECRET', 'utf8')
      writeFileSync(hugeFile, 'A'.repeat(512 * 1024 + 16), 'utf8')

      const sid = 'sess-u12-backend'
      const manager = new DshContextManager(wsRoot, {
        inspectSync: (id) => (id === sid ? { sessionId: id, cwd: projectDir } : undefined),
      })

      const seenToolSessions: Array<string | undefined> = []
      const { routes, dispose } = mountHttpRoutes(manager,
        {
          listToolSchemas(sessionId) {
            seenToolSessions.push(sessionId)
            return [
              {
                name: 'write',
                description: 'Write file',
                parameters: { type: 'object', properties: { path: { type: 'string' } } },
                // Extra host fields should be stripped by the route sanitizer
                ...({ extraInternal: 'should-not-leak' } as Record<string, unknown>),
              },
              {
                name: 'bash',
                description: 'Run shell command',
                parameters: { type: 'object', properties: { cmd: { type: 'string' } }, required: ['cmd'] },
              },
            ]
          },
        },
      )

      const callRoute = async (path: string, init?: RequestInit) => {
        const url = new URL(`http://localhost${path}`)
        const route = routes.get(url.pathname)
        assert.ok(route, `route ${url.pathname} should be registered`)
        const res = await route.fetch(new Request(url, init))
        return { status: res.status, json: (await res.json()) as Record<string, unknown> }
      }

      // 1. GET /api/context-os.tools returns sorted, sanitized tool schemas
      const toolsRes = await callRoute(`/api/context-os.tools?sessionId=${sid}`)
      assert.equal(toolsRes.status, 200)
      assert.equal(toolsRes.json['ok'], true)
      assert.deepEqual(seenToolSessions, [sid])
      const tools = toolsRes.json['tools'] as Array<Record<string, unknown>>
      assert.deepEqual(
        tools.map((t) => t['name']),
        ['bash', 'write'],
      )
      assert.equal('extraInternal' in tools[1]!, false)
      assert.equal(tools[0]?.['description'], 'Run shell command')

      // 2. POST /api/context-os.readFile works via hostInspector cwd even before workspace exists, and enforces boundaries
      assert.equal(manager.hasWorkspace(sid), false)
      const readOk = await callRoute('/api/context-os.readFile', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, path: 'AGENTS.md' }),
      })
      assert.equal(readOk.status, 200)
      assert.equal(readOk.json['ok'], true)
      assert.equal(readOk.json['path'], 'AGENTS.md')
      assert.equal(readOk.json['content'], 'Hello Snapshot v1')
      assert.equal(readOk.json['bytes'], Buffer.byteLength('Hello Snapshot v1', 'utf8'))

      const readEmpty = await callRoute('/api/context-os.readFile', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, path: '   ' }),
      })
      assert.equal(readEmpty.status, 400)
      assert.equal(readEmpty.json['ok'], false)

      const readTraversal = await callRoute('/api/context-os.readFile', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, path: '../outside/secret.txt' }),
      })
      assert.equal(readTraversal.status, 403)
      assert.equal(readTraversal.json['ok'], false)

      const readMissing = await callRoute('/api/context-os.readFile', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, path: 'does-not-exist.md' }),
      })
      assert.equal(readMissing.status, 404)
      assert.equal(readMissing.json['ok'], false)

      const readTooLarge = await callRoute('/api/context-os.readFile', {
        method: 'POST',
        body: JSON.stringify({ sessionId: sid, path: 'huge.txt' }),
      })
      assert.equal(readTooLarge.status, 413)
      assert.equal(readTooLarge.json['ok'], false)

      // 3. POST /api/context-os.insert for context (developer role) & file-ref (default snapshot + initial text)
      const ctxInsert = await callRoute('/api/context-os.insert', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          afterPlacementId: null,
          kind: 'context',
          title: 'Dev Context',
          text: 'Developer instruction',
          messageRole: 'developer',
          messageSource: { kind: 'manual-context' },
        }),
      })
      assert.equal(ctxInsert.status, 200)
      const ctxNodeId = ctxInsert.json['nodeId'] as string
      const ctxPlacementId = ctxInsert.json['placementId'] as string

      const fileInsert = await callRoute('/api/context-os.insert', {
        method: 'POST',
        body: JSON.stringify({
          sessionId: sid,
          afterPlacementId: ctxPlacementId,
          kind: 'file-ref',
          title: 'AGENTS',
          fileRef: { path: 'AGENTS.md' },
          text: 'Hello Snapshot v1',
        }),
      })
      assert.equal(fileInsert.status, 200)
      const fileNodeId = fileInsert.json['nodeId'] as string
      const filePlacementId = fileInsert.json['placementId'] as string

      const store = manager.getStore(sid)
      const graphAfterInsert = store.getGraph()
      assert.equal(graphAfterInsert.nodes[ctxNodeId]?.messageRole, 'developer')
      assert.deepEqual(graphAfterInsert.nodes[ctxNodeId]?.messageSource, { kind: 'manual-context' })
      assert.deepEqual(graphAfterInsert.nodes[fileNodeId]?.fileRef, { path: 'AGENTS.md', mode: 'snapshot' })
      assert.equal(store.getNodeBody(fileNodeId)?.text, 'Hello Snapshot v1')

      // 4. Group both placements and verify group.commitDraft preserves and updates messageRole across materialization
      const groupPlacementId = store.applyOp({
        type: 'group.create',
        placementIds: [ctxPlacementId, filePlacementId],
        title: 'Context Pack',
      }).createdId!
      const groupNodeId = store.getGraph().placements[groupPlacementId]!.nodeId

      // Preserve existing developer role when draft omits messageRole, and add a new user-role context child
      store.applyOp({
        type: 'group.commitDraft',
        placementId: groupPlacementId,
        mode: 'save',
        draft: {
          nodeId: groupNodeId,
          kind: 'container',
          title: 'Context Pack',
          children: [
            {
              nodeId: ctxNodeId,
              kind: 'context',
              title: 'Dev Context',
              text: 'Developer instruction v2',
            },
            {
              nodeId: fileNodeId,
              kind: 'file-ref',
              title: 'AGENTS',
              fileRef: { path: 'AGENTS.md', mode: 'snapshot' },
              text: 'Hello Snapshot v1',
            },
            {
              kind: 'context',
              title: 'New Dev Child',
              text: 'Brand new developer note',
              messageRole: 'developer',
            },
          ],
        },
      })
      let mat = store.materialize()
      assert.equal(store.getGraph().nodes[ctxNodeId]?.messageRole, 'developer')
      assert.equal(mat.messages[0]?.role, 'developer')
      assert.equal(mat.messages[2]?.role, 'developer')

      // Explicitly switch ctxNodeId from developer -> user via group.commitDraft
      const newChildId = store.getGraph().nodes[groupNodeId]!.children![2]!
      store.applyOp({
        type: 'group.commitDraft',
        placementId: groupPlacementId,
        mode: 'save',
        draft: {
          nodeId: groupNodeId,
          kind: 'container',
          title: 'Context Pack',
          children: [
            {
              nodeId: ctxNodeId,
              kind: 'context',
              title: 'Dev Context',
              text: 'Now user role',
              messageRole: 'user',
            },
            {
              nodeId: fileNodeId,
              kind: 'file-ref',
              title: 'AGENTS',
              fileRef: { path: 'AGENTS.md', mode: 'snapshot' },
              text: 'Hello Snapshot v1',
            },
            {
              nodeId: newChildId,
              kind: 'context',
              title: 'New Dev Child',
              text: 'Brand new developer note',
              messageRole: 'developer',
            },
          ],
        },
      })
      mat = store.materialize()
      assert.equal(store.getGraph().nodes[ctxNodeId]?.messageRole, 'user')
      assert.equal(mat.messages[0]?.role, 'user')
      assert.equal(mat.messages[2]?.role, 'developer')

      dispose()
    })
  })

  it('HTTP /api/context-os.state, /api/context-os.node, and /api/context-os.insert support stepId, reasoning, and tool-pair', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const sid = 'sess-a1-http'
        const callRoute = async (path: string, init?: RequestInit) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)
          assert.ok(route, `route ${url.pathname} should exist`)
          const res = await route.fetch(new Request(url, init))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        // Insert a reasoning node via POST /api/context-os.insert
        const insReasoning = await callRoute('/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            afterPlacementId: null,
            kind: 'reasoning',
            stepId: 'step_manual_1',
            text: 'Manual reasoning block',
          }),
        })
        assert.equal(insReasoning.status, 200)
        assert.equal(insReasoning.json['ok'], true)
        const reasoningPlacementId = insReasoning.json['placementId'] as string

        // Insert a default tool-pair (no toolPair body passed -> default read call/result with matching callId)
        const insDefaultPair = await callRoute('/api/context-os.insert', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            afterPlacementId: reasoningPlacementId,
            kind: 'tool-pair',
            stepId: 'step_manual_1',
          }),
        })
        assert.equal(insDefaultPair.status, 200)
        assert.equal(insDefaultPair.json['ok'], true)
        const defaultPairNodeId = insDefaultPair.json['nodeId'] as string

        // GET /api/context-os.state surfaces stepId and body.toolPair with estimatedTokens
        const stateRes = await callRoute(`/api/context-os.state?sessionId=${sid}`)
        assert.equal(stateRes.status, 200)
        const chain = stateRes.json['chain'] as Array<{
          nodeId: string
          kind: string
          title: string
          stepId?: string
          body: {
            text?: string
            toolPair?: {
              call: { callId: string; name: string; arguments: string }
              result: { callId: string; name: string; content: string; estimatedTokens: number }
            }
          }
        }>
        assert.deepEqual(chain.map((c) => c.kind), ['reasoning', 'tool-pair'])
        assert.equal(chain[0]!.stepId, 'step_manual_1')
        assert.equal(chain[0]!.title, '思考')
        assert.equal(chain[0]!.body.text, 'Manual reasoning block')
        assert.equal(chain[1]!.stepId, 'step_manual_1')
        assert.equal(chain[1]!.body.toolPair?.call.name, 'read')
        assert.equal(chain[1]!.body.toolPair?.call.arguments, '{}')
        assert.equal(
          chain[1]!.body.toolPair?.call.callId,
          chain[1]!.body.toolPair?.result.callId,
        )
        assert.equal(typeof chain[1]!.body.toolPair?.result.estimatedTokens, 'number')

        // GET /api/context-os.node also returns formatted body.toolPair
        const nodeRes = await callRoute(`/api/context-os.node?sessionId=${sid}&nodeId=${defaultPairNodeId}`)
        assert.equal(nodeRes.status, 200)
        const nodeBody = nodeRes.json['body'] as { toolPair?: { call: { name: string } } }
        assert.equal(nodeBody.toolPair?.call.name, 'read')
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('HTTP /api/context-os.search rejects invalid limit/kinds with 400 and buildWorkspaceGlobalTree uses short-lived connections', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const sid1 = 'sess-http-val-1'
        const sid2 = 'sess-http-val-2'
        manager.getStore(sid1).applyOps([
          { type: 'node.create', id: 'n_u1', kind: 'user', title: 'User 1', text: 'searchable payload alpha' },
          { type: 'placement.append', id: 'p_u1', nodeId: 'n_u1' },
        ])
        manager.getStore(sid2).applyOps([
          { type: 'node.create', id: 'n_u2', kind: 'user', title: 'User 2', text: 'searchable payload beta' },
          { type: 'placement.append', id: 'p_u2', nodeId: 'n_u2' },
        ])

        const callRoute = async (path: string) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)!
          const res = await route.fetch(new Request(url))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        // Strict limit validation
        for (const badLimit of ['10abc', '-5', '1.5', '0', '999', '1e2']) {
          const res = await callRoute(`/api/context-os.search?sessionId=${sid1}&q=payload&limit=${encodeURIComponent(badLimit)}`)
          assert.equal(res.status, 400, `expected 400 for limit=${badLimit}`)
        }
        // Strict kinds validation
        for (const badKinds of ['bogus', 'user,bogus', 'user,', ',assistant']) {
          const res = await callRoute(`/api/context-os.search?sessionId=${sid1}&q=payload&kinds=${encodeURIComponent(badKinds)}`)
          assert.equal(res.status, 400, `expected 400 for kinds=${badKinds}`)
        }
        // Valid query passes
        const okRes = await callRoute(`/api/context-os.search?sessionId=${sid1}&q=payload&kinds=user,tool-pair&limit=20`)
        assert.equal(okRes.status, 200)
        assert.equal(okRes.json['total'], 1)

        // Fresh manager calling buildWorkspaceGlobalTree must NOT cache uncached stores permanently
        manager.close()
        const freshManager = new DshContextManager(dir)
        try {
          const tree = freshManager.buildWorkspaceGlobalTree({ activeSessionId: sid1 })
          assert.equal(tree.ok, true)
          assert.equal(tree.sessions.length, 2)
          assert.ok(tree.sessions.every((s) => s.tree && s.tree.placements.length === 1))
          const cachedStores = (freshManager as unknown as { stores: Map<string, unknown> }).stores
          assert.equal(cachedStores.size, 0, 'buildWorkspaceGlobalTree must close ephemeral stores instead of caching them')
        } finally {
          freshManager.close()
        }
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('HTTP compression rejects a middle fork, then exposes the isolated group, frozen slots, and retained children', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const sid = 'sess-p4-fold-view'
        const store = manager.getStore(sid)
        const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'System prompt' }).createdId!
        const pSys = store.applyOp({ type: 'placement.append', nodeId: nSys }).createdId!
        const nU1 = store.applyOp({
          type: 'node.create',
          kind: 'user',
          title: 'Pinned Question',
          text: 'Must keep this constraint verbatim',
          pinned: true,
        }).createdId!
        const pU1 = store.applyOp({ type: 'placement.append', nodeId: nU1 }).createdId!
        const nA1 = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Fork Point Answer',
          text: 'Initial analysis before branch',
        }).createdId!
        const pA1 = store.applyOp({ type: 'placement.append', nodeId: nA1 }).createdId!
        const nU2 = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Verbose Followup',
          text: 'Long intermediate investigation',
        }).createdId!
        const pU2 = store.applyOp({ type: 'placement.append', nodeId: nU2 }).createdId!
        const nTail = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Final Tail',
          text: 'Current active conclusion',
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nTail })

        // Create external sibling branch off pA1
        const nAlt = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Side Branch Alt',
          text: 'Alternative exploration path',
        }).createdId!
        const pAlt = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: pA1,
          nodeId: nAlt,
          label: 'alt-path',
          moveCursor: false,
        }).createdId!

        const callRoute = async (path: string, init?: RequestInit) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)!
          const res = await route.fetch(new Request(url, init))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        const op = {
          type: 'group.compress', placementIds: [pU1, pA1, pU2],
          summaryTitle: 'Group Summary', summaryText: 'Distilled decision without repeating raw logs.',
        }
        const apply = (operation: object) => callRoute('/api/context-os.op', {
          method: 'POST', body: JSON.stringify({ sessionId: sid, op: operation }),
        })
        const uncompressed = store.getGraph()
        const denied = await apply(op)
        assert.equal(denied.status, 409)
        assert.match(String(denied.json['error']), /middle/)
        assert.equal((await apply({ ...op, crossBranchStrategy: 'forceCompress' })).status, 409)
        assert.deepEqual(store.getGraph(), uncompressed)

        const compressed = await apply({ ...op, crossBranchStrategy: 'branchAndCompress' })
        assert.equal(compressed.status, 200)
        assert.equal(compressed.json['ok'], true)
        const meta = compressed.json['meta'] as { groupPlacementId: string; frozenCount: number }
        assert.equal(meta.frozenCount, 2)
        const state = await callRoute(`/api/context-os.state?sessionId=${sid}`)
        assert.equal(state.status, 200)
        type WorkspaceState = ReturnType<DshContextManager['getWorkspaceViewState']>
        const chain = state.json['chain'] as WorkspaceState['chain']
        assert.deepEqual(chain.map((item) => item.title), ['Sys', 'Group Summary', 'Final Tail'])
        assert.equal(chain[0]?.placementId, pSys)
        const group = chain[1]!
        assert.equal(group.placementId, meta.groupPlacementId)
        assert.equal(group.kind, 'container')
        assert.match(group.slotId!, /^c\d+$/)
        assert.ok(group.estimatedTokens > 0)
        assert.ok(group.frozenTokens! > 0)
        assert.ok(group.compression)
        assert.deepEqual(group.children?.filter((item) => group.compression!.frozenSlotIds.includes(item.slotId!)).map((item) => item.title),
          ['Fork Point Answer', 'Verbose Followup'])
        const summary = group.children?.find((item) => item.slotId === group.compression!.summarySlotId)
        assert.equal(summary?.effectiveText, op.summaryText)
        const pinned = group.children?.find((item) => item.nodeId === nU1)
        assert.equal(pinned?.pinned, true)
        assert.equal(pinned?.effectiveText, 'Must keep this constraint verbatim')

        const map = manager.inspectContextMap(sid)
        assert.match(map.text, /Group Summary/)
        assert.match(map.text, /frozen:2/)
        assert.match(map.text, /Pinned Question/)
        assert.doesNotMatch(map.text, /Fork Point Answer|Verbose Followup/)
        const frozen = group.children!.find((item) => item.title === 'Fork Point Answer')!
        const beforeEdit = store.getGraph()
        assert.equal((await apply({ type: 'node.edit', nodeId: frozen.nodeId, text: 'Attempted edit', global: true })).status, 409)
        assert.deepEqual(store.getGraph(), beforeEdit)

        const switched = await apply({ type: 'cursor.set', cursor: { kind: 'placement', placementId: pAlt } })
        assert.equal(switched.status, 200)
        const alternative = (switched.json['state'] as WorkspaceState).chain
        assert.deepEqual(alternative.map((item) => item.placementId), [pSys, pU1, pA1, pAlt])
        assert.equal(alternative[2]?.effectiveText, 'Initial analysis before branch')
        assert.equal(store.getGraph().placements[pAlt]?.label, 'alt-path')
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('frozen history tools paginate in physical order, reject deletion, and restore all originals through HTTP and tools', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const sid = 'sess-p4-peek-unfold'
        const store = manager.getStore(sid)
        const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'Sys' }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nSys })
        const n1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Step 1', text: 'First step text' }).createdId!
        const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
        const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Step 2', text: 'Second step text' }).createdId!
        const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
        const n3 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Step 3', text: 'Third step text' }).createdId!
        const p3 = store.applyOp({ type: 'placement.append', nodeId: n3 }).createdId!
        const nEnd = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Tail', text: 'Final' }).createdId!
        const pEnd = store.applyOp({ type: 'placement.append', nodeId: nEnd }).createdId!

        const apply = async (op: object) => {
          const res = await routes.get('/api/context-os.op')!.fetch(new Request('http://localhost/api/context-os.op', {
            method: 'POST', body: JSON.stringify({ sessionId: sid, op }),
          }))
          return { status: res.status, json: await res.json() as Record<string, unknown> }
        }
        const compressed = await apply({
          type: 'group.compress', placementIds: [p1, p2, p3], summaryTitle: 'Three Steps', summaryText: 'Summary of steps 1..3',
        })
        assert.equal(compressed.status, 200)
        const { groupPlacementId: placementId } = compressed.json['meta'] as { groupPlacementId: string }
        const tools = createContextTools(manager)
        const readTool = tools.find((tool) => tool.name === 'context_read_frozen')!
        const exec = { agent: { session: { id: sid } } }
        const beforeRead = store.getGraph()
        type Page = { total: number; rows: Array<{ title: string; slotId: string; text: string }>; nextCursor: string | null }
        const first = (await readTool.execute({ placementId, limit: 2 }, exec)).data as Page
        assert.equal(first.total, 3)
        assert.deepEqual(first.rows.map(({ text }) => text), ['First step text', 'Second step text'])
        assert.ok(first.nextCursor)
        const second = (await readTool.execute({ placementId, cursor: first.nextCursor }, exec)).data as Page
        assert.deepEqual(second.rows.map(({ text }) => text), ['Third step text'])
        assert.equal(second.nextCursor, null)
        assert.deepEqual(store.getGraph(), beforeRead)

        const node = beforeRead.nodes[beforeRead.placements[placementId]!.nodeId]!
        const index = node.childSlotIds!.indexOf(first.rows[1]!.slotId)
        assert.ok(index >= 0)
        const deleted = await apply({
          type: 'group.removeChild', ownerPlacementId: placementId, path: [{ index, expectedNodeId: node.children![index] }],
          respectPinned: false, crossBranchStrategy: 'forceDelete',
        })
        assert.equal(deleted.status, 409)
        assert.match(String(deleted.json['error']), /frozen/i)
        assert.deepEqual(store.getGraph(), beforeRead)

        const restored = await apply({ type: 'group.decompress', placementId, dissolve: true })
        assert.equal(restored.status, 200)
        assert.equal(restored.json['restoredCount'], 3)
        type WorkspaceState = ReturnType<DshContextManager['getWorkspaceViewState']>
        const chain = (restored.json['state'] as WorkspaceState).chain
        assert.deepEqual(chain.map((item) => item.title), ['Sys', 'Step 1', 'Step 2', 'Step 3', 'Tail'])
        assert.deepEqual(chain.slice(1, 4).map((item) => item.slotId), [...first.rows, ...second.rows].map((row) => row.slotId))
        assert.equal(chain.at(-1)?.placementId, pEnd)
        assert.ok(chain.every((item) => !item.compression))

        const foldTool = tools.find((tool) => tool.name === 'context_fold')!
        const unfoldTool = tools.find((tool) => tool.name === 'context_unfold')!
        await tools.find((tool) => tool.name === 'context_map')!.execute({}, exec)
        const folded = await foldTool.execute({
          start: chain[1]!.slotId!, end: chain[2]!.slotId!, summaryTitle: 'Tool Group', summaryText: 'Via tool',
        }, exec)
        const { target } = folded.data as { target: { placementId: string; childSlotPath: string[] } }
        assert.ok(target.placementId)
        const unfolded = await unfoldTool.execute({ ...target, dissolve: true }, exec)
        assert.match(unfolded.text, /"restoredCount":2/)
        assert.deepEqual(manager.getWorkspaceViewState(sid).chain.map((item) => item.title), chain.map((item) => item.title))
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('POST /api/context-os.plan-remove and cross-branch delete strategies (requireConfirm 409, branchAndDelete, forceDelete)', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager,
      )
      try {
        const sid = 'sess-p4-plan-remove'
        const store = manager.getStore(sid)
        const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'Sys' }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nSys })
        const n1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'P1', text: 'One' }).createdId!
        const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
        const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'P2 Fork', text: 'Two' }).createdId!
        const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
        const n3 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'P3 Tail', text: 'Three' }).createdId!
        const p3 = store.applyOp({ type: 'placement.append', nodeId: n3 }).createdId!

        // External branch off p2
        const nExt = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'External', text: 'Ext branch' }).createdId!
        const pExt = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: p2,
          nodeId: nExt,
          moveCursor: false,
        }).createdId!

        const callRoute = async (path: string, init?: RequestInit) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)!
          const res = await route.fetch(new Request(url, init))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        // 1. Non-branching tail placement -> crossesBranchPoint: false
        const safePlanRes = await callRoute('/api/context-os.plan-remove', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid, placementIds: [p3] }),
        })
        assert.equal(safePlanRes.status, 200)
        const safePlan = safePlanRes.json['plan'] as {
          crossesBranchPoint: boolean
          branchPointPlacementIds: string[]
          affectedExternalBranches: number
        }
        assert.equal(safePlan.crossesBranchPoint, false)
        assert.deepEqual(safePlan.branchPointPlacementIds, [])
        assert.equal(safePlan.affectedExternalBranches, 0)

        // 2. Branch-point placement -> crossesBranchPoint: true
        const crossPlanRes = await callRoute('/api/context-os.plan-remove', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid, placementIds: [p2] }),
        })
        assert.equal(crossPlanRes.status, 200)
        const crossPlan = crossPlanRes.json['plan'] as typeof safePlan
        assert.equal(crossPlan.crossesBranchPoint, true)
        assert.deepEqual(crossPlan.branchPointPlacementIds, [p2])
        assert.equal(crossPlan.affectedExternalBranches, 1)

        // 3. requireConfirm -> HTTP 409 + CROSS_BRANCH_DELETE_CONFIRM_REQUIRED + plan
        const confirmErr = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: {
              type: 'placement.removeRange',
              placementIds: [p2],
              crossBranchStrategy: 'requireConfirm',
            },
          }),
        })
        assert.equal(confirmErr.status, 409)
        assert.equal(confirmErr.json['ok'], false)
        assert.equal(confirmErr.json['code'], 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED')
        assert.equal((confirmErr.json['plan'] as typeof safePlan).crossesBranchPoint, true)

        // 4. branchAndDelete -> removes p2 on new active branch while keeping old branch & pExt intact
        const branchDelRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: {
              type: 'placement.removeRange',
              placementIds: [p2],
              crossBranchStrategy: 'branchAndDelete',
            },
          }),
        })
        assert.equal(branchDelRes.status, 200)
        assert.equal(branchDelRes.json['ok'], true)
        const afterBranchDelChain = (branchDelRes.json['state'] as { chain: Array<{ nodeId: string }> }).chain
        assert.ok(!afterBranchDelChain.some((c) => c.nodeId === n2))
        assert.ok(afterBranchDelChain.some((c) => c.nodeId === n3))
        // External branch pExt still exists intact in graph
        assert.ok(store.getGraph().placements[pExt])

        // Undo back to original forked state and verify forceDelete
        assert.equal(store.undo(), true)
        const forceDelRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: {
              type: 'placement.removeRange',
              placementIds: [p2],
              crossBranchStrategy: 'forceDelete',
            },
          }),
        })
        assert.equal(forceDelRes.status, 200)
        assert.equal(forceDelRes.json['ok'], true)
        assert.equal(store.getGraph().placements[p2], undefined)
        const afterForceChain = (forceDelRes.json['state'] as { chain: Array<{ placementId?: string }> }).chain
        assert.ok(afterForceChain.some((c) => c.placementId === p1))
        assert.ok(afterForceChain.some((c) => c.placementId === p3))
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('POST /api/context-os.summarize preserves active history, appends annotated map and custom instructions, and accepts all-pinned and nested selections', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const capturedCalls: Array<readonly unknown[]> = []
      const { routes, dispose } = mountHttpRoutes(manager,
        {
          getAgent: (sid) => ({
            id: sid,
            status: 'idle',
            model: { current: () => ({ provider: 'deepseek', model: 'deepseek-chat' }) },
          }),
          async *streamLlm(opts) {
            capturedCalls.push(opts.messages)
            yield { type: 'text-delta', index: 0, text: 'TITLE: 上下文摘要\n\n已提炼目标片段的核心结论。' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        },
      )
      try {
        const sid = 'sess-p4-summarize-rich'
        const store = manager.getStore(sid)
        const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'System rules' }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nSys })
        const nOld1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Old 1', text: 'SECRET_HIDDEN_OLD_TEXT' }).createdId!
        const pOld1 = store.applyOp({ type: 'placement.append', nodeId: nOld1 }).createdId!
        const nOld2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Old 2', text: 'Another hidden log' }).createdId!
        const pOld2 = store.applyOp({ type: 'placement.append', nodeId: nOld2 }).createdId!
        const nPre = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Prefix Note', text: 'PREFIX_CONTEXT_MARKER' }).createdId!
        const pPre = store.applyOp({ type: 'placement.append', nodeId: nPre }).createdId!

        // Target range: pinned user with image block + tool-pair with args & 5000-char output + mid assistant
        const nPinUser = store.applyOp({
          type: 'node.create',
          kind: 'user',
          title: 'Pinned Image Prompt',
          text: 'Check this screenshot and run grep',
          pinned: true,
          contentBlocks: [
            { type: 'text', text: 'Check this screenshot and run grep' },
            { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
          ],
        }).createdId!
        const pPinUser = store.applyOp({ type: 'placement.append', nodeId: nPinUser }).createdId!
        const hugeOutput = 'A'.repeat(5000)
        const nTool = store.applyOp({
          type: 'node.create',
          kind: 'tool-pair',
          title: 'Tool: grep',
          toolPair: {
            call: { callId: 'call_grep_1', name: 'grep', arguments: '{"pattern":"FOLD_MAGIC","path":"src/"}' },
            result: { callId: 'call_grep_1', name: 'grep', content: hugeOutput },
          },
        }).createdId!
        const pTool = store.applyOp({ type: 'placement.append', nodeId: nTool }).createdId!
        const nMid = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Mid Analysis',
          text: 'Found FOLD_MAGIC in src/active-view.ts',
        }).createdId!
        const pMid = store.applyOp({ type: 'placement.append', nodeId: nMid }).createdId!

        // Subsequent context AFTER target range
        const nPost1 = store.applyOp({
          type: 'node.create',
          kind: 'user',
          title: 'After Question',
          text: 'POST_CONTEXT_DEPENDENCY_1: update active-view.ts',
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nPost1 })
        const nPost2 = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'After Reply',
          text: 'POST_CONTEXT_DEPENDENCY_2: done',
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nPost2 })

        // Compress the earlier history before generating another summary.
        const oldGroupId = store.applyOp({
          type: 'group.compress',
          placementIds: [pOld1, pOld2],
          summaryTitle: 'Earlier Fold',
          summaryText: 'EARLIER_FOLD_SUMMARY_ONLY',
        }).createdId!

        const sumRoute = routes.get('/api/context-os.summarize')!

        // 1. Summarize middle range [pPinUser, pTool, pMid]
        const res1 = await sumRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              placementIds: [pPinUser, pTool, pMid],
              instruction: '只保留证据和关键路径',
            }),
          }),
        )
        assert.equal(res1.status, 200)
        const json1 = (await res1.json()) as Record<string, unknown>
        assert.equal(json1['ok'], true)
        assert.equal(json1['pinnedCount'], 1)
        assert.equal(json1['skippedPinnedCount'], 1)
        assert.equal(json1['targetCount'], 3)
        assert.equal(json1['segmentCount'], 1)

        const call1Msgs = capturedCalls[0] as Array<{ role: string; content: Array<{ text?: string }> }>
        const serializedAll = JSON.stringify(call1Msgs)
        // The prefix includes the earlier summary and the adjacent note.
        assert.ok(serializedAll.includes('EARLIER_FOLD_SUMMARY_ONLY'))
        assert.ok(serializedAll.includes('PREFIX_CONTEXT_MARKER'))
        assert.ok(!serializedAll.includes('SECRET_HIDDEN_OLD_TEXT'), 'collapsed hidden source must NEVER leak into summarize prompt')

        const promptText = call1Msgs[call1Msgs.length - 1]!.content[0]!.text ?? ''
        assert.match(promptText, /KEEP .*Check this screenshot/)
        assert.match(promptText, /REMOVE .*grep\(call_grep_1\)/)
        assert.match(promptText, /只保留证据和关键路径$/)
        assert.doesNotMatch(promptText, /<subsequent_context>|<target_segment>|truncated, total/)
        const inherited = JSON.stringify(call1Msgs.slice(0, -1))
        assert.match(inherited, /FOLD_MAGIC/)
        assert.match(inherited, /POST_CONTEXT_DEPENDENCY_1.*POST_CONTEXT_DEPENDENCY_2/)

        // 2. All-pinned selection succeeds without ALL_PINNED error
        const res2 = await sumRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              placementIds: [pPinUser],
            }),
          }),
        )
        assert.equal(res2.status, 200)
        const json2 = (await res2.json()) as Record<string, unknown>
        assert.equal(json2['ok'], true)
        assert.equal(json2['pinnedCount'], 1)
        assert.equal(json2['segmentCount'], 1)

        // 3. Summarize a compressed group alongside the next placement.
        const res3 = await sumRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              placementIds: [oldGroupId, pPre],
            }),
          }),
        )
        assert.equal(res3.status, 200)
        const json3 = (await res3.json()) as Record<string, unknown>
        assert.equal(json3['ok'], true)
        assert.equal(json3['targetCount'], 2)
        const call3Msgs = capturedCalls[2] as Array<{ content: Array<{ text?: string }> }>
        const prompt3 = JSON.stringify(call3Msgs.slice(0, -1))
        assert.ok(prompt3.includes('EARLIER_FOLD_SUMMARY_ONLY'))
        assert.ok(prompt3.includes('PREFIX_CONTEXT_MARKER'))
        assert.ok(!prompt3.includes('SECRET_HIDDEN_OLD_TEXT'))

        const requestChild = (ownerPlacementId: string, index: number, expectedNodeId: string) =>
          sumRoute.fetch(new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({ sessionId: sid, ownerPlacementId, childSteps: [{ index, expectedNodeId }] }),
          }))
        const graph = store.getGraph()
        const group = graph.nodes[graph.placements[oldGroupId]!.nodeId]!
        const frozenIndex = group.childSlotIds!.indexOf(group.compression!.frozenSlotIds[0]!)
        assert.ok(frozenIndex >= 0)
        const frozen = await requestChild(oldGroupId, frozenIndex, group.children![frozenIndex]!)
        assert.equal(frozen.status, 409)
        assert.match(await frozen.text(), /冻结原文/)
        assert.equal(capturedCalls.length, 3)

        const selectionOwner = store.applyOp({ type: 'group.create', placementIds: [pTool, pMid], title: 'Investigation' }).createdId!
        const visible = await requestChild(selectionOwner, 0, nTool)
        assert.equal(visible.status, 200, await visible.text())
        const prompt4 = JSON.stringify(capturedCalls[3])
        assert.match(prompt4, /EARLIER_FOLD_SUMMARY_ONLY/)
        assert.match(prompt4, /FOLD_MAGIC/)
        assert.doesNotMatch(prompt4, /SECRET_HIDDEN_OLD_TEXT/)
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('fails closed with 503 and logs a warning when runtime.inspectSession throws during write guard', async () => {
    await withTempDir(async (dir) => {
      const warnings: string[] = []
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager, {
        inspectSession: async () => {
          throw new Error('dshAcp IPC timeout')
        },
        logger: {
          info() {},
          warn: (msg) => warnings.push(msg),
          error() {},
        },
      })
      try {
        const sid = 'sess-acp-guard-fail-closed'
        const res = await routes.get('/api/context-os.op')!.fetch(
          new Request('http://localhost/api/context-os.op', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              op: { type: 'node.create', kind: 'note', title: 'should not write', text: 'blocked' },
            }),
          }),
        )
        assert.equal(res.status, 503)
        const body = (await res.json()) as { ok: boolean; code?: string }
        assert.equal(body.ok, false)
        assert.equal(body.code, 'ACP_CHECK_FAILED')
        assert.equal(manager.hasWorkspace(sid), false)
        assert.equal(warnings.length, 1)
        assert.match(warnings[0]!, /dshAcp IPC timeout/)
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('records placementRemap after HTTP group.compress so an active turn cursor redirects instead of throwing', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const { routes, dispose } = mountHttpRoutes(manager)
      try {
        const sid = 'sess-http-compress-remap'
        const store = manager.getStore(sid)
        store.applyOps([
          { type: 'node.create', id: 'n_sys', kind: 'system', title: 'sys', text: 'system' },
          { type: 'placement.append', id: 'p_sys', nodeId: 'n_sys', moveCursor: true },
          { type: 'node.create', id: 'n_u1', kind: 'user', title: 'u1', text: 'hello' },
          { type: 'placement.append', id: 'p_u1', nodeId: 'n_u1', moveCursor: true },
          { type: 'node.create', id: 'n_a1', kind: 'assistant', title: 'a1', text: 'hi' },
          { type: 'placement.append', id: 'p_a1', nodeId: 'n_a1', moveCursor: true },
        ])
        manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          cursorId: 'placement:p_a1',
          renderedSystemPrompt: 'system',
          admittedMessages: [],
          newUserMessages: [],
        })
        const res = await routes.get('/api/context-os.op')!.fetch(
          new Request('http://localhost/api/context-os.op', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              op: {
                type: 'group.compress',
                placementIds: ['p_u1', 'p_a1'],
                summaryTitle: 'Compressed',
                summaryText: 'summary body',
              },
            }),
          }),
        )
        assert.equal(res.status, 200)
        const json = (await res.json()) as { createdId?: string; meta?: { placementRemap?: Record<string, string> } }
        assert.ok(json.createdId)
        assert.equal(json.meta?.placementRemap?.['p_a1'], json.createdId)
        const mat = manager.materialize({
          sessionId: sid,
          cursorId: 'placement:p_a1',
          provider: 'test',
          model: 'default',
          renderedSystemPrompt: 'system',
        })
        assert.equal(mat.cursorId, `placement:${json.createdId}`)

        // Two-step decompress (keep ordinary group) -> ungroup (dissolve) preserves cursor remap
        const g1Id = json.createdId!
        const decompRes = await routes.get('/api/context-os.op')!.fetch(
          new Request('http://localhost/api/context-os.op', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              op: { type: 'group.decompress', placementId: g1Id, dissolve: false },
            }),
          }),
        )
        assert.equal(decompRes.status, 200)
        const ungroupRes = await routes.get('/api/context-os.op')!.fetch(
          new Request('http://localhost/api/context-os.op', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              op: { type: 'group.ungroup', placementId: g1Id },
            }),
          }),
        )
        assert.equal(ungroupRes.status, 200)
        const ungroupJson = (await ungroupRes.json()) as { meta?: { placementRemap?: Record<string, string> } }
        const unpackedTailPid = ungroupJson.meta?.placementRemap?.[g1Id]
        assert.ok(unpackedTailPid, 'group.ungroup must return placementRemap')
        assert.equal(
          manager.materialize({
            sessionId: sid,
            cursorId: 'placement:p_a1',
            provider: 'test',
            model: 'default',
            renderedSystemPrompt: 'system',
          }).cursorId,
          `placement:${unpackedTailPid}`,
        )
      } finally {
        dispose()
        manager.close()
      }
    })
  })
})
