import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it } from 'node:test'
import { DshContextManager, registerContextHttpRoutes, type ConnectionFetchRegistration } from '../src/index.ts'

it('appends only the compression body draft and optional instructions to the inherited context', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctx-summary-draft-'))
  const manager = new DshContextManager(dir)
  let route: ConnectionFetchRegistration | undefined
  const dispose = registerContextHttpRoutes({ fetch: { register(entry) {
    if (entry.path.endsWith('.generate-draft')) route = entry
    return () => {}
  } } }, manager)
  const prompts: string[] = []
  manager.setRuntimeBridge({
    getDefaultModel: () => ({ provider: 'p', model: 'm' }),
    async *streamLlm(options) {
      assert.match(JSON.stringify(options.messages.slice(0, -1)), /继承的对话/)
      const last = options.messages.at(-1) as { content: { text: string }[] }
      prompts.push(last.content[0]!.text)
      yield { type: 'text-delta', text: '生成正文' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  try {
    const store = manager.getStore('s')
    const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: '源', text: '继承的对话' }).createdId!
    store.applyOp({ type: 'placement.append', nodeId })
    const revision = store.getGraph().revision
    for (const instruction of ['保留数字', undefined]) {
      const editor = { kind: 'compression-summary', fields: { text: '待改正文', title: '手写标题' },
        original: '原文标记', pinned: '钉住标记', instruction }
      const req = new Request('http://localhost/api/context-os.generate-draft', {
        method: 'POST', body: JSON.stringify({ sessionId: 's', editor }),
      })
      assert.deepEqual(await (await route!.fetch(req)).json(), { text: '生成正文' })
      const prompt = prompts.at(-1)!
      assert.match(prompt, /待改正文/)
      assert.doesNotMatch(prompt, /手写标题|原文标记|钉住标记|继承的对话/)
      assert.equal(prompt.includes('保留数字'), !!instruction)
    }
    assert.equal(store.getGraph().revision, revision)
  } finally {
    dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('generates a draft through an isolated context ask and rejects incomplete output without writing', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctx-generate-draft-'))
  const manager = new DshContextManager(dir)
  let route: ConnectionFetchRegistration | undefined
  const dispose = registerContextHttpRoutes({ fetch: { register(entry) {
    if (entry.path.endsWith('.generate-draft')) route = entry
    return () => {}
  } } }, manager)
  let finish = 'stop'
  const editor = { kind: 'note', fields: { title: '题', text: '未保存内容' } }
  const text = JSON.stringify({ title: '新标题', text: '新正文' })
  const request = () => new Request('http://localhost/api/context-os.generate-draft', {
    method: 'POST', body: JSON.stringify({ sessionId: 's', editor }),
  })
  let req = request()
  manager.setRuntimeBridge({
    getDefaultModel: () => ({ provider: 'p', model: 'm' }),
    async *streamLlm(options) {
      assert.equal(options.signal, req.signal)
      assert.deepEqual(options.tools, [])
      assert.deepEqual(options.execution, { mode: 'isolated', sourceSessionId: 's' })
      assert.match(JSON.stringify(options.messages.slice(0, -1)), /有效上下文/)
      const last = options.messages.at(-1) as { content: { text: string }[] }
      assert.match(last.content[0]!.text, /生成用于修改上下文的内容/)
      assert.ok(last.content[0]!.text.includes(JSON.stringify(editor)))
      yield { type: 'text-delta', text }
      yield { type: 'finish', reason: { kind: finish } }
    },
  })
  try {
    const store = manager.getStore('s')
    const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: '源', text: '有效上下文' }).createdId!
    store.applyOp({ type: 'placement.append', nodeId })
    const revision = store.getGraph().revision
    assert.deepEqual(await (await route!.fetch(req)).json(), { text })
    finish = 'length'
    req = request()
    assert.equal((await route!.fetch(req)).status, 502)
    assert.equal(store.getGraph().revision, revision)
  } finally {
    dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})

it('streams incremental reasoning deltas over SSE when Accept requests text/event-stream', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctx-generate-draft-sse-'))
  const manager = new DshContextManager(dir)
  let route: ConnectionFetchRegistration | undefined
  const dispose = registerContextHttpRoutes({ fetch: { register(entry) {
    if (entry.path.endsWith('.generate-draft')) route = entry
    return () => {}
  } } }, manager)
  manager.setRuntimeBridge({
    getDefaultModel: () => ({ provider: 'p', model: 'm' }),
    async *streamLlm() {
      yield { type: 'reasoning-delta', index: 0, text: '第一步思考\n' }
      yield { type: 'reasoning-delta', index: 0, text: '第二步整理正文' }
      yield { type: 'text-delta', index: 1, text: '修订后的摘要正文' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
  try {
    const store = manager.getStore('s')
    const nodeId = store.applyOp({ type: 'node.create', kind: 'user', title: '源', text: '上下文' }).createdId!
    store.applyOp({ type: 'placement.append', nodeId })
    const res = await route!.fetch(new Request('http://localhost/api/context-os.generate-draft', {
      method: 'POST',
      headers: { Accept: 'text/event-stream' },
      body: JSON.stringify({ sessionId: 's', editor: { kind: 'compression-summary', fields: { text: '旧摘要' } } }),
    }))
    assert.match(res.headers.get('content-type')!, /text\/event-stream/)
    const frames = (await res.text()).trim().split('\n\n').map((frame) => {
      const [event, data] = frame.split('\n')
      return { event: event!.slice(7), data: JSON.parse(data!.slice(6)) }
    })
    assert.deepEqual(
      frames.filter((f) => f.event === 'reasoning').map((f) => f.data.delta),
      ['第一步思考\n', '第二步整理正文'],
    )
    assert.deepEqual(frames.at(-1), { event: 'done', data: { text: '修订后的摘要正文', status: 200 } })
  } finally {
    dispose()
    rmSync(dir, { recursive: true, force: true })
  }
})
