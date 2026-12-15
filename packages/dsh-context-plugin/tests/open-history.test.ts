import { it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshContextManager } from '../src/manager.ts'
import { registerContextHttpRoutes } from '../src/http.ts'

it('opens native history once, leaving GET, blank, running and external sessions alone', async t => {
  const root = mkdtempSync(join(tmpdir(), 'history-test-'))
  const manager = new DshContextManager(root, { inspect: async sessionId => ({ sessionId, isAcp: sessionId === 'external' }) })
  t.after(() => { manager.close(); rmSync(root, { recursive: true, force: true }) })
  let reads = 0
  const routes = new Map()
  registerContextHttpRoutes({ fetch: { register(route) {
    routes.set(route.path, route.fetch)
    return () => {}
  } } }, manager, {
    getAgent: id => ({ id, status: id === 'busy' ? 'running' : 'idle' }),
    async readActiveHistory() {
      reads++
      return { cwd: undefined, messages: [
        { id: 's', role: 'system', content: [{ type: 'text', text: 'system' }], source: { kind: 'system-prompt' } },
        { id: 'u', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } },
      ] }
    },
  })
  const open = async (id: string, method = 'POST') => {
    const res = await routes.get('/api/context-os.state')(new Request('http://localhost/api/context-os.state?view=chat&sessionId=' + id, { method }))
    assert.equal(res.status, 200)
    return res.json()
  }
  assert.equal((await open('native', 'GET')).exists, false)
  for (const id of ['external', 'empty&blank=1', 'busy']) assert.equal((await open(id)).exists, false)
  assert.equal(reads, 0)
  const [a, b] = await Promise.all([open('native'), open('native')])
  assert.equal(a.exists, true)
  assert.equal(a.revision, b.revision)
  assert.equal((await open('native')).revision, a.revision)
  assert.equal(reads, 1)
  const request = manager.materialize({ sessionId: 'native', provider: 'test', model: 'test', renderedSystemPrompt: 'system' })
  assert.deepEqual(request.messages.map(m => m.content[0]?.text), ['system', 'hello'])
})
