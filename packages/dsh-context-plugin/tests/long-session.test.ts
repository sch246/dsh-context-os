import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, type TestContext } from 'node:test'
import { SqliteContextBackend } from '@dsh-context-os/context-store'
import { DshContextManager } from '../src/manager.ts'
import { registerContextHttpRoutes } from '../src/http.ts'

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'ctx-load-'))
  const manager = new DshContextManager(root)
  t.after(() => {
    manager.close()
    rmSync(root, { recursive: true, force: true })
  })
  const sessionId = 'long'
  const request = () => manager.materialize({ sessionId, provider: 'test', model: 'test', renderedSystemPrompt: 'system' })
  request()
  const store = manager.getStore(sessionId)
  return { manager, store, sessionId, request }
}

it('loads tool history once per projection and keeps the chat response independent of the full graph', async t => {
  const { manager, store, sessionId, request } = fixture(t)
  const image = { type: 'image', data: 'sample' }
  const ids = Array.from({ length: 24 }, (_, i) => 'tool' + i)
  store.applyOps(ids.flatMap(id => [
    {
      type: 'node.create' as const, kind: 'tool-exchange' as const, id, title: id,
      toolExchange: {
        calls: [{ callId: id, name: 'read', arguments: '{}' }],
        results: [{ callId: id, name: 'read', content: id }],
      },
      toolMeta: { [id]: { contentBlocks: [{ type: 'text', text: id }, ...(id === ids[0] ? [image] : [])] } },
    },
    { type: 'placement.append' as const, id: 'p' + id, nodeId: id },
  ]))
  const reads = t.mock.method(SqliteContextBackend.prototype, 'getAllBodyFileRecords')
  const tools = request().messages.filter(m => m.role === 'tool')
  assert.equal(tools.length, ids.length)
  assert.deepEqual(tools[0]!.content[1], image)
  assert.ok(reads.mock.callCount() <= 1)

  const routes = new Map()
  registerContextHttpRoutes({ fetch: { register(route) {
    routes.set(route.path, route.fetch)
    return () => routes.delete(route.path)
  } } }, manager)
  const load = async (suffix: string) => {
    const res = await routes.get('/api/context-os.state')(new Request('http://localhost/api/context-os.state?sessionId=long' + suffix))
    assert.equal(res.status, 200)
    return res.json()
  }
  const full = await load('')
  const chat = await load('&view=chat')
  assert.equal(chat.graph, undefined)
  assert.deepEqual(chat.activeCursor, full.graph.activeCursor)
  assert.deepEqual(chat.budget, full.budget)
  assert.equal(chat.chain.length, ids.length + 1)
  assert.deepEqual(chat.chain[1].toolMeta.tool0.contentBlocks[1], image)
  assert.equal(chat.chain[2].toolMeta.tool1.contentBlocks, undefined)
  assert.equal(chat.chain[2].body.toolExchange.results[0].content, 'tool1')
  assert.equal(full.chain[2].toolMeta.tool1.contentBlocks[0].text, 'tool1')
  for (const read of [
    () => manager.inspectContextMap(sessionId),
    () => manager.buildSummarizeMessages(sessionId, ['ptool1', 'ptool2']),
    () => manager.buildWorkspaceGlobalTree().sessions[0]!.tree,
  ]) {
    reads.mock.resetCalls()
    assert.ok(read())
    assert.equal(reads.mock.callCount(), 1)
  }
})

it('refreshes a warm view after equal-length external edits, branch switches and undo', t => {
  const { manager, store, sessionId } = fixture(t)
  store.applyOps([
    { type: 'node.create', id: 'a', kind: 'user', title: 'a', text: 'before' },
    { type: 'placement.append', id: 'pa', nodeId: 'a' },
    { type: 'node.create', id: 'b', kind: 'user', title: 'b', text: 'second' },
    { type: 'placement.append', id: 'pb', nodeId: 'b', parentId: 'p_system', moveCursor: false },
  ])
  const file = store.getNodeFilePath('a')!
  const text = () => manager.getWorkspaceViewState(sessionId, undefined, 'chat').chain.at(-1)?.body.text
  utimesSync(file, 100, 100)
  assert.equal(text(), 'before')
  assert.equal(text(), 'before')
  writeFileSync(file, 'edited')
  utimesSync(file, 100, 100)
  assert.equal(text(), 'edited')
  assert.equal(text(), 'edited')
  store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: 'pb' } })
  assert.equal(text(), 'second')
  store.undo()
  assert.equal(text(), 'edited')
  const tree = manager.buildWorkspaceGlobalTree().sessions[0]!.tree!
  for (const p of tree.placements) assert.equal(p.tipPlacementId, store.findBranchTip(p.placementId))
})
