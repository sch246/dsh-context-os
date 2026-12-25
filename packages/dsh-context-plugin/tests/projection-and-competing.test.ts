import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  DshContextManager,
  apply,
  createContextTools,
  detectCompetingCompressors,
  detectExternalArchiveMarker,
  registerContextHttpRoutes,
} from '../src/index.ts'

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix))
}

test('detectCompetingCompressors & apply() refuse competing compressors by default while honoring override and legacy alias', () => {
  const detected = detectCompetingCompressors([
    { name: '@tranquillitatis/dsh-live-compact' },
    { id: 'penro-loop' },
    { name: 'dsh-lcm', disabled: true },
    { name: 'dsh-compaction-weave' },
    { name: 'unrelated-plugin' },
  ])
  assert.deepEqual(detected, [
    '@tranquillitatis/dsh-live-compact',
    'penro-loop',
    'dsh-compaction-weave',
  ])

  const makeMockCtx = (entries: Array<{ id?: string; name?: string; disabled?: boolean }>) => {
    let provided = false
    const warnings: string[] = []
    const ctx = {
      provide(name: string) {
        if (name === 'contextProvider') provided = true
      },
      effect() {},
      tools: { register: () => () => {} },
      loader: { entries: () => entries },
      logger: {
        info() {},
        warn(msg: string) { warnings.push(msg) },
        error() {},
      },
    }
    return { ctx, wasProvided: () => provided, warnings }
  }

  // Default refuses dsh-live-compact
  const blocked = makeMockCtx([{ name: 'dsh-live-compact' }])
  apply(blocked.ctx, { rootDir: makeTempDir('ctx-conflict-1-') })
  assert.equal(blocked.wasProvided(), false)
  assert.ok(blocked.warnings.some((w) => w.includes('dsh-live-compact')))

  // Explicit refuseWithCompetingCompressors=false allows activation
  const overrideDir = makeTempDir('ctx-conflict-2-')
  try {
    const allowed = makeMockCtx([{ name: 'dsh-live-compact' }])
    apply(allowed.ctx, { rootDir: overrideDir, refuseWithCompetingCompressors: false })
    assert.equal(allowed.wasProvided(), true)
    assert.ok(allowed.warnings.some((w) => w.includes('refuseWithCompetingCompressors=false')))
  } finally {
    rmSync(overrideDir, { recursive: true, force: true })
  }

  // Backward-compatible refuseWithBillionContext=false alias still works
  const aliasDir = makeTempDir('ctx-conflict-3-')
  try {
    const aliasAllowed = makeMockCtx([{ name: 'billion-context' }])
    apply(aliasAllowed.ctx, { rootDir: aliasDir, refuseWithBillionContext: false })
    assert.equal(aliasAllowed.wasProvided(), true)
  } finally {
    rmSync(aliasDir, { recursive: true, force: true })
  }
})

test('context_prune_tool writes non-destructive projection, external archive markers are flagged, derived sessions inherit overlay, and /api/context-os.projection toggles cleanly', async () => {
  const rootDir = makeTempDir('ctx-plugin-proj-')
  try {
    const manager = new DshContextManager(rootDir)
    const tools = createContextTools(manager)
    const pruneTool = tools.find((t) => t.name === 'context_prune_tool')!
    assert.ok(pruneTool)

    const sessionId = 'sess-proj-main'
    const store = manager.getStore(sessionId)
    const rawRead = 'raw full file contents\n' + 'const line = 1;\n'.repeat(200)
    const rawExt = '[shadow:ingress:abc123] Live Compact ingress preview (saved in external vault)'

    const n1 = store.applyOp({
      type: 'node.create',
      kind: 'tool-pair',
      title: 'read file',
      toolPair: {
        call: { callId: 'c-read', name: 'read', arguments: '{"path":"a.ts"}' },
        result: { callId: 'c-read', name: 'read', content: rawRead },
      },
      toolMeta: {
        'c-read': { meta: { path: 'a.ts', lines: 201 } },
      },
    }).createdId!
    store.applyOp({ type: 'placement.append', nodeId: n1 })

    const n2 = store.applyOp({
      type: 'node.create',
      kind: 'tool-pair',
      title: 'external archived bash',
      toolPair: {
        call: { callId: 'c-ext', name: 'bash', arguments: '{"cmd":"ls"}' },
        result: { callId: 'c-ext', name: 'bash', content: rawExt },
      },
    }).createdId!
    store.applyOp({ type: 'placement.append', nodeId: n2 })

    // 1. context_prune_tool writes projection without destroying raw content or toolMeta
    await pruneTool.execute(
      { nodeId: n1, callId: 'c-read', content: '[pruned read a.ts · 201 lines]' },
      { agent: { session: { id: sessionId } } },
    )
    const stateAfterPrune = manager.getWorkspaceViewState(sessionId)
    const view1 = stateAfterPrune.chain.find((n) => n.nodeId === n1)!
    assert.equal(view1.body.toolPair?.result.content, rawRead)
    assert.equal(view1.body.toolPair?.result.projection?.source, 'explicit')
    assert.equal(view1.body.toolPair?.result.projection?.text, '[pruned read a.ts · 201 lines]')
    assert.deepEqual(view1.toolMeta?.['c-read']?.meta, { path: 'a.ts', lines: 201 })

    const view2 = stateAfterPrune.chain.find((n) => n.nodeId === n2)!
    assert.equal(detectExternalArchiveMarker(rawExt), true)
    assert.equal(view2.body.toolPair?.result.externalArchive, true)

    // 2. Wire HTTP route and test /api/context-os.projection for explicit & overlay toggles
    const routes = new Map<string, (req: Request) => Promise<Response> | Response>()
    registerContextHttpRoutes(
      {
        fetch: {
          register(reg) {
            routes.set(reg.path, (req) => reg.fetch(req))
            return () => routes.delete(reg.path)
          },
        },
      },
      manager,
    )
    const handler = routes.get('/api/context-os.projection')!
    assert.ok(handler)

    // Clear explicit projection via action='expand'
    const resClear = await handler(
      new Request('http://127.0.0.1/api/context-os.projection', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, nodeId: n1, callId: 'c-read', action: 'expand' }),
      }),
    )
    assert.equal(resClear.status, 200)
    const clearJson = (await resClear.json()) as { ok: boolean; changed: boolean; source: string }
    assert.equal(clearJson.ok, true)
    assert.equal(clearJson.changed, true)
    assert.equal(clearJson.source, 'explicit')

    // Upsert overlay and verify expand <-> project without bumping revision
    const entry = store.upsertToolResultOverlay({
      callId: 'c-read',
      rawContent: rawRead,
      text: '[auto-archived read a.ts]',
      rule: 'l1-read',
      policyVersion: 'v1',
    })
    const revBefore = store.getRevision()
    const resExpandOverlay = await handler(
      new Request('http://127.0.0.1/api/context-os.projection', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, nodeId: n1, callId: 'c-read', action: 'expand', overlayKey: entry.key }),
      }),
    )
    assert.equal(resExpandOverlay.status, 200)
    assert.equal(store.getRevision(), revBefore)
    const stateExpanded = manager.getWorkspaceViewState(sessionId)
    const view1Expanded = stateExpanded.chain.find((n) => n.nodeId === n1)!
    assert.equal(view1Expanded.body.toolPair?.result.projection?.source, 'expanded')

    // Re-project overlay and verify derived child session inherits it on prepareStep
    await handler(
      new Request('http://127.0.0.1/api/context-os.projection', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId, nodeId: n1, callId: 'c-read', action: 'project', overlayKey: entry.key }),
      }),
    )
    const childSessionId = 'sess-proj-child'
    manager.prepareStep({
      sessionId: childSessionId,
      turn: 1,
      step: 1,
      newUserMessages: [],
      lineage: { parentSessionId: sessionId, isSeeded: true },
    })
    const childOverlay = manager.getStore(childSessionId).getToolResultOverlay('c-read', rawRead)
    assert.equal(childOverlay?.text, '[auto-archived read a.ts]')
    assert.equal(childOverlay?.state, 'projected')

    manager.close()
  } finally {
    rmSync(rootDir, { recursive: true, force: true })
  }
})
