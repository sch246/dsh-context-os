import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import {
  CONTEXT_GRAPH_VERSION,
  ContextWorkspaceStore,
  CrossBranchDeleteConfirmError,
  SqliteContextBackend,
  type ContextWorkspaceGraph,
  type LoadedNodeContent,
} from '../src/index.ts'

function withTempDir(prefix: string, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function appendMessage(
  store: ContextWorkspaceStore,
  kind: 'user' | 'assistant' | 'note',
  title: string,
  text: string,
  opts: {
    parentId?: string | null
    pinned?: boolean
    contentBlocks?: unknown[]
    moveCursor?: boolean
  } = {},
): { nodeId: string; placementId: string } {
  const nodeId = store.applyOp({
    type: 'node.create',
    kind,
    title,
    text,
    ...(opts.pinned !== undefined ? { pinned: opts.pinned } : {}),
    ...(opts.contentBlocks !== undefined ? { contentBlocks: opts.contentBlocks } : {}),
  }).createdId!
  const placementId = store.applyOp({
    type: 'placement.append',
    nodeId,
    ...(opts.parentId !== undefined ? { parentId: opts.parentId } : {}),
    ...(opts.moveCursor !== undefined ? { moveCursor: opts.moveCursor } : {}),
  }).createdId!
  return { nodeId, placementId }
}

describe('Cross-branch compression, deletion and active-view cache scaling', () => {
  it('preserves rich pinned messages and isolates the original branches from compression and decompression', () => {
    withTempDir('ctxos-p4-compression-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        const image = { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }
        const root = appendMessage(store, 'user', 'Root', 'root')
        const pinned = appendMessage(store, 'user', 'Pin', 'pinned', {
          pinned: true, contentBlocks: [{ type: 'text', text: 'pinned' }, image],
        })
        const raw = appendMessage(store, 'assistant', 'Raw', 'raw', { parentId: pinned.placementId })
        const tip = appendMessage(store, 'user', 'Tip', 'tip')
        const side = appendMessage(store, 'assistant', 'Side', 'side', { parentId: pinned.placementId, moveCursor: false })
        const project = (placementId: string) => store.materialize({ cursor: { kind: 'placement', placementId } }).messages
        const before = project(tip.placementId)
        const sideBefore = project(side.placementId)
        const revision = store.getRevision()
        assert.throws(() => store.applyOp({ type: 'group.compress', placementIds: [pinned.placementId],
          summaryTitle: 'Empty', summaryText: 'empty', crossBranchStrategy: 'branchAndCompress',
        }), /No eligible members/)
        assert.equal(store.getRevision(), revision)

        const group = store.applyOp({ type: 'group.compress', placementIds: [pinned.placementId, raw.placementId],
          summaryTitle: 'Summary', summaryText: 'summary', crossBranchStrategy: 'branchAndCompress',
        }).createdId!
        const compressed = store.materialize().messages
        assert.deepEqual(compressed.map(m => m.content), ['root', 'summary', 'pinned', 'tip'])
        assert.equal(compressed[0]?.nodeId, root.nodeId)
        assert.deepEqual(compressed[2], before[1])
        assert.deepEqual(project(tip.placementId), before)
        assert.deepEqual(project(side.placementId), sideBefore)

        store.applyOp({ type: 'group.decompress', placementId: group, dissolve: true })
        assert.deepEqual(store.materialize().messages.map(m => m.content), before.map(m => m.content))
        assert.deepEqual(project(side.placementId), sideBefore)
      } finally {
        store.close()
      }
    })
  })

  it('restores compressed history one layer at a time', () => {
    withTempDir('ctxos-p4-two-layers-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        const root = appendMessage(store, 'user', 'Root', 'root')
        const a = appendMessage(store, 'assistant', 'A', 'a')
        const b = appendMessage(store, 'user', 'B', 'b')
        const tail = appendMessage(store, 'assistant', 'Tail', 'tail')
        const inner = store.applyOp({ type: 'group.compress', placementIds: [a.placementId], summaryTitle: 'Inner', summaryText: 'inner' }).createdId!
        const outer = store.applyOp({ type: 'group.compress', placementIds: [inner, b.placementId], summaryTitle: 'Outer', summaryText: 'outer' }).createdId!
        const projected = () => store.materialize().messages.map(m => m.content)
        assert.deepEqual(projected(), ['root', 'outer', 'tail'])
        store.applyOp({ type: 'group.decompress', placementId: outer, dissolve: true })
        assert.deepEqual(projected(), ['root', 'inner', 'b', 'tail'])
        const view = store.getCompiledActiveView()
        assert.equal(view.entries[0]?.nodeId, root.nodeId)
        assert.equal(view.entries.at(-1)?.nodeId, tail.nodeId)
        const restoredInner = view.entries[1]!
        assert.equal(restoredInner.kind, 'placement')
        store.applyOp({ type: 'group.decompress', placementId: restoredInner.placementId, dissolve: true })
        assert.deepEqual(projected(), ['root', 'a', 'b', 'tail'])
      } finally {
        store.close()
      }
    })
  })

  it('restores frozen bytes after the original placements are edited and deleted', () => {
    withTempDir('ctxos-p4-frozen-origins-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        appendMessage(store, 'user', 'Root', 'root')
        const a = appendMessage(store, 'assistant', 'A', 'original a')
        const b = appendMessage(store, 'user', 'B', 'original b')
        const tip = appendMessage(store, 'assistant', 'Tip', 'tip')
        const side = appendMessage(store, 'assistant', 'Side', 'side', { parentId: a.placementId, moveCursor: false })
        const group = store.applyOp({
          type: 'group.compress', placementIds: [a.placementId, b.placementId],
          summaryTitle: 'Summary', summaryText: 'summary', crossBranchStrategy: 'branchAndCompress',
        }).createdId!
        const compressedCursor = store.getGraph().activeCursor
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tip.placementId } })
        store.applyOp({ type: 'node.edit', nodeId: a.nodeId, global: true, text: 'changed a' })
        assert.deepEqual(store.materialize().messages.map(m => m.content), ['root', 'changed a', 'original b', 'tip'])
        store.applyOp({ type: 'placement.removeRange', placementIds: [a.placementId, b.placementId], crossBranchStrategy: 'forceDelete' })
        assert.equal(store.getGraph().placements[a.placementId], undefined)
        assert.equal(store.getGraph().placements[b.placementId], undefined)
        assert.deepEqual(store.materialize({ cursor: { kind: 'placement', placementId: side.placementId } }).messages.map(m => m.content), ['root', 'side'])

        store.applyOp({ type: 'cursor.set', cursor: compressedCursor })
        assert.deepEqual(store.materialize().messages.map(m => m.content), ['root', 'summary', 'tip'])
        store.applyOp({ type: 'group.decompress', placementId: group, dissolve: true })
        assert.deepEqual(store.materialize().messages.map(m => m.content), ['root', 'original a', 'original b', 'tip'])
      } finally {
        store.close()
      }
    })
  })

  it('enforces exact cross-branch delete topology planning & 3-button strategies (requireConfirm, forceDelete+undo, branchAndDelete with full subtree)', () => {
    withTempDir('dsh-p4-cross-del-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        // Tree:
        // r — u — v — x — a1 (active)
        //         |   └── a2 (secondary branch downstream of x)
        //         └── y — b  (external branch off v)
        const r = appendMessage(store, 'user', 'R', 'r')
        const u = appendMessage(store, 'user', 'U', 'u')
        const v = appendMessage(store, 'assistant', 'V', 'v')
        const x = appendMessage(store, 'user', 'X', 'x')
        const a1 = appendMessage(store, 'assistant', 'A1', 'a1')

        const nA2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A2', text: 'a2' }).createdId!
        const pA2 = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: x.placementId,
          nodeId: nA2,
          moveCursor: false,
        }).createdId!

        const nY = store.applyOp({ type: 'node.create', kind: 'user', title: 'Y', text: 'y' }).createdId!
        const pY = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: v.placementId,
          nodeId: nY,
          moveCursor: false,
        }).createdId!
        const nB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'B', text: 'b' }).createdId!
        const pB = store.applyOp({
          type: 'placement.append',
          parentId: pY,
          nodeId: nB,
          moveCursor: false,
        }).createdId!

        // Non-crossing deletions: [r, u] (before fork v) and [a1] (after fork x)
        const planBefore = store.planRemoveRange([r.placementId, u.placementId])
        assert.equal(planBefore.crossesBranchPoint, false)
        assert.deepEqual(planBefore.branchPointPlacementIds, [])
        assert.equal(planBefore.affectedExternalBranches, 0)

        const planTail = store.planRemoveRange([a1.placementId])
        assert.equal(planTail.crossesBranchPoint, false)

        // Non-crossing in-place delete works directly even under requireConfirm (and undo restores cleanly)
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [r.placementId, u.placementId],
          crossBranchStrategy: 'requireConfirm',
        })
        const gAfterNonCrossing = store.getGraph()
        assert.equal(gAfterNonCrossing.placements[r.placementId], undefined)
        assert.equal(gAfterNonCrossing.placements[u.placementId], undefined)
        assert.equal(gAfterNonCrossing.placements[v.placementId]?.parentId, null)
        assert.equal(store.undo(), true)

        // Crossing deletions: [v], [u, v], [v, x]
        const planV = store.planRemoveRange([v.placementId])
        assert.equal(planV.crossesBranchPoint, true)
        assert.deepEqual(planV.branchPointPlacementIds, [v.placementId])
        assert.equal(planV.affectedExternalBranches, 1)

        const planUv = store.planRemoveRange([u.placementId, v.placementId])
        assert.equal(planUv.crossesBranchPoint, true)
        assert.deepEqual(planUv.branchPointPlacementIds, [v.placementId])

        const planVx = store.planRemoveRange([v.placementId, x.placementId])
        assert.equal(planVx.crossesBranchPoint, true)
        assert.deepEqual(planVx.branchPointPlacementIds, [v.placementId, x.placementId])
        assert.equal(planVx.affectedExternalBranches, 2) // y->b AND a2

        // Strategy 1: requireConfirm throws CrossBranchDeleteConfirmError with zero writes
        const revBeforeConfirm = store.getRevision()
        assert.throws(
          () =>
            store.applyOp({
              type: 'placement.removeRange',
              placementIds: [v.placementId],
              crossBranchStrategy: 'requireConfirm',
            }),
          (err: unknown) =>
            err instanceof CrossBranchDeleteConfirmError
            && err.code === 'CROSS_BRANCH_DELETE_CONFIRM_REQUIRED'
            && err.plan.crossesBranchPoint === true
            && err.plan.branchPointPlacementIds.includes(v.placementId),
        )
        assert.equal(store.getRevision(), revBeforeConfirm)

        // Strategy 2: forceDelete removes v in-place; x and y both re-attach to u; single undo restores everything
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [v.placementId],
          crossBranchStrategy: 'forceDelete',
        })
        const gForced = store.getGraph()
        assert.equal(gForced.placements[v.placementId], undefined)
        assert.equal(gForced.placements[x.placementId]?.parentId, u.placementId)
        assert.equal(gForced.placements[pY]?.parentId, u.placementId)
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['r', 'u', 'x', 'a1'],
        )
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: pB } }).messages.map((m) => m.content),
          ['r', 'u', 'y', 'b'],
        )
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: pA2 } }).messages.map((m) => m.content),
          ['r', 'u', 'x', 'a2'],
        )

        // Undo forceDelete restores v, x.parentId=v, y.parentId=v
        assert.equal(store.undo(), true)
        const gUndone = store.getGraph()
        assert.ok(gUndone.placements[v.placementId])
        assert.equal(gUndone.placements[x.placementId]?.parentId, v.placementId)
        assert.equal(gUndone.placements[pY]?.parentId, v.placementId)

        // Strategy 3: branchAndDelete on [v, x] forks at u (= first.parentId) and clones ENTIRE downstream subtree {a1, a2}!
        const resBranchDel = store.applyOp({
          type: 'placement.removeRange',
          placementIds: [v.placementId, x.placementId],
          crossBranchStrategy: 'branchAndDelete',
        })
        const newA1Id = resBranchDel.createdId!
        assert.notEqual(newA1Id, a1.placementId)
        const gBranched = store.getGraph()

        // New A1 is attached directly under u, sharing a1.nodeId zero-copy
        assert.equal(gBranched.placements[newA1Id]?.parentId, u.placementId)
        assert.equal(gBranched.placements[newA1Id]?.nodeId, a1.nodeId)
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['r', 'u', 'a1'],
        )

        // Secondary branch a2 under x was ALSO cloned under u!
        const uChildren = Object.values(gBranched.placements).filter((p) => p.parentId === u.placementId)
        const clonedA2 = uChildren.find((p) => p.id !== newA1Id && p.nodeId === nA2)
        assert.ok(clonedA2, 'secondary branch a2 downstream of deleted range must be cloned into new subtree')
        assert.notEqual(clonedA2.id, pA2)
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: clonedA2.id } }).messages.map((m) => m.content),
          ['r', 'u', 'a2'],
        )

        // Original branch r—u—v—x—{a1, a2} and external branch v—y—b are 100% untouched!
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: a1.placementId } }).messages.map((m) => m.content),
          ['r', 'u', 'v', 'x', 'a1'],
        )
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: pA2 } }).messages.map((m) => m.content),
          ['r', 'u', 'v', 'x', 'a2'],
        )
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: pB } }).messages.map((m) => m.content),
          ['r', 'u', 'v', 'y', 'b'],
        )

        // Also test branchAndDelete on [u, v] where downstream subtree has multi-level branch x -> {a1, a2}
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a1.placementId } })
        const resBranchDelUv = store.applyOp({
          type: 'placement.removeRange',
          placementIds: [u.placementId, v.placementId],
          crossBranchStrategy: 'branchAndDelete',
        })
        const clonedA1UnderR = resBranchDelUv.createdId!
        const gUv = store.getGraph()
        const clonedX = gUv.placements[gUv.placements[clonedA1UnderR]!.parentId!]!
        assert.equal(clonedX.nodeId, x.nodeId)
        assert.equal(clonedX.parentId, r.placementId)
        const clonedXChildren = Object.values(gUv.placements).filter((p) => p.parentId === clonedX.id)
        assert.equal(clonedXChildren.length, 2, 'cloned X must preserve BOTH a1 and a2 child branches')
        assert.ok(clonedXChildren.some((p) => p.nodeId === a1.nodeId))
        assert.ok(clonedXChildren.some((p) => p.nodeId === nA2))
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['r', 'x', 'a1'],
        )
      } finally {
        store.close()
      }
    })
  })

  for (const hiddenCount of [200, 2000]) {
    it(`reads zero frozen bodies and indexes only 20 placements with ${hiddenCount} frozen members`, () => {
      withTempDir(`ctxos-p4-bench-${hiddenCount}-`, (dir) => {
        const nodes: ContextWorkspaceGraph['nodes'] = {}
        const placements: ContextWorkspaceGraph['placements'] = {}
        const bodies = new Map<string, LoadedNodeContent>()
        const timestamps = { createdAt: 1, updatedAt: 1 }
        let slotSeq = 1
        const allocate = () => `c${slotSeq++}`
        const textNode = (id: string, kind: 'user' | 'context', text: string) => {
          nodes[id] = { id, title: id, kind, bodyFile: `nodes/${id}.md`, ...timestamps }
          bodies.set(id, { text })
          return id
        }
        const summary = textNode('summary', 'context', 'summary')
        const frozenNodes = Array.from({ length: hiddenCount }, (_, i) => textNode(`hidden_${i}`, 'user', `Hidden history message #${i}`))
        const summarySlotId = allocate()
        const frozenSlotIds = frozenNodes.map(allocate)
        nodes.group = {
          id: 'group', title: 'Compressed context', kind: 'container', ...timestamps,
          children: [summary, ...frozenNodes], childSlotIds: [summarySlotId, ...frozenSlotIds],
          compression: { summarySlotId, frozenSlotIds },
        }
        placements.compressed = { id: 'compressed', nodeId: 'group', slotId: allocate(), parentId: null, createdAt: 1 }
        let parentId = 'compressed'
        const visibleNodes = [summary]
        for (let i = 0; i < 19; i += 1) {
          const id = `visible_${i}`
          const nodeId = textNode(id, 'user', `Visible message #${i}`)
          placements[id] = { id, nodeId, parentId, slotId: allocate(), createdAt: i + 2 }
          parentId = id
          visibleNodes.push(nodeId)
        }
        const graph: ContextWorkspaceGraph = {
          version: CONTEXT_GRAPH_VERSION, id: 'benchmark', title: 'Frozen members', revision: 1,
          nextSlotSeq: slotSeq, activeCursor: { kind: 'placement', placementId: parentId }, nodes, placements, slices: {},
        }
        const backend = SqliteContextBackend.create(dir, graph, bodies)
        try {
          const probe = new DatabaseSync(backend.dbPath, { readOnly: true })
          try {
            assert.equal(probe.prepare('SELECT COUNT(*) AS cnt FROM active_view_cache').get()?.cnt, visibleNodes.length)
          } finally {
            probe.close()
          }
          const iterations = 15
          const start = performance.now()
          for (let i = 0; i < iterations; i += 1) {
            const reads: string[] = []
            let cache: { hit: boolean; rowCount: number } | undefined
            const result = backend.materialize({
              onBodyFileRead: id => reads.push(id),
              onActiveViewCacheRead: info => { cache = info },
            })
            assert.deepEqual(reads.toSorted(), visibleNodes.toSorted())
            assert.deepEqual(result.messages.map(m => m.nodeId), visibleNodes)
            assert.equal(cache?.hit, true)
            assert.equal(cache?.rowCount, visibleNodes.length)
          }
          const avgMs = (performance.now() - start) / iterations
          assert.ok(avgMs < 50, `hot materialize averaged ${avgMs.toFixed(2)} ms`)
        } finally {
          backend.close()
        }
      })
    })
  }
})
