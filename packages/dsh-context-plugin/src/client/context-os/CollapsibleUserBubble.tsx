import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { IconChevronDownOutlineRegular, IconChevronUpOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { collapseLongAssistantMessagesPreference, collapseLongUserMessagesPreference } from '../HandleVisibilitySetting.tsx'
import css from './ContextOS.module.css'

const noSubscription = () => () => {}
const alwaysOpen = () => false

/** Measure only the native message body, leaving attachments and actions outside the preview. */
export function useMessagePreview(role: 'user' | 'assistant' | null, content: unknown) {
  const preference = role === 'user' ? collapseLongUserMessagesPreference
    : role === 'assistant' ? collapseLongAssistantMessagesPreference : null
  const autoCollapse = useSyncExternalStore(preference?.subscribe ?? noSubscription, preference?.getSnapshot ?? alwaysOpen)
  const ref = useRef<HTMLDivElement>(null)
  const [body, setBody] = useState<HTMLElement | null>(null)
  const [override, setOverride] = useState<boolean>()
  const anchor = useRef<{ scroller: HTMLElement; bottom: number } | null>(null)
  useLayoutEffect(() => setOverride(undefined), [autoCollapse, role])
  useLayoutEffect(() => {
    const element = role === 'user' ? ref.current?.querySelector<HTMLElement>('[data-message-bubble]') : ref.current
    if (!element) {
      setBody(null)
      return
    }
    const measure = () => setBody(element.scrollHeight > 168 ? element : null)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [role, content])

  const collapsed = !!body && (override ?? autoCollapse)
  const toggle = useCallback(() => {
    const scroller = body?.closest<HTMLElement>('[data-conversation-scroll]')
    if (body && scroller && !collapsed) {
      const viewport = scroller.getBoundingClientRect()
      const rect = body.getBoundingClientRect()
      if (rect.top < viewport.top) anchor.current = { scroller, bottom: Math.min(rect.bottom, viewport.bottom) }
    }
    setOverride(!collapsed)
  }, [body, collapsed])
  // When collapsing from the end of a tall reply, keep its end in view after layout.
  useLayoutEffect(() => {
    const saved = anchor.current
    anchor.current = null
    if (!collapsed || !body || !saved) return
    const rect = body.getBoundingClientRect()
    const minBottom = saved.scroller.getBoundingClientRect().top + rect.height
    saved.scroller.scrollTop += rect.bottom - Math.max(minBottom, saved.bottom)
  }, [body, collapsed])

  const action = body && (
    <button type="button" className={css.messagePreviewToggle} data-text-interaction-exclude=""
      aria-expanded={!collapsed} aria-label={collapsed ? '展开完整消息' : '收起消息'}
      onClick={event => { event.stopPropagation(); toggle() }}>
      {collapsed ? <IconChevronDownOutlineRegular size={15} /> : <IconChevronUpOutlineRegular size={15} />}
    </button>
  )
  // Keep the native right-aligned flex stack intact even with attachments and references.
  return { ref, long: !!body, collapsed, toggle, action: body && role === 'user' ? createPortal(action, body) : action }
}
