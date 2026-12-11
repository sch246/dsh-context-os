import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import {
  ContextWorkspaceStore, CrossBranchDeleteConfirmError, validateWorkspaceGraph,
  resolveActiveFoldIds, resolveEffectiveViewVersionId, findInheritablePrefixViewVersion,
  planRemoveRangeInGraph, isFoldCoveredByChain,
} from '../src/index.ts'

function fixture(fn: (s: ContextWorkspaceStore) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'context-p4-regression-'))
  const s = ContextWorkspaceStore.create(dir)
  try { fn(s) } finally { s.close(); rmSync(dir, { recursive: true, force: true }) }
}
function append(s: ContextWorkspaceStore, title: string, parentId?: string, pinned = false) {
  const nodeId = s.applyOp({ type: 'node.create', kind: 'assistant', title, text: title, pinned }).createdId!
  const id = s.applyOp({ type: 'placement.append', nodeId, ...(parentId ? { parentId } : {}) }).createdId!
  return id
}
function fold(s: ContextWorkspaceStore, ids: string[], title: string) {
  return s.applyOp({ type: 'range.fold', placementIds: ids, summaryTitle: title, summaryText: title }).createdId!
}
function activeFolds(s: ContextWorkspaceStore) {
  const g = s.getGraph()
  return [...resolveActiveFoldIds(g, resolveEffectiveViewVersionId(g, g.activeCursor))]
}
function check(s: ContextWorkspaceStore, folds: string[]) {
  assert.deepEqual(activeFolds(s).sort(), [...folds].sort())
  assert.doesNotThrow(() => validateWorkspaceGraph(s.getGraph()))
  for (const e of s.getCompiledActiveView().entries) {
    if (e.kind === 'fold') assert.equal(e.state.missingSourceCount, 0)
  }
}

for (const entry of ['edit.branch', 'edit.cloneBranch', 'edit.replaceSubtree', 'group.branch', 'group.cloneBranch', 'group.replaceSubtree', 'placement.branch', 'insert.drop', 'insert.end', 'insert.siblings', 'cow'] as const) {
  it(`P4-2 single fold survives ${entry} and projects sources at the same position`, () => fixture((s) => {
    const r = append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a')
    if (entry === 'insert.siblings' || entry === 'cow') {
      append(s, 'side', entry === 'cow' ? a : v)
      s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a } })
    }
    const f = fold(s, [u, v], 'summary')
    const vv = s.getBranchHead(a)!.viewVersionId
    const commitCount = Object.keys(s.getGraph().viewCommits ?? {}).length
    if (entry.startsWith('edit.')) {
      s.applyOp({ type: 'placement.editAction', placementId: a, mode: entry.split('.')[1] as 'branch' | 'cloneBranch' | 'replaceSubtree', text: 'changed' })
    } else if (entry.startsWith('group.')) {
      s.applyOp({ type: 'group.commitDraft', placementId: a, mode: entry.split('.')[1] as 'branch' | 'cloneBranch' | 'replaceSubtree', draft: { kind: 'assistant', title: 'edited', text: 'changed' } })
    } else if (entry === 'cow') {
      s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'save', text: 'changed' })
    } else {
      const nodeId = s.applyOp({ type: 'node.create', kind: 'assistant', title: 'new', text: 'new' }).createdId!
      if (entry === 'placement.branch') s.applyOp({ type: 'placement.branch', fromPlacementId: v, nodeId })
      else s.applyOp({ type: 'placement.insertAfter', afterPlacementId: entry === 'insert.end' ? a : v, nodeId, keepTail: entry !== 'insert.drop' })
    }
    check(s, [f])
    const g = s.getGraph()
    assert.equal(resolveEffectiveViewVersionId(g, g.activeCursor), vv)
    assert.equal(Object.keys(g.viewCommits ?? {}).length, commitCount, 'whole-view inheritance adds no commits')
    assert.deepEqual(s.getCompiledActiveView().entries.slice(0, 2).map((e) => e.kind === 'placement' ? e.placementId : e.foldId), [r, f])
    assert.equal(s.materialize({ cursor: { kind: 'placement', placementId: a } }).items[1]?.foldId, f)
    assert.equal(findInheritablePrefixViewVersion(g, new Set([r, u, v]), vv), vv)
  }))
}

for (const reverseOrder of [false, true]) {
  it(`P4-2 filters tail fold, ${reverseOrder ? 'derives valid commits when no ancestor matches' : 'reuses matching ancestor'}, and original keeps both`, () => fixture((s) => {
    append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
    let f1: string; let f2: string
    if (reverseOrder) { f2 = fold(s, [x], 'tail'); f1 = fold(s, [u, v], 'prefix') }
    else { f1 = fold(s, [u, v], 'prefix'); f2 = fold(s, [x], 'tail') }
    const commitsBefore = Object.keys(s.getGraph().viewCommits ?? {}).length
    s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'branch', text: 'branch' })
    check(s, [f1])
    assert.equal(Object.keys(s.getGraph().viewCommits ?? {}).length, commitsBefore + (reverseOrder ? 1 : 0))
    s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } })
    check(s, [f1, f2])
  }))
}

for (const external of [false, true]) {
  it(`P4-2 replaceSubtree drops tail folds with external branches=${external}`, () => fixture((s) => {
    append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
    if (external) { append(s, 'side', a); s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } }) }
    const f1 = fold(s, [u, v], 'prefix'); const f2 = fold(s, [x], 'tail')
    s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'replaceSubtree', text: 'replace' })
    check(s, [f1])
    if (external) {
      s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } }); check(s, [f1, f2])
    }
  }))
}

for (const selection of ['u,v,x', 'v,x', 'u', 'v'] as const) {
  it(`P4-3 topology boundary [${selection}] and branchAndDelete preserves both original branches`, () => fixture((s) => {
    const r = append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v', undefined, true); const x = append(s, 'x'); const a = append(s, 'a')
    const y = append(s, 'y', v); const b = append(s, 'b')
    s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a } })
    const ids = { u, v, x }
    const placementIds = selection.split(',').map((name) => ids[name as keyof typeof ids])
    const plan = s.planRemoveRange(placementIds)
    assert.deepEqual(plan, planRemoveRangeInGraph(s.getGraph(), placementIds))
    assert.equal(plan.crossesBranchPoint, selection === 'u,v,x')
    assert.deepEqual(plan.branchPointPlacementIds, selection === 'u,v,x' ? [v] : [])
    assert.equal(plan.affectedExternalBranches, selection === 'u,v,x' ? 1 : 0)
    if (selection === 'u,v,x') {
      const original = structuredClone(s.getGraph().placements)
      assert.throws(() => s.applyOp({ type: 'placement.removeRange', placementIds, crossBranchStrategy: 'requireConfirm' }), CrossBranchDeleteConfirmError)
      s.applyOp({ type: 'placement.removeRange', placementIds, crossBranchStrategy: 'branchAndDelete' })
      assert.deepEqual(s.materialize().messages.map((m) => m.content), ['r', 'v', 'a'])
      for (const [id, p] of Object.entries(original)) assert.deepEqual(s.getGraph().placements[id], p)
      assert.deepEqual(s.materialize({ cursor: { kind: 'placement', placementId: b } }).messages.map((m) => m.content), ['r', 'u', 'v', 'y', 'b'])
      assert.deepEqual(s.materialize({ cursor: { kind: 'placement', placementId: a } }).messages.map((m) => m.content), ['r', 'u', 'v', 'x', 'a'])
      assert.ok(s.getGraph().placements[r]); assert.ok(s.getGraph().placements[y])
      assert.doesNotThrow(() => validateWorkspaceGraph(s.getGraph()))
    }
  }))
}

it('P4-2 derives a valid multi-commit subset and persists it across reload', () => fixture((s) => {
  append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
  const tail = fold(s, [x], 'tail')
  const f1 = fold(s, [u], 'prefix1'); const f2 = fold(s, [v], 'prefix2')
  const commitsBefore = Object.keys(s.getGraph().viewCommits ?? {}).length
  s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'cloneBranch', text: 'branch' })
  check(s, [f1, f2])
  const graph = s.getGraph()
  assert.equal(Object.keys(graph.viewCommits ?? {}).length, commitsBefore + 2)
  const vv = resolveEffectiveViewVersionId(graph, graph.activeCursor)!
  assert.equal(graph.viewCommits![graph.viewCommits![vv]!.parentId!]!.parentId, null)
  s.reload()
  check(s, [f1, f2])
  s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } })
  check(s, [tail, f1, f2])
}))

it('P4-2 empty-source folds require a surviving anchor when commit lies off chain', () => fixture((s) => {
  const r = append(s, 'r'); const u = append(s, 'u'); append(s, 'tip')
  const fid = fold(s, [u], 'summary')
  const graph = structuredClone(s.getGraph())
  const record = graph.folds![fid]!
  delete graph.placements[u]
  assert.equal(isFoldCoveredByChain(graph, record, new Set([r])), true)
  assert.equal(isFoldCoveredByChain(graph, record, new Set()), false)
}))

it('P4-2 branchAndDelete retains prefix sources even when committed after deletion range', () => fixture((s) => {
  append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const x = append(s, 'x'); const a = append(s, 'a')
  append(s, 'side', x)
  s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a } })
  const f = fold(s, [u, v], 'prefix')
  s.applyOp({ type: 'placement.removeRange', placementIds: [x], crossBranchStrategy: 'branchAndDelete' })
  check(s, [f])
  assert.deepEqual(s.getCompiledActiveView().entries.map((e) => e.kind), ['placement', 'fold', 'placement'])
}))
