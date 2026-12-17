import { Fragment, createContext, useContext, useLayoutEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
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
  rowSelectionIndices?: readonly (number | null)[] | undefined
  onHiddenSelectionIndicesChange?: (hidden: ReadonlySet<number>) => void
}
export const PreviewContext = createContext<CompressionPreview | null>(null)
export const useCompressionPreview = () => useContext(PreviewContext)

interface PreviewRun {
  kind: 'frozen' | 'retained'
  start: number
  end: number
  itemCount: number
}

interface PreviewSummary {
  totalItems: number
  frozenCount: number
  retainedCount: number
  runs: PreviewRun[]
}

function analyzePreviewRows(
  rowCount: number,
  frozenIndices: readonly number[] | undefined,
  rowSelectionIndices: readonly (number | null)[] | undefined,
): PreviewSummary {
  const selIndexAt = (i: number) => (rowSelectionIndices ? rowSelectionIndices[i] ?? null : i)
  let totalItems = 0
  if (frozenIndices === undefined) {
    for (let i = 0; i < rowCount; i += 1) {
      if (selIndexAt(i) !== null) totalItems += 1
    }
    return { totalItems, frozenCount: 0, retainedCount: 0, runs: [] }
  }
  const frozen = new Set(frozenIndices)
  const runs: PreviewRun[] = []
  let frozenCount = 0
  let retainedCount = 0
  for (let i = 0; i < rowCount; i += 1) {
    const selIdx = selIndexAt(i)
    if (selIdx === null) {
      const last = runs.at(-1)
      if (last) last.end = i + 1
      continue
    }
    totalItems += 1
    const kind: 'frozen' | 'retained' = frozen.has(selIdx) ? 'frozen' : 'retained'
    if (kind === 'frozen') frozenCount += 1
    else retainedCount += 1
    const last = runs.at(-1)
    if (last && last.kind === kind) {
      last.end = i + 1
      last.itemCount += 1
    } else {
      runs.push({ kind, start: runs.length === 0 ? 0 : i, end: i + 1, itemCount: 1 })
    }
  }
  return { totalItems, frozenCount, retainedCount, runs }
}

function formatPreviewSourceSummary(summary: PreviewSummary, loading: boolean): string {
  const { totalItems, frozenCount, retainedCount } = summary
  if (loading) return `${totalItems} 项原消息（预览加载中…）`
  if (retainedCount > 0 && frozenCount > 0) {
    return `${totalItems} 项原消息（${retainedCount} 项已钉住保留 · ${frozenCount} 项待压缩）`
  }
  if (frozenCount > 0) return `${totalItems} 项原消息（全部待压缩）`
  return `${totalItems} 项原消息（全部已钉住保留）`
}

// The editor portal stays mounted even when an ancestor closes or the window changes.
function DraftGroup({ preview, rows }: { preview: CompressionPreview; rows: readonly ReactNode[] }) {
  const { host, fallback, frozenIndices, rowSelectionIndices, onHiddenSelectionIndicesChange } = preview
  const anchor = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    anchor.current!.append(host)
    host.scrollIntoView?.({ block: 'start' })
    return () => { fallback.current?.append(host) }
  }, [host, fallback])
  const [sourcesExpanded, setSourcesExpanded] = useState(() => !collapseCompressionPreview.getSnapshot())
  const [expandedFrozenRuns, setExpandedFrozenRuns] = useState<ReadonlySet<number>>(() => new Set())
  const loading = frozenIndices === undefined
  const summary = analyzePreviewRows(rows.length, frozenIndices, rowSelectionIndices)
  const isMixed = !loading && summary.retainedCount > 0 && summary.frozenCount > 0
  useLayoutEffect(() => {
    if (!onHiddenSelectionIndicesChange) return
    const hidden = new Set<number>()
    const selIndexAt = (i: number) => (rowSelectionIndices ? rowSelectionIndices[i] ?? null : i)
    if (!sourcesExpanded) {
      for (let i = 0; i < rows.length; i += 1) {
        const selIdx = selIndexAt(i)
        if (selIdx !== null) hidden.add(selIdx)
      }
    } else if (isMixed) {
      for (const run of summary.runs) {
        if (run.kind === 'frozen' && !expandedFrozenRuns.has(run.start)) {
          for (let i = run.start; i < run.end; i += 1) {
            const selIdx = selIndexAt(i)
            if (selIdx !== null) hidden.add(selIdx)
          }
        }
      }
    }
    onHiddenSelectionIndicesChange(hidden)
  }, [
    onHiddenSelectionIndicesChange,
    sourcesExpanded,
    expandedFrozenRuns,
    isMixed,
    rows.length,
    frozenIndices,
    rowSelectionIndices,
  ])
  const toggleFrozenRun = (start: number) => {
    setExpandedFrozenRuns(prev => {
      const next = new Set(prev)
      if (!next.delete(start)) next.add(start)
      return next
    })
  }
  return <div className={`${css.turnProcessWrap} ${css.turnProcessWrapEditing}`} data-compression-preview="true">
    <div ref={anchor} />
    <div className={css.turnProcessChildren}>
      {summary.totalItems > 0 && (
        <div data-compression-preview-sources="true">
          <button
            type="button"
            className={css.frozenToggle}
            aria-expanded={sourcesExpanded}
            onClick={event => {
              event.stopPropagation()
              setSourcesExpanded(prev => !prev)
            }}
          >
            <IconChevronDownOutlineRegular size={14} />{formatPreviewSourceSummary(summary, loading)}
          </button>
          {sourcesExpanded && (
            <div className={css.previewSourceBody}>
              {isMixed ? summary.runs.map(run => {
                if (run.kind === 'retained') {
                  return <Fragment key={`retained:${run.start}`}>{rows.slice(run.start, run.end)}</Fragment>
                }
                const expanded = expandedFrozenRuns.has(run.start)
                return <div key={`frozen:${run.start}`}>
                  <button
                    type="button"
                    className={css.frozenToggle}
                    aria-expanded={expanded}
                    onClick={event => {
                      event.stopPropagation()
                      toggleFrozenRun(run.start)
                    }}
                  >
                    <IconChevronDownOutlineRegular size={14} />{run.itemCount} 项待压缩
                  </button>
                  {expanded && rows.slice(run.start, run.end)}
                </div>
              }) : rows}
            </div>
          )}
        </div>
      )}
    </div>
  </div>
}

export function previewRows<T extends ReactNode>(
  rows: T[],
  scopeKey: string | null,
  preview: CompressionPreview | null,
  leading?: ReactNode,
): (T | ReactElement | ReactNode)[] {
  if (!preview || scopeKey !== preview.scopeKey) return rows
  const { start, count } = preview
  if (start < 0 || start + count > rows.length) return rows
  return [
    ...rows.slice(0, start),
    ...(leading ? [leading] : []),
    <DraftGroup key="compression-preview" preview={preview} rows={rows.slice(start, start + count)} />,
    ...rows.slice(start + count),
  ]
}
