import { readFileSync, statSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'

// Even a mode=ro connection to a WAL database can create or update -shm.
// Never attach SQLite to a live journal. Closed databases need only the pages
// queried by the reader. For a hot WAL, replay committed pages in RAM only.
function stamp(path: string) {
  const stat = statSync(path, { throwIfNoEntry: false, bigint: true })
  return stat && `${stat.ino}:${stat.size}:${stat.mtimeNs}`
}

// SQLite file format §4.1–4.2. A WAL may contain old frames after a restart,
// a partially appended transaction, or both. Stop at the last valid commit.
function snapshot(main: Buffer, wal: Buffer) {
  const magic = wal.readUInt32BE(0)
  const size = wal.readUInt32BE(8)
  if ((magic !== 0x377f0682 && magic !== 0x377f0683) || size < 512 || size > 65536 || (size & (size - 1))) {
    throw new Error('Invalid SQLite WAL header')
  }
  const word = magic === 0x377f0682 ? wal.readUInt32LE.bind(wal) : wal.readUInt32BE.bind(wal)
  let a = 0, b = 0
  function checksum(start: number, bytes: number) {
    for (let i = start; i < start + bytes; i += 8) {
      a = (a + word(i) + b) >>> 0
      b = (b + word(i + 4) + a) >>> 0
    }
  }
  checksum(0, 24)
  if (a !== wal.readUInt32BE(24) || b !== wal.readUInt32BE(28)) throw new Error('Incomplete SQLite WAL header')
  let commit = 0, length = main.length
  for (let i = 32; i + 24 + size <= wal.length; i += 24 + size) {
    if (!wal.subarray(i + 8, i + 16).equals(wal.subarray(16, 24))) break
    checksum(i, 8)
    checksum(i + 24, size)
    if (a !== wal.readUInt32BE(i + 16) || b !== wal.readUInt32BE(i + 20)) break
    const pages = wal.readUInt32BE(i + 4)
    if (pages) { commit = i; length = pages * size }
  }
  if (length > main.length + wal.length || length < 100) throw new Error('Invalid SQLite snapshot length')
  const image = Buffer.alloc(length)
  main.copy(image)
  for (let i = 32; i <= commit; i += 24 + size) {
    const offset = (wal.readUInt32BE(i) - 1) * size
    if (offset < length) wal.copy(image, offset, i + 24, i + 24 + size)
  }
  // sqlite3_deserialize requires rollback-journal format for the private copy.
  image[18] = image[19] = 1
  return image
}

export function inspectDatabase<T>(path: string, read: (db: DatabaseSync) => T): T {
  const wal = path + '-wal'
  const version = () => `${stamp(path)}/${stamp(wal)}`
  for (let attempt = 0; attempt < 2; attempt++) {
    const before = version()
    const hot = (statSync(wal, { throwIfNoEntry: false })?.size ?? 0) >= 32
    const db = hot ? new DatabaseSync(':memory:')
      : new DatabaseSync(pathToFileURL(path).href + '?immutable=1', { readOnly: true })
    try {
      if (hot) db.deserialize(snapshot(readFileSync(path), readFileSync(wal)))
      db.exec('PRAGMA temp_store=MEMORY; PRAGMA query_only=ON')
      const result = read(db)
      if (version() === before) return result
    } catch (error) {
      if (version() === before) throw error
    } finally { db.close() }
  }
  throw new Error('Workspace changed while reading. Read again.')
}
