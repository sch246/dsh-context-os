/** Independent chat extension host contract and faithful fallback utilities. */
import { createContext, useContext, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { LeadingHandleOptions } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ComponentType, ReactElement, ReactNode, RefObject } from 'react'
import type { ChatNode, ToolArgs, ToolCallBlock, RunningToolCall, ProcessActivity, ProcessActivitySummary, RunningProcessActivity, KnownContextForm, ContextProducerView, ChatSnapshot, ChatNodeStore, ChatNodeProcessSource, ChatNodeSource, ChatTurnProcessPresentation, ChatConversationViewNode, TurnNavigationItem, TurnRailItem, ConversationGroupedView, ConversationGroupData, GroupKey, GroupSnapshot, RenderEntry, MessageImageLoader, PendingSubmission, PendingSteeringInput, ConversationLocationDataStore, ConversationTurnDataMap, UserContentData, CompactionSummaryNode, ObservableSnapshot } from './host-data.ts'
import type { ChainNodeView, WorkspaceViewState } from './types.ts'
import type { ReconciledFlowItem } from './reconcile-step.ts'
export type * from './host-data.ts'

/**
 * Lazily scanned view of one JSON object's top-level fields, built from text
 * that may still be streaming or from an already parsed object. Nothing is
 * scanned until a reader asks; the view remembers every question it answered
 * and reports changed answers when the owner refreshes for publication.
 * Used for model tool-call arguments: a row reads the fields it
 * cares about at whatever granularity it displays, at every stage of the call.
 * @module @deepseek-ai/dsh-util-values/src/partial-json
 */
import type { JsonValue } from './host-data.ts'
function assertNever(value: never): never { throw new Error(`Unexpected value: ${String(value)}`) }

/** Granularity of a length read; a change is reported only when the rounded-up step moves. */
export interface LengthReadOptions {
  /** Characters per step; defaults to 1 (every character counts). */
  readonly step?: number
  /** Completed characters included in the displayed total; affects change detection only. */
  readonly offset?: number
}

/** Scanner position inside the object text. */
type Mode =
  | 'root' | 'key-or-end' | 'key-only' | 'key' | 'colon' | 'value'
  | 'string' | 'scalar' | 'nested' | 'comma-or-end' | 'closed' | 'invalid'

/** A content reader advances independently of the boundary scanner. */
interface StringRead {
  at: number
  length: number
  text: string
}

/** Raw ranges exclude string quotes and include a non-string value's own brackets. */
type Entry =
  | {
    readonly kind: 'string'
    readonly start: number
    end: number
    needsDecoding: boolean
    invalidAt: number | undefined
    length: StringRead | undefined
    text: StringRead | undefined
    prefixes: Map<number, StringRead> | undefined
  }
  | { readonly kind: 'value'; readonly start: number; end: number; parsed: JsonValue | undefined; invalid: boolean }

type ReadKind = 'closed' | 'keys' | 'has' | 'complete' | 'text' | 'value'
  | `length:${number}:${number}` | `prefix:${number}` | `exceeds:${number}`

/** One answered question, kept to detect whether later text changes the answer. */
interface Read {
  readonly completion: boolean
  readonly answer: () => unknown
  last: unknown
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t',
}

const CONTENT_ESCAPE = /[\\\u0000-\u001f]/u

function isWhitespace(c: string): boolean {
  return c === ' ' || c === '\n' || c === '\r' || c === '\t'
}

function isHex(c: string): boolean {
  return (c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
}

/**
 * The view. A streaming instance grows through {@link DefaultPartialArguments.append};
 * {@link DefaultPartialArguments.fromText} and {@link DefaultPartialArguments.fromObject} build
 * sealed instances over a finished call. Every reader is total: an absent or
 * differently typed field answers `undefined` (or `false`), never throws.
 */
class DefaultPartialArguments {
  /** The view of a call with no arguments available. */
  static readonly EMPTY: DefaultPartialArguments = DefaultPartialArguments.fromObject({})

  /**
   * View finished argument text without scanning it until a reader asks.
   * @param text - the complete argument JSON text.
   * @returns a sealed view.
   */
  static fromText(text: string): DefaultPartialArguments {
    const view = new DefaultPartialArguments()
    view.append(text)
    view.sealed = true
    return view
  }

  /**
   * View an already parsed argument payload, such as a PTC dispatch object.
   * @param value - the parsed argument value.
   * @returns a sealed view; a non-object payload has no fields.
   */
  static fromObject(value: unknown): DefaultPartialArguments {
    const view = new DefaultPartialArguments()
    view.object = typeof value === 'object' && value !== null && !Array.isArray(value)
      ? value as Readonly<Record<string, JsonValue>>
      : {}
    view.sealed = true
    return view
  }

  /**
   * The source: text so far or a parsed object, plus whether it can still grow.
   * These are the only enumerable fields, so two views over the same source
   * compare equal structurally however far each has been read.
   */
  private chunks: string[] = []
  private object: Readonly<Record<string, JsonValue>> | undefined
  private sealed = false
  // Scan progress, located fields, and remembered reads are caches over the source.
  #ends: number[] = []
  #size = 0
  #consumed = 0
  #mode: Mode = 'root'
  #escape = false
  #keyStart = 0
  #keyEscaped = false
  #key = ''
  #current: Entry | null = null
  #nestedEnds: string[] = []
  #nestedInString = false
  #invalidAt: number | undefined
  #invalidValue = false
  readonly #entries = new Map<string, Entry>()
  readonly #order: string[] = []
  readonly #reads = new Map<string, Read>()

  /** Whether this view rejects further appends; does not scan text or register reads. */
  get isSealed(): boolean {
    return this.sealed
  }

  /** Whether indexing or a content read found invalid JSON; unread value contents are not validated. */
  get invalid(): boolean {
    this.scan()
    return this.#mode === 'invalid' || this.#invalidValue
  }

  /**
   * Retain streamed argument text without scanning or comparing observed answers.
   * @param fragment - the text following every fragment appended before.
   */
  append(fragment: string): void {
    if (this.sealed) throw new Error('DefaultPartialArguments: cannot append to a sealed view')
    if (fragment.length === 0) return
    this.chunks.push(fragment)
    this.#size += fragment.length
    this.#ends.push(this.#size)
  }

  /**
   * Reconcile a streamed prefix with authoritative complete text without joining the fragments.
   * @param text - the final argument text, which replaces missing or conflicting deltas.
   * @returns this view sealed with its caches retained when every character matches; otherwise a new sealed view.
   */
  settle(text: string): PartialArguments {
    if (this.object !== undefined || text.length !== this.#size) return DefaultPartialArguments.fromText(text)
    let offset = 0
    for (const chunk of this.chunks) {
      if (!text.startsWith(chunk, offset)) return DefaultPartialArguments.fromText(text)
      offset += chunk.length
    }
    this.chunks = text.length === 0 ? [] : [text]
    this.#ends = text.length === 0 ? [] : [text.length]
    this.sealed = true
    return this
  }

  /**
   * Compare observed answers and advance their publication baseline. Unread views remain unscanned.
   * @returns whether any observed answer changed since its first read or the preceding refresh.
   */
  refresh(): boolean {
    if (this.#reads.size === 0) return false
    this.scan()
    let changed = false
    let completions = false
    for (const read of this.#reads.values()) {
      if (read.completion) {
        completions = true
        continue
      }
      changed = this.refreshRead(read) || changed
    }
    // Content reads can discover errors that change a field's completion answer.
    if (completions) {
      for (const read of this.#reads.values()) if (read.completion) changed = this.refreshRead(read) || changed
    }
    if (this.sealed) this.#reads.clear()
    return changed
  }

  private refreshRead(read: Read): boolean {
    const now = read.answer()
    if (Object.is(now, read.last)) return false
    read.last = now
    return true
  }

  /**
   * Check whether no further fields can arrive.
   * @returns whether the outer object closed, indexing failed, or the view is sealed; unread values are not validated.
   */
  closed(): boolean {
    return this.remember('closed', '', () => this.closedNow())
  }

  /**
   * List discovered fields in first-appearance order.
   * @returns top-level keys seen so far, in first-appearance order.
   */
  keys(): readonly string[] {
    return this.remember('keys', '', () => this.keysNow(), keys => keys.length)
  }

  /**
   * Check whether a top-level field has appeared.
   * @param key - argument name.
   * @returns whether the field has appeared (a string opened or another value began).
   */
  has(key: string): boolean {
    return this.remember('has', key, () => this.hasNow(key))
  }

  /**
   * Check whether a field's closing delimiter has arrived, without validating its contents.
   * @param key - argument name.
   * @returns whether its delimiter arrived and no content reader has reported an error for this value.
   */
  complete(key: string): boolean {
    return this.remember('complete', key, () => this.completeNow(key))
  }

  /**
   * Read string length without materializing its text.
   * @param key - argument name.
   * @param options - change granularity for a streaming string.
   * @returns decoded UTF-16 length of the string field so far; undefined when absent or not a string.
   */
  stringLength(key: string, options?: LengthReadOptions): number | undefined {
    const step = Math.max(1, Math.floor(options?.step ?? 1))
    const offset = options?.offset ?? 0
    return this.remember(`length:${step}:${offset}`, key, () => this.lengthNow(key),
      length => length === undefined ? undefined : Math.ceil((length + offset) / step))
  }

  /**
   * Check a string against a decoded UTF-16 length limit without materializing it.
   * @param key - argument name.
   * @param maxLength - decoded UTF-16 limit, floored to at least zero.
   * @returns whether the string is longer than the limit; false when absent or not a string.
   */
  stringExceeds(key: string, maxLength: number): boolean {
    const limit = Math.max(0, Math.floor(maxLength))
    return this.remember(`exceeds:${limit}`, key,
      () => (this.lengthNow(key, limit + 1) ?? 0) > limit)
  }

  /**
   * Read a decoded string, including a streaming prefix.
   * @param key - argument name.
   * @returns the string field's decoded text so far; undefined when absent or not a string.
   */
  text(key: string): string | undefined {
    return this.remember('text', key, () => this.textNow(key))
  }

  /**
   * Read at most the first decoded UTF-16 units of a string.
   * @param key - argument name.
   * @param maxLength - maximum decoded UTF-16 length, floored to at least one.
   * @returns the bounded string prefix; undefined when absent or not a string.
   */
  textPrefix(key: string, maxLength: number): string | undefined {
    const limit = Math.max(1, Math.floor(maxLength))
    return this.remember(`prefix:${limit}`, key,
      () => this.textPrefixNow(key, limit))
  }

  /**
   * Read a completed non-string argument.
   * @param key - argument name.
   * @returns the parsed non-string value once it closed; undefined while open, absent, or a string.
   */
  value(key: string): JsonValue | undefined {
    return this.remember('value', key, () => this.valueNow(key))
  }

  /** Answer a question and, on a streaming view, remember it for change detection. */
  private remember<T>(
    kind: ReadKind,
    key: string,
    read: () => T,
    comparison?: (value: T) => unknown,
  ): T {
    this.scan()
    const result = read()
    if (!this.sealed) {
      const id = `${kind}/${key}`
      if (!this.#reads.has(id)) {
        this.#reads.set(id, {
          completion: kind === 'complete',
          answer: comparison === undefined ? read : () => comparison(read()),
          last: comparison === undefined ? result : comparison(result),
        })
      }
    }
    return result
  }

  private closedNow(): boolean {
    return this.sealed || this.#mode === 'closed' || this.#mode === 'invalid'
  }

  private keysNow(): readonly string[] {
    return this.object === undefined ? this.#order : Object.keys(this.object)
  }

  private hasNow(key: string): boolean {
    return this.object === undefined ? this.#entries.has(key) : Object.hasOwn(this.object, key)
  }

  private completeNow(key: string): boolean {
    if (this.object !== undefined) return Object.hasOwn(this.object, key)
    const entry = this.#entries.get(key)
    return entry !== undefined && entry.end >= 0
      && (entry.kind === 'string' ? entry.invalidAt === undefined : !entry.invalid)
  }

  private lengthNow(key: string, limit = Number.POSITIVE_INFINITY): number | undefined {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined
      return typeof field === 'string' ? field.length : undefined
    }
    const entry = this.#entries.get(key)
    if (entry?.kind !== 'string') return undefined
    if (entry.text !== undefined && entry.text.at === entry.end) return entry.text.length
    const read = entry.length ??= { at: entry.start, length: 0, text: '' }
    this.readString(entry, read, limit, false)
    return read.length
  }

  private textNow(key: string): string | undefined {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined
      return typeof field === 'string' ? field : undefined
    }
    const entry = this.#entries.get(key)
    if (entry?.kind !== 'string') return undefined
    if (entry.text === undefined && entry.end >= 0 && entry.needsDecoding && entry.invalidAt === undefined) {
      let text: string | undefined
      try {
        text = JSON.parse(`"${this.slice(entry.start, entry.end)}"`) as string
      } catch (_error) {
        // The incremental reader retains the valid prefix when complete text contains an invalid escape.
      }
      if (text !== undefined) entry.text = { at: entry.end, length: text.length, text }
    }
    const read = entry.text ??= { at: entry.start, length: 0, text: '' }
    this.readString(entry, read, Number.POSITIVE_INFINITY, true)
    return read.text
  }

  private textPrefixNow(key: string, maxLength: number): string | undefined {
    if (this.object !== undefined) {
      const field = Object.hasOwn(this.object, key) ? this.object[key] : undefined
      return typeof field === 'string' ? field.slice(0, maxLength) : undefined
    }
    const entry = this.#entries.get(key)
    if (entry?.kind !== 'string') return undefined
    const prefixes = entry.prefixes ??= new Map<number, StringRead>()
    let read = prefixes.get(maxLength)
    if (read === undefined) {
      read = { at: entry.start, length: 0, text: '' }
      prefixes.set(maxLength, read)
    }
    this.readString(entry, read, maxLength, true)
    return read.text
  }

  private valueNow(key: string): JsonValue | undefined {
    if (this.object !== undefined) {
      if (!Object.hasOwn(this.object, key)) return undefined
      const field = this.object[key]
      return typeof field === 'string' ? undefined : field
    }
    const entry = this.#entries.get(key)
    if (entry?.kind !== 'value' || entry.end < 0 || entry.invalid) return undefined
    if (entry.parsed === undefined) {
      try {
        entry.parsed = JSON.parse(this.slice(entry.start, entry.end)) as JsonValue
      } catch (_error) {
        // Unread values retain only their ranges; a requested malformed value has no parsed result.
        entry.invalid = true
        this.#invalidValue = true
      }
    }
    return entry.parsed
  }

  private chunkAt(at: number): number {
    let low = 0
    let high = this.#ends.length
    while (low < high) {
      const mid = (low + high) >>> 1
      if ((this.#ends[mid] as number) <= at) low = mid + 1
      else high = mid
    }
    return low
  }

  /** Materialize only a requested range, never the cumulative source. */
  private slice(start: number, end: number): string {
    if (start >= end) return ''
    const first = this.chunkAt(start)
    const last = this.chunkAt(end - 1)
    const base = first === 0 ? 0 : this.#ends[first - 1] as number
    if (first === last) return (this.chunks[first] as string).slice(start - base, end - base)
    const parts = [(this.chunks[first] as string).slice(start - base)]
    for (let i = first + 1; i < last; i++) parts.push(this.chunks[i] as string)
    parts.push((this.chunks[last] as string).slice(0, end - (this.#ends[last - 1] as number)))
    return parts.join('')
  }

  private readString(
    entry: Extract<Entry, { kind: 'string' }>,
    read: StringRead,
    limit: number,
    materialize: boolean,
  ): void {
    const end = Math.min(entry.end < 0 ? this.#consumed : entry.end,
      entry.invalidAt ?? Number.POSITIVE_INFINITY, this.#invalidAt ?? Number.POSITIVE_INFINITY)
    if (!entry.needsDecoding) {
      const length = Math.min(end - read.at, limit - read.length)
      if (length <= 0) return
      if (materialize) read.text += this.slice(read.at, read.at + length)
      read.at += length
      read.length += length
      return
    }
    let chunkIndex = this.chunkAt(read.at)
    while (read.at < end && read.length < limit) {
      const base = chunkIndex === 0 ? 0 : this.#ends[chunkIndex - 1] as number
      const chunk = this.chunks[chunkIndex] as string
      const remaining = chunk.slice(read.at - base, Math.min(chunk.length, end - base))
      const boundary = remaining.search(CONTENT_ESCAPE)
      const length = Math.min(boundary < 0 ? remaining.length : boundary, limit - read.length)
      if (length > 0) {
        if (materialize) read.text += remaining.slice(0, length)
        read.at += length
        read.length += length
        if (read.at === base + chunk.length) chunkIndex++
        continue
      }
      const type = remaining.length > 1 ? remaining[1]
        : read.at + 1 < end ? (this.chunks[chunkIndex + 1] as string)[0] : undefined
      let decoded: string | undefined
      let width = 2
      if (remaining[0] === '\\' && type === undefined && entry.end < 0) return
      if (remaining[0] === '\\' && type === 'u') {
        const hex = this.slice(read.at + 2, Math.min(end, read.at + 6))
        let valid = true
        for (let i = 0; i < hex.length; i++) if (!isHex(hex[i] as string)) valid = false
        if (valid) {
          if (hex.length < 4 && entry.end < 0) return
          if (hex.length === 4) decoded = String.fromCharCode(Number.parseInt(hex, 16))
        }
        width = 6
      } else if (remaining[0] === '\\' && type !== undefined) {
        decoded = SIMPLE_ESCAPES[type]
      }
      if (decoded === undefined) {
        entry.invalidAt = read.at
        this.#invalidValue = true
        return
      }
      if (materialize) read.text += decoded
      read.length++
      read.at += width
      while (chunkIndex < this.chunks.length && read.at >= (this.#ends[chunkIndex] as number)) chunkIndex++
    }
  }

  /** Locate new field ranges without decoding or parsing their contents. */
  private scan(): void {
    if (this.object !== undefined || this.#consumed === this.#size) return
    for (let i = this.chunkAt(this.#consumed); i < this.chunks.length && this.#invalidAt === undefined; i++) {
      const pending = this.chunks[i] as string
      const base = i === 0 ? 0 : this.#ends[i - 1] as number
      for (let index = this.#consumed - base; index < pending.length && this.#mode !== 'invalid'; index++) {
        if (this.#mode === 'string' || (this.#mode === 'nested' && this.#nestedInString)) {
          const end = this.stringBoundary(pending, index)
          this.#consumed += end - index
          index = end
          if (index === pending.length) break
        }
        this.step(pending[index] as string, this.#consumed)
        this.#consumed++
      }
    }
  }

  /** Only raw quotes and their preceding backslash runs can terminate a string. */
  private stringBoundary(fragment: string, start: number): number {
    let at = start
    while (true) {
      const quote = fragment.indexOf('"', at)
      const end = quote < 0 ? fragment.length : quote
      if (this.#mode === 'string') {
        const entry = this.#current as Extract<Entry, { kind: 'string' }>
        if (!entry.needsDecoding && CONTENT_ESCAPE.test(fragment.slice(at, end))) entry.needsDecoding = true
      }
      let slashStart = end
      while (slashStart > at && fragment[slashStart - 1] === '\\') slashStart--
      const escaped = ((end - slashStart) % 2 === 1) !== (slashStart === at && this.#escape)
      this.#escape = quote < 0 && escaped
      if (quote < 0 || !escaped) return end
      at = quote + 1
    }
  }

  private step(c: string, at: number): void {
    switch (this.#mode) {
      case 'root':
        if (isWhitespace(c)) return
        if (c === '{') { this.#mode = 'key-or-end'; return }
        this.fail(); return
      case 'key-or-end':
        if (isWhitespace(c)) return
        if (c === '}') { this.#mode = 'closed'; return }
        if (c === '"') { this.beginKey(at); return }
        this.fail(); return
      case 'key-only':
        if (isWhitespace(c)) return
        if (c === '"') { this.beginKey(at); return }
        this.fail(); return
      case 'key':
        this.stepKey(c, at); return
      case 'colon':
        if (isWhitespace(c)) return
        if (c === ':') { this.#mode = 'value'; return }
        this.fail(); return
      case 'value':
        this.beginValue(c, at); return
      case 'string': {
        const entry = this.#current as Extract<Entry, { kind: 'string' }>
        entry.end = at
        this.#current = null
        this.#mode = 'comma-or-end'
        return
      }
      case 'scalar':
        this.stepScalar(c, at); return
      case 'nested':
        this.stepNested(c, at); return
      case 'comma-or-end':
        if (isWhitespace(c)) return
        if (c === ',') { this.#mode = 'key-only'; return }
        if (c === '}') { this.#mode = 'closed'; return }
        this.fail(); return
      case 'closed':
        if (isWhitespace(c)) return
        this.fail(); return
      /* v8 ignore next 2 -- scan() stops stepping once the view is invalid. */
      case 'invalid':
        return
      /* v8 ignore next 2 -- Every scanner mode has a handler above. */
      default:
        assertNever(this.#mode)
    }
  }

  private fail(): void {
    this.#invalidAt = this.#consumed
    this.#mode = 'invalid'
    this.#current = null
  }

  private beginKey(at: number): void {
    this.#mode = 'key'
    this.#keyStart = at + 1
    this.#keyEscaped = false
    this.#escape = false
  }

  private stepKey(c: string, at: number): void {
    if (c < ' ') { this.fail(); return }
    if (this.#escape) { this.#escape = false; return }
    if (c === '\\') { this.#escape = true; this.#keyEscaped = true; return }
    if (c !== '"') return
    const raw = this.slice(this.#keyStart, at)
    if (this.#keyEscaped) {
      try {
        this.#key = JSON.parse(`"${raw}"`) as string
      } catch (_error) {
        // Invalid key escapes prevent identifying subsequent fields.
        this.fail()
        return
      }
    } else {
      this.#key = raw
    }
    this.#mode = 'colon'
  }

  private open(entry: Entry): void {
    if (!this.#entries.has(this.#key)) this.#order.push(this.#key)
    this.#entries.set(this.#key, entry)
    this.#current = entry
  }

  private beginValue(c: string, at: number): void {
    if (isWhitespace(c)) return
    if (c === '"') {
      this.open({
        kind: 'string', start: at + 1, end: -1, needsDecoding: false, invalidAt: undefined,
        length: undefined, text: undefined, prefixes: undefined,
      })
      this.#escape = false
      this.#mode = 'string'
      return
    }
    if (c === '}' || c === ',' || c === ':' || c === ']') { this.fail(); return }
    this.open({ kind: 'value', start: at, end: -1, parsed: undefined, invalid: false })
    if (c === '{' || c === '[') {
      this.#mode = 'nested'
      this.#nestedEnds = [c === '{' ? '}' : ']']
      this.#nestedInString = false
      this.#escape = false
      return
    }
    this.#mode = 'scalar'
  }

  private stepScalar(c: string, at: number): void {
    if (c !== ',' && c !== '}' && !isWhitespace(c)) return
    this.closeValue(at)
    this.#mode = c === ',' ? 'key-only' : c === '}' ? 'closed' : 'comma-or-end'
  }

  private stepNested(c: string, at: number): void {
    if (this.#nestedInString) {
      this.#nestedInString = false
      return
    }
    if (c === '"') { this.#nestedInString = true; return }
    if (c === '{' || c === '[') { this.#nestedEnds.push(c === '{' ? '}' : ']'); return }
    if (c === '}' || c === ']') {
      if (this.#nestedEnds.pop() !== c) { this.fail(); return }
      if (this.#nestedEnds.length === 0) {
        this.closeValue(at + 1)
        this.#mode = 'comma-or-end'
      }
    }
  }

  private closeValue(end: number): void {
    const entry = this.#current as Extract<Entry, { kind: 'value' }>
    entry.end = end
    this.#current = null
  }
}

export type PartialArguments = Pick<DefaultPartialArguments, keyof DefaultPartialArguments>
export interface PartialArgumentsConstructor {
 new(): PartialArguments
 readonly EMPTY: PartialArguments
 fromText(text: string): PartialArguments
 fromObject(value: unknown): PartialArguments
}
export const PartialArguments: PartialArgumentsConstructor = DefaultPartialArguments

/** Display text preparation for model reasoning. */

/**
 * Prepare complete or streaming reasoning for display.
 * @param text - original complete or streaming reasoning.
 * @returns display text, or empty text when no displayable content is available.
 */
export function reasoningText(text: string): string {
  if (text[0] !== '<') return text
  /* v8 ignore start -- Custom rendering behavior is outside unit coverage. */
  const opening = '<signature>'
  if (opening.startsWith(text)) return ''
  if (!text.startsWith(opening)) return text
  const closing = '</signature>'
  const end = text.indexOf(closing, opening.length)
  if (end === -1) return ''
  let start = end + closing.length
  while (start < text.length) {
    if (text[start] === '\n') start++
    else if (text[start] === '\r' && text[start + 1] === '\n') start += 2
    else break
  }
  return text.slice(start)
  /* v8 ignore stop */
}

function activity(name: string): RunningProcessActivity {
  if (name === 'read') return 'read'
  if (name === 'read_image') return 'readImage'
  if (name === 'grep' || name === 'glob' || name.endsWith('_inspect')) return 'search'
  if (name === 'write') return 'write'
  if (name === 'edit' || name === 'apply_patch') return 'edit'
  if (['bash', 'pwsh', 'exec_command', 'write_stdin'].includes(name) || name.startsWith('terminal_')) return 'commands'
  if (name === 'run_code') return 'code'
  if (name === 'web_search') return 'webSearch'
  if (name === 'web_fetch') return 'webFetch'
  if (name === 'subagent' || name.startsWith('subagent_')) return 'subagents'
  if (['todo_write', 'create_goal', 'update_goal', 'get_goal'].includes(name)) return 'plan'
  if (name === 'ask_user_question' || name === 'request_user_input') return 'questions'
  return 'tools'
}

const LIVE_TOOL_DETAIL_MAX_CHARS = 160
const LIVE_TOOL_DETAIL_PREFIX_CHARS = 512
const LIVE_TOOL_DETAIL_SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const LIVE_TOOL_DETAIL_KEYS = [
  'title', 'description', 'objective', 'task', 'task_name', 'name', 'question', 'questions', 'prompt', 'message',
  'command', 'cmd', 'queries', 'query', 'pattern', 'url', 'uri', 'file_path', 'path', 'target', 'action', 'status',
] as const

interface NormalizedDetail {
  readonly text: string
  readonly truncated: boolean
}

function normalizeLiveToolText(text: string): NormalizedDetail {
  const normalized = text.replace(/\s+/g, ' ').trim()
  if (normalized.length <= LIVE_TOOL_DETAIL_MAX_CHARS) return { text: normalized, truncated: false }
  const chars: string[] = []
  for (const { segment } of LIVE_TOOL_DETAIL_SEGMENTER.segment(normalized)) {
    if (chars.length === LIVE_TOOL_DETAIL_MAX_CHARS) {
      return {
        text: `${chars.slice(0, LIVE_TOOL_DETAIL_MAX_CHARS - 1).join('').trimEnd()}…`,
        truncated: true,
      }
    }
    chars.push(segment)
  }
  return { text: normalized, truncated: false }
}

function normalizeLiveToolDetail(value: unknown): string {
  const text = typeof value === 'string'
    ? value
    : Array.isArray(value) && value.every(item => typeof item === 'string')
      ? value.join(', ')
      : ''
  return normalizeLiveToolText(text).text
}

function argumentTextDetail(args: ToolArgs, key: string): string | undefined {
  let limit = LIVE_TOOL_DETAIL_PREFIX_CHARS
  while (true) {
    let prefix = args.textPrefix(key, limit)
    if (prefix === undefined) return undefined
    const last = prefix.charCodeAt(prefix.length - 1)
    if (last >= 0xd800 && last <= 0xdbff) {
      // The extra prefix read also observes a low surrogate arriving in a later delta.
      const extended = args.textPrefix(key, limit + 1) as string
      const next = extended.charCodeAt(prefix.length)
      if (next >= 0xdc00 && next <= 0xdfff) {
        prefix = extended
        limit++
      } else if (extended.length === prefix.length && !args.isSealed && !args.complete(key)) {
        prefix = prefix.slice(0, -1)
      }
    }
    const detail = normalizeLiveToolText(prefix)
    if (detail.truncated || !args.stringExceeds(key, limit)) return detail.text
    limit *= 2
  }
}

function questionDetail(value: unknown): string {
  if (!Array.isArray(value)) return ''
  for (const item of value) {
    if (item === null || typeof item !== 'object') continue
    const detail = normalizeLiveToolDetail(Reflect.get(item, 'question'))
    if (detail !== '') return detail
  }
  return ''
}

function liveReasoningDetail(nodes: readonly ChatNode[]): string {
  for (let nodeIndex = nodes.length - 1; nodeIndex >= 0; nodeIndex--) {
    const node = nodes[nodeIndex]
    if (node?.kind !== 'assistant-step' || node.data.status !== 'running') continue
    for (let blockIndex = node.data.blocks.length - 1; blockIndex >= 0; blockIndex--) {
      const block = node.data.blocks[blockIndex]
      if (block?.kind !== 'reasoning') continue
      const paragraphs = reasoningText(block.text).split(/\r?\n[\t ]*\r?\n/)
      for (let paragraphIndex = paragraphs.length - 1; paragraphIndex >= 0; paragraphIndex--) {
        const detail = normalizeLiveToolDetail(paragraphs[paragraphIndex]?.replaceAll('**', ''))
        if (detail !== '') return detail
      }
    }
  }
  return ''
}

/**
 * One-line task detail from the argument view, read the same way while the
 * arguments stream and after dispatch: the first detail key present with text
 * so far or a closed value. Without one, the tool name stands in once no further
 * field can arrive; a field still to come is not named early.
 */
function liveToolDetail(name: string, args: ToolArgs): string {
  for (const key of LIVE_TOOL_DETAIL_KEYS) {
    if (!args.has(key)) continue
    const detail = key === 'questions'
      ? questionDetail(args.value(key))
      : argumentTextDetail(args, key) ?? normalizeLiveToolDetail(args.value(key))
    if (detail !== '') return detail
  }
  return args.closed() ? normalizeLiveToolDetail(name) : ''
}

/**
 * Rank categories by distinct call count, breaking ties by first appearance.
 * A group whose members are all Context reports one `context` category counting those members; Context beside other members adds no count.
 * @param nodes - process members, including recursive tools.
 * @returns all ranked categories and the latest running tool category and bounded task detail.
 */
export function processActivity(nodes: readonly ChatNode[]): ProcessActivitySummary {
  const counts = new Map<ProcessActivity, number>()
  const seen = new Set<string>()
  let running: RunningProcessActivity | undefined
  let runningDetail = ''
  let runningTime = -Infinity
  let preparing: boolean | undefined
  const visit = (tool: ToolCallBlock): void => {
    if (seen.has(tool.callId)) return
    seen.add(tool.callId)
    const call = isRunningTool(tool) ? tool : tool.call
    if (call !== null) {
      const kind = activity(call.name)
      if (isRunningTool(tool) && tool.time >= runningTime) {
        running = kind
        preparing = tool.phase === 'preparing'
        runningDetail = liveToolDetail(tool.name, tool.args)
        runningTime = tool.time
      }
      counts.set(kind, (counts.get(kind) ?? 0) + 1)
    }
    for (const child of tool.subCalls) visit(child)
  }
  for (const node of nodes) {
    if (node.kind === 'tool-call') visit(node.data.root)
  }
  if (running === undefined) runningDetail = liveReasoningDetail(nodes)
  if (nodes.length > 0 && nodes.every(node => node.kind === 'context')) counts.set('context', nodes.length)
  return {
    counts: [...counts].map(([kind, count]) => ({ kind, count })).sort((a, b) => b.count - a.count),
    running,
    runningDetail,
    ...preparing ? { preparing: true } : {},
  }
}
function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

function readString(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' && value.length > 0 ? value : null
}

function collect(source: Record<string, unknown>, member: string, field: string): string[] {
  const list = source[member]
  if (!Array.isArray(list)) return []
  const seen: string[] = []
  for (const entry of list) {
    const record = asRecord(entry)
    const value = record === null ? null : readString(record, field)
    if (value !== null && !seen.includes(value)) seen.push(value)
  }
  return seen
}

function joined(names: string[]): string | null {
  return names.length > 0 ? names.join(', ') : null
}

/** Forms Chat presents structurally; unknown merge-extensible values remain opaque. */
const KNOWN_FORMS: readonly KnownContextForm[] = [
  'instructions', 'catalog', 'snapshot', 'notice', 'relay', 'recall',
]

/**
 * Read the target-supported presentation form from a durable message source.
 * @param source - Logged `user/message` source.
 * @returns Supported form, or null for the opaque presentation.
 */
export function contextForm(source: unknown): KnownContextForm | null {
  const record = asRecord(source)
  const form = record === null ? null : readString(record, 'form')
  return form !== null && (KNOWN_FORMS as readonly string[]).includes(form)
    ? form as KnownContextForm
    : null
}

/**
 * Project a durable message source to the Chat row's role and producer label.
 * @param source - Logged `user/message` source.
 * @returns Role and label rendered by Chat.
 */
export function contextProducer(source: unknown): ContextProducerView {
  const record = asRecord(source)
  const kind = record === null ? null : readString(record, 'kind')
  if (record === null || kind === null) return { role: 'inject', label: null }
  switch (kind) {
    case 'session-reference':
      return { role: 'recall', label: joined(collect(record, 'references', 'label')) ?? kind }
    case 'agent-instructions':
      return { role: 'inject', label: joined(collect(record, 'changes', 'path')) ?? kind }
    case 'skill-invocation':
      return { role: 'inject', label: readString(record, 'name') ?? kind }
    default:
      // MessageSourceMap is merge-extensible; keep an unknown producer
      // visible by its durable kind.
      return { role: 'inject', label: kind }
  }
}
/**
 * Own one initially collapsed disclosure without an external subscription.
 * @param version - reset generation; unchanged generations retain local open state.
 * @returns the open state, an explicit setter, and a toggle action.
 */
export function useDisclosure(version = 0): ReturnType<UseDisclosure> {
  const [expandedVersion, setExpandedVersion] = useState<number | null>(null)
  const expanded = expandedVersion === version
  const setExpanded = useCallback((open: boolean) => {
    setExpandedVersion(open ? version : null)
  }, [version])
  const toggle = useCallback(() => {
    setExpandedVersion(previous => previous === version ? null : version)
  }, [version])
  return { expanded, setExpanded, toggle }
}

/**
 * Bind a Hook without subscribing until a component calls it.
 * @param reset - stable source whose version advances when the seat is hidden by its Turn.
 * @returns a Hook with independent open state for each invocation.
 */
export function bindDisclosure(reset: ObservableSnapshot<number>): UseDisclosure {
  const subscribe = (listener: () => void) => reset.subscribe(listener)
  const getSnapshot = () => reset.getSnapshot()
  return function useBoundDisclosure() {
    const version = useSyncExternalStore(subscribe, getSnapshot)
    return useDisclosure(version)
  }
}

/**
 * Bind an externally controlled disclosure for the root row of a rendered tool node,
 * while nested sub-call rows fall back to independent local disclosure state.
 * @param reset - Stable source whose version resets local nested disclosures.
 * @param openStore - Stable source of the root disclosure state.
 * @param onOpenChange - Request a controlled root disclosure change.
 * @returns Hook shared by the root and its nested rows.
 */
export function bindControlledDisclosure(
  reset: ObservableSnapshot<number>,
  openStore: ObservableSnapshot<boolean>,
  onOpenChange: (open: boolean) => void,
): UseDisclosure {
  let ownerToken: symbol | null = null
  const subscribeOpen = (listener: () => void) => openStore.subscribe(listener)
  const getOpen = () => openStore.getSnapshot()
  const subscribeReset = (listener: () => void) => reset.subscribe(listener)
  const getReset = () => reset.getSnapshot()

  return function useControlledOrBoundDisclosure() {
    const tokenRef = useRef<symbol | null>(null)
    if (tokenRef.current === null) {
      tokenRef.current = Symbol('controlled-disclosure')
    }
    const token = tokenRef.current
    const [isOwner, setIsOwner] = useState<boolean>(() => {
      if (ownerToken === null || ownerToken === token) {
        ownerToken = token
        return true
      }
      return false
    })

    useEffect(() => {
      if (ownerToken === null || ownerToken === token) {
        ownerToken = token
        setIsOwner(true)
      }
      return () => {
        if (ownerToken === token) ownerToken = null
      }
    }, [token])

    const controlledOpen = useSyncExternalStore(subscribeOpen, getOpen)
    const version = useSyncExternalStore(subscribeReset, getReset)
    const local = useDisclosure(version)

    const setExpanded = useCallback((open: boolean) => {
      onOpenChange(open)
    }, [])
    const toggle = useCallback(() => {
      onOpenChange(!openStore.getSnapshot())
    }, [])

    if (isOwner) {
      return { expanded: controlledOpen, setExpanded, toggle }
    }
    return local
  }
}
/** One numeric value or localized unit in an elapsed-time label. */
export interface RunDurationPart {
  readonly text: string
  readonly numeric: boolean
}

/**
 * Build elapsed-time fragments for both live and completed Turn labels.
 * @param ms - elapsed milliseconds; negatives clamp to zero and fractions floor.
 * @param t - translate seat supplying units and their trailing spacing.
 * @returns numbers and localized units in display order, without leading zeros;
 * minutes start at 60 seconds and hours at 60 minutes.
 */
export function formatRunDuration(ms: number, t: RunDurationTranslate): RunDurationPart[] {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor(total / 60) % 60
  const seconds = total % 60
  const parts: RunDurationPart[] = []
  if (hours > 0) parts.push({ text: String(hours), numeric: true }, { text: t('duration.hourUnit'), numeric: false })
  if (total >= 60) parts.push({ text: String(minutes), numeric: true }, { text: t('duration.minuteUnit'), numeric: false })
  parts.push({ text: String(seconds), numeric: true }, { text: t('duration.secondUnit'), numeric: false })
  return parts
}

/** The host owns locale validation and interpolation; unknown extension keys may fall back locally. */
export type ChatTranslate = { translate(key: string, params?: Record<string, string | number>): string }['translate']
export type RunDurationTranslate = ChatTranslate
export interface MarkdownLabels {
  readonly code: { readonly copyLabel: string; readonly copiedLabel: string; readonly toolbarLabels: { readonly codeLabel: string; readonly wrapLabel: string; readonly unwrapLabel: string } }
  readonly footnotes: string
}
export function markdownLabels(t: ChatTranslate): MarkdownLabels {
  return { code: { copyLabel: t('copy'), copiedLabel: t('copied'), toolbarLabels: { codeLabel: t('codeBlock.title'), wrapLabel: t('codeBlock.wrap'), unwrapLabel: t('codeBlock.unwrap') } }, footnotes: t('markdown.footnotes') }
}
export function isRunningTool(block: ToolCallBlock): block is RunningToolCall { return !('kind' in block) }
export type UseDisclosure = () => { readonly expanded: boolean; readonly setExpanded: (open: boolean) => void; readonly toggle: () => void }
export type UseGroupAction = (hidden: boolean, reveal: () => void) => RefObject<HTMLDivElement>
export interface ChatNodeHookContext {
  readonly turnData: ConversationLocationDataStore<ConversationTurnDataMap> | undefined
  readonly disclosureReset: ObservableSnapshot<number>
  readonly useGroupAction: UseGroupAction
  readonly useDisclosureOverride?: UseDisclosure | undefined
}
export interface SnapshotSelectorHook<Snapshot> {
  <Value>(selector: (snapshot: Snapshot) => Value, equal?: (left: Value, right: Value) => boolean): Value
}
export interface KeyedSnapshotSelectorHook<Snapshot> {
  (key: string): Snapshot | undefined
  <Value>(key: string, selector: (snapshot: Snapshot | undefined) => Value, equal?: (left: Value, right: Value) => boolean): Value
}
export interface ChatNodeOwnerProps {
  groupPart?: string
  cwd?: string | undefined
  openFile: (path: string, options?: { readonly line?: number; readonly signal?: AbortSignal }) => void
  inspectCall: ((callId: string) => void) | undefined
  forkAt: (seq: number) => void
  loadImage: MessageImageLoader
  leadingTailActions?: ReactNode
  extraTailActions?: ReactNode
  trailingTailActions?: ReactNode
  fallbackUsageAction?: ReactNode
  tailActionsReveal?: 'always' | 'hover'
  disclosureOpen?: boolean
  onDisclosureOpenChange?: (open: boolean) => void
  leadingHandle?: LeadingHandleOptions | undefined
}
export interface ChatStoreState {
  turnProcesses: { readonly turn: number; readonly answerStep: number; readonly collapsed?: true }[]
}
export interface ChatStoreActions { setTurnProcessOpen(turn: number, answerStep: number, open: boolean): void }
export interface ChatPresentationPolicy {
  readonly foldCompletedTurns: boolean
  readonly foldedReplies: 'all' | 'final'
}
export interface UserContentInput {
  readonly content: UserContentData
  readonly loadImage: MessageImageLoader
  readonly facts: Readonly<Record<string, unknown>>
  readonly interactive?: boolean
  readonly ellipsis?: boolean
}
export type RenderChatNode = (
  name: 'conversation.chat.node', owner: ChatNodeOwnerProps & { readonly node: ChatNode },
  options: { readonly entryKey: ChatNode['kind']; readonly hookContext: ChatNodeHookContext },
) => ReactNode
export interface RenderFactorySlot {
  (name: 'conversation.chat.user.content', props: UserContentInput): ReactNode
  (name: 'conversation.chat.reasoning.content', props: { readonly text: string; readonly running: boolean; readonly labels?: MarkdownLabels }): ReactNode
}
export interface ChatFlowSlotProps extends ChatNodeOwnerProps {
  readonly entries: readonly RenderEntry[]
  readonly pendingInputs: readonly (PendingSubmission | PendingSteeringInput)[]
  readonly lastInputTurn: number | undefined
  readonly deferCollapse: boolean
  readonly filteredGroups?: ReadonlyMap<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>> | undefined
  readonly filteredNodes?: ReadonlyMap<string, ChatNode> | undefined
  readonly useSession: SnapshotSelectorHook<{ readonly running: boolean }>
  readonly useChat: SnapshotSelectorHook<ChatSnapshot>
  readonly useChatNode: KeyedSnapshotSelectorHook<ChatConversationViewNode | undefined>
  readonly useChatNodeBottom: KeyedSnapshotSelectorHook<boolean>
  readonly useChatNodeProcess: KeyedSnapshotSelectorHook<ChatTurnProcessPresentation | undefined>
  readonly usePresentation: SnapshotSelectorHook<ChatPresentationPolicy>
  readonly useConnectionState: SnapshotSelectorHook<'connected' | 'connecting' | 'disconnected'>
  readonly useStore: SnapshotSelectorHook<ChatStoreState>
  readonly actions: ChatStoreActions
  readonly renderSlot: RenderChatNode
  readonly renderFactorySlot: RenderFactorySlot
  readonly t: ChatTranslate
  readonly useGroupAction: UseGroupAction
}
export interface ChatFlowContextOsProps {
  readonly sessionId: string
  readonly state: WorkspaceViewState
  readonly reconciledItems: readonly ReconciledFlowItem[]
  readonly turnByOccurrenceKey: ReadonlyMap<string, number>
  readonly error: string | null
  readonly loading: boolean
  readonly setState: (next: WorkspaceViewState | null | ((previous: WorkspaceViewState | null) => WorkspaceViewState | null)) => void
  readonly refresh: (force?: boolean) => Promise<WorkspaceViewState | null>
  readonly loadAll?: () => Promise<WorkspaceViewState>
  readonly loadDetail?: (placementId: string) => Promise<ChainNodeView>
  readonly pendingScrollPlacementId: string | null
  readonly clearPendingScroll: () => void
  readonly registerFloatingActions?: ((actions: { run: () => void; openTraces: () => void } | null) => void) | undefined
  readonly onFloatingBusyChange?: ((busy: boolean) => void) | undefined
}
export interface ChatNodeSeatProps extends ChatNodeOwnerProps {
  readonly nodeKey: string
  readonly filteredNode?: ChatNode | undefined
  readonly readingTurn?: number | undefined
  readonly bypassProcessFolding?: boolean | undefined
  readonly nodeStore: ChatNodeStore
  readonly useChatNode: ChatFlowSlotProps['useChatNode']
  readonly useChatNodeProcess: ChatFlowSlotProps['useChatNodeProcess']
  readonly usePresentation: ChatFlowSlotProps['usePresentation']
  readonly useStore: ChatFlowSlotProps['useStore']
  readonly actions: ChatFlowSlotProps['actions']
  readonly renderSlot: ChatFlowSlotProps['renderSlot']
  readonly t: ChatTranslate
  readonly useChatNodeBottom: ChatFlowSlotProps['useChatNodeBottom']
  readonly deferCollapse: boolean
  readonly useGroupAction: UseGroupAction
}
export interface MessageIconActionsProps {
  text: string
  time?: number | undefined
  clock: 'start' | 'end'
  onBranch?: (() => void) | undefined
  branchUnavailable?: boolean | undefined
  className?: string | undefined
  leadingActions?: ReactNode
  extraActions?: ReactNode
  trailingActions?: ReactNode
  usageAction?: ReactNode
  t: ChatTranslate
}
export interface CompactionItemProps {
  node: CompactionSummaryNode
  title?: string
  fallbackSummary?: string | null
  t: ChatTranslate
  open?: boolean | undefined
  onOpenChange?: ((open: boolean) => void) | undefined
}
export interface RunningStatusProps { readonly startTime: number | undefined; readonly paused: boolean; readonly holding?: boolean; readonly t: ChatTranslate }
export interface PendingSteeringBubbleProps { content: readonly unknown[]; loadImage: MessageImageLoader; renderFactorySlot: RenderFactorySlot; t: ChatTranslate }
export interface PendingSubmissionBubbleProps { submission: PendingSubmission; loadImage: MessageImageLoader; renderFactorySlot: RenderFactorySlot; t: ChatTranslate }
export const defaultHostUtils = { isRunningTool, processActivity, contextForm, contextProducer, markdownLabels, formatRunDuration, bindControlledDisclosure, PartialArguments } as const
export interface ChatExtensionHostKit {
  readonly components: {
    readonly ChatNodeSeat: ComponentType<ChatNodeSeatProps>
    readonly CompactionItem: ComponentType<CompactionItemProps>
    readonly MessageIconActions: ComponentType<MessageIconActionsProps>
    readonly RunningStatus: ComponentType<RunningStatusProps>
    readonly PendingSteeringBubble: ComponentType<PendingSteeringBubbleProps>
    readonly PendingSubmissionBubble: ComponentType<PendingSubmissionBubbleProps>
  }
  readonly utils: {
    readonly isRunningTool: typeof isRunningTool
    readonly processActivity: typeof processActivity
    readonly contextForm: typeof contextForm
    readonly contextProducer: typeof contextProducer
    readonly markdownLabels: typeof markdownLabels
    readonly formatRunDuration: typeof formatRunDuration
    readonly bindControlledDisclosure: typeof bindControlledDisclosure
    readonly PartialArguments: PartialArgumentsConstructor
  }
  readonly styles: {
    readonly messageItem: Readonly<Record<string, string>>
    readonly turnProcessNodeView: Readonly<Record<string, string>>
    readonly messageIconActions: Readonly<Record<string, string>>
  }
}
export const HostKitContext = createContext<ChatExtensionHostKit | null>(null)
export function HostKitProvider({ kit, children }: { readonly kit: ChatExtensionHostKit; readonly children: ReactNode }): ReactElement {
  return <HostKitContext.Provider value={kit}>{children}</HostKitContext.Provider>
}
export function useHostKit(): ChatExtensionHostKit {
  const kit = useContext(HostKitContext)
  if (kit === null) throw new Error('ContextOS requires a HostKitProvider')
  return kit
}
export interface ChatViewExtensionInput {
  readonly sessionId: string
  readonly running: boolean
  readonly blank: boolean
  readonly sessionRow: unknown
  readonly agentPreset: unknown
  readonly chatSnapshot: ChatSnapshot
  readonly entries: readonly RenderEntry[]
  readonly order: readonly string[]
  readonly groupedChat: ConversationGroupedView<ConversationGroupData<'chat'>> | undefined
  readonly turnNavigationItems: readonly TurnNavigationItem[]
}
export interface ChatViewExtensionScrollOverride {
  readonly order: readonly string[]
  readonly lastKey: string | null
  readonly turns: readonly TurnNavigationItem[]
  readonly disableHistoryPaging?: boolean
  readonly disableDeferCollapse?: boolean
  readonly firstSeq?: number | null
  readonly releaseFollowToken?: number
}
export interface ChatViewExtensionRawFilter {
  readonly entries: readonly RenderEntry[]
  readonly order: readonly string[]
  readonly railItems: readonly TurnRailItem[]
  readonly loadedTurns: readonly TurnNavigationItem[]
  readonly filteredGroups?: ReadonlyMap<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>
  readonly filteredNodes?: ReadonlyMap<string, ChatNode>
}
export interface ChatViewNavigatorSlotProps {
  readonly items: readonly TurnRailItem[]
  readonly activeTurn: number | null
  readonly busyTurn: number | null
  readonly initialized: boolean
  readonly onNavigate: (item: TurnRailItem) => void
  readonly scrollContainerRef: RefObject<HTMLDivElement | null>
  readonly flowColumnRef: RefObject<HTMLDivElement | null>
  readonly t: ChatFlowSlotProps['t']
}
export interface ChatViewExtensionOverride {
  readonly hasFloatingBar?: boolean
  readonly renderFloatingBar?: () => ReactNode
  readonly renderFlow?: (flowProps: ChatFlowSlotProps, hostKit: ChatExtensionHostKit) => ReactNode
  readonly renderNavigator?: (props: ChatViewNavigatorSlotProps, hostKit: ChatExtensionHostKit) => ReactNode
  readonly scrollOverride?: ChatViewExtensionScrollOverride | null
  readonly rawFilter?: ChatViewExtensionRawFilter | null
  readonly hideLoadOlder?: boolean
}
export interface ChatViewExtensionWrapperProps {
  readonly input: ChatViewExtensionInput
  readonly hostKit: ChatExtensionHostKit
  readonly children: (override: ChatViewExtensionOverride | null) => ReactElement
}
export interface ChatViewExtension { readonly id: string; readonly priority?: number; readonly Wrapper: ComponentType<ChatViewExtensionWrapperProps> }
export interface ChatExtensionRegistry {
  readonly extensions: ObservableSnapshot<readonly ChatViewExtension[]>
  register(extension: ChatViewExtension): () => void
}
