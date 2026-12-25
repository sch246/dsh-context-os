import { randomUUID } from 'node:crypto'
import {
  closeSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync, type StatementSync } from 'node:sqlite'
import { inspectDatabase } from './inspect.ts'
import YAML from 'yaml'
import {
  compileActiveView,
  effectiveChildren,
  makeActiveViewCacheKey,
  serializeNodeBodyContent,
  type CompiledActiveEntry,
  type CompiledActiveView,
} from '../active-view.ts'
import { filterValidToolMeta, hashContent, materializeGraph } from '../materialize.ts'
import { computeMinNextSlotSeq } from '../slot-ids.ts'
import {
  CONTEXT_GRAPH_VERSION,
  type AutoGroupMeta,
  type ContextCursor,
  type ContextNodeKind,
  type ContextNodeMeta,
  type ContextNodeOrigin,
  type ContextSlice,
  type ContextWorkspaceGraph,
  type FileRefConfig,
  type LoadedNodeContent,
  type ManagedPolicy,
  type MaterializedContext,
  type Placement,
  type RemoveRangePlan,
  type SiblingBranchInfo,
  type ToolCallDisplayMeta,
  type ToolExchangeBody,
  type ToolPairBody,
} from '../types.ts'
import {
  ContextValidationError,
  hasLegacyViewCursor,
  LEGACY_COMPRESSION_MESSAGE,
  validateToolExchangeBody,
  validateToolPairBody,
  validateWorkspaceGraph,
} from '../validate.ts'
import {
  applySqlitePragmas,
  initializeSqliteSchema,
  migrateSqliteSchemaV1ToV2,
  migrateSqliteSchemaV2ToV3,
  migrateSqliteSchemaV3ToV4,
  SQLITE_DB_FILENAME,
  SQLITE_SCHEMA_VERSION,
} from './schema.ts'
import {
  SqliteConflictError,
  type BodyFileRecord,
  type CommitGraphOptions,
  type ContextSearchHit,
  type ContextSearchOccurrence,
  type ContextSearchOptions,
  type ContextStorageBackend,
  type ExternalSyncResult,
  type MaterializeBackendOptions,
  type NodeReferenceSummary,
  type ReconcileBodyFilesOptions,
  type SkippedCorruptBody,
} from './storage-backend.ts'

const NODES_DIR = 'nodes'
const GRAPH_BACKUP_FILENAME = 'graph.yaml'
const FTS_TRIGRAM_MIN_CODEPOINTS = 3
const MAX_EXTERNAL_SYNC_RETRIES = 3

type SqlRow = Record<string, unknown>

function asString(v: unknown): string {
  return typeof v === 'string' ? v : String(v ?? '')
}

function asOptionalString(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined
}

function asNumber(v: unknown): number {
  return typeof v === 'number' ? v : Number(v ?? 0)
}

function asOptionalBoolean(v: unknown): boolean | undefined {
  if (v === null || v === undefined) return undefined
  return Number(v) !== 0
}

function parseOptionalJson<T>(v: unknown): T | undefined {
  if (typeof v !== 'string' || v.length === 0) return undefined
  return JSON.parse(v) as T
}

function parseStoredCursor(value: unknown): ContextCursor {
  const cursor = JSON.parse(asString(value)) as ContextCursor
  if (hasLegacyViewCursor(cursor)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])
  return cursor?.kind === 'placement' ? { kind: 'placement', placementId: cursor.placementId } : cursor
}

function hasLegacyCompressionRows(db: DatabaseSync): boolean {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()
  const tableNames = new Set(tables.map((row) => row.name))
  for (const table of ['folds', 'fold_sources', 'view_commits', 'placement_folded_ids']) {
    if (tableNames.has(table) && db.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) return true
  }
  return tableNames.has('branch_heads')
    && db.prepare('SELECT 1 FROM branch_heads WHERE view_version_id IS NOT NULL LIMIT 1').get() !== undefined
}

function collectFrozenBodyFiles(graph: ContextWorkspaceGraph | null): Map<string, string> {
  const visited = new Set<string>()
  const files = new Map<string, string>()
  if (!graph) return files
  const collect = (id: string): void => {
    if (visited.has(id)) return
    visited.add(id)
    const node = graph.nodes[id]
    if (node?.bodyFile) files.set(id, node.bodyFile)
    node?.children?.forEach(collect)
  }
  for (const node of Object.values(graph.nodes)) {
    if (!node.compression) continue
    const frozenSlots = new Set(node.compression.frozenSlotIds)
    node.children?.forEach((child, index) => {
      if (frozenSlots.has(node.childSlotIds![index]!)) collect(child)
    })
  }
  return files
}

function toSqlNullableBool(v: boolean | undefined): number | null {
  if (v === undefined) return null
  return v ? 1 : 0
}

function isToolJsonKind(kind: ContextNodeKind): boolean {
  return kind === 'tool-exchange' || kind === 'tool-pair'
}

function bodyFileExtension(kind: ContextNodeKind): string {
  return isToolJsonKind(kind) ? 'tool.json' : 'md'
}

function sanitizeNodeIdForFilename(nodeId: string): string {
  const safe = nodeId.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_')
  return safe.length > 0 ? safe : 'node'
}

function makeVersionedBodyFile(nodeId: string, kind: ContextNodeKind, revision: number): string {
  const safeId = sanitizeNodeIdForFilename(nodeId)
  const ext = bodyFileExtension(kind)
  return `${NODES_DIR}/${safeId}.r${revision}.${randomUUID().slice(0, 8)}.${ext}`
}

function fsyncDirBestEffort(dirPath: string): void {
  let fd: number | undefined
  try {
    fd = openSync(dirPath, 'r')
    fsyncSync(fd)
  } catch {
    // Some platforms/filesystems disallow fsync on directory descriptors; ignore cleanly.
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // ignore
      }
    }
  }
}

/**
 * Durable no-clobber file creation:
 * 1. Write bytes to an exclusive sibling temp file and fsync its contents.
 * 2. Publish atomically via POSIX linkSync so an existing destination can NEVER be overwritten.
 * 3. Fall back to exclusive O_CREAT|O_EXCL write if the filesystem does not support hard links.
 */
function durableNoClobberWriteFile(filePath: string, content: string): void {
  const parent = dirname(filePath)
  mkdirSync(parent, { recursive: true })
  const tmpPath = `${filePath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  let fd: number | undefined
  try {
    fd = openSync(tmpPath, 'wx')
    writeFileSync(fd, content, 'utf8')
    fsyncSync(fd)
    closeSync(fd)
    fd = undefined
    try {
      linkSync(tmpPath, filePath)
    } catch (linkError) {
      const code = (linkError as NodeJS.ErrnoException | undefined)?.code
      if (code === 'EXDEV' || code === 'EPERM' || code === 'ENOSYS' || code === 'ENOTSUP') {
        const directFd = openSync(filePath, 'wx')
        try {
          writeFileSync(directFd, content, 'utf8')
          fsyncSync(directFd)
        } finally {
          closeSync(directFd)
        }
      } else {
        throw linkError
      }
    }
  } finally {
    if (fd !== undefined) {
      try {
        closeSync(fd)
      } catch {
        // ignore
      }
    }
    try {
      if (existsSync(tmpPath)) unlinkSync(tmpPath)
    } catch {
      // ignore
    }
  }
}

function serializeBodyContent(kind: ContextNodeKind, body: LoadedNodeContent | undefined): string {
  return serializeNodeBodyContent(kind, body)
}

export function extractFtsBodyText(node: ContextNodeMeta, body: LoadedNodeContent | undefined): string {
  if (node.kind === 'tool-exchange') {
    const ex = body?.toolExchange
    if (!ex) return ''
    const parts: string[] = []
    if (ex.assistantText) parts.push(ex.assistantText)
    if (ex.reasoning) parts.push(ex.reasoning)
    for (const call of ex.calls) {
      parts.push(`${call.name} ${call.arguments}`)
    }
    for (const res of ex.results) {
      parts.push(`${res.name} ${res.content}`)
    }
    return parts.join('\n')
  }
  if (node.kind === 'tool-pair') {
    const pair = body?.toolPair
    if (!pair) return ''
    return [
      `${pair.call.name} ${pair.call.arguments}`,
      `${pair.result.name} ${pair.result.content}`,
    ].join('\n')
  }
  const text = body?.text ?? node.inlineText ?? ''
  if (node.reasoning && node.reasoning.length > 0) {
    return text.length > 0 ? `${text}\n${node.reasoning}` : node.reasoning
  }
  return text
}

function isInternalBodyFileName(entry: string): boolean {
  if (entry.startsWith('.') || entry.endsWith('.tmp')) return false
  return entry.endsWith('.md') || entry.endsWith('.tool.json')
}

function normalizeUnicodeLower(value: string): string {
  return value.normalize('NFC').toLowerCase()
}

function cleanupDbFilesBestEffort(dbPath: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const p = `${dbPath}${suffix}`
    if (existsSync(p)) {
      try {
        rmSync(p, { force: true })
      } catch {
        // best-effort cleanup
      }
    }
  }
}

function buildFtsTrigramQuery(rawQuery: string): string {
  const escaped = rawQuery.replace(/"/g, '""')
  return `"${escaped}"`
}

function buildSnippet(title: string, bodyText: string, query: string): string {
  const lowerQuery = normalizeUnicodeLower(query)
  const normBody = bodyText.normalize('NFC')
  const lowerBody = normBody.toLowerCase()
  const bodyIdx = lowerBody.indexOf(lowerQuery)
  if (bodyIdx >= 0) {
    const start = Math.max(0, bodyIdx - 40)
    const end = Math.min(normBody.length, bodyIdx + lowerQuery.length + 80)
    const prefix = start > 0 ? '…' : ''
    const suffix = end < normBody.length ? '…' : ''
    return `${prefix}${normBody.slice(start, end).replace(/\s+/g, ' ').trim()}${suffix}`
  }
  const lowerTitle = normalizeUnicodeLower(title)
  if (lowerTitle.includes(lowerQuery)) {
    return title
  }
  const fallback = bodyText.replace(/\s+/g, ' ').trim()
  return fallback.length > 120 ? `${fallback.slice(0, 120)}…` : fallback || title
}

function normalizeRelBodyPath(workspaceDir: string, input: string): string {
  const absRoot = resolve(workspaceDir)
  const absTarget = isAbsolute(input) ? resolve(input) : resolve(absRoot, input)
  return relative(absRoot, absTarget).replace(/\\/g, '/')
}

export function parseRawBodyFile(
  nodeId: string,
  kind: ContextNodeKind,
  relPath: string,
  raw: string,
): LoadedNodeContent {
  if (kind === 'tool-exchange') {
    let exchange: ToolExchangeBody
    try {
      exchange = JSON.parse(raw) as ToolExchangeBody
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new ContextValidationError([`Node "${nodeId}" tool file "${relPath}" is invalid JSON: ${detail}`])
    }
    const issues = validateToolExchangeBody(nodeId, exchange)
    if (issues.length > 0) {
      throw new ContextValidationError(issues)
    }
    return { toolExchange: exchange }
  }
  if (kind === 'tool-pair') {
    let pair: ToolPairBody
    try {
      pair = JSON.parse(raw) as ToolPairBody
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new ContextValidationError([`Node "${nodeId}" tool file "${relPath}" is invalid JSON: ${detail}`])
    }
    const issues = validateToolPairBody(nodeId, pair)
    if (issues.length > 0) {
      throw new ContextValidationError(issues)
    }
    return { toolPair: pair }
  }
  return { text: raw }
}

export interface SqliteBackendOptions {
  dbFilename?: string
}

interface PendingBodySync {
  nodeId: string
  kind: ContextNodeKind
  title: string
  reasoning: string | undefined
  relPath: string
  parsed: LoadedNodeContent
  actualHash: string
  byteSize: number
  mtimeMs: number
  existingToolMeta: Record<string, ToolCallDisplayMeta> | undefined
  expectedTrackedHash: string | null
}

export class SqliteContextBackend implements ContextStorageBackend {
  readonly dir: string
  readonly kind = 'sqlite' as const
  readonly dbPath: string
  private readonly db: DatabaseSync
  private readonly selectNode: StatementSync
  private readonly selectNodeChildren: StatementSync
  private readonly selectEffectiveChildren: StatementSync
  private readonly selectNodeSources: StatementSync
  private readonly selectBodyFile: StatementSync
  private closed = false
  private yamlBackupCache: { mtimeMs: number; size: number; files: ReadonlySet<string> } | null = null

  private constructor(dir: string, dbPath: string, db: DatabaseSync) {
    this.dir = dir
    this.dbPath = dbPath
    this.db = db
    this.db.function('unicode_lower', { deterministic: true }, (value: unknown) =>
      typeof value === 'string' ? normalizeUnicodeLower(value) : '',
    )
    this.selectNode = db.prepare('SELECT * FROM nodes WHERE id = ?')
    this.selectNodeChildren = db.prepare(
      'SELECT child_id, slot_id FROM container_children WHERE container_id = ? ORDER BY position',
    )
    // The independent subquery builds the frozen slot set once and only projected edges reach JS.
    this.selectEffectiveChildren = db.prepare(
      `SELECT child_id, slot_id FROM container_children
        WHERE container_id = ? AND slot_id NOT IN (SELECT value FROM json_each(?, '$.frozenSlotIds'))
        ORDER BY position`,
    )
    this.selectNodeSources = db.prepare('SELECT source_id FROM node_sources WHERE node_id = ? ORDER BY position')
    this.selectBodyFile = db.prepare(
      'SELECT node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at FROM node_body_files WHERE node_id = ?',
    )
    // Prime YAML backup body file protection set on open/create.
    this.getYamlBackupBodyFiles()
  }

  /**
   * Read and cache bodyFile paths referenced by `graph.yaml` (if present in the workspace),
   * so neither online targeted reclamation nor offline GC can ever destroy rollback backup files.
   */
  getYamlBackupBodyFiles(): ReadonlySet<string> {
    const yamlPath = join(this.dir, GRAPH_BACKUP_FILENAME)
    if (!existsSync(yamlPath)) {
      this.yamlBackupCache = null
      return new Set<string>()
    }
    try {
      const st = statSync(yamlPath)
      if (
        this.yamlBackupCache
        && this.yamlBackupCache.mtimeMs === st.mtimeMs
        && this.yamlBackupCache.size === st.size
      ) {
        return this.yamlBackupCache.files
      }
      const parsed = YAML.parse(readFileSync(yamlPath, 'utf8')) as {
        nodes?: Record<string, { bodyFile?: unknown }>
      } | null
      const files = new Set<string>()
      if (parsed && typeof parsed === 'object' && parsed.nodes && typeof parsed.nodes === 'object') {
        for (const node of Object.values(parsed.nodes)) {
          if (node && typeof node === 'object' && typeof node.bodyFile === 'string' && node.bodyFile.length > 0) {
            if (!node.bodyFile.startsWith('/') && !node.bodyFile.includes('..')) {
              files.add(normalizeRelBodyPath(this.dir, node.bodyFile))
            }
          }
        }
      }
      this.yamlBackupCache = { mtimeMs: st.mtimeMs, size: st.size, files }
      return files
    } catch {
      // Fail-safe: keep previously cached protection set if graph.yaml is momentarily unreadable.
      return this.yamlBackupCache?.files ?? new Set<string>()
    }
  }

  static getDbPath(workspaceDir: string, dbFilename = SQLITE_DB_FILENAME): string {
    return join(resolve(workspaceDir), dbFilename)
  }

  static exists(workspaceDir: string, dbFilename = SQLITE_DB_FILENAME): boolean {
    return existsSync(SqliteContextBackend.getDbPath(workspaceDir, dbFilename))
  }

  /** Directory lookup without migrations, body reads, or an active view. */
  static describeWorkspace(dir: string) {
    return inspectDatabase(join(dir, SQLITE_DB_FILENAME), db => {
      const row = db.prepare(`SELECT workspace_id, title, project_root, active_cursor_json, lineage_json, updated_at,
        (SELECT count(*) FROM placements p WHERE NOT EXISTS
          (SELECT 1 FROM placements child WHERE child.parent_id = p.id)) AS branches
        FROM workspace_meta WHERE singleton = 1`).get() as SqlRow
      return {
        id: asString(row.workspace_id), title: asString(row.title), projectRoot: asOptionalString(row.project_root),
        active: parseStoredCursor(row.active_cursor_json), branches: asNumber(row.branches), updatedAt: asNumber(row.updated_at),
        parent: parseOptionalJson<{ parentSessionId?: string }>(row.lineage_json)?.parentSessionId,
      }
    })
  }

  /** Count distinct user messages mounted in the placement tree, including frozen
   * children. Imported nodes often share a timestamp, so retain placement order
   * and physical sibling order. Read at most one short body prefix. */
  static describeUserMessages(dir: string) {
    return inspectDatabase(join(dir, SQLITE_DB_FILENAME), db => {
      const row = db.prepare(`WITH RECURSIVE mounted(id, t, pos, path) AS (
        SELECT node_id, created_at, rowid, '' FROM placements
        UNION ALL
        SELECT c.child_id, m.t, m.pos, m.path || printf('/%09d', c.position)
        FROM mounted m JOIN container_children c ON c.container_id = m.id
      ), users AS (
        SELECT n.id, m.t, m.pos, m.path, json_extract(n.origin_json, '$.messageId') AS origin
        FROM mounted m JOIN nodes n ON n.id = m.id WHERE n.kind = 'user'
      ) SELECT (SELECT count(*) FROM (SELECT DISTINCT origin, CASE WHEN origin IS NULL THEN id END FROM users)) AS total,
        n.body_file, substr(n.inline_text, 1, 256) AS preview
        FROM nodes n WHERE n.id = (SELECT id FROM users ORDER BY t DESC, pos DESC, path DESC LIMIT 1)`).get()
      if (!row) return { userCount: 0, lastUser: '' }
      let lastUser = asOptionalString(row.preview) ?? ''
      if (row.body_file) {
        const fd = openSync(join(dir, asString(row.body_file)), 'r')
        try {
          const buf = Buffer.alloc(1024)
          lastUser = buf.toString('utf8', 0, readSync(fd, buf, 0, buf.length, 0))
        } finally { closeSync(fd) }
      }
      return { userCount: asNumber(row.total), lastUser }
    })
  }

  /** Detached graph. In particular this never reconciles external edits into SQLite. */
  static inspectGraph(dir: string) {
    const path = join(dir, SQLITE_DB_FILENAME)
    return inspectDatabase(path, db => new SqliteContextBackend(dir, path, db).loadGraph())
  }

  /** Lightweight read of workspace ID without loading bodies or full graph. */
  static readWorkspaceIdFromDisk(workspaceDir: string, dbFilename = SQLITE_DB_FILENAME): string | undefined {
    const dbPath = SqliteContextBackend.getDbPath(workspaceDir, dbFilename)
    if (!existsSync(dbPath)) return undefined
    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath, { readOnly: true })
      const row = db
        .prepare('SELECT workspace_id FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      const id = asOptionalString(row?.workspace_id)
      return id && id.trim().length > 0 ? id : undefined
    } catch {
      return undefined
    } finally {
      try {
        db?.close()
      } catch {
        // ignore close errors on read-only probe
      }
    }
  }

  /**
   * Create and initialize a new Plan A SQLite workspace database.
   * Enforces strict no-clobber creation (refuses to overwrite an existing DB file).
   */
  static create(
    workspaceDir: string,
    graph: ContextWorkspaceGraph,
    bodies: ReadonlyMap<string, LoadedNodeContent> = new Map(),
    options: SqliteBackendOptions & {
      importSourceYamlHash?: string
      importedAt?: number
      bindExistingBodyFiles?: boolean
    } = {},
  ): SqliteContextBackend {
    const absDir = resolve(workspaceDir)
    mkdirSync(absDir, { recursive: true })
    if (!options.bindExistingBodyFiles) {
      mkdirSync(join(absDir, NODES_DIR), { recursive: true })
    }
    const dbPath = SqliteContextBackend.getDbPath(absDir, options.dbFilename)
    // Atomic OS-level no-clobber check so create() can NEVER open/overwrite an existing DB.
    let exclusiveFd: number
    try {
      exclusiveFd = openSync(dbPath, 'wx')
    } catch (error) {
      const code = (error as NodeJS.ErrnoException | undefined)?.code
      if (code === 'EEXIST') {
        const err = new Error(`SQLite workspace database already exists at "${dbPath}"`) as NodeJS.ErrnoException
        err.code = 'EEXIST'
        throw err
      }
      throw error
    }
    closeSync(exclusiveFd)

    let db: DatabaseSync | undefined
    try {
      db = new DatabaseSync(dbPath)
      initializeSqliteSchema(db)
      const backend = new SqliteContextBackend(absDir, dbPath, db)
      backend.commitGraph(null, graph, bodies, {
        keepObsoleteBodyFiles: true,
        ...(options.bindExistingBodyFiles ? { bindExistingBodyFiles: true } : {}),
      })
      if (options.importSourceYamlHash !== undefined || options.importedAt !== undefined) {
        db.prepare(
          `UPDATE workspace_meta
             SET import_status = 'ready',
                 import_source_yaml_hash = COALESCE(?, import_source_yaml_hash),
                 imported_at = COALESCE(?, imported_at)
           WHERE singleton = 1`,
        ).run(options.importSourceYamlHash ?? null, options.importedAt ?? null)
      }
      return backend
    } catch (error) {
      try {
        db?.close()
      } catch {
        // ignore
      }
      cleanupDbFilesBestEffort(dbPath)
      throw error
    }
  }

  /**
   * Open an existing Plan A SQLite workspace database.
   * Performs a read-only probe first so empty, corrupt, or unsupported future-version
   * files are never mutated before being rejected.
   */
  static open(workspaceDir: string, options: SqliteBackendOptions = {}): SqliteContextBackend {
    const absDir = resolve(workspaceDir)
    const dbPath = SqliteContextBackend.getDbPath(absDir, options.dbFilename)
    if (!existsSync(dbPath)) {
      throw new ContextValidationError([`Missing ${options.dbFilename ?? SQLITE_DB_FILENAME} in "${absDir}"`])
    }

    let probe: DatabaseSync | undefined
    let schemaVersion = 0
    try {
      probe = new DatabaseSync(dbPath, { readOnly: true })
      const tableRow = probe
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'workspace_meta'")
        .get() as SqlRow | undefined
      if (!tableRow) {
        throw new ContextValidationError([`Corrupt SQLite workspace "${dbPath}": missing workspace_meta table`])
      }
      const meta = probe
        .prepare('SELECT schema_version, import_status, active_cursor_json FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (!meta) {
        throw new ContextValidationError([`Corrupt SQLite workspace "${dbPath}": missing workspace_meta row`])
      }
      if (asString(meta.import_status) !== 'ready') {
        throw new ContextValidationError([
          `Incomplete SQLite workspace import in "${dbPath}" (status="${asString(meta.import_status)}")`,
        ])
      }
      schemaVersion = asNumber(meta.schema_version)
      if (!Number.isInteger(schemaVersion) || schemaVersion < 1 || schemaVersion > SQLITE_SCHEMA_VERSION) {
        throw new ContextValidationError([
          `Unsupported SQLite schema version ${schemaVersion} (supported: 1..${SQLITE_SCHEMA_VERSION})`,
        ])
      }
      if (hasLegacyCompressionRows(probe) || hasLegacyViewCursor(JSON.parse(asString(meta.active_cursor_json)))) {
        throw new ContextValidationError([`${LEGACY_COMPRESSION_MESSAGE}: "${dbPath}"`])
      }
    } catch (error) {
      if (error instanceof ContextValidationError) {
        throw error
      }
      const detail = error instanceof Error ? error.message : String(error)
      throw new ContextValidationError([`Corrupt SQLite workspace "${dbPath}": ${detail}`])
    } finally {
      try {
        probe?.close()
      } catch {
        // ignore
      }
    }

    const db = new DatabaseSync(dbPath)
    try {
      applySqlitePragmas(db)
      if (schemaVersion < 2) {
        migrateSqliteSchemaV1ToV2(db)
        schemaVersion = 2
      }
      if (schemaVersion < 3) {
        migrateSqliteSchemaV2ToV3(db)
        schemaVersion = 3
      }
      if (schemaVersion < 4) {
        migrateSqliteSchemaV3ToV4(db)
      }
      return new SqliteContextBackend(absDir, dbPath, db)
    } catch (error) {
      try {
        db.close()
      } catch {
        // ignore
      }
      throw error
    }
  }

  private assertOpen(): void {
    if (this.closed) {
      throw new Error(`SqliteContextBackend for "${this.dir}" is already closed`)
    }
  }

  close(): void {
    if (this.closed) return
    this.closed = true
    this.db.close()
  }

  /**
   * Checkpoint WAL and switch journal mode back to DELETE before closing so the single
   * database file is 100% self-contained for atomic POSIX `linkSync` publication.
   */
  closeForPublish(): void {
    if (this.closed) return
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      this.db.exec('PRAGMA journal_mode = DELETE')
    } finally {
      this.closed = true
      this.db.close()
    }
  }

  getImportMeta(): {
    importStatus: string
    importSourceYamlHash?: string
    importedAt?: number
  } {
    this.assertOpen()
    const row = this.db
      .prepare('SELECT import_status, import_source_yaml_hash, imported_at FROM workspace_meta WHERE singleton = 1')
      .get() as SqlRow | undefined
    const hash = asOptionalString(row?.import_source_yaml_hash)
    const importedAt = row?.imported_at === null || row?.imported_at === undefined ? undefined : asNumber(row.imported_at)
    return {
      importStatus: asString(row?.import_status ?? 'ready'),
      ...(hash !== undefined ? { importSourceYamlHash: hash } : {}),
      ...(importedAt !== undefined ? { importedAt } : {}),
    }
  }

  readWorkspaceId(): string | undefined {
    this.assertOpen()
    const row = this.db
      .prepare('SELECT workspace_id FROM workspace_meta WHERE singleton = 1')
      .get() as SqlRow | undefined
    const id = asOptionalString(row?.workspace_id)
    return id && id.trim().length > 0 ? id : undefined
  }

  getRevision(): number {
    this.assertOpen()
    const row = this.db
      .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
      .get() as SqlRow | undefined
    return asNumber(row?.revision)
  }

  getActiveCursor(): ContextCursor {
    this.assertOpen()
    const row = this.db
      .prepare('SELECT active_cursor_json FROM workspace_meta WHERE singleton = 1')
      .get() as SqlRow | undefined
    if (!row || typeof row.active_cursor_json !== 'string') {
      return { kind: 'empty' }
    }
    return parseStoredCursor(row.active_cursor_json)
  }

  getBodyFileRecord(nodeId: string): BodyFileRecord | undefined {
    this.assertOpen()
    const row = this.selectBodyFile.get(nodeId) as SqlRow | undefined
    if (!row) return undefined
    return {
      nodeId: asString(row.node_id),
      relPath: asString(row.rel_path),
      kind: asString(row.kind) as ContextNodeKind,
      contentHash: asString(row.content_hash),
      byteSize: asNumber(row.byte_size),
      mtimeMs: asNumber(row.mtime_ms),
      updatedAt: asNumber(row.updated_at),
    }
  }

  getAllBodyFileRecords(): Map<string, BodyFileRecord> {
    this.assertOpen()
    const rows = this.db
      .prepare(
        `SELECT node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at
           FROM node_body_files`,
      )
      .all() as SqlRow[]
    const records = new Map<string, BodyFileRecord>()
    for (const row of rows) {
      const nodeId = asString(row.node_id)
      records.set(nodeId, {
        nodeId,
        relPath: asString(row.rel_path),
        kind: asString(row.kind) as ContextNodeKind,
        contentHash: asString(row.content_hash),
        byteSize: asNumber(row.byte_size),
        mtimeMs: asNumber(row.mtime_ms),
        updatedAt: asNumber(row.updated_at),
      })
    }
    return records
  }

  private hydrateNodeMeta(
    row: SqlRow,
    children: string[] | undefined,
    childSlotIds: string[] | undefined,
    sources: string[] | undefined,
  ): ContextNodeMeta {
    const bodyFile = asOptionalString(row.body_file)
    const inlineText = asOptionalString(row.inline_text)
    const reasoning = asOptionalString(row.reasoning)
    const replayState = parseOptionalJson<unknown>(row.replay_state_json)
    const replayStateContentHash = asOptionalString(row.replay_state_content_hash)
    const pinned = asOptionalBoolean(row.pinned)
    const fileRef = parseOptionalJson<FileRefConfig>(row.file_ref_json)
    const managed = asOptionalString(row.managed) as ManagedPolicy | undefined
    const model = parseOptionalJson<{ provider: string; model: string }>(row.model_json)
    const origin = parseOptionalJson<ContextNodeOrigin>(row.origin_json)
    const contentBlocks = parseOptionalJson<unknown[]>(row.content_blocks_json)
    const toolMeta = parseOptionalJson<Record<string, ToolCallDisplayMeta>>(row.tool_meta_json)
    const messageSource = parseOptionalJson<Record<string, unknown>>(row.message_source_json)
    const messageRole = asOptionalString(row.message_role) as 'user' | 'developer' | undefined
    const trigger = asOptionalBoolean(row.trigger_flag)
    const autoGroup = parseOptionalJson<AutoGroupMeta>(row.auto_group_json)
    const compression = parseOptionalJson<ContextNodeMeta['compression']>(row.compression_json)
    const stepId = asOptionalString(row.step_id)
    const hasChildrenArray = Number(row.has_children_array ?? 0) !== 0
    const hasSourcesArray = Number(row.has_sources_array ?? 0) !== 0

    const resolvedChildren = children !== undefined ? children : hasChildrenArray ? [] : undefined
    const resolvedChildSlotIds =
      resolvedChildren !== undefined && childSlotIds !== undefined && childSlotIds.length === resolvedChildren.length
        ? childSlotIds
        : undefined
    const resolvedSources = sources !== undefined ? sources : hasSourcesArray ? [] : undefined

    return {
      id: asString(row.id),
      kind: asString(row.kind) as ContextNodeKind,
      title: asString(row.title),
      ...(bodyFile !== undefined ? { bodyFile } : {}),
      ...(inlineText !== undefined ? { inlineText } : {}),
      ...(reasoning !== undefined ? { reasoning } : {}),
      ...(replayState !== undefined ? { replayState } : {}),
      ...(replayStateContentHash !== undefined ? { replayStateContentHash } : {}),
      ...(pinned !== undefined ? { pinned } : {}),
      ...(resolvedSources !== undefined ? { sources: resolvedSources } : {}),
      ...(resolvedChildren !== undefined ? { children: resolvedChildren } : {}),
      ...(resolvedChildSlotIds !== undefined ? { childSlotIds: resolvedChildSlotIds } : {}),
      ...(stepId !== undefined ? { stepId } : {}),
      ...(fileRef !== undefined ? { fileRef } : {}),
      ...(managed !== undefined ? { managed } : {}),
      ...(model !== undefined ? { model } : {}),
      ...(origin !== undefined ? { origin } : {}),
      ...(contentBlocks !== undefined ? { contentBlocks } : {}),
      ...(toolMeta !== undefined ? { toolMeta } : {}),
      ...(messageSource !== undefined ? { messageSource } : {}),
      ...(messageRole !== undefined ? { messageRole } : {}),
      ...(trigger !== undefined ? { trigger } : {}),
      ...(autoGroup !== undefined ? { autoGroup } : {}),
      ...(compression !== undefined ? { compression } : {}),
      createdAt: asNumber(row.created_at),
      updatedAt: asNumber(row.updated_at),
    }
  }

  private hydratePlacement(row: SqlRow): Placement {
    const slotId = asOptionalString(row.slot_id)
    const omitted = asOptionalBoolean(row.omitted)
    const label = asOptionalString(row.label)

    return {
      id: asString(row.id),
      nodeId: asString(row.node_id),
      parentId: row.parent_id === null || row.parent_id === undefined ? null : asString(row.parent_id),
      ...(slotId !== undefined ? { slotId } : {}),
      ...(omitted !== undefined ? { omitted } : {}),
      ...(label !== undefined ? { label } : {}),
      createdAt: asNumber(row.created_at),
    }
  }

  loadGraph(): ContextWorkspaceGraph {
    this.assertOpen()
    this.db.exec('BEGIN DEFERRED')
    try {
      const metaRow = this.db
        .prepare(
          `SELECT graph_version, workspace_id, title, revision, next_slot_seq, project_root, lineage_json, active_cursor_json
             FROM workspace_meta
            WHERE singleton = 1`,
        )
        .get() as SqlRow | undefined
      if (!metaRow) {
        throw new ContextValidationError([`Missing workspace_meta in "${this.dbPath}"`])
      }

      const childrenByContainer = new Map<string, string[]>()
      const rawChildSlotsByContainer = new Map<string, Array<string | undefined>>()
      const childRows = this.db
        .prepare('SELECT container_id, child_id, slot_id FROM container_children ORDER BY container_id, position')
        .all() as SqlRow[]
      for (const r of childRows) {
        const cid = asString(r.container_id)
        const list = childrenByContainer.get(cid) ?? []
        list.push(asString(r.child_id))
        childrenByContainer.set(cid, list)

        const slotList = rawChildSlotsByContainer.get(cid) ?? []
        slotList.push(asOptionalString(r.slot_id))
        rawChildSlotsByContainer.set(cid, slotList)
      }

      const childSlotIdsByContainer = new Map<string, string[]>()
      for (const [cid, slots] of rawChildSlotsByContainer.entries()) {
        if (slots.length > 0 && slots.every((s): s is string => typeof s === 'string' && s.length > 0)) {
          childSlotIdsByContainer.set(cid, slots)
        }
      }

      const sourcesByNode = new Map<string, string[]>()
      const sourceRows = this.db
        .prepare('SELECT node_id, source_id FROM node_sources ORDER BY node_id, position')
        .all() as SqlRow[]
      for (const r of sourceRows) {
        const nid = asString(r.node_id)
        const list = sourcesByNode.get(nid) ?? []
        list.push(asString(r.source_id))
        sourcesByNode.set(nid, list)
      }

      const nodes: Record<string, ContextNodeMeta> = {}
      const nodeRows = this.db.prepare('SELECT * FROM nodes ORDER BY created_at, id').all() as SqlRow[]
      for (const r of nodeRows) {
        const id = asString(r.id)
        nodes[id] = this.hydrateNodeMeta(
          r,
          childrenByContainer.get(id),
          childSlotIdsByContainer.get(id),
          sourcesByNode.get(id),
        )
      }

      const placements: Record<string, Placement> = {}
      const placementRows = this.db.prepare('SELECT * FROM placements ORDER BY created_at, id').all() as SqlRow[]
      for (const r of placementRows) {
        const id = asString(r.id)
        placements[id] = this.hydratePlacement(r)
      }

      const itemsBySlice = new Map<string, string[]>()
      const rawItemSlotsBySlice = new Map<string, Array<string | undefined>>()
      const sliceItemRows = this.db
        .prepare('SELECT slice_id, node_id, slot_id FROM slice_items ORDER BY slice_id, position')
        .all() as SqlRow[]
      for (const r of sliceItemRows) {
        const sid = asString(r.slice_id)
        const list = itemsBySlice.get(sid) ?? []
        list.push(asString(r.node_id))
        itemsBySlice.set(sid, list)

        const slotList = rawItemSlotsBySlice.get(sid) ?? []
        slotList.push(asOptionalString(r.slot_id))
        rawItemSlotsBySlice.set(sid, slotList)
      }

      const slices: Record<string, ContextSlice> = {}
      const sliceRows = this.db.prepare('SELECT * FROM slices ORDER BY created_at, id').all() as SqlRow[]
      for (const r of sliceRows) {
        const id = asString(r.id)
        const rawSlots = rawItemSlotsBySlice.get(id)
        const itemSlotIds =
          rawSlots && rawSlots.length > 0 && rawSlots.every((s): s is string => typeof s === 'string' && s.length > 0)
            ? rawSlots
            : undefined
        slices[id] = {
          id,
          title: asString(r.title),
          nodeIds: itemsBySlice.get(id) ?? [],
          ...(itemSlotIds !== undefined ? { itemSlotIds } : {}),
          createdAt: asNumber(r.created_at),
          updatedAt: asNumber(r.updated_at),
        }
      }

      const projectRoot = asOptionalString(metaRow.project_root)
      const lineage = parseOptionalJson<{ parentSessionId?: string; isSeeded?: boolean }>(metaRow.lineage_json)
      const nextSlotSeq = Math.max(1, asNumber(metaRow.next_slot_seq) || 1)
      const graph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: asString(metaRow.workspace_id),
        title: asString(metaRow.title),
        revision: asNumber(metaRow.revision),
        nextSlotSeq,
        ...(projectRoot !== undefined ? { projectRoot } : {}),
        ...(lineage !== undefined ? { lineage } : {}),
        activeCursor: parseStoredCursor(metaRow.active_cursor_json),
        nodes,
        placements,
        slices,
      }
      this.db.exec('COMMIT')
      return graph
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // ignore rollback error
      }
      throw error
    }
  }

  getNodeMeta(nodeId: string): ContextNodeMeta | undefined {
    this.assertOpen()
    return this.readNodeMeta(nodeId)
  }

  private readNodeMeta(nodeId: string, effectiveOnly = false): ContextNodeMeta | undefined {
    const row = this.selectNode.get(nodeId) as SqlRow | undefined
    if (!row) return undefined
    const compressionJson = effectiveOnly ? asOptionalString(row.compression_json) : undefined
    let childRows: SqlRow[] = []
    if (compressionJson !== undefined) {
      childRows = this.selectEffectiveChildren.all(nodeId, compressionJson) as SqlRow[]
      row.compression_json = null
    } else if (row.kind === 'container' || !effectiveOnly) {
      childRows = this.selectNodeChildren.all(nodeId) as SqlRow[]
    }
    const sourceRows = this.selectNodeSources.all(nodeId) as SqlRow[]
    const children = childRows.length > 0 ? childRows.map((r) => asString(r.child_id)) : undefined
    const rawChildSlots = childRows.length > 0 ? childRows.map((r) => asOptionalString(r.slot_id)) : undefined
    const childSlotIds =
      rawChildSlots && rawChildSlots.every((s): s is string => typeof s === 'string' && s.length > 0)
        ? rawChildSlots
        : undefined
    const sources = sourceRows.length > 0 ? sourceRows.map((r) => asString(r.source_id)) : undefined
    return this.hydrateNodeMeta(row, children, childSlotIds, sources)
  }

  getNodeFilePath(nodeId: string): string | undefined {
    this.assertOpen()
    const row = this.db.prepare('SELECT body_file FROM nodes WHERE id = ?').get(nodeId) as SqlRow | undefined
    const rel = asOptionalString(row?.body_file)
    return rel ? join(this.dir, rel) : undefined
  }

  private assertFrozenBodyHash(nodeId: string, relPath: string, actualHash: string, trackedHash: string | undefined): void {
    if (actualHash === trackedHash) return
    const frozenAncestor = this.db.prepare(
      `WITH RECURSIVE ancestors(id) AS (
         SELECT ?
         UNION
         SELECT c.container_id FROM container_children c JOIN ancestors a ON a.id = c.child_id
       )
       SELECT 1 FROM ancestors a
         JOIN container_children c ON c.child_id = a.id
         JOIN nodes parent ON parent.id = c.container_id
         JOIN json_each(parent.compression_json, '$.frozenSlotIds') frozen ON frozen.value = c.slot_id
       LIMIT 1`,
    ).get(nodeId)
    if (frozenAncestor) {
      throw new ContextValidationError([`Frozen node "${nodeId}" bodyFile "${relPath}" does not match its committed snapshot`])
    }
  }

  readNodeBody(
    nodeId: string,
    options: { syncExternal?: boolean; onBodyFileRead?: (nodeId: string, relPath: string) => void } = {},
  ): LoadedNodeContent | undefined {
    this.assertOpen()
    for (let attempt = 0; attempt < MAX_EXTERNAL_SYNC_RETRIES; attempt += 1) {
      let snapshotRevision = 0
      let row: SqlRow | undefined
      let tracked: BodyFileRecord | undefined
      this.db.exec('BEGIN DEFERRED')
      try {
        const metaRow = this.db
          .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
          .get() as SqlRow | undefined
        snapshotRevision = asNumber(metaRow?.revision)
        row = this.db
          .prepare('SELECT id, kind, title, body_file, inline_text, reasoning, tool_meta_json FROM nodes WHERE id = ?')
          .get(nodeId) as SqlRow | undefined
        if (row && asOptionalString(row.body_file)) {
          tracked = this.getBodyFileRecord(nodeId)
        }
        this.db.exec('COMMIT')
      } catch (error) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
        throw error
      }

      if (!row) return undefined
      const relPath = asOptionalString(row.body_file)
      if (!relPath) {
        return undefined
      }
      const kind = asString(row.kind) as ContextNodeKind
      const fullPath = join(this.dir, relPath)
      if (!existsSync(fullPath)) {
        throw new ContextValidationError([`Node "${nodeId}" bodyFile "${relPath}" does not exist on disk`])
      }
      options.onBodyFileRead?.(nodeId, relPath)
      const raw = readFileSync(fullPath, 'utf8')
      const actualHash = hashContent(raw)
      this.assertFrozenBodyHash(nodeId, relPath, actualHash, tracked?.relPath === relPath ? tracked.contentHash : undefined)
      const parsed = parseRawBodyFile(nodeId, kind, relPath, raw)

      if (options.syncExternal) {
        if (!tracked || tracked.relPath !== relPath || tracked.contentHash !== actualHash) {
          const st = statSync(fullPath)
          const applied = this.applyPendingBodySyncsInTx(
            [
              {
                nodeId,
                kind,
                title: asString(row.title),
                reasoning: asOptionalString(row.reasoning),
                relPath,
                parsed,
                actualHash,
                byteSize: st.size,
                mtimeMs: st.mtimeMs,
                existingToolMeta: parseOptionalJson<Record<string, ToolCallDisplayMeta>>(row.tool_meta_json),
                expectedTrackedHash: tracked?.contentHash ?? null,
              },
            ],
            snapshotRevision,
          )
          if (!applied) {
            // Concurrent writer replaced the node/revision; re-read fresh state rather than writing stale index.
            continue
          }
        }
      }

      return parsed
    }

    // Final non-writing read if concurrent writers kept racing.
    return this.readNodeBody(nodeId, { syncExternal: false, ...(options.onBodyFileRead ? { onBodyFileRead: options.onBodyFileRead } : {}) })
  }

  syncBodyFile(nodeIdOrRelPath: string): ExternalSyncResult {
    this.assertOpen()
    const normalizedPath = normalizeRelBodyPath(this.dir, nodeIdOrRelPath)

    for (let attempt = 0; attempt < MAX_EXTERNAL_SYNC_RETRIES; attempt += 1) {
      let snapshotRevision = 0
      let nodeRows: SqlRow[] = []
      const trackedByNodeId = new Map<string, BodyFileRecord>()

      this.db.exec('BEGIN DEFERRED')
      try {
        const metaRow = this.db
          .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
          .get() as SqlRow | undefined
        snapshotRevision = asNumber(metaRow?.revision)
        nodeRows = this.db
          .prepare(
            `SELECT id, kind, title, body_file, reasoning, tool_meta_json
               FROM nodes
              WHERE id = ? OR body_file = ?`,
          )
          .all(nodeIdOrRelPath, normalizedPath) as SqlRow[]
        for (const r of nodeRows) {
          const nid = asString(r.id)
          const rec = this.getBodyFileRecord(nid)
          if (rec) trackedByNodeId.set(nid, rec)
        }
        this.db.exec('COMMIT')
      } catch (error) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
        throw error
      }

      if (nodeRows.length === 0) {
        throw new Error(`No tracked node found for "${nodeIdOrRelPath}"`)
      }

      const pending: PendingBodySync[] = []
      const unchangedNodeIds: string[] = []
      const statOnlyRefresh: Array<{
        nodeId: string
        relPath: string
        contentHash: string
        mtimeMs: number
        byteSize: number
      }> = []

      // Validate all matched nodes before touching SQLite so corrupt external writes leave DB intact.
      for (const nodeRow of nodeRows) {
        const nodeId = asString(nodeRow.id)
        const relPath = asOptionalString(nodeRow.body_file)
        if (!relPath) {
          unchangedNodeIds.push(nodeId)
          continue
        }
        const fullPath = join(this.dir, relPath)
        if (!existsSync(fullPath)) {
          throw new ContextValidationError([`Node "${nodeId}" bodyFile "${relPath}" does not exist on disk`])
        }
        const kind = asString(nodeRow.kind) as ContextNodeKind
        const raw = readFileSync(fullPath, 'utf8')
        const st = statSync(fullPath)
        const actualHash = hashContent(raw)
        const tracked = trackedByNodeId.get(nodeId)
        this.assertFrozenBodyHash(nodeId, relPath, actualHash, tracked?.relPath === relPath ? tracked.contentHash : undefined)
        const parsed = parseRawBodyFile(nodeId, kind, relPath, raw)

        if (tracked && tracked.relPath === relPath && tracked.contentHash === actualHash) {
          if (tracked.mtimeMs !== st.mtimeMs || tracked.byteSize !== st.size) {
            statOnlyRefresh.push({
              nodeId,
              relPath,
              contentHash: actualHash,
              mtimeMs: st.mtimeMs,
              byteSize: st.size,
            })
          }
          unchangedNodeIds.push(nodeId)
        } else {
          pending.push({
            nodeId,
            kind,
            title: asString(nodeRow.title),
            reasoning: asOptionalString(nodeRow.reasoning),
            relPath,
            parsed,
            actualHash,
            byteSize: st.size,
            mtimeMs: st.mtimeMs,
            existingToolMeta: parseOptionalJson<Record<string, ToolCallDisplayMeta>>(nodeRow.tool_meta_json),
            expectedTrackedHash: tracked?.contentHash ?? null,
          })
        }
      }

      for (const r of statOnlyRefresh) {
        this.db
          .prepare(
            `UPDATE node_body_files
                SET mtime_ms = ?, byte_size = ?
              WHERE node_id = ? AND rel_path = ? AND content_hash = ?`,
          )
          .run(r.mtimeMs, r.byteSize, r.nodeId, r.relPath, r.contentHash)
      }

      if (pending.length > 0) {
        const applied = this.applyPendingBodySyncsInTx(pending, snapshotRevision)
        if (!applied) {
          continue
        }
      }

      return {
        changedNodeIds: pending.map((p) => p.nodeId),
        unchangedNodeIds,
        revision: this.getRevision(),
      }
    }

    return {
      changedNodeIds: [],
      unchangedNodeIds: [],
      revision: this.getRevision(),
    }
  }

  /**
   * Concurrency-safe index-only sync transaction.
   * Re-verifies inside BEGIN IMMEDIATE that workspace_meta.revision, nodes.body_file, and
   * previous node_body_files.content_hash have not changed concurrently; returns `false` on
   * conflict without writing stale snapshots. Never bumps workspace_meta.revision.
   */
  private applyPendingBodySyncsInTx(
    pending: ReadonlyArray<PendingBodySync>,
    expectedRevision: number,
  ): boolean {
    if (pending.length === 0) return true
    const now = Date.now()
    let inTx = false
    try {
      this.db.exec('BEGIN IMMEDIATE')
      inTx = true

      const metaRow = this.db
        .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (!metaRow || asNumber(metaRow.revision) !== expectedRevision) {
        this.db.exec('ROLLBACK')
        inTx = false
        return false
      }

      const checkNodeStmt = this.db.prepare(
        `SELECT n.body_file, b.content_hash AS tracked_hash
           FROM nodes n
           LEFT JOIN node_body_files b ON b.node_id = n.id
          WHERE n.id = ?`,
      )
      for (const item of pending) {
        const current = checkNodeStmt.get(item.nodeId) as SqlRow | undefined
        if (!current) {
          this.db.exec('ROLLBACK')
          inTx = false
          return false
        }
        const currentBodyFile = asOptionalString(current.body_file)
        const currentTrackedHash = asOptionalString(current.tracked_hash) ?? null
        if (currentBodyFile !== item.relPath || currentTrackedHash !== item.expectedTrackedHash) {
          this.db.exec('ROLLBACK')
          inTx = false
          return false
        }
        this.assertFrozenBodyHash(item.nodeId, item.relPath, item.actualHash, currentTrackedHash ?? undefined)
      }

      const upsertBody = this.db.prepare(
        `INSERT INTO node_body_files (node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(node_id) DO UPDATE SET
           rel_path = excluded.rel_path,
           kind = excluded.kind,
           content_hash = excluded.content_hash,
           byte_size = excluded.byte_size,
           mtime_ms = excluded.mtime_ms,
           updated_at = excluded.updated_at`,
      )
      const updateNodeToolMeta = this.db.prepare('UPDATE nodes SET tool_meta_json = ?, updated_at = ? WHERE id = ?')
      const updateNodeTime = this.db.prepare('UPDATE nodes SET updated_at = ? WHERE id = ?')
      const deleteFts = this.db.prepare('DELETE FROM node_fts WHERE node_id = ?')
      const insertFts = this.db.prepare('INSERT INTO node_fts (node_id, title, body_text) VALUES (?, ?, ?)')

      for (const item of pending) {
        upsertBody.run(item.nodeId, item.relPath, item.kind, item.actualHash, item.byteSize, item.mtimeMs, now)
        if (isToolJsonKind(item.kind) && item.existingToolMeta) {
          const dummyNode: ContextNodeMeta = {
            id: item.nodeId,
            kind: item.kind,
            title: item.title,
            toolMeta: item.existingToolMeta,
            createdAt: now,
            updatedAt: now,
          }
          const validMeta = filterValidToolMeta(
            dummyNode,
            item.kind === 'tool-pair' ? item.parsed.toolPair : item.parsed.toolExchange,
          )
          updateNodeToolMeta.run(validMeta ? JSON.stringify(validMeta) : null, now, item.nodeId)
        } else {
          updateNodeTime.run(now, item.nodeId)
        }
        const dummyForFts: ContextNodeMeta = {
          id: item.nodeId,
          kind: item.kind,
          title: item.title,
          ...(item.reasoning !== undefined ? { reasoning: item.reasoning } : {}),
          createdAt: now,
          updatedAt: now,
        }
        deleteFts.run(item.nodeId)
        insertFts.run(item.nodeId, item.title, extractFtsBodyText(dummyForFts, item.parsed))
      }

      this.db.exec('COMMIT')
      inTx = false
      return true
    } catch (error) {
      if (inTx) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
      }
      throw error
    }
  }

  /**
   * Reconcile a specific set of node IDs against SQLite's persisted `node_body_files` records.
   */
  syncNodeBodyFiles(
    nodeIds: Iterable<string>,
    options: ReconcileBodyFilesOptions = {},
  ): ExternalSyncResult {
    this.assertOpen()
    const targetIds = [...new Set(nodeIds)]
    if (targetIds.length === 0) {
      return { changedNodeIds: [], unchangedNodeIds: [], revision: this.getRevision() }
    }
    return this.reconcileNodesInternal(targetIds, options)
  }

  reconcileAllBodyFiles(options: ReconcileBodyFilesOptions = {}): ExternalSyncResult {
    this.assertOpen()
    return this.reconcileNodesInternal(null, options)
  }

  private reconcileNodesInternal(
    filterNodeIds: readonly string[] | null,
    options: ReconcileBodyFilesOptions,
  ): ExternalSyncResult {
    for (let attempt = 0; attempt < MAX_EXTERNAL_SYNC_RETRIES; attempt += 1) {
      let snapshotRevision = 0
      let rows: SqlRow[] = []

      this.db.exec('BEGIN DEFERRED')
      try {
        const metaRow = this.db
          .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
          .get() as SqlRow | undefined
        snapshotRevision = asNumber(metaRow?.revision)

        if (filterNodeIds === null) {
          rows = this.db
            .prepare(
              `SELECT n.id, n.kind, n.title, n.body_file, n.reasoning, n.tool_meta_json,
                      b.rel_path AS tracked_path, b.content_hash AS tracked_hash,
                      b.mtime_ms AS tracked_mtime, b.byte_size AS tracked_size
                 FROM nodes n
                 LEFT JOIN node_body_files b ON b.node_id = n.id
                WHERE n.body_file IS NOT NULL`,
            )
            .all() as SqlRow[]
        } else {
          // Chunk large filter lists to stay well under SQLite variable limit
          for (let offset = 0; offset < filterNodeIds.length; offset += 500) {
            const chunk = filterNodeIds.slice(offset, offset + 500)
            const placeholders = chunk.map(() => '?').join(', ')
            const chunkRows = this.db
              .prepare(
                `SELECT n.id, n.kind, n.title, n.body_file, n.reasoning, n.tool_meta_json,
                        b.rel_path AS tracked_path, b.content_hash AS tracked_hash,
                        b.mtime_ms AS tracked_mtime, b.byte_size AS tracked_size
                   FROM nodes n
                   LEFT JOIN node_body_files b ON b.node_id = n.id
                  WHERE n.id IN (${placeholders}) AND n.body_file IS NOT NULL`,
              )
              .all(...chunk) as SqlRow[]
            rows.push(...chunkRows)
          }
        }
        this.db.exec('COMMIT')
      } catch (error) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
        throw error
      }

      const pending: PendingBodySync[] = []
      const unchangedNodeIds: string[] = []
      const issues: string[] = []
      const skippedCorrupt: SkippedCorruptBody[] = []
      const statOnlyRefresh: Array<{
        nodeId: string
        relPath: string
        contentHash: string
        mtimeMs: number
        byteSize: number
      }> = []

      // Phase 1: Read & validate files against persisted SQLite node_body_files records before any DB mutation.
      for (const r of rows) {
        const nodeId = asString(r.id)
        const kind = asString(r.kind) as ContextNodeKind
        const relPath = asString(r.body_file)
        const fullPath = join(this.dir, relPath)
        if (!existsSync(fullPath)) {
          const msg = `Node "${nodeId}" bodyFile "${relPath}" does not exist on disk`
          if (options.skipCorrupt) {
            const entry: SkippedCorruptBody = { nodeId, relPath, error: msg }
            skippedCorrupt.push(entry)
            options.onCorruptBody?.(entry)
          } else {
            issues.push(msg)
          }
          continue
        }
        const raw = readFileSync(fullPath, 'utf8')
        const st = statSync(fullPath)
        const actualHash = hashContent(raw)
        const trackedPath = asOptionalString(r.tracked_path)
        const trackedHash = asOptionalString(r.tracked_hash)
        let parsed: LoadedNodeContent
        try {
          this.assertFrozenBodyHash(nodeId, relPath, actualHash, trackedPath === relPath ? trackedHash : undefined)
          parsed = parseRawBodyFile(nodeId, kind, relPath, raw)
        } catch (error) {
          const msg =
            error instanceof ContextValidationError
              ? error.issues.join('; ')
              : error instanceof Error
                ? error.message
                : String(error)
          if (options.skipCorrupt) {
            const entry: SkippedCorruptBody = { nodeId, relPath, error: msg }
            skippedCorrupt.push(entry)
            options.onCorruptBody?.(entry)
          } else if (error instanceof ContextValidationError) {
            issues.push(...error.issues)
          } else {
            issues.push(msg)
          }
          continue
        }

        const trackedMtime = r.tracked_mtime === null || r.tracked_mtime === undefined ? undefined : asNumber(r.tracked_mtime)
        const trackedSize = r.tracked_size === null || r.tracked_size === undefined ? undefined : asNumber(r.tracked_size)

        if (trackedPath === relPath && trackedHash === actualHash) {
          if (trackedMtime !== st.mtimeMs || trackedSize !== st.size) {
            statOnlyRefresh.push({
              nodeId,
              relPath,
              contentHash: actualHash,
              mtimeMs: st.mtimeMs,
              byteSize: st.size,
            })
          }
          unchangedNodeIds.push(nodeId)
        } else {
          pending.push({
            nodeId,
            kind,
            title: asString(r.title),
            reasoning: asOptionalString(r.reasoning),
            relPath,
            parsed,
            actualHash,
            byteSize: st.size,
            mtimeMs: st.mtimeMs,
            existingToolMeta: parseOptionalJson<Record<string, ToolCallDisplayMeta>>(r.tool_meta_json),
            expectedTrackedHash: trackedHash ?? null,
          })
        }
      }

      if (issues.length > 0) {
        throw new ContextValidationError(issues)
      }

      for (const r of statOnlyRefresh) {
        this.db
          .prepare(
            `UPDATE node_body_files
                SET mtime_ms = ?, byte_size = ?
              WHERE node_id = ? AND rel_path = ? AND content_hash = ?`,
          )
          .run(r.mtimeMs, r.byteSize, r.nodeId, r.relPath, r.contentHash)
      }

      if (pending.length > 0) {
        const applied = this.applyPendingBodySyncsInTx(pending, snapshotRevision)
        if (!applied) {
          continue
        }
      }

      return {
        changedNodeIds: pending.map((p) => p.nodeId),
        unchangedNodeIds,
        revision: this.getRevision(),
        ...(skippedCorrupt.length > 0 ? { skippedCorrupt } : {}),
      }
    }

    return { changedNodeIds: [], unchangedNodeIds: [], revision: this.getRevision() }
  }

  commitCursorOnly(
    expectedRevision: number,
    nextRevision: number,
    activeCursor: ContextCursor,
    beforeCommitTx?: () => void,
  ): void {
    this.assertOpen()
    if (hasLegacyViewCursor(activeCursor)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])
    if (!Number.isSafeInteger(nextRevision) || nextRevision <= expectedRevision) {
      throw new ContextValidationError([
        `Commit revision (${String(nextRevision)}) must be strictly greater than expectedRevision (${expectedRevision})`,
      ])
    }
    beforeCommitTx?.()
    let inTx = false
    try {
      this.db.exec('BEGIN IMMEDIATE')
      inTx = true
      const curRow = this.db
        .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      const actualRev = curRow ? asNumber(curRow.revision) : -1
      if (actualRev !== expectedRevision) {
        throw new SqliteConflictError(expectedRevision, actualRev)
      }
      const now = Date.now()
      this.db
        .prepare(
          `UPDATE workspace_meta
              SET revision = ?,
                  active_cursor_json = ?,
                  updated_at = ?
            WHERE singleton = 1 AND revision = ?`,
        )
        .run(nextRevision, JSON.stringify(activeCursor), now, expectedRevision)
      // Pure cursor navigation does not mutate topology, so cached branch active views remain valid.
      this.db
        .prepare('UPDATE active_view_meta SET workspace_revision = ?')
        .run(nextRevision)
      this.db.exec('COMMIT')
      inTx = false
    } catch (error) {
      if (inTx) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore rollback error
        }
      }
      throw error
    }
  }

  commitGraph(
    prevGraph: ContextWorkspaceGraph | null,
    nextGraph: ContextWorkspaceGraph,
    nextBodies: ReadonlyMap<string, LoadedNodeContent>,
    options: CommitGraphOptions = {},
  ): void {
    this.assertOpen()

    // Identify existing nodes whose bodies were intentionally not loaded/touched in this commit.
    const untouchedBodyNodeIds = new Set<string>()
    if (!options.bindExistingBodyFiles) {
      for (const node of Object.values(nextGraph.nodes)) {
        if (!node.bodyFile || nextBodies.has(node.id)) continue
        if (
          options.untouchedBodyNodeIds?.has(node.id)
          || prevGraph?.nodes[node.id]?.bodyFile === node.bodyFile
        ) {
          untouchedBodyNodeIds.add(node.id)
        }
      }
    }

    validateWorkspaceGraph(
      nextGraph,
      (id) => nextBodies.get(id),
      untouchedBodyNodeIds.size > 0 ? { skipBodyValidationNodeIds: untouchedBodyNodeIds } : undefined,
    )

    const expectedRevision = options.expectedRevision ?? (prevGraph !== null ? prevGraph.revision : undefined)
    const nextRevision = nextGraph.revision ?? 0
    if (expectedRevision !== undefined && (!Number.isSafeInteger(nextRevision) || nextRevision <= expectedRevision)) {
      throw new ContextValidationError([
        `Commit revision (${String(nextRevision)}) must be strictly greater than expectedRevision (${expectedRevision})`,
      ])
    }

    const obsoleteBodyFiles = new Set<string>()
    const newlyCreatedFiles: string[] = []
    const touchedDirs = new Set<string>()
    const nextBodyRecords = new Map<string, BodyFileRecord>()
    const reusedBaselineRelPaths = new Map<string, string>()
    const now = Date.now()

    // Capture the committed CAS baseline from SQLite under a lightweight read snapshot BEFORE
    // pre-writing body files. Only paths already referenced by this exact CAS baseline for the
    // same nodeId may be reused as a no-op; arbitrary/uncommitted files on disk are NEVER adopted.
    const baselineBodyRecords = new Map<string, BodyFileRecord>()
    let baselineMatchedExpectedRevision = false
    if (!options.bindExistingBodyFiles && expectedRevision !== undefined) {
      let inReadTx = false
      try {
        this.db.exec('BEGIN')
        inReadTx = true
        const snapMeta = this.db
          .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
          .get() as SqlRow | undefined
        if (snapMeta && asNumber(snapMeta.revision) === expectedRevision) {
          baselineMatchedExpectedRevision = true
          const rows = this.db
            .prepare('SELECT node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at FROM node_body_files')
            .all() as SqlRow[]
          for (const r of rows) {
            const nid = asString(r.node_id)
            baselineBodyRecords.set(nid, {
              nodeId: nid,
              relPath: asString(r.rel_path),
              kind: asString(r.kind) as ContextNodeKind,
              contentHash: asString(r.content_hash),
              byteSize: asNumber(r.byte_size),
              mtimeMs: asNumber(r.mtime_ms),
              updatedAt: asNumber(r.updated_at),
            })
          }
        }
        this.db.exec('COMMIT')
        inReadTx = false
      } finally {
        if (inReadTx) {
          try {
            this.db.exec('ROLLBACK')
          } catch {
            // ignore rollback error
          }
        }
      }
    }

    const priorFrozenFiles = collectFrozenBodyFiles(prevGraph)
    if (priorFrozenFiles.size > 0 && baselineMatchedExpectedRevision) {
      const nextFrozenFiles = collectFrozenBodyFiles(nextGraph)
      for (const [id, relPath] of priorFrozenFiles) {
        if (nextGraph.nodes[id]?.bodyFile !== relPath || nextFrozenFiles.has(id)) continue
        const record = baselineBodyRecords.get(id)
        const fullPath = join(this.dir, relPath)
        if (record?.relPath !== relPath || !existsSync(fullPath) || hashContent(readFileSync(fullPath, 'utf8')) !== record.contentHash) {
          throw new ContextValidationError([`Frozen node "${id}" bodyFile "${relPath}" does not match its committed snapshot`])
        }
      }
    }

    let inTx = false
    try {
      // Phase 1: Bind existing files verbatim (read-only import mode) OR write new/changed
      // body files to transaction-private, globally unique immutable paths and fsync before
      // opening the SQLite write lock.
      if (options.bindExistingBodyFiles) {
        for (const node of Object.values(nextGraph.nodes)) {
          if (!node.bodyFile) continue
          const targetRel = node.bodyFile
          const fullPath = join(this.dir, targetRel)
          if (!existsSync(fullPath)) {
            throw new ContextValidationError([`Node "${node.id}" bodyFile "${targetRel}" does not exist on disk`])
          }
          const raw = readFileSync(fullPath, 'utf8')
          const st = statSync(fullPath)
          nextBodyRecords.set(node.id, {
            nodeId: node.id,
            relPath: targetRel,
            kind: node.kind,
            contentHash: hashContent(raw),
            byteSize: st.size,
            mtimeMs: st.mtimeMs,
            updatedAt: now,
          })
        }
      } else {
        mkdirSync(join(this.dir, NODES_DIR), { recursive: true })
        for (const node of Object.values(nextGraph.nodes)) {
          if (!node.bodyFile) continue
          if (untouchedBodyNodeIds.has(node.id)) {
            // Preserve untouched lazy-loaded node body on disk and carry forward its existing SQLite record.
            continue
          }
          const body = nextBodies.get(node.id)
          const serialized = serializeBodyContent(node.kind, body)
          const contentHash = hashContent(serialized)

          const baselineRec = baselineMatchedExpectedRevision ? baselineBodyRecords.get(node.id) : undefined
          let targetRel = node.bodyFile
          let fullPath = join(this.dir, targetRel)
          let unchanged = false
          if (
            baselineRec !== undefined
            && baselineRec.relPath === targetRel
            && baselineRec.kind === node.kind
            && (prevGraph === null || prevGraph.nodes[node.id]?.bodyFile === baselineRec.relPath)
          ) {
            try {
              if (readFileSync(fullPath, 'utf8') === serialized) {
                unchanged = true
              }
            } catch {
              // Committed baseline file missing/unreadable -> publish to a fresh immutable path
            }
          }

          if (!unchanged) {
            if (baselineRec) {
              obsoleteBodyFiles.add(baselineRec.relPath)
            }
            // Always publish new/changed/restored bodies to a transaction-private, globally unique
            // immutable path created atomically with no-clobber (`O_CREAT|O_EXCL` / `linkSync`).
            // Never adopt or write to a caller-supplied deterministic path (e.g. `nodes/n_same.md`),
            // so concurrent writers can NEVER collide on, adopt, or unlink each other's files,
            // and retired paths can NEVER be re-bound.
            let published = false
            while (!published) {
              targetRel = makeVersionedBodyFile(node.id, node.kind, nextRevision)
              fullPath = join(this.dir, targetRel)
              try {
                durableNoClobberWriteFile(fullPath, serialized)
                node.bodyFile = targetRel
                published = true
                newlyCreatedFiles.push(fullPath)
                touchedDirs.add(dirname(fullPath))
              } catch (error) {
                const code = (error as NodeJS.ErrnoException | undefined)?.code
                if (code !== 'EEXIST') {
                  throw error
                }
              }
            }
          } else {
            reusedBaselineRelPaths.set(node.id, targetRel)
          }

          const st = statSync(fullPath)
          nextBodyRecords.set(node.id, {
            nodeId: node.id,
            relPath: targetRel,
            kind: node.kind,
            contentHash,
            byteSize: st.size,
            mtimeMs: st.mtimeMs,
            updatedAt: now,
          })
        }

        for (const d of touchedDirs) {
          fsyncDirBestEffort(d)
        }
      }

      if (prevGraph) {
        for (const node of Object.values(prevGraph.nodes)) {
          if (node.bodyFile) obsoleteBodyFiles.add(node.bodyFile)
        }
      }

      if (options.beforeCommitTx) {
        options.beforeCommitTx(newlyCreatedFiles)
      }

      // Phase 2: Atomic SQLite commit under BEGIN IMMEDIATE with strict CAS & monotonic revision check.
      // BEGIN IMMEDIATE is inside this try block so lock failures also clean up newlyCreatedFiles.
      this.db.exec('BEGIN IMMEDIATE')
      inTx = true

      const metaRow = this.db
        .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (metaRow) {
        const actualRevision = asNumber(metaRow.revision)
        if (expectedRevision === undefined) {
          throw new SqliteConflictError(
            -1,
            actualRevision,
            `CAS expectedRevision is required when updating an existing SQLite workspace (actual revision: ${actualRevision})`,
          )
        }
        if (actualRevision !== expectedRevision) {
          throw new SqliteConflictError(expectedRevision, actualRevision)
        }
        if (!Number.isSafeInteger(nextRevision) || nextRevision <= actualRevision) {
          throw new ContextValidationError([
            `Commit revision (${String(nextRevision)}) must be strictly greater than current revision (${actualRevision})`,
          ])
        }
      } else if (expectedRevision !== undefined) {
        throw new SqliteConflictError(
          expectedRevision,
          -1,
          `Cannot CAS-update uninitialized SQLite workspace (expected revision: ${expectedRevision})`,
        )
      }

      // Inspect live pre-commit state INSIDE the write transaction to avoid cross-connection skew.
      const existingBodyRecordsByNodeId = new Map<string, BodyFileRecord>()
      const existingBodyRows = this.db
        .prepare('SELECT node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at FROM node_body_files')
        .all() as SqlRow[]
      for (const r of existingBodyRows) {
        const nid = asString(r.node_id)
        const rel = asString(r.rel_path)
        obsoleteBodyFiles.add(rel)
        existingBodyRecordsByNodeId.set(nid, {
          nodeId: nid,
          relPath: rel,
          kind: asString(r.kind) as ContextNodeKind,
          contentHash: asString(r.content_hash),
          byteSize: asNumber(r.byte_size),
          mtimeMs: asNumber(r.mtime_ms),
          updatedAt: asNumber(r.updated_at),
        })
      }

      const existingNodeIds = new Set<string>(
        (this.db.prepare('SELECT id FROM nodes').all() as SqlRow[]).map((r) => asString(r.id)),
      )
      const existingFtsMeta = new Map<string, { title: string; bodyText: string }>()
      const existingFtsRows = this.db
        .prepare('SELECT node_id, title, body_text FROM node_fts')
        .all() as SqlRow[]
      for (const r of existingFtsRows) {
        existingFtsMeta.set(asString(r.node_id), {
          title: asString(r.title),
          bodyText: asString(r.body_text),
        })
      }
      const nextSlotSeq = nextGraph.nextSlotSeq ?? computeMinNextSlotSeq(nextGraph)
      this.db
        .prepare(
          `INSERT INTO workspace_meta (
             singleton, schema_version, graph_version, workspace_id, title, revision, next_slot_seq,
             project_root, lineage_json, active_cursor_json, import_status, updated_at
           )
           VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?)
           ON CONFLICT(singleton) DO UPDATE SET
             schema_version = excluded.schema_version,
             graph_version = excluded.graph_version,
             workspace_id = excluded.workspace_id,
             title = excluded.title,
             revision = excluded.revision,
             next_slot_seq = excluded.next_slot_seq,
             project_root = excluded.project_root,
             lineage_json = excluded.lineage_json,
             active_cursor_json = excluded.active_cursor_json,
             import_status = 'ready',
             updated_at = excluded.updated_at`,
        )
        .run(
          SQLITE_SCHEMA_VERSION,
          nextGraph.version,
          nextGraph.id,
          nextGraph.title,
          nextRevision,
          nextSlotSeq,
          nextGraph.projectRoot ?? null,
          nextGraph.lineage !== undefined ? JSON.stringify(nextGraph.lineage) : null,
          JSON.stringify(nextGraph.activeCursor),
          now,
        )

      // Clear relationship & derived tables cleanly within deferred FK checks (fast & guarantees zero orphan edges).
      this.db.exec('DELETE FROM active_view_cache')
      this.db.exec('DELETE FROM active_view_meta')
      this.db.exec('UPDATE placements SET parent_id = NULL')
      this.db.exec('DELETE FROM placements')
      this.db.exec('DELETE FROM slice_items')
      this.db.exec('DELETE FROM slices')
      this.db.exec('DELETE FROM container_children')
      this.db.exec('DELETE FROM node_sources')
      this.db.exec('DELETE FROM node_body_files')

      // Delete removed nodes & their FTS entries
      const nextNodeIds = new Set(Object.keys(nextGraph.nodes))
      const deleteNodeStmt = this.db.prepare('DELETE FROM nodes WHERE id = ?')
      const deleteFtsStmt = this.db.prepare('DELETE FROM node_fts WHERE node_id = ?')
      for (const oldId of existingNodeIds) {
        if (!nextNodeIds.has(oldId)) {
          deleteFtsStmt.run(oldId)
          deleteNodeStmt.run(oldId)
        }
      }

      const upsertNodeStmt = this.db.prepare(
        `INSERT INTO nodes (
           id, kind, title, body_file, inline_text, reasoning,
           replay_state_json, replay_state_content_hash, pinned,
           file_ref_json, managed, model_json, origin_json,
           content_blocks_json, tool_meta_json, message_source_json,
           message_role, trigger_flag, auto_group_json, compression_json, step_id,
           has_children_array, has_sources_array, created_at, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           kind = excluded.kind,
           title = excluded.title,
           body_file = excluded.body_file,
           inline_text = excluded.inline_text,
           reasoning = excluded.reasoning,
           replay_state_json = excluded.replay_state_json,
           replay_state_content_hash = excluded.replay_state_content_hash,
           pinned = excluded.pinned,
           file_ref_json = excluded.file_ref_json,
           managed = excluded.managed,
           model_json = excluded.model_json,
           origin_json = excluded.origin_json,
           content_blocks_json = excluded.content_blocks_json,
           tool_meta_json = excluded.tool_meta_json,
           message_source_json = excluded.message_source_json,
           message_role = excluded.message_role,
           trigger_flag = excluded.trigger_flag,
           auto_group_json = excluded.auto_group_json,
           compression_json = excluded.compression_json,
           step_id = excluded.step_id,
           has_children_array = excluded.has_children_array,
           has_sources_array = excluded.has_sources_array,
           created_at = excluded.created_at,
           updated_at = excluded.updated_at`,
      )
      const insertChildStmt = this.db.prepare(
        'INSERT INTO container_children (container_id, position, child_id, slot_id) VALUES (?, ?, ?, ?)',
      )
      const insertSourceStmt = this.db.prepare(
        'INSERT INTO node_sources (node_id, position, source_id) VALUES (?, ?, ?)',
      )
      const insertBodyFileStmt = this.db.prepare(
        `INSERT INTO node_body_files (node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      const insertFtsStmt = this.db.prepare(
        'INSERT INTO node_fts (node_id, title, body_text) VALUES (?, ?, ?)',
      )

      for (const node of Object.values(nextGraph.nodes)) {
        const reusedRel = reusedBaselineRelPaths.get(node.id)
        if (reusedRel !== undefined) {
          const existingRec = existingBodyRecordsByNodeId.get(node.id)
          if (!existingRec || existingRec.relPath !== reusedRel || existingRec.kind !== node.kind) {
            throw new ContextValidationError([
              `Node "${node.id}" cannot reuse bodyFile "${reusedRel}" outside committed CAS baseline`,
            ])
          }
        }
        let bodyRec = nextBodyRecords.get(node.id)
        if (!bodyRec && untouchedBodyNodeIds.has(node.id)) {
          const existingRec = existingBodyRecordsByNodeId.get(node.id)
          if (!existingRec || existingRec.relPath !== node.bodyFile || existingRec.kind !== node.kind) {
            throw new ContextValidationError([
              `Node "${node.id}" cannot preserve untouched bodyFile "${String(node.bodyFile)}" outside committed CAS baseline`,
            ])
          }
          bodyRec = existingRec
        }
        const effectiveBodyFile = bodyRec?.relPath ?? node.bodyFile ?? null

        upsertNodeStmt.run(
          node.id,
          node.kind,
          node.title,
          effectiveBodyFile,
          node.inlineText ?? null,
          node.reasoning ?? null,
          node.replayState !== undefined ? JSON.stringify(node.replayState) : null,
          node.replayStateContentHash ?? null,
          toSqlNullableBool(node.pinned),
          node.fileRef !== undefined ? JSON.stringify(node.fileRef) : null,
          node.managed ?? null,
          node.model !== undefined ? JSON.stringify(node.model) : null,
          node.origin !== undefined ? JSON.stringify(node.origin) : null,
          node.contentBlocks !== undefined ? JSON.stringify(node.contentBlocks) : null,
          node.toolMeta !== undefined ? JSON.stringify(node.toolMeta) : null,
          node.messageSource !== undefined ? JSON.stringify(node.messageSource) : null,
          node.messageRole ?? null,
          toSqlNullableBool(node.trigger),
          node.autoGroup !== undefined ? JSON.stringify(node.autoGroup) : null,
          node.compression !== undefined ? JSON.stringify(node.compression) : null,
          node.stepId ?? null,
          node.children !== undefined ? 1 : 0,
          node.sources !== undefined ? 1 : 0,
          node.createdAt,
          node.updatedAt,
        )

        if (node.children) {
          for (let i = 0; i < node.children.length; i += 1) {
            insertChildStmt.run(node.id, i, node.children[i]!, node.childSlotIds?.[i] ?? null)
          }
        }
        if (node.sources) {
          for (let i = 0; i < node.sources.length; i += 1) {
            insertSourceStmt.run(node.id, i, node.sources[i]!)
          }
        }

        if (bodyRec) {
          insertBodyFileStmt.run(
            bodyRec.nodeId,
            bodyRec.relPath,
            bodyRec.kind,
            bodyRec.contentHash,
            bodyRec.byteSize,
            bodyRec.mtimeMs,
            bodyRec.updatedAt,
          )
        }

        const prevFts = existingFtsMeta.get(node.id)
        const nextFtsBodyText = untouchedBodyNodeIds.has(node.id) && prevFts
          ? prevFts.bodyText
          : extractFtsBodyText(node, nextBodies.get(node.id))
        if (!prevFts || prevFts.title !== node.title || prevFts.bodyText !== nextFtsBodyText) {
          if (prevFts) deleteFtsStmt.run(node.id)
          insertFtsStmt.run(node.id, node.title, nextFtsBodyText)
        }
      }

      const insertPlacementStmt = this.db.prepare(
        `INSERT INTO placements (id, node_id, parent_id, slot_id, omitted, label, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      for (const p of Object.values(nextGraph.placements)) {
        insertPlacementStmt.run(p.id, p.nodeId, p.parentId, p.slotId ?? null, toSqlNullableBool(p.omitted), p.label ?? null, p.createdAt)
      }

      const insertSliceStmt = this.db.prepare(
        'INSERT INTO slices (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
      )
      const insertSliceItemStmt = this.db.prepare(
        'INSERT INTO slice_items (slice_id, position, node_id, slot_id) VALUES (?, ?, ?, ?)',
      )
      for (const s of Object.values(nextGraph.slices)) {
        insertSliceStmt.run(s.id, s.title, s.createdAt, s.updatedAt)
        for (let i = 0; i < s.nodeIds.length; i += 1) {
          insertSliceItemStmt.run(s.id, i, s.nodeIds[i]!, s.itemSlotIds?.[i] ?? null)
        }
      }

      const compiledActive = compileActiveView(nextGraph, nextGraph.activeCursor)
      const activeCacheKey = makeActiveViewCacheKey(nextGraph.activeCursor)
      this.writeActiveViewCacheRows(activeCacheKey, nextRevision, compiledActive, now)

      this.db.exec('COMMIT')
      inTx = false
    } catch (error) {
      if (inTx) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore rollback error
        }
      }
      for (const created of newlyCreatedFiles) {
        try {
          if (existsSync(created)) unlinkSync(created)
        } catch {
          // best-effort rollback cleanup
        }
      }
      throw error
    }

    // Phase 3: Targeted post-commit reclamation ONLY when explicitly requested (`keepObsoleteBodyFiles: false`).
    // Never scans `nodes/`; only checks paths explicitly retired by this tx and excludes live SQLite refs,
    // `preserveRelPaths`, and `graph.yaml` backup references.
    if (options.keepObsoleteBodyFiles === false) {
      this.reclaimObsoleteBodyFiles(obsoleteBodyFiles, {
        ...(options.preserveRelPaths !== undefined ? { preserveRelPaths: options.preserveRelPaths } : {}),
      })
    }
  }

  private collectLiveActiveBodyFiles(): Set<string> {
    const active = new Set<string>()
    for (const r of this.db.prepare('SELECT rel_path FROM node_body_files').all() as SqlRow[]) {
      const rel = asOptionalString(r.rel_path)
      if (rel) active.add(rel)
    }
    for (const r of this.db.prepare('SELECT body_file FROM nodes WHERE body_file IS NOT NULL').all() as SqlRow[]) {
      const rel = asOptionalString(r.body_file)
      if (rel) active.add(rel)
    }
    return active
  }

  /**
   * Online-safe targeted reclamation: ONLY considers explicitly provided retired internal body file paths.
   * Never enumerates `nodes/` directory, so concurrent writers' newly pre-written files and user sidecar
   * files can NEVER be touched. Always excludes live SQLite refs, `preserveRelPaths`, and `graph.yaml` backups.
   */
  reclaimObsoleteBodyFiles(
    candidateRelPaths: Iterable<string>,
    options: { preserveRelPaths?: ReadonlySet<string> } = {},
  ): string[] {
    this.assertOpen()
    const candidates = new Set<string>()
    for (const rel of candidateRelPaths) {
      if (typeof rel !== 'string' || rel.length === 0) continue
      const norm = normalizeRelBodyPath(this.dir, rel)
      if (!norm.startsWith(`${NODES_DIR}/`) || norm.includes('..')) continue
      const basename = norm.slice(NODES_DIR.length + 1)
      if (!basename || basename.includes('/') || !isInternalBodyFileName(basename)) continue
      candidates.add(norm)
    }
    if (candidates.size === 0) return []

    const liveActiveFiles = this.collectLiveActiveBodyFiles()
    const yamlBackupFiles = this.getYamlBackupBodyFiles()
    const removed: string[] = []
    for (const rel of candidates) {
      if (liveActiveFiles.has(rel) || options.preserveRelPaths?.has(rel) || yamlBackupFiles.has(rel)) {
        continue
      }
      try {
        const fullPath = join(this.dir, rel)
        if (existsSync(fullPath)) {
          unlinkSync(fullPath)
          removed.push(rel)
        }
      } catch {
        // best-effort reclamation
      }
    }
    return removed
  }

  /**
   * Explicit offline maintenance GC: sweeps unreferenced internal body files (`.md` / `.tool.json`)
   * under `nodes/`, always excluding live SQLite references, `preserveRelPaths`, `graph.yaml` backup
   * references, and any non-internal user sidecar files.
   */
  gcUnreferencedFiles(options: { preserveRelPaths?: ReadonlySet<string> } = {}): string[] {
    this.assertOpen()
    const nodesDir = join(this.dir, NODES_DIR)
    if (!existsSync(nodesDir)) return []

    const liveActiveFiles = this.collectLiveActiveBodyFiles()
    const yamlBackupFiles = this.getYamlBackupBodyFiles()
    const removed: string[] = []
    for (const entry of readdirSync(nodesDir)) {
      if (!isInternalBodyFileName(entry)) continue
      const rel = `${NODES_DIR}/${entry}`
      if (liveActiveFiles.has(rel) || options.preserveRelPaths?.has(rel) || yamlBackupFiles.has(rel)) {
        continue
      }
      try {
        unlinkSync(join(this.dir, rel))
        removed.push(rel)
      } catch {
        // best-effort sweep
      }
    }
    return removed
  }

  pruneUnreferencedBodyFiles(options: { preserveRelPaths?: ReadonlySet<string> } = {}): string[] {
    return this.gcUnreferencedFiles(options)
  }

  resolvePlacementChain(placementId: string): Placement[] {
    this.assertOpen()
    const rows = this.db
      .prepare(
        `WITH RECURSIVE chain(id, node_id, parent_id, slot_id, omitted, label, created_at, depth) AS (
           SELECT id, node_id, parent_id, slot_id, omitted, label, created_at, 0
             FROM placements
            WHERE id = ?
           UNION ALL
           SELECT p.id, p.node_id, p.parent_id, p.slot_id, p.omitted, p.label, p.created_at, c.depth + 1
             FROM placements p
             JOIN chain c ON p.id = c.parent_id
         )
         SELECT id, node_id, parent_id, slot_id, omitted, label, created_at
           FROM chain
          ORDER BY depth DESC`,
      )
      .all(placementId) as SqlRow[]

    if (rows.length === 0) return []

    return rows.map((row) => this.hydratePlacement(row))
  }

  listSiblings(placementId: string): SiblingBranchInfo {
    this.assertOpen()
    const targetRow = this.db
      .prepare('SELECT id, parent_id FROM placements WHERE id = ?')
      .get(placementId) as SqlRow | undefined
    if (!targetRow) {
      throw new Error(`Placement "${placementId}" not found`)
    }
    const parentId = targetRow.parent_id === null || targetRow.parent_id === undefined
      ? null
      : asString(targetRow.parent_id)

    const siblingRows = (parentId === null
      ? this.db
          .prepare('SELECT * FROM placements WHERE parent_id IS NULL ORDER BY created_at, id')
          .all()
      : this.db
          .prepare('SELECT * FROM placements WHERE parent_id = ? ORDER BY created_at, id')
          .all(parentId)) as SqlRow[]

    const siblings = siblingRows.map((row) => this.hydratePlacement(row))
    siblings.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    return { parentId, siblings, activeIndex: siblings.findIndex((p) => p.id === placementId) }
  }

  findBranchTip(placementId: string): string {
    this.assertOpen()
    const rootRow = this.db
      .prepare('SELECT id, created_at FROM placements WHERE id = ?')
      .get(placementId) as SqlRow | undefined
    if (!rootRow) {
      throw new Error(`Placement "${placementId}" not found`)
    }

    const subtreeRows = this.db
      .prepare(
        `WITH RECURSIVE sub(id, parent_id, created_at) AS (
           SELECT id, parent_id, created_at FROM placements WHERE id = ?
           UNION ALL
           SELECT p.id, p.parent_id, p.created_at
             FROM placements p
             JOIN sub s ON p.parent_id = s.id
            WHERE COALESCE(p.omitted, 0) = 0
         )
         SELECT id, parent_id, created_at FROM sub`,
      )
      .all(placementId) as SqlRow[]

    const createdAtById = new Map<string, number>()
    const childrenByParent = new Map<string, string[]>()
    for (const r of subtreeRows) {
      const id = asString(r.id)
      const createdAt = asNumber(r.created_at)
      createdAtById.set(id, createdAt)
      if (id !== placementId && r.parent_id !== null && r.parent_id !== undefined) {
        const pid = asString(r.parent_id)
        const list = childrenByParent.get(pid) ?? []
        list.push(id)
        childrenByParent.set(pid, list)
      }
    }

    const memo = new Map<string, { tipId: string; maxCreatedAt: number }>()
    const resolveBest = (pid: string, visiting: Set<string>): { tipId: string; maxCreatedAt: number } => {
      const cached = memo.get(pid)
      if (cached) return cached
      const children = (childrenByParent.get(pid) ?? []).filter((c) => !visiting.has(c))
      if (children.length === 0) {
        const leaf = { tipId: pid, maxCreatedAt: createdAtById.get(pid) ?? 0 }
        memo.set(pid, leaf)
        return leaf
      }
      visiting.add(pid)
      let best: { tipId: string; maxCreatedAt: number } | undefined
      for (const cid of children) {
        const cand = resolveBest(cid, visiting)
        if (
          !best
          || cand.maxCreatedAt > best.maxCreatedAt
          || (cand.maxCreatedAt === best.maxCreatedAt && cand.tipId.localeCompare(best.tipId) > 0)
        ) {
          best = cand
        }
      }
      visiting.delete(pid)
      const res = best ?? { tipId: pid, maxCreatedAt: createdAtById.get(pid) ?? 0 }
      memo.set(pid, res)
      return res
    }

    return resolveBest(placementId, new Set()).tipId
  }

  getNodeReferences(nodeId: string): NodeReferenceSummary {
    this.assertOpen()
    const placementIds = (this.db
      .prepare('SELECT id FROM placements WHERE node_id = ? ORDER BY created_at, id')
      .all(nodeId) as SqlRow[]).map((r) => asString(r.id))
    const parentContainerIds = (this.db
      .prepare('SELECT container_id FROM container_children WHERE child_id = ? ORDER BY container_id, position')
      .all(nodeId) as SqlRow[]).map((r) => asString(r.container_id))
    const sliceIds = (this.db
      .prepare('SELECT slice_id FROM slice_items WHERE node_id = ? ORDER BY slice_id, position')
      .all(nodeId) as SqlRow[]).map((r) => asString(r.slice_id))
    return {
      nodeId,
      placementIds,
      parentContainerIds,
      sliceIds,
      totalRefs: placementIds.length + parentContainerIds.length + sliceIds.length,
    }
  }

  private writeActiveViewCacheRows(
    cacheKey: string,
    revision: number,
    view: CompiledActiveView,
    now: number,
  ): void {
    this.db.prepare('DELETE FROM active_view_cache WHERE cache_key = ?').run(cacheKey)
    const tipPlacementId = view.cursor.kind === 'placement' ? view.cursor.placementId : null
    const sliceId = view.cursor.kind === 'slice' ? view.cursor.sliceId : null
    this.db
      .prepare(
        `INSERT INTO active_view_meta (
           cache_key, workspace_revision, cursor_kind, tip_placement_id,
           slice_id, visible_count, total_chain_length, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           workspace_revision = excluded.workspace_revision,
           cursor_kind = excluded.cursor_kind,
           tip_placement_id = excluded.tip_placement_id,
           slice_id = excluded.slice_id,
           visible_count = excluded.visible_count,
           total_chain_length = excluded.total_chain_length,
           updated_at = excluded.updated_at`,
      )
      .run(
        cacheKey,
        revision,
        view.cursor.kind,
        tipPlacementId,
        sliceId,
        view.visibleCount,
        view.totalChainLength,
        now,
      )

    const insertCacheStmt = this.db.prepare(
      `INSERT INTO active_view_cache (cache_key, position, entry_kind, placement_id, node_id, slot_id)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    for (const [index, entry] of view.entries.entries()) {
      insertCacheStmt.run(
        cacheKey, index, entry.kind, entry.kind === 'placement' ? entry.placementId : null,
        entry.nodeId, entry.slotId ?? null,
      )
    }
  }

  private persistActiveViewCacheIfCurrent(
    cacheKey: string,
    expectedRevision: number,
    view: CompiledActiveView,
  ): void {
    let inTx = false
    try {
      this.db.exec('BEGIN IMMEDIATE')
      inTx = true
      const row = this.db
        .prepare('SELECT revision FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (!row || asNumber(row.revision) !== expectedRevision) {
        this.db.exec('ROLLBACK')
        inTx = false
        return
      }
      this.writeActiveViewCacheRows(cacheKey, expectedRevision, view, Date.now())
      this.db.exec('COMMIT')
      inTx = false
    } catch {
      if (inTx) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
      }
    }
  }

  private readActiveViewCache(
    cacheKey: string,
    expectedRevision: number,
    cursor: ContextCursor,
  ): CompiledActiveView | undefined {
    const meta = this.db
      .prepare(
        `SELECT visible_count, total_chain_length
           FROM active_view_meta
          WHERE cache_key = ? AND workspace_revision = ?`,
      )
      .get(cacheKey, expectedRevision) as SqlRow | undefined
    if (!meta) return undefined

    const rows = this.db
      .prepare(
        `SELECT position, entry_kind, placement_id, node_id, slot_id
           FROM active_view_cache
          WHERE cache_key = ?
          ORDER BY position`,
      )
      .all(cacheKey) as SqlRow[]

    const entries: CompiledActiveEntry[] = []
    for (const r of rows) {
      const entryKind = asString(r.entry_kind)
      const nodeId = asString(r.node_id)
      const slotId = asOptionalString(r.slot_id)
      if (entryKind === 'placement' && cursor.kind === 'placement') {
        entries.push({
          kind: 'placement',
          placementId: asString(r.placement_id),
          nodeId,
          ...(slotId !== undefined ? { slotId } : {}),
        })
      } else if (entryKind === 'slice-item' && cursor.kind === 'slice') {
        entries.push({
          kind: 'slice-item',
          sliceId: cursor.sliceId,
          index: asNumber(r.position),
          nodeId,
          ...(slotId !== undefined ? { slotId } : {}),
        })
      } else {
        return undefined
      }
    }
    if (entries.length !== asNumber(meta.visible_count)) return undefined

    return {
      cursor,
      totalChainLength: asNumber(meta.total_chain_length),
      visibleCount: entries.length,
      entries,
    }
  }

  private loadEffectiveNodes(rootNodeIds: Iterable<string>, nodes: Record<string, ContextNodeMeta>): void {
    const queue = [...rootNodeIds]
    const visited = new Set<string>()
    for (let i = 0; i < queue.length; i += 1) {
      const id = queue[i]!
      if (visited.has(id)) continue
      visited.add(id)
      const node = this.readNodeMeta(id, true)
      if (!node) continue
      nodes[id] = node
      for (const childId of node.children ?? []) queue.push(childId)
    }
  }

  private compileActiveViewFromSql(cursor: ContextCursor): CompiledActiveView {
    if (cursor.kind === 'empty') {
      return {
        cursor,
        totalChainLength: 0,
        visibleCount: 0,
        entries: [],
      }
    }

    if (cursor.kind === 'slice') {
      const sliceRow = this.db
        .prepare('SELECT * FROM slices WHERE id = ?')
        .get(cursor.sliceId) as SqlRow | undefined
      if (!sliceRow) {
        throw new Error(`Missing slice "${cursor.sliceId}"`)
      }
      const itemRows = this.db
        .prepare('SELECT node_id, slot_id FROM slice_items WHERE slice_id = ? ORDER BY position')
        .all(cursor.sliceId) as SqlRow[]
      const entries: CompiledActiveEntry[] = itemRows.map((r, index) => {
        const slotId = asOptionalString(r.slot_id)
        return {
          kind: 'slice-item',
          sliceId: cursor.sliceId,
          index,
          nodeId: asString(r.node_id),
          ...(slotId !== undefined ? { slotId } : {}),
        }
      })
      return {
        cursor,
        totalChainLength: entries.length,
        visibleCount: entries.length,
        entries,
      }
    }

    const chain = this.resolvePlacementChain(cursor.placementId)
    const entries: CompiledActiveEntry[] = chain.filter((p) => !p.omitted).map((p) => ({
      kind: 'placement',
      placementId: p.id,
      nodeId: p.nodeId,
      ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
    }))
    return { cursor, entries, totalChainLength: chain.length, visibleCount: entries.length }
  }

  getCompiledActiveView(cursor?: ContextCursor): CompiledActiveView {
    this.assertOpen()
    if (hasLegacyViewCursor(cursor)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])
    let revision = 0
    let targetCursor: ContextCursor = { kind: 'empty' }
    let cacheKey = ''
    let view: CompiledActiveView | undefined
    let cacheHit = false

    this.db.exec('BEGIN DEFERRED')
    try {
      const metaRow = this.db
        .prepare('SELECT revision, active_cursor_json FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (!metaRow) {
        throw new ContextValidationError([`Missing workspace_meta in "${this.dbPath}"`])
      }
      revision = asNumber(metaRow.revision)
      const activeCursor = parseStoredCursor(metaRow.active_cursor_json)
      targetCursor = cursor ?? activeCursor
      cacheKey = makeActiveViewCacheKey(targetCursor)

      const cached = this.readActiveViewCache(cacheKey, revision, targetCursor)
      if (cached) {
        view = cached
        cacheHit = true
      } else {
        view = this.compileActiveViewFromSql(targetCursor)
      }
      this.db.exec('COMMIT')
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // ignore
      }
      throw error
    }

    if (!cacheHit && view) {
      this.persistActiveViewCacheIfCurrent(cacheKey, revision, view)
    }
    return view!
  }

  private hasPinnedRecursiveSql(nodeId: string, visited = new Set<string>()): boolean {
    if (visited.has(nodeId)) return false
    visited.add(nodeId)
    const node = this.getNodeMeta(nodeId)
    if (!node) return false
    if (node.pinned) return true
    return node.kind === 'container' && effectiveChildren(node).some((child) => this.hasPinnedRecursiveSql(child, visited))
  }

  private countExternalLeafTipsSql(rootPlacementId: string): number {
    const rows = this.db
      .prepare(
        `WITH RECURSIVE sub(id) AS (
           SELECT ?
           UNION ALL
           SELECT p.id
             FROM placements p
             JOIN sub s ON p.parent_id = s.id
             WHERE COALESCE(p.omitted, 0) = 0
         )
         SELECT COUNT(*) AS leaf_count
           FROM sub s
          WHERE NOT EXISTS (SELECT 1 FROM placements c WHERE c.parent_id = s.id AND COALESCE(c.omitted, 0) = 0)`,
      )
      .get(rootPlacementId) as SqlRow | undefined
    return Math.max(1, asNumber(rows?.leaf_count))
  }

  planRemoveRange(
    placementIds: readonly string[],
    options: { respectPinned?: boolean } = {},
  ): RemoveRangePlan {
    this.assertOpen()
    if (placementIds.length === 0) {
      throw new Error('placement.removeRange requires placementIds')
    }

    this.db.exec('BEGIN DEFERRED')
    try {
      const metaRow = this.db
        .prepare('SELECT revision, active_cursor_json FROM workspace_meta WHERE singleton = 1')
        .get() as SqlRow | undefined
      if (!metaRow) {
        throw new ContextValidationError([`Missing workspace_meta in "${this.dbPath}"`])
      }
      const baseRevision = asNumber(metaRow.revision)
      const activeCursor = parseStoredCursor(metaRow.active_cursor_json)
      const activeChain =
        activeCursor.kind === 'placement' ? this.resolvePlacementChain(activeCursor.placementId) : []
      const activeIndexById = new Map<string, number>()
      for (let i = 0; i < activeChain.length; i += 1) {
        activeIndexById.set(activeChain[i]!.id, i)
      }

      const placementStmt = this.db.prepare('SELECT id, node_id, parent_id FROM placements WHERE id = ?')
      const placements: Array<{ id: string; nodeId: string; parentId: string | null }> = []
      for (let i = 0; i < placementIds.length; i += 1) {
        const pid = placementIds[i]!
        const row = placementStmt.get(pid) as SqlRow | undefined
        if (!row) throw new Error(`Placement "${pid}" not found`)
        const parentId = row.parent_id === null || row.parent_id === undefined ? null : asString(row.parent_id)
        if (i > 0 && parentId !== placementIds[i - 1]) {
          throw new Error('placement.removeRange placementIds must form a contiguous chain')
        }
        placements.push({ id: pid, nodeId: asString(row.node_id), parentId })
      }

      const respectPinned = options.respectPinned ?? true
      const removablePlacementIds: string[] = []
      const skippedPinnedPlacementIds: string[] = []
      for (const p of placements) {
        if (respectPinned && this.hasPinnedRecursiveSql(p.nodeId)) {
          skippedPinnedPlacementIds.push(p.id)
        } else {
          removablePlacementIds.push(p.id)
        }
      }

      const childrenStmt = this.db.prepare('SELECT id FROM placements WHERE parent_id = ? AND COALESCE(omitted, 0) = 0')
      const branchPointPlacementIds: string[] = []
      let affectedExternalBranches = 0
      const removableSet = new Set(removablePlacementIds)
      const firstRemovableIdx = placements.findIndex((p) => removableSet.has(p.id))
      for (let i = 0; i < placements.length; i += 1) {
        const pid = placements[i]!.id
        const activeIdx = activeIndexById.get(pid)
        const activeNextId =
          activeIdx !== undefined && activeIdx + 1 < activeChain.length
            ? activeChain[activeIdx + 1]!.id
            : undefined
        const childRows = childrenStmt.all(pid) as SqlRow[]
        const externalIds = childRows.map((r) => asString(r.id)).filter((cid) => cid !== activeNextId)
        if (externalIds.length > 0
          && (removableSet.has(pid) || (firstRemovableIdx >= 0 && firstRemovableIdx < i))) {
          branchPointPlacementIds.push(pid)
          for (const extId of externalIds) {
            affectedExternalBranches += this.countExternalLeafTipsSql(extId)
          }
        }
      }

      this.db.exec('COMMIT')
      return {
        baseRevision,
        placementIds: [...placementIds],
        removablePlacementIds,
        skippedPinnedPlacementIds,
        crossesBranchPoint: branchPointPlacementIds.length > 0,
        branchPointPlacementIds,
        affectedExternalBranches,
      }
    } catch (error) {
      try {
        this.db.exec('ROLLBACK')
      } catch {
        // ignore
      }
      throw error
    }
  }

  private collectActiveNodeIds(cursor: ContextCursor): Set<string> {
    const view = this.compileActiveViewFromSql(cursor)
    const nodes: Record<string, ContextNodeMeta> = {}
    this.loadEffectiveNodes(view.entries.map((entry) => entry.nodeId), nodes)
    return new Set(Object.keys(nodes))
  }

  materialize(options: MaterializeBackendOptions = {}): MaterializedContext {
    this.assertOpen()
    if (hasLegacyViewCursor(options.cursor)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])

    for (let attempt = 0; attempt < MAX_EXTERNAL_SYNC_RETRIES; attempt += 1) {
      let metaRow: SqlRow | undefined
      let activeCursor: ContextCursor
      let cursor: ContextCursor
      let projectRoot: string | undefined
      let snapshotRevision = 0
      let cacheKey = ''
      let cacheHit = false
      let compiledView: CompiledActiveView
      const nodes: Record<string, ContextNodeMeta> = {}
      const trackedByNodeId = new Map<string, BodyFileRecord>()

      // Single consistent read snapshot: consult persistent active_view_cache first (O(V) rows,
      // zero recursive CTE, zero hidden placement/node scans), falling back to SQL compile on miss.
      this.db.exec('BEGIN DEFERRED')
      try {
        metaRow = this.db
          .prepare('SELECT workspace_id, title, revision, project_root, active_cursor_json FROM workspace_meta WHERE singleton = 1')
          .get() as SqlRow | undefined
        if (!metaRow) {
          throw new ContextValidationError([`Missing workspace_meta in "${this.dbPath}"`])
        }
        snapshotRevision = asNumber(metaRow.revision)
        activeCursor = parseStoredCursor(metaRow.active_cursor_json)
        cursor = options.cursor ?? activeCursor
        projectRoot = asOptionalString(metaRow.project_root)

        cacheKey = makeActiveViewCacheKey(cursor)

        const cached = this.readActiveViewCache(cacheKey, snapshotRevision, cursor)
        if (cached) {
          cacheHit = true
          compiledView = cached
        } else {
          compiledView = this.compileActiveViewFromSql(cursor)
        }
        options.onActiveViewCacheRead?.({
          hit: cacheHit,
          cacheKey,
          rowCount: compiledView.entries.length,
        })

        // Load visible roots and their effective container descendants. Frozen members are loaded on demand.
        this.loadEffectiveNodes(compiledView.entries.map((entry) => entry.nodeId), nodes)

        for (const node of Object.values(nodes)) {
          if (node.kind === 'container' || !node.bodyFile) continue
          const rec = this.getBodyFileRecord(node.id)
          if (rec) trackedByNodeId.set(node.id, rec)
        }
        this.db.exec('COMMIT')
      } catch (error) {
        try {
          this.db.exec('ROLLBACK')
        } catch {
          // ignore
        }
        throw error
      }

      if (!cacheHit) {
        this.persistActiveViewCacheIfCurrent(cacheKey, snapshotRevision, compiledView)
      }

      const partialGraph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: asString(metaRow.workspace_id),
        title: asString(metaRow.title),
        revision: snapshotRevision,
        ...(projectRoot !== undefined ? { projectRoot } : {}),
        activeCursor,
        nodes,
        placements: {},
        slices: {},
      }

      const syncActive = options.syncActiveFiles ?? true
      const bodyCache = new Map<string, LoadedNodeContent | undefined>()

      // Two-phase atomic active-file sync:
      // 1. Read & validate ONLY active visible leaf body files (zero hidden reads).
      // 2. If ANY active file is missing/corrupt, throw BEFORE any DB mutation so previous valid state stays intact.
      // 3. Apply all detected external edits in ONE concurrency-checked SQLite transaction (index-only, no revision bump).
      if (syncActive) {
        const pendingSyncs: PendingBodySync[] = []
        const issues: string[] = []

        for (const node of Object.values(nodes)) {
          if (node.kind === 'container' || !node.bodyFile) continue
          const fullPath = join(this.dir, node.bodyFile)
          if (!existsSync(fullPath)) {
            issues.push(`Node "${node.id}" bodyFile "${node.bodyFile}" does not exist on disk`)
            continue
          }
          options.onBodyFileRead?.(node.id, node.bodyFile)
          const raw = readFileSync(fullPath, 'utf8')
          const actualHash = hashContent(raw)
          const tracked = trackedByNodeId.get(node.id)
          let parsed: LoadedNodeContent
          try {
            this.assertFrozenBodyHash(node.id, node.bodyFile, actualHash, tracked?.relPath === node.bodyFile ? tracked.contentHash : undefined)
            parsed = parseRawBodyFile(node.id, node.kind, node.bodyFile, raw)
          } catch (error) {
            if (error instanceof ContextValidationError) {
              issues.push(...error.issues)
            } else {
              issues.push(error instanceof Error ? error.message : String(error))
            }
            continue
          }
          bodyCache.set(node.id, parsed)

          if (!tracked || tracked.relPath !== node.bodyFile || tracked.contentHash !== actualHash) {
            const st = statSync(fullPath)
            pendingSyncs.push({
              nodeId: node.id,
              kind: node.kind,
              title: node.title,
              reasoning: node.reasoning,
              relPath: node.bodyFile,
              parsed,
              actualHash,
              byteSize: st.size,
              mtimeMs: st.mtimeMs,
              existingToolMeta: node.toolMeta,
              expectedTrackedHash: tracked?.contentHash ?? null,
            })
          }
        }

        if (issues.length > 0) {
          throw new ContextValidationError(issues)
        }

        if (pendingSyncs.length > 0) {
          const applied = this.applyPendingBodySyncsInTx(pendingSyncs, snapshotRevision)
          if (!applied) {
            // Concurrent writer updated nodes/revision; re-read fresh snapshot before retrying.
            if (attempt + 1 < MAX_EXTERNAL_SYNC_RETRIES) {
              continue
            }
          } else {
            options.onExternalBodyAbsorbed?.(pendingSyncs.map((p) => p.nodeId))
            for (const item of pendingSyncs) {
              if (isToolJsonKind(item.kind)) {
                const refreshed = this.getNodeMeta(item.nodeId)
                if (refreshed) nodes[item.nodeId] = refreshed
              }
            }
          }
        }
      }

      const readNodeBody = (nodeId: string): LoadedNodeContent | undefined => {
        if (bodyCache.has(nodeId)) return bodyCache.get(nodeId)
        const body = this.readNodeBody(nodeId, {
          syncExternal: false,
          ...(options.onBodyFileRead !== undefined ? { onBodyFileRead: options.onBodyFileRead } : {}),
        })
        bodyCache.set(nodeId, body)
        return body
      }

      return materializeGraph(partialGraph, {
        cursor,
        compiledView,
        ...(options.managedOverrides !== undefined ? { managedOverrides: options.managedOverrides } : {}),
        ...(options.allowExternalFileRefs !== undefined ? { allowExternalFileRefs: options.allowExternalFileRefs } : {}),
        ...(options.maxLiveFileBytes !== undefined ? { maxLiveFileBytes: options.maxLiveFileBytes } : {}),
        ...(options.projectionOverlay !== undefined ? { projectionOverlay: options.projectionOverlay } : {}),
        readNodeBody,
        workspaceRoot: this.dir,
      })
    }

    // Unreachable under normal operation; fallback to non-syncing materialize.
    return this.materialize({ ...options, syncActiveFiles: false })
  }

  /**
   * Collect all placements and slices referencing `nodeId`, either directly or via ancestor containers.
   */
  private resolveNodeLocations(nodeId: string): {
    occurrences: ContextSearchOccurrence[]
    sliceIds: string[]
    frozenSliceIds?: string[]
  } {
    const ancestorRows = this.db.prepare(
      `WITH RECURSIVE anc(id, frozen) AS (
         SELECT ?, 0
         UNION
         SELECT cc.container_id, a.frozen OR EXISTS (
           SELECT 1 FROM json_each(parent.compression_json, '$.frozenSlotIds') f WHERE f.value = cc.slot_id
         )
         FROM container_children cc
         JOIN anc a ON cc.child_id = a.id
         JOIN nodes parent ON parent.id = cc.container_id
       )
       SELECT id, MAX(frozen) AS frozen FROM anc GROUP BY id`,
    ).all(nodeId) as SqlRow[]
    const ancestorNodeIds = ancestorRows.map((r) => asString(r.id))
    const frozenAncestorIds = new Set(ancestorRows.filter((r) => r.frozen === 1).map((r) => asString(r.id)))

    const placeholders = ancestorNodeIds.map(() => '?').join(', ')
    const placementRows = this.db
      .prepare(
        `SELECT id, node_id, omitted, label
           FROM placements
          WHERE node_id IN (${placeholders})
          ORDER BY created_at, id`,
      )
      .all(...ancestorNodeIds) as SqlRow[]

    const occurrences: ContextSearchOccurrence[] = placementRows.map((r) => {
      const label = asOptionalString(r.label)
      return {
        placementId: asString(r.id),
        omitted: Number(r.omitted ?? 0) !== 0,
        ...(frozenAncestorIds.has(asString(r.node_id)) ? { frozen: true } : {}),
        ...(label !== undefined ? { label } : {}),
      }
    })

    const sliceRows = this.db
      .prepare(
        `SELECT DISTINCT slice_id, node_id
           FROM slice_items
          WHERE node_id IN (${placeholders})
          ORDER BY slice_id`,
      )
      .all(...ancestorNodeIds) as SqlRow[]
    const sliceIds = new Set<string>()
    const frozenSliceIds = new Set<string>()
    for (const row of sliceRows) {
      const id = asString(row.slice_id)
      sliceIds.add(id)
      if (frozenAncestorIds.has(asString(row.node_id))) frozenSliceIds.add(id)
    }

    return {
      occurrences,
      sliceIds: [...sliceIds],
      ...(frozenSliceIds.size > 0 ? { frozenSliceIds: [...frozenSliceIds] } : {}),
    }
  }

  search(query: string, options: ContextSearchOptions = {}): ContextSearchHit[] {
    this.assertOpen()
    if (hasLegacyViewCursor(options.cursor)) throw new ContextValidationError([LEGACY_COMPRESSION_MESSAGE])
    const trimmed = query.trim()
    if (trimmed.length === 0) return []

    const limit = Math.max(1, options.limit ?? 50)
    const scope = options.scope ?? 'all'
    const cursor = options.cursor ?? this.getActiveCursor()
    const activeNodeIds = this.collectActiveNodeIds(cursor)
    if (scope === 'active' && activeNodeIds.size === 0) return []

    const kindList = options.kinds && options.kinds.length > 0 ? [...new Set(options.kinds)] : null
    const codePointLen = [...trimmed].length
    const useFts = codePointLen >= FTS_TRIGRAM_MIN_CODEPOINTS

    const whereClauses: string[] = []
    const params: Array<string | number> = []

    if (useFts) {
      whereClauses.push('node_fts MATCH ?')
      params.push(buildFtsTrigramQuery(trimmed))
    } else {
      const normalizedShort = normalizeUnicodeLower(trimmed)
      whereClauses.push('(instr(unicode_lower(f.title), ?) > 0 OR instr(unicode_lower(f.body_text), ?) > 0)')
      params.push(normalizedShort, normalizedShort)
    }

    const canPushActiveInSql = scope === 'active' && activeNodeIds.size <= 500
    if (canPushActiveInSql) {
      const activeList = [...activeNodeIds]
      whereClauses.push(`n.id IN (${activeList.map(() => '?').join(', ')})`)
      params.push(...activeList)
    }

    if (kindList) {
      whereClauses.push(`n.kind IN (${kindList.map(() => '?').join(', ')})`)
      params.push(...kindList)
    }

    const orderBy = useFts ? 'bm25(node_fts), n.updated_at DESC' : 'n.updated_at DESC'
    const pushLimitInSql = scope === 'all' || canPushActiveInSql
    const sql = `SELECT n.id, n.kind, n.title, n.body_file, f.body_text
                   FROM node_fts f
                   JOIN nodes n ON n.id = f.node_id
                  WHERE ${whereClauses.join(' AND ')}
                  ORDER BY ${orderBy}${pushLimitInSql ? '\n                  LIMIT ?' : ''}`
    if (pushLimitInSql) {
      params.push(limit)
    }

    const stmt = this.db.prepare(sql)
    const matchedRows: SqlRow[] = []
    if (pushLimitInSql) {
      matchedRows.push(...(stmt.all(...params) as SqlRow[]))
    } else {
      // Stream rows via iterator when activeNodeIds > 500 so we never load the full table into JS.
      for (const r of stmt.iterate(...params) as Iterable<SqlRow>) {
        const nodeId = asString(r.id)
        if (!activeNodeIds.has(nodeId)) continue
        matchedRows.push(r)
        if (matchedRows.length >= limit) break
      }
    }

    const hits: ContextSearchHit[] = []
    for (const r of matchedRows) {
      const nodeId = asString(r.id)
      const kind = asString(r.kind) as ContextNodeKind
      const title = asString(r.title)
      const bodyFile = asOptionalString(r.body_file)
      const bodyText = asString(r.body_text)
      const locations = this.resolveNodeLocations(nodeId)

      hits.push({
        nodeId,
        kind,
        title,
        ...(bodyFile !== undefined ? { bodyFile } : {}),
        inActiveView: activeNodeIds.has(nodeId),
        ...locations,
        snippet: buildSnippet(title, bodyText, trimmed),
        matchMode: useFts ? 'fts5-trigram' : 'substring',
      })
      if (hits.length >= limit) break
    }

    return hits
  }

  exportYaml(): string {
    const graph = this.loadGraph()
    return YAML.stringify(graph, { lineWidth: 100 })
  }
}
