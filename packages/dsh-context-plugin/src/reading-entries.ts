import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SqliteContextBackend, compileActiveView, type ContextNodeMeta } from '@dsh-context-os/context-store'
import { events, type SessionEntry } from './reading-catalog.ts'

export interface Entry {
  ref: string
  kind: string
  text: () => string
  origin?: string
  source?: string
  time?: number
  forks?: string[]
  parent?: string
  group?: string
  frozen?: boolean
  omitted?: boolean
  active?: boolean
  liveFile?: boolean
  attachments?: boolean
  previous?: string
  next?: string[]
  children?: string[]
}

function connect(left: Entry | undefined, right: Entry) {
  if (!left) return
  right.previous = left.ref
  ;(left.next ??= []).push(right.ref)
}

export async function nativeEntries(session: SessionEntry) {
  const rows: Entry[] = []
  for await (const { type, data, seq, time } of events(session.log!)) {
    const msg = type === 'user/message' || type === 'developer/message' ? data
      : type === 'assistant/message' || type === 'tool/result' ? data.message : undefined
    if (!msg?.content) continue
    const source = msg.source?.kind
    const kind = msg.role === 'user' && source === 'user' ? 'user'
      : msg.role === 'assistant' ? 'assistant' : msg.role === 'tool' ? 'tool'
      : source === 'summary' || source === 'compaction' ? 'summary' : 'context'
    const parts: string[] = []
    let attachments = false
    for (const block of msg.content) {
      if (block.type === 'text') parts.push(block.text)
      else if (block.type === 'tool-call') parts.push(`[${block.name}] ${block.arguments}`)
      else if (block.type !== 'reasoning') attachments = true
    }
    if (!parts.length && !attachments) continue
    const text = parts.join('\n')
    const row: Entry = { ref: `${session.id}#e${seq}`, kind, time, source, origin: msg.id, text: () => text,
      ...(attachments ? { attachments } : {}) }
    connect(rows.at(-1), row)
    rows.push(row)
  }
  return rows
}

// Keep positions independent of node identity, including repeated mounts of one group.
// Neighbours follow physical order inside groups, then real placement edges at forks.
export function graphEntries(session: SessionEntry, all: boolean) {
  const graph = SqliteContextBackend.inspectGraph(session.dir!)
  const view = compileActiveView(graph)
  const visible = new Set(view.entries.map(e => e.kind === 'placement' ? e.placementId : `${e.sliceId}/${e.index}`))
  const rows: Entry[] = []
  function visit(node: ContextNodeMeta, ref: string, active: boolean, omitted: boolean, frozen = false,
    parent?: Entry, group?: string, summary = false) {
    const row: Entry = {
      ref, kind: summary ? 'summary' : node.kind, active,
      ...(parent ? { parent: parent.ref } : {}), ...(group ? { group } : {}),
      ...(frozen ? { frozen } : {}), ...(omitted ? { omitted } : {}),
      ...(node.origin?.messageId ? { origin: node.origin.messageId } : {}),
      ...(typeof node.messageSource?.kind === 'string' ? { source: node.messageSource.kind } : {}),
      ...(node.contentBlocks?.length ? { attachments: true } : {}),
      ...(node.fileRef?.mode === 'live' ? { liveFile: true } : {}),
      text: () => {
        if (node.kind === 'container') return node.title
        if (node.fileRef?.mode === 'live') return `[live file: ${node.fileRef.path}]`
        if (!node.bodyFile) return node.inlineText ?? node.reasoning ?? ''
        return readFileSync(join(session.dir!, node.bodyFile), 'utf8')
      },
    }
    rows.push(row)
    if (node.compression) row.group = ref
    if (!node.children?.length) return
    const slots = node.childSlotIds!
    row.children = node.children.map((_, i) => `${ref}/${slots[i]}`)
    const hidden = new Set(node.compression?.frozenSlotIds)
    node.children.forEach((id, i) => {
      const slot = slots[i]!
      visit(graph.nodes[id]!, row.children![i]!, active, omitted, frozen || hidden.has(slot), row, row.group,
        node.compression?.summarySlotId === slot)
    })
  }
  const ends = new Map<string, Entry>()
  const starts = new Map<string, Entry>()
  const placements = all ? Object.values(graph.placements) : view.entries.flatMap(e => e.kind === 'placement' ? [graph.placements[e.placementId]!] : [])
  for (const p of placements) {
    const start = rows.length
    visit(graph.nodes[p.nodeId]!, `${session.id}#p:${p.id}`, visible.has(p.id), !!p.omitted)
    starts.set(p.id, rows[start]!)
    for (let i = start + 1; i < rows.length; i++) connect(rows[i - 1], rows[i]!)
    ends.set(p.id, rows.at(-1)!)
  }
  const siblings = new Map<string | null, string[]>()
  for (const p of Object.values(graph.placements)) {
    const sameParent = siblings.get(p.parentId) ?? []
    sameParent.push(`${session.id}#p:${p.id}`)
    siblings.set(p.parentId, sameParent)
  }
  let previous: Entry | undefined
  for (const p of placements) {
    const start = starts.get(p.id)!
    const alternatives = siblings.get(p.parentId)!.filter(ref => ref !== start.ref)
    if (alternatives.length) start.forks = alternatives
    connect(all ? (p.parentId ? ends.get(p.parentId) : undefined) : previous, start)
    previous = ends.get(p.id)
  }
  for (const slice of Object.values(graph.slices)) {
    if (!all && (graph.activeCursor.kind !== 'slice' || graph.activeCursor.sliceId !== slice.id)) continue
    const start = rows.length
    slice.nodeIds.forEach((id, i) => visit(graph.nodes[id]!, `${session.id}#s:${slice.id}/${slice.itemSlotIds![i]}`, visible.has(`${slice.id}/${i}`), false))
    for (let i = start + 1; i < rows.length; i++) connect(rows[i - 1], rows[i]!)
  }
  return rows
}
