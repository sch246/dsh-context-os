import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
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
  collectLlmTextStream,
  createContextTools,
  registerContextHttpRoutes,
  type ConnectionFetchRegistration,
  type LlmStreamChunk,
} from '../src/index.ts'

function withTempDir(fn: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ctx-plugin-'))
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      rmSync(dir, { recursive: true, force: true })
    })
}

describe('dsh-context-plugin manager, tools, and HTTP API', () => {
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

  it('serves authenticated HTTP routes for state, ops, branch, undo/redo, node, and traces', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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
      const routes = new Map<string, ConnectionFetchRegistration>()
      const followups: Array<Record<string, unknown>> = []
      const seenLlmMessages: Array<readonly unknown[]> = []

      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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
      // Prompt for pinned item must annotate [RETAIN-VERBATIM / PINNED]
      const pinnedPromptMsg = seenLlmMessages[0]![seenLlmMessages[0]!.length - 1] as {
        content?: Array<{ text?: string }>
      }
      assert.match(pinnedPromptMsg.content?.[0]?.text ?? '', /\[RETAIN-VERBATIM \/ PINNED\]/)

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
      const routes = new Map<string, (req: Request) => Promise<Response> | Response>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route.fetch)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
      )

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
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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

  it('Issue 14: classifies host injections as first-class context nodes, captures rpcId, preserves waking triggers & developer messages, and round-trips messageSource', async () => {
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

  it('Issue 13: auto-solidifies completed turn process into default container with zero KV drift, protects undo/abort/steering/branch-switch, and groups seeded history', async () => {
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

  it('R2-7: replays Step-7 progress-rules/runtime-context mid-turn injection, following vs browsing detachment, line-scoped dedup, and branch-count-preserving solidification', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

  it('R2-8 & R2-1: defaults pinned:true on all business user-node creation paths, preserves clone/paste/seed, and exposes HTTP removeRange/removeChild meta', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

      // Seed preserves historical unpinned user messages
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
      assert.equal(manager.getWorkspaceViewState(sidSeed).chain[1]?.pinned, false)

      // HTTP /api/context-os.op returns removedCount & skippedPinnedCount for placement.removeRange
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

  it('R2-12: computes exact rawProjection for active branch without leaking cloned-origin old outputs, omitted nodes, folded summary sources, or other-branch streaming', () => {
    withTempDir((dir) => {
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

      // Folding Turn 4 container into a summary does NOT expand folded summary sources
      const grpPid = manager.getWorkspaceViewState(sid).chain.find((c) => c.kind === 'container')!.placementId!
      store.applyOp({
        type: 'range.fold',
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

  it('R3 P0: /api/context-os.summarize handles block-merging, error/aborted/truncated/empty/incomplete streams, ALL_PINNED, and sanitized logging', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const logs: string[] = []
      const seenCalls: Array<{
        provider: string
        model: string
        maxTokens?: number
        sessionId?: string
      }> = []
      let currentChunks: LlmStreamChunk[] = []

      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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
      // Verify maxTokens raised to 4096 & sessionId forwarded
      assert.equal(seenCalls[0]?.maxTokens, 4096)
      assert.equal(seenCalls[0]?.sessionId, sid)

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

  it('R3 audit fixes: summarize title-only 422, conflicting finish lock, throw diagnostics, cold-start reasoningEffort cache, NO_MODEL_AVAILABLE, ACP exclusion, usage allowlist, and insert containerPath', async () => {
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
      const routes = new Map<string, ConnectionFetchRegistration>()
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

      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

  it('U12: exposes sorted /api/context-os.tools, safe /api/context-os.readFile, context/file-ref insert defaults, and group.commitDraft messageRole propagation', async () => {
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

      const routes = new Map<string, ConnectionFetchRegistration>()
      const seenToolSessions: Array<string | undefined> = []
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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

  it('A1: onStepCommitted splits reasoning + assistant + 2 tool-calls into 4 atomic nodes with shared stepId & distinct slotIds, and materialize re-merges losslessly with replayState & rich toolMeta', async () => {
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

  it('A1: onTurnEnded and seedWorkspaceFromMessages keep final step [reasoning, assistant] outside turn-process container', async () => {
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

  it('A1: context_prune_tool on tool-pair preserves step replayState, while removing reasoning or a tool-pair strips replayState', async () => {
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

  it('A1: HTTP /api/context-os.state, /api/context-os.node, and /api/context-os.insert support stepId, reasoning, and tool-pair', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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

  it('A1: preserves full backward compatibility for legacy tool-exchange nodes', async () => {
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
        assert.equal(prunedView?.body.toolExchange?.results[0]?.content, '[pruned legacy]')
        assert.equal(prunedView?.body.toolExchange?.results[0]?.pruned, true)
      } finally {
        manager.close()
      }
    })
  })

  it('R3-Fix P0-3: losslessly preserves and replays native interleaved assistantBlocks & empty/redacted thinking + toolCall, and strips replayState + contentBlocks after edits', async () => {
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

  it('R3-Fix P1: context_map and context_search project independent child slotIds, nested sub-groups, container token rollups, and duplicate occurrences', async () => {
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

  it('R3-Fix P1: implicit runtime-context placement is container-transparent when system node is packed inside a container', async () => {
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

  it('R3-Fix P1: onStepCommitted isolates RunTraceStore errors and defers tracker.following mutation until applyOps commits', async () => {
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

  it('R3-Fix P1: buildRawProjection separates ownedReasoningTurnSteps, ownedAssistantTurnSteps, ownedMessageIds, and ownedCallIds per surviving atom', async () => {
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

  it('R3-Fix P2 & Standards #3: HTTP /api/context-os.search rejects invalid limit/kinds with 400 and buildWorkspaceGlobalTree uses short-lived connections', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => routes.delete(route.path)
            },
          },
        },
        manager,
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

  it('R3-Reaudit P1-1: duplicate [G, G] preserves rich image tool results, unique wire toolCallIds, and consistent KV prefix hashes with or without implicit runtime-context', async () => {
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

  it('R3-Reaudit P1-2: strict replay compatibility on native contentBlocks fast path and keyless real llm-pi-ai serialization', async (t) => {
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

  it('R3-Reaudit P1-2b: deepseek-messages v1 envelope dispatch preserves native block order & thinking signatures and safely degrades corrupted envelopes in real llm-deepseek serialize()', async (t) => {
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

  it('R3-Reaudit P1-3: buildRawProjection prioritizes messageId/attemptId ownership over turn:step for same-turn retries and only populates fallback*TurnSteps for legacy identity-less nodes', async () => {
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

  it('Phase 4 E2E #1: range.fold via HTTP op exposes FoldBlockView (pinnedChildren, crossedBranches, stale), context_map summary, and branch isolation', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

        // 1. Fold [pU1, pA1, pU2] via POST /api/context-os.op
        const foldRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: {
              type: 'range.fold',
              placementIds: [pU1, pA1, pU2],
              summaryTitle: 'Phase 4 Summary',
              summaryText: 'Distilled decision without repeating raw logs.',
            },
          }),
        })
        assert.equal(foldRes.status, 200)
        assert.equal(foldRes.json['ok'], true)
        const foldId = foldRes.json['foldId'] as string
        assert.ok(foldId && foldId.length > 0)
        assert.equal(foldRes.json['pinnedCount'], 1)
        assert.equal(foldRes.json['coveredCount'], 3)

        // 2. Inspect GET /api/context-os.state -> FoldBlockView
        const stateRes = await callRoute(`/api/context-os.state?sessionId=${sid}`)
        assert.equal(stateRes.status, 200)
        const chain = stateRes.json['chain'] as Array<{
          placementId?: string
          slotId?: string
          foldId?: string
          nodeId: string
          kind: string
          title: string
          effectiveText?: string
          estimatedTokens: number
          fold?: {
            foldId: string
            summaryNodeId: string
            slotId: string
            commitTipPlacementId: string
            totalSourceCount: number
            aliveSourceCount: number
            missingSourceCount: number
            changedSourceCount: number
            stale: boolean
            crossedBranchCount: number
            crossedBranches: Array<{
              forkPlacementId: string
              forkNodeTitle: string
              activeSiblingId?: string
              siblings: Array<{ id: string; nodeId: string; label?: string; title: string; tipPlacementId: string }>
            }>
            pinnedChildren: Array<{
              placementId?: string
              nodeId: string
              pinned: boolean
              effectiveText?: string
            }>
          }
        }>
        // Visible chain should be [sys, fold, tail]
        assert.equal(chain.length, 3)
        assert.equal(chain[0]?.placementId, pSys)
        const foldEntry = chain[1]!
        assert.equal(foldEntry.placementId, undefined)
        assert.equal(foldEntry.foldId, foldId)
        assert.equal(foldEntry.kind, 'summary')
        assert.ok(foldEntry.slotId && /^c\d+$/.test(foldEntry.slotId))
        assert.equal(foldEntry.effectiveText, 'Distilled decision without repeating raw logs.')
        assert.ok(foldEntry.estimatedTokens > 0)
        assert.ok(foldEntry.fold)
        assert.equal(foldEntry.fold.foldId, foldId)
        assert.equal(foldEntry.fold.slotId, foldEntry.slotId)
        assert.equal(foldEntry.fold.totalSourceCount, 3)
        assert.equal(foldEntry.fold.aliveSourceCount, 3)
        assert.equal(foldEntry.fold.missingSourceCount, 0)
        assert.equal(foldEntry.fold.changedSourceCount, 0)
        assert.equal(foldEntry.fold.stale, false)
        assert.equal(foldEntry.fold.pinnedChildren.length, 1)
        assert.equal(foldEntry.fold.pinnedChildren[0]?.nodeId, nU1)
        assert.equal(foldEntry.fold.pinnedChildren[0]?.pinned, true)
        assert.equal(foldEntry.fold.pinnedChildren[0]?.effectiveText, 'Must keep this constraint verbatim')
        assert.equal(foldEntry.fold.crossedBranchCount, 1)
        assert.equal(foldEntry.fold.crossedBranches[0]?.forkPlacementId, pA1)
        assert.equal(foldEntry.fold.crossedBranches[0]?.forkNodeTitle, 'Fork Point Answer')
        assert.equal(foldEntry.fold.crossedBranches[0]?.activeSiblingId, pU2)
        assert.equal(foldEntry.fold.crossedBranches[0]?.siblings.length, 2)
        const altSibling = foldEntry.fold.crossedBranches[0]!.siblings.find((s) => s.id === pAlt)
        assert.ok(altSibling)
        assert.equal(altSibling.tipPlacementId, pAlt)
        assert.equal(altSibling.label, 'alt-path')

        // 3. context_map consumes compiled active view & lists fold compactly without duplicating hidden entries
        const map = manager.inspectContextMap(sid)
        assert.match(map.text, new RegExp(`\\[${foldEntry.slotId}\\] fold:${foldId}`))
        assert.match(map.text, /src:3\/3/)
        assert.match(map.text, /pin:1/)
        assert.ok(!map.text.includes(pA1), 'hidden folded placement must not be listed separately in context_map')
        assert.ok(!map.text.includes(pU2), 'hidden folded placement must not be listed separately in context_map')

        // 4. Editing a folded source marks fold stale without blocking
        store.applyOp({ type: 'node.edit', nodeId: nA1, text: 'Edited after fold', global: true })
        const staleState = await callRoute(`/api/context-os.state?sessionId=${sid}`)
        const staleFold = (staleState.json['chain'] as typeof chain)[1]!.fold!
        assert.equal(staleFold.stale, true)
        assert.equal(staleFold.changedSourceCount, 1)

        // 5. Switching to the side branch via crossedBranches tipPlacementId hides the main branch's fold
        const switchRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: { type: 'cursor.set', cursor: { kind: 'placement', placementId: altSibling.tipPlacementId } },
          }),
        })
        assert.equal(switchRes.status, 200)
        const altChain = (switchRes.json['state'] as { chain: typeof chain }).chain
        assert.ok(!altChain.some((c) => c.foldId === foldId), 'side branch must not see main branch fold')
        assert.ok(altChain.some((c) => c.placementId === pAlt))
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('Phase 4 E2E #2 & #3: POST /api/context-os.fold-peek returns alive items, deleted gaps, crossedBranches & pagination; range.unfold and tools restore surviving items', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

        // Add external branch off p1 so fold crosses a branch point
        const nAlt = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Alt', text: 'Alt text' }).createdId!
        const pAlt = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: p1,
          nodeId: nAlt,
          label: 'branch-b',
          moveCursor: false,
        }).createdId!

        const callRoute = async (path: string, init?: RequestInit) => {
          const url = new URL(`http://localhost${path}`)
          const route = routes.get(url.pathname)!
          const res = await route.fetch(new Request(url, init))
          return { status: res.status, json: (await res.json()) as Record<string, unknown> }
        }

        const foldRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: {
              type: 'range.fold',
              placementIds: [p1, p2, p3],
              summaryTitle: 'Three Steps',
              summaryText: 'Summary of steps 1..3',
            },
          }),
        })
        assert.equal(foldRes.status, 200)
        const foldId = foldRes.json['foldId'] as string

        // 1. Peek full + paginated
        const peekFull = await callRoute('/api/context-os.fold-peek', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid, foldId }),
        })
        assert.equal(peekFull.status, 200)
        assert.equal(peekFull.json['ok'], true)
        const peek = peekFull.json['peek'] as {
          foldId: string
          summaryTitle: string
          slotId: string
          stale: boolean
          totalSourceCount: number
          aliveSourceCount: number
          missingSourceCount: number
          hasMore: boolean
          items: Array<{ status: string; placementId: string; title: string; fullText?: string }>
          crossedBranches: Array<{ forkPlacementId: string; forkNodeTitle: string; siblings: Array<{ id: string }> }>
        }
        assert.equal(peek.foldId, foldId)
        assert.equal(peek.summaryTitle, 'Three Steps')
        assert.ok(/^c\d+$/.test(peek.slotId))
        assert.equal(peek.stale, false)
        assert.equal(peek.totalSourceCount, 3)
        assert.equal(peek.aliveSourceCount, 3)
        assert.equal(peek.missingSourceCount, 0)
        assert.equal(peek.hasMore, false)
        assert.equal(peek.items.length, 3)
        assert.equal(peek.items[0]?.status, 'alive')
        assert.equal(peek.items[0]?.fullText, 'First step text')
        assert.equal(peek.crossedBranches.length, 1)
        assert.equal(peek.crossedBranches[0]?.forkPlacementId, p1)
        assert.equal(peek.crossedBranches[0]?.forkNodeTitle, 'Step 1')
        assert.ok(peek.crossedBranches[0]?.siblings.some((s) => s.id === pAlt))

        const peekPage = await callRoute('/api/context-os.fold-peek', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid, foldId, offset: 0, limit: 2 }),
        })
        assert.equal(peekPage.status, 200)
        const paged = peekPage.json['peek'] as typeof peek
        assert.equal(paged.items.length, 2)
        assert.equal(paged.hasMore, true)

        // 2. Truly delete middle placement p2 -> peekFold reports missing gap
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [p2],
          respectPinned: false,
          crossBranchStrategy: 'forceDelete',
        })
        const peekAfterDel = await callRoute('/api/context-os.fold-peek', {
          method: 'POST',
          body: JSON.stringify({ sessionId: sid, foldId }),
        })
        assert.equal(peekAfterDel.status, 200)
        const gapPeek = peekAfterDel.json['peek'] as typeof peek
        assert.equal(gapPeek.stale, true)
        assert.equal(gapPeek.aliveSourceCount, 2)
        assert.equal(gapPeek.missingSourceCount, 1)
        assert.equal(gapPeek.items[1]?.status, 'missing')
        assert.equal(gapPeek.items[1]?.placementId, p2)

        // 3. Unfold via HTTP op -> returns restoredCount & missingSourceCount and restores surviving items
        const unfoldRes = await callRoute('/api/context-os.op', {
          method: 'POST',
          body: JSON.stringify({
            sessionId: sid,
            op: { type: 'range.unfold', foldId },
          }),
        })
        assert.equal(unfoldRes.status, 200)
        assert.equal(unfoldRes.json['ok'], true)
        assert.equal(unfoldRes.json['unfoldedFoldId'], foldId)
        assert.equal(unfoldRes.json['restoredCount'], 2)
        assert.equal(unfoldRes.json['missingSourceCount'], 1)
        const restoredChain = (unfoldRes.json['state'] as { chain: Array<{ placementId?: string; foldId?: string }> }).chain
        assert.ok(!restoredChain.some((c) => c.foldId === foldId))
        assert.ok(restoredChain.some((c) => c.placementId === p1))
        assert.ok(restoredChain.some((c) => c.placementId === p3))
        assert.ok(restoredChain.some((c) => c.placementId === pEnd))

        // 4. Verify context_fold and context_unfold tools accept foldId cleanly
        const tools = createContextTools(manager)
        const foldTool = tools.find((t) => t.name === 'context_fold')!
        const unfoldTool = tools.find((t) => t.name === 'context_unfold')!
        const exec = { agent: { session: { id: sid } } }
        const foldedViaTool = (await (foldTool.execute as Function)(
          { placementIds: [p1, p3], summaryTitle: 'Tool Fold', summaryText: 'Via tool' },
          exec,
        )) as { data: { ok: boolean; foldId: string } }
        assert.equal(foldedViaTool.data.ok, true)
        assert.ok(foldedViaTool.data.foldId)
        const unfoldedViaTool = (await (unfoldTool.execute as Function)(
          { foldId: foldedViaTool.data.foldId },
          exec,
        )) as { data: { ok: boolean; unfoldedFoldId: string; restoredCount: number } }
        assert.equal(unfoldedViaTool.data.ok, true)
        assert.equal(unfoldedViaTool.data.unfoldedFoldId, foldedViaTool.data.foldId)
        assert.equal(unfoldedViaTool.data.restoredCount, 2)
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('Phase 4 E2E #4: POST /api/context-os.plan-remove and cross-branch delete strategies (requireConfirm 409, branchAndDelete, forceDelete)', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

  it('Phase 4 E2E #5: POST /api/context-os.summarize includes prefix + subsequent_context, keeps earlier folds collapsed, preserves tool args/4000-char budget/attachments, allows all-pinned & nested foldIds', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      const routes = new Map<string, ConnectionFetchRegistration>()
      const capturedCalls: Array<readonly unknown[]> = []
      const dispose = registerContextHttpRoutes(
        {
          fetch: {
            register(route) {
              routes.set(route.path, route)
              return () => {
                routes.delete(route.path)
              }
            },
          },
        },
        manager,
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

        // Fold [pOld1, pOld2] first so earlier history is collapsed
        const oldFoldId = store.applyOp({
          type: 'range.fold',
          placementIds: [pOld1, pOld2],
          summaryTitle: 'Earlier Fold',
          summaryText: 'EARLIER_FOLD_SUMMARY_ONLY',
        }).meta!.foldId!

        const sumRoute = routes.get('/api/context-os.summarize')!

        // 1. Summarize middle range [pPinUser, pTool, pMid]
        const res1 = await sumRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              placementIds: [pPinUser, pTool, pMid],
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
        // Prefix keeps earlier fold collapsed and includes pre1
        assert.ok(serializedAll.includes('EARLIER_FOLD_SUMMARY_ONLY'))
        assert.ok(serializedAll.includes('PREFIX_CONTEXT_MARKER'))
        assert.ok(!serializedAll.includes('SECRET_HIDDEN_OLD_TEXT'), 'collapsed hidden source must NEVER leak into summarize prompt')

        const promptText = call1Msgs[call1Msgs.length - 1]!.content[0]!.text ?? ''
        assert.match(promptText, /\[RETAIN-VERBATIM \/ PINNED\]/)
        assert.match(promptText, /\[REPLACE\]/)
        assert.ok(promptText.includes('{"pattern":"FOLD_MAGIC","path":"src/"}'), 'tool arguments must be preserved')
        assert.ok(promptText.includes('truncated, total 5000 chars'), 'verbose tool output must be budgeted to 4000 chars')
        assert.ok(promptText.includes('image×1'), 'non-text contentBlocks must be annotated')
        assert.ok(promptText.includes('<subsequent_context>'), 'subsequent context must be included')
        assert.ok(promptText.includes('POST_CONTEXT_DEPENDENCY_1'))
        assert.ok(promptText.includes('POST_CONTEXT_DEPENDENCY_2'))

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

        // 3. Nested fold compression via targetIds mixing foldId + placementId
        const res3 = await sumRoute.fetch(
          new Request('http://localhost/api/context-os.summarize', {
            method: 'POST',
            body: JSON.stringify({
              sessionId: sid,
              targetIds: [oldFoldId, pPre],
            }),
          }),
        )
        assert.equal(res3.status, 200)
        const json3 = (await res3.json()) as Record<string, unknown>
        assert.equal(json3['ok'], true)
        assert.equal(json3['targetCount'], 2)
        const call3Msgs = capturedCalls[2] as Array<{ content: Array<{ text?: string }> }>
        const prompt3 = call3Msgs[call3Msgs.length - 1]!.content[0]!.text ?? ''
        assert.ok(prompt3.includes('EARLIER_FOLD_SUMMARY_ONLY'))
        assert.ok(prompt3.includes('PREFIX_CONTEXT_MARKER'))
        assert.ok(!prompt3.includes('SECRET_HIDDEN_OLD_TEXT'))
      } finally {
        dispose()
        manager.close()
      }
    })
  })

  it('Phase 4 E2E #6: hot-path materialize() converts multi-message context with ZERO store.getGraph() calls', () => {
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
