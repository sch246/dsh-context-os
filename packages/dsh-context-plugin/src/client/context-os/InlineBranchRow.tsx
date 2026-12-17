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

export interface InlineDraftBranchOverlay {
  readonly label: string
  readonly onDismissDraft: () => void
  /**
   * When true (hover-triggered on a block that had no existing fork row),
   * renders inside a zero-height overlay anchor so the editor buttons below never shift vertically.
   */
  readonly ephemeralOverlay?: boolean
}

export interface InlineBranchRowProps {
  /** Unique topological fork identifier (`parentId ?? '__root__'`). */
  readonly forkPlacementId: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly disabled?: boolean
  /** Optional fold ID when rendered inside/under a compression fold block. */
  /** Optional fork node title for accessible labels and tooltips. */
  readonly forkTitle?: string
  /** Visual density: compact when stacked under a collapsed fold header rule or inside fold slots. */
  readonly compact?: boolean
  readonly draftBranch?: InlineDraftBranchOverlay | null
  /** Dimmed when downstream of an active truncation preview. */
  readonly truncatedPreview?: boolean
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
  forkTitle,
  compact = false,
  draftBranch = null,
  truncatedPreview = false,
}: InlineBranchRowProps): ReactElement | null {
  const realCount = items.length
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

  const atFork = activeIndex === -1
  const safeActiveIndex = atFork ? -1 : activeIndex >= 0 && activeIndex < realCount ? activeIndex : 0
  const isMySwitch = branchSwitch !== null && branchSwitch.forkPlacementId === forkPlacementId
  const hasDraft = Boolean(draftBranch) && !isMySwitch
  const count = realCount + (hasDraft ? 1 : 0)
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
  }, [forkPlacementId, compact, flipRegistry, branchSwitch])

  if (count === 0 || (count === 1 && !atFork && !hasDraft)) return null

  const forkResolution = resolveForkHighlight(highlightState, forkPlacementId)

  // Monotonic single-axis track coordinate:
  // - draft:    centered on trailing draft dot (`realCount`), original branch dot slides left
  // - idle:     centered on `safeActiveIndex`, dot `safeActiveIndex` lit
  // - closing:  glides toward `branchSwitch.toIndex`, old active dot extinguished
  // - entering: already at `branchSwitch.toIndex` (matching committed `safeActiveIndex`), target dot ignites
  const visualIdx = isMySwitch
    ? clampIndex(branchSwitch.toIndex, count)
    : hasDraft
      ? realCount
      : Math.max(0, safeActiveIndex)
  const activeDotIdx = isClosing ? -1 : hasDraft ? realCount : safeActiveIndex
  const ignitingIdx = isEntering ? safeActiveIndex : -1

  const selectIndex = (targetIndex: number): void => {
    if (disabled) return
    if (hasDraft && targetIndex === realCount) return
    if (hasDraft && targetIndex === safeActiveIndex) {
      draftBranch?.onDismissDraft()
      return
    }
    if (targetIndex === safeActiveIndex) return
    const target = items[targetIndex]
    if (!target || !target.tipPlacementId) return
    const anchorTop = rowRef.current ? rowRef.current.getBoundingClientRect().top : null
    const mode = 'top'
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
    const currentIdx = hasDraft ? realCount : safeActiveIndex
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex(atFork && !hasDraft ? count - 1 : (currentIdx - 1 + count) % count)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex((currentIdx + 1) % count)
    }
  }

  const handlePointerLeave = (e: PointerEvent<HTMLDivElement>): void => {
    // If leaving a fold-nested branch row back into its owning fold block, keep hover alive
    // so the owning fold's onPointerOver restores `kind: 'fold'` without flickering off.

    clearLinkedHoverIfSource('flow')
  }

  const trackStyle = {
    '--inline-fork-count': String(count),
    '--inline-fork-visual-idx': String(visualIdx),
  } as CSSProperties

  const rowElement = (
    <div
      ref={rowRef}
      className={[
        css.inlineBranchRow,
        compact ? css.inlineBranchRowCompact : '',
        forkResolution.isLinkedHover ? css.inlineBranchRowLinked : '',
        truncatedPreview ? css.blockTruncatePreview : '',
        draftBranch?.ephemeralOverlay ? css.inlineBranchRowEphemeral : '',
        disabled ? css.dotsDisabled : '',
      ].filter(Boolean).join(' ')}
      role="navigation"
      aria-label={
        hasDraft
          ? `草稿分支预览：${draftBranch?.label ?? '草稿分支'}（共 ${count} 个分支）`
          : atFork ? `可切换到 ${count} 条后续分支` : forkTitle
            ? `分叉点 ${forkTitle}：第 ${safeActiveIndex + 1} 个分支，共 ${count} 个`
            : `第 ${safeActiveIndex + 1} 个分支，共 ${count} 个`
      }
      data-inline-branch-row="true"
      data-branch-dots="true"
      data-fork-placement-id={forkPlacementId}
      data-draft-branch-row={hasDraft ? 'true' : undefined}
      data-truncate-preview={truncatedPreview ? 'true' : undefined}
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
          const isSelected = !hasDraft && idx === safeActiveIndex
          const isOriginalInDraft = hasDraft && idx === safeActiveIndex
          const isLit = idx === activeDotIdx
          const isIgniting = idx === ignitingIdx
          const tooltip = isOriginalInDraft
            ? `返回原分支（放弃草稿）：${formatSiblingLabel(item, idx)}`
            : formatSiblingLabel(item, idx)
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-current={isSelected ? 'true' : undefined}
              aria-label={
                isOriginalInDraft
                  ? `返回原分支（放弃草稿）：${formatSiblingLabel(item, idx)}`
                  : `第 ${idx + 1} 个分支，共 ${count} 个：${tooltip}`
              }
              title={tooltip}
              disabled={disabled}
              data-original-branch-dot={isOriginalInDraft ? 'true' : undefined}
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
                  isClosing && idx === safeActiveIndex ? css.inlineBranchDotGlyphExtinguished : '',
                  isIgniting ? css.inlineBranchDotGlyphIgnite : '',
                ].filter(Boolean).join(' ')}
                aria-hidden="true"
              />
            </button>
          )
        })}
        {hasDraft && (
          <button
            key="__draft_branch__"
            type="button"
            role="tab"
            aria-selected
            aria-current="true"
            aria-label={`草稿分支（未落库）：${draftBranch?.label ?? '草稿分支'}`}
            title={`${draftBranch?.label ?? '草稿分支'}（未落库草稿分支）`}
            disabled={disabled}
            data-draft-branch-dot="true"
            className={`${css.inlineBranchDotBtn} ${css.inlineBranchDotBtnActive}`}
            onClick={(e) => {
              e.stopPropagation()
            }}
          >
            <span
              className={`${css.inlineBranchDotGlyph} ${css.inlineBranchDotGlyphDraft}`}
              aria-hidden="true"
            />
          </button>
        )}
      </div>
    </div>
  )

  if (draftBranch?.ephemeralOverlay) {
    return (
      <div className={css.inlineBranchRowEphemeralAnchor} data-ephemeral-branch-anchor="true">
        {rowElement}
      </div>
    )
  }

  return rowElement
}
