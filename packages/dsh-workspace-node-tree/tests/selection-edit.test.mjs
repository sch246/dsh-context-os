import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import { JSDOM } from 'jsdom'

const require = createRequire(import.meta.url)

function loadClientModule(ReactMod, win) {
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let exported = null
  const prevLoader = win.__ModuleLoader__
  win.__ModuleLoader__ = {
    load(def) {
      exported = def.factory((id) => {
        if (id === 'react') return ReactMod
        throw new Error(`Unexpected require: ${id}`)
      })
    },
  }
  try {
    vm.runInThisContext(src, { filename: 'client.js' })
  } finally {
    if (prevLoader === undefined) delete win.__ModuleLoader__
    else win.__ModuleLoader__ = prevLoader
  }
  return exported.__testHelpers
}

function setupDomEnv(ReactMod) {
  const dom = new JSDOM(
    '<!doctype html><html><body><div id="chat" data-chat-flow="1" style="height:600px"></div><div id="mount"></div></body></html>',
    { url: 'http://127.0.0.1/', pretendToBeVisual: true },
  )
  const w = dom.window
  const pendingRafs = new Set()
  w.requestAnimationFrame = (cb) => {
    const id = setTimeout(() => {
      pendingRafs.delete(id)
      cb(Date.now())
    }, 0)
    pendingRafs.add(id)
    return id
  }
  w.cancelAnimationFrame = (id) => {
    pendingRafs.delete(id)
    clearTimeout(id)
  }
  w.ResizeObserver = class {
    observe() {}
    disconnect() {}
  }
  w.Element.prototype.scrollIntoView = function () {
    this.__scrolledIntoView = (this.__scrolledIntoView || 0) + 1
  }
  const origBcr = w.Element.prototype.getBoundingClientRect
  w.Element.prototype.getBoundingClientRect = function () {
    if (this.classList?.contains('nt-canvas')) {
      return { left: 0, top: 0, right: 900, bottom: 600, width: 900, height: 600 }
    }
    if (this.id === 'chat') {
      return { left: 0, top: 0, right: 500, bottom: 600, width: 500, height: 600 }
    }
    if (this.hasAttribute?.('data-placement-id')) {
      return { left: 0, top: 100, right: 480, bottom: 200, width: 480, height: 100 }
    }
    return origBcr.call(this)
  }

  const prevGlobals = {}
  const keys = ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'Element', 'Node', 'SVGElement', 'Event', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'MutationObserver', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame']
  for (const k of keys) {
    prevGlobals[k] = Object.getOwnPropertyDescriptor(globalThis, k)
    Object.defineProperty(globalThis, k, { value: w[k], configurable: true, writable: true })
  }
  globalThis.IS_REACT_ACT_ENVIRONMENT = true

  const helpers = loadClientModule(ReactMod, w)
  return {
    dom,
    w,
    helpers,
    cleanup() {
      for (const id of pendingRafs) clearTimeout(id)
      pendingRafs.clear()
      dom.window.close()
      for (const k of keys) {
        if (prevGlobals[k]) Object.defineProperty(globalThis, k, prevGlobals[k])
        else delete globalThis[k]
      }
    },
  }
}

function buildEditableFixture() {
  const ws = '/tmp/selection-edit-ws'
  const mainSid = 's-main'
  const subSid = 's-sub'
  const roSid = 's-readonly'
  const baseTs = 1760000000000

  const mainPlacements = [
    {
      id: 'p_1',
      nodeId: 'n_1',
      parentId: null,
      kind: 'user',
      role: 'user',
      title: 'Step 1 user',
      summary: 'First user prompt',
      tokens: 120,
      effectiveTokens: 120,
      totalTokens: 120,
      pinned: false,
      createdAt: baseTs + 1000,
      turn: 1,
    },
    {
      id: 'p_2',
      nodeId: 'n_2',
      parentId: 'p_1',
      kind: 'assistant',
      role: 'assistant',
      title: 'Step 2 spawn worker',
      summary: 'Invoked subagent worker here',
      tokens: 240,
      effectiveTokens: 240,
      totalTokens: 240,
      pinned: false,
      createdAt: baseTs + 2000,
      turn: 2,
    },
    {
      id: 'p_grp',
      nodeId: 'n_grp',
      parentId: 'p_2',
      kind: 'container',
      containerKind: 'group',
      isGroup: true,
      semanticKind: 'fold-group',
      title: 'Group A',
      memberCount: 2,
      tokens: 180,
      effectiveTokens: 180,
      totalTokens: 180,
      pinned: false,
      createdAt: baseTs + 3000,
      turn: 3,
      containerChildren: [
        {
          key: 'p:p_grp/c:s1',
          nodeId: 'n_c1',
          slotId: 's1',
          position: 0,
          kind: 'tool-call',
          title: 'Child 1',
          effectiveTokens: 80,
          totalTokens: 80,
          createdAt: baseTs + 3100,
        },
        {
          key: 'p:p_grp/c:s2',
          nodeId: 'n_c2',
          slotId: 's2',
          position: 1,
          kind: 'assistant',
          title: 'Child 2',
          effectiveTokens: 100,
          totalTokens: 100,
          createdAt: baseTs + 3200,
        },
      ],
    },
    {
      id: 'p_comp',
      nodeId: 'n_comp',
      parentId: 'p_grp',
      kind: 'container',
      containerKind: 'compression',
      isCompressionGroup: true,
      semanticKind: 'compression',
      title: 'Compressed Segment',
      memberCount: 2,
      frozenCount: 2,
      tokens: 90,
      effectiveTokens: 90,
      totalTokens: 450,
      pinned: false,
      createdAt: baseTs + 4000,
      turn: 4,
      compression: { summaryTitle: 'Summary', summaryPreview: 'Condensed summary text' },
      containerChildren: [
        {
          key: 'p:p_comp/c:sum',
          nodeId: 'n_sum',
          slotId: 'sum',
          position: 0,
          slotRole: 'summary',
          kind: 'summary',
          title: 'Summary',
          effectiveTokens: 90,
          totalTokens: 90,
          createdAt: baseTs + 4010,
        },
        {
          key: 'p:p_comp/c:f1',
          nodeId: 'n_f1',
          slotId: 'f1',
          position: 1,
          slotRole: 'frozen',
          frozen: true,
          kind: 'user',
          title: 'Frozen 1',
          effectiveTokens: 0,
          totalTokens: 180,
          createdAt: baseTs + 4020,
        },
        {
          key: 'p:p_comp/c:f2',
          nodeId: 'n_f2',
          slotId: 'f2',
          position: 2,
          slotRole: 'frozen',
          frozen: true,
          kind: 'assistant',
          title: 'Frozen 2',
          effectiveTokens: 0,
          totalTokens: 180,
          createdAt: baseTs + 4030,
        },
      ],
    },
    {
      id: 'p_5',
      nodeId: 'n_5',
      parentId: 'p_comp',
      kind: 'assistant',
      role: 'assistant',
      title: 'Step 5 final',
      summary: 'Final output',
      tokens: 150,
      effectiveTokens: 150,
      totalTokens: 150,
      pinned: true,
      isCursor: true,
      createdAt: baseTs + 5000,
      turn: 5,
    },
  ]

  const roPlacements = [
    {
      id: 'log_1',
      nodeId: 'log_n1',
      parentId: null,
      kind: 'user',
      role: 'user',
      title: 'Read-only turn 1',
      tokens: 80,
      effectiveTokens: 80,
      totalTokens: 80,
      createdAt: baseTs + 1000,
      turn: 1,
      isCursor: true,
    },
  ]

  const graphResp = {
    ok: true,
    workspace: ws,
    root: { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'selection-edit-ws' },
    stats: { total: 3, mains: 2, children: 1, trees: 2, groups: 1, compressionGroups: 1, forkPoints: 0 },
    edges: [
      { source: 'WORKSPACE_ROOT', target: mainSid, type: 'workspace' },
      { source: mainSid, target: subSid, type: 'spawn' },
      { source: 'WORKSPACE_ROOT', target: roSid, type: 'workspace' },
    ],
    nodes: [
      {
        id: mainSid,
        kind: 'session',
        title: 'Main Session',
        isMain: true,
        parentId: 'WORKSPACE_ROOT',
        createdAt: baseTs,
        createdAtMs: baseTs,
        hasContextTree: true,
        directChildCount: 1,
      },
      {
        id: subSid,
        kind: 'session',
        title: 'Worker Subagent',
        agentName: 'worker-1',
        isMain: false,
        parentId: mainSid,
        parentSession: mainSid,
        edgeType: 'spawn',
        spawnKind: 'spawn',
        createdAt: baseTs + 2100,
        createdAtMs: baseTs + 2100,
        hasContextTree: true,
      },
      {
        id: roSid,
        kind: 'session',
        title: 'Readonly Log Session',
        isMain: true,
        parentId: 'WORKSPACE_ROOT',
        createdAt: baseTs - 1000,
        createdAtMs: baseTs - 1000,
        hasContextTree: true,
      },
    ],
  }

  const trees = {
    [mainSid]: {
      ok: true,
      sessionId: mainSid,
      source: 'context-sqlite',
      revision: 7,
      hasContextTree: true,
      activeCursorPlacementId: 'p_5',
      placements: mainPlacements,
      spawnEvents: [
        {
          childSessionId: subSid,
          childName: 'worker-1',
          placementId: 'p_2',
          turn: 2,
          timeMs: baseTs + 2050,
          description: 'Spawned worker-1 from step 2',
          isFork: false,
        },
      ],
      commEvents: [],
    },
    [subSid]: {
      ok: true,
      sessionId: subSid,
      source: 'context-sqlite',
      revision: 2,
      hasContextTree: true,
      activeCursorPlacementId: 'sp_1',
      placements: [
        {
          id: 'sp_1',
          nodeId: 'sn_1',
          parentId: null,
          kind: 'user',
          role: 'user',
          title: 'Subagent task',
          tokens: 60,
          effectiveTokens: 60,
          totalTokens: 60,
          isCursor: true,
          createdAt: baseTs + 2200,
          turn: 1,
        },
      ],
      spawnEvents: [],
      commEvents: [],
    },
    [roSid]: {
      ok: true,
      sessionId: roSid,
      source: 'session-log',
      revision: 1,
      hasContextTree: true,
      activeCursorPlacementId: 'log_1',
      placements: roPlacements,
      spawnEvents: [],
      commEvents: [],
    },
  }

  return { ws, mainSid, subSid, roSid, graphResp, trees }
}

test('1. Single-click selects without jump/open/toggle; double-click executes jump/open/toggle; Shift & Ctrl/Cmd multi-select + Esc/blank clear', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const openedSessions = []
  const jumpEvents = []

  const onJump = (ev) => jumpEvents.push(ev.detail)
  env.w.addEventListener('dsh-context-os:jump', onJump)

  let root = null
  try {
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(fixture.graphResp), json: async () => fixture.graphResp }
    }

    // Mount real chat blocks for p_1 and p_grp so in-viewport toggle/jump can be verified
    const chat = env.w.document.getElementById('chat')
    for (const pid of ['p_1', 'p_2', 'p_grp', 'p_comp', 'p_5']) {
      const el = env.w.document.createElement('div')
      el.setAttribute('data-placement-id', pid)
      el.setAttribute('data-context-block', `p:${pid}`)
      chat.appendChild(el)
    }

    const mount = env.w.document.getElementById('mount')
    root = ReactDOMClientMod.createRoot(mount)
    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        ctx: { uiWorkspace: { openSession: (sid) => openedSessions.push(sid) } },
        sessionId: fixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [fixture.mainSid]: { id: fixture.mainSid, cwd: fixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // A. Single-click message atom p_1 -> selects without jumping chat
    const p1El = mount.querySelector('[data-node-id="ctx::s-main::p_1"]')
    const chatP1 = chat.querySelector('[data-placement-id="p_1"]')
    assert.ok(p1El, 'p_1 atom must render')
    await ReactMod.act(async () => {
      p1El.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(chatP1.__scrolledIntoView || 0, 0, 'single-click on message atom must NOT jump chat')
    assert.equal(jumpEvents.length, 0, 'single-click on message atom must NOT dispatch jump event')
    assert.ok(mount.querySelector('[data-selection-frame="1"][data-selected-node-id="ctx::s-main::p_1"]'), 'single-click must highlight selected atom')
    assert.ok(mount.querySelector('[data-nt-selection-bar="context"]'), 'selection action bar must appear')

    // B. Double-click message atom p_1 -> jumps chat
    await ReactMod.act(async () => {
      p1El.dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.ok((chatP1.__scrolledIntoView || 0) > 0, 'double-click on message atom must jump chat')

    // C. Single-click fold group p_grp -> selects without expanding; double-click -> expands into gold spine
    const grpEl = mount.querySelector('[data-node-id="ctx::s-main::p_grp"]')
    assert.ok(grpEl, 'p_grp atom must render')
    await ReactMod.act(async () => {
      grpEl.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-group-spine-hit="ctx::s-main::p_grp"]'), null, 'single-click on fold group must NOT expand')
    assert.ok(mount.querySelector('[data-nt-action="ungroup"]'), 'ordinary group selection must offer 解散组')

    await ReactMod.act(async () => {
      grpEl.dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.ok(mount.querySelector('[data-group-spine-hit="ctx::s-main::p_grp"]'), 'double-click on fold group must expand into gold spine')

    // D. Shift+click range multi-select across expanded group & compression group (p_1 -> p_5)
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
      mount.querySelector('[data-node-id="ctx::s-main::p_5"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, shiftKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-nt-selection-bar="context"]')?.getAttribute('data-nt-selected-count'), '5', 'Shift+click across expanded group & compression group must select all 5 top-level placements')
    assert.ok(mount.querySelector('[data-nt-action="group"]'), 'multi-selecting top-level placements must offer 编为组')

    // E. Ctrl+click removes p_5 from selection -> 4 selected
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_5"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, ctrlKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-nt-selection-bar="context"]')?.getAttribute('data-nt-selected-count'), '4', 'Ctrl+click must toggle item out of multi-selection')

    // F. Escape clears selection
    await ReactMod.act(async () => {
      env.w.dispatchEvent(new env.w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-nt-selection-bar]'), null, 'Escape must clear selection')

    // G. Session capsule single-click selects WITHOUT calling openSession; double-click calls openSession
    const roCapsule = mount.querySelector('[data-session-id="s-readonly"]')
    assert.ok(roCapsule, 'readonly session capsule must render')
    await ReactMod.act(async () => {
      roCapsule.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(openedSessions.length, 0, 'single-click on session capsule must NOT open/switch session')
    assert.ok(mount.querySelector('[data-nt-selection-bar="session"]'), 'session selection bar must appear')

    // Blank canvas click clears selection
    const canvasEl = mount.querySelector('.nt-canvas')
    await ReactMod.act(async () => {
      canvasEl.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 500, clientY: 500 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mouseup', { bubbles: true, button: 0, clientX: 500, clientY: 500 }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-nt-selection-bar]'), null, 'blank canvas click must clear selection')

    // Double-click session capsule opens session
    await ReactMod.act(async () => {
      roCapsule.dispatchEvent(new env.w.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.deepEqual(openedSessions, [fixture.roSid], 'double-click on session capsule must open session')
  } finally {
    env.w.removeEventListener('dsh-context-os:jump', onJump)
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('2. Selecting subagent locks lineage overlay after mouseleave; clicking anchor or "跳至派生点" jumps to parent step', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const openedSessions = []

  let root = null
  try {
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(fixture.graphResp), json: async () => fixture.graphResp }
    }

    const chat = env.w.document.getElementById('chat')
    const chatP2 = env.w.document.createElement('div')
    chatP2.setAttribute('data-placement-id', 'p_2')
    chatP2.setAttribute('data-context-block', 'p:p_2')
    chat.appendChild(chatP2)

    const mount = env.w.document.getElementById('mount')
    root = ReactDOMClientMod.createRoot(mount)
    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(env.helpers.NodeTreeApp, {
        ctx: { uiWorkspace: { openSession: (sid) => openedSessions.push(sid) } },
        sessionId: fixture.mainSid,
        useSessions: (sel) => sel({
          byId: { [fixture.mainSid]: { id: fixture.mainSid, cwd: fixture.ws, retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 80))
    })

    // Single-click subagent capsule -> locks lineage overlay AND does NOT open subagent
    const subCapsule = mount.querySelector('[data-session-id="s-sub"]')
    assert.ok(subCapsule, 'subagent capsule must render')
    await ReactMod.act(async () => {
      subCapsule.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      subCapsule.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 40))
      // Move mouse away and wait past the 180ms hover grace period
      subCapsule.dispatchEvent(new env.w.MouseEvent('mouseout', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 240))
    })

    assert.equal(openedSessions.length, 0, 'selecting subagent must not switch active session')
    const overlay = mount.querySelector('.dsh-nt-lineage-overlay[data-nt-lineage-overlay="s-sub"]')
    assert.ok(overlay, 'lineage overlay must stay visible after mouse leaves selected subagent')
    assert.equal(overlay.getAttribute('data-lineage-locked'), '1', 'lineage overlay must be marked locked')

    // Interactive anchor dot on parent rail must exist, show preview bubble on hover, and jump on click
    const anchorBtn = mount.querySelector('[data-lineage-anchor="spawn"]')
    assert.ok(anchorBtn, 'clickable spawn anchor dot must render on parent rail')
    assert.equal(anchorBtn.getAttribute('data-lineage-target-placement'), 'p_2')

    await ReactMod.act(async () => {
      anchorBtn.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const bubble = mount.querySelector('[data-anchor-bubble="1"]')
    assert.ok(bubble && bubble.textContent.includes('Step 2 spawn worker'), 'hovering anchor dot must show step preview bubble')

    await ReactMod.act(async () => {
      anchorBtn.click()
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.ok((chatP2.__scrolledIntoView || 0) > 0, 'clicking parent anchor dot must jump to p_2 in chat')

    // Action bar "跳至派生点" button must also work
    const jumpLineageBtn = mount.querySelector('[data-nt-action="jump-lineage"]')
    assert.ok(jumpLineageBtn && jumpLineageBtn.textContent.includes('T2'), 'session bar must offer 跳至派生点 with turn badge')
    const beforeScroll = chatP2.__scrolledIntoView
    await ReactMod.act(async () => {
      jumpLineageBtn.click()
      await new Promise((r) => setTimeout(r, 60))
    })
    assert.ok(chatP2.__scrolledIntoView > beforeScroll, 'clicking 跳至派生点 must jump to parent step')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('3. ContextOS edit bar calls real /api/context-os.op, plan-remove preview, undo, and protects read-only sessions', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const apiCalls = []
  const changedEvents = []

  const onChanged = (ev) => changedEvents.push(ev.detail)
  env.w.addEventListener('dsh-context-os:changed', onChanged)

  let root = null
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.includes('/api/context-os.plan-remove')) {
        const body = JSON.parse(init.body || '{}')
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            plan: {
              baseRevision: 7,
              placementIds: body.placementIds,
              removablePlacementIds: ['p_1'],
              skippedPinnedPlacementIds: ['p_5'],
              crossesBranchPoint: false,
              branchPointPlacementIds: [],
              affectedExternalBranches: 0,
            },
          }),
        }
      }
      if (u.includes('/api/context-os.op') || u.includes('/api/context-os.undo')) {
        const body = JSON.parse(init.body || '{}')
        apiCalls.push({ url: u, body })
        return { ok: true, status: 200, json: async () => ({ ok: true, state: { revision: 8 } }) }
      }
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
      }
      return { ok: true, status: 200, text: async () => JSON.stringify(fixture.graphResp), json: async () => fixture.graphResp }
    }

    const chat = env.w.document.getElementById('chat')
    for (const pid of ['p_1', 'p_2', 'p_grp', 'p_comp', 'p_5']) {
      const el = env.w.document.createElement('div')
      el.setAttribute('data-placement-id', pid)
      el.setAttribute('data-context-block', `p:${pid}`)
      chat.appendChild(el)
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

    // A. Select compression group p_comp -> shows 查看原文, 解压保留组, 解压并解散, 钉住, 删除
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_comp"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.ok(mount.querySelector('[data-nt-action="view-original"]'), 'compression group must offer 查看原文')
    assert.ok(mount.querySelector('[data-nt-action="decompress-keep"]'), 'compression group must offer 解压保留组')
    assert.ok(mount.querySelector('[data-nt-action="decompress-dissolve"]'), 'compression group must offer 解压并解散')

    // 查看原文 toggles read-only view expansion without issuing ANY HTTP write
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="view-original"]').click()
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(apiCalls.length, 0, '查看原文 must NOT emit any write API call')
    // Wait for any scheduled toggle-reconcile micro-check before unmount
    await ReactMod.act(async () => {
      await new Promise((r) => setTimeout(r, 500))
    })

    // 解压保留组 calls group.decompress { dissolve: false }
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="decompress-keep"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[0].url, '/api/context-os.op')
    assert.deepEqual(apiCalls[0].body.op, { type: 'group.decompress', placementId: 'p_comp', dissolve: false })
    assert.ok(changedEvents.some((e) => e.sessionId === fixture.mainSid), 'write op must dispatch dsh-context-os:changed')

    // Toast undo button calls /api/context-os.undo
    const undoBtn = mount.querySelector('[data-nt-action="undo"]')
    assert.ok(undoBtn, 'write op must show toast with 撤销 button')
    await ReactMod.act(async () => {
      undoBtn.click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[1].url, '/api/context-os.undo')
    assert.equal(apiCalls[1].body.sessionId, fixture.mainSid)

    // B. Multi-select p_1 + p_2 -> 编为组 calls group.create
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
      mount.querySelector('[data-node-id="ctx::s-main::p_2"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, shiftKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="group"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.deepEqual(apiCalls[2].body.op, { type: 'group.create', placementIds: ['p_1', 'p_2'], title: '分组' })

    // C. Select p_1 -> 钉住 calls node.setPinned; 删除 calls plan-remove first, shows preview, then placement.removeRange on confirm
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="toggle-pin"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.deepEqual(apiCalls[3].body.op, { type: 'node.setPinned', nodeId: 'n_1', pinned: true })

    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="delete"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[4].url, '/api/context-os.plan-remove')
    assert.deepEqual(apiCalls[4].body.placementIds, ['p_1'])
    const confirmBox = mount.querySelector('[data-nt-delete-confirm="1"]')
    assert.ok(confirmBox && confirmBox.textContent.includes('将移除 1 项') && confirmBox.textContent.includes('跳过 1 个钉住项'), 'delete preview must display plan-remove summary before deleting')
    assert.equal(apiCalls.length, 5, 'clicking delete must NOT mutate before user confirms preview')

    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="confirm-delete"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[5].url, '/api/context-os.op')
    assert.equal(apiCalls[5].body.op.type, 'placement.removeRange')
    assert.deepEqual(apiCalls[5].body.op.placementIds, ['p_1'])

    // D. Read-only session (session-log): expand its rail, select log_1 -> shows 只读 badge and ZERO write buttons
    const roExpandBtn = mount.querySelector('[data-session-id="s-readonly"] .nt-sess-mini-btn:last-of-type')
    assert.ok(roExpandBtn, 'readonly session context expand button must render')
    await ReactMod.act(async () => {
      roExpandBtn.click()
      await new Promise((r) => setTimeout(r, 60))
    })
    const roAtom = mount.querySelector('[data-node-id="ctx::s-readonly::log_1"]')
    assert.ok(roAtom, 'readonly session placement must render')
    const writesBeforeRo = apiCalls.length
    await ReactMod.act(async () => {
      roAtom.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.ok(mount.querySelector('[data-nt-readonly-badge="1"]'), 'readonly session selection must show 只读 badge')
    assert.ok(mount.querySelector('[data-nt-action="jump-selected"]'), 'readonly session must keep 跳转定位')
    assert.equal(mount.querySelector('[data-nt-action="delete"]'), null, 'readonly session must NOT show delete button')
    assert.equal(mount.querySelector('[data-nt-action="toggle-pin"]'), null, 'readonly session must NOT show pin button')
    assert.equal(mount.querySelector('[data-nt-action="group"]'), null, 'readonly session must NOT show group button')
    assert.equal(apiCalls.length, writesBeforeRo, 'readonly session selection must never send write requests')
  } finally {
    env.w.removeEventListener('dsh-context-os:changed', onChanged)
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})
