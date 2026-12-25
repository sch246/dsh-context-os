import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type {
  AutoProjectionEntry,
  AutoProjectionState,
  ResolvedToolResultProjection,
  ToolCallEntry,
  ToolResultEntry,
} from './types.ts'

export const PROJECTION_OVERLAY_FILENAME = 'projection-overlay.json'
const OVERLAY_FILE_VERSION = 1 as const

interface OverlayFilePayload {
  version: typeof OVERLAY_FILE_VERSION
  entries: Record<string, AutoProjectionEntry>
}

export function computeToolResultOverlayKey(callId: string, rawContent: string): string {
  return createHash('sha256')
    .update(`tool-result-overlay:v1:${callId}\0${rawContent}`)
    .digest('hex')
}

export function computeToolCallOverlayKey(callId: string, rawArguments: string): string {
  return createHash('sha256')
    .update(`tool-call-overlay:v1:${callId}\0${rawArguments}`)
    .digest('hex')
}

/**
 * Detect whether a persisted `replayState` carries strict cryptographic reasoning/thought
 * signatures (e.g. OpenAI Responses encrypted reasoning, Anthropic thinking signature,
 * Gemini thoughtSignature) where sending raw reasoning text after signature strip would
 * fail provider validation.
 */
export function isStrongSignatureReplayState(replayState: unknown): boolean {
  if (replayState === null || replayState === undefined) return false
  if (typeof replayState === 'string') {
    return /thoughtSignature|encrypted_content|signature|reasoning_details|rs_[A-Za-z0-9]/i.test(replayState)
  }
  if (typeof replayState !== 'object') return false
  try {
    const serialized = JSON.stringify(replayState)
    return /"thoughtSignature"|"encrypted_content"|"signature"|"reasoning_details"|"rs_[A-Za-z0-9]/i.test(serialized)
  } catch {
    return false
  }
}

export function resolveToolCallProjection(
  call: Pick<ToolCallEntry, 'callId' | 'arguments'>,
  overlay?: ReadonlyMap<string, AutoProjectionEntry>,
): ResolvedToolResultProjection {
  const overlayKey = computeToolCallOverlayKey(call.callId, call.arguments)
  const entry = overlay?.get(overlayKey)
  if (entry && entry.state === 'projected') {
    return {
      text: entry.text,
      source: 'overlay',
      overlayKey,
      rule: entry.rule,
      policyVersion: entry.policyVersion,
      state: entry.state,
      updatedAt: entry.updatedAt,
    }
  }
  return {
    text: call.arguments,
    source: 'raw',
    overlayKey,
    ...(entry !== undefined
      ? {
          rule: entry.rule,
          policyVersion: entry.policyVersion,
          state: entry.state,
          updatedAt: entry.updatedAt,
        }
      : {}),
  }
}

export function resolveToolResultProjection(
  result: Pick<ToolResultEntry, 'callId' | 'content' | 'projection'>,
  overlay?: ReadonlyMap<string, AutoProjectionEntry>,
): ResolvedToolResultProjection {
  const overlayKey = computeToolResultOverlayKey(result.callId, result.content)
  if (result.projection !== undefined) {
    return {
      text: result.projection.text,
      source: 'explicit',
      overlayKey,
      ...(result.projection.rule !== undefined ? { rule: result.projection.rule } : {}),
      ...(result.projection.policyVersion !== undefined ? { policyVersion: result.projection.policyVersion } : {}),
      ...(result.projection.updatedAt !== undefined ? { updatedAt: result.projection.updatedAt } : {}),
    }
  }
  const entry = overlay?.get(overlayKey)
  if (entry && entry.state === 'projected') {
    return {
      text: entry.text,
      source: 'overlay',
      overlayKey,
      rule: entry.rule,
      policyVersion: entry.policyVersion,
      state: entry.state,
      updatedAt: entry.updatedAt,
    }
  }
  return {
    text: result.content,
    source: 'raw',
    overlayKey,
    ...(entry !== undefined
      ? {
          rule: entry.rule,
          policyVersion: entry.policyVersion,
          state: entry.state,
          updatedAt: entry.updatedAt,
        }
      : {}),
  }
}

export interface UpsertAutoProjectionInput {
  callId: string
  rawContent: string
  text: string
  rule: string
  policyVersion?: string
  state?: AutoProjectionState
  updatedAt?: number
}

export interface UpsertCallAutoProjectionInput {
  callId: string
  rawArguments: string
  text: string
  rule: string
  policyVersion?: string
  state?: AutoProjectionState
  updatedAt?: number
}

function isValidEntry(value: unknown): value is AutoProjectionEntry {
  if (!value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  return (
    typeof rec['key'] === 'string'
    && rec['key'].length > 0
    && typeof rec['callId'] === 'string'
    && typeof rec['text'] === 'string'
    && typeof rec['rule'] === 'string'
    && typeof rec['policyVersion'] === 'string'
    && (rec['state'] === 'projected' || rec['state'] === 'expanded')
    && typeof rec['updatedAt'] === 'number'
  )
}

/**
 * Workspace-scoped automatic projection overlay table stored outside graph.revision
 * and the user undo stack. Keyed by hash(callId + rawContent) so copy-on-write,
 * copy/paste, and branching follow automatically, while editing the raw content
 * naturally invalidates stale automatic projections.
 */
export class ProjectionOverlayStore {
  readonly filePath: string
  private entries = new Map<string, AutoProjectionEntry>()
  private lastMtimeMs = -1
  private lastSize = -1

  constructor(workspaceDir: string) {
    this.filePath = join(workspaceDir, PROJECTION_OVERLAY_FILENAME)
    this.loadFromDisk()
  }

  private loadFromDisk(): void {
    this.entries.clear()
    if (!existsSync(this.filePath)) {
      this.lastMtimeMs = -1
      this.lastSize = -1
      return
    }
    try {
      const st = statSync(this.filePath)
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as Partial<OverlayFilePayload>
      if (parsed && parsed.entries && typeof parsed.entries === 'object') {
        for (const [k, v] of Object.entries(parsed.entries)) {
          if (isValidEntry(v) && v.key === k) {
            this.entries.set(k, { ...v })
          }
        }
      }
      this.lastMtimeMs = st.mtimeMs
      this.lastSize = st.size
    } catch {
      this.lastMtimeMs = -1
      this.lastSize = -1
    }
  }

  reloadIfChanged(): boolean {
    if (!existsSync(this.filePath)) {
      if (this.entries.size === 0 && this.lastMtimeMs === -1) return false
      this.entries.clear()
      this.lastMtimeMs = -1
      this.lastSize = -1
      return true
    }
    try {
      const st = statSync(this.filePath)
      if (st.mtimeMs === this.lastMtimeMs && st.size === this.lastSize) return false
      this.loadFromDisk()
      return true
    } catch {
      return false
    }
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    const payload: OverlayFilePayload = {
      version: OVERLAY_FILE_VERSION,
      entries: Object.fromEntries(this.entries.entries()),
    }
    const tmpPath = `${this.filePath}.${process.pid}.${Date.now()}.tmp`
    writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
    try {
      const st = statSync(this.filePath)
      this.lastMtimeMs = st.mtimeMs
      this.lastSize = st.size
    } catch {
      this.lastMtimeMs = -1
      this.lastSize = -1
    }
  }

  getAll(): ReadonlyMap<string, AutoProjectionEntry> {
    this.reloadIfChanged()
    return this.entries
  }

  get(key: string): AutoProjectionEntry | undefined {
    this.reloadIfChanged()
    const entry = this.entries.get(key)
    return entry ? { ...entry } : undefined
  }

  getForResult(callId: string, rawContent: string): AutoProjectionEntry | undefined {
    return this.get(computeToolResultOverlayKey(callId, rawContent))
  }

  getForCall(callId: string, rawArguments: string): AutoProjectionEntry | undefined {
    return this.get(computeToolCallOverlayKey(callId, rawArguments))
  }

  upsert(input: UpsertAutoProjectionInput): AutoProjectionEntry {
    this.reloadIfChanged()
    const key = computeToolResultOverlayKey(input.callId, input.rawContent)
    const entry: AutoProjectionEntry = {
      key,
      callId: input.callId,
      text: input.text,
      rule: input.rule,
      policyVersion: input.policyVersion ?? 'v1',
      state: input.state ?? 'projected',
      updatedAt: input.updatedAt ?? Date.now(),
    }
    this.entries.set(key, entry)
    this.persist()
    return { ...entry }
  }

  upsertForCall(input: UpsertCallAutoProjectionInput): AutoProjectionEntry {
    this.reloadIfChanged()
    const key = computeToolCallOverlayKey(input.callId, input.rawArguments)
    const entry: AutoProjectionEntry = {
      key,
      callId: input.callId,
      text: input.text,
      rule: input.rule,
      policyVersion: input.policyVersion ?? 'v1',
      state: input.state ?? 'projected',
      updatedAt: input.updatedAt ?? Date.now(),
    }
    this.entries.set(key, entry)
    this.persist()
    return { ...entry }
  }

  setState(key: string, state: AutoProjectionState): AutoProjectionEntry | undefined {
    this.reloadIfChanged()
    const existing = this.entries.get(key)
    if (!existing) return undefined
    const next: AutoProjectionEntry = {
      ...existing,
      state,
      updatedAt: Date.now(),
    }
    this.entries.set(key, next)
    this.persist()
    return { ...next }
  }

  setStateForResult(
    callId: string,
    rawContent: string,
    state: AutoProjectionState,
  ): AutoProjectionEntry | undefined {
    return this.setState(computeToolResultOverlayKey(callId, rawContent), state)
  }

  setStateForCall(
    callId: string,
    rawArguments: string,
    state: AutoProjectionState,
  ): AutoProjectionEntry | undefined {
    return this.setState(computeToolCallOverlayKey(callId, rawArguments), state)
  }

  delete(key: string): boolean {
    this.reloadIfChanged()
    if (!this.entries.delete(key)) return false
    this.persist()
    return true
  }

  exportEntries(): AutoProjectionEntry[] {
    this.reloadIfChanged()
    return [...this.entries.values()].map((e) => ({ ...e }))
  }

  importEntries(entries: readonly AutoProjectionEntry[]): void {
    this.reloadIfChanged()
    let changed = false
    for (const entry of entries) {
      if (!isValidEntry(entry)) continue
      this.entries.set(entry.key, { ...entry })
      changed = true
    }
    if (changed) this.persist()
  }

  copyTo(targetWorkspaceDir: string): void {
    this.reloadIfChanged()
    if (this.entries.size === 0) return
    const target = new ProjectionOverlayStore(targetWorkspaceDir)
    target.importEntries(this.exportEntries())
  }
}
