import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { ContextWorkspaceStore } from '../../context-store/src/store.ts'
import { createEditBudgetFacts, EditBudgetExceededError, estimateEditBudget, isNestedTruncation } from '../src/edit-budget.ts'

const selection = { provider: 'current', model: 'smaller' }
const effectiveMessages = (tokens: number) => ({
  messages: [{ role: 'user' as const, content: 'example', nodeId: 'n1' }],
  messageEstimatedTokens: [tokens],
})

describe('nested edit budget', () => {
  it('uses the selected adapter defaults after replacing an old adapter-default output cap', () => {
    const facts = createEditBudgetFacts(selection, { context: { contextWindow: 100 }, defaultMaxTokens: 20 }, {
      config: { maxTokens: 9_000 }, adapterDefaults: { maxTokens: true },
    })
    assert.equal(facts.completionTokens, 20)
    assert.deepEqual(estimateEditBudget(effectiveMessages(10), effectiveMessages(80), facts), {
      beforeTokens: 10,
      afterTokens: 80,
      deltaTokens: 70,
      status: 'within-limit',
      selection,
      completionTokens: 20,
      contextWindow: 100,
      inputLimit: 80,
    })
    assert.equal(estimateEditBudget(effectiveMessages(10), effectiveMessages(81), facts).status, 'exceeded')
  })

  it('preserves explicit output reservations and charges known tools when computing the input budget', () => {
    const info = { context: { contextWindow: 100 }, defaultMaxTokens: 20 }
    const facts = createEditBudgetFacts(selection, info, {
      config: { maxTokens: 31 }, tools: [{ name: 'look-up', description: 'Fetch an item' }],
    })
    assert.equal(facts.completionTokens, 31)
    assert.ok(facts.toolTokens > 0)
    const estimate = estimateEditBudget(effectiveMessages(60), effectiveMessages(69), facts)
    assert.equal(estimate.status, 'exceeded')
    assert.equal(estimate.deltaTokens, 9)
    assert.equal(createEditBudgetFacts(selection, info, undefined, 30).completionTokens, 30)
  })

  it('reports unknown budgets separately from estimates of affected content', () => {
    const before = effectiveMessages(100)
    const after = effectiveMessages(10)
    assert.deepEqual(estimateEditBudget(before, after), {
      beforeTokens: 100, afterTokens: 10, deltaTokens: -90, status: 'unknown', reason: 'model-unavailable',
    })
    assert.deepEqual(estimateEditBudget(before, after, createEditBudgetFacts(selection, {}, undefined)), {
      beforeTokens: 100, afterTokens: 10, deltaTokens: -90, status: 'unknown', reason: 'context-window-unavailable', selection,
    })
  })

  it('only guards nested cuts, including subgroup drafts', () => {
    const path = [{ index: 2, expectedNodeId: 'cut' }]
    assert.equal(isNestedTruncation({ type: 'placement.editAction', placementId: 'p', mode: 'branch', path }), true)
    assert.equal(isNestedTruncation({ type: 'placement.editAction', placementId: 'p', mode: 'replaceSubtree' }), false)
    assert.equal(isNestedTruncation({ type: 'placement.editAction', placementId: 'p', mode: 'cloneBranch', path }), false)
    assert.equal(isNestedTruncation({
      type: 'group.commitDraft', ownerPlacementId: 'p', mode: 'replaceSubtree', path, draft: { kind: 'container', title: 'draft' },
    }), true)
  })

  it('blocks an oversized restored prefix without changing the revision, path, or request', () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-edit-budget-'))
    const store = ContextWorkspaceStore.create(dir)
    try {
      const append = (title: string, text: string, pinned: boolean) => {
        const nodeId = store.applyOp({ type: 'node.create', kind: 'context', title, text, pinned }).createdId!
        const placementId = store.applyOp({ type: 'placement.append', nodeId }).createdId!
        return { nodeId, placementId }
      }
      const prefix = append('large restored original', 'before '.repeat(500), false)
      const cut = append('cut', 'cut', true)
      const tail = append('large discarded original', 'discarded '.repeat(2_000), false)
      const owner = store.applyOp({
        type: 'group.compress', placementIds: [prefix.placementId, cut.placementId, tail.placementId],
        summaryTitle: 'brief', summaryText: 'brief',
      }).createdId!
      const before = store.getGraph()
      const originalMessages = store.materialize().messages
      const op = {
        type: 'placement.editAction', placementId: owner, mode: 'branch', text: 'edited',
        path: [{ index: 2, expectedNodeId: cut.nodeId }],
      } as const
      let measuredAfter = 0
      assert.throws(() => store.applyOp(op, {
        expectedRevision: before.revision,
        inspectCandidate: ({ materializeBefore, materializeAfter }) => {
          const budget = estimateEditBudget(materializeBefore(), materializeAfter(), createEditBudgetFacts(selection, {
            context: { contextWindow: 100 }, defaultMaxTokens: 20,
          }, undefined))
          measuredAfter = budget.afterTokens
          if (budget.status === 'exceeded') throw new EditBudgetExceededError(budget)
        },
      }), EditBudgetExceededError)
      assert.ok(measuredAfter > 80)
      assert.deepEqual(store.getGraph(), before)
      assert.deepEqual(store.materialize().messages, originalMessages)

      // The limit accommodates the restored prefix but would not fit the discarded tail.
      const roomy = createEditBudgetFacts(selection, { context: { contextWindow: 2_000 }, defaultMaxTokens: 20 }, undefined)
      store.applyOp(op, {
        expectedRevision: before.revision,
        inspectCandidate: ({ materializeBefore, materializeAfter }) => {
          assert.equal(estimateEditBudget(materializeBefore(), materializeAfter(), roomy).status, 'within-limit')
        },
      })
      assert.deepEqual(store.materialize().messages.map((message) => message.content), ['before '.repeat(500), 'edited'])
    } finally {
      store.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
