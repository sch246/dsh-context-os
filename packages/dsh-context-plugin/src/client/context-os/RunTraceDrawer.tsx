import { useEffect, useId, useRef, useState, type ReactElement } from 'react'
import { fetchTraceDetail, fetchTraces } from './api.ts'
import type { TraceDetailRecord, TraceSummaryItem } from './types.ts'
import css from './ContextOS.module.css'

export interface RunTraceDrawerProps {
  sessionId: string
  onClose: () => void
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString()
  } catch {
    return String(ts)
  }
}

function formatDuration(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`
  return `${Math.max(0, Math.round(ms))}ms`
}

function roleTagClass(role: 'system' | 'user' | 'assistant' | 'tool'): string {
  switch (role) {
    case 'system':
      return css.tagSystem ?? ''
    case 'user':
      return css.tagUser ?? ''
    case 'assistant':
      return css.tagAssistant ?? ''
    case 'tool':
      return css.tagToolExchange ?? ''
  }
}

export function RunTraceDrawer({ sessionId, onClose }: RunTraceDrawerProps): ReactElement {
  const titleId = useId()
  const [traces, setTraces] = useState<TraceSummaryItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [detail, setDetail] = useState<TraceDetailRecord | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const detailReqSeqRef = useRef(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError(null)
    setSelectedId(null)
    setDetail(null)
    fetchTraces(sessionId, 50)
      .then((list) => {
        if (!active) return
        setTraces(list)
      })
      .catch((err: unknown) => {
        if (!active) return
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [sessionId])

  useEffect(() => {
    const handleKeyDown = (e: globalThis.KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  const openDetail = (runId: string): void => {
    const reqSeq = detailReqSeqRef.current + 1
    detailReqSeqRef.current = reqSeq
    setSelectedId(runId)
    setDetail(null)
    setDetailLoading(true)
    setError(null)
    fetchTraceDetail(sessionId, runId)
      .then((record) => {
        if (detailReqSeqRef.current !== reqSeq) return
        setDetail(record)
      })
      .catch((err: unknown) => {
        if (detailReqSeqRef.current !== reqSeq) return
        setError(err instanceof Error ? err.message : String(err))
      })
      .finally(() => {
        if (detailReqSeqRef.current === reqSeq) {
          setDetailLoading(false)
        }
      })
  }

  return (
    <div
      className={css.drawerBackdrop}
      role="presentation"
      data-text-interaction-exclude=""
      onClick={onClose}
    >
      <div
        className={css.drawerPanel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={css.drawerHead}>
          <div className={css.drawerHeadLeft}>
            <h2 id={titleId} className={css.dialogTitle}>
              RunTrace 只读执行快照
            </h2>
            {selectedId && (
              <button
                type="button"
                className={`${css.btn} ${css.btnSm}`}
                onClick={() => {
                  detailReqSeqRef.current += 1
                  setSelectedId(null)
                  setDetail(null)
                  setDetailLoading(false)
                }}
              >
                ← 返回列表
              </button>
            )}
          </div>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            aria-label="关闭轨迹抽屉"
            onClick={onClose}
          >
            关闭
          </button>
        </div>

        <div className={css.drawerBody}>
          {error && (
            <div className={css.bannerError} role="alert">
              <span>{error}</span>
              <button
                type="button"
                className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                onClick={() => setError(null)}
              >
                关闭
              </button>
            </div>
          )}

          {!selectedId && loading && <div className={css.drawerEmpty}>加载 RunTrace 中...</div>}

          {!selectedId && !loading && traces.length === 0 && (
            <div className={css.drawerEmpty}>
              暂无执行轨迹记录（模型调用后自动写入只读快照）
            </div>
          )}

          {!selectedId &&
            !loading &&
            traces.map((t) => (
              <button
                key={t.runId}
                type="button"
                className={css.traceRow}
                onClick={() => openDetail(t.runId)}
              >
                <div className={css.traceRowTop}>
                  <span className={css.traceRowTitle}>
                    {t.provider}/{t.model}
                  </span>
                  <span className={css.editorMono}>
                    {formatTime(t.startedAt)} · {formatDuration(t.durationMs)}
                  </span>
                </div>
                <div className={css.traceRowPills}>
                  <span className={css.pill}>{t.messageCount} msgs</span>
                  <span className={css.pill}>{t.finishReason}</span>
                  {t.usage &&
                    Object.entries(t.usage).map(([k, v]) => (
                      <span key={k} className={css.pill}>
                        {k}: {v}
                      </span>
                    ))}
                </div>
                {t.assistantPreview && (
                  <div className={css.tracePreview}>{t.assistantPreview}</div>
                )}
              </button>
            ))}

          {selectedId && detailLoading && (
            <div className={css.drawerEmpty}>正在读取 {selectedId}...</div>
          )}

          {selectedId && detail && (
            <>
              <div className={css.traceCard}>
                <div className={css.traceCardHead}>
                  <strong>{detail.runId}</strong>
                  <span className={css.editorMono}>
                    {detail.provider}/{detail.model} ·{' '}
                    {formatDuration(detail.finishedAt - detail.startedAt)}
                  </span>
                </div>

                <div className={css.traceRowPills}>
                  <span className={css.pill}>finish: {detail.response.finishReason}</span>
                  <span className={css.pill}>messages: {detail.request.messages.length}</span>
                  <span className={css.pill}>tools: {detail.request.toolNames.length}</span>
                  <span className={css.pill}>
                    prefixHashes: {detail.request.prefixHashes.length}
                  </span>
                  {detail.response.usage &&
                    Object.entries(detail.response.usage).map(([k, v]) => (
                      <span key={k} className={css.pill}>
                        {k}: {v}
                      </span>
                    ))}
                </div>

                {detail.producedNodeIds.length > 0 && (
                  <div className={css.editorMono}>
                    produced: {detail.producedNodeIds.join(', ')}
                  </div>
                )}

                {detail.request.prefixHashes.length > 0 && (
                  <details className={css.traceDetails}>
                    <summary className={css.traceDetailsSummary}>
                      KV Prefix Hashes（{detail.request.prefixHashes.length} 层前缀哈希）
                    </summary>
                    <div className={css.traceHashList}>
                      {detail.request.prefixHashes.map((hash, idx) => (
                        <span
                          key={`${idx}-${hash}`}
                          className={css.traceHashChip}
                          title={`Message #${idx}: ${hash}`}
                        >
                          <span>#{idx}</span>
                          <span>{hash.slice(0, 12)}</span>
                        </span>
                      ))}
                    </div>
                  </details>
                )}
              </div>

              <div className={css.traceSectionTitle}>
                发给模型的精确 Messages（{detail.request.messages.length}）
              </div>

              {detail.request.messages.map((m, idx) => {
                const prefixHash = detail.request.prefixHashes[idx]
                return (
                  <div key={`${idx}-${m.nodeId ?? m.role}`} className={css.traceCard}>
                    <div className={css.traceRowPills}>
                      <span className={css.editorMono}>#{idx}</span>
                      <span className={`${css.tag} ${roleTagClass(m.role)}`}>{m.role}</span>
                      {m.name && <span className={css.pill}>{m.name}</span>}
                      {m.isError && <span className={css.pill}>isError</span>}
                      {m.callId && <span className={css.editorMono}>{m.callId}</span>}
                      {m.nodeId && <span className={css.editorMono}>{m.nodeId}</span>}
                      {prefixHash && (
                        <span className={css.traceHashChip} title={`prefixHash: ${prefixHash}`}>
                          pf:{prefixHash.slice(0, 8)}
                        </span>
                      )}
                    </div>

                    {m.reasoning && (
                      <details className={css.traceDetails}>
                        <summary className={css.traceDetailsSummary}>
                          Reasoning ({m.reasoning.length} chars)
                        </summary>
                        <pre className={css.tracePre}>{m.reasoning}</pre>
                      </details>
                    )}

                    <pre className={css.tracePre}>{m.content || '(empty)'}</pre>
                  </div>
                )
              })}

              {(detail.response.assistantText || detail.response.reasoning) && (
                <div className={css.traceCard}>
                  <strong className={css.traceSectionTitle}>模型输出</strong>
                  {detail.response.reasoning && (
                    <details className={css.traceDetails}>
                      <summary className={css.traceDetailsSummary}>
                        Response Reasoning ({detail.response.reasoning.length} chars)
                      </summary>
                      <pre className={css.tracePre}>{detail.response.reasoning}</pre>
                    </details>
                  )}
                  {detail.response.assistantText && (
                    <pre className={css.tracePre}>{detail.response.assistantText}</pre>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
