/**
 * Standalone centered 2D branch-dot row rendered directly at fork positions in the middle flow
 * (both top-level forks and folded/expanded sub-regions inside compression blocks).
 *
 * Visual & motion invariants (Phase 5-R2):
 * - Matches the right rail's 10px micro-grid exactly (solid 6px active dot, 5px hollow siblings,
 *   10px center-to-center horizontal step, 10px vertical row step).
 * - Single-axis continuous track: all sibling dots render in natural order [0..n-1] and slide via
 *   a single CSS variable (`--inline-fork-visual-idx`) + `translate3d`, eliminating 3-segment layout
 *   jumps and flash-back when new branch data arrives.
 * - Branch switching is dispatched at 0ms through the shared monotonic `BranchSwitchCoordinator`
 *   (`requestBranchSwitch` / `branchSwitch` in `highlight.ts`). Scroll anchoring and physical edge
 *   FLIP are owned centrally by the coordinator; this row simply reflects `closing` / `entering`
 *   phases monotonically.
 * - Retains FLIP smooth vertical glide when migrating across fold expand/collapse (`flipRegistry`).
 */
import {
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react'
import { resolveForkHighlight, useContextHighlight } from './highlight.ts'
import type { SiblingOption } from './types.ts'
import css from './ContextOS.module.css'

export interface InlineBranchRowProps {
  /** Unique topological fork identifier (`parentId ?? '__root__'`). */
  readonly forkPlacementId: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly disabled?: boolean
  /** Optional fold ID when rendered inside/under a compression fold block. */
  readonly foldId?: string
  /** Optional fork node title for accessible labels and tooltips. */
  readonly forkTitle?: string
  /** Visual density: compact when stacked under a collapsed fold header rule or inside fold slots. */
  readonly compact?: boolean
  readonly onSelectTip?: (tipPlacementId: string) => void
}

function formatSiblingLabel(item: SiblingOption, index: number): string {
  const labelPart = item.label?.trim() ? ` (${item.label.trim()})` : ''
  const titlePart = item.title.trim() ? `: ${item.title.trim()}` : ''
  return `#${index + 1}${labelPart}${titlePart}`
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function clampIndex(idx: number, count: number): number {
  if (count <= 0) return 0
  return Math.max(0, Math.min(count - 1, idx))
}

export function InlineBranchRow({
  forkPlacementId,
  items,
  activeIndex,
  disabled = false,
  foldId,
  forkTitle,
  compact = false,
}: InlineBranchRowProps): ReactElement | null {
  const count = items.length
  const highlight = useContextHighlight()
  const {
    state: highlightState,
    branchSwitch,
    requestBranchSwitch,
    setLinkedHover,
    clearLinkedHoverIfSource,
    flipRegistry,
  } = highlight
  const rowRef = useRef<HTMLDivElement | null>(null)

  const safeActiveIndex = activeIndex >= 0 && activeIndex < count ? activeIndex : 0
  const isMySwitch = branchSwitch !== null && branchSwitch.forkPlacementId === forkPlacementId
  const switchPhase = isMySwitch ? branchSwitch.phase : null
  const isClosing = switchPhase === 'closing'
  const isEntering = switchPhase === 'entering'

  // FLIP smooth vertical glide when migrating between a collapsed fold's header-below stack
  // and its expanded sub-region slot. Skipped during an active branch switch so it never
  // interferes with the coordinator's scroll anchoring.
  useLayoutEffect(() => {
    const el = rowRef.current
    if (!el) return
    const prevTop = flipRegistry.consumePreviousTop(forkPlacementId)
    if (prevTop === null || branchSwitch !== null) return
    const nextRect = el.getBoundingClientRect()
    const deltaY = prevTop - nextRect.top
    if (Math.abs(deltaY) < 1 || prefersReducedMotion()) return
    el.style.transition = 'none'
    el.style.transform = `translate3d(0, ${deltaY}px, 0)`
    void el.offsetHeight
    el.style.transition = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)'
    el.style.transform = 'translate3d(0, 0, 0)'
    const cleanup = (): void => {
      el.style.transition = ''
      el.style.transform = ''
    }
    const timer = window.setTimeout(cleanup, 260)
    return () => {
      window.clearTimeout(timer)
      cleanup()
    }
  }, [forkPlacementId, compact, foldId, flipRegistry, branchSwitch])

  if (count <= 1) return null

  const forkResolution = resolveForkHighlight(highlightState, forkPlacementId, foldId)

  // Monotonic single-axis track coordinate:
  // - idle:     centered on `safeActiveIndex`, dot `safeActiveIndex` lit
  // - closing:  glides toward `branchSwitch.toIndex`, old active dot extinguished
  // - entering: already at `branchSwitch.toIndex` (matching committed `safeActiveIndex`), target dot ignites
  const visualIdx = isMySwitch ? clampIndex(branchSwitch.toIndex, count) : safeActiveIndex
  const activeDotIdx = isClosing ? -1 : safeActiveIndex
  const ignitingIdx = isEntering ? safeActiveIndex : -1

  const selectIndex = (targetIndex: number): void => {
    if (disabled || targetIndex === safeActiveIndex) return
    const target = items[targetIndex]
    if (!target) return
    const anchorTop = rowRef.current ? rowRef.current.getBoundingClientRect().top : null
    const mode: 'top' | 'fold' = foldId !== undefined ? 'fold' : 'top'
    requestBranchSwitch({
      source: 'flow',
      forkPlacementId,
      fromIndex: safeActiveIndex,
      toIndex: targetIndex,
      tipPlacementId: target.tipPlacementId,
      anchorTop,
      mode,
    })
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex((safeActiveIndex - 1 + count) % count)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex((safeActiveIndex + 1) % count)
    }
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>): void => {
    // If leaving a fold-nested branch row back into its owning fold block, keep hover alive
    // so the owning fold's onPointerOver restores `kind: 'fold'` without flickering off.
    if (foldId !== undefined && e.relatedTarget instanceof Node) {
      const parentFold = rowRef.current?.closest('[data-fold-id]')
      if (parentFold && parentFold.contains(e.relatedTarget)) {
        return
      }
    }
    clearLinkedHoverIfSource('flow')
  }

  const trackStyle = {
    '--inline-fork-count': String(count),
    '--inline-fork-visual-idx': String(visualIdx),
  } as CSSProperties

  return (
    <div
      ref={rowRef}
      className={[
        css.inlineBranchRow,
        compact ? css.inlineBranchRowCompact : '',
        forkResolution.isLinkedHover ? css.inlineBranchRowLinked : '',
        disabled ? css.dotsDisabled : '',
      ].filter(Boolean).join(' ')}
      role="navigation"
      aria-label={
        forkTitle
          ? `分叉点 ${forkTitle}：第 ${safeActiveIndex + 1} 个分支，共 ${count} 个`
          : `第 ${safeActiveIndex + 1} 个分支，共 ${count} 个`
      }
      data-inline-branch-row="true"
      data-branch-dots="true"
      data-fork-placement-id={forkPlacementId}
      data-fold-id={foldId}
      data-linked-hover={forkResolution.isLinkedHover ? 'true' : undefined}
      data-branch-switch-phase={switchPhase ?? undefined}
      data-branch-switch-mode={isMySwitch ? branchSwitch.mode : undefined}
      data-text-interaction-exclude=""
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onPointerEnter={() => {
        setLinkedHover({
          source: 'flow',
          kind: 'fork',
          forkPlacementId,
          ...(foldId !== undefined ? { foldId } : {}),
        })
      }}
      onPointerLeave={handlePointerLeave}
    >
      <div
        className={css.inlineBranchTrack}
        style={trackStyle}
        role="tablist"
        aria-label="兄弟分支列表"
        onKeyDown={handleKeyDown}
      >
        {items.map((item, idx) => {
          const isSelected = idx === safeActiveIndex
          const isLit = idx === activeDotIdx
          const isIgniting = idx === ignitingIdx
          const tooltip = formatSiblingLabel(item, idx)
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-current={isSelected ? 'true' : undefined}
              aria-label={`第 ${idx + 1} 个分支，共 ${count} 个：${tooltip}`}
              title={tooltip}
              disabled={disabled}
              className={[
                css.inlineBranchDotBtn,
                isLit ? css.inlineBranchDotBtnActive : '',
              ].filter(Boolean).join(' ')}
              onClick={(e) => {
                e.stopPropagation()
                selectIndex(idx)
              }}
            >
              <span
                className={[
                  css.inlineBranchDotGlyph,
                  isLit ? css.inlineBranchDotGlyphActive : '',
                  isClosing && isSelected ? css.inlineBranchDotGlyphExtinguished : '',
                  isIgniting ? css.inlineBranchDotGlyphIgnite : '',
                ].filter(Boolean).join(' ')}
                aria-hidden="true"
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}
