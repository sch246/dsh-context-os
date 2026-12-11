import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import type { RunTraceRecord } from './types.ts'

const TRACES_DIR = 'traces'
const META_DIR = '.meta'
const META_FILE = 'latest.meta'
const LOCK_FILE = 'write.lock'
const META_VERSION = 1 as const
const MAX_REBUILD_ATTEMPTS = 3
const LOCK_TIMEOUT_MS = 10_000
const STALE_LOCK_MS = 30_000
const STALE_PID_GRACE_MS = 100
const SLEEP_BUFFER = new Int32Array(new SharedArrayBuffer(4))

interface DirSignature {
  dev: string
  ino: string
  mtimeNs: string
  ctimeNs: string
}

interface FileSignature {
  dev: string
  ino: string
  size: string
  mtimeNs: string
  ctimeNs: string
}

interface TraceMetaFile {
  version: typeof META_VERSION
  generation: number
  dir: DirSignature
  count: number
  latestFile: string | null
  latestRunId: string | null
  latestFileSig: FileSignature | null
  prefixHashes: string[]
}

interface CachedMetaState {
  meta: TraceMetaFile
  metaFileSig: FileSignature | undefined
  latestRecord: RunTraceRecord | undefined
}

interface LockHandle {
  token: string
  ino: bigint
}

function getErrCode(err: unknown): string | undefined {
  if (typeof err === 'object' && err !== null && 'code' in err) {
    const code = (err as { code?: unknown }).code
    return typeof code === 'string' ? code : undefined
  }
  return undefined
}

function isEnoent(err: unknown): boolean {
  return getErrCode(err) === 'ENOENT'
}

function isReadOnlyFsErr(err: unknown): boolean {
  const code = getErrCode(err)
  return code === 'EACCES' || code === 'EPERM' || code === 'EROFS'
}

function sleepSync(ms: number): void {
  if (ms <= 0) return
  Atomics.wait(SLEEP_BUFFER, 0, 0, ms)
}

function isProcessDead(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return false
  } catch (err) {
    return getErrCode(err) === 'ESRCH'
  }
}

function tryStat(targetPath: string): fs.BigIntStats | undefined {
  try {
    return fs.statSync(targetPath, { bigint: true })
  } catch (err) {
    if (isEnoent(err)) return undefined
    throw err
  }
}

function tryFsyncDir(dirPath: string): void {
  let fd: number | undefined
  try {
    fd = fs.openSync(dirPath, fs.constants.O_RDONLY)
    fs.fsyncSync(fd)
  } catch {
    // Directory fsync is best-effort (unsupported on some platforms/filesystems)
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd)
      } catch {
        // ignore close errors
      }
    }
  }
}

function toDirSig(stat: fs.BigIntStats): DirSignature {
  return {
    dev: stat.dev.toString(),
    ino: stat.ino.toString(),
    mtimeNs: stat.mtimeNs.toString(),
    ctimeNs: stat.ctimeNs.toString(),
  }
}

function toFileSig(stat: fs.BigIntStats): FileSignature {
  return {
    dev: stat.dev.toString(),
    ino: stat.ino.toString(),
    size: stat.size.toString(),
    mtimeNs: stat.mtimeNs.toString(),
    ctimeNs: stat.ctimeNs.toString(),
  }
}

function dirSigEqual(a: DirSignature, b: DirSignature): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs
}

function fileSigEqual(a: FileSignature, b: FileSignature): boolean {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.size === b.size &&
    a.mtimeNs === b.mtimeNs &&
    a.ctimeNs === b.ctimeNs
  )
}

function isTraceFileName(name: string): boolean {
  return !name.startsWith('.') && name.endsWith('.json') && !name.endsWith('.tmp')
}

function isValidRunId(runId: string): boolean {
  if (!runId || runId.startsWith('.')) return false
  if (runId.includes('/') || runId.includes('\\') || runId.includes('..') || runId.includes('\0')) {
    return false
  }
  return true
}

function compareLexAsc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function parseDirSignature(value: unknown): DirSignature | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const obj = value as Record<string, unknown>
  if (
    !isNonEmptyString(obj['dev']) ||
    !isNonEmptyString(obj['ino']) ||
    !isNonEmptyString(obj['mtimeNs']) ||
    !isNonEmptyString(obj['ctimeNs'])
  ) {
    return undefined
  }
  return {
    dev: obj['dev'],
    ino: obj['ino'],
    mtimeNs: obj['mtimeNs'],
    ctimeNs: obj['ctimeNs'],
  }
}

function parseFileSignature(value: unknown): FileSignature | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const obj = value as Record<string, unknown>
  if (
    !isNonEmptyString(obj['dev']) ||
    !isNonEmptyString(obj['ino']) ||
    !isNonEmptyString(obj['size']) ||
    !isNonEmptyString(obj['mtimeNs']) ||
    !isNonEmptyString(obj['ctimeNs'])
  ) {
    return undefined
  }
  return {
    dev: obj['dev'],
    ino: obj['ino'],
    size: obj['size'],
    mtimeNs: obj['mtimeNs'],
    ctimeNs: obj['ctimeNs'],
  }
}

function parseTraceMetaFile(raw: string): TraceMetaFile | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null) return undefined
  const obj = parsed as Record<string, unknown>
  if (obj['version'] !== META_VERSION) return undefined

  const generation = obj['generation']
  if (typeof generation !== 'number' || !Number.isSafeInteger(generation) || generation < 1) {
    return undefined
  }

  const dir = parseDirSignature(obj['dir'])
  if (dir === undefined) return undefined

  const count = obj['count']
  if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) return undefined

  const rawHashes = obj['prefixHashes']
  if (!Array.isArray(rawHashes) || !rawHashes.every((item): item is string => typeof item === 'string')) {
    return undefined
  }

  const latestFile = obj['latestFile']
  const latestRunId = obj['latestRunId']
  const rawLatestFileSig = obj['latestFileSig']

  if (count === 0) {
    if (latestFile !== null || latestRunId !== null || rawLatestFileSig !== null || rawHashes.length !== 0) {
      return undefined
    }
    return {
      version: META_VERSION,
      generation,
      dir,
      count: 0,
      latestFile: null,
      latestRunId: null,
      latestFileSig: null,
      prefixHashes: [],
    }
  }

  if (typeof latestFile !== 'string' || !isTraceFileName(latestFile)) return undefined
  if (!isNonEmptyString(latestRunId)) return undefined
  const latestFileSig = parseFileSignature(rawLatestFileSig)
  if (latestFileSig === undefined) return undefined

  return {
    version: META_VERSION,
    generation,
    dir,
    count,
    latestFile,
    latestRunId,
    latestFileSig,
    prefixHashes: [...rawHashes],
  }
}

function extractPrefixHashes(record: RunTraceRecord): string[] {
  const hashes = record.request?.prefixHashes
  if (!Array.isArray(hashes)) return []
  return hashes.filter((item): item is string => typeof item === 'string')
}

/**
 * Publishes an immutable trace file using atomic no-clobber semantics:
 * 1. Write full JSON bytes to a unique hidden temp file and fsync it.
 * 2. Atomically link temp -> target (`linkSync`, which fails with `EEXIST` without overwriting).
 *    Falls back to `openSync(O_CREAT | O_EXCL)` only when the filesystem does not support hard links.
 * 3. Unlink temp and best-effort fsync the parent directory.
 */
function publishImmutableTraceFile(
  tracesDir: string,
  runId: string,
  target: string,
  serialized: string,
): void {
  const tmp = join(tracesDir, `.${runId}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`)
  let tmpCreated = false
  try {
    const tmpFd = fs.openSync(
      tmp,
      fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY,
      0o644,
    )
    tmpCreated = true
    try {
      fs.writeFileSync(tmpFd, serialized, 'utf8')
      fs.fsyncSync(tmpFd)
    } finally {
      fs.closeSync(tmpFd)
    }

    try {
      fs.linkSync(tmp, target)
    } catch (linkErr) {
      const code = getErrCode(linkErr)
      if (code === 'EEXIST') {
        throw new Error(`RunTrace "${runId}" already exists; traces are immutable`)
      }
      if (code === 'EXDEV' || code === 'EPERM' || code === 'ENOSYS' || code === 'ENOTSUP') {
        let targetFd: number | undefined
        let targetCreated = false
        try {
          targetFd = fs.openSync(
            target,
            fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY,
            0o644,
          )
          targetCreated = true
          fs.writeFileSync(targetFd, serialized, 'utf8')
          fs.fsyncSync(targetFd)
        } catch (fallbackErr) {
          if (getErrCode(fallbackErr) === 'EEXIST') {
            throw new Error(`RunTrace "${runId}" already exists; traces are immutable`)
          }
          if (targetCreated) {
            try {
              fs.unlinkSync(target)
            } catch {
              // ignore cleanup failure
            }
          }
          throw fallbackErr
        } finally {
          if (targetFd !== undefined) {
            fs.closeSync(targetFd)
          }
        }
      } else {
        throw linkErr
      }
    }
  } finally {
    if (tmpCreated) {
      try {
        fs.unlinkSync(tmp)
      } catch {
        // ignore temp cleanup failure
      }
    }
  }

  tryFsyncDir(tracesDir)
}

/**
 * Append-only, immutable audit log of actual LLM invocations.
 * Completely decoupled from mutable ContextWorkspaceStore edits.
 *
 * Ordering contract (legacy-compatible):
 *   "latest" is defined by descending UTF-16 lexicographical order of `<runId>.json`
 *   (matching `list(1)[0]`), NOT by `finishedAt`. Auto-generated `run_${startedAt}_${uuid}`
 *   IDs sort chronologically; custom out-of-order `runId`s preserve lexicographical ordering.
 *
 * Consistency & caching model:
 *   - Cooperative writers on the same host (single or multiple `RunTraceStore` processes)
 *     coordinate via an atomic lockfile (`traces/.meta/write.lock`) and publish a monotonic
 *     `generation` pointer (`traces/.meta/latest.meta`). Hot-path reads (`latestPrefixHashes()`,
 *     `latest()`, `latestRunId()`, `count()`, `list(1)`) validate directory, pointer, and latest
 *     file signatures (`dev/ino/size/mtimeNs/ctimeNs`) without directory scans or reparsing
 *     large trace JSON files.
 *   - Uncontrolled / non-cooperative external writes or deletions directly inside `traces/`
 *     are treated as invalidation / cold-reconciliation signals whenever directory or file
 *     signatures change. Because POSIX directory timestamps have coarse kernel granularity
 *     (e.g. 1-4ms on Linux ext4), non-cooperative external writes occurring within the same
 *     coarse tick are not guaranteed to be strongly linearizable on lock-free hot reads; call
 *     `reconcile()` whenever an external batch/drop requires an explicit consistency barrier.
 */
export class RunTraceStore {
  readonly tracesDir: string
  private readonly metaDir: string
  private readonly metaFile: string
  private readonly lockFile: string
  private memCache: CachedMetaState | undefined

  constructor(workspaceDir: string) {
    this.tracesDir = join(resolve(workspaceDir), TRACES_DIR)
    this.metaDir = join(this.tracesDir, META_DIR)
    this.metaFile = join(this.metaDir, META_FILE)
    this.lockFile = join(this.metaDir, LOCK_FILE)
  }

  record(input: Omit<RunTraceRecord, 'version' | 'runId'> & { runId?: string }): RunTraceRecord {
    const runId = input.runId ?? `run_${input.startedAt}_${randomUUID().slice(0, 8)}`
    if (!isValidRunId(runId)) {
      throw new Error(`Invalid RunTrace runId "${runId}"`)
    }

    // Canonicalize JSON upfront before acquiring any lock or touching disk, ensuring:
    // 1. Non-serializable inputs fail cleanly before creating files.
    // 2. Disk bytes, returned value, and in-memory cache are 100% JSON-equivalent
    //    (e.g. Date/undefined/toJSON() never diverge or throw DataCloneError post-commit).
    const full: RunTraceRecord = {
      version: 1,
      ...input,
      runId,
    }
    const serialized = `${JSON.stringify(full, null, 2)}\n`
    const canonical = JSON.parse(serialized) as RunTraceRecord

    fs.mkdirSync(this.metaDir, { recursive: true })

    const fileName = `${runId}.json`
    const target = join(this.tracesDir, fileName)
    const lockHandle = this.acquireWriteLock()

    try {
      const dirStatBefore = tryStat(this.tracesDir)
      const beforeDisk = this.readDiskMetaRaw()
      const prevDiskGeneration = beforeDisk.meta?.generation ?? 0
      const prevValidMeta =
        lockHandle !== undefined &&
        dirStatBefore !== undefined &&
        beforeDisk.meta !== undefined &&
        dirSigEqual(toDirSig(dirStatBefore), beforeDisk.meta.dir) &&
        this.isLatestFileIntact(beforeDisk.meta)
          ? beforeDisk.meta
          : undefined

      // Atomic no-clobber commit of the immutable trace file
      publishImmutableTraceFile(this.tracesDir, runId, target, serialized)

      // Post-commit pointer maintenance is strictly isolated: once the trace file is durably
      // committed above, a metadata failure must never make record() throw and mask the commit.
      try {
        if (lockHandle !== undefined) {
          this.updateMetaAfterCommitLocked(
            fileName,
            runId,
            target,
            canonical,
            prevValidMeta,
            prevDiskGeneration,
          )
        } else {
          this.memCache = undefined
        }
      } catch {
        this.memCache = undefined
      }
    } finally {
      if (lockHandle !== undefined) {
        this.releaseWriteLock(lockHandle)
      }
    }

    return structuredClone(canonical)
  }

  get(runId: string): RunTraceRecord | undefined {
    if (!isValidRunId(runId)) return undefined
    const fileName = `${runId}.json`
    const file = join(this.tracesDir, fileName)
    const cached = this.memCache
    if (
      cached?.latestRecord !== undefined &&
      cached.meta.latestFile === fileName &&
      cached.meta.latestFileSig !== null
    ) {
      const stat = tryStat(file)
      if (stat !== undefined && fileSigEqual(toFileSig(stat), cached.meta.latestFileSig)) {
        return structuredClone(cached.latestRecord)
      }
    }
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8')) as RunTraceRecord
    } catch (err) {
      if (isEnoent(err)) return undefined
      throw err
    }
  }

  list(limit?: number): RunTraceRecord[] {
    if (limit === 0) return []
    if (limit === 1) {
      const latest = this.latest()
      return latest !== undefined ? [latest] : []
    }
    if (tryStat(this.tracesDir) === undefined) {
      this.memCache = undefined
      return []
    }
    const cached = this.tryGetValidMetaWithoutScan()
    if (cached === 'missing-dir') return []
    if (cached !== undefined && cached.meta.count === 0) return []

    let entries: string[]
    try {
      entries = fs.readdirSync(this.tracesDir)
    } catch (err) {
      if (isEnoent(err)) {
        this.memCache = undefined
        return []
      }
      throw err
    }

    const files = entries.filter(isTraceFileName).sort(compareLexAsc).reverse()
    const slice = limit === undefined ? files : files.slice(0, limit)
    const cachedLatestFile = cached?.meta.latestFile ?? null
    const cachedLatestRecord = cached?.latestRecord

    return slice.map((f) => {
      if (cachedLatestRecord !== undefined && f === cachedLatestFile) {
        return structuredClone(cachedLatestRecord)
      }
      return JSON.parse(fs.readFileSync(join(this.tracesDir, f), 'utf8')) as RunTraceRecord
    })
  }

  count(): number {
    const state = this.resolveMeta()
    return state?.meta.count ?? 0
  }

  latestRunId(): string | undefined {
    const state = this.resolveMeta()
    return state?.meta.latestRunId ?? undefined
  }

  latest(): RunTraceRecord | undefined {
    const state = this.resolveMeta()
    if (state === undefined || state.meta.latestFile === null) {
      return undefined
    }
    if (state.latestRecord !== undefined) {
      return structuredClone(state.latestRecord)
    }
    const latestPath = join(this.tracesDir, state.meta.latestFile)
    const fileStat = tryStat(latestPath)
    if (
      fileStat === undefined ||
      state.meta.latestFileSig === null ||
      !fileSigEqual(toFileSig(fileStat), state.meta.latestFileSig)
    ) {
      const rebuilt = this.rebuildFromDisk(undefined, true)
      return rebuilt?.latestRecord !== undefined ? structuredClone(rebuilt.latestRecord) : undefined
    }
    const record = JSON.parse(fs.readFileSync(latestPath, 'utf8')) as RunTraceRecord
    state.latestRecord = record
    return structuredClone(record)
  }

  latestPrefixHashes(): string[] {
    const state = this.resolveMeta()
    if (state === undefined || state.meta.latestFile === null) {
      return []
    }
    return [...state.meta.prefixHashes]
  }

  /**
   * Explicitly forces a cold directory reconciliation under the write lock,
   * rebuilding `traces/.meta/latest.meta` and the in-memory cache from disk truth.
   */
  reconcile(): { count: number; latestRunId: string | undefined; prefixHashes: string[] } {
    const state = this.rebuildFromDisk(undefined, true)
    if (state === undefined || state.meta.latestFile === null) {
      return { count: 0, latestRunId: undefined, prefixHashes: [] }
    }
    return {
      count: state.meta.count,
      latestRunId: state.meta.latestRunId ?? undefined,
      prefixHashes: [...state.meta.prefixHashes],
    }
  }

  private resolveMeta(): CachedMetaState | undefined {
    const fast = this.tryGetValidMetaWithoutScan()
    if (fast === 'missing-dir') return undefined
    if (fast !== undefined) return fast
    return this.rebuildFromDisk(undefined, false)
  }

  private isLatestFileIntact(meta: TraceMetaFile): boolean {
    if (meta.latestFile === null) {
      return meta.count === 0 && meta.latestFileSig === null
    }
    if (meta.latestFileSig === null) return false
    const stat = tryStat(join(this.tracesDir, meta.latestFile))
    return stat !== undefined && fileSigEqual(toFileSig(stat), meta.latestFileSig)
  }

  private readDiskMetaRaw(): { meta: TraceMetaFile | undefined; metaFileSig: FileSignature | undefined } {
    const metaStat = tryStat(this.metaFile)
    if (metaStat === undefined) {
      return { meta: undefined, metaFileSig: undefined }
    }
    let raw: string
    try {
      raw = fs.readFileSync(this.metaFile, 'utf8')
    } catch {
      return { meta: undefined, metaFileSig: undefined }
    }
    const meta = parseTraceMetaFile(raw)
    return {
      meta,
      metaFileSig: meta !== undefined ? toFileSig(metaStat) : undefined,
    }
  }

  private tryGetValidMetaWithoutScan(): CachedMetaState | 'missing-dir' | undefined {
    const dirStat = tryStat(this.tracesDir)
    if (dirStat === undefined) {
      this.memCache = undefined
      return 'missing-dir'
    }
    const currentDirSig = toDirSig(dirStat)

    // L1: in-memory cache check
    const cached = this.memCache
    if (cached !== undefined && dirSigEqual(currentDirSig, cached.meta.dir)) {
      const metaStat = tryStat(this.metaFile)
      const metaUnchanged =
        cached.metaFileSig === undefined
          ? metaStat === undefined
          : metaStat !== undefined && fileSigEqual(toFileSig(metaStat), cached.metaFileSig)
      if (metaUnchanged && this.isLatestFileIntact(cached.meta)) {
        return cached
      }
    }

    // L2: persisted sidecar pointer check (.meta/latest.meta)
    const { meta: diskMeta, metaFileSig } = this.readDiskMetaRaw()
    if (diskMeta === undefined || metaFileSig === undefined) {
      return undefined
    }
    if (!dirSigEqual(currentDirSig, diskMeta.dir)) {
      return undefined
    }
    if (!this.isLatestFileIntact(diskMeta)) {
      return undefined
    }

    const reuseRecord =
      cached !== undefined &&
      cached.latestRecord !== undefined &&
      cached.meta.latestFile === diskMeta.latestFile &&
      cached.meta.latestFileSig !== null &&
      diskMeta.latestFileSig !== null &&
      fileSigEqual(cached.meta.latestFileSig, diskMeta.latestFileSig)
        ? cached.latestRecord
        : undefined

    const nextState: CachedMetaState = {
      meta: diskMeta,
      metaFileSig,
      latestRecord: reuseRecord,
    }
    this.memCache = nextState
    return nextState
  }

  private updateMetaAfterCommitLocked(
    fileName: string,
    runId: string,
    target: string,
    canonical: RunTraceRecord,
    prevValidMeta: TraceMetaFile | undefined,
    prevDiskGeneration: number,
  ): void {
    // Never guess count=1 or apply an incremental delta without a lock-verified matching baseline.
    if (prevValidMeta === undefined) {
      this.rebuildFromDiskLocked({ fileName, record: canonical }, prevDiskGeneration)
      return
    }

    const dirStatAfterWrite = tryStat(this.tracesDir)
    if (dirStatAfterWrite === undefined) {
      this.memCache = undefined
      return
    }
    const dirSigAfterWrite = toDirSig(dirStatAfterWrite)
    const isNewLatest =
      prevValidMeta.latestFile === null || compareLexAsc(fileName, prevValidMeta.latestFile) > 0
    const targetStat = isNewLatest ? tryStat(target) : undefined
    if (isNewLatest && targetStat === undefined) {
      this.rebuildFromDiskLocked({ fileName, record: canonical }, prevDiskGeneration)
      return
    }

    const nextGeneration = Math.max(prevValidMeta.generation, prevDiskGeneration) + 1
    const nextMeta: TraceMetaFile = isNewLatest
      ? {
          version: META_VERSION,
          generation: nextGeneration,
          dir: dirSigAfterWrite,
          count: prevValidMeta.count + 1,
          latestFile: fileName,
          latestRunId: runId,
          latestFileSig: toFileSig(targetStat!),
          prefixHashes: extractPrefixHashes(canonical),
        }
      : {
          version: META_VERSION,
          generation: nextGeneration,
          dir: dirSigAfterWrite,
          count: prevValidMeta.count + 1,
          latestFile: prevValidMeta.latestFile,
          latestRunId: prevValidMeta.latestRunId,
          latestFileSig: prevValidMeta.latestFileSig,
          prefixHashes: [...prevValidMeta.prefixHashes],
        }

    const metaFileSig = this.tryWriteMetaFile(nextMeta)
    if (metaFileSig === undefined) {
      this.memCache = undefined
      return
    }

    // Verify tracesDir was not mutated by an uncoordinated external writer between target
    // commit and pointer publish.
    const dirStatVerify = tryStat(this.tracesDir)
    if (dirStatVerify === undefined || !dirSigEqual(toDirSig(dirStatVerify), dirSigAfterWrite)) {
      this.rebuildFromDiskLocked({ fileName, record: canonical }, nextGeneration)
      return
    }

    const preservedLatestRecord =
      !isNewLatest &&
      this.memCache?.latestRecord !== undefined &&
      this.memCache.meta.latestFile === prevValidMeta.latestFile &&
      this.memCache.meta.latestFileSig !== null &&
      prevValidMeta.latestFileSig !== null &&
      fileSigEqual(this.memCache.meta.latestFileSig, prevValidMeta.latestFileSig)
        ? this.memCache.latestRecord
        : undefined

    this.memCache = {
      meta: nextMeta,
      metaFileSig,
      latestRecord: isNewLatest ? canonical : preservedLatestRecord,
    }
  }

  private tryWriteMetaFile(meta: TraceMetaFile): FileSignature | undefined {
    const tmp = join(this.metaDir, `.latest.${process.pid}.${randomUUID().slice(0, 8)}.tmp`)
    let tmpCreated = false
    try {
      const fd = fs.openSync(
        tmp,
        fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY,
        0o644,
      )
      tmpCreated = true
      try {
        fs.writeFileSync(fd, `${JSON.stringify(meta)}\n`, 'utf8')
        fs.fsyncSync(fd)
      } finally {
        fs.closeSync(fd)
      }
      fs.renameSync(tmp, this.metaFile)
      tmpCreated = false
      tryFsyncDir(this.metaDir)
      const stat = tryStat(this.metaFile)
      return stat !== undefined ? toFileSig(stat) : undefined
    } catch {
      if (tmpCreated) {
        try {
          fs.unlinkSync(tmp)
        } catch {
          // ignore cleanup failure
        }
      }
      return undefined
    }
  }

  private acquireWriteLock(): LockHandle | undefined {
    const token = `${process.pid}:${randomUUID()}`
    const deadline = Date.now() + LOCK_TIMEOUT_MS
    let attempt = 0

    while (true) {
      try {
        const fd = fs.openSync(
          this.lockFile,
          fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY,
          0o600,
        )
        try {
          const payload = JSON.stringify({ pid: process.pid, token, createdAt: Date.now() })
          fs.writeFileSync(fd, `${payload}\n`, 'utf8')
        } catch (writeErr) {
          try {
            fs.closeSync(fd)
          } catch {
            // ignore
          }
          try {
            fs.unlinkSync(this.lockFile)
          } catch {
            // ignore
          }
          throw writeErr
        }
        fs.closeSync(fd)
        const stat = tryStat(this.lockFile)
        return { token, ino: stat?.ino ?? 0n }
      } catch (err) {
        const code = getErrCode(err)
        if (isReadOnlyFsErr(err) || code === 'ENOENT') {
          return undefined
        }
        if (code !== 'EEXIST') {
          throw err
        }

        this.tryReclaimStaleLock()

        if (Date.now() >= deadline) {
          throw new Error(`Timed out acquiring RunTraceStore write lock at "${this.lockFile}"`)
        }

        const backoffMs = Math.min(25, 2 + attempt * 2) + Math.floor(Math.random() * 4)
        attempt++
        sleepSync(backoffMs)
      }
    }
  }

  private tryReclaimStaleLock(): void {
    const statBefore = tryStat(this.lockFile)
    if (statBefore === undefined) return

    const ageMs = Date.now() - Number(statBefore.mtimeNs / 1_000_000n)
    let isStale = ageMs >= STALE_LOCK_MS

    if (!isStale && ageMs >= STALE_PID_GRACE_MS) {
      try {
        const raw = fs.readFileSync(this.lockFile, 'utf8')
        const parsed = JSON.parse(raw) as { pid?: unknown }
        if (typeof parsed.pid === 'number' && isProcessDead(parsed.pid)) {
          isStale = true
        }
      } catch {
        // Lock may be mid-write or already removed; rely on age threshold
      }
    }

    if (!isStale) return

    const statConfirm = tryStat(this.lockFile)
    if (statConfirm === undefined || statConfirm.ino !== statBefore.ino) return
    try {
      fs.unlinkSync(this.lockFile)
    } catch {
      // Another contender already released or reclaimed it
    }
  }

  private releaseWriteLock(handle: LockHandle): void {
    try {
      const stat = tryStat(this.lockFile)
      if (stat === undefined) return
      if (handle.ino !== 0n && stat.ino !== handle.ino) return
      fs.unlinkSync(this.lockFile)
    } catch {
      // ignore cleanup failure
    }
  }

  private rebuildFromDisk(
    knownRecord: { fileName: string; record: RunTraceRecord } | undefined,
    forceScan: boolean,
  ): CachedMetaState | undefined {
    if (tryStat(this.tracesDir) === undefined) {
      this.memCache = undefined
      return undefined
    }

    let canWriteMeta = true
    try {
      if (!fs.existsSync(this.metaDir)) {
        fs.mkdirSync(this.metaDir, { recursive: true })
      }
    } catch {
      canWriteMeta = false
    }

    if (!canWriteMeta) {
      return this.scanDiskReadOnly(knownRecord)
    }

    const lockHandle = this.acquireWriteLock()
    if (lockHandle === undefined) {
      return this.scanDiskReadOnly(knownRecord)
    }

    try {
      const beforeDisk = this.readDiskMetaRaw()
      const prevDiskGeneration = beforeDisk.meta?.generation ?? 0

      // Double-checked locking: another cooperative writer/rebuilder may have already published
      // a valid pointer matching the current directory while we waited for the lock.
      if (!forceScan) {
        const currentDirStat = tryStat(this.tracesDir)
        if (currentDirStat === undefined) {
          this.memCache = undefined
          return undefined
        }
        if (
          beforeDisk.meta !== undefined &&
          beforeDisk.metaFileSig !== undefined &&
          dirSigEqual(toDirSig(currentDirStat), beforeDisk.meta.dir) &&
          this.isLatestFileIntact(beforeDisk.meta)
        ) {
          const state: CachedMetaState = {
            meta: beforeDisk.meta,
            metaFileSig: beforeDisk.metaFileSig,
            latestRecord:
              this.memCache?.latestRecord !== undefined &&
              this.memCache.meta.latestFile === beforeDisk.meta.latestFile &&
              this.memCache.meta.latestFileSig !== null &&
              beforeDisk.meta.latestFileSig !== null &&
              fileSigEqual(this.memCache.meta.latestFileSig, beforeDisk.meta.latestFileSig)
                ? this.memCache.latestRecord
                : undefined,
          }
          this.memCache = state
          return state
        }
      }

      return this.rebuildFromDiskLocked(knownRecord, prevDiskGeneration)
    } finally {
      this.releaseWriteLock(lockHandle)
    }
  }

  private rebuildFromDiskLocked(
    knownRecord: { fileName: string; record: RunTraceRecord } | undefined,
    prevDiskGeneration: number,
  ): CachedMetaState | undefined {
    const result = this.scanDiskCore(knownRecord, prevDiskGeneration)
    if (result === undefined) return undefined

    let metaFileSig: FileSignature | undefined
    if (result.stable) {
      metaFileSig = this.tryWriteMetaFile(result.meta)
      // Confirm directory remained unchanged while writing the sidecar pointer
      const dirAfterMeta = tryStat(this.tracesDir)
      if (dirAfterMeta === undefined || !dirSigEqual(toDirSig(dirAfterMeta), result.meta.dir)) {
        const retry = this.scanDiskCore(knownRecord, result.meta.generation)
        if (retry === undefined) return undefined
        const retryMetaSig = retry.stable ? this.tryWriteMetaFile(retry.meta) : undefined
        const retryState: CachedMetaState = {
          meta: retry.meta,
          metaFileSig: retryMetaSig,
          latestRecord: retry.latestRecord,
        }
        this.memCache = retryState
        return retryState
      }
    }

    const state: CachedMetaState = {
      meta: result.meta,
      metaFileSig,
      latestRecord: result.latestRecord,
    }
    this.memCache = state
    return state
  }

  private scanDiskReadOnly(
    knownRecord: { fileName: string; record: RunTraceRecord } | undefined,
  ): CachedMetaState | undefined {
    const result = this.scanDiskCore(knownRecord, this.memCache?.meta.generation ?? 0)
    if (result === undefined) return undefined
    const state: CachedMetaState = {
      meta: result.meta,
      metaFileSig: undefined,
      latestRecord: result.latestRecord,
    }
    this.memCache = state
    return state
  }

  private scanDiskCore(
    knownRecord: { fileName: string; record: RunTraceRecord } | undefined,
    prevGeneration: number,
  ): { meta: TraceMetaFile; latestRecord: RunTraceRecord | undefined; stable: boolean } | undefined {
    for (let attempt = 0; attempt < MAX_REBUILD_ATTEMPTS; attempt++) {
      const dirStatBefore = tryStat(this.tracesDir)
      if (dirStatBefore === undefined) {
        this.memCache = undefined
        return undefined
      }
      const dirSigBefore = toDirSig(dirStatBefore)

      let entries: string[]
      try {
        entries = fs.readdirSync(this.tracesDir)
      } catch (err) {
        if (isEnoent(err)) {
          this.memCache = undefined
          return undefined
        }
        throw err
      }

      let count = 0
      let latestFile: string | null = null
      for (const name of entries) {
        if (!isTraceFileName(name)) continue
        count++
        if (latestFile === null || compareLexAsc(name, latestFile) > 0) {
          latestFile = name
        }
      }

      let latestRunId: string | null = null
      let latestFileSig: FileSignature | null = null
      let prefixHashes: string[] = []
      let latestRecord: RunTraceRecord | undefined

      if (latestFile !== null) {
        const latestPath = join(this.tracesDir, latestFile)
        const fileStat = tryStat(latestPath)
        if (fileStat === undefined) {
          continue
        }
        latestFileSig = toFileSig(fileStat)

        if (knownRecord !== undefined && knownRecord.fileName === latestFile) {
          latestRecord = knownRecord.record
        } else {
          const prev = this.memCache
          if (
            prev?.latestRecord !== undefined &&
            prev.meta.latestFile === latestFile &&
            prev.meta.latestFileSig !== null &&
            fileSigEqual(prev.meta.latestFileSig, latestFileSig)
          ) {
            latestRecord = prev.latestRecord
          } else {
            latestRecord = JSON.parse(fs.readFileSync(latestPath, 'utf8')) as RunTraceRecord
          }
        }
        latestRunId =
          typeof latestRecord.runId === 'string' && latestRecord.runId.length > 0
            ? latestRecord.runId
            : latestFile.slice(0, -'.json'.length)
        prefixHashes = extractPrefixHashes(latestRecord)
      }

      const dirStatAfter = tryStat(this.tracesDir)
      if (dirStatAfter === undefined) {
        this.memCache = undefined
        return undefined
      }
      const dirSigAfter = toDirSig(dirStatAfter)
      const stable = dirSigEqual(dirSigBefore, dirSigAfter)

      if (!stable && attempt + 1 < MAX_REBUILD_ATTEMPTS) {
        continue
      }

      const meta: TraceMetaFile = {
        version: META_VERSION,
        generation: Math.max(prevGeneration, this.memCache?.meta.generation ?? 0) + 1,
        dir: dirSigAfter,
        count,
        latestFile,
        latestRunId,
        latestFileSig,
        prefixHashes,
      }

      return { meta, latestRecord, stable }
    }

    return undefined
  }
}
