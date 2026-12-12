import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { applyNestedEditPath, planNestedEdit } from '../src/nested-edit.ts'
import { CONTEXT_GRAPH_VERSION, type ContextNodeMeta, type ContextWorkspaceGraph } from '../src/types.ts'

const node = (id: string, kind: ContextNodeMeta['kind'], children?: string[], childSlotIds?: string[]): ContextNodeMeta => ({
  id,
  kind,
  title: id,
  ...(children ? { children, childSlotIds } : {}),
  createdAt: 1,
  updatedAt: 1,
})

const graph = (root: ContextNodeMeta): ContextWorkspaceGraph => ({
  version: CONTEXT_GRAPH_VERSION,
  id: 'g',
  title: 'test',
  revision: 1,
  activeCursor: { kind: 'empty' },
  nodes: {
    root,
    inner: node('inner', 'container', ['summary', 'frozen', 'cut', 'after'], ['s', 'f', 'c', 'a']),
    summary: node('summary', 'context'),
    frozen: node('frozen', 'context'),
    cut: node('cut', 'context'),
    after: node('after', 'context'),
    edited: node('edited', 'context'),
  },
  placements: {},
  slices: {},
})

describe('nested edit planning', () => {
  it('rejects stale, frozen, and summary cut points while retaining nested paths', () => {
    const g = graph(node('root', 'container', ['inner'], ['r'],))
    g.nodes.inner!.compression = { summarySlotId: 's', frozenSlotIds: ['f'] }
    const ref = (index: number, expectedNodeId: string) => ({ index, expectedNodeId })
    assert.deepEqual(planNestedEdit(g, 'root', [ref(0, 'inner'), ref(2, 'cut')], 'branch', Error), {
      nodeIds: ['root', 'inner', 'cut'],
      childIndices: [0, 2],
      truncate: true,
      decompressNodeIds: ['inner'],
    })
    assert.throws(() => planNestedEdit(g, 'root', [ref(0, 'inner'), ref(1, 'frozen')], 'branch', Error), /frozen child/)
    assert.throws(() => planNestedEdit(g, 'root', [ref(0, 'inner'), ref(0, 'summary')], 'replaceSubtree', Error), /compression summary/)
    assert.throws(() => planNestedEdit(g, 'root', [ref(0, 'wrong')], 'save', Error), /Stale nested edit path/)
  })

  it('truncates each traversed group after editing and removes only its summary', () => {
    const inner = node('inner', 'container', ['summary', 'frozen', 'cut', 'after'], ['s', 'f', 'c', 'a'])
    inner.compression = { summarySlotId: 's', frozenSlotIds: ['f'] }
    const g = graph(node('root', 'container', ['inner', 'tail'], ['r', 't']))
    g.nodes.inner = inner
    const plan = planNestedEdit(g, 'root', [{ index: 0, expectedNodeId: 'inner' }, { index: 2, expectedNodeId: 'cut' }], 'replaceSubtree', Error)
    const updated: string[] = []
    const result = applyNestedEditPath(g, plan, true, {
      isolatePath: (ids) => ids,
      editTarget: () => 'edited',
      childSlots: (parent) => [...parent.childSlotIds!],
      setChildren: (parent, children, slots) => {
        parent.children = children
        parent.childSlotIds = slots
      },
      restoreFrozenChildren: (_children, indices) => assert.deepEqual(indices, [0]),
      updateParent: (parent) => updated.push(parent.id),
    })
    assert.equal(result, 'edited')
    assert.deepEqual(g.nodes.inner!.children, ['frozen', 'edited'])
    assert.deepEqual(g.nodes.inner!.childSlotIds, ['f', 'c'])
    assert.equal(g.nodes.inner!.compression, undefined)
    assert.deepEqual(updated, ['inner', 'root'])
  })
})
