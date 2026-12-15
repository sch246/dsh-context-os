import { readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

export const name = 'session-accelerator'
export const inject = ['sessionPersistence']

// A directory changes when entries are added, removed or renamed. File stamps
// independently invalidate decoded headers after in-place writes or replacement.
function memoizePath(limit) {
  const entries = new Map()
  return async (path, signal, load) => {
    signal?.throwIfAborted()
    const file = await stat(path, { bigint: true }).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    signal?.throwIfAborted()
    if (!file) {
      entries.delete(path)
      return load()
    }
    const cached = entries.get(path)
    if (cached && cached.ino === file.ino && cached.dev === file.dev &&
        cached.ctime === file.ctimeNs && cached.size === file.size) return cached.value
    const value = await load()
    if (value !== undefined) {
      if (entries.size >= limit) entries.delete(entries.keys().next().value)
      entries.set(path, { ino: file.ino, dev: file.dev, ctime: file.ctimeNs, size: file.size, value })
    }
    return value
  }
}

// DSH still owns generation selection, duplicate detection, pending sessions,
// migration, file revisions, projections and per-request visibility filtering.
export function installSessionIndex(backend) {
  const { readGenerationHeader, resolveGenerationInDirectory, findLog, listProjectDirs } = backend
  if (![readGenerationHeader, resolveGenerationInDirectory, findLog, listProjectDirs]
    .every(fn => typeof fn === 'function')) return
  const headers = memoizePath(16384)
  const generations = memoizePath(16384)
  const projects = memoizePath(1024)
  const methods = {
    async readGenerationHeader(selected, expectedId, signal) {
      if (expectedId !== undefined) return readGenerationHeader.call(this, selected, expectedId, signal)
      const result = await headers(selected.sourcePath, signal,
        () => readGenerationHeader.call(this, selected, expectedId, signal))
      return structuredClone(result)
    },
    async resolveGenerationInDirectory(dir, signal) {
      const result = await generations(dir, signal, () => resolveGenerationInDirectory.call(this, dir, signal))
      return result && { ...result }
    },
    async findLog(id, signal) {
      // Non-literal path encodings and legacy artifacts use DSH's own diagnostics.
      if (!/^[a-zA-Z0-9_-]+$/.test(id) || process.platform !== 'linux') return findLog.call(this, id, signal)
      const dirs = await listProjectDirs.call(this, signal)
      const entries = await Promise.all(dirs.map(dir =>
        projects(dir, signal, async () => new Set(await readdir(dir)))))
      signal?.throwIfAborted()
      let match
      for (const [index, names] of entries.entries()) {
        if (names.has(id + '.jsonl') || names.has(id + '.jsonl.zstd')) return findLog.call(this, id, signal)
        if (!names.has(id)) continue
        if (match) return findLog.call(this, id, signal)
        match = dirs[index]
      }
      return match && this.resolveGenerationInDirectory(join(match, id), signal)
    },
  }
  const descriptors = Object.getOwnPropertyDescriptors(backend)
  Object.assign(backend, methods)
  return () => {
    for (const [key, fn] of Object.entries(methods)) {
      if (backend[key] !== fn) continue
      if (descriptors[key]) Object.defineProperty(backend, key, descriptors[key])
      else delete backend[key]
    }
  }
}

export function apply(ctx) {
  ctx.effect(() => {
    const restore = installSessionIndex(ctx.sessionPersistence)
    if (!restore) ctx.logger.warn('Unsupported persistence backend. Session acceleration disabled.')
    return restore
  }, 'session-accelerator.index')
}
