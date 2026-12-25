// Decoupled O(visible) Viewport Band + Proportional Mouse Pointer Projection.
//
// Core invariants:
//   1. Structural layout NEVER recomputes on ordinary scroll or mousemove:
//      `computeRailWindowShiftKey` holds steady inside the safe inner margin of
//      the active rail window, and shifts proactively once visible items enter
//      the edge margin or leave the window slice (preventing edge truncation!).
//   2. Single semantic truth for left-chat feedback:
//      - Window Coverage Box (`bands`) = exact union of visible chat DOM items'
//        [startFrac..endFrac] on the rail.
//      - Mouse Pointer Triangle (`pointer`) = exact projection of real chat
//        `pointerClientY` (`(py - domTop) / (domBottom - domTop)`) across ALL
//        visible lane bands — NEVER reading readingCenter's `pointerFrac`, and
//        NEVER escaping its matched band.
//      - Right-canvas hover box is kept completely separate (`hoverSource === 'canvas'`),
//        never impersonating the left-chat Window Coverage Box.
//   3. Zero streaming flicker:
//      - `stabilizeViewportOverlay` holds the last valid overlay across brief
//        DOM mutation dropouts both while stationary and during live auto-follow scroll.

function normalizeShortText(raw, maxLen = 40) {
  return String(raw || '').replace(/\s+/g, ' ').trim().toLowerCase().slice(0, maxLen)
}

function getPlacementId(p) {
  if (!p) return ''
  return String(p.id || p.placementId || '')
}

/**
 * Build an O(1) lookup index for all context/container nodes of `activeSid`.
 * Computed ONCE per structural layout revision.
 * Non-frozen nodes take precedence; frozen nodes remain indexed as fallback so
 * expanded frozen segments still project into the unified viewport band.
 */
export function buildOccurrenceIndex(layoutNodes, activeSid, direction = 'lr') {
  const isTB = direction === 'tb'
  const byPlacementId = new Map()
  const byOccKey = new Map()
  const byOwnerAndNodeId = new Map()
  const byOwnerAndSlot = new Map()
  const childrenByOwnerPid = new Map()
  const byNodeId = new Map()
  const byMessageId = new Map()
  const byCallId = new Map()
  const byGroupKey = new Map()
  const byTurn = new Map()
  const byId = new Map()
  const normHayById = new Map()
  const laneKeyByNodeId = new Map()
  const laneEnvelopeByKey = new Map()
  const nodes = []

  if (!Array.isArray(layoutNodes) || !activeSid) {
    return {
      activeSid: activeSid || '',
      direction,
      nodes,
      byId,
      byPlacementId,
      byOccKey,
      byOwnerAndNodeId,
      byOwnerAndSlot,
      childrenByOwnerPid,
      byNodeId,
      byMessageId,
      byCallId,
      byGroupKey,
      byTurn,
      normHayById,
      laneKeyByNodeId,
      laneEnvelopeByKey,
      geometryHash: '0',
    }
  }

  const addToMulti = (map, key, node) => {
    if (!key) return
    const k = String(key)
    let arr = map.get(k)
    if (!arr) {
      arr = []
      map.set(k, arr)
    }
    arr.push(node)
  }

  const setPreferActive = (map, key, node) => {
    if (!key) return
    const k = String(key)
    const prev = map.get(k)
    if (!prev || (prev.isFrozen && !node.isFrozen)) {
      map.set(k, node)
    }
  }

  for (let i = 0; i < layoutNodes.length; i++) {
    const n = layoutNodes[i]
    if (!n || n.sessionId !== activeSid) continue
    if (n.kind !== 'context' && n.kind !== 'container-child' && n.kind !== 'context-run') continue

    nodes.push(n)
    byId.set(n.id, n)

    // Group lanes by baseline rail coordinate (railY in LR / railX in TB) — NEVER by variable bar center node.y/node.x!
    const railCoord = isTB
      ? Math.round((n.railX ?? n.x) / 6) * 6
      : Math.round((n.railY ?? n.y) / 6) * 6
    const laneKey = `${n.sessionId || ''}::${n.isFrozen ? 'frozen' : 'main'}::${railCoord}`
    laneKeyByNodeId.set(n.id, laneKey)
    let env = laneEnvelopeByKey.get(laneKey)
    if (!env) {
      env = { minCross: Infinity, maxCross: -Infinity, anyNonOmitted: false, allMinCross: Infinity, allMaxCross: -Infinity }
      laneEnvelopeByKey.set(laneKey, env)
    }
    const cMin = isTB ? n.x - n.w / 2 : n.y - n.h / 2
    const cMax = isTB ? n.x + n.w / 2 : n.y + n.h / 2
    if (cMin < env.allMinCross) env.allMinCross = cMin
    if (cMax > env.allMaxCross) env.allMaxCross = cMax
    if (!n.isOmitted) {
      env.anyNonOmitted = true
      if (cMin < env.minCross) env.minCross = cMin
      if (cMax > env.maxCross) env.maxCross = cMax
    }

    const p = n.placement || n.childItem || n.item || null
    const isContainerChild = n.kind === 'container-child'
    const ownPid = n.placementId || (!isContainerChild ? getPlacementId(p) : '')
    const ownerPid = String(n.ownerPlacementId || '')
    // Never let expanded container-child nodes hijack the parent container's placementId!
    // Only register top-level placements (or container-children with a distinct own placementId).
    if (ownPid && (!isContainerChild || ownPid !== ownerPid)) {
      setPreferActive(byPlacementId, ownPid, n)
    }

    const occKey = n.occurrenceKey || p?.occurrenceKey || p?.key || ''
    setPreferActive(byOccKey, occKey, n)
    const chatNodeKey = p?.chatNodeKey || n.chatNodeKey || ''
    if (chatNodeKey) {
      setPreferActive(byOccKey, chatNodeKey, n)
      setPreferActive(byMessageId, chatNodeKey, n)
    }
    if (isContainerChild && ownerPid) {
      addToMulti(childrenByOwnerPid, ownerPid, n)
      if (Array.isArray(n.slotPath) && n.slotPath.length > 0) {
        const composedOcc = `p:${ownerPid}/${n.slotPath.map((s) => `c:${s}`).join('/')}`
        setPreferActive(byOccKey, composedOcc, n)
        const lastSlot = String(n.slotPath[n.slotPath.length - 1] || '')
        if (lastSlot) setPreferActive(byOwnerAndSlot, `${ownerPid}::${lastSlot}`, n)
      }
      const itemSlotId = p?.slotId ? String(p.slotId) : ''
      if (itemSlotId) setPreferActive(byOwnerAndSlot, `${ownerPid}::${itemSlotId}`, n)
    }

    const nodeId = p?.nodeId || n.nodeId || ''
    setPreferActive(byNodeId, nodeId, n)
    if (isContainerChild && ownerPid && nodeId) {
      setPreferActive(byOwnerAndNodeId, `${ownerPid}::${nodeId}`, n)
    }

    const msgId = p?.messageId || n.messageId || ''
    setPreferActive(byMessageId, msgId, n)

    const callId = p?.callId || n.callId || ''
    setPreferActive(byCallId, callId, n)

    if (Array.isArray(p?.callIds)) {
      for (const cid of p.callIds) {
        setPreferActive(byCallId, cid, n)
      }
    }
    if (Array.isArray(p?.containerChildren)) {
      for (const ch of p.containerChildren) {
        setPreferActive(byCallId, ch?.callId, n)
      }
    }

    const gKey = p?.groupKey || n.groupKey || ''
    setPreferActive(byGroupKey, gKey, n)
    if (ownPid && String(ownPid).startsWith('dom_grp_')) {
      setPreferActive(byGroupKey, String(ownPid).slice('dom_grp_'.length), n)
    }

    const turn = Number(p?.turn ?? n.turn ?? 0)
    if (turn > 0) addToMulti(byTurn, turn, n)

    const rawHay = `${n.title || ''} ${p?.title || ''} ${p?.summary || ''} ${n.preview || ''}`
    const normHay = normalizeShortText(rawHay, 140)
    if (normHay.length >= 6) normHayById.set(n.id, normHay)
  }

  for (const kids of childrenByOwnerPid.values()) {
    kids.sort((a, b) => {
      const aPos = isTB ? (a.y - a.h / 2) : (a.x - a.w / 2)
      const bPos = isTB ? (b.y - b.h / 2) : (b.x - b.w / 2)
      return aPos - bPos
    })
  }

  for (const env of laneEnvelopeByKey.values()) {
    if (!env.anyNonOmitted) {
      env.minCross = env.allMinCross
      env.maxCross = env.allMaxCross
    }
  }

  // Deterministic O(N) geometry fingerprint covering every node's identity, position,
  // size, and lane baseline so internal swaps/waitGap shifts with identical outer bounds
  // always invalidate cached overlay coordinates.
  let gHash = 2166136261
  const mixInt = (v) => {
    gHash ^= (v | 0)
    gHash = Math.imul(gHash, 16777619)
  }
  const mixStr = (s) => {
    for (let k = 0; k < s.length; k++) {
      gHash ^= s.charCodeAt(k)
      gHash = Math.imul(gHash, 16777619)
    }
  }
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]
    mixStr(String(n.id || ''))
    mixInt(Math.round((Number(n.x) || 0) * 2))
    mixInt(Math.round((Number(n.y) || 0) * 2))
    mixInt(Math.round((Number(n.w) || 0) * 2))
    mixInt(Math.round((Number(n.h) || 0) * 2))
    mixInt(Math.round((Number(isTB ? (n.railX ?? n.x) : (n.railY ?? n.y)) || 0) * 2))
  }
  const geometryHash = `${nodes.length}:${(gHash >>> 0).toString(36)}`

  return {
    activeSid,
    direction,
    nodes,
    byId,
    byPlacementId,
    byOccKey,
    byOwnerAndNodeId,
    byOwnerAndSlot,
    childrenByOwnerPid,
    byNodeId,
    byMessageId,
    byCallId,
    byGroupKey,
    byTurn,
    normHayById,
    laneKeyByNodeId,
    laneEnvelopeByKey,
    geometryHash,
  }
}

/**
 * Build a complete viewport geometry identity key combining direction, height/scale mode,
 * item gap, active rail window slice, and per-node layout geometry fingerprint.
 */
export function buildViewportGeometryKey({
  direction = 'lr',
  tokenHeightCfg = null,
  itemGap = 1,
  windowVersion = 'u',
  occIndex = null,
} = {}) {
  const tokenKey = tokenHeightCfg?.enabled ? `${tokenHeightCfg.mode}:${tokenHeightCfg.scale}` : 'off'
  const gHash = occIndex?.geometryHash || '0'
  return `${direction}|${tokenKey}|g${itemGap}|${windowVersion}|${gHash}`
}

/**
 * O(1) resolution of a chat DOM descriptor to its structural layout node.
 */
export function resolveDescriptorNode(desc, occIndex) {
  if (!desc || !occIndex || occIndex.nodes.length === 0) return null

  const occ = String(desc.occurrenceKey || '').trim()
  const isNestedOcc = occ.includes('/')

  // 1. Most specific first: exact occurrenceKey / live chatNodeKey (1:1 with ChatNodeSeat!)
  if (occ) {
    const hit = occIndex.byOccKey.get(occ)
    if (hit) return hit
  }
  if (desc.chatNodeKey) {
    const ck = String(desc.chatNodeKey)
    const hit = occIndex.byOccKey.get(ck) || occIndex.byMessageId.get(ck)
    if (hit) return hit
  }

  // 2. Scoped child lookup within its owning placement (handles DOM `p:<pid>/c0:<nodeId>` vs store `p:<pid>/c:<slotId>`)
  const ownerPid = String(desc.placementId || (occ.startsWith('p:') ? occ.slice(2).split('/')[0] : '') || '').trim()
  if (ownerPid) {
    if (desc.nodeId && occIndex.byOwnerAndNodeId) {
      const hit = occIndex.byOwnerAndNodeId.get(`${ownerPid}::${String(desc.nodeId)}`)
      if (hit) return hit
    }
    if (isNestedOcc) {
      const lastSeg = occ.slice(occ.lastIndexOf('/') + 1)
      const colonIdx = lastSeg.indexOf(':')
      const suffix = colonIdx >= 0 ? lastSeg.slice(colonIdx + 1) : lastSeg
      if (suffix) {
        const bySlot = occIndex.byOwnerAndSlot?.get(`${ownerPid}::${suffix}`)
        if (bySlot) return bySlot
        const byNode = occIndex.byOwnerAndNodeId?.get(`${ownerPid}::${suffix}`)
        if (byNode) return byNode
      }
    }
  }

  // 3. Exact tool callId / messageId
  if (desc.callId) {
    const hit = occIndex.byCallId.get(String(desc.callId))
    if (hit) return hit
  }
  if (desc.messageId) {
    const hit = occIndex.byMessageId.get(String(desc.messageId))
    if (hit) return hit
  }

  // 4. For nested children, check own nodeId BEFORE falling back to outer container placementId
  if (isNestedOcc && desc.nodeId) {
    const hit = occIndex.byNodeId.get(String(desc.nodeId))
    if (hit) return hit
  }

  // 5. Top-level placementId (or collapsed container fallback when right-side tree keeps container collapsed)
  if (desc.placementId) {
    const hit = occIndex.byPlacementId.get(String(desc.placementId))
    if (hit) return hit
  }
  if (!isNestedOcc && desc.nodeId) {
    const hit = occIndex.byNodeId.get(String(desc.nodeId))
    if (hit) return hit
  }
  if (desc.groupKey) {
    const hit =
      occIndex.byGroupKey.get(String(desc.groupKey)) ||
      occIndex.byPlacementId.get(`dom_grp_${desc.groupKey}`)
    if (hit) return hit
  }

  const turn = Number(desc.turn || 0)
  if (turn > 0) {
    const turnNodes = occIndex.byTurn.get(String(turn))
    if (turnNodes && turnNodes.length > 0) {
      const kind = String(desc.kind || '').toLowerCase()
      const rawNeedle = desc.normalizedText || desc.text || desc.textSnippet || ''
      const needle = rawNeedle ? normalizeShortText(rawNeedle, 28) : ''

      // 1. Prefer specific text match within the same turn BEFORE collapsing by coarse kind
      //    so live streaming tool calls & thinking steps map to their exact bars instead of index 0!
      if (needle.length >= 4) {
        let bestTextHit = null
        for (let i = 0; i < turnNodes.length; i++) {
          const n = turnNodes[i]
          const hay = occIndex.normHayById?.get(n.id) || normalizeShortText(n.placement?.title || n.title || n.preview || '', 80)
          if (!hay || (!hay.includes(needle) && !needle.includes(hay))) continue
          if (kind && String(n.placement?.kind || '').toLowerCase() === kind) {
            return n
          }
          if (!bestTextHit) bestTextHit = n
        }
        if (bestTextHit) return bestTextHit
      }

      const pickByTurnProgress = (pool) => {
        if (!pool || pool.length === 0) return null
        if (pool.length === 1) return pool[0]
        const tIdx = Number(desc.turnIndex)
        const tCnt = Number(desc.turnCount)
        if (Number.isFinite(tIdx) && Number.isFinite(tCnt) && tCnt > 1 && tIdx >= 0) {
          const ratio = Math.max(0, Math.min(1, tIdx / (tCnt - 1)))
          return pool[Math.round(ratio * (pool.length - 1))]
        }
        return pool[0]
      }

      if (kind) {
        const exactMatches = turnNodes.filter((n) => String(n.placement?.kind || '').toLowerCase() === kind)
        if (exactMatches.length > 0) return pickByTurnProgress(exactMatches)
        const isContainerMemberKind =
          kind === 'auto-group' ||
          kind === 'tool-pair' ||
          kind === 'container' ||
          kind === 'tool' ||
          kind === 'tool-call' ||
          kind === 'tool-result' ||
          kind === 'thinking' ||
          kind === 'reasoning' ||
          kind === 'context' ||
          kind === 'system'
        if (isContainerMemberKind) {
          const gMatches = turnNodes.filter((n) => {
            const pk = String(n.placement?.kind || n.kind || '').toLowerCase()
            return pk === 'auto-group' || pk === 'container' || Boolean(n.isContainer) || Boolean(n.isGroup)
          })
          if (gMatches.length > 0) return pickByTurnProgress(gMatches)
          // Live streaming turn with individual process/tool/thinking bars (not yet auto-grouped)
          const procMatches = turnNodes.filter((n) => {
            const pk = String(n.placement?.kind || n.kind || '').toLowerCase()
            return pk !== 'user'
          })
          if (procMatches.length > 0) return pickByTurnProgress(procMatches)
        }
        // Streaming assistant reply not yet persisted as separate placement -> snap to last atom of the same turn
        if (kind === 'assistant') return turnNodes[turnNodes.length - 1]
      }
      if (!kind || kind === 'context' || kind === 'system') return pickByTurnProgress(turnNodes)
    }
  }

  // Native/ACP DOM fallback: match by normalized text snippet when neither placementId nor turn matched
  const rawSnippet = desc.normalizedText || desc.text || desc.textSnippet || ''
  const needle = normalizeShortText(rawSnippet, 18)
  if (needle.length >= 6 && occIndex.normHayById && occIndex.normHayById.size > 0) {
    for (let i = occIndex.nodes.length - 1; i >= 0; i--) {
      const n = occIndex.nodes[i]
      if (n.isFrozen) continue
      const hay = occIndex.normHayById.get(n.id)
      if (hay && hay.includes(needle)) return n
    }
  }

  return null
}

function resolveDescriptorWindowIndex(desc, plan, occIndex) {
  if (!desc || !plan) return null
  const idxMap = plan.placementIndexById
  if (idxMap instanceof Map) {
    if (desc.placementId && idxMap.has(String(desc.placementId))) {
      return idxMap.get(String(desc.placementId))
    }
    if (desc.groupKey && idxMap.has(`dom_grp_${desc.groupKey}`)) {
      return idxMap.get(`dom_grp_${desc.groupKey}`)
    }
  }
  const node = occIndex ? resolveDescriptorNode(desc, occIndex) : null
  if (node && idxMap instanceof Map) {
    const pid = node.placementId || node.ownerPlacementId || getPlacementId(node.placement)
    if (pid && idxMap.has(String(pid))) return idxMap.get(String(pid))
  }
  return null
}

function rangeSpanPx(prefixSums, startIdx, endIdx) {
  if (!prefixSums || !Array.isArray(prefixSums.fullStart) || !Array.isArray(prefixSums.fullEnd)) {
    return Math.max(0, endIdx - startIdx) * 14
  }
  const len = prefixSums.fullStart.length
  if (len === 0 || endIdx <= startIdx) return 0
  const lo = Math.max(0, Math.min(len - 1, startIdx))
  const hi = Math.max(lo, Math.min(len - 1, endIdx - 1))
  return Math.max(0, (prefixSums.fullEnd[hi] || 0) - (prefixSums.fullStart[lo] || 0))
}

/**
 * Pure O(visible) check deciding whether the rail virtual window needs to shift.
 * Holds steady inside the safe inner margin (zero layout recomputation on normal
 * scroll/mousemove), and proactively shifts when visible items enter the edge
 * margin or leave the active window slice so the Window Coverage Box never clips.
 */
export function computeRailWindowShiftKey({
  visibleItems = [],
  anchorItem = null,
  occIndex = null,
  projectionPlans = [],
  activeSid = '',
} = {}) {
  if (!activeSid || !Array.isArray(projectionPlans) || projectionPlans.length === 0) return 'unwindowed'

  const activePlan = projectionPlans.find(
    (p) => p && p.sessionId === activeSid && p.isWindowed && !p.isExpandedAll,
  )
  if (!activePlan) return 'unwindowed'

  const winStart = Number(activePlan.windowStart) || 0
  const winEnd = Number(activePlan.windowEnd) || winStart
  const total = Number(activePlan.fullAtomsCount) || winEnd
  const visiblePx = Number(activePlan.visiblePx) || 400
  const edgeMarginPx = Math.min(56, Math.max(16, Math.round(visiblePx * 0.14)))
  const prefixSums = activePlan.prefixSums || null

  const emitShift = () => {
    const target = anchorItem || visibleItems[0] || null
    if (!target) return `hold::${winStart}`
    const targetKey =
      target.placementId ||
      target.occurrenceKey ||
      target.nodeId ||
      target.callId ||
      target.groupKey ||
      (target.turn ? `t:${target.turn}:${target.kind || ''}` : '')
    return targetKey ? `shift::${activeSid}::${targetKey}` : `hold::${winStart}`
  }

  let minIdx = Infinity
  let maxIdx = -Infinity
  let anyResolvedInPlan = false
  let anyMissingFromWindow = false

  const checkItem = (it) => {
    if (!it) return
    const idx = resolveDescriptorWindowIndex(it, activePlan, occIndex)
    if (idx != null) {
      anyResolvedInPlan = true
      if (idx < minIdx) minIdx = idx
      if (idx > maxIdx) maxIdx = idx
      if (idx < winStart || idx >= winEnd) anyMissingFromWindow = true
    } else if (occIndex && occIndex.nodes.length > 0 && !resolveDescriptorNode(it, occIndex)) {
      anyMissingFromWindow = true
    }
  }

  checkItem(anchorItem)
  for (let i = 0; i < visibleItems.length; i++) {
    checkItem(visibleItems[i])
  }

  if (anyMissingFromWindow) {
    return emitShift()
  }

  if (anyResolvedInPlan && Number.isFinite(minIdx) && Number.isFinite(maxIdx)) {
    const vpSpan = rangeSpanPx(prefixSums, minIdx, maxIdx + 1)
    const tooWideToKeepBothMargins = vpSpan > Math.max(24, visiblePx - edgeMarginPx * 2.2)
    if (!tooWideToKeepBothMargins) {
      const nearLeftEdge = winStart > 0 && rangeSpanPx(prefixSums, winStart, minIdx) < edgeMarginPx
      const nearRightEdge = winEnd < total && rangeSpanPx(prefixSums, maxIdx + 1, winEnd) < edgeMarginPx
      if (nearLeftEdge || nearRightEdge) {
        return emitShift()
      }
    }
    return `hold::${winStart}`
  }

  // Fallback when plan lacks placementIndexById (e.g., lightweight unit test fixtures)
  if (occIndex && occIndex.nodes.length > 0) {
    const anchorHit = anchorItem ? resolveDescriptorNode(anchorItem, occIndex) : null
    if (anchorHit) return `hold::${winStart}`
    for (let i = 0; i < visibleItems.length; i++) {
      if (resolveDescriptorNode(visibleItems[i], occIndex)) {
        return `hold::${winStart}`
      }
    }
  }

  return emitShift()
}

function getNodeFlowBounds(node, isTB) {
  const start = isTB ? node.y - node.h / 2 : node.x - node.w / 2
  const span = Math.max(0.5, isTB ? node.h : node.w)
  const crossCenter = isTB ? node.x : node.y
  const crossSpan = Math.max(2, isTB ? node.w : node.h)
  return { start, end: start + span, span, crossCenter, crossSpan }
}

/**
 * Project a chat `pointerClientY` onto a single band's DOM-mapped entries.
 * ALWAYS computes fraction from `(py - domTop) / (domBottom - domTop)` — NEVER
 * reads `item.pointerFrac` (which carries readingCenter in production).
 */
function projectPointerOntoBand(band, py, viewBounds = null) {
  // Prefer per-DOM-item segments (never merged/inflated across non-adjacent rows!)
  // so hovering over multiple rows that share one collapsed/streaming node progresses
  // smoothly and monotonically without jumping backward or getting shadowed by merged boxes.
  const source = Array.isArray(band.domSegments) && band.domSegments.length > 0
    ? band.domSegments
    : band.entries
  const segs = source
    .filter((e) => e.domTop != null && e.domBottom != null && e.domBottom > e.domTop)
    .sort((a, b) => a.domTop - b.domTop || (a.domBottom - a.domTop) - (b.domBottom - b.domTop))

  if (segs.length === 0) {
    return null
  }

  // 1. Exact DOM hit: if multiple segments overlap py, pick the tightest (narrowest DOM height) one!
  let bestHit = null
  for (let i = 0; i < segs.length; i++) {
    const e = segs[i]
    if (py >= e.domTop && py <= e.domBottom) {
      const h = e.domBottom - e.domTop
      if (!bestHit || h < bestHit.h) {
        bestHit = { e, h }
      }
    }
  }
  if (bestHit) {
    const e = bestHit.e
    const fullSpan = Math.max(1, e.domBottom - e.domTop)
    const frac = Math.max(0, Math.min(1, (py - e.domTop) / fullSpan))
    const mapStart = Number.isFinite(e.fullFlowStart) ? e.fullFlowStart : e.nb.start
    const mapEnd = Number.isFinite(e.fullFlowEnd) ? e.fullFlowEnd : (e.nb.start + e.nb.span)
    return {
      exact: true,
      distance: 0,
      flowCoord: mapStart + (mapEnd - mapStart) * frac,
      targetNodeId: e.node.id,
    }
  }

  // 2. Gap interpolation between two adjacent visible elements in this band
  for (let i = 0; i < segs.length - 1; i++) {
    const a = segs[i]
    const b = segs[i + 1]
    if (py > a.domBottom && py < b.domTop) {
      const gapH = Math.max(1, b.domTop - a.domBottom)
      const t = (py - a.domBottom) / gapH
      const aEnd = Number.isFinite(a.fullFlowEnd) ? a.fullFlowEnd : a.segEnd
      const bStart = Number.isFinite(b.fullFlowStart) ? b.fullFlowStart : b.segStart
      return {
        exact: false,
        inGap: true,
        distance: Math.min(py - a.domBottom, b.domTop - py),
        flowCoord: aEnd + (bStart - aEnd) * t,
        targetNodeId: t < 0.5 ? a.node.id : b.node.id,
      }
    }
  }

  // 3. Above first or below last visible element in this band
  if (py < segs[0].domTop) {
    const first = segs[0]
    const topEdge = viewBounds && Number.isFinite(viewBounds.top) ? viewBounds.top : first.domTop
    const leadSpan = first.domTop - topEdge
    const firstFlowStart = Number.isFinite(first.fullFlowStart) ? first.fullFlowStart : first.segStart
    const coord = leadSpan > 4
      ? band.flowStart + (firstFlowStart - band.flowStart) * Math.max(0, Math.min(1, (py - topEdge) / leadSpan))
      : band.flowStart
    return {
      exact: false,
      inGap: false,
      distance: first.domTop - py,
      flowCoord: coord,
      targetNodeId: first.node.id,
    }
  }
  const last = segs[segs.length - 1]
  const botEdge = viewBounds && Number.isFinite(viewBounds.bottom) ? viewBounds.bottom : last.domBottom
  const trailSpan = botEdge - last.domBottom
  const lastFlowEnd = Number.isFinite(last.fullFlowEnd) ? last.fullFlowEnd : last.segEnd
  const coord = trailSpan > 4
    ? lastFlowEnd + (band.flowEnd - lastFlowEnd) * Math.max(0, Math.min(1, (py - last.domBottom) / trailSpan))
    : band.flowEnd
  return {
    exact: false,
    inGap: false,
    distance: py - last.domBottom,
    flowCoord: coord,
    targetNodeId: last.node.id,
  }
}

/**
 * Compute unified Window Coverage Band(s) + Exact Proportional Mouse Pointer Triangle
 * from the SAME set of visible chat descriptors and the SAME `occIndex`.
 */
export function computeSyncedViewportOverlay({
  visibleItems = [],
  anchorItem = null,
  pointerClientY = null,
  viewBounds = null,
  occIndex = null,
  direction = 'lr',
  barThickness = 18,
} = {}) {
  const isTB = direction === 'tb'
  if (!occIndex || occIndex.nodes.length === 0 || !Array.isArray(visibleItems) || visibleItems.length === 0) {
    return { bands: [], pointer: null, matchedEntries: [] }
  }

  // 1. Resolve each visible DOM item -> { item, node, segStart, segEnd, domTop, domBottom, ... }
  // Keep per-DOM-item `domSegments` separate from per-node merged `matchedEntries` so pointer
  // projection stays strictly monotonic and never merges disjoint DOM boxes into one giant interval.
  const matchedEntries = []
  const rawDomSegments = []
  const seenNodeRange = new Map()

  const pushMatchedSegment = (
    node,
    it,
    sFrac,
    eFrac,
    domTopOverride = null,
    domBottomOverride = null,
    fullFlowStartOverride = null,
    fullFlowEndOverride = null,
  ) => {
    const clampedS = Math.max(0, Math.min(1, sFrac))
    const clampedE = Math.max(clampedS, Math.min(1, eFrac))
    const nb = getNodeFlowBounds(node, isTB)
    const segStart = nb.start + nb.span * clampedS
    const segEnd = Math.max(segStart + 1, nb.start + nb.span * clampedE)
    const dTop = domTopOverride != null ? domTopOverride : (it.domTop != null && Number.isFinite(Number(it.domTop)) ? Number(it.domTop) : null)
    const dBot = domBottomOverride != null ? domBottomOverride : (it.domBottom != null && Number.isFinite(Number(it.domBottom)) ? Number(it.domBottom) : null)

    if (dTop != null && dBot != null && dBot > dTop) {
      rawDomSegments.push({
        node,
        nb,
        domTop: dTop,
        domBottom: dBot,
        segStart,
        segEnd,
        fullFlowStart: Number.isFinite(fullFlowStartOverride) ? fullFlowStartOverride : nb.start,
        fullFlowEnd: Number.isFinite(fullFlowEndOverride) ? fullFlowEndOverride : nb.end,
      })
    }

    const prev = seenNodeRange.get(node.id)
    if (prev) {
      prev.startFrac = Math.min(prev.startFrac, clampedS)
      prev.endFrac = Math.max(prev.endFrac, clampedE)
      prev.segStart = Math.min(prev.segStart, segStart)
      prev.segEnd = Math.max(prev.segEnd, segEnd)
      if (dTop != null) prev.domTop = prev.domTop == null ? dTop : Math.min(prev.domTop, dTop)
      if (dBot != null) prev.domBottom = prev.domBottom == null ? dBot : Math.max(prev.domBottom, dBot)
    } else {
      const entry = {
        node,
        item: it,
        nb,
        startFrac: clampedS,
        endFrac: clampedE,
        segStart,
        segEnd,
        domTop: dTop,
        domBottom: dBot,
      }
      seenNodeRange.set(node.id, entry)
      matchedEntries.push(entry)
    }
  }

  for (let i = 0; i < visibleItems.length; i++) {
    const it = visibleItems[i]
    if (!it) continue
    let sFrac = Math.max(0, Math.min(1, Number.isFinite(Number(it.startFrac)) ? Number(it.startFrac) : 0))
    let eFrac = Math.max(sFrac, Math.min(1, Number.isFinite(Number(it.endFrac)) ? Number(it.endFrac) : 1))
    const node = resolveDescriptorNode(it, occIndex)

    if (!node) {
      // Expanded container whose header/padding edge is visible with 0 visible descendants:
      // project its container-level [sFrac, eFrac] proportionally onto its expanded children
      // instead of falsely snapping to child #0 (which would yank scrolled-past groups back in).
      const pid = String(it.placementId || '')
      const expandedKids = pid && occIndex.childrenByOwnerPid ? occIndex.childrenByOwnerPid.get(pid) : null
      if (expandedKids && expandedKids.length > 0 && !String(it.occurrenceKey || '').includes('/')) {
        const activeKids = expandedKids.filter((k) => !k.isFrozen)
        const pool = activeKids.length > 0 ? activeKids : expandedKids
        const firstNb = getNodeFlowBounds(pool[0], isTB)
        const lastNb = getNodeFlowBounds(pool[pool.length - 1], isTB)
        const totalSpan = Math.max(1, lastNb.end - firstNb.start)
        const projStart = firstNb.start + totalSpan * sFrac
        const projEnd = Math.max(projStart + 1, firstNb.start + totalSpan * eFrac)
        let anyHit = false
        for (let k = 0; k < pool.length; k++) {
          const kn = pool[k]
          const knb = getNodeFlowBounds(kn, isTB)
          const oStart = Math.max(projStart, knb.start)
          const oEnd = Math.min(projEnd, knb.end)
          if (oEnd > oStart) {
            anyHit = true
            pushMatchedSegment(kn, it, (oStart - knb.start) / knb.span, (oEnd - knb.start) / knb.span)
          }
        }
        if (!anyHit) {
          const edgeNode = sFrac >= 0.5 ? pool[pool.length - 1] : pool[0]
          pushMatchedSegment(edgeNode, it, sFrac >= 0.5 ? 0.95 : 0, sFrac >= 0.5 ? 1 : 0.05)
        }
      }
      continue
    }

    // When left-chat expanded child descriptors fall back to a collapsed parent container block
    // on the right tree, use the parent container's true viewport fraction [parentStartFrac..parentEndFrac]
    // so seeing only the tail 15% of an expanded 38-item group does NOT light up 0..100% of the collapsed bar!
    const isNestedFallbackToCollapsedParent =
      node.kind === 'context' &&
      String(it.occurrenceKey || '').includes('/') &&
      it.parentPlacementId &&
      String(it.parentPlacementId) === String(node.placementId || getPlacementId(node.placement)) &&
      Number.isFinite(Number(it.parentStartFrac)) &&
      Number.isFinite(Number(it.parentEndFrac))

    if (isNestedFallbackToCollapsedParent) {
      const pTop = Number(it.parentDomTop)
      const pBot = Number(it.parentDomBottom)
      const dTop = Number(it.domTop)
      const dBot = Number(it.domBottom)
      const nb = getNodeFlowBounds(node, isTB)
      const pS = Math.max(0, Math.min(1, Number(it.parentStartFrac)))
      const pE = Math.max(pS, Math.min(1, Number(it.parentEndFrac)))
      if (Number.isFinite(pTop) && Number.isFinite(pBot) && pBot > pTop && Number.isFinite(dTop) && Number.isFinite(dBot) && dBot > dTop) {
        const pSpan = pBot - pTop
        const localStart = Math.max(0, Math.min(1, (dTop - pTop) / pSpan))
        const localEnd = Math.max(localStart, Math.min(1, (dBot - pTop) / pSpan))
        pushMatchedSegment(
          node,
          it,
          pS,
          pE,
          dTop,
          dBot,
          nb.start + nb.span * localStart,
          nb.start + nb.span * localEnd,
        )
      } else {
        pushMatchedSegment(
          node,
          it,
          pS,
          pE,
          Number.isFinite(pTop) ? pTop : null,
          Number.isFinite(pBot) ? pBot : null,
        )
      }
      continue
    }

    // When multiple live-streaming DOM rows in a turn collapse onto ONE shared turn node
    // (e.g. a single running process/assistant block on the right while left streams 10+ steps),
    // slice this row proportionally inside [turnDomTop..turnDomBottom] so:
    //   (a) seeing 2 of 10 streaming steps highlights 20% of the node instead of 100% full-cover, and
    //   (b) moving the mouse across those streaming rows moves the pointer monotonically!
    const hasExactDirectIdentity = Boolean(
      (it.placementId && occIndex.byPlacementId?.get(String(it.placementId)) === node) ||
      (it.occurrenceKey && occIndex.byOccKey?.get(String(it.occurrenceKey)) === node) ||
      (it.chatNodeKey && (occIndex.byOccKey?.get(String(it.chatNodeKey)) === node || occIndex.byMessageId?.get(String(it.chatNodeKey)) === node)) ||
      (it.callId && occIndex.byCallId?.get(String(it.callId)) === node) ||
      (it.messageId && occIndex.byMessageId?.get(String(it.messageId)) === node),
    )
    const tCnt = Number(it.turnCount)
    const tTop = Number(it.turnDomTop)
    const tBot = Number(it.turnDomBottom)
    const dTop = Number(it.domTop)
    const dBot = Number(it.domBottom)
    if (
      !hasExactDirectIdentity &&
      Number.isFinite(tCnt) &&
      tCnt > 1 &&
      Number.isFinite(tTop) &&
      Number.isFinite(tBot) &&
      tBot > tTop &&
      Number.isFinite(dTop) &&
      Number.isFinite(dBot) &&
      dBot > dTop
    ) {
      const turnNodes = occIndex.byTurn?.get(String(it.turn || '')) || []
      const sameRolePool = turnNodes.filter((n) => {
        const pk = String(n.placement?.kind || n.kind || '').toLowerCase()
        return it.kind === 'user' ? pk === 'user' : pk !== 'user'
      })
      if (sameRolePool.length <= 1) {
        const tSpan = tBot - tTop
        const nb = getNodeFlowBounds(node, isTB)
        const localStart = Math.max(0, Math.min(1, (dTop - tTop) / tSpan))
        const localEnd = Math.max(localStart, Math.min(1, (dBot - tTop) / tSpan))
        const localSpan = localEnd - localStart
        const visStart = localStart + localSpan * sFrac
        const visEnd = Math.max(visStart, localStart + localSpan * eFrac)
        pushMatchedSegment(
          node,
          it,
          visStart,
          visEnd,
          dTop,
          dBot,
          nb.start + nb.span * localStart,
          nb.start + nb.span * localEnd,
        )
        continue
      }
    }

    pushMatchedSegment(node, it, sFrac, eFrac)
  }

  if (matchedEntries.length === 0) {
    return { bands: [], pointer: null, matchedEntries }
  }

  // 2. Group matched segments by fixed baseline rail lane (railY in LR / railX in TB) -> ONE clean constant-height band per lane
  const laneBuckets = new Map()
  const padCross = 3
  for (const e of matchedEntries) {
    const laneKey =
      occIndex.laneKeyByNodeId?.get(e.node.id) ||
      `${e.node.sessionId || ''}::${e.node.isFrozen ? 'frozen' : 'main'}::${Math.round(
        (isTB ? (e.node.railX ?? e.node.x) : (e.node.railY ?? e.node.y)) / 6,
      ) * 6}`
    let bucket = laneBuckets.get(laneKey)
    if (!bucket) {
      const env = occIndex.laneEnvelopeByKey?.get(laneKey)
      const crossMin = env && Number.isFinite(env.minCross)
        ? env.minCross - padCross
        : e.nb.crossCenter - Math.max(barThickness, e.nb.crossSpan) / 2
      const crossMax = env && Number.isFinite(env.maxCross)
        ? env.maxCross + padCross
        : e.nb.crossCenter + Math.max(barThickness, e.nb.crossSpan) / 2
      bucket = {
        crossCenter: (crossMin + crossMax) / 2,
        crossMin,
        crossMax,
        minFlow: Infinity,
        maxFlow: -Infinity,
        entries: [],
        domSegments: [],
      }
      laneBuckets.set(laneKey, bucket)
    }
    bucket.entries.push(e)
    if (e.segStart < bucket.minFlow) bucket.minFlow = e.segStart
    if (e.segEnd > bucket.maxFlow) bucket.maxFlow = e.segEnd
  }

  for (let i = 0; i < rawDomSegments.length; i++) {
    const seg = rawDomSegments[i]
    const laneKey =
      occIndex.laneKeyByNodeId?.get(seg.node.id) ||
      `${seg.node.sessionId || ''}::${seg.node.isFrozen ? 'frozen' : 'main'}::${Math.round(
        (isTB ? (seg.node.railX ?? seg.node.x) : (seg.node.railY ?? seg.node.y)) / 6,
      ) * 6}`
    const bucket = laneBuckets.get(laneKey)
    if (bucket) bucket.domSegments.push(seg)
  }

  const bands = []
  let idx = 0
  for (const bucket of laneBuckets.values()) {
    bucket.entries.sort((a, b) => a.segStart - b.segStart)
    const flowStart = bucket.minFlow
    const flowEnd = Math.max(flowStart + 2, bucket.maxFlow)
    const crossStart = bucket.crossMin
    const crossSpan = Math.max(barThickness, bucket.crossMax - bucket.crossMin)
    bands.push({
      id: `vp-band::${idx++}`,
      direction,
      x: isTB ? crossStart : flowStart,
      y: isTB ? flowStart : crossStart,
      w: isTB ? crossSpan : flowEnd - flowStart,
      h: isTB ? flowEnd - flowStart : crossSpan,
      flowStart,
      flowEnd,
      crossStart,
      crossSpan,
      startFrac: bucket.entries[0]?.startFrac ?? 0,
      endFrac: bucket.entries[bucket.entries.length - 1]?.endFrac ?? 1,
      entries: bucket.entries,
      domSegments: bucket.domSegments,
    })
  }

  // Pick primary band (containing anchorItem, or largest span)
  let primaryBand = bands[0]
  if (bands.length > 1) {
    const anchorNode = anchorItem ? resolveDescriptorNode(anchorItem, occIndex) : null
    if (anchorNode) {
      const hit = bands.find((b) => b.entries.some((e) => e.node.id === anchorNode.id))
      if (hit) primaryBand = hit
    } else {
      primaryBand = bands.reduce((best, cur) =>
        cur.flowEnd - cur.flowStart > best.flowEnd - best.flowStart ? cur : best,
      )
    }
  }

  // 3. Project pointer across ALL bands first (exact hit > in-gap > nearest band > primaryBand fallback)
  let pointer = null
  const hasPointer = pointerClientY != null && Number.isFinite(Number(pointerClientY))
  const py = hasPointer ? Number(pointerClientY) : null

  if (hasPointer && bands.length > 0) {
    let bestBand = primaryBand
    let bestProj = null

    for (let i = 0; i < bands.length; i++) {
      const band = bands[i]
      const proj = projectPointerOntoBand(band, py, viewBounds)
      if (!proj) continue
      if (
        !bestProj ||
        (proj.exact && !bestProj.exact) ||
        (proj.exact === bestProj.exact && proj.inGap && !bestProj.inGap) ||
        (proj.exact === bestProj.exact && Boolean(proj.inGap) === Boolean(bestProj.inGap) && proj.distance < bestProj.distance)
      ) {
        bestBand = band
        bestProj = proj
      }
    }

    let flowCoord = bestProj ? bestProj.flowCoord : null
    let targetNodeId = bestProj ? bestProj.targetNodeId : null

    // Fallback: proportional position inside chat viewport bounds
    if (flowCoord == null && viewBounds && Number.isFinite(viewBounds.top) && Number.isFinite(viewBounds.bottom) && viewBounds.bottom > viewBounds.top) {
      const vpFrac = Math.max(0, Math.min(1, (py - viewBounds.top) / (viewBounds.bottom - viewBounds.top)))
      flowCoord = bestBand.flowStart + (bestBand.flowEnd - bestBand.flowStart) * vpFrac
    }

    if (flowCoord != null && bestBand) {
      const clampedFlow = Math.max(bestBand.flowStart, Math.min(bestBand.flowEnd, flowCoord))
      const bandSpan = Math.max(1, bestBand.flowEnd - bestBand.flowStart)
      pointer = {
        source: 'chat',
        bandId: bestBand.id,
        nodeId: targetNodeId,
        flowCoord: clampedFlow,
        bandFrac: (clampedFlow - bestBand.flowStart) / bandSpan,
        left: bestBand.x,
        top: bestBand.y,
        w: bestBand.w,
        h: bestBand.h,
      }
    }
  } else if (primaryBand && anchorItem) {
    const anchorNode = resolveDescriptorNode(anchorItem, occIndex)
    const nb = anchorNode ? getNodeFlowBounds(anchorNode, isTB) : null
    const rawFlow = nb
      ? nb.start + nb.span * Math.max(0, Math.min(1, Number(anchorItem.pointerFrac ?? 0.5)))
      : (primaryBand.flowStart + primaryBand.flowEnd) / 2
    const clampedFlow = Math.max(primaryBand.flowStart, Math.min(primaryBand.flowEnd, rawFlow))
    const bandSpan = Math.max(1, primaryBand.flowEnd - primaryBand.flowStart)
    pointer = {
      source: 'reading',
      bandId: primaryBand.id,
      nodeId: anchorNode?.id || null,
      flowCoord: clampedFlow,
      bandFrac: (clampedFlow - primaryBand.flowStart) / bandSpan,
      left: primaryBand.x,
      top: primaryBand.y,
      w: primaryBand.w,
      h: primaryBand.h,
    }
  }

  return { bands, pointer, matchedEntries }
}

/**
 * Stabilize overlay across brief streaming DOM mutation frames.
 * Holds the previous valid overlay across:
 *   1. Transient 0-match frames:
 *      - up to `holdMs` (default 900ms) while stationary (`|ΔscrollBucket| <= 1`)
 *      - up to `streamingGraceMs` (default 350ms) during active auto-follow scroll
 *   2. Transient partial-dropout frames while stationary (e.g., 9 of 10 visible items
 *      momentarily unmounted during streaming re-render): up to `streamingGraceMs`.
 * Never reuses previous coordinates when `activeSid` or `geometryKey` (direction,
 * token/rate height scale, rail window slice, layout geometry revision) changes.
 */
export function stabilizeViewportOverlay({
  current,
  previous,
  activeSid,
  windowVersion = '',
  geometryKey = '',
  scrollTop = 0,
  nowMs = Date.now(),
  holdMs = 900,
  streamingGraceMs = 350,
} = {}) {
  const scrollBucket = Math.round((Number(scrollTop) || 0) / 4)
  const effectiveKey = geometryKey || windowVersion || ''
  const sameContext = Boolean(
    previous?.overlay?.bands?.length > 0 &&
    previous.meta?.activeSid === activeSid &&
    (previous.meta?.geometryKey ?? previous.meta?.windowVersion ?? '') === effectiveKey,
  )
  const elapsed = sameContext ? Math.max(0, nowMs - (previous.meta?.ts || 0)) : Infinity
  const isStationary = sameContext && Math.abs((previous.meta?.scrollBucket ?? -9999) - scrollBucket) <= 1

  const curBands = current && Array.isArray(current.bands) ? current.bands : []
  if (curBands.length > 0) {
    // Guard against transient partial-dropout sudden shrink while stationary
    if (sameContext && isStationary && elapsed <= streamingGraceMs) {
      const prevMatched = Array.isArray(previous.overlay.matchedEntries) ? previous.overlay.matchedEntries.length : 0
      const curMatched = Array.isArray(current.matchedEntries) ? current.matchedEntries.length : 0
      const prevPrimary = previous.overlay.bands[0]
      const curPrimary = curBands[0]
      const prevSpan = prevPrimary ? Math.max(1, prevPrimary.flowEnd - prevPrimary.flowStart) : 0
      const curSpan = curPrimary ? Math.max(0, curPrimary.flowEnd - curPrimary.flowStart) : 0
      if (
        prevMatched >= 4 &&
        curMatched > 0 &&
        curMatched <= Math.floor(prevMatched / 3) &&
        prevSpan > 0 &&
        curSpan < prevSpan * 0.45
      ) {
        return {
          overlay: previous.overlay,
          meta: previous.meta,
          held: true,
          holdRemainingMs: Math.max(16, streamingGraceMs - elapsed),
        }
      }
    }
    return {
      overlay: current,
      meta: { activeSid, windowVersion, geometryKey: effectiveKey, scrollBucket, ts: nowMs },
      held: false,
      holdRemainingMs: 0,
    }
  }

  if (sameContext) {
    const budget = isStationary ? holdMs : streamingGraceMs
    if (elapsed <= budget) {
      return {
        overlay: previous.overlay,
        meta: previous.meta,
        held: true,
        holdRemainingMs: Math.max(16, budget - elapsed),
      }
    }
  }

  return {
    overlay: current || { bands: [], pointer: null, matchedEntries: [] },
    meta: { activeSid, windowVersion, geometryKey: effectiveKey, scrollBucket, ts: nowMs },
    held: false,
    holdRemainingMs: 0,
  }
}

/**
 * Compute camera target to smoothly focus a session capsule while leaving ample room
 * for its expanded context rail along the primary flow axis (right in LR, down in TB).
 */
export function computeFocusSessionCameraTarget({
  node,
  cam,
  canvasRect,
  direction = 'lr',
  minZoom = 0.72,
  maxZoom = 3.0,
  preserveZoom = true,
} = {}) {
  if (!node || !canvasRect || canvasRect.width < 20 || canvasRect.height < 20) return null
  const curZoom = Number(cam?.zoom) || 1
  const targetZoom = preserveZoom
    ? Math.max(minZoom, Math.min(maxZoom, curZoom))
    : Math.max(minZoom, Math.min(maxZoom, Math.max(curZoom, minZoom)))
  const anchorX = direction === 'tb' ? 0.38 : 0.28
  const anchorY = direction === 'tb' ? 0.26 : 0.42
  return {
    zoom: targetZoom,
    x: canvasRect.width * anchorX - node.x * targetZoom,
    y: canvasRect.height * anchorY - node.y * targetZoom,
  }
}

/**
 * Compute additive ancestor expansion and minimal-disturbance virtual-window offset updates
 * required to reveal `targetSid` inside the current workspace tree without closing any other
 * already-open sessions or shifting virtual windows that already contain the target.
 */
export function planSameWorkspaceSessionReveal({
  rawNodes = [],
  targetSid = '',
  currentWindowOffsets = {},
  currentVirtualWindows = [],
  expandedWindowGroups = {},
  virtualWindowSize = 12,
  compareMain = null,
  compareSub = null,
} = {}) {
  const sid = String(targetSid || '').trim()
  if (!sid || !Array.isArray(rawNodes) || rawNodes.length === 0) {
    return { found: false, ancestors: [], sessionsToExpand: sid ? [sid] : [], windowOffsetUpdates: null }
  }
  const byIdRaw = new Map()
  for (const n of rawNodes) {
    if (n && n.id) byIdRaw.set(n.id, n)
  }
  if (!byIdRaw.has(sid)) {
    return { found: false, ancestors: [], sessionsToExpand: [sid], windowOffsetUpdates: null }
  }

  const ancestors = []
  const seen = new Set()
  let cur = byIdRaw.get(sid)
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id)
    const pid =
      cur.parentId && cur.parentId !== 'WORKSPACE_ROOT' && byIdRaw.has(cur.parentId)
        ? cur.parentId
        : (cur.parentSession && byIdRaw.has(cur.parentSession) ? cur.parentSession : null)
    if (pid) {
      ancestors.push(pid)
      cur = byIdRaw.get(pid)
    } else {
      break
    }
  }

  const parentChildrenMap = new Map()
  for (const n of rawNodes) {
    if (!n || n.kind !== 'session') continue
    const pKey = n.parentId && byIdRaw.has(n.parentId) ? n.parentId : 'WORKSPACE_ROOT'
    if (!parentChildrenMap.has(pKey)) parentChildrenMap.set(pKey, [])
    parentChildrenMap.get(pKey).push(n)
  }
  const defaultUpdatedDesc = (a, b) => (Number(b.updatedAtMs || b.updatedAt || b.createdAt || 0) - Number(a.updatedAtMs || a.updatedAt || a.createdAt || 0))
  const defaultCreatedDesc = (a, b) => (Number(b.createdAt || 0) - Number(a.createdAt || 0))
  const mainCmp = typeof compareMain === 'function' ? compareMain : defaultUpdatedDesc
  const subCmp = typeof compareSub === 'function' ? compareSub : defaultCreatedDesc
  for (const [pKey, list] of parentChildrenMap.entries()) {
    list.sort(pKey === 'WORKSPACE_ROOT' ? mainCmp : subCmp)
  }

  const winByGroup = new Map()
  if (Array.isArray(currentVirtualWindows)) {
    for (const w of currentVirtualWindows) {
      if (w && w.groupKey) winByGroup.set(w.groupKey, w)
    }
  }

  let windowOffsetUpdates = null
  const chainToEnsure = [sid, ...ancestors]
  for (const memberId of chainToEnsure) {
    const member = byIdRaw.get(memberId)
    if (!member) continue
    const pKey = member.parentId && byIdRaw.has(member.parentId) ? member.parentId : 'WORKSPACE_ROOT'
    if (expandedWindowGroups && expandedWindowGroups[pKey]) continue
    const sibs = parentChildrenMap.get(pKey) || []
    if (sibs.length <= virtualWindowSize) continue
    const idx = sibs.findIndex((s) => s.id === memberId)
    if (idx < 0) continue

    const curWin = winByGroup.get(pKey)
    const explicitOff = currentWindowOffsets && currentWindowOffsets[pKey] != null && Number.isFinite(Number(currentWindowOffsets[pKey]))
      ? Math.round(Number(currentWindowOffsets[pKey]))
      : null
    const curStart = explicitOff != null ? explicitOff : (curWin && Number.isFinite(Number(curWin.start)) ? Number(curWin.start) : 0)
    const curEnd = curWin && Number.isFinite(Number(curWin.end)) && explicitOff == null
      ? Number(curWin.end)
      : curStart + virtualWindowSize

    // Minimal disturbance: if member is ALREADY visible in the current slice, do not shift!
    if (idx >= curStart && idx < curEnd) continue

    const maxOff = Math.max(0, sibs.length - virtualWindowSize)
    const desired = Math.max(0, Math.min(maxOff, idx - Math.floor(virtualWindowSize / 2)))
    if (!windowOffsetUpdates) windowOffsetUpdates = {}
    windowOffsetUpdates[pKey] = desired
  }

  return {
    found: true,
    ancestors,
    sessionsToExpand: [sid, ...ancestors],
    windowOffsetUpdates,
  }
}
