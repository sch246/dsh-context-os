import type { CompiledActiveView, FoldPeekResult } from '../active-view.ts'
import type {
  BranchHeadState,
  ContextCursor,
  ContextNodeKind,
  ContextNodeMeta,
  ContextWorkspaceGraph,
  LoadedNodeContent,
  MaterializedContext,
  Placement,
  RemoveRangePlan,
  SiblingBranchInfo,
} from '../types.ts'

export interface BodyFileRecord {
  nodeId: string
  relPath: string
  kind: ContextNodeKind
  contentHash: string
  byteSize: number
  mtimeMs: number
  updatedAt: number
}

export interface NodeReferenceSummary {
  nodeId: string
  placementIds: string[]
  parentContainerIds: string[]
  sliceIds: string[]
  foldIds: string[]
  totalRefs: number
}

export interface ContextSearchOptions {
  /** Restrict search to nodes reachable from active cursor ('active') or search entire workspace ('all', default). */
  scope?: 'all' | 'active'
  /** Optional node kind filter. */
  kinds?: readonly ContextNodeKind[]
  /** Maximum results to return (default 50). */
  limit?: number
  /** Override cursor when evaluating active view membership / 'active' scope. */
  cursor?: ContextCursor
}

export interface ContextSearchOccurrence {
  placementId: string
  omitted: boolean
  label?: string
}

export interface ContextSearchHit {
  nodeId: string
  kind: ContextNodeKind
  title: string
  bodyFile?: string
  /** Whether this node currently appears in the active view (non-omitted placement chain or active slice). */
  inActiveView: boolean
  /** Placements referencing this node (direct or via ancestor container). */
  occurrences: ContextSearchOccurrence[]
  /** Slices referencing this node (direct or via ancestor container). */
  sliceIds: string[]
  /** Contextual text snippet around the match. */
  snippet: string
  /** Whether the match came from FTS5 trigram index or scoped substring fallback. */
  matchMode: 'fts5-trigram' | 'substring'
}

export interface SkippedCorruptBody {
  nodeId: string
  relPath: string
  error: string
}

export interface ExternalSyncResult {
  /** Node IDs whose external body file changed and was absorbed into SQLite metadata/FTS. */
  changedNodeIds: string[]
  /** Node IDs checked without detecting any byte-level change. */
  unchangedNodeIds: string[]
  /** Workspace revision after sync (topology revision is not bumped by index-only sync). */
  revision: number
  /** Corrupt/missing body files skipped when `skipCorrupt: true` was requested. */
  skippedCorrupt?: SkippedCorruptBody[]
}

export interface ReconcileBodyFilesOptions {
  /** When true, skip corrupt or missing body files instead of throwing and report them in `skippedCorrupt`. */
  skipCorrupt?: boolean
  /** Optional callback invoked when a corrupt/missing body file is skipped. */
  onCorruptBody?: (entry: SkippedCorruptBody) => void
}

export interface MaterializeBackendOptions {
  cursor?: ContextCursor
  managedOverrides?: {
    system?: string
    runtimeContext?: string
  }
  allowExternalFileRefs?: boolean
  maxLiveFileBytes?: number
  /**
   * Check active body files for external disk modifications before materializing.
   * Defaults to true so direct Agent `edit` calls on active files are immediately observed
   * without touching hidden/omitted node files.
   */
  syncActiveFiles?: boolean
  /** Optional instrumentation hook invoked whenever a node body file is read from disk. */
  onBodyFileRead?: (nodeId: string, relPath: string) => void
  /** Optional notification invoked when active body files had external disk edits absorbed. */
  onExternalBodyAbsorbed?: (nodeIds: string[]) => void
  /** Optional diagnostic hook reporting whether persistent active_view_cache was hit and how many cache rows were read. */
  onActiveViewCacheRead?: (info: { hit: boolean; cacheKey: string; rowCount: number }) => void
}

export class SqliteConflictError extends Error {
  readonly expectedRevision: number
  readonly actualRevision: number

  constructor(expectedRevision: number, actualRevision: number, message?: string) {
    super(message ?? `Revision conflict: expected ${expectedRevision}, actual ${actualRevision}`)
    this.name = 'SqliteConflictError'
    this.expectedRevision = expectedRevision
    this.actualRevision = actualRevision
  }
}

export interface CommitGraphOptions {
  /**
   * Optional optimistic concurrency guard (CAS) checked inside SQLite's BEGIN IMMEDIATE transaction.
   * When omitted on an update (`prevGraph !== null`), defaults to `prevGraph.revision`.
   * Rejects with SqliteConflictError if the database revision has advanced concurrently.
   */
  expectedRevision?: number
  /**
   * When true, omit unreferenced obsolete body files cleanup (e.g. when caller manages
   * an in-memory undo stack referencing older versioned body files).
   * Defaults to true when not specified for crash/reader-snapshot safety unless caller
   * explicitly passes `false` or invokes `pruneUnreferencedBodyFiles()`.
   */
  keepObsoleteBodyFiles?: boolean
  /**
   * When true (used by read-only YAML importer), bind existing body files on disk verbatim
   * without rewriting, reformatting, or version-forking any file in `nodes/`.
   */
  bindExistingBodyFiles?: boolean
  /**
   * Optional allowlist of relative body paths that must not be unlinked during post-commit cleanup.
   */
  preserveRelPaths?: ReadonlySet<string>
  /**
   * Optional node IDs whose existing disk bodies were not loaded into `nextBodies` and must be preserved untouched.
   */
  untouchedBodyNodeIds?: ReadonlySet<string>
  /**
   * Optional test barrier invoked after pre-writing new body files and immediately before `BEGIN IMMEDIATE`.
   */
  beforeCommitTx?: (createdFiles: readonly string[]) => void
}

/**
 * Storage abstraction decoupling ContextOS topology & indexing from the underlying
 * persistence engine (legacy graph.yaml vs Plan A SQLite + file bodies).
 */
export interface ContextStorageBackend {
  readonly dir: string
  readonly kind: 'sqlite' | 'yaml'

  /** Close any open database handles cleanly. */
  close(): void

  /** Lightweight read of workspace ID without loading bodies or full graph. */
  readWorkspaceId(): string | undefined

  /** Current persisted graph revision. */
  getRevision(): number

  /** Current persisted active cursor without loading full graph. */
  getActiveCursor(): ContextCursor

  /** Load a single branch head's view version state without loading full graph. */
  getBranchHead(tipPlacementId: string): BranchHeadState | undefined

  /** Compile or fetch the active view for `cursor` (defaults to activeCursor) via persistent cache without loadGraph(). */
  getCompiledActiveView(cursor?: ContextCursor): CompiledActiveView

  /** Plan a range removal directly against SQLite topology & fold_sources indexes without loadGraph(). */
  planRemoveRange(
    placementIds: readonly string[],
    options?: { respectPinned?: boolean },
  ): RemoveRangePlan

  /** Inspect a fold block and its ordered source snapshots (paginated) without loadGraph(). */
  peekFold(foldId: string, options?: { offset?: number; limit?: number }): FoldPeekResult

  /** Reconstruct full ContextWorkspaceGraph snapshot (for compatibility, export, and equivalence verification). */
  loadGraph(): ContextWorkspaceGraph

  /** Load a single node's metadata without reading the entire graph. */
  getNodeMeta(nodeId: string): ContextNodeMeta | undefined

  /** Read a single node's body content on demand (synchronizing external edits if requested). */
  readNodeBody(nodeId: string, options?: { syncExternal?: boolean; onBodyFileRead?: (nodeId: string, relPath: string) => void }): LoadedNodeContent | undefined

  /** Resolve absolute path to a node's authoritative body file on disk, if any. */
  getNodeFilePath(nodeId: string): string | undefined

  /** Persist a full graph + bodies transition atomically under Plan A (write files -> SQLite tx -> GC). */
  commitGraph(
    prevGraph: ContextWorkspaceGraph | null,
    nextGraph: ContextWorkspaceGraph,
    nextBodies: ReadonlyMap<string, LoadedNodeContent>,
    options?: CommitGraphOptions,
  ): void

  /** Fast-path atomic CAS update for pure `cursor.set` transitions without rewriting graph tables or body files. */
  commitCursorOnly?(
    expectedRevision: number,
    nextRevision: number,
    activeCursor: ContextCursor,
    beforeCommitTx?: () => void,
  ): void

  /** Resolve ordered ancestor chain from root down to `placementId` via SQLite topology index. */
  resolvePlacementChain(placementId: string): Placement[]

  /** List sibling placements sharing the same parentId, ordered deterministically. */
  listSiblings(placementId: string): SiblingBranchInfo

  /** Follow the latest non-omitted descendant chain from `placementId`. */
  findBranchTip(placementId: string): string

  /** Count and list direct references to `nodeId` across placements, containers, and slices. */
  getNodeReferences(nodeId: string): NodeReferenceSummary

  /**
   * Materialize the active (or specified) cursor by reading ONLY active visible leaf bodies.
   * Hidden/omitted placements and non-active branches perform zero body file reads.
   */
  materialize(options?: MaterializeBackendOptions): MaterializedContext

  /**
   * Absorb an external file edit (including editor atomic rename) for one specific node or relative path.
   * Throws ContextValidationError without mutating SQLite if the edited file is invalid (e.g. broken tool JSON).
   */
  syncBodyFile(nodeIdOrRelPath: string): ExternalSyncResult

  /**
   * Cold reconciliation across all tracked body files on disk (for startup recovery or full-history FTS refresh).
   */
  reconcileAllBodyFiles(options?: ReconcileBodyFilesOptions): ExternalSyncResult

  /** Search nodes using FTS5 trigram (len >= 3) or scoped exact substring fallback (len < 3). */
  search(query: string, options?: ContextSearchOptions): ContextSearchHit[]

  /** Export the current SQLite topology + metadata back into a single graph.yaml string. */
  exportYaml(): string

  /**
   * Reclaim ONLY explicitly supplied retired internal body file paths, excluding live SQLite
   * references, caller `preserveRelPaths`, and any `graph.yaml` backup references.
   * Never scans the `nodes/` directory, so concurrent in-flight writes and user sidecar files are untouched.
   */
  reclaimObsoleteBodyFiles(
    candidateRelPaths: Iterable<string>,
    options?: { preserveRelPaths?: ReadonlySet<string> },
  ): string[]

  /**
   * Explicit offline garbage collection of unreferenced internal body files under `nodes/`,
   * excluding live SQLite references, `preserveRelPaths`, and any `graph.yaml` backup references.
   */
  gcUnreferencedFiles(options?: { preserveRelPaths?: ReadonlySet<string> }): string[]

  /**
   * Backward-compatible alias for explicit offline `gcUnreferencedFiles()`.
   */
  pruneUnreferencedBodyFiles(options?: { preserveRelPaths?: ReadonlySet<string> }): string[]
}
