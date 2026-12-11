import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { DshContextManager, apply, type HostRuntimeBridge, type ContextCompactionTrigger } from '../src/index.ts'

const sid = 'compact-test'
const summary = 'The earlier conversation established the task and decisions.'

function fixture(t: { after(fn: () => void): void }, turns = 4, pinned = false) {
  const dir = mkdtempSync(join(tmpdir(), 'context-compact-'))
  const manager = new DshContextManager(dir)
  t.after(() => { manager.close(); rmSync(dir, { recursive: true, force: true }) })
  const calls: Parameters<NonNullable<HostRuntimeBridge['streamLlm']>>[0][] = []
  const runtime: HostRuntimeBridge = {
    getDefaultModel: () => ({ provider: 'test', model: 'default' }),
    streamLlm: async function* (input) {
      calls.push(input)
      yield { type: 'text-delta', text: `TITLE: Earlier conversation\n${summary}` }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  manager.setRuntimeBridge(runtime)
  const store = manager.getStore(sid)
  const append = (id: string, kind: 'system' | 'context' | 'user' | 'assistant', pin = false) => {
    store.applyOps([
      { type: 'node.create', id: `n_${id}`, kind, title: id, text: `${id} detail `.repeat(40), pinned: pin,
        ...(id === 'runtime' ? { messageSource: { kind: 'runtime-context' } } : {}) },
      { type: 'placement.append', id: `p_${id}`, nodeId: `n_${id}`, moveCursor: true },
    ])
  }
  append('system', 'system')
  append('runtime', 'context')
  for (let turn = 1; turn <= turns; turn += 1) {
    append(`u${turn}`, 'user', pinned && turn === 1)
    append(`a${turn}`, 'assistant')
  }
  const compact = (trigger: ContextCompactionTrigger = 'manual', signal = new AbortController().signal) =>
    manager.compactSession({ sessionId: sid, trigger, signal })
  return { manager, store, runtime, calls, compact, append }
}

function visibleIds(store: ReturnType<DshContextManager['getStore']>) {
  return store.getCompiledActiveView().entries.map((entry) => entry.kind === 'fold' ? entry.foldId : entry.nodeId)
}

test('manual retains system/runtime and last two turns; unfolding restores content and placements', async (t) => {
  const { store, compact, calls } = fixture(t)
  const original = store.getGraph()
  const originalMessages = store.materialize().messages
  const result = await compact()
  assert.equal(result?.foldedCount, 4)
  assert.equal(result?.summary, summary)
  assert.ok(result!.freedTokens! > 0)
  const fold = store.getCompiledActiveView().entries.find((entry) => entry.kind === 'fold')!
  assert.equal(fold.kind, 'fold')
  if (fold.kind !== 'fold') return
  assert.deepEqual(visibleIds(store), ['n_system', 'n_runtime', fold.foldId, 'n_u3', 'n_a3', 'n_u4', 'n_a4'])
  assert.deepEqual(fold.fold.sources.map((source) => source.placementId), ['p_u1', 'p_a1', 'p_u2', 'p_a2'])
  assert.equal(calls[0]?.model, 'default')
  assert.equal(calls[0]?.signal.aborted, false)
  store.applyOp({ type: 'range.unfold', foldId: fold.foldId })
  assert.deepEqual(store.getGraph().placements, original.placements)
  for (const [id, node] of Object.entries(original.nodes)) assert.deepEqual(store.getGraph().nodes[id], node)
  assert.deepEqual(store.materialize().messages, originalMessages)
})

test('pinned user remains in fold pinnedSources and materialized context', async (t) => {
  const { store, compact } = fixture(t, 4, true)
  await compact()
  const fold = store.getCompiledActiveView().entries.find((entry) => entry.kind === 'fold')!
  assert.equal(fold.kind, 'fold')
  if (fold.kind !== 'fold') return
  assert.deepEqual(fold.state.pinnedSources.map((source) => source.nodeId), ['n_u1'])
  assert.ok(store.materialize().messages.some((message) => message.content.includes('u1 detail')))
})

for (const turns of [0, 1, 2]) {
  test(`manual with ${turns} turns returns null without calling model`, async (t) => {
    const { compact, store, calls } = fixture(t, turns)
    const original = store.getGraph()
    assert.equal(await compact(), null)
    assert.deepEqual(store.getGraph(), original)
    assert.equal(calls.length, 0)
  })
}

test('second manual compaction is idempotent', async (t) => {
  const { compact, store, calls } = fixture(t)
  await compact()
  const first = store.getGraph()
  assert.equal(await compact(), null)
  assert.deepEqual(store.getGraph(), first)
  assert.equal(calls.length, 1)
})

test('configured one recent turn and overflow both keep only final turn', async (t) => {
  const manual = fixture(t, 2)
  manual.manager.setCompactKeepRecentTurns(1)
  assert.equal((await manual.compact())?.foldedCount, 2)
  assert.deepEqual(visibleIds(manual.store).slice(-2), ['n_u2', 'n_a2'])
  const overflow = fixture(t, 2)
  assert.equal((await overflow.compact('context-overflow'))?.foldedCount, 2)
  assert.deepEqual(visibleIds(overflow.store).slice(-2), ['n_u2', 'n_a2'])
})

test('zero recent turns folds all conversation and avoids refolding a lone fold', async (t) => {
  const { manager, compact, store, calls } = fixture(t, 2)
  manager.setCompactKeepRecentTurns(0)
  assert.equal((await compact())?.foldedCount, 4)
  assert.equal(visibleIds(store).length, 3)
  assert.equal(await compact(), null)
  assert.equal(calls.length, 1)
})

test('pressure, ACP, and missing workspace are not compacted', async (t) => {
  const { compact, manager, store, calls } = fixture(t)
  const original = store.getGraph()
  assert.equal(await compact('pressure'), null)
  assert.equal(await manager.compactSession({ sessionId: 'missing', trigger: 'manual', signal: new AbortController().signal }), null)
  assert.equal(manager.hasWorkspace('missing'), false)
  manager.setHostInspector({ inspectSync: (sessionId) => ({ sessionId, isAcp: true }) })
  assert.equal(await compact(), null)
  assert.deepEqual(store.getGraph(), original)
  assert.equal(calls.length, 0)
})

test('pre-aborted and mid-stream aborted requests never fold', async (t) => {
  const { manager, compact, store, calls } = fixture(t)
  const original = store.getGraph()
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(compact('manual', controller.signal), { name: 'AbortError' })
  assert.equal(calls.length, 0)
  const mid = new AbortController()
  manager.setRuntimeBridge({ getDefaultModel: () => ({ provider: 'test', model: 'test' }), streamLlm: async function* (input) {
    assert.equal(input.signal, mid.signal)
    yield { type: 'text-delta', text: summary }
    mid.abort()
    yield { type: 'finish', reason: { kind: 'stop' } }
  } })
  await assert.rejects(compact('manual', mid.signal), { name: 'AbortError' })
  assert.deepEqual(store.getGraph(), original)
})

test('empty or failed model output leaves graph unchanged', async (t) => {
  const { manager, compact, store } = fixture(t)
  const original = store.getGraph()
  for (const reason of ['stop', 'error', 'length', undefined]) {
    manager.setRuntimeBridge({ getDefaultModel: () => ({ provider: 'test', model: 'test' }), streamLlm: async function* () {
      yield { type: 'text-delta', text: reason === 'stop' ? 'TITLE: Only a title' : summary }
      if (reason) yield { type: 'finish', reason: { kind: reason } }
    } })
    await assert.rejects(compact(), /empty summary|did not complete/)
    assert.deepEqual(store.getGraph(), original)
  }
})

test('concurrent revision change rejects stale compaction', async (t) => {
  const { manager, compact, store } = fixture(t)
  manager.setRuntimeBridge({ getDefaultModel: () => ({ provider: 'test', model: 'test' }), streamLlm: async function* () {
    store.applyOp({ type: 'node.create', kind: 'note', title: 'Concurrent edit', text: 'keep this' })
    yield { type: 'text-delta', text: summary }
    yield { type: 'finish', reason: { kind: 'stop' } }
  } })
  await assert.rejects(compact(), /Revision conflict/)
  assert.equal(store.getCompiledActiveView().activeFoldIds.length, 0)
  assert.ok(Object.values(store.getGraph().nodes).some((node) => node.title === 'Concurrent edit'))
})

test('missing runtime/model report actionable errors; invalid configuration is rejected', async (t) => {
  const { manager, compact, runtime } = fixture(t)
  manager.setRuntimeBridge({})
  await assert.rejects(compact(), /LLM streaming service/)
  manager.setRuntimeBridge({ streamLlm: runtime.streamLlm! })
  await assert.rejects(compact(), /No model available/)
  for (const turns of [-1, 0.5, NaN, Infinity]) assert.throws(() => manager.setCompactKeepRecentTurns(turns), /non-negative integer/)
})

test('merges an existing fold with newly aged conversation and unfolds both layers', async (t) => {
  const { compact, store, append } = fixture(t)
  await compact()
  const firstFold = store.getCompiledActiveView().activeFoldIds[0]!
  append('u5', 'user')
  append('a5', 'assistant')
  assert.equal((await compact())?.foldedCount, 3)
  const outerId = store.getCompiledActiveView().activeFoldIds[0]!
  assert.deepEqual(store.getGraph().folds?.[outerId]?.childFoldIds, [firstFold])
  assert.deepEqual(visibleIds(store).slice(-4), ['n_u4', 'n_a4', 'n_u5', 'n_a5'])
  store.applyOp({ type: 'range.unfold', foldId: outerId })
  assert.ok(store.getCompiledActiveView().activeFoldIds.includes(firstFold))
  store.applyOp({ type: 'range.unfold', foldId: firstFold })
  assert.deepEqual(visibleIds(store), ['n_system', 'n_runtime', ...[1, 2, 3, 4, 5].flatMap((i) => [`n_u${i}`, `n_a${i}`])])
})

test('single pinned placement is not folded', async (t) => {
  const { manager, store, compact, calls, append } = fixture(t, 0)
  append('only', 'user', true)
  manager.setCompactKeepRecentTurns(0)
  const original = store.getGraph()
  assert.equal(await compact(), null)
  assert.deepEqual(store.getGraph(), original)
  assert.equal(calls.length, 0)
})

test('model selection prefers live then persisted trace then default, skipping invalid selections', async (t) => {
  for (const live of [true, false]) {
    const { manager, compact, calls, runtime } = fixture(t)
    manager.getTraceStore(sid).record({
      runId: 'trace_selection', workspaceId: sid, cursor: manager.getStore(sid).getActiveCursor(),
      provider: 'trace-provider', model: 'trace-model',
      request: { messages: [], prefixHashes: [], toolNames: [] },
      response: { finishReason: 'stop' }, producedNodeIds: [],
      startedAt: 1, finishedAt: 2,
    })
    manager.setRuntimeBridge({
      ...runtime,
      getAgent: () => ({ id: sid, model: { current: () => live
        ? { provider: 'live-provider', model: 'live-model', reasoningEffort: 'high' }
        : { provider: 'unknown', model: 'unknown' } } }),
    })
    await compact()
    assert.equal(calls[0]?.model, live ? 'live-model' : 'trace-model')
    if (live) assert.equal(calls[0]?.reasoningEffort, 'high')
  }
})

test('apply injects configured recent-turn count and runtime bridge', async (t) => {
  const { manager: fixtureManager, runtime } = fixture(t, 2)
  let provider: DshContextManager | undefined
  apply({
    provide: (_name, value) => { assert.ok(value instanceof DshContextManager); provider = value },
    effect: () => {},
    tools: { register: () => () => {} },
    get: (name) => name === 'llm' ? { stream: runtime.streamLlm } : name === 'agentDefaultModel' ? { currentSelection: runtime.getDefaultModel } : undefined,
  }, { rootDir: fixtureManager.rootDir, compactKeepRecentTurns: 1 })
  t.after(() => provider?.close())
  assert.equal((await provider!.compactSession({ sessionId: sid, trigger: 'manual', signal: new AbortController().signal }))?.foldedCount, 2)
})
