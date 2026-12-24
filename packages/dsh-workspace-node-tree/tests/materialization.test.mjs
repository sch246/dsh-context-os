import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import {
  computeBranchMaterialization,
  parseContextSqliteFile,
  parseSessionLogAsTree,
  scanWorkspace,
  encodeWorkspace,
  clearGraphCaches,
} from '../src/graph.js'

function initP5R5Schema(db) {
  db.exec(`
    CREATE TABLE workspace_meta (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      schema_version INTEGER NOT NULL,
      graph_version INTEGER NOT NULL,
      workspace_id TEXT NOT NULL,
      title TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      next_slot_seq INTEGER NOT NULL DEFAULT 100,
      project_root TEXT,
      lineage_json TEXT,
      active_cursor_json TEXT NOT NULL,
      import_status TEXT NOT NULL DEFAULT 'ready',
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE nodes (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      title TEXT NOT NULL,
      body_file TEXT,
      inline_text TEXT,
      pinned INTEGER,
      auto_group_json TEXT,
      compression_json TEXT,
      message_role TEXT,
      trigger_flag INTEGER,
      model_json TEXT,
      origin_json TEXT,
      has_children_array INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE container_children (
      container_id TEXT NOT NULL,
      position INTEGER NOT NULL,
      child_id TEXT NOT NULL,
      slot_id TEXT,
      PRIMARY KEY (container_id, position)
    );
    CREATE TABLE placements (
      id TEXT PRIMARY KEY,
      node_id TEXT NOT NULL,
      parent_id TEXT,
      slot_id TEXT,
      omitted INTEGER,
      label TEXT,
      has_folded_ids INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE node_body_files (
      node_id TEXT PRIMARY KEY,
      rel_path TEXT NOT NULL,
      kind TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      mtime_ms REAL NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE branch_heads (
      tip_placement_id TEXT PRIMARY KEY,
      view_version_id TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE active_view_cache (
      cache_key TEXT NOT NULL,
      position INTEGER NOT NULL,
      entry_kind TEXT NOT NULL,
      placement_id TEXT,
      fold_id TEXT,
      node_id TEXT NOT NULL,
      slot_id TEXT,
      fold_state_json TEXT,
      PRIMARY KEY (cache_key, position)
    );
  `)
}

test('Counter-example 1: same nodeId reused across distinct slots (retained vs frozen) is distinguished strictly by slot/occurrence', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mat-ce1-'))
  const dbPath = path.join(tmpDir, 'context.sqlite')
  try {
    const db = new DatabaseSync(dbPath)
    initP5R5Schema(db)

    db.prepare(`
      INSERT INTO workspace_meta (singleton, schema_version, graph_version, workspace_id, title, revision, project_root, active_cursor_json, updated_at)
      VALUES (1, 4, 1, 'ce1', 'Slot Reuse', 1, '/tmp/ce1', ?, 1000)
    `).run(JSON.stringify({ kind: 'placement', placementId: 'p_comp' }))

    const insNode = db.prepare(`
      INSERT INTO nodes (id, kind, title, inline_text, pinned, auto_group_json, compression_json, has_children_array, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insBody = db.prepare(`
      INSERT INTO node_body_files (node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at)
      VALUES (?, ?, ?, 'h', ?, 1, 1)
    `)
    const insChild = db.prepare(`
      INSERT INTO container_children (container_id, position, child_id, slot_id) VALUES (?, ?, ?, ?)
    `)
    const insPlacement = db.prepare(`
      INSERT INTO placements (id, node_id, parent_id, slot_id, omitted, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    `)

    // Compression container with same nodeId `n_shared` mounted twice:
    // - slot_retained (retained, NOT frozen)
    // - slot_frozen   (frozen, IN frozenSlotIds)
    insNode.run(
      'n_comp',
      'container',
      '复用槽位压缩组',
      '',
      1,
      null,
      JSON.stringify({ summarySlotId: 'slot_sum', frozenSlotIds: ['slot_frozen'] }),
      1,
      100,
      100,
    )
    insNode.run('n_sum', 'summary', '压缩摘要', '精华摘要', 0, null, null, 0, 101, 101)
    insNode.run('n_shared', 'user', '复用节点', '同一 nodeId 在不同 slot', 1, null, null, 0, 102, 102)
    insBody.run('n_sum', 'nodes/n_sum.md', 'summary', 350)
    insBody.run('n_shared', 'nodes/n_shared.md', 'user', 700)

    insChild.run('n_comp', 0, 'n_sum', 'slot_sum')
    insChild.run('n_comp', 1, 'n_shared', 'slot_retained')
    insChild.run('n_comp', 2, 'n_shared', 'slot_frozen')

    insPlacement.run('p_comp', 'n_comp', null, 'p1', 0, null, 100)
    db.close()

    const tree = parseContextSqliteFile(dbPath, 'ce1')
    const mat = tree.materialization

    assert.equal(mat.branchTipPlacementId, 'p_comp')
    assert.deepEqual(mat.pathPlacementIds, ['p_comp'])
    assert.deepEqual(mat.activePlacementIds, ['p_comp'])
    assert.deepEqual(mat.omittedPlacementIds, [])
    assert.equal(mat.frozenOccurrencesCount, 1)

    // Only summary + retained occurrence enter effectiveOccurrences; frozen slot MUST be excluded
    assert.equal(mat.effectiveOccurrences.length, 2)
    assert.deepEqual(
      mat.effectiveOccurrences.map((o) => ({
        occurrenceKey: o.occurrenceKey,
        nodeId: o.nodeId,
        slotId: o.slotId,
        slotRole: o.slotRole,
        parentPlacementId: o.parentPlacementId,
      })),
      [
        {
          occurrenceKey: 'p:p_comp/slot_sum',
          nodeId: 'n_sum',
          slotId: 'slot_sum',
          slotRole: 'summary',
          parentPlacementId: 'p_comp',
        },
        {
          occurrenceKey: 'p:p_comp/slot_retained',
          nodeId: 'n_shared',
          slotId: 'slot_retained',
          slotRole: 'retained',
          parentPlacementId: 'p_comp',
        },
      ],
    )
    assert.ok(
      !mat.effectiveOccurrences.some((o) => o.slotId === 'slot_frozen'),
      'frozen slot of reused nodeId must NEVER enter effectiveOccurrences',
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Counter-example 2: nested compression + fold-group + auto-group + omitted + dual-branch fork materialization', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mat-ce2-'))
  const dbPath = path.join(tmpDir, 'context.sqlite')
  try {
    const db = new DatabaseSync(dbPath)
    initP5R5Schema(db)

    db.prepare(`
      INSERT INTO workspace_meta (singleton, schema_version, graph_version, workspace_id, title, revision, project_root, active_cursor_json, updated_at)
      VALUES (1, 4, 1, 'ce2', 'Nested & Fork', 5, '/tmp/ce2', ?, 2000)
    `).run(JSON.stringify({ kind: 'placement', placementId: 'p_main_end' }))

    const insNode = db.prepare(`
      INSERT INTO nodes (id, kind, title, inline_text, pinned, auto_group_json, compression_json, has_children_array, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    const insBody = db.prepare(`
      INSERT INTO node_body_files (node_id, rel_path, kind, content_hash, byte_size, mtime_ms, updated_at)
      VALUES (?, ?, ?, 'h', ?, 1, 1)
    `)
    const insChild = db.prepare(`
      INSERT INTO container_children (container_id, position, child_id, slot_id) VALUES (?, ?, ?, ?)
    `)
    const insPlacement = db.prepare(`
      INSERT INTO placements (id, node_id, parent_id, slot_id, omitted, label, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
    `)

    insNode.run('n_sys', 'system', 'Sys', 'sys', 1, null, null, 0, 100, 100)
    insBody.run('n_sys', 'nodes/n_sys.md', 'system', 350)

    // Ordinary fold-group (ALL children must enter effectiveOccurrences in physical order)
    insNode.run('n_fold', 'container', '普通分组', '', 0, null, null, 1, 110, 110)
    insNode.run('n_f_u', 'user', '分组用户', 'u', 0, null, null, 0, 111, 111)
    insNode.run('n_f_a', 'assistant', '分组回复', 'a', 0, null, null, 0, 112, 112)
    insBody.run('n_f_u', 'nodes/n_f_u.md', 'user', 350)
    insBody.run('n_f_a', 'nodes/n_f_a.md', 'assistant', 350)
    insChild.run('n_fold', 0, 'n_f_u', 'fg1')
    insChild.run('n_fold', 1, 'n_f_a', 'fg2')

    // Auto-group (ALL children must enter effectiveOccurrences)
    insNode.run(
      'n_auto',
      'container',
      '工具过程组',
      '',
      0,
      JSON.stringify({ kind: 'turn-process', turn: 1, toolCount: 2 }),
      null,
      1,
      120,
      120,
    )
    insNode.run('n_t1', 'tool-pair', 'tool1', 't1', 0, null, null, 0, 121, 121)
    insNode.run('n_t2', 'tool-pair', 'tool2', 't2', 0, null, null, 0, 122, 122)
    insBody.run('n_t1', 'nodes/n_t1.tool.json', 'tool-pair', 700)
    insBody.run('n_t2', 'nodes/n_t2.tool.json', 'tool-pair', 700)
    insChild.run('n_auto', 0, 'n_t1', 'ag1')
    insChild.run('n_auto', 1, 'n_t2', 'ag2')

    // Inner nested compression group
    insNode.run(
      'n_comp_in',
      'container',
      '内层压缩',
      '',
      1,
      null,
      JSON.stringify({ summarySlotId: 'in_sum', frozenSlotIds: ['in_f1', 'in_f2'] }),
      1,
      130,
      130,
    )
    insNode.run('n_in_sum', 'summary', '内层摘要', 'in sum', 0, null, null, 0, 131, 131)
    insNode.run('n_in_f1', 'user', '内层冻结1', 'f1', 0, null, null, 0, 132, 132)
    insNode.run('n_in_f2', 'assistant', '内层冻结2', 'f2', 0, null, null, 0, 133, 133)
    insBody.run('n_in_sum', 'nodes/n_in_sum.md', 'summary', 350)
    insBody.run('n_in_f1', 'nodes/n_in_f1.md', 'user', 3500)
    insBody.run('n_in_f2', 'nodes/n_in_f2.md', 'assistant', 3500)
    insChild.run('n_comp_in', 0, 'n_in_sum', 'in_sum')
    insChild.run('n_comp_in', 1, 'n_in_f1', 'in_f1')
    insChild.run('n_comp_in', 2, 'n_in_f2', 'in_f2')

    // Outer compression group: summary + retained inner compression + frozen leaf
    insNode.run(
      'n_comp_out',
      'container',
      '外层压缩',
      '',
      1,
      null,
      JSON.stringify({ summarySlotId: 'out_sum', frozenSlotIds: ['out_f1'] }),
      1,
      140,
      140,
    )
    insNode.run('n_out_sum', 'summary', '外层摘要', 'out sum', 0, null, null, 0, 141, 141)
    insNode.run('n_out_f1', 'user', '外层冻结', 'out f1', 0, null, null, 0, 142, 142)
    insBody.run('n_out_sum', 'nodes/n_out_sum.md', 'summary', 700)
    insBody.run('n_out_f1', 'nodes/n_out_f1.md', 'user', 7000)
    insChild.run('n_comp_out', 0, 'n_out_sum', 'out_sum')
    insChild.run('n_comp_out', 1, 'n_comp_in', 'out_ret_inner')
    insChild.run('n_comp_out', 2, 'n_out_f1', 'out_f1')

    // Omitted node & two forked branch tips
    insNode.run('n_omit', 'note', '省略节点', 'omit', 0, null, null, 0, 150, 150)
    insNode.run('n_main_end', 'assistant', '主分支回复', 'main', 0, null, null, 0, 160, 160)
    insNode.run('n_alt_u', 'user', '备选提问', 'alt u', 0, null, null, 0, 155, 155)
    insNode.run('n_alt_end', 'assistant', '备选回复', 'alt a', 0, null, null, 0, 156, 156)
    insBody.run('n_omit', 'nodes/n_omit.md', 'note', 1050)
    insBody.run('n_main_end', 'nodes/n_main_end.md', 'assistant', 700)
    insBody.run('n_alt_u', 'nodes/n_alt_u.md', 'user', 350)
    insBody.run('n_alt_end', 'nodes/n_alt_end.md', 'assistant', 700)

    // Chain: p_sys -> p_fold -> p_auto -> p_comp_out -> [p_omit -> p_main_end] | [p_alt_u -> p_alt_end]
    insPlacement.run('p_sys', 'n_sys', null, 's1', 0, null, 100)
    insPlacement.run('p_fold', 'n_fold', 'p_sys', 's2', 0, null, 110)
    insPlacement.run('p_auto', 'n_auto', 'p_fold', 's3', 0, null, 120)
    insPlacement.run('p_comp_out', 'n_comp_out', 'p_auto', 's4', 0, null, 140)
    insPlacement.run('p_omit', 'n_omit', 'p_comp_out', 's5', 1, null, 150)
    insPlacement.run('p_main_end', 'n_main_end', 'p_omit', 's6', 0, null, 160)
    insPlacement.run('p_alt_u', 'n_alt_u', 'p_comp_out', 's7', 0, null, 155)
    insPlacement.run('p_alt_end', 'n_alt_end', 'p_alt_u', 's8', 0, null, 156)

    db.prepare('INSERT INTO branch_heads (tip_placement_id, updated_at) VALUES (?, ?)').run('p_main_end', 160)
    db.prepare('INSERT INTO branch_heads (tip_placement_id, updated_at) VALUES (?, ?)').run('p_alt_end', 156)
    db.close()

    const tree = parseContextSqliteFile(dbPath, 'ce2')
    assert.deepEqual([...tree.branchHeads].sort(), ['p_alt_end', 'p_main_end'])

    // Branch A: main branch (default active cursor)
    const matMain = tree.materialization
    assert.equal(matMain.branchTipPlacementId, 'p_main_end')
    assert.deepEqual(matMain.pathPlacementIds, ['p_sys', 'p_fold', 'p_auto', 'p_comp_out', 'p_omit', 'p_main_end'])
    assert.deepEqual(matMain.activePlacementIds, ['p_sys', 'p_fold', 'p_auto', 'p_comp_out', 'p_main_end'])
    assert.deepEqual(matMain.omittedPlacementIds, ['p_omit'])
    assert.equal(matMain.frozenOccurrencesCount, 3) // 2 inner frozen + 1 outer frozen

    const mainNodeIds = matMain.effectiveOccurrences.map((o) => o.nodeId)
    assert.deepEqual(mainNodeIds, [
      'n_sys',
      'n_f_u',
      'n_f_a',
      'n_t1',
      'n_t2',
      'n_out_sum',
      'n_in_sum',
      'n_main_end',
    ])
    // Zero omitted or frozen leakage
    for (const forbidden of ['n_omit', 'n_in_f1', 'n_in_f2', 'n_out_f1', 'n_alt_u', 'n_alt_end']) {
      assert.ok(!mainNodeIds.includes(forbidden), `main branch must not leak ${forbidden}`)
    }
    // Verify occurrenceKey / slotId / parentPlacementId on container children
    assert.deepEqual(
      matMain.effectiveOccurrences.filter((o) => o.parentPlacementId === 'p_fold').map((o) => o.slotId),
      ['fg1', 'fg2'],
    )
    assert.deepEqual(
      matMain.effectiveOccurrences.filter((o) => o.parentPlacementId === 'p_auto').map((o) => o.slotId),
      ['ag1', 'ag2'],
    )
    assert.deepEqual(
      matMain.effectiveOccurrences.filter((o) => o.parentPlacementId === 'p_comp_out').map((o) => o.occurrenceKey),
      ['p:p_comp_out/out_sum', 'p:p_comp_out/out_ret_inner/in_sum'],
    )

    // Branch B: switch branchTipPlacementId to p_alt_end
    const matAlt = computeBranchMaterialization(tree.placements, 'p_alt_end')
    assert.equal(matAlt.branchTipPlacementId, 'p_alt_end')
    assert.deepEqual(matAlt.pathPlacementIds, ['p_sys', 'p_fold', 'p_auto', 'p_comp_out', 'p_alt_u', 'p_alt_end'])
    assert.deepEqual(matAlt.activePlacementIds, ['p_sys', 'p_fold', 'p_auto', 'p_comp_out', 'p_alt_u', 'p_alt_end'])
    assert.deepEqual(matAlt.omittedPlacementIds, [])
    assert.equal(matAlt.frozenOccurrencesCount, 3)
    assert.deepEqual(
      matAlt.effectiveOccurrences.map((o) => o.nodeId),
      ['n_sys', 'n_f_u', 'n_f_a', 'n_t1', 'n_t2', 'n_out_sum', 'n_in_sum', 'n_alt_u', 'n_alt_end'],
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Counter-example 2b: parseSessionLogAsTree attaches materialization penetrating auto-group tool calls', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mat-log-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const events = [
      { type: 'session', version: 4, id: 's-log-1', createdAt: 1700000000000, cwd: '/tmp/log' },
      { type: 'turn/start', time: 1700000001000, data: { turn: 1 } },
      {
        type: 'user/message',
        time: 1700000001100,
        data: { id: 'u1', source: { kind: 'user' }, content: [{ type: 'text', text: 'hello' }] },
      },
      { type: 'tool/call', time: 1700000001200, data: { turn: 1, step: 1, callId: 'tc1', name: 'read_file', arguments: '{}' } },
      { type: 'tool/result', time: 1700000001300, data: { turn: 1, step: 1, message: { toolCallId: 'tc1', content: [{ type: 'text', text: 'ok' }] } } },
      {
        type: 'assistant/message',
        time: 1700000001500,
        data: { turn: 1, step: 2, message: { id: 'a1', content: [{ type: 'text', text: 'done' }] } },
      },
    ]
    fs.writeFileSync(logPath, zlib.zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')))

    const tree = parseSessionLogAsTree(logPath, 's-log-1')
    assert.ok(tree.materialization)
    assert.equal(tree.materialization.branchTipPlacementId, 'log_t1_assistant')
    assert.deepEqual(tree.materialization.activePlacementIds, ['log_t1_user', 'log_t1_tools', 'log_t1_assistant'])
    assert.deepEqual(
      tree.materialization.effectiveOccurrences.map((o) => ({ key: o.occurrenceKey, nodeId: o.nodeId, kind: o.kind })),
      [
        { key: 'p:log_t1_user', nodeId: 'u1', kind: 'user' },
        { key: 'p:log_t1_tools/tool_0/call', nodeId: 'tc1', kind: 'tool-call' },
        { key: 'p:log_t1_tools/tool_0/result', nodeId: 'tc1', kind: 'tool-result' },
        { key: 'p:log_t1_assistant', nodeId: 'a1', kind: 'assistant' },
      ],
    )
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('Counter-example 3: real context-workspaces SQLite reconciliation against active_view_cache (strictly readOnly)', (t) => {
  clearGraphCaches()
  const baseDir = process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'context-workspaces') : ''
  if (!baseDir || !fs.existsSync(baseDir)) {
    t.skip('DSH_HOME/context-workspaces not available')
    return
  }

  const dirs = fs.readdirSync(baseDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  let scannedDbs = 0
  let dbsWithCursorAvc = 0
  let cursorAvcMatched = 0
  let staleOrOtherBranchAvc = 0
  let staleBranchMatchedViaPureFn = 0
  let totalCompressions = 0
  let totalForkPoints = 0
  let totalFrozenOccurrences = 0
  const mismatches = []

  for (const d of dirs) {
    const dbPath = path.join(baseDir, d.name, 'context.sqlite')
    if (!fs.existsSync(dbPath)) continue
    scannedDbs += 1

    const tree = parseContextSqliteFile(dbPath, d.name)
    assert.equal(tree.error, undefined, `DB ${d.name} should parse without error`)
    assert.ok(tree.materialization, `DB ${d.name} must expose materialization`)

    totalCompressions += tree.summary.compressionGroupCount
    totalForkPoints += tree.summary.forkPointCount
    totalFrozenOccurrences += tree.materialization.frozenOccurrencesCount

    // Verify no frozen role ever enters effectiveOccurrences
    for (const occ of tree.materialization.effectiveOccurrences) {
      assert.notEqual(occ.slotRole, 'frozen', `DB ${d.name} leaked frozen occurrence ${occ.occurrenceKey}`)
    }

    // Reconcile against SQLite active_view_cache directly (readOnly: true)
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const tables = new Set(
        db.prepare("select name from sqlite_master where type = 'table'").all().map((r) => r.name),
      )
      if (!tables.has('active_view_cache') || !tree.activeCursorPlacementId) continue

      const expectedKey = `v3:placement:${tree.activeCursorPlacementId}`
      const avRows = db
        .prepare('select placement_id from active_view_cache where cache_key = ? order by position asc')
        .all(expectedKey)

      if (avRows.length > 0) {
        dbsWithCursorAvc += 1
        const expectedIds = avRows.map((r) => String(r.placement_id))
        // Compute pure branch materialization WITHOUT passing activeViewPlacementSet so it is a true independent check!
        const pureMat = computeBranchMaterialization(tree.placements, tree.activeCursorPlacementId)
        const matchesPure = JSON.stringify(pureMat.activePlacementIds) === JSON.stringify(expectedIds)
        const matchesTree = JSON.stringify(tree.materialization.activePlacementIds) === JSON.stringify(expectedIds)
        if (matchesPure && matchesTree) {
          cursorAvcMatched += 1
        } else {
          mismatches.push({
            db: d.name,
            expectedLen: expectedIds.length,
            pureLen: pureMat.activePlacementIds.length,
            treeLen: tree.materialization.activePlacementIds.length,
          })
        }
      } else {
        // Check if active_view_cache holds another branch key (e.g. cached before cursor switched)
        const otherKeys = db
          .prepare('select distinct cache_key from active_view_cache')
          .all()
          .map((r) => String(r.cache_key))
        for (const k of otherKeys) {
          if (!k.startsWith('v3:placement:')) continue
          staleOrOtherBranchAvc += 1
          const otherTip = k.slice('v3:placement:'.length)
          const otherAvIds = db
            .prepare('select placement_id from active_view_cache where cache_key = ? order by position asc')
            .all(k)
            .map((r) => String(r.placement_id))
          const otherMat = computeBranchMaterialization(tree.placements, otherTip)
          if (JSON.stringify(otherMat.activePlacementIds) === JSON.stringify(otherAvIds)) {
            staleBranchMatchedViaPureFn += 1
          } else {
            mismatches.push({
              db: `${d.name}@${otherTip}`,
              expectedLen: otherAvIds.length,
              pureLen: otherMat.activePlacementIds.length,
            })
          }
        }
      }
    } finally {
      db.close()
    }
  }

  const rate = dbsWithCursorAvc > 0 ? ((cursorAvcMatched / dbsWithCursorAvc) * 100).toFixed(2) : '0.00'
  console.log(
    `[REAL-MATERIALIZATION-AUDIT] scannedDbs=${scannedDbs} withCursorAvc=${dbsWithCursorAvc} matched=${cursorAvcMatched} (${rate}%) otherCachedBranches=${staleOrOtherBranchAvc} otherMatched=${staleBranchMatchedViaPureFn} compressions=${totalCompressions} forkPoints=${totalForkPoints} frozenOccurrences=${totalFrozenOccurrences}`,
  )

  assert.ok(scannedDbs > 0, 'should scan real context.sqlite DBs')
  assert.ok(dbsWithCursorAvc > 0, 'should find DBs with active_view_cache')
  assert.deepEqual(mismatches, [], `All active_view_cache entries must reconcile 100%: ${JSON.stringify(mismatches)}`)
  assert.equal(cursorAvcMatched, dbsWithCursorAvc)
  assert.equal(staleBranchMatchedViaPureFn, staleOrOtherBranchAvc)
})

test('scanWorkspace orders main sessions by latest activity (updatedAt desc) while keeping subagents by createdAt desc and staying stable across activeSessionId switches', () => {
  clearGraphCaches()
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'mat-scan-order-'))
  const prevHome = process.env.DSH_HOME
  const workspace = '/tmp/stable-order-ws'

  const writeSession = (dirPath, { id, createdAt, updatedAt, parentSession = null, extraTurn = false }) => {
    fs.mkdirSync(dirPath, { recursive: true })
    const events = [
      {
        type: 'session',
        version: 4,
        id,
        createdAt,
        cwd: workspace,
        ...(parentSession ? { parentSession, origin: 'subagent' } : {}),
      },
      { type: 'session/title', time: createdAt + 10, data: { title: `Title ${id}` } },
      { type: 'turn/start', time: updatedAt, data: { turn: 1 } },
    ]
    if (extraTurn) {
      events.push({ type: 'turn/start', time: updatedAt + 50000, data: { turn: 2 } })
    }
    const raw = events.map((e) => JSON.stringify(e)).join('\n') + '\n'
    const file = path.join(dirPath, 'session.v4.jsonl.zstd')
    fs.writeFileSync(file, zlib.zstdCompressSync(Buffer.from(raw, 'utf8')))
    const mtimeSec = (extraTurn ? updatedAt + 50000 : updatedAt) / 1000
    fs.utimesSync(file, mtimeSec, mtimeSec)
    return file
  }

  try {
    process.env.DSH_HOME = tmpHome
    const wsDir = path.join(tmpHome, 'sessions', encodeWorkspace(workspace))

    // Main sessions:
    // - m_oldest: createdAt=1000, updatedAt=9000 (most recently updated => #1!)
    // - m_newest: createdAt=3000, updatedAt=3100 (#2)
    // - m_tie_a:  createdAt=2000, updatedAt=2500 (#3)
    // - m_tie_b:  createdAt=2000, updatedAt=2100 (#4)
    const oldestFile = writeSession(path.join(wsDir, 'm_oldest'), { id: 'm_oldest', createdAt: 1000, updatedAt: 9000 })
    writeSession(path.join(wsDir, 'm_tie_b'), { id: 'm_tie_b', createdAt: 2000, updatedAt: 2100 })
    writeSession(path.join(wsDir, 'm_tie_a'), { id: 'm_tie_a', createdAt: 2000, updatedAt: 2500 })
    writeSession(path.join(wsDir, 'm_newest'), { id: 'm_newest', createdAt: 3000, updatedAt: 3100 })
    // Sub-sessions under m_oldest keep spawn/createdAt desc order
    writeSession(path.join(wsDir, 'sub_2'), { id: 'sub_2', createdAt: 4000, updatedAt: 4100, parentSession: 'm_oldest' })
    writeSession(path.join(wsDir, 'sub_1'), { id: 'sub_1', createdAt: 3500, updatedAt: 8000, parentSession: 'm_oldest' })

    const expectedMainOrder = ['m_oldest', 'm_newest', 'm_tie_a', 'm_tie_b']
    const expectedSubOrder = ['sub_2', 'sub_1']

    // Switching activeSessionId alone must NEVER reorder main or sub sessions
    for (const activeId of [null, 'm_newest', 'm_tie_b', 'm_oldest', 'sub_2']) {
      const g = scanWorkspace(workspace, { activeSessionId: activeId })
      const mains = g.nodes.filter((n) => n.kind === 'session' && n.isMain).map((n) => n.id)
      const subs = g.nodes.filter((n) => n.kind === 'session' && !n.isMain).map((n) => n.id)
      assert.deepEqual(mains, expectedMainOrder, `main order jumped when activeSessionId=${activeId}`)
      assert.deepEqual(subs, expectedSubOrder, `sub order jumped when activeSessionId=${activeId}`)
    }

    // Replying to m_tie_b (new message => newest updatedAt) lifts it to the top of main sessions
    writeSession(path.join(wsDir, 'm_tie_b'), {
      id: 'm_tie_b',
      createdAt: 2000,
      updatedAt: 999999,
      extraTurn: true,
    })
    assert.ok(fs.existsSync(oldestFile))
    const refreshed = scanWorkspace(workspace, { activeSessionId: 'm_tie_b', refresh: true })
    const mainsAfterEdit = refreshed.nodes.filter((n) => n.kind === 'session' && n.isMain).map((n) => n.id)
    assert.deepEqual(mainsAfterEdit, ['m_tie_b', 'm_oldest', 'm_newest', 'm_tie_a'], 'new reply must lift replied main session to top')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    clearGraphCaches()
    fs.rmSync(tmpHome, { recursive: true, force: true })
  }
})
