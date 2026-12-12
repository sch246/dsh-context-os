import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshContextManager } from '../src/manager.ts'

test('pinned inner fold survives larger compression in UI, summary request, and following model messages', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctxos-fold-e2e-'))
  const manager = new DshContextManager(dir)
  try {
    const sessionId = 'natural-fold'
    manager.prepareStep({ sessionId, turn: 1, step: 1, renderedSystemPrompt: 'system', newUserMessages: [] })
    const store = manager.getStore(sessionId)
    const append = (text: string, pinned = false) => {
      const nodeId = store.applyOp({ type: 'node.create', kind: 'assistant', title: text, text, pinned }).createdId!
      return store.applyOp({ type: 'placement.append', nodeId }).createdId!
    }
    const before = append('BEFORE', true)
    const first = append('PIN_INNER', true)
    const hidden = append('HIDDEN_INNER')
    const after = append('AFTER', true)
    store.applyOp({ type: 'range.fold', placementIds: [first, hidden], summaryTitle: 'Inner', summaryText: 'INNER_SUMMARY', foldId: 'inner' })
    store.applyOp({ type: 'node.setPinned', nodeId: store.getGraph().folds!.inner!.summaryNodeId, pinned: true })
    const initialPrompt = JSON.stringify(manager.buildSummarizeMessages(sessionId, { targetIds: [before, 'fold:inner', after] }))
    assert.ok(initialPrompt.includes('INNER_SUMMARY'))
    assert.ok(!initialPrompt.includes('HIDDEN_INNER'))
    store.applyOp({ type: 'range.fold', targetIds: [before, 'fold:inner', after], summaryTitle: 'Outer', summaryText: 'OUTER_SUMMARY', foldId: 'outer' })
    const view = manager.getWorkspaceViewState(sessionId)
    const outer = view.chain.find((node) => node.fold?.foldId === 'outer')!
    assert.deepEqual(outer.fold!.pinnedChildren.map((node) => node.title), ['BEFORE', 'Inner', 'AFTER'])
    assert.equal(outer.fold!.pinnedChildren[1]!.body?.text, 'INNER_SUMMARY')
    assert.equal(outer.fold!.pinnedChildren[1]!.fold!.pinnedChildren[0]!.body?.text, 'PIN_INNER')
    const prompt = JSON.stringify(manager.buildSummarizeMessages(sessionId, { targetIds: ['fold:outer'] }))
    assert.ok(prompt.includes('INNER_SUMMARY'))
    assert.equal(prompt.split('INNER_SUMMARY').length - 1, 1)
    assert.ok(prompt.indexOf('BEFORE') < prompt.indexOf('INNER_SUMMARY'))
    assert.ok(prompt.indexOf('INNER_SUMMARY') < prompt.indexOf('PIN_INNER'))
    const following = manager.prepareStep({ sessionId, turn: 2, step: 1, renderedSystemPrompt: 'system', newUserMessages: [] })
    const model = manager.materialize({ sessionId, turn: 2, step: 1, cursorId: following.cursorId, renderedSystemPrompt: 'system', provider: 'p', model: 'm' })
    const messages = JSON.stringify(model.messages)
    assert.equal(messages.split('INNER_SUMMARY').length - 1, 1)
    assert.ok(messages.includes('PIN_INNER'))
    assert.ok(!messages.includes('HIDDEN_INNER'))
  } finally {
    manager.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
