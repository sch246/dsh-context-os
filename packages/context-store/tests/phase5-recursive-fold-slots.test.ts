import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContextWorkspaceStore, compileActiveView, effectiveChildren } from '../src/index.ts'

test('nested compressed groups preserve physical pin order and leave crossed branches intact', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctxos-p5-compression-slots-'))
  const store = ContextWorkspaceStore.create(dir)
  try {
    const append = (text: string, pinned = false) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: text, text, pinned }).createdId!
      return store.applyOp({ type: 'placement.append', nodeId }).createdId!
    }
    const branch = (fromPlacementId: string, text: string) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'assistant', title: text, text }).createdId!
      return store.applyOp({ type: 'placement.branch', fromPlacementId, nodeId, moveCursor: false }).createdId!
    }
    const p1 = append('first pin', true)
    const p2 = append('inner raw')
    const side1 = branch(p2, 'inner side')
    const p3 = append('second pin', true)
    const p4 = append('outer raw')
    const side2 = branch(p4, 'outer side')
    append('tail')

    const inner = store.applyOp({
      type: 'group.compress', placementIds: [p1, p2], summaryTitle: 'Inner', summaryText: 'inner summary',
      crossBranchStrategy: 'forceCompress',
    }).createdId!
    const innerId = store.getGraph().placements[inner]!.nodeId
    store.applyOp({ type: 'node.setPinned', nodeId: innerId, pinned: true })
    const original = store.getGraph()
    const outer = store.applyOp({
      type: 'group.compress', placementIds: [inner, p3, p4], summaryTitle: 'Outer', summaryText: 'outer summary',
      crossBranchStrategy: 'branchAndCompress',
    }).createdId!

    const graph = store.getGraph()
    const compiled = compileActiveView(graph)
    assert.deepEqual(compiled.entries.map(e => e.kind), ['placement', 'placement'])
    assert.equal(compiled.entries[0]?.nodeId, graph.placements[outer]?.nodeId)
    const outerGroup = graph.nodes[graph.placements[outer]!.nodeId]!
    const innerGroup = graph.nodes[innerId]!
    assert.deepEqual(outerGroup.children?.map(id => graph.nodes[id]?.title), ['Outer', 'Inner', 'second pin', 'outer raw'])
    assert.deepEqual(effectiveChildren(outerGroup), outerGroup.children?.slice(0, 3))
    assert.deepEqual(outerGroup.compression?.frozenSlotIds, outerGroup.childSlotIds?.slice(3))
    assert.deepEqual(innerGroup.children?.map(id => graph.nodes[id]?.title), ['Inner', 'first pin', 'inner raw'])
    assert.deepEqual(innerGroup.compression?.frozenSlotIds, innerGroup.childSlotIds?.slice(2))
    assert.deepEqual(graph.placements[side1], original.placements[side1])
    assert.deepEqual(graph.placements[side2], original.placements[side2])
    assert.deepEqual(store.materialize().messages.map(m => m.content), ['outer summary', 'inner summary', 'first pin', 'second pin', 'tail'])
    assert.deepEqual(store.materialize({ cursor: { kind: 'placement', placementId: side1 } }).messages.map(m => m.content), ['inner summary', 'first pin', 'inner side'])
    assert.deepEqual(store.materialize({ cursor: { kind: 'placement', placementId: side2 } }).messages.map(m => m.content), ['inner summary', 'first pin', 'second pin', 'outer raw', 'outer side'])
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
