import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { createZstdDecompress } from 'node:zlib'
import { SqliteContextBackend, SQLITE_DB_FILENAME } from '@dsh-context-os/context-store'

export interface ReadingSource {
  rootDir: string
  sessionsRoot: string
  cwd: string
  workspaceDir: (id: string) => string
}

export interface SessionEntry {
  cwd: string
  id: string
  title: string
  updatedAt: number
  parent?: string
  subagent: boolean
  dir?: string
  log?: string
}

// DSH v4 projectKey is lossy. Confirm the actual cwd in the header below.
function projectKey(cwd: string) {
  const slug = cwd.replace(/[/\\:]+/g, '-').replace(/[^A-Za-z0-9._-]/g,
    c => '~' + c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')).replace(/^-+/, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

function directories(path: string) {
  return existsSync(path) ? readdirSync(path, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => join(path, e.name)) : []
}

// Read the recorded events directly. No lease, recovery, migration or import.
export async function* events(path: string) {
  const input = createReadStream(path, { highWaterMark: 8192 })
  const stream = path.endsWith('.zstd') ? input.pipe(createZstdDecompress()) : input
  if (stream !== input) input.on('error', error => stream.destroy(error))
  const lines = createInterface({ input: stream, crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      if (line) yield JSON.parse(line)
    }
  } finally {
    lines.close()
    stream.destroy()
    input.destroy()
  }
}

function sessionLog(dir: string) {
  return ['session.v4.jsonl.zstd', 'session.v4.jsonl'].map(name => join(dir, name)).find(path => existsSync(path))
}

async function preview(log: string, source: ReadingSource, exactId?: string): Promise<SessionEntry | undefined> {
  let info: SessionEntry | undefined
  let count = 0
  for await (const event of events(log)) {
    if (!info) {
      if (event.type !== 'session' || !event.cwd) return
      const cwd = resolve(event.cwd)
      if (exactId === undefined ? cwd !== source.cwd : event.id !== exactId) return
      const dir = source.workspaceDir(event.id)
      info = {
        cwd, id: event.id, title: '', log, updatedAt: statSync(log).mtimeMs,
        subagent: event.origin === 'subagent' || event.delegationDepth > 0,
        ...(event.parentSession ? { parent: event.parentSession } : {}),
        ...(existsSync(join(dir, SQLITE_DB_FILENAME)) ? { dir } : {}),
      }
    } else if (event.type === 'session/title' && event.data.title) {
      info.title = String(event.data.title).slice(0, 96)
      break
    } else if (event.type === 'user/message' && event.data.source?.kind === 'user' && !info.title) {
      info.title = event.data.content.find((b: { type: string }) => b.type === 'text')?.text?.trim().slice(0, 96) ?? ''
    }
    if (++count >= 24) break
  }
  return info
}

export function brief(text: string, limit = 72) {
  const line = text.slice(0, 512).replace(/\s+/g, ' ').trim()
  const chars = Array.from(line)
  return chars.length > limit ? chars.slice(0, limit).join('') + '…' : line
}

// Only the requested directory page needs counts. Stream old logs without keeping
// the transcript or interpreting tool results as user turns.
export async function describeUsers(session: SessionEntry) {
  if (session.dir) return SqliteContextBackend.describeUserMessages(session.dir)
  let userCount = 0, lastUser = ''
  const seen = new Set<string>()
  for await (const { type, data } of events(session.log!)) {
    if (type !== 'user/message' || data.role !== 'user' || data.source?.kind !== 'user') continue
    if (data.id && seen.has(data.id)) continue
    if (data.id) seen.add(data.id)
    userCount++
    lastUser = data.content.find((b: { type: string }) => b.type === 'text')?.text ?? ''
  }
  return { userCount, lastUser }
}

export async function catalog(source: ReadingSource, fallbackIds = new Set<string>()) {
  const entries = new Map<string, SessionEntry>()
  const external = new Map<string, Map<string, SessionEntry>>()
  function remember(entry: SessionEntry) {
    if (entry.cwd === source.cwd) entries.set(entry.id, entry)
    else if (fallbackIds.has(entry.id)) {
      const candidates = external.get(entry.id) ?? new Map<string, SessionEntry>()
      candidates.set(entry.cwd, entry)
      external.set(entry.id, candidates)
    }
  }
  const warnings: string[] = []
  const known = new Set<string>()
  for (const dir of directories(join(source.sessionsRoot, projectKey(source.cwd)))) {
    const log = sessionLog(dir)
    if (!log) continue
    try {
      const entry = await preview(log, source)
      if (!entry) continue
      entries.set(entry.id, entry)
      if (entry.dir) known.add(entry.dir)
    } catch { warnings.push(`Cannot read session header: ${dir.split(/[/\\]/).at(-1)}`) }
  }
  // Also support standalone stores without a native log. No graph or body materialization.
  for (const dir of directories(source.rootDir)) {
    if (known.has(dir) || !existsSync(join(dir, SQLITE_DB_FILENAME))) continue
    try {
      const meta = SqliteContextBackend.describeWorkspace(dir)
      if (!meta.projectRoot) continue
      remember({
        cwd: resolve(meta.projectRoot), id: meta.id, title: meta.title.slice(0, 96), dir, updatedAt: meta.updatedAt,
        subagent: !!meta.parent, ...(meta.parent ? { parent: meta.parent } : {}),
      })
    } catch { warnings.push(`Cannot read workspace metadata: ${dir.split(/[/\\]/).at(-1)}`) }
  }
  // Compare recorded directory names, never resolve user input as a storage path.
  async function findExternal(labels: Map<string, string>) {
    const missing = new Set([...fallbackIds].filter(id => !entries.has(id) && !labels.has(id)))
    if (!missing.size) return external
    for (const project of directories(source.sessionsRoot)) {
      let dirs: string[]
      try { dirs = directories(project) } catch { warnings.push(`Cannot read session directory: ${basename(project)}`); continue }
      for (const dir of dirs) {
        const id = basename(dir)
        if (!missing.has(id)) continue
        const log = sessionLog(dir)
        if (!log) continue
        try {
          const entry = await preview(log, source, id)
          if (entry && entry.cwd !== source.cwd) remember(entry)
        } catch { warnings.push(`Cannot read session header: ${id}`) }
      }
    }
    return external
  }
  for (const entry of entries.values()) {
    if (!entry.dir) continue
    for (const file of [SQLITE_DB_FILENAME, SQLITE_DB_FILENAME + '-wal']) {
      const mtime = statSync(join(entry.dir, file), { throwIfNoEntry: false })?.mtimeMs
      if (mtime) entry.updatedAt = Math.max(entry.updatedAt, mtime)
    }
  }
  const sessions = [...entries.values()].sort((a, b) => b.updatedAt - a.updatedAt || a.id.localeCompare(b.id))
  return { sessions, warnings, findExternal }
}
