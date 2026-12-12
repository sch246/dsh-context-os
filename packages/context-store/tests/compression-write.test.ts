import assert from 'node:assert/strict'
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { ContextWorkspaceStore } from '../src/store.ts'

function workspace(run: (store: ContextWorkspaceStore, dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'context-compression-'))
  const store = ContextWorkspaceStore.create(dir, { projectRoot: dir })
  try {
    run(store, dir)
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

function append(store: ContextWorkspaceStore, text: string, pinned = false): string {
  const nodeId = store.applyOp({ type: 'node.create', kind: 'context', title: text, text, pinned }).createdId!
  return store.applyOp({ type: 'placement.append', nodeId }).createdId!
}

function texts(store: ContextWorkspaceStore): string[] {
  return store.materialize().messages.map((message) => String(message.content))
}

const summary = { summaryTitle: 'Summary', summaryText: 'compressed' }

test('freezes original physical slots and bodies, protects the group, then restores in one undoable write', () => {
  workspace((store) => {
    const a = append(store, 'a')
    const b = append(store, 'b')
    const c = append(store, 'pinned', true)
    const original = store.getGraph()
    const result = store.applyOp({ type: 'group.compress', placementIds: [a, b, c], ...summary })
    const placementId = result.createdId!
    const group = result.graph.nodes[result.graph.placements[placementId]!.nodeId]!
    const [, frozenA, frozenB] = group.children!
    assert.equal(result.meta?.frozenCount, 2)
    assert.deepEqual(group.childSlotIds!.slice(1), [a, b, c].map((id) => original.placements[id]!.slotId))
    assert.deepEqual(group.compression?.frozenSlotIds, group.childSlotIds!.slice(1, 3))
    assert.notEqual(group.children![1], original.placements[a]!.nodeId)
    assert.notEqual(store.getNodeMeta(frozenA!)!.bodyFile, original.nodes[original.placements[a]!.nodeId]!.bodyFile)
    assert.deepEqual(texts(store), ['compressed', 'pinned'])
    assert.throws(() => store.applyOp({ type: 'node.edit', nodeId: frozenA!, global: true, text: 'x' }), /frozen/)
    assert.throws(() => store.applyOp({ type: 'node.setPinned', nodeId: frozenA!, pinned: true }), /frozen/)
    assert.throws(() => store.applyOp({ type: 'placement.append', nodeId: frozenA! }), /frozen/)
    assert.throws(() => store.applyOp({ type: 'slice.create', title: 'copy', nodeIds: [frozenA!] }), /frozen/)
    assert.throws(() => store.applyOp({ type: 'placement.paste', targetContainerId: group.id, targetIndex: 2,
      blocks: [{ kind: 'context', title: 'inside', text: 'inside' }] }), /frozen/)
    assert.throws(() => store.applyOp({ type: 'group.ungroup', placementId }), /[Dd]ecompress/)
    const summaryNode = result.graph.nodes[group.children![0]!]!
    store.applyOp({ type: 'group.commitDraft', placementId, mode: 'save', draft: {
      kind: 'container', nodeId: group.id, title: group.title, children: [
        { kind: 'context', nodeId: summaryNode.id, title: summaryNode.title, text: 'edited summary' },
      ],
    } })
    assert.deepEqual(store.getNodeMeta(group.id)!.children, [summaryNode.id, frozenA, frozenB])
    assert.deepEqual(texts(store), ['edited summary'])
    const restored = store.applyOp({ type: 'group.decompress', placementId, dissolve: true })
    assert.equal(restored.meta?.restoredCount, 2)
    assert.deepEqual(texts(store), ['a', 'b'])
    assert.equal(store.undo(), true)
    assert.deepEqual(texts(store), ['edited summary'])
    assert.equal(store.redo(), true)
    assert.deepEqual(texts(store), ['a', 'b'])
  })
})

test('inspects both projections and rejects a compression before writing any files or history', () => {
  workspace((store, dir) => {
    const a = append(store, 'a')
    const b = append(store, 'b')
    append(store, 'redo target')
    assert.equal(store.undo(), true)
    const before = store.getGraph()
    const files = readdirSync(join(dir, 'nodes')).sort()
    const rejected = new Error('budget exceeded')
    assert.throws(() => store.applyOp({ type: 'group.compress', placementIds: [a, b], ...summary }, {
      inspectCandidate({ materializeBefore, materializeAfter }) {
        assert.deepEqual(materializeBefore().messages.map((msg) => msg.content), ['a', 'b'])
        assert.deepEqual(materializeAfter().messages.map((msg) => msg.content), ['compressed'])
        throw rejected
      },
    }), (error: unknown) => error === rejected)
    assert.deepEqual(store.getGraph(), before)
    assert.deepEqual(readdirSync(join(dir, 'nodes')).sort(), files)
    assert.equal(store.redo(), true)
    assert.deepEqual(texts(store), ['a', 'b', 'redo target'])
  })
})

test('uses branch position to reject middle force and preserve the original branch on fork', () => {
  workspace((store) => {
    const a = append(store, 'a')
    const b = append(store, 'b')
    const tail = append(store, 'tail')
    const branchNode = store.applyOp({ type: 'node.create', kind: 'context', title: 'side', text: 'side' }).createdId!
    const side = store.applyOp({ type: 'placement.branch', fromPlacementId: a, nodeId: branchNode, moveCursor: false }).createdId!
    store.applyOp({ type: 'placement.omit', placementId: side })
    assert.throws(() => store.applyOp({ type: 'group.compress', placementIds: [a, b], ...summary,
      crossBranchStrategy: 'forceCompress' }), /middle/)
    const forked = store.applyOp({ type: 'group.compress', placementIds: [a, b], ...summary, crossBranchStrategy: 'branchAndCompress' })
    assert.notEqual(forked.graph.activeCursor.kind === 'placement' && forked.graph.activeCursor.placementId, tail)
    assert.equal(forked.graph.placements[side]!.parentId, a)
    assert.deepEqual(texts(store), ['compressed', 'tail'])
    store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tail } })
    assert.deepEqual(texts(store), ['a', 'b', 'tail'])
  })
})

test('force compression and dissolution reattach all branches at the end of the selection', () => {
  workspace((store) => {
    const a = append(store, 'a')
    const b = append(store, 'b')
    const tail = append(store, 'tail')
    const branchNode = store.applyOp({ type: 'node.create', kind: 'context', title: 'side', text: 'side' }).createdId!
    const side = store.applyOp({ type: 'placement.branch', fromPlacementId: b, nodeId: branchNode, moveCursor: false }).createdId!
    assert.throws(() => store.applyOp({ type: 'group.compress', placementIds: [a, b], ...summary }), /external branch/)
    const group = store.applyOp({ type: 'group.compress', placementIds: [a, b], ...summary, crossBranchStrategy: 'forceCompress' }).createdId!
    assert.equal(store.getGraph().placements[side]!.parentId, group)
    assert.throws(() => store.applyOp({ type: 'group.decompress', placementId: group, dissolve: true }), /external branch/)
    store.applyOp({ type: 'group.decompress', placementId: group, dissolve: true, crossBranchStrategy: 'forceDecompress' })
    assert.equal(store.getGraph().placements[side]!.parentId, store.getGraph().placements[tail]!.parentId)
    store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: side } })
    assert.deepEqual(texts(store), ['a', 'b', 'side'])
  })
})

test('nested compression freezes live file bytes and remaps slots on paste', () => {
  workspace((store, dir) => {
    writeFileSync(join(dir, 'live.txt'), 'before')
    const live = store.applyOp({ type: 'node.create', kind: 'file-ref', title: 'file', fileRef: { path: 'live.txt', mode: 'live' } }).createdId!
    const a = store.applyOp({ type: 'placement.append', nodeId: live }).createdId!
    const b = append(store, 'other')
    const owner = store.applyOp({ type: 'group.create', placementIds: [a, b], title: 'Outer' }).createdId!
    const original = store.getGraph()
    const parent = original.nodes[original.placements[owner]!.nodeId]!
    const result = store.applyOp({ type: 'group.compress', ownerPlacementId: owner, containerPath: [],
      childSteps: [{ index: 0, expectedNodeId: live }], ...summary })
    const inner = result.graph.nodes[result.createdId!]!
    const copyResult = store.applyOp({ type: 'placement.paste', afterPlacementId: owner, blocks: [store.serializeNode(parent.id)] })
    const copiedOwner = copyResult.createdId!
    const copy = copyResult.graph.nodes[copyResult.graph.placements[copiedOwner]!.nodeId]!
    const innerCopy = copyResult.graph.nodes[copy.children![0]!]!
    assert.notEqual(innerCopy.compression?.summarySlotId, inner.compression?.summarySlotId)
    assert.deepEqual(innerCopy.compression?.frozenSlotIds, [innerCopy.childSlotIds![1]])
    writeFileSync(join(dir, 'live.txt'), 'after')
    store.applyOp({ type: 'group.decompress', placementId: copiedOwner, childSlotPath: [copy.childSlotIds![0]!], dissolve: true })
    const recovered = store.getNodeMeta(copy.id)!.children![0]!
    assert.equal(store.getNodeMeta(recovered)!.fileRef?.mode, 'snapshot')
    assert.equal(store.getNodeBody(recovered)?.text, 'before')
    assert.ok(store.getNodeMeta(inner.id)!.compression)
  })
})


test('retains frozen runs in order when a draft removes visible items', () => {
  workspace((store) => {
    const removed = append(store, 'removed', true)
    const a = append(store, 'a')
    const kept = append(store, 'kept', true)
    const b = append(store, 'b')
    const res = store.applyOp({ type: 'group.compress', placementIds: [removed, a, kept, b], ...summary })
    const placementId = res.createdId!
    const group = res.graph.nodes[res.graph.placements[placementId]!.nodeId]!
    const [summaryId, , , keptId] = group.children!
    store.applyOp({ type: 'group.commitDraft', placementId, mode: 'save', draft: {
      kind: 'container', title: group.title, children: [
        { kind: 'context', nodeId: summaryId!, title: 'Summary', text: 'compressed' },
        { kind: 'context', nodeId: keptId!, title: 'kept', text: 'kept' },
      ],
    } })
    store.applyOp({ type: 'group.decompress', placementId })
    assert.deepEqual(texts(store), ['a', 'kept', 'b'])
  })
})

test('rejects corrupted frozen bodies without treating them as ordinary external edits', () => {
  workspace((store) => {
    const a = append(store, 'a')
    const res = store.applyOp({ type: 'group.compress', placementIds: [a], ...summary })
    const placementId = res.createdId!
    const group = res.graph.nodes[res.graph.placements[placementId]!.nodeId]!
    const frozen = group.children![1]!
    const bodyPath = store.getNodeFilePath(frozen)!
    writeFileSync(bodyPath, 'tampered')
    assert.equal(store.hasDiskChanges(), false)
    assert.equal(store.canUndo(), true)
    assert.throws(() => store.getNodeBody(frozen), /committed snapshot/)
    assert.throws(() => store.applyOp({ type: 'group.decompress', placementId }), /committed snapshot/)
    assert.deepEqual(texts(store), ['compressed'])
  })
})


test('preserves nested compression, paired tool records, and attachments after editing shared originals and reopening', () => {
  workspace((store, dir) => {
    const nodeId = store.applyOp({ type: 'node.create', kind: 'tool-exchange', title: 'Tool', toolExchange: {
      calls: [{ callId: 'call', name: 'read', arguments: '{}' }],
      results: [{ callId: 'call', name: 'read', content: 'original result' }],
    } }).createdId!
    const tool = store.applyOp({ type: 'placement.append', nodeId }).createdId!
    const attachmentId = store.applyOp({ type: 'node.create', kind: 'user', title: 'Attachment', text: 'original text',
      contentBlocks: [{ type: 'text', text: 'original attachment' }],
    }).createdId!
    const attachment = store.applyOp({ type: 'placement.append', nodeId: attachmentId }).createdId!
    const inner = store.applyOp({ type: 'group.compress', placementIds: [tool, attachment], ...summary }).createdId!
    const outer = store.applyOp({ type: 'group.compress', placementIds: [inner], summaryTitle: 'Outer', summaryText: 'outer' }).createdId!
    store.applyOp({ type: 'tool.rewriteResult', nodeId, callId: 'call', content: 'edited result' })
    store.applyOp({ type: 'node.edit', nodeId: attachmentId, global: true,
      contentBlocks: [{ type: 'text', text: 'edited attachment' }],
    })
    const reopened = ContextWorkspaceStore.open(dir)
    try {
      assert.deepEqual(texts(reopened), ['outer'])
      const { graph } = reopened.applyOp({ type: 'group.decompress', placementId: outer })
      const parent = graph.nodes[graph.placements[outer]!.nodeId]!
      const nested = graph.nodes[parent.children![0]!]!
      assert.deepEqual(texts(reopened), ['compressed'])
      const frozenToolId = nested.children![1]!
      const frozenAttachmentId = nested.children![2]!
      assert.throws(() => reopened.applyOp({ type: 'tool.rewriteResult', nodeId: frozenToolId,
        callId: 'call', content: 'attempted rewrite' }), /frozen/)
      reopened.applyOp({ type: 'group.decompress', placementId: outer, childSlotPath: [parent.childSlotIds![0]!] })
      const frozenTool = reopened.getNodeBody(frozenToolId)!.toolExchange!
      assert.equal(frozenTool.calls[0]!.callId, frozenTool.results[0]!.callId)
      assert.equal(frozenTool.results[0]!.content, 'original result')
      assert.deepEqual(reopened.getNodeMeta(frozenAttachmentId)!.contentBlocks, [{ type: 'text', text: 'original attachment' }])
      assert.equal(reopened.materialize().messages.find((message) => message.role === 'tool')?.content, 'original result')
    } finally {
      reopened.close()
    }
  })
})
