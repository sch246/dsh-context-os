import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshContextManager } from '../src/manager.ts'

test('compression survives reopen; map and summary exclude frozen content, all-scope search identifies it', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'r5-scope-'))
  const sid = 'scope-test'
  let manager = new DshContextManager(root)
  t.after(() => {
    manager.closeSession(sid)
    assert.equal(realpathSync(root), root)
    rmSync(root, { recursive: true })
  })
  const store = manager.getStore(sid)
  const placementIds: string[] = []
  for (const text of ['hiddenzebra987', 'shownkoala987', 'hiddenfinch987']) {
    store.applyOp({ type: 'node.create', kind: 'context', title: text, text, pinned: text === 'shownkoala987' })
    const node = Object.values(store.getGraph().nodes).find(n => n.title === text)!
    store.applyOp({ type: 'placement.append', nodeId: node.id })
    const cursor = store.getGraph().activeCursor
    assert.equal(cursor.kind, 'placement')
    placementIds.push(cursor.placementId)
  }
  const plan = manager.previewCompression(sid, { placementIds })
  assert.equal(plan.frozenCount, 2)
  assert.equal(plan.retainedCount, 1)
  store.applyOp({ type: 'group.compress', placementIds, summaryTitle: 'Animals', summaryText: 'summaryowl987' }, { expectedRevision: plan.revision })
  manager.closeSession(sid)
  manager = new DshContextManager(root)
  const cursor = manager.getStore(sid).getGraph().activeCursor
  assert.equal(cursor.kind, 'placement')
  const pid = cursor.placementId
  assert.throws(() => manager.previewCompression(sid, { placementIds: [pid], expectedRevision: plan.revision }), /更新/)
  const map = manager.inspectContextMap(sid).text
  assert.match(map, /frozen:2.*context_read_frozen/)
  assert.doesNotMatch(map, /hiddenzebra987|hiddenfinch987/)
  const prompt = JSON.stringify(manager.buildSummarizeMessages(sid, [pid]).messages)
  assert.match(prompt, /summaryowl987/)
  assert.match(prompt, /shownkoala987/)
  assert.doesNotMatch(prompt, /hiddenzebra987|hiddenfinch987/)
  const hit = manager.searchContext(sid, 'hiddenzebra987', { scope: 'all' })
  assert.match(hit.text, /frozen@/)
  assert.equal(hit.data.hits[0]?.inActiveView, false)
  assert.equal(manager.searchContext(sid, 'hiddenzebra987', { scope: 'active' }).data.total, 0)
  manager.getStore(sid).applyOp({ type: 'group.decompress', placementId: pid })
  assert.equal(manager.searchContext(sid, 'hiddenzebra987', { scope: 'active' }).data.total, 1)
})

test('nested preview, summary and write agree on the last occurrence of A in A B A', t => {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'r5-occurrence-'))
  const manager = new DshContextManager(root)
  const sid = 'repeat'
  t.after(() => {
    manager.closeSession(sid)
    assert.equal(realpathSync(root), root)
    rmSync(root, { recursive: true })
  })
  const store = manager.getStore(sid)
  const nodeId = (title: string) => Object.values(store.getGraph().nodes).find(n => n.title === title)!.id
  for (const text of ['repeat-body', 'unique-body']) {
    store.applyOp({ type: 'node.create', kind: 'context', title: text, text, pinned: false })
  }
  const a = nodeId('repeat-body')
  const b = nodeId('unique-body')
  store.applyOp({ type: 'node.create', kind: 'container', title: 'probe', children: [a, b, a] })
  store.applyOp({ type: 'placement.append', nodeId: nodeId('probe') })
  const cursor = store.getGraph().activeCursor
  assert.equal(cursor.kind, 'placement')
  const ownerPlacementId = cursor.placementId
  const selection = { ownerPlacementId, containerPath: [], childSteps: [{ index: 2, expectedNodeId: a }] }
  const plan = manager.previewCompression(sid, selection)
  assert.equal(plan.frozenCount, 1)
  const { messages } = manager.buildSummarizeMessages(sid, selection, '保留原始数值')
  const task = messages.at(-1)!.content[0]!.text as string
  assert.match(task, /KEEP .*\[1\] context "unique-body"/)
  assert.match(task, /REMOVE .*\[2\] context "repeat-body"/)
  assert.match(task, /保留原始数值$/)
  assert.throws(() => manager.previewCompression(sid, { ...selection, childSteps: [{ index: 1, expectedNodeId: a }] }))
  store.applyOp({ ...selection, type: 'group.compress', summaryTitle: 'third', summaryText: 'third-only' }, { expectedRevision: plan.revision })
  const graph = store.getGraph()
  const owner = graph.nodes[graph.placements[ownerPlacementId]!.nodeId]!
  assert.deepEqual(owner.children!.slice(0, 2), [a, b])
  assert.ok(graph.nodes[owner.children![2]!]!.compression)
  assert.equal(graph.nodes[owner.children![2]!]!.pinned, true)
  assert.ok(!owner.pinned)
  assert.deepEqual(store.materialize().messages.map(m => m.content), ['repeat-body', 'unique-body', 'third-only'])
})
