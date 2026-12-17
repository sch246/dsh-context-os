import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { DshContextManager, registerContextHttpRoutes, type ConnectionFetchRegistration } from '../src/index.ts'

it('summary SSE previews the selected route, streams parsed drafts, diagnoses failure and cancels the LLM', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctx-summary-stream-'))
  const routes = new Map<string, ConnectionFetchRegistration>()
  let signal: AbortSignal | undefined
  let hold = false
  let release: (() => void) | undefined
  let failing = false
  const manager = new DshContextManager(dir)
  const dispose = registerContextHttpRoutes({ fetch: { register(route) {
    routes.set(route.path, route)
    return () => routes.delete(route.path)
  } } }, manager, {
    getAgent: () => ({ id: 's', status: 'idle', model: { current: () => ({ provider: 'p', model: 'm', reasoningEffort: 'high' }) } }),
    async *streamLlm(options) {
      signal = options.signal
      assert.equal(options.maxTokens, undefined)
      yield { type: 'reasoning-delta', index: 0, text: '先核对选区范围\n' }
      yield { type: 'reasoning-delta', index: 0, text: '再整理核心结论' }
      yield { type: 'text-delta', index: 1, text: 'T' }
      yield { type: 'text-delta', index: 1, text: 'ITLE: 标' }
      yield { type: 'text-delta', index: 1, text: '题\n\n正' }
      if (hold) await new Promise<void>((resolve) => {
        release = resolve
        if (signal?.aborted) resolve()
        else signal?.addEventListener('abort', () => resolve(), { once: true })
      })
      if (signal?.aborted) return
      yield { type: 'text-delta', index: 1, text: '文' }
      yield { type: 'finish', reason: { kind: failing ? 'error' : 'stop' } }
    },
  })
  try {
    const store = manager.getStore('s')
    const nodeId = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'source', text: 'frozen context' }).createdId!
    const placementId = store.applyOp({ type: 'placement.append', nodeId }).createdId!
    const preview = await routes.get('/api/context-os.summarize-model')!.fetch(new Request('http://localhost/api/context-os.summarize-model?sessionId=s'))
    assert.deepEqual(await preview.json(), { ok: true, provider: 'p', model: 'm', reasoningEffort: 'high' })
    const request = () => routes.get('/api/context-os.summarize')!.fetch(new Request('http://localhost/api/context-os.summarize', {
      method: 'POST', headers: { Accept: 'text/event-stream' }, body: JSON.stringify({ sessionId: 's', placementIds: [placementId] }),
    }))
    const response = await request()
    assert.match(response.headers.get('content-type')!, /text\/event-stream/)
    const frames = (await response.text()).trim().split('\n\n').map((frame) => {
      const [event, data] = frame.split('\n')
      return { event: event!.slice(7), data: JSON.parse(data!.slice(6)) }
    })
    assert.deepEqual(frames[0], { event: 'model', data: { provider: 'p', model: 'm', reasoningEffort: 'high' } })
    const reasoningDeltas = frames.filter((frame) => frame.event === 'reasoning').map((frame) => frame.data.delta)
    assert.deepEqual(reasoningDeltas, ['先核对选区范围\n', '再整理核心结论'])
    assert.ok(frames.some((frame) => frame.event === 'update' && frame.data.suggestedTitle === '标' && frame.data.summaryText === ''))
    assert.ok(frames.some((frame) => frame.event === 'update' && frame.data.summaryText === '正'))
    assert.equal(frames.at(-1)!.event, 'done')
    assert.equal(frames.at(-1)!.data.summaryText, '正文')
    assert.equal(frames.at(-1)!.data.diagnostics.reasoningEffort, 'high')
    failing = true
    const failure = await (await request()).text()
    assert.match(failure, /event: error/)
    assert.match(failure, /"reasoningEffort":"high"/)
    hold = true
    const cancelled = await request()
    const reader = cancelled.body!.getReader()
    await reader.read()
    await reader.cancel()
    assert.equal(signal?.aborted, true)
  } finally {
    release?.()
    dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})
