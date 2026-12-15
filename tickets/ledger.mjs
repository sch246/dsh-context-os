import { randomUUID } from 'node:crypto'

function text(value) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Expected nonempty text')
  return value
}

function waitGroup(creator, source, members, resume = '') {
  return { kind: 'group', id: 'G-' + randomUUID(), source, creator, resume, members, acknowledged: false }
}

function outstanding(group) {
  return !group.acknowledged && !group.superseded
}

// One workspace. The adapter supplies authenticated sessions and original user messages.
export class Ledger {
  #nodes = new Map()
  #get(id, kind) {
    const node = this.#nodes.get(id)
    if (!node || (kind && node.kind !== kind)) throw Error('Unknown ' + (kind ?? 'source'))
    return node
  }
  #open(session, id) {
    const t = this.#get(id, 'ticket')
    if (t.holder !== session || t.result) throw Error('Not an open ticket of this session')
    return t
  }
  root(session, messageId, original) {
    text(messageId)
    if (this.#nodes.has(messageId)) throw Error('Duplicate ID')
    this.#nodes.set(messageId, { kind: 'user', id: messageId, holder: text(session), task: text(original), groups: [] })
    return messageId
  }
  create(session, source, tasks, resume = '') {
    const parent = this.#get(source)
    if (parent.kind !== 'user') this.#open(session, source)
    if (parent.holder !== session || !Array.isArray(tasks) || !tasks.length || typeof resume !== 'string') throw Error('Invalid delegation')
    const { group, children } = this.#prepare(session, parent, tasks, resume, session)
    this.#attach(parent, group, children)
    return structuredClone(group)
  }
  #prepare(creator, parent, tasks, resume, holder) {
    const group = waitGroup(creator, parent.id, [], resume)
    const children = Array.from(tasks, task => ({ kind: 'ticket', id: 'T-' + randomUUID(), group: group.id,
      creator, holder, epoch: 0, task: text(task), groups: [], result: null }))
    group.members = children.map(t => t.id)
    return { group, children }
  }
  #attach(parent, group, children) {
    parent.groups.push(group.id)
    this.#nodes.set(group.id, group)
    for (const ticket of children) this.#nodes.set(ticket.id, ticket)
  }
  // Each call commissions a distinct task. A reference names a whole fixed AND,
  // not an exclusive claim: it remains usable after acknowledgement or split.
  split(session, { source, group, epoch }, target, task) {
    const parent = this.#open(session, source)
    const input = this.#get(group, 'group')
    if (input.source !== source || parent.epoch !== epoch) throw Error('Invalid or stale input group')
    const batch = this.#prepare(session, parent, [task], '', text(target))
    const [child] = batch.children
    const wait = waitGroup(session, child.id, input.members)
    // All checks and allocations precede mutation. Keep the old receipt history.
    this.#attach(parent, batch.group, batch.children)
    this.#attach(child, wait, [])
    if (outstanding(input)) input.superseded = true
    return child.id
  }
  transfer(session, target, ids) {
    text(target)
    if (session === target || !Array.isArray(ids) || !ids.length) throw Error('Invalid transfer')
    // Validate the entire batch before moving anything. Stop at remote holders.
    const moving = new Set()
    const stack = Array.from(ids, id => this.#open(session, id))
    while (stack.length) {
      const t = stack.pop()
      if (moving.has(t)) continue
      moving.add(t)
      for (const gid of t.groups) {
        for (const child of this.#get(gid).members) {
          const c = this.#get(child)
          // Only the group that created a ticket owns its delegation edge.
          if (c.group === gid && !c.result && c.holder === session) stack.push(c)
        }
      }
    }
    for (const t of moving) {
      t.holder = target
      t.epoch++
    }
    return [...moving].map(t => t.id)
  }
  finish(session, id, status, reply) {
    const t = this.#open(session, id)
    if (t.groups.some(g => outstanding(this.#get(g)))) throw Error('Outstanding downstream results')
    if (!['completed', 'failed', 'cancelled'].includes(status)) throw Error('Invalid status')
    t.result = { status, reply: text(reply) }
  }
  // Derived outbox: reading never consumes a result. Ownership follows the source.
  #delivery(session, g) {
    const p = this.#get(g.source)
    if (p.holder !== session || !outstanding(g)) return
    const children = g.members.map(id => this.#get(id))
    if (children.some(t => !t.result)) return
    return { group: g.id, epoch: p.epoch ?? 0, source: p.id, task: p.task, resume: g.resume,
      results: children.map(t => ({ id: t.id, task: t.task, ...t.result })) }
  }
  pending(session) {
    const out = []
    for (const node of this.#nodes.values()) {
      if (node.kind !== 'group') continue
      const delivery = this.#delivery(session, node)
      if (delivery) out.push(delivery)
    }
    return out
  }
  acknowledge(session, { group, epoch }) {
    const g = this.#get(group, 'group')
    const current = this.#delivery(session, g)
    if (!current || current.epoch !== epoch) throw Error('Stale or unavailable delivery')
    g.acknowledged = true
  }
  view(id, { includeIntent } = {}) {
    const node = this.#get(id)
    const out = structuredClone(node)
    if (node.kind === 'group') out.holder = this.#get(node.source).holder
    if (includeIntent ?? node.kind === 'ticket') {
      out.intent = []
      let p = node.kind === 'group' ? this.#get(node.source) : node
      while (p) {
        out.intent.push({ id: p.id, task: p.task })
        p = p.group ? this.#get(this.#get(p.group).source) : null
      }
      out.intent.reverse()
    }
    return out
  }
}
