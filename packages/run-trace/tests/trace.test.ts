import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import fs, { mkdirSync, mkdtempSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it, mock } from 'node:test'
import { ContextWorkspaceStore, diffKvPrefix } from '@dsh-context-os/context-store'
import { RunTraceStore } from '../src/index.ts'
import type { RunTraceRecord } from '../src/index.ts'

const STORE_ENTRY_URL = new URL('../src/index.ts', import.meta.url).href
const SLEEP_BUF = new Int32Array(new SharedArrayBuffer(4))

function sleepSync(ms: number): void {
  Atomics.wait(SLEEP_BUF, 0, 0, ms)
}

function makeTraceInput(
  overrides: {
    runId?: string
    startedAt?: number
    finishedAt?: number
    prefixHashes?: string[]
    payloadText?: string
    rawStream?: unknown[]
  } = {},
): Omit<RunTraceRecord, 'version' | 'runId'> & { runId?: string } {
  const startedAt = overrides.startedAt ?? 1_700_000_000_000
  const finishedAt = overrides.finishedAt ?? startedAt + 120
  return {
    ...(overrides.runId !== undefined ? { runId: overrides.runId } : {}),
    workspaceId: 'ws-test',
    cursor: { kind: 'placement', placementId: 'p_1' },
    startedAt,
    finishedAt,
    provider: 'google',
    model: 'gemini-4-neon',
    request: {
      messages: [
        { role: 'user', content: overrides.payloadText ?? `Prompt at ${startedAt}` },
      ],
      prefixHashes: overrides.prefixHashes ?? [`hash_${startedAt}`],
      toolNames: ['read', 'edit'],
    },
    response: {
      finishReason: 'stop',
      assistantText: `Reply at ${startedAt}`,
      usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 },
      ...(overrides.rawStream !== undefined ? { rawStream: overrides.rawStream } : {}),
    },
    producedNodeIds: [],
  }
}

function writeRawTraceFile(
  tracesDir: string,
  runId: string,
  prefixHashes: string[],
  startedAt = 1_700_000_000_000,
): RunTraceRecord {
  mkdirSync(tracesDir, { recursive: true })
  const record: RunTraceRecord = {
    version: 1,
    ...makeTraceInput({ runId, startedAt, prefixHashes }),
    runId,
  }
  writeFileSync(join(tracesDir, `${runId}.json`), `${JSON.stringify(record, null, 2)}\n`, 'utf8')
  return record
}

function withTempDir(fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-run-trace-'))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function withTempDirAsync(fn: (dir: string) => Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-run-trace-'))
  try {
    await fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function runWorkerProcess(
  script: string,
  env: Record<string, string>,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })
    child.on('error', rejectPromise)
    child.on('close', (code) => {
      resolvePromise({ code, stdout, stderr })
    })
  })
}

describe('RunTraceStore immutability vs mutable ContextStore', () => {
  it('keeps historical audit traces immutable when working context is edited later', () => {
    withTempDir((dir) => {
      const ctxStore = ContextWorkspaceStore.create(dir, { title: 'Audit Decoupling' })
      const traceStore = new RunTraceStore(dir)

      const n1 = ctxStore.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'Original prompt' }).createdId!
      ctxStore.applyOp({ type: 'placement.append', nodeId: n1 })

      const mat1 = ctxStore.materialize()
      const trace1 = traceStore.record({
        workspaceId: ctxStore.getGraph().id,
        cursor: mat1.cursor,
        startedAt: 1000,
        finishedAt: 1500,
        provider: 'google',
        model: 'gemini-4-neon',
        request: {
          messages: mat1.messages,
          prefixHashes: mat1.prefixHashes,
          toolNames: ['read', 'edit'],
        },
        response: {
          finishReason: 'stop',
          assistantText: 'Reply 1',
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        },
        producedNodeIds: [],
      })

      // Now mutate the working context
      ctxStore.applyOp({ type: 'node.edit', nodeId: n1, text: 'Edited prompt v2' })
      const mat2 = ctxStore.materialize()

      // Historical trace remains untouched
      const reloadedTrace = traceStore.get(trace1.runId)!
      assert.equal(reloadedTrace.request.messages[0]?.content, 'Original prompt')

      // KV diff against last trace accurately spots invalidation at index 0
      const diff = diffKvPrefix(traceStore.latestPrefixHashes(), mat2)
      assert.equal(diff.reusableMessages, 0)
      assert.equal(diff.invalidatedFromIndex, 0)
    })
  })
})

describe('RunTraceStore hot-path cache, persistence & consistency', () => {
  it('handles missing traces directory without creating it on reads or reconcile', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      assert.equal(store.latest(), undefined)
      assert.equal(store.latestRunId(), undefined)
      assert.deepEqual(store.latestPrefixHashes(), [])
      assert.equal(store.count(), 0)
      assert.deepEqual(store.list(), [])
      assert.equal(store.get('run_1000_aaaa'), undefined)
      assert.deepEqual(store.reconcile(), { count: 0, latestRunId: undefined, prefixHashes: [] })
      assert.equal(fs.existsSync(store.tracesDir), false)
    })
  })

  it('recovers smoothly from a legacy traces/ directory without pointer metadata and hides sidecar files', () => {
    withTempDir((dir) => {
      const tracesDir = join(dir, 'traces')
      writeRawTraceFile(tracesDir, 'run_1700000001000_aaaa', ['h1'], 1_700_000_001_000)
      writeRawTraceFile(tracesDir, 'run_1700000002000_bbbb', ['h1', 'h2'], 1_700_000_002_000)
      writeRawTraceFile(tracesDir, 'run_1700000003000_cccc', ['h1', 'h2', 'h3'], 1_700_000_003_000)

      const store = new RunTraceStore(dir)

      const readdirSpy = mock.method(fs, 'readdirSync')
      const readFileSpy = mock.method(fs, 'readFileSync')
      try {
        // First call on legacy dir scans once and reads ONLY the latest trace file
        assert.deepEqual(store.latestPrefixHashes(), ['h1', 'h2', 'h3'])
        assert.equal(readdirSpy.mock.calls.length, 1)
        const traceReads = readFileSpy.mock.calls
          .map((c) => String(c.arguments[0]))
          .filter((p) => p.endsWith('.json'))
        assert.deepEqual(traceReads, [join(tracesDir, 'run_1700000003000_cccc.json')])

        // Subsequent hot-path calls scan 0 times and read 0 files
        readdirSpy.mock.resetCalls()
        readFileSpy.mock.resetCalls()
        assert.deepEqual(store.latestPrefixHashes(), ['h1', 'h2', 'h3'])
        assert.equal(store.latestRunId(), 'run_1700000003000_cccc')
        assert.equal(store.count(), 3)
        assert.equal(store.latest()?.runId, 'run_1700000003000_cccc')
        assert.equal(store.list(1).length, 1)
        assert.equal(readdirSpy.mock.calls.length, 0)
        assert.equal(readFileSpy.mock.calls.length, 0)
      } finally {
        readdirSpy.mock.restore()
        readFileSpy.mock.restore()
      }

      // Pointer metadata is never exposed by list(), get(), or legacy *.json filters
      const all = store.list()
      assert.equal(all.length, 3)
      assert.deepEqual(
        all.map((t) => t.runId),
        ['run_1700000003000_cccc', 'run_1700000002000_bbbb', 'run_1700000001000_aaaa'],
      )
      assert.equal(store.get('.meta/latest'), undefined)
      assert.equal(store.get('.latest'), undefined)
      const legacyJsonEntries = readdirSync(tracesDir).filter((f) => f.endsWith('.json') && !f.endsWith('.tmp'))
      assert.equal(legacyJsonEntries.length, 3)
    })
  })

  it('recovers across restarts with zero directory scans and zero trace JSON reads for latestPrefixHashes/count', () => {
    withTempDir((dir) => {
      const store1 = new RunTraceStore(dir)
      store1.record(makeTraceInput({ runId: 'run_1700000010000_a1', startedAt: 1_700_000_010_000, prefixHashes: ['p1'] }))
      store1.record(makeTraceInput({ runId: 'run_1700000020000_b2', startedAt: 1_700_000_020_000, prefixHashes: ['p1', 'p2'] }))

      // Simulate process restart with a fresh RunTraceStore instance
      const store2 = new RunTraceStore(dir)
      const readdirSpy = mock.method(fs, 'readdirSync')
      const readFileSpy = mock.method(fs, 'readFileSync')
      try {
        assert.deepEqual(store2.latestPrefixHashes(), ['p1', 'p2'])
        assert.equal(store2.count(), 2)
        assert.equal(store2.latestRunId(), 'run_1700000020000_b2')
        assert.equal(readdirSpy.mock.calls.length, 0)

        const readPaths = readFileSpy.mock.calls.map((c) => String(c.arguments[0]))
        assert.equal(readPaths.length, 1)
        assert.equal(readPaths[0]?.endsWith('.meta'), true)

        // First latest() after restart reads only the single latest trace file, zero readdir
        readFileSpy.mock.resetCalls()
        const latest1 = store2.latest()
        assert.equal(latest1?.runId, 'run_1700000020000_b2')
        assert.equal(readdirSpy.mock.calls.length, 0)
        assert.equal(readFileSpy.mock.calls.length, 1)

        // Second latest() hits in-memory cache with zero disk reads
        readFileSpy.mock.resetCalls()
        const latest2 = store2.latest()
        assert.equal(latest2?.runId, 'run_1700000020000_b2')
        assert.equal(readFileSpy.mock.calls.length, 0)
      } finally {
        readdirSpy.mock.restore()
        readFileSpy.mock.restore()
      }
    })
  })

  it('stays consistent across cooperative RunTraceStore instances without scanning the directory', () => {
    withTempDir((dir) => {
      const storeA = new RunTraceStore(dir)
      const storeB = new RunTraceStore(dir)

      storeA.record(makeTraceInput({ runId: 'run_1700000100000_a', prefixHashes: ['hA'] }))
      assert.deepEqual(storeA.latestPrefixHashes(), ['hA'])
      assert.equal(storeA.count(), 1)

      // Another cooperative instance records a newer trace (advances generation & pointer inode)
      storeB.record(makeTraceInput({ runId: 'run_1700000200000_b', prefixHashes: ['hA', 'hB'] }))

      const readdirSpy = mock.method(fs, 'readdirSync')
      try {
        assert.deepEqual(storeA.latestPrefixHashes(), ['hA', 'hB'])
        assert.equal(storeA.count(), 2)
        assert.equal(storeA.latestRunId(), 'run_1700000200000_b')
        assert.equal(readdirSpy.mock.calls.length, 0)
      } finally {
        readdirSpy.mock.restore()
      }
    })
  })

  it('coordinates real multi-process concurrent record() calls with zero lost counts or stale latest', async () => {
    await withTempDirAsync(async (dir) => {
      const workerCount = 6
      const recordsPerWorker = 10
      const totalExpected = workerCount * recordsPerWorker

      const workerScript = `
        import { RunTraceStore } from ${JSON.stringify(STORE_ENTRY_URL)};
        const store = new RunTraceStore(process.env.WS_DIR);
        const wid = Number(process.env.WORKER_ID);
        const count = Number(process.env.RECORDS_PER_WORKER);
        for (let i = 0; i < count; i++) {
          const seq = wid * 100 + i;
          const startedAt = 1700000000000 + seq;
          const runId = 'run_' + String(startedAt) + '_w' + String(wid).padStart(2, '0') + '_' + String(i).padStart(2, '0');
          store.record({
            runId,
            workspaceId: 'ws-mp',
            cursor: { kind: 'placement', placementId: 'p_' + seq },
            startedAt,
            finishedAt: startedAt + 10,
            provider: 'google',
            model: 'gemini-4-neon',
            request: {
              messages: [{ role: 'user', content: 'worker ' + wid + ' step ' + i }],
              prefixHashes: ['shared', 'w' + wid + '_' + i],
              toolNames: ['read'],
            },
            response: {
              finishReason: 'stop',
              assistantText: 'ok ' + seq,
            },
            producedNodeIds: [],
          });
        }
      `

      const results = await Promise.all(
        Array.from({ length: workerCount }, (_, wid) =>
          runWorkerProcess(workerScript, {
            WS_DIR: dir,
            WORKER_ID: String(wid),
            RECORDS_PER_WORKER: String(recordsPerWorker),
          }),
        ),
      )

      for (const res of results) {
        assert.equal(res.code, 0, `Worker failed: ${res.stderr}`)
      }

      const freshStore = new RunTraceStore(dir)
      const readdirSpy = mock.method(fs, 'readdirSync')
      try {
        assert.equal(freshStore.count(), totalExpected)
        const expectedLatestWorker = workerCount - 1
        const expectedLatestIdx = recordsPerWorker - 1
        const expectedLatestSeq = expectedLatestWorker * 100 + expectedLatestIdx
        const expectedLatestRunId = `run_${1_700_000_000_000 + expectedLatestSeq}_w${String(expectedLatestWorker).padStart(2, '0')}_${String(expectedLatestIdx).padStart(2, '0')}`
        assert.equal(freshStore.latestRunId(), expectedLatestRunId)
        assert.deepEqual(freshStore.latestPrefixHashes(), [
          'shared',
          `w${expectedLatestWorker}_${expectedLatestIdx}`,
        ])
        assert.equal(freshStore.latest()?.runId, expectedLatestRunId)
        // Fresh instance read persisted pointer without scanning directory
        assert.equal(readdirSpy.mock.calls.length, 0)
      } finally {
        readdirSpy.mock.restore()
      }

      // Cross-check against full disk listing & ensure no leftover lock or temp files
      const all = freshStore.list()
      assert.equal(all.length, totalExpected)
      assert.equal(all[0]?.runId, freshStore.latestRunId())
      const rawEntries = readdirSync(freshStore.tracesDir)
      assert.equal(
        rawEntries.filter((f) => f.endsWith('.tmp')).length,
        0,
        'No leftover .tmp files in traces/',
      )
      assert.equal(fs.existsSync(join(freshStore.tracesDir, '.meta', 'write.lock')), false)
    })
  })

  it('enforces atomic no-clobber under real multi-process contention for the same explicit runId', async () => {
    await withTempDirAsync(async (dir) => {
      const contenders = 4
      const sharedRunId = 'run_1700009999000_contested'

      const workerScript = `
        import { RunTraceStore } from ${JSON.stringify(STORE_ENTRY_URL)};
        const store = new RunTraceStore(process.env.WS_DIR);
        const wid = process.env.WORKER_ID;
        try {
          store.record({
            runId: process.env.SHARED_RUN_ID,
            workspaceId: 'ws-race',
            cursor: { kind: 'placement', placementId: 'p_race' },
            startedAt: 1700009999000,
            finishedAt: 1700009999100,
            provider: 'google',
            model: 'gemini-4-neon',
            request: {
              messages: [{ role: 'user', content: 'winner-' + wid + '-' + 'x'.repeat(2048) }],
              prefixHashes: ['winner_' + wid],
              toolNames: ['read'],
            },
            response: {
              finishReason: 'stop',
              assistantText: 'from-' + wid,
            },
            producedNodeIds: [],
          });
          process.stdout.write(JSON.stringify({ status: 'won', wid }));
        } catch (err) {
          process.stdout.write(JSON.stringify({ status: 'lost', wid, message: err instanceof Error ? err.message : String(err) }));
        }
      `

      const results = await Promise.all(
        Array.from({ length: contenders }, (_, wid) =>
          runWorkerProcess(workerScript, {
            WS_DIR: dir,
            WORKER_ID: String(wid),
            SHARED_RUN_ID: sharedRunId,
          }),
        ),
      )

      const parsed = results.map((res) => {
        assert.equal(res.code, 0, `Worker crashed: ${res.stderr}`)
        return JSON.parse(res.stdout) as { status: 'won' | 'lost'; wid: string; message?: string }
      })

      const winners = parsed.filter((p) => p.status === 'won')
      const losers = parsed.filter((p) => p.status === 'lost')
      assert.equal(winners.length, 1, `Expected exactly 1 winner, got ${JSON.stringify(parsed)}`)
      assert.equal(losers.length, contenders - 1)
      for (const loser of losers) {
        assert.match(loser.message ?? '', /already exists; traces are immutable/)
      }

      const winnerId = winners[0]!.wid
      const store = new RunTraceStore(dir)
      assert.equal(store.count(), 1)
      assert.deepEqual(store.latestPrefixHashes(), [`winner_${winnerId}`])
      const onDisk = store.get(sharedRunId)!
      assert.equal(onDisk.response.assistantText, `from-${winnerId}`)
      assert.equal(onDisk.request.messages[0]?.content, `winner-${winnerId}-${'x'.repeat(2048)}`)
      assert.equal(
        readdirSync(store.tracesDir).filter((f) => f.endsWith('.tmp')).length,
        0,
      )
    })
  })

  it('falls back cleanly to O_CREAT|O_EXCL when hard links are unsupported', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      const exdev = Object.assign(new Error('EXDEV: cross-device link'), { code: 'EXDEV' })
      const linkSpy = mock.method(fs, 'linkSync', () => {
        throw exdev
      })
      try {
        store.record(makeTraceInput({ runId: 'run_1700000001000_fb', prefixHashes: ['fb1'] }))
        assert.throws(
          () => store.record(makeTraceInput({ runId: 'run_1700000001000_fb', prefixHashes: ['fb2'] })),
          /already exists; traces are immutable/,
        )
        assert.deepEqual(store.latestPrefixHashes(), ['fb1'])
        assert.equal(store.count(), 1)
      } finally {
        linkSpy.mock.restore()
      }
    })
  })

  it('rebuilds instead of stamping stale incremental snapshots when external writes intervene, and supports reconcile()', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      store.record(makeTraceInput({ runId: 'run_1700000001000_0', prefixHashes: ['0'] }))

      // Case 1: External non-cooperative write before record() (across a coarse tick)
      sleepSync(12)
      writeRawTraceFile(store.tracesDir, 'run_1700000009000_z', ['z'], 1_700_000_009_000)
      store.record(makeTraceInput({ runId: 'run_1700000005000_a', prefixHashes: ['a'] }))

      // Both hot instance and restarted instance must reflect all 3 traces and latest=run_z
      assert.equal(store.count(), 3)
      assert.equal(store.latestRunId(), 'run_1700000009000_z')
      assert.deepEqual(store.latestPrefixHashes(), ['z'])

      const restarted1 = new RunTraceStore(dir)
      assert.equal(restarted1.count(), 3)
      assert.equal(restarted1.latestRunId(), 'run_1700000009000_z')
      assert.deepEqual(restarted1.latestPrefixHashes(), ['z'])

      // Case 2: External non-cooperative write intervening between pointer write and post-publish dir verification
      const origRename = fs.renameSync.bind(fs)
      let injected = false
      const renameSpy = mock.method(fs, 'renameSync', (oldPath: fs.PathLike, newPath: fs.PathLike) => {
        origRename(oldPath, newPath)
        if (!injected && String(newPath).endsWith('latest.meta')) {
          injected = true
          sleepSync(12)
          writeRawTraceFile(store.tracesDir, 'run_1700000099000_zz', ['zz'], 1_700_000_099_000)
        }
      })
      try {
        store.record(makeTraceInput({ runId: 'run_1700000006000_b', prefixHashes: ['b'] }))
      } finally {
        renameSpy.mock.restore()
      }
      assert.equal(injected, true)
      assert.equal(store.count(), 5)
      assert.equal(store.latestRunId(), 'run_1700000099000_zz')
      assert.deepEqual(store.latestPrefixHashes(), ['zz'])

      const restarted2 = new RunTraceStore(dir)
      assert.equal(restarted2.count(), 5)
      assert.equal(restarted2.latestRunId(), 'run_1700000099000_zz')
      assert.deepEqual(restarted2.latestPrefixHashes(), ['zz'])

      // Case 3: Immediate same-tick external drop + explicit reconcile() barrier
      writeRawTraceFile(store.tracesDir, 'run_1700000100000_ext', ['ext'], 1_700_000_100_000)
      const reconciled = store.reconcile()
      assert.deepEqual(reconciled, {
        count: 6,
        latestRunId: 'run_1700000100000_ext',
        prefixHashes: ['ext'],
      })
      assert.equal(new RunTraceStore(dir).count(), 6)

      // Case 4: External deletion of latest trace & full directory removal/recreation
      sleepSync(12)
      unlinkSync(join(store.tracesDir, 'run_1700000100000_ext.json'))
      assert.equal(store.latestRunId(), 'run_1700000099000_zz')
      assert.equal(store.count(), 5)

      rmSync(store.tracesDir, { recursive: true, force: true })
      assert.deepEqual(store.latestPrefixHashes(), [])
      assert.equal(store.latest(), undefined)
      assert.equal(store.count(), 0)

      writeRawTraceFile(store.tracesDir, 'run_1700000500000_reborn', ['reborn'], 1_700_000_500_000)
      assert.deepEqual(store.latestPrefixHashes(), ['reborn'])
      assert.equal(store.count(), 1)
    })
  })

  it('canonicalizes JSON-equivalent payloads (Date/undefined/toJSON) and isolates post-commit pointer failures', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      const recorded = store.record(
        makeTraceInput({
          runId: 'run_1700000001000_json',
          prefixHashes: ['h_json'],
          rawStream: [
            new Date('2026-12-10T08:00:00.000Z'),
            {
              present: 'yes',
              omitted: undefined,
              custom: {
                secret: 123,
                toJSON() {
                  return { serialized: true }
                },
              },
            },
          ],
        }),
      )

      const hotLatest = store.latest()!
      const hotGet = store.get('run_1700000001000_json')!
      const coldRestarted = new RunTraceStore(dir).latest()!

      assert.deepStrictEqual(recorded, coldRestarted)
      assert.deepStrictEqual(hotLatest, coldRestarted)
      assert.deepStrictEqual(hotGet, coldRestarted)
      assert.deepStrictEqual(coldRestarted.response.rawStream, [
        '2026-12-10T08:00:00.000Z',
        { present: 'yes', custom: { serialized: true } },
      ])

      // Non-serializable payload fails BEFORE touching disk
      const circular: Record<string, unknown> = {}
      circular['self'] = circular
      assert.throws(() =>
        store.record(
          makeTraceInput({
            runId: 'run_1700000002000_bad',
            rawStream: [circular],
          }),
        ),
      )
      assert.equal(fs.existsSync(join(store.tracesDir, 'run_1700000002000_bad.json')), false)

      // Post-commit pointer write failure must NOT mask an already committed trace
      const origRename = fs.renameSync.bind(fs)
      const renameSpy = mock.method(fs, 'renameSync', (oldPath: fs.PathLike, newPath: fs.PathLike) => {
        if (String(newPath).endsWith('latest.meta')) {
          throw Object.assign(new Error('EIO: simulated pointer write failure'), { code: 'EIO' })
        }
        return origRename(oldPath, newPath)
      })
      try {
        const committed = store.record(
          makeTraceInput({ runId: 'run_1700000003000_ok', prefixHashes: ['h_ok'] }),
        )
        assert.equal(committed.runId, 'run_1700000003000_ok')
      } finally {
        renameSpy.mock.restore()
      }

      // Next read heals cleanly from disk
      assert.equal(store.latestRunId(), 'run_1700000003000_ok')
      assert.deepEqual(store.latestPrefixHashes(), ['h_ok'])
      assert.equal(store.count(), 2)
    })
  })

  it('invalidates cached latest file when ctimeNs advances even if size and mtimeNs are preserved', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      const runId = 'run_1700000001000_ctime'
      store.record(makeTraceInput({ runId, prefixHashes: ['hash_aaaa'] }))

      const filePath = join(store.tracesDir, `${runId}.json`)
      // Pin mtime/atime to an exact integer second so Number precision cannot drift nanosecond bits
      const pinnedSec = 1_700_000_000
      fs.utimesSync(filePath, pinnedSec, pinnedSec)
      store.reconcile()
      assert.deepEqual(store.latestPrefixHashes(), ['hash_aaaa'])
      assert.equal(store.latest()?.request.prefixHashes[0], 'hash_aaaa')

      const statBefore = fs.statSync(filePath, { bigint: true })
      const rawBefore = fs.readFileSync(filePath, 'utf8')
      const rawAfter = rawBefore.replace('hash_aaaa', 'hash_bbbb')
      assert.equal(Buffer.byteLength(rawAfter), Buffer.byteLength(rawBefore))

      // Wait past one coarse clock tick, overwrite in-place with identical byte size,
      // and restore the exact pinned mtime so ONLY ctimeNs changes.
      sleepSync(12)
      writeFileSync(filePath, rawAfter, 'utf8')
      fs.utimesSync(filePath, pinnedSec, pinnedSec)

      const statAfter = fs.statSync(filePath, { bigint: true })
      assert.equal(statAfter.dev, statBefore.dev)
      assert.equal(statAfter.ino, statBefore.ino)
      assert.equal(statAfter.size, statBefore.size)
      assert.equal(statAfter.mtimeNs, statBefore.mtimeNs)
      assert.notEqual(statAfter.ctimeNs, statBefore.ctimeNs)

      // Both hot reads and get() must detect ctimeNs change and return updated content
      assert.deepEqual(store.latestPrefixHashes(), ['hash_bbbb'])
      assert.deepEqual(store.latest()?.request.prefixHashes, ['hash_bbbb'])
      assert.deepEqual(store.get(runId)?.request.prefixHashes, ['hash_bbbb'])
    })
  })

  it('recovers cleanly from corrupted/outdated pointer files, missing pointer, and stale dead-PID lockfiles', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      store.record(makeTraceInput({ runId: 'run_1700000001000_a', prefixHashes: ['h1'] }))
      store.record(makeTraceInput({ runId: 'run_1700000002000_b', prefixHashes: ['h1', 'h2'] }))

      const metaPath = join(store.tracesDir, '.meta', 'latest.meta')
      const lockPath = join(store.tracesDir, '.meta', 'write.lock')
      const corruptPayloads = [
        '{not valid json',
        '',
        JSON.stringify({ version: 99, generation: 1, count: 2 }),
        // Missing generation / ctimeNs (old schema) must trigger self-heal
        JSON.stringify({
          version: 1,
          dir: { dev: '1', ino: '1', mtimeNs: '1', ctimeNs: '1' },
          count: 2,
          latestFile: 'run_1700000002000_b.json',
          latestRunId: 'run_1700000002000_b',
          latestFileSig: { ino: '1', size: '1', mtimeNs: '1' },
          prefixHashes: ['stale'],
        }),
        JSON.stringify({
          version: 1,
          generation: 1,
          dir: { dev: '1', ino: '1', mtimeNs: '1', ctimeNs: '1' },
          count: 2,
          latestFile: 'nonexistent.json',
          latestRunId: 'nonexistent',
          latestFileSig: { dev: '1', ino: '1', size: '1', mtimeNs: '1', ctimeNs: '1' },
          prefixHashes: ['stale'],
        }),
      ]

      for (const payload of corruptPayloads) {
        writeFileSync(metaPath, payload, 'utf8')
        const fresh = new RunTraceStore(dir)
        assert.deepEqual(fresh.latestPrefixHashes(), ['h1', 'h2'])
        assert.equal(fresh.count(), 2)

        const readdirSpy = mock.method(fs, 'readdirSync')
        try {
          assert.deepEqual(fresh.latestPrefixHashes(), ['h1', 'h2'])
          assert.equal(fresh.count(), 2)
          assert.equal(readdirSpy.mock.calls.length, 0)
        } finally {
          readdirSpy.mock.restore()
        }
      }

      // Missing pointer file heals cleanly
      unlinkSync(metaPath)
      assert.deepEqual(store.latestPrefixHashes(), ['h1', 'h2'])
      assert.equal(store.count(), 2)
      assert.equal(fs.existsSync(metaPath), true)

      // Stale lockfile from a dead PID is reclaimed automatically without hanging
      writeFileSync(lockPath, JSON.stringify({ pid: 999_999_999, token: 'dead', createdAt: Date.now() - 5000 }), 'utf8')
      const pastSec = (Date.now() - 5000) / 1000
      fs.utimesSync(lockPath, pastSec, pastSec)
      store.record(makeTraceInput({ runId: 'run_1700000003000_c', prefixHashes: ['h1', 'h2', 'h3'] }))
      assert.equal(store.count(), 3)
      assert.deepEqual(store.latestPrefixHashes(), ['h1', 'h2', 'h3'])
      assert.equal(fs.existsSync(lockPath), false)
    })
  })

  it('preserves lexicographical latest semantics for out-of-order runIds and isolates returned values', () => {
    withTempDir((dir) => {
      const store = new RunTraceStore(dir)
      const r2 = store.record(makeTraceInput({ runId: 'run_2000_b', startedAt: 2000, prefixHashes: ['h2'] }))
      const r1 = store.record(makeTraceInput({ runId: 'run_1000_a', startedAt: 1000, prefixHashes: ['h1'] }))

      assert.equal(r1.runId, 'run_1000_a')
      assert.equal(r2.runId, 'run_2000_b')
      assert.equal(store.latest()?.runId, 'run_2000_b')
      assert.deepEqual(store.latestPrefixHashes(), ['h2'])
      assert.equal(store.count(), 2)
      assert.deepEqual(
        store.list().map((t) => t.runId),
        ['run_2000_b', 'run_1000_a'],
      )

      // Immutability & runId validation
      assert.throws(() => store.record(makeTraceInput({ runId: 'run_2000_b' })), /already exists; traces are immutable/)
      assert.throws(() => store.record(makeTraceInput({ runId: '.hidden' })), /Invalid RunTrace runId/)
      assert.throws(() => store.record(makeTraceInput({ runId: '../escape' })), /Invalid RunTrace runId/)

      // Defensive isolation against caller mutating returned values
      const hashes = store.latestPrefixHashes()
      hashes.push('mutated')
      assert.deepEqual(store.latestPrefixHashes(), ['h2'])

      const latestObj = store.latest()!
      latestObj.request.prefixHashes.push('mutated')
      assert.deepEqual(store.latest()?.request.prefixHashes, ['h2'])
      assert.deepEqual(store.get('run_2000_b')?.request.prefixHashes, ['h2'])
    })
  })

  it('degrades safely when metadata directory and lockfile are unwritable (read-only mount)', () => {
    withTempDir((dir) => {
      const tracesDir = join(dir, 'traces')
      writeRawTraceFile(tracesDir, 'run_1700000001000_ro', ['ro_hash'])

      const store = new RunTraceStore(dir)
      const eacces = Object.assign(new Error('EACCES: read-only'), { code: 'EACCES' })
      const mkdirSpy = mock.method(fs, 'mkdirSync', () => {
        throw eacces
      })
      try {
        assert.deepEqual(store.latestPrefixHashes(), ['ro_hash'])
        assert.equal(store.latest()?.runId, 'run_1700000001000_ro')
        assert.equal(store.count(), 1)
      } finally {
        mkdirSpy.mock.restore()
      }
    })
  })

  it('avoids directory scans and large JSON reads on hot paths with 320+ traces', () => {
    withTempDir((dir) => {
      const total = 320
      const largePayload = 'x'.repeat(8192)
      const store = new RunTraceStore(dir)

      const readdirSpy = mock.method(fs, 'readdirSync')
      const readFileSpy = mock.method(fs, 'readFileSync')
      try {
        // First record verifies initial directory once (never blindly assumes count=1);
        // remaining 319 incremental records perform ZERO directory scans.
        for (let i = 0; i < total; i++) {
          const startedAt = 1_700_000_000_000 + i
          const runId = `run_${String(startedAt)}_${String(i).padStart(4, '0')}`
          store.record(
            makeTraceInput({
              runId,
              startedAt,
              prefixHashes: ['h_0', `h_${i}`],
              payloadText: largePayload,
            }),
          )
        }
        assert.equal(readdirSpy.mock.calls.length, 1)

        // Hot-path reads immediately after recording perform ZERO directory scans & ZERO file reads
        readdirSpy.mock.resetCalls()
        readFileSpy.mock.resetCalls()
        const expectedLatestId = `run_${1_700_000_000_000 + total - 1}_${String(total - 1).padStart(4, '0')}`
        for (let i = 0; i < 50; i++) {
          assert.deepEqual(store.latestPrefixHashes(), ['h_0', `h_${total - 1}`])
        }
        for (let i = 0; i < 20; i++) {
          assert.equal(store.count(), total)
        }
        for (let i = 0; i < 10; i++) {
          assert.equal(store.latest()?.runId, expectedLatestId)
        }
        for (let i = 0; i < 5; i++) {
          assert.equal(store.list(1).length, 1)
        }
        assert.equal(readdirSpy.mock.calls.length, 0)
        assert.equal(readFileSpy.mock.calls.length, 0)

        // Fresh instance after restart performs ZERO directory scans & ZERO trace JSON reads for prefixHashes/count
        const restarted = new RunTraceStore(dir)
        readdirSpy.mock.resetCalls()
        readFileSpy.mock.resetCalls()
        for (let i = 0; i < 50; i++) {
          assert.deepEqual(restarted.latestPrefixHashes(), ['h_0', `h_${total - 1}`])
        }
        assert.equal(restarted.count(), total)
        assert.equal(readdirSpy.mock.calls.length, 0)
        const jsonReads = readFileSpy.mock.calls
          .map((c) => String(c.arguments[0]))
          .filter((p) => p.endsWith('.json'))
        assert.equal(jsonReads.length, 0)
        assert.equal(readFileSpy.mock.calls.length, 1)
      } finally {
        readdirSpy.mock.restore()
        readFileSpy.mock.restore()
      }

      // Remove pointer to simulate opening a 320-trace legacy directory cold
      rmSync(join(store.tracesDir, '.meta'), { recursive: true, force: true })
      const legacyStore = new RunTraceStore(dir)
      const legacyReaddirSpy = mock.method(fs, 'readdirSync')
      const legacyReadFileSpy = mock.method(fs, 'readFileSync')
      try {
        assert.deepEqual(legacyStore.latestPrefixHashes(), ['h_0', `h_${total - 1}`])
        assert.equal(legacyStore.count(), total)
        assert.equal(legacyReaddirSpy.mock.calls.length, 1)
        const jsonReads = legacyReadFileSpy.mock.calls
          .map((c) => String(c.arguments[0]))
          .filter((p) => p.endsWith('.json'))
        assert.equal(jsonReads.length, 1)

        // Subsequent calls stay at zero scans and zero reads
        legacyReaddirSpy.mock.resetCalls()
        legacyReadFileSpy.mock.resetCalls()
        for (let i = 0; i < 20; i++) {
          assert.deepEqual(legacyStore.latestPrefixHashes(), ['h_0', `h_${total - 1}`])
          assert.equal(legacyStore.count(), total)
        }
        assert.equal(legacyReaddirSpy.mock.calls.length, 0)
        assert.equal(legacyReadFileSpy.mock.calls.length, 0)
      } finally {
        legacyReaddirSpy.mock.restore()
        legacyReadFileSpy.mock.restore()
      }
    })
  })
})
