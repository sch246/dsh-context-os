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
  const keys = ['window', 'document', 'navigator', 'localStorage', 'HTMLElement', 'HTMLInputElement', 'HTMLTextAreaElement', 'Element', 'Node', 'SVGElement', 'Event', 'InputEvent', 'MouseEvent', 'KeyboardEvent', 'CustomEvent', 'MutationObserver', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame']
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
  const env = setupDomEnv(ReactMod)
  const ReactDOMClientMod = require('react-dom/client')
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

test('4. Crisp zoom (.nt-scene has no permanent will-change; toggles .is-interacting on wheel/pan and clears after 140ms)', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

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

    const canvasEl = mount.querySelector('.nt-canvas')
    const sceneEl = mount.querySelector('.nt-scene')
    assert.ok(canvasEl && sceneEl, 'canvas and scene must render')
    assert.equal(sceneEl.classList.contains('is-interacting'), false, 'scene starts without is-interacting')

    await ReactMod.act(async () => {
      const wheelEv = new env.w.Event('wheel', { bubbles: true, cancelable: true })
      wheelEv.deltaY = -120
      wheelEv.clientX = 300
      wheelEv.clientY = 200
      canvasEl.dispatchEvent(wheelEv)
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(sceneEl.classList.contains('is-interacting'), true, 'wheel zoom must add is-interacting class directly on .nt-scene')

    await ReactMod.act(async () => {
      await new Promise((r) => setTimeout(r, 180))
    })
    assert.equal(sceneEl.classList.contains('is-interacting'), false, 'is-interacting must be removed after 140ms idle so browser re-rasterizes sharply')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('5. dom-live merge blocks historical turns (turn <= maxKnownTurn) & empty 0-item fold shells; timestamps guard <=0 / pre-2000', () => {
  const ReactMod = require('react')
  const env = setupDomEnv(ReactMod)
  try {
    const { fmtTime, fmtTimeSec, mergeDomLiveTailPlacements, isEmptyLiveStatusShell } = env.helpers

    // Timestamp guards against 0 / synthetic small integers (never 01-01 08:00:00)
    assert.equal(fmtTimeSec(0), null)
    assert.equal(fmtTimeSec(-5), null)
    assert.equal(fmtTimeSec(1), null)
    assert.equal(fmtTimeSec(12), null)
    assert.equal(fmtTime(0), '—')
    assert.equal(fmtTime(1), '—')
    assert.ok(fmtTimeSec(1760000000000), 'valid epoch ms formats cleanly')

    // Empty fold shell & pure ACP status-duration text detection
    const badShell = {
      id: 'dom_grp_t106',
      turn: 106,
      kind: 'container',
      containerKind: 'auto-group',
      isGroup: true,
      memberCount: 0,
      containerChildren: [],
      title: 'Turn 106 · 已完成 已完成，用时 1 秒',
      summary: '已完成 已完成，用时 1 秒',
      createdAt: 0,
    }
    assert.equal(isEmptyLiveStatusShell(badShell), true)

    const existing = {
      sessionId: 's-1',
      source: 'context-sqlite',
      placements: [
        { id: 'p_120', turn: 120, kind: 'user', title: 'T120' },
        { id: 'p_122', turn: 122, kind: 'assistant', title: 'T122', isCursor: true },
      ],
      activeCursorPlacementId: 'p_122',
    }

    // Historical turn 106 (even if non-empty!) and empty status shell must NEVER be appended after T122
    const mergedBlocked = mergeDomLiveTailPlacements(existing, [
      badShell,
      { id: 'dom_t106_old', turn: 106, kind: 'assistant', title: 'Old turn 106 reply', summary: 'Old content' },
      { id: 'dom_t122_dup', turn: 122, kind: 'assistant', title: 'Duplicate T122', summary: 'Same turn' },
    ], 's-1')
    assert.equal(mergedBlocked.placements.length, 2, 'historical turns and empty shells must NOT append to tail')
    assert.equal(mergedBlocked.placements[1].id, 'p_122')

    // Genuinely newer live turn (> maxKnownTurn) with real content SHOULD still append
    const mergedNew = mergeDomLiveTailPlacements(existing, [
      badShell,
      { id: 'dom_t123_user', turn: 123, kind: 'user', title: 'Turn 123 · 新问题', summary: '新的用户提问' },
    ], 's-1')
    assert.equal(mergedNew.placements.length, 3, 'real turn > maxKnownTurn must append cleanly')
    assert.equal(mergedNew.placements[2].turn, 123)
  } finally {
    env.cleanup()
  }
})

test('6. Height extension bars have pointerEvents=none, hit rects stay on base band only, and dragging over height bars pans background (LR & TB)', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

  // Force token height mode on so every atom has a visible extension bar above base band
  env.w.localStorage.setItem(env.helpers.TOKEN_HEIGHT_STORAGE_KEY, JSON.stringify({ mode: 'token', scale: 'sqrt' }))

  // Also test pure layout virtualWindows rail hitboxes for LR and TB with many items (windowed rail)
  const manyPlacements = Array.from({ length: 120 }, (_, idx) => ({
    id: `mp_${idx}`,
    nodeId: `mn_${idx}`,
    parentId: idx > 0 ? `mp_${idx - 1}` : null,
    kind: idx % 2 === 0 ? 'user' : 'assistant',
    role: idx % 2 === 0 ? 'user' : 'assistant',
    title: `Step ${idx}`,
    tokens: 50 + idx * 120,
    effectiveTokens: 50 + idx * 120,
    totalTokens: 50 + idx * 120,
    createdAt: 1760000000000 + idx * 1000,
    turn: idx + 1,
    isCursor: idx === 119,
  }))
  const windowedGraph = {
    root: { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws' },
    nodes: [{ id: 's-win', kind: 'session', title: 'Win', isMain: true, parentId: 'WORKSPACE_ROOT', hasContextTree: true }],
    edges: [{ source: 'WORKSPACE_ROOT', target: 's-win', type: 'workspace' }],
  }
  const windowedTrees = {
    's-win': { sessionId: 's-win', source: 'context-sqlite', placements: manyPlacements, activeCursorPlacementId: 'mp_119' },
  }
  const lrLayout = env.helpers.computeTidyTreeLayout(windowedGraph, windowedTrees, {}, {
    direction: 'lr',
    tokenHeight: { mode: 'token', scale: 'sqrt' },
  })
  const lrRailWin = lrLayout.virtualWindows.find((w) => w.kind === 'rail')
  const lrTallAtom = lrLayout.nodes.find((n) => n.kind === 'context' && (n.valSpan || 0) > 12)
  assert.ok(lrRailWin && lrTallAtom, 'LR windowed rail and tall atom must exist')
  const lrHeightBarTopY = lrTallAtom.y - lrTallAtom.h / 2
  const lrBaseTopY = lrHeightBarTopY + lrTallAtom.valSpan
  assert.ok(lrRailWin.minY >= lrBaseTopY - 3, `LR rail hitbox minY (${lrRailWin.minY}) must stay near base band (${lrBaseTopY}), NOT cover height bar top (${lrHeightBarTopY})`)

  const tbLayout = env.helpers.computeTidyTreeLayout(windowedGraph, windowedTrees, {}, {
    direction: 'tb',
    tokenHeight: { mode: 'token', scale: 'sqrt' },
  })
  const tbRailWin = tbLayout.virtualWindows.find((w) => w.kind === 'rail')
  const tbTallAtom = tbLayout.nodes.find((n) => n.kind === 'context' && (n.valSpan || 0) > 12)
  assert.ok(tbRailWin && tbTallAtom, 'TB windowed rail and tall atom must exist')
  const tbBaseRightX = (tbTallAtom.x - tbTallAtom.w / 2) + tbTallAtom.baseSpan
  const tbHeightBarRightX = tbTallAtom.x + tbTallAtom.w / 2
  assert.ok(tbRailWin.maxX <= tbBaseRightX + 3, `TB rail hitbox maxX (${tbRailWin.maxX}) must stay near base band (${tbBaseRightX}), NOT cover height bar right (${tbHeightBarRightX})`)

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

    const heightBars = mount.querySelectorAll('[data-atom-height-bar="1"]')
    assert.ok(heightBars.length > 0, 'token height extension bars must render')
    for (const bar of heightBars) {
      assert.equal(bar.getAttribute('pointer-events'), 'none', 'height extension bar must have pointer-events="none"')
    }

    const p2El = mount.querySelector('[data-node-id="ctx::s-main::p_2"]')
    const hitRect = p2El?.querySelector('[data-atom-hit-base="1"]')
    const baseRect = p2El?.querySelector('[data-atom-part="base"]')
    assert.ok(hitRect && baseRect, 'base hit rect and base rect must render')
    const hitY = Number(hitRect.getAttribute('y'))
    const baseY = Number(baseRect.getAttribute('y'))
    assert.ok(hitY >= baseY - 2, `hit rect y (${hitY}) must align to base band (${baseY}) and not cover height bar above`)

    // Dragging on canvas background / above-rail height zone pans camera
    const canvasEl = mount.querySelector('.nt-canvas')
    const sceneEl = mount.querySelector('.nt-scene')
    const beforeTransform = sceneEl.style.transform
    await ReactMod.act(async () => {
      canvasEl.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 200, clientY: 60 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mousemove', { bubbles: true, clientX: 260, clientY: 90 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mouseup', { bubbles: true, clientX: 260, clientY: 90 }))
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.notEqual(sceneEl.style.transform, beforeTransform, 'dragging outside base band must pan background canvas')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('7. Pinned nodes render visible data-pinned-marker="1" on canvas and show "已钉住" in hover tooltip', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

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

    // p_5 is pinned: true; p_1 is pinned: false
    const p5El = mount.querySelector('[data-node-id="ctx::s-main::p_5"]')
    const p1El = mount.querySelector('[data-node-id="ctx::s-main::p_1"]')
    assert.ok(p5El && p1El, 'p_5 and p_1 atoms must render')
    assert.ok(p5El.querySelector('[data-pinned-marker="1"]'), 'pinned leaf atom p_5 must render data-pinned-marker="1"')
    assert.equal(p1El.querySelector('[data-pinned-marker="1"]'), null, 'unpinned atom p_1 must NOT render pinned marker')

    // Hover p_5 -> tooltip must indicate 已钉住
    await ReactMod.act(async () => {
      p5El.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 30))
    })
    const tip = mount.querySelector('.nt-tooltip')
    assert.ok(tip && tip.textContent.includes('已钉住'), 'hover tooltip on pinned atom must clearly show 已钉住')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('8. Smart merged contiguous selection envelopes: contiguous multi-select draws 1 unified frame; disjoint draws N frames (LR & TB)', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

  // Pure function check for both LR and TB directions
  for (const dir of ['lr', 'tb']) {
    const lay = env.helpers.computeTidyTreeLayout(fixture.graphResp, fixture.trees, {}, { direction: dir })
    const resolveBox = (id) => {
      const n = lay.byId.get(id)
      if (!n) return null
      return { id: n.id, left: n.x - n.w / 2, top: n.y - n.h / 2, w: n.w, h: n.h }
    }
    const merged3 = env.helpers.computeMergedSelectionEnvelopes(
      ['ctx::s-main::p_1', 'ctx::s-main::p_2', 'ctx::s-main::p_grp'],
      lay,
      resolveBox,
      dir,
      1,
    )
    assert.equal(merged3.length, 1, `${dir}: 3 contiguous items must merge into 1 frame`)
    assert.equal(merged3[0].count, 3, `${dir}: merged frame count must be 3`)

    const disjoint = env.helpers.computeMergedSelectionEnvelopes(
      ['ctx::s-main::p_1', 'ctx::s-main::p_2', 'ctx::s-main::p_5'],
      lay,
      resolveBox,
      dir,
      1,
    )
    assert.equal(disjoint.length, 2, `${dir}: 2 disjoint runs (p_1..p_2 and p_5) must produce 2 frames`)
    assert.deepEqual(disjoint.map((d) => d.count), [2, 1])
  }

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

    // Shift-select contiguous p_1..p_comp (4 contiguous nodes) -> MUST draw only 1 merged outer frame!
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
      mount.querySelector('[data-node-id="ctx::s-main::p_comp"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, shiftKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const mergedFrames = mount.querySelectorAll('[data-selection-frame="1"]')
    assert.equal(mergedFrames.length, 1, '4 contiguous selected atoms must render ONE merged outer frame')
    assert.equal(mergedFrames[0].getAttribute('data-selection-run-count'), '4')

    // Ctrl-click p_2 to punch a hole -> splits into 2 disjoint runs (p_1 and p_grp..p_comp)
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_2"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, ctrlKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const splitFrames = [...mount.querySelectorAll('[data-selection-frame="1"]')]
    assert.equal(splitFrames.length, 2, 'punching a hole in selection must split into 2 independent frames')
    assert.deepEqual(splitFrames.map((f) => f.getAttribute('data-selection-run-count')), ['1', '2'])
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('9. Right-drag selects contiguous range along rail & suppresses contextmenu; stationary right-click does neither', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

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

    const canvasEl = mount.querySelector('.nt-canvas')
    const sceneEl = mount.querySelector('.nt-scene')
    const p1El = mount.querySelector('[data-node-id="ctx::s-main::p_1"]')
    const pCompEl = mount.querySelector('[data-node-id="ctx::s-main::p_comp"]')
    assert.ok(canvasEl && sceneEl && p1El && pCompEl)

    // Compute exact screen coordinates from current camera transform + SVG rects
    const m = /translate(?:3d)?\(([-\d.]+)px,\s*([-\d.]+)px(?:,\s*[-\d.]+(?:px)?)?\)\s*scale\(([-\d.]+)\)/.exec(sceneEl.style.transform || '')
    const camX = m ? Number(m[1]) : 0
    const camY = m ? Number(m[2]) : 0
    const zoom = m ? Number(m[3]) : 1
    const base1 = p1El.querySelector('[data-atom-part="base"]')
    const base4 = pCompEl.querySelector('[data-atom-part="base"]')
    const x1 = (Number(base1.getAttribute('x')) + Number(base1.getAttribute('width')) / 2) * zoom + camX
    const y1 = (Number(base1.getAttribute('y')) + Number(base1.getAttribute('height')) / 2) * zoom + camY
    const x4 = (Number(base4.getAttribute('x')) + Number(base4.getAttribute('width')) / 2) * zoom + camX
    const y4 = (Number(base4.getAttribute('y')) + Number(base4.getAttribute('height')) / 2) * zoom + camY

    // A. Stationary right-click (< 6px movement): must NOT select and must NOT suppress contextmenu
    let ctxEvent1 = null
    await ReactMod.act(async () => {
      p1El.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true, button: 2, clientX: x1, clientY: y1 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mousemove', { bubbles: true, button: 2, clientX: x1 + 2, clientY: y1 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mouseup', { bubbles: true, button: 2, clientX: x1 + 2, clientY: y1 }))
      ctxEvent1 = new env.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x1 + 2, clientY: y1 })
      canvasEl.dispatchEvent(ctxEvent1)
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(ctxEvent1.defaultPrevented, false, 'stationary right-click must NOT suppress contextmenu')
    assert.equal(mount.querySelector('[data-nt-selection-bar]'), null, 'stationary right-click must NOT change selection')

    // B. Right-drag from p_1 to p_comp (>= 6px): selects contiguous range [p_1..p_comp] with 1 merged frame & suppresses contextmenu
    let ctxEvent2 = null
    await ReactMod.act(async () => {
      p1El.dispatchEvent(new env.w.MouseEvent('mousedown', { bubbles: true, button: 2, clientX: x1, clientY: y1 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mousemove', { bubbles: true, button: 2, clientX: x4, clientY: y4 }))
      env.w.dispatchEvent(new env.w.MouseEvent('mouseup', { bubbles: true, button: 2, clientX: x4, clientY: y4 }))
      ctxEvent2 = new env.w.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x4, clientY: y4 })
      canvasEl.dispatchEvent(ctxEvent2)
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(ctxEvent2.defaultPrevented, true, 'right-drag release must suppress default contextmenu')
    assert.equal(mount.querySelector('[data-nt-selection-bar="context"]')?.getAttribute('data-nt-selected-count'), '4')
    const frames = mount.querySelectorAll('[data-selection-frame="1"]')
    assert.equal(frames.length, 1, 'right-dragged contiguous range must render 1 merged frame')
    assert.equal(frames[0].getAttribute('data-selection-run-count'), '4')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('10. Upper wings (before/after insert, paste, select-all, hover-revealed delete-all) + main bar (no standalone branch button, zero backdrop-filter)', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const apiCalls = []

  let root = null
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      const body = init.body ? JSON.parse(init.body) : {}
      if (u.includes('/api/context-os.serialize')) {
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            blocks: [{ kind: 'assistant', title: 'Step 2 spawn worker', text: 'Copied body', pinned: true }],
          }),
        }
      }
      if (u.includes('/api/context-os.plan-remove')) {
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            plan: {
              baseRevision: 7,
              placementIds: body.placementIds,
              removablePlacementIds: body.placementIds,
              skippedPinnedPlacementIds: [],
              crossesBranchPoint: false,
              affectedExternalBranches: 0,
            },
          }),
        }
      }
      if (u.includes('/api/context-os.op') || u.includes('/api/context-os.undo') || u.includes('/api/context-os.redo')) {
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

    // Select middle node p_grp (before: p_1, p_2; after: p_comp, p_5)
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_grp"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })

    // Main bar must NEVER contain any standalone "分叉" button
    const mainBar = mount.querySelector('[data-nt-selection-bar="context"]')
    assert.ok(mainBar, 'main edit bar must render')
    assert.equal(mainBar.textContent.includes('分叉'), false, 'main edit bar must NOT have a standalone branch button')
    assert.ok(mainBar.querySelector('[data-nt-action="compress"]'), 'ordinary group must offer 压缩')
    assert.ok(mainBar.querySelector('[data-nt-action="ungroup"]'), 'ordinary group must offer 解散组')
    assert.ok(mainBar.querySelector('[data-nt-action="copy"]'), 'main bar must offer 复制')
    assert.ok(mainBar.querySelector('[data-nt-action="delete"]'), 'main bar must offer 删除')

    // Upper wings must render left (前插, 选前) and right (选后, 后插)
    const leftWing = mount.querySelector('[data-nt-wing="left"]')
    const rightWing = mount.querySelector('[data-nt-wing="right"]')
    assert.ok(leftWing && rightWing, 'left and right wings must render above main edit bar')
    assert.ok(leftWing.querySelector('[data-nt-action="insert-before"]'))
    assert.ok(leftWing.querySelector('[data-nt-action="select-before"]'))
    assert.ok(rightWing.querySelector('[data-nt-action="insert-after"]'))
    assert.ok(rightWing.querySelector('[data-nt-action="select-after"]'))

    // Delete-before / delete-after are hidden until hovering the side button group
    assert.equal(mount.querySelector('[data-nt-action="delete-before"]'), null)
    assert.equal(mount.querySelector('[data-nt-action="delete-after"]'), null)

    // Hover left side group -> reveals 删前全部 -> click triggers plan-remove for [p_1, p_2]
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-side-group="before"]').dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
    })
    const delBeforeBtn = mount.querySelector('[data-nt-action="delete-before"]')
    assert.ok(delBeforeBtn, 'hovering 选前 group must reveal 删前全部')
    await ReactMod.act(async () => {
      delBeforeBtn.click()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(apiCalls[0].url, '/api/context-os.plan-remove')
    assert.deepEqual(apiCalls[0].body.placementIds, ['p_1', 'p_2'])
    assert.ok(mount.querySelector('[data-nt-delete-confirm="1"]'), '删前全部 must require plan-remove preview confirmation')
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="cancel-delete"]').click()
      await new Promise((r) => setTimeout(r, 15))
    })

    // Copy -> calls /api/context-os.serialize -> reveals 前贴 & 后贴 on wings -> click 后贴 sends placement.paste
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="copy"]').click()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(apiCalls[1].url, '/api/context-os.serialize')
    assert.deepEqual(apiCalls[1].body.nodeIds, ['n_grp'])
    assert.ok(mount.querySelector('[data-nt-action="paste-before"]'), 'clipboard populated must reveal 前贴')
    assert.ok(mount.querySelector('[data-nt-action="paste-after"]'), 'clipboard populated must reveal 后贴')

    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="paste-after"]').click()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(apiCalls[2].url, '/api/context-os.op')
    assert.equal(apiCalls[2].body.op.type, 'placement.paste')
    assert.equal(apiCalls[2].body.op.afterPlacementId, 'p_grp')
    assert.equal(apiCalls[2].body.op.blocks[0].pinned, true, 'pasted block preserves original pinned state')

    // Undo then Redo buttons work via /api/context-os.undo & /api/context-os.redo
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="undo"]').click()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(apiCalls[3].url, '/api/context-os.undo')
    const redoBtn = mount.querySelector('[data-nt-action="redo"]')
    assert.ok(redoBtn, 'after undo, toast must offer 重做')
    await ReactMod.act(async () => {
      redoBtn.click()
      await new Promise((r) => setTimeout(r, 25))
    })
    assert.equal(apiCalls[4].url, '/api/context-os.redo')

    // Select-before selects [p_1, p_2]; select-after from p_2 selects [p_grp, p_comp, p_5]
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="select-before"]').click()
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mount.querySelector('[data-nt-selection-bar="context"]')?.getAttribute('data-nt-selected-count'), '2')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('11. Draft editor (edit body/summary, insert before/after) commits save & branch via real ContextOS ops; compress draft runs preview/summarize/compress', async () => {
  const ReactMod = require('react')
  const env = setupDomEnv(ReactMod)
  const ReactDOMClientMod = require('react-dom/client')
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const apiCalls = []

  let root = null
  try {
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      const body = init.body ? JSON.parse(init.body) : {}
      if (u.includes('/api/context-os.node')) {
        const nid = new URL(u, 'http://127.0.0.1').searchParams.get('nodeId')
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            node: { id: nid, title: nid === 'n_sum' ? 'Summary Title' : 'Step 2 Title' },
            body: { text: nid === 'n_sum' ? 'Original summary body' : 'Original full body for p_2' },
          }),
        }
      }
      if (u.includes('/api/context-os.compress-preview')) {
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            revision: 7,
            frozenCount: 2,
            retainedCount: 0,
            warnings: [],
            branchImpact: { kind: 'none', affectedBranchCount: 0 },
          }),
        }
      }
      if (u.includes('/api/context-os.summarize')) {
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            suggestedTitle: 'AI 摘要标题',
            summaryText: 'AI 生成的摘要正文',
          }),
        }
      }
      if (u.includes('/api/context-os.op') || u.includes('/api/context-os.run')) {
        apiCalls.push({ url: u, body })
        return {
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            state: { revision: 8, activeCursor: { kind: 'placement', placementId: 'p_new' } },
          }),
        }
      }
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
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

    // A. Edit body on middle node p_2 -> loads full text -> offers 仅保存 & 保存并分叉 -> click 保存并分叉 submits placement.editAction { mode: 'branch' }
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_2"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-body"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    const editBox = mount.querySelector('[data-nt-draft-editor="edit-body"]')
    assert.ok(editBox, 'edit-body draft popover must open')
    const ta = editBox.querySelector('[data-nt-draft-textarea="1"]')
    assert.equal(ta.value, 'Original full body for p_2', 'edit draft must load full text from /api/context-os.node')
    assert.ok(editBox.querySelector('[data-nt-draft-action="save"]'), 'draft must offer 仅保存')
    assert.ok(editBox.querySelector('[data-nt-draft-action="branch"]'), 'middle-node edit draft must offer 保存并分叉')

    await ReactMod.act(async () => {
      const setter = Object.getOwnPropertyDescriptor(env.w.HTMLTextAreaElement.prototype, 'value').set
      setter.call(ta, 'Updated body on new branch')
      ta.dispatchEvent(new env.w.Event('input', { bubbles: true }))
      ta.dispatchEvent(new env.w.Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
    })
    await ReactMod.act(async () => {
      editBox.querySelector('[data-nt-draft-action="branch"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[0].url, '/api/context-os.op')
    assert.equal(apiCalls[0].body.op.type, 'placement.editAction')
    assert.equal(apiCalls[0].body.op.mode, 'branch')
    assert.equal(apiCalls[0].body.op.placementId, 'p_2')
    assert.equal(apiCalls[0].body.op.text, 'Updated body on new branch')

    // B. Edit summary on compression group p_comp -> shows decompress guard, NO branch button, submits save only
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_comp"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="edit-summary"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    const sumBox = mount.querySelector('[data-nt-draft-editor="edit-summary"]')
    assert.ok(sumBox, 'edit-summary draft popover must open')
    assert.ok(sumBox.querySelector('[data-nt-summary-branch-guard="1"]'), 'summary draft must warn to decompress before truncating')
    assert.equal(sumBox.querySelector('[data-nt-draft-action="branch"]'), null, 'summary draft must NOT offer branch truncation')
    await ReactMod.act(async () => {
      sumBox.querySelector('[data-nt-draft-action="save"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[1].url, '/api/context-os.op')
    assert.equal(apiCalls[1].body.op.type, 'placement.editAction')
    assert.equal(apiCalls[1].body.op.mode, 'save')
    assert.equal(apiCalls[1].body.op.placementId, 'p_comp')
    assert.deepEqual(apiCalls[1].body.op.path, [{ index: 0, expectedNodeId: 'n_sum' }])

    // C. Insert before p_2 -> opens insert draft with roles + 仅保存 + 保存并分叉 + 分叉并运行
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_2"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="insert-before"]').click()
      await new Promise((r) => setTimeout(r, 20))
    })
    const insBox = mount.querySelector('[data-nt-draft-editor="insert"]')
    assert.ok(insBox, 'insert-before must open insert draft popover')
    const insTa = insBox.querySelector('[data-nt-draft-textarea="1"]')
    await ReactMod.act(async () => {
      const setter = Object.getOwnPropertyDescriptor(env.w.HTMLTextAreaElement.prototype, 'value').set
      setter.call(insTa, 'Inserted user prompt')
      insTa.dispatchEvent(new env.w.Event('input', { bubbles: true }))
      insTa.dispatchEvent(new env.w.Event('change', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
    })
    await ReactMod.act(async () => {
      insBox.querySelector('[data-nt-draft-action="branch-run"]').click()
      await new Promise((r) => setTimeout(r, 40))
    })
    assert.equal(apiCalls[2].url, '/api/context-os.op')
    assert.equal(apiCalls[2].body.ops[0].type, 'node.create')
    assert.equal(apiCalls[2].body.ops[0].kind, 'user')
    assert.equal(apiCalls[2].body.ops[1].type, 'placement.insertAfter')
    assert.equal(apiCalls[2].body.ops[1].afterPlacementId, 'p_1')
    assert.equal(apiCalls[2].body.ops[1].mode, 'branch')
    assert.equal(apiCalls[3].url, '/api/context-os.run')
    assert.equal(apiCalls[3].body.expectedCursorId, 'placement:p_new')

    // D. Multi-select p_1..p_2 -> click 压缩 -> calls compress-preview, summarize, and group.compress
    await ReactMod.act(async () => {
      mount.querySelector('[data-node-id="ctx::s-main::p_1"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 15))
      mount.querySelector('[data-node-id="ctx::s-main::p_2"]').dispatchEvent(new env.w.MouseEvent('click', { bubbles: true, shiftKey: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    await ReactMod.act(async () => {
      mount.querySelector('[data-nt-action="compress"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[4].url, '/api/context-os.compress-preview')
    const compBox = mount.querySelector('[data-nt-compress-editor="1"]')
    assert.ok(compBox && compBox.textContent.includes('冻结 2 项'))
    await ReactMod.act(async () => {
      compBox.querySelector('[data-nt-compress-action="generate"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[5].url, '/api/context-os.summarize')
    await ReactMod.act(async () => {
      compBox.querySelector('[data-nt-compress-action="confirm"]').click()
      await new Promise((r) => setTimeout(r, 30))
    })
    assert.equal(apiCalls[6].url, '/api/context-os.op')
    assert.equal(apiCalls[6].body.op.type, 'group.compress')
    assert.deepEqual(apiCalls[6].body.op.placementIds, ['p_1', 'p_2'])
    assert.equal(apiCalls[6].body.op.summaryTitle, 'AI 摘要标题')
    assert.equal(apiCalls[6].body.op.summaryText, 'AI 生成的摘要正文')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('12. Reverse bidirectional spawn lineage: hovering or selecting parent spawn element connects to child subagent (locks on select & opens on click)', async () => {
  const ReactMod = require('react')
  const ReactDOMClientMod = require('react-dom/client')
  const env = setupDomEnv(ReactMod)
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const openedSessions = []

  // Pure function test: collapsed subagent list fallback routes to collapsed-badge
  const collapsedLay = env.helpers.computeTidyTreeLayout(
    fixture.graphResp,
    fixture.trees,
    {},
    { collapsedSessionChildren: { [fixture.mainSid]: true } },
  )
  const revCollapsed = env.helpers.computeReverseSpawnOverlay({
    focusNodeId: 'ctx::s-main::p_2',
    locked: true,
    layout: collapsedLay,
    graph: fixture.graphResp,
    treeCache: fixture.trees,
  })
  assert.ok(revCollapsed && revCollapsed.targets.length === 1, 'reverse overlay must still resolve collapsed subagent')
  assert.equal(revCollapsed.targets[0].childSessionId, fixture.subSid)
  assert.equal(revCollapsed.targets[0].targetType, 'collapsed-badge')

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

    const p2El = mount.querySelector('[data-node-id="ctx::s-main::p_2"]')
    assert.ok(p2El, 'parent spawn atom p_2 must render')

    // A. Hover p_2 -> reverse spawn overlay renders edge to s-sub (unlocked)
    await ReactMod.act(async () => {
      p2El.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 25))
    })
    const hoverRev = mount.querySelector('[data-nt-reverse-spawn-overlay="ctx::s-main::p_2"]')
    assert.ok(hoverRev, 'hovering parent spawn step must render reverse spawn overlay')
    assert.equal(hoverRev.getAttribute('data-reverse-spawn-locked'), '0')
    assert.ok(hoverRev.querySelector('[data-reverse-spawn-edge="s-sub"]'), 'reverse overlay must draw line to s-sub')

    // B. Click p_2 to select, then mouseout -> overlay stays locked!
    await ReactMod.act(async () => {
      p2El.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      p2El.dispatchEvent(new env.w.MouseEvent('mouseout', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 40))
    })
    const lockedRev = mount.querySelector('[data-nt-reverse-spawn-overlay="ctx::s-main::p_2"]')
    assert.ok(lockedRev, 'selecting parent spawn step must keep reverse overlay after mouseout')
    assert.equal(lockedRev.getAttribute('data-reverse-spawn-locked'), '1')

    // C. Clicking endpoint chip or action-bar subagent button opens s-sub
    const chip = mount.querySelector('[data-reverse-spawn-target="s-sub"]')
    assert.ok(chip, 'clickable reverse spawn endpoint chip must render')
    await ReactMod.act(async () => {
      chip.click()
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.deepEqual(openedSessions, [fixture.subSid], 'clicking reverse spawn endpoint must open child subagent')

    const barSubBtn = mount.querySelector('[data-nt-action="open-spawned-subagent"]')
    assert.ok(barSubBtn, 'selection bar on spawn step must offer direct subagent open button')
    await ReactMod.act(async () => {
      barSubBtn.click()
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(openedSessions.length, 2)
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('13. Session capsule subtraction: shows only active intents (filtering accepted history) while hover tooltip preserves full intent summary', async () => {
  const ReactMod = require('react')
  const env = setupDomEnv(ReactMod)
  const ReactDOMClientMod = require('react-dom/client')
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

  env.w.__DSH_INTENT_TREE_LINKS__ = {
    [fixture.ws]: {
      [fixture.mainSid]: [
        { nodeId: 'N-aaaa1111', title: '进行中目标', status: 'running' },
        { nodeId: 'N-bbbb2222', title: '历史已完工A', status: 'accepted' },
        { nodeId: 'N-cccc3333', title: '历史已完工B', status: 'accepted' },
        { nodeId: 'N-dddd4444', title: '待拍板方案', status: 'needs_decision' },
        { nodeId: 'N-eeee5555', title: '紧急纠偏', status: 'correction' },
      ],
      [fixture.roSid]: [
        { nodeId: 'N-ffff6666', title: '纯历史已完成', status: 'accepted' },
      ],
    },
  }

  let root = null
  try {
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('dsh-intent-tree.session-links') || u.includes('dsh-intent-tree.snapshot')) {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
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

    // Main capsule has 3 active (running, needs_decision, correction) + 2 accepted -> renders 2 inline + '+1', ZERO accepted pills!
    const mainTags = mount.querySelector('[data-nt-intent-tags="s-main"]')
    assert.ok(mainTags, 'active intent tags must render on main session capsule')
    assert.ok(mainTags.querySelector('[data-nt-intent-tag="N-aaaa1111"]'), 'running intent must render')
    assert.ok(mainTags.querySelector('[data-nt-intent-tag="N-dddd4444"]'), 'needs_decision intent must render')
    assert.equal(mainTags.querySelector('[data-nt-intent-tag="N-bbbb2222"]'), null, 'accepted intent must NOT render on session capsule')
    assert.equal(mainTags.querySelector('[data-nt-intent-tag="N-cccc3333"]'), null, 'accepted intent must NOT render on session capsule')
    assert.ok(mainTags.querySelector('[data-nt-intent-more="1"]'), '3rd active intent (correction) must collapse into +1')

    // Readonly capsule only has accepted intent -> ZERO pills on capsule
    assert.equal(mount.querySelector('[data-nt-intent-tags="s-readonly"]'), null, 'session with only accepted intents must have clean capsule')

    // Hovering session capsule still preserves FULL intent summary including accepted items in tooltip
    const mainCapsule = mount.querySelector('[data-session-id="s-main"]')
    await ReactMod.act(async () => {
      mainCapsule.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 25))
    })
    const tipIntents = mount.querySelector('[data-nt-session-tooltip-intents="s-main"]')
    assert.ok(tipIntents, 'session hover tooltip must show full linked intents')
    assert.ok(tipIntents.textContent.includes('历史已完工A'), 'tooltip must preserve accepted intent history')
    assert.ok(tipIntents.textContent.includes('进行中目标'), 'tooltip must include active intent')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('14. Context-rail intent chapters: extracts bands & markers from intent_tree calls + spawned subagents, shows hover tooltip & dispatches focus-node', async () => {
  const ReactMod = require('react')
  const env = setupDomEnv(ReactMod)
  const ReactDOMClientMod = require('react-dom/client')
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch
  const focusEvents = []
  const onFocus = (ev) => focusEvents.push(ev.detail)
  env.w.addEventListener('dsh:intent-tree:focus-node', onFocus)

  // Annotate main rail placements with intent_tree calls hitting N-1111aaaa across 2 steps (p_1 and p_5 -> chapter band),
  // while s-sub is linked to N-2222bbbb (inferred onto parent spawn step p_2 -> single-point marker)
  fixture.trees[fixture.mainSid].placements[0].title = 'intent_tree create N-1111aaaa'
  fixture.trees[fixture.mainSid].placements[0].summary = '新建意图 N-1111aaaa 开始推进'
  fixture.trees[fixture.mainSid].placements[2].title = 'intent_tree finish N-9999dddd'
  fixture.trees[fixture.mainSid].placements[2].summary = '已完工历史意图 N-9999dddd'
  fixture.trees[fixture.mainSid].placements[4].title = 'intent_tree finish N-1111aaaa'
  fixture.trees[fixture.mainSid].placements[4].summary = '完成验收 N-1111aaaa'

  const intentLinks = {
    [fixture.mainSid]: [
      { nodeId: 'N-1111aaaa', title: '核心章节重构', status: 'running' },
      { nodeId: 'N-9999dddd', title: '已完工旧任务', status: 'accepted' },
    ],
    [fixture.subSid]: [
      { nodeId: 'N-2222bbbb', title: '子代理专项核查', status: 'needs_decision' },
    ],
  }
  env.w.__DSH_INTENT_TREE_LINKS__ = { [fixture.ws]: intentLinks }

  // Pure function check for both LR and TB directions:
  // All anchored intents (active & completed) render as equal-presence blue chapter bands:
  // completed has a closed end cap (hasEndCap=true, openTail=false); unfinished has NO end cap (hasEndCap=false, openTail=true).
  for (const dir of ['lr', 'tb']) {
    const lay = env.helpers.computeTidyTreeLayout(fixture.graphResp, fixture.trees, {}, { direction: dir })
    const chapters = env.helpers.computeIntentChapterOverlays({
      layout: lay,
      graph: fixture.graphResp,
      expandedTrees: fixture.trees,
      intentLinks,
      direction: dir,
    })
    assert.equal(chapters.bands.length, 3, `${dir}: all 3 anchored intents (2 active + 1 completed) must render as chapter bands`)
    assert.equal(chapters.markers.length, 0, `${dir}: no orphan lone dots without bars`)
    const b1 = chapters.bands.find((b) => b.nodeId === 'N-1111aaaa')
    const b2 = chapters.bands.find((b) => b.nodeId === 'N-2222bbbb')
    const b3 = chapters.bands.find((b) => b.nodeId === 'N-9999dddd')
    assert.ok(b1 && !b1.hasEndCap && b1.openTail, `${dir}: active N-1111aaaa must be open-ended without end cap`)
    assert.ok(b2 && !b2.hasEndCap && b2.openTail, `${dir}: active subagent N-2222bbbb must be open-ended without end cap`)
    assert.ok(b3 && b3.isCompleted && b3.hasEndCap && !b3.openTail, `${dir}: completed N-9999dddd must render as a blue band with closed end cap`)

    // Middle-window clipping guard: a long-cycle intent starting BEFORE the visible window and ending AFTER it
    // (zero direct hits inside the middle slice) MUST still render continuously across the visible rail without an end cap!
    const middleOnlyNodes = lay.nodes.filter((n) => n.id !== `ctx::${fixture.mainSid}::p_1` && n.id !== `ctx::${fixture.mainSid}::p_3`)
    const middleTree = {
      ...fixture.trees[fixture.mainSid],
      placements: [
        { id: 'p_0', nodeId: 'n_0', role: 'assistant', title: 'intent_tree create N-7777eeee 长周期主线', summary: 'N-7777eeee', turn: 0, createdAt: 1700000000000 },
        ...fixture.trees[fixture.mainSid].placements,
        { id: 'p_9', nodeId: 'n_9', role: 'assistant', title: 'intent_tree finish N-7777eeee 完工验收', summary: 'N-7777eeee', turn: 9, createdAt: 1700000900000 },
      ],
    }
    const midLinks = {
      ...intentLinks,
      [fixture.mainSid]: [
        ...intentLinks[fixture.mainSid],
        { nodeId: 'N-7777eeee', title: '长周期主线', status: 'accepted', isRunning: false },
      ],
    }
    const midChapters = env.helpers.computeIntentChapterOverlays({
      layout: { ...lay, nodes: middleOnlyNodes },
      graph: fixture.graphResp,
      expandedTrees: { ...fixture.trees, [fixture.mainSid]: middleTree },
      intentLinks: midLinks,
      direction: dir,
    })
    const midBand = midChapters.bands.find((b) => b.nodeId === 'N-7777eeee')
    assert.ok(midBand, `${dir}: long-cycle intent spanning before & after visible window must STILL render in the middle slice`)
    assert.equal(midBand.spansMiddle, true, `${dir}: long-cycle middle band must be marked spansMiddle`)
    assert.equal(midBand.hasEndCap, false, `${dir}: completed intent whose finish step is AFTER visible window must NOT prematurely show end cap`)
  }

  let root = null
  try {
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('dsh-intent-tree.session-links') || u.includes('dsh-intent-tree.snapshot')) {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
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

    const bandEl = mount.querySelector('[data-intent-chapter-band="N-1111aaaa"]')
    const subBandEl = mount.querySelector('[data-intent-chapter-band="N-2222bbbb"]')
    const doneBandEl = mount.querySelector('[data-intent-chapter-band="N-9999dddd"]')
    assert.ok(bandEl && bandEl.getAttribute('data-intent-has-endcap') === '0' && bandEl.getAttribute('data-intent-open-tail') === '1', 'active N-1111aaaa must render open-ended without end cap')
    assert.ok(subBandEl && subBandEl.getAttribute('data-intent-has-endcap') === '0' && subBandEl.getAttribute('data-intent-open-tail') === '1', 'active N-2222bbbb must render open-ended without end cap')
    assert.ok(doneBandEl && doneBandEl.getAttribute('data-intent-has-endcap') === '1' && doneBandEl.getAttribute('data-intent-open-tail') === '0', 'completed N-9999dddd must render with closed end cap')
    assert.ok(mount.querySelector('[data-intent-chapter-endcap="N-9999dddd"]'), 'completed N-9999dddd must render visible end cap')
    assert.equal(mount.querySelector('[data-intent-chapter-endcap="N-1111aaaa"]'), null, 'active N-1111aaaa must NOT have an end cap')

    // Hover chapter band -> shows compact tooltip with title & status
    await ReactMod.act(async () => {
      bandEl.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    const chapterTip = mount.querySelector('[data-intent-chapter-tooltip="N-1111aaaa"]')
    assert.ok(chapterTip && chapterTip.textContent.includes('核心章节重构') && chapterTip.textContent.includes('点击跳至意图树'))

    // Click chapter bands -> dispatches dsh:intent-tree:focus-node
    await ReactMod.act(async () => {
      bandEl.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      doneBandEl.dispatchEvent(new env.w.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(focusEvents.length, 2)
    assert.deepEqual(focusEvents[0], { workspace: fixture.ws, nodeId: 'N-1111aaaa', source: 'node-tree' })
    assert.deepEqual(focusEvents[1], { workspace: fixture.ws, nodeId: 'N-9999dddd', source: 'node-tree' })

    // Hovering parent spawn atom p_2 itself shows compact intent tag in tooltip footer
    const p2El = mount.querySelector('[data-node-id="ctx::s-main::p_2"]')
    await ReactMod.act(async () => {
      bandEl.dispatchEvent(new env.w.MouseEvent('mouseout', { bubbles: true }))
      p2El.dispatchEvent(new env.w.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 25))
    })
    const atomTip = mount.querySelector('.nt-tooltip')
    assert.ok(atomTip && atomTip.textContent.includes('✦ 子代理专项核查'), 'atom hover tooltip must append minimal intent tag in footer')
  } finally {
    env.w.removeEventListener('dsh:intent-tree:focus-node', onFocus)
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})

test('15. Authoritative event-sourced intentActivity drives turn-bounded chapter spans, finish caps, active-turn capsule highlight, and graceful 404 fallback', async () => {
  const ReactMod = require('react')
  const env = setupDomEnv(ReactMod)
  const ReactDOMClientMod = require('react-dom/client')
  const fixture = buildEditableFixture()
  const origFetch = globalThis.fetch

  // Put misleading regex text on placements (N-deadbeef) to verify authoritative spans ignore regex noise
  fixture.trees[fixture.mainSid].placements[0].turn = 1
  fixture.trees[fixture.mainSid].placements[0].title = 'mentions N-deadbeef casually'
  fixture.trees[fixture.mainSid].placements[1].turn = 2
  fixture.trees[fixture.mainSid].placements[2].turn = 3
  fixture.trees[fixture.mainSid].placements[3].turn = 4
  fixture.trees[fixture.mainSid].placements[4].turn = 5

  // Legacy session (no activity entry) still falls back to regex
  fixture.trees[fixture.subSid].placements[0].title = 'intent_tree create N-legacy11'
  fixture.trees[fixture.subSid].placements[0].summary = 'legacy fallback N-legacy11'

  const intentLinks = {
    [fixture.mainSid]: [
      { nodeId: 'N-aaaa1111', title: '第一阶段任务', status: 'accepted', isActiveTurn: false },
      { nodeId: 'N-bbbb2222', title: '当前推进任务', status: 'running', isActiveTurn: true },
      { nodeId: 'N-cccc3333', title: '顺手收尾项', status: 'accepted', isActiveTurn: false },
      { nodeId: 'N-deadbeef', title: '无关旧引用', status: 'running', isActiveTurn: false },
    ],
    [fixture.subSid]: [
      { nodeId: 'N-legacy11', title: '旧会话回退任务', status: 'running', isActiveTurn: false },
    ],
  }

  const intentActivity = {
    workspace: fixture.ws,
    revision: 9,
    runningSessionIds: [fixture.mainSid],
    currentTurnBySession: { [fixture.mainSid]: 5 },
    activeSpanBySession: { [fixture.mainSid]: { startTurn: 3, nodeIds: ['N-bbbb2222'] } },
    spansBySession: {
      [fixture.mainSid]: [
        {
          startTurn: 1,
          endTurn: 2,
          lastTurn: 2,
          open: false,
          closeReason: 'finished',
          nodes: [{ nodeId: 'N-aaaa1111', title: '第一阶段任务', status: 'accepted', finishTurn: 2, active: false }],
        },
        {
          startTurn: 3,
          endTurn: null,
          lastTurn: 5,
          open: true,
          nodes: [{ nodeId: 'N-bbbb2222', title: '当前推进任务', status: 'running', active: true, claimOnly: true }],
        },
      ],
    },
    touchesBySession: {
      [fixture.mainSid]: [
        { nodeId: 'N-cccc3333', title: '顺手收尾项', action: 'finish', turn: 4 },
      ],
    },
  }

  for (const dir of ['lr', 'tb']) {
    const lay = env.helpers.computeTidyTreeLayout(fixture.graphResp, fixture.trees, {}, { direction: dir })
    const chapters = env.helpers.computeIntentChapterOverlays({
      layout: lay,
      graph: fixture.graphResp,
      expandedTrees: fixture.trees,
      intentLinks,
      intentActivity,
      direction: dir,
    })

    const mainBands = chapters.bands.filter((b) => b.sessionId === fixture.mainSid)
    const b1 = mainBands.find((b) => b.nodeId === 'N-aaaa1111')
    const b2 = mainBands.find((b) => b.nodeId === 'N-bbbb2222')
    const b3 = mainBands.find((b) => b.nodeId === 'N-cccc3333')
    const bNoise = mainBands.find((b) => b.nodeId === 'N-deadbeef')

    assert.ok(b1 && b1.authoritative && b1.startTurn === 1 && b1.endTurn === 2 && b1.hasEndCap && !b1.openTail, `${dir}: N-aaaa1111 must be T1-T2 closed authoritative band`)
    assert.ok(b2 && b2.authoritative && b2.startTurn === 3 && b2.endTurn === 5 && !b2.hasEndCap && b2.openTail, `${dir}: N-bbbb2222 must be T3-T5 open authoritative band`)
    assert.ok(b3 && b3.authoritative && b3.startTurn === 4 && b3.endTurn === 4 && b3.hasEndCap, `${dir}: standalone finish touch N-cccc3333 must render crisp T4 end cap`)
    assert.equal(bNoise, undefined, `${dir}: authoritative spans must ignore unrelated regex mention N-deadbeef`)

    // Legacy session with zero activity records still gets regex fallback
    const legacyBand = chapters.bands.find((b) => b.sessionId === fixture.subSid && b.nodeId === 'N-legacy11')
    assert.ok(legacyBand && !legacyBand.authoritative, `${dir}: legacy session with no activity records must fall back cleanly to regex`)
  }

  // Graceful 404 check on createIntentLinksFetcher().loadActivity() without disabling load()
  let activityCalls = 0
  let linksCalls = 0
  const fetcher = env.helpers.createIntentLinksFetcher({
    fetchImpl: async (url) => {
      const u = String(url)
      if (u.includes('.activity')) {
        activityCalls += 1
        return { ok: false, status: 404, json: async () => ({ ok: false }) }
      }
      linksCalls += 1
      return {
        ok: true,
        status: 200,
        headers: { get: () => '' },
        json: async () => ({ ok: true, bySessionId: intentLinks }),
      }
    },
  })
  const actRes = await fetcher.loadActivity(fixture.ws)
  assert.equal(actRes, null, '404 on .activity must return null without throwing')
  assert.equal(fetcher.isDisabled(), false, '404 on .activity must NOT disable main session-links fetcher')
  const linksRes = await fetcher.load(fixture.ws)
  assert.ok(linksRes && Array.isArray(linksRes[fixture.mainSid]), 'load() must continue working normally after .activity 404')
  assert.equal(activityCalls, 1)
  assert.equal(linksCalls, 1)

  // Running capsule prioritizes isActiveTurn pill first with active-turn highlight while preserving history in tooltip
  let root = null
  try {
    env.w.__DSH_INTENT_TREE_LINKS__ = { [fixture.ws]: intentLinks }
    fixture.graphResp.nodes.find((n) => n.id === fixture.mainSid).isRunning = true
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('dsh-intent-tree.activity')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, ...intentActivity }) }
      }
      if (u.includes('dsh-intent-tree.session-links') || u.includes('dsh-intent-tree.snapshot')) {
        return { ok: false, status: 404, json: async () => ({}) }
      }
      if (u.includes('session-tree')) {
        const sid = new URL(u, 'http://127.0.0.1').searchParams.get('sessionId')
        const payload = fixture.trees[sid] || { ok: true, sessionId: sid, placements: [] }
        return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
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
          byId: { [fixture.mainSid]: { id: fixture.mainSid, cwd: fixture.ws, status: 'running', retainedBy: { mainView: 1 } } },
        }),
      }))
      await new Promise((r) => setTimeout(r, 90))
    })

    const activePill = mount.querySelector('[data-nt-intent-tag="N-bbbb2222"]')
    assert.ok(activePill, 'active-turn intent pill must render on running session capsule')
    assert.equal(activePill.getAttribute('data-nt-active-turn'), '1', 'active-turn pill must carry data-nt-active-turn="1"')
    assert.equal(activePill.classList.contains('active-turn'), true, 'active-turn pill must carry .active-turn class')

    const tagsContainer = mount.querySelector('[data-nt-intent-tags="s-main"]')
    const renderedPills = [...tagsContainer.querySelectorAll('[data-nt-intent-tag]')]
    assert.equal(renderedPills[0]?.getAttribute('data-nt-intent-tag'), 'N-bbbb2222', 'active-turn pill must sort first on capsule')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      await ReactMod.act(async () => { root.unmount() })
    }
    env.cleanup()
  }
})
