/**
 * ContextOS action cluster:
 * - 'fragment' (U3): inline Copy + Edit + Delete shown together on row hover/focus (Copy-only when read-only).
 * - 'message' (U3/U4/U5): standalone Edit button (always visible when requested) with a zero-layout-space
 *   portal floating Delete button that pops to the right (user) or vertically above/below (assistant)
 *   with an unbroken hit-bridge and automatic edge flip.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import { createPortal } from 'react-dom'
import {
  IconCopyOutlineRegular,
  IconEditOutlineRegular,
  IconTrashOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { useHostKit } from './host-kit.tsx'
import css from './ContextOS.module.css'

export type DeletePopoverPlacement = 'right' | 'vertical'
type ResolvedDeleteSide = 'right' | 'top' | 'bottom'

export interface EditActionClusterProps {
  /**
   * 'message' = user message / final assistant reply (already has native copy button -> Edit + floating Delete).
   * 'fragment' = general context fragments (inline Copy + Edit + Delete shown together).
   */
  readonly variant: 'message' | 'fragment'
  /** 'row' = 24px compact row icon size; 'action' = 28px MessageIconActions size. */
  readonly size?: 'row' | 'action'
  /** Whether edit & delete are currently permitted (false when running/read-only/implicit). */
  readonly editable: boolean
  /** Whether delete is supported on this occurrence. */
  readonly canDelete: boolean
  /** Whether copy is supported on this occurrence (default true for 'fragment'). */
  readonly canCopy?: boolean
  /** Keep the Edit button visible at rest without waiting for parent hover (U3). */
  readonly alwaysVisible?: boolean
  /** Preferred direction for the floating Delete popover in 'message' variant (U4='right', U5='vertical'). */
  readonly deletePlacement?: DeletePopoverPlacement
  readonly busy?: boolean
  readonly editLabel?: string
  readonly copyLabel?: string
  readonly deleteLabel?: string
  readonly onEdit?: () => void
  readonly onCopy?: () => void
  readonly onDelete?: () => void
  readonly onHoverEdit?: (hovering: boolean) => void
  readonly onHoverDelete?: (hovering: boolean) => void
}

const POPOVER_CLOSE_DELAY_MS = 140
const POPOVER_GAP_PX = 4
const VIEWPORT_PADDING_PX = 8
const TOP_FLOATING_BAR_CLEARANCE_PX = 44

function findScrollBoundaries(el: HTMLElement): readonly DOMRect[] {
  const rects: DOMRect[] = []
  let cur: HTMLElement | null = el.parentElement
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur)
    const ox = style.overflowX
    const oy = style.overflowY
    if (
      ox === 'clip'
      || ox === 'hidden'
      || ox === 'auto'
      || ox === 'scroll'
      || oy === 'clip'
      || oy === 'hidden'
      || oy === 'auto'
      || oy === 'scroll'
      || cur.hasAttribute('data-conversation-scroll')
    ) {
      const rect = cur.getBoundingClientRect()
      if (rect.width > 0 && rect.height > 0) {
        rects.push(rect)
      }
    }
    cur = cur.parentElement
  }
  return rects
}

export function EditActionCluster({
  variant,
  size = 'row',
  editable,
  canDelete,
  canCopy = variant === 'fragment',
  alwaysVisible = false,
  deletePlacement = 'right',
  busy = false,
  editLabel = '编辑',
  copyLabel = '复制片段',
  deleteLabel = '删除',
  onEdit,
  onCopy,
  onDelete,
  onHoverEdit,
  onHoverDelete,
}: EditActionClusterProps): ReactElement | null {
  const { messageIconActions: actionCss } = useHostKit().styles
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [popoverPos, setPopoverPos] = useState<{
    top: number
    left: number
    side: ResolvedDeleteSide
    ready: boolean
  }>({ top: -9999, left: -9999, side: deletePlacement === 'vertical' ? 'top' : 'right', ready: false })

  const editBtnRef = useRef<HTMLButtonElement | null>(null)
  const deleteBtnRef = useRef<HTMLButtonElement | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const hoverEditRef = useRef(false)
  const hoverDeleteRef = useRef(false)
  const onHoverEditRef = useRef(onHoverEdit)
  const onHoverDeleteRef = useRef(onHoverDelete)
  onHoverEditRef.current = onHoverEdit
  onHoverDeleteRef.current = onHoverDelete
  const suppressNextFocusOpenRef = useRef(false)

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const setEditHover = useCallback((hovering: boolean) => {
    if (hoverEditRef.current === hovering) return
    hoverEditRef.current = hovering
    onHoverEditRef.current?.(hovering)
  }, [])

  const setDeleteHover = useCallback((hovering: boolean) => {
    if (hoverDeleteRef.current === hovering) return
    hoverDeleteRef.current = hovering
    onHoverDeleteRef.current?.(hovering)
  }, [])

  // Only clear active hover previews on actual unmount (never on callback identity churn).
  useEffect(() => () => {
    clearCloseTimer()
    if (hoverEditRef.current) {
      hoverEditRef.current = false
      onHoverEditRef.current?.(false)
    }
    if (hoverDeleteRef.current) {
      hoverDeleteRef.current = false
      onHoverDeleteRef.current?.(false)
    }
  }, [clearCloseTimer])

  const openDeletePopover = useCallback(() => {
    clearCloseTimer()
    setDeleteOpen(true)
  }, [clearCloseTimer])

  const closeDeleteImmediate = useCallback(() => {
    clearCloseTimer()
    setDeleteOpen(false)
    setDeleteHover(false)
  }, [clearCloseTimer, setDeleteHover])

  const scheduleCloseDelete = useCallback(() => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setDeleteOpen(false)
      setDeleteHover(false)
    }, POPOVER_CLOSE_DELAY_MS)
  }, [clearCloseTimer, setDeleteHover])

  const showFloatingDelete = variant === 'message' && editable && canDelete && Boolean(onDelete)

  useLayoutEffect(() => {
    if (!deleteOpen || !showFloatingDelete || typeof window === 'undefined') {
      setPopoverPos((prev) => (prev.ready ? { ...prev, ready: false } : prev))
      return
    }
    const anchor = editBtnRef.current
    if (!anchor) return

    const updatePosition = (): void => {
      if (!anchor.isConnected) {
        closeDeleteImmediate()
        return
      }
      const rect = anchor.getBoundingClientRect()
      const popEl = popoverRef.current
      const btnSize = size === 'action' ? 28 : 24
      const measuredW = popEl ? popEl.getBoundingClientRect().width : btnSize + POPOVER_GAP_PX
      const measuredH = popEl ? popEl.getBoundingClientRect().height : btnSize + POPOVER_GAP_PX
      const btnW = Math.max(btnSize, measuredW - (deletePlacement === 'right' ? POPOVER_GAP_PX : 0))
      const btnH = Math.max(btnSize, measuredH - (deletePlacement === 'vertical' ? POPOVER_GAP_PX : 0))

      const vw = window.innerWidth
      const vh = window.innerHeight
      const scrollBoundaries = findScrollBoundaries(anchor)
      const scrollRect = scrollBoundaries[0] ?? null

      // Close popover automatically when the anchor scrolls completely outside the viewport or any clipping scroll ancestor.
      if (rect.width > 0 && rect.height > 0) {
        let visibleLeft = 0
        let visibleTop = 0
        let visibleRight = vw
        let visibleBottom = vh
        for (const boundary of scrollBoundaries) {
          visibleLeft = Math.max(visibleLeft, boundary.left)
          visibleTop = Math.max(visibleTop, boundary.top)
          visibleRight = Math.min(visibleRight, boundary.right)
          visibleBottom = Math.min(visibleBottom, boundary.bottom)
        }
        const anchorOutOfView =
          visibleRight <= visibleLeft
          || visibleBottom <= visibleTop
          || rect.bottom <= visibleTop
          || rect.top >= visibleBottom
          || rect.right <= visibleLeft
          || rect.left >= visibleRight
        if (anchorOutOfView) {
          closeDeleteImmediate()
          return
        }
      }
      const rightLimit = Math.min(
        vw - VIEWPORT_PADDING_PX,
        scrollRect && scrollRect.width > 0 ? scrollRect.right - 4 : vw - VIEWPORT_PADDING_PX,
      )
      const topLimit = Math.max(
        VIEWPORT_PADDING_PX,
        scrollRect && scrollRect.height > 0 ? scrollRect.top + TOP_FLOATING_BAR_CLEARANCE_PX : VIEWPORT_PADDING_PX,
      )
      const bottomLimit = Math.min(
        vh - VIEWPORT_PADDING_PX,
        scrollRect && scrollRect.height > 0 ? scrollRect.bottom - 4 : vh - VIEWPORT_PADDING_PX,
      )

      let side: ResolvedDeleteSide
      let left: number
      let top: number

      if (deletePlacement === 'right') {
        const rightNeeded = rect.right + POPOVER_GAP_PX + btnW
        if (rightNeeded <= rightLimit) {
          side = 'right'
          left = rect.right
          top = rect.top + (rect.height - btnH) / 2
        } else if (rect.top - POPOVER_GAP_PX - btnH >= topLimit) {
          side = 'top'
          left = rect.left + (rect.width - btnW) / 2
          top = rect.top - POPOVER_GAP_PX - btnH
        } else {
          side = 'bottom'
          left = rect.left + (rect.width - btnW) / 2
          top = rect.bottom
        }
      } else {
        // Default vertical above Edit button; flip below if top space is insufficient.
        if (rect.top - POPOVER_GAP_PX - btnH >= topLimit) {
          side = 'top'
          left = rect.left + (rect.width - btnW) / 2
          top = rect.top - POPOVER_GAP_PX - btnH
        } else if (rect.bottom + POPOVER_GAP_PX + btnH <= bottomLimit) {
          side = 'bottom'
          left = rect.left + (rect.width - btnW) / 2
          top = rect.bottom
        } else {
          side = 'top'
          left = rect.left + (rect.width - btnW) / 2
          top = Math.max(VIEWPORT_PADDING_PX, rect.top - POPOVER_GAP_PX - btnH)
        }
      }

      left = Math.max(VIEWPORT_PADDING_PX, Math.min(left, vw - btnW - POPOVER_GAP_PX - VIEWPORT_PADDING_PX))
      top = Math.max(VIEWPORT_PADDING_PX, Math.min(top, vh - btnH - POPOVER_GAP_PX - VIEWPORT_PADDING_PX))

      setPopoverPos({
        top: Math.round(top),
        left: Math.round(left),
        side,
        ready: true,
      })
    }

    updatePosition()
    window.addEventListener('scroll', updatePosition, true)
    window.addEventListener('resize', updatePosition)
    return () => {
      window.removeEventListener('scroll', updatePosition, true)
      window.removeEventListener('resize', updatePosition)
    }
  }, [deleteOpen, showFloatingDelete, deletePlacement, size, closeDeleteImmediate])

  useEffect(() => {
    if (!deleteOpen || typeof document === 'undefined') return
    const handlePointerDown = (e: PointerEvent): void => {
      const target = e.target as Node | null
      if (popoverRef.current?.contains(target)) return
      if (editBtnRef.current?.contains(target)) return
      closeDeleteImmediate()
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
    }
  }, [deleteOpen, closeDeleteImmediate])

  const iconSize = size === 'action' ? 15 : 14
  const baseBtnClass = size === 'action' ? actionCss.action : css.rowIconBtn

  // Read-only / running / implicit fallback: preserve pure-icon copy for fragments so copy is never lost.
  if (!editable) {
    if (variant === 'fragment' && canCopy && onCopy) {
      return (
        <div
          className={[
            css.editCluster,
            css.editClusterInline,
            !alwaysVisible ? css.editClusterHoverOwner : '',
          ].filter(Boolean).join(' ')}
          data-edit-cluster="readonly-copy"
          data-text-interaction-exclude=""
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip label={copyLabel} side="bottom">
            <button
              type="button"
              className={baseBtnClass}
              aria-label={copyLabel}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation()
                onCopy()
              }}
            >
              <IconCopyOutlineRegular size={iconSize} />
            </button>
          </Tooltip>
        </div>
      )
    }
    return null
  }

  // U3: Fragment variant renders Copy + Edit + Delete together inline on row hover/focus (no 2-stage hover).
  if (variant === 'fragment') {
    const showCopy = canCopy && Boolean(onCopy)
    const showDelete = canDelete && Boolean(onDelete)
    return (
      <div
        className={[
          css.editCluster,
          css.editClusterInline,
          size === 'action' ? css.editClusterAction : css.editClusterRow,
          !alwaysVisible ? css.editClusterHoverOwner : '',
        ].filter(Boolean).join(' ')}
        data-edit-cluster="fragment"
        data-text-interaction-exclude=""
        onClick={(e) => e.stopPropagation()}
      >
        {showCopy && (
          <Tooltip label={copyLabel} side="bottom">
            <button
              type="button"
              className={baseBtnClass}
              aria-label={copyLabel}
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation()
                onCopy?.()
              }}
            >
              <IconCopyOutlineRegular size={iconSize} />
            </button>
          </Tooltip>
        )}

        <Tooltip label={editLabel} side="bottom">
          <button
            type="button"
            className={baseBtnClass}
            aria-label={editLabel}
            disabled={busy}
            onMouseEnter={() => setEditHover(true)}
            onMouseLeave={() => setEditHover(false)}
            onFocus={() => setEditHover(true)}
            onBlur={() => setEditHover(false)}
            onClick={(e) => {
              e.stopPropagation()
              setEditHover(false)
              onEdit?.()
            }}
          >
            <IconEditOutlineRegular size={iconSize} />
          </button>
        </Tooltip>

        {showDelete && (
          <Tooltip label={deleteLabel} side="bottom">
            <button
              type="button"
              className={[baseBtnClass, css.editWingDanger].join(' ')}
              aria-label={deleteLabel}
              disabled={busy}
              onMouseEnter={() => setDeleteHover(true)}
              onMouseLeave={() => setDeleteHover(false)}
              onFocus={() => setDeleteHover(true)}
              onBlur={() => setDeleteHover(false)}
              onClick={(e) => {
                e.stopPropagation()
                setDeleteHover(false)
                onDelete?.()
              }}
            >
              <IconTrashOutlineRegular size={iconSize} />
            </button>
          </Tooltip>
        )}
      </div>
    )
  }

  // U3 / U4 / U5: Message variant — standalone Edit button + zero-space portal floating Delete popover.
  const handleEditKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'Escape' && deleteOpen) {
      e.preventDefault()
      e.stopPropagation()
      closeDeleteImmediate()
      return
    }
    if (!showFloatingDelete) return
    const wantsDeleteFocus =
      (deletePlacement === 'right' && (e.key === 'ArrowRight' || e.key === 'ArrowUp'))
      || (deletePlacement === 'vertical' && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
    if (wantsDeleteFocus) {
      e.preventDefault()
      e.stopPropagation()
      openDeletePopover()
      window.requestAnimationFrame(() => {
        deleteBtnRef.current?.focus()
      })
    }
  }

  const handleDeleteKeyDown = (e: KeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      suppressNextFocusOpenRef.current = true
      closeDeleteImmediate()
      editBtnRef.current?.focus()
      if (suppressNextFocusOpenRef.current) {
        queueMicrotask(() => {
          suppressNextFocusOpenRef.current = false
        })
      }
    }
  }

  const popoverSideClass =
    popoverPos.side === 'top'
      ? css.deleteFloatBridgeBottom
      : popoverPos.side === 'bottom'
        ? css.deleteFloatBridgeTop
        : css.deleteFloatBridgeLeft

  return (
    <div
      className={[
        css.editCluster,
        size === 'action' ? css.editClusterAction : css.editClusterRow,
        !alwaysVisible ? css.editClusterHoverOwner : '',
        deleteOpen ? css.editClusterOpen : '',
      ].filter(Boolean).join(' ')}
      data-edit-cluster="message"
      data-always-visible={alwaysVisible ? 'true' : undefined}
      data-delete-placement={deletePlacement}
      data-wings-open={deleteOpen ? 'true' : undefined}
      data-text-interaction-exclude=""
      onMouseEnter={showFloatingDelete ? openDeletePopover : undefined}
      onMouseLeave={showFloatingDelete ? scheduleCloseDelete : undefined}
      onFocus={showFloatingDelete ? () => {
        if (suppressNextFocusOpenRef.current) {
          suppressNextFocusOpenRef.current = false
          return
        }
        openDeletePopover()
      } : undefined}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null
        if (!e.currentTarget.contains(next) && !popoverRef.current?.contains(next)) {
          scheduleCloseDelete()
        }
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <Tooltip label={editLabel} side="bottom">
        <button
          ref={editBtnRef}
          type="button"
          className={baseBtnClass}
          aria-label={editLabel}
          disabled={busy}
          onMouseEnter={() => setEditHover(true)}
          onMouseLeave={() => setEditHover(false)}
          onFocus={() => setEditHover(true)}
          onBlur={() => setEditHover(false)}
          onKeyDown={handleEditKeyDown}
          onClick={(e) => {
            e.stopPropagation()
            setEditHover(false)
            closeDeleteImmediate()
            onEdit?.()
          }}
        >
          <IconEditOutlineRegular size={iconSize} />
        </button>
      </Tooltip>

      {showFloatingDelete && deleteOpen && typeof document !== 'undefined' && createPortal(
        <div
          ref={popoverRef}
          className={[css.deleteFloatPortal, popoverSideClass].join(' ')}
          style={{
            top: popoverPos.top,
            left: popoverPos.left,
            visibility: popoverPos.ready ? 'visible' : 'hidden',
          }}
          data-delete-popover="true"
          data-delete-side={popoverPos.side}
          data-text-interaction-exclude=""
          onMouseEnter={openDeletePopover}
          onMouseLeave={scheduleCloseDelete}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <Tooltip label={deleteLabel} side={popoverPos.side === 'top' ? 'top' : 'bottom'}>
            <button
              ref={deleteBtnRef}
              type="button"
              className={[baseBtnClass, css.deleteFloatBtn, css.editWingDanger].join(' ')}
              aria-label={deleteLabel}
              disabled={busy}
              onMouseEnter={() => setDeleteHover(true)}
              onMouseLeave={() => setDeleteHover(false)}
              onFocus={() => {
                openDeletePopover()
                setDeleteHover(true)
              }}
              onBlur={(e) => {
                setDeleteHover(false)
                const next = e.relatedTarget as Node | null
                if (!popoverRef.current?.contains(next) && !editBtnRef.current?.contains(next)) {
                  scheduleCloseDelete()
                }
              }}
              onKeyDown={handleDeleteKeyDown}
              onClick={(e) => {
                e.stopPropagation()
                closeDeleteImmediate()
                onDelete?.()
              }}
            >
              <IconTrashOutlineRegular size={iconSize} />
            </button>
          </Tooltip>
        </div>,
        document.body,
      )}
    </div>
  )
}
