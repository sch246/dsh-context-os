import { resolve } from 'node:path'
import { SqliteContextBackend, hashContent } from '@dsh-context-os/context-store'
import { brief, catalog, describeUsers, type ReadingSource, type SessionEntry } from './reading-catalog.ts'
import { graphEntries, nativeEntries, type Entry } from './reading-entries.ts'

export interface WorkspaceOptions { workspace?: string; main?: boolean; limit?: number; offset?: number }
export interface ReadOptions {
  workspace?: string
  main?: boolean
  from?: string[]
  query?: string
  kinds?: string[]
  allBranches?: boolean
  around?: number
  limit?: number
  budget?: number
  cursor?: string
}

function bounded(name: string, n: number, min: number, max: number) {
  if (!Number.isSafeInteger(n) || n < min || n > max) throw new Error(`${name} must be between ${min} and ${max}`)
  return n
}

function label(id: string, sessions: SessionEntry[]) {
  const key = id.replace(/^session-/, '').slice(0, 8)
  if (key.length !== 8 || !/^[0-9a-f]{8}$/i.test(key)) return id
  return sessions.some(s => s.id !== id && s.id.replace(/^session-/, '').startsWith(key)) ? id : key
}

function describe(session: SessionEntry, sessions: SessionEntry[]) {
  const { id, title, updatedAt, parent, subagent, dir } = session
  return { id, label: label(id, sessions), title, updatedAt, parent, subagent, source: dir ? 'context' : 'native',
    children: sessions.filter(s => s.parent === id).map(s => s.id) }
}

export async function listReadingSessions(source: ReadingSource, options: WorkspaceOptions) {
  const workspace = resolve(source.cwd, options.workspace ?? '.')
  const { sessions, warnings } = await catalog({ ...source, cwd: workspace })
  const filtered = sessions.filter(s => !options.main || !s.subagent)
  const offset = bounded('offset', options.offset ?? 0, 0, Number.MAX_SAFE_INTEGER)
  const limit = bounded('limit', options.limit ?? 10, 1, 100)
  const page = []
  for (const s of filtered.slice(offset, offset + limit)) {
    const info = describe(s, sessions)
    try {
      const { userCount, lastUser } = await describeUsers(s)
      const { active, branches } = s.dir ? SqliteContextBackend.describeWorkspace(s.dir) : { active: undefined, branches: 1 }
      page.push({ ...info, active, branches, userCount, lastUser: brief(lastUser), parentLabel: s.parent && label(s.parent, sessions) })
    } catch {
      warnings.push(`Cannot read details of ${info.label}`)
      page.push({ ...info, branches: undefined, userCount: undefined, lastUser: '', parentLabel: undefined })
    }
  }
  return { workspace, sessions: page, total: filtered.length, nextOffset: offset + limit < filtered.length ? offset + limit : null, warnings }
}

function neighbours(row: Entry, index: Map<string, Entry>, radius: number) {
  const surrounding = [row]
  let previous = row.previous
  let next = row.next ?? []
  for (let n = 0; n < radius; n++) {
    if (previous) {
      const before = index.get(previous)!
      surrounding.unshift(before)
      previous = before.previous
    }
    const following = next.map(ref => index.get(ref)!)
    surrounding.push(...following)
    next = following.flatMap(r => r.next ?? [])
  }
  return surrounding
}

interface Match { row: Entry; text: string; alsoAt: string[]; focus: boolean }

export async function readView(source: ReadingSource, options: ReadOptions) {
  const { from = [], kinds, query, cursor } = options
  if (!from.length && !query?.trim()) throw new Error('Supply from positions or a workspace query.')
  const limit = bounded('limit', options.limit ?? 16, 1, 100)
  const budget = bounded('budget', options.budget ?? 6000, 2, 100000)
  const radius = bounded('around', options.around ?? 0, 0, 50)
  const workspace = resolve(source.cwd, options.workspace ?? '.')
  const fallbackIds = options.workspace === undefined ? new Set(from.map(ref => ref.split('#')[0]!)) : undefined
  const { sessions, warnings, findExternal } = await catalog({ ...source, cwd: workspace }, fallbackIds)
  const requested = new Map<string, string[]>()
  const byId = new Map(sessions.map(s => [s.id, s]))
  const byLabel = new Map(sessions.map(s => [label(s.id, sessions), s.id]))
  const external = await findExternal(byLabel)
  for (const input of from.length ? from : byId.keys()) {
    const key = input.split('#')[0]!
    let id = byId.has(key) ? key : byLabel.get(key)
    if (!id) {
      const candidates = [...(external.get(key)?.values() ?? [])]
      if (candidates.length > 1) throw new Error(`Ambiguous session ${key}. Set workspace to one of ${candidates.map(s => s.cwd).join(', ')}.`)
      const match = candidates[0]
      if (!match) throw new Error(`Unknown or ambiguous session ${key} in ${workspace}. Use context_sessions with the target workspace path and pass the same workspace to context_read, or omit workspace and pass a unique full session ID.`)
      id = match.id
      byId.set(id, match)
    }
    if (options.main && byId.get(id)!.subagent) continue
    const ref = id + input.slice(key.length)
    const list = requested.get(id) ?? []
    list.push(ref)
    requested.set(id, list)
  }
  const matches: Match[] = []
  const origins = new Map<string, Match>()
  const needle = query?.toLowerCase()
  for (const [id, refs] of requested) {
    const session = byId.get(id)!
    const exact = refs.some(ref => ref !== id)
    let rows: Entry[]
    try {
      rows = session.dir ? graphEntries(session, exact || (options.allBranches ?? !!query)) : await nativeEntries(session)
    } catch (error) {
      warnings.push(`Unavailable ${id}: ${error instanceof Error ? error.name : 'read error'}`)
      continue
    }
    const index = new Map(rows.map(row => [row.ref, row]))
    const selected = new Map<string, Entry>()
    const anchors = new Set<string>()
    const texts = new Map<string, string>()
    const textOf = (row: Entry) => {
      if (!texts.has(row.ref)) {
        try { texts.set(row.ref, row.text()) } catch { warnings.push(`Missing body at ${row.ref}`); texts.set(row.ref, '') }
      }
      return texts.get(row.ref)!
    }
    for (const ref of refs) {
      const anchor = index.get(ref)
      if (ref !== id && !anchor) { warnings.push(`Position changed or missing: ${ref}`); continue }
      const candidates = !anchor ? rows : anchor.children
        ? rows.filter(r => r.ref === ref || r.ref.startsWith(ref + '/')) : [anchor]
      for (const row of candidates) {
        if (kinds && !kinds.includes(row.kind)) continue
        if (needle && !textOf(row).toLowerCase().includes(needle)) continue
        anchors.add(row.ref)
        for (const neighbour of neighbours(row, index, radius)) selected.set(neighbour.ref, neighbour)
      }
    }
    for (const row of selected.values()) {
      const text = textOf(row)
      // A message can be split into model-step atoms. Coalesce only equal content of the same kind.
      const key = row.origin && JSON.stringify([row.origin, row.kind, hashContent(text)])
      const duplicate = key ? origins.get(key) : undefined
      const focus = anchors.has(row.ref)
      if (duplicate) { duplicate.alsoAt.push(row.ref); duplicate.focus ||= focus; continue }
      const match = { row, text, alsoAt: [], focus }
      matches.push(match)
      if (key) origins.set(key, match)
    }
  }
  // Resume at a position, never at an ordinal in the (possibly reordered) directory.
  const signature = (m: Match) => hashContent(JSON.stringify([from, query, kinds, !!options.main, options.allBranches, radius, m.row.ref, m.text]))
  let start = 0, skip = 0
  if (cursor) {
    const parsed = /^([a-f0-9]{64})\.(\d+)$/.exec(cursor)
    start = matches.findIndex(m => signature(m) === parsed?.[1])
    skip = Number(parsed?.[2])
    if (start < 0 || !Number.isSafeInteger(skip) || skip > matches[start]!.text.length) throw new Error('Stale reading cursor. Read again.')
  }
  const rows = []
  const used = new Set<string>()
  let left = budget
  while (start < matches.length && rows.length < limit && left) {
    const match = matches[start]!
    const { text, row, alsoAt } = match
    const { text: _read, ...meta } = row
    // A long tool result immediately before a hit must not consume the entire page.
    // Searches and surrounding rows are previews. Their exact refs reopen the full body.
    const preview = !!needle || !match.focus
    const allowance = preview ? Math.min(left, Math.max(2, Math.floor(budget / Math.min(8, matches.length)))) : left
    if (preview && needle && match.focus) {
      const hit = text.toLowerCase().indexOf(needle)
      skip = Math.max(0, hit - Math.max(0, Math.floor((allowance - needle.length) / 2)))
      if (/[\uDC00-\uDFFF]/.test(text[skip]!)) skip--
    }
    let end = Math.min(text.length, skip + allowance)
    if (end < text.length && /[\uDC00-\uDFFF]/.test(text[end]!)) end--
    if (skip === end && end < text.length) { if (preview) skip = 0; break }
    const session = byId.get(row.ref.split('#')[0]!)!
    rows.push({ ...meta, subagent: session.subagent, ...(alsoAt.length ? { alsoAt } : {}), ...(radius ? { focus: match.focus } : {}),
      text: text.slice(skip, end), offset: skip, truncated: end < text.length || (preview && skip > 0) })
    for (const ref of [row.ref, ...alsoAt]) used.add(ref.split('#')[0]!)
    left -= end - skip
    if (!preview && end < text.length) { skip = end; break }
    start++
    skip = 0
  }
  return { rows, total: matches.length, sessions: [...used].map(id => {
    const session = byId.get(id)!
    const info = describe(session, sessions)
    return { ...info, workspace: session.cwd, label: session.cwd === workspace ? info.label : id }
  }), warnings,
    nextCursor: start < matches.length ? `${signature(matches[start]!)}.${skip}` : null }
}

export function renderSessions(page: Awaited<ReturnType<typeof listReadingSessions>>) {
  const lines = [`会话 ${page.sessions.length}/${page.total} · workspace=${page.workspace} · 同一工作区的短标签可用于 from`]
  if (!page.total) lines.push('请核对 workspace 路径和 main 筛选。已知完整会话 ID 时，可省略 workspace，直接用 context_read 的 from 读取。')
  for (const s of page.sessions) {
    const relation = [s.parentLabel && `↑${s.parentLabel}`, s.children.length && `子会话×${s.children.length}`].filter(Boolean)
    const date = new Date(s.updatedAt).toISOString().slice(0, 10)
    lines.push(`[${s.label}] ${s.subagent ? '子代理' : '主会话'} ${date} ${s.source === 'native' ? '原生' : '图'} ${s.branches ?? '?'}支 · user×${s.userCount ?? '?'} ${relation.join(' ')} ${brief(s.title, 42)}`.trimEnd())
    if (s.lastUser) lines.push(`  近期 › ${s.lastUser}`)
  }
  if (page.nextOffset !== null) lines.push(`nextOffset=${page.nextOffset}`)
  return [...lines, ...page.warnings].join('\n')
}

export function renderRead(page: Awaited<ReturnType<typeof readView>>) {
  const labels = new Map(page.sessions.map(s => [s.id, s.label]))
  const short = (ref: string) => ref.replace(/^[^#]+/, id => labels.get(id) ?? id)
  const lines = [`记录 ${page.rows.length}/${page.total} · 用 ref 续查，around 展开邻近内容`]
  for (const row of page.rows) {
    const role = row.source === 'agent-message' ? '同事来信'
      : row.source === 'subagent-settled' || row.source === 'tool-jobs' ? '自动通知' : row.kind
    const flags = [row.subagent ? '子代理' : '主会话', role, row.active === false && '旁支', row.omitted && '略去',
      row.frozen && '冻结', row.attachments && '附件', row.truncated && '节选'].filter(Boolean)
    const group = row.group !== row.ref ? row.group : row.parent
    const links = [group && `组 ${short(group)}`, row.children && `成员×${row.children.length}`,
      row.forks && `分叉 ${row.forks.map(short).join(' ')}`,
      row.next && row.next.length > 1 && `后续 ${row.next.map(short).join(' ')}`,
      row.alsoAt && `同源 ${row.alsoAt.map(short).join(' ')}`].filter(Boolean)
    lines.push(`${row.focus ? '› ' : ''}[${short(row.ref)}] ${flags.join('·')}${links.length ? ' · ' + links.join(' · ') : ''}\n${row.text}`)
  }
  if (page.nextCursor) lines.push(`nextCursor=${page.nextCursor}`)
  return [...lines, ...page.warnings].join('\n')
}
