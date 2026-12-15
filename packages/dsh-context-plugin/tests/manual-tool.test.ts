import assert from 'node:assert/strict'
import { it } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshContextManager } from '../src/manager.ts'
import { registerContextHttpRoutes } from '../src/http.ts'

it('runs only one manual call for an editable idle session without changing its revision', async t => {
  const root = mkdtempSync(join(tmpdir(), 'manual-tool-'))
  const manager = new DshContextManager(root)
  t.after(() => { manager.close(); rmSync(root, { recursive: true, force: true }) })
  const routes = new Map()
  const agent = { id: 's', status: 'idle' }
  manager.materialize({ sessionId: 's', provider: 'test', model: 'test', renderedSystemPrompt: 'Test' })
  const store = manager.getStore('s')
  const revision = store.getRevision()
  let count = 0
  const start = Promise.withResolvers<void>()
  const finish = Promise.withResolvers<void>()
  registerContextHttpRoutes({ fetch: { register(route) {
    routes.set(route.path, route.fetch)
    return () => {}
  } } }, manager, {
    getAgent: () => agent,
    async runTool(current, name, args) {
      assert.equal(current, agent)
      assert.equal(name, 'echo')
      assert.equal(args, '{"value":1}')
      count++
      start.resolve()
      await finish.promise
      return { content: 'one', isError: false }
    },
  })
  const request = (override = {}) => routes.get('/api/context-os.runTool')(new Request('http://localhost/api/context-os.runTool', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId: 's', name: 'echo', arguments: '{"value":1}', ...override }),
  }))
  assert.equal((await request({readOnly:true})).status, 403)
  assert.equal((await request({isAcp:true})).status, 403)
  agent.status = 'running'
  assert.equal((await request()).status, 409)
  agent.status = 'idle'
  const first = request()
  await start.promise
  assert.equal((await request()).status, 409)
  finish.resolve()
  assert.deepEqual(await (await first).json(), { ok: true, content: 'one', isError: false })
  assert.equal(count, 1)
  assert.equal(store.getRevision(), revision)
})
