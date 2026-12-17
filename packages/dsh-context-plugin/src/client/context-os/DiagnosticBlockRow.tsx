import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import {
  IconDragHandleOutlineRegular,
  IconTrashOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { PortalMenu } from './PortalMenu.tsx'
import css from './ContextOS.module.css'

export interface DiagnosticBlockRowProps {
  readonly occurrenceKey: string
  readonly dismissKey: string
  readonly kindLabel: string
  readonly onDismiss: (dismissKey: string) => void
  readonly children: ReactNode
}

const MENU_OPEN_DELAY_MS = 120
const MENU_CLOSE_DELAY_MS = 180

/**
 * Wraps runtime diagnostic rows (turn-error, model-retry, turn-max-tokens)
 * with a native ContextOS left handle (with Delete menu) and a hover Delete action
 * so users can clean up stale error/retry banners cleanly.
 */
export function DiagnosticBlockRow({
  occurrenceKey,
  dismissKey,
  kindLabel,
  onDismiss,
  children,
}: DiagnosticBlockRowProps): ReactElement {
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuAnchorEl, setMenuAnchorEl] = useState<HTMLElement | null>(null)
  const [deleteHover, setDeleteHover] = useState(false)
  const openTimerRef = useRef<number | null>(null)
  const closeTimerRef = useRef<number | null>(null)

  const clearTimers = useCallback((): void => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  useEffect(() => clearTimers, [clearTimers])

  const scheduleOpen = useCallback((anchor: HTMLElement): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
    setMenuAnchorEl(anchor)
    if (menuOpen) return
    if (openTimerRef.current !== null) window.clearTimeout(openTimerRef.current)
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null
      setMenuOpen(true)
    }, MENU_OPEN_DELAY_MS)
  }, [menuOpen])

  const scheduleClose = useCallback((): void => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current)
      openTimerRef.current = null
    }
    if (closeTimerRef.current !== null) window.clearTimeout(closeTimerRef.current)
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setMenuOpen(false)
    }, MENU_CLOSE_DELAY_MS)
  }, [])

  const cancelPendingClose = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const closeImmediate = useCallback((): void => {
    clearTimers()
    setMenuOpen(false)
  }, [clearTimers])

  const handleDismiss = useCallback((): void => {
    closeImmediate()
    onDismiss(dismissKey)
  }, [closeImmediate, dismissKey, onDismiss])

  return (
    <div
      className={[
        css.blockItem,
        css.blockItemWithRail,
        css.diagnosticBlockItem,
      ].join(' ')}
      data-context-block={occurrenceKey}
      data-diagnostic-block={dismissKey}
    >
      <div
        className={[
          css.handleRail,
          menuOpen ? css.handleRailOpen : '',
        ].filter(Boolean).join(' ')}
        data-handle-rail="true"
        data-handle-retained={menuOpen ? 'true' : undefined}
        data-text-interaction-exclude=""
      >
        <div className={css.handleSticky} data-handle-bridge="true">
          <button
            type="button"
            className={[
              css.handleBtn,
              menuOpen ? css.handleBtnActive : '',
            ].filter(Boolean).join(' ')}
            aria-label={`${kindLabel}操作`}
            aria-expanded={menuOpen}
            title={`${kindLabel}操作（可删除）`}
            onMouseEnter={(e) => scheduleOpen(e.currentTarget)}
            onMouseLeave={scheduleClose}
            onClick={(e) => {
              e.stopPropagation()
              setMenuAnchorEl(e.currentTarget)
              clearTimers()
              setMenuOpen((prev) => !prev)
            }}
          >
            <IconDragHandleOutlineRegular size={14} />
          </button>
        </div>
      </div>

      <PortalMenu
        open={menuOpen}
        anchorEl={menuAnchorEl}
        placement="left-start"
        gap={4}
        className={css.handleActions ?? ''}
        ariaLabel={`${kindLabel}操作`}
        onClose={closeImmediate}
        onMouseEnter={cancelPendingClose}
        onMouseLeave={scheduleClose}
      >
        <div className={css.handleIcons} onFocus={cancelPendingClose}>
          <Tooltip label={`删除此${kindLabel}（仅在当前浏览器隐藏）`} side="bottom">
            <button
              type="button"
              className={`${css.handleIconBtn} ${css.diagnosticDeleteBtn}`}
              aria-label={`删除此${kindLabel}（仅在当前浏览器隐藏）`}
              onMouseEnter={() => setDeleteHover(true)}
              onMouseLeave={() => setDeleteHover(false)}
              onClick={(e) => {
                e.stopPropagation()
                handleDismiss()
              }}
            >
              <IconTrashOutlineRegular size={15} />
            </button>
          </Tooltip>
        </div>
      </PortalMenu>

      <div className={`${css.blockBody} ${css.diagnosticBlockBody}`}>
        {children}
        <div className={css.diagnosticInlineActions} data-text-interaction-exclude="">
          <Tooltip label={`删除此${kindLabel}（仅在当前浏览器隐藏）`} side="bottom">
            <button
              type="button"
              className={css.diagnosticInlineDeleteBtn}
              aria-label={`删除此${kindLabel}（仅在当前浏览器隐藏）`}
              data-diagnostic-delete=""
              onMouseEnter={() => setDeleteHover(true)}
              onMouseLeave={() => setDeleteHover(false)}
              onClick={(e) => {
                e.stopPropagation()
                handleDismiss()
              }}
            >
              <IconTrashOutlineRegular size={14} />
            </button>
          </Tooltip>
        </div>
        {deleteHover && <div className={`${css.selectionOverlay} ${css.previewDelete}`} aria-hidden="true" />}
      </div>
    </div>
  )
}
