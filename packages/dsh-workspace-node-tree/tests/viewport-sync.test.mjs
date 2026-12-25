import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildOccurrenceIndex,
  buildViewportGeometryKey,
  computeFocusSessionCameraTarget,
  computeRailWindowShiftKey,
  computeSyncedViewportOverlay,
  planSameWorkspaceSessionReveal,
  resolveDescriptorNode,
  stabilizeViewportOverlay,
} from '../src/client/viewport-overlay.js'

function makeLayoutNodes(sid = 's-main', direction = 'lr') {
  const isTB = direction === 'tb'
  return [
    { id: `ctx::${sid}::p1`, sessionId: sid, kind: 'context', placementId: 'p1', placement: { id: 'p1', turn: 1, kind: 'user' }, x: isTB ? 100 : 20, y: isTB ? 20 : 100, w: isTB ? 18 : 40, h: isTB ? 40 : 18 },
    { id: `ctx::${sid}::p2`, sessionId: sid, kind: 'context', placementId: 'p2', placement: { id: 'p2', turn: 1, kind: 'assistant' }, x: isTB ? 100 : 71, y: isTB ? 71 : 100, w: isTB ? 18 : 60, h: isTB ? 60 : 18 },
    { id: `ctx::${sid}::p3`, sessionId: sid, kind: 'context', placementId: 'p3', placement: { id: 'p3', turn: 2, kind: 'user' }, x: isTB ? 100 : 122, y: isTB ? 122 : 100, w: isTB ? 18 : 40, h: isTB ? 40 : 18 },
  ]
}

test('1. Window Coverage Box spans all visible items [startFrac..endFrac] and Mouse Triangle stays strictly inside it', () => {
  const nodes = makeLayoutNodes('s-main', 'lr')
  const occIndex = buildOccurrenceIndex(nodes, 's-main')

  // p1 bottom 50% visible (startFrac=0.5..1.0), p2 100% visible (0..1), p3 top 25% visible (0..0.25)
  const visibleItems = [
    { placementId: 'p1', startFrac: 0.5, endFrac: 1.0, domTop: 0, domBottom: 100 },
    { placementId: 'p2', startFrac: 0.0, endFrac: 1.0, domTop: 120, domBottom: 320 },
    { placementId: 'p3', startFrac: 0.0, endFrac: 0.25, domTop: 340, domBottom: 420 },
  ]

  // Expected band flow range:
  // p1 is [0..40], 0.5 -> 20
  // p2 is [41..101]
  // p3 is [102..142], 0.25 -> 112
  const resMid = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 220, // exact midpoint of p2 (domTop=120..domBottom=320)
    viewBounds: { top: 0, bottom: 400 },
    occIndex,
    direction: 'lr',
  })

  assert.equal(resMid.bands.length, 1)
  const band = resMid.bands[0]
  assert.equal(band.flowStart, 20)
  assert.equal(band.flowEnd, 112)
  assert.ok(resMid.pointer, 'expected mouse pointer')
  assert.equal(resMid.pointer.source, 'chat')
  // Midpoint of p2 ([41..101]) is 71!
  assert.equal(resMid.pointer.flowCoord, 71)
  assert.ok(resMid.pointer.flowCoord >= band.flowStart && resMid.pointer.flowCoord <= band.flowEnd)

  // Now move mouse into the 20px DOM margin gap between p1 (domBottom=100) and p2 (domTop=120)
  const resGap = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 110, // exact middle of DOM gap between p1 and p2
    viewBounds: { top: 0, bottom: 400 },
    occIndex,
    direction: 'lr',
  })
  assert.ok(resGap.pointer, 'mouse in DOM gap must still produce smooth interpolated pointer')
  assert.ok(resGap.pointer.flowCoord >= 40 && resGap.pointer.flowCoord <= 41)
  assert.ok(resGap.pointer.flowCoord >= band.flowStart && resGap.pointer.flowCoord <= band.flowEnd)
})

test('2. Scroll & mousemove inside current rail window produce an IDENTICAL railWindowShiftKey (0 layout recomputations)', () => {
  const nodes = makeLayoutNodes('s-main', 'lr')
  const occIndex = buildOccurrenceIndex(nodes, 's-main')
  const plans = [{ sessionId: 's-main', isWindowed: true, isExpandedAll: false, windowStart: 10 }]

  const k1 = computeRailWindowShiftKey({
    visibleItems: [{ placementId: 'p1' }],
    anchorItem: { placementId: 'p1' },
    occIndex,
    projectionPlans: plans,
    activeSid: 's-main',
  })
  const k2 = computeRailWindowShiftKey({
    visibleItems: [{ placementId: 'p2' }, { placementId: 'p3' }],
    anchorItem: { placementId: 'p2' },
    occIndex,
    projectionPlans: plans,
    activeSid: 's-main',
  })
  assert.equal(k1, 'hold::10')
  assert.equal(k2, 'hold::10')

  // Only when user scrolls to an item OUTSIDE the loaded window slice does the key change!
  const k3 = computeRailWindowShiftKey({
    visibleItems: [{ placementId: 'p99' }],
    anchorItem: { placementId: 'p99' },
    occIndex,
    projectionPlans: plans,
    activeSid: 's-main',
  })
  assert.equal(k3, 'shift::s-main::p99')
})

test('3. Streaming DOM dropout at same scroll position holds previous stable overlay (zero flicker)', () => {
  const nodes = makeLayoutNodes('s-main', 'lr')
  const occIndex = buildOccurrenceIndex(nodes, 's-main')
  const good = computeSyncedViewportOverlay({
    visibleItems: [{ placementId: 'p2', startFrac: 0, endFrac: 1, domTop: 10, domBottom: 200 }],
    pointerClientY: 100,
    viewBounds: { top: 0, bottom: 300 },
    occIndex,
    direction: 'lr',
  })

  const s1 = stabilizeViewportOverlay({
    current: good,
    previous: null,
    activeSid: 's-main',
    scrollTop: 500,
    nowMs: 1000,
  })
  assert.equal(s1.overlay.bands.length, 1)

  // Streaming mutation briefly yields empty match 120ms later at the same scrollTop
  const emptyFrame = computeSyncedViewportOverlay({
    visibleItems: [],
    pointerClientY: 100,
    viewBounds: { top: 0, bottom: 300 },
    occIndex,
    direction: 'lr',
  })
  const s2 = stabilizeViewportOverlay({
    current: emptyFrame,
    previous: s1,
    activeSid: 's-main',
    scrollTop: 501,
    nowMs: 1120,
  })
  assert.equal(s2.overlay.bands.length, 1, 'must hold stable band during transient streaming DOM dropout')
  assert.equal(s2.overlay.pointer.flowCoord, s1.overlay.pointer.flowCoord)

  // Switching session immediately clears held state
  const s3 = stabilizeViewportOverlay({
    current: emptyFrame,
    previous: s1,
    activeSid: 's-other',
    scrollTop: 501,
    nowMs: 1120,
  })
  assert.equal(s3.overlay.bands.length, 0)

  // Live auto-follow scroll: scrollTop advances smoothly while brief mutation yields empty frame (<350ms)
  const sAutoFollow = stabilizeViewportOverlay({
    current: emptyFrame,
    previous: s1,
    activeSid: 's-main',
    scrollTop: 680,
    nowMs: 1180,
  })
  assert.equal(sAutoFollow.overlay.bands.length, 1, 'must hold across brief auto-follow scroll mutation without flicker')
})

test('4. Mouse triangle tracks actual pointerClientY even when visibleItems carry stale readingCenter pointerFrac=0.5 (B3)', () => {
  const nodes = makeLayoutNodes('s-main', 'lr')
  const occIndex = buildOccurrenceIndex(nodes, 's-main')
  // Production descriptors from extractChatElementDescriptor ALWAYS carry pointerFrac from readingCenter (0.5)
  const visibleItems = [
    { placementId: 'p2', startFrac: 0, endFrac: 1, pointerFrac: 0.5, domTop: 100, domBottom: 300 },
  ]

  const resTop = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 120, // 10% into p2 ([41..101] -> 47)
    viewBounds: { top: 0, bottom: 400 },
    occIndex,
    direction: 'lr',
  })
  const resBot = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 280, // 90% into p2 ([41..101] -> 95)
    viewBounds: { top: 0, bottom: 400 },
    occIndex,
    direction: 'lr',
  })

  assert.equal(resTop.pointer.flowCoord, 47, 'pointer near top of element must ignore stale readingCenter pointerFrac=0.5')
  assert.equal(resBot.pointer.flowCoord, 95, 'pointer near bottom of element must track real pointerClientY')
})

test('5. Multi-lane pointer matches hovered lane band instead of clamping to primaryBand (H4)', () => {
  const nodes = [
    { id: 'ctx::s::p1', sessionId: 's', kind: 'context', placementId: 'p1', placement: { id: 'p1', turn: 1, kind: 'user' }, x: 50, y: 100, w: 60, h: 18 },
    { id: 'ctx::s::c1', sessionId: 's', kind: 'container-child', placementId: 'c1', placement: { id: 'c1', turn: 1, kind: 'tool' }, x: 150, y: 160, w: 80, h: 18 },
  ]
  const occIndex = buildOccurrenceIndex(nodes, 's')
  const visibleItems = [
    { placementId: 'p1', startFrac: 0, endFrac: 1, pointerFrac: 0.5, domTop: 0, domBottom: 100 },
    { placementId: 'c1', startFrac: 0, endFrac: 1, pointerFrac: 0.5, domTop: 120, domBottom: 220 },
  ]
  const res = computeSyncedViewportOverlay({
    visibleItems,
    anchorItem: visibleItems[0], // primaryBand is lane y=100 (p1)
    pointerClientY: 170, // hovering exact midpoint of c1 on lane y=160!
    viewBounds: { top: 0, bottom: 300 },
    occIndex,
    direction: 'lr',
  })
  assert.equal(res.bands.length, 2)
  assert.equal(res.pointer.nodeId, 'ctx::s::c1', 'pointer must land on hovered lane node c1')
  assert.equal(res.pointer.flowCoord, 150, 'pointer must project onto c1 midpoint (x=150), not clamp to primaryBand')
  assert.equal(res.pointer.top, res.bands[1].y, 'pointer band geometry must match c1 lane band')
})

test('6. computeRailWindowShiftKey shifts proactively at edgeMargin before window clipping (H2)', () => {
  const placementIndexById = new Map()
  const fullStart = []
  const fullEnd = []
  const spans = []
  for (let i = 0; i < 100; i++) {
    placementIndexById.set(`p_${i}`, i)
    fullStart.push(i * 20)
    fullEnd.push(i * 20 + 18)
    spans.push(18)
  }
  const plans = [
    {
      sessionId: 's0',
      isWindowed: true,
      isExpandedAll: false,
      windowStart: 20,
      windowEnd: 50,
      fullAtomsCount: 100,
      visiblePx: 600, // edgeMarginPx = 56 (~3 items)
      placementIndexById,
      prefixSums: { fullStart, fullEnd, spans },
    },
  ]

  // Safely in the middle of [20..50) -> HOLD (0 layout recomputation!)
  assert.equal(
    computeRailWindowShiftKey({
      visibleItems: [{ placementId: 'p_34' }, { placementId: 'p_35' }],
      anchorItem: { placementId: 'p_34' },
      projectionPlans: plans,
      activeSid: 's0',
    }),
    'hold::20',
  )

  // Approaching right edge of window (p_48 is within edgeMargin of windowEnd=50, and 50 < 100) -> SHIFT proactively!
  assert.equal(
    computeRailWindowShiftKey({
      visibleItems: [{ placementId: 'p_47' }, { placementId: 'p_48' }],
      anchorItem: { placementId: 'p_48' },
      projectionPlans: plans,
      activeSid: 's0',
    }),
    'shift::s0::p_48',
  )

  // Approaching left edge of window (p_21 is within edgeMargin of windowStart=20, and 20 > 0) -> SHIFT proactively!
  assert.equal(
    computeRailWindowShiftKey({
      visibleItems: [{ placementId: 'p_21' }, { placementId: 'p_22' }],
      anchorItem: { placementId: 'p_21' },
      projectionPlans: plans,
      activeSid: 's0',
    }),
    'shift::s0::p_21',
  )
})

test('7. Built client.js bundle exports Cordis inject=["slots","layout"], apply, and __testHelpers (B1)', async () => {
  const { readFileSync } = await import('node:fs')
  const React = (await import('react')).default
  const src = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let exported = null
  const loader = {
    load(def) {
      exported = def.factory(() => React)
    },
  }
  new Function('window', src)({ __ModuleLoader__: loader })
  assert.ok(exported, 'bundle must register with __ModuleLoader__')
  assert.deepEqual(exported.inject, ['slots', 'layout'], 'Cordis inject must declare ["slots", "layout"]')
  assert.equal(typeof exported.apply, 'function', 'bundle must export apply(ctx)')
  assert.equal(typeof exported.__testHelpers, 'object', 'bundle must export __testHelpers')
})

test('8. Variable-height bars on the same railY merge into ONE constant-height Window Coverage Box (no staircase)', () => {
  // Simulate token/rate mode: baseline railY = 200, baseH = 18 (below railY), valH varies wildly (0, 80, 260 above railY)
  const makeBar = (id, pid, x, w, valH) => {
    const baseH = 18
    const railY = 200
    const h = baseH + valH
    const y = railY + (baseH - valH) / 2
    return {
      id,
      sessionId: 's-tall',
      kind: 'context',
      placementId: pid,
      placement: { id: pid, turn: 1, kind: 'assistant' },
      x,
      y,
      w,
      h,
      railY,
    }
  }
  const nodes = [
    makeBar('ctx::s-tall::p1', 'p1', 20, 40, 0),
    makeBar('ctx::s-tall::p2', 'p2', 70, 40, 80),
    makeBar('ctx::s-tall::p3', 'p3', 120, 40, 260),
    makeBar('ctx::s-tall::p4', 'p4', 170, 40, 10),
  ]
  const occIndex = buildOccurrenceIndex(nodes, 's-tall', 'lr')
  const res = computeSyncedViewportOverlay({
    visibleItems: [
      { placementId: 'p1', startFrac: 0, endFrac: 1, domTop: 0, domBottom: 100 },
      { placementId: 'p2', startFrac: 0, endFrac: 1, domTop: 100, domBottom: 200 },
      { placementId: 'p3', startFrac: 0, endFrac: 1, domTop: 200, domBottom: 300 },
    ],
    pointerClientY: 150,
    viewBounds: { top: 0, bottom: 300 },
    occIndex,
    direction: 'lr',
  })
  assert.equal(res.bands.length, 1, 'different-height bars sharing railY MUST produce ONE single unified band, never a staircase!')
  // Fixed full-lane envelope: top = 200 - 260 - 3 = -63, bottom = 200 + 18 + 3 = 221 -> h = 284
  assert.equal(res.bands[0].y, -63)
  assert.equal(res.bands[0].h, 284)
})

test('9. Native/ACP streaming descriptors (tool/thinking/text-only without placementId) still produce Window Coverage Box', () => {
  const nodes = [
    { id: 'ctx::s::u53', sessionId: 's', kind: 'context', placementId: 'log_t53_user', title: '猫猫你试试更新本地的 rmcp?', placement: { id: 'log_t53_user', turn: 53, kind: 'user', title: '猫猫你试试更新本地的 rmcp?' }, x: 20, y: 100, w: 40, h: 18, railY: 100 },
    { id: 'ctx::s::c53', sessionId: 's', kind: 'context', placementId: 'log_t53_tools', isContainer: true, placement: { id: 'log_t53_tools', turn: 53, kind: 'container' }, x: 70, y: 100, w: 60, h: 18, railY: 100 },
  ]
  const occIndex = buildOccurrenceIndex(nodes, 's', 'lr')
  const res = computeSyncedViewportOverlay({
    visibleItems: [
      { kind: 'user', textSnippet: '猫猫你试试更新本地的 rmcp?', startFrac: 0, endFrac: 1, domTop: 0, domBottom: 80 },
      { kind: 'thinking', turn: 53, startFrac: 0, endFrac: 0.5, domTop: 90, domBottom: 180 },
      { kind: 'tool-call', turn: 53, startFrac: 0.5, endFrac: 1, domTop: 190, domBottom: 280 },
    ],
    pointerClientY: 140,
    viewBounds: { top: 0, bottom: 300 },
    occIndex,
    direction: 'lr',
  })
  assert.equal(res.bands.length, 1, 'native/ACP user text + thinking/tool-call steps must resolve to Window Coverage Box')
  assert.equal(res.bands[0].flowStart, 0)
  assert.equal(res.bands[0].flowEnd, 100)
})

test('10. Stabilizer guards partial-dropout shrink and invalidates immediately on geometryKey change (direction / scale)', () => {
  const fullOverlay = {
    bands: [{ id: 'lane::0', flowStart: 0, flowEnd: 500, x: 0, y: 100, w: 500, h: 24 }],
    pointer: { source: 'chat', bandFrac: 0.5, flowCoord: 250 },
    matchedEntries: Array.from({ length: 10 }, (_, i) => ({ node: { id: `n_${i}` } })),
  }
  const partialDropout = {
    bands: [{ id: 'lane::0', flowStart: 0, flowEnd: 50, x: 0, y: 100, w: 50, h: 24 }],
    pointer: { source: 'chat', bandFrac: 0.5, flowCoord: 25 },
    matchedEntries: [{ node: { id: 'n_0' } }],
  }

  const s1 = stabilizeViewportOverlay({
    current: fullOverlay,
    previous: null,
    activeSid: 's1',
    geometryKey: 'lr|off|g1|u|800x400:10',
    scrollTop: 100,
    nowMs: 1000,
  })
  assert.equal(s1.held, false)
  assert.equal(s1.overlay.bands[0].w, 500)

  // Transient partial dropout (10 -> 1 items, 500 -> 50px) while stationary within 350ms -> HOLD!
  const s2 = stabilizeViewportOverlay({
    current: partialDropout,
    previous: s1,
    activeSid: 's1',
    geometryKey: 'lr|off|g1|u|800x400:10',
    scrollTop: 100,
    nowMs: 1120,
  })
  assert.equal(s2.held, true)
  assert.equal(s2.overlay.bands[0].w, 500, 'partial dropout while stationary must hold previous box without sudden shrink')

  // Switching direction/scale changes geometryKey -> MUST invalidate immediately even on 0-match!
  const s3 = stabilizeViewportOverlay({
    current: { bands: [], pointer: null, matchedEntries: [] },
    previous: s1,
    activeSid: 's1',
    geometryKey: 'tb|tokens:sqrt|g1|u|400x800:10',
    scrollTop: 100,
    nowMs: 1130,
  })
  assert.equal(s3.held, false)
  assert.equal(s3.overlay.bands.length, 0, 'geometryKey change must never reuse stale coordinates from another direction/mode')
})

test('11. buildViewportGeometryKey detects internal atom position/width swaps with identical outer bounds (Astra H3)', () => {
  // Layout A and Layout B have IDENTICAL outer bounds (100x20), IDENTICAL node count (2), IDENTICAL direction/scale/window,
  // but internal atom widths swap (20+80 vs 80+20) -> geometryHash & geometryKey MUST differ!
  const layoutA = [
    { id: 'ctx::s1::p1', sessionId: 's1', kind: 'context', placementId: 'p1', placement: { id: 'p1', turn: 1 }, x: 10, y: 100, w: 20, h: 18 },
    { id: 'ctx::s1::p2', sessionId: 's1', kind: 'context', placementId: 'p2', placement: { id: 'p2', turn: 2 }, x: 60, y: 100, w: 80, h: 18 },
  ]
  const layoutB = [
    { id: 'ctx::s1::p1', sessionId: 's1', kind: 'context', placementId: 'p1', placement: { id: 'p1', turn: 1 }, x: 40, y: 100, w: 80, h: 18 },
    { id: 'ctx::s1::p2', sessionId: 's1', kind: 'context', placementId: 'p2', placement: { id: 'p2', turn: 2 }, x: 90, y: 100, w: 20, h: 18 },
  ]
  const occA = buildOccurrenceIndex(layoutA, 's1')
  const occB = buildOccurrenceIndex(layoutB, 's1')
  assert.notEqual(occA.geometryHash, occB.geometryHash, 'internal atom geometry swap must change occIndex.geometryHash')

  const keyA = buildViewportGeometryKey({ direction: 'lr', tokenHeightCfg: null, itemGap: 0, windowVersion: 'u', occIndex: occA })
  const keyB = buildViewportGeometryKey({ direction: 'lr', tokenHeightCfg: null, itemGap: 0, windowVersion: 'u', occIndex: occB })
  assert.notEqual(keyA, keyB, 'buildViewportGeometryKey must distinguish same-bounds internal layout reshuffle')

  const prev = stabilizeViewportOverlay({
    current: {
      bands: [{ id: 'lane::0', flowStart: 0, flowEnd: 100, x: 0, y: 91, w: 100, h: 18 }],
      pointer: { source: 'chat', bandFrac: 0.5, flowCoord: 50 },
      matchedEntries: [{ node: layoutA[0] }],
    },
    previous: null,
    activeSid: 's1',
    geometryKey: keyA,
    scrollTop: 0,
    nowMs: 1000,
  })
  const afterSwapEmpty = stabilizeViewportOverlay({
    current: { bands: [], pointer: null, matchedEntries: [] },
    previous: prev,
    activeSid: 's1',
    geometryKey: keyB,
    scrollTop: 0,
    nowMs: 1050,
  })
  assert.equal(afterSwapEmpty.held, false, 'empty frame after internal layout geometry change must invalidate immediately')
  assert.equal(afterSwapEmpty.overlay.bands.length, 0)
})

test('12. Live streaming turn maps visible rows across full running tail instead of collapsing onto bar #0', () => {
  const sid = 's-live'
  const nodes = Array.from({ length: 16 }, (_, i) => ({
    id: `ctx::${sid}::p_live_${i}`,
    sessionId: sid,
    kind: 'context',
    placementId: `p_live_${i}`,
    title: i === 2 ? '运行命令 rg -n focus-session' : (i === 9 ? '读取 runtime.js' : `思考 step ${i}`),
    placement: {
      id: `p_live_${i}`,
      turn: 40,
      kind: i % 3 === 0 ? 'thinking' : 'tool-pair',
      title: i === 2 ? '运行命令 rg -n focus-session' : (i === 9 ? '读取 runtime.js' : `思考 step ${i}`),
    },
    x: 100 + i * 10 + 4,
    y: 100,
    w: 8,
    h: 18,
  }))
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Specific text match hits exact bar before coarse kind fallback
  const hitByText = resolveDescriptorNode(
    { turn: 40, kind: 'tool-pair', textSnippet: '读取 runtime.js', turnIndex: 0, turnCount: 16 },
    occ,
  )
  assert.equal(hitByText?.id, `ctx::${sid}::p_live_9`, 'exact text match inside running turn must take priority over index-0 kind match')

  // Generic live-streaming rows without placementId yet span from start to end of turn 40 via turnIndex/turnCount
  const visibleItems = Array.from({ length: 16 }, (_, i) => ({
    turn: 40,
    kind: 'tool',
    textSnippet: 'generic live row',
    turnIndex: i,
    turnCount: 16,
    startFrac: 0,
    endFrac: 1,
    domTop: i * 24,
    domBottom: (i + 1) * 24,
  }))
  const overlay = computeSyncedViewportOverlay({
    visibleItems,
    anchorItem: visibleItems[8],
    viewBounds: { top: 0, bottom: 400 },
    occIndex: occ,
    direction: 'lr',
  })
  assert.equal(overlay.bands.length, 1)
  assert.ok(
    overlay.bands[0].flowEnd - overlay.bands[0].flowStart >= 140,
    `streaming viewport band should cover full running turn tail (got ${overlay.bands[0].flowEnd - overlay.bands[0].flowStart}px)`,
  )
})

test('13. Same-workspace session reveal opens ancestor lineage additively with minimal virtual-window disturbance', () => {
  const rawNodes = [
    { id: 'WORKSPACE_ROOT', kind: 'workspace' },
    ...Array.from({ length: 20 }, (_, i) => ({
      id: `main-${i}`,
      kind: 'session',
      parentId: 'WORKSPACE_ROOT',
      updatedAtMs: 10000 - i * 100,
    })),
    { id: 'sub-a', kind: 'session', parentId: 'main-15', createdAt: 2000 },
    { id: 'grand-b', kind: 'session', parentId: 'sub-a', createdAt: 2100 },
  ]

  // Case A: target already inside current visible slice [0..12) -> ZERO windowOffset shift!
  const visiblePlan = planSameWorkspaceSessionReveal({
    rawNodes,
    targetSid: 'main-3',
    currentWindowOffsets: {},
    currentVirtualWindows: [{ groupKey: 'WORKSPACE_ROOT', start: 0, end: 12 }],
    virtualWindowSize: 12,
  })
  assert.equal(visiblePlan.found, true)
  assert.deepEqual(visiblePlan.sessionsToExpand, ['main-3'])
  assert.equal(visiblePlan.windowOffsetUpdates, null, 'already-visible session must NOT shift virtual window')

  // Case B: deep grandchild under off-window main-15 -> expands [grand-b, sub-a, main-15] and reveals main-15!
  const deepPlan = planSameWorkspaceSessionReveal({
    rawNodes,
    targetSid: 'grand-b',
    currentWindowOffsets: {},
    currentVirtualWindows: [{ groupKey: 'WORKSPACE_ROOT', start: 0, end: 12 }],
    virtualWindowSize: 12,
  })
  assert.equal(deepPlan.found, true)
  assert.deepEqual(deepPlan.ancestors, ['sub-a', 'main-15'])
  assert.deepEqual(deepPlan.sessionsToExpand, ['grand-b', 'sub-a', 'main-15'])
  assert.ok(
    deepPlan.windowOffsetUpdates &&
      deepPlan.windowOffsetUpdates.WORKSPACE_ROOT <= 15 &&
      deepPlan.windowOffsetUpdates.WORKSPACE_ROOT + 12 > 15,
    'off-window ancestor must be brought into view',
  )
})

test('14. computeFocusSessionCameraTarget preserves reasonable zoom and frames capsule for its rail', () => {
  const lrCam = computeFocusSessionCameraTarget({
    node: { x: 300, y: 200 },
    cam: { x: 0, y: 0, zoom: 0.85 },
    canvasRect: { width: 1000, height: 600 },
    direction: 'lr',
    preserveZoom: true,
  })
  assert.equal(lrCam.zoom, 0.85, 'must preserve user zoom >= 0.72')
  assert.equal(Math.round(lrCam.x + 300 * 0.85), 280, 'LR places session capsule at 28% width leaving room on right for rail')

  const tbCam = computeFocusSessionCameraTarget({
    node: { x: 300, y: 200 },
    cam: { x: 0, y: 0, zoom: 0.4 },
    canvasRect: { width: 1000, height: 600 },
    direction: 'tb',
    preserveZoom: true,
  })
  assert.equal(tbCam.zoom, 0.72, 'extremely zoomed-out view clamps up gently to readable floor 0.72')
  assert.equal(Math.round(tbCam.y + 200 * 0.72), 156, 'TB places session capsule at 26% height leaving room below for rail')
})

test('15. Expanded container children with inherited outer placementId map to their exact child bars (never hijacked to child #0)', () => {
  const sid = 's-expanded-children'
  const nodes = [
    // 5 expanded children of outer container p_grp (x spans: [0..20], [20..40], [40..60], [60..80], [80..100])
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `cchild::${sid}::p_grp/slot_${i}`,
      sessionId: sid,
      kind: 'container-child',
      ownerPlacementId: 'p_grp',
      occurrenceKey: `p:p_grp/c:slot_${i}`,
      slotPath: [`slot_${i}`],
      item: { nodeId: `n_${i}`, slotId: `slot_${i}`, key: `p:p_grp/c:slot_${i}` },
      x: i * 20 + 10,
      y: 100,
      w: 20,
      h: 18,
      railY: 100,
    })),
    {
      id: `ctx::${sid}::p_after`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_after',
      occurrenceKey: 'p:p_after',
      placement: { id: 'p_after', nodeId: 'n_after', kind: 'assistant' },
      x: 120,
      y: 100,
      w: 40,
      h: 18,
      railY: 100,
    },
  ]
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Simulate left-pane DOM where children #3 (bottom half visible) and #4 (full) + p_after (top 25% visible) are in viewport.
  // Note: DOM children inherit `placementId: 'p_grp'` via closest('[data-placement-id]') and use `c3:n_3` format!
  const overlay = computeSyncedViewportOverlay({
    visibleItems: [
      { placementId: 'p_grp', occurrenceKey: 'p:p_grp/c3:n_3', nodeId: 'n_3', startFrac: 0.5, endFrac: 1.0, domTop: -40, domBottom: 40 },
      { placementId: 'p_grp', occurrenceKey: 'p:p_grp/c4:n_4', nodeId: 'n_4', startFrac: 0.0, endFrac: 1.0, domTop: 44, domBottom: 120 },
      { placementId: 'p_after', occurrenceKey: 'p:p_after', nodeId: 'n_after', startFrac: 0.0, endFrac: 0.25, domTop: 124, domBottom: 284 },
    ],
    viewBounds: { top: 0, bottom: 164 },
    occIndex: occ,
    direction: 'lr',
  })

  assert.equal(overlay.bands.length, 1)
  // child #3 is [60..80] at 0.5 -> 70; p_after is [100..140] at 0.25 -> 110!
  // Previously, inherited placementId='p_grp' hijacked children #3 and #4 back to child #0 ([0..20])!
  assert.equal(overlay.bands[0].flowStart, 70, 'top edge must start at midpoint of child #3 (70), NOT child #0 (0)')
  assert.equal(overlay.bands[0].flowEnd, 110, 'bottom edge must end at 25% of p_after (110)')
})

test('16. Left-expanded children falling back to right-collapsed container preserve true parent [startFrac..endFrac]', () => {
  const sid = 's-collapse-mismatch'
  const nodes = [
    {
      id: `ctx::${sid}::p_grp`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_grp',
      occurrenceKey: 'p:p_grp',
      placement: { id: 'p_grp', nodeId: 'n_grp', kind: 'container' },
      x: 50,
      y: 100,
      w: 100,
      h: 18,
      railY: 100,
    },
    {
      id: `ctx::${sid}::p_next`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_next',
      occurrenceKey: 'p:p_next',
      placement: { id: 'p_next', nodeId: 'n_next', kind: 'assistant' },
      x: 120,
      y: 100,
      w: 40,
      h: 18,
      railY: 100,
    },
  ]
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Left pane has p_grp expanded; only last child (fully visible inside viewport) + p_next top 50% are in view.
  // Parent container p_grp itself was 85% scrolled past (parentStartFrac=0.85, parentEndFrac=1.0).
  const overlay = computeSyncedViewportOverlay({
    visibleItems: [
      {
        placementId: 'p_grp',
        occurrenceKey: 'p:p_grp/c37:n_37',
        nodeId: 'n_37',
        startFrac: 0.0,
        endFrac: 1.0,
        parentPlacementId: 'p_grp',
        parentStartFrac: 0.85,
        parentEndFrac: 1.0,
        domTop: 10,
        domBottom: 70,
        parentDomTop: -900,
        parentDomBottom: 74,
      },
      {
        placementId: 'p_next',
        occurrenceKey: 'p:p_next',
        nodeId: 'n_next',
        startFrac: 0.0,
        endFrac: 0.5,
        domTop: 80,
        domBottom: 280,
      },
    ],
    viewBounds: { top: 0, bottom: 180 },
    occIndex: occ,
    direction: 'lr',
  })

  assert.equal(overlay.bands.length, 1)
  // p_grp is [0..100] -> parentStartFrac 0.85 maps to 85 (NOT 0!)
  // p_next is [100..140] -> 0.5 maps to 120
  assert.equal(overlay.bands[0].flowStart, 85, 'collapsed container must start at parentStartFrac (85), not 0')
  assert.equal(overlay.bands[0].flowEnd, 120, 'bottom edge must end at 50% of p_next (120)')
})

test('17. Scrolled-past expanded container tail padding with 0 visible descendants stays at last child tail (never yanks group back)', () => {
  const sid = 's-tail-padding'
  const nodes = [
    ...Array.from({ length: 5 }, (_, i) => ({
      id: `cchild::${sid}::p_grp/slot_${i}`,
      sessionId: sid,
      kind: 'container-child',
      ownerPlacementId: 'p_grp',
      occurrenceKey: `p:p_grp/c:slot_${i}`,
      slotPath: [`slot_${i}`],
      item: { nodeId: `n_${i}`, slotId: `slot_${i}` },
      x: i * 20 + 10,
      y: 100,
      w: 20,
      h: 18,
      railY: 100,
    })),
    {
      id: `ctx::${sid}::p_after`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_after',
      occurrenceKey: 'p:p_after',
      placement: { id: 'p_after', nodeId: 'n_after', kind: 'assistant' },
      x: 130,
      y: 100,
      w: 60,
      h: 18,
      railY: 100,
    },
  ]
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Only the bottom 2% trailing border/padding of p_grp remains at top of viewport (0 visible children),
  // followed by p_after (0..0.5 visible).
  const overlay = computeSyncedViewportOverlay({
    visibleItems: [
      { placementId: 'p_grp', occurrenceKey: 'p:p_grp', startFrac: 0.98, endFrac: 1.0, domTop: -980, domBottom: 20 },
      { placementId: 'p_after', occurrenceKey: 'p:p_after', startFrac: 0.0, endFrac: 0.5, domTop: 24, domBottom: 224 },
    ],
    viewBounds: { top: 0, bottom: 124 },
    occIndex: occ,
    direction: 'lr',
  })

  assert.equal(overlay.bands.length, 1)
  // p_grp expanded children span [0..100]; 0.98 -> 98 (tail of last child), p_after [100..160] * 0.5 -> 130
  assert.equal(overlay.bands[0].flowStart, 98, 'tail 2% of scrolled-past group must stay at x=98, never yank back to child #0')
  assert.equal(overlay.bands[0].flowEnd, 130)
})

test('18. Live-generating turn with 10 DOM steps mapped to 1 shared process node highlights ONLY visible slice & moves mouse pointer monotonically', () => {
  const sid = 's-live-stream-slice'
  const nodes = [
    {
      id: `ctx::${sid}::p_user`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_user',
      placement: { id: 'p_user', turn: 50, kind: 'user' },
      x: 15,
      y: 100,
      w: 30,
      h: 18,
      railY: 100,
    },
    {
      id: `ctx::${sid}::p_proc`,
      sessionId: sid,
      kind: 'context',
      placementId: 'p_proc',
      placement: { id: 'p_proc', turn: 50, kind: 'auto-group' },
      x: 130,
      y: 100,
      w: 200, // [30..230]
      h: 18,
      railY: 100,
    },
  ]
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Full turn non-user DOM spans 1000px: [-400..600]. Currently visible: steps #4 (domTop=0..100) and #5 (domTop=100..200)
  // out of 10 total steps in viewport [0..200] -> exact visible slice is [40%..60%] of p_proc ([110..150]), NOT full [30..230]!
  const visibleItems = [
    {
      turn: 50,
      kind: 'tool',
      textSnippet: 'step 4 streaming',
      turnIndex: 4,
      turnCount: 10,
      turnDomTop: -400,
      turnDomBottom: 600,
      turnStartFrac: 0.4,
      turnEndFrac: 0.6,
      startFrac: 0,
      endFrac: 1,
      domTop: 0,
      domBottom: 100,
    },
    {
      turn: 50,
      kind: 'tool',
      textSnippet: 'step 5 streaming',
      turnIndex: 5,
      turnCount: 10,
      turnDomTop: -400,
      turnDomBottom: 600,
      turnStartFrac: 0.4,
      turnEndFrac: 0.6,
      startFrac: 0,
      endFrac: 1,
      domTop: 100,
      domBottom: 200,
    },
  ]

  const resTop = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 50, // midpoint of step #4 -> 45% of [30..230] = 120
    viewBounds: { top: 0, bottom: 200 },
    occIndex: occ,
    direction: 'lr',
  })
  const resBot = computeSyncedViewportOverlay({
    visibleItems,
    pointerClientY: 150, // midpoint of step #5 -> 55% of [30..230] = 140
    viewBounds: { top: 0, bottom: 200 },
    occIndex: occ,
    direction: 'lr',
  })

  assert.equal(resTop.bands.length, 1)
  assert.equal(resTop.bands[0].flowStart, 110, 'must cover only 40%..60% of streaming node (start=110), NOT full-cover 30')
  assert.equal(resTop.bands[0].flowEnd, 150, 'must cover only 40%..60% of streaming node (end=150), NOT full-cover 230')
  assert.equal(resTop.pointer.flowCoord, 120, 'pointer at midpoint of step #4 maps to 120')
  assert.equal(resBot.pointer.flowCoord, 140, 'pointer at midpoint of step #5 maps monotonically to 140 (no jump back to 30!)')
})

test('19. Per-DOM domSegments prevent merged non-adjacent rows from shadowing intermediate nodes under mouse pointer', () => {
  const sid = 's-non-adjacent-dom'
  const nodes = [
    { id: `ctx::${sid}::p1`, sessionId: sid, kind: 'context', placementId: 'p1', placement: { id: 'p1', turn: 1, kind: 'assistant' }, x: 20, y: 100, w: 40, h: 18, railY: 100 },
    { id: `ctx::${sid}::p2`, sessionId: sid, kind: 'context', placementId: 'p2', placement: { id: 'p2', turn: 1, kind: 'tool-pair' }, x: 70, y: 100, w: 40, h: 18, railY: 100 },
  ]
  const occ = buildOccurrenceIndex(nodes, sid, 'lr')

  // Suppose two separate DOM elements both resolved to p1 around p2 (domTop 0..100 and 200..300),
  // while p2 sits cleanly in the middle (domTop 100..200).
  const resMid = computeSyncedViewportOverlay({
    visibleItems: [
      { placementId: 'p1', startFrac: 0, endFrac: 0.5, domTop: 0, domBottom: 100 },
      { placementId: 'p2', startFrac: 0, endFrac: 1, domTop: 100, domBottom: 200 },
      { placementId: 'p1', startFrac: 0.5, endFrac: 1, domTop: 200, domBottom: 300 },
    ],
    pointerClientY: 150, // strictly inside p2 (100..200)
    viewBounds: { top: 0, bottom: 300 },
    occIndex: occ,
    direction: 'lr',
  })

  assert.equal(resMid.pointer.nodeId, `ctx::${sid}::p2`, 'pointer inside p2 must hit p2, never shadowed by merged p1 [0..300]')
  assert.equal(resMid.pointer.flowCoord, 70, 'midpoint of p2 [50..90] must project to 70')
})
