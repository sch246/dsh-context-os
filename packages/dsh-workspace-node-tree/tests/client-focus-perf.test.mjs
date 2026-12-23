import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'

const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
function load() {
  let helpers
  const loader = { load(def) { helpers = def.factory(() => React).__testHelpers } }
  new Function('window', source)(Object.assign(globalThis.window || {}, { __ModuleLoader__: loader }))
  return helpers
}
function fixture(count = 227, sessions = 1) {
  const placements = Array.from({ length: count }, (_, i) => ({
    id: `p_${i}`, placementId: `p_${i}`, nodeId: `n_${i}`, parentId: i ? `p_${i - 1}` : null,
    childIds: i + 1 < count ? [`p_${i + 1}`] : [], kind: i % 2 ? 'assistant' : 'user',
    title: `unique message ${i}`, turn: (i >> 1) + 1, effectiveTokens: 800, totalTokens: 800,
    isOnActivePath: true, inActiveModelView: true, createdAt: i + 1,
  }))
  const graph = { workspace: 'fixture', nodes: [{ id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'workspace' }] }
  const trees = {}
  for (let i = 0; i < sessions; i++) {
    const id = `s${i}`
    graph.nodes.push({ id, kind: 'session', parentId: 'WORKSPACE_ROOT', title: id, isMain: true, createdAt: i + 1 })
    trees[id] = { sessionId: id, hasContextTree: true, placements, activeCursorPlacementId: placements.at(-1).id }
  }
  return { graph, trees }
}

test('ContextOS: scroll reclaims a manually paged rail while click/typing do not jump the camera', async t => {
  const dom = new JSDOM('<main data-conversation-scroll></main><aside></aside>', { pretendToBeVisual: true, url: 'https://fixture.invalid' })
  const w = dom.window
  const { graph, trees } = fixture()
  const frames = new Map()
  let frame = 0, top = 0, now = 0
  const globals = { window: w, document: w.document, localStorage: w.localStorage, MutationObserver: w.MutationObserver,
    IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: fn => (frames.set(++frame, fn), frame), cancelAnimationFrame: id => frames.delete(id),
    fetch: async url => new Response(JSON.stringify(url.includes('session-tree') ? trees.s0 : graph)) }
  const saved = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  Object.assign(globalThis, globals)
  const mount = document.querySelector('aside'), scroll = document.querySelector('main')
  const root = createRoot(mount)
  t.after(async () => {
    await act(async () => root.unmount())
    w.close()
    for (const [key, desc] of saved) if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key]
  })
  const rect = (x, y, width, height) => ({ left: x, top: y, width, height, right: x + width, bottom: y + height })
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this === scroll) return rect(0, 0, 500, 300)
    if (this.dataset.placementId) return rect(0, Number(this.dataset.placementId.slice(2)) * 100 - top, 480, 96)
    return rect(500, 0, 420, 320)
  }
  scroll.innerHTML = trees.s0.placements.map((p, i) => `<div data-context-block="block-${i}" data-context-kind="${p.kind}" data-context-node="${p.nodeId}" data-placement-id="${p.id}" data-chat-turn="${p.turn}">${p.title}</div>`).join('')
  const flush = async () => {
    for (let i = 0; i < 4; i++) await act(async () => {
      for (let j = 0; j < 10; j++) {
        const batch = [...frames.values()]; frames.clear(); now += 50
        for (const cb of batch) cb(performance.now() + now)
      }
    })
  }
  const { NodeTreeApp } = load()
  await act(async () => root.render(React.createElement(NodeTreeApp, { ctx: {}, sessionId: 's0',
    useSessions: sel => sel({ byId: { s0: { id: 's0', cwd: 'fixture', retainedBy: { mainView: 1 } } } }) })))
  await flush()
  const focus = () => mount.querySelector('[data-focus-target-id]')?.dataset.focusTargetId
  const camera = () => mount.querySelector('.nt-scene').style.transform
  assert.ok(mount.querySelector('.nt-vp-band'), mount.textContent.slice(0, 250))
  assert.match(focus(), /p_1$/)
  const advance = mount.querySelector('.nt-rail-anchor .nt-win-btn')
  assert.ok(advance)
  await act(async () => advance.click())
  await flush()
  assert.notEqual(focus(), 'ctx::s0::p_1', mount.querySelector('.nt-rail-anchor')?.textContent)
  const canvas = mount.querySelector('.nt-canvas')
  const pan = async () => {
    await act(async () => {
      canvas.dispatchEvent(new w.MouseEvent('pointerdown', { bubbles: true }))
      canvas.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, clientX: 510, clientY: 5 }))
      w.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 1810, clientY: 5 }))
      w.dispatchEvent(new w.MouseEvent('mouseup', { clientX: 1810, clientY: 5 }))
      canvas.click()
    })
    await flush()
  }
  await pan()
  const manual = camera()
  await act(async () => { scroll.firstChild.textContent += ' update' })
  await flush(); assert.equal(camera(), manual)
  top = 22400
  await act(async () => scroll.dispatchEvent(new w.Event('scroll')))
  await flush()
  assert.match(focus(), /p_225$/)
  assert.notEqual(camera(), manual)
  assert.ok(mount.querySelector('.nt-vp-band'))
  const earlier = mount.querySelector('.nt-rail-anchor .nt-win-btn')
  assert.ok(earlier?.textContent.startsWith('«'))
  await act(async () => { earlier.dispatchEvent(new w.Event('pointerdown', { bubbles: true })); earlier.click() })
  await flush()
  assert.notEqual(focus(), 'ctx::s0::p_225', [...mount.querySelectorAll('.nt-rail-anchor')].map(e=>e.textContent).join(':'))
  await pan()
  const paused = camera()
  // Pure click in middle pane or typing/scrolling in composer textarea MUST NOT jump the right-side camera
  await act(async () => scroll.lastChild.dispatchEvent(new w.MouseEvent('click', { bubbles: true, clientY: 255, detail: 1 })))
  await flush()
  assert.equal(camera(), paused, 'clicking inside conversation pane must not jump right-side camera')
  const composer = w.document.createElement('textarea')
  scroll.appendChild(composer)
  await act(async () => {
    composer.value = 'typing a message'
    composer.dispatchEvent(new w.Event('input', { bubbles: true }))
    composer.dispatchEvent(new w.Event('scroll', { bubbles: true }))
  })
  await flush()
  assert.equal(camera(), paused, 'typing/scrolling in composer textarea must not jump right-side camera')
  // Real scroll on [data-conversation-scroll] DOES reclaim focus and pan the right-side camera
  top = 22500
  await act(async () => scroll.dispatchEvent(new w.Event('scroll')))
  await flush()
  assert.match(focus(), /p_226$/)
  assert.notEqual(camera(), paused)
  const expand = mount.querySelector('.nt-win-all')
  assert.ok(expand)
  await act(async () => expand.click())
  await flush()
  const mounted = mount.querySelectorAll('.nt-atom').length
  assert.ok(mounted > 0 && mounted < trees.s0.placements.length / 2)
  t.diagnostic(`expanded rail: ${trees.s0.placements.length} logical atoms -> ${mounted} mounted; ${mount.querySelectorAll('svg *').length} SVG descendants`)
})

test('manual N» offset expires only on the active rail; native turn resolves outside the projection', () => {
  const h = load(), { graph, trees } = fixture()
  const opts = { activeSessionId: 's0', railWindowSize: 28, direction: 'lr' }
  const layout = extra => h.computeTidyTreeLayout(graph, trees, {}, { ...opts, ...extra })
  const plan = layout({}).projectionPlans.find(p => p.isWindowed)
  const offsets = { [plan.groupKey]: plan.maxOffset - 10, 'rail::s1::other': 1 }
  const hidden = layout({ windowOffsets: offsets })
  assert.equal(hidden.projectionPlans.find(p => p.isWindowed).windowEnd, 217)
  const anchor = { kind: 'user', turn: 114 }
  const windowOffsets = h.releaseChatRailOffsets(offsets, 's0')
  assert.deepEqual(windowOffsets, { 'rail::s1::other': 1 })
  const result = layout({ windowOffsets, pinnedAnchorDescriptor: anchor, prevRailOffsets: offsets })
  assert.match(h.resolveViewportMatchedNodeId(anchor, result.nodes, 's0'), /p_226$/)
})

test('conditional GET: dedupe, zero body reads on 304, legacy identity, stale response rejected', async () => {
  const queue = []
  const sync = load().createNodeTreeSync({ fetchImpl: (url, init) => new Promise(resolve => queue.push({ url, init, resolve })) })
  const url = '/graph'
  const a = sync.load(url)
  assert.equal(a, sync.load(url)); assert.equal(queue.length, 1)
  queue.shift().resolve(new Response('{"v":1}', { headers: { ETag: '"one"' } }))
  const first = await a
  const b = sync.load(url)
  const req = queue.shift()
  assert.equal(req.init.headers['If-None-Match'], '"one"')
  let reads = 0
  req.resolve({ status: 304, text() { reads++ }, json() { reads++ } })
  assert.equal(await b, first); assert.equal(reads, 0)
  const old = sync.load(url), fresh = sync.load(url, { refresh: true })
  queue[1].resolve(new Response('{"v":2}'))
  const latest = await fresh
  queue[0].resolve(new Response('{"v":0}'))
  await assert.rejects(old, { name: 'AbortError' })
  assert.equal(sync.peek(url), latest)
  const legacy = sync.load(url); queue.at(-1).resolve(new Response('{"v":2}'))
  assert.equal(await legacy, latest)
})

test('86 sessions: cull offscreen SVG atoms and cards, reuse projection while scrolling, preserve wheel anchor', t => {
  const h = load(), { graph, trees } = fixture(64, 86)
  const layoutStart = performance.now()
  const layout = h.computeTidyTreeLayout(graph, trees, {}, { activeSessionId: 's0', direction: 'lr', railWindowPx: 2400, virtualWindowSize: 86 })
  const layoutMs = performance.now() - layoutStart
  const n = layout.nodes.find(n => n.sessionId === 's0' && n.kind === 'context')
  const cam = { x: 100 - n.x, y: 160 - n.y, zoom: 1 }
  const canvas = { width: 480, height: 320 }
  const view = h.computeSceneViewport(cam, canvas)
  const scene = h.cullScene(layout, view)
  assert.ok(scene.atoms.includes(n))
  assert.ok(layout.nodes.length > 1000)
  assert.ok(scene.atoms.length + scene.cards.length < layout.nodes.length / 4)
  const zoom = h.zoomCameraAt(cam, 100, 160, 1.5)
  assert.equal(zoom.x + n.x * zoom.zoom, 100)
  assert.equal(zoom.y + n.y * zoom.zoom, 160)
  const start = performance.now()
  for (let i = 0; i < 120; i++) {
    const moving = h.computeSceneViewport({ ...cam, y: cam.y - i * 3 }, canvas)
    h.cullScene(layout, moving)
  }
  const ms = performance.now() - start
  const { graph: longGraph, trees: longTrees } = fixture()
  const rail = h.computeTidyTreeLayout(longGraph, longTrees, {}, { activeSessionId: 's0', railWindowSize: 28 })
  const anchor = { placementId: 'p_225' }
  const sampleStart = performance.now()
  for (let i = 0; i < 120; i++) {
    const item = { ...anchor, startFrac: i / 120 }
    assert.equal(h.projectionRevision('stable', [item], item, rail, 's0'), 'stable')
  }
  t.diagnostic(`layout ${layoutMs.toFixed(2)}ms; atom/card roots ${layout.nodes.length} -> ${scene.atoms.length + scene.cards.length}; edges ${layout.edges.length} -> ${scene.edges.length}; 120 culls ${ms.toFixed(2)}ms; 120 projection checks ${(performance.now() - sampleStart).toFixed(2)}ms`)
})

test('P0 perf guards: streaming characterData & empty mousemove cause 0 commits, wheel zoom avoids double-commit, compositor-only lamp', async t => {
  // CSS compositor-only lamp & zero backdrop-filter over transforming canvas
  assert.equal(source.includes('backdrop-filter:'), false, 'must not apply backdrop-filter blur over transforming canvas')
  assert.ok(source.includes('.dsh-nt-lamp-running::after'), 'running lamp breathing must animate compositor-only ::after pseudo-element')
  assert.equal(source.includes('characterData: true'), false, 'MutationObserver must not observe characterData during LLM streaming')

  const dom = new JSDOM('<main data-conversation-scroll></main><aside></aside>', { pretendToBeVisual: true, url: 'https://fixture.invalid' })
  const w = dom.window
  const { graph, trees } = fixture(40, 1)
  const frames = new Map()
  let frame = 0
  let efpCount = 0
  let bcrCount = 0
  const globals = {
    window: w, document: w.document, localStorage: w.localStorage, MutationObserver: w.MutationObserver,
    MouseEvent: w.MouseEvent, WheelEvent: w.WheelEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: fn => (frames.set(++frame, fn), frame),
    cancelAnimationFrame: id => frames.delete(id),
    fetch: async url => new Response(JSON.stringify(url.includes('session-tree') ? trees.s0 : graph)),
  }
  const saved = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]))
  Object.assign(globalThis, globals)
  const mount = w.document.querySelector('aside')
  const scroll = w.document.querySelector('main')
  const root = createRoot(mount)
  t.after(async () => {
    await act(async () => root.unmount())
    w.close()
    for (const [key, desc] of saved) if (desc) Object.defineProperty(globalThis, key, desc); else delete globalThis[key]
  })
  const rect = (x, y, width, height) => ({ left: x, top: y, width, height, right: x + width, bottom: y + height })
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    bcrCount++
    if (this === scroll) return rect(0, 0, 500, 300)
    if (this.dataset.placementId) return rect(0, Number(this.dataset.placementId.slice(2)) * 40, 480, 36)
    return rect(500, 0, 420, 320)
  }
  w.document.elementFromPoint = () => {
    efpCount++
    return mount.querySelector('.nt-canvas')
  }
  scroll.innerHTML = trees.s0.placements.map((p, i) => `<div data-context-block="block-${i}" data-placement-id="${p.id}" data-chat-turn="${p.turn}">${p.title}</div>`).join('')
  const flush = async (n = 3) => {
    for (let i = 0; i < n; i++) await act(async () => {
      const batch = [...frames.values()]; frames.clear()
      for (const cb of batch) cb(performance.now())
    })
  }
  let commits = 0
  const { NodeTreeApp } = load()
  await act(async () => root.render(
    React.createElement(React.Profiler, { id: 'p0', onRender: () => { commits++ } },
      React.createElement(NodeTreeApp, { ctx: {}, sessionId: 's0',
        useSessions: sel => sel({ byId: { s0: { id: 's0', cwd: 'fixture', retainedBy: { mainView: 1 } } } }) }),
    ),
  ))
  await flush(5)

  // 1. 30 streaming characterData mutations -> 0 commits, 0 reflows, 0 elementFromPoint
  commits = 0; bcrCount = 0; efpCount = 0
  const textNode = scroll.lastElementChild.firstChild
  for (let i = 0; i < 30; i++) {
    await act(async () => { textNode.data += ' tok' })
    await flush(1)
  }
  assert.equal(commits, 0, 'streaming characterData must trigger 0 React commits')
  assert.equal(bcrCount, 0, 'streaming characterData must trigger 0 getBoundingClientRect calls')
  assert.equal(efpCount, 0, 'streaming characterData must trigger 0 elementFromPoint calls')

  // 2. 30 empty-canvas mousemove frames -> 0 commits, 0 reflows
  const canvas = mount.querySelector('.nt-canvas')
  commits = 0; bcrCount = 0; efpCount = 0
  for (let i = 0; i < 30; i++) {
    await act(async () => { canvas.dispatchEvent(new w.MouseEvent('mousemove', { bubbles: true, clientX: 520 + i * 2, clientY: 80 })) })
    await flush(1)
  }
  assert.equal(commits, 0, 'empty-canvas mousemove must trigger 0 React commits')
  assert.equal(bcrCount, 0, 'cached canvas rect must avoid getBoundingClientRect on mousemove')

  // 3. 15 wheel zoom frames -> <= 15 commits (no double-commit), 0 mid-zoom elementFromPoint, 0 reflows
  commits = 0; bcrCount = 0; efpCount = 0
  for (let i = 0; i < 15; i++) {
    await act(async () => { canvas.dispatchEvent(new w.WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: i % 2 ? -30 : 30, clientX: 600, clientY: 160 })) })
    await flush(1)
  }
  assert.ok(commits <= 15, `wheel zoom should commit at most 1x/frame, got ${commits}`)
  assert.equal(efpCount, 0, 'wheel zoom must not fire elementFromPoint on every cam frame')
  assert.equal(bcrCount, 0, 'wheel zoom must reuse cached canvas rect')
})
