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
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import YAML from 'yaml'
import {
  collectFoldSnapshotEntries,
  compileActiveView,
  computeNodeSnapshotHash,
  findBranchTipInGraph,
  hasPinnedRecursiveGraph,
  makeActiveViewCacheKey,
  resolveActiveFoldIds,
  serializeNodeBodyContent,
  type CompiledActiveEntry,
  type CompiledActiveView,
  type CompiledFoldState,
  type CrossedBranchPoint,
  type FoldPeekItem,
  type FoldPeekResult,
} from '../active-view.ts'
import { walkFoldPins } from '../fold-content.ts'
import { filterValidToolMeta, hashContent, materializeGraph } from '../materialize.ts'
import { computeMinNextSlotSeq } from '../slot-ids.ts'
import {
  CONTEXT_GRAPH_VERSION,
  type AutoGroupMeta,
  type BranchHeadState,
  type ContextCursor,
  type ContextNodeKind,
  type ContextNodeMeta,
  type ContextNodeOrigin,
  type ContextSlice,
  type ContextWorkspaceGraph,
  type FileRefConfig,
  type FoldRecord,
  type FoldSourceSnapshot,
  type LoadedNodeContent,
  type ManagedPolicy,
  type MaterializedContext,
  type Placement,
  type RemoveRangePlan,
  type SiblingBranchInfo,
  type ToolCallDisplayMeta,
  type ToolExchangeBody,
  type ToolPairBody,
  type ViewCommit,
} from '../types.ts'
import {
  ContextValidationError,
  validateToolExchangeBody,
  validateToolPairBody,
  validateWorkspaceGraph,
} from '../validate.ts'
import {
  applySqlitePragmas,
  initializeSqliteSchema,
  migrateSqliteSchemaV1ToV2,
  migrateSqliteSchemaV2ToV3,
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

function parseRawBodyFile(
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
  private closed = false
  private yamlBackupCache: { mtimeMs: number; size: number; files: ReadonlySet<string> } | null = null

  private constructor(dir: string, dbPath: string, db: DatabaseSync) {
    this.dir = dir
    this.dbPath = dbPath
    this.db = db
    this.db.function('unicode_lower', { deterministic: true }, (value: unknown) =>
      typeof value === 'string' ? normalizeUnicodeLower(value) : '',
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

  /**
   * Lightweight read of workspace ID from context.sqlite without loading bodies or full graph.
   */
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
        .prepare('SELECT schema_version, import_status, workspace_id FROM workspace_meta WHERE singleton = 1')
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
    return JSON.parse(row.active_cursor_json) as ContextCursor
  }

  getBranchHead(tipPlacementId: string): BranchHeadState | undefined {
    this.assertOpen()
    const row = this.db
      .prepare('SELECT tip_placement_id, view_version_id, updated_at FROM branch_heads WHERE tip_placement_id = ?')
      .get(tipPlacementId) as SqlRow | undefined
    if (!row) return undefined
    return this.hydrateBranchHead(row)
  }

  private hydrateFold(row: SqlRow): FoldRecord {
    const childFoldIds = parseOptionalJson<string[]>(row.child_fold_ids_json)
    return {
      id: asString(row.id),
      summaryNodeId: asString(row.summary_node_id),
      slotId: asString(row.slot_id),
      commitTipPlacementId: asString(row.commit_tip_placement_id),
      sources: JSON.parse(asString(row.sources_json)) as FoldSourceSnapshot[],
      ...(childFoldIds && childFoldIds.length > 0 ? { childFoldIds } : {}),
      anchorBeforePlacementId:
        row.anchor_before_placement_id === null || row.anchor_before_placement_id === undefined
          ? null
          : asString(row.anchor_before_placement_id),
      anchorAfterPlacementId:
        row.anchor_after_placement_id === null || row.anchor_after_placement_id === undefined
          ? null
          : asString(row.anchor_after_placement_id),
      createdAt: asNumber(row.created_at),
      updatedAt: asNumber(row.updated_at),
    }
  }

  private hydrateViewCommit(row: SqlRow): ViewCommit {
    return {
      id: asString(row.id),
      parentId: row.parent_id === null || row.parent_id === undefined ? null : asString(row.parent_id),
      commitTipPlacementId: asString(row.commit_tip_placement_id),
      kind: asString(row.kind) as 'fold' | 'unfold',
      foldId: asString(row.fold_id),
      createdAt: asNumber(row.created_at),
    }
  }

  private hydrateBranchHead(row: SqlRow): BranchHeadState {
    return {
      tipPlacementId: asString(row.tip_placement_id),
      viewVersionId:
        row.view_version_id === null || row.view_version_id === undefined
          ? null
          : asString(row.view_version_id),
      updatedAt: asNumber(row.updated_at),
    }
  }

  getBodyFileRecord(nodeId: string): BodyFileRecord | undefined {
    this.assertOpen()
    const row = this.db
      .prepare(
        `SELECT node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at
           FROM node_body_files
          WHERE node_id = ?`,
      )
      .get(nodeId) as SqlRow | undefined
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
      createdAt: asNumber(row.created_at),
      updatedAt: asNumber(row.updated_at),
    }
  }

  private hydratePlacement(row: SqlRow, foldedIds: string[] | undefined): Placement {
    const slotId = asOptionalString(row.slot_id)
    const omitted = asOptionalBoolean(row.omitted)
    const label = asOptionalString(row.label)
    const hasFoldedIds = Number(row.has_folded_ids ?? 0) !== 0
    const resolvedFolded = foldedIds !== undefined ? foldedIds : hasFoldedIds ? [] : undefined

    return {
      id: asString(row.id),
      nodeId: asString(row.node_id),
      parentId: row.parent_id === null || row.parent_id === undefined ? null : asString(row.parent_id),
      ...(slotId !== undefined ? { slotId } : {}),
      ...(omitted !== undefined ? { omitted } : {}),
      ...(label !== undefined ? { label } : {}),
      ...(resolvedFolded !== undefined ? { foldedPlacementIds: resolvedFolded } : {}),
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

      const foldedByPlacement = new Map<string, string[]>()
      const foldedRows = this.db
        .prepare('SELECT placement_id, folded_placement_id FROM placement_folded_ids ORDER BY placement_id, position')
        .all() as SqlRow[]
      for (const r of foldedRows) {
        const pid = asString(r.placement_id)
        const list = foldedByPlacement.get(pid) ?? []
        list.push(asString(r.folded_placement_id))
        foldedByPlacement.set(pid, list)
      }

      const placements: Record<string, Placement> = {}
      const placementRows = this.db.prepare('SELECT * FROM placements ORDER BY created_at, id').all() as SqlRow[]
      for (const r of placementRows) {
        const id = asString(r.id)
        placements[id] = this.hydratePlacement(r, foldedByPlacement.get(id))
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

      const folds: Record<string, FoldRecord> = {}
      const foldRows = this.db.prepare('SELECT * FROM folds ORDER BY created_at, id').all() as SqlRow[]
      for (const r of foldRows) {
        const fold = this.hydrateFold(r)
        folds[fold.id] = fold
      }

      const viewCommits: Record<string, ViewCommit> = {}
      const vcRows = this.db.prepare('SELECT * FROM view_commits ORDER BY created_at, id').all() as SqlRow[]
      for (const r of vcRows) {
        const vc = this.hydrateViewCommit(r)
        viewCommits[vc.id] = vc
      }

      const branchHeads: Record<string, BranchHeadState> = {}
      const bhRows = this.db.prepare('SELECT * FROM branch_heads ORDER BY tip_placement_id').all() as SqlRow[]
      for (const r of bhRows) {
        const bh = this.hydrateBranchHead(r)
        branchHeads[bh.tipPlacementId] = bh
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
        activeCursor: JSON.parse(asString(metaRow.active_cursor_json)) as ContextCursor,
        nodes,
        placements,
        slices,
        ...(Object.keys(folds).length > 0 ? { folds } : {}),
        ...(Object.keys(viewCommits).length > 0 ? { viewCommits } : {}),
        ...(Object.keys(branchHeads).length > 0 ? { branchHeads } : {}),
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
    const row = this.db.prepare('SELECT * FROM nodes WHERE id = ?').get(nodeId) as SqlRow | undefined
    if (!row) return undefined
    const childRows = this.db
      .prepare('SELECT child_id, slot_id FROM container_children WHERE container_id = ? ORDER BY position')
      .all(nodeId) as SqlRow[]
    const sourceRows = this.db
      .prepare('SELECT source_id FROM node_sources WHERE node_id = ? ORDER BY position')
      .all(nodeId) as SqlRow[]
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
      const parsed = parseRawBodyFile(nodeId, kind, relPath, raw)

      if (options.syncExternal) {
        const actualHash = hashContent(raw)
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
        const parsed = parseRawBodyFile(nodeId, kind, relPath, raw)
        const actualHash = hashContent(raw)
        const tracked = trackedByNodeId.get(nodeId)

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

      // Invalidate derived active view cache so fold staleness reflects newly synced body hashes.
      this.db.exec('DELETE FROM active_view_cache')
      this.db.exec('DELETE FROM active_view_meta')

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
        let parsed: LoadedNodeContent
        try {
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

        const actualHash = hashContent(raw)
        const trackedPath = asOptionalString(r.tracked_path)
        const trackedHash = asOptionalString(r.tracked_hash)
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
      // Pure cursor navigation does not mutate topology or folds, so cached branch active views remain valid.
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
      this.db.exec('DELETE FROM view_commits')
      this.db.exec('DELETE FROM fold_sources')
      this.db.exec('DELETE FROM folds')
      this.db.exec('DELETE FROM branch_heads')
      this.db.exec('DELETE FROM placement_folded_ids')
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
           message_role, trigger_flag, auto_group_json, step_id,
           has_children_array, has_sources_array, created_at, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        `INSERT INTO placements (id, node_id, parent_id, slot_id, omitted, label, has_folded_ids, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      const insertFoldedStmt = this.db.prepare(
        'INSERT INTO placement_folded_ids (placement_id, position, folded_placement_id) VALUES (?, ?, ?)',
      )
      for (const p of Object.values(nextGraph.placements)) {
        insertPlacementStmt.run(
          p.id,
          p.nodeId,
          p.parentId,
          p.slotId ?? null,
          toSqlNullableBool(p.omitted),
          p.label ?? null,
          p.foldedPlacementIds !== undefined ? 1 : 0,
          p.createdAt,
        )
        if (p.foldedPlacementIds) {
          for (let i = 0; i < p.foldedPlacementIds.length; i += 1) {
            insertFoldedStmt.run(p.id, i, p.foldedPlacementIds[i]!)
          }
        }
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

      if (nextGraph.folds) {
        const insertFoldStmt = this.db.prepare(
          `INSERT INTO folds (
             id, summary_node_id, slot_id, commit_tip_placement_id,
             anchor_before_placement_id, anchor_after_placement_id,
             sources_json, child_fold_ids_json, created_at, updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        const insertFoldSourceStmt = this.db.prepare(
          'INSERT INTO fold_sources (fold_id, position, source_placement_id, source_node_id) VALUES (?, ?, ?, ?)',
        )
        for (const f of Object.values(nextGraph.folds)) {
          insertFoldStmt.run(
            f.id,
            f.summaryNodeId,
            f.slotId ?? null,
            f.commitTipPlacementId,
            f.anchorBeforePlacementId,
            f.anchorAfterPlacementId,
            JSON.stringify(f.sources),
            f.childFoldIds && f.childFoldIds.length > 0 ? JSON.stringify(f.childFoldIds) : null,
            f.createdAt,
            f.updatedAt,
          )
          for (let i = 0; i < f.sources.length; i += 1) {
            const src = f.sources[i]!
            insertFoldSourceStmt.run(f.id, i, src.placementId, src.nodeId)
          }
        }
      }

      if (nextGraph.viewCommits) {
        const insertViewCommitStmt = this.db.prepare(
          `INSERT INTO view_commits (id, parent_id, commit_tip_placement_id, kind, fold_id, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        for (const vc of Object.values(nextGraph.viewCommits)) {
          insertViewCommitStmt.run(vc.id, vc.parentId, vc.commitTipPlacementId, vc.kind, vc.foldId, vc.createdAt)
        }
      }

      if (nextGraph.branchHeads) {
        const insertBranchHeadStmt = this.db.prepare(
          'INSERT INTO branch_heads (tip_placement_id, view_version_id, updated_at) VALUES (?, ?, ?)',
        )
        for (const bh of Object.values(nextGraph.branchHeads)) {
          insertBranchHeadStmt.run(bh.tipPlacementId, bh.viewVersionId, bh.updatedAt)
        }
      }

      // Immediately warm persistent active view index for nextGraph.activeCursor inside this commit tx (0 disk reads).
      const compiledActive = compileActiveView(nextGraph, nextGraph.activeCursor, {
        getBodyHash: (nid) =>
          nextBodyRecords.get(nid)?.contentHash ?? existingBodyRecordsByNodeId.get(nid)?.contentHash,
      })
      const activeCacheKey = makeActiveViewCacheKey(
        nextGraph.activeCursor,
        compiledActive.effectiveViewVersionId,
      )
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
    for (const r of this.db
      .prepare('SELECT n.body_file FROM folds f JOIN nodes n ON n.id = f.summary_node_id WHERE n.body_file IS NOT NULL')
      .all() as SqlRow[]) {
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
        `WITH RECURSIVE chain(id, node_id, parent_id, slot_id, omitted, label, has_folded_ids, created_at, depth) AS (
           SELECT id, node_id, parent_id, slot_id, omitted, label, has_folded_ids, created_at, 0
             FROM placements
            WHERE id = ?
           UNION ALL
           SELECT p.id, p.node_id, p.parent_id, p.slot_id, p.omitted, p.label, p.has_folded_ids, p.created_at, c.depth + 1
             FROM placements p
             JOIN chain c ON p.id = c.parent_id
         )
         SELECT id, node_id, parent_id, slot_id, omitted, label, has_folded_ids, created_at
           FROM chain
          ORDER BY depth DESC`,
      )
      .all(placementId) as SqlRow[]

    if (rows.length === 0) return []

    const foldedStmt = this.db.prepare(
      'SELECT folded_placement_id FROM placement_folded_ids WHERE placement_id = ? ORDER BY position',
    )
    return rows.map((r) => {
      const hasFolded = Number(r.has_folded_ids ?? 0) !== 0
      const foldedIds = hasFolded
        ? (foldedStmt.all(asString(r.id)) as SqlRow[]).map((f) => asString(f.folded_placement_id))
        : undefined
      return this.hydratePlacement(r, foldedIds)
    })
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

    const foldedStmt = this.db.prepare(
      'SELECT folded_placement_id FROM placement_folded_ids WHERE placement_id = ? ORDER BY position',
    )
    const siblings = siblingRows.map((r) => {
      const hasFolded = Number(r.has_folded_ids ?? 0) !== 0
      const foldedIds = hasFolded
        ? (foldedStmt.all(asString(r.id)) as SqlRow[]).map((f) => asString(f.folded_placement_id))
        : undefined
      return this.hydratePlacement(r, foldedIds)
    })
    siblings.sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const activeIndex = siblings.findIndex((p) => p.id === placementId)
    return {
      parentId,
      siblings,
      activeIndex,
    }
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
    const foldIds = (this.db
      .prepare('SELECT id FROM folds WHERE summary_node_id = ? ORDER BY created_at, id')
      .all(nodeId) as SqlRow[]).map((r) => asString(r.id))

    return {
      nodeId,
      placementIds,
      parentContainerIds,
      sliceIds,
      foldIds,
      totalRefs: placementIds.length + parentContainerIds.length + sliceIds.length + foldIds.length,
    }
  }

  private resolveEffectiveViewVersionIdSql(cursor: ContextCursor): string | null {
    if (cursor.kind !== 'placement') return null
    if (cursor.viewVersionId !== undefined) return cursor.viewVersionId
    const row = this.db
      .prepare('SELECT view_version_id FROM branch_heads WHERE tip_placement_id = ?')
      .get(cursor.placementId) as SqlRow | undefined
    if (!row || row.view_version_id === null || row.view_version_id === undefined) return null
    return asString(row.view_version_id)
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
           view_version_id, slice_id, visible_count, total_chain_length, updated_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(cache_key) DO UPDATE SET
           workspace_revision = excluded.workspace_revision,
           cursor_kind = excluded.cursor_kind,
           tip_placement_id = excluded.tip_placement_id,
           view_version_id = excluded.view_version_id,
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
        view.effectiveViewVersionId,
        sliceId,
        view.visibleCount,
        view.totalChainLength,
        now,
      )

    const insertCacheStmt = this.db.prepare(
      `INSERT INTO active_view_cache (
         cache_key, position, entry_kind, placement_id, fold_id, node_id, slot_id, fold_state_json
       )
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    for (let i = 0; i < view.entries.length; i += 1) {
      const entry = view.entries[i]!
      if (entry.kind === 'placement') {
        insertCacheStmt.run(cacheKey, i, 'placement', entry.placementId, null, entry.nodeId, entry.slotId ?? null, null)
      } else if (entry.kind === 'fold') {
        insertCacheStmt.run(
          cacheKey,
          i,
          'fold',
          null,
          entry.foldId,
          entry.summaryNodeId,
          entry.slotId,
          JSON.stringify(entry.state),
        )
      } else {
        insertCacheStmt.run(cacheKey, i, 'slice-item', null, null, entry.nodeId, entry.slotId ?? null, null)
      }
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

  private getFoldRecordById(foldId: string, includeSources = true): FoldRecord | undefined {
    if (includeSources) {
      const row = this.db.prepare('SELECT * FROM folds WHERE id = ?').get(foldId) as SqlRow | undefined
      return row ? this.hydrateFold(row) : undefined
    }
    const row = this.db
      .prepare(
        `SELECT id, summary_node_id, slot_id, commit_tip_placement_id,
                anchor_before_placement_id, anchor_after_placement_id,
                child_fold_ids_json, created_at, updated_at
           FROM folds
          WHERE id = ?`,
      )
      .get(foldId) as SqlRow | undefined
    if (!row) return undefined
    const childFoldIds = parseOptionalJson<string[]>(row.child_fold_ids_json)
    return {
      id: asString(row.id),
      summaryNodeId: asString(row.summary_node_id),
      slotId: asString(row.slot_id),
      commitTipPlacementId: asString(row.commit_tip_placement_id),
      sources: [],
      ...(childFoldIds && childFoldIds.length > 0 ? { childFoldIds } : {}),
      anchorBeforePlacementId:
        row.anchor_before_placement_id === null || row.anchor_before_placement_id === undefined
          ? null
          : asString(row.anchor_before_placement_id),
      anchorAfterPlacementId:
        row.anchor_after_placement_id === null || row.anchor_after_placement_id === undefined
          ? null
          : asString(row.anchor_after_placement_id),
      createdAt: asNumber(row.created_at),
      updatedAt: asNumber(row.updated_at),
    }
  }

  private readActiveViewCache(
    cacheKey: string,
    expectedRevision: number,
    cursor: ContextCursor,
    options: { includeFoldSources?: boolean } = {},
  ): CompiledActiveView | undefined {
    const includeFoldSources = options.includeFoldSources ?? true
    const meta = this.db
      .prepare(
        `SELECT visible_count, total_chain_length, view_version_id
           FROM active_view_meta
          WHERE cache_key = ? AND workspace_revision = ?`,
      )
      .get(cacheKey, expectedRevision) as SqlRow | undefined
    if (!meta) return undefined

    const rows = this.db
      .prepare(
        `SELECT position, entry_kind, placement_id, fold_id, node_id, slot_id, fold_state_json
           FROM active_view_cache
          WHERE cache_key = ?
          ORDER BY position`,
      )
      .all(cacheKey) as SqlRow[]

    const entries: CompiledActiveEntry[] = []
    const activeFoldIds: string[] = []
    for (const r of rows) {
      const entryKind = asString(r.entry_kind)
      const nodeId = asString(r.node_id)
      const slotId = asOptionalString(r.slot_id)
      if (entryKind === 'placement') {
        entries.push({
          kind: 'placement',
          placementId: asString(r.placement_id),
          nodeId,
          ...(slotId !== undefined ? { slotId } : {}),
        })
      } else if (entryKind === 'fold') {
        const foldId = asString(r.fold_id)
        const fold = this.getFoldRecordById(foldId, includeFoldSources)
        const state = parseOptionalJson<CompiledFoldState>(r.fold_state_json)
        if (!fold || !state || !Array.isArray(state.coveredPlacementIds)) return undefined
        activeFoldIds.push(foldId)
        entries.push({
          kind: 'fold',
          foldId,
          summaryNodeId: nodeId,
          nodeId,
          slotId: slotId ?? fold.slotId,
          fold,
          state,
        })
      } else {
        entries.push({
          kind: 'slice-item',
          sliceId: cursor.kind === 'slice' ? cursor.sliceId : '',
          index: asNumber(r.position),
          nodeId,
          ...(slotId !== undefined ? { slotId } : {}),
        })
      }
    }

    const effectiveViewVersionId =
      meta.view_version_id === null || meta.view_version_id === undefined
        ? null
        : asString(meta.view_version_id)

    return {
      cursor,
      effectiveViewVersionId,
      totalChainLength: asNumber(meta.total_chain_length),
      visibleCount: entries.length,
      entries,
      activeFoldIds,
    }
  }

  private loadNodesWithDescendants(
    rootNodeIds: Iterable<string>,
    nodes: Record<string, ContextNodeMeta>,
    activeNodeIds: Set<string>,
  ): void {
    const queue: string[] = [...rootNodeIds]
    while (queue.length > 0) {
      const nid = queue.shift()!
      if (activeNodeIds.has(nid)) continue
      const meta = this.getNodeMeta(nid)
      if (!meta) continue
      activeNodeIds.add(nid)
      nodes[nid] = meta
      if (meta.kind === 'container' && meta.children) {
        for (const childId of meta.children) {
          if (!activeNodeIds.has(childId)) queue.push(childId)
        }
      }
    }
  }

  private compileActiveViewFromSql(cursor: ContextCursor): CompiledActiveView {
    if (cursor.kind === 'empty') {
      return {
        cursor,
        effectiveViewVersionId: null,
        totalChainLength: 0,
        visibleCount: 0,
        entries: [],
        activeFoldIds: [],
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
        effectiveViewVersionId: null,
        totalChainLength: entries.length,
        visibleCount: entries.length,
        entries,
        activeFoldIds: [],
      }
    }

    // Placement cursor
    const chain = this.resolvePlacementChain(cursor.placementId)
    const effectiveViewVersionId = this.resolveEffectiveViewVersionIdSql(cursor)

    if (!effectiveViewVersionId) {
      const visible = chain.filter((p) => !p.omitted)
      const entries: CompiledActiveEntry[] = visible.map((p) => ({
        kind: 'placement',
        placementId: p.id,
        nodeId: p.nodeId,
        ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
      }))
      return {
        cursor,
        effectiveViewVersionId: null,
        totalChainLength: chain.length,
        visibleCount: entries.length,
        entries,
        activeFoldIds: [],
      }
    }

    // Load only the relevant view_commits chain, folds (and child folds), nodes for fold sources,
    // and direct external children of surviving fold placements (zero disk reads, no full-graph load).
    const viewCommits: Record<string, ViewCommit> = {}
    const vcStmt = this.db.prepare('SELECT * FROM view_commits WHERE id = ?')
    const seenVc = new Set<string>()
    let curVcId: string | null = effectiveViewVersionId
    while (curVcId !== null && !seenVc.has(curVcId)) {
      seenVc.add(curVcId)
      const row = vcStmt.get(curVcId) as SqlRow | undefined
      if (!row) break
      const vc = this.hydrateViewCommit(row)
      viewCommits[vc.id] = vc
      curVcId = vc.parentId
    }

    const folds: Record<string, FoldRecord> = {}
    const loadFoldRecursive = (fid: string): void => {
      if (folds[fid]) return
      const f = this.getFoldRecordById(fid)
      if (!f) return
      folds[fid] = f
      for (const childId of f.childFoldIds ?? []) {
        loadFoldRecursive(childId)
      }
    }
    for (const vc of Object.values(viewCommits)) {
      loadFoldRecursive(vc.foldId)
    }

    const placements: Record<string, Placement> = {}
    for (const p of chain) {
      placements[p.id] = p
    }

    const miniGraphForIds: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: '',
      title: '',
      revision: 0,
      activeCursor: cursor,
      nodes: {},
      placements,
      slices: {},
      folds,
      viewCommits,
    }
    const activeFoldIds = resolveActiveFoldIds(miniGraphForIds, effectiveViewVersionId)
    if (activeFoldIds.size === 0) {
      const visible = chain.filter((p) => !p.omitted)
      const entries: CompiledActiveEntry[] = visible.map((p) => ({
        kind: 'placement',
        placementId: p.id,
        nodeId: p.nodeId,
        ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
      }))
      return {
        cursor,
        effectiveViewVersionId,
        totalChainLength: chain.length,
        visibleCount: entries.length,
        entries,
        activeFoldIds: [],
      }
    }

    const nodes: Record<string, ContextNodeMeta> = {}
    const loadedNodeIds = new Set<string>()
    const rootIdsToLoad: string[] = []
    const survivingFoldPlacementIds = new Set<string>()
    const chainIdSet = new Set(chain.map((p) => p.id))

    for (const fid of activeFoldIds) {
      const fold = folds[fid]
      if (!fold) continue
      rootIdsToLoad.push(fold.summaryNodeId)
      for (const { snapshot } of collectFoldSnapshotEntries(miniGraphForIds, fold)) {
        const p = placements[snapshot.placementId]
        if (p && !p.omitted && chainIdSet.has(p.id)) {
          rootIdsToLoad.push(p.nodeId)
          survivingFoldPlacementIds.add(p.id)
        }
      }
    }
    this.loadNodesWithDescendants(rootIdsToLoad, nodes, loadedNodeIds)

    // Load direct external children (+ their tips) for surviving fold placements to populate crossedBranchPoints.
    const childStmt = this.db.prepare(
      'SELECT * FROM placements WHERE parent_id = ? AND COALESCE(omitted, 0) = 0',
    )
    const chainIndex = new Map(chain.map((p, idx) => [p.id, idx]))
    for (const pid of survivingFoldPlacementIds) {
      const idx = chainIndex.get(pid)
      const nextOnChain = idx !== undefined && idx + 1 < chain.length ? chain[idx + 1]!.id : undefined
      const childRows = childStmt.all(pid) as SqlRow[]
      for (const r of childRows) {
        const cid = asString(r.id)
        if (cid === nextOnChain) continue
        const ch = this.hydratePlacement(r, undefined)
        placements[cid] = ch
        // Also ensure tip placement is reachable for findBranchTipInGraph
        const tipId = this.findBranchTip(cid)
        if (tipId !== cid && !placements[tipId]) {
          const tipChain = this.resolvePlacementChain(tipId)
          for (const tp of tipChain) {
            if (!placements[tp.id]) placements[tp.id] = tp
          }
        }
      }
    }

    const bodyHashCache = new Map<string, string | undefined>()
    const bodyHashStmt = this.db.prepare('SELECT content_hash FROM node_body_files WHERE node_id = ?')
    const getBodyHash = (nid: string): string | undefined => {
      if (bodyHashCache.has(nid)) return bodyHashCache.get(nid)
      const r = bodyHashStmt.get(nid) as SqlRow | undefined
      const h = asOptionalString(r?.content_hash)
      bodyHashCache.set(nid, h)
      return h
    }

    const miniGraph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: '',
      title: '',
      revision: 0,
      activeCursor: cursor,
      nodes,
      placements,
      slices: {},
      folds,
      viewCommits,
      ...(effectiveViewVersionId !== null
        ? {
            branchHeads: {
              [cursor.placementId]: {
                tipPlacementId: cursor.placementId,
                viewVersionId: effectiveViewVersionId,
                updatedAt: 0,
              },
            },
          }
        : {}),
    }

    return compileActiveView(miniGraph, cursor, { getBodyHash })
  }

  getCompiledActiveView(cursor?: ContextCursor): CompiledActiveView {
    this.assertOpen()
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
      const activeCursor = JSON.parse(asString(metaRow.active_cursor_json)) as ContextCursor
      targetCursor = cursor ?? activeCursor
      const effectiveVv = this.resolveEffectiveViewVersionIdSql(targetCursor)
      cacheKey = makeActiveViewCacheKey(targetCursor, effectiveVv)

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
    const row = this.db.prepare('SELECT kind, pinned FROM nodes WHERE id = ?').get(nodeId) as SqlRow | undefined
    if (!row) return false
    if (Number(row.pinned ?? 0) !== 0) return true
    if (asString(row.kind) === 'container') {
      const childRows = this.db
        .prepare('SELECT child_id FROM container_children WHERE container_id = ? ORDER BY position')
        .all(nodeId) as SqlRow[]
      for (const cr of childRows) {
        if (this.hasPinnedRecursiveSql(asString(cr.child_id), visited)) return true
      }
    }
    return false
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
      const activeCursor = JSON.parse(asString(metaRow.active_cursor_json)) as ContextCursor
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

      const affectedFoldIdSet = new Set<string>()
      for (let offset = 0; offset < removablePlacementIds.length; offset += 500) {
        const chunk = removablePlacementIds.slice(offset, offset + 500)
        if (chunk.length === 0) continue
        const placeholders = chunk.map(() => '?').join(', ')
        const foldRows = this.db
          .prepare(
            `SELECT DISTINCT fold_id FROM fold_sources WHERE source_placement_id IN (${placeholders})`,
          )
          .all(...chunk) as SqlRow[]
        for (const r of foldRows) {
          affectedFoldIdSet.add(asString(r.fold_id))
        }
      }
      const affectedFoldIds = [...affectedFoldIdSet].sort()

      this.db.exec('COMMIT')
      return {
        baseRevision,
        placementIds: [...placementIds],
        removablePlacementIds,
        skippedPinnedPlacementIds,
        crossesBranchPoint: branchPointPlacementIds.length > 0,
        branchPointPlacementIds,
        affectedExternalBranches,
        affectedFoldIds,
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

  private renderNodeFullTextForPeek(
    node: ContextNodeMeta,
    body: LoadedNodeContent | undefined,
    visited = new Set<string>(),
  ): string {
    if (visited.has(node.id)) return ''
    visited.add(node.id)
    if (node.kind === 'container') {
      const parts: string[] = []
      for (const cid of node.children ?? []) {
        const child = this.getNodeMeta(cid)
        if (!child) continue
        const childBody = child.bodyFile ? this.readNodeBody(child.id, { syncExternal: false }) : undefined
        const childText = this.renderNodeFullTextForPeek(child, childBody, visited)
        if (childText.length > 0) parts.push(childText)
      }
      return parts.join('\n')
    }
    if (node.kind === 'tool-pair') {
      const pair = body?.toolPair
      if (!pair) return ''
      return `${pair.call.name}(${pair.call.arguments})\n=> ${pair.result.content}`
    }
    if (node.kind === 'tool-exchange') {
      const ex = body?.toolExchange
      if (!ex) return ''
      const parts: string[] = []
      if (ex.assistantText) parts.push(ex.assistantText)
      for (const call of ex.calls) {
        const res = ex.results.find((r) => r.callId === call.callId)
        parts.push(`${call.name}(${call.arguments})\n=> ${res?.content ?? ''}`)
      }
      return parts.join('\n')
    }
    return body?.text ?? node.inlineText ?? ''
  }

  peekFold(foldId: string, options: { offset?: number; limit?: number } = {}): FoldPeekResult {
    this.assertOpen()
    const offset = Math.max(0, Math.floor(options.offset ?? 0))
    const limit = Math.max(1, Math.floor(options.limit ?? 50))

    let fold: FoldRecord | undefined
    let summaryNode: ContextNodeMeta | undefined
    const childFolds: Record<string, FoldRecord> = {}
    const placementById = new Map<string, Placement>()
    const nodes: Record<string, ContextNodeMeta> = {}
    const bodyHashes = new Map<string, string | undefined>()
    const crossedBranchPoints: CrossedBranchPoint[] = []

    this.db.exec('BEGIN DEFERRED')
    try {
      fold = this.getFoldRecordById(foldId)
      if (!fold) {
        throw new Error(`Fold "${foldId}" not found`)
      }
      summaryNode = this.getNodeMeta(fold.summaryNodeId)
      if (!summaryNode) {
        throw new Error(`Summary node "${fold.summaryNodeId}" for fold "${foldId}" not found`)
      }

      const loadFoldRec = (fid: string): void => {
        if (childFolds[fid]) return
        const f = fid === fold!.id ? fold! : this.getFoldRecordById(fid)
        if (!f) return
        childFolds[fid] = f
        for (const cid of f.childFoldIds ?? []) loadFoldRec(cid)
      }
      loadFoldRec(fold.id)

      const miniGraphForSnapshots: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: '',
        title: '',
        revision: 0,
        activeCursor: { kind: 'empty' },
        nodes: {},
        placements: {},
        slices: {},
        folds: childFolds,
      }
      const snapshotEntries = collectFoldSnapshotEntries(miniGraphForSnapshots, fold)

      const placementStmt = this.db.prepare('SELECT * FROM placements WHERE id = ?')
      const bodyHashStmt = this.db.prepare('SELECT content_hash FROM node_body_files WHERE node_id = ?')
      const loadedNodeIds = new Set<string>()
      const survivingIds: string[] = []
      const survivingSet = new Set<string>()

      for (const { snapshot } of snapshotEntries) {
        const pRow = placementStmt.get(snapshot.placementId) as SqlRow | undefined
        if (!pRow) continue
        const p = this.hydratePlacement(pRow, undefined)
        if (p.omitted) continue
        placementById.set(p.id, p)
        survivingIds.push(p.id)
        survivingSet.add(p.id)
        this.loadNodesWithDescendants([p.nodeId], nodes, loadedNodeIds)
      }

      for (const nid of loadedNodeIds) {
        const bRow = bodyHashStmt.get(nid) as SqlRow | undefined
        bodyHashes.set(nid, asOptionalString(bRow?.content_hash))
      }

      // Compute crossed branch points along the surviving placements
      const tipChain =
        fold.commitTipPlacementId && placementStmt.get(fold.commitTipPlacementId)
          ? this.resolvePlacementChain(fold.commitTipPlacementId)
          : []
      const tipChainIndex = new Map(tipChain.map((p, idx) => [p.id, idx]))
      const childStmt = this.db.prepare(
        'SELECT id FROM placements WHERE parent_id = ? AND COALESCE(omitted, 0) = 0',
      )
      const seenFork = new Set<string>()
      for (const pid of survivingIds) {
        const idx = tipChainIndex.get(pid)
        const nextOnChain =
          idx !== undefined && idx + 1 < tipChain.length
            ? tipChain[idx + 1]!.id
            : undefined
        const childRows = childStmt.all(pid) as SqlRow[]
        const childIds = childRows.map((r) => asString(r.id))
        const externalIds = childIds.filter((cid) => cid !== nextOnChain && !survivingSet.has(cid))
        if (externalIds.length > 0 && !seenFork.has(pid)) {
          seenFork.add(pid)
          crossedBranchPoints.push({
            forkPlacementId: pid,
            siblingsCount: childIds.length,
            externalBranchTipIds: [...new Set(externalIds.map((cid) => this.findBranchTip(cid)))],
          })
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

    const evalGraph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: '',
      title: '',
      revision: 0,
      activeCursor: { kind: 'empty' },
      nodes,
      placements: Object.fromEntries(placementById.entries()),
      slices: {},
      folds: childFolds,
    }
    const snapshotEntries = collectFoldSnapshotEntries(evalGraph, fold!)
    const getBodyHash = (nid: string): string | undefined => bodyHashes.get(nid)

    let changedSourceCount = 0
    let missingSourceCount = 0
    let aliveSourceCount = 0
    const statusByIndex: Array<{ alive: boolean; changed: boolean; pinned: boolean }> = []

    for (const { snapshot } of snapshotEntries) {
      const p = placementById.get(snapshot.placementId)
      if (!p) {
        missingSourceCount += 1
        statusByIndex.push({ alive: false, changed: false, pinned: false })
        continue
      }
      aliveSourceCount += 1
      const node = nodes[p.nodeId]
      const pinned = node ? hasPinnedRecursiveGraph(evalGraph, node.id) : false
      const currentHash = node ? computeNodeSnapshotHash(evalGraph, node.id, getBodyHash) : `missing:${p.nodeId}`
      const changed =
        p.nodeId !== snapshot.nodeId
        || currentHash !== snapshot.contentHash
        || pinned !== snapshot.pinnedAtFold
      if (changed) changedSourceCount += 1
      statusByIndex.push({ alive: true, changed, pinned })
    }

    const summaryBody = summaryNode!.bodyFile
      ? this.readNodeBody(summaryNode!.id, { syncExternal: false })
      : undefined
    const summaryText = summaryBody?.text ?? summaryNode!.inlineText ?? ''

    const items: FoldPeekItem[] = []
    const end = Math.min(snapshotEntries.length, offset + limit)
    for (let i = offset; i < end; i += 1) {
      const { snapshot } = snapshotEntries[i]!
      const st = statusByIndex[i]!
      if (!st.alive) {
        items.push({
          status: 'missing',
          index: i,
          placementId: snapshot.placementId,
          ...(snapshot.slotId !== undefined ? { slotId: snapshot.slotId } : {}),
          nodeId: snapshot.nodeId,
          kind: snapshot.kind,
          title: snapshot.title,
          pinnedAtFold: snapshot.pinnedAtFold,
        })
        continue
      }
      const p = placementById.get(snapshot.placementId)!
      const node = nodes[p.nodeId]!
      const body = node.bodyFile ? this.readNodeBody(node.id, { syncExternal: false }) : undefined
      const fullText = this.renderNodeFullTextForPeek(node, body)
      const compactPreview = fullText.replace(/\s+/g, ' ').trim()
      const textPreview = compactPreview.length > 200 ? `${compactPreview.slice(0, 200)}…` : compactPreview
      items.push({
        status: 'alive',
        index: i,
        placementId: p.id,
        ...(p.slotId !== undefined ? { slotId: p.slotId } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        pinned: st.pinned,
        changed: st.changed,
        textPreview,
        fullText,
        ...(body?.toolPair !== undefined ? { toolPair: structuredClone(body.toolPair) } : {}),
        ...(body?.toolExchange !== undefined ? { toolExchange: structuredClone(body.toolExchange) } : {}),
      })
    }

    return {
      foldId: fold!.id,
      summaryNodeId: fold!.summaryNodeId,
      slotId: fold!.slotId,
      title: summaryNode!.title,
      summaryText,
      commitTipPlacementId: fold!.commitTipPlacementId,
      stale: missingSourceCount > 0 || changedSourceCount > 0,
      changedSourceCount,
      missingSourceCount,
      aliveSourceCount,
      totalSourceCount: snapshotEntries.length,
      offset,
      limit,
      hasMore: end < snapshotEntries.length,
      items,
      crossedBranchPoints,
    }
  }

  /**
   * Collect all active visible node IDs reachable from a cursor (including nested containers,
   * active fold summary nodes, and surviving pinned sources inside active folds).
   * Excludes omitted and non-pinned folded hidden nodes. Does not read any body files.
   */
  private collectActiveSubgraph(cursor: ContextCursor): {
    placements: Record<string, Placement>
    slices: Record<string, ContextSlice>
    nodes: Record<string, ContextNodeMeta>
    activeNodeIds: Set<string>
  } {
    const view = this.compileActiveViewFromSql(cursor)
    const placements: Record<string, Placement> = {}
    const slices: Record<string, ContextSlice> = {}
    const rootNodeIds: string[] = []

    for (const entry of view.entries) {
      if (entry.kind === 'placement') {
        rootNodeIds.push(entry.nodeId)
      } else if (entry.kind === 'fold') {
        rootNodeIds.push(entry.summaryNodeId)
        for (const item of walkFoldPins(entry.state)) {
          rootNodeIds.push(item.kind === 'fold' ? item.state.summaryNodeId : item.source.nodeId)
        }
      } else {
        rootNodeIds.push(entry.nodeId)
      }
    }

    const nodes: Record<string, ContextNodeMeta> = {}
    const activeNodeIds = new Set<string>()
    this.loadNodesWithDescendants(rootNodeIds, nodes, activeNodeIds)
    return { placements, slices, nodes, activeNodeIds }
  }

  materialize(options: MaterializeBackendOptions = {}): MaterializedContext {
    this.assertOpen()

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
        activeCursor = JSON.parse(asString(metaRow.active_cursor_json)) as ContextCursor
        cursor = options.cursor ?? activeCursor
        projectRoot = asOptionalString(metaRow.project_root)

        const effectiveVv = this.resolveEffectiveViewVersionIdSql(cursor)
        cacheKey = makeActiveViewCacheKey(cursor, effectiveVv)

        const cached = this.readActiveViewCache(cacheKey, snapshotRevision, cursor, {
          includeFoldSources: false,
        })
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

        // Load ONLY visible root nodes (placements, slice items, active fold summaries, surviving pinned sources)
        // plus their container descendants. Hidden/folded non-pinned nodes are NEVER loaded or read.
        const rootNodeIds: string[] = []
        for (const entry of compiledView.entries) {
          if (entry.kind === 'fold') {
            rootNodeIds.push(entry.summaryNodeId)
            for (const item of walkFoldPins(entry.state)) {
              rootNodeIds.push(item.kind === 'fold' ? item.state.summaryNodeId : item.source.nodeId)
            }
          } else {
            rootNodeIds.push(entry.nodeId)
          }
        }
        const loadedNodeIds = new Set<string>()
        this.loadNodesWithDescendants(rootNodeIds, nodes, loadedNodeIds)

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
          let parsed: LoadedNodeContent
          try {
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

          const actualHash = hashContent(raw)
          const tracked = trackedByNodeId.get(node.id)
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
            if (compiledView.activeFoldIds.length > 0) {
              compiledView = this.getCompiledActiveView(cursor)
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
  } {
    const ancestorNodeIds = (this.db
      .prepare(
        `WITH RECURSIVE anc(id) AS (
           SELECT ?
           UNION
           SELECT cc.container_id
             FROM container_children cc
             JOIN anc a ON cc.child_id = a.id
         )
         SELECT id FROM anc`,
      )
      .all(nodeId) as SqlRow[]).map((r) => asString(r.id))

    const placeholders = ancestorNodeIds.map(() => '?').join(', ')
    const placementRows = this.db
      .prepare(
        `SELECT id, omitted, label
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
        ...(label !== undefined ? { label } : {}),
      }
    })

    const sliceRows = this.db
      .prepare(
        `SELECT DISTINCT slice_id
           FROM slice_items
          WHERE node_id IN (${placeholders})
          ORDER BY slice_id`,
      )
      .all(...ancestorNodeIds) as SqlRow[]

    return {
      occurrences,
      sliceIds: sliceRows.map((r) => asString(r.slice_id)),
    }
  }

  search(query: string, options: ContextSearchOptions = {}): ContextSearchHit[] {
    this.assertOpen()
    const trimmed = query.trim()
    if (trimmed.length === 0) return []

    const limit = Math.max(1, options.limit ?? 50)
    const scope = options.scope ?? 'all'
    const cursor = options.cursor ?? this.getActiveCursor()
    const { activeNodeIds } = this.collectActiveSubgraph(cursor)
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
      const { occurrences, sliceIds } = this.resolveNodeLocations(nodeId)

      hits.push({
        nodeId,
        kind,
        title,
        ...(bodyFile !== undefined ? { bodyFile } : {}),
        inActiveView: activeNodeIds.has(nodeId),
        occurrences,
        sliceIds,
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
