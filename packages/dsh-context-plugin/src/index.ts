import type { Audience, InjectionKey } from './injection-policy.ts'
import { createEditBudgetFacts } from './edit-budget.ts'
import z from '@deepseek-ai/schemastery'
import { homedir } from 'node:os'
import { join } from 'node:path'
import {
  registerContextHttpRoutes,
  type ConnectionLike,
  type HostRuntimeBridge,
  type HostToolSchemaEntry,
  type LlmStreamChunk,
} from './http.ts'
import { DshContextManager, type DshMessage } from './manager.ts'
import { normalizeDefaultPinRules, type DefaultPinRule } from './default-pin-rules.ts'
import { createContextTools } from './tools.ts'
import {
  COMPETING_COMPRESSOR_NAMES,
  detectCompetingCompressors,
  detectExternalArchiveMarker,
} from './competing-compressors.ts'
export type { ContextAnnotation, ContextAskInput, ContextAskResult } from './context-ask.ts'
export {
  COMPETING_COMPRESSOR_NAMES,
  detectCompetingCompressors,
  detectExternalArchiveMarker,
} from './competing-compressors.ts'
export {
  DEFAULT_INGRESS_PROJECTION_POLICY,
  buildJsonSkeleton,
  buildTextOutlineSkeleton,
  planStepIngressProjections,
  type IngressProjectionPolicy,
  type PlannedCallProjection,
  type PlannedResultProjection,
  type StepIngressProjectionInput,
  type StepIngressProjectionPlan,
} from './ingress-projection.ts'
export {
  CompressionRuleStore,
  DEFAULT_UNIFIED_COMPRESSION_RULES,
  matchesToolPattern,
  toIngressProjectionPolicy,
  type CompressionRuleHistoryEntry,
  type CompressionRulesPatch,
  type CustomCompressionRule,
  type UnifiedCallFoldRules,
  type UnifiedCompressionRules,
  type UnifiedL1Rules,
  type UnifiedL2Rules,
} from './compression-rules.ts'
export {
  CompressionTelemetryLog,
  type CompressionAuditReport,
  type CompressionTelemetryEvent,
  type RuleRegretStats,
} from './regret-telemetry.ts'
export {
  canonicalIdempotentKey,
  detectSilentMisses,
  evaluateAndFlushL2Batch,
  parseReadToolRange,
  parseShellCommandKey,
  type L2BatchEvaluation,
  type PendingL2Candidate,
} from './l2-projector.ts'

export {
  ContextForbiddenError,
  ContextSummarizeError,
  DshContextManager,
  MAX_CHAT_WINDOW_SIZE,
  type ChatWindowQuery,
  type ChatWindowView,
  type ContextCompactionTrigger,
  type ContextCompactSessionInput,
  type ContextCompactSessionOutput,
  type ChainNodeView,
  type CommitReceipt,
  type ContextSearchHitWithSlots,
  type ContextSearchOccurrenceWithSlot,
  type DshPrepareStepInput,
  type DshPrepareStepOutput,
  type DshPrepareStepReceipt,
  type DshStepCommitInput,
  type DshStepCommitOutput,
  type DshToolEventMeta,
  type DshTurnEndInput,
  type GlobalTreeConnection,
  type GlobalTreePlacementNode,
  type GlobalTreeSessionNode,
  type HostSessionInspector,
  type HostSessionMetadata,
  type ProjectedOccurrence,
  type RawBranchProjection,
  type SessionCapabilities,
  type SiblingOption,
  type SummarizeTargetInput,
  type ToolResultProjectionView,
  type WorkspaceGlobalTreePayload,
  type WorkspaceNodeView,
  type WorkspaceSessionHint,
} from './manager.ts'
export { createContextTools } from './tools.ts'
export type { DefaultPinRule } from './default-pin-rules.ts'
export {
  collectLlmTextStream,
  registerContextHttpRoutes,
  type CollectedLlmStream,
  type ConnectionFetchRegistration,
  type HostRuntimeBridge,
  type HostToolSchemaEntry,
  type LlmFailureLike,
  type LlmFinishReasonLike,
  type LlmStreamChunk,
  type LlmTokenUsage,
  type SummarizeDiagnostics,
  type SummarizeErrorCode,
} from './http.ts'

export const name = 'dsh-context-os'
export const inject = ['tools']

export interface PluginConfig extends Partial<Record<InjectionKey, Audience>> {
  compactPrompt?: string
  /** Directory storing per-session context workspaces. Defaults to $DSH_HOME/context-workspaces. */
  rootDir?: string
  /** Recent user/assistant turns retained by compaction. Default 2; non-negative integer. */
  compactKeepRecentTurns?: number
  /** Estimated token threshold for automatic pressure compaction on non-ACP sessions. 0 disables. */
  autoCompactThresholdTokens?: number
  compactInstruction?: string
  deleteSkipsPinned?: boolean
  /** Newly created system messages, user messages and compression groups default to pinned. */
  defaultPinRules?: readonly DefaultPinRule[]
  /** If true, refuse activation when competing context compressors (e.g. dsh-live-compact, penro-loop, billion-context) are active in the same profile. Default true. */
  refuseWithCompetingCompressors?: boolean
  /** Backward-compatible alias for `refuseWithCompetingCompressors`. */
  refuseWithBillionContext?: boolean
  /** Enable L1 automatic ingress archiving for oversized tool outputs (zero-cache-break overlay). Default true. */
  autoIngressArchive?: boolean
  /** Enable automatic call-side argument folding for context echo & large write/edit tools (mutually exclusive with output archiving). Default true. */
  autoCallArgFold?: boolean
}

const pinKind = z.union([
  z.const('system').description('系统'),
  z.const('user').description('用户'),
  z.const('context').description('上下文注入'),
  z.const('reasoning').description('思考'),
  z.const('assistant').description('助手'),
  z.const('tool-pair').description('工具调用与结果'),
  z.const('compression-group').description('压缩组'),
]).required()

interface ResolvedPluginConfig extends Omit<PluginConfig, 'defaultPinRules' | 'deleteSkipsPinned' | 'compactKeepRecentTurns' | 'autoCompactThresholdTokens' | 'compactInstruction' | 'compactPrompt' | InjectionKey>, Record<InjectionKey, { get(): Audience | undefined }> {
  compactPrompt: { get(): string | undefined }
  compactKeepRecentTurns: { get(): number | undefined }
  autoCompactThresholdTokens: { get(): number | undefined }
  compactInstruction: { get(): string | undefined }
  deleteSkipsPinned: { get(): boolean | undefined }
  defaultPinRules: { get(): readonly DefaultPinRule[] | undefined }
}

/** Host settings expose default pin rules as a live, persisted plugin field. */
function audience(label: string) {
  return z.union([z.const('inherit'), z.const('user'), z.const('model'), z.const('ignore')]).default('inherit').description(label).volatile()
}
export const Config: z<PluginConfig, ResolvedPluginConfig> = z.object({
  compactPrompt: z.string().default('').description('默认压缩提示词').volatile(),
  modelNotice: audience('模型切换通知'),
  timeNotice: audience('时间提醒'),
  runtimeNotice: audience('运行环境'),
  rootDir: z.string().description('上下文工作区目录'),
  compactKeepRecentTurns: z.number().min(0).step(1).default(2).description('手动/自动压缩保留的最近轮数，0 表示压到末尾').volatile(),
  autoCompactThresholdTokens: z.number().min(0).step(1).default(0).description('自动压缩阈值（token，0 表示关闭，仅作用于非 ACP 会话）').volatile(),
  compactInstruction: z.string().default('').description('压缩附加要求').volatile(),
  deleteSkipsPinned: z.boolean().default(false).description('删除会跳过钉住').volatile(),
  defaultPinRules: z.transform(z.array(z.object({ kind: pinKind })), normalizeDefaultPinRules)
    .default([...normalizeDefaultPinRules(undefined)]).description('新消息和压缩组的默认钉住规则，空列表关闭默认钉住').volatile(),
  refuseWithCompetingCompressors: z.boolean().default(true).description('检测到竞品压缩插件（如 dsh-live-compact / penro-loop / billion-context）时拒绝启用'),
  refuseWithBillionContext: z.boolean().description('兼容旧配置项：等同于 refuseWithCompetingCompressors'),
  autoIngressArchive: z.boolean().default(true).description('L1 入站自动归档：超大工具输出自动写入零缓存破坏投影叠加表（原文完整保留，按需回读）'),
  autoCallArgFold: z.boolean().default(true).description('调用侧参数自折叠：压缩工具去回声与大写入参数折叠（与输出归档严格互斥）'),
}) as z<PluginConfig, ResolvedPluginConfig>

interface CordisLikeContext {
  provide(name: string, value: unknown): void
  effect(fn: () => (() => void) | void, label?: string): void
  get?(serviceName: string): unknown
  on?(event: 'agent/pre-step', fn: (payload: { agent: { session: { id: string } }; signal?: AbortSignal; modelSelection: { provider: string } }, next: () => Promise<{ kind: string }>) => Promise<{ kind: string }>): void
  on?(event: 'agent/previous-assistant-model', fn: (agent: { session: { id: string } }) => { previous: Selection | null } | undefined): void
  on?(event: 'llm/adapters-updated', fn: () => void): void
  inject?(services: string[], callback: (scope: CordisLikeContext & { connection?: ConnectionLike }) => void): void
  tools: {
    register(tool: unknown): () => void
    resolve?: (input: { agent: unknown; modelSelection: unknown; signal: AbortSignal }) => Promise<{ dispose(): void }>
    execute?: (input: {
      agent: unknown; signal: AbortSignal; toolSet?: unknown
      calls: Array<{ type: 'tool-call'; id: string; name: string; arguments: string }>
    }) => Promise<{ results: Array<{ result: { isError: boolean; content: Array<{ type: string; text?: string }> } }> }>
    schemas?: (scope?: unknown) => readonly {
      name?: unknown
      description?: unknown
      parameters?: unknown
    }[]
  }
  connection?: ConnectionLike
  loader?: {
    entries?: () => Iterable<{ id?: string; name?: string; disabled?: boolean }>
  }
  logger?: {
    info(msg: string): void
    warn(msg: string): void
    error(msg: string): void
  }
}

type Selection = { provider: string; model: string; reasoningEffort?: string }
type AcpRoutes = {
  ownedProviderRoutes(): Promise<{ providers: string[] }>
  agentSessionSnapshot?(sessionId: string): Promise<{ availableCommands?: { name: string }[] }>
}

async function savedSelection(ctx: CordisLikeContext, id: string) {
  const query = ctx.get?.('sessionQuery') as {
    observeSession?(id: string, opts: { projectionMode: 'all' }): Promise<{
      projections?: { values: { modelSelection?: { next?: Selection } } }
      [Symbol.dispose](): void
    }>
  } | undefined
  const observation = await query?.observeSession?.(id, { projectionMode: 'all' })
  if (!observation) return undefined
  try {
    return observation.projections?.values.modelSelection?.next
  } finally {
    observation[Symbol.dispose]()
  }
}

function buildHostInspector(
  ctx: CordisLikeContext,
  onNativeStep?: (sessionId: string, signal: AbortSignal | undefined) => Promise<void>,
) {
  const getService = <T>(key: string): T | undefined => {
    try {
      return (ctx.get?.(key) ?? (ctx as unknown as Record<string, unknown>)[key]) as T | undefined
    } catch {
      return undefined
    }
  }

  // handlesSession is synchronous. Resolve the adapter's live registrations before
  // AgentLoop reaches that gate, including the first step of a newly opened session.
  let routes: Set<string> | undefined
  let loading: Promise<void> | undefined
  let generation = 0
  ctx.on?.('llm/adapters-updated', () => {
    generation++
    routes = undefined
    loading = undefined
  })
  const loadRoutes = async () => {
    while (!routes) {
      const acp = getService<AcpRoutes>('dshAcp')
      if (!acp?.ownedProviderRoutes) return
      const version = generation
      loading ??= acp.ownedProviderRoutes().then(({ providers }) => {
        if (generation === version) routes = new Set(providers)
      }).finally(() => {
        if (generation === version) loading = undefined
      })
      await loading
    }
  }
  const hasAcpWithoutRoutes = () => !routes && Boolean(getService<AcpRoutes>('dshAcp'))
  // The decision's route is fixed for this step even if a new model is queued
  // during pre-step. Only use this snapshot at the synchronous AgentLoop gate.
  const stepOwners = new Map<string, boolean>()
  ctx.on?.('agent/pre-step', async ({ agent, signal, modelSelection }, next) => {
    const decision = await next()
    if (decision.kind === 'reject') return decision
    await loadRoutes()
    const isExternalRoute = routes ? routes.has(modelSelection.provider) : false
    if (routes) stepOwners.set(agent.session.id, isExternalRoute)
    else stepOwners.delete(agent.session.id)
    const preset = (agent.session as { header?: { agentPreset?: string } }).header?.agentPreset
    const looksLikeAcp =
      preset === 'acp-adapter' ||
      preset === 'acp-minimal' ||
      (typeof modelSelection.provider === 'string' && modelSelection.provider.startsWith('acp-'))
    const autoCompactBlockedByAcp =
      isExternalRoute ||
      hasAcpWithoutRoutes() ||
      (!routes && looksLikeAcp)
    if (!autoCompactBlockedByAcp && !signal?.aborted && onNativeStep) {
      await onNativeStep(agent.session.id, signal)
    }
    return decision
  })

  const isExternal = (provider: string | undefined, preset: string | undefined) => {
    if (hasAcpWithoutRoutes()) return true
    if (provider) return routes?.has(provider) ?? false
    // Reserved presets are a fallback only when there is no selected route.
    return preset === 'acp-adapter' || preset === 'acp-minimal'
  }

  const extractFromLiveAgent = (sessionId: string) => {
    const agents = getService<{
      get?: (id: string) => {
        model?: { current?(): Selection | undefined }
        session?: {
          requestHeader?(): { config?: { provider?: string } } | undefined
          header?: {
            agentPreset?: string
            parentSession?: string
            isSeeded?: boolean
            origin?: 'subagent'
            cwd?: string
          }
        }
      } | undefined
    }>('agents')
    const live = agents?.get?.(sessionId)
    if (!live?.session) return undefined
    const presets = getService<{ presetForSession?: (session: unknown) => string | undefined }>('agentPresets')
    const header = live.session.header
    const agentPreset = presets?.presetForSession?.(live.session) ?? header?.agentPreset
    const provider = live.model?.current?.()?.provider ?? live.session.requestHeader?.()?.config?.provider
    const isAcp = isExternal(provider, agentPreset)
    return {
      sessionId,
      ...(agentPreset !== undefined ? { agentPreset } : {}),
      ...(isAcp ? { isAcp: true } : {}),
      ...(header?.parentSession !== undefined ? { parentSessionId: header.parentSession } : {}),
      ...(header?.isSeeded !== undefined ? { isSeeded: header.isSeeded } : {}),
      ...(header?.origin !== undefined ? { origin: header.origin } : {}),
      ...(header?.cwd !== undefined ? { cwd: header.cwd } : {}),
    }
  }

  return {
    async resolveCompaction(sessionId: string, provider: string, manual: boolean) {
      await loadRoutes()
      if (hasAcpWithoutRoutes()) return 'unavailable' as const
      if (!routes?.has(provider)) return 'provider' as const
      if (manual) {
        const version = generation
        const acp = getService<AcpRoutes>('dshAcp')
        // The adapter recognizes /compact by default before command discovery.
        const snapshot = await acp?.agentSessionSnapshot?.(sessionId)
        if (version !== generation) return 'unavailable' as const
        const commands = snapshot?.availableCommands
        if (commands?.length && !commands.some(c => c.name.trim().replace(/^\/+/, '').toLowerCase() === 'compact')) {
          return 'unsupported' as const
        }
      }
      return 'external' as const
    },
    takeStepOwner(sessionId: string) {
      const owner = stepOwners.get(sessionId)
      stepOwners.delete(sessionId)
      return owner
    },
    inspectSync(sessionId: string) {
      if (hasAcpWithoutRoutes()) return undefined
      return extractFromLiveAgent(sessionId)
    },
    async inspect(sessionId: string) {
      await loadRoutes()
      const liveMeta = extractFromLiveAgent(sessionId)
      if (liveMeta) return liveMeta
      const persistence = getService<{
        stat?: (id: string) => Promise<{
          header?: {
            agentPreset?: string
            parentSession?: string
            isSeeded?: boolean
            origin?: 'subagent'
            cwd?: string
          }
        } | undefined>
      }>('sessionPersistence')
      if (!persistence?.stat) {
        return hasAcpWithoutRoutes() ? { sessionId, isAcp: true } : undefined
      }
      let snap: Awaited<ReturnType<NonNullable<typeof persistence.stat>>>
      try {
        snap = await persistence.stat(sessionId)
      } catch (error) {
        const rec = error as { code?: unknown; name?: unknown }
        const code = typeof rec?.code === 'string' ? rec.code : ''
        const name = typeof rec?.name === 'string' ? rec.name : ''
        const isNotFound =
          code === 'ENOENT'
          || code === 'NOT_FOUND'
          || code === 'SESSION_NOT_FOUND'
          || name === 'NotFoundError'
        if (!isNotFound) throw error
        snap = undefined
      }
      const header = snap?.header
      if (!header) {
        return hasAcpWithoutRoutes() ? { sessionId, isAcp: true } : undefined
      }
      const selected = routes?.size ? await savedSelection(ctx, sessionId) : undefined
      const agentPreset = header.agentPreset
      return {
        sessionId,
        ...(agentPreset !== undefined ? { agentPreset } : {}),
        ...(isExternal(selected?.provider, agentPreset) ? { isAcp: true } : {}),
        ...(header.parentSession !== undefined ? { parentSessionId: header.parentSession } : {}),
        ...(header.isSeeded !== undefined ? { isSeeded: header.isSeeded } : {}),
        ...(header.origin !== undefined ? { origin: header.origin } : {}),
        ...(header.cwd !== undefined ? { cwd: header.cwd } : {}),
      }
    },
  }
}

function buildRuntimeBridge(
  ctx: CordisLikeContext,
  hostInspector: ReturnType<typeof buildHostInspector>,
): HostRuntimeBridge {
  const getService = <T>(key: string): T | undefined => {
    try {
      return (ctx.get?.(key) ?? (ctx as unknown as Record<string, unknown>)[key]) as T | undefined
    } catch {
      return undefined
    }
  }

  return {
    async readActiveHistory(sessionId: string) {
      type Session = {
        header: { cwd?: string; agentPreset?: string }
        deriveMessages(): DshMessage[]
      }
      const query = getService<{
        inspectSession<T>(id: string, read: (session: Session) => T): Promise<T>
      }>('sessionQuery')
      if ((await hostInspector.inspect(sessionId))?.isAcp) return undefined
      return query?.inspectSession(sessionId, session => {
        return { messages: session.deriveMessages(), cwd: session.header.cwd }
      })
    },
    async getEditBudgetFacts(sessionId: string) {
      type Live = {
        model?: { current(): Selection | undefined }
        session?: { requestHeader?(): Parameters<typeof createEditBudgetFacts>[2] }
        options?: { maxTokens?: number }
      }
      const agents = getService<{ get(id: string): Live | undefined }>('agents')
      const llm = getService<{ resolveModelInfo(provider: string, model: string): Promise<Parameters<typeof createEditBudgetFacts>[1]> }>('llm')
      if (!llm?.resolveModelInfo) return undefined
      try {
        const live = agents?.get(sessionId)
        const selected = live ? live.model?.current() : await savedSelection(ctx, sessionId)
        if (!selected?.provider || !selected.model) return undefined
        const { provider, model, reasoningEffort } = selected
        const info = await llm.resolveModelInfo(provider, model)
        const current = live ? live.model?.current() : await savedSelection(ctx, sessionId)
        if (agents?.get(sessionId) !== live || current?.provider !== provider || current.model !== model ||
            current.reasoningEffort !== reasoningEffort) return undefined
        const header = live?.session?.requestHeader?.()
        const tools = live ? this.listToolSchemas?.(sessionId) : undefined
        return createEditBudgetFacts(selected, info, header, live?.options?.maxTokens, tools?.length ? tools : undefined)
      } catch {
        ctx.logger?.warn('Cannot determine the selected session model budget; returning unknown')
        return undefined
      }
    },
    getAgent(sessionId: string) {
      const agents = getService<{ get?: (id: string) => unknown }>('agents')
      return agents?.get?.(sessionId) as ReturnType<NonNullable<HostRuntimeBridge['getAgent']>>
    },
    async resumeAgent(sessionId: string) {
      const agents = getService<{
        get?: (id: string) => unknown
        resume?: (opts: { sessionId: string }) => Promise<{ agent?: unknown }>
      }>('agents')
      const live = agents?.get?.(sessionId)
      if (live) return live as ReturnType<NonNullable<HostRuntimeBridge['getAgent']>>
      if (!agents?.resume) return undefined
      try {
        const handle = await agents.resume({ sessionId })
        return (handle?.agent ?? agents.get?.(sessionId)) as ReturnType<NonNullable<HostRuntimeBridge['getAgent']>>
      } catch {
        return undefined
      }
    },
    getDefaultModel() {
      const defaultModel = getService<{ currentSelection?: () => { provider: string; model: string; reasoningEffort?: string } }>(
        'agentDefaultModel',
      )
      return defaultModel?.currentSelection?.()
    },
    isAcpSession(sessionId: string) {
      return Boolean(hostInspector.inspectSync(sessionId)?.isAcp)
    },
    async inspectSession(sessionId: string) {
      return hostInspector.inspect(sessionId)
    },
    async runTool(agent, name, args, signal) {
      const tools = ctx.tools
      if (!tools.execute) throw new Error('宿主未提供工具执行器')
      const selection = agent.model?.current?.()
      const toolSet = selection && tools.resolve
        ? await tools.resolve({ agent, modelSelection: selection, signal }) : undefined
      try {
        // Omitting log is the host's out-of-turn execution mode.
        const batch = await tools.execute({
          agent, signal, toolSet,
          calls: [{ type: 'tool-call', id: 'manual_' + crypto.randomUUID(), name, arguments: args }],
        })
        const result = batch.results[0]?.result
        if (!result) throw new Error('工具未返回结果')
        const content = result.content.map(block => block.type === 'text' ? block.text : '[' + block.type + ']').join('\n')
        return { content, isError: result.isError }
      } finally {
        toolSet?.dispose()
      }
    },
    listToolSchemas(sessionId?: string) {
      const toolsService =
        getService<{ schemas?: (scope?: unknown) => readonly unknown[] }>('tools')
        ?? ctx.tools
      if (!toolsService || typeof toolsService.schemas !== 'function') {
        return []
      }
      let scope: unknown
      if (sessionId) {
        try {
          const agents = getService<{ get?: (id: string) => unknown }>('agents')
          scope = agents?.get?.(sessionId)
        } catch {
          scope = undefined
        }
      }
      let rawSchemas: readonly unknown[]
      try {
        rawSchemas = scope !== undefined ? toolsService.schemas(scope) : toolsService.schemas()
      } catch {
        if (scope === undefined) return []
        try {
          rawSchemas = toolsService.schemas()
        } catch {
          return []
        }
      }
      if (!Array.isArray(rawSchemas)) return []
      const entries: HostToolSchemaEntry[] = []
      for (const item of rawSchemas) {
        if (!item || typeof item !== 'object') continue
        const rec = item as Record<string, unknown>
        const toolName = typeof rec['name'] === 'string' ? rec['name'].trim() : ''
        if (!toolName) continue
        const description = typeof rec['description'] === 'string' ? rec['description'] : undefined
        let parameters: Record<string, unknown> | undefined
        if (rec['parameters'] && typeof rec['parameters'] === 'object' && !Array.isArray(rec['parameters'])) {
          try {
            const cloned = JSON.parse(JSON.stringify(rec['parameters'])) as unknown
            if (cloned && typeof cloned === 'object' && !Array.isArray(cloned)) {
              parameters = cloned as Record<string, unknown>
            }
          } catch {
            // Ignore non-serializable parameter schemas
          }
        }
        entries.push({
          name: toolName,
          ...(description !== undefined ? { description } : {}),
          ...(parameters !== undefined ? { parameters } : {}),
        })
      }
      return entries
    },
    streamLlm(options) {
      const llm = getService<{ stream?: (opts: unknown) => AsyncIterable<LlmStreamChunk> }>('llm')
      if (!llm?.stream) {
        throw new Error('Host LLM service is not mounted')
      }
      return llm.stream(options)
    },
    ...(ctx.logger ? { logger: ctx.logger } : {}),
  }
}

export function apply(ctx: CordisLikeContext, rawConfig: PluginConfig | ResolvedPluginConfig = {}): void {
  const refuseWithCompeting =
    rawConfig.refuseWithCompetingCompressors
    ?? rawConfig.refuseWithBillionContext
    ?? true
  const competingPlugins = detectCompetingCompressors(ctx.loader?.entries?.())
  if (competingPlugins.length > 0) {
    const msg =
      `[dsh-context-os] Detected active competing compressor plugin(s) in the same profile: ${competingPlugins.join(', ')}. `
      + 'Competing compressors mutate tool outputs before ContextOS or intercept llm.stream / wire requests, which conflicts with mutable ContextOS. '
      + (refuseWithCompeting
        ? 'Skipping ContextProvider activation to prevent dual context corruption (disable the conflicting plugin or set refuseWithCompetingCompressors=false to override).'
        : 'Proceeding because refuseWithCompetingCompressors=false; external archive markers will be flagged to prevent double-archiving.')
    ctx.logger?.warn(msg)
    if (refuseWithCompeting) return
  }

  const dshHome = process.env['DSH_HOME'] || join(homedir(), '.dsh')
  const rootDir = rawConfig.rootDir || join(dshHome, 'context-workspaces')
  let manager!: DshContextManager
  const hostInspector = buildHostInspector(ctx, async (sessionId, signal) => {
    try {
      const result = await manager.compactSession({
        sessionId,
        trigger: 'pressure',
        signal: signal ?? new AbortController().signal,
      })
      if (result && result.foldedCount > 0) {
        ctx.logger?.info(
          `[dsh-context-os] Auto-compacted session "${sessionId}" on token threshold: `
          + `folded ${result.foldedCount} items (freed ~${result.freedTokens ?? 0} tokens)`,
        )
      }
    } catch (error: unknown) {
      if (signal?.aborted) throw error
      const msg = error instanceof Error ? error.message : String(error)
      ctx.logger?.warn(`[dsh-context-os] Auto-compaction failed for session "${sessionId}": ${msg}; continuing step`)
    }
  })
  manager = new DshContextManager(rootDir, hostInspector, ctx.logger, { sessionsRoot: join(dshHome, 'sessions') })
  const runtimeBridge = buildRuntimeBridge(ctx, hostInspector)
  manager.setRuntimeBridge(runtimeBridge)
  manager.setDefaultPinRules(rawConfig.defaultPinRules)
  manager.setDeleteSkipsPinned(rawConfig.deleteSkipsPinned)
  manager.setIngressProjectionPolicy({
    ingressArchiveEnabled: rawConfig.autoIngressArchive ?? true,
    callArgFoldEnabled: rawConfig.autoCallArgFold ?? true,
  })
  manager.setCompactKeepRecentTurns(rawConfig.compactKeepRecentTurns ?? 2)
  manager.setAutoCompactThresholdTokens(rawConfig.autoCompactThresholdTokens ?? 0)
  manager.compactInstruction = rawConfig.compactInstruction ?? ''
  manager.compactPrompt = rawConfig.compactPrompt ?? ''
  manager.injectionSettings = rawConfig
  ctx.on?.('agent/previous-assistant-model', agent => manager.previousAssistantModel(agent.session.id))

  ctx.provide('contextProvider', manager)
  ctx.effect(() => () => {
    manager.close()
  }, 'dsh-context-os: close workspace stores')

  const tools = createContextTools(manager)
  ctx.effect(() => {
    const disposers = tools.map((tool) => ctx.tools.register(tool))
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'dsh-context-os: register context tools')

  // Optionally attach authenticated HTTP routes when running inside DSH web host.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (scope) => {
      if (!scope.connection?.fetch?.register) return
      scope.effect(
        () => registerContextHttpRoutes(scope.connection!, manager, runtimeBridge),
        'dsh-context-os: register HTTP routes',
      )
      scope.logger?.info('[dsh-context-os] Registered authenticated HTTP routes at /api/context-os.*')
    })
  } else if (ctx.connection?.fetch?.register) {
    ctx.effect(
      () => registerContextHttpRoutes(ctx.connection!, manager, runtimeBridge),
      'dsh-context-os: register HTTP routes',
    )
  }

  ctx.logger?.info(`[dsh-context-os] Active; mutable context workspaces at ${rootDir}`)
}
