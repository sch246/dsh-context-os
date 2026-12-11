/** Read-only source preview modal for ContextOS fold blocks (does not mutate active context). */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from 'react'
import {
  Button,
  IconBranchOutlineRegular,
  IconChevronDownOutlineRegular,
  IconChevronRightOutlineRegular,
  IconPinFillRegular,
  IconUnarchiveOutlineRegular,
  MarkdownText,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatFlowSlotProps } from './host-kit.tsx'
import { useHostKit } from './host-kit.tsx'
import { peekContextFold } from './api.ts'
import css from './ContextOS.module.css'
import type { ContextNodeKind, FoldPeekItem, FoldPeekResult } from './types.ts'

const PAGE_LIMIT = 30

function peekKindLabel(kind: ContextNodeKind): string {
  switch (kind) {
    case 'system': return 'System'
    case 'runtime-context': return 'Runtime'
    case 'context': return '上下文'
    case 'user': return '用户'
    case 'assistant': return '助手'
    case 'reasoning': return '思考'
    case 'tool-pair': return '工具'
    case 'tool-exchange': return '工具交互'
    case 'summary': return '摘要'
    case 'container': return '分组'
    case 'file-ref': return '文件'
    case 'note': return '备注'
  }
}

export interface FoldPeekModalProps {
  readonly sessionId: string
  readonly foldId: string
  readonly editable: boolean
  readonly busy?: boolean
  readonly t: ChatFlowSlotProps['t']
  readonly onClose: () => void
  readonly onSwitchBranch: (tipPlacementId: string) => void
  readonly onUnfold: (foldId: string) => Promise<void> | void
}

export function FoldPeekModal({
  sessionId,
  foldId,
  editable,
  busy = false,
  t,
  onClose,
  onSwitchBranch,
  onUnfold,
}: FoldPeekModalProps): ReactElement {
  const { markdownLabels } = useHostKit().utils
  const titleId = useId()
  const [result, setResult] = useState<FoldPeekResult | null>(null)
  const [items, setItems] = useState<readonly FoldPeekItem[]>([])
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [unfolding, setUnfolding] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({})

  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const mdLabels = useMemo(() => markdownLabels(t), [markdownLabels, t])

  const loadPage = useCallback(async (offset: number, append: boolean): Promise<void> => {
    if (append) {
      setLoadingMore(true)
    } else {
      setLoading(true)
    }
    setError(null)
    try {
      const data = await peekContextFold(sessionId, foldId, { offset, limit: PAGE_LIMIT })
      if (!mountedRef.current) return
      setResult(data)
      setItems((prev) => (append ? [...prev, ...data.items] : [...data.items]))
    } catch (err) {
      if (!mountedRef.current) return
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      if (mountedRef.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }, [foldId, sessionId])

  useEffect(() => {
    setResult(null)
    setItems([])
    setExpandedKeys({})
    void loadPage(0, false)
  }, [loadPage])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !unfolding) {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, unfolding])

  const toggleExpanded = useCallback((key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }))
  }, [])

  const handleUnfoldClick = useCallback(async () => {
    if (!editable || busy || unfolding) return
    setUnfolding(true)
    try {
      await onUnfold(foldId)
      if (mountedRef.current) {
        onClose()
      }
    } finally {
      if (mountedRef.current) {
        setUnfolding(false)
      }
    }
  }, [busy, editable, foldId, onClose, onUnfold, unfolding])

  return (
    <div
      className={css.dialogBackdrop}
      role="presentation"
      data-text-interaction-exclude=""
      data-fold-peek-modal={foldId}
      onClick={() => {
        if (!unfolding) onClose()
      }}
    >
      <div
        className={`${css.dialogCard} ${css.peekDialogCard}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className={css.dialogHead}>
          <div className={css.dialogTitleRow}>
            <h2 id={titleId} className={css.dialogTitle}>
              查看原文{result?.summaryTitle ? ` · ${result.summaryTitle}` : ''}
            </h2>
            {result && (
              <span className={css.pill}>
                共 {result.totalSourceCount} 项
              </span>
            )}
            {result && result.missingSourceCount > 0 && (
              <span className={`${css.pill} ${css.peekWarnPill}`}>
                缺 {result.missingSourceCount} 项
              </span>
            )}
            {result && result.changedSourceCount > 0 && (
              <span className={`${css.pill} ${css.peekWarnPill}`}>
                已改 {result.changedSourceCount} 项
              </span>
            )}
          </div>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            disabled={unfolding}
            aria-label="关闭弹窗"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        {result && result.crossedBranches.length > 0 && (
          <div className={css.peekBranchStrip} data-peek-branches="true">
            <span className={css.peekBranchLabel}>
              <IconBranchOutlineRegular size={12} aria-hidden="true" />
              区间分支出口
            </span>
            <div className={css.peekBranchList}>
              {result.crossedBranches.map((branch) => (
                <div key={branch.forkPlacementId} className={css.peekBranchGroup}>
                  <span className={css.peekBranchForkTitle} title={branch.forkNodeTitle}>
                    {branch.forkNodeTitle || '分叉点'}
                  </span>
                  {branch.siblings.map((sib) => {
                    const isActive = branch.activeSiblingId === sib.id
                    return (
                      <button
                        key={sib.id}
                        type="button"
                        className={[
                          css.btn,
                          css.btnSm,
                          isActive ? css.btnSave : css.btnGhost,
                          css.peekBranchBtn,
                        ].join(' ')}
                        disabled={busy || unfolding}
                        onClick={() => {
                          onSwitchBranch(sib.tipPlacementId)
                          onClose()
                        }}
                      >
                        {sib.label || sib.title || sib.id}
                        {isActive ? ' (当前)' : ''}
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className={css.peekScrollBody}>
          {loading ? (
            <div className={css.drawerEmpty}>正在加载原文…</div>
          ) : error ? (
            <div className={css.bannerError} role="alert">
              <span>{error}</span>
              <button
                type="button"
                className={`${css.btn} ${css.btnSm}`}
                onClick={() => void loadPage(0, false)}
              >
                重试
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className={css.drawerEmpty}>暂无原文记录</div>
          ) : (
            <div className={css.peekItemList}>
              {items.map((item) => {
                const itemKey = `${item.index}:${item.placementId}:${item.nodeId}`
                if (item.status === 'missing') {
                  return (
                    <div
                      key={itemKey}
                      className={css.peekMissingCard}
                      data-peek-status="missing"
                    >
                      <div className={css.peekItemHead}>
                        <div className={css.peekItemMeta}>
                          <span className={css.peekKindBadge}>{peekKindLabel(item.kind)}</span>
                          {item.slotId && <span className={css.peekSlotId}>{item.slotId}</span>}
                          <span className={css.peekItemTitle}>{item.title || peekKindLabel(item.kind)}</span>
                          {item.pinnedAtFold && (
                            <span className={css.peekMutedTag}>压缩时已钉住</span>
                          )}
                        </div>
                      </div>
                      <div className={css.peekMissingNote}>
                        该原文已在其他分支被删除
                      </div>
                    </div>
                  )
                }

                const hasRichDetails = Boolean(
                  item.toolPair
                  || item.toolExchange
                  || (item.fullText && item.fullText.trim() !== item.textPreview.trim()),
                )
                const isExpanded = Boolean(expandedKeys[itemKey])

                return (
                  <div
                    key={itemKey}
                    className={css.peekAliveCard}
                    data-peek-status="alive"
                  >
                    <div className={css.peekItemHead}>
                      <div className={css.peekItemMeta}>
                        <span className={css.peekKindBadge}>{peekKindLabel(item.kind)}</span>
                        {item.slotId && <span className={css.peekSlotId}>{item.slotId}</span>}
                        <span className={css.peekItemTitle}>{item.title || peekKindLabel(item.kind)}</span>
                        {item.pinned && (
                          <span className={css.pinnedTag}>
                            <IconPinFillRegular size={10} aria-hidden="true" />
                            已钉住
                          </span>
                        )}
                        {item.changed && (
                          <span className={css.peekChangedTag}>已修改</span>
                        )}
                      </div>
                      {hasRichDetails && (
                        <button
                          type="button"
                          className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                          aria-expanded={isExpanded}
                          onClick={() => toggleExpanded(itemKey)}
                        >
                          {isExpanded ? (
                            <>
                              <IconChevronDownOutlineRegular size={12} aria-hidden="true" />
                              收起
                            </>
                          ) : (
                            <>
                              <IconChevronRightOutlineRegular size={12} aria-hidden="true" />
                              展开全文
                            </>
                          )}
                        </button>
                      )}
                    </div>

                    {!isExpanded ? (
                      <div className={css.peekPreviewText}>
                        {item.textPreview || '(无正文)'}
                      </div>
                    ) : (
                      <div className={css.peekExpandedBody}>
                        {item.fullText && (
                          <div className={css.peekFullMarkdown}>
                            <MarkdownText text={item.fullText} labels={mdLabels} variant="compact" />
                          </div>
                        )}
                        {item.toolPair && (
                          <div className={css.peekToolBox}>
                            <div className={css.peekToolHead}>
                              调用：{item.toolPair.call.name}
                              {item.toolPair.result.isError ? '（错误）' : ''}
                            </div>
                            <pre className={css.tracePre}>{item.toolPair.call.arguments}</pre>
                            <div className={css.peekToolHead}>输出</div>
                            <pre className={css.tracePre}>{item.toolPair.result.content || '(空)'}</pre>
                          </div>
                        )}
                        {item.toolExchange && (
                          <div className={css.peekToolBox}>
                            {item.toolExchange.calls.map((call) => {
                              const matchedResult = item.toolExchange!.results.find((r) => r.callId === call.callId)
                              return (
                                <div key={call.callId} className={css.peekToolEntry}>
                                  <div className={css.peekToolHead}>
                                    调用：{call.name}
                                    {matchedResult?.isError ? '（错误）' : ''}
                                  </div>
                                  <pre className={css.tracePre}>{call.arguments}</pre>
                                  {matchedResult && (
                                    <>
                                      <div className={css.peekToolHead}>输出</div>
                                      <pre className={css.tracePre}>{matchedResult.content || '(空)'}</pre>
                                    </>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className={css.dialogFoot}>
          <div className={css.peekFootLeft}>
            {result?.hasMore && (
              <Button
                variant="outline"
                size="sm"
                disabled={loadingMore || unfolding}
                onClick={() => void loadPage(items.length, true)}
              >
                {loadingMore ? '加载中…' : `加载更多（已显示 ${items.length}/${result.totalSourceCount}）`}
              </Button>
            )}
          </div>
          <div className={css.dialogFootActions}>
            <Button
              variant="outline"
              disabled={unfolding}
              onClick={onClose}
            >
              关闭
            </Button>
            <Button
              variant="primary"
              disabled={!editable || busy || unfolding}
              onClick={() => void handleUnfoldClick()}
            >
              <IconUnarchiveOutlineRegular size={13} aria-hidden="true" />
              {unfolding ? '正在解压…' : '恢复到当前上下文（解压）'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
