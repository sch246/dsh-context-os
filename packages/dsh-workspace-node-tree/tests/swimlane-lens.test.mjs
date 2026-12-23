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
