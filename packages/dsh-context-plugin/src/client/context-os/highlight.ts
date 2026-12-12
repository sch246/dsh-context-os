/**
 * Unified 3-tier highlight coordination layer + FLIP registry for ContextOS.
 *
 * Layer 1 (Bottom): Viewport visible range — drives subtle Minimap-style viewport band
 *                   and active accordion segment on the right rail.
 * Layer 2 (Middle): Bidirectional linked hover (Flow <-> Rail) — theme-blue halo matching edit preview.
 * Layer 3 (Top):    Persistent selection,
 *                   and action previews (edit blue, delete red + pinned green shield, group/summarize).
 */
import { createContext, useContext } from 'react'
import type { HoverPreviewIntent } from './types.ts'

export type HighlightSource = 'flow' | 'rail'

export type LinkedHoverTarget =
  | {
      readonly source: HighlightSource
      readonly kind: 'block'
      readonly occurrenceKey?: string
      readonly placementId?: string
      readonly turn?: number
    }
  | {
      readonly source: HighlightSource
      readonly kind: 'range'
      readonly occurrenceKeys?: ReadonlySet<string>
      readonly placementIds?: ReadonlySet<string>
      readonly forkPlacementIds?: ReadonlySet<string>
    }
  | {
      readonly source: HighlightSource
      readonly kind: 'fork'
      readonly forkPlacementId: string
    }

export interface ViewportVisibleRange {
  readonly occurrenceKeys: ReadonlySet<string>
  readonly placementIds: ReadonlySet<string>
  readonly forkPlacementIds: ReadonlySet<string>
  /** Center-most visible occurrenceKey used to drive accordion segment auto-expansion. */
  readonly anchorOccurrenceKey: string | null
  readonly anchorForkPlacementId: string | null
}

export const EMPTY_VIEWPORT_RANGE: ViewportVisibleRange = {
  occurrenceKeys: new Set<string>(),
  placementIds: new Set<string>(),
  forkPlacementIds: new Set<string>(),
  anchorOccurrenceKey: null,
  anchorForkPlacementId: null,
}

export interface SelectionHighlight {
  readonly occurrenceKeys: ReadonlySet<string>
  readonly placementIds: ReadonlySet<string>
}

/** Target descriptor sent from the right rail (e.g. double-click bar) to select a contiguous flow range. */
export interface FlowRangeSelectTarget {
  readonly occurrenceKeys: readonly string[]
  readonly placementIds: readonly string[]
}

export interface ActionPreviewHighlight {
  readonly targetKey: string | null
  readonly inSelection: boolean
  readonly intent: HoverPreviewIntent
}

export interface ContextHighlightState {
  readonly viewport: ViewportVisibleRange
  readonly linkedHover: LinkedHoverTarget | null
  readonly selection: SelectionHighlight | null
  readonly actionPreview: ActionPreviewHighlight | null
  readonly visibleUsers: ReadonlySet<string>
}

const EMPTY_STRING_SET: ReadonlySet<string> = new Set<string>()

export const EMPTY_HIGHLIGHT_STATE: ContextHighlightState = {
  viewport: EMPTY_VIEWPORT_RANGE,
  linkedHover: null,
  selection: null,
  actionPreview: null,
  visibleUsers: EMPTY_STRING_SET,
}

export interface BlockHighlightResolution {
  /** Resolved action/preview intent for ContextBlock styling (edit/delete/group/summarize). */
  readonly previewIntent: HoverPreviewIntent
  /** Whether highlighted via bidirectional Flow <-> Rail hover link (renders theme-blue halo). */
  readonly isLinkedHover: boolean
  /** Whether inside the active viewport visible range. */
  readonly isInViewport: boolean
}

export interface ForkHighlightResolution {
  readonly isLinkedHover: boolean
  readonly isInViewport: boolean
}

export interface RailItemHighlightResolution {
  readonly isInViewport: boolean
  readonly isLinkedHover: boolean
  readonly isInSelection: boolean
}

/** Resolve unified highlight styling for a middle-flow ContextBlock. */
export function resolveBlockHighlight(
  state: ContextHighlightState,
  target: {
    readonly occurrenceKey: string
    readonly placementId?: string
    readonly inSelection?: boolean
    readonly fallbackIntent?: HoverPreviewIntent
  },
): BlockHighlightResolution {
  let previewIntent: HoverPreviewIntent = target.fallbackIntent ?? null
  if (state.actionPreview && state.actionPreview.intent !== null) {
    if (
      (state.actionPreview.inSelection && target.inSelection)
      || (state.actionPreview.targetKey !== null && state.actionPreview.targetKey === target.occurrenceKey)
    ) {
      previewIntent = state.actionPreview.intent
    }
  }

  let isLinkedHover = false
  const hover = state.linkedHover
  if (hover !== null && hover.source === 'rail') {
    if (hover.kind === 'block') {
      if (
        (hover.occurrenceKey !== undefined && hover.occurrenceKey === target.occurrenceKey)
        || (hover.placementId !== undefined && target.placementId !== undefined && hover.placementId === target.placementId)
      ) {
        isLinkedHover = true
      }
    } else if (hover.kind === 'range') {
      if (
        hover.occurrenceKeys?.has(target.occurrenceKey)
        || (target.placementId !== undefined && hover.placementIds?.has(target.placementId))
      ) {
        isLinkedHover = true
      }
    }
  }

  const isInViewport =
    state.viewport.occurrenceKeys.has(target.occurrenceKey)
    || (target.placementId !== undefined && state.viewport.placementIds.has(target.placementId))

  return { previewIntent, isLinkedHover, isInViewport }
}

/** Resolve unified highlight styling for a centered InlineBranchRow or right-rail fork row. */
export function resolveForkHighlight(
  state: ContextHighlightState,
  forkPlacementId: string,
): ForkHighlightResolution {
  const hover = state.linkedHover
  let isLinkedHover = false

  if (hover !== null) {
    if (hover.kind === 'fork' && hover.forkPlacementId === forkPlacementId) {
      isLinkedHover = true
    } else if (hover.kind === 'range' && hover.forkPlacementIds?.has(forkPlacementId)) {
      isLinkedHover = true
    }
  }

  const isInViewport = state.viewport.forkPlacementIds.has(forkPlacementId)

  return { isLinkedHover, isInViewport }
}

/** Resolve unified highlight styling for an item (turn bar) on the right rail. */
export function resolveRailItemHighlight(
  state: ContextHighlightState,
  item: {
    readonly occurrenceKey?: string
    readonly placementId?: string
    readonly coveredPlacementIds?: ReadonlySet<string>
  },
): RailItemHighlightResolution {
  const isInViewport =
    (item.occurrenceKey !== undefined && state.viewport.occurrenceKeys.has(item.occurrenceKey))
    || (item.placementId !== undefined && state.viewport.placementIds.has(item.placementId))

  const hover = state.linkedHover
  let isLinkedHover = false

  if (hover !== null) {
    if (hover.kind === 'block') {
      if (
        (hover.occurrenceKey !== undefined && hover.occurrenceKey === item.occurrenceKey)
        || (hover.placementId !== undefined && item.placementId !== undefined && hover.placementId === item.placementId)
      ) {
        isLinkedHover = true
      }
    } else if (hover.kind === 'range') {
      if (
        (item.occurrenceKey !== undefined && hover.occurrenceKeys?.has(item.occurrenceKey))
        || (item.placementId !== undefined && hover.placementIds?.has(item.placementId))
      ) {
        isLinkedHover = true
      }
    }
  }

  const isInSelection =
    state.selection !== null
    && (
      (item.occurrenceKey !== undefined && state.selection.occurrenceKeys.has(item.occurrenceKey))
      || (item.placementId !== undefined && state.selection.placementIds.has(item.placementId))
    )

  return {
    isInViewport,
    isLinkedHover,
    isInSelection,
  }
}

/**
 * Lightweight FLIP position tracker keyed by `forkPlacementId`.
 * Before a group toggles expand/collapse, call `snapshotForkPositions(rootEl)` to capture
 * viewport Y coordinates of every mounted `[data-fork-placement-id]` row; when the row
 * mounts in its new topological slot, it reads and consumes its previous Y coordinate to
 * smoothly animate (`translateY(deltaY) -> translateY(0)`).
 */
export interface ForkSwitchAnchor {
  readonly anchorTop: number
  readonly mode: 'top'
  readonly deltaIndex: number
}

/** Unified request to switch branches through the single monotonic coordinator (zero-flash). */
export interface BranchSwitchRequest {
  readonly source: HighlightSource
  readonly forkPlacementId: string
  readonly fromIndex: number
  readonly toIndex: number
  readonly tipPlacementId: string
  /** Viewport top of the clicked middle-flow dot row (used to pin position when source === 'flow'). */
  readonly anchorTop?: number | null
  readonly mode?: 'top'
}

/** Live monotonic state of an active branch switch shared by middle flow and right rail. */
export interface BranchSwitchState {
  readonly token: number
  readonly source: HighlightSource
  readonly forkPlacementId: string
  readonly fromIndex: number
  readonly toIndex: number
  /**
   * Monotonic progression:
   * - `closing`: request is in flight (0ms dispatch); old active dot extinguished, old subtree collapsing,
   *   track sliding smoothly toward `toIndex`. New state is buffered until close latch + RPC both complete.
   * - `entering`: new branch committed to DOM & scroll anchored; target dot ignites, new subtree expands.
   */
  readonly phase: 'closing' | 'entering'
  readonly mode: 'top'
  readonly anchorTop: number | null
}

export interface ForkFlipRegistry {
  snapshot(rootEl: HTMLElement | null): void
  consumePreviousTop(forkPlacementId: string): number | null
  recordSwitchAnchor(forkPlacementId: string, anchor: ForkSwitchAnchor): void
  consumeSwitchAnchor(forkPlacementId: string): ForkSwitchAnchor | null
}

export function createForkFlipRegistry(): ForkFlipRegistry {
  const prevTops = new Map<string, { top: number; capturedAt: number }>()
  const switchAnchors = new Map<string, { anchor: ForkSwitchAnchor; capturedAt: number }>()
  return {
    snapshot(rootEl) {
      if (!rootEl) return
      const now = Date.now()
      const nodes = rootEl.querySelectorAll<HTMLElement>('[data-fork-placement-id]')
      for (const el of nodes) {
        const fid = el.dataset.forkPlacementId
        if (!fid) continue
        const rect = el.getBoundingClientRect()
        if (rect.height > 0 || rect.top !== 0) {
          prevTops.set(fid, { top: rect.top, capturedAt: now })
        }
      }
    },
    consumePreviousTop(forkPlacementId) {
      const entry = prevTops.get(forkPlacementId)
      if (!entry) return null
      prevTops.delete(forkPlacementId)
      if (Date.now() - entry.capturedAt > 1200) return null
      return entry.top
    },
    recordSwitchAnchor(forkPlacementId, anchor) {
      switchAnchors.set(forkPlacementId, { anchor, capturedAt: Date.now() })
    },
    consumeSwitchAnchor(forkPlacementId) {
      const entry = switchAnchors.get(forkPlacementId)
      if (!entry) return null
      switchAnchors.delete(forkPlacementId)
      if (Date.now() - entry.capturedAt > 4000) return null
      return entry.anchor
    },
  }
}

export interface ContextHighlightController {
  readonly state: ContextHighlightState
  readonly branchSwitch: BranchSwitchState | null
  readonly requestBranchSwitch: (req: BranchSwitchRequest) => void
  readonly selectFlowRange: (target: FlowRangeSelectTarget) => void
  readonly registerSelectFlowRange: (handler: ((target: FlowRangeSelectTarget) => void) | null) => void
  readonly setLinkedHover: (next: LinkedHoverTarget | null) => void
  readonly clearLinkedHoverIfSource: (source: HighlightSource) => void
  readonly setViewportRange: (next: ViewportVisibleRange) => void
  readonly setSelection: (next: SelectionHighlight | null) => void
  readonly setActionPreview: (next: ActionPreviewHighlight | null) => void
  readonly setVisibleUser: (occurrenceKey: string, visible: boolean) => void
  readonly flipRegistry: ForkFlipRegistry
}

const NOOP_FLIP_REGISTRY: ForkFlipRegistry = {
  snapshot: () => {},
  consumePreviousTop: () => null,
  recordSwitchAnchor: () => {},
  consumeSwitchAnchor: () => null,
}

const DEFAULT_CONTROLLER: ContextHighlightController = {
  state: EMPTY_HIGHLIGHT_STATE,
  branchSwitch: null,
  requestBranchSwitch: () => {},
  selectFlowRange: () => {},
  registerSelectFlowRange: () => {},
  setLinkedHover: () => {},
  clearLinkedHoverIfSource: () => {},
  setViewportRange: () => {},
  setSelection: () => {},
  setActionPreview: () => {},
  setVisibleUser: () => {},
  flipRegistry: NOOP_FLIP_REGISTRY,
}

export const ContextHighlightContext = createContext<ContextHighlightController>(DEFAULT_CONTROLLER)

export function useContextHighlight(): ContextHighlightController {
  return useContext(ContextHighlightContext)
}
