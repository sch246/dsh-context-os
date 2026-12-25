// Single-source-of-truth adapter from DSH `ChatSnapshot` (`ctx.uiConversation.binding(sid).target('chat')`)
// to Workspace Node Tree live placements.
//
// Design invariants:
//   1. Left pane (ChatView / ContextFlow) and right pane (NodeTree) read the EXACT same
//      live in-memory `ChatSnapshot` during streaming — no DOM scraping or class guessing.
//   2. Every projected live placement carries deterministic 1:1 identity with ChatNodeSeat DOM:
//      - `chatNodeKey`: `node.key` (matches `data-chat-node-key` and standard `data-chat-anchor-key`)
//      - `occurrenceKey`: `node.key`
//      - `messageId`: `node.key`
//      - `callId`: `root.callId` for `tool-call` nodes (matches `data-chat-call-id`)
//   3. `assistant-step` nodes accurately reflect live blocks:
//      - Reply text / visible non-reasoning content -> `kind: 'assistant'`
//      - Reasoning-only before first reply token -> `kind: 'thinking'` (transitions seamlessly
//        to `kind: 'assistant'` with the same `chatNodeKey` as soon as reply text arrives!)
//   4. Deterministic reconciliation with committed backend placements:
//      - Never duplicate already-committed turns or callIds.
//      - Never drop an in-flight (`status === 'running'`) `assistant-step` or running `tool-call`
//        in the current turn, nor a newly-settled tail step not yet flushed to SQLite.

const SKIP_CHAT_NODE_KINDS = new Set([
  'turn-process',
  'turn-tail',
  'turn-trigger',
  'context',
])

function shortPreview(raw, maxLen) {
  const s = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!s) return ''
  return s.length <= maxLen ? s : `${s.slice(0, Math.max(1, maxLen - 1))}…`
}

function normalizeTextFingerprint(raw, maxLen = 48) {
  return String(raw || '')
    .replace(/[`*_~#>[\]()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
    .slice(0, maxLen)
}

function extractTextFromContent(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (let i = 0; i < content.length; i++) {
    const part = content[i]
    if (!part) continue
    if (typeof part === 'string') {
      parts.push(part)
    } else if (typeof part.text === 'string' && part.text) {
      parts.push(part.text)
    } else if (part.type === 'image' || part.kind === 'image') {
      parts.push('[image]')
    }
  }
  return parts.join('\n')
}

function resolveTurnFromNode(node) {
  const data = node?.data
  if (data && typeof data.turn === 'number' && Number.isFinite(data.turn)) return data.turn
  if (data?.root && typeof data.root.turn === 'number' && Number.isFinite(data.root.turn)) return data.root.turn
  const loc = node?.location
  if (loc && (loc.kind === 'turn' || loc.kind === 'step') && typeof loc.turn?.turn === 'number') {
    return loc.turn.turn
  }
  return null
}

function resolveStepFromNode(node) {
  const data = node?.data
  if (data && typeof data.step === 'number' && Number.isFinite(data.step)) return data.step
  if (data?.root && typeof data.root.step === 'number' && Number.isFinite(data.root.step)) return data.root.step
  const loc = node?.location
  if (loc && loc.kind === 'step' && typeof loc.step === 'number') return loc.step
  return null
}

function extractUsageOutputTokens(usage) {
  if (!usage || typeof usage !== 'object') return 0
  const candidates = [
    usage.outputTokens,
    usage.output_tokens,
    usage.completionTokens,
    usage.completion_tokens,
  ]
  for (const c of candidates) {
    if (typeof c === 'number' && Number.isFinite(c) && c > 0) return Math.round(c)
  }
  return 0
}

function inspectAssistantBlocks(blocks) {
  const list = Array.isArray(blocks) ? blocks : []
  let replyText = ''
  let reasoningText = ''
  let hasNonReasoningReply = false
  let hasToolCall = false
  for (let i = 0; i < list.length; i++) {
    const b = list[i]
    if (!b || typeof b !== 'object') continue
    if (b.kind === 'text') {
      const t = String(b.text || '')
      if (t.trim() !== '') {
        hasNonReasoningReply = true
        replyText += (replyText ? '\n' : '') + t
      }
    } else if (b.kind === 'reasoning') {
      const r = String(b.text || '')
      if (r.trim() !== '') {
        reasoningText += (reasoningText ? '\n' : '') + r
      }
    } else if (b.kind === 'tool-call') {
      hasToolCall = true
    } else {
      hasNonReasoningReply = true
    }
  }
  return { replyText, reasoningText, hasNonReasoningReply, hasToolCall }
}

function estimateTokensFromChars(charCount) {
  if (!charCount || charCount <= 0) return 1
  return Math.max(1, Math.round(charCount / 3.5))
}

function projectSingleChatNode(node, sessionId, prevId) {
  if (!node || typeof node !== 'object') return null
  if (node.visibility === 'hidden') return null
  const rawKind = String(node.kind || '').trim()
  if (!rawKind || SKIP_CHAT_NODE_KINDS.has(rawKind)) return null

  const key = String(node.key || '').trim()
  if (!key) return null

  const turn = resolveTurnFromNode(node)
  const step = resolveStepFromNode(node)
  const data = node.data || {}
  const anchorSeq = typeof node.anchorSeq === 'number' && Number.isFinite(node.anchorSeq) ? node.anchorSeq : null
  const ts = typeof data.time === 'number' && Number.isFinite(data.time)
    ? data.time
    : (typeof data.root?.time === 'number' && Number.isFinite(data.root.time) ? data.root.time : null)

  let kind = null
  let title = ''
  let summary = ''
  let tokens = 1
  let callId = ''
  let status = 'settled'
  let isStreaming = false
  let hasReplyContent = false
  let hasReasoningContent = false

  if (rawKind === 'user' || rawKind === 'steering') {
    kind = 'user'
    const text = extractTextFromContent(data.content)
    title = shortPreview(text, 44) || (rawKind === 'steering' ? '插话消息' : '用户消息')
    summary = shortPreview(text, 140)
    tokens = estimateTokensFromChars(text.length)
  } else if (rawKind === 'assistant-step') {
    const info = inspectAssistantBlocks(data.blocks)
    hasReplyContent = info.hasNonReasoningReply
    hasReasoningContent = info.reasoningText.length > 0
    status = String(data.status || (data.finalNode ? 'settled' : 'running'))
    isStreaming = status === 'running'

    // Skip pure empty/tool-only assistant steps (their tool calls have dedicated 'tool-call' nodes).
    if (!hasReplyContent && !hasReasoningContent) {
      if (status !== 'interrupted') return null
      kind = 'assistant'
      title = '助手回复（已中断）'
      summary = title
    } else if (hasReplyContent) {
      kind = 'assistant'
      title = shortPreview(info.replyText, 44) || (isStreaming ? '助手回复中…' : '助手回复')
      summary = shortPreview(info.replyText, 140)
      const usageTok = extractUsageOutputTokens(data.usage)
      tokens = usageTok > 0
        ? usageTok
        : estimateTokensFromChars(info.replyText.length + info.reasoningText.length)
    } else {
      kind = 'thinking'
      title = shortPreview(info.reasoningText, 44) || (isStreaming ? '思考中…' : '思考')
      summary = shortPreview(info.reasoningText, 140)
      const usageTok = extractUsageOutputTokens(data.usage)
      tokens = usageTok > 0 ? usageTok : estimateTokensFromChars(info.reasoningText.length)
    }
  } else if (rawKind === 'tool-call') {
    const root = data.root
    if (!root || typeof root !== 'object') return null
    kind = 'tool-pair'
    callId = root.callId ? String(root.callId) : ''
    const toolName = String(root.name || 'tool')
    const settled = 'kind' in root
    status = settled ? 'settled' : 'running'
    isStreaming = !settled
    title = toolName
    const argsText = typeof root.argsRaw === 'string'
      ? root.argsRaw
      : (typeof root.args?.raw === 'string' ? root.args.raw : '')
    const resultText = settled && typeof root.output === 'string' ? root.output : ''
    summary = shortPreview(argsText ? `${toolName}(${argsText})` : toolName, 140)
    tokens = estimateTokensFromChars(toolName.length + argsText.length + resultText.length)
  } else if (rawKind === 'manual-compaction' || rawKind === 'compaction') {
    kind = 'summary'
    const text = String(data.compaction?.summary || data.summary || data.command?.name || '上下文压缩')
    title = shortPreview(text, 44) || '上下文压缩'
    summary = shortPreview(text, 140)
    tokens = estimateTokensFromChars(text.length)
  } else if (rawKind === 'command') {
    kind = 'note'
    const text = String(data.name || data.command || '命令')
    title = shortPreview(text, 44)
    summary = shortPreview(text, 140)
    tokens = estimateTokensFromChars(text.length)
  } else if (rawKind === 'turn-error' || rawKind === 'turn-max-tokens' || rawKind === 'model-retry') {
    kind = 'note'
    const text = String(
      data.error?.message ||
      data.message ||
      data.current?.error?.message ||
      (rawKind === 'turn-max-tokens' ? '达到最大输出长度' : rawKind === 'model-retry' ? '模型重试' : '回合错误'),
    )
    title = shortPreview(text, 44)
    summary = shortPreview(text, 140)
    tokens = estimateTokensFromChars(text.length)
  } else {
    return null
  }

  return {
    id: `live_${key}`,
    placementId: `live_${key}`,
    occurrenceKey: key,
    chatNodeKey: key,
    messageId: key,
    nodeId: callId || key,
    callId: callId || undefined,
    parentId: prevId,
    sessionId,
    kind,
    chatFlowKind: rawKind,
    turn: turn ?? undefined,
    step: step ?? undefined,
    anchorSeq: anchorSeq ?? undefined,
    status,
    isLive: true,
    isStreaming,
    hasReplyContent,
    hasReasoningContent,
    title,
    summary,
    effectiveTokens: tokens,
    totalTokens: tokens,
    timestamp: ts ?? undefined,
    createdAt: ts ?? undefined,
    isCursor: false,
  }
}

/**
 * Project a DSH `ChatSnapshot` (`ctx.uiConversation.binding(sid).target('chat').getSnapshot()`)
 * into an ordered array of NodeTree placement objects.
 */
export function projectChatSnapshotPlacements(snapshot, sessionId) {
  if (!snapshot || !Array.isArray(snapshot.order) || !snapshot.nodes || typeof snapshot.nodes.get !== 'function') {
    return []
  }
  const out = []
  let prevId = null
  for (let i = 0; i < snapshot.order.length; i++) {
    const key = snapshot.order[i]
    const node = snapshot.nodes.get(key)
    const projected = projectSingleChatNode(node, sessionId, prevId)
    if (!projected) continue
    out.push(projected)
    prevId = projected.id
  }
  if (out.length > 0) {
    out[out.length - 1].isCursor = true
  }
  return out
}

/**
 * Compact change signature for projected `ChatSnapshot` placements.
 * Quantizes token counts so streaming text growth does not trigger 60fps React thrash,
 * while ANY structural change (new node, kind transition thinking->assistant, status running->settled)
 * updates immediately.
 */
export function chatSnapshotPlacementsSignature(placements) {
  if (!Array.isArray(placements) || placements.length === 0) return ''
  return placements
    .map((p) => {
      const tokBucket = Math.floor((Number(p.effectiveTokens) || 0) / 40)
      return `${p.chatNodeKey || p.id}:${p.kind}:${p.status || ''}:${p.turn ?? ''}:${p.step ?? ''}:${p.callId || ''}:${tokBucket}`
    })
    .join('|')
}

function collectKnownIdsFromPlacement(p, out) {
  if (!p || typeof p !== 'object') return
  const pid = String(p.id || p.placementId || '')
  if (pid) out.pids.add(pid)
  if (p.chatNodeKey) out.keys.add(String(p.chatNodeKey))
  if (p.occurrenceKey) out.keys.add(String(p.occurrenceKey))
  if (p.nodeId) out.nodeIds.add(String(p.nodeId))
  if (p.messageId) out.nodeIds.add(String(p.messageId))
  if (p.callId) out.callIds.add(String(p.callId))
  if (Array.isArray(p.callIds)) {
    for (const cid of p.callIds) {
      if (cid) out.callIds.add(String(cid))
    }
  }
  const kids = Array.isArray(p.containerChildren)
    ? p.containerChildren
    : (Array.isArray(p.children) ? p.children : [])
  for (let i = 0; i < kids.length; i++) {
    const ch = kids[i]
    if (!ch) continue
    collectKnownIdsFromPlacement(ch, out)
  }
}

/**
 * Reconcile committed backend placements (`existing`) with live `ChatSnapshot` placements.
 *
 * Rules:
 *   1. If `existing` has no placements yet, return the full `ChatSnapshot` projection (`source: 'chat-snapshot'`).
 *   2. For turns strictly older than `maxKnownTurn`, trust committed backend placements (never re-append history).
 *   3. For `turn > maxKnownTurn`, append all projected live placements.
 *   4. For `turn === maxKnownTurn` (the active streaming turn):
 *      - `tool-call`: deduplicate deterministically by `callId`; keep every uncommitted / running call.
 *      - `assistant-step`:
 *          * If `status === 'running'` -> ALWAYS append (in-flight streaming step not yet committed to SQLite).
 *          * If `status !== 'running'` -> skip if backend already holds this exact key/messageId, OR if
 *            this step matches an already-committed assistant/thinking placement in `maxKnownTurn`; otherwise append!
 *      - `user` / `steering`: skip if backend already has this user turn (unless extra steering arrived after it).
 */
export function mergeChatSnapshotTailPlacements(existing, livePlacements, sessionId) {
  const liveList = Array.isArray(livePlacements) ? livePlacements : []
  if (liveList.length === 0) return existing || null

  const existingPlacements = Array.isArray(existing?.placements) ? existing.placements : []
  if (existingPlacements.length === 0) {
    const cloned = liveList.map((p, idx) => ({
      ...p,
      isCursor: idx === liveList.length - 1,
    }))
    return {
      sessionId,
      hasContextTree: true,
      hasTimeline: true,
      source: 'chat-snapshot',
      placements: cloned,
      activeCursorPlacementId: cloned[cloned.length - 1]?.id || null,
    }
  }

  const known = {
    pids: new Set(),
    keys: new Set(),
    nodeIds: new Set(),
    callIds: new Set(),
  }
  const knownUserCountByTurn = new Map()
  const knownAssistantTextsByTurn = new Map()
  const knownThinkingCountByTurn = new Map()
  const knownAssistantCountByTurn = new Map()
  let maxKnownTurn = -Infinity

  for (let i = 0; i < existingPlacements.length; i++) {
    const p = existingPlacements[i]
    if (!p) continue
    collectKnownIdsFromPlacement(p, known)
    const t = p.turn != null && Number.isFinite(Number(p.turn)) ? Number(p.turn) : null
    if (t !== null) {
      if (t > maxKnownTurn) maxKnownTurn = t
      if (p.kind === 'user') {
        knownUserCountByTurn.set(t, (knownUserCountByTurn.get(t) || 0) + 1)
      } else if (p.kind === 'assistant') {
        knownAssistantCountByTurn.set(t, (knownAssistantCountByTurn.get(t) || 0) + 1)
        const fp = normalizeTextFingerprint(p.summary || p.title || '')
        if (fp) {
          let set = knownAssistantTextsByTurn.get(t)
          if (!set) {
            set = new Set()
            knownAssistantTextsByTurn.set(t, set)
          }
          set.add(fp)
        }
      } else if (p.kind === 'thinking' || p.kind === 'reasoning') {
        knownThinkingCountByTurn.set(t, (knownThinkingCountByTurn.get(t) || 0) + 1)
      } else if (Array.isArray(p.containerChildren)) {
        // Process/auto-group containers may hold committed thinking / assistant steps for this turn.
        for (const ch of p.containerChildren) {
          if (!ch) continue
          if (ch.kind === 'thinking' || ch.kind === 'reasoning') {
            knownThinkingCountByTurn.set(t, (knownThinkingCountByTurn.get(t) || 0) + 1)
          } else if (ch.kind === 'assistant') {
            knownAssistantCountByTurn.set(t, (knownAssistantCountByTurn.get(t) || 0) + 1)
            const fp = normalizeTextFingerprint(ch.summary || ch.title || '')
            if (fp) {
              let set = knownAssistantTextsByTurn.get(t)
              if (!set) {
                set = new Set()
                knownAssistantTextsByTurn.set(t, set)
              }
              set.add(fp)
            }
          }
        }
      }
    }
  }

  // Track per-turn ordinals inside `maxKnownTurn` so already-committed steps aren't duplicated
  // while newly-arrived steps in the same turn are preserved in order.
  let seenUsersInMaxTurn = 0
  let seenThinkingInMaxTurn = 0
  let seenAssistantInMaxTurn = 0
  const knownUsersInMax = Number.isFinite(maxKnownTurn) ? (knownUserCountByTurn.get(maxKnownTurn) || 0) : 0
  const knownThinkingInMax = Number.isFinite(maxKnownTurn) ? (knownThinkingCountByTurn.get(maxKnownTurn) || 0) : 0
  const knownAssistantInMax = Number.isFinite(maxKnownTurn) ? (knownAssistantCountByTurn.get(maxKnownTurn) || 0) : 0
  const knownAssistantFpsInMax = Number.isFinite(maxKnownTurn) ? knownAssistantTextsByTurn.get(maxKnownTurn) : null

  const extraTail = []
  for (let i = 0; i < liveList.length; i++) {
    const lp = liveList[i]
    if (!lp) continue
    const lpKey = String(lp.chatNodeKey || '')
    if (lpKey && (known.keys.has(lpKey) || known.nodeIds.has(lpKey))) continue
    if (lp.callId && known.callIds.has(String(lp.callId))) continue

    const lpTurn = lp.turn != null && Number.isFinite(Number(lp.turn)) ? Number(lp.turn) : null
    if (Number.isFinite(maxKnownTurn)) {
      if (lpTurn !== null && lpTurn < maxKnownTurn) continue

      if (lpTurn === maxKnownTurn) {
        if (lp.kind === 'user') {
          seenUsersInMaxTurn++
          if (seenUsersInMaxTurn <= knownUsersInMax) continue
        } else if (lp.chatFlowKind === 'tool-call') {
          // Already checked callId above; if callId is missing, skip only when not streaming and backend has turn end
          if (!lp.callId && !lp.isStreaming) continue
        } else if (lp.chatFlowKind === 'assistant-step') {
          if (!lp.isStreaming) {
            if (lp.kind === 'assistant') {
              seenAssistantInMaxTurn++
              const fp = normalizeTextFingerprint(lp.summary || lp.title || '')
              const textMatched = Boolean(fp && knownAssistantFpsInMax && knownAssistantFpsInMax.has(fp))
              if (textMatched || seenAssistantInMaxTurn <= knownAssistantInMax) continue
            } else if (lp.kind === 'thinking') {
              seenThinkingInMaxTurn++
              // If backend already committed this thinking step or moved on to a committed assistant reply in this turn
              if (seenThinkingInMaxTurn <= knownThinkingInMax || knownAssistantInMax > 0) continue
            }
          }
        } else {
          // note / summary / error in same turn: append only if live or no assistant reply has settled after it
          if (!lp.isStreaming && knownAssistantInMax > 0) continue
        }
      } else if (lpTurn === null) {
        // Unturned live item: only include if actively streaming
        if (!lp.isStreaming) continue
      }
    }

    extraTail.push(lp)
  }

  if (extraTail.length === 0) return existing

  const lastBackend = existingPlacements[existingPlacements.length - 1]
  const combined = existingPlacements.map((p) => (p.isCursor ? { ...p, isCursor: false } : p))
  let prevId = lastBackend ? String(lastBackend.id || lastBackend.placementId || '') || null : null
  for (let i = 0; i < extraTail.length; i++) {
    const tail = extraTail[i]
    const item = { ...tail, parentId: prevId, isCursor: false }
    combined.push(item)
    prevId = String(item.id || item.placementId || '') || null
  }
  if (combined.length > 0) combined[combined.length - 1].isCursor = true
  return {
    ...existing,
    placements: combined,
    activeCursorPlacementId: String(combined[combined.length - 1]?.id || '') || existing.activeCursorPlacementId,
  }
}

/**
 * Subscribe to DSH's `uiConversation` ChatSnapshot for `sessionId`.
 * Returns `{ active, dispose }` where `active === true` means `uiConversation` was found and
 * subscribed cleanly (so DOM scraping should be bypassed).
 */
export function subscribeSessionChatSnapshot({
  ctx,
  sessionId,
  onPlacements,
  onTurnSettled,
  throttleMs = 120,
}) {
  if (!ctx || !sessionId || typeof onPlacements !== 'function') {
    return { active: false, dispose: () => {} }
  }

  const readService = (name) => {
    try {
      if (typeof ctx.get === 'function') {
        const v = ctx.get(name)
        if (v !== undefined && v !== null) return v
      }
    } catch {}
    try {
      if (ctx[name] !== undefined && ctx[name] !== null) return ctx[name]
    } catch {}
    try {
      if (ctx.root && typeof ctx.root.get === 'function') {
        const v = ctx.root.get(name)
        if (v !== undefined && v !== null) return v
      }
    } catch {}
    return null
  }

  const uiConversation = readService('uiConversation')
  if (!uiConversation || typeof uiConversation.binding !== 'function') {
    return { active: false, dispose: () => {} }
  }

  let disposed = false
  let unsubSnapshot = null
  let unsubTarget = null
  let unsubOpenTurn = null
  let retryTimer = null
  let flushTimer = null
  let lastSig = ''
  let lastStructuralSig = ''
  let lastOpenTurn = null
  let prevHadStreaming = false

  const computeStructuralSig = (list) =>
    list.map((p) => `${p.chatNodeKey || p.id}:${p.kind}:${p.status || ''}`).join('|')

  const emitNow = (convBinding) => {
    if (disposed || !convBinding) return
    try {
      const chatTarget = typeof convBinding.target === 'function' ? convBinding.target('chat') : null
      const snap = chatTarget && typeof chatTarget.getSnapshot === 'function' ? chatTarget.getSnapshot() : null
      const projected = projectChatSnapshotPlacements(snap, sessionId)
      const nextSig = chatSnapshotPlacementsSignature(projected)
      const hasStreaming = projected.some((p) => p.isStreaming)
      if (nextSig !== lastSig) {
        lastSig = nextSig
        lastStructuralSig = computeStructuralSig(projected)
        onPlacements(projected)
      }
      if (prevHadStreaming && !hasStreaming && typeof onTurnSettled === 'function') {
        onTurnSettled()
      }
      prevHadStreaming = hasStreaming
    } catch {}
  }

  const scheduleEmit = (convBinding) => {
    if (disposed || !convBinding) return
    // Immediate emit on structural change (new node, thinking->assistant, running->settled);
    // throttled emit on incremental token growth so streaming stays smooth and light.
    let structuralChanged = false
    try {
      const chatTarget = typeof convBinding.target === 'function' ? convBinding.target('chat') : null
      const snap = chatTarget && typeof chatTarget.getSnapshot === 'function' ? chatTarget.getSnapshot() : null
      const projected = projectChatSnapshotPlacements(snap, sessionId)
      const sSig = computeStructuralSig(projected)
      if (sSig !== lastStructuralSig) {
        structuralChanged = true
      }
    } catch {}

    if (structuralChanged) {
      if (flushTimer) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      emitNow(convBinding)
      return
    }
    if (flushTimer) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      emitNow(convBinding)
    }, Math.max(16, Number(throttleMs) || 120))
  }

  const tryBind = (attempt = 0) => {
    if (disposed) return false
    let convBinding = null
    try {
      convBinding = uiConversation.binding(sessionId)
    } catch {
      convBinding = null
    }
    if (!convBinding) {
      if (attempt < 15) {
        retryTimer = setTimeout(() => {
          retryTimer = null
          tryBind(attempt + 1)
        }, attempt < 4 ? 120 : 350)
      }
      return false
    }

    const onUpdate = () => scheduleEmit(convBinding)
    if (convBinding.snapshot && typeof convBinding.snapshot.subscribe === 'function') {
      unsubSnapshot = convBinding.snapshot.subscribe(onUpdate)
    }
    try {
      const chatTarget = typeof convBinding.target === 'function' ? convBinding.target('chat') : null
      if (chatTarget && typeof chatTarget.subscribe === 'function') {
        unsubTarget = chatTarget.subscribe(onUpdate)
      }
    } catch {}
    if (convBinding.openTurn && typeof convBinding.openTurn.subscribe === 'function') {
      try {
        lastOpenTurn = typeof convBinding.openTurn.getSnapshot === 'function'
          ? convBinding.openTurn.getSnapshot()
          : null
      } catch {}
      unsubOpenTurn = convBinding.openTurn.subscribe(() => {
        if (disposed) return
        let curOpen = null
        try {
          curOpen = typeof convBinding.openTurn.getSnapshot === 'function'
            ? convBinding.openTurn.getSnapshot()
            : null
        } catch {}
        const wasOpen = lastOpenTurn != null
        lastOpenTurn = curOpen
        scheduleEmit(convBinding)
        if (wasOpen && curOpen == null && typeof onTurnSettled === 'function') {
          onTurnSettled()
        }
      })
    }

    emitNow(convBinding)
    return true
  }

  tryBind(0)

  return {
    active: true,
    dispose: () => {
      disposed = true
      if (retryTimer) {
        clearTimeout(retryTimer)
        retryTimer = null
      }
      if (flushTimer) {
        clearTimeout(flushTimer)
        flushTimer = null
      }
      if (typeof unsubSnapshot === 'function') {
        try { unsubSnapshot() } catch {}
      }
      if (typeof unsubTarget === 'function') {
        try { unsubTarget() } catch {}
      }
      if (typeof unsubOpenTurn === 'function') {
        try { unsubOpenTurn() } catch {}
      }
    },
  }
}
