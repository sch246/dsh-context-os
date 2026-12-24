import test from 'node:test'
import assert from 'node:assert/strict'
import { solveTimelineBarrierGaps, solveGlobalTimelineDag } from '../src/client/timeline-dag.js'

function assertNoDoubleEmptyGap({ parentOrder, parentCoords, childrenCoordsById, itemGap = 1 }) {
  // Collect all occupied intervals across parent + all children
  const intervals = []
  for (const pid of parentOrder) {
    const c = parentCoords.get(pid)
    assert.ok(c, `missing parent coord for ${pid}`)
    intervals.push([c.start, c.end])
  }
  for (const cMap of childrenCoordsById.values()) {
    for (const c of cMap.values()) {
      intervals.push([c.start, c.end])
    }
  }
  intervals.sort((a, b) => a[0] - b[0])
  let curEnd = intervals[0][1]
  for (let i = 1; i < intervals.length; i++) {
    const [s, e] = intervals[i]
    assert.ok(
      s <= curEnd + itemGap + 0.5,
      `Detected dead double empty gap on ALL rails: [${curEnd}, ${s}] (gap=${s - curEnd}, allowed<=${itemGap})`,
    )
    if (e > curEnd) curEnd = e
  }
}

test('1. Multi-round parent<->child ping-pong: straight 1-to-1 barriers (dx=0) and ZERO double empty gap', () => {
  // Parent sends M1 (p2 -> c2), Child works (c2, c3) and replies (c3 -> p4),
  // Parent sends M2 (p5 -> c4), Child finishes and returns to p6.
  const parentOrder = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6']
  const parentSpanById = new Map([
    ['p1', 16], // spawn
    ['p2', 12], // send M1
    ['p3', 10], // short work
    ['p4', 14], // recv reply
    ['p5', 12], // send M2
    ['p6', 16], // return
  ])

  const childOrder = ['c1', 'c2', 'c3', 'c4', 'c5']
  const childSpanById = new Map([
    ['c1', 60], // heavy work before M1 arrives
    ['c2', 12], // recv M1
    ['c3', 45], // work & send reply
    ['c4', 12], // recv M2
    ['c5', 30], // finish
  ])

  const res = solveTimelineBarrierGaps({
    parentOrder,
    parentSpanById,
    itemGap: 1,
    children: [
      {
        childId: 'child-1',
        spawnPid: 'p1',
        returnPid: 'p6',
        order: childOrder,
        spanById: childSpanById,
      },
    ],
    barriers: [
      { id: 'b_out_1', kind: 'out', childId: 'child-1', parentPid: 'p2', childPid: 'c2' },
      { id: 'b_in_1', kind: 'in', childId: 'child-1', parentPid: 'p4', childPid: 'c3' },
      { id: 'b_out_2', kind: 'out', childId: 'child-1', parentPid: 'p5', childPid: 'c4' },
    ],
  })

  const p = res.parentCoords
  const c = res.childCoordsById.get('child-1')

  // Spawn alignment: child starts exactly at p1.end
  assert.equal(c.get('c1').start, p.get('p1').end)

  // Every 1-to-1 barrier is strictly vertical (dx === 0)
  assert.equal(p.get('p2').end, c.get('c2').start, 'out barrier 1 must be strictly straight (p2.end === c2.start)')
  assert.equal(c.get('c3').end, p.get('p4').start, 'in barrier 1 must be strictly straight (c3.end === p4.start)')
  assert.equal(p.get('p5').end, c.get('c4').start, 'out barrier 2 must be strictly straight (p5.end === c4.start)')

  // Return alignment: parent return starts at or after child end
  assert.ok(p.get('p6').start >= c.get('c5').end, 'return barrier must respect child completion')

  // Mathematical invariant: ZERO double empty gap anywhere on the timeline!
  assertNoDoubleEmptyGap({
    parentOrder,
    parentCoords: p,
    childrenCoordsById: res.childCoordsById,
    itemGap: 1,
  })
})

test('2. Two consecutive parent->child purple barriers with small atoms: zero dead gap on both sides', () => {
  // Exact user scenario: purple 1 (p2 -> c2) followed by purple 2 (p3 -> c3).
  const parentOrder = ['p1', 'p2', 'p3', 'p4']
  const parentSpanById = new Map([
    ['p1', 20],
    ['p2', 14],
    ['p3', 14],
    ['p4', 20],
  ])
  const childOrder = ['c1', 'c2', 'c3', 'c4']
  const childSpanById = new Map([
    ['c1', 40],
    ['c2', 35],
    ['c3', 16],
    ['c4', 24],
  ])

  const res = solveTimelineBarrierGaps({
    parentOrder,
    parentSpanById,
    itemGap: 1,
    children: [
      { childId: 'child-a', spawnPid: 'p1', returnPid: 'p4', order: childOrder, spanById: childSpanById },
    ],
    barriers: [
      { id: 'purple-1', kind: 'out', childId: 'child-a', parentPid: 'p2', childPid: 'c2' },
      { id: 'purple-2', kind: 'out', childId: 'child-a', parentPid: 'p3', childPid: 'c3' },
    ],
  })

  const p = res.parentCoords
  const c = res.childCoordsById.get('child-a')

  assert.equal(p.get('p2').end, c.get('c2').start)
  assert.equal(p.get('p3').end, c.get('c3').start)
  // Between purple-1 and purple-2, child c2 is the longer side (35 > 14), so child has ZERO gap between c2 and c3!
  assert.equal(c.get('c3').start - c.get('c2').end, 1, 'busier child rail must be 100% tight between purple-1 and purple-2')

  assertNoDoubleEmptyGap({
    parentOrder,
    parentCoords: p,
    childrenCoordsById: res.childCoordsById,
    itemGap: 1,
  })
})

test('3. Batched arrivals (multiple child sends landing on one parent turn) never overlap or crush child atoms', () => {
  const parentOrder = ['p1', 'p2', 'p3']
  const parentSpanById = new Map([
    ['p1', 16],
    ['p2', 20],
    ['p3', 16],
  ])
  const childOrder = ['c1', 'c2', 'c3']
  const childSpanById = new Map([
    ['c1', 20],
    ['c2', 20],
    ['c3', 20],
  ])

  const res = solveTimelineBarrierGaps({
    parentOrder,
    parentSpanById,
    itemGap: 1,
    children: [
      { childId: 'c-batch', spawnPid: 'p1', returnPid: 'p3', order: childOrder, spanById: childSpanById },
    ],
    barriers: [
      { id: 'm1', kind: 'in', childId: 'c-batch', parentPid: 'p3', childPid: 'c1' },
      { id: 'm2', kind: 'in', childId: 'c-batch', parentPid: 'p3', childPid: 'c2' },
    ],
  })

  const p = res.parentCoords
  const c = res.childCoordsById.get('c-batch')
  assert.ok(c.get('c2').start >= c.get('c1').end + 1)
  assert.ok(c.get('c3').start >= c.get('c2').end + 1)
  assert.ok(p.get('p3').start >= c.get('c3').end)
})

test('4. Malformed cyclic barriers do not hang and preserve rail monotonicity', () => {
  const parentOrder = ['p1', 'p2', 'p3', 'p4']
  const parentSpanById = new Map([
    ['p1', 10],
    ['p2', 10],
    ['p3', 10],
    ['p4', 10],
  ])
  const childOrder = ['c1', 'c2', 'c3']
  const childSpanById = new Map([
    ['c1', 10],
    ['c2', 10],
    ['c3', 10],
  ])

  // Intentionally crossed/cyclic barriers (p2 -> c3 AND c1 -> p2)
  const res = solveTimelineBarrierGaps({
    parentOrder,
    parentSpanById,
    itemGap: 1,
    children: [
      { childId: 'c-cyc', spawnPid: 'p1', returnPid: 'p4', order: childOrder, spanById: childSpanById },
    ],
    barriers: [
      { id: 'cross1', kind: 'out', childId: 'c-cyc', parentPid: 'p3', childPid: 'c1' },
      { id: 'cross2', kind: 'in', childId: 'c-cyc', parentPid: 'p2', childPid: 'c3' },
    ],
  })

  const p = res.parentCoords
  const c = res.childCoordsById.get('c-cyc')
  for (let i = 1; i < parentOrder.length; i++) {
    assert.ok(p.get(parentOrder[i]).start >= p.get(parentOrder[i - 1]).end + 1)
  }
  for (let i = 1; i < childOrder.length; i++) {
    assert.ok(c.get(childOrder[i]).start >= c.get(childOrder[i - 1]).end + 1)
  }
})

test('5. Performance: 500 atoms + 20 children + 60 barriers solves in < 15ms', () => {
  const parentOrder = []
  const parentSpanById = new Map()
  for (let i = 0; i < 200; i++) {
    const pid = `p_${i}`
    parentOrder.push(pid)
    parentSpanById.set(pid, 12 + (i % 7) * 4)
  }
  const children = []
  const barriers = []
  for (let c = 0; c < 20; c++) {
    const cid = `ch_${c}`
    const spawnIdx = c * 8
    const retIdx = Math.min(199, spawnIdx + 7)
    const order = []
    const spanById = new Map()
    for (let k = 0; k < 15; k++) {
      const cpid = `${cid}_${k}`
      order.push(cpid)
      spanById.set(cpid, 10 + (k % 5) * 3)
    }
    children.push({
      childId: cid,
      spawnPid: `p_${spawnIdx}`,
      returnPid: `p_${retIdx}`,
      order,
      spanById,
    })
    barriers.push(
      { id: `b_${c}_1`, kind: 'out', childId: cid, parentPid: `p_${spawnIdx + 2}`, childPid: `${cid}_4` },
      { id: `b_${c}_2`, kind: 'in', childId: cid, parentPid: `p_${spawnIdx + 4}`, childPid: `${cid}_8` },
      { id: `b_${c}_3`, kind: 'out', childId: cid, parentPid: `p_${spawnIdx + 5}`, childPid: `${cid}_11` },
    )
  }

  const t0 = performance.now()
  const res = solveTimelineBarrierGaps({ parentOrder, parentSpanById, itemGap: 1, children, barriers })
  const elapsed = performance.now() - t0
  assert.equal(res.parentCoords.size, 200)
  assert.ok(elapsed < 15, `Expected true O(V+E) solve < 15ms, took ${elapsed.toFixed(2)}ms`)
})

test('6. Broadcast sender (CEX1) & sender=spawn (CEX2) preserve 100% causal monotonicity with ZERO backwards arrows', () => {
  const M = (o) => new Map(Object.entries(o))

  // CEX1: P2 broadcasts to Child A (a1) and Child B (b5)
  const r1 = solveTimelineBarrierGaps({
    parentOrder: ['P0', 'P1', 'P2', 'P3'],
    parentSpanById: M({ P0: 10, P1: 10, P2: 10, P3: 10 }),
    itemGap: 0,
    children: [
      { childId: 'A', spawnPid: 'P0', order: ['a0', 'a1'], spanById: M({ a0: 10, a1: 10 }) },
      { childId: 'B', spawnPid: 'P1', order: ['b0', 'b1', 'b2', 'b3', 'b4', 'b5'], spanById: M({ b0: 10, b1: 10, b2: 10, b3: 10, b4: 10, b5: 10 }) },
    ],
    barriers: [
      { kind: 'out', childId: 'A', parentPid: 'P2', childPid: 'a1' },
      { kind: 'out', childId: 'B', parentPid: 'P2', childPid: 'b5' },
    ],
  })
  const p1 = r1.parentCoords
  const a1 = r1.childCoordsById.get('A')
  const b1 = r1.childCoordsById.get('B')
  assert.ok(p1.get('P2').end <= a1.get('a1').start, `P2.end (${p1.get('P2').end}) must be <= a1.start (${a1.get('a1').start})`)
  assert.ok(p1.get('P2').end <= b1.get('b5').start, `P2.end (${p1.get('P2').end}) must be <= b5.start (${b1.get('b5').start})`)
  // P3 should not be artificially pushed out to b5 when P2 is a broadcast sender
  assert.equal(p1.get('P3').start, p1.get('P2').end)

  // CEX2: P1 spawns Child B AND sends to Child A (a4)
  const r2 = solveTimelineBarrierGaps({
    parentOrder: ['P0', 'P1', 'P2'],
    parentSpanById: M({ P0: 10, P1: 10, P2: 10 }),
    itemGap: 0,
    children: [
      { childId: 'A', spawnPid: 'P0', order: ['a0', 'a1', 'a2', 'a3', 'a4'], spanById: M({ a0: 10, a1: 10, a2: 10, a3: 10, a4: 10 }) },
      { childId: 'B', spawnPid: 'P1', returnPid: 'P2', order: ['b0'], spanById: M({ b0: 10 }) },
    ],
    barriers: [{ kind: 'out', childId: 'A', parentPid: 'P1', childPid: 'a4' }],
  })
  const p2 = r2.parentCoords
  const a2 = r2.childCoordsById.get('A')
  const b2 = r2.childCoordsById.get('B')
  assert.ok(p2.get('P1').end <= a2.get('a4').start, 'P1->a4 must remain causal')
  assert.ok(p2.get('P1').end <= b2.get('b0').start, 'P1->spawn(B) must remain causal')
  assert.ok(b2.get('b0').end <= p2.get('P2').start, 'B->return(P2) must remain causal')
})

test('7. Long subagent (>2400px, CEX3) never truncates wait-gap or violates return causality', () => {
  const ord = [...Array(300).keys()].map((i) => `c${i}`)
  const sp = new Map(ord.map((k) => [k, 10]))
  const res = solveTimelineBarrierGaps({
    parentOrder: ['P0', 'P1'],
    parentSpanById: new Map([
      ['P0', 10],
      ['P1', 10],
    ]),
    itemGap: 0,
    children: [{ childId: 'A', spawnPid: 'P0', returnPid: 'P1', order: ord, spanById: sp }],
    barriers: [],
  })
  const ca = res.childCoordsById.get('A')
  assert.equal(ca.get('c299').end, 3010)
  assert.equal(res.parentCoords.get('P1').start, 3010, 'parent return must align with full child end (no 2400px cap!)')
})

test('8. Global DAG: collapsed container with 2 interior send ports keeps exact 80px work span and emits both independent ports', () => {
  const M = (o) => new Map(Object.entries(o))
  const res = solveGlobalTimelineDag({
    itemGap: 1,
    lanes: [
      {
        laneId: 'A',
        order: ['a0', 'a_recv1', 'a_recv2', 'a_ret'],
        spanById: M({ a0: 10, a_recv1: 6, a_recv2: 6, a_ret: 8 }),
        ports: [
          { portId: 'p_a_r1', stepId: 'a_recv1', side: 'start' },
          { portId: 'p_a_r2', stepId: 'a_recv2', side: 'start' },
        ],
      },
      {
        laneId: 'C',
        order: ['c_work'],
        spanById: M({ c_work: 80 }),
        spawnParentLaneId: 'A',
        spawnParentStepId: 'a0',
        returnParentLaneId: 'A',
        returnParentStepId: 'a_ret',
        ports: [
          { portId: 'p_c_s1', stepId: 'c_work', side: 'interior', offsetInStep: 25 },
          { portId: 'p_c_s2', stepId: 'c_work', side: 'interior', offsetInStep: 65 },
        ],
      },
    ],
    edges: [
      { id: 'e1', kind: 'message', fromLaneId: 'C', fromPortId: 'p_c_s1', toLaneId: 'A', toPortId: 'p_a_r1' },
      { id: 'e2', kind: 'message', fromLaneId: 'C', fromPortId: 'p_c_s2', toLaneId: 'A', toPortId: 'p_a_r2' },
    ],
  })
  const cStep = res.stepCoordsByLaneId.get('C').get('c_work')
  assert.equal(cStep.workSpan, 80)
  assert.equal(cStep.end - cStep.start, 80, 'collapsed container must preserve exact 80px span without splitting')
  assert.equal(cStep.slack, 0)
  assert.equal(res.portCoordById.get('p_c_s1'), 10 + 25)
  assert.equal(res.portCoordById.get('p_a_r1'), 10 + 25, 'first interior send aligns flush with receiver')
  assert.equal(res.portCoordById.get('p_c_s2'), 10 + 65)
  assert.equal(res.portCoordById.get('p_a_r2'), 10 + 65, 'second interior send aligns flush with receiver')
  assert.equal(res.stepCoordsByLaneId.get('A').get('a_ret').start, 10 + 80)
})

test('9. Global DAG: 3-generation event-level acyclic ping-pong (A->B->C->A->B) solves in one pass with zero backwards edges', () => {
  const M = (o) => new Map(Object.entries(o))
  const res = solveGlobalTimelineDag({
    itemGap: 1,
    lanes: [
      {
        laneId: 'A',
        order: ['a_sp', 'a_send1', 'a_recvC', 'a_send2', 'a_retB'],
        spanById: M({ a_sp: 10, a_send1: 8, a_recvC: 8, a_send2: 8, a_retB: 8 }),
        ports: [
          { portId: 'A_s1', stepId: 'a_send1', side: 'end' },
          { portId: 'A_rC', stepId: 'a_recvC', side: 'start' },
          { portId: 'A_s2', stepId: 'a_send2', side: 'end' },
        ],
      },
      {
        laneId: 'B',
        order: ['b_r1', 'b_spC', 'b_r2', 'b_end'],
        spanById: M({ b_r1: 6, b_spC: 10, b_r2: 6, b_end: 6 }),
        spawnParentLaneId: 'A',
        spawnParentStepId: 'a_sp',
        returnParentLaneId: 'A',
        returnParentStepId: 'a_retB',
        ports: [
          { portId: 'B_r1', stepId: 'b_r1', side: 'start' },
          { portId: 'B_sC', stepId: 'b_spC', side: 'end' },
          { portId: 'B_r2', stepId: 'b_r2', side: 'start' },
        ],
      },
      {
        laneId: 'C',
        order: ['c_rB', 'c_work'],
        spanById: M({ c_rB: 4, c_work: 60 }),
        spawnParentLaneId: 'B',
        spawnParentStepId: 'b_spC',
        returnParentLaneId: 'B',
        returnParentStepId: 'b_r2',
        ports: [
          { portId: 'C_rB', stepId: 'c_rB', side: 'start' },
          { portId: 'C_sA', stepId: 'c_work', side: 'interior', offsetInStep: 45 },
        ],
      },
    ],
    edges: [
      { id: 'e_ab1', kind: 'message', fromLaneId: 'A', fromPortId: 'A_s1', toLaneId: 'B', toPortId: 'B_r1' },
      { id: 'e_bc', kind: 'message', fromLaneId: 'B', fromPortId: 'B_sC', toLaneId: 'C', toPortId: 'C_rB' },
      { id: 'e_ca', kind: 'message', fromLaneId: 'C', fromPortId: 'C_sA', toLaneId: 'A', toPortId: 'A_rC' },
      { id: 'e_ab2', kind: 'message', fromLaneId: 'A', fromPortId: 'A_s2', toLaneId: 'B', toPortId: 'B_r2' },
    ],
  })
  assert.equal(res.rejectedEdgeIds.size, 0, 'all 4 cross-generation edges must be accepted')
  for (const [f, t] of [['A_s1', 'B_r1'], ['B_sC', 'C_rB'], ['C_sA', 'A_rC'], ['A_s2', 'B_r2']]) {
    assert.ok(
      res.portCoordById.get(t) >= res.portCoordById.get(f),
      `edge ${f}->${t} must be forward: ${res.portCoordById.get(f)} -> ${res.portCoordById.get(t)}`,
    )
  }
})

test('10. Global DAG: interior receive port inside collapsed container separates workSpan from causalSlack cleanly', () => {
  const M = (o) => new Map(Object.entries(o))
  const res = solveGlobalTimelineDag({
    itemGap: 0,
    lanes: [
      {
        laneId: 'P',
        order: ['p0', 'p_wait', 'p_send'],
        spanById: M({ p0: 10, p_wait: 90, p_send: 10 }),
        ports: [{ portId: 'P_s', stepId: 'p_send', side: 'end' }],
      },
      {
        laneId: 'C',
        order: ['c_big'],
        spanById: M({ c_big: 80 }),
        spawnParentLaneId: 'P',
        spawnParentStepId: 'p0',
        ports: [
          { portId: 'C_r', stepId: 'c_big', side: 'interior', offsetInStep: 30 },
          { portId: 'C_s', stepId: 'c_big', side: 'interior', offsetInStep: 60 },
        ],
      },
    ],
    edges: [{ id: 'e_in', kind: 'message', fromLaneId: 'P', fromPortId: 'P_s', toLaneId: 'C', toPortId: 'C_r' }],
  })
  const cBig = res.stepCoordsByLaneId.get('C').get('c_big')
  assert.equal(cBig.workSpan, 80, 'workSpan remains strictly 80')
  assert.equal(res.portCoordById.get('C_r'), 110, 'receive port pushed to sender end (110)')
  assert.equal(res.portCoordById.get('C_s'), 140, 'subsequent send port shifts by exact delta (+30 work)')
  assert.equal(cBig.end, 160, 'container end preserves remaining +20 work')
  assert.equal(cBig.slack, 70, 'causalSlack explicitly records 70px wait without disguising it as work')
})
