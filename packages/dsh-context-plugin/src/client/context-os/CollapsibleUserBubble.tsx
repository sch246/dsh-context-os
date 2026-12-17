import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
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
  useLayoutEffect(() => setOverride(undefined), [autoCollapse, role])
  useLayoutEffect(() => {
    const element = role === 'user' ? ref.current?.querySelector<HTMLElement>('[data-message-bubble]') : ref.current
    if (!element) {
      setBody(null)
      return
    }
    const measure = () => {
      const style = getComputedStyle(element)
      const lineHeight = parseFloat(style.lineHeight) || (role === 'assistant' ? 24 : 22)
      const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0)
      const enterThreshold = Math.round((role === 'assistant' ? 14 : 5.5) * lineHeight + padY)
      const exitThreshold = Math.round((role === 'assistant' ? 12 : 4) * lineHeight + padY)
      setBody((prev) => {
        const threshold = prev ? exitThreshold : enterThreshold
        return element.scrollHeight > threshold ? element : null
      })
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [role, content])

  const collapsed = !!body && (override ?? autoCollapse)
  const toggle = useCallback(() => setOverride(!collapsed), [collapsed])
  const action = collapsed && (
    <button type="button" className={css.messagePreviewToggle} data-text-interaction-exclude=""
      aria-expanded={false} aria-label="展开完整消息"
      onClick={event => { event.stopPropagation(); toggle() }}>
      <IconChevronDownOutlineRegular size={15} />
    </button>
  )
  // Keep the native right-aligned flex stack intact even with attachments and references.
  return { ref, long: !!body, collapsed, toggle, action: action && body && role === 'user' ? createPortal(action, body) : action }
}
