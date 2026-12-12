/**
 * Phase 5 (P5-5) In-place inline "Context Compression" editor rendered directly at the
 * selected range's original position in the conversation flow.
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
  IconDataOutlineRegular,
  IconPinFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { normalizeFoldTargetId, walkRetainedItems } from '@dsh-context-os/context-store/fold-content'
import { ContextOsApiError, fetchSummaryModel, requestContextualSummary, stripResidualTitleHeader, type SummaryModelSelection } from './api.ts'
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
  if (typeof diagnostics.reasoningEffort === 'string') parts.push(`推理 ${diagnostics.reasoningEffort}`)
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

  const [modelSelection, setModelSelection] = useState<SummaryModelSelection | null>(null)
  const [modelStatus, setModelStatus] = useState('正在读取模型…')
  const [modelUsed, setModelUsed] = useState(false)
  const generationRef = useRef<AbortController | null>(null)
  const previewRef = useRef<AbortController | null>(null)
  const stopGeneration = useCallback(() => {
    generationRef.current?.abort()
    generationRef.current = null
    setGenerating(false)
    setAiStatus('已停止生成')
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    previewRef.current = controller
    setModelStatus('正在读取模型…')
    setModelUsed(false)
    setModelSelection(null)
    void fetchSummaryModel(sessionId, controller.signal).then((selection) => {
      if (!controller.signal.aborted && !generationRef.current) setModelSelection(selection)
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setModelStatus(error instanceof Error ? error.message : '模型信息暂不可用')
    })
    return () => { controller.abort(); generationRef.current?.abort() }
  }, [sessionId])
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      generationRef.current?.abort()
    }
  }, [])

  const foldCount = foldIds?.length ?? 0
  const selectedCount = targetIds && targetIds.length > 0
    ? targetIds.length
    : placementIds.length + foldCount
  const busy = generating || submitting

  const handleGenerate = useCallback(async (): Promise<void> => {
    if (busy || generationRef.current || selectedCount === 0) return
    previewRef.current?.abort()
    const controller = new AbortController()
    generationRef.current = controller
    setGenerating(true)
    setError(null)
    setAiStatus(null)
    try {
      const trimmedInstruction = instruction.trim()
      const summaryOptions =
        (targetIds && targetIds.length > 0) || (foldIds && foldIds.length > 0)
          ? {
              ...(targetIds && targetIds.length > 0 ? { targetIds: targetIds.map(normalizeFoldTargetId) } : {}),
              ...(foldIds && foldIds.length > 0 ? { foldIds } : {}),
            }
          : undefined
      const res = await requestContextualSummary(sessionId, placementIds, trimmedInstruction || undefined, {
        ...summaryOptions,
        signal: controller.signal,
        onModel: (selection) => {
          if (controller.signal.aborted || !mountedRef.current) return
          setModelSelection(selection)
          setModelUsed(true)
        },
        onUpdate: (draft) => {
          if (controller.signal.aborted || !mountedRef.current) return
          setTitle(draft.suggestedTitle)
          if (draft.summaryText) setSummaryText(draft.summaryText)
        },
      })
      if (!mountedRef.current || controller.signal.aborted) return
      if (res.modelSelection) { setModelSelection(res.modelSelection); setModelUsed(true) }
      const effectiveSummary = stripResidualTitleHeader(res.summaryText)
      if (!effectiveSummary) {
        setError({
          message: 'AI 返回空摘要，请重试或补充指令。',
          code: 'EMPTY_OUTPUT',
          retryable: true,
        })
        return
      }
      setTitle(res.suggestedTitle)
      setSummaryText(effectiveSummary)
      setAiStatus('已生成摘要')
    } catch (err: unknown) {
      if (!mountedRef.current || controller.signal.aborted) return
      setError(toCompressErrorInfo(err, true))
    } finally {
      if (mountedRef.current && generationRef.current === controller) {
        generationRef.current = null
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
      generationRef.current?.abort()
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
          <IconDataOutlineRegular size={15} className={css.inlineCompressIcon} aria-hidden="true" />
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
            onClick={() => { generationRef.current?.abort(); onCancel() }}
          >
            取消
          </button>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
            disabled={busy || selectedCount === 0 || !effectiveSummaryText}
            onClick={() => void handleConfirm()}
          >
            {submitting ? '压缩中...' : '确认压缩'}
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
            <span>{Math.max(pinnedCount, pinnedNodes.length)} 项钉住内容</span>
            <IconChevronDownOutlineRegular
              size={12}
              className={[css.foldSummaryInjectionChevron, pinnedAttrOpen ? css.foldSummaryInjectionChevronOpen : ''].filter(Boolean).join(' ')}
              aria-hidden="true"
            />
          </button>
          {pinnedAttrOpen && pinnedNodes.length > 0 && (
            <ul className={css.inlineCompressPinnedList}>
              {[...walkRetainedItems(pinnedNodes,
                (node) => node.fold ? `fold:${node.fold.foldId}` : node.placementId ?? node.nodeId,
                (node) => node.fold?.pinnedChildren ?? [],
              )].map((pn) => (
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
          aria-label="附加要求（可选）"
          placeholder="附加要求（可选），如：保留文件路径与接口签名"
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
            {generating ? '✨ 生成中…' : '✨ AI 生成摘要'}
          </button>
          {generating && <button type="button" className={`${css.btn} ${css.btnSm}`} onClick={() => stopGeneration()}>停止生成</button>}
          <span className={css.summarizeAiStatus} data-summarize-model="true">
            {modelSelection ? `${modelUsed ? '实际使用' : '将使用'}：${modelSelection.provider}/${modelSelection.model} · 推理 ${modelSelection.reasoningEffort || '默认'}` : modelStatus}
          </span>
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
          disabled={submitting}
          aria-label="摘要标题"
          placeholder="摘要标题"
          onChange={(e) => { if (generationRef.current) stopGeneration(); setTitle(e.target.value) }}
        />
        <textarea
          className={css.editorTextarea}
          rows={6}
          value={summaryText}
          disabled={submitting}
          aria-label="摘要正文"
          placeholder="输入摘要，或点击上方 AI 生成..."
          onChange={(e) => { if (generationRef.current) stopGeneration(); setSummaryText(e.target.value) }}
        />
      </div>

      <div className={css.inlineCompressFoot}>
        <span className={css.editHint}>Esc 取消 · Ctrl/⌘ + Enter 确认压缩</span>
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
