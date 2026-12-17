import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { renderAskMap } from '../src/ask-map.ts'
import { DshContextManager } from '../src/manager.ts'
import { createContextTools } from '../src/tools.ts'

test('compact map keeps fold and frozen targets, detailed restores IDs and workspace', async t => {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'context-map-'))
  const manager = new DshContextManager(dir)
  t.after(() => {
    manager.close()
    assert.equal(realpathSync(dir), dir)
    rmSync(dir, { recursive: true })
  })
  const id = 'map'
  const store = manager.getStore(id)
  const append = (title: string, text: string) => {
    store.applyOp({ type: 'node.create', kind: 'user', pinned: false, title, text })
    const node = Object.values(store.getGraph().nodes).find(n => n.title === title)!
    store.applyOp({ type: 'placement.append', nodeId: node.id })
    const cursor = store.getGraph().activeCursor
    assert.equal(cursor.kind, 'placement')
    return { placementId: cursor.placementId, nodeId: node.id }
  }
  const user = append('User 1', '开头\n  ' + '🐈'.repeat(50) + '末尾')
  const placementIds = [append('old1', 'secret1').placementId, append('old2', 'secret2').placementId]
  store.applyOp({ type: 'group.compress', placementIds, summaryTitle: 'Summary', summaryText: 'overview' })
  const cursor = store.getGraph().activeCursor
  assert.equal(cursor.kind, 'placement')
  const map = createContextTools(manager).find(tool => tool.name === 'context_map')!
  const exec = { agent: { session: { id } } }
  const compact = await map.execute({}, exec)
  const detailed = await map.execute({ detailed: true }, exec)
  assert.deepEqual(compact.data, detailed.data)
  assert.ok(compact.text.length < detailed.text.length)
  assert.ok(!compact.text.includes(user.nodeId))
  assert.ok(detailed.text.includes(user.nodeId))
  assert.match(detailed.text, /workspace:/)
  assert.match(compact.text, /\[c\d+\] .*frozen:2.*context_read_frozen placementId=.*childSlotPath=\[\]/)
  assert.doesNotMatch(JSON.stringify(compact.data), /secret[12]|old[12]/)
  const ask = renderAskMap(compact.data as Record<string, unknown>, [
    { label: 'REMOVE', placementIds: [cursor.placementId] },
    { label: 'KEEP', placementIds: [user.placementId] },
  ])
  assert.match(ask, /^KEEP \[c\d+\] \S+ user "开头 🐈+…"\nREMOVE \[c\d+\] \S+ container "Summary"$/u)
})

test('annotations follow placements in map order, collapse only adjacent kept rows and identify every call', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'].map((placementId, i) => ({
    placementId, slotId: `c${9 - i}`, kind: 'assistant', nodeId: 'same', anchor: 'reply',
  }))
  const data = { rows: [
    ...rows.slice(0, 3),
    { depth: 1, ownerPlacementId: 'c', kind: 'user', anchor: 'nested' },
    { visible: false, placementId: 'hidden', kind: 'user', anchor: 'omitted' },
    { ...rows[3], kind: 'tool-exchange', calls: [{ name: 'read', callId: 'i1' }, { name: 'bash', callId: 'i2' }] },
    rows[4],
  ] }
  const annotations = [
    { label: 'REMOVE', placementIds: ['d', 'c'] },
    { label: 'KEEP', placementIds: ['e', 'b', 'a'] },
  ]
  assert.equal(renderAskMap(data, annotations), [
    'KEEP ×2 [c9] a assistant "reply" … [c8] b assistant "reply"',
    'REMOVE [c7] c assistant "reply"',
    'REMOVE [c6] d tool-exchange read(i1), bash(i2)',
    'KEEP [c5] e assistant "reply"',
  ].join('\n'))
  assert.doesNotMatch(renderAskMap({ ...data, filteredByTokens: 1 }, annotations), /×/)
  assert.match(renderAskMap(data, [{ label: 'REVIEW', placementIds: ['b'] }]), /^REVIEW \[c8\] b /m)
})

test('selected children expand only their own ancestors and preserve physical gaps', () => {
  const rows = ['p1', 'p2'].flatMap(ownerPlacementId => {
    const child = (childIndexPath: number[], anchor: string, kind = 'user') => ({
      ownerPlacementId, childIndexPath, anchor, kind, depth: childIndexPath.length,
    })
    return [
      { placementId: ownerPlacementId, kind: 'container', nodeId: 'shared' },
      child([0], 'first'),
      child([2], 'third'),
      child([3], 'inner', 'container'),
      child([3, 0], 'left'),
      child([3, 1], 'selected'),
      child([3, 2], 'right'),
      child([4], 'last'),
    ]
  })
  const ask = renderAskMap({ rows }, [
    { placementIds: ['p1'], label: 'KEEP' },
    { placementIds: ['p2'], childIndexPath: [3, 1], label: 'REMOVE' },
  ])
  assert.equal(ask, [
    'KEEP p1 container',
    'p2 container',
    '  KEEP p2[0] user "first"',
    '  KEEP p2[2] user "third"',
    '  p2[3] container "inner"',
    '    KEEP p2[3.0] user "left"',
    '    REMOVE p2[3.1] user "selected"',
    '    KEEP p2[3.2] user "right"',
    '  KEEP p2[4] user "last"',
  ].join('\n'))
})
