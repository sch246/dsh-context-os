import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContextWorkspaceStore, compileActiveView, effectiveChildren } from '../src/index.ts'

function withRecursiveStore(
  prefix: string,
  fn: (ctx: {
    store: ContextWorkspaceStore
    append: (text: string, pinned?: boolean) => { nodeId: string; placementId: string }
    branch: (fromPlacementId: string, text: string) => string
    compress: (
      placementIds: string[],
      title: string,
      text?: string,
      crossBranchStrategy?: 'forceCompress' | 'branchAndCompress',
    ) => { placementId: string; groupId: string }
  }) => void,
): void {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  const store = ContextWorkspaceStore.create(dir, 'recursive', 'Recursive')
  try {
    const append = (text: string, pinned = false) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: text, text, pinned }).createdId!
      const placementId = store.applyOp({ type: 'placement.append', nodeId }).createdId!
      return { nodeId, placementId }
    }
    const branch = (fromPlacementId: string, text: string) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'assistant', title: text, text }).createdId!
      return store.applyOp({ type: 'placement.branch', fromPlacementId, nodeId, moveCursor: false }).createdId!
    }
    const compress = (
      placementIds: string[],
      title: string,
      text = title,
      crossBranchStrategy?: 'forceCompress' | 'branchAndCompress',
    ) => {
      const placementId = store.applyOp({
        type: 'group.compress',
        placementIds,
        summaryTitle: title,
        summaryText: text,
        ...(crossBranchStrategy ? { crossBranchStrategy } : {}),
      }).createdId!
      const groupId = store.getGraph().placements[placementId]!.nodeId
      return { placementId, groupId }
    }
    fn({ store, append, branch, compress })
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

test('nested compressed groups preserve physical pin order, frozen slots, and crossed branch materialization', () => {
  withRecursiveStore('ctxos-recursive-slots-', ({ store, append, branch, compress }) => {
    const p1 = append('first pin', true).placementId
    const p2 = append('inner raw').placementId
    const side1 = branch(p2, 'inner side')
    const p3 = append('second pin', true).placementId
    const p4 = append('outer raw').placementId
    const side2 = branch(p4, 'outer side')
    append('tail')

    const inner = compress([p1, p2], 'Inner', 'inner summary', 'forceCompress')
    store.applyOp({ type: 'node.setPinned', nodeId: inner.groupId, pinned: true })
    const original = store.getGraph()
    const outer = compress([inner.placementId, p3, p4], 'Outer', 'outer summary', 'branchAndCompress')

    const graph = store.getGraph()
    const compiled = compileActiveView(graph)
    assert.deepEqual(compiled.entries.map((e) => e.kind), ['placement', 'placement'])
    assert.equal(compiled.entries[0]?.nodeId, outer.groupId)
    const outerGroup = graph.nodes[outer.groupId]!
    const innerGroup = graph.nodes[inner.groupId]!
    assert.deepEqual(outerGroup.children?.map((id) => graph.nodes[id]?.title), ['Outer', 'Inner', 'second pin', 'outer raw'])
    assert.deepEqual(effectiveChildren(outerGroup), outerGroup.children?.slice(0, 3))
    assert.deepEqual(outerGroup.compression?.frozenSlotIds, outerGroup.childSlotIds?.slice(3))
    assert.deepEqual(innerGroup.children?.map((id) => graph.nodes[id]?.title), ['Inner', 'first pin', 'inner raw'])
    assert.deepEqual(innerGroup.compression?.frozenSlotIds, innerGroup.childSlotIds?.slice(2))
    assert.deepEqual(graph.placements[side1], original.placements[side1])
    assert.deepEqual(graph.placements[side2], original.placements[side2])
    assert.deepEqual(store.materialize().messages.map((m) => m.content), ['outer summary', 'inner summary', 'first pin', 'second pin', 'tail'])
    assert.deepEqual(
      store.materialize({ cursor: { kind: 'placement', placementId: side1 } }).messages.map((m) => m.content),
      ['inner summary', 'first pin', 'inner side'],
    )
    assert.deepEqual(
      store.materialize({ cursor: { kind: 'placement', placementId: side2 } }).messages.map((m) => m.content),
      ['inner summary', 'first pin', 'second pin', 'outer raw', 'outer side'],
    )
  })
})

test('three-level pinned compressed groups retain recursive summaries and skip reading hidden frozen bodies', () => {
  withRecursiveStore('ctxos-recursive-reads-', ({ store, append, compress }) => {
    const first = append('PIN_FIRST', true)
    const hidden = append('HIDDEN_RAW')
    const outerRaw = append('OUTER_RAW')
    const last = append('PIN_LAST', true)

    const inner = compress([first.placementId, hidden.placementId], 'INNER_SUMMARY')
    store.applyOp({ type: 'node.setPinned', nodeId: inner.groupId, pinned: true })
    const outer = compress([inner.placementId, outerRaw.placementId, last.placementId], 'OUTER_SUMMARY')
    assert.deepEqual(store.materialize().messages.map((m) => m.content), ['OUTER_SUMMARY', 'INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])

    store.applyOp({ type: 'node.setPinned', nodeId: outer.groupId, pinned: true })
    const tail = append('TAIL')
    compress([outer.placementId, tail.placementId], 'THIRD_SUMMARY')
    const reads: string[] = []
    const result = store.materialize({ onBodyFileRead: (id) => reads.push(id) })
    assert.deepEqual(result.messages.map((m) => m.content), ['THIRD_SUMMARY', 'OUTER_SUMMARY', 'INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])
    const innerGroup = store.getGraph().nodes[inner.groupId]!
    assert.ok(reads.includes(innerGroup.children![0]!))
    assert.ok(!reads.includes(hidden.nodeId))
    assert.ok(!reads.includes(outerRaw.nodeId))
    assert.ok(!reads.includes(tail.nodeId))
  })
})
