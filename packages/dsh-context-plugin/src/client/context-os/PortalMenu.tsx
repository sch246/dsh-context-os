/** Viewport-clamped document.body portal popover menu for ContextOS handles and seams. */
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import css from './ContextOS.module.css'

export interface PortalMenuProps {
  readonly open: boolean
  readonly anchorEl: HTMLElement | null
  readonly placement?: 'bottom-start' | 'bottom-end' | 'left-start'
  readonly gap?: number
  readonly className?: string
  readonly ariaLabel?: string
  readonly onClose: () => void
  readonly onMouseEnter?: () => void
  readonly onMouseLeave?: () => void
  readonly children: ReactNode
}

const VIEWPORT_PADDING = 8

export function PortalMenu({
  open,
  anchorEl,
  placement = 'bottom-start',
  gap = 4,
  className,
  ariaLabel,
  onClose,
  onMouseEnter,
  onMouseLeave,
  children,
}: PortalMenuProps): ReactElement | null {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number; ready: boolean }>({
    top: -9999,
    left: -9999,
    ready: false,
  })

  useLayoutEffect(() => {
    if (!open || !anchorEl || typeof window === 'undefined') {
      setPos({ top: -9999, left: -9999, ready: false })
      return
    }

    const updatePosition = (): void => {
      const menuEl = menuRef.current
      if (!menuEl || !anchorEl.isConnected) {
        onClose()
        return
      }
      const rect = anchorEl.getBoundingClientRect()
      const menuRect = menuEl.getBoundingClientRect()
      const vw = window.innerWidth
      const vh = window.innerHeight

      let left = placement === 'bottom-end' ? rect.right - menuRect.width : rect.left
      let top = placement === 'left-start' ? rect.top : rect.bottom + gap
      if (placement === 'left-start') {
        left = rect.left - menuRect.width - gap
        if (left < VIEWPORT_PADDING) left = rect.right + gap
      }
      left = Math.max(VIEWPORT_PADDING, Math.min(left, vw - menuRect.width - VIEWPORT_PADDING))

      if (top + menuRect.height > vh - VIEWPORT_PADDING) {
        const above = rect.top - menuRect.height - gap
        if (placement !== 'left-start' && above >= VIEWPORT_PADDING) {
          top = above
        } else {
          top = Math.max(VIEWPORT_PADDING, vh - menuRect.height - VIEWPORT_PADDING)
        }
      }
      top = Math.max(VIEWPORT_PADDING, top)

      setPos({ top: Math.round(top), left: Math.round(left), ready: true })
    }

    updatePosition()

    const handleScroll = (): void => {
      updatePosition()
    }
    const handleResize = (): void => {
      updatePosition()
    }

    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleResize)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition)
    if (menuRef.current) observer?.observe(menuRef.current)
    observer?.observe(anchorEl)
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleResize)
    }
  }, [open, anchorEl, placement, gap, onClose])

  useEffect(() => {
    if (!open || typeof document === 'undefined') return

    const handlePointerDown = (e: PointerEvent): void => {
      const target = e.target as Node | null
      if (menuRef.current?.contains(target)) return
      if (anchorEl?.contains(target)) return
      onClose()
    }
    const handleKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }

    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [open, anchorEl, onClose])

  if (!open || !anchorEl || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={ariaLabel}
      className={[css.portalMenu, className ?? ''].filter(Boolean).join(' ')}
      style={{
        top: pos.top,
        left: pos.left,
        visibility: pos.ready ? 'visible' : 'hidden',
      }}
      data-text-interaction-exclude=""
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onPointerDown={(e: ReactPointerEvent<HTMLDivElement>) => e.stopPropagation()}
      onClick={(e: ReactMouseEvent<HTMLDivElement>) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  )
}
