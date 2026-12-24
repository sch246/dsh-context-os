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
  return store.getCompiledActiveView().entries.map((entry) => entry.nodeId)
}

function compressedGroup(store: ReturnType<DshContextManager['getStore']>) {
  const graph = store.getGraph()
  const placement = Object.values(graph.placements).find((placement) => graph.nodes[placement.nodeId]?.compression)
  assert.ok(placement)
  const group = graph.nodes[placement.nodeId]!
  assert.ok(group.compression)
  return { placement, group, compression: group.compression }
}

test('manual retains system/runtime and last two turns; dissolving restores content and slots', async (t) => {
  const { store, compact, calls } = fixture(t)
  const original = store.getGraph()
  const originalMessages = store.materialize().messages.map(({ role, content }) => ({ role, content }))
  const result = await compact()
  assert.equal(result?.foldedCount, 4)
  assert.equal(result?.summary, summary)
  assert.ok(result!.freedTokens! > 0)
  const { placement, group, compression } = compressedGroup(store)
  assert.deepEqual(visibleIds(store), ['n_system', 'n_runtime', group.id, 'n_u3', 'n_a3', 'n_u4', 'n_a4'])
  assert.deepEqual(compression.frozenSlotIds, ['p_u1', 'p_a1', 'p_u2', 'p_a2'].map((id) => original.placements[id]!.slotId))
  assert.equal(calls[0]?.model, 'default')
  assert.equal(calls[0]?.signal.aborted, false)
  store.applyOp({ type: 'group.decompress', placementId: placement.id, dissolve: true })
  const restored = store.getGraph()
  for (const id of ['p_system', 'p_runtime', 'p_u3', 'p_a3', 'p_u4', 'p_a4']) {
    assert.equal(restored.placements[id]?.nodeId, original.placements[id]?.nodeId)
  }
  assert.deepEqual(store.getCompiledActiveView().entries.map((entry) => entry.slotId), Object.values(original.placements).map((entry) => entry.slotId))
  assert.deepEqual(store.materialize().messages.map(({ role, content }) => ({ role, content })), originalMessages)
})

test('pinned user remains an effective group child and in materialized context', async (t) => {
  const { store, compact } = fixture(t, 4, true)
  const originalSlot = store.getGraph().placements.p_u1!.slotId
  assert.equal((await compact())?.foldedCount, 3)
  const { group, compression } = compressedGroup(store)
  assert.equal(group.children?.[group.childSlotIds!.indexOf(originalSlot!)], 'n_u1')
  assert.ok(!compression.frozenSlotIds.includes(originalSlot!))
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

test('repeated /compact keeps the pinned group and its active members when live defaults change', async t => {
  const { manager, compact, store, append } = fixture(t, 4, true)
  let pin = true
  manager.setDefaultPinRules({ get: () => pin ? [{ kind: 'compression-group' }] : [] })
  await compact()
  const { group: first } = compressedGroup(store)
  assert.equal(first.pinned, true)
  pin = false
  append('u5', 'user')
  append('a5', 'assistant')
  assert.equal((await compact())?.foldedCount, 2)
  store.reload()
  const { group: second, compression } = compressedGroup(store)
  assert.ok(!second.pinned)
  assert.equal(store.getGraph().nodes[first.id]!.pinned, true)
  const index = second.children!.indexOf(first.id)
  assert.ok(index > 0)
  assert.ok(!compression.frozenSlotIds.includes(second.childSlotIds![index]!))
  const messages = store.materialize().messages.map(m => m.content).join(' ')
  assert.match(messages, /u1 detail/)
  assert.doesNotMatch(messages, /a1 detail|u3 detail/)
})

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
  assert.ok(Object.values(store.getGraph().nodes).every((node) => !node.compression))
  assert.ok(Object.values(store.getGraph().nodes).some((node) => node.title === 'Concurrent edit'))
})

test('missing runtime/model report actionable errors; invalid configuration is rejected', async (t) => {
  const { manager, compact, runtime } = fixture(t)
  manager.setRuntimeBridge({})
  await assert.rejects(compact(), /LLM streaming service/)
  manager.setRuntimeBridge({ streamLlm: runtime.streamLlm! })
  await assert.rejects(compact(), /No model available/)
  for (const turns of [-1, 0.5, NaN, Infinity]) assert.throws(() => manager.setCompactKeepRecentTurns(turns), /non-negative integer/)
  for (const tokens of [-1, 0.5, NaN, Infinity]) assert.throws(() => manager.setAutoCompactThresholdTokens(tokens), /non-negative integer/)
})

test('merges an unpinned compressed group with newly aged conversation and restores both layers', async (t) => {
  const { manager, compact, store, append, calls } = fixture(t)
  manager.setDefaultPinRules([{ kind: 'system' }, { kind: 'user' }])
  await compact()
  const { placement: firstPlacement } = compressedGroup(store)
  append('u5', 'user')
  append('a5', 'assistant')
  assert.equal((await compact())?.foldedCount, 3)
  const { placement: outerPlacement, group: outer, compression } = compressedGroup(store)
  const graph = store.getGraph()
  const innerSlot = firstPlacement.slotId!
  const inner = graph.nodes[outer.children![outer.childSlotIds!.indexOf(innerSlot)]!]!
  assert.ok(compression.frozenSlotIds.includes(innerSlot))
  assert.equal(inner.compression?.frozenSlotIds.length, 4)
  assert.match(JSON.stringify(calls[1]?.messages), /The earlier conversation established the task and decisions/)
  assert.doesNotMatch(JSON.stringify(calls[1]?.messages), /u1 detail|a2 detail/)
  assert.deepEqual(visibleIds(store).slice(-4), ['n_u4', 'n_a4', 'n_u5', 'n_a5'])
  store.applyOp({ type: 'group.decompress', placementId: outerPlacement.id })
  const innerTarget = { placementId: outerPlacement.id, childSlotPath: [innerSlot] }
  assert.equal(store.applyOp({ type: 'group.decompress', ...innerTarget, dissolve: true }).meta?.restoredCount, 4)
  const texts = store.materialize().messages.map((message) => message.content.split(' detail')[0])
  assert.deepEqual(texts, ['system', 'runtime', ...[1, 2, 3, 4, 5].flatMap((i) => [`u${i}`, `a${i}`])])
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

test('auto pressure compaction triggers only when effective tokens reach threshold and stays idempotent', async (t) => {
  const { manager, store, compact, calls, append } = fixture(t, 4)
  let keepTurns = 2
  manager.setCompactKeepRecentTurns({ get: () => keepTurns })
  const initialTokens = store.materialize().totalEstimatedTokens
  assert.ok(initialTokens > 100)

  // Disabled by default (0) and skipped when below threshold
  assert.equal(await compact('pressure'), null)
  manager.setAutoCompactThresholdTokens(initialTokens + 1)
  assert.equal(await compact('pressure'), null)
  assert.equal(calls.length, 0)

  // Triggers once effective tokens meet threshold, then records the POST-compaction revision
  manager.setAutoCompactThresholdTokens(initialTokens)
  const result = await compact('pressure')
  assert.equal(result?.foldedCount, 4)
  assert.equal(calls.length, 1)
  assert.ok(store.materialize().totalEstimatedTokens < initialTokens)
  assert.equal(await compact('pressure'), null)
  assert.equal(calls.length, 1)

  // Penetrating check: lower keepTurns via getter so the post-compaction revision R+1 has a
  // genuinely compressible range ([group, u3, a3]), while threshold stays <= afterTokens.
  // If lastPressureAttempt stored the old revision R (or were deleted), this call would fire a 2nd LLM call.
  const lowThresholdDir = mkdtempSync(join(tmpdir(), 'context-compact-pressure-'))
  t.after(() => rmSync(lowThresholdDir, { recursive: true, force: true }))
  const warnings: string[] = []
  const pm = new DshContextManager(lowThresholdDir, undefined, { info() {}, warn: (m) => warnings.push(m), error() {} })
  t.after(() => pm.close())
  let pCalls = 0
  let pKeep = 2
  pm.setCompactKeepRecentTurns({ get: () => pKeep })
  pm.setRuntimeBridge({
    getDefaultModel: () => ({ provider: 'test', model: 'default' }),
    streamLlm: async function* () {
      pCalls += 1
      yield { type: 'text-delta', text: `TITLE: Earlier\n${'summary detail '.repeat(80)}` }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  const ps = pm.getStore(sid)
  const pAppend = (id: string, kind: 'system' | 'user' | 'assistant') => {
    ps.applyOps([
      { type: 'node.create', id: `n_${id}`, kind, title: id, text: `${id} detail `.repeat(40) },
      { type: 'placement.append', id: `p_${id}`, nodeId: `n_${id}`, moveCursor: true },
    ])
  }
  pAppend('system', 'system')
  for (let turn = 1; turn <= 4; turn += 1) {
    pAppend(`u${turn}`, 'user')
    pAppend(`a${turn}`, 'assistant')
  }
  pm.setAutoCompactThresholdTokens(1)
  const first = await pm.compactSession({ sessionId: sid, trigger: 'pressure', signal: new AbortController().signal })
  assert.equal(first?.foldedCount, 4)
  assert.equal(pCalls, 1)
  assert.ok(ps.materialize().totalEstimatedTokens >= 1)
  pKeep = 1
  // Same post-compaction revision R+1 must NOT retry immediately even though [group, u3, a3] is compressible
  assert.equal(await pm.compactSession({ sessionId: sid, trigger: 'pressure', signal: new AbortController().signal }), null)
  assert.equal(pCalls, 1)
  // Once a new turn advances revision to R+2, pressure compaction resumes
  pAppend('u5', 'user')
  pAppend('a5', 'assistant')
  const second = await pm.compactSession({ sessionId: sid, trigger: 'pressure', signal: new AbortController().signal })
  assert.ok(second && second.foldedCount > 0)
  assert.equal(pCalls, 2)

  // Invalid non-zero getter values warn and disable; 0 and undefined stay silent
  for (const okVal of [undefined, 0]) {
    pm.setAutoCompactThresholdTokens({ get: () => okVal })
    assert.equal(await pm.compactSession({ sessionId: sid, trigger: 'pressure', signal: new AbortController().signal }), null)
  }
  assert.equal(warnings.length, 0)
  for (const badVal of [-5, 1.5, Number.NaN, '100' as unknown as number]) {
    const before = warnings.length
    pm.setAutoCompactThresholdTokens({ get: () => badVal })
    assert.equal(await pm.compactSession({ sessionId: sid, trigger: 'pressure', signal: new AbortController().signal }), null)
    assert.equal(warnings.length, before + 1)
    assert.match(warnings.at(-1)!, /Invalid autoCompactThresholdTokens/)
  }
  void append
})

test('agent/pre-step auto-compacts native sessions on threshold and never touches ACP providers', async (t) => {
  const { manager: fixtureManager, store, runtime, calls } = fixture(t, 4)
  const initialTokens = store.materialize().totalEstimatedTokens
  let provider: DshContextManager | undefined
  const preStepHandlers: Array<(payload: { agent: { session: { id: string } }; signal?: AbortSignal; modelSelection: { provider: string } }, next: () => Promise<{ kind: string }>) => Promise<{ kind: string }>> = []
  apply({
    provide: (_name, value) => { provider = value as DshContextManager },
    effect: () => {},
    tools: { register: () => () => {} },
    on: (event, fn) => { if (event === 'agent/pre-step') preStepHandlers.push(fn as any) },
    get: (name) => {
      if (name === 'llm') return { stream: runtime.streamLlm }
      if (name === 'agentDefaultModel') return { currentSelection: runtime.getDefaultModel }
      if (name === 'dshAcp') return { ownedProviderRoutes: async () => ({ providers: ['acp-antigravity'] }) }
      return undefined
    },
  }, { rootDir: fixtureManager.rootDir, autoCompactThresholdTokens: initialTokens })
  t.after(() => provider?.close())

  const runPreStep = async (modelProvider: string, decisionKind = 'enter') => {
    let idx = 0
    const payload = { agent: { session: { id: sid } }, signal: new AbortController().signal, modelSelection: { provider: modelProvider } }
    const next = async (): Promise<{ kind: string }> => {
      const fn = preStepHandlers[idx++]
      return fn ? fn(payload, next) : { kind: decisionKind }
    }
    return next()
  }

  // ACP provider (e.g. agy-acp) must be completely skipped even above threshold
  await runPreStep('acp-antigravity')
  assert.equal(calls.length, 0)

  // Rejected step must not trigger auto-compaction
  await runPreStep('deepseek-official', 'reject')
  assert.equal(calls.length, 0)

  // Native provider above threshold triggers auto-compaction once
  await runPreStep('deepseek-official')
  assert.equal(calls.length, 1)
  store.reload()
  assert.ok(Object.values(store.getGraph().nodes).some((node) => Boolean(node.compression)))
})

test('defense A: auto pressure compaction never swallows active turn cursor placement even with keepTurns=0', async (t) => {
  const { manager, store, compact, calls } = fixture(t, 4)
  manager.setCompactKeepRecentTurns(0)
  manager.setAutoCompactThresholdTokens(1)
  assert.equal(store.getActiveCursor().kind, 'placement')
  const activePid = (store.getActiveCursor() as { kind: 'placement'; placementId: string }).placementId
  assert.equal(activePid, 'p_a4')

  // Simulate an active turn whose writeCursorId is p_a4
  manager.prepareStep({
    sessionId: sid,
    turn: 1,
    step: 1,
    renderedSystemPrompt: 'system',
    admittedMessages: [],
    newUserMessages: [],
  })

  // Auto pressure compaction trims before p_a4 so p_a4 stays intact in graph.placements
  const result = await compact('pressure')
  assert.ok(result && result.foldedCount > 0)
  assert.equal(calls.length, 1)
  assert.ok(store.getGraph().placements['p_a4'], 'active cursor placement must not be swallowed by pressure compaction')

  const mat = manager.materialize({
    sessionId: sid,
    cursorId: 'placement:p_a4',
    provider: 'test',
    model: 'default',
    renderedSystemPrompt: 'system',
  })
  assert.equal(mat.cursorId, 'placement:p_a4')

  // If the active turn cursor is the very first compressible placement, auto pressure skips with 0 LLM calls
  const early = fixture(t, 1)
  early.manager.setCompactKeepRecentTurns(0)
  early.manager.setAutoCompactThresholdTokens(1)
  early.manager.prepareStep({
    sessionId: sid,
    turn: 1,
    step: 1,
    cursorId: 'placement:p_u1',
    renderedSystemPrompt: 'system',
    admittedMessages: [],
    newUserMessages: [],
  })
  assert.equal(await early.compact('pressure'), null)
  assert.equal(early.calls.length, 0)
  assert.ok(early.store.getGraph().placements['p_u1'])
})

test('defense B: manual mid-turn compression remaps and redirects active cursor through chained compressions while deleted placements still error', async (t) => {
  const { manager, store, compact, append } = fixture(t, 4)
  manager.setCompactKeepRecentTurns(0)
  manager.prepareStep({
    sessionId: sid,
    turn: 1,
    step: 1,
    cursorId: 'placement:p_a4',
    renderedSystemPrompt: 'system',
    admittedMessages: [],
    newUserMessages: [],
  })

  // Manual mid-turn compression with keepTurns=0 swallows p_a4 into a new group placement
  const first = await compact('manual')
  assert.equal(first?.foldedCount, 8)
  assert.equal(store.getGraph().placements['p_a4'], undefined)
  const firstGroupPlacementId = compressedGroup(store).placement.id

  // Stale host cursorId "placement:p_a4" redirects transparently to the compression group
  const mat1 = manager.materialize({
    sessionId: sid,
    cursorId: 'placement:p_a4',
    provider: 'test',
    model: 'default',
    renderedSystemPrompt: 'system',
  })
  assert.equal(mat1.cursorId, `placement:${firstGroupPlacementId}`)

  // Chained compression: fold the first group together with a newly appended turn
  append('u5', 'user')
  append('a5', 'assistant')
  const second = await compact('manual')
  assert.ok(second && second.foldedCount > 0)
  const secondGroupPlacementId = compressedGroup(store).placement.id
  assert.notEqual(secondGroupPlacementId, firstGroupPlacementId)

  const mat2 = manager.materialize({
    sessionId: sid,
    cursorId: 'placement:p_a4',
    provider: 'test',
    model: 'default',
    renderedSystemPrompt: 'system',
  })
  assert.equal(mat2.cursorId, `placement:${secondGroupPlacementId}`)

  // Committing with the stale pre-compression cursorId attaches directly to the redirected group (not a recovery branch)
  const commit = manager.onStepCommitted({
    sessionId: sid,
    turn: 1,
    step: 1,
    cursorId: 'placement:p_a4',
    provider: 'test',
    model: 'default',
    requestMessages: [],
    prefixHashes: [],
    toolNames: [],
    assistant: { id: 'm_cont', role: 'assistant', content: [{ type: 'text', text: 'continued reply' }], source: {} },
    toolResults: [],
    finishReason: 'stop',
    startedAt: 1,
    finishedAt: 2,
  })
  assert.ok(commit.nextCursorId?.startsWith('placement:'))
  const committedPid = commit.nextCursorId!.slice('placement:'.length)
  assert.equal(store.getGraph().placements[committedPid]?.parentId, secondGroupPlacementId)

  // Decompressing root group with dissolve:true produces placementRemap as well
  const decomp = store.applyOp({
    type: 'group.decompress',
    placementId: secondGroupPlacementId,
    dissolve: true,
  })
  assert.ok(decomp.meta?.placementRemap?.[secondGroupPlacementId])
  manager.recordPlacementRemap(sid, store, decomp.meta?.placementRemap)
  const afterDecompMat = manager.materialize({
    sessionId: sid,
    cursorId: 'placement:p_a4',
    provider: 'test',
    model: 'default',
    renderedSystemPrompt: 'system',
  })
  assert.equal(afterDecompMat.cursorId, `placement:${decomp.meta!.placementRemap![secondGroupPlacementId]}`)

  // Truly deleted / unremapped placement still throws the original conflict error
  assert.throws(
    () => manager.materialize({
      sessionId: sid,
      cursorId: 'placement:p_truly_deleted',
      provider: 'test',
      model: 'default',
      renderedSystemPrompt: 'system',
    }),
    /no longer exists/,
  )
})

test('defense B: fork compression returns no placementRemap so original branch cursor stays untouched', async (t) => {
  const { store } = fixture(t, 3)
  // Add a sibling branch off p_u1 so compressing [p_u1, p_a1] requires fork
  const altNode = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'alt', text: 'alt branch' }).createdId!
  store.applyOp({ type: 'placement.append', id: 'p_alt', nodeId: altNode, parentId: 'p_u1', moveCursor: false })
  const res = store.applyOp({
    type: 'group.compress',
    placementIds: ['p_u1', 'p_a1'],
    summaryTitle: 'Forked',
    summaryText: 'forked summary',
    crossBranchStrategy: 'branchAndCompress',
  })
  assert.equal(res.meta?.placementRemap, undefined)
  assert.ok(store.getGraph().placements['p_u1'])
  assert.ok(store.getGraph().placements['p_a1'])
})

test('defense B: P -> G1 -> G2 -> undo stops at live G1 (never overshoots to dead G2) and reconciles active tracker', async (t) => {
  const { manager, store, compact, append } = fixture(t, 4)
  manager.setCompactKeepRecentTurns(0)
  manager.prepareStep({
    sessionId: sid,
    turn: 1,
    step: 1,
    cursorId: 'placement:p_a4',
    renderedSystemPrompt: 'system',
    admittedMessages: [],
    newUserMessages: [],
  })

  await compact('manual')
  const g1Pid = compressedGroup(store).placement.id
  append('u5', 'user')
  append('a5', 'assistant')
  await compact('manual')
  const g2Pid = compressedGroup(store).placement.id
  assert.notEqual(g2Pid, g1Pid)

  // Undo second compression: G2 dies, G1 comes back to life, p_a4 remains dead
  assert.equal(store.undo(), true)
  manager.reconcileActiveCursorsAfterUndo(sid, store)
  assert.equal(store.getGraph().placements[g2Pid], undefined)
  assert.ok(store.getGraph().placements[g1Pid])

  // Old p_a4 stops at live G1; dead G2 reverses back to the tip-most restored predecessor (p_a5)
  assert.equal(
    manager.materialize({ sessionId: sid, cursorId: 'placement:p_a4', provider: 'test', model: 'default', renderedSystemPrompt: 'system' }).cursorId,
    `placement:${g1Pid}`,
  )
  assert.equal(
    manager.materialize({ sessionId: sid, cursorId: `placement:${g2Pid}`, provider: 'test', model: 'default', renderedSystemPrompt: 'system' }).cursorId,
    'placement:p_a5',
  )
  // Tracker without explicit cursorId also reconciles cleanly to live p_a5 (restored tip)
  const prep = manager.prepareStep({
    sessionId: sid,
    turn: 1,
    step: 2,
    renderedSystemPrompt: 'system',
    admittedMessages: [],
    newUserMessages: [],
  })
  assert.equal(prep.cursorId, 'placement:p_a5')

  // Redo second compression: G1 dies again, G2 comes back to life
  assert.equal(store.redo(), true)
  manager.reconcileActiveCursorsAfterUndo(sid, store)
  assert.equal(
    manager.materialize({ sessionId: sid, cursorId: 'placement:p_a4', provider: 'test', model: 'default', renderedSystemPrompt: 'system' }).cursorId,
    `placement:${g2Pid}`,
  )
})

test('defense B: reverse undo resolution picks true deepest chain tail D regardless of Map key overwrite order', async (t) => {
  const { manager, store } = fixture(t, 2)
  // Active chain after fixture(t, 2): p_system -> p_runtime -> p_u1 (A) -> p_a1 (B) -> p_u2 (C) -> p_a2 (D)
  // 1. Compress [C, D] -> G1, record remap, then undo
  const g1 = store.applyOp({
    type: 'group.compress',
    placementIds: ['p_u2', 'p_a2'],
    summaryTitle: 'G1',
    summaryText: 'g1',
  })
  manager.recordPlacementRemap(sid, store, g1.meta?.placementRemap)
  assert.equal(store.undo(), true)
  manager.reconcileActiveCursorsAfterUndo(sid, store)

  // 2. Compress [A, B, C, D] -> G2 (overwrites C, D keys and appends A, B), record remap, then undo G2
  const g2 = store.applyOp({
    type: 'group.compress',
    placementIds: ['p_u1', 'p_a1', 'p_u2', 'p_a2'],
    summaryTitle: 'G2',
    summaryText: 'g2',
  })
  const g2Pid = g2.createdId!
  manager.recordPlacementRemap(sid, store, g2.meta?.placementRemap)
  assert.equal(store.undo(), true)
  manager.reconcileActiveCursorsAfterUndo(sid, store)

  // Must resolve to true chain tail p_a2 (D), NOT p_a1 (B)
  assert.equal(
    manager.materialize({
      sessionId: sid,
      cursorId: `placement:${g2Pid}`,
      provider: 'test',
      model: 'default',
      renderedSystemPrompt: 'system',
    }).cursorId,
    'placement:p_a2',
  )
})
