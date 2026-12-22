import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, statSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import { randomBytes } from 'node:crypto'
import zlib, { gunzipSync, zstdCompressSync } from 'node:zlib'
import { registerNodeTreeRoutes } from '../src/http.js'
import { clearGraphCaches, encodeWorkspace, sessionTree, scanWorkspace } from '../src/graph.js'

function setup(t) {
  const previous = process.env.DSH_HOME
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'node-tree-test-'))
  process.env.DSH_HOME = home
  clearGraphCaches()
  t.after(() => {
    clearGraphCaches()
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
    assert.equal(realpathSync(home), home)
    rmSync(home, { recursive: true })
  })
  const workspace = join(home, 'workspace')
  const sid = 'session-fixture'
  const log = join(home, 'sessions', encodeWorkspace(workspace), sid, 'session.v4.jsonl.zstd')
  mkdirSync(dirname(log), { recursive: true })
  function update(title) {
    const records = [
      { type: 'session', id: sid, cwd: workspace },
      { type: 'session/title', data: { title } },
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: { turn: 1, id: 'user', text: 'question' } },
      ...Array.from({ length: 24 }, (_, i) => ({ type: 'tool/call', data: { turn: 1, callId: `call-${i}`, name: 'example', arguments: 'input' } })),
      { type: 'assistant/message', data: { turn: 1, content: 'answer' } },
    ]
    writeFileSync(log, Buffer.concat(records.map((event, i) => zstdCompressSync(JSON.stringify(i ? {
      type: event.type, seq: i, time: i * 1000, data: event.data,
    } : event) + '\n'))))
  }
  update('before')
  const routes = new Map()
  const dispose = registerNodeTreeRoutes({ fetch: { register(route) { routes.set(route.path, route.fetch) } } })
  t.after(dispose)
  const url = route => `/api/dsh-node-tree.${route}?sessionId=${sid}&workspace=${encodeURIComponent(workspace)}`
  const get = (route, headers = {}, extra = '') => routes.get(url(route).split('?')[0])(new Request('http://localhost' + url(route) + extra, { headers }))
  return { home, sid, workspace, get, update, routes, url }
}

test('all routes revalidate unchanged representations on refresh, including weak and list tags', async t => {
  const { get, update, workspace, sid } = setup(t)
  for (const route of ['workspaces', 'graph', 'session-tree']) {
    const response = await get(route)
    assert.equal(response.status, 200)
    const tag = response.headers.get('etag')
    assert.match(tag, /^W\/".+"$/)
    for (const value of [tag, `"other", ${tag.slice(2)}`, '*']) {
      const hit = await get(route, { 'if-none-match': value }, '&refresh=1')
      assert.equal(hit.status, 304)
      assert.equal(hit.body, null)
      assert.equal(hit.headers.get('etag'), tag)
      assert.equal(hit.headers.get('cache-control'), 'no-cache')
    }
  }
  assert.equal(scanWorkspace(workspace), scanWorkspace(workspace, { refresh: true }))
  assert.equal(sessionTree(sid).placements, sessionTree(sid, { refresh: true }).placements)
  const old = (await get('graph')).headers.get('etag')
  update('different title')
  const changed = await get('graph', { 'if-none-match': old })
  assert.equal(changed.status, 200)
  assert.equal((await changed.json()).nodes[1].title, 'different title')
})

test('gzip negotiates q=0, threshold, variant ETags, compact and full tree shape', async t => {
  const { get, sid } = setup(t)
  const raw = await get('session-tree', { 'accept-encoding': 'br, gzip;q=0' })
  assert.equal(raw.headers.get('content-encoding'), null)
  const text = await raw.text()
  const compressed = await get('session-tree', { 'accept-encoding': 'GZip;q=0.8, br' })
  assert.equal(compressed.headers.get('vary'), 'Accept-Encoding')
  assert.equal(compressed.headers.get('content-encoding'), 'gzip')
  assert.equal(compressed.headers.get('etag'), raw.headers.get('etag'))
  assert.equal(gunzipSync(await compressed.arrayBuffer()).toString(), text)
  assert.equal((await get('workspaces', { 'accept-encoding': 'gzip' })).headers.get('content-encoding'), null)
  const full = await get('session-tree', {}, '&full=1')
  const original = await full.text()
  assert.equal(original, JSON.stringify(sessionTree(sid)))
  assert.ok(text.length < original.length * 0.8)
  const children = tree => JSON.parse(tree).placements.flatMap(p => p.containerChildren).map(c => [c.key, c.slotId, c.title, c.summary, c.callId, c.totalTokens])
  assert.ok(children(text).length >= 24)
  assert.deepEqual(children(text), children(original))
})

test('real HTTP fetch transparently decodes gzip, then receives bodyless 304', async t => {
  const { routes, url } = setup(t)
  const server = createServer(async (req, res) => {
    const response = await routes.get(req.url.split('?')[0])(req)
    res.writeHead(response.status, Object.fromEntries(response.headers))
    res.end(Buffer.from(await response.arrayBuffer()))
  })
  server.listen(0, 'localhost')
  t.after(() => server.close())
  await once(server, 'listening')
  const endpoint = `http://localhost:${server.address().port}${url('session-tree')}`
  const response = await fetch(endpoint)
  assert.equal(response.headers.get('content-encoding'), 'gzip')
  assert.ok((await response.json()).placements.length)
  const hit = await fetch(endpoint, { headers: { 'if-none-match': response.headers.get('etag') } })
  assert.equal(hit.status, 304)
  assert.equal(await hit.text(), '')
})

test('a WAL-only context commit invalidates both graph and tree before TTL', async t => {
  const { get, home, sid } = setup(t)
  const file = join(home, 'context-workspaces', sid, 'context.sqlite')
  mkdirSync(dirname(file), { recursive: true })
  // The only writer is the synthetic fixture owner, never an external DB.
  const writer = new DatabaseSync(file)
  try {
    writer.exec(`pragma journal_mode=wal; pragma wal_autocheckpoint=0;
      create table placements(id text, node_id text, created_at integer, parent_id text);
      insert into placements values('first','n1',1,null);`)
    const before = statSync(file)
    const graph = await get('graph')
    const tree = await get('session-tree')
    assert.equal((await tree.json()).placements.length, 1)
    writer.exec("insert into placements values('next','n2',2,'first')")
    assert.equal(statSync(file).mtimeMs, before.mtimeMs)
    for (const [route, previous] of [['graph', graph], ['session-tree', tree]]) {
      const changed = await get(route, { 'if-none-match': previous.headers.get('etag') }, '&refresh=1')
      assert.equal(changed.status, 200)
      const data = await changed.json()
      assert.equal(route === 'graph' ? data.nodes[1].placementCount : data.placements.length, 2)
    }
  } finally { writer.close() }
})

test('large workspace graph reads frame headers, then only the opened session materializes and caches its timeline', t => {
  const { home, workspace, sid } = setup(t)
  const ids = [sid, ...Array.from({ length: 64 }, (_, i) => `fixture-${i}`)]
  const frame = event => zstdCompressSync(JSON.stringify(event) + '\n')
  const event = (seq, type, data) => frame({ seq, time: seq * 1000, type, data })
  // Keep the compressed log large too: a repeated string fits in a tiny prefix.
  const payload = randomBytes(512 * 1024).toString('base64')
  const body = [
    event(2, 'turn/start', { turn: 1 }),
    event(3, 'user/message', { turn: 1, id: 'user', text: 'question' }),
    event(4, 'tool/call', { turn: 1, callId: 'bulk', name: 'example', arguments: payload }),
    event(5, 'tool/call', { turn: 1, callId: 'tail', name: 'example', arguments: 'input' }),
    event(6, 'assistant/message', { turn: 1, content: 'answer' }),
  ]
  for (const id of ids) {
    const dir = join(home, 'sessions', encodeWorkspace(workspace), id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'session.v4.jsonl.zstd'), Buffer.concat([
      frame({ type: 'session', id, cwd: workspace, model: 'example', parentSession: id === sid ? null : sid }),
      event(1, 'session/title', { title: `Title ${id}` }),
      ...body,
    ]))
  }

  let decoded = 0
  const decompress = zlib.zstdDecompressSync
  t.after(() => {
    zlib.zstdDecompressSync = decompress
    syncBuiltinESMExports()
  })
  zlib.zstdDecompressSync = (...args) => {
    const result = decompress(...args)
    decoded += (Buffer.isBuffer(result) ? result : result.buffer).length
    return result
  }
  syncBuiltinESMExports()

  const sessions = scanWorkspace(workspace).nodes.filter(n => n.kind === 'session')
  assert.equal(sessions.length, ids.length)
  assert.ok(decoded < payload.length, `graph decoded ${decoded} bytes`)
  for (const node of sessions) {
    assert.equal(node.title, `Title ${node.id}`)
    assert.equal(node.model, 'example')
    assert.equal(node.parentId, node.id === sid ? 'WORKSPACE_ROOT' : sid)
    assert.equal(node.summaryPending, true)
    assert.equal(node.hasTimeline, true)
    assert.equal(node.timelineSource, 'session-log')
  }

  decoded = 0
  const { placements } = sessionTree(sid)
  assert.ok(placements.some(p => p.containerChildren?.some(c => c.callId === 'tail')))
  assert.ok(decoded >= payload.length && decoded < 2 * payload.length, `tree decoded ${decoded} bytes`)
  decoded = 0
  assert.equal(sessionTree(sid).placements, placements)
  const hydrated = scanWorkspace(workspace)
  assert.equal(hydrated.stats.pending, ids.length - 1)
  assert.equal(hydrated.nodes.find(n => n.id === sid).placementCount, placements.length)
  assert.equal(decoded, 0)
  const active = scanWorkspace(workspace, { activeSessionId: ids[1] })
  assert.equal(active.stats.pending, ids.length - 2)
  assert.equal(active.nodes.find(n => n.id === ids[1]).placementCount, placements.length)
})

test('ACP sidecar WAL-only updates invalidate both layers, including display fallback', async t => {
  const { get, home, sid } = setup(t)
  const file = join(home, 'dsh-acp', 'sidecar.sqlite')
  mkdirSync(dirname(file), { recursive: true })
  const writer = new DatabaseSync(file)
  try {
    writer.exec(`pragma journal_mode=wal; pragma wal_autocheckpoint=0;
      create table activity_journal(dsh_session_id text, activity_id text, prompt_anchor_message_id text,
        activity_seq integer, revision_seq integer, time integer, kind text, status text,
        raw_detail text, display_detail text);`)
    const graph = await get('graph')
    const tree = await get('session-tree')
    const before = statSync(file)
    writer.prepare(`insert into activity_journal values(?, 'acp:part:extra:0', 'user', 1, 1,
      3500, 'other', 'completed', '{}', ?)`).run(sid, 'display-only result')
    assert.equal(statSync(file).mtimeMs, before.mtimeMs)
    const next = await get('session-tree', { 'if-none-match': tree.headers.get('etag') })
    assert.equal(next.status, 200)
    assert.match(await next.text(), /display-only result/)
    assert.equal((await get('graph', { 'if-none-match': graph.headers.get('etag') })).status, 200)
  } finally { writer.close() }
})
