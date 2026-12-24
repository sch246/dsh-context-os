import { it, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, type DshContextManager } from '../src/index.ts'

function host(t: TestContext) {
  const rootDir = mkdtempSync(join(tmpdir(), 'acp-routing-'))
  const hooks = new Map()
  const routes = new Map()
  const selected = { provider: 'remote', model: 'm' }
  const header = { agentPreset: 'standard' }
  const agent = { session: { id: 's', header }, model: { current: () => selected } }
  const services = new Map<string, unknown>([
    ['agents', { get: () => agent }],
    ['dshAcp', { ownedProviderRoutes: async () => ({ providers: ['remote'], historicalProviders: ['acp-local'] }) }],
  ])
  apply({
    provide: (name, value) => { services.set(name, value) },
    get: name => services.get(name),
    on: (name, hook) => { hooks.set(name, hook) },
    tools: { register: () => () => {} },
    effect: fn => { const dispose = fn(); if (dispose) t.after(dispose) },
    connection: { fetch: { register(route) { routes.set(route.path, route.fetch); return () => {} } } },
  }, { rootDir })
  const manager = services.get('contextProvider') as DshContextManager
  t.after(() => rmSync(rootDir, { force: true, recursive: true }))
  const step = async () => {
    await hooks.get('agent/pre-step')?.({ agent, modelSelection: selected }, async () => ({ kind: 'enter' }))
    return manager.handlesSession('s')
  }
  const run = () => routes.get('/api/context-os.run')(new Request('http://localhost/api/context-os.run', {
    method: 'POST', body: JSON.stringify({ sessionId: 's' }),
  }))
  return { services, hooks, selected, header, manager, step, run }
}

it('bypasses projection on the first registered ACP request and follows live switches both ways', async t => {
  const { selected, header, manager, step, run } = host(t)
  assert.equal(await step(), false)
  assert.equal((await run()).status, 403)
  assert.equal(manager.hasWorkspace('s'), false)
  selected.provider = 'acp-local'
  selected.model = 'acp-choice'
  header.agentPreset = 'my-acp-template'
  assert.equal(await step(), true)
  assert.equal(manager.resolveSessionCapabilities('s', { sessionId: 's', agentPreset: 'acp-custom' }).driver, 'legacy')
  manager.getStore('s')
  selected.provider = 'remote'
  assert.equal(await step(), false)
  assert.equal((await run()).status, 403)
  selected.provider = 'agy-cli'
  assert.equal(await step(), true)
  assert.equal(manager.resolveSessionCapabilities('s').editable, true)
})

it('reads the persisted next selection before opening history or allowing writes', async t => {
  const { services, manager, run } = host(t)
  services.delete('agents')
  services.set('sessionPersistence', { stat: async () => ({ header: { agentPreset: 'standard' } }) })
  let disposed = 0
  const selection = { next: { provider: 'remote' }, lastUsed: { provider: 'local' } }
  services.set('sessionQuery', { observeSession: async () => ({
    projections: { values: { modelSelection: selection } }, [Symbol.dispose]() { disposed++ },
  }) })
  assert.equal((await run()).status, 403)
  assert.equal(manager.hasWorkspace('s'), false)
  assert.ok(disposed > 0)
  selection.next.provider = 'local'
  assert.equal((await manager.resolveSessionCapabilitiesAsync('s')).driver, 'legacy')
})

it('updates ownership on route changes and leaves lookalike routes alone without ACP', async t => {
  const { services, hooks, step, selected } = host(t)
  assert.equal(await step(), false)
  services.set('dshAcp', { ownedProviderRoutes: async () => ({ providers: ['another'] }) })
  hooks.get('llm/adapters-updated')()
  assert.equal(await step(), true)
  selected.provider = 'another'
  assert.equal(await step(), false)
  services.delete('dshAcp')
  hooks.get('llm/adapters-updated')()
  assert.equal(await step(), true)
})

it('uses the step selection even if another model is already queued for the following request', async t => {
  const { hooks, manager, selected, step } = host(t)
  await hooks.get('agent/pre-step')({ agent: { session: { id: 's' } }, modelSelection: { ...selected } }, async () => {
    selected.provider = 'local'
    return { kind: 'enter' }
  })
  assert.equal(manager.handlesSession('s'), false)
  assert.equal(await step(), true)
})

it('routes cold manual compaction by selection without consuming a different in-flight step', async t => {
  const { services, hooks, manager } = host(t)
  const acp = services.get('dshAcp') as { agentSessionSnapshot?: () => Promise<unknown> }
  let reads = 0
  let availableCommands: { name: string }[] | undefined
  acp.agentSessionSnapshot = async () => { reads++; return { availableCommands } }
  assert.equal(await manager.resolveCompaction('s', 'remote', true), 'external')
  availableCommands = [{ name: 'plan' }]
  assert.equal(await manager.resolveCompaction('s', 'remote', true), 'unsupported')
  availableCommands = [{ name: '/Compact' }]
  assert.equal(await manager.resolveCompaction('s', 'remote', true), 'external')
  await hooks.get('agent/pre-step')({ agent: { session: { id: 's' } }, modelSelection: { provider: 'local' } },
    async () => ({ kind: 'enter' }))
  assert.equal(await manager.resolveCompaction('s', 'remote', false), 'external')
  assert.equal(manager.handlesSession('s'), true)
  assert.equal(await manager.resolveCompaction('s', 'acp-local', true), 'provider')
  assert.equal(reads, 3)
  acp.agentSessionSnapshot = async () => { hooks.get('llm/adapters-updated')(); return {} }
  assert.equal(await manager.resolveCompaction('s', 'remote', true), 'unavailable')
})

it('fails closed for numeric auto-compaction when dshAcp route registry is unavailable or provider looks like ACP', async t => {
  const { services, hooks, manager, selected, header } = host(t)
  manager.setAutoCompactThresholdTokens(1)
  let compactCalls = 0
  const origCompact = manager.compactSession.bind(manager)
  manager.compactSession = (async (...args: Parameters<typeof origCompact>) => {
    compactCalls += 1
    return origCompact(...args)
  }) as typeof manager.compactSession

  // Case 1: dshAcp service exists without ownedProviderRoutes -> fail closed symmetrically everywhere
  services.set('dshAcp', {})
  hooks.get('llm/adapters-updated')()
  selected.provider = 'remote'
  await hooks.get('agent/pre-step')({ agent: { session: { id: 's', header } }, modelSelection: { ...selected } }, async () => ({ kind: 'enter' }))
  assert.equal(compactCalls, 0)
  assert.equal((await manager.inspectHostSession('s'))?.isAcp, true)
  assert.equal((await manager.resolveSessionCapabilitiesAsync('s')).driver, 'acp')
  assert.equal(await manager.resolveCompaction('s', 'remote', false), 'unavailable')

  // Case 2: dshAcp not yet mounted, provider starts with acp- -> fail closed
  services.delete('dshAcp')
  hooks.get('llm/adapters-updated')()
  selected.provider = 'acp-antigravity'
  await hooks.get('agent/pre-step')({ agent: { session: { id: 's', header } }, modelSelection: { ...selected } }, async () => ({ kind: 'enter' }))
  assert.equal(compactCalls, 0)

  // Case 3: dshAcp not mounted and native provider -> auto-compaction proceeds
  selected.provider = 'leaf'
  await hooks.get('agent/pre-step')({ agent: { session: { id: 's', header } }, modelSelection: { ...selected } }, async () => ({ kind: 'enter' }))
  assert.equal(compactCalls, 1)
})

it('production inspector propagates real stat() failures to HTTP 503 while treating ENOENT as missing (and fails closed if dshAcp lacks routes)', async t => {
  const { services, hooks, run } = host(t)
  services.delete('agents')

  // 1. Real I/O / IPC error must NOT be swallowed by index.ts stat().catch -> HTTP 503 ACP_CHECK_FAILED
  services.set('sessionPersistence', {
    stat: async () => { throw new Error('SQLite I/O error') },
  })
  const ioErrRes = await run()
  assert.equal(ioErrRes.status, 503)
  assert.equal(((await ioErrRes.json()) as { code?: string }).code, 'ACP_CHECK_FAILED')

  // 1b. Storage error containing "does not exist" (e.g. Postgres 42P01) must NOT be misclassified as missing session
  services.set('sessionPersistence', {
    stat: async () => { throw Object.assign(new Error('relation "sessions" does not exist'), { code: '42P01' }) },
  })
  const dbSchemaErrRes = await run()
  assert.equal(dbSchemaErrRes.status, 503)
  assert.equal(((await dbSchemaErrRes.json()) as { code?: string }).code, 'ACP_CHECK_FAILED')

  // 2. Genuine ENOENT with dshAcp having ownedProviderRoutes passes ACP guard (never ACP_CHECK_FAILED)
  services.set('sessionPersistence', {
    stat: async () => { throw Object.assign(new Error('no such file'), { code: 'ENOENT' }) },
  })
  const enoentRes = await run()
  assert.notEqual(((await enoentRes.json()) as { code?: string }).code, 'ACP_CHECK_FAILED')

  // 3. Genuine ENOENT (missing header) when dshAcp lacks ownedProviderRoutes MUST still fail closed with 403
  services.set('dshAcp', {})
  hooks.get('llm/adapters-updated')()
  const missingWithoutRoutes = await run()
  assert.equal(missingWithoutRoutes.status, 403)
})
