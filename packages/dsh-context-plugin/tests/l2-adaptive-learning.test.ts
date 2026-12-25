import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DshContextManager,
  createContextTools,
  evaluateAndFlushL2Batch,
  type DshMessage,
} from '../src/index.ts'
import { mountHttpRoutes } from './fixtures/plugin-harness.ts'

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

function commitToolStep(
  manager: DshContextManager,
  sessionId: string,
  turn: number,
  step: number,
  calls: Array<{ callId: string; name: string; args: Record<string, unknown>; result: string; isError?: boolean }>,
): void {
  const prepared = manager.prepareStep({
    sessionId,
    turn,
    step,
    renderedSystemPrompt: 'Sys',
    provider: 'deepseek',
    model: 'deepseek-chat',
    newUserMessages: step === 1 && turn === 1
      ? [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'start' }], source: { kind: 'user' } }]
      : [],
  })
  manager.onStepCommitted({
    sessionId,
    turn,
    step,
    provider: 'deepseek',
    model: 'deepseek-chat',
    cursorId: prepared.cursorId,
    requestMessages: [],
    assistant: {
      id: `asst-${turn}-${step}`,
      role: 'assistant',
      source: { kind: 'assistant' },
      content: calls.map((c) => ({
        type: 'tool-call',
        id: c.callId,
        name: c.name,
        arguments: JSON.stringify(c.args),
      })),
    },
    toolResults: calls.map<DshMessage>((c) => ({
      id: `tool-${c.callId}`,
      role: 'tool',
      toolCallId: c.callId,
      isError: c.isError ?? false,
      source: { kind: 'tool', name: c.name },
      content: [{ type: 'text', text: c.result }],
    })),
  })
}

test('L2 superseded-read & superseded-cmd respect coverage, never supersede via edit, and enforce suffix payback batching', () => {
  const dir = makeTempDir('ctx-l2-batch-')
  try {
    const manager = new DshContextManager(dir)
    const sessionId = 'sess-l2-batch'
    // Lower L1 minTokens way up so L1 doesn't swallow our medium reads, letting L2 test cleanly
    manager.updateCompressionRules({
      l1: { minTokens: 20_000 },
      l2: {
        enabled: true,
        supersededRead: true,
        supersededCmd: true,
        minCandidateTokens: 120,
        suffixBatchMinSaveTokens: 200,
        suffixPaybackSteps: 3,
        cacheWriteMultiplier: 1.25,
      },
      actor: 'test',
      reason: 'configure deterministic L2 batch test',
    })

    const bodyRead1 = Array.from({ length: 45 }, (_, i) => `${i + 1}: export const alphaLine${i + 1} = "hello world ${i + 1}";`).join('\n')
    const bodyRead2 = Array.from({ length: 60 }, (_, i) => `${i + 1}: export const updatedLine${i + 1} = "hello updated ${i + 1}";`).join('\n')
    const bodyCmd1 = Array.from({ length: 45 }, (_, i) => `PASS test_suite_case_${i + 1} (12ms)`).join('\n')
    const bodyCmd2 = Array.from({ length: 45 }, (_, i) => `PASS test_suite_case_${i + 1} (11ms)`).join('\n')

    // Step 1: read lines 1-45 of foo.ts
    commitToolStep(manager, sessionId, 1, 1, [
      { callId: 'c_read_old', name: 'read', args: { path: 'src/foo.ts', start_line: 1, end_line: 45 }, result: bodyRead1 },
    ])
    // Step 2: edit foo.ts — MUST NOT supersede c_read_old!
    commitToolStep(manager, sessionId, 1, 2, [
      { callId: 'c_edit', name: 'edit', args: { path: 'src/foo.ts', old_string: 'alphaLine1', new_string: 'betaLine1' }, result: 'ok' },
    ])
    const afterEdit = manager.runL2BatchPass(sessionId, { forceFlush: true })
    assert.equal(afterEdit.candidates.length, 0, 'edit must NEVER supersede read')

    // Step 3: narrower read (lines 10-20) — MUST NOT supersede wider read (1-45)
    commitToolStep(manager, sessionId, 1, 3, [
      { callId: 'c_read_narrow', name: 'read', args: { path: 'src/foo.ts', start_line: 10, end_line: 20 }, result: 'narrow slice' },
    ])
    const afterNarrow = manager.runL2BatchPass(sessionId, { forceFlush: true })
    assert.equal(afterNarrow.candidates.length, 0, 'narrower read must not supersede wider read')

    // Step 4: full-file read of foo.ts + repeated shell command
    commitToolStep(manager, sessionId, 1, 4, [
      { callId: 'c_cmd_old', name: 'bash', args: { command: 'pnpm test', cwd: '/app' }, result: bodyCmd1 },
    ])
    commitToolStep(manager, sessionId, 1, 5, [
      { callId: 'c_read_full', name: 'read', args: { path: 'src/foo.ts' }, result: bodyRead2 },
      { callId: 'c_cmd_new', name: 'bash', args: { command: 'pnpm   test', cwd: '/app' }, result: bodyCmd2 },
    ])

    // Both c_read_old and c_cmd_old should have been flushed by payback-batch!
    const store = manager.getStore(sessionId)
    const oldReadOv = store.getToolResultOverlay('c_read_old', bodyRead1)
    const oldCmdOv = store.getToolResultOverlay('c_cmd_old', bodyCmd1)
    assert.equal(oldReadOv?.rule, 'l2:superseded-read')
    assert.equal(oldReadOv?.state, 'projected')
    assert.equal(oldCmdOv?.rule, 'l2:superseded-cmd')
    assert.equal(oldCmdOv?.state, 'projected')

    // Newest reads & cmds stay completely raw
    assert.equal(store.getToolResultOverlay('c_read_full', bodyRead2), undefined)
    assert.equal(store.getToolResultOverlay('c_cmd_new', bodyCmd2), undefined)

    // Audit report captures batch_flush completeness metrics!
    const audit = manager.getCompressionAuditReport(24)
    assert.ok(audit.batchCompleteness.totalFlushes >= 1)
    assert.ok(audit.batchCompleteness.totalFlushedItems >= 2)
    assert.ok((audit.batchCompleteness.ruleBreakdown['l2:superseded-read'] ?? 0) >= 1)
    assert.ok((audit.batchCompleteness.ruleBreakdown['l2:superseded-cmd'] ?? 0) >= 1)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('L2 never touches shared history before last fork point and respects suffix holdback until piggyback', () => {
  const dir = makeTempDir('ctx-l2-fork-')
  try {
    const manager = new DshContextManager(dir)
    const sessionId = 'sess-l2-fork'
    manager.updateCompressionRules({
      l1: { minTokens: 20_000 },
      l2: {
        enabled: true,
        supersededRead: true,
        minCandidateTokens: 100,
        // Huge payback threshold so normal step holds back, then piggyback flushes
        suffixBatchMinSaveTokens: 99_999,
      },
    })

    const sharedBody = Array.from({ length: 40 }, (_, i) => `shared line ${i}: value = ${i * 10}`).join('\n')
    const branchBody = Array.from({ length: 40 }, (_, i) => `branch line ${i}: value = ${i * 20}`).join('\n')

    commitToolStep(manager, sessionId, 1, 1, [
      { callId: 'c_shared', name: 'read', args: { path: 'shared.ts' }, result: sharedBody },
    ])

    const store = manager.getStore(sessionId)
    const activeCursor = store.getGraph().activeCursor
    assert.equal(activeCursor.kind, 'placement')
    const forkPointId = activeCursor.placementId

    // Create a sibling branch at forkPointId so c_shared is now shared history
    store.applyOps([
      { type: 'node.create', id: 'n_alt', kind: 'note', title: 'Alt branch', text: 'alternative path' },
      { type: 'placement.branch', fromPlacementId: forkPointId, nodeId: 'n_alt', moveCursor: false },
    ])

    // Now on the main branch after the fork:
    commitToolStep(manager, sessionId, 2, 1, [
      { callId: 'c_branch_1', name: 'read', args: { path: 'branch.ts' }, result: branchBody },
    ])
    commitToolStep(manager, sessionId, 2, 2, [
      { callId: 'c_shared_new', name: 'read', args: { path: 'shared.ts' }, result: `${sharedBody}\nextra` },
      { callId: 'c_branch_2', name: 'read', args: { path: 'branch.ts' }, result: `${branchBody}\nextra` },
    ])

    // Should be held back (not flushed yet due to high suffixBatchMinSaveTokens)
    const held = evaluateAndFlushL2Batch({
      store,
      sessionId,
      rules: manager.getCompressionRules(),
    })
    assert.equal(held.flushed, false)
    assert.equal(held.candidates.length, 1, 'only c_branch_1 should be eligible; c_shared is before fork!')
    assert.equal(held.candidates[0]?.callId, 'c_branch_1')

    // Piggyback flush triggers cleanly and still leaves c_shared untouched
    const flushed = manager.runL2BatchPass(sessionId, { naturalInvalidation: true })
    assert.equal(flushed.flushed, true)
    assert.equal(flushed.trigger, 'piggyback')
    assert.equal(flushed.flushedCount, 1)
    assert.equal(store.getToolResultOverlay('c_shared', sharedBody), undefined)
    assert.equal(store.getToolResultOverlay('c_branch_1', branchBody)?.rule, 'l2:superseded-read')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Regret telemetry captures human_expand, silent_miss, frozen_readback, reflection_audit & unified rules update/revert', async () => {
  const dir = makeTempDir('ctx-l2-regret-')
  try {
    const manager = new DshContextManager(dir)
    const sessionId = 'sess-regret'
    const tools = createContextTools(manager)
    const byName = new Map(tools.map((t) => [t.name, t]))

    // 1) Update unified rules via tool (Gaben principle: add custom rule + adjust L1 threshold)
    const rulesTool = byName.get('context_compression_rules')!
    const auditTool = byName.get('context_compression_audit')!
    const readFrozenTool = byName.get('context_read_frozen')!

    const updateRes = await rulesTool.execute({
      action: 'update',
      l1: { minTokens: 120 },
      upsertCustomRules: [
        {
          id: 'shrink-big-search',
          enabled: true,
          toolPattern: 'grep,glob',
          side: 'result',
          minTokens: 80,
          minAgeSteps: 1,
          note: 'nightly reflection added rule for noisy search',
        },
      ],
      actor: 'nightly-reflection',
      reason: 'test adaptive tuning',
    })
    assert.match(updateRes.text, /Updated compression rules to v2/)
    assert.equal(manager.getCompressionRules().l1.minTokens, 120)
    assert.equal(manager.getCompressionRules().l2.customRules.length, 1)

    // 2) Trigger L1 ingress archive on a read call
    const bigContent = Array.from({ length: 60 }, (_, i) => `line ${i + 1}: const tokenPayload = "abcdefg_${i + 1}";`).join('\n')
    commitToolStep(manager, sessionId, 1, 1, [
      { callId: 'c_l1_read', name: 'read', args: { path: 'src/big.ts' }, result: bigContent },
    ])
    const store = manager.getStore(sessionId)
    const l1Ov = store.getToolResultOverlay('c_l1_read', bigContent)
    assert.equal(l1Ov?.state, 'projected')

    // 3) Trigger silent_miss (x2) by re-running the EXACT same read WITHOUT calling context_read_frozen first
    commitToolStep(manager, sessionId, 1, 2, [
      { callId: 'c_l1_repeat_1', name: 'read', args: { path: 'src/big.ts' }, result: bigContent },
    ])
    commitToolStep(manager, sessionId, 1, 3, [
      { callId: 'c_l1_repeat_2', name: 'read', args: { path: 'src/big.ts' }, result: bigContent },
    ])

    // 4) Trigger frozen_readback by calling context_read_frozen
    await readFrozenTool.execute(
      { callId: 'c_l1_read', query: 'tokenPayload' },
      { agent: { session: { id: sessionId } } },
    )

    // 5) Trigger human_expand via manager.setToolResultProjectionState
    const graph = store.getGraph()
    const toolNodeId = Object.keys(graph.nodes).find((id) => {
      const b = store.getNodeBody(id)
      return b?.toolPair?.call.callId === 'c_l1_read' || b?.toolExchange?.calls.some((c) => c.callId === 'c_l1_read')
    })
    assert.ok(toolNodeId)
    const exp = manager.setToolResultProjectionState({
      sessionId,
      nodeId: toolNodeId,
      callId: 'c_l1_read',
      side: 'result',
      action: 'expand',
    })
    assert.equal(exp.changed, true)

    // 6) Call context_compression_audit with checkpoint note
    const auditRes = await auditTool.execute({
      windowHours: 24,
      recordCheckpointNote: 'Checked 24h regret digest; relaxing read threshold',
      actor: 'nightly-reflection',
    })
    const report = auditRes.data as ReturnType<DshContextManager['getCompressionAuditReport']>
    assert.equal(report.counts.humanExpand, 1)
    assert.equal(report.counts.silentMiss, 2)
    assert.equal(report.counts.frozenReadback, 1)
    assert.equal(report.counts.reflectionAudit, 1)
    assert.ok(report.byRule.length >= 1)
    assert.ok(report.suggestions.length >= 1)

    // 7) Revert rules back to v1 and verify HTTP endpoints too
    const revertRes = await rulesTool.execute({
      action: 'revert',
      revertVersion: 1,
      actor: 'nightly-reflection',
      reason: 'rollback after regret spike',
    })
    assert.match(revertRes.text, /Reverted compression rules to v1 \(now v3\)/)
    assert.equal(manager.getCompressionRules().l1.minTokens, 1000)
    assert.equal(manager.getCompressionRules().l2.customRules.length, 0)

    // Verify HTTP routes expose rules & audit cleanly
    const { routes, dispose } = mountHttpRoutes(manager)
    try {
      const rulesRoute = routes.get('/api/context-os.compression-rules')
      assert.ok(rulesRoute)
      const getRulesRes = await rulesRoute.fetch(new Request('http://localhost/api/context-os.compression-rules'))
      assert.equal(getRulesRes.status, 200)
      const rulesJson = (await getRulesRes.json()) as { ok: boolean; rules: { version: number } }
      assert.equal(rulesJson.ok, true)
      assert.equal(rulesJson.rules.version, 3)

      const auditRoute = routes.get('/api/context-os.compression-audit')
      assert.ok(auditRoute)
      const getAuditRes = await auditRoute.fetch(new Request('http://localhost/api/context-os.compression-audit?windowHours=24'))
      assert.equal(getAuditRes.status, 200)
      const auditJson = (await getAuditRes.json()) as { ok: boolean; audit: { counts: { humanExpand: number } } }
      assert.equal(auditJson.ok, true)
      assert.equal(auditJson.audit.counts.humanExpand, 1)
    } finally {
      dispose()
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
