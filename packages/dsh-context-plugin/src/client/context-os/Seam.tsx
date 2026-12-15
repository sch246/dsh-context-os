import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
} from 'react'
import { IconTrashOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ContextNodeKind } from './types.ts'
import { PortalMenu } from './PortalMenu.tsx'
import css from './ContextOS.module.css'

export interface SeamProps {
  seamIndex: number
  /** Top-level placementId immediately above this seam, or null for the very top seam. */
  afterPlacementId: string | null
  /** Positioning mode inside a block row: top edge ('before'), bottom edge ('after'), or 'inline' (empty container fallback). */
  position?: 'before' | 'after' | 'inline'
  /** If inside a container group, scopes range selection and insertion to that container's direct children. */
  insideContainer?: boolean
  /** Optional scope identifier for debugging/testing ('root' or container scope key). */
  scopeKey?: string
  /** Optional container title used in drag-drop target hint badge. */
  containerTitle?: string
  /** Optional custom drag-drop target hint badge text. */
  dropLabel?: string
  /** Explicit flag for the bottom-most seam (hides select-below). */
  isLast?: boolean
  hasClipboard: boolean
  isDragActive?: boolean
  isDragInRange?: boolean
  isActiveTarget?: boolean
  /** Whether this seam is the current Shift+Click anchor seam. */
  isAnchor?: boolean
  disabled?: boolean
  onHoverSeam?: (seamIndex: number | null, deleteSide?: 'above' | 'below') => void
  onSeamPointerDown?: (seamIndex: number, e: PointerEvent<HTMLDivElement>) => void
  onSeamDragStart?: (seamIndex: number, clientY: number, pointerId: number) => void
  onSeamPointerMove?: (seamIndex: number, clientY: number) => void
  onSeamPointerEnd?: (seamIndex: number, cancelled: boolean, clientY?: number) => void
  onSeamDragEnter?: (seamIndex: number) => void
  onSeamClick?: (seamIndex: number, e: MouseEvent<HTMLDivElement>) => void
  onDeleteSide?: (seamIndex: number, side: 'above' | 'below') => void
  onSelectAbove?: (seamIndex: number) => void
  onSelectBelow?: (seamIndex: number) => void
  onInsert?: (kind: ContextNodeKind) => void
  onPaste?: () => void
  canAcceptDrop?: () => boolean
  onDropReorder?: (e: DragEvent<HTMLDivElement>) => void
}

interface InsertMenuOption {
  readonly kind: ContextNodeKind
  readonly label: string
  readonly badge: string
}

const INSERT_OPTIONS: readonly InsertMenuOption[] = [
  { kind: 'user', label: '用户消息', badge: 'User' },
  { kind: 'assistant', label: '助手消息', badge: 'Assistant' },
  { kind: 'reasoning', label: '思考过程', badge: 'Think' },
  { kind: 'tool-pair', label: '工具调用', badge: 'Tool' },
  { kind: 'context', label: '上下文注入', badge: 'Context' },
  { kind: 'file-ref', label: '文件引用', badge: 'File' },
]

const MENU_CLOSE_DELAY_MS = 140
const HOVER_CONTROLS_DELAY_MS = 500
const DRAG_THRESHOLD_PX = 4

export function Seam({
  seamIndex,
  afterPlacementId,
  position = 'before',
  insideContainer = false,
  scopeKey,
  containerTitle,
  dropLabel,
  isLast = false,
  hasClipboard,
  isDragActive = false,
  isDragInRange = false,
  isActiveTarget = false,
  isAnchor = false,
  disabled = false,
  onHoverSeam,
  onSeamPointerDown,
  onSeamDragStart,
  onSeamPointerMove,
  onSeamPointerEnd,
  onSeamDragEnter,
  onSeamClick,
  onDeleteSide,
  onSelectAbove,
  onSelectBelow,
  onInsert,
  onPaste,
  canAcceptDrop,
  onDropReorder,
}: SeamProps): ReactElement {
  const [hovered, setHovered] = useState(false)
  const [hoverControlsReady, setHoverControlsReady] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [dropOver, setDropOver] = useState(false)
  const [isNarrowSeam, setIsNarrowSeam] = useState(false)
  const seamRef = useRef<HTMLDivElement | null>(null)
  const plusBtnRef = useRef<HTMLButtonElement | null>(null)
  const closeTimerRef = useRef<number | null>(null)
  const hoverRevealTimerRef = useRef<number | null>(null)
  const activePointerRef = useRef<{
    pointerId: number
    startY: number
    dragged: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)
  const onSeamPointerEndRef = useRef(onSeamPointerEnd)
  const seamIndexRef = useRef(seamIndex)
  onSeamPointerEndRef.current = onSeamPointerEnd
  seamIndexRef.current = seamIndex

  const clearCloseTimer = useCallback((): void => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = null
    }
  }, [])

  const clearHoverRevealTimer = useCallback((): void => {
    if (hoverRevealTimerRef.current !== null) {
      window.clearTimeout(hoverRevealTimerRef.current)
      hoverRevealTimerRef.current = null
    }
  }, [])

  // Only cancel an active drag on actual unmount — never when parent re-renders pass a fresh callback (U9).
  useEffect(() => {
    return () => {
      clearCloseTimer()
      clearHoverRevealTimer()
      if (activePointerRef.current !== null) {
        activePointerRef.current = null
        onSeamPointerEndRef.current?.(seamIndexRef.current, true)
      }
    }
  }, [clearCloseTimer, clearHoverRevealTimer])

  useEffect(() => {
    if ((disabled || isDragActive) && menuOpen) {
      clearCloseTimer()
      setMenuOpen(false)
    }
  }, [clearCloseTimer, disabled, isDragActive, menuOpen])

  const canSelectAbove = seamIndex > 0 && Boolean(onSelectAbove)
  const canSelectBelow = !isLast && Boolean(onSelectBelow)
  const canInsertOrPaste = Boolean(onInsert) || Boolean(onPaste)
  const hasAnyControls = canSelectAbove || canSelectBelow || canInsertOrPaste
  const wantHoverControls = !disabled && !isDragActive && hasAnyControls && (hovered || isActiveTarget)

  // Delay revealing the three seam controls (↑ / + / ↓) by 500ms of continuous hover to prevent accidental clicks,
  // while keeping immediate seam highlight, drag-selection, drop-reorder, and Shift-click unaffected.
  useEffect(() => {
    clearHoverRevealTimer()
    if (!wantHoverControls) {
      setHoverControlsReady(false)
      return
    }
    if (hoverControlsReady) return
    hoverRevealTimerRef.current = window.setTimeout(() => {
      hoverRevealTimerRef.current = null
      setHoverControlsReady(true)
    }, HOVER_CONTROLS_DELAY_MS)
    return () => {
      clearHoverRevealTimer()
    }
  }, [wantHoverControls, hoverControlsReady, clearHoverRevealTimer])

  const openMenu = useCallback((): void => {
    if (disabled || isDragActive) return
    clearCloseTimer()
    const width = seamRef.current?.getBoundingClientRect().width ?? 0
    setIsNarrowSeam(width > 0 && width <= 180)
    setMenuOpen(true)
  }, [clearCloseTimer, disabled, isDragActive])

  const closeMenuImmediate = useCallback((): void => {
    clearCloseTimer()
    setMenuOpen(false)
  }, [clearCloseTimer])

  const scheduleCloseMenu = useCallback((): void => {
    clearCloseTimer()
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null
      setMenuOpen(false)
    }, MENU_CLOSE_DELAY_MS)
  }, [clearCloseTimer])

  const isInteractive =
    !disabled &&
    Boolean(onSeamPointerDown || onSeamDragStart || onSeamClick)
  const showControls = !disabled && !isDragActive && hasAnyControls && (hoverControlsReady || menuOpen)

  const handlePointerEnter = (): void => {
    if (disabled) return
    setHovered(true)
    onHoverSeam?.(seamIndex)
    onSeamDragEnter?.(seamIndex)
  }

  const handlePointerLeave = (): void => {
    clearHoverRevealTimer()
    setHoverControlsReady(false)
    setHovered(false)
    onHoverSeam?.(null)
    if (menuOpen) {
      scheduleCloseMenu()
    }
  }

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>): void => {
    if (disabled || e.button !== 0) return
    if (e.shiftKey) {
      e.preventDefault()
      return
    }
    if (!onSeamPointerDown && !onSeamDragStart) return
    clearHoverRevealTimer()
    setHoverControlsReady(false)
    closeMenuImmediate()
    e.preventDefault()
    e.stopPropagation()
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Synthetic pointer events may not support capture
    }
    activePointerRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      dragged: false,
    }
    suppressClickRef.current = false
    onSeamPointerDown?.(seamIndex, e)
    onSeamDragStart?.(seamIndex, e.clientY, e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>): void => {
    const active = activePointerRef.current
    if (!active || active.pointerId !== e.pointerId) return
    e.stopPropagation()
    if (!active.dragged && Math.abs(e.clientY - active.startY) >= DRAG_THRESHOLD_PX) {
      active.dragged = true
      closeMenuImmediate()
    }
    onSeamPointerMove?.(seamIndex, e.clientY)
  }

  const finishPointer = (e: PointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const active = activePointerRef.current
    if (!active || active.pointerId !== e.pointerId) return
    e.stopPropagation()
    if (active.dragged) {
      suppressClickRef.current = true
    }
    activePointerRef.current = null
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
    } catch {
      // Ignore release errors
    }
    onSeamPointerEnd?.(seamIndex, cancelled, e.clientY)
  }

  const handleClick = (e: MouseEvent<HTMLDivElement>): void => {
    e.stopPropagation()
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (disabled) return
    onSeamClick?.(seamIndex, e)
  }

  const handleDragOver = (e: DragEvent<HTMLDivElement>): void => {
    if (disabled || !onDropReorder) return
    if (canAcceptDrop && !canAcceptDrop()) {
      e.dataTransfer.dropEffect = 'none'
      if (dropOver) setDropOver(false)
      return
    }
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'move'
    if (!dropOver) {
      setDropOver(true)
    }
    onHoverSeam?.(seamIndex)
  }

  const handleDragLeave = (e: DragEvent<HTMLDivElement>): void => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setDropOver(false)
    }
  }

  const handleDrop = (e: DragEvent<HTMLDivElement>): void => {
    if (disabled || !onDropReorder) return
    if (canAcceptDrop && !canAcceptDrop()) {
      setDropOver(false)
      return
    }
    e.preventDefault()
    e.stopPropagation()
    setDropOver(false)
    onDropReorder(e)
  }

  const handleMenuKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && menuOpen) {
      e.preventDefault()
      e.stopPropagation()
      closeMenuImmediate()
      plusBtnRef.current?.focus()
    }
  }

  const positionClass =
    position === 'after'
      ? css.seamAfter
      : position === 'inline'
        ? css.seamInline
        : css.seamBefore

  const rootClassName = [
    css.seam,
    positionClass,
    isInteractive ? css.seamInteractive : '',
    hovered ? css.seamHovered : '',
    menuOpen ? css.seamMenuOpen : '',
    isActiveTarget ? css.seamActiveTarget : '',
    isAnchor ? css.seamAnchor : '',
    isDragActive ? css.seamDragActive : '',
    isDragInRange ? css.seamDragInRange : '',
    dropOver ? css.seamDropTarget : '',
    disabled ? css.seamDisabled : '',
  ]
    .filter(Boolean)
    .join(' ')

  const resolvedDropLabel =
    dropLabel ??
    (insideContainer
      ? `移入「${containerTitle?.trim() || '组'}」内`
      : '移动到此处')

  const deleteButton = (side: 'above' | 'below', inMenu = false) => {
    if (!onDeleteSide) return null
    const label = `删除${insideContainer ? '组内' : ''}${side === 'above' ? '上方' : '下方'}所有片段`
    return (
      <button type="button" aria-label={label} title={label}
        {...(inMenu ? { role: 'menuitem' } : {})}
        className={inMenu ? css.seamMenuItem : `${css.seamWingBtn} ${css.seamDelete}`}
        onMouseEnter={() => onHoverSeam?.(seamIndex, side)}
        onMouseLeave={event => onHoverSeam?.(
          event.relatedTarget instanceof Node && seamRef.current?.contains(event.relatedTarget) ? seamIndex : null,
        )}
        onFocus={() => onHoverSeam?.(seamIndex, side)}
        onBlur={() => onHoverSeam?.(null)}
        onClick={event => {
          event.stopPropagation()
          onHoverSeam?.(null)
          closeMenuImmediate()
          onDeleteSide(seamIndex, side)
        }}>
        {inMenu ? label : <IconTrashOutlineRegular size={13} />}
      </button>
    )
  }

  const aboveTitle = insideContainer
    ? '选择组内上方所有片段'
    : '选择上方所有片段'
  const belowTitle = insideContainer ? '选择组内下方所有片段' : '选择下方所有片段'

  return (
    <div
      ref={seamRef}
      className={rootClassName}
      data-seam-index={seamIndex}
      data-seam-position={position}
      {...(scopeKey ? { 'data-seam-scope': scopeKey } : {})}
      data-after-placement-id={afterPlacementId ?? ''}
      data-text-interaction-exclude=""
      onPointerEnter={handlePointerEnter}
      onPointerLeave={handlePointerLeave}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={(e) => finishPointer(e, false)}
      onPointerCancel={(e) => finishPointer(e, true)}
      onLostPointerCapture={(e) => finishPointer(e, true)}
      onClick={handleClick}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <div className={css.seamLine} aria-hidden="true" />

      {dropOver && (
        <span
          className={[css.seamDropBadge, insideContainer ? css.seamDropBadgeInside : '']
            .filter(Boolean)
            .join(' ')}
          aria-hidden="true"
        >
          {resolvedDropLabel}
        </span>
      )}

      {showControls && (
        <>
          {canSelectAbove && (
            <div
              className={[css.seamSlot, css.seamSlotAbove, css.seamSelectWingBtn].join(' ')}
              data-seam-slot="above"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className={css.seamWingBtn}
                aria-label="选择上方所有片段"
                title={aboveTitle}
                onClick={(e) => {
                  e.stopPropagation()
                  onSelectAbove?.(seamIndex)
                }}
              >
                ↑
              </button>
              {deleteButton('above')}
            </div>
          )}

          {(canInsertOrPaste || canSelectBelow) && (
            <div
              className={[css.seamSlot, css.seamSlotRight].join(' ')}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onKeyDown={handleMenuKeyDown}
            >
              {canInsertOrPaste && (
                <div
                  className={css.seamPlusWrap}
                  data-seam-slot="insert"
                  onMouseEnter={openMenu}
                  onMouseLeave={scheduleCloseMenu}
                  onFocus={openMenu}
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      scheduleCloseMenu()
                    }
                  }}
                >
                  <button
                    ref={plusBtnRef}
                    type="button"
                    className={[css.seamWingBtn, menuOpen ? css.seamWingBtnActive : '']
                      .filter(Boolean)
                      .join(' ')}
                    aria-label="插入用户消息（悬浮、右键或按方向下键展开更多类型）"
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    title="插入用户消息"
                    onClick={(e) => {
                      e.stopPropagation()
                      closeMenuImmediate()
                      onInsert?.('user')
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (menuOpen) closeMenuImmediate()
                      else openMenu()
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' || e.key === 'ContextMenu') {
                        e.preventDefault()
                        openMenu()
                      }
                    }}
                  >
                    +
                  </button>

                  <PortalMenu
                    open={menuOpen}
                    anchorEl={plusBtnRef.current}
                    placement="bottom-start"
                    gap={5}
                    ariaLabel="在此细缝插入片段"
                    onClose={closeMenuImmediate}
                    onMouseEnter={openMenu}
                    onMouseLeave={scheduleCloseMenu}
                  >
                    {onInsert &&
                      INSERT_OPTIONS.map((option) => (
                        <button
                          key={option.kind}
                          type="button"
                          role="menuitem"
                          className={css.seamMenuItem}
                          onClick={(e) => {
                            e.stopPropagation()
                            closeMenuImmediate()
                            onInsert(option.kind)
                          }}
                        >
                          <span>{option.label}</span>
                          <span className={css.seamMenuBadge}>{option.badge}</span>
                        </button>
                      ))}

                    {onPaste && (
                      <>
                        {onInsert && <div className={css.seamMenuSep} role="separator" />}
                        <button
                          type="button"
                          role="menuitem"
                          className={[
                            css.seamMenuItem,
                            hasClipboard ? css.seamMenuPasteReady : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          title={
                            hasClipboard
                              ? '粘贴已复制的结构化片段/分组到此位置'
                              : '尝试从系统剪贴板粘贴内容到此位置'
                          }
                          onClick={(e) => {
                            e.stopPropagation()
                            closeMenuImmediate()
                            onPaste()
                          }}
                        >
                          <span>粘贴</span>
                          <span
                            className={[
                              css.seamMenuBadge,
                              hasClipboard ? css.seamMenuPasteBadgeReady : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                          >
                            {hasClipboard ? '已复制' : 'Ctrl+V'}
                          </span>
                        </button>
                      </>
                    )}

                    {(canSelectAbove || canSelectBelow) && isNarrowSeam && (
                      <div className={css.seamMenuNarrowSelectVisible} data-seam-narrow-select="true">
                        <div className={css.seamMenuSep} role="separator" />
                        {canSelectAbove && (
                          <button
                            type="button"
                            role="menuitem"
                            className={css.seamMenuItem}
                            onClick={(e) => {
                              e.stopPropagation()
                              closeMenuImmediate()
                              onSelectAbove?.(seamIndex)
                            }}
                          >
                            <span>选择上方全部</span>
                            <span className={css.seamMenuBadge}>↑</span>
                          </button>
                        )}
                        {canSelectBelow && (
                          <button
                            type="button"
                            role="menuitem"
                            className={css.seamMenuItem}
                            onClick={(e) => {
                              e.stopPropagation()
                              closeMenuImmediate()
                              onSelectBelow?.(seamIndex)
                            }}
                          >
                            <span>选择下方全部</span>
                            <span className={css.seamMenuBadge}>↓</span>
                          </button>
                        )}
                        {canSelectAbove && deleteButton('above', true)}
                        {canSelectBelow && deleteButton('below', true)}
                      </div>
                    )}
                  </PortalMenu>
                </div>
              )}

              {canSelectBelow && (
                <div className={css.seamSelectWingBtn}>
                  <button data-seam-slot="below"
                    type="button"
                    className={css.seamWingBtn}
                    aria-label="选择下方所有片段"
                    title={belowTitle}
                    onClick={(e) => {
                      e.stopPropagation()
                      onSelectBelow?.(seamIndex)
                    }}
                  >
                    ↓
                  </button>
                  {deleteButton('below')}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
