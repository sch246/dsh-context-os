import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { resolvePlacementChain } from '../src/materialize.ts'
import { ContextWorkspaceStore } from '../src/store.ts'
import type { ContextNodeMeta } from '../src/types.ts'

const future = 'future-marker'

function fixture(run: (f: ReturnType<typeof setup>) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-nested-edit-'))
  const store = ContextWorkspaceStore.create(dir)
  try {
    run(setup(store))
  } finally {
    store.close()
    rmSync(dir, { recursive: true, force: true })
  }
}

function setup(store: ContextWorkspaceStore) {
  const append = (text: string, pinned = false) => {
    const nodeId = store.applyOp({ type: 'node.create', kind: 'context', title: text, text, pinned }).createdId!
    const placementId = store.applyOp({ type: 'placement.append', nodeId }).createdId!
    return { nodeId, placementId }
  }
  const compress = (title: string, placementIds: string[]) => store.applyOp({
    type: 'group.compress', placementIds, summaryTitle: title, summaryText: `${title} ${future}`,
  })
  const activeChain = () => {
    const graph = store.getGraph()
    const cursor = graph.activeCursor
    return cursor.kind === 'placement' ? resolvePlacementChain(graph, cursor.placementId) : []
  }
  const contents = () => store.materialize().messages.map((message) => message.content)
  const groupAt = (placementId: string) => {
    const graph = store.getGraph()
    return graph.nodes[graph.placements[placementId]!.nodeId]!
  }
  const child = (parent: ContextNodeMeta, index: number) => store.getGraph().nodes[parent.children![index]!]!
  const switchTo = (placementId: string) => store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId } })

  const a = append('A')
  const c = append('C', true)
  const d = append(`D ${future}`)
  compress('inner', [a.placementId, c.placementId, d.placementId])
  const innerPlacement = activeChain().at(-1)!
  store.applyOp({ type: 'node.setPinned', nodeId: innerPlacement.nodeId, pinned: true })
  const e = append(`E ${future}`)
  compress('outer', [innerPlacement.id, e.placementId])
  const owner = activeChain().at(-1)!
  const tail = append(`F ${future}`)
  const originalOuter = groupAt(owner.id)
  const originalInner = child(originalOuter, 1)
  const pathToInner = [{ index: 1, expectedNodeId: originalInner.id }]
  const pathToCut = [...pathToInner, { index: 2, expectedNodeId: c.nodeId }]
  return { store, activeChain, contents, groupAt, child, switchTo, owner, originalOuter, originalInner, tail, pathToInner, pathToCut }
}

describe('nested edits through the store', () => {
  for (const mode of ['save', 'branch', 'cloneBranch', 'replaceSubtree'] as const) {
    it(`inserts at a compressed group boundary with ${mode}`, () => {
      fixture(({ store, contents, owner, tail, pathToInner, switchTo }) => {
        const before = contents()
        store.applyOps([
          { type: 'node.create', id: 'new', kind: 'context', title: 'new', text: 'new' },
          { type: 'group.insertChild', mode, ownerPlacementId: owner.id, containerPath: pathToInner,
            targetIndex: 3, nodeId: 'new' },
        ])
        assert.deepEqual(contents(), mode === 'branch' || mode === 'replaceSubtree'
          ? ['A', 'C', 'new'] : [...before.slice(0, -1), 'new', before.at(-1)])
        if (mode === 'branch' || mode === 'cloneBranch') {
          switchTo(tail.placementId)
          assert.deepEqual(contents(), before)
        }
      })
    })
    it(`inserts at a top-level boundary with ${mode}`, () => {
      fixture(({ store, contents, owner, tail, switchTo }) => {
        const before = contents()
        store.applyOps([
          { type: 'node.create', id: 'new', kind: 'context', title: 'new', text: 'new' },
          { type: 'placement.insertAfter', afterPlacementId: owner.id, nodeId: 'new', mode },
        ])
        assert.deepEqual(contents(), [...before.slice(0, -1), 'new',
          ...(mode === 'save' || mode === 'cloneBranch' ? before.slice(-1) : [])])
        if (mode === 'branch' || mode === 'cloneBranch') {
          switchTo(tail.placementId)
          assert.deepEqual(contents(), before)
        }
      })
    })
  }
  it('saves a nested member in the common prefix of both continuations', () => {
    fixture(({ store, owner, tail, pathToCut }) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'context', title: 'side', text: 'side' }).createdId!
      const side = store.applyOp({ type: 'placement.branch', fromPlacementId: owner.id, nodeId }).createdId!
      const before = store.getGraph()
      store.applyOp({ type: 'placement.editAction', placementId: owner.id, path: pathToCut, mode: 'save', text: 'edited' })
      assert.deepEqual(store.getGraph().placements, before.placements)
      assert.deepEqual(store.getGraph().activeCursor, before.activeCursor)
      for (const [placementId, last] of [[tail.placementId, `F ${future}`], [side, 'side']] as const) {
        const messages = store.materialize({ cursor: { kind: 'placement', placementId } }).messages
        assert.deepEqual(messages.map(m => m.content), [`outer ${future}`, `inner ${future}`, 'edited', last])
      }
    })
  })

  for (const mode of ['save', 'cloneBranch', 'branch', 'replaceSubtree'] as const) {
    it(`applies ${mode} across two compressed ancestors and the placement tail`, () => {
      fixture(({ store, activeChain, contents, groupAt, child, switchTo, owner, originalOuter, originalInner, tail, pathToCut }) => {
        const before = contents()
        assert.deepEqual(before, [`outer ${future}`, `inner ${future}`, 'C', `F ${future}`])
        const result = store.applyOp({ type: 'placement.editAction', placementId: owner.id, path: pathToCut, mode, text: 'C edited' })
        const targetOuter = groupAt(result.createdId!)
        const truncated = mode === 'branch' || mode === 'replaceSubtree'
        const targetInner = child(targetOuter, truncated ? 0 : 1)
        assert.equal(targetInner.kind, 'container')
        if (truncated) {
          assert.deepEqual(contents(), ['A', 'C edited'])
          assert.equal(activeChain().length, 1)
          assert.equal(targetOuter.compression, undefined)
          assert.equal(targetInner.compression, undefined)
          assert.equal(targetOuter.children?.length, 1)
          assert.equal(targetInner.children?.length, 2)
          assert.deepEqual(targetInner.children?.map((id) => store.getGraph().nodes[id]!.title), ['A', 'C'])
        } else {
          assert.deepEqual(contents(), [`outer ${future}`, `inner ${future}`, 'C edited', `F ${future}`])
          assert.equal(activeChain().length, 2)
          assert.equal(targetOuter.compression?.summarySlotId, targetOuter.childSlotIds?.[0])
          assert.deepEqual(targetInner.compression?.frozenSlotIds, [targetInner.childSlotIds?.[1], targetInner.childSlotIds?.[3]])
        }
        if (mode === 'branch') {
          const restored = child(targetInner, 0)
          assert.notEqual(restored.id, originalInner.children?.[1])
          store.applyOp({
            type: 'placement.editAction', placementId: result.createdId!, mode: 'save', text: 'A restored and edited',
            path: [{ index: 0, expectedNodeId: targetInner.id }, { index: 0, expectedNodeId: restored.id }],
          })
          assert.deepEqual(contents(), ['A restored and edited', 'C edited'])
        }
        if (mode === 'cloneBranch' || mode === 'branch') {
          assert.notEqual(result.createdId, owner.id)
          assert.notDeepEqual(targetOuter.childSlotIds, originalOuter.childSlotIds)
          assert.notDeepEqual(targetInner.childSlotIds, originalInner.childSlotIds)
          switchTo(tail.placementId)
          assert.deepEqual(contents(), before)
        }
        if (mode === 'replaceSubtree') assert.equal(store.getGraph().placements[tail.placementId], undefined)
      })
    })
  }

  it('forks replaceSubtree when a sibling branch still needs the original compressed prefix', () => {
    fixture(({ store, contents, owner, tail, switchTo, pathToCut }) => {
      const siblingNode = store.applyOp({ type: 'node.create', kind: 'context', title: 'side', text: 'side' }).createdId!
      const sibling = store.applyOp({ type: 'placement.branch', fromPlacementId: owner.id, nodeId: siblingNode }).createdId!
      const siblingContents = contents()
      switchTo(tail.placementId)
      const result = store.applyOp({
        type: 'placement.editAction', placementId: owner.id, path: pathToCut, mode: 'replaceSubtree', text: 'C replaced',
      })
      assert.notEqual(result.createdId, owner.id)
      assert.deepEqual(contents(), ['A', 'C replaced'])
      switchTo(sibling)
      assert.deepEqual(contents(), siblingContents)
    })
  })

  it('preserves a compressed subgroup when the cut is after the edited subgroup as a whole', () => {
    fixture(({ store, activeChain, contents, groupAt, child, switchTo, owner, originalInner, tail, pathToInner }) => {
      const before = contents()
      const graph = store.getGraph()
      const result = store.applyOp({
        type: 'group.commitDraft', ownerPlacementId: owner.id, path: pathToInner, mode: 'branch',
        draft: {
          nodeId: originalInner.id, kind: 'container', title: 'Edited subgroup',
          children: originalInner.children!.flatMap((nodeId, index) => {
            const slotId = originalInner.childSlotIds![index]!
            if (originalInner.compression!.frozenSlotIds.includes(slotId)) return []
            const node = graph.nodes[nodeId]!
            return [{ nodeId, slotId, kind: node.kind, title: node.title }]
          }),
        },
      })
      const active = activeChain()
      const root = groupAt(active[0]!.id)
      assert.equal(active.length, 1)
      assert.equal(root.compression, undefined)
      const inner = child(root, 0)
      assert.equal(inner.id, result.createdId)
      assert.equal(inner.title, 'Edited subgroup')
      assert.deepEqual(inner.compression?.frozenSlotIds, [inner.childSlotIds?.[1], inner.childSlotIds?.[3]])
      assert.deepEqual(contents(), [`inner ${future}`, 'C'])
      switchTo(tail.placementId)
      assert.deepEqual(contents(), before)
    })
  })
})
