import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContextWorkspaceStore } from '../src/index.ts'

test('fold occurrence target IDs retain pinned recursive summaries in model order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctxos-natural-recursion-'))
  const store = ContextWorkspaceStore.create(dir, 'recursive', 'Recursive')
  try {
    const append = (text: string, pinned = false) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: text, text, pinned }).createdId!
      return store.applyOp({ type: 'placement.append', nodeId }).createdId!
    }
    const first = append('PIN_FIRST', true)
    const hidden = append('HIDDEN_RAW')
    const last = append('PIN_LAST', true)
    store.applyOp({ type: 'range.fold', placementIds: [first, hidden], summaryTitle: 'Inner', summaryText: 'INNER_SUMMARY', foldId: 'inner' })
    store.applyOp({ type: 'node.setPinned', nodeId: store.getGraph().folds!.inner!.summaryNodeId, pinned: true })
    store.applyOp({ type: 'range.fold', targetIds: ['fold:inner', last], summaryTitle: 'Outer', summaryText: 'OUTER_SUMMARY', foldId: 'outer' })
    const text = JSON.stringify(store.materialize())
    assert.ok(text.includes('INNER_SUMMARY'))
    assert.ok(!text.includes('HIDDEN_RAW'))
    const fold = store.materialize().items.find((item) => item.foldId === 'outer')!
    const content = JSON.parse(fold.messages[0]!.content)
    assert.deepEqual(content.pinned.map((item: { text: string }) => item.text), ['INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])
    store.applyOp({ type: 'node.setPinned', nodeId: store.getGraph().folds!.outer!.summaryNodeId, pinned: true })
    const tail = append('TAIL')
    store.applyOp({ type: 'range.fold', targetIds: ['outer', tail], summaryTitle: 'Third', summaryText: 'THIRD_SUMMARY', foldId: 'third' })
    const reads: string[] = []
    const third = store.materialize({ onBodyFileRead: (id) => reads.push(id) }).items.find((item) => item.foldId === 'third')!
    const recursive = JSON.parse(third.messages[0]!.content)
    assert.deepEqual(recursive.pinned.map((item: { text: string }) => item.text), ['OUTER_SUMMARY', 'INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])
    assert.ok(reads.includes(store.getGraph().folds!.inner!.summaryNodeId))
    assert.ok(!reads.includes(store.getGraph().placements[hidden]!.nodeId))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
