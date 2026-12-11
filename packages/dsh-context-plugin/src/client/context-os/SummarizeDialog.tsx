import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from 'react'
import { ContextOsApiError, requestContextualSummary, stripResidualTitleHeader } from './api.ts'
import css from './ContextOS.module.css'
import type { ContextOsErrorDiagnostics } from './types.ts'

interface SummarizeErrorInfo {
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

function toSummarizeErrorInfo(err: unknown, defaultRetryable: boolean): SummarizeErrorInfo {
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

export interface SummarizeDialogProps {
  sessionId: string
  placementIds: readonly string[]
  targetIds?: readonly string[]
  foldIds?: readonly string[]
  pinnedCount: number
  onCancel: () => void
  onConfirmFold: (
    title: string,
    summaryText: string,
    segmentSummaries?: ReadonlyArray<{ title: string; text: string }>,
  ) => Promise<void>
}

export function SummarizeDialog({
  sessionId,
  placementIds,
  targetIds,
  foldIds,
  pinnedCount,
  onCancel,
  onConfirmFold,
}: SummarizeDialogProps): ReactElement {
  const titleId = useId()
  const [instruction, setInstruction] = useState('')
  const [title, setTitle] = useState('')
  const [summaryText, setSummaryText] = useState('')
  const [generating, setGenerating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<SummarizeErrorInfo | null>(null)
  const [aiStatus, setAiStatus] = useState<string | null>(null)

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape' && !submitting) {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onCancel, submitting])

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
          ? `，含 ${effectivePinnedCount} 个钉住项将完整保留在压缩块开头属性中`
          : ''
      setAiStatus(`已结合完整前文生成摘要（覆盖 ${res.targetCount} 个片段${pinnedNote}）`)
    } catch (err: unknown) {
      if (!mountedRef.current) return
      setError(toSummarizeErrorInfo(err, true))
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
      setError(toSummarizeErrorInfo(err, false))
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }, [busy, effectiveSummaryText, onConfirmFold, selectedCount, title])

  const handleInstructionKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
      e.preventDefault()
      void handleGenerate()
    }
  }

  const handleSummaryKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      void handleConfirm()
    }
  }

  return (
    <div
      className={css.dialogBackdrop}
      role="presentation"
      data-text-interaction-exclude=""
      onClick={() => {
        if (!submitting) onCancel()
      }}
    >
      <div
        className={css.dialogCard}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={css.dialogHead}>
          <div className={css.dialogTitleRow}>
            <h2 id={titleId} className={css.dialogTitle}>
              总结并折叠上下文
            </h2>
            <span className={css.pill}>
              已选 {selectedCount} 项
              {pinnedCount > 0 ? `（含 ${pinnedCount} 项钉住）` : ''}
            </span>
          </div>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            disabled={submitting}
            aria-label="关闭弹窗"
            onClick={onCancel}
          >
            ✕
          </button>
        </div>

        {pinnedCount > 0 && (
          <div className={css.pinGuard} role="status" data-summarize-pinned-preserved="true">
            <span aria-hidden="true">📌</span>
            <span>
              选区内包含 {pinnedCount} 个已钉住项：它们将完整保留在压缩块开头的钉住属性中，不会被丢弃，摘要仅负责提炼整体脉络。
            </span>
          </div>
        )}

        {foldCount > 0 && (
          <div className={css.bannerWarn} role="status" data-summarize-nested-fold="true">
            <span>
              选区包含 {foldCount} 个已有压缩块：将执行嵌套压缩，后续仍支持逐层解压恢复。
            </span>
          </div>
        )}

        <div className={css.summarizeAiBar}>
          <label className={css.editorField}>
            <span className={css.editorLabel}>额外摘要指令（可选）</span>
            <input
              type="text"
              className={css.editorInput}
              value={instruction}
              disabled={busy}
              placeholder="例如：保留关键文件路径、接口签名、决策结论和未决问题"
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={handleInstructionKeyDown}
            />
          </label>
          <div className={css.summarizeAiRow}>
            <button
              type="button"
              className={`${css.btn} ${css.btnPrimary}`}
              disabled={busy || selectedCount === 0}
              onClick={() => void handleGenerate()}
            >
              {generating ? '✨ 正在结合完整前文生成...' : '✨ AI 上下文摘要'}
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

        <label className={css.editorField}>
          <span className={css.editorLabel}>摘要标题</span>
          <input
            type="text"
            className={css.editorInput}
            value={title}
            disabled={busy}
            placeholder="上下文摘要（可手动填写或由 AI 自动填充）"
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>

        <label className={css.editorField}>
          <span className={css.editorLabel}>摘要正文</span>
          <textarea
            className={css.editorTextarea}
            rows={7}
            value={summaryText}
            disabled={busy}
            placeholder="直接编写摘要，或点击上方「✨ AI 上下文摘要」基于完整前文生成后在此微调..."
            onChange={(e) => {
              setSummaryText(e.target.value)
            }}
            onKeyDown={handleSummaryKeyDown}
          />
        </label>

        <div className={css.dialogFoot}>
          <span className={css.editHint}>按 Esc 取消 · Ctrl/⌘ + Enter 确认折叠</span>
          <div className={css.dialogFootActions}>
            <button
              type="button"
              className={`${css.btn} ${css.btnGhost}`}
              disabled={submitting}
              onClick={onCancel}
            >
              取消
            </button>
            <button
              type="button"
              className={`${css.btn} ${css.btnPrimary}`}
              disabled={
                busy ||
                selectedCount === 0 ||
                !effectiveSummaryText
              }
              onClick={() => void handleConfirm()}
            >
              {submitting ? '折叠中...' : '确认折叠'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
