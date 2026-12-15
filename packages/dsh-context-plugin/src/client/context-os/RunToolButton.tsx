import { useLayoutEffect, useRef, useState } from 'react'
import { IconPlayOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { runDraftTool } from './api.ts'
import type { ToolCallView, ToolPairBody } from './types.ts'
import css from './ContextOS.module.css'

interface RunToolProps {
  sessionId: string
  call: ToolCallView
  result: ToolPairBody['result'] | undefined
  onResult: (patch: { content: string; isError: boolean; pruned: boolean }) => void
}

export function RunToolButton(props: RunToolProps) {
  const { sessionId, call, result } = props
  const latest = useRef(props)
  const pending = useRef<AbortController>()
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('')
  useLayoutEffect(() => { latest.current = props })
  useLayoutEffect(() => () => { pending.current?.abort() }, [sessionId])
  const run = async () => {
    if (pending.current) return
    const args = call.arguments.trim() || '{}'
    try {
      const parsed = JSON.parse(args)
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error()
    } catch {
      setStatus('参数需要是 JSON 对象')
      return
    }
    const controller = new AbortController()
    pending.current = controller
    setRunning(true)
    setStatus('')
    try {
      const output = await runDraftTool(sessionId, call.name, args, controller.signal)
      if (controller.signal.aborted) return
      if (latest.current.call !== call || latest.current.result !== result) {
        setStatus('调用或输出已修改，未覆盖草稿')
        return
      }
      latest.current.onResult({ content: output.content, isError: output.isError, pruned: false })
      setStatus(output.isError ? '工具返回错误' : '已回填')
    } catch (error) {
      if (!controller.signal.aborted) setStatus(error instanceof Error ? error.message : '运行失败')
    } finally {
      pending.current = undefined
      setRunning(false)
    }
  }
  return (
    <>
      <button type="button" className={css.toolMiniBtn} disabled={running || !call.name.trim()}
        title="执行当前调用并回填草稿。取消编辑无法撤销工具已产生的操作"
        aria-label={`运行工具 ${call.name}`} onClick={run}>
        <IconPlayOutlineRegular size={13} aria-hidden="true" />{running ? '运行中…' : '运行'}
      </button>
      {status && <span role="status" className={css.toolRunStatus}>{status}</span>}
    </>
  )
}
