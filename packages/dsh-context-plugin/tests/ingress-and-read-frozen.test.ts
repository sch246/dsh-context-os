import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DshContextManager,
  createContextTools,
  planStepIngressProjections,
} from '../src/index.ts'
import { compressionPrompt } from '../src/context-ask.ts'

async function withTempDir<T>(fn: (dir: string) => Promise<T> | T): Promise<T> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ctx-phase2-'))
  try {
    return await fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('Phase 2: L1 ingress archiving, call-side folding & unified context_read_frozen', () => {
  it('auto-archives oversized tool outputs in onStepCommitted without mutating raw content or bumping revision, and reads back losslessly via context_read_frozen(callId)', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-l1-ingress'
        const prepared = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-chat',
          newUserMessages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'run tests' }], source: { kind: 'user' } }],
        })

        // Build a large 120-line bash test output (>5000 chars)
        const lines: string[] = ['Running suite...']
        for (let i = 2; i <= 118; i += 1) {
          lines.push(i === 60
            ? `FAIL src/auth.spec.ts:60 AssertionError: expected token "secret-needle-42" to match`
            : `ok line ${i} ${'x'.repeat(45)}`)
        }
        lines.push('Summary: 116 passed, 1 failed')
        lines.push('exit code: 1')
        const bigOutput = lines.join('\n')

        const commitOut = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          provider: 'deepseek',
          model: 'deepseek-chat',
          cursorId: prepared.cursorId,
          requestMessages: [],
          assistant: {
            id: 'a1',
            role: 'assistant',
            content: [{ type: 'tool-call', id: 'call_bash_big', name: 'bash', arguments: '{"cmd":"pnpm test"}' }],
            source: { kind: 'assistant' },
          },
          toolResults: [
            {
              id: 'tr1',
              role: 'tool',
              toolCallId: 'call_bash_big',
              content: [{ type: 'text', text: bigOutput }],
              source: { kind: 'tool', name: 'bash' },
            },
          ],
        })

        const store = manager.getStore(sid)
        const revAfterCommit = store.getGraph().revision ?? 0

        // 1) Raw content in view is 100% preserved, while projection metadata is attached
        const state = manager.getWorkspaceViewState(sid)
        const tpView = state.chain.find((n) => n.kind === 'tool-pair')
        assert.equal(tpView?.body.toolPair?.result.content, bigOutput)
        assert.equal(tpView?.body.toolPair?.result.projection?.source, 'overlay')
        assert.equal(tpView?.body.toolPair?.result.projection?.rule, 'l1-ingress:shell')
        assert.ok(tpView?.body.toolPair?.result.projection?.text.includes('context_read_frozen'))
        assert.ok(tpView?.body.toolPair?.result.projection?.text.includes('secret-needle-42'))

        // 2) Materialized model request receives the compact L1 preview, NOT the raw 5KB blob
        const mat = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-chat',
          cursorId: commitOut.nextCursorId,
        })
        const toolMsg = mat.messages.find((m) => m.role === 'tool')
        assert.ok(toolMsg)
        const sentText = (toolMsg.content[0] as { text: string }).text
        assert.ok(sentText.length < bigOutput.length / 2)
        assert.ok(sentText.includes('call_bash_big'))

        // 3) Unified context_read_frozen reads back exact lines, query matches, and skeleton with 0 revision bump
        const tools = new Map(createContextTools(manager).map((t) => [t.name, t]))
        const readFrozenTool = tools.get('context_read_frozen')!

        const queryRes = await readFrozenTool.execute(
          { callId: 'call_bash_big', query: 'secret-needle-42', contextLines: 1 } as never,
          { agent: { session: { id: sid } } },
        )
        assert.ok(queryRes.text.includes('L60: FAIL src/auth.spec.ts:60'))
        assert.ok(queryRes.text.includes('L59:'))
        assert.ok(queryRes.text.includes('L61:'))

        const linesRes = await readFrozenTool.execute(
          { callId: 'call_bash_big', lines: [119, 120] } as never,
          { agent: { session: { id: sid } } },
        )
        assert.ok(linesRes.text.includes('L119: Summary: 116 passed, 1 failed'))
        assert.ok(linesRes.text.includes('L120: exit code: 1'))

        assert.equal(store.getGraph().revision, revAfterCommit, 'context_read_frozen must never bump revision')

        // 4) Expanding via setToolResultProjectionState restores full raw text into materialize() without bumping revision
        manager.setToolResultProjectionState({
          sessionId: sid,
          nodeId: tpView!.nodeId,
          callId: 'call_bash_big',
          side: 'result',
          action: 'expand',
        })
        assert.equal(store.getGraph().revision, revAfterCommit)
        const matExpanded = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 3,
          renderedSystemPrompt: 'Sys',
          provider: 'deepseek',
          model: 'deepseek-chat',
          cursorId: commitOut.nextCursorId,
        })
        assert.equal((matExpanded.messages.find((m) => m.role === 'tool')!.content[0] as { text: string }).text, bigOutput)
      } finally {
        manager.close()
      }
    })
  })

  it('folds context_fold echo & large write arguments with strict mutual exclusion and strong-signature reasoning safety', async () => {
    await withTempDir(async (dir) => {
      const manager = new DshContextManager(dir)
      try {
        const sid = 'sess-call-fold'
        const prepared = manager.prepareStep({
          sessionId: sid,
          turn: 1,
          step: 1,
          renderedSystemPrompt: 'Sys',
          provider: 'openai-responses',
          model: 'gpt-5-codex',
          newUserMessages: [{ id: 'u1', role: 'user', content: [{ type: 'text', text: 'fold and write' }], source: { kind: 'user' } }],
        })

        const longSummary = `关键结论：已完成登录鉴权修复并保留回滚方案。${' 细节说明段落。'.repeat(80)}`
        const longFileContent = Array.from({ length: 120 }, (_, i) => `export const line_${i} = "${'a'.repeat(30)}"`).join('\n')
        const largeWriteResult = `Wrote 120 lines cleanly:\n${Array.from({ length: 120 }, (_, i) => `diff +line_${i} ${'b'.repeat(40)}`).join('\n')}`

        const commitOut = manager.onStepCommitted({
          sessionId: sid,
          turn: 1,
          step: 1,
          provider: 'openai-responses',
          model: 'gpt-5-codex',
          cursorId: prepared.cursorId,
          requestMessages: [],
          assistant: {
            id: 'a1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'encrypted thinking chain' },
              {
                type: 'tool-call',
                id: 'call_fold_echo',
                name: 'context_fold',
                arguments: JSON.stringify({ start: 'c1', end: 'c4', summaryTitle: '鉴权修复', summaryText: longSummary }),
              },
              {
                type: 'tool-call',
                id: 'call_write_big',
                name: 'write_file',
                arguments: JSON.stringify({ path: 'src/generated.ts', content: longFileContent }),
              },
            ],
            source: {
              kind: 'assistant',
              replayState: { encrypted_content: 'rs_encrypted_sig_12345' },
            },
          },
          toolResults: [
            {
              id: 'tr_fold',
              role: 'tool',
              toolCallId: 'call_fold_echo',
              content: [{ type: 'text', text: 'Compressed group.' }],
              source: { kind: 'tool', name: 'context_fold' },
            },
            {
              id: 'tr_write',
              role: 'tool',
              toolCallId: 'call_write_big',
              content: [{ type: 'text', text: largeWriteResult }],
              source: { kind: 'tool', name: 'write_file' },
            },
          ],
        })

        const state = manager.getWorkspaceViewState(sid)
        const foldNode = state.chain.find((n) => n.body.toolPair?.call.callId === 'call_fold_echo')
        const writeNode = state.chain.find((n) => n.body.toolPair?.call.callId === 'call_write_big')
        assert.ok(foldNode?.body.toolPair)
        assert.ok(writeNode?.body.toolPair)

        // 1) context_fold call-side echo folded, valid JSON, preserving leading summary prefix!
        const foldCallProj = foldNode.body.toolPair.call.projection
        assert.equal(foldCallProj?.source, 'overlay')
        assert.equal(foldCallProj?.rule, 'call-echo:strong-sig')
        const parsedFoldArgs = JSON.parse(foldCallProj!.text) as Record<string, string>
        assert.equal(parsedFoldArgs['summaryTitle'], '鉴权修复')
        assert.ok(parsedFoldArgs['summaryText']!.startsWith('关键结论：已完成登录鉴权修复'))
        assert.ok(parsedFoldArgs['summaryText']!.includes('回声已折叠'))

        // 2) write_file call-side arguments folded, AND mutual-exclusion guarantees its >4KB output is NOT archived!
        assert.equal(writeNode.body.toolPair.call.projection?.source, 'overlay')
        assert.equal(writeNode.body.toolPair.result.projection, undefined, 'Mutual exclusion: folded input MUST NOT also archive output')

        // 3) Strong-signature route safety: materialized assistant message drops BOTH replayState AND dangling unsigned reasoning!
        const mat = manager.materialize({
          sessionId: sid,
          turn: 1,
          step: 2,
          renderedSystemPrompt: 'Sys',
          provider: 'openai-responses',
          model: 'gpt-5-codex',
          cursorId: commitOut.nextCursorId,
        })
        const assistantMsg = mat.messages.find((m) => m.role === 'assistant')
        assert.ok(assistantMsg)
        assert.equal(assistantMsg.source['replayState'], undefined)
        assert.equal(assistantMsg.content.some((b) => b.type === 'reasoning'), false, 'Unsigned reasoning must be stripped on strong-signature call projection')
        const emittedCalls = assistantMsg.content.filter((b) => b.type === 'tool-call')
        assert.equal(emittedCalls.length, 2)
        assert.ok(String(emittedCalls[0]!.arguments).includes('回声已折叠'))
        assert.ok(String(emittedCalls[1]!.arguments).includes('写入参数已折叠'))

        // 4) Lossless argument read-back via context_read_frozen(target='arguments')
        const tools = new Map(createContextTools(manager).map((t) => [t.name, t]))
        const argRead = await tools.get('context_read_frozen')!.execute(
          { callId: 'call_write_big', target: 'arguments', query: 'line_99' } as never,
          { agent: { session: { id: sid } } },
        )
        assert.ok(argRead.text.includes('line_99'))

        // 5) Toggle call projection back to expanded via API method
        const revBefore = manager.getStore(sid).getGraph().revision ?? 0
        const toggle = manager.setToolResultProjectionState({
          sessionId: sid,
          nodeId: writeNode.nodeId,
          callId: 'call_write_big',
          side: 'call',
          action: 'expand',
        })
        assert.equal(toggle.changed, true)
        assert.equal(manager.getStore(sid).getGraph().revision, revBefore)

        // 6) compressionPrompt instructs preserving callId pointers
        assert.ok(compressionPrompt().includes('callId'))
      } finally {
        manager.close()
      }
    })
  })

  it('produces JSON structural skeletons and skips pinned / own / external-archived / rich-media results', () => {
    const bigJson = JSON.stringify({
      status: 'ok',
      items: Array.from({ length: 100 }, (_, i) => ({ id: i, name: `item-${i}`, payload: 'p'.repeat(40) })),
    })
    const plan = planStepIngressProjections({
      calls: [
        { callId: 'c_json', name: 'mcp_query', arguments: '{}' },
        { callId: 'c_own', name: 'context_read_frozen', arguments: '{}' },
        { callId: 'c_pin', name: 'bash', arguments: '{}' },
        { callId: 'c_ext', name: 'bash', arguments: '{}' },
        { callId: 'c_img', name: 'read_image', arguments: '{}' },
      ],
      results: [
        { callId: 'c_json', name: 'mcp_query', content: bigJson },
        { callId: 'c_own', name: 'context_read_frozen', content: bigJson },
        { callId: 'c_pin', name: 'bash', content: bigJson },
        { callId: 'c_ext', name: 'bash', content: `[shadow:ingress:abc] ${bigJson}` },
        { callId: 'c_img', name: 'read_image', content: bigJson },
      ],
      pinnedCallIds: new Set(['c_pin']),
      toolMeta: {
        c_img: { contentBlocks: [{ type: 'image', mediaType: 'image/png', data: 'abc' }] },
      },
    })
    assert.deepEqual(plan.resultProjections.map((p) => p.callId), ['c_json'])
    assert.equal(plan.resultProjections[0]!.rule, 'l1-ingress:json')
    assert.ok(plan.resultProjections[0]!.text.includes('[JSON 结构视图]'))

    // Token-based threshold: a ~320-char CJK context_fold summary (<600 chars, >200 tokens) folds cleanly
    const cjkSummary = '阶段二完成了投影叠加层扩展、入站归档与调用侧参数自折叠，保持原文完整且与结果侧严格互斥，并支持按行号和关键词无损回读。'.repeat(6)
    assert.ok(cjkSummary.length < 500)
    const cjkPlan = planStepIngressProjections({
      calls: [
        {
          callId: 'c_fold_cjk',
          name: 'context_fold',
          arguments: JSON.stringify({ start: 'c1', end: 'c8', summaryTitle: '阶段总结', summaryText: cjkSummary }),
        },
      ],
      results: [{ callId: 'c_fold_cjk', name: 'context_fold', content: 'Compressed group.' }],
    })
    assert.deepEqual(cjkPlan.callProjections.map((p) => p.callId), ['c_fold_cjk'])
    assert.ok(cjkPlan.callProjections[0]!.text.includes('回声已折叠'))
  })
})
