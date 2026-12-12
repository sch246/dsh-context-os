import type { DatabaseSync } from 'node:sqlite'
import { parseSlotSeq } from '../slot-ids.ts'

export const SQLITE_DB_FILENAME = 'context.sqlite'
export const SQLITE_SCHEMA_VERSION = 4

/**
 * Cap WAL growth after checkpoints so long-lived workspace databases stay compact
 * while remaining well above any single workspace commit burst.
 */
export const WAL_JOURNAL_SIZE_LIMIT_BYTES = 8 * 1024 * 1024

export function getSqlitePragmas(walJournalSizeLimitBytes = WAL_JOURNAL_SIZE_LIMIT_BYTES): readonly string[] {
  return [
    'PRAGMA journal_mode = WAL',
    'PRAGMA synchronous = NORMAL',
    'PRAGMA busy_timeout = 5000',
    'PRAGMA foreign_keys = ON',
    `PRAGMA journal_size_limit = ${walJournalSizeLimitBytes}`,
    'PRAGMA auto_vacuum = INCREMENTAL',
  ]
}

export const SQLITE_SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS workspace_meta (
  singleton               INTEGER PRIMARY KEY CHECK (singleton = 1),
  schema_version          INTEGER NOT NULL,
  graph_version           INTEGER NOT NULL,
  workspace_id            TEXT NOT NULL,
  title                   TEXT NOT NULL,
  revision                INTEGER NOT NULL DEFAULT 0,
  next_slot_seq           INTEGER NOT NULL DEFAULT 1,
  project_root            TEXT,
  lineage_json            TEXT,
  active_cursor_json      TEXT NOT NULL,
  import_status           TEXT NOT NULL DEFAULT 'ready',
  import_source_yaml_hash TEXT,
  imported_at             INTEGER,
  updated_at              INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS nodes (
  id                        TEXT PRIMARY KEY,
  kind                      TEXT NOT NULL,
  title                     TEXT NOT NULL,
  body_file                 TEXT,
  inline_text               TEXT,
  reasoning                 TEXT,
  replay_state_json         TEXT,
  replay_state_content_hash TEXT,
  pinned                    INTEGER,
  file_ref_json             TEXT,
  managed                   TEXT,
  model_json                TEXT,
  origin_json               TEXT,
  content_blocks_json       TEXT,
  tool_meta_json            TEXT,
  message_source_json       TEXT,
  message_role              TEXT,
  trigger_flag              INTEGER,
  auto_group_json           TEXT,
  compression_json          TEXT,
  step_id                   TEXT,
  has_children_array        INTEGER NOT NULL DEFAULT 0,
  has_sources_array         INTEGER NOT NULL DEFAULT 0,
  created_at                INTEGER NOT NULL,
  updated_at                INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_nodes_kind ON nodes(kind);
CREATE INDEX IF NOT EXISTS idx_nodes_body_file ON nodes(body_file) WHERE body_file IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_nodes_pinned ON nodes(pinned) WHERE pinned = 1;
CREATE INDEX IF NOT EXISTS idx_nodes_step_id ON nodes(step_id) WHERE step_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS container_children (
  container_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  position     INTEGER NOT NULL,
  child_id     TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  slot_id      TEXT,
  PRIMARY KEY (container_id, position)
);

CREATE INDEX IF NOT EXISTS idx_container_children_child ON container_children(child_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_container_children_slot_id ON container_children(slot_id) WHERE slot_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS node_sources (
  node_id   TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  position  INTEGER NOT NULL,
  source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  PRIMARY KEY (node_id, position)
);

CREATE INDEX IF NOT EXISTS idx_node_sources_source ON node_sources(source_id);

CREATE TABLE IF NOT EXISTS placements (
  id             TEXT PRIMARY KEY,
  node_id        TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  parent_id      TEXT REFERENCES placements(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  slot_id        TEXT,
  omitted        INTEGER,
  label          TEXT,
  has_folded_ids INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_placements_parent ON placements(parent_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_placements_node ON placements(node_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_placements_slot_id ON placements(slot_id) WHERE slot_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS placement_folded_ids (
  placement_id        TEXT NOT NULL REFERENCES placements(id) ON DELETE CASCADE,
  position            INTEGER NOT NULL,
  folded_placement_id TEXT NOT NULL,
  PRIMARY KEY (placement_id, position)
);

CREATE INDEX IF NOT EXISTS idx_placement_folded_target ON placement_folded_ids(folded_placement_id);

CREATE TABLE IF NOT EXISTS slices (
  id         TEXT PRIMARY KEY,
  title      TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS slice_items (
  slice_id TEXT NOT NULL REFERENCES slices(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  node_id  TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  slot_id  TEXT,
  PRIMARY KEY (slice_id, position)
);

CREATE INDEX IF NOT EXISTS idx_slice_items_node ON slice_items(node_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_slice_items_slot_id ON slice_items(slot_id) WHERE slot_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS node_body_files (
  node_id      TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
  rel_path     TEXT NOT NULL,
  kind         TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  byte_size    INTEGER NOT NULL,
  mtime_ms     REAL NOT NULL,
  updated_at   INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_node_body_files_path ON node_body_files(rel_path);

CREATE VIRTUAL TABLE IF NOT EXISTS node_fts USING fts5(
  node_id UNINDEXED,
  title,
  body_text,
  tokenize = 'trigram'
);
`

export const SQLITE_SCHEMA_V3_DDL = `
CREATE TABLE IF NOT EXISTS folds (
  id                         TEXT PRIMARY KEY,
  summary_node_id            TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
  slot_id                    TEXT,
  commit_tip_placement_id    TEXT NOT NULL,
  anchor_before_placement_id TEXT,
  anchor_after_placement_id  TEXT,
  sources_json               TEXT NOT NULL,
  child_fold_ids_json        TEXT,
  created_at                 INTEGER NOT NULL,
  updated_at                 INTEGER NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_folds_slot_id ON folds(slot_id) WHERE slot_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_folds_summary_node ON folds(summary_node_id);

CREATE TABLE IF NOT EXISTS fold_sources (
  fold_id             TEXT NOT NULL REFERENCES folds(id) ON DELETE CASCADE,
  position            INTEGER NOT NULL,
  source_placement_id TEXT NOT NULL,
  source_node_id      TEXT NOT NULL,
  PRIMARY KEY (fold_id, position)
);

CREATE INDEX IF NOT EXISTS idx_fold_sources_placement ON fold_sources(source_placement_id);
CREATE INDEX IF NOT EXISTS idx_fold_sources_node ON fold_sources(source_node_id);

CREATE TABLE IF NOT EXISTS view_commits (
  id                      TEXT PRIMARY KEY,
  parent_id               TEXT,
  commit_tip_placement_id TEXT NOT NULL,
  kind                    TEXT NOT NULL,
  fold_id                 TEXT NOT NULL REFERENCES folds(id) ON DELETE CASCADE,
  created_at              INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_view_commits_fold ON view_commits(fold_id);

CREATE TABLE IF NOT EXISTS branch_heads (
  tip_placement_id TEXT PRIMARY KEY,
  view_version_id  TEXT,
  updated_at       INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS active_view_meta (
  cache_key          TEXT PRIMARY KEY,
  workspace_revision INTEGER NOT NULL,
  cursor_kind        TEXT NOT NULL,
  tip_placement_id   TEXT,
  view_version_id    TEXT,
  slice_id           TEXT,
  visible_count      INTEGER NOT NULL,
  total_chain_length INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS active_view_cache (
  cache_key       TEXT NOT NULL,
  position        INTEGER NOT NULL,
  entry_kind      TEXT NOT NULL,
  placement_id    TEXT,
  fold_id         TEXT,
  node_id         TEXT NOT NULL,
  slot_id         TEXT,
  fold_state_json TEXT,
  PRIMARY KEY (cache_key, position)
);
`

export function applySqlitePragmas(db: DatabaseSync, walJournalSizeLimitBytes = WAL_JOURNAL_SIZE_LIMIT_BYTES): void {
  for (const pragma of getSqlitePragmas(walJournalSizeLimitBytes)) {
    db.exec(pragma)
  }
}

export function initializeSqliteSchema(db: DatabaseSync): void {
  applySqlitePragmas(db)
  db.exec(SQLITE_SCHEMA_DDL)
  db.exec(SQLITE_SCHEMA_V3_DDL)
}

function tableHasColumn(db: DatabaseSync, tableName: string, columnName: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${tableName})`).all() as Array<Record<string, unknown>>
  return rows.some((r) => r.name === columnName)
}

/**
 * Idempotently migrate a v1 SQLite workspace database to v2 inside a single
 * BEGIN IMMEDIATE transaction:
 * 1. Add missing v2 columns (`next_slot_seq`, `step_id`, `slot_id` on placements/container_children/slice_items)
 * 2. Create v2 indexes (including unique partial indexes for `slot_id`)
 * 3. Deterministically backfill permanent `c1, c2, ...` slot IDs for all existing slots
 * 4. Advance `next_slot_seq` and bump `schema_version = 2`
 */
export function migrateSqliteSchemaV1ToV2(db: DatabaseSync): void {
  const now = Date.now()
  db.exec('BEGIN IMMEDIATE')
  try {
    const metaRow = db
      .prepare('SELECT schema_version FROM workspace_meta WHERE singleton = 1')
      .get() as Record<string, unknown> | undefined
    const currentVersion = Number(metaRow?.schema_version ?? 0)
    if (currentVersion >= 2) {
      db.exec('COMMIT')
      return
    }

    if (!tableHasColumn(db, 'workspace_meta', 'next_slot_seq')) {
      db.exec('ALTER TABLE workspace_meta ADD COLUMN next_slot_seq INTEGER NOT NULL DEFAULT 1')
    }
    if (!tableHasColumn(db, 'nodes', 'step_id')) {
      db.exec('ALTER TABLE nodes ADD COLUMN step_id TEXT')
    }
    if (!tableHasColumn(db, 'placements', 'slot_id')) {
      db.exec('ALTER TABLE placements ADD COLUMN slot_id TEXT')
    }
    if (!tableHasColumn(db, 'container_children', 'slot_id')) {
      db.exec('ALTER TABLE container_children ADD COLUMN slot_id TEXT')
    }
    if (!tableHasColumn(db, 'slice_items', 'slot_id')) {
      db.exec('ALTER TABLE slice_items ADD COLUMN slot_id TEXT')
    }

    db.exec('CREATE INDEX IF NOT EXISTS idx_nodes_step_id ON nodes(step_id) WHERE step_id IS NOT NULL')
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_placements_slot_id ON placements(slot_id) WHERE slot_id IS NOT NULL')
    db.exec(
      'CREATE UNIQUE INDEX IF NOT EXISTS idx_container_children_slot_id ON container_children(slot_id) WHERE slot_id IS NOT NULL',
    )
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_slice_items_slot_id ON slice_items(slot_id) WHERE slot_id IS NOT NULL')

    // Collect any pre-existing slot IDs and compute starting sequence.
    const used = new Set<string>()
    const existingMeta = db
      .prepare('SELECT next_slot_seq FROM workspace_meta WHERE singleton = 1')
      .get() as Record<string, unknown> | undefined
    let seq = Math.max(1, Number(existingMeta?.next_slot_seq ?? 1))

    const recordExisting = (val: unknown): void => {
      if (typeof val !== 'string' || val.length === 0) return
      used.add(val)
      const parsed = parseSlotSeq(val)
      if (parsed !== undefined && parsed >= seq) {
        seq = parsed + 1
      }
    }

    for (const r of db.prepare('SELECT slot_id FROM placements WHERE slot_id IS NOT NULL').all() as Array<Record<string, unknown>>) {
      recordExisting(r.slot_id)
    }
    for (const r of db.prepare('SELECT slot_id FROM container_children WHERE slot_id IS NOT NULL').all() as Array<Record<string, unknown>>) {
      recordExisting(r.slot_id)
    }
    for (const r of db.prepare('SELECT slot_id FROM slice_items WHERE slot_id IS NOT NULL').all() as Array<Record<string, unknown>>) {
      recordExisting(r.slot_id)
    }

    const allocate = (): string => {
      if (!Number.isSafeInteger(seq) || seq < 1 || seq >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError(`Slot ID sequence overflow during v1->v2 migration (seq=${String(seq)})`)
      }
      let candidate = `c${seq}`
      while (used.has(candidate)) {
        if (seq + 1 >= Number.MAX_SAFE_INTEGER) {
          throw new RangeError('Slot ID sequence overflow during v1->v2 migration')
        }
        seq += 1
        candidate = `c${seq}`
      }
      if (seq + 1 >= Number.MAX_SAFE_INTEGER) {
        throw new RangeError('Slot ID sequence overflow during v1->v2 migration')
      }
      used.add(candidate)
      seq += 1
      return candidate
    }

    // 1. Backfill placements deterministically: (created_at, id)
    const missingPlacements = (
      db.prepare('SELECT id, created_at FROM placements WHERE slot_id IS NULL').all() as Array<Record<string, unknown>>
    )
      .map((r) => ({ id: String(r.id), createdAt: Number(r.created_at) }))
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
    const updatePlacementStmt = db.prepare('UPDATE placements SET slot_id = ? WHERE id = ?')
    for (const p of missingPlacements) {
      updatePlacementStmt.run(allocate(), p.id)
    }

    // 2. Backfill container_children deterministically: (container_id, position)
    const missingChildren = (
      db
        .prepare('SELECT container_id, position FROM container_children WHERE slot_id IS NULL')
        .all() as Array<Record<string, unknown>>
    )
      .map((r) => ({ containerId: String(r.container_id), position: Number(r.position) }))
      .sort((a, b) => a.containerId.localeCompare(b.containerId) || a.position - b.position)
    const updateChildStmt = db.prepare(
      'UPDATE container_children SET slot_id = ? WHERE container_id = ? AND position = ?',
    )
    for (const c of missingChildren) {
      updateChildStmt.run(allocate(), c.containerId, c.position)
    }

    // 3. Backfill slice_items deterministically: (slice_id, position)
    const missingSliceItems = (
      db
        .prepare('SELECT slice_id, position FROM slice_items WHERE slot_id IS NULL')
        .all() as Array<Record<string, unknown>>
    )
      .map((r) => ({ sliceId: String(r.slice_id), position: Number(r.position) }))
      .sort((a, b) => a.sliceId.localeCompare(b.sliceId) || a.position - b.position)
    const updateSliceItemStmt = db.prepare(
      'UPDATE slice_items SET slot_id = ? WHERE slice_id = ? AND position = ?',
    )
    for (const s of missingSliceItems) {
      updateSliceItemStmt.run(allocate(), s.sliceId, s.position)
    }

    db.prepare(
      'UPDATE workspace_meta SET next_slot_seq = ?, schema_version = ?, updated_at = ? WHERE singleton = 1',
    ).run(seq, 2, now)

    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback error
    }
    throw error
  }
}

/**
 * Idempotently migrate a v2 SQLite workspace database to v3 inside a single
 * BEGIN IMMEDIATE transaction:
 * 1. Create v3 tables (`folds`, `fold_sources`, `view_commits`, `branch_heads`,
 *    `active_view_meta`, `active_view_cache`) and their indexes
 * 2. Bump `schema_version = 3`
 */
export function migrateSqliteSchemaV2ToV3(db: DatabaseSync): void {
  const now = Date.now()
  db.exec('BEGIN IMMEDIATE')
  try {
    const metaRow = db
      .prepare('SELECT schema_version FROM workspace_meta WHERE singleton = 1')
      .get() as Record<string, unknown> | undefined
    const currentVersion = Number(metaRow?.schema_version ?? 0)
    if (currentVersion >= 3) {
      db.exec('COMMIT')
      return
    }

    db.exec(SQLITE_SCHEMA_V3_DDL)
    db.prepare(
      'UPDATE workspace_meta SET schema_version = ?, updated_at = ? WHERE singleton = 1',
    ).run(3, now)

    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback error
    }
    throw error
  }
}

/** Add compression metadata without rewriting existing nodes or view history. */
export function migrateSqliteSchemaV3ToV4(db: DatabaseSync): void {
  db.exec('BEGIN IMMEDIATE')
  try {
    const meta = db.prepare('SELECT schema_version FROM workspace_meta WHERE singleton = 1').get()
    if (Number(meta?.schema_version) < 4) {
      if (!tableHasColumn(db, 'nodes', 'compression_json')) {
        db.exec('ALTER TABLE nodes ADD COLUMN compression_json TEXT')
      }
      db.prepare('UPDATE workspace_meta SET schema_version = ?, updated_at = ? WHERE singleton = 1')
        .run(4, Date.now())
    }
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // ignore rollback error
    }
    throw error
  }
}
