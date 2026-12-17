import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply, Config, DshContextManager } from '../src/index.ts'

test('deleting a whole suffix opens the adjacent branch tip and persists it across reload', t => {
  assert.equal(Config({}).deleteSkipsPinned.get(), false)
  assert.equal(Config({ deleteSkipsPinned: true }).deleteSkipsPinned.get(), true)
  const rootDir = mkdtempSync(join(tmpdir(), 'context-tail-'))
  const manager = new DshContextManager(rootDir)
  t.after(() => { manager.close(); rmSync(rootDir, { recursive: true, force: true }) })
  const sid = 'tail'
  const store = manager.getStore(sid)
  const append = (title: string, parentId?: string) => {
    const nodeId = store.applyOp({ type: 'node.create', kind: 'assistant', title, text: title, pinned: true }).createdId!
    return store.applyOp({ type: 'placement.append', nodeId, ...(parentId ? { parentId } : {}) }).createdId!
  }
  const fork = append('common')
  const a = append('A')
  const aTip = append('A2')
  const b = append('B', fork)
  const c = append('C', fork)
  let skip = true
  manager.setDeleteSkipsPinned({ get: () => skip })
  assert.deepEqual(manager.planRemoveRange(sid, [c]).skippedPinnedPlacementIds, [c])
  skip = false
  assert.deepEqual(manager.planRemoveRange(sid, [c]).removablePlacementIds, [c])
  const order = store.listSiblings(b).siblings.map(p => p.id)
  const middle = order[1]!
  const remaining = [order[2]!, order[0]!]
  const tipOf = (id: string) => id === a ? aTip : id
  store.applyOp({ type: 'cursor.set', cursor: { kind: 'placement', placementId: tipOf(middle) } })
  for (const [id, next] of [[middle, remaining[0]!], [remaining[0]!, remaining[1]!]] as const) {
    store.applyOp({ type: 'placement.removeRange', placementIds: id === a ? [a, aTip] : [id], respectPinned: false })
    store.reload()
    const view = manager.getWorkspaceViewState(sid, undefined, 'chat')
    assert.equal(view.deleteSkipsPinned, false)
    assert.deepEqual(view.activeCursor, { kind: 'placement', placementId: tipOf(next) })
    assert.equal(view.continuations, undefined)
    assert.equal(store.getGraph().placements[id], undefined)
    assert.equal(view.chain.at(-1)?.placementId, tipOf(next))
  }
  assert.equal(store.getGraph().placements[remaining[1]!]!.parentId, fork)
})

test('default pin rules apply to newly created messages without changing existing pins', (t) => {
  assert.deepEqual(Config({}).defaultPinRules.get(), [{ kind: 'system' }, { kind: 'user' }, { kind: 'compression-group' }])
  const original = [{ kind: 'system' }, { kind: 'user' }] as const
  assert.deepEqual(Config({ defaultPinRules: original }).defaultPinRules.get(), original)
  assert.deepEqual(Config({ defaultPinRules: [{ kind: 'compression-group' }] }).defaultPinRules.get(), [{ kind: 'compression-group' }])
  assert.deepEqual(Config({ defaultPinRules: [] }).defaultPinRules.get(), [])
  assert.throws(() => Reflect.apply(Config, undefined, [{ defaultPinRules: [{ kind: 'fold' }] }]))
  assert.throws(() => Reflect.apply(Config, undefined, [{ defaultPinRules: [{ kind: 'user', condition: 'x' }] }]))
  const rootDir = mkdtempSync(join(tmpdir(), 'context-default-pins-'))
  let manager: DshContextManager | undefined
  t.after(() => {
    manager?.close()
    rmSync(rootDir, { recursive: true, force: true })
  })
  apply({
    provide: (_name, provider) => {
      assert.ok(provider instanceof DshContextManager)
      manager = provider
    },
    effect: () => {},
    tools: { register: () => () => {} },
  }, Config({ rootDir, defaultPinRules: [{ kind: 'assistant' }, { kind: 'tool-pair' }, { kind: 'reasoning' }, { kind: 'context' }] }))
  assert.ok(manager)
  const sid = 'configured-pins'
  const prepare = (turn: number) => manager!.prepareStep({
    sessionId: sid, turn, step: 1, renderedSystemPrompt: 'System',
    newUserMessages: [{
      id: `u${turn}`, role: 'user', source: { kind: 'user' },
      content: [{ type: 'text', text: `User ${turn}` }],
    }, {
      id: `ctx${turn}`, role: 'developer', source: { kind: 'runtime-context' },
      content: [{ type: 'text', text: `Runtime ${turn}` }],
    }],
  })
  prepare(1)
  const mat = manager.materialize({
    sessionId: sid, turn: 1, step: 1, renderedSystemPrompt: 'System', provider: 'test', model: 'test',
  })
  manager.onStepCommitted({
    sessionId: sid, turn: 1, step: 1, cursorId: mat.cursorId,
    provider: 'test', model: 'test', requestMessages: mat.messages,
    prefixHashes: mat.prefixHashes, toolNames: ['bash'],
    assistant: {
      id: 'a1', role: 'assistant', source: { kind: 'model' },
      content: [
        { type: 'reasoning', text: 'Assistant reasoning' },
        { type: 'text', text: 'Assistant reply' },
        { type: 'tool-call', id: 'call1', name: 'bash', arguments: '{}' },
      ],
    },
    toolResults: [{
      id: 'tr1', role: 'tool', toolCallId: 'call1', source: { kind: 'tool' },
      content: [{ type: 'text', text: 'Tool result' }],
    }],
    finishReason: 'tool-calls', startedAt: 1, finishedAt: 2,
  })
  const store = manager.getStore(sid)
  const initial = Object.values(store.getGraph().nodes)
  for (const kind of ['system', 'user', 'context', 'reasoning', 'assistant', 'tool-pair']) {
    const node = initial.find((node) => node.kind === kind)
    assert.ok(node, `expected ${kind} node`)
    assert.equal(Boolean(node.pinned), kind !== 'system' && kind !== 'user', kind)
  }
  const assistantId = initial.find((node) => node.kind === 'assistant')!.id
  store.applyOp({ type: 'node.setPinned', nodeId: assistantId, pinned: false })
  manager.setDefaultPinRules([{ kind: 'system' }, { kind: 'user' }])
  prepare(2)
  assert.equal(Boolean(store.getNodeMeta(assistantId)?.pinned), false)
  const users = Object.values(store.getGraph().nodes).filter((node) => node.kind === 'user')
  assert.equal(users.length, 2)
  assert.equal(Boolean(users.find((node) => node.origin?.messageId === 'u1')?.pinned), false)
  assert.equal(Boolean(users.find((node) => node.origin?.messageId === 'u2')?.pinned), true)
  assert.equal(Boolean(store.getNodeMeta(initial.find((node) => node.kind === 'system')!.id)?.pinned), false)
  manager.setDefaultPinRules([])
  prepare(3)
  const last = Object.values(store.getGraph().nodes).find((node) => node.origin?.messageId === 'u3')
  assert.ok(last)
  assert.equal(Boolean(last.pinned), false)

  let liveRules: readonly { kind: 'user' }[] = []
  manager.setDefaultPinRules({ get: () => liveRules })
  liveRules = [{ kind: 'user' }]
  prepare(4)
  assert.equal(Boolean(store.getNodeMeta(last.id)?.pinned), false)
  assert.equal(Object.values(store.getGraph().nodes).find(node => node.origin?.messageId === 'u4')?.pinned, true)

  manager.setDefaultPinRules([{ kind: 'user' }, { kind: 'context' }, { kind: 'reasoning' }, { kind: 'assistant' }, { kind: 'tool-pair' }])
  manager.prepareStep({
    sessionId: 'imported-pins', turn: 1, step: 1, renderedSystemPrompt: 'System', newUserMessages: [],
    seedMessages: [
      { id: 'seed-u', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Imported user' }] },
      { id: 'seed-c', role: 'developer', source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'Imported context' }] },
      { id: 'seed-a', role: 'assistant', source: { kind: 'model' }, content: [
        { type: 'reasoning', text: 'Imported reasoning' },
        { type: 'text', text: 'Imported answer' },
        { type: 'tool-call', id: 'seed-call', name: 'bash', arguments: '{}' },
      ] },
      { id: 'seed-r', role: 'tool', toolCallId: 'seed-call', source: { kind: 'tool' }, content: [{ type: 'text', text: 'Imported result' }] },
    ],
  })
  const imported = Object.values(manager.getStore('imported-pins').getGraph().nodes)
  for (const kind of ['user', 'context', 'reasoning', 'assistant', 'tool-pair']) {
    const node = imported.find((node) => node.kind === kind)
    assert.ok(node, `expected imported ${kind} node`)
    assert.equal(node.pinned, true, `imported ${kind}`)
  }

  const importedStore = manager.getStore('imported-pins')
  const importedUser = imported.find(n => n.kind === 'user')!
  const importedContext = imported.find(n => n.kind === 'context')!
  importedStore.applyOp({ type: 'node.setPinned', nodeId: importedUser.id, pinned: false })
  manager.setDefaultPinRules([{ kind: 'user' }])
  manager.prepareStep({
    sessionId: 'imported-pins', turn: 2, step: 1, renderedSystemPrompt: 'System', newUserMessages: [],
  })
  assert.equal(importedStore.getNodeMeta(importedUser.id)?.pinned, false)
  assert.equal(importedStore.getNodeMeta(importedContext.id)?.pinned, true)

  const defaultSid = 'default-pins'
  const defaults = new DshContextManager(join(rootDir, 'defaults'))
  t.after(() => defaults.close())
  defaults.prepareStep({
    sessionId: defaultSid, turn: 1, step: 1, renderedSystemPrompt: 'System',
    newUserMessages: [{ id: 'u', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'User' }] }],
  })
  const defaultNodes = Object.values(defaults.getStore(defaultSid).getGraph().nodes)
  assert.deepEqual(defaultNodes.filter((node) => node.pinned).map((node) => node.kind).sort(), ['system', 'user'])
})
