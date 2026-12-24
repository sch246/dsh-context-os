import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import { createRunningSessionObserver } from '../src/http.js'
import { parseContextSqliteFile, parseSessionLogAsTree, scanWorkspace, clearGraphCaches } from '../src/graph.js'

const require = createRequire(import.meta.url)

function loadClientHelpers() {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let captured = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) {
          captured = mod.factory((name) => {
            if (name === 'react') {
              return {
                createElement: () => null,
                useState: () => [null, () => {}],
                useEffect: () => {},
                useRef: () => ({ current: null }),
                useMemo: (fn) => fn(),
                useCallback: (fn) => fn,
              }
            }
            return {}
          })
        },
      },
    },
    console,
    Math,
    Date,
    Object,
    Array,
    Map,
    Set,
    WeakMap,
    WeakSet,
    Promise,
    Number,
    String,
    Boolean,
    JSON,
    URL,
    URLSearchParams,
    Error,
    RegExp,
    Intl,
    setTimeout,
    clearTimeout,
  }
  vm.runInNewContext(src, sandbox, { filename: 'client.js' })
  assert.ok(captured && captured.__testHelpers, 'client.js must export __testHelpers')
  return captured.__testHelpers
}

function setupReactDomEnv() {
  const { JSDOM } = require('jsdom')
  const ReactMod = require('react')
  const dom = new JSDOM('<!doctype html><html><body><div id="mount"></div></body></html>', {
    url: 'http://localhost:3082/',
    pretendToBeVisual: true,
  })
  const w = dom.window
  const prev = {
    window: globalThis.window,
    document: globalThis.document,
    navigatorDesc: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
    HTMLElement: globalThis.HTMLElement,
    Element: globalThis.Element,
    Node: globalThis.Node,
    Event: globalThis.Event,
    MouseEvent: globalThis.MouseEvent,
    KeyboardEvent: globalThis.KeyboardEvent,
    CustomEvent: globalThis.CustomEvent,
    MutationObserver: globalThis.MutationObserver,
    ResizeObserver: globalThis.ResizeObserver,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  const raf = (cb) => setTimeout(() => cb(Date.now()), 0)
  const caf = (id) => clearTimeout(id)
  if (!w.ResizeObserver) {
    w.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  }
  w.requestAnimationFrame = raf
  w.cancelAnimationFrame = caf
  Object.assign(globalThis, {
    window: w,
    document: w.document,
    HTMLElement: w.HTMLElement,
    Element: w.Element,
    Node: w.Node,
    Event: w.Event,
    MouseEvent: w.MouseEvent,
    KeyboardEvent: w.KeyboardEvent,
    CustomEvent: w.CustomEvent,
    MutationObserver: w.MutationObserver,
    ResizeObserver: w.ResizeObserver,
    requestAnimationFrame: raf,
    cancelAnimationFrame: caf,
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  Object.defineProperty(globalThis, 'navigator', { value: w.navigator, configurable: true })

  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let captured = null
  w.__ModuleLoader__ = {
    load(mod) {
      captured = mod.factory((name) => {
        if (name === 'react') return ReactMod
        return {}
      })
    },
  }
  new Function('window', src)(w)

  return {
    w,
    helpers: captured.__testHelpers,
    cleanup() {
      dom.window.close()
      for (const [k, v] of Object.entries(prev)) {
        if (k === 'navigatorDesc') {
          if (v) Object.defineProperty(globalThis, 'navigator', v)
          else delete globalThis.navigator
        } else if (v === undefined) delete globalThis[k]
        else globalThis[k] = v
      }
    },
  }
}

test('1. createRunningSessionObserver ignores disposing/stopping agent still present in agents.list()', () => {
  const listeners = new Map()
  const dyingAgent = { session: { id: 'sess-a' }, status: 'running' }
  const secondAgent = { session: { id: 'sess-b' }, status: 'running' }
  const agentsList = [dyingAgent, secondAgent]
  const ctx = {
    get: (name) => (name === 'agents' ? { list: () => agentsList } : undefined),
    on: (evt, fn) => {
      listeners.set(evt, fn)
      return () => listeners.delete(evt)
    },
  }

  const observer = createRunningSessionObserver({ ctx })
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a', 'sess-b'])

  // Simulate host emitting agent/disposed BEFORE removing the agent from agents.list()
  listeners.get('agent/disposed')({ agent: dyingAgent })
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-b'])

  // Simulate host emitting agent/status=idle BEFORE flipping agent.status in agents.list()
  listeners.get('agent/status')({ agent: secondAgent }, 'idle')
  assert.deepEqual(observer.getRunningSessionIds(), [])

  // If a DIFFERENT agent instance for the same session is still running, keep it marked running
  const siblingRunning = { session: { id: 'sess-a' }, status: 'running' }
  agentsList.push(siblingRunning)
  listeners.get('agent/created')({ agent: siblingRunning })
  listeners.get('agent/disposed')({ agent: dyingAgent })
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a'])

  // P2-3: interleaved stops across two agents of the SAME session while BOTH linger in agents.list()
  const a1 = { session: { id: 'sess-multi' }, status: 'running' }
  const a2 = { session: { id: 'sess-multi' }, status: 'running' }
  agentsList.push(a1, a2)
  listeners.get('agent/created')({ agent: a1 })
  listeners.get('agent/created')({ agent: a2 })
  listeners.get('agent/status')({ agent: a1 }, 'idle')
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a', 'sess-multi'])
  listeners.get('agent/disposed')({ agent: a2 })
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a'], 'interleaved stopped agents must both stay suppressed')
  observer.sync()
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a'], 'sync must keep lingering suppressed instances ignored')
  listeners.get('agent/status')({ agent: a1 }, 'running')
  assert.deepEqual(observer.getRunningSessionIds(), ['sess-a', 'sess-multi'])

  observer.dispose()
})

test('2. loadHierarchy avoids caching ok:false or empty snapshots and backs off on errors', async () => {
  const helpers = loadClientHelpers()
  let mode = 'empty'
  let calls = 0
  const warnings = []
  const origWarn = console.warn
  console.warn = (...args) => warnings.push(args.join(' '))

  try {
    const fetcher = helpers.createIntentLinksFetcher({
      fetchImpl: async () => {
        calls += 1
        if (mode === 'empty') {
          return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: { nodes: [] } }) }
        }
        if (mode === 'ok-false') {
          return { ok: true, status: 200, json: async () => ({ ok: false, error: 'backend error' }) }
        }
        if (mode === 'populated') {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              snapshot: {
                nodes: [{ id: 'N-1', title: 'Root Intent', status: 'running' }],
              },
            }),
          }
        }
        return { ok: false, status: 500, json: async () => ({}) }
      },
    })

    // Empty snapshot must NOT be permanently cached
    const h1 = await fetcher.loadHierarchy('/ws/test')
    assert.deepEqual(Object.keys(h1.nodesById), [])
    mode = 'populated'
    const h2 = await fetcher.loadHierarchy('/ws/test')
    assert.equal(calls, 2)
    assert.ok(h2.nodesById['N-1'], 'later populated snapshot must load instead of returning cached empty state')

    // ok:false HTTP 200 must back off and NOT cache
    fetcher.reset()
    calls = 0
    mode = 'ok-false'
    const h3 = await fetcher.loadHierarchy('/ws/test2')
    assert.equal(h3, null)
    assert.equal(fetcher.isDisabled(), true, 'ok:false response must trigger backoff')
    assert.ok(warnings.length >= 1, 'failure must log a warning')

    // P2-1: loadFromSnapshot (via 404 session-links) must skip caching empty snapshots and back off on ok:false
    let snapMode = 'empty'
    let snapCalls = 0
    const linkFetcher = helpers.createIntentLinksFetcher({
      fetchImpl: async (url) => {
        const u = String(url)
        if (u.includes('session-links')) return { ok: false, status: 404, json: async () => ({}) }
        snapCalls += 1
        if (snapMode === 'empty') {
          return { ok: true, status: 200, json: async () => ({ ok: true, snapshot: { nodes: [] } }) }
        }
        if (snapMode === 'ok-false') {
          return { ok: true, status: 200, json: async () => ({ ok: false, error: 'snap failed' }) }
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            snapshot: { nodes: [{ id: 'N-9', title: 'Populated', status: 'running', holder: 'session-1' }] },
          }),
        }
      },
    })
    const emptyLinks = await linkFetcher.load('/ws/snap')
    assert.deepEqual({ ...emptyLinks }, {})
    assert.equal(linkFetcher.peek('/ws/snap'), null, 'empty snapshot links must not be cached')
    assert.equal(linkFetcher.peekHierarchy('/ws/snap'), null, 'empty snapshot hierarchy must not be cached')
    snapMode = 'populated'
    const popLinks = await linkFetcher.load('/ws/snap')
    assert.ok(popLinks['session-1'], 'later populated snapshot must load through loadFromSnapshot')
    assert.ok(linkFetcher.peekHierarchy('/ws/snap')?.nodesById['N-9'])
    assert.ok(snapCalls >= 2)

    linkFetcher.reset()
    snapMode = 'ok-false'
    const badLinks = await linkFetcher.load('/ws/snap-bad')
    assert.equal(badLinks, null)
    assert.equal(linkFetcher.isDisabled(), true, 'loadFromSnapshot ok:false must trigger backoff')
  } finally {
    console.warn = origWarn
  }
})

test('3. Single-frame zstd log larger than 49152B does not fabricate a ghost session node', () => {
  clearGraphCaches()
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-big-zstd-'))
  const prevHome = process.env.DSH_HOME
  try {
    process.env.DSH_HOME = tmpHome
    const ws = '/tmp/big-zstd-ws'
    const wsEncoded = '--tmp-big-zstd-ws--'
    const sessDir = path.join(tmpHome, 'sessions', wsEncoded, 'session-big-1')
    fs.mkdirSync(sessDir, { recursive: true })

    // Create a large single-frame zstd log whose compressed size exceeds 49152B
    const lines = [
      JSON.stringify({
        type: 'session',
        version: 4,
        id: 'session-big-1',
        createdAt: 1700000000000,
        cwd: ws,
        agentPreset: 'standard',
      }),
      JSON.stringify({
        type: 'session/title',
        time: 1700000001000,
        data: { title: 'Large Single Frame Session' },
      }),
      JSON.stringify({
        type: 'user/message',
        time: 1700000002000,
        data: { id: 'u1', content: [{ type: 'text', text: cryptoRandomishNoise(220000) }] },
      }),
    ].join('\n') + '\n'
    const compressed = zlib.zstdCompressSync(Buffer.from(lines, 'utf8'), {
      params: { [zlib.constants.ZSTD_c_compressionLevel]: 1 },
    })
    assert.ok(compressed.length > 49152, `expected compressed frame > 49152B, got ${compressed.length}`)
    fs.writeFileSync(path.join(sessDir, 'session.v4.jsonl.zstd'), compressed)

    // Add 65 tiny dummy sessions so scanWorkspace switches into lightweight prefix mode
    for (let i = 0; i < 65; i++) {
      const d = path.join(tmpHome, 'sessions', wsEncoded, `session-tiny-${i}`)
      fs.mkdirSync(d, { recursive: true })
      const mini = JSON.stringify({
        type: 'session',
        version: 4,
        id: `session-tiny-${i}`,
        createdAt: 1700000000000 + i,
        cwd: ws,
        agentPreset: 'standard',
      }) + '\n'
      fs.writeFileSync(path.join(d, 'session.v4.jsonl.zstd'), zlib.zstdCompressSync(Buffer.from(mini, 'utf8')))
    }

    const graph = scanWorkspace(ws, { refresh: true })
    const bigNode = graph.nodes.find((n) => n.id === 'session-big-1')
    assert.ok(bigNode, 'large single-frame session should be parsed via bounded fallback, not dropped or ghosted')
    assert.equal(bigNode.title, 'Large Single Frame Session')
    assert.equal(bigNode.cwd, ws)
    // Sanity check: parseSessionLogAsTree also succeeds
    const logTree = parseSessionLogAsTree(path.join(sessDir, 'session.v4.jsonl.zstd'), 'session-big-1')
    assert.equal(logTree.hasContextTree, true)

    // P1-3: high-ratio zstd bomb (< 8 MiB compressed, > 32 MiB decompressed) must be rejected by maxOutputLength
    const bombDir = path.join(tmpHome, 'sessions', wsEncoded, 'session-bomb-1')
    fs.mkdirSync(bombDir, { recursive: true })
    const bombPayload = Buffer.concat([
      Buffer.from(JSON.stringify({ type: 'session', version: 4, id: 'session-bomb-1', cwd: ws }) + '\n'),
      Buffer.alloc(36 * 1024 * 1024, 0x20),
    ])
    const bombCompressed = zlib.zstdCompressSync(bombPayload)
    assert.ok(bombCompressed.length < 8 * 1024 * 1024, 'bomb compressed file must be under 8 MiB input cap')
    fs.writeFileSync(path.join(bombDir, 'session.v4.jsonl.zstd'), bombCompressed)

    clearGraphCaches()
    const bombGraph = scanWorkspace(ws, { refresh: true })
    assert.equal(
      bombGraph.nodes.find((n) => n.id === 'session-bomb-1'),
      undefined,
      'high-ratio zstd exceeding maxOutputLength must not emit a ghost node or OOM',
    )
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    fs.rmSync(tmpHome, { recursive: true, force: true })
  }
})

function cryptoRandomishNoise(len) {
  // Deterministic high-entropy text so zstd cannot shrink the frame under 49152B
  let x = 0x9e3779b9
  const chars = []
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789!@#$%^&*()-_=+[]{}'
  for (let i = 0; i < len; i++) {
    x ^= x << 13
    x ^= x >>> 17
    x ^= x << 5
    chars.push(alphabet[(x >>> 0) % alphabet.length])
  }
  return chars.join('')
}

test('4. parseContextSqliteFile surfaces unexpected SQLite errors inside the 7-table queries', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-sqlite-err-'))
  const dbPath = path.join(tmpDir, 'context.sqlite')
  try {
    const okDb = new DatabaseSync(dbPath)
    okDb.exec(`
      create table placements (id text primary key, node_id text, parent_id text, slot_id text, omitted integer default 0, label text, created_at integer default 0);
    `)
    okDb.close()
    const okRes = parseContextSqliteFile(dbPath, 's-legacy')
    assert.equal(okRes.error, undefined, 'absent optional tables must still parse cleanly')

    // P2-4: real `workspace_meta` table present in sqlite_master whose VIRTUAL generated column
    // added via ALTER TABLE raises `malformed JSON` at SELECT time — proves non-schema errors inside
    // queryLegacyTable are NOT swallowed by bare catch {}.
    const errPath = path.join(tmpDir, 'legacy-runtime-error.sqlite')
    const errDb = new DatabaseSync(errPath)
    errDb.exec(`
      create table placements (id text primary key, node_id text, parent_id text, slot_id text, omitted integer default 0, label text, created_at integer default 0);
      create table workspace_meta (id integer primary key);
      insert into workspace_meta (id) values (1);
      alter table workspace_meta add column revision as (json('{bad')) virtual;
    `)
    errDb.close()
    const tableErrRes = parseContextSqliteFile(errPath, 's-table-err')
    assert.match(
      String(tableErrRes.error || ''),
      /malformed JSON/i,
      'non-schema SQL error inside workspace_meta queryLegacyTable must propagate out',
    )

    // Confirm a corrupted SQLite file also surfaces error rather than returning empty success
    const corruptPath = path.join(tmpDir, 'corrupt.sqlite')
    fs.writeFileSync(corruptPath, Buffer.from('not a real sqlite database file at all'))
    const errRes = parseContextSqliteFile(corruptPath, 's-corrupt')
    assert.ok(errRes.error, 'corrupted SQLite file must expose error instead of returning silent empty tree')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('5. Edit draft disables saving on full-text load failure; switchBranchAndJump rolls back optimistic branch tip on failure', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupReactDomEnv()
  const origFetch = globalThis.fetch

  const fixture = {
    ws: '/tmp/safety-ws',
    mainSid: 's-main',
    graphResp: {
      ok: true,
      workspace: '/tmp/safety-ws',
      nodes: [
        { id: 'WORKSPACE_ROOT', title: 'safety-ws', kind: 'workspace' },
        { id: 's-main', title: 'Main', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', hasContextTree: true, createdAt: 1000, updatedAt: 2000 },
      ],
    },
    tree: {
      ok: true,
      sessionId: 's-main',
      source: 'context-sqlite',
      hasContextTree: true,
      revision: 3,
      activeCursorPlacementId: 'p_2',
      materialization: {
        branchTipPlacementId: 'p_2',
        pathPlacementIds: ['p_1', 'p_2'],
        activePlacementIds: ['p_1', 'p_2'],
        omittedPlacementIds: [],
        effectiveOccurrences: [],
      },
      placements: [
        { id: 'p_1', nodeId: 'n_1', parentId: null, kind: 'user', role: 'user', title: 'Root', summary: 'truncated…', effectiveTokens: 100, createdAt: 1000 },
        { id: 'p_2', nodeId: 'n_2', parentId: 'p_1', kind: 'assistant', role: 'assistant', title: 'Branch A', summary: 'resp A', effectiveTokens: 200, createdAt: 2000, isCursor: true },
        { id: 'p_3', nodeId: 'n_3', parentId: 'p_1', kind: 'assistant', role: 'assistant', title: 'Branch B', summary: 'resp B', effectiveTokens: 200, createdAt: 3000 },
      ],
    },
  }

  let opCalls = 0
  let root = null
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('/api/context-os.node') || u.includes('/api/context-os.detail')) {
        return { ok: false, status: 500, json: async () => ({ ok: false, error: 'disk read failed' }) }
      }
      if (u.includes('/api/context-os.op')) {
        opCalls += 1
        return { ok: false, status: 500, json: async () => ({ ok: false, error: 'cursor rejected' }) }
      }
      if (u.includes('session-tree')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(fixture.tree), json: async () => fixture.tree }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(fixture.graphResp), json: async () => fixture.graphResp }
    }

    const mount = env.w.document.getElementById('mount')
    root = ReactDOMClientMod.createRoot(mount)
    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        ctx: {},
        sessionId: fixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [fixture.mainSid]: { id: fixture.mainSid, cwd: fixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // A. Open edit-body draft when full-text endpoints return 500 -> shows error & disables Save
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-body"]').click()
      await new Promise((r) => setTimeout(r, 40))
    })
    const editBox = mount.querySelector('[data-nt-draft-editor="edit-body"]')
    assert.ok(editBox, 'edit-body popover must open')
    assert.ok(editBox.textContent.includes('禁止保存'), 'failed full-text load must warn user that saving is blocked')
    assert.equal(editBox.querySelector('[data-nt-draft-action="save"]').disabled, true, 'save button must be disabled on full-text load failure')
    assert.equal(editBox.querySelector('[data-nt-draft-textarea="1"]').disabled, true, 'textarea must be disabled on full-text load failure')

    // Ctrl+Enter must NOT submit an op either
    await ReactMod.act(async () => {
      editBox.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(opCalls, 0, 'blocked edit draft must never submit /api/context-os.op')

    // Cancel draft
    await ReactMod.act(async () => {
      editBox.querySelector('[data-nt-draft-action="cancel"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })

    // B. Double-click alternate branch p_3 when cursor.set returns 500 -> rolls back optimistic tip & shows error toast
    const p3El = mount.querySelector('[data-node-id="ctx::s-main::p_3"]')
    assert.ok(p3El, 'alternate branch node p_3 must render')
    await ReactMod.act(async () => {
      p3El.dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.ok(opCalls >= 1, 'branch switch should attempt POST /api/context-os.op')
    assert.ok(mount.textContent.includes('cursor rejected'), 'failed branch switch must surface error toast')
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]')?.classList.contains('inactive-branch'),
      true,
      'failed branch switch must roll back optimistic branch selection on p_3',
    )

    // P1-1 & P2-2: nested container-child edit disables input while loading and NEVER falls back to parent /context-os.detail
    const nestedFixture = {
      ...fixture,
      tree: {
        ...fixture.tree,
        materialization: {
          branchTipPlacementId: 'p_2',
          pathPlacementIds: ['p_1', 'p_grp', 'p_2'],
          activePlacementIds: ['p_1', 'p_grp', 'p_2'],
          omittedPlacementIds: [],
          effectiveOccurrences: [],
        },
        placements: [
          fixture.tree.placements[0],
          {
            id: 'p_grp',
            nodeId: 'n_grp',
            parentId: 'p_1',
            kind: 'container',
            isCompressionGroup: true,
            containerKind: 'compression',
            title: 'Parent Compression',
            effectiveTokens: 300,
            createdAt: 1500,
            containerChildren: [
              { key: 'p:p_grp/s0', slotId: 's0', nodeId: 'n_child', kind: 'assistant', slotRole: 'retained', title: 'Nested Child', summary: 'child preview…', effectiveTokens: 150, position: 0 },
            ],
          },
          { ...fixture.tree.placements[1], parentId: 'p_grp', isCursor: true },
          fixture.tree.placements[2],
        ],
      },
    }
    let resolveDelayedNode = null
    let detailCalls = 0
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('/api/context-os.detail')) {
        detailCalls += 1
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            node: { id: 'n_grp', title: 'Parent Group', effectiveText: 'WRONG PARENT BODY' },
          }),
        }
      }
      if (u.includes('/api/context-os.node')) {
        if (u.includes('nodeId=n_child')) {
          return { ok: false, status: 500, json: async () => ({ ok: false, error: 'child missing' }) }
        }
        return new Promise((resolve) => {
          resolveDelayedNode = () => resolve({
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              node: { id: 'n_1', title: 'Root Full' },
              body: { text: 'Full body loaded late' },
            }),
          })
        })
      }
      if (u.includes('/api/context-os.op')) {
        opCalls += 1
        return { ok: false, status: 500, json: async () => ({ ok: false, error: 'cursor rejected' }) }
      }
      if (u.includes('session-tree')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.tree), json: async () => nestedFixture.tree }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.graphResp), json: async () => nestedFixture.graphResp }
    }

    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        key: 'nested-check',
        ctx: {},
        sessionId: nestedFixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [nestedFixture.mainSid]: { id: nestedFixture.mainSid, cwd: nestedFixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // P2-2: while loading n_1 full text, textarea must be disabled
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-body"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })
    const loadingTa = mount.querySelector('[data-nt-draft-textarea="1"]')
    assert.equal(loadingTa.disabled, true, 'textarea must be disabled while full text is loading')
    await ReactMod.act(async () => {
      resolveDelayedNode?.()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(loadingTa.disabled, false, 'textarea must re-enable after full text finishes loading')
    assert.equal(loadingTa.value, 'Full body loaded late')
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-draft-action="cancel"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })

    // P1-1: expand p_grp via 查看原文 / single-click bar, edit nested child n_child -> /context-os.node returns 500 -> MUST NOT call /context-os.detail
    const grpEl = mount.querySelector('[data-node-id="ctx::s-main::p_grp"]')
    assert.ok(grpEl, 'group p_grp must render')
    await ReactMod.act(async () => {
      grpEl.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const expandBtn = mount.querySelector('[data-nt-action="view-original"]')
    if (expandBtn) {
      await ReactMod.act(async () => {
        expandBtn.click()
        await new Promise((r) => setTimeout(r, 30))
      })
    } else {
      await ReactMod.act(async () => {
        grpEl.dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 30))
      })
    }
    const childEl = mount.querySelector('[data-node-id="cchild::s-main::p:p_grp/s0"]')
    assert.ok(childEl, 'nested child must render after expanding group')
    await ReactMod.act(async () => {
      childEl.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-body"]').click()
      await new Promise((r) => setTimeout(r, 40))
    })
    assert.equal(detailCalls, 0, 'nested child full-text failure MUST NOT fall back to parent /context-os.detail')
    const childEditBox = mount.querySelector('[data-nt-draft-editor="edit-body"]')
    assert.ok(childEditBox && childEditBox.querySelector('[data-nt-draft-action="save"]').disabled === true)
    assert.ok(childEditBox.textContent.includes('禁止保存'))
    await ReactMod.act(async () => {
      childEditBox.querySelector('[data-nt-draft-action="cancel"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })

    // P1-1 (missing node.id): HTTP 200 { ok: true, body: { text: '...' } } without node.id MUST fail closed
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('/api/context-os.detail')) {
        detailCalls += 1
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            node: { id: 'n_grp', title: 'Parent Group', effectiveText: 'WRONG PARENT BODY' },
          }),
        }
      }
      if (u.includes('/api/context-os.node') && u.includes('nodeId=n_child')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, body: { text: 'unverified body without node.id' } }),
        }
      }
      if (u.includes('session-tree')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.tree), json: async () => nestedFixture.tree }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.graphResp), json: async () => nestedFixture.graphResp }
    }
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="cchild::s-main::p:p_grp/s0"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-body"]').click()
      await new Promise((r) => setTimeout(r, 40))
    })
    assert.equal(detailCalls, 0, 'missing node.id on nested child MUST NOT fall back to /context-os.detail')
    const missingIdEditBox = mount.querySelector('[data-nt-draft-editor="edit-body"]')
    assert.ok(missingIdEditBox && missingIdEditBox.querySelector('[data-nt-draft-action="save"]').disabled === true, 'save button must stay disabled when /context-os.node omits node.id')
    assert.ok(missingIdEditBox.textContent.includes('缺少节点 ID'), 'error message must mention missing node ID')
    await ReactMod.act(async () => {
      missingIdEditBox.querySelector('[data-nt-draft-action="cancel"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })

    // P1-2: sequential switch A -> B (pending) -> C (fails) rolls back to confirmed A (NOT B),
    // and cancelled jump token on failed switch STILL rolls back optimistic state!
    let resolveB = null
    let rejectC = null
    let resolveTreeRefresh = null
    const branchTree = {
      ...nestedFixture.tree,
      placements: [
        ...nestedFixture.tree.placements,
        { id: 'p_4', nodeId: 'n_4', parentId: 'p_1', kind: 'assistant', role: 'assistant', title: 'Branch C', summary: 'resp C', effectiveTokens: 200, createdAt: 4000 },
      ],
    }
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('/api/context-os.op')) {
        const body = JSON.parse(init.body || '{}')
        const target = body.op?.cursor?.placementId
        if (target === 'p_3') {
          return new Promise((resolve) => {
            resolveB = () => resolve({
              ok: true,
              status: 200,
              json: async () => ({ ok: true, state: { revision: 4, activeCursor: { kind: 'placement', placementId: 'p_3' } } }),
            })
          })
        }
        if (target === 'p_4') {
          return new Promise((resolve) => {
            rejectC = () => resolve({
              ok: false,
              status: 500,
              json: async () => ({ ok: false, error: 'branch C failed' }),
            })
          })
        }
      }
      if (u.includes('session-tree')) {
        if (u.includes('refresh=1')) {
          return new Promise((resolve) => {
            resolveTreeRefresh = () => resolve({
              ok: true,
              status: 200,
              text: async () => JSON.stringify(branchTree),
              json: async () => branchTree,
            })
          })
        }
        return { ok: true, status: 200, text: async () => JSON.stringify(branchTree), json: async () => branchTree }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.graphResp), json: async () => nestedFixture.graphResp }
    }

    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        key: 'seq-branch-check',
        ctx: {},
        sessionId: nestedFixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [nestedFixture.mainSid]: { id: nestedFixture.mainSid, cwd: nestedFixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // Fire B (p_3) then C (p_4) while B is still pending -> cancels B's jump token
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]').dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
      mount.querySelector('[data-node-id="ctx::s-main::p_4"]').dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
    })
    assert.ok(resolveB && rejectC, 'both B and C branch switch ops should be in flight')
    await ReactMod.act(async () => {
      rejectC()
      await new Promise((r) => setTimeout(r, 40))
    })
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]')?.classList.contains('inactive-branch'),
      true,
      'failed C must roll back to confirmed p_2, never to unconfirmed optimistic B (p_3)',
    )
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_4"]')?.classList.contains('inactive-branch'),
      true,
      'failed C must also be inactive after rollback',
    )
    await ReactMod.act(async () => {
      resolveB()
      await new Promise((r) => setTimeout(r, 20))
      resolveTreeRefresh?.()
      await new Promise((r) => setTimeout(r, 30))
    })

    // P1-2 (failed background refresh after confirmed switch):
    // Switch A (p_2) -> B (p_3, op succeeds, background session-tree refresh returns 500)
    // MUST preserve confirmed B highlight AND use B as rollback baseline when C (p_4) subsequently fails.
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('/api/context-os.op')) {
        const body = JSON.parse(init.body || '{}')
        const target = body.op?.cursor?.placementId
        if (target === 'p_3') {
          return {
            ok: true,
            status: 200,
            json: async () => ({ ok: true, state: { revision: 4, activeCursor: { kind: 'placement', placementId: 'p_3' } } }),
          }
        }
        return {
          ok: false,
          status: 500,
          json: async () => ({ ok: false, error: 'branch C failed after refresh error' }),
        }
      }
      if (u.includes('session-tree')) {
        if (u.includes('refresh=1')) {
          return { ok: false, status: 500, text: async () => 'refresh failed', json: async () => ({ ok: false, error: 'refresh failed' }) }
        }
        return { ok: true, status: 200, text: async () => JSON.stringify(branchTree), json: async () => branchTree }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(nestedFixture.graphResp), json: async () => nestedFixture.graphResp }
    }

    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        key: 'refresh-fail-branch-check',
        ctx: {},
        sessionId: nestedFixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [nestedFixture.mainSid]: { id: nestedFixture.mainSid, cwd: nestedFixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // Confirm B (p_3) while background refresh fails with 500
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]').dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]')?.classList.contains('inactive-branch'),
      false,
      'confirmed branch B must remain active when background tree refresh fails',
    )

    // Subsequent failed switch to C (p_4) must roll back to confirmed B (p_3), NOT stale server A (p_2)
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_4"]').dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_3"]')?.classList.contains('inactive-branch'),
      false,
      'failed C after failed refresh must roll back to confirmed B (p_3), not stale A (p_2)',
    )
    assert.equal(
      mount.querySelector('[data-node-id="ctx::s-main::p_4"]')?.classList.contains('inactive-branch'),
      true,
      'failed C must be inactive after rollback',
    )
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})
