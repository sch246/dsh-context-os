import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { ChatNode, ChatSnapshot, CommandNode } from './host-data.ts'
import type { UseContextStateResult } from './useContextState.ts'
import type { WorkspaceViewState } from './types.ts'
import { navigationChain } from './chat-window.ts'
import { compactNotices } from './compact-preference.ts'
import { dismissedDiagnosticsStore, dismissDiagnosticForSession } from './dismissed-diagnostics.ts'
import css from './CompactNotice.module.css'

type Props = Pick<UseContextStateResult, 'refresh' | 'navigate'> & { state: WorkspaceViewState; chat: ChatSnapshot }

/** Only the live tail belongs here. Old commands must not resurface below newer turns. */
export function CompactNotice({ chat, ...props }: Props) {
  const key = chat.order.at(-1)
  if (!key) return null
  const node = chat.nodes.get(key) as ChatNode | undefined
  if (node?.kind !== 'manual-compaction' && !(node?.kind === 'command' && node.data.name === 'compact')) return null
  return <LiveCommand key={key} source={chat.nodes.source(key)} {...props} />
}

function LiveCommand({ source, ...props }: Omit<Props, 'chat'> & { source: ReturnType<ChatSnapshot['nodes']['source']> }) {
  // Completion updates the existing node and does not grow the chat order.
  const node = useSyncExternalStore(source.subscribe, source.getSnapshot) as ChatNode | undefined
  const command = node?.kind === 'manual-compaction' ? node.data.command : node?.kind === 'command' ? node.data : null
  return command ? <Status command={command} {...props} /> : null
}

function Status({ command, state, refresh, navigate }: Omit<Props, 'chat'> & { command: CommandNode }) {
  const enabled = useSyncExternalStore(compactNotices.subscribe, compactNotices.getSnapshot)
  const dismissed = useSyncExternalStore(dismissedDiagnosticsStore.subscribe, dismissedDiagnosticsStore.getSnapshot)
  const { outcome, commandId, time } = command
  const id = `compact:${commandId}`
  const pending = !outcome
  const [now, setNow] = useState(Date.now)
  const observed = useRef(pending)
  const success = outcome?.kind === 'success'
  const result = success && outcome.text?.match(/^Compacted (\d+) history items \(~(\d+) tokens\)/)
  useEffect(() => {
    if (!pending) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [pending])
  useEffect(() => {
    if (success && (result || outcome.sourceEventSeq !== undefined)) void refresh(true)
  }, [commandId, success, refresh])
  if (!enabled || dismissed[state.sessionId]?.includes(id)) return null
  const target = result && navigationChain(state).find(row => row.compression && !row.omitted && row.updatedAt >= time
    && row.compression.frozenSlotIds.length === Number(result[1]))?.placementId
  const seconds = Math.max(0, Math.round((now - time) / 1000))
  const en = document.documentElement.lang.startsWith('en')
  const count = result ? Number(result[2]).toLocaleString() : ''
  const text = pending ? (en ? 'Compacting context…' : '正在压缩上下文…')
    : !success ? `${en ? 'Compaction failed' : '压缩失败'} · ${outcome.text ?? ''}`
    : result ? (en ? `Compacted ${result[1]} items, freed ~${count} tokens` : `已压缩 ${result[1]} 项，释放约 ${count} tokens`)
    : outcome.text === 'No compactable history yet.' && !en ? '没有可压缩的历史' : outcome.text
  return <div className={css.notice} role={outcome?.kind === 'error' ? 'alert' : 'status'} data-text-interaction-exclude="">
    <span>{text}</span>
    {observed.current && <small>{seconds}{en ? 's' : ' 秒'}</small>}
    {target && <button type="button" onClick={() => navigate(target)}>{en ? 'View summary' : '查看压缩块'}</button>}
    <button type="button" aria-label={en ? 'Dismiss compaction notice' : '关闭压缩提示'} onClick={() => dismissDiagnosticForSession(state.sessionId, id)}>×</button>
  </div>
}
