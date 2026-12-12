import { DefaultPinSettings, type DefaultPinSettingsProps } from './DefaultPinSettings.tsx'
import { zh as pinZh, en as pinEn } from './default-pin-settings-locales.ts'
import { createHandleVisibilityPreference, HandleVisibilitySetting, type HandleVisibilitySettingProps } from './HandleVisibilitySetting.tsx'
import { createContextOsChatExtension } from './context-os/ContextOsChatExtension.tsx'
import type { ChatViewExtension } from './context-os/host-kit.tsx'
import type { ComponentType } from 'react'
import {
  ContextTreePanelIcon,
  type ContextTreePanelIconProps,
} from './ContextTreePanelIcon.tsx'
import {
  GlobalContextTreePanel,
  type GlobalContextTreePanelProps,
} from './GlobalContextTreePanel.tsx'
import type {
  GlobalTreeBridge,
  PendingContextJump,
  WorkspaceSessionHint,
} from './types.ts'

export const name = '@dsh-external/dsh-context-os'
export const inject = ['slots', 'sessions', 'locale']

export const PANEL_ID = 'context-tree'
const PANEL_ORDER = 20
const PANEL_LABEL = '上下文树'

export interface ContextOsClientService {
  openGlobalTree: () => void
  notifyChanged: (sessionId?: string) => void
}

interface ContextOsWindow extends Window {
  __DSH_CONTEXT_OS__?: ContextOsClientService
  __DSH_CONTEXT_OS_PENDING_JUMP__?: PendingContextJump
}

interface ObservableLike<T> {
  getSnapshot?: () => T
  subscribe?: (listener: () => void) => () => void
}

interface SubagentCatalogEntryLike {
  id: string
  mode?: string
  label?: string
  createdAt?: number
  callId?: string
  spawnCallId?: string
  spawnKind?: string
}

interface SessionProjectionValuesLike {
  title?: string
  agentPreset?: string
  subagentCatalog?: readonly SubagentCatalogEntryLike[]
}

interface SessionSummaryLike {
  id: string
  title?: string
  displayTitle?: string
  cwd?: string
  parentId?: string
  origin?: 'subagent' | string
  running?: boolean
  blank?: boolean
  updatedAt?: number
  retainedBy?: Readonly<Record<string, number | undefined>>
  projectionValues?: Readonly<SessionProjectionValuesLike>
}

interface SessionListSnapshotLike {
  ids?: readonly string[]
  byId?: Readonly<Record<string, SessionSummaryLike | undefined>>
  projectionsBySession?: Readonly<
    Record<string, { values?: Readonly<SessionProjectionValuesLike> } | undefined>
  >
}

interface WorkspaceViewLike {
  workspaceId: string
  path?: string
  sessionIds?: readonly string[]
}

interface WorkspacesServiceLike {
  list?: ObservableLike<{
    items?: readonly WorkspaceViewLike[]
    archivedSessionIds?: readonly string[]
  }>
}

interface UiWorkspaceLike {
  openSession?: (target: string) => void
}

interface LayoutPanelInfoLike {
  readonly activePanelId?: string | null
}

interface LayoutLike {
  readonly panelInfo?: ObservableLike<LayoutPanelInfoLike>
  selectPanel?: (panelId: string | null) => void
}

interface SidebarRightLike {
  mounted?: ObservableLike<string | undefined>
}

interface SlotsLike {
  inject(slotName: string, fn: () => () => void): (() => void) | void
  register<P>(descriptor: Record<string, unknown>, component: ComponentType<P>): () => void
}

interface ClientContextLike {
  get?: (serviceName: string) => unknown
  provide?: (serviceName: string, value: unknown) => void
  effect?: (fn: () => (() => void) | void, label?: string) => () => void
  inject?: (
    services: readonly string[],
    callback: (scope: ClientContextLike) => void,
  ) => void
  sessions?: {
    list?: ObservableLike<SessionListSnapshotLike>
  }
  slots: SlotsLike
  layout?: LayoutLike
  sidebarRight?: SidebarRightLike
}

function getService<T>(ctx: ClientContextLike, serviceName: string): T | undefined {
  try {
    const viaGet = ctx.get?.(serviceName)
    if (viaGet !== undefined) return viaGet as T
    const viaProp = (ctx as unknown as Record<string, unknown>)[serviceName]
    return viaProp as T | undefined
  } catch {
    return undefined
  }
}

function registerEffect(
  ctx: ClientContextLike,
  setup: () => (() => void) | void,
  label: string,
): void {
  if (typeof ctx.effect === 'function') {
    ctx.effect(setup, label)
  } else {
    setup()
  }
}

function getActiveSessionId(ctx: ClientContextLike, fallbackSessionId?: string): string | null {
  try {
    const list = ctx.sessions?.list?.getSnapshot?.()
    const byId = list?.byId
    if (byId) {
      for (const [id, row] of Object.entries(byId)) {
        if (row && (row.retainedBy?.['mainView'] ?? 0) > 0) {
          return id
        }
      }
    }
  } catch {
    // Ignore snapshot errors
  }

  try {
    const sidebarRight = getService<SidebarRightLike>(ctx, 'sidebarRight')
    const mounted = sidebarRight?.mounted?.getSnapshot?.()
    if (typeof mounted === 'string' && mounted.length > 0) return mounted
  } catch {
    // Ignore optional service lookup errors
  }

  if (fallbackSessionId && fallbackSessionId.length > 0) return fallbackSessionId
  return null
}

function extractSubagentCatalogMap(
  list: SessionListSnapshotLike | undefined,
): Map<string, { parentSessionId: string; entry: SubagentCatalogEntryLike }> {
  const map = new Map<string, { parentSessionId: string; entry: SubagentCatalogEntryLike }>()
  const projections = list?.projectionsBySession
  if (!projections) return map
  for (const [parentSessionId, proj] of Object.entries(projections)) {
    const catalog = proj?.values?.subagentCatalog
    if (!Array.isArray(catalog)) continue
    for (const entry of catalog) {
      if (entry && typeof entry.id === 'string' && entry.id.length > 0) {
        map.set(entry.id, { parentSessionId, entry })
      }
    }
  }
  return map
}

function buildHintFromList(
  list: SessionListSnapshotLike | undefined,
  catalogMap: Map<string, { parentSessionId: string; entry: SubagentCatalogEntryLike }>,
  sessionId: string,
): WorkspaceSessionHint {
  const summary = list?.byId?.[sessionId]
  const projValues = list?.projectionsBySession?.[sessionId]?.values
  const catalogHit = catalogMap.get(sessionId)

  const parentSessionId = summary?.parentId ?? catalogHit?.parentSessionId
  const parentSummary = parentSessionId ? list?.byId?.[parentSessionId] : undefined

  const title =
    (typeof summary?.title === 'string' && summary.title.trim().length > 0
      ? summary.title
      : undefined) ??
    (typeof projValues?.title === 'string' && projValues.title.trim().length > 0
      ? projValues.title
      : undefined) ??
    (typeof catalogHit?.entry.label === 'string' && catalogHit.entry.label.trim().length > 0
      ? catalogHit.entry.label
      : undefined) ??
    (typeof summary?.displayTitle === 'string' && summary.displayTitle.trim().length > 0
      ? summary.displayTitle
      : undefined)

  const agentPreset =
    (typeof summary?.projectionValues?.agentPreset === 'string'
      ? summary.projectionValues.agentPreset
      : undefined) ??
    (typeof projValues?.agentPreset === 'string' ? projValues.agentPreset : undefined)

  const mode = catalogHit?.entry.mode
  const isSubagent = summary?.origin === 'subagent' || Boolean(catalogHit)
  const isAcp =
    mode === 'external' || (typeof agentPreset === 'string' && /acp/i.test(agentPreset))

  let spawnKind: 'spawn' | 'fork' | undefined
  if (mode === 'fork') {
    spawnKind = 'fork'
  } else if (parentSessionId && !isSubagent) {
    // Ordinary DSH fork retains parentSessionId without origin === 'subagent'
    spawnKind = 'fork'
  } else if (isSubagent) {
    spawnKind = 'spawn'
  }

  const spawnCallId = catalogHit?.entry.spawnCallId ?? catalogHit?.entry.callId
  const cwd = summary?.cwd ?? parentSummary?.cwd
  const updatedAt = summary?.updatedAt ?? catalogHit?.entry.createdAt

  return {
    sessionId,
    origin: isSubagent ? 'subagent' : 'main',
    running: Boolean(summary?.running),
    blank: Boolean(summary?.blank),
    ...(title !== undefined ? { title } : {}),
    ...(cwd !== undefined ? { cwd } : {}),
    ...(parentSessionId !== undefined ? { parentSessionId } : {}),
    ...(agentPreset !== undefined ? { agentPreset } : {}),
    ...(mode !== undefined ? { mode } : {}),
    ...(spawnKind !== undefined ? { spawnKind } : {}),
    ...(spawnCallId !== undefined ? { spawnCallId } : {}),
    ...(isAcp ? { isAcp: true } : {}),
    ...(updatedAt !== undefined ? { updatedAt } : {}),
  }
}

function listWorkspaceSessionHints(
  ctx: ClientContextLike,
  fallbackActiveId?: string,
): WorkspaceSessionHint[] {
  const list = ctx.sessions?.list?.getSnapshot?.()
  const catalogMap = extractSubagentCatalogMap(list)
  const activeId = getActiveSessionId(ctx, fallbackActiveId)

  const allIds = new Set<string>()
  for (const id of list?.ids ?? []) allIds.add(id)
  for (const id of Object.keys(list?.byId ?? {})) allIds.add(id)
  for (const id of catalogMap.keys()) allIds.add(id)
  if (activeId) allIds.add(activeId)

  const hintsById = new Map<string, WorkspaceSessionHint>()
  for (const id of allIds) {
    hintsById.set(id, buildHintFromList(list, catalogMap, id))
  }

  // Resolve root cwd for any session by walking parentSessionId chain
  const resolveEffectiveCwd = (sid: string): string | undefined => {
    const seen = new Set<string>()
    let cur: string | undefined = sid
    while (cur && !seen.has(cur)) {
      seen.add(cur)
      const h = hintsById.get(cur)
      if (h?.cwd) return h.cwd
      cur = h?.parentSessionId
    }
    return undefined
  }

  const workspacesSnap = getService<WorkspacesServiceLike>(ctx, 'workspaces')?.list?.getSnapshot?.()
  const archivedSet = new Set<string>(workspacesSnap?.archivedSessionIds ?? [])

  const findRootSessionId = (sid: string): string => {
    const seen = new Set<string>()
    let cur = sid
    while (!seen.has(cur)) {
      seen.add(cur)
      const parent = hintsById.get(cur)?.parentSessionId
      if (!parent || !hintsById.has(parent)) break
      cur = parent
    }
    return cur
  }

  let workspaceMemberIds: Set<string> | null = null
  let targetCwd: string | undefined

  if (activeId) {
    const activeRoot = findRootSessionId(activeId)
    const activeWorkspace = workspacesSnap?.items?.find(
      (ws) => ws.sessionIds?.includes(activeId) || ws.sessionIds?.includes(activeRoot),
    )
    if (activeWorkspace) {
      workspaceMemberIds = new Set(activeWorkspace.sessionIds ?? [])
      targetCwd = activeWorkspace.path ?? resolveEffectiveCwd(activeId)
    } else {
      targetCwd = resolveEffectiveCwd(activeId)
    }
  }

  const includedIds = new Set<string>()
  const belongsToCurrentWorkspace = (sid: string): boolean => {
    if (sid === activeId) return true
    if (archivedSet.has(sid)) return false
    if (!workspaceMemberIds && !targetCwd) return true

    const rootId = findRootSessionId(sid)
    if (workspaceMemberIds) {
      if (workspaceMemberIds.has(sid) || workspaceMemberIds.has(rootId)) return true
    }
    if (targetCwd) {
      const cwd = resolveEffectiveCwd(sid)
      if (cwd === targetCwd) return true
    }
    return false
  }

  for (const sid of allIds) {
    if (belongsToCurrentWorkspace(sid)) {
      includedIds.add(sid)
      let cur = hintsById.get(sid)?.parentSessionId
      const guard = new Set<string>()
      while (cur && !guard.has(cur) && hintsById.has(cur)) {
        guard.add(cur)
        includedIds.add(cur)
        cur = hintsById.get(cur)?.parentSessionId
      }
    }
  }

  // Ensure direct/nested children of any included session are included (e.g. subagents / external ACP)
  let added = true
  while (added) {
    added = false
    for (const [sid, hint] of hintsById) {
      if (includedIds.has(sid)) continue
      if (archivedSet.has(sid) && sid !== activeId) continue
      if (hint.parentSessionId && includedIds.has(hint.parentSessionId)) {
        includedIds.add(sid)
        added = true
      }
    }
  }

  const result: WorkspaceSessionHint[] = []
  for (const sid of includedIds) {
    const hint = hintsById.get(sid)
    if (hint) result.push(hint)
  }
  return result
}

export function apply(ctx: ClientContextLike): void {
  const locale = getService<{ register(namespace: string, dictionaries: Record<string, Record<string, string>>): () => void }>(ctx, 'locale')
  if (locale) registerEffect(ctx, () => locale.register('contextOs.defaultPinRules', { zh: pinZh, en: pinEn }), 'dsh-context-os: pin-rule dictionaries')
  ctx.slots.inject('plugins.row.config', () => ctx.slots.register<DefaultPinSettingsProps>({
    name: 'plugins.row.config',
    key: '@dsh-external/dsh-context-os#dsh-context-os',
    locale: 'contextOs.defaultPinRules',
  }, DefaultPinSettings))

  const handleVisibility = createHandleVisibilityPreference()
  registerEffect(ctx, () => {
    if (typeof document === 'undefined') return
    const root = document.documentElement
    const previous = root.style.getPropertyValue('--dsh-context-supplemental-handle-opacity')
    const sync = (): void => {
      root.style.setProperty('--dsh-context-supplemental-handle-opacity', handleVisibility.getSnapshot() === 'always' ? '0.72' : '0')
    }
    sync()
    const unsubscribe = handleVisibility.subscribe(sync)
    return () => {
      unsubscribe()
      if (previous) root.style.setProperty('--dsh-context-supplemental-handle-opacity', previous)
      else root.style.removeProperty('--dsh-context-supplemental-handle-opacity')
    }
  }, 'dsh-context-os: handle-visibility')
  ctx.slots.inject('settings.general.item', () => ctx.slots.register<HandleVisibilitySettingProps>({
    name: 'settings.general.item',
    id: 'context-os-handle-visibility',
    order: 30,
    inject: () => ({
      hooks: { visibility: handleVisibility },
      setVisibility: (value: 'hover' | 'always') => handleVisibility.set(value),
    }),
  }, HandleVisibilitySetting))

  ctx.inject?.(['uiChatExtensions'], (scope) => {
    const registry = getService<{ register(extension: ChatViewExtension): () => void }>(scope, 'uiChatExtensions')
    if (!registry) throw new Error('uiChatExtensions service is unavailable in its injection scope')
    registerEffect(scope, () => registry.register(createContextOsChatExtension()), 'dsh-context-os: chat-extension')
  })

  const openGlobalTree = (): void => {
    try {
      const layout = getService<LayoutLike>(ctx, 'layout')
      layout?.selectPanel?.(PANEL_ID)
    } catch {
      // Ignore if layout service or main panel is unavailable
    }
  }

  const notifyChanged = (sessionId?: string): void => {
    if (typeof window === 'undefined') return
    window.dispatchEvent(
      new CustomEvent('dsh-context-os:changed', {
        detail: sessionId ? { sessionId } : {},
      }),
    )
  }

  const clientService: ContextOsClientService = {
    openGlobalTree,
    notifyChanged,
  }

  try {
    ctx.provide?.('contextOsClient', clientService)
  } catch {
    // Ignore if host context does not expose provide()
  }

  registerEffect(
    ctx,
    () => {
      if (typeof window === 'undefined') return
      const win = window as ContextOsWindow
      win.__DSH_CONTEXT_OS__ = clientService
      const onOpenTree = (): void => {
        openGlobalTree()
      }
      window.addEventListener('dsh-context-os:open-tree', onOpenTree)
      return () => {
        window.removeEventListener('dsh-context-os:open-tree', onOpenTree)
        if (win.__DSH_CONTEXT_OS__ === clientService) {
          delete win.__DSH_CONTEXT_OS__
        }
      }
    },
    'dsh-context-os: window-client-bridge',
  )

  const createGlobalTreeBridge = (fallbackSessionId?: string): GlobalTreeBridge => ({
    getActiveSessionId: () => getActiveSessionId(ctx, fallbackSessionId),
    listWorkspaceSessions: () => listWorkspaceSessionHints(ctx, fallbackSessionId),
    subscribe: (listener: () => void) => {
      const unsubs: Array<() => void> = []
      const unsubSessions = ctx.sessions?.list?.subscribe?.(listener)
      if (unsubSessions) unsubs.push(unsubSessions)

      try {
        const workspaces = getService<WorkspacesServiceLike>(ctx, 'workspaces')
        const unsubWorkspaces = workspaces?.list?.subscribe?.(listener)
        if (unsubWorkspaces) unsubs.push(unsubWorkspaces)
      } catch {
        // Ignore optional service error
      }

      return () => {
        for (const u of unsubs) u()
      }
    },
    openSession: (targetSessionId: string, jumpToPlacementId?: string, targetRevision?: number) => {
      const jumpPayload: PendingContextJump | undefined = jumpToPlacementId
        ? {
            sessionId: targetSessionId,
            placementId: jumpToPlacementId,
            ...(targetRevision !== undefined ? { targetRevision } : {}),
            ts: Date.now(),
          }
        : undefined

      // Persist pending jump BEFORE switching session / returning to the conversation main panel
      // so newly-mounted native ui-chat consumes it deterministically once targetRevision arrives.
      if (jumpPayload && typeof window !== 'undefined') {
        ;(window as ContextOsWindow).__DSH_CONTEXT_OS_PENDING_JUMP__ = jumpPayload
      }

      try {
        const uiWorkspace = getService<UiWorkspaceLike>(ctx, 'uiWorkspace')
        uiWorkspace?.openSession?.(targetSessionId)
      } catch {
        // Ignore if uiWorkspace is unavailable
      }

      // Ensure the central main slot returns to the `conversation` panel (activePanelId === null)
      // even if uiWorkspace was unavailable or skipped panel switching.
      try {
        const layout = getService<LayoutLike>(ctx, 'layout')
        const activePanelId = layout?.panelInfo?.getSnapshot?.()?.activePanelId
        if (activePanelId !== null) {
          layout?.selectPanel?.(null)
        }
      } catch {
        // Ignore if layout is unavailable
      }

      if (jumpPayload && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('dsh-context-os:jump', {
            detail: jumpPayload,
          }),
        )
      }
    },
  })

  const globalTreeBridge = createGlobalTreeBridge()

  // Register workspace-level Global Context Tree into official root slots:
  // `main` (keyed, root) + `sidebar.panellist` (list, root), matching ui-schedule / ui-plugin-manager.
  ctx.slots.inject('main', () =>
    ctx.slots.register<GlobalContextTreePanelProps>(
      {
        name: 'main',
        key: PANEL_ID,
        inject: () => ({
          bridge: globalTreeBridge,
        }),
      },
      GlobalContextTreePanel,
    ),
  )

  ctx.slots.inject('sidebar.panellist', () =>
    ctx.slots.register<ContextTreePanelIconProps>(
      {
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: PANEL_ORDER,
        label: () => PANEL_LABEL,
      },
      ContextTreePanelIcon,
    ),
  )
}
