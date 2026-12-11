import type { SerializedBlock } from './types.ts'

const STORAGE_KEY = 'dsh.context-os.clipboard.v1'
const LEGACY_STORAGE_KEY = 'dsh.contextos.clipboard.v1'
const CLIPBOARD_MARKER_PREFIX = '<!-- DSH_CONTEXT_OS_CLIPBOARD_V1:'
const CLIPBOARD_MARKER_SUFFIX = ' -->'

const VALID_KINDS = new Set([
  'system',
  'runtime-context',
  'context',
  'user',
  'assistant',
  'reasoning',
  'tool-pair',
  'tool-exchange',
  'summary',
  'container',
  'file-ref',
  'note',
])

function isValidSerializedBlock(value: unknown, depth = 0): value is SerializedBlock {
  if (depth > 32 || !value || typeof value !== 'object') return false
  const rec = value as Record<string, unknown>
  if (typeof rec['kind'] !== 'string' || !VALID_KINDS.has(rec['kind'])) return false
  if (typeof rec['title'] !== 'string') return false
  if (rec['children'] !== undefined) {
    if (!Array.isArray(rec['children'])) return false
    if (!rec['children'].every((ch) => isValidSerializedBlock(ch, depth + 1))) return false
  }
  return true
}

function extractBlocksFromParsed(parsed: unknown): SerializedBlock[] | null {
  if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((b) => isValidSerializedBlock(b))) {
    return parsed
  }
  if (parsed && typeof parsed === 'object') {
    const rec = parsed as Partial<ClipboardPayload>
    if (rec.version === 1 && Array.isArray(rec.blocks) && rec.blocks.length > 0 && rec.blocks.every((b) => isValidSerializedBlock(b))) {
      return rec.blocks
    }
  }
  return null
}

interface ClipboardPayload {
  version: 1
  copiedAt: number
  plainText?: string
  blocks: SerializedBlock[]
}

function blockToMarkdown(block: SerializedBlock, depth = 0): string {
  const indent = '  '.repeat(depth)
  if (block.kind === 'container') {
    const inner = (block.children ?? []).map((c) => blockToMarkdown(c, depth + 1)).join('\n\n')
    return `${indent}### [Group] ${block.title}\n${inner}`
  }
  if (block.kind === 'tool-pair' && block.toolPair) {
    return `${indent}### [Tool] ${block.title}\n${indent}- Tool(${block.toolPair.result.name || block.toolPair.call.name}): ${block.toolPair.result.content}`
  }
  if (block.kind === 'tool-exchange' && block.toolExchange) {
    const parts = block.toolExchange.results.map((r) => `${indent}- Tool(${r.name}): ${r.content}`)
    return `${indent}### [Tool] ${block.title}\n${parts.join('\n')}`
  }
  return `${indent}### [${block.kind}] ${block.title}\n${block.text ?? ''}`
}

function encodeClipboardEnvelope(blocks: SerializedBlock[]): string {
  const plain = blocks.map((b) => blockToMarkdown(b)).join('\n\n---\n\n')
  const json = JSON.stringify({ version: 1, blocks }).replace(/-->/g, '--\\u003e')
  return `${plain}\n\n${CLIPBOARD_MARKER_PREFIX}${json}${CLIPBOARD_MARKER_SUFFIX}`
}

export function parseContextClipboardText(text: string): SerializedBlock[] | null {
  if (!text) return null
  const startIdx = text.lastIndexOf(CLIPBOARD_MARKER_PREFIX)
  if (startIdx !== -1) {
    const payloadStart = startIdx + CLIPBOARD_MARKER_PREFIX.length
    const endIdx = text.indexOf(CLIPBOARD_MARKER_SUFFIX, payloadStart)
    if (endIdx === -1) {
      throw new Error('ContextOS 剪贴板结构标记不完整，无法还原结构化上下文块')
    }
    const rawJson = text.slice(payloadStart, endIdx).trim().replace(/--\\u003e/g, '-->')
    let parsed: unknown
    try {
      parsed = JSON.parse(rawJson)
    } catch {
      throw new Error('ContextOS 剪贴板结构数据已损坏，无法还原结构化上下文块')
    }
    const blocks = extractBlocksFromParsed(parsed)
    if (!blocks) {
      throw new Error('ContextOS 剪贴板结构格式无效，无法还原结构化上下文块')
    }
    return blocks
  }
  return null
}

function readStoredPayload(): ClipboardPayload | null {
  for (const key of [STORAGE_KEY, LEGACY_STORAGE_KEY]) {
    try {
      const raw = localStorage.getItem(key)
      if (!raw) continue
      const parsed = JSON.parse(raw) as Partial<ClipboardPayload>
      if (
        parsed.version === 1
        && Array.isArray(parsed.blocks)
        && parsed.blocks.length > 0
        && parsed.blocks.every((b) => isValidSerializedBlock(b))
      ) {
        return {
          version: 1,
          copiedAt: typeof parsed.copiedAt === 'number' ? parsed.copiedAt : 0,
          ...(typeof parsed.plainText === 'string' ? { plainText: parsed.plainText } : {}),
          blocks: parsed.blocks,
        }
      }
    } catch {
      // Ignore parse error
    }
  }
  return null
}

export async function writeContextClipboard(blocks: SerializedBlock[]): Promise<void> {
  const plainText = encodeClipboardEnvelope(blocks)
  const payload: ClipboardPayload = {
    version: 1,
    copiedAt: Date.now(),
    plainText,
    blocks,
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore quota errors
  }
  try {
    await navigator.clipboard?.writeText?.(plainText)
  } catch {
    // Browser may deny clipboard access without HTTPS focus
  }
}

export function readStoredContextClipboard(): SerializedBlock[] {
  return readStoredPayload()?.blocks ?? []
}

/**
 * Prefer the live system clipboard text so external copies are never shadowed by a stale
 * localStorage entry:
 * 1. If system clipboard contains our structured ContextOS JSON marker, restore the blocks.
 * 2. If system clipboard matches the last written plainText, restore the cached blocks.
 * 3. If system clipboard contains other non-empty text, paste it as a fresh plain-text user block.
 * 4. Fall back to localStorage only when system clipboard reading is unavailable or empty.
 */
export async function readContextClipboardForPaste(): Promise<SerializedBlock[]> {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.readText === 'function') {
      const text = await navigator.clipboard.readText()
      if (text && text.trim().length > 0) {
        const structured = parseContextClipboardText(text)
        if (structured && structured.length > 0) {
          return structured
        }
        const stored = readStoredPayload()
        if (stored && stored.plainText === text && stored.blocks.length > 0) {
          return stored.blocks
        }
        return [
          {
            kind: 'user',
            title: text.trim().slice(0, 36) || 'Pasted Text',
            text,
          },
        ]
      }
    }
  } catch {
    // System clipboard read denied or unavailable; fall back to local cache
  }
  return readStoredContextClipboard()
}
