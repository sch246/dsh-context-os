import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { zstdCompressSync } from 'node:zlib'
import { createRequire } from 'node:module'
import React from 'react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const require = createRequire(import.meta.url)

const { parseSessionLogAsTree } = require('../src/graph.js')
const clientSource = fs.readFileSync(path.join(__dirname, '..', 'client.js'), 'utf8')

function loadClientHelpers() {
  let helpers
  const loader = { load(def) { helpers = def.factory(() => React).__testHelpers } }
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
  // ignores trailing casual chat mention on p_4, AND draws a crisp blue orthogonal connector plugging parent -> child!
  const parentHandoffBand = mount.querySelector('[data-intent-chapter-band="N-a1b2c3d4"][data-intent-session-id="s-main"]')
  assert.ok(parentHandoffBand, 'expected parent intent chapter band for N-a1b2c3d4')
  assert.equal(parentHandoffBand.getAttribute('data-intent-handoff-clipped'), '1', 'parent band handed off to child tool-call band must clip at spawn line (ignoring later casual text mention)')
  assert.equal(parentHandoffBand.getAttribute('data-intent-has-endcap'), '0', 'handed-off parent band must not draw green completion dot')
  assert.equal(parentHandoffBand.querySelector('[data-intent-chapter-endcap]'), null, 'handed-off parent band must render zero green circle endcaps')
  const handoffConnector = mount.querySelector('[data-intent-chapter-handoff="N-a1b2c3d4"][data-intent-handoff-child="s-sub"]')
  assert.ok(handoffConnector, 'expected orthogonal blue connector plugging parent band down into child band along orange spawn line')
  assert.ok(handoffConnector.getAttribute('d')?.includes('L'), `expected orthogonal L path for chapter handoff connector, got ${handoffConnector.getAttribute('d')}`)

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
