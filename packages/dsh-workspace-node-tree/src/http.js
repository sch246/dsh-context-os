import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { listWorkspaces, scanWorkspace, sessionTree } from './graph.js'

function readService(ctx, name) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    try {
      const v = ctx.get(name)
      if (v !== undefined) return v
    } catch {}
  }
  try {
    return ctx[name]
  } catch {
    return undefined
  }
}

function listAgentsFromService(agents) {
  if (!agents) return []
  if (Array.isArray(agents)) return agents
  if (typeof agents.list === 'function') {
    try {
      const res = agents.list()
      if (res && typeof res[Symbol.iterator] === 'function') return [...res]
    } catch (err) {
      console.warn('[dsh-workspace-node-tree] agents.list() failed:', err)
    }
  }
  if (agents instanceof Map || agents instanceof Set) return [...agents.values()]
  if (typeof agents.values === 'function') {
    try {
      return [...agents.values()]
    } catch (err) {
      console.warn('[dsh-workspace-node-tree] agents.values() failed:', err)
    }
  }
  if (typeof agents[Symbol.iterator] === 'function') {
    try {
      return [...agents]
    } catch (err) {
      console.warn('[dsh-workspace-node-tree] iterating agents failed:', err)
    }
  }
  return []
}

function extractAgentSessionId(agentOrPayload) {
  if (!agentOrPayload || typeof agentOrPayload !== 'object') return null
  const agent = agentOrPayload.agent && typeof agentOrPayload.agent === 'object' ? agentOrPayload.agent : agentOrPayload
  const sid =
    agent?.session?.id ??
    agent?.session?.header?.id ??
    agent?.sessionId ??
    agentOrPayload.sessionId ??
    null
  return typeof sid === 'string' && sid.trim() ? sid.trim() : null
}

function isAgentRunningStatus(agentOrPayload, statusArg) {
  const explicit =
    typeof statusArg === 'string'
      ? statusArg
      : typeof agentOrPayload?.status === 'string'
        ? agentOrPayload.status
        : typeof agentOrPayload?.state === 'string'
          ? agentOrPayload.state
          : typeof agentOrPayload?.phase === 'string'
            ? agentOrPayload.phase
            : null
  if (explicit != null) return explicit === 'running'
  const agent = agentOrPayload?.agent && typeof agentOrPayload.agent === 'object' ? agentOrPayload.agent : agentOrPayload
  if (!agent || typeof agent !== 'object') return false
  if (typeof agent.status === 'string') return agent.status === 'running'
  if (typeof agent.state === 'string') return agent.state === 'running'
  if (typeof agent.phase === 'string') return agent.phase === 'running'
  return agent.running === true
}

export function createRunningSessionObserver({ ctx = null, rootCtx = null } = {}) {
  const runningSessionIds = new Set()
  const activeAgents = new Set()
  const suppressedAgents = new Set()
  const eventDisposers = []
  let sawAgentsAtSync = false

  const getAgentsService = () => readService(ctx, 'agents') || readService(rootCtx, 'agents') || null

  const unwrapAgent = (payload) =>
    payload && typeof payload === 'object' && payload.agent && typeof payload.agent === 'object'
      ? payload.agent
      : payload && typeof payload === 'object'
        ? payload
        : null

  const syncFromAgents = () => {
    const agents = getAgentsService()
    if (!agents) return false
    sawAgentsAtSync = true
    const current = listAgentsFromService(agents)
    const currentSet = new Set(current)
    // Prune suppressed instances that the registry has finished removing so memory stays bounded,
    // while continuing to ignore any stopped/disposed instance still lingering in `agents.list()`.
    for (const inst of suppressedAgents) {
      if (!currentSet.has(inst)) suppressedAgents.delete(inst)
    }
    runningSessionIds.clear()
    activeAgents.clear()
    for (const agent of current) {
      if (suppressedAgents.has(agent)) continue
      const sid = extractAgentSessionId(agent)
      if (sid && isAgentRunningStatus(agent)) {
        activeAgents.add(agent)
        runningSessionIds.add(sid)
      }
    }
    return true
  }

  const hasOtherRunningAgent = (sid) => {
    const agents = getAgentsService()
    if (agents) {
      const current = listAgentsFromService(agents)
      const currentSet = new Set(current)
      for (const inst of suppressedAgents) {
        if (!currentSet.has(inst)) suppressedAgents.delete(inst)
      }
      for (const agent of current) {
        if (suppressedAgents.has(agent)) continue
        if (extractAgentSessionId(agent) === sid && isAgentRunningStatus(agent)) {
          return true
        }
      }
      return false
    }
    for (const agent of activeAgents) {
      if (suppressedAgents.has(agent)) continue
      if (extractAgentSessionId(agent) === sid) return true
    }
    return false
  }

  const handleUpsert = (payload, statusArg) => {
    const sid = extractAgentSessionId(payload)
    if (!sid) {
      syncFromAgents()
      return
    }
    const agentObj = unwrapAgent(payload)
    if (isAgentRunningStatus(payload, statusArg)) {
      if (agentObj) {
        suppressedAgents.delete(agentObj)
        activeAgents.add(agentObj)
      }
      runningSessionIds.add(sid)
    } else {
      if (agentObj) {
        activeAgents.delete(agentObj)
        suppressedAgents.add(agentObj)
      }
      if (hasOtherRunningAgent(sid)) {
        runningSessionIds.add(sid)
      } else {
        runningSessionIds.delete(sid)
      }
    }
  }

  const handleDisposed = (payload) => {
    const sid = extractAgentSessionId(payload)
    if (!sid) {
      syncFromAgents()
      return
    }
    const agentObj = unwrapAgent(payload)
    // Remember the disposed instance until it leaves `agents.list()` (or resumes running),
    // so interleaved stops across multiple agents of the same session never leave stale `running`.
    if (agentObj) {
      activeAgents.delete(agentObj)
      suppressedAgents.add(agentObj)
    }
    if (hasOtherRunningAgent(sid)) {
      runningSessionIds.add(sid)
    } else {
      runningSessionIds.delete(sid)
    }
  }

  syncFromAgents()

  const targets = []
  for (const c of [ctx, rootCtx]) {
    if (c && typeof c.on === 'function' && !targets.includes(c)) {
      targets.push(c)
    }
  }
  // Subscribe to primary event emitter (rootCtx if distinct, else ctx) to avoid duplicate triggers on shared Cordis bus
  const emitter = targets.length > 0 ? targets[targets.length - 1] : null
  if (emitter) {
    for (const [evt, fn] of [
      ['agent/created', handleUpsert],
      ['agent/status', handleUpsert],
      ['agent/disposed', handleDisposed],
    ]) {
      try {
        const d = emitter.on(evt, fn)
        if (typeof d === 'function') eventDisposers.push(d)
      } catch (err) {
        console.warn(`[dsh-workspace-node-tree] failed to subscribe to ${evt}:`, err)
      }
    }
  }

  return {
    runningSessionIds,
    sync: syncFromAgents,
    getRunningSessionIds() {
      if (!sawAgentsAtSync && getAgentsService()) {
        syncFromAgents()
      }
      return [...runningSessionIds].sort()
    },
    dispose() {
      for (const d of eventDisposers.reverse()) {
        try {
          if (typeof d === 'function') d()
        } catch (err) {
          console.warn('[dsh-workspace-node-tree] observer disposer failed:', err)
        }
      }
      eventDisposers.length = 0
      activeAgents.clear()
      suppressedAgents.clear()
      runningSessionIds.clear()
    },
  }
}

export function decorateGraphWithRunningState(baseGraph, runningIds, memo = null) {
  if (!baseGraph || !baseGraph.ok) return baseGraph
  const list = Array.isArray(runningIds) ? runningIds : []
  const key = list.join('\u0001')
  if (memo) {
    const hit = memo.get(baseGraph)
    if (hit && hit.key === key) return hit.value
  }
  const runningSet = new Set(list)
  const nodes = Array.isArray(baseGraph.nodes)
    ? baseGraph.nodes.map((n) => (n && n.kind === 'session' ? { ...n, isRunning: runningSet.has(n.id) } : n))
    : baseGraph.nodes
  const value = {
    ...baseGraph,
    runningSessionIds: list,
    nodes,
  }
  if (memo) memo.set(baseGraph, { key, value })
  return value
}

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

export function registerNodeTreeRoutes(connection, { ctx = null, rootCtx = null, observer = null } = {}) {
  const disposers = []
  const runningObserver = observer || createRunningSessionObserver({ ctx, rootCtx })
  const ownsObserver = !observer
  const graphRunningMemo = new WeakMap()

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

  const handleGraph = (url) => {
    const workspace = url.searchParams.get('workspace') || ''
    const activeSessionId = url.searchParams.get('activeSessionId') || null
    const refreshParam = url.searchParams.get('refresh')
    const refresh = refreshParam === '1' || refreshParam === 'true'
    const baseGraph = scanWorkspace(workspace || null, {
      activeSessionId,
      refresh,
      ctx,
      rootCtx,
    })
    return decorateGraphWithRunningState(baseGraph, runningObserver.getRunningSessionIds(), graphRunningMemo)
  }

  mount('/api/dsh-node-tree.graph', handleGraph)
  mount('/api/dsh-workspace-node-tree/graph', handleGraph)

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
    if (ownsObserver) {
      try {
        runningObserver.dispose()
      } catch {}
    }
    for (const d of disposers.reverse()) {
      try {
        if (typeof d === 'function') d()
      } catch {}
    }
  }
}
