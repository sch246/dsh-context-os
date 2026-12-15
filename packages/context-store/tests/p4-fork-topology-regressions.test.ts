import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import {
  ContextWorkspaceStore, CrossBranchDeleteConfirmError, validateWorkspaceGraph,
  planRemoveRangeInGraph,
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
function compress(s: ContextWorkspaceStore, placementIds: string[], title: string) {
  return s.applyOp({ type: 'group.compress', placementIds, summaryTitle: title, summaryText: title }).createdId!
}
function check(s: ContextWorkspaceStore, groups: string[]) {
  const g = s.getGraph()
  assert.doesNotThrow(() => validateWorkspaceGraph(g))
  const compressedPlacements = s.getCompiledActiveView().entries.flatMap(e =>
    e.kind === 'placement' && g.nodes[e.nodeId]?.compression ? [e.placementId] : [])
  assert.deepEqual(compressedPlacements, groups)
}

for (const entry of ['edit.branch', 'edit.cloneBranch', 'edit.replaceSubtree', 'group.branch', 'group.cloneBranch', 'group.replaceSubtree', 'placement.branch', 'insert.drop', 'insert.end', 'insert.siblings', 'cow'] as const) {
  it(`P4-2 compressed prefix survives ${entry} and materializes at the same position`, () => fixture((s) => {
    const r = append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a')
    const group = compress(s, [u, v], 'summary')
    if (entry === 'insert.siblings' || entry === 'cow') {
      append(s, 'side', entry === 'cow' ? a : group)
      s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a } })
    }
    if (entry.startsWith('edit.')) {
      s.applyOp({ type: 'placement.editAction', placementId: a, mode: entry.split('.')[1] as 'branch' | 'cloneBranch' | 'replaceSubtree', text: 'changed' })
    } else if (entry.startsWith('group.')) {
      s.applyOp({ type: 'group.commitDraft', placementId: a, mode: entry.split('.')[1] as 'branch' | 'cloneBranch' | 'replaceSubtree', draft: { kind: 'assistant', title: 'edited', text: 'changed' } })
    } else if (entry === 'cow') {
      s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'save', text: 'changed' })
    } else {
      const nodeId = s.applyOp({ type: 'node.create', kind: 'assistant', title: 'new', text: 'new' }).createdId!
      if (entry === 'placement.branch') s.applyOp({ type: 'placement.branch', fromPlacementId: group, nodeId })
      else s.applyOp({ type: 'placement.insertAfter', afterPlacementId: entry === 'insert.end' ? a : group, nodeId, keepTail: entry !== 'insert.drop' })
    }
    check(s, [group])
    assert.deepEqual(s.getCompiledActiveView().entries.slice(0, 2).map(e => e.kind === 'placement' ? e.placementId : undefined), [r, group])
    assert.equal(s.materialize().messages[1]?.content, 'summary')
  }))
}

it('deleting a complete branch selects the neighboring tip in the same undo step', () => fixture(s => {
  const fork = append(s, 'common')
  const neighbor = append(s, 'neighbor')
  const tip = append(s, 'tip')
  const branch = append(s, 'branch', fork)
  const tail = append(s, 'tail')
  s.applyOp({ type: 'placement.removeRange', placementIds: [branch, tail] })
  const after = s.getGraph()
  assert.deepEqual(after.activeCursor, { kind: 'placement', placementId: tip })
  assert.equal(after.placements[branch], undefined)
  assert.equal(after.placements[tail], undefined)
  assert.equal(after.placements[neighbor]?.parentId, fork)
  assert.deepEqual(s.materialize().messages.map(m => m.content), ['common', 'neighbor', 'tip'])
  assert.ok(s.undo())
  assert.deepEqual(s.getGraph().activeCursor, { kind: 'placement', placementId: tail })
  assert.deepEqual(s.materialize().messages.map(m => m.content), ['common', 'branch', 'tail'])
  assert.ok(s.redo())
  assert.deepEqual(s.getGraph().activeCursor, after.activeCursor)
}))

it('stays on a partially deleted branch, including when a pin survives', () => fixture(s => {
  const fork = append(s, 'common')
  append(s, 'other')
  const kept = append(s, 'kept', fork, true)
  const end = append(s, 'end')
  s.applyOp({ type: 'placement.removeRange', placementIds: [kept, end] })
  assert.deepEqual(s.getGraph().activeCursor, { kind: 'placement', placementId: kept })
  const extra = append(s, 'extra')
  s.applyOp({ type: 'placement.removeRange', placementIds: [extra] })
  assert.deepEqual(s.getGraph().activeCursor, { kind: 'placement', placementId: kept })
}))

it('switches between root branches and leaves an empty cursor after the last root', () => fixture(s => {
  const root = append(s, 'root')
  const nodeId = s.applyOp({ type: 'node.create', kind: 'assistant', title: 'second', text: 'second' }).createdId!
  const second = s.applyOp({ type: 'placement.branch', fromPlacementId: null, nodeId }).createdId!
  s.applyOp({ type: 'placement.removeRange', placementIds: [second] })
  assert.deepEqual(s.getGraph().activeCursor, { kind: 'placement', placementId: root })
  s.applyOp({ type: 'placement.removeRange', placementIds: [root] })
  assert.deepEqual(s.getGraph().activeCursor, { kind: 'empty' })
}))

it('saves a common group draft once for every continuation without moving the fork', () => fixture((s) => {
  const child = s.applyOp({ type: 'node.create', kind: 'context', title: 'child', text: 'old' }).createdId!
  const nodeId = s.applyOp({ type: 'node.create', kind: 'container', title: 'group', children: [child] }).createdId!
  const group = s.applyOp({ type: 'placement.append', nodeId }).createdId!
  const first = append(s, 'first')
  const second = append(s, 'second', group)
  const before = s.getGraph()
  const result = s.applyOp({ type: 'group.commitDraft', placementId: group, mode: 'save', draft: {
    kind: 'container', nodeId, title: 'updated', children: [{ kind: 'context', nodeId: child, title: 'child', text: 'new' }],
  } })
  assert.equal(result.createdId, group)
  assert.deepEqual(result.graph.activeCursor, before.activeCursor)
  assert.deepEqual(result.graph.placements, before.placements)
  for (const [placementId, tail] of [[first, 'first'], [second, 'second']] as const) {
    const messages = s.materialize({ cursor: { kind: 'placement', placementId } }).messages
    assert.deepEqual(messages.map(m => m.content), ['new', tail])
  }
}))

for (const reverseOrder of [false, true]) {
  it(`drops a compressed suffix from a new branch regardless of compression order (${reverseOrder})`, () => fixture((s) => {
    append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
    let f1: string; let f2: string
    if (reverseOrder) { f2 = compress(s, [x], 'tail'); f1 = compress(s, [u, v], 'prefix') }
    else { f1 = compress(s, [u, v], 'prefix'); f2 = compress(s, [x], 'tail') }
    s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'branch', text: 'branch' })
    check(s, [f1])
    s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } })
    check(s, [f1, f2])
  }))
}

for (const external of [false, true]) {
  it(`P4-2 replaceSubtree drops compressed suffix with external branches=${external}`, () => fixture((s) => {
    append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
    if (external) { append(s, 'side', a); s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } }) }
    const f1 = compress(s, [u, v], 'prefix'); const f2 = compress(s, [x], 'tail')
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

it('retains multiple compressed prefix groups across reload while the original branch retains its compressed suffix', () => fixture((s) => {
  append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const a = append(s, 'a'); const x = append(s, 'x'); const tip = append(s, 'tip')
  const tail = compress(s, [x], 'tail')
  const first = compress(s, [u], 'prefix1')
  const second = compress(s, [v], 'prefix2')
  s.applyOp({ type: 'placement.editAction', placementId: a, mode: 'branch', text: 'branch' })
  check(s, [first, second])
  s.reload()
  check(s, [first, second])
  s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip } })
  check(s, [first, second, tail])
}))

it('branchAndDelete retains the compressed prefix and preserves the original branch', () => fixture((s) => {
  append(s, 'r'); const u = append(s, 'u'); const v = append(s, 'v'); const x = append(s, 'x'); const a = append(s, 'a')
  append(s, 'side', x)
  s.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a } })
  const group = compress(s, [u, v], 'prefix')
  const original = s.getGraph().placements
  s.applyOp({ type: 'placement.removeRange', placementIds: [x], crossBranchStrategy: 'branchAndDelete' })
  check(s, [group])
  assert.deepEqual(s.materialize().messages.map(m => m.content), ['r', 'prefix', 'a'])
  for (const [id, p] of Object.entries(original)) assert.deepEqual(s.getGraph().placements[id], p)
}))
