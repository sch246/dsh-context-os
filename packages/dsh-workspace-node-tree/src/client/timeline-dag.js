// O(V + E) Critical-Path DAG Barrier Solver for Parent/Child Timeline Rails.
//
// Core invariants (mathematically enforced on every accepted edge):
//   1. Causal monotonicity (ZERO backwards arrows, ZERO artificial gap truncation):
//      - spawn:  child_first.start >= parent[spawnPid].end (or >= 0 when spawnClippedBefore)
//      - out:    child[recvPid].start >= parent[sendPid].end
//      - in:     parent[recvPid].start >= child[sendPid].end
//      - return: parent[returnPid].start >= child_rail.end
//      - Contradictory/cyclic inputs are explicitly reported via `rejectedBarrierIds`
//        and `rejectedReturnChildIds` so callers NEVER render rejected edges as backwards arrows.
//   2. Straight 1-to-1 vertical barriers (dx === 0 / dy === 0):
//      - Every globally 1-to-1 accepted comm barrier aligns sender.end === receiver.start
//        via a shared barrier vertex + ALAP-bounded right-flush.
//      - Broadcast senders (1-to-many) or senders that also spawn another child
//        NEVER break causality on any outgoing edge: every right-flush is clamped
//        by `min_{(u,v,w) in E} (dist[v] - w)`.
//   3. Critical-path tightness (Zero unexplained global dead zones):
//      - Longest-path topological DP places every vertex at its earliest causally
//        valid coordinate, so at every moment along the critical path at least one
//        active rail is working (no unexplained global dead zone across all rails).
//        Note: a local pair of rails (e.g., parent + child A) may legitimately wait
//        together while a third parallel rail B is actively executing a causal prerequisite.
//   4. True O(V + E) fast path + cycle-safe fallback:
//      - Acyclic graphs (99.99% of inputs) run in a single O(V + E) Kahn pass with
//        zero DFS calls. Malformed/cyclic logs trigger an incremental cycle-safe
//        fallback prioritizing exact comm causal edges over coarse return edges
//        and optional 1-to-1 alignment edges.

function addEdge(adj, indeg, u, v, weight) {
  let list = adj.get(u)
  if (!list) {
    list = []
    adj.set(u, list)
  }
  list.push({ to: v, weight })
  indeg.set(v, (indeg.get(v) || 0) + 1)
}

function canReach(adj, start, target) {
  if (start === target) return true
  const visited = new Set([start])
  const stack = [start]
  while (stack.length > 0) {
    const cur = stack.pop()
    const edges = adj.get(cur)
    if (!edges) continue
    for (let i = 0; i < edges.length; i++) {
      const nxt = edges[i].to
      if (nxt === target) return true
      if (!visited.has(nxt)) {
        visited.add(nxt)
        stack.push(nxt)
      }
    }
  }
  return false
}

function addSafeEdge(adj, indeg, u, v, weight) {
  if (u === v) return false
  if (canReach(adj, v, u)) return false
  addEdge(adj, indeg, u, v, weight)
  return true
}

function runTopoLongestPath(nodes, adj, indeg) {
  const deg = new Map(indeg)
  const dist = new Map()
  const queue = []
  let head = 0

  for (let i = 0; i < nodes.length; i++) {
    const id = nodes[i]
    dist.set(id, 0)
    if ((deg.get(id) || 0) === 0) queue.push(id)
  }

  let visitedCount = 0
  while (head < queue.length) {
    const u = queue[head++]
    visitedCount++
    const du = dist.get(u) || 0
    const edges = adj.get(u)
    if (!edges) continue
    for (let i = 0; i < edges.length; i++) {
      const { to, weight } = edges[i]
      const cand = du + weight
      if (cand > (dist.get(to) || 0)) {
        dist.set(to, cand)
      }
      const nextDeg = (deg.get(to) || 0) - 1
      deg.set(to, nextDeg)
      if (nextDeg === 0) queue.push(to)
    }
  }

  return { dist, complete: visitedCount === nodes.length }
}

/**
 * Solve barrier-aligned coordinates & wait-gaps for a parent rail and its mounted children.
 */
export function solveTimelineBarrierGaps({
  parentOrder = [],
  parentSpanById = new Map(),
  itemGap = 1,
  children = [],
  barriers = [],
} = {}) {
  const parentWaitGaps = new Map()
  const childWaitGapsById = new Map()
  const parentCoords = new Map()
  const childCoordsById = new Map()
  const barrierPositions = new Map()
  const acceptedBarrierIds = new Set()
  const rejectedBarrierIds = new Set()
  const acceptedReturnChildIds = new Set()
  const rejectedReturnChildIds = new Set()

  if (!Array.isArray(parentOrder) || parentOrder.length === 0) {
    return {
      parentWaitGaps,
      childWaitGapsById,
      parentCoords,
      childCoordsById,
      barrierPositions,
      acceptedBarrierIds,
      rejectedBarrierIds,
      acceptedReturnChildIds,
      rejectedReturnChildIds,
    }
  }

  const gap = Math.max(0, Number(itemGap) || 0)
  const pNode = (pid) => `P:${pid}`
  const cNode = (cid, pid) => `C:${cid}:${pid}`
  const cStartNode = (cid) => `CS:${cid}`
  const cEndNode = (cid) => `CE:${cid}`

  const parentIndexById = new Map()
  for (let i = 0; i < parentOrder.length; i++) {
    parentIndexById.set(String(parentOrder[i]), i)
  }

  // Register valid mounted children & collect spawn/return metadata
  const childInfoById = new Map()
  const spawnPidSet = new Set()
  const parentIncomingGlobalClaims = new Map()

  for (let i = 0; i < children.length; i++) {
    const ch = children[i]
    if (!ch || !ch.childId) continue
    const cid = String(ch.childId)
    const rawSpawnPid = ch.spawnPid ? String(ch.spawnPid) : null
    const hasVisibleSpawn = Boolean(rawSpawnPid && parentIndexById.has(rawSpawnPid))
    const spawnClippedBefore = Boolean(!hasVisibleSpawn && ch.spawnClippedBefore)
    if (!hasVisibleSpawn && !spawnClippedBefore) continue

    const spawnPid = hasVisibleSpawn ? rawSpawnPid : null
    if (spawnPid) spawnPidSet.add(spawnPid)
    const order = Array.isArray(ch.order) ? ch.order.map(String) : []
    const spanById = ch.spanById instanceof Map ? ch.spanById : new Map()
    const minPreGapById = ch.minPreGapById instanceof Map ? ch.minPreGapById : null
    const naturalFromOrder = order.reduce(
      (acc, pid, idx) =>
        acc +
        (Number(spanById.get(pid)) || 0) +
        (idx > 0 ? gap : 0) +
        Math.max(0, Number(minPreGapById?.get(pid)) || 0),
      0,
    )
    const totalNaturalSpan = Math.max(0, Number(ch.totalNaturalSpan) || 0, naturalFromOrder)

    const childIndexById = new Map()
    for (let j = 0; j < order.length; j++) {
      childIndexById.set(order[j], j)
    }

    const returnPid = ch.returnPid ? String(ch.returnPid) : null
    const spawnIdx = spawnPid ? parentIndexById.get(spawnPid) : -1
    const validReturn =
      returnPid &&
      returnPid !== spawnPid &&
      parentIndexById.has(returnPid) &&
      parentIndexById.get(returnPid) > spawnIdx
        ? returnPid
        : null

    if (validReturn) {
      parentIncomingGlobalClaims.set(validReturn, (parentIncomingGlobalClaims.get(validReturn) || 0) + 1)
    }

    childInfoById.set(cid, {
      childId: cid,
      spawnPid,
      spawnClippedBefore,
      spawnIdx,
      returnPid: validReturn,
      order,
      spanById,
      minPreGapById,
      childIndexById,
      totalNaturalSpan,
    })
  }

  // Filter & classify valid comm barriers with GLOBAL sender/receiver claim counts
  const validBarriers = []
  const parentSenderGlobalClaims = new Map()
  const childSenderGlobalClaims = new Map()
  const childIncomingGlobalClaims = new Map()

  for (let i = 0; i < barriers.length; i++) {
    const b = barriers[i]
    if (!b || (b.kind !== 'out' && b.kind !== 'in')) continue
    const cid = String(b.childId || '')
    const cinfo = childInfoById.get(cid)
    const pPid = String(b.parentPid || '')
    const rawId = b.id ? String(b.id) : `bar::${cid}::${b.kind}::${pPid}::${b.childPid || i}`
    if (!cinfo || !parentIndexById.has(pPid)) {
      rejectedBarrierIds.add(rawId)
      continue
    }
    const pIdx = parentIndexById.get(pPid)
    const spawnIdx = cinfo.spawnIdx
    if (b.kind === 'in' && pIdx <= spawnIdx) {
      rejectedBarrierIds.add(rawId)
      continue
    }
    if (b.kind === 'out' && pIdx < spawnIdx) {
      rejectedBarrierIds.add(rawId)
      continue
    }

    const cPid = b.childPid && cinfo.childIndexById.has(String(b.childPid)) ? String(b.childPid) : null
    const isDescendant = Boolean(b.isDescendant)
    if (b.kind === 'out' && !cPid && cinfo.order.length > 0 && !isDescendant) {
      rejectedBarrierIds.add(rawId)
      continue
    }
    const item = {
      id: rawId,
      kind: b.kind,
      childId: cid,
      parentPid: pPid,
      childPid: cPid,
      isDescendant,
      isExactChildAtom: Boolean(b.isExactChildAtom !== false && cPid && !isDescendant),
      childNaturalOffset: Math.max(0, Number(b.childNaturalOffset) || 0),
    }
    validBarriers.push(item)

    if (item.kind === 'in') {
      parentIncomingGlobalClaims.set(pPid, (parentIncomingGlobalClaims.get(pPid) || 0) + 1)
      if (cPid) {
        const ck = `${cid}::${cPid}`
        childSenderGlobalClaims.set(ck, (childSenderGlobalClaims.get(ck) || 0) + 1)
      }
    } else {
      parentSenderGlobalClaims.set(pPid, (parentSenderGlobalClaims.get(pPid) || 0) + 1)
      if (cPid) {
        const ck = `${cid}::${cPid}`
        childIncomingGlobalClaims.set(ck, (childIncomingGlobalClaims.get(ck) || 0) + 1)
      }
    }
  }

  // Helper that builds the graph either in fast O(V + E) mode (safeMode=false)
  // or incremental cycle-breaking mode (safeMode=true, only used if a cycle is detected).
  const buildGraph = (safeMode) => {
    const nodes = []
    const adj = new Map()
    const indeg = new Map()
    const registerNode = (id) => {
      if (!indeg.has(id)) {
        indeg.set(id, 0)
        nodes.push(id)
      }
      return id
    }
    const pushEdge = (u, v, w) => {
      if (safeMode) return addSafeEdge(adj, indeg, u, v, w)
      if (u === v) return false
      addEdge(adj, indeg, u, v, w)
      return true
    }

    // 1. Structural parent chain (guaranteed acyclic)
    for (let i = 0; i < parentOrder.length; i++) {
      const pid = String(parentOrder[i])
      registerNode(pNode(pid))
      if (i > 0) {
        const prevPid = String(parentOrder[i - 1])
        const prevSpan = Math.max(0, Number(parentSpanById.get(prevPid)) || 0)
        addEdge(adj, indeg, pNode(prevPid), pNode(pid), prevSpan + gap)
      }
    }

    // 2. Structural child chains + spawn edges (guaranteed acyclic)
    for (const cinfo of childInfoById.values()) {
      const cid = cinfo.childId
      const cs = registerNode(cStartNode(cid))
      const ce = registerNode(cEndNode(cid))
      if (cinfo.spawnPid) {
        const spawnSpan = Math.max(0, Number(parentSpanById.get(cinfo.spawnPid)) || 0)
        addEdge(adj, indeg, pNode(cinfo.spawnPid), cs, spawnSpan)
      }

      const { order, spanById, minPreGapById, totalNaturalSpan } = cinfo
      if (order.length > 0) {
        for (let i = 0; i < order.length; i++) {
          const cpid = order[i]
          const preGap = Math.max(0, Number(minPreGapById?.get(cpid)) || 0)
          registerNode(cNode(cid, cpid))
          if (i === 0) {
            addEdge(adj, indeg, cs, cNode(cid, cpid), preGap)
          } else {
            const prevCpid = order[i - 1]
            const prevSpan = Math.max(0, Number(spanById.get(prevCpid)) || 0)
            addEdge(adj, indeg, cNode(cid, prevCpid), cNode(cid, cpid), prevSpan + gap + preGap)
          }
        }
        const lastCpid = order[order.length - 1]
        const lastSpan = Math.max(0, Number(spanById.get(lastCpid)) || 0)
        addEdge(adj, indeg, cNode(cid, lastCpid), ce, lastSpan)
        if (totalNaturalSpan > 0) {
          addEdge(adj, indeg, cs, ce, totalNaturalSpan)
        }
      } else {
        addEdge(adj, indeg, cs, ce, totalNaturalSpan)
      }
    }

    // 3 & 4. Return + Communication barrier edges.
    // In safeMode (cycle fallback for crossed/contradictory logs), add ALL exact comm causal
    // edges FIRST, then return edges SECOND (downgrading coarse returns that contradict an
    // outgoing send on the same parent atom), and optional 1-to-1 alignment edges LAST.
    const startPinnedVertices = new Set()
    const alignableBarriers = []
    const pendingAlignEdges = []
    const passAcceptedBarriers = new Set()
    const passRejectedBarriers = new Set()
    const passAcceptedReturns = new Set()
    const passRejectedReturns = new Set()

    const insertReturnEdges = () => {
      for (const cinfo of childInfoById.values()) {
        if (!cinfo.returnPid) continue
        const ok = pushEdge(cEndNode(cinfo.childId), pNode(cinfo.returnPid), 0)
        if (ok) passAcceptedReturns.add(cinfo.childId)
        else passRejectedReturns.add(cinfo.childId)
      }
    }

    if (!safeMode) insertReturnEdges()

    for (let i = 0; i < validBarriers.length; i++) {
      const b = validBarriers[i]
      const cinfo = childInfoById.get(b.childId)
      const pIdx = parentIndexById.get(b.parentPid)
      const pSpan = Math.max(0, Number(parentSpanById.get(b.parentPid)) || 0)

      if (b.kind === 'out') {
        if (!b.childPid) {
          // Placeholder/unloaded child box (order.length === 0): accept causal send >= spawn
          const ok = pushEdge(pNode(b.parentPid), cEndNode(b.childId), pSpan)
          if (ok) passAcceptedBarriers.add(b.id)
          else passRejectedBarriers.add(b.id)
          continue
        }
        const cIdx = cinfo.childIndexById.get(b.childPid)
        const ck = `${b.childId}::${b.childPid}`
        const isGloballyOneToOne =
          (childIncomingGlobalClaims.get(ck) || 0) === 1 &&
          (parentSenderGlobalClaims.get(b.parentPid) || 0) === 1 &&
          !spawnPidSet.has(b.parentPid)

        const senderV = pNode(b.parentPid)
        const receiverV = cNode(b.childId, b.childPid)

        if (isGloballyOneToOne) {
          const bVertex = registerNode(`B:${i}:${b.id}`)
          const ok1 = pushEdge(senderV, bVertex, pSpan)
          const ok2 = ok1 && pushEdge(bVertex, receiverV, 0)
          if (ok1 && ok2) {
            passAcceptedBarriers.add(b.id)
            const alignItem = {
              id: b.id,
              bVertex,
              senderV,
              senderSpan: pSpan,
              receiverV,
              prevEdge: cIdx > 0
                ? [
                    cNode(b.childId, cinfo.order[cIdx - 1]),
                    bVertex,
                    Math.max(0, Number(cinfo.spanById.get(cinfo.order[cIdx - 1])) || 0) +
                      gap +
                      Math.max(0, Number(cinfo.minPreGapById?.get(b.childPid)) || 0),
                  ]
                : null,
              nextEdge: pIdx + 1 < parentOrder.length
                ? [bVertex, pNode(String(parentOrder[pIdx + 1])), gap]
                : null,
            }
            startPinnedVertices.add(receiverV)
            if (safeMode) {
              pendingAlignEdges.push(alignItem)
            } else {
              if (alignItem.prevEdge) pushEdge(...alignItem.prevEdge)
              const nextOk = alignItem.nextEdge ? pushEdge(...alignItem.nextEdge) : true
              if (nextOk) alignableBarriers.push(alignItem)
            }
          } else {
            const fallbackOk = pushEdge(senderV, receiverV, pSpan)
            if (fallbackOk) passAcceptedBarriers.add(b.id)
            else passRejectedBarriers.add(b.id)
          }
        } else {
          const ok = pushEdge(senderV, receiverV, pSpan)
          if (ok) passAcceptedBarriers.add(b.id)
          else passRejectedBarriers.add(b.id)
        }
      } else {
        // b.kind === 'in' (child -> parent)
        const receiverV = pNode(b.parentPid)
        if (b.isExactChildAtom && b.childPid) {
          const cIdx = cinfo.childIndexById.get(b.childPid)
          const cSpan = Math.max(0, Number(cinfo.spanById.get(b.childPid)) || 0)
          const senderV = cNode(b.childId, b.childPid)
          const ck = `${b.childId}::${b.childPid}`
          const isGloballyOneToOne =
            (parentIncomingGlobalClaims.get(b.parentPid) || 0) === 1 &&
            (childSenderGlobalClaims.get(ck) || 0) === 1

          if (isGloballyOneToOne) {
            const bVertex = registerNode(`B:${i}:${b.id}`)
            const ok1 = pushEdge(senderV, bVertex, cSpan)
            const ok2 = ok1 && pushEdge(bVertex, receiverV, 0)
            if (ok1 && ok2) {
              passAcceptedBarriers.add(b.id)
              const alignItem = {
                id: b.id,
                bVertex,
                senderV,
                senderSpan: cSpan,
                receiverV,
                prevEdge: pIdx > 0
                  ? [pNode(String(parentOrder[pIdx - 1])), bVertex, Math.max(0, Number(parentSpanById.get(String(parentOrder[pIdx - 1]))) || 0) + gap]
                  : null,
                nextEdge: cIdx + 1 < cinfo.order.length
                  ? [bVertex, cNode(b.childId, cinfo.order[cIdx + 1]), gap]
                  : [bVertex, cEndNode(b.childId), 0],
              }
              startPinnedVertices.add(receiverV)
              if (safeMode) {
                pendingAlignEdges.push(alignItem)
              } else {
                if (alignItem.prevEdge) pushEdge(...alignItem.prevEdge)
                const nextOk = alignItem.nextEdge ? pushEdge(...alignItem.nextEdge) : true
                if (nextOk) alignableBarriers.push(alignItem)
              }
            } else {
              const fallbackOk = pushEdge(senderV, receiverV, cSpan)
              if (fallbackOk) passAcceptedBarriers.add(b.id)
              else passRejectedBarriers.add(b.id)
            }
          } else {
            const ok = pushEdge(senderV, receiverV, cSpan)
            if (ok) passAcceptedBarriers.add(b.id)
            else passRejectedBarriers.add(b.id)
          }
        } else {
          const ok = pushEdge(cStartNode(b.childId), receiverV, b.childNaturalOffset)
          if (ok) passAcceptedBarriers.add(b.id)
          else passRejectedBarriers.add(b.id)
        }
      }
    }

    if (safeMode) {
      insertReturnEdges()
      if (pendingAlignEdges.length > 0) {
        for (let i = 0; i < pendingAlignEdges.length; i++) {
          const alignItem = pendingAlignEdges[i]
          if (alignItem.prevEdge) pushEdge(...alignItem.prevEdge)
          const nextOk = alignItem.nextEdge ? pushEdge(...alignItem.nextEdge) : true
          if (nextOk) alignableBarriers.push(alignItem)
        }
      }
    }

    return {
      nodes,
      adj,
      indeg,
      startPinnedVertices,
      alignableBarriers,
      passAcceptedBarriers,
      passRejectedBarriers,
      passAcceptedReturns,
      passRejectedReturns,
    }
  }

  // Pass 1: O(V + E) fast path -> fall back to cycle-safe builder ONLY if a cycle exists
  let built = buildGraph(false)
  let topo = runTopoLongestPath(built.nodes, built.adj, built.indeg)
  if (!topo.complete) {
    built = buildGraph(true)
    topo = runTopoLongestPath(built.nodes, built.adj, built.indeg)
  }

  const {
    adj,
    startPinnedVertices,
    alignableBarriers,
    passAcceptedBarriers,
    passRejectedBarriers,
    passAcceptedReturns,
    passRejectedReturns,
  } = built
  for (const id of passAcceptedBarriers) acceptedBarrierIds.add(id)
  for (const id of passRejectedBarriers) rejectedBarrierIds.add(id)
  for (const cid of passAcceptedReturns) acceptedReturnChildIds.add(cid)
  for (const cid of passRejectedReturns) rejectedReturnChildIds.add(cid)
  const { dist } = topo

  // Pass 2: Causality-preserving ALAP-bounded right-flush for 1-to-1 barriers.
  // Because `safeTarget <= min_{(u,v,w) in E} (dist[v] - w)` AND `safeTarget >= dist[u]`,
  // every incoming and outgoing edge in E remains mathematically satisfied!
  for (let i = alignableBarriers.length - 1; i >= 0; i--) {
    const ab = alignableBarriers[i]
    const bx = dist.get(ab.bVertex)
    const sStart = dist.get(ab.senderV)
    if (bx == null || sStart == null) continue
    barrierPositions.set(ab.id, bx)
    if (startPinnedVertices.has(ab.senderV)) continue
    const targetStart = bx - ab.senderSpan
    if (targetStart <= sStart) continue

    let maxValidStart = Infinity
    const outEdges = adj.get(ab.senderV)
    if (outEdges) {
      for (let k = 0; k < outEdges.length; k++) {
        const toDist = dist.get(outEdges[k].to)
        if (toDist != null) {
          const bound = toDist - outEdges[k].weight
          if (bound < maxValidStart) maxValidStart = bound
        }
      }
    }
    const safeTarget = Math.min(targetStart, maxValidStart)
    if (safeTarget > sStart) {
      dist.set(ab.senderV, safeTarget)
    }
  }

  // Record barrier positions ONLY for accepted barriers (never for rejected/contradictory edges!)
  for (let i = 0; i < validBarriers.length; i++) {
    const b = validBarriers[i]
    if (!acceptedBarrierIds.has(b.id) || barrierPositions.has(b.id)) continue
    if (b.kind === 'out' && b.childPid) {
      const rx = dist.get(cNode(b.childId, b.childPid))
      if (rx != null) barrierPositions.set(b.id, rx)
    } else if (b.kind === 'in') {
      const rx = dist.get(pNode(b.parentPid))
      if (rx != null) barrierPositions.set(b.id, rx)
    }
  }

  // Convert solved absolute coordinates into parentWaitGaps & parentCoords (ZERO artificial truncation!)
  let prevParentEnd = null
  for (let i = 0; i < parentOrder.length; i++) {
    const pid = String(parentOrder[i])
    const span = Math.max(0, Number(parentSpanById.get(pid)) || 0)
    const rawStart = Math.round(dist.get(pNode(pid)) || 0)
    const minStart = prevParentEnd == null ? 0 : prevParentEnd + gap
    const start = Math.max(minStart, rawStart)
    const extraGap = prevParentEnd == null ? Math.max(0, start) : Math.max(0, start - minStart)
    if (extraGap > 0) parentWaitGaps.set(pid, extraGap)
    parentCoords.set(pid, { start, end: start + span })
    prevParentEnd = start + span
  }

  // Convert solved child absolute coordinates into childWaitGapsById & childCoordsById (ZERO artificial truncation!)
  for (const cinfo of childInfoById.values()) {
    const pSpawnCoord = cinfo.spawnPid ? parentCoords.get(cinfo.spawnPid) : null
    const childOrigin = pSpawnCoord ? pSpawnCoord.end : Math.round(dist.get(cStartNode(cinfo.childId)) || 0)
    const cg = new Map()
    const cCoords = new Map()
    let prevChildEnd = null

    for (let i = 0; i < cinfo.order.length; i++) {
      const cpid = cinfo.order[i]
      const span = Math.max(0, Number(cinfo.spanById.get(cpid)) || 0)
      const rawStart = Math.round(dist.get(cNode(cinfo.childId, cpid)) || childOrigin)
      const minStart = prevChildEnd == null ? childOrigin : prevChildEnd + gap
      const start = Math.max(minStart, rawStart)
      const extraGap = Math.max(0, start - minStart)
      if (extraGap > 0) cg.set(cpid, extraGap)
      cCoords.set(cpid, { start, end: start + span })
      prevChildEnd = start + span
    }

    if (cg.size > 0) childWaitGapsById.set(cinfo.childId, cg)
    childCoordsById.set(cinfo.childId, cCoords)
  }

  return {
    parentWaitGaps,
    childWaitGapsById,
    parentCoords,
    childCoordsById,
    barrierPositions,
    acceptedBarrierIds,
    rejectedBarrierIds,
    acceptedReturnChildIds,
    rejectedReturnChildIds,
  }
}

/**
 * Global Event-Level Multi-Lane DAG Solver.
 *
 * Unifies arbitrary multi-generation (parent / child / grandchild / sibling) rails
 * and zero-length interior event ports inside a SINGLE global topological pass:
 *   - Session tree defines lane ownership (spawn/return links), NOT causal solver boundaries.
 *   - Events inside a collapsed container are first-class zero-length ports (side: 'interior')
 *     that split the container's work distance WITHOUT altering its work span or creating fake steps.
 *   - Every accepted causal edge (spawn / message / return) is mathematically guaranteed
 *     forward-monotonic (`portCoord[to] >= portCoord[from]`), and callers consume
 *     `portCoordById` directly as the single source of truth for rendering.
 */
export function solveGlobalTimelineDag({
  lanes = [],
  edges = [],
  itemGap = 1,
} = {}) {
  const waitGapsByLaneId = new Map()
  const stepCoordsByLaneId = new Map()
  const portCoordById = new Map()
  const laneOriginById = new Map()
  const laneEndById = new Map()
  const acceptedEdgeIds = new Set()
  const rejectedEdgeIds = new Set()
  const acceptedReturnLaneIds = new Set()
  const rejectedReturnLaneIds = new Set()
  const diagnostics = []

  if (!Array.isArray(lanes) || lanes.length === 0) {
    return {
      waitGapsByLaneId,
      stepCoordsByLaneId,
      portCoordById,
      laneOriginById,
      laneEndById,
      acceptedEdgeIds,
      rejectedEdgeIds,
      acceptedReturnLaneIds,
      rejectedReturnLaneIds,
      diagnostics,
    }
  }

  const gap = Math.max(0, Number(itemGap) || 0)
  const lsNode = (lid) => `LS:${lid}`
  const leNode = (lid) => `LE:${lid}`
  const ssNode = (lid, sid) => `SS:${lid}:${sid}`
  const seNode = (lid, sid) => `SE:${lid}:${sid}`
  const pPortNode = (pid) => `PORT:${pid}`

  const laneInfoById = new Map()
  const spawnStepKeys = new Set() // `${parentLaneId}::${parentStepId}`
  const returnTargetStepClaims = new Map() // `${laneId}::${stepId}` -> count

  for (let i = 0; i < lanes.length; i++) {
    const raw = lanes[i]
    if (!raw || !raw.laneId) continue
    const laneId = String(raw.laneId)
    const order = Array.isArray(raw.order) ? raw.order.map(String) : []
    const spanById = raw.spanById instanceof Map ? raw.spanById : new Map()
    const gapBeforeById = raw.gapBeforeById instanceof Map ? raw.gapBeforeById : null
    const stepIndexById = new Map()
    for (let j = 0; j < order.length; j++) stepIndexById.set(order[j], j)
    const naturalFromOrder = order.reduce(
      (acc, sid, idx) => {
        const sg = idx > 0 ? Math.max(0, Number(gapBeforeById?.get(sid) ?? gap) || 0) : 0
        return acc + Math.max(0, Number(spanById.get(sid)) || 0) + sg
      },
      0,
    )
    const totalNaturalSpan = Math.max(0, Number(raw.totalNaturalSpan) || 0, naturalFromOrder)
    const ports = Array.isArray(raw.ports) ? raw.ports.filter((p) => p && p.portId) : []

    laneInfoById.set(laneId, {
      laneId,
      order,
      spanById,
      gapBeforeById,
      stepIndexById,
      totalNaturalSpan,
      spawnParentLaneId: raw.spawnParentLaneId ? String(raw.spawnParentLaneId) : null,
      spawnParentStepId: raw.spawnParentStepId ? String(raw.spawnParentStepId) : null,
      spawnOriginOffset: Math.max(0, Number(raw.spawnOriginOffset) || 0),
      spawnClippedBefore: Boolean(raw.spawnClippedBefore),
      returnParentLaneId: raw.returnParentLaneId ? String(raw.returnParentLaneId) : null,
      returnParentStepId: raw.returnParentStepId ? String(raw.returnParentStepId) : null,
      ports,
    })
  }

  // Validate spawn/return references & map every portId to its canonical graph vertex
  const portMetaById = new Map()
  const interiorPortsByLaneStep = new Map() // `${laneId}::${stepId}` -> port[]
  const unloadedPortsByLane = new Map() // laneId -> port[]

  for (const linfo of laneInfoById.values()) {
    if (linfo.spawnParentLaneId && linfo.spawnParentStepId) {
      const pLane = laneInfoById.get(linfo.spawnParentLaneId)
      if (pLane && pLane.stepIndexById.has(linfo.spawnParentStepId)) {
        linfo.validSpawnParent = true
        spawnStepKeys.add(`${linfo.spawnParentLaneId}::${linfo.spawnParentStepId}`)
      }
    }
    if (linfo.returnParentLaneId && linfo.returnParentStepId) {
      const pLane = laneInfoById.get(linfo.returnParentLaneId)
      const sameSpawn =
        linfo.returnParentLaneId === linfo.spawnParentLaneId &&
        linfo.returnParentStepId === linfo.spawnParentStepId
      if (pLane && !sameSpawn && pLane.stepIndexById.has(linfo.returnParentStepId)) {
        const retIdx = pLane.stepIndexById.get(linfo.returnParentStepId)
        const spIdx =
          linfo.validSpawnParent && linfo.returnParentLaneId === linfo.spawnParentLaneId
            ? pLane.stepIndexById.get(linfo.spawnParentStepId)
            : -1
        if (retIdx > spIdx) {
          linfo.validReturnParent = true
          const rk = `${linfo.returnParentLaneId}::${linfo.returnParentStepId}`
          returnTargetStepClaims.set(rk, (returnTargetStepClaims.get(rk) || 0) + 1)
        }
      }
    }

    for (const p of linfo.ports) {
      const portId = String(p.portId)
      const stepId = p.stepId && linfo.stepIndexById.has(String(p.stepId)) ? String(p.stepId) : null
      const side = p.side === 'start' || p.side === 'end' || p.side === 'interior' ? p.side : 'interior'
      if (stepId) {
        const span = Math.max(0, Number(linfo.spanById.get(stepId)) || 0)
        if (side === 'start') {
          portMetaById.set(portId, {
            portId,
            laneId: linfo.laneId,
            stepId,
            side: 'start',
            vertex: ssNode(linfo.laneId, stepId),
            offsetInStep: 0,
          })
        } else if (side === 'end') {
          portMetaById.set(portId, {
            portId,
            laneId: linfo.laneId,
            stepId,
            side: 'end',
            vertex: seNode(linfo.laneId, stepId),
            offsetInStep: span,
          })
        } else {
          const offset = Math.max(0, Math.min(span, Number(p.offsetInStep) || 0))
          const meta = {
            portId,
            laneId: linfo.laneId,
            stepId,
            side: 'interior',
            vertex: pPortNode(portId),
            offsetInStep: offset,
          }
          portMetaById.set(portId, meta)
          const sk = `${linfo.laneId}::${stepId}`
          let list = interiorPortsByLaneStep.get(sk)
          if (!list) {
            list = []
            interiorPortsByLaneStep.set(sk, list)
          }
          list.push(meta)
        }
      } else {
        // Unloaded / placeholder lane without explicit step order
        const offset = Math.max(0, Math.min(linfo.totalNaturalSpan, Number(p.offsetInStep) || 0))
        const meta = {
          portId,
          laneId: linfo.laneId,
          stepId: null,
          side: 'unloaded',
          vertex: pPortNode(portId),
          offsetInStep: offset,
        }
        portMetaById.set(portId, meta)
        let list = unloadedPortsByLane.get(linfo.laneId)
        if (!list) {
          list = []
          unloadedPortsByLane.set(linfo.laneId, list)
        }
        list.push(meta)
      }
    }
  }

  for (const list of interiorPortsByLaneStep.values()) {
    list.sort((a, b) => a.offsetInStep - b.offsetInStep)
  }
  for (const list of unloadedPortsByLane.values()) {
    list.sort((a, b) => a.offsetInStep - b.offsetInStep)
  }

  // Filter valid message edges & compute per-step sender/receiver claim counts for safe 1-to-1 alignment
  const validEdges = []
  const senderStepClaims = new Map() // `${laneId}::${stepId}` -> count
  const receiverStepClaims = new Map() // `${laneId}::${stepId}` -> count

  for (let i = 0; i < edges.length; i++) {
    const e = edges[i]
    if (!e || !e.fromPortId || !e.toPortId) continue
    const eid = e.id ? String(e.id) : `edge::${i}::${e.fromPortId}->${e.toPortId}`
    const fromMeta = portMetaById.get(String(e.fromPortId))
    const toMeta = portMetaById.get(String(e.toPortId))
    if (!fromMeta || !toMeta || fromMeta.laneId === toMeta.laneId) {
      rejectedEdgeIds.add(eid)
      diagnostics.push({ kind: 'invalid-port', edgeId: eid })
      continue
    }
    validEdges.push({
      id: eid,
      fromMeta,
      toMeta,
      alignable: e.alignable !== false,
    })
    if (fromMeta.stepId) {
      const fk = `${fromMeta.laneId}::${fromMeta.stepId}`
      senderStepClaims.set(fk, (senderStepClaims.get(fk) || 0) + 1)
    }
    if (toMeta.stepId) {
      const tk = `${toMeta.laneId}::${toMeta.stepId}`
      receiverStepClaims.set(tk, (receiverStepClaims.get(tk) || 0) + 1)
    }
  }

  const buildGlobalGraph = (safeMode) => {
    const nodes = []
    const adj = new Map()
    const indeg = new Map()
    const registerNode = (id) => {
      if (!indeg.has(id)) {
        indeg.set(id, 0)
        nodes.push(id)
      }
      return id
    }
    const pushEdge = (u, v, w) => {
      if (safeMode) return addSafeEdge(adj, indeg, u, v, w)
      if (u === v) return false
      addEdge(adj, indeg, u, v, w)
      return true
    }

    // 1. Structural lane chains, interior zero-length ports, and spawn edges (guaranteed acyclic)
    for (const linfo of laneInfoById.values()) {
      const lid = linfo.laneId
      const ls = registerNode(lsNode(lid))
      const le = registerNode(leNode(lid))

      if (linfo.order.length > 0) {
        for (let i = 0; i < linfo.order.length; i++) {
          const sid = linfo.order[i]
          const span = Math.max(0, Number(linfo.spanById.get(sid)) || 0)
          const ss = registerNode(ssNode(lid, sid))
          const se = registerNode(seNode(lid, sid))
          if (i === 0) {
            addEdge(adj, indeg, ls, ss, 0)
          } else {
            const sg = Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0)
            addEdge(adj, indeg, seNode(lid, linfo.order[i - 1]), ss, sg)
          }
          const iPorts = interiorPortsByLaneStep.get(`${lid}::${sid}`)
          if (!iPorts || iPorts.length === 0) {
            addEdge(adj, indeg, ss, se, span)
          } else {
            let prevV = ss
            let prevOff = 0
            for (let k = 0; k < iPorts.length; k++) {
              const pm = iPorts[k]
              const pv = registerNode(pm.vertex)
              addEdge(adj, indeg, prevV, pv, Math.max(0, pm.offsetInStep - prevOff))
              prevV = pv
              prevOff = pm.offsetInStep
            }
            addEdge(adj, indeg, prevV, se, Math.max(0, span - prevOff))
          }
        }
        addEdge(adj, indeg, seNode(lid, linfo.order[linfo.order.length - 1]), le, 0)
        if (linfo.totalNaturalSpan > 0) addEdge(adj, indeg, ls, le, linfo.totalNaturalSpan)
      } else {
        // Unloaded / placeholder lane
        const uPorts = unloadedPortsByLane.get(lid)
        if (uPorts && uPorts.length > 0) {
          let prevV = ls
          let prevOff = 0
          for (let k = 0; k < uPorts.length; k++) {
            const pm = uPorts[k]
            const pv = registerNode(pm.vertex)
            addEdge(adj, indeg, prevV, pv, Math.max(0, pm.offsetInStep - prevOff))
            prevV = pv
            prevOff = pm.offsetInStep
          }
          addEdge(adj, indeg, prevV, le, Math.max(0, linfo.totalNaturalSpan - prevOff))
        } else {
          addEdge(adj, indeg, ls, le, linfo.totalNaturalSpan)
        }
      }
    }

    // Spawn edges after all lane vertices are registered
    for (const linfo of laneInfoById.values()) {
      if (linfo.validSpawnParent) {
        addEdge(adj, indeg, seNode(linfo.spawnParentLaneId, linfo.spawnParentStepId), lsNode(linfo.laneId), 0)
      } else if (linfo.spawnParentLaneId && laneInfoById.has(linfo.spawnParentLaneId)) {
        addEdge(adj, indeg, lsNode(linfo.spawnParentLaneId), lsNode(linfo.laneId), linfo.spawnOriginOffset)
      }
    }

    // 2. Return & message causal edges (in safeMode, exact messages precede coarse returns!)
    const passAcceptedEdges = new Set()
    const passRejectedEdges = new Set()
    const passAcceptedReturns = new Set()
    const passRejectedReturns = new Set()
    const alignableEndToStart = []
    const startPinnedVertices = new Set()

    const insertReturnEdges = () => {
      for (const linfo of laneInfoById.values()) {
        if (!linfo.validReturnParent) continue
        const ok = pushEdge(leNode(linfo.laneId), ssNode(linfo.returnParentLaneId, linfo.returnParentStepId), 0)
        if (ok) passAcceptedReturns.add(linfo.laneId)
        else passRejectedReturns.add(linfo.laneId)
      }
    }

    if (!safeMode) insertReturnEdges()

    for (let i = 0; i < validEdges.length; i++) {
      const e = validEdges[i]
      const ok = pushEdge(e.fromMeta.vertex, e.toMeta.vertex, 0)
      if (ok) {
        passAcceptedEdges.add(e.id)
        // Candidate for causality-preserving 1-to-1 ALAP right-flush of exact sender step:
        // Only flush an exact 'end' sender atom (NEVER deform an interior-port container!)
        // toward an exact 'start' receiver atom when sender has a single outgoing comm & no spawn.
        if (
          e.alignable &&
          e.fromMeta.side === 'end' &&
          e.fromMeta.stepId &&
          e.toMeta.side === 'start' &&
          e.toMeta.stepId
        ) {
          const fk = `${e.fromMeta.laneId}::${e.fromMeta.stepId}`
          const tk = `${e.toMeta.laneId}::${e.toMeta.stepId}`
          const isOneToOne =
            (senderStepClaims.get(fk) || 0) === 1 &&
            !spawnStepKeys.has(fk) &&
            (receiverStepClaims.get(tk) || 0) === 1 &&
            (returnTargetStepClaims.get(tk) || 0) === 0
          if (isOneToOne) {
            const fromLane = laneInfoById.get(e.fromMeta.laneId)
            const fSpan = Math.max(0, Number(fromLane?.spanById.get(e.fromMeta.stepId)) || 0)
            const fIdx = fromLane?.stepIndexById.get(e.fromMeta.stepId)
            startPinnedVertices.add(e.toMeta.vertex)
            alignableEndToStart.push({
              edgeId: e.id,
              senderLaneId: e.fromMeta.laneId,
              senderStepIdx: fIdx != null ? fIdx : -1,
              senderStartV: ssNode(e.fromMeta.laneId, e.fromMeta.stepId),
              senderEndV: seNode(e.fromMeta.laneId, e.fromMeta.stepId),
              senderSpan: fSpan,
              receiverStartV: e.toMeta.vertex,
            })
          }
        }
      } else {
        passRejectedEdges.add(e.id)
      }
    }

    if (safeMode) insertReturnEdges()

    return {
      nodes,
      adj,
      indeg,
      passAcceptedEdges,
      passRejectedEdges,
      passAcceptedReturns,
      passRejectedReturns,
      alignableEndToStart,
      startPinnedVertices,
    }
  }

  // Pass 1: O(V + E) Kahn longest-path; fall back to cycle-safe pass only if cyclic
  let built = buildGlobalGraph(false)
  let topo = runTopoLongestPath(built.nodes, built.adj, built.indeg)
  if (!topo.complete) {
    diagnostics.push({ kind: 'cycle-detected', fallback: 'safe-mode' })
    built = buildGlobalGraph(true)
    topo = runTopoLongestPath(built.nodes, built.adj, built.indeg)
  }

  const {
    adj,
    passAcceptedEdges,
    passRejectedEdges,
    passAcceptedReturns,
    passRejectedReturns,
    alignableEndToStart,
    startPinnedVertices,
  } = built
  for (const id of passAcceptedEdges) acceptedEdgeIds.add(id)
  for (const id of passRejectedEdges) {
    rejectedEdgeIds.add(id)
    diagnostics.push({ kind: 'edge-rejected-cycle', edgeId: id })
  }
  for (const lid of passAcceptedReturns) acceptedReturnLaneIds.add(lid)
  for (const lid of passRejectedReturns) {
    rejectedReturnLaneIds.add(lid)
    diagnostics.push({ kind: 'return-rejected-cycle', laneId: lid })
  }

  const { dist } = topo

  // Pass 2: Causality-preserving ALAP right-flush for exact 1-to-1 end->start message pairs.
  // Lazily pushes the sender step and any tightly coupled downstream suffix on its lane
  // strictly within every external DAG edge's slack bound (spawn, return, cross-lane comms).
  const computeSuffixPush = (linfo, startIdx, desiredDelta) => {
    const pushMap = new Map()
    if (!linfo || startIdx < 0 || desiredDelta <= 0) return pushMap
    const lid = linfo.laneId
    let prevShiftedEnd = null
    for (let j = startIdx; j < linfo.order.length; j++) {
      const sid = linfo.order[j]
      const ssV = ssNode(lid, sid)
      const seV = seNode(lid, sid)
      const curStart = dist.get(ssV)
      const curEnd = dist.get(seV)
      if (curStart == null || curEnd == null) break
      let deltaJ
      if (j === startIdx) {
        deltaJ = desiredDelta
      } else {
        const sg = Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0)
        const neededStart = prevShiftedEnd + sg
        deltaJ = Math.max(0, neededStart - curStart)
      }
      if (deltaJ <= 0) break
      pushMap.set(ssV, deltaJ)
      pushMap.set(seV, deltaJ)
      const iPorts = interiorPortsByLaneStep.get(`${lid}::${sid}`)
      if (iPorts) {
        for (let k = 0; k < iPorts.length; k++) pushMap.set(iPorts[k].vertex, deltaJ)
      }
      prevShiftedEnd = curEnd + deltaJ
    }
    if (prevShiftedEnd != null) {
      const leV = leNode(lid)
      const curLe = dist.get(leV)
      if (curLe != null && prevShiftedEnd > curLe) {
        pushMap.set(leV, prevShiftedEnd - curLe)
      }
    }
    return pushMap
  }

  for (let i = alignableEndToStart.length - 1; i >= 0; i--) {
    const item = alignableEndToStart[i]
    if (startPinnedVertices.has(item.senderStartV)) continue
    const linfo = laneInfoById.get(item.senderLaneId)
    const recvX = dist.get(item.receiverStartV)
    const sendStartX = dist.get(item.senderStartV)
    const sendEndX = dist.get(item.senderEndV)
    if (!linfo || recvX == null || sendStartX == null || sendEndX == null) continue
    let desiredDelta = recvX - sendEndX
    if (desiredDelta <= 0) continue

    let pushMap = computeSuffixPush(linfo, item.senderStepIdx, desiredDelta)
    let maxOverflow = 0
    for (const [u, dU] of pushMap.entries()) {
      const curU = dist.get(u)
      const outEdges = adj.get(u)
      if (curU == null || !outEdges) continue
      for (let k = 0; k < outEdges.length; k++) {
        const toV = outEdges[k].to
        if (pushMap.has(toV)) continue
        const curTo = dist.get(toV)
        if (curTo == null) continue
        const overflow = (curU + dU) - (curTo - outEdges[k].weight)
        if (overflow > maxOverflow) maxOverflow = overflow
      }
    }
    if (maxOverflow > 0) {
      desiredDelta = Math.max(0, desiredDelta - maxOverflow)
      pushMap = desiredDelta > 0 ? computeSuffixPush(linfo, item.senderStepIdx, desiredDelta) : new Map()
    }
    if (pushMap.size > 0) {
      for (const [u, dU] of pushMap.entries()) {
        dist.set(u, (dist.get(u) || 0) + dU)
      }
    }
  }

  // Extract authoritative absolute coordinates, waitGaps, and port coordinates
  for (const linfo of laneInfoById.values()) {
    const lid = linfo.laneId
    const origin = Math.round(dist.get(lsNode(lid)) || 0)
    const end = Math.round(dist.get(leNode(lid)) || origin)
    laneOriginById.set(lid, origin)
    laneEndById.set(lid, end)

    const wg = new Map()
    const sc = new Map()
    let prevEnd = null
    let prevWorkEnd = null
    for (let i = 0; i < linfo.order.length; i++) {
      const sid = linfo.order[i]
      const workSpan = Math.max(0, Number(linfo.spanById.get(sid)) || 0)
      const sg = i > 0 ? Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0) : 0
      const rawStart = Math.round(dist.get(ssNode(lid, sid)) || origin)
      const rawEnd = Math.round(dist.get(seNode(lid, sid)) || (rawStart + workSpan))
      const minStart = prevEnd == null ? origin : prevEnd + sg
      const start = Math.max(minStart, rawStart)
      const finalEnd = Math.max(start + workSpan, rawEnd)
      // Rendered step i-1 occupies [prevStart, prevWorkEnd], so extraGap MUST account for
      // any causal slack on step i-1 so rendered step i lands at exact `start`!
      const renderMinStart = prevWorkEnd == null ? origin : prevWorkEnd + sg
      const extraGap = Math.max(0, start - renderMinStart)
      if (extraGap > 0) wg.set(sid, extraGap)
      const slack = Math.max(0, (finalEnd - start) - workSpan)
      sc.set(sid, { start, end: finalEnd, workSpan, slack })
      prevEnd = finalEnd
      prevWorkEnd = start + workSpan
    }
    if (wg.size > 0) waitGapsByLaneId.set(lid, wg)
    stepCoordsByLaneId.set(lid, sc)
  }

  for (const [pid, meta] of portMetaById.entries()) {
    const coord = dist.get(meta.vertex)
    if (coord != null) portCoordById.set(pid, Math.round(coord))
  }

  return {
    waitGapsByLaneId,
    stepCoordsByLaneId,
    portCoordById,
    laneOriginById,
    laneEndById,
    acceptedEdgeIds,
    rejectedEdgeIds,
    acceptedReturnLaneIds,
    rejectedReturnLaneIds,
    diagnostics,
  }
}
