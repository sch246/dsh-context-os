import { useLayoutEffect, useRef, useState } from 'react'
import { generateDraft } from './api.ts'
import type { NodeFieldsValue } from './BlockEditor.tsx'
import { shouldConfirmOverwriteGeneratedFields } from './draft-compare.ts'
import type { Fields } from './editor-fields.ts'
import { EMPTY_THINKING_STATE, type ThinkingState } from './ThinkingDisclosure.tsx'
import type { ToolCallView, ToolPairBody } from './types.ts'
import css from './ContextOS.module.css'

// Project and refill the same editable text fields. IDs, roles, policies and file paths cannot be rewritten by the model.
export function draftEditor(value: NodeFieldsValue, summaryInstruction?: string) {
  if (summaryInstruction !== undefined) {
    const instruction = summaryInstruction.trim()
    return {
      editor: { kind: 'compression-summary', fields: { text: value.text }, ...(instruction && { instruction }) },
      parse(text: string) {
        if (!text.trim()) throw new Error('未生成摘要正文，草稿已保留，请重试。')
        return (current: NodeFieldsValue) => ({ ...current, text })
      },
    }
  }
  const { kind, messageRole, managed, fileRef } = value
  const fields: Record<string, string> = {}
  const pair = value.toolPair
  const exchange = value.toolExchange
  const calls = pair ? [pair.call] : exchange?.calls ?? []
  const results = pair ? [pair.result] : exchange?.results ?? []
  if (!['user', 'assistant', 'reasoning', 'tool-pair'].includes(kind)) fields.title = value.title
  if (!['container', 'tool-pair', 'tool-exchange'].includes(kind) && !(fileRef?.mode === 'live' && !value.text)) {
    fields.text = value.text
  }
  if (kind === 'assistant' && value.reasoning) fields.reasoning = value.reasoning
  if (exchange?.assistantText) fields.assistantText = exchange.assistantText
  if (exchange?.reasoning) fields.reasoning = exchange.reasoning
  calls.forEach((call, i) => {
    fields[`calls.${i}.name`] = call.name
    fields[`calls.${i}.arguments`] = call.arguments
  })
  results.forEach((result, i) => { fields[`results.${i}.content`] = result.content })

  const editor = {
    kind, messageRole, managed, fileRef, fields,
    ...(results.length && { resultsForCalls: results.map(result => calls.findIndex(c => c.callId === result.callId)) }),
  }
  function parse(text: string) {
    let output: Record<string, string>
    try {
      output = JSON.parse(text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'))
      if (!output || typeof output !== 'object' || Array.isArray(output)
        || Object.keys(output).some(key => !Object.hasOwn(fields, key))
        || Object.keys(fields).some(key => typeof output[key] !== 'string')
        || !Object.values(output).some(v => v.trim())) throw new Error()
      for (const [key, v] of Object.entries(output)) if (key.endsWith('.arguments')) JSON.parse(v)
    } catch {
      throw new Error('生成内容与编辑框格式不符，草稿已保留，请重试。')
    }
    function fillCall(call: ToolCallView) {
      const i = calls.findIndex(c => c.callId === call.callId)
      return i < 0 ? call : { ...call, name: output[`calls.${i}.name`]!, arguments: output[`calls.${i}.arguments`]! }
    }
    function fillResult(result: ToolPairBody['result']) {
      const i = results.findIndex(r => r.callId === result.callId)
      const call = calls.find(c => c.callId === result.callId)
      return i < 0 ? result : { ...result, name: call ? fillCall(call).name : result.name, content: output[`results.${i}.content`]! }
    }
    return (current: NodeFieldsValue): NodeFieldsValue => ({
      ...current,
      title: output.title ?? current.title,
      text: output.text ?? current.text,
      reasoning: kind === 'assistant' ? output.reasoning ?? current.reasoning : current.reasoning,
      ...(current.toolPair && { toolPair: { call: fillCall(current.toolPair.call), result: fillResult(current.toolPair.result) } }),
      ...(current.toolExchange && { toolExchange: {
        ...current.toolExchange,
        ...(output.reasoning !== undefined && { reasoning: output.reasoning }),
        ...(output.assistantText !== undefined && { assistantText: output.assistantText }),
        calls: current.toolExchange.calls.map(fillCall), results: current.toolExchange.results.map(fillResult),
      } }),
    })
  }
  return { editor, parse }
}

export function GenerateDraft({ sessionId, source, baseline, busy, summaryInstruction, onReasoningChange }: {
  sessionId: string
  summaryInstruction?: string | undefined
  source: Pick<Fields, 'read' | 'write'>
  baseline?: NodeFieldsValue | undefined
  busy: boolean
  onReasoningChange?: ((state: ThinkingState) => void) | undefined
}) {
  const active = useRef<AbortController | null>(null)
  const fallbackBaselineRef = useRef<NodeFieldsValue | null>(null)
  const reasoningRef = useRef('')
  const onReasoningChangeRef = useRef(onReasoningChange)
  onReasoningChangeRef.current = onReasoningChange
  if (fallbackBaselineRef.current === null) {
    fallbackBaselineRef.current = source.read()
  }
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  useLayoutEffect(() => {
    fallbackBaselineRef.current = source.read()
    reasoningRef.current = ''
    onReasoningChangeRef.current?.(EMPTY_THINKING_STATE)
    setGenerating(false)
    setError('')
    return () => { active.current?.abort(); active.current = null }
  }, [sessionId, source])

  async function generate() {
    if (active.current) {
      active.current.abort()
      active.current = null
      setGenerating(false)
      onReasoningChangeRef.current?.({ text: reasoningRef.current, active: false })
      return
    }
    const currentValue = source.read()
    const { editor, parse } = draftEditor(currentValue, summaryInstruction)
    const baselineValue = baseline ?? fallbackBaselineRef.current ?? currentValue
    const { editor: baselineEditor } = draftEditor(baselineValue, summaryInstruction)
    if (shouldConfirmOverwriteGeneratedFields(editor.fields, baselineEditor.fields)) {
      const confirmed = window.confirm('当前草稿已有未保存修改，自动生成将覆盖当前已修改的草稿内容。确定继续生成吗？')
      if (!confirmed) return
    }
    const controller = new AbortController()
    active.current = controller
    reasoningRef.current = ''
    onReasoningChangeRef.current?.(EMPTY_THINKING_STATE)
    setGenerating(true)
    setError('')
    try {
      const { text } = await generateDraft(
        sessionId,
        editor,
        controller.signal,
        onReasoningChangeRef.current ? {
          onReasoning: (delta) => {
            if (controller.signal.aborted || active.current !== controller) return
            reasoningRef.current += delta
            onReasoningChangeRef.current?.({ text: reasoningRef.current, active: true })
          },
        } : undefined,
      )
      if (!controller.signal.aborted) source.write(parse(text))
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (active.current === controller) {
        active.current = null
        setGenerating(false)
        onReasoningChangeRef.current?.({ text: reasoningRef.current, active: false })
      }
    }
  }
  return <>
    {error && <span role="alert" className={css.fileSyncError}>{error}</span>}
    <button type="button" className={`${css.btn} ${css.btnSm}`} disabled={busy && !generating}
      title={generating ? '停止生成，保留当前草稿' : summaryInstruction !== undefined
        ? '结合上下文生成，只覆盖摘要正文草稿，不会自动保存'
        : '结合上下文生成，完成后覆盖当前草稿，不会自动保存'}
      onClick={() => void generate()}>{generating ? '停止生成' : '自动生成'}</button>
  </>
}
