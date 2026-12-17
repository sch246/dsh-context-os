import { memo, useEffect, useMemo, useRef, useState, type ReactElement } from 'react'
import {
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconThinkOutlineRegular,
  MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { MarkdownLabels } from './host-kit.tsx'
import css from './ThinkingDisclosure.module.css'

export interface ThinkingState {
  readonly text: string
  readonly active: boolean
}

export const EMPTY_THINKING_STATE: ThinkingState = { text: '', active: false }

const DEFAULT_THINKING_MD_LABELS: MarkdownLabels = {
  code: {
    copyLabel: '复制',
    copiedLabel: '已复制',
    toolbarLabels: {
      codeLabel: '代码',
      wrapLabel: '自动换行',
      unwrapLabel: '取消换行',
    },
  },
  footnotes: '脚注',
}

/**
 * Extract the last non-empty line of reasoning text for the single-line collapsed preview,
 * stripping common Markdown emphasis / heading markers so the preview reads cleanly.
 */
export function extractLastReasoningLine(text: string): string {
  const lines = text.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const cleaned = lines[i]!
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replaceAll('**', '')
      .replace(/\s+/g, ' ')
      .trim()
    if (cleaned) return cleaned
  }
  return ''
}

export interface ThinkingDisclosureProps {
  readonly text: string
  readonly active: boolean
  readonly className?: string | undefined
}

/**
 * DSH-native compact reasoning disclosure:
 * - Collapsed: single 24px secondary row showing only the latest reasoning line, with soft shimmer + right fade while streaming.
 * - Expanded: indented scrollable compact Markdown body with gentle left rail, keeping bottom-follow while user stays near bottom.
 */
export const ThinkingDisclosure = memo(function ThinkingDisclosure({
  text,
  active,
  className,
}: ThinkingDisclosureProps): ReactElement | null {
  const [expanded, setExpanded] = useState(false)
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const stickToBottomRef = useRef(true)

  const lastLine = useMemo(() => extractLastReasoningLine(text), [text])

  useEffect(() => {
    if (!expanded || !active || !stickToBottomRef.current) return
    const el = bodyRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [text, expanded, active])

  if (!text.trim()) return null

  const showPreview = !expanded && lastLine.length > 0
  const titleLabel = active ? '思考中' : '已思考'

  return (
    <div
      className={className ? `${css.root} ${className}` : css.root}
      data-thinking-disclosure="true"
      data-state={active ? 'running' : 'settled'}
      data-expanded={expanded ? 'true' : undefined}
    >
      <button
        type="button"
        className={css.headerRow}
        aria-expanded={expanded}
        aria-label={expanded ? `收起${titleLabel}内容` : `展开${titleLabel}内容`}
        onClick={(e) => {
          e.stopPropagation()
          setExpanded((prev) => {
            const next = !prev
            if (next) stickToBottomRef.current = true
            return next
          })
        }}
      >
        <span className={css.leading} aria-hidden="true">
          <span className={css.iconIdle}>
            <IconThinkOutlineRegular size={14} />
          </span>
          <span className={css.iconChevron}>
            {expanded
              ? <IconChevronDownOutlineRegular size={14} />
              : <IconChevronRightOutlineRegular size={14} />}
          </span>
        </span>
        <span className={css.title}>{titleLabel}</span>
        {showPreview && (
          <>
            <span className={css.separator} aria-hidden="true" />
            <span
              className={css.preview}
              data-streaming={active ? 'true' : undefined}
              data-thinking-last-line="true"
            >
              {active ? (
                <span className={css.shimmerWrap}>
                  <span className={css.previewText}>{lastLine}</span>
                  <span className={css.shimmerOverlay} aria-hidden="true">
                    <span className={css.shimmerSweep}>
                      <span className={css.shimmerHighlight} data-shimmer-text={lastLine} />
                    </span>
                  </span>
                </span>
              ) : (
                <span className={css.previewText}>{lastLine}</span>
              )}
            </span>
          </>
        )}
      </button>

      {expanded && (
        <div
          ref={bodyRef}
          className={css.body}
          data-thinking-body="true"
          onClick={(e) => e.stopPropagation()}
          onScroll={(e) => {
            const el = e.currentTarget
            stickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 36
          }}
        >
          <MarkdownText
            text={text}
            streaming={active}
            labels={DEFAULT_THINKING_MD_LABELS}
            variant="compact"
          />
        </div>
      )}
    </div>
  )
})
