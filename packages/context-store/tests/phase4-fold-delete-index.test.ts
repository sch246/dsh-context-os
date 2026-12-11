import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import {
  CONTEXT_GRAPH_VERSION,
  ContextWorkspaceStore,
  CrossBranchDeleteConfirmError,
  SQLITE_SCHEMA_VERSION,
  SqliteContextBackend,
  compileActiveView,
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

describe('Phase 4: Branch-tail fold, cross-branch delete, persistent active view index & 90%/99% benchmark', () => {
  it('1. isolates branch-tail fold without fake forks, preserves pinned multimodal attrs, and handles view inheritance across branches', () => {
    withTempDir('dsh-p4-fold-iso-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Phase 4 Fold Isolation' })
      try {
        // Build r — u(pinned+image) — v — x — a (Branch A) and v — y — b (Branch B)
        const r = appendMessage(store, 'user', 'R', 'root message')
        const imgBlock = { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' }
        const u = appendMessage(store, 'user', 'U-Pin', 'pinned requirement', {
          pinned: true,
          contentBlocks: [{ type: 'text', text: 'pinned requirement' }, imgBlock],
        })
        const v = appendMessage(store, 'assistant', 'V', 'fork point answer')
        const x = appendMessage(store, 'user', 'X', 'branch A middle')
        const a = appendMessage(store, 'assistant', 'A', 'branch A tip')

        const nY = store.applyOp({ type: 'node.create', kind: 'user', title: 'Y', text: 'branch B middle' }).createdId!
        const pY = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: v.placementId,
          nodeId: nY,
          moveCursor: false,
        }).createdId!
        const nB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'B', text: 'branch B tip' }).createdId!
        const pB = store.applyOp({
          type: 'placement.append',
          parentId: pY,
          nodeId: nB,
          moveCursor: false,
        }).createdId!

        const placementCountBefore = Object.keys(store.getGraph().placements).length

        // Fold [u, v, x] at tip A
        const foldRes = store.applyOp({
          type: 'range.fold',
          placementIds: [u.placementId, v.placementId, x.placementId],
          summaryTitle: 'A Mid Summary',
          summaryText: 'Condensed u, v, x into summary.',
        })
        const foldId = foldRes.createdId!
        assert.equal(foldRes.meta?.foldId, foldId)
        assert.equal(foldRes.meta?.pinnedCount, 1)
        assert.equal(foldRes.meta?.coveredCount, 3)

        // Core invariant: ZERO new placements, ZERO omitted flags, ZERO fake forks at v
        const gAfterFold = store.getGraph()
        assert.equal(Object.keys(gAfterFold.placements).length, placementCountBefore)
        assert.equal(gAfterFold.placements[u.placementId]?.omitted, undefined)
        assert.equal(gAfterFold.placements[v.placementId]?.omitted, undefined)
        assert.equal(gAfterFold.placements[x.placementId]?.omitted, undefined)
        assert.equal(store.listSiblings(x.placementId).siblings.length, 2) // only x and y under v
        assert.ok(gAfterFold.folds?.[foldId]?.slotId, 'fold must receive a permanent slotId')

        // Branch B is 100% unaffected
        const matB = store.materialize({ cursor: { kind: 'placement', placementId: pB } })
        assert.deepEqual(
          matB.messages.map((m) => m.content),
          ['root message', 'pinned requirement', 'fork point answer', 'branch B middle', 'branch B tip'],
        )

        // Branch A sees [R, Fold(summary + pinned U + image block), A]
        const matA = store.materialize()
        assert.equal(matA.items.length, 3)
        assert.equal(matA.items[1]?.foldId, foldId)
        assert.equal(matA.items[1]?.pinnedSourceCount, 1)
        assert.equal(matA.items[1]?.stale, false)
        const foldMsg = matA.messages[1]!
        assert.equal(foldMsg.role, 'user')
        if (foldMsg.role === 'user') {
          const parsed = JSON.parse(foldMsg.content) as {
            type: string
            title: string
            summary: string
            pinned: Array<{ role: string; title: string; text: string }>
          }
          assert.equal(parsed.type, 'historical_compression')
          assert.equal(parsed.title, 'A Mid Summary')
          assert.equal(parsed.summary, 'Condensed u, v, x into summary.')
          assert.deepEqual(parsed.pinned, [
            { role: 'user', title: 'U-Pin', text: 'pinned requirement' },
          ])
          assert.deepEqual(foldMsg.contentBlocks, [imgBlock])
        }

        // Crossed branch points detected on active view
        const viewA = store.getCompiledActiveView()
        const foldEntry = viewA.entries[1]
        assert.equal(foldEntry?.kind, 'fold')
        if (foldEntry?.kind === 'fold') {
          assert.equal(foldEntry.state.crossedBranchPoints.length, 1)
          assert.equal(foldEntry.state.crossedBranchPoints[0]?.forkPlacementId, v.placementId)
          assert.equal(foldEntry.state.crossedBranchPoints[0]?.siblingsCount, 2)
          assert.deepEqual(foldEntry.state.crossedBranchPoints[0]?.externalBranchTipIds, [pB])
        }

        // Summary node is protected from deletion & GC, and editable in place
        const summaryNodeId = foldRes.meta!.summaryNodeId!
        assert.throws(() => store.applyOp({ type: 'node.delete', nodeId: summaryNodeId }), /still referenced/)
        assert.deepEqual(store.gcUnreferencedFiles(), [])
        store.applyOp({ type: 'node.edit', nodeId: summaryNodeId, text: 'Edited summary body.' })
        assert.ok(store.materialize().messages[1]!.content.includes('Edited summary body.'))

        // Branching C off `a` (post-fold) inherits the fold; appending `a2` off `a` also inherits the fold
        const nC = store.applyOp({ type: 'node.create', kind: 'user', title: 'C', text: 'side C' }).createdId!
        const pC = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: a.placementId,
          nodeId: nC,
          moveCursor: false,
        }).createdId!
        const a2 = appendMessage(store, 'user', 'A2', 'branch A followup')
        assert.equal(store.getBranchHead(a2.placementId)?.viewVersionId, store.getBranchHead(a.placementId)?.viewVersionId)
        assert.equal(store.materialize().items.length, 4) // R, Fold, A, A2
        assert.equal(store.materialize({ cursor: { kind: 'placement', placementId: pC } }).items.length, 4) // R, Fold, A, C

        // Branching Z off `v` (pre-fold ancestor) does NOT inherit the fold
        const nZ = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Z', text: 'early branch Z' }).createdId!
        const pZ = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: v.placementId,
          nodeId: nZ,
          moveCursor: false,
        }).createdId!
        assert.deepEqual(
          store.materialize({ cursor: { kind: 'placement', placementId: pZ } }).messages.map((m) => m.content),
          ['root message', 'pinned requirement', 'fork point answer', 'early branch Z'],
        )

        // Unfolding on A (at a2) restores [R, U, V, X, A, A2] WITHOUT affecting C!
        const unfoldRes = store.applyOp({ type: 'range.unfold', foldId })
        assert.equal(unfoldRes.meta?.restoredCount, 3)
        assert.equal(unfoldRes.meta?.missingSourceCount, 0)
        assert.equal(unfoldRes.meta?.unfoldedFoldId, foldId)
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['root message', 'pinned requirement', 'fork point answer', 'branch A middle', 'branch A tip', 'branch A followup'],
        )
        const matC = store.materialize({ cursor: { kind: 'placement', placementId: pC } })
        assert.equal(matC.items.length, 4)
        assert.equal(matC.items[1]?.foldId, foldId)

        // All-pinned selection is STILL allowed to fold into a single fold block
        const allPinFold = store.applyOp({
          type: 'range.fold',
          placementIds: [u.placementId],
          summaryTitle: 'Pinned-only fold',
          summaryText: 'Wrapped single pinned item.',
        }).createdId!
        const matAllPin = store.materialize()
        assert.equal(matAllPin.items[1]?.foldId, allPinFold)
        assert.equal(matAllPin.items[1]?.pinnedSourceCount, 1)
        assert.ok(r.placementId)
      } finally {
        store.close()
      }
    })
  })

  it('2. supports nested second-level folds (fold_2 over fold_1 + a) and layer-by-layer unfolding', () => {
    withTempDir('dsh-p4-nested-fold-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        const r = appendMessage(store, 'user', 'R', 'r')
        const u = appendMessage(store, 'user', 'U', 'pinned u', { pinned: true })
        const v = appendMessage(store, 'assistant', 'V', 'v')
        const a = appendMessage(store, 'user', 'A', 'a')
        const tail = appendMessage(store, 'assistant', 'Tail', 'tail')

        // Level 1: fold [u, v] -> f1
        const f1 = store.applyOp({
          type: 'range.fold',
          placementIds: [u.placementId, v.placementId],
          summaryTitle: 'Inner Fold',
          summaryText: 'Inner summary',
        }).createdId!
        assert.equal(store.materialize().items.length, 4) // r, f1, a, tail

        // Level 2: fold [f1, a] -> f2 via targetIds
        const f2 = store.applyOp({
          type: 'range.fold',
          targetIds: [f1, a.placementId],
          summaryTitle: 'Outer Fold',
          summaryText: 'Outer summary covering f1 and a',
        }).createdId!

        const g = store.getGraph()
        assert.deepEqual(g.folds?.[f2]?.childFoldIds, [f1])
        assert.deepEqual(
          g.folds?.[f2]?.sources.map((s) => s.placementId),
          [u.placementId, v.placementId, a.placementId],
        )

        const view2 = store.getCompiledActiveView()
        assert.equal(view2.entries.length, 3) // r, f2, tail
        const f2Entry = view2.entries[1]
        assert.equal(f2Entry?.kind, 'fold')
        if (f2Entry?.kind === 'fold') {
          assert.equal(f2Entry.foldId, f2)
          assert.equal(f2Entry.state.pinnedSources.length, 1)
          assert.equal(f2Entry.state.pinnedSources[0]?.placementId, u.placementId)
          assert.equal(f2Entry.state.pinnedSources[0]?.fromFoldId, f1)
        }

        const mat2 = store.materialize()
        assert.equal(mat2.messages.length, 3)
        const parsedOuter = JSON.parse(mat2.messages[1]!.content) as {
          type: string
          summary: string
          pinned: Array<{ text: string }>
        }
        assert.equal(parsedOuter.summary, 'Outer summary covering f1 and a')
        assert.deepEqual(parsedOuter.pinned.map((p) => p.text), ['pinned u'])

        // Unfold outer fold f2 -> reveals [r, f1, a, tail]
        store.applyOp({ type: 'range.unfold', foldId: f2 })
        const viewAfterUnfold2 = store.getCompiledActiveView()
        assert.equal(viewAfterUnfold2.entries.length, 4)
        assert.equal(viewAfterUnfold2.entries[1]?.kind, 'fold')
        assert.equal(viewAfterUnfold2.entries[1]?.kind === 'fold' ? viewAfterUnfold2.entries[1].foldId : '', f1)

        // Unfold inner fold f1 -> reveals full [r, u, v, a, tail]
        store.applyOp({ type: 'range.unfold', foldId: f1 })
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['r', 'pinned u', 'v', 'a', 'tail'],
        )
        assert.ok(r.placementId && tail.placementId)
      } finally {
        store.close()
      }
    })
  })

  it('3. handles non-blocking staleness (edits, unpin/repin, partial & total deletion), peekFold gaps, and safe unfold', () => {
    withTempDir('dsh-p4-stale-', (dir) => {
      const store = ContextWorkspaceStore.create(dir)
      try {
        const r = appendMessage(store, 'user', 'R', 'root')
        const u = appendMessage(store, 'user', 'U', 'u original', { pinned: true })
        const v = appendMessage(store, 'assistant', 'V', 'v original')
        const x = appendMessage(store, 'user', 'X', 'x original')
        const a = appendMessage(store, 'assistant', 'A', 'branch A end')

        // Side branch B off v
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

        const foldId = store.applyOp({
          type: 'range.fold',
          placementIds: [u.placementId, v.placementId, x.placementId],
          summaryTitle: 'Mid Summary',
          summaryText: 'Captured u, v, x.',
        }).createdId!

        // 3a. Global edit to u from branch B -> stale=true, changedSourceCount=1, non-blocking materialize picks up edited text
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: pB } })
        store.applyOp({ type: 'node.edit', nodeId: u.nodeId, global: true, text: 'u edited on B' })

        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a.placementId } })
        let viewA = store.getCompiledActiveView()
        let foldEntry = viewA.entries[1]
        assert.equal(foldEntry?.kind, 'fold')
        if (foldEntry?.kind === 'fold') {
          assert.equal(foldEntry.state.stale, true)
          assert.equal(foldEntry.state.changedSourceCount, 1)
          assert.equal(foldEntry.state.missingSourceCount, 0)
        }
        let matA = store.materialize()
        assert.equal(matA.items[1]?.stale, true)
        assert.ok(matA.messages[1]!.content.includes('u edited on B'))

        // 3b. Unpin u -> dynamically dropped from pinnedSources -> emits plain summary text
        store.applyOp({ type: 'node.setPinned', nodeId: u.nodeId, pinned: false })
        matA = store.materialize()
        assert.equal(matA.items[1]?.pinnedSourceCount, 0)
        assert.equal(matA.messages[1]!.content, '[Context Summary: Mid Summary]\n\nCaptured u, v, x.')

        // 3c. Re-pin v -> dynamically picked up into pinnedSources
        store.applyOp({ type: 'node.setPinned', nodeId: v.nodeId, pinned: true })
        matA = store.materialize()
        assert.equal(matA.items[1]?.pinnedSourceCount, 1)
        assert.ok(matA.messages[1]!.content.includes('v original'))

        // 3d. Partial true delete of v (via forceDelete on branch B) -> missingSourceCount=1, aliveSourceCount=2
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: pB } })
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [v.placementId],
          respectPinned: false,
          crossBranchStrategy: 'forceDelete',
        })
        store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: a.placementId } })
        viewA = store.getCompiledActiveView()
        foldEntry = viewA.entries[1]
        assert.equal(foldEntry?.kind, 'fold')
        if (foldEntry?.kind === 'fold') {
          assert.equal(foldEntry.state.stale, true)
          assert.equal(foldEntry.state.missingSourceCount, 1)
          assert.equal(foldEntry.state.aliveSourceCount, 2)
        }

        // 3e. Delete ALL remaining sources u and x -> fold STILL sits between r and a (never disappears!)
        store.applyOp({
          type: 'placement.removeRange',
          placementIds: [u.placementId, x.placementId],
          respectPinned: false,
          crossBranchStrategy: 'forceDelete',
        })
        viewA = store.getCompiledActiveView()
        assert.equal(viewA.entries.length, 3)
        assert.equal(viewA.entries[0]?.kind, 'placement')
        assert.equal(viewA.entries[0]?.kind === 'placement' ? viewA.entries[0].placementId : '', r.placementId)
        assert.equal(viewA.entries[1]?.kind, 'fold')
        assert.equal(viewA.entries[2]?.kind, 'placement')
        assert.equal(viewA.entries[2]?.kind === 'placement' ? viewA.entries[2].placementId : '', a.placementId)
        if (viewA.entries[1]?.kind === 'fold') {
          assert.equal(viewA.entries[1].state.stale, true)
          assert.equal(viewA.entries[1].state.missingSourceCount, 3)
          assert.equal(viewA.entries[1].state.aliveSourceCount, 0)
        }
        matA = store.materialize()
        assert.deepEqual(
          matA.messages.map((m) => m.content),
          ['root', '[Context Summary: Mid Summary]\n\nCaptured u, v, x.', 'branch A end'],
        )

        // 3f. peekFold pagination returns truthful ordered gaps without fabricating text
        const page1 = store.peekFold(foldId, { offset: 0, limit: 2 })
        assert.equal(page1.stale, true)
        assert.equal(page1.missingSourceCount, 3)
        assert.equal(page1.aliveSourceCount, 0)
        assert.equal(page1.totalSourceCount, 3)
        assert.equal(page1.hasMore, true)
        assert.equal(page1.items.length, 2)
        assert.equal(page1.items[0]?.status, 'missing')
        assert.equal(page1.items[0]?.placementId, u.placementId)
        assert.equal(page1.items[1]?.status, 'missing')
        assert.equal(page1.items[1]?.placementId, v.placementId)

        const page2 = store.peekFold(foldId, { offset: 2, limit: 2 })
        assert.equal(page2.hasMore, false)
        assert.equal(page2.items.length, 1)
        assert.equal(page2.items[0]?.status, 'missing')
        assert.equal(page2.items[0]?.placementId, x.placementId)

        // 3g. Unfolding an all-missing fold succeeds cleanly with restoredCount=0, missingSourceCount=3
        const unfoldRes = store.applyOp({ type: 'range.unfold', foldId })
        assert.equal(unfoldRes.meta?.restoredCount, 0)
        assert.equal(unfoldRes.meta?.missingSourceCount, 3)
        assert.deepEqual(
          store.materialize().messages.map((m) => m.content),
          ['root', 'branch A end'],
        )
      } finally {
        store.close()
      }
    })
  })

  it('4. enforces exact cross-branch delete topology planning & 3-button strategies (requireConfirm, forceDelete+undo, branchAndDelete with full subtree)', () => {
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

        // Add a fold covering [v, x] on A1 so affectedFoldIds is also verified
        const foldVx = store.applyOp({
          type: 'range.fold',
          placementIds: [v.placementId, x.placementId],
          summaryTitle: 'VX',
          summaryText: 'summary vx',
        }).createdId!
        store.applyOp({ type: 'range.unfold', foldId: foldVx })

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
        assert.deepEqual(planV.affectedFoldIds, [foldVx])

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

  it('5. losslessly auto-migrates SQLite v2 -> v3, persists folds/branchHeads across reopen, and serves hot-read APIs', () => {
    withTempDir('dsh-p4-v2-v3-', (dir) => {
      const now = Date.now()
      mkdirSync(join(dir, 'nodes'), { recursive: true })
      writeFileSync(join(dir, 'nodes', 'n1.md'), 'legacy v2 prompt', 'utf8')
      writeFileSync(join(dir, 'nodes', 'n2.md'), 'legacy v2 answer', 'utf8')

      // Construct a genuine SQLite v2 database (no v3 tables)
      const dbPath = SqliteContextBackend.getDbPath(dir)
      const rawDb = new DatabaseSync(dbPath)
      rawDb.exec(`
        CREATE TABLE workspace_meta (
          singleton               INTEGER PRIMARY KEY CHECK (singleton = 1),
          schema_version          INTEGER NOT NULL,
          graph_version           INTEGER NOT NULL,
          workspace_id            TEXT NOT NULL,
          title                   TEXT NOT NULL,
          revision                INTEGER NOT NULL DEFAULT 0,
          next_slot_seq           INTEGER NOT NULL DEFAULT 1,
          project_root            TEXT,
          lineage_json            TEXT,
          active_cursor_json      TEXT NOT NULL,
          import_status           TEXT NOT NULL DEFAULT 'ready',
          import_source_yaml_hash TEXT,
          imported_at             INTEGER,
          updated_at              INTEGER NOT NULL
        );
        CREATE TABLE nodes (
          id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, body_file TEXT,
          inline_text TEXT, reasoning TEXT, replay_state_json TEXT, replay_state_content_hash TEXT,
          pinned INTEGER, file_ref_json TEXT, managed TEXT, model_json TEXT, origin_json TEXT,
          content_blocks_json TEXT, tool_meta_json TEXT, message_source_json TEXT, message_role TEXT,
          trigger_flag INTEGER, auto_group_json TEXT, step_id TEXT,
          has_children_array INTEGER NOT NULL DEFAULT 0, has_sources_array INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
        );
        CREATE TABLE container_children (
          container_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          child_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          slot_id TEXT,
          PRIMARY KEY (container_id, position)
        );
        CREATE TABLE node_sources (
          node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          PRIMARY KEY (node_id, position)
        );
        CREATE TABLE placements (
          id TEXT PRIMARY KEY,
          node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          parent_id TEXT REFERENCES placements(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          slot_id TEXT, omitted INTEGER, label TEXT, has_folded_ids INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
        CREATE TABLE placement_folded_ids (
          placement_id TEXT NOT NULL REFERENCES placements(id) ON DELETE CASCADE,
          position INTEGER NOT NULL, folded_placement_id TEXT NOT NULL,
          PRIMARY KEY (placement_id, position)
        );
        CREATE TABLE slices (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
        CREATE TABLE slice_items (
          slice_id TEXT NOT NULL REFERENCES slices(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          node_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          slot_id TEXT, PRIMARY KEY (slice_id, position)
        );
        CREATE TABLE node_body_files (
          node_id TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
          rel_path TEXT NOT NULL, kind TEXT NOT NULL, content_hash TEXT NOT NULL,
          byte_size INTEGER NOT NULL, mtime_ms REAL NOT NULL, updated_at INTEGER NOT NULL
        );
        CREATE VIRTUAL TABLE node_fts USING fts5(node_id UNINDEXED, title, body_text, tokenize = 'trigram');
      `)
      rawDb
        .prepare(
          `INSERT INTO workspace_meta (singleton, schema_version, graph_version, workspace_id, title, revision, next_slot_seq, active_cursor_json, import_status, updated_at)
           VALUES (1, 2, 1, 'ws_v2', 'Legacy v2 DB', 5, 3, ?, 'ready', ?)`,
        )
        .run(JSON.stringify({ kind: 'placement', placementId: 'p2' }), now)
      rawDb
        .prepare('INSERT INTO nodes (id, kind, title, body_file, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run('n1', 'user', 'U1', 'nodes/n1.md', now, now)
      rawDb
        .prepare('INSERT INTO nodes (id, kind, title, body_file, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .run('n2', 'assistant', 'A1', 'nodes/n2.md', now + 1, now + 1)
      rawDb
        .prepare('INSERT INTO placements (id, node_id, parent_id, slot_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run('p1', 'n1', null, 'c1', now)
      rawDb
        .prepare('INSERT INTO placements (id, node_id, parent_id, slot_id, created_at) VALUES (?, ?, ?, ?, ?)')
        .run('p2', 'n2', 'p1', 'c2', now + 1)
      rawDb.close()

      // Open -> auto-migrates v2 -> v3
      const store = ContextWorkspaceStore.open(dir)
      let foldId = ''
      try {
        assert.equal(store.getRevision(), 5)
        assert.deepEqual(store.getActiveCursor(), { kind: 'placement', placementId: 'p2' })
        assert.equal(store.getNodeMeta('n1')?.title, 'U1')
        assert.equal(store.getBranchHead('p2'), undefined)

        const verifyDb = new DatabaseSync(dbPath, { readOnly: true })
        const ver = (verifyDb.prepare('SELECT schema_version FROM workspace_meta WHERE singleton = 1').get() as {
          schema_version: number
        }).schema_version
        verifyDb.close()
        assert.equal(ver, SQLITE_SCHEMA_VERSION)

        // Perform a fold on the migrated DB
        foldId = store.applyOp({
          type: 'range.fold',
          placementIds: ['p1'],
          summaryTitle: 'Migrated Fold',
          summaryText: 'Folded p1 after v2->v3 upgrade.',
        }).createdId!
        assert.ok(store.getBranchHead('p2')?.viewVersionId)
      } finally {
        store.close()
      }

      // Reopen and verify full persistence + compileActiveView equivalence
      const reopened = ContextWorkspaceStore.open(dir)
      try {
        const g = reopened.getGraph()
        assert.equal(g.revision, 6)
        assert.equal(g.folds?.[foldId]?.slotId, 'c3')
        assert.equal(g.nextSlotSeq, 4)
        const hotView = reopened.getCompiledActiveView()
        const refView = compileActiveView(g, g.activeCursor, (nid) => reopened.getNodeBody(nid))
        assert.equal(hotView.entries.length, refView.entries.length)
        assert.equal(hotView.entries[0]?.kind, 'fold')
        assert.equal(hotView.effectiveViewVersionId, refView.effectiveViewVersionId)

        const peek = reopened.peekFold(foldId)
        assert.equal(peek.items.length, 1)
        assert.equal(peek.items[0]?.status, 'alive')
        if (peek.items[0]?.status === 'alive') {
          assert.equal(peek.items[0].fullText, 'legacy v2 prompt')
        }
      } finally {
        reopened.close()
      }
    })
  })

  it('6. achieves strictly 0 hidden reads, O(V) cache rows, and low-ms hot materialize latency under 90% (H=200) and 99% (H=2000) folding', () => {
    const runBenchmark = (hiddenCount: number, visibleTail: number) => {
      let avgMs = 0
      let cacheHitCount = 0
      let observedCacheRows = -1
      let dbCacheRowCount = -1
      let bodyReadCount = -1

      withTempDir(`dsh-p4-bench-${hiddenCount}-`, (dir) => {
        const now = Date.now()
        const nodes: ContextWorkspaceGraph['nodes'] = {}
        const placements: ContextWorkspaceGraph['placements'] = {}
        const bodies = new Map<string, LoadedNodeContent>()
        const hiddenNodeIds = new Set<string>()
        const visibleNodeIds = new Set<string>()
        const foldSources = []

        let parentId: string | null = null
        let slotSeq = 1

        // H hidden placements covered by 1 branch-tail fold
        for (let i = 0; i < hiddenCount; i += 1) {
          const nid = `n_h_${i}`
          const pid = `p_h_${i}`
          const sid = `c${slotSeq++}`
          const kind = i % 2 === 0 ? 'user' : 'assistant'
          nodes[nid] = {
            id: nid,
            kind,
            title: `Hidden ${i}`,
            bodyFile: `nodes/${nid}.md`,
            createdAt: now + i,
            updatedAt: now + i,
          }
          placements[pid] = {
            id: pid,
            nodeId: nid,
            parentId,
            slotId: sid,
            createdAt: now + i,
          }
          bodies.set(nid, { text: `Hidden history message #${i} `.repeat(8) })
          hiddenNodeIds.add(nid)
          foldSources.push({
            placementId: pid,
            slotId: sid,
            nodeId: nid,
            kind,
            title: `Hidden ${i}`,
            contentHash: 'snap',
            pinnedAtFold: false,
          })
          parentId = pid
        }

        const firstVisiblePid = `p_v_0`
        // visibleTail (19) visible trailing placements -> total V = 1 fold + 19 placements = 20
        for (let i = 0; i < visibleTail; i += 1) {
          const nid = `n_v_${i}`
          const pid = `p_v_${i}`
          const sid = `c${slotSeq++}`
          const kind = i % 2 === 0 ? 'user' : 'assistant'
          nodes[nid] = {
            id: nid,
            kind,
            title: `Visible ${i}`,
            bodyFile: `nodes/${nid}.md`,
            createdAt: now + hiddenCount + i,
            updatedAt: now + hiddenCount + i,
          }
          placements[pid] = {
            id: pid,
            nodeId: nid,
            parentId,
            slotId: sid,
            createdAt: now + hiddenCount + i,
          }
          bodies.set(nid, { text: `Visible recent message #${i}` })
          visibleNodeIds.add(nid)
          parentId = pid
        }

        const tipPlacementId = parentId!
        const summaryNodeId = 'n_fold_summary'
        nodes[summaryNodeId] = {
          id: summaryNodeId,
          kind: 'summary',
          title: `Summary of ${hiddenCount} turns`,
          bodyFile: `nodes/${summaryNodeId}.md`,
          createdAt: now + hiddenCount + visibleTail + 1,
          updatedAt: now + hiddenCount + visibleTail + 1,
        }
        bodies.set(summaryNodeId, { text: `Compressed summary of ${hiddenCount} hidden turns.` })
        visibleNodeIds.add(summaryNodeId)

        const foldSlotId = `c${slotSeq++}`
        const foldId = 'f_main'
        const vcId = 'vc_main'
        const graph: ContextWorkspaceGraph = {
          version: CONTEXT_GRAPH_VERSION,
          id: `ws_bench_${hiddenCount}`,
          title: `Bench H=${hiddenCount}`,
          revision: 1,
          nextSlotSeq: slotSeq,
          activeCursor: { kind: 'placement', placementId: tipPlacementId, viewVersionId: vcId },
          nodes,
          placements,
          slices: {},
          folds: {
            [foldId]: {
              id: foldId,
              summaryNodeId,
              slotId: foldSlotId,
              commitTipPlacementId: tipPlacementId,
              sources: foldSources,
              anchorBeforePlacementId: null,
              anchorAfterPlacementId: firstVisiblePid,
              createdAt: now + hiddenCount + visibleTail + 1,
              updatedAt: now + hiddenCount + visibleTail + 1,
            },
          },
          viewCommits: {
            [vcId]: {
              id: vcId,
              parentId: null,
              commitTipPlacementId: tipPlacementId,
              kind: 'fold',
              foldId,
              createdAt: now + hiddenCount + visibleTail + 1,
            },
          },
          branchHeads: {
            [tipPlacementId]: {
              tipPlacementId,
              viewVersionId: vcId,
              updatedAt: now + hiddenCount + visibleTail + 1,
            },
          },
        }

        const backend = SqliteContextBackend.create(dir, graph, bodies)
        try {
          const expectedV = 1 + visibleTail // 20

          // Verify SQLite active_view_cache has strictly V rows
          const probeDb = new DatabaseSync(backend.dbPath, { readOnly: true })
          const countRow = probeDb
            .prepare('SELECT COUNT(*) AS cnt FROM active_view_cache')
            .get() as { cnt: number }
          probeDb.close()
          dbCacheRowCount = countRow.cnt
          assert.equal(dbCacheRowCount, expectedV)

          // Warm + timed hot materialize iterations
          const iterations = 15
          const start = performance.now()
          for (let iter = 0; iter < iterations; iter += 1) {
            const readNodes: string[] = []
            const mat = backend.materialize({
              onBodyFileRead: (nid) => readNodes.push(nid),
              onActiveViewCacheRead: (info) => {
                if (info.hit) cacheHitCount += 1
                observedCacheRows = info.rowCount
              },
            })
            assert.equal(mat.items.length, expectedV)
            assert.equal(readNodes.length, expectedV)
            bodyReadCount = readNodes.length
            for (const nid of readNodes) {
              assert.equal(hiddenNodeIds.has(nid), false, `hidden node ${nid} must NEVER be read`)
              assert.equal(visibleNodeIds.has(nid), true)
            }
          }
          avgMs = (performance.now() - start) / iterations
          assert.equal(cacheHitCount, iterations, 'all hot materialize calls must hit active_view_cache')
          assert.equal(observedCacheRows, expectedV, 'active_view_cache read row count must strictly equal V')
          assert.ok(avgMs < 50, `hot materialize average latency (${avgMs.toFixed(2)}ms) must stay low-ms`)
        } finally {
          backend.close()
        }
      })

      return { hiddenCount, avgMs, dbCacheRowCount, observedCacheRows, bodyReadCount }
    }

    const res90 = runBenchmark(200, 19)
    const res99 = runBenchmark(2000, 19)

    assert.equal(res90.observedCacheRows, 20)
    assert.equal(res99.observedCacheRows, 20)
    assert.equal(res90.bodyReadCount, 20)
    assert.equal(res99.bodyReadCount, 20)
    console.log(
      `[Phase 4 Benchmark] V=20 | H=200 (90%): ${res90.avgMs.toFixed(2)}ms (cacheRows=${res90.observedCacheRows}, bodyReads=${res90.bodyReadCount}, hiddenReads=0) | H=2000 (99%): ${res99.avgMs.toFixed(2)}ms (cacheRows=${res99.observedCacheRows}, bodyReads=${res99.bodyReadCount}, hiddenReads=0)`,
    )
  })
})
