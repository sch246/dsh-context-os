import { listWorkspaces, scanWorkspace, sessionTree } from './graph.js'

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })

export function registerNodeTreeRoutes(connection, { ctx = null, rootCtx = null } = {}) {
  const disposers = []

  const mount = (route, handler) => {
    const dispose = connection.fetch.register({
      path: route,
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (req) => {
        try {
          const url = new URL(req.url, 'http://localhost')
          const result = await handler(url)
          return json(result, 200)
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
