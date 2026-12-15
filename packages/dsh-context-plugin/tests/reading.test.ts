import { it, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, appendFileSync, existsSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import { hashContent, SqliteContextBackend, type ContextWorkspaceGraph, type ContextNodeMeta } from '@dsh-context-os/context-store'
import { DshContextManager } from '../src/manager.ts'
import { createContextTools } from '../src/tools.ts'

const cwd = '/work/demo'
function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), 'context-read-'))
  const root = join(home, 'context-workspaces')
  const manager = new DshContextManager(root, undefined, undefined, { readOnly: true })
  const tools = createContextTools(manager)
  const call = (name: string, args: object = {}, session: { id: string; header?: { cwd: string } } = { id: 'observer', header: { cwd } }) =>
    tools.find(tool => tool.name === name)!.execute(args as never, { agent: { session } })
  const execute = async (name: string, args: object = {}) => (await call(name, args)).data as any
  t.after(() => { manager.close(); rmSync(home, { recursive: true, force: true }) })
  const files = () => readdirSync(home, { recursive: true, encoding: 'utf8' }).sort().flatMap(name => {
    const path = join(home, name)
    const stat = statSync(path)
    return stat.isDirectory() ? [name] : [[name, stat.mtimeMs, hashContent(readFileSync(path).toString('base64'))]]
  })
  function log(id: string, parent?: string, compressed = true, project = cwd) {
    const dir = join(home, 'sessions', '--work-demo--', id)
    mkdirSync(dir, { recursive: true })
    const path = join(dir, 'session.v4.jsonl' + (compressed ? '.zstd' : ''))
    const write = (event: object) => {
      const raw = JSON.stringify(event) + '\n'
      appendFileSync(path, compressed ? zstdCompressSync(Buffer.from(raw)) : raw)
    }
    write({ type: 'session', id, cwd: project, parentSession: parent, delegationDepth: parent ? 1 : 0 })
    write({ type: 'session/title', data: { title: `Recorded ${id}` } })
    const add = (seq: number, text: string, origin: string, source = 'user') => write({ type: 'user/message', seq, time: seq,
      data: { role: 'user', id: origin, source: { kind: source }, content: [{ type: 'text', text }] } })
    add(1, 'first 🐈 request', 'shared')
    return { add, write, path }
  }
  return { root, manager, call, execute, log, files }
}

function graph(manager: DshContextManager) {
  const node = (id: string, kind: ContextNodeMeta['kind'], extra: Partial<ContextNodeMeta> = {}): ContextNodeMeta =>
    ({ id, title: id, kind, createdAt: 1, updatedAt: 1, ...extra })
  const data: ContextWorkspaceGraph = {
    id: 'db', projectRoot: cwd, title: 'In progress', version: 1, revision: 1, nextSlotSeq: 16,
    activeCursor: { kind: 'placement', placementId: 'a' },
    placements: {
      root: { id: 'root', nodeId: 'group', parentId: null, slotId: 'c1', createdAt: 1 },
      a: { id: 'a', nodeId: 'left', parentId: 'root', slotId: 'c2', createdAt: 2 },
      b: { id: 'b', nodeId: 'right', parentId: 'root', slotId: 'c3', createdAt: 3 },
    },
    slices: { lens: { id: 'lens', nodeIds: ['left'], itemSlotIds: ['c9'], title: 'lens', createdAt: 1, updatedAt: 1 } },
    nodes: {
      group: node('group', 'container', { children: ['summary', 'inner', 'pin'], childSlotIds: ['c4', 'c5', 'c6'],
        compression: { summarySlotId: 'c4', frozenSlotIds: ['c5'] } }),
      summary: node('summary', 'context', { inlineText: 'outer summary' }),
      inner: node('inner', 'container', { children: ['second', 'u'], childSlotIds: ['c7', 'c8'],
        compression: { summarySlotId: 'c7', frozenSlotIds: ['c8'] } }),
      second: node('second', 'context', { inlineText: 'inner summary' }),
      u: node('u', 'user', { origin: { messageId: 'shared' }, bodyFile: 'nodes/u.md' }),
      pin: node('pin', 'user', { inlineText: 'kept', pinned: true }),
      left: node('left', 'assistant', { inlineText: 'left answer' }),
      right: node('right', 'assistant', { inlineText: 'right answer' }),
    },
  }
  mkdirSync(manager.rootDir, { recursive: true })
  SqliteContextBackend.create(manager.getWorkspaceDir('db'), data, new Map([['u', { text: 'first 🐈 request' }]])).close()
}

it('browses recent native sessions without initializing a store and refreshes a previous position', async t => {
  const { root, execute, log, files } = setup(t)
  const main = log('main')
  log('child', 'main', false)
  log('collision', undefined, true, '/work-demo')
  const before = files()
  const list = await execute('context_sessions', { main: true })
  assert.equal(list.total, 1)
  assert.deepEqual(list.sessions[0].children, ['child'])
  const results = await execute('context_read', { query: 'FIRST', kinds: ['user'] })
  assert.equal(results.total, 1)
  assert.deepEqual([results.rows[0].ref, ...results.rows[0].alsoAt].sort(), ['child#e1', 'main#e1'])
  assert.deepEqual(files(), before)
  assert.equal(existsSync(root), false)
  main.add(2, 'reminder', 'injection', 'dsh-awareness')
  main.write({ type: 'assistant/message', seq: 3, data: { message: { role: 'assistant', content: [{ type: 'text', text: 'New answer' }] } } })
  const fresh = await execute('context_read', { from: ['main#e1'], around: 2 })
  assert.deepEqual(fresh.rows.map((r: any) => r.kind), ['user', 'context', 'assistant'])
  assert.equal(fresh.rows[2].text, 'New answer')
})

it('opens nested frozen groups, forks and slices, keeping the workspace and native logs untouched', async t => {
  const { manager, execute, log, files } = setup(t)
  graph(manager)
  log('db').add(2, 'removed from the graph', 'deleted')
  log('old')
  const before = files()
  const list = await execute('context_sessions')
  assert.equal(list.sessions.find((s: any) => s.id === 'db').branches, 2)
  const page = await execute('context_read', { from: ['db', 'old'], kinds: ['user', 'summary'] })
  assert.deepEqual(page.rows.map((r: any) => r.text), ['outer summary', 'inner summary', 'first 🐈 request', 'kept'])
  const user = page.rows[2]
  assert.equal(user.frozen, true)
  assert.deepEqual(user.alsoAt, ['old#e1'])
  assert.equal(user.group, 'db#p:root/c5')
  const inner = await execute('context_read', { from: [user.group] })
  assert.deepEqual(inner.rows.map((r: any) => r.kind), ['container', 'summary', 'user'])
  assert.ok(inner.rows.every((r: any) => r.frozen))
  const pin = await execute('context_read', { from: ['db#p:root/c6'], around: 1 })
  assert.deepEqual(pin.rows.map((r: any) => r.text), ['first 🐈 request', 'kept', 'left answer', 'right answer'])
  assert.deepEqual(pin.rows[1].next, ['db#p:a', 'db#p:b'])
  assert.equal(pin.rows[3].active, false)
  assert.equal((await execute('context_read', { from: ['db#s:lens/c9'] })).rows[0].text, 'left answer')
  assert.equal((await execute('context_read', { query: 'removed from the graph' })).total, 0)
  assert.deepEqual(files(), before)
})

it('keeps the hit visible between long neighbours and lets the same ref reopen the full original', async t => {
  const { log, execute } = setup(t)
  const { add } = log('long')
  add(2, 'a'.repeat(2000), 'before')
  const full = 'b'.repeat(3000) + 'needle' + 'c'.repeat(3000)
  add(3, full, 'hit')
  add(4, 'd'.repeat(2000), 'after')
  const page = await execute('context_read', { query: 'NEEDLE', around: 1, budget: 240 })
  assert.equal(page.rows.length, 3)
  assert.equal(page.rows[1].focus, true)
  assert.match(page.rows[1].text, /needle/)
  assert.equal((await execute('context_read', { from: [page.rows[1].ref], budget: 9000 })).rows[0].text, full)
})

it('labels agents, filters before deduplication and round-trips compact refs while retaining full data', async t => {
  const { call, execute, log, files } = setup(t)
  const id = 'session-884e122e-1234-4567-8901-abcdef123456'
  const child = 'c7d3631c-1234-4567-8901-abcdef123456'
  const main = log(id)
  main.add(2, 'later topic\nchanged direction', 'user2')
  main.add(3, 'automatic', 'notice', 'subagent-settled')
  log(child, id).add(2, 'first assignment', 'child-task')
  const before = files()
  const list = await call('context_sessions', { main: true })
  assert.match(list.text, /884e122e.*主会话.*user×2/)
  assert.match(list.text, /近期 › later topic changed direction/)
  assert.ok(!list.text.includes(child))
  const args = { query: 'first', kinds: ['user'], from: [child, id] }
  const all = await call('context_read', args)
  assert.match(all.text, /子代理·user/)
  const read = await call('context_read', { ...args, main: true })
  const data = read.data as any
  assert.equal(data.total, 1)
  assert.equal(data.rows[0].ref, id + '#e1')
  assert.equal(data.rows[0].subagent, false)
  assert.equal(data.rows[0].alsoAt, undefined)
  assert.deepEqual(data.sessions[0].children, [child])
  assert.match(read.text, /\[884e122e#e1\] 主会话·user/)
  assert.doesNotMatch(read.text, /1234-4567|origin|previous|子代理/)
  assert.equal((await execute('context_read', { from: ['884e122e#e1'] })).rows[0].ref, id + '#e1')
  assert.match((await call('context_read', { from: ['884e122e#e3'] })).text, /自动通知/)
  assert.equal((await execute('context_read', { main: true, query: 'assignment' })).total, 0)
  assert.deepEqual(files(), before)
})

it('uses stored projectRoot without opening a store and counts frozen user originals without graph materialization', async t => {
  const { manager, call, files } = setup(t)
  graph(manager)
  const before = files()
  const inspect = t.mock.method(SqliteContextBackend, 'inspectGraph')
  const getStore = t.mock.method(manager, 'getStore')
  const list = await call('context_sessions', {}, { id: 'db' })
  assert.equal(inspect.mock.callCount(), 0)
  assert.match(list.text, /user×2/)
  assert.match(list.text, /近期 › kept/)
  assert.match((await call('context_read', { from: ['db#p:root/c5/c8'] }, { id: 'db' })).text, /主会话·user·冻结.*组 db#p:root\/c5/)
  await assert.rejects(call('context_sessions', {}, { id: 'unknown' }), /working directory/)
  assert.equal(getStore.mock.callCount(), 0)
  assert.deepEqual(files(), before)
})

it('keeps ambiguous short ids distinct and rejects a continuation after a main filter change', async t => {
  const { log, execute } = setup(t)
  log('session-aaaa0000-1')
  log('session-aaaa0000-2')
  const list = await execute('context_sessions')
  assert.ok(list.sessions.every((s: any) => s.id === s.label))
  await assert.rejects(execute('context_read', { from: ['aaaa0000'] }), /ambiguous/)
  const args = { from: ['session-aaaa0000-1'], budget: 4 }
  const first = await execute('context_read', args)
  await assert.rejects(execute('context_read', { ...args, main: true, cursor: first.nextCursor }), /Stale/)
})

it('reassembles Unicode pages and notices replaced content and missing positions', async t => {
  const { execute, log } = setup(t)
  const a = log('a', undefined, false)
  const args = { from: ['a'], budget: 7 }
  const first = await execute('context_read', args)
  assert.equal(first.rows[0].text, 'first ')
  const second = await execute('context_read', { ...args, cursor: first.nextCursor, budget: 100 })
  assert.equal(second.rows[0].text, '🐈 request')
  assert.equal(second.nextCursor, null)
  writeFileSync(a.path, readFileSync(a.path, 'utf8').replace('first', 'changed'))
  await assert.rejects(execute('context_read', { ...args, cursor: first.nextCursor }), /Stale/)
  assert.equal((await execute('context_read', { from: ['a#e123'] })).warnings.length, 1)
})

it('reads committed WAL pages, refreshed edits and the same graph after checkpoint without touching WAL/SHM', async t => {
  const { manager, execute, files } = setup(t)
  graph(manager)
  const store = manager.getStore('db')
  for (const text of ['step one', 'step two']) {
    const current = store.getGraph().placements.a!.nodeId
    store.applyOp({ type: 'node.edit', nodeId: current, placementId: 'a', text })
    const updated = store.getGraph().placements.a!.nodeId
    assert.equal(store.getNodeBody(updated)?.text, text)
    assert.equal(SqliteContextBackend.inspectGraph(store.dir).placements.a!.nodeId, updated)
    assert.ok(statSync(join(store.dir, 'context.sqlite-wal')).size > 32)
    const before = files()
    const revision = store.getRevision()
    assert.equal((await execute('context_read', { from: ['db#p:a'] })).rows[0].text, text)
    assert.deepEqual(files(), before)
    assert.equal(store.getRevision(), revision)
  }
  manager.close()
  const before = files()
  assert.equal((await execute('context_read', { from: ['db#p:a'] })).rows[0].text, 'step two')
  assert.deepEqual(files(), before)
})
