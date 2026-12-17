import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshContextManager } from '../src/manager.ts'

test('pinned inner compressed group survives larger compression in UI, summary request, and following model messages', () => {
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
    const dropped = append('HIDDEN_OUTER')
    const after = append('AFTER', true)
    const innerId = store.applyOp({
      type: 'group.compress', placementIds: [first, hidden], summaryTitle: 'Inner', summaryText: 'INNER_SUMMARY',
    }).createdId!
    const nodeId = store.getGraph().placements[innerId]!.nodeId
    assert.equal(store.getGraph().nodes[nodeId]!.pinned, true)
    const placementIds = [before, innerId, dropped, after]
    assert.deepEqual(manager.previewCompression(sessionId, { placementIds }).warnings, [])
    store.applyOp({ type: 'node.setPinned', nodeId, pinned: false })
    const risk = manager.previewCompression(sessionId, { placementIds })
    assert.equal(risk.frozenCount, 2)
    assert.match(risk.warnings.join(' '), /钉住/)
    store.applyOp({ type: 'node.setPinned', nodeId, pinned: true })
    const initialPrompt = JSON.stringify(manager.buildSummarizeMessages(sessionId, { placementIds }))
    assert.match(initialPrompt, /INNER_SUMMARY/)
    assert.doesNotMatch(initialPrompt, /HIDDEN_INNER/)
    const outerId = store.applyOp({
      type: 'group.compress', placementIds, summaryTitle: 'Outer', summaryText: 'OUTER_SUMMARY',
    }).createdId!
    const view = manager.getWorkspaceViewState(sessionId)
    const outer = view.chain.find((node) => node.placementId === outerId)!
    assert.deepEqual(outer.children?.filter((node) => node.pinned).map((node) => node.title), ['BEFORE', 'Inner', 'AFTER'])
    assert.equal(outer.compression?.frozenSlotIds.length, 1)
    const inner = outer.children?.find((node) => node.title === 'Inner')
    assert.equal(inner?.children?.find((node) => node.slotId === inner.compression?.summarySlotId)?.body?.text, 'INNER_SUMMARY')
    assert.equal(inner?.children?.find((node) => node.pinned)?.body?.text, 'PIN_INNER')
    const prompt = JSON.stringify(manager.buildSummarizeMessages(sessionId, { placementIds: [outerId] }))
    assert.equal(prompt.split('INNER_SUMMARY').length - 1, 1)
    assert.match(prompt, /BEFORE.*INNER_SUMMARY.*PIN_INNER.*AFTER/)
    assert.doesNotMatch(prompt, /HIDDEN_INNER|HIDDEN_OUTER/)
    const following = manager.prepareStep({ sessionId, turn: 2, step: 1, renderedSystemPrompt: 'system', newUserMessages: [] })
    const model = manager.materialize({ sessionId, turn: 2, step: 1, cursorId: following.cursorId, renderedSystemPrompt: 'system', provider: 'p', model: 'm' })
    const messages = JSON.stringify(model.messages)
    assert.equal(messages.split('INNER_SUMMARY').length - 1, 1)
    assert.ok(messages.includes('PIN_INNER'))
    assert.doesNotMatch(messages, /HIDDEN_INNER|HIDDEN_OUTER/)
  } finally {
    manager.close()
    rmSync(dir, { recursive: true, force: true })
  }
})
