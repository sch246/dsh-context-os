import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
} from 'react'
import { applyContextOp, fetchWorkspaceGlobalTree, serializeNodes } from './api.ts'
import { writeContextClipboard } from './clipboard.ts'
import type {
  ContextNodeKind,
  GlobalTreeBridge,
  GlobalTreePlacementNode,
  GlobalTreeSessionNode,
  PendingContextJump,
  WorkspaceGlobalTreePayload,
} from './types.ts'

export interface GlobalContextTreePanelProps {
  bridge: GlobalTreeBridge
  sessionId?: string
}

const STYLE_TAG_ID = '@dsh-external/dsh-context-os/global-tree.css'

const GLOBAL_TREE_CSS = `
.dsh-gtree-root {
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  box-sizing: border-box;
  color: var(--dsw-alias-label-primary, #e6edf3);
  background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, transparent));
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  overflow: hidden;
}

.dsh-gtree-inner {
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  box-sizing: border-box;
}

.dsh-gtree-header {
  flex-shrink: 0;
  padding: 20px clamp(16px, 3.5vw, 40px) 14px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3, rgba(128, 128, 128, 0.22));
  background: var(--dsw-alias-bg-base, transparent);
}

html[data-platform='darwin'] .dsh-gtree-header {
  padding-top: calc(20px + var(--dsh-frame-top-clearance, 0px));
}

.dsh-gtree-header-inner {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dsh-gtree-titlebar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.dsh-gtree-title {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  line-height: 26px;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: var(--dsw-alias-label-primary, #e6edf3);
}

.dsh-gtree-count {
  font-size: 11px;
  font-weight: 500;
  line-height: 18px;
  font-variant-numeric: tabular-nums;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.14));
  color: var(--dsw-alias-label-secondary, #9aa4b2);
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));
}

.dsh-gtree-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dsh-gtree-search {
  flex: 1;
  min-width: 0;
  height: 32px;
  padding: 0 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.26));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08));
  color: var(--dsw-alias-label-primary, inherit);
  font-size: 13px;
  outline: none;
  box-sizing: border-box;
  transition: border-color 0.12s ease, background 0.12s ease;
}

.dsh-gtree-search:focus {
  border-color: var(--dsw-alias-brand-primary, #3b82f6);
  background: var(--dsw-alias-bg-base, transparent);
}

.dsh-gtree-search::placeholder {
  color: var(--dsw-alias-label-tertiary, #7d8590);
}

.dsh-gtree-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.26));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08));
  color: var(--dsw-alias-label-secondary, #9aa4b2);
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s ease, color 0.12s ease, border-color 0.12s ease;
}

.dsh-gtree-icon-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.18));
  border-color: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.42));
  color: var(--dsw-alias-label-primary, #e6edf3);
}

.dsh-gtree-icon-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.dsh-gtree-legend {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.08));
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.16));
  font-size: 10.5px;
  color: var(--dsw-alias-label-secondary, #9aa4b2);
}

.dsh-gtree-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.dsh-gtree-legend-line {
  display: inline-block;
  width: 18px;
  height: 0;
}

.dsh-gtree-legend-solid {
  border-top: 2px solid var(--dsw-alias-brand-primary, #3b82f6);
}

.dsh-gtree-legend-dashed {
  border-top: 2px dashed #d97706;
}

.dsh-gtree-notice-wrap {
  flex-shrink: 0;
  padding: 10px clamp(16px, 3.5vw, 40px) 0;
}

.dsh-gtree-notice {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 12px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-primary, inherit);
}

.dsh-gtree-notice-warn {
  border-color: rgba(217, 119, 6, 0.4);
  background: rgba(217, 119, 6, 0.1);
  color: #d97706;
}

.dsh-gtree-notice-error {
  border-color: rgba(239, 68, 68, 0.4);
  background: rgba(239, 68, 68, 0.1);
  color: #ef4444;
}

.dsh-gtree-notice-ok {
  border-color: rgba(22, 163, 74, 0.35);
  background: rgba(22, 163, 74, 0.1);
  color: #16a34a;
}

.dsh-gtree-scroll {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  scrollbar-gutter: stable;
  padding: 14px clamp(16px, 3.5vw, 40px) 32px;
}

.dsh-gtree-empty {
  padding: 28px 14px;
  text-align: center;
  color: var(--dsw-alias-label-tertiary, #7d8590);
  font-size: 12px;
}

.dsh-gtree-sessions {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

/* Session card / block */
.dsh-gtree-session {
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.2));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.04));
  overflow: hidden;
  transition: border-color 0.12s ease;
}

.dsh-gtree-session-active {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 55%, transparent);
}

.dsh-gtree-session-readonly {
  background: var(--dsw-alias-bg-layer-1, transparent);
}

.dsh-gtree-session-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 7px 8px;
  cursor: pointer;
  user-select: none;
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.06));
  transition: background 0.12s ease;
}

.dsh-gtree-session-head:hover {
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.14));
}

.dsh-gtree-chevron {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #9aa4b2);
  font-size: 10px;
  cursor: pointer;
  padding: 0;
}

.dsh-gtree-chevron:hover {
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.2));
  color: var(--dsw-alias-label-primary, #e6edf3);
}

.dsh-gtree-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--dsw-alias-label-tertiary, #7d8590);
}

.dsh-gtree-status-dot-active {
  background: var(--dsw-alias-brand-primary, #3b82f6);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 24%, transparent);
}

.dsh-gtree-status-dot-running {
  background: #16a34a;
  animation: dsh-gtree-pulse 1.3s ease-in-out infinite;
}

@keyframes dsh-gtree-pulse {
  0%, 100% { opacity: 1; transform: scale(1); }
  50% { opacity: 0.45; transform: scale(0.85); }
}

.dsh-gtree-session-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.dsh-gtree-session-title-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.dsh-gtree-session-title {
  font-weight: 600;
  font-size: 12px;
  color: var(--dsw-alias-label-primary, #e6edf3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dsh-gtree-session-sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, #7d8590);
}

.dsh-gtree-badge {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 0 5px;
  height: 16px;
  border-radius: 4px;
  font-size: 10px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  flex-shrink: 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.25));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.12));
  color: var(--dsw-alias-label-secondary, #9aa4b2);
}

.dsh-gtree-badge-active {
  color: var(--dsw-alias-brand-primary, #3b82f6);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 40%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 12%, transparent);
}

.dsh-gtree-badge-running {
  color: #16a34a;
  border-color: rgba(22, 163, 74, 0.35);
  background: rgba(22, 163, 74, 0.1);
}

.dsh-gtree-badge-acp {
  color: #8b5cf6;
  border-color: rgba(139, 92, 246, 0.4);
  background: rgba(139, 92, 246, 0.1);
}

.dsh-gtree-badge-readonly {
  color: var(--dsw-alias-label-secondary, #9aa4b2);
  border-color: var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.28));
  background: var(--dsw-alias-bg-layer-2, rgba(128, 128, 128, 0.1));
}

.dsh-gtree-badge-cursor {
  color: var(--dsw-alias-brand-primary, #3b82f6);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 45%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 14%, transparent);
  font-weight: 600;
}

.dsh-gtree-session-body {
  padding: 6px 8px 8px;
  border-top: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.14));
}

.dsh-gtree-placeholder {
  padding: 5px 8px;
  font-size: 11px;
  color: var(--dsw-alias-label-tertiary, #7d8590);
}

/* Placement tree (solid lineage spine inside a session) */
.dsh-gtree-spine {
  position: relative;
  display: flex;
  flex-direction: column;
  padding-left: 12px;
}

.dsh-gtree-spine::before {
  content: '';
  position: absolute;
  left: 4px;
  top: 8px;
  bottom: 8px;
  width: 0;
  border-left: 1.5px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.36));
}

.dsh-gtree-spine-active::before {
  border-left-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 65%, transparent);
}

.dsh-gtree-branch-group {
  position: relative;
  margin-top: 4px;
  padding-left: 12px;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.dsh-gtree-branch-item {
  position: relative;
  padding-left: 10px;
  border-left: 1.5px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.34));
}

.dsh-gtree-branch-item::before {
  content: '';
  position: absolute;
  left: -12px;
  top: 11px;
  width: 12px;
  border-top: 1.5px solid var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.34));
}

.dsh-gtree-branch-item-active {
  border-left-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 72%, transparent);
}

.dsh-gtree-branch-item-active::before {
  border-top-color: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 72%, transparent);
}

.dsh-gtree-branch-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 2px;
  font-size: 10px;
  color: var(--dsw-alias-label-tertiary, #7d8590);
}

.dsh-gtree-branch-tag-active {
  color: var(--dsw-alias-brand-primary, #3b82f6);
  font-weight: 500;
}

/* Single placement row */
.dsh-gtree-node-wrap {
  position: relative;
  display: flex;
  flex-direction: column;
}

.dsh-gtree-node {
  position: relative;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 6px;
  cursor: pointer;
  min-width: 0;
  transition: background 0.1s ease, opacity 0.1s ease;
}

.dsh-gtree-node:hover {
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.14));
}

.dsh-gtree-node-inactive {
  opacity: 0.64;
}

.dsh-gtree-node-inactive:hover {
  opacity: 1;
}

.dsh-gtree-node-omitted .dsh-gtree-node-title {
  text-decoration: line-through;
  opacity: 0.7;
}

.dsh-gtree-node-dot {
  position: relative;
  width: 8px;
  height: 8px;
  border-radius: 999px;
  flex-shrink: 0;
  box-sizing: border-box;
}

.dsh-gtree-node-dot-active {
  background: var(--dsw-alias-brand-primary, #3b82f6);
}

.dsh-gtree-node-dot-cursor {
  background: var(--dsw-alias-brand-primary, #3b82f6);
  box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 28%, transparent);
}

.dsh-gtree-node-dot-inactive {
  background: transparent;
  border: 1.5px solid var(--dsw-alias-label-tertiary, #7d8590);
}

.dsh-gtree-kind {
  display: inline-flex;
  align-items: center;
  padding: 1px 4px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 600;
  letter-spacing: 0.01em;
  flex-shrink: 0;
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.16));
  color: var(--dsw-alias-label-secondary, #9aa4b2);
}

.dsh-gtree-kind-user { color: #3b82f6; background: rgba(59, 130, 246, 0.12); }
.dsh-gtree-kind-assistant { color: #16a34a; background: rgba(22, 163, 74, 0.12); }
.dsh-gtree-kind-reasoning { color: #a855f7; background: rgba(168, 85, 247, 0.12); }
.dsh-gtree-kind-tool-pair,
.dsh-gtree-kind-tool-exchange { color: #d97706; background: rgba(217, 119, 6, 0.12); }
.dsh-gtree-kind-context { color: #6366f1; background: rgba(99, 102, 241, 0.12); }
.dsh-gtree-kind-summary { color: #8b5cf6; background: rgba(139, 92, 246, 0.12); }
.dsh-gtree-kind-container { color: #06b6d4; background: rgba(6, 182, 212, 0.12); }
.dsh-gtree-kind-file-ref { color: #ec4899; background: rgba(236, 72, 153, 0.12); }

.dsh-gtree-node-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 5px;
}

.dsh-gtree-node-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 11.5px;
  color: var(--dsw-alias-label-primary, #e6edf3);
}

.dsh-gtree-node-tok {
  font-size: 10px;
  font-variant-numeric: tabular-nums;
  color: var(--dsw-alias-label-tertiary, #7d8590);
  flex-shrink: 0;
}

.dsh-gtree-node-pin {
  font-size: 10px;
  flex-shrink: 0;
}

.dsh-gtree-node-actions {
  display: none;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
  margin-left: auto;
}

.dsh-gtree-node:hover .dsh-gtree-node-actions,
.dsh-gtree-node:focus-within .dsh-gtree-node-actions {
  display: inline-flex;
}

.dsh-gtree-act-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 20px;
  min-width: 20px;
  padding: 0 4px;
  border-radius: 4px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(128, 128, 128, 0.28));
  background: var(--dsw-alias-bg-layer-1, rgba(24, 24, 27, 0.85));
  color: var(--dsw-alias-label-secondary, #9aa4b2);
  font-size: 10px;
  cursor: pointer;
  line-height: 1;
  transition: background 0.1s ease, color 0.1s ease, border-color 0.1s ease;
}

.dsh-gtree-act-btn:hover:not(:disabled) {
  background: var(--dsw-alias-bg-layer-3, rgba(128, 128, 128, 0.22));
  color: var(--dsw-alias-label-primary, #e6edf3);
  border-color: var(--dsw-alias-border-l1, rgba(128, 128, 128, 0.45));
}

.dsh-gtree-act-btn-pinned {
  color: #d97706;
  border-color: rgba(217, 119, 6, 0.4);
  background: rgba(217, 119, 6, 0.12);
}

.dsh-gtree-act-btn-danger:hover:not(:disabled) {
  color: #ef4444;
  border-color: rgba(239, 68, 68, 0.45);
  background: rgba(239, 68, 68, 0.12);
}

/* Cross-session attachment wrappers: STRICT visual separation solid vs dashed */
.dsh-gtree-attached {
  margin: 6px 0 4px 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.dsh-gtree-edge-spawn {
  position: relative;
  padding-left: 14px;
  border-left: 2px dashed #d97706;
}

.dsh-gtree-edge-spawn-acp {
  border-left-color: #8b5cf6;
}

.dsh-gtree-edge-spawn::before {
  content: '';
  position: absolute;
  left: -2px;
  top: 10px;
  width: 14px;
  border-top: 2px dashed #d97706;
}

.dsh-gtree-edge-spawn-acp::before {
  border-top-color: #8b5cf6;
}

.dsh-gtree-edge-lineage {
  position: relative;
  padding-left: 14px;
  border-left: 2px solid var(--dsw-alias-brand-primary, #3b82f6);
}

.dsh-gtree-edge-lineage::before {
  content: '';
  position: absolute;
  left: -2px;
  top: 10px;
  width: 14px;
  border-top: 2px solid var(--dsw-alias-brand-primary, #3b82f6);
}

.dsh-gtree-edge-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 500;
  line-height: 1.4;
}

.dsh-gtree-edge-label-spawn {
  color: #d97706;
  border: 1px dashed rgba(217, 119, 6, 0.55);
  background: rgba(217, 119, 6, 0.08);
}

.dsh-gtree-edge-label-acp {
  color: #8b5cf6;
  border: 1px dashed rgba(139, 92, 246, 0.55);
  background: rgba(139, 92, 246, 0.08);
}

.dsh-gtree-edge-label-lineage {
  color: var(--dsw-alias-brand-primary, #3b82f6);
  border: 1px solid color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 50%, transparent);
  background: color-mix(in srgb, var(--dsw-alias-brand-primary, #3b82f6) 10%, transparent);
}
`

function ensureGlobalTreeStyles(): void {
  if (typeof document === 'undefined') return
  const existing = document.getElementById(STYLE_TAG_ID)
  if (existing) {
    if (existing.textContent !== GLOBAL_TREE_CSS) {
      existing.textContent = GLOBAL_TREE_CSS
    }
    return
  }
  const style = document.createElement('style')
  style.id = STYLE_TAG_ID
  style.textContent = GLOBAL_TREE_CSS
  document.head.appendChild(style)
}

const KIND_LABELS: Record<ContextNodeKind, string> = {
  system: 'Sys',
  'runtime-context': 'Run',
  context: '上下文',
  user: '用户',
  assistant: '助手',
  reasoning: '思考',
  'tool-pair': '工具调用',
  'tool-exchange': '工具',
  summary: '摘要',
  container: '组',
  'file-ref': '文件',
  note: '备注',
}

function formatTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

function formatConnectionBadge(session: GlobalTreeSessionNode): {
  text: string
  variant: 'lineage' | 'spawn' | 'acp'
} {
  const conn = session.connection
  if (conn.kind === 'lineage') {
    return {
      text: `↳ ${conn.label ?? '血缘继承 Fork'}`,
      variant: 'lineage',
    }
  }
  if (conn.kind === 'spawn') {
    const isAcp = session.capabilities.driver === 'acp'
    if (isAcp) {
      const toolPrefix = conn.toolName ? `${conn.toolName} · ` : ''
      return {
        text: `⇢ ${toolPrefix}ACP · 只读`,
        variant: 'acp',
      }
    }
    const tool = conn.toolName || 'invoke_subagent'
    return {
      text: `⇢ ${tool} · 无源子代理`,
      variant: 'spawn',
    }
  }
  return { text: '', variant: 'lineage' }
}

function placementMatchesQuery(p: GlobalTreePlacementNode, q: string): boolean {
  if (p.title.toLowerCase().includes(q)) return true
  if (p.kind.toLowerCase().includes(q)) return true
  if (p.label && p.label.toLowerCase().includes(q)) return true
  if (p.toolNames?.some((n) => n.toLowerCase().includes(q))) return true
  return false
}

function sessionHeaderMatchesQuery(s: GlobalTreeSessionNode, q: string): boolean {
  if (s.title.toLowerCase().includes(q)) return true
  if (s.sessionId.toLowerCase().includes(q)) return true
  if (s.agentPreset && s.agentPreset.toLowerCase().includes(q)) return true
  if (s.connection.kind === 'spawn') {
    if (s.connection.toolName?.toLowerCase().includes(q)) return true
    if (s.connection.label?.toLowerCase().includes(q)) return true
  } else if (s.connection.kind === 'lineage') {
    if (s.connection.label?.toLowerCase().includes(q)) return true
  }
  return false
}

interface TreeHierarchyIndex {
  roots: GlobalTreeSessionNode[]
  byParentPlacement: Map<string, GlobalTreeSessionNode[]>
  byParentTail: Map<string, GlobalTreeSessionNode[]>
}

function buildSessionHierarchy(sessions: GlobalTreeSessionNode[]): TreeHierarchyIndex {
  const sessionMap = new Map<string, GlobalTreeSessionNode>()
  const placementIdSets = new Map<string, Set<string>>()

  for (const s of sessions) {
    sessionMap.set(s.sessionId, s)
    if (s.tree) {
      placementIdSets.set(s.sessionId, new Set(s.tree.placements.map((p) => p.placementId)))
    }
  }

  const roots: GlobalTreeSessionNode[] = []
  const byParentPlacement = new Map<string, GlobalTreeSessionNode[]>()
  const byParentTail = new Map<string, GlobalTreeSessionNode[]>()

  for (const s of sessions) {
    const conn = s.connection
    if (conn.kind === 'root') {
      roots.push(s)
      continue
    }
    const parentId = conn.parentSessionId
    if (!parentId || parentId === s.sessionId || !sessionMap.has(parentId)) {
      roots.push(s)
      continue
    }
    const parentPlacements = placementIdSets.get(parentId)
    if (conn.parentPlacementId && parentPlacements?.has(conn.parentPlacementId)) {
      const key = `${parentId}::${conn.parentPlacementId}`
      const list = byParentPlacement.get(key) ?? []
      list.push(s)
      byParentPlacement.set(key, list)
    } else {
      const list = byParentTail.get(parentId) ?? []
      list.push(s)
      byParentTail.set(parentId, list)
    }
  }

  return { roots, byParentPlacement, byParentTail }
}

interface NoticeState {
  tone: 'info' | 'ok' | 'warn' | 'error'
  text: string
}

export function GlobalContextTreeTitle(): ReactElement {
  return <span>上下文树</span>
}

export function GlobalContextTreePanel({
  bridge,
  sessionId: fallbackSessionId,
}: GlobalContextTreePanelProps): ReactElement {
  useEffect(() => {
    ensureGlobalTreeStyles()
  }, [])

  const [payload, setPayload] = useState<WorkspaceGlobalTreePayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [collapsedSessions, setCollapsedSessions] = useState<Set<string>>(() => new Set())
  const [notice, setNotice] = useState<NoticeState | null>(null)

  const reqSeqRef = useRef(0)
  const mountedRef = useRef(true)
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const showNotice = useCallback((tone: NoticeState['tone'], text: string) => {
    if (!mountedRef.current) return
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    setNotice({ tone, text })
    noticeTimerRef.current = setTimeout(() => {
      if (!mountedRef.current) return
      setNotice(null)
      noticeTimerRef.current = null
    }, 2800)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      reqSeqRef.current += 1
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current)
    }
  }, [])

  const refresh = useCallback(async () => {
    const seq = ++reqSeqRef.current
    setLoading(true)
    try {
      const activeSessionId = bridge.getActiveSessionId() ?? fallbackSessionId ?? null
      const hints = bridge.listWorkspaceSessions()
      const data = await fetchWorkspaceGlobalTree({
        activeSessionId,
        sessions: hints,
      })
      if (seq !== reqSeqRef.current) return
      setPayload(data)
    } catch (err) {
      if (seq !== reqSeqRef.current) return
      showNotice('error', `刷新全局树失败：${err instanceof Error ? err.message : String(err)}`)
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false)
      }
    }
  }, [bridge, fallbackSessionId, showNotice])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null
    const scheduleRefresh = () => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        void refresh()
      }, 120)
    }
    const unsubBridge = bridge.subscribe(scheduleRefresh)
    const onChanged = () => {
      void refresh()
    }
    window.addEventListener('dsh-context-os:changed', onChanged)
    return () => {
      if (timer) clearTimeout(timer)
      unsubBridge()
      window.removeEventListener('dsh-context-os:changed', onChanged)
    }
  }, [bridge, refresh])

  const emitChanged = useCallback((targetSessionId: string) => {
    window.dispatchEvent(
      new CustomEvent('dsh-context-os:changed', { detail: { sessionId: targetSessionId } }),
    )
  }, [])

  const handleToggleCollapse = useCallback((sid: string, e: MouseEvent) => {
    e.stopPropagation()
    setCollapsedSessions((prev) => {
      const next = new Set(prev)
      if (next.has(sid)) next.delete(sid)
      else next.add(sid)
      return next
    })
  }, [])

  const publishPendingJump = useCallback(
    (targetSessionId: string, placementId: string, targetRevision?: number) => {
      if (typeof window === 'undefined') return
      const payload: PendingContextJump = {
        sessionId: targetSessionId,
        placementId,
        ...(targetRevision !== undefined ? { targetRevision } : {}),
        ts: Date.now(),
      }
      ;(
        window as Window & { __DSH_CONTEXT_OS_PENDING_JUMP__?: PendingContextJump }
      ).__DSH_CONTEXT_OS_PENDING_JUMP__ = payload
    },
    [],
  )

  const handleNodeClick = useCallback(
    async (session: GlobalTreeSessionNode, node: GlobalTreePlacementNode) => {
      if (!session.capabilities.editable) {
        bridge.openSession(session.sessionId)
        return
      }
      if (!node.isOnActivePath) {
        const key = `${session.sessionId}:${node.placementId}:switch`
        setBusyKey(key)
        try {
          const res = await applyContextOp(session.sessionId, {
            type: 'cursor.set',
            cursor: { kind: 'placement', placementId: node.tipPlacementId },
          })
          const targetRevision = res.state.revision
          emitChanged(session.sessionId)
          void refresh()
          publishPendingJump(session.sessionId, node.placementId, targetRevision)
          bridge.openSession(session.sessionId, node.placementId, targetRevision)
        } catch (err) {
          showNotice('error', `切换分支失败：${err instanceof Error ? err.message : String(err)}`)
        } finally {
          setBusyKey(null)
        }
        return
      }
      const targetRevision = session.tree?.revision
      publishPendingJump(session.sessionId, node.placementId, targetRevision)
      bridge.openSession(session.sessionId, node.placementId, targetRevision)
    },
    [bridge, emitChanged, publishPendingJump, refresh, showNotice],
  )

  const handleSwitchBranch = useCallback(
    async (session: GlobalTreeSessionNode, node: GlobalTreePlacementNode, e: MouseEvent) => {
      e.stopPropagation()
      if (!session.capabilities.editable) return
      const key = `${session.sessionId}:${node.placementId}:switch`
      setBusyKey(key)
      try {
        await applyContextOp(session.sessionId, {
          type: 'cursor.set',
          cursor: { kind: 'placement', placementId: node.tipPlacementId },
        })
        emitChanged(session.sessionId)
        await refresh()
        showNotice('ok', `已切换到分支「${node.label || node.title}」`)
      } catch (err) {
        showNotice('error', `切换分支失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBusyKey(null)
      }
    },
    [emitChanged, refresh, showNotice],
  )

  const handleTogglePin = useCallback(
    async (session: GlobalTreeSessionNode, node: GlobalTreePlacementNode, e: MouseEvent) => {
      e.stopPropagation()
      if (!session.capabilities.editable) return
      const key = `${session.sessionId}:${node.placementId}:pin`
      setBusyKey(key)
      try {
        await applyContextOp(session.sessionId, {
          type: 'node.setPinned',
          nodeId: node.nodeId,
          pinned: !node.pinned,
        })
        emitChanged(session.sessionId)
        await refresh()
        showNotice('ok', node.pinned ? '已取消钉住' : '已钉住')
      } catch (err) {
        showNotice('error', `更新钉住失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBusyKey(null)
      }
    },
    [emitChanged, refresh, showNotice],
  )

  const handleCopyNode = useCallback(
    async (session: GlobalTreeSessionNode, node: GlobalTreePlacementNode, e: MouseEvent) => {
      e.stopPropagation()
      const key = `${session.sessionId}:${node.placementId}:copy`
      setBusyKey(key)
      try {
        const blocks = await serializeNodes(session.sessionId, [node.nodeId])
        await writeContextClipboard(blocks)
        showNotice('ok', `已复制「${node.title.slice(0, 22)}」到 ContextOS 剪贴板`)
      } catch (err) {
        showNotice('error', `复制节点失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBusyKey(null)
      }
    },
    [showNotice],
  )

  const handleDeleteNode = useCallback(
    async (session: GlobalTreeSessionNode, node: GlobalTreePlacementNode, e: MouseEvent) => {
      e.stopPropagation()
      if (!session.capabilities.editable) return
      if (payload?.deleteSkipsPinned && node.pinned) {
        showNotice('warn', '该节点已钉住，请先取消钉住再删除')
        return
      }
      const key = `${session.sessionId}:${node.placementId}:delete`
      setBusyKey(key)
      try {
        await applyContextOp(session.sessionId, {
          type: 'placement.removeRange',
          placementIds: [node.placementId],
          respectPinned: payload?.deleteSkipsPinned === true,
        })
        emitChanged(session.sessionId)
        await refresh()
        showNotice('ok', `已删除节点「${node.title.slice(0, 22)}」`)
      } catch (err) {
        showNotice('error', `删除节点失败：${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBusyKey(null)
      }
    },
    [emitChanged, refresh, showNotice, payload?.deleteSkipsPinned],
  )

  const normalizedQuery = query.trim().toLowerCase()

  const hierarchy = useMemo(() => {
    return buildSessionHierarchy(payload?.sessions ?? [])
  }, [payload])

  const visibility = useMemo(() => {
    const visibleSessions = new Set<string>()
    const matchingPlacements = new Map<string, Set<string>>()

    if (!normalizedQuery || !payload) {
      return { visibleSessions, matchingPlacements }
    }

    const checkSession = (session: GlobalTreeSessionNode, trail: Set<string>): boolean => {
      if (trail.has(session.sessionId)) return false
      const nextTrail = new Set(trail)
      nextTrail.add(session.sessionId)

      let matched = sessionHeaderMatchesQuery(session, normalizedQuery)

      const placementHits = new Set<string>()
      const placements = session.tree?.placements ?? []
      const byId = new Map<string, GlobalTreePlacementNode>()
      for (const p of placements) byId.set(p.placementId, p)

      const markPlacementWithAncestors = (pid: string) => {
        let cur: string | null = pid
        const guard = new Set<string>()
        while (cur && !guard.has(cur)) {
          guard.add(cur)
          placementHits.add(cur)
          cur = byId.get(cur)?.parentId ?? null
        }
      }

      for (const p of placements) {
        if (placementMatchesQuery(p, normalizedQuery)) {
          matched = true
          markPlacementWithAncestors(p.placementId)
        }
        const attached = hierarchy.byParentPlacement.get(`${session.sessionId}::${p.placementId}`) ?? []
        for (const childSession of attached) {
          if (checkSession(childSession, nextTrail)) {
            matched = true
            markPlacementWithAncestors(p.placementId)
          }
        }
      }

      const tailAttached = hierarchy.byParentTail.get(session.sessionId) ?? []
      for (const childSession of tailAttached) {
        if (checkSession(childSession, nextTrail)) {
          matched = true
        }
      }

      if (matched) {
        visibleSessions.add(session.sessionId)
        if (placementHits.size > 0) {
          matchingPlacements.set(session.sessionId, placementHits)
        }
      }
      return matched
    }

    for (const root of hierarchy.roots) {
      checkSession(root, new Set())
    }

    return { visibleSessions, matchingPlacements }
  }, [hierarchy, normalizedQuery, payload])

  const renderAttachedSessions = (
    children: GlobalTreeSessionNode[],
    visited: Set<string>,
  ): ReactElement | null => {
    const filtered = normalizedQuery
      ? children.filter((c) => visibility.visibleSessions.has(c.sessionId))
      : children
    if (filtered.length === 0) return null

    return (
      <div className="dsh-gtree-attached">
        {filtered.map((child) => {
          const badge = formatConnectionBadge(child)
          const edgeClass =
            badge.variant === 'lineage'
              ? 'dsh-gtree-edge-lineage'
              : badge.variant === 'acp'
                ? 'dsh-gtree-edge-spawn dsh-gtree-edge-spawn-acp'
                : 'dsh-gtree-edge-spawn'
          const labelClass =
            badge.variant === 'lineage'
              ? 'dsh-gtree-edge-label dsh-gtree-edge-label-lineage'
              : badge.variant === 'acp'
                ? 'dsh-gtree-edge-label dsh-gtree-edge-label-acp'
                : 'dsh-gtree-edge-label dsh-gtree-edge-label-spawn'

          return (
            <div key={child.sessionId} className={edgeClass}>
              <div className={labelClass}>{badge.text}</div>
              {renderSessionCard(child, visited)}
            </div>
          )
        })}
      </div>
    )
  }

  const renderPlacementNodeRow = (
    session: GlobalTreeSessionNode,
    node: GlobalTreePlacementNode,
    visited: Set<string>,
  ): ReactElement => {
    const editable = session.capabilities.editable
    const attachedChildren =
      hierarchy.byParentPlacement.get(`${session.sessionId}::${node.placementId}`) ?? []
    const isBusy = busyKey !== null && busyKey.startsWith(`${session.sessionId}:${node.placementId}:`)

    const dotClass = node.isCursor
      ? 'dsh-gtree-node-dot dsh-gtree-node-dot-cursor'
      : node.isOnActivePath
        ? 'dsh-gtree-node-dot dsh-gtree-node-dot-active'
        : 'dsh-gtree-node-dot dsh-gtree-node-dot-inactive'

    const rowClass = [
      'dsh-gtree-node',
      node.isOnActivePath ? '' : 'dsh-gtree-node-inactive',
      node.omitted ? 'dsh-gtree-node-omitted' : '',
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div key={node.placementId} className="dsh-gtree-node-wrap">
        <div
          className={rowClass}
          onClick={() => {
            void handleNodeClick(session, node)
          }}
          title={`${node.title} (${formatTokens(node.estimatedTokens)} tok)`}
        >
          <span className={dotClass} />
          <span className={`dsh-gtree-kind dsh-gtree-kind-${node.kind}`}>
            {KIND_LABELS[node.kind] ?? node.kind}
          </span>
          <div className="dsh-gtree-node-main">
            <span className="dsh-gtree-node-title">
              {node.title || '(无标题)'}
              {node.kind === 'container' && typeof node.childNodeCount === 'number'
                ? ` (${node.childNodeCount})`
                : ''}
            </span>
            {node.label && <span className="dsh-gtree-badge">{node.label}</span>}
            {node.toolNames && node.toolNames.length > 0 && (
              <span className="dsh-gtree-badge" title={node.toolNames.join(', ')}>
                {node.toolNames[0]}
                {node.toolNames.length > 1 ? ` +${node.toolNames.length - 1}` : ''}
              </span>
            )}
            {node.isCursor && (
              <span className="dsh-gtree-badge dsh-gtree-badge-cursor">● 当前游标</span>
            )}
            {node.omitted && <span className="dsh-gtree-badge">已忽略</span>}
          </div>

          {node.pinned && (
            <span className="dsh-gtree-node-pin" title="已钉住">
              📌
            </span>
          )}
          <span className="dsh-gtree-node-tok">{formatTokens(node.estimatedTokens)}</span>

          <div className="dsh-gtree-node-actions">
            {editable && !node.isOnActivePath && (
              <button
                type="button"
                className="dsh-gtree-act-btn"
                disabled={isBusy}
                title="切换到此分支"
                onClick={(e) => {
                  void handleSwitchBranch(session, node, e)
                }}
              >
                切换
              </button>
            )}
            {editable && (
              <button
                type="button"
                className={`dsh-gtree-act-btn ${node.pinned ? 'dsh-gtree-act-btn-pinned' : ''}`}
                disabled={isBusy}
                title={node.pinned ? '取消钉住' : '钉住'}
                onClick={(e) => {
                  void handleTogglePin(session, node, e)
                }}
              >
                📌
              </button>
            )}
            <button
              type="button"
              className="dsh-gtree-act-btn"
              disabled={isBusy}
              title="复制节点"
              onClick={(e) => {
                void handleCopyNode(session, node, e)
              }}
            >
              ⧉
            </button>
            {editable && (
              <button
                type="button"
                className="dsh-gtree-act-btn dsh-gtree-act-btn-danger"
                disabled={isBusy}
                title={payload?.deleteSkipsPinned && node.pinned ? '已钉住，需先解除钉住' : '删除此节点'}
                onClick={(e) => {
                  void handleDeleteNode(session, node, e)
                }}
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {renderAttachedSessions(attachedChildren, visited)}
      </div>
    )
  }

  const renderPlacementSpine = (
    session: GlobalTreeSessionNode,
    startPlacementId: string,
    byId: Map<string, GlobalTreePlacementNode>,
    allowedSet: Set<string> | null,
    visitedSessions: Set<string>,
    visitedPlacements: Set<string>,
  ): ReactElement | null => {
    const chain: GlobalTreePlacementNode[] = []
    let curId: string | undefined = startPlacementId
    let branchChildren: GlobalTreePlacementNode[] = []

    while (curId && !visitedPlacements.has(curId)) {
      const node = byId.get(curId)
      if (!node) break
      if (allowedSet && !allowedSet.has(curId)) break
      visitedPlacements.add(curId)
      chain.push(node)

      const nextKids = node.childIds
        .map((cid) => byId.get(cid))
        .filter(
          (c): c is GlobalTreePlacementNode =>
            c !== undefined && (!allowedSet || allowedSet.has(c.placementId)),
        )

      if (nextKids.length === 1) {
        curId = nextKids[0]!.placementId
      } else {
        branchChildren = nextKids
        curId = undefined
      }
    }

    if (chain.length === 0) return null
    const spineActive = chain.some((n) => n.isOnActivePath)

    // Sort branches so active branch appears first, preserving relative chronological order among inactive ones
    const sortedBranches = [...branchChildren].sort((a, b) => {
      if (a.isOnActivePath !== b.isOnActivePath) return a.isOnActivePath ? -1 : 1
      return a.createdAt - b.createdAt
    })

    return (
      <div className={`dsh-gtree-spine ${spineActive ? 'dsh-gtree-spine-active' : ''}`}>
        {chain.map((node) => renderPlacementNodeRow(session, node, visitedSessions))}

        {sortedBranches.length > 0 && (
          <div className="dsh-gtree-branch-group">
            {sortedBranches.map((branchHead, idx) => (
              <div
                key={branchHead.placementId}
                className={`dsh-gtree-branch-item ${
                  branchHead.isOnActivePath ? 'dsh-gtree-branch-item-active' : ''
                }`}
              >
                <div
                  className={`dsh-gtree-branch-tag ${
                    branchHead.isOnActivePath ? 'dsh-gtree-branch-tag-active' : ''
                  }`}
                >
                  <span>
                    {branchHead.isOnActivePath
                      ? '活跃分支'
                      : branchHead.label || `历史分支 #${idx + 1}`}
                  </span>
                  <span>· {formatTokens(branchHead.estimatedTokens)} tok</span>
                </div>
                {renderPlacementSpine(
                  session,
                  branchHead.placementId,
                  byId,
                  allowedSet,
                  visitedSessions,
                  visitedPlacements,
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    )
  }

  const renderSessionCard = (
    session: GlobalTreeSessionNode,
    visited: Set<string>,
  ): ReactElement | null => {
    if (visited.has(session.sessionId)) return null
    const nextVisited = new Set(visited)
    nextVisited.add(session.sessionId)

    const isCollapsed = !normalizedQuery && collapsedSessions.has(session.sessionId)
    const editable = session.capabilities.editable
    const isAcp = session.capabilities.driver === 'acp'
    const tailChildren = hierarchy.byParentTail.get(session.sessionId) ?? []

    const placementById = new Map<string, GlobalTreePlacementNode>()
    if (session.tree) {
      for (const p of session.tree.placements) {
        placementById.set(p.placementId, p)
      }
    }

    const headerMatched = normalizedQuery ? sessionHeaderMatchesQuery(session, normalizedQuery) : true
    const allowedPlacements =
      normalizedQuery && !headerMatched
        ? (visibility.matchingPlacements.get(session.sessionId) ?? null)
        : null

    const visibleRootIds = (session.tree?.rootPlacementIds ?? []).filter(
      (rid) => !allowedPlacements || allowedPlacements.has(rid),
    )

    const dotClass = session.running
      ? 'dsh-gtree-status-dot dsh-gtree-status-dot-running'
      : session.isActive
        ? 'dsh-gtree-status-dot dsh-gtree-status-dot-active'
        : 'dsh-gtree-status-dot'

    const cardClass = [
      'dsh-gtree-session',
      session.isActive ? 'dsh-gtree-session-active' : '',
      !editable ? 'dsh-gtree-session-readonly' : '',
    ]
      .filter(Boolean)
      .join(' ')

    const visitedPlacements = new Set<string>()

    return (
      <div key={session.sessionId} className={cardClass}>
        <div
          className="dsh-gtree-session-head"
          onClick={() => {
            bridge.openSession(session.sessionId)
          }}
          title={`${session.title} (${session.sessionId})`}
        >
          <button
            type="button"
            className="dsh-gtree-chevron"
            aria-label={isCollapsed ? '展开会话' : '折叠会话'}
            onClick={(e) => handleToggleCollapse(session.sessionId, e)}
          >
            {isCollapsed ? '▸' : '▾'}
          </button>

          <span className={dotClass} />

          <div className="dsh-gtree-session-meta">
            <div className="dsh-gtree-session-title-row">
              <span className="dsh-gtree-session-title">{session.title || session.sessionId}</span>
              {session.isActive && (
                <span className="dsh-gtree-badge dsh-gtree-badge-active">当前</span>
              )}
              {session.running && (
                <span className="dsh-gtree-badge dsh-gtree-badge-running">运行中</span>
              )}
              {!editable && isAcp && (
                <span className="dsh-gtree-badge dsh-gtree-badge-acp">ACP · 只读</span>
              )}
              {!editable && !isAcp && (
                <span className="dsh-gtree-badge dsh-gtree-badge-readonly">历史 · 只读</span>
              )}
            </div>

            <div className="dsh-gtree-session-sub">
              {session.tree ? (
                <>
                  <span>{session.tree.nodeCount} 节点</span>
                  <span>·</span>
                  <span>{formatTokens(session.tree.totalTokens)} tok</span>
                  {session.tree.branchCount > 1 && (
                    <>
                      <span>·</span>
                      <span>{session.tree.branchCount} 分支</span>
                    </>
                  )}
                </>
              ) : (
                <span>
                  {isAcp ? '外部 ACP 代理' : session.blank ? '空白会话' : '未建树'}
                </span>
              )}
              {session.agentPreset && (
                <>
                  <span>·</span>
                  <span>{session.agentPreset}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {!isCollapsed && (
          <div className="dsh-gtree-session-body">
            {session.tree && visibleRootIds.length > 0 ? (
              visibleRootIds.length === 1 ? (
                renderPlacementSpine(
                  session,
                  visibleRootIds[0]!,
                  placementById,
                  allowedPlacements,
                  nextVisited,
                  visitedPlacements,
                )
              ) : (
                <div className="dsh-gtree-branch-group">
                  {visibleRootIds.map((rid, idx) => {
                    const rootNode = placementById.get(rid)
                    if (!rootNode) return null
                    return (
                      <div
                        key={rid}
                        className={`dsh-gtree-branch-item ${
                          rootNode.isOnActivePath ? 'dsh-gtree-branch-item-active' : ''
                        }`}
                      >
                        <div
                          className={`dsh-gtree-branch-tag ${
                            rootNode.isOnActivePath ? 'dsh-gtree-branch-tag-active' : ''
                          }`}
                        >
                          <span>
                            {rootNode.isOnActivePath
                              ? '活跃根分支'
                              : rootNode.label || `根分支 #${idx + 1}`}
                          </span>
                        </div>
                        {renderPlacementSpine(
                          session,
                          rid,
                          placementById,
                          allowedPlacements,
                          nextVisited,
                          visitedPlacements,
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            ) : (
              <div className="dsh-gtree-placeholder">
                {isAcp
                  ? '外部 ACP 只读会话'
                  : !editable
                    ? '历史只读会话'
                    : session.blank
                      ? '空白会话，发送首条消息后自动建立上下文树'
                      : '当前暂无上下文节点'}
              </div>
            )}

            {renderAttachedSessions(tailChildren, nextVisited)}
          </div>
        )}
      </div>
    )
  }

  const visibleRoots = normalizedQuery
    ? hierarchy.roots.filter((r) => visibility.visibleSessions.has(r.sessionId))
    : hierarchy.roots

  const totalSessions = payload?.sessions.length ?? 0

  return (
    <div className="dsh-gtree-root">
      <div className="dsh-gtree-header">
        <div className="dsh-gtree-inner dsh-gtree-header-inner">
          <div className="dsh-gtree-titlebar">
            <div className="dsh-gtree-title">
              <span>工作区全局树</span>
              <span className="dsh-gtree-count">{totalSessions} 会话</span>
            </div>
            <button
              type="button"
              className="dsh-gtree-icon-btn"
              disabled={loading}
              onClick={() => {
                void refresh()
              }}
              title="刷新工作区全局上下文树"
            >
              {loading ? '刷新中…' : '↻ 刷新'}
            </button>
          </div>

          <div className="dsh-gtree-toolbar">
            <input
              type="search"
              className="dsh-gtree-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索会话、分支、节点或工具名…"
              aria-label="搜索全局上下文树"
            />
            {query && (
              <button
                type="button"
                className="dsh-gtree-icon-btn"
                onClick={() => setQuery('')}
                title="清除搜索"
              >
                清除
              </button>
            )}
          </div>

          <div className="dsh-gtree-legend" aria-label="边线图例">
            <span className="dsh-gtree-legend-item">
              <span className="dsh-gtree-legend-line dsh-gtree-legend-solid" />
              <span>血缘边（共享上下文 / Fork）</span>
            </span>
            <span className="dsh-gtree-legend-item">
              <span className="dsh-gtree-legend-line dsh-gtree-legend-dashed" />
              <span>调用边（无源子代理 / ACP）</span>
            </span>
          </div>
        </div>
      </div>

      {notice && (
        <div className="dsh-gtree-notice-wrap">
          <div className={`dsh-gtree-inner dsh-gtree-notice dsh-gtree-notice-${notice.tone}`}>
            <span>{notice.text}</span>
            <button
              type="button"
              className="dsh-gtree-chevron"
              onClick={() => setNotice(null)}
              aria-label="关闭提示"
            >
              ✕
            </button>
          </div>
        </div>
      )}

      <div className="dsh-gtree-scroll">
        <div className="dsh-gtree-inner">
          {loading && !payload ? (
            <div className="dsh-gtree-empty">正在加载工作区全局上下文树…</div>
          ) : visibleRoots.length === 0 ? (
            <div className="dsh-gtree-empty">
              {normalizedQuery ? '未找到匹配的会话或上下文节点' : '当前工作区暂无会话'}
            </div>
          ) : (
            <div className="dsh-gtree-sessions">
              {visibleRoots.map((root) => renderSessionCard(root, new Set()))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
