import {
  useEffect,
  useRef,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import type { ChainNodeView, SiblingOption } from './types.ts'
import css from './ContextOS.module.css'

export interface BranchDotsProps {
  siblings: NonNullable<ChainNodeView['siblings']>
  disabled?: boolean
  onSelectTip: (tipPlacementId: string) => void
}

function formatSiblingTitle(item: SiblingOption, index: number): string {
  const labelPart = item.label?.trim() ? ` (${item.label.trim()})` : ''
  const titlePart = item.title.trim() ? `: ${item.title.trim()}` : ''
  return `#${index + 1}${labelPart}${titlePart}`
}

export function BranchDots({
  siblings,
  disabled = false,
  onSelectTip,
}: BranchDotsProps): ReactElement | null {
  const { items, activeIndex } = siblings
  const count = items.length
  const trackRef = useRef<HTMLDivElement | null>(null)
  const activeDotRef = useRef<HTMLButtonElement | null>(null)

  // Center the active dot ONLY within the dot track via scrollLeft.
  // Never call element.scrollIntoView(), which can scroll the outer chat viewport.
  useEffect(() => {
    const track = trackRef.current
    const dot = activeDotRef.current
    if (!track || !dot) return
    if (track.scrollWidth <= track.clientWidth) return
    const targetLeft = dot.offsetLeft - (track.clientWidth - dot.offsetWidth) / 2
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth)
    const clamped = Math.max(0, Math.min(targetLeft, maxScroll))
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof track.scrollTo === 'function') {
      track.scrollTo({
        left: clamped,
        behavior: reducedMotion ? 'auto' : 'smooth',
      })
    } else {
      track.scrollLeft = clamped
    }
  }, [activeIndex, count])

  if (count <= 1) {
    return null
  }

  const safeActiveIndex = activeIndex >= 0 && activeIndex < count ? activeIndex : 0
  const prevIndex = (safeActiveIndex - 1 + count) % count
  const nextIndex = (safeActiveIndex + 1) % count

  const selectIndex = (targetIndex: number): void => {
    if (disabled) return
    const target = items[targetIndex]
    if (!target) return
    onSelectTip(target.tipPlacementId)
  }

  const handleTrackKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (disabled) return
    if (e.key === 'ArrowLeft') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex(prevIndex)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      selectIndex(nextIndex)
    }
  }

  return (
    <div
      className={[css.dotsRoot, disabled ? css.dotsDisabled : ''].filter(Boolean).join(' ')}
      role="navigation"
      aria-label={`第 ${safeActiveIndex + 1} 个分支，共 ${count} 个`}
      data-branch-dots="true"
      data-text-interaction-exclude=""
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        ref={trackRef}
        className={css.dotsTrack}
        role="tablist"
        aria-label="兄弟分支列表"
        onKeyDown={handleTrackKeyDown}
      >
        {items.map((item, idx) => {
          const isActive = idx === safeActiveIndex
          const tooltip = formatSiblingTitle(item, idx)
          return (
            <button
              key={item.id}
              ref={isActive ? activeDotRef : null}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-current={isActive ? 'true' : undefined}
              aria-label={`第 ${idx + 1} 个分支，共 ${count} 个：${tooltip}`}
              title={tooltip}
              disabled={disabled}
              className={[css.dotsDot, isActive ? css.dotsDotActive : '']
                .filter(Boolean)
                .join(' ')}
              onClick={(e) => {
                e.stopPropagation()
                selectIndex(idx)
              }}
            >
              <span
                className={[css.dotsGlyph, isActive ? css.dotsGlyphActive : '']
                  .filter(Boolean)
                  .join(' ')}
                aria-hidden="true"
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}
