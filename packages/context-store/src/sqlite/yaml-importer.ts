import { randomUUID } from 'node:crypto'
import { closeSync, existsSync, fsyncSync, linkSync, openSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import YAML from 'yaml'
import { filterValidToolMeta, hashContent, materializeGraph } from '../materialize.ts'
import { ensureGraphSlotIds } from '../slot-ids.ts'
import type {
  ContextCursor,
  ContextWorkspaceGraph,
  LoadedNodeContent,
  MaterializedContext,
  ToolExchangeBody,
  ToolPairBody,
} from '../types.ts'
import { ContextValidationError, validateWorkspaceGraph } from '../validate.ts'
import { SQLITE_DB_FILENAME } from './schema.ts'
import { SqliteContextBackend } from './sqlite-backend.ts'

const GRAPH_FILENAME = 'graph.yaml'

export interface LoadedYamlWorkspace {
  graph: ContextWorkspaceGraph
  bodies: Map<string, LoadedNodeContent>
  yamlHash: string
}

export interface ImportYamlOptions {
  /** Override target SQLite filename (default: context.sqlite). */
  dbFilename?: string
  /** Rebuild context.sqlite even if an already-imported DB matches graph.yaml hash. */
  force?: boolean
  /**
   * Optional test hook invoked right after writing & closing the staging SQLite file,
   * immediately before atomically publishing it via renameSync.
   * Allows tests to deterministically simulate a crash mid-import.
   */
  beforeAtomicPublish?: (stagingDbPath: string) => void
}

export interface ImportYamlResult {
  dbPath: string
  workspaceId: string
  alreadyImported: boolean
  nodeCount: number
  placementCount: number
  sliceCount: number
  yamlHash: string
}

export interface EquivalenceMismatch {
  scope: string
  detail: string
}

export interface WorkspaceEquivalenceReport {
  equivalent: boolean
  workspaceId: string
  checkedCursors: ContextCursor[]
  mismatches: EquivalenceMismatch[]
}

/**
 * Read-only loader for legacy graph.yaml + nodes/* workspace directories.
 * Never modifies graph.yaml or any body file on disk.
 */
export function loadLegacyYamlWorkspace(workspaceDir: string): LoadedYamlWorkspace {
  const absDir = resolve(workspaceDir)
  const graphPath = join(absDir, GRAPH_FILENAME)
  if (!existsSync(graphPath)) {
    throw new ContextValidationError([`Missing ${GRAPH_FILENAME} in "${absDir}"`])
  }

  const rawYaml = readFileSync(graphPath, 'utf8')
  const yamlHash = hashContent(rawYaml)

  let parsed: unknown
  try {
    parsed = YAML.parse(rawYaml)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new ContextValidationError([`Failed to parse ${GRAPH_FILENAME}: ${detail}`])
  }

  const graph = parsed as ContextWorkspaceGraph
  if (graph && typeof graph === 'object' && (typeof graph.revision !== 'number' || !Number.isFinite(graph.revision))) {
    graph.revision = 0
  }

  const bodies = new Map<string, LoadedNodeContent>()
  if (graph && typeof graph === 'object' && graph.nodes && typeof graph.nodes === 'object') {
    for (const [id, node] of Object.entries(graph.nodes)) {
      if (!node || typeof node !== 'object' || !node.bodyFile) continue
      if (node.bodyFile.startsWith('/') || node.bodyFile.includes('..')) continue
      const bodyPath = join(absDir, node.bodyFile)
      if (!existsSync(bodyPath)) {
        throw new ContextValidationError([`Node "${id}" bodyFile "${node.bodyFile}" does not exist on disk`])
      }
      const raw = readFileSync(bodyPath, 'utf8')
      if (node.kind === 'tool-exchange') {
        let exchange: ToolExchangeBody
        try {
          exchange = JSON.parse(raw) as ToolExchangeBody
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error)
          throw new ContextValidationError([`Node "${id}" tool file "${node.bodyFile}" is invalid JSON: ${detail}`])
        }
        bodies.set(id, { toolExchange: exchange })
        if (node.toolMeta) {
          const validMeta = filterValidToolMeta(node, exchange)
          if (validMeta) node.toolMeta = validMeta
          else delete node.toolMeta
        }
      } else if (node.kind === 'tool-pair') {
        let pair: ToolPairBody
        try {
          pair = JSON.parse(raw) as ToolPairBody
        } catch (error) {
          const detail = error instanceof Error ? error.message : String(error)
          throw new ContextValidationError([`Node "${id}" tool file "${node.bodyFile}" is invalid JSON: ${detail}`])
        }
        bodies.set(id, { toolPair: pair })
        if (node.toolMeta) {
          const validMeta = filterValidToolMeta(node, pair)
          if (validMeta) node.toolMeta = validMeta
          else delete node.toolMeta
        }
      } else {
        bodies.set(id, { text: raw })
      }
    }
  }

  validateWorkspaceGraph(graph, (id) => bodies.get(id))
  return { graph, bodies, yamlHash }
}

function cleanupSqliteSidecars(dbPath: string): void {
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

function openExistingWinnerResult(
  absDir: string,
  dbFilename: string,
  targetDbPath: string,
  yamlHash: string,
): ImportYamlResult {
  const existing = SqliteContextBackend.open(absDir, { dbFilename })
  try {
    const existingGraph = existing.loadGraph()
    return {
      dbPath: targetDbPath,
      workspaceId: existingGraph.id,
      alreadyImported: true,
      nodeCount: Object.keys(existingGraph.nodes).length,
      placementCount: Object.keys(existingGraph.placements).length,
      sliceCount: Object.keys(existingGraph.slices).length,
      yamlHash,
    }
  } finally {
    existing.close()
  }
}

/**
 * Import a legacy graph.yaml workspace into Plan A SQLite (`context.sqlite`).
 * - Read-only with respect to `graph.yaml` and existing `nodes/*` files (original backup stays intact).
 * - Online mode (`force !== true`): cross-process single-winner atomic no-clobber publish via POSIX
 *   `linkSync(stagingDbPath, targetDbPath)`. Never deletes target `-wal`/`-shm` sidecars and never
 *   overwrites an existing `context.sqlite` (corrupt or unsupported existing DBs throw instead of being
 *   overwritten; concurrent `EEXIST` losers discard their staging file and open the winner's DB).
 * - Explicit offline rebuild (`force === true`): atomically replaces target DB via staging + `renameSync`.
 */
export function importYamlWorkspaceToSqlite(
  workspaceDir: string,
  options: ImportYamlOptions = {},
): ImportYamlResult {
  const absDir = resolve(workspaceDir)
  const dbFilename = options.dbFilename ?? SQLITE_DB_FILENAME
  const targetDbPath = SqliteContextBackend.getDbPath(absDir, dbFilename)

  // In online (non-force) mode, if targetDbPath already exists, validate/open it and NEVER overwrite.
  // Corrupt or unsupported existing databases explicitly throw rather than being clobbered.
  if (!options.force && existsSync(targetDbPath)) {
    const graphPath = join(absDir, GRAPH_FILENAME)
    const yamlHash = existsSync(graphPath) ? hashContent(readFileSync(graphPath, 'utf8')) : ''
    return openExistingWinnerResult(absDir, dbFilename, targetDbPath, yamlHash)
  }

  const loaded = loadLegacyYamlWorkspace(absDir)
  // Deterministically assign permanent slot IDs in memory before persisting to SQLite
  // (legacy graph.yaml and nodes/* on disk remain 100% untouched).
  ensureGraphSlotIds(loaded.graph)

  // Stage into a temporary DB file in the same directory for same-filesystem atomic publish.
  const stagingFilename = `.${dbFilename}.importing.${process.pid}.${randomUUID().slice(0, 8)}.tmp`
  const stagingDbPath = SqliteContextBackend.getDbPath(absDir, stagingFilename)

  try {
    const importedAt = Date.now()
    const stagingBackend = SqliteContextBackend.create(absDir, loaded.graph, loaded.bodies, {
      dbFilename: stagingFilename,
      importSourceYamlHash: loaded.yamlHash,
      importedAt,
      bindExistingBodyFiles: true,
    })
    // Checkpoint WAL and switch journal mode to DELETE before closing so the single staging
    // file is 100% self-contained with zero sidecar dependencies prior to atomic publication.
    stagingBackend.closeForPublish()

    // Ensure staging DB bytes are durable before atomic publish.
    try {
      const fd = openSync(stagingDbPath, 'r')
      try {
        fsyncSync(fd)
      } finally {
        closeSync(fd)
      }
    } catch {
      // best-effort durability sync
    }

    if (options.beforeAtomicPublish) {
      options.beforeAtomicPublish(stagingDbPath)
    }

    if (options.force) {
      // Explicit offline rebuild: replace target DB and clear stale sidecars atomically.
      for (const suffix of ['-wal', '-shm', '-journal']) {
        const sidecar = `${targetDbPath}${suffix}`
        if (existsSync(sidecar)) {
          rmSync(sidecar, { force: true })
        }
      }
      renameSync(stagingDbPath, targetDbPath)
    } else {
      // Online atomic single-winner publish: POSIX linkSync NEVER overwrites an existing target
      // and NEVER deletes target -wal/-shm sidecars.
      try {
        linkSync(stagingDbPath, targetDbPath)
      } catch (linkError) {
        const code = (linkError as NodeJS.ErrnoException | undefined)?.code
        if (code === 'EEXIST') {
          // Another concurrent connection won the race and published targetDbPath first:
          // discard our staging DB (in finally) and open the winner's published DB.
          return openExistingWinnerResult(absDir, dbFilename, targetDbPath, loaded.yamlHash)
        }
        throw linkError
      }
    }

    try {
      const dirFd = openSync(absDir, 'r')
      try {
        fsyncSync(dirFd)
      } finally {
        closeSync(dirFd)
      }
    } catch {
      // best-effort directory fsync
    }

    return {
      dbPath: targetDbPath,
      workspaceId: loaded.graph.id,
      alreadyImported: false,
      nodeCount: Object.keys(loaded.graph.nodes).length,
      placementCount: Object.keys(loaded.graph.placements).length,
      sliceCount: Object.keys(loaded.graph.slices).length,
      yamlHash: loaded.yamlHash,
    }
  } finally {
    cleanupSqliteSidecars(stagingDbPath)
  }
}

/**
 * Discover all identifiable cursors (activeCursor, all branch leaf tips, and all slices)
 * so equivalence verification covers every branch and slice in the workspace.
 */
export function collectIdentifiableCursors(graph: ContextWorkspaceGraph): ContextCursor[] {
  const cursors: ContextCursor[] = []
  const seen = new Set<string>()
  const addCursor = (cursor: ContextCursor): void => {
    const key = JSON.stringify(cursor)
    if (seen.has(key)) return
    seen.add(key)
    cursors.push(cursor)
  }

  addCursor(graph.activeCursor)

  // Every placement that has no non-omitted child is a branch tip.
  const hasNonOmittedChild = new Set<string>()
  for (const p of Object.values(graph.placements)) {
    if (p.parentId !== null && !p.omitted) {
      hasNonOmittedChild.add(p.parentId)
    }
  }
  const placementIds = Object.keys(graph.placements).sort()
  for (const pid of placementIds) {
    const p = graph.placements[pid]!
    if (!p.omitted && !hasNonOmittedChild.has(pid)) {
      addCursor({ kind: 'placement', placementId: pid })
    }
  }

  const sliceIds = Object.keys(graph.slices).sort()
  for (const sid of sliceIds) {
    addCursor({ kind: 'slice', sliceId: sid })
  }

  return cursors
}

function stableJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableJson(v)).join(',')}]`
  }
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  const entries: string[] = []
  for (const k of keys) {
    if (obj[k] === undefined) continue
    entries.push(`${JSON.stringify(k)}:${stableJson(obj[k])}`)
  }
  return `{${entries.join(',')}}`
}

function compareMaterialized(
  scope: string,
  yamlMat: MaterializedContext,
  sqliteMat: MaterializedContext,
  mismatches: EquivalenceMismatch[],
): void {
  if (stableJson(yamlMat.cursor) !== stableJson(sqliteMat.cursor)) {
    mismatches.push({ scope, detail: 'cursor mismatch' })
  }
  if (yamlMat.totalEstimatedTokens !== sqliteMat.totalEstimatedTokens) {
    mismatches.push({
      scope,
      detail: `totalEstimatedTokens mismatch: yaml=${yamlMat.totalEstimatedTokens} sqlite=${sqliteMat.totalEstimatedTokens}`,
    })
  }
  if (stableJson(yamlMat.prefixHashes) !== stableJson(sqliteMat.prefixHashes)) {
    mismatches.push({
      scope,
      detail: `prefixHashes mismatch (yaml=${yamlMat.prefixHashes.length}, sqlite=${sqliteMat.prefixHashes.length})`,
    })
  }
  if (stableJson(yamlMat.messages) !== stableJson(sqliteMat.messages)) {
    mismatches.push({
      scope,
      detail: `canonical messages mismatch (yaml=${yamlMat.messages.length}, sqlite=${sqliteMat.messages.length})`,
    })
  }
  if (stableJson(yamlMat.items) !== stableJson(sqliteMat.items)) {
    mismatches.push({
      scope,
      detail: `materialized items mismatch (yaml=${yamlMat.items.length}, sqlite=${sqliteMat.items.length})`,
    })
  }
}

/**
 * Verify complete data & materialization equivalence between a legacy graph.yaml workspace
 * and its imported Plan A SQLite backend across all identifiable branch tips and slices.
 */
export function verifyWorkspaceEquivalence(
  workspaceDir: string,
  sqliteBackend: SqliteContextBackend,
  options: { allowExternalFileRefs?: boolean } = {},
): WorkspaceEquivalenceReport {
  const absDir = resolve(workspaceDir)
  const legacy = loadLegacyYamlWorkspace(absDir)
  const normalizedLegacyGraph = structuredClone(legacy.graph)
  ensureGraphSlotIds(normalizedLegacyGraph)
  const sqliteGraph = sqliteBackend.loadGraph()
  const mismatches: EquivalenceMismatch[] = []

  if (stableJson(normalizedLegacyGraph) !== stableJson(sqliteGraph)) {
    // Narrow down which section differed for clear diagnostics
    if (normalizedLegacyGraph.id !== sqliteGraph.id) {
      mismatches.push({ scope: 'graph.id', detail: `${normalizedLegacyGraph.id} !== ${sqliteGraph.id}` })
    }
    if (normalizedLegacyGraph.title !== sqliteGraph.title) {
      mismatches.push({ scope: 'graph.title', detail: `${normalizedLegacyGraph.title} !== ${sqliteGraph.title}` })
    }
    if (normalizedLegacyGraph.revision !== sqliteGraph.revision) {
      mismatches.push({
        scope: 'graph.revision',
        detail: `${normalizedLegacyGraph.revision} !== ${sqliteGraph.revision}`,
      })
    }
    if (normalizedLegacyGraph.nextSlotSeq !== sqliteGraph.nextSlotSeq) {
      mismatches.push({
        scope: 'graph.nextSlotSeq',
        detail: `${String(normalizedLegacyGraph.nextSlotSeq)} !== ${String(sqliteGraph.nextSlotSeq)}`,
      })
    }
    if (stableJson(normalizedLegacyGraph.activeCursor) !== stableJson(sqliteGraph.activeCursor)) {
      mismatches.push({ scope: 'graph.activeCursor', detail: 'activeCursor differs' })
    }
    if (stableJson(normalizedLegacyGraph.nodes) !== stableJson(sqliteGraph.nodes)) {
      const legacyIds = new Set(Object.keys(normalizedLegacyGraph.nodes))
      const sqliteIds = new Set(Object.keys(sqliteGraph.nodes))
      for (const id of legacyIds) {
        if (!sqliteIds.has(id)) {
          mismatches.push({ scope: `node:${id}`, detail: 'missing in SQLite' })
        } else if (stableJson(normalizedLegacyGraph.nodes[id]) !== stableJson(sqliteGraph.nodes[id])) {
          mismatches.push({ scope: `node:${id}`, detail: 'node metadata differs' })
        }
      }
      for (const id of sqliteIds) {
        if (!legacyIds.has(id)) {
          mismatches.push({ scope: `node:${id}`, detail: 'extra node in SQLite' })
        }
      }
    }
    if (stableJson(normalizedLegacyGraph.placements) !== stableJson(sqliteGraph.placements)) {
      mismatches.push({ scope: 'graph.placements', detail: 'placements differ' })
    }
    if (stableJson(normalizedLegacyGraph.slices) !== stableJson(sqliteGraph.slices)) {
      mismatches.push({ scope: 'graph.slices', detail: 'slices differ' })
    }
    if (mismatches.length === 0) {
      mismatches.push({ scope: 'graph', detail: 'top-level metadata differs (projectRoot or lineage)' })
    }
  }

  const checkedCursors = collectIdentifiableCursors(legacy.graph)
  for (const cursor of checkedCursors) {
    const scope =
      cursor.kind === 'placement'
        ? `materialize:placement:${cursor.placementId}`
        : cursor.kind === 'slice'
          ? `materialize:slice:${cursor.sliceId}`
          : 'materialize:empty'

    const yamlMat = materializeGraph(legacy.graph, {
      cursor,
      readNodeBody: (id) => legacy.bodies.get(id),
      workspaceRoot: absDir,
      ...(options.allowExternalFileRefs !== undefined ? { allowExternalFileRefs: options.allowExternalFileRefs } : {}),
    })
    const sqliteMat = sqliteBackend.materialize({
      cursor,
      syncActiveFiles: false,
      ...(options.allowExternalFileRefs !== undefined ? { allowExternalFileRefs: options.allowExternalFileRefs } : {}),
    })
    compareMaterialized(scope, yamlMat, sqliteMat, mismatches)
  }

  return {
    equivalent: mismatches.length === 0,
    workspaceId: legacy.graph.id,
    checkedCursors,
    mismatches,
  }
}
