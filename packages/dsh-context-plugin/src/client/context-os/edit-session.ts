import { createFields, type Fields } from './editor-fields.ts'
import type { EditingTarget } from './ContextBlock.tsx'
import {
  applyPayloadToChainNodeView,
  buildInitialFieldsFromChain,
  buildPayloadFromFields,
} from './BlockEditor.tsx'
import type { ChainNodeView } from './types.ts'

export function childKey(parent: string, node: ChainNodeView, index: number): string {
  const slot = node.slotId === undefined ? 'index:' + index + ':' + node.nodeId : 'slot:' + node.slotId
  return parent + '/' + encodeURIComponent(slot)
}

export function rootKey(pid: string) { return encodeURIComponent(pid) }

export function insertionKey(owner: string, position: number | 'before' | 'after') {
  return typeof position === 'number' ? owner + '/insert:' + position : position + ':' + owner
}

function contains(parent: string, key: string) {
  return key === parent || key.startsWith(parent + '/')
}

export interface Bookmark {
  key: string
  field: number
  start: number | null
  end: number | null
  direction: 'forward' | 'backward' | 'none' | null
  scrollTop: number
}

interface Savepoint {
  readonly entries: ReadonlyMap<string, EditEntry>
  readonly focus?: Bookmark | undefined
}

export interface EditEntry {
  readonly target: EditingTarget
  readonly fields: Fields
  readonly before?: Savepoint | undefined
}

// A frame with a savepoint is open. A completed child stays in the same map
// until the enclosing edit is committed or cancelled.
export type EditSession = ReadonlyMap<string, EditEntry>
export const emptySession: EditSession = new Map()

export function openEdit(session: EditSession, key: string, node: ChainNodeView, target: EditingTarget, focus?: Bookmark): EditSession {
  const entries = new Map<string, EditEntry>()
  for (const [id, entry] of session) {
    if (!contains(key, id)) continue
    if (entry.before && !entry.target.isGroup && entry.target.baseRevision !== target.baseRevision) return session
    entries.set(id, { ...entry, fields: createFields(entry.fields.read()) })
  }
  const before = { entries, focus: focus && contains(key, focus.key) ? focus : undefined }
  const fields = session.get(key)?.fields ?? createFields(buildInitialFieldsFromChain(node))
  const next = new Map(session).set(key, { target, fields, before })
  // Open the summary inside the group's savepoint. Preserve any independent editor
  // already open on this occurrence, including its own cancel history.
  if (!target.isGroup || !node.compression) return next
  const { summarySlotId } = node.compression
  const index = node.children?.findIndex(child => child.slotId === summarySlotId) ?? -1
  const summary = node.children?.[index]
  if (!summary) return next
  const id = childKey(key, summary, index)
  if (next.get(id)?.before) return next
  return openEdit(next, id, summary, {
    nodeId: summary.nodeId,
    ownerPlacementId: target.ownerPlacementId,
    childStepPath: [...target.childStepPath ?? [], { index, expectedNodeId: summary.nodeId }],
    baseRevision: target.baseRevision,
  })
}

export function hasOpenParent(session: EditSession, key: string) {
  for (const [id, entry] of session) {
    if (entry.before && id !== key && contains(id, key)) return true
  }
  return false
}

export function closeEdit(session: EditSession, key: string, action: 'cancel' | 'stage' | 'commit'): EditSession {
  const next = new Map(session)
  for (const [id, entry] of session) {
    if (!contains(key, id)) continue
    if (action === 'stage') next.set(id, { target: entry.target, fields: entry.fields })
    else next.delete(id)
  }
  if (action === 'cancel') {
    const before = session.get(key)?.before
    if (before) for (const [id, entry] of before.entries) next.set(id, entry)
  }
  return next
}

export function projectDraft(session: EditSession, key: string, node: ChainNodeView, includeOpen = false): ChainNodeView {
  const entry = session.get(key)
  const fields = entry && (includeOpen || !entry.before) ? entry.fields.read() : undefined
  if (node.kind !== 'container') {
    return fields ? applyPayloadToChainNodeView(node, buildPayloadFromFields(fields, node)) : node
  }
  const children = node.children ?? []
  let updated: ChainNodeView[] | undefined
  children.forEach((child, index) => {
    const next = projectDraft(session, childKey(key, child, index), child, includeOpen)
    if (child === next) return
    updated ??= [...children]
    updated[index] = next
  })
  // Only the submitted tree includes new members. Keep live child paths stable while typing.
  if (includeOpen) {
    for (let i = children.length; i >= 0; i--) {
      const id = insertionKey(key, i)
      const draft = session.get(id)?.target.insertion?.node
      if (!draft) continue
      updated ??= [...children]
      updated.splice(i, 0, projectDraft(session, id, draft, true))
    }
  }
  if (!fields && !updated) return node
  return {
    ...node,
    title: fields?.title ?? node.title,
    ...(updated ? { children: updated, estimatedTokens: updated.reduce((sum, c) => sum + c.estimatedTokens, 0) } : {}),
  }
}
