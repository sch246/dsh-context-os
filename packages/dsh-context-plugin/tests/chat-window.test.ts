import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, type TestContext } from 'node:test'
import {
  CONTEXT_GRAPH_VERSION,
  SqliteContextBackend,
  type ContextNodeMeta,
  type ContextWorkspaceGraph,
  type LoadedNodeContent,
} from '@dsh-context-os/context-store'
import { DshContextManager } from '../src/manager.ts'
import { registerContextHttpRoutes } from '../src/http.ts'

const time = { createdAt: 1, updatedAt: 1 }
const BIG_TOOL_TEXT = 'B'.repeat(20_000)
const BIG_TOOL_2_TEXT = 'C'.repeat(20_000)
const BIG_TOOL_3_TEXT = 'D'.repeat(20_000)
const LONG_USER_TEXT = 'U'.repeat(200)

function node(
  id: string,
  kind: ContextNodeMeta['kind'],
  fields: Partial<ContextNodeMeta> = {},
): ContextNodeMeta {
  return { id, kind, title: id, ...time, ...fields }
}

/** Top-level chain p1..p8 with a normal container, a compression container, big/small tools. */
function buildWindowGraph(includeRuntime: boolean): {
  graph: ContextWorkspaceGraph
  bodies: Map<string, LoadedNodeContent>
} {
  const nodes: Record<string, ContextNodeMeta> = {
    p1: node('p1', 'user', { bodyFile: 'nodes/p1.md' }),
    p2: node('p2', 'assistant', {
      bodyFile: 'nodes/p2.md',
      origin: { sessionId: 'win', turn: 1 },
      model: { provider: 'test', model: 'model-a' },
    }),
    p3: node('p3', 'tool-pair', {
      bodyFile: 'nodes/p3.tool.json',
      origin: { sessionId: 'win', turn: 1, callIds: ['big'] },
      contentBlocks: [{ type: 'image', data: 'ignored' }],
      toolMeta: { big: { contentBlocks: [{ type: 'text', text: 'big meta' }] } },
    }),
    p4: node('p4', 'container', {
      children: ['gSmallUser', 'gBigTool'],
      childSlotIds: ['d1', 'd2'],
    }),
    gSmallUser: node('gSmallUser', 'user', { inlineText: 'group user text' }),
    gBigTool: node('gBigTool', 'tool-pair', {
      bodyFile: 'nodes/gbig.tool.json',
      toolMeta: { gbig: { contentBlocks: [{ type: 'text', text: 'group big meta' }] } },
    }),
    p5: node('p5', 'container', {
      children: ['fSummary', 'fUser', 'fTool', 'fInner', 'fVisible'],
      childSlotIds: ['e1', 'e2', 'e3', 'e4', 'e5'],
      compression: { summarySlotId: 'e1', frozenSlotIds: ['e2', 'e3', 'e4'] },
      origin: { sessionId: 'win', turn: 2 },
    }),
    fSummary: node('fSummary', 'context', { inlineText: 'compressed summary' }),
    fUser: node('fUser', 'user', { bodyFile: 'nodes/fuser.md' }),
    fTool: node('fTool', 'tool-pair', {
      bodyFile: 'nodes/ftool.tool.json',
      toolMeta: { ft: { contentBlocks: [{ type: 'text', text: 'frozen meta' }] } },
    }),
    fInner: node('fInner', 'container', {
      children: ['fiSummary', 'fiOriginal'],
      childSlotIds: ['g1', 'g2'],
      compression: { summarySlotId: 'g1', frozenSlotIds: ['g2'] },
    }),
    fiSummary: node('fiSummary', 'context', { inlineText: 'inner summary' }),
    fiOriginal: node('fiOriginal', 'user', { inlineText: 'inner original' }),
    fVisible: node('fVisible', 'user', { inlineText: 'visible pinned text', pinned: true }),
    p6: node('p6', 'tool-exchange', {
      bodyFile: 'nodes/p6.tool.json',
      toolMeta: { ex1: { contentBlocks: [{ type: 'text', text: 'small meta' }] } },
      contentBlocks: [{ type: 'image', data: 'small-image' }],
    }),
    p7: node('p7', 'user', { inlineText: 'tail user' }),
    p8: node('p8', 'assistant', { inlineText: 'tail assistant' }),
  }
  if (includeRuntime) {
    nodes.n_runtime_context = node('n_runtime_context', 'runtime-context', {
      managed: 'auto',
      inlineText: 'runtime context text',
    })
  }
  const chain = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8']
  const placements: ContextWorkspaceGraph['placements'] = {}
  chain.forEach((pid, index) => {
    placements[pid] = {
      id: pid,
      nodeId: pid,
      parentId: index === 0 ? null : chain[index - 1]!,
      slotId: `s${index + 1}`,
      createdAt: index + 1,
    }
  })
  const graph: ContextWorkspaceGraph = {
    id: 'win',
    title: 'win',
    version: CONTEXT_GRAPH_VERSION,
    revision: 3,
    nextSlotSeq: 20,
    activeCursor: { kind: 'placement', placementId: 'p8' },
    placements,
    slices: {},
    nodes,
  }
  const bodies = new Map<string, LoadedNodeContent>([
    ['p1', { text: LONG_USER_TEXT }],
    ['p2', { text: 'assistant reply' }],
    ['p3', {
      toolPair: {
        call: { callId: 'big', name: 'read', arguments: '{"path":"big.txt"}' },
        result: { callId: 'big', name: 'read', content: BIG_TOOL_TEXT, isError: true, pruned: true },
      },
    }],
    ['gBigTool', {
      toolPair: {
        call: { callId: 'gbig', name: 'grep', arguments: JSON.stringify({ description: 'find a phrase', payload: 'A'.repeat(20_000) }) },
        result: { callId: 'gbig', name: 'grep', content: BIG_TOOL_2_TEXT },
      },
    }],
    ['fUser', { text: 'frozen user original text' }],
    ['fTool', {
      toolPair: {
        call: { callId: 'ft', name: 'fetch', arguments: '{"url":"u"}' },
        result: { callId: 'ft', name: 'fetch', content: BIG_TOOL_3_TEXT },
      },
    }],
    ['p6', {
      toolExchange: {
        assistantText: 'short assistant text',
        reasoning: 'short reasoning',
        calls: [{ callId: 'ex1', name: 'run', arguments: '{}' }],
        results: [{ callId: 'ex1', name: 'run', content: 'ok' }],
      },
    }],
  ])
  return { graph, bodies }
}

function fixture(t: TestContext, sessionId = 'win', includeRuntime = false) {
  const root = mkdtempSync(join(tmpdir(), 'ctx-chat-window-'))
  const manager = new DshContextManager(root)
  t.after(() => {
    manager.close()
    rmSync(root, { recursive: true, force: true })
  })
  const { graph, bodies } = buildWindowGraph(includeRuntime)
  graph.id = sessionId
  SqliteContextBackend.create(manager.getWorkspaceDir(sessionId), graph, bodies).close()
  const store = manager.getStore(sessionId)
  return { manager, store, sessionId }
}

function routesFor(t: TestContext, manager: DshContextManager) {
  const routes = new Map<string, (request: Request) => Promise<Response> | Response>()
  const dispose = registerContextHttpRoutes({
    fetch: {
      register(route) {
        routes.set(route.path, route.fetch)
        return () => {
          routes.delete(route.path)
        }
      },
    },
  }, manager)
  t.after(() => dispose())
  const call = async (path: string, init?: RequestInit) => {
    const route = routes.get(path.split('?')[0]!)
    assert.ok(route, path)
    const response = await route(new Request(`http://localhost${path}`, init))
    return { status: response.status, body: await response.json() as any }
  }
  return call
}

const byPlacement = (state: any, placementId: string) =>
  state.chain.find((node: any) => node.placementId === placementId)

it('legacy view=chat/full stay intact while the windowed chain, directory and anchors align', async (t) => {
  const { manager, sessionId } = fixture(t)
  const legacyChat = manager.getWorkspaceViewState(sessionId, undefined, 'chat')
  const legacyFull = manager.getWorkspaceViewState(sessionId)
  assert.equal(legacyChat.chatWindow, undefined)
  assert.equal(legacyFull.chatWindow, undefined)
  assert.equal(legacyChat.chain.length, 8)
  // Fixture sanity: the legacy chain really carries full tool bodies and frozen children.
  assert.equal(byPlacement(legacyChat, 'p3').body.toolPair.result.content, BIG_TOOL_TEXT)
  assert.equal(byPlacement(legacyChat, 'p5').children.length, 5)
  assert.ok(byPlacement(legacyChat, 'p5').frozenTokens > 0)

  const windowed = manager.getWorkspaceViewState(sessionId, undefined, 'chat', { size: 8 })
  const window = windowed.chatWindow!
  assert.deepEqual({ start: window.start, end: window.end, total: window.total }, { start: 0, end: 8, total: 8 })
  assert.equal(window.directory.length, 8)
  assert.equal(windowed.chain.length, 8)

  // Directory mirrors the legacy chain identity/index/token facts, but never children or big bodies.
  legacyChat.chain.forEach((legacyNode, index) => {
    const dir = window.directory[index]!
    assert.equal(dir.nodeId, legacyNode.nodeId)
    assert.equal(dir.placementId, legacyNode.placementId)
    assert.equal(dir.kind, legacyNode.kind)
    assert.equal(dir.title, legacyNode.title)
    assert.deepEqual(dir.origin, legacyNode.origin)
    assert.deepEqual(dir.siblings, legacyNode.siblings)
    assert.equal(dir.estimatedTokens, legacyNode.estimatedTokens)
    assert.equal(dir.updatedAt, legacyNode.updatedAt)
    assert.equal('children' in dir, false)
    assert.equal('contentBlocks' in dir, false)
    assert.equal('toolMeta' in dir, false)
    if (legacyNode.kind === 'user' || legacyNode.kind === 'assistant') {
      const raw = legacyNode.body.text ?? ''
      const expected = raw.length > 160 ? `${raw.slice(0, 160)}…` : raw
      assert.equal(dir.body.text, expected)
    } else {
      assert.deepEqual(dir.body, {})
    }
  })
  assert.equal(window.directory[0]!.body.text!.length, 161)

  // Regular top-level nodes are byte-identical to the legacy projection at the same index.
  for (let i = 0; i < 8; i += 1) {
    const legacyNode = legacyChat.chain[i]!
    if (legacyNode.placementId === 'p3' || legacyNode.placementId === 'p4' || legacyNode.placementId === 'p5' || legacyNode.placementId === 'p6') continue
    assert.deepEqual(windowed.chain[i], legacyNode)
  }

  // Anchors over the full top-level chain index space.
  const range = (query: Parameters<typeof manager.getWorkspaceViewState>[3]) => {
    const state = manager.getWorkspaceViewState(sessionId, undefined, 'chat', query)
    return { start: state.chatWindow!.start, end: state.chatWindow!.end, total: state.chatWindow!.total }
  }
  assert.deepEqual(range({ size: 4 }), { start: 4, end: 8, total: 8 })
  assert.deepEqual(range({ size: 4, anchorPlacementId: 'p5' }), { start: 2, end: 6, total: 8 })
  assert.deepEqual(range({ size: 4, beforePlacementId: 'p8' }), { start: 3, end: 7, total: 8 })
  assert.deepEqual(range({ size: 4, afterPlacementId: 'p2' }), { start: 2, end: 6, total: 8 })
  // Unknown anchor falls back to the tail window; oversized windows clamp to the whole chain.
  assert.deepEqual(range({ size: 4, anchorPlacementId: 'missing' }), { start: 4, end: 8, total: 8 })
  assert.deepEqual(range({ size: 1000 }), { start: 0, end: 8, total: 8 })

  // Window chain is the directory slice and carries the top-level placement anchors.
  const anchored = manager.getWorkspaceViewState(sessionId, undefined, 'chat', { size: 4, anchorPlacementId: 'p5' })
  assert.deepEqual(
    anchored.chain.map(n => n.placementId),
    anchored.chatWindow!.directory.slice(anchored.chatWindow!.start, anchored.chatWindow!.end).map(n => n.placementId),
  )
  assert.deepEqual(anchored.chain.map(n => n.nodeId), ['p3', 'p4', 'p5', 'p6'])

  // view=full ignores window params entirely.
  const fullWithWindow = manager.getWorkspaceViewState(sessionId, undefined, 'full', { size: 2 })
  assert.equal(fullWithWindow.chatWindow, undefined)
  assert.deepEqual(fullWithWindow.chain, legacyFull.chain)
})

it('chat windows defer only large tools and keep frozen shells/containers token-accurate', async (t) => {
  const { manager, sessionId } = fixture(t)
  const legacy = manager.getWorkspaceViewState(sessionId, undefined, 'chat')
  const full = manager.getWorkspaceViewState(sessionId)
  const windowed = manager.getWorkspaceViewState(sessionId, undefined, 'chat', { size: 8 })
  const legacyNode = (pid: string) => byPlacement(legacy, pid)
  const fullNode = (pid: string) => byPlacement(full, pid)
  const winNode = (pid: string) => byPlacement(windowed, pid)

  // Large top-level tool: deferred, empty text placeholders, metadata + placement/siblings kept.
  const big = winNode('p3')
  const legacyBig = legacyNode('p3')
  assert.equal(big.deferred, 'tool')
  assert.equal(big.body.toolPair.call.callId, 'big')
  assert.equal(big.body.toolPair.call.name, 'read')
  assert.equal(big.body.toolPair.call.arguments, legacyBig.body.toolPair.call.arguments)
  assert.equal(big.body.toolPair.result.callId, 'big')
  assert.equal(big.body.toolPair.result.name, 'read')
  assert.equal(big.body.toolPair.result.content, '')
  assert.equal(big.body.toolPair.result.isError, true)
  assert.equal(big.body.toolPair.result.pruned, true)
  assert.equal(big.body.toolPair.result.estimatedTokens, legacyBig.body.toolPair.result.estimatedTokens)
  assert.equal('contentBlocks' in big, false)
  assert.equal('toolMeta' in big, false)
  assert.deepEqual(big.origin, legacyBig.origin)
  assert.deepEqual(big.siblings, legacyBig.siblings)
  assert.equal(big.estimatedTokens, legacyBig.estimatedTokens)
  assert.equal(big.placementId, 'p3')

  // Small top-level tool: exactly the legacy first-screen shape (body + contentBlocks + toolMeta).
  const small = winNode('p6')
  const legacySmall = legacyNode('p6')
  assert.equal(small.deferred, undefined)
  assert.deepEqual(small, legacySmall)
  assert.equal(small.body.toolExchange.calls[0].arguments, '{}')
  assert.equal(small.body.toolExchange.results[0].content, 'ok')
  assert.ok(small.toolMeta)
  assert.ok(small.contentBlocks)

  // Large tool inside a normal container is deferred; the container itself is not.
  const normalGroup = winNode('p4')
  assert.equal(normalGroup.deferred, undefined)
  assert.deepEqual(normalGroup.children.map((c: any) => c.nodeId), ['gSmallUser', 'gBigTool'])
  assert.equal(normalGroup.children[0].deferred, undefined)
  assert.deepEqual(normalGroup.children[0], legacyNode('p4').children[0])
  assert.equal(normalGroup.children[1].deferred, 'tool')
  assert.equal(normalGroup.children[1].body.toolPair.result.content, '')
  assert.deepEqual(JSON.parse(normalGroup.children[1].body.toolPair.call.arguments), { description: 'find a phrase' })
  assert.equal('toolMeta' in normalGroup.children[1], false)
  assert.equal(normalGroup.children[1].estimatedTokens, legacyNode('p4').children[1].estimatedTokens)

  // Compression container: marked deferred, same child order/slotIds, frozen shells have no bodies,
  // but every token figure matches the legacy full projection (never collapsed to 0).
  const compressed = winNode('p5')
  const legacyCompressed = legacyNode('p5')
  assert.equal(compressed.deferred, 'frozen')
  assert.deepEqual(compressed.compression, legacyCompressed.compression)
  assert.equal(compressed.estimatedTokens, legacyCompressed.estimatedTokens)
  assert.equal(compressed.frozenTokens, legacyCompressed.frozenTokens)
  assert.ok(compressed.frozenTokens > 0)
  assert.deepEqual(
    compressed.children.map((c: any) => ({ nodeId: c.nodeId, slotId: c.slotId })),
    legacyCompressed.children.map((c: any) => ({ nodeId: c.nodeId, slotId: c.slotId })),
  )
  const frozenIds = new Set(['fUser', 'fTool', 'fInner'])
  compressed.children.forEach((child: any, index: number) => {
    const legacyChild = legacyCompressed.children[index]
    if (frozenIds.has(child.nodeId)) {
      assert.deepEqual(child.body, {})
      assert.equal('children' in child, false)
      assert.equal('contentBlocks' in child, false)
      assert.equal('toolMeta' in child, false)
      assert.equal(child.slotId, legacyChild.slotId)
      assert.equal(child.estimatedTokens, legacyChild.estimatedTokens)
    } else {
      assert.deepEqual(child, legacyChild)
    }
  })
  assert.equal(compressed.children[2].body.toolPair, undefined)
  // The frozen nested container keeps its own token totals without carrying descendants.
  assert.equal(compressed.children[3].estimatedTokens, legacyCompressed.children[3].estimatedTokens)
  assert.equal(compressed.children[3].frozenTokens, legacyCompressed.children[3].frozenTokens)
  assert.equal('children' in compressed.children[3], false)

  // Detail target node keeps the recursive full tree, matching the legacy full chain node.
  assert.deepEqual(fullNode('p5').children[3].children.map((c: any) => c.nodeId), ['fiSummary', 'fiOriginal'])
})

it('implicit runtime entries stay in the directory and can anchor paging without stalling', async (t) => {
  const { manager, sessionId } = fixture(t, 'win-runtime', true)
  const state = manager.getWorkspaceViewState(sessionId, undefined, 'chat', { size: 2 })
  const window = state.chatWindow!
  assert.equal(window.total, 9)
  assert.equal(window.directory.length, 9)
  // The implicit entry is first, has no placementId, and does not shift placement indexing.
  assert.equal(window.directory[0]!.nodeId, 'n_runtime_context')
  assert.equal(window.directory[0]!.placementId, undefined)
  assert.equal(window.directory[1]!.placementId, 'p1')
  assert.deepEqual({ start: window.start, end: window.end }, { start: 7, end: 9 })
  assert.deepEqual(state.chain.map(n => n.nodeId), ['p7', 'p8'])

  // Using the implicit node's own id as an after-anchor advances into placements instead of looping.
  const after = manager.getWorkspaceViewState(sessionId, undefined, 'chat', {
    size: 3,
    afterPlacementId: 'n_runtime_context',
  })
  assert.deepEqual({ start: after.chatWindow!.start, end: after.chatWindow!.end }, { start: 1, end: 4 })
  assert.deepEqual(after.chain.map(n => n.nodeId), ['p1', 'p2', 'p3'])
  // before the first placement still yields the implicit entry (a valid page, not an empty loop).
  const before = manager.getWorkspaceViewState(sessionId, undefined, 'chat', {
    size: 3,
    beforePlacementId: 'p1',
  })
  assert.deepEqual({ start: before.chatWindow!.start, end: before.chatWindow!.end }, { start: 0, end: 1 })
  assert.deepEqual(before.chain.map(n => n.nodeId), ['n_runtime_context'])
  // A full-size window keeps the implicit entry and all placements in the chain.
  const all = manager.getWorkspaceViewState(sessionId, undefined, 'chat', { size: 9 })
  assert.equal(all.chain.length, 9)
  assert.equal(all.chain[0]!.implicit, true)
})

it('HTTP state/op window params and the detail route enforce the contract', async (t) => {
  const { manager, sessionId } = fixture(t)
  const call = routesFor(t, manager)
  const statePath = (query: string) =>
    `/api/context-os.state?sessionId=${sessionId}${query}`

  const legacy = await call(statePath('&view=chat'))
  assert.equal(legacy.status, 200)
  assert.equal(legacy.body.chatWindow, undefined)
  assert.equal(legacy.body.chain.length, 8)

  const windowed = await call(statePath('&view=chat&windowSize=4'))
  assert.equal(windowed.status, 200)
  assert.deepEqual(
    { start: windowed.body.chatWindow.start, end: windowed.body.chatWindow.end, total: windowed.body.chatWindow.total },
    { start: 4, end: 8, total: 8 },
  )
  assert.deepEqual(windowed.body.chain.map((n: any) => n.placementId), ['p5', 'p6', 'p7', 'p8'])

  const anchored = await call(statePath('&view=chat&windowSize=4&anchorPlacementId=p5'))
  assert.deepEqual(
    { start: anchored.body.chatWindow.start, end: anchored.body.chatWindow.end },
    { start: 2, end: 6 },
  )
  const before = await call(statePath('&view=chat&windowSize=4&beforePlacementId=p8'))
  assert.deepEqual({ start: before.body.chatWindow.start, end: before.body.chatWindow.end }, { start: 3, end: 7 })
  const after = await call(statePath('&view=chat&windowSize=4&afterPlacementId=p2'))
  assert.deepEqual({ start: after.body.chatWindow.start, end: after.body.chatWindow.end }, { start: 2, end: 6 })
  const invalid = await call(statePath('&view=chat&windowSize=4&anchorPlacementId=missing'))
  assert.deepEqual({ start: invalid.body.chatWindow.start, end: invalid.body.chatWindow.end }, { start: 4, end: 8 })

  // Invalid/zero windowSize and view=full ignore the window contract.
  for (const query of ['&view=chat&windowSize=0', '&view=chat&windowSize=abc', '&view=full&windowSize=4']) {
    const res = await call(statePath(query))
    assert.equal(res.status, 200)
    assert.equal(res.body.chatWindow, undefined, query)
  }

  // detail returns the full top-level node tree (including bodies deferred in the window).
  const full = await call(statePath('&view=full'))
  const fullNode = full.body.chain.find((n: any) => n.placementId === 'p3')
  const detail = await call(
    `/api/context-os.detail?sessionId=${sessionId}&placementId=p3&revision=${full.body.revision}`,
  )
  assert.equal(detail.status, 200)
  assert.equal(detail.body.sessionId, sessionId)
  assert.equal(detail.body.revision, full.body.revision)
  assert.deepEqual(detail.body.node, fullNode)
  assert.equal(detail.body.node.body.toolPair.result.content, BIG_TOOL_TEXT)

  const frozenDetail = await call(
    `/api/context-os.detail?sessionId=${sessionId}&placementId=p5&revision=${full.body.revision}`,
  )
  assert.equal(frozenDetail.status, 200)
  assert.equal(frozenDetail.body.node.placementId, 'p5')
  assert.equal(frozenDetail.body.node.children.length, 5)
  assert.equal(frozenDetail.body.node.children[1].body.text, 'frozen user original text')
  assert.ok(frozenDetail.body.node.children[2].body.toolPair)
  assert.ok(frozenDetail.body.node.children[2].toolMeta)

  const stale = await call(
    `/api/context-os.detail?sessionId=${sessionId}&placementId=p3&revision=${full.body.revision - 1}`,
  )
  assert.equal(stale.status, 409)
  assert.equal(stale.body.ok, false)
  assert.equal(stale.body.code, 'REVISION_MISMATCH')
  assert.equal(stale.body.revision, full.body.revision)

  const missingPlacement = await call(
    `/api/context-os.detail?sessionId=${sessionId}&placementId=not-there&revision=${full.body.revision}`,
  )
  assert.equal(missingPlacement.status, 404)
  assert.equal(missingPlacement.body.code, 'PLACEMENT_NOT_FOUND')

  const missingRevision = await call(`/api/context-os.detail?sessionId=${sessionId}&placementId=p3`)
  assert.equal(missingRevision.status, 400)

  // cursor.set branch write mirrors the state window params; the plain op response stays full.
  const opBody = JSON.stringify({
    sessionId,
    op: { type: 'cursor.set', cursor: { kind: 'placement', placementId: 'p5' } },
  })
  const plainOp = await call('/api/context-os.op', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: opBody,
  })
  assert.equal(plainOp.status, 200)
  assert.equal(plainOp.body.state.chatWindow, undefined)
  assert.ok(plainOp.body.state.graph)
  assert.equal(plainOp.body.state.chain.length, 5)

  const windowOp = await call(
    `/api/context-os.op?view=chat&windowSize=3&anchorPlacementId=p5`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: opBody,
    },
  )
  assert.equal(windowOp.status, 200)
  assert.equal(windowOp.body.state.graph, undefined)
  assert.deepEqual(
    { start: windowOp.body.state.chatWindow.start, end: windowOp.body.state.chatWindow.end, total: windowOp.body.state.chatWindow.total },
    { start: 2, end: 5, total: 5 },
  )
  assert.deepEqual(windowOp.body.state.chain.map((n: any) => n.placementId), ['p3', 'p4', 'p5'])
})
