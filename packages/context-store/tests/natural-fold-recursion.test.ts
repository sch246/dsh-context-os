import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContextWorkspaceStore } from '../src/index.ts'

test('pinned compressed groups retain recursive summaries in model order', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctxos-natural-recursion-'))
  const store = ContextWorkspaceStore.create(dir, 'recursive', 'Recursive')
  try {
    const append = (text: string, pinned = false) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: text, text, pinned }).createdId!
      const placementId = store.applyOp({ type: 'placement.append', nodeId }).createdId!
      return { nodeId, placementId }
    }
    const compress = (placementIds: string[], text: string) => {
      const placementId = store.applyOp({ type: 'group.compress', placementIds, summaryTitle: text, summaryText: text }).createdId!
      const graph = store.getGraph()
      const group = graph.nodes[graph.placements[placementId]!.nodeId]!
      return { placementId, group }
    }
    const first = append('PIN_FIRST', true)
    const hidden = append('HIDDEN_RAW')
    const outerRaw = append('OUTER_RAW')
    const last = append('PIN_LAST', true)
    const inner = compress([first.placementId, hidden.placementId], 'INNER_SUMMARY')
    store.applyOp({ type: 'node.setPinned', nodeId: inner.group.id, pinned: true })
    const outer = compress([inner.placementId, outerRaw.placementId, last.placementId], 'OUTER_SUMMARY')
    assert.deepEqual(store.materialize().messages.map(m => m.content), ['OUTER_SUMMARY', 'INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])

    store.applyOp({ type: 'node.setPinned', nodeId: outer.group.id, pinned: true })
    const tail = append('TAIL')
    compress([outer.placementId, tail.placementId], 'THIRD_SUMMARY')
    const reads: string[] = []
    const result = store.materialize({ onBodyFileRead: id => reads.push(id) })
    assert.deepEqual(result.messages.map(m => m.content), ['THIRD_SUMMARY', 'OUTER_SUMMARY', 'INNER_SUMMARY', 'PIN_FIRST', 'PIN_LAST'])
    assert.ok(reads.includes(inner.group.children![0]!))
    assert.ok(!reads.includes(hidden.nodeId))
    assert.ok(!reads.includes(outerRaw.nodeId))
    assert.ok(!reads.includes(tail.nodeId))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
