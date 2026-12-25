import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

const graphCache = new Map()
const sessionFileCache = new Map()      // absFilePath -> { stamp, parsed }
const sessionLogTreeCache = new Map()   // absFilePath -> { stamp, sidecarSig, parsed }
const sessionFilePathIndex = new Map()  // sessionId -> absFilePath
const contextSummaryCache = new Map()   // absSqlitePath -> { sig, parsed }
const contextTreeCache = new Map()      // absSqlitePath -> { sig, parsed }
const acpSidecarCache = new Map()       // absSidecarPath -> { sig, bySession: Map<sid, Array> }
const sessionCallTimingCache = new Map() // absLogPath -> { stamp, byCallId: Map<callId, object> }
let workspacesCache = null

function fileSignature(file, sqlite = false) {
  if (!file) return null
  try {
    const st = fs.statSync(file, { throwIfNoEntry: false })
    return st ? stamp(st, sqlite) : null
  } catch { return null }
}

function stamp(st, sqlite = false) {
  // SQLite may chmod its WAL on read, changing ctime without a write.
  return `${st.dev}:${st.ino}:${st.mtimeMs}:${sqlite ? 0 : st.ctimeMs}:${st.size}`
}

export const getHome = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh')

export const encodeWorkspace = (cwd) =>
  `--${String(cwd || '')
    .replace(/^\/+/, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-|-$/g, '')}--`

function getService(ctx, serviceName) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const val = ctx.get(serviceName)
      if (val !== undefined) return val
    } catch {}
  }
  try {
    return ctx[serviceName]
  } catch {
    return undefined
  }
}

function extractCwdFromRecord(rec) {
  if (!rec || typeof rec !== 'object') return null
  const cwd =
    rec.session?.header?.cwd ||
    rec.session?.cwd ||
    rec.header?.cwd ||
    rec.meta?.cwd ||
    rec.cwd ||
    null
  return typeof cwd === 'string' && cwd.trim() ? cwd.trim() : null
}

function iterateCollection(col) {
  if (!col) return []
  if (Array.isArray(col)) return col
  if (col instanceof Map || col instanceof Set) return [...col.values()]
  if (typeof col.list === 'function') {
    try {
      const res = col.list()
      if (res && typeof res[Symbol.iterator] === 'function') return [...res]
    } catch {}
  }
  if (typeof col.values === 'function') {
    try {
      return [...col.values()]
    } catch {}
  }
  if (typeof col[Symbol.iterator] === 'function') {
    try {
      return [...col]
    } catch {}
  }
  if (typeof col === 'object') {
    return Object.values(col)
  }
  return []
}

function lookupCwdInCollection(col, sid) {
  if (!col || !sid) return null
  try {
    if (typeof col.get === 'function') {
      const found = col.get(sid)
      const cwd = extractCwdFromRecord(found)
      if (cwd) return cwd
    }
  } catch {}
  try {
    if (typeof col === 'object' && !(col instanceof Map) && sid in col) {
      const cwd = extractCwdFromRecord(col[sid])
      if (cwd) return cwd
    }
  } catch {}
  for (const item of iterateCollection(col)) {
    const id = item?.id ?? item?.sessionId ?? item?.session?.id ?? item?.session?.header?.id ?? item?.header?.id
    if (id === sid) {
      const cwd = extractCwdFromRecord(item)
      if (cwd) return cwd
    }
  }
  return null
}

function listSubdirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => path.join(dir, d.name))
  } catch {
    return []
  }
}

function findSessionFile(dir) {
  for (const name of ['session.v4.jsonl.zstd', 'session.jsonl.zstd']) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
  }
  return null
}

function safeJsonParse(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * Resolve the read-only context.sqlite path for a sessionId.
 * Supports both `<sid>` and `session-<sid>` directory conventions in context-workspaces.
 */
export function resolveContextSqlitePath(sessionId, homeDir = getHome()) {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!sid) return null
  // Guard against path traversal
  if (sid.includes('/') || sid.includes('\\') || sid.includes('..')) return null

  const base = path.join(homeDir, 'context-workspaces')
  const candidates = [sid]
  if (sid.startsWith('session-')) {
    candidates.push(sid.slice('session-'.length))
  } else {
    candidates.push(`session-${sid}`)
  }

  for (const name of candidates) {
    if (!name) continue
    const sqlitePath = path.join(base, name, 'context.sqlite')
    if (fs.existsSync(sqlitePath)) return sqlitePath
  }
  return null
}

function sqliteFileSignature(sqlitePath) {
  const main = fileSignature(sqlitePath, true)
  return main && `${main}:${fileSignature(`${sqlitePath}-wal`, true)}`
}

function estimateTokens(bodyBytes, inlineLen, explicitTokens) {
  if (Number.isFinite(Number(explicitTokens)) && Number(explicitTokens) > 0) {
    return Math.round(Number(explicitTokens))
  }
  const totalBytes = (Number(bodyBytes) || 0) + (Number(inlineLen) || 0)
  return totalBytes > 0 ? Math.max(1, Math.round(totalBytes / 3.5)) : 0
}

export const EMPTY_CONTEXT_SUMMARY = Object.freeze({
  placementCount: 0,
  nodeCount: 0,
  turnCount: 0,
  branchCount: 0,
  forkPointCount: 0,
  groupCount: 0,
  manualGroupCount: 0,
  autoGroupCount: 0,
  compressionGroupCount: 0,
  frozenItemCount: 0,
  legacyFoldCount: 0,
  foldedCount: 0,
  pinnedCount: 0,
  omittedCount: 0,
  effectiveTokens: 0,
  totalTokens: 0,
  activeCursorPlacementId: null,
  activeCursorKind: 'empty',
  activeViewCount: 0,
  source: 'empty',
})

function countFrozenSubtreeOccurrences(item, depth = 0) {
  if (!item || typeof item !== 'object' || depth > 32) return 0
  const kids = Array.isArray(item.children)
    ? item.children
    : Array.isArray(item.containerChildren)
      ? item.containerChildren
      : []
  const isCont =
    item.semanticKind === 'compression' ||
    item.semanticKind === 'fold-group' ||
    item.semanticKind === 'auto-group' ||
    item.containerKind === 'compression' ||
    item.containerKind === 'group' ||
    item.containerKind === 'auto-group' ||
    item.kind === 'container' ||
    kids.length > 0
  if (!isCont || kids.length === 0) return 1
  let total = 0
  for (const ch of kids) {
    total += countFrozenSubtreeOccurrences(ch, depth + 1)
  }
  return total
}

function isCompressionContainer(item) {
  if (!item || typeof item !== 'object') return false
  return (
    item.semanticKind === 'compression' ||
    item.containerKind === 'compression' ||
    Boolean(item.isCompressionGroup) ||
    Boolean(item.compression)
  )
}

function isGroupContainer(item) {
  if (!item || typeof item !== 'object') return false
  if (isCompressionContainer(item)) return false
  const kids = Array.isArray(item.children)
    ? item.children
    : Array.isArray(item.containerChildren)
      ? item.containerChildren
      : []
  if (item.isLegacyFold && !item.containerKind && kids.length === 0) {
    return false
  }
  return (
    item.semanticKind === 'fold-group' ||
    item.semanticKind === 'auto-group' ||
    item.containerKind === 'group' ||
    item.containerKind === 'auto-group' ||
    Boolean(item.isGroup) ||
    Boolean(item.isAutoGroup) ||
    item.kind === 'container'
  )
}

/**
 * Pure materialization compiler for a specific branch tip placement.
 * Context truth lives on (branchTipPlacementId, materialization, occurrenceKey/slotId)
 * rather than a global `isInContext(nodeId)` flag.
 *
 * - Walks upward from `branchTipPlacementId` to root, reversed to root -> tip order.
 * - Skips `omitted === true` placements (recorded in `omittedPlacementIds`).
 * - When a non-empty `activeViewPlacementSet` is supplied, also excludes placements absent from it.
 * - Ordinary node -> emits `{ occurrenceKey: 'p:' + p.id, placementId, parentPlacementId, nodeId, slotId, slotRole, kind, effectiveTokens }`.
 * - Ordinary / auto group (`fold-group` / `auto-group`) -> penetrates all children recursively in physical order.
 * - Compression group (`compression`) -> penetrates ONLY `slotRole === 'summary'` and `slotRole === 'retained'`
 *   children recursively; NEVER penetrates `slotRole === 'frozen'` or `frozen === true` items.
 */
export function computeBranchMaterialization(placements, branchTipPlacementId, activeViewPlacementSet = null) {
  const tipId =
    branchTipPlacementId != null && String(branchTipPlacementId).trim()
      ? String(branchTipPlacementId)
      : null

  const empty = {
    branchTipPlacementId: tipId,
    pathPlacementIds: [],
    activePlacementIds: [],
    omittedPlacementIds: [],
    effectiveOccurrences: [],
    frozenOccurrencesCount: 0,
  }

  if (!placements || !tipId) return empty

  const byId =
    placements instanceof Map
      ? placements
      : new Map(
          Array.isArray(placements)
            ? placements.filter((p) => p && p.id != null).map((p) => [String(p.id), p])
            : [],
        )

  if (!byId.has(tipId)) return empty

  const avSet =
    activeViewPlacementSet instanceof Set
      ? activeViewPlacementSet
      : Array.isArray(activeViewPlacementSet)
        ? new Set(activeViewPlacementSet.map(String))
        : null
  const useActiveViewFilter = Boolean(avSet && avSet.size > 0)

  const chain = []
  const seen = new Set()
  let cur = byId.get(tipId)
  while (cur && !seen.has(String(cur.id))) {
    const curId = String(cur.id)
    seen.add(curId)
    chain.push(cur)
    const parentId = cur.parentId != null ? String(cur.parentId) : null
    cur = parentId && parentId !== curId ? byId.get(parentId) : null
  }
  chain.reverse()

  const pathPlacementIds = chain.map((p) => String(p.id))
  const activePlacementIds = []
  const omittedPlacementIds = []
  const effectiveOccurrences = []
  let frozenOccurrencesCount = 0

  const MAX_DEPTH = 32

  const walkChildren = (children, rootPlacementId, parentKey, inCompression, depth) => {
    if (!Array.isArray(children) || children.length === 0 || depth > MAX_DEPTH) return
    for (let i = 0; i < children.length; i++) {
      const ch = children[i]
      if (!ch || typeof ch !== 'object') continue

      const slotRole = ch.slotRole ?? 'member'
      const isFrozen = ch.frozen === true || slotRole === 'frozen'

      if (isFrozen) {
        frozenOccurrencesCount += countFrozenSubtreeOccurrences(ch, depth)
        continue
      }

      if (inCompression && slotRole !== 'summary' && slotRole !== 'retained') {
        continue
      }

      const fallbackSlot = ch.slotId != null ? String(ch.slotId) : `pos${ch.position ?? i}`
      const occurrenceKey = ch.key ? String(ch.key) : `${parentKey}/${fallbackSlot}`
      const nestedKids = Array.isArray(ch.children)
        ? ch.children
        : Array.isArray(ch.containerChildren)
          ? ch.containerChildren
          : []

      if (isCompressionContainer(ch)) {
        walkChildren(nestedKids, rootPlacementId, occurrenceKey, true, depth + 1)
      } else if (isGroupContainer(ch)) {
        walkChildren(nestedKids, rootPlacementId, occurrenceKey, false, depth + 1)
      } else {
        effectiveOccurrences.push({
          occurrenceKey,
          placementId: rootPlacementId,
          parentPlacementId: rootPlacementId,
          nodeId: ch.nodeId != null ? String(ch.nodeId) : null,
          slotId: ch.slotId != null ? String(ch.slotId) : null,
          slotRole,
          kind: ch.kind || 'node',
          effectiveTokens: Number(ch.effectiveTokens) || 0,
        })
      }
    }
  }

  for (const p of chain) {
    const pid = String(p.id)
    if (p.omitted === true) {
      omittedPlacementIds.push(pid)
      continue
    }
    if (useActiveViewFilter && !avSet.has(pid)) {
      continue
    }

    activePlacementIds.push(pid)

    if (isCompressionContainer(p)) {
      walkChildren(p.containerChildren, pid, `p:${pid}`, true, 1)
    } else if (isGroupContainer(p)) {
      walkChildren(p.containerChildren, pid, `p:${pid}`, false, 1)
    } else {
      effectiveOccurrences.push({
        occurrenceKey: `p:${pid}`,
        placementId: pid,
        parentPlacementId: p.parentId != null ? String(p.parentId) : null,
        nodeId: p.nodeId != null ? String(p.nodeId) : null,
        slotId: p.slotId != null ? String(p.slotId) : null,
        slotRole: null,
        kind: p.kind || 'node',
        effectiveTokens: Number(p.effectiveTokens) || 0,
      })
    }
  }

  return {
    branchTipPlacementId: tipId,
    pathPlacementIds,
    activePlacementIds,
    omittedPlacementIds,
    effectiveOccurrences,
    frozenOccurrencesCount,
  }
}

/**
 * Resolve a session's on-disk .jsonl.zstd file path (supports both `<sid>` and `session-<sid>`).
 */
export function resolveSessionLogFile(sessionId, homeDir = getHome()) {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
  if (!sid || sid.includes('/') || sid.includes('\\') || sid.includes('..')) return null

  const indexed = sessionFilePathIndex.get(sid)
  if (indexed?.startsWith(path.join(homeDir, 'sessions') + path.sep)) {
    const current = findSessionFile(path.dirname(indexed))
    if (current) return current
  }

  const candidates = [sid]
  if (sid.startsWith('session-')) candidates.push(sid.slice('session-'.length))
  else candidates.push(`session-${sid}`)

  const sessionsRoot = path.join(homeDir, 'sessions')
  const workspaces = listSubdirs(sessionsRoot)
  for (const wsDir of workspaces) {
    for (const name of candidates) {
      if (!name) continue
      const directFile = findSessionFile(path.join(wsDir, name))
      if (directFile) {
        sessionFilePathIndex.set(sid, directFile)
        return directFile
      }
    }
  }
  for (const wsDir of workspaces) {
    for (const groupDir of listSubdirs(wsDir)) {
      for (const name of candidates) {
        if (!name) continue
        const nestedFile = findSessionFile(path.join(groupDir, name))
        if (nestedFile) {
          sessionFilePathIndex.set(sid, nestedFile)
          return nestedFile
        }
      }
    }
  }
  return null
}

function extractMessageText(content) {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const textParts = []
  const reasoningParts = []
  for (const blk of content) {
    if (!blk || typeof blk !== 'object') continue
    if (blk.type === 'text' && typeof blk.text === 'string' && blk.text.trim()) {
      textParts.push(blk.text.trim())
    } else if (typeof blk.text === 'string' && blk.type === 'reasoning' && blk.text.trim()) {
      reasoningParts.push(blk.text.trim())
    }
  }
  if (textParts.length > 0) return textParts.join('\n').trim()
  return reasoningParts.join('\n').trim()
}

function extractAssistantPrimaryText(content) {
  if (typeof content === 'string') return content.trim()
  if (!Array.isArray(content)) return ''
  const textParts = []
  for (const blk of content) {
    if (blk && blk.type === 'text' && typeof blk.text === 'string' && blk.text.trim()) {
      textParts.push(blk.text.trim())
    }
  }
  return textParts.join('\n').trim()
}

function extractAssistantReasoningBlocks(content) {
  if (!Array.isArray(content)) return []
  const blocks = []
  for (const blk of content) {
    if (
      blk &&
      (blk.type === 'reasoning' || blk.type === 'thinking') &&
      typeof blk.text === 'string' &&
      blk.text.trim()
    ) {
      blocks.push(blk.text.trim())
    }
  }
  return blocks
}

function extractToolResultText(content) {
  if (content == null) return ''
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    const parts = []
    for (const blk of content) {
      if (typeof blk === 'string') parts.push(blk)
      else if (blk && typeof blk === 'object') {
        if (typeof blk.text === 'string') parts.push(blk.text)
        else if (typeof blk.content === 'string') parts.push(blk.content)
        else parts.push(JSON.stringify(blk))
      }
    }
    return parts.join('\n')
  }
  if (typeof content === 'object') {
    if (typeof content.text === 'string') return content.text
    try {
      return JSON.stringify(content)
    } catch {
      return String(content)
    }
  }
  return String(content)
}

function splitConservedTokens(totalTokens, callBytes, resultBytes, hasResult) {
  const total = Math.max(0, Math.round(Number(totalTokens) || 0))
  if (!hasResult) return { callTokens: total, resultTokens: 0 }
  if (total === 0) return { callTokens: 0, resultTokens: 0 }
  const cB = Math.max(0, Number(callBytes) || 0)
  const rB = Math.max(0, Number(resultBytes) || 0)
  if (total === 1) {
    return rB > cB ? { callTokens: 0, resultTokens: 1 } : { callTokens: 1, resultTokens: 0 }
  }
  const sum = cB + rB
  let callTok = sum > 0 ? Math.round((total * cB) / sum) : Math.floor(total / 2)
  if (cB > 0 && rB > 0) {
    callTok = Math.max(1, Math.min(total - 1, callTok))
  } else if (cB === 0) {
    callTok = 0
  } else {
    callTok = total
  }
  return { callTokens: callTok, resultTokens: Math.max(0, total - callTok) }
}

function resolveAcpSidecarPath(filePath, explicitPath = null) {
  if (explicitPath) {
    return fs.existsSync(explicitPath) ? explicitPath : null
  }
  if (!filePath) return null
  // Walk up from .../sessions/<ws>/<sid>/session.v4.jsonl.zstd -> .../dsh-acp/sidecar.sqlite
  let cur = path.dirname(path.resolve(filePath))
  for (let i = 0; i < 6; i++) {
    if (path.basename(cur) === 'sessions') {
      const candidate = path.join(path.dirname(cur), 'dsh-acp', 'sidecar.sqlite')
      if (fs.existsSync(candidate)) return candidate
      break
    }
    const parent = path.dirname(cur)
    if (!parent || parent === cur) break
    cur = parent
  }
  return null
}

function extractAcpPartText(rawObj, getDisplayDetail) {
  if (rawObj && typeof rawObj === 'object') {
    if (rawObj.content != null) {
      const t = extractToolResultText(rawObj.content)
      if (t) return t
    }
    if (typeof rawObj.diff === 'string' && rawObj.diff) return rawObj.diff
    if (typeof rawObj.oldText === 'string' || typeof rawObj.newText === 'string') {
      const header = rawObj.path ? `${rawObj.path}\n` : ''
      return `${header}${rawObj.oldText || ''}\n${rawObj.newText || ''}`.trim()
    }
    if (typeof rawObj.text === 'string' && rawObj.text) return rawObj.text
    if (rawObj.rawOutput != null) {
      const t = extractToolResultText(rawObj.rawOutput)
      if (t) return t
    }
  }
  const displayDetail = getDisplayDetail()
  return typeof displayDetail === 'string' ? displayDetail : ''
}

function parseAcpActivityId(activityId, kind) {
  const aid = String(activityId || '')
  const toolMatch = aid.match(/:tool:([^:]+)$/)
  if (toolMatch) return { role: 'tool', callId: toolMatch[1] }
  const partMatch = aid.match(/:part:([^:]+):/)
  if (partMatch) return { role: 'part', callId: partMatch[1] }
  if (kind === 'tool') return { role: 'tool', callId: aid }
  if (kind === 'diff' || kind === 'other') return { role: 'part', callId: aid }
  return null
}

function loadAcpSidecarActivities(sidecarPath, sessionId, { refresh = false } = {}) {
  if (!sidecarPath || !sessionId || !fs.existsSync(sidecarPath)) return []
  const sig = sqliteFileSignature(sidecarPath)
  if (!sig) return []

  let bucket = acpSidecarCache.get(sidecarPath)
  if (!bucket || bucket.sig !== sig) {
    bucket = { sig, bySession: new Map() }
    acpSidecarCache.set(sidecarPath, bucket)
  }
  if (bucket.bySession.has(sessionId)) {
    return bucket.bySession.get(sessionId)
  }

  let db
  try {
    const { DatabaseSync } = require('node:sqlite')
    db = new DatabaseSync(sidecarPath, { readOnly: true })
    const hasTable = db
      .prepare("select 1 from sqlite_master where type = 'table' and name = 'activity_journal' limit 1")
      .get()
    if (!hasTable) {
      bucket.bySession.set(sessionId, [])
      return []
    }

    // display_detail can contain multi-megabyte rendered diffs. Fetch it only
    // when a part has no usable raw text; never sort those blobs in SQLite.
    db.exec('BEGIN')
    const detail = db.prepare('select display_detail from activity_journal where rowid = ?')
    const rows = db.prepare(`select rowid as rid, activity_id, prompt_anchor_message_id,
      activity_seq, revision_seq, time, kind, status, raw_detail
      from activity_journal where dsh_session_id = ?`).all(sessionId)
    rows.sort((a, b) => a.time - b.time || a.activity_seq - b.activity_seq || a.revision_seq - b.revision_seq)

    const grouped = new Map()
    const order = []

    for (const r of rows) {
      const parsedId = parseAcpActivityId(r.activity_id, r.kind)
      if (!parsedId || !parsedId.callId) continue
      const anchorId = r.prompt_anchor_message_id ? String(r.prompt_anchor_message_id) : ''
      const groupKey = `${anchorId}::${parsedId.callId}`
      let entry = grouped.get(groupKey)
      if (!entry) {
        entry = {
          callId: parsedId.callId,
          anchorMessageId: anchorId || null,
          name: '',
          inputStr: '',
          callTimeMs: 0,
          runningTimeMs: 0,
          resultTimeMs: 0,
          hasResult: false,
          status: '',
          partTexts: [],
          rawOutputText: '',
          isDiff: false,
          firstSeq: Number(r.activity_seq) || 0,
        }
        grouped.set(groupKey, entry)
        order.push(entry)
      }

      const t = Number(r.time) || 0
      const status = String(r.status || '').toLowerCase()
      const kind = String(r.kind || '').toLowerCase()
      const rawObj = safeJsonParse(r.raw_detail)

      if (parsedId.role === 'tool') {
        if (rawObj && typeof rawObj === 'object') {
          const toolName = String(rawObj.toolName || rawObj.name || rawObj.toolKind || '').trim()
          if (toolName && !entry.name) entry.name = toolName
          if (rawObj.rawInput !== undefined && !entry.inputStr) {
            entry.inputStr =
              typeof rawObj.rawInput === 'string'
                ? rawObj.rawInput
                : JSON.stringify(rawObj.rawInput)
          }
          if (rawObj.rawOutput !== undefined) {
            const outTxt = extractToolResultText(rawObj.rawOutput)
            if (outTxt && outTxt.length >= entry.rawOutputText.length) {
              entry.rawOutputText = outTxt
            }
          }
        }
        if (status === 'running') {
          if (t > 0 && (!entry.runningTimeMs || t < entry.runningTimeMs)) entry.runningTimeMs = t
          if (t > 0 && (!entry.callTimeMs || t < entry.callTimeMs)) entry.callTimeMs = t
        } else if (status === 'completed' || status === 'failed') {
          entry.hasResult = true
          entry.status = status
          if (t > entry.resultTimeMs) entry.resultTimeMs = t
          if (t > 0 && !entry.callTimeMs) entry.callTimeMs = t
        } else if (t > 0 && !entry.callTimeMs) {
          entry.callTimeMs = t
        }
      } else {
        if (kind === 'diff') entry.isDiff = true
        const partText = extractAcpPartText(rawObj, () => detail.get(r.rid)?.display_detail)
        if (partText) entry.partTexts.push(partText)
        entry.hasResult = true
        if (t > entry.resultTimeMs) entry.resultTimeMs = t
        if (t > 0 && !entry.callTimeMs) entry.callTimeMs = t
      }
    }

    const result = order.map((e) => {
      const name = e.name || (e.isDiff ? 'diff' : 'tool')
      const callTimeMs = e.runningTimeMs || e.callTimeMs || 0
      const resultText = e.partTexts.length > 0 ? e.partTexts.join('\n') : e.rawOutputText
      const callPayload = e.inputStr ? `${name} ${e.inputStr}` : name
      const callBytes = Buffer.byteLength(callPayload, 'utf8')
      const resultBytes = Buffer.byteLength(resultText || '', 'utf8')
      const preview = e.inputStr
        ? cleanSnippet(`${name}(${e.inputStr.slice(0, 120)})`, 140)
        : cleanSnippet(name, 140)
      const resultPreview = resultText ? cleanSnippet(resultText, 120) : ''
      const isLineageCandidate =
        SPAWN_TOOL_NAMES.has(normalizeToolShortName(name)) ||
        normalizeToolShortName(name) === 'send_message' ||
        normalizeToolShortName(name) === 'wait_agent' ||
        (e.inputStr && /"ToolName"\s*:\s*"(?:[^"]*(?:subagent|send_message|wait_agent)[^"]*)"/i.test(e.inputStr))
      return {
        callId: e.callId,
        anchorMessageId: e.anchorMessageId,
        name,
        step: 0,
        callBytes,
        resultBytes,
        bytes: callBytes + resultBytes,
        hasResult: Boolean(e.hasResult || resultBytes > 0),
        preview,
        resultPreview,
        rawArgsStr: isLineageCandidate ? e.inputStr : '',
        rawResultText: isLineageCandidate ? String(resultText || '').slice(0, 1200) : '',
        timeMs: callTimeMs,
        resultTimeMs: e.resultTimeMs || 0,
        fromAcpSidecar: true,
      }
    })

    bucket.bySession.set(sessionId, result)
    return result
  } catch {
    return []
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

function readToolPairBody(wsDir, bodyFile, bodies) {
  if (!wsDir || !bodyFile || typeof bodyFile !== 'string') return null
  const normalized = path.normalize(bodyFile)
  if (path.isAbsolute(normalized) || normalized.startsWith('..')) return null
  const absPath = path.join(wsDir, normalized)
  bodies.set(absPath, fileSignature(absPath))
  if (!bodies.get(absPath)) return null
  try {
    const raw = fs.readFileSync(absPath, 'utf8')
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : null
  } catch {
    return null
  }
}

const PARALLEL_TOOL_BATCH_GAP_MS = 500
const MIN_LLM_GEN_DURATION_MS = 100

/**
 * Group chronological tool calls into LLM inference batches and allocate each batch's
 * true model-generation time (`batchFirstCallStart - prevBatchResultEnd`) across the
 * batch's tool-call inputs proportionally by token count.
 *
 * Prevents parallel tool calls emitted in the same LLM step (typically 5-50ms dispatch
 * jitter apart) from misattributing the entire step duration to the first call and
 * turning the 2nd..Nth calls into bogus 20ms / 18,000+ tok/s spikes.
 */
function allocateToolCallBatchDurations(tools, initialAnchorMs, maxGapMs) {
  const out = new Array(tools.length).fill(null)
  if (!Array.isArray(tools) || tools.length === 0) return out

  const batches = []
  let current = null
  let runningPrevEndMs = Number(initialAnchorMs) > 0 ? Number(initialAnchorMs) : 0

  const finalizeCurrent = () => {
    if (!current) return
    batches.push(current)
    if (current.maxEndMs > runningPrevEndMs) runningPrevEndMs = current.maxEndMs
    current = null
  }

  for (let idx = 0; idx < tools.length; idx++) {
    const tc = tools[idx]
    if (!tc) continue
    const tcStart = Number(tc.timeMs) || 0
    const tcEnd = Math.max(Number(tc.resultTimeMs) || 0, tcStart)
    if (tc.isOrphanResult) {
      finalizeCurrent()
      if (tcEnd > runningPrevEndMs) runningPrevEndMs = tcEnd
      continue
    }

    const stepNum = Number(tc.step) > 0 ? Number(tc.step) : 0
    const explicitStepSame = current && stepNum > 0 && current.step > 0 && stepNum === current.step
    const explicitStepDiff = current && stepNum > 0 && current.step > 0 && stepNum !== current.step
    const timeOverlapsOrNear =
      current &&
      !explicitStepDiff &&
      tcStart > 0 &&
      current.maxEndMs > 0 &&
      (tcStart <= current.maxEndMs || (tcStart - current.maxEndMs) < PARALLEL_TOOL_BATCH_GAP_MS)

    if (explicitStepSame || timeOverlapsOrNear) {
      current.items.push({ idx, tokens: Math.max(1, Number(tc.callTokens) || 1) })
      if (tcStart > 0 && (!current.firstCallStartMs || tcStart < current.firstCallStartMs)) {
        current.firstCallStartMs = tcStart
      }
      if (tcEnd > current.maxEndMs) current.maxEndMs = tcEnd
    } else {
      finalizeCurrent()
      current = {
        step: stepNum,
        prevEndMs: runningPrevEndMs,
        firstCallStartMs: tcStart,
        maxEndMs: tcEnd,
        items: [{ idx, tokens: Math.max(1, Number(tc.callTokens) || 1) }],
      }
    }
  }
  finalizeCurrent()

  for (const batch of batches) {
    const rawGenMs =
      batch.firstCallStartMs > 0 && batch.prevEndMs > 0
        ? batch.firstCallStartMs - batch.prevEndMs
        : 0
    if (rawGenMs < MIN_LLM_GEN_DURATION_MS || rawGenMs > maxGapMs) continue
    const totalTok = batch.items.reduce((sum, it) => sum + it.tokens, 0)
    if (totalTok <= 0) continue
    for (const it of batch.items) {
      out[it.idx] = Math.max(1, Math.round(rawGenMs * (it.tokens / totalTok)))
    }
  }

  return out
}

function loadSessionLogCallTimings(logFile, { refresh = false } = {}) {
  if (!logFile || !fs.existsSync(logFile)) return null
  let st
  try {
    st = fs.statSync(logFile)
  } catch {
    return null
  }
  const cached = sessionCallTimingCache.get(logFile)
  if (cached && cached.stamp === stamp(st)) {
    return cached.byCallId
  }

  let events
  try {
    events = readZstdJsonLines(logFile, timingTypes)
  } catch {
    return null
  }

  const MAX_GAP_MS = 15 * 60 * 1000
  const byCallId = new Map()
  const batches = []
  let currentBatch = null
  let lastBoundaryMs = 0
  let pendingStepStartMs = 0

  const flushBatch = () => {
    if (!currentBatch) return
    batches.push(currentBatch)
    if (currentBatch.maxEndMs > lastBoundaryMs) lastBoundaryMs = currentBatch.maxEndMs
    currentBatch = null
  }

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue
    const type = ev.type || ''
    const d = ev.data || ev
    const timeMs = Number(ev.time || ev.timestamp || ev.createdAt || 0)
    if (type === 'user/message') {
      flushBatch()
      if (timeMs > 0) {
        lastBoundaryMs = timeMs
        pendingStepStartMs = 0
      }
    } else if (type === 'step/start') {
      flushBatch()
      if (timeMs > 0) pendingStepStartMs = timeMs
    } else if (type === 'step/end') {
      if (currentBatch && timeMs > currentBatch.maxEndMs) currentBatch.maxEndMs = timeMs
      flushBatch()
      if (timeMs > lastBoundaryMs) lastBoundaryMs = timeMs
      pendingStepStartMs = 0
    } else if (type === 'tool/call') {
      const callId = d.callId ? String(d.callId) : ''
      if (!callId) continue
      const stepNum = Number(d.step) || 0
      const nameStr = String(d.name || d.toolName || 'tool')
      const argStr = typeof d.arguments === 'string' ? d.arguments : JSON.stringify(d.arguments || '')
      const callTok = Math.max(1, estimateTokens(Buffer.byteLength(`${nameStr}(${argStr})`, 'utf8'), 0, 0))
      const rec = {
        callId,
        callTimeMs: timeMs,
        callDurMs: null,
        callTokens: callTok,
        resultTimeMs: 0,
        execDurMs: null,
      }
      byCallId.set(callId, rec)

      const sameStep = currentBatch && (
        (stepNum > 0 && currentBatch.step > 0 && stepNum === currentBatch.step)
        || (stepNum === 0 && currentBatch.step === 0 && timeMs > 0 && (timeMs <= currentBatch.maxEndMs || (timeMs - currentBatch.maxEndMs) < PARALLEL_TOOL_BATCH_GAP_MS))
      )
      if (sameStep) {
        currentBatch.recs.push(rec)
        if (timeMs > 0 && (!currentBatch.firstCallStartMs || timeMs < currentBatch.firstCallStartMs)) {
          currentBatch.firstCallStartMs = timeMs
        }
        if (timeMs > currentBatch.maxEndMs) currentBatch.maxEndMs = timeMs
      } else {
        flushBatch()
        // Use step/start when it genuinely precedes the call (>= MIN_LLM_GEN_DURATION_MS);
        // otherwise fall back to lastBoundaryMs (handles late-flushed step/start in subagent logs).
        const stepGap = pendingStepStartMs > 0 && timeMs > pendingStepStartMs ? timeMs - pendingStepStartMs : 0
        const anchorMs = stepGap >= MIN_LLM_GEN_DURATION_MS ? pendingStepStartMs : lastBoundaryMs
        currentBatch = {
          step: stepNum,
          anchorMs,
          firstCallStartMs: timeMs,
          maxEndMs: timeMs,
          recs: [rec],
        }
      }
    } else if (type === 'tool/result') {
      const msg = d.message || d
      const callId = String(msg.toolCallId || msg.source?.callId || d.callId || '')
      if (callId && byCallId.has(callId)) {
        const rec = byCallId.get(callId)
        if (timeMs > rec.resultTimeMs) {
          rec.resultTimeMs = timeMs
          const execDt = rec.callTimeMs > 0 && timeMs > rec.callTimeMs ? timeMs - rec.callTimeMs : 0
          rec.execDurMs = execDt > 0 && execDt <= MAX_GAP_MS ? execDt : null
        }
      }
      if (currentBatch && timeMs > currentBatch.maxEndMs) currentBatch.maxEndMs = timeMs
      if (timeMs > lastBoundaryMs) lastBoundaryMs = timeMs
    }
  }
  flushBatch()

  for (const batch of batches) {
    const rawGenMs =
      batch.firstCallStartMs > 0 && batch.anchorMs > 0
        ? batch.firstCallStartMs - batch.anchorMs
        : 0
    if (rawGenMs < MIN_LLM_GEN_DURATION_MS || rawGenMs > MAX_GAP_MS) continue
    const totalTok = batch.recs.reduce((s, r) => s + Math.max(1, r.callTokens || 1), 0)
    if (totalTok <= 0) continue
    for (const r of batch.recs) {
      r.callDurMs = Math.max(1, Math.round(rawGenMs * (Math.max(1, r.callTokens || 1) / totalTok)))
    }
  }

  sessionCallTimingCache.set(logFile, { stamp: stamp(st), byCallId })
  return byCallId
}

function isInjectedHostUserMessage(evData, text) {
  const srcKind = evData?.source?.kind ? String(evData.source.kind).toLowerCase() : ''
  if (
    srcKind &&
    srcKind !== 'user' &&
    srcKind !== 'human' &&
    srcKind !== 'subagent' &&
    srcKind !== 'delegate' &&
    srcKind !== 'task'
  ) {
    return true
  }
  const trimmed = String(text || '').trim()
  if (!trimmed) return true
  if (
    trimmed.startsWith('<system-reminder>') ||
    trimmed.startsWith('[INTENT-TREE-CONTEXT') ||
    trimmed.startsWith('<SYSTEM_MESSAGE>') ||
    trimmed.startsWith('<environment_context>') ||
    trimmed.startsWith('<agent-instructions>')
  ) {
    return true
  }
  return false
}

function cleanSnippet(text, maxLen = 180) {
  const raw = String(text || '')
  // Only normalize the entire string when whitespace swallowed the prefix.
  const prefix = raw.slice(0, maxLen * 2).replace(/\s+/g, ' ').trim()
  const oneLine = prefix.length > maxLen || raw.length <= maxLen * 2
    ? prefix : raw.replace(/\s+/g, ' ').trim()
  if (oneLine.length <= maxLen) return oneLine
  return oneLine.slice(0, Math.max(8, maxLen - 1)) + '…'
}

const SPAWN_TOOL_NAMES = new Set(['subagent', 'subagent_fork', 'invoke_subagent', 'spawn_subagent'])

function normalizeToolShortName(rawName) {
  const s = String(rawName || '').trim().toLowerCase()
  if (!s) return ''
  const colonIdx = s.lastIndexOf(':')
  const dotIdx = s.lastIndexOf('.')
  const sep = Math.max(colonIdx, dotIdx)
  return sep >= 0 ? s.slice(sep + 1) : s
}

function extractSessionIdFromTextOrJson(raw) {
  if (!raw) return null
  if (typeof raw === 'object') {
    const cand =
      raw.childSessionId ||
      raw.sessionId ||
      raw.session_id ||
      raw.conversationId ||
      raw.conversation_id ||
      raw.agent?.sessionId ||
      raw.agent?.id ||
      raw.data?.sessionId ||
      raw.data?.conversationId ||
      (typeof raw.id === 'string' && /^(?:session[-_]|[0-9a-f]{8}-)/i.test(raw.id) ? raw.id : null)
    return typeof cand === 'string' && cand.trim() ? cand.trim() : null
  }
  const str = String(raw).trim()
  if (!str) return null
  if (str.startsWith('{') || str.startsWith('[')) {
    const parsed = safeJsonParse(str)
    if (parsed && typeof parsed === 'object') {
      const fromObj = extractSessionIdFromTextOrJson(parsed)
      if (fromObj) return fromObj
    }
  }
  const keyMatch = /(?:childSessionId|sessionId|session_id|conversationId|conversation_id)["']?\s*[:=]\s*["']?([a-zA-Z0-9_-]{6,})/.exec(str)
  if (keyMatch) return keyMatch[1]
  const sidMatch = /\b(session-[a-zA-Z0-9_-]{6,})\b/.exec(str)
  if (sidMatch) return sidMatch[1]
  return null
}

function extractLineageFromToolCall({ name, argsRaw, resultText, placementId, turn, timeMs }) {
  let shortName = normalizeToolShortName(name)
  if (!shortName) return { spawn: null, comm: null }

  let argsObj =
    argsRaw && typeof argsRaw === 'object'
      ? argsRaw
      : typeof argsRaw === 'string'
        ? safeJsonParse(argsRaw)
        : null

  // Unwrap ACP-bridged MCP calls (e.g. sidecar logs `{ toolName: 'bash', rawInput: { ServerName: 'dshteam_...', ToolName: 'subagent', Arguments: {...} } }`)
  let effectiveName = String(name || shortName)
  if (
    argsObj &&
    typeof argsObj === 'object' &&
    typeof argsObj.ToolName === 'string' &&
    argsObj.ToolName.trim() &&
    (argsObj.ServerName || shortName === 'bash' || shortName === 'call_mcp_tool' || shortName === 'mcp')
  ) {
    effectiveName = String(argsObj.ToolName).trim()
    shortName = normalizeToolShortName(effectiveName)
    const innerArgs = argsObj.Arguments
    argsObj =
      innerArgs && typeof innerArgs === 'object'
        ? innerArgs
        : typeof innerArgs === 'string'
          ? safeJsonParse(innerArgs)
          : null
  }

  if (SPAWN_TOOL_NAMES.has(shortName)) {
    const isFork =
      shortName === 'subagent_fork' ||
      argsObj?.fork === true ||
      argsObj?.inheritContext === true ||
      argsObj?.seeded === true ||
      argsObj?.isSeeded === true
    const childNameRaw =
      argsObj?.name ||
      argsObj?.agentName ||
      argsObj?.role ||
      argsObj?.Role ||
      argsObj?.label ||
      null
    const descRaw =
      argsObj?.description ||
      argsObj?.task ||
      argsObj?.Prompt ||
      argsObj?.prompt ||
      null
    const childSessionId = extractSessionIdFromTextOrJson(resultText)
    return {
      spawn: {
        placementId: placementId || null,
        turn: Number(turn) || 0,
        timeMs: Number(timeMs) || 0,
        toolName: effectiveName,
        isFork,
        childSessionId: childSessionId || null,
        childName: childNameRaw ? cleanSnippet(String(childNameRaw), 80) : null,
        description: descRaw ? cleanSnippet(String(descRaw), 120) : null,
      },
      comm: null,
    }
  }

  if (shortName === 'send_message') {
    const targetRaw =
      argsObj?.agent ||
      argsObj?.recipient ||
      argsObj?.Recipient ||
      argsObj?.to ||
      argsObj?.target ||
      argsObj?.targetAgent ||
      null
    const targetStr = targetRaw != null ? String(targetRaw).trim() : ''
    let targetSessionId =
      (typeof argsObj?.targetSessionId === 'string' && argsObj.targetSessionId.trim()) ||
      (typeof argsObj?.sessionId === 'string' && argsObj.sessionId.trim()) ||
      (/^(?:session[-_]|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(targetStr) ? targetStr : null) ||
      null
    if (!targetSessionId && resultText) {
      targetSessionId = extractSessionIdFromTextOrJson(resultText)
    }
    const msgRaw =
      argsObj?.message ??
      argsObj?.Message ??
      argsObj?.content ??
      argsObj?.text ??
      ''
    return {
      spawn: null,
      comm: {
        placementId: placementId || null,
        turn: Number(turn) || 0,
        timeMs: Number(timeMs) || 0,
        direction: 'out',
        toolName: 'send_message',
        targetAgent: targetStr ? cleanSnippet(targetStr, 80) : null,
        targetSessionId: targetSessionId || null,
        preview: cleanSnippet(typeof msgRaw === 'string' ? msgRaw : extractToolResultText(msgRaw), 120),
      },
      ret: null,
    }
  }

  if (shortName === 'wait_agent') {
    const targetRaw = argsObj?.agent || argsObj?.name || argsObj?.id || argsObj?.sessionId || null
    const targetStr = targetRaw != null ? String(targetRaw).trim() : ''
    let targetSessionId =
      (typeof argsObj?.sessionId === 'string' && argsObj.sessionId.trim()) ||
      (/^(?:session[-_]|[0-9a-f]{8}-[0-9a-f]{4}-)/i.test(targetStr) ? targetStr : null) ||
      null
    if (!targetSessionId && resultText) {
      targetSessionId = extractSessionIdFromTextOrJson(resultText)
    }
    return {
      spawn: null,
      comm: null,
      ret: {
        placementId: placementId || null,
        turn: Number(turn) || 0,
        timeMs: Number(timeMs) || 0,
        source: 'wait_agent',
        childAgent: targetStr ? cleanSnippet(targetStr, 80) : null,
        childSessionId: targetSessionId || null,
        preview: cleanSnippet(typeof resultText === 'string' ? resultText : extractToolResultText(resultText), 120),
      },
    }
  }

  return { spawn: null, comm: null, ret: null }
}

function markInheritedChildren(children) {
  if (!Array.isArray(children) || children.length === 0) return
  for (const ch of children) {
    if (!ch || typeof ch !== 'object') continue
    ch.inherited = true
    if (Array.isArray(ch.children) && ch.children.length > 0) {
      markInheritedChildren(ch.children)
    }
  }
}

function applyForkInheritedMetadata(placements, { isSeeded, createdAtMs, parentSessionId }) {
  if (!isSeeded) return null
  const createdMs = Number(createdAtMs) || 0
  let inheritedCount = 0
  let lastInheritedId = null
  let firstPostForkId = null
  let crossedForkBoundary = false

  for (const p of placements) {
    if (!p) continue
    const t = Number(p.createdAt) || 0
    if (!crossedForkBoundary && createdMs > 0 && t > 0 && t < createdMs) {
      p.inherited = true
      if (Array.isArray(p.containerChildren) && p.containerChildren.length > 0) {
        markInheritedChildren(p.containerChildren)
      }
      inheritedCount += 1
      lastInheritedId = p.id
    } else {
      if (!crossedForkBoundary && t > 0 && createdMs > 0 && t >= createdMs) {
        crossedForkBoundary = true
        if (!firstPostForkId) firstPostForkId = p.id
      }
    }
  }

  return {
    isSeeded: true,
    createdAtMs: createdMs || null,
    parentSessionId: parentSessionId || null,
    inheritedCount,
    forkPlacementId: lastInheritedId || firstPostForkId || (placements[0]?.id ?? null),
    firstPostForkPlacementId: firstPostForkId,
  }
}

/**
 * Fallback parser for agy-acp / non-ContextOS sessions that do not have a context.sqlite.
 * Parses real turns from session.v4.jsonl.zstd / session.jsonl.zstd into standard placements:
 *   user prompt -> [optional auto-group for tool calls] -> assistant reply
 */
function stampCanonicalTimelineEvents(sessionId, spawnEvents, commEvents, returnEvents) {
  const sid = String(sessionId || '')
  if (Array.isArray(spawnEvents)) {
    for (let i = 0; i < spawnEvents.length; i++) {
      const ev = spawnEvents[i]
      if (!ev) continue
      if (!ev.eventId) ev.eventId = `ev::${sid}::spawn::${ev.placementId || 'na'}::${ev.turn || 0}::${i}`
      if (!ev.sessionId) ev.sessionId = sid
      if (!ev.peerSessionId && ev.childSessionId) ev.peerSessionId = ev.childSessionId
      if (!ev.peerName && ev.childName) ev.peerName = ev.childName
    }
  }
  if (Array.isArray(commEvents)) {
    for (let i = 0; i < commEvents.length; i++) {
      const ev = commEvents[i]
      if (!ev) continue
      if (!ev.eventId) ev.eventId = `ev::${sid}::comm::${ev.direction || 'out'}::${ev.placementId || 'na'}::${ev.turn || 0}::${i}`
      if (!ev.sessionId) ev.sessionId = sid
      if (!ev.peerSessionId && ev.targetSessionId) ev.peerSessionId = ev.targetSessionId
      if (!ev.peerName && ev.targetAgent) ev.peerName = ev.targetAgent
    }
  }
  if (Array.isArray(returnEvents)) {
    for (let i = 0; i < returnEvents.length; i++) {
      const ev = returnEvents[i]
      if (!ev) continue
      if (!ev.eventId) ev.eventId = `ev::${sid}::return::${ev.placementId || 'na'}::${ev.turn || 0}::${i}`
      if (!ev.sessionId) ev.sessionId = sid
      if (!ev.peerSessionId && ev.childSessionId) ev.peerSessionId = ev.childSessionId
      if (!ev.peerName && (ev.childName || ev.childAgent)) ev.peerName = ev.childName || ev.childAgent
    }
  }
}

export function parseSessionLogAsTree(filePath, sessionId = '', options = {}) {
  return parseLog(filePath, sessionId, options)
}

function parseLog(filePath, sessionId, { refresh = false, acpSidecarPath = null } = {}, decoded = null) {
  if (!filePath || !fs.existsSync(filePath)) {
    return {
      sessionId,
      hasContextTree: false,
      hasTimeline: false,
      source: 'empty',
      activeCursor: { kind: 'empty', placementId: null, sliceId: null },
      activeCursorPlacementId: null,
      branchHeads: [],
      materialization: computeBranchMaterialization([], null),
      revision: 0,
      projectRoot: null,
      forkMeta: null,
      spawnEvents: [],
      commEvents: [],
      placements: [],
      summary: { ...EMPTY_CONTEXT_SUMMARY },
    }
  }

  let st
  try {
    st = fs.statSync(filePath)
  } catch {
    sessionLogTreeCache.delete(filePath)
    return {
      sessionId,
      hasContextTree: false,
      hasTimeline: false,
      source: 'empty',
      activeCursor: { kind: 'empty', placementId: null, sliceId: null },
      activeCursorPlacementId: null,
      branchHeads: [],
      materialization: computeBranchMaterialization([], null),
      revision: 0,
      projectRoot: null,
      forkMeta: null,
      spawnEvents: [],
      commEvents: [],
      placements: [],
      summary: { ...EMPTY_CONTEXT_SUMMARY },
    }
  }

  const sidecarPath = resolveAcpSidecarPath(filePath, acpSidecarPath)
  const sidecarSig = sidecarPath ? sqliteFileSignature(sidecarPath) : null
  const cacheKey = JSON.stringify([filePath, sessionId, acpSidecarPath])

  const cached = sessionLogTreeCache.get(cacheKey)
  if (cached && cached.stamp === stamp(st) && cached.sidecarSig === sidecarSig) {
    return sessionId && cached.parsed.sessionId !== sessionId
      ? { ...cached.parsed, sessionId }
      : cached.parsed
  }

  let events
  try {
    events = decoded?.stamp === stamp(st) ? decoded.events : readZstdJsonLines(filePath, timelineTypes)
  } catch (err) {
    return {
      sessionId,
      hasContextTree: false,
      hasTimeline: false,
      source: 'session-log',
      error: err instanceof Error ? err.message : String(err),
      activeCursor: { kind: 'empty', placementId: null, sliceId: null },
      activeCursorPlacementId: null,
      branchHeads: [],
      materialization: computeBranchMaterialization([], null),
      revision: 0,
      projectRoot: null,
      placements: [],
      summary: { ...EMPTY_CONTEXT_SUMMARY },
    }
  }

  const head = events.find((e) => e.type === 'session') || {}
  const hd = head.data || head
  const resolvedSid = sessionId || hd.id || path.basename(path.dirname(filePath))
  const projectRoot = hd.cwd || null
  const isSeeded = hd.isSeeded === true
  const createdAtMs = Number(hd.createdAt || 0) || null
  const parentSessionId = hd.parentSession || hd.parentSessionId || null

  let sessionTitle = ''
  let currentTurn = 0
  const turnOrder = []
  const turns = new Map()
  const incomingCommRaw = []
  const incomingReturnRaw = []

  const ensureTurn = (turnNum, timeMs = 0) => {
    const t = Number(turnNum) > 0 ? Number(turnNum) : Math.max(1, currentTurn || 1)
    if (!turns.has(t)) {
      turns.set(t, {
        turn: t,
        startTime: timeMs || 0,
        endTime: timeMs || 0,
        users: [],
        tools: [],
        reasonings: [],
        assistants: [],
        segments: [],
        steps: new Set(),
      })
      turnOrder.push(t)
    }
    const rec = turns.get(t)
    if (timeMs && (!rec.startTime || timeMs < rec.startTime)) rec.startTime = timeMs
    if (timeMs && timeMs > rec.endTime) rec.endTime = timeMs
    return rec
  }

  const getCurrentSegment = (rec) => {
    if (!rec.segments.length) {
      rec.segments.push({ user: null, tools: [], reasonings: [], assistants: [] })
    }
    return rec.segments[rec.segments.length - 1]
  }

  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue
    const type = ev.type || ''
    const d = ev.data || ev
    const timeMs = Number(ev.time || ev.timestamp || ev.createdAt || 0)

    if (type === 'session/title' || type === 'title') {
      const candidate = String(d.title || d.text || '').trim()
      if (candidate && d.source?.kind !== 'fallback') sessionTitle = candidate
      else if (candidate && !sessionTitle) sessionTitle = candidate
      continue
    }

    if (type === 'turn/start') {
      const t = Number(d.turn) || currentTurn + 1
      currentTurn = t
      ensureTurn(t, timeMs)
      continue
    }

    if (type === 'turn/end') {
      const t = Number(d.turn) || currentTurn
      if (t > 0) ensureTurn(t, timeMs)
      continue
    }

    if (type === 'user/message') {
      const text = extractMessageText(d.content ?? d.message?.content ?? d.text)
      const srcKind = d?.source?.kind ? String(d.source.kind).toLowerCase() : ''
      const senderSessionId =
        (typeof d?.source?.senderSessionId === 'string' && d.source.senderSessionId.trim()) ||
        (typeof d?.source?.fromSessionId === 'string' && d.source.fromSessionId.trim()) ||
        null
      const explicitTurn = Number(d.turn) > 0 ? Number(d.turn) : (currentTurn > 0 ? currentTurn : 0)
      // Extract structured subagent relay / settlement notices BEFORE host-injection filtering drops them!
      // Skip a subagent's initial turn-1 spawn assignment relay (`form: 'relay'` arriving before any
      // turn-1 user/tool/assistant activity), since the spawn edge already represents initial delegation.
      const firstTurnRec = turns.get(1)
      const isInitialSpawnRelay =
        srcKind === 'agent-message' &&
        String(d?.source?.form || '').toLowerCase() === 'relay' &&
        explicitTurn <= 1 &&
        turnOrder.length <= 1 &&
        (!firstTurnRec || (firstTurnRec.users.length === 0 && firstTurnRec.tools.length === 0 && firstTurnRec.assistants.length === 0))
      if (srcKind === 'agent-message' && !isInitialSpawnRelay) {
        const agentMatch = /Agent\s+([^\s.,:;!?()]+)\s+sent a message:/i.exec(text || '')
        const senderName =
          (typeof d?.source?.sender === 'string' && d.source.sender.trim()) ||
          (typeof d?.source?.fromAgent === 'string' && d.source.fromAgent.trim()) ||
          (typeof d?.source?.agent === 'string' && d.source.agent.trim()) ||
          (agentMatch ? cleanSnippet(agentMatch[1], 80) : null)
        incomingCommRaw.push({
          turn: explicitTurn,
          timeMs,
          direction: 'in',
          toolName: 'agent/message',
          targetAgent: senderName,
          targetSessionId: senderSessionId || extractSessionIdFromTextOrJson(text) || null,
          preview: cleanSnippet(String(text || '').replace(/^Agent\s+[^\s]+\s+sent a message:\s*/i, ''), 120),
        })
      } else if (srcKind === 'subagent-settled') {
        const summaryTxt = String(d?.source?.summary || text || '')
        const bgMatch = /Background subagent\s+([^\s.,:;!?()]+)\s+(finished|failed|stopped|completed)/i.exec(summaryTxt)
        incomingReturnRaw.push({
          turn: explicitTurn,
          timeMs,
          source: 'subagent-settled',
          status: String(d?.source?.stopReason || bgMatch?.[2] || 'completed'),
          childAgent: bgMatch ? cleanSnippet(bgMatch[1], 80) : null,
          childSessionId: senderSessionId || extractSessionIdFromTextOrJson(text) || null,
          preview: cleanSnippet(summaryTxt, 120),
        })
      }
      if (isInjectedHostUserMessage(d, text)) continue
      const t = Number(d.turn) || currentTurn || 1
      currentTurn = Math.max(currentTurn, t)
      const rec = ensureTurn(t, timeMs)
      const isDirectUser = d?.source?.kind === 'user'
      const userObj = {
        id: d.id ? String(d.id) : `log_u_${t}_${rec.users.length}`,
        text,
        isDirectUser,
        timeMs,
      }
      rec.users.push(userObj)
      // Detect subagent return/message notifications carried inside legacy user-turn delivery text
      if (text && srcKind !== 'agent-message' && srcKind !== 'subagent-settled') {
        const bgFinishRe = /Background subagent\s+([^\s.,:;!?()]+)\s+(finished|failed|stopped|completed)/gi
        let fm
        while ((fm = bgFinishRe.exec(text)) !== null) {
          incomingReturnRaw.push({
            turn: t,
            timeMs,
            source: 'subagent-finish-notice',
            status: fm[2],
            childAgent: cleanSnippet(fm[1], 80),
            childSessionId: senderSessionId || extractSessionIdFromTextOrJson(text) || null,
            preview: cleanSnippet(text.slice(fm.index, fm.index + 160), 120),
          })
        }
        const agentMsgRe = /Agent\s+([^\s.,:;!?()]+)\s+sent a message:/gi
        let am
        while ((am = agentMsgRe.exec(text)) !== null) {
          incomingCommRaw.push({
            turn: t,
            timeMs,
            direction: 'in',
            toolName: 'agent/message',
            targetAgent: cleanSnippet(am[1], 80),
            targetSessionId: senderSessionId || extractSessionIdFromTextOrJson(text) || null,
            preview: cleanSnippet(text.slice(am.index, am.index + 160), 120),
          })
        }
      }
      // Start a new segment within the same turn whenever a direct steering user message arrives
      // after previous user/tool/assistant activity so multi-step ACP turns stay 1:1 with chat DOM!
      const curSeg = rec.segments.length ? rec.segments[rec.segments.length - 1] : null
      if (!curSeg) {
        rec.segments.push({ user: userObj, tools: [], reasonings: [], assistants: [] })
      } else if (!curSeg.user) {
        curSeg.user = userObj
      } else if (isDirectUser && (!curSeg.user.isDirectUser || curSeg.tools.length > 0 || curSeg.reasonings.length > 0 || curSeg.assistants.length > 0)) {
        if (!curSeg.user.isDirectUser && curSeg.tools.length === 0 && curSeg.reasonings.length === 0 && curSeg.assistants.length === 0) {
          curSeg.user = userObj
        } else {
          rec.segments.push({ user: userObj, tools: [], reasonings: [], assistants: [] })
        }
      }
      continue
    }

    if (type === 'tool/call') {
      const t = Number(d.turn) || currentTurn || 1
      const rec = ensureTurn(t, timeMs)
      if (d.step != null) rec.steps.add(Number(d.step))
      const callId = d.callId ? String(d.callId) : `tc_${t}_${rec.tools.length}`
      const name = String(d.name || d.toolName || 'tool')
      const argStr = typeof d.arguments === 'string' ? d.arguments : JSON.stringify(d.arguments || '')
      const callPayload = argStr ? `${name} ${argStr}` : name
      const callBytes = Buffer.byteLength(callPayload, 'utf8')
      const toolObj = {
        callId,
        name,
        step: Number(d.step) || 0,
        callBytes,
        resultBytes: 0,
        bytes: callBytes,
        hasResult: false,
        preview: cleanSnippet(`${name}(${argStr.slice(0, 120)})`, 140),
        resultPreview: '',
        rawArgsStr: argStr,
        rawResultText: '',
        timeMs,
        resultTimeMs: 0,
      }
      rec.tools.push(toolObj)
      getCurrentSegment(rec).tools.push(toolObj)
      continue
    }

    if (type === 'tool/result') {
      const t = Number(d.turn) || currentTurn || 1
      const rec = ensureTurn(t, timeMs)
      const msg = d.message || d
      const callId = String(msg.toolCallId || msg.source?.callId || d.callId || '')
      const resText = extractMessageText(msg.content ?? d.content)
      const resBytes = Buffer.byteLength(resText || '', 'utf8')
      const matched = callId ? rec.tools.find((x) => x.callId === callId) : null
      if (matched) {
        matched.resultBytes += resBytes
        matched.bytes += resBytes
        matched.hasResult = true
        if (timeMs > (matched.resultTimeMs || 0)) matched.resultTimeMs = timeMs
        if (resText && !matched.resultPreview) matched.resultPreview = cleanSnippet(resText, 120)
        if (resText && !matched.rawResultText) matched.rawResultText = resText
      } else {
        const resObj = {
          callId: callId || `tr_${t}_${rec.tools.length}`,
          name: 'tool-result',
          step: Number(d.step) || 0,
          callBytes: 0,
          resultBytes: resBytes,
          bytes: resBytes,
          hasResult: true,
          isOrphanResult: true,
          preview: cleanSnippet(resText || 'tool result', 120),
          resultPreview: cleanSnippet(resText || 'tool result', 120),
          timeMs,
          resultTimeMs: timeMs,
        }
        rec.tools.push(resObj)
        getCurrentSegment(rec).tools.push(resObj)
      }
      continue
    }

    if (type === 'subagent/end' || type === 'subagent/result' || type === 'agent/end') {
      const t = Number(d.turn) || currentTurn || 1
      const childAgent = d.agent || d.name || d.agentName || d.childName || d.from || null
      const childSid =
        d.childSessionId ||
        d.subagentSessionId ||
        d.fromSessionId ||
        (typeof d.sessionId === 'string' && d.sessionId !== resolvedSid ? d.sessionId : null) ||
        null
      const resContent = d.result ?? d.message ?? d.summary ?? d.closingMessage ?? ''
      incomingReturnRaw.push({
        turn: t,
        timeMs,
        source: type,
        childAgent: childAgent ? cleanSnippet(String(childAgent), 80) : null,
        childSessionId: childSid ? String(childSid) : null,
        preview: cleanSnippet(typeof resContent === 'string' ? resContent : extractMessageText(resContent), 120),
      })
      continue
    }

    if (type === 'agent/inbox' || type === 'subagent/message' || type === 'agent/message') {
      const t = Number(d.turn) || currentTurn || 1
      const msgContent = d.message ?? d.content ?? d.text ?? ''
      const text = typeof msgContent === 'string' ? msgContent : extractMessageText(msgContent)
      const senderAgent = d.from || d.sender || d.senderName || d.agentName || d.sourceAgent || d.agent || null
      const senderSid =
        d.fromSessionId ||
        d.senderSessionId ||
        d.sourceSessionId ||
        d.senderId ||
        (typeof d.sessionId === 'string' && d.sessionId !== resolvedSid ? d.sessionId : null) ||
        null
      incomingCommRaw.push({
        turn: t,
        timeMs,
        direction: 'in',
        toolName: type,
        targetAgent: senderAgent ? cleanSnippet(String(senderAgent), 80) : null,
        targetSessionId: senderSid ? String(senderSid) : null,
        preview: cleanSnippet(text || '', 120),
      })
      continue
    }

    if (type === 'assistant/message') {
      const t = Number(d.turn) || currentTurn || 1
      const rec = ensureTurn(t, timeMs)
      if (d.step != null) rec.steps.add(Number(d.step))
      const msg = d.message || d
      const asstId = msg.id ? String(msg.id) : `log_a_${t}_${rec.assistants.length}`
      const reasoningBlocks = extractAssistantReasoningBlocks(msg.content)
      const seg = getCurrentSegment(rec)
      for (let rIdx = 0; rIdx < reasoningBlocks.length; rIdx++) {
        const rText = reasoningBlocks[rIdx]
        const rObj = {
          id: `${asstId}_r${rIdx}`,
          assistantId: asstId,
          step: Number(d.step) || 0,
          text: rText,
          bytes: Buffer.byteLength(rText, 'utf8'),
          timeMs,
        }
        rec.reasonings.push(rObj)
        seg.reasonings.push(rObj)
      }
      const primaryText = extractAssistantPrimaryText(msg.content)
      const anyText = primaryText || (reasoningBlocks.length === 0 ? extractMessageText(msg.content) : '')
      if (!anyText) continue
      const asstObj = {
        id: asstId,
        step: Number(d.step) || 0,
        primaryText,
        text: anyText,
        timeMs,
      }
      rec.assistants.push(asstObj)
      seg.assistants.push(asstObj)
    }
  }

  turnOrder.sort((a, b) => a - b)

  // Merge historical ACP tool calls / diffs from read-only sidecar.sqlite activity_journal
  if (sidecarPath) {
    const acpTools = loadAcpSidecarActivities(sidecarPath, resolvedSid, { refresh })
    if (acpTools.length > 0) {
      const segByAnchor = new Map()
      const allSegs = []
      for (const t of turnOrder) {
        const rec = turns.get(t)
        if (!rec) continue
        if (rec.segments.length === 0 && (rec.users.length > 0 || rec.tools.length > 0 || rec.reasonings.length > 0 || rec.assistants.length > 0)) {
          rec.segments.push({
            user: rec.users.find((u) => u.isDirectUser) || rec.users[0] || null,
            tools: rec.tools,
            reasonings: rec.reasonings,
            assistants: rec.assistants,
          })
        }
        for (const seg of rec.segments) {
          const startTime = seg.user?.timeMs || rec.startTime || 0
          const slot = { turn: t, rec, seg, startTime }
          allSegs.push(slot)
          if (seg.user?.id) segByAnchor.set(seg.user.id, slot)
        }
      }
      allSegs.sort((a, b) => a.startTime - b.startTime)

      const touchedSegs = new Set()
      for (const tool of acpTools) {
        let target = tool.anchorMessageId ? segByAnchor.get(tool.anchorMessageId) : null
        if (!target && allSegs.length > 0) {
          if (tool.timeMs > 0) {
            for (const cand of allSegs) {
              if (cand.startTime <= tool.timeMs) target = cand
              else break
            }
          }
          if (!target) target = allSegs[0]
        }
        if (!target) {
          const rec = ensureTurn(1, tool.timeMs)
          const seg = getCurrentSegment(rec)
          target = { turn: 1, rec, seg, startTime: tool.timeMs }
          allSegs.push(target)
        }
        if (target.seg.tools.some((x) => x.callId === tool.callId)) continue
        target.rec.tools.push(tool)
        target.seg.tools.push(tool)
        touchedSegs.add(target.seg)
      }
      for (const seg of touchedSegs) {
        seg.tools.sort((a, b) => (a.timeMs || 0) - (b.timeMs || 0))
      }
    }
  }

  const placements = []
  const spawnEvents = []
  const commEvents = []
  const returnEvents = []
  let prevPlacementId = null
  let autoGroupCount = 0
  let effectiveTokensSum = 0

  const pushPlacement = (entry) => {
    const item = {
      ...entry,
      parentId: prevPlacementId,
      childIds: [],
      source: 'session-log',
      isOnActivePath: true,
      inActiveModelView: true,
      isForkPoint: false,
      isBranchHead: false,
      isCursor: false,
      pinned: false,
      hasPinnedDescendant: false,
      omitted: false,
      folded: false,
      foldedCount: 0,
      isLegacyFold: false,
      isFoldedItem: false,
    }
    if (prevPlacementId) {
      const prev = placements[placements.length - 1]
      if (prev) prev.childIds.push(item.id)
    }
    placements.push(item)
    prevPlacementId = item.id
    effectiveTokensSum += item.effectiveTokens
  }

  for (const t of turnOrder) {
    const rec = turns.get(t)
    if (!rec) continue
    const hasContent = rec.users.length > 0 || rec.tools.length > 0 || rec.reasonings.length > 0 || rec.assistants.length > 0
    if (!hasContent) continue

    const segments = rec.segments.length > 0
      ? rec.segments
      : [{
          user: rec.users.find((u) => u.isDirectUser) || rec.users[0] || null,
          tools: rec.tools,
          reasonings: rec.reasonings,
          assistants: rec.assistants,
        }]
    const multiSeg = segments.length > 1

    for (let segIdx = 0; segIdx < segments.length; segIdx++) {
      const seg = segments[segIdx]
      const segSuffix = multiSeg && segIdx > 0 ? `_s${segIdx}` : ''
      const segReasonings = Array.isArray(seg.reasonings) ? seg.reasonings : []

      // 1. User message node (preserves steering user messages inside multi-step ACP turns!)
      const chosenUser = seg.user
      if (chosenUser) {
        const bytes = Buffer.byteLength(chosenUser.text, 'utf8')
        const tokens = estimateTokens(bytes, 0, 0)
        const pid = `log_t${t}_user${segSuffix}`
        pushPlacement({
          id: pid,
          placementId: pid,
          nodeId: chosenUser.id,
          messageId: chosenUser.id,
          slotId: null,
          turn: t,
          step: segIdx + 1,
          kind: 'user',
          type: 'user',
          semanticKind: 'node',
          containerKind: null,
          isGroup: false,
          isAutoGroup: false,
          isCompressionGroup: false,
          autoGroup: null,
          compression: null,
          summaryChild: null,
          containerChildren: [],
          memberCount: 0,
          frozenCount: 0,
          retainedCount: 0,
          deepFrozenCount: 0,
          role: 'user',
          model: hd.model || null,
          title: `Turn ${t} · ${cleanSnippet(chosenUser.text, 44)}`,
          summary: cleanSnippet(chosenUser.text, 180),
          label: '',
          tokens,
          effectiveTokens: tokens,
          totalTokens: tokens,
          estimatedTokens: tokens,
          subtreeStats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
          createdAt: chosenUser.timeMs || rec.startTime || 0,
        })
      }

      // 2. Compact auto-group node for tool calls (split into tool-call input + tool-result output) & reasoning blocks
      const MAX_STEP_GAP_MS = 15 * 60 * 1000
      const userTimeMs = seg.user?.timeMs || rec.startTime || 0
      const withPrimaryAssts = seg.assistants.filter((a) => a.primaryText)
      const chosenAsst = seg.assistants.length > 0
        ? (withPrimaryAssts.length > 0 ? withPrimaryAssts[withPrimaryAssts.length - 1] : seg.assistants[seg.assistants.length - 1])
        : null
      const chosenAsstText = chosenAsst ? (chosenAsst.primaryText || chosenAsst.text) : ''
      const chosenAsstBytes = chosenAsst ? Buffer.byteLength(chosenAsstText, 'utf8') : 0

      let lastToolsEndMs = 0
      let asstAllocatedDurationMs = null
      if (seg.tools.length > 0 || segReasonings.length > 0) {
        autoGroupCount += 1
        const pid = `log_t${t}_tools${segSuffix}`
        const firstToolMs = seg.tools[0]?.timeMs || segReasonings[0]?.timeMs || userTimeMs || rec.startTime || 0
        const firstAsstMs = seg.assistants.length > 0 ? (seg.assistants[0]?.timeMs || 0) : 0
        let groupTokens = 0
        const processChildren = []
        const batchInitialAnchorMs = userTimeMs || rec.startTime || 0
        const toolBatchInput = seg.tools.map((tc) => ({
          step: tc.step,
          timeMs: tc.timeMs || firstToolMs || 0,
          resultTimeMs: tc.resultTimeMs || 0,
          callTokens: estimateTokens(tc.callBytes ?? tc.bytes ?? 0, 0, 0),
          isOrphanResult: Boolean(tc.isOrphanResult),
        }))
        const allocatedCallDurs = allocateToolCallBatchDurations(toolBatchInput, batchInitialAnchorMs, MAX_STEP_GAP_MS)

        for (let idx = 0; idx < seg.tools.length; idx++) {
          const tc = seg.tools[idx]
          const tcStart = tc.timeMs || firstToolMs || 0
          const nextToolMs = seg.tools[idx + 1]?.timeMs || 0
          const tcEnd = tc.resultTimeMs && tc.resultTimeMs > tcStart
            ? tc.resultTimeMs
            : (nextToolMs > tcStart ? nextToolMs : (firstAsstMs > tcStart ? firstAsstMs : (rec.endTime > tcStart ? rec.endTime : 0)))
          if (tcEnd > lastToolsEndMs) lastToolsEndMs = tcEnd
          else if (tcStart > lastToolsEndMs) lastToolsEndMs = tcStart

          if (!tc.isOrphanResult) {
            const lineage = extractLineageFromToolCall({
              name: tc.name,
              argsRaw: tc.rawArgsStr,
              resultText: tc.rawResultText || tc.resultPreview,
              placementId: pid,
              turn: t,
              timeMs: tcStart,
            })
            if (lineage.spawn) spawnEvents.push(lineage.spawn)
            if (lineage.comm) commEvents.push(lineage.comm)
            if (lineage.ret) returnEvents.push(lineage.ret)

            const callTok = toolBatchInput[idx].callTokens
            const callDurMs = allocatedCallDurs[idx]
            groupTokens += callTok
            processChildren.push({
              key: `p:${pid}/tool_${idx}/call`,
              placementId: pid,
              nodeId: tc.callId,
              callId: tc.callId,
              slotId: `tool_${idx}_call`,
              position: processChildren.length,
              kind: 'tool-call',
              semanticKind: 'node',
              containerKind: null,
              title: tc.name,
              summary: tc.preview,
              role: 'assistant',
              turn: t,
              step: tc.step,
              pinned: false,
              frozen: false,
              slotRole: 'member',
              autoGroup: null,
              compression: null,
              summaryChild: null,
              children: [],
              memberCount: 0,
              frozenCount: 0,
              retainedCount: 0,
              deepFrozenCount: 0,
              effectiveTokens: callTok,
              totalTokens: callTok,
              hasPinnedDescendant: false,
              stats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
              createdAt: tcStart,
              durationMs: callDurMs,
            })
          }

          if (tc.hasResult || (tc.resultBytes || 0) > 0 || tc.resultPreview || tc.isOrphanResult) {
            const resTok = estimateTokens(tc.resultBytes || 0, 0, 0)
            const execDt = tc.resultTimeMs && tcStart > 0 && tc.resultTimeMs > tcStart
              ? tc.resultTimeMs - tcStart
              : 0
            const execDurMs = execDt > 0 && execDt <= MAX_STEP_GAP_MS ? execDt : null
            groupTokens += resTok
            processChildren.push({
              key: `p:${pid}/tool_${idx}/result`,
              placementId: pid,
              nodeId: tc.callId,
              callId: tc.callId,
              slotId: `tool_${idx}_result`,
              position: processChildren.length,
              kind: 'tool-result',
              semanticKind: 'node',
              containerKind: null,
              title: tc.name,
              summary: tc.resultPreview || tc.preview,
              role: 'tool',
              turn: t,
              step: tc.step,
              pinned: false,
              frozen: false,
              slotRole: 'member',
              autoGroup: null,
              compression: null,
              summaryChild: null,
              children: [],
              memberCount: 0,
              frozenCount: 0,
              retainedCount: 0,
              deepFrozenCount: 0,
              effectiveTokens: resTok,
              totalTokens: resTok,
              hasPinnedDescendant: false,
              stats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
              createdAt: tc.resultTimeMs || tcStart,
              durationMs: execDurMs,
            })
          }
        }

        // Emit reasoning blocks inside the process auto-group before final assistant text
        let reasoningDurSumMs = 0
        if (segReasonings.length > 0) {
          const tailAnchorEnd = chosenAsst?.timeMs || segReasonings[segReasonings.length - 1]?.timeMs || rec.endTime || 0
          const tailBaseStart = lastToolsEndMs > 0 ? lastToolsEndMs : (userTimeMs || rec.startTime || 0)
          const rawTailSpan = tailAnchorEnd > tailBaseStart ? tailAnchorEnd - tailBaseStart : 0
          const tailSpanMs = rawTailSpan >= 50 && rawTailSpan <= MAX_STEP_GAP_MS ? rawTailSpan : 0
          const totalReasoningBytes = segReasonings.reduce((acc, r) => acc + (r.bytes || 0), 0)
          const totalTailBytes = totalReasoningBytes + chosenAsstBytes

          if (tailSpanMs > 0 && totalTailBytes > 0 && chosenAsstBytes > 0) {
            const allocAsst = Math.round((tailSpanMs * chosenAsstBytes) / totalTailBytes)
            asstAllocatedDurationMs = allocAsst >= 50 ? allocAsst : null
          }

          for (let rIdx = 0; rIdx < segReasonings.length; rIdx++) {
            const rb = segReasonings[rIdx]
            const rTok = estimateTokens(rb.bytes || 0, 0, 0)
            let rDurMs = null
            if (tailSpanMs > 0 && totalTailBytes > 0 && (rb.bytes || 0) > 0) {
              const alloc = Math.round((tailSpanMs * rb.bytes) / totalTailBytes)
              if (alloc >= 50) rDurMs = alloc
            }
            if (rDurMs != null) reasoningDurSumMs += rDurMs
            groupTokens += rTok
            processChildren.push({
              key: `p:${pid}/reasoning_${rIdx}`,
              placementId: pid,
              nodeId: rb.id,
              slotId: `reasoning_${rIdx}`,
              position: processChildren.length,
              kind: 'reasoning',
              semanticKind: 'node',
              containerKind: null,
              title: `思考 · ${cleanSnippet(rb.text, 40)}`,
              summary: cleanSnippet(rb.text, 180),
              role: 'assistant',
              turn: t,
              step: rb.step,
              pinned: false,
              frozen: false,
              slotRole: 'member',
              autoGroup: null,
              compression: null,
              summaryChild: null,
              children: [],
              memberCount: 0,
              frozenCount: 0,
              retainedCount: 0,
              deepFrozenCount: 0,
              effectiveTokens: rTok,
              totalTokens: rTok,
              hasPinnedDescendant: false,
              stats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
              createdAt: rb.timeMs || cursorTimeMs || firstToolMs,
              durationMs: rDurMs,
            })
          }
        }

        let maxToolEndMs = firstToolMs
        for (const tc of seg.tools) {
          const endCand = Math.max(tc.resultTimeMs || 0, tc.timeMs || 0)
          if (endCand > maxToolEndMs) maxToolEndMs = endCand
        }
        const toolsEndCandidate = maxToolEndMs > firstToolMs
          ? maxToolEndMs
          : (firstAsstMs > firstToolMs ? firstAsstMs : (rec.endTime > firstToolMs ? rec.endTime : 0))
        if (toolsEndCandidate > lastToolsEndMs) lastToolsEndMs = toolsEndCandidate
        let durationMs = 0
        if (seg.tools.length > 0) {
          durationMs = toolsEndCandidate > firstToolMs
            ? toolsEndCandidate - firstToolMs
            : (rec.endTime && rec.startTime && rec.endTime >= rec.startTime ? rec.endTime - rec.startTime : 0)
        } else if (reasoningDurSumMs > 0) {
          durationMs = reasoningDurSumMs
        }

        const uniqueToolNames = [...new Set(seg.tools.map((x) => x.name))].slice(0, 4).join(', ')
        const groupTitle = seg.tools.length > 0 && segReasonings.length > 0
          ? `Turn ${t} 过程组 · ${seg.tools.length} 工具 / ${segReasonings.length} 思考`
          : seg.tools.length > 0
            ? `Turn ${t} 过程组 · ${seg.tools.length} 次工具`
            : `Turn ${t} 思考过程 · ${segReasonings.length} 段`
        const groupSummary = seg.tools.length > 0
          ? (uniqueToolNames ? `工具调用：${uniqueToolNames}（共 ${seg.tools.length} 次）` : `共 ${seg.tools.length} 次工具调用`)
          : cleanSnippet(segReasonings[0]?.text || '思考过程', 160)

        pushPlacement({
          id: pid,
          placementId: pid,
          nodeId: `n_${pid}`,
          messageId: null,
          slotId: null,
          turn: t,
          step: segIdx + 1,
          kind: 'container',
          type: 'container',
          semanticKind: 'auto-group',
          containerKind: 'auto-group',
          isGroup: true,
          isAutoGroup: true,
          isCompressionGroup: false,
          autoGroup: {
            kind: 'turn-process',
            turn: t,
            toolCount: seg.tools.length,
            reasoningCount: segReasonings.length,
            stepCount: Math.max(1, rec.steps.size),
            durationMs,
          },
          compression: null,
          summaryChild: null,
          containerChildren: processChildren,
          memberCount: processChildren.length,
          frozenCount: 0,
          retainedCount: processChildren.length,
          deepFrozenCount: 0,
          role: 'assistant',
          model: hd.model || null,
          title: groupTitle,
          summary: groupSummary,
          label: '',
          tokens: groupTokens,
          effectiveTokens: groupTokens,
          totalTokens: groupTokens,
          estimatedTokens: groupTokens,
          subtreeStats: { manualGroups: 0, autoGroups: 1, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
          createdAt: firstToolMs,
          durationMs: durationMs > 0 ? durationMs : null,
        })
      }

      // 3. Assistant final reply node for this segment
      if (chosenAsst) {
        const text = chosenAsstText
        const bytes = chosenAsstBytes
        const tokens = estimateTokens(bytes, 0, 0)
        const pid = `log_t${t}_assistant${segSuffix}`
        const asstEndMs = chosenAsst.timeMs || rec.endTime || rec.startTime || 0
        const asstStartMs = lastToolsEndMs > 0 && asstEndMs > lastToolsEndMs
          ? lastToolsEndMs
          : (userTimeMs > 0 && asstEndMs > userTimeMs ? userTimeMs : (rec.startTime > 0 && asstEndMs > rec.startTime ? rec.startTime : 0))
        const asstDurationMs = asstAllocatedDurationMs != null
          ? asstAllocatedDurationMs
          : (asstStartMs > 0 && asstEndMs > asstStartMs ? (asstEndMs - asstStartMs) : null)
        pushPlacement({
          id: pid,
          placementId: pid,
          nodeId: chosenAsst.id,
          messageId: chosenAsst.id,
          slotId: null,
          turn: t,
          step: chosenAsst.step || (segIdx + 1),
          kind: 'assistant',
          type: 'assistant',
          semanticKind: 'node',
          containerKind: null,
          isGroup: false,
          isAutoGroup: false,
          isCompressionGroup: false,
          autoGroup: null,
          compression: null,
          summaryChild: null,
          containerChildren: [],
          memberCount: 0,
          frozenCount: 0,
          retainedCount: 0,
          deepFrozenCount: 0,
          role: 'assistant',
          model: hd.model || null,
          title: `Turn ${t} 回复 · ${cleanSnippet(text, 40)}`,
          summary: cleanSnippet(text, 180),
          label: '',
          tokens,
          effectiveTokens: tokens,
          totalTokens: tokens,
          estimatedTokens: tokens,
          subtreeStats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
          createdAt: asstEndMs,
          durationMs: asstDurationMs,
        })
      }
    }
  }

  const resolveIncomingPlacementId = (ev, fallbackLast = false) => {
    if (placements.length === 0) return null
    const hasTs = Number.isFinite(ev.timeMs) && ev.timeMs > 0
    // Strictly causal attachment: when arrival time is known, ONLY attach to a placement
    // with valid timestamp createdAt >= ev.timeMs (never attach backwards into the past
    // or to an untimestamped/earlier atom; leave pending tail events unattached as null).
    if (hasTs) {
      if (ev.turn > 0) {
        const causalInTurn = placements.find(
          (p) => p.turn === ev.turn && p.createdAt > 0 && p.createdAt >= ev.timeMs,
        )
        if (causalInTurn) return causalInTurn.id
      }
      const firstAtOrAfter = placements.find((p) => p.createdAt > 0 && p.createdAt >= ev.timeMs)
      return firstAtOrAfter ? firstAtOrAfter.id : null
    }
    if (ev.turn > 0) {
      const byExactTurn = placements.find((p) => p.turn === ev.turn)
      if (byExactTurn) return byExactTurn.id
      const firstAfterTurn = placements.find((p) => p.turn > ev.turn)
      if (firstAfterTurn) return firstAfterTurn.id
    }
    return fallbackLast ? placements[placements.length - 1].id : null
  }

  // Attach incoming inter-agent comm events to the receiving turn/placement (causally >= arrival)
  for (const inc of incomingCommRaw) {
    const matchedPid = resolveIncomingPlacementId(inc, false)
    commEvents.push({
      placementId: matchedPid,
      turn: inc.turn,
      timeMs: inc.timeMs,
      direction: 'in',
      toolName: inc.toolName,
      targetAgent: inc.targetAgent,
      targetSessionId: inc.targetSessionId,
      peerSessionId: inc.targetSessionId || null,
      peerName: inc.targetAgent || null,
      preview: inc.preview,
    })
  }

  // Attach subagent return/completion events to the receiving turn/placement (causally >= settlement)
  for (const ret of incomingReturnRaw) {
    const matchedPid = resolveIncomingPlacementId(ret, true)
    returnEvents.push({
      placementId: matchedPid,
      turn: ret.turn,
      timeMs: ret.timeMs,
      source: ret.source,
      status: ret.status || 'finished',
      childName: ret.childAgent,
      childAgent: ret.childAgent,
      childSessionId: ret.childSessionId,
      peerSessionId: ret.childSessionId || null,
      peerName: ret.childAgent || null,
      preview: ret.preview,
    })
  }

  stampCanonicalTimelineEvents(resolvedSid, spawnEvents, commEvents, returnEvents)

  const forkMeta = applyForkInheritedMetadata(placements, {
    isSeeded,
    createdAtMs,
    parentSessionId,
  })

  let activeCursorPlacementId = null
  if (placements.length > 0) {
    const last = placements[placements.length - 1]
    last.isCursor = true
    last.isBranchHead = true
    activeCursorPlacementId = last.id
  }

  const realTurnCount = turnOrder.filter((t) => {
    const r = turns.get(t)
    return r && (r.users.length > 0 || r.tools.length > 0 || r.reasonings.length > 0 || r.assistants.length > 0)
  }).length

  const summary = {
    ...EMPTY_CONTEXT_SUMMARY,
    placementCount: placements.length,
    nodeCount: placements.length,
    turnCount: realTurnCount,
    branchCount: placements.length > 0 ? 1 : 0,
    groupCount: autoGroupCount,
    autoGroupCount,
    effectiveTokens: effectiveTokensSum,
    totalTokens: effectiveTokensSum,
    activeCursorPlacementId,
    activeCursorKind: activeCursorPlacementId ? 'placement' : 'empty',
    activeViewCount: placements.length,
    source: 'session-log',
  }

  const branchHeads = activeCursorPlacementId ? [activeCursorPlacementId] : []
  const materialization = computeBranchMaterialization(placements, activeCursorPlacementId)

  const parsed = {
    sessionId: resolvedSid,
    hasContextTree: placements.length > 0,
    hasTimeline: placements.length > 0,
    source: 'session-log',
    title: sessionTitle || resolvedSid,
    revision: Math.round(st.mtimeMs),
    projectRoot,
    activeCursor: activeCursorPlacementId
      ? { kind: 'placement', placementId: activeCursorPlacementId, sliceId: null }
      : { kind: 'empty', placementId: null, sliceId: null },
    activeCursorPlacementId,
    branchHeads,
    materialization,
    forkMeta,
    spawnEvents,
    commEvents,
    returnEvents,
    placements,
    summary,
  }

  sessionLogTreeCache.set(cacheKey, { stamp: stamp(st), sidecarSig, parsed })
  return parsed
}

function findSessionOnDisk(sid) {
  if (!sid || sid.includes('/') || sid.includes('\\') || sid.includes('..')) return null
  const sessionsRoot = path.join(getHome(), 'sessions')
  for (const wsDir of listSubdirs(sessionsRoot)) {
    const direct = path.join(wsDir, sid)
    const directFile = findSessionFile(direct)
    if (directFile) {
      const parsed = readSessionHeader(directFile, sid)
      if (parsed?.cwd) return parsed.cwd
    }
    for (const groupDir of listSubdirs(wsDir)) {
      const nested = path.join(groupDir, sid)
      const nestedFile = findSessionFile(nested)
      if (nestedFile) {
        const parsed = readSessionHeader(nestedFile, sid)
        if (parsed?.cwd) return parsed.cwd
      }
    }
  }
  const sqlitePath = resolveContextSqlitePath(sid)
  if (sqlitePath) {
    let db
    try {
      const { DatabaseSync } = require('node:sqlite')
      db = new DatabaseSync(sqlitePath, { readOnly: true })
      const row = db.prepare('select project_root from workspace_meta limit 1').get()
      if (row?.project_root && String(row.project_root).trim()) {
        return String(row.project_root).trim()
      }
    } catch {} finally {
      try { db?.close() } catch {}
    }
  }
  return null
}

/**
 * List known workspaces across runtime registry and on-disk $DSH_HOME/sessions.
 * Purely read-only and cached briefly for responsive dropdown switching.
 */
export function listWorkspaces({ ctx = null, rootCtx = null, refresh = false } = {}) {

  const byPath = new Map()
  const upsert = (wsPath, patch = {}) => {
    const clean = typeof wsPath === 'string' ? wsPath.trim() : ''
    if (!clean) return
    const prev = byPath.get(clean) || {
      path: clean,
      name: path.basename(clean) || clean,
      sessionCount: 0,
      updatedAt: 0,
    }
    byPath.set(clean, {
      ...prev,
      name: patch.name || prev.name || path.basename(clean) || clean,
      sessionCount: Math.max(prev.sessionCount, Number(patch.sessionCount) || 0),
      updatedAt: Math.max(prev.updatedAt, Number(patch.updatedAt) || 0),
    })
  }

  // 1. Runtime workspaceRegistry
  for (const c of [ctx, rootCtx]) {
    if (!c) continue
    const wsReg = getService(c, 'workspaceRegistry')
    if (wsReg) {
      for (const ws of iterateCollection(wsReg)) {
        if (ws?.path) {
          upsert(String(ws.path), {
            name: ws.name || path.basename(String(ws.path)),
            sessionCount: Array.isArray(ws.sessionIds) ? ws.sessionIds.length : 0,
            updatedAt: Number(ws.updatedAt) || 0,
          })
        }
      }
    }
  }

  // 2. Scan $DSH_HOME/sessions/* directories (lightweight stat + sample 1 file for real cwd)
  const sessionsRoot = path.join(getHome(), 'sessions')
  for (const wsDir of listSubdirs(sessionsRoot)) {
    const sessionFiles = []
    const sample = dir => {
      for (const name of ['session.v4.jsonl.zstd', 'session.jsonl.zstd']) {
        const file = dir + path.sep + name
        try {
          const st = fs.statSync(file, { throwIfNoEntry: false })
          if (!st) continue
          const item = { file, id: path.basename(dir), mtimeMs: st.mtimeMs }
          sessionFiles.push(item)
          return true
        } catch {}
      }
      return false
    }
    for (const entryDir of listSubdirs(wsDir)) {
      if (!sample(entryDir)) {
        for (const nestedDir of listSubdirs(entryDir)) sample(nestedDir)
      }
    }
    if (sessionFiles.length === 0) continue

    sessionFiles.sort((a, b) => b.mtimeMs - a.mtimeMs)
    let resolvedCwd = ''
    // Inspect up to 3 most-recent files to determine real cwd
    for (let i = 0; i < Math.min(3, sessionFiles.length); i++) {
      const parsed = readSessionHeader(sessionFiles[i].file, sessionFiles[i].id)
      if (parsed?.cwd) {
        resolvedCwd = parsed.cwd
        break
      }
    }
    if (!resolvedCwd) continue
    upsert(resolvedCwd, {
      sessionCount: sessionFiles.length,
      updatedAt: Math.round(sessionFiles[0].mtimeMs),
    })
  }

  const list = [...byPath.values()].sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return b.sessionCount - a.sessionCount
  })

  const key = JSON.stringify(list)
  if (key === workspacesCache?.key) return workspacesCache.value
  workspacesCache = { key, value: list }
  return list
}

export function resolveWorkspace({ workspace, activeSessionId, ctx, rootCtx } = {}) {
  if (typeof workspace === 'string' && workspace.trim()) {
    return workspace.trim()
  }

  const sid = typeof activeSessionId === 'string' ? activeSessionId.trim() : ''
  if (sid) {
    // 1. Runtime ctx lookup (agents -> workspaceRegistry -> sessions)
    for (const c of [ctx, rootCtx]) {
      if (!c) continue
      const agents = getService(c, 'agents')
      const cwdFromAgents = lookupCwdInCollection(agents, sid)
      if (cwdFromAgents) return cwdFromAgents

      const wsReg = getService(c, 'workspaceRegistry')
      if (wsReg) {
        for (const ws of iterateCollection(wsReg)) {
          if (ws?.path && Array.isArray(ws.sessionIds) && ws.sessionIds.includes(sid)) {
            return String(ws.path).trim()
          }
        }
      }

      const sessions = getService(c, 'sessions')
      const cwdFromSessions = lookupCwdInCollection(sessions, sid)
      if (cwdFromSessions) return cwdFromSessions
    }

    // Consult the log again: a session may have moved since the last scan.
    const file = resolveSessionLogFile(sid)
    const diskCwd = (file && readSessionHeader(file, sid)?.cwd) || findSessionOnDisk(sid)
    if (diskCwd) return diskCwd
  }

  // 4. Fallback: pick the most recently active workspace with sessions instead of blind process.cwd()
  const known = listWorkspaces({ ctx, rootCtx })
  if (known.length > 0) {
    const withSessions = known.find((w) => w.sessionCount > 0)
    return (withSessions || known[0]).path
  }

  return process.cwd()
}

/* ============================================================================
   P5R5 CONTEXTOS SQLITE PARSER (STRICTLY READ-ONLY)
   Reads:
   - workspace_meta (active_cursor_json, revision, project_root, lineage_json)
   - placements (branching, omitted, slot_id, label)
   - nodes (kind, title, inline_text, pinned, auto_group_json, compression_json,
            has_children_array, message_role, trigger_flag, model_json, origin_json)
   - container_children (ordered by position, preserving slot_id; supports reuse)
   - node_body_files (accurate byte_size for token estimation)
   - branch_heads, active_view_meta, active_view_cache
   - Legacy folds / placement_folded_ids fallback (only if rows exist)
   ============================================================================ */

export function parseContextSqliteFile(sqlitePath, sessionId = '', { refresh = false, includeToolTimings = false, logFile = null, homeDir = getHome(), summaryOnly = false } = {}) {
  if (!sqlitePath || !fs.existsSync(sqlitePath)) {
    return {
      sessionId,
      hasContextTree: false,
      hasTimeline: false,
      source: 'empty',
      activeCursor: { kind: 'empty', placementId: null, sliceId: null },
      activeCursorPlacementId: null,
      branchHeads: [],
      materialization: computeBranchMaterialization([], null),
      revision: 0,
      projectRoot: null,
      placements: [],
      summary: { ...EMPTY_CONTEXT_SUMMARY },
    }
  }

  const timingFile = logFile || (includeToolTimings && sessionId ? resolveSessionLogFile(sessionId, homeDir) : null)
  const main = sqliteFileSignature(sqlitePath)
  const sig = main && `${main}:${fileSignature(timingFile)}`
  const cacheKey = JSON.stringify([sqlitePath, timingFile])
  const cached = sig ? contextTreeCache.get(cacheKey) : null
  if (cached && cached.sig === sig && [...cached.bodies].every(([file, value]) => fileSignature(file) === value)) {
    return sessionId && cached.parsed.sessionId !== sessionId
      ? { ...cached.parsed, sessionId }
      : cached.parsed
  }

  let db
  try {
    const { DatabaseSync } = require('node:sqlite')
    db = new DatabaseSync(sqlitePath, { readOnly: true })
    db.exec('BEGIN')
    const tableSet = new Set(
      db.prepare("select name from sqlite_master where type = 'table'").all().map((r) => r.name),
    )

    if (!tableSet.has('placements')) {
      return {
        sessionId,
        hasContextTree: false,
        activeCursor: { kind: 'empty', placementId: null, sliceId: null },
        activeCursorPlacementId: null,
        branchHeads: [],
        materialization: computeBranchMaterialization([], null),
        revision: 0,
        projectRoot: null,
        placements: [],
        summary: { ...EMPTY_CONTEXT_SUMMARY },
      }
    }

    const hasNodes = tableSet.has('nodes')
    const hasContainerChildren = tableSet.has('container_children')
    const hasBodyFiles = tableSet.has('node_body_files')

function isMissingSchemaError(err) {
  const msg = err instanceof Error ? err.message : String(err || '')
  return /no such (?:table|column):/i.test(msg)
}

function queryLegacyTable(tableName, fn) {
  try {
    return fn()
  } catch (err) {
    if (isMissingSchemaError(err)) return undefined
    throw err
  }
}

    // 1. workspace_meta
    let activeCursor = { kind: 'empty', placementId: null, sliceId: null }
    let revision = 0
    let projectRoot = null
    let workspaceTitle = ''
    if (tableSet.has('workspace_meta')) {
      queryLegacyTable('workspace_meta', () => {
        const meta = db.prepare('select * from workspace_meta limit 1').get()
        if (meta) {
          revision = Number(meta.revision) || 0
          projectRoot = meta.project_root ? String(meta.project_root) : null
          workspaceTitle = meta.title ? String(meta.title) : ''
          const parsedCursor = safeJsonParse(meta.active_cursor_json)
          if (parsedCursor && typeof parsedCursor === 'object') {
            activeCursor = {
              kind: parsedCursor.kind || (parsedCursor.placementId ? 'placement' : 'empty'),
              placementId: parsedCursor.placementId ? String(parsedCursor.placementId) : null,
              sliceId: parsedCursor.sliceId ? String(parsedCursor.sliceId) : null,
            }
          }
        }
      })
    }

    const activeCursorPlacementId = activeCursor.kind === 'placement' ? activeCursor.placementId : null

    // 2. branch_heads
    const branchHeadSet = new Set()
    if (tableSet.has('branch_heads')) {
      queryLegacyTable('branch_heads', () => {
        for (const r of db.prepare('select * from branch_heads').all()) {
          const tip = r.tip_placement_id ?? r.placement_id ?? r.id
          if (tip != null) branchHeadSet.add(String(tip))
        }
      })
    }

    // 3. active_view_cache (verify active model entries for current cursor)
    const activeViewPlacementSet = new Set()
    let activeViewCount = 0
    if (tableSet.has('active_view_cache') && activeCursorPlacementId) {
      queryLegacyTable('active_view_cache', () => {
        const expectedKey = `v3:placement:${activeCursorPlacementId}`
        const avRows = db
          .prepare('select placement_id, node_id, entry_kind from active_view_cache where cache_key = ? order by position asc')
          .all(expectedKey)
        if (avRows.length > 0) {
          activeViewCount = avRows.length
          for (const r of avRows) {
            if (r.placement_id != null) activeViewPlacementSet.add(String(r.placement_id))
          }
        }
      })
    }

    // 4. Legacy folds / placement_folded_ids (backward compat only)
    const legacyFoldedItemSet = new Set()
    const legacyFoldedChildrenCount = new Map()
    if (tableSet.has('placement_folded_ids')) {
      queryLegacyTable('placement_folded_ids', () => {
        for (const r of db.prepare('select placement_id, folded_placement_id from placement_folded_ids').all()) {
          const pid = String(r.placement_id)
          const fid = String(r.folded_placement_id)
          legacyFoldedItemSet.add(fid)
          legacyFoldedChildrenCount.set(pid, (legacyFoldedChildrenCount.get(pid) || 0) + 1)
        }
      })
    }
    const legacyFoldSummaryNodeIds = new Set()
    let legacyFoldCount = 0
    if (tableSet.has('folds')) {
      queryLegacyTable('folds', () => {
        const foldRows = db.prepare('select id, summary_node_id from folds').all()
        legacyFoldCount = foldRows.length
        for (const r of foldRows) {
          if (r.summary_node_id != null) legacyFoldSummaryNodeIds.add(String(r.summary_node_id))
        }
      })
    }

    // 5. Load body byte sizes
    const bodyBytesByNode = new Map()
    if (hasBodyFiles) {
      queryLegacyTable('node_body_files', () => {
        for (const r of db.prepare('select node_id, byte_size from node_body_files').all()) {
          bodyBytesByNode.set(String(r.node_id), Number(r.byte_size) || 0)
        }
      })
    }

    // 6. Load all nodes (handling both v4 P5R5 columns and older schemas gracefully)
    const nodesById = new Map()
    if (hasNodes) {
      const nodeCols = new Set(db.prepare('pragma table_info(nodes)').all().map((r) => r.name))
      const sel = [
        'id',
        'kind',
        'title',
        'body_file',
        "substr(coalesce(inline_text, ''), 1, 240) as inline_preview",
        "length(coalesce(inline_text, '')) as inline_len",
        nodeCols.has('pinned') ? 'pinned' : '0 as pinned',
        nodeCols.has('auto_group_json') ? 'auto_group_json' : 'null as auto_group_json',
        nodeCols.has('compression_json') ? 'compression_json' : 'null as compression_json',
        nodeCols.has('has_children_array') ? 'has_children_array' : '0 as has_children_array',
        nodeCols.has('message_role') ? 'message_role' : 'null as message_role',
        nodeCols.has('trigger_flag') ? 'trigger_flag' : '0 as trigger_flag',
        nodeCols.has('model_json') ? 'model_json' : 'null as model_json',
        nodeCols.has('origin_json') ? 'origin_json' : 'null as origin_json',
        nodeCols.has('message_source_json') ? 'message_source_json' : 'null as message_source_json',
        nodeCols.has('created_at') ? 'created_at' : '0 as created_at',
        nodeCols.has('updated_at') ? 'updated_at' : '0 as updated_at',
      ]
      for (const r of db.prepare(`select ${sel.join(', ')} from nodes`).all()) {
        const id = String(r.id)
        const autoGroup = safeJsonParse(r.auto_group_json)
        const compression = safeJsonParse(r.compression_json)
        const model = safeJsonParse(r.model_json)
        const origin = safeJsonParse(r.origin_json)
        const messageSource = safeJsonParse(r.message_source_json)
        const bodyBytes = bodyBytesByNode.get(id) || 0
        const inlineLen = Number(r.inline_len) || 0
        const ownTokens = estimateTokens(bodyBytes, inlineLen, 0)
        const parsedTurn =
          (Number.isFinite(Number(origin?.turn)) && Number(origin.turn) > 0 ? Number(origin.turn) : null) ??
          (Number.isFinite(Number(autoGroup?.turn)) && Number(autoGroup.turn) > 0 ? Number(autoGroup.turn) : null) ??
          (Number.isFinite(Number(messageSource?.turn)) && Number(messageSource.turn) > 0 ? Number(messageSource.turn) : null)
        const parsedStep =
          (Number.isFinite(Number(origin?.step)) && Number(origin.step) > 0 ? Number(origin.step) : null)
        const parsedMessageId =
          (origin?.messageId ? String(origin.messageId) : null) ??
          (messageSource?.messageId ? String(messageSource.messageId) : null)
        nodesById.set(id, {
          id,
          kind: String(r.kind || 'node'),
          title: r.title ? String(r.title).trim() : '',
          bodyFile: r.body_file ? String(r.body_file) : null,
          inlinePreview: r.inline_preview ? String(r.inline_preview).replace(/\s+/g, ' ').trim() : '',
          inlineLen,
          bodyBytes,
          ownTokens,
          pinned: Boolean(r.pinned),
          autoGroup: autoGroup && typeof autoGroup === 'object' ? autoGroup : null,
          compression:
            compression && typeof compression === 'object' && compression.summarySlotId
              ? {
                  summarySlotId: String(compression.summarySlotId),
                  frozenSlotIds: Array.isArray(compression.frozenSlotIds)
                    ? compression.frozenSlotIds.map(String)
                    : [],
                }
              : null,
          hasChildrenArray: Boolean(r.has_children_array),
          role: r.message_role ? String(r.message_role) : null,
          trigger: Boolean(r.trigger_flag),
          model: model && typeof model === 'object' ? model : null,
          origin: origin && typeof origin === 'object' ? origin : null,
          messageSource: messageSource && typeof messageSource === 'object' ? messageSource : null,
          turn: parsedTurn,
          step: parsedStep,
          messageId: parsedMessageId,
          createdAt: Number(r.created_at) || 0,
          updatedAt: Number(r.updated_at) || 0,
        })
      }
    }

    // 7. Load container_children ordered by position (preserving slot_id!)
    const childrenByContainer = new Map()
    if (hasContainerChildren) {
      queryLegacyTable('container_children', () => {
        for (const r of db
          .prepare('select container_id, position, child_id, slot_id from container_children order by container_id asc, position asc')
          .all()) {
          const cid = String(r.container_id)
          if (!childrenByContainer.has(cid)) childrenByContainer.set(cid, [])
          childrenByContainer.get(cid).push({
            position: Number(r.position) || 0,
            childId: String(r.child_id),
            slotId: r.slot_id != null ? String(r.slot_id) : null,
          })
        }
      })
    }

    // Build recursive container subtree for a node, keeping slot identity distinct
    // (the same nodeId may appear in multiple slots, so pathKey uses slotId/position).
    const MAX_CONTAINER_DEPTH = 12
    const bodies = new Map()
    const wsDir = path.dirname(sqlitePath)
    const sqliteSpawnEvents = []
    const sqliteCommEvents = []
    const sqliteReturnEvents = []
    let hasToolPairNodes = false
    for (const m of nodesById.values()) {
      if (m.kind === 'tool-pair') {
        hasToolPairNodes = true
        break
      }
    }
    const siblingLogFile = hasToolPairNodes ? timingFile : null
    const callTimingByCallId = siblingLogFile ? loadSessionLogCallTimings(siblingLogFile, { refresh }) : null

    function hydrateNodeStructure(nodeId, pathKey, inheritedFrozen, ancestrySet, depth, rootPlacementId = null) {
      const meta = nodesById.get(nodeId)
      const rawKids = childrenByContainer.get(nodeId) || []

      if (!meta) {
        return {
          key: pathKey,
          nodeId,
          kind: 'node',
          containerKind: null,
          title: nodeId,
          summary: '',
          role: null,
          pinned: false,
          frozen: inheritedFrozen,
          slotRole: inheritedFrozen ? 'frozen' : 'member',
          autoGroup: null,
          compression: null,
          summaryChild: null,
          children: [],
          memberCount: 0,
          frozenCount: 0,
          retainedCount: 0,
          deepFrozenCount: 0,
          effectiveTokens: 0,
          totalTokens: 0,
          hasPinnedDescendant: false,
          stats: { manualGroups: 0, autoGroups: 0, compressionGroups: 0, frozenItems: 0, pinnedNodes: 0 },
          createdAt: 0,
        }
      }

      const isCompression = Boolean(meta.compression)
      const isAutoGroup = !isCompression && Boolean(meta.autoGroup)
      const isManualGroup =
        !isCompression &&
        !isAutoGroup &&
        (meta.kind === 'container' || meta.hasChildrenArray || rawKids.length > 0)
      const containerKind = isCompression
        ? 'compression'
        : isAutoGroup
          ? 'auto-group'
          : isManualGroup
            ? 'group'
            : null

      const frozenSlotSet = isCompression ? new Set(meta.compression.frozenSlotIds) : null
      const summarySlotId = isCompression ? meta.compression.summarySlotId : null

      const nextAncestry = new Set(ancestrySet)
      nextAncestry.add(nodeId)

      const children = []
      let summaryChild = null
      let directFrozenCount = 0
      let directRetainedCount = 0
      let deepFrozenCount = 0
      let effectiveTokens = 0
      let totalTokens = meta.ownTokens
      let hasPinnedDescendant = meta.pinned

      const subStats = {
        manualGroups: containerKind === 'group' ? 1 : 0,
        autoGroups: containerKind === 'auto-group' ? 1 : 0,
        compressionGroups: containerKind === 'compression' ? 1 : 0,
        frozenItems: 0,
        pinnedNodes: meta.pinned ? 1 : 0,
      }

      if (rawKids.length > 0 && depth < MAX_CONTAINER_DEPTH) {
        for (let i = 0; i < rawKids.length; i++) {
          const edge = rawKids[i]
          const slotKey = edge.slotId || `pos${edge.position}`
          const childPathKey = `${pathKey}/${slotKey}`

          let slotRole = 'member'
          let childFrozen = inheritedFrozen
          if (isCompression) {
            if (edge.slotId && edge.slotId === summarySlotId) {
              slotRole = 'summary'
              childFrozen = inheritedFrozen
            } else if (edge.slotId && frozenSlotSet.has(edge.slotId)) {
              slotRole = 'frozen'
              childFrozen = true
              directFrozenCount += 1
            } else {
              slotRole = 'retained'
              childFrozen = inheritedFrozen
              directRetainedCount += 1
            }
          }

          if (nextAncestry.has(edge.childId)) continue

          const childObj = hydrateNodeStructure(
            edge.childId,
            childPathKey,
            childFrozen,
            nextAncestry,
            depth + 1,
            rootPlacementId,
          )
          childObj.slotId = edge.slotId
          childObj.position = edge.position
          childObj.slotRole = slotRole
          childObj.frozen = childFrozen

          const childMeta = nodesById.get(edge.childId)
          const toolBody =
            !summaryOnly && !childObj.containerKind && childObj.kind === 'tool-pair' && childMeta?.bodyFile
              ? readToolPairBody(wsDir, childMeta.bodyFile, bodies)
              : null

          if (toolBody && (toolBody.call || toolBody.result)) {
            const callObj = toolBody.call && typeof toolBody.call === 'object' ? toolBody.call : null
            const resultObj = toolBody.result && typeof toolBody.result === 'object' ? toolBody.result : null
            const callName = String(callObj?.name || resultObj?.name || childObj.title || 'tool')
            const callId = String(callObj?.callId || resultObj?.callId || childObj.nodeId)
            const callArgsStr = callObj?.arguments == null
              ? ''
              : (typeof callObj.arguments === 'string' ? callObj.arguments : JSON.stringify(callObj.arguments))
            const resultStr = resultObj ? extractToolResultText(resultObj.content) : ''
            const callBytes = Buffer.byteLength(callArgsStr ? `${callName} ${callArgsStr}` : callName, 'utf8')
            const resultBytes = Buffer.byteLength(resultStr, 'utf8')
            const hasResult = resultObj != null
            const { callTokens, resultTokens } = splitConservedTokens(
              childObj.totalTokens,
              callBytes,
              resultBytes,
              hasResult,
            )
            const timing = callTimingByCallId ? callTimingByCallId.get(callId) : null
            const callPreview = callArgsStr
              ? cleanSnippet(`${callName}(${callArgsStr.slice(0, 120)})`, 140)
              : cleanSnippet(callName, 140)
            const resultPreview = resultStr ? cleanSnippet(resultStr, 120) : ''

            const lineage = extractLineageFromToolCall({
              name: callName,
              argsRaw: callObj?.arguments ?? callArgsStr,
              resultText: resultStr,
              placementId: rootPlacementId,
              turn: childObj.turn || 0,
              timeMs: timing?.callTimeMs || childObj.createdAt || 0,
            })
            if (lineage.spawn) sqliteSpawnEvents.push(lineage.spawn)
            if (lineage.comm) sqliteCommEvents.push(lineage.comm)
            if (lineage.ret) sqliteReturnEvents.push(lineage.ret)

            const callChild = {
              ...childObj,
              key: `${childObj.key}/call`,
              placementId: rootPlacementId,
              callId,
              kind: 'tool-call',
              role: 'assistant',
              title: callName,
              summary: callPreview,
              effectiveTokens: childFrozen ? 0 : callTokens,
              totalTokens: callTokens,
              createdAt: timing?.callTimeMs || childObj.createdAt,
              durationMs: timing?.callDurMs ?? null,
            }
            children.push(callChild)

            if (hasResult) {
              const resultChild = {
                ...childObj,
                key: `${childObj.key}/result`,
                placementId: rootPlacementId,
                callId,
                kind: 'tool-result',
                role: 'tool',
                title: callName,
                summary: resultPreview || callPreview,
                effectiveTokens: childFrozen ? 0 : resultTokens,
                totalTokens: resultTokens,
                createdAt: timing?.resultTimeMs || childObj.createdAt,
                durationMs: timing?.execDurMs ?? null,
              }
              children.push(resultChild)
            }
          } else {
            children.push(childObj)
          }

          if (slotRole === 'summary') {
            summaryChild = {
              key: childObj.key,
              nodeId: childObj.nodeId,
              slotId: edge.slotId,
              title: childObj.title,
              summary: childObj.summary,
              tokens: childObj.totalTokens,
            }
          }

          totalTokens += childObj.totalTokens
          if (!childFrozen) {
            effectiveTokens += childObj.effectiveTokens
            if (childObj.hasPinnedDescendant) hasPinnedDescendant = true
          } else {
            deepFrozenCount += 1 + childObj.deepFrozenCount
          }

          subStats.manualGroups += childObj.stats.manualGroups
          subStats.autoGroups += childObj.stats.autoGroups
          subStats.compressionGroups += childObj.stats.compressionGroups
          subStats.frozenItems += (slotRole === 'frozen' ? 1 : 0) + childObj.stats.frozenItems
          subStats.pinnedNodes += childObj.stats.pinnedNodes
        }
      }

      if (!containerKind) {
        effectiveTokens = inheritedFrozen ? 0 : meta.ownTokens
      } else if (!inheritedFrozen && children.length === 0) {
        effectiveTokens = meta.ownTokens
      }

      const displayTitle =
        meta.title ||
        (isCompression && summaryChild?.title) ||
        meta.inlinePreview?.slice(0, 48) ||
        meta.kind ||
        nodeId

      const summaryText =
        (isCompression && (summaryChild?.summary || summaryChild?.title)) ||
        meta.inlinePreview ||
        ''

      const inferredTurn =
        meta.turn ??
        children.find((ch) => Number.isFinite(ch.turn) && ch.turn > 0)?.turn ??
        null
      const inferredMessageId =
        meta.messageId ??
        children.find((ch) => ch.messageId)?.messageId ??
        null
      const semanticKind = containerKind === 'compression'
        ? 'compression'
        : containerKind === 'auto-group'
          ? 'auto-group'
          : containerKind === 'group'
            ? 'fold-group'
            : 'node'

      return {
        key: pathKey,
        nodeId,
        kind: meta.kind,
        semanticKind,
        containerKind,
        title: displayTitle,
        summary: summaryText,
        role: meta.role,
        model: meta.model?.model || null,
        trigger: meta.trigger,
        turn: inferredTurn,
        step: meta.step || null,
        messageId: inferredMessageId,
        pinned: meta.pinned,
        frozen: inheritedFrozen,
        slotRole: inheritedFrozen ? 'frozen' : 'member',
        autoGroup: meta.autoGroup,
        compression: meta.compression
          ? {
              summarySlotId: meta.compression.summarySlotId,
              frozenSlotIds: meta.compression.frozenSlotIds,
              frozenCount: directFrozenCount || meta.compression.frozenSlotIds.length,
              retainedCount: directRetainedCount,
              summaryNodeId: summaryChild?.nodeId || null,
              summaryTitle: summaryChild?.title || '',
              summaryPreview: summaryChild?.summary || '',
            }
          : null,
        summaryChild,
        children,
        memberCount: children.length,
        frozenCount: directFrozenCount,
        retainedCount: directRetainedCount,
        deepFrozenCount,
        effectiveTokens,
        totalTokens,
        hasPinnedDescendant,
        stats: subStats,
        createdAt: meta.createdAt,
      }
    }

    // 8. Load placements
    const placementRows = db
      .prepare('select * from placements order by created_at asc, rowid asc')
      .all()

    const byId = new Map()
    const list = []

    for (const r of placementRows) {
      const id = String(r.id ?? r.placementId)
      const nodeId = r.node_id != null ? String(r.node_id) : null
      const parentRaw = r.parent_id ?? r.parentId ?? r.parentPlacementId ?? null
      const parentId = parentRaw != null && String(parentRaw) !== id ? String(parentRaw) : null
      const omitted = Boolean(r.omitted)
      const label = r.label ? String(r.label).trim() : ''

      const structure = nodeId
        ? hydrateNodeStructure(nodeId, `p:${id}`, omitted, new Set(), 0, id)
        : null

      const legacyFoldedCount = legacyFoldedChildrenCount.get(id) || 0
      const isLegacyFoldedItem = legacyFoldedItemSet.has(id)
      const isLegacyFold =
        Boolean(r.has_folded_ids) ||
        legacyFoldedCount > 0 ||
        isLegacyFoldedItem ||
        (nodeId ? legacyFoldSummaryNodeIds.has(nodeId) : false)

      const containerKind = structure?.containerKind || null
      const isCompressionGroup = containerKind === 'compression'
      const isGroup = containerKind === 'group' || containerKind === 'auto-group'
      const semanticKind = isCompressionGroup
        ? 'compression'
        : containerKind === 'auto-group'
          ? 'auto-group'
          : (containerKind === 'group' || isLegacyFold)
            ? 'fold-group'
            : 'node'
      const folded = isCompressionGroup || isLegacyFold
      const foldedCount = isCompressionGroup
        ? (structure?.compression?.frozenCount ?? structure?.frozenCount ?? 0)
        : legacyFoldedCount

      const kind = structure?.kind || String(r.kind || 'node')
      const title = label || structure?.title || kind || id
      const summary =
        structure?.summary ||
        (label && structure?.title && label !== structure.title ? structure.title : '')

      const effectiveTokens = omitted ? 0 : (structure?.effectiveTokens || 0)
      const totalTokens = structure?.totalTokens || 0

      const item = {
        id,
        placementId: id,
        nodeId,
        slotId: r.slot_id != null ? String(r.slot_id) : null,
        parentId,
        childIds: [],
        kind,
        type: kind,
        semanticKind,
        containerKind,
        source: 'context-sqlite',
        turn: structure?.turn ?? null,
        step: structure?.step ?? null,
        messageId: structure?.messageId ?? null,
        isGroup,
        isAutoGroup: containerKind === 'auto-group',
        isCompressionGroup,
        autoGroup: structure?.autoGroup || null,
        compression: structure?.compression || null,
        summaryChild: structure?.summaryChild || null,
        containerChildren: structure?.children || [],
        memberCount: structure?.memberCount || 0,
        frozenCount: structure?.frozenCount || 0,
        retainedCount: structure?.retainedCount || 0,
        deepFrozenCount: structure?.deepFrozenCount || 0,
        role: structure?.role || null,
        model: structure?.model || null,
        title,
        summary,
        label,
        tokens: effectiveTokens,
        effectiveTokens,
        totalTokens,
        estimatedTokens: effectiveTokens,
        pinned: Boolean(structure?.pinned),
        hasPinnedDescendant: Boolean(structure?.hasPinnedDescendant),
        omitted,
        folded,
        foldedCount,
        isLegacyFold,
        isFoldedItem: isLegacyFoldedItem,
        isForkPoint: false,
        isBranchHead: branchHeadSet.has(id),
        isCursor: activeCursorPlacementId === id,
        isOnActivePath: false,
        inActiveModelView: false,
        subtreeStats: structure?.stats || {
          manualGroups: 0,
          autoGroups: 0,
          compressionGroups: 0,
          frozenItems: 0,
          pinnedNodes: 0,
        },
        createdAt: Number(r.created_at) || structure?.createdAt || 0,
      }

      byId.set(id, item)
      list.push(item)
    }

    // Wire parent -> childIds & detect fork points
    const rootPlacements = []
    for (const item of list) {
      if (item.parentId && byId.has(item.parentId)) {
        byId.get(item.parentId).childIds.push(item.id)
      } else {
        item.parentId = null
        rootPlacements.push(item)
      }
    }

    let forkPointCount = 0
    for (const item of list) {
      if (item.childIds.length > 1) {
        item.isForkPoint = true
        forkPointCount += 1
      }
    }
    if (rootPlacements.length > 1) {
      forkPointCount += 1
    }

    // Mark leaves as branch heads when branch_heads table is empty
    const leaves = list.filter((p) => p.childIds.length === 0)
    if (branchHeadSet.size === 0 && leaves.length > 1) {
      for (const leaf of leaves) leaf.isBranchHead = true
    }

    // Mark active path from cursor up to root
    let materializationTipId = null
    if (activeCursorPlacementId && byId.has(activeCursorPlacementId)) {
      materializationTipId = activeCursorPlacementId
      const seen = new Set()
      let cur = byId.get(activeCursorPlacementId)
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id)
        cur.isOnActivePath = true
        cur.inActiveModelView =
          activeViewPlacementSet.size > 0
            ? activeViewPlacementSet.has(cur.id)
            : !cur.omitted
        cur = cur.parentId ? byId.get(cur.parentId) : null
      }
    } else if (activeViewPlacementSet.size > 0) {
      for (const pid of activeViewPlacementSet) {
        const item = byId.get(pid)
        if (item) {
          item.isOnActivePath = true
          item.inActiveModelView = true
          materializationTipId = pid
        }
      }
    } else if (list.length > 0 && rootPlacements.length === 1 && forkPointCount === 0) {
      // Single linear chain without explicit cursor
      for (const item of list) {
        item.isOnActivePath = true
        item.inActiveModelView = !item.omitted
      }
      materializationTipId = leaves[0]?.id ?? list[list.length - 1].id
    }

    const branchHeads = []
    if (branchHeadSet.size > 0) {
      for (const tid of branchHeadSet) {
        if (byId.has(tid)) branchHeads.push(tid)
      }
    }
    if (branchHeads.length === 0) {
      for (const leaf of leaves) branchHeads.push(leaf.id)
    }

    const materialization = summaryOnly ? null : computeBranchMaterialization(
      byId,
      materializationTipId,
      activeViewPlacementSet.size > 0 ? activeViewPlacementSet : null,
    )

    // Aggregate accurate P5R5 statistics across all mounted placements
    let manualGroupCount = 0
    let autoGroupCount = 0
    let compressionGroupCount = 0
    let frozenItemCount = 0
    let pinnedCount = 0
    let effectiveTokensSum = 0
    let totalTokensSum = 0

    for (const item of list) {
      manualGroupCount += item.subtreeStats.manualGroups
      autoGroupCount += item.subtreeStats.autoGroups
      compressionGroupCount += item.subtreeStats.compressionGroups
      frozenItemCount += item.subtreeStats.frozenItems
      pinnedCount += item.subtreeStats.pinnedNodes
      totalTokensSum += item.totalTokens
      if (item.inActiveModelView) {
        effectiveTokensSum += item.effectiveTokens
      }
    }

    // If no active path was marked (e.g. slice cursor), fallback effectiveTokensSum to non-omitted sum
    if (effectiveTokensSum === 0 && list.length > 0) {
      effectiveTokensSum = list.reduce((acc, p) => acc + p.effectiveTokens, 0)
    }

    const distinctTurns = new Set()
    for (const item of list) {
      if (Number.isFinite(item.turn) && item.turn > 0) distinctTurns.add(item.turn)
    }

    const summary = {
      placementCount: list.length,
      nodeCount: nodesById.size || list.length,
      turnCount: distinctTurns.size,
      branchCount: Math.max(branchHeadSet.size, leaves.length, list.length > 0 ? 1 : 0),
      forkPointCount,
      groupCount: manualGroupCount + autoGroupCount,
      manualGroupCount,
      autoGroupCount,
      compressionGroupCount,
      frozenItemCount,
      legacyFoldCount,
      foldedCount: compressionGroupCount + legacyFoldCount,
      pinnedCount,
      omittedCount: list.filter((p) => p.omitted).length,
      effectiveTokens: effectiveTokensSum,
      totalTokens: totalTokensSum,
      activeCursorPlacementId,
      activeCursorKind: activeCursor.kind,
      activeViewCount: activeViewCount || list.filter((p) => p.inActiveModelView).length,
      source: 'context-sqlite',
    }

    let sqliteForkMeta = null
    if (!summaryOnly && timingFile) {
      const header = readSessionHeader(timingFile, sessionId)
      if (header?.isSeeded) {
        sqliteForkMeta = applyForkInheritedMetadata(list, {
          isSeeded: true,
          createdAtMs: header.createdAtMs || header.createdAt || null,
          parentSessionId: header.parentSession || null,
        })
      }
    }

    // Extract structured incoming commEvents strictly from SQLite nodes' message_source_json
    // (never infer sender identity from free-form title or body/preview text)
    const existingInCommPids = new Set(
      sqliteCommEvents.filter((ev) => ev?.direction === 'in' && ev?.placementId).map((ev) => String(ev.placementId)),
    )
    for (const item of list) {
      if (!item || existingInCommPids.has(String(item.id))) continue
      const meta = item.nodeId ? nodesById.get(String(item.nodeId)) : null
      const msgSrc = meta?.messageSource && typeof meta.messageSource === 'object' ? meta.messageSource : null
      const srcKind = msgSrc?.kind ? String(msgSrc.kind).toLowerCase() : ''
      if (srcKind !== 'agent-message') continue
      const senderSessionId =
        (typeof msgSrc?.senderSessionId === 'string' && msgSrc.senderSessionId.trim()) ||
        (typeof msgSrc?.fromSessionId === 'string' && msgSrc.fromSessionId.trim()) ||
        null
      const senderName =
        (typeof msgSrc?.sender === 'string' && msgSrc.sender.trim()) ||
        (typeof msgSrc?.fromAgent === 'string' && msgSrc.fromAgent.trim()) ||
        (typeof msgSrc?.senderName === 'string' && msgSrc.senderName.trim()) ||
        (typeof msgSrc?.agent === 'string' && msgSrc.agent.trim()) ||
        null
      if (!senderSessionId && !senderName) continue
      const previewText = String(meta?.inlinePreview || item.summary || '').trim()
      sqliteCommEvents.push({
        placementId: String(item.id),
        turn: Number(item.turn || 0) || 0,
        timeMs: Number(item.createdAt || 0) || 0,
        direction: 'in',
        toolName: 'agent/message',
        targetAgent: senderName,
        targetSessionId: senderSessionId,
        peerName: senderName,
        peerSessionId: senderSessionId,
        preview: cleanSnippet(previewText.replace(/^Agent\s+[^\s]+\s+sent a message:\s*/i, ''), 120),
      })
    }

    stampCanonicalTimelineEvents(sessionId, sqliteSpawnEvents, sqliteCommEvents, sqliteReturnEvents)

    const parsed = {
      sessionId,
      hasContextTree: list.length > 0,
      hasTimeline: list.length > 0,
      source: 'context-sqlite',
      title: workspaceTitle,
      revision,
      projectRoot,
      activeCursor,
      activeCursorPlacementId,
      branchHeads,
      materialization,
      forkMeta: sqliteForkMeta,
      spawnEvents: sqliteSpawnEvents,
      commEvents: sqliteCommEvents,
      returnEvents: sqliteReturnEvents,
      placements: list,
      summary,
    }

    if (sig && !summaryOnly) {
      contextTreeCache.set(cacheKey, { sig, parsed, bodies })
    }
    return parsed
  } catch (err) {
    return {
      sessionId,
      hasContextTree: false,
      error: err instanceof Error ? err.message : String(err),
      activeCursor: { kind: 'empty', placementId: null, sliceId: null },
      activeCursorPlacementId: null,
      branchHeads: [],
      materialization: computeBranchMaterialization([], null),
      revision: 0,
      projectRoot: null,
      placements: [],
      summary: { ...EMPTY_CONTEXT_SUMMARY },
    }
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

function readContextSummary(sid, sessionFilePath, deferLog) {
  const sqlitePath = resolveContextSqlitePath(sid)
  if (sqlitePath) {
    const sig = sqliteFileSignature(sqlitePath)
    if (sig) {
      const cached = contextSummaryCache.get(sqlitePath)
      if (cached && cached.sig === sig && cached.parsed.hasContextTree) {
        return cached.parsed
      }
      const parsedTree = parseContextSqliteFile(sqlitePath, sid, { summaryOnly: true })
      if (parsedTree.hasContextTree) {
        const result = {
          hasContextTree: true,
          hasTimeline: true,
          timelineSource: 'context-sqlite',
          contextSummary: parsedTree.summary,
        }
        contextSummaryCache.set(sqlitePath, { sig, parsed: result })
        return result
      }
    } else {
      contextSummaryCache.delete(sqlitePath)
    }
  }

  // Fallback for agy-acp / non-ContextOS sessions: parse turns directly from session .jsonl.zstd
  const logFile = sessionFilePath || resolveSessionLogFile(sid)
  if (logFile) {
    if (deferLog) {
      return {
        hasContextTree: false,
        hasTimeline: true,
        timelineSource: 'session-log',
        summaryPending: true,
        contextSummary: { ...EMPTY_CONTEXT_SUMMARY },
      }
    }
    const logTree = parseSessionLogAsTree(logFile, sid)
    if (logTree.hasContextTree) {
      return {
        hasContextTree: true,
        hasTimeline: true,
        timelineSource: 'session-log',
        contextSummary: logTree.summary,
      }
    }
  }

  return {
    hasContextTree: false,
    hasTimeline: false,
    timelineSource: 'empty',
    contextSummary: { ...EMPTY_CONTEXT_SUMMARY },
  }
}

const MAX_FALLBACK_HEADER_FILE_BYTES = 8 * 1024 * 1024
const MAX_FALLBACK_HEADER_OUTPUT_BYTES = 32 * 1024 * 1024

// v4 appends independently compressed records. Never follow an incomplete
// frame into a large body; a small legacy single-frame log also fits here.
// Returns `null` (distinct from `[]`) when no complete frame fits inside `limit`.
function readPrefix(file, size, limit = 4096) {
  const fd = fs.openSync(file, 'r')
  try {
    const buf = Buffer.allocUnsafe(Math.min(size, limit))
    const bytes = fs.readSync(fd, buf)
    if (bytes <= 0) return []
    let end = bytes === size ? bytes : buf.subarray(0, bytes).lastIndexOf(ZSTD_MAGIC)
    while (end > 0) {
      try {
        const raw = zlib.zstdDecompressSync(buf.subarray(0, end), { maxOutputLength: limit * 16 })
        return decodeJsonLines(raw, metadataTypes)
      } catch {
        // A magic sequence inside compressed data is not a frame boundary.
        end = buf.lastIndexOf(ZSTD_MAGIC, Math.floor(end / 2))
      }
    }
    return null
  } finally { fs.closeSync(fd) }
}

function readSessionHeader(file, id) {
  return parseSessionFile(file, id, true)
}

// Projection rows supply late renames and model switches outside the prefix.
function readProjection(file, head) {
  try {
    const st = fs.statSync(file, { throwIfNoEntry: false })
    if (!st || st.size > 512 * 1024) return null
    const { identity, rows } = JSON.parse(fs.readFileSync(file, 'utf8')).record
    if (identity.cwd !== head.cwd || identity.createdAt !== head.createdAt) return null
    return rows
  } catch { return null }
}

const ZSTD_MAGIC = Buffer.from('28b52ffd', 'hex')
const metadataTypes = new Set(['session', 'session/title', 'title', 'subagent/descriptor', 'descriptor', 'request/header'])
const timelineTypes = new Set(['session', 'session/title', 'title', 'turn/start', 'turn/end', 'user/message', 'assistant/message', 'tool/call', 'tool/result', 'agent/inbox', 'subagent/message', 'agent/message'])
const timingTypes = new Set(['step/start', 'step/end', 'user/message', 'tool/call', 'tool/result'])

function readZstdJsonLines(file, types, includeTimeline = false, maxOutputLength = undefined) {
  const opts = Number.isFinite(maxOutputLength) && maxOutputLength > 0 ? { maxOutputLength } : undefined
  return decodeJsonLines(zlib.zstdDecompressSync(fs.readFileSync(file), opts), types, includeTimeline)
}

function decodeJsonLines(raw, types, includeTimeline = false) {
  const events = []
  let start = 0
  while (start < raw.length) {
    const newline = raw.indexOf(10, start)
    const end = newline < 0 ? raw.length : newline
    const offset = start
    start = end + 1
    if (offset === end) continue
    try {
      // Skip decoding large payloads when the canonical v4 envelope already
      // contains everything needed. Other formats use the full JSON parser.
      const head = raw.toString('latin1', offset, Math.min(offset + 100, end))
      const prefix = /^\{"type":"([\w/-]+)","seq":\d+,"time":(\d+),"data":/.exec(head)
      if (prefix && !types.has(prefix[1]) && !(includeTimeline && timelineTypes.has(prefix[1]))) {
        if (types === metadataTypes) events.push({ type: prefix[1], time: Number(prefix[2]) })
        continue
      }
      events.push(JSON.parse(raw.toString('utf8', offset, end)))
    } catch {}
  }
  return events
}

function parseSessionFile(file, fallbackId, lightweight, prefixLimit = 4096) {
  let st
  try {
    st = fs.statSync(file)
  } catch {
    sessionFileCache.delete(file)
    return null
  }

  const cached = sessionFileCache.get(file)
  if (cached && cached.stamp === stamp(st) && (lightweight || !cached.lightweight)) {
    return cached.parsed
  }

  const includeTimeline = !lightweight && !resolveContextSqlitePath(fallbackId)
  let events
  try {
    if (lightweight) {
      events = readPrefix(file, st.size, prefixLimit)
      if (events === null) {
        if (st.size > prefixLimit && prefixLimit < 49152) {
          return parseSessionFile(file, fallbackId, true, 49152)
        }
        // First zstd frame exceeds the 49152B prefix window (e.g., large header or single-frame log):
        // fall back to a bounded full decompress (both input and output capped) instead of emitting a ghost node.
        if (st.size <= MAX_FALLBACK_HEADER_FILE_BYTES) {
          events = readZstdJsonLines(file, metadataTypes, false, MAX_FALLBACK_HEADER_OUTPUT_BYTES)
        } else {
          return null
        }
      }
    } else {
      events = readZstdJsonLines(file, metadataTypes, includeTimeline)
    }
  } catch {
    return null
  }
  if (!Array.isArray(events) || (lightweight && events.length === 0)) {
    return null
  }

  const head = events.find((e) => e.type === 'session') || {}
  const hd = head.data || head

  let explicitTitle = ''
  let fallbackTitle = ''
  let descriptor = {}
  let modelFromRequest = null
  let messageCount = 0
  let lastEventTime = 0

  for (const e of events) {
    const t = Number(e.time || e.timestamp || e.createdAt || 0)
    if (t > lastEventTime) lastEventTime = t

    const d = e.data || e
    const type = e.type || ''

    if (type === 'session/title' || type === 'title') {
      const candidate = String(d.title || d.text || '').trim()
      if (candidate) {
        if (d.source?.kind === 'fallback') fallbackTitle = candidate
        else explicitTitle = candidate
      }
    } else if (type === 'subagent/descriptor' || type === 'descriptor') {
      descriptor = { ...descriptor, ...d }
    } else if (type === 'request/header') {
      const m = d?.header?.config?.model || d?.config?.model || d?.model
      if (typeof m === 'string' && m.trim()) modelFromRequest = m.trim()
    } else if (type === 'user/message' || type === 'assistant/message' || type === 'turn/start') {
      messageCount++
    }
  }

  if (lightweight) {
    const projection = path.join(getHome(), 'storages', 'session_projcache', 'sessions', `${fallbackId}.json`)
    const rows = readProjection(projection, hd)
    if (rows?.subagent?.val?.identity) descriptor = { ...descriptor, ...rows.subagent.val.identity }
    const title = rows?.title?.val
    // The title projection also includes automatic fallback text. It must
    // not override a normal subagent label. Seeded forks inherit the source
    // title, which can be thousands of records beyond the header.
    if (typeof title === 'string' && title.trim()) {
      if (explicitTitle || !descriptor.label || hd.isSeeded || (fallbackTitle && title !== fallbackTitle)) {
        explicitTitle = title.trim()
      } else fallbackTitle = title.trim()
    }
    const model = rows?.modelSelection?.val?.lastUsed?.model || rows?.sessionModel?.val?.model
    if (!modelFromRequest && typeof model === 'string' && model.trim()) modelFromRequest = model.trim()
    // Some imported histories start with a batch of inherited events.
    // Retry only incomplete headers, still with a hard input/output ceiling.
    if (st.size > prefixLimit && prefixLimit < 49152 && (!hd.cwd ||
        !(descriptor.agentModel || descriptor.model || modelFromRequest || hd.model))) {
      return parseSessionFile(file, fallbackId, true, 49152)
    }
  }
  const sid = hd.id || fallbackId
  const label = typeof descriptor.label === 'string' && descriptor.label.trim() ? descriptor.label.trim() : null
  const title = explicitTitle || label || fallbackTitle || sid.slice(0, 18)
  const model =
    (typeof descriptor.agentModel === 'string' && descriptor.agentModel.trim()) ||
    (typeof descriptor.model === 'string' && descriptor.model.trim()) ||
    modelFromRequest ||
    (typeof hd.model === 'string' && hd.model.trim()) ||
    null

  const isSubagent = hd.origin === 'subagent' || Boolean(hd.parentSession || hd.parentSessionId)
  const role =
    (typeof descriptor.role === 'string' && descriptor.role.trim()) ||
    (typeof hd.role === 'string' && hd.role.trim()) ||
    (isSubagent
      ? descriptor.provider || hd.agentPreset || 'subagent'
      : hd.agentPreset || 'main')

  const createdAtMs = Number(hd.createdAt || 0) || null
  const createdAt = createdAtMs || Math.round(st.birthtimeMs || st.mtimeMs)
  const updatedAt = Math.max(createdAt, lastEventTime, Math.round(st.mtimeMs))
  const spawnKind = isSubagent ? (hd.isSeeded === true ? 'fork' : 'spawn') : null
  const agentName =
    (typeof descriptor.name === 'string' && descriptor.name.trim()) ||
    (typeof descriptor.agentName === 'string' && descriptor.agentName.trim()) ||
    label ||
    null

  const parsed = {
    id: sid,
    title,
    label,
    agentName,
    role,
    model,
    agentModel: model,
    cwd: hd.cwd || '',
    parentSession: hd.parentSession || hd.parentSessionId || null,
    isSeeded: hd.isSeeded === true,
    spawnKind,
    createdAtMs,
    origin: hd.origin || null,
    delegationDepth: Number(hd.delegationDepth) || 0,
    agentPreset: hd.agentPreset || null,
    mode: descriptor.mode || null,
    provider: descriptor.provider || null,
    messageCount: lightweight ? null : messageCount,
    createdAt,
    updatedAt,
    mtimeMs: st.mtimeMs,
    bytes: st.size,
    sessionFilePath: file,
  }

  if (includeTimeline && !resolveContextSqlitePath(sid)) {
    parseLog(file, sid, {}, { stamp: stamp(st), events })
  }
  sessionFilePathIndex.set(sid, file)
  sessionFileCache.set(file, { stamp: stamp(st), parsed, lightweight })
  return parsed
}

function collectWorkspaceSessions(workspace) {
  const rootDir = path.join(getHome(), 'sessions', encodeWorkspace(workspace))
  const files = []
  for (const dir of listSubdirs(rootDir)) {
    const direct = findSessionFile(dir)
    if (direct) files.push(direct)
    else for (const nested of listSubdirs(dir)) {
      const file = findSessionFile(nested)
      if (file) files.push(file)
    }
  }
  // Preserve exact eager summaries for small workspaces, but bound both
  // fan-out and compressed input (a few huge sessions can also stall a scan).
  const lightweight = files.length > 64 || files.reduce((sum, file) =>
    sum + (fs.statSync(file, { throwIfNoEntry: false })?.size || 0), 0) > 4 * 1024 * 1024
  return files.map(file => parseSessionFile(file, path.basename(path.dirname(file)), lightweight)).filter(Boolean)
}

function breakParentCycles(sessions, byId) {
  const safeParent = new Map()
  for (const s of sessions) {
    let p = s.parentSession && byId.has(s.parentSession) && s.parentSession !== s.id ? s.parentSession : null
    if (p) {
      const seen = new Set([s.id])
      let cur = p
      while (cur) {
        if (seen.has(cur)) {
          p = null
          break
        }
        seen.add(cur)
        const next = byId.get(cur)?.parentSession
        cur = next && byId.has(next) ? next : null
      }
    }
    safeParent.set(s.id, p || 'WORKSPACE_ROOT')
  }
  return safeParent
}

/**
 * Group sessions into cohesive Session Clusters (each main session + all its
 * spawned subagents & forked descendants), sorted by latest activity desc.
 */
function buildSessionClusters(sessionNodes, activeSessionId) {
  const byId = new Map(sessionNodes.map((s) => [s.id, s]))
  const childrenMap = new Map()
  const mains = []

  for (const s of sessionNodes) {
    if (s.isMain || s.parentId === 'WORKSPACE_ROOT') {
      mains.push(s)
    } else {
      if (!childrenMap.has(s.parentId)) childrenMap.set(s.parentId, [])
      childrenMap.get(s.parentId).push(s)
    }
  }

  const clusterBySessionId = {}
  const clusters = []

  for (const root of mains) {
    const members = []
    const queue = [root]
    const seen = new Set()
    while (queue.length > 0) {
      const cur = queue.shift()
      if (!cur || seen.has(cur.id)) continue
      seen.add(cur.id)
      members.push(cur)
      for (const ch of childrenMap.get(cur.id) || []) {
        queue.push(ch)
      }
    }

    let updatedAt = root.updatedAt || 0
    let createdAt = root.createdAt || 0
    let forkCount = 0
    let spawnCount = 0
    let treeCount = 0
    let placementCount = 0
    let branchCount = 0
    let forkPointCount = 0
    let groupCount = 0
    let compressionGroupCount = 0
    let frozenItemCount = 0
    let pinnedCount = 0
    let effectiveTokens = 0
    let totalTokens = 0
    let containsActiveSession = false

    for (const m of members) {
      clusterBySessionId[m.id] = root.id
      m.clusterId = root.id
      if (m.id === activeSessionId) containsActiveSession = true
      if ((m.updatedAt || 0) > updatedAt) updatedAt = m.updatedAt || 0
      if (m.createdAt && (!createdAt || m.createdAt < createdAt)) createdAt = m.createdAt
      if (m.id !== root.id) {
        if (m.edgeType === 'lineage') forkCount += 1
        else spawnCount += 1
      }
      if (m.hasContextTree) {
        treeCount += 1
        const cs = m.contextSummary || EMPTY_CONTEXT_SUMMARY
        placementCount += cs.placementCount || 0
        branchCount += Math.max(0, (cs.branchCount || 1) - 1)
        forkPointCount += cs.forkPointCount || 0
        groupCount += cs.groupCount || 0
        compressionGroupCount += cs.compressionGroupCount || 0
        frozenItemCount += cs.frozenItemCount || 0
        pinnedCount += cs.pinnedCount || 0
        effectiveTokens += cs.effectiveTokens || 0
        totalTokens += cs.totalTokens || 0
      }
    }

    clusters.push({
      id: root.id,
      rootSessionId: root.id,
      title: root.title,
      model: root.model || null,
      role: root.role || 'main',
      sessionIds: members.map((m) => m.id),
      sessionCount: members.length,
      subSessionCount: Math.max(0, members.length - 1),
      forkCount,
      spawnCount,
      hasContextTree: treeCount > 0,
      treeCount,
      placementCount,
      branchCount: treeCount > 0 ? Math.max(1, branchCount + 1) : 0,
      forkPointCount,
      groupCount,
      compressionGroupCount,
      frozenItemCount,
      pinnedCount,
      effectiveTokens,
      totalTokens,
      containsActiveSession,
      createdAt,
      updatedAt,
    })
  }

  clusters.sort((a, b) => {
    if (b.updatedAt !== a.updatedAt) return b.updatedAt - a.updatedAt
    return b.sessionCount - a.sessionCount
  })

  let defaultClusterId = null
  if (activeSessionId && clusterBySessionId[activeSessionId]) {
    defaultClusterId = clusterBySessionId[activeSessionId]
  } else if (clusters.length > 0) {
    // Prefer the most recently active cluster that has a ContextOS tree, else most recent overall
    const topWithTree = clusters.find((c) => c.hasContextTree)
    defaultClusterId = (topWithTree || clusters[0]).id
  }

  return { clusters, clusterBySessionId, defaultClusterId }
}

export function scanWorkspace(workspaceArg, opts = {}) {
  const { activeSessionId = null, refresh = false, ctx = null, rootCtx = null } = opts
  const workspace = resolveWorkspace({
    workspace: workspaceArg,
    activeSessionId,
    ctx,
    rootCtx,
  })

  const rawSessions = collectWorkspaceSessions(workspace)
  const sidecar = sqliteFileSignature(path.join(getHome(), 'dsh-acp', 'sidecar.sqlite'))
  const deferredLogs = new Set()
  const dependencies = rawSessions.map(s => {
    const db = resolveContextSqlitePath(s.id)
    const meta = sessionFileCache.get(s.sessionFilePath)
    const tree = sessionLogTreeCache.get(JSON.stringify([s.sessionFilePath, s.id, null]))
    const deferred = meta?.lightweight && s.bytes && s.id !== activeSessionId &&
      !(tree && tree.stamp === meta.stamp && tree.sidecarSig === sidecar)
    if (deferred) deferredLogs.add(s)
    return `${db && sqliteFileSignature(db)}:${deferred ? 'pending' : 'ready'}`
  })
  const hit = graphCache.get(workspace)
  if (hit && hit.sidecar === sidecar && hit.rawSessions.length === rawSessions.length &&
      rawSessions.every((s, i) => s === hit.rawSessions[i] && dependencies[i] === hit.dependencies[i])) {
    if (activeSessionId === hit.value.activeSessionId) {
      return hit.value
    }
    const { clusters, clusterBySessionId, defaultClusterId } = buildSessionClusters(
      hit.value.nodes.filter((n) => n.kind === 'session'),
      activeSessionId,
    )
    hit.value = {
      ...hit.value,
      activeSessionId,
      clusters,
      clusterBySessionId,
      defaultClusterId,
    }
    return hit.value
  }

  const byId = new Map(rawSessions.map((s) => [s.id, s]))
  const parentMap = breakParentCycles(rawSessions, byId)

  const edges = []
  const sessionNodes = rawSessions.map((s) => {
    const parentId = parentMap.get(s.id) || 'WORKSPACE_ROOT'
    const isMain = parentId === 'WORKSPACE_ROOT'
    const edgeType = isMain
      ? 'root'
      : s.isSeeded || s.origin === 'fork' || s.origin === 'branch' || s.provider === 'fork'
        ? 'lineage'
        : 'spawn'

    edges.push({
      source: parentId,
      target: s.id,
      edgeType,
      edgeKind: edgeType,
    })

    const ctxInfo = readContextSummary(s.id, s.sessionFilePath, deferredLogs.has(s))
    const cs = ctxInfo.contextSummary
    return {
      ...s,
      kind: 'session',
      isMain,
      parentId,
      edgeType,
      hasContextTree: ctxInfo.hasContextTree,
      hasTimeline: ctxInfo.hasTimeline,
      timelineSource: ctxInfo.timelineSource,
      summaryPending: ctxInfo.summaryPending || false,
      turnCount: cs.turnCount || 0,
      contextSummary: cs,
      // Compatibility flat fields
      placementCount: cs.placementCount,
      branchCount: cs.branchCount,
      forkPointCount: cs.forkPointCount,
      groupCount: cs.groupCount,
      compressionGroupCount: cs.compressionGroupCount,
      frozenItemCount: cs.frozenItemCount,
      foldedCount: cs.foldedCount,
      pinnedCount: cs.pinnedCount,
      effectiveTokens: cs.effectiveTokens,
      totalTokens: cs.totalTokens,
      activeCursorPlacementId: cs.activeCursorPlacementId,
    }
  })

  sessionNodes.sort((a, b) => {
    if (a.isMain !== b.isMain) return a.isMain ? -1 : 1
    if (a.isMain) {
      const updatedDiff = (Number(b.updatedAt || b.createdAt) || 0) - (Number(a.updatedAt || a.createdAt) || 0)
      if (updatedDiff !== 0) return updatedDiff
    }
    const createdDiff = (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0)
    if (createdDiff !== 0) return createdDiff
    return String(a.id).localeCompare(String(b.id))
  })

  const { clusters, clusterBySessionId, defaultClusterId } = buildSessionClusters(
    sessionNodes,
    activeSessionId,
  )

  const rootNode = {
    id: 'WORKSPACE_ROOT',
    title: path.basename(workspace) || workspace,
    kind: 'workspace',
    cwd: workspace,
    isMain: false,
    parentId: null,
    edgeType: 'root',
    createdAt: 0,
    updatedAt: sessionNodes.reduce((m, s) => Math.max(m, s.updatedAt || 0), 0),
    hasContextTree: false,
    contextSummary: { ...EMPTY_CONTEXT_SUMMARY },
  }

  const mains = sessionNodes.filter((s) => s.isMain).length
  const children = sessionNodes.length - mains
  const trees = sessionNodes.filter((s) => s.hasContextTree).length
  const totalGroups = sessionNodes.reduce((acc, s) => acc + (s.groupCount || 0), 0)
  const totalCompressions = sessionNodes.reduce((acc, s) => acc + (s.compressionGroupCount || 0), 0)
  const totalFrozen = sessionNodes.reduce((acc, s) => acc + (s.frozenItemCount || 0), 0)
  const totalForkPoints = sessionNodes.reduce((acc, s) => acc + (s.forkPointCount || 0), 0)

  const out = {
    ok: true,
    workspace,
    root: rootNode,
    nodes: [rootNode, ...sessionNodes],
    edges,
    clusters,
    clusterBySessionId,
    defaultClusterId,
    stats: {
      total: sessionNodes.length,
      clusters: clusters.length,
      mains,
      children,
      trees,
      pending: sessionNodes.filter(s => s.summaryPending).length,
      groups: totalGroups,
      compressionGroups: totalCompressions,
      frozenItems: totalFrozen,
      forkPoints: totalForkPoints,
      solidEdges: edges.filter((e) => e.edgeType !== 'spawn').length,
      dashedEdges: edges.filter((e) => e.edgeType === 'spawn').length,
    },
    activeSessionId,
  }

  graphCache.set(workspace, { value: out, rawSessions, dependencies, sidecar })
  return out
}

export function sessionTree(sessionId, { refresh = false, homeDir = getHome() } = {}) {
  const sid = typeof sessionId === 'string' ? sessionId.trim() : ''
  const sqlitePath = resolveContextSqlitePath(sid, homeDir)
  if (sqlitePath) {
    const parsed = parseContextSqliteFile(sqlitePath, sid, { refresh, includeToolTimings: true, homeDir })
    if (parsed.hasContextTree && parsed.placements.length > 0) {
      return {
        ok: true,
        ...parsed,
      }
    }
  }

  // Fallback for agy-acp or sessions without context.sqlite
  const logFile = resolveSessionLogFile(sid, homeDir)
  if (logFile) {
    const logParsed = parseSessionLogAsTree(logFile, sid, { refresh })
    return {
      ok: true,
      ...logParsed,
    }
  }

  return {
    ok: true,
    sessionId: sid,
    hasContextTree: false,
    hasTimeline: false,
    source: 'empty',
    activeCursor: { kind: 'empty', placementId: null, sliceId: null },
    activeCursorPlacementId: null,
    branchHeads: [],
    materialization: computeBranchMaterialization([], null),
    revision: 0,
    projectRoot: null,
    forkMeta: null,
    spawnEvents: [],
    commEvents: [],
    returnEvents: [],
    placements: [],
    summary: { ...EMPTY_CONTEXT_SUMMARY },
  }
}

export function clearGraphCaches() {
  graphCache.clear()
  sessionFileCache.clear()
  sessionLogTreeCache.clear()
  sessionFilePathIndex.clear()
  contextSummaryCache.clear()
  contextTreeCache.clear()
  acpSidecarCache.clear()
  sessionCallTimingCache.clear()
  workspacesCache = null
}
