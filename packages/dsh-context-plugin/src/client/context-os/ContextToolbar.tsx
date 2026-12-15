import { useEffect, useRef, useState, type ComponentType } from 'react'
import { IconPlayOutlineRegular, IconSettingsOutlineRegular, Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import settingsCss from '../ContextSettings.module.css'
import css from './ContextOS.module.css'

interface ToolbarProps {
  active: boolean
  setMode: (mode: 'context' | 'raw') => void
  runDisabled: boolean
  run: () => void
  traces: () => void
  count: number
  Settings: ComponentType | undefined
}

export function ContextToolbar({ active, setMode, runDisabled, run, traces, count, Settings }: ToolbarProps) {
  const [open, setOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  return <div className={css.floatingBarSlot} data-chat-floating-bar="" data-text-interaction-exclude="">
    <div ref={root} className={css.floatingBar}
      onPointerEnter={e => { if (e.pointerType !== 'touch') setOpen(true) }}
      onPointerLeave={e => { if (e.pointerType !== 'touch') setOpen(false) }}
      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}
      onKeyDown={e => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        }
      }}>
      <button type="button" ref={trigger} className={css.toolbarTrigger}
        aria-label="上下文视图控制" aria-expanded={open} onClick={() => setOpen(!open)}
        onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true) } }} />
      {open && <div className={css.toolbarItems} role="toolbar" aria-orientation="vertical" aria-label="上下文视图控制">
        <button type="button" aria-pressed={active} onClick={() => setMode('context')}>活上下文</button>
        <button type="button" aria-pressed={!active} onClick={() => setMode('raw')}>原始记录</button>
        {active && <>
          <button type="button" disabled={runDisabled} title="从当前游标继续生成" onClick={run}>
            运行 <IconPlayOutlineRegular size={12} />
          </button>
          <button type="button" title="查看运行轨迹" onClick={traces}>
            轨迹 {count > 0 && <small>{count}</small>}
          </button>
        </>}
        {Settings && <button type="button" aria-label="ContextOS 设置" title="ContextOS 设置"
          onClick={() => { setOpen(false); setSettingsOpen(true) }}>
          <IconSettingsOutlineRegular size={15} />
        </button>}
      </div>}
    </div>
    {settingsOpen && Settings && <Modal open className={settingsCss.dialog!} contentClassName={settingsCss.content!} title="ContextOS 设置" closeLabel="关闭设置"
      onClose={() => { setSettingsOpen(false); trigger.current?.focus() }}>
      <Settings />
    </Modal>}
  </div>
}
