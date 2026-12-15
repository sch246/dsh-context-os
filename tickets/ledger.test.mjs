import test from 'node:test'
import assert from 'node:assert/strict'
import { Ledger } from './ledger.mjs'

function fixture() {
  const l = new Ledger()
  l.root('A', 'M', '修复')
  const { members: [t] } = l.create('A', 'M', ['定位'])
  l.transfer('A', 'B', [t])
  const g = l.create('B', t, ['测量', '复核'], '综合')
  const [x, y] = g.members
  l.transfer('B', 'D', [x])
  return { l, t, g, x, y }
}

test('nested AND joins in creation order; only direct results go upstream', () => {
  const { l, t, x, y } = fixture()
  l.finish('B', y, 'failed', '超时')
  assert.deepEqual(l.pending('B'), [])
  l.finish('D', x, 'completed', '3ms')
  assert.deepEqual(l.pending('A'), [])
  const [notice] = l.pending('B')
  assert.deepEqual(notice.results.map(r => r.reply), ['3ms', '超时'])
  assert.throws(() => l.finish('B', t, 'completed', '过早'))
  l.acknowledge('B', notice)
  assert.throws(() => l.acknowledge('B', notice))
  l.finish('B', t, 'completed', '结论')
  assert.throws(() => l.finish('B', t, 'failed', '重复'))
  assert.deepEqual(l.pending('A')[0].results.map(r => r.reply), ['结论'])
  assert.deepEqual(l.view(x).intent.map(p => p.task), ['修复', '定位', '测量'])
  assert.equal(l.view(x, {includeIntent:false}).intent, undefined)
})

test('atomic transfer includes local descendants but not remote work', () => {
  const { l, t, x, y, g } = fixture()
  const [z] = l.create('B', y, ['更深']).members
  assert.throws(() => l.transfer('B', 'C', [t, x]))
  assert.equal(l.view(t).holder, 'B')
  assert.deepEqual(new Set(l.transfer('B', 'C', [t])), new Set([t,y,z]))
  assert.equal(l.view(g.id).holder, 'C')
  assert.equal(l.view(g.id).creator, 'B')
  assert.equal(l.view(x).holder, 'D')
  assert.throws(() => l.create('B', t, ['越权']))
})

test('unconfirmed results follow handoff; old receipt rejected even after round trip', () => {
  const { l, t, x, y } = fixture()
  l.finish('D', x, 'completed', 'ok')
  l.finish('B', y, 'cancelled', '取消')
  const [old] = l.pending('B')
  l.transfer('B', 'C', [t])
  assert.deepEqual(l.pending('B'), [])
  assert.equal(l.pending('C').length, 1)
  l.transfer('C', 'B', [t])
  assert.throws(() => l.acknowledge('B', old))
  l.acknowledge('B', l.pending('B')[0])
  assert.deepEqual(l.pending('B'), [])
})

test('separate groups deliver independently and reads cannot mutate membership', () => {
  const { l, t, g } = fixture()
  g.members.length = 0
  assert.equal(l.view(g.id).members.length, 2)
  const [z] = l.create('B', t, ['单独']).members
  l.finish('B', z, 'completed', '先返回')
  assert.equal(l.pending('B').length, 1)
  assert.throws(() => l.create('B', t, ['有效','']))
  assert.equal(l.view(t).groups.length, 2)
})
