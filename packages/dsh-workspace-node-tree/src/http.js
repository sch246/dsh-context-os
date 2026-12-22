import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { listWorkspaces, scanWorkspace, sessionTree } from './graph.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })

// The UI materializes its selected branch locally. Keep occurrence identities,
// previews and timing intact, but don't ship a second traversal of that branch.
// ?full=1 exposes the complete diagnostic shape used by the JS API.
function wireChild(child) {
  const { stats, children, ...item } = child
  if (children?.length) item.children = children.map(wireChild)
  if (!child.containerKind) {
    for (const field of ['containerKind', 'autoGroup', 'compression', 'summaryChild',
      'memberCount', 'frozenCount', 'retainedCount', 'deepFrozenCount', 'hasPinnedDescendant']) {
      if (!item[field]) delete item[field]
    }
  }
  return item
}

function wireTree({ materialization, placements, ...tree }) {
  return { ...tree, placements: placements.map(({ subtreeStats, containerChildren, ...item }) => ({
    ...item, containerChildren: containerChildren?.map(wireChild),
  })) }
}

function acceptsGzip(value) {
  return value.split(',').some(part => {
    const match = /^\s*gzip\s*(?:;\s*q\s*=\s*(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(part)
    return match && (match[1] === undefined || Number(match[1]) > 0)
  })
}

// Weak validators identify the same JSON across identity and gzip encodings.
// Cache only the latest few serialized representations per route, independent
// of arbitrary query strings. The graph layer revalidates disk dependencies on
// every call (also refresh=1), returning stable identities for unchanged data.
function respond(cache, req, url, result) {
  if (!result.ok) return json(result)
  const source = result.placements || result.workspaces || result
  const compact = result.placements && url.searchParams.get('full') !== '1'
  const serialize = () => Buffer.from(JSON.stringify(compact ? wireTree(result) : result))
  let entry = cache.validators.get(source)
  if (!entry || entry.compact !== compact || entry.sid !== result.sessionId) {
    const bytes = serialize()
    const digest = createHash('sha256').update(bytes).digest('base64url')
    entry = { bytes, compact, sid: result.sessionId, etag: `W/"${digest}"` }
    cache.validators.set(source, entry)
    // Preserve the cheap conditional path even after evicting large bodies.
    if (bytes.length <= 4 * 1024 * 1024) {
      cache.bodies.push(entry)
      if (cache.bodies.length > 6) {
        const evicted = cache.bodies.shift()
        evicted.bytes = evicted.gzip = null
      }
    } else {
      entry.bytes = null
      return send(entry, req, bytes)
    }
  }
  return send(entry, req, entry.bytes || serialize)
}

function send(entry, req, payload) {
  const headers = { etag: entry.etag, 'cache-control': 'no-cache', vary: 'Accept-Encoding' }
  const header = name => req.headers?.get?.(name) ?? req.headers?.[name] ?? ''
  const matches = header('if-none-match').split(',').some(tag => {
    const value = tag.trim()
    return value === '*' || value === entry.etag || value === entry.etag.slice(2)
  })
  if (matches) return new Response(null, { status: 304, headers })
  headers['content-type'] = 'application/json; charset=utf-8'
  let body = typeof payload === 'function' ? payload() : payload
  if (body.length > 4096 && acceptsGzip(header('accept-encoding'))) {
    headers['content-encoding'] = 'gzip'
    body = entry.gzip || gzipSync(body, { level: 1 })
    if (entry.bytes) entry.gzip = body
  }
  return new Response(body, { headers })
}

export function registerNodeTreeRoutes(connection, { ctx = null, rootCtx = null } = {}) {
  const disposers = []

  const mount = (route, handler) => {
    const cache = { validators: new WeakMap(), bodies: [] }
    const dispose = connection.fetch.register({
      path: route,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (req) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          return respond(cache, req, url, handler(url))
        } catch (err) {
          return json(
            {
              ok: false,
              error: err instanceof Error ? err.message : String(err),
            },
            500,
          )
        }
      },
    })
    disposers.push(dispose)
  }

  mount('/api/dsh-node-tree.workspaces', (url) => {
    const refreshParam = url.searchParams.get('refresh')
    const refresh = refreshParam === '1' || refreshParam === 'true'
    const workspaces = listWorkspaces({ ctx, rootCtx, refresh })
    return {
      ok: true,
      workspaces,
    }
  })

  mount('/api/dsh-node-tree.graph', (url) => {
    const workspace = url.searchParams.get('workspace') || ''
    const activeSessionId = url.searchParams.get('activeSessionId') || null
    const refreshParam = url.searchParams.get('refresh')
    const refresh = refreshParam === '1' || refreshParam === 'true'
    return scanWorkspace(workspace || null, {
      activeSessionId,
      refresh,
      ctx,
      rootCtx,
    })
  })

  mount('/api/dsh-node-tree.session-tree', (url) => {
    const sessionId = url.searchParams.get('sessionId') || ''
    const refreshParam = url.searchParams.get('refresh')
    const refresh = refreshParam === '1' || refreshParam === 'true'
    if (!sessionId.trim()) {
      return {
        ok: false,
        error: 'Missing sessionId parameter',
        sessionId: '',
        hasContextTree: false,
        activeCursorPlacementId: null,
        placements: [],
      }
    }
    return sessionTree(sessionId, { refresh })
  })

  return () => {
    for (const d of disposers.reverse()) {
      try {
        if (typeof d === 'function') d()
      } catch {}
    }
  }
}
