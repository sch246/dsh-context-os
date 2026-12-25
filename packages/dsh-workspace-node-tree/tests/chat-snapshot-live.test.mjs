import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import { createRequire } from 'node:module'
import {
  projectChatSnapshotPlacements,
  chatSnapshotPlacementsSignature,
  mergeChatSnapshotTailPlacements,
  subscribeSessionChatSnapshot,
} from '../src/client/chat-snapshot-live.js'
import {
  buildOccurrenceIndex,
  computeSyncedViewportOverlay,
  resolveDescriptorNode,
} from '../src/client/viewport-overlay.js'

const require = createRequire(import.meta.url)

function loadBuiltClientHelpers() {
  const React = require('react')
  const src = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  let exported = null
  const sandbox = {
    window: null,
    globalThis: null,
    __ModuleLoader__: {
      load(def) {
        exported = def.factory((id) => {
          if (id === 'react') return React
          throw new Error(`Unexpected module: ${id}`)
        })
      },
    },
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  }
  sandbox.window = sandbox
  sandbox.globalThis = sandbox
  vm.runInNewContext(src, sandbox, { filename: 'client.js' })
  return exported.__testHelpers
}

const H = loadBuiltClientHelpers()

function makeSnapshot(nodesList) {
  const byKey = new Map()
  const order = []
  for (const n of nodesList) {
    byKey.set(n.key, n)
    order.push(n.key)
  }
  return {
    order,
    nodes: {
      get: (k) => byKey.get(k),
      values: () => [...byKey.values()],
    },
  }
}

test('projectChatSnapshotPlacements: maps assistant-step reasoning -> thinking and reply text -> assistant with stable chatNodeKey', () => {
  const snapReasoningOnly = makeSnapshot([
    {
      key: 'u_t4',
      kind: 'user',
      visibility: 'visible',
      anchorSeq: 40,
      location: { kind: 'turn', turn: { turn: 4 } },
      data: { content: [{ type: 'text', text: '帮我修一下节点树流式对齐' }], time: 1000 },
    },
    {
      key: 'tp_t4',
      kind: 'turn-process',
      visibility: 'visible',
      anchorSeq: 41,
      location: { kind: 'turn', turn: { turn: 4 } },
      data: { turn: 4 },
    },
    {
      key: 'asst_t4_s1',
      kind: 'assistant-step',
      visibility: 'visible',
      anchorSeq: 42,
      location: { kind: 'step', turn: { turn: 4 }, step: 1 },
      data: {
        status: 'running',
        turn: 4,
        step: 1,
        time: 1050,
        blocks: [{ kind: 'reasoning', text: '先检查 ChatSnapshot 和 DOM 映射...' }],
      },
    },
    {
      key: 'tool_t4_c1',
      kind: 'tool-call',
      visibility: 'visible',
      anchorSeq: 43,
      location: { kind: 'step', turn: { turn: 4 }, step: 1 },
      data: {
        root: {
          phase: 'start',
          callId: 'call_read_1',
          name: 'read_file',
          argsRaw: '{"path":"runtime.js"}',
          turn: 4,
          step: 1,
          time: 1080,
          subCalls: [],
        },
      },
    },
    {
      key: 'tail_t4',
      kind: 'turn-tail',
      visibility: 'visible',
      anchorSeq: 44,
      location: { kind: 'turn', turn: { turn: 4 } },
      data: { turn: 4 },
    },
  ])

  const p1 = projectChatSnapshotPlacements(snapReasoningOnly, 's_demo')
  assert.equal(p1.length, 3, 'skips turn-process and turn-tail')
  assert.equal(p1[0].kind, 'user')
  assert.equal(p1[0].chatNodeKey, 'u_t4')
  assert.equal(p1[1].kind, 'thinking', 'reasoning-only assistant-step maps to thinking')
  assert.equal(p1[1].chatNodeKey, 'asst_t4_s1')
  assert.equal(p1[1].isStreaming, true)
  assert.equal(p1[2].kind, 'tool-pair')
  assert.equal(p1[2].callId, 'call_read_1')
  assert.equal(p1[2].chatNodeKey, 'tool_t4_c1')
  assert.equal(p1[2].isStreaming, true)

  // Now the SAME assistant-step starts streaming reply text
  const snapWithReply = makeSnapshot([
    ...snapReasoningOnly.nodes.values().slice(0, 2),
    {
      key: 'asst_t4_s1',
      kind: 'assistant-step',
      visibility: 'visible',
      anchorSeq: 42,
      location: { kind: 'step', turn: { turn: 4 }, step: 1 },
      data: {
        status: 'running',
        turn: 4,
        step: 1,
        time: 1050,
        blocks: [
          { kind: 'reasoning', text: '先检查 ChatSnapshot 和 DOM 映射...' },
          { kind: 'text', text: '已找到根因：左右两栏原本不是同一个数据源。' },
        ],
      },
    },
  ])

  const p2 = projectChatSnapshotPlacements(snapWithReply, 's_demo')
  assert.equal(p2.length, 2)
  assert.equal(p2[1].kind, 'assistant', 'transitions seamlessly to assistant as soon as reply text arrives')
  assert.equal(p2[1].chatNodeKey, 'asst_t4_s1', 'preserves exact 1:1 chatNodeKey')
  assert.equal(p2[1].occurrenceKey, 'asst_t4_s1')
  assert.equal(p2[1].isStreaming, true)
  assert.notEqual(chatSnapshotPlacementsSignature(p1), chatSnapshotPlacementsSignature(p2))
})

test('mergeChatSnapshotTailPlacements: appends live running assistant-step & uncommitted tool-call without duplicating committed history', () => {
  const existing = {
    sessionId: 's_demo',
    source: 'context-sqlite',
    placements: [
      { id: 'p1', turn: 1, kind: 'user', nodeId: 'n1', summary: 'old turn 1' },
      { id: 'p2', turn: 1, kind: 'assistant', nodeId: 'n2', summary: 'old reply 1' },
      { id: 'p3', turn: 2, kind: 'user', nodeId: 'n3', summary: '当前这一轮问题' },
      { id: 'p4', turn: 2, kind: 'tool-pair', nodeId: 'n4', callId: 'call_done_1', summary: 'read_file' },
    ],
    activeCursorPlacementId: 'p4',
  }

  const liveSnap = makeSnapshot([
    {
      key: 'u_t1',
      kind: 'user',
      visibility: 'visible',
      location: { kind: 'turn', turn: { turn: 1 } },
      data: { content: 'old turn 1' },
    },
    {
      key: 'a_t1',
      kind: 'assistant-step',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 1 }, step: 1 },
      data: { status: 'settled', turn: 1, step: 1, blocks: [{ kind: 'text', text: 'old reply 1' }] },
    },
    {
      key: 'u_t2',
      kind: 'user',
      visibility: 'visible',
      location: { kind: 'turn', turn: { turn: 2 } },
      data: { content: '当前这一轮问题' },
    },
    {
      key: 'tc_t2_1',
      kind: 'tool-call',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 2 }, step: 1 },
      data: { root: { kind: 'tool-result', callId: 'call_done_1', name: 'read_file', turn: 2, step: 1, output: 'ok' } },
    },
    {
      key: 'tc_t2_2',
      kind: 'tool-call',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 2 }, step: 2 },
      data: { root: { phase: 'start', callId: 'call_live_2', name: 'edit_file', turn: 2, step: 2 } },
    },
    {
      key: 'asst_t2_s3',
      kind: 'assistant-step',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 2 }, step: 3 },
      data: {
        status: 'running',
        turn: 2,
        step: 3,
        blocks: [{ kind: 'text', text: '正在流式输出最终回复，第一段已经出来啦…' }],
      },
    },
  ])

  const livePlacements = projectChatSnapshotPlacements(liveSnap, 's_demo')
  const merged = mergeChatSnapshotTailPlacements(existing, livePlacements, 's_demo')

  assert.equal(merged.placements.length, 6, '4 committed + 2 live tail items (no duplicates)')
  assert.deepEqual(
    merged.placements.map((p) => p.id),
    ['p1', 'p2', 'p3', 'p4', 'live_tc_t2_2', 'live_asst_t2_s3'],
  )
  assert.equal(merged.placements[5].kind, 'assistant')
  assert.equal(merged.placements[5].chatNodeKey, 'asst_t2_s3')
  assert.equal(merged.placements[5].isCursor, true)
  assert.equal(merged.activeCursorPlacementId, 'live_asst_t2_s3')
})

test('subscribeSessionChatSnapshot: immediately emits structural thinking->assistant transition and triggers onTurnSettled', () => {
  let currentSnap = makeSnapshot([
    {
      key: 'asst_live_1',
      kind: 'assistant-step',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 5 }, step: 1 },
      data: { status: 'running', turn: 5, step: 1, blocks: [{ kind: 'reasoning', text: '思考中' }] },
    },
  ])
  const listeners = new Set()
  const openTurnListeners = new Set()
  let openTurnVal = 5

  const convBinding = {
    snapshot: {
      subscribe: (fn) => {
        listeners.add(fn)
        return () => listeners.delete(fn)
      },
    },
    openTurn: {
      getSnapshot: () => openTurnVal,
      subscribe: (fn) => {
        openTurnListeners.add(fn)
        return () => openTurnListeners.delete(fn)
      },
    },
    target: (name) => (name === 'chat'
      ? {
          getSnapshot: () => currentSnap,
          subscribe: () => () => {},
        }
      : null),
  }

  const ctx = {
    get: (name) => (name === 'uiConversation' ? { binding: () => convBinding } : null),
  }

  const received = []
  let settledCount = 0
  const sub = subscribeSessionChatSnapshot({
    ctx,
    sessionId: 's_live',
    throttleMs: 500,
    onPlacements: (list) => received.push(list),
    onTurnSettled: () => { settledCount++ },
  })

  assert.equal(sub.active, true)
  assert.equal(received.length, 1)
  assert.equal(received[0][0].kind, 'thinking')

  // First reply token arrives -> structural change -> emits synchronously without waiting 500ms!
  currentSnap = makeSnapshot([
    {
      key: 'asst_live_1',
      kind: 'assistant-step',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 5 }, step: 1 },
      data: {
        status: 'running',
        turn: 5,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '思考中' },
          { kind: 'text', text: '你好呀' },
        ],
      },
    },
  ])
  for (const fn of listeners) fn()
  assert.equal(received.length, 2, 'emitted immediately on thinking -> assistant kind change')
  assert.equal(received[1][0].kind, 'assistant')

  // Turn settles -> emits settled state and invokes onTurnSettled
  currentSnap = makeSnapshot([
    {
      key: 'asst_live_1',
      kind: 'assistant-step',
      visibility: 'visible',
      location: { kind: 'step', turn: { turn: 5 }, step: 1 },
      data: {
        status: 'settled',
        turn: 5,
        step: 1,
        blocks: [{ kind: 'text', text: '你好呀，修完了！' }],
      },
    },
  ])
  openTurnVal = null
  for (const fn of listeners) fn()
  for (const fn of openTurnListeners) fn()
  assert.ok(settledCount >= 1, 'notifies onTurnSettled when live turn finishes')

  sub.dispose()

  // Missing uiConversation cleanly reports active=false so DOM fallback can take over
  const noSub = subscribeSessionChatSnapshot({
    ctx: { get: () => null },
    sessionId: 's_live',
    onPlacements: () => {},
  })
  assert.equal(noSub.active, false)
  noSub.dispose()
})

test('live streaming assistant-step ChatNodeSeat matches 1:1 via chatNodeKey with monotonic pointer triangle (no bounce)', () => {
  // Verify readRoleAttrs / inferDomElementKind no longer swallows streaming assistant-step as tool-pair
  const fakeSeat = {
    getAttribute: (name) => ({
      'data-chat-flow-kind': 'assistant-step',
      'data-turn-process-member': 'true',
      'data-chat-node-key': 'asst_t9_s2',
      'data-chat-anchor-key': 'asst_t9_s2',
      'data-chat-turn': '9',
    }[name] ?? null),
    hasAttribute: (name) => name === 'data-chat-flow-kind' || name === 'data-chat-node-key' || name === 'data-chat-turn',
    closest: () => null,
    querySelector: () => null,
    className: '',
    textContent: '正在流式输出的助手长回复内容...',
    getBoundingClientRect: () => ({ top: 200, bottom: 800, height: 600, width: 500 }),
  }

  assert.equal(H.inferDomElementKind(fakeSeat), 'assistant', 'streaming assistant-step must classify as assistant even with data-turn-process-member="true"')
  const desc = H.extractChatElementDescriptor(fakeSeat, { viewTop: 100, viewBottom: 600 }, 400)
  assert.equal(desc.chatNodeKey, 'asst_t9_s2')
  assert.equal(desc.kind, 'assistant')

  // Build layout nodes containing committed turn 9 user + live ChatSnapshot assistant-step
  const layoutNodes = [
    {
      id: 'ctx::s1::p_user9',
      sessionId: 's1',
      kind: 'context',
      placementId: 'p_user9',
      x: 50,
      y: 100,
      railY: 100,
      w: 60,
      h: 18,
      placement: { id: 'p_user9', turn: 9, kind: 'user', summary: '提问' },
    },
    {
      id: 'ctx::s1::live_asst_t9_s2',
      sessionId: 's1',
      kind: 'context',
      placementId: 'live_asst_t9_s2',
      occurrenceKey: 'asst_t9_s2',
      x: 160,
      y: 100,
      railY: 100,
      w: 140,
      h: 18,
      placement: {
        id: 'live_asst_t9_s2',
        chatNodeKey: 'asst_t9_s2',
        occurrenceKey: 'asst_t9_s2',
        messageId: 'asst_t9_s2',
        turn: 9,
        kind: 'assistant',
        isLive: true,
        isStreaming: true,
        summary: '正在流式输出的助手长回复内容...',
      },
    },
  ]

  const occIndex = buildOccurrenceIndex(layoutNodes, 's1', 'lr')
  const matched = resolveDescriptorNode(desc, occIndex)
  assert.equal(matched?.id, 'ctx::s1::live_asst_t9_s2', 'exact 1:1 resolution by chatNodeKey')

  // Hovering downward across the live streaming assistant reply moves pointer strictly monotonically
  const visibleItems = [
    {
      placementId: 'p_user9',
      turn: 9,
      kind: 'user',
      startFrac: 0.5,
      endFrac: 1,
      domTop: 60,
      domBottom: 180,
    },
    desc,
  ]

  const coords = []
  for (const py of [220, 320, 420, 520, 580]) {
    const res = computeSyncedViewportOverlay({
      visibleItems,
      anchorItem: desc,
      pointerClientY: py,
      viewBounds: { top: 100, bottom: 600 },
      occIndex,
      direction: 'lr',
    })
    assert.ok(res.pointer, `pointer exists at y=${py}`)
    assert.equal(res.pointer.nodeId, 'ctx::s1::live_asst_t9_s2')
    coords.push(res.pointer.flowCoord)
  }
  for (let i = 1; i < coords.length; i++) {
    assert.ok(coords[i] > coords[i - 1], `pointer must move strictly forward: ${coords.join(' -> ')}`)
  }
})
