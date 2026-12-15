/** Shared overlay sticky handle rail for contiguous multi-select ranges (root and nested container scopes). */
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react'
import { IconDragHandleOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ContextOS.module.css'
import { PortalMenu } from './PortalMenu.tsx'
import type { HoverPreviewIntent, SelectionScope } from './types.ts'

export function selectionScopeKey(scope: SelectionScope): string {
  if (scope.kind === 'root') return 'root'
  const pathSig = scope.containerPath.map((s) => `${s.index}:${s.expectedNodeId}`).join('/')
  return `container:${scope.ownerPlacementId}:${pathSig}`
}

export interface TempSelectionStickyRailProps {
  readonly stageRef: RefObject<HTMLDivElement | null>
  readonly scopeKey: string
  readonly insideContainer?: boolean
  readonly startIndex: number
  readonly endIndex: number
  readonly count: number
  readonly deleteSkipsPinned?: boolean
  readonly pinnedCount: number
  readonly allSelectedDirectlyPinned?: boolean
  readonly busy: boolean
  readonly layoutVersion: string
  readonly onDragStart?: (e: DragEvent<HTMLButtonElement>) => void
  readonly onDragEnd?: () => void
  readonly onHoverIntent: (intent: HoverPreviewIntent) => void
  readonly canSolidify?: boolean
  readonly onSolidify?: () => void
  readonly onSummarize?: () => void
  readonly onTogglePin?: () => void
  readonly onCopy: () => void
  readonly onDelete: () => void
  readonly onClear: () => void
}

const SELECTION_MENU_HOVER_OPEN_MS = 160
const SELECTION_MENU_HOVER_CLOSE_MS = 150

/** Independent overlay sticky handle rail spanning the selected range without remounting child blocks. */
export const TempSelectionStickyRail = memo(function TempSelectionStickyRail({
  stageRef,
  scopeKey,
  insideContainer = false,
  startIndex,
  endIndex,
  count,
  deleteSkipsPinned,
  pinnedCount,
  allSelectedDirectlyPinned = false,
  busy,
  layoutVersion,
  onDragStart,
  onDragEnd,
  onHoverIntent,
  canSolidify = true,
  onSolidify,
  onSummarize,
  onTogglePin,
  onCopy,
  onDelete,
  onClear,
}: TempSelectionStickyRailProps): ReactElement | null {
  const [railRect, setRailRect] = useState<{ top: number; height: number } | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const handleBtnRef = useRef<HTMLButtonElement | null>(null)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const rafMeasureRef = useRef<number | null>(null)

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => () => {
    clearTimers()
    if (rafMeasureRef.current !== null) {
      window.cancelAnimationFrame(rafMeasureRef.current)
      rafMeasureRef.current = null
    }
  }, [clearTimers])

  const closeMenuImmediate = useCallback(() => {
    clearTimers()
    setMenuOpen(false)
    onHoverIntent(null)
  }, [clearTimers, onHoverIntent])

  const openMenuImmediate = useCallback(() => {
    clearTimers()
    setMenuOpen(true)
  }, [clearTimers])

  const scheduleOpenMenu = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    if (menuOpen) return
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
    }
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setMenuOpen(true)
    }, SELECTION_MENU_HOVER_OPEN_MS)
  }, [menuOpen])

  const scheduleCloseMenu = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setMenuOpen(false)
      onHoverIntent(null)
    }, SELECTION_MENU_HOVER_CLOSE_MS)
  }, [onHoverIntent])

  const cancelPendingClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const measureRail = useCallback(() => {
    const stage = stageRef.current
    if (!stage) {
      setRailRect(null)
      return
    }
    const escapedScope = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(scopeKey)
      : scopeKey.replace(/"/g, '\\"')
    const firstEl = stage.querySelector<HTMLElement>(
      `[data-scope-key="${escapedScope}"][data-scope-index="${startIndex}"]`,
    )
    const lastEl = stage.querySelector<HTMLElement>(
      `[data-scope-key="${escapedScope}"][data-scope-index="${endIndex}"]`,
    )
    if (!firstEl || !lastEl) {
      setRailRect(null)
      return
    }
    const stageRect = stage.getBoundingClientRect()
    const firstRect = firstEl.getBoundingClientRect()
    const lastRect = lastEl.getBoundingClientRect()
    const top = Math.max(0, Math.round(firstRect.top - stageRect.top))
    const bottom = Math.round(lastRect.bottom - stageRect.top)
    const height = Math.max(28, bottom - top)
    setRailRect((prev) => (prev && prev.top === top && prev.height === height ? prev : { top, height }))
  }, [stageRef, scopeKey, startIndex, endIndex])

  useLayoutEffect(() => {
    measureRail()
    const stage = stageRef.current
    if (!stage || typeof window === 'undefined') return

    const scheduleMeasure = (): void => {
      if (rafMeasureRef.current !== null) return
      rafMeasureRef.current = window.requestAnimationFrame(() => {
        rafMeasureRef.current = null
        measureRail()
      })
    }

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(scheduleMeasure)
      ro.observe(stage)
    }
    let mo: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined') {
      mo = new MutationObserver(scheduleMeasure)
      mo.observe(stage, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-open', 'style', 'class'] })
    }
    window.addEventListener('resize', scheduleMeasure)
    return () => {
      ro?.disconnect()
      mo?.disconnect()
      window.removeEventListener('resize', scheduleMeasure)
      if (rafMeasureRef.current !== null) {
        window.cancelAnimationFrame(rafMeasureRef.current)
        rafMeasureRef.current = null
      }
    }
  }, [measureRail, stageRef, layoutVersion])

  if (!railRect) return null

  const canDragSelection = Boolean(onDragStart) && !busy

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>): void => {
    if (e.key === 'ArrowDown' || e.key === 'ContextMenu' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      e.stopPropagation()
      openMenuImmediate()
    } else if (e.key === 'Escape' && menuOpen) {
      e.preventDefault()
      e.stopPropagation()
      closeMenuImmediate()
    }
  }

  return (
    <div
      className={[
        css.tempSelectionRail,
        insideContainer ? css.tempSelectionRailInside : '',
      ].filter(Boolean).join(' ')}
      style={{ top: railRect.top, height: railRect.height }}
      data-temp-selection-rail="true"
      data-temp-selection-scope={scopeKey}
      data-text-interaction-exclude=""
      onClick={(e) => e.stopPropagation()}
    >
      <div className={css.tempSelectionSticky}>
        <button
          ref={handleBtnRef}
          type="button"
          className={[
            css.tempSelectionHandleBtn,
            menuOpen ? css.tempSelectionHandleBtnActive : '',
          ].filter(Boolean).join(' ')}
          draggable={canDragSelection}
          aria-label={`已选 ${count} 项${pinnedCount > 0 ? `，含 ${pinnedCount} 项已钉住` : ''}`}
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          title={`已选 ${count} 项${canDragSelection ? ' · 拖动移动' : ''}`}
          onMouseEnter={scheduleOpenMenu}
          onMouseLeave={scheduleCloseMenu}
          onClick={(e) => {
            e.stopPropagation()
            if (menuOpen) closeMenuImmediate()
            else openMenuImmediate()
          }}
          onContextMenu={(e) => {
            e.preventDefault()
            e.stopPropagation()
            if (menuOpen) closeMenuImmediate()
            else openMenuImmediate()
          }}
          onKeyDown={handleKeyDown}
          onDragStart={canDragSelection ? (e) => {
            closeMenuImmediate()
            onDragStart?.(e)
          } : undefined}
          onDragEnd={onDragEnd}
        >
          <IconDragHandleOutlineRegular size={13} />
          <span className={css.tempSelectionCount}>{count}</span>
        </button>

        <PortalMenu
          open={menuOpen}
          anchorEl={handleBtnRef.current}
          placement="bottom-start"
          gap={4}
          ariaLabel="多选操作菜单"
          onClose={closeMenuImmediate}
          onMouseEnter={cancelPendingClose}
          onMouseLeave={scheduleCloseMenu}
        >
          <div className={css.tempSelectionMenuHeader}>
            <span>{insideContainer ? `组内多选 · ${count} 项` : `已选 ${count} 项`}</span>
            {pinnedCount > 0 && (
              <span className={css.pinnedTag}>📌 {pinnedCount}</span>
            )}
          </div>
          <div className={css.handleMenuSep} role="separator" />
          {canSolidify && onSolidify && (
            <button
              type="button"
              role="menuitem"
              className={`${css.handleMenuItem} ${css.handleMenuItemPrimary}`}
              disabled={busy}
              onMouseEnter={() => onHoverIntent('group')}
              onMouseLeave={() => onHoverIntent(null)}
              onClick={() => {
                closeMenuImmediate()
                onSolidify()
              }}
            >
              {insideContainer ? '⊞ 打包为子组' : '⊞ 打包为组'}
            </button>
          )}
          {onSummarize && (
            <button
              type="button"
              role="menuitem"
              className={`${css.handleMenuItem} ${css.handleMenuItemWarn}`}
              disabled={busy}
              onMouseEnter={() => onHoverIntent('summarize')}
              onMouseLeave={() => onHoverIntent(null)}
              onClick={() => {
                closeMenuImmediate()
                onSummarize()
              }}
            >
              ✦ 压缩
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={css.handleMenuItem}
            disabled={busy}
            onClick={() => {
              closeMenuImmediate()
              onCopy()
            }}
          >
            ⧉ 复制
          </button>
          {onTogglePin && (
            <button
              type="button"
              role="menuitem"
              className={css.handleMenuItem}
              disabled={busy}
              onClick={() => {
                closeMenuImmediate()
                onTogglePin()
              }}
            >
              {allSelectedDirectlyPinned ? '📌 取消钉住' : '📌 钉住'}
            </button>
          )}
          <button
            type="button"
            role="menuitem"
            className={`${css.handleMenuItem} ${css.handleMenuItemDanger}`}
            disabled={busy}
            onMouseEnter={() => onHoverIntent('delete')}
            onMouseLeave={() => onHoverIntent(null)}
            onClick={() => {
              closeMenuImmediate()
              onDelete()
            }}
          >
            <span>✕ 删除</span>
            {deleteSkipsPinned && pinnedCount > 0 && (
              <span className={css.handleMenuMeta}>跳过 {pinnedCount} 📌</span>
            )}
          </button>
          <div className={css.handleMenuSep} role="separator" />
          <button
            type="button"
            role="menuitem"
            className={css.handleMenuItem}
            onClick={() => {
              closeMenuImmediate()
              onClear()
            }}
          >
            取消选择
          </button>
        </PortalMenu>
      </div>
    </div>
  )
})
