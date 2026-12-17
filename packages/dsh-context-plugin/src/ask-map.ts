interface MapRow {
  placementId?: string
  ownerPlacementId?: string
  childIndexPath?: number[]
  slotId?: string
  visible?: boolean
  depth?: number
  kind: string
  anchor?: string
  calls?: Array<{ name: string; callId: string }>
}

function location(row: MapRow, owner: string, path: number[]): string {
  const slot = row.slotId ? `[${row.slotId}] ` : ''
  const suffix = path.length ? `[${path.join('.')}]` : ''
  const calls = row.calls?.map(call => `${call.name}(${call.callId})`).join(', ')
  const anchor = calls || (row.anchor ? JSON.stringify(row.anchor) : '')
  return `${slot}${owner}${suffix} ${row.kind}${anchor ? ` ${anchor}` : ''}`
}

/** Pass unfiltered inspectContextMap data. Paths use zero-based physical child indices. */
export function renderAskMap(
  data: Record<string, unknown>,
  annotations: readonly { placementIds: readonly string[]; childIndexPath?: readonly number[]; label: string }[],
): string {
  const key = (id: string, path: readonly number[]) => JSON.stringify([id, ...path])
  const labels = new Map<string, Set<string>>()
  const expanded = new Set<string>()
  for (const { placementIds, childIndexPath: path = [], label } of annotations) {
    for (const id of placementIds) {
      for (let i = 0; i < path.length; i++) expanded.add(key(id, path.slice(0, i)))
      const target = key(id, path)
      const set = labels.get(target) ?? new Set<string>()
      set.add(label)
      labels.set(target, set)
    }
  }

  const rows: MapRow[] = Array.isArray(data.rows) ? data.rows : []
  const marked = []
  for (const row of rows) {
    if (!row || row.visible === false) continue
    const path = row.childIndexPath ?? []
    const owner = path.length ? row.ownerPlacementId : row.placementId
    if (!owner || (row.depth !== undefined && row.depth !== path.length)) continue
    const parent = path.length ? key(owner, path.slice(0, -1)) : ''
    if (parent && !expanded.has(parent)) continue
    const target = key(owner, path)
    const open = expanded.has(target)
    const label = [...(labels.get(target) ?? [])].join(' + ') || (parent && !open ? 'KEEP' : '')
    marked.push({ row, path, owner, parent, label, open })
  }

  const lines: string[] = []
  for (let i = 0; i < marked.length; i++) {
    const { row, path, owner, parent, label, open } = marked[i]!
    const start = i
    // Don't bridge an expanded group, a filter gap, or frozen child indices.
    if (!data.filteredByTokens && !open && (!label || label === 'KEEP')) {
      while (i + 1 < marked.length) {
        const next = marked[i + 1]!
        if (next.open || next.label !== label || next.parent !== parent) break
        if (parent && next.path.at(-1) !== path.at(-1)! + i - start + 1) break
        i++
      }
    }
    const prefix = '  '.repeat(path.length) + (label ? `${label} ` : '')
    const first = location(row, owner, path)
    const last = marked[i]!
    lines.push(i === start
      ? `${prefix}${first}`
      : `${prefix}×${i - start + 1} ${first} … ${location(last.row, last.owner, last.path)}`)
  }
  return lines.join('\n')
}
