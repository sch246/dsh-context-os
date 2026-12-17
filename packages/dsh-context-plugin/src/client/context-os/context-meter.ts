import type { WorkspaceViewState } from './types.ts'

/** Full active context, excluding separately advertised tool definitions. */
export interface ContextEstimate {
  readonly systemTokens: number
  readonly messageTokens: number
}

interface EstimateSource {
  getSnapshot(): ContextEstimate | undefined
  subscribe(listener: () => void): () => void
}

/** Minimal browser-side uiSession.provide API. Cordis owns the contribution lifetime. */
export interface MeterSessionService {
  provide(descriptor: {
    hooks: readonly ['contextEstimate']
    resolve(binding: { sessionId: string }): { hooks: { contextEstimate: EstimateSource } }
  }): () => void
}

/** A request containing the summary supersedes the edit estimate with its own usage. */
export function estimateEditedContext(state: WorkspaceViewState): ContextEstimate | undefined {
  const budget = state.budget
  if (!state.exists || state.capabilities?.driver === 'acp' || !budget) return undefined
  const { totalTokens, byCategory, kvCache } = budget
  if (!(budget.hasUnsentSummary ?? (byCategory.summary > 0 && (state.traceCount === 0 || kvCache.invalidatedFromIndex !== null)))) {
    return undefined
  }
  const systemTokens = byCategory.system
  if (!Number.isSafeInteger(totalTokens) || !Number.isSafeInteger(systemTokens) || systemTokens < 0 || totalTokens < systemTokens) {
    return undefined
  }
  return { systemTokens, messageTokens: totalTokens - systemTokens }
}

/** Keep only mounted views. For split views the newest accepted workspace revision wins. */
export function createContextMeter(service: MeterSessionService) {
  type Publication = { revision: number; estimate: ContextEstimate | undefined }
  const views = new Map<string, Set<Publication>>()
  const listeners = new Map<string, Set<() => void>>()
  function current(id: string) {
    let latest: Publication | undefined
    for (const view of views.get(id) ?? []) {
      if (!latest || view.revision >= latest.revision) latest = view
    }
    return latest?.estimate
  }
  function notify(id: string) {
    listeners.get(id)?.forEach(listener => listener())
  }
  service.provide({
    hooks: ['contextEstimate'],
    resolve: ({ sessionId }) => ({ hooks: { contextEstimate: {
      getSnapshot: () => current(sessionId),
      subscribe(listener) {
        const local = listeners.get(sessionId) ?? new Set<() => void>()
        listeners.set(sessionId, local)
        local.add(listener)
        return () => {
          local.delete(listener)
          if (!local.size) listeners.delete(sessionId)
        }
      },
    } } }),
  })
  return (state: WorkspaceViewState) => {
    const { sessionId, revision } = state
    const local = views.get(sessionId) ?? new Set<Publication>()
    views.set(sessionId, local)
    const view = { revision, estimate: estimateEditedContext(state) }
    local.add(view)
    notify(sessionId)
    return () => {
      local.delete(view)
      if (!local.size) views.delete(sessionId)
      notify(sessionId)
    }
  }
}
