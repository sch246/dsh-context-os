import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import YAML from 'yaml'
import {
  CONTEXT_GRAPH_VERSION,
  ContextConflictError,
  ContextValidationError,
  ContextWorkspaceStore,
  SqliteConflictError,
  SqliteContextBackend,
  allocateSlotId,
  computeMinNextSlotSeq,
  diffKvPrefix,
  importYamlWorkspaceToSqlite,
  ingestModelStep,
  validateWorkspaceGraph,
  type ContextOp,
  type ContextWorkspaceGraph,
  type LoadedNodeContent,
} from '../src/index.ts'

function withTempDir<T>(prefix: string, fn: (dir: string) => T): T {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  try {
    return fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function createLegacyYamlWorkspace(dir: string): { yamlPath: string; userBodyRel: string } {
  mkdirSync(join(dir, 'nodes'), { recursive: true })
  const now = 1700000000000
  const userBodyRel = 'nodes/n_legacy_u.md'
  writeFileSync(join(dir, userBodyRel), 'legacy yaml backup user content', 'utf8')
  const graph = {
    version: 1,
    id: 'ws_legacy_p0',
    title: 'Legacy P0 Workspace',
    revision: 1,
    activeCursor: { kind: 'placement', placementId: 'p_legacy_u' },
    nodes: {
      n_legacy_u: {
        id: 'n_legacy_u',
        kind: 'user',
        title: 'Legacy User',
        bodyFile: userBodyRel,
        createdAt: now,
        updatedAt: now,
      },
    },
    placements: {
      p_legacy_u: {
        id: 'p_legacy_u',
        nodeId: 'n_legacy_u',
        parentId: null,
        createdAt: now,
      },
    },
    slices: {},
  }
  const yamlPath = join(dir, 'graph.yaml')
  writeFileSync(yamlPath, YAML.stringify(graph), 'utf8')
  return { yamlPath, userBodyRel }
}

describe('R3 P0/P1/P2 Hardening Verification Suite', () => {
  it('P0-1: protects concurrent in-flight pre-written files, YAML rollback backup files, and user sidecar files from GC', () => {
    withTempDir('dsh-p0-1-gc-', (dir) => {
      const { userBodyRel } = createLegacyYamlWorkspace(dir)
      // Place a non-internal user sidecar file in nodes/
      const userSidecar = join(dir, 'nodes/user-notes.txt')
      writeFileSync(userSidecar, 'user sidecar must never be swept', 'utf8')

      const storeA = ContextWorkspaceStore.open(dir)
      const backendB = SqliteContextBackend.open(dir)
      let survivedDuringStoreACommit = false
      let observedPrewrittenFileB = ''
      try {
        // Store A edits n_legacy_u once -> rev 2 (allocates new versioned fileV2)
        storeA.applyOp({ type: 'node.edit', nodeId: 'n_legacy_u', text: 'rev2 from A' })
        const fileV2 = storeA.getGraph().nodes.n_legacy_u!.bodyFile!
        assert.notEqual(fileV2, userBodyRel)

        // Barrier test: Connection B reads rev 2 and pre-writes its rev 3 file BEFORE BEGIN IMMEDIATE.
        // While B is paused right before BEGIN IMMEDIATE, Store A commits a rev 2 -> rev 3 edit or runs targeted GC!
        // Even if Store A's commit/GC runs while B's newly pre-written file is sitting unreferenced in nodes/,
        // A MUST NOT delete B's newly pre-written file!
        const snapB = backendB.loadGraph()
        assert.equal(snapB.revision, 2)
        const nextB = structuredClone(snapB)
        nextB.revision = 3
        const bodiesB = new Map<string, LoadedNodeContent>([['n_legacy_u', { text: 'rev3 from B' }]])

        backendB.commitGraph(snapB, nextB, bodiesB, {
          beforeCommitTx: (createdFiles) => {
            assert.equal(createdFiles.length, 1)
            observedPrewrittenFileB = createdFiles[0]!
            assert.equal(existsSync(observedPrewrittenFileB), true)
            // Store A commits rev 2 -> rev 3 and runs targeted reclaim while B's in-flight file sits on disk
            storeA.applyOp({ type: 'node.create', kind: 'note', title: 'Sidecar Check', text: 'temp' }, { recordUndo: false })
            survivedDuringStoreACommit = existsSync(observedPrewrittenFileB)
          },
        })
        assert.fail('expected CAS conflict on B because storeA advanced revision to 3 during barrier')
      } catch (err) {
        assert.ok(err instanceof SqliteConflictError)
        assert.equal(survivedDuringStoreACommit, true, 'Store A commit/GC must NEVER delete B in-flight file')
        assert.equal(existsSync(observedPrewrittenFileB), false, 'B CAS rollback must clean up its own uncommitted file')
      } finally {
        backendB.close()
      }

      // Now test the exact opposite order: A is doing post-commit cleanup after committing rev 3,
      // while B (reading rev 3) pre-writes rev 4 and commits rev 4!
      const backendA = SqliteContextBackend.open(dir)
      const backendB2 = SqliteContextBackend.open(dir)
      try {
        const snap3 = backendB2.loadGraph()
        const next4 = structuredClone(snap3)
        next4.revision = snap3.revision + 1
        let fileB4 = ''
        backendB2.commitGraph(snap3, next4, new Map([['n_legacy_u', { text: 'rev4 from B' }]]), {
          beforeCommitTx: (created) => {
            fileB4 = created[0]!
            assert.equal(existsSync(fileB4), true)
            // Connection A runs targeted reclaim on its own older file while B's fileB4 is in-flight!
            backendA.reclaimObsoleteBodyFiles([userBodyRel])
            assert.equal(existsSync(fileB4), true, 'A targeted reclaim must NEVER delete B in-flight file')
          },
        })
        assert.equal(existsSync(fileB4), true, 'B committed file must exist after CAS success')
        assert.equal(backendB2.readNodeBody('n_legacy_u', { syncExternal: false })?.text, 'rev4 from B')

        // Verify YAML rollback backup bodyFile & user sidecar survive BOTH targeted reclaim AND explicit offline GC!
        const gcRemoved = storeA.gcUnreferencedFiles()
        assert.equal(existsSync(join(dir, userBodyRel)), true, 'YAML backup bodyFile must survive explicit offline GC')
        assert.equal(existsSync(userSidecar), true, 'user sidecar file in nodes/ must survive explicit offline GC')
        assert.equal(gcRemoved.includes(userBodyRel), false)
        assert.equal(gcRemoved.includes('nodes/user-notes.txt'), false)
      } finally {
        backendA.close()
        backendB2.close()
        storeA.close()
      }
    })
  })

  it('Standards #4: create() is no-clobber, commitGraph enforces CAS & monotonic revision, and BEGIN IMMEDIATE lock failure cleans up pre-written files', () => {
    withTempDir('dsh-std4-cas-', (dir) => {
      const now = Date.now()
      const initGraph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_std4',
        title: 'Standards 4',
        revision: 1,
        nextSlotSeq: 2,
        activeCursor: { kind: 'placement', placementId: 'p1' },
        nodes: {
          n1: { id: 'n1', kind: 'user', title: 'U1', bodyFile: 'nodes/n1.md', createdAt: now, updatedAt: now },
        },
        placements: {
          p1: { id: 'p1', nodeId: 'n1', parentId: null, slotId: 'c1', createdAt: now },
        },
        slices: {},
      }
      const backend = SqliteContextBackend.create(dir, initGraph, new Map([['n1', { text: 'v1' }]]))
      try {
        // 1. SqliteContextBackend.create() MUST reject overwriting an existing DB
        assert.throws(
          () => SqliteContextBackend.create(dir, initGraph, new Map([['n1', { text: 'clobber' }]])),
          (err: unknown) => (err as NodeJS.ErrnoException)?.code === 'EEXIST',
        )
        assert.equal(backend.readNodeBody('n1', { syncExternal: false })?.text, 'v1')

        // 2. commitGraph(null, ...) on an already-initialized DB MUST reject with SqliteConflictError
        const g1 = backend.loadGraph()
        const g2 = structuredClone(g1)
        g2.revision = 2
        assert.throws(
          () => backend.commitGraph(null, g2, new Map([['n1', { text: 'bypass' }]])),
          SqliteConflictError,
        )

        // 3. Non-increasing revision (equal or lower) MUST be rejected
        const gEqual = structuredClone(g1)
        gEqual.revision = 1
        assert.throws(
          () => backend.commitGraph(g1, gEqual, new Map([['n1', { text: 'equal rev' }]])),
          ContextValidationError,
        )
        const gLower = structuredClone(g1)
        gLower.revision = 0
        assert.throws(
          () => backend.commitGraph(g1, gLower, new Map([['n1', { text: 'lower rev' }]])),
          ContextValidationError,
        )

        // 4. Failure before/at BEGIN IMMEDIATE (e.g. lock timeout / pre-tx failure) MUST unlink newly pre-written body files!
        const filesBefore = new Set(readdirSync(join(dir, 'nodes')))
        const gBusy = structuredClone(g1)
        gBusy.revision = 2
        // Hold an exclusive write lock on a second raw SQLite connection with busy_timeout=0 on backend?
        // First verify deterministic barrier error right before BEGIN IMMEDIATE cleans up newlyCreatedFiles
        let createdDuringFailedTx = ''
        assert.throws(() => {
          backend.commitGraph(g1, gBusy, new Map([['n1', { text: 'v2-will-fail-lock' }]]), {
            beforeCommitTx: (created) => {
              assert.equal(created.length, 1)
              createdDuringFailedTx = created[0]!
              assert.equal(existsSync(createdDuringFailedTx), true)
              throw new Error('SIMULATED_BEGIN_IMMEDIATE_BUSY')
            },
          })
        }, /SIMULATED_BEGIN_IMMEDIATE_BUSY/)
        assert.equal(existsSync(createdDuringFailedTx), false, 'pre-written file must be cleaned up on pre-tx/BEGIN IMMEDIATE error')
        assert.deepEqual(new Set(readdirSync(join(dir, 'nodes'))), filesBefore)
      } finally {
        backend.close()
      }
    })
  })

  it('P0-2: concurrent YAML->SQLite migration uses single-winner atomic linkSync, preserves winner WAL/data, and never overwrites corrupt/future DBs', () => {
    withTempDir('dsh-p0-2-import-', (dir) => {
      createLegacyYamlWorkspace(dir)
      const targetDbPath = SqliteContextBackend.getDbPath(dir)
      let winnerStore: ContextWorkspaceStore | undefined

      try {
        // Importer B stages first, then pauses right before linkSync while Winner A publishes AND commits a new edit!
        const loserRes = importYamlWorkspaceToSqlite(dir, {
          beforeAtomicPublish: () => {
            const winnerRes = importYamlWorkspaceToSqlite(dir)
            assert.equal(winnerRes.alreadyImported, false)
            // Winner opens DB (creates active WAL/SHM) and commits a brand-new node!
            winnerStore = ContextWorkspaceStore.open(dir)
            const newId = winnerStore.applyOp({
              type: 'node.create',
              kind: 'assistant',
              title: 'Winner Reply',
              text: 'WINNER_COMMIT_MUST_SURVIVE',
            }).createdId!
            winnerStore.applyOp({ type: 'placement.append', nodeId: newId })
          },
        })

        // Loser B MUST detect EEXIST, discard its staging file, NOT delete A's WAL/SHM, and return winner's DB!
        assert.equal(loserRes.alreadyImported, true)
        const leftovers = readdirSync(dir).filter((f) => f.includes('.importing.'))
        assert.deepEqual(leftovers, [], 'loser staging files must be cleaned up in finally')

        // Both winner and a fresh opener MUST see WINNER_COMMIT_MUST_SURVIVE!
        const fresh = ContextWorkspaceStore.open(dir)
        try {
          const texts = fresh.materialize().messages.map((m) => m.content)
          assert.ok(texts.includes('WINNER_COMMIT_MUST_SURVIVE'), 'winner committed data must survive concurrent loser import')
        } finally {
          fresh.close()
        }
      } finally {
        winnerStore?.close()
      }

      // Unsupported future schema_version DB must be rejected cleanly without overwriting!
      const rawDb = new DatabaseSync(targetDbPath)
      rawDb.exec('UPDATE workspace_meta SET schema_version = 99 WHERE singleton = 1')
      rawDb.close()
      assert.throws(() => importYamlWorkspaceToSqlite(dir), ContextValidationError)
      assert.throws(() => ContextWorkspaceStore.open(dir), ContextValidationError)
      const verifyDb = new DatabaseSync(targetDbPath, { readOnly: true })
      const ver = (verifyDb.prepare('SELECT schema_version FROM workspace_meta WHERE singleton = 1').get() as { schema_version: number }).schema_version
      verifyDb.close()
      assert.equal(ver, 99, 'unsupported future schema DB must NOT be overwritten')
    })
  })

  it('P0-3: preserves immutable native assistantBlocks replay anchor (including interleaved & empty/redacted thinking) and strips on edit', () => {
    withTempDir('dsh-p0-3-blocks-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'AssistantBlocks Replay' })
      try {
        const interleavedBlocks = [
          { type: 'thinking', thinking: 'step thought', signature: 'anth_sig_1' },
          { type: 'text', text: 'First chunk.' },
          { type: 'tool-call', id: 'call_a', name: 'read', input: { path: 'a.ts' } },
          { type: 'text', text: 'Second chunk.' },
          { type: 'tool-call', id: 'call_b', name: 'read', input: { path: 'b.ts' } },
        ]
        const replayState = { provider: 'anthropic', version: 1 }

        const atoms = ingestModelStep({
          turn: 1,
          step: 1,
          stepId: 'step_interleaved',
          reasoning: 'step thought',
          assistantText: 'First chunk.\nSecond chunk.',
          toolCalls: [
            { callId: 'call_a', name: 'read', arguments: '{"path":"a.ts"}' },
            { callId: 'call_b', name: 'read', arguments: '{"path":"b.ts"}' },
          ],
          toolResults: [
            { callId: 'call_a', name: 'read', content: 'content A' },
            { callId: 'call_b', name: 'read', content: 'content B' },
          ],
          replayState,
          assistantBlocks: interleavedBlocks,
        })

        assert.equal(atoms.length, 4)
        assert.deepEqual(atoms[0]!.contentBlocks, interleavedBlocks)
        assert.equal(atoms[1]!.contentBlocks, undefined)

        const ops: ContextOp[] = []
        const atomIds: string[] = []
        for (let i = 0; i < atoms.length; i += 1) {
          const spec = atoms[i]!
          const nid = `n_int_${i}`
          atomIds.push(nid)
          ops.push({
            type: 'node.create',
            id: nid,
            kind: spec.kind,
            title: spec.title,
            stepId: spec.stepId,
            ...(spec.text !== undefined ? { text: spec.text } : {}),
            ...(spec.toolPair !== undefined ? { toolPair: spec.toolPair } : {}),
            ...(spec.replayState !== undefined ? { replayState: spec.replayState } : {}),
            ...(spec.replayStateContentHash !== undefined ? { replayStateContentHash: spec.replayStateContentHash } : {}),
            ...(spec.contentBlocks !== undefined ? { contentBlocks: spec.contentBlocks } : {}),
          })
          ops.push({ type: 'placement.append', nodeId: nid })
        }
        store.applyOps(ops)

        // Materialize emits exact immutable contentBlocks alongside valid replayState
        const mat1 = store.materialize()
        assert.equal(mat1.messages[0]?.role, 'assistant')
        if (mat1.messages[0]?.role === 'assistant') {
          assert.deepEqual(mat1.messages[0].replayState, replayState)
          assert.deepEqual(mat1.messages[0].contentBlocks, interleavedBlocks)
        }

        // Editing ONLY tool_result preserves BOTH replayState AND contentBlocks!
        store.applyOp({
          type: 'tool.rewriteResult',
          nodeId: atomIds[2]!,
          callId: 'call_a',
          content: '[pruned A]',
          pruned: true,
        })
        const matAfterPrune = store.materialize()
        if (matAfterPrune.messages[0]?.role === 'assistant') {
          assert.deepEqual(matAfterPrune.messages[0].replayState, replayState)
          assert.deepEqual(matAfterPrune.messages[0].contentBlocks, interleavedBlocks)
        }

        // Editing assistant text strips BOTH replayState AND contentBlocks!
        store.applyOp({ type: 'node.edit', nodeId: atomIds[1]!, text: 'Edited assistant text' })
        const matAfterEdit = store.materialize()
        if (matAfterEdit.messages[0]?.role === 'assistant') {
          assert.equal(matAfterEdit.messages[0].replayState, undefined)
          assert.equal(matAfterEdit.messages[0].contentBlocks, undefined)
        }

        // Empty/redacted thinking only (atoms would otherwise be empty) -> produces 1 reasoning atom with text:''
        const redactedBlocks = [{ type: 'redacted_thinking', data: 'opaque_encrypted_blob' }]
        const redactedAtoms = ingestModelStep({
          turn: 2,
          step: 1,
          stepId: 'step_redacted_only',
          replayState: { provider: 'anthropic', redacted: true },
          assistantBlocks: redactedBlocks,
        })
        assert.equal(redactedAtoms.length, 1)
        assert.equal(redactedAtoms[0]!.kind, 'reasoning')
        assert.equal(redactedAtoms[0]!.text, '')
        assert.deepEqual(redactedAtoms[0]!.contentBlocks, redactedBlocks)

        const rId = store.applyOp({
          type: 'node.create',
          kind: redactedAtoms[0]!.kind,
          title: redactedAtoms[0]!.title,
          stepId: redactedAtoms[0]!.stepId,
          text: redactedAtoms[0]!.text ?? '',
          replayState: redactedAtoms[0]!.replayState,
          replayStateContentHash: redactedAtoms[0]!.replayStateContentHash!,
          contentBlocks: redactedAtoms[0]!.contentBlocks!,
        }).createdId!
        const pR = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: null,
          nodeId: rId,
          moveCursor: true,
        }).createdId!

        // Reopen from SQLite to confirm persistence round-trip
        store.close()
        const reopened = ContextWorkspaceStore.open(dir)
        try {
          const matRedacted = reopened.materialize({ cursor: { kind: 'placement', placementId: pR } })
          assert.equal(matRedacted.messages.length, 1)
          assert.equal(matRedacted.messages[0]?.role, 'assistant')
          if (matRedacted.messages[0]?.role === 'assistant') {
            assert.deepEqual(matRedacted.messages[0].replayState, { provider: 'anthropic', redacted: true })
            assert.deepEqual(matRedacted.messages[0].contentBlocks, redactedBlocks)
          }
        } finally {
          reopened.close()
        }
      } finally {
        store.close()
      }
    })
  })

  it('P0-4: guards step occurrence boundaries on [G, G] and enforces whole-chain unique callId with conflict-copy downgrade', () => {
    withTempDir('dsh-p0-4-dup-step-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Duplicate Step Safety' })
      try {
        const blocks = [
          { type: 'thinking', thinking: 'think' },
          { type: 'text', text: 'calling tool' },
          { type: 'tool-call', id: 'call_1', name: 'read', input: {} },
        ]
        const atoms = ingestModelStep({
          turn: 1,
          step: 1,
          stepId: 'step_dup',
          reasoning: 'think',
          assistantText: 'calling tool',
          toolCalls: [{ callId: 'call_1', name: 'read', arguments: '{}' }],
          toolResults: [{ callId: 'call_1', name: 'read', content: 'result_ok' }],
          toolEventMeta: {
            call_1: {
              contentBlocks: [
                { type: 'text', text: 'result_ok' },
                { type: 'image', mediaType: 'image/png', data: 'iVBORw0KGgo=' },
              ],
            },
          },
          replayState: { sig: 'orig_sig_1' },
          assistantBlocks: blocks,
        })

        const atomIds: string[] = []
        for (const spec of atoms) {
          const id = store.applyOp({
            type: 'node.create',
            kind: spec.kind,
            title: spec.title,
            stepId: spec.stepId,
            ...(spec.text !== undefined ? { text: spec.text } : {}),
            ...(spec.toolPair !== undefined ? { toolPair: spec.toolPair } : {}),
            ...(spec.replayState !== undefined ? { replayState: spec.replayState } : {}),
            ...(spec.replayStateContentHash !== undefined ? { replayStateContentHash: spec.replayStateContentHash } : {}),
            ...(spec.contentBlocks !== undefined ? { contentBlocks: spec.contentBlocks } : {}),
            ...(spec.toolMeta !== undefined ? { toolMeta: spec.toolMeta } : {}),
          }).createdId!
          atomIds.push(id)
        }

        const containerId = store.applyOp({
          type: 'node.create',
          kind: 'container',
          title: 'Step Group G',
          children: atomIds,
        }).createdId!

        // Slice [G, G] -> adjacent duplicate of the same step!
        const sliceId = store.applyOp({
          type: 'slice.create',
          title: 'Dup Slice',
          nodeIds: [containerId, containerId],
          activate: true,
        }).createdId!

        const mat = store.materialize({ cursor: { kind: 'slice', sliceId } })
        // MUST emit TWO separate [assistant, tool] pairs (4 messages total), NOT [assistant(2 calls), tool, tool]!
        assert.equal(mat.messages.length, 4)
        assert.deepEqual(
          mat.messages.map((m) => m.role),
          ['assistant', 'tool', 'assistant', 'tool'],
        )

        const firstAsst = mat.messages[0]!
        const firstTool = mat.messages[1]!
        const secondAsst = mat.messages[2]!
        const secondTool = mat.messages[3]!

        // First occurrence keeps original call_1, replayState, AND contentBlocks completely untouched!
        assert.equal(firstAsst.role, 'assistant')
        if (firstAsst.role === 'assistant') {
          assert.deepEqual(firstAsst.toolCalls?.map((c) => c.callId), ['call_1'])
          assert.deepEqual(firstAsst.replayState, { sig: 'orig_sig_1' })
          assert.deepEqual(firstAsst.contentBlocks, blocks)
        }
        assert.equal(firstTool.role, 'tool')
        if (firstTool.role === 'tool') {
          assert.equal(firstTool.callId, 'call_1')
          assert.equal(firstTool.originalCallId, undefined)
        }

        // Second occurrence has deterministic renamed callId (`call_1__dup2`), exposes originalCallId (`call_1`),
        // and strips replayState/contentBlocks!
        assert.equal(secondAsst.role, 'assistant')
        if (secondAsst.role === 'assistant') {
          assert.deepEqual(secondAsst.toolCalls?.map((c) => c.callId), ['call_1__dup2'])
          assert.equal(secondAsst.replayState, undefined)
          assert.equal(secondAsst.contentBlocks, undefined)
        }
        assert.equal(secondTool.role, 'tool')
        if (secondTool.role === 'tool') {
          assert.equal(secondTool.callId, 'call_1__dup2')
          assert.equal(secondTool.originalCallId, 'call_1')
        }
        // Rich tool contentBlocks (image) are resolved via originalCallId for deduplicated tool messages
        assert.ok(mat.messageEstimatedTokens && mat.messageEstimatedTokens.length === 4)
        assert.equal(
          mat.messageEstimatedTokens[3],
          mat.messageEstimatedTokens[1],
          'deduplicated tool message must resolve rich contentBlocks via originalCallId',
        )
        assert.ok(mat.messageEstimatedTokens[3]! > 100, 'image block must contribute rich token estimate')
      } finally {
        store.close()
      }
    })
  })

  it('P1: diffKvPrefix accurately accounts for per-canonical-message tokens across merged atomic steps', () => {
    withTempDir('dsh-p1-kv-diff-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'KV Prefix Token Accounting' })
      try {
        const longAssistantText = 'A'.repeat(1026) // ~270 tokens
        const atoms = ingestModelStep({
          turn: 1,
          step: 1,
          stepId: 'step_kv',
          reasoning: 'ok', // ~1 token
          assistantText: longAssistantText, // ~270 tokens
          toolCalls: [{ callId: 'c1', name: 't', arguments: '{}' }],
          toolResults: [{ callId: 'c1', name: 't', content: 'ok' }],
          replayState: { sig: 'kv_sig' },
        })
        const ids: string[] = []
        for (const spec of atoms) {
          const id = store.applyOp({
            type: 'node.create',
            kind: spec.kind,
            title: spec.title,
            stepId: spec.stepId,
            ...(spec.text !== undefined ? { text: spec.text } : {}),
            ...(spec.toolPair !== undefined ? { toolPair: spec.toolPair } : {}),
            ...(spec.replayState !== undefined ? { replayState: spec.replayState } : {}),
            ...(spec.replayStateContentHash !== undefined ? { replayStateContentHash: spec.replayStateContentHash } : {}),
          }).createdId!
          ids.push(id)
          store.applyOp({ type: 'placement.append', nodeId: id })
        }

        const mat1 = store.materialize()
        // UI atomic items retain individual estimates (~[1, 270, 3])
        assert.equal(mat1.items.length, 3)
        assert.ok(mat1.items[0]!.estimatedTokens <= 2)
        assert.ok(mat1.items[1]!.estimatedTokens >= 260)

        // Full prefix match MUST report ~270+ reusableTokens (NOT 4!)
        const fullDiff = diffKvPrefix(mat1.prefixHashes, mat1)
        assert.equal(fullDiff.reusableMessages, 2)
        assert.equal(fullDiff.invalidatedFromIndex, null)
        assert.equal(fullDiff.invalidatedTokens, 0)
        assert.ok(fullDiff.reusableTokens >= 265, `expected >= 265 reusableTokens, got ${fullDiff.reusableTokens}`)

        // Edit ONLY tool_result -> message 0 (assistant) stays reused (~270+ tokens), message 1 (tool) is invalidated!
        store.applyOp({
          type: 'tool.rewriteResult',
          nodeId: ids[2]!,
          callId: 'c1',
          content: 'changed result',
        })
        const mat2 = store.materialize()
        const partialDiff = diffKvPrefix(mat1.prefixHashes, mat2)
        assert.equal(partialDiff.reusableMessages, 1)
        assert.equal(partialDiff.invalidatedFromIndex, 1)
        assert.ok(partialDiff.reusableTokens >= 265, `assistant half must remain reused, got ${partialDiff.reusableTokens}`)
        assert.ok(partialDiff.invalidatedTokens > 0 && partialDiff.invalidatedTokens < 20)
      } finally {
        store.close()
      }
    })
  })

  it('P1: reload() invalidates undoStack and redoStack on external DB revision or disk body changes (read-before-undo guard)', () => {
    withTempDir('dsh-p1-reload-undo-', (dir) => {
      const storeA = ContextWorkspaceStore.create(dir, { title: 'Reload Undo Guard' })
      const storeB = ContextWorkspaceStore.open(dir)
      try {
        const n1 = storeA.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'v1' }).createdId!
        storeA.applyOp({ type: 'placement.append', nodeId: n1 })
        storeA.applyOp({ type: 'node.edit', nodeId: n1, text: 'v2' })
        assert.equal(storeA.canUndo(), true)

        // Case 1: Store B commits an external revision -> Store A reads via getGraph() (triggers reload) -> undoStack cleared!
        storeB.applyOp({ type: 'node.edit', nodeId: n1, text: 'v3-from-B' })
        assert.equal(storeA.getGraph().revision, storeB.getGraph().revision)
        assert.equal(storeA.canUndo(), false, 'reload absorbing external DB revision must clear undoStack')
        assert.equal(storeA.undo(), false)
        assert.equal(storeA.materialize().messages[0]?.content, 'v3-from-B')

        // Case 2: Store A builds undo + redo history, then external Agent edits body file on disk -> A reads via search() -> stacks cleared!
        storeA.applyOp({ type: 'node.edit', nodeId: n1, text: 'v4-from-A' })
        storeA.applyOp({ type: 'node.edit', nodeId: n1, text: 'v5-from-A' })
        assert.equal(storeA.undo(), true) // back to v4-from-A, now BOTH canUndo and canRedo are true
        assert.equal(storeA.canUndo(), true)
        assert.equal(storeA.canRedo(), true)

        const filePath = storeA.getNodeFilePath(n1)!
        writeFileSync(filePath, 'EXTERNAL_AGENT_EDIT_999', 'utf8')

        // Read via search() before calling undo/redo
        const hits = storeA.search('EXTERNAL_AGENT_EDIT_999')
        assert.equal(hits.length, 1)
        assert.equal(storeA.canUndo(), false, 'search absorbing external edit must clear undoStack')
        assert.equal(storeA.canRedo(), false, 'search absorbing external edit must clear redoStack')
        assert.equal(storeA.undo(), false)
        assert.equal(storeA.redo(), false)
        assert.equal(storeA.materialize().messages[0]?.content, 'EXTERNAL_AGENT_EDIT_999')
      } finally {
        storeA.close()
        storeB.close()
      }
    })
  })

  it('P1: cold-open FTS freshness without revision bump, and hidden/omitted/orphan corrupt body isolation', () => {
    withTempDir('dsh-p1-cold-fts-isolation-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Cold FTS & Isolation' })
      const nActive = store.applyOp({ type: 'node.create', kind: 'user', title: 'Active', text: 'INITIAL_ACTIVE_TEXT' }).createdId!
      const pActive = store.applyOp({ type: 'placement.append', nodeId: nActive }).createdId!

      const nOmittedTool = store.applyOp({
        type: 'node.create',
        kind: 'tool-pair',
        title: 'Omitted Tool',
        toolPair: {
          call: { callId: 'c_omit', name: 'bash', arguments: '{}' },
          result: { callId: 'c_omit', name: 'bash', content: 'ok' },
        },
      }).createdId!
      const pOmitted = store.applyOp({ type: 'placement.append', nodeId: nOmittedTool }).createdId!
      store.applyOp({ type: 'placement.omit', placementId: pOmitted })

      const nSideTool = store.applyOp({
        type: 'node.create',
        kind: 'tool-pair',
        title: 'Side Branch Tool',
        toolPair: {
          call: { callId: 'c_side', name: 'bash', arguments: '{}' },
          result: { callId: 'c_side', name: 'bash', content: 'side ok' },
        },
      }).createdId!
      const pSide = store.applyOp({
        type: 'placement.branch',
        fromPlacementId: pActive,
        nodeId: nSideTool,
        moveCursor: false,
      }).createdId!

      const nOrphanTool = store.applyOp({
        type: 'node.create',
        kind: 'tool-pair',
        title: 'Orphan Tool',
        toolPair: {
          call: { callId: 'c_orphan', name: 'bash', arguments: '{}' },
          result: { callId: 'c_orphan', name: 'bash', content: 'orphan ok' },
        },
      }).createdId!

      const activeFile = store.getNodeFilePath(nActive)!
      const omittedToolFile = store.getNodeFilePath(nOmittedTool)!
      const sideToolFile = store.getNodeFilePath(nSideTool)!
      const orphanToolFile = store.getNodeFilePath(nOrphanTool)!
      const revBeforeClose = store.getGraph().revision
      store.close()

      // While closed:
      // 1. Externally edit active markdown file (cold-open FTS test)
      writeFileSync(activeFile, 'COLD_OPEN_FRESH_FTS_TOKEN', 'utf8')
      // 2. Corrupt ALL THREE hidden/omitted/side/orphan tool.json files!
      writeFileSync(omittedToolFile, '{CORRUPT_OMITTED', 'utf8')
      writeFileSync(sideToolFile, '{CORRUPT_SIDE', 'utf8')
      writeFileSync(orphanToolFile, '{CORRUPT_ORPHAN', 'utf8')

      // Cold open MUST SUCCEED despite corrupt hidden files!
      const reopened = ContextWorkspaceStore.open(dir)
      try {
        assert.equal(reopened.getGraph().revision, revBeforeClose)

        // Very first search() after cold open MUST immediately find COLD_OPEN_FRESH_FTS_TOKEN
        // AND MUST NOT bump workspace_meta.revision AND MUST NOT crash on corrupt hidden files!
        const hits = reopened.search('COLD_OPEN_FRESH_FTS_TOKEN')
        assert.equal(hits.length, 1)
        assert.equal(hits[0]?.nodeId, nActive)
        assert.equal(reopened.getGraph().revision, revBeforeClose, 'search() must not bump topology revision')

        // Active materialize() MUST succeed with zero hidden reads
        const readIds: string[] = []
        const mat = reopened.materialize({ onBodyFileRead: (id) => readIds.push(id) })
        assert.deepEqual(readIds, [nActive])
        assert.equal(mat.messages[0]?.content, 'COLD_OPEN_FRESH_FTS_TOKEN')

        // Main-chain mutation (applyOp) MUST succeed without touching corrupt hidden nodes!
        const nFollowup = reopened.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: 'Reply',
          text: 'Main chain keeps working!',
        }).createdId!
        reopened.applyOp({ type: 'placement.append', nodeId: nFollowup })
        assert.equal(reopened.materialize().messages.length, 2)

        // Directly reading a corrupt hidden node OR materializing the corrupt side branch MUST throw ContextValidationError
        assert.throws(() => reopened.getNodeBody(nSideTool), ContextValidationError)
        assert.throws(
          () => reopened.materialize({ cursor: { kind: 'placement', placementId: pSide } }),
          ContextValidationError,
        )

        // reconcileExternalFiles({ skipCorrupt: true }) reports all 3 corrupt hidden files without throwing
        const skipRes = reopened.reconcileExternalFiles({ skipCorrupt: true })
        assert.equal(skipRes.skippedCorrupt?.length, 3)
        const skippedIds = new Set(skipRes.skippedCorrupt?.map((s) => s.nodeId))
        assert.deepEqual(skippedIds, new Set([nOmittedTool, nSideTool, nOrphanTool]))
      } finally {
        reopened.close()
      }
    })
  })

  it('P1: supports explicit slotId preservation and strict ownership validation in slice.setItems, group.setChildren, and group.commitDraft', () => {
    withTempDir('dsh-p1-explicit-slots-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Explicit SlotId Preservation' })
      try {
        const gId = store.applyOp({ type: 'node.create', kind: 'user', title: 'G', text: 'G' }).createdId!
        const hId = store.applyOp({ type: 'node.create', kind: 'user', title: 'H', text: 'H' }).createdId!

        // 1. slice.setItems with [G@s1, G@s2] -> keep ONLY second occurrence s2!
        const sliceId = store.applyOp({
          type: 'slice.create',
          title: 'Dup Slice',
          nodeIds: [gId, gId],
        }).createdId!
        const [s1, s2] = store.getGraph().slices[sliceId]!.itemSlotIds!
        assert.ok(s1 && s2 && s1 !== s2)

        // Swap [G@s1, G@s2] -> [G@s2, G@s1]
        store.applyOp({
          type: 'slice.setItems',
          sliceId,
          nodeIds: [gId, gId],
          itemSlotIds: [s2, s1],
        })
        assert.deepEqual(store.getGraph().slices[sliceId]!.itemSlotIds, [s2, s1])

        // Keep ONLY s2 (previously index 0 would have greedily stolen s1)
        store.applyOp({
          type: 'slice.setItems',
          sliceId,
          nodeIds: [gId],
          itemSlotIds: [s2],
        })
        assert.deepEqual(store.getGraph().slices[sliceId]!.itemSlotIds, [s2])

        // 2. group.setChildren with [G@cA, G@cB] -> keep ONLY cB!
        const cId = store.applyOp({
          type: 'node.create',
          kind: 'container',
          title: 'Outer',
          children: [gId, gId],
        }).createdId!
        const pC = store.applyOp({ type: 'placement.append', nodeId: cId }).createdId!
        const [cA, cB] = store.getGraph().nodes[cId]!.childSlotIds!
        assert.ok(cA && cB && cA !== cB)

        // Reject cross-owner slotId (slice slot s2 passed into container cId!)
        assert.throws(
          () =>
            store.applyOp({
              type: 'group.setChildren',
              containerNodeId: cId,
              children: [gId],
              childSlotIds: [s2],
            }),
          ContextConflictError,
        )
        // Reject mismatched nodeId (cB belongs to gId, not hId)
        assert.throws(
          () =>
            store.applyOp({
              type: 'group.setChildren',
              containerNodeId: cId,
              children: [hId],
              childSlotIds: [cB],
            }),
          ContextConflictError,
        )
        // Reject duplicate explicit slotId
        assert.throws(
          () =>
            store.applyOp({
              type: 'group.setChildren',
              containerNodeId: cId,
              children: [gId, gId],
              childSlotIds: [cB, cB],
            }),
          ContextValidationError,
        )

        // Valid explicit preservation: keep ONLY cB!
        store.applyOp({
          type: 'group.setChildren',
          containerNodeId: cId,
          children: [gId],
          childSlotIds: [cB],
        })
        assert.deepEqual(store.getGraph().nodes[cId]!.childSlotIds, [cB])

        // 3. group.commitDraft with explicit `slotId` on child draft!
        store.applyOp({
          type: 'group.setChildren',
          containerNodeId: cId,
          children: [gId, gId],
          childSlotIds: [cB, undefined],
        })
        const [slotKeep0, slotKeep1] = store.getGraph().nodes[cId]!.childSlotIds!
        assert.equal(slotKeep0, cB)
        assert.ok(slotKeep1 && slotKeep1 !== cB)

        // Commit draft keeping ONLY the second child `slotKeep1`
        store.applyOp({
          type: 'group.commitDraft',
          placementId: pC,
          mode: 'save',
          draft: {
            nodeId: cId,
            kind: 'container',
            title: 'Outer Saved',
            children: [
              { nodeId: gId, slotId: slotKeep1, kind: 'user', title: 'G', text: 'G' },
            ],
          },
        })
        const updatedC = store.getGraph().nodes[store.getGraph().placements[pC]!.nodeId]!
        assert.deepEqual(updatedC.childSlotIds, [slotKeep1])
      } finally {
        store.close()
      }
    })
  })

  it('P2: enforces safe integer upper bound on nextSlotSeq and Unicode lowercase normalization on short-word search', () => {
    const baseGraph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: 'ws_p2_bounds',
      title: 'Bounds',
      revision: 0,
      nextSlotSeq: Number.MAX_SAFE_INTEGER,
      activeCursor: { kind: 'empty' },
      nodes: {},
      placements: {},
      slices: {},
    }
    // Validation rejects nextSlotSeq >= Number.MAX_SAFE_INTEGER
    assert.throws(() => validateWorkspaceGraph(baseGraph), ContextValidationError)
    // Allocation & computeMinNextSlotSeq throw RangeError instead of infinite looping
    assert.throws(() => allocateSlotId(structuredClone(baseGraph)), RangeError)
    assert.throws(() => computeMinNextSlotSeq(structuredClone(baseGraph)), RangeError)

    const edgeGraph = structuredClone(baseGraph)
    edgeGraph.nextSlotSeq = Number.MAX_SAFE_INTEGER - 1
    assert.throws(() => allocateSlotId(edgeGraph), RangeError)

    // Short-word (< 3 chars) Unicode lowercase normalization: indexing 'ÉTÉ' matches both 'é' and 'été'
    withTempDir('dsh-p2-unicode-search-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Unicode Search' })
      try {
        const n1 = store.applyOp({
          type: 'node.create',
          kind: 'note',
          title: 'Saison',
          text: 'Un bel ÉTÉ à Paris et Über alles.',
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: n1 })

        const short1 = store.search('é')
        assert.equal(short1.length, 1)
        assert.equal(short1[0]?.nodeId, n1)
        assert.equal(short1[0]?.matchMode, 'substring')

        const short2 = store.search('ét')
        assert.equal(short2.length, 1)
        assert.equal(short2[0]?.nodeId, n1)
        assert.equal(short2[0]?.matchMode, 'substring')

        const shortU = store.search('ü')
        assert.equal(shortU.length, 1)
        assert.equal(shortU[0]?.nodeId, n1)

        const trigram = store.search('été')
        assert.equal(trigram.length, 1)
        assert.equal(trigram[0]?.nodeId, n1)
        assert.equal(trigram[0]?.matchMode, 'fts5-trigram')
      } finally {
        store.close()
      }
    })
  })

  it('P0-1b: CAS loser NEVER deletes winner body when two connections concurrently commit same explicit nodeId/bodyFile/content (backend + store)', () => {
    // Part 1: Deterministic SqliteContextBackend interleaving reproducing the exact gpt6.2sol counterexample
    withTempDir('dsh-p0-1b-backend-same-', (dir) => {
      const initGraph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_same_backend',
        title: 'Same Node Concurrent CAS (Backend)',
        revision: 0,
        nextSlotSeq: 1,
        activeCursor: { kind: 'empty' },
        nodes: {},
        placements: {},
        slices: {},
      }
      const created = SqliteContextBackend.create(dir, initGraph, new Map())
      created.close()

      const backendA = SqliteContextBackend.open(dir)
      const backendB = SqliteContextBackend.open(dir)
      let fileA = ''
      let fileB = ''
      try {
        const snapA = backendA.loadGraph()
        const snapB = backendB.loadGraph()
        assert.equal(snapA.revision, 0)
        assert.equal(snapB.revision, 0)

        const now = Date.now()
        const nextA = structuredClone(snapA)
        nextA.revision = 1
        nextA.nodes.n_same = {
          id: 'n_same',
          kind: 'user',
          title: 'Same',
          bodyFile: 'nodes/n_same.md',
          createdAt: now,
          updatedAt: now,
        }
        const bodiesA = new Map<string, LoadedNodeContent>([['n_same', { text: 'same' }]])

        const nextB = structuredClone(snapB)
        nextB.revision = 1
        nextB.nodes.n_same = {
          id: 'n_same',
          kind: 'user',
          title: 'Same',
          bodyFile: 'nodes/n_same.md',
          createdAt: now,
          updatedAt: now,
        }
        const bodiesB = new Map<string, LoadedNodeContent>([['n_same', { text: 'same' }]])

        assert.throws(
          () => {
            backendA.commitGraph(snapA, nextA, bodiesA, {
              beforeCommitTx: (createdByA) => {
                assert.equal(createdByA.length, 1)
                fileA = createdByA[0]!
                assert.equal(existsSync(fileA), true)
                // Interleave winner B while A's pre-written file sits on disk
                backendB.commitGraph(snapB, nextB, bodiesB)
                fileB = join(dir, nextB.nodes.n_same!.bodyFile!)
                assert.equal(existsSync(fileB), true)
              },
            })
          },
          (err: unknown) =>
            err instanceof SqliteConflictError
            && err.expectedRevision === 0
            && err.actualRevision === 1,
        )

        assert.notEqual(fileA, join(dir, 'nodes/n_same.md'), 'loser A must pre-write to a transaction-private unique path')
        assert.notEqual(nextA.nodes.n_same!.bodyFile, 'nodes/n_same.md')
        assert.notEqual(nextB.nodes.n_same!.bodyFile, 'nodes/n_same.md')
        assert.notEqual(fileA, fileB, 'each transaction must publish to its own unique immutable path')
        assert.equal(existsSync(fileA), false, 'CAS loser A must clean up only its own private file')
        assert.equal(existsSync(fileB), true, 'CAS winner B committed file must remain intact after A rollback')
        assert.equal(readFileSync(fileB, 'utf8'), 'same')
      } finally {
        backendA.close()
        backendB.close()
      }

      // Reopen a brand-new connection and verify n_same body is intact and readable
      const reopened = SqliteContextBackend.open(dir)
      try {
        assert.equal(reopened.getRevision(), 1)
        assert.equal(reopened.readNodeBody('n_same', { syncExternal: false })?.text, 'same')
      } finally {
        reopened.close()
      }
    })

    // Part 2: ContextWorkspaceStore layer interleaving + unchanged inode/mtime preservation + undo/redo non-rebinding
    withTempDir('dsh-p0-1b-store-same-', (dir) => {
      const seed = ContextWorkspaceStore.create(dir, { title: 'Same Node Concurrent CAS (Store)' })
      seed.close()

      const storeA = ContextWorkspaceStore.open(dir)
      const storeB = ContextWorkspaceStore.open(dir)
      let createdByAPath = ''
      let winnerRelPath = ''
      try {
        assert.throws(
          () => {
            storeA.applyOp(
              { type: 'node.create', id: 'n_same', kind: 'user', title: 'Same', text: 'same' },
              {
                beforeCommitTx: (createdFiles) => {
                  assert.equal(createdFiles.length, 1)
                  createdByAPath = createdFiles[0]!
                  assert.equal(existsSync(createdByAPath), true)
                  const winRes = storeB.applyOp({
                    type: 'node.create',
                    id: 'n_same',
                    kind: 'user',
                    title: 'Same',
                    text: 'same',
                  })
                  winnerRelPath = winRes.graph.nodes.n_same!.bodyFile!
                },
              },
            )
          },
          ContextConflictError,
        )

        assert.notEqual(winnerRelPath, 'nodes/n_same.md')
        assert.equal(existsSync(createdByAPath), false, 'loser storeA must unlink only its own private file')
        assert.equal(existsSync(join(dir, winnerRelPath)), true, 'winner storeB body file must survive loser rollback')
        assert.equal(storeB.getGraph().nodes.n_same!.bodyFile, winnerRelPath)

        // Unchanged committed node must preserve exact path, inode, and mtime across unrelated mutations
        const stBefore = statSync(join(dir, winnerRelPath))
        storeB.applyOp({ type: 'node.setPinned', nodeId: 'n_same', pinned: true })
        storeB.applyOp({ type: 'node.create', id: 'n_other', kind: 'note', title: 'Other', text: 'other' })
        const relAfterUnrelated = storeB.getGraph().nodes.n_same!.bodyFile!
        assert.equal(relAfterUnrelated, winnerRelPath)
        const stAfter = statSync(join(dir, relAfterUnrelated))
        assert.equal(stAfter.ino, stBefore.ino, 'unchanged committed node inode must remain stable')
        assert.equal(stAfter.mtimeMs, stBefore.mtimeMs, 'unchanged committed node mtime must remain stable')

        // Edit + undo + redo must publish fresh immutable paths (never re-bind retired paths) and stay readable
        storeB.applyOp({ type: 'node.edit', nodeId: 'n_same', text: 'edited_v2' })
        const relV2 = storeB.getGraph().nodes.n_same!.bodyFile!
        assert.notEqual(relV2, winnerRelPath)
        assert.equal(storeB.getNodeBody('n_same')?.text, 'edited_v2')

        assert.equal(storeB.undo(), true)
        const relAfterUndo = storeB.getGraph().nodes.n_same!.bodyFile!
        assert.notEqual(relAfterUndo, winnerRelPath, 'undo must publish a new immutable path instead of re-binding retired path')
        assert.notEqual(relAfterUndo, relV2)
        assert.equal(storeB.getNodeBody('n_same')?.text, 'same')

        assert.equal(storeB.redo(), true)
        const relAfterRedo = storeB.getGraph().nodes.n_same!.bodyFile!
        assert.notEqual(relAfterRedo, relV2, 'redo must publish a new immutable path instead of re-binding retired path')
        assert.notEqual(relAfterRedo, relAfterUndo)
        assert.equal(storeB.getNodeBody('n_same')?.text, 'edited_v2')

        // Undo back to 'same' and verify a fresh reopen sees exact persisted content
        assert.equal(storeB.undo(), true)
        assert.equal(storeB.getNodeBody('n_same')?.text, 'same')
        assert.equal(storeA.getNodeBody('n_same')?.text, 'same')
      } finally {
        storeA.close()
        storeB.close()
      }

      const reopenedStore = ContextWorkspaceStore.open(dir)
      try {
        assert.equal(reopenedStore.getNodeBody('n_same')?.text, 'same')
        assert.equal(reopenedStore.getNodeBody('n_other')?.text, 'other')
      } finally {
        reopenedStore.close()
      }
    })
  })
})
