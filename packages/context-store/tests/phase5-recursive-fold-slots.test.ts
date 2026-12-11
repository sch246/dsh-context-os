import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ContextWorkspaceStore, compileActiveView } from '../src/index.ts'

function withTempWorkspace(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'ctxos-p5-fold-slots-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

test('Phase 5: compileActiveView computes afterPinnedIndex, ownerChildFoldId, and recursive pinnedChildFolds', () => {
  withTempWorkspace((dir) => {
    const store = ContextWorkspaceStore.create(dir, 'ws-p5-slots', 'Phase 5 Recursive Fold Slots')

    // Build main chain: p1(user, pinned) -> p2(assistant, fork-A) -> p3(user, pinned) -> p4(assistant, fork-B) -> p5(assistant)
    const addMsg = (kind: 'user' | 'assistant', title: string, pinned: boolean): string => {
      const n = store.applyOp({ type: 'node.create', kind, title, text: title, pinned }).createdId!
      return store.applyOp({ type: 'placement.append', nodeId: n }).createdId!
    }

    const p1 = addMsg('user', 'U1 pinned', true)
    const p2 = addMsg('assistant', 'A1 fork inner', false)
    // Add side branch off p2
    const nSide1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Side 1', text: 'side1' }).createdId!
    store.applyOp({ type: 'placement.branch', fromPlacementId: p2, nodeId: nSide1, moveCursor: false })

    const p3 = addMsg('user', 'U2 pinned', true)
    const p4 = addMsg('assistant', 'A2 fork outer', false)
    // Add side branch off p4
    const nSide2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Side 2', text: 'side2' }).createdId!
    store.applyOp({ type: 'placement.branch', fromPlacementId: p4, nodeId: nSide2, moveCursor: false })

    const p5 = addMsg('assistant', 'A3 tail', false)

    // 1. Fold [p1, p2] into innerFold, then PIN innerFold's summary node!
    store.applyOp({
      type: 'range.fold',
      placementIds: [p1, p2],
      summaryTitle: 'Inner Pinned Fold',
      summaryText: 'Inner summary',
      foldId: 'f_inner',
    })
    const graphAfterInner = store.getGraph()
    const innerSummaryNodeId = graphAfterInner.folds!['f_inner']!.summaryNodeId
    store.applyOp({ type: 'node.setPinned', nodeId: innerSummaryNodeId, pinned: true })

    // 2. Fold [f_inner, p3, p4] into outerFold!
    store.applyOp({
      type: 'range.fold',
      placementIds: [p3, p4],
      foldIds: ['f_inner'],
      targetIds: ['f_inner', p3, p4],
      summaryTitle: 'Outer Fold',
      summaryText: 'Outer summary',
      foldId: 'f_outer',
    })

    const graph = store.getGraph()
    const compiled = compileActiveView(graph)
    const outerEntry = compiled.entries.find((e) => e.kind === 'fold' && e.foldId === 'f_outer')
    assert.ok(outerEntry && outerEntry.kind === 'fold', 'expected outer fold entry in compiled active view')

    // pinnedOrder should contain [ { kind: 'fold', foldId: 'f_inner' }, { kind: 'placement', placementId: p3 } ]
    assert.deepEqual(outerEntry.state.pinnedOrder, [
      { kind: 'fold', foldId: 'f_inner' },
      { kind: 'placement', placementId: p3 },
    ])

    // pinnedChildFolds should include f_inner with its own pinned p1 and crossed branch p2 at afterPinnedIndex=0
    assert.equal(outerEntry.state.pinnedChildFolds?.length, 1)
    const innerState = outerEntry.state.pinnedChildFolds![0]!
    assert.equal(innerState.foldId, 'f_inner')
    assert.deepEqual(innerState.pinnedOrder, [{ kind: 'placement', placementId: p1 }])
    assert.equal(innerState.crossedBranchPoints.length, 1)
    assert.equal(innerState.crossedBranchPoints[0]!.forkPlacementId, p2)
    assert.equal(innerState.crossedBranchPoints[0]!.afterPinnedIndex, 0)

    // outer crossedBranchPoints should include BOTH p2 (ownerChildFoldId='f_inner', afterPinnedIndex=0)
    // and p4 (no ownerChildFoldId, afterPinnedIndex=1 after p3)
    const cpInner = outerEntry.state.crossedBranchPoints.find((c) => c.forkPlacementId === p2)
    const cpOuter = outerEntry.state.crossedBranchPoints.find((c) => c.forkPlacementId === p4)
    assert.ok(cpInner, 'expected inner fork p2 in outer crossedBranchPoints')
    assert.equal(cpInner.ownerChildFoldId, 'f_inner')
    assert.equal(cpInner.afterPinnedIndex, 0)

    assert.ok(cpOuter, 'expected outer fork p4 in outer crossedBranchPoints')
    assert.equal(cpOuter.ownerChildFoldId, undefined)
    assert.equal(cpOuter.afterPinnedIndex, 1)

    // coveredPlacementIds records all 4 surviving placements in topological order
    assert.deepEqual(outerEntry.state.coveredPlacementIds, [p1, p2, p3, p4])
    assert.equal(outerEntry.state.commitTipPlacementId, p5)
  })
})
