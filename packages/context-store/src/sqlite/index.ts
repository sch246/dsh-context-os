export {
  applySqlitePragmas,
  getSqlitePragmas,
  initializeSqliteSchema,
  migrateSqliteSchemaV1ToV2,
  migrateSqliteSchemaV2ToV3,
  migrateSqliteSchemaV3ToV4,
  SQLITE_DB_FILENAME,
  SQLITE_SCHEMA_DDL,
  SQLITE_SCHEMA_V3_DDL,
  SQLITE_SCHEMA_VERSION,
  WAL_JOURNAL_SIZE_LIMIT_BYTES,
} from './schema.ts'
export {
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
export { extractFtsBodyText, SqliteContextBackend, type SqliteBackendOptions } from './sqlite-backend.ts'
export {
  collectIdentifiableCursors,
  importYamlWorkspaceToSqlite,
  loadLegacyYamlWorkspace,
  verifyWorkspaceEquivalence,
  type EquivalenceMismatch,
  type ImportYamlOptions,
  type ImportYamlResult,
  type LoadedYamlWorkspace,
  type WorkspaceEquivalenceReport,
} from './yaml-importer.ts'
