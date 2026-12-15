import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply, installSessionIndex } from '../index.js'

test('activation only installs the persistence cache and leaves client boot to DSH', () => {
  const backend = {
    readGenerationHeader() {}, resolveGenerationInDirectory() {}, findLog() {}, listProjectDirs() {},
  }
  const original = backend.findLog
  let dispose
  apply({
    sessionPersistence: backend,
    effect(install) { dispose = install() },
  })
  assert.notEqual(backend.findLog, original)
  dispose()
  assert.equal(backend.findLog, original)
})

test('refreshes changed projects, generations and headers, and restores host methods', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dsh-index-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dirs = [join(root, 'a'), join(root, 'b')]
  for (const dir of dirs) await mkdir(dir)
  let reads = 0
  const db = {
    listProjectDirs: () => dirs,
    findLog() { throw new Error('host fallback') },
    async resolveGenerationInDirectory(dir) { return { sourcePath: join(dir, 'log') } },
    async readGenerationHeader({ sourcePath }) {
      reads++
      return { header: { id: await readFile(sourcePath, 'utf8') } }
    },
  }
  const original = { ...db }
  const restore = installSessionIndex(db)
  assert.equal(await db.findLog('session'), undefined)
  const folder = join(dirs[0], 'session')
  await mkdir(folder)
  const selected = await db.findLog('session')
  await writeFile(selected.sourcePath, 'old')
  const first = await db.readGenerationHeader(selected)
  first.header.id = 'changed'
  assert.equal((await db.readGenerationHeader(selected)).header.id, 'old')
  assert.equal(reads, 1)
  await writeFile(join(folder, 'new'), 'new')
  await rename(join(folder, 'new'), selected.sourcePath)
  assert.equal((await db.readGenerationHeader(selected)).header.id, 'new')
  await mkdir(join(dirs[1], 'session'))
  await assert.rejects(db.findLog('session'), /host fallback/)
  await assert.rejects(db.findLog('session', AbortSignal.abort()), { name: 'AbortError' })
  await rm(folder, { recursive: true })
  assert.equal((await db.findLog('session')).sourcePath, join(dirs[1], 'session', 'log'))
  restore()
  assert.deepEqual(db, original)
})
