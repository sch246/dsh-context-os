import test from 'node:test'
import assert from 'node:assert/strict'
import { Ledger } from './ledger.mjs'

// A has not decided whether to outsource the analysis yet.
function measurement(worker = 'W') {
  const l = new Ledger()
  l.root('A', 'M', '修复')
  const [t] = l.create('A', 'M', ['定位']).members
  const g = l.create('A', t, ['测量'])
  const [w] = g.members
  if (worker !== 'A') l.transfer('A', worker, [w])
  const ref = { source: t, group: g.id, epoch: l.view(t).epoch }
  return { l, t, w, ref }
}

for (const at of ['before return', 'returned', 'acknowledged', 'claimed before admission']) {
  test(`split analysis ${at}: one measurement, one direct analysis, original owner`, () => {
    const { l, t, w, ref } = measurement()
    if (at !== 'before return') l.finish('W', w, 'completed', '3ms')
    if (at === 'acknowledged') l.acknowledge('A', l.pending('A')[0])
    const claim = at === 'claimed before admission' ? l.pending('A')[0] : null
    const b = l.split('A', ref, 'B', '分析')
    assert.equal(l.view(t).holder, 'A')
    assert.equal(l.view(w).holder, 'W')
    assert.equal(l.view(ref.group).acknowledged, at === 'acknowledged')
    assert.deepEqual(l.view(b).intent.map(p => p.task), ['修复', '定位', '分析'])
    if (claim) assert.throws(() => l.acknowledge('A', claim))
    if (at === 'before return') {
      assert.deepEqual(l.pending('B'), [])
      l.finish('W', w, 'completed', '3ms')
    }
    assert.deepEqual(l.pending('A'), [])
    const notices = l.pending('B')
    assert.equal(notices.length, 1)
    assert.equal(notices[0].source, b)
    assert.deepEqual(notices[0].results.map(r => [r.id, r.reply]), [[w, '3ms']])
    l.acknowledge('B', notices[0])
    l.finish('B', b, 'completed', '瓶颈在别处')
    const upstream = l.pending('A')
    assert.equal(upstream.length, 1)
    assert.deepEqual(upstream[0].results.map(r => [r.id, r.reply]), [[b, '瓶颈在别处']])
    l.acknowledge('A', upstream[0])
    l.finish('A', t, 'completed', '已定位')
    assert.deepEqual(l.pending('A').map(n => n.results.map(r => r.id)), [[t]])
  })
}

test('split retires just the claimed wait without invalidating unrelated receipts', () => {
  const { l, t, w, ref } = measurement()
  const [y] = l.create('A', t, ['复核']).members
  l.finish('W', w, 'completed', '3ms')
  l.finish('A', y, 'completed', 'ok')
  const [old, other] = l.pending('A')
  l.split('A', old, 'B', '分析')
  assert.equal(l.view(t).epoch, ref.epoch)
  assert.throws(() => l.acknowledge('A', old))
  l.acknowledge('A', other)
  assert.deepEqual(l.pending('A'), [])
})

test('acknowledging either copy of the measurement cannot discharge analysis', () => {
  const { l, t, w, ref } = measurement()
  l.finish('W', w, 'completed', '3ms')
  l.acknowledge('A', l.pending('A')[0])
  const b = l.split('A', ref, 'B', '分析')
  assert.throws(() => l.finish('A', t, 'completed', '抢跑'))
  assert.throws(() => l.finish('B', b, 'completed', '抢跑'))
  l.acknowledge('B', l.pending('B')[0])
  assert.throws(() => l.finish('A', t, 'completed', '抢跑'))
  l.finish('B', b, 'completed', '结论')
  assert.throws(() => l.finish('A', t, 'completed', '尚未收结论'))
})

test('two consumers share local work; moving one moves neither W nor its peer', () => {
  const { l, t, w, ref } = measurement('A')
  const b = l.split('A', ref, 'A', '成本分析')
  const d = l.split('A', ref, 'D', '风险分析')
  assert.deepEqual(l.transfer('A', 'C', [b]), [b])
  assert.equal(l.view(w).holder, 'A')
  assert.equal(l.view(d).holder, 'D')
  l.finish('A', w, 'completed', '3ms')
  for (const [holder, id] of [['C', b], ['D', d]]) {
    const [notice] = l.pending(holder)
    assert.equal(notice.source, id)
    assert.deepEqual(notice.results.map(r => r.id), [w])
    l.acknowledge(holder, notice)
    l.finish(holder, id, 'completed', '结论')
  }
  assert.deepEqual(l.pending('A').map(n => n.results[0].id), [b, d])
  assert.throws(() => l.finish('A', t, 'completed', '未收两份结论'))
})

test('rejected splits leave no new responsibility and keep the old receipt usable', () => {
  const { l, t, w, ref } = measurement()
  const [other] = l.create('A', 'M', ['别的任务']).members
  l.finish('W', w, 'completed', '3ms')
  l.transfer('A', 'C', [t])
  l.transfer('C', 'A', [t])
  const [notice] = l.pending('A')
  const snapshot = () => [l.view(t), l.view(other), l.view(ref.group), l.view(w), l.pending('A'), l.pending('B')]
  const before = snapshot()
  for (const args of [
    ['A', notice, ' ', '分析'], ['A', notice, 'B', ''], ['C', notice, 'B', '分析'],
    ['A', ref, 'B', '分析'], ['A', { ...notice, epoch: undefined }, 'B', '分析'],
    ['A', { ...notice, source: other, epoch: 0 }, 'B', '分析'],
  ]) {
    assert.throws(() => l.split(...args), { name: 'Error' })
    assert.deepEqual(snapshot(), before)
  }
  l.acknowledge('A', notice)
  l.finish('A', t, 'completed', '自己分析')
  assert.throws(() => l.split('A', notice, 'B', '结案后追加'))
})
