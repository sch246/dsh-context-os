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
import { createContextTools } from '../src/tools.ts'
import { renderAskMap } from '../src/ask-map.ts'

const sessionId = 'session'
const time = { createdAt: 1, updatedAt: 1 }
const largeOriginal = 'x'.repeat(3999) + '🐈' + '尾'.repeat(4010)

function fixture(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'context-os-group-tools-'))
  const manager = new DshContextManager(dir)
  t.after(() => {
    manager.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const tools = new Map(createContextTools(manager).map((tool) => [tool.name, tool]))
  const execute = (name: string, args: object, id = sessionId) => {
    const tool = tools.get(name)
    assert.ok(tool, name)
    return tool.execute(args as never, { agent: { session: { id } } })
  }
  return { manager, execute }
}

function seedFrozen(manager: DshContextManager, id = sessionId) {
  const node = (id: string, kind: ContextNodeMeta['kind'], fields: Partial<ContextNodeMeta> = {}): ContextNodeMeta => ({
    id, kind, title: id, ...time, ...fields,
  })
  const graph: ContextWorkspaceGraph = {
    id, title: id, version: CONTEXT_GRAPH_VERSION, revision: 1, nextSlotSeq: 18,
    activeCursor: { kind: 'placement', placementId: 'main' },
    placements: {
      main: { id: 'main', nodeId: 'outer', parentId: null, slotId: 'c11', createdAt: 1 },
      sibling: { id: 'sibling', nodeId: 'other', parentId: null, slotId: 'c12', createdAt: 2 },
    },
    slices: {},
    nodes: {
      outer: node('outer', 'container', {
        children: ['summary', 'large', 'visible', 'inner', 'tool'], childSlotIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
        compression: { summarySlotId: 'c1', frozenSlotIds: ['c5', 'c2', 'c4'] },
      }),
      other: node('other', 'container', {
        children: ['otherSummary', 'otherOriginal'], childSlotIds: ['c9', 'ca'],
        compression: { summarySlotId: 'c9', frozenSlotIds: ['ca'] },
      }),
      inner: node('inner', 'container', {
        children: ['innerSummary', 'innerOriginal'], childSlotIds: ['c6', 'c7'],
        compression: { summarySlotId: 'c6', frozenSlotIds: ['c7'] },
      }),
      large: node('large', 'assistant', { bodyFile: 'nodes/large.md' }),
      summary: node('summary', 'context', { inlineText: 'Current summary' }),
      innerSummary: node('innerSummary', 'context', { inlineText: 'Historic inner summary' }),
      innerOriginal: node('innerOriginal', 'user', { inlineText: 'Historic nested original' }),
      otherSummary: node('otherSummary', 'context', { inlineText: 'Other summary' }),
      otherOriginal: node('otherOriginal', 'user', { inlineText: 'Other original' }),
      visible: node('visible', 'user', { inlineText: 'Current pinned text', pinned: true }),
      tool: node('tool', 'tool-pair', { bodyFile: 'nodes/tool.tool.json' }),
    },
  }
  const bodies = new Map<string, LoadedNodeContent>([
    ['large', { text: largeOriginal }],
    ['tool', { toolPair: {
      call: { callId: 'old_call', name: 'old_tool', arguments: '{"key":"old arguments"}' },
      result: { callId: 'old_call', name: 'old_tool', content: 'old output' },
    } }],
  ])
  SqliteContextBackend.create(manager.getWorkspaceDir(id), graph, bodies).close()
  return manager.getStore(id)
}

interface ReadPage {
  rows: Array<{ index: number; slotId: string; text: string; truncated: boolean; readTarget?: { placementId: string; childSlotPath: string[] } }>
  total: number
  nextCursor: string | null
}

it('annotates a retained child by physical index without listing frozen siblings', t => {
  const { manager } = fixture(t)
  seedFrozen(manager)
  const ask = renderAskMap(manager.inspectContextMap(sessionId).data, [
    { placementIds: ['main'], childIndexPath: [2], label: 'REMOVE' },
  ])
  assert.equal(ask, [
    '[c11] main container "outer"',
    '  KEEP [c1] main[0] context "summary"',
    '  REMOVE [c3] main[2] user "Current pinned text"',
  ].join('\n'))
})

it('reads physical frozen order with resumable text and nested targets while leaving context intact', async (t) => {
  const { manager, execute } = fixture(t)
  const store = seedFrozen(manager)
  const before = store.getGraph()
  const map = await execute('context_map', {})
  const { rows: mapRows } = map.data as { rows: Array<{ compression?: { frozenCount: number; target: object } }> }
  const group = mapRows.find((row) => row.compression)
  assert.equal(group?.compression?.frozenCount, 3)
  assert.match(map.text, /context_read_frozen placementId=main/)
  assert.doesNotMatch(map.text, /\| (inner|tool|large) \|/)
  const first = await execute('context_read_frozen', group!.compression!.target)
  const firstPage = first.data as ReadPage
  assert.equal(firstPage.total, 3)
  assert.deepEqual(firstPage.rows.map((row) => [row.index, row.slotId, row.truncated]), [[1, 'c2', true]])
  assert.equal(firstPage.rows[0]?.text, 'x'.repeat(3999))
  assert.deepEqual(store.getGraph(), before)
  assert.doesNotMatch(first.text, /Current summary|Current pinned text|Other original/)

  // Normal continuation adds a context record between model tool calls.
  store.applyOps([
    { type: 'node.create', id: 'new', kind: 'note', title: 'New entry' },
    { type: 'placement.append', nodeId: 'new' },
  ])
  const withAppend = store.getGraph()
  const rows = [...firstPage.rows]
  let cursor = firstPage.nextCursor
  while (cursor !== null) {
    const page = (await execute('context_read_frozen', { placementId: 'main', cursor })).data as ReadPage
    assert.notEqual(page.nextCursor, cursor)
    rows.push(...page.rows)
    cursor = page.nextCursor
  }
  assert.equal(rows.filter((row) => row.slotId === 'c2').map((row) => row.text).join(''), largeOriginal)
  assert.deepEqual([...new Set(rows.map((row) => row.slotId))], ['c2', 'c4', 'c5'])
  const nestedTarget = rows.find((row) => row.slotId === 'c4')?.readTarget
  assert.deepEqual(nestedTarget, { placementId: 'main', childSlotPath: ['c4'] })
  const nested = (await execute('context_read_frozen', nestedTarget!)).data as ReadPage
  assert.deepEqual(nested.rows.map((row) => row.text), ['Historic inner summary', 'Historic nested original'])
  const toolRecord = JSON.parse(rows.find((row) => row.slotId === 'c5')!.text)
  assert.equal(toolRecord.recordedCall.arguments, '{"key":"old arguments"}')
  assert.equal(toolRecord.recordedResult.content, 'old output')
  assert.deepEqual(store.getGraph(), withAppend)
  assert.doesNotMatch(JSON.stringify(store.materialize().messages), /Historic|old output|x{20}/)
  const historicalSearch = await execute('context_search', { query: 'Historic nested original', scope: 'all' })
  assert.match(historicalSearch.text, /\[inactive\].*c7:frozen@main:current/)
  const activeSearch = await execute('context_search', { query: 'Historic nested original', scope: 'active' })
  assert.match(activeSearch.text, /No matches/)
  const offBranchSearch = await execute('context_search', { query: 'Other original' })
  assert.match(offBranchSearch.text, /\[inactive\].*ca:frozen@sibling:other/)
})

it('rejects stale, foreign, omitted, and off-branch frozen positions', async (t) => {
  const { manager, execute } = fixture(t)
  const store = seedFrozen(manager)
  seedFrozen(manager, 'another-session')
  const { nextCursor } = (await execute('context_read_frozen', { placementId: 'main' })).data as ReadPage
  assert.ok(nextCursor)
  await assert.rejects(execute('context_read_frozen', { placementId: 'main', cursor: nextCursor }, 'another-session'), /stale or invalid/)
  await assert.rejects(execute('context_read_frozen', { placementId: 'main', cursor: nextCursor, offset: 1 }), /either cursor or offset/)
  await assert.rejects(execute('context_read_frozen', { placementId: 'main', childSlotPath: ['missing'] }), /stale or ambiguous/)
  await assert.rejects(execute('context_read_frozen', { placementId: 'sibling' }), /not on the active branch/)
  await assert.rejects(execute('context_read_frozen', { placementId: 'main' }, 'missing-session'), /No ContextOS workspace/)
  assert.equal(manager.hasWorkspace('missing-session'), false)
  await execute('context_omit', { placementId: 'main' })
  await assert.rejects(execute('context_read_frozen', { placementId: 'main' }), /omitted/)
  await execute('context_restore', { placementId: 'main' })
  await execute('context_switch', { placementId: 'sibling' })
  await assert.rejects(execute('context_read_frozen', { placementId: 'main', cursor: nextCursor }), /not on the active branch/)
  assert.deepEqual(store.getActiveCursor(), { kind: 'placement', placementId: 'sibling' })
})

it('blocks writes and new branch or slice mounts of frozen originals', async (t) => {
  const { manager, execute } = fixture(t)
  const store = seedFrozen(manager)
  const before = store.getGraph()
  await execute('context_map', {})
  const writes = [
    ['context_edit', { nodeId: 'innerOriginal', text: 'changed' }],
    ['context_edit', { nodeId: 'large', placementId: 'main', text: 'changed' }],
    ['context_pin', { nodeId: 'innerOriginal', pinned: true }],
    ['context_prune_tool', { nodeId: 'tool', callId: 'old_call', content: 'changed' }],
    ['context_branch', { fromPlacementId: 'main', nodeId: 'innerOriginal' }],
    ['context_slice', { action: 'create', title: 'Mount history', nodeIds: ['innerOriginal'] }],
    ['context_unfold', { placementId: 'main', childSlotPath: ['c4'] }],
    ['context_fold', { start: 'c7', end: 'c7', summaryTitle: 'new', summaryText: 'changed' }],
  ] as const
  for (const [name, args] of writes) await assert.rejects(execute(name, args), /frozen/i, name)
  assert.deepEqual(store.getGraph(), before)
  await execute('context_edit', { nodeId: 'summary', text: 'Edited live summary' })
  assert.match(JSON.stringify(store.materialize().messages), /Edited live summary/)
})

it('folds known slots without a prior map and restores the original members in place', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'original', kind: 'assistant', title: 'Original', text: 'Original text' },
    { type: 'node.create', id: 'pinned', kind: 'user', title: 'Pinned', text: 'Pinned text', pinned: true },
    { type: 'placement.append', id: 'original-position', nodeId: 'original' },
    { type: 'placement.append', id: 'pinned-position', nodeId: 'pinned' },
  ])
  const positions = store.getGraph().placements
  const folded = await execute('context_fold', {
    start: positions['original-position']!.slotId, end: positions['pinned-position']!.slotId, summaryTitle: 'Summary', summaryText: 'Summary marker',
  })
  const result = folded.data as { frozenCount: number; target: { placementId: string; childSlotPath: string[] } }
  assert.equal(result.frozenCount, 1)
  assert.deepEqual(result.target.childSlotPath, [])
  const effective = JSON.stringify(store.materialize().messages)
  assert.match(effective, /Summary marker/)
  assert.match(effective, /Pinned text/)
  assert.doesNotMatch(effective, /Original text/)
  const page = (await execute('context_read_frozen', result.target)).data as ReadPage
  assert.deepEqual(page.rows.map((row) => row.text), ['Original text'])
  const unfolded = await execute('context_unfold', result.target)
  assert.equal((unfolded.data as { restoredCount: number }).restoredCount, 1)
  assert.match(JSON.stringify(store.materialize().messages), /Original text.+Pinned text/)
  assert.doesNotMatch(JSON.stringify(store.materialize().messages), /Summary marker/)
  await assert.rejects(execute('context_read_frozen', result.target), /no frozen members|not on the active branch/)
})


it('resolves nested slot selections and returns the exact location for reading and dissolving', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'a', kind: 'assistant', title: 'A', text: 'Nested original A' },
    { type: 'node.create', id: 'b', kind: 'assistant', title: 'B', text: 'Nested original B' },
    { type: 'node.create', id: 'inner', kind: 'container', title: 'Inner', children: ['a', 'b'] },
    { type: 'node.create', id: 'outer', kind: 'container', title: 'Outer', children: ['inner'] },
    { type: 'placement.append', id: 'outer-placement', nodeId: 'outer' },
  ])
  const graph = store.getGraph()
  const input = {
    start: graph.nodes.inner!.childSlotIds![0],
    end: graph.nodes.inner!.childSlotIds![1],
    summaryTitle: 'Summary',
    summaryText: 'Nested summary',
  }
  await execute('context_map', {})
  await assert.rejects(execute('context_fold', { ...input, end: 'stale' }), /ambiguous/)
  await assert.rejects(execute('context_fold', { ...input, start: graph.nodes.outer!.childSlotIds![0] }), /same parent/)
  assert.deepEqual(store.getGraph(), graph)
  const result = (await execute('context_fold', input)).data as {
    target: { placementId: string; childSlotPath: string[] }
  }
  assert.equal(result.target.placementId, 'outer-placement')
  assert.equal(result.target.childSlotPath.length, 2)
  const page = (await execute('context_read_frozen', result.target)).data as ReadPage
  assert.deepEqual(page.rows.map((row) => row.text), ['Nested original A', 'Nested original B'])
  const unfolded = await execute('context_unfold', { ...result.target, dissolve: true })
  assert.deepEqual(unfolded.data, { ok: true, restoredCount: 2, dissolved: true })
  const restored = JSON.stringify(store.materialize().messages)
  assert.match(restored, /Nested original A.+Nested original B/)
  assert.doesNotMatch(restored, /Nested summary/)
})

it('requires an explicit branching choice when compressing shared history', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'original', kind: 'assistant', title: 'Original', text: 'Shared original' },
    { type: 'node.create', id: 'tail', kind: 'user', title: 'Tail', text: 'Active tail' },
    { type: 'node.create', id: 'other', kind: 'user', title: 'Other', text: 'Other tail' },
    { type: 'placement.append', id: 'middle', nodeId: 'original' },
    { type: 'placement.append', id: 'active-tail', nodeId: 'tail' },
    { type: 'placement.branch', id: 'other-tail', fromPlacementId: 'middle', nodeId: 'other', moveCursor: false },
  ])
  await execute('context_map', {})
  const slot = store.getGraph().placements.middle!.slotId
  const input = { start: slot, end: slot, summaryTitle: 'Summary', summaryText: 'Branch summary' }
  const graph = store.getGraph()
  await assert.rejects(execute('context_fold', input), /branch/i)
  assert.deepEqual(store.getGraph(), graph)
  await execute('context_fold', { ...input, branch: true })
  const active = JSON.stringify(store.materialize().messages)
  assert.match(active, /Branch summary.+Active tail/)
  assert.doesNotMatch(active, /Shared original|Other tail/)
  await execute('context_switch', { placementId: 'other-tail' })
  const other = JSON.stringify(store.materialize().messages)
  assert.match(other, /Shared original.+Other tail/)
  assert.doesNotMatch(other, /Branch summary|Active tail/)
})

it('folds both endpoints and every intervening occurrence in physical order despite later appends', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'item', kind: 'assistant', title: 'Item', text: 'Repeated' },
    { type: 'node.create', id: 'gap', kind: 'assistant', title: 'Middle', text: 'Middle' },
    { type: 'placement.append', id: 'first', nodeId: 'item' },
    { type: 'placement.append', id: 'last', nodeId: 'item' },
    { type: 'placement.insertAfter', afterPlacementId: 'first', nodeId: 'gap' },
  ])
  const { first, last } = store.getGraph().placements
  const input = { start: first!.slotId, end: last!.slotId, summaryTitle: 'Test', summaryText: 'Both ends' }
  await execute('context_map', {})
  await execute('context_map', { tail: 1 })
  store.applyOp({ type: 'placement.append', id: 'tail', nodeId: 'gap' })
  const before = store.getGraph()
  await assert.rejects(execute('context_fold', { ...input, start: input.end, end: input.start }), /order/)
  await assert.rejects(execute('context_fold', { ...input, placementIds: ['first'] }), /ID lists/)
  assert.deepEqual(store.getGraph(), before)
  const { target } = (await execute('context_fold', input)).data as { target: object }
  const page = (await execute('context_read_frozen', target)).data as ReadPage
  assert.deepEqual(page.rows.map(row => row.text), ['Repeated', 'Middle', 'Repeated'])
  assert.match(JSON.stringify(store.materialize().messages), /Both ends.+Middle/)
})

it('folds a filtered range including short rows and detects edits to them', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'long', kind: 'assistant', title: 'Long', text: 'large '.repeat(4000) },
    { type: 'node.create', id: 'short', kind: 'assistant', title: 'Short', text: 'Short message' },
    { type: 'placement.append', id: 'first', nodeId: 'long' },
    { type: 'placement.append', id: 'middle', nodeId: 'short' },
    { type: 'placement.append', id: 'last', nodeId: 'long' },
  ])
  const filters = { includeOmitted: false, minTokens: 2000, tail: 35 }
  const { rows } = (await execute('context_map', filters)).data as { rows: Array<{ slotId: string }> }
  assert.equal(rows.length, 2)
  const input = { start: rows[0]!.slotId, end: rows[1]!.slotId, summaryTitle: 'Test', summaryText: 'All three' }
  await execute('context_edit', { nodeId: 'short', text: 'Edited middle' })
  const changed = store.getGraph()
  await assert.rejects(execute('context_fold', input), /range changed/)
  assert.deepEqual(store.getGraph(), changed)
  await execute('context_map', filters)
  const result = (await execute('context_fold', input)).data as { frozenCount: number; target: object }
  assert.equal(result.frozenCount, 3)
  const active = JSON.stringify(store.materialize().messages)
  assert.match(active, /All three/)
  assert.doesNotMatch(active, /Edited middle|large /)
  await execute('context_unfold', result.target)
  assert.match(JSON.stringify(store.materialize().messages), /large .+Edited middle.+large /)
})

it('rejects changed or hidden interiors without touching the workspace', async (t) => {
  const { manager, execute } = fixture(t)
  const store = manager.getStore(sessionId)
  store.applyOps([
    { type: 'node.create', id: 'a', kind: 'assistant', title: 'A', text: 'Original' },
    { type: 'node.create', id: 'b', kind: 'assistant', title: 'B', text: 'Inserted' },
    { type: 'placement.append', id: 'first', nodeId: 'a' },
    { type: 'placement.append', id: 'last', nodeId: 'a' },
  ])
  const { first, last } = store.getGraph().placements
  const input = { start: first!.slotId, end: last!.slotId, summaryTitle: 'Test', summaryText: 'Stale' }
  await execute('context_map', {})
  const inserted = store.applyOp({ type: 'placement.insertAfter', afterPlacementId: 'first', nodeId: 'b' }).createdId!
  const changed = store.getGraph()
  await assert.rejects(execute('context_fold', input), /range changed/)
  assert.deepEqual(store.getGraph(), changed)
  await execute('context_map', {})
  await execute('context_edit', { nodeId: 'b', text: 'Updated body' })
  await assert.rejects(execute('context_fold', input), /range changed/)
  await execute('context_omit', { placementId: inserted })
  await execute('context_map', {})
  const hidden = store.getGraph()
  await assert.rejects(execute('context_fold', input), /omitted/)
  assert.deepEqual(store.getGraph(), hidden)
})
