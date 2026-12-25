import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  ContextWorkspaceStore,
  computeToolResultOverlayKey,
  resolveToolResultProjection,
} from '../src/index.ts'

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

test('non-destructive tool.rewriteResult projection preserves raw content, toolMeta, and replayState', () => {
  const dir = makeTempDir('ctx-proj-explicit-')
  try {
    const store = ContextWorkspaceStore.create(dir, { title: 'Projection Test' })
    const rawOutput = 'line 1\nline 2\n' + 'x'.repeat(2000)
    const nodeId = store.applyOp({
      type: 'node.create',
      kind: 'tool-pair',
      title: 'read big file',
      stepId: 'step_p1',
      replayState: { sig: 'sig_abc' },
      toolPair: {
        call: { callId: 'c1', name: 'read', arguments: '{"path":"big.ts"}' },
        result: { callId: 'c1', name: 'read', content: rawOutput },
      },
      toolMeta: {
        c1: {
          meta: { path: 'big.ts', totalLines: 200 },
          contentBlocks: [
            { type: 'text', text: rawOutput },
            { type: 'image', url: 'data:image/png;base64,AAA' },
          ],
        },
      },
    }).createdId!
    store.applyOp({ type: 'placement.append', nodeId })

    const beforeMat = store.materialize()
    const beforeToolMsg = beforeMat.messages.find((m) => m.role === 'tool')
    assert.ok(beforeToolMsg && beforeToolMsg.role === 'tool')
    assert.equal(beforeToolMsg.content, rawOutput)
    assert.equal(beforeToolMsg.contentBlocks?.length, 2)

    // Apply non-destructive projection
    store.applyOp({
      type: 'tool.rewriteResult',
      nodeId,
      callId: 'c1',
      projection: { text: '[archived read big.ts · 200 lines · callId c1]', rule: 'prune' },
      pruned: true,
    })

    // Raw content & toolMeta MUST remain untouched
    const body = store.getNodeBody(nodeId)
    assert.equal(body?.toolPair?.result.content, rawOutput)
    assert.equal(body?.toolPair?.result.projection?.text, '[archived read big.ts · 200 lines · callId c1]')
    assert.equal(body?.toolPair?.result.pruned, true)
    assert.deepEqual(store.getGraph().nodes[nodeId]?.toolMeta?.c1?.meta, { path: 'big.ts', totalLines: 200 })

    // Materialized model message receives projected text and smaller token count; replayState intact
    const afterMat = store.materialize()
    const afterAssistant = afterMat.messages.find((m) => m.role === 'assistant')
    const afterToolMsg = afterMat.messages.find((m) => m.role === 'tool')
    assert.ok(afterAssistant && afterAssistant.role === 'assistant')
    assert.deepEqual(afterAssistant.replayState, { sig: 'sig_abc' })
    assert.ok(afterToolMsg && afterToolMsg.role === 'tool')
    assert.equal(afterToolMsg.content, '[archived read big.ts · 200 lines · callId c1]')
    assert.equal(afterToolMsg.contentBlocks, undefined)
    assert.ok(afterMat.totalEstimatedTokens < beforeMat.totalEstimatedTokens)

    // Clearing projection restores raw output and rich contentBlocks
    store.applyOp({
      type: 'tool.rewriteResult',
      nodeId,
      callId: 'c1',
      projection: null,
      pruned: false,
    })
    const restoredMat = store.materialize()
    const restoredTool = restoredMat.messages.find((m) => m.role === 'tool')
    assert.ok(restoredTool && restoredTool.role === 'tool')
    assert.equal(restoredTool.content, rawOutput)
    assert.equal(restoredTool.contentBlocks?.length, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('automatic projection overlay enforces priority, isolates undo/revision, invalidates on raw edit, and copies to derived workspaces', () => {
  const dir = makeTempDir('ctx-proj-overlay-')
  const derivedDir = makeTempDir('ctx-proj-derived-')
  try {
    const store = ContextWorkspaceStore.create(dir, { title: 'Overlay Test' })
    const rawOutput = 'verbose bash stdout:\n' + 'ok\n'.repeat(600)
    const nodeId = store.applyOp({
      type: 'node.create',
      kind: 'tool-exchange',
      title: 'bash run',
      toolExchange: {
        assistantText: 'Running tests',
        calls: [{ callId: 'call_bash_1', name: 'bash', arguments: '{"cmd":"pnpm test"}' }],
        results: [{ callId: 'call_bash_1', name: 'bash', content: rawOutput }],
      },
    }).createdId!
    const p1 = store.applyOp({ type: 'placement.append', nodeId }).createdId!
    const revBefore = store.getGraph().revision

    // Upsert overlay -> does NOT bump graph revision or pollute undo stack
    const entry = store.upsertToolResultOverlay({
      callId: 'call_bash_1',
      rawContent: rawOutput,
      text: '[auto-archived bash · 600 lines · callId call_bash_1]',
      rule: 'l1-bash-large',
      policyVersion: 'v1',
    })
    assert.equal(entry.key, computeToolResultOverlayKey('call_bash_1', rawOutput))
    assert.equal(store.getGraph().revision, revBefore)
    assert.equal(store.canUndo(), true)

    let mat = store.materialize()
    let toolMsg = mat.messages.find((m) => m.role === 'tool')
    assert.ok(toolMsg && toolMsg.role === 'tool')
    assert.equal(toolMsg.content, '[auto-archived bash · 600 lines · callId call_bash_1]')

    // Explicit graph projection beats overlay
    store.applyOp({
      type: 'tool.rewriteResult',
      nodeId,
      callId: 'call_bash_1',
      projection: { text: '[explicit override]', rule: 'prune' },
      pruned: true,
    })
    mat = store.materialize()
    toolMsg = mat.messages.find((m) => m.role === 'tool')
    assert.equal(toolMsg?.content, '[explicit override]')

    // Undo explicit projection -> falls back to active overlay cleanly
    assert.equal(store.undo(), true)
    mat = store.materialize()
    toolMsg = mat.messages.find((m) => m.role === 'tool')
    assert.equal(toolMsg?.content, '[auto-archived bash · 600 lines · callId call_bash_1]')

    // Toggling overlay state='expanded' restores raw content without bumping revision or undo stack
    const revBeforeExpand = store.getGraph().revision
    const expanded = store.setToolResultOverlayStateForResult('call_bash_1', rawOutput, 'expanded')
    assert.equal(expanded?.state, 'expanded')
    assert.equal(store.getGraph().revision, revBeforeExpand)
    mat = store.materialize()
    toolMsg = mat.messages.find((m) => m.role === 'tool')
    assert.equal(toolMsg?.content, rawOutput)

    // Re-project and verify copyTo derived workspace preserves overlay
    store.setToolResultOverlayState(entry.key, 'projected')
    store.copyProjectionOverlayTo(derivedDir)
    const derivedStore = ContextWorkspaceStore.create(derivedDir, { title: 'Derived' })
    const copied = derivedStore.getToolResultOverlay('call_bash_1', rawOutput)
    assert.equal(copied?.text, '[auto-archived bash · 600 lines · callId call_bash_1]')
    assert.equal(copied?.state, 'projected')

    // Editing raw content invalidates the content-addressed overlay automatically
    const editedRaw = 'human edited output'
    store.applyOp({
      type: 'placement.editAction',
      placementId: p1,
      mode: 'save',
      toolExchange: {
        assistantText: 'Running tests',
        calls: [{ callId: 'call_bash_1', name: 'bash', arguments: '{"cmd":"pnpm test"}' }],
        results: [{ callId: 'call_bash_1', name: 'bash', content: editedRaw }],
      },
    })
    mat = store.materialize()
    toolMsg = mat.messages.find((m) => m.role === 'tool')
    assert.equal(toolMsg?.content, editedRaw)
    const resolvedEdited = resolveToolResultProjection(
      { callId: 'call_bash_1', content: editedRaw },
      store.getProjectionOverlay(),
    )
    assert.equal(resolvedEdited.source, 'raw')
  } finally {
    rmSync(dir, { recursive: true, force: true })
    rmSync(derivedDir, { recursive: true, force: true })
  }
})
