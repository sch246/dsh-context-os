import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { it } from 'node:test'
import { makeActiveViewCacheKey } from '../src/active-view.ts'
import YAML from 'yaml'
import {
  CONTEXT_GRAPH_VERSION,
  ContextValidationError,
  ContextWorkspaceStore,
  SQLITE_DB_FILENAME,
  SqliteContextBackend,
  validateWorkspaceGraph,
  type ContextNodeMeta,
  type ContextWorkspaceGraph,
} from '../src/index.ts'

const timestamps = { createdAt: 1, updatedAt: 1 }
const compression = { summarySlotId: 'c1', frozenSlotIds: ['c2', 'c4'] }
const children = ['summary', 'inner', 'visible', 'frozenTail']
const childSlotIds = ['c1', 'c2', 'c3', 'c4']
const texts = new Map([
  ['summary', { text: 'outer summary marker' }],
  ['innerSummary', { text: 'inner summary marker' }],
  ['frozenOriginal', { text: 'original nested marker' }],
  ['visible', { text: 'visible pinned marker' }],
  ['frozenTail', { text: 'original tail marker' }],
])

function createGraph(): ContextWorkspaceGraph {
  const textNodes = [...texts.keys()].map((id): [string, ContextNodeMeta] => [id, {
    id,
    kind: id === 'summary' || id === 'innerSummary' ? 'context' : 'user',
    title: id,
    bodyFile: `nodes/${id}.md`,
    ...timestamps,
  }])
  return {
    id: 'frozen-workspace',
    title: 'Frozen workspace',
    version: CONTEXT_GRAPH_VERSION,
    revision: 1,
    nextSlotSeq: 10,
    activeCursor: { kind: 'placement', placementId: 'p' },
    placements: { p: { id: 'p', nodeId: 'group', parentId: null, slotId: 'c7', createdAt: 1 } },
    slices: { saved: { id: 'saved', title: 'Saved group', nodeIds: ['group'], itemSlotIds: ['c8'], ...timestamps } },
    nodes: {
      ...Object.fromEntries(textNodes),
      group: {
        id: 'group', kind: 'container', title: 'Group', children: [...children], childSlotIds: [...childSlotIds],
        compression: structuredClone(compression), ...timestamps,
      },
      inner: {
        id: 'inner', kind: 'container', title: 'Inner group', children: ['innerSummary', 'frozenOriginal'],
        childSlotIds: ['c5', 'c6'], compression: { summarySlotId: 'c5', frozenSlotIds: ['c6'] }, ...timestamps,
      },
    },
  }
}

function temporaryWorkspace(t: { after(fn: () => void): void }): string {
  const dir = mkdtempSync(join(tmpdir(), 'context-os-frozen-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

it('round-trips nested frozen groups and loads only effective bodies for placements and slices', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  SqliteContextBackend.create(dir, graph, texts).close()

  const reopened = SqliteContextBackend.open(dir)
  try {
    assert.deepEqual(reopened.loadGraph(), graph)
    assert.deepEqual(reopened.getNodeMeta('group'), graph.nodes.group)
    assert.deepEqual(reopened.getNodeMeta('inner'), graph.nodes.inner)
    assert.deepEqual(YAML.parse(reopened.exportYaml()), graph)
    assert.deepEqual(reopened.readNodeBody('frozenOriginal'), texts.get('frozenOriginal'))

    for (const cursor of [graph.activeCursor, { kind: 'slice' as const, sliceId: 'saved' }]) {
      const reads: string[] = []
      const result = reopened.materialize({ cursor, onBodyFileRead: (id) => reads.push(id) })
      assert.deepEqual(reads, ['summary', 'visible'])
      const messages = JSON.stringify(result.messages)
      assert.match(messages, /outer summary marker/)
      assert.match(messages, /visible pinned marker/)
      assert.doesNotMatch(messages, /inner summary marker|original nested marker|original tail marker/)
      assert.deepEqual(reopened.search('original nested marker', { scope: 'active', cursor }), [])
      const allHits = reopened.search('original nested marker', { scope: 'all', cursor })
      assert.equal(allHits.length, 1)
      assert.equal(allHits[0]!.inActiveView, false)
      assert.deepEqual(allHits[0]!.occurrences, [{ placementId: 'p', omitted: false, frozen: true }])
      assert.deepEqual(allHits[0]!.sliceIds, ['saved'])
      assert.deepEqual(allHits[0]!.frozenSliceIds, ['saved'])
      const [visible] = reopened.search('visible pinned marker', { scope: 'active', cursor })
      assert.equal(visible?.occurrences[0]?.frozen, undefined)
      assert.equal(visible?.frozenSliceIds, undefined)
    }
  } finally {
    reopened.close()
  }
})

it('adds the v4 column to a v3 workspace without rewriting graph data or body files', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  delete graph.nodes.group!.compression
  delete graph.nodes.inner!.compression
  SqliteContextBackend.create(dir, graph, texts).close()

  const raw = new DatabaseSync(join(dir, SQLITE_DB_FILENAME))
  try {
    raw.exec(`ALTER TABLE nodes DROP COLUMN compression_json;
              UPDATE workspace_meta SET schema_version = 3;`)
  } finally {
    raw.close()
  }

  for (let i = 0; i < 2; i += 1) {
    const backend = SqliteContextBackend.open(dir)
    try {
      assert.deepEqual(backend.loadGraph(), graph)
      assert.deepEqual(backend.getNodeMeta('group')!.children, children)
      assert.deepEqual(backend.readNodeBody('frozenOriginal'), texts.get('frozenOriginal'))
    } finally {
      backend.close()
    }
  }

  const readOnly = new DatabaseSync(join(dir, SQLITE_DB_FILENAME), { readOnly: true })
  try {
    assert.equal(readOnly.prepare('SELECT schema_version FROM workspace_meta').get()!.schema_version, 4)
  } finally {
    readOnly.close()
  }
})

it('rejects v3 legacy fold data before changing the schema, body files, or database', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  delete graph.nodes.group!.compression
  delete graph.nodes.inner!.compression
  const backend = SqliteContextBackend.create(dir, graph, texts)
  const bodyPath = backend.getNodeFilePath('frozenTail')!
  backend.closeForPublish()

  const dbPath = join(dir, SQLITE_DB_FILENAME)
  const raw = new DatabaseSync(dbPath)
  try {
    raw.exec(`ALTER TABLE nodes DROP COLUMN compression_json;
              UPDATE workspace_meta SET schema_version = 3;
              INSERT INTO folds (id, summary_node_id, commit_tip_placement_id, sources_json, created_at, updated_at)
              VALUES ('old-fold', 'summary', 'p', '[]', 1, 1);`)
  } finally {
    raw.close()
  }

  const oldDatabase = readFileSync(dbPath)
  const oldBody = readFileSync(bodyPath)
  const oldEntries = readdirSync(dir)
  assert.throws(() => SqliteContextBackend.open(dir), /Legacy fold\/view data requires offline conversion/)
  assert.deepEqual(readFileSync(dbPath), oldDatabase)
  assert.deepEqual(readFileSync(bodyPath), oldBody)
  assert.deepEqual(readdirSync(dir), oldEntries)
})

it('allows empty legacy view metadata and replaces an obsolete derived active view cache', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  SqliteContextBackend.create(dir, graph, texts).close()
  const raw = new DatabaseSync(join(dir, SQLITE_DB_FILENAME))
  const cacheKey = makeActiveViewCacheKey(graph.activeCursor)
  try {
    raw.prepare('UPDATE workspace_meta SET active_cursor_json = ?').run(JSON.stringify({
      ...graph.activeCursor, viewVersionId: null,
    }))
    raw.exec("INSERT INTO branch_heads (tip_placement_id, view_version_id, updated_at) VALUES ('p', NULL, 1)")
    raw.prepare("UPDATE active_view_cache SET entry_kind = 'fold' WHERE cache_key = ?").run(cacheKey)
  } finally {
    raw.close()
  }

  const backend = SqliteContextBackend.open(dir)
  try {
    assert.deepEqual(backend.getActiveCursor(), graph.activeCursor)
    assert.deepEqual(backend.loadGraph(), graph)
    assert.deepEqual(backend.getCompiledActiveView().entries.map((entry) => entry.kind), ['placement'])
    assert.match(JSON.stringify(backend.materialize().messages), /outer summary marker/)
  } finally {
    backend.close()
  }
})

it('rejects invalid compression metadata before a SQLite commit', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  const backend = SqliteContextBackend.create(dir, graph, texts)
  try {
    const invalid: Array<[(next: ContextWorkspaceGraph) => void, RegExp]> = [
      [(next) => { next.nodes.visible!.compression = compression }, /non-container/],
      [(next) => { next.nodes.group!.compression = null! }, /must be an object/],
      [(next) => { next.nodes.group!.compression!.summarySlotId = 'c3' }, /first child slot/],
      [(next) => { next.nodes.summary!.kind = 'user' }, /reference a context node/],
      [(next) => { next.nodes.group!.compression!.frozenSlotIds = ['c1'] }, /cannot freeze its summary slot/],
      [(next) => { next.nodes.group!.compression!.frozenSlotIds = ['c2', 'c2'] }, /duplicate frozenSlotId/],
      [(next) => { next.nodes.group!.compression!.frozenSlotIds = ['c6'] }, /direct child slot/],
      [(next) => { next.nodes.group!.compression!.frozenSlotIds = [] }, /non-empty array/],
      [(next) => { delete next.nodes.group!.childSlotIds }, /first child slot/],
    ]
    for (const [mutate, expectedIssue] of invalid) {
      const next = structuredClone(graph)
      next.revision = 2
      mutate(next)
      assert.throws(() => validateWorkspaceGraph(next), expectedIssue)
      assert.throws(() => backend.commitGraph(graph, next, texts), ContextValidationError)
      assert.equal(backend.getRevision(), 1)
    }
    assert.deepEqual(backend.loadGraph(), graph)
  } finally {
    backend.close()
  }
})

it('refuses to absorb a changed body underneath a frozen child slot', (t) => {
  const dir = temporaryWorkspace(t)
  const backend = SqliteContextBackend.create(dir, createGraph(), texts)
  try {
    // The inner summary's own slot is effective inside the inner group. It is frozen by the outer group.
    const id = 'innerSummary'
    const record = backend.getBodyFileRecord(id)
    writeFileSync(backend.getNodeFilePath(id)!, 'changed snapshot marker')
    for (const syncExternal of [false, true]) {
      assert.throws(() => backend.readNodeBody(id, { syncExternal }), /Frozen node "innerSummary"/)
    }
    assert.throws(() => backend.syncBodyFile(id), /Frozen node "innerSummary"/)
    assert.throws(() => backend.syncNodeBodyFiles([id]), /Frozen node "innerSummary"/)
    assert.deepEqual(backend.reconcileAllBodyFiles({ skipCorrupt: true }).skippedCorrupt?.map((b) => b.nodeId), [id])
    assert.deepEqual(backend.getBodyFileRecord(id), record)
    assert.equal(backend.search('changed snapshot marker').length, 0)
    assert.equal(backend.search('inner summary marker').length, 1)
    assert.doesNotThrow(() => backend.materialize())
  } finally {
    backend.close()
  }
})

it('rejects decompression of a changed snapshot on cold open and allows retry after repair', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  graph.slices = {}
  const backend = SqliteContextBackend.create(dir, graph, texts)
  const snapshotPath = backend.getNodeFilePath('frozenTail')!
  backend.close()
  writeFileSync(snapshotPath, 'changed tail marker')

  const store = ContextWorkspaceStore.open(dir)
  try {
    const decompress = () => store.applyOp({ type: 'group.decompress', placementId: 'p' })
    assert.throws(decompress, /Frozen node "frozenTail"/)
    assert.equal(store.getRevision(), graph.revision)
    assert.deepEqual(store.getNodeMeta('group')!.compression, compression)
    writeFileSync(snapshotPath, texts.get('frozenTail')!.text)
    assert.doesNotThrow(decompress)
    assert.match(JSON.stringify(store.materialize().messages), /original tail marker/)
  } finally {
    store.close()
  }
})

it('persists decompression and restores the edited summary and frozen slots on undo', (t) => {
  const dir = temporaryWorkspace(t)
  const graph = createGraph()
  graph.slices = {}
  const editedTexts = new Map(texts).set('summary', { text: 'edited outer summary marker' })
  SqliteContextBackend.create(dir, graph, editedTexts).close()

  const store = ContextWorkspaceStore.open(dir)
  try {
    store.applyOps([{ type: 'group.decompress', placementId: 'p' }])
    const restored = store.getGraph()
    const group = restored.nodes[restored.placements.p!.nodeId]!
    assert.equal(group.compression, undefined)
    assert.deepEqual(group.children, ['inner', 'visible', 'frozenTail'])
    assert.deepEqual(group.childSlotIds, ['c2', 'c3', 'c4'])
    const persisted = SqliteContextBackend.open(dir)
    try {
      assert.deepEqual(persisted.getNodeMeta(group.id), group)
      const messages = JSON.stringify(persisted.materialize().messages)
      assert.match(messages, /inner summary marker.*visible pinned marker.*original tail marker/)
      assert.doesNotMatch(messages, /edited outer summary marker|original nested marker/)
    } finally {
      persisted.close()
    }
    assert.equal(store.undo(), true)
  } finally {
    store.close()
  }

  const reopened = SqliteContextBackend.open(dir)
  try {
    assert.deepEqual(reopened.getNodeMeta('group')!.compression, compression)
    assert.deepEqual(reopened.getNodeMeta('group')!.children, children)
    assert.deepEqual(reopened.readNodeBody('summary'), editedTexts.get('summary'))
    assert.deepEqual(reopened.readNodeBody('frozenOriginal'), texts.get('frozenOriginal'))
  } finally {
    reopened.close()
  }
})
