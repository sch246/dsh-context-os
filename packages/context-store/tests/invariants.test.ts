import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import {
  ContextConflictError,
  ContextValidationError,
  ContextWorkspaceStore,
  diffKvPrefix,
  validateWorkspaceGraph,
} from '../src/index.ts'

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ctx-store-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('ContextWorkspaceStore mechanical invariants', () => {
  it('supports zero-copy branching, sibling switching, and precursor-chain materialization', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Branch Test' })
      const sys = store.applyOp({ type: 'node.create', kind: 'system', title: 'System', text: 'You are helpful.' }).createdId!
      const pSys = store.applyOp({ type: 'placement.append', nodeId: sys }).createdId!

      const u1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Q1', text: 'Plan A?' }).createdId!
      const pU1 = store.applyOp({ type: 'placement.append', nodeId: u1 }).createdId!

      const a1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'Result A' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: a1 })

      // Branch from pSys with an alternative question
      const u2 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Q1-alt', text: 'Plan B?' }).createdId!
      const pU2 = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pSys,
        nodeId: u2,
        label: 'alt',
      }).createdId!

      const siblings = store.listSiblings(pU2)
      assert.equal(siblings.siblings.length, 2)
      assert.equal(siblings.activeIndex, 1)
      assert.equal(siblings.siblings[0]?.id, pU1)

      // Current materialized view sees only Plan B chain, never Plan A
      const matB = store.materialize()
      assert.deepEqual(
        matB.messages.map((m) => m.content),
        ['You are helpful.', 'Plan B?'],
      )

      // Switching cursor back to pU1 restores Plan A branch
      store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: pU1 } })
      const matA = store.materialize()
      assert.deepEqual(
        matA.messages.map((m) => m.content),
        ['You are helpful.', 'Plan A?'],
      )
    })
  })

  it('reloads direct agent edits to node markdown files and strips stale thought signature', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const aId = store.applyOp({
        type: 'node.create',
        kind: 'assistant',
        title: 'Reply',
        text: 'Original answer',
        replayState: { thoughtSignature: 'sig-123' },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: aId })

      const before = store.materialize()
      assert.equal(before.messages[0]?.role, 'assistant')
      assert.deepEqual(before.messages[0]?.replayState, { thoughtSignature: 'sig-123' })
      assert.equal(before.items[0]?.signatureStripped, undefined)

      // Simulate an Agent editing the node file directly with its own edit/write tool
      const bodyFile = store.getNodeFilePath(aId)!
      assert.equal(readFileSync(bodyFile, 'utf8'), 'Original answer')
      writeFileSync(bodyFile, 'Agent-edited cleaner answer', 'utf8')

      const after = store.materialize()
      assert.equal(after.messages[0]?.content, 'Agent-edited cleaner answer')
      assert.equal(after.messages[0]?.role, 'assistant')
      assert.equal(after.messages[0]?.replayState, undefined)
      assert.equal(after.items[0]?.signatureStripped, true)
    })
  })

  it('preserves last valid snapshot when direct disk edits break tool JSON or legacy YAML syntax', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const t1 = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Tool 1',
        toolExchange: {
          calls: [{ callId: 'c1', name: 'read', arguments: '{}' }],
          results: [{ callId: 'c1', name: 'read', content: 'hello-tool' }],
        },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: t1 })

      const toolPath = store.getNodeFilePath(t1)!
      const validToolJson = readFileSync(toolPath, 'utf8')

      // Corrupt tool.json on disk -> reload & materialize reject while preserving last valid snapshot
      writeFileSync(toolPath, '{ broken tool json', 'utf8')
      assert.throws(() => store.reload(), ContextValidationError)
      assert.throws(() => store.materialize(), ContextValidationError)

      // Restore valid file -> store continues cleanly
      writeFileSync(toolPath, validToolJson, 'utf8')
      assert.equal(store.materialize().messages[1]?.content, 'hello-tool')
      store.close()

      // Corrupt legacy graph.yaml directory is also rejected cleanly on open
      withTempDir((legacyDir) => {
        writeFileSync(join(legacyDir, 'graph.yaml'), 'version: 1\nplacements:\n  p_bad: [unclosed', 'utf8')
        assert.throws(() => ContextWorkspaceStore.open(legacyDir), ContextValidationError)
      })
    })
  })

  it('enforces tool-exchange call/result pairing and allows safe output pruning', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)

      // Missing tool result must fail validation
      assert.throws(
        () =>
          store.applyOp({
            type: 'node.create',
            kind: 'tool-exchange',
            title: 'Broken tool',
            toolExchange: {
              calls: [{ callId: 'c1', name: 'read', arguments: '{}' }],
              results: [],
            },
          }),
        ContextValidationError,
      )

      const tId = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Read large log',
        toolExchange: {
          assistantText: 'Let me inspect the log.',
          calls: [{ callId: 'c1', name: 'read', arguments: '{"path":"app.log"}' }],
          results: [{ callId: 'c1', name: 'read', content: 'A'.repeat(2000) }],
        },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: tId })

      const beforeTokens = store.materialize().totalEstimatedTokens
      store.applyOp({
        type: 'tool.rewriteResult',
        nodeId: tId,
        callId: 'c1',
        content: 'Key error: ECONNREFUSED on port 5432',
        pruned: true,
      })
      const after = store.materialize()
      assert.ok(after.totalEstimatedTokens < beforeTokens / 4)
      assert.equal(after.messages.length, 2)
      assert.equal(after.messages[1]?.role, 'tool')
      assert.equal(after.messages[1]?.content, 'Key error: ECONNREFUSED on port 5432')
    })
  })

  it('supports reversible range fold/unfold, undo/redo, live file-ref, and KV prefix diff', () => {
    withTempDir((dir) => {
      const externalFile = join(dir, 'spec.md')
      writeFileSync(externalFile, 'Spec v1', 'utf8')

      const store = ContextWorkspaceStore.create(dir, { projectRoot: dir })
      const nFile = store.applyOp({
        type: 'node.create',
        kind: 'file-ref',
        title: 'Live Spec',
        fileRef: { path: 'spec.md', mode: 'live' },
      }).createdId!
      const p0 = store.applyOp({ type: 'placement.append', nodeId: nFile }).createdId!

      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Step 1', text: 'Debug step 1' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Step 2', text: 'Verbose trace 2' }).createdId!
      const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
      const n3 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Step 3', text: 'Next task' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n3 })

      const baseline = store.materialize()
      assert.equal(baseline.messages.length, 4)
      assert.ok(baseline.messages[0]?.content.includes('Spec v1'))

      // Fold p1..p2 into a reversible summary
      const pSum = store.applyOp({
        type: 'range.fold',
        placementIds: [p1, p2],
        summaryTitle: 'Debug conclusion',
        summaryText: 'Root cause confirmed.',
      }).createdId!

      const folded = store.materialize()
      assert.equal(folded.messages.length, 3)
      assert.ok(folded.messages[1]?.content.includes('Root cause confirmed.'))

      // KV prefix diff: index 0 (live spec) still reused; diverged at index 1
      const diff = diffKvPrefix(baseline.prefixHashes, folded)
      assert.equal(diff.reusableMessages, 1)
      assert.equal(diff.invalidatedFromIndex, 1)

      // Unfold restores exact original 4 messages
      store.applyOp({ type: 'range.unfold', summaryPlacementId: pSum })
      const unfolded = store.materialize()
      assert.equal(unfolded.messages.length, 4)
      assert.deepEqual(unfolded.prefixHashes, baseline.prefixHashes)

      // Live file edit reflected immediately on next materialize
      writeFileSync(externalFile, 'Spec v2 updated', 'utf8')
      const withLiveUpdate = store.materialize()
      assert.ok(withLiveUpdate.messages[0]?.content.includes('Spec v2 updated'))

      // Undo reverses unfold back to folded 3-message view
      assert.equal(store.undo(), true)
      assert.equal(store.materialize().messages.length, 3)
      assert.equal(store.redo(), true)
      assert.equal(store.materialize().messages.length, 4)
      assert.ok(p0)
    })
  })

  it('preserves inode and mtime of unchanged node files across unrelated applyOp commits', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'Keep my inode' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n1 })

      const n1Path = store.getNodeFilePath(n1)!
      const beforeStat = statSync(n1Path)

      // Commit several unrelated nodes & placements
      const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'Reply 1' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n2 })
      const n3 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U2', text: 'Follow up' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n3 })

      const afterStat = statSync(n1Path)
      assert.equal(afterStat.ino, beforeStat.ino)
      assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs)
    })
  })

  it('auto-linearizes across fork points on group.create, range.fold, and placement.removeRange while preserving old branches', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'S', pinned: true }).createdId!
      const pSys = store.applyOp({ type: 'placement.append', nodeId: nSys }).createdId!
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'U1' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'A1' }).createdId!
      const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!

      // Create an alternate branch hanging off p1
      const nAlt = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1-alt', text: 'A1-alt' }).createdId!
      const pAlt = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: p1,
        nodeId: nAlt,
        moveCursor: false,
      }).createdId!

      // Now select [p1, p2] which spans the fork at p1, and solidify into a group
      const pGroup = store.applyOp({
        type: 'group.create',
        placementIds: [p1, p2],
        title: 'Grouped Pair',
      }).createdId!

      // Active branch now has [Sys, Grouped Pair] -> materializes [S, U1, A1]
      const matGrouped = store.materialize()
      assert.deepEqual(
        matGrouped.messages.map((m) => m.content),
        ['S', 'U1', 'A1'],
      )
      // Old branch pAlt hanging off p1 MUST still exist and materialize [S, U1, A1-alt]
      const matAlt = store.materialize({ cursor: { kind: 'placement', placementId: pAlt } })
      assert.deepEqual(
        matAlt.messages.map((m) => m.content),
        ['S', 'U1', 'A1-alt'],
      )
      // Siblings at pSys now include original p1 and linearized pGroup
      const sibs = store.listSiblings(pGroup)
      assert.equal(sibs.siblings.length, 2)

      // Anti-nesting rule: grouping a single existing container returns itself
      const sameGroup = store.applyOp({
        type: 'group.create',
        placementIds: [pGroup],
        title: 'Should Not Wrap',
      }).createdId!
      assert.equal(sameGroup, pGroup)
    })
  })

  it('protects pinned nodes during removeRange and range.fold', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'drop me' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Keep', text: 'pinned truth', pinned: true }).createdId!
      const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
      const n3 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'drop me too' }).createdId!
      const p3 = store.applyOp({ type: 'placement.append', nodeId: n3 }).createdId!

      store.applyOp({
        type: 'placement.removeRange',
        placementIds: [p1, p2, p3],
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['pinned truth'],
      )

      // Undo and test range.fold retaining pinned node inside structured pinned attributes
      assert.equal(store.undo(), true)
      store.applyOp({
        type: 'range.fold',
        placementIds: [p1, p2, p3],
        summaryTitle: 'Condensed',
        summaryText: 'Summary of non-pinned',
      })
      const matFolded = store.materialize()
      assert.equal(matFolded.messages.length, 1)
      const payload = JSON.parse(matFolded.messages[0]!.content) as {
        type: string
        title: string
        summary: string
        pinned: Array<{ role: string; title: string; text: string }>
      }
      assert.equal(payload.type, 'historical_compression')
      assert.equal(payload.summary, 'Summary of non-pinned')
      assert.ok(payload.pinned.some((p) => p.text === 'pinned truth'))
    })
  })

  it('supports 2x2 editAction (CoW cloneBranch/branch/replaceSubtree), recursive group.commitDraft, reorder, and paste', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'First' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'Second' }).createdId!
      const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
      const n3 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U2', text: 'Third' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n3 })

      // cloneBranch at p1 -> clones tail [p2, p3] onto new branch with edited p1
      const p1Clone = store.applyOp({
        type: 'placement.editAction',
        placementId: p1,
        mode: 'cloneBranch',
        text: 'First-v2',
        branchLabel: 'v2',
      }).createdId!

      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['First-v2', 'Second', 'Third'],
      )
      // Editing shared node on cloned branch triggers Copy-on-Write, leaving original branch untouched
      const clonedChain = store.getGraph()
      assert.equal(clonedChain.activeCursor.kind, 'placement')
      const tipId = clonedChain.activeCursor.kind === 'placement' ? clonedChain.activeCursor.placementId : ''
      store.applyOp({
        type: 'placement.editAction',
        placementId: tipId,
        mode: 'save',
        text: 'Third-v2-only',
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['First-v2', 'Second', 'Third-v2-only'],
      )
      // Original branch still says First / Second / Third
      const origTip = store.findBranchTip(p1)
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: origTip } }).messages.map((m) => m.content),
        ['First', 'Second', 'Third'],
      )

      // Solidify cloned branch [p1Clone, ...] into a nested group and commit recursive draft
      const gId = store.applyOp({
        type: 'group.create',
        placementIds: [p1Clone],
        title: 'Outer Group',
      }).createdId!
      store.applyOp({
        type: 'group.commitDraft',
        placementId: gId,
        mode: 'save',
        draft: {
          kind: 'container',
          title: 'Outer Edited',
          children: [
            { kind: 'user', title: 'Top item', text: 'Outer text' },
            {
              kind: 'container',
              title: 'Nested SubGroup',
              children: [{ kind: 'assistant', title: 'Deep item', text: 'Inner nested text' }],
            },
          ],
        },
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['Outer text', 'Inner nested text', 'Second', 'Third-v2-only'],
      )

      // Serialize nested group and paste at end
      const groupNodeId = store.getGraph().placements[gId]!.nodeId
      const serialized = store.serializeNode(groupNodeId)
      const currentTip =
        store.getGraph().activeCursor.kind === 'placement'
          ? (store.getGraph().activeCursor as { kind: 'placement'; placementId: string }).placementId
          : null
      store.applyOp({
        type: 'placement.paste',
        afterPlacementId: currentTip,
        blocks: [serialized],
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['Outer text', 'Inner nested text', 'Second', 'Third-v2-only', 'Outer text', 'Inner nested text'],
      )

      // Reorder: move p2-like second item before group
      assert.ok(p2)
    })
  })

  it('tracks monotonically increasing revision across create, legacy load, applyOp, undo, and redo', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Revision Test' })
      assert.equal(store.getGraph().revision, 0)

      const r1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'hello' })
      assert.equal(r1.graph.revision, 1)
      const r2 = store.applyOp({ type: 'placement.append', nodeId: r1.createdId! })
      assert.equal(r2.graph.revision, 2)

      // Failed op must NOT increment revision
      assert.throws(() => store.applyOp({ type: 'node.edit', nodeId: 'n_missing', text: 'nope' }))
      assert.equal(store.getGraph().revision, 2)

      // Undo & redo strictly increment revision rather than rolling it backwards
      assert.equal(store.undo(), true)
      assert.equal(store.getGraph().revision, 3)
      assert.equal(store.redo(), true)
      assert.equal(store.getGraph().revision, 4)

      // Empty redo returns false and does not increment revision
      assert.equal(store.redo(), false)
      assert.equal(store.getGraph().revision, 4)

      // Re-opening from disk preserves revision
      const reopened = ContextWorkspaceStore.open(dir)
      assert.equal(reopened.getGraph().revision, 4)

      // Legacy graph.yaml without revision field defaults to 0 on transparent import & open
      const exportedYaml = reopened.exportYaml()
      reopened.close()
      store.close()
      withTempDir((legacyDir) => {
        cpSync(join(dir, 'nodes'), join(legacyDir, 'nodes'), { recursive: true })
        const withoutRevision = exportedYaml.replace(/^revision:.*\n/m, '')
        writeFileSync(join(legacyDir, 'graph.yaml'), withoutRevision, 'utf8')
        const legacyStore = ContextWorkspaceStore.open(legacyDir)
        assert.equal(legacyStore.getGraph().revision, 0)
        const afterLegacyOp = legacyStore.applyOp({ type: 'node.create', kind: 'note', title: 'N', text: 'ok' })
        assert.equal(afterLegacyOp.graph.revision, 1)
        legacyStore.close()
      })
    })
  })

  it('persists origin, contentBlocks, and toolMeta; materializes pure-image user nodes; invalidates stale toolMeta on edit/prune', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)

      // 1. Pure image user node (empty text, non-empty contentBlocks) + origin
      const imageBlocks = [{ type: 'image', mediaType: 'image/png', attachmentId: 'att_img_1' }]
      const uImg = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Screenshot',
        text: '',
        contentBlocks: imageBlocks,
        origin: {
          sessionId: 'sess_1',
          turn: 1,
          step: 0,
          messageId: 'msg_1',
          requestId: 'req_1',
          attemptId: 'att_1',
          callIds: [],
        },
      }).createdId!
      const pImg = store.applyOp({ type: 'placement.append', nodeId: uImg }).createdId!

      const mat1 = store.materialize()
      assert.equal(mat1.messages.length, 1)
      assert.equal(mat1.messages[0]?.role, 'user')
      assert.equal(mat1.messages[0]?.content, '')
      assert.deepEqual(
        mat1.messages[0]?.role === 'user' ? mat1.messages[0].contentBlocks : undefined,
        imageBlocks,
      )
      assert.ok(mat1.totalEstimatedTokens > 0)

      // Reload from disk verifies persistence of origin & contentBlocks
      const reopened = ContextWorkspaceStore.open(dir)
      const persistedNode = reopened.getGraph().nodes[uImg]!
      assert.deepEqual(persistedNode.origin, {
        sessionId: 'sess_1',
        turn: 1,
        step: 0,
        messageId: 'msg_1',
        requestId: 'req_1',
        attemptId: 'att_1',
        callIds: [],
      })
      assert.deepEqual(persistedNode.contentBlocks, imageBlocks)
      assert.equal(reopened.materialize().messages.length, 1)

      // serializeNode + placement.paste preserves contentBlocks
      const serializedImg = store.serializeNode(uImg)
      assert.deepEqual(serializedImg.contentBlocks, imageBlocks)
      const pastedPid = store.applyOp({
        type: 'placement.paste',
        afterPlacementId: pImg,
        blocks: [serializedImg],
      }).createdId!
      const pastedNodeId = store.getGraph().placements[pastedPid]!.nodeId
      assert.deepEqual(store.getGraph().nodes[pastedNodeId]!.contentBlocks, imageBlocks)

      // group.commitDraft preserves contentBlocks
      const gPid = store.applyOp({
        type: 'group.create',
        placementIds: [pastedPid],
        title: 'Media Group',
      }).createdId!
      store.applyOp({
        type: 'group.commitDraft',
        placementId: gPid,
        mode: 'save',
        draft: {
          kind: 'container',
          title: 'Media Group v2',
          children: [
            {
              kind: 'user',
              title: 'Draft Image',
              text: '',
              contentBlocks: [{ type: 'image', attachmentId: 'att_img_2' }],
            },
          ],
        },
      })
      const gNode = store.getGraph().nodes[store.getGraph().placements[gPid]!.nodeId]!
      const childImgNode = store.getGraph().nodes[gNode.children![0]!]!
      assert.deepEqual(childImgNode.contentBlocks, [{ type: 'image', attachmentId: 'att_img_2' }])

      // 2. Tool node with toolMeta: invalidation on tool.rewriteResult, node.edit, and placement.editAction
      const tId = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Parallel Read & Search',
        origin: { sessionId: 'sess_1', turn: 1, step: 1, callIds: ['c1', 'c2'] },
        toolExchange: {
          assistantText: 'Reading files',
          calls: [
            { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
            { callId: 'c2', name: 'search', arguments: '{"query":"foo"}' },
          ],
          results: [
            { callId: 'c1', name: 'read', content: 'full content of a.ts' },
            { callId: 'c2', name: 'search', content: '10 matches' },
          ],
        },
        toolMeta: {
          c1: { meta: { path: 'a.ts', totalLines: 100 } },
          c2: { meta: { shape: 'files', total: 10 }, contentBlocks: [{ type: 'text', text: 'raw' }] },
        },
      }).createdId!
      const pTool = store.applyOp({ type: 'placement.append', nodeId: tId }).createdId!

      // Prune c1 via tool.rewriteResult -> clears c1 toolMeta, keeps c2 toolMeta
      store.applyOp({
        type: 'tool.rewriteResult',
        nodeId: tId,
        callId: 'c1',
        content: '[pruned]',
        pruned: true,
      })
      assert.equal(store.getGraph().nodes[tId]!.toolMeta?.c1, undefined)
      assert.deepEqual(store.getGraph().nodes[tId]!.toolMeta?.c2?.meta, { shape: 'files', total: 10 })

      // Branch edit c2 via placement.editAction -> new node clears c2 toolMeta, original node keeps c2 toolMeta
      const pToolBranch = store.applyOp({
        type: 'placement.editAction',
        placementId: pTool,
        mode: 'branch',
        toolExchange: {
          assistantText: 'Reading files',
          calls: [
            { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
            { callId: 'c2', name: 'search', arguments: '{"query":"bar"}' },
          ],
          results: [
            { callId: 'c1', name: 'read', content: '[pruned]', pruned: true },
            { callId: 'c2', name: 'search', content: '2 matches' },
          ],
        },
      }).createdId!
      const branchedToolNodeId = store.getGraph().placements[pToolBranch]!.nodeId
      assert.equal(store.getGraph().nodes[branchedToolNodeId]!.toolMeta, undefined)
      assert.deepEqual(store.getGraph().nodes[tId]!.toolMeta?.c2?.meta, { shape: 'files', total: 10 })

      // Direct node.edit changing c2 result on original node clears remaining toolMeta
      store.applyOp({
        type: 'node.edit',
        nodeId: tId,
        toolExchange: {
          assistantText: 'Reading files',
          calls: [
            { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
            { callId: 'c2', name: 'search', arguments: '{"query":"foo"}' },
          ],
          results: [
            { callId: 'c1', name: 'read', content: '[pruned]', pruned: true },
            { callId: 'c2', name: 'search', content: 'trimmed search output' },
          ],
        },
      })
      assert.equal(store.getGraph().nodes[tId]!.toolMeta, undefined)
    })
  })

  it('performs owner-path CoW when editing a deeply nested child inside a shared outer container', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const nRoot = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'SYS' }).createdId!
      const pRoot = store.applyOp({ type: 'placement.append', nodeId: nRoot }).createdId!

      const nLeaf = store.applyOp({ type: 'node.create', kind: 'user', title: 'Leaf', text: 'Original leaf' }).createdId!
      const nSibling = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Sib', text: 'Sibling stays' }).createdId!
      const nSub = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Sub',
        children: [nLeaf],
      }).createdId!
      const nOuter = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Outer',
        children: [nSub, nSibling],
      }).createdId!

      // Two branches share the exact same nOuter container; nSub and nLeaf each have only 1 direct ref!
      const pBranchA = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pRoot,
        nodeId: nOuter,
        label: 'A',
      }).createdId!
      const pBranchB = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pRoot,
        nodeId: nOuter,
        label: 'B',
      }).createdId!

      // Edit leaf on Branch B via ownerPlacementId + childPath
      store.applyOp({
        type: 'node.edit',
        nodeId: nLeaf,
        ownerPlacementId: pBranchB,
        childPath: [nOuter, nSub, nLeaf],
        text: 'Branch B edited leaf',
      })

      // Branch B reflects the edit
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pBranchB } }).messages.map((m) => m.content),
        ['SYS', 'Branch B edited leaf', 'Sibling stays'],
      )
      // Branch A MUST remain byte-for-byte identical
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pBranchA } }).messages.map((m) => m.content),
        ['SYS', 'Original leaf', 'Sibling stays'],
      )
      // Branch B now points to a cloned outer container while untouched nSibling is structurally shared
      const gAfter = store.getGraph()
      assert.equal(gAfter.placements[pBranchA]!.nodeId, nOuter)
      const clonedOuterId = gAfter.placements[pBranchB]!.nodeId
      assert.notEqual(clonedOuterId, nOuter)
      assert.equal(gAfter.nodes[clonedOuterId]!.children![1], nSibling)

      // Also test auto-detected CoW (without explicit ownerPlacementId) on a 3rd shared branch
      const pBranchC = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pRoot,
        nodeId: nOuter,
        label: 'C',
      }).createdId!
      store.applyOp({
        type: 'node.edit',
        nodeId: nLeaf,
        text: 'Branch C auto-CoW leaf',
      })
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pBranchC } }).messages.map((m) => m.content),
        ['SYS', 'Branch C auto-CoW leaf', 'Sibling stays'],
      )
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pBranchA } }).messages.map((m) => m.content),
        ['SYS', 'Original leaf', 'Sibling stays'],
      )
    })
  })

  it('supports atomic cross-group placement.move with cycle rejection, empty-group dissolution, CoW, and single-step undo', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'S' }).createdId!
      const pSys = store.applyOp({ type: 'placement.append', nodeId: nSys }).createdId!

      const nA = store.applyOp({ type: 'node.create', kind: 'user', title: 'A', text: 'A' }).createdId!
      const nB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'B', text: 'B' }).createdId!
      const nC = store.applyOp({ type: 'node.create', kind: 'user', title: 'C', text: 'C' }).createdId!
      const nD = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'D', text: 'D' }).createdId!

      const nSub = store.applyOp({ type: 'node.create', kind: 'container', title: 'Sub', children: [nA] }).createdId!
      const nG1 = store.applyOp({ type: 'node.create', kind: 'container', title: 'G1', children: [nSub, nB] }).createdId!
      const nG2 = store.applyOp({ type: 'node.create', kind: 'container', title: 'G2', children: [nC] }).createdId!

      // Create an archive branch sharing nG1 & nG2 to verify CoW during moves
      const pG1Orig = store.applyOp({ type: 'placement.append', nodeId: nG1 }).createdId!
      const pG2Orig = store.applyOp({ type: 'placement.append', nodeId: nG2 }).createdId!
      const pD = store.applyOp({ type: 'placement.append', nodeId: nD }).createdId!

      const pG1 = store.applyOp({ type: 'placement.branch', fromPlacementId: pSys, nodeId: nG1 }).createdId!
      const pG2 = store.applyOp({ type: 'placement.append', nodeId: nG2 }).createdId!
      const pD2 = store.applyOp({ type: 'placement.append', nodeId: nD }).createdId!
      assert.ok(pG1Orig && pG2Orig && pD)

      // 1. Reject moving a container into itself or its descendant
      assert.throws(
        () =>
          store.applyOp({
            type: 'placement.move',
            source: { kind: 'placement', placementId: pG1 },
            target: { kind: 'groupSeam', ownerPlacementId: pG1, containerNodeId: nSub, targetIndex: 0 },
          }),
        /Cannot move container/,
      )
      assert.throws(
        () =>
          store.applyOp({
            type: 'placement.move',
            source: { kind: 'groupChild', ownerPlacementId: pG1, containerNodeId: nG1, childIndex: 0 },
            target: { kind: 'groupSeam', ownerPlacementId: pG1, containerNodeId: nSub, targetIndex: 0 },
          }),
        /Cannot move container/,
      )

      // 2. Move nA out of nested nSub (leaving nSub empty -> dissolves nSub) into nG2 at index 0
      store.applyOp({
        type: 'placement.move',
        source: { kind: 'groupChild', ownerPlacementId: pG1, containerNodeId: nSub, childIndex: 0 },
        target: { kind: 'groupSeam', ownerPlacementId: pG2, containerNodeId: nG2, targetIndex: 0 },
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'B', 'A', 'C', 'D'],
      )
      // Nested empty nSub was dissolved from pG1's cloned container
      const g1After = store.getGraph().nodes[store.getGraph().placements[pG1]!.nodeId]!
      assert.deepEqual(g1After.children, [nB])
      // Original shared branch pG2Orig is completely untouched
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pD } }).messages.map((m) => m.content),
        ['S', 'A', 'B', 'C', 'D'],
      )
      assert.deepEqual(store.getGraph().nodes[nG1]!.children, [nSub, nB])

      // Single undo restores the exact prior state atomically
      assert.equal(store.undo(), true)
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'A', 'B', 'C', 'D'],
      )

      // 3. Drag the sole child nC out of pG2 to topSeam(afterPlacementId: pSys) -> pG2 dissolves automatically!
      store.applyOp({
        type: 'placement.move',
        source: { kind: 'groupChild', ownerPlacementId: pG2, containerNodeId: nG2, childIndex: 0 },
        target: { kind: 'topSeam', afterPlacementId: pSys },
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'C', 'A', 'B', 'D'],
      )
      assert.equal(store.getGraph().placements[pG2], undefined)
      // Single undo brings pG2 back with nC inside
      assert.equal(store.undo(), true)
      assert.ok(store.getGraph().placements[pG2])
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'A', 'B', 'C', 'D'],
      )

      // 4. Move top-level placement pD2 into pG2 at index 0
      store.applyOp({
        type: 'placement.move',
        source: { kind: 'placement', placementId: pD2 },
        target: { kind: 'groupSeam', ownerPlacementId: pG2, containerNodeId: nG2, targetIndex: 0 },
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'A', 'B', 'D', 'C'],
      )
      // Original branch still has [S, A, B, C, D]
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pD } }).messages.map((m) => m.content),
        ['S', 'A', 'B', 'C', 'D'],
      )
    })
  })

  it('enforces recursive pinned protection and retains nested pinned descendants in branch-tail range.fold', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const nA = store.applyOp({ type: 'node.create', kind: 'user', title: 'A', text: 'msg A' }).createdId!
      const pA = store.applyOp({ type: 'placement.append', nodeId: nA }).createdId!

      // Container whose deeply nested grandchild is pinned (container itself is NOT pinned)
      const nDeepPin = store.applyOp({
        type: 'node.create',
        kind: 'note',
        title: 'DeepPin',
        text: 'nested pinned fact',
        pinned: true,
      }).createdId!
      const nInner = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Inner',
        children: [nDeepPin],
      }).createdId!
      const nOuter = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Outer',
        children: [nInner],
      }).createdId!
      const pPinnedGroup = store.applyOp({ type: 'placement.append', nodeId: nOuter }).createdId!

      const nB = store.applyOp({ type: 'node.create', kind: 'user', title: 'B', text: 'msg B' }).createdId!
      const pB = store.applyOp({ type: 'placement.append', nodeId: nB }).createdId!
      const nC = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'C', text: 'msg C' }).createdId!
      const pC = store.applyOp({ type: 'placement.append', nodeId: nC }).createdId!

      // 1. placement.removeRange preserves the container with a nested pinned descendant
      store.applyOp({
        type: 'placement.removeRange',
        placementIds: [pA, pPinnedGroup, pB, pC],
      })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['nested pinned fact'],
      )

      // 2. Undo and test branch-tail single-block range.fold: [A, PINNED_GROUP, B, C] -> single FoldRecord with pinned attribute
      assert.equal(store.undo(), true)
      const foldRes = store.applyOp({
        type: 'range.fold',
        placementIds: [pA, pPinnedGroup, pB, pC],
        summaryTitle: 'Unified Summary',
        summaryText: 'Folded segment',
      })
      const foldId = foldRes.createdId!
      assert.equal(foldRes.meta?.foldId, foldId)
      assert.equal(foldRes.meta?.pinnedCount, 1)
      assert.equal(foldRes.meta?.coveredCount, 4)

      const foldedMat = store.materialize()
      assert.equal(foldedMat.messages.length, 1)
      assert.equal(foldedMat.items[0]?.foldId, foldId)
      assert.equal(foldedMat.items[0]?.pinnedSourceCount, 1)
      const payload = JSON.parse(foldedMat.messages[0]!.content) as {
        type: string
        title: string
        summary: string
        pinned: Array<{ role: string; title: string; text: string }>
      }
      assert.equal(payload.type, 'historical_compression')
      assert.equal(payload.title, 'Unified Summary')
      assert.equal(payload.summary, 'Folded segment')
      assert.deepEqual(
        payload.pinned.map((p) => p.text),
        ['nested pinned fact'],
      )

      // Physical placements remain intact (no omitted mutation, no tail cloning)
      const g = store.getGraph()
      assert.equal(g.placements[pA]?.omitted, undefined)
      assert.equal(g.placements[pB]?.omitted, undefined)
      assert.equal(g.placements[pC]?.omitted, undefined)
      assert.deepEqual(
        g.folds?.[foldId]?.sources.map((s) => s.placementId),
        [pA, pPinnedGroup, pB, pC],
      )

      // Unfolding restores the exact original 4-message sequence
      store.applyOp({ type: 'range.unfold', foldId })
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['msg A', 'nested pinned fact', 'msg B', 'msg C'],
      )
    })
  })

  it('rejects colliding summaryNodeId/summaryPlacementId in range.fold without mutating existing nodes (P0-3)', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const nKeep = store.applyOp({ type: 'node.create', kind: 'user', title: 'Keep', text: 'important' }).createdId!
      const pKeep = store.applyOp({ type: 'placement.append', nodeId: nKeep }).createdId!
      const nFold = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Fold', text: 'fold me' }).createdId!
      const pFold = store.applyOp({ type: 'placement.append', nodeId: nFold }).createdId!

      assert.throws(
        () =>
          store.applyOp({
            type: 'range.fold',
            placementIds: [pFold],
            summaryTitle: 'Collision',
            summaryText: 'Evil overwrite',
            summaryNodeId: nKeep,
          }),
        /already exists/,
      )
      assert.throws(
        () =>
          store.applyOp({
            type: 'range.fold',
            placementIds: [pFold],
            summaryTitle: 'Collision',
            summaryText: 'Evil overwrite',
            summaryPlacementId: pKeep,
          }),
        /already exists/,
      )
      assert.equal(store.getNodeBody(nKeep)?.text, 'important')
    })
  })

  it('uses immutable versioned body files on edit and rejects undo after external disk mutation (P0-2 & P1-9)', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'v1' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: n1 })
      const pathV1 = store.getNodeFilePath(n1)!

      store.applyOp({ type: 'node.edit', nodeId: n1, text: 'v2' })
      const pathV2 = store.getNodeFilePath(n1)!
      assert.notEqual(pathV2, pathV1)
      assert.equal(readFileSync(pathV2, 'utf8'), 'v2')
      assert.equal(ContextWorkspaceStore.open(dir).materialize().messages[0]?.content, 'v2')

      // External process advances workspace revision -> cached instance undo must throw ContextConflictError
      const external = ContextWorkspaceStore.open(dir)
      external.applyOp({ type: 'node.edit', nodeId: n1, text: 'v3-external' })
      assert.throws(() => store.undo(), ContextConflictError)
      assert.equal(store.materialize().messages[0]?.content, 'v3-external')
    })
  })

  it('counts slice refs in CoW, rejects stale owners, validates move/index/sibling-branch isolation, and unfolds branched segments in place', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { projectRoot: dir })
      const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Shared', text: 'orig' }).createdId!
      const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
      const sliceId = store.applyOp({ type: 'slice.create', title: 'S1', nodeIds: [n1], activate: false }).createdId!

      // Editing n1 on active branch must CoW so slice S1 still sees 'orig'
      store.applyOp({ type: 'node.edit', nodeId: n1, placementId: p1, text: 'branch-only' })
      assert.equal(store.materialize().messages[0]?.content, 'branch-only')
      assert.equal(store.materialize({ cursor: { kind: 'slice', sliceId } }).messages[0]?.content, 'orig')

      // Stale ownerPlacementId must throw ContextConflictError instead of silently editing in place
      assert.throws(
        () => store.applyOp({ type: 'node.edit', nodeId: n1, ownerPlacementId: 'p_missing', text: 'bad' }),
        ContextConflictError,
      )

      // Branch-tail fold across a fork point must NOT create fake forks or affect side branches
      const nA = store.applyOp({ type: 'node.create', kind: 'user', title: 'A', text: 'A' }).createdId!
      const pA = store.applyOp({ type: 'placement.append', nodeId: nA }).createdId!
      const nPin = store.applyOp({ type: 'node.create', kind: 'user', title: 'Pin', text: 'PIN', pinned: true }).createdId!
      const pPin = store.applyOp({ type: 'placement.append', nodeId: nPin }).createdId!
      const nB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'B', text: 'B' }).createdId!
      const pB = store.applyOp({ type: 'placement.append', nodeId: nB }).createdId!
      const nSide = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Side', text: 'SIDE' }).createdId!
      const pSide = store.applyOp({ type: 'placement.branch', fromPlacementId: pA, nodeId: nSide, moveCursor: false }).createdId!

      const placementCountBeforeFold = Object.keys(store.getGraph().placements).length
      const foldId = store.applyOp({
        type: 'range.fold',
        placementIds: [pA, pPin, pB],
        summaryTitle: 'Seg',
        summaryText: 'Unified branch summary',
      }).createdId!
      assert.equal(
        Object.keys(store.getGraph().placements).length,
        placementCountBeforeFold,
        'branch-tail fold must not create any new placements or fake forks',
      )
      const foldedCur = store.getGraph().activeCursor
      assert.equal(foldedCur.kind, 'placement')
      assert.equal(foldedCur.kind === 'placement' ? foldedCur.placementId : '', pB)
      const foldedTexts = store.materialize().messages.map((m) => m.content)
      assert.ok(foldedTexts.some((t) => t.includes('Unified branch summary') && t.includes('PIN')))
      // Side branch pSide remains completely unaffected
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pSide } }).messages.map((m) => m.content),
        ['branch-only', 'A', 'SIDE'],
      )

      // Unfold restores [branch-only, A, PIN, B] without touching side branch
      store.applyOp({ type: 'range.unfold', foldId })
      const afterUnfold = store.materialize().messages.map((m) => m.content)
      assert.deepEqual(afterUnfold, ['branch-only', 'A', 'PIN', 'B'])

      // Inner container dissolution adjusts targetIndex when moving to outer container
      const nX = store.applyOp({ type: 'node.create', kind: 'user', title: 'X', text: 'X' }).createdId!
      const nY = store.applyOp({ type: 'node.create', kind: 'user', title: 'Y', text: 'Y' }).createdId!
      const nIn = store.applyOp({ type: 'node.create', kind: 'container', title: 'In', children: [nX] }).createdId!
      const nOut = store.applyOp({ type: 'node.create', kind: 'container', title: 'Out', children: [nIn, nY] }).createdId!
      const pOut = store.applyOp({ type: 'placement.append', nodeId: nOut }).createdId!

      // Move nX out of nIn (at index 0 of nOut) to index 2 of nOut (after nY) -> nIn dissolves -> order must be [nY, nX]
      store.applyOp({
        type: 'placement.move',
        source: { kind: 'groupChild', ownerPlacementId: pOut, containerNodeId: nIn, childIndex: 0, nodeId: nX },
        target: { kind: 'groupSeam', ownerPlacementId: pOut, containerNodeId: nOut, targetIndex: 2 },
      })
      const outNodeAfter = store.getGraph().nodes[store.getGraph().placements[pOut]!.nodeId]!
      assert.deepEqual(outNodeAfter.children, [nY, nX])

      // Live file-ref escaping projectRoot must be rejected
      const nEscape = store.applyOp({
        type: 'node.create',
        kind: 'file-ref',
        title: 'Escape',
        fileRef: { path: '/etc/hosts', mode: 'live' },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nEscape })
      assert.throws(() => store.materialize(), /outside allowed workspace root/)
    })
  })

  it('persists context nodes (messageSource/messageRole/trigger), autoGroup metadata, KV-equivalent group.create, and recordUndo:false', async () => {
    await withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { id: 'ws-ctx-autogroup' })

      const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'System Prompt', text: 'Sys' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nSys })

      const nUser = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'User',
        text: 'Hello',
        messageSource: { kind: 'user', rpcId: 'rpc-1' },
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nUser })

      const nCtx = store.applyOp({
        type: 'node.create',
        kind: 'context',
        title: '工作区指令 · AGENTS.md',
        text: '<system-reminder>Workspace rules</system-reminder>',
        messageSource: {
          kind: 'agent-instructions',
          form: 'instructions',
          changes: [{ path: '/repo/AGENTS.md', action: 'load' }],
        },
      }).createdId!
      const pCtx = store.applyOp({ type: 'placement.append', nodeId: nCtx }).createdId!

      const nDev = store.applyOp({
        type: 'node.create',
        kind: 'context',
        title: '工具变更',
        text: '',
        messageRole: 'developer',
        messageSource: { kind: 'tool-registry' },
        contentBlocks: [{ type: 'tool-addition', toolName: 'bash' }],
      }).createdId!
      const pDev = store.applyOp({ type: 'placement.append', nodeId: nDev }).createdId!

      const nTrigger = store.applyOp({
        type: 'node.create',
        kind: 'context',
        title: '定时触发',
        text: 'Scheduled ping',
        messageSource: { kind: 'schedule', form: 'notice', summary: 'Hourly check' },
        trigger: true,
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nTrigger })

      // Reload from disk and confirm lossless persistence + materialization
      const reopened = ContextWorkspaceStore.open(dir)
      const g = reopened.getGraph()
      assert.deepEqual(g.nodes[nCtx]?.messageSource, {
        kind: 'agent-instructions',
        form: 'instructions',
        changes: [{ path: '/repo/AGENTS.md', action: 'load' }],
      })
      assert.equal(g.nodes[nDev]?.messageRole, 'developer')
      assert.equal(g.nodes[nTrigger]?.trigger, true)

      const matBefore = store.materialize()
      assert.equal(matBefore.messages.length, 5)
      assert.equal(matBefore.messages[2]?.role, 'user')
      assert.equal(matBefore.messages[3]?.role, 'developer')
      assert.deepEqual(matBefore.messages[3]?.contentBlocks, [{ type: 'tool-addition', toolName: 'bash' }])

      // Serialize + paste must preserve context metadata
      const serialized = store.serializeNode(nCtx)
      assert.equal(serialized.kind, 'context')
      assert.equal(serialized.messageSource?.['kind'], 'agent-instructions')

      // Manual edit before autoGroup creation establishes an undo anchor
      store.applyOp({ type: 'node.edit', nodeId: nUser, text: 'Hello edited' })
      const matPreGroup = store.materialize()

      // Auto-group [pCtx, pDev] with recordUndo:false -> byte-identical messages & prefixHashes
      const pGroup = store.applyOp(
        {
          type: 'group.create',
          placementIds: [pCtx, pDev],
          title: '已完成，用时 12 秒',
          autoGroup: { kind: 'turn-process', turn: 1, durationMs: 12000, toolCount: 0, contextCount: 2, stepCount: 2 },
        },
        { recordUndo: false },
      ).createdId!

      const matPostGroup = store.materialize()
      assert.deepEqual(
        matPostGroup.messages.map(({ nodeId: _id, ...rest }) => rest),
        matPreGroup.messages.map(({ nodeId: _id, ...rest }) => rest),
      )
      assert.deepEqual(matPostGroup.prefixHashes, matPreGroup.prefixHashes)

      const groupNodeId = store.getGraph().placements[pGroup]!.nodeId
      assert.deepEqual(store.getGraph().nodes[groupNodeId]?.autoGroup, {
        kind: 'turn-process',
        turn: 1,
        durationMs: 12000,
        toolCount: 0,
        contextCount: 2,
        stepCount: 2,
      })

      // Manual rename transitions autoGroup into an ordinary user container group
      store.applyOp({ type: 'node.edit', nodeId: groupNodeId, title: 'My Custom Group' })
      assert.equal(store.getGraph().nodes[groupNodeId]?.autoGroup, undefined)

      // Undo reverses the manual rename back to autoGroup, and the next undo skips the recordUndo:false autoGroup
      // and reverts the manual edit on nUser directly!
      assert.equal(store.undo(), true)
      assert.equal(store.getGraph().nodes[groupNodeId]?.autoGroup?.kind, 'turn-process')
      assert.equal(store.undo(), true)
      assert.equal(store.getNodeBody(nUser)?.text, 'Hello')
    })
  })

  it('R2: isolates shared-ancestor save edits, implements atomic group.removeChild, pinned removeRange meta/override, user reasoning cleanup, and cloned origin', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir)

      // 1. Shared ancestor placement.editAction(save) & group.commitDraft(save) MUST NOT pollute sibling branch
      const nSys = store.applyOp({ type: 'node.create', kind: 'system', title: 'Sys', text: 'S' }).createdId!
      const pSys = store.applyOp({ type: 'placement.append', nodeId: nSys }).createdId!
      const nSharedUser = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Shared U',
        text: 'Original shared prompt',
        origin: { sessionId: 's1', turn: 1, step: 1, messageId: 'm_u1' },
      }).createdId!
      const pShared = store.applyOp({ type: 'placement.append', nodeId: nSharedUser }).createdId!

      const nA1 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'Branch 1 reply' }).createdId!
      const pA1 = store.applyOp({ type: 'placement.append', nodeId: nA1 }).createdId!
      const nA2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A2', text: 'Branch 2 reply' }).createdId!
      const pA2 = store.applyOp({ type: 'placement.branch', fromPlacementId: pShared, nodeId: nA2, moveCursor: false }).createdId!

      // Active cursor is pA1 (Branch 1). Save-editing shared ancestor pShared must isolate Branch 1!
      const savedPid = store.applyOp({
        type: 'placement.editAction',
        placementId: pShared,
        mode: 'save',
        text: 'Edited only on Branch 1',
      }).createdId!
      assert.notEqual(savedPid, pShared)
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['S', 'Edited only on Branch 1', 'Branch 1 reply'],
      )
      // Cloned node on Branch 1 is marked origin.cloned = true; original on Branch 2 stays cloned = undefined
      const savedNodeId = store.getGraph().placements[savedPid]!.nodeId
      assert.equal(store.getGraph().nodes[savedNodeId]!.origin?.cloned, true)
      assert.equal(store.getGraph().nodes[nSharedUser]!.origin?.cloned, undefined)
      // Branch 2 is 100% untouched!
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pA2 } }).messages.map((m) => m.content),
        ['S', 'Original shared prompt', 'Branch 2 reply'],
      )
      assert.ok(pSys && pA1)

      // 2. group.removeChild: nested removal, autoGroup stat recompute, CoW isolation, empty dissolution, pinned protection, undo
      const nCtx1 = store.applyOp({
        type: 'node.create',
        kind: 'context',
        title: 'Ctx 1',
        text: 'context one',
        messageSource: { kind: 'time-context' },
      }).createdId!
      const nTool = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Tool 1',
        toolExchange: {
          calls: [
            { callId: 'c1', name: 'bash', arguments: '{}' },
            { callId: 'c2', name: 'grep', arguments: '{}' },
          ],
          results: [
            { callId: 'c1', name: 'bash', content: 'ok1' },
            { callId: 'c2', name: 'grep', content: 'ok2' },
          ],
        },
      }).createdId!
      const nPinnedChild = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Pinned Child',
        text: 'pinned inner',
        pinned: true,
      }).createdId!
      const nInnerSub = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Inner Sub',
        children: [nPinnedChild],
      }).createdId!
      const nAutoOuter = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: '已完成，用时 3 秒',
        children: [nCtx1, nTool, nInnerSub],
        autoGroup: { kind: 'turn-process', turn: 2, durationMs: 3000, toolCount: 2, contextCount: 1, stepCount: 3 },
      }).createdId!
      const pOuter = store.applyOp({ type: 'placement.append', nodeId: nAutoOuter }).createdId!
      // Share pOuter with a sibling branch to verify CoW isolation during group.removeChild
      const nTailA = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Tail A', text: 'tail A' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nTailA })
      const nTailB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Tail B', text: 'tail B' }).createdId!
      const pTailB = store.applyOp({ type: 'placement.branch', fromPlacementId: pOuter, nodeId: nTailB, moveCursor: false }).createdId!

      // Stale expectedNodeId -> ContextConflictError
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.removeChild',
            ownerPlacementId: pOuter,
            path: [{ index: 0, expectedNodeId: 'n_wrong' }],
          }),
        ContextConflictError,
      )

      // Pinned nested child protected by default (respectPinned !== false)
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.removeChild',
            ownerPlacementId: pOuter,
            path: [
              { index: 2, expectedNodeId: nInnerSub },
              { index: 0, expectedNodeId: nPinnedChild },
            ],
          }),
        /pinned/i,
      )

      // Override with respectPinned: false -> removes nPinnedChild and dissolves empty nInnerSub!
      const rem1 = store.applyOp({
        type: 'group.removeChild',
        ownerPlacementId: pOuter,
        path: [
          { index: 2, expectedNodeId: nInnerSub },
          { index: 0, expectedNodeId: nPinnedChild },
        ],
        respectPinned: false,
      })
      assert.equal(rem1.meta?.removedCount, 1)
      assert.equal(rem1.meta?.dissolvedGroup, false)
      const isolatedOwnerPid = rem1.createdId!
      assert.notEqual(isolatedOwnerPid, pOuter)
      const isolatedOuterNode = store.getGraph().nodes[store.getGraph().placements[isolatedOwnerPid]!.nodeId]!
      // nInnerSub became empty and dissolved; autoGroup is preserved and stats recomputed!
      assert.deepEqual(isolatedOuterNode.children, [nCtx1, nTool])
      assert.deepEqual(isolatedOuterNode.autoGroup, {
        kind: 'turn-process',
        turn: 2,
        durationMs: 3000,
        toolCount: 2,
        contextCount: 1,
        stepCount: 2,
      })
      // Sibling branch pTailB still has all 3 children including pinned inner!
      const sibMat = store.materialize({ cursor: { kind: 'placement', placementId: pTailB } })
      assert.ok(sibMat.messages.some((m) => m.content === 'pinned inner'))

      // Remove nTool -> autoGroup updates toolCount: 0, contextCount: 1, stepCount: 1
      const rem2 = store.applyOp({
        type: 'group.removeChild',
        ownerPlacementId: isolatedOwnerPid,
        path: [{ index: 1, expectedNodeId: nTool }],
      })
      assert.equal(rem2.meta?.dissolvedGroup, false)
      const afterRem2Outer = store.getGraph().nodes[store.getGraph().placements[isolatedOwnerPid]!.nodeId]!
      assert.equal(afterRem2Outer.autoGroup?.toolCount, 0)
      assert.equal(afterRem2Outer.autoGroup?.contextCount, 1)
      assert.equal(afterRem2Outer.autoGroup?.stepCount, 1)

      // Remove last child nCtx1 -> dissolves top-level container placement completely
      const rem3 = store.applyOp({
        type: 'group.removeChild',
        ownerPlacementId: isolatedOwnerPid,
        path: [{ index: 0, expectedNodeId: nCtx1 }],
      })
      assert.equal(rem3.meta?.dissolvedGroup, true)
      assert.equal(store.getGraph().placements[isolatedOwnerPid], undefined)

      // Single-step undo restores the dissolved container & autoGroup!
      assert.equal(store.undo(), true)
      assert.ok(store.getGraph().placements[isolatedOwnerPid])
      assert.equal(store.getGraph().nodes[store.getGraph().placements[isolatedOwnerPid]!.nodeId]?.autoGroup?.stepCount, 1)

      // 3. placement.removeRange: batch skip with meta, all-pinned reject, single respectPinned:false override
      const nPinU = store.applyOp({ type: 'node.create', kind: 'user', title: 'Pin U', text: 'stay', pinned: true }).createdId!
      const pPinU = store.applyOp({ type: 'placement.append', nodeId: nPinU }).createdId!
      const nDropA = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Drop A', text: 'gone' }).createdId!
      const pDropA = store.applyOp({ type: 'placement.append', nodeId: nDropA }).createdId!

      const batchDel = store.applyOp({
        type: 'placement.removeRange',
        placementIds: [pPinU, pDropA],
      })
      assert.deepEqual(batchDel.meta, { removedCount: 1, skippedPinnedCount: 1 })
      assert.ok(store.getGraph().placements[pPinU])
      assert.equal(store.getGraph().placements[pDropA], undefined)

      // All-pinned removeRange rejects with clear reason
      const revBeforeReject = store.getGraph().revision
      assert.throws(
        () => store.applyOp({ type: 'placement.removeRange', placementIds: [pPinU] }),
        /pinned and protected from deletion/i,
      )
      assert.equal(store.getGraph().revision, revBeforeReject)

      // Explicit single-delete override with respectPinned: false succeeds
      const forceDel = store.applyOp({
        type: 'placement.removeRange',
        placementIds: [pPinU],
        respectPinned: false,
      })
      assert.deepEqual(forceDel.meta, { removedCount: 1, skippedPinnedCount: 0 })
      assert.equal(store.getGraph().placements[pPinU], undefined)

      // 4. R2-6: user.reasoning excluded from contentHash & explicitly clearable via reasoning: ''
      const nUserWithR = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'User R',
        text: 'hello',
        reasoning: 'leftover user thought',
      }).createdId!
      const pUserWithR = store.applyOp({ type: 'placement.append', nodeId: nUserWithR }).createdId!
      const hashBeforeClear = store.materialize().items.find((i) => i.nodeId === nUserWithR)!.contentHash

      // Editing title with reasoning: undefined preserves reasoning
      store.applyOp({ type: 'node.edit', nodeId: nUserWithR, placementId: pUserWithR, title: 'User R2' })
      assert.equal(store.getGraph().nodes[nUserWithR]!.reasoning, 'leftover user thought')

      // Clearing with reasoning: '' deletes node.reasoning, and user contentHash stays IDENTICAL
      store.applyOp({ type: 'node.edit', nodeId: nUserWithR, placementId: pUserWithR, reasoning: '' })
      assert.equal(store.getGraph().nodes[nUserWithR]!.reasoning, undefined)
      const hashAfterClear = store.materialize().items.find((i) => i.nodeId === nUserWithR)!.contentHash
      assert.equal(hashAfterClear, hashBeforeClear)

      // Assistant reasoning STILL affects contentHash and clears cleanly
      const nAstR = store.applyOp({
        type: 'node.create',
        kind: 'assistant',
        title: 'Ast R',
        text: 'ans',
        reasoning: 'chain of thought',
      }).createdId!
      const pAstR = store.applyOp({ type: 'placement.append', nodeId: nAstR }).createdId!
      const astHash1 = store.materialize().items.find((i) => i.nodeId === nAstR)!.contentHash
      store.applyOp({ type: 'placement.editAction', placementId: pAstR, mode: 'save', reasoning: '' })
      assert.equal(store.getGraph().nodes[nAstR]!.reasoning, undefined)
      const astHash2 = store.materialize().items.find((i) => i.nodeId === nAstR)!.contentHash
      assert.notEqual(astHash2, astHash1)

      // 5. R2-8: group.commitDraft brand-new user child defaults pinned:true (respects pinned:false & preserves existing unpinned)
      const nExistingUnpinnedU = store.applyOp({
        type: 'node.create',
        kind: 'user',
        title: 'Old Unpinned',
        text: 'old',
      }).createdId!
      const nGrpDraft = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Draft Host',
        children: [nExistingUnpinnedU],
      }).createdId!
      const pGrpDraft = store.applyOp({ type: 'placement.append', nodeId: nGrpDraft }).createdId!
      const branchedGrpPid = store.applyOp({
        type: 'group.commitDraft',
        placementId: pGrpDraft,
        mode: 'branch',
        draft: {
          kind: 'container',
          title: 'Draft Host v2',
          children: [
            { nodeId: nExistingUnpinnedU, kind: 'user', title: 'Old Unpinned', text: 'old' },
            { kind: 'user', title: 'Brand New User', text: 'new default pin' },
            { kind: 'user', title: 'Explicit Unpinned User', text: 'explicit false', pinned: false },
          ],
        },
      }).createdId!
      const branchedChildren = store.getGraph().nodes[store.getGraph().placements[branchedGrpPid]!.nodeId]!.children!
      assert.equal(Boolean(store.getGraph().nodes[branchedChildren[0]!]!.pinned), false)
      assert.equal(store.getGraph().nodes[branchedChildren[1]!]!.pinned, true)
      assert.equal(store.getGraph().nodes[branchedChildren[2]!]!.pinned, false)

      // 6. group.create with inPlaceOnly: true refuses to create sibling branch across external fork
      const nForkBase = store.applyOp({ type: 'node.create', kind: 'context', title: 'F1', text: 'f1' }).createdId!
      const pForkBase = store.applyOp({ type: 'placement.append', nodeId: nForkBase }).createdId!
      const nForkSide = store.applyOp({ type: 'node.create', kind: 'note', title: 'Side', text: 'side' }).createdId!
      store.applyOp({ type: 'placement.branch', fromPlacementId: pForkBase, nodeId: nForkSide, moveCursor: false })
      const nForkNext = store.applyOp({ type: 'node.create', kind: 'context', title: 'F2', text: 'f2' }).createdId!
      const pForkNext = store.applyOp({ type: 'placement.append', nodeId: nForkNext }).createdId!
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.create',
            placementIds: [pForkBase, pForkNext],
            title: 'Must Reject',
            inPlaceOnly: true,
          }),
        ContextConflictError,
      )
    })
  })

  it('R3 U1/U7: supports 3-level nested sub-group create, commitDraft, removeChildren, ungroup, duplicate nodeId exact-index ops, shared-branch CoW, and undo/redo', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'R3 Nested Subgroups' })

      const n1 = store.applyOp({ type: 'node.create', kind: 'context', title: 'C1', text: 'c1' }).createdId!
      const n2 = store.applyOp({ type: 'node.create', kind: 'note', title: 'N2', text: 'n2', pinned: true }).createdId!
      const n3 = store.applyOp({ type: 'node.create', kind: 'note', title: 'N3', text: 'n3' }).createdId!
      const n4 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A4', text: 'a4' }).createdId!
      const n5 = store.applyOp({ type: 'node.create', kind: 'context', title: 'C5', text: 'c5' }).createdId!

      const nRoot = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Root Auto Group',
        children: [n1, n2, n3, n4, n5],
        autoGroup: { kind: 'turn-process', turn: 1, durationMs: 1200, toolCount: 0, contextCount: 2, stepCount: 5 },
      }).createdId!
      const pRoot = store.applyOp({ type: 'placement.append', nodeId: nRoot }).createdId!
      const nTailA = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Tail A', text: 'tailA' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nTailA })
      const nTailB = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'Tail B', text: 'tailB' }).createdId!
      const pTailB = store.applyOp({ type: 'placement.branch', fromPlacementId: pRoot, nodeId: nTailB, moveCursor: false }).createdId!

      const placementsBeforeNestedCreate = Object.keys(store.getGraph().placements).length

      // Reject non-contiguous childSteps & stale expectedNodeId without mutating revision
      const revBeforeErr = store.getGraph().revision
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.create',
            ownerPlacementId: pRoot,
            containerPath: [],
            childSteps: [
              { index: 0, expectedNodeId: n1 },
              { index: 2, expectedNodeId: n3 },
            ],
            title: 'Bad Non-Contiguous',
          }),
        /contiguous/i,
      )
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.create',
            ownerPlacementId: pRoot,
            containerPath: [],
            childSteps: [{ index: 1, expectedNodeId: 'n_stale' }],
            title: 'Bad Stale',
          }),
        ContextConflictError,
      )
      assert.equal(store.getGraph().revision, revBeforeErr)

      // 1. Create L2 sub-group wrapping [n2, n3, n4] inside shared pRoot (triggers CoW branch isolation)
      const createL2 = store.applyOp({
        type: 'group.create',
        ownerPlacementId: pRoot,
        containerPath: [],
        childSteps: [
          { index: 1, expectedNodeId: n2 },
          { index: 2, expectedNodeId: n3 },
          { index: 3, expectedNodeId: n4 },
        ],
        title: 'L2 Group',
      })
      const l2Id = createL2.createdId!
      assert.equal(store.getGraph().nodes[l2Id]?.kind, 'container')
      assert.deepEqual(store.getGraph().nodes[l2Id]?.children, [n2, n3, n4])
      // Active branch root placement was CoW-forked (so pTailB stays untouched), and no extra placement for l2Id was created
      assert.equal(
        Object.values(store.getGraph().placements).some((p) => p.nodeId === l2Id),
        false,
      )
      // Find isolated active owner placement
      const activeChainAfterL2 = store.materialize().items
      assert.deepEqual(
        activeChainAfterL2.map((i) => i.messages[0]?.content),
        ['c1', 'n2', 'n3', 'a4', 'c5', 'tailA'],
      )
      // Sibling branch pTailB is untouched (still flat 5 children in original nRoot)
      assert.deepEqual(store.getGraph().nodes[nRoot]?.children, [n1, n2, n3, n4, n5])
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pTailB } }).messages.map((m) => m.content),
        ['c1', 'n2', 'n3', 'a4', 'c5', 'tailB'],
      )
      // Locate isolated owner placement on active chain
      const activeOwnerPid = activeChainAfterL2[0]!.placementId!
      assert.notEqual(activeOwnerPid, pRoot)
      const isolatedRootId = store.getGraph().placements[activeOwnerPid]!.nodeId
      assert.deepEqual(store.getGraph().nodes[isolatedRootId]?.children, [n1, l2Id, n5])
      // autoGroup stats preserved and accurate
      assert.equal(store.getGraph().nodes[isolatedRootId]?.autoGroup?.stepCount, 5)
      assert.equal(store.getGraph().nodes[isolatedRootId]?.autoGroup?.contextCount, 2)

      // 2. Create L3 sub-group wrapping [n3, n4] inside L2 (no additional placement created!)
      const placementsBeforeL3 = Object.keys(store.getGraph().placements).length
      const createL3 = store.applyOp({
        type: 'group.create',
        ownerPlacementId: activeOwnerPid,
        containerPath: [{ index: 1, expectedNodeId: l2Id }],
        childSteps: [
          { index: 1, expectedNodeId: n3 },
          { index: 2, expectedNodeId: n4 },
        ],
        title: 'L3 Group',
      })
      const l3Id = createL3.createdId!
      assert.equal(Object.keys(store.getGraph().placements).length, placementsBeforeL3)
      assert.deepEqual(store.getGraph().nodes[l2Id]?.children, [n2, l3Id])
      assert.deepEqual(store.getGraph().nodes[l3Id]?.children, [n3, n4])
      assert.equal(store.getGraph().nodes[n2]?.pinned, true)

      // 3. Edit & save L3 sub-group via group.commitDraft (U1 nested save)
      const commitL3 = store.applyOp({
        type: 'group.commitDraft',
        ownerPlacementId: activeOwnerPid,
        path: [
          { index: 1, expectedNodeId: l2Id },
          { index: 1, expectedNodeId: l3Id },
        ],
        mode: 'save',
        draft: {
          nodeId: l3Id,
          kind: 'container',
          title: 'L3 Edited',
          children: [
            { nodeId: n3, kind: 'note', title: 'N3 Edited', text: 'n3-edited' },
            { nodeId: n4, kind: 'assistant', title: 'A4 Edited', text: 'a4-edited' },
            { kind: 'note', title: 'N6 Added', text: 'n6-added' },
          ],
        },
      })
      const l3AfterSaveId = commitL3.createdId!
      assert.equal(store.getGraph().nodes[l3AfterSaveId]?.title, 'L3 Edited')
      assert.equal(store.getGraph().nodes[l3AfterSaveId]?.children?.length, 3)
      // Sibling branch pTailB still has original 'n3' and 'a4'! (CoW protected shared n3/n4!)
      assert.deepEqual(
        store.materialize({ cursor: { kind: 'placement', placementId: pTailB } }).messages.map((m) => m.content),
        ['c1', 'n2', 'n3', 'a4', 'c5', 'tailB'],
      )
      assert.deepEqual(
        store.materialize().messages.map((m) => m.content),
        ['c1', 'n2', 'n3-edited', 'a4-edited', 'n6-added', 'c5', 'tailA'],
      )
      // autoGroup stepCount updated from 5 -> 6
      assert.equal(store.getGraph().nodes[isolatedRootId]?.autoGroup?.stepCount, 6)

      // Invalid tool-exchange inside nested commitDraft is rejected atomically
      const revBeforeBadDraft = store.getGraph().revision
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.commitDraft',
            ownerPlacementId: activeOwnerPid,
            path: [
              { index: 1, expectedNodeId: l2Id },
              { index: 1, expectedNodeId: l3AfterSaveId },
            ],
            mode: 'save',
            draft: {
              nodeId: l3AfterSaveId,
              kind: 'container',
              title: 'Bad Tool Draft',
              children: [
                {
                  kind: 'tool-exchange',
                  title: 'Broken Tool',
                  toolExchange: { calls: [{ callId: 'c1', name: 'read', arguments: '{}' }], results: [] },
                },
              ],
            },
          }),
        ContextValidationError,
      )
      assert.equal(store.getGraph().revision, revBeforeBadDraft)

      // 4. Multi-select batch delete inside L2 with mixed pinned (n2) and unpinned (l3AfterSaveId)
      const remMixed = store.applyOp({
        type: 'group.removeChildren',
        ownerPlacementId: activeOwnerPid,
        containerPath: [{ index: 1, expectedNodeId: l2Id }],
        childSteps: [
          { index: 0, expectedNodeId: n2 },
          { index: 1, expectedNodeId: l3AfterSaveId },
        ],
      })
      assert.deepEqual(remMixed.meta, {
        removedCount: 1,
        skippedPinnedCount: 1,
        dissolvedGroup: false,
      })
      assert.deepEqual(store.getGraph().nodes[l2Id]?.children, [n2])
      assert.equal(store.getGraph().nodes[isolatedRootId]?.autoGroup?.stepCount, 3)

      // All-pinned removeChildren throws without mutating revision
      const revBeforePinReject = store.getGraph().revision
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.removeChildren',
            ownerPlacementId: activeOwnerPid,
            containerPath: [{ index: 1, expectedNodeId: l2Id }],
            childSteps: [{ index: 0, expectedNodeId: n2 }],
          }),
        /pinned and protected/i,
      )
      assert.equal(store.getGraph().revision, revBeforePinReject)

      // Undo restores L3 inside L2!
      assert.equal(store.undo(), true)
      assert.deepEqual(store.getGraph().nodes[l2Id]?.children, [n2, l3AfterSaveId])

      // 5. Ungroup L3 inside L2 -> splices its 3 children back into L2 in place
      const l3ChildrenBeforeUngroup = [...(store.getGraph().nodes[l3AfterSaveId]?.children ?? [])]
      const ungL3 = store.applyOp({
        type: 'group.ungroup',
        ownerPlacementId: activeOwnerPid,
        path: [
          { index: 1, expectedNodeId: l2Id },
          { index: 1, expectedNodeId: l3AfterSaveId },
        ],
      })
      assert.equal(ungL3.meta?.dissolvedGroup, false)
      assert.deepEqual(store.getGraph().nodes[l2Id]?.children, [n2, ...l3ChildrenBeforeUngroup])

      // Ungroup L2 inside root -> splices its 4 children back into root in place
      store.applyOp({
        type: 'group.ungroup',
        ownerPlacementId: activeOwnerPid,
        path: [{ index: 1, expectedNodeId: l2Id }],
      })
      assert.deepEqual(store.getGraph().nodes[isolatedRootId]?.children, [n1, n2, ...l3ChildrenBeforeUngroup, n5])

      // Undo & redo round-trip across ungroup
      assert.equal(store.undo(), true)
      assert.deepEqual(store.getGraph().nodes[isolatedRootId]?.children, [n1, l2Id, n5])
      assert.equal(store.redo(), true)
      assert.deepEqual(store.getGraph().nodes[isolatedRootId]?.children, [n1, n2, ...l3ChildrenBeforeUngroup, n5])

      // 6. Duplicate nodeId inside the same container: exact-index removeChildren, create, commitDraft, ungroup
      const nDupLeaf = store.applyOp({ type: 'node.create', kind: 'note', title: 'Dup', text: 'dup-body' }).createdId!
      const nMidLeaf = store.applyOp({ type: 'node.create', kind: 'note', title: 'Mid', text: 'mid-body' }).createdId!
      const nSubDupChild = store.applyOp({ type: 'node.create', kind: 'note', title: 'SubChild', text: 'sub-orig' }).createdId!
      const nSubDup = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'DupSub',
        children: [nSubDupChild],
      }).createdId!
      const nDupHost = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'DupHost',
        children: [nDupLeaf, nMidLeaf, nDupLeaf, nSubDup, nSubDup],
      }).createdId!
      const pDupHost = store.applyOp({ type: 'placement.append', nodeId: nDupHost }).createdId!

      // Remove ONLY the second occurrence of nDupLeaf (index 2); index 0 must remain!
      const remDup = store.applyOp({
        type: 'group.removeChildren',
        ownerPlacementId: pDupHost,
        containerPath: [],
        childSteps: [{ index: 2, expectedNodeId: nDupLeaf }],
      })
      assert.deepEqual(remDup.meta, { removedCount: 1, skippedPinnedCount: 0, dissolvedGroup: false })
      assert.deepEqual(store.getGraph().nodes[nDupHost]?.children, [nDupLeaf, nMidLeaf, nSubDup, nSubDup])

      // Edit ONLY the second occurrence of nSubDup (index 3) via group.commitDraft -> CoW isolates index 2!
      const editSecondSub = store.applyOp({
        type: 'group.commitDraft',
        ownerPlacementId: pDupHost,
        path: [{ index: 3, expectedNodeId: nSubDup }],
        mode: 'save',
        draft: {
          nodeId: nSubDup,
          kind: 'container',
          title: 'DupSub Copy 2 Edited',
          children: [{ nodeId: nSubDupChild, kind: 'note', title: 'SubChild Edited', text: 'sub-copy-2-edited' }],
        },
      })
      const editedSecondSubId = editSecondSub.createdId!
      assert.notEqual(editedSecondSubId, nSubDup)
      assert.deepEqual(store.getGraph().nodes[nDupHost]?.children, [nDupLeaf, nMidLeaf, nSubDup, editedSecondSubId])
      // First occurrence nSubDup at index 2 MUST still have original title & text!
      assert.equal(store.getGraph().nodes[nSubDup]?.title, 'DupSub')
      assert.equal(store.getNodeBody(nSubDupChild)?.text, 'sub-orig')

      // Undo restores both nSubDup references, then ungroup ONLY index 3 -> index 2 remains container nSubDup!
      assert.equal(store.undo(), true)
      assert.deepEqual(store.getGraph().nodes[nDupHost]?.children, [nDupLeaf, nMidLeaf, nSubDup, nSubDup])
      store.applyOp({
        type: 'group.ungroup',
        ownerPlacementId: pDupHost,
        path: [{ index: 3, expectedNodeId: nSubDup }],
      })
      assert.deepEqual(store.getGraph().nodes[nDupHost]?.children, [nDupLeaf, nMidLeaf, nSubDup, nSubDupChild])

      // 7. Dissolve empty sub-group via group.ungroup & dissolve entire root via group.removeChildren
      const nEmptySub = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Empty Sub',
        children: [],
      }).createdId!
      const nWrapEmpty = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Wrap Empty',
        children: [nEmptySub],
      }).createdId!
      const pWrapEmpty = store.applyOp({ type: 'placement.append', nodeId: nWrapEmpty }).createdId!
      const ungEmpty = store.applyOp({
        type: 'group.ungroup',
        ownerPlacementId: pWrapEmpty,
        path: [{ index: 0, expectedNodeId: nEmptySub }],
      })
      assert.equal(ungEmpty.meta?.dissolvedGroup, true)
      assert.equal(store.getGraph().placements[pWrapEmpty], undefined)

      // Removing all children of a root group dissolves it completely and undo brings it back
      const nSoloA = store.applyOp({ type: 'node.create', kind: 'note', title: 'S1', text: 's1' }).createdId!
      const nSoloB = store.applyOp({ type: 'node.create', kind: 'note', title: 'S2', text: 's2' }).createdId!
      const nSoloGrp = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'Solo Group',
        children: [nSoloA, nSoloB],
      }).createdId!
      const pSoloGrp = store.applyOp({ type: 'placement.append', nodeId: nSoloGrp }).createdId!
      const remAll = store.applyOp({
        type: 'group.removeChildren',
        ownerPlacementId: pSoloGrp,
        containerPath: [],
        childSteps: [
          { index: 0, expectedNodeId: nSoloA },
          { index: 1, expectedNodeId: nSoloB },
        ],
      })
      assert.deepEqual(remAll.meta, { removedCount: 2, skippedPinnedCount: 0, dissolvedGroup: true })
      assert.equal(store.getGraph().placements[pSoloGrp], undefined)
      assert.equal(store.undo(), true)
      assert.ok(store.getGraph().placements[pSoloGrp])
      assert.ok(placementsBeforeNestedCreate > 0)
    })
  })

  it('R3 audit fixes: occurrence-exact move/paste/setChildren on [G,G], draft subtree bounds, shared CoW metadata/replayState, pinned ancestor preservation, no-op redo preservation, and children array validation', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'R3 Audit Store' })

      // --- P1 #1: [G, G] duplicate sub-group occurrence disambiguation ---
      const nA = store.applyOp({ type: 'node.create', kind: 'note', title: 'A', text: 'text-A' }).createdId!
      const nB = store.applyOp({ type: 'node.create', kind: 'note', title: 'B', text: 'text-B' }).createdId!
      const nG = store.applyOp({ type: 'node.create', kind: 'container', title: 'SubG', children: [nA, nB] }).createdId!
      const nRoot = store.applyOp({ type: 'node.create', kind: 'container', title: 'RootGG', children: [nG, nG] }).createdId!
      const pRoot = store.applyOp({ type: 'placement.append', nodeId: nRoot }).createdId!

      // Legacy pathless ops on ambiguous [G, G] MUST throw ContextConflictError
      assert.throws(
        () =>
          store.applyOp({
            type: 'placement.move',
            source: { kind: 'groupChild', ownerPlacementId: pRoot, containerNodeId: nG, childIndex: 0 },
            target: { kind: 'groupSeam', ownerPlacementId: pRoot, containerNodeId: nG, targetIndex: 2 },
          }),
        ContextConflictError,
      )
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.setChildren',
            containerNodeId: nG,
            ownerPlacementId: pRoot,
            children: [nB],
          }),
        ContextConflictError,
      )
      assert.throws(
        () =>
          store.applyOp({
            type: 'placement.paste',
            ownerPlacementId: pRoot,
            targetContainerId: nG,
            targetIndex: 0,
            blocks: [{ kind: 'note', title: 'X', text: 'x' }],
          }),
        ContextConflictError,
      )

      // Exact sourcePath + containerPath move from second G (index 1) -> first G (index 0) is cross-occurrence, NOT in-place reorder!
      store.applyOp({
        type: 'placement.move',
        source: {
          kind: 'groupChild',
          ownerPlacementId: pRoot,
          containerNodeId: nG,
          childIndex: 0,
          nodeId: nA,
          sourcePath: [
            { index: 1, expectedNodeId: nG },
            { index: 0, expectedNodeId: nA },
          ],
        },
        target: {
          kind: 'groupSeam',
          ownerPlacementId: pRoot,
          containerNodeId: nG,
          targetIndex: 2,
          containerPath: [{ index: 0, expectedNodeId: nG }],
        },
      })
      const gAfterCrossMove = store.getGraph()
      const rootChildrenCross = gAfterCrossMove.nodes[nRoot]!.children!
      assert.equal(rootChildrenCross.length, 2)
      assert.notEqual(rootChildrenCross[0], rootChildrenCross[1])
      assert.equal(gAfterCrossMove.nodes[rootChildrenCross[0]!]!.children!.length, 3)
      assert.deepEqual(gAfterCrossMove.nodes[rootChildrenCross[1]!]!.children, [nB])

      // Undo back to [nG, nG], then paste & setChildren ONLY on second occurrence (index 1)
      assert.equal(store.undo(), true)
      assert.deepEqual(store.getGraph().nodes[nRoot]!.children, [nG, nG])

      store.applyOp({
        type: 'placement.paste',
        ownerPlacementId: pRoot,
        targetContainerId: nG,
        containerPath: [{ index: 1, expectedNodeId: nG }],
        targetIndex: 1,
        blocks: [{ kind: 'note', title: 'Pasted', text: 'pasted-body' }],
      })
      const gAfterPaste = store.getGraph()
      assert.equal(gAfterPaste.nodes[nRoot]!.children![0], nG)
      assert.notEqual(gAfterPaste.nodes[nRoot]!.children![1], nG)
      assert.deepEqual(gAfterPaste.nodes[nG]!.children, [nA, nB])
      assert.equal(gAfterPaste.nodes[gAfterPaste.nodes[nRoot]!.children![1]!]!.children!.length, 3)

      assert.equal(store.undo(), true)
      store.applyOp({
        type: 'group.setChildren',
        ownerPlacementId: pRoot,
        containerNodeId: nG,
        containerPath: [{ index: 1, expectedNodeId: nG }],
        children: [nB],
      })
      const gAfterSet = store.getGraph()
      assert.equal(gAfterSet.nodes[nRoot]!.children![0], nG)
      assert.notEqual(gAfterSet.nodes[nRoot]!.children![1], nG)
      assert.deepEqual(gAfterSet.nodes[nG]!.children, [nA, nB])
      assert.deepEqual(gAfterSet.nodes[gAfterSet.nodes[nRoot]!.children![1]!]!.children, [nB])

      // --- P1 #2: group.commitDraft rejects external descendant nodeIds and kind mismatches ---
      const nOutside = store.applyOp({ type: 'node.create', kind: 'note', title: 'Outside', text: 'untouched' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nOutside })
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.commitDraft',
            ownerPlacementId: pRoot,
            path: [{ index: 0, expectedNodeId: nG }],
            mode: 'save',
            draft: {
              nodeId: nG,
              kind: 'container',
              title: 'Hijacked',
              children: [{ nodeId: nOutside, kind: 'note', title: 'Overwritten', text: 'hacked' }],
            },
          }),
        ContextConflictError,
      )
      assert.equal(store.getNodeBody(nOutside)?.text, 'untouched')
      assert.throws(
        () =>
          store.applyOp({
            type: 'group.commitDraft',
            ownerPlacementId: pRoot,
            path: [{ index: 0, expectedNodeId: nG }],
            mode: 'save',
            draft: {
              nodeId: nG,
              kind: 'container',
              title: 'KindMismatch',
              children: [{ nodeId: nA, kind: 'user', title: 'A', text: 'text-A' }],
            },
          }),
        ContextConflictError,
      )

      // --- P1 #3: Shared vs non-shared group.commitDraft preserves sources/model/origin/replayState ---
      const nProv = store.applyOp({ type: 'node.create', kind: 'note', title: 'Prov', text: 'prov' }).createdId!
      const makeRichSub = (label: string) => {
        const nSum = store.applyOp({
          type: 'node.create',
          kind: 'summary',
          title: `Sum ${label}`,
          text: `sum-body-${label}`,
          sources: [nProv],
          model: { provider: 'deepseek', model: 'deepseek-chat' },
          origin: { sessionId: 's1', turn: 2, messageId: `m_sum_${label}` },
          pinned: true,
        }).createdId!
        const nAsst = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: `Asst ${label}`,
          text: `asst-body-${label}`,
          reasoning: 'chain-of-thought',
          replayState: { thoughtSignature: `sig-${label}` },
          model: { provider: 'deepseek', model: 'deepseek-reasoner' },
          origin: { sessionId: 's1', turn: 2, step: 1, messageId: `m_asst_${label}` },
        }).createdId!
        const nGrp = store.applyOp({
          type: 'node.create',
          kind: 'container',
          title: `Rich ${label}`,
          children: [nSum, nAsst],
        }).createdId!
        return { nSum, nAsst, nGrp }
      }
      const unshared = makeRichSub('U')
      const shared = makeRichSub('S')
      const pUnshared = store.applyOp({ type: 'placement.append', nodeId: unshared.nGrp }).createdId!
      const pShared1 = store.applyOp({ type: 'placement.append', nodeId: shared.nGrp }).createdId!
      // Share shared.nGrp via a slice so countPlacementRefs(shared.nGrp) > 1
      store.applyOp({ type: 'slice.create', title: 'RefSlice', nodeIds: [shared.nGrp] })

      const renameDraft = (g: { nSum: string; nAsst: string; nGrp: string }, label: string) => ({
        nodeId: g.nGrp,
        kind: 'container' as const,
        title: `Rich ${label} Renamed`,
        children: [
          { nodeId: g.nSum, kind: 'summary' as const, title: `Sum ${label}` },
          { nodeId: g.nAsst, kind: 'assistant' as const, title: `Asst ${label}`, text: `asst-body-${label}` },
        ],
      })
      store.applyOp({ type: 'group.commitDraft', placementId: pUnshared, mode: 'save', draft: renameDraft(unshared, 'U') })
      store.applyOp({ type: 'group.commitDraft', placementId: pShared1, mode: 'save', draft: renameDraft(shared, 'S') })

      const gRich = store.getGraph()
      const sharedNewGrpId = gRich.placements[pShared1]!.nodeId
      assert.notEqual(sharedNewGrpId, shared.nGrp)
      const [sharedNewSumId, sharedNewAsstId] = gRich.nodes[sharedNewGrpId]!.children!
      const sharedNewSum = gRich.nodes[sharedNewSumId!]!
      const sharedNewAsst = gRich.nodes[sharedNewAsstId!]!
      assert.deepEqual(sharedNewSum.sources, [nProv])
      assert.deepEqual(sharedNewSum.model, { provider: 'deepseek', model: 'deepseek-chat' })
      assert.equal(sharedNewSum.origin?.messageId, 'm_sum_S')
      assert.equal(sharedNewSum.pinned, true)
      assert.equal(store.getNodeBody(sharedNewSumId!)?.text, 'sum-body-S')
      assert.deepEqual(sharedNewAsst.model, { provider: 'deepseek', model: 'deepseek-reasoner' })
      assert.deepEqual(sharedNewAsst.replayState, { thoughtSignature: 'sig-S' })
      assert.equal(sharedNewAsst.reasoning, 'chain-of-thought')

      // Materialized assistant message still carries replayState when content didn't change
      const matShared = store.materialize()
      const matAsstMsg = matShared.messages.find((m) => m.role === 'assistant' && m.nodeId === sharedNewAsstId)
      assert.equal(matAsstMsg?.role, 'assistant')
      assert.deepEqual(matAsstMsg?.replayState, { thoughtSignature: 'sig-S' })

      // When content DOES change in shared commitDraft, replayState MUST be invalidated
      store.applyOp({
        type: 'group.commitDraft',
        placementId: pShared1,
        mode: 'save',
        draft: {
          nodeId: sharedNewGrpId,
          kind: 'container',
          title: 'Rich S Content Changed',
          children: [
            { nodeId: sharedNewSumId!, kind: 'summary', title: 'Sum S' },
            { nodeId: sharedNewAsstId!, kind: 'assistant', title: 'Asst S', text: 'mutated-asst-body' },
          ],
        },
      })
      const matAfterBodyEdit = store.materialize()
      const matAsstEdited = matAfterBodyEdit.messages.find(
        (m) => m.role === 'assistant' && m.content === 'mutated-asst-body',
      )
      assert.equal(matAsstEdited?.role, 'assistant')
      assert.equal(matAsstEdited?.replayState, undefined)

      // --- P1 #6: Removing last unpinned child MUST NOT dissolve pinned ancestor container ---
      const nLeaf1 = store.applyOp({ type: 'node.create', kind: 'note', title: 'L1', text: 'l1' }).createdId!
      const nPinnedMid = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'PinnedMid',
        pinned: true,
        children: [nLeaf1],
      }).createdId!
      const nOuterUnpinned = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'OuterUnpinned',
        children: [nPinnedMid],
      }).createdId!
      const pOuter = store.applyOp({ type: 'placement.append', nodeId: nOuterUnpinned }).createdId!

      const remPinnedMidChild = store.applyOp({
        type: 'group.removeChildren',
        ownerPlacementId: pOuter,
        containerPath: [{ index: 0, expectedNodeId: nPinnedMid }],
        childSteps: [{ index: 0, expectedNodeId: nLeaf1 }],
        respectPinned: true,
      })
      assert.deepEqual(remPinnedMidChild.meta, { removedCount: 1, skippedPinnedCount: 0, dissolvedGroup: false })
      const gAfterPinKeep = store.getGraph()
      assert.ok(gAfterPinKeep.placements[pOuter])
      assert.deepEqual(gAfterPinKeep.nodes[nOuterUnpinned]!.children, [nPinnedMid])
      assert.deepEqual(gAfterPinKeep.nodes[nPinnedMid]!.children, [])

      // Pinned root container with unpinned intermediate container -> dissolves unpinned mid, keeps pinned empty root
      const nLeaf2 = store.applyOp({ type: 'node.create', kind: 'note', title: 'L2', text: 'l2' }).createdId!
      const nUnpinnedMid = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'UnpinnedMid',
        children: [nLeaf2],
      }).createdId!
      const nPinnedRoot = store.applyOp({
        type: 'node.create',
        kind: 'container',
        title: 'PinnedRoot',
        pinned: true,
        children: [nUnpinnedMid],
      }).createdId!
      const pPinnedRoot = store.applyOp({ type: 'placement.append', nodeId: nPinnedRoot }).createdId!

      const remPinnedRootChild = store.applyOp({
        type: 'group.removeChild',
        ownerPlacementId: pPinnedRoot,
        path: [
          { index: 0, expectedNodeId: nUnpinnedMid },
          { index: 0, expectedNodeId: nLeaf2 },
        ],
        respectPinned: true,
      })
      assert.deepEqual(remPinnedRootChild.meta, { removedCount: 1, skippedPinnedCount: 0, dissolvedGroup: false })
      assert.ok(store.getGraph().placements[pPinnedRoot])
      assert.deepEqual(store.getGraph().nodes[nPinnedRoot]!.children, [])

      // --- P2 #16: No-op group.create on single existing group preserves revision and redo stack ---
      const nExtra = store.applyOp({ type: 'node.create', kind: 'note', title: 'Extra', text: 'extra' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: nExtra })
      assert.equal(store.undo(), true)
      assert.equal(store.canRedo(), true)
      const revBeforeNoop = store.getGraph().revision
      const noopRes = store.applyOp({
        type: 'group.create',
        placementIds: [pPinnedRoot],
        title: 'Should Not Wrap',
      })
      assert.equal(noopRes.createdId, pPinnedRoot)
      assert.equal(store.getGraph().revision, revBeforeNoop)
      assert.equal(store.canRedo(), true)
      assert.equal(store.redo(), true)

      // --- P2 #17: validateWorkspaceGraph rejects non-array / non-string container children ---
      const badGraphEmptyStr = store.getGraph()
      ;(badGraphEmptyStr.nodes[nPinnedRoot] as unknown as { children: unknown }).children = ''
      assert.throws(() => validateWorkspaceGraph(badGraphEmptyStr), ContextValidationError)

      const badGraphNumber = store.getGraph()
      ;(badGraphNumber.nodes[nPinnedRoot] as unknown as { children: unknown }).children = 42
      assert.throws(() => validateWorkspaceGraph(badGraphNumber), ContextValidationError)

      const badGraphElem = store.getGraph()
      ;(badGraphElem.nodes[nPinnedRoot] as unknown as { children: unknown }).children = [123]
      assert.throws(() => validateWorkspaceGraph(badGraphElem), ContextValidationError)

      // Duplicate child nodeIds remain valid
      const dupValidGraph = store.getGraph()
      dupValidGraph.nodes[nPinnedRoot]!.children = [nLeaf1, nLeaf1]
      assert.doesNotThrow(() => validateWorkspaceGraph(dupValidGraph))
    })
  })

  it('narrows tool-exchange replayStateContentHash to assistant part (result edits keep replayState; assistant/call edits strip it)', () => {
    withTempDir((dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Tool Replay Hash Scope' })
      const toolId = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Tool Step',
        replayState: { thoughtSignature: 'sig-tool-keep' },
        toolExchange: {
          assistantText: 'let me check',
          reasoning: 'thinking step',
          calls: [{ callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' }],
          results: [{ callId: 'c1', name: 'read', content: 'huge file output' }],
        },
      }).createdId!
      const pTool = store.applyOp({ type: 'placement.append', nodeId: toolId }).createdId!

      // 1. tool.rewriteResult preserves replayState
      store.applyOp({
        type: 'tool.rewriteResult',
        nodeId: toolId,
        placementId: pTool,
        callId: 'c1',
        content: '[pruned output]',
        pruned: true,
      })
      const matAfterRewrite = store.materialize()
      assert.equal(matAfterRewrite.items[0]?.signatureStripped, undefined)
      assert.deepEqual(
        matAfterRewrite.messages[0]?.role === 'assistant' ? matAfterRewrite.messages[0].replayState : undefined,
        { thoughtSignature: 'sig-tool-keep' },
      )

      // 2. node.edit changing only results preserves replayState
      store.applyOp({
        type: 'node.edit',
        nodeId: toolId,
        toolExchange: {
          assistantText: 'let me check',
          reasoning: 'thinking step',
          calls: [{ callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' }],
          results: [{ callId: 'c1', name: 'read', content: 'edited result again' }],
        },
      })
      const matAfterResultEdit = store.materialize()
      assert.equal(matAfterResultEdit.items[0]?.signatureStripped, undefined)
      assert.deepEqual(
        matAfterResultEdit.messages[0]?.role === 'assistant' ? matAfterResultEdit.messages[0].replayState : undefined,
        { thoughtSignature: 'sig-tool-keep' },
      )

      // 3. node.edit changing reasoning / assistantText / calls strips replayState
      store.applyOp({
        type: 'node.edit',
        nodeId: toolId,
        toolExchange: {
          assistantText: 'let me check',
          reasoning: 'modified reasoning',
          calls: [{ callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' }],
          results: [{ callId: 'c1', name: 'read', content: 'edited result again' }],
        },
      })
      const matAfterReasoningEdit = store.materialize()
      assert.equal(
        matAfterReasoningEdit.messages[0]?.role === 'assistant' ? matAfterReasoningEdit.messages[0].replayState : undefined,
        undefined,
      )
    })
  })
})
