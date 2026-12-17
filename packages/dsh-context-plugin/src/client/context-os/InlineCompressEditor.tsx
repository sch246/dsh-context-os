import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactElement,
} from 'react'
import {
  IconDataOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives'
import { ContextOsApiError, fetchSummaryModel, requestContextualSummary, stripResidualTitleHeader, type SummaryModelSelection } from './api.ts'
import {
  EMPTY_COMPRESSION_DRAFT,
  shouldConfirmOverwriteGeneratedFields,
  type CompressionDraftSnapshot,
} from './draft-compare.ts'
import { ThinkingDisclosure } from './ThinkingDisclosure.tsx'
import css from './ContextOS.module.css'
import type { ContextOsErrorDiagnostics, ChildStepRef } from './types.ts'
import { previewCompression } from './api.ts'

export type CompressionSelection = { placementIds: readonly string[] } | {
  ownerPlacementId: string
  containerPath: readonly ChildStepRef[]
  childSteps: readonly ChildStepRef[]
}
export type CompressionStrategy = 'requireConfirm' | 'forceCompress' | 'branchAndCompress'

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

export type CompressionBranchImpact = {
  readonly kind: 'none' | 'end' | 'middle'
  readonly affectedBranchCount: number
}

export type CompressionDraftReader = () => {
  readonly current: CompressionDraftSnapshot
  readonly baseline: CompressionDraftSnapshot
  readonly generating: boolean
}

interface InlineCompressEditorProps {
  sessionId: string
  selection: CompressionSelection
  revision: number
  currentRevision: number
  busy: boolean
  draftReaderRef?: MutableRefObject<CompressionDraftReader | null>
  onPreview?: (indices: readonly number[] | undefined, revision: number) => void
  onBranchImpactChange?: (impact: CompressionBranchImpact | null) => void
  onHoverBranchCompress?: (hovering: boolean) => void
  onCancel: () => void
  onConfirm: (title: string, text: string, strategy: CompressionStrategy, revision: number) => Promise<void>
}

export function InlineCompressEditor({
  sessionId,
  selection,
  revision,
  currentRevision,
  busy: externalBusy,
  draftReaderRef,
  onPreview,
  onBranchImpactChange,
  onHoverBranchCompress,
  onCancel,
  onConfirm,
}: InlineCompressEditorProps): ReactElement {
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof previewCompression>> | null>(null)
  const [request, setRequest] = useState({ revision })
  const [instruction, setInstruction] = useState('')
  const [title, setTitle] = useState('')
  const [summaryText, setSummaryText] = useState('')
  const [generating, setGenerating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<CompressErrorInfo | null>(null)
  const [aiStatus, setAiStatus] = useState<string | null>(null)
  const [reasoningText, setReasoningText] = useState('')
  const [hasBodyOutput, setHasBodyOutput] = useState(false)
  const initialBaselineRef = useRef<CompressionDraftSnapshot>(EMPTY_COMPRESSION_DRAFT)
  const latestStateRef = useRef<{ current: CompressionDraftSnapshot; generating: boolean }>({
    current: EMPTY_COMPRESSION_DRAFT,
    generating: false,
  })
  latestStateRef.current = {
    current: { title, summaryText, instruction },
    generating,
  }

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

  useEffect(() => {
    const controller = new AbortController()
    setPreview(null)
    setError(null)
    void previewCompression(sessionId, selection, request.revision, controller.signal).then(result => {
      if (!controller.signal.aborted) setPreview(result)
    }).catch(err => { if (!controller.signal.aborted) setError(toCompressErrorInfo(err, false)) })
    return () => controller.abort()
  }, [sessionId, selection, request])
  const selectedCount = 'placementIds' in selection ? selection.placementIds.length : selection.childSteps.length
  const stale = (preview?.revision ?? request.revision) !== currentRevision
  useEffect(() => {
    onPreview?.(stale ? undefined : preview?.frozenIndices, request.revision)
  }, [preview, stale, onPreview, request.revision])
  const busy = generating || submitting || externalBusy || stale || !preview?.frozenCount
  const impact = preview?.branchImpact
  if (draftReaderRef) {
    draftReaderRef.current = () => ({
      current: latestStateRef.current.current,
      baseline: initialBaselineRef.current,
      generating: latestStateRef.current.generating,
    })
  }

  useEffect(() => {
    onBranchImpactChange?.(stale ? null : (impact ?? null))
  }, [impact, stale, onBranchImpactChange])

  useEffect(() => () => {
    if (draftReaderRef) draftReaderRef.current = null
    onBranchImpactChange?.(null)
    onHoverBranchCompress?.(false)
  }, [draftReaderRef, onBranchImpactChange, onHoverBranchCompress])

  useEffect(() => {
    if (!impact || impact.kind === 'none') {
      onHoverBranchCompress?.(false)
    }
  }, [impact, onHoverBranchCompress])
  useEffect(() => { if (stale && generationRef.current) stopGeneration() }, [stale, stopGeneration])

  const handleGenerate = useCallback(async (): Promise<void> => {
    if (busy || generationRef.current || selectedCount === 0) return
    const baseline = initialBaselineRef.current
    if (
      shouldConfirmOverwriteGeneratedFields(
        { title, summaryText },
        { title: baseline.title, summaryText: baseline.summaryText },
      )
    ) {
      const confirmed = window.confirm('当前摘要草稿已有未保存修改，自动生成将覆盖当前标题与正文草稿。确定继续生成吗？')
      if (!confirmed) return
    }
    previewRef.current?.abort()
    const controller = new AbortController()
    generationRef.current = controller
    setGenerating(true)
    setError(null)
    setAiStatus(null)
    setReasoningText('')
    setHasBodyOutput(false)
    try {
      const draft = `请生成用于修改上下文的摘要。编辑框结构与当前草稿（仅供参考，遵守选区范围和输出格式）\n${JSON.stringify({ title, summaryText })}`
      const trimmedInstruction = [instruction.trim(), draft].filter(Boolean).join('\n')
      const res = await requestContextualSummary(sessionId, selection, trimmedInstruction, {
        expectedRevision: request.revision,
        signal: controller.signal,
        onModel: (selection) => {
          if (controller.signal.aborted || !mountedRef.current) return
          setModelSelection(selection)
          setModelUsed(true)
        },
        onReasoning: (delta) => {
          if (controller.signal.aborted || !mountedRef.current) return
          setReasoningText((prev) => prev + delta)
        },
        onUpdate: (draft) => {
          if (controller.signal.aborted || !mountedRef.current) return
          setTitle(draft.suggestedTitle)
          if (draft.summaryText) {
            setHasBodyOutput(true)
            setSummaryText(draft.summaryText)
          }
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
  }, [busy, instruction, title, summaryText, selection, selectedCount, sessionId, request])

  const effectiveSummaryText = stripResidualTitleHeader(summaryText)

  const handleConfirm = useCallback(async (strategy: CompressionStrategy): Promise<void> => {
    if (busy || !effectiveSummaryText || selectedCount === 0) return
    setSubmitting(true)
    setError(null)
    try {
      const finalTitle = title.trim() || '上下文摘要'
      await onConfirm(finalTitle, effectiveSummaryText, strategy, request.revision)
    } catch (err: unknown) {
      if (!mountedRef.current) return
      setError(toCompressErrorInfo(err, false))
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }, [busy, effectiveSummaryText, onConfirm, selectedCount, title, request])

  const handleRootKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && !submitting) {
      e.preventDefault()
      e.stopPropagation()
      generationRef.current?.abort()
      onCancel()
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      e.stopPropagation()
      if (impact?.kind === 'none') void handleConfirm('requireConfirm')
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
            {preview ? `冻结 ${preview.frozenCount} 项 · 保留 ${preview.retainedCount} 项` : '等待预览'}
          </span>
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
          <span
            style={{ display: 'inline-flex' }}
            onMouseEnter={() => {
              if (impact && impact.kind !== 'none') onHoverBranchCompress?.(true)
            }}
            onMouseLeave={() => onHoverBranchCompress?.(false)}
          >
            <button
              type="button"
              className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
              disabled={busy || selectedCount === 0 || !effectiveSummaryText}
              onFocus={() => {
                if (impact && impact.kind !== 'none') onHoverBranchCompress?.(true)
              }}
              onBlur={() => onHoverBranchCompress?.(false)}
              onClick={() => {
                onHoverBranchCompress?.(false)
                void handleConfirm(impact?.kind === 'none' ? 'requireConfirm' : 'branchAndCompress')
              }}
            >
              {impact && impact.kind !== 'none' ? '分支后压缩' : '确认压缩'}
            </button>
          </span>
          {impact?.kind === 'end' && <button type="button" className={`${css.btn} ${css.btnDanger}`}
            disabled={busy || !effectiveSummaryText} onClick={() => void handleConfirm('forceCompress')}>强制压缩</button>}
        </div>
      </div>

      {preview?.warnings.map((warning, i) => <div key={i}>{warning}</div>)}
      {preview?.frozenCount === 0 && <div>没有可以冻结的成员</div>}
      {(stale || error) && <div>
        {stale && '上下文已变化，草稿已保留。'}
        <button type="button" disabled={generating || submitting} onClick={() => setRequest({ revision: currentRevision })}>重新预览</button>
      </div>}
      <div className={css.inlineCompressFields}>
        <input
          type="text"
          className={css.editorInput}
          value={title}
          disabled={submitting}
          aria-label="摘要标题"
          placeholder="摘要标题"
          onChange={(e) => setTitle(e.target.value)}
        />
        <textarea
          className={css.editorTextarea}
          rows={6}
          value={summaryText}
          disabled={submitting}
          aria-label="摘要正文"
          placeholder="输入摘要，或点击下方自动生成..."
          onChange={(e) => setSummaryText(e.target.value)}
        />
      </div>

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
            {generating ? '✨ 生成中…' : '自动生成'}
          </button>
          {generating && <button type="button" className={`${css.btn} ${css.btnSm}`} onClick={() => stopGeneration()}>停止生成</button>}
          <span className={css.summarizeAiStatus} data-summarize-model="true">
            {modelSelection ? `${modelUsed ? '实际使用' : '将使用'}：${modelSelection.provider}/${modelSelection.model} · 推理 ${modelSelection.reasoningEffort || '默认'}` : modelStatus}
          </span>
          {aiStatus && <span className={css.summarizeAiStatus}>{aiStatus}</span>}
        </div>
        {reasoningText && (
          <ThinkingDisclosure text={reasoningText} active={generating && !hasBodyOutput} />
        )}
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

      <div className={css.inlineCompressFoot}>
        <span className={css.editHint}>Esc 取消{impact?.kind === 'none' && ' · Ctrl/⌘ + Enter 确认压缩'}</span>
      </div>

    </div>
  )
}
