import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import {
  computeToolCallFingerprint,
  ContextValidationError,
  ContextWorkspaceStore,
  materializeGraph,
  resolvePlacementChain as resolvePlacementChainLegacy,
  validateWorkspaceGraph,
  CONTEXT_GRAPH_VERSION,
  type ContextWorkspaceGraph,
  type LoadedNodeContent,
  type ToolExchangeBody,
} from '../src/index.ts'
import {
  collectIdentifiableCursors,
  importYamlWorkspaceToSqlite,
  SQLITE_DB_FILENAME,
  SqliteConflictError,
  SqliteContextBackend,
  verifyWorkspaceEquivalence,
} from '../src/sqlite/index.ts'

// Legacy demo-context-os fixture copies are not shipped with the repo: point this at a local
// fixtures directory to exercise the real-workspace equivalence suite.
const REAL_WORKSPACES_ROOT = process.env['DSH_CONTEXT_OS_LEGACY_FIXTURES_DIR'] ?? ''

function withTempDir(prefix: string, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex')
}

function snapshotFilesRecursive(rootDir: string, relBase = ''): Map<string, string> {
  const result = new Map<string, string>()
  const current = relBase ? join(rootDir, relBase) : rootDir
  if (!existsSync(current)) return result
  for (const entry of readdirSync(current, { withFileTypes: true })) {
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name
    const abs = join(rootDir, rel)
    if (entry.isDirectory()) {
      for (const [k, v] of snapshotFilesRecursive(rootDir, rel)) {
        result.set(k, v)
      }
    } else if (entry.isFile()) {
      result.set(rel, sha256Buffer(readFileSync(abs)))
    }
  }
  return result
}

function listFilesUnder(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort()
}

function makeToolExchange(callId: string, content: string, extraCall?: { callId: string; content: string }): ToolExchangeBody {
  const calls = [{ callId, name: 'read_file', arguments: JSON.stringify({ path: 'README.md' }) }]
  const results = [{ callId, name: 'read_file', content }]
  if (extraCall) {
    calls.push({ callId: extraCall.callId, name: 'grep', arguments: JSON.stringify({ q: 'sqlite' }) })
    results.push({ callId: extraCall.callId, name: 'grep', content: extraCall.content })
  }
  return {
    assistantText: 'Let me inspect that.',
    reasoning: 'Checking project files before answering.',
    calls,
    results,
  }
}

function removeSqliteFiles(dir: string): void {
  for (const suffix of ['', '-wal', '-shm', '-journal']) {
    const p = join(dir, `${SQLITE_DB_FILENAME}${suffix}`)
    if (existsSync(p)) rmSync(p, { force: true })
  }
}

function createComplexSyntheticWorkspace(dir: string): {
  ids: {
    sysId: string
    rtId: string
    devCtxId: string
    userId: string
    asstId: string
    toolId: string
    inlineNoteId: string
    liveFileRefId: string
    snapFileRefId: string
    emptyContainerId: string
    nestedContainerId: string
    leafInNestedId: string
    outerContainerId: string
    pSys: string
    pBranchA: string
    pBranchB: string
    pRootAlt: string
    pCompressionGroup: string
    sliceId: string
    emptySliceId: string
    liveFilePath: string
  }
} {
  const liveFilePath = join(dir, 'live-sample.txt')
  writeFileSync(liveFilePath, 'LIVE_FILE_CONTENT_V1 实时文件正文', 'utf8')

  const store = ContextWorkspaceStore.create(dir, {
    id: 'ws_complex_synth',
    title: 'Complex Synthetic Workspace',
    projectRoot: dir,
  })

  const sysId = store.applyOp({
    type: 'node.create',
    kind: 'system',
    title: 'System Prompt',
    text: 'You are a meticulous SQLite reviewer.',
    managed: 'auto',
  }).createdId!
  const pSys = store.applyOp({ type: 'placement.append', nodeId: sysId }).createdId!

  const rtId = store.applyOp({
    type: 'node.create',
    kind: 'runtime-context',
    title: 'Runtime Env',
    text: 'OS=Linux Node=24 SQLite=3.53',
    managed: 'locked',
  }).createdId!
  const pRt = store.applyOp({ type: 'placement.append', nodeId: rtId }).createdId!

  const devCtxId = store.applyOp({
    type: 'node.create',
    kind: 'context',
    title: 'Developer Context',
    text: 'Follow Plan A consistency rules.',
    messageRole: 'developer',
    messageSource: { type: 'agent-instructions', scope: 'workspace' },
    trigger: true,
  }).createdId!
  store.applyOp({ type: 'placement.append', nodeId: devCtxId })

  const userId = store.applyOp({
    type: 'node.create',
    kind: 'user',
    title: 'User Question',
    text: '请检查 SQLite 拓扑与 FTS5 压缩上下文搜索。',
    pinned: true,
    contentBlocks: [
      { type: 'text', text: '请检查 SQLite 拓扑与 FTS5 压缩上下文搜索。' },
      { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    ],
  }).createdId!
  const pUser = store.applyOp({ type: 'placement.append', nodeId: userId }).createdId!

  const exchange = makeToolExchange(
    'call_1',
    'README says Plan A keeps nodes/*.md as authoritative.',
    { callId: 'call_2', content: 'grep hit: sqlite-backend.ts' },
  )
  const fp1 = computeToolCallFingerprint(exchange.calls[0]!, exchange.results[0]!)
  const fp2 = computeToolCallFingerprint(exchange.calls[1]!, exchange.results[1]!)
  const toolHash = createHash('sha256').update(`tool-exchange:${JSON.stringify(exchange)}`).digest('hex')

  const toolId = store.applyOp({
    type: 'node.create',
    kind: 'tool-exchange',
    title: 'Inspect Repo',
    toolExchange: exchange,
    replayState: { provider: 'gemini', signature: 'sig-tool-valid' },
    toolMeta: {
      call_1: {
        meta: { elapsedMs: 12 },
        contentHash: fp1,
        contentBlocks: [
          { type: 'text', text: 'README says Plan A keeps nodes/*.md as authoritative.' },
          { type: 'image', mimeType: 'image/png', data: 'AAAA' },
        ],
      },
      call_2: {
        meta: { elapsedMs: 5 },
        contentHash: fp2,
      },
    },
    origin: { sessionId: 'sess_1', turn: 1, step: 2, callIds: ['call_1', 'call_2'] },
  }).createdId!

  const leafInNestedId = store.applyOp({
    type: 'node.create',
    kind: 'note',
    title: 'Deep Nested Leaf',
    text: '深层嵌套容器子项：针尖测试关键词 XYZ987',
    pinned: false,
  }).createdId!

  const emptyContainerId = store.applyOp({
    type: 'node.create',
    kind: 'container',
    title: 'Empty Group',
    children: [],
  }).createdId!

  const nestedContainerId = store.applyOp({
    type: 'node.create',
    kind: 'container',
    title: 'Inner Group',
    children: [toolId, leafInNestedId, emptyContainerId],
    autoGroup: { kind: 'turn-process', turn: 1, durationMs: 320, toolCount: 2, stepCount: 2 },
  }).createdId!

  const outerContainerId = store.applyOp({
    type: 'node.create',
    kind: 'container',
    title: 'Outer Group',
    children: [nestedContainerId],
  }).createdId!
  const pOuter = store.applyOp({ type: 'placement.append', nodeId: outerContainerId }).createdId!

  const inlineNoteId = store.applyOp({
    type: 'node.create',
    kind: 'note',
    title: 'Inline Note',
    text: 'Inline-only note without external file: 内联便签',
    externalFile: false,
  }).createdId!
  const pFolded1 = store.applyOp({ type: 'placement.append', nodeId: inlineNoteId }).createdId!

  const snapFileRefId = store.applyOp({
    type: 'node.create',
    kind: 'file-ref',
    title: 'Snapshot Ref',
    text: 'Frozen snapshot body',
    fileRef: { path: 'live-sample.txt', mode: 'snapshot' },
  }).createdId!
  const pFolded2 = store.applyOp({ type: 'placement.append', nodeId: snapFileRefId }).createdId!

  const liveFileRefId = store.applyOp({
    type: 'node.create',
    kind: 'file-ref',
    title: 'Live Ref',
    fileRef: { path: 'live-sample.txt', mode: 'live' },
    externalFile: false,
  }).createdId!
  store.applyOp({ type: 'placement.append', nodeId: liveFileRefId })

  const asstText = 'Main branch answer with signature.'
  const asstReasoning = 'Internal chain of thought: 思考链路细节'
  const asstId = store.applyOp({
    type: 'node.create',
    kind: 'assistant',
    title: 'Assistant Main',
    text: asstText,
    reasoning: asstReasoning,
    replayState: { token: 'asst-sig-1' },
    model: { provider: 'anthropic', model: 'claude-sonnet' },
    origin: { sessionId: 'sess_1', turn: 1, step: 3, messageId: 'msg_3' },
  }).createdId!
  const pBranchA = store.applyOp({ type: 'placement.append', nodeId: asstId, label: 'main' }).createdId!

  // Compress the middle placements on branch A
  const pCompressionGroup = store.applyOp({
    type: 'group.compress',
    placementIds: [pFolded1, pFolded2],
    summaryTitle: 'Folded Middle Steps',
    summaryText: 'Summary covering inline note and snapshot ref.',
  }).createdId!

  // Branch B from pOuter (sibling branch)
  const altAsstId = store.applyOp({
    type: 'node.create',
    kind: 'assistant',
    title: 'Assistant Side Branch',
    text: '旁支路线独特内容 SideBranchUniqueToken',
  }).createdId!
  const pBranchB = store.applyOp({
    type: 'placement.branch',
    fromPlacementId: pOuter,
    nodeId: altAsstId,
    label: 'side-b',
    moveCursor: false,
  }).createdId!

  // Another root placement (parentId: null) to test root siblings
  const altRootNodeId = store.applyOp({
    type: 'node.create',
    kind: 'user',
    title: 'Alternate Root',
    text: 'Alternative root branch content',
  }).createdId!
  const pRootAlt = store.applyOp({
    type: 'placement.branch',
    fromPlacementId: null,
    nodeId: altRootNodeId,
    label: 'alt-root',
    moveCursor: false,
  }).createdId!

  // Slices (one referencing container + leaves, one empty)
  const sliceId = store.applyOp({
    type: 'slice.create',
    title: 'Focused Slice',
    nodeIds: [sysId, outerContainerId, asstId],
  }).createdId!
  const emptySliceId = store.applyOp({
    type: 'slice.create',
    title: 'Empty Slice',
    nodeIds: [],
  }).createdId!

  // Stamp lineage & exact replayStateContentHash on disk via YAML so we also test lineage + empty sources
  const g = store.getGraph()
  g.lineage = { parentSessionId: 'parent_sess_42', isSeeded: true }
  g.nodes[toolId]!.replayStateContentHash = toolHash
  g.nodes[asstId]!.replayStateContentHash = createHash('sha256')
    .update(`assistant:${asstText}:${asstReasoning}`)
    .digest('hex')
  // Add an explicit empty sources array on a summary node and explicit omitted: false on pRt
  g.nodes[altAsstId]!.sources = []
  g.placements[pRt]!.omitted = false

  // Persist patched graph.yaml via a fresh backend round-trip or direct YAML rewrite through store's graph.yaml
  // Keep everything valid via validateWorkspaceGraph before rewriting graph.yaml
  const bodyMap = new Map<string, LoadedNodeContent>()
  for (const id of Object.keys(g.nodes)) {
    const b = store.getNodeBody(id)
    if (b) bodyMap.set(id, b)
  }
  validateWorkspaceGraph(g, (id) => bodyMap.get(id))

  // Write via YAML to mirror real legacy disk fixture with lineage & explicit empty arrays,
  // then remove context.sqlite so `dir` is a pure legacy graph.yaml workspace ready for import tests.
  const tmpBackendDir = mkdtempSync(join(tmpdir(), 'dsh-yaml-emit-'))
  try {
    cpSync(join(dir, 'nodes'), join(tmpBackendDir, 'nodes'), { recursive: true })
    const tmpBackend = SqliteContextBackend.create(tmpBackendDir, g, bodyMap, { bindExistingBodyFiles: true })
    const exportedYaml = tmpBackend.exportYaml()
    tmpBackend.close()
    writeFileSync(join(dir, 'graph.yaml'), exportedYaml, 'utf8')
  } finally {
    rmSync(tmpBackendDir, { recursive: true, force: true })
  }
  store.close()
  removeSqliteFiles(dir)

  return {
    ids: {
      sysId,
      rtId,
      devCtxId,
      userId,
      asstId,
      toolId,
      inlineNoteId,
      liveFileRefId,
      snapFileRefId,
      emptyContainerId,
      nestedContainerId,
      leafInNestedId,
      outerContainerId,
      pSys,
      pBranchA,
      pBranchB,
      pRootAlt,
      pCompressionGroup,
      sliceId,
      emptySliceId,
      liveFilePath,
    },
  }
}

describe('Suite 1: Real legacy workspace fixtures equivalence', () => {
  it('imports all real demo-context-os workspace copies read-only and passes full equivalence + exportYaml round-trip', (t) => {
    if (!REAL_WORKSPACES_ROOT || !existsSync(REAL_WORKSPACES_ROOT)) {
      t.skip('Set DSH_CONTEXT_OS_LEGACY_FIXTURES_DIR to run legacy fixture equivalence checks')
      return
    }
    const workspaceNames = readdirSync(REAL_WORKSPACES_ROOT)
      .filter((name) => {
        const dir = join(REAL_WORKSPACES_ROOT, name)
        return statSync(dir).isDirectory() && existsSync(join(dir, 'graph.yaml'))
      })
      .sort()

    assert.ok(workspaceNames.length > 0, 'Expected at least one real workspace fixture under demo-context-os')

    for (const name of workspaceNames) {
      const sourceDir = join(REAL_WORKSPACES_ROOT, name)
      withTempDir(`dsh-real-eq-${name.slice(0, 12)}-`, (copyDir) => {
        cpSync(sourceDir, copyDir, { recursive: true })
        // Remove any pre-existing sqlite files if a future fixture ever had them
        for (const suffix of ['', '-wal', '-shm', '-journal']) {
          const p = join(copyDir, `${SQLITE_DB_FILENAME}${suffix}`)
          if (existsSync(p)) rmSync(p, { force: true })
        }

        const beforeFiles = snapshotFilesRecursive(copyDir)
        const beforeNodeFiles = listFilesUnder(join(copyDir, 'nodes'))

        const importRes = importYamlWorkspaceToSqlite(copyDir)
        assert.equal(importRes.alreadyImported, false, `[${name}] first import must not be alreadyImported`)
        assert.ok(existsSync(importRes.dbPath), `[${name}] context.sqlite must be created`)

        // Verify original graph.yaml and nodes/* are byte-for-byte untouched and no extra body files were created
        const afterFiles = snapshotFilesRecursive(copyDir)
        for (const [rel, expectedHash] of beforeFiles.entries()) {
          assert.equal(
            afterFiles.get(rel),
            expectedHash,
            `[${name}] original file "${rel}" must remain byte-for-byte untouched after import`,
          )
        }
        assert.deepEqual(
          listFilesUnder(join(copyDir, 'nodes')),
          beforeNodeFiles,
          `[${name}] import must not create extra versioned body files in nodes/`,
        )

        const legacyStore = ContextWorkspaceStore.open(copyDir)
        const legacyGraph = legacyStore.getGraph()
        const backend = SqliteContextBackend.open(copyDir)
        try {
          // Verify readWorkspaceIdFromDisk while WAL connection is open AND matches legacy
          assert.equal(
            SqliteContextBackend.readWorkspaceIdFromDisk(copyDir),
            ContextWorkspaceStore.readWorkspaceId(copyDir),
            `[${name}] readWorkspaceIdFromDisk (open WAL) must match legacy`,
          )
          assert.equal(backend.readWorkspaceId(), legacyGraph.id)

          const report = verifyWorkspaceEquivalence(copyDir, backend)
          assert.equal(
            report.equivalent,
            true,
            `[${name}] verifyWorkspaceEquivalence failed: ${JSON.stringify(report.mismatches)}`,
          )
          assert.ok(report.checkedCursors.length >= 1, `[${name}] should check at least one cursor`)

          // Compare topology queries across every placement
          for (const pid of Object.keys(legacyGraph.placements)) {
            assert.deepEqual(
              backend.resolvePlacementChain(pid),
              resolvePlacementChainLegacy(legacyGraph, pid),
              `[${name}] resolvePlacementChain(${pid}) mismatch`,
            )
            assert.deepEqual(
              backend.listSiblings(pid),
              legacyStore.listSiblings(pid),
              `[${name}] listSiblings(${pid}) mismatch`,
            )
            assert.equal(
              backend.findBranchTip(pid),
              legacyStore.findBranchTip(pid),
              `[${name}] findBranchTip(${pid}) mismatch`,
            )
          }

          // Export YAML into a fresh temp directory alongside copied nodes/ and verify round-trip equivalence
          const exportedYaml = backend.exportYaml()
          withTempDir(`dsh-export-rt-${name.slice(0, 10)}-`, (exportDir) => {
            if (existsSync(join(copyDir, 'nodes'))) {
              cpSync(join(copyDir, 'nodes'), join(exportDir, 'nodes'), { recursive: true })
            }
            writeFileSync(join(exportDir, 'graph.yaml'), exportedYaml, 'utf8')
            const exportReport = verifyWorkspaceEquivalence(exportDir, backend)
            assert.equal(
              exportReport.equivalent,
              true,
              `[${name}] exported graph.yaml round-trip mismatch: ${JSON.stringify(exportReport.mismatches)}`,
            )
          })
        } finally {
          backend.close()
        }

        // Also check readWorkspaceIdFromDisk after backend.close()
        assert.equal(
          SqliteContextBackend.readWorkspaceIdFromDisk(copyDir),
          ContextWorkspaceStore.readWorkspaceId(copyDir),
          `[${name}] readWorkspaceIdFromDisk (closed) must match legacy`,
        )
      })
    }
  })
})

describe('Suite 2: Complex synthetic topology, persistence, and adversarial schema/import checks', () => {
  it('preserves all node/placement/slice/lineage fields, commits versioned bodies, and survives close/open restart', () => {
    withTempDir('dsh-synth-complex-', (dir) => {
      const { ids } = createComplexSyntheticWorkspace(dir)
      const importRes = importYamlWorkspaceToSqlite(dir)
      assert.equal(importRes.alreadyImported, false)
      assert.equal(importRes.workspaceId, 'ws_complex_synth')

      const store = ContextWorkspaceStore.open(dir)
      let backend = SqliteContextBackend.open(dir)
      try {
        const report = verifyWorkspaceEquivalence(dir, backend)
        assert.equal(report.equivalent, true, `Complex equivalence failed: ${JSON.stringify(report.mismatches)}`)

        const loaded = backend.loadGraph()
        assert.equal(loaded.projectRoot, dir)
        assert.deepEqual(loaded.lineage, { parentSessionId: 'parent_sess_42', isSeeded: true })
        assert.deepEqual(loaded.nodes[ids.emptyContainerId]?.children, [])
        assert.deepEqual(loaded.nodes[ids.leafInNestedId]?.pinned, false)
        assert.equal(loaded.nodes[ids.inlineNoteId]?.bodyFile, undefined)
        assert.ok(loaded.nodes[ids.inlineNoteId]?.inlineText?.includes('内联便签'))
        assert.deepEqual(loaded.slices[ids.emptySliceId]?.nodeIds, [])

        // Check getNodeMeta & getNodeReferences
        const nestedMeta = backend.getNodeMeta(ids.nestedContainerId)
        assert.deepEqual(nestedMeta?.children, [ids.toolId, ids.leafInNestedId, ids.emptyContainerId])
        const emptyMeta = backend.getNodeMeta(ids.emptyContainerId)
        assert.deepEqual(emptyMeta?.children, [])

        const refs = backend.getNodeReferences(ids.toolId)
        assert.deepEqual(refs.parentContainerIds, [ids.nestedContainerId])
        assert.equal(refs.totalRefs, 1)

        // Compare listSiblings & findBranchTip & resolvePlacementChain on every placement
        const legacyGraph = store.getGraph()
        for (const pid of Object.keys(legacyGraph.placements)) {
          assert.deepEqual(backend.listSiblings(pid), store.listSiblings(pid))
          assert.equal(backend.findBranchTip(pid), store.findBranchTip(pid))
          assert.deepEqual(backend.resolvePlacementChain(pid), resolvePlacementChainLegacy(legacyGraph, pid))
        }
        store.close()

        // Commit a body mutation with keepObsoleteBodyFiles: false -> writes versioned bodyFile and cleans up old file
        const prevGraph = backend.loadGraph()
        const oldAsstFile = prevGraph.nodes[ids.asstId]!.bodyFile!
        assert.ok(existsSync(join(dir, oldAsstFile)))

        const nextGraph = structuredClone(prevGraph)
        nextGraph.revision = prevGraph.revision + 1
        nextGraph.nodes[ids.asstId]!.title = 'Assistant Main Edited'
        nextGraph.nodes[ids.asstId]!.updatedAt = Date.now()
        const nextBodies = new Map<string, LoadedNodeContent>()
        for (const n of Object.values(nextGraph.nodes)) {
          if (n.bodyFile) {
            const b = backend.readNodeBody(n.id, { syncExternal: false })
            if (b) nextBodies.set(n.id, b)
          }
        }
        nextBodies.set(ids.asstId, { text: 'Updated main branch answer after commitGraph.' })

        backend.commitGraph(prevGraph, nextGraph, nextBodies, { keepObsoleteBodyFiles: false })

        const newAsstFile = nextGraph.nodes[ids.asstId]!.bodyFile!
        assert.notEqual(newAsstFile, oldAsstFile, 'mutating an existing bodyFile must allocate a versioned filename')
        assert.match(newAsstFile, /\.r\d+\.[0-9a-f]+\.md$/)
        assert.ok(existsSync(join(dir, newAsstFile)), 'new versioned bodyFile must exist on disk')
        assert.equal(
          existsSync(join(dir, oldAsstFile)),
          true,
          'original bodyFile referenced by graph.yaml backup must NEVER be GCed even when keepObsoleteBodyFiles=false',
        )

        // Second commit with keepObsoleteBodyFiles: true -> old versioned file must remain on disk
        const prevGraph2 = backend.loadGraph()
        const nextGraph2 = structuredClone(prevGraph2)
        nextGraph2.revision = prevGraph2.revision + 1
        nextBodies.set(ids.asstId, { text: 'Third revision body for undo retention.' })
        backend.commitGraph(prevGraph2, nextGraph2, nextBodies, { keepObsoleteBodyFiles: true })
        const thirdAsstFile = nextGraph2.nodes[ids.asstId]!.bodyFile!
        assert.ok(existsSync(join(dir, newAsstFile)), 'previous bodyFile must be preserved when keepObsoleteBodyFiles=true')
        assert.ok(existsSync(join(dir, thirdAsstFile)), 'third versioned bodyFile must exist')
        assert.ok(existsSync(join(dir, oldAsstFile)), 'graph.yaml backup bodyFile must remain intact')

        // Targeted reclamation of the non-YAML superseded versioned file (newAsstFile) removes it safely
        const reclaimed = backend.reclaimObsoleteBodyFiles([oldAsstFile, newAsstFile])
        assert.deepEqual(reclaimed, [newAsstFile])
        assert.equal(existsSync(join(dir, newAsstFile)), false)
        assert.equal(existsSync(join(dir, oldAsstFile)), true)
      } finally {
        backend.close()
      }

      // Reopen from disk and verify persistence across close() + open()
      backend = SqliteContextBackend.open(dir)
      try {
        assert.equal(backend.getNodeMeta(ids.asstId)?.title, 'Assistant Main Edited')
        const body = backend.readNodeBody(ids.asstId, { syncExternal: false })
        assert.equal(body?.text, 'Third revision body for undo retention.')
        // Assistant replayState must be stripped on materialize because body text changed
        const mat = backend.materialize()
        const asstItem = mat.items.find((it) => it.nodeId === ids.asstId)
        assert.ok(asstItem)
        assert.equal(asstItem.signatureStripped, true)
        assert.equal(asstItem.messages[0]?.role, 'assistant')
        if (asstItem.messages[0]?.role === 'assistant') {
          assert.equal(asstItem.messages[0].replayState, undefined)
        }
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] supports duplicate child nodeId inside the same container (valid in ContextOS schema & R3 spec)', () => {
    withTempDir('dsh-dup-container-child-', (dir) => {
      const now = Date.now()
      const graph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_dup_child',
        title: 'Duplicate Child In Container',
        revision: 1,
        activeCursor: { kind: 'placement', placementId: 'p_grp' },
        nodes: {
          n_a: { id: 'n_a', kind: 'user', title: 'Repeated Leaf', bodyFile: 'nodes/n_a.md', createdAt: now, updatedAt: now },
          n_b: { id: 'n_b', kind: 'assistant', title: 'Middle Leaf', bodyFile: 'nodes/n_b.md', createdAt: now, updatedAt: now },
          n_grp: {
            id: 'n_grp',
            kind: 'container',
            title: 'Group With Repeated Child',
            children: ['n_a', 'n_b', 'n_a'],
            createdAt: now,
            updatedAt: now,
          },
        },
        placements: {
          p_grp: { id: 'p_grp', nodeId: 'n_grp', parentId: null, createdAt: now },
        },
        slices: {},
      }
      const bodies = new Map<string, LoadedNodeContent>([
        ['n_a', { text: 'Repeat me twice.' }],
        ['n_b', { text: 'Middle response.' }],
      ])
      // Confirm this graph is 100% valid according to validateWorkspaceGraph
      validateWorkspaceGraph(graph, (id) => bodies.get(id))

      const backend = SqliteContextBackend.create(dir, graph, bodies)
      try {
        const reloaded = backend.loadGraph()
        assert.deepEqual(reloaded.nodes.n_grp?.children, ['n_a', 'n_b', 'n_a'])

        const expectedMat = materializeGraph(graph, {
          readNodeBody: (id) => bodies.get(id),
          workspaceRoot: dir,
        })
        const actualMat = backend.materialize()
        assert.deepEqual(actualMat, expectedMat)
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] read-only YAML import must not rewrite or version-fork non-pretty-printed valid .tool.json files', () => {
    withTempDir('dsh-compact-tool-json-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Compact Tool JSON' })
      const exchange = makeToolExchange('c_compact', 'compact tool output')
      const toolId = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'Compact Tool',
        toolExchange: exchange,
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: toolId })

      // Rewrite nodes/<toolId>.tool.json as compact single-line JSON (valid JSON, different formatting than stringify(_, null, 2))
      const toolFileRel = store.getGraph().nodes[toolId]!.bodyFile!
      const toolFileAbs = join(dir, toolFileRel)
      const compactJson = JSON.stringify(exchange) // single line, no trailing newline
      writeFileSync(join(dir, 'graph.yaml'), store.exportYaml(), 'utf8')
      store.close()
      removeSqliteFiles(dir)
      writeFileSync(toolFileAbs, compactJson, 'utf8')

      const beforeFiles = snapshotFilesRecursive(dir)
      const beforeNodesList = listFilesUnder(join(dir, 'nodes'))

      const res = importYamlWorkspaceToSqlite(dir)
      assert.equal(res.alreadyImported, false)

      // Original nodes/ directory must NOT get a newly minted nodes/<toolId>.rX.tool.json file
      assert.deepEqual(
        listFilesUnder(join(dir, 'nodes')),
        beforeNodesList,
        'importYamlWorkspaceToSqlite must not write extra versioned tool.json files into legacy nodes/',
      )
      assert.equal(readFileSync(toolFileAbs, 'utf8'), compactJson, 'original tool.json bytes must stay untouched')
      for (const [rel, hash] of beforeFiles.entries()) {
        assert.equal(sha256Buffer(readFileSync(join(dir, rel))), hash)
      }

      const backend = SqliteContextBackend.open(dir)
      try {
        const report = verifyWorkspaceEquivalence(dir, backend)
        assert.equal(
          report.equivalent,
          true,
          `verifyWorkspaceEquivalence must pass for compact tool.json: ${JSON.stringify(report.mismatches)}`,
        )
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] listSiblings ordering matches ContextWorkspaceStore for equal createdAt with mixed-case IDs', () => {
    withTempDir('dsh-siblings-order-', (dir) => {
      const now = 1700000000000
      const graph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_sib_order',
        title: 'Sibling Order Test',
        revision: 0,
        activeCursor: { kind: 'placement', placementId: 'p_B' },
        nodes: {
          n_root: { id: 'n_root', kind: 'system', title: 'Root', inlineText: 'sys', createdAt: now, updatedAt: now },
          n_1: { id: 'n_1', kind: 'user', title: 'U1', inlineText: 'u1', createdAt: now, updatedAt: now },
          n_2: { id: 'n_2', kind: 'user', title: 'U2', inlineText: 'u2', createdAt: now, updatedAt: now },
        },
        placements: {
          p_root: { id: 'p_root', nodeId: 'n_root', parentId: null, createdAt: now },
          p_B: { id: 'p_B', nodeId: 'n_1', parentId: 'p_root', createdAt: now + 1 },
          p_a: { id: 'p_a', nodeId: 'n_2', parentId: 'p_root', createdAt: now + 1 },
        },
        slices: {},
      }

      const backend = SqliteContextBackend.create(dir, graph, new Map())
      try {
        writeFileSync(join(dir, 'graph.yaml'), backend.exportYaml(), 'utf8')
        const legacy = ContextWorkspaceStore.open(dir)
        assert.deepEqual(
          backend.listSiblings('p_B'),
          legacy.listSiblings('p_B'),
          'listSiblings order and activeIndex must match legacy ContextWorkspaceStore when createdAt ties on mixed-case IDs',
        )
      } finally {
        backend.close()
      }
    })
  })
})

describe('Suite 3: FTS5 trigram search, short-word substring search, special chars & scope/occurrence accuracy', () => {
  it('handles Chinese/English trigram search, 1-2 char substring fallback, FTS special chars, active scope, and nested container occurrences', () => {
    withTempDir('dsh-search-test-', (dir) => {
      const { ids } = createComplexSyntheticWorkspace(dir)
      importYamlWorkspaceToSqlite(dir)
      const backend = SqliteContextBackend.open(dir)
      try {
        // 1. Chinese >= 3 codepoints -> FTS5 trigram
        const cnHits = backend.search('压缩上下文')
        assert.ok(cnHits.length >= 1)
        assert.equal(cnHits[0]?.nodeId, ids.userId)
        assert.equal(cnHits[0]?.matchMode, 'fts5-trigram')
        assert.equal(cnHits[0]?.inActiveView, true)

        // 2. English >= 3 codepoints case-insensitive -> FTS5 trigram
        const enHits = backend.search('sqlite')
        assert.ok(enHits.length >= 2)
        assert.ok(enHits.every((h) => h.matchMode === 'fts5-trigram'))

        // 3. Short Chinese (1 char & 2 chars) -> substring mode
        const oneCharHits = backend.search('针')
        assert.ok(oneCharHits.some((h) => h.nodeId === ids.leafInNestedId && h.matchMode === 'substring'))

        const twoCharHits = backend.search('旁支')
        assert.ok(twoCharHits.some((h) => h.nodeId === ids.pBranchB || h.title === 'Assistant Side Branch'))
        const sideHit = twoCharHits.find((h) => h.title === 'Assistant Side Branch')!
        assert.equal(sideHit.matchMode, 'substring')
        assert.equal(sideHit.inActiveView, false, 'side branch node must have inActiveView=false under active branch A')
        assert.ok(sideHit.occurrences.some((o) => o.placementId === ids.pBranchB && o.omitted === false))

        // 4. Short query with scope: 'active' must exclude side-branch & omitted nodes
        const activeSideShort = backend.search('旁支', { scope: 'active' })
        assert.equal(activeSideShort.length, 0, 'scope=active short search must exclude side branch')

        // 5. Long query (FTS5) with scope: 'active' must also exclude side-branch & omitted nodes
        const allSideFts = backend.search('SideBranchUniqueToken', { scope: 'all' })
        assert.equal(allSideFts.length, 1)
        assert.equal(allSideFts[0]?.inActiveView, false)
        assert.equal(backend.search('SideBranchUniqueToken', { scope: 'active' }).length, 0)

        // Switching cursor override to side branch flips inActiveView to true and makes scope='active' match
        const sideScoped = backend.search('SideBranchUniqueToken', {
          scope: 'active',
          cursor: { kind: 'placement', placementId: ids.pBranchB },
        })
        assert.equal(sideScoped.length, 1)
        assert.equal(sideScoped[0]?.inActiveView, true)

        // 6. Frozen source is indexed under its compression group but excluded from the active scope
        const frozenHits = backend.search('内联便签', { scope: 'all' })
        const original = frozenHits.find((hit) => hit.nodeId === ids.inlineNoteId)
        const snapshot = frozenHits.find((hit) => hit.occurrences.some((occurrence) => (
          occurrence.placementId === ids.pCompressionGroup && !occurrence.omitted && occurrence.frozen
        )))
        assert.ok(original)
        assert.ok(snapshot)
        assert.notEqual(snapshot.nodeId, original.nodeId)
        assert.equal(snapshot.inActiveView, false)
        assert.equal(original.inActiveView, false)
        assert.equal(backend.search('内联便签', { scope: 'active' }).length, 0)

        // 7. Nested container leaf occurrence attribution -> traces back through inner & outer containers to placement AND slice
        const nestedHits = backend.search('XYZ987', { scope: 'active' })
        assert.equal(nestedHits.length, 1)
        assert.equal(nestedHits[0]?.nodeId, ids.leafInNestedId)
        assert.equal(nestedHits[0]?.inActiveView, true)
        assert.ok(nestedHits[0]?.occurrences.length === 1, 'must resolve ancestor container placement')
        assert.deepEqual(nestedHits[0]?.sliceIds, [ids.sliceId])

        // 8. Reasoning & tool-exchange call/result text are indexed
        assert.ok(backend.search('思考链路细节').some((h) => h.nodeId === ids.asstId))
        assert.ok(backend.search('sqlite-backend.ts').some((h) => h.nodeId === ids.toolId))

        // 9. Kind filter & limit
        const onlyNotes = backend.search('note', { kinds: ['note'] })
        assert.ok(onlyNotes.every((h) => h.kind === 'note'))
        const limited = backend.search('a', { limit: 2 })
        assert.ok(limited.length <= 2)

        // 10. Blank query returns empty
        assert.deepEqual(backend.search('   '), [])

        // 11. FTS5 special characters must not crash SQLite parser and should match literal tokens
        const prevG = backend.loadGraph()
        const g = structuredClone(prevG)
        const now = Date.now()
        const specialId = 'n_fts_special'
        const specialBody = 'Special tokens: quote "hello" dash a-b-c star *wild* parens (fn) colon key:val AND OR NOT NEAR'
        g.revision = prevG.revision + 1
        g.nodes[specialId] = {
          id: specialId,
          kind: 'note',
          title: 'Special FTS',
          inlineText: specialBody,
          createdAt: now,
          updatedAt: now,
        }
        g.placements.p_special = {
          id: 'p_special',
          nodeId: specialId,
          parentId: ids.pBranchA,
          createdAt: now,
        }
        g.activeCursor = { kind: 'placement', placementId: 'p_special' }
        const allBodies = new Map<string, LoadedNodeContent>()
        for (const n of Object.values(g.nodes)) {
          if (n.bodyFile) {
            const b = backend.readNodeBody(n.id, { syncExternal: false })
            if (b) allBodies.set(n.id, b)
          }
        }
        backend.commitGraph(prevG, g, allBodies, { keepObsoleteBodyFiles: true })

        for (const q of ['"hello"', 'a-b-c', '*wild*', '(fn)', 'key:val', 'AND OR NOT', '"""', '---', '***', '((()))']) {
          assert.doesNotThrow(() => backend.search(q), `FTS query "${q}" must not throw`)
        }
        assert.ok(backend.search('"hello"').some((h) => h.nodeId === specialId))
        assert.ok(backend.search('a-b-c').some((h) => h.nodeId === specialId))
        assert.ok(backend.search('*wild*').some((h) => h.nodeId === specialId))
        assert.ok(backend.search('(fn)').some((h) => h.nodeId === specialId))
        assert.ok(backend.search('key:val').some((h) => h.nodeId === specialId))
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] commitGraph updates FTS index when a bodyFile-less tool-exchange body changes', () => {
    withTempDir('dsh-fts-inmem-tool-', (dir) => {
      const now = Date.now()
      const ex1 = makeToolExchange('c1', 'ALPHA_BEFORE_UPDATE')
      const ex2 = makeToolExchange('c1', 'OMEGA_AFTER_UPDATE')
      const graph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_inmem_tool',
        title: 'In-memory tool exchange FTS',
        revision: 1,
        activeCursor: { kind: 'placement', placementId: 'p_t' },
        nodes: {
          n_t: { id: 'n_t', kind: 'tool-exchange', title: 'Tool No File', createdAt: now, updatedAt: now },
        },
        placements: {
          p_t: { id: 'p_t', nodeId: 'n_t', parentId: null, createdAt: now },
        },
        slices: {},
      }
      const backend = SqliteContextBackend.create(dir, graph, new Map([['n_t', { toolExchange: ex1 }]]))
      try {
        assert.equal(backend.search('ALPHA_BEFORE_UPDATE').length, 1)

        const nextGraph = structuredClone(graph)
        nextGraph.revision = 2
        nextGraph.nodes.n_t!.updatedAt = now + 10
        backend.commitGraph(graph, nextGraph, new Map([['n_t', { toolExchange: ex2 }]]))

        assert.equal(
          backend.search('OMEGA_AFTER_UPDATE').length,
          1,
          'FTS must index updated tool-exchange content even when node has no bodyFile',
        )
        assert.equal(backend.search('ALPHA_BEFORE_UPDATE').length, 0)
      } finally {
        backend.close()
      }
    })
  })
})

describe('Suite 4: External direct edits, atomic rename hot absorption & corruption protection', () => {
  it('absorbs direct overwrite, same-ms equal-length edit, atomic temp+rename, and tool-exchange edits while preserving DB on corruption', () => {
    withTempDir('dsh-ext-sync-', (dir) => {
      const { ids } = createComplexSyntheticWorkspace(dir)
      importYamlWorkspaceToSqlite(dir)
      const backend = SqliteContextBackend.open(dir)
      try {
        const userFile = backend.getNodeFilePath(ids.userId)!
        const initialRev = backend.getRevision()

        // 1. Direct overwrite -> materialize() immediately reads new bytes & refreshes FTS without bumping topology revision
        const v2Text = 'DIRECT_OVERWRITE_BODY_XYZ 新写入文本'
        writeFileSync(userFile, v2Text, 'utf8')
        const mat1 = backend.materialize()
        const userMsg1 = mat1.messages.find((m) => m.nodeId === ids.userId)
        assert.equal(userMsg1?.content, v2Text)
        assert.equal(backend.getRevision(), initialRev, 'index-only external body sync must not bump topology revision')
        assert.equal(backend.getBodyFileRecord(ids.userId)?.contentHash, createHash('sha256').update(v2Text).digest('hex'))
        assert.ok(backend.search('DIRECT_OVERWRITE_BODY_XYZ').some((h) => h.nodeId === ids.userId))
        assert.equal(backend.search('压缩上下文').length, 0, 'old FTS text must be evicted after absorption')

        // 2. Same-millisecond equal-length byte replacement (exact same size and mtimeMs!)
        const fixedSec = Math.floor(Date.now() / 1000) - 10
        utimesSync(userFile, fixedSec, fixedSec)
        const beforeStat = statSync(userFile)
        const v3Text = 'DIRECT_OVERWRITE_BODY_999 新写入文本'
        assert.equal(Buffer.byteLength(v3Text, 'utf8'), Buffer.byteLength(v2Text, 'utf8'))
        writeFileSync(userFile, v3Text, 'utf8')
        utimesSync(userFile, fixedSec, fixedSec)
        const afterStat = statSync(userFile)
        assert.equal(afterStat.size, beforeStat.size)
        assert.equal(afterStat.mtimeMs, beforeStat.mtimeMs)

        // First confirm hot materialize() catches same-ms equal-length replacement directly without syncBodyFile
        const matSameMs = backend.materialize()
        assert.equal(matSameMs.messages.find((m) => m.nodeId === ids.userId)?.content, v3Text)
        assert.ok(backend.search('DIRECT_OVERWRITE_BODY_999').some((h) => h.nodeId === ids.userId))
        assert.equal(backend.search('DIRECT_OVERWRITE_BODY_XYZ').length, 0)

        // And another same-ms equal-length replacement via explicit syncBodyFile
        const v3bText = 'DIRECT_OVERWRITE_BODY_888 新写入文本'
        assert.equal(Buffer.byteLength(v3bText, 'utf8'), Buffer.byteLength(v3Text, 'utf8'))
        writeFileSync(userFile, v3bText, 'utf8')
        utimesSync(userFile, fixedSec, fixedSec)
        const syncSameMs = backend.syncBodyFile(ids.userId)
        assert.deepEqual(syncSameMs.changedNodeIds, [ids.userId])
        assert.ok(backend.search('DIRECT_OVERWRITE_BODY_888').some((h) => h.nodeId === ids.userId))
        assert.equal(backend.search('DIRECT_OVERWRITE_BODY_999').length, 0)

        // 3. Editor atomic temp + rename replacement, synced via relative path & absolute path
        const v4Text = 'ATOMIC_RENAME_PAYLOAD_777 原子重命名编辑'
        const tmpFile = `${userFile}.editor.tmp`
        writeFileSync(tmpFile, v4Text, 'utf8')
        renameSync(tmpFile, userFile)

        const relPath = relative(dir, userFile).replace(/\\/g, '/')
        const syncAtomic = backend.syncBodyFile(relPath)
        assert.deepEqual(syncAtomic.changedNodeIds, [ids.userId])
        assert.equal(backend.materialize().messages.find((m) => m.nodeId === ids.userId)?.content, v4Text)
        assert.ok(backend.search('ATOMIC_RENAME_PAYLOAD_777').some((h) => h.nodeId === ids.userId))

        // Syncing unchanged file via absolute path returns unchanged
        const syncUnchanged = backend.syncBodyFile(userFile)
        assert.deepEqual(syncUnchanged.changedNodeIds, [])
        assert.deepEqual(syncUnchanged.unchangedNodeIds, [ids.userId])

        // 4. External tool-exchange edit -> invalidates changed call's toolMeta, keeps untouched call's toolMeta, strips replayState
        const toolFile = backend.getNodeFilePath(ids.toolId)!
        const toolRaw = JSON.parse(readFileSync(toolFile, 'utf8')) as ToolExchangeBody
        toolRaw.results[0]!.content = 'MODIFIED_TOOL_RESULT_CONTENT'
        writeFileSync(toolFile, `${JSON.stringify(toolRaw, null, 2)}\n`, 'utf8')

        const matTool = backend.materialize()
        const toolItem = matTool.items.find((it) => it.nodeId === ids.toolId)
        assert.ok(toolItem)
        assert.equal(toolItem.signatureStripped, true, 'replayState must be stripped after external tool-exchange edit')
        const assistantToolMsg = toolItem.messages[0]
        assert.equal(assistantToolMsg?.role, 'assistant')
        if (assistantToolMsg?.role === 'assistant') {
          assert.equal(assistantToolMsg.replayState, undefined)
        }
        const toolMetaAfter = backend.getNodeMeta(ids.toolId)?.toolMeta
        assert.equal(toolMetaAfter?.call_1, undefined, 'modified call_1 toolMeta must be invalidated')
        assert.ok(toolMetaAfter?.call_2, 'unmodified call_2 toolMeta must remain valid')
        assert.ok(backend.search('MODIFIED_TOOL_RESULT_CONTENT').some((h) => h.nodeId === ids.toolId))

        // 5. Corrupt tool.json -> throws ContextValidationError AND leaves previous valid DB/FTS/revision intact
        const revBeforeCorrupt = backend.getRevision()
        const bodyRecBeforeCorrupt = backend.getBodyFileRecord(ids.toolId)
        const savedValidToolRaw = readFileSync(toolFile, 'utf8')

        writeFileSync(toolFile, '{ not valid json', 'utf8')
        assert.throws(() => backend.syncBodyFile(ids.toolId), ContextValidationError)
        assert.throws(() => backend.materialize(), ContextValidationError)
        assert.throws(() => backend.reconcileAllBodyFiles(), ContextValidationError)
        assert.equal(backend.getRevision(), revBeforeCorrupt)
        assert.deepEqual(backend.getBodyFileRecord(ids.toolId), bodyRecBeforeCorrupt)
        assert.ok(backend.search('MODIFIED_TOOL_RESULT_CONTENT').some((h) => h.nodeId === ids.toolId))

        // Semantically invalid tool-exchange (missing matching result for call_2)
        const brokenAtomicTool = structuredClone(toolRaw)
        brokenAtomicTool.results = [brokenAtomicTool.results[0]!]
        writeFileSync(toolFile, JSON.stringify(brokenAtomicTool), 'utf8')
        assert.throws(() => backend.syncBodyFile(ids.toolId), ContextValidationError)
        assert.equal(backend.getRevision(), revBeforeCorrupt)

        // Restore valid tool file
        writeFileSync(toolFile, savedValidToolRaw, 'utf8')

        // 6. Deleted active bodyFile -> throws ContextValidationError without polluting DB/FTS
        const savedUserRaw = readFileSync(userFile, 'utf8')
        const revBeforeDelete = backend.getRevision()
        unlinkSync(userFile)
        assert.throws(() => backend.syncBodyFile(ids.userId), ContextValidationError)
        assert.throws(() => backend.materialize(), ContextValidationError)
        assert.equal(backend.getRevision(), revBeforeDelete)
        assert.ok(backend.search('ATOMIC_RENAME_PAYLOAD_777').some((h) => h.nodeId === ids.userId))
        writeFileSync(userFile, savedUserRaw, 'utf8')
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] syncBodyFile accepts leading "./" relative path', () => {
    withTempDir('dsh-rel-dot-slash-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Dot Slash Path' })
      const u = store.applyOp({ type: 'node.create', kind: 'user', title: 'U', text: 'initial text' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: u })
      store.close()

      const backend = SqliteContextBackend.open(dir)
      try {
        const rel = backend.getNodeMeta(u)!.bodyFile!
        writeFileSync(join(dir, rel), 'edited via dot slash path', 'utf8')
        const res = backend.syncBodyFile(`./${rel}`)
        assert.deepEqual(res.changedNodeIds, [u])
      } finally {
        backend.close()
      }
    })
  })

  it('[Adversarial] materialize() remains atomic (no partial DB mutation) when one active file is edited and a later active file is corrupt', () => {
    withTempDir('dsh-mat-partial-corrupt-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Partial Corrupt' })
      const u = store.applyOp({ type: 'node.create', kind: 'user', title: 'U', text: 'ORIGINAL_USER_TEXT' }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: u })
      const t = store.applyOp({
        type: 'node.create',
        kind: 'tool-exchange',
        title: 'T',
        toolExchange: makeToolExchange('c1', 'ORIGINAL_TOOL_TEXT'),
      }).createdId!
      store.applyOp({ type: 'placement.append', nodeId: t })
      store.close()

      const backend = SqliteContextBackend.open(dir)
      try {
        const revBefore = backend.getRevision()
        const userFile = backend.getNodeFilePath(u)!
        const toolFile = backend.getNodeFilePath(t)!

        // Edit earlier active node legitimately, corrupt later active node
        writeFileSync(userFile, 'PARTIAL_EDITED_USER_TEXT', 'utf8')
        writeFileSync(toolFile, '{BROKEN_JSON', 'utf8')

        assert.throws(() => backend.materialize(), ContextValidationError)
        // If materialize is atomic on external sync failure, DB revision & FTS must remain at revBefore
        assert.equal(
          backend.getRevision(),
          revBefore,
          'failed materialize() must not partially commit earlier active file edits to SQLite',
        )
        assert.equal(backend.search('PARTIAL_EDITED_USER_TEXT').length, 0)
        assert.equal(backend.search('ORIGINAL_USER_TEXT').length, 1)
      } finally {
        backend.close()
      }
    })
  })
})

describe('Suite 5: Import crash recovery, corrupt target recovery, and repeat-import idempotency', () => {
  it('leaves zero corrupt DB or staging sidecars on mid-import crash, succeeds on retry, and preserves later SQLite revisions on repeat import', () => {
    withTempDir('dsh-import-crash-', (dir) => {
      const { ids } = createComplexSyntheticWorkspace(dir)
      const targetDbPath = SqliteContextBackend.getDbPath(dir)

      // 1. Simulate crash right before atomic publish
      let observedStagingPath = ''
      assert.throws(() => {
        importYamlWorkspaceToSqlite(dir, {
          beforeAtomicPublish: (stagingDbPath) => {
            observedStagingPath = stagingDbPath
            assert.ok(existsSync(stagingDbPath), 'staging DB must exist when beforeAtomicPublish fires')
            throw new Error('SIMULATED_POWER_LOSS')
          },
        })
      }, /SIMULATED_POWER_LOSS/)

      assert.equal(existsSync(targetDbPath), false, 'target context.sqlite must not exist after failed initial import')
      assert.equal(existsSync(observedStagingPath), false, 'staging tmp DB must be cleaned up on crash')
      const leftovers = readdirSync(dir).filter((f) => f.includes('.importing.'))
      assert.deepEqual(leftovers, [], 'no staging tmp or WAL/SHM sidecars may remain')

      // 2. Retry succeeds cleanly
      const firstOk = importYamlWorkspaceToSqlite(dir)
      assert.equal(firstOk.alreadyImported, false)
      assert.ok(existsSync(targetDbPath))

      // 3. Make a new SQLite revision (without touching graph.yaml backup)
      let backend = SqliteContextBackend.open(dir)
      let bumpedRev = 0
      try {
        const g = backend.loadGraph()
        const next = structuredClone(g)
        next.revision = g.revision + 1
        next.title = 'Post-Import SQLite Title'
        const bodies = new Map<string, LoadedNodeContent>()
        for (const n of Object.values(next.nodes)) {
          if (n.bodyFile) {
            const b = backend.readNodeBody(n.id, { syncExternal: false })
            if (b) bodies.set(n.id, b)
          }
        }
        backend.commitGraph(g, next, bodies, { keepObsoleteBodyFiles: true })
        bumpedRev = backend.getRevision()
      } finally {
        backend.close()
      }

      // 4. Repeat import must be idempotent (alreadyImported: true) and preserve bumped revision
      const repeat = importYamlWorkspaceToSqlite(dir)
      assert.equal(repeat.alreadyImported, true)
      backend = SqliteContextBackend.open(dir)
      try {
        assert.equal(backend.getRevision(), bumpedRev)
        assert.equal(backend.loadGraph().title, 'Post-Import SQLite Title')
      } finally {
        backend.close()
      }

      // 5. Failed forced re-import must keep the previously published valid DB intact
      assert.throws(() => {
        importYamlWorkspaceToSqlite(dir, {
          force: true,
          beforeAtomicPublish: () => {
            throw new Error('FORCED_REIMPORT_CRASH')
          },
        })
      }, /FORCED_REIMPORT_CRASH/)
      backend = SqliteContextBackend.open(dir)
      try {
        assert.equal(backend.getRevision(), bumpedRev)
        assert.equal(backend.loadGraph().title, 'Post-Import SQLite Title')
      } finally {
        backend.close()
      }

      // 6. Online import MUST reject damaged target DBs without overwriting; explicit offline `{ force: true }` recovers them
      // 6a: Garbage bytes
      writeFileSync(targetDbPath, 'NOT_A_SQLITE_DATABASE_AT_ALL', 'utf8')
      assert.throws(() => SqliteContextBackend.open(dir), ContextValidationError)
      assert.throws(() => importYamlWorkspaceToSqlite(dir), ContextValidationError)
      assert.equal(readFileSync(targetDbPath, 'utf8'), 'NOT_A_SQLITE_DATABASE_AT_ALL')
      const recA = importYamlWorkspaceToSqlite(dir, { force: true })
      assert.equal(recA.alreadyImported, false)
      backend = SqliteContextBackend.open(dir)
      assert.equal(verifyWorkspaceEquivalence(dir, backend).equivalent, true)
      backend.close()

      // 6b: Empty 0-byte file
      writeFileSync(targetDbPath, '', 'utf8')
      assert.throws(() => SqliteContextBackend.open(dir), ContextValidationError)
      assert.throws(() => importYamlWorkspaceToSqlite(dir), ContextValidationError)
      assert.equal(statSync(targetDbPath).size, 0)
      const recB = importYamlWorkspaceToSqlite(dir, { force: true })
      assert.equal(recB.alreadyImported, false)
      backend = SqliteContextBackend.open(dir)
      assert.equal(verifyWorkspaceEquivalence(dir, backend).equivalent, true)
      backend.close()

      // 6c: Incomplete import_status='importing'
      const rawDb = new DatabaseSync(targetDbPath)
      rawDb.exec("UPDATE workspace_meta SET import_status = 'importing' WHERE singleton = 1")
      rawDb.close()
      assert.throws(() => SqliteContextBackend.open(dir), ContextValidationError)
      assert.throws(() => importYamlWorkspaceToSqlite(dir), ContextValidationError)
      const recC = importYamlWorkspaceToSqlite(dir, { force: true })
      assert.equal(recC.alreadyImported, false)
      backend = SqliteContextBackend.open(dir)
      assert.equal(verifyWorkspaceEquivalence(dir, backend).equivalent, true)
      assert.ok(backend.getNodeMeta(ids.userId))
      backend.close()
    })
  })

  it('[Adversarial] SqliteContextBackend.open() should not mutate an unsupported future schema_version DB or empty file before rejecting it', () => {
    withTempDir('dsh-open-readonly-check-', (dir) => {
      const dbPath = SqliteContextBackend.getDbPath(dir)
      writeFileSync(dbPath, '', 'utf8')
      assert.throws(() => SqliteContextBackend.open(dir), ContextValidationError)
      assert.equal(
        statSync(dbPath).size,
        0,
        'open() should reject a corrupt 0-byte file without initializing tables into it',
      )
    })
  })
})

describe('Suite 6: 90% and 99% masking hot-path zero hidden reads & hidden-zone fault isolation', () => {
  function buildMaskedWorkspace(dir: string, totalLinear: number, visibleTail: number, sideBranches: number): {
    hiddenNodeIds: Set<string>
    sideNodeIds: Set<string>
    visibleNodeIds: Set<string>
    tipPlacementId: string
  } {
    const now = Date.now()
    const nodes: ContextWorkspaceGraph['nodes'] = {}
    const placements: ContextWorkspaceGraph['placements'] = {}
    const bodies = new Map<string, LoadedNodeContent>()

    const hiddenNodeIds = new Set<string>()
    const sideNodeIds = new Set<string>()
    const visibleNodeIds = new Set<string>()

    let parentId: string | null = null
    const hiddenCount = totalLinear - visibleTail

    for (let i = 0; i < totalLinear; i += 1) {
      const nid = `n_lin_${i}`
      const pid = `p_lin_${i}`
      const isHidden = i < hiddenCount
      const kind = i % 2 === 0 ? 'user' : 'assistant'
      nodes[nid] = {
        id: nid,
        kind,
        title: `Linear ${i}`,
        bodyFile: `nodes/${nid}.md`,
        createdAt: now + i,
        updatedAt: now + i,
      }
      placements[pid] = {
        id: pid,
        nodeId: nid,
        parentId,
        ...(isHidden ? { omitted: true } : {}),
        createdAt: now + i,
      }
      bodies.set(nid, { text: `Linear message #${i} payload `.repeat(10) })
      if (isHidden) hiddenNodeIds.add(nid)
      else visibleNodeIds.add(nid)
      parentId = pid
    }

    // Add side branches off early nodes (non-omitted, but not on active cursor path)
    for (let b = 0; b < sideBranches; b += 1) {
      let sideParent: string | null = `p_lin_${Math.min(b * 3, Math.max(0, hiddenCount - 1))}`
      for (let j = 0; j < 10; j += 1) {
        const nid = `n_side_${b}_${j}`
        const pid = `p_side_${b}_${j}`
        const isTool = j === 5
        nodes[nid] = {
          id: nid,
          kind: isTool ? 'tool-exchange' : 'assistant',
          title: `Side ${b}-${j}`,
          bodyFile: isTool ? `nodes/${nid}.tool.json` : `nodes/${nid}.md`,
          createdAt: now + totalLinear + b * 100 + j,
          updatedAt: now + totalLinear + b * 100 + j,
        }
        placements[pid] = {
          id: pid,
          nodeId: nid,
          parentId: sideParent,
          createdAt: now + totalLinear + b * 100 + j,
        }
        if (isTool) {
          bodies.set(nid, { toolExchange: makeToolExchange(`c_${b}_${j}`, `side tool ${b}-${j}`) })
        } else {
          bodies.set(nid, { text: `Side branch ${b} msg ${j}` })
        }
        sideNodeIds.add(nid)
        sideParent = pid
      }
    }

    const tipPlacementId = `p_lin_${totalLinear - 1}`
    const graph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: `ws_mask_${totalLinear}`,
      title: `Mask ${hiddenCount}/${totalLinear}`,
      revision: 1,
      activeCursor: { kind: 'placement', placementId: tipPlacementId },
      nodes,
      placements,
      slices: {},
    }

    const backend = SqliteContextBackend.create(dir, graph, bodies)
    backend.close()
    return { hiddenNodeIds, sideNodeIds, visibleNodeIds, tipPlacementId }
  }

  it('performs strictly 0 hidden/side-branch body file reads under 90% masking and isolates hidden-zone disk corruption', () => {
    withTempDir('dsh-mask-90-', (dir) => {
      const { hiddenNodeIds, sideNodeIds, visibleNodeIds } = buildMaskedWorkspace(dir, 200, 20, 4)
      const backend = SqliteContextBackend.open(dir)
      try {
        const readNodes: string[] = []
        const mat = backend.materialize({
          onBodyFileRead: (nodeId) => {
            readNodes.push(nodeId)
          },
        })

        assert.equal(mat.items.length, 20)
        assert.equal(readNodes.length, 20)
        for (const nid of readNodes) {
          assert.equal(hiddenNodeIds.has(nid), false, `hidden node ${nid} must NEVER be read`)
          assert.equal(sideNodeIds.has(nid), false, `side-branch node ${nid} must NEVER be read`)
          assert.equal(visibleNodeIds.has(nid), true, `only visible nodes may be read`)
        }

        // Corrupt a side-branch tool.json AND delete a hidden omitted .md file
        const hiddenToDelete = [...hiddenNodeIds][0]!
        const sideToolToCorrupt = [...sideNodeIds].find((id) => id.endsWith('_5'))!
        unlinkSync(backend.getNodeFilePath(hiddenToDelete)!)
        writeFileSync(backend.getNodeFilePath(sideToolToCorrupt)!, '{CORRUPT_SIDE_TOOL', 'utf8')

        // Active hot-path materialize() must STILL succeed with 0 hidden reads!
        const readAfterCorrupt: string[] = []
        const matAfter = backend.materialize({
          onBodyFileRead: (nodeId) => {
            readAfterCorrupt.push(nodeId)
          },
        })
        assert.equal(matAfter.items.length, 20)
        assert.equal(readAfterCorrupt.length, 20)
        assert.deepEqual(matAfter.prefixHashes, mat.prefixHashes)

        // Full cold reconciliation must detect BOTH damaged hidden/side files and throw without bumping revision
        const revBefore = backend.getRevision()
        assert.throws(
          () => backend.reconcileAllBodyFiles(),
          (err: unknown) => {
            assert.ok(err instanceof ContextValidationError)
            assert.ok(err.issues.some((m) => m.includes(hiddenToDelete)))
            assert.ok(err.issues.some((m) => m.includes(sideToolToCorrupt)))
            return true
          },
        )
        assert.equal(backend.getRevision(), revBefore)
      } finally {
        backend.close()
      }
    })
  })

  it('performs strictly 0 hidden body reads under 99% masking (500 nodes, 495 omitted, 5 visible)', () => {
    withTempDir('dsh-mask-99-', (dir) => {
      const { hiddenNodeIds, sideNodeIds, visibleNodeIds } = buildMaskedWorkspace(dir, 500, 5, 2)
      const backend = SqliteContextBackend.open(dir)
      try {
        const readNodes: string[] = []
        const mat = backend.materialize({
          onBodyFileRead: (nodeId) => {
            readNodes.push(nodeId)
          },
        })
        assert.equal(mat.items.length, 5)
        assert.equal(readNodes.length, 5)
        for (const nid of readNodes) {
          assert.equal(hiddenNodeIds.has(nid), false)
          assert.equal(sideNodeIds.has(nid), false)
          assert.equal(visibleNodeIds.has(nid), true)
        }
      } finally {
        backend.close()
      }
    })
  })

  it('deduplicates body reads when the same node appears in both omitted and multiple active placements', () => {
    withTempDir('dsh-mask-dedup-', (dir) => {
      const now = Date.now()
      const graph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_dedup',
        title: 'Dedup Reads',
        revision: 1,
        activeCursor: { kind: 'placement', placementId: 'p3' },
        nodes: {
          n_shared: { id: 'n_shared', kind: 'user', title: 'Shared', bodyFile: 'nodes/n_shared.md', createdAt: now, updatedAt: now },
          n_hidden: { id: 'n_hidden', kind: 'assistant', title: 'Hidden', bodyFile: 'nodes/n_hidden.md', createdAt: now, updatedAt: now },
        },
        placements: {
          p0: { id: 'p0', nodeId: 'n_hidden', parentId: null, omitted: true, createdAt: now },
          p1: { id: 'p1', nodeId: 'n_shared', parentId: 'p0', omitted: true, createdAt: now + 1 },
          p2: { id: 'p2', nodeId: 'n_shared', parentId: 'p1', createdAt: now + 2 },
          p3: { id: 'p3', nodeId: 'n_shared', parentId: 'p2', createdAt: now + 3 },
        },
        slices: {},
      }
      const bodies = new Map<string, LoadedNodeContent>([
        ['n_shared', { text: 'Shared visible body' }],
        ['n_hidden', { text: 'Hidden body never read' }],
      ])
      const backend = SqliteContextBackend.create(dir, graph, bodies)
      try {
        const readNodes: string[] = []
        const mat = backend.materialize({
          onBodyFileRead: (nodeId) => readNodes.push(nodeId),
        })
        assert.equal(mat.items.length, 2)
        assert.deepEqual(readNodes, ['n_shared'], 'shared active node must be read at most once and hidden node 0 times')
      } finally {
        backend.close()
      }
    })
  })
})

describe('Suite 7: Multi-connection CAS, unique no-clobber body paths, and safe deferred GC', () => {
  it('rejects stale multi-connection commitGraph with SqliteConflictError and cleans up uncommitted body files', () => {
    withTempDir('dsh-sqlite-cas-', (dir) => {
      const now = Date.now()
      const initGraph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_cas',
        title: 'CAS Test',
        revision: 1,
        activeCursor: { kind: 'placement', placementId: 'p1' },
        nodes: {
          n1: { id: 'n1', kind: 'user', title: 'Prompt', bodyFile: 'nodes/n1.md', createdAt: now, updatedAt: now },
        },
        placements: {
          p1: { id: 'p1', nodeId: 'n1', parentId: null, createdAt: now },
        },
        slices: {},
      }
      const initBodies = new Map<string, LoadedNodeContent>([['n1', { text: 'v1 initial' }]])
      const created = SqliteContextBackend.create(dir, initGraph, initBodies)
      created.close()

      const connA = SqliteContextBackend.open(dir)
      const connB = SqliteContextBackend.open(dir)
      try {
        const snapA = connA.loadGraph()
        const snapB = connB.loadGraph()
        assert.equal(snapA.revision, 1)
        assert.equal(snapB.revision, 1)

        // Connection A commits rev 1 -> 2
        const nextA = structuredClone(snapA)
        nextA.revision = 2
        const bodiesA = new Map<string, LoadedNodeContent>([['n1', { text: 'v2 from connection A' }]])
        connA.commitGraph(snapA, nextA, bodiesA)
        const fileA = nextA.nodes.n1!.bodyFile!
        assert.equal(readFileSync(join(dir, fileA), 'utf8'), 'v2 from connection A')

        // Connection B tries to commit stale rev 1 -> 2: MUST reject with SqliteConflictError
        const nextB = structuredClone(snapB)
        nextB.revision = 2
        const bodiesB = new Map<string, LoadedNodeContent>([['n1', { text: 'stale overwrite from B' }]])
        assert.throws(
          () => connB.commitGraph(snapB, nextB, bodiesB),
          (err: unknown) =>
            err instanceof SqliteConflictError
            && err.expectedRevision === 1
            && err.actualRevision === 2,
        )

        // Connection B's newly allocated bodyFile must have been rolled back & cleaned up;
        // Connection A's bodyFile and SQLite state must remain completely untouched.
        const fileB = nextB.nodes.n1!.bodyFile!
        assert.notEqual(fileB, fileA, 'unique versioned paths must never collide across writers at same revision')
        assert.equal(existsSync(join(dir, fileB)), false, 'rolled-back writer body file must be removed')
        assert.equal(connA.getRevision(), 2)
        assert.equal(connA.readNodeBody('n1', { syncExternal: false })?.text, 'v2 from connection A')
        assert.equal(readFileSync(join(dir, fileA), 'utf8'), 'v2 from connection A')
      } finally {
        connA.close()
        connB.close()
      }
    })
  })

  it('defers obsolete body file GC by default and safely prunes while honoring preserveRelPaths', () => {
    withTempDir('dsh-sqlite-gc-', (dir) => {
      const now = Date.now()
      const initGraph: ContextWorkspaceGraph = {
        version: CONTEXT_GRAPH_VERSION,
        id: 'ws_gc',
        title: 'Deferred GC Test',
        revision: 1,
        activeCursor: { kind: 'placement', placementId: 'p1' },
        nodes: {
          n1: { id: 'n1', kind: 'user', title: 'Prompt', bodyFile: 'nodes/n1.md', createdAt: now, updatedAt: now },
        },
        placements: {
          p1: { id: 'p1', nodeId: 'n1', parentId: null, createdAt: now },
        },
        slices: {},
      }
      const backend = SqliteContextBackend.create(dir, initGraph, new Map([['n1', { text: 'rev1' }]]))
      try {
        // Default commitGraph (without keepObsoleteBodyFiles: false) keeps previous bodyFile for reader/undo safety
        const g1 = backend.loadGraph()
        const fileRev1 = g1.nodes.n1!.bodyFile!
        const g2 = structuredClone(g1)
        g2.revision = 2
        backend.commitGraph(g1, g2, new Map([['n1', { text: 'rev2' }]]))
        const fileRev2 = g2.nodes.n1!.bodyFile!
        assert.notEqual(fileRev2, fileRev1)
        assert.equal(existsSync(join(dir, fileRev1)), true, 'default commitGraph defers GC')
        assert.equal(existsSync(join(dir, fileRev2)), true)

        const g3 = structuredClone(g2)
        g3.revision = 3
        backend.commitGraph(g2, g3, new Map([['n1', { text: 'rev3' }]]))
        const fileRev3 = g3.nodes.n1!.bodyFile!
        assert.equal(existsSync(join(dir, fileRev1)), true)
        assert.equal(existsSync(join(dir, fileRev2)), true)
        assert.equal(existsSync(join(dir, fileRev3)), true)

        // Prune unreferenced files while preserving rev2 (e.g. held by an active undo stack)
        const removed1 = backend.pruneUnreferencedBodyFiles({
          preserveRelPaths: new Set([fileRev2]),
        })
        assert.deepEqual(removed1, [fileRev1])
        assert.equal(existsSync(join(dir, fileRev1)), false)
        assert.equal(existsSync(join(dir, fileRev2)), true, 'preserved undo file must survive prune')
        assert.equal(existsSync(join(dir, fileRev3)), true, 'live active file must never be pruned')

        // Prune again without preserveRelPaths removes rev2 while keeping active rev3 intact
        const removed2 = backend.pruneUnreferencedBodyFiles()
        assert.deepEqual(removed2, [fileRev2])
        assert.equal(existsSync(join(dir, fileRev2)), false)
        assert.equal(existsSync(join(dir, fileRev3)), true)
      } finally {
        backend.close()
      }
    })
  })
})
