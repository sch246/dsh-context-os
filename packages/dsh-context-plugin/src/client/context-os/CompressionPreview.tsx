import { createContext, useContext, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import { collapseCompressionPreview } from './compact-preference.ts'
import css from './ContextOS.module.css'

// Both persisted slots and draft positions can occur more than once per node ID.
export function collectFrozenRuns(slots: readonly (string | undefined)[]) {
  const runs = new Map<number, { start: number; slot: string; count: number }>()
  slots.forEach((slot, index) => {
    if (!slot) return
    const run = runs.get(index - 1) ?? { start: index, slot, count: 0 }
    run.count++
    runs.set(index, run)
  })
  return runs
}

export interface CompressionPreview {
  scopeKey: string
  start: number
  count: number
  host: HTMLDivElement
  fallback: { current: HTMLDivElement | null }
  frozenIndices?: readonly number[] | undefined
}
export const PreviewContext = createContext<CompressionPreview | null>(null)
export const useCompressionPreview = () => useContext(PreviewContext)

// The editor portal stays mounted even when an ancestor closes or the window changes.
function DraftGroup({ preview, rows }: { preview: CompressionPreview; rows: readonly ReactNode[] }) {
  const { host, fallback, frozenIndices } = preview
  const anchor = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    anchor.current!.append(host)
    host.scrollIntoView?.({ block: 'start' })
    return () => { fallback.current?.append(host) }
  }, [host, fallback])
  const [initiallyCollapsed] = useState(() => collapseCompressionPreview.getSnapshot())
  const [toggled, setToggled] = useState<ReadonlySet<number>>(new Set())
  const frozen = new Set(frozenIndices)
  const runs = collectFrozenRuns(rows.map((_, i) => frozen.has(i) ? String(i) : undefined))
  return <div className={`${css.turnProcessWrap} ${css.turnProcessWrapEditing}`} data-compression-preview="true">
    <div ref={anchor} />
    <div className={css.turnProcessChildren}>
      {rows.map((row, i) => {
        const run = runs.get(i)
        if (!run) return row
        if (run.start !== i) return null
        const expanded = initiallyCollapsed === toggled.has(i)
        return <div key={`pending:${i}`}>
          <button type="button" className={css.frozenToggle} aria-expanded={expanded}
            onClick={event => {
              event.stopPropagation()
              const next = new Set(toggled)
              if (!next.delete(i)) next.add(i)
              setToggled(next)
            }}><IconChevronDownOutlineRegular size={14} />{run.count} 项待压缩</button>
          {expanded && rows.slice(i, i + run.count)}
        </div>
      })}
    </div>
  </div>
}

export function previewRows<T extends ReactNode>(rows: T[], scopeKey: string | null, preview: CompressionPreview | null): (T | ReactElement)[] {
  if (!preview || scopeKey !== preview.scopeKey) return rows
  const { start, count } = preview
  if (start < 0 || start + count > rows.length) return rows
  return [...rows.slice(0, start), <DraftGroup key="compression-preview" preview={preview} rows={rows.slice(start, start + count)} />, ...rows.slice(start + count)]
}
