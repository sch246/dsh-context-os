import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import zlib from 'node:zlib'
import { DatabaseSync } from 'node:sqlite'
import {
  parseContextSqliteFile,
  parseSessionLogAsTree,
  resolveContextSqlitePath,
  resolveSessionLogFile,
  sessionTree,
  clearGraphCaches,
} from '../src/graph.js'

const PROJECT_ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..')

function loadClientHelpers(extraGlobals = {}) {
  const src = fs.readFileSync(path.join(PROJECT_ROOT, 'client.js'), 'utf8')
  let captured = null
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(mod) {
          captured = mod.factory((name) => {
            if (name === 'react') {
              return {
                createElement: () => null,
                useState: () => [null, () => {}],
                useEffect: () => {},
                useRef: () => ({ current: null }),
                useMemo: (fn) => fn(),
                useCallback: (fn) => fn,
              }
            }
            return {}
          })
        },
      },
    },
    console,
    Math,
    Date,
    Set,
    Map,
    Array,
    Object,
    Number,
    String,
    Boolean,
    URLSearchParams,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    ...extraGlobals,
  }
  if (extraGlobals && extraGlobals.window) {
    sandbox.window = { ...sandbox.window, ...extraGlobals.window, __ModuleLoader__: {
      load(mod) {
        captured = mod.factory((name) => {
          if (name === 'react') {
            return {
              createElement: () => null,
              useState: () => [null, () => {}],
              useEffect: () => {},
              useRef: () => ({ current: null }),
              useMemo: (fn) => fn(),
              useCallback: (fn) => fn,
            }
          }
          return {}
        })
      },
    } }
  }
  vm.runInNewContext(src, sandbox, { filename: 'client.js' })
  assert.ok(captured && captured.__testHelpers, 'client.js should export __testHelpers')
  return captured.__testHelpers
}

function createSyntheticP5R5Db(dbPath) {
  const db = new DatabaseSync(dbPath)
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

  // Cursor sits on main branch tip p_main_end
  db.prepare(`
    INSERT INTO workspace_meta (singleton, schema_version, graph_version, workspace_id, title, revision, project_root, active_cursor_json, updated_at)
    VALUES (1, 4, 1, 'syn-ws', 'Synthetic P5R5', 12, '/tmp/syn', ?, 1700000100)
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

  // Nodes
  insNode.run('n_sys', 'system', 'System Prompt', 'You are helpful.', 1, null, null, 0, 1000, 1000)
  insBody.run('n_sys', 'nodes/n_sys.md', 'system', 350)

  // Manual ordinary group
  insNode.run('n_group', 'container', '需求背景分组', '', 0, null, null, 1, 1010, 1010)
  insNode.run('n_g_u1', 'user', '用户需求 A', '需求 A 详情', 0, null, null, 0, 1011, 1011)
  insNode.run('n_g_a1', 'assistant', '回复 A', '收到需求 A', 0, null, null, 0, 1012, 1012)
  insBody.run('n_g_u1', 'nodes/n_g_u1.md', 'user', 700)
  insBody.run('n_g_a1', 'nodes/n_g_a1.md', 'assistant', 700)
  insChild.run('n_group', 0, 'n_g_u1', 'c1')
  insChild.run('n_group', 1, 'n_g_a1', 'c2')

  // Auto turn-process group
  insNode.run(
    'n_auto',
    'container',
    '已完成，用时 12 秒',
    '',
    0,
    JSON.stringify({ kind: 'turn-process', turn: 1, durationMs: 12000, toolCount: 2, stepCount: 2 }),
    null,
    1,
    1020,
    1020,
  )
  insNode.run('n_tool1', 'tool-pair', 'read_file', 'content', 0, null, null, 0, 1021, 1021)
  insBody.run('n_tool1', 'nodes/n_tool1.tool.json', 'tool-pair', 1400)
  insChild.run('n_auto', 0, 'n_tool1', 'c3')

  // Inner nested compression group
  insNode.run(
    'n_comp_inner',
    'container',
    '内层压缩组',
    '',
    1,
    null,
    JSON.stringify({ summarySlotId: 'c10', frozenSlotIds: ['c11', 'c12'] }),
    1,
    1030,
    1030,
  )
  insNode.run('n_inner_sum', 'summary', '内层摘要', '内层摘要正文', 0, null, null, 0, 1031, 1031)
  insNode.run('n_inner_f1', 'user', '内层原件1', '很长的原件1', 0, null, null, 0, 1032, 1032)
  insNode.run('n_inner_f2', 'assistant', '内层原件2', '很长的原件2', 0, null, null, 0, 1033, 1033)
  insBody.run('n_inner_sum', 'nodes/n_inner_sum.md', 'summary', 350)
  insBody.run('n_inner_f1', 'nodes/n_inner_f1.md', 'user', 3500)
  insBody.run('n_inner_f2', 'nodes/n_inner_f2.md', 'assistant', 3500)
  insChild.run('n_comp_inner', 0, 'n_inner_sum', 'c10')
  insChild.run('n_comp_inner', 1, 'n_inner_f1', 'c11')
  insChild.run('n_comp_inner', 2, 'n_inner_f2', 'c12')

  // Outer compression group containing summary + retained inner compression + 2 frozen items (including same nodeId reused!)
  insNode.run(
    'n_comp_outer',
    'container',
    '外层压缩组',
    '',
    1,
    null,
    JSON.stringify({ summarySlotId: 'c20', frozenSlotIds: ['c22', 'c23'] }),
    1,
    1040,
    1040,
  )
  insNode.run('n_outer_sum', 'summary', '外层摘要', '外层精华摘要', 0, null, null, 0, 1041, 1041)
  insNode.run('n_outer_f1', 'user', '外层冻结项', '被冻结的历史', 0, null, null, 0, 1042, 1042)
  insBody.run('n_outer_sum', 'nodes/n_outer_sum.md', 'summary', 700)
  insBody.run('n_outer_f1', 'nodes/n_outer_f1.md', 'user', 7000)
  insChild.run('n_comp_outer', 0, 'n_outer_sum', 'c20')
  insChild.run('n_comp_outer', 1, 'n_comp_inner', 'c21') // retained!
  insChild.run('n_comp_outer', 2, 'n_outer_f1', 'c22')   // frozen slot 1
  insChild.run('n_comp_outer', 3, 'n_outer_f1', 'c23')   // frozen slot 2 (same nodeId, distinct slot!)

  // Omitted node & Fork branches
  insNode.run('n_omit', 'note', '被省略备注', '已忽略', 0, null, null, 0, 1050, 1050)
  insBody.run('n_omit', 'nodes/n_omit.md', 'note', 1050)
  insNode.run('n_main_end', 'assistant', '主分支结论', '最终输出', 0, null, null, 0, 1060, 1060)
  insBody.run('n_main_end', 'nodes/n_main_end.md', 'assistant', 700)
  insNode.run('n_alt_end', 'assistant', '历史备选分支', '备选方案', 0, null, null, 0, 1055, 1055)
  insBody.run('n_alt_end', 'nodes/n_alt_end.md', 'assistant', 700)

  // Placements with a fork at p_comp_outer
  insPlacement.run('p_sys', 'n_sys', null, 'p1', 0, null, 1000)
  insPlacement.run('p_group', 'n_group', 'p_sys', 'p2', 0, null, 1010)
  insPlacement.run('p_auto', 'n_auto', 'p_group', 'p3', 0, null, 1020)
  insPlacement.run('p_comp_outer', 'n_comp_outer', 'p_auto', 'p4', 0, null, 1040)
  insPlacement.run('p_omit', 'n_omit', 'p_comp_outer', 'p5', 1, null, 1050)
  insPlacement.run('p_main_end', 'n_main_end', 'p_omit', 'p6', 0, null, 1060)
  insPlacement.run('p_alt_end', 'n_alt_end', 'p_comp_outer', 'p7', 0, '备选分支', 1055)

  // active_view_cache for p_main_end (omitting p_omit)
  const insAv = db.prepare(`
    INSERT INTO active_view_cache (cache_key, position, entry_kind, placement_id, node_id) VALUES (?, ?, 'placement', ?, ?)
  `)
  const key = 'v3:placement:p_main_end'
  insAv.run(key, 0, 'p_sys', 'n_sys')
  insAv.run(key, 1, 'p_group', 'n_group')
  insAv.run(key, 2, 'p_auto', 'n_auto')
  insAv.run(key, 3, 'p_comp_outer', 'n_comp_outer')
  insAv.run(key, 4, 'p_main_end', 'n_main_end')

  db.close()
}

test('1. Synthetic P5R5 SQLite parsing: groups, nested compression, slot reuse, fork, pinned, omitted, effective tokens', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-p5r5-test-'))
  const dbPath = path.join(tmpDir, 'context.sqlite')
  try {
    createSyntheticP5R5Db(dbPath)
    const tree = parseContextSqliteFile(dbPath, 'syn-ws')

    assert.equal(tree.hasContextTree, true)
    assert.equal(tree.activeCursorPlacementId, 'p_main_end')
    assert.equal(tree.placements.length, 7)

    // Summary assertions
    assert.equal(tree.summary.manualGroupCount, 1)
    assert.equal(tree.summary.autoGroupCount, 1)
    assert.equal(tree.summary.groupCount, 2)
    assert.equal(tree.summary.compressionGroupCount, 2) // outer + nested inner
    assert.equal(tree.summary.frozenItemCount, 4)       // 2 outer + 2 inner
    assert.equal(tree.summary.forkPointCount, 1)        // p_comp_outer forks to p_omit & p_alt_end
    assert.equal(tree.summary.branchCount, 2)
    assert.equal(tree.summary.omittedCount, 1)
    assert.equal(tree.summary.pinnedCount, 3)           // n_sys + n_comp_outer + n_comp_inner

    const byId = new Map(tree.placements.map((p) => [p.id, p]))

    // Manual group (fold-group: still in active model context)
    const grp = byId.get('p_group')
    assert.equal(grp.containerKind, 'group')
    assert.equal(grp.semanticKind, 'fold-group')
    assert.equal(grp.isGroup, true)
    assert.equal(grp.inActiveModelView, true)
    assert.equal(grp.frozenCount, 0)
    assert.equal(grp.memberCount, 2)
    assert.deepEqual(grp.containerChildren.map((c) => c.slotId), ['c1', 'c2'])

    // Auto group (in active model context)
    const autoG = byId.get('p_auto')
    assert.equal(autoG.containerKind, 'auto-group')
    assert.equal(autoG.semanticKind, 'auto-group')
    assert.equal(autoG.isAutoGroup, true)
    assert.equal(autoG.inActiveModelView, true)
    assert.equal(autoG.autoGroup.turn, 1)
    assert.equal(autoG.turn, 1)

    // Outer compression group (summary replaces frozen originals)
    const comp = byId.get('p_comp_outer')
    assert.equal(comp.semanticKind, 'compression')
    assert.equal(comp.isCompressionGroup, true)
    assert.equal(comp.isForkPoint, true)
    assert.equal(comp.frozenCount, 2)
    assert.equal(comp.retainedCount, 1)
    assert.equal(comp.containerChildren.length, 4)
    assert.deepEqual(comp.containerChildren.map((c) => c.slotRole), ['summary', 'retained', 'frozen', 'frozen'])
    assert.notEqual(comp.containerChildren[2].key, comp.containerChildren[3].key, 'same nodeId in different slots must keep distinct keys')

    // Nested inner compression group preserved inside retained child
    const nested = comp.containerChildren[1]
    assert.equal(nested.containerKind, 'compression')
    assert.equal(nested.frozenCount, 2)
    assert.deepEqual(nested.children.map((c) => c.slotRole), ['summary', 'frozen', 'frozen'])

    // Active model view vs omitted vs alt branch
    assert.equal(byId.get('p_main_end').inActiveModelView, true)
    assert.equal(byId.get('p_omit').omitted, true)
    assert.equal(byId.get('p_omit').inActiveModelView, false)
    assert.equal(byId.get('p_alt_end').isOnActivePath, false)

    // Effective tokens must exclude frozen items and omitted placement
    assert.ok(tree.summary.effectiveTokens > 0)
    assert.ok(tree.summary.totalTokens > tree.summary.effectiveTokens, 'totalTokens should exceed effectiveTokens when frozen/omitted items exist')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('2. Real read-only context-workspaces scan: zero errors and detects real groups, compressions, forks', () => {
  clearGraphCaches()
  const baseDir = process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'context-workspaces') : ''
  if (!baseDir || !fs.existsSync(baseDir)) {
    return // skip gracefully outside host
  }

  const dirs = fs.readdirSync(baseDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  let scanned = 0
  let totalPlacements = 0
  let totalManualGroups = 0
  let totalAutoGroups = 0
  let totalCompressions = 0
  let totalFrozen = 0
  let totalForkPoints = 0
  let totalPinned = 0

  for (const d of dirs) {
    const dbPath = path.join(baseDir, d.name, 'context.sqlite')
    if (!fs.existsSync(dbPath)) continue
    const res = parseContextSqliteFile(dbPath, d.name)
    assert.equal(res.error, undefined, `Real DB ${d.name} should parse without error: ${res.error}`)
    scanned += 1
    totalPlacements += res.summary.placementCount
    totalManualGroups += res.summary.manualGroupCount
    totalAutoGroups += res.summary.autoGroupCount
    totalCompressions += res.summary.compressionGroupCount
    totalFrozen += res.summary.frozenItemCount
    totalForkPoints += res.summary.forkPointCount
    totalPinned += res.summary.pinnedCount
  }

  console.log(
    `[REAL-SQLITE-STATS] dbs=${scanned} placements=${totalPlacements} manualGroups=${totalManualGroups} autoGroups=${totalAutoGroups} compressions=${totalCompressions} frozen=${totalFrozen} forkPoints=${totalForkPoints} pinned=${totalPinned}`,
  )

  assert.ok(scanned > 0, 'should scan real context.sqlite databases')
  assert.ok(totalAutoGroups > 0, 'should detect real auto groups')
  assert.ok(totalCompressions > 0, 'should detect real P5R5 compression groups')
  assert.ok(totalFrozen > 0, 'should detect real frozen items inside compression groups')
  assert.ok(totalForkPoints > 0, 'should detect real fork points')

  // Verify resolveContextSqlitePath handles both bare UUID and session- prefixed directories
  const sampleSessionPrefixed = dirs.find((d) => d.name.startsWith('session-'))
  if (sampleSessionPrefixed) {
    const bare = sampleSessionPrefixed.name.slice('session-'.length)
    assert.ok(resolveContextSqlitePath(bare), 'should resolve bare UUID to session-<uuid>/context.sqlite')
    assert.ok(resolveContextSqlitePath(sampleSessionPrefixed.name), 'should resolve session-<uuid> directly')
  }
})

test('3. TB vertical tidy layout produces strict zero-overlap coordinates across forks, subagents, and expanded nested compressions', () => {
  clearGraphCaches()
  const helpers = loadClientHelpers()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-layout-test-'))
  const dbPath = path.join(tmpDir, 'context.sqlite')

  try {
    createSyntheticP5R5Db(dbPath)
    const tree = parseContextSqliteFile(dbPath, 's-main')

    const graph = {
      workspace: '/tmp/syn',
      root: { id: 'WORKSPACE_ROOT', title: 'syn', kind: 'workspace' },
      nodes: [
        { id: 'WORKSPACE_ROOT', title: 'syn', kind: 'workspace' },
        {
          id: 's-main',
          title: '主会话：P5R5 验证',
          kind: 'session',
          isMain: true,
          parentId: 'WORKSPACE_ROOT',
          edgeType: 'root',
          hasContextTree: true,
          contextSummary: tree.summary,
          updatedAt: 2000,
        },
        {
          id: 's-sub-1',
          title: '子代理 1：调研',
          kind: 'session',
          isMain: false,
          parentId: 's-main',
          edgeType: 'spawn',
          hasContextTree: false,
          contextSummary: {},
          createdAt: 1500,
          updatedAt: 1600,
        },
        {
          id: 's-sub-2',
          title: 'Fork 分支会话',
          kind: 'session',
          isMain: false,
          parentId: 's-main',
          edgeType: 'lineage',
          hasContextTree: false,
          contextSummary: {},
          createdAt: 1400,
          updatedAt: 1700,
        },
      ],
    }

    const expandedTrees = { 's-main': tree }
    // Expand outer compression, inner nested compression, and ordinary group simultaneously!
    const outerKey = 'ctx::s-main::p_comp_outer'
    const innerChildKey = `cchild::s-main::p:p_comp_outer/c21`
    const groupKey = 'ctx::s-main::p_group'
    const expandedContainers = {
      [outerKey]: true,
      [innerChildKey]: true,
      [groupKey]: true,
    }

    // 1. Default LR (left-to-right time flow) isomorphic panorama with true materialization rail
    assert.equal(helpers.DEFAULT_LAYOUT_DIRECTION, 'lr')
    const clusterLR = helpers.computeTidyTreeLayout(
      graph,
      expandedTrees,
      expandedContainers,
      { activeSessionId: 's-main', expandedSessions: { 's-main': true } },
    )
    assert.equal(clusterLR.direction, 'lr')
    assert.ok(clusterLR.nodes.length >= 16, `expected rich expanded LR tree, got ${clusterLR.nodes.length}`)
    const overlapsLR = helpers.checkLayoutNoOverlap(clusterLR.nodes, 0)
    assert.equal(overlapsLR.length, 0, `Panorama LR layout must have 0 overlaps, found: ${JSON.stringify(overlapsLR)}`)

    // Verify session header aligns flush on 0-line railY: dark clickable base sits BELOW railY ([railY, railY + 18])
    const mainSessionNode = clusterLR.byId.get('s-main')
    const firstCtxNode = clusterLR.byId.get('ctx::s-main::p_sys')
    assert.ok(mainSessionNode && firstCtxNode)
    assert.equal(mainSessionNode.y, firstCtxNode.railY, 'LR invariant: session pill must align flush on baseline railY of its context spine')
    assert.equal(firstCtxNode.baseSpan, helpers.UNIFORM_BAR_HEIGHT, 'LR invariant: dark clickable base height is uniform 18px')
    assert.equal(firstCtxNode.valSpan, 0, 'LR uniform mode invariant: 0px light value bar above railY')
    assert.equal(firstCtxNode.y - firstCtxNode.h / 2, mainSessionNode.y, 'LR uniform mode: dark clickable bar top edge rests flush on railY (bar hangs below railY)')
    assert.equal(firstCtxNode.y + firstCtxNode.h / 2, mainSessionNode.y + helpers.UNIFORM_BAR_HEIGHT, 'LR uniform mode: dark clickable bar bottom edge sits at railY + 18px')

    // Verify true topology invariants:
    // - fold-group expanded inline with centerline gradient groupSpines (ZERO cap nodes!) & materialized rail threading through
    // - compression group creates closed provenance bay (entry+exit) & frozen items NEVER receive isMaterializedRail
    // - omitted node bypassed via materialized-bypass edge & NEVER receives isMaterializedRail
    assert.ok(clusterLR.groupSpines.length >= 1, 'expanded fold-group should emit centerline groupSpines')
    assert.equal(clusterLR.groupBrackets.length, 0, 'legacy music-beam groupBrackets must be replaced by groupSpines')
    assert.ok(clusterLR.compressionBays.length >= 1, 'expanded compression group should emit closed compressionBays')
    assert.ok(
      clusterLR.edges.some((e) => e.edgeSemantic === 'materialized-bypass'),
      'omitted node on active branch must be jumped via materialized-bypass edge',
    )
    assert.ok(
      clusterLR.edges.some((e) => e.edgeSemantic === 'provenance-bow-entry') &&
        clusterLR.edges.some((e) => e.edgeSemantic === 'provenance-bow-exit'),
      'expanded compression bay must emit both provenance-bow-entry and provenance-bow-exit closed loop edges',
    )
    for (const e of clusterLR.edges) {
      if (!e.isMaterializedRail) continue
      const dst = clusterLR.byId.get(e.target)
      assert.ok(dst, `edge target ${e.target} should exist`)
      assert.notEqual(dst.placement?.omitted, true, 'isMaterializedRail must NEVER pass through an omitted node')
      assert.notEqual(dst.item?.frozen, true, 'isMaterializedRail must NEVER pass through a frozen compression item')
    }

    // Verify fork stability: switching selectedBranchTipBySession to alternate branch must NOT move ANY node coordinates
    const altLR = helpers.computeTidyTreeLayout(
      graph,
      expandedTrees,
      expandedContainers,
      {
        activeSessionId: 's-main',
        expandedSessions: { 's-main': true },
        selectedBranchTipBySession: { 's-main': 'p_alt_end' },
      },
    )
    assert.equal(altLR.nodes.length, clusterLR.nodes.length, 'branch switch must keep identical node count')
    for (const n of clusterLR.nodes) {
      const m = altLR.byId.get(n.id)
      assert.ok(m, `node ${n.id} missing after branch switch`)
      assert.equal(m.x, n.x, `branch switch moved x of ${n.id}`)
      assert.equal(m.y, n.y, `branch switch moved y of ${n.id}`)
    }
    assert.ok(
      altLR.edges.some((e) => e.target === 'ctx::s-main::p_alt_end' && e.isMaterializedRail),
      'switching preview branch must move isMaterializedRail onto p_alt_end',
    )
    assert.ok(
      !altLR.edges.some((e) => e.target === 'ctx::s-main::p_main_end' && e.isMaterializedRail),
      'switching preview branch must deactivate isMaterializedRail on p_main_end',
    )

    // 2. Optional TB vertical layout mode
    const clusterTB = helpers.computeVerticalTidyLayout(
      graph,
      expandedTrees,
      expandedContainers,
      { activeSessionId: 's-main', expandedSessions: { 's-main': true }, direction: 'tb' },
    )
    assert.equal(clusterTB.direction, 'tb')
    const overlapsTB = helpers.checkLayoutNoOverlap(clusterTB.nodes, 0)
    assert.equal(overlapsTB.length, 0, `Panorama TB layout must have 0 overlaps, found: ${JSON.stringify(overlapsTB)}`)

    // Verify all materialized rail edges move strictly forward along flow axis
    for (const edge of clusterLR.edges) {
      if (!edge.isMaterializedRail || edge.edgeSemantic === 'materialized-bypass') continue
      const src = clusterLR.byId.get(edge.source)
      const dst = clusterLR.byId.get(edge.target)
      assert.ok(src && dst)
      assert.ok(
        dst.x - dst.w / 2 >= src.x + src.w / 2 - 0.01,
        `LR rail flow violated: child ${dst.id} (left=${dst.x - dst.w / 2}) must be right of parent ${src.id} (right=${src.x + src.w / 2})`,
      )
    }
    for (const edge of clusterTB.edges) {
      if (!edge.isMaterializedRail || edge.edgeSemantic === 'materialized-bypass') continue
      const src = clusterTB.byId.get(edge.source)
      const dst = clusterTB.byId.get(edge.target)
      assert.ok(src && dst)
      assert.ok(
        dst.y - dst.h / 2 >= src.y + src.h / 2 - 0.01,
        `TB rail flow violated: child ${dst.id} (top=${dst.y - dst.h / 2}) must be below parent ${src.id} (bottom=${src.y + src.h / 2})`,
      )
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('4. True-topology role-width hierarchy (LR + TB rotation), direct rail tiling (no +N context-run) & 168-step benchmarks', () => {
  const helpers = loadClientHelpers()
  const cfg = helpers.LAYOUT_CFG

  // Assert integer LR tick-rail dimensions preserving strict role width hierarchy AND uniform default cross-axis height:
  // User (widest) > Assistant (second) > Groups (fold/auto/compression) >= Ordinary/Tool fragments
  const U = helpers.UNIFORM_BAR_HEIGHT
  assert.equal(U, 18, 'UNIFORM_BAR_HEIGHT should be 18px')
  const eqDim = (actual, w, h, label) => {
    assert.equal(actual.w, w, `${label}.w`)
    assert.equal(actual.h, h, `${label}.h`)
  }
  eqDim(cfg.sizes.ctxUserNode, 8, U, 'ctxUserNode')
  eqDim(cfg.sizes.ctxAssistantNode, 6, U, 'ctxAssistantNode')
  eqDim(cfg.sizes.ctxToolNode, 3, U, 'ctxToolNode')
  eqDim(cfg.sizes.ctxNode, 3, U, 'ctxNode')
  assert.equal(cfg.dxContextStep, helpers.DEFAULT_ITEM_GAP)
  eqDim(cfg.sizes.ctxCompressionCollapsed, 4, U, 'ctxCompressionCollapsed')
  eqDim(cfg.sizes.ctxGroupCollapsed, 4, U, 'ctxGroupCollapsed')
  eqDim(cfg.sizes.ctxAutoGroupCollapsed, 4, U, 'ctxAutoGroupCollapsed')
  eqDim(cfg.sizes.ctxOmitted, 3, U, 'ctxOmitted')
  eqDim(cfg.sizes.sessionMain, 118, 24, 'sessionMain')
  eqDim(cfg.sizes.sessionSub, 112, 22, 'sessionSub')
  eqDim(cfg.sizes.workspace, 96, 24, 'workspace')

  // Assert TB automatic rotation for context ticks, containers & vertical session capsules (CJK + Latin vertical typography)
  eqDim(helpers.nodeDimensions({ kind: 'context', placement: {} }, cfg, 'tb'), U, 3, 'tb.ctxNode')
  eqDim(helpers.nodeDimensions({ kind: 'context', placement: { kind: 'user' } }, cfg, 'tb'), U, 8, 'tb.ctxUserNode')
  eqDim(helpers.nodeDimensions({ kind: 'context', placement: { kind: 'assistant' } }, cfg, 'tb'), U, 6, 'tb.ctxAssistantNode')
  eqDim(helpers.nodeDimensions({ kind: 'container-child' }, cfg, 'tb'), U, 3, 'tb.containerChild')
  eqDim(helpers.nodeDimensions({ kind: 'context', placement: { isCompressionGroup: true } }, cfg, 'tb'), U, 4, 'tb.ctxCompression')
  eqDim(helpers.nodeDimensions({ kind: 'context', placement: { isGroup: true } }, cfg, 'tb'), U, 4, 'tb.ctxGroup')
  eqDim(helpers.nodeDimensions({ kind: 'session', isMain: true }, cfg, 'tb'), 26, 122, 'tb.sessionMain')
  eqDim(helpers.nodeDimensions({ kind: 'session', isMain: false }, cfg, 'tb'), 24, 114, 'tb.sessionSub')

  // Assert same-rail straight line vs fork Bezier curve
  const straightPath = helpers.buildBezierPath(
    { kind: 'context', x: 100, y: 50, w: 4, h: 18 },
    { kind: 'context', x: 109, y: 50, w: 4, h: 18 },
    'lr',
  )
  assert.ok(straightPath.includes(' L ') && !straightPath.includes(' C '), `same-rail edge should be straight line, got: ${straightPath}`)
  const forkPath = helpers.buildBezierPath(
    { kind: 'context', x: 100, y: 50, w: 4, h: 18 },
    { kind: 'context', x: 109, y: 80, w: 4, h: 18 },
    'lr',
  )
  assert.ok(forkPath.includes(' C '), `cross-rail fork edge should be Bezier curve, got: ${forkPath}`)

  // Construct a realistic 168-step session with auto-groups, compression groups, fork, omitted, heavy token chunk & 5-tool repeat run
  const placements = []
  let prevId = null
  for (let i = 0; i < 168; i++) {
    const id = `p_${i}`
    const isComp = i === 30 || i === 85 || i === 140
    const isAutoGrp = !isComp && i > 0 && i % 9 === 0
    const isManualGrp = !isComp && !isAutoGrp && (i === 12 || i === 60)
    const isOmitted = i === 50 || i === 110
    const isRepeatRun = i >= 18 && i <= 22
    const kind = isRepeatRun
      ? 'tool-pair'
      : isComp || isAutoGrp || isManualGrp
        ? 'container'
        : i % 3 === 0 ? 'user' : (i % 3 === 1 ? 'assistant' : 'tool-pair')
    placements.push({
      id,
      nodeId: `n_${i}`,
      slotId: `slot_${i}`,
      parentId: prevId,
      kind,
      containerKind: isComp ? 'compression' : (isAutoGrp ? 'auto-group' : (isManualGrp ? 'group' : null)),
      isCompressionGroup: isComp,
      isGroup: isAutoGrp || isManualGrp,
      isAutoGroup: isAutoGrp,
      frozenCount: isComp ? 12 : 0,
      memberCount: isComp ? 13 : (isAutoGrp || isManualGrp ? 4 : 0),
      effectiveTokens: i === 42 ? 28000 : 320,
      totalTokens: i === 42 ? 28000 : 320,
      pinned: i === 0 || isComp,
      omitted: isOmitted,
      isCursor: i === 167,
      isForkPoint: i === 70,
      isOnActivePath: true,
      inActiveModelView: !isOmitted,
      title: `Step ${i}`,
      createdAt: 1000 + i,
    })
    prevId = id
  }
  // Add a 6-step alternate fork branch off p_70
  let altPrev = 'p_70'
  for (let j = 0; j < 6; j++) {
    const id = `p_alt_${j}`
    placements.push({
      id,
      nodeId: `n_alt_${j}`,
      parentId: altPrev,
      kind: j % 2 === 0 ? 'user' : 'assistant',
      isOnActivePath: false,
      inActiveModelView: false,
      title: `Alt ${j}`,
      createdAt: 2000 + j,
    })
    altPrev = id
  }

  const graph = {
    workspace: '/tmp/bench168',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'bench168', kind: 'workspace' },
      { id: 's168', title: '168步实测主会话', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', hasContextTree: true, createdAt: 1, updatedAt: 1 },
    ],
  }
  const expanded = { s168: { placements } }

  const windowedLR = helpers.computeTidyTreeLayout(graph, expanded, {}, { activeSessionId: 's168', expandedSessions: { s168: true }, direction: 'lr' })
  const windowedTB = helpers.computeTidyTreeLayout(graph, expanded, {}, { activeSessionId: 's168', expandedSessions: { s168: true }, direction: 'tb' })

  assert.equal(helpers.checkLayoutNoOverlap(windowedLR.nodes, 0).length, 0, '168-step windowed LR must have 0 overlaps')
  assert.equal(helpers.checkLayoutNoOverlap(windowedTB.nodes, 0).length, 0, '168-step windowed TB must have 0 overlaps')
  // Fork point p_70 and BOTH branches (main tail + alt branch) MUST remain visible even under default tail-focus windowing!
  assert.ok(windowedLR.byId.get('ctx::s168::p_70'), 'fork point p_70 must ALWAYS stay visible')
  assert.ok(windowedLR.byId.get('ctx::s168::p_167'), 'main branch tail cursor p_167 must stay visible')
  assert.ok(windowedLR.byId.get('ctx::s168::p_alt_0'), 'alternate fork branch must ALWAYS stay visible')
  const railWins = windowedLR.virtualWindows.filter((w) => w.kind === 'rail')
  assert.ok(railWins.length >= 2, `long pre-fork & post-fork linear segments should register rail virtual windows, got ${railWins.length}`)
  assert.ok(windowedLR.nodes.some((n) => n.railFadeLevel === 3), 'windowed rail front must have accordion fade levels')
  assert.ok(windowedLR.bounds.width <= 950, `Default tail-focused 168-step LR should fit cleanly <= 950px, got ${Math.round(windowedLR.bounds.width)}px`)

  // Full expanded view (or disableRailWindow) preserves every step, run-stack, and heavy token ribbon
  const afterLR = helpers.computeTidyTreeLayout(graph, expanded, {}, { activeSessionId: 's168', expandedSessions: { s168: true }, direction: 'lr', disableRailWindow: true })
  const afterTB = helpers.computeTidyTreeLayout(graph, expanded, {}, { activeSessionId: 's168', expandedSessions: { s168: true }, direction: 'tb', disableRailWindow: true })

  assert.equal(helpers.checkLayoutNoOverlap(afterLR.nodes, 0).length, 0, '168-step expanded LR must have 0 overlaps')
  assert.equal(helpers.checkLayoutNoOverlap(afterTB.nodes, 0).length, 0, '168-step expanded TB must have 0 overlaps')

  // Verify consecutive fragments tile directly on the main rail (NO confusing +N context-run visual aggregation)
  assert.equal(afterLR.nodes.some((n) => n.kind === 'context-run'), false, 'consecutive tool-pair items must tile directly with zero context-run aggregation')
  for (const pid of ['p_18', 'p_19', 'p_20', 'p_21', 'p_22', 'p_23']) {
    assert.ok(afterLR.byId.get(`ctx::s168::${pid}`), `consecutive placement ${pid} must appear directly on main rail`)
  }

  // Strict flow-axis width hierarchy regardless of token size: User > Assistant > Group/Compression >= Tool/Ordinary
  const userNode = afterLR.byId.get('ctx::s168::p_3')
  const asstNode = afterLR.byId.get('ctx::s168::p_1')
  const groupNode = afterLR.byId.get('ctx::s168::p_12')
  const compNode = afterLR.byId.get('ctx::s168::p_30')
  const toolNode = afterLR.byId.get('ctx::s168::p_2')
  assert.ok(userNode && asstNode && groupNode && compNode && toolNode)
  assert.ok(
    userNode.w > asstNode.w && asstNode.w > groupNode.w && groupNode.w >= toolNode.w && asstNode.w > compNode.w,
    `flow width hierarchy violated: user=${userNode.w}, asst=${asstNode.w}, group=${groupNode.w}, comp=${compNode.w}, tool=${toolNode.w}`,
  )
  assert.equal(userNode.h, helpers.UNIFORM_BAR_HEIGHT, `default mode uniform height user=${userNode.h}`)
  assert.equal(asstNode.h, helpers.UNIFORM_BAR_HEIGHT, `default mode uniform height assistant=${asstNode.h}`)
  assert.equal(toolNode.h, helpers.UNIFORM_BAR_HEIGHT, `default mode uniform height tool=${toolNode.h}`)
  assert.equal(groupNode.h, helpers.UNIFORM_BAR_HEIGHT, `default mode uniform height group=${groupNode.h}`)
  assert.equal(compNode.h, helpers.UNIFORM_BAR_HEIGHT, `default mode uniform height compression=${compNode.h}`)

  const stepsPer900px = Math.floor(900 / (cfg.sizes.ctxNode.w + cfg.dxContextStep))
  console.log(
    `[168-STEP-TRUE-TOPOLOGY] Windowed LR=${Math.round(windowedLR.bounds.width)}px | Expanded LR=${Math.round(afterLR.bounds.width)}px | TB=${Math.round(afterTB.bounds.height)}px | railWins=${railWins.length}`,
  )
  assert.ok(afterLR.bounds.width <= 2100, `Expected 168-step expanded LR width <= 2100px, got ${Math.round(afterLR.bounds.width)}px`)
  assert.ok(stepsPer900px >= 90, `Expected >= 90 steps visible in 900px width, got ${stepsPer900px}`)

  // Also measure real context-workspace DB (closest to ~168 steps) when available
  const baseDir = process.env.DSH_HOME ? path.join(process.env.DSH_HOME, 'context-workspaces') : ''
  if (baseDir && fs.existsSync(baseDir)) {
    const dirs = fs.readdirSync(baseDir, { withFileTypes: true }).filter((d) => d.isDirectory())
    let best = null
    for (const d of dirs) {
      const dbPath = path.join(baseDir, d.name, 'context.sqlite')
      if (!fs.existsSync(dbPath)) continue
      const t = parseContextSqliteFile(dbPath, d.name)
      if (!best || Math.abs(t.placements.length - 168) < Math.abs(best.tree.placements.length - 168)) {
        best = { id: d.name, tree: t }
      }
    }
    if (best && best.tree.placements.length > 0) {
      const rGraph = {
        workspace: '/tmp/real',
        nodes: [
          { id: 'WORKSPACE_ROOT', title: 'real', kind: 'workspace' },
          { id: best.id, title: best.id, kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', hasContextTree: true, createdAt: 1, updatedAt: 1 },
        ],
      }
      const rAfter = helpers.computeTidyTreeLayout(rGraph, { [best.id]: best.tree }, {}, { activeSessionId: best.id, expandedSessions: { [best.id]: true }, direction: 'lr' })
      assert.equal(helpers.checkLayoutNoOverlap(rAfter.nodes, 0).length, 0, 'Real cluster LR must have 0 overlaps')
      const rAfterTB = helpers.computeTidyTreeLayout(rGraph, { [best.id]: best.tree }, {}, { activeSessionId: best.id, expandedSessions: { [best.id]: true }, direction: 'tb' })
      assert.equal(helpers.checkLayoutNoOverlap(rAfterTB.nodes, 0).length, 0, 'Real cluster TB must have 0 overlaps')
      console.log(
        `[REAL-CLUSTER-TRUE-TOPOLOGY] session=${best.id} steps=${best.tree.placements.length} LR width=${Math.round(rAfter.bounds.width)}px | TB height=${Math.round(rAfterTB.bounds.height)}px`,
      )
    }
  }
})

test('5. agy-acp / session.v4.jsonl.zstd fallback parsing (synthetic + real host sessions) filters host reminders & extracts turns', () => {
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-acp-log-test-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const events = [
      { type: 'session', version: 4, id: 'session-acp-syn', createdAt: 1700000000000, cwd: '/tmp/acp', agentPreset: 'standard' },
      { type: 'session/title', time: 1700000001000, data: { title: 'ACP 测试会话' } },
      { type: 'turn/start', time: 1700000002000, data: { turn: 1 } },
      {
        type: 'user/message',
        time: 1700000002100,
        data: {
          id: 'u-real-1',
          role: 'user',
          source: { kind: 'user' },
          content: [{ type: 'text', text: '帮我查一下节点树为什么不显示 agy-acp 节点' }],
        },
      },
      {
        type: 'user/message',
        time: 1700000002110,
        data: {
          id: 'u-inject-1',
          role: 'user',
          content: [{ type: 'text', text: '<system-reminder>\nWorkspace instructions...</system-reminder>' }],
        },
      },
      {
        type: 'user/message',
        time: 1700000002120,
        data: {
          id: 'u-inject-2',
          role: 'user',
          content: [{ type: 'text', text: '[INTENT-TREE-CONTEXT rev=55]\n- snapshot...' }],
        },
      },
      { type: 'tool/call', time: 1700000002300, data: { turn: 1, step: 1, callId: 'c1', name: 'read_file', arguments: '{"Path":"/tmp/a.js"}' } },
      { type: 'tool/result', time: 1700000002500, data: { turn: 1, step: 1, message: { toolCallId: 'c1', content: [{ type: 'text', text: 'file ok' }] } } },
      {
        type: 'assistant/message',
        time: 1700000003000,
        data: {
          turn: 1,
          step: 2,
          message: { id: 'a-real-1', role: 'assistant', content: [{ type: 'text', text: '因为 agy-acp 没有 context.sqlite，已改为解析 session.v4.jsonl.zstd！' }] },
        },
      },
      { type: 'turn/end', time: 1700000003100, data: { turn: 1 } },
      { type: 'turn/start', time: 1700000010000, data: { turn: 2 } },
      {
        type: 'user/message',
        time: 1700000010100,
        data: {
          id: 'u-real-2',
          role: 'user',
          source: { kind: 'user' },
          content: [{ type: 'text', text: '太棒了，左右点击也要联动跳转' }],
        },
      },
      {
        type: 'assistant/message',
        time: 1700000011000,
        data: {
          turn: 2,
          step: 1,
          message: { id: 'a-real-2', role: 'assistant', content: [{ type: 'text', text: '已实现双向实时同步与平滑滚动定位！' }] },
        },
      },
      { type: 'turn/end', time: 1700000011100, data: { turn: 2 } },
    ]
    const raw = events.map((e) => JSON.stringify(e)).join('\n') + '\n'
    fs.writeFileSync(logPath, zlib.zstdCompressSync(Buffer.from(raw, 'utf8')))

    const parsed = parseSessionLogAsTree(logPath, 'session-acp-syn')
    assert.equal(parsed.hasContextTree, true)
    assert.equal(parsed.hasTimeline, true)
    assert.equal(parsed.source, 'session-log')
    // Turn 1: user + tools auto-group + assistant (3); Turn 2: user + assistant (2) => 5 total
    assert.equal(parsed.placements.length, 5)
    assert.equal(parsed.summary.turnCount, 2)
    assert.equal(parsed.summary.autoGroupCount, 1)

    const kinds = parsed.placements.map((p) => `${p.turn}:${p.kind}:${p.semanticKind}`)
    assert.deepEqual(kinds, [
      '1:user:node',
      '1:container:auto-group',
      '1:assistant:node',
      '2:user:node',
      '2:assistant:node',
    ])
    // Ensure <system-reminder> and [INTENT-TREE-CONTEXT were stripped
    for (const p of parsed.placements) {
      assert.ok(!p.title.includes('<system-reminder>'), 'must not leak <system-reminder>')
      assert.ok(!p.summary.includes('[INTENT-TREE-CONTEXT'), 'must not leak [INTENT-TREE-CONTEXT')
      assert.equal(p.isOnActivePath, true)
      assert.equal(p.inActiveModelView, true)
    }
    assert.equal(parsed.placements[0].messageId, 'u-real-1')
    assert.equal(parsed.placements[1].containerChildren.length, 2)
    assert.deepEqual(parsed.placements[1].containerChildren.map((c) => c.kind), ['tool-call', 'tool-result'])
    assert.equal(parsed.placements[4].isCursor, true)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }

  // Optional real host agy-acp session verification (read-only, enabled via env)
  const realMainSid = process.env.NT_REAL_ACP_MAIN_SID || ''
  const realLog = realMainSid ? resolveSessionLogFile(realMainSid) : null
  if (realLog) {
    const res = sessionTree(realMainSid)
    assert.equal(res.ok, true)
    assert.equal(res.hasContextTree, true)
    assert.equal(res.source, 'session-log')
    assert.ok(res.placements.length >= 20, `expected >= 20 placements for real agy-acp session, got ${res.placements.length}`)
    assert.ok(res.summary.turnCount >= 10, `expected >= 10 turns, got ${res.summary.turnCount}`)
    assert.ok(res.summary.autoGroupCount >= 10, `real agy-acp session must emit process auto-groups from reasoning + sidecar, got ${res.summary.autoGroupCount}`)
    const realChildren = res.placements.flatMap((p) => p.containerChildren || [])
    const realToolCalls = realChildren.filter((c) => c.kind === 'tool-call')
    const realToolResults = realChildren.filter((c) => c.kind === 'tool-result')
    const realReasonings = realChildren.filter((c) => c.kind === 'reasoning')
    assert.ok(realReasonings.length >= 100, `expected >= 100 reasoning blocks on real agy-acp session, got ${realReasonings.length}`)
    assert.ok(realToolCalls.length >= 100, `expected >= 100 sidecar tool-calls on real agy-acp session, got ${realToolCalls.length}`)
    assert.ok(realToolResults.length >= 100, `expected >= 100 sidecar tool-results on real agy-acp session, got ${realToolResults.length}`)
    for (const p of res.placements) {
      assert.ok(!p.title.includes('<system-reminder>'), 'real agy-acp must filter <system-reminder>')
      assert.ok(!p.title.includes('[INTENT-TREE-CONTEXT'), 'real agy-acp must filter [INTENT-TREE-CONTEXT')
    }
    console.log(
      `[REAL-AGY-ACP] session=${realMainSid} source=${res.source} turns=${res.summary.turnCount} placements=${res.placements.length} autoGroups=${res.summary.autoGroupCount} toolCalls=${realToolCalls.length} toolResults=${realToolResults.length} reasonings=${realReasonings.length} tokens=~${res.summary.effectiveTokens}`,
    )
  }

  const realSubSid = process.env.NT_REAL_ACP_SUB_SID || ''
  if (realSubSid && resolveSessionLogFile(realSubSid)) {
    const subRes = sessionTree(realSubSid)
    assert.equal(subRes.ok, true)
    assert.equal(subRes.hasContextTree, true)
    assert.equal(subRes.source, 'session-log')
    assert.ok(subRes.summary.autoGroupCount >= 1, 'real agy-acp subagent with tool calls should produce auto-group')
    console.log(
      `[REAL-AGY-ACP-SUB] session=${realSubSid} turns=${subRes.summary.turnCount} placements=${subRes.placements.length} autoGroups=${subRes.summary.autoGroupCount} tools=${subRes.placements.find((p) => p.isAutoGroup)?.memberCount || 0}`,
    )
  }
})

test('6. Isomorphic panorama + Scene-Native virtual window (20+ subagents live-expandable, stable createdAt order, DOM timestamp filter & single viewport match)', () => {
  const helpers = loadClientHelpers()
  const subagents = []
  for (let i = 1; i <= 20; i++) {
    subagents.push({
      id: `sub-${i}`,
      title: `雷霆子代理 #${i}：并行切片任务`,
      kind: 'session',
      isMain: false,
      parentId: 'main-boss',
      edgeType: i % 5 === 0 ? 'lineage' : 'spawn',
      hasContextTree: true,
      placementCount: 6 + i,
      createdAt: 1000 + i * 10,
      updatedAt: 2000 + i * 10,
    })
  }
  const placements = []
  let prev = null
  for (let i = 0; i < 12; i++) {
    const id = `p_${i}`
    placements.push({
      id,
      placementId: id,
      nodeId: `n_${i}`,
      parentId: prev,
      turn: Math.floor(i / 2) + 1,
      kind: i % 2 === 0 ? 'user' : 'assistant',
      semanticKind: 'node',
      isOnActivePath: true,
      inActiveModelView: true,
      title: `Step ${i}`,
      createdAt: 1000 + i,
    })
    prev = id
  }
  const subPlacements = [
    { id: 'sp_1', placementId: 'sp_1', nodeId: 'sn_1', parentId: null, turn: 1, kind: 'user', semanticKind: 'node', title: '子代理首轮', createdAt: 100 },
    { id: 'sp_2', placementId: 'sp_2', nodeId: 'sn_2', parentId: 'sp_1', turn: 1, kind: 'assistant', semanticKind: 'node', title: '子代理回复', isCursor: true, createdAt: 101 },
  ]

  const graph = {
    workspace: '/tmp/thunder',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'thunder', kind: 'workspace' },
      { id: 'main-early', title: '早期主会话', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', hasContextTree: false, createdAt: 500, updatedAt: 500 },
      {
        id: 'main-boss',
        title: '主会话：雷霆 20 子代理',
        kind: 'session',
        isMain: true,
        parentId: 'WORKSPACE_ROOT',
        edgeType: 'root',
        hasContextTree: true,
        createdAt: 900,
        updatedAt: 5000,
      },
      ...subagents,
    ],
  }
  const expanded = { 'main-boss': { placements }, 'sub-10': { placements: subPlacements } }

  // Focus activeSessionId on sub-10: virtual window auto-centers around sub-10 WITHOUT moving main-boss above main-early!
  const lr = helpers.computeTidyTreeLayout(
    graph,
    expanded,
    {},
    {
      activeSessionId: 'sub-10',
      expandedSessions: { 'main-boss': true, 'sub-10': true },
      expandedSessionChildren: { 'main-boss': true },
      direction: 'lr',
    },
  )
  const tb = helpers.computeTidyTreeLayout(
    graph,
    expanded,
    {},
    {
      activeSessionId: 'sub-10',
      expandedSessions: { 'main-boss': true, 'sub-10': true },
      expandedSessionChildren: { 'main-boss': true },
      direction: 'tb',
    },
  )

  // No legacy dead subagent-bus container; all subagents are live isomorphic session nodes inside a Scene-Native virtualWindow
  assert.equal(lr.nodes.filter((n) => n.kind === 'subagent-bus').length, 0, 'legacy dead subagent-bus must be removed')
  assert.ok(lr.virtualWindows.length >= 1, '20 subagents should create a bounded Scene-Native virtualWindow')
  assert.ok(lr.byId.get('sub-10'), 'virtualWindow must auto-center to show active sub-10')
  assert.ok(lr.byId.get('ctx::sub-10::sp_1'), 'live subagent inside virtualWindow must expand its own context rail without clipping')
  assert.equal(lr.byId.get('sub-10').y, lr.byId.get('ctx::sub-10::sp_1').railY, 'expanded subagent pill must align flush with its context rail baseline')

  // Reverse-chronological order: newer main-boss (createdAt=900) MUST appear above older main-early (createdAt=500)
  // regardless of which session is active!
  assert.ok(
    lr.byId.get('main-boss').y < lr.byId.get('main-early').y,
    'newer main-boss session must appear above older main-early session in reverse-chronological order',
  )
  assert.equal(helpers.checkLayoutNoOverlap(lr.nodes, 0).length, 0, 'LR 20-subagent panorama must have 0 overlaps')
  assert.equal(helpers.checkLayoutNoOverlap(tb.nodes, 0).length, 0, 'TB 20-subagent panorama must have 0 overlaps')

  // Verify DOM auxiliary/timestamp filtering and single-node viewport match (fixes 14:21 & 4-bar blackout bugs)
  const fakeTimeEl = { tagName: 'TIME', innerText: '14:21', textContent: '14:21', getAttribute: () => null }
  const fakeTextTimeEl = { tagName: 'SPAN', innerText: '14:21:05', textContent: '14:21:05', getAttribute: () => null }
  const fakeUserEl = {
    tagName: 'DIV',
    className: 'msg-bubble',
    innerText: '标记用户消息有bug',
    textContent: '标记用户消息有bug',
    getAttribute: (k) => (k === 'data-sender' ? 'user' : null),
    querySelector: () => null,
    parentElement: null,
  }
  assert.equal(helpers.isAuxiliaryDomElement(fakeTimeEl), true, '<time> element must be filtered')
  assert.equal(helpers.isAuxiliaryDomElement(fakeTextTimeEl), true, 'pure HH:MM:SS timestamp must be filtered')
  assert.equal(helpers.isAuxiliaryDomElement(fakeUserEl), false, 'real user message must be kept')
  assert.equal(helpers.inferDomElementKind(fakeUserEl), 'user', 'data-sender="user" must resolve as user')

  // Verify DSH native ui-chat attributes (data-chat-flow-kind / data-chat-group-key / data-chat-group-part)
  const nativeUserEl = {
    tagName: 'DIV',
    className: 'flowItem',
    innerText: '用户提问',
    hasAttribute: (k) => k === 'data-chat-flow-kind',
    getAttribute: (k) => (k === 'data-chat-flow-kind' ? 'user' : null),
  }
  const nativeGroupEl = {
    tagName: 'DIV',
    className: 'groupRoot',
    innerText: '已完成，用时 8 秒',
    hasAttribute: (k) => k === 'data-chat-group-key',
    getAttribute: (k) => (k === 'data-chat-group-key' ? 'g-1' : null),
  }
  const nativeRespEl = {
    tagName: 'DIV',
    className: 'flowItem',
    innerText: '助手最终回复',
    hasAttribute: (k) => k === 'data-chat-group-part',
    getAttribute: (k) => (k === 'data-chat-group-part' ? 'response' : null),
  }
  const nativeToolEl = {
    tagName: 'DIV',
    className: 'callRow',
    innerText: 'read_file',
    hasAttribute: (k) => k === 'data-chat-call-id',
    getAttribute: (k) => (k === 'data-chat-call-id' ? 'call-1' : null),
  }
  assert.equal(helpers.inferDomElementKind(nativeUserEl), 'user')
  assert.equal(helpers.inferDomElementKind(nativeGroupEl), 'auto-group')
  assert.equal(helpers.inferDomElementKind(nativeRespEl), 'assistant')
  assert.equal(helpers.inferDomElementKind(nativeToolEl), 'tool-pair')
  const userMeta = helpers.contextKindMeta('user')
  const asstMeta = helpers.contextKindMeta('assistant')
  const toolMeta = helpers.contextKindMeta('tool-pair')
  assert.ok(!userMeta.hasCap, 'user tick must not render removed top cap dot')
  assert.equal(userMeta.barLen, helpers.UNIFORM_BAR_HEIGHT, 'uniform default barLen for user')
  assert.equal(asstMeta.barLen, helpers.UNIFORM_BAR_HEIGHT, 'uniform default barLen for assistant')
  assert.equal(toolMeta.barLen, helpers.UNIFORM_BAR_HEIGHT, 'uniform default barLen for tool')
  assert.ok(userMeta.barThick > asstMeta.barThick && asstMeta.barThick > toolMeta.barThick, 'flow-width barThick hierarchy user > assistant > tool')

  const matched = helpers.resolveViewportMatchedNodeId(
    { placementId: '', nodeId: '', turn: 1, kind: 'assistant' },
    [
      { id: 'ctx::s::a', kind: 'context', sessionId: 's', placement: { id: 'p1', turn: 1, kind: 'assistant' } },
      { id: 'ctx::s::b', kind: 'context', sessionId: 's', placement: { id: 'p2', turn: 1, kind: 'assistant' } },
      { id: 'ctx::s::c', kind: 'context', sessionId: 's', placement: { id: 'p3', turn: 1, kind: 'user' } },
    ],
    's',
  )
  assert.equal(typeof matched, 'string')
  assert.ok(matched === 'ctx::s::a' || matched === 'ctx::s::b', 'viewport anchor must resolve to exactly ONE node ID')

  // Verify client.js removed manual workspace switcher and viewMode cluster/overview split
  const clientSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'client.js'), 'utf8')
  assert.ok(!clientSrc.includes('setManualWorkspace'), 'Right sidebar must NOT contain manual workspace switcher')
  assert.ok(!clientSrc.includes('setViewMode'), 'Panorama canvas must NOT split into separate cluster vs overview views')

  console.log(
    `[ISOMORPHIC-PANORAMA-20] LR bounds=${Math.round(lr.bounds.width)}x${Math.round(lr.bounds.height)}px | TB bounds=${Math.round(tb.bounds.width)}x${Math.round(tb.bounds.height)}px | virtualWindows=${lr.virtualWindows.length}`,
  )
})

test('7. Nested container children carry ownerPlacementId, slotPath & read-only ancestorChain (including frozen compression bays)', () => {
  const helpers = loadClientHelpers()
  const graph = {
    workspace: '/tmp/ws-nested',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-nested', kind: 'workspace', parentId: null },
      { id: 's-nest', title: 'Nested Session', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', createdAt: 1000, updatedAt: 2000, hasContextTree: true, contextSummary: {} },
    ],
  }
  const expandedTrees = {
    's-nest': {
      activeCursorPlacementId: 'p_comp_outer',
      placements: [
        {
          id: 'p_comp_outer',
          parentId: null,
          childIds: [],
          depth: 0,
          turn: 1,
          kind: 'group',
          containerKind: 'compression',
          isGroup: true,
          isCompressionGroup: true,
          title: 'Outer Compression',
          effectiveTokens: 80,
          totalTokens: 900,
          memberCount: 2,
          frozenCount: 1,
          onActiveBranch: true,
          isCursor: true,
          createdAt: 1000,
          compression: { summaryTitle: 'Outer Σ', summaryPreview: 'summary' },
          containerChildren: [
            {
              slotId: 'slot_frozen_grp',
              nodeId: 'n_inner_grp',
              kind: 'group',
              containerKind: 'group',
              slotRole: 'frozen',
              frozen: true,
              title: 'Inner Frozen Group',
              memberCount: 1,
              children: [
                {
                  slotId: 'slot_deep_leaf',
                  nodeId: 'n_deep_leaf',
                  kind: 'assistant',
                  slotRole: 'frozen',
                  frozen: true,
                  title: 'Deep Frozen Leaf',
                },
              ],
            },
            {
              slotId: 'slot_retained_leaf',
              nodeId: 'n_retained_leaf',
              kind: 'user',
              slotRole: 'retained',
              frozen: false,
              title: 'Retained User Leaf',
            },
          ],
        },
      ],
    },
  }

  const outerId = 'ctx::s-nest::p_comp_outer'
  const pass1 = helpers.computeTidyTreeLayout(
    graph,
    expandedTrees,
    { [outerId]: true },
    { activeSessionId: 's-nest', expandedSessions: { 's-nest': true }, direction: 'lr' },
  )
  const innerGrpPass1 = pass1.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'slot_frozen_grp')
  assert.ok(innerGrpPass1, 'expanding outer compression must reveal inner frozen group in side bay')

  const res = helpers.computeTidyTreeLayout(
    graph,
    expandedTrees,
    { [outerId]: true, [innerGrpPass1.id]: true },
    { activeSessionId: 's-nest', expandedSessions: { 's-nest': true }, direction: 'lr' },
  )

  const innerGrpSemantic = res.semanticById.get(innerGrpPass1.id)
  const innerGrpCap = res.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'slot_frozen_grp')
  const deepLeaf = res.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'slot_deep_leaf')
  const retained = res.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'slot_retained_leaf')
  assert.ok(innerGrpSemantic && !innerGrpCap, 'expanded nested fold-group must live in semanticById with ZERO cap node in layout.nodes')
  assert.ok(deepLeaf && retained, 'all nested leaf container-child nodes must be laid out when expanded')
  assert.equal(deepLeaf.ownerPlacementId, 'p_comp_outer')
  assert.deepEqual(Array.from(deepLeaf.slotPath), ['slot_frozen_grp', 'slot_deep_leaf'])
  assert.equal(deepLeaf.isFrozen, true)
  assert.equal(deepLeaf.ancestorChain.length, 2)
  assert.equal(deepLeaf.ancestorChain[0].isCompression, true)
  assert.equal(deepLeaf.ancestorChain[0].needsFrozenReveal, true, 'outer compression must use read-only frozen bay reveal')
  assert.equal(deepLeaf.ancestorChain[1].isCompression, false)
  assert.deepEqual(Array.from(deepLeaf.ancestorChain[1].slotPath), ['slot_frozen_grp'])

  // Retained item inside compression stays on materialized rail and does not need frozen reveal
  assert.equal(retained.isFrozen, false)
  assert.equal(retained.ancestorChain[0].needsFrozenReveal, false)

  // Verify DOM toggle button discriminator separates frozenToggle from regular group collapse button
  const frozenBtn = { className: 'ContextBlock_frozenToggle__abc', textContent: '3 项已压缩' }
  const groupBtn = { className: 'ContextBlock_groupToggle__xyz', textContent: '折叠分组' }
  assert.equal(helpers.isFrozenToggleButton(frozenBtn), true)
  assert.equal(helpers.isFrozenToggleButton(groupBtn), false)

  // Verify viewport range resolution highlights the FULL visible span + exact child occurrence hover
  const visibleIds = helpers.resolveViewportVisibleNodeIds(
    [
      { occurrenceKey: 'p:p_comp_outer/c:slot_frozen_grp/c:slot_deep_leaf', placementId: 'p_comp_outer' },
      { occurrenceKey: 'p:p_comp_outer/c:slot_retained_leaf', placementId: 'p_comp_outer' },
    ],
    res.nodes,
    's-nest',
  )
  assert.equal(visibleIds.has(deepLeaf.id), true, 'visible range should include exact expanded nested child')
  assert.equal(visibleIds.has(retained.id), true, 'visible range should include retained sibling')
  const bands = helpers.computeViewportHighlightBands(visibleIds, res.nodes, 'lr')
  assert.ok(bands.length >= 1, 'viewport highlight bands should cover visible nodes')
})

test('8. Configurable orthogonal token-height mode (log/sqrt/linear) & independent item gap (0/1/3px), LR & TB zero-overlap', () => {
  const helpers = loadClientHelpers()

  // 1. Config normalization defaults & bounds (tokenHeight + independent itemGap)
  assert.deepEqual({ ...helpers.normalizeTokenHeightConfig(null) }, { enabled: false, mode: 'uniform', scale: 'sqrt' })
  assert.deepEqual({ ...helpers.normalizeTokenHeightConfig({ enabled: true, scale: 'log' }) }, { enabled: true, mode: 'token', scale: 'log' })
  assert.deepEqual({ ...helpers.normalizeTokenHeightConfig({ enabled: true, scale: 'linear' }) }, { enabled: true, mode: 'token', scale: 'linear' })
  assert.deepEqual({ ...helpers.normalizeTokenHeightConfig({ enabled: true, scale: 'invalid' }) }, { enabled: true, mode: 'token', scale: 'sqrt' })
  assert.equal(helpers.normalizeItemGap(0), 0)
  assert.equal(helpers.normalizeItemGap(1), 1)
  assert.equal(helpers.normalizeItemGap(3), 3)
  assert.equal(helpers.normalizeItemGap(99), 6)
  assert.equal(helpers.normalizeItemGap('bad'), 1)

  // 2. Monotonicity & strict >= minPx floor across all three curves
  for (const scale of ['linear', 'sqrt', 'log']) {
    const h0 = helpers.computeProportionalTokenSize(0, { scale, maxTokens: 10000, minPx: 6, maxPx: 54 })
    const hTiny = helpers.computeProportionalTokenSize(5, { scale, maxTokens: 10000, minPx: 6, maxPx: 54 })
    const hMid = helpers.computeProportionalTokenSize(1000, { scale, maxTokens: 10000, minPx: 6, maxPx: 54 })
    const hBig = helpers.computeProportionalTokenSize(10000, { scale, maxTokens: 10000, minPx: 6, maxPx: 54 })
    assert.ok(h0 >= 6 && hTiny >= 6, `${scale}: min pixel height must be >= 6px`)
    assert.ok(hTiny <= hMid && hMid < hBig, `${scale}: heights must grow monotonically (${hTiny} <= ${hMid} < ${hBig})`)
  }

  // Curve separation check: at 10% of maxTokens, linear < sqrt < log
  const rel = (scale) =>
    helpers.computeProportionalTokenSize(1000, { scale, maxTokens: 10000, minPx: 1, maxPx: 100 }) /
    helpers.computeProportionalTokenSize(10000, { scale, maxTokens: 10000, minPx: 1, maxPx: 100 })
  assert.ok(rel('linear') < rel('sqrt') && rel('sqrt') < rel('log'), 'relative compression must satisfy linear < sqrt < log')

  // 3. Full layout verification in LR & TB with independent itemGap (0, 1, 3):
  //    - LR: token weight drives orthogonal height `h`, flow width `w` stays compact!
  //    - Collapsed fold group keeps compact width `w` (~11-12px) while `h` reflects total group tokens!
  //    - Compression Σ keeps summary effectiveTokens height (not raw 9000 frozen tokens).
  const graph = {
    workspace: '/tmp/ws-tokheight',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-tokheight', kind: 'workspace', parentId: null },
      { id: 's-th', title: 'Token Height Session', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', createdAt: 1000, updatedAt: 2000, hasContextTree: true, contextSummary: {} },
    ],
  }
  const expandedTrees = {
    's-th': {
      activeCursorPlacementId: 'p6',
      placements: [
        { id: 'p1', parentId: null, childIds: ['p2'], turn: 1, kind: 'user', effectiveTokens: 10, totalTokens: 10, onActiveBranch: true, createdAt: 1 },
        { id: 'p2', parentId: 'p1', childIds: ['p3'], turn: 1, kind: 'tool-pair', effectiveTokens: 500, totalTokens: 500, onActiveBranch: true, createdAt: 2 },
        { id: 'p3', parentId: 'p2', childIds: ['p4'], turn: 1, kind: 'assistant', effectiveTokens: 4000, totalTokens: 4000, onActiveBranch: true, createdAt: 3 },
        {
          id: 'p4',
          parentId: 'p3',
          childIds: ['p5'],
          turn: 2,
          kind: 'container',
          containerKind: 'auto-group',
          isGroup: true,
          isAutoGroup: true,
          effectiveTokens: 8000,
          totalTokens: 8000,
          memberCount: 2,
          containerChildren: [
            { slotId: 'c0', nodeId: 'tc0', kind: 'tool-pair', effectiveTokens: 40, totalTokens: 40 },
            { slotId: 'c1', nodeId: 'tc1', kind: 'tool-pair', effectiveTokens: 7960, totalTokens: 7960 },
          ],
          onActiveBranch: true,
          createdAt: 4,
        },
        {
          id: 'p5',
          parentId: 'p4',
          childIds: ['p6'],
          turn: 3,
          kind: 'group',
          containerKind: 'compression',
          isGroup: true,
          isCompressionGroup: true,
          effectiveTokens: 120,
          totalTokens: 9000,
          memberCount: 2,
          frozenCount: 2,
          containerChildren: [
            { slotId: 'f0', nodeId: 'fn0', kind: 'assistant', slotRole: 'frozen', frozen: true, effectiveTokens: 0, totalTokens: 4500 },
            { slotId: 'f1', nodeId: 'fn1', kind: 'assistant', slotRole: 'frozen', frozen: true, effectiveTokens: 0, totalTokens: 4500 },
          ],
          onActiveBranch: true,
          createdAt: 5,
        },
        { id: 'p6', parentId: 'p5', childIds: [], turn: 3, kind: 'assistant', effectiveTokens: 10000, totalTokens: 10000, isCursor: true, onActiveBranch: true, createdAt: 6 },
      ],
    },
  }

  for (const direction of ['lr', 'tb']) {
    for (const itemGap of [0, 1, 3]) {
      for (const scale of ['linear', 'sqrt', 'log']) {
        // Collapsed group test: collapsed group keeps compact flow size & tall orthogonal size
        const collapsed = helpers.computeTidyTreeLayout(
          graph,
          expandedTrees,
          {},
          { activeSessionId: 's-th', direction, tokenHeight: { enabled: true, scale }, itemGap },
        )
        assert.equal(helpers.checkLayoutNoOverlap(collapsed.nodes, 0).length, 0, `${direction} ${scale} gap=${itemGap} (collapsed) must have zero overlap`)
        const n1 = collapsed.byId.get('ctx::s-th::p1')
        const n2 = collapsed.byId.get('ctx::s-th::p2')
        const n3 = collapsed.byId.get('ctx::s-th::p3')
        const n4 = collapsed.byId.get('ctx::s-th::p4')
        const n5 = collapsed.byId.get('ctx::s-th::p5')
        const n6 = collapsed.byId.get('ctx::s-th::p6')
        assert.ok(n1 && n2 && n3 && n4 && n5 && n6)
        const crossDim = (n) => (direction === 'tb' ? n.w : n.h)
        const flowDim = (n) => (direction === 'tb' ? n.h : n.w)

        assert.ok(crossDim(n1) < crossDim(n3) && crossDim(n3) < crossDim(n6), `${direction}/${scale}: larger token element must have larger orthogonal dimension`)
        assert.ok(flowDim(n4) <= 13, `${direction}/${scale}: collapsed fold group must stay horizontally compact (${flowDim(n4)}px)`)
        assert.ok(crossDim(n4) > crossDim(n3), `${direction}/${scale}: collapsed 8k-token fold group must be taller than 4k-token assistant (${crossDim(n4)} vs ${crossDim(n3)})`)
        assert.ok(crossDim(n5) < crossDim(n4), `${direction}/${scale}: compression Σ main-rail size reflects summary 120 tok, not frozen 9000 tok`)

        // Verify exact independent gap (0px, 1px, or 3px) between adjacent elements n1 -> n2
        const actualGap = direction === 'tb'
          ? (n2.y - n2.h / 2) - (n1.y + n1.h / 2)
          : (n2.x - n2.w / 2) - (n1.x + n1.w / 2)
        assert.ok(Math.abs(actualGap - itemGap) < 0.05, `${direction}/${scale}: expected gap ${itemGap}px, got ${actualGap}`)

        // Expanded group test: height shifts from collapsed group block onto individual child items
        const expanded = helpers.computeTidyTreeLayout(
          graph,
          expandedTrees,
          { 'ctx::s-th::p4': true },
          { activeSessionId: 's-th', direction, tokenHeight: { enabled: true, scale }, itemGap },
        )
        assert.equal(helpers.checkLayoutNoOverlap(expanded.nodes, 0).length, 0, `${direction} ${scale} gap=${itemGap} (expanded) must have zero overlap`)
        const c0 = expanded.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'c0')
        const c1 = expanded.nodes.find((n) => n.kind === 'container-child' && n.item?.slotId === 'c1')
        assert.ok(c0 && c1)
        assert.ok(crossDim(c1) > crossDim(c0), `${direction}/${scale}: expanded 7960-tok child must be taller than 40-tok child`)
      }
    }
  }
})

test('9. ACP / native ui-chat two-layer process expansion sync (TurnProcessNodeView + ChatGroupSeat, callId fallback & non-collapsible consistency)', () => {
  // Lightweight mock DOM mirroring DSH ui-chat's real TurnProcessNodeView + ChatGroupSeat structure
  function makeEl(tag, attrs = {}, children = []) {
    const el = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      attrs: { ...attrs },
      children: [],
      parentElement: null,
      disabled: Boolean(attrs.disabled),
      hidden: Boolean(attrs.hidden),
      textContent: attrs.textContent || '',
      className: attrs.className || '',
      clickCount: 0,
      onClick: null,
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) && this.attrs[k] !== undefined },
      getAttribute(k) { return this.hasAttribute(k) ? String(this.attrs[k]) : null },
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'disabled') this.disabled = true; if (k === 'hidden') this.hidden = true },
      removeAttribute(k) { delete this.attrs[k]; if (k === 'disabled') this.disabled = false; if (k === 'hidden') this.hidden = false },
      click() { this.clickCount += 1; if (typeof this.onClick === 'function') this.onClick(this) },
      matches(sel) {
        return sel.split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
          const tokens = part.split(/\s+/)
          const last = tokens[tokens.length - 1]
          const matchSimple = (node, simple) => {
            if (!node) return false
            const tagMatch = simple.match(/^([a-zA-Z0-9_-]+)/)
            if (tagMatch && node.tagName !== tagMatch[1].toUpperCase()) return false
            const clsRe = /\.([a-zA-Z0-9_-]+)/g
            let cm
            while ((cm = clsRe.exec(simple)) !== null) {
              const clsList = String(node.className || '').split(/\s+/)
              if (!clsList.includes(cm[1])) return false
            }
            const attrRe = /\[([^\]=]+)(?:="([^"]*)")?\]/g
            let m
            while ((m = attrRe.exec(simple)) !== null) {
              const [, k, v] = m
              if (!node.hasAttribute(k)) return false
              if (v !== undefined && node.getAttribute(k) !== v) return false
            }
            return true
          }
          if (!matchSimple(this, last)) return false
          if (tokens.length === 1) return true
          let anc = this.parentElement
          for (let i = tokens.length - 2; i >= 0; i--) {
            while (anc && !matchSimple(anc, tokens[i])) anc = anc.parentElement
            if (!anc) return false
            anc = anc.parentElement
          }
          return true
        })
      },
      closest(sel) {
        let cur = this
        while (cur) {
          if (cur.matches(sel)) return cur
          cur = cur.parentElement
        }
        return null
      },
      querySelectorAll(sel) {
        const out = []
        const walk = (n) => {
          for (const ch of n.children) {
            if (ch.matches(sel)) out.push(ch)
            walk(ch)
          }
        }
        walk(this)
        return out
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null },
    }
    for (const ch of children) {
      ch.parentElement = el
      el.children.push(ch)
    }
    return el
  }

  // Build ACP Turn 2: outer TurnProcessNodeView (initially closed) + inner ChatGroupSeat (initially hidden & closed) + tool call
  const turn2OuterBtn = makeEl('button', { 'data-turn-process': '2', 'aria-expanded': 'false', textContent: '用时 8 秒' })
  const turn2OuterRow = makeEl('div', { 'data-chat-turn': '2', 'data-chat-flow-kind': 'turn-process' }, [turn2OuterBtn])

  const turn2InnerBtn = makeEl('button', { 'data-process-activity': 'commands', 'aria-expanded': 'false', textContent: '执行命令' })
  const turn2CallRow = makeEl('div', { 'data-chat-call-id': 'call_acp_001', textContent: 'ls -la' })
  const turn2Body = makeEl('div', { 'data-step-process-body': '' }, [turn2CallRow])
  const turn2GroupEl = makeEl('div', { 'data-chat-turn': '2', 'data-chat-group-key': 'grp_t2_0', 'data-turn-process-hidden': 'true' }, [turn2InnerBtn, turn2Body])

  turn2OuterBtn.onClick = () => {
    const next = turn2OuterBtn.getAttribute('aria-expanded') !== 'true'
    turn2OuterBtn.setAttribute('aria-expanded', next ? 'true' : 'false')
    if (next) {
      turn2OuterBtn.setAttribute('data-open', 'true')
      turn2GroupEl.removeAttribute('data-turn-process-hidden')
    } else {
      turn2OuterBtn.removeAttribute('data-open')
      turn2GroupEl.setAttribute('data-turn-process-hidden', 'true')
      turn2InnerBtn.setAttribute('aria-expanded', 'false')
    }
  }
  turn2InnerBtn.onClick = () => {
    const next = turn2InnerBtn.getAttribute('aria-expanded') !== 'true'
    turn2InnerBtn.setAttribute('aria-expanded', next ? 'true' : 'false')
  }

  // Build ACP Turn 3: flat-expanded always-open group (host refuses collapse)
  const turn3DisabledOuter = makeEl('button', { 'data-turn-process': '3', disabled: true, 'data-open': 'true' })
  const turn3OuterRow = makeEl('div', { 'data-chat-turn': '3', 'data-chat-flow-kind': 'turn-process' }, [turn3DisabledOuter])
  const turn3FlatGroup = makeEl('div', { 'data-chat-turn': '3', 'data-chat-group-key': 'grp_t3_0', 'data-group-expanded-mode': 'true' }, [
    makeEl('button', { 'data-process-activity': 'read', 'aria-expanded': 'false' }),
  ])

  const root = makeEl('div', {}, [turn2OuterRow, turn2GroupEl, turn3OuterRow, turn3FlatGroup])
  const mockDocument = {
    querySelector: (s) => root.querySelector(s),
    querySelectorAll: (s) => root.querySelectorAll(s),
  }
  const helpers = loadClientHelpers({ document: mockDocument })

  {
    // Placement from ACP session-log (note: deliberately pass turn=99 to verify callId cross-match resolves turn=2!)
    const acpPlacement = {
      id: 'log_t99_tools',
      turn: 99,
      kind: 'container',
      semanticKind: 'auto-group',
      containerKind: 'auto-group',
      isGroup: true,
      isAutoGroup: true,
      containerChildren: [{ slotId: 'tool_0', nodeId: 'call_acp_001', kind: 'tool-pair', title: 'bash' }],
    }

    assert.equal(helpers.isNativeChatProcessPlacement(acpPlacement), true)
    const st0 = helpers.readNativeProcessExpandedState(acpPlacement)
    assert.equal(st0.found, true)
    assert.equal(st0.resolved.turn, 2, 'callId fallback must resolve true DOM turn=2 despite drifted log turn')
    assert.equal(st0.expanded, false, 'collapsed outer TurnProcessNodeView must report expanded=false')
    assert.equal(st0.controllable, true)

    // Right -> Left expand: must open BOTH outer TurnProcessNodeView AND inner ChatGroupSeat
    const expRes = helpers.setNativeProcessExpandedState(acpPlacement, true)
    assert.equal(expRes.changed, true)
    assert.equal(turn2OuterBtn.getAttribute('aria-expanded'), 'true')
    assert.equal(turn2InnerBtn.getAttribute('aria-expanded'), 'true')
    assert.equal(helpers.readNativeProcessExpandedState(acpPlacement).expanded, true)

    // Right -> Left collapse: must collapse outer TurnProcessNodeView (and cascade inner)
    const colRes = helpers.setNativeProcessExpandedState(acpPlacement, false)
    assert.equal(colRes.changed, true)
    assert.equal(turn2OuterBtn.getAttribute('aria-expanded'), 'false')
    assert.equal(turn2InnerBtn.getAttribute('aria-expanded'), 'false')
    assert.equal(helpers.readNativeProcessExpandedState(acpPlacement).expanded, false)

    // Turn 3 non-collapsible flat-expanded group: must report expanded=true & controllable=false, never drift out of sync
    const flatPlacement = {
      id: 'log_t3_tools',
      turn: 3,
      kind: 'container',
      semanticKind: 'auto-group',
      containerKind: 'auto-group',
      isGroup: true,
      isAutoGroup: true,
      containerChildren: [],
    }
    const flatSt = helpers.readNativeProcessExpandedState(flatPlacement)
    assert.equal(flatSt.found, true)
    assert.equal(flatSt.expanded, true, 'flat-expanded ACP turn must report expanded=true despite hidden inner button')
    assert.equal(flatSt.controllable, false)
    const tryCollapse = helpers.setNativeProcessExpandedState(flatPlacement, false)
    assert.equal(tryCollapse.changed, false)
    assert.equal(tryCollapse.actualExpanded, true, 'when host refuses collapse, actualExpanded remains true so right tree reconciles cleanly')
  }
})

test('10. Unified visible flow stream: giant expanded fold groups obey railWindowSize & viewport highlight band never splits across expanded groups', () => {
  const helpers = loadClientHelpers()
  const graph = {
    workspace: '/tmp/ws-unified',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-unified', kind: 'workspace', parentId: null },
      { id: 's-uni', title: 'Unified Flow Session', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', edgeType: 'root', createdAt: 1000, updatedAt: 2000, hasContextTree: true, contextSummary: {} },
    ],
  }

  // Case A: 45-child giant expanded fold group MUST obey railWindowSize (default 28), produce rail-anchor & clipped bracket
  const giantChildren = Array.from({ length: 45 }, (_, i) => ({
    slotId: `gc_${i}`,
    nodeId: `gn_${i}`,
    kind: 'tool-pair',
    title: `Step ${i}`,
    effectiveTokens: 120 + i * 10,
    totalTokens: 120 + i * 10,
  }))
  const giantTrees = {
    's-uni': {
      activeCursorPlacementId: 'p_after',
      placements: [
        { id: 'p_before', parentId: null, childIds: ['p_giant'], turn: 1, kind: 'user', effectiveTokens: 50, totalTokens: 50, onActiveBranch: true, createdAt: 1 },
        {
          id: 'p_giant',
          parentId: 'p_before',
          childIds: ['p_after'],
          turn: 1,
          kind: 'container',
          containerKind: 'auto-group',
          isGroup: true,
          isAutoGroup: true,
          effectiveTokens: 9000,
          totalTokens: 9000,
          memberCount: giantChildren.length,
          containerChildren: giantChildren,
          onActiveBranch: true,
          createdAt: 2,
        },
        { id: 'p_after', parentId: 'p_giant', childIds: [], turn: 1, kind: 'assistant', effectiveTokens: 400, totalTokens: 400, isCursor: true, onActiveBranch: true, createdAt: 3 },
      ],
    },
  }

  const giantLayout = helpers.computeTidyTreeLayout(
    graph,
    giantTrees,
    { 'ctx::s-uni::p_giant': true },
    { activeSessionId: 's-uni', direction: 'lr', railWindowSize: 20 },
  )
  assert.equal(helpers.checkLayoutNoOverlap(giantLayout.nodes, 0).length, 0, 'windowed giant expanded group must have zero overlap')
  const visibleFlowNodes = giantLayout.nodes.filter((n) => n.kind === 'context' || n.kind === 'container-child')
  assert.ok(visibleFlowNodes.length <= 20, `giant 45-child expanded group MUST be constrained by railWindowSize=20 (got ${visibleFlowNodes.length})`)
  const railAnchors = giantLayout.nodes.filter((n) => n.kind === 'rail-anchor')
  assert.ok(railAnchors.length >= 1, 'giant expanded group must emit accordion rail-anchor chip instead of blowing up canvas width')
  assert.equal(giantLayout.byId.get('ctx::s-uni::p_giant'), undefined, 'expanded giant fold-group must NOT emit a fake cap node in layout.nodes')
  const giantSpine = giantLayout.groupSpines.find((b) => b.nodeId === 'ctx::s-uni::p_giant')
  assert.ok(giantSpine, 'visible tail of windowed expanded group must reconstruct centerline groupSpine')
  assert.equal(giantSpine.clippedStart, true, 'spine left side must be marked clippedStart when first member is scrolled out of window')
  assert.equal(giantSpine.clippedEnd, false, 'spine right side must remain closed when last member is in tail window')

  // Case B: Medium expanded fold group inside viewport -> viewport highlight band MUST be 1 single contiguous band covering [before, cap, children..., after]
  const mediumChildren = Array.from({ length: 6 }, (_, i) => ({
    slotId: `mc_${i}`,
    nodeId: `mn_${i}`,
    kind: 'tool-pair',
    title: `Tool ${i}`,
    effectiveTokens: 100,
    totalTokens: 100,
  }))
  const mediumTrees = {
    's-uni': {
      activeCursorPlacementId: 'p_after',
      placements: [
        { id: 'p_before', parentId: null, childIds: ['p_med'], turn: 1, kind: 'user', effectiveTokens: 80, totalTokens: 80, onActiveBranch: true, createdAt: 1 },
        {
          id: 'p_med',
          parentId: 'p_before',
          childIds: ['p_after'],
          turn: 1,
          kind: 'container',
          containerKind: 'auto-group',
          isGroup: true,
          isAutoGroup: true,
          effectiveTokens: 600,
          totalTokens: 600,
          memberCount: mediumChildren.length,
          containerChildren: mediumChildren,
          onActiveBranch: true,
          createdAt: 2,
        },
        { id: 'p_after', parentId: 'p_med', childIds: [], turn: 1, kind: 'assistant', effectiveTokens: 300, totalTokens: 300, isCursor: true, onActiveBranch: true, createdAt: 3 },
      ],
    },
  }
  const medLayout = helpers.computeTidyTreeLayout(
    graph,
    mediumTrees,
    { 'ctx::s-uni::p_med': true },
    { activeSessionId: 's-uni', direction: 'lr', itemGap: 3 },
  )
  // Simulate screenshot 1: p_before, p_med cap, and p_after are matched in viewport (children didn't individually match)
  const vpVisibleIds = new Set(['ctx::s-uni::p_before', 'ctx::s-uni::p_med', 'ctx::s-uni::p_after'])
  const bands = helpers.computeViewportHighlightBands(vpVisibleIds, medLayout.nodes, 'lr')
  assert.equal(bands.length, 1, 'viewport highlight band MUST NOT split across an expanded fold group')
  const nBefore = medLayout.byId.get('ctx::s-uni::p_before')
  const nAfter = medLayout.byId.get('ctx::s-uni::p_after')
  assert.ok(bands[0].x <= nBefore.x - nBefore.w / 2, 'single band must start at or before p_before')
  assert.ok(bands[0].x + bands[0].w >= nAfter.x + nAfter.w / 2, 'single band must cover through p_after including all expanded children')
  assert.equal(bands[0].count, 8, 'band must encompass before + 6 expanded children + after = 8 atoms (ZERO fake cap node)')
})

test('11. Pure spatial language: sub-element height-proportion viewport cursor, pixel-budget dynamic rail window (0px > 3px capacity), ACP drift/steering alignment & bold TokenHeight contrast', () => {
  const helpers = loadClientHelpers()

  // A. Sub-element height-proportion viewport cursor (zero flow padding, exact [startFrac, endFrac] bounds)
  const frPartial = helpers.computeElementViewportFractions({ top: 50, bottom: 250, height: 200 }, 100, 190)
  assert.equal(frPartial.visible, true)
  assert.ok(Math.abs(frPartial.startFrac - 0.25) < 1e-6, `expected startFrac=0.25, got ${frPartial.startFrac}`)
  assert.ok(Math.abs(frPartial.endFrac - 0.70) < 1e-6, `expected endFrac=0.70, got ${frPartial.endFrac}`)

  const fracGraph = {
    workspace: '/tmp/ws-spatial',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-spatial', kind: 'workspace', parentId: null },
      { id: 's-sp', title: 'spatial', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', createdAt: 10 },
    ],
  }
  const fracTrees = {
    's-sp': {
      sessionId: 's-sp',
      activeCursorPlacementId: 'p3',
      placements: [
        { id: 'p1', parentId: null, childIds: ['p2'], turn: 1, kind: 'user', effectiveTokens: 120, totalTokens: 120, onActiveBranch: true, createdAt: 1 },
        { id: 'p2', parentId: 'p1', childIds: ['p3'], turn: 1, kind: 'assistant', effectiveTokens: 20000, totalTokens: 20000, onActiveBranch: true, createdAt: 2 },
        { id: 'p3', parentId: 'p2', childIds: [], turn: 2, kind: 'user', effectiveTokens: 200, totalTokens: 200, isCursor: true, onActiveBranch: true, createdAt: 3 },
      ],
    },
  }
  const fracLayoutLR = helpers.computeTidyTreeLayout(fracGraph, fracTrees, {}, { activeSessionId: 's-sp', direction: 'lr', itemGap: 0 })
  const n2LR = fracLayoutLR.byId.get('ctx::s-sp::p2')
  // Single tall message spanning the entire screen: [0.25 .. 0.70] slices strictly inside n2LR!
  const singleBand = helpers.computeViewportHighlightBands(
    new Map([['ctx::s-sp::p2', { startFrac: 0.25, endFrac: 0.70 }]]),
    fracLayoutLR.nodes,
    'lr',
  )
  assert.equal(singleBand.length, 1)
  const n2Left = n2LR.x - n2LR.w / 2
  assert.ok(Math.abs(singleBand[0].x - (n2Left + 0.25 * n2LR.w)) < 0.05, 'start edge must match exact startFrac with ZERO fake flow pad')
  assert.ok(Math.abs((singleBand[0].x + singleBand[0].w) - (n2Left + 0.70 * n2LR.w)) < 0.05, 'end edge must match exact endFrac with ZERO fake flow pad')

  // Multi-node partial start & partial end in TB mode
  const fracLayoutTB = helpers.computeTidyTreeLayout(fracGraph, fracTrees, {}, { activeSessionId: 's-sp', direction: 'tb', itemGap: 1 })
  const n1TB = fracLayoutTB.byId.get('ctx::s-sp::p1')
  const n3TB = fracLayoutTB.byId.get('ctx::s-sp::p3')
  const multiBandTB = helpers.computeViewportHighlightBands(
    new Map([
      ['ctx::s-sp::p1', { startFrac: 0.5, endFrac: 1 }],
      ['ctx::s-sp::p3', { startFrac: 0, endFrac: 0.4 }],
    ]),
    fracLayoutTB.nodes,
    'tb',
  )
  assert.equal(multiBandTB.length, 1)
  const expectedTop = (n1TB.y - n1TB.h / 2) + 0.5 * n1TB.h
  const expectedBot = (n3TB.y - n3TB.h / 2) + 0.4 * n3TB.h
  assert.ok(Math.abs(multiBandTB[0].y - expectedTop) < 0.05, 'TB start boundary must match exact startFrac')
  assert.ok(Math.abs((multiBandTB[0].y + multiBandTB[0].h) - expectedBot) < 0.05, 'TB end boundary must match exact endFrac')

  // B. Pixel-budget dynamic rail window: same pixel budget shows SIGNIFICANTLY MORE nodes at gap=0px than gap=3px!
  const longPlacements = []
  let prev = null
  for (let i = 1; i <= 120; i++) {
    const id = `step_${i}`
    const kind = i % 3 === 1 ? 'user' : (i % 3 === 2 ? 'tool-pair' : 'assistant')
    longPlacements.push({
      id,
      parentId: prev,
      childIds: i < 120 ? [`step_${i + 1}`] : [],
      turn: Math.ceil(i / 3),
      kind,
      effectiveTokens: 150 + (i % 7) * 80,
      totalTokens: 150 + (i % 7) * 80,
      isCursor: i === 120,
      onActiveBranch: true,
      createdAt: i,
    })
    prev = id
  }
  const longTrees = { 's-sp': { sessionId: 's-sp', activeCursorPlacementId: 'step_120', placements: longPlacements } }
  const layGap3 = helpers.computeTidyTreeLayout(fracGraph, longTrees, {}, {
    activeSessionId: 's-sp',
    direction: 'lr',
    itemGap: 3,
    railWindowPx: 380,
    disableRunStack: true,
  })
  const layGap1 = helpers.computeTidyTreeLayout(fracGraph, longTrees, {}, {
    activeSessionId: 's-sp',
    direction: 'lr',
    itemGap: 1,
    railWindowPx: 380,
    disableRunStack: true,
  })
  const layGap0 = helpers.computeTidyTreeLayout(fracGraph, longTrees, {}, {
    activeSessionId: 's-sp',
    direction: 'lr',
    itemGap: 0,
    railWindowPx: 380,
    disableRunStack: true,
  })
  const vis3 = layGap3.nodes.filter((n) => n.kind === 'context').length
  const vis1 = layGap1.nodes.filter((n) => n.kind === 'context').length
  const vis0 = layGap0.nodes.filter((n) => n.kind === 'context').length
  assert.ok(vis0 > vis1 && vis1 > vis3, `Same 380px budget MUST pack strictly more steps as gap shrinks: gap0(${vis0}) > gap1(${vis1}) > gap3(${vis3})`)
  assert.ok(vis0 >= vis3 * 1.8, `Expected gap=0px (${vis0}) to show at least 1.8x more steps than gap=3px (${vis3})`)
  assert.ok(helpers.computeRailWindowPixelBudget(1100) > helpers.computeRailWindowPixelBudget(460), 'pixel budget scales dynamically with canvas width')

  // C. Bold TokenHeight orthogonal dynamic range (200 tok vs 30,000 tok legible at 100% zoom, zero overlap)
  for (const scale of ['log', 'sqrt', 'linear']) {
    const hSmall = helpers.computeProportionalTokenSize(200, { scale, maxTokens: 30000, minPx: 4 })
    const hHuge = helpers.computeProportionalTokenSize(30000, { scale, maxTokens: 30000, minPx: 4 })
    assert.ok(hHuge >= 100, `${scale}: 30k tok bar must be tall enough to stand out at 100% zoom (got ${hHuge}px)`)
    assert.ok(hHuge / hSmall >= 4.5, `${scale}: 30k vs 200 tok ratio must be >= 4.5x (got ${hHuge}/${hSmall}=${(hHuge / hSmall).toFixed(2)}x)`)
  }
  const boldLayoutLR = helpers.computeTidyTreeLayout(fracGraph, fracTrees, {}, {
    activeSessionId: 's-sp',
    direction: 'lr',
    itemGap: 0,
    tokenHeight: { enabled: true, scale: 'sqrt' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(boldLayoutLR.nodes, 0).length, 0, 'bold TokenHeight LR must have strict zero overlap')
  const boldLayoutTB = helpers.computeTidyTreeLayout(fracGraph, fracTrees, {}, {
    activeSessionId: 's-sp',
    direction: 'tb',
    itemGap: 0,
    tokenHeight: { enabled: true, scale: 'sqrt' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(boldLayoutTB.nodes, 0).length, 0, 'bold TokenHeight TB must have strict zero overlap')

  // D. ACP turn-number drift + multi-step steering + auto-group/callId alignment & jump accuracy
  const acpTrees = {
    's-sp': {
      sessionId: 's-sp',
      activeCursorPlacementId: 'log_t36_assistant_s1',
      placements: [
        {
          id: 'log_t36_user',
          placementId: 'log_t36_user',
          nodeId: 'msg-u-36a',
          messageId: 'msg-u-36a',
          parentId: null,
          childIds: ['log_t36_tools'],
          turn: 36,
          step: 1,
          kind: 'user',
          title: 'Turn 36 · 白了打不开，而且控制台很多报错',
          summary: '白了打不开，而且控制台很多报错，猫猫可以用leaf子代理去调查',
          effectiveTokens: 33,
          totalTokens: 33,
          onActiveBranch: true,
          createdAt: 1,
        },
        {
          id: 'log_t36_tools',
          placementId: 'log_t36_tools',
          nodeId: 'n_log_t36_tools',
          parentId: 'log_t36_user',
          childIds: ['log_t36_assistant'],
          turn: 36,
          step: 1,
          kind: 'container',
          containerKind: 'auto-group',
          semanticKind: 'auto-group',
          isGroup: true,
          isAutoGroup: true,
          autoGroup: { kind: 'turn-process', turn: 36, toolCount: 2 },
          memberCount: 2,
          containerChildren: [
            { key: 'p:log_t36_tools/tool_0', nodeId: 'call-read-1', callId: 'call-read-1', slotId: 'tool_0', position: 0, kind: 'tool-pair', title: 'read_file', summary: 'read client.js', effectiveTokens: 400, totalTokens: 400 },
            { key: 'p:log_t36_tools/tool_1', nodeId: 'call-bash-2', callId: 'call-bash-2', slotId: 'tool_1', position: 1, kind: 'tool-pair', title: 'run_command', summary: 'npm test', effectiveTokens: 500, totalTokens: 500 },
          ],
          title: 'Turn 36 过程组 · 2 次工具',
          summary: '工具调用：read_file, run_command',
          effectiveTokens: 900,
          totalTokens: 900,
          onActiveBranch: true,
          createdAt: 2,
        },
        {
          id: 'log_t36_assistant',
          placementId: 'log_t36_assistant',
          nodeId: 'msg-a-36a',
          messageId: 'msg-a-36a',
          parentId: 'log_t36_tools',
          childIds: ['log_t36_user_s1'],
          turn: 36,
          step: 1,
          kind: 'assistant',
          title: 'Turn 36 回复 · Helium 同事已经把白屏和控制台报错查透',
          summary: 'Helium 同事已经把白屏和控制台刷屏报错全部查透并实测验完啦',
          effectiveTokens: 335,
          totalTokens: 335,
          onActiveBranch: true,
          createdAt: 3,
        },
        {
          id: 'log_t36_user_s1',
          placementId: 'log_t36_user_s1',
          nodeId: 'msg-u-36b',
          messageId: 'msg-u-36b',
          parentId: 'log_t36_assistant',
          childIds: ['log_t36_assistant_s1'],
          turn: 36,
          step: 2,
          kind: 'user',
          title: 'Turn 36 · 记得考虑派子代理的方式',
          summary: '记得考虑派子代理的方式，不要大包大揽把子代理该干什么都规定了',
          effectiveTokens: 42,
          totalTokens: 42,
          onActiveBranch: true,
          createdAt: 4,
        },
        {
          id: 'log_t36_assistant_s1',
          placementId: 'log_t36_assistant_s1',
          nodeId: 'msg-a-36b',
          messageId: 'msg-a-36b',
          parentId: 'log_t36_user_s1',
          childIds: [],
          turn: 36,
          step: 2,
          kind: 'assistant',
          title: 'Turn 36 回复 · 记住了！刚才确实是我太急着自己上手查',
          summary: '记住了！刚才确实是我太急着自己上手查、把细节都替子代理框死了',
          effectiveTokens: 835,
          totalTokens: 835,
          isCursor: true,
          onActiveBranch: true,
          createdAt: 5,
        },
      ],
    },
  }
  const acpLayoutCollapsed = helpers.computeTidyTreeLayout(fracGraph, acpTrees, {}, { activeSessionId: 's-sp', direction: 'lr', itemGap: 0 })
  // Even when DOM reports drifted turn=35 instead of 36, text fingerprint & callId resolve to the EXACT node!
  const matchedUserA = helpers.resolveViewportMatchedNodeId(
    { turn: 35, kind: 'user', textSnippet: '白了打不开，而且控制台很多报错，猫猫可以用leaf子代理' },
    acpLayoutCollapsed.nodes,
    's-sp',
  )
  assert.equal(matchedUserA, 'ctx::s-sp::log_t36_user', 'drifted turn=35 user A must match log_t36_user via text fingerprint')

  const matchedUserB = helpers.resolveViewportMatchedNodeId(
    { turn: 35, kind: 'user', textSnippet: '记得考虑派子代理的方式，不要大包大揽' },
    acpLayoutCollapsed.nodes,
    's-sp',
  )
  assert.equal(matchedUserB, 'ctx::s-sp::log_t36_user_s1', 'second steering user in same turn must match log_t36_user_s1, NOT log_t36_user')

  const matchedCollapsedTool = helpers.resolveViewportMatchedNodeId(
    { turn: 35, kind: 'tool-pair', callId: 'call-bash-2', textSnippet: 'npm test' },
    acpLayoutCollapsed.nodes,
    's-sp',
  )
  assert.equal(matchedCollapsedTool, 'ctx::s-sp::log_t36_tools', 'visible callId inside collapsed group must match parent auto-group, NOT user node')

  const matchedAutoGroupByKind = helpers.resolveViewportMatchedNodeId(
    { turn: 36, kind: 'auto-group', textSnippet: '已完成，用时 5 分 37 秒' },
    acpLayoutCollapsed.nodes,
    's-sp',
  )
  assert.equal(matchedAutoGroupByKind, 'ctx::s-sp::log_t36_tools', 'kind=auto-group must map to container auto-group placement, NOT fall back to turnMatches[0]')

  // When auto-group IS expanded, callId matches the exact child node
  const acpLayoutExpanded = helpers.computeTidyTreeLayout(
    fracGraph,
    acpTrees,
    { 'ctx::s-sp::log_t36_tools': true },
    { activeSessionId: 's-sp', direction: 'lr', itemGap: 0 },
  )
  const matchedExpandedTool = helpers.resolveViewportMatchedNodeId(
    { turn: 35, kind: 'tool-pair', callId: 'call-bash-2', textSnippet: 'npm test' },
    acpLayoutExpanded.nodes,
    's-sp',
  )
  assert.equal(matchedExpandedTool, 'cchild::s-sp::p:log_t36_tools/tool_1', 'expanded auto-group callId must match exact child node')

  // DOM jump accuracy under turn drift + multi-step steering (zero-dependency DOM harness)
  const makeEl = (id, attrs, text, parent = null) => {
    const el = {
      id,
      nodeType: 1,
      tagName: 'DIV',
      className: '',
      attrs: { ...attrs },
      textContent: text,
      innerText: text,
      parentElement: parent,
      children: [],
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? String(this.attrs[k]) : null },
      getBoundingClientRect() { return { top: 0, bottom: 40, left: 0, right: 400, width: 400, height: 40 } },
      closest(sel) {
        let cur = this
        while (cur) {
          if (matchesSel(cur, sel)) return cur
          cur = cur.parentElement
        }
        return null
      },
      querySelector(sel) { return queryAllIn(this, sel)[0] || null },
      querySelectorAll(sel) { return queryAllIn(this, sel) },
    }
    if (parent) parent.children.push(el)
    return el
  }
  const matchesSimple = (el, part) => {
    const p = part.trim()
    if (!p) return false
    if (p.includes(':not([data-turn-process-hidden])')) {
      if (el.hasAttribute('data-turn-process-hidden')) return false
      return matchesSimple(el, p.replace(':not([data-turn-process-hidden])', ''))
    }
    const tagMatch = p.match(/^([a-z]+)/i)
    if (tagMatch && el.tagName.toLowerCase() !== tagMatch[1].toLowerCase()) return false
    const attrRe = /\[([^=\]]+)(?:="([^"]*)")?\]/g
    let m
    let hadAttr = false
    while ((m = attrRe.exec(p)) !== null) {
      hadAttr = true
      const [, k, v] = m
      if (!el.hasAttribute(k)) return false
      if (v !== undefined && el.getAttribute(k) !== v) return false
    }
    return hadAttr || Boolean(tagMatch)
  }
  const matchesSel = (el, sel) => sel.split(',').some((s) => matchesSimple(el, s))
  const queryAllIn = (root, sel) => {
    const out = []
    const walk = (node) => {
      for (const ch of node.children || []) {
        if (matchesSel(ch, sel)) out.push(ch)
        walk(ch)
      }
    }
    walk(root)
    return out
  }
  const body = makeEl('body', {}, '')
  makeEl('u35a', { 'data-chat-turn': '35', 'data-chat-flow-kind': 'user' }, '白了打不开，而且控制台很多报错，猫猫可以用leaf子代理去调查', body)
  const tp35 = makeEl('tp35', { 'data-chat-turn': '35', 'data-chat-flow-kind': 'turn-process' }, '已完成', body)
  const tpBtn = makeEl('tpBtn', { 'data-turn-process': '35', 'aria-expanded': 'true' }, '已完成', tp35)
  tpBtn.tagName = 'BUTTON'
  const g35 = makeEl('g35', { 'data-chat-turn': '35', 'data-chat-group-key': 'g35' }, 'npm test', body)
  makeEl('call2', { 'data-chat-call-id': 'call-bash-2' }, 'npm test', g35)
  makeEl('a35a', { 'data-chat-turn': '35', 'data-chat-group-part': 'response' }, 'Helium 同事已经把白屏和控制台刷屏报错全部查透并实测验完啦', body)
  makeEl('u35b', { 'data-chat-turn': '35', 'data-chat-flow-kind': 'steering' }, '记得考虑派子代理的方式，不要大包大揽把子代理该干什么都规定了', body)
  makeEl('a35b', { 'data-chat-turn': '35', 'data-chat-group-part': 'response' }, '记住了！刚才确实是我太急着自己上手查、把细节都替子代理框死了', body)

  const mockDoc = {
    querySelector: (sel) => queryAllIn(body, sel)[0] || null,
    querySelectorAll: (sel) => queryAllIn(body, sel),
  }
  const domHelpers = loadClientHelpers({ document: mockDoc })
  assert.equal(domHelpers.findChatDomTargetForPlacement(acpTrees['s-sp'].placements[0])?.id, 'u35a')
  assert.equal(domHelpers.findChatDomTargetForPlacement(acpTrees['s-sp'].placements[1])?.id, 'g35')
  assert.equal(domHelpers.findChatDomTargetForPlacement(acpTrees['s-sp'].placements[2])?.id, 'a35a')
  assert.equal(domHelpers.findChatDomTargetForPlacement(acpTrees['s-sp'].placements[3])?.id, 'u35b')
  assert.equal(domHelpers.findChatDomTargetForPlacement(acpTrees['s-sp'].placements[4])?.id, 'a35b')
})

test('12. Collapsible node click semantics: off-screen jumps header into view without toggling; on-screen toggles in-place without fly-away; tall/tail blocks never thrown off-screen', () => {
  // A. Pure smart-scroll math: tall block (1400px in 500px viewport) aligns header cleanly inside [viewTop, viewBottom]
  const helpers = loadClientHelpers()
  const nextTopTall = helpers.computeSmartScrollTop({
    scrollerScrollTop: 2000,
    scrollerScrollHeight: 6000,
    scrollerClientHeight: 500,
    elTop: -400, // element starts at docY = 1600, currently upstream of viewport [60..560]
    elHeight: 1400,
    viewTop: 60,
    viewBottom: 560,
    align: 'auto',
  })
  const resultingHeaderTop = 1600 - nextTopTall
  assert.ok(
    resultingHeaderTop >= 60 && resultingHeaderTop <= 130,
    `tall block jump must bring header cleanly into upper viewport [60..130], got headerTop=${resultingHeaderTop} (nextTop=${nextTopTall})`,
  )

  // Explicit align='start' for collapsible container jumps also brings header to upper reading band
  const nextTopContainer = helpers.computeSmartScrollTop({
    scrollerScrollTop: 500,
    scrollerScrollHeight: 4000,
    scrollerClientHeight: 600,
    elTop: 1200, // docY = 1700, off-screen below
    elHeight: 80,
    viewTop: 40,
    viewBottom: 640,
    align: 'start',
  })
  const containerHeaderTop = 1700 - nextTopContainer
  assert.ok(
    containerHeaderTop >= 40 && containerHeaderTop <= 100,
    `container jump (align=start) must land header cleanly near top [40..100], got ${containerHeaderTop}`,
  )

  // B. Mock scrollable chat DOM: verify flashAndScrollChatElement, isNodeInChatViewport, and captureToggleScrollAnchor
  let scrollTop = 1800
  let scrollHeight = 3600
  const clientHeight = 500
  const viewTop = 50
  const viewBottom = 550
  const scrollCalls = []
  let scrollIntoViewCount = 0

  const scroller = {
    get scrollTop() { return scrollTop },
    set scrollTop(v) { scrollTop = Math.max(0, Math.min(Math.max(0, scrollHeight - clientHeight), v)) },
    get scrollHeight() { return scrollHeight },
    get clientHeight() { return clientHeight },
    scrollTo({ top }) {
      scrollCalls.push(top)
      this.scrollTop = top
    },
    getBoundingClientRect: () => ({ top: viewTop, bottom: viewBottom, height: clientHeight, left: 0, width: 700 }),
    hasAttribute: (k) => k === 'data-conversation-scroll',
    getAttribute: (k) => (k === 'data-conversation-scroll' ? '1' : null),
    closest: () => null,
  }

  // Block 1: off-screen upstream (docY = 200, height = 1400 -> top = 200 - 1800 = -1600, bottom = -200)
  let b1DocY = 200
  let b1Height = 1400
  const elOffScreen = {
    parentElement: scroller,
    classList: { remove() {}, add() {} },
    offsetWidth: 600,
    hasAttribute: (k) => k === 'data-placement-id',
    getAttribute: (k) => (k === 'data-placement-id' ? 'p_off' : null),
    closest: () => null,
    getBoundingClientRect: () => ({
      top: viewTop + b1DocY - scrollTop,
      bottom: viewTop + b1DocY + b1Height - scrollTop,
      height: b1Height,
      left: 10,
      width: 600,
    }),
    scrollIntoView: () => { scrollIntoViewCount++ },
  }

  // Block 2: tail collapsible block, expanded and currently on-screen (docY = 2000, height = 1400 -> top = 250, bottom = 1650)
  let b2DocY = 2000
  let b2Height = 1400
  const elTail = {
    parentElement: scroller,
    classList: { remove() {}, add() {} },
    offsetWidth: 600,
    hasAttribute: (k) => k === 'data-placement-id',
    getAttribute: (k) => (k === 'data-placement-id' ? 'p_tail' : null),
    closest: () => null,
    getBoundingClientRect: () => ({
      top: viewTop + b2DocY - scrollTop,
      bottom: viewTop + b2DocY + b2Height - scrollTop,
      height: b2Height,
      left: 10,
      width: 600,
    }),
    scrollIntoView: () => { scrollIntoViewCount++ },
  }

  const mockDoc = {
    querySelectorAll: (sel) => (sel === '[data-conversation-scroll]' ? [scroller] : []),
    querySelector: (sel) => {
      if (sel.includes('p_off')) return elOffScreen
      if (sel.includes('p_tail')) return elTail
      return null
    },
  }
  const mockWin = {
    innerHeight: 600,
    getComputedStyle: () => ({ getPropertyValue: () => '0', display: 'block', visibility: 'visible', overflowY: 'auto' }),
    addEventListener() {},
    removeEventListener() {},
  }
  const domH = loadClientHelpers({ document: mockDoc, window: mockWin })

  const nodeOff = { id: 'ctx::s1::p_off', kind: 'context', sessionId: 's1', isOnBranchPath: true, placement: { id: 'p_off' } }
  const nodeTail = { id: 'ctx::s1::p_tail', kind: 'context', sessionId: 's1', isOnBranchPath: true, placement: { id: 'p_tail' } }
  const nodeOtherBranch = { id: 'ctx::s1::p_tail', kind: 'context', sessionId: 's1', isOnBranchPath: false, placement: { id: 'p_tail' } }
  const nodeOtherSess = { id: 'ctx::s2::p_tail', kind: 'context', sessionId: 's2', isOnBranchPath: true, placement: { id: 'p_tail' } }

  assert.equal(domH.isNodeInChatViewport(nodeOff, { activeSid: 's1' }), false, 'upstream block outside viewport must be detected as off-screen')
  assert.equal(domH.isNodeInChatViewport(nodeTail, { activeSid: 's1' }), true, 'visible tail block must be detected as on-screen')
  assert.equal(domH.isNodeInChatViewport(nodeOtherBranch, { activeSid: 's1' }), false, 'inactive-branch node must always be off-screen')
  assert.equal(domH.isNodeInChatViewport(nodeOtherSess, { activeSid: 's1' }), false, 'other-session node must always be off-screen')

  // Jumping to off-screen tall block aligns its header cleanly into viewport via scroller (NOT scrollIntoView center!)
  domH.flashAndScrollChatElement(elOffScreen, { align: 'start' })
  assert.equal(scrollIntoViewCount, 0, 'when scroller is available, smart jump scrolls scroller directly instead of scrollIntoView({block:center})')
  const offHeaderAfterJump = elOffScreen.getBoundingClientRect().top
  assert.ok(
    offHeaderAfterJump >= viewTop && offHeaderAfterJump <= viewTop + 60,
    `off-screen tall block header must land cleanly near viewTop, got ${offHeaderAfterJump}`,
  )
  assert.equal(domH.isNodeInChatViewport(nodeOff, { activeSid: 's1' }), true, 'after jump, block is now on-screen')

  // Restrained toggle scroll anchor: user is scrolled deep inside tall tail block (docY=2000, scrollTop=2600 -> header at -550, body visible)
  scrollTop = 2600
  assert.equal(domH.isNodeInChatViewport(nodeTail, { activeSid: 's1' }), true, 'scrolled inside tall expanded block counts as on-screen')
  const commitAnchor = domH.captureToggleScrollAnchor(() => elTail)
  // Simulate collapsing tall tail block: height shrinks 1400 -> 44, scrollHeight shrinks 3600 -> 2244, scrollTop clamps to 1744 -> header would still stay or fly off if jumped upstream!
  b2Height = 44
  scrollHeight = 2244
  scrollTop = 900 // simulate browser upstream jump leaving collapsed tail block off-screen below (top = 50 + 2000 - 900 = 1150)
  commitAnchor()
  const tailRectAfterCollapse = elTail.getBoundingClientRect()
  assert.ok(
    tailRectAfterCollapse.top >= viewTop - 2 && tailRectAfterCollapse.top <= viewBottom - 16,
    `after collapsing tall/tail block with upstream jump, anchor must restore header inside viewport [${viewTop}..${viewBottom}], got top=${tailRectAfterCollapse.top}`,
  )
})

test('13. Three-layer immutable architecture: zero cap nodes, nested gradient groupSpines, 100% exact expanded viewport bounds & rail drag math', () => {
  const helpers = loadClientHelpers()
  const graph = {
    workspace: '/tmp/ws-3layer',
    activeSessionId: 's-3l',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-3layer', kind: 'workspace' },
      { id: 's-3l', parentId: 'WORKSPACE_ROOT', title: 'ThreeLayer', kind: 'session', isMain: true, createdAt: 100 },
    ],
  }

  // A. Nested fold-groups (outer group containing 18 children, with an inner nested group at indices 5..8)
  const nestedInnerChildren = [
    { key: 'p:g_outer/c:g_inner/c:in0', slotId: 'in0', nodeId: 'n_in0', kind: 'tool-pair', title: 'Inner 0', effectiveTokens: 150, totalTokens: 150 },
    { key: 'p:g_outer/c:g_inner/c:in1', slotId: 'in1', nodeId: 'n_in1', kind: 'tool-pair', title: 'Inner 1', effectiveTokens: 200, totalTokens: 200 },
    { key: 'p:g_outer/c:g_inner/c:in2', slotId: 'in2', nodeId: 'n_in2', kind: 'tool-pair', title: 'Inner 2', effectiveTokens: 250, totalTokens: 250 },
  ]
  const outerChildren = []
  for (let i = 0; i < 18; i++) {
    if (i === 5) {
      outerChildren.push({
        key: 'p:g_outer/c:g_inner',
        slotId: 'g_inner',
        nodeId: 'n_g_inner',
        kind: 'container',
        containerKind: 'group',
        title: 'Nested Inner Group',
        memberCount: nestedInnerChildren.length,
        effectiveTokens: 600,
        totalTokens: 600,
        children: nestedInnerChildren,
      })
    } else {
      outerChildren.push({
        key: `p:g_outer/c:ch_${i}`,
        slotId: `ch_${i}`,
        nodeId: `n_ch_${i}`,
        kind: 'tool-pair',
        title: `Step ${i}`,
        effectiveTokens: 120 + i * 20,
        totalTokens: 120 + i * 20,
      })
    }
  }

  const trees = {
    's-3l': {
      activeCursorPlacementId: 'p_end',
      placements: [
        { id: 'p_start', parentId: null, childIds: ['g_outer'], turn: 1, kind: 'user', effectiveTokens: 100, totalTokens: 100, onActiveBranch: true, createdAt: 1 },
        {
          id: 'g_outer',
          parentId: 'p_start',
          childIds: ['p_end'],
          turn: 1,
          kind: 'container',
          containerKind: 'group',
          isGroup: true,
          title: 'Outer Fold Group',
          memberCount: outerChildren.length,
          effectiveTokens: 4500,
          totalTokens: 4500,
          containerChildren: outerChildren,
          onActiveBranch: true,
          createdAt: 2,
        },
        { id: 'p_end', parentId: 'g_outer', childIds: [], turn: 1, kind: 'assistant', effectiveTokens: 500, totalTokens: 500, isCursor: true, onActiveBranch: true, createdAt: 3 },
      ],
    },
  }

  // 1. Collapsed state: single golden block participating in TokenHeight
  const collapsedLayout = helpers.computeTidyTreeLayout(graph, trees, {}, {
    activeSessionId: 's-3l',
    direction: 'lr',
    itemGap: 1,
    disableRailWindow: true,
    tokenHeight: { enabled: true, scale: 'sqrt' },
  })
  const collapsedGoldBlock = collapsedLayout.byId.get('ctx::s-3l::g_outer')
  assert.ok(collapsedGoldBlock && collapsedGoldBlock.isGoldBlock, 'collapsed fold-group must compile as a single golden block atom')
  assert.ok(collapsedGoldBlock.h > collapsedLayout.byId.get('ctx::s-3l::p_start').h, 'collapsed golden block must participate proportionally in TokenHeight')
  assert.equal(collapsedLayout.groupSpines.length, 0, 'collapsed fold-group must not emit groupSpines')

  // 2. Expanded outer + inner nested groups: ZERO cap nodes, 2 nested groupSpines with nestDepth 0 & 1, outer->inner order
  const expandedMap = {
    'ctx::s-3l::g_outer': true,
    'cchild::s-3l::p:g_outer/c:g_inner': true,
  }
  const expandedLayout = helpers.computeTidyTreeLayout(graph, trees, expandedMap, {
    activeSessionId: 's-3l',
    direction: 'lr',
    itemGap: 1,
    disableRailWindow: true,
    tokenHeight: { enabled: true, scale: 'sqrt' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(expandedLayout.nodes, 0).length, 0, 'expanded nested groups must have strict zero overlap')
  assert.equal(expandedLayout.byId.get('ctx::s-3l::g_outer'), undefined, 'expanded outer fold-group MUST NOT emit a fake cap node')
  assert.equal(expandedLayout.byId.get('cchild::s-3l::p:g_outer/c:g_inner'), undefined, 'expanded inner fold-group MUST NOT emit a fake cap node')
  assert.ok(expandedLayout.semanticById.get('ctx::s-3l::g_outer'), 'outer group immutable semantic node preserved in semanticById')
  assert.ok(expandedLayout.semanticById.get('cchild::s-3l::p:g_outer/c:g_inner'), 'inner group immutable semantic node preserved in semanticById')

  assert.equal(expandedLayout.groupSpines.length, 2, 'must emit 2 centerline gradient groupSpines for outer + inner groups')
  assert.equal(expandedLayout.groupSpines[0].nodeId, 'ctx::s-3l::g_outer')
  assert.equal(expandedLayout.groupSpines[0].nestDepth, 0, 'outer spine must have nestDepth=0')
  assert.equal(expandedLayout.groupSpines[1].nodeId, 'cchild::s-3l::p:g_outer/c:g_inner')
  assert.equal(expandedLayout.groupSpines[1].nestDepth, 1, 'inner spine must have nestDepth=1 and come after outer for hit-test priority')
  assert.ok(
    expandedLayout.groupSpines[1].x1 >= expandedLayout.groupSpines[0].x1 &&
      expandedLayout.groupSpines[1].x2 <= expandedLayout.groupSpines[0].x2,
    'inner spine span must lie strictly inside outer spine span',
  )
  // Gradient colors stay uniformly luminous across ALL nestDepths (never darkens so unlimited stacking works!)
  const stops0 = helpers.getGoldSpineGradientStops(0, false)
  const stops1 = helpers.getGoldSpineGradientStops(1, false)
  const stops5 = helpers.getGoldSpineGradientStops(5, false)
  assert.notEqual(stops0.start, stops0.end, 'single spine must have head-to-tail golden gradient')
  assert.deepEqual(stops1, stops0, 'nested inner spine must keep identical luminous gold gradient (no darkening)')
  assert.deepEqual(stops5, stops0, 'deeply nested spine must keep identical luminous gold gradient (unlimited stacking)')
  assert.equal(expandedLayout.groupSpines[0].stackSide, 'baseline', 'outer spine must lie on the baseline')
  assert.equal(expandedLayout.groupSpines[1].stackSide, 'baseline', 'inner spine must lie on the same baseline')
  assert.equal(
    expandedLayout.groupSpines[0].y1,
    expandedLayout.groupSpines[0].railY,
    'LR outer gold spine must sit directly on railY baseline (not moved above bars)',
  )
  assert.equal(
    expandedLayout.groupSpines[1].y1,
    expandedLayout.groupSpines[0].railY,
    'LR nested inner gold spine must overlay directly on the SAME railY baseline',
  )

  // Monotonic prefixSums on ProjectionPlan
  assert.ok(expandedLayout.projectionPlans.length >= 1, 'ProjectionPlan must be emitted')
  const plan = expandedLayout.projectionPlans[0]
  for (let i = 1; i < plan.prefixSums.fullStart.length; i++) {
    assert.ok(plan.prefixSums.fullStart[i] > plan.prefixSums.fullStart[i - 1], 'prefixSums.fullStart must be strictly monotonic')
    assert.ok(plan.prefixSums.fullEnd[i] > plan.prefixSums.fullEnd[i - 1], 'prefixSums.fullEnd must be strictly monotonic')
  }

  // B. 100% Exact Expanded Viewport Bounds:
  // When ONLY the last 3 children (ch_15, ch_16, ch_17) of the 18-child expanded group are visible
  // — EVEN IF the outer container DOM element ALSO intersects the viewport —
  // the viewport highlight band MUST ONLY cover [ch_15@0.4 .. ch_17@0.75] and NEVER swallow unseen ch_0..ch_14!
  const fakeParentEl = { id: 'dom_g_outer', parentElement: null }
  const fakeCh15El = { id: 'dom_ch_15', parentElement: fakeParentEl }
  const fakeCh16El = { id: 'dom_ch_16', parentElement: fakeParentEl }
  const fakeCh17El = { id: 'dom_ch_17', parentElement: fakeParentEl }
  const pruned = helpers.pruneSupersededViewportElements([
    { el: fakeParentEl, desc: { occurrenceKey: 'p:g_outer', placementId: 'g_outer', startFrac: 0.82, endFrac: 1.0 } },
    { el: fakeCh15El, desc: { occurrenceKey: 'p:g_outer/c:ch_15', placementId: 'g_outer', startFrac: 0.4, endFrac: 1.0 } },
    { el: fakeCh16El, desc: { occurrenceKey: 'p:g_outer/c:ch_16', placementId: 'g_outer', startFrac: 0.0, endFrac: 1.0 } },
    { el: fakeCh17El, desc: { occurrenceKey: 'p:g_outer/c:ch_17', placementId: 'g_outer', startFrac: 0.0, endFrac: 0.75 } },
  ])
  assert.equal(pruned.length, 3, 'pruneSupersededViewportElements must drop outer expanded parent DOM when visible descendants exist')
  assert.equal(pruned.some((r) => r.el === fakeParentEl), false, 'outer parent DOM must be excluded')

  // Even if caller passes parent container alongside the 3 visible tail children directly to resolveViewportVisibleNodeFractions:
  const tailVisibleItems = [
    { occurrenceKey: 'p:g_outer', placementId: 'g_outer', startFrac: 0.82, endFrac: 1.0 },
    { occurrenceKey: 'p:g_outer/c:ch_15', placementId: 'g_outer', startFrac: 0.4, endFrac: 1.0 },
    { occurrenceKey: 'p:g_outer/c:ch_16', placementId: 'g_outer', startFrac: 0.0, endFrac: 1.0 },
    { occurrenceKey: 'p:g_outer/c:ch_17', placementId: 'g_outer', startFrac: 0.0, endFrac: 0.75 },
  ]
  const fracMap = helpers.resolveViewportVisibleNodeFractions(tailVisibleItems, expandedLayout.nodes, 's-3l', expandedLayout)
  assert.equal(fracMap.size, 3, 'ONLY the 3 visible tail children must enter fracMap (never the 15 unseen prefix children!)')
  const tailBands = helpers.computeViewportHighlightBands(fracMap, expandedLayout.nodes, 'lr')
  assert.equal(tailBands.length, 1, 'tail 3 visible children must produce 1 exact precision band')
  assert.equal(tailBands[0].count, 3, 'band must cover strictly the 3 visible tail children, NOT all 18!')
  const n15 = expandedLayout.byId.get('cchild::s-3l::p:g_outer/c:ch_15')
  const n17 = expandedLayout.byId.get('cchild::s-3l::p:g_outer/c:ch_17')
  const n0 = expandedLayout.byId.get('cchild::s-3l::p:g_outer/c:ch_0')
  const expectedBandX = (n15.x - n15.w / 2) + 0.4 * n15.w
  const expectedBandEnd = (n17.x - n17.w / 2) + 0.75 * n17.w
  assert.ok(Math.abs(tailBands[0].x - expectedBandX) < 0.05, `band start must equal ch_15@0.4 (${expectedBandX}), got ${tailBands[0].x}`)
  assert.ok(Math.abs((tailBands[0].x + tailBands[0].w) - expectedBandEnd) < 0.05, `band end must equal ch_17@0.75 (${expectedBandEnd}), got ${tailBands[0].x + tailBands[0].w}`)
  assert.ok(tailBands[0].x > n0.x + n0.w / 2 + 20, 'band must NEVER mistakenly include unseen ch_0..ch_14!')

  // C. Touchscreen rail drag offset math: drag left (deltaPx < 0) increases offset; drag right (deltaPx > 0) decreases offset
  const offLeft = helpers.computeRailDragOffset({ startOffset: 10, maxOffset: 40, deltaPx: -80, visiblePx: 320, windowSize: 20, zoom: 1 })
  const offRight = helpers.computeRailDragOffset({ startOffset: 10, maxOffset: 40, deltaPx: 80, visiblePx: 320, windowSize: 20, zoom: 1 })
  assert.ok(offLeft > 10 && offLeft <= 40, `dragging rail left must increase windowOffset (got ${offLeft})`)
  assert.ok(offRight < 10 && offRight >= 0, `dragging rail right must decrease windowOffset (got ${offRight})`)
})

test('14. Turn-43 polish: zero +N context-run, zero vp-anchor blue dot, exact integer 0px/1px/3px edge honesty & role flow-width hierarchy', () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'client.js'), 'utf8')

  // 1. No redundant blue vp-anchor circle dot & no CSS translate(-50%,-50%) subpixel seam on .nt-node-wrap
  assert.equal(clientSrc.includes("key: 'vp-anchor'"), false, 'redundant blue vp-anchor dot must be completely removed')
  assert.equal(clientSrc.includes('--nt-vp-anchor-dot'), false, 'unused --nt-vp-anchor-dot CSS token should be cleaned up')
  const wrapCssMatch = clientSrc.match(/\.nt-node-wrap\s*\{[^}]*\}/)
  assert.ok(wrapCssMatch, '.nt-node-wrap CSS rule must exist')
  assert.equal(wrapCssMatch[0].includes('translate(-50%'), false, '.nt-node-wrap must use exact top-left coords instead of translate(-50%,-50%)')

  // 2. Build a mixed session with 6 consecutive assistant/tool fragments + user + assistant + fold group + auto-group + compression + ordinary/tool
  const placements = [
    { id: 'u1', kind: 'user', effectiveTokens: 120, createdAt: 1, title: 'User 1' },
    { id: 'a1', parentId: 'u1', kind: 'assistant', effectiveTokens: 18000, createdAt: 2, title: 'Heavy Assistant' },
    { id: 'g1', parentId: 'a1', kind: 'container', isGroup: true, containerKind: 'group', effectiveTokens: 9000, createdAt: 3, title: 'Fold Group', containerChildren: [
      { key: 'g1/u', slotId: 'su', kind: 'user', effectiveTokens: 300, title: 'Nested User' },
      { key: 'g1/a', slotId: 'sa', kind: 'assistant', effectiveTokens: 1200, title: 'Nested Asst' },
      { key: 'g1/t', slotId: 'st', kind: 'tool-pair', effectiveTokens: 600, title: 'Nested Tool' },
    ] },
    { id: 'ag1', parentId: 'g1', kind: 'container', isGroup: true, isAutoGroup: true, containerKind: 'auto-group', effectiveTokens: 4500, createdAt: 4, title: 'Auto Group', containerChildren: [
      { key: 'ag1/t1', slotId: 'st1', kind: 'tool-pair', effectiveTokens: 4500, title: 'Tool 1' },
    ] },
    { id: 'c1', parentId: 'ag1', kind: 'container', isCompressionGroup: true, containerKind: 'compression', frozenCount: 5, effectiveTokens: 1200, createdAt: 5, title: 'Compression Σ', containerChildren: [
      { key: 'c1/f1', slotId: 'sf1', kind: 'assistant', frozen: true, slotRole: 'frozen', totalTokens: 3000, title: 'Frozen 1' },
    ] },
    { id: 's1', parentId: 'c1', kind: 'system', effectiveTokens: 500, createdAt: 6, title: 'System fragment' },
    { id: 't1', parentId: 's1', kind: 'tool-pair', effectiveTokens: 200, createdAt: 7, title: 'Run tool 1' },
    { id: 't2', parentId: 't1', kind: 'tool-pair', effectiveTokens: 200, createdAt: 8, title: 'Run tool 2' },
    { id: 't3', parentId: 't2', kind: 'tool-pair', effectiveTokens: 200, createdAt: 9, title: 'Run tool 3' },
    { id: 't4', parentId: 't3', kind: 'tool-pair', effectiveTokens: 200, createdAt: 10, title: 'Run tool 4' },
    { id: 't5', parentId: 't4', kind: 'tool-pair', effectiveTokens: 200, createdAt: 11, title: 'Run tool 5' },
    { id: 't6', parentId: 't5', kind: 'tool-pair', effectiveTokens: 200, createdAt: 12, title: 'Run tool 6', isCursor: true },
  ]
  const graph = {
    workspace: '/tmp/t43',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 't43' },
      { id: 'sess', kind: 'session', isMain: true, parentId: 'WORKSPACE_ROOT', hasContextTree: true, title: 'Main', createdAt: 1 },
    ],
  }
  const trees = { sess: { placements, activeCursorPlacementId: 't6' } }

  // Verify across both directions (LR/TB), both TokenHeight states (off/on), and all gaps (0/1/3)
  for (const direction of ['lr', 'tb']) {
    for (const thEnabled of [false, true]) {
      for (const itemGap of [0, 1, 3]) {
        const res = helpers.computeTidyTreeLayout(graph, trees, {}, {
          activeSessionId: 'sess',
          direction,
          tokenHeight: { enabled: thEnabled, scale: 'sqrt' },
          itemGap,
          disableRailWindow: true,
        })
        assert.equal(helpers.checkLayoutNoOverlap(res.nodes, 0).length, 0, `${direction} th=${thEnabled} gap=${itemGap} zero overlap`)
        // (a) Zero +N context-run aggregation: all 6 consecutive tool nodes tile directly
        assert.equal(res.nodes.some((n) => n.kind === 'context-run'), false, `${direction} th=${thEnabled} gap=${itemGap} must emit 0 context-run nodes`)
        for (const tid of ['t1', 't2', 't3', 't4', 't5', 't6']) {
          assert.ok(res.byId.get(`ctx::sess::${tid}`), `${tid} must be tiled directly on rail`)
        }

        // (b) Strict integer flow-axis spans & exact integer start/end coordinates + exact gap honesty (0px == 0, 1px == 1, 3px == 3)
        const ctx = res.nodes.filter((n) => n.kind === 'context')
        assert.equal(ctx.length, placements.length)
        for (let i = 0; i < ctx.length; i++) {
          const n = ctx[i]
          const span = direction === 'tb' ? n.h : n.w
          const startEdge = direction === 'tb' ? (n.y - n.h / 2) : (n.x - n.w / 2)
          const endEdge = direction === 'tb' ? (n.y + n.h / 2) : (n.x + n.w / 2)
          assert.ok(Number.isInteger(span), `${direction} th=${thEnabled} gap=${itemGap} ${n.placementId} flow span must be exact integer, got ${span}`)
          assert.ok(Number.isInteger(startEdge), `${direction} th=${thEnabled} gap=${itemGap} ${n.placementId} startEdge must be exact integer, got ${startEdge}`)
          assert.ok(Number.isInteger(endEdge), `${direction} th=${thEnabled} gap=${itemGap} ${n.placementId} endEdge must be exact integer, got ${endEdge}`)
          if (i > 0) {
            const prev = ctx[i - 1]
            const prevEnd = direction === 'tb' ? (prev.y + prev.h / 2) : (prev.x + prev.w / 2)
            assert.equal(startEdge - prevEnd, itemGap, `${direction} th=${thEnabled} gap=${itemGap} exact gap between ${prev.placementId} and ${n.placementId}`)
          }
        }

        // (c) Strict role flow-axis distance hierarchy: User > Assistant > Fold/Auto/Compression Groups >= System/Tool fragments
        const flowOf = (pid) => {
          const n = res.byId.get(`ctx::sess::${pid}`)
          return direction === 'tb' ? n.h : n.w
        }
        const fUser = flowOf('u1')
        const fAsst = flowOf('a1')
        const fGroup = flowOf('g1')
        const fAuto = flowOf('ag1')
        const fComp = flowOf('c1')
        const fSys = flowOf('s1')
        const fTool = flowOf('t1')
        assert.ok(fUser > fAsst, `${direction} th=${thEnabled} gap=${itemGap}: User(${fUser}) > Assistant(${fAsst})`)
        assert.ok(fAsst > fGroup && fAsst > fAuto && fAsst > fComp, `${direction} th=${thEnabled} gap=${itemGap}: Assistant(${fAsst}) > Groups(${fGroup}/${fAuto}/${fComp})`)
        assert.ok(fGroup >= fSys && fGroup >= fTool, `${direction} th=${thEnabled} gap=${itemGap}: Group(${fGroup}) >= System(${fSys})/Tool(${fTool})`)
      }
    }
  }

  // (d) Expanded fold-group children also respect the same role flow-axis hierarchy (User > Assistant > Tool)
  const expRes = helpers.computeTidyTreeLayout(graph, trees, { 'ctx::sess::g1': true }, {
    activeSessionId: 'sess',
    direction: 'lr',
    tokenHeight: { enabled: true, scale: 'sqrt' },
    itemGap: 0,
    disableRailWindow: true,
  })
  const cu = expRes.byId.get('cchild::sess::g1/u')
  const ca = expRes.byId.get('cchild::sess::g1/a')
  const ct = expRes.byId.get('cchild::sess::g1/t')
  assert.ok(cu && ca && ct, 'expanded fold-group children must be present')
  assert.ok(cu.w > ca.w && ca.w > ct.w, `expanded children flow hierarchy User(${cu.w}) > Assistant(${ca.w}) > Tool(${ct.w})`)
  assert.equal((ca.x - ca.w / 2) - (cu.x + cu.w / 2), 0, '0px gap between expanded group children must be exact 0')
  assert.equal((ct.x - ct.w / 2) - (ca.x + ca.w / 2), 0, '0px gap between expanded group children must be exact 0')

  // (e) Mineral warm-paper palette & clean borderless bars:
  // User = pine/sage mineral green (#3d8b6e / #4ade80), Assistant = slate blue (#3b6ea5 / #60a5fa),
  // Hover/focus = deep charcoal (#18181b light / #f8fafc dark), Other = warm stone gray, Fold = amber gold, Compression = soft lilac
  assert.equal(clientSrc.includes("key: 'user-cap'"), false, 'user-cap circle dot must be completely removed')
  assert.ok(clientSrc.includes('--nt-tick-hover: #18181b;'), 'light hover focus must be deep charcoal black')
  assert.ok(clientSrc.includes('--nt-viewport-hi: #18181b;'), 'light pointer-focus highlight must be deep charcoal black')
  const mUser = helpers.contextKindMeta('user', null, null, false)
  const mAsst = helpers.contextKindMeta('assistant', null, null, false)
  const mTool = helpers.contextKindMeta('tool-pair', null, null, false)
  const mSys = helpers.contextKindMeta('system', null, null, false)
  const mOrd = helpers.contextKindMeta('note', null, null, false)
  const mGrp = helpers.contextKindMeta('container', 'group', null, false)
  const mComp = helpers.contextKindMeta('container', 'compression', null, false)
  assert.equal(mUser.accent, '#3d8b6e', 'user light accent should be mineral pine/sage green')
  assert.equal(mUser.darkAccent, '#4ade80', 'user dark accent should be bright green')
  assert.ok(!mUser.hasCap, 'user meta should not request a cap dot')
  assert.equal(mAsst.accent, '#3b6ea5', 'assistant light accent should be warm slate blue')
  assert.equal(mAsst.darkAccent, '#60a5fa', 'assistant dark accent should be light blue')
  assert.equal(mTool.accent, '#b8b2a7', 'tool fragment should be warm mineral gray')
  assert.equal(mSys.accent, '#a6a095', 'system fragment should be warm mineral gray')
  assert.equal(mOrd.accent, '#b8b2a7', 'ordinary fragment should be warm mineral gray')
  assert.equal(mGrp.accent, '#d4a238', 'fold group accent should be warm amber gold')
  assert.equal(mComp.accent, '#9d84c4', 'compression accent should be restrained soft lilac')
})

test('15. Single unified SVG root-cause fix: uniform default height, baseline growth, borderless blocks & fixed-height viewport window', () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'client.js'), 'utf8')

  // 1. Source architecture check: unified single canvas <svg>, zero legacy per-node .nt-tick-hit / .nt-tick-svg DOM wrappers
  assert.ok(clientSrc.includes("className: 'nt-canvas-svg'"), 'must render a single unified .nt-canvas-svg')
  assert.equal(clientSrc.includes('nt-tick-hit'), false, 'legacy per-node .nt-tick-hit DOM wrappers must be eliminated')
  assert.equal(clientSrc.includes('nt-tick-svg'), false, 'legacy per-node .nt-tick-svg wrappers must be eliminated')

  // 2. Build diverse timeline (user, assistant, tool, system, fold-group, auto-group, compression, omitted)
  const graph = {
    workspace: '/ws/root-fix',
    root: { id: 'ws', title: 'root-fix', kind: 'workspace', childIds: ['s1'] },
    nodes: [{ id: 's1', title: 'S1', kind: 'session', isMain: true, parentId: 'ws', createdAt: 1000, hasContextTree: true }],
    edges: [{ source: 'ws', target: 's1', type: 'workspace' }],
  }
  const placements = [
    { id: 'p_u', parentId: null, kind: 'user', title: 'User', effectiveTokens: 150, totalTokens: 150, depth: 0 },
    { id: 'p_t', parentId: 'p_u', kind: 'tool-pair', title: 'Tool', effectiveTokens: 120, totalTokens: 120, depth: 1 },
    { id: 'p_a', parentId: 'p_t', kind: 'assistant', title: 'Huge Asst', effectiveTokens: 28000, totalTokens: 28000, depth: 2 },
    { id: 'p_s', parentId: 'p_a', kind: 'system', title: 'Sys', effectiveTokens: 200, totalTokens: 200, depth: 3 },
    {
      id: 'p_g',
      parentId: 'p_s',
      kind: 'container',
      isGroup: true,
      containerKind: 'group',
      title: 'Fold',
      effectiveTokens: 3200,
      totalTokens: 3200,
      memberCount: 2,
      containerChildren: [
        { key: 'p_g/c1', kind: 'user', title: 'CU', effectiveTokens: 200, totalTokens: 200 },
        { key: 'p_g/c2', kind: 'assistant', title: 'CA', effectiveTokens: 600, totalTokens: 600 },
      ],
      depth: 4,
    },
    {
      id: 'p_c',
      parentId: 'p_g',
      kind: 'container',
      isCompressionGroup: true,
      containerKind: 'compression',
      title: 'Comp',
      effectiveTokens: 800,
      totalTokens: 8000,
      frozenCount: 2,
      containerChildren: [
        { key: 'p_c/sum', kind: 'summary', slotRole: 'summary', title: 'Sum', effectiveTokens: 800, totalTokens: 800 },
        { key: 'p_c/f1', kind: 'user', slotRole: 'frozen', frozen: true, title: 'F1', effectiveTokens: 0, totalTokens: 4000 },
      ],
      depth: 5,
    },
    { id: 'p_o', parentId: 'p_c', kind: 'assistant', omitted: true, title: 'Omit', effectiveTokens: 0, totalTokens: 300, depth: 6 },
    { id: 'p_u2', parentId: 'p_o', kind: 'user', title: 'User2', effectiveTokens: 180, totalTokens: 180, depth: 7, isCursor: true },
  ]
  const trees = { s1: { activeCursorPlacementId: 'p_u2', placements } }

  // 3. Default mode (TokenHeight OFF): strictly identical cross-axis height across ALL types in both LR and TB!
  for (const direction of ['lr', 'tb']) {
    const res = helpers.computeTidyTreeLayout(graph, trees, {}, {
      activeSessionId: 's1',
      expandedSessions: { s1: true },
      direction,
      tokenHeight: { enabled: false, scale: 'sqrt' },
      itemGap: 0,
      disableRailWindow: true,
    })
    assert.equal(helpers.checkLayoutNoOverlap(res.nodes, 0).length, 0, `uniform ${direction} zero overlap`)
    const ctxNodes = res.nodes.filter((n) => n.kind === 'context')
    const crossSizes = new Set(ctxNodes.map((n) => (direction === 'tb' ? n.w : n.h)))
    assert.equal(crossSizes.size, 1, `${direction}: default mode ALL types must share strictly 1 uniform cross-axis height, got ${[...crossSizes]}`)
    assert.equal([...crossSizes][0], helpers.UNIFORM_BAR_HEIGHT, `${direction}: uniform cross-axis size must equal UNIFORM_BAR_HEIGHT`)

    // Verify exact shared boundary math at 0px gap on consecutive non-omitted bars
    const ordered = ctxNodes.slice().sort((a, b) => (direction === 'tb' ? a.y - b.y : a.x - b.x))
    for (let i = 1; i < ordered.length; i++) {
      const prev = ordered[i - 1]
      const cur = ordered[i]
      const prevEnd = direction === 'tb' ? prev.y + prev.h / 2 : prev.x + prev.w / 2
      const curStart = direction === 'tb' ? cur.y - cur.h / 2 : cur.x - cur.w / 2
      assert.equal(curStart, prevEnd, `${direction}: adjacent rects at gap=0 must share exact mathematical boundary`)
    }
  }

  // 4. TokenHeight ON: dual-layer baseline alignment around railY (LR) / railX (TB) as TRUE 0-line:
  //    - LR: dark clickable base in [railY, railY + 18], light value bar in [railY - valSpan, railY]
  //    - TB: dark clickable base in [railX - 18, railX], light value bar in [railX, railX + valSpan]
  //    AND viewport highlight window cross-axis height/width stays 100% CONSTANT when scrolling from tiny bar to huge bar!
  for (const direction of ['lr', 'tb']) {
    const thRes = helpers.computeTidyTreeLayout(graph, trees, {}, {
      activeSessionId: 's1',
      expandedSessions: { s1: true },
      direction,
      tokenHeight: { enabled: true, scale: 'sqrt' },
      itemGap: 1,
      disableRailWindow: true,
    })
    assert.equal(helpers.checkLayoutNoOverlap(thRes.nodes, 0).length, 0, `TokenHeight ${direction} zero overlap`)
    const nonOmitted = thRes.nodes.filter((n) => n.kind === 'context' && !n.isOmitted)
    for (const n of nonOmitted) {
      assert.equal(n.baseSpan, helpers.UNIFORM_BAR_HEIGHT, `${direction} TokenHeight: ${n.id} dark base must stay uniform 18px`)
      if (direction === 'lr') {
        assert.equal(n.y + n.h / 2, n.railY + n.baseSpan, `LR TokenHeight: ${n.id} dark base bottom must sit at railY + 18px`)
        assert.equal(n.y - n.h / 2, n.railY - n.valSpan, `LR TokenHeight: ${n.id} light value bar top must sit at railY - valSpan`)
      } else {
        assert.equal(n.x - n.w / 2, n.railX - n.baseSpan, `TB TokenHeight: ${n.id} dark base left must sit at railX - 18px`)
        assert.equal(n.x + n.w / 2, n.railX + n.valSpan, `TB TokenHeight: ${n.id} light value bar right must sit at railX + valSpan`)
      }
    }

    const tinyId = 'ctx::s1::p_t'
    const hugeId = 'ctx::s1::p_a'
    const tailId = 'ctx::s1::p_u2'
    const bandAtTiny = helpers.computeViewportHighlightBands(new Map([[tinyId, { startFrac: 0, endFrac: 1 }]]), thRes.nodes, direction)
    const bandAtHuge = helpers.computeViewportHighlightBands(new Map([[hugeId, { startFrac: 0, endFrac: 1 }]]), thRes.nodes, direction)
    const bandAtTail = helpers.computeViewportHighlightBands(new Map([[tailId, { startFrac: 0.2, endFrac: 0.8 }]]), thRes.nodes, direction)
    assert.equal(bandAtTiny.length, 1)
    assert.equal(bandAtHuge.length, 1)
    assert.equal(bandAtTail.length, 1)

    if (direction === 'lr') {
      assert.equal(bandAtTiny[0].y, bandAtHuge[0].y, 'LR viewport band top Y must stay constant across tiny vs huge bars')
      assert.equal(bandAtTiny[0].h, bandAtHuge[0].h, 'LR viewport band height must stay constant across tiny vs huge bars')
      assert.equal(bandAtTiny[0].h, bandAtTail[0].h, 'LR viewport band height must stay constant at tail bar')
      assert.ok(bandAtTiny[0].h >= thRes.byId.get(hugeId).h, 'LR viewport band height must cover full lane maximum height')
    } else {
      assert.equal(bandAtTiny[0].x, bandAtHuge[0].x, 'TB viewport band left X must stay constant across tiny vs huge bars')
      assert.equal(bandAtTiny[0].w, bandAtHuge[0].w, 'TB viewport band width must stay constant across tiny vs huge bars')
      assert.equal(bandAtTiny[0].w, bandAtTail[0].w, 'TB viewport band width must stay constant at tail bar')
      assert.ok(bandAtTiny[0].w >= thRes.byId.get(hugeId).w, 'TB viewport band width must cover full lane maximum width')
    }
  }
})

test('16. Pointer below baseline (LR) & Rate mode (duration width x avg rate height, fixed user width)', async () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(path.join(PROJECT_ROOT, 'client.js'), 'utf8')

  // 1. Focus arrow placement: LR points UP below baseline; TB points RIGHT left of baseline
  assert.ok(clientSrc.includes("'data-vp-ptr-dir': 'up'"), 'LR vp-ptr must point up')
  assert.ok(clientSrc.includes("'data-vp-ptr-side': 'below'"), 'LR vp-ptr must sit below baseline')
  assert.ok(clientSrc.includes("'data-vp-ptr-dir': 'right'"), 'TB vp-ptr must point right')
  assert.ok(clientSrc.includes("'data-vp-ptr-side': 'left'"), 'TB vp-ptr must sit left of baseline')

  // 2. 3-state mode cycle: uniform -> token -> rate -> uniform & backward compatibility
  const m0 = helpers.normalizeTokenHeightConfig({ enabled: false, scale: 'sqrt' })
  assert.deepEqual({ ...m0 }, { enabled: false, mode: 'uniform', scale: 'sqrt' })
  const m1 = helpers.cycleVizMode(m0)
  assert.deepEqual({ ...m1 }, { enabled: true, mode: 'token', scale: 'sqrt' })
  const m2 = helpers.cycleVizMode(m1)
  assert.deepEqual({ ...m2 }, { enabled: true, mode: 'rate', scale: 'sqrt' })
  const m3 = helpers.cycleVizMode(m2)
  assert.deepEqual({ ...m3 }, { enabled: false, mode: 'uniform', scale: 'sqrt' })
  assert.deepEqual(
    { ...helpers.normalizeTokenHeightConfig({ enabled: true, scale: 'linear' }) },
    { enabled: true, mode: 'token', scale: 'linear' },
    'legacy { enabled: true } must map cleanly to mode=token',
  )

  // 3. Timing derivation: real delta splitting, user fixed width, AFK gap guard, tool wait 0 tok/s, container aggregation, simultaneous 0ms fallback
  const t0 = 1797500000000
  const placements = [
    // Turn 1: user -> fast high-rate assistant (2s, 400 tok => 200 tok/s)
    { id: 'u1', parentId: null, kind: 'user', turn: 1, createdAt: t0, effectiveTokens: 120, totalTokens: 120, depth: 0 },
    { id: 'a_fast', parentId: 'u1', kind: 'assistant', turn: 1, createdAt: t0 + 2000, effectiveTokens: 400, totalTokens: 400, depth: 1 },
    // Huge 45-minute human AFK gap before Turn 2 — MUST NOT stretch user or next assistant!
    { id: 'u2', parentId: 'a_fast', kind: 'user', turn: 2, createdAt: t0 + 45 * 60 * 1000, effectiveTokens: 180, totalTokens: 180, depth: 2 },
    // Zero-token tool wait: 10s, 0 tokens => durationMs=10000, rate=0 tok/s
    { id: 'tool_wait', parentId: 'u2', kind: 'tool-pair', turn: 2, createdAt: t0 + 45 * 60 * 1000 + 10000, effectiveTokens: 0, totalTokens: 0, depth: 3 },
    // Slow low-rate assistant: 20s, 400 tok => 20 tok/s (same 400 tokens as a_fast, 10x slower!)
    { id: 'a_slow', parentId: 'tool_wait', kind: 'assistant', turn: 2, createdAt: t0 + 45 * 60 * 1000 + 30000, effectiveTokens: 400, totalTokens: 400, depth: 4 },
    // Simultaneous 0ms sibling (same timestamp as a_slow) => durationMs=null, rate=null (honest unknown)
    { id: 'a_same_ts', parentId: 'a_slow', kind: 'assistant', turn: 2, createdAt: t0 + 45 * 60 * 1000 + 30000, effectiveTokens: 150, totalTokens: 150, depth: 5 },
    // Fold group aggregating children durations (3s + 5s = 8s, 640 tok => 80 tok/s)
    {
      id: 'g_fold',
      parentId: 'a_same_ts',
      kind: 'container',
      isGroup: true,
      containerKind: 'group',
      turn: 3,
      createdAt: t0 + 46 * 60 * 1000 + 10000,
      effectiveTokens: 640,
      totalTokens: 640,
      memberCount: 2,
      containerChildren: [
        { key: 'g_fold/c1', kind: 'tool-pair', createdAt: t0 + 46 * 60 * 1000 + 3000, durationMs: 3000, effectiveTokens: 240, totalTokens: 240 },
        { key: 'g_fold/c2', kind: 'assistant', createdAt: t0 + 46 * 60 * 1000 + 8000, durationMs: 5000, effectiveTokens: 400, totalTokens: 400 },
      ],
      depth: 6,
      isCursor: true,
    },
  ]

  const timing = helpers.derivePlacementTimingMap(placements)
  assert.equal(timing.byPlacementId.get('u1').isFixedUser, true)
  assert.equal(timing.byPlacementId.get('u2').isFixedUser, true)
  assert.equal(timing.byPlacementId.get('u2').durationMs, null, '45-min AFK gap must never be attributed to user')
  assert.equal(timing.byPlacementId.get('a_fast').durationMs, 2000)
  assert.equal(timing.byPlacementId.get('a_fast').rateTokPerSec, 200)
  assert.equal(timing.byPlacementId.get('tool_wait').durationMs, 10000)
  assert.equal(timing.byPlacementId.get('tool_wait').rateTokPerSec, null, 'non-model tool step must NOT emit tok/s')
  assert.equal(timing.byPlacementId.get('tool_wait').isNonModelStep, true, 'tool step must be marked non-model')
  assert.equal(timing.byPlacementId.get('a_slow').durationMs, 20000)
  assert.equal(timing.byPlacementId.get('a_slow').rateTokPerSec, 20)
  assert.equal(timing.byPlacementId.get('a_same_ts').durationMs, null, '0ms simultaneous sibling must honestly report null duration')
  assert.equal(timing.byPlacementId.get('a_same_ts').rateTokPerSec, null)
  assert.equal(timing.byPlacementId.get('g_fold').durationMs, 8000, 'fold group must aggregate children durations')
  assert.equal(timing.byPlacementId.get('g_fold').rateTokPerSec, 50, 'fold group rate must count ONLY LLM-generated children (400 assistant tok / 8s = 50 tok/s, excluding 240 tool tok)')

  // 4. Rate mode layout geometry (LR & TB, gap=0/1/3):
  //    - User fixed width & steady height
  //    - Slow low-rate assistant wider & shorter than fast high-rate assistant
  //    - Zero-token tool wait wide & low (4px)
  //    - Exact integer flow widths & exact gap boundary math, zero overlap, fixed viewport height
  const graph = {
    workspace: '/ws/rate-mode',
    root: { id: 'ws', title: 'rate-mode', kind: 'workspace', childIds: ['s1'] },
    nodes: [{ id: 's1', title: 'S1', kind: 'session', isMain: true, parentId: 'ws', createdAt: t0, hasContextTree: true }],
    edges: [{ source: 'ws', target: 's1', type: 'workspace' }],
  }
  const trees = { s1: { activeCursorPlacementId: 'g_fold', placements } }

  for (const direction of ['lr', 'tb']) {
    for (const gap of [0, 1, 3]) {
      const rateRes = helpers.computeTidyTreeLayout(graph, trees, {}, {
        activeSessionId: 's1',
        expandedSessions: { s1: true },
        direction,
        tokenHeight: { enabled: true, mode: 'rate', scale: 'linear' },
        itemGap: gap,
        disableRailWindow: true,
      })
      assert.equal(helpers.checkLayoutNoOverlap(rateRes.nodes, 0).length, 0, `rate ${direction} gap=${gap} zero overlap`)

      const u1 = rateRes.byId.get('ctx::s1::u1')
      const u2 = rateRes.byId.get('ctx::s1::u2')
      const fast = rateRes.byId.get('ctx::s1::a_fast')
      const slow = rateRes.byId.get('ctx::s1::a_slow')
      const wait = rateRes.byId.get('ctx::s1::tool_wait')

      const flowOf = (n) => (direction === 'tb' ? n.h : n.w)
      const crossOf = (n) => (direction === 'tb' ? n.w : n.h)

      // User messages stay strictly fixed width across both turns regardless of 45m gap
      assert.equal(flowOf(u1), flowOf(u2), `rate ${direction} gap=${gap}: user messages must keep identical fixed width`)
      assert.equal(flowOf(u1), gap === 0 ? 7 : 8, `rate ${direction} gap=${gap}: user fixed width must be ${gap === 0 ? 7 : 8}px`)
      assert.equal(crossOf(u1), helpers.UNIFORM_BAR_HEIGHT, `rate ${direction}: user height must stay uniform`)

      // Slow (20s, 20 tok/s) is strictly WIDER and SHORTER than Fast (2s, 200 tok/s)
      assert.ok(flowOf(slow) > flowOf(fast), `rate ${direction}: slow 20s (${flowOf(slow)}) must be wider than fast 2s (${flowOf(fast)})`)
      assert.ok(crossOf(fast) > crossOf(slow), `rate ${direction}: fast 200tok/s (${crossOf(fast)}) must be taller than slow 20tok/s (${crossOf(slow)})`)

      // 10s tool wait: wide by duration, dark clickable base (18px) below/left of rail + 0px light bar above/right
      assert.ok(flowOf(wait) > flowOf(fast), `rate ${direction}: 10s tool wait (${flowOf(wait)}) must be wider than 2s fast reply (${flowOf(fast)})`)
      assert.equal(wait.baseSpan, helpers.UNIFORM_BAR_HEIGHT, `rate ${direction}: non-model tool wait keeps uniform 18px dark clickable base`)
      assert.equal(wait.valSpan, 0, `rate ${direction}: non-model tool wait must have 0px light rate bar above/right of rail`)
      assert.equal(crossOf(wait), helpers.UNIFORM_BAR_HEIGHT, `rate ${direction}: non-model tool wait total cross span = 18px base + 0px value`)
      assert.equal(u1.valSpan, 0, `rate ${direction}: user message must have 0px light rate bar`)

      // Every flow span is a strict integer and adjacent bars satisfy exact `nextStart - prevEnd === gap`
      const ordered = rateRes.nodes
        .filter((n) => n.kind === 'context')
        .sort((a, b) => (direction === 'tb' ? a.y - b.y : a.x - b.x))
      for (const n of ordered) {
        assert.equal(Number.isInteger(flowOf(n)), true, `rate ${direction} gap=${gap}: ${n.id} flow span must be exact integer`)
      }
      for (let i = 1; i < ordered.length; i++) {
        const prev = ordered[i - 1]
        const cur = ordered[i]
        const prevEnd = direction === 'tb' ? prev.y + prev.h / 2 : prev.x + prev.w / 2
        const curStart = direction === 'tb' ? cur.y - cur.h / 2 : cur.x - cur.w / 2
        assert.equal(curStart - prevEnd, gap, `rate ${direction} gap=${gap}: exact boundary gap between ${prev.id} and ${cur.id}`)
      }

      // Fixed viewport highlight window cross-axis size across fast vs wait bars
      const bFast = helpers.computeViewportHighlightBands(new Map([['ctx::s1::a_fast', { startFrac: 0, endFrac: 1 }]]), rateRes.nodes, direction)
      const bWait = helpers.computeViewportHighlightBands(new Map([['ctx::s1::tool_wait', { startFrac: 0, endFrac: 1 }]]), rateRes.nodes, direction)
      assert.equal(bFast.length, 1)
      assert.equal(bWait.length, 1)
      if (direction === 'lr') {
        assert.equal(bFast[0].h, bWait[0].h, 'rate LR viewport band height must remain constant across fast vs 0-rate wait')
      } else {
        assert.equal(bFast[0].w, bWait[0].w, 'rate TB viewport band width must remain constant across fast vs 0-rate wait')
      }
    }
  }

  // 5. Verify backend graph.js parseSessionLogAsTree emits explicit durationMs on log turns
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-rate-log-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const events = [
      { type: 'turn/start', time: t0, data: { turn: 1 } },
      {
        type: 'user/message',
        time: t0,
        data: { id: 'u-rate-1', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'Check timing please' }] },
      },
      { type: 'tool/call', time: t0 + 500, data: { turn: 1, step: 1, callId: 'c1', name: 'bash', arguments: '{"cmd":"ls"}' } },
      { type: 'tool/result', time: t0 + 4500, data: { turn: 1, step: 1, message: { toolCallId: 'c1', content: [{ type: 'text', text: 'ok file1 file2' }] } } },
      {
        type: 'assistant/message',
        time: t0 + 9500,
        data: { turn: 1, step: 2, message: { id: 'a-rate-1', role: 'assistant', content: [{ type: 'text', text: 'Here is the complete answer with details.' }] } },
      },
      { type: 'turn/end', time: t0 + 9600, data: { turn: 1 } },
    ]
    const raw = events.map((e) => JSON.stringify(e)).join('\n') + '\n'
    fs.writeFileSync(logPath, zlib.zstdCompressSync(Buffer.from(raw, 'utf8')))
    const parsed = parseSessionLogAsTree(logPath, 'sess-rate')
    assert.ok(parsed && Array.isArray(parsed.placements) && parsed.placements.length === 3, 'log should parse into user + tools + assistant')
    const toolsP = parsed.placements.find((p) => p.isAutoGroup)
    const asstP = parsed.placements.find((p) => p.kind === 'assistant')
    assert.ok(toolsP && toolsP.durationMs === 4000, `tools autoGroup durationMs should be 4000, got ${toolsP?.durationMs}`)
    assert.ok(asstP && asstP.durationMs === 5000, `assistant durationMs should be 5000 (after tools end), got ${asstP?.durationMs}`)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('17. Turn-48/49/50 polish: selected blocks never turn blue, lean tooltips/copy, same-baseline non-darkening overlaid gold spines', () => {
  const helpers = loadClientHelpers()

  // 1. Source-level invariant: selection on leaf/fold-group/compression blocks never maps to --nt-active-ring (assistant blue)
  const clientSrc = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
  const renderSection = clientSrc.slice(
    clientSrc.indexOf('const renderLeafAtomParts ='),
    clientSrc.indexOf('const renderContextAtom ='),
  )
  assert.equal(renderSection.includes('var(--nt-active-ring)'), false, 'selected context atoms must NEVER be recolored to --nt-active-ring blue')
  const overlaySection = clientSrc.slice(clientSrc.indexOf('nt-layer-focus-overlay'))
  assert.equal(overlaySection.includes("'data-selected-ring': '1'"), false, 'clicking nodes must NOT leave a persistent data-selected-ring outline behind')
  assert.ok(overlaySection.includes("'data-hover-frame': '1'"), 'hover focus frame must remain in top focus overlay')
  assert.ok(overlaySection.includes('buildViewportPointer('), 'proportional triangle pointer must remain in top focus overlay')

  // 2. Tooltip & copy de-bloat invariants: no repetitive boilerplate explanations
  const tooltipSection = clientSrc.slice(
    clientSrc.indexOf('const renderHoverTooltip ='),
    clientSrc.indexOf('const renderDetailCard ='),
  )
  for (const forbidden of [
    '折叠分组（实线穿过',
    '实线穿过（入模）',
    '闭合旁舱（不入模）',
    '屏内 · 点击展开',
    '屏内 · 点击收起',
    '屏外 · 点击跳转',
    '已省略（实线拱跃跳过）',
    '右键详情',
    '点击切换会话',
  ]) {
    assert.equal(tooltipSection.includes(forbidden), false, `tooltip must not contain redundant boilerplate: ${forbidden}`)
  }

  // 3. Multi-level (3-deep) nested expanded gold spines:
  //    - LR: ALL depths overlay directly on the SAME railY baseline (NOT moved above bars, NOT stacked below)
  //    - TB: ALL depths overlay directly on the SAME railX baseline (NOT moved right of bars)
  //    - Ordered outer -> inner by nestDepth ASC with identical luminous amber-gold head->tail gradient (never darkens)
  const leaf = (id, tok = 180) => ({
    key: `p:g0/c:g1/c:g2/c:${id}`,
    slotId: id,
    nodeId: `n_${id}`,
    kind: 'tool-pair',
    title: id,
    effectiveTokens: tok,
    totalTokens: tok,
  })
  const g2 = {
    key: 'p:g0/c:g1/c:g2',
    slotId: 'g2',
    nodeId: 'n_g2',
    kind: 'container',
    containerKind: 'group',
    title: 'Depth 2 Group',
    memberCount: 2,
    effectiveTokens: 360,
    totalTokens: 360,
    children: [leaf('d2_a'), leaf('d2_b')],
  }
  const g1 = {
    key: 'p:g0/c:g1',
    slotId: 'g1',
    nodeId: 'n_g1',
    kind: 'container',
    containerKind: 'group',
    title: 'Depth 1 Group',
    memberCount: 3,
    effectiveTokens: 700,
    totalTokens: 700,
    children: [
      { key: 'p:g0/c:g1/c:d1_pre', slotId: 'd1_pre', nodeId: 'n_d1_pre', kind: 'tool-pair', title: 'd1_pre', effectiveTokens: 160, totalTokens: 160 },
      g2,
      { key: 'p:g0/c:g1/c:d1_post', slotId: 'd1_post', nodeId: 'n_d1_post', kind: 'tool-pair', title: 'd1_post', effectiveTokens: 180, totalTokens: 180 },
    ],
  }
  const graph = {
    workspace: '/tmp/ws-stack-gold',
    activeSessionId: 's-bottom',
    nodes: [
      { id: 'WORKSPACE_ROOT', title: 'ws-stack-gold', kind: 'workspace' },
      { id: 's-top', parentId: 'WORKSPACE_ROOT', title: 'Top Lane', kind: 'session', isMain: true, createdAt: 100 },
      { id: 's-bottom', parentId: 'WORKSPACE_ROOT', title: 'Nested Gold Lane', kind: 'session', isMain: true, createdAt: 200 },
    ],
  }
  const trees = {
    's-top': {
      activeCursorPlacementId: 'pt1',
      placements: [
        { id: 'pt1', parentId: null, childIds: [], turn: 1, kind: 'assistant', effectiveTokens: 300, totalTokens: 300, isCursor: true, onActiveBranch: true, createdAt: 101 },
      ],
    },
    's-bottom': {
      activeCursorPlacementId: 'pb_end',
      placements: [
        { id: 'pb_u', parentId: null, childIds: ['g0'], turn: 1, kind: 'user', effectiveTokens: 120, totalTokens: 120, onActiveBranch: true, createdAt: 201 },
        {
          id: 'g0',
          parentId: 'pb_u',
          childIds: ['pb_end'],
          turn: 1,
          kind: 'container',
          containerKind: 'group',
          isGroup: true,
          title: 'Depth 0 Group',
          memberCount: 3,
          effectiveTokens: 1200,
          totalTokens: 1200,
          containerChildren: [
            { key: 'p:g0/c:d0_pre', slotId: 'd0_pre', nodeId: 'n_d0_pre', kind: 'tool-pair', title: 'd0_pre', effectiveTokens: 200, totalTokens: 200 },
            g1,
            { key: 'p:g0/c:d0_post', slotId: 'd0_post', nodeId: 'n_d0_post', kind: 'tool-pair', title: 'd0_post', effectiveTokens: 300, totalTokens: 300 },
          ],
          onActiveBranch: true,
          createdAt: 202,
        },
        { id: 'pb_end', parentId: 'g0', childIds: [], turn: 1, kind: 'assistant', effectiveTokens: 900, totalTokens: 900, isCursor: true, onActiveBranch: true, createdAt: 203 },
      ],
    },
  }
  const expandedMap = {
    'ctx::s-bottom::g0': true,
    'cchild::s-bottom::p:g0/c:g1': true,
    'cchild::s-bottom::p:g0/c:g1/c:g2': true,
  }

  for (const dark of [false, true]) {
    const s0 = helpers.getGoldSpineGradientStops(0, dark)
    const s1 = helpers.getGoldSpineGradientStops(1, dark)
    const s2 = helpers.getGoldSpineGradientStops(2, dark)
    const s9 = helpers.getGoldSpineGradientStops(9, dark)
    assert.notEqual(s0.start, s0.end, `dark=${dark} must have head->tail gradient`)
    assert.deepEqual(s1, s0, `dark=${dark} depth 1 must match depth 0 gradient (no darkening)`)
    assert.deepEqual(s2, s0, `dark=${dark} depth 2 must match depth 0 gradient (no darkening)`)
    assert.deepEqual(s9, s0, `dark=${dark} depth 9 must match depth 0 gradient (unlimited stacking)`)
  }

  // LR: all 3 nested spines lie directly on the SAME baseline railY (inner overlays outer), NOT above bars!
  const lr = helpers.computeTidyTreeLayout(graph, trees, expandedMap, {
    activeSessionId: 's-bottom',
    direction: 'lr',
    itemGap: 1,
    disableRailWindow: true,
    tokenHeight: { enabled: true, mode: 'token', scale: 'sqrt' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(lr.nodes, 0).length, 0, 'LR 3-deep expanded layout must have zero overlap')
  assert.equal(lr.groupSpines.length, 3, 'LR must emit 3 overlaid baseline spines for 3 nesting levels')
  const [lr0, lr1, lr2] = lr.groupSpines
  const lrAtom = lr.byId.get('ctx::s-bottom::pb_end')
  const lrBaselineY = lrAtom.railY
  for (const sp of [lr0, lr1, lr2]) {
    assert.equal(sp.stackSide, 'baseline', `LR depth ${sp.nestDepth} spine must be on baseline`)
    assert.equal(sp.y1, lrBaselineY, `LR depth ${sp.nestDepth} spine y1=${sp.y1} must equal railY=${lrBaselineY}`)
    assert.equal(sp.y2, lrBaselineY, `LR depth ${sp.nestDepth} spine y2=${sp.y2} must equal railY=${lrBaselineY}`)
  }
  assert.ok(lr0.nestDepth === 0 && lr1.nestDepth === 1 && lr2.nestDepth === 2, 'LR spines must be sorted outer -> inner')
  assert.ok(lr1.x1 >= lr0.x1 && lr1.x2 <= lr0.x2 && lr2.x1 >= lr1.x1 && lr2.x2 <= lr1.x2, 'LR nested spans must nest strictly inside outer spans')
  // Confirm NO extra overhead headroom was added above the bars
  const lrCollapsed = helpers.computeTidyTreeLayout(graph, trees, {}, {
    activeSessionId: 's-bottom',
    direction: 'lr',
    itemGap: 1,
    disableRailWindow: true,
    tokenHeight: { enabled: true, mode: 'token', scale: 'sqrt' },
  })
  assert.ok(
    lrBaselineY <= lrCollapsed.byId.get('ctx::s-bottom::pb_end').railY + 2,
    'LR expanding nested groups must NOT push the lane downward for overhead spine headroom',
  )

  // TB: all 3 nested spines lie directly on the SAME baseline railX (inner overlays outer), NOT right of bars!
  const tb = helpers.computeTidyTreeLayout(graph, trees, expandedMap, {
    activeSessionId: 's-bottom',
    direction: 'tb',
    itemGap: 1,
    disableRailWindow: true,
    tokenHeight: { enabled: true, mode: 'token', scale: 'sqrt' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(tb.nodes, 0).length, 0, 'TB 3-deep expanded layout must have zero overlap')
  assert.equal(tb.groupSpines.length, 3, 'TB must emit 3 overlaid baseline spines for 3 nesting levels')
  const [tb0, tb1, tb2] = tb.groupSpines
  const tbAtom = tb.byId.get('ctx::s-bottom::pb_end')
  const tbBaselineX = tbAtom.railX
  for (const sp of [tb0, tb1, tb2]) {
    assert.equal(sp.stackSide, 'baseline', `TB depth ${sp.nestDepth} spine must be on baseline`)
    assert.equal(sp.x1, tbBaselineX, `TB depth ${sp.nestDepth} spine x1=${sp.x1} must equal railX=${tbBaselineX}`)
    assert.equal(sp.x2, tbBaselineX, `TB depth ${sp.nestDepth} spine x2=${sp.x2} must equal railX=${tbBaselineX}`)
  }
  assert.ok(tb0.nestDepth === 0 && tb1.nestDepth === 1 && tb2.nestDepth === 2, 'TB spines must be sorted outer -> inner')
  assert.ok(tb1.y1 >= tb0.y1 && tb1.y2 <= tb0.y2 && tb2.y1 >= tb1.y1 && tb2.y2 <= tb1.y2, 'TB nested spans must nest strictly inside outer spans')
})

test('18. Async loading jump engine: delayed ContextOS placeholder wake-up, native multi-page history loading, layout-shift stabilization, jump cancellation & user-scroll abort', async () => {
  // Build a lightweight interactive mock DOM environment with real event dispatch, dynamic scroll geometry & selectors
  function createMockEnv() {
    const winListeners = new Map()
    const addWinListener = (type, fn) => {
      if (!winListeners.has(type)) winListeners.set(type, new Set())
      winListeners.get(type).add(fn)
    }
    const removeWinListener = (type, fn) => {
      winListeners.get(type)?.delete(fn)
    }
    const dispatchWinEvent = (ev) => {
      const list = [...(winListeners.get(ev.type) || [])]
      for (const fn of list) fn(ev)
    }

    const scroller = {
      nodeType: 1,
      tagName: 'DIV',
      scrollTop: 0,
      scrollHeight: 4000,
      clientHeight: 600,
      isConnected: true,
      _attrs: { 'data-conversation-scroll': '' },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) },
      getAttribute(k) { return this._attrs[k] ?? null },
      setAttribute(k, v) { this._attrs[k] = String(v) },
      closest(sel) { return sel === '[data-conversation-scroll]' ? this : null },
      getBoundingClientRect() { return { top: 0, bottom: 600, height: 600, left: 0, width: 800 } },
      scrollTo(arg) {
        if (typeof arg === 'object' && arg !== null && Number.isFinite(arg.top)) {
          this.scrollTop = arg.top
        }
      },
      querySelector() { return null },
    }

    const elements = []
    let historyContainer = null

    function makeBlock({ attrs = {}, docTop = 0, height = 100, text = '', insidePanel = false }) {
      const classes = new Set()
      const el = {
        nodeType: 1,
        tagName: 'DIV',
        isConnected: true,
        _attrs: { ...attrs },
        _docTop: docTop,
        _height: height,
        textContent: text,
        innerText: text,
        parentElement: scroller,
        offsetWidth: 400,
        classList: {
          add(c) { classes.add(c) },
          remove(c) { classes.delete(c) },
          contains(c) { return classes.has(c) },
        },
        hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) },
        getAttribute(k) { return this._attrs[k] ?? null },
        setAttribute(k, v) { this._attrs[k] = String(v) },
        removeAttribute(k) { delete this._attrs[k] },
        closest(sel) {
          if (sel === '.nt-root') return insidePanel ? {} : null
          if (sel === '[data-conversation-scroll]') return insidePanel ? null : scroller
          if (sel === '[data-chat-turn]' && this.hasAttribute('data-chat-turn')) return this
          return null
        },
        getBoundingClientRect() {
          const top = this._docTop - scroller.scrollTop
          return { top, bottom: top + this._height, height: this._height, left: 0, width: 600 }
        },
        scrollIntoView() {
          scroller.scrollTop = Math.max(0, this._docTop - 36)
        },
        querySelector() { return null },
        querySelectorAll() { return [] },
      }
      return el
    }

    function matchesSimpleSelector(el, sel) {
      const s = sel.trim()
      if (!el.isConnected) return false
      if (s === '[data-conversation-scroll]') return el === scroller
      if (s === '[data-chat-history]') return el === historyContainer
      if (s === '[data-placement-id]') return el.hasAttribute('data-placement-id')
      if (s.includes(':not([data-window-placeholder])') && el.hasAttribute('data-window-placeholder')) return false
      if (s.includes('[data-window-placeholder]') && !s.includes(':not([data-window-placeholder])')) {
        if (!el.hasAttribute('data-window-placeholder')) return false
      }
      const attrMatches = [...s.matchAll(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi)]
      if (attrMatches.length === 0) return false
      for (const [, name, val] of attrMatches) {
        if (name === 'data-window-placeholder' && s.includes(':not([data-window-placeholder])')) continue
        if (!el.hasAttribute(name)) return false
        if (val !== undefined && el.getAttribute(name) !== val) return false
      }
      return true
    }

    const queryAll = (selector) => {
      const parts = String(selector).split(',').map((x) => x.trim()).filter(Boolean)
      const pool = [scroller, ...(historyContainer ? [historyContainer] : []), ...elements]
      const out = []
      const seen = new Set()
      for (const el of pool) {
        if (seen.has(el)) continue
        if (parts.some((p) => matchesSimpleSelector(el, p))) {
          seen.add(el)
          out.push(el)
        }
      }
      return out
    }

    const doc = {
      querySelector(sel) { return queryAll(sel)[0] || null },
      querySelectorAll(sel) { return queryAll(sel) },
    }

    const win = {
      innerHeight: 600,
      addEventListener: addWinListener,
      removeEventListener: removeWinListener,
      dispatchEvent: dispatchWinEvent,
      getComputedStyle() {
        return { overflowY: 'auto', getPropertyValue: () => '' }
      },
    }

    class MockCustomEvent {
      constructor(type, init = {}) {
        this.type = type
        this.detail = init.detail
      }
    }

    const helpers = loadClientHelpers({
      window: win,
      document: doc,
      CustomEvent: MockCustomEvent,
    })

    return {
      win,
      doc,
      scroller,
      elements,
      makeBlock,
      setHistoryContainer(h) { historyContainer = h },
      dispatchWinEvent,
      helpers,
    }
  }

  // --- Scenario A: ContextOS delayed cross-page load + WindowedBlock placeholder wake-up ---
  {
    const env = createMockEnv()
    const { helpers, elements, scroller, makeBlock, win } = env
    const dispatched = []
    const publishContextJump = (sid, pid, rev, dispatch) => {
      win.__DSH_CONTEXT_OS_PENDING_JUMP__ = { sessionId: sid, placementId: pid, ts: Date.now() }
      if (dispatch) dispatched.push({ sid, pid, rev })
    }
    const targetP = { id: 'p_far_01', placementId: 'p_far_01', kind: 'assistant', turn: 2, summary: 'Earlier reply' }

    // 1. After 60ms, ContextOS loads the page with a WindowedBlock placeholder first
    const placeholder = makeBlock({
      attrs: { 'data-placement-id': 'p_far_01', 'data-window-placeholder': '' },
      docTop: 1500,
      height: 120,
    })
    setTimeout(() => { elements.push(placeholder) }, 60)

    // 2. Once placeholder is nudged into view, simulate IntersectionObserver hydrating real block 70ms later
    let realBlock = null
    const hydrateCheck = setInterval(() => {
      if (elements.includes(placeholder) && scroller.scrollTop >= 1200 && !realBlock) {
        clearInterval(hydrateCheck)
        setTimeout(() => {
          placeholder.isConnected = false
          realBlock = makeBlock({
            attrs: { 'data-placement-id': 'p_far_01' },
            docTop: 1500,
            height: 240,
            text: 'Earlier reply hydrated',
          })
          elements.push(realBlock)
        }, 70)
      }
    }, 20)

    const res = await helpers.waitForChatTargetMounted(targetP, {
      sessionId: 'sess-ctx-1',
      timeoutMs: 2000,
      pollIntervalMs: 25,
      publishContextJump,
    })
    clearInterval(hydrateCheck)

    assert.equal(res.status, 'found', 'ContextOS delayed placeholder->real mount should succeed')
    assert.equal(res.el, realBlock, 'must resolve to REAL mounted block, NEVER the [data-window-placeholder]')
    assert.ok(dispatched.length >= 1 && dispatched[0].pid === 'p_far_01', 'must dispatch dsh-context-os:jump')
    assert.ok(scroller.scrollTop >= 1200, 'must nudge placeholder into view to wake WindowedBlock IntersectionObserver')
  }

  // --- Scenario B: Native DSH / ACP multi-page older-history loading loop via [data-chat-history] button ---
  {
    const env = createMockEnv()
    const { helpers, elements, makeBlock, setHistoryContainer } = env

    // Initially only Turn 6 is mounted; Turn 2 is two older pages back
    elements.push(makeBlock({
      attrs: { 'data-chat-turn': '6', 'data-chat-flow-kind': 'user', 'data-chat-anchor-key': 'u6' },
      docTop: 3200,
      height: 80,
      text: 'Turn 6 question',
    }))

    let pageClickCount = 0
    const historyBtn = {
      disabled: false,
      hasAttribute(k) { return k === 'disabled' && this.disabled },
      getAttribute() { return null },
      click() {
        if (this.disabled) return
        pageClickCount += 1
        historyEl.setAttribute('data-chat-history', 'loading')
        const step = pageClickCount
        setTimeout(() => {
          if (step === 1) {
            elements.unshift(makeBlock({
              attrs: { 'data-chat-turn': '4', 'data-chat-flow-kind': 'user', 'data-chat-anchor-key': 'u4' },
              docTop: 2200,
              height: 80,
              text: 'Turn 4 question',
            }))
            historyEl.setAttribute('data-chat-history', 'idle')
          } else if (step === 2) {
            elements.unshift(makeBlock({
              attrs: { 'data-chat-turn': '2', 'data-chat-flow-kind': 'user', 'data-chat-anchor-key': 'u2' },
              docTop: 800,
              height: 80,
              text: 'Turn 2 target question',
            }))
            this.disabled = true
            historyEl.setAttribute('data-chat-history', 'idle')
          }
        }, 45)
      },
    }
    const historyEl = {
      nodeType: 1,
      isConnected: true,
      _attrs: { 'data-chat-history': 'idle' },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) },
      getAttribute(k) { return this._attrs[k] ?? null },
      setAttribute(k, v) { this._attrs[k] = String(v) },
      closest() { return null },
      querySelector(sel) { return sel === 'button' ? historyBtn : null },
    }
    setHistoryContainer(historyEl)

    const res = await helpers.waitForChatTargetMounted(
      { id: 'log_t2_u', kind: 'user', turn: 2, summary: 'Turn 2 target question' },
      { timeoutMs: 2500, pollIntervalMs: 20, pageWaitTimeoutMs: 1000, maxOlderPages: 5 },
    )
    assert.equal(res.status, 'found', 'native older-history paging must locate Turn 2 across 2 pages')
    assert.equal(res.pagesLoaded, 2, 'must load exactly 2 older pages')
    assert.equal(pageClickCount, 2, 'must click [data-chat-history] button exactly twice without double-clicking during loading')
    assert.equal(res.el.getAttribute('data-chat-turn'), '2')
  }

  // --- Scenario C: Post-jump layout-shift stabilization + DOM node replacement tracking ---
  {
    const env = createMockEnv()
    const { helpers, elements, scroller, makeBlock } = env
    let liveEl = makeBlock({
      attrs: { 'data-placement-id': 'p_shift' },
      docTop: 1200,
      height: 120,
      text: 'Target block',
    })
    elements.push(liveEl)

    // Simulate async hydration above target pushing it down by +680px AND replacing DOM node at 70ms
    setTimeout(() => {
      scroller.scrollHeight = 4680
      liveEl.isConnected = false
      liveEl = makeBlock({
        attrs: { 'data-placement-id': 'p_shift' },
        docTop: 1880,
        height: 120,
        text: 'Target block hydrated',
      })
      elements.push(liveEl)
    }, 70)

    const settle = await helpers.scrollAndStabilizeChatElement(
      () => elements.find((e) => e.isConnected && e.getAttribute('data-placement-id') === 'p_shift') || null,
      { align: 'start', behavior: 'auto', settleWindowMs: 800, quietPeriodMs: 140, pollIntervalMs: 30 },
    )

    assert.equal(settle.settled, true, 'stabilizer should settle cleanly after layout stops changing')
    assert.equal(settle.cancelled, false)
    assert.ok(settle.corrections >= 1, `expected >= 1 post-shift correction, got ${settle.corrections}`)
    assert.equal(settle.finalEl, liveEl, 'must track replaced DOM node across hydration')
    // Visual top of liveEl should now be aligned cleanly near top reading band (~36px)
    const visualTop = liveEl.getBoundingClientRect().top
    assert.ok(visualTop >= 10 && visualTop <= 60, `expected liveEl aligned near top band, got visualTop=${visualTop}`)
  }

  // --- Scenario D: Rapid click superseding cancels previous jump immediately ---
  {
    const env = createMockEnv()
    const { helpers } = env
    const coord = helpers.createJumpCoordinator()

    const tokenA = coord.begin('jump-A')
    const waitA = helpers.waitForChatTargetMounted(
      { id: 'p_never_A', placementId: 'p_never_A', kind: 'assistant' },
      { sessionId: 'sess-1', token: tokenA, timeoutMs: 3000, pollIntervalMs: 30 },
    )

    await new Promise((r) => setTimeout(r, 45))
    const tokenB = coord.begin('jump-B')
    const resA = await waitA

    assert.equal(tokenA.isCancelled(), true, 'tokenA must be cancelled immediately when jump-B begins')
    assert.equal(tokenA.cancelReason, 'superseded')
    assert.equal(resA.status, 'cancelled', 'waitA must resolve immediately with cancelled status')
    assert.equal(resA.el, null)
    assert.equal(tokenB.isCancelled(), false, 'tokenB must remain active')
    tokenB.finish()
  }

  // --- Scenario E: User manual scroll immediately aborts stabilization (never fights user!), while inside-.nt-root events do NOT ---
  {
    const env = createMockEnv()
    const { helpers, elements, scroller, makeBlock, dispatchWinEvent } = env
    const coord = helpers.createJumpCoordinator()
    const panelTarget = makeBlock({ attrs: {}, docTop: 0, height: 40, insidePanel: true })
    const el = makeBlock({ attrs: { 'data-placement-id': 'p_user_scroll' }, docTop: 1400, height: 100 })
    elements.push(el)

    const token = coord.begin('jump-user-scroll')
    const settlePromise = helpers.scrollAndStabilizeChatElement(() => el, {
      align: 'start',
      behavior: 'auto',
      token,
      settleWindowMs: 1200,
      quietPeriodMs: 300,
      pollIntervalMs: 30,
    })

    // 1. Wheel inside node-tree panel must NOT abort the jump
    dispatchWinEvent({ type: 'wheel', target: panelTarget })
    assert.equal(token.isCancelled(), false, 'wheel inside .nt-root must NOT abort chat jump')

    // 2. Wheel on chat scroller (outside .nt-root) MUST abort immediately and respect user's new scrollTop
    await new Promise((r) => setTimeout(r, 35))
    scroller.scrollTop = 420
    dispatchWinEvent({ type: 'wheel', target: scroller })

    // Simulate layout shift AFTER user scrolled: stabilizer must NOT pull scrollTop back!
    scroller.scrollHeight = 4900
    el._docTop = 2300

    const res = await settlePromise
    assert.equal(res.cancelled, true, 'user wheel on chat pane must cancel stabilization')
    assert.equal(res.reason, 'user-scroll')
    assert.equal(scroller.scrollTop, 420, 'must NEVER overwrite user manual scrollTop after abort')
  }
})

test('19. Turn-52 rail-window hysteresis: monotonic scroll across maxOffset boundary, zero head/tail oscillation, transient-miss hold & fuzzy false-match immunity', () => {
  const { computeTidyTreeLayout } = loadClientHelpers()

  // Build a realistic 130-step linear session whose railWindowPx yields maxOffset ~= 30..35 (matching boss screenshots!)
  const totalSteps = 130
  const placements = []
  for (let i = 0; i < totalSteps; i++) {
    const kind = i % 3 === 0 ? 'user' : (i % 3 === 1 ? 'assistant' : 'tool-pair')
    // Intentionally put short generic titles on early steps (e.g. "bash", "read", "ok") that used to trigger false substring matches!
    const shortEarlyTitle = i === 2 ? 'bash' : (i === 5 ? 'read' : (i === 8 ? '用户' : `Step ${i} unique payload token_${i}_alpha`))
    placements.push({
      id: `p_${i}`,
      placementId: `p_${i}`,
      nodeId: `n_${i}`,
      parentId: i === 0 ? null : `p_${i - 1}`,
      childIds: i === totalSteps - 1 ? [] : [`p_${i + 1}`],
      turn: Math.floor(i / 3) + 1,
      kind,
      type: kind,
      title: shortEarlyTitle,
      summary: shortEarlyTitle,
      effectiveTokens: 800,
      totalTokens: 800,
      isOnActivePath: true,
      inActiveModelView: true,
      isCursor: i === totalSteps - 1,
      createdAt: i + 1,
    })
  }

  const graph = {
    workspace: '/tmp/ws-rail-hysteresis',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-rail-hysteresis' },
      { id: 'sess-hyst', kind: 'session', parentId: 'WORKSPACE_ROOT', title: '5 拾页', isMain: true, createdAt: 10 },
    ],
  }
  const expandedTrees = {
    'sess-hyst': {
      sessionId: 'sess-hyst',
      hasContextTree: true,
      placements,
      activeCursorPlacementId: `p_${totalSteps - 1}`,
    },
  }

  const railWindowPx = 720
  const runLayout = ({
    pinnedIds = [],
    pinnedDescriptors = [],
    pinnedAnchorDescriptor = null,
    prevRailOffsets = {},
    windowOffsets = {},
    expandedWindowGroups = {},
  } = {}) => {
    const res = computeTidyTreeLayout(graph, expandedTrees, {}, {
      direction: 'lr',
      activeSessionId: 'sess-hyst',
      railWindowPx,
      itemGap: 1,
      pinnedVisiblePlacementIds: new Set(pinnedIds),
      pinnedDescriptors,
      pinnedAnchorDescriptor,
      prevRailOffsets,
      windowOffsets,
      expandedWindowGroups,
    })
    const plan = res.projectionPlans.find((p) => p.sessionId === 'sess-hyst' && p.isWindowed)
    assert.ok(plan, '130-step rail at railWindowPx=720 must be windowed')
    return { res, plan }
  }

  // Probe baseline geometry: maxOffset must be strictly inside (10, totalSteps / 2) — the exact regime where old code only emitted {0, maxOffset}!
  const base = runLayout()
  const segKey = base.plan.groupKey
  const maxOffset = base.plan.maxOffset
  assert.ok(maxOffset >= 15 && maxOffset <= 70, `expected realistic maxOffset in [15,70], got ${maxOffset}`)
  assert.equal(base.plan.windowStart, maxOffset, 'initial render with no viewport match defaults to tail (maxOffset)')

  // --- Scenario A: Continuous downward scroll 0 -> totalSteps-1 must be strictly monotonic non-decreasing (ZERO backward jumps!) ---
  {
    const prevOffsets = {}
    const offsetsDown = []
    for (let i = 0; i < totalSteps; i++) {
      const vpEnd = Math.min(totalSteps - 1, i + 2)
      const ids = []
      for (let k = i; k <= vpEnd; k++) ids.push(`p_${k}`)
      const { plan } = runLayout({
        pinnedIds: ids,
        pinnedAnchorDescriptor: { placementId: `p_${i}` },
        prevRailOffsets: prevOffsets,
      })
      offsetsDown.push(plan.windowStart)
      prevOffsets[segKey] = plan.windowStart
    }
    for (let i = 1; i < offsetsDown.length; i++) {
      assert.ok(
        offsetsDown[i] >= offsetsDown[i - 1],
        `downward scroll must be monotonically non-decreasing: step ${i - 1} (${offsetsDown[i - 1]}) -> step ${i} (${offsetsDown[i]})`,
      )
    }
    assert.equal(offsetsDown[0], 0, 'scrolling at index 0 must start at windowStart=0')
    assert.equal(offsetsDown[offsetsDown.length - 1], maxOffset, 'scrolling to tail must reach maxOffset')
    // Crossing maxOffset-1 -> maxOffset must NOT produce an instant cliff jump from 0 straight to maxOffset!
    assert.equal(
      offsetsDown[maxOffset],
      offsetsDown[maxOffset - 1],
      `crossing maxOffset boundary (${maxOffset - 1} -> ${maxOffset}) must remain steady inside safe zone (got ${offsetsDown[maxOffset - 1]} -> ${offsetsDown[maxOffset]})`,
    )
  }

  // --- Scenario B: Continuous upward scroll totalSteps-1 -> 0 must be strictly monotonic non-increasing (ZERO forward jumps!) ---
  {
    const prevOffsets = { [segKey]: maxOffset }
    const offsetsUp = []
    for (let i = totalSteps - 1; i >= 0; i--) {
      const vpStart = Math.max(0, i - 2)
      const ids = []
      for (let k = vpStart; k <= i; k++) ids.push(`p_${k}`)
      const { plan } = runLayout({
        pinnedIds: ids,
        pinnedAnchorDescriptor: { placementId: `p_${i}` },
        prevRailOffsets: prevOffsets,
      })
      offsetsUp.push(plan.windowStart)
      prevOffsets[segKey] = plan.windowStart
    }
    for (let i = 1; i < offsetsUp.length; i++) {
      assert.ok(
        offsetsUp[i] <= offsetsUp[i - 1],
        `upward scroll must be monotonically non-increasing: frame ${i - 1} (${offsetsUp[i - 1]}) -> frame ${i} (${offsetsUp[i]})`,
      )
    }
    assert.equal(offsetsUp[offsetsUp.length - 1], 0, 'scrolling back to index 0 must reach windowStart=0')
  }

  // --- Scenario C: Back-and-forth micro-scrolling & varying viewport window size around critical boundary must cause ZERO state flips! ---
  {
    const prevOffsets = {}
    // Settle at index maxOffset - 1
    const init = runLayout({
      pinnedIds: [`p_${maxOffset - 1}`, `p_${maxOffset}`],
      pinnedAnchorDescriptor: { placementId: `p_${maxOffset - 1}` },
      prevRailOffsets: prevOffsets,
    })
    prevOffsets[segKey] = init.plan.windowStart
    const settledOffset = init.plan.windowStart

    // Oscillate viewport across maxOffset-2 .. maxOffset+2 AND vary viewport span (1 tall item vs 4 short items) 20 times!
    const samples = [
      [`p_${maxOffset - 1}`],
      [`p_${maxOffset - 1}`, `p_${maxOffset}`, `p_${maxOffset + 1}`, `p_${maxOffset + 2}`],
      [`p_${maxOffset}`],
      [`p_${maxOffset + 1}`],
      [`p_${maxOffset - 2}`, `p_${maxOffset - 1}`, `p_${maxOffset}`],
      [`p_${maxOffset + 2}`],
      [`p_${maxOffset - 1}`, `p_${maxOffset}`],
    ]
    for (let round = 0; round < 3; round++) {
      for (const ids of samples) {
        const { plan } = runLayout({
          pinnedIds: ids,
          pinnedAnchorDescriptor: { placementId: ids[0] },
          prevRailOffsets: prevOffsets,
        })
        assert.equal(
          plan.windowStart,
          settledOffset,
          `micro-scrolling/resizing viewport around maxOffset (${ids.join(',')}) must NEVER flip windowStart (expected ${settledOffset}, got ${plan.windowStart})`,
        )
        prevOffsets[segKey] = plan.windowStart
      }
    }
  }

  // --- Scenario D: Transient viewport miss (virtualized placeholder / async DOM gap) must HOLD prevRailOffsets, NEVER flash to maxOffset! ---
  {
    const prevOffsets = { [segKey]: 0 }
    const missed = runLayout({
      pinnedIds: [],
      pinnedDescriptors: [],
      pinnedAnchorDescriptor: null,
      prevRailOffsets: prevOffsets,
    })
    assert.equal(missed.plan.windowStart, 0, 'transient viewport miss must hold prevOffset=0 instead of flashing to maxOffset')

    const midPrev = { [segKey]: Math.floor(maxOffset / 2) }
    const missedMid = runLayout({
      pinnedIds: ['nonexistent_placeholder_id'],
      pinnedDescriptors: [{ placementId: 'nonexistent_placeholder_id', normalizedText: 'loading placeholder content here' }],
      prevRailOffsets: midPrev,
    })
    assert.equal(
      missedMid.plan.windowStart,
      midPrev[segKey],
      'unmatched placeholder descriptor must hold mid prevOffset instead of snapping to tail',
    )
  }

  // --- Scenario E: Short-title early atom ("bash"/"read"/"用户") must NEVER falsely pull viewport at mid/tail back to offset=0! ---
  {
    const prevOffsets = { [segKey]: maxOffset }
    const midIdx = Math.min(totalSteps - 10, maxOffset + 35)
    // Message at midIdx mentions "bash", "read", and "用户" in its text snippet — old code matched early atom #2 ("bash") and snapped to offset=0!
    const descWithShortKeywords = {
      placementId: `p_${midIdx}`,
      kind: 'assistant',
      normalizedText: 'running bash tool to read 用户 config file inside workspace',
    }
    const exactRes = runLayout({
      pinnedIds: [`p_${midIdx}`],
      pinnedDescriptors: [descWithShortKeywords],
      pinnedAnchorDescriptor: descWithShortKeywords,
      prevRailOffsets: prevOffsets,
    })
    assert.equal(
      exactRes.plan.windowStart,
      maxOffset,
      'exact viewport match at mid/tail containing short keywords must NEVER falsely teleport to offset=0',
    )

    // Even WITHOUT exact placementId (fuzzy-only native DOM fallback), short early titles (<12 chars) must NEVER trigger a false match!
    const fuzzyOnlyDesc = {
      kind: 'assistant',
      normalizedText: 'running bash tool to read 用户 config file inside workspace',
    }
    const fuzzyRes = runLayout({
      pinnedIds: [],
      pinnedDescriptors: [fuzzyOnlyDesc],
      pinnedAnchorDescriptor: fuzzyOnlyDesc,
      prevRailOffsets: prevOffsets,
    })
    assert.equal(
      fuzzyRes.plan.windowStart,
      maxOffset,
      'fuzzy-only descriptor mentioning short early titles ("bash"/"read"/"用户") must NEVER teleport window to offset=0',
    )
  }

  // --- Scenario F: Manual windowOffsets drag override & expand-all still take full precedence ---
  {
    const manualOffset = Math.max(1, Math.floor(maxOffset / 2))
    const manual = runLayout({
      pinnedIds: ['p_0'],
      prevRailOffsets: { [segKey]: 0 },
      windowOffsets: { [segKey]: manualOffset },
    })
    assert.equal(manual.plan.windowStart, manualOffset, 'explicit manual windowOffsets must override auto-follow & hysteresis')

    const expanded = runLayout({
      pinnedIds: ['p_0'],
      prevRailOffsets: { [segKey]: maxOffset },
      expandedWindowGroups: { [segKey]: true },
    })
    assert.equal(expanded.plan.isExpandedAll, true, 'expandedWindowGroups must still expand full rail')
    assert.equal(expanded.plan.visibleCount, totalSteps, 'expanded full rail must render all atoms')
  }
})

test('20. Turn-53 gold spine zero-disappearance fix: non-zero-bbox <rect fill=url(...)>, zero CSS filter on spine, highlighted gradient stops & hover spotlighting without dimming group members', () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

  // 1. Regression guard: NEVER apply CSS filter:brightness(...) onto .nt-group-spine-vis (clips 0-bbox SVG lines to empty in Chromium!)
  assert.doesNotMatch(
    clientSrc,
    /\.nt-group-spine[^{]*\{[^}]*filter\s*:/,
    '.nt-group-spine CSS must NEVER use filter: (causes Chromium objectBoundingBox zero-area clipping disappearance)',
  )

  // 2. Highlighted stops brighten cleanly without darkening with nesting depth
  for (const dark of [false, true]) {
    const base0 = helpers.getGoldSpineGradientStops(0, dark, false)
    const hi0 = helpers.getGoldSpineGradientStops(0, dark, true)
    const hi5 = helpers.getGoldSpineGradientStops(5, dark, true)
    assert.notEqual(hi0.start, base0.start, 'highlighted gold spine must brighten via explicit stop colors (not CSS filter)')
    assert.deepEqual(hi5, hi0, 'highlighted gold stops must never darken across arbitrary nesting depth')
  }

  // 3. Expanded 38-item fold-group exposes complete geometryIndex.byGroupId visibleAtomIds so hovering spine spotlights its children
  const children = Array.from({ length: 38 }, (_, i) => ({
    key: `g38/c${i}`,
    occurrenceKey: `p:g38/c:${i}`,
    nodeId: `child_${i}`,
    slotId: `c${i}`,
    position: i,
    kind: i % 4 === 0 ? 'assistant' : 'tool-pair',
    slotRole: 'member',
    title: `Step ${i}`,
    summary: `Step ${i}`,
    effectiveTokens: 2500,
    totalTokens: 2500,
    frozen: false,
    pinned: false,
  }))
  const graph = {
    workspace: '/tmp/ws-gold-spine',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-gold-spine' },
      { id: 's-gold', kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'S1', isMain: true, createdAt: 1 },
    ],
  }
  const expandedTrees = {
    's-gold': {
      sessionId: 's-gold',
      hasContextTree: true,
      placements: [
        {
          id: 'p_u', placementId: 'p_u', nodeId: 'n_u', parentId: null, childIds: ['p_g38'],
          turn: 20, kind: 'user', type: 'user', title: 'User prompt', summary: 'User prompt',
          effectiveTokens: 500, totalTokens: 500, isOnActivePath: true, inActiveModelView: true, createdAt: 1,
        },
        {
          id: 'p_g38', placementId: 'p_g38', nodeId: 'n_g38', parentId: 'p_u', childIds: ['p_a'],
          turn: 20, kind: 'container', type: 'container', semanticKind: 'fold-group', containerKind: 'group',
          isGroup: true, memberCount: 38, containerChildren: children,
          title: '已完成，用时 1 分 18 秒', summary: '已完成，用时 1 分 18 秒',
          effectiveTokens: 97000, totalTokens: 97000, isOnActivePath: true, inActiveModelView: true, createdAt: 2,
        },
        {
          id: 'p_a', placementId: 'p_a', nodeId: 'n_a', parentId: 'p_g38', childIds: [],
          turn: 20, kind: 'assistant', type: 'assistant', title: 'Final reply', summary: 'Final reply',
          effectiveTokens: 1200, totalTokens: 1200, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: 3,
        },
      ],
      activeCursorPlacementId: 'p_a',
    },
  }
  const groupNodeId = 'ctx::s-gold::p_g38'
  const layout = helpers.computeTidyTreeLayout(
    graph,
    expandedTrees,
    { [groupNodeId]: true },
    { activeSessionId: 's-gold', direction: 'lr', disableRailWindow: true },
  )
  assert.equal(layout.groupSpines.length, 1, 'expanded 38-item fold group must emit 1 gold spine')
  const grpGeom = layout.geometryIndex.byGroupId.get(groupNodeId)
  assert.ok(grpGeom && grpGeom.visibleAtomIds.length === 38, 'geometryIndex.byGroupId must track all 38 visible child atoms for hover spotlighting')
})

test('21. Turn-53/54 rate-mode outlier immunity & finalized auto-group downstream timing (tools sit on 0-line, LLM rates stay vivid)', () => {
  const helpers = loadClientHelpers()

  // 1. Robust ceiling still guards against extreme LLM rate spikes so normal 80..1240 tok/s steps span crisp heights
  const ratesWithBursts = [40, 60, 80, 120, 200, 350, 600, 900, 1240, 73760, 500000]
  const robustMax = helpers.computeRobustRateCeiling(ratesWithBursts)
  assert.ok(robustMax <= 3000, `robustMax must clamp 73k/500k outliers out of reference ceiling (got ${robustMax})`)
  const hFast = helpers.computeRateHeight(1240, { scale: 'sqrt', maxRate: robustMax })
  const hSlow = helpers.computeRateHeight(80, { scale: 'sqrt', maxRate: robustMax })
  assert.ok(hFast >= 60, `1240 tok/s LLM step must span vivid height in expanded rate range (got ${hFast}px, refMax=${robustMax})`)
  assert.ok(hFast > hSlow + 30, `fast (1240 tok/s -> ${hFast}px) must stand clearly taller than slow (80 tok/s -> ${hSlow}px)`)

  // 2. Full layout test:
  //    - Pure-tool collapsed fold group (1m18s, 97k tool tokens, 0 LLM tokens) MUST NOT report bogus 1240 tok/s —
  //      it keeps its wide 78s duration width, sits flush on the 0-line (2px), and NEVER pollutes sessionMaxRate!
  //    - Downstream assistant after finalized auto-group infers real 5000ms delta (300 tok/s) and stands tall!
  //    - Mixed fold group (tool 4800 tok + reasoning 1200 tok over 15s => 80 LLM tok/s) scales strictly by LLM tokens!
  const t0 = 1_700_000_000_000
  const placements = [
    {
      id: 'p_u1', placementId: 'p_u1', nodeId: 'n_u1', parentId: null, childIds: ['p_g_mixed'],
      turn: 19, kind: 'user', type: 'user', title: 'Prompt 19', effectiveTokens: 100, totalTokens: 100,
      isOnActivePath: true, inActiveModelView: true, createdAt: t0,
    },
    {
      id: 'p_g_mixed', placementId: 'p_g_mixed', nodeId: 'n_g_mixed', parentId: 'p_u1', childIds: ['p_a1'],
      turn: 19, kind: 'container', type: 'container', semanticKind: 'auto-group', containerKind: 'auto-group',
      isGroup: true, isAutoGroup: true, autoGroup: { kind: 'turn-process', durationMs: 15000 },
      containerChildren: [
        { key: 'gm/0', kind: 'tool-pair', effectiveTokens: 4800, totalTokens: 4800, createdAt: t0 + 1000, durationMs: 10000 },
        { key: 'gm/1', kind: 'reasoning', effectiveTokens: 1200, totalTokens: 1200, createdAt: t0 + 11000, durationMs: 5000 },
      ],
      title: 'Mixed group', effectiveTokens: 6000, totalTokens: 6000,
      isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 16000,
    },
    {
      id: 'p_a1', placementId: 'p_a1', nodeId: 'n_a1', parentId: 'p_g_mixed', childIds: ['p_u2'],
      turn: 19, kind: 'assistant', type: 'assistant', title: 'Reply 19', effectiveTokens: 1000, totalTokens: 1000,
      isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 21000, // 5s after mixed group ended => 200 tok/s
    },
    {
      id: 'p_u2', placementId: 'p_u2', nodeId: 'n_u2', parentId: 'p_a1', childIds: ['p_g_tools_only'],
      turn: 20, kind: 'user', type: 'user', title: 'Prompt 20', effectiveTokens: 100, totalTokens: 100,
      isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 70000,
    },
    {
      id: 'p_g_tools_only', placementId: 'p_g_tools_only', nodeId: 'n_g_tools_only', parentId: 'p_u2', childIds: ['p_a2'],
      turn: 20, kind: 'container', type: 'container', semanticKind: 'auto-group', containerKind: 'auto-group',
      isGroup: true, isAutoGroup: true, autoGroup: { kind: 'turn-process', durationMs: 78000 },
      // Pure tool reads returning 96,720 tokens (including a 25ms 20k-token burst!) — ZERO LLM generation!
      containerChildren: [
        { key: 'gf/0', kind: 'tool-pair', effectiveTokens: 20000, totalTokens: 20000, createdAt: t0 + 70000, durationMs: 25 },
        { key: 'gf/1', kind: 'tool-pair', effectiveTokens: 76720, totalTokens: 76720, createdAt: t0 + 148000, durationMs: 77975 },
      ],
      title: '已完成，用时 1 分 18 秒', effectiveTokens: 96720, totalTokens: 96720,
      isOnActivePath: true, inActiveModelView: true, createdAt: t0 + 148000, // finalized timestamp == group end!
    },
    {
      id: 'p_a2', placementId: 'p_a2', nodeId: 'n_a2', parentId: 'p_g_tools_only', childIds: [],
      turn: 20, kind: 'assistant', type: 'assistant', title: 'Reply 20', effectiveTokens: 1500, totalTokens: 1500,
      isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: t0 + 153000, // 5s after group ended => 300 tok/s
    },
  ]

  const timing = helpers.derivePlacementTimingMap(placements)
  const a2Timing = timing.byPlacementId.get('p_a2')
  const toolsGroupTiming = timing.byPlacementId.get('p_g_tools_only')
  const mixedGroupTiming = timing.byPlacementId.get('p_g_mixed')
  assert.ok(a2Timing && a2Timing.durationMs === 5000, `downstream assistant after finalized auto-group must infer real 5000ms delta (got ${a2Timing?.durationMs})`)
  assert.equal(a2Timing.rateTokPerSec, 300, `downstream assistant must have real 300 tok/s rate (got ${a2Timing.rateTokPerSec})`)
  assert.equal(toolsGroupTiming.durationMs, 78000, 'pure-tool fold group preserves real 78s duration')
  assert.equal(toolsGroupTiming.rateTokPerSec, null, 'pure-tool 97k fold group must NEVER report bogus 1240 tok/s')
  assert.equal(toolsGroupTiming.isNonModelStep, true, 'pure-tool fold group must be flagged non-model')
  assert.equal(mixedGroupTiming.rateTokPerSec, 80, 'mixed fold group must count ONLY reasoning 1200 tok / 15s = 80 tok/s (ignoring 4800 tool tok)')
  assert.equal(timing.rawMaxRate, 300, 'tool 25ms 20k burst must NEVER pollute session maxRate')

  const graph = {
    workspace: '/tmp/ws-rate',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-rate' },
      { id: 's-rate', kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'RateSession', isMain: true, createdAt: 1 },
    ],
  }
  const expandedTrees = {
    's-rate': { sessionId: 's-rate', hasContextTree: true, placements, activeCursorPlacementId: 'p_a2' },
  }

  for (const scale of ['sqrt', 'log', 'linear']) {
    const lay = helpers.computeTidyTreeLayout(graph, expandedTrees, {}, {
      direction: 'lr',
      activeSessionId: 's-rate',
      disableRailWindow: true,
      tokenHeight: { enabled: true, mode: 'rate', scale },
    })
    const nMixed = lay.byId.get('ctx::s-rate::p_g_mixed')
    const nTools = lay.byId.get('ctx::s-rate::p_g_tools_only')
    const nA1 = lay.byId.get('ctx::s-rate::p_a1')
    const nA2 = lay.byId.get('ctx::s-rate::p_a2')
    assert.ok(nMixed && nTools && nA1 && nA2, `rate layout (${scale}) must render all nodes`)
    assert.equal(nTools.baseSpan, helpers.UNIFORM_BAR_HEIGHT, `rate mode (${scale}): pure-tool 97k group keeps 18px dark base`)
    assert.equal(nTools.valSpan, 0, `rate mode (${scale}): pure-tool 97k group must have 0px light rate bar, got ${nTools.valSpan}px`)
    assert.equal(nTools.h, helpers.UNIFORM_BAR_HEIGHT, `rate mode (${scale}): pure-tool 97k group total height = 18px base + 0px value`)
    assert.ok(nTools.w > nA2.w, `rate mode (${scale}): 78s pure-tool group (${nTools.w}px) must stay wider than 5s assistant (${nA2.w}px)`)
    assert.ok(nA2.valSpan >= 96, `rate mode (${scale}): fastest real LLM reply (300 tok/s) light bar must use full dynamic range (got ${nA2.valSpan}px)`)
    assert.ok(nA2.valSpan > nA1.valSpan && nA1.valSpan > nMixed.valSpan && nMixed.valSpan > nTools.valSpan,
      `rate mode (${scale}): light rate bars must strictly follow real LLM rates 300 (${nA2.valSpan}px) > 200 (${nA1.valSpan}px) > 80 (${nMixed.valSpan}px) > tool 0px (${nTools.valSpan}px)`)
  }
})

test('22. Turn-54 dual-layer 0-line geometry (dark base below/left rail + 0px-based light value bar above/right) & semantic rate exclusion', () => {
  const helpers = loadClientHelpers()

  // 1. Strict 0-anchored proportionality in linear mode (NO +minPx pedestal bias; 0 value === exact 0px!):
  //    2x tokens => strictly 2x pixels; 2x rate => strictly 2x pixels!
  const t1000 = helpers.computeProportionalTokenSize(1000, { scale: 'linear', maxTokens: 10000, maxPx: 100 })
  const t2000 = helpers.computeProportionalTokenSize(2000, { scale: 'linear', maxTokens: 10000, maxPx: 100 })
  const t4000 = helpers.computeProportionalTokenSize(4000, { scale: 'linear', maxTokens: 10000, maxPx: 100 })
  const t0 = helpers.computeProportionalTokenSize(0, { scale: 'linear', maxTokens: 10000, maxPx: 100 })
  assert.equal(t0, 0, '0 tokens must produce exact 0px light bar above railY')
  assert.equal(t1000, 10, '10% of maxTokens at maxPx=100 must be exact 10px (zero +minPx bias)')
  assert.equal(t2000, 20, '2x tokens must yield strictly 2x height (20px)')
  assert.equal(t4000, 40, '4x tokens must yield strictly 4x height (40px)')

  const r25 = helpers.computeRateHeight(25, { scale: 'linear', maxRate: 100, maxPx: 100 })
  const r50 = helpers.computeRateHeight(50, { scale: 'linear', maxRate: 100, maxPx: 100 })
  const r100 = helpers.computeRateHeight(100, { scale: 'linear', maxRate: 100, maxPx: 100 })
  const r0 = helpers.computeRateHeight(0, { scale: 'linear', maxRate: 100, maxPx: 100 })
  assert.equal(r0, 0, '0 tok/s must produce exact 0px light bar above railY')
  assert.equal(r25, 25, '25% of maxRate at maxPx=100 must be exact 25px (zero +minPx bias)')
  assert.equal(r50, 50, '2x rate must yield strictly 2x height (50px)')
  assert.equal(r100, 100, '4x rate must yield strictly 4x height (100px)')

  // Default rate maxPx is expanded to crisp 96..116px visual range (104px)
  assert.ok(helpers.RATE_MAX_HEIGHT_PX >= 96 && helpers.RATE_MAX_HEIGHT_PX <= 116,
    `RATE_MAX_HEIGHT_PX must sit in 96..116px range (got ${helpers.RATE_MAX_HEIGHT_PX})`)
  assert.equal(helpers.computeRateHeight(100, { scale: 'linear', maxRate: 100 }), helpers.RATE_MAX_HEIGHT_PX)

  // 2. Tooltip / detail timing badge omits tok/s for non-model steps (never renders "· null" or fake tok/s)
  assert.equal(helpers.formatTimingBadge(12000, null), '12.0s')
  assert.equal(helpers.formatTimingBadge(12000, 45.2), '12.0s · 45.2 tok/s')
  assert.equal(helpers.formatTimingBadge(0, null), null)

  // 3. Full layout verification:
  //    - Dark clickable identity/duration base ALWAYS uniform 18px below railY (LR) / left of railX (TB)
  //    - Tools / system / user / unknown-rate items have exact 0px light bar above railY (LR) / right of railX (TB)
  //    - Reasoning & assistant emit true tok/s; 2x rate => strictly 2x light bar height in linear rate mode
  //    - Compression & fold groups with tiny token counts have NO artificial lift in TokenHeight mode!
  const ts0 = 1_710_000_000_000
  const placements = [
    { id: 'u1', parentId: null, kind: 'user', turn: 1, createdAt: ts0, effectiveTokens: 100, totalTokens: 100 },
    // Fast 10ms tool returning 50,000 tokens (would be 1,000,000 tok/s if wrongly counted!)
    { id: 'tool_huge', parentId: 'u1', kind: 'tool-result', turn: 1, createdAt: ts0 + 10, durationMs: 10, effectiveTokens: 50000, totalTokens: 50000 },
    // System message with 5s duration
    { id: 'sys_step', parentId: 'tool_huge', kind: 'system', turn: 1, createdAt: ts0 + 5010, durationMs: 5000, effectiveTokens: 2000, totalTokens: 2000 },
    // Reasoning: 10s, 500 tok => 50 tok/s
    { id: 'think_50', parentId: 'sys_step', kind: 'reasoning', turn: 1, createdAt: ts0 + 15010, durationMs: 10000, effectiveTokens: 500, totalTokens: 500 },
    // Assistant: 10s, 1000 tok => 100 tok/s (exact 2x of think_50!)
    { id: 'asst_100', parentId: 'think_50', kind: 'assistant', turn: 1, createdAt: ts0 + 25010, durationMs: 10000, effectiveTokens: 1000, totalTokens: 1000 },
    // Slow assistant: 20s, 400 tok => 20 tok/s
    { id: 'asst_20', parentId: 'asst_100', kind: 'assistant', turn: 1, createdAt: ts0 + 45010, durationMs: 20000, effectiveTokens: 400, totalTokens: 400 },
    // Unknown-duration assistant (identical timestamp => null duration)
    { id: 'asst_unknown', parentId: 'asst_20', kind: 'assistant', turn: 1, createdAt: ts0 + 45010, effectiveTokens: 300, totalTokens: 300 },
    // Small compression group (summary 500 tok, 96k frozen tool + 400 frozen assistant over 10s => 40 LLM tok/s)
    {
      id: 'comp_mix', parentId: 'asst_unknown', kind: 'container', isCompressionGroup: true, containerKind: 'compression',
      turn: 2, createdAt: ts0 + 60000, durationMs: 10000, effectiveTokens: 500, totalTokens: 96900, frozenCount: 2,
      summaryChild: { effectiveTokens: 500, totalTokens: 500 },
      containerChildren: [
        { key: 'cm/0', kind: 'tool-pair', frozen: true, slotRole: 'frozen', totalTokens: 96000, effectiveTokens: 0, durationMs: 8000 },
        { key: 'cm/1', kind: 'assistant', frozen: true, slotRole: 'frozen', totalTokens: 400, effectiveTokens: 0, durationMs: 2000 },
      ],
      isCursor: true,
    },
  ]

  const timing = helpers.derivePlacementTimingMap(placements)
  assert.equal(timing.byPlacementId.get('u1').rateTokPerSec, null)
  assert.equal(timing.byPlacementId.get('tool_huge').rateTokPerSec, null)
  assert.equal(timing.byPlacementId.get('tool_huge').isNonModelStep, true)
  assert.equal(timing.byPlacementId.get('sys_step').rateTokPerSec, null)
  assert.equal(timing.byPlacementId.get('sys_step').isNonModelStep, true)
  assert.equal(timing.byPlacementId.get('think_50').rateTokPerSec, 50)
  assert.equal(timing.byPlacementId.get('asst_100').rateTokPerSec, 100)
  assert.equal(timing.byPlacementId.get('asst_20').rateTokPerSec, 20)
  assert.equal(timing.byPlacementId.get('asst_unknown').rateTokPerSec, null)
  assert.equal(timing.byPlacementId.get('comp_mix').rateTokPerSec, 40, 'compression group rate counts ONLY frozen assistant 400 tok / 10s = 40 tok/s')
  assert.equal(timing.rawMaxRate, 200, 'rawMaxRate must reflect only real LLM steps (frozen assistant cm/1 = 200 tok/s), never 50k-token 10ms tool (1M tok/s)')

  const graph = {
    workspace: '/tmp/ws-t54',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-t54' },
      { id: 's54', kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'S54', isMain: true, createdAt: ts0 },
    ],
  }
  const trees = { s54: { sessionId: 's54', hasContextTree: true, placements, activeCursorPlacementId: 'comp_mix' } }

  // A. Rate mode (linear) in BOTH LR and TB:
  //    - Dark clickable base = 18px strictly below railY (LR) / left of railX (TB)
  //    - Tools / system / user / unknown-rate => exact 0px light bar above railY / right of railX
  //    - 100 tok/s light bar === strictly 2x 50 tok/s light bar; 40 tok/s compression === ~2x 20 tok/s assistant
  for (const direction of ['lr', 'tb']) {
    const rateLay = helpers.computeTidyTreeLayout(graph, trees, {}, {
      direction,
      activeSessionId: 's54',
      disableRailWindow: true,
      tokenHeight: { enabled: true, mode: 'rate', scale: 'linear' },
    })
    assert.equal(helpers.checkLayoutNoOverlap(rateLay.nodes, 0).length, 0, `rate ${direction} zero overlap`)
    const nUser = rateLay.byId.get('ctx::s54::u1')
    const nTool = rateLay.byId.get('ctx::s54::tool_huge')
    const nSys = rateLay.byId.get('ctx::s54::sys_step')
    const nThink50 = rateLay.byId.get('ctx::s54::think_50')
    const nAsst100 = rateLay.byId.get('ctx::s54::asst_100')
    const nAsst20 = rateLay.byId.get('ctx::s54::asst_20')
    const nUnknown = rateLay.byId.get('ctx::s54::asst_unknown')
    const nComp = rateLay.byId.get('ctx::s54::comp_mix')

    for (const n of [nUser, nTool, nSys, nThink50, nAsst100, nAsst20, nUnknown, nComp]) {
      assert.equal(n.baseSpan, helpers.UNIFORM_BAR_HEIGHT, `rate ${direction}: ${n.id} dark base must be uniform 18px`)
      if (direction === 'lr') {
        assert.equal(n.y + n.h / 2, n.railY + 18, `rate LR: ${n.id} dark base sits in [railY, railY + 18]`)
        assert.equal(n.y - n.h / 2, n.railY - n.valSpan, `rate LR: ${n.id} light value bar sits in [railY - valSpan, railY]`)
      } else {
        assert.equal(n.x - n.w / 2, n.railX - 18, `rate TB: ${n.id} dark base sits in [railX - 18, railX]`)
        assert.equal(n.x + n.w / 2, n.railX + n.valSpan, `rate TB: ${n.id} light value bar sits in [railX, railX + valSpan]`)
      }
    }

    assert.equal(nUser.valSpan, 0, `rate ${direction}: user must have 0px light bar`)
    assert.equal(nTool.valSpan, 0, `rate ${direction}: tool must have 0px light bar`)
    assert.equal(nSys.valSpan, 0, `rate ${direction}: system must have 0px light bar`)
    assert.equal(nUnknown.valSpan, 0, `rate ${direction}: unknown-duration assistant must have 0px light bar`)
    assert.ok(nUnknown.valSpan < nAsst20.valSpan, `rate ${direction}: unknown assistant (0px) must sit below real slow 20 tok/s (${nAsst20.valSpan}px)`)
    assert.equal(nAsst100.valSpan, nThink50.valSpan * 2, `rate ${direction}: 100 tok/s (${nAsst100.valSpan}px) must be strictly 2x 50 tok/s (${nThink50.valSpan}px)`)
    assert.ok(Math.abs(nComp.valSpan - nAsst20.valSpan * 2) <= 0.5, `rate ${direction}: compression 40 LLM tok/s (${nComp.valSpan}px) must be ~2x slow 20 tok/s (${nAsst20.valSpan}px)`)
  }

  // B. TokenHeight mode (linear): 0-token => 0px light bar + 18px dark base; exact 2x light bar ratio; NO artificial floor on compression!
  const tokLay = helpers.computeTidyTreeLayout(graph, trees, {}, {
    direction: 'lr',
    activeSessionId: 's54',
    disableRailWindow: true,
    tokenHeight: { enabled: true, mode: 'token', scale: 'linear' },
  })
  assert.equal(helpers.checkLayoutNoOverlap(tokLay.nodes, 0).length, 0)
  const tok500 = tokLay.byId.get('ctx::s54::think_50')
  const tokComp500 = tokLay.byId.get('ctx::s54::comp_mix')
  assert.equal(tokComp500.baseSpan, helpers.UNIFORM_BAR_HEIGHT)
  assert.equal(tokComp500.valSpan, tok500.valSpan, `small 500-tok compression (${tokComp500.valSpan}px) must match 500-tok normal node (${tok500.valSpan}px) with ZERO fake floor`)
  assert.ok(tokComp500.valSpan <= 2, `500-tok compression inside 96k session must have tiny true-zero light bar (got ${tokComp500.valSpan}px)`)

  const smallLinearPlacements = [
    { id: 'p0', parentId: null, kind: 'assistant', turn: 1, createdAt: ts0, effectiveTokens: 0, totalTokens: 0 },
    { id: 'p500', parentId: 'p0', kind: 'assistant', turn: 1, createdAt: ts0 + 500, effectiveTokens: 500, totalTokens: 500 },
    { id: 'p1000', parentId: 'p500', kind: 'assistant', turn: 1, createdAt: ts0 + 1000, effectiveTokens: 1000, totalTokens: 1000 },
    { id: 'p2000', parentId: 'p1000', kind: 'assistant', turn: 1, createdAt: ts0 + 2000, effectiveTokens: 2000, totalTokens: 2000, isCursor: true },
  ]
  const tokLay2 = helpers.computeTidyTreeLayout(
    graph,
    { s54: { sessionId: 's54', hasContextTree: true, placements: smallLinearPlacements, activeCursorPlacementId: 'p2000' } },
    {},
    { direction: 'lr', activeSessionId: 's54', disableRailWindow: true, tokenHeight: { enabled: true, mode: 'token', scale: 'linear' } },
  )
  const n0 = tokLay2.byId.get('ctx::s54::p0')
  const v500 = tokLay2.byId.get('ctx::s54::p500').valSpan
  const v1000 = tokLay2.byId.get('ctx::s54::p1000').valSpan
  const v2000 = tokLay2.byId.get('ctx::s54::p2000').valSpan
  assert.equal(n0.baseSpan, helpers.UNIFORM_BAR_HEIGHT, '0-token node still renders full 18px clickable dark base below railY')
  assert.equal(n0.valSpan, 0, '0-token node must have exact 0px light value bar above railY')
  assert.equal(v1000, v500 * 2, `TokenHeight linear: 1000 tok (${v1000}px) light bar must be strictly 2x 500 tok (${v500}px)`)
  assert.equal(v2000, v1000 * 2, `TokenHeight linear: 2000 tok (${v2000}px) light bar must be strictly 2x 1000 tok (${v1000}px)`)
})

test('23. Turn-55 auto-follow camera on left-pane chat scroll (safe-zone hysteresis, zoom preservation, LR/TB, expanded long rail, right-pane drag immunity, toggle persistence & React 18 + jsdom smoke)', async () => {
  const helpers = loadClientHelpers()
  assert.equal(typeof helpers.computeViewportFollowCameraTarget, 'function', 'computeViewportFollowCameraTarget must be exported')
  assert.equal(helpers.AUTO_FOLLOW_STORAGE_KEY, 'dsh-node-tree-auto-follow')

  // --- Part A: Pure solver unit assertions ---
  const canvasRect = { width: 420, height: 320 }

  // A1. Band comfortably inside safe zone -> returns null (zero jitter!)
  const inZone = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::100::0', sessionId: 's1', direction: 'lr', x: 160, y: 120, w: 40, h: 24 }],
    activeSessionId: 's1',
    cam: { x: 20, y: 20, zoom: 1.0 },
    canvasRect,
    direction: 'lr',
  })
  assert.equal(inZone, null, 'viewport band strictly inside safe zone must NOT move camera')

  // A2. LR horizontal exit near right edge -> moves ONLY X to safe-zone center, keeps Y and zoom untouched!
  const exitRight = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::100::0', sessionId: 's1', direction: 'lr', x: 520, y: 60, w: 36, h: 24 }],
    activeSessionId: 's1',
    cam: { x: 10, y: 30, zoom: 2.2 },
    canvasRect,
    direction: 'lr',
  })
  assert.ok(exitRight, 'band outside right safe edge must trigger pan')
  assert.equal(exitRight.zoom, 2.2, 'auto-follow MUST strictly preserve zoom (2.2x)')
  assert.equal(exitRight.movedX, true, 'LR right-edge exit must pan X')
  assert.equal(exitRight.movedY, false, 'LR right-edge exit must NOT jitter Y when Y is already in safe zone')
  assert.equal(exitRight.y, 30, 'Y coordinate stays strictly unchanged when already comfortable')
  // After applying returned camera, re-checking must return null (hysteresis quiet zone!)
  const afterRight = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::100::0', sessionId: 's1', direction: 'lr', x: 520, y: 60, w: 36, h: 24 }],
    activeSessionId: 's1',
    cam: exitRight,
    canvasRect,
    direction: 'lr',
  })
  assert.equal(afterRight, null, 'after recentering, band sits cleanly in safe zone with zero secondary move')

  // A3. TB vertical exit near bottom edge -> moves ONLY Y, keeps X and 3.0x zoom intact!
  const exitBottom = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::80::0', sessionId: 's1', direction: 'tb', x: 60, y: 400, w: 24, h: 32 }],
    activeSessionId: 's1',
    cam: { x: 20, y: 0, zoom: 3.0 },
    canvasRect,
    direction: 'tb',
  })
  assert.ok(exitBottom, 'TB band off bottom edge must trigger pan')
  assert.equal(exitBottom.zoom, 3.0, 'TB auto-follow MUST strictly preserve 3.0x zoom')
  assert.equal(exitBottom.movedY, true)
  assert.equal(exitBottom.movedX, false, 'TB bottom exit must NOT jitter X when X is already inside safe zone')
  assert.equal(exitBottom.x, 20)

  // A4. Cross-session / totally off-screen band + sessionId filtering
  const crossSess = helpers.computeViewportFollowCameraTarget({
    bands: [
      { id: 'vpband::other::main::100::0', sessionId: 'other', direction: 'lr', x: 180, y: 140, w: 30, h: 24 },
      { id: 'vpband::s2::main::900::0', sessionId: 's2', direction: 'lr', x: 1400, y: 900, w: 48, h: 26 },
    ],
    activeSessionId: 's2',
    cam: { x: 0, y: 0, zoom: 1.5 },
    canvasRect,
    direction: 'lr',
  })
  assert.ok(crossSess && crossSess.movedX && crossSess.movedY, 'off-screen active session band must recenter both X and Y')
  assert.equal(crossSess.zoom, 1.5, 'cross-session follow must preserve zoom')
  const screenCenterX = (1400 + 24) * 1.5 + crossSess.x
  const screenCenterY = (900 + 13) * 1.5 + crossSess.y
  assert.ok(screenCenterX > 80 && screenCenterX < canvasRect.width - 80, `s2 band X centered in view (got ${screenCenterX})`)
  assert.ok(screenCenterY > 50 && screenCenterY < canvasRect.height - 50, `s2 band Y centered in view (got ${screenCenterY})`)

  // A5. Oversized band at 300% zoom (wider than safe zone) -> holds while center is in middle, pans when center exits
  const wideHold = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::100::0', sessionId: 's1', direction: 'lr', x: 0, y: 40, w: 130, h: 20 }],
    activeSessionId: 's1',
    cam: { x: 15, y: 40, zoom: 3.0 }, // screen span [15..405], center=210 (dead center of 420)
    canvasRect,
    direction: 'lr',
  })
  assert.equal(wideHold, null, 'oversized 300%-zoom band centered in canvas must hold steady')
  const wideShift = helpers.computeViewportFollowCameraTarget({
    bands: [{ id: 'vpband::s1::main::100::0', sessionId: 's1', direction: 'lr', x: 120, y: 40, w: 130, h: 20 }],
    activeSessionId: 's1',
    cam: { x: 15, y: 40, zoom: 3.0 }, // center=570 -> far right
    canvasRect,
    direction: 'lr',
  })
  assert.ok(wideShift && wideShift.movedX && wideShift.zoom === 3.0, 'oversized band whose center scrolls off-screen must pan while keeping 3.0x zoom')

  // A6. Rail-window hysteresis (prevRailOffsets) + camera follow single-pass DAG: ZERO oscillation across 60 steps!
  const ts0 = Date.parse('2026-12-22T10:00:00Z')
  const longPlacements = []
  for (let i = 0; i < 80; i++) {
    longPlacements.push({
      id: `p_${i}`,
      parentId: i === 0 ? null : `p_${i - 1}`,
      kind: i % 2 === 0 ? 'user' : 'assistant',
      turn: Math.floor(i / 2) + 1,
      createdAt: ts0 + i * 2000,
      effectiveTokens: 200 + (i % 5) * 150,
      totalTokens: 200 + (i % 5) * 150,
      isCursor: i === 79,
    })
  }
  const longGraph = {
    workspace: '/tmp/ws-follow',
    root: { id: 'WORKSPACE_ROOT', title: 'ws-follow' },
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-follow' },
      { id: 's_long', kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'Long Session', isMain: true, createdAt: ts0 },
    ],
  }
  const longTrees = {
    s_long: { sessionId: 's_long', hasContextTree: true, placements: longPlacements, activeCursorPlacementId: 'p_79' },
  }
  // Test both windowed rail at 2.5x zoom AND expanded-all long rail at 1.2x zoom
  for (const mode of ['windowed', 'expanded']) {
    let prevRailOffsets = {}
    let cam = { x: 24, y: 24, zoom: mode === 'windowed' ? 2.5 : 1.2 }
    let moveCount = 0
    for (let step = 0; step < 65; step += 2) {
      const desc = { placementId: `p_${step}`, turn: Math.floor(step / 2) + 1, kind: step % 2 === 0 ? 'user' : 'assistant', startFrac: 0, endFrac: 1 }
      const lay = helpers.computeTidyTreeLayout(longGraph, longTrees, {}, {
        direction: 'lr',
        activeSessionId: 's_long',
        prevRailOffsets,
        disableRailWindow: mode === 'expanded',
        railWindowPx: 320,
        pinnedVisiblePlacementIds: new Set([`p_${step}`]),
        pinnedDescriptors: [desc],
        pinnedAnchorDescriptor: desc,
      })
      const nextPrev = { ...prevRailOffsets }
      for (const plan of lay.projectionPlans || []) {
        if (plan?.groupKey && plan.isWindowed && !plan.isExpandedAll && Number.isFinite(plan.windowStart)) {
          nextPrev[plan.groupKey] = plan.windowStart
        }
      }
      prevRailOffsets = nextPrev
      const fracs = helpers.resolveViewportVisibleNodeFractions([desc], lay.nodes, 's_long', lay)
      const bands = helpers.computeViewportHighlightBands(fracs, lay.nodes, 'lr')
      assert.ok(bands.length > 0, `${mode} step ${step}: must resolve viewport band`)
      assert.equal(bands[0].sessionId, 's_long', 'viewport band must carry sessionId metadata')
      const nextCam = helpers.computeViewportFollowCameraTarget({
        bands,
        activeSessionId: 's_long',
        cam,
        canvasRect,
        direction: 'lr',
      })
      if (nextCam) {
        assert.equal(nextCam.zoom, cam.zoom, `${mode} step ${step}: zoom must never change`)
        cam = nextCam
        moveCount++
        // Verify zero oscillation: re-evaluating same state with updated cam MUST immediately settle (null)
        const recheck = helpers.computeViewportFollowCameraTarget({
          bands,
          activeSessionId: 's_long',
          cam,
          canvasRect,
          direction: 'lr',
        })
        assert.equal(recheck, null, `${mode} step ${step}: re-evaluation after pan must immediately settle with zero oscillation`)
      }
      // Band center must always end up visible inside canvas!
      const bx = (bands[0].x + bands[0].w / 2) * cam.zoom + cam.x
      assert.ok(bx >= 0 && bx <= canvasRect.width, `${mode} step ${step}: band X (${bx}) must stay within canvas [0..${canvasRect.width}]`)
    }
    assert.ok(moveCount > 0 && moveCount < 25, `${mode}: camera must follow smoothly with hysteresis (got ${moveCount} moves over 33 scroll ticks)`)
  }

  // --- Part B: Real React 18 + jsdom end-to-end scroll-follow smoke test ---
  let ReactMod = null
  let ReactDomClient = null
  let JsdomMod = null
  const { createRequire } = await import('node:module')
  const hostReq = createRequire(import.meta.url)
  try {
    ReactMod = hostReq('react')
    ReactDomClient = hostReq('react-dom/client')
    JsdomMod = hostReq('jsdom')
  } catch {
    // Fallback if optional jsdom is unavailable in another environment
  }
  assert.ok(ReactMod && ReactDomClient && JsdomMod, 'React 18 + react-dom/client + jsdom must be available for end-to-end smoke test')

  const dom = new JsdomMod.JSDOM('<!doctype html><html><head></head><body><div id="chat-pane"></div><div id="nt-mount"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    performance: globalThis.performance,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    Node: globalThis.Node,
    HTMLElement: globalThis.HTMLElement,
    Event: globalThis.Event,
    MouseEvent: globalThis.MouseEvent,
    WheelEvent: globalThis.WheelEvent,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }

  let nowMs = 1000
  let rafSeq = 1
  const rafQueue = new Map()
  const flushRafFrames = (steps = 12, stepMs = 40) => {
    for (let s = 0; s < steps; s++) {
      nowMs += stepMs
      const batch = [...rafQueue.entries()]
      rafQueue.clear()
      for (const [, cb] of batch) {
        cb(nowMs)
      }
    }
  }

  let root = null
  try {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    globalThis.window = dom.window
    globalThis.document = dom.window.document
    globalThis.localStorage = dom.window.localStorage
    globalThis.Node = dom.window.Node
    globalThis.HTMLElement = dom.window.HTMLElement
    globalThis.Event = dom.window.Event
    globalThis.MouseEvent = dom.window.MouseEvent
    globalThis.WheelEvent = dom.window.WheelEvent
    globalThis.MutationObserver = dom.window.MutationObserver
    globalThis.ResizeObserver = class {
      observe() {}
      disconnect() {}
    }
    globalThis.performance = { now: () => nowMs }
    globalThis.requestAnimationFrame = (cb) => {
      const id = rafSeq++
      rafQueue.set(id, cb)
      return id
    }
    globalThis.cancelAnimationFrame = (id) => {
      rafQueue.delete(id)
    }
    dom.window.requestAnimationFrame = globalThis.requestAnimationFrame
    dom.window.cancelAnimationFrame = globalThis.cancelAnimationFrame
    Object.defineProperty(dom.window, 'performance', { value: globalThis.performance, configurable: true })

    // Mock fetch for graph & session-tree endpoints
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('dsh-node-tree.graph')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(longGraph), json: async () => longGraph }
      }
      if (u.includes('dsh-node-tree.session-tree')) {
        return { ok: true, status: 200, text: async () => JSON.stringify(longTrees.s_long), json: async () => longTrees.s_long }
      }
      return { ok: false, status: 404, text: async () => '{}', json: async () => ({}) }
    }

    // Build real left-pane chat scroller with 80 messages (each 100px tall)
    const chatPane = dom.window.document.getElementById('chat-pane')
    const scroller = dom.window.document.createElement('div')
    scroller.setAttribute('data-conversation-scroll', '1')
    let chatScrollTop = 0
    Object.defineProperty(scroller, 'scrollTop', {
      get: () => chatScrollTop,
      set: (v) => { chatScrollTop = Number(v) || 0 },
      configurable: true,
    })
    Object.defineProperty(scroller, 'clientHeight', { value: 400, configurable: true })
    Object.defineProperty(scroller, 'scrollHeight', { value: 8000, configurable: true })
    scroller.getBoundingClientRect = () => ({ left: 0, top: 0, right: 500, bottom: 400, width: 500, height: 400 })
    chatPane.appendChild(scroller)

    for (let i = 0; i < 80; i++) {
      const msg = dom.window.document.createElement('div')
      msg.setAttribute('data-placement-id', `p_${i}`)
      msg.setAttribute('data-chat-turn', String(Math.floor(i / 2) + 1))
      msg.textContent = `message ${i}`
      msg.getBoundingClientRect = () => {
        const top = i * 100 - chatScrollTop
        return { left: 0, top, right: 480, bottom: top + 96, width: 480, height: 96 }
      }
      scroller.appendChild(msg)
    }

    // Load client module with REAL React 18!
    let realPlugin = null
    dom.window.__ModuleLoader__ = {
      load(def) {
        realPlugin = def.factory((id) => {
          if (id === 'react') return ReactMod
          throw new Error(`unexpected require: ${id}`)
        })
      },
    }
    const clientCode = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')
    const vmRun = new Function('window', clientCode)
    vmRun(dom.window)
    const RealNodeTreeApp = realPlugin.__testHelpers.NodeTreeApp

    // Ensure canvas getBoundingClientRect returns real dimensions (420x320)
    const origGetRect = dom.window.HTMLElement.prototype.getBoundingClientRect
    dom.window.HTMLElement.prototype.getBoundingClientRect = function patchedRect() {
      if (this.classList && this.classList.contains('nt-canvas')) {
        return { left: 600, top: 40, right: 1020, bottom: 360, width: 420, height: 320 }
      }
      return origGetRect.call(this)
    }

    const mountEl = dom.window.document.getElementById('nt-mount')
    root = ReactDomClient.createRoot(mountEl)
    const { act } = ReactMod

    const readStageCam = () => {
      const stage = mountEl.querySelector('.nt-scene')
      assert.ok(stage, '.nt-scene must exist')
      const tf = stage.style.transform || ''
      const m = tf.match(/translate\(([-\d.]+)px,\s*([-\d.]+)px\)\s*scale\(([-\d.]+)\)/)
      assert.ok(m, `unexpected stage transform: "${tf}"`)
      return { x: Number(m[1]), y: Number(m[2]), zoom: Number(m[3]) }
    }

    await act(async () => {
      root.render(ReactMod.createElement(RealNodeTreeApp, {
        ctx: {},
        sessionId: 's_long',
        useSessions: (sel) => sel({ byId: { s_long: { id: 's_long', cwd: '/tmp/ws-follow', retainedBy: { mainView: 1 } } } }),
      }))
      await Promise.resolve()
      await Promise.resolve()
    })
    await act(async () => {
      flushRafFrames(16, 40)
      await Promise.resolve()
    })

    // Helper: dispatch real left-pane scroll, let React commit viewportState + auto-follow effect, then drive rAF animation to completion
    const scrollChatTo = async (top) => {
      chatScrollTop = top
      await act(async () => {
        scroller.dispatchEvent(new dom.window.Event('scroll', { bubbles: true }))
        flushRafFrames(2, 16)
      })
      await act(async () => {
        flushRafFrames(12, 40)
      })
    }

    // 1. Default auto-follow button is active & persisted on toggle
    const followBtn = mountEl.querySelector('[data-nt-auto-follow-toggle="1"]')
    assert.ok(followBtn, 'auto-follow toggle button must render')
    assert.equal(followBtn.textContent, '跟随', 'auto-follow button copy must be concise')
    assert.equal(followBtn.getAttribute('aria-pressed'), 'true', 'auto-follow must default to enabled')

    // 2. Scroll to middle so hiddenBefore > 0 exposes the rail expand-all button, then expand full 80-step long rail
    await scrollChatTo(4000)
    const expandAllBtn = Array.from(mountEl.querySelectorAll('button')).find((b) => (b.title || '').includes('展开该段全部') || (b.textContent || '').trim() === '展开')
    assert.ok(expandAllBtn, 'rail expand-all button must exist when scrolled inside 80-step session')
    await act(async () => {
      expandAllBtn.click()
    })
    await act(async () => {
      flushRafFrames(6, 40)
    })
    await scrollChatTo(0)

    // 3. Zoom canvas via wheel (simulate user zooming to ~200%+) -> verify auto-follow NEVER alters zoom
    const canvasEl = mountEl.querySelector('.nt-canvas')
    assert.ok(canvasEl, '.nt-canvas must exist')
    await act(async () => {
      for (let k = 0; k < 4; k++) {
        const wheelEv = new dom.window.WheelEvent('wheel', { deltaY: -120, clientX: 810, clientY: 200, bubbles: true, cancelable: true })
        canvasEl.dispatchEvent(wheelEv)
      }
    })
    await act(async () => {
      flushRafFrames(4, 40)
    })
    const camAfterZoom = readStageCam()
    assert.ok(camAfterZoom.zoom > 1.5, `wheel zoom should magnify canvas (got ${camAfterZoom.zoom})`)

    // 4. Scroll left chat far down (to message 60..64) -> camera MUST smoothly pan to follow while strictly keeping zoom!
    await scrollChatTo(6000)
    const camAfterScrollFar = readStageCam()
    assert.ok(Math.abs(camAfterScrollFar.zoom - camAfterZoom.zoom) < 1e-4, `chat scroll MUST preserve zoom (${camAfterZoom.zoom} vs ${camAfterScrollFar.zoom})`)
    assert.ok(Math.abs(camAfterScrollFar.x - camAfterZoom.x) > 30, `far chat scroll must pan camera X to follow viewport band (${camAfterZoom.x} -> ${camAfterScrollFar.x})`)

    // 5. Tiny 10px chat scroll (band stays inside safe zone) -> camera MUST stay rock-steady!
    await scrollChatTo(6010)
    const camAfterTinyScroll = readStageCam()
    assert.ok(Math.abs(camAfterTinyScroll.x - camAfterScrollFar.x) < 1e-3 && Math.abs(camAfterTinyScroll.y - camAfterScrollFar.y) < 1e-3, 'tiny in-safe-zone scroll must NOT jitter camera')

    // 6. Manual right-pane drag pan -> MUST NOT snap back!
    await act(async () => {
      canvasEl.dispatchEvent(new dom.window.MouseEvent('mousedown', { button: 0, clientX: 700, clientY: 120, bubbles: true }))
      dom.window.dispatchEvent(new dom.window.MouseEvent('mousemove', { clientX: 960, clientY: 220, bubbles: true }))
      dom.window.dispatchEvent(new dom.window.MouseEvent('mouseup', { clientX: 960, clientY: 220, bubbles: true }))
    })
    await act(async () => {
      flushRafFrames(12, 40)
    })
    const camAfterDrag = readStageCam()
    assert.ok(Math.abs(camAfterDrag.x - (camAfterTinyScroll.x + 260)) < 2, `manual drag pan must move X by +260px and stay put (got ${camAfterDrag.x})`)
    assert.ok(Math.abs(camAfterDrag.y - (camAfterTinyScroll.y + 100)) < 2, `manual drag pan must move Y by +100px and stay put (got ${camAfterDrag.y})`)

    // 7. Pointer hover over left chat without scrolling -> MUST NOT hijack camera back!
    await act(async () => {
      const msg10 = scroller.querySelector('[data-placement-id="p_10"]')
      msg10.dispatchEvent(new dom.window.Event('pointermove', { bubbles: true }))
      flushRafFrames(4, 16)
    })
    await act(async () => {
      flushRafFrames(10, 40)
    })
    const camAfterHover = readStageCam()
    assert.ok(Math.abs(camAfterHover.x - camAfterDrag.x) < 1e-3 && Math.abs(camAfterHover.y - camAfterDrag.y) < 1e-3, 'left-pane mouse hover must NEVER steal camera back')

    // 8. Another real left-pane scroll -> re-focuses viewport band smoothly while preserving zoom!
    await scrollChatTo(1000)
    const camAfterRefocus = readStageCam()
    assert.ok(Math.abs(camAfterRefocus.zoom - camAfterZoom.zoom) < 1e-4, 're-focus after drag must still preserve zoom')
    assert.ok(Math.abs(camAfterRefocus.y - camAfterDrag.y) > 20 || Math.abs(camAfterRefocus.x - camAfterDrag.x) > 20, 'new real chat scroll must bring viewport band back into view')

    // 9. Turn OFF auto-follow toggle -> persists to localStorage & disables camera movement on chat scroll
    await act(async () => {
      followBtn.click()
    })
    assert.equal(followBtn.getAttribute('aria-pressed'), 'false', 'auto-follow toggle must reflect disabled state')
    assert.equal(dom.window.localStorage.getItem(helpers.AUTO_FOLLOW_STORAGE_KEY), '0', 'auto-follow off state must persist in localStorage')
    const camBeforeDisabledScroll = readStageCam()
    await scrollChatTo(7200)
    const camAfterDisabledScroll = readStageCam()
    assert.ok(
      Math.abs(camAfterDisabledScroll.x - camBeforeDisabledScroll.x) < 1e-3 &&
      Math.abs(camAfterDisabledScroll.y - camBeforeDisabledScroll.y) < 1e-3,
      'scrolling chat with auto-follow OFF must NOT move camera',
    )

    // 10. Clicking 🎯 当前 button still focuses current viewport even while auto-follow is OFF!
    const currentBtn = Array.from(mountEl.querySelectorAll('button')).find((b) => (b.textContent || '').includes('当前'))
    assert.ok(currentBtn, '🎯 当前 button must exist')
    await act(async () => {
      currentBtn.click()
    })
    await act(async () => {
      flushRafFrames(16, 40)
    })
    const camAfterManualCurrent = readStageCam()
    assert.ok(Math.abs(camAfterManualCurrent.x - camAfterDisabledScroll.x) > 20, 'clicking 🎯 当前 must re-focus viewport band even when auto-follow is OFF')

    // 11. Re-enable auto-follow & switch to TB direction -> vertical scroll follows on Y axis without changing zoom!
    await act(async () => {
      followBtn.click()
    })
    await act(async () => {
      flushRafFrames(12, 40)
    })
    assert.equal(dom.window.localStorage.getItem(helpers.AUTO_FOLLOW_STORAGE_KEY), '1', 'auto-follow on state must persist in localStorage')
    const dirBtn = Array.from(mountEl.querySelectorAll('button')).find((b) => b.title === '切换布局方向')
    assert.ok(dirBtn, 'direction toggle button must exist')
    await act(async () => {
      dirBtn.click()
    })
    await act(async () => {
      flushRafFrames(12, 40)
    })
    const camTbZoom = readStageCam()
    await scrollChatTo(200)
    const camTbTop = readStageCam()
    await scrollChatTo(7000)
    const camTbBottom = readStageCam()
    assert.ok(Math.abs(camTbBottom.zoom - camTbZoom.zoom) < 1e-4, 'TB scroll-follow must preserve zoom')
    assert.ok(Math.abs(camTbBottom.y - camTbTop.y) > 20, `TB vertical scroll must pan camera Y (${camTbTop.y} -> ${camTbBottom.y})`)
  } finally {
    if (root) {
      try {
        await ReactMod.act(async () => {
          root.unmount()
        })
      } catch {}
    }
    dom.window.close()
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete globalThis[k]
      else globalThis[k] = v
    }
  }
})

test('24. Turn-57 hover outline frame, proportional triangle (chat + canvas), expanded-group gap immunity & stationary-pointer scroll re-sample', async () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

  // 1. Hover & chat-hover NEVER overwrite semantic block fill colors to solid charcoal black
  const atomPartsSrc = clientSrc.slice(
    clientSrc.indexOf('const renderLeafAtomParts ='),
    clientSrc.indexOf('const renderContextAtom ='),
  )
  assert.equal(atomPartsSrc.includes("var(--nt-tick-hover)"), false, 'hover must NOT paint atom fills solid black')
  assert.equal(atomPartsSrc.includes("var(--nt-viewport-hi)"), false, 'chat hover must NOT paint atom fills solid black')
  const overlaySrc = clientSrc.slice(clientSrc.indexOf('nt-layer-focus-overlay'))
  assert.ok(overlaySrc.includes("'data-hover-frame': '1'"), 'top overlay must draw crisp outline frame around hovered block')
  assert.ok(overlaySrc.includes("buildViewportPointer("), 'top overlay must render proportional triangle pointer for both canvas and chat hover')

  // 2. Expanded-group internal gap snapping & no turn-fallback regression to preceding user message!
  const makeFakeEl = ({ attrs = {}, rect, children = [], text = '' }) => {
    const el = {
      innerText: text,
      textContent: text,
      parentElement: null,
      getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
      hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
      getBoundingClientRect: () => ({
        top: rect.top,
        bottom: rect.bottom,
        left: 0,
        right: 400,
        width: 400,
        height: rect.bottom - rect.top,
      }),
      contains: (other) => other === el || children.some((c) => c === other || c.contains(other)),
      querySelectorAll: (sel) => {
        const out = []
        const walk = (node) => {
          for (const ch of node._children || []) {
            const matchBlock = sel.includes('data-context-block') && ch.hasAttribute('data-context-block')
            const matchCall = sel.includes('data-chat-call-id') && ch.hasAttribute('data-chat-call-id')
            const matchResp = sel.includes('data-chat-group-part="response"') && ch.getAttribute('data-chat-group-part') === 'response'
            if (matchBlock || matchCall || matchResp) out.push(ch)
            walk(ch)
          }
        }
        walk(el)
        return out
      },
      closest: (sel) => {
        let cur = el
        while (cur) {
          if (sel.includes('data-context-block') && cur.hasAttribute('data-context-block')) return cur
          if (sel.includes('data-placement-id') && cur.hasAttribute('data-placement-id')) return cur
          if (sel.includes('data-chat-group-key') && cur.hasAttribute('data-chat-group-key')) return cur
          if (sel.includes('data-chat-turn') && cur.hasAttribute('data-chat-turn')) return cur
          cur = cur.parentElement
        }
        return null
      },
      _children: children,
    }
    for (const ch of children) ch.parentElement = el
    return el
  }

  const childA = makeFakeEl({
    attrs: { 'data-context-block': 'p:p_grp/c:s1', 'data-placement-id': 'p_grp', 'data-chat-turn': '20' },
    rect: { top: 140, bottom: 200 },
    text: 'Tool call A',
  })
  const childB = makeFakeEl({
    attrs: { 'data-context-block': 'p:p_grp/c:s2', 'data-placement-id': 'p_grp', 'data-chat-turn': '20' },
    rect: { top: 212, bottom: 272 },
    text: 'Tool call B',
  })
  const groupContainer = makeFakeEl({
    attrs: { 'data-context-block': 'p:p_grp', 'data-placement-id': 'p_grp', 'data-chat-turn': '20' },
    rect: { top: 100, bottom: 280 },
    children: [childA, childB],
    text: '已完成 2 项',
  })

  // 2a. Pointer in upper half of gap (y=204, closer to childA bottom=200) -> snaps to childA with pointerFrac=1
  const gapNearA = helpers.findDeepestChatDescriptorFromTarget(groupContainer, 204)
  assert.equal(gapNearA.occurrenceKey, 'p:p_grp/c:s1', 'gap closer to childA must resolve to childA')
  assert.equal(gapNearA.pointerFrac, 1, 'gap closer to childA must place triangle at childA end (frac=1)')

  // 2b. Pointer in lower half of gap (y=210, closer to childB top=212) -> snaps to childB with pointerFrac=0
  const gapNearB = helpers.findDeepestChatDescriptorFromTarget(groupContainer, 210)
  assert.equal(gapNearB.occurrenceKey, 'p:p_grp/c:s2', 'gap closer to childB must resolve to childB')
  assert.equal(gapNearB.pointerFrac, 0, 'gap closer to childB must place triangle at childB start (frac=0)')

  // 2c. Pointer inside childA at y=155 (25% down childA [140..200]) -> exact pointerFrac = 0.25
  const insideA = helpers.findDeepestChatDescriptorFromTarget(childA, 155)
  assert.equal(insideA.occurrenceKey, 'p:p_grp/c:s1')
  assert.ok(Math.abs(insideA.pointerFrac - 0.25) < 1e-6, `expected pointerFrac=0.25, got ${insideA.pointerFrac}`)

  // 2d. Pointer on expanded group's own header (y=115, above childA top=140) -> returns group container,
  //     and resolveViewportMatchedNodeId MUST match the expanded group spine (NEVER the preceding Turn 20 user message!)
  const onHeader = helpers.findDeepestChatDescriptorFromTarget(groupContainer, 115)
  assert.equal(onHeader.occurrenceKey, 'p:p_grp', 'header hover above first child should stay on group container')

  const placements = [
    {
      id: 'p_u20', placementId: 'p_u20', nodeId: 'n_u20', parentId: null, childIds: ['p_grp'],
      turn: 20, kind: 'user', type: 'user', title: 'User 20 before group', effectiveTokens: 120,
      isOnActivePath: true, inActiveModelView: true,
    },
    {
      id: 'p_grp', placementId: 'p_grp', nodeId: 'n_grp', parentId: 'p_u20', childIds: ['p_a20'],
      turn: 20, kind: 'container', type: 'container', semanticKind: 'auto-group', containerKind: 'auto-group',
      isGroup: true, isAutoGroup: true, occurrenceKey: 'p:p_grp',
      containerChildren: [
        { key: 'p:p_grp/c:s1', occurrenceKey: 'p:p_grp/c:s1', slotId: 's1', kind: 'tool-pair', title: 'Tool A', effectiveTokens: 300 },
        { key: 'p:p_grp/c:s2', occurrenceKey: 'p:p_grp/c:s2', slotId: 's2', kind: 'tool-pair', title: 'Tool B', effectiveTokens: 300 },
      ],
      title: '已完成 2 项', effectiveTokens: 600,
      isOnActivePath: true, inActiveModelView: true,
    },
    {
      id: 'p_a20', placementId: 'p_a20', nodeId: 'n_a20', parentId: 'p_grp', childIds: [],
      turn: 20, kind: 'assistant', type: 'assistant', title: 'Assistant 20 after group', effectiveTokens: 200,
      isOnActivePath: true, inActiveModelView: true, isCursor: true,
    },
  ]
  const sid = 'sess-gap-test'
  const grpNodeId = `ctx::${sid}::p_grp`
  const graph = {
    workspace: '/tmp/gap-test',
    nodes: [
      { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'gap-test' },
      { id: sid, kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'Gap Test', isMain: true, createdAt: 1 },
    ],
  }
  const treeCache = {
    [sid]: {
      sessionId: sid,
      hasContextTree: true,
      source: 'context-sqlite',
      placements,
      branches: [{ id: 'main', tipPlacementId: 'p_a20', active: true }],
      activeCursorPlacementId: 'p_a20',
    },
  }
  const expandedLayout = helpers.computeTidyTreeLayout(graph, treeCache, { [grpNodeId]: true }, {
    direction: 'lr',
    activeSessionId: sid,
  })
  assert.ok(expandedLayout.groupSpines.some((s) => s.nodeId === grpNodeId), 'expanded layout must emit gold group spine for expanded group')
  const matchedHeaderId = helpers.resolveViewportMatchedNodeId(onHeader, expandedLayout.nodes, sid, expandedLayout)
  assert.equal(matchedHeaderId, grpNodeId, 'hovering expanded group header must match expanded group spine, NEVER preceding user message')
  assert.notEqual(matchedHeaderId, `ctx::${sid}::p_u20`, 'must NEVER falsely highlight preceding user message')
  // Even without layoutOrSpines passed, explicit expanded container placementId must NEVER fall through to preceding user message!
  const matchedNoSpines = helpers.resolveViewportMatchedNodeId(onHeader, expandedLayout.nodes, sid)
  assert.equal(matchedNoSpines, null, 'explicit expanded container descriptor must return null instead of guessing turnMatches[0]')

  // 3. Stationary-pointer scroll & wheel hover re-sampling check (source contract)
  assert.ok(clientSrc.includes("document.addEventListener('wheel', onWheelHoverCapture"), 'must track wheel pointer coords for stationary-mouse hover re-sampling')
  assert.ok(clientSrc.includes('document.elementFromPoint(clientX, clientY)'), 'must re-sample elementFromPoint under stationary pointer on scroll/zoom')
})

test('25. Turn-58 fixes: expanded fold-group spine focus never throws ReferenceError, reverse-chronological default newest sessions, TB vertical CJK+Latin session pills', async () => {
  const helpers = loadClientHelpers()
  const clientSrc = fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8')

  // 1. Regression guard: DEFAULT_TICK_BASE_H must NEVER appear anywhere in client.js
  assert.equal(clientSrc.includes('DEFAULT_TICK_BASE_H'), false, 'undefined DEFAULT_TICK_BASE_H ReferenceError must stay gone')
  // 2. Vertical CJK + Latin typography CSS rules exist
  assert.ok(clientSrc.includes('writing-mode: vertical-rl;'), 'TB vertical session title must use writing-mode: vertical-rl')
  assert.ok(clientSrc.includes('text-orientation: mixed;'), 'TB vertical session title must use text-orientation: mixed for CJK + English compatibility')

  // 3. Reverse-chronological session order + default virtual window shows newest sessions (index 0..7)
  const manySessions = [
    { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'dsh-context-os' },
    ...Array.from({ length: 14 }, (_, i) => ({
      id: `sess-${String(i + 1).padStart(2, '0')}`,
      kind: 'session',
      parentId: 'WORKSPACE_ROOT',
      isMain: true,
      title: i % 2 === 0 ? `会话 ${i + 1} 中文` : `Session ${i + 1} English`,
      createdAt: (i + 1) * 1000,
    })),
  ]
  const revLayout = helpers.computeTidyTreeLayout(
    { workspace: '/tmp/rev-order', nodes: manySessions },
    {},
    {},
    { direction: 'lr', activeSessionId: null },
  )
  const visibleSess = revLayout.nodes
    .filter((n) => n.kind === 'session')
    .sort((a, b) => a.y - b.y)
    .map((n) => n.id)
  assert.equal(visibleSess[0], 'sess-14', 'newest session (sess-14) must appear first at the top')
  assert.equal(visibleSess[1], 'sess-13', 'second newest session (sess-13) must follow')
  assert.ok(!visibleSess.includes('sess-01'), 'oldest session (sess-01) should be paginated below default newest window')

  // 4. Live React 18 + jsdom test: expanding a long fold group (24 items) + clicking/selecting/hovering its gold spine NEVER crashes,
  //    AND switching to TB renders vertical session pills with data-pill-orientation="vertical"!
  const { createRequire } = await import('node:module')
  const hostReq = createRequire(import.meta.url)
  const ReactMod = hostReq('react')
  const ReactDOMClientMod = hostReq('react-dom/client')
  const { JSDOM } = hostReq('jsdom')
  const dom = new JSDOM('<!doctype html><html><body><div id="chat"></div><div id="mount"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: globalThis.navigator,
    Node: globalThis.Node,
    HTMLElement: globalThis.HTMLElement,
    SVGElement: globalThis.SVGElement,
    Event: globalThis.Event,
    MouseEvent: globalThis.MouseEvent,
    requestAnimationFrame: globalThis.requestAnimationFrame,
    cancelAnimationFrame: globalThis.cancelAnimationFrame,
    ResizeObserver: globalThis.ResizeObserver,
    MutationObserver: globalThis.MutationObserver,
    localStorage: globalThis.localStorage,
    IS_REACT_ACT_ENVIRONMENT: globalThis.IS_REACT_ACT_ENVIRONMENT,
  }
  const origFetch = globalThis.fetch
  const pendingRafs = new Set()
  let root = null
  try {
    globalThis.window = dom.window
    globalThis.document = dom.window.document
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
    globalThis.Node = dom.window.Node
    globalThis.HTMLElement = dom.window.HTMLElement
    globalThis.SVGElement = dom.window.SVGElement
    globalThis.Event = dom.window.Event
    globalThis.MouseEvent = dom.window.MouseEvent
    globalThis.localStorage = dom.window.localStorage
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    const origSetTimeout = globalThis.setTimeout
    const trackedTimers = new Set()
    const origClearTimeout = globalThis.clearTimeout
    globalThis.setTimeout = (fn, ms, ...args) => {
      const id = origSetTimeout(() => {
        trackedTimers.delete(id)
        fn(...args)
      }, ms)
      trackedTimers.add(id)
      return id
    }
    globalThis.clearTimeout = (id) => {
      trackedTimers.delete(id)
      return origClearTimeout(id)
    }
    dom.window.setTimeout = globalThis.setTimeout
    dom.window.clearTimeout = globalThis.clearTimeout
    globalThis.requestAnimationFrame = (cb) => {
      const id = globalThis.setTimeout(() => {
        pendingRafs.delete(id)
        cb(Date.now())
      }, 0)
      pendingRafs.add(id)
      return id
    }
    globalThis.cancelAnimationFrame = (id) => {
      pendingRafs.delete(id)
      globalThis.clearTimeout(id)
    }
    dom.window.requestAnimationFrame = globalThis.requestAnimationFrame
    dom.window.cancelAnimationFrame = globalThis.cancelAnimationFrame
    // Helper to restore tracked timers cleanly in finally
    pendingRafs._cleanupTimers = () => {
      for (const id of Array.from(trackedTimers)) origClearTimeout(id)
      trackedTimers.clear()
      globalThis.setTimeout = origSetTimeout
      globalThis.clearTimeout = origClearTimeout
    }
    globalThis.ResizeObserver = class { observe() {} disconnect() {} }
    globalThis.MutationObserver = class { observe() {} disconnect() {} }

    let realPlugin = null
    const sid = 'sess-spine-live'
    dom.window.__ModuleLoader__ = {
      load(def) {
        realPlugin = def.factory((id) => {
          if (id === 'react') return ReactMod
          throw new Error(`unexpected require: ${id}`)
        })
      },
    }
    new Function('window', clientSrc)(dom.window)
    const RealNodeTreeApp = realPlugin.__testHelpers.NodeTreeApp

    const longKids = Array.from({ length: 24 }, (_, i) => ({
      key: `p:p_big/c:k${i}`,
      occurrenceKey: `p:p_big/c:k${i}`,
      slotId: `k${i}`,
      kind: 'tool-pair',
      title: `Tool ${i + 1}`,
      effectiveTokens: 400,
      totalTokens: 400,
    }))
    const treeResp = {
      sessionId: sid,
      hasContextTree: true,
      source: 'context-sqlite',
      activeCursorPlacementId: 'p_a',
      placements: [
        { id: 'p_u', placementId: 'p_u', nodeId: 'n_u', parentId: null, childIds: ['p_big'], turn: 1, kind: 'user', title: 'Hi', effectiveTokens: 100, isOnActivePath: true, inActiveModelView: true, createdAt: 1000 },
        { id: 'p_big', placementId: 'p_big', nodeId: 'n_big', parentId: 'p_u', childIds: ['p_a'], turn: 1, kind: 'container', semanticKind: 'fold-group', containerKind: 'group', isGroup: true, memberCount: 24, containerChildren: longKids, title: '超长折叠组 24 项', effectiveTokens: 9600, isOnActivePath: true, inActiveModelView: true, createdAt: 2000 },
        { id: 'p_a', placementId: 'p_a', nodeId: 'n_a', parentId: 'p_big', childIds: [], turn: 1, kind: 'assistant', title: 'Done', effectiveTokens: 200, isOnActivePath: true, inActiveModelView: true, isCursor: true, createdAt: 3000 },
      ],
    }
    const graphResp = {
      workspace: '/tmp/live-spine-ws',
      nodes: [
        { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'live-spine-ws' },
        { id: sid, kind: 'session', parentId: 'WORKSPACE_ROOT', isMain: true, title: '5 拾页 / ACP Test', createdAt: 2000 },
      ],
      stats: { total: 1 },
    }
    globalThis.fetch = async (url) => {
      const payload = String(url).includes('session-tree') ? treeResp : graphResp
      return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
    }

    // Mount a fake chat block in viewport so clicking the fold block toggles it open in-place
    const chatBlock = dom.window.document.createElement('div')
    chatBlock.setAttribute('data-context-block', 'p:p_big')
    chatBlock.setAttribute('data-placement-id', 'p_big')
    chatBlock.getBoundingClientRect = () => ({ top: 100, bottom: 200, left: 0, right: 400, width: 400, height: 100 })
    dom.window.document.getElementById('chat').appendChild(chatBlock)

    const mountEl = dom.window.document.getElementById('mount')
    root = ReactDOMClientMod.createRoot(mountEl)
    await ReactMod.act(async () => {
      root.render(ReactMod.createElement(RealNodeTreeApp, {
        ctx: {},
        sessionId: sid,
        useSessions: (sel) => sel({ byId: { [sid]: { id: sid, cwd: '/tmp/live-spine-ws', retainedBy: { mainView: 1 } } } }),
      }))
      await new Promise((r) => setTimeout(r, 60))
    })

    // Single-click selects the collapsed fold group block without expanding; double-click expands into gold spine!
    const foldEl = mountEl.querySelector('[data-group-block="1"]')
    assert.ok(foldEl, 'collapsed 24-item fold group block must render')
    await ReactMod.act(async () => {
      foldEl.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.equal(mountEl.querySelector('[data-group-spine-hit]'), null, 'single-click on fold block must select only without expanding')
    assert.ok(mountEl.querySelector('[data-selection-frame="1"]'), 'single-click on fold block must render crisp selection frame')
    await ReactMod.act(async () => {
      foldEl.dispatchEvent(new dom.window.MouseEvent('dblclick', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 40))
    })
    const spineHit = mountEl.querySelector('[data-group-spine-hit]')
    assert.ok(spineHit, 'double-clicking in-viewport fold block must expand into gold spine without crashing!')

    // Hover the expanded gold spine -> triggers resolveFocusBoxForId(spine.nodeId) + Layer 6 frame & triangle!
    await ReactMod.act(async () => {
      spineHit.dispatchEvent(new dom.window.MouseEvent('mouseover', { bubbles: true }))
      await new Promise((r) => setTimeout(r, 20))
    })
    assert.ok(mountEl.querySelector('[data-hover-frame="1"]'), 'expanded spine focus frame must render cleanly without ReferenceError')
    assert.equal(mountEl.querySelector('[data-selected-ring="1"]'), null, 'must never leave legacy blue data-selected-ring behind')

    // Switch to TB mode -> session capsule becomes vertical (CJK upright + English rotated)!
    const dirBtn = Array.from(mountEl.querySelectorAll('button')).find((b) => b.title === '切换布局方向')
    assert.ok(dirBtn, 'direction toggle button must exist')
    await ReactMod.act(async () => {
      dirBtn.click()
      await new Promise((r) => setTimeout(r, 40))
    })
    const vPill = mountEl.querySelector('[data-pill-orientation="vertical"]')
    assert.ok(vPill, 'TB mode must render session capsules with data-pill-orientation="vertical"')
  } finally {
    globalThis.fetch = origFetch
    if (root) {
      try {
        await ReactMod.act(async () => { root.unmount() })
      } catch {}
    }
    if (typeof pendingRafs._cleanupTimers === 'function') pendingRafs._cleanupTimers()
    dom.window.close()
    for (const [k, v] of Object.entries(prevGlobals)) {
      if (v === undefined) delete globalThis[k]
      else if (k === 'navigator') Object.defineProperty(globalThis, 'navigator', { value: v, configurable: true })
      else globalThis[k] = v
    }
  }
})

test('26. Turn-59 fixes: tooltip triangle/baseline clearance (TB+LR), zero click selection ring, ACP sidecar+reasoning & tool-call/tool-result split + rate semantics', async () => {
  const helpers = loadClientHelpers()

  // 1. Tooltip positioning NEVER covers left baseline / ▸ triangle in TB, or below baseline / ▲ triangle in LR
  //    a) TB normal case: prefers RIGHT of boxRight
  const tbRight = helpers.computeTooltipPosition({
    boxLeft: 200,
    boxRight: 236,
    boxTop: 180,
    boxBottom: 210,
    canvasW: 800,
    canvasH: 520,
    tipW: 274,
    estTipH: 128,
    layoutDir: 'tb',
    zoom: 1,
  })
  assert.equal(tbRight.placement, 'right', 'TB tooltip must prefer placing to the RIGHT of boxRight')
  assert.ok(tbRight.style.left >= 236 + 14, `TB right tooltip (${tbRight.style.left}) must clear boxRight + 14`)

  //    b) TB left fallback when near right edge: leaves >= 26px clearance to the LEFT of boxLeft
  const tbLeft = helpers.computeTooltipPosition({
    boxLeft: 620,
    boxRight: 656,
    boxTop: 180,
    boxBottom: 210,
    canvasW: 800,
    canvasH: 520,
    tipW: 274,
    estTipH: 128,
    layoutDir: 'tb',
    zoom: 1,
  })
  assert.equal(tbLeft.placement, 'left', 'TB tooltip near right edge must fall back to LEFT')
  assert.ok(
    tbLeft.style.left + 274 <= 620 - 26,
    `TB left fallback right edge (${tbLeft.style.left + 274}) must stay >= 26px left of boxLeft (620) to keep ▸ uncovered`,
  )

  //    c) LR normal case: prefers BELOW boxBottom (clears ▲ pointer and leaves parent rail / upward spawn curves / upward bars unobstructed)
  const lrBelow = helpers.computeTooltipPosition({
    boxLeft: 300,
    boxRight: 330,
    boxTop: 120,
    boxBottom: 156,
    canvasW: 800,
    canvasH: 520,
    tipW: 274,
    estTipH: 128,
    layoutDir: 'lr',
    zoom: 1,
  })
  assert.equal(lrBelow.placement, 'below', 'LR tooltip must prefer placing BELOW boxBottom')
  assert.ok(
    lrBelow.style.top >= 156 + 26,
    `LR below tooltip (${lrBelow.style.top}) must clear >= 26px below boxBottom (156) to keep ▲ uncovered`,
  )

  //    d) LR above fallback when near bottom edge: leaves >= 14px clearance ABOVE boxTop
  const lrAbove = helpers.computeTooltipPosition({
    boxLeft: 300,
    boxRight: 330,
    boxTop: 420,
    boxBottom: 456,
    canvasW: 800,
    canvasH: 520,
    tipW: 274,
    estTipH: 128,
    layoutDir: 'lr',
    zoom: 1,
  })
  assert.equal(lrAbove.placement, 'above', 'LR tooltip near bottom edge must fall back ABOVE')
  assert.ok(lrAbove.style.top <= 420 - 14, `LR above fallback (${lrAbove.style.top}) must sit >= 14px above boxTop (420)`)

  // 2. ACP session log with reasoning blocks + temp read-only sidecar.sqlite activity_journal
  clearGraphCaches()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-t26-'))
  try {
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const sidecarPath = path.join(tmpDir, 'sidecar.sqlite')
    const t0 = 1_790_000_000_000
    const sid = 'session-acp-test-26'

    const events = [
      { type: 'session', version: 4, id: sid, createdAt: t0, cwd: '/tmp/acp-t26' },
      { type: 'turn/start', time: t0 + 100, data: { turn: 1 } },
      {
        type: 'user/message',
        time: t0 + 200,
        data: { id: 'anchor-u1', source: { kind: 'user' }, content: [{ type: 'text', text: 'Inspect the config file' }] },
      },
      {
        type: 'assistant/message',
        time: t0 + 8200,
        data: {
          turn: 1,
          step: 1,
          message: {
            id: 'a-acp-1',
            role: 'assistant',
            content: [
              { type: 'reasoning', text: 'I should read package.json first and verify the scripts.' },
              { type: 'reasoning', text: 'The scripts look consistent; now summarize findings.' },
              { type: 'text', text: 'Checked package.json and all scripts look healthy.' },
            ],
          },
        },
      },
      { type: 'turn/end', time: t0 + 8300, data: { turn: 1 } },
    ]
    fs.writeFileSync(logPath, zlib.zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')))

    const sdb = new DatabaseSync(sidecarPath)
    sdb.exec(`
      CREATE TABLE activity_journal (
        dsh_session_id TEXT,
        activity_id TEXT,
        owner_dsh_session_id TEXT,
        prompt_anchor_message_id TEXT,
        activity_seq INTEGER,
        revision_seq INTEGER,
        time INTEGER,
        kind TEXT,
        status TEXT,
        presentation TEXT,
        raw_detail TEXT,
        raw_detail_ref TEXT,
        display_detail TEXT,
        content_index INTEGER
      );
    `)
    const insAct = sdb.prepare(`
      INSERT INTO activity_journal
      (dsh_session_id, activity_id, owner_dsh_session_id, prompt_anchor_message_id, activity_seq, revision_seq, time, kind, status, raw_detail, display_detail)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    insAct.run(
      sid,
      'anchor-u1:tool:call_acp_read_1',
      sid,
      'anchor-u1',
      1,
      1,
      t0 + 2200, // 2000ms after user message -> model generation time for tool-call!
      'tool',
      'running',
      JSON.stringify({ toolKind: 'read', toolName: 'read_file', rawInput: { Path: '/tmp/acp-t26/package.json' } }),
      null,
    )
    insAct.run(
      sid,
      'anchor-u1:tool:call_acp_read_1',
      sid,
      'anchor-u1',
      1,
      2,
      t0 + 4200, // 2000ms tool execution time!
      'tool',
      'completed',
      JSON.stringify({ toolKind: 'read', toolName: 'read_file', rawInput: { Path: '/tmp/acp-t26/package.json' }, rawOutput: '{"name":"demo"}' }),
      null,
    )
    insAct.run(
      sid,
      'anchor-u1:part:call_acp_read_1:0:content',
      sid,
      'anchor-u1',
      2,
      3,
      t0 + 4210,
      'other',
      'completed',
      JSON.stringify({ content: { text: '{"name":"demo","scripts":{"test":"node --test"}}' } }),
      null,
    )
    sdb.close()

    const acpTree = parseSessionLogAsTree(logPath, sid, { acpSidecarPath: sidecarPath })
    assert.equal(acpTree.summary.autoGroupCount, 1, 'ACP turn with sidecar tools + reasoning must emit process auto-group')
    const procP = acpTree.placements.find((p) => p.isAutoGroup)
    assert.ok(procP, 'process auto-group placement must exist')
    const kinds = procP.containerChildren.map((c) => c.kind)
    assert.deepEqual(kinds, ['tool-call', 'tool-result', 'reasoning', 'reasoning'], 'process group must emit tool-call, tool-result, and reasoning blocks in order')

    const tcChild = procP.containerChildren[0]
    const trChild = procP.containerChildren[1]
    assert.equal(tcChild.callId, 'call_acp_read_1')
    assert.equal(trChild.callId, 'call_acp_read_1')
    assert.equal(tcChild.durationMs, 2000, `tool-call generation durationMs should be 2000ms, got ${tcChild.durationMs}`)
    assert.equal(trChild.durationMs, 2010, `tool-result execution durationMs should be 2010ms, got ${trChild.durationMs}`)
    assert.ok(tcChild.effectiveTokens > 0 && trChild.effectiveTokens > 0)

    // 3. context.sqlite tool-pair + .tool.json split with exact token conservation!
    const ctxDir = path.join(tmpDir, 'ctx-ws')
    fs.mkdirSync(path.join(ctxDir, 'nodes'), { recursive: true })
    const toolBody = {
      call: { callId: 'call_ctx_1', name: 'grep', arguments: JSON.stringify({ path: '/tmp/repo', pattern: 'renderHoverTooltip' }) },
      result: { callId: 'call_ctx_1', name: 'grep', content: 'client.js:11312: const renderHoverTooltip = () => {\n'.repeat(12) },
    }
    const toolBodyStr = JSON.stringify(toolBody)
    fs.writeFileSync(path.join(ctxDir, 'nodes', 'n_tp1.tool.json'), toolBodyStr, 'utf8')

    const ctxDbPath = path.join(ctxDir, 'context.sqlite')
    const cdb = new DatabaseSync(ctxDbPath)
    cdb.exec(`
      CREATE TABLE workspace_meta (id TEXT PRIMARY KEY, active_cursor_json TEXT, revision INTEGER, project_root TEXT, title TEXT);
      CREATE TABLE nodes (id TEXT PRIMARY KEY, kind TEXT, title TEXT, inline_text TEXT, body_file TEXT, pinned INTEGER, auto_group_json TEXT, compression_json TEXT, has_children_array INTEGER, created_at INTEGER, updated_at INTEGER);
      CREATE TABLE node_body_files (node_id TEXT PRIMARY KEY, body_file TEXT, kind TEXT, byte_size INTEGER);
      CREATE TABLE container_children (container_id TEXT, position INTEGER, child_id TEXT, slot_id TEXT);
      CREATE TABLE placements (id TEXT PRIMARY KEY, node_id TEXT, parent_id TEXT, slot_id TEXT, omitted INTEGER, label TEXT, created_at INTEGER);
      CREATE TABLE branch_heads (tip_placement_id TEXT PRIMARY KEY, updated_at INTEGER);
    `)
    cdb.prepare('INSERT INTO workspace_meta VALUES (?, ?, ?, ?, ?)').run('ws', JSON.stringify({ kind: 'placement', placementId: 'p_ag' }), 1, '/tmp/repo', 'test')
    cdb.prepare('INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('n_ag', 'container', '过程组', '', null, 0, JSON.stringify({ kind: 'turn-process', turn: 1 }), null, 1, t0 + 100, t0 + 100)
    cdb.prepare('INSERT INTO nodes VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run('n_tp1', 'tool-pair', 'grep', '', 'nodes/n_tp1.tool.json', 0, null, null, 0, t0 + 200, t0 + 200)
    cdb.prepare('INSERT INTO node_body_files VALUES (?, ?, ?, ?)').run('n_tp1', 'nodes/n_tp1.tool.json', 'tool-pair', Buffer.byteLength(toolBodyStr, 'utf8'))
    cdb.prepare('INSERT INTO container_children VALUES (?, ?, ?, ?)').run('n_ag', 0, 'n_tp1', 's_tp1')
    cdb.prepare('INSERT INTO placements VALUES (?, ?, ?, ?, ?, ?, ?)').run('p_ag', 'n_ag', null, 'p1', 0, null, t0 + 100)
    cdb.prepare('INSERT INTO branch_heads VALUES (?, ?)').run('p_ag', t0 + 100)
    cdb.close()

    const expectedTotalTokens = Math.max(1, Math.round(Buffer.byteLength(toolBodyStr, 'utf8') / 3.5))
    const ctxTree = parseContextSqliteFile(ctxDbPath, 'ctx-split-test')
    const agKids = ctxTree.placements[0].containerChildren
    assert.deepEqual(agKids.map((c) => c.kind), ['tool-call', 'tool-result'], 'context.sqlite tool-pair with .tool.json must split into tool-call + tool-result')
    assert.equal(agKids[0].callId, 'call_ctx_1')
    assert.equal(agKids[1].callId, 'call_ctx_1')
    assert.equal(
      agKids[0].effectiveTokens + agKids[1].effectiveTokens,
      expectedTotalTokens,
      'tool-call + tool-result effectiveTokens must strictly conserve original tool-pair tokens',
    )
    assert.equal(ctxTree.placements[0].effectiveTokens, expectedTotalTokens, 'container effectiveTokens must remain conserved')

    // 4. Rate semantics & palette for tool-call (model-generated, timed & rated) vs tool-result (non-model, 0-baseline)
    assert.equal(helpers.isLlmGenerationKind('tool-call'), true, 'tool-call must be recognized as model-generated')
    assert.equal(helpers.isLlmGenerationKind('tool-result'), false, 'tool-result must remain non-model')
    assert.equal(helpers.isLlmGenerationKind('reasoning'), true, 'reasoning must be recognized as model-generated')

    const callMeta = helpers.contextKindMeta('tool-call')
    const resMeta = helpers.contextKindMeta('tool-result')
    assert.equal(callMeta.label, '工具输入')
    assert.equal(resMeta.label, '工具返回')
    assert.notEqual(callMeta.accent, resMeta.accent, 'tool-call and tool-result must have distinct visual accents')

    const ratePlacements = [
      { id: 'u1', parentId: null, kind: 'user', turn: 1, createdAt: t0, effectiveTokens: 50, totalTokens: 50 },
      {
        id: 'ag1', parentId: 'u1', kind: 'container', semanticKind: 'auto-group', containerKind: 'auto-group',
        isGroup: true, isAutoGroup: true, turn: 1, createdAt: t0 + 1000, durationMs: 6000,
        effectiveTokens: 5200, totalTokens: 5200,
        containerChildren: [
          { key: 'p:ag1/tool_0/call', placementId: 'ag1', callId: 'c1', kind: 'tool-call', effectiveTokens: 200, totalTokens: 200, createdAt: t0 + 2000, durationMs: 2000 }, // 100 tok/s
          { key: 'p:ag1/tool_0/result', placementId: 'ag1', callId: 'c1', kind: 'tool-result', effectiveTokens: 5000, totalTokens: 5000, createdAt: t0 + 6000, durationMs: 4000 }, // non-model -> 0-line
        ],
      },
      { id: 'a1', parentId: 'ag1', kind: 'assistant', turn: 1, createdAt: t0 + 11000, durationMs: 5000, effectiveTokens: 1000, totalTokens: 1000, isCursor: true }, // 200 tok/s
    ]

    const timing = helpers.derivePlacementTimingMap(ratePlacements)
    const tcTiming = timing.byChildKey.get('p:ag1/tool_0/call')
    const trTiming = timing.byChildKey.get('p:ag1/tool_0/result')
    const agTiming = timing.byPlacementId.get('ag1')
    assert.equal(tcTiming.isNonModelStep, false, 'tool-call must be a model-generated step')
    assert.equal(tcTiming.rateTokPerSec, 100, 'tool-call 200 tok / 2s must compute 100 tok/s')
    assert.equal(trTiming.isNonModelStep, true, 'tool-result must be a non-model step')
    assert.equal(trTiming.rateTokPerSec, null, 'tool-result must NOT emit fake tok/s')
    assert.ok(
      agTiming.rateTokPerSec > 30 && agTiming.rateTokPerSec < 40,
      `group rate must only count tool-call LLM tokens (200 tok / 6s ≈ 33.3), never tool-result 5000 tok (got ${agTiming.rateTokPerSec})`,
    )

    const rateGraph = {
      workspace: '/tmp/ws-t26',
      nodes: [
        { id: 'WORKSPACE_ROOT', kind: 'workspace', title: 'ws-t26' },
        { id: 's26', kind: 'session', parentId: 'WORKSPACE_ROOT', title: 'S26', isMain: true, createdAt: t0 },
      ],
    }
    const rateLayout = helpers.computeTidyTreeLayout(
      rateGraph,
      { s26: { sessionId: 's26', hasContextTree: true, placements: ratePlacements, activeCursorPlacementId: 'a1' } },
      { 'ctx::s26::ag1': true },
      { direction: 'lr', activeSessionId: 's26', disableRailWindow: true, tokenHeight: { enabled: true, mode: 'rate', scale: 'linear' } },
    )
    const callNode = rateLayout.nodes.find((n) => n.kind === 'container-child' && n.item?.kind === 'tool-call')
    const resultNode = rateLayout.nodes.find((n) => n.kind === 'container-child' && n.item?.kind === 'tool-result')
    assert.ok(callNode && resultNode, 'expanded auto-group must render both tool-call and tool-result bars')
    assert.ok(callNode.valSpan > 0, `tool-call must rise above 0-baseline in Rate mode (got valSpan=${callNode.valSpan})`)
    assert.equal(resultNode.valSpan, 0, `tool-result must sit flush on 0-baseline in Rate mode (got valSpan=${resultNode.valSpan})`)
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})

test('27. Parallel tool-call batch timing allocation & zero 20ms dispatch-gap spike', () => {
  clearGraphCaches()
  const helpers = loadClientHelpers()
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-batch-timing-'))
  try {
    const sid = 'session-batch-timing'
    const anchor = 'u-anchor-batch'
    const t0 = 1797960181258
    const logPath = path.join(tmpDir, 'session.v4.jsonl.zstd')
    const events = [
      { type: 'session', version: 4, id: sid, createdAt: t0 - 1000, cwd: '/tmp/ws-batch' },
      { type: 'turn/start', time: t0 - 50, data: { turn: 1 } },
      { type: 'user/message', time: t0, data: { id: anchor, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'run parallel tools' }] } },
      { type: 'assistant/message', time: t0 + 48000, data: { turn: 1, step: 1, message: { id: 'a-batch', role: 'assistant', content: [{ type: 'text', text: 'all done' }] } } },
      { type: 'turn/end', time: t0 + 48010, data: { turn: 1 } },
    ]
    fs.writeFileSync(logPath, zlib.zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n', 'utf8')))

    const sidecarPath = path.join(tmpDir, 'sidecar.sqlite')
    const sdb = new DatabaseSync(sidecarPath)
    sdb.exec(`
      CREATE TABLE activity_journal (
        dsh_session_id TEXT, activity_id TEXT, owner_dsh_session_id TEXT,
        prompt_anchor_message_id TEXT, activity_seq INTEGER, revision_seq INTEGER,
        time INTEGER, kind TEXT, status TEXT, presentation TEXT,
        raw_detail TEXT, raw_detail_ref TEXT, display_detail TEXT, content_index INTEGER
      );
    `)
    const ins = sdb.prepare(
      'INSERT INTO activity_journal VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, 0)',
    )
    // Batch 1: bash (+27355ms..+27534ms) + invoke_subagent (+27554ms, only 20ms after bash output!)
    const bigPrompt = '请为右侧工作区节点树插件修复并行批量工具调用耗时分摊 '.repeat(60)
    ins.run(sid, `${anchor}:tool:c_bash`, sid, anchor, 1, 1, t0 + 27355, 'tool', 'running', 'bash', JSON.stringify({ toolName: 'bash', rawInput: { CommandLine: 'git status -sb' } }))
    ins.run(sid, `${anchor}:tool:c_bash`, sid, anchor, 1, 2, t0 + 27533, 'tool', 'completed', 'bash', JSON.stringify({ toolName: 'bash', rawInput: { CommandLine: 'git status -sb' } }))
    ins.run(sid, `${anchor}:part:c_bash:0:content`, sid, anchor, 2, 3, t0 + 27534, 'other', 'completed', 'Tool output', JSON.stringify({ content: { text: 'clean' } }))
    ins.run(sid, `${anchor}:tool:c_sub`, sid, anchor, 3, 4, t0 + 27554, 'tool', 'running', 'invoke_subagent', JSON.stringify({ toolName: 'invoke_subagent', rawInput: { Prompt: bigPrompt } }))
    ins.run(sid, `${anchor}:tool:c_sub`, sid, anchor, 3, 5, t0 + 27736, 'tool', 'completed', 'invoke_subagent', JSON.stringify({ toolName: 'invoke_subagent', rawInput: { Prompt: bigPrompt } }))
    // Batch 2: sequential read 15s after Batch 1 finished (+42736ms)
    ins.run(sid, `${anchor}:tool:c_read`, sid, anchor, 4, 6, t0 + 42736, 'tool', 'running', 'read', JSON.stringify({ toolName: 'read', rawInput: { Path: '/tmp/foo.js' } }))
    ins.run(sid, `${anchor}:tool:c_read`, sid, anchor, 4, 7, t0 + 42836, 'tool', 'completed', 'read', JSON.stringify({ toolName: 'read', rawInput: { Path: '/tmp/foo.js' } }))
    sdb.close()

    const parsed = parseSessionLogAsTree(logPath, sid, { refresh: true, acpSidecarPath: sidecarPath })
    const ag = parsed.placements.find((p) => p.isAutoGroup)
    assert.ok(ag, 'auto-group must be emitted')
    const calls = ag.containerChildren.filter((c) => c.kind === 'tool-call')
    assert.equal(calls.length, 3, 'all 3 tool-call inputs must be present')
    const bashCall = calls.find((c) => c.callId === 'c_bash')
    const subCall = calls.find((c) => c.callId === 'c_sub')
    const readCall = calls.find((c) => c.callId === 'c_read')

    // Batch 1 total gen duration = 27355ms, split proportionally by tokens between bash & invoke_subagent
    const batch1DurSum = (bashCall.durationMs || 0) + (subCall.durationMs || 0)
    assert.ok(Math.abs(batch1DurSum - 27355) <= 2, `Batch 1 durations must conserve 27355ms (got ${bashCall.durationMs} + ${subCall.durationMs} = ${batch1DurSum})`)
    assert.ok(subCall.durationMs > 20000, `heavy invoke_subagent in Batch 1 must get >20s share, NOT 20ms (got ${subCall.durationMs}ms)`)
    const bashRate = bashCall.effectiveTokens / (bashCall.durationMs / 1000)
    const subRate = subCall.effectiveTokens / (subCall.durationMs / 1000)
    assert.ok(Math.abs(bashRate - subRate) < 2, `parallel Batch 1 calls must share true batch rate (bash=${bashRate.toFixed(1)}, sub=${subRate.toFixed(1)})`)
    assert.ok(subRate < 200, `invoke_subagent rate must be realistic (<200 tok/s), NOT 18820 tok/s (got ${subRate.toFixed(1)})`)

    // Batch 2 starts 15000ms after Batch 1's maxEndMs (t0 + 27736 -> t0 + 42736)
    assert.equal(readCall.durationMs, 15000, `sequential Batch 2 must measure from prev batch maxEndMs (got ${readCall.durationMs}ms)`)

    // Client fallback guard: even if a tool-call explicitly has durationMs=null and createdAt 20ms after prev tool-result,
    // client derivePlacementTimingMap must NEVER fabricate a 20ms / 18820 tok/s spike!
    const timing = helpers.derivePlacementTimingMap([
      { id: 'u1', parentId: null, kind: 'user', createdAt: t0, effectiveTokens: 10, totalTokens: 10 },
      {
        id: 'ag1', parentId: 'u1', kind: 'container', semanticKind: 'auto-group', containerKind: 'auto-group',
        isGroup: true, isAutoGroup: true, createdAt: t0 + 27355, durationMs: 400, effectiveTokens: 1000, totalTokens: 1000,
        containerChildren: [
          { key: 'p:ag1/t0/res', placementId: 'ag1', kind: 'tool-result', effectiveTokens: 50, totalTokens: 50, createdAt: t0 + 27534, durationMs: 178 },
          { key: 'p:ag1/t1/call', placementId: 'ag1', kind: 'tool-call', effectiveTokens: 941, totalTokens: 941, createdAt: t0 + 27554, durationMs: null },
        ],
      },
    ])
    const t1Entry = timing.byChildKey.get('p:ag1/t1/call')
    assert.equal(t1Entry.durationMs, null, 'client must never fabricate 20ms fallback duration for tool-call')
    assert.equal(t1Entry.rateTokPerSec, null, 'client must never fabricate 18820 tok/s spike when tool-call durationMs is null')
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
