import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import {
  compileActiveView,
  effectiveChildren,
  type CompiledActiveView,
} from './active-view.ts'
import {
  isStrongSignatureReplayState,
  resolveToolCallProjection,
  resolveToolResultProjection,
} from './projection-overlay.ts'
import { computeCompiledAssistantReplayHash } from './step-translator.ts'
import type {
  AutoProjectionEntry,
  CanonicalMessage,
  ContextCursor,
  ContextNodeKind,
  ContextNodeMeta,
  ContextWorkspaceGraph,
  KvPrefixDiff,
  LoadedNodeContent,
  MaterializedContext,
  MaterializedItem,
  Placement,
  ToolCallDisplayMeta,
  ToolCallEntry,
  ToolExchangeBody,
  ToolPairBody,
  ToolResultEntry,
} from './types.ts'

export const MAX_LIVE_FILE_BYTES = 512 * 1024

export type SafeFileReadErrorCode =
  | 'EMPTY_PATH'
  | 'NO_ROOT'
  | 'FORBIDDEN_PATH'
  | 'NOT_FOUND'
  | 'NOT_REGULAR_FILE'
  | 'FILE_TOO_LARGE'
  | 'BINARY_FILE'
  | 'IO_ERROR'

export class SafeFileReadError extends Error {
  readonly code: SafeFileReadErrorCode
  readonly status: number
  readonly resolvedPath?: string

  constructor(
    code: SafeFileReadErrorCode,
    status: number,
    message: string,
    resolvedPath?: string,
  ) {
    super(message)
    this.name = 'SafeFileReadError'
    this.code = code
    this.status = status
    if (resolvedPath !== undefined) this.resolvedPath = resolvedPath
  }
}

export interface SafeWorkspaceFileReadOptions {
  /** Base directory for resolving relative paths. Defaults to allowedRoots[0]. */
  baseRoot?: string
  /** Permitted root directories (realpath-checked unless allowExternal is true). */
  allowedRoots: readonly string[]
  /** Optional escape hatch allowing reads outside allowedRoots. Default false. */
  allowExternal?: boolean
  /** Byte ceiling for file reads (default 512 KiB). */
  maxBytes?: number
}

export interface SafeWorkspaceFileReadResult {
  path: string
  resolvedPath: string
  content: string
  bytes: number
}

export function hashContent(input: string): string {
  return createHash('sha256').update(input).digest('hex')
}

/**
 * Narrow replay-signature hash for tool-exchange nodes: covers only the assistant
 * half (assistantText, reasoning, calls) so editing or pruning tool_result content
 * preserves thought signatures / replayState.
 */
export function computeToolExchangeReplayHash(exchange?: ToolExchangeBody): string {
  return hashContent(
    `tool-exchange-assistant:${JSON.stringify({
      assistantText: exchange?.assistantText ?? '',
      reasoning: exchange?.reasoning ?? '',
      calls: exchange?.calls ?? [],
    })}`,
  )
}

/** Legacy full-JSON hash retained for backward-compatible verification of older workspaces. */
export function computeLegacyToolExchangeReplayHash(exchange?: ToolExchangeBody): string {
  return hashContent(`tool-exchange:${JSON.stringify(exchange ?? {})}`)
}

export function computeToolCallFingerprint(call: ToolCallEntry, result: ToolResultEntry): string {
  return hashContent(
    JSON.stringify({
      callId: call.callId,
      callName: call.name,
      arguments: call.arguments,
      resultName: result.name,
      content: result.content,
      isError: Boolean(result.isError),
      pruned: Boolean(result.pruned),
    }),
  )
}

function isToolPairBody(body: ToolExchangeBody | ToolPairBody): body is ToolPairBody {
  return 'call' in body && 'result' in body
}

export function filterValidToolMeta(
  node: ContextNodeMeta,
  body?: ToolExchangeBody | ToolPairBody,
): Record<string, ToolCallDisplayMeta> | undefined {
  if (!node.toolMeta || !body) return undefined
  const calls = isToolPairBody(body) ? [body.call] : body.calls
  const results = isToolPairBody(body) ? [body.result] : body.results
  const callsById = new Map(calls.map((c) => [c.callId, c]))
  const resultsById = new Map(results.map((r) => [r.callId, r]))
  const valid: Record<string, ToolCallDisplayMeta> = {}
  for (const [callId, meta] of Object.entries(node.toolMeta)) {
    const call = callsById.get(callId)
    const result = resultsById.get(callId)
    if (!call || !result) continue
    if (meta.contentHash !== undefined) {
      const actual = computeToolCallFingerprint(call, result)
      if (actual !== meta.contentHash) {
        // Non-destructive projection preserves raw `result.content`; accept fingerprint captured before `pruned` was marked.
        const rawUnpruned = result.projection !== undefined
          ? computeToolCallFingerprint(call, { ...result, pruned: false })
          : undefined
        if (rawUnpruned !== meta.contentHash) continue
      }
    }
    valid[callId] = meta
  }
  return Object.keys(valid).length > 0 ? valid : undefined
}

function extractTextFromBlocks(blocks: readonly unknown[]): string {
  const parts: string[] = []
  for (const block of blocks) {
    if (block && typeof block === 'object' && (block as { type?: unknown }).type === 'text') {
      const text = (block as { text?: unknown }).text
      if (typeof text === 'string') parts.push(text)
    }
  }
  return parts.join('\n')
}

function hasNonTextBlocks(blocks: readonly unknown[]): boolean {
  return blocks.some((b) => {
    if (!b || typeof b !== 'object') return false
    const type = (b as { type?: unknown }).type
    return type !== 'text' && type !== 'reasoning' && type !== 'tool-call'
  })
}

/**
 * Produce the semantic payload for KV prefix hashing, deliberately excluding pure graph
 * identity (`nodeId`) while including all model-visible content and structured rich blocks.
 */
export function canonicalMessageHashPayload(
  msg: CanonicalMessage,
  extra?: { toolContentBlocks?: readonly unknown[] },
): Record<string, unknown> {
  if (msg.role === 'system') {
    return { role: 'system', content: msg.content }
  }
  if (msg.role === 'developer') {
    return {
      role: 'developer',
      content: msg.content,
      ...(msg.contentBlocks && msg.contentBlocks.length > 0 ? { contentBlocks: msg.contentBlocks } : {}),
    }
  }
  if (msg.role === 'user') {
    return {
      role: 'user',
      content: msg.content,
      ...(msg.contentBlocks && msg.contentBlocks.length > 0 ? { contentBlocks: msg.contentBlocks } : {}),
    }
  }
  if (msg.role === 'assistant') {
    return {
      role: 'assistant',
      content: msg.content,
      ...(msg.reasoning !== undefined ? { reasoning: msg.reasoning } : {}),
      ...(msg.replayState !== undefined ? { replayState: msg.replayState } : {}),
      ...(msg.contentBlocks && msg.contentBlocks.length > 0 ? { contentBlocks: msg.contentBlocks } : {}),
      ...(msg.toolCalls && msg.toolCalls.length > 0 ? { toolCalls: msg.toolCalls } : {}),
    }
  }
  const blocks = extra?.toolContentBlocks ?? msg.contentBlocks
  return {
    role: 'tool',
    callId: msg.callId,
    name: msg.name,
    content: msg.content,
    ...(msg.isError ? { isError: true } : {}),
    ...(blocks?.length ? { contentBlocks: blocks } : {}),
  }
}

/**
 * Lightweight CJK-aware token heuristic suitable for per-node budget bars and compaction ordering.
 * Exact billing tokens always come from RunTrace usage.
 */
export function estimateTokens(text: string): number {
  if (!text) return 0
  let cjk = 0
  let other = 0
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3400 && code <= 0x4dbf)
      || (code >= 0x3000 && code <= 0x303f)
      || (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1
    } else {
      other += 1
    }
  }
  return Math.max(1, Math.ceil(cjk * 1.15 + other / 3.8))
}

export function resolvePlacementChain(
  graph: ContextWorkspaceGraph,
  placementId: string,
): Placement[] {
  const chain: Placement[] = []
  let current: Placement | undefined = graph.placements[placementId]
  while (current) {
    chain.push(current)
    current = current.parentId === null ? undefined : graph.placements[current.parentId]
  }
  chain.reverse()
  return chain
}

export interface MaterializeOptions {
  cursor?: ContextCursor
  /** Dynamic overrides supplied by host runtime for auto-managed system / runtime-context nodes. */
  managedOverrides?: {
    system?: string
    runtimeContext?: string
  }
  readNodeBody: (nodeId: string) => LoadedNodeContent | undefined
  /** Optional pre-compiled active view (e.g. served directly from SQLite active_view_cache). */
  compiledView?: CompiledActiveView
  /** Workspace root fallback for relative file-ref resolution. */
  workspaceRoot?: string
  /** Optional escape hatch allowing live file-ref reads outside projectRoot / workspaceRoot. Default false. */
  allowExternalFileRefs?: boolean
  /** Optional byte ceiling for live file-ref reads (default 512 KiB). */
  maxLiveFileBytes?: number
  /** Optional workspace automatic projection overlay applied to tool results during materialization. */
  projectionOverlay?: ReadonlyMap<string, AutoProjectionEntry>
}

function isWithinRoot(rootReal: string, candidateReal: string): boolean {
  const rel = relative(rootReal, candidateReal)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel) && !rel.startsWith(`..${sep}`))
}

function resolveRealRoot(rootPath: string): string {
  const abs = resolve(rootPath)
  try {
    return realpathSync(abs)
  } catch {
    return abs
  }
}

function resolveCandidateForBoundaryCheck(resolved: string): string {
  const missingSegments: string[] = []
  let current = resolved
  while (true) {
    try {
      const realAncestor = realpathSync(current)
      return missingSegments.length === 0
        ? realAncestor
        : resolve(realAncestor, ...missingSegments.reverse())
    } catch {
      const parent = dirname(current)
      if (parent === current) return resolved
      missingSegments.push(basename(current))
      current = parent
    }
  }
}

export function readSafeWorkspaceFile(
  filePath: string,
  options: SafeWorkspaceFileReadOptions,
): SafeWorkspaceFileReadResult {
  const trimmedPath = typeof filePath === 'string' ? filePath.trim() : ''
  if (!trimmedPath) {
    throw new SafeFileReadError('EMPTY_PATH', 400, 'File path cannot be empty')
  }
  if (trimmedPath.includes('\0')) {
    throw new SafeFileReadError('FORBIDDEN_PATH', 403, `Path "${trimmedPath}" contains invalid null byte`)
  }

  const baseRoot = options.baseRoot ?? options.allowedRoots[0]
  if (!isAbsolute(trimmedPath) && !baseRoot) {
    throw new SafeFileReadError('NO_ROOT', 400, 'No workspace root or session working directory available to resolve path')
  }

  const resolved = isAbsolute(trimmedPath) ? resolve(trimmedPath) : resolve(baseRoot!, trimmedPath)
  const maxBytes = options.maxBytes ?? MAX_LIVE_FILE_BYTES
  const realAllowedRoots = options.allowExternal
    ? []
    : options.allowedRoots.filter((r) => r.trim().length > 0).map(resolveRealRoot)

  if (!options.allowExternal && realAllowedRoots.length === 0) {
    throw new SafeFileReadError('NO_ROOT', 400, 'No allowed workspace root available for file read', resolved)
  }

  let realTarget: string
  try {
    realTarget = realpathSync(resolved)
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      if (!options.allowExternal) {
        const boundaryCandidate = resolveCandidateForBoundaryCheck(resolved)
        const permitted = realAllowedRoots.some((rootReal) => isWithinRoot(rootReal, boundaryCandidate))
        if (!permitted) {
          throw new SafeFileReadError(
            'FORBIDDEN_PATH',
            403,
            `Path "${trimmedPath}" resolves outside allowed workspace root`,
            resolved,
          )
        }
      }
      throw new SafeFileReadError('NOT_FOUND', 404, `File "${trimmedPath}" does not exist`, resolved)
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new SafeFileReadError('FORBIDDEN_PATH', 403, `Permission denied reading "${trimmedPath}"`, resolved)
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new SafeFileReadError('IO_ERROR', 400, `Failed to resolve "${trimmedPath}": ${detail}`, resolved)
  }

  if (!options.allowExternal) {
    const permitted = realAllowedRoots.some((rootReal) => isWithinRoot(rootReal, realTarget))
    if (!permitted) {
      throw new SafeFileReadError(
        'FORBIDDEN_PATH',
        403,
        `Path "${trimmedPath}" resolves outside allowed workspace root`,
        realTarget,
      )
    }
  }

  let stat: ReturnType<typeof lstatSync>
  try {
    stat = lstatSync(realTarget)
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (code === 'ENOENT') {
      throw new SafeFileReadError('NOT_FOUND', 404, `File "${trimmedPath}" does not exist`, realTarget)
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new SafeFileReadError('IO_ERROR', 400, `Failed to stat "${trimmedPath}": ${detail}`, realTarget)
  }

  if (!stat.isFile()) {
    throw new SafeFileReadError('NOT_REGULAR_FILE', 400, `Path "${trimmedPath}" is not a regular file`, realTarget)
  }
  if (stat.size > maxBytes) {
    throw new SafeFileReadError(
      'FILE_TOO_LARGE',
      413,
      `File "${trimmedPath}" exceeds max size (${stat.size} > ${maxBytes} bytes)`,
      realTarget,
    )
  }

  let buf: Buffer
  try {
    buf = readFileSync(realTarget)
  } catch (error) {
    const code = (error as { code?: unknown } | null)?.code
    if (code === 'ENOENT') {
      throw new SafeFileReadError('NOT_FOUND', 404, `File "${trimmedPath}" does not exist`, realTarget)
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new SafeFileReadError('FORBIDDEN_PATH', 403, `Permission denied reading "${trimmedPath}"`, realTarget)
    }
    const detail = error instanceof Error ? error.message : String(error)
    throw new SafeFileReadError('IO_ERROR', 400, `Failed to read "${trimmedPath}": ${detail}`, realTarget)
  }

  if (buf.byteLength > maxBytes) {
    throw new SafeFileReadError(
      'FILE_TOO_LARGE',
      413,
      `File "${trimmedPath}" exceeds max size (${buf.byteLength} > ${maxBytes} bytes)`,
      realTarget,
    )
  }
  if (buf.includes(0)) {
    throw new SafeFileReadError(
      'BINARY_FILE',
      400,
      `File "${trimmedPath}" appears to be binary and cannot be read as text`,
      realTarget,
    )
  }

  return {
    path: trimmedPath,
    resolvedPath: realTarget,
    content: buf.toString('utf8'),
    bytes: buf.byteLength,
  }
}

function readLiveFile(
  graph: ContextWorkspaceGraph,
  filePath: string,
  options: MaterializeOptions,
): string {
  const baseRoot = graph.projectRoot ?? options.workspaceRoot ?? process.cwd()
  const resolved = isAbsolute(filePath) ? resolve(filePath) : resolve(baseRoot, filePath)
  const allowedRoots: string[] = []
  if (graph.projectRoot) allowedRoots.push(graph.projectRoot)
  if (options.workspaceRoot) allowedRoots.push(options.workspaceRoot)
  if (allowedRoots.length === 0) allowedRoots.push(process.cwd())
  try {
    return readSafeWorkspaceFile(filePath, {
      baseRoot,
      allowedRoots,
      ...(options.allowExternalFileRefs !== undefined ? { allowExternal: options.allowExternalFileRefs } : {}),
      ...(options.maxLiveFileBytes !== undefined ? { maxBytes: options.maxLiveFileBytes } : {}),
    }).content
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new Error(`Failed to read live file-ref "${filePath}" (resolved: "${resolved}"): ${detail}`)
  }
}

interface FlattenedLeaf {
  placementId?: string
  node: ContextNodeMeta
  body: LoadedNodeContent | undefined
}

function isStepMergeableKind(kind: ContextNodeKind): kind is 'reasoning' | 'assistant' | 'tool-pair' {
  return kind === 'reasoning' || kind === 'assistant' || kind === 'tool-pair'
}

function flattenNodeToLeaves(
  graph: ContextWorkspaceGraph,
  node: ContextNodeMeta,
  readNodeBody: (nodeId: string) => LoadedNodeContent | undefined,
  placementId?: string,
  visited = new Set<string>(),
): FlattenedLeaf[] {
  if (visited.has(node.id)) {
    throw new Error(`Cycle while materializing node "${node.id}"`)
  }
  const nextVisited = new Set(visited)
  nextVisited.add(node.id)

  if (node.kind === 'container') {
    const results: FlattenedLeaf[] = []
    for (const childId of effectiveChildren(node)) {
      const child = graph.nodes[childId]
      if (!child) throw new Error(`Missing container child "${childId}"`)
      results.push(...flattenNodeToLeaves(graph, child, readNodeBody, placementId, nextVisited))
    }
    return results
  }

  return [
    {
      ...(placementId !== undefined ? { placementId } : {}),
      node,
      body: readNodeBody(node.id),
    },
  ]
}

const NON_ATTACHMENT_BLOCK_TYPES = new Set([
  'text',
  'reasoning',
  'thinking',
  'redacted_thinking',
  'tool-call',
  'toolCall',
  'tool_use',
])

function computeBlocksAttachmentTokens(
  blocks: readonly unknown[] | undefined,
  effectiveText: string,
): number {
  if (!Array.isArray(blocks) || blocks.length === 0) return 0
  const nonTextBlocks = blocks.filter((b) => {
    if (!b || typeof b !== 'object') return true
    const type = (b as { type?: unknown }).type
    return typeof type !== 'string' || !NON_ATTACHMENT_BLOCK_TYPES.has(type)
  }).length
  return nonTextBlocks > 0 ? nonTextBlocks * 256 : effectiveText.length === 0 ? 1 : 0
}

function computeAttachmentTokens(node: ContextNodeMeta, effectiveText: string): number {
  if (
    node.kind === 'assistant'
    || node.kind === 'reasoning'
    || node.kind === 'tool-pair'
    || node.kind === 'tool-exchange'
  ) {
    return 0
  }
  return computeBlocksAttachmentTokens(node.contentBlocks, effectiveText)
}

/**
 * Estimate token count for a single emitted CanonicalMessage:
 * - assistant: reasoning + visible content + serialized tool calls
 * - tool: result content + rich non-text blocks (if any)
 * - user/developer: text + attachment blocks
 * - system: text
 */
export function estimateCanonicalMessageTokens(
  msg: CanonicalMessage,
  extra?: { toolContentBlocks?: readonly unknown[] },
): number {
  if (msg.role === 'system') {
    return estimateTokens(msg.content)
  }
  if (msg.role === 'developer' || msg.role === 'user') {
    return estimateTokens(msg.content) + computeBlocksAttachmentTokens(msg.contentBlocks, msg.content)
  }
  if (msg.role === 'assistant') {
    const parts: string[] = []
    if (msg.reasoning) parts.push(msg.reasoning)
    if (msg.content) parts.push(msg.content)
    if (msg.toolCalls && msg.toolCalls.length > 0) {
      for (const call of msg.toolCalls) {
        parts.push(`${call.name}:${call.arguments}`)
      }
    }
    return estimateTokens(parts.join('\n'))
  }
  return estimateTokens(msg.content) + computeBlocksAttachmentTokens(extra?.toolContentBlocks ?? msg.contentBlocks, msg.content)
}

/**
 * Pure send-side compiler for a contiguous run of same-`stepId` assistant atoms
 * (`reasoning`, `assistant`, `tool-pair`). Visual containers have already been
 * transparently flattened before this step.
 */
function compileStepRun(
  run: readonly FlattenedLeaf[],
  projectionOverlay?: ReadonlyMap<string, AutoProjectionEntry>,
): MaterializedItem[] {
  const reasoningParts: string[] = []
  const contentParts: string[] = []
  const toolCalls: ToolCallEntry[] = []
  const toolResultSlots: Array<{ itemIdx: number; result: ToolResultEntry; effectiveContent: string; projected: boolean; nodeId: string }> = []
  const replayCarriers: Array<{ itemIdx: number; node: ContextNodeMeta }> = []
  const items: MaterializedItem[] = []

  let hasCallProjection = false
  for (let i = 0; i < run.length; i += 1) {
    const leaf = run[i]!
    const { node, body, placementId } = leaf

    if (node.replayState !== undefined) {
      replayCarriers.push({ itemIdx: i, node })
    }

    if (node.kind === 'reasoning') {
      const rawText = body?.text ?? node.inlineText ?? ''
      if (rawText.length > 0) {
        reasoningParts.push(rawText)
      }
      const contentHash = hashContent(`reasoning:${rawText}`)
      items.push({
        ...(placementId !== undefined ? { placementId } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        pinned: Boolean(node.pinned),
        contentHash,
        estimatedTokens: estimateTokens(rawText),
        messages: [],
      })
      continue
    }

    if (node.kind === 'tool-pair') {
      const pair = body?.toolPair
      if (!pair) {
        throw new Error(`Missing toolPair body for node "${node.id}"`)
      }
      const resolvedCall = resolveToolCallProjection(pair.call, projectionOverlay)
      if (resolvedCall.source !== 'raw') hasCallProjection = true
      toolCalls.push({
        callId: pair.call.callId,
        name: pair.call.name,
        arguments: resolvedCall.text,
      })
      const resolved = resolveToolResultProjection(pair.result, projectionOverlay)
      toolResultSlots.push({
        itemIdx: i,
        result: pair.result,
        effectiveContent: resolved.text,
        projected: resolved.source !== 'raw',
        nodeId: node.id,
      })
      const contentHash = hashContent(
        resolved.source === 'raw' && resolvedCall.source === 'raw'
          ? `tool-pair:${JSON.stringify(pair)}`
          : `tool-pair:${JSON.stringify(pair)}:cproj:${resolvedCall.source}:${resolvedCall.text}:proj:${resolved.source}:${resolved.text}`,
      )
      const tokenSource = `${pair.call.name}:${resolvedCall.text}\n${resolved.text}`
      items.push({
        ...(placementId !== undefined ? { placementId } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        pinned: Boolean(node.pinned),
        contentHash,
        estimatedTokens: estimateTokens(tokenSource),
        messages: [],
      })
      continue
    }

    // assistant atom
    const rawText = body?.text ?? node.inlineText ?? ''
    if (rawText.length > 0) {
      contentParts.push(rawText)
    }
    if (node.reasoning && node.reasoning.length > 0) {
      reasoningParts.push(node.reasoning)
    }
    const hasContentBlocks = Array.isArray(node.contentBlocks) && node.contentBlocks.length > 0
    const reasoningForHash = node.reasoning ?? ''
    const contentHash = hashContent(
      hasContentBlocks
        ? `assistant:${rawText}:${reasoningForHash}:${JSON.stringify(node.contentBlocks)}`
        : `assistant:${rawText}:${reasoningForHash}`,
    )
    items.push({
      ...(placementId !== undefined ? { placementId } : {}),
      nodeId: node.id,
      kind: node.kind,
      title: node.title,
      pinned: Boolean(node.pinned),
      contentHash,
      estimatedTokens: estimateTokens(rawText) + computeAttachmentTokens(node, rawText),
      messages: [],
    })
  }

  const mergedReasoning = reasoningParts.length > 0 ? reasoningParts.join('\n') : undefined
  const mergedContent = contentParts.join('\n')
  const actualReplayHash = computeCompiledAssistantReplayHash({
    ...(mergedReasoning !== undefined ? { reasoning: mergedReasoning } : {}),
    content: mergedContent,
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  })

  let validReplayState: unknown
  let validContentBlocks: unknown[] | undefined
  let dropReasoningForStrongSignature = false
  if (replayCarriers.length === 1) {
    const carrier = replayCarriers[0]!
    if (carrier.node.replayStateContentHash === actualReplayHash) {
      validReplayState = carrier.node.replayState
      if (Array.isArray(carrier.node.contentBlocks) && carrier.node.contentBlocks.length > 0) {
        validContentBlocks = structuredClone(carrier.node.contentBlocks)
      }
    } else {
      items[carrier.itemIdx]!.signatureStripped = true
      if (hasCallProjection && isStrongSignatureReplayState(carrier.node.replayState)) {
        dropReasoningForStrongSignature = true
      }
    }
  } else if (replayCarriers.length > 1) {
    for (const carrier of replayCarriers) {
      items[carrier.itemIdx]!.signatureStripped = true
    }
  }

  const hasReasoningLeaf = run.some((l) => l.node.kind === 'reasoning')
  const isOrphanReasoningOnly =
    mergedContent.length === 0 && toolCalls.length === 0 && (mergedReasoning !== undefined || hasReasoningLeaf)

  if (isOrphanReasoningOnly) {
    if (
      validReplayState !== undefined
      && ((mergedReasoning !== undefined && mergedReasoning.length > 0)
        || (validContentBlocks !== undefined && validContentBlocks.length > 0))
    ) {
      items[0]!.messages.push({
        role: 'assistant',
        content: '',
        ...(mergedReasoning !== undefined ? { reasoning: mergedReasoning } : {}),
        replayState: validReplayState,
        ...(validContentBlocks !== undefined ? { contentBlocks: validContentBlocks } : {}),
        nodeId: run[0]!.node.id,
      })
    } else {
      for (let i = 0; i < run.length; i += 1) {
        if (run[i]!.node.kind === 'reasoning') {
          items[i]!.omittedAsOrphanReasoning = true
        }
      }
    }
    return items
  }

  const effectiveReasoning = dropReasoningForStrongSignature ? undefined : mergedReasoning
  const assistantMsg: CanonicalMessage = {
    role: 'assistant',
    content: mergedContent,
    ...(effectiveReasoning !== undefined ? { reasoning: effectiveReasoning } : {}),
    ...(validReplayState !== undefined ? { replayState: validReplayState } : {}),
    ...(validReplayState !== undefined && validContentBlocks !== undefined
      ? { contentBlocks: validContentBlocks }
      : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
    nodeId: run[0]!.node.id,
  }
  items[0]!.messages.push(assistantMsg)

  for (const slot of toolResultSlots) {
    items[slot.itemIdx]!.messages.push({
      role: 'tool',
      callId: slot.result.callId,
      name: slot.result.name,
      content: slot.effectiveContent,
      ...(slot.result.isError !== undefined ? { isError: slot.result.isError } : {}),
      nodeId: slot.nodeId,
    })
  }

  return items
}

function materializeStandaloneLeaf(
  graph: ContextWorkspaceGraph,
  leaf: FlattenedLeaf,
  options: MaterializeOptions,
): MaterializedItem {
  const { node, body, placementId } = leaf
  const rawText = body?.text ?? node.inlineText ?? ''

  if (node.kind === 'tool-pair') {
    const pair = body?.toolPair
    if (!pair) {
      throw new Error(`Missing toolPair body for node "${node.id}"`)
    }
    const resolvedCall = resolveToolCallProjection(pair.call, options.projectionOverlay)
    const resolved = resolveToolResultProjection(pair.result, options.projectionOverlay)
    const contentHash = hashContent(
      resolved.source === 'raw' && resolvedCall.source === 'raw'
        ? `tool-pair:${JSON.stringify(pair)}`
        : `tool-pair:${JSON.stringify(pair)}:cproj:${resolvedCall.source}:${resolvedCall.text}:proj:${resolved.source}:${resolved.text}`,
    )
    const effectiveCall: ToolCallEntry = {
      callId: pair.call.callId,
      name: pair.call.name,
      arguments: resolvedCall.text,
    }
    const expectedReplayHash = computeCompiledAssistantReplayHash({ toolCalls: [effectiveCall] })
    let replayState = node.replayState
    let signatureStripped = false
    if (
      replayState !== undefined
      && node.replayStateContentHash !== undefined
      && node.replayStateContentHash !== expectedReplayHash
    ) {
      replayState = undefined
      signatureStripped = true
    }

    const validContentBlocks =
      replayState !== undefined && Array.isArray(node.contentBlocks) && node.contentBlocks.length > 0
        ? structuredClone(node.contentBlocks)
        : undefined
    const messages: CanonicalMessage[] = [
      {
        role: 'assistant',
        content: '',
        ...(replayState !== undefined ? { replayState } : {}),
        ...(validContentBlocks !== undefined ? { contentBlocks: validContentBlocks } : {}),
        toolCalls: [effectiveCall],
        nodeId: node.id,
      },
      {
        role: 'tool',
        callId: pair.result.callId,
        name: pair.result.name,
        content: resolved.text,
        ...(pair.result.isError !== undefined ? { isError: pair.result.isError } : {}),
        nodeId: node.id,
      },
    ]
    const tokenSource = `${pair.call.name}:${resolvedCall.text}\n${resolved.text}`
    return {
      ...(placementId !== undefined ? { placementId } : {}),
      nodeId: node.id,
      kind: node.kind,
      title: node.title,
      pinned: Boolean(node.pinned),
      contentHash,
      estimatedTokens: estimateTokens(tokenSource),
      messages,
      ...(signatureStripped ? { signatureStripped: true } : {}),
    }
  }

  if (node.kind === 'reasoning') {
    const contentHash = hashContent(`reasoning:${rawText}`)
    const expectedReplayHash = computeCompiledAssistantReplayHash({ reasoning: rawText })
    let replayState = node.replayState
    let signatureStripped = false
    if (
      replayState !== undefined
      && node.replayStateContentHash !== undefined
      && node.replayStateContentHash !== expectedReplayHash
    ) {
      replayState = undefined
      signatureStripped = true
    }

    const validContentBlocks =
      replayState !== undefined && Array.isArray(node.contentBlocks) && node.contentBlocks.length > 0
        ? structuredClone(node.contentBlocks)
        : undefined

    if (replayState !== undefined && (rawText.length > 0 || validContentBlocks !== undefined)) {
      return {
        ...(placementId !== undefined ? { placementId } : {}),
        nodeId: node.id,
        kind: node.kind,
        title: node.title,
        pinned: Boolean(node.pinned),
        contentHash,
        estimatedTokens: estimateTokens(rawText),
        messages: [
          {
            role: 'assistant',
            content: '',
            ...(rawText.length > 0 ? { reasoning: rawText } : {}),
            replayState,
            ...(validContentBlocks !== undefined ? { contentBlocks: validContentBlocks } : {}),
            nodeId: node.id,
          },
        ],
      }
    }

    return {
      ...(placementId !== undefined ? { placementId } : {}),
      nodeId: node.id,
      kind: node.kind,
      title: node.title,
      pinned: Boolean(node.pinned),
      contentHash,
      estimatedTokens: estimateTokens(rawText),
      messages: [],
      ...(signatureStripped ? { signatureStripped: true } : {}),
      omittedAsOrphanReasoning: true,
    }
  }

  if (node.kind === 'tool-exchange') {
    const exchange = body?.toolExchange
    if (!exchange) {
      throw new Error(`Missing toolExchange body for node "${node.id}"`)
    }
    const serialized = JSON.stringify(exchange)
    const rawContentHash = hashContent(`tool-exchange:${serialized}`)
    const resolvedCalls = exchange.calls.map((c) => ({
      call: c,
      resolved: resolveToolCallProjection(c, options.projectionOverlay),
    }))
    const resolvedResults = exchange.results.map((r) => ({
      result: r,
      resolved: resolveToolResultProjection(r, options.projectionOverlay),
    }))
    const hasCallProj = resolvedCalls.some((entry) => entry.resolved.source !== 'raw')
    const hasActiveProjection = hasCallProj || resolvedResults.some((entry) => entry.resolved.source !== 'raw')
    const contentHash = hasActiveProjection
      ? hashContent(
          `tool-exchange:${serialized}:cproj:${JSON.stringify(
            resolvedCalls.map((e) => [e.call.callId, e.resolved.source, e.resolved.text]),
          )}:proj:${JSON.stringify(
            resolvedResults.map((e) => [e.result.callId, e.resolved.source, e.resolved.text]),
          )}`,
        )
      : rawContentHash
    const effectiveExchange = hasCallProj
      ? {
          ...exchange,
          calls: resolvedCalls.map(({ call, resolved }) => ({
            callId: call.callId,
            name: call.name,
            arguments: resolved.text,
          })),
        }
      : exchange
    const assistantReplayHash = computeToolExchangeReplayHash(effectiveExchange)
    let replayState = node.replayState
    let signatureStripped = false
    let dropReasoningForStrongSignature = false
    if (
      replayState !== undefined
      && node.replayStateContentHash !== undefined
      && node.replayStateContentHash !== assistantReplayHash
      && node.replayStateContentHash !== rawContentHash
    ) {
      if (hasCallProj && isStrongSignatureReplayState(replayState)) {
        dropReasoningForStrongSignature = true
      }
      replayState = undefined
      signatureStripped = true
    }

    const validContentBlocks =
      replayState !== undefined && Array.isArray(node.contentBlocks) && node.contentBlocks.length > 0
        ? structuredClone(node.contentBlocks)
        : undefined
    const effectiveReasoning = dropReasoningForStrongSignature ? undefined : exchange.reasoning
    const assistantMsg: CanonicalMessage = {
      role: 'assistant',
      content: exchange.assistantText ?? '',
      ...(effectiveReasoning !== undefined ? { reasoning: effectiveReasoning } : {}),
      ...(replayState !== undefined ? { replayState } : {}),
      ...(validContentBlocks !== undefined ? { contentBlocks: validContentBlocks } : {}),
      toolCalls: resolvedCalls.map(({ call, resolved }) => ({
        callId: call.callId,
        name: call.name,
        arguments: resolved.text,
      })),
      nodeId: node.id,
    }
    const toolMsgs: CanonicalMessage[] = resolvedResults.map(({ result: r, resolved }) => ({
      role: 'tool',
      callId: r.callId,
      name: r.name,
      content: resolved.text,
      ...(r.isError !== undefined ? { isError: r.isError } : {}),
      nodeId: node.id,
    }))
    const messages = [assistantMsg, ...toolMsgs]
    const tokenSource = [
      exchange.assistantText ?? '',
      ...resolvedCalls.map(({ call, resolved }) => `${call.name}:${resolved.text}`),
      ...resolvedResults.map(({ resolved }) => resolved.text),
    ].join('\n')

    return {
      ...(placementId !== undefined ? { placementId } : {}),
      nodeId: node.id,
      kind: node.kind,
      title: node.title,
      pinned: Boolean(node.pinned),
      contentHash,
      estimatedTokens: estimateTokens(tokenSource),
      messages,
      ...(signatureStripped ? { signatureStripped: true } : {}),
    }
  }

  let effectiveText = rawText
  if (node.kind === 'system' && node.managed === 'auto' && options.managedOverrides?.system !== undefined) {
    effectiveText = options.managedOverrides.system
  } else if (
    node.kind === 'runtime-context'
    && node.managed === 'auto'
    && options.managedOverrides?.runtimeContext !== undefined
  ) {
    effectiveText = options.managedOverrides.runtimeContext
  } else if (node.kind === 'file-ref' && node.fileRef) {
    if (node.fileRef.mode === 'live') {
      const fileContent = readLiveFile(graph, node.fileRef.path, options)
      effectiveText = `[File: ${node.fileRef.path}]\n${fileContent}`
    } else {
      effectiveText = `[File Snapshot: ${node.fileRef.path}]\n${rawText}`
    }
  }

  const hasContentBlocks = Array.isArray(node.contentBlocks) && node.contentBlocks.length > 0
  const reasoningForHash = node.kind === 'assistant' ? (node.reasoning ?? '') : ''
  const contentHash = hashContent(
    hasContentBlocks
      ? `${node.kind}:${effectiveText}:${reasoningForHash}:${JSON.stringify(node.contentBlocks)}`
      : `${node.kind}:${effectiveText}:${reasoningForHash}`,
  )

  let messages: CanonicalMessage[] = []
  let signatureStripped = false
  if (node.kind === 'system') {
    if (effectiveText.length > 0) {
      messages = [{ role: 'system', content: effectiveText, nodeId: node.id }]
    }
  } else if (node.kind === 'assistant') {
    let replayState = node.replayState
    const plainAssistantHash = hashContent(`assistant:${effectiveText}:${reasoningForHash}`)
    const compiledAssistantHash = computeCompiledAssistantReplayHash({
      ...(node.reasoning !== undefined && node.reasoning.length > 0 ? { reasoning: node.reasoning } : {}),
      content: effectiveText,
    })
    if (
      replayState !== undefined
      && node.replayStateContentHash !== undefined
      && node.replayStateContentHash !== contentHash
      && node.replayStateContentHash !== plainAssistantHash
      && node.replayStateContentHash !== compiledAssistantHash
    ) {
      replayState = undefined
      signatureStripped = true
    }
    const validContentBlocks =
      replayState !== undefined && hasContentBlocks ? structuredClone(node.contentBlocks) : undefined
    messages = [
      {
        role: 'assistant',
        content: effectiveText,
        ...(node.reasoning !== undefined ? { reasoning: node.reasoning } : {}),
        ...(replayState !== undefined ? { replayState } : {}),
        ...(validContentBlocks !== undefined ? { contentBlocks: validContentBlocks } : {}),
        nodeId: node.id,
      },
    ]
  } else if (node.kind === 'context' && node.messageRole === 'developer') {
    if (effectiveText.length > 0 || hasContentBlocks) {
      messages = [
        {
          role: 'developer',
          content: effectiveText,
          ...(hasContentBlocks ? { contentBlocks: structuredClone(node.contentBlocks) } : {}),
          nodeId: node.id,
        },
      ]
    }
  } else {
    // User-role context and other user-facing content.
    if (effectiveText.length > 0 || ((node.kind === 'user' || node.kind === 'context') && hasContentBlocks)) {
      messages = [
        {
          role: 'user',
          content: effectiveText,
          ...(hasContentBlocks ? { contentBlocks: structuredClone(node.contentBlocks) } : {}),
          nodeId: node.id,
        },
      ]
    }
  }

  return {
    ...(placementId !== undefined ? { placementId } : {}),
    nodeId: node.id,
    kind: node.kind,
    title: node.title,
    pinned: Boolean(node.pinned),
    contentHash,
    estimatedTokens: estimateTokens(effectiveText) + computeAttachmentTokens(node, effectiveText),
    messages,
    ...(signatureStripped ? { signatureStripped: true } : {}),
  }
}

function enforceUniqueChainCallIds(
  stepItems: MaterializedItem[],
  emittedCallIds: Set<string>,
): void {
  const remap = new Map<string, string>()

  for (const item of stepItems) {
    for (const msg of item.messages) {
      if (msg.role === 'assistant' && msg.toolCalls && msg.toolCalls.length > 0) {
        let stepConflict = false
        const nextCalls: ToolCallEntry[] = []
        for (const call of msg.toolCalls) {
          if (!emittedCallIds.has(call.callId)) {
            emittedCallIds.add(call.callId)
            nextCalls.push(call)
          } else {
            stepConflict = true
            let suffix = 2
            let uniqueId = `${call.callId}__dup${suffix}`
            while (emittedCallIds.has(uniqueId)) {
              suffix += 1
              uniqueId = `${call.callId}__dup${suffix}`
            }
            emittedCallIds.add(uniqueId)
            remap.set(call.callId, uniqueId)
            nextCalls.push({ ...call, callId: uniqueId })
          }
        }
        if (stepConflict) {
          msg.toolCalls = nextCalls
          if (msg.replayState !== undefined || msg.contentBlocks !== undefined) {
            delete msg.replayState
            delete msg.contentBlocks
            item.signatureStripped = true
          }
        }
      }
    }
  }

  if (remap.size > 0) {
    for (const item of stepItems) {
      for (const msg of item.messages) {
        if (msg.role === 'tool') {
          const remapped = remap.get(msg.callId)
          if (remapped !== undefined) {
            msg.originalCallId = msg.callId
            msg.callId = remapped
          }
        }
      }
    }
  }
}

function flushFlattenedLeaves(
  graph: ContextWorkspaceGraph,
  leaves: readonly FlattenedLeaf[],
  options: MaterializeOptions,
  emittedCallIds: Set<string>,
  outItems: MaterializedItem[],
): void {
  let idx = 0
  while (idx < leaves.length) {
    const leaf = leaves[idx]!
    const stepId = leaf.node.stepId
    if (isStepMergeableKind(leaf.node.kind) && typeof stepId === 'string' && stepId.length > 0) {
      const run: FlattenedLeaf[] = [leaf]
      let hasReplayCarrier = leaf.node.replayState !== undefined
      let hasReasoning = leaf.node.kind === 'reasoning'
      let hasAssistant = leaf.node.kind === 'assistant'
      let hasToolPair = leaf.node.kind === 'tool-pair'
      const runCallIds = new Set<string>()
      if (leaf.node.kind === 'tool-pair' && leaf.body?.toolPair?.call.callId) {
        runCallIds.add(leaf.body.toolPair.call.callId)
      }
      let nextIdx = idx + 1
      while (nextIdx < leaves.length) {
        const candidate = leaves[nextIdx]!
        if (!isStepMergeableKind(candidate.node.kind) || candidate.node.stepId !== stepId) {
          break
        }
        if (hasReplayCarrier && candidate.node.replayState !== undefined) {
          break
        }
        if (candidate.node.kind === 'reasoning' && (hasReasoning || hasAssistant || hasToolPair)) {
          break
        }
        if (candidate.node.kind === 'assistant' && (hasAssistant || hasToolPair)) {
          break
        }
        if (candidate.node.kind === 'tool-pair') {
          const candidateCallId = candidate.body?.toolPair?.call.callId
          if (candidateCallId && runCallIds.has(candidateCallId)) {
            break
          }
          if (candidateCallId) {
            runCallIds.add(candidateCallId)
          }
          hasToolPair = true
        } else if (candidate.node.kind === 'reasoning') {
          hasReasoning = true
        } else {
          hasAssistant = true
        }
        if (candidate.node.replayState !== undefined) {
          hasReplayCarrier = true
        }
        run.push(candidate)
        nextIdx += 1
      }
      const stepItems = compileStepRun(run, options.projectionOverlay)
      enforceUniqueChainCallIds(stepItems, emittedCallIds)
      outItems.push(...stepItems)
      idx = nextIdx
    } else {
      const standaloneItem = materializeStandaloneLeaf(graph, leaf, options)
      enforceUniqueChainCallIds([standaloneItem], emittedCallIds)
      outItems.push(standaloneItem)
      idx += 1
    }
  }
}

export function materializeGraph(
  graph: ContextWorkspaceGraph,
  options: MaterializeOptions,
): MaterializedContext {
  const cursor = options.cursor ?? graph.activeCursor
  const bodyMemo = new Map<string, LoadedNodeContent | undefined>()
  const readBodyCached = (nodeId: string): LoadedNodeContent | undefined => {
    if (bodyMemo.has(nodeId)) return bodyMemo.get(nodeId)
    const body = options.readNodeBody(nodeId)
    bodyMemo.set(nodeId, body)
    return body
  }

  const compiledView = options.compiledView ?? compileActiveView(graph, cursor)
  const items: MaterializedItem[] = []
  const emittedCallIds = new Set<string>()
  const leaves: FlattenedLeaf[] = []

  for (const entry of compiledView.entries) {
    const node = graph.nodes[entry.nodeId]
    if (!node) {
      throw new Error(
        entry.kind === 'placement'
          ? `Missing node "${entry.nodeId}" for placement "${entry.placementId}"`
          : `Missing node "${entry.nodeId}" in slice "${entry.sliceId}"`,
      )
    }
    const placementId = entry.kind === 'placement' ? entry.placementId : undefined
    leaves.push(...flattenNodeToLeaves(graph, node, readBodyCached, placementId))
  }

  flushFlattenedLeaves(graph, leaves, options, emittedCallIds, items)

  // Emit canonical messages with per-message token estimates and cumulative KV prefix hashes.
  const messages: CanonicalMessage[] = []
  const prefixHashes: string[] = []
  const messageEstimatedTokens: number[] = []
  let runningHash = 'root'
  let totalEstimatedTokens = 0

  const validToolMetaCache = new Map<string, Record<string, ToolCallDisplayMeta> | undefined>()
  const getValidToolMeta = (nodeId: string): Record<string, ToolCallDisplayMeta> | undefined => {
    if (validToolMetaCache.has(nodeId)) return validToolMetaCache.get(nodeId)
    const node = graph.nodes[nodeId]
    let valid: Record<string, ToolCallDisplayMeta> | undefined
    if (node?.kind === 'tool-exchange') {
      valid = filterValidToolMeta(node, readBodyCached(nodeId)?.toolExchange)
    } else if (node?.kind === 'tool-pair') {
      valid = filterValidToolMeta(node, readBodyCached(nodeId)?.toolPair)
    }
    validToolMetaCache.set(nodeId, valid)
    return valid
  }

  for (const item of items) {
    totalEstimatedTokens += item.estimatedTokens
    for (const msg of item.messages) {
      messages.push(msg)
      if (msg.role === 'tool') {
        const validToolMeta = getValidToolMeta(msg.nodeId)
        const lookupCallId = msg.originalCallId ?? msg.callId
        const body = readBodyCached(msg.nodeId)
        const matchingResult = body?.toolPair?.result.callId === lookupCallId
          ? body.toolPair.result
          : body?.toolExchange?.results.find((r) => r.callId === lookupCallId)
        const isProjected = matchingResult
          ? resolveToolResultProjection(matchingResult, options.projectionOverlay).source !== 'raw'
          : false
        const blocks = validToolMeta?.[lookupCallId]?.contentBlocks
        if (
          !isProjected
          && Array.isArray(blocks)
          && blocks.length > 0
          && hasNonTextBlocks(blocks)
          && extractTextFromBlocks(blocks) === msg.content
        ) {
          msg.contentBlocks = structuredClone(blocks)
        }
      }
      messageEstimatedTokens.push(estimateCanonicalMessageTokens(msg))
      const payload = canonicalMessageHashPayload(msg)
      runningHash = hashContent(`${runningHash}|${JSON.stringify(payload)}`)
      prefixHashes.push(runningHash)
    }
  }

  return {
    cursor,
    items,
    messages,
    totalEstimatedTokens,
    prefixHashes,
    messageEstimatedTokens,
  }
}

export function diffKvPrefix(
  previousPrefixHashes: readonly string[],
  materialized: MaterializedContext,
): KvPrefixDiff {
  let reusableMessages = 0
  const maxCheck = Math.min(previousPrefixHashes.length, materialized.prefixHashes.length)
  while (
    reusableMessages < maxCheck
    && previousPrefixHashes[reusableMessages] === materialized.prefixHashes[reusableMessages]
  ) {
    reusableMessages += 1
  }

  const messageTokens: number[] =
    Array.isArray(materialized.messageEstimatedTokens)
    && materialized.messageEstimatedTokens.length === materialized.messages.length
      ? materialized.messageEstimatedTokens
      : materialized.messages.map((msg) => estimateCanonicalMessageTokens(msg))

  let reusableTokens = 0
  let invalidatedTokens = 0
  for (let i = 0; i < messageTokens.length; i += 1) {
    const tokens = messageTokens[i] ?? 0
    if (i < reusableMessages) reusableTokens += tokens
    else invalidatedTokens += tokens
  }

  const invalidatedFromIndex =
    reusableMessages === previousPrefixHashes.length ? null : reusableMessages

  return {
    reusableMessages,
    reusableTokens,
    invalidatedFromIndex,
    invalidatedTokens,
  }
}
