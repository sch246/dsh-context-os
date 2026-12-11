import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, it } from 'node:test'
import YAML from 'yaml'
import {
  CONTEXT_GRAPH_VERSION,
  ContextValidationError,
  ContextWorkspaceStore,
  SQLITE_DB_FILENAME,
  SQLITE_SCHEMA_VERSION,
  SqliteContextBackend,
  allocateSlotId,
  collectUsedSlotIds,
  ensureGraphSlotIds,
  validateWorkspaceGraph,
  type ContextWorkspaceGraph,
} from '../src/index.ts'

function withTempDir(prefix: string, fn: (dir: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  try {
    fn(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function assertAllSlotIdsUnique(graph: ContextWorkspaceGraph): Set<string> {
  const seen = new Set<string>()
  for (const p of Object.values(graph.placements)) {
    assert.ok(p.slotId, `placement "${p.id}" must have slotId`)
    assert.equal(seen.has(p.slotId), false, `duplicate slotId "${p.slotId}" at placement "${p.id}"`)
    seen.add(p.slotId)
  }
  for (const n of Object.values(graph.nodes)) {
    if (n.kind === 'container' && (n.children?.length ?? 0) > 0) {
      assert.equal(n.childSlotIds?.length, n.children?.length, `container "${n.id}" childSlotIds length mismatch`)
      for (const sid of n.childSlotIds ?? []) {
        assert.equal(seen.has(sid), false, `duplicate slotId "${sid}" in container "${n.id}"`)
        seen.add(sid)
      }
    }
  }
  for (const s of Object.values(graph.slices)) {
    if (s.nodeIds.length > 0) {
      assert.equal(s.itemSlotIds?.length, s.nodeIds.length, `slice "${s.id}" itemSlotIds length mismatch`)
      for (const sid of s.itemSlotIds ?? []) {
        assert.equal(seen.has(sid), false, `duplicate slotId "${sid}" in slice "${s.id}"`)
        seen.add(sid)
      }
    }
  }
  return seen
}

describe('Stage 3B: SQLite v1->v2 migration, permanent slot IDs, A1 stepId, and runtime store wiring', () => {
  it('migrates SQLite schema v1 databases to v2 atomically with deterministic slotId backfill and rejects future versions read-only', () => {
    withTempDir('dsh-v1-migrate-', (dir) => {
      const dbPath = join(dir, SQLITE_DB_FILENAME)
      mkdirSync(join(dir, 'nodes'), { recursive: true })
      writeFileSync(join(dir, 'nodes/n1.md'), 'User prompt', 'utf8')
      writeFileSync(join(dir, 'nodes/n2.md'), 'Assistant reply', 'utf8')

      // Construct a strict v1 schema database (without next_slot_seq, step_id, or slot_id columns)
      const now = 1700000000000
      const rawDb = new DatabaseSync(dbPath)
      rawDb.exec(`
        CREATE TABLE workspace_meta (
          singleton               INTEGER PRIMARY KEY CHECK (singleton = 1),
          schema_version          INTEGER NOT NULL,
          graph_version           INTEGER NOT NULL,
          workspace_id            TEXT NOT NULL,
          title                   TEXT NOT NULL,
          revision                INTEGER NOT NULL DEFAULT 0,
          project_root            TEXT,
          lineage_json            TEXT,
          active_cursor_json      TEXT NOT NULL,
          import_status           TEXT NOT NULL DEFAULT 'ready',
          import_source_yaml_hash TEXT,
          imported_at             INTEGER,
          updated_at              INTEGER NOT NULL
        );
        CREATE TABLE nodes (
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
          has_children_array        INTEGER NOT NULL DEFAULT 0,
          has_sources_array         INTEGER NOT NULL DEFAULT 0,
          created_at                INTEGER NOT NULL,
          updated_at                INTEGER NOT NULL
        );
        CREATE TABLE container_children (
          container_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
          position     INTEGER NOT NULL,
          child_id     TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          PRIMARY KEY (container_id, position)
        );
        CREATE TABLE node_sources (
          node_id   TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
          position  INTEGER NOT NULL,
          source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          PRIMARY KEY (node_id, position)
        );
        CREATE TABLE placements (
          id             TEXT PRIMARY KEY,
          node_id        TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          parent_id      TEXT REFERENCES placements(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          omitted        INTEGER,
          label          TEXT,
          has_folded_ids INTEGER NOT NULL DEFAULT 0,
          created_at     INTEGER NOT NULL
        );
        CREATE TABLE placement_folded_ids (
          placement_id        TEXT NOT NULL REFERENCES placements(id) ON DELETE CASCADE,
          position            INTEGER NOT NULL,
          folded_placement_id TEXT NOT NULL,
          PRIMARY KEY (placement_id, position)
        );
        CREATE TABLE slices (
          id         TEXT PRIMARY KEY,
          title      TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE slice_items (
          slice_id TEXT NOT NULL REFERENCES slices(id) ON DELETE CASCADE,
          position INTEGER NOT NULL,
          node_id  TEXT NOT NULL REFERENCES nodes(id) ON DELETE RESTRICT DEFERRABLE INITIALLY DEFERRED,
          PRIMARY KEY (slice_id, position)
        );
        CREATE TABLE node_body_files (
          node_id      TEXT PRIMARY KEY REFERENCES nodes(id) ON DELETE CASCADE,
          rel_path     TEXT NOT NULL,
          kind         TEXT NOT NULL,
          content_hash TEXT NOT NULL,
          byte_size    INTEGER NOT NULL,
          mtime_ms     REAL NOT NULL,
          updated_at   INTEGER NOT NULL
        );
        CREATE VIRTUAL TABLE node_fts USING fts5(node_id UNINDEXED, title, body_text, tokenize = 'trigram');
      `)

      rawDb
        .prepare(
          `INSERT INTO workspace_meta (singleton, schema_version, graph_version, workspace_id, title, revision, active_cursor_json, import_status, updated_at)
           VALUES (1, 1, 1, 'ws_v1', 'Legacy SQLite v1', 3, ?, 'ready', ?)`,
        )
        .run(JSON.stringify({ kind: 'placement', placementId: 'p_grp' }), now)

      const insertNode = rawDb.prepare(
        `INSERT INTO nodes (id, kind, title, body_file, has_children_array, has_sources_array, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      )
      insertNode.run('n1', 'user', 'U1', 'nodes/n1.md', 0, now, now)
      insertNode.run('n2', 'assistant', 'A1', 'nodes/n2.md', 0, now + 1, now + 1)
      insertNode.run('n_grp', 'container', 'Group', null, 1, now + 2, now + 2)

      rawDb.prepare('INSERT INTO container_children (container_id, position, child_id) VALUES (?, ?, ?)').run('n_grp', 0, 'n1')
      rawDb.prepare('INSERT INTO container_children (container_id, position, child_id) VALUES (?, ?, ?)').run('n_grp', 1, 'n2')

      rawDb.prepare('INSERT INTO placements (id, node_id, parent_id, created_at) VALUES (?, ?, ?, ?)').run('p_root', 'n1', null, now)
      rawDb.prepare('INSERT INTO placements (id, node_id, parent_id, created_at) VALUES (?, ?, ?, ?)').run('p_grp', 'n_grp', 'p_root', now + 1)

      rawDb.prepare('INSERT INTO slices (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)').run('s1', 'Slice 1', now, now)
      rawDb.prepare('INSERT INTO slice_items (slice_id, position, node_id) VALUES (?, ?, ?)').run('s1', 0, 'n2')
      rawDb.close()

      // Open via ContextWorkspaceStore -> triggers transparent v1 -> v2 migration
      const store = ContextWorkspaceStore.open(dir)
      try {
        const g = store.getGraph()
        assert.equal(g.id, 'ws_v1')
        assert.equal(g.revision, 3)
        // Deterministic order: placements (p_root=c1, p_grp=c2), container children (n_grp[0]=c3, n_grp[1]=c4), slice items (s1[0]=c5)
        assert.equal(g.placements.p_root?.slotId, 'c1')
        assert.equal(g.placements.p_grp?.slotId, 'c2')
        assert.deepEqual(g.nodes.n_grp?.childSlotIds, ['c3', 'c4'])
        assert.deepEqual(g.slices.s1?.itemSlotIds, ['c5'])
        assert.equal(g.nextSlotSeq, 6)
        assertAllSlotIdsUnique(g)
      } finally {
        store.close()
      }

      // Verify schema_version is now 2 and re-opening is idempotent
      const verifyDb = new DatabaseSync(dbPath, { readOnly: true })
      const verRow = verifyDb.prepare('SELECT schema_version, next_slot_seq FROM workspace_meta WHERE singleton = 1').get() as {
        schema_version: number
        next_slot_seq: number
      }
      verifyDb.close()
      assert.equal(verRow.schema_version, SQLITE_SCHEMA_VERSION)
      assert.equal(verRow.next_slot_seq, 6)

      const reopened = SqliteContextBackend.open(dir)
      try {
        assert.equal(reopened.loadGraph().nextSlotSeq, 6)
        assert.deepEqual(
          reopened.resolvePlacementChain('p_grp').map((p) => p.slotId),
          ['c1', 'c2'],
        )
        assert.deepEqual(reopened.getNodeMeta('n_grp')?.childSlotIds, ['c3', 'c4'])
      } finally {
        reopened.close()
      }

      // Future schema version (> SQLITE_SCHEMA_VERSION) must be rejected without modifying the file
      const bumpDb = new DatabaseSync(dbPath)
      bumpDb.exec('UPDATE workspace_meta SET schema_version = 99 WHERE singleton = 1')
      bumpDb.close()
      const beforeBytes = readFileSync(dbPath)
      assert.throws(() => SqliteContextBackend.open(dir), ContextValidationError)
      assert.deepEqual(readFileSync(dbPath), beforeBytes)
    })
  })

  it('enforces permanent slotId invariants across edit, CoW, move, group/ungroup, clone, paste, [G,G], and undo/redo', () => {
    withTempDir('dsh-slot-invariants-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Slot Invariants' })
      try {
        assert.equal(store.getBackendKind(), 'sqlite')
        assert.equal(existsSync(join(dir, 'graph.yaml')), false, 'new SQLite workspace must not create graph.yaml')
        assert.equal(existsSync(store.getDatabaseFilePath()), true)
        assert.equal(store.getGraph().nextSlotSeq, 1)

        // 1. Create nodes (including A1 reserved stepId) & append placements -> monotonic c1, c2, c3
        const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U1', text: 'First', stepId: 'step_1' }).createdId!
        const p1 = store.applyOp({ type: 'placement.append', nodeId: n1 }).createdId!
        const n2 = store.applyOp({ type: 'node.create', kind: 'assistant', title: 'A1', text: 'Second', stepId: 'step_1' }).createdId!
        const p2 = store.applyOp({ type: 'placement.append', nodeId: n2 }).createdId!
        const n3 = store.applyOp({ type: 'node.create', kind: 'user', title: 'U2', text: 'Third' }).createdId!
        const p3 = store.applyOp({ type: 'placement.append', nodeId: n3 }).createdId!

        let g = store.getGraph()
        assert.equal(g.nodes[n1]?.stepId, 'step_1')
        assert.equal(g.nodes[n2]?.stepId, 'step_1')
        const s1 = g.placements[p1]!.slotId!
        const s2 = g.placements[p2]!.slotId!
        const s3 = g.placements[p3]!.slotId!
        assert.deepEqual([s1, s2, s3], ['c1', 'c2', 'c3'])

        // 2. In-place edit & CoW edit preserve original placement slotId
        store.applyOp({ type: 'node.edit', nodeId: n1, placementId: p1, text: 'First-edited' })
        assert.equal(store.getGraph().placements[p1]?.slotId, s1)

        // Share n2 via a slice so editing p2 triggers CoW replacement of nodeId, keeping p2's slotId!
        const sliceId = store.applyOp({ type: 'slice.create', title: 'S', nodeIds: [n2] }).createdId!
        const sliceItemSlot = store.getGraph().slices[sliceId]!.itemSlotIds![0]!
        assert.notEqual(sliceItemSlot, s2)
        store.applyOp({ type: 'node.edit', nodeId: n2, placementId: p2, text: 'Second-CoW' })
        g = store.getGraph()
        assert.notEqual(g.placements[p2]?.nodeId, n2, 'CoW must allocate a cloned nodeId')
        assert.equal(g.placements[p2]?.slotId, s2, 'CoW nodeId replacement must preserve placement slotId')

        // 3. Top-level reorder & placement.move preserve slotIds
        store.applyOp({ type: 'placement.move', source: { kind: 'placement', placementId: p3 }, target: { kind: 'topSeam', afterPlacementId: null } })
        g = store.getGraph()
        assert.equal(g.placements[p3]?.slotId, s3)
        assert.equal(g.placements[p1]?.slotId, s1)
        assert.equal(g.placements[p2]?.slotId, s2)

        // 4. Pack [p3, p1] into a group -> carried into container.childSlotIds; new group placement gets fresh slotId
        const pGrp = store.applyOp({ type: 'group.create', placementIds: [p3, p1], title: 'Pair' }).createdId!
        g = store.getGraph()
        const grpNodeId = g.placements[pGrp]!.nodeId
        const grpSlot = g.placements[pGrp]!.slotId!
        assert.notEqual(grpSlot, s3)
        assert.notEqual(grpSlot, s1)
        assert.deepEqual(g.nodes[grpNodeId]?.childSlotIds, [s3, s1])

        // 5. Reorder inside group preserves childSlotIds
        store.applyOp({
          type: 'placement.move',
          source: { kind: 'groupChild', ownerPlacementId: pGrp, containerNodeId: grpNodeId, childIndex: 1 },
          target: { kind: 'groupSeam', ownerPlacementId: pGrp, containerNodeId: grpNodeId, targetIndex: 0 },
        })
        g = store.getGraph()
        assert.deepEqual(g.nodes[grpNodeId]?.childSlotIds, [s1, s3])

        // 6. Move top-level p2 into group -> preserves s2
        store.applyOp({
          type: 'placement.move',
          source: { kind: 'placement', placementId: p2 },
          target: { kind: 'groupSeam', ownerPlacementId: pGrp, containerNodeId: grpNodeId, targetIndex: 2 },
        })
        g = store.getGraph()
        assert.deepEqual(g.nodes[grpNodeId]?.childSlotIds, [s1, s3, s2])

        // 7. Create sub-group inside group -> carries [s3, s2] into sub-container, parent gets fresh slot for sub-group edge
        const subGrpId = store.applyOp({
          type: 'group.create',
          ownerPlacementId: pGrp,
          containerPath: [],
          childSteps: [
            { index: 1, expectedNodeId: g.nodes[grpNodeId]!.children![1]! },
            { index: 2, expectedNodeId: g.nodes[grpNodeId]!.children![2]! },
          ],
          title: 'Sub',
        }).createdId!
        g = store.getGraph()
        assert.deepEqual(g.nodes[subGrpId]?.childSlotIds, [s3, s2])
        assert.equal(g.nodes[grpNodeId]?.childSlotIds?.[0], s1)
        assertAllSlotIdsUnique(g)

        // 8. Ungroup sub-group -> carries [s3, s2] back into parent container
        store.applyOp({
          type: 'group.ungroup',
          ownerPlacementId: pGrp,
          path: [{ index: 1, expectedNodeId: subGrpId }],
        })
        g = store.getGraph()
        assert.deepEqual(g.nodes[grpNodeId]?.childSlotIds, [s1, s3, s2])

        // 9. Move child out of group to top-level -> preserves s3
        store.applyOp({
          type: 'placement.move',
          source: { kind: 'groupChild', ownerPlacementId: pGrp, containerNodeId: grpNodeId, childIndex: 1 },
          target: { kind: 'topSeam', afterPlacementId: pGrp },
        })
        g = store.getGraph()
        const movedOutPid = g.activeCursor.kind === 'placement' ? g.activeCursor.placementId : ''
        assert.equal(g.placements[movedOutPid]?.slotId, s3)
        assert.deepEqual(g.nodes[grpNodeId]?.childSlotIds, [s1, s2])

        // 10. Ungroup top-level group -> carries [s1, s2] back to top-level placements
        const firstUnpackedPid = store.applyOp({ type: 'group.ungroup', placementId: pGrp }).createdId!
        g = store.getGraph()
        assert.equal(g.placements[firstUnpackedPid]?.slotId, s1)
        const secondUnpacked = Object.values(g.placements).find((p) => p.parentId === firstUnpackedPid)!
        assert.equal(secondUnpacked.slotId, s2)
        assertAllSlotIdsUnique(g)

        // 11. CloneBranch & Paste allocate brand-new slotIds without colliding with original slots
        const usedBeforeClone = assertAllSlotIdsUnique(g)
        const clonedPid = store.applyOp({
          type: 'placement.editAction',
          placementId: firstUnpackedPid,
          mode: 'cloneBranch',
          text: 'Branched copy',
        }).createdId!
        g = store.getGraph()
        assert.equal(usedBeforeClone.has(g.placements[clonedPid]!.slotId!), false)
        assertAllSlotIdsUnique(g)

        const serialized = store.serializeNode(g.placements[clonedPid]!.nodeId)
        const pastedPid = store.applyOp({
          type: 'placement.paste',
          afterPlacementId: clonedPid,
          blocks: [serialized],
        }).createdId!
        g = store.getGraph()
        assert.notEqual(g.placements[pastedPid]?.slotId, g.placements[clonedPid]?.slotId)
        assertAllSlotIdsUnique(g)

        // 12. Duplicate container reference [G, G] -> each occurrence has distinct slotId; ungrouping one keeps G intact and mints fresh slotIds
        const nLeaf = store.applyOp({ type: 'node.create', kind: 'note', title: 'L', text: 'leaf' }).createdId!
        const nSubDup = store.applyOp({ type: 'node.create', kind: 'container', title: 'DupG', children: [nLeaf] }).createdId!
        const nHost = store.applyOp({ type: 'node.create', kind: 'container', title: 'Host', children: [nSubDup, nSubDup] }).createdId!
        const pHost = store.applyOp({ type: 'placement.append', nodeId: nHost }).createdId!
        g = store.getGraph()
        const hostSlots = g.nodes[nHost]!.childSlotIds!
        assert.equal(hostSlots.length, 2)
        assert.notEqual(hostSlots[0], hostSlots[1], '[G, G] duplicate references must have distinct childSlotIds')
        const subDupOrigSlot = g.nodes[nSubDup]!.childSlotIds![0]!

        store.applyOp({
          type: 'group.ungroup',
          ownerPlacementId: pHost,
          path: [{ index: 1, expectedNodeId: nSubDup }],
        })
        g = store.getGraph()
        assert.equal(g.nodes[nSubDup]?.childSlotIds?.[0], subDupOrigSlot, 'still-referenced G keeps its childSlotId')
        assert.notEqual(g.nodes[nHost]?.childSlotIds?.[1], subDupOrigSlot, 'unpacked copy from shared G gets fresh slotId')
        assertAllSlotIdsUnique(g)

        // 13. Undo preserves monotonic nextSlotSeq so previously allocated slot numbers are NEVER reused
        const seqBeforeUndo = g.nextSlotSeq!
        assert.equal(store.undo(), true)
        const seqAfterUndo = store.getGraph().nextSlotSeq!
        assert.ok(seqAfterUndo >= seqBeforeUndo, 'nextSlotSeq must never roll backward across undo')
        const nPostUndo = store.applyOp({ type: 'node.create', kind: 'note', title: 'AfterUndo', text: 'fresh' }).createdId!
        const pPostUndo = store.applyOp({ type: 'placement.append', nodeId: nPostUndo }).createdId!
        const newSlotNum = Number(store.getGraph().placements[pPostUndo]!.slotId!.slice(1))
        assert.ok(newSlotNum >= seqBeforeUndo, 'post-undo slotId must never reuse an older slot sequence')
        assertAllSlotIdsUnique(store.getGraph())
      } finally {
        store.close()
      }

      // Reopen from disk -> stepId, nextSlotSeq, and all slotIds survive cleanly
      const reopened = ContextWorkspaceStore.open(dir)
      try {
        const g = reopened.getGraph()
        assertAllSlotIdsUnique(g)
        assert.ok(Object.values(g.nodes).some((n) => n.stepId === 'step_1'))
      } finally {
        reopened.close()
      }
    })
  })

  it('validates slotId uniqueness, array alignment, format, and stepId in validateWorkspaceGraph & slot-ids helpers', () => {
    const now = Date.now()
    const baseGraph: ContextWorkspaceGraph = {
      version: CONTEXT_GRAPH_VERSION,
      id: 'ws_val',
      title: 'Validate Slots',
      revision: 1,
      nextSlotSeq: 3,
      activeCursor: { kind: 'placement', placementId: 'p1' },
      nodes: {
        n1: { id: 'n1', kind: 'user', title: 'U', inlineText: 'hi', stepId: 'step_ok', createdAt: now, updatedAt: now },
        n_c: {
          id: 'n_c',
          kind: 'container',
          title: 'C',
          children: ['n1'],
          childSlotIds: ['c2'],
          createdAt: now,
          updatedAt: now,
        },
      },
      placements: {
        p1: { id: 'p1', nodeId: 'n_c', parentId: null, slotId: 'c1', createdAt: now },
      },
      slices: {},
    }
    assert.doesNotThrow(() => validateWorkspaceGraph(baseGraph))

    // Cross-table collision (placement.slotId === container.childSlotIds[0]) must fail
    const dupGraph = structuredClone(baseGraph)
    dupGraph.nodes.n_c!.childSlotIds = ['c1']
    assert.throws(() => validateWorkspaceGraph(dupGraph), ContextValidationError)

    // Length mismatch must fail
    const lenMismatch = structuredClone(baseGraph)
    lenMismatch.nodes.n_c!.childSlotIds = ['c2', 'c3']
    assert.throws(() => validateWorkspaceGraph(lenMismatch), ContextValidationError)

    // Invalid slotId characters (whitespace / path) must fail
    const badSlot = structuredClone(baseGraph)
    badSlot.placements.p1!.slotId = '../bad'
    assert.throws(() => validateWorkspaceGraph(badSlot), ContextValidationError)

    // Empty stepId must fail
    const badStep = structuredClone(baseGraph)
    badStep.nodes.n1!.stepId = '   '
    assert.throws(() => validateWorkspaceGraph(badStep), ContextValidationError)

    // allocateSlotId skips occupied custom/high slot IDs
    const skipGraph = structuredClone(baseGraph)
    skipGraph.nextSlotSeq = 1
    assert.equal(allocateSlotId(skipGraph), 'c3')
    assert.equal(skipGraph.nextSlotSeq, 4)
    assert.equal(collectUsedSlotIds(baseGraph).size, 2)
    assert.equal(ensureGraphSlotIds(baseGraph), false)
  })

  it('transparently imports legacy graph.yaml on open (preserving backup), absorbs direct disk edits, and rejects corrupt tool JSON cleanly', () => {
    withTempDir('dsh-legacy-open-', (dir) => {
      mkdirSync(join(dir, 'nodes'), { recursive: true })
      const now = 1700000000000
      writeFileSync(join(dir, 'nodes/n_u.md'), '初始中文上下文内容', 'utf8')
      writeFileSync(
        join(dir, 'nodes/n_t.tool.json'),
        JSON.stringify({
          calls: [{ callId: 'c1', name: 'read', arguments: '{}' }],
          results: [{ callId: 'c1', name: 'read', content: 'tool result ok' }],
        }),
        'utf8',
      )
      const legacyYaml = YAML.stringify({
        version: 1,
        id: 'ws_legacy_transparent',
        title: 'Legacy Workspace',
        revision: 2,
        activeCursor: { kind: 'placement', placementId: 'p_t' },
        nodes: {
          n_u: { id: 'n_u', kind: 'user', title: 'User', bodyFile: 'nodes/n_u.md', createdAt: now, updatedAt: now },
          n_t: { id: 'n_t', kind: 'tool-exchange', title: 'Tool', bodyFile: 'nodes/n_t.tool.json', createdAt: now + 1, updatedAt: now + 1 },
        },
        placements: {
          p_u: { id: 'p_u', nodeId: 'n_u', parentId: null, createdAt: now },
          p_t: { id: 'p_t', nodeId: 'n_t', parentId: 'p_u', createdAt: now + 1 },
        },
        slices: {},
      })
      const yamlPath = join(dir, 'graph.yaml')
      writeFileSync(yamlPath, legacyYaml, 'utf8')

      // readWorkspaceId works before SQLite import
      assert.equal(ContextWorkspaceStore.readWorkspaceId(dir), 'ws_legacy_transparent')

      // First open transparently creates context.sqlite while leaving original graph.yaml untouched
      const store = ContextWorkspaceStore.open(dir)
      try {
        assert.equal(existsSync(join(dir, SQLITE_DB_FILENAME)), true)
        assert.equal(readFileSync(yamlPath, 'utf8'), legacyYaml, 'original graph.yaml backup must remain byte-for-byte untouched')
        assert.equal(store.getGraph().placements.p_u?.slotId, 'c1')
        assert.equal(store.getGraph().placements.p_t?.slotId, 'c2')

        // Direct Agent edit to nodes/n_u.md -> hot absorbed into materialize() and FTS5 search()
        const userPath = store.getNodeFilePath('n_u')!
        writeFileSync(userPath, '外部编辑后的永久短号检索词', 'utf8')
        assert.equal(store.materialize().messages[0]?.content, '外部编辑后的永久短号检索词')
        const hits = store.search('永久短号')
        assert.equal(hits.length, 1)
        assert.equal(hits[0]?.nodeId, 'n_u')
        assert.equal(hits[0]?.matchMode, 'fts5-trigram')

        // Corrupt tool JSON -> rejected with ContextValidationError and previous valid in-memory & SQLite state preserved
        const toolPath = store.getNodeFilePath('n_t')!
        const validToolRaw = readFileSync(toolPath, 'utf8')
        const revBefore = store.getGraph().revision
        writeFileSync(toolPath, '{NOT_JSON', 'utf8')
        assert.throws(() => store.reload(), ContextValidationError)
        assert.throws(() => store.materialize(), ContextValidationError)
        writeFileSync(toolPath, validToolRaw, 'utf8')
        assert.equal(store.getGraph().revision, revBefore)
        assert.equal(store.materialize().messages[2]?.content, 'tool result ok')
        assert.equal(readFileSync(yamlPath, 'utf8'), legacyYaml, 'graph.yaml backup must still be untouched after SQLite writes')
      } finally {
        store.close()
      }
    })
  })

  it('preserves versioned body files for multi-step undo/redo and prunes dead files once unreachable', () => {
    withTempDir('dsh-undo-gc-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Undo GC Safety' })
      try {
        const n1 = store.applyOp({ type: 'node.create', kind: 'user', title: 'Draft', text: 'version-1' }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: n1 })
        const fileV1 = store.getNodeFilePath(n1)!

        store.applyOp({ type: 'node.edit', nodeId: n1, text: 'version-2' })
        const fileV2 = store.getNodeFilePath(n1)!
        store.applyOp({ type: 'node.edit', nodeId: n1, text: 'version-3' })
        const fileV3 = store.getNodeFilePath(n1)!

        assert.notEqual(fileV1, fileV2)
        assert.notEqual(fileV2, fileV3)
        // All 3 versioned files remain protected by undo stack
        assert.equal(existsSync(fileV1), true)
        assert.equal(existsSync(fileV2), true)
        assert.equal(existsSync(fileV3), true)

        // Multi-step undo -> v2 -> v1
        assert.equal(store.undo(), true)
        assert.equal(store.materialize().messages[0]?.content, 'version-2')
        assert.equal(store.undo(), true)
        assert.equal(store.materialize().messages[0]?.content, 'version-1')

        // Redo -> v2 -> v3
        assert.equal(store.redo(), true)
        assert.equal(store.materialize().messages[0]?.content, 'version-2')
        assert.equal(store.redo(), true)
        assert.equal(store.materialize().messages[0]?.content, 'version-3')

        // Undo back to v1 and make a new edit -> clears redo stack, so v2 and v3 files are pruned!
        assert.equal(store.undo(), true)
        assert.equal(store.undo(), true)
        store.applyOp({ type: 'node.edit', nodeId: n1, text: 'version-4-branch' })
        assert.equal(store.materialize().messages[0]?.content, 'version-4-branch')
        const filesLeft = readdirSync(join(dir, 'nodes'))
        assert.equal(existsSync(fileV2), false, 'discarded redo file v2 should be pruned')
        assert.equal(existsSync(fileV3), false, 'discarded redo file v3 should be pruned')
        assert.equal(existsSync(fileV1), true, 'undo-reachable file v1 must remain preserved')
        assert.ok(filesLeft.length >= 2)
      } finally {
        store.close()
      }
    })
  })

  it('supports store.search() FTS5 Chinese 3-char search and active-view scope filtering', () => {
    withTempDir('dsh-store-search-', (dir) => {
      const store = ContextWorkspaceStore.create(dir, { title: 'Search Test' })
      try {
        const nRoot = store.applyOp({ type: 'node.create', kind: 'user', title: 'Root', text: '系统初始化完毕' }).createdId!
        const pRoot = store.applyOp({ type: 'placement.append', nodeId: nRoot }).createdId!

        const nMain = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: '主分支',
          text: '我们在主分支上验证向量检索与上下文压缩方案。',
        }).createdId!
        store.applyOp({ type: 'placement.append', nodeId: nMain })

        const nSide = store.applyOp({
          type: 'node.create',
          kind: 'assistant',
          title: '旁支实验',
          text: '旁支独有的量子纠缠关键词与上下文压缩记录。',
        }).createdId!
        const pSide = store.applyOp({
          type: 'placement.branch',
          fromPlacementId: pRoot,
          nodeId: nSide,
          moveCursor: false,
        }).createdId!

        // 3-char Chinese FTS5 trigram search across all branches
        const allHits = store.search('上下文', { scope: 'all' })
        assert.equal(allHits.length, 2)
        assert.ok(allHits.every((h) => h.matchMode === 'fts5-trigram'))
        assert.equal(allHits.find((h) => h.nodeId === nMain)?.inActiveView, true)
        assert.equal(allHits.find((h) => h.nodeId === nSide)?.inActiveView, false)

        // Active-view scope excludes side branch
        const activeHits = store.search('上下文', { scope: 'active' })
        assert.equal(activeHits.length, 1)
        assert.equal(activeHits[0]?.nodeId, nMain)

        // Side-branch unique 3-char Chinese query
        assert.equal(store.search('量子纠', { scope: 'active' }).length, 0)
        const sideScoped = store.search('量子纠', {
          scope: 'active',
          cursor: { kind: 'placement', placementId: pSide },
        })
        assert.equal(sideScoped.length, 1)
        assert.equal(sideScoped[0]?.nodeId, nSide)
        assert.equal(sideScoped[0]?.inActiveView, true)
      } finally {
        store.close()
      }
    })
  })
})
