import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { zstdCompressSync } from 'node:zlib'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'
import { apply as applyPlugin } from '../index.js'
import { registerNodeTreeRoutes } from '../src/http.js'
import { clearGraphCaches, encodeWorkspace, scanWorkspace, sessionTree } from '../src/graph.js'

const clientSource = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClientHelpers() {
  let helpers
  const loader = { load(def) { helpers = def.factory(() => React).__testHelpers } }
  new Function('window', clientSource)(Object.assign(globalThis.window || {}, { __ModuleLoader__: loader }))
  return helpers
}

function writeZstdLog(filePath, records) {
  mkdirSync(dirname(filePath), { recursive: true })
  const frames = records.map((ev, i) =>
    zstdCompressSync(
      JSON.stringify(
        i === 0
          ? ev
          : { type: ev.type, seq: i, time: ev.time ?? (1700000000000 + i * 1000), data: ev.data },
      ) + '\n',
    ),
  )
  writeFileSync(filePath, Buffer.concat(frames))
}

function makeTempHome(t) {
  const prev = process.env.DSH_HOME
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'nt-live-lineage-'))
  process.env.DSH_HOME = home
  clearGraphCaches()
  t.after(() => {
    clearGraphCaches()
    if (prev === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prev
    rmSync(home, { recursive: true, force: true })
  })
  return home
}

test('Backend: live runningSessionIds + isRunning + ETag invalidation on agent status events', async (t) => {
  const home = makeTempHome(t)
  const workspace = join(home, 'ws-live')
  const sMain = 'session-main-live'
  const sSub = 'session-sub-live'

  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sMain, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sMain, cwd: workspace, createdAt: 1700000001000 },
    { type: 'session/title', time: 1700000001100, data: { title: 'Main Live' } },
  ])
  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sSub, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sSub, cwd: workspace, origin: 'subagent', parentSession: sMain, createdAt: 1700000005000 },
    { type: 'subagent/descriptor', time: 1700000005050, data: { name: 'Worker Bee', label: 'Worker Bee' } },
  ])

  const listeners = new Map()
  const activeAgents = [
    { session: { id: sMain }, status: 'idle' },
    { session: { header: { id: sSub } }, status: 'running' },
  ]
  const effectDisposers = []
  const routes = new Map()

  const fakeCtx = {
    agents: { list: () => activeAgents },
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route.fetch)
          return () => routes.delete(route.path)
        },
      },
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(fn)
      return () => listeners.get(event)?.delete(fn)
    },
    emit(event, ...args) {
      for (const fn of listeners.get(event) || []) fn(...args)
    },
    effect(fn) {
      const d = fn()
      if (typeof d === 'function') effectDisposers.push(d)
    },
    inject(_deps, cb) {
      cb(fakeCtx)
    },
    logger: { info() {} },
  }

  applyPlugin(fakeCtx)
  t.after(() => {
    for (const d of effectDisposers.reverse()) d()
  })

  const fetchGraph = (path, headers = {}) =>
    routes.get(path)(new Request(`http://localhost${path}?workspace=${encodeURIComponent(workspace)}`, { headers }))

  // Both canonical and alias graph routes include live runningSessionIds & node.isRunning
  for (const path of ['/api/dsh-node-tree.graph', '/api/dsh-workspace-node-tree/graph']) {
    const r1 = await fetchGraph(path)
    assert.equal(r1.status, 200)
    const etag1 = r1.headers.get('etag')
    assert.ok(etag1)
    const body1 = await r1.json()
    assert.deepEqual(body1.runningSessionIds, [sSub])
    const subNode = body1.nodes.find((n) => n.id === sSub)
    const mainNode = body1.nodes.find((n) => n.id === sMain)
    assert.equal(subNode.isRunning, true)
    assert.equal(mainNode.isRunning, false)

    // Unchanged status -> zero-cost 304
    const r304 = await fetchGraph(path, { 'if-none-match': etag1 })
    assert.equal(r304.status, 304)
  }

  const etagBefore = (await fetchGraph('/api/dsh-node-tree.graph')).headers.get('etag')

  // Transition sMain -> running via agent/status invalidates ETag immediately
  activeAgents[0].status = 'running'
  fakeCtx.emit('agent/status', activeAgents[0], 'running')
  const r2 = await fetchGraph('/api/dsh-node-tree.graph', { 'if-none-match': etagBefore })
  assert.equal(r2.status, 200)
  const etag2 = r2.headers.get('etag')
  assert.notEqual(etag2, etagBefore)
  const body2 = await r2.json()
  assert.deepEqual(body2.runningSessionIds, [sMain, sSub].sort())
  assert.equal(body2.nodes.find((n) => n.id === sMain).isRunning, true)

  // Dispose sSub via agent/disposed -> updates runningSessionIds & invalidates ETag
  activeAgents.splice(1, 1)
  fakeCtx.emit('agent/disposed', { session: { id: sSub } })
  const r3 = await fetchGraph('/api/dsh-node-tree.graph', { 'if-none-match': etag2 })
  assert.equal(r3.status, 200)
  const body3 = await r3.json()
  assert.deepEqual(body3.runningSessionIds, [sMain])
  assert.equal(body3.nodes.find((n) => n.id === sSub).isRunning, false)

  // Cleanup removes all ctx.on subscriptions
  for (const d of effectDisposers.splice(0).reverse()) d()
  for (const set of listeners.values()) {
    assert.equal(set.size, 0)
  }
})

test('Backend: fast header metadata (isSeeded/spawnKind/createdAtMs/agentName), inherited fork prefix, spawnEvents & commEvents', async (t) => {
  const home = makeTempHome(t)
  const workspace = join(home, 'ws-lineage')
  const sParent = 'session-parent-01'
  const sSpawn = 'session-spawn-01'
  const sFork = 'session-fork-01'
  const T0 = 1700001000000

  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sParent, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sParent, cwd: workspace, createdAt: T0 },
    { type: 'session/title', time: T0 + 100, data: { title: 'Coordinator' } },
    { type: 'turn/start', time: T0 + 1000, data: { turn: 1 } },
    { type: 'user/message', time: T0 + 1100, data: { turn: 1, id: 'u1', content: 'Kick off worker and fork' } },
    {
      type: 'tool/call',
      time: T0 + 2000,
      data: {
        turn: 1,
        callId: 'call-spawn',
        name: 'subagent',
        arguments: JSON.stringify({ name: 'Scout', description: 'Inspect docs' }),
      },
    },
    {
      type: 'tool/result',
      time: T0 + 2500,
      data: { turn: 1, callId: 'call-spawn', content: JSON.stringify({ sessionId: sSpawn, ok: true }) },
    },
    {
      type: 'tool/call',
      time: T0 + 3000,
      data: {
        turn: 1,
        callId: 'call-fork',
        name: 'subagent_fork',
        arguments: JSON.stringify({ name: 'ForkAnalyst', description: 'Continue with shared context' }),
      },
    },
    {
      type: 'tool/result',
      time: T0 + 3500,
      data: { turn: 1, callId: 'call-fork', content: JSON.stringify({ sessionId: sFork, ok: true }) },
    },
    {
      type: 'tool/call',
      time: T0 + 4000,
      data: {
        turn: 1,
        callId: 'call-msg',
        name: 'send_message',
        arguments: JSON.stringify({ agent: 'Scout', message: 'Please focus on http.js' }),
      },
    },
    {
      type: 'tool/result',
      time: T0 + 4200,
      data: { turn: 1, callId: 'call-msg', content: 'delivered' },
    },
    { type: 'assistant/message', time: T0 + 5000, data: { turn: 1, content: 'Dispatched both agents.' } },
  ])

  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sSpawn, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sSpawn, cwd: workspace, origin: 'subagent', parentSession: sParent, isSeeded: false, createdAt: T0 + 2400 },
    { type: 'subagent/descriptor', time: T0 + 2450, data: { name: 'Scout', label: 'Scout Worker' } },
    { type: 'turn/start', time: T0 + 2600, data: { turn: 1 } },
    { type: 'user/message', time: T0 + 2700, data: { turn: 1, id: 'su1', content: 'Inspect docs' } },
    { type: 'agent/inbox', time: T0 + 4100, data: { from: 'Coordinator', fromSessionId: sParent, message: 'Please focus on http.js' } },
    { type: 'assistant/message', time: T0 + 4600, data: { turn: 1, content: 'Checked http.js!' } },
  ])

  const forkCreatedAt = T0 + 3500
  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sFork, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sFork, cwd: workspace, origin: 'subagent', parentSession: sParent, isSeeded: true, createdAt: forkCreatedAt },
    { type: 'subagent/descriptor', time: forkCreatedAt + 10, data: { name: 'ForkAnalyst', label: 'Fork Analyst' } },
    // Inherited parent prefix (< forkCreatedAt)
    { type: 'turn/start', time: T0 + 1000, data: { turn: 1 } },
    { type: 'user/message', time: T0 + 1100, data: { turn: 1, id: 'u1', content: 'Inherited prompt' } },
    { type: 'assistant/message', time: T0 + 2200, data: { turn: 1, content: 'Inherited reply' } },
    // Newly grown post-fork turn (>= forkCreatedAt)
    { type: 'turn/start', time: forkCreatedAt + 500, data: { turn: 2 } },
    { type: 'user/message', time: forkCreatedAt + 600, data: { turn: 2, id: 'fu2', content: 'Diverged task' } },
    { type: 'assistant/message', time: forkCreatedAt + 1400, data: { turn: 2, content: 'Diverged output' } },
  ])

  const g = scanWorkspace(workspace)
  const nParent = g.nodes.find((n) => n.id === sParent)
  const nSpawn = g.nodes.find((n) => n.id === sSpawn)
  const nFork = g.nodes.find((n) => n.id === sFork)

  assert.equal(nParent.spawnKind, null)
  assert.equal(nParent.isSeeded, false)
  assert.equal(nParent.createdAtMs, T0)

  assert.equal(nSpawn.spawnKind, 'spawn')
  assert.equal(nSpawn.isSeeded, false)
  assert.equal(nSpawn.agentName, 'Scout')
  assert.equal(nSpawn.createdAtMs, T0 + 2400)

  assert.equal(nFork.spawnKind, 'fork')
  assert.equal(nFork.isSeeded, true)
  assert.equal(nFork.agentName, 'ForkAnalyst')
  assert.equal(nFork.createdAtMs, forkCreatedAt)

  const parentTree = sessionTree(sParent)
  assert.equal(parentTree.spawnEvents.length, 2)
  assert.equal(parentTree.spawnEvents[0].childSessionId, sSpawn)
  assert.equal(parentTree.spawnEvents[0].isFork, false)
  assert.equal(parentTree.spawnEvents[0].childName, 'Scout')
  assert.equal(parentTree.spawnEvents[1].childSessionId, sFork)
  assert.equal(parentTree.spawnEvents[1].isFork, true)
  assert.equal(parentTree.commEvents.length, 1)
  assert.equal(parentTree.commEvents[0].direction, 'out')
  assert.equal(parentTree.commEvents[0].targetAgent, 'Scout')
  assert.match(parentTree.commEvents[0].preview, /http\.js/)

  const spawnTree = sessionTree(sSpawn)
  assert.equal(spawnTree.commEvents.length, 1)
  assert.equal(spawnTree.commEvents[0].direction, 'in')
  assert.equal(spawnTree.commEvents[0].targetSessionId, sParent)

  const forkTree = sessionTree(sFork)
  assert.ok(forkTree.forkMeta)
  assert.equal(forkTree.forkMeta.isSeeded, true)
  assert.equal(forkTree.forkMeta.parentSessionId, sParent)
  assert.equal(forkTree.forkMeta.createdAtMs, forkCreatedAt)
  assert.equal(forkTree.forkMeta.inheritedCount, 2)
  assert.equal(forkTree.placements.filter((p) => p.inherited === true).length, 2)
  assert.equal(forkTree.placements.filter((p) => !p.inherited).length, 2)
  assert.equal(forkTree.placements[0].inherited, true)
  assert.equal(forkTree.placements[1].inherited, true)
  assert.ok(!forkTree.placements[2].inherited)
  assert.ok(!forkTree.placements[3].inherited)
})

test('Backend perf: 65-session zstd cold-load remains fast (< 500ms) with lightweight header metadata', async (t) => {
  const home = makeTempHome(t)
  const workspace = join(home, 'ws-perf-65')
  const bigBody = 'x'.repeat(24 * 1024)
  for (let i = 0; i < 65; i++) {
    const sid = `session-perf-${String(i).padStart(3, '0')}`
    const isSub = i > 0
    writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sid, 'session.v4.jsonl.zstd'), [
      {
        type: 'session',
        id: sid,
        cwd: workspace,
        origin: isSub ? 'subagent' : undefined,
        parentSession: isSub ? 'session-perf-000' : undefined,
        isSeeded: i % 5 === 0 && isSub,
        createdAt: 1700002000000 + i * 1000,
      },
      { type: 'subagent/descriptor', time: 1700002000050 + i * 1000, data: { name: `Agent-${i}` } },
      { type: 'user/message', time: 1700002001000 + i * 1000, data: { turn: 1, id: `u-${i}`, content: bigBody } },
      { type: 'assistant/message', time: 1700002002000 + i * 1000, data: { turn: 1, content: bigBody } },
    ])
  }
  const t0 = performance.now()
  const g = scanWorkspace(workspace)
  const elapsedMs = performance.now() - t0
  assert.equal(g.stats.total, 65)
  const forked = g.nodes.find((n) => n.id === 'session-perf-005')
  assert.equal(forked.spawnKind, 'fork')
  assert.equal(forked.isSeeded, true)
  assert.equal(forked.agentName, 'Agent-5')
  assert.ok(elapsedMs < 500, `65-session cold scan took ${elapsedMs.toFixed(1)}ms (expected < 500ms)`)
})

test('Frontend: breathing blue lamp, multi-intent tags + focus-node/focus-session, hover lineage overlay & Edge Portals', async (t) => {
  const dom = new JSDOM('<main data-conversation-scroll></main><aside></aside>', {
    pretendToBeVisual: true,
    url: 'https://fixture.invalid',
  })
  const w = dom.window
  const frames = new Map()
  let frameSeq = 0
  let now = 0

  // Parent has 120 placements (~960px > 547px budget) so default tail rail window hides early spawn placement (p_2)!
  const T0 = 1700005000000
  const parentCount = 120
  const parentPlacements = Array.from({ length: parentCount }, (_, i) => ({
    id: `p_${i}`,
    placementId: `p_${i}`,
    nodeId: `pn_${i}`,
    parentId: i ? `p_${i - 1}` : null,
    childIds: i + 1 < parentCount ? [`p_${i + 1}`] : [],
    kind: i % 2 ? 'assistant' : 'user',
    title: `Parent step ${i}`,
    turn: (i >> 1) + 1,
    effectiveTokens: 600,
    totalTokens: 600,
    isOnActivePath: true,
    inActiveModelView: true,
    createdAt: T0 + i * 1000,
  }))
  parentPlacements.at(-1).isCursor = true

  const forkPlacements = [
    { id: 'fp_0', placementId: 'fp_0', nodeId: 'fn_0', parentId: null, childIds: ['fp_1'], kind: 'user', title: 'Inherited u0', turn: 1, effectiveTokens: 400, totalTokens: 400, inherited: true, isOnActivePath: true, inActiveModelView: true, createdAt: T0 + 1000 },
    { id: 'fp_1', placementId: 'fp_1', nodeId: 'fn_1', parentId: 'fp_0', childIds: ['fp_2'], kind: 'assistant', title: 'Inherited a0', turn: 1, effectiveTokens: 500, totalTokens: 500, inherited: true, isOnActivePath: true, inActiveModelView: true, createdAt: T0 + 2000 },
    { id: 'fp_2', placementId: 'fp_2', nodeId: 'fn_2', parentId: 'fp_1', childIds: [], kind: 'user', title: 'Post-fork work', turn: 2, effectiveTokens: 600, totalTokens: 600, inherited: false, isCursor: true, isOnActivePath: true, inActiveModelView: true, createdAt: T0 + 44000 },
  ]

  const spawnPlacements = [
    { id: 'sp_0', placementId: 'sp_0', nodeId: 'sn_0', parentId: null, childIds: [], kind: 'user', title: 'Spawn task', turn: 1, effectiveTokens: 300, totalTokens: 300, isCursor: true, isOnActivePath: true, inActiveModelView: true, createdAt: T0 + 2500 },
  ]

  const workspace = '/tmp/ws-ui-lineage'
  const graph = {
    ok: true,
    workspace,
    runningSessionIds: ['s-fork'],
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-ui-lineage' },
      { id: 's-main', kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true, title: 'Main Coord', agentName: 'Main Coord', edgeType: 'root', spawnKind: null, isSeeded: false, isRunning: false, createdAt: T0, createdAtMs: T0 },
      { id: 's-spawn', kind: 'session', parentId: 's-main', isMain: false, title: 'Worker Spawn', agentName: 'Worker Spawn', edgeType: 'spawn', spawnKind: 'spawn', isSeeded: false, isRunning: false, createdAt: T0 + 2200, createdAtMs: T0 + 2200 },
      { id: 's-fork', kind: 'session', parentId: 's-main', isMain: false, title: 'Worker Fork', agentName: 'Worker Fork', edgeType: 'lineage', spawnKind: 'fork', isSeeded: true, isRunning: true, createdAt: T0 + 43000, createdAtMs: T0 + 43000 },
    ],
    edges: [
      { source: 'WORKSPACE_ROOT', target: 's-main', edgeType: 'root' },
      { source: 's-main', target: 's-spawn', edgeType: 'spawn' },
      { source: 's-main', target: 's-fork', edgeType: 'lineage' },
    ],
    stats: { total: 3, mains: 1, children: 2 },
  }

  const trees = {
    's-main': {
      ok: true,
      sessionId: 's-main',
      hasContextTree: true,
      placements: parentPlacements,
      activeCursorPlacementId: parentPlacements.at(-1).id,
      forkMeta: null,
      spawnEvents: [
        // Hidden early placement p_2 -> triggers Case A Rail Edge Portal!
        { placementId: 'p_2', turn: 2, timeMs: T0 + 2000, toolName: 'subagent', isFork: false, childSessionId: 's-spawn', childName: 'Worker Spawn', description: 'early spawn' },
        // Visible tail placement p_116 -> direct solid orthogonal fork stem!
        { placementId: 'p_116', turn: 59, timeMs: T0 + 116000, toolName: 'subagent_fork', isFork: true, childSessionId: 's-fork', childName: 'Worker Fork', description: 'late fork' },
      ],
      commEvents: [],
    },
    's-spawn': {
      ok: true,
      sessionId: 's-spawn',
      hasContextTree: true,
      placements: spawnPlacements,
      activeCursorPlacementId: 'sp_0',
      forkMeta: null,
      spawnEvents: [],
      commEvents: [
        { placementId: 'sp_0', turn: 1, timeMs: T0 + 3000, direction: 'out', toolName: 'send_message', targetAgent: 'Worker Fork', targetSessionId: 's-fork', preview: 'Ready to hand off' },
      ],
    },
    's-fork': {
      ok: true,
      sessionId: 's-fork',
      hasContextTree: true,
      placements: forkPlacements,
      activeCursorPlacementId: 'fp_2',
      forkMeta: { isSeeded: true, createdAtMs: T0 + 43000, parentSessionId: 's-main', inheritedCount: 2, forkPlacementId: 'fp_1', firstPostForkPlacementId: 'fp_2' },
      spawnEvents: [],
      commEvents: [],
    },
  }

  let intent404Count = 0
  const mockFetch = async (url) => {
    const s = String(url)
    if (s.includes('dsh-intent-tree.session-links')) {
      intent404Count += 1
      return new Response('Not Found', { status: 404 })
    }
    if (s.includes('session-tree')) {
      const u = new URL(s, 'http://localhost')
      const sid = u.searchParams.get('sessionId')
      return new Response(JSON.stringify(trees[sid] || { ok: true, sessionId: sid, placements: [] }), { status: 200 })
    }
    return new Response(JSON.stringify(graph), { status: 200 })
  }

  // Provide multi-intent links via window.__DSH_INTENT_TREE_LINKS__ (1 on main, 3 on subagent)
  w.__DSH_INTENT_TREE_LINKS__ = {
    [workspace]: {
      's-main': [{ nodeId: 'int-1', title: 'Top Goal', status: 'running' }],
      's-spawn': [
        { nodeId: 'int-a', title: 'Intent Alpha', status: 'running' },
        { nodeId: 'int-b', title: 'Intent Beta', status: 'needs_decision' },
        { nodeId: 'int-c', title: 'Intent Gamma', status: 'blocked' },
      ],
    },
  }

  const globals = {
    window: w,
    document: w.document,
    localStorage: w.localStorage,
    MutationObserver: w.MutationObserver,
    CustomEvent: w.CustomEvent,
    MouseEvent: w.MouseEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (fn) => (frames.set(++frameSeq, fn), frameSeq),
    cancelAnimationFrame: (id) => frames.delete(id),
    fetch: mockFetch,
  }
  const saved = new Map(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  Object.assign(globalThis, globals)

  const mount = w.document.querySelector('aside')
  const root = createRoot(mount)
  t.after(async () => {
    await act(async () => root.unmount())
    w.close()
    for (const [k, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, k, desc)
      else delete globalThis[k]
    }
  })

  w.HTMLElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: 760, height: 520, right: 760, bottom: 520 }
  }

  const flush = async () => {
    for (let i = 0; i < 4; i++) {
      await act(async () => {
        for (let j = 0; j < 8; j++) {
          const batch = [...frames.values()]
          frames.clear()
          now += 40
          for (const cb of batch) cb(performance.now() + now)
        }
      })
    }
  }

  const helpers = loadClientHelpers()
  const { NodeTreeApp, computeHoverLineageOverlay } = helpers

  // Browser useSessions marks s-spawn as running (while host graph marks s-fork as running!)
  const useSessions = (sel) =>
    sel({
      byId: {
        's-main': { id: 's-main', cwd: workspace, retainedBy: { mainView: 1 }, status: 'idle' },
        's-spawn': { id: 's-spawn', cwd: workspace, busy: true },
        's-fork': { id: 's-fork', cwd: workspace, status: 'idle' },
      },
    })

  await act(async () => {
    root.render(React.createElement(NodeTreeApp, { ctx: {}, sessionId: 's-main', useSessions }))
  })
  await flush()

  // 1. Breathing blue lamp on BOTH host-running (s-fork) AND useSessions-running (s-spawn), NOT on idle s-main
  const mainLamp = mount.querySelector('[data-session-id="s-main"] .nt-sess-dot')
  const spawnLamp = mount.querySelector('[data-session-id="s-spawn"] .nt-sess-dot')
  const forkLamp = mount.querySelector('[data-session-id="s-fork"] .nt-sess-dot')
  assert.ok(mainLamp && !mainLamp.classList.contains('dsh-nt-lamp-running'))
  assert.ok(spawnLamp && spawnLamp.classList.contains('dsh-nt-lamp-running'))
  assert.ok(forkLamp && forkLamp.classList.contains('dsh-nt-lamp-running'))

  // 2. Multi-intent tags on main (1) AND subagent (2 inline + '+1' popover) + click dispatches focus-node
  assert.ok(mount.querySelector('[data-nt-intent-tags="s-main"] [data-nt-intent-tag="int-1"]'))
  const subTagsWrap = mount.querySelector('[data-nt-intent-tags="s-spawn"]')
  assert.ok(subTagsWrap)
  assert.ok(subTagsWrap.querySelector('[data-nt-intent-tag="int-a"]'))
  assert.ok(subTagsWrap.querySelector('[data-nt-intent-tag="int-b"]'))
  const moreBtn = subTagsWrap.querySelector('[data-nt-intent-more="1"]')
  assert.ok(moreBtn, 'expected +1 overflow intent pill on subagent with 3 intents')

  const focusEvents = []
  w.addEventListener('dsh:intent-tree:focus-node', (ev) => focusEvents.push(ev.detail))
  await act(async () => {
    moreBtn.click()
  })
  const gammaBtn = mount.querySelector('[data-nt-intent-popover="s-spawn"] [data-nt-intent-tag="int-c"]')
  assert.ok(gammaBtn, 'expected popover to show 3rd intent tag')
  await act(async () => {
    gammaBtn.click()
  })
  assert.equal(focusEvents.length, 1)
  assert.deepEqual(focusEvents[0], { workspace, nodeId: 'int-c', source: 'node-tree' })

  // Intent 404 endpoint was backed off cleanly (fetched at most once)
  assert.ok(intent404Count <= 1)

  // 3. Clean by default: ZERO lineage overlay before hovering
  assert.equal(mount.querySelector('.dsh-nt-lineage-overlay'), null)

  // 4. Mounted subagent s-fork auto-expands inline rail without a redundant expand/collapse mini button
  assert.equal(
    mount.querySelectorAll('[data-session-id="s-fork"] .nt-sess-mini-btn').length,
    0,
    'mounted subagent floating pill must not render redundant expand/collapse mini button',
  )
  await flush()
  const inheritedTicks = mount.querySelectorAll('[data-inherited="1"]')
  assert.ok(inheritedTicks.length >= 2, `expected >= 2 inherited ticks on forked child rail, got ${inheritedTicks.length}`)
  assert.ok(mount.querySelector('[data-fork-divider="1"]'), 'expected fork divider notch between inherited and post-fork ticks')

  // 5. Hover s-fork -> solid orthogonal fork stem rendered on top-layer SVG overlay
  const forkCard = mount.querySelector('[data-session-id="s-fork"]')
  await act(async () => {
    forkCard.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }))
  })
  await flush()
  const forkOverlay = mount.querySelector('.dsh-nt-lineage-overlay')
  assert.ok(forkOverlay, 'expected hover lineage overlay on s-fork')
  assert.ok(forkOverlay.querySelector('[data-lineage-kind="fork"]'), 'expected solid fork lineage connector')

  // 6. Hover s-spawn (whose parent anchor p_2 is hidden in s-main's left collapsed rail window + has send_message to s-fork!)
  const spawnCard = mount.querySelector('[data-session-id="s-spawn"]')
  await act(async () => {
    forkCard.dispatchEvent(new w.MouseEvent('mouseout', { bubbles: true }))
    spawnCard.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }))
  })
  await flush()
  const spawnOverlay = mount.querySelector('.dsh-nt-lineage-overlay')
  assert.ok(spawnOverlay, 'expected hover lineage overlay on s-spawn')
  assert.ok(spawnOverlay.querySelector('[data-lineage-kind="spawn"]'), 'expected curved spawn lineage connector')
  assert.equal(spawnOverlay.querySelector('[data-comm-arc="1"]'), null, 'legacy diagonal hover commArcs should be retired')
  assert.equal(mount.querySelector('.nt-comm-badge'), null, 'legacy floating comm badges should be retired')

  // Case A Rail Edge Portal appears docked at parent rail's left edge because p_2 is hidden in collapsed window!
  const railPortalBtn = mount.querySelector('[data-edge-portal="rail"]')
  assert.ok(railPortalBtn, 'expected Case A Rail Edge Portal chip for hidden parent spawn placement p_2')
  assert.equal(railPortalBtn.dataset.portalSide, 'before')
  assert.equal(mount.querySelector('[data-node-id="ctx::s-main::p_2"]'), null, 'p_2 should be hidden before portal click')

  // Clicking the Case A Rail Edge Portal slides parent windowOffset to reveal p_2 and pulses it!
  await act(async () => {
    railPortalBtn.click()
  })
  await flush()
  const revealedP2 = mount.querySelector('[data-node-id="ctx::s-main::p_2"]')
  assert.ok(revealedP2, 'clicking Case A Edge Portal must slide parent rail window to reveal p_2')
  assert.ok(revealedP2.classList.contains('nt-atom-pulse'), 'revealed placement tick should pulse')

  // 7. Bidirectional jump: dsh:node-tree:focus-session selects & pans to target session
  const camBefore = mount.querySelector('.nt-scene').style.transform
  await act(async () => {
    w.dispatchEvent(new w.CustomEvent('dsh:node-tree:focus-session', { detail: { sessionId: 's-fork' } }))
  })
  await flush()
  assert.ok(mount.querySelector('[data-session-id="s-fork"] .nt-sess-pill.selected'))
  const camAfter = mount.querySelector('.nt-scene').style.transform
  assert.notEqual(camAfter, camBefore, 'focus-session should pan camera to target session')

  // 8. Pure Case B Viewport Edge Portal verification when communicating peer is off-screen vertically
  const fakeLayout = {
    byId: new Map([
      ['s-spawn', { id: 's-spawn', kind: 'session', parentId: 's-main', edgeType: 'spawn', spawnKind: 'spawn', x: 120, y: 120, w: 112, h: 22, title: 'Worker Spawn', agentName: 'Worker Spawn' }],
      ['s-main', { id: 's-main', kind: 'session', parentId: 'WORKSPACE_ROOT', edgeType: 'root', x: 100, y: -420, w: 118, h: 24, title: 'Main Coord', agentName: 'Main Coord' }],
      ['s-fork', { id: 's-fork', kind: 'session', parentId: 's-main', edgeType: 'lineage', x: 120, y: 980, w: 112, h: 22, title: 'Worker Fork', agentName: 'Worker Fork' }],
    ]),
    groupSpines: [],
    projectionPlans: [],
  }
  const vpOverlay = computeHoverLineageOverlay({
    hoveredSessionId: 's-spawn',
    layout: fakeLayout,
    graph,
    treeCache: trees,
    sceneView: { minX: 0, maxX: 600, minY: 0, maxY: 400 },
    direction: 'lr',
    canvasSize: { width: 600, height: 400 },
    cam: { x: 0, y: 0, zoom: 1 },
  })
  assert.ok(vpOverlay.viewportPortals.some((p) => p.edge === 'top' && p.targetSessionId === 's-main'))
  assert.equal(vpOverlay.commArcs.length, 0, 'legacy hover commArcs should be empty')
})

test('Backend: structured agent-message / subagent-settled user records survive host-reminder filtering', (t) => {
  const home = makeTempHome(t)
  const workspace = join(home, 'ws-structured-lineage')
  const sParent = 'session-parent-structured'
  const sChild = 'child-uuid-structured'
  const T0 = 1766500000000

  writeZstdLog(join(home, 'sessions', encodeWorkspace(workspace), sParent, 'session.v4.jsonl.zstd'), [
    { type: 'session', id: sParent, cwd: workspace, createdAt: T0 },
    { type: 'turn/start', time: T0 + 100, data: { turn: 1 } },
    { type: 'user/message', time: T0 + 200, data: { turn: 1, id: 'u1', content: 'Investigate desync' } },
    {
      type: 'tool/call',
      time: T0 + 300,
      data: {
        turn: 1,
        callId: 'c1',
        name: 'bash',
        arguments: JSON.stringify({
          ServerName: 'dshteam_test',
          ToolName: 'subagent',
          Arguments: { name: 'astra-investigate', prompt: 'Inspect viewport sync' },
        }),
      },
    },
    {
      type: 'tool/result',
      time: T0 + 400,
      data: { turn: 1, callId: 'c1', content: JSON.stringify({ sessionId: sChild }) },
    },
    {
      type: 'user/message',
      time: T0 + 1500,
      data: {
        turn: 2,
        id: 'u2',
        content: 'Agent astra-investigate sent a message: Found stale offset hold.',
        source: { kind: 'agent-message', senderSessionId: sChild },
      },
    },
    { type: 'assistant/message', time: T0 + 1800, data: { turn: 2, content: 'Noted finding.' } },
    {
      type: 'user/message',
      time: T0 + 2500,
      data: {
        turn: 3,
        id: 'u3',
        content: 'Background subagent astra-investigate finished.',
        source: { kind: 'subagent-settled', senderSessionId: sChild, stopReason: 'completed' },
      },
    },
    { type: 'assistant/message', time: T0 + 2800, data: { turn: 3, content: 'Subagent done.' } },
  ])

  const tree = sessionTree(sParent)
  assert.equal(tree.spawnEvents.length, 1)
  assert.equal(tree.spawnEvents[0].toolName, 'subagent')
  assert.equal(tree.spawnEvents[0].childName, 'astra-investigate')
  assert.equal(tree.spawnEvents[0].childSessionId, sChild)

  assert.equal(tree.commEvents.length, 1)
  assert.equal(tree.commEvents[0].direction, 'in')
  assert.equal(tree.commEvents[0].targetSessionId, sChild)

  assert.equal(tree.returnEvents.length, 1)
  assert.equal(tree.returnEvents[0].childSessionId, sChild)
  assert.equal(tree.returnEvents[0].source, 'subagent-settled')
  assert.equal(tree.returnEvents[0].status, 'completed')
})
