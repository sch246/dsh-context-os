import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import { createRequire } from 'node:module'
import { DatabaseSync } from 'node:sqlite'
import React from 'react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const { parseSessionLogAsTree, parseContextSqliteFile } = require('../src/graph.js')
const clientSource = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8')

function loadClientHelpers() {
  let helpers
  const strictRequire = (id) => {
    if (id === 'react') return React
    throw new Error(`Unexpected external require from client.js bundle: ${id}`)
  }
  const loader = { load(def) { helpers = def.factory(strictRequire).__testHelpers } }
  new Function('window', clientSource)(Object.assign(globalThis.window || {}, { __ModuleLoader__: loader }))
  assert.ok(helpers, 'Expected __testHelpers from client.js')
  return helpers
}

function writeZstdFrames(filePath, records) {
  const frames = records.map((ev, i) =>
    zstdCompressSync(
      JSON.stringify(
        i === 0
          ? ev
          : { type: ev.type, seq: i, time: ev.time ?? (1766500000000 + i * 1000), data: ev.data },
      ) + '\n',
    ),
  )
  fs.writeFileSync(filePath, Buffer.concat(frames))
}

test('1. graph.js extracts returnEvents from wait_agent and Background subagent finished notices', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-return-ev-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const t0 = 1766500000000
    writeZstdFrames(logPath, [
      { v: 4, sessionId: 'session-parent', cwd: '/tmp/ws', createdAt: t0 },
      { type: 'turn/start', time: t0 + 1000, data: { turn: 1 } },
      { type: 'user/message', time: t0 + 1100, data: { text: 'Start worker alpha' } },
      {
        type: 'tool/call',
        time: t0 + 2000,
        data: {
          callId: 'call-spawn-1',
          name: 'subagent',
          input: { name: 'worker-alpha', prompt: 'Do part 1' },
        },
      },
      {
        type: 'tool/result',
        time: t0 + 2500,
        data: {
          callId: 'call-spawn-1',
          name: 'subagent',
          output: JSON.stringify({ sessionId: 'session-child-1', name: 'worker-alpha' }),
        },
      },
      { type: 'turn/end', time: t0 + 3000, data: { turn: 1 } },
      { type: 'turn/start', time: t0 + 6000, data: { turn: 2 } },
      {
        type: 'user/message',
        time: t0 + 6100,
        data: { text: 'Agent worker-alpha sent a message: midway update ready' },
      },
      { type: 'turn/end', time: t0 + 7000, data: { turn: 2 } },
      { type: 'turn/start', time: t0 + 10000, data: { turn: 3 } },
      {
        type: 'user/message',
        time: t0 + 10100,
        data: {
          text: 'Background subagent worker-alpha finished and will do no further work unless you send it more.Its closing message: all green!',
        },
      },
      { type: 'turn/end', time: t0 + 11000, data: { turn: 3 } },
    ])

    const parsed = parseSessionLogAsTree(logPath, 'session-parent')
    assert.ok(Array.isArray(parsed.returnEvents), 'returnEvents array should exist')
    assert.ok(parsed.returnEvents.length >= 1, `expected >=1 returnEvent, got ${parsed.returnEvents.length}`)
    const ret = parsed.returnEvents.find((e) => e.childName === 'worker-alpha')
    assert.ok(ret, 'should capture worker-alpha finish notice')
    assert.equal(ret.status, 'finished')
    assert.ok(ret.placementId, 'returnEvent should map to a real placementId')

    assert.ok(Array.isArray(parsed.commEvents), 'commEvents array should exist')
    const comm = parsed.commEvents.find((e) => e.direction === 'in' && (e.targetAgent === 'worker-alpha' || e.peerName === 'worker-alpha'))
    assert.ok(comm, 'should capture incoming Agent <name> sent a message commEvent')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('2. resolveReturnEventForChildSession supports returnEvents, live text fallback, and running suppression', () => {
  const { resolveReturnEventForChildSession } = loadClientHelpers()
  const t0 = 1766500000000
  const parentTree = {
    placements: [
      { id: 'p0', kind: 'user', title: 'start', createdAt: t0 },
      { id: 'p1', kind: 'assistant', title: 'spawn alpha', createdAt: t0 + 2000 },
      { id: 'p2', kind: 'user', title: 'Background subagent alpha-bot finished', summary: 'done', createdAt: t0 + 9000 },
      { id: 'p3', kind: 'assistant', title: 'wrap up', createdAt: t0 + 15000 },
    ],
    returnEvents: [],
    commEvents: [],
  }

  // Running child must NOT get a completion return arc
  const runningRes = resolveReturnEventForChildSession(
    { id: 's-run', agentName: 'alpha-bot', isRunning: true, createdAtMs: t0 + 2000, updatedAtMs: t0 + 14000 },
    parentTree,
    { placementId: 'p1', timeMs: t0 + 2000 },
  )
  assert.equal(runningRes, null)

  // Finished child resolves via live placement-text fallback even when returnEvents is empty (live 3082!)
  const textRes = resolveReturnEventForChildSession(
    { id: 's-done', agentName: 'alpha-bot', isRunning: false, createdAtMs: t0 + 2000, updatedAtMs: t0 + 9000 },
    parentTree,
    { placementId: 'p1', timeMs: t0 + 2000 },
  )
  assert.ok(textRes)
  assert.equal(textRes.placementId, 'p2')
  assert.equal(textRes.source, 'placement-text')

  // Explicit returnEvents takes highest priority
  const authRes = resolveReturnEventForChildSession(
    { id: 's-done', agentName: 'alpha-bot', isRunning: false, createdAtMs: t0 + 2000 },
    { ...parentTree, returnEvents: [{ childSessionId: 's-done', placementId: 'p3', status: 'finished', timeMs: t0 + 15000 }] },
    { placementId: 'p1', timeMs: t0 + 2000 },
  )
  assert.ok(authRes)
  assert.equal(authRes.placementId, 'p3')
  assert.equal(authRes.source, 'returnEvents')
})

test('3. LR & TB timeline swimlane mounting packs sequential & parallel subagents with return/comm arcs and zero main-session overlap', () => {
  const { computeTidyTreeLayout, checkLayoutNoOverlap } = loadClientHelpers()
  const t0 = 1766500000000

  const placements = []
  for (let i = 0; i < 18; i++) {
    placements.push({
      id: `p${i}`,
      parentId: i > 0 ? `p${i - 1}` : null,
      kind: i % 2 === 0 ? 'user' : 'assistant',
      title: `Step ${i}`,
      summary: `Step ${i} content`,
      createdAt: t0 + i * 5000,
      effectiveTokens: 300,
      totalTokens: 300,
    })
  }

  const graph = {
    workspace: '/tmp/test-ws',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'test-ws' },
      { id: 'session-main-1', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main 1', createdAtMs: t0 + 50000, isRunning: true },
      { id: 'session-main-2', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main 2', createdAtMs: t0 + 10000, isRunning: false },
      { id: 'session-sub-1', kind: 'session', isMain: false, parentId: 'session-main-1', title: 'Sub Parallel A', agentName: 'sub-a', edgeType: 'spawn', createdAtMs: t0 + 4 * 5000, updatedAtMs: t0 + 8 * 5000, isRunning: false },
      { id: 'session-sub-2', kind: 'session', isMain: false, parentId: 'session-main-1', title: 'Sub Parallel B', agentName: 'sub-b', edgeType: 'lineage', isSeeded: true, createdAtMs: t0 + 4 * 5000 + 500, updatedAtMs: t0 + 9 * 5000, isRunning: false },
      { id: 'session-sub-3', kind: 'session', isMain: false, parentId: 'session-main-1', title: 'Sub Late Running', agentName: 'sub-c', edgeType: 'spawn', createdAtMs: t0 + 15 * 5000, updatedAtMs: t0 + 17 * 5000, isRunning: true },
    ],
  }

  const expandedTrees = {
    'session-main-1': {
      placements,
      spawnEvents: [
        { childSessionId: 'session-sub-1', childName: 'sub-a', placementId: 'p4', isFork: false, timeMs: t0 + 4 * 5000 },
        { childSessionId: 'session-sub-2', childName: 'sub-b', placementId: 'p4', isFork: true, timeMs: t0 + 4 * 5000 + 500 },
        { childSessionId: 'session-sub-3', childName: 'sub-c', placementId: 'p15', isFork: false, timeMs: t0 + 15 * 5000 },
      ],
      returnEvents: [
        { childSessionId: 'session-sub-1', childName: 'sub-a', placementId: 'p8', status: 'finished', timeMs: t0 + 8 * 5000 },
        { childSessionId: 'session-sub-2', childName: 'sub-b', placementId: 'p9', status: 'finished', timeMs: t0 + 9 * 5000 },
      ],
      commEvents: [
        { direction: 'out', peerSessionId: 'session-sub-1', peerName: 'sub-a', placementId: 'p6', summary: 'ping a' },
      ],
    },
    'session-sub-1': {
      placements: [],
      commEvents: [{ direction: 'out', peerSessionId: 'session-sub-2', peerName: 'sub-b', summary: 'sync fields' }],
    },
  }

  const intentLinksBySession = {
    'session-main-1': [{ nodeId: 'N-aaaa1111', title: 'Core Swimlane', status: 'running' }],
    'session-sub-1': [{ nodeId: 'N-aaaa1111', title: 'Core Swimlane', status: 'running' }],
  }

  for (const dir of ['lr', 'tb']) {
    const layout = computeTidyTreeLayout(graph, expandedTrees, {}, {
      direction: dir,
      activeSessionId: 'session-main-1',
      disableRailWindow: true,
      intentLinksBySession,
    })

    const m1 = layout.byId.get('session-main-1')
    const m2 = layout.byId.get('session-main-2')
    const s1 = layout.byId.get('session-sub-1')
    const s2 = layout.byId.get('session-sub-2')
    const s3 = layout.byId.get('session-sub-3')
    assert.ok(m1 && m2 && s1 && s2 && s3, `[${dir}] all sessions should be laid out`)
    assert.equal(s1.mountedOnParent, true, `[${dir}] sub-1 should be mounted on parent rail`)
    assert.equal(s2.mountedOnParent, true, `[${dir}] sub-2 should be mounted on parent rail`)
    assert.equal(s3.mountedOnParent, true, `[${dir}] sub-3 should be mounted on parent rail`)

    const oldSpineEdge = layout.edges.find((e) => e.source === 'session-main-1' && e.target === 'session-sub-1')
    assert.equal(oldSpineEdge, undefined, `[${dir}] old left-column spine edge should be suppressed for mounted subagent`)

    assert.equal(layout.mountedSubagentLinks.length, 3, `[${dir}] should emit 3 mountedSubagentLinks`)
    const lnk1 = layout.mountedSubagentLinks.find((l) => l.childSessionId === 'session-sub-1')
    const lnk2 = layout.mountedSubagentLinks.find((l) => l.childSessionId === 'session-sub-2')
    const lnk3 = layout.mountedSubagentLinks.find((l) => l.childSessionId === 'session-sub-3')
    assert.equal(lnk1.kind, 'spawn')
    assert.equal(lnk1.hasReturn, true, `[${dir}] finished sub-1 should have return arc`)
    assert.deepEqual(lnk1.intentIds, ['N-aaaa1111'])
    assert.equal(lnk2.kind, 'fork')
    assert.equal(lnk2.hasReturn, true, `[${dir}] finished sub-2 should have return arc`)
    assert.equal(lnk3.hasReturn, false, `[${dir}] running sub-3 must not have return arc`)
    assert.notEqual(lnk1.lane, lnk2.lane, `[${dir}] concurrent sub-1 and sub-2 must occupy different swimlanes`)

    assert.ok(layout.mountedCommLinks.some((c) => c.kind === 'parent-child'), `[${dir}] should emit parent-child comm arc`)
    assert.ok(layout.mountedCommLinks.some((c) => c.kind === 'peer'), `[${dir}] should emit peer comm arc`)

    const sessNodes = layout.nodes.filter((n) => n.kind === 'session' || n.kind === 'workspace')
    const overlaps = checkLayoutNoOverlap(sessNodes, 0)
    assert.equal(overlaps.length, 0, `[${dir}] session capsules must not overlap: ${JSON.stringify(overlaps)}`)

    if (dir === 'lr') {
      const deepestSubBottom = Math.max(s1.y + s1.h / 2, s2.y + s2.h / 2, s3.y + s3.h / 2)
      assert.ok(m2.y - m2.h / 2 > deepestSubBottom, `[lr] Main 2 top (${m2.y - m2.h / 2}) must be below deepest mounted subagent (${deepestSubBottom})`)
      assert.ok(s1.y - s1.h / 2 >= m1.y + 30, `[lr] mounted sub-1 must leave clearance for blue intent chapter bars`)
    } else {
      const rightmostSub = Math.max(s1.x + s1.w / 2, s2.x + s2.w / 2, s3.x + s3.w / 2)
      assert.ok(m2.x - m2.w / 2 > rightmostSub, `[tb] Main 2 left (${m2.x - m2.w / 2}) must be right of rightmost mounted subagent (${rightmostSub})`)
    }
  }
})

test('4. Pre-window historical finished subagents fold onto rail-anchor while running subagents remain visible', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766500000000
  const placements = []
  for (let i = 0; i < 60; i++) {
    placements.push({
      id: `p${i}`,
      parentId: i > 0 ? `p${i - 1}` : null,
      kind: i % 2 === 0 ? 'user' : 'assistant',
      title: `Step ${i}`,
      createdAt: t0 + i * 2000,
      effectiveTokens: 200,
      totalTokens: 200,
    })
  }
  const graph = {
    workspace: '/tmp/test-ws',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'test-ws' },
      { id: 's-main', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main', createdAtMs: t0, isRunning: true },
      { id: 's-old-done', kind: 'session', isMain: false, parentId: 's-main', title: 'Old Finished', agentName: 'old-bot', createdAtMs: t0 + 2000, updatedAtMs: t0 + 4000, isRunning: false },
      { id: 's-old-running', kind: 'session', isMain: false, parentId: 's-main', title: 'Still Running', agentName: 'live-bot', createdAtMs: t0 + 2000, updatedAtMs: t0 + 118000, isRunning: true },
      { id: 's-recent', kind: 'session', isMain: false, parentId: 's-main', title: 'Recent Sub', agentName: 'new-bot', createdAtMs: t0 + 55 * 2000, updatedAtMs: t0 + 58 * 2000, isRunning: false },
    ],
  }
  const expandedTrees = {
    's-main': {
      placements,
      spawnEvents: [
        { childSessionId: 's-old-done', childName: 'old-bot', placementId: 'p1', timeMs: t0 + 2000 },
        { childSessionId: 's-old-running', childName: 'live-bot', placementId: 'p1', timeMs: t0 + 2000 },
        { childSessionId: 's-recent', childName: 'new-bot', placementId: 'p55', timeMs: t0 + 55 * 2000 },
      ],
      returnEvents: [
        { childSessionId: 's-old-done', childName: 'old-bot', placementId: 'p2', timeMs: t0 + 4000 },
        { childSessionId: 's-recent', childName: 'new-bot', placementId: 'p58', timeMs: t0 + 58 * 2000 },
      ],
    },
  }

  const layout = computeTidyTreeLayout(graph, expandedTrees, {}, {
    direction: 'lr',
    activeSessionId: 's-main',
    railWindowPx: 260,
  })

  assert.equal(layout.byId.has('s-old-done'), false, 'historical pre-window finished subagent should be folded')
  assert.equal(layout.byId.has('s-old-running'), true, 'actively running subagent must NEVER be folded away')
  assert.equal(layout.byId.has('s-recent'), true, 'in-window subagent should be mounted')

  const beforeAnchor = layout.nodes.find((n) => n.kind === 'rail-anchor' && n.anchorPosition === 'before')
  assert.ok(beforeAnchor, 'before rail-anchor should exist')
  assert.equal(beforeAnchor.hiddenSubCount, 1, 'before rail-anchor should record 1 folded historical subagent')
})

test('5. Open Intent Tree lens groups main sessions by intent root and activeIntentFilter filters cleanly', () => {
  const { computeTidyTreeLayout, deriveIntentHierarchyFromSnapshot, checkLayoutNoOverlap } = loadClientHelpers()
  const snap = {
    nodes: [
      { id: 'N-root-a', title: 'Kernel Replacement', status: 'running', parentId: null },
      { id: 'N-child-a1', title: 'Fiber Swap', status: 'running', parentId: 'N-root-a' },
      { id: 'N-root-b', title: 'Docs Cleanup', status: 'accepted', parentId: null },
    ],
  }
  const hier = deriveIntentHierarchyFromSnapshot(snap)
  assert.equal(hier.nodeToRootId['N-child-a1'], 'N-root-a')
  assert.equal(hier.rootsById['N-root-a'].title, 'Kernel Replacement')

  const t0 = 1766500000000
  const graph = {
    workspace: '/tmp/ws',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-m1', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main Kernel', createdAtMs: t0 + 3000, isRunning: true },
      { id: 's-m2', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main Docs', createdAtMs: t0 + 2000, isRunning: false },
      { id: 's-m3', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Scratch Chat', createdAtMs: t0 + 1000, isRunning: false },
    ],
  }
  const intentLinksBySession = {
    's-m1': [{ nodeId: 'N-child-a1', title: 'Fiber Swap', status: 'running' }],
    's-m2': [{ nodeId: 'N-root-b', title: 'Docs Cleanup', status: 'accepted' }],
  }

  const layoutIntent = computeTidyTreeLayout(graph, {}, {}, {
    direction: 'lr',
    lensMode: 'intent',
    intentHierarchy: hier,
    intentLinksBySession,
  })
  const groups = layoutIntent.nodes.filter((n) => n.kind === 'intent-group')
  assert.equal(groups.length, 3)
  assert.equal(groups[0].rootIntentId, 'N-root-a')
  assert.equal(groups[1].rootIntentId, 'N-root-b')
  assert.equal(groups[2].isUnlinked, true)
  assert.equal(checkLayoutNoOverlap(layoutIntent.nodes, 0).length, 0, 'intent-lens groups & sessions must not overlap')

  const layoutFiltered = computeTidyTreeLayout(graph, {}, {}, {
    direction: 'lr',
    lensMode: 'time',
    intentHierarchy: hier,
    intentLinksBySession,
    activeIntentFilterId: 'N-root-a',
  })
  const visSessions = layoutFiltered.nodes.filter((n) => n.kind === 'session')
  assert.deepEqual(visSessions.map((s) => s.id), ['s-m1'])
})

test('6. Compact base-bar swimlanes, orthogonal wait-gap stretch (longer child stretches parent), and isomorphic long-subagent folding', () => {
  const { computeTidyTreeLayout, UNIFORM_BAR_HEIGHT } = loadClientHelpers()
  const t0 = 1766500000000

  // Parent has short [spawn, return] gap (p2 -> p3), while sub-long has 90 steps!
  const parentPlacements = Array.from({ length: 6 }, (_, i) => ({
    id: `p_${i + 1}`,
    parentId: i > 0 ? `p_${i}` : null,
    childIds: i < 5 ? [`p_${i + 2}`] : [],
    kind: i % 2 === 0 ? 'user' : 'assistant',
    title: `Main step ${i + 1}`,
    summary: `Step ${i + 1}`,
    turn: i + 1,
    effectiveTokens: 300,
    totalTokens: 300,
    isOnActivePath: true,
    inActiveModelView: true,
    isCursor: i === 5,
    createdAt: t0 + i * 2000,
  }))

  // 90-step long subagent with huge token counts (to verify compact base-bar row spacing & isomorphic folding)
  const longSubPlacements = Array.from({ length: 90 }, (_, i) => ({
    id: `ls_${i + 1}`,
    parentId: i > 0 ? `ls_${i}` : null,
    childIds: i < 89 ? [`ls_${i + 2}`] : [],
    kind: i % 2 === 0 ? 'tool-call' : 'assistant',
    title: `Long sub step ${i + 1}`,
    summary: `Work ${i + 1}`,
    turn: i + 1,
    effectiveTokens: 8000,
    totalTokens: 8000,
    isOnActivePath: true,
    inActiveModelView: true,
    isCursor: i === 89,
    createdAt: t0 + 2100 + i * 20,
  }))

  // Second parallel subagent on lane 1 with tall token pillars
  const sub2Placements = Array.from({ length: 5 }, (_, i) => ({
    id: `s2_${i + 1}`,
    parentId: i > 0 ? `s2_${i}` : null,
    childIds: i < 4 ? [`s2_${i + 2}`] : [],
    kind: 'assistant',
    title: `Sub2 step ${i + 1}`,
    effectiveTokens: 12000,
    totalTokens: 12000,
    isOnActivePath: true,
    inActiveModelView: true,
    isCursor: i === 4,
    createdAt: t0 + 2200 + i * 50,
  }))

  const graph = {
    workspace: '/tmp/ws',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-main', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main', createdAtMs: t0 },
      { id: 's-long', kind: 'session', isMain: false, parentId: 's-main', title: 'LongWorker', agentName: 'LongWorker', createdAtMs: t0 + 2050 },
      { id: 's-tall', kind: 'session', isMain: false, parentId: 's-main', title: 'TallWorker', agentName: 'TallWorker', createdAtMs: t0 + 2150 },
    ],
  }

  const expandedTrees = {
    's-main': {
      sessionId: 's-main',
      hasContextTree: true,
      placements: parentPlacements,
      activeCursorPlacementId: 'p_6',
      spawnEvents: [
        { placementId: 'p_2', childSessionId: 's-long', childName: 'LongWorker', turn: 2 },
        { placementId: 'p_2', childSessionId: 's-tall', childName: 'TallWorker', turn: 2 },
      ],
      returnEvents: [
        { placementId: 'p_3', childSessionId: 's-long', childName: 'LongWorker', turn: 3, status: 'finished' },
        { placementId: 'p_5', childSessionId: 's-tall', childName: 'TallWorker', turn: 5, status: 'finished' },
      ],
    },
    's-long': {
      sessionId: 's-long',
      hasContextTree: true,
      placements: longSubPlacements,
      activeCursorPlacementId: 'ls_90',
    },
    's-tall': {
      sessionId: 's-tall',
      hasContextTree: true,
      placements: sub2Placements,
      activeCursorPlacementId: 's2_5',
    },
  }

  const layout = computeTidyTreeLayout(graph, expandedTrees, {}, {
    direction: 'lr',
    activeSessionId: 's-main',
    expandedSessionChildren: { 's-main': true },
    tokenHeight: { enabled: true, mode: 'token', scale: 'log' },
    railWindowPx: 640,
  })

  // 1. Long 90-step subagent must fold isomorphically with its own rail-anchor chip!
  const longSubAnchors = layout.nodes.filter((n) => n.kind === 'rail-anchor' && n.sessionId === 's-long')
  assert.ok(longSubAnchors.length >= 1, 'expected 90-step mounted subagent to fold with rail-anchor')

  // 2. Mounted subagent box height is strictly UNIFORM_BAR_HEIGHT (18px, NO 120px white card!)
  const longNode = layout.byId.get('s-long')
  const tallNode = layout.byId.get('s-tall')
  assert.equal(longNode.h, UNIFORM_BAR_HEIGHT)
  assert.equal(tallNode.h, UNIFORM_BAR_HEIGHT)

  // 3. Compact base-bar row spacing: vertical pitch between lane 0 and lane 1 ignores tall valSpan spikes (<< 80px!)
  const lanePitch = Math.abs(tallNode.y - longNode.y)
  assert.ok(lanePitch >= UNIFORM_BAR_HEIGHT + 6 && lanePitch <= 64, `expected compact lane pitch, got ${lanePitch}px`)

  // 4. Orthogonal time-aligned wait-gap: s-long returns to p_3, so parent's p_3 was stretched rightward >= s-long's end!
  const longLink = layout.mountedSubagentLinks.find((l) => l.childSessionId === 's-long')
  assert.ok(longLink && longLink.hasReturn, 'expected visible return on s-long')
  assert.ok(
    longLink.returnX >= longLink.childEndX - 2,
    `expected parent returnX (${longLink.returnX}) >= childEndX (${longLink.childEndX}) after wait-gap stretch`,
  )
})

test('7. Three-level intent handoff streams classify same, sub-intent, inherited, and independent accurately', () => {
  const { computeTidyTreeLayout, deriveIntentHierarchyFromSnapshot } = loadClientHelpers()
  const t0 = 1766500000000
  const hier = deriveIntentHierarchyFromSnapshot({
    nodes: [
      { id: 'N-parent', title: 'Main Goal', status: 'running', parentId: null },
      { id: 'N-sub', title: 'Sub Task', status: 'accepted', parentId: 'N-parent' },
      { id: 'N-other', title: 'Side Task', status: 'running', parentId: null },
    ],
  })

  const parentPlacements = Array.from({ length: 6 }, (_, i) => ({
    id: `p_${i + 1}`,
    parentId: i > 0 ? `p_${i}` : null,
    childIds: i < 5 ? [`p_${i + 2}`] : [],
    kind: i % 2 === 0 ? 'user' : 'assistant',
    title: `Step ${i + 1}`,
    turn: i + 1,
    effectiveTokens: 200,
    totalTokens: 200,
    isOnActivePath: true,
    inActiveModelView: true,
    isCursor: i === 5,
    createdAt: t0 + i * 1000,
  }))

  const graph = {
    workspace: '/tmp/ws',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-main', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main', createdAtMs: t0 },
      { id: 's-same', kind: 'session', isMain: false, parentId: 's-main', title: 'Same', createdAtMs: t0 + 1000 },
      { id: 's-split', kind: 'session', isMain: false, parentId: 's-main', title: 'Split', createdAtMs: t0 + 2000 },
      { id: 's-inh', kind: 'session', isMain: false, parentId: 's-main', title: 'Inherited', createdAtMs: t0 + 3000 },
      { id: 's-ind', kind: 'session', isMain: false, parentId: 's-main', title: 'Independent', createdAtMs: t0 + 4000 },
    ],
  }
  const expandedTrees = {
    's-main': {
      sessionId: 's-main',
      hasContextTree: true,
      placements: parentPlacements,
      activeCursorPlacementId: 'p_6',
      spawnEvents: [
        { placementId: 'p_1', childSessionId: 's-same', childName: 'Same', turn: 1 },
        { placementId: 'p_2', childSessionId: 's-split', childName: 'Split', turn: 2 },
        { placementId: 'p_3', childSessionId: 's-inh', childName: 'Inherited', turn: 3 },
        { placementId: 'p_4', childSessionId: 's-ind', childName: 'Independent', turn: 4 },
      ],
      returnEvents: [
        { placementId: 'p_5', childSessionId: 's-same', childName: 'Same', turn: 5, status: 'finished' },
        { placementId: 'p_5', childSessionId: 's-split', childName: 'Split', turn: 5, status: 'finished' },
      ],
    },
  }
  const intentLinksBySession = {
    's-main': [{ nodeId: 'N-parent', title: 'Main Goal', status: 'running' }],
    's-same': [{ nodeId: 'N-parent', title: 'Main Goal', status: 'running' }],
    's-split': [{ nodeId: 'N-sub', title: 'Sub Task', status: 'accepted' }],
    's-ind': [{ nodeId: 'N-other', title: 'Side Task', status: 'running' }],
  }

  const layout = computeTidyTreeLayout(graph, expandedTrees, {}, {
    direction: 'lr',
    activeSessionId: 's-main',
    expandedSessionChildren: { 's-main': true },
    intentLinksBySession,
    intentHierarchy: hier,
  })

  const byChild = new Map(layout.mountedSubagentLinks.map((l) => [l.childSessionId, l]))
  assert.equal(byChild.get('s-same')?.intentFlows?.[0]?.mode, 'same')
  assert.equal(byChild.get('s-split')?.intentFlows?.[0]?.mode, 'sub-intent')
  assert.equal(byChild.get('s-split')?.intentFlows?.[0]?.parentIntentId, 'N-parent')
  assert.equal(byChild.get('s-split')?.intentFlows?.[0]?.isCompleted, true)
  assert.equal(byChild.get('s-inh')?.intentFlows?.[0]?.mode, 'inherited')
  assert.equal(byChild.get('s-ind')?.intentFlows?.[0]?.mode, 'independent')
  assert.equal(byChild.get('s-ind')?.intentFlows?.[0]?.parentIntentId, null)
})

test('8. React UI: mounted subagents hide default white pills (float on hover), split valbar Z-layers & render orthogonal connectors', async (t) => {
  const { JSDOM } = await import('jsdom')
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { act } = React

  const dom = new JSDOM('<!doctype html><html><body><main data-conversation-scroll></main><aside id="mount"></aside></body></html>', {
    pretendToBeVisual: true,
    url: 'https://fixture.invalid',
  })
  const w = dom.window
  const frames = new Map()
  let frameSeq = 0
  let now = 0

  const t0 = 1766500000000
  const workspace = '/tmp/ws-ui'
  const graphResp = {
    ok: true,
    workspace,
    rootId: 'WORKSPACE_ROOT',
    stats: { total: 2, mains: 1, children: 1 },
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-ui', parentId: null },
      { id: 's-main', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main UI', createdAtMs: t0, hasContextTree: true },
      { id: 's-sub', kind: 'session', isMain: false, parentId: 's-main', title: 'Sub UI', agentName: 'Sub UI', createdAtMs: t0 + 1500, hasContextTree: true },
    ],
    edges: [
      { source: 'WORKSPACE_ROOT', target: 's-main' },
      { source: 's-main', target: 's-sub' },
    ],
  }
  const mainTree = {
    ok: true,
    sessionId: 's-main',
    hasContextTree: true,
    activeCursorPlacementId: 'p_4',
    placements: [1, 2, 3, 4].map((n) => ({
      id: `p_${n}`,
      parentId: n > 1 ? `p_${n - 1}` : null,
      childIds: n < 4 ? [`p_${n + 1}`] : [],
      kind: n % 2 === 1 ? 'user' : 'assistant',
      title: n <= 2
        ? `Main ${n} intent_tree N-a1b2c3d4`
        : (n === 4 ? `Main ${n} casual chat mention of N-a1b2c3d4` : `Main ${n}`),
      effectiveTokens: 4000,
      totalTokens: 4000,
      isOnActivePath: true,
      inActiveModelView: true,
      isCursor: n === 4,
      createdAt: t0 + n * 1000,
    })),
    spawnEvents: [{ placementId: 'p_2', childSessionId: 's-sub', childName: 'Sub UI', turn: 2 }],
    returnEvents: [{ placementId: 'p_4', childSessionId: 's-sub', childName: 'Sub UI', turn: 4, status: 'finished' }],
  }
  const subTree = {
    ok: true,
    sessionId: 's-sub',
    hasContextTree: true,
    activeCursorPlacementId: 'sp_2',
    placements: [1, 2].map((n) => ({
      id: `sp_${n}`,
      parentId: n > 1 ? `sp_${n - 1}` : null,
      childIds: n < 2 ? [`sp_${n + 1}`] : [],
      kind: 'assistant',
      title: n === 1 ? `Sub ${n} intent_tree N-a1b2c3d4` : `Sub ${n}`,
      effectiveTokens: 6000,
      totalTokens: 6000,
      isOnActivePath: true,
      inActiveModelView: true,
      isCursor: n === 2,
      createdAt: t0 + 1600 + n * 400,
    })),
  }

  w.__DSH_INTENT_TREE_LINKS__ = {
    [workspace]: {
      's-main': [
        { nodeId: 'N-1', title: 'Goal 1', status: 'running', parentId: null },
        { nodeId: 'N-a1b2c3d4', title: 'Handed Off Subtask', status: 'accepted', parentId: 'N-1' },
      ],
      's-sub': [{ nodeId: 'N-1', title: 'Goal 1', status: 'running', parentId: null }],
    },
  }

  const mockFetch = async (url) => {
    const s = String(url)
    if (s.includes('dsh-intent-tree.session-links')) {
      return new Response('Not Found', { status: 404 })
    }
    if (s.includes('session-tree')) {
      const u = new URL(s, 'http://localhost')
      const sid = u.searchParams.get('sessionId')
      const body = sid === 's-main' ? mainTree : sid === 's-sub' ? subTree : { ok: true, sessionId: sid, placements: [] }
      return new Response(JSON.stringify(body), { status: 200 })
    }
    return new Response(JSON.stringify(graphResp), { status: 200 })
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

  w.HTMLElement.prototype.getBoundingClientRect = function () {
    return { left: 0, top: 0, width: 900, height: 600, right: 900, bottom: 600 }
  }

  const mount = w.document.getElementById('mount')
  const root = createRoot(mount)
  t.after(async () => {
    await act(async () => root.unmount())
    w.close()
    for (const [k, desc] of saved) {
      if (desc) Object.defineProperty(globalThis, k, desc)
      else delete globalThis[k]
    }
  })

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

  const { NodeTreeApp } = loadClientHelpers()
  const useSessions = (sel) => sel({
    byId: {
      's-main': { id: 's-main', cwd: workspace, retainedBy: { mainView: 1 }, status: 'idle' },
      's-sub': { id: 's-sub', cwd: workspace, status: 'idle' },
    },
  })

  await act(async () => {
    root.render(React.createElement(NodeTreeApp, { ctx: {}, sessionId: 's-main', useSessions }))
  })
  await flush()

  // 1. Mounted subagent floats its nameplate hidden by default (NO default white card!)
  const floatPill = mount.querySelector('[data-session-id="s-sub"] [data-mounted-float-pill]')
  assert.ok(floatPill, 'expected mounted floating nameplate element')
  assert.equal(floatPill.getAttribute('data-mounted-float-pill'), 'hidden')

  // 2. Orthogonal connector + intent handoff stream rendered with straight L segments (no Bezier C curve on return!)
  const mountLink = mount.querySelector('[data-mounted-link="s-sub"][data-mounted-orthogonal="1"]')
  assert.ok(mountLink, 'expected orthogonal mounted connector group')
  const retPath = mountLink.querySelector('[data-mounted-return-arc="s-sub"]')
  assert.ok(retPath, 'expected orthogonal return path')
  assert.ok(!retPath.getAttribute('d').includes('C'), `expected orthogonal L return path without Bezier C, got ${retPath.getAttribute('d')}`)
  assert.ok(mountLink.querySelector('[data-intent-handoff="N-1"][data-intent-handoff-mode="same"]'), 'expected same-intent handoff stream')

  // 2b. Child tool-call-derived intent chapter band clips parent band at orange spawn line WITHOUT green dot,
  // shares identical root color with parent band, and stays calm (ZERO cross-rail wires) until hovered!
  const parentHandoffBand = mount.querySelector('[data-intent-chapter-band="N-a1b2c3d4"][data-intent-session-id="s-main"]')
  const childHandoffBand = mount.querySelector('[data-intent-chapter-band="N-a1b2c3d4"][data-intent-session-id="s-sub"]')
  assert.ok(parentHandoffBand, 'expected parent intent chapter band for N-a1b2c3d4')
  assert.ok(childHandoffBand, 'expected child intent chapter band for N-a1b2c3d4')
  assert.equal(parentHandoffBand.getAttribute('data-intent-handoff-clipped'), '1', 'parent band handed off to child tool-call band must clip at spawn line (ignoring later casual text mention)')
  assert.equal(parentHandoffBand.getAttribute('data-intent-has-endcap'), '0', 'handed-off parent band must not draw green completion dot')
  assert.equal(parentHandoffBand.querySelector('[data-intent-chapter-endcap]'), null, 'handed-off parent band must render zero green circle endcaps')
  assert.ok(parentHandoffBand.getAttribute('data-intent-color'), 'expected deterministic intent color on parent band')
  assert.equal(
    parentHandoffBand.getAttribute('data-intent-color'),
    childHandoffBand.getAttribute('data-intent-color'),
    'parent and child bands of the same intent root must share the exact same color',
  )
  assert.equal(
    mount.querySelector('[data-intent-chapter-handoff="N-a1b2c3d4"][data-intent-handoff-child="s-sub"]'),
    null,
    'calm default state must not clutter canvas with cross-rail blue handoff connectors',
  )

  // 3. Switch to TokenHeight mode -> verify 2-layer Z-ordering (valbars behind base atoms; hovering sub promotes sub valbars to spotlight!)
  const tokBtn = mount.querySelector('[data-nt-viz-mode]')
  assert.ok(tokBtn, 'expected viz mode toggle button')
  await act(async () => { tokBtn.click() })
  await flush()
  const bgValLayer = mount.querySelector('[data-nt-valbar-layer="background"]')
  const atomBaseLayer = mount.querySelector('.nt-layer-atoms')
  assert.ok(bgValLayer && atomBaseLayer, 'expected split background valbar layer and front base atom layer')
  // Background valbar layer MUST appear before .nt-layer-atoms in SVG DOM order!
  assert.ok(Boolean(bgValLayer.compareDocumentPosition(atomBaseLayer) & 4), 'valbar background layer must precede solid base atom layer')

  // Hover a subagent atom -> nameplate floats open AND subagent valbars move to top spotlight layer!
  const subAtom = mount.querySelector('[data-node-id="ctx::s-sub::sp_1"]')
  assert.ok(subAtom, 'expected auto-previewed inline subagent atom')
  await act(async () => {
    subAtom.dispatchEvent(new w.MouseEvent('mouseover', { bubbles: true }))
  })
  await flush()
  assert.equal(
    mount.querySelector('[data-session-id="s-sub"] [data-mounted-float-pill]')?.getAttribute('data-mounted-float-pill'),
    'open',
    'hovering subagent rail atom must reveal left-floating nameplate',
  )
  const spotLayer = mount.querySelector('[data-nt-valbar-layer="spotlight"]')
  assert.ok(spotLayer, 'hovering subagent must promote its value pillars to top spotlight layer')
  assert.ok(Boolean(atomBaseLayer.compareDocumentPosition(spotLayer) & 4), 'spotlight valbar layer must render AFTER solid base atom layer')
  assert.ok(spotLayer.querySelector('[data-atom-session-id="s-sub"]'), 'spotlight layer must contain hovered subagent value bars')
})

test('9. Child->lead comm arrows render without parent commEvents, streaming same-turn assistant merges, and legacy vertical tree stays retired', () => {
  const { computeTidyTreeLayout, mergeDomLiveTailPlacements, resolveViewportMatchedNodeId } = loadClientHelpers()
  const t0 = 1766500000000

  // 1. Child->lead commEvents draw directional parent-child arrows even when parent commEvents is empty;
  //    parent returnEvents/commEvents also resolve via targetSessionId.
  const graph = {
    workspace: '/tmp/ws-comm',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'astra', title: 'Astra', createdAtMs: t0 + 1000 },
    ],
  }
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'container', title: 'Tools', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'p_3', parentId: 'p_2', childIds: [], kind: 'assistant', title: 'Wrap', turn: 3, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 4000 },
      ],
      spawnEvents: [{ placementId: 'p_1', childSessionId: 's-child', childName: 'astra', turn: 1, timeMs: t0 + 500 }],
      commEvents: [],
      returnEvents: [],
    },
    's-child': {
      sessionId: 's-child',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_2'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'c_2', parentId: 'c_1', childIds: [], kind: 'assistant', title: 'Reply', turn: 2, effectiveTokens: 90, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 2500 },
      ],
      commEvents: [
        { placementId: 'c_2', direction: 'out', targetAgent: 'lead', targetSessionId: null, turn: 2, timeMs: t0 + 2500, summary: 'report back' },
      ],
    },
  }
  const lr = computeTidyTreeLayout(graph, expanded, {}, {
    direction: 'lr',
    activeSessionId: 's-parent',
    expandedSessions: { 's-parent': true, 's-child': true },
    expandedSessionChildren: { 's-parent': true },
  })
  const c2p = lr.mountedCommLinks.find((l) => l.kind === 'parent-child' && l.flowDirection === 'in')
  assert.ok(c2p, 'child->lead commEvents must synthesize directional parent-child comm arc in LR')
  assert.equal(c2p.fromSessionId, 's-child')
  assert.equal(c2p.toSessionId, 's-parent')
  // Strictly orthogonal vertical/L-step barrier anchored on solid base edges (never tall value-pillar tips, never backwards past spawn)
  const childBox = lr.byId.get('s-child')
  const childStartX = childBox.x - childBox.w / 2
  const childEndX = c2p.x1
  assert.ok(c2p.x2 >= childStartX, `comm barrier x2 (${c2p.x2}) must not point backwards past child spawn (${childStartX})`)
  assert.ok(c2p.x2 >= childEndX, `comm barrier must be monotonic forward (x1=${c2p.x1}, x2=${c2p.x2})`)
  assert.equal(c2p.y1, childBox.y - 9, `comm barrier y1 (${c2p.y1}) must anchor on solid child base top edge (${childBox.y - 9})`)

  // Tall child value pillar must NEVER pull the comm barrier endpoint up into the pillar
  const tallExpanded = structuredClone(expanded)
  tallExpanded['s-child'].placements[1].effectiveTokens = 80000
  tallExpanded['s-child'].placements[1].totalTokens = 80000
  tallExpanded['s-child'].placements[1].kind = 'container'
  const lrTall = computeTidyTreeLayout(graph, tallExpanded, {}, {
    direction: 'lr',
    activeSessionId: 's-parent',
    expandedSessions: { 's-parent': true, 's-child': true },
    expandedSessionChildren: { 's-parent': true },
  })
  const c2pTall = lrTall.mountedCommLinks.find((l) => l.kind === 'parent-child' && l.flowDirection === 'in')
  const tallChildBox = lrTall.byId.get('s-child')
  assert.ok(c2pTall, 'expected comm barrier with tall child pillar')
  assert.equal(c2pTall.y1, tallChildBox.y - 9, 'tall yellow/blue value pillar must NOT move comm barrier off the solid base bar')

  // TB symmetry: horizontal orthogonal barrier anchored on solid base edges
  const tb = computeTidyTreeLayout(graph, tallExpanded, {}, {
    direction: 'tb',
    activeSessionId: 's-parent',
    expandedSessions: { 's-parent': true, 's-child': true },
    expandedSessionChildren: { 's-parent': true },
  })
  const c2pTB = tb.mountedCommLinks.find((l) => l.kind === 'parent-child' && l.flowDirection === 'in')
  const tbChildBox = tb.byId.get('s-child')
  assert.ok(c2pTB, 'expected comm barrier in TB')
  assert.equal(c2pTB.x1, tbChildBox.x - 9, 'TB comm barrier must anchor on solid child base left edge')
  assert.ok(c2pTB.y2 >= c2pTB.y1, 'TB comm barrier must be monotonic forward')

  // 2. Default UI (no explicit expandedSessionChildren, parent rail collapsed) must NOT auto-expand legacy vertical subtree
  const collapsedLayout = computeTidyTreeLayout(graph, {}, {}, {
    direction: 'lr',
    activeSessionId: 's-child',
    expandedSessions: {},
  })
  assert.equal(collapsedLayout.byId.get('s-child'), undefined, 'unexpanded parent rail must not auto-open legacy vertical child subtree')

  // 3. Same-turn streaming assistant DOM reply merges when backend only has user+container for maxKnownTurn
  const merged = mergeDomLiveTailPlacements(
    {
      sessionId: 's-parent',
      source: 'context-sqlite',
      placements: [
        { id: 'u158', kind: 'user', turn: 158, summary: 'Go', isOnActivePath: true },
        { id: 't158', kind: 'container', turn: 158, summary: 'Tools', isOnActivePath: true, isCursor: true },
      ],
      activeCursorPlacementId: 't158',
    },
    [
      { id: 'dom_158_u', kind: 'user', turn: 158, summary: 'Go' },
      { id: 'dom_158_a', kind: 'assistant', turn: 158, summary: 'Streaming reply now' },
    ],
    's-parent',
  )
  assert.equal(merged.placements.length, 3, 'streaming assistant reply in maxKnownTurn should append')
  assert.equal(merged.placements[2].kind, 'assistant')

  // 4. Viewport match for assistant turn without backend assistant placement prefers container over user
  const matched = resolveViewportMatchedNodeId(
    { turn: 158, kind: 'assistant', text: '' },
    [
      { id: 'ctx::u158', sessionId: 's-parent', kind: 'context', placement: { id: 'u158', kind: 'user', turn: 158, summary: 'Go' } },
      { id: 'ctx::t158', sessionId: 's-parent', kind: 'context', placement: { id: 't158', kind: 'container', turn: 158, summary: 'Tools' } },
    ],
    's-parent',
  )
  assert.equal(matched, 'ctx::t158')
})

test('10. Workspace graph view stays stable across parent/subagent switches and dom-live timestamps never teleport subagents to tail', () => {
  const {
    computeTidyTreeLayout,
    resolveGraphViewKey,
    shouldKeepOpenTreeOnSessionSwitch,
    domPlacementsSignature,
  } = loadClientHelpers()

  // 1. Graph view key is invariant across activeSid switches within the same workspace
  assert.equal(
    resolveGraphViewKey('/root/dsh-context-os', 's-parent'),
    resolveGraphViewKey('/root/dsh-context-os', 's-child'),
  )
  assert.notEqual(
    resolveGraphViewKey('/root/dsh-context-os', 's-parent'),
    resolveGraphViewKey('/root/other-repo', 's-parent'),
  )
  assert.notEqual(
    resolveGraphViewKey('', 's-parent'),
    resolveGraphViewKey('', 's-child'),
  )

  // 2. Switching between open parent and mounted subagent keeps open tree intact; unrelated session resets
  const graphNodes = [
    { id: 'WORKSPACE_ROOT', kind: 'workspace' },
    { id: 's-parent', kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true },
    { id: 's-child', kind: 'session', parentId: 's-parent', isMain: false },
    { id: 's-other', kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true },
  ]
  assert.equal(
    shouldKeepOpenTreeOnSessionSwitch(graphNodes, { 's-parent': true }, 's-parent', 's-child'),
    true,
    'double-clicking mounted child must preserve open parent rail',
  )
  assert.equal(
    shouldKeepOpenTreeOnSessionSwitch(graphNodes, { 's-parent': true, 's-child': true }, 's-child', 's-parent'),
    true,
    'navigating back up to open parent must preserve open tree',
  )
  assert.equal(
    shouldKeepOpenTreeOnSessionSwitch(graphNodes, { 's-parent': true }, 's-parent', 's-other'),
    true,
    'switching to another main session in the SAME workspace must preserve open tree untouched (focus-only change)',
  )
  assert.equal(
    shouldKeepOpenTreeOnSessionSwitch(graphNodes, { 's-parent': true }, 's-parent', 's-foreign-ws'),
    false,
    'switching to a session outside the current workspace graph resets expansion state',
  )

  // 3. dom-live parent placements with small relative createdAt (1,2,3...) must NEVER teleport epoch-timestamped subagents to rail tail
  const now = 1798076744580
  const domLiveGraph = {
    workspace: '/root/dsh-context-os',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Main', createdAtMs: now - 200000 },
      { id: 's-a', kind: 'session', isMain: false, parentId: 's-parent', title: 'SubA', agentName: 'sub-a', createdAtMs: now - 100000 },
      { id: 's-b', kind: 'session', isMain: false, parentId: 's-parent', title: 'SubB', agentName: 'sub-b', createdAtMs: now - 10000 },
    ],
  }
  const makeChildTrees = () => ({
    's-a': {
      sessionId: 's-a',
      hasContextTree: true,
      placements: [{ id: 'a1', kind: 'assistant', title: 'A work', turn: 1, isOnActivePath: true, isCursor: true, createdAt: now - 99000 }],
    },
    's-b': {
      sessionId: 's-b',
      hasContextTree: true,
      placements: [{ id: 'b1', kind: 'assistant', title: 'B work', turn: 1, isOnActivePath: true, isCursor: true, createdAt: now - 9000 }],
    },
  })
  // 3a. Pure dom-live parent (createdAt 1..8, no spawnEvents) must NOT fabricate swimlane anchors at the tail
  const pureDomLiveLr = computeTidyTreeLayout(domLiveGraph, {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      source: 'dom-live',
      placements: Array.from({ length: 8 }, (_, i) => ({
        id: `dom_p_${i + 1}`,
        parentId: i > 0 ? `dom_p_${i}` : null,
        childIds: i < 7 ? [`dom_p_${i + 2}`] : [],
        kind: i % 2 === 0 ? 'user' : 'assistant',
        title: `Row ${i + 1}`,
        turn: i + 1,
        createdAt: i + 1, // small DOM index, NOT epoch ms!
        isOnActivePath: true,
        isCursor: i === 7,
      })),
    },
    ...makeChildTrees(),
  }, {}, {
    direction: 'lr',
    activeSessionId: 's-parent',
    expandedSessions: { 's-parent': true, 's-a': true, 's-b': true },
    explicitExpandedSessionIds: { 's-parent': true, 's-a': true, 's-b': true },
    expandedSessionChildren: { 's-parent': true },
  })
  assert.equal(pureDomLiveLr.mountedSubagentLinks.length, 0, 'pure dom-live parent must not attach subagents onto tail DOM indices')

  // 3b. Mixed tree (real epoch history + appended dom-live rows with createdAt=1,2) keeps unlinked fallback away from dom-live tail
  const mixedLr = computeTidyTreeLayout(domLiveGraph, {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      source: 'session-log',
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-a', childName: 'sub-a', turn: 2, timeMs: now - 101000 }],
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, createdAt: now - 200000, isOnActivePath: true },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'container', title: 'Spawn', turn: 2, createdAt: now - 101000, isOnActivePath: true },
        { id: 'p_3', parentId: 'p_2', childIds: ['p_4'], kind: 'assistant', title: 'Wait', turn: 3, createdAt: now - 50000, isOnActivePath: true },
        { id: 'p_4', parentId: 'p_3', childIds: ['dom_tail'], kind: 'assistant', title: 'Later', turn: 4, createdAt: now - 1000, isOnActivePath: true },
        { id: 'dom_tail', parentId: 'p_4', childIds: [], kind: 'assistant', title: 'Streaming', turn: 5, createdAt: 1, isOnActivePath: true, isCursor: true },
      ],
    },
    ...makeChildTrees(),
  }, {}, {
    direction: 'lr',
    activeSessionId: 's-parent',
    expandedSessions: { 's-parent': true, 's-a': true, 's-b': true },
    explicitExpandedSessionIds: { 's-parent': true, 's-a': true, 's-b': true },
    expandedSessionChildren: { 's-parent': true },
  })
  const tailAtom = mixedLr.nodes.find((n) => n.sessionId === 's-parent' && n.placementId === 'dom_tail')
  const linkA = mixedLr.mountedSubagentLinks.find((l) => l.childSessionId === 's-a')
  const linkB = mixedLr.mountedSubagentLinks.find((l) => l.childSessionId === 's-b')
  assert.ok(tailAtom && linkA && linkB, 'expected mounted links on mixed parent')
  const tailRightEdge = Math.round(tailAtom.x + tailAtom.w / 2)
  assert.ok(linkA.fromX < tailRightEdge, `SubA must not teleport to dom-live tail (${linkA.fromX} vs ${tailRightEdge})`)
  assert.ok(linkB.fromX < tailRightEdge, `SubB must not teleport to dom-live tail (${linkB.fromX} vs ${tailRightEdge})`)

  // 4. Identical dom-live scans produce the same signature (skipping redundant full re-layouts during streaming)
  const scan1 = [{ id: 'dom_1', turn: 1, kind: 'assistant', title: 'Hello' }]
  const scan2 = [{ id: 'dom_1', turn: 1, kind: 'assistant', title: 'Hello' }]
  const scan3 = [{ id: 'dom_1', turn: 1, kind: 'assistant', title: 'Hello world' }]
  assert.equal(domPlacementsSignature(scan1), domPlacementsSignature(scan2))
  assert.notEqual(domPlacementsSignature(scan1), domPlacementsSignature(scan3))
})

test('11. True comm barriers align sender END -> receiver START via waitGap in LR & TB', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766500000000
  const graph = {
    workspace: '/tmp/ws-comm-barrier',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'astra', title: 'Astra', createdAtMs: t0 + 1000 },
    ],
  }
  // Child has distinct expanded sending atoms (not a single collapsed container)
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'assistant', title: 'Spawn', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'p_3', parentId: 'p_2', childIds: ['p_4'], kind: 'assistant', title: 'Recv1', turn: 3, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2500 },
        { id: 'p_4', parentId: 'p_3', childIds: ['p_5'], kind: 'assistant', title: 'SendOut', turn: 4, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 3500 },
        { id: 'p_5', parentId: 'p_4', childIds: [], kind: 'assistant', title: 'End', turn: 5, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 6000 },
      ],
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-child', childName: 'astra', turn: 2, timeMs: t0 + 500 }],
      returnEvents: [{ placementId: 'p_5', childSessionId: 's-child', childName: 'astra', turn: 5, timeMs: t0 + 6000 }],
      commEvents: [
        { placementId: 'p_3', direction: 'in', peerSessionId: 's-child', turn: 3, timeMs: t0 + 2400, summary: 'mid report' },
        { placementId: 'p_4', direction: 'out', peerSessionId: 's-child', turn: 4, timeMs: t0 + 3500, summary: 'follow up' },
      ],
    },
    's-child': {
      sessionId: 's-child',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_2'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'c_2', parentId: 'c_1', childIds: ['c_3'], kind: 'assistant', title: 'SendMid', turn: 2, effectiveTokens: 180, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2300 },
        { id: 'c_3', parentId: 'c_2', childIds: [], kind: 'assistant', title: 'Finish', turn: 3, effectiveTokens: 200, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 5500 },
      ],
      commEvents: [
        { placementId: 'c_2', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 2300, summary: 'mid report' },
        { placementId: 'c_3', direction: 'in', targetAgent: 'lead', turn: 3, timeMs: t0 + 3600, summary: 'follow up' },
      ],
    },
  }

  for (const dir of ['lr', 'tb']) {
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: dir,
      activeSessionId: 's-parent',
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })
    const comms = layout.mountedCommLinks.filter((l) => l.kind === 'parent-child')
    const commIn = comms.find((c) => c.flowDirection === 'in')
    const commOut = comms.find((c) => c.flowDirection === 'out')
    assert.ok(commIn && commOut, `${dir}: expected both in and out comm barriers`)

    const isTB = dir === 'tb'
    const c2Node = layout.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'c_2')
    const c3Node = layout.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'c_3')
    const p3Node = layout.nodes.find((n) => n.sessionId === 's-parent' && n.placementId === 'p_3')
    const p4Node = layout.nodes.find((n) => n.sessionId === 's-parent' && n.placementId === 'p_4')
    assert.ok(c2Node && c3Node && p3Node && p4Node, `${dir}: expected parent & child atom nodes`)

    // Textbook Lamport barrier for IN (child -> parent):
    //   child SEND (c_2 END) === parent RECV (p_3 START) — straight vertical/horizontal line via waitGap!
    const c2End = isTB ? Math.round(c2Node.y + c2Node.h / 2) : Math.round(c2Node.x + c2Node.w / 2)
    const p3Start = isTB ? Math.round(p3Node.y - p3Node.h / 2) : Math.round(p3Node.x - p3Node.w / 2)
    const inSrc = isTB ? commIn.y1 : commIn.x1
    const inDst = isTB ? commIn.y2 : commIn.x2
    assert.ok(Math.abs(inSrc - c2End) <= 1, `${dir}: comm-in source (${inSrc}) must leave from child c_2 END (${c2End})`)
    assert.ok(Math.abs(inDst - p3Start) <= 1, `${dir}: comm-in target (${inDst}) must land at parent p_3 START (${p3Start})`)
    assert.ok(Math.abs(inSrc - inDst) <= 1, `${dir}: waitGap must align comm-in flush (${inSrc} vs ${inDst})`)

    // Textbook Lamport barrier for OUT (parent -> child):
    //   parent SEND (p_4 END) -> child RECV (c_3 START)
    const p4End = isTB ? Math.round(p4Node.y + p4Node.h / 2) : Math.round(p4Node.x + p4Node.w / 2)
    const c3Start = isTB ? Math.round(c3Node.y - c3Node.h / 2) : Math.round(c3Node.x - c3Node.w / 2)
    const outSrc = isTB ? commOut.y1 : commOut.x1
    const outDst = isTB ? commOut.y2 : commOut.x2
    assert.ok(Math.abs(outSrc - p4End) <= 1, `${dir}: comm-out source (${outSrc}) must leave from parent p_4 END (${p4End})`)
    assert.ok(Math.abs(outDst - c3Start) <= 1, `${dir}: comm-out target (${outDst}) must land at child c_3 START (${c3Start})`)
    assert.ok(outDst >= outSrc - 1, `${dir}: comm-out must never point backwards (${outSrc} -> ${outDst})`)
    assert.ok(inDst >= inSrc - 1, `${dir}: comm-in must never point backwards (${inSrc} -> ${inDst})`)
    assert.equal(commIn.count, undefined, `${dir}: distinct comm events must not be merged into ×N`)
  }
})

test('13. Contradictory parent atom with BOTH out-comm and coarse return NEVER draws backwards arrows in LR & TB (Astra Blocker #1)', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766500000000
  const graph = {
    workspace: '/tmp/ws-comm-conflict',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'astra', title: 'Astra', createdAtMs: t0 + 1000 },
    ],
  }
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'assistant', title: 'Spawn', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'p_3', parentId: 'p_2', childIds: ['p_4'], kind: 'assistant', title: 'Recv1', turn: 3, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2500 },
        { id: 'p_4', parentId: 'p_3', childIds: ['p_5'], kind: 'assistant', title: 'SendAndBadReturn', turn: 4, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 3500 },
        { id: 'p_5', parentId: 'p_4', childIds: [], kind: 'assistant', title: 'End', turn: 5, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 6000 },
      ],
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-child', childName: 'astra', turn: 2, timeMs: t0 + 500 }],
      // Contradictory coarse return placed on the exact same parent atom p_4 that sends an out message to s-child!
      returnEvents: [{ placementId: 'p_4', childSessionId: 's-child', childName: 'astra', turn: 4, timeMs: t0 + 3500 }],
      commEvents: [
        { placementId: 'p_3', direction: 'in', peerSessionId: 's-child', turn: 3, timeMs: t0 + 2400, summary: 'mid report' },
        { placementId: 'p_4', direction: 'out', peerSessionId: 's-child', turn: 4, timeMs: t0 + 3500, summary: 'follow up' },
      ],
    },
    's-child': {
      sessionId: 's-child',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_2'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'c_2', parentId: 'c_1', childIds: ['c_3'], kind: 'assistant', title: 'SendMid', turn: 2, effectiveTokens: 180, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2300 },
        { id: 'c_3', parentId: 'c_2', childIds: [], kind: 'assistant', title: 'Finish', turn: 3, effectiveTokens: 200, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 5500 },
      ],
      commEvents: [
        { placementId: 'c_2', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 2300, summary: 'mid report' },
        { placementId: 'c_3', direction: 'in', targetAgent: 'lead', turn: 3, timeMs: t0 + 3600, summary: 'follow up' },
      ],
    },
  }

  for (const dir of ['lr', 'tb']) {
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: dir,
      activeSessionId: 's-parent',
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })
    const isTB = dir === 'tb'
    const comms = layout.mountedCommLinks.filter((l) => l.kind === 'parent-child')
    const commOut = comms.find((c) => c.flowDirection === 'out')
    assert.ok(commOut, `${dir}: valid out comm must be preserved when coarse return contradicts it`)
    for (const c of comms) {
      const src = isTB ? c.y1 : c.x1
      const dst = isTB ? c.y2 : c.x2
      assert.ok(dst >= src - 1, `${dir}: ZERO backwards arrows allowed (${c.id}: ${src} -> ${dst})`)
    }
    const lnk = layout.mountedSubagentLinks.find((l) => l.childSessionId === 's-child')
    assert.equal(lnk?.hasReturn, false, `${dir}: contradictory coarse return on p_4 must be downgraded rather than faking causality`)
  }
})

test('14. Two distinct child messages within the same millisecond (no parent commEvents) are BOTH preserved without 5s-bucket deletion (Astra High #2)', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766500000000
  const graph = {
    workspace: '/tmp/ws-no-5s-bucket',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'astra', title: 'Astra', createdAtMs: t0 + 1000 },
    ],
  }
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'assistant', title: 'Spawn', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'p_3', parentId: 'p_2', childIds: ['p_4'], kind: 'assistant', title: 'RecvBoth', turn: 3, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2400 },
        { id: 'p_4', parentId: 'p_3', childIds: [], kind: 'assistant', title: 'End', turn: 4, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 6000 },
      ],
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-child', childName: 'astra', turn: 2, timeMs: t0 + 500 }],
      returnEvents: [{ placementId: 'p_4', childSessionId: 's-child', childName: 'astra', turn: 4, timeMs: t0 + 6000 }],
      commEvents: [],
    },
    's-child': {
      sessionId: 's-child',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_2'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'c_2', parentId: 'c_1', childIds: ['c_3'], kind: 'assistant', title: 'Msg1', turn: 2, effectiveTokens: 150, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2300 },
        { id: 'c_3', parentId: 'c_2', childIds: [], kind: 'assistant', title: 'Msg2', turn: 3, effectiveTokens: 180, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 2300 },
      ],
      commEvents: [
        { placementId: 'c_2', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 2300, summary: 'first msg' },
        { placementId: 'c_3', direction: 'out', targetAgent: 'lead', turn: 3, timeMs: t0 + 2300, summary: 'second msg' },
      ],
    },
  }

  for (const dir of ['lr', 'tb']) {
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: dir,
      activeSessionId: 's-parent',
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })
    const ins = layout.mountedCommLinks.filter((l) => l.kind === 'parent-child' && l.flowDirection === 'in')
    assert.equal(ins.length, 2, `${dir}: both distinct child placements at t0+2300 must produce 2 in-comm links, got ${ins.length}`)
    const isTB = dir === 'tb'
    for (const c of ins) {
      assert.ok((isTB ? c.y2 : c.x2) >= (isTB ? c.y1 : c.x1) - 1, `${dir}: batched in-comm links must remain forward`)
    }
  }
})

test('15. Window-clipped subagent (spawnClippedBefore) participates in DAG solver and aligns in-window comm straight', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766500000000
  const placements = []
  for (let i = 0; i < 60; i++) {
    placements.push({
      id: `p_${i}`,
      parentId: i > 0 ? `p_${i - 1}` : null,
      kind: i % 2 === 0 ? 'user' : 'assistant',
      title: `Step ${i}`,
      turn: Math.floor(i / 2) + 1,
      effectiveTokens: 120,
      isOnActivePath: true,
      inActiveModelView: true,
      isCursor: i === 59,
      createdAt: t0 + i * 1000,
    })
  }
  const graph = {
    workspace: '/tmp/ws-clipped-spawn',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Long Parent', createdAtMs: t0 },
      { id: 's-old-sub', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'worker-old', title: 'Old Worker', createdAtMs: t0 + 2000 },
    ],
  }
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements,
      // Spawned at p_2 (far outside trailing sliding window), receives comm at p_55, returns at p_58!
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-old-sub', childName: 'worker-old', turn: 2, timeMs: t0 + 2000 }],
      returnEvents: [{ placementId: 'p_58', childSessionId: 's-old-sub', childName: 'worker-old', turn: 30, timeMs: t0 + 58000 }],
      commEvents: [{ placementId: 'p_55', direction: 'in', peerSessionId: 's-old-sub', turn: 28, timeMs: t0 + 55000, summary: 'late update' }],
    },
    's-old-sub': {
      sessionId: 's-old-sub',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_2'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2000 },
        { id: 'c_2', parentId: 'c_1', childIds: ['c_3'], kind: 'assistant', title: 'LateMsg', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 54800 },
        { id: 'c_3', parentId: 'c_2', childIds: [], kind: 'assistant', title: 'Done', turn: 3, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 57500 },
      ],
      commEvents: [{ placementId: 'c_2', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 54800, summary: 'late update' }],
    },
  }

  const layout = computeTidyTreeLayout(graph, expanded, {}, {
    direction: 'lr',
    activeSessionId: 's-parent',
    railWindowPx: 320,
    expandedSessions: { 's-parent': true, 's-old-sub': true },
    expandedSessionChildren: { 's-parent': true },
  })
  const lnk = layout.mountedSubagentLinks.find((l) => l.childSessionId === 's-old-sub')
  assert.ok(lnk && lnk.spawnClippedBefore, 'subagent spawned before sliding window must be marked spawnClippedBefore')
  const commIn = layout.mountedCommLinks.find((l) => l.kind === 'parent-child' && l.fromSessionId === 's-old-sub')
  assert.ok(commIn, 'expected in-window comm link for spawnClippedBefore subagent')
  assert.ok(Math.abs(commIn.x2 - commIn.x1) <= 1, `spawnClippedBefore in-window comm must align vertically (dx<=1), got ${commIn.x1} -> ${commIn.x2}`)
})

test('16. graph.js enforces causal createdAt >= arrival on same-turn agent-message attachment (Astra High #4)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-causal-attach-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const t0 = 1766500000000
    writeZstdFrames(logPath, [
      { v: 4, sessionId: 'session-parent', cwd: '/tmp/ws', createdAt: t0 },
      { type: 'turn/start', time: t0 + 1000, data: { turn: 1 } },
      { type: 'user/message', time: t0 + 1100, data: { turn: 1, text: 'Initial prompt', source: { kind: 'user' } } },
      // Structured agent-message arrives mid-turn at t0+5000 (AFTER user atom at t0+1100, BEFORE assistant reply at t0+6000)
      {
        type: 'user/message',
        time: t0 + 5000,
        data: {
          turn: 1,
          text: 'Agent worker-1 sent a message: mid-turn result',
          source: { kind: 'agent-message', senderSessionId: 'session-worker-1' },
        },
      },
      { type: 'assistant/message', time: t0 + 6000, data: { turn: 1, content: 'Received worker-1 result and continuing.' } },
      { type: 'turn/end', time: t0 + 6100, data: { turn: 1 } },
    ])
    const tree = parseSessionLogAsTree(logPath, 'session-parent')
    const inComm = tree.commEvents.find((e) => e.direction === 'in')
    assert.ok(inComm, 'expected incoming agent-message commEvent')
    const matchedPlacement = tree.placements.find((p) => p.id === inComm.placementId)
    assert.ok(matchedPlacement, 'expected matched placement')
    assert.ok(
      matchedPlacement.createdAt >= inComm.timeMs,
      `incoming comm must strictly attach causally at or after arrival (${inComm.timeMs}), not earlier atom (${matchedPlacement.id} @ ${matchedPlacement.createdAt})`,
    )
    assert.equal(matchedPlacement.kind, 'assistant', 'mid-turn incoming message must attach to subsequent assistant atom, not earlier user atom')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('17. Strict causal B1 matrix: no -50ms slack, no past fallback on tail unconsumed message, no frontend past match', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-b1-strict-'))
  try {
    const t0 = 1766510000000
    // Case A: available atoms at 990 and 1100, arrival at 1000 -> MUST attach to 1100 (NOT 990!)
    const logA = path.join(tmpDir, 'case-a.v4.jsonl.zstd')
    writeZstdFrames(logA, [
      { v: 4, sessionId: 'session-a', cwd: '/tmp/ws', createdAt: t0 },
      { type: 'turn/start', time: t0 + 980, data: { turn: 1 } },
      { type: 'user/message', time: t0 + 990, data: { turn: 1, text: 'User prompt', source: { kind: 'user' } } },
      {
        type: 'user/message',
        time: t0 + 1000,
        data: {
          turn: 1,
          text: 'Agent worker-1 sent a message: arrived 10ms after user',
          source: { kind: 'agent-message', senderSessionId: 'session-w1' },
        },
      },
      { type: 'assistant/message', time: t0 + 1100, data: { turn: 1, content: 'Processed at 1100' } },
      { type: 'turn/end', time: t0 + 1200, data: { turn: 1 } },
    ])
    const treeA = parseSessionLogAsTree(logA, 'session-a')
    const commA = treeA.commEvents.find((e) => e.direction === 'in')
    assert.ok(commA, 'Case A: expected incoming comm')
    const placedA = treeA.placements.find((p) => p.id === commA.placementId)
    assert.ok(placedA && placedA.createdAt === t0 + 1100, `Case A: expected 1100, got ${placedA?.createdAt}`)

    // Case B: only an earlier atom at 500 exists, arrival at 1000 (tail unconsumed streaming message) -> MUST NOT attach to 500!
    const logB = path.join(tmpDir, 'case-b.v4.jsonl.zstd')
    writeZstdFrames(logB, [
      { v: 4, sessionId: 'session-b', cwd: '/tmp/ws', createdAt: t0 },
      { type: 'turn/start', time: t0 + 400, data: { turn: 1 } },
      { type: 'user/message', time: t0 + 500, data: { turn: 1, text: 'Old user msg', source: { kind: 'user' } } },
      {
        type: 'user/message',
        time: t0 + 1000,
        data: {
          turn: 1,
          text: 'Agent worker-1 sent a message: arrived at tail with no subsequent consumer yet',
          source: { kind: 'agent-message', senderSessionId: 'session-w1' },
        },
      },
    ])
    const treeB = parseSessionLogAsTree(logB, 'session-b')
    const inCommsB = treeB.commEvents.filter((e) => e.direction === 'in')
    assert.equal(inCommsB.length, 1, 'Case B: incoming event record may stay unattached')
    assert.equal(inCommsB[0].placementId, null, 'Case B: tail unconsumed incoming message must NOT attach backward to 500 (must stay placementId=null)')

    // Case B2: untimestamped placement (createdAt=0) alongside 1100, arrival at 1000 -> MUST attach to 1100 (NOT 0!)
    const logB2 = path.join(tmpDir, 'case-b2.v4.jsonl.zstd')
    writeZstdFrames(logB2, [
      { v: 4, sessionId: 'session-b2', cwd: '/tmp/ws', createdAt: t0 },
      { type: 'turn/start', time: 0, data: { turn: 1 } },
      { type: 'user/message', time: 0, data: { turn: 1, text: 'Untimestamped user msg', source: { kind: 'user' } } },
      {
        type: 'user/message',
        time: t0 + 1000,
        data: {
          turn: 1,
          text: 'Agent worker-1 sent a message: arrived at 1000',
          source: { kind: 'agent-message', senderSessionId: 'session-w1' },
        },
      },
      { type: 'assistant/message', time: t0 + 1100, data: { turn: 1, content: 'Processed at 1100' } },
      { type: 'turn/end', time: t0 + 1200, data: { turn: 1 } },
    ])
    const treeB2 = parseSessionLogAsTree(logB2, 'session-b2')
    const commB2 = treeB2.commEvents.find((e) => e.direction === 'in')
    assert.ok(commB2, 'Case B2: expected incoming comm')
    const placedB2 = treeB2.placements.find((p) => p.id === commB2.placementId)
    assert.ok(placedB2 && placedB2.createdAt === t0 + 1100, `Case B2: must attach to 1100, not untimestamped 0 (got ${placedB2?.createdAt})`)

    // Case C: frontend child-only outgoing fallback must NOT match a parent atom strictly earlier than child send time
    const graph = {
      workspace: '/tmp/ws-b1-fe',
      nodes: [
        { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
        { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
        { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'worker', title: 'Worker', createdAtMs: t0 + 100 },
      ],
    }
    const expanded = {
      's-parent': {
        sessionId: 's-parent',
        hasContextTree: true,
        placements: [
          { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
          { id: 'p_2', parentId: 'p_1', childIds: [], kind: 'assistant', title: 'SpawnOnly', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 500 },
        ],
        spawnEvents: [{ placementId: 'p_2', childSessionId: 's-child', childName: 'worker', turn: 1, timeMs: t0 + 500 }],
        commEvents: [],
      },
      's-child': {
        sessionId: 's-child',
        hasContextTree: true,
        placements: [
          { id: 'c_1', parentId: null, childIds: [], kind: 'assistant', title: 'SendLate', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 5000 },
        ],
        commEvents: [{ placementId: 'c_1', direction: 'out', targetAgent: 'lead', turn: 1, timeMs: t0 + 5000, summary: 'late unconsumed msg' }],
      },
    }
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: 'lr',
      activeSessionId: 's-parent',
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })
    assert.equal(
      layout.mountedCommLinks.filter((l) => l.kind === 'parent-child').length,
      0,
      'Case C: child-only outgoing message at t0+5000 must NOT attach backward to parent atom at t0+500',
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('18. Unloaded subagent conflict on same parent atom downgrades return and keeps forward out comm (Astra H1)', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766520000000
  const graph = {
    workspace: '/tmp/ws-h1',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-unloaded', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'ghost', title: 'Unloaded Child', createdAtMs: t0 + 1000 },
    ],
  }
  const expanded = {
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_9'], kind: 'assistant', title: 'Spawn', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_9', parentId: 'p_1', childIds: [], kind: 'assistant', title: 'SendAndReturn', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 5000 },
      ],
      spawnEvents: [{ placementId: 'p_1', childSessionId: 's-unloaded', childName: 'ghost', turn: 1, timeMs: t0 }],
      returnEvents: [{ placementId: 'p_9', childSessionId: 's-unloaded', childName: 'ghost', turn: 2, timeMs: t0 + 5000 }],
      commEvents: [{ placementId: 'p_9', direction: 'out', peerSessionId: 's-unloaded', turn: 2, timeMs: t0 + 5000, summary: 'instruction to unloaded child' }],
    },
  }
  for (const dir of ['lr', 'tb']) {
    const isTB = dir === 'tb'
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: dir,
      activeSessionId: 's-parent',
      expandedSessions: { 's-parent': true },
      expandedSessionChildren: { 's-parent': true },
    })
    const lnk = layout.mountedSubagentLinks.find((l) => l.childSessionId === 's-unloaded')
    assert.ok(lnk, `${dir}: unloaded child must be mounted`)
    assert.equal(lnk.hasReturn, false, `${dir}: conflicting return on unloaded child must be downgraded (hasReturn=false)`)
    const comms = layout.mountedCommLinks.filter((l) => l.kind === 'parent-child' && l.toSessionId === 's-unloaded')
    assert.equal(comms.length, 1, `${dir}: out comm to unloaded child must be preserved`)
    const src = isTB ? comms[0].y1 : comms[0].x1
    const dst = isTB ? comms[0].y2 : comms[0].x2
    assert.ok(dst >= src, `${dir}: unloaded child out comm must never point backward (${src} -> ${dst})`)
  }
})

test('19. SQLite agent-message extraction ignores body text quotes and requires structured message_source_json (Astra H2)', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-h2-sqlite-'))
  try {
    const dbPath = path.join(tmpDir, 'context.sqlite')
    const db = new DatabaseSync(dbPath)
    db.exec(`
      create table workspace_meta (revision integer, project_root text, title text, active_cursor_json text);
      create table nodes (
        id text primary key,
        kind text,
        title text,
        body_file text,
        inline_text text,
        pinned integer default 0,
        message_role text,
        message_source_json text,
        origin_json text,
        created_at integer,
        updated_at integer
      );
      create table placements (
        id text primary key,
        parent_id text,
        node_id text,
        created_at integer
      );
    `)
    const t0 = 1766530000000
    db.prepare('insert into workspace_meta values (?, ?, ?, ?)').run(1, '/tmp/ws', 'H2', JSON.stringify({ kind: 'placement', placementId: 'p2' }))
    // Node 1: ordinary user message whose title says "agent-message" (NO structured kind='agent-message') -> must NOT become commEvent!
    db.prepare('insert into nodes values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'n1', 'user-message', 'agent-message 讨论记录', null,
      'Agent spoofed-bot sent a message: see session-11111111', 0, 'user',
      JSON.stringify({ kind: 'user' }), JSON.stringify({ turn: 1 }), t0, t0,
    )
    // Node 2: real structured agent-message from worker-real whose body quotes another agent + fake sessionId -> must NOT pollute sender!
    db.prepare('insert into nodes values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
      'n2', 'user-message', '来自 worker-real', null,
      'Agent fake-quoted sent a message: reference session-deadbeef in body', 0, 'user',
      JSON.stringify({ kind: 'agent-message', sender: 'worker-real' }), JSON.stringify({ turn: 2 }), t0 + 1000, t0 + 1000,
    )
    db.prepare('insert into placements values (?, ?, ?, ?)').run('p1', null, 'n1', t0)
    db.prepare('insert into placements values (?, ?, ?, ?)').run('p2', 'p1', 'n2', t0 + 1000)
    db.close()

    const parsed = parseContextSqliteFile(dbPath, 'session-h2-test', { refresh: true })
    assert.equal(parsed.commEvents.length, 1, 'only structured kind=agent-message node should emit commEvent')
    assert.equal(parsed.commEvents[0].placementId, 'p2')
    assert.equal(parsed.commEvents[0].peerName, 'worker-real', 'sender must come strictly from structured message_source_json')
    assert.equal(parsed.commEvents[0].peerSessionId, null, 'body-quoted session-deadbeef must NOT pollute peerSessionId')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('20. Independent intent roots get collision-free distinct colors including N-1 vs N-9 (Astra M1)', () => {
  const { assignDistinctIntentRootColors } = loadClientHelpers()
  const roots = ['N-1', 'N-9', 'N-2', 'N-3', 'N-4', 'N-5', 'N-6', 'N-7', 'N-8', 'N-10']
  for (const dark of [false, true]) {
    const colorMap = assignDistinctIntentRootColors(roots, dark)
    assert.notEqual(colorMap.get('N-1'), colorMap.get('N-9'), `dark=${dark}: N-1 and N-9 must never collide on the same color`)
    const uniqueColors = new Set(roots.map((r) => colorMap.get(r)))
    assert.equal(uniqueColors.size, roots.length, `dark=${dark}: all 10 independent roots must receive distinct colors`)
  }
})

test('12. Collapsed containers with send_message preserve real duration length with zero-length interior ports (no __cseg_ auto-split)', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1766600000000
  const graph = {
    workspace: '/tmp/ws-comm-ports',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-parent', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', title: 'Parent', createdAtMs: t0 },
      { id: 's-child', kind: 'session', isMain: false, parentId: 's-parent', agentName: 'astra', title: 'Astra', createdAtMs: t0 + 1000 },
    ],
  }
  const makeExpanded = () => ({
    's-parent': {
      sessionId: 's-parent',
      hasContextTree: true,
      placements: [
        { id: 'p_1', parentId: null, childIds: ['p_2'], kind: 'user', title: 'Start', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'p_2', parentId: 'p_1', childIds: ['p_3'], kind: 'assistant', title: 'Spawn', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'p_3', parentId: 'p_2', childIds: ['p_4'], kind: 'assistant', title: 'Recv1', turn: 3, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 125000 },
        { id: 'p_4', parentId: 'p_3', childIds: ['p_5'], kind: 'assistant', title: 'MidChat', turn: 4, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 135000 },
        { id: 'p_5', parentId: 'p_4', childIds: ['p_6'], kind: 'assistant', title: 'SendOut', turn: 5, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 150000 },
        { id: 'p_6', parentId: 'p_5', childIds: ['p_7'], kind: 'assistant', title: 'Recv2', turn: 6, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 195000 },
        { id: 'p_7', parentId: 'p_6', childIds: [], kind: 'assistant', title: 'Done', turn: 7, effectiveTokens: 140, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 210000 },
      ],
      spawnEvents: [{ placementId: 'p_2', childSessionId: 's-child', childName: 'astra', turn: 2, timeMs: t0 + 500 }],
      returnEvents: [{ placementId: 'p_7', childSessionId: 's-child', childName: 'astra', turn: 7, timeMs: t0 + 210000 }],
      commEvents: [
        { eventId: 'ev_r1', placementId: 'p_3', direction: 'in', peerSessionId: 's-child', turn: 3, timeMs: t0 + 124500, summary: 'first progress update' },
        { eventId: 'ev_s1', placementId: 'p_5', direction: 'out', peerSessionId: 's-child', turn: 5, timeMs: t0 + 150000, summary: 'correction from lead' },
        { eventId: 'ev_r2', placementId: 'p_6', direction: 'in', peerSessionId: 's-child', turn: 6, timeMs: t0 + 194500, summary: 'final check update' },
      ],
    },
    's-child': {
      sessionId: 's-child',
      hasContextTree: true,
      placements: [
        { id: 'c_1', parentId: null, childIds: ['c_plain'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        {
          id: 'c_plain',
          parentId: 'c_1',
          childIds: ['c_work'],
          kind: 'container',
          isGroup: true,
          title: 'Plain Tools 100s',
          turn: 1,
          effectiveTokens: 600,
          isOnActivePath: true,
          inActiveModelView: true,
          createdAt: t0 + 101000,
          containerChildren: [
            { key: 'plain_0', kind: 'tool-call', title: 'read', callId: 'r0', effectiveTokens: 300, createdAt: t0 + 1000 },
            { key: 'plain_1', kind: 'tool-result', title: 'read', callId: 'r0', effectiveTokens: 300, createdAt: t0 + 101000 },
          ],
        },
        {
          id: 'c_work',
          parentId: 'c_plain',
          childIds: ['c_done'],
          kind: 'container',
          isGroup: true,
          title: 'Work Tools 100s',
          turn: 1,
          effectiveTokens: 600,
          isOnActivePath: true,
          inActiveModelView: true,
          createdAt: t0 + 201000,
          containerChildren: [
            { key: 'w_0', kind: 'tool-call', title: 'read', callId: 'r1', effectiveTokens: 100, createdAt: t0 + 101000 },
            { key: 'w_1', kind: 'tool-call', title: 'send_message', callId: 'm1', summary: 'first progress update', effectiveTokens: 80, createdAt: t0 + 124000 },
            { key: 'w_2', kind: 'tool-result', title: 'send_message', callId: 'm1', summary: 'delivered', effectiveTokens: 20, createdAt: t0 + 124500 },
            { key: 'w_3', kind: 'tool-call', title: 'bash', callId: 'r2', effectiveTokens: 120, createdAt: t0 + 150000 },
            { key: 'w_4', kind: 'tool-call', title: 'send_message', callId: 'm2', summary: 'final check update', effectiveTokens: 80, createdAt: t0 + 194000 },
            { key: 'w_5', kind: 'tool-result', title: 'send_message', callId: 'm2', summary: 'delivered', effectiveTokens: 20, createdAt: t0 + 194500 },
          ],
        },
        { id: 'c_done', parentId: 'c_work', childIds: [], kind: 'assistant', title: 'Done', turn: 2, effectiveTokens: 120, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 203000 },
      ],
      commEvents: [
        { eventId: 'ev_c1', placementId: 'c_work', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 124000, summary: 'first progress update' },
        { eventId: 'ev_c2', placementId: 'c_work', direction: 'out', targetAgent: 'lead', turn: 2, timeMs: t0 + 194000, summary: 'final check update' },
      ],
    },
  })

  for (const dir of ['lr', 'tb']) {
    const isTB = dir === 'tb'
    const collapsed = computeTidyTreeLayout(graph, makeExpanded(), {}, {
      direction: dir,
      activeSessionId: 's-parent',
      tokenHeight: { enabled: true, mode: 'rate', scale: 'sqrt' },
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })

    // Collapsed container NEVER auto-splits into synthetic __cseg_ / __comm_ atoms!
    assert.equal(
      collapsed.nodes.filter((n) => n.sessionId === 's-child' && (n.placementId?.includes('__cseg_') || n.placementId?.includes('__comm_'))).length,
      0,
      `${dir}: collapsed container must NEVER auto-split into __cseg_/__comm_`,
    )

    // Real duration length is 100% preserved: 100s c_work matches equal-duration 100s c_plain!
    const plainNode = collapsed.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'c_plain')
    const workNode = collapsed.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'c_work')
    assert.ok(plainNode && workNode, `${dir}: expected collapsed c_plain and c_work containers`)
    const plainSpan = isTB ? plainNode.h : plainNode.w
    const workSpan = isTB ? workNode.h : workNode.w
    assert.equal(workSpan, plainSpan, `${dir}: comm-bearing collapsed container span (${workSpan}) must equal plain same-duration container span (${plainSpan})`)

    // Both independent sends inside c_work emit 2 distinct forward interior ports (plus parent->child out)!
    const comms = collapsed.mountedCommLinks.filter((c) => c.kind === 'parent-child')
    const inComms = comms.filter((c) => c.flowDirection === 'in')
    assert.equal(inComms.length, 2, `${dir}: expected 2 distinct in-ports from collapsed c_work, got ${inComms.length}`)
    const doneNode = collapsed.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'c_done')
    assert.ok(doneNode, `${dir}: expected c_done node after c_work`)
    const workStart = isTB ? (workNode.y - workNode.h / 2) : (workNode.x - workNode.w / 2)
    const doneStart = isTB ? (doneNode.y - doneNode.h / 2) : (doneNode.x - doneNode.w / 2)
    const portCoords = inComms.map((c) => (isTB ? c.y1 : c.x1)).sort((a, b) => a - b)
    assert.ok(portCoords[0] > workStart && portCoords[1] <= doneStart && portCoords[1] > portCoords[0],
      `${dir}: both interior ports (${portCoords.join(', ')}) must lie in [${workStart}, ${doneStart}] in strict causal order`)
    for (const c of comms) {
      const delta = isTB ? Math.round(c.y2 - c.y1) : Math.round(c.x2 - c.x1)
      assert.ok(delta >= 0, `${dir}: comm ${c.flowDirection} must be forward-monotonic, got delta=${delta}`)
    }
    const retLink = collapsed.mountedSubagentLinks.find((l) => l.childSessionId === 's-child')
    const retDelta = isTB
      ? Math.round(retLink.returnY - retLink.childEndY)
      : Math.round(retLink.returnX - retLink.childEndX)
    assert.ok(retDelta >= 0, `${dir}: return barrier must stay forward, got ${retDelta}`)

    // Route B explicit expand: user opens c_work -> sends bind to exact w_1 / w_4 send_message children & globally reflow!
    const expanded = computeTidyTreeLayout(graph, makeExpanded(), { 'ctx::s-child::c_work': true }, {
      direction: dir,
      activeSessionId: 's-parent',
      tokenHeight: { enabled: true, mode: 'rate', scale: 'sqrt' },
      expandedSessions: { 's-parent': true, 's-child': true },
      expandedSessionChildren: { 's-parent': true },
    })
    const w1 = expanded.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'w_1')
    const w4 = expanded.nodes.find((n) => n.sessionId === 's-child' && n.placementId === 'w_4')
    assert.ok(w1 && w4, `${dir}: explicit expand must materialize exact send_message child atoms w_1 & w_4`)
    const expIn = expanded.mountedCommLinks.filter((c) => c.kind === 'parent-child' && c.flowDirection === 'in')
    assert.equal(expIn.length, 2, `${dir}: expanded state must preserve both in-comms`)
    const expCoords = expIn.map((c) => (isTB ? c.y1 : c.x1)).sort((a, b) => a - b)
    const w1End = isTB ? Math.round(w1.y + w1.h / 2) : Math.round(w1.x + w1.w / 2)
    const w4End = isTB ? Math.round(w4.y + w4.h / 2) : Math.round(w4.x + w4.w / 2)
    assert.ok(Math.abs(expCoords[0] - w1End) <= 1, `${dir}: expanded send #1 (${expCoords[0]}) must anchor on w_1 END (${w1End})`)
    assert.ok(Math.abs(expCoords[1] - w4End) <= 1, `${dir}: expanded send #2 (${expCoords[1]}) must anchor on w_4 END (${w4End})`)
    for (const c of expanded.mountedCommLinks.filter((l) => l.kind === 'parent-child')) {
      const delta = isTB ? Math.round(c.y2 - c.y1) : Math.round(c.x2 - c.x1)
      assert.ok(delta >= 0, `${dir}: expanded comm must remain forward-monotonic, got delta=${delta}`)
    }
  }
})

test('21. Multi-layer mounted comms: nested child waitGaps propagate upward & grandchild->lead renders forward without false child attribution', () => {
  const { computeTidyTreeLayout, computeHoverLineageOverlay } = loadClientHelpers()
  const t0 = 1798097100000
  const graph = {
    workspace: '/tmp/ws-multilayer-comm',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-main', kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true, isRunning: false, title: 'Main Lead', createdAtMs: t0 },
      { id: 's-mid', kind: 'session', parentId: 's-main', isMain: false, isRunning: false, title: 'Astra Reviewer', agentName: 'astra-reviewer', spawnKind: 'spawn', createdAtMs: t0 + 1000 },
      { id: 's-grand', kind: 'session', parentId: 's-mid', isMain: false, isRunning: false, title: 'Review Kernel', agentName: 'review-kernel', spawnKind: 'spawn', createdAtMs: t0 + 2000 },
    ],
  }
  const makeExpanded = () => ({
    's-main': {
      sessionId: 's-main',
      hasContextTree: true,
      placements: [
        { id: 'm_1', parentId: null, childIds: ['m_spawn'], kind: 'user', title: 'Ask', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'm_spawn', parentId: 'm_1', childIds: ['m_recv_grand'], kind: 'tool-call', title: 'Spawn astra', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 500 },
        { id: 'm_recv_grand', parentId: 'm_spawn', childIds: ['m_send_mid'], kind: 'tool-call', title: 'Recv kernel', turn: 2, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 6000 },
        { id: 'm_send_mid', parentId: 'm_recv_grand', childIds: ['m_recv_mid'], kind: 'tool-call', title: 'Send astra', turn: 3, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 9000 },
        { id: 'm_recv_mid', parentId: 'm_send_mid', childIds: ['m_ret'], kind: 'tool-call', title: 'Recv astra', turn: 4, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 11000 },
        { id: 'm_ret', parentId: 'm_recv_mid', childIds: [], kind: 'assistant', title: 'Done', turn: 4, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 13000 },
      ],
      spawnEvents: [{ childSessionId: 's-mid', placementId: 'm_spawn', timeMs: t0 + 500, agentName: 'astra-reviewer' }],
      returnEvents: [
        { childSessionId: 's-mid', placementId: 'm_send_mid', timeMs: t0 + 8000 },
        { childSessionId: 's-mid', placementId: 'm_ret', timeMs: t0 + 13000 },
      ],
      commEvents: [
        { eventId: 'ev_g2m', direction: 'in', placementId: 'm_recv_grand', peerSessionId: 's-grand', peerName: 'astra-reviewer/review-kernel', timeMs: t0 + 5800 },
        { eventId: 'ev_m2mid', direction: 'out', placementId: 'm_send_mid', targetAgent: 'astra-reviewer', peerName: 'astra-reviewer', timeMs: t0 + 9000 },
        { eventId: 'ev_mid2m', direction: 'in', placementId: 'm_recv_mid', peerSessionId: 's-mid', peerName: 'astra-reviewer', timeMs: t0 + 10800 },
      ],
    },
    's-mid': {
      sessionId: 's-mid',
      hasContextTree: true,
      placements: [
        { id: 'a_1', parentId: null, childIds: ['a_spawn'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'a_spawn', parentId: 'a_1', childIds: ['a_recv'], kind: 'tool-call', title: 'Spawn kernel', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1500 },
        { id: 'a_recv', parentId: 'a_spawn', childIds: ['a_send'], kind: 'user', title: '代理消息', turn: 2, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 9200 },
        { id: 'a_send', parentId: 'a_recv', childIds: ['a_done'], kind: 'container', isGroup: true, title: 'send_message', turn: 2, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 10500, containerChildren: [] },
        { id: 'a_done', parentId: 'a_send', childIds: [], kind: 'assistant', title: 'Final', turn: 2, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 12000 },
      ],
      spawnEvents: [{ childSessionId: 's-grand', placementId: 'a_spawn', timeMs: t0 + 1500, agentName: 'review-kernel' }],
      returnEvents: [{ childSessionId: 's-grand', placementId: 'a_recv', timeMs: t0 + 7000 }],
      commEvents: [
        { eventId: 'ev_mid_in', direction: 'in', placementId: 'a_recv', peerSessionId: 's-main', timeMs: t0 + 9200 },
        { eventId: 'ev_mid_out', direction: 'out', placementId: 'a_send', targetAgent: 'lead', peerName: 'lead', timeMs: t0 + 10500 },
      ],
    },
    's-grand': {
      sessionId: 's-grand',
      hasContextTree: true,
      placements: [
        { id: 'g_1', parentId: null, childIds: ['g_work'], kind: 'user', title: 'Subtask', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 2000 },
        { id: 'g_work', parentId: 'g_1', childIds: ['g_send'], kind: 'container', isGroup: true, title: 'Read files', turn: 1, effectiveTokens: 600, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 3000, containerChildren: [] },
        { id: 'g_send', parentId: 'g_work', childIds: [], kind: 'container', isGroup: true, title: 'send_message', turn: 1, effectiveTokens: 80, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 5500, containerChildren: [] },
      ],
      commEvents: [
        { eventId: 'ev_g_out', direction: 'out', placementId: 'g_send', targetAgent: 'lead', peerName: 'lead', timeMs: t0 + 5500 },
      ],
    },
  })

  for (const dir of ['lr', 'tb']) {
    const isTB = dir === 'tb'
    const expanded = makeExpanded()
    const layout = computeTidyTreeLayout(graph, expanded, {}, {
      direction: dir,
      activeSessionId: 's-main',
      expandedSessions: { 's-main': true, 's-mid': true, 's-grand': true },
      expandedSessionChildren: { 's-main': true, 's-mid': true },
      explicitExpandedSessionIds: { 's-main': true, 's-mid': true, 's-grand': true },
    })
    const comms = layout.mountedCommLinks.filter((c) => c.kind === 'parent-child')
    assert.equal(comms.length, 3, `${dir}: expected exactly 3 real comms (grand->main, main->mid, mid->main), got ${JSON.stringify(comms.map((c) => `${c.fromSessionId}->${c.toSessionId}`))}`)
    assert.equal(
      comms.some((c) => c.fromSessionId === 's-grand' && c.toSessionId === 's-mid'),
      false,
      `${dir}: grandchild send to lead must NOT be misattributed to intermediate child s-mid`,
    )
    assert.ok(comms.some((c) => c.fromSessionId === 's-grand' && c.toSessionId === 's-main' && c.flowDirection === 'in'), `${dir}: missing grandchild -> main arrow`)
    assert.ok(comms.some((c) => c.fromSessionId === 's-main' && c.toSessionId === 's-mid' && c.flowDirection === 'out'), `${dir}: missing main -> mid arrow`)
    assert.ok(comms.some((c) => c.fromSessionId === 's-mid' && c.toSessionId === 's-main' && c.flowDirection === 'in'), `${dir}: missing mid -> main arrow`)
    for (const c of comms) {
      const delta = isTB ? Math.round(c.y2 - c.y1) : Math.round(c.x2 - c.x1)
      assert.ok(delta >= 0, `${dir}: comm ${c.fromSessionId}->${c.toSessionId} must be forward, got delta=${delta}`)
    }
    const hov = computeHoverLineageOverlay({ hoveredSessionId: 's-main', layout, graph, treeCache: expanded, direction: dir })
    assert.equal(hov?.commArcs?.length ?? 0, 0, `${dir}: legacy hover commArcs must remain retired`)
  }
})

test('22. Cross-state invariant (Collapsed -> Expanded -> Re-Collapsed) on 3-gen 119s 25-child container preserves duration width, 3 comm identities, exact #24 anchor, and pixel-identical restore (LR & TB)', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()
  const t0 = 1798097100000
  const graph = {
    workspace: '/tmp/ws-cross-state-invariant',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
      { id: 's-main', kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true, isRunning: false, title: 'Main Lead', createdAtMs: t0 },
      { id: 's-mid', kind: 'session', parentId: 's-main', isMain: false, isRunning: false, title: 'Astra Reviewer', agentName: 'astra-reviewer', spawnKind: 'spawn', createdAtMs: t0 + 1000 },
      { id: 's-grand', kind: 'session', parentId: 's-mid', isMain: false, isRunning: false, title: 'Review Kernel', agentName: 'review-kernel', spawnKind: 'spawn', createdAtMs: t0 + 62000 },
      { id: 's-sib', kind: 'session', parentId: 's-mid', isMain: false, isRunning: false, title: 'Review Sibling', agentName: 'review-sib', spawnKind: 'spawn', createdAtMs: t0 + 62000 },
    ],
  }

  // Mirror real session-8c399480: 25 children spanning 119s, child #24 is send_message to lead!
  const make25Children = (withSend) => {
    const kids = []
    for (let i = 0; i < 25; i++) {
      const ts = t0 + 62500 + i * 3660
      if (withSend && i === 23) {
        kids.push({
          key: 'p:g_119s/c18/call',
          kind: 'tool-call',
          title: 'send_message',
          callId: 'call_send_24',
          summary: 'kernel audit findings to lead',
          effectiveTokens: 800,
          createdAt: t0 + 150467,
        })
      } else if (withSend && i === 24) {
        kids.push({
          key: 'p:g_119s/c18/result',
          kind: 'tool-result',
          title: 'send_message',
          callId: 'call_send_24',
          summary: 'delivered',
          effectiveTokens: 200,
          createdAt: t0 + 150485,
        })
      } else {
        kids.push({
          key: `p:g_119s/c${i}`,
          kind: i % 2 === 0 ? 'tool-call' : 'tool-result',
          title: 'read',
          callId: `r_${Math.floor(i / 2)}`,
          effectiveTokens: 3500,
          createdAt: ts,
        })
      }
    }
    return kids
  }

  const makeExpanded = () => ({
    's-main': {
      sessionId: 's-main',
      hasContextTree: true,
      placements: [
        { id: 'm_1', parentId: null, childIds: ['m_spawn'], kind: 'user', title: 'Ask', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 },
        { id: 'm_spawn', parentId: 'm_1', childIds: ['m_recv_grand'], kind: 'tool-call', title: 'Spawn astra', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1000 },
        { id: 'm_recv_grand', parentId: 'm_spawn', childIds: ['m_send_mid'], kind: 'tool-call', title: 'Recv kernel', turn: 2, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 152000 },
        { id: 'm_send_mid', parentId: 'm_recv_grand', childIds: ['m_recv_mid'], kind: 'tool-call', title: 'Send astra', turn: 3, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 190000 },
        { id: 'm_recv_mid', parentId: 'm_send_mid', childIds: ['m_ret'], kind: 'tool-call', title: 'Recv astra', turn: 4, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 210000 },
        { id: 'm_ret', parentId: 'm_recv_mid', childIds: [], kind: 'assistant', title: 'Done', turn: 4, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 220000 },
      ],
      spawnEvents: [{ childSessionId: 's-mid', placementId: 'm_spawn', timeMs: t0 + 1000, agentName: 'astra-reviewer' }],
      returnEvents: [{ childSessionId: 's-mid', placementId: 'm_ret', timeMs: t0 + 220000 }],
      commEvents: [
        { eventId: 'ev_g2m', direction: 'in', placementId: 'm_recv_grand', peerSessionId: 's-grand', peerName: 'astra-reviewer/review-kernel', timeMs: t0 + 150500, summary: 'kernel audit findings to lead' },
        { eventId: 'ev_m2mid', direction: 'out', placementId: 'm_send_mid', targetAgent: 'astra-reviewer', peerName: 'astra-reviewer', timeMs: t0 + 190000, summary: 'please wrap up' },
        { eventId: 'ev_mid2m', direction: 'in', placementId: 'm_recv_mid', peerSessionId: 's-mid', peerName: 'astra-reviewer', timeMs: t0 + 209000, summary: 'summary complete' },
      ],
    },
    's-mid': {
      sessionId: 's-mid',
      hasContextTree: true,
      placements: [
        { id: 'a_1', parentId: null, childIds: ['a_spawn'], kind: 'user', title: 'Task', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 1500 },
        { id: 'a_spawn', parentId: 'a_1', childIds: ['a_recv'], kind: 'tool-call', title: 'Spawn pair', turn: 1, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 62000 },
        { id: 'a_recv', parentId: 'a_spawn', childIds: ['a_send'], kind: 'user', title: '代理消息', turn: 2, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 191000 },
        { id: 'a_send', parentId: 'a_recv', childIds: ['a_done'], kind: 'tool-call', title: 'send_message', turn: 2, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 209000 },
        { id: 'a_done', parentId: 'a_send', childIds: [], kind: 'assistant', title: 'Final', turn: 2, effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 215000 },
      ],
      spawnEvents: [
        { childSessionId: 's-grand', placementId: 'a_spawn', timeMs: t0 + 62000, agentName: 'review-kernel' },
        { childSessionId: 's-sib', placementId: 'a_spawn', timeMs: t0 + 62000, agentName: 'review-sib' },
      ],
      returnEvents: [
        { childSessionId: 's-grand', placementId: 'a_recv', timeMs: t0 + 185000 },
        { childSessionId: 's-sib', placementId: 'a_recv', timeMs: t0 + 185000 },
      ],
      commEvents: [
        { eventId: 'ev_mid_in', direction: 'in', placementId: 'a_recv', peerSessionId: 's-main', timeMs: t0 + 191000, summary: 'please wrap up' },
        { eventId: 'ev_mid_out', direction: 'out', placementId: 'a_send', targetAgent: 'lead', peerName: 'lead', timeMs: t0 + 209000, summary: 'summary complete' },
      ],
    },
    's-grand': {
      sessionId: 's-grand',
      hasContextTree: true,
      placements: [
        { id: 'g_1', parentId: null, childIds: ['g_119s'], kind: 'user', title: 'Audit', turn: 1, effectiveTokens: 200, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 62000 },
        {
          id: 'g_119s',
          parentId: 'g_1',
          childIds: ['g_done'],
          kind: 'container',
          isGroup: true,
          title: '25 steps (119s)',
          turn: 1,
          effectiveTokens: 86938,
          isOnActivePath: true,
          inActiveModelView: true,
          createdAt: t0 + 180388,
          containerChildren: make25Children(true),
        },
        { id: 'g_done', parentId: 'g_119s', childIds: [], kind: 'assistant', title: 'Done', turn: 1, effectiveTokens: 400, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 183000 },
      ],
      commEvents: [
        { eventId: 'ev_g_out', direction: 'out', placementId: 'g_119s', targetAgent: 'lead', peerName: 'lead', timeMs: t0 + 150467, summary: 'kernel audit findings to lead' },
      ],
    },
    's-sib': {
      sessionId: 's-sib',
      hasContextTree: true,
      placements: [
        { id: 'b_1', parentId: null, childIds: ['b_119s'], kind: 'user', title: 'Audit', turn: 1, effectiveTokens: 200, isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 62000 },
        {
          id: 'b_119s',
          parentId: 'b_1',
          childIds: ['b_done'],
          kind: 'container',
          isGroup: true,
          title: '25 steps (119s, no comm)',
          turn: 1,
          effectiveTokens: 86938,
          isOnActivePath: true,
          inActiveModelView: true,
          createdAt: t0 + 180388,
          containerChildren: make25Children(false),
        },
        { id: 'b_done', parentId: 'b_119s', childIds: [], kind: 'assistant', title: 'Done', turn: 1, effectiveTokens: 400, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 183000 },
      ],
      commEvents: [],
    },
  })

  for (const dir of ['lr', 'tb']) {
    const isTB = dir === 'tb'
    const baseOpts = {
      direction: dir,
      activeSessionId: 's-main',
      tokenHeight: { enabled: true, mode: 'rate', scale: 'sqrt' },
      expandedSessions: { 's-main': true, 's-mid': true, 's-grand': true, 's-sib': true },
      expandedSessionChildren: { 's-main': true, 's-mid': true },
      explicitExpandedSessionIds: { 's-main': true, 's-mid': true, 's-grand': true, 's-sib': true },
    }
    const collapsed = computeTidyTreeLayout(graph, makeExpanded(), {}, baseOpts)
    const expanded = computeTidyTreeLayout(graph, makeExpanded(), { 'ctx::s-grand::g_119s': true }, baseOpts)
    const recollapsed = computeTidyTreeLayout(graph, makeExpanded(), {}, baseOpts)

    // 1. Collapsed width matches equal-duration non-comm sibling (NEVER shrunk to 4px sliver!)
    const gCol = collapsed.nodes.find((n) => n.sessionId === 's-grand' && n.placementId === 'g_119s')
    const bCol = collapsed.nodes.find((n) => n.sessionId === 's-sib' && n.placementId === 'b_119s')
    assert.ok(gCol && bCol, `${dir}: expected collapsed g_119s & b_119s`)
    const gSpan = isTB ? gCol.h : gCol.w
    const bSpan = isTB ? bCol.h : bCol.w
    assert.equal(gSpan, bSpan, `${dir}: 119s comm container (${gSpan}px) must equal 119s plain sibling (${bSpan}px)`)
    assert.ok(gSpan >= 30, `${dir}: 119s container must retain proportional duration length, got ${gSpan}px`)

    // 2. All 3 states preserve the exact same 3 comm identities with ZERO backwards arrows
    const pairList = (lay) =>
      lay.mountedCommLinks
        .filter((c) => c.kind === 'parent-child')
        .map((c) => `${c.fromSessionId}->${c.toSessionId}:${c.flowDirection}`)
        .sort()
    const expectedPairs = ['s-grand->s-main:in', 's-main->s-mid:out', 's-mid->s-main:in']
    assert.deepEqual(pairList(collapsed), expectedPairs, `${dir}: collapsed comm identities`)
    assert.deepEqual(pairList(expanded), expectedPairs, `${dir}: expanded comm identities`)
    assert.deepEqual(pairList(recollapsed), expectedPairs, `${dir}: re-collapsed comm identities`)

    for (const [label, lay] of [['collapsed', collapsed], ['expanded', expanded], ['recollapsed', recollapsed]]) {
      for (const c of lay.mountedCommLinks.filter((l) => l.kind === 'parent-child')) {
        const delta = isTB ? Math.round(c.y2 - c.y1) : Math.round(c.x2 - c.x1)
        assert.ok(delta >= 0, `${dir}/${label}: comm ${c.fromSessionId}->${c.toSessionId} backwards (${delta})`)
      }
      for (const r of lay.mountedSubagentLinks.filter((l) => l.hasReturn)) {
        const retDelta = isTB ? Math.round(r.returnY - r.childEndY) : Math.round(r.returnX - r.childEndX)
        assert.ok(retDelta >= 0, `${dir}/${label}: return ${r.childSessionId} backwards (${retDelta})`)
      }
    }

    // 3. Collapsed interior port lies at ~75% inside g_119s; expanded binds exact child #24 END
    const gColStart = isTB ? (gCol.y - gCol.h / 2) : (gCol.x - gCol.w / 2)
    const gColEnd = isTB ? (gCol.y + gCol.h / 2) : (gCol.x + gCol.w / 2)
    const colG2M = collapsed.mountedCommLinks.find((c) => c.fromSessionId === 's-grand' && c.toSessionId === 's-main')
    const colSrc = isTB ? colG2M.y1 : colG2M.x1
    assert.ok(colSrc > gColStart && colSrc < gColEnd, `${dir}: collapsed port (${colSrc}) must sit inside [${gColStart}, ${gColEnd}]`)

    const child24 = expanded.nodes.find((n) => n.sessionId === 's-grand' && n.placementId === 'p:g_119s/c18/call')
    assert.ok(child24, `${dir}: expanded state must render exact #24 send_message child`)
    const child24End = isTB ? Math.round(child24.y + child24.h / 2) : Math.round(child24.x + child24.w / 2)
    const expG2M = expanded.mountedCommLinks.find((c) => c.fromSessionId === 's-grand' && c.toSessionId === 's-main')
    const expSrc = isTB ? expG2M.y1 : expG2M.x1
    assert.ok(Math.abs(expSrc - child24End) <= 1, `${dir}: expanded port (${expSrc}) must anchor on child #24 END (${child24End})`)

    // 4. Re-collapsed restores pixel-identical geometry & comm coordinates!
    const gRecol = recollapsed.nodes.find((n) => n.sessionId === 's-grand' && n.placementId === 'g_119s')
    assert.equal(isTB ? gRecol.h : gRecol.w, gSpan, `${dir}: re-collapsed span must match collapsed pixel-for-pixel`)
    const recolG2M = recollapsed.mountedCommLinks.find((c) => c.fromSessionId === 's-grand' && c.toSessionId === 's-main')
    assert.equal(isTB ? recolG2M.y1 : recolG2M.x1, colSrc, `${dir}: re-collapsed port coord must match collapsed pixel-for-pixel`)
    assert.equal(isTB ? recolG2M.y2 : recolG2M.x2, isTB ? colG2M.y2 : colG2M.x2, `${dir}: re-collapsed target coord must match collapsed pixel-for-pixel`)
  }
})
