/**
 * Phase 5 (P5-5) In-place inline "Context Compression" editor rendered directly at the
 * selected range's original position in the conversation flow (replacing modal SummarizeDialog).
 *
 * - Selected blocks converge/hide in place while this inline card is open.
 * - Pinned items within the selection appear immediately inside a collapsible header property block.
 * - Publishes coverage & hollow commit diamond to the unified highlight layer for right-rail sync.
 * - Supports frozen full-context AI generation, manual editing, lossless Esc cancel, and Ctrl/Cmd+Enter commit.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import {
  IconChevronDownOutlineRegular,
  IconCompactOutlineRegular,
  IconPinFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ContextOsApiError, requestContextualSummary, stripResidualTitleHeader } from './api.ts'
import css from './ContextOS.module.css'
import { InlineBranchRow } from './InlineBranchRow.tsx'
import type { ChainNodeView, ContextOsErrorDiagnostics, SiblingOption } from './types.ts'

export interface InlineCompressForkItem {
  readonly forkPlacementId: string
  readonly items: readonly SiblingOption[]
  readonly activeIndex: number
  readonly forkTitle?: string
}

interface CompressErrorInfo {
  readonly message: string
  readonly code?: string
  readonly diagnosticsText?: string
  readonly retryable: boolean
}

const ERROR_CODE_LABELS: Readonly<Record<string, string>> = {
  ALL_PINNED: '选区全为钉住项',
  NO_MODEL_AVAILABLE: '无可用模型',
  LLM_ERROR: '模型调用失败',
  LLM_ABORTED: '生成已中断',
  LLM_TRUNCATED: '模型输出截断',
  EMPTY_OUTPUT: '摘要正文为空',
  STREAM_INCOMPLETE: '响应流未正常结束',
}

function formatDiagnostics(diagnostics?: ContextOsErrorDiagnostics): string | undefined {
  if (!diagnostics) return undefined
  const parts: string[] = []
  if (typeof diagnostics.provider === 'string' && diagnostics.provider) {
    parts.push(
      typeof diagnostics.model === 'string' && diagnostics.model
        ? `${diagnostics.provider}/${diagnostics.model}`
        : diagnostics.provider,
    )
  } else if (typeof diagnostics.model === 'string' && diagnostics.model) {
    parts.push(diagnostics.model)
  }
  if (typeof diagnostics.finishReason === 'string' && diagnostics.finishReason) {
    parts.push(`finish=${diagnostics.finishReason}`)
  }
  if (typeof diagnostics.textChars === 'number') {
    parts.push(`textChars=${diagnostics.textChars}`)
  }
  if (typeof diagnostics.reasoningChunks === 'number' && diagnostics.reasoningChunks > 0) {
    parts.push(`reasoningChunks=${diagnostics.reasoningChunks}`)
  }
  return parts.length > 0 ? parts.join(' · ') : undefined
}

function toCompressErrorInfo(err: unknown, defaultRetryable: boolean): CompressErrorInfo {
  if (err instanceof ContextOsApiError) {
    const diagnosticsText = formatDiagnostics(err.diagnostics)
    const code = err.code
    return {
      message: err.message,
      ...(code ? { code } : {}),
      ...(diagnosticsText ? { diagnosticsText } : {}),
      retryable: defaultRetryable && code !== 'ALL_PINNED',
    }
  }
  return {
    message: err instanceof Error ? err.message : String(err),
    retryable: defaultRetryable,
  }
}

function nodePreviewLine(node: ChainNodeView): string {
  const raw = node.title || node.effectiveText || node.body.text || node.kind
  const first = raw.split('\n').map((s) => s.trim()).find((s) => s.length > 0) ?? node.kind
  return first.length > 88 ? `${first.slice(0, 87)}…` : first
}

export interface InlineCompressEditorProps {
  readonly sessionId: string
  readonly placementIds: readonly string[]
  readonly targetIds?: readonly string[]
  readonly foldIds?: readonly string[]
  readonly pinnedCount: number
  readonly pinnedNodes: readonly ChainNodeView[]
  readonly crossedForks?: readonly InlineCompressForkItem[]
  readonly onSelectBranchTip?: (tipPlacementId: string) => void
  readonly onCancel: () => void
  readonly onConfirmFold: (
    title: string,
    summaryText: string,
    segmentSummaries?: ReadonlyArray<{ title: string; text: string }>,
  ) => Promise<void>
}

export function InlineCompressEditor({
  sessionId,
  placementIds,
  targetIds,
  foldIds,
  pinnedCount,
  pinnedNodes,
  crossedForks,
  onSelectBranchTip,
  onCancel,
  onConfirmFold,
}: InlineCompressEditorProps): ReactElement {
  const [instruction, setInstruction] = useState('')
  const [title, setTitle] = useState('')
  const [summaryText, setSummaryText] = useState('')
  const [pinnedAttrOpen, setPinnedAttrOpen] = useState(true)
  const [generating, setGenerating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<CompressErrorInfo | null>(null)
  const [aiStatus, setAiStatus] = useState<string | null>(null)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const foldCount = foldIds?.length ?? 0
  const selectedCount = targetIds && targetIds.length > 0
    ? targetIds.length
    : placementIds.length + foldCount
  const busy = generating || submitting

  const handleGenerate = useCallback(async (): Promise<void> => {
    if (busy || selectedCount === 0) return
    setGenerating(true)
    setError(null)
    setAiStatus(null)
    try {
      const trimmedInstruction = instruction.trim()
      const summaryOptions =
        (targetIds && targetIds.length > 0) || (foldIds && foldIds.length > 0)
          ? {
              ...(targetIds && targetIds.length > 0 ? { targetIds } : {}),
              ...(foldIds && foldIds.length > 0 ? { foldIds } : {}),
            }
          : undefined
      const res = summaryOptions
        ? await requestContextualSummary(sessionId, placementIds, trimmedInstruction || undefined, summaryOptions)
        : trimmedInstruction
          ? await requestContextualSummary(sessionId, placementIds, trimmedInstruction)
          : await requestContextualSummary(sessionId, placementIds)
      if (!mountedRef.current) return
      const effectiveSummary = stripResidualTitleHeader(res.summaryText)
      if (!effectiveSummary) {
        setError({
          message: 'AI 返回了空的摘要正文，已保留你当前的草稿，请重试或补充额外指令。',
          code: 'EMPTY_OUTPUT',
          retryable: true,
        })
        return
      }
      setTitle(res.suggestedTitle)
      setSummaryText(effectiveSummary)
      const effectivePinnedCount = res.pinnedCount ?? pinnedCount
      const pinnedNote =
        effectivePinnedCount > 0
          ? `，含 ${effectivePinnedCount} 项钉住保留在开头属性中`
          : ''
      setAiStatus(`已结合完整前后文生成摘要（覆盖 ${res.targetCount} 项${pinnedNote}）`)
    } catch (err: unknown) {
      if (!mountedRef.current) return
      setError(toCompressErrorInfo(err, true))
    } finally {
      if (mountedRef.current) {
        setGenerating(false)
      }
    }
  }, [busy, foldIds, instruction, pinnedCount, placementIds, selectedCount, sessionId, targetIds])

  const effectiveSummaryText = stripResidualTitleHeader(summaryText)

  const handleConfirm = useCallback(async (): Promise<void> => {
    if (busy || !effectiveSummaryText || selectedCount === 0) return
    setSubmitting(true)
    setError(null)
    try {
      const finalTitle = title.trim() || '上下文摘要'
      await onConfirmFold(finalTitle, effectiveSummaryText)
    } catch (err: unknown) {
      if (!mountedRef.current) return
      setError(toCompressErrorInfo(err, false))
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }, [busy, effectiveSummaryText, onConfirmFold, selectedCount, title])

  const handleRootKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && !submitting) {
      e.preventDefault()
      e.stopPropagation()
      onCancel()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      e.stopPropagation()
      void handleConfirm()
    }
  }

  return (
    <div
      className={css.inlineCompressCard}
      role="region"
      aria-label="上下文压缩内联编辑器"
      data-inline-compress-editor="true"
      data-text-interaction-exclude=""
      onClick={(e) => e.stopPropagation()}
      onKeyDown={handleRootKeyDown}
    >
      <div className={css.inlineCompressHead}>
        <div className={css.inlineCompressHeadLeft}>
          <IconCompactOutlineRegular size={15} className={css.inlineCompressIcon} aria-hidden="true" />
          <span className={css.inlineCompressHeading}>上下文压缩</span>
          <span className={css.pill}>
            覆盖 {selectedCount} 项
            {pinnedCount > 0 ? ` · 含 ${pinnedCount} 项钉住` : ''}
          </span>
          {foldCount > 0 && (
            <span className={css.inlineCompressNestedPill} data-summarize-nested-fold="true">
              嵌套 {foldCount} 个压缩块
            </span>
          )}
        </div>
        <div className={css.inlineCompressHeadActions}>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            disabled={submitting}
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
            disabled={busy || selectedCount === 0 || !effectiveSummaryText}
            onClick={() => void handleConfirm()}
          >
            {submitting ? '压缩中...' : '确认折叠'}
          </button>
        </div>
      </div>

      {/* Pinned items converged from the selected range into the compression header attribute */}
      {(pinnedCount > 0 || pinnedNodes.length > 0) && (
        <div className={css.inlineCompressPinnedBox} data-summarize-pinned-preserved="true">
          <button
            type="button"
            className={css.inlineCompressPinnedToggle}
            aria-expanded={pinnedAttrOpen}
            onClick={() => setPinnedAttrOpen((v) => !v)}
          >
            <IconPinFillRegular size={12} className={css.inlineCompressPinIcon} aria-hidden="true" />
            <span>已收纳钉住属性（{Math.max(pinnedCount, pinnedNodes.length)} 项将完整保留，不丢失）</span>
            <IconChevronDownOutlineRegular
              size={12}
              className={[css.foldSummaryInjectionChevron, pinnedAttrOpen ? css.foldSummaryInjectionChevronOpen : ''].filter(Boolean).join(' ')}
              aria-hidden="true"
            />
          </button>
          {pinnedAttrOpen && pinnedNodes.length > 0 && (
            <ul className={css.inlineCompressPinnedList}>
              {pinnedNodes.map((pn) => (
                <li key={pn.placementId ?? pn.foldId ?? pn.nodeId} className={css.inlineCompressPinnedItem}>
                  <span className={css.inlineCompressPinnedKind}>{pn.kind}</span>
                  <span className={css.inlineCompressPinnedTitle}>{nodePreviewLine(pn)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className={css.inlineCompressAiBar}>
        <input
          type="text"
          className={css.editorInput}
          value={instruction}
          disabled={busy}
          aria-label="额外摘要指令（可选）"
          placeholder="额外摘要指令（可选，回车触发 AI 生成）：例如保留文件路径、接口签名与未决问题"
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault()
              e.stopPropagation()
              void handleGenerate()
            }
          }}
        />
        <div className={css.summarizeAiRow}>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
            disabled={busy || selectedCount === 0}
            onClick={() => void handleGenerate()}
          >
            {generating ? '✨ 正在结合完整前后文生成...' : '✨ AI 上下文摘要'}
          </button>
          {aiStatus && <span className={css.summarizeAiStatus}>{aiStatus}</span>}
        </div>
      </div>

      {error && (
        <div className={css.bannerError} role="alert" data-summarize-error-code={error.code ?? ''}>
          <div className={css.bannerErrorBody}>
            <div className={css.bannerErrorHead}>
              {error.code && (
                <span className={css.bannerErrorCode}>
                  {ERROR_CODE_LABELS[error.code] ?? error.code}
                </span>
              )}
              <span>{error.message}</span>
            </div>
            {error.diagnosticsText && (
              <span className={css.bannerErrorDiag}>{error.diagnosticsText}</span>
            )}
          </div>
          <div className={css.bannerErrorActions}>
            {error.retryable && selectedCount > 0 && (
              <button
                type="button"
                className={`${css.btn} ${css.btnSm}`}
                disabled={busy}
                onClick={() => void handleGenerate()}
              >
                重试
              </button>
            )}
            <button
              type="button"
              className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
              onClick={() => setError(null)}
            >
              关闭
            </button>
          </div>
        </div>
      )}

      <div className={css.inlineCompressFields}>
        <input
          type="text"
          className={css.editorInput}
          value={title}
          disabled={busy}
          aria-label="摘要标题"
          placeholder="上下文摘要标题（可手填或由 AI 自动填充）"
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className={css.editorTextarea}
          rows={6}
          value={summaryText}
          disabled={busy}
          aria-label="摘要正文"
          placeholder="直接编写摘要，或点击「✨ AI 上下文摘要」基于冻结前后文生成后在此微调..."
          onChange={(e) => setSummaryText(e.target.value)}
        />
      </div>

      <div className={css.inlineCompressFoot}>
        <span className={css.editHint}>已收起所选范围 · 右轨已高亮覆盖区间与空心提交菱形 ◇ · Esc 取消 · Ctrl/⌘ + Enter 确认折叠</span>
      </div>

      {crossedForks && crossedForks.length > 0 && (
        <div className={css.foldStackedBranches} data-inline-compress-branches="true">
          {crossedForks.map((fork) => (
            <InlineBranchRow
              key={fork.forkPlacementId}
              forkPlacementId={fork.forkPlacementId}
              items={fork.items}
              activeIndex={fork.activeIndex}
              {...(fork.forkTitle !== undefined ? { forkTitle: fork.forkTitle } : {})}
              compact
              disabled={busy || !onSelectBranchTip}
              onSelectTip={onSelectBranchTip ?? (() => {})}
            />
          ))}
        </div>
      )}
    </div>
  )
}
