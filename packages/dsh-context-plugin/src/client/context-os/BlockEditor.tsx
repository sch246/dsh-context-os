import { GenerateDraft } from './GenerateDraft.tsx'
import { EMPTY_THINKING_STATE, ThinkingDisclosure, type ThinkingState } from './ThinkingDisclosure.tsx'
import { createFields, useFields, type Fields } from './editor-fields.ts'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MutableRefObject,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react'
import {
  IconApiOutlineRegular,
  IconBrowseOutlineRegular,
  IconContextInjectionOutlineRegular,
  IconDeliverDocRegular,
  IconLayersOutlineRegular,
  IconListPenOutlineRegular,
  IconRightUpOutlineRegular,
  IconThinkOutlineRegular,
  Tooltip,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatFlowSlotProps } from './host-kit.tsx'
import { RunToolButton } from './RunToolButton.tsx'
import { fetchAvailableTools, readWorkspaceFile, setToolResultProjection } from './api.ts'
import type {
  AvailableToolInfo,
  BlockEditPayload,
  ChainNodeView,
  ChildStepRef,
  ContextNodeKind,
  ContextNodeOrigin,
  EditCommitAction,
  FileRefConfig,
  GroupDraftNode,
  GroupInitialChildPatch,
  ManagedPolicy,
  SerializedBlock,
  ToolCallDisplayMeta,
  ToolCallView,
  ToolResultProjectionView,
  ToolExchangeBody,
  ToolPairBody,
} from './types.ts'
import css from './ContextOS.module.css'

const DEFAULT_CONTEXT_OS_COPY = {
  'contextOs.editReasoningAndNotes': '编辑思考与说明',
  'contextOs.editToolNamed': '编辑 {name}',
  'contextOs.fileSync.syncedLive': '已同步预览 · {bytes} 字节（live 模式）',
  'contextOs.fileSync.syncedSnapshot': '已同步 · {bytes} 字节',
  'contextOs.draft.modified': '已修改',
  'contextOs.draft.patched': '已合入',
  'contextOs.draft.done': '完成',
  'contextOs.tool.formatJson': '格式化',
  'contextOs.tool.argsSkeleton': '参数骨架',
  'contextOs.tool.jsonValid': 'JSON 有效',
  'contextOs.tool.jsonInvalid': 'JSON 格式有误',
  'contextOs.tool.richMediaAttached': '含富媒体附件',
  'contextOs.user.attachmentsPreserved': '保留 {count} 个附件',
} as const

type ContextOsCopyKey = keyof typeof DEFAULT_CONTEXT_OS_COPY

export type ToolExchangeEditFocus =
  | { readonly section: 'assistant' }
  | { readonly section: 'call'; readonly callId: string }

export interface BlockEditorProps {
  node: ChainNodeView
  sessionId?: string
  /** A surrounding draft owns persistence only when draftMode is set. */
  insideGroup?: boolean
  allowBranchActions?: boolean
  source?: Fields
  baseline?: NodeFieldsValue | undefined
  summaryMember?: boolean
  /**
   * true = mounted inside a native GroupDraftEditor frame:
   *        renders Cancel + Done ("完成") and keeps `livePayloadGetterRef` synced
   *        so clicking outer group Save/Branch automatically flushes in-progress edits.
   */
  draftMode?: boolean
  /** Optional ref populated with a synchronous getter returning the editor's latest payload. */
  livePayloadGetterRef?: MutableRefObject<(() => BlockEditPayload) | null>
  busy?: boolean
  /** Optional sub-section focus when editing a tool-exchange block from its assistant or tool sub-row. */
  initialToolFocus?: ToolExchangeEditFocus
  onOpenFile?: (path: string) => void
  onHoverAction?: ((action: EditCommitAction | null) => void) | undefined
  onCommit: (action: EditCommitAction, payload: BlockEditPayload) => void | Promise<void>
  onCancel: () => void
  t?: ChatFlowSlotProps['t']
}

export interface DraftTreeNode {
  uid: string
  nodeId?: string
  kind: ContextNodeKind
  title: string
  text?: string
  reasoning?: string
  pinned?: boolean
  managed?: ManagedPolicy
  fileRef?: FileRefConfig
  messageSource?: Readonly<Record<string, unknown>>
  messageRole?: 'user' | 'developer'
  autoGroup?: GroupDraftNode['autoGroup']
  contentBlocks?: readonly unknown[]
  stepId?: string
  toolPair?: ToolPairBody
  toolExchange?: ToolExchangeBody
  children?: DraftTreeNode[]
  /** Presentation-only metadata preserved from original ChainNodeView for native rendering (stripped on commit). */
  placementId?: string
  sliceIndex?: number
  slotId?: string
  bodyFile?: string
  bodyFilePath?: string
  siblings?: ChainNodeView['siblings']
  trigger?: boolean
  signatureStripped?: boolean
  origin?: ContextNodeOrigin
  toolMeta?: Readonly<Record<string, ToolCallDisplayMeta>>
  model?: { readonly provider: string; readonly model: string }
  updatedAt?: number
  estimatedTokens?: number
  omitted?: boolean
  sources?: readonly string[]
}

export interface GroupDraftEditorProps {
  node: ChainNodeView
  sessionId?: string
  /**
   * true = nested sub-group inside a solidified container: renders ONLY Save and Cancel
   * and commits via `group.commitDraft { ownerPlacementId, path, mode: 'save', draft }`.
   */
  insideGroup?: boolean
  busy?: boolean
  initialChildPatch?: GroupInitialChildPatch
  onOpenFile?: (path: string) => void
  onCommit: (action: EditCommitAction, draft: GroupDraftNode) => void | Promise<void>
  onCancel: () => void
  t?: ChatFlowSlotProps['t']
}

const KIND_LABELS: Record<ContextNodeKind, string> = {
  system: 'System',
  'runtime-context': 'Runtime',
  context: '上下文注入',
  user: '用户',
  assistant: '助手',
  reasoning: '思考',
  'tool-pair': '工具调用',
  'tool-exchange': '工具交互',
  summary: '摘要',
  container: '固化组',
  'file-ref': '文件引用',
  note: '备注',
}

const INSERTABLE_GROUP_KINDS: ReadonlyArray<{ readonly kind: ContextNodeKind; readonly label: string }> = [
  { kind: 'user', label: '用户消息' },
  { kind: 'assistant', label: '助手消息' },
  { kind: 'reasoning', label: '思考过程' },
  { kind: 'tool-pair', label: '工具调用' },
  { kind: 'context', label: '上下文注入' },
  { kind: 'file-ref', label: '文件引用' },
  { kind: 'summary', label: '摘要' },
  { kind: 'container', label: '新建子组' },
]

const HOVER_DELAY_MS = 120

let draftUidCounter = 1
function nextDraftUid(): string {
  draftUidCounter += 1
  return `draft_${draftUidCounter}`
}

function getCopy(
  t: ChatFlowSlotProps['t'] | undefined,
  key: ContextOsCopyKey,
  params?: Readonly<Record<string, string | number>>,
): string {
  if (t !== undefined) {
    const translated = t(key, params as Record<string, string | number> | undefined)
    if (translated && translated !== key) {
      return translated
    }
  }
  let text: string = DEFAULT_CONTEXT_OS_COPY[key]
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      text = text.replace(`{${k}}`, String(v))
    }
  }
  return text
}

function formatTokensCompact(n: number): string {
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

function estimateTextTokens(text: string | undefined): number {
  if (!text) return 0
  return Math.max(1, Math.ceil(text.length / 4))
}

function estimateDraftTokens(node: DraftTreeNode): number {
  if (node.kind === 'container') {
    return (node.children ?? []).reduce((sum, child) => sum + estimateDraftTokens(child), 0)
  }
  if (node.kind === 'tool-pair') {
    const tp = node.toolPair
    if (!tp) return node.estimatedTokens ?? 0
    return estimateTextTokens(tp.call.name) + estimateTextTokens(tp.call.arguments) + estimateTextTokens(tp.result.content)
  }
  if (node.kind === 'tool-exchange') {
    const tx = node.toolExchange
    if (!tx) return node.estimatedTokens ?? 0
    let total = estimateTextTokens(tx.assistantText) + estimateTextTokens(tx.reasoning)
    for (const c of tx.calls) total += estimateTextTokens(c.name) + estimateTextTokens(c.arguments)
    for (const r of tx.results) total += estimateTextTokens(r.content)
    return total
  }
  const computed = estimateTextTokens(node.text) + estimateTextTokens(node.reasoning)
  return computed > 0 ? computed : (node.estimatedTokens ?? 0)
}

function estimateRows(text: string, min = 2, max = 14): number {
  if (!text) return min
  const lines = text.split('\n').length
  return Math.max(min, Math.min(max, lines + 1))
}

function firstNonEmptyLine(text: string, maxLen = 60): string {
  const line = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? ''
  if (!line) return ''
  return line.length > maxLen ? `${line.slice(0, maxLen)}…` : line
}

function deriveMessageTitle(
  kind: ContextNodeKind,
  originalTitle: string,
  originalText: string,
  newText: string,
): string {
  const trimmedOrig = originalTitle.trim()
  const origFirst = firstNonEmptyLine(originalText, 60)
  const newFirst = firstNonEmptyLine(newText, 60)
  const genericTitles = new Set<string>([
    '',
    KIND_LABELS[kind],
    '用户消息',
    '助手回复',
    '助手消息',
    '思考过程',
    'User',
    'Assistant',
    'Reasoning',
  ])
  const matchesOriginalFirstLine =
    origFirst.length > 0
    && (trimmedOrig === origFirst
      || origFirst.startsWith(trimmedOrig.replace(/[….]$/, ''))
      || trimmedOrig.startsWith(origFirst.replace(/[….]$/, '')))

  if (genericTitles.has(trimmedOrig) || matchesOriginalFirstLine) {
    return newFirst || KIND_LABELS[kind]
  }
  return trimmedOrig || newFirst || KIND_LABELS[kind]
}

function kindIcon(kind: ContextNodeKind): ReactElement {
  switch (kind) {
    case 'system':
      return <IconBrowseOutlineRegular size={14} />
    case 'runtime-context':
    case 'context':
      return <IconContextInjectionOutlineRegular size={14} />
    case 'reasoning':
      return <IconThinkOutlineRegular size={14} />
    case 'tool-pair':
    case 'tool-exchange':
      return <IconApiOutlineRegular size={14} />
    case 'file-ref':
      return <IconDeliverDocRegular size={14} />
    case 'container':
      return <IconLayersOutlineRegular size={14} />
    default:
      return <IconListPenOutlineRegular size={14} />
  }
}

function getKindTagClass(kind: ContextNodeKind): string {
  switch (kind) {
    case 'system':
      return css.tagSystem ?? ''
    case 'runtime-context':
    case 'context':
      return css.tagRuntimeContext ?? ''
    case 'user':
      return css.tagUser ?? ''
    case 'assistant':
      return css.tagAssistant ?? ''
    case 'reasoning':
      return css.tagReasoning ?? css.tagAssistant ?? ''
    case 'tool-pair':
    case 'tool-exchange':
      return css.tagToolExchange ?? ''
    case 'summary':
      return css.tagSummary ?? ''
    case 'container':
      return css.tagContainer ?? ''
    case 'file-ref':
      return css.tagFileRef ?? ''
    case 'note':
      return css.tagNote ?? ''
  }
}

function extractAttachmentBadges(blocks: readonly unknown[] | undefined): ReadonlyArray<{ readonly kind: 'image' | 'file'; readonly label: string }> {
  if (!blocks || blocks.length === 0) return []
  const items: Array<{ readonly kind: 'image' | 'file'; readonly label: string }> = []
  let imageCount = 0
  for (const raw of blocks) {
    if (!raw || typeof raw !== 'object') continue
    const rec = raw as { type?: string; attachment?: { name?: string } }
    if (rec.type === 'image') {
      imageCount += 1
      items.push({ kind: 'image', label: rec.attachment?.name || `图片 #${imageCount}` })
    } else if (rec.type === 'file') {
      items.push({ kind: 'file', label: rec.attachment?.name || '文件附件' })
    }
  }
  return items
}

function hasToolRichMedia(meta: ToolCallDisplayMeta | undefined): boolean {
  const blocks = meta?.contentBlocks
  if (!Array.isArray(blocks) || blocks.length === 0) return false
  return blocks.some((b) => {
    if (!b || typeof b !== 'object') return false
    const type = (b as { type?: string }).type
    return type !== undefined && type !== 'text'
  })
}

function checkJsonValidity(raw: string): 'valid' | 'invalid' | 'empty' {
  const trimmed = raw.trim()
  if (trimmed === '') return 'empty'
  try {
    JSON.parse(trimmed)
    return 'valid'
  } catch {
    return 'invalid'
  }
}

/* ============================================================================
 * AutoGrowTextarea — smooth content-hugging textarea with cursor-at-end focus
 * ============================================================================ */

interface AutoGrowTextareaProps extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'rows'> {
  readonly minRows?: number
  readonly maxRows?: number
  readonly autoFocusEnd?: boolean
  readonly textareaRef?: (el: HTMLTextAreaElement | null) => void
}

function AutoGrowTextarea({
  value,
  minRows = 2,
  maxRows = 14,
  autoFocusEnd = false,
  textareaRef,
  className,
  onChange,
  ...rest
}: AutoGrowTextareaProps): ReactElement {
  const localRef = useRef<HTMLTextAreaElement | null>(null)
  const stringVal = typeof value === 'string' ? value : ''

  const setRefs = useCallback((el: HTMLTextAreaElement | null): void => {
    localRef.current = el
    textareaRef?.(el)
  }, [textareaRef])

  useLayoutEffect(() => {
    const el = localRef.current
    if (!el) return
    el.style.height = 'auto'
    if (el.scrollHeight > 0) {
      el.style.height = `${el.scrollHeight}px`
    }
  }, [stringVal])

  useEffect(() => {
    if (!autoFocusEnd) return
    const el = localRef.current
    if (!el) return
    el.focus()
    try {
      const end = el.value.length
      el.setSelectionRange(end, end)
    } catch {
      // Ignore selection range errors in restricted inputs
    }
    // Focus only on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <textarea
      {...rest}
      ref={setRefs}
      value={value}
      rows={estimateRows(stringVal, minRows, maxRows)}
      className={className}
      onChange={onChange}
    />
  )
}

/* ============================================================================
 * Tool Pair / Exchange normalizers & Schema helpers
 * ============================================================================ */

function createDefaultToolPair(callId = `call_${nextDraftUid()}`): ToolPairBody {
  return {
    call: { callId, name: '', arguments: '{}' },
    result: { callId, name: '', content: '' },
  }
}

function normalizeToolPairFromChain(
  raw: NonNullable<ChainNodeView['body']['toolPair']>,
): ToolPairBody {
  return {
    call: {
      callId: raw.call.callId,
      name: raw.call.name,
      arguments: raw.call.arguments,
    },
    result: {
      callId: raw.result.callId,
      name: raw.result.name,
      content: raw.result.content,
      ...(raw.result.isError !== undefined ? { isError: raw.result.isError } : {}),
      ...(raw.result.pruned !== undefined ? { pruned: raw.result.pruned } : {}),
    },
  }
}

function normalizeToolExchangeFromChain(
  raw: NonNullable<ChainNodeView['body']['toolExchange']>,
): ToolExchangeBody {
  const calls: ToolCallView[] = raw.calls.map((c) => ({
    callId: c.callId,
    name: c.name,
    arguments: c.arguments,
  }))
  const results: ToolExchangeBody['results'] = raw.results.map((r) => ({
    callId: r.callId,
    name: r.name,
    content: r.content,
    ...(r.isError !== undefined ? { isError: r.isError } : {}),
    ...(r.pruned !== undefined ? { pruned: r.pruned } : {}),
  }))
  return {
    ...(raw.assistantText !== undefined ? { assistantText: raw.assistantText } : {}),
    ...(raw.reasoning !== undefined ? { reasoning: raw.reasoning } : {}),
    calls,
    results,
  }
}

export function buildGroupDraftFromNode(node: ChainNodeView): GroupDraftNode {
  const base: GroupDraftNode = {
    ...(node.slotId !== undefined ? { slotId: node.slotId } : {}),
    ...(!node.nodeId.startsWith(DRAFT_NODE_ID_PREFIX) ? { nodeId: node.nodeId } : {}),
    kind: node.kind,
    title: node.title,
    pinned: node.pinned,
    ...(node.managed !== undefined ? { managed: node.managed } : {}),
    ...(node.fileRef !== undefined
      ? { fileRef: { path: node.fileRef.path, mode: node.fileRef.mode } }
      : {}),
    ...(node.messageSource !== undefined ? { messageSource: node.messageSource } : {}),
    ...(node.messageRole !== undefined ? { messageRole: node.messageRole } : {}),
    ...(node.autoGroup !== undefined ? { autoGroup: node.autoGroup } : {}),
    ...(node.contentBlocks !== undefined ? { contentBlocks: node.contentBlocks } : {}),
    ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
  }

  if (node.kind === 'container') {
    return {
      ...base,
      children: (node.children ?? [])
        .filter(child => !node.compression?.frozenSlotIds.includes(child.slotId ?? ''))
        .map(buildGroupDraftFromNode),
    }
  }

  if (node.kind === 'tool-pair' && node.body.toolPair !== undefined) {
    return {
      ...base,
      toolPair: normalizeToolPairFromChain(node.body.toolPair),
    }
  }

  if (node.kind === 'tool-exchange' && node.body.toolExchange !== undefined) {
    return {
      ...base,
      toolExchange: normalizeToolExchangeFromChain(node.body.toolExchange),
    }
  }

  return {
    ...base,
    ...(node.body.text !== undefined ? { text: node.body.text } : {}),
    ...(node.body.reasoning !== undefined ? { reasoning: node.body.reasoning } : {}),
  }
}

const DRAFT_NODE_ID_PREFIX = '__draft_'

/** Stable effective nodeId used for rendering and step-path addressing of draft nodes. */
export function getDraftEffectiveNodeId(draft: DraftTreeNode): string {
  return draft.nodeId ?? `${DRAFT_NODE_ID_PREFIX}${draft.uid}`
}

/** Convert a live DraftTreeNode back to a ChainNodeView so ContextBlock can render it natively. */
export function draftTreeNodeToChainNodeView(
  draft: DraftTreeNode,
  sourceNode?: ChainNodeView,
): ChainNodeView {
  const estimatedTokens = estimateDraftTokens(draft)
  const placementId = draft.placementId ?? sourceNode?.placementId
  const sliceIndex = draft.sliceIndex ?? sourceNode?.sliceIndex
  const slotId = draft.slotId ?? sourceNode?.slotId
  const bodyFile = draft.bodyFile ?? sourceNode?.bodyFile
  const bodyFilePath = draft.bodyFilePath ?? sourceNode?.bodyFilePath
  const siblings = draft.siblings ?? sourceNode?.siblings
  const trigger = draft.trigger ?? sourceNode?.trigger
  const signatureStripped = draft.signatureStripped ?? sourceNode?.signatureStripped
  const origin = draft.origin ?? sourceNode?.origin
  const toolMeta = draft.toolMeta ?? sourceNode?.toolMeta
  const model = draft.model ?? sourceNode?.model
  const sources = draft.sources ?? sourceNode?.sources

  const base = {
    ...(placementId !== undefined ? { placementId } : {}),
    ...(sliceIndex !== undefined ? { sliceIndex } : {}),
    ...(slotId !== undefined ? { slotId } : {}),
    ...(bodyFile !== undefined ? { bodyFile } : {}),
    ...(bodyFilePath !== undefined ? { bodyFilePath } : {}),
    ...(siblings !== undefined ? { siblings } : {}),
    ...(trigger !== undefined ? { trigger } : {}),
    ...(signatureStripped !== undefined ? { signatureStripped } : {}),
    nodeId: getDraftEffectiveNodeId(draft),
    kind: draft.kind,
    title: draft.title,
    pinned: Boolean(draft.pinned),
    omitted: Boolean(draft.omitted),
    updatedAt: draft.updatedAt ?? sourceNode?.updatedAt ?? Date.now(),
    estimatedTokens,
    ...(draft.managed !== undefined ? { managed: draft.managed } : {}),
    ...(draft.fileRef !== undefined ? { fileRef: draft.fileRef } : {}),
    ...(draft.messageSource !== undefined ? { messageSource: draft.messageSource } : {}),
    ...(draft.messageRole !== undefined ? { messageRole: draft.messageRole } : {}),
    ...(draft.autoGroup !== undefined ? { autoGroup: draft.autoGroup } : {}),
    ...(draft.contentBlocks !== undefined ? { contentBlocks: draft.contentBlocks } : {}),
    ...(draft.stepId !== undefined ? { stepId: draft.stepId } : {}),
    ...(origin !== undefined ? { origin } : {}),
    ...(toolMeta !== undefined ? { toolMeta } : {}),
    ...(model !== undefined ? { model } : {}),
    ...(sources !== undefined ? { sources } : {}),
  }

  if (draft.kind === 'container') {
    return {
      ...base,
      children: (draft.children ?? []).map((child) => draftTreeNodeToChainNodeView(child)),
      body: {},
    }
  }

  if (draft.kind === 'tool-pair') {
    const tp = draft.toolPair ?? createDefaultToolPair()
    return {
      ...base,
      body: {
        toolPair: {
          call: tp.call,
          result: {
            ...tp.result,
            estimatedTokens: estimateTextTokens(tp.result.content),
          },
        },
      },
    }
  }

  if (draft.kind === 'tool-exchange') {
    const tx = draft.toolExchange ?? { calls: [], results: [] }
    return {
      ...base,
      body: {
        toolExchange: {
          ...(tx.assistantText !== undefined ? { assistantText: tx.assistantText } : {}),
          ...(tx.reasoning !== undefined ? { reasoning: tx.reasoning } : {}),
          calls: tx.calls,
          results: tx.results.map((r) => ({
            ...r,
            estimatedTokens: estimateTextTokens(r.content),
          })),
        },
      },
    }
  }

  return {
    ...base,
    effectiveText: draft.text ?? '',
    body: {
      text: draft.text ?? '',
      ...(draft.reasoning !== undefined && draft.reasoning !== '' ? { reasoning: draft.reasoning } : {}),
    },
  }
}

/** Lightweight overlay helper: apply an uncommitted BlockEditPayload directly onto a live ChainNodeView. */
export function applyPayloadToChainNodeView(
  node: ChainNodeView,
  payload: BlockEditPayload,
): ChainNodeView {
  const nextTitle = payload.title
  const nextManaged = payload.managed !== undefined ? payload.managed : node.managed
  const nextFileRef = payload.fileRef !== undefined ? payload.fileRef : node.fileRef
  const nextStepId = payload.stepId !== undefined ? payload.stepId : node.stepId
  const nextMessageRole = payload.messageRole !== undefined ? payload.messageRole : node.messageRole

  const base: ChainNodeView = {
    ...node,
    title: nextTitle,
    ...(nextManaged !== undefined ? { managed: nextManaged } : {}),
    ...(nextFileRef !== undefined ? { fileRef: nextFileRef } : {}),
    ...(nextStepId !== undefined ? { stepId: nextStepId } : {}),
    ...(nextMessageRole !== undefined ? { messageRole: nextMessageRole } : {}),
  }

  if (node.kind === 'tool-pair' && payload.toolPair !== undefined) {
    const tp = payload.toolPair
    const resultTokens = estimateTextTokens(tp.result.content)
    const callTokens = estimateTextTokens(tp.call.name) + estimateTextTokens(tp.call.arguments)
    return {
      ...base,
      estimatedTokens: callTokens + resultTokens,
      body: {
        ...node.body,
        toolPair: {
          call: tp.call,
          result: {
            ...tp.result,
            estimatedTokens: resultTokens,
          },
        },
      },
    }
  }

  if (node.kind === 'tool-exchange' && payload.toolExchange !== undefined) {
    const tx = payload.toolExchange
    let tokens = estimateTextTokens(tx.assistantText ?? '') + estimateTextTokens(tx.reasoning ?? '')
    for (const c of tx.calls) tokens += estimateTextTokens(c.name) + estimateTextTokens(c.arguments)
    const results = tx.results.map((r) => {
      const t = estimateTextTokens(r.content)
      tokens += t
      return { ...r, estimatedTokens: t }
    })
    return {
      ...base,
      estimatedTokens: tokens,
      body: {
        ...node.body,
        toolExchange: {
          ...(tx.assistantText !== undefined ? { assistantText: tx.assistantText } : {}),
          ...(tx.reasoning !== undefined ? { reasoning: tx.reasoning } : {}),
          calls: tx.calls,
          results,
        },
      },
    }
  }

  const nextText = payload.text !== undefined ? payload.text : (node.body.text ?? '')
  const nextReasoning = payload.reasoning !== undefined ? payload.reasoning : node.body.reasoning
  const nextTokens =
    estimateTextTokens(nextText)
    + (nextReasoning ? estimateTextTokens(nextReasoning) : 0)

  return {
    ...base,
    estimatedTokens: nextTokens,
    effectiveText: nextText,
    body: {
      ...node.body,
      text: nextText,
      ...(nextReasoning !== undefined && nextReasoning !== '' ? { reasoning: nextReasoning } : {}),
    },
  }
}

/* ============================================================================
 * Shared 2x2 Role-Aware Action Matrix (hover, keyboard focus, ArrowUp/Down nav)
 * ============================================================================ */

type MatrixColumn = 'branch' | 'save'

export interface ActionMatrix2x2Props {
  generate?: ReactNode
  nodeKind: ContextNodeKind
  busy: boolean
  summaryMember?: boolean | undefined
  onSelect: (action: EditCommitAction) => void
  onCancel: () => void
  onHoverAction?: ((action: EditCommitAction | null) => void) | undefined
  align?: 'start' | 'end' | 'between'
  borderless?: boolean
  /** Compact inline mode for in-place placement inside a header's right action slot. */
  inline?: boolean
  /** Placement of the action bar within the editor. */
  placement?: 'header' | 'footer'
  /** Both header and footer menus open below their buttons by default. */
  popoverSide?: 'up' | 'down'
}

export function ActionMatrix2x2({
  nodeKind,
  generate,
  busy,
  onSelect,
  summaryMember,
  onCancel,
  onHoverAction,
  align = 'end',
  borderless = false,
  inline = false,
  placement,
  popoverSide,
}: ActionMatrix2x2Props): ReactElement {
  const [openCol, setOpenCol] = useState<MatrixColumn | null>(null)
  const enterTimerRef = useRef<number | null>(null)
  const leaveTimerRef = useRef<number | null>(null)
  const savePopoverRef = useRef<HTMLDivElement | null>(null)
  const branchPopoverRef = useRef<HTMLDivElement | null>(null)
  const savePrimaryRef = useRef<HTMLButtonElement | null>(null)
  const branchPrimaryRef = useRef<HTMLButtonElement | null>(null)
  const hoveredActionRef = useRef<EditCommitAction | null>(null)
  const onHoverActionRef = useRef(onHoverAction)
  onHoverActionRef.current = onHoverAction

  const reportHoverAction = useCallback((next: EditCommitAction | null) => {
    const prev = hoveredActionRef.current
    if (prev === next || (prev && next && prev.mode === next.mode && prev.triggerRun === next.triggerRun)) {
      return
    }
    hoveredActionRef.current = next
    onHoverActionRef.current?.(next)
  }, [])

  const clearHoverIfMatches = useCallback((action: EditCommitAction) => {
    const cur = hoveredActionRef.current
    if (cur && cur.mode === action.mode && cur.triggerRun === action.triggerRun) {
      reportHoverAction(null)
    }
  }, [reportHoverAction])

  const hoverPropsFor = (action: EditCommitAction) => ({
    onMouseEnter: () => {
      if (!busy) reportHoverAction(action)
    },
    onMouseLeave: () => clearHoverIfMatches(action),
    onFocus: () => {
      if (!busy) reportHoverAction(action)
    },
    onBlur: () => clearHoverIfMatches(action),
  })

  const isUserMessage = nodeKind === 'user'
  const effectivePlacement: 'header' | 'footer' = placement ?? (inline ? 'header' : 'footer')
  const effectivePopoverSide = popoverSide ?? 'down'
  const caretGlyph = effectivePopoverSide === 'down' ? '▾' : '▴'
  const popoverClassName = [
    css.matrixPopover,
    effectivePopoverSide === 'down' ? css.matrixPopoverDown : '',
    align === 'start' ? css.matrixPopoverAlignStart : '',
  ].filter(Boolean).join(' ')

  const clearTimers = useCallback(() => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current)
      enterTimerRef.current = null
    }
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
  }, [])

  useEffect(() => () => {
    clearTimers()
    reportHoverAction(null)
  }, [clearTimers, reportHoverAction])

  useEffect(() => {
    if (busy || openCol === null) {
      const cur = hoveredActionRef.current
      if (busy) {
        reportHoverAction(null)
      } else if (cur && (cur.mode === 'replaceSubtree' || cur.mode === 'cloneBranch')) {
        reportHoverAction(null)
      }
    }
  }, [busy, openCol, reportHoverAction])

  const handleColEnter = (col: MatrixColumn): void => {
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
      leaveTimerRef.current = null
    }
    if (openCol === col) return
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current)
    }
    enterTimerRef.current = window.setTimeout(() => {
      enterTimerRef.current = null
      setOpenCol(col)
    }, HOVER_DELAY_MS)
  }

  const handleColLeave = (col: MatrixColumn): void => {
    if (enterTimerRef.current !== null) {
      window.clearTimeout(enterTimerRef.current)
      enterTimerRef.current = null
    }
    if (leaveTimerRef.current !== null) {
      window.clearTimeout(leaveTimerRef.current)
    }
    leaveTimerRef.current = window.setTimeout(() => {
      leaveTimerRef.current = null
      setOpenCol((cur) => (cur === col ? null : cur))
    }, HOVER_DELAY_MS)
  }

  const toggleCol = (col: MatrixColumn): void => {
    clearTimers()
    setOpenCol((cur) => (cur === col ? null : col))
  }

  const focusPopoverItem = (col: MatrixColumn, position: 'first' | 'last'): void => {
    window.requestAnimationFrame(() => {
      const container = col === 'branch' ? branchPopoverRef.current : savePopoverRef.current
      if (!container) return
      const items = container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')
      if (items.length === 0) return
      const target = position === 'last' ? items[items.length - 1] : items[0]
      target?.focus()
    })
  }

  const handleColKeyDown = (col: MatrixColumn, e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape' && openCol !== null) {
      e.preventDefault()
      e.stopPropagation()
      clearTimers()
      setOpenCol(null)
      if (col === 'branch') branchPrimaryRef.current?.focus()
      else savePrimaryRef.current?.focus()
      return
    }
    if (openCol === col && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      const container = col === 'branch' ? branchPopoverRef.current : savePopoverRef.current
      if (!container) return
      const items = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')]
      if (items.length === 0) return
      const activeIdx = items.findIndex((el) => el === document.activeElement)
      if (activeIdx >= 0) {
        e.preventDefault()
        e.stopPropagation()
        if (effectivePopoverSide === 'up' && e.key === 'ArrowDown' && activeIdx === items.length - 1) {
          if (col === 'branch') branchPrimaryRef.current?.focus()
          else savePrimaryRef.current?.focus()
          return
        }
        if (effectivePopoverSide === 'down' && e.key === 'ArrowUp' && activeIdx === 0) {
          if (col === 'branch') branchPrimaryRef.current?.focus()
          else savePrimaryRef.current?.focus()
          return
        }
        const delta = e.key === 'ArrowUp' ? -1 : 1
        const nextIdx = (activeIdx + delta + items.length) % items.length
        items[nextIdx]?.focus()
      }
    }
  }

  const selectAction = (action: EditCommitAction): void => {
    clearTimers()
    setOpenCol(null)
    reportHoverAction(null)
    onSelect(action)
  }

  const handleCancelClick = (): void => {
    clearTimers()
    setOpenCol(null)
    reportHoverAction(null)
    onCancel()
  }

  const btnSizeClass = inline ? css.btnSm : css.btnCompact

  return (
    <div
      className={[
        css.editActions,
        borderless || inline ? css.editActionsBorderless : '',
        inline ? css.editActionsInline : '',
        align === 'start' ? css.editActionsStart : '',
        align === 'end' ? css.editActionsEnd : '',
      ].filter(Boolean).join(' ')}
      data-actions-placement={effectivePlacement}
      data-actions-align={align}
      data-popover-side={effectivePopoverSide}
      onMouseLeave={() => reportHoverAction(null)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          reportHoverAction(null)
        }
      }}
    >
      <div className={css.matrix}>
        {generate}
        {summaryMember && <span className={css.editHint}>截断后续前请先解压</span>}
        <button
          type="button"
          className={`${css.btn} ${btnSizeClass} ${css.btnGhost}`}
          disabled={busy}
          title="取消编辑 (Esc)"
          onMouseEnter={() => reportHoverAction(null)}
          onFocus={() => reportHoverAction(null)}
          onClick={handleCancelClick}
        >
          取消
        </button>

        {/* Left Column: Save (primary) + Regenerate / replaceSubtree (popover) */}
        <div
          className={css.matrixCol}
          onMouseEnter={() => handleColEnter('save')}
          onMouseLeave={() => handleColLeave('save')}
          onFocus={() => setOpenCol('save')}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setOpenCol((cur) => (cur === 'save' ? null : cur))
            }
          }}
          onKeyDown={(e) => handleColKeyDown('save', e)}
        >
          {openCol === 'save' && !busy && !summaryMember && (
            <div ref={savePopoverRef} className={popoverClassName} role="menu" aria-label="保存扩展动作">
              <button
                type="button"
                role="menuitem"
                className={`${css.btn} ${css.btnWarn} ${css.matrixPopoverBtn}`}
                title="保存修改并截断当前分支后续内容，立即触发 Agent 重新生成"
                {...hoverPropsFor({ mode: 'replaceSubtree', triggerRun: true })}
                onClick={() => selectAction({ mode: 'replaceSubtree', triggerRun: true })}
              >
                ↻ 重新生成
              </button>
            </div>
          )}
          <button
            ref={savePrimaryRef}
            type="button"
            className={`${css.btn} ${btnSizeClass} ${css.btnSave}`}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={openCol === 'save'}
            title="原地保存修改，保留后续子树 (Ctrl/Cmd+Enter)"
            onMouseEnter={() => reportHoverAction(null)}
            onFocus={() => reportHoverAction(null)}
            onClick={() => selectAction({ mode: 'save', triggerRun: false })}
            onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              toggleCol('save')
            }}
            onKeyDown={(e) => {
              const openKey = effectivePopoverSide === 'down' ? 'ArrowDown' : 'ArrowUp'
              if (e.key === openKey || e.key === 'ContextMenu') {
                e.preventDefault()
                clearTimers()
                setOpenCol('save')
                focusPopoverItem('save', effectivePopoverSide === 'down' ? 'first' : 'last')
              }
            }}
          >
            保存
            <span className={css.btnCaret} aria-hidden="true">{caretGlyph}</span>
          </button>
        </div>

        {/* Right Column: Role-specific default branch action + two-item popover */}
        <div
          className={css.matrixCol}
          onMouseEnter={() => handleColEnter('branch')}
          onMouseLeave={() => handleColLeave('branch')}
          onFocus={() => setOpenCol('branch')}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setOpenCol((cur) => (cur === 'branch' ? null : cur))
            }
          }}
          onKeyDown={(e) => handleColKeyDown('branch', e)}
        >
          {openCol === 'branch' && !busy && !summaryMember && (
            <div ref={branchPopoverRef} className={popoverClassName} role="menu" aria-label="分支扩展动作">
              <button
                type="button"
                role="menuitem"
                className={`${css.btn} ${css.matrixPopoverBtn}`}
                title="编辑并创建新分支，写时复制原后续链，不触发生成"
                {...hoverPropsFor({ mode: 'cloneBranch', triggerRun: false })}
                onClick={() => selectAction({ mode: 'cloneBranch', triggerRun: false })}
              >
                ⧉ 复制并分支
              </button>
              {isUserMessage ? (
                <button
                  type="button"
                  role="menuitem"
                  className={`${css.btn} ${css.matrixPopoverBtn}`}
                  title="编辑并创建新分支停在新节点，不自动触发生成"
                  {...hoverPropsFor({ mode: 'branch', triggerRun: false })}
                  onClick={() => selectAction({ mode: 'branch', triggerRun: false })}
                >
                  ⑂ 分支
                </button>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  className={`${css.btn} ${css.matrixPopoverBtn}`}
                  title="编辑并创建新分支，并立即从新分支触发 Agent 生成"
                  {...hoverPropsFor({ mode: 'branch', triggerRun: true })}
                  onClick={() => selectAction({ mode: 'branch', triggerRun: true })}
                >
                  ▶ 分支生成
                </button>
              )}
            </div>
          )}
          <button
            ref={branchPrimaryRef}
            type="button"
            className={`${css.btn} ${btnSizeClass} ${css.btnPrimary}`}
            disabled={busy}
            aria-haspopup="menu"
            aria-expanded={openCol === 'branch'}
            title={
              isUserMessage
                ? '编辑并创建新分支，立即触发 Agent 生成'
                : '编辑并创建新分支，不自动触发生成'
            }
            {...hoverPropsFor({ mode: 'branch', triggerRun: isUserMessage })}
            onClick={() =>
              selectAction({
                mode: 'branch',
                triggerRun: isUserMessage,
              })
            }
            onContextMenu={(e) => {
              e.preventDefault()
              e.stopPropagation()
              toggleCol('branch')
            }}
            onKeyDown={(e) => {
              const openKey = effectivePopoverSide === 'down' ? 'ArrowDown' : 'ArrowUp'
              if (e.key === openKey || e.key === 'ContextMenu') {
                e.preventDefault()
                clearTimers()
                setOpenCol('branch')
                focusPopoverItem('branch', effectivePopoverSide === 'down' ? 'first' : 'last')
              }
            }}
          >
            {isUserMessage ? '分支生成' : '分支'}
            <span className={css.btnCaret} aria-hidden="true">{caretGlyph}</span>
          </button>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
 * Shared Node Fields & Schema Helpers
 * ============================================================================ */

export interface NodeFieldsValue {
  kind: ContextNodeKind
  title: string
  text: string
  reasoning: string
  managed?: ManagedPolicy
  fileRef?: FileRefConfig
  stepId?: string
  toolPair?: ToolPairBody
  toolExchange?: ToolExchangeBody
  messageRole?: 'user' | 'developer'
}

function buildSchemaSkeletonValue(schema: unknown, depth = 0): unknown {
  if (depth > 4 || !schema || typeof schema !== 'object' || Array.isArray(schema)) {
    return ''
  }
  const rec = schema as Record<string, unknown>
  if (Array.isArray(rec['enum']) && rec['enum'].length > 0) {
    return rec['enum'][0]
  }
  if (rec['const'] !== undefined) {
    return rec['const']
  }
  if (rec['default'] !== undefined) {
    return rec['default']
  }
  const unionCandidates = Array.isArray(rec['anyOf'])
    ? rec['anyOf']
    : Array.isArray(rec['oneOf'])
      ? rec['oneOf']
      : null
  if (unionCandidates && unionCandidates.length > 0) {
    const nonNull = unionCandidates.find(
      (branch) => branch && typeof branch === 'object' && (branch as Record<string, unknown>)['type'] !== 'null',
    )
    if (nonNull) return buildSchemaSkeletonValue(nonNull, depth + 1)
  }

  const rawType = rec['type']
  const primaryType = Array.isArray(rawType)
    ? (rawType.find((item) => typeof item === 'string' && item !== 'null') as string | undefined)
    : typeof rawType === 'string'
      ? rawType
      : rec['properties'] && typeof rec['properties'] === 'object'
        ? 'object'
        : undefined

  switch (primaryType) {
    case 'string':
      return ''
    case 'number':
    case 'integer':
      return 0
    case 'boolean':
      return false
    case 'array':
      return []
    case 'null':
      return null
    case 'object': {
      const props = rec['properties']
      const propsObj = props && typeof props === 'object' && !Array.isArray(props)
        ? (props as Record<string, unknown>)
        : {}
      const reqList = Array.isArray(rec['required'])
        ? rec['required'].filter((k): k is string => typeof k === 'string')
        : []
      const out: Record<string, unknown> = {}
      for (const key of reqList) {
        out[key] = key in propsObj ? buildSchemaSkeletonValue(propsObj[key], depth + 1) : ''
      }
      return out
    }
    default:
      return ''
  }
}

/** Generate minimal valid JSON arguments skeleton from a tool's JSON Schema parameters. */
export function buildToolArgsTemplate(parameters?: Readonly<Record<string, unknown>>): string {
  if (!parameters || typeof parameters !== 'object') return '{}'
  const skeleton = buildSchemaSkeletonValue({
    type: 'object',
    ...parameters,
  })
  if (!skeleton || typeof skeleton !== 'object' || Array.isArray(skeleton)) {
    return '{}'
  }
  const keys = Object.keys(skeleton as Record<string, unknown>)
  return keys.length === 0 ? '{}' : JSON.stringify(skeleton, null, 2)
}

function filterAvailableTools(
  tools: readonly AvailableToolInfo[],
  query: string,
): AvailableToolInfo[] {
  const q = query.trim().toLowerCase()
  if (!q) return tools.slice(0, 30)
  const prefix: AvailableToolInfo[] = []
  const nameHit: AvailableToolInfo[] = []
  const descHit: AvailableToolInfo[] = []
  for (const tool of tools) {
    const nameLower = tool.name.toLowerCase()
    if (nameLower.startsWith(q)) {
      prefix.push(tool)
    } else if (nameLower.includes(q)) {
      nameHit.push(tool)
    } else if (tool.description && tool.description.toLowerCase().includes(q)) {
      descHit.push(tool)
    }
  }
  return [...prefix, ...nameHit, ...descHit].slice(0, 30)
}

/* ============================================================================
 * Specialized U14 Field Editors
 * ============================================================================ */

function ToolResultProjectionPreview({
  sessionId,
  nodeId,
  placementId,
  callId,
  projection,
}: {
  sessionId?: string | undefined
  nodeId?: string | undefined
  placementId?: string | undefined
  callId: string
  projection?: ToolResultProjectionView | undefined
}): ReactElement | null {
  const [restoring, setRestoring] = useState(false)
  if (!projection || (projection.source !== 'explicit' && projection.source !== 'overlay')) {
    return null
  }
  const label = projection.source === 'explicit' ? '当前模型收到显式投影' : '当前模型收到自动精简投影'
  return (
    <div className={css.projectionPreviewBox} data-testid={`editor-projection-preview-${callId}`}>
      <div className={css.projectionPreviewHead}>
        <span>
          {label}
          {projection.rule ? `（${projection.rule}）` : ''}
          {' · 约 '}
          {projection.projectedTokens} / 原文 {projection.rawTokens} tok
        </span>
        {sessionId && (
          <button
            type="button"
            className={css.toolMiniBtn}
            disabled={restoring}
            onClick={() => {
              setRestoring(true)
              void setToolResultProjection({
                sessionId,
                nodeId,
                placementId,
                callId,
                action: 'expand',
                overlayKey: projection.overlayKey,
              }).finally(() => setRestoring(false))
            }}
          >
            {restoring ? '恢复中…' : '恢复原文进上下文'}
          </button>
        )}
      </div>
      <pre className={css.projectionPreviewText}>{projection.text}</pre>
    </div>
  )
}

function ToolPairEditorBody({
  toolPair,
  toolMeta,
  sourceNodeId,
  sourcePlacementId,
  sourceProjection,
  sessionId,
  onChange,
  autoFocusName = false,
  headerActions,
  t,
}: {
  toolPair: ToolPairBody
  toolMeta?: Readonly<Record<string, ToolCallDisplayMeta>>
  sourceNodeId?: string
  sourcePlacementId?: string
  sourceProjection?: ToolResultProjectionView
  sessionId?: string
  onChange: (next: ToolPairBody) => void
  autoFocusName?: boolean
  headerActions?: ReactNode
  t?: ChatFlowSlotProps['t']
}): ReactElement {
  const [availableTools, setAvailableTools] = useState<readonly AvailableToolInfo[]>([])
  const [suggestOpen, setSuggestOpen] = useState(false)
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(0)
  const [editingCallId, setEditingCallId] = useState(false)

  useEffect(() => {
    let cancelled = false
    void fetchAvailableTools(sessionId).then((tools) => {
      if (!cancelled) setAvailableTools(tools)
    })
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const toolByName = useMemo(() => {
    const map = new Map<string, AvailableToolInfo>()
    for (const tool of availableTools) {
      map.set(tool.name, tool)
    }
    return map
  }, [availableTools])

  const { call, result } = toolPair
  const matchedTool = toolByName.get(call.name.trim())
  const suggestions = suggestOpen ? filterAvailableTools(availableTools, call.name) : []
  const jsonState = checkJsonValidity(call.arguments)
  const hasRichMedia = hasToolRichMedia(toolMeta?.[call.callId])

  const updateCall = (patch: { callId?: string; name?: string; arguments?: string }): void => {
    const nextCallId = patch.callId !== undefined ? patch.callId : call.callId
    const nextName = patch.name !== undefined ? patch.name : call.name
    const nextArguments = patch.arguments !== undefined ? patch.arguments : call.arguments
    onChange({
      call: {
        callId: nextCallId,
        name: nextName,
        arguments: nextArguments,
      },
      result: {
        ...result,
        callId: nextCallId,
        name: nextName,
      },
    })
  }

  const updateResult = (patch: { content?: string; isError?: boolean; pruned?: boolean }): void => {
    const nextIsError = patch.isError !== undefined ? patch.isError : result.isError
    const nextPruned = patch.pruned !== undefined ? patch.pruned : result.pruned
    onChange({
      call,
      result: {
        callId: call.callId,
        name: call.name,
        content: patch.content !== undefined ? patch.content : result.content,
        ...(nextIsError !== undefined ? { isError: nextIsError } : {}),
        ...(nextPruned !== undefined ? { pruned: nextPruned } : {}),
      },
    })
  }

  const selectTool = (tool: AvailableToolInfo): void => {
    const trimmedArgs = call.arguments.trim()
    const shouldAutoFill = (trimmedArgs === '' || trimmedArgs === '{}') && tool.parameters !== undefined
    updateCall({
      name: tool.name,
      ...(shouldAutoFill ? { arguments: buildToolArgsTemplate(tool.parameters) } : {}),
    })
    setSuggestOpen(false)
    setActiveSuggestIdx(0)
  }

  const handleFormatJson = (): void => {
    try {
      const parsed: unknown = JSON.parse(call.arguments)
      updateCall({ arguments: JSON.stringify(parsed, null, 2) })
    } catch {
      // Ignore invalid JSON
    }
  }

  return (
    <div className={css.toolPairCardBody}>
      {/* Compact single-row tool header */}
      <div className={css.toolPairTopBar}>
        <span className={css.editorKindIcon} aria-hidden="true">
          <IconApiOutlineRegular size={14} />
        </span>

        <div className={css.toolSuggestWrap}>
          <input
            type="text"
            className={`${css.editorInput} ${css.toolNameInput}`}
            value={call.name}
            autoFocus={autoFocusName}
            onFocus={() => {
              if (availableTools.length > 0) {
                setSuggestOpen(true)
                setActiveSuggestIdx(0)
              }
            }}
            onBlur={() => setSuggestOpen(false)}
            onChange={(e) => {
              updateCall({ name: e.target.value })
              if (availableTools.length > 0) {
                setSuggestOpen(true)
                setActiveSuggestIdx(0)
              }
            }}
            onKeyDown={(e) => {
              if (!suggestOpen || suggestions.length === 0) {
                if (e.key === 'ArrowDown' && availableTools.length > 0) {
                  e.preventDefault()
                  e.stopPropagation()
                  setSuggestOpen(true)
                  setActiveSuggestIdx(0)
                }
                return
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                e.stopPropagation()
                setActiveSuggestIdx((cur) => (cur + 1) % suggestions.length)
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                e.stopPropagation()
                setActiveSuggestIdx((cur) => (cur - 1 + suggestions.length) % suggestions.length)
              } else if (e.key === 'Enter') {
                const chosen = suggestions[activeSuggestIdx] ?? suggestions[0]
                if (chosen) {
                  e.preventDefault()
                  e.stopPropagation()
                  selectTool(chosen)
                }
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setSuggestOpen(false)
              }
            }}
            placeholder="工具名称"
            aria-label="工具名称"
            aria-autocomplete={availableTools.length > 0 ? 'list' : undefined}
            aria-expanded={suggestions.length > 0}
          />
          {suggestions.length > 0 && (
            <div className={css.toolSuggestMenu} role="listbox" aria-label="可用工具补全">
              {suggestions.map((tool, sIdx) => (
                <button
                  key={tool.name}
                  type="button"
                  role="option"
                  aria-selected={sIdx === activeSuggestIdx}
                  className={[
                    css.toolSuggestOption,
                    sIdx === activeSuggestIdx ? css.toolSuggestOptionActive : '',
                  ].filter(Boolean).join(' ')}
                  onMouseDown={(e) => {
                    e.preventDefault()
                    selectTool(tool)
                  }}
                  onMouseEnter={() => setActiveSuggestIdx(sIdx)}
                >
                  <span className={css.toolSuggestName}>{tool.name}</span>
                  {tool.description && (
                    <span className={css.toolSuggestDesc}>{tool.description}</span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>

        {matchedTool && (
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            title="按工具 JSON Schema 生成最小合法参数骨架"
            onClick={() =>
              updateCall({
                arguments: buildToolArgsTemplate(matchedTool.parameters),
              })
            }
          >
            {getCopy(t, 'contextOs.tool.argsSkeleton')}
          </button>
        )}

        <div className={css.toolTopMeta}>
          {editingCallId ? (
            <input
              type="text"
              className={`${css.editorInput} ${css.callIdInput}`}
              value={call.callId}
              autoFocus
              aria-label="callId"
              onChange={(e) => updateCall({ callId: e.target.value })}
              onBlur={() => setEditingCallId(false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') {
                  e.preventDefault()
                  e.stopPropagation()
                  setEditingCallId(false)
                }
              }}
            />
          ) : (
            <button
              type="button"
              className={css.callIdChip}
              title="编辑 callId"
              onClick={() => setEditingCallId(true)}
            >
              {call.callId}
            </button>
          )}
          {headerActions}
        </div>
      </div>

      {/* Section 1: Arguments JSON */}
      <div className={css.toolSection}>
        <div className={css.toolSectionHead}>
          <div className={css.toolSectionTitleGroup}>
            <label className={css.toolSectionLabel}>参数 JSON</label>
            {sessionId && <RunToolButton sessionId={sessionId} call={call} result={result} onResult={updateResult} />}
            {jsonState !== 'empty' && (
              <span
                className={jsonState === 'valid' ? css.jsonDotValid : css.jsonDotInvalid}
                title={
                  jsonState === 'valid'
                    ? getCopy(t, 'contextOs.tool.jsonValid')
                    : getCopy(t, 'contextOs.tool.jsonInvalid')
                }
                aria-label={
                  jsonState === 'valid'
                    ? getCopy(t, 'contextOs.tool.jsonValid')
                    : getCopy(t, 'contextOs.tool.jsonInvalid')
                }
              />
            )}
          </div>
          <button
            type="button"
            className={css.toolMiniBtn}
            disabled={jsonState !== 'valid'}
            title="格式化 JSON 参数"
            onClick={handleFormatJson}
          >
            {getCopy(t, 'contextOs.tool.formatJson')}
          </button>
        </div>
        <AutoGrowTextarea
          className={`${css.editorTextarea} ${css.toolCodeTextarea}`}
          minRows={2}
          maxRows={10}
          value={call.arguments}
          onChange={(e) => updateCall({ arguments: e.target.value })}
          placeholder='{"path": "..."}'
          aria-label="调用参数"
        />
      </div>

      {/* Section 2: Result Output */}
      <div className={css.toolSection}>
        <div className={css.toolSectionHead}>
          <div className={css.toolSectionTitleGroup}>
            <label className={css.toolSectionLabel}>输出</label>
            {hasRichMedia && (
              <span className={css.richMediaPill}>{getCopy(t, 'contextOs.tool.richMediaAttached')}</span>
            )}
          </div>
          <div className={css.toolResultFlags}>
            <label
              className={[
                css.flagTogglePill,
                result.isError ? css.flagTogglePillError : '',
              ].filter(Boolean).join(' ')}
            >
              <input
                type="checkbox"
                className={css.flagToggleInput}
                checked={Boolean(result.isError)}
                onChange={(e) => updateResult({ isError: e.target.checked })}
              />
              错误
            </label>
            <label
              className={[
                css.flagTogglePill,
                result.pruned ? css.flagTogglePillActive : '',
              ].filter(Boolean).join(' ')}
            >
              <input
                type="checkbox"
                className={css.flagToggleInput}
                checked={Boolean(result.pruned)}
                onChange={(e) => updateResult({ pruned: e.target.checked })}
              />
              已裁剪
            </label>
          </div>
        </div>
        <ToolResultProjectionPreview
          sessionId={sessionId}
          nodeId={sourceNodeId}
          placementId={sourcePlacementId}
          callId={result.callId}
          projection={sourceProjection}
        />
        <AutoGrowTextarea
          className={`${css.editorTextarea} ${css.toolOutputTextarea}`}
          minRows={2}
          maxRows={12}
          value={result.content}
          onChange={(e) => updateResult({ content: e.target.value })}
          placeholder="工具返回结果..."
          aria-label="返回结果"
        />
      </div>
    </div>
  )
}

function ToolExchangeEditorBody({
  toolExchange,
  sourceNodeId,
  sourcePlacementId,
  sourceProjections,
  sessionId,
  onChange,
  initialFocus,
  t,
}: {
  toolExchange: ToolExchangeBody
  sourceNodeId?: string
  sourcePlacementId?: string
  sourceProjections?: ReadonlyMap<string, ToolResultProjectionView>
  sessionId?: string
  onChange: (next: ToolExchangeBody) => void
  initialFocus?: ToolExchangeEditFocus
  t?: ChatFlowSlotProps['t']
}): ReactElement {
  const hasInitialAssistantText = Boolean(
    toolExchange.assistantText && toolExchange.assistantText.length > 0,
  )
  const hasInitialReasoning = Boolean(
    toolExchange.reasoning && toolExchange.reasoning.length > 0,
  )
  const [showAssistantText, setShowAssistantText] = useState(
    hasInitialAssistantText || (initialFocus?.section === 'assistant' && !hasInitialReasoning),
  )
  const [showReasoning, setShowReasoning] = useState(
    hasInitialReasoning || initialFocus?.section === 'assistant',
  )
  const [availableTools, setAvailableTools] = useState<readonly AvailableToolInfo[]>([])
  const [openSuggestCallId, setOpenSuggestCallId] = useState<string | null>(null)
  const [activeSuggestIdx, setActiveSuggestIdx] = useState(0)
  const assistantTextRef = useRef<HTMLTextAreaElement | null>(null)
  const reasoningRef = useRef<HTMLTextAreaElement | null>(null)
  const resultRefs = useRef<Map<string, HTMLTextAreaElement>>(new Map())

  useEffect(() => {
    let cancelled = false
    void fetchAvailableTools(sessionId).then((tools) => {
      if (!cancelled) setAvailableTools(tools)
    })
    return () => {
      cancelled = true
    }
  }, [sessionId])

  const toolByName = useMemo(() => {
    const map = new Map<string, AvailableToolInfo>()
    for (const tool of availableTools) {
      map.set(tool.name, tool)
    }
    return map
  }, [availableTools])

  useEffect(() => {
    if (!initialFocus) return
    let target: HTMLTextAreaElement | null = null
    if (initialFocus.section === 'assistant') {
      target = (hasInitialReasoning ? reasoningRef.current : null)
        ?? (hasInitialAssistantText ? assistantTextRef.current : null)
        ?? reasoningRef.current
        ?? assistantTextRef.current
    } else if (initialFocus.section === 'call') {
      target = resultRefs.current.get(initialFocus.callId) ?? null
    }
    if (target) {
      target.focus()
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' })
      }
    }
    // Only focus once on initial mount for the clicked sub-row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const updateAssistantText = (val: string): void => {
    onChange({
      calls: toolExchange.calls,
      results: toolExchange.results,
      ...(val !== '' ? { assistantText: val } : {}),
      ...(toolExchange.reasoning !== undefined ? { reasoning: toolExchange.reasoning } : {}),
    })
  }

  const updateReasoning = (val: string): void => {
    onChange({
      calls: toolExchange.calls,
      results: toolExchange.results,
      ...(toolExchange.assistantText !== undefined
        ? { assistantText: toolExchange.assistantText }
        : {}),
      ...(val !== '' ? { reasoning: val } : {}),
    })
  }

  const updateCall = (
    callId: string,
    patch: { name?: string; arguments?: string },
  ): void => {
    const nextCalls = toolExchange.calls.map((c) =>
      c.callId === callId
        ? {
            callId: c.callId,
            name: patch.name !== undefined ? patch.name : c.name,
            arguments: patch.arguments !== undefined ? patch.arguments : c.arguments,
          }
        : c,
    )
    const nextResults =
      patch.name !== undefined
        ? toolExchange.results.map((r) =>
            r.callId === callId ? { ...r, name: patch.name as string } : r,
          )
        : toolExchange.results
    onChange({
      ...toolExchange,
      calls: nextCalls,
      results: nextResults,
    })
  }

  const selectToolForCall = (call: ToolCallView, tool: AvailableToolInfo): void => {
    const trimmedArgs = call.arguments.trim()
    const shouldAutoFill = (trimmedArgs === '' || trimmedArgs === '{}') && tool.parameters !== undefined
    updateCall(call.callId, {
      name: tool.name,
      ...(shouldAutoFill ? { arguments: buildToolArgsTemplate(tool.parameters) } : {}),
    })
    setOpenSuggestCallId(null)
    setActiveSuggestIdx(0)
  }

  const updateResult = (
    callId: string,
    patch: { content?: string; isError?: boolean; pruned?: boolean },
  ): void => {
    const exists = toolExchange.results.some((r) => r.callId === callId)
    if (exists) {
      onChange({
        ...toolExchange,
        results: toolExchange.results.map((r) => {
          if (r.callId !== callId) return r
          const nextIsError = patch.isError !== undefined ? patch.isError : r.isError
          const nextPruned = patch.pruned !== undefined ? patch.pruned : r.pruned
          return {
            callId: r.callId,
            name: r.name,
            content: patch.content !== undefined ? patch.content : r.content,
            ...(nextIsError !== undefined ? { isError: nextIsError } : {}),
            ...(nextPruned !== undefined ? { pruned: nextPruned } : {}),
          }
        }),
      })
      return
    }
    const matchingCall = toolExchange.calls.find((c) => c.callId === callId)
    const fallbackName = matchingCall?.name ?? 'tool'
    onChange({
      ...toolExchange,
      results: [
        ...toolExchange.results,
        {
          callId,
          name: fallbackName,
          content: patch.content ?? '',
          ...(patch.isError !== undefined ? { isError: patch.isError } : {}),
          ...(patch.pruned !== undefined ? { pruned: patch.pruned } : {}),
        },
      ],
    })
  }

  const addCallPair = (): void => {
    const callId = `call_${nextDraftUid()}`
    onChange({
      ...toolExchange,
      calls: [...toolExchange.calls, { callId, name: 'tool', arguments: '{}' }],
      results: [...toolExchange.results, { callId, name: 'tool', content: '' }],
    })
  }

  const removeCallPair = (callId: string): void => {
    onChange({
      ...toolExchange,
      calls: toolExchange.calls.filter((c) => c.callId !== callId),
      results: toolExchange.results.filter((r) => r.callId !== callId),
    })
  }

  const pairedCallIds = new Set(toolExchange.calls.map((c) => c.callId))
  const orphanResults = toolExchange.results.filter((r) => !pairedCallIds.has(r.callId))

  return (
    <div className={css.toolPairs}>
      <div className={css.editorHead}>
        {!showReasoning && (
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            onClick={() => setShowReasoning(true)}
          >
            + 思考过程
          </button>
        )}
        {!showAssistantText && (
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
            onClick={() => setShowAssistantText(true)}
          >
            + 附带说明
          </button>
        )}
        <button
          type="button"
          className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
          onClick={addCallPair}
        >
          + 添加调用对
        </button>
      </div>

      {showReasoning && (
        <div className={css.editorField} data-editor-section="reasoning">
          <label className={css.toolSectionLabel}>思考过程</label>
          <AutoGrowTextarea
            textareaRef={(el) => { reasoningRef.current = el }}
            className={`${css.editorTextarea} ${css.reasoningTextarea}`}
            minRows={2}
            maxRows={8}
            value={toolExchange.reasoning ?? ''}
            onChange={(e) => updateReasoning(e.target.value)}
            placeholder="模型推理思考内容..."
          />
        </div>
      )}

      {showAssistantText && (
        <div className={css.editorField} data-editor-section="assistantText">
          <label className={css.toolSectionLabel}>附带助手说明</label>
          <AutoGrowTextarea
            textareaRef={(el) => { assistantTextRef.current = el }}
            className={css.editorTextarea}
            minRows={2}
            maxRows={8}
            value={toolExchange.assistantText ?? ''}
            onChange={(e) => updateAssistantText(e.target.value)}
            placeholder="工具调用前附带的模型说明文本..."
          />
        </div>
      )}

      {toolExchange.calls.map((call, idx) => {
        const matchedResult = toolExchange.results.find((r) => r.callId === call.callId)
        const matchedTool = toolByName.get(call.name.trim())
        const suggestions = openSuggestCallId === call.callId
          ? filterAvailableTools(availableTools, call.name)
          : []

        return (
          <div key={call.callId} className={css.toolPair}>
            <div className={css.toolPairHead}>
              <div className={css.editorHead}>
                <span className={css.editorMono}>#{idx + 1}</span>
                <div className={css.toolSuggestWrap}>
                  <input
                    type="text"
                    className={`${css.editorInput} ${css.toolNameInput}`}
                    value={call.name}
                    onFocus={() => {
                      if (availableTools.length > 0) {
                        setOpenSuggestCallId(call.callId)
                        setActiveSuggestIdx(0)
                      }
                    }}
                    onBlur={() => {
                      setOpenSuggestCallId((cur) => (cur === call.callId ? null : cur))
                    }}
                    onChange={(e) => {
                      updateCall(call.callId, { name: e.target.value })
                      if (availableTools.length > 0) {
                        setOpenSuggestCallId(call.callId)
                        setActiveSuggestIdx(0)
                      }
                    }}
                    onKeyDown={(e) => {
                      if (openSuggestCallId !== call.callId || suggestions.length === 0) {
                        if (e.key === 'ArrowDown' && availableTools.length > 0) {
                          e.preventDefault()
                          e.stopPropagation()
                          setOpenSuggestCallId(call.callId)
                          setActiveSuggestIdx(0)
                        }
                        return
                      }
                      if (e.key === 'ArrowDown') {
                        e.preventDefault()
                        e.stopPropagation()
                        setActiveSuggestIdx((cur) => (cur + 1) % suggestions.length)
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault()
                        e.stopPropagation()
                        setActiveSuggestIdx((cur) => (cur - 1 + suggestions.length) % suggestions.length)
                      } else if (e.key === 'Enter') {
                        const chosen = suggestions[activeSuggestIdx] ?? suggestions[0]
                        if (chosen) {
                          e.preventDefault()
                          e.stopPropagation()
                          selectToolForCall(call, chosen)
                        }
                      } else if (e.key === 'Escape') {
                        e.preventDefault()
                        e.stopPropagation()
                        setOpenSuggestCallId(null)
                      }
                    }}
                    placeholder="工具名称"
                    aria-label={`调用 #${idx + 1} 工具名称`}
                    aria-autocomplete={availableTools.length > 0 ? 'list' : undefined}
                    aria-expanded={suggestions.length > 0}
                  />
                  {suggestions.length > 0 && (
                    <div
                      className={css.toolSuggestMenu}
                      role="listbox"
                      aria-label={`调用 #${idx + 1} 可用工具补全`}
                    >
                      {suggestions.map((tool, sIdx) => (
                        <button
                          key={tool.name}
                          type="button"
                          role="option"
                          aria-selected={sIdx === activeSuggestIdx}
                          className={[
                            css.toolSuggestOption,
                            sIdx === activeSuggestIdx ? css.toolSuggestOptionActive : '',
                          ].filter(Boolean).join(' ')}
                          onMouseDown={(e) => {
                            e.preventDefault()
                            selectToolForCall(call, tool)
                          }}
                          onMouseEnter={() => setActiveSuggestIdx(sIdx)}
                        >
                          <span className={css.toolSuggestName}>{tool.name}</span>
                          {tool.description && (
                            <span className={css.toolSuggestDesc}>{tool.description}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <span className={css.callIdChipStatic} title="callId 保持成对绑定">
                  {call.callId}
                </span>
              </div>

              <div className={css.toolResultFlags}>
                <label
                  className={[
                    css.flagTogglePill,
                    matchedResult?.isError ? css.flagTogglePillError : '',
                  ].filter(Boolean).join(' ')}
                >
                  <input
                    type="checkbox"
                    className={css.flagToggleInput}
                    checked={Boolean(matchedResult?.isError)}
                    onChange={(e) => updateResult(call.callId, { isError: e.target.checked })}
                  />
                  错误
                </label>
                <label
                  className={[
                    css.flagTogglePill,
                    matchedResult?.pruned ? css.flagTogglePillActive : '',
                  ].filter(Boolean).join(' ')}
                >
                  <input
                    type="checkbox"
                    className={css.flagToggleInput}
                    checked={Boolean(matchedResult?.pruned)}
                    onChange={(e) => updateResult(call.callId, { pruned: e.target.checked })}
                  />
                  已裁剪
                </label>
                {toolExchange.calls.length > 1 && (
                  <button
                    type="button"
                    className={`${css.btn} ${css.btnSm} ${css.btnDanger}`}
                    title="移除该调用对"
                    onClick={() => removeCallPair(call.callId)}
                  >
                    ×
                  </button>
                )}
              </div>
            </div>

            <div className={css.editorField}>
              <div className={css.editorLabelRow}>
                <label className={css.toolSectionLabel}>参数 JSON</label>
                {sessionId && <RunToolButton sessionId={sessionId} call={call} result={matchedResult}
                  onResult={patch => updateResult(call.callId, patch)} />}
                {matchedTool && (
                  <button
                    type="button"
                    className={css.toolMiniBtn}
                    title="按工具 JSON Schema 生成最小合法参数骨架"
                    onClick={() =>
                      updateCall(call.callId, {
                        arguments: buildToolArgsTemplate(matchedTool.parameters),
                      })
                    }
                  >
                    {getCopy(t, 'contextOs.tool.argsSkeleton')}
                  </button>
                )}
              </div>
              <AutoGrowTextarea
                className={`${css.editorTextarea} ${css.toolCodeTextarea}`}
                minRows={2}
                maxRows={10}
                value={call.arguments}
                onChange={(e) => updateCall(call.callId, { arguments: e.target.value })}
                placeholder='{"path": "..."}'
                aria-label={`调用 #${idx + 1} 参数`}
              />
            </div>

            <div className={css.editorField}>
              <label className={css.toolSectionLabel}>输出</label>
              <ToolResultProjectionPreview
                sessionId={sessionId}
                nodeId={sourceNodeId}
                placementId={sourcePlacementId}
                callId={call.callId}
                projection={sourceProjections?.get(call.callId)}
              />
              <AutoGrowTextarea
                textareaRef={(el) => {
                  if (el) resultRefs.current.set(call.callId, el)
                  else resultRefs.current.delete(call.callId)
                }}
                className={`${css.editorTextarea} ${css.toolOutputTextarea}`}
                minRows={2}
                maxRows={12}
                value={matchedResult?.content ?? ''}
                onChange={(e) => updateResult(call.callId, { content: e.target.value })}
                placeholder="工具返回结果..."
              />
            </div>
          </div>
        )
      })}

      {orphanResults.map((res) => (
        <div key={res.callId} className={css.toolPair}>
          <div className={css.toolPairHead}>
            <div className={css.editorHead}>
              <span className={css.toolSuggestName}>{res.name}</span>
              <span className={css.callIdChipStatic}>{res.callId}</span>
            </div>
            <div className={css.toolResultFlags}>
              <label className={css.flagTogglePill}>
                <input
                  type="checkbox"
                  className={css.flagToggleInput}
                  checked={Boolean(res.isError)}
                  onChange={(e) => updateResult(res.callId, { isError: e.target.checked })}
                />
                错误
              </label>
              <label className={css.flagTogglePill}>
                <input
                  type="checkbox"
                  className={css.flagToggleInput}
                  checked={Boolean(res.pruned)}
                  onChange={(e) => updateResult(res.callId, { pruned: e.target.checked })}
                />
                已裁剪
              </label>
            </div>
          </div>
          <AutoGrowTextarea
            className={`${css.editorTextarea} ${css.toolOutputTextarea}`}
            minRows={2}
            maxRows={10}
            value={res.content}
            onChange={(e) => updateResult(res.callId, { content: e.target.value })}
          />
        </div>
      ))}
    </div>
  )
}

interface FileRefFieldsProps {
  value: NodeFieldsValue
  sessionId?: string
  instanceKey?: string
  onOpenFile?: (path: string) => void
  onChange: (next: NodeFieldsValue) => void
  autoFocusPath?: boolean
  headerActions?: ReactNode
  t?: ChatFlowSlotProps['t']
}

function FileRefEditorBody({
  value,
  sessionId,
  instanceKey,
  onOpenFile,
  onChange,
  autoFocusPath = false,
  headerActions,
  t,
}: FileRefFieldsProps): ReactElement {
  const [syncingFile, setSyncingFile] = useState(false)
  const [syncStatus, setSyncStatus] = useState<{ readonly kind: 'ok' | 'error'; readonly message: string } | null>(null)
  const mountedRef = useRef(true)
  const instanceTokenRef = useRef<symbol>(Symbol('file-ref-editor'))
  const syncGenRef = useRef(0)
  const latestValueRef = useRef(value)
  latestValueRef.current = value
  const latestOnChangeRef = useRef(onChange)
  latestOnChangeRef.current = onChange
  const latestMetaRef = useRef({ sessionId, instanceKey })
  latestMetaRef.current = { sessionId, instanceKey }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      syncGenRef.current += 1
    }
  }, [])

  useEffect(() => {
    syncGenRef.current += 1
    setSyncingFile(false)
    setSyncStatus(null)
  }, [sessionId, instanceKey])

  const invalidatePendingSync = (): void => {
    syncGenRef.current += 1
    setSyncingFile(false)
  }

  const effectiveMode: FileRefConfig['mode'] = value.fileRef?.mode ?? 'snapshot'
  const trimmedFilePath = value.fileRef?.path.trim() ?? ''

  const handleSyncFile = async (): Promise<void> => {
    if (!sessionId || !trimmedFilePath || syncingFile) return
    const reqGen = ++syncGenRef.current
    const reqInstance = instanceTokenRef.current
    const reqSessionId = sessionId
    const reqInstanceKey = instanceKey
    const reqPath = trimmedFilePath
    const reqMode = effectiveMode
    setSyncingFile(true)
    setSyncStatus(null)
    try {
      const res = await readWorkspaceFile(reqSessionId, reqPath)
      if (!mountedRef.current || reqGen !== syncGenRef.current || reqInstance !== instanceTokenRef.current) {
        return
      }
      const latest = latestValueRef.current
      const latestPath = latest.fileRef?.path.trim() ?? ''
      const latestMode: FileRefConfig['mode'] = latest.fileRef?.mode ?? 'snapshot'
      if (
        latest.kind !== 'file-ref'
        || latestPath !== reqPath
        || latestMode !== reqMode
        || latestMetaRef.current.sessionId !== reqSessionId
        || latestMetaRef.current.instanceKey !== reqInstanceKey
      ) {
        return
      }
      latestOnChangeRef.current({
        ...latest,
        text: res.content,
      })
      setSyncStatus({
        kind: 'ok',
        message: getCopy(
          t,
          latestMode === 'live' ? 'contextOs.fileSync.syncedLive' : 'contextOs.fileSync.syncedSnapshot',
          { bytes: res.bytes },
        ),
      })
    } catch (err) {
      if (!mountedRef.current || reqGen !== syncGenRef.current || reqInstance !== instanceTokenRef.current) {
        return
      }
      const latest = latestValueRef.current
      const latestPath = latest.fileRef?.path.trim() ?? ''
      const latestMode: FileRefConfig['mode'] = latest.fileRef?.mode ?? 'snapshot'
      if (
        latest.kind !== 'file-ref'
        || latestPath !== reqPath
        || latestMode !== reqMode
        || latestMetaRef.current.sessionId !== reqSessionId
        || latestMetaRef.current.instanceKey !== reqInstanceKey
      ) {
        return
      }
      setSyncStatus({
        kind: 'error',
        message: err instanceof Error ? err.message : String(err),
      })
    } finally {
      if (mountedRef.current && reqGen === syncGenRef.current && reqInstance === instanceTokenRef.current) {
        setSyncingFile(false)
      }
    }
  }

  return (
    <div className={css.structuredBody}>
      <div className={css.structuredHeadRow}>
        <span className={css.editorKindIcon} aria-hidden="true">
          <IconDeliverDocRegular size={14} />
        </span>
        <input
          type="text"
          className={`${css.editorInput} ${css.inlineTitleInput}`}
          value={value.title}
          onChange={(e) => onChange({ ...value, title: e.target.value })}
          placeholder="片段标题"
          aria-label="片段标题"
        />
        {onOpenFile && trimmedFilePath && (
          <Tooltip label={`打开源文件：${trimmedFilePath}`} side="bottom">
            <button
              type="button"
              className={css.rowIconBtn}
              aria-label="打开源文件"
              onClick={() => onOpenFile(trimmedFilePath)}
            >
              <IconRightUpOutlineRegular size={14} />
            </button>
          </Tooltip>
        )}
        {headerActions && <div className={css.editorHeaderActions}>{headerActions}</div>}
      </div>

      <div className={css.fileRefPathRow}>
        <input
          type="text"
          className={`${css.editorInput} ${css.editorInputGrow}`}
          value={value.fileRef?.path ?? ''}
          onChange={(e) => {
            invalidatePendingSync()
            setSyncStatus(null)
            onChange({
              ...value,
              fileRef: {
                path: e.target.value,
                mode: effectiveMode,
              },
            })
          }}
          placeholder="输入文件路径（如 src/index.ts 或绝对路径）"
          aria-label="引用文件路径"
          autoFocus={autoFocusPath}
        />
        <button
          type="button"
          className={`${css.btn} ${css.btnSm}`}
          disabled={!sessionId || !trimmedFilePath || syncingFile}
          title={!trimmedFilePath ? '请先输入文件路径' : '从磁盘读取最新文件内容并回填下方快照'}
          onClick={() => void handleSyncFile()}
        >
          {syncingFile ? '同步中…' : '同步当前文件'}
        </button>
        <select
          className={`${css.editorSelect} ${css.editorSelectCompact}`}
          aria-label="文件引用模式"
          value={effectiveMode}
          onChange={(e) => {
            invalidatePendingSync()
            setSyncStatus(null)
            onChange({
              ...value,
              fileRef: {
                path: value.fileRef?.path ?? '',
                mode: e.target.value === 'live' ? 'live' : 'snapshot',
              },
            })
          }}
        >
          <option value="snapshot">snapshot</option>
          <option value="live">live</option>
        </select>
      </div>

      {syncStatus && (
        <div
          className={syncStatus.kind === 'error' ? css.fileSyncError : css.fileSyncOk}
          role={syncStatus.kind === 'error' ? 'alert' : 'status'}
        >
          {syncStatus.message}
        </div>
      )}

      {(effectiveMode === 'snapshot' || value.text.length > 0) && (
        <AutoGrowTextarea
          className={`${css.editorTextarea} ${css.toolCodeTextarea}`}
          minRows={3}
          maxRows={12}
          value={value.text}
          onChange={(e) => {
            invalidatePendingSync()
            onChange({ ...value, text: e.target.value })
          }}
          placeholder="快照内容或说明..."
          aria-label="快照正文"
        />
      )}
    </div>
  )
}

export function buildInitialFieldsFromChain(node: ChainNodeView): NodeFieldsValue {
  return {
    kind: node.kind,
    title: node.title,
    text: node.kind === 'reasoning' ? (node.body.text ?? node.body.reasoning ?? '') : (node.body.text ?? ''),
    reasoning: node.kind === 'reasoning' ? '' : (node.body.reasoning ?? ''),
    ...(node.managed !== undefined ? { managed: node.managed } : {}),
    ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
    ...(node.fileRef !== undefined
      ? { fileRef: { path: node.fileRef.path, mode: node.fileRef.mode } }
      : node.kind === 'file-ref'
        ? { fileRef: { path: '', mode: 'snapshot' } }
        : {}),
    ...(node.kind === 'tool-pair'
      ? {
          toolPair: node.body.toolPair !== undefined
            ? normalizeToolPairFromChain(node.body.toolPair)
            : createDefaultToolPair(),
        }
      : {}),
    ...(node.kind === 'tool-exchange' && node.body.toolExchange !== undefined
      ? { toolExchange: normalizeToolExchangeFromChain(node.body.toolExchange) }
      : {}),
    ...(node.messageRole !== undefined
      ? { messageRole: node.messageRole }
      : node.kind === 'context'
        ? { messageRole: 'user' }
        : {}),
  }
}

export function buildPayloadFromFields(
  fields: NodeFieldsValue,
  originalNode: ChainNodeView,
  hadInitialReasoning = Boolean(originalNode.body.reasoning),
): BlockEditPayload {
  const originalText = originalNode.body.text ?? ''
  const title =
    fields.kind === 'user' || fields.kind === 'assistant' || fields.kind === 'reasoning'
      ? deriveMessageTitle(fields.kind, originalNode.title, originalText, fields.text)
      : fields.title.trim() || KIND_LABELS[fields.kind]
  const stepPatch = fields.stepId !== undefined ? { stepId: fields.stepId } : {}

  if (fields.kind === 'file-ref') {
    const fileRef: FileRefConfig = {
      path: fields.fileRef?.path.trim() ?? '',
      mode: fields.fileRef?.mode ?? 'snapshot',
    }
    return {
      title,
      fileRef,
      ...stepPatch,
      ...(fields.text !== '' || fileRef.mode === 'snapshot' ? { text: fields.text } : {}),
    }
  }

  if (fields.kind === 'reasoning') {
    return {
      title,
      text: fields.text,
      ...stepPatch,
    }
  }

  if (fields.kind === 'tool-pair') {
    const tp = fields.toolPair ?? createDefaultToolPair()
    const toolTitle = tp.call.name.trim() || originalNode.title.trim() || KIND_LABELS['tool-pair']
    return {
      title: toolTitle,
      toolPair: tp,
      ...stepPatch,
    }
  }

  if (fields.kind === 'tool-exchange') {
    return {
      title,
      toolExchange: fields.toolExchange ?? { calls: [], results: [] },
      ...stepPatch,
    }
  }

  return {
    title,
    text: fields.text,
    ...stepPatch,
    ...(fields.reasoning !== ''
      ? { reasoning: fields.reasoning }
      : hadInitialReasoning
        ? { reasoning: '' }
        : {}),
    ...(fields.managed !== undefined ? { managed: fields.managed } : {}),
    ...(fields.kind === 'context'
      ? { messageRole: fields.messageRole ?? 'user' }
      : fields.messageRole !== undefined
        ? { messageRole: fields.messageRole }
        : {}),
  }
}

/* ============================================================================
 * 1. BlockEditor — True In-Place WYSIWYG single-node editor (U14)
 * ============================================================================ */

export function BlockEditor({
  node,
  sessionId,
  insideGroup,
  allowBranchActions,
  summaryMember,
  draftMode = false,
  livePayloadGetterRef,
  busy = false,
  initialToolFocus,
  onOpenFile,
  onHoverAction,
  source,
  baseline,
  onCommit,
  onCancel,
  t,
}: BlockEditorProps): ReactElement {
  const isInsideGroup =
    draftMode || (insideGroup !== undefined ? insideGroup : allowBranchActions === false)
  const [localInitial] = useState<NodeFieldsValue>(() => buildInitialFieldsFromChain(node))
  const [local] = useState(() => source ?? createFields(localInitial))
  const effectiveBaseline = baseline ?? localInitial
  const fields = useFields(source ?? local)
  const [summaryInstruction, setSummaryInstruction] = useState('')
  const [draftReasoning, setDraftReasoning] = useState<ThinkingState>(EMPTY_THINKING_STATE)
  const setFields = (source ?? local).write
  const hadInitialReasoning = Boolean(node.body.reasoning && node.body.reasoning.length > 0)
  const [legacyReasoningOpen, setLegacyReasoningOpen] = useState(hadInitialReasoning)

  const latestPayloadBuilderRef = useRef<() => BlockEditPayload>(() =>
    buildPayloadFromFields(fields, node, hadInitialReasoning),
  )
  latestPayloadBuilderRef.current = () => buildPayloadFromFields(fields, node, hadInitialReasoning)

  useLayoutEffect(() => {
    if (!livePayloadGetterRef) return
    const getter = (): BlockEditPayload => latestPayloadBuilderRef.current()
    livePayloadGetterRef.current = getter
    return () => {
      if (livePayloadGetterRef.current === getter) {
        livePayloadGetterRef.current = null
      }
    }
  }, [livePayloadGetterRef])

  const submit = useCallback(
    (action: EditCommitAction): void => {
      if (busy) return
      void onCommit(action, latestPayloadBuilderRef.current())
    },
    [busy, onCommit],
  )

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      submit({ mode: 'save', triggerRun: false })
    }
  }

  const thinkingNode = draftReasoning.text
    ? <ThinkingDisclosure text={draftReasoning.text} active={draftReasoning.active} />
    : null

  const renderActionBar = ({
    placement,
    align,
    borderless = false,
  }: {
    placement: 'header' | 'footer'
    align: 'start' | 'end'
    borderless?: boolean
  }): ReactElement => {
    const generate = sessionId && <GenerateDraft sessionId={sessionId} source={source ?? local} baseline={effectiveBaseline} busy={busy}
      summaryInstruction={summaryMember ? summaryInstruction : undefined} onReasoningChange={setDraftReasoning} />
    const inline = placement === 'header'
    const btnSizeClass = inline ? css.btnSm : css.btnCompact
    const containerClass = [
      css.editActions,
      borderless || inline ? css.editActionsBorderless : '',
      inline ? css.editActionsInline : '',
      align === 'start' ? css.editActionsStart : css.editActionsEnd,
    ].filter(Boolean).join(' ')

    if (draftMode) {
      return (
        <div
          className={containerClass}
          data-actions-placement={placement}
          data-actions-align={align}
        >
          <div className={css.matrix}>
            {generate}
            <button
              type="button"
              className={`${css.btn} ${btnSizeClass} ${css.btnGhost}`}
              disabled={busy}
              title="取消此项修改 (Esc)"
              onClick={onCancel}
            >
              取消
            </button>
            <button
              type="button"
              className={`${css.btn} ${btnSizeClass} ${css.btnPrimary}`}
              disabled={busy}
              title="写回外层组草稿 (Ctrl/Cmd+Enter)"
              onClick={() => submit({ mode: 'save', triggerRun: false })}
            >
              {getCopy(t, 'contextOs.draft.done')}
            </button>
          </div>
        </div>
      )
    }

    if (!isInsideGroup || allowBranchActions) {
      return (
        <ActionMatrix2x2
          nodeKind={node.kind}
          generate={generate}
          busy={busy}
          inline={inline}
          placement={placement}
          align={align}
          borderless={borderless}
          summaryMember={summaryMember}
          onHoverAction={onHoverAction}
          onSelect={submit}
          onCancel={onCancel}
        />
      )
    }

    return (
      <div
        className={containerClass}
        data-actions-placement={placement}
        data-actions-align={align}
      >
        <div className={css.matrix}>
          {generate}
          <button
            type="button"
            className={`${css.btn} ${btnSizeClass} ${css.btnGhost}`}
            disabled={busy}
            title="取消编辑 (Esc)"
            onClick={onCancel}
          >
            取消
          </button>
          <button
            type="button"
            className={`${css.btn} ${btnSizeClass} ${css.btnPrimary}`}
            disabled={busy}
            title="原地保存修改 (Ctrl/Cmd+Enter)"
            onClick={() => submit({ mode: 'save', triggerRun: false })}
          >
            保存
          </button>
        </div>
      </div>
    )
  }

  /* ---- 1. User message: In-place right-aligned editable bubble ---- */
  if (node.kind === 'user') {
    const attachments = extractAttachmentBadges(node.contentBlocks)
    const hasLegacyReasoning = fields.reasoning.length > 0

    return (
      <div
        className={css.userEditorWrap}
        data-editor-variant="user-bubble"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        <div className={css.userBubbleEditor}>
          {attachments.length > 0 && (
            <div className={css.userEditorAttachments} data-editor-attachments="true">
              <span className={css.userAttachmentSummary}>
                {getCopy(t, 'contextOs.user.attachmentsPreserved', { count: attachments.length })}
              </span>
              {attachments.map((att, idx) => (
                <span key={`${att.kind}:${idx}`} className={css.userAttachmentChip}>
                  {att.label}
                </span>
              ))}
            </div>
          )}

          <AutoGrowTextarea
            className={css.userBubbleTextarea}
            minRows={1}
            maxRows={14}
            value={fields.text}
            onChange={(e) => setFields((prev) => ({ ...prev, text: e.target.value }))}
            placeholder="输入消息内容..."
            aria-label="用户消息内容"
            autoFocusEnd
          />

          {hasLegacyReasoning && (
            <div className={css.legacyReasoningStrip}>
              <div className={css.legacyReasoningHead}>
                <label className={css.editorLabel}>历史残留思考过程（模型不可见）</label>
                <button
                  type="button"
                  className={`${css.btn} ${css.btnSm} ${css.btnDanger}`}
                  onClick={() => setFields((prev) => ({ ...prev, reasoning: '' }))}
                >
                  清空
                </button>
              </div>
              <textarea
                className={`${css.editorTextarea} ${css.editorTextareaSm}`}
                rows={estimateRows(fields.reasoning, 2, 6)}
                value={fields.reasoning}
                readOnly
                aria-label="历史残留思考过程"
              />
            </div>
          )}
        </div>

        {thinkingNode}
        <div className={css.userEditorFooter}>
          {renderActionBar({ placement: 'footer', align: 'end', borderless: true })}
        </div>
      </div>
    )
  }

  /* ---- 2. Assistant message: Full-width in-place prose editor ---- */
  if (node.kind === 'assistant') {
    return (
      <div
        className={css.assistantInlineEditor}
        data-editor-variant="assistant-inline"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        {/* Only show reasoning block for legacy assistant nodes that already carry body.reasoning */}
        {hadInitialReasoning && (
          <div className={css.legacyAssistantReasoning} data-editor-section="reasoning">
            <div className={css.legacyReasoningHead}>
              <span className={css.reasoningHeadLabel}>
                <IconThinkOutlineRegular size={13} />
                思考过程
              </span>
              <div className={css.legacyReasoningOps}>
                <button
                  type="button"
                  className={css.toolMiniBtn}
                  onClick={() => setLegacyReasoningOpen((open) => !open)}
                >
                  {legacyReasoningOpen ? '收起' : '展开'}
                </button>
                {fields.reasoning.length > 0 && (
                  <button
                    type="button"
                    className={`${css.toolMiniBtn} ${css.toolMiniBtnDanger}`}
                    onClick={() => setFields((prev) => ({ ...prev, reasoning: '' }))}
                  >
                    清空
                  </button>
                )}
              </div>
            </div>
            {legacyReasoningOpen && (
              <AutoGrowTextarea
                className={`${css.editorTextarea} ${css.reasoningTextarea}`}
                minRows={2}
                maxRows={8}
                value={fields.reasoning}
                onChange={(e) => setFields((prev) => ({ ...prev, reasoning: e.target.value }))}
                placeholder="思考过程..."
                aria-label="思考过程"
              />
            )}
          </div>
        )}

        <div className={css.assistantProseSurface} data-editor-section="body">
          <AutoGrowTextarea
            className={css.assistantProseTextarea}
            minRows={2}
            maxRows={16}
            value={fields.text}
            onChange={(e) => setFields((prev) => ({ ...prev, text: e.target.value }))}
            placeholder="输入助手回复..."
            aria-label="助手消息内容"
            autoFocusEnd
          />
        </div>

        {thinkingNode}
        {renderActionBar({ placement: 'footer', align: 'start', borderless: true })}
      </div>
    )
  }

  /* ---- 3. Reasoning atom: Light left-guide inline editor ---- */
  if (node.kind === 'reasoning') {
    return (
      <div
        className={css.reasoningInlineEditor}
        data-editor-variant="reasoning-inline"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        <div className={css.reasoningTopBar}>
          <span className={css.reasoningTopLeft}>
            <IconThinkOutlineRegular size={14} />
            <span className={css.reasoningTopTitle}>思考过程</span>
          </span>
          <div className={css.editorHeaderActions}>
            {renderActionBar({ placement: 'header', align: 'end', borderless: true })}
          </div>
        </div>
        {thinkingNode}
        <div className={css.reasoningFieldWrap} data-editor-section="reasoning">
          <AutoGrowTextarea
            className={css.reasoningInlineTextarea}
            minRows={2}
            maxRows={14}
            value={fields.text}
            onChange={(e) => setFields((prev) => ({ ...prev, text: e.target.value }))}
            placeholder="输入思考过程内容..."
            aria-label="思考过程"
            autoFocusEnd
          />
        </div>
      </div>
    )
  }

  /* ---- 4. Tool-pair atom: Single-layer refined dual-section tool card ---- */
  if (node.kind === 'tool-pair') {
    return (
      <div
        className={css.toolPairCard}
        data-editor-variant="tool-pair-card"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        <ToolPairEditorBody
          toolPair={fields.toolPair ?? createDefaultToolPair()}
          {...(node.toolMeta !== undefined ? { toolMeta: node.toolMeta } : {})}
          sourceNodeId={node.nodeId}
          {...(node.placementId !== undefined ? { sourcePlacementId: node.placementId } : {})}
          {...(node.body.toolPair?.result.projection !== undefined
            ? { sourceProjection: node.body.toolPair.result.projection }
            : {})}
          {...(sessionId !== undefined ? { sessionId } : {})}
          onChange={(nextToolPair) => setFields((prev) => ({ ...prev, toolPair: nextToolPair }))}
          autoFocusName
          headerActions={renderActionBar({ placement: 'header', align: 'end', borderless: true })}
          {...(t !== undefined ? { t } : {})}
        />
        {thinkingNode}
      </div>
    )
  }

  /* ---- 5. File-ref: Compact single-layer path + sync + snapshot editor ---- */
  if (node.kind === 'file-ref') {
    return (
      <div
        className={css.structuredInlineEditor}
        data-editor-variant="file-ref-inline"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        <FileRefEditorBody
          value={fields}
          {...(sessionId !== undefined ? { sessionId } : {})}
          instanceKey={node.placementId ?? node.nodeId}
          {...(onOpenFile !== undefined ? { onOpenFile } : {})}
          onChange={setFields}
          autoFocusPath
          headerActions={renderActionBar({ placement: 'header', align: 'end', borderless: true })}
          {...(t !== undefined ? { t } : {})}
        />
        {thinkingNode}
      </div>
    )
  }

  /* ---- 6. Legacy tool-exchange: Refined single-layer card ---- */
  if (node.kind === 'tool-exchange') {
    return (
      <div
        className={css.toolPairCard}
        data-editor-variant="tool-exchange-card"
        data-text-interaction-exclude=""
        onKeyDown={handleKeyDown}
      >
        <div className={css.structuredHeadRow}>
          <span className={css.editorKindIcon} aria-hidden="true">
            <IconApiOutlineRegular size={14} />
          </span>
          <input
            type="text"
            className={`${css.editorInput} ${css.inlineTitleInput}`}
            value={fields.title}
            onChange={(e) => setFields((prev) => ({ ...prev, title: e.target.value }))}
            placeholder="片段标题"
            aria-label="片段标题"
          />
          <div className={css.editorHeaderActions}>
            {renderActionBar({ placement: 'header', align: 'end', borderless: true })}
          </div>
        </div>
        {thinkingNode}
        <ToolExchangeEditorBody
          toolExchange={fields.toolExchange ?? { calls: [], results: [] }}
          sourceNodeId={node.nodeId}
          {...(node.placementId !== undefined ? { sourcePlacementId: node.placementId } : {})}
          sourceProjections={new Map(
            (node.body.toolExchange?.results ?? [])
              .filter((r) => r.projection !== undefined)
              .map((r) => [r.callId, r.projection!] as const),
          )}
          {...(sessionId !== undefined ? { sessionId } : {})}
          onChange={(nextToolExchange) => setFields((prev) => ({ ...prev, toolExchange: nextToolExchange }))}
          {...(initialToolFocus !== undefined ? { initialFocus: initialToolFocus } : {})}
          {...(t !== undefined ? { t } : {})}
        />
      </div>
    )
  }

  /* ---- 7. Structured blocks: context / runtime-context / system / summary / note ---- */
  const isContextKind = node.kind === 'context'
  const isManagedKind = node.kind === 'runtime-context'
  const effectiveManaged: ManagedPolicy = fields.managed ?? 'auto'
  const hasLegacyReasoning = fields.reasoning.length > 0

  if (summaryMember && draftMode) {
    return (
      <div
        className={css.summaryEmbeddedEditor}
        data-editor-variant="summary-embedded"
        data-text-interaction-exclude=""
      >
        <div className={css.editorField} data-editor-section="body">
          <AutoGrowTextarea
            className={css.editorTextarea}
            minRows={4}
            maxRows={14}
            aria-label="摘要正文"
            value={fields.text}
            onChange={(e) => setFields((prev) => ({ ...prev, text: e.target.value }))}
            placeholder="输入摘要正文，或点击下方自动生成..."
            autoFocusEnd
          />
        </div>

        {sessionId && (
          <div className={css.inlineCompressAiBar}>
            <input
              type="text"
              className={css.editorInput}
              value={summaryInstruction}
              disabled={busy}
              aria-label="摘要生成要求"
              placeholder="生成要求（可选）"
              onChange={(e) => setSummaryInstruction(e.target.value)}
            />
            <div className={css.inlineCompressAiControls}>
              <GenerateDraft
                sessionId={sessionId}
                source={source ?? local}
                baseline={effectiveBaseline}
                busy={busy}
                summaryInstruction={summaryInstruction}
                onReasoningChange={setDraftReasoning}
              />
            </div>
            {thinkingNode}
          </div>
        )}

        {hasLegacyReasoning && (
          <div className={css.legacyReasoningStrip}>
            <div className={css.legacyReasoningHead}>
              <label className={css.editorLabel}>历史残留思考过程（模型不可见）</label>
              <button
                type="button"
                className={`${css.btn} ${css.btnSm} ${css.btnDanger}`}
                onClick={() => setFields((prev) => ({ ...prev, reasoning: '' }))}
              >
                清空
              </button>
            </div>
            <textarea
              className={`${css.editorTextarea} ${css.editorTextareaSm}`}
              rows={3}
              value={fields.reasoning}
              readOnly
            />
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      className={css.structuredInlineEditor}
      data-editor-variant="structured-inline"
      data-text-interaction-exclude=""
      onKeyDown={handleKeyDown}
    >
      <div className={css.structuredHeadRow}>
        <span className={css.editorKindIcon} aria-hidden="true">
          {kindIcon(node.kind)}
        </span>
        <input
          type="text"
          className={`${css.editorInput} ${css.inlineTitleInput}`}
          value={fields.title}
          onChange={(e) => setFields((prev) => ({ ...prev, title: e.target.value }))}
          placeholder={summaryMember ? '摘要标题' : '片段标题'}
          aria-label={summaryMember ? '摘要标题' : '片段标题'}
        />

        {isContextKind && !summaryMember && (
          <select
            className={`${css.editorSelect} ${css.editorSelectCompact}`}
            aria-label="注入消息角色"
            value={fields.messageRole ?? 'user'}
            onChange={(e) =>
              setFields((prev) => ({
                ...prev,
                messageRole: e.target.value === 'developer' ? 'developer' : 'user',
              }))
            }
          >
            <option value="user">user</option>
            <option value="developer">developer</option>
          </select>
        )}

        {isManagedKind && (
          <select
            className={`${css.editorSelect} ${css.editorSelectCompact}`}
            aria-label="托管策略"
            value={effectiveManaged}
            onChange={(e) =>
              setFields((prev) => ({
                ...prev,
                managed: e.target.value === 'locked' ? 'locked' : 'auto',
              }))
            }
          >
            <option value="auto">auto</option>
            <option value="locked">locked</option>
          </select>
        )}

        <div className={css.editorHeaderActions}>
          {renderActionBar({ placement: 'header', align: 'end', borderless: true })}
        </div>
      </div>

      {thinkingNode}

      {isManagedKind && effectiveManaged === 'auto' && (
        <div className={css.editorWarnNote} role="status">
          <span>当前为 auto 自动同步，下次请求可能覆写手工编辑。</span>
          <button
            type="button"
            className={`${css.btn} ${css.btnSm} ${css.btnWarn}`}
            onClick={() => setFields((prev) => ({ ...prev, managed: 'locked' }))}
          >
            切换为 locked
          </button>
        </div>
      )}

      {summaryMember && sessionId && (
        <div className={css.editorField}>
          <input className={css.editorInput} value={summaryInstruction} aria-label="摘要生成要求"
            placeholder="生成要求（可选）" onChange={e => setSummaryInstruction(e.target.value)} />
        </div>
      )}
      <div className={css.editorField} data-editor-section="body">
        <AutoGrowTextarea
          className={css.editorTextarea}
          minRows={3}
          maxRows={14}
          aria-label={summaryMember ? '摘要正文' : undefined}
          value={fields.text}
          onChange={(e) => setFields((prev) => ({ ...prev, text: e.target.value }))}
          placeholder="输入正文内容..."
          autoFocusEnd
        />
      </div>

      {hasLegacyReasoning && (
        <div className={css.legacyReasoningStrip}>
          <div className={css.legacyReasoningHead}>
            <label className={css.editorLabel}>历史残留思考过程（模型不可见）</label>
            <button
              type="button"
              className={`${css.btn} ${css.btnSm} ${css.btnDanger}`}
              onClick={() => setFields((prev) => ({ ...prev, reasoning: '' }))}
            >
              清空
            </button>
          </div>
          <textarea
            className={`${css.editorTextarea} ${css.editorTextareaSm}`}
            rows={estimateRows(fields.reasoning, 2, 6)}
            value={fields.reasoning}
            readOnly
            aria-label="历史残留思考过程"
          />
        </div>
      )}
    </div>
  )
}

/* ============================================================================
 * 2. GroupDraftEditor — Native group edit frame & recursive draft tree (U14)
 * ============================================================================ */

function attachUids(node: GroupDraftNode, sourceNode?: ChainNodeView): DraftTreeNode {
  const sourceChildren = sourceNode?.kind === 'container' ? (sourceNode.children ?? []) : []
  return {
    uid: nextDraftUid(),
    ...(node.nodeId !== undefined ? { nodeId: node.nodeId } : {}),
    kind: node.kind,
    title: node.title,
    ...(node.text !== undefined ? { text: node.text } : {}),
    ...(node.reasoning !== undefined ? { reasoning: node.reasoning } : {}),
    ...(node.pinned !== undefined ? { pinned: node.pinned } : {}),
    ...(node.managed !== undefined ? { managed: node.managed } : {}),
    ...(node.fileRef !== undefined
      ? { fileRef: { path: node.fileRef.path, mode: node.fileRef.mode } }
      : {}),
    ...(node.messageSource !== undefined ? { messageSource: node.messageSource } : {}),
    ...(node.messageRole !== undefined ? { messageRole: node.messageRole } : {}),
    ...(node.autoGroup !== undefined ? { autoGroup: node.autoGroup } : {}),
    ...(node.contentBlocks !== undefined ? { contentBlocks: node.contentBlocks } : {}),
    ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
    ...(node.toolPair !== undefined ? { toolPair: node.toolPair } : {}),
    ...(node.toolExchange !== undefined ? { toolExchange: node.toolExchange } : {}),
    ...(sourceNode?.placementId !== undefined ? { placementId: sourceNode.placementId } : {}),
    ...(sourceNode?.sliceIndex !== undefined ? { sliceIndex: sourceNode.sliceIndex } : {}),
    ...(sourceNode?.slotId !== undefined ? { slotId: sourceNode.slotId } : {}),
    ...(sourceNode?.bodyFile !== undefined ? { bodyFile: sourceNode.bodyFile } : {}),
    ...(sourceNode?.bodyFilePath !== undefined ? { bodyFilePath: sourceNode.bodyFilePath } : {}),
    ...(sourceNode?.siblings !== undefined ? { siblings: sourceNode.siblings } : {}),
    ...(sourceNode?.trigger !== undefined ? { trigger: sourceNode.trigger } : {}),
    ...(sourceNode?.signatureStripped !== undefined ? { signatureStripped: sourceNode.signatureStripped } : {}),
    ...(sourceNode?.origin !== undefined ? { origin: sourceNode.origin } : {}),
    ...(sourceNode?.toolMeta !== undefined ? { toolMeta: sourceNode.toolMeta } : {}),
    ...(sourceNode?.model !== undefined ? { model: sourceNode.model } : {}),
    ...(sourceNode?.updatedAt !== undefined ? { updatedAt: sourceNode.updatedAt } : {}),
    ...(sourceNode?.estimatedTokens !== undefined ? { estimatedTokens: sourceNode.estimatedTokens } : {}),
    ...(sourceNode?.omitted ? { omitted: true } : {}),
    ...(sourceNode?.sources !== undefined ? { sources: sourceNode.sources } : {}),
    ...(node.kind === 'container'
      ? {
          children: (node.children ?? []).map((child, idx) => attachUids(child, sourceChildren[idx])),
        }
      : {}),
  }
}

export function stripUids(node: DraftTreeNode): GroupDraftNode {
  const cleanTitle = node.title.trim() || KIND_LABELS[node.kind]
  const persistedNodeId =
    node.nodeId !== undefined && !node.nodeId.startsWith(DRAFT_NODE_ID_PREFIX)
      ? node.nodeId
      : undefined
  const base: GroupDraftNode = {
    ...(persistedNodeId !== undefined ? { nodeId: persistedNodeId } : {}),
    kind: node.kind,
    title: cleanTitle,
    ...(node.pinned !== undefined ? { pinned: node.pinned } : {}),
    ...(node.managed !== undefined ? { managed: node.managed } : {}),
    ...(node.messageSource !== undefined ? { messageSource: node.messageSource } : {}),
    ...(node.messageRole !== undefined ? { messageRole: node.messageRole } : {}),
    ...(node.autoGroup !== undefined ? { autoGroup: node.autoGroup } : {}),
    ...(node.contentBlocks !== undefined ? { contentBlocks: node.contentBlocks } : {}),
    ...(node.stepId !== undefined ? { stepId: node.stepId } : {}),
  }

  if (node.kind === 'container') {
    return {
      ...base,
      children: (node.children ?? []).map(stripUids),
    }
  }

  if (node.kind === 'file-ref') {
    const mode = node.fileRef?.mode ?? 'snapshot'
    return {
      ...base,
      fileRef: {
        path: node.fileRef?.path.trim() ?? '',
        mode,
      },
      ...(node.text !== undefined && (node.text !== '' || mode === 'snapshot') ? { text: node.text } : {}),
    }
  }

  if (node.kind === 'tool-pair') {
    return {
      ...base,
      toolPair: node.toolPair ?? createDefaultToolPair(),
    }
  }

  if (node.kind === 'tool-exchange') {
    return {
      ...base,
      toolExchange: node.toolExchange ?? { calls: [], results: [] },
    }
  }

  return {
    ...base,
    text: node.text ?? '',
    ...(node.reasoning !== undefined ? { reasoning: node.reasoning } : {}),
  }
}

export function createEmptyDraftChild(kind: ContextNodeKind): DraftTreeNode {
  const uid = nextDraftUid()
  const title = KIND_LABELS[kind]
  const updatedAt = Date.now()

  if (kind === 'container') {
    return { uid, kind, title: '新建子组', children: [], updatedAt }
  }
  if (kind === 'file-ref') {
    return { uid, kind, title, text: '', fileRef: { path: '', mode: 'snapshot' }, updatedAt }
  }
  if (kind === 'context') {
    return { uid, kind, title, text: '', messageRole: 'user', updatedAt }
  }
  if (kind === 'tool-pair') {
    return {
      uid,
      kind,
      title,
      toolPair: createDefaultToolPair(`call_${uid}`),
      updatedAt,
    }
  }
  if (kind === 'tool-exchange') {
    const callId = `call_${uid}`
    return {
      uid,
      kind,
      title,
      toolExchange: {
        calls: [{ callId, name: 'tool', arguments: '{}' }],
        results: [{ callId, name: 'tool', content: '' }],
      },
      updatedAt,
    }
  }
  if (kind === 'system' || kind === 'runtime-context') {
    return { uid, kind, title, text: '', managed: 'locked', updatedAt }
  }
  return { uid, kind, title, text: '', updatedAt }
}

export function serializedBlockToDraftTreeNode(block: SerializedBlock): DraftTreeNode {
  const uid = nextDraftUid()
  const updatedAt = Date.now()
  return {
    uid,
    kind: block.kind,
    title: block.title,
    ...(block.text !== undefined ? { text: block.text } : {}),
    ...(block.reasoning !== undefined ? { reasoning: block.reasoning } : {}),
    ...(block.pinned !== undefined ? { pinned: block.pinned } : {}),
    ...(block.managed !== undefined ? { managed: block.managed } : {}),
    ...(block.fileRef !== undefined
      ? { fileRef: { path: block.fileRef.path, mode: block.fileRef.mode } }
      : {}),
    ...(block.messageSource !== undefined ? { messageSource: block.messageSource } : {}),
    ...(block.messageRole !== undefined ? { messageRole: block.messageRole } : {}),
    ...(block.autoGroup !== undefined ? { autoGroup: block.autoGroup } : {}),
    ...(block.contentBlocks !== undefined ? { contentBlocks: block.contentBlocks } : {}),
    ...(block.stepId !== undefined ? { stepId: block.stepId } : {}),
    ...(block.toolPair !== undefined ? { toolPair: block.toolPair } : {}),
    ...(block.toolExchange !== undefined ? { toolExchange: block.toolExchange } : {}),
    ...(block.kind === 'container'
      ? { children: (block.children ?? []).map(serializedBlockToDraftTreeNode) }
      : {}),
    updatedAt,
  }
}

export function draftTreeNodeToSerializedBlock(node: DraftTreeNode): SerializedBlock {
  const clean = stripUids(node)
  return {
    kind: clean.kind,
    title: clean.title,
    ...(clean.text !== undefined ? { text: clean.text } : {}),
    ...(clean.reasoning !== undefined ? { reasoning: clean.reasoning } : {}),
    ...(clean.pinned !== undefined ? { pinned: clean.pinned } : {}),
    ...(clean.managed !== undefined ? { managed: clean.managed } : {}),
    ...(clean.fileRef !== undefined ? { fileRef: clean.fileRef } : {}),
    ...(clean.messageSource !== undefined ? { messageSource: clean.messageSource } : {}),
    ...(clean.messageRole !== undefined ? { messageRole: clean.messageRole } : {}),
    ...(clean.autoGroup !== undefined ? { autoGroup: clean.autoGroup } : {}),
    ...(clean.contentBlocks !== undefined ? { contentBlocks: clean.contentBlocks } : {}),
    ...(clean.stepId !== undefined ? { stepId: clean.stepId } : {}),
    ...(clean.toolPair !== undefined ? { toolPair: clean.toolPair } : {}),
    ...(clean.toolExchange !== undefined ? { toolExchange: clean.toolExchange } : {}),
    ...(clean.kind === 'container'
      ? { children: (node.children ?? []).map(draftTreeNodeToSerializedBlock) }
      : {}),
  }
}

export function applyPayloadToDraftNode(node: DraftTreeNode, payload: BlockEditPayload): DraftTreeNode {
  const isToolKind = node.kind === 'tool-exchange' || node.kind === 'tool-pair'
  return {
    ...node,
    title: payload.title,
    ...(payload.stepId !== undefined ? { stepId: payload.stepId } : {}),
    ...(payload.managed !== undefined ? { managed: payload.managed } : {}),
    ...(payload.fileRef !== undefined
      ? { fileRef: { path: payload.fileRef.path, mode: payload.fileRef.mode } }
      : {}),
    ...(payload.toolPair !== undefined ? { toolPair: payload.toolPair } : {}),
    ...(payload.toolExchange !== undefined ? { toolExchange: payload.toolExchange } : {}),
    ...(payload.messageRole !== undefined ? { messageRole: payload.messageRole } : {}),
    ...(!isToolKind && payload.text !== undefined ? { text: payload.text } : {}),
    ...(payload.reasoning !== undefined ? { reasoning: payload.reasoning } : {}),
  }
}

function updateNodeInTree(
  root: DraftTreeNode,
  targetUid: string,
  updater: (node: DraftTreeNode) => DraftTreeNode,
): DraftTreeNode {
  if (root.uid === targetUid) {
    return updater(root)
  }
  if (root.kind !== 'container' || !root.children) {
    return root
  }
  let changed = false
  const nextChildren = root.children.map((child) => {
    const updated = updateNodeInTree(child, targetUid, updater)
    if (updated !== child) changed = true
    return updated
  })
  return changed ? { ...root, children: nextChildren } : root
}

function removeNodeInTree(root: DraftTreeNode, targetUid: string): DraftTreeNode {
  if (root.kind !== 'container' || !root.children) {
    return root
  }
  let changed = false
  const nextChildren: DraftTreeNode[] = []
  for (const child of root.children) {
    if (child.uid === targetUid) {
      changed = true
      continue
    }
    const updated = removeNodeInTree(child, targetUid)
    if (updated !== child) changed = true
    nextChildren.push(updated)
  }
  return changed ? { ...root, children: nextChildren } : root
}

function insertChildInTree(
  root: DraftTreeNode,
  containerUid: string,
  targetIndex: number,
  created: DraftTreeNode,
): DraftTreeNode {
  if (root.uid === containerUid && root.kind === 'container') {
    const existing = root.children ?? []
    const clamped = Math.max(0, Math.min(existing.length, targetIndex))
    const nextChildren = [...existing.slice(0, clamped), created, ...existing.slice(clamped)]
    return { ...root, children: nextChildren }
  }
  if (root.kind !== 'container' || !root.children) {
    return root
  }
  let changed = false
  const nextChildren = root.children.map((child) => {
    const updated = insertChildInTree(child, containerUid, targetIndex, created)
    if (updated !== child) changed = true
    return updated
  })
  return changed ? { ...root, children: nextChildren } : root
}

function findMatchingChildIndex(children: readonly DraftTreeNode[], step: ChildStepRef): number {
  const atIndex = children[step.index]
  if (atIndex && getDraftEffectiveNodeId(atIndex) === step.expectedNodeId) {
    return step.index
  }
  return -1
}

function findDraftNodeByUid(root: DraftTreeNode, uid: string): DraftTreeNode | null {
  if (root.uid === uid) return root
  if (root.kind !== 'container' || !root.children) return null
  for (const child of root.children) {
    const found = findDraftNodeByUid(child, uid)
    if (found) return found
  }
  return null
}

function containsDraftUid(node: DraftTreeNode, targetUid: string): boolean {
  if (node.uid === targetUid) return true
  if (node.kind !== 'container' || !node.children) return false
  return node.children.some((child) => containsDraftUid(child, targetUid))
}

function hasPinnedDraftRecursive(node: DraftTreeNode): boolean {
  if (node.pinned) return true
  if (node.kind === 'container' && node.children?.length) {
    return node.children.some(hasPinnedDraftRecursive)
  }
  return false
}

export function resolveDraftNodeAtPath(
  root: DraftTreeNode,
  path: readonly ChildStepRef[],
): DraftTreeNode | null {
  let cursor: DraftTreeNode = root
  for (let i = 0; i < path.length; i += 1) {
    const step = path[i]!
    const children = cursor.children
    if (!children) return null
    const matchIdx = findMatchingChildIndex(children, step)
    if (matchIdx < 0) return null
    const child = children[matchIdx]!
    if (i < path.length - 1 && child.kind !== 'container') return null
    cursor = child
  }
  return cursor
}

export function findDraftNodeByEffectiveId(
  root: DraftTreeNode,
  targetNodeId: string,
): DraftTreeNode | null {
  if (getDraftEffectiveNodeId(root) === targetNodeId) return root
  if (root.kind !== 'container' || !root.children) return null
  for (const child of root.children) {
    const found = findDraftNodeByEffectiveId(child, targetNodeId)
    if (found) return found
  }
  return null
}

export function updateDraftNodeAtPath(
  root: DraftTreeNode,
  path: readonly ChildStepRef[],
  updater: (node: DraftTreeNode) => DraftTreeNode,
): DraftTreeNode {
  if (path.length === 0) return updater(root)
  const target = resolveDraftNodeAtPath(root, path)
  if (!target) return root
  return updateNodeInTree(root, target.uid, updater)
}

export function removeDraftChildAtPath(
  root: DraftTreeNode,
  path: readonly ChildStepRef[],
): DraftTreeNode {
  if (path.length === 0) return root
  const target = resolveDraftNodeAtPath(root, path)
  if (!target) return root
  return removeNodeInTree(root, target.uid)
}

export function removeDraftChildrenInContainer(
  root: DraftTreeNode,
  containerPath: readonly ChildStepRef[],
  childSteps: readonly ChildStepRef[],
  respectPinned: boolean,
): {
  readonly draft: DraftTreeNode
  readonly removedCount: number
  readonly skippedPinnedCount: number
} {
  const container = resolveDraftNodeAtPath(root, containerPath)
  if (!container || container.kind !== 'container' || !container.children) {
    return { draft: root, removedCount: 0, skippedPinnedCount: 0 }
  }
  const removeIndices = new Set<number>()
  let skippedPinnedCount = 0
  for (const step of childSteps) {
    const matchIdx = findMatchingChildIndex(container.children, step)
    if (matchIdx < 0) continue
    const child = container.children[matchIdx]!
    if (respectPinned && hasPinnedDraftRecursive(child)) {
      skippedPinnedCount += 1
      continue
    }
    removeIndices.add(matchIdx)
  }
  if (removeIndices.size === 0) {
    return { draft: root, removedCount: 0, skippedPinnedCount }
  }
  const nextDraft = updateNodeInTree(root, container.uid, (node) => ({
    ...node,
    children: (node.children ?? []).filter((_child, idx) => !removeIndices.has(idx)),
  }))
  return { draft: nextDraft, removedCount: removeIndices.size, skippedPinnedCount }
}

export function insertDraftChildrenAtPath(
  root: DraftTreeNode,
  containerPath: readonly ChildStepRef[],
  targetIndex: number,
  items: readonly DraftTreeNode[],
): DraftTreeNode {
  if (items.length === 0) return root
  const container = resolveDraftNodeAtPath(root, containerPath)
  if (!container || container.kind !== 'container') return root
  return updateNodeInTree(root, container.uid, (node) => {
    const existing = node.children ?? []
    const clamped = Math.max(0, Math.min(existing.length, targetIndex))
    return {
      ...node,
      children: [...existing.slice(0, clamped), ...items, ...existing.slice(clamped)],
    }
  })
}

export function canMoveDraftChildByPath(
  root: DraftTreeNode,
  sourcePath: readonly ChildStepRef[],
  targetContainerPath: readonly ChildStepRef[],
): boolean {
  if (sourcePath.length === 0) return false
  const sourceNode = resolveDraftNodeAtPath(root, sourcePath)
  const targetContainer = resolveDraftNodeAtPath(root, targetContainerPath)
  if (!sourceNode || !targetContainer || targetContainer.kind !== 'container') return false
  if (containsDraftUid(sourceNode, targetContainer.uid)) return false
  return true
}

function pruneEmptySubgroupAncestors(
  root: DraftTreeNode,
  ancestorUids: readonly string[],
  protectedUid: string,
): DraftTreeNode {
  let current = root
  for (let i = ancestorUids.length - 1; i >= 1; i -= 1) {
    const uid = ancestorUids[i]!
    if (uid === protectedUid) break
    const node = findDraftNodeByUid(current, uid)
    if (!node || node.kind !== 'container') break
    if ((node.children?.length ?? 0) > 0) break
    if (containsDraftUid(node, protectedUid)) break
    current = removeNodeInTree(current, uid)
  }
  return current
}

export function moveDraftChildByPath(
  root: DraftTreeNode,
  sourcePath: readonly ChildStepRef[],
  targetContainerPath: readonly ChildStepRef[],
  targetIndex: number,
): DraftTreeNode | null {
  if (sourcePath.length === 0) return null
  const sourceNode = resolveDraftNodeAtPath(root, sourcePath)
  const targetContainer = resolveDraftNodeAtPath(root, targetContainerPath)
  if (!sourceNode || !targetContainer || targetContainer.kind !== 'container') return null
  if (containsDraftUid(sourceNode, targetContainer.uid)) return null

  const sourceParentPath = sourcePath.slice(0, -1)
  const sourceParent = resolveDraftNodeAtPath(root, sourceParentPath)
  if (!sourceParent || sourceParent.kind !== 'container') return null

  const sourceIndex = sourcePath[sourcePath.length - 1]!.index
  const sameParent = sourceParent.uid === targetContainer.uid
  const adjustedIndex = sameParent && sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
  if (sameParent && adjustedIndex === sourceIndex) return null

  // Collect ancestor UIDs of sourceParent before mutating so we can prune emptied nested subgroups.
  const sourceAncestorUids: string[] = [root.uid]
  let cur: DraftTreeNode = root
  for (const step of sourceParentPath) {
    const next = cur.children?.[step.index]
    if (!next) break
    sourceAncestorUids.push(next.uid)
    cur = next
  }

  const afterRemove = removeNodeInTree(root, sourceNode.uid)
  const afterInsert = insertChildInTree(afterRemove, targetContainer.uid, adjustedIndex, sourceNode)
  if (!sameParent && sourceParent.uid !== root.uid) {
    return pruneEmptySubgroupAncestors(afterInsert, sourceAncestorUids, targetContainer.uid)
  }
  return afterInsert
}

export function solidifyDraftChildrenInContainer(
  root: DraftTreeNode,
  containerPath: readonly ChildStepRef[],
  childSteps: readonly ChildStepRef[],
  title = '子组',
): DraftTreeNode {
  const container = resolveDraftNodeAtPath(root, containerPath)
  if (!container || container.kind !== 'container' || !container.children || childSteps.length === 0) {
    return root
  }
  const sorted = [...childSteps].sort((a, b) => a.index - b.index)
  const start = sorted[0]!.index
  const end = sorted[sorted.length - 1]!.index
  if (start < 0 || end >= container.children.length || end - start + 1 !== sorted.length) {
    return root
  }
  for (const step of sorted) {
    if (findMatchingChildIndex(container.children, step) < 0) return root
  }
  const groupedChildren = container.children.slice(start, end + 1)
  const newSubgroup: DraftTreeNode = {
    uid: nextDraftUid(),
    kind: 'container',
    title,
    children: groupedChildren,
    updatedAt: Date.now(),
  }
  return updateNodeInTree(root, container.uid, (node) => {
    const existing = node.children ?? []
    return {
      ...node,
      children: [...existing.slice(0, start), newSubgroup, ...existing.slice(end + 1)],
    }
  })
}

export function ungroupDraftChildAtPath(
  root: DraftTreeNode,
  path: readonly ChildStepRef[],
): DraftTreeNode {
  if (path.length === 0) return root
  const target = resolveDraftNodeAtPath(root, path)
  if (!target || target.kind !== 'container') return root
  const parentPath = path.slice(0, -1)
  const parent = resolveDraftNodeAtPath(root, parentPath)
  if (!parent || parent.kind !== 'container') return root
  const targetIdx = path[path.length - 1]!.index
  return updateNodeInTree(root, parent.uid, (node) => {
    const existing = node.children ?? []
    const at = existing[targetIdx]
    if (!at || at.uid !== target.uid) return node
    const expanded = target.children ?? []
    return {
      ...node,
      children: [...existing.slice(0, targetIdx), ...expanded, ...existing.slice(targetIdx + 1)],
    }
  })
}

export function togglePinDraftNodeAtPath(
  root: DraftTreeNode,
  path: readonly ChildStepRef[],
): DraftTreeNode {
  return updateDraftNodeAtPath(root, path, (node) => ({
    ...node,
    pinned: !node.pinned,
  }))
}

export function setPinnedDraftNodesInContainer(
  root: DraftTreeNode,
  containerPath: readonly ChildStepRef[],
  childSteps: readonly ChildStepRef[],
  pinned: boolean,
): DraftTreeNode {
  const container = resolveDraftNodeAtPath(root, containerPath)
  if (!container || container.kind !== 'container' || !container.children) return root
  const targetIndices = new Set<number>()
  for (const step of childSteps) {
    const matchIdx = findMatchingChildIndex(container.children, step)
    if (matchIdx >= 0) targetIndices.add(matchIdx)
  }
  if (targetIndices.size === 0) return root
  return updateNodeInTree(root, container.uid, (node) => ({
    ...node,
    children: (node.children ?? []).map((child, idx) =>
      targetIndices.has(idx) ? { ...child, pinned } : child,
    ),
  }))
}

export function initGroupDraftState(
  node: ChainNodeView,
  initialChildPatch?: GroupInitialChildPatch,
): {
  readonly draft: DraftTreeNode
  readonly ancestorContainerUids: Set<string>
  readonly dirty: boolean
} {
  const root = attachUids(buildGroupDraftFromNode(node), node)
  const ancestorContainerUids = new Set<string>()

  if (initialChildPatch && initialChildPatch.path.length > 0) {
    // Validate the full path before mutating any node so a stale path never prefills the wrong row.
    let cursor: DraftTreeNode = root
    let pathValid = true
    for (let depth = 0; depth < initialChildPatch.path.length; depth += 1) {
      const step = initialChildPatch.path[depth]!
      const children = cursor.children
      if (!children) {
        pathValid = false
        break
      }
      const matchIdx = findMatchingChildIndex(children, step)
      if (matchIdx < 0) {
        pathValid = false
        break
      }
      const target = children[matchIdx]!
      if (depth < initialChildPatch.path.length - 1 && target.kind !== 'container') {
        pathValid = false
        break
      }
      cursor = target
    }
    if (!pathValid) {
      return { draft: root, ancestorContainerUids, dirty: false }
    }

    const patchTree = (
      current: DraftTreeNode,
      steps: readonly ChildStepRef[],
      depth: number,
    ): DraftTreeNode => {
      const children = current.children
      const step = steps[depth]
      if (!children || !step) return current
      const matchIdx = findMatchingChildIndex(children, step)
      if (matchIdx < 0) return current
      const target = children[matchIdx]!

      let updatedTarget: DraftTreeNode
      if (depth === steps.length - 1) {
        // U14: merge the unsaved child edit into the draft and KEEP the child editor CLOSED.
        updatedTarget = applyPayloadToDraftNode(target, initialChildPatch.fields)
      } else {
        ancestorContainerUids.add(target.uid)
        updatedTarget = patchTree(target, steps, depth + 1)
      }

      const nextChildren = children.map((child, idx) => (idx === matchIdx ? updatedTarget : child))
      return { ...current, children: nextChildren }
    }

    return {
      draft: patchTree(root, initialChildPatch.path, 0),
      ancestorContainerUids,
      dirty: true,
    }
  }

  return { draft: root, ancestorContainerUids, dirty: false }
}

function summarizeDraftItem(node: DraftTreeNode): string {
  if (node.kind === 'container') {
    const count = node.children?.length ?? 0
    return `${node.title || '未命名子组'} (${count} 项)`
  }
  if (node.kind === 'file-ref') {
    return node.fileRef?.path ? `${node.title} · ${node.fileRef.path}` : node.title || '文件引用'
  }
  if (node.kind === 'tool-pair') {
    const name = node.toolPair?.call.name.trim()
    return name ? `${name}` : node.title || '工具调用'
  }
  if (node.kind === 'tool-exchange') {
    const names = (node.toolExchange?.calls ?? []).map((c) => c.name).join(', ')
    return names ? `${node.title} (${names})` : node.title || '工具交互'
  }
  const firstLine = (node.text ?? '').split('\n').find((line) => line.trim().length > 0) ?? ''
  if (!firstLine) return node.title || '(空内容)'
  const snippet = firstLine.length > 64 ? `${firstLine.slice(0, 64)}…` : firstLine
  return node.title && node.title !== KIND_LABELS[node.kind] && !snippet.startsWith(node.title)
    ? `${node.title} · ${snippet}`
    : snippet
}

interface StandaloneDraftCtx {
  readonly activeEditUid: string | null
  readonly busy: boolean
  readonly livePayloadGetterRef: MutableRefObject<(() => BlockEditPayload) | null>
  readonly startEditChild: (uid: string) => void
  readonly commitChildEdit: (uid: string, payload: BlockEditPayload) => void
  readonly cancelChildEdit: () => void
  readonly renameNode: (uid: string, title: string) => void
  readonly insertChildAt: (containerUid: string, targetIndex: number, kind: ContextNodeKind) => void
  readonly removeNode: (uid: string) => void
}

/* Standalone children view when GroupDraftEditor is mounted directly in tests/isolated contexts */
function StandaloneDraftChildrenList({
  containerUid,
  childrenList,
  depth,
  ctx,
  expandedSubgroupUids,
  onToggleSubgroup,
  sessionId,
  onOpenFile,
  t,
}: {
  containerUid: string
  childrenList: readonly DraftTreeNode[]
  depth: number
  ctx: StandaloneDraftCtx
  expandedSubgroupUids: ReadonlySet<string>
  onToggleSubgroup: (uid: string) => void
  sessionId?: string
  onOpenFile?: (path: string) => void
  t?: ChatFlowSlotProps['t']
}): ReactElement {
  const [insertKind, setInsertKind] = useState<ContextNodeKind>('user')

  return (
    <div className={css.groupStandaloneList}>
      {childrenList.length === 0 && (
        <div className={css.groupEmptyHint}>当前组暂无子元素</div>
      )}

      {childrenList.map((item) => {
        const isContainer = item.kind === 'container'
        const isEditingChild = ctx.activeEditUid === item.uid
        const isExpandedSubgroup = isContainer && expandedSubgroupUids.has(item.uid)

        if (isEditingChild && !isContainer) {
          return (
            <div key={item.uid} className={css.groupStandaloneEditingItem}>
              <BlockEditor
                node={draftTreeNodeToChainNodeView(item)}
                {...(sessionId !== undefined ? { sessionId } : {})}
                insideGroup
                livePayloadGetterRef={ctx.livePayloadGetterRef}
                busy={ctx.busy}
                {...(onOpenFile !== undefined ? { onOpenFile } : {})}
                onCancel={ctx.cancelChildEdit}
                onCommit={(_action, payload) => ctx.commitChildEdit(item.uid, payload)}
                {...(t !== undefined ? { t } : {})}
              />
            </div>
          )
        }

        return (
          <div
            key={item.uid}
            className={[
              css.groupStandaloneRow,
              isContainer ? css.groupStandaloneSubgroup : '',
            ].filter(Boolean).join(' ')}
          >
            <div className={css.groupStandaloneRowHead}>
              <div className={css.groupStandaloneInfo}>
                <span className={css.editorKindIcon} aria-hidden="true">
                  {kindIcon(item.kind)}
                </span>
                {isContainer ? (
                  <input
                    type="text"
                    className={`${css.editorInput} ${css.inlineTitleInput}`}
                    value={item.title}
                    onChange={(e) => ctx.renameNode(item.uid, e.target.value)}
                    placeholder="子组标题"
                    aria-label="子组标题"
                  />
                ) : (
                  <span className={css.groupItemTitle} title={summarizeDraftItem(item)}>
                    {summarizeDraftItem(item)}
                  </span>
                )}
                {!isContainer && (
                  <span className={`${css.tag} ${getKindTagClass(item.kind)}`}>
                    {KIND_LABELS[item.kind]}
                  </span>
                )}
              </div>

              <div className={css.groupItemOps}>
                {isContainer ? (
                  <button
                    type="button"
                    className={css.toolMiniBtn}
                    onClick={() => onToggleSubgroup(item.uid)}
                  >
                    {isExpandedSubgroup ? '收起' : `展开 (${item.children?.length ?? 0})`}
                  </button>
                ) : (
                  <button
                    type="button"
                    className={css.toolMiniBtn}
                    disabled={ctx.busy}
                    onClick={() => ctx.startEditChild(item.uid)}
                  >
                    编辑
                  </button>
                )}
                <button
                  type="button"
                  className={`${css.toolMiniBtn} ${css.toolMiniBtnDanger}`}
                  disabled={ctx.busy}
                  aria-label="移除"
                  title="从组草稿中移除"
                  onClick={() => ctx.removeNode(item.uid)}
                >
                  ×
                </button>
              </div>
            </div>

            {isExpandedSubgroup && (
              <div className={css.groupSubchildren}>
                <StandaloneDraftChildrenList
                  containerUid={item.uid}
                  childrenList={item.children ?? []}
                  depth={depth + 1}
                  ctx={ctx}
                  expandedSubgroupUids={expandedSubgroupUids}
                  onToggleSubgroup={onToggleSubgroup}
                  {...(sessionId !== undefined ? { sessionId } : {})}
                  {...(onOpenFile !== undefined ? { onOpenFile } : {})}
                  {...(t !== undefined ? { t } : {})}
                />
              </div>
            )}
          </div>
        )
      })}

      <div className={css.groupInsertBar}>
        <select
          className={`${css.editorSelect} ${css.editorSelectCompact}`}
          aria-label={depth === 0 ? '选择要插入的子元素类型' : '选择要插入的子组元素类型'}
          value={insertKind}
          onChange={(e) => setInsertKind(e.target.value as ContextNodeKind)}
        >
          {INSERTABLE_GROUP_KINDS.map((opt) => (
            <option key={opt.kind} value={opt.kind}>
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={`${css.btn} ${css.btnSm}`}
          disabled={ctx.busy}
          onClick={() => ctx.insertChildAt(containerUid, childrenList.length, insertKind)}
        >
          + 插入{depth === 0 ? '到当前组' : '到此子组'}
        </button>
      </div>
    </div>
  )
}

export function GroupDraftEditor({
  node,
  sessionId,
  insideGroup = false,
  busy = false,
  initialChildPatch,
  onOpenFile,
  onCommit,
  onCancel,
  t,
}: GroupDraftEditorProps): ReactElement {
  const initialRef = useRef<ReturnType<typeof initGroupDraftState> | null>(null)
  if (initialRef.current === null) {
    initialRef.current = initGroupDraftState(node, initialChildPatch)
  }

  const [draft, setDraft] = useState<DraftTreeNode>(() => initialRef.current!.draft)
  const draftRef = useRef<DraftTreeNode>(draft)
  draftRef.current = draft

  const [activeEditUid, setActiveEditUid] = useState<string | null>(null)
  const activeEditUidRef = useRef<string | null>(null)
  activeEditUidRef.current = activeEditUid

  const [expandedSubgroupUids, setExpandedSubgroupUids] = useState<Set<string>>(
    () => new Set(initialRef.current!.ancestorContainerUids),
  )

  const livePayloadGetterRef = useRef<(() => BlockEditPayload) | null>(null)

  const flushActiveChildEdit = useCallback((): DraftTreeNode => {
    const openUid = activeEditUidRef.current
    const getter = livePayloadGetterRef.current
    if (!openUid || !getter) {
      return draftRef.current
    }
    const latestPayload = getter()
    const nextDraft = updateNodeInTree(draftRef.current, openUid, (target) =>
      applyPayloadToDraftNode(target, latestPayload),
    )
    if (nextDraft !== draftRef.current) {
      draftRef.current = nextDraft
      setDraft(nextDraft)
    }
    return nextDraft
  }, [])

  const startEditChild = useCallback((uid: string): void => {
    if (busy) return
    if (activeEditUidRef.current && activeEditUidRef.current !== uid) {
      flushActiveChildEdit()
    }
    activeEditUidRef.current = uid
    setActiveEditUid(uid)
  }, [busy, flushActiveChildEdit])

  const commitChildEdit = useCallback((uid: string, payload: BlockEditPayload): void => {
    const nextDraft = updateNodeInTree(draftRef.current, uid, (target) =>
      applyPayloadToDraftNode(target, payload),
    )
    draftRef.current = nextDraft
    setDraft(nextDraft)
    activeEditUidRef.current = null
    setActiveEditUid(null)
  }, [])

  const cancelChildEdit = useCallback((): void => {
    activeEditUidRef.current = null
    setActiveEditUid(null)
  }, [])

  const renameNode = useCallback((uid: string, title: string): void => {
    const nextDraft = updateNodeInTree(draftRef.current, uid, (target) => ({ ...target, title }))
    draftRef.current = nextDraft
    setDraft(nextDraft)
  }, [])

  const insertChildAt = useCallback((containerUid: string, targetIndex: number, kind: ContextNodeKind): void => {
    if (busy) return
    const flushed = flushActiveChildEdit()
    const created = createEmptyDraftChild(kind)
    const nextDraft = insertChildInTree(flushed, containerUid, targetIndex, created)
    draftRef.current = nextDraft
    setDraft(nextDraft)
    if (kind === 'container') {
      setExpandedSubgroupUids((prev) => {
        const next = new Set(prev)
        next.add(created.uid)
        return next
      })
      activeEditUidRef.current = null
      setActiveEditUid(null)
    } else {
      activeEditUidRef.current = created.uid
      setActiveEditUid(created.uid)
    }
  }, [busy, flushActiveChildEdit])

  const removeNode = useCallback((uid: string): void => {
    if (busy) return
    const isRemovingActive = activeEditUidRef.current === uid
    const baseDraft = isRemovingActive ? draftRef.current : flushActiveChildEdit()
    const nextDraft = removeNodeInTree(baseDraft, uid)
    draftRef.current = nextDraft
    setDraft(nextDraft)
    if (isRemovingActive) {
      activeEditUidRef.current = null
      setActiveEditUid(null)
    }
  }, [busy, flushActiveChildEdit])

  const toggleSubgroup = useCallback((uid: string): void => {
    setExpandedSubgroupUids((prev) => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid)
      else next.add(uid)
      return next
    })
  }, [])

  const submit = useCallback(
    (action: EditCommitAction): void => {
      if (busy) return
      const latestDraft = flushActiveChildEdit()
      const effectiveAction: EditCommitAction = insideGroup
        ? { mode: 'save', triggerRun: false }
        : action
      void onCommit(effectiveAction, stripUids(latestDraft))
    },
    [busy, flushActiveChildEdit, insideGroup, onCommit],
  )

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (!busy) onCancel()
      return
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault()
      e.stopPropagation()
      submit({ mode: 'save', triggerRun: false })
    }
  }

  const [initialGroupTitle] = useState<NodeFieldsValue>(() => ({
    kind: 'container',
    title: node.title,
    text: '',
    reasoning: '',
  }))
  const groupTitle = useMemo<Pick<Fields, 'read' | 'write'>>(() => {
    const read = (): NodeFieldsValue => ({ kind: 'container', title: draftRef.current.title, text: '', reasoning: '' })
    return { read, write: update => renameNode(draftRef.current.uid, (typeof update === 'function' ? update(read()) : update).title) }
  }, [renameNode])
  const [groupDraftReasoning, setGroupDraftReasoning] = useState<ThinkingState>(EMPTY_THINKING_STATE)
  const directCount = (draft.children ?? []).length
  const totalTokens = estimateDraftTokens(draft)

  const renderCtx = useMemo<StandaloneDraftCtx>(() => ({
    activeEditUid,
    busy,
    livePayloadGetterRef,
    startEditChild,
    commitChildEdit,
    cancelChildEdit,
    renameNode,
    insertChildAt,
    removeNode,
  }), [
    activeEditUid,
    busy,
    startEditChild,
    commitChildEdit,
    cancelChildEdit,
    renameNode,
    insertChildAt,
    removeNode,
  ])

  return (
    <div
      className={css.turnProcessWrapEditing}
      data-group-edit-frame="true"
      data-text-interaction-exclude=""
      onKeyDown={handleKeyDown}
    >
      <div className={css.groupEditHeader}>
        <input
          type="text"
          className={css.groupEditTitleInput}
          value={draft.title}
          onChange={(e) => {
            const nextTitle = e.target.value
            setDraft((prev) => {
              const next = { ...prev, title: nextTitle }
              draftRef.current = next
              return next
            })
          }}
          placeholder={insideGroup ? '子组标题' : '固化组标题'}
          aria-label={insideGroup ? '子组标题' : '固化组标题'}
        />
        <span className={css.groupEditMeta}>
          {directCount} 项 · ~{formatTokensCompact(totalTokens)} tok
        </span>
        {sessionId && <GenerateDraft sessionId={sessionId} source={groupTitle} baseline={initialGroupTitle} busy={busy} onReasoningChange={setGroupDraftReasoning} />}
        {!insideGroup ? (
          <ActionMatrix2x2
            nodeKind="container"
            busy={busy}
            inline
            placement="header"
            align="end"
            onSelect={submit}
            onCancel={onCancel}
          />
        ) : (
          <div
            className={`${css.editActions} ${css.editActionsInline} ${css.editActionsEnd}`}
            data-actions-placement="header"
            data-actions-align="end"
          >
            <div className={css.matrix}>
              <button
                type="button"
                className={`${css.btn} ${css.btnSm} ${css.btnGhost}`}
                disabled={busy}
                title="取消编辑 (Esc)"
                onClick={onCancel}
              >
                取消
              </button>
              <button
                type="button"
                className={`${css.btn} ${css.btnSm} ${css.btnPrimary}`}
                disabled={busy}
                title="保存子组修改 (Ctrl/Cmd+Enter)"
                onClick={() => submit({ mode: 'save', triggerRun: false })}
              >
                保存
              </button>
            </div>
          </div>
        )}
      </div>

      {groupDraftReasoning.text && (
        <ThinkingDisclosure text={groupDraftReasoning.text} active={groupDraftReasoning.active} />
      )}

      <div className={css.groupEditBody}>
        <StandaloneDraftChildrenList
          containerUid={draft.uid}
          childrenList={draft.children ?? []}
          depth={0}
          ctx={renderCtx}
          expandedSubgroupUids={expandedSubgroupUids}
          onToggleSubgroup={toggleSubgroup}
          {...(sessionId !== undefined ? { sessionId } : {})}
          {...(onOpenFile !== undefined ? { onOpenFile } : {})}
          {...(t !== undefined ? { t } : {})}
        />
      </div>
    </div>
  )
}
