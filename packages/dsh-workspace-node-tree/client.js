window.__ModuleLoader__.load({
	id: "@local/dsh-workspace-node-tree",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		// src/client/styles.js
		const CSS = `
.nt-root {
  --nt-font: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
  --nt-mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
  --nt-bg: #f8f5ee;
  --nt-grid: rgba(138, 121, 92, 0.14);
  --nt-bar-bg: rgba(253, 250, 244, 0.96);
  --nt-bar-border: #e3d9c7;
  --nt-card-bg: #fffdf9;
  --nt-card-border: #dcd1bc;
  --nt-card-shadow: 0 1.5px 4px rgba(48, 36, 18, 0.055);
  --nt-text: #221d16;
  --nt-text-sub: #64594a;
  --nt-text-muted: #938673;
  --nt-btn-bg: rgba(255, 253, 249, 0.94);
  --nt-btn-hover: #f1e9da;
  --nt-btn-border: #d7cab2;
  --nt-input-bg: #ffffff;
  --nt-pill-bg: rgba(145, 118, 72, 0.10);
  --nt-pill-text: #6a522a;
  --nt-comp-bg: #7c5eb5;
  --nt-comp-light: #b9a2e0;
  --nt-comp-border: #7c5eb5;
  --nt-comp-text: #4c3575;
  --nt-comp-mark: rgba(255, 255, 255, 0.78);
  --nt-bay-bg: rgba(124, 94, 181, 0.08);
  --nt-bay-stroke: rgba(124, 94, 181, 0.62);
  --nt-frozen-stroke: #8c6ec4;
  --nt-group-bg: #d4a238;
  --nt-group-border: #d4a238;
  --nt-group-beam: #d4a238;
  --nt-manual-group-bg: #d4a238;
  --nt-manual-group-border: #d4a238;
  --nt-manual-group-beam: #b5811c;
  --nt-gold-block-bg: #d4a238;
  --nt-gold-block-light: #edd089;
  --nt-gold-block-border: none;
  --nt-gold-auto-bg: #deb24c;
  --nt-gold-auto-light: #f1db9c;
  --nt-gold-auto-border: none;
  --nt-user-fill: #3d8b6e;
  --nt-assistant-fill: #3b6ea5;
  --nt-other-fill: #b8b2a7;
  --nt-active-ring: #3b6ea5;
  --nt-active-path: #3d8b6e;
  --nt-rail-accent: #3d8b6e;
  --nt-rail-solid: rgba(24, 24, 27, 0.20);
  --nt-rail-inactive: rgba(120, 113, 102, 0.22);
  --nt-spine-ws: rgba(120, 113, 102, 0.34);
  --nt-spine-fork: rgba(59, 110, 165, 0.50);
  --nt-spine-spawn: rgba(196, 132, 28, 0.48);
  --nt-omitted-stroke: #a6a095;
  --nt-viewport-hi: #18181b;
  --nt-viewport-hi-light: #71717a;
  --nt-vp-band-bg: rgba(59, 110, 165, 0.13);
  --nt-vp-band-stroke: rgba(24, 24, 27, 0.72);
  --nt-vp-in-hi: #3b6ea5;
  --nt-fork-color: #c4841c;
  --nt-pin-color: #ea580c;
  --nt-run-bg: #f3efe6;
  --nt-run-border: #9c8f7a;
  --nt-tick-hover: #18181b;
  --nt-tick-hover-light: #71717a;
  --nt-tip-bg: #ffffff;
  --nt-tip-border: rgba(15, 23, 42, 0.10);
  --nt-tip-title: #111827;
  --nt-tip-body: #6b7280;
  --nt-tip-meta: #9ca3af;
  --nt-tip-shadow: 0 10px 28px rgba(15, 23, 42, 0.11), 0 2px 6px rgba(15, 23, 42, 0.05);
  --nt-shadow: 0 12px 32px rgba(64, 48, 24, 0.14);
  --nt-match-ring: #e11d48;
  --nt-match-ring-light: #fda4af;

  position: relative;
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
  background: var(--nt-bg);
  color: var(--nt-text);
  font: 12px/1.4 var(--nt-font);
  overflow: hidden;
  user-select: none;
}

.nt-root.dark {
  --nt-bg: #090f1d;
  --nt-grid: rgba(94, 128, 184, 0.13);
  --nt-bar-bg: rgba(12, 19, 36, 0.96);
  --nt-bar-border: #1e2e4d;
  --nt-card-bg: #111b31;
  --nt-card-border: #26395e;
  --nt-card-shadow: 0 3px 10px rgba(0, 0, 0, 0.34);
  --nt-text: #e4eeff;
  --nt-text-sub: #9eb4d9;
  --nt-text-muted: #6c82a8;
  --nt-btn-bg: rgba(19, 30, 54, 0.92);
  --nt-btn-hover: #1d2f54;
  --nt-btn-border: #2e436b;
  --nt-input-bg: #0b1326;
  --nt-pill-bg: rgba(96, 165, 250, 0.14);
  --nt-pill-text: #9bc4ff;
  --nt-comp-bg: #8d6fd4;
  --nt-comp-light: rgba(167, 139, 250, 0.56);
  --nt-comp-border: #8d6fd4;
  --nt-comp-text: #ddd6fe;
  --nt-comp-mark: rgba(255, 255, 255, 0.76);
  --nt-bay-bg: rgba(141, 111, 212, 0.11);
  --nt-bay-stroke: rgba(167, 139, 250, 0.62);
  --nt-frozen-stroke: #c4b5fd;
  --nt-group-bg: #eab308;
  --nt-group-border: #eab308;
  --nt-group-beam: #eab308;
  --nt-manual-group-bg: #eab308;
  --nt-manual-group-border: #eab308;
  --nt-manual-group-beam: #eab308;
  --nt-gold-block-bg: #eab308;
  --nt-gold-block-light: rgba(234, 179, 8, 0.45);
  --nt-gold-block-border: none;
  --nt-gold-auto-bg: #d9a318;
  --nt-gold-auto-light: rgba(217, 163, 24, 0.45);
  --nt-gold-auto-border: none;
  --nt-user-fill: #4ade80;
  --nt-assistant-fill: #60a5fa;
  --nt-other-fill: #64748b;
  --nt-active-ring: #60a5fa;
  --nt-active-path: #34d399;
  --nt-rail-accent: #34d399;
  --nt-rail-solid: rgba(226, 232, 240, 0.22);
  --nt-rail-inactive: rgba(100, 116, 139, 0.26);
  --nt-spine-ws: rgba(130, 162, 214, 0.34);
  --nt-spine-fork: rgba(96, 165, 250, 0.56);
  --nt-spine-spawn: rgba(251, 191, 36, 0.52);
  --nt-omitted-stroke: #64748b;
  --nt-viewport-hi: #f8fafc;
  --nt-viewport-hi-light: rgba(248, 250, 252, 0.46);
  --nt-vp-band-bg: rgba(96, 165, 250, 0.17);
  --nt-vp-band-stroke: rgba(248, 250, 252, 0.78);
  --nt-vp-in-hi: #93c5fd;
  --nt-fork-color: #fb923c;
  --nt-pin-color: #fb923c;
  --nt-run-bg: #15213a;
  --nt-run-border: #4d648c;
  --nt-tick-hover: #f8fafc;
  --nt-tick-hover-light: rgba(248, 250, 252, 0.46);
  --nt-tip-bg: #131c31;
  --nt-tip-border: rgba(148, 163, 184, 0.2);
  --nt-tip-title: #f8fafc;
  --nt-tip-body: #94a3b8;
  --nt-tip-meta: #64748b;
  --nt-tip-shadow: 0 14px 36px rgba(0, 0, 0, 0.52), 0 2px 8px rgba(0, 0, 0, 0.32);
  --nt-shadow: 0 14px 38px rgba(0, 0, 0, 0.55);
  --nt-match-ring: #fb7185;
  --nt-match-ring-light: rgba(251, 113, 133, 0.48);
}

@keyframes nt-match-pulse {
  0%, 100% { opacity: 0.95; transform: scale(1); }
  50% { opacity: 0.4; transform: scale(1.2); }
}

.nt-match-pulse {
  transform-box: fill-box;
  transform-origin: center;
  animation: nt-match-pulse 1.3s ease-in-out infinite;
}

.nt-bar {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 7px 10px;
  background: var(--nt-bar-bg);
  border-bottom: 1px solid var(--nt-bar-border);
  z-index: 6;
  flex-shrink: 0;
}

.nt-bar-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  flex-wrap: wrap;
}

.nt-ws-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 25px;
  max-width: 175px;
  padding: 0 9px;
  border-radius: 7px;
  border: 1px solid var(--nt-bar-border);
  background: var(--nt-pill-bg);
  color: var(--nt-text);
  font: 600 11.5px var(--nt-font);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex-shrink: 0;
}

.nt-live-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  background: var(--nt-active-path);
  box-shadow: 0 0 0 2px rgba(21, 128, 61, 0.22);
  flex-shrink: 0;
}

.nt-stats-row {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}

.nt-stat-pill {
  font-size: 10.5px;
  color: var(--nt-pill-text);
  background: var(--nt-pill-bg);
  padding: 1.5px 7px;
  border-radius: 999px;
  white-space: nowrap;
}

.nt-stat-pill.rail {
  background: rgba(61, 139, 110, 0.12);
  color: var(--nt-rail-accent);
}

.nt-stat-pill.comp {
  background: rgba(157, 132, 196, 0.14);
  color: var(--nt-comp-text);
}

.nt-stat-pill.branch-preview {
  background: rgba(217, 119, 6, 0.15);
  color: #b45309;
  border: 1px solid rgba(217, 119, 6, 0.35);
  cursor: pointer;
}

.nt-root.dark .nt-stat-pill.branch-preview {
  color: #fbbf24;
}

.nt-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 110px;
  max-width: 240px;
  margin-left: auto;
}

.nt-search {
  width: 100%;
  height: 25px;
  padding: 0 40px 0 9px;
  border-radius: 7px;
  border: 1px solid var(--nt-btn-border);
  background: var(--nt-input-bg);
  color: var(--nt-text);
  font: 11.5px var(--nt-font);
  outline: none;
}

.nt-search:focus {
  border-color: var(--nt-active-ring);
}

.nt-search-count {
  position: absolute;
  right: 7px;
  font: 10px var(--nt-mono);
  color: var(--nt-text-muted);
  pointer-events: none;
}

.nt-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  height: 25px;
  padding: 0 8px;
  border-radius: 7px;
  border: 1px solid var(--nt-btn-border);
  background: var(--nt-btn-bg);
  color: var(--nt-text);
  font: 11.5px var(--nt-font);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.14s, border-color 0.14s, opacity 0.14s;
}

.nt-btn:hover {
  background: var(--nt-btn-hover);
}

.nt-btn:disabled {
  opacity: 0.45;
  cursor: default;
}

.nt-btn-primary {
  background: var(--nt-active-ring);
  border-color: transparent;
  color: #fff;
  font-weight: 600;
}

.nt-btn.active {
  background: rgba(61, 139, 110, 0.13);
  border-color: var(--nt-rail-accent);
  color: var(--nt-rail-accent);
  font-weight: 600;
}

.nt-root.dark .nt-btn.active {
  background: rgba(52, 211, 153, 0.16);
}

.nt-seg {
  display: inline-flex;
  align-items: center;
  height: 25px;
  padding: 1px;
  border-radius: 7px;
  border: 1px solid var(--nt-btn-border);
  background: var(--nt-input-bg);
  gap: 1px;
}

.nt-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 21px;
  padding: 0 5.5px;
  border: none;
  border-radius: 5px;
  background: transparent;
  color: var(--nt-text-sub);
  font: 10.5px var(--nt-font);
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.12s, color 0.12s;
}

.nt-seg-btn:hover {
  color: var(--nt-text);
  background: var(--nt-btn-hover);
}

.nt-seg-btn.active {
  background: var(--nt-rail-accent);
  color: #fff;
  font-weight: 600;
}

.nt-root.dark .nt-seg-btn.active {
  color: #061322;
}

.nt-root.dark .nt-btn-primary {
  color: #061322;
}

.nt-canvas {
  position: relative;
  flex: 1;
  overflow: hidden;
  cursor: grab;
  background-image: radial-gradient(var(--nt-grid) 1px, transparent 1px);
  background-size: 22px 22px;
}

.nt-canvas.grabbing {
  cursor: grabbing;
}

.nt-scene {
  position: absolute;
  left: 0;
  top: 0;
  transform-origin: 0 0;
}

.nt-scene.is-interacting {
  will-change: transform;
}

.nt-canvas-svg {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
  z-index: 1;
}

.nt-atom {
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.nt-atom-hit {
  pointer-events: all;
  cursor: pointer;
}

.nt-atom.dim {
  opacity: 0.22;
}

.nt-atom.edge-fade {
  opacity: 0.64;
}

.nt-atom.rail-fade-1 {
  opacity: 0.78;
}

.nt-atom.rail-fade-2 {
  opacity: 0.48;
}

.nt-atom.rail-fade-3 {
  opacity: 0.22;
}

.nt-atom.edge-fade:hover,
.nt-atom.rail-fade-1:hover,
.nt-atom.rail-fade-2:hover,
.nt-atom.rail-fade-3:hover,
.nt-atom.rail-fade-1.hi,
.nt-atom.rail-fade-2.hi,
.nt-atom.rail-fade-3.hi {
  opacity: 1;
}

.nt-atom.inactive-branch {
  opacity: 0.56;
}

.nt-atom.inactive-branch:hover,
.nt-atom.inactive-branch.hi {
  opacity: 1;
}

.nt-group-spine-hit {
  pointer-events: all;
  cursor: pointer;
}

.nt-group-spine-vis {
  pointer-events: none;
  transition: opacity 0.12s ease;
}

.nt-group-spine:hover .nt-group-spine-vis,
.nt-group-spine.hi .nt-group-spine-vis {
  opacity: 1;
}

.nt-edge {
  fill: none;
  stroke-linecap: round;
  transition: opacity 0.12s ease;
}

.nt-edge.dim {
  opacity: 0.16;
}

/* HTML-only Scene Nodes (workspace / session capsules / window & rail anchors) */
.nt-node-wrap {
  position: absolute;
  cursor: pointer;
  overflow: visible;
  z-index: 2;
  transition: opacity 0.12s ease;
}

.nt-node-wrap.dim {
  opacity: 0.22;
}

.nt-node-wrap.edge-fade {
  opacity: 0.64;
}

.nt-node-wrap.edge-fade:hover {
  opacity: 1;
}

/* Isomorphic Session & Workspace Capsules */
.nt-sess-pill {
  position: relative;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-radius: 999px;
  padding: 0 6px 0 7px;
  display: flex;
  align-items: center;
  gap: 4px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-card-shadow);
  transition: border-color 0.12s, box-shadow 0.12s, transform 0.12s;
}

.nt-sess-pill.ws {
  border-radius: 7px;
}

.nt-node-wrap:hover .nt-sess-pill {
  border-color: var(--nt-active-ring);
  transform: translateY(-0.5px);
}

.nt-sess-pill.selected {
  border-color: var(--nt-active-ring);
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.25), var(--nt-card-shadow);
}

.nt-sess-pill.matched {
  border-color: var(--nt-match-ring);
  box-shadow: 0 0 0 2px rgba(225, 29, 72, 0.30), var(--nt-card-shadow);
}

.nt-sess-pill.active-session {
  border-color: var(--nt-active-path);
  box-shadow: 0 0 0 2px rgba(21, 128, 61, 0.22), var(--nt-card-shadow);
}

.nt-sess-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

.nt-sess-dot.active {
  box-shadow: 0 0 0 2px rgba(21, 128, 61, 0.28);
}

@keyframes dsh-nt-lamp-breathe {
  0%, 100% {
    transform: scale(1);
    opacity: 0.72;
  }
  50% {
    transform: scale(2.05);
    opacity: 0.14;
  }
}

.dsh-nt-lamp-running {
  position: relative;
  background: #2563eb !important;
  box-shadow: 0 0 0 1.5px rgba(56, 189, 248, 0.36);
}

.dsh-nt-lamp-running::after {
  content: '';
  position: absolute;
  inset: -2px;
  border-radius: 999px;
  background: rgba(56, 189, 248, 0.55);
  pointer-events: none;
  will-change: transform, opacity;
  animation: dsh-nt-lamp-breathe 2.2s ease-in-out infinite;
}

@media (prefers-reduced-motion: reduce) {
  .dsh-nt-lamp-running::after {
    animation: none;
    opacity: 0.4;
  }
}

/* Isomorphic Multi-Intent Tags on Session & Subagent Capsules */
.nt-intent-tags {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  flex-shrink: 0;
  position: relative;
}

.nt-sess-pill.vertical .nt-intent-tags {
  flex-direction: column;
  gap: 2px;
}

.nt-intent-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  max-width: 52px;
  height: 15px;
  padding: 0 4.5px;
  border-radius: 999px;
  border: 1px solid var(--nt-card-border);
  background: var(--nt-pill-bg);
  color: var(--nt-text-sub);
  font: 500 8.5px/1 var(--nt-font);
  cursor: pointer;
  white-space: nowrap;
  overflow: hidden;
  transition: border-color 0.12s, background 0.12s, color 0.12s;
}

.nt-sess-pill.vertical .nt-intent-pill {
  max-width: 18px;
  width: 18px;
  height: 16px;
  padding: 0;
  justify-content: center;
}

.nt-sess-pill.vertical .nt-intent-label {
  display: none;
}

.nt-intent-pill:hover {
  border-color: var(--nt-active-ring);
  color: var(--nt-text);
  background: var(--nt-btn-hover);
}

.nt-intent-pill.active-turn {
  border-color: rgba(37, 99, 235, 0.55);
  background: rgba(37, 99, 235, 0.08);
  color: var(--nt-text);
}

.nt-root.dark .nt-intent-pill.active-turn {
  border-color: rgba(56, 189, 248, 0.55);
  background: rgba(56, 189, 248, 0.12);
}

.nt-intent-dot {
  width: 4.5px;
  height: 4.5px;
  border-radius: 999px;
  flex-shrink: 0;
}

.nt-intent-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.nt-intent-more {
  max-width: 28px;
  padding: 0 4px;
  font-family: var(--nt-mono);
  font-weight: 600;
}

.nt-intent-popover {
  position: absolute;
  top: calc(100% + 4px);
  right: 0;
  min-width: 140px;
  max-width: 220px;
  padding: 5px;
  border-radius: 9px;
  background: var(--nt-tip-bg);
  border: 1px solid var(--nt-tip-border);
  box-shadow: var(--nt-tip-shadow);
  display: flex;
  flex-direction: column;
  gap: 3px;
  z-index: 18;
}

.nt-intent-popover-item {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  padding: 3.5px 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--nt-tip-title);
  font: 500 10.5px/1.25 var(--nt-font);
  text-align: left;
  cursor: pointer;
}

.nt-intent-popover-item:hover {
  background: var(--nt-btn-hover);
}

/* Inherited Context Prefix Ticks & Portal Reveal Pulse */
.nt-atom-inherited {
  opacity: 0.52;
}

.nt-atom-inherited:hover,
.nt-atom-inherited.hi {
  opacity: 1;
}

@keyframes nt-portal-pulse {
  0%, 100% { filter: drop-shadow(0 0 0px rgba(37, 99, 235, 0)); }
  45% { filter: drop-shadow(0 0 7px rgba(56, 189, 248, 0.95)); }
}

.nt-atom-pulse {
  animation: nt-portal-pulse 0.8s ease-in-out 2;
}

/* Package B: Top-Layer Hover Lineage Overlay & Edge Portals */
.dsh-nt-lineage-overlay {
  position: absolute;
  left: 0;
  top: 0;
  width: 1px;
  height: 1px;
  overflow: visible;
  pointer-events: none;
  z-index: 6;
}

.nt-edge-portal-chip {
  position: absolute;
  transform: translate(-50%, -100%);
  margin-top: -6px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2.5px 8px;
  border-radius: 999px;
  border: 1px solid rgba(37, 99, 235, 0.52);
  background: var(--nt-tip-bg);
  color: #1d4ed8;
  font: 600 9.5px/1.2 var(--nt-font);
  box-shadow: var(--nt-tip-shadow);
  cursor: pointer;
  white-space: nowrap;
  z-index: 9;
  transition: transform 0.12s, background 0.12s, border-color 0.12s;
}

.nt-root.dark .nt-edge-portal-chip {
  color: #93c5fd;
  border-color: rgba(96, 165, 250, 0.62);
}

.nt-edge-portal-chip.spawn {
  border-color: rgba(217, 119, 6, 0.55);
  color: #b45309;
}

.nt-root.dark .nt-edge-portal-chip.spawn {
  color: #fcd34d;
  border-color: rgba(251, 191, 36, 0.62);
}

.nt-edge-portal-chip:hover {
  transform: translate(-50%, -104%);
  background: var(--nt-btn-hover);
}

.nt-vp-portal-pill {
  position: absolute;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid rgba(168, 85, 247, 0.48);
  background: var(--nt-tip-bg);
  color: #7e22ce;
  font: 600 10.5px/1.2 var(--nt-font);
  box-shadow: var(--nt-tip-shadow);
  cursor: pointer;
  white-space: nowrap;
  z-index: 12;
  transition: background 0.12s, transform 0.12s;
}

.nt-root.dark .nt-vp-portal-pill {
  color: #d8b4fe;
  border-color: rgba(192, 132, 252, 0.58);
}

.nt-vp-portal-pill:hover {
  background: var(--nt-btn-hover);
}

.nt-comm-badge {
  position: absolute;
  transform: translate(-50%, -50%);
  padding: 1.5px 6px;
  border-radius: 999px;
  background: var(--nt-tip-bg);
  border: 1px solid rgba(168, 85, 247, 0.44);
  color: #7e22ce;
  font: 600 9px/1.2 var(--nt-font);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.10);
  pointer-events: none;
  white-space: nowrap;
  z-index: 8;
}

.nt-root.dark .nt-comm-badge {
  color: #e9d5ff;
  border-color: rgba(192, 132, 252, 0.52);
}

.nt-sess-title {
  font-weight: 600;
  font-size: 10px;
  color: var(--nt-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}

.nt-sess-pill.sub .nt-sess-title {
  font-weight: 500;
  font-size: 9.6px;
}

/* Vertical TB-mode session capsule (CJK upright + Latin rotated smoothly along vertical flow) */
.nt-sess-pill.vertical {
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  padding: 6px 2px 5px;
  gap: 4px;
  border-radius: 999px;
}

.nt-sess-pill.vertical .nt-sess-title {
  writing-mode: vertical-rl;
  text-orientation: mixed;
  flex: 1;
  min-width: auto;
  min-height: 0;
  max-height: 100%;
  width: auto;
  line-height: 1.15;
  letter-spacing: 0.02em;
  text-align: start;
}

.nt-sess-pill.vertical .nt-sess-mini-btn {
  width: 17px;
  height: auto;
  min-height: 15px;
  padding: 2px 1px;
  font-size: 7.8px;
  line-height: 1;
}

.nt-sess-mini-btn {
  height: 15px;
  min-width: 15px;
  padding: 0 3px;
  border: none;
  border-radius: 999px;
  background: transparent;
  color: var(--nt-text-muted);
  font: 600 8.5px/1 var(--nt-mono);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 0.12s, color 0.12s;
}

.nt-sess-mini-btn:hover {
  background: var(--nt-btn-hover);
  color: var(--nt-text);
}

.nt-sess-mini-btn.open {
  color: var(--nt-rail-accent);
  background: rgba(61, 139, 110, 0.12);
}

.nt-sess-mini-btn.subs {
  color: #b45309;
  background: rgba(217, 119, 6, 0.10);
}

.nt-root.dark .nt-sess-mini-btn.subs {
  color: #fbbf24;
  background: rgba(251, 191, 36, 0.14);
}

/* Mounted subagent swimlane host: NO default white card! Slim 18px stub or direct inline rail; nameplate floats left/top on hover */
.nt-mounted-sub-wrap {
  overflow: visible;
}

.nt-mounted-sub-wrap.has-inline-rail {
  pointer-events: none;
}

.nt-mounted-stub {
  width: 100%;
  height: 8px;
  align-self: center;
  border-radius: 4px;
  background: rgba(180, 140, 62, 0.22);
  border: 1px dashed rgba(180, 140, 62, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  pointer-events: auto;
  transition: background 0.12s, border-color 0.12s;
}

.nt-mounted-stub.fork {
  background: rgba(59, 110, 165, 0.18);
  border-color: rgba(59, 110, 165, 0.45);
}

.nt-mounted-stub.running {
  background: rgba(59, 130, 246, 0.2);
  border-color: rgba(59, 130, 246, 0.6);
}

.nt-mounted-stub:hover,
.nt-mounted-sub-wrap.is-float-open .nt-mounted-stub {
  background: rgba(180, 140, 62, 0.34);
  border-color: var(--nt-tick-hover);
}

.nt-root.dark .nt-mounted-stub {
  background: rgba(251, 191, 36, 0.16);
  border-color: rgba(251, 191, 36, 0.42);
}

.nt-root.dark .nt-mounted-stub.fork {
  background: rgba(96, 165, 250, 0.18);
  border-color: rgba(96, 165, 250, 0.46);
}

.nt-mounted-float-pill {
  position: absolute;
  right: calc(100% + 6px);
  top: 50%;
  transform: translateY(-50%) translateX(4px);
  width: auto;
  min-width: 120px;
  max-width: 240px;
  height: 24px;
  opacity: 0;
  pointer-events: none;
  z-index: 12;
  transition: opacity 0.12s ease, transform 0.12s ease;
  box-shadow: 0 4px 12px rgba(24, 24, 27, 0.14);
}

.nt-mounted-float-pill.vertical {
  right: auto;
  top: auto;
  bottom: calc(100% + 6px);
  left: 50%;
  transform: translateX(-50%) translateY(4px);
  width: 24px;
  min-width: 24px;
  max-width: 24px;
  height: auto;
  min-height: 96px;
  max-height: 170px;
}

.nt-mounted-sub-wrap.is-float-open .nt-mounted-float-pill,
.nt-mounted-sub-wrap:hover .nt-mounted-float-pill {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(-50%) translateX(0);
}

.nt-mounted-sub-wrap.is-float-open .nt-mounted-float-pill.vertical,
.nt-mounted-sub-wrap:hover .nt-mounted-float-pill.vertical {
  transform: translateX(-50%) translateY(0);
}

.nt-layer-atom-valbars {
  opacity: 0.56;
}

.nt-layer-atom-valbars-spotlight {
  opacity: 1;
}

.nt-intent-handoff-hit {
  cursor: pointer;
}

/* Frameless Scene-Native Virtual Window Anchors (↑ 4 / ↓ 11) */
.nt-win-anchor {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  gap: 5px;
  font: 600 9.5px/1 var(--nt-mono);
  color: var(--nt-text-muted);
}

.nt-win-btn {
  border: none;
  background: transparent;
  padding: 2px 5px;
  border-radius: 999px;
  color: var(--nt-text-sub);
  font: 600 9.5px/1.1 var(--nt-mono);
  cursor: pointer;
  transition: background 0.12s, color 0.12s;
}

.nt-win-btn:hover {
  background: var(--nt-btn-hover);
  color: var(--nt-text);
}

.nt-win-all {
  border: none;
  background: transparent;
  padding: 2px 4px;
  border-radius: 999px;
  color: var(--nt-text-muted);
  font: 500 9px/1.1 var(--nt-font);
  cursor: pointer;
}

.nt-win-all:hover {
  background: var(--nt-btn-hover);
  color: var(--nt-active-ring);
}

/* Ultra-light inline rail accordion chip (compact, neat, no ugly broken gap) */
.nt-rail-anchor {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  white-space: nowrap;
}

.nt-rail-chip {
  display: inline-flex;
  align-items: center;
  gap: 1px;
  padding: 1px 4px;
  border-radius: 999px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  font: 600 8.5px/1 var(--nt-mono);
  color: var(--nt-text-muted);
  opacity: 0.84;
  transition: opacity 0.12s, border-color 0.12s;
}

.nt-rail-chip:hover {
  opacity: 1;
  border-color: var(--nt-active-ring);
}

.nt-rail-chip .nt-win-btn {
  padding: 1.5px 3px;
  font-size: 8.5px;
}

.nt-rail-chip .nt-win-all {
  padding: 1.5px 3px;
  font-size: 8.5px;
  border-left: 1px solid var(--nt-card-border);
  border-radius: 0 999px 999px 0;
  margin-left: 1px;
  padding-left: 4px;
}

/* Floating collapse pill for expanded rails — clears baseline, bars, and triangle pointer! */
.nt-rail-collapse-pill {
  position: absolute;
  transform: translate(0, 0);
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1.5px 6px;
  border-radius: 999px;
  border: 1px solid var(--nt-card-border);
  background: var(--nt-card-bg);
  color: var(--nt-text-muted);
  font: 500 8.5px/1.15 var(--nt-font);
  cursor: pointer;
  opacity: 0.72;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);
  transition: opacity 0.12s, border-color 0.12s, color 0.12s;
  z-index: 4;
  white-space: nowrap;
}

.nt-rail-collapse-pill.tb {
  transform: translate(-100%, 0);
}

.nt-rail-collapse-pill:hover {
  opacity: 1;
  border-color: var(--nt-active-ring);
  color: var(--nt-text);
}

/* Floating Tooltip */
.nt-tooltip {
  position: absolute;
  width: 274px;
  padding: 10px 13px;
  border-radius: 12px;
  background: var(--nt-tip-bg);
  border: 1px solid var(--nt-tip-border);
  box-shadow: var(--nt-tip-shadow);
  z-index: 10;
  pointer-events: none;
  color: var(--nt-tip-title);
}

.nt-tip-title {
  font-weight: 600;
  font-size: 12.5px;
  line-height: 1.4;
  color: var(--nt-tip-title);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.nt-tip-summary {
  margin-top: 4px;
  font-size: 11.5px;
  line-height: 1.46;
  color: var(--nt-tip-body);
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}

.nt-tip-footer {
  margin-top: 7px;
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  font-size: 10.5px;
  line-height: 1.3;
  color: var(--nt-tip-meta);
}

.nt-tip-dot {
  width: 6px;
  height: 6px;
  border-radius: 999px;
  flex-shrink: 0;
}

.nt-tip-sep {
  opacity: 0.55;
}

/* Detail Drawer */
.nt-detail {
  position: absolute;
  right: 12px;
  top: 12px;
  width: 292px;
  max-height: calc(100% - 76px);
  overflow-y: auto;
  padding: 13px 14px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  border-radius: 12px;
  box-shadow: var(--nt-shadow);
  z-index: 8;
  user-select: text;
}

.nt-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 8px;
}

.nt-detail-title {
  font-weight: 700;
  font-size: 13px;
  line-height: 1.4;
  word-break: break-word;
}

.nt-close {
  border: none;
  background: transparent;
  color: var(--nt-text-muted);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 2px 5px;
  border-radius: 5px;
}

.nt-close:hover {
  background: var(--nt-btn-hover);
  color: var(--nt-text);
}

.nt-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  margin-bottom: 9px;
}

.nt-tag {
  font-size: 10.5px;
  padding: 1.5px 6px;
  border-radius: 999px;
  background: var(--nt-pill-bg);
  color: var(--nt-pill-text);
}

.nt-kv {
  display: grid;
  grid-template-columns: 74px 1fr;
  gap: 4px 8px;
  font-size: 11px;
  margin-bottom: 10px;
}

.nt-k {
  color: var(--nt-text-muted);
}

.nt-v {
  color: var(--nt-text-sub);
  word-break: break-all;
  font-family: var(--nt-mono);
  font-size: 10.5px;
}

.nt-summary-box {
  padding: 8px 9px;
  border-radius: 8px;
  background: var(--nt-pill-bg);
  color: var(--nt-text-sub);
  font-size: 11px;
  line-height: 1.45;
  margin-bottom: 10px;
  word-break: break-word;
  white-space: pre-wrap;
}

.nt-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.nt-actions .nt-btn {
  width: 100%;
  height: 29px;
}

/* Legend & Controls */
.nt-legend {
  position: absolute;
  left: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 5px 10px;
  border-radius: 8px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  font-size: 10.5px;
  color: var(--nt-text-sub);
  z-index: 7;
  flex-wrap: wrap;
  max-width: 68%;
}

.nt-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

.nt-legend-swatch {
  display: inline-block;
  flex-shrink: 0;
}

.nt-controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  align-items: center;
  gap: 3px;
  padding: 4px;
  border-radius: 9px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  z-index: 7;
}

.nt-void-reset-hint {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  z-index: 6;
  pointer-events: none;
  user-select: none;
  padding: 7px 15px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 500;
  letter-spacing: 0.02em;
  color: var(--nt-text-sub);
  background: var(--nt-card-bg);
  border: 1px dashed var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  opacity: 0.88;
  white-space: nowrap;
}

.nt-controls .nt-btn {
  height: 24px;
  padding: 0 7px;
  border-color: transparent;
  background: transparent;
}

.nt-controls .nt-btn:hover {
  background: var(--nt-btn-hover);
}

.nt-controls .nt-btn.active {
  background: rgba(61, 139, 110, 0.14);
  border-color: var(--nt-rail-accent);
  color: var(--nt-rail-accent);
  font-weight: 600;
}

.nt-root.dark .nt-controls .nt-btn.active {
  background: rgba(52, 211, 153, 0.18);
}

.nt-zoom-pct {
  min-width: 38px;
  text-align: center;
  font: 11px var(--nt-mono);
  color: var(--nt-text-sub);
}

.nt-empty {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--nt-text-muted);
  font-size: 12.5px;
  padding: 20px;
  text-align: center;
  z-index: 4;
}

.nt-error-box {
  max-width: 360px;
  padding: 12px 16px;
  border-radius: 10px;
  border: 1px solid rgba(225, 29, 72, 0.35);
  background: var(--nt-card-bg);
  color: var(--nt-text);
  box-shadow: var(--nt-shadow);
}

@keyframes nt-chat-jump-breathe {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55); outline: 2px solid rgba(37, 99, 235, 0.75); outline-offset: 2px; }
  45% { box-shadow: 0 0 0 7px rgba(37, 99, 235, 0.22); outline: 2px solid rgba(37, 99, 235, 0.9); outline-offset: 3px; }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); outline: 2px solid rgba(37, 99, 235, 0); outline-offset: 2px; }
}

.nt-chat-jump-flash {
  animation: nt-chat-jump-breathe 1.2s ease-out 1;
  border-radius: 10px;
}

/* Interactive Lineage & Communication Anchors (Locked / Hover) */
.nt-lineage-anchor-btn {
  position: absolute;
  transform: translate(-50%, -50%);
  width: 16px;
  height: 16px;
  padding: 0;
  border: none;
  border-radius: 999px;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  z-index: 9;
}

.nt-lineage-anchor-btn::before {
  content: '';
  width: 9px;
  height: 9px;
  border-radius: 999px;
  background: #d97706;
  border: 1.5px solid var(--nt-bg);
  box-shadow: 0 0 0 2.5px rgba(217, 119, 6, 0.28);
  transition: transform 0.12s ease, box-shadow 0.12s ease;
}

.nt-lineage-anchor-btn.fork::before {
  background: #2563eb;
  box-shadow: 0 0 0 2.5px rgba(37, 99, 235, 0.28);
}

.nt-lineage-anchor-btn.comm::before {
  background: #9333ea;
  box-shadow: 0 0 0 2.5px rgba(147, 51, 234, 0.25);
}

.nt-root.dark .nt-lineage-anchor-btn::before {
  background: #fbbf24;
  box-shadow: 0 0 0 2.5px rgba(251, 191, 36, 0.30);
}

.nt-root.dark .nt-lineage-anchor-btn.fork::before {
  background: #60a5fa;
  box-shadow: 0 0 0 2.5px rgba(96, 165, 250, 0.32);
}

.nt-root.dark .nt-lineage-anchor-btn.comm::before {
  background: #c084fc;
  box-shadow: 0 0 0 2.5px rgba(192, 132, 252, 0.30);
}

.nt-lineage-anchor-btn:hover::before,
.nt-lineage-anchor-btn:focus-visible::before {
  transform: scale(1.28);
  box-shadow: 0 0 0 4px rgba(217, 119, 6, 0.34);
}

.nt-lineage-anchor-btn.fork:hover::before,
.nt-lineage-anchor-btn.fork:focus-visible::before {
  box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.34);
}

.nt-lineage-anchor-btn.comm:hover::before,
.nt-lineage-anchor-btn.comm:focus-visible::before {
  box-shadow: 0 0 0 4px rgba(147, 51, 234, 0.32);
}

.nt-comm-badge.clickable {
  pointer-events: auto;
  cursor: pointer;
  border: 1px solid rgba(147, 51, 234, 0.28);
}

.nt-comm-badge.clickable:hover {
  border-color: rgba(147, 51, 234, 0.65);
  color: var(--nt-text);
}

.nt-anchor-bubble {
  position: absolute;
  z-index: 12;
  max-width: 248px;
  padding: 7px 10px;
  border-radius: 9px;
  background: var(--nt-tip-bg);
  border: 1px solid var(--nt-tip-border);
  box-shadow: var(--nt-tip-shadow);
  pointer-events: none;
  color: var(--nt-tip-title);
  font-size: 11px;
  line-height: 1.38;
}

.nt-anchor-bubble-title {
  font-weight: 600;
  color: var(--nt-tip-title);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nt-anchor-bubble-meta {
  margin-top: 2px;
  display: flex;
  align-items: center;
  gap: 5px;
  color: var(--nt-tip-meta);
  font-size: 10px;
}

.nt-anchor-bubble-preview {
  margin-top: 3px;
  color: var(--nt-tip-body);
  font-size: 10.5px;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* Compact Floating Selection Action Bar (Context Nodes & Selected Sessions) */
.nt-selection-dock {
  position: absolute;
  left: 50%;
  bottom: 50px;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  max-width: calc(100% - 24px);
  z-index: 9;
  pointer-events: none;
}

.nt-selection-bar {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  justify-content: center;
  padding: 5px 8px;
  border-radius: 10px;
  background: var(--nt-bar-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  font-size: 11px;
  color: var(--nt-text);
}

.nt-selection-summary {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 0 5px 0 3px;
  font-weight: 600;
  color: var(--nt-text);
  white-space: nowrap;
}

.nt-selection-sep {
  width: 1px;
  height: 14px;
  background: var(--nt-bar-border);
  margin: 0 2px;
}

.nt-selection-bar .nt-btn {
  height: 24px;
  padding: 0 8px;
  font-size: 11px;
  border-radius: 6px;
}

.nt-selection-bar .nt-btn.danger {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.35);
}

.nt-selection-bar .nt-btn.danger:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.10);
  border-color: #dc2626;
}

.nt-root.dark .nt-selection-bar .nt-btn.danger {
  color: #f87171;
  border-color: rgba(248, 113, 113, 0.38);
}

.nt-readonly-pill {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 999px;
  background: var(--nt-pill-bg);
  color: var(--nt-text-muted);
  font-size: 10px;
  font-weight: 600;
}

.nt-selection-confirm {
  pointer-events: auto;
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 6px 10px;
  border-radius: 9px;
  background: var(--nt-card-bg);
  border: 1px solid rgba(220, 38, 38, 0.42);
  box-shadow: var(--nt-shadow);
  font-size: 11px;
  color: var(--nt-text);
}

.nt-selection-confirm-text {
  color: var(--nt-text-sub);
  max-width: 340px;
}

.nt-comm-popover {
  pointer-events: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 200px;
  max-width: 300px;
  max-height: 180px;
  overflow-y: auto;
  padding: 5px;
  border-radius: 9px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
}

.nt-comm-popover-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border: none;
  background: transparent;
  color: var(--nt-text);
  padding: 4px 7px;
  border-radius: 6px;
  font-size: 11px;
  text-align: left;
  cursor: pointer;
}

.nt-comm-popover-item:hover {
  background: var(--nt-btn-hover);
}

.nt-action-toast {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 5px 10px;
  border-radius: 9px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  font-size: 11px;
  color: var(--nt-text);
}

.nt-action-toast.error {
  border-color: rgba(220, 38, 38, 0.45);
  color: #dc2626;
}

.nt-root.dark .nt-action-toast.error {
  color: #f87171;
}

/* Upper Left & Right Wings above Main Selection Bar */
.nt-selection-wings {
  pointer-events: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-width: 320px;
}

.nt-wing-group {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 6px;
  border-radius: 8px;
  background: var(--nt-bar-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  font-size: 11px;
  color: var(--nt-text);
}

.nt-wing-group .nt-btn {
  height: 22px;
  padding: 0 7px;
  font-size: 10.5px;
  border-radius: 5px;
}

.nt-wing-side-group {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.nt-wing-side-group .nt-btn.danger {
  color: #dc2626;
  border-color: rgba(220, 38, 38, 0.35);
}

.nt-wing-side-group .nt-btn.danger:hover:not(:disabled) {
  background: rgba(220, 38, 38, 0.10);
  border-color: #dc2626;
}

.nt-root.dark .nt-wing-side-group .nt-btn.danger {
  color: #f87171;
  border-color: rgba(248, 113, 113, 0.38);
}

/* Compact Draft / Compress Editor Popover */
.nt-draft-popover {
  pointer-events: auto;
  width: min(440px, calc(100vw - 48px));
  display: flex;
  flex-direction: column;
  gap: 7px;
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--nt-card-bg);
  border: 1px solid var(--nt-card-border);
  box-shadow: var(--nt-shadow);
  font-size: 11.5px;
  color: var(--nt-text);
}

.nt-draft-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.nt-draft-title {
  font-weight: 600;
  font-size: 11.5px;
  color: var(--nt-text);
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.nt-draft-roles {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.nt-draft-input,
.nt-draft-textarea {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--nt-card-border);
  border-radius: 6px;
  background: var(--nt-bg);
  color: var(--nt-text);
  font-family: inherit;
  font-size: 11.5px;
  line-height: 1.45;
  padding: 5px 8px;
  outline: none;
}

.nt-draft-textarea {
  min-height: 76px;
  max-height: 180px;
  resize: vertical;
}

.nt-draft-input:focus,
.nt-draft-textarea:focus {
  border-color: var(--nt-rail-accent);
}

.nt-draft-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  flex-wrap: wrap;
}

.nt-draft-foot-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  margin-left: auto;
}

.nt-draft-hint {
  font-size: 10.5px;
  color: var(--nt-text-muted);
}

.nt-draft-error {
  font-size: 10.5px;
  color: #dc2626;
}

.nt-root.dark .nt-draft-error {
  color: #f87171;
}

.nt-draft-pin-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--nt-text-sub);
  cursor: pointer;
  user-select: none;
}

.nt-reverse-spawn-chip {
  position: absolute;
  transform: translate(-50%, -50%);
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--nt-card-bg);
  border: 1px solid #d97706;
  color: #b45309;
  font-size: 10px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
  box-shadow: var(--nt-shadow);
  z-index: 6;
}

.nt-root.dark .nt-reverse-spawn-chip {
  border-color: #fbbf24;
  color: #fbbf24;
}

.nt-reverse-spawn-chip:hover {
  background: var(--nt-btn-hover);
}

.nt-intent-chapter-hit {
  pointer-events: all;
  cursor: pointer;
}

.nt-tip-intents {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 5px;
  padding-top: 5px;
  border-top: 1px solid var(--nt-bar-border);
}

.nt-tip-intent-row {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10.5px;
  color: var(--nt-text-sub);
}

.nt-sess-pill.intent-glow {
  border-color: #2563eb;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.24);
}

.nt-root.dark .nt-sess-pill.intent-glow {
  border-color: #60a5fa;
  box-shadow: 0 0 0 2px rgba(96, 165, 250, 0.28);
}

.nt-intent-pill.completed {
  background: rgba(22, 163, 74, 0.08);
  border-color: rgba(22, 163, 74, 0.28);
  color: #15803d;
}

.nt-root.dark .nt-intent-pill.completed {
  background: rgba(74, 222, 128, 0.12);
  border-color: rgba(74, 222, 128, 0.30);
  color: #86efac;
}

.nt-intent-group-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  height: 100%;
  padding: 0 7px;
  border-radius: 7px;
  border: 1px solid rgba(37, 99, 235, 0.26);
  background: rgba(37, 99, 235, 0.07);
  color: var(--nt-text);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  user-select: none;
  box-sizing: border-box;
}

.nt-root.dark .nt-intent-group-pill {
  border-color: rgba(96, 165, 250, 0.32);
  background: rgba(96, 165, 250, 0.11);
}

.nt-intent-group-pill.unlinked {
  border-color: var(--nt-bar-border);
  background: var(--nt-card-bg);
  color: var(--nt-text-sub);
}

.nt-intent-group-pill.vertical {
  flex-direction: column;
  padding: 6px 3px;
  writing-mode: vertical-rl;
}

.nt-intent-group-title {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.nt-intent-group-meta {
  flex: 0 0 auto;
  font-size: 9.5px;
  font-weight: 500;
  color: var(--nt-text-sub);
  white-space: nowrap;
}

.nt-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 20px;
  padding: 0 7px;
  border-radius: 999px;
  border: 1px solid rgba(37, 99, 235, 0.38);
  background: rgba(37, 99, 235, 0.10);
  color: #1d4ed8;
  font-size: 10.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
}

.nt-root.dark .nt-filter-chip {
  border-color: rgba(96, 165, 250, 0.44);
  background: rgba(96, 165, 250, 0.16);
  color: #93c5fd;
}

.nt-rail-sub-badge {
  font-size: 9.5px;
  font-weight: 600;
  color: #b45309;
  padding: 0 2px;
  white-space: nowrap;
}

.nt-root.dark .nt-rail-sub-badge {
  color: #fbbf24;
}
`;
		// src/client/timeline-dag.js
		function addEdge(adj, indeg, u, v, weight) {
			let list = adj.get(u);
			if (!list) {
				list = [];
				adj.set(u, list);
			}
			list.push({
				to: v,
				weight
			});
			indeg.set(v, (indeg.get(v) || 0) + 1);
		}
		function canReach(adj, start, target) {
			if (start === target) return true;
			const visited = /* @__PURE__ */ new Set([start]);
			const stack = [start];
			while (stack.length > 0) {
				const cur = stack.pop();
				const edges = adj.get(cur);
				if (!edges) continue;
				for (let i = 0; i < edges.length; i++) {
					const nxt = edges[i].to;
					if (nxt === target) return true;
					if (!visited.has(nxt)) {
						visited.add(nxt);
						stack.push(nxt);
					}
				}
			}
			return false;
		}
		function addSafeEdge(adj, indeg, u, v, weight) {
			if (u === v) return false;
			if (canReach(adj, v, u)) return false;
			addEdge(adj, indeg, u, v, weight);
			return true;
		}
		function runTopoLongestPath(nodes, adj, indeg) {
			const deg = new Map(indeg);
			const dist = /* @__PURE__ */ new Map();
			const queue = [];
			let head = 0;
			for (let i = 0; i < nodes.length; i++) {
				const id = nodes[i];
				dist.set(id, 0);
				if ((deg.get(id) || 0) === 0) queue.push(id);
			}
			let visitedCount = 0;
			while (head < queue.length) {
				const u = queue[head++];
				visitedCount++;
				const du = dist.get(u) || 0;
				const edges = adj.get(u);
				if (!edges) continue;
				for (let i = 0; i < edges.length; i++) {
					const { to, weight } = edges[i];
					const cand = du + weight;
					if (cand > (dist.get(to) || 0)) dist.set(to, cand);
					const nextDeg = (deg.get(to) || 0) - 1;
					deg.set(to, nextDeg);
					if (nextDeg === 0) queue.push(to);
				}
			}
			return {
				dist,
				complete: visitedCount === nodes.length
			};
		}
		/**
		* Global Event-Level Multi-Lane DAG Solver.
		*
		* Unifies arbitrary multi-generation (parent / child / grandchild / sibling) rails
		* and zero-length interior event ports inside a SINGLE global topological pass:
		*   - Session tree defines lane ownership (spawn/return links), NOT causal solver boundaries.
		*   - Events inside a collapsed container are first-class zero-length ports (side: 'interior')
		*     that split the container's work distance WITHOUT altering its work span or creating fake steps.
		*   - Every accepted causal edge (spawn / message / return) is mathematically guaranteed
		*     forward-monotonic (`portCoord[to] >= portCoord[from]`), and callers consume
		*     `portCoordById` directly as the single source of truth for rendering.
		*/
		function solveGlobalTimelineDag({ lanes = [], edges = [], itemGap = 1 } = {}) {
			const waitGapsByLaneId = /* @__PURE__ */ new Map();
			const stepCoordsByLaneId = /* @__PURE__ */ new Map();
			const portCoordById = /* @__PURE__ */ new Map();
			const laneOriginById = /* @__PURE__ */ new Map();
			const laneEndById = /* @__PURE__ */ new Map();
			const acceptedEdgeIds = /* @__PURE__ */ new Set();
			const rejectedEdgeIds = /* @__PURE__ */ new Set();
			const acceptedReturnLaneIds = /* @__PURE__ */ new Set();
			const rejectedReturnLaneIds = /* @__PURE__ */ new Set();
			const diagnostics = [];
			if (!Array.isArray(lanes) || lanes.length === 0) return {
				waitGapsByLaneId,
				stepCoordsByLaneId,
				portCoordById,
				laneOriginById,
				laneEndById,
				acceptedEdgeIds,
				rejectedEdgeIds,
				acceptedReturnLaneIds,
				rejectedReturnLaneIds,
				diagnostics
			};
			const gap = Math.max(0, Number(itemGap) || 0);
			const lsNode = (lid) => `LS:${lid}`;
			const leNode = (lid) => `LE:${lid}`;
			const ssNode = (lid, sid) => `SS:${lid}:${sid}`;
			const seNode = (lid, sid) => `SE:${lid}:${sid}`;
			const pPortNode = (pid) => `PORT:${pid}`;
			const laneInfoById = /* @__PURE__ */ new Map();
			const spawnStepKeys = /* @__PURE__ */ new Set();
			const returnTargetStepClaims = /* @__PURE__ */ new Map();
			for (let i = 0; i < lanes.length; i++) {
				const raw = lanes[i];
				if (!raw || !raw.laneId) continue;
				const laneId = String(raw.laneId);
				const order = Array.isArray(raw.order) ? raw.order.map(String) : [];
				const spanById = raw.spanById instanceof Map ? raw.spanById : /* @__PURE__ */ new Map();
				const gapBeforeById = raw.gapBeforeById instanceof Map ? raw.gapBeforeById : null;
				const stepIndexById = /* @__PURE__ */ new Map();
				for (let j = 0; j < order.length; j++) stepIndexById.set(order[j], j);
				const naturalFromOrder = order.reduce((acc, sid, idx) => {
					const sg = idx > 0 ? Math.max(0, Number(gapBeforeById?.get(sid) ?? gap) || 0) : 0;
					return acc + Math.max(0, Number(spanById.get(sid)) || 0) + sg;
				}, 0);
				const totalNaturalSpan = Math.max(0, Number(raw.totalNaturalSpan) || 0, naturalFromOrder);
				const ports = Array.isArray(raw.ports) ? raw.ports.filter((p) => p && p.portId) : [];
				laneInfoById.set(laneId, {
					laneId,
					order,
					spanById,
					gapBeforeById,
					stepIndexById,
					totalNaturalSpan,
					spawnParentLaneId: raw.spawnParentLaneId ? String(raw.spawnParentLaneId) : null,
					spawnParentStepId: raw.spawnParentStepId ? String(raw.spawnParentStepId) : null,
					spawnOriginOffset: Math.max(0, Number(raw.spawnOriginOffset) || 0),
					spawnClippedBefore: Boolean(raw.spawnClippedBefore),
					returnParentLaneId: raw.returnParentLaneId ? String(raw.returnParentLaneId) : null,
					returnParentStepId: raw.returnParentStepId ? String(raw.returnParentStepId) : null,
					ports
				});
			}
			const portMetaById = /* @__PURE__ */ new Map();
			const interiorPortsByLaneStep = /* @__PURE__ */ new Map();
			const unloadedPortsByLane = /* @__PURE__ */ new Map();
			for (const linfo of laneInfoById.values()) {
				if (linfo.spawnParentLaneId && linfo.spawnParentStepId) {
					const pLane = laneInfoById.get(linfo.spawnParentLaneId);
					if (pLane && pLane.stepIndexById.has(linfo.spawnParentStepId)) {
						linfo.validSpawnParent = true;
						spawnStepKeys.add(`${linfo.spawnParentLaneId}::${linfo.spawnParentStepId}`);
					}
				}
				if (linfo.returnParentLaneId && linfo.returnParentStepId) {
					const pLane = laneInfoById.get(linfo.returnParentLaneId);
					const sameSpawn = linfo.returnParentLaneId === linfo.spawnParentLaneId && linfo.returnParentStepId === linfo.spawnParentStepId;
					if (pLane && !sameSpawn && pLane.stepIndexById.has(linfo.returnParentStepId)) {
						if (pLane.stepIndexById.get(linfo.returnParentStepId) > (linfo.validSpawnParent && linfo.returnParentLaneId === linfo.spawnParentLaneId ? pLane.stepIndexById.get(linfo.spawnParentStepId) : -1)) {
							linfo.validReturnParent = true;
							const rk = `${linfo.returnParentLaneId}::${linfo.returnParentStepId}`;
							returnTargetStepClaims.set(rk, (returnTargetStepClaims.get(rk) || 0) + 1);
						}
					}
				}
				for (const p of linfo.ports) {
					const portId = String(p.portId);
					const stepId = p.stepId && linfo.stepIndexById.has(String(p.stepId)) ? String(p.stepId) : null;
					const side = p.side === "start" || p.side === "end" || p.side === "interior" ? p.side : "interior";
					if (stepId) {
						const span = Math.max(0, Number(linfo.spanById.get(stepId)) || 0);
						if (side === "start") portMetaById.set(portId, {
							portId,
							laneId: linfo.laneId,
							stepId,
							side: "start",
							vertex: ssNode(linfo.laneId, stepId),
							offsetInStep: 0
						});
						else if (side === "end") portMetaById.set(portId, {
							portId,
							laneId: linfo.laneId,
							stepId,
							side: "end",
							vertex: seNode(linfo.laneId, stepId),
							offsetInStep: span
						});
						else {
							const offset = Math.max(0, Math.min(span, Number(p.offsetInStep) || 0));
							const meta = {
								portId,
								laneId: linfo.laneId,
								stepId,
								side: "interior",
								vertex: pPortNode(portId),
								offsetInStep: offset
							};
							portMetaById.set(portId, meta);
							const sk = `${linfo.laneId}::${stepId}`;
							let list = interiorPortsByLaneStep.get(sk);
							if (!list) {
								list = [];
								interiorPortsByLaneStep.set(sk, list);
							}
							list.push(meta);
						}
					} else {
						const offset = Math.max(0, Math.min(linfo.totalNaturalSpan, Number(p.offsetInStep) || 0));
						const meta = {
							portId,
							laneId: linfo.laneId,
							stepId: null,
							side: "unloaded",
							vertex: pPortNode(portId),
							offsetInStep: offset
						};
						portMetaById.set(portId, meta);
						let list = unloadedPortsByLane.get(linfo.laneId);
						if (!list) {
							list = [];
							unloadedPortsByLane.set(linfo.laneId, list);
						}
						list.push(meta);
					}
				}
			}
			for (const list of interiorPortsByLaneStep.values()) list.sort((a, b) => a.offsetInStep - b.offsetInStep);
			for (const list of unloadedPortsByLane.values()) list.sort((a, b) => a.offsetInStep - b.offsetInStep);
			const validEdges = [];
			const senderStepClaims = /* @__PURE__ */ new Map();
			const receiverStepClaims = /* @__PURE__ */ new Map();
			for (let i = 0; i < edges.length; i++) {
				const e = edges[i];
				if (!e || !e.fromPortId || !e.toPortId) continue;
				const eid = e.id ? String(e.id) : `edge::${i}::${e.fromPortId}->${e.toPortId}`;
				const fromMeta = portMetaById.get(String(e.fromPortId));
				const toMeta = portMetaById.get(String(e.toPortId));
				if (!fromMeta || !toMeta || fromMeta.laneId === toMeta.laneId) {
					rejectedEdgeIds.add(eid);
					diagnostics.push({
						kind: "invalid-port",
						edgeId: eid
					});
					continue;
				}
				validEdges.push({
					id: eid,
					fromMeta,
					toMeta,
					alignable: e.alignable !== false
				});
				if (fromMeta.stepId) {
					const fk = `${fromMeta.laneId}::${fromMeta.stepId}`;
					senderStepClaims.set(fk, (senderStepClaims.get(fk) || 0) + 1);
				}
				if (toMeta.stepId) {
					const tk = `${toMeta.laneId}::${toMeta.stepId}`;
					receiverStepClaims.set(tk, (receiverStepClaims.get(tk) || 0) + 1);
				}
			}
			const buildGlobalGraph = (safeMode) => {
				const nodes = [];
				const adj = /* @__PURE__ */ new Map();
				const indeg = /* @__PURE__ */ new Map();
				const registerNode = (id) => {
					if (!indeg.has(id)) {
						indeg.set(id, 0);
						nodes.push(id);
					}
					return id;
				};
				const pushEdge = (u, v, w) => {
					if (safeMode) return addSafeEdge(adj, indeg, u, v, w);
					if (u === v) return false;
					addEdge(adj, indeg, u, v, w);
					return true;
				};
				for (const linfo of laneInfoById.values()) {
					const lid = linfo.laneId;
					const ls = registerNode(lsNode(lid));
					const le = registerNode(leNode(lid));
					if (linfo.order.length > 0) {
						for (let i = 0; i < linfo.order.length; i++) {
							const sid = linfo.order[i];
							const span = Math.max(0, Number(linfo.spanById.get(sid)) || 0);
							const ss = registerNode(ssNode(lid, sid));
							const se = registerNode(seNode(lid, sid));
							if (i === 0) addEdge(adj, indeg, ls, ss, 0);
							else {
								const sg = Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0);
								addEdge(adj, indeg, seNode(lid, linfo.order[i - 1]), ss, sg);
							}
							const iPorts = interiorPortsByLaneStep.get(`${lid}::${sid}`);
							if (!iPorts || iPorts.length === 0) addEdge(adj, indeg, ss, se, span);
							else {
								let prevV = ss;
								let prevOff = 0;
								for (let k = 0; k < iPorts.length; k++) {
									const pm = iPorts[k];
									const pv = registerNode(pm.vertex);
									addEdge(adj, indeg, prevV, pv, Math.max(0, pm.offsetInStep - prevOff));
									prevV = pv;
									prevOff = pm.offsetInStep;
								}
								addEdge(adj, indeg, prevV, se, Math.max(0, span - prevOff));
							}
						}
						addEdge(adj, indeg, seNode(lid, linfo.order[linfo.order.length - 1]), le, 0);
						if (linfo.totalNaturalSpan > 0) addEdge(adj, indeg, ls, le, linfo.totalNaturalSpan);
					} else {
						const uPorts = unloadedPortsByLane.get(lid);
						if (uPorts && uPorts.length > 0) {
							let prevV = ls;
							let prevOff = 0;
							for (let k = 0; k < uPorts.length; k++) {
								const pm = uPorts[k];
								const pv = registerNode(pm.vertex);
								addEdge(adj, indeg, prevV, pv, Math.max(0, pm.offsetInStep - prevOff));
								prevV = pv;
								prevOff = pm.offsetInStep;
							}
							addEdge(adj, indeg, prevV, le, Math.max(0, linfo.totalNaturalSpan - prevOff));
						} else addEdge(adj, indeg, ls, le, linfo.totalNaturalSpan);
					}
				}
				for (const linfo of laneInfoById.values()) if (linfo.validSpawnParent) addEdge(adj, indeg, seNode(linfo.spawnParentLaneId, linfo.spawnParentStepId), lsNode(linfo.laneId), 0);
				else if (linfo.spawnParentLaneId && laneInfoById.has(linfo.spawnParentLaneId)) addEdge(adj, indeg, lsNode(linfo.spawnParentLaneId), lsNode(linfo.laneId), linfo.spawnOriginOffset);
				const passAcceptedEdges = /* @__PURE__ */ new Set();
				const passRejectedEdges = /* @__PURE__ */ new Set();
				const passAcceptedReturns = /* @__PURE__ */ new Set();
				const passRejectedReturns = /* @__PURE__ */ new Set();
				const alignableEndToStart = [];
				const startPinnedVertices = /* @__PURE__ */ new Set();
				const insertReturnEdges = () => {
					for (const linfo of laneInfoById.values()) {
						if (!linfo.validReturnParent) continue;
						if (pushEdge(leNode(linfo.laneId), ssNode(linfo.returnParentLaneId, linfo.returnParentStepId), 0)) passAcceptedReturns.add(linfo.laneId);
						else passRejectedReturns.add(linfo.laneId);
					}
				};
				if (!safeMode) insertReturnEdges();
				for (let i = 0; i < validEdges.length; i++) {
					const e = validEdges[i];
					if (pushEdge(e.fromMeta.vertex, e.toMeta.vertex, 0)) {
						passAcceptedEdges.add(e.id);
						if (e.alignable && e.fromMeta.side === "end" && e.fromMeta.stepId && e.toMeta.side === "start" && e.toMeta.stepId) {
							const fk = `${e.fromMeta.laneId}::${e.fromMeta.stepId}`;
							const tk = `${e.toMeta.laneId}::${e.toMeta.stepId}`;
							if ((senderStepClaims.get(fk) || 0) === 1 && !spawnStepKeys.has(fk) && (receiverStepClaims.get(tk) || 0) === 1 && (returnTargetStepClaims.get(tk) || 0) === 0) {
								const fromLane = laneInfoById.get(e.fromMeta.laneId);
								const fSpan = Math.max(0, Number(fromLane?.spanById.get(e.fromMeta.stepId)) || 0);
								const fIdx = fromLane?.stepIndexById.get(e.fromMeta.stepId);
								startPinnedVertices.add(e.toMeta.vertex);
								alignableEndToStart.push({
									edgeId: e.id,
									senderLaneId: e.fromMeta.laneId,
									senderStepIdx: fIdx != null ? fIdx : -1,
									senderStartV: ssNode(e.fromMeta.laneId, e.fromMeta.stepId),
									senderEndV: seNode(e.fromMeta.laneId, e.fromMeta.stepId),
									senderSpan: fSpan,
									receiverStartV: e.toMeta.vertex
								});
							}
						}
					} else passRejectedEdges.add(e.id);
				}
				if (safeMode) insertReturnEdges();
				return {
					nodes,
					adj,
					indeg,
					passAcceptedEdges,
					passRejectedEdges,
					passAcceptedReturns,
					passRejectedReturns,
					alignableEndToStart,
					startPinnedVertices
				};
			};
			let built = buildGlobalGraph(false);
			let topo = runTopoLongestPath(built.nodes, built.adj, built.indeg);
			if (!topo.complete) {
				diagnostics.push({
					kind: "cycle-detected",
					fallback: "safe-mode"
				});
				built = buildGlobalGraph(true);
				topo = runTopoLongestPath(built.nodes, built.adj, built.indeg);
			}
			const { adj, passAcceptedEdges, passRejectedEdges, passAcceptedReturns, passRejectedReturns, alignableEndToStart, startPinnedVertices } = built;
			for (const id of passAcceptedEdges) acceptedEdgeIds.add(id);
			for (const id of passRejectedEdges) {
				rejectedEdgeIds.add(id);
				diagnostics.push({
					kind: "edge-rejected-cycle",
					edgeId: id
				});
			}
			for (const lid of passAcceptedReturns) acceptedReturnLaneIds.add(lid);
			for (const lid of passRejectedReturns) {
				rejectedReturnLaneIds.add(lid);
				diagnostics.push({
					kind: "return-rejected-cycle",
					laneId: lid
				});
			}
			const { dist } = topo;
			const computeSuffixPush = (linfo, startIdx, desiredDelta) => {
				const pushMap = /* @__PURE__ */ new Map();
				if (!linfo || startIdx < 0 || desiredDelta <= 0) return pushMap;
				const lid = linfo.laneId;
				let prevShiftedEnd = null;
				for (let j = startIdx; j < linfo.order.length; j++) {
					const sid = linfo.order[j];
					const ssV = ssNode(lid, sid);
					const seV = seNode(lid, sid);
					const curStart = dist.get(ssV);
					const curEnd = dist.get(seV);
					if (curStart == null || curEnd == null) break;
					let deltaJ;
					if (j === startIdx) deltaJ = desiredDelta;
					else {
						const sg = Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0);
						const neededStart = prevShiftedEnd + sg;
						deltaJ = Math.max(0, neededStart - curStart);
					}
					if (deltaJ <= 0) break;
					pushMap.set(ssV, deltaJ);
					pushMap.set(seV, deltaJ);
					const iPorts = interiorPortsByLaneStep.get(`${lid}::${sid}`);
					if (iPorts) for (let k = 0; k < iPorts.length; k++) pushMap.set(iPorts[k].vertex, deltaJ);
					prevShiftedEnd = curEnd + deltaJ;
				}
				if (prevShiftedEnd != null) {
					const leV = leNode(lid);
					const curLe = dist.get(leV);
					if (curLe != null && prevShiftedEnd > curLe) pushMap.set(leV, prevShiftedEnd - curLe);
				}
				return pushMap;
			};
			for (let i = alignableEndToStart.length - 1; i >= 0; i--) {
				const item = alignableEndToStart[i];
				if (startPinnedVertices.has(item.senderStartV)) continue;
				const linfo = laneInfoById.get(item.senderLaneId);
				const recvX = dist.get(item.receiverStartV);
				const sendStartX = dist.get(item.senderStartV);
				const sendEndX = dist.get(item.senderEndV);
				if (!linfo || recvX == null || sendStartX == null || sendEndX == null) continue;
				let desiredDelta = recvX - sendEndX;
				if (desiredDelta <= 0) continue;
				let pushMap = computeSuffixPush(linfo, item.senderStepIdx, desiredDelta);
				let maxOverflow = 0;
				for (const [u, dU] of pushMap.entries()) {
					const curU = dist.get(u);
					const outEdges = adj.get(u);
					if (curU == null || !outEdges) continue;
					for (let k = 0; k < outEdges.length; k++) {
						const toV = outEdges[k].to;
						if (pushMap.has(toV)) continue;
						const curTo = dist.get(toV);
						if (curTo == null) continue;
						const overflow = curU + dU - (curTo - outEdges[k].weight);
						if (overflow > maxOverflow) maxOverflow = overflow;
					}
				}
				if (maxOverflow > 0) {
					desiredDelta = Math.max(0, desiredDelta - maxOverflow);
					pushMap = desiredDelta > 0 ? computeSuffixPush(linfo, item.senderStepIdx, desiredDelta) : /* @__PURE__ */ new Map();
				}
				if (pushMap.size > 0) for (const [u, dU] of pushMap.entries()) dist.set(u, (dist.get(u) || 0) + dU);
			}
			for (const linfo of laneInfoById.values()) {
				const lid = linfo.laneId;
				const origin = Math.round(dist.get(lsNode(lid)) || 0);
				const end = Math.round(dist.get(leNode(lid)) || origin);
				laneOriginById.set(lid, origin);
				laneEndById.set(lid, end);
				const wg = /* @__PURE__ */ new Map();
				const sc = /* @__PURE__ */ new Map();
				let prevEnd = null;
				let prevWorkEnd = null;
				for (let i = 0; i < linfo.order.length; i++) {
					const sid = linfo.order[i];
					const workSpan = Math.max(0, Number(linfo.spanById.get(sid)) || 0);
					const sg = i > 0 ? Math.max(0, Number(linfo.gapBeforeById?.get(sid) ?? gap) || 0) : 0;
					const rawStart = Math.round(dist.get(ssNode(lid, sid)) || origin);
					const rawEnd = Math.round(dist.get(seNode(lid, sid)) || rawStart + workSpan);
					const minStart = prevEnd == null ? origin : prevEnd + sg;
					const start = Math.max(minStart, rawStart);
					const finalEnd = Math.max(start + workSpan, rawEnd);
					const renderMinStart = prevWorkEnd == null ? origin : prevWorkEnd + sg;
					const extraGap = Math.max(0, start - renderMinStart);
					if (extraGap > 0) wg.set(sid, extraGap);
					const slack = Math.max(0, finalEnd - start - workSpan);
					sc.set(sid, {
						start,
						end: finalEnd,
						workSpan,
						slack
					});
					prevEnd = finalEnd;
					prevWorkEnd = start + workSpan;
				}
				if (wg.size > 0) waitGapsByLaneId.set(lid, wg);
				stepCoordsByLaneId.set(lid, sc);
			}
			for (const [pid, meta] of portMetaById.entries()) {
				const coord = dist.get(meta.vertex);
				if (coord != null) portCoordById.set(pid, Math.round(coord));
			}
			return {
				waitGapsByLaneId,
				stepCoordsByLaneId,
				portCoordById,
				laneOriginById,
				laneEndById,
				acceptedEdgeIds,
				rejectedEdgeIds,
				acceptedReturnLaneIds,
				rejectedReturnLaneIds,
				diagnostics
			};
		}
		// src/client/viewport-overlay.js
		function normalizeShortText(raw, maxLen = 40) {
			return String(raw || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, maxLen);
		}
		function getPlacementId(p) {
			if (!p) return "";
			return String(p.id || p.placementId || "");
		}
		/**
		* Build an O(1) lookup index for all context/container nodes of `activeSid`.
		* Computed ONCE per structural layout revision.
		* Non-frozen nodes take precedence; frozen nodes remain indexed as fallback so
		* expanded frozen segments still project into the unified viewport band.
		*/
		function buildOccurrenceIndex(layoutNodes, activeSid, direction = "lr") {
			const isTB = direction === "tb";
			const byPlacementId = /* @__PURE__ */ new Map();
			const byOccKey = /* @__PURE__ */ new Map();
			const byOwnerAndNodeId = /* @__PURE__ */ new Map();
			const byOwnerAndSlot = /* @__PURE__ */ new Map();
			const childrenByOwnerPid = /* @__PURE__ */ new Map();
			const byNodeId = /* @__PURE__ */ new Map();
			const byMessageId = /* @__PURE__ */ new Map();
			const byCallId = /* @__PURE__ */ new Map();
			const byGroupKey = /* @__PURE__ */ new Map();
			const byTurn = /* @__PURE__ */ new Map();
			const byId = /* @__PURE__ */ new Map();
			const normHayById = /* @__PURE__ */ new Map();
			const laneKeyByNodeId = /* @__PURE__ */ new Map();
			const laneEnvelopeByKey = /* @__PURE__ */ new Map();
			const nodes = [];
			if (!Array.isArray(layoutNodes) || !activeSid) return {
				activeSid: activeSid || "",
				direction,
				nodes,
				byId,
				byPlacementId,
				byOccKey,
				byOwnerAndNodeId,
				byOwnerAndSlot,
				childrenByOwnerPid,
				byNodeId,
				byMessageId,
				byCallId,
				byGroupKey,
				byTurn,
				normHayById,
				laneKeyByNodeId,
				laneEnvelopeByKey,
				geometryHash: "0"
			};
			const addToMulti = (map, key, node) => {
				if (!key) return;
				const k = String(key);
				let arr = map.get(k);
				if (!arr) {
					arr = [];
					map.set(k, arr);
				}
				arr.push(node);
			};
			const setPreferActive = (map, key, node) => {
				if (!key) return;
				const k = String(key);
				const prev = map.get(k);
				if (!prev || prev.isFrozen && !node.isFrozen) map.set(k, node);
			};
			for (let i = 0; i < layoutNodes.length; i++) {
				const n = layoutNodes[i];
				if (!n || n.sessionId !== activeSid) continue;
				if (n.kind !== "context" && n.kind !== "container-child" && n.kind !== "context-run") continue;
				nodes.push(n);
				byId.set(n.id, n);
				const railCoord = isTB ? Math.round((n.railX ?? n.x) / 6) * 6 : Math.round((n.railY ?? n.y) / 6) * 6;
				const laneKey = `${n.sessionId || ""}::${n.isFrozen ? "frozen" : "main"}::${railCoord}`;
				laneKeyByNodeId.set(n.id, laneKey);
				let env = laneEnvelopeByKey.get(laneKey);
				if (!env) {
					env = {
						minCross: Infinity,
						maxCross: -Infinity,
						anyNonOmitted: false,
						allMinCross: Infinity,
						allMaxCross: -Infinity
					};
					laneEnvelopeByKey.set(laneKey, env);
				}
				const cMin = isTB ? n.x - n.w / 2 : n.y - n.h / 2;
				const cMax = isTB ? n.x + n.w / 2 : n.y + n.h / 2;
				if (cMin < env.allMinCross) env.allMinCross = cMin;
				if (cMax > env.allMaxCross) env.allMaxCross = cMax;
				if (!n.isOmitted) {
					env.anyNonOmitted = true;
					if (cMin < env.minCross) env.minCross = cMin;
					if (cMax > env.maxCross) env.maxCross = cMax;
				}
				const p = n.placement || n.childItem || n.item || null;
				const isContainerChild = n.kind === "container-child";
				const ownPid = n.placementId || (!isContainerChild ? getPlacementId(p) : "");
				const ownerPid = String(n.ownerPlacementId || "");
				if (ownPid && (!isContainerChild || ownPid !== ownerPid)) setPreferActive(byPlacementId, ownPid, n);
				setPreferActive(byOccKey, n.occurrenceKey || p?.occurrenceKey || p?.key || "", n);
				const chatNodeKey = p?.chatNodeKey || n.chatNodeKey || "";
				if (chatNodeKey) {
					setPreferActive(byOccKey, chatNodeKey, n);
					setPreferActive(byMessageId, chatNodeKey, n);
				}
				if (isContainerChild && ownerPid) {
					addToMulti(childrenByOwnerPid, ownerPid, n);
					if (Array.isArray(n.slotPath) && n.slotPath.length > 0) {
						setPreferActive(byOccKey, `p:${ownerPid}/${n.slotPath.map((s) => `c:${s}`).join("/")}`, n);
						const lastSlot = String(n.slotPath[n.slotPath.length - 1] || "");
						if (lastSlot) setPreferActive(byOwnerAndSlot, `${ownerPid}::${lastSlot}`, n);
					}
					const itemSlotId = p?.slotId ? String(p.slotId) : "";
					if (itemSlotId) setPreferActive(byOwnerAndSlot, `${ownerPid}::${itemSlotId}`, n);
				}
				const nodeId = p?.nodeId || n.nodeId || "";
				setPreferActive(byNodeId, nodeId, n);
				if (isContainerChild && ownerPid && nodeId) setPreferActive(byOwnerAndNodeId, `${ownerPid}::${nodeId}`, n);
				setPreferActive(byMessageId, p?.messageId || n.messageId || "", n);
				setPreferActive(byCallId, p?.callId || n.callId || "", n);
				if (Array.isArray(p?.callIds)) for (const cid of p.callIds) setPreferActive(byCallId, cid, n);
				if (Array.isArray(p?.containerChildren)) for (const ch of p.containerChildren) setPreferActive(byCallId, ch?.callId, n);
				setPreferActive(byGroupKey, p?.groupKey || n.groupKey || "", n);
				if (ownPid && String(ownPid).startsWith("dom_grp_")) setPreferActive(byGroupKey, String(ownPid).slice(8), n);
				const turn = Number(p?.turn ?? n.turn ?? 0);
				if (turn > 0) addToMulti(byTurn, turn, n);
				const normHay = normalizeShortText(`${n.title || ""} ${p?.title || ""} ${p?.summary || ""} ${n.preview || ""}`, 140);
				if (normHay.length >= 6) normHayById.set(n.id, normHay);
			}
			for (const kids of childrenByOwnerPid.values()) kids.sort((a, b) => {
				return (isTB ? a.y - a.h / 2 : a.x - a.w / 2) - (isTB ? b.y - b.h / 2 : b.x - b.w / 2);
			});
			for (const env of laneEnvelopeByKey.values()) if (!env.anyNonOmitted) {
				env.minCross = env.allMinCross;
				env.maxCross = env.allMaxCross;
			}
			let gHash = 2166136261;
			const mixInt = (v) => {
				gHash ^= v | 0;
				gHash = Math.imul(gHash, 16777619);
			};
			const mixStr = (s) => {
				for (let k = 0; k < s.length; k++) {
					gHash ^= s.charCodeAt(k);
					gHash = Math.imul(gHash, 16777619);
				}
			};
			for (let i = 0; i < nodes.length; i++) {
				const n = nodes[i];
				mixStr(String(n.id || ""));
				mixInt(Math.round((Number(n.x) || 0) * 2));
				mixInt(Math.round((Number(n.y) || 0) * 2));
				mixInt(Math.round((Number(n.w) || 0) * 2));
				mixInt(Math.round((Number(n.h) || 0) * 2));
				mixInt(Math.round((Number(isTB ? n.railX ?? n.x : n.railY ?? n.y) || 0) * 2));
			}
			return {
				activeSid,
				direction,
				nodes,
				byId,
				byPlacementId,
				byOccKey,
				byOwnerAndNodeId,
				byOwnerAndSlot,
				childrenByOwnerPid,
				byNodeId,
				byMessageId,
				byCallId,
				byGroupKey,
				byTurn,
				normHayById,
				laneKeyByNodeId,
				laneEnvelopeByKey,
				geometryHash: `${nodes.length}:${(gHash >>> 0).toString(36)}`
			};
		}
		/**
		* Build a complete viewport geometry identity key combining direction, height/scale mode,
		* item gap, active rail window slice, and per-node layout geometry fingerprint.
		*/
		function buildViewportGeometryKey({ direction = "lr", tokenHeightCfg = null, itemGap = 1, windowVersion = "u", occIndex = null } = {}) {
			return `${direction}|${tokenHeightCfg?.enabled ? `${tokenHeightCfg.mode}:${tokenHeightCfg.scale}` : "off"}|g${itemGap}|${windowVersion}|${occIndex?.geometryHash || "0"}`;
		}
		/**
		* O(1) resolution of a chat DOM descriptor to its structural layout node.
		*/
		function resolveDescriptorNode(desc, occIndex) {
			if (!desc || !occIndex || occIndex.nodes.length === 0) return null;
			const occ = String(desc.occurrenceKey || "").trim();
			const isNestedOcc = occ.includes("/");
			if (occ) {
				const hit = occIndex.byOccKey.get(occ);
				if (hit) return hit;
			}
			if (desc.chatNodeKey) {
				const ck = String(desc.chatNodeKey);
				const hit = occIndex.byOccKey.get(ck) || occIndex.byMessageId.get(ck);
				if (hit) return hit;
			}
			const ownerPid = String(desc.placementId || (occ.startsWith("p:") ? occ.slice(2).split("/")[0] : "") || "").trim();
			if (ownerPid) {
				if (desc.nodeId && occIndex.byOwnerAndNodeId) {
					const hit = occIndex.byOwnerAndNodeId.get(`${ownerPid}::${String(desc.nodeId)}`);
					if (hit) return hit;
				}
				if (isNestedOcc) {
					const lastSeg = occ.slice(occ.lastIndexOf("/") + 1);
					const colonIdx = lastSeg.indexOf(":");
					const suffix = colonIdx >= 0 ? lastSeg.slice(colonIdx + 1) : lastSeg;
					if (suffix) {
						const bySlot = occIndex.byOwnerAndSlot?.get(`${ownerPid}::${suffix}`);
						if (bySlot) return bySlot;
						const byNode = occIndex.byOwnerAndNodeId?.get(`${ownerPid}::${suffix}`);
						if (byNode) return byNode;
					}
				}
			}
			if (desc.callId) {
				const hit = occIndex.byCallId.get(String(desc.callId));
				if (hit) return hit;
			}
			if (desc.messageId) {
				const hit = occIndex.byMessageId.get(String(desc.messageId));
				if (hit) return hit;
			}
			if (isNestedOcc && desc.nodeId) {
				const hit = occIndex.byNodeId.get(String(desc.nodeId));
				if (hit) return hit;
			}
			if (desc.placementId) {
				const hit = occIndex.byPlacementId.get(String(desc.placementId));
				if (hit) return hit;
			}
			if (!isNestedOcc && desc.nodeId) {
				const hit = occIndex.byNodeId.get(String(desc.nodeId));
				if (hit) return hit;
			}
			if (desc.groupKey) {
				const hit = occIndex.byGroupKey.get(String(desc.groupKey)) || occIndex.byPlacementId.get(`dom_grp_${desc.groupKey}`);
				if (hit) return hit;
			}
			const turn = Number(desc.turn || 0);
			if (turn > 0) {
				const turnNodes = occIndex.byTurn.get(String(turn));
				if (turnNodes && turnNodes.length > 0) {
					const kind = String(desc.kind || "").toLowerCase();
					const rawNeedle = desc.normalizedText || desc.text || desc.textSnippet || "";
					const needle = rawNeedle ? normalizeShortText(rawNeedle, 28) : "";
					if (needle.length >= 4) {
						let bestTextHit = null;
						for (let i = 0; i < turnNodes.length; i++) {
							const n = turnNodes[i];
							const hay = occIndex.normHayById?.get(n.id) || normalizeShortText(n.placement?.title || n.title || n.preview || "", 80);
							if (!hay || !hay.includes(needle) && !needle.includes(hay)) continue;
							if (kind && String(n.placement?.kind || "").toLowerCase() === kind) return n;
							if (!bestTextHit) bestTextHit = n;
						}
						if (bestTextHit) return bestTextHit;
					}
					const pickByTurnProgress = (pool) => {
						if (!pool || pool.length === 0) return null;
						if (pool.length === 1) return pool[0];
						const tIdx = Number(desc.turnIndex);
						const tCnt = Number(desc.turnCount);
						if (Number.isFinite(tIdx) && Number.isFinite(tCnt) && tCnt > 1 && tIdx >= 0) {
							const ratio = Math.max(0, Math.min(1, tIdx / (tCnt - 1)));
							return pool[Math.round(ratio * (pool.length - 1))];
						}
						return pool[0];
					};
					if (kind) {
						const exactMatches = turnNodes.filter((n) => String(n.placement?.kind || "").toLowerCase() === kind);
						if (exactMatches.length > 0) return pickByTurnProgress(exactMatches);
						if (kind === "auto-group" || kind === "tool-pair" || kind === "container" || kind === "tool" || kind === "tool-call" || kind === "tool-result" || kind === "thinking" || kind === "reasoning" || kind === "context" || kind === "system") {
							const gMatches = turnNodes.filter((n) => {
								const pk = String(n.placement?.kind || n.kind || "").toLowerCase();
								return pk === "auto-group" || pk === "container" || Boolean(n.isContainer) || Boolean(n.isGroup);
							});
							if (gMatches.length > 0) return pickByTurnProgress(gMatches);
							const procMatches = turnNodes.filter((n) => {
								return String(n.placement?.kind || n.kind || "").toLowerCase() !== "user";
							});
							if (procMatches.length > 0) return pickByTurnProgress(procMatches);
						}
						if (kind === "assistant") return turnNodes[turnNodes.length - 1];
					}
					if (!kind || kind === "context" || kind === "system") return pickByTurnProgress(turnNodes);
				}
			}
			const needle = normalizeShortText(desc.normalizedText || desc.text || desc.textSnippet || "", 18);
			if (needle.length >= 6 && occIndex.normHayById && occIndex.normHayById.size > 0) for (let i = occIndex.nodes.length - 1; i >= 0; i--) {
				const n = occIndex.nodes[i];
				if (n.isFrozen) continue;
				const hay = occIndex.normHayById.get(n.id);
				if (hay && hay.includes(needle)) return n;
			}
			return null;
		}
		function resolveDescriptorWindowIndex(desc, plan, occIndex) {
			if (!desc || !plan) return null;
			const idxMap = plan.placementIndexById;
			if (idxMap instanceof Map) {
				if (desc.placementId && idxMap.has(String(desc.placementId))) return idxMap.get(String(desc.placementId));
				if (desc.groupKey && idxMap.has(`dom_grp_${desc.groupKey}`)) return idxMap.get(`dom_grp_${desc.groupKey}`);
			}
			const node = occIndex ? resolveDescriptorNode(desc, occIndex) : null;
			if (node && idxMap instanceof Map) {
				const pid = node.placementId || node.ownerPlacementId || getPlacementId(node.placement);
				if (pid && idxMap.has(String(pid))) return idxMap.get(String(pid));
			}
			return null;
		}
		function rangeSpanPx(prefixSums, startIdx, endIdx) {
			if (!prefixSums || !Array.isArray(prefixSums.fullStart) || !Array.isArray(prefixSums.fullEnd)) return Math.max(0, endIdx - startIdx) * 14;
			const len = prefixSums.fullStart.length;
			if (len === 0 || endIdx <= startIdx) return 0;
			const lo = Math.max(0, Math.min(len - 1, startIdx));
			const hi = Math.max(lo, Math.min(len - 1, endIdx - 1));
			return Math.max(0, (prefixSums.fullEnd[hi] || 0) - (prefixSums.fullStart[lo] || 0));
		}
		/**
		* Pure O(visible) check deciding whether the rail virtual window needs to shift.
		* Holds steady inside the safe inner margin (zero layout recomputation on normal
		* scroll/mousemove), and proactively shifts when visible items enter the edge
		* margin or leave the active window slice so the Window Coverage Box never clips.
		*/
		function computeRailWindowShiftKey({ visibleItems = [], anchorItem = null, occIndex = null, projectionPlans = [], activeSid = "" } = {}) {
			if (!activeSid || !Array.isArray(projectionPlans) || projectionPlans.length === 0) return "unwindowed";
			const activePlan = projectionPlans.find((p) => p && p.sessionId === activeSid && p.isWindowed && !p.isExpandedAll);
			if (!activePlan) return "unwindowed";
			const winStart = Number(activePlan.windowStart) || 0;
			const winEnd = Number(activePlan.windowEnd) || winStart;
			const total = Number(activePlan.fullAtomsCount) || winEnd;
			const visiblePx = Number(activePlan.visiblePx) || 400;
			const edgeMarginPx = Math.min(56, Math.max(16, Math.round(visiblePx * .14)));
			const prefixSums = activePlan.prefixSums || null;
			const emitShift = () => {
				const target = anchorItem || visibleItems[0] || null;
				if (!target) return `hold::${winStart}`;
				const targetKey = target.placementId || target.occurrenceKey || target.nodeId || target.callId || target.groupKey || (target.turn ? `t:${target.turn}:${target.kind || ""}` : "");
				return targetKey ? `shift::${activeSid}::${targetKey}` : `hold::${winStart}`;
			};
			let minIdx = Infinity;
			let maxIdx = -Infinity;
			let anyResolvedInPlan = false;
			let anyMissingFromWindow = false;
			const checkItem = (it) => {
				if (!it) return;
				const idx = resolveDescriptorWindowIndex(it, activePlan, occIndex);
				if (idx != null) {
					anyResolvedInPlan = true;
					if (idx < minIdx) minIdx = idx;
					if (idx > maxIdx) maxIdx = idx;
					if (idx < winStart || idx >= winEnd) anyMissingFromWindow = true;
				} else if (occIndex && occIndex.nodes.length > 0 && !resolveDescriptorNode(it, occIndex)) anyMissingFromWindow = true;
			};
			checkItem(anchorItem);
			for (let i = 0; i < visibleItems.length; i++) checkItem(visibleItems[i]);
			if (anyMissingFromWindow) return emitShift();
			if (anyResolvedInPlan && Number.isFinite(minIdx) && Number.isFinite(maxIdx)) {
				if (!(rangeSpanPx(prefixSums, minIdx, maxIdx + 1) > Math.max(24, visiblePx - edgeMarginPx * 2.2))) {
					const nearLeftEdge = winStart > 0 && rangeSpanPx(prefixSums, winStart, minIdx) < edgeMarginPx;
					const nearRightEdge = winEnd < total && rangeSpanPx(prefixSums, maxIdx + 1, winEnd) < edgeMarginPx;
					if (nearLeftEdge || nearRightEdge) return emitShift();
				}
				return `hold::${winStart}`;
			}
			if (occIndex && occIndex.nodes.length > 0) {
				if (anchorItem ? resolveDescriptorNode(anchorItem, occIndex) : null) return `hold::${winStart}`;
				for (let i = 0; i < visibleItems.length; i++) if (resolveDescriptorNode(visibleItems[i], occIndex)) return `hold::${winStart}`;
			}
			return emitShift();
		}
		function getNodeFlowBounds(node, isTB) {
			const start = isTB ? node.y - node.h / 2 : node.x - node.w / 2;
			const span = Math.max(.5, isTB ? node.h : node.w);
			const crossCenter = isTB ? node.x : node.y;
			const crossSpan = Math.max(2, isTB ? node.w : node.h);
			return {
				start,
				end: start + span,
				span,
				crossCenter,
				crossSpan
			};
		}
		/**
		* Project a chat `pointerClientY` onto a single band's DOM-mapped entries.
		* ALWAYS computes fraction from `(py - domTop) / (domBottom - domTop)` — NEVER
		* reads `item.pointerFrac` (which carries readingCenter in production).
		*/
		function projectPointerOntoBand(band, py, viewBounds = null) {
			const segs = (Array.isArray(band.domSegments) && band.domSegments.length > 0 ? band.domSegments : band.entries).filter((e) => e.domTop != null && e.domBottom != null && e.domBottom > e.domTop).sort((a, b) => a.domTop - b.domTop || a.domBottom - a.domTop - (b.domBottom - b.domTop));
			if (segs.length === 0) return null;
			let bestHit = null;
			for (let i = 0; i < segs.length; i++) {
				const e = segs[i];
				if (py >= e.domTop && py <= e.domBottom) {
					const h = e.domBottom - e.domTop;
					if (!bestHit || h < bestHit.h) bestHit = {
						e,
						h
					};
				}
			}
			if (bestHit) {
				const e = bestHit.e;
				const fullSpan = Math.max(1, e.domBottom - e.domTop);
				const frac = Math.max(0, Math.min(1, (py - e.domTop) / fullSpan));
				const mapStart = Number.isFinite(e.fullFlowStart) ? e.fullFlowStart : e.nb.start;
				return {
					exact: true,
					distance: 0,
					flowCoord: mapStart + ((Number.isFinite(e.fullFlowEnd) ? e.fullFlowEnd : e.nb.start + e.nb.span) - mapStart) * frac,
					targetNodeId: e.node.id
				};
			}
			for (let i = 0; i < segs.length - 1; i++) {
				const a = segs[i];
				const b = segs[i + 1];
				if (py > a.domBottom && py < b.domTop) {
					const gapH = Math.max(1, b.domTop - a.domBottom);
					const t = (py - a.domBottom) / gapH;
					const aEnd = Number.isFinite(a.fullFlowEnd) ? a.fullFlowEnd : a.segEnd;
					const bStart = Number.isFinite(b.fullFlowStart) ? b.fullFlowStart : b.segStart;
					return {
						exact: false,
						inGap: true,
						distance: Math.min(py - a.domBottom, b.domTop - py),
						flowCoord: aEnd + (bStart - aEnd) * t,
						targetNodeId: t < .5 ? a.node.id : b.node.id
					};
				}
			}
			if (py < segs[0].domTop) {
				const first = segs[0];
				const topEdge = viewBounds && Number.isFinite(viewBounds.top) ? viewBounds.top : first.domTop;
				const leadSpan = first.domTop - topEdge;
				const firstFlowStart = Number.isFinite(first.fullFlowStart) ? first.fullFlowStart : first.segStart;
				const coord = leadSpan > 4 ? band.flowStart + (firstFlowStart - band.flowStart) * Math.max(0, Math.min(1, (py - topEdge) / leadSpan)) : band.flowStart;
				return {
					exact: false,
					inGap: false,
					distance: first.domTop - py,
					flowCoord: coord,
					targetNodeId: first.node.id
				};
			}
			const last = segs[segs.length - 1];
			const trailSpan = (viewBounds && Number.isFinite(viewBounds.bottom) ? viewBounds.bottom : last.domBottom) - last.domBottom;
			const lastFlowEnd = Number.isFinite(last.fullFlowEnd) ? last.fullFlowEnd : last.segEnd;
			const coord = trailSpan > 4 ? lastFlowEnd + (band.flowEnd - lastFlowEnd) * Math.max(0, Math.min(1, (py - last.domBottom) / trailSpan)) : band.flowEnd;
			return {
				exact: false,
				inGap: false,
				distance: py - last.domBottom,
				flowCoord: coord,
				targetNodeId: last.node.id
			};
		}
		/**
		* Compute unified Window Coverage Band(s) + Exact Proportional Mouse Pointer Triangle
		* from the SAME set of visible chat descriptors and the SAME `occIndex`.
		*/
		function computeSyncedViewportOverlay({ visibleItems = [], anchorItem = null, pointerClientY = null, viewBounds = null, occIndex = null, direction = "lr", barThickness = 18 } = {}) {
			const isTB = direction === "tb";
			if (!occIndex || occIndex.nodes.length === 0 || !Array.isArray(visibleItems) || visibleItems.length === 0) return {
				bands: [],
				pointer: null,
				matchedEntries: []
			};
			const matchedEntries = [];
			const rawDomSegments = [];
			const seenNodeRange = /* @__PURE__ */ new Map();
			const pushMatchedSegment = (node, it, sFrac, eFrac, domTopOverride = null, domBottomOverride = null, fullFlowStartOverride = null, fullFlowEndOverride = null) => {
				const clampedS = Math.max(0, Math.min(1, sFrac));
				const clampedE = Math.max(clampedS, Math.min(1, eFrac));
				const nb = getNodeFlowBounds(node, isTB);
				const segStart = nb.start + nb.span * clampedS;
				const segEnd = Math.max(segStart + 1, nb.start + nb.span * clampedE);
				const dTop = domTopOverride != null ? domTopOverride : it.domTop != null && Number.isFinite(Number(it.domTop)) ? Number(it.domTop) : null;
				const dBot = domBottomOverride != null ? domBottomOverride : it.domBottom != null && Number.isFinite(Number(it.domBottom)) ? Number(it.domBottom) : null;
				if (dTop != null && dBot != null && dBot > dTop) rawDomSegments.push({
					node,
					nb,
					domTop: dTop,
					domBottom: dBot,
					segStart,
					segEnd,
					fullFlowStart: Number.isFinite(fullFlowStartOverride) ? fullFlowStartOverride : nb.start,
					fullFlowEnd: Number.isFinite(fullFlowEndOverride) ? fullFlowEndOverride : nb.end
				});
				const prev = seenNodeRange.get(node.id);
				if (prev) {
					prev.startFrac = Math.min(prev.startFrac, clampedS);
					prev.endFrac = Math.max(prev.endFrac, clampedE);
					prev.segStart = Math.min(prev.segStart, segStart);
					prev.segEnd = Math.max(prev.segEnd, segEnd);
					if (dTop != null) prev.domTop = prev.domTop == null ? dTop : Math.min(prev.domTop, dTop);
					if (dBot != null) prev.domBottom = prev.domBottom == null ? dBot : Math.max(prev.domBottom, dBot);
				} else {
					const entry = {
						node,
						item: it,
						nb,
						startFrac: clampedS,
						endFrac: clampedE,
						segStart,
						segEnd,
						domTop: dTop,
						domBottom: dBot
					};
					seenNodeRange.set(node.id, entry);
					matchedEntries.push(entry);
				}
			};
			for (let i = 0; i < visibleItems.length; i++) {
				const it = visibleItems[i];
				if (!it) continue;
				let sFrac = Math.max(0, Math.min(1, Number.isFinite(Number(it.startFrac)) ? Number(it.startFrac) : 0));
				let eFrac = Math.max(sFrac, Math.min(1, Number.isFinite(Number(it.endFrac)) ? Number(it.endFrac) : 1));
				const node = resolveDescriptorNode(it, occIndex);
				if (!node) {
					const pid = String(it.placementId || "");
					const expandedKids = pid && occIndex.childrenByOwnerPid ? occIndex.childrenByOwnerPid.get(pid) : null;
					if (expandedKids && expandedKids.length > 0 && !String(it.occurrenceKey || "").includes("/")) {
						const activeKids = expandedKids.filter((k) => !k.isFrozen);
						const pool = activeKids.length > 0 ? activeKids : expandedKids;
						const firstNb = getNodeFlowBounds(pool[0], isTB);
						const lastNb = getNodeFlowBounds(pool[pool.length - 1], isTB);
						const totalSpan = Math.max(1, lastNb.end - firstNb.start);
						const projStart = firstNb.start + totalSpan * sFrac;
						const projEnd = Math.max(projStart + 1, firstNb.start + totalSpan * eFrac);
						let anyHit = false;
						for (let k = 0; k < pool.length; k++) {
							const kn = pool[k];
							const knb = getNodeFlowBounds(kn, isTB);
							const oStart = Math.max(projStart, knb.start);
							const oEnd = Math.min(projEnd, knb.end);
							if (oEnd > oStart) {
								anyHit = true;
								pushMatchedSegment(kn, it, (oStart - knb.start) / knb.span, (oEnd - knb.start) / knb.span);
							}
						}
						if (!anyHit) pushMatchedSegment(sFrac >= .5 ? pool[pool.length - 1] : pool[0], it, sFrac >= .5 ? .95 : 0, sFrac >= .5 ? 1 : .05);
					}
					continue;
				}
				if (node.kind === "context" && String(it.occurrenceKey || "").includes("/") && it.parentPlacementId && String(it.parentPlacementId) === String(node.placementId || getPlacementId(node.placement)) && Number.isFinite(Number(it.parentStartFrac)) && Number.isFinite(Number(it.parentEndFrac))) {
					const pTop = Number(it.parentDomTop);
					const pBot = Number(it.parentDomBottom);
					const dTop = Number(it.domTop);
					const dBot = Number(it.domBottom);
					const nb = getNodeFlowBounds(node, isTB);
					const pS = Math.max(0, Math.min(1, Number(it.parentStartFrac)));
					const pE = Math.max(pS, Math.min(1, Number(it.parentEndFrac)));
					if (Number.isFinite(pTop) && Number.isFinite(pBot) && pBot > pTop && Number.isFinite(dTop) && Number.isFinite(dBot) && dBot > dTop) {
						const pSpan = pBot - pTop;
						const localStart = Math.max(0, Math.min(1, (dTop - pTop) / pSpan));
						const localEnd = Math.max(localStart, Math.min(1, (dBot - pTop) / pSpan));
						pushMatchedSegment(node, it, pS, pE, dTop, dBot, nb.start + nb.span * localStart, nb.start + nb.span * localEnd);
					} else pushMatchedSegment(node, it, pS, pE, Number.isFinite(pTop) ? pTop : null, Number.isFinite(pBot) ? pBot : null);
					continue;
				}
				const hasExactDirectIdentity = Boolean(it.placementId && occIndex.byPlacementId?.get(String(it.placementId)) === node || it.occurrenceKey && occIndex.byOccKey?.get(String(it.occurrenceKey)) === node || it.chatNodeKey && (occIndex.byOccKey?.get(String(it.chatNodeKey)) === node || occIndex.byMessageId?.get(String(it.chatNodeKey)) === node) || it.callId && occIndex.byCallId?.get(String(it.callId)) === node || it.messageId && occIndex.byMessageId?.get(String(it.messageId)) === node);
				const tCnt = Number(it.turnCount);
				const tTop = Number(it.turnDomTop);
				const tBot = Number(it.turnDomBottom);
				const dTop = Number(it.domTop);
				const dBot = Number(it.domBottom);
				if (!hasExactDirectIdentity && Number.isFinite(tCnt) && tCnt > 1 && Number.isFinite(tTop) && Number.isFinite(tBot) && tBot > tTop && Number.isFinite(dTop) && Number.isFinite(dBot) && dBot > dTop) {
					if ((occIndex.byTurn?.get(String(it.turn || "")) || []).filter((n) => {
						const pk = String(n.placement?.kind || n.kind || "").toLowerCase();
						return it.kind === "user" ? pk === "user" : pk !== "user";
					}).length <= 1) {
						const tSpan = tBot - tTop;
						const nb = getNodeFlowBounds(node, isTB);
						const localStart = Math.max(0, Math.min(1, (dTop - tTop) / tSpan));
						const localEnd = Math.max(localStart, Math.min(1, (dBot - tTop) / tSpan));
						const localSpan = localEnd - localStart;
						const visStart = localStart + localSpan * sFrac;
						pushMatchedSegment(node, it, visStart, Math.max(visStart, localStart + localSpan * eFrac), dTop, dBot, nb.start + nb.span * localStart, nb.start + nb.span * localEnd);
						continue;
					}
				}
				pushMatchedSegment(node, it, sFrac, eFrac);
			}
			if (matchedEntries.length === 0) return {
				bands: [],
				pointer: null,
				matchedEntries
			};
			const laneBuckets = /* @__PURE__ */ new Map();
			const padCross = 3;
			for (const e of matchedEntries) {
				const laneKey = occIndex.laneKeyByNodeId?.get(e.node.id) || `${e.node.sessionId || ""}::${e.node.isFrozen ? "frozen" : "main"}::${Math.round((isTB ? e.node.railX ?? e.node.x : e.node.railY ?? e.node.y) / 6) * 6}`;
				let bucket = laneBuckets.get(laneKey);
				if (!bucket) {
					const env = occIndex.laneEnvelopeByKey?.get(laneKey);
					const crossMin = env && Number.isFinite(env.minCross) ? env.minCross - padCross : e.nb.crossCenter - Math.max(barThickness, e.nb.crossSpan) / 2;
					const crossMax = env && Number.isFinite(env.maxCross) ? env.maxCross + padCross : e.nb.crossCenter + Math.max(barThickness, e.nb.crossSpan) / 2;
					bucket = {
						crossCenter: (crossMin + crossMax) / 2,
						crossMin,
						crossMax,
						minFlow: Infinity,
						maxFlow: -Infinity,
						entries: [],
						domSegments: []
					};
					laneBuckets.set(laneKey, bucket);
				}
				bucket.entries.push(e);
				if (e.segStart < bucket.minFlow) bucket.minFlow = e.segStart;
				if (e.segEnd > bucket.maxFlow) bucket.maxFlow = e.segEnd;
			}
			for (let i = 0; i < rawDomSegments.length; i++) {
				const seg = rawDomSegments[i];
				const laneKey = occIndex.laneKeyByNodeId?.get(seg.node.id) || `${seg.node.sessionId || ""}::${seg.node.isFrozen ? "frozen" : "main"}::${Math.round((isTB ? seg.node.railX ?? seg.node.x : seg.node.railY ?? seg.node.y) / 6) * 6}`;
				const bucket = laneBuckets.get(laneKey);
				if (bucket) bucket.domSegments.push(seg);
			}
			const bands = [];
			let idx = 0;
			for (const bucket of laneBuckets.values()) {
				bucket.entries.sort((a, b) => a.segStart - b.segStart);
				const flowStart = bucket.minFlow;
				const flowEnd = Math.max(flowStart + 2, bucket.maxFlow);
				const crossStart = bucket.crossMin;
				const crossSpan = Math.max(barThickness, bucket.crossMax - bucket.crossMin);
				bands.push({
					id: `vp-band::${idx++}`,
					direction,
					x: isTB ? crossStart : flowStart,
					y: isTB ? flowStart : crossStart,
					w: isTB ? crossSpan : flowEnd - flowStart,
					h: isTB ? flowEnd - flowStart : crossSpan,
					flowStart,
					flowEnd,
					crossStart,
					crossSpan,
					startFrac: bucket.entries[0]?.startFrac ?? 0,
					endFrac: bucket.entries[bucket.entries.length - 1]?.endFrac ?? 1,
					entries: bucket.entries,
					domSegments: bucket.domSegments
				});
			}
			let primaryBand = bands[0];
			if (bands.length > 1) {
				const anchorNode = anchorItem ? resolveDescriptorNode(anchorItem, occIndex) : null;
				if (anchorNode) {
					const hit = bands.find((b) => b.entries.some((e) => e.node.id === anchorNode.id));
					if (hit) primaryBand = hit;
				} else primaryBand = bands.reduce((best, cur) => cur.flowEnd - cur.flowStart > best.flowEnd - best.flowStart ? cur : best);
			}
			let pointer = null;
			const hasPointer = pointerClientY != null && Number.isFinite(Number(pointerClientY));
			const py = hasPointer ? Number(pointerClientY) : null;
			if (hasPointer && bands.length > 0) {
				let bestBand = primaryBand;
				let bestProj = null;
				for (let i = 0; i < bands.length; i++) {
					const band = bands[i];
					const proj = projectPointerOntoBand(band, py, viewBounds);
					if (!proj) continue;
					if (!bestProj || proj.exact && !bestProj.exact || proj.exact === bestProj.exact && proj.inGap && !bestProj.inGap || proj.exact === bestProj.exact && Boolean(proj.inGap) === Boolean(bestProj.inGap) && proj.distance < bestProj.distance) {
						bestBand = band;
						bestProj = proj;
					}
				}
				let flowCoord = bestProj ? bestProj.flowCoord : null;
				let targetNodeId = bestProj ? bestProj.targetNodeId : null;
				if (flowCoord == null && viewBounds && Number.isFinite(viewBounds.top) && Number.isFinite(viewBounds.bottom) && viewBounds.bottom > viewBounds.top) {
					const vpFrac = Math.max(0, Math.min(1, (py - viewBounds.top) / (viewBounds.bottom - viewBounds.top)));
					flowCoord = bestBand.flowStart + (bestBand.flowEnd - bestBand.flowStart) * vpFrac;
				}
				if (flowCoord != null && bestBand) {
					const clampedFlow = Math.max(bestBand.flowStart, Math.min(bestBand.flowEnd, flowCoord));
					const bandSpan = Math.max(1, bestBand.flowEnd - bestBand.flowStart);
					pointer = {
						source: "chat",
						bandId: bestBand.id,
						nodeId: targetNodeId,
						flowCoord: clampedFlow,
						bandFrac: (clampedFlow - bestBand.flowStart) / bandSpan,
						left: bestBand.x,
						top: bestBand.y,
						w: bestBand.w,
						h: bestBand.h
					};
				}
			} else if (primaryBand && anchorItem) {
				const anchorNode = resolveDescriptorNode(anchorItem, occIndex);
				const nb = anchorNode ? getNodeFlowBounds(anchorNode, isTB) : null;
				const rawFlow = nb ? nb.start + nb.span * Math.max(0, Math.min(1, Number(anchorItem.pointerFrac ?? .5))) : (primaryBand.flowStart + primaryBand.flowEnd) / 2;
				const clampedFlow = Math.max(primaryBand.flowStart, Math.min(primaryBand.flowEnd, rawFlow));
				const bandSpan = Math.max(1, primaryBand.flowEnd - primaryBand.flowStart);
				pointer = {
					source: "reading",
					bandId: primaryBand.id,
					nodeId: anchorNode?.id || null,
					flowCoord: clampedFlow,
					bandFrac: (clampedFlow - primaryBand.flowStart) / bandSpan,
					left: primaryBand.x,
					top: primaryBand.y,
					w: primaryBand.w,
					h: primaryBand.h
				};
			}
			return {
				bands,
				pointer,
				matchedEntries
			};
		}
		/**
		* Stabilize overlay across brief streaming DOM mutation frames.
		* Holds the previous valid overlay across:
		*   1. Transient 0-match frames:
		*      - up to `holdMs` (default 900ms) while stationary (`|ΔscrollBucket| <= 1`)
		*      - up to `streamingGraceMs` (default 350ms) during active auto-follow scroll
		*   2. Transient partial-dropout frames while stationary (e.g., 9 of 10 visible items
		*      momentarily unmounted during streaming re-render): up to `streamingGraceMs`.
		* Never reuses previous coordinates when `activeSid` or `geometryKey` (direction,
		* token/rate height scale, rail window slice, layout geometry revision) changes.
		*/
		function stabilizeViewportOverlay({ current, previous, activeSid, windowVersion = "", geometryKey = "", scrollTop = 0, nowMs = Date.now(), holdMs = 900, streamingGraceMs = 350 } = {}) {
			const scrollBucket = Math.round((Number(scrollTop) || 0) / 4);
			const effectiveKey = geometryKey || windowVersion || "";
			const sameContext = Boolean(previous?.overlay?.bands?.length > 0 && previous.meta?.activeSid === activeSid && (previous.meta?.geometryKey ?? previous.meta?.windowVersion ?? "") === effectiveKey);
			const elapsed = sameContext ? Math.max(0, nowMs - (previous.meta?.ts || 0)) : Infinity;
			const isStationary = sameContext && Math.abs((previous.meta?.scrollBucket ?? -9999) - scrollBucket) <= 1;
			const curBands = current && Array.isArray(current.bands) ? current.bands : [];
			if (curBands.length > 0) {
				if (sameContext && isStationary && elapsed <= streamingGraceMs) {
					const prevMatched = Array.isArray(previous.overlay.matchedEntries) ? previous.overlay.matchedEntries.length : 0;
					const curMatched = Array.isArray(current.matchedEntries) ? current.matchedEntries.length : 0;
					const prevPrimary = previous.overlay.bands[0];
					const curPrimary = curBands[0];
					const prevSpan = prevPrimary ? Math.max(1, prevPrimary.flowEnd - prevPrimary.flowStart) : 0;
					const curSpan = curPrimary ? Math.max(0, curPrimary.flowEnd - curPrimary.flowStart) : 0;
					if (prevMatched >= 4 && curMatched > 0 && curMatched <= Math.floor(prevMatched / 3) && prevSpan > 0 && curSpan < prevSpan * .45) return {
						overlay: previous.overlay,
						meta: previous.meta,
						held: true,
						holdRemainingMs: Math.max(16, streamingGraceMs - elapsed)
					};
				}
				return {
					overlay: current,
					meta: {
						activeSid,
						windowVersion,
						geometryKey: effectiveKey,
						scrollBucket,
						ts: nowMs
					},
					held: false,
					holdRemainingMs: 0
				};
			}
			if (sameContext) {
				const budget = isStationary ? holdMs : streamingGraceMs;
				if (elapsed <= budget) return {
					overlay: previous.overlay,
					meta: previous.meta,
					held: true,
					holdRemainingMs: Math.max(16, budget - elapsed)
				};
			}
			return {
				overlay: current || {
					bands: [],
					pointer: null,
					matchedEntries: []
				},
				meta: {
					activeSid,
					windowVersion,
					geometryKey: effectiveKey,
					scrollBucket,
					ts: nowMs
				},
				held: false,
				holdRemainingMs: 0
			};
		}
		/**
		* Compute camera target to smoothly focus a session capsule while leaving ample room
		* for its expanded context rail along the primary flow axis (right in LR, down in TB).
		*/
		function computeFocusSessionCameraTarget({ node, cam, canvasRect, direction = "lr", minZoom = .72, maxZoom = 3, preserveZoom = true } = {}) {
			if (!node || !canvasRect || canvasRect.width < 20 || canvasRect.height < 20) return null;
			const curZoom = Number(cam?.zoom) || 1;
			const targetZoom = preserveZoom ? Math.max(minZoom, Math.min(maxZoom, curZoom)) : Math.max(minZoom, Math.min(maxZoom, Math.max(curZoom, minZoom)));
			const anchorX = direction === "tb" ? .38 : .28;
			const anchorY = direction === "tb" ? .26 : .42;
			return {
				zoom: targetZoom,
				x: canvasRect.width * anchorX - node.x * targetZoom,
				y: canvasRect.height * anchorY - node.y * targetZoom
			};
		}
		/**
		* Compute additive ancestor expansion and minimal-disturbance virtual-window offset updates
		* required to reveal `targetSid` inside the current workspace tree without closing any other
		* already-open sessions or shifting virtual windows that already contain the target.
		*/
		function planSameWorkspaceSessionReveal({ rawNodes = [], targetSid = "", currentWindowOffsets = {}, currentVirtualWindows = [], expandedWindowGroups = {}, virtualWindowSize = 12, compareMain = null, compareSub = null } = {}) {
			const sid = String(targetSid || "").trim();
			if (!sid || !Array.isArray(rawNodes) || rawNodes.length === 0) return {
				found: false,
				ancestors: [],
				sessionsToExpand: sid ? [sid] : [],
				windowOffsetUpdates: null
			};
			const byIdRaw = /* @__PURE__ */ new Map();
			for (const n of rawNodes) if (n && n.id) byIdRaw.set(n.id, n);
			if (!byIdRaw.has(sid)) return {
				found: false,
				ancestors: [],
				sessionsToExpand: [sid],
				windowOffsetUpdates: null
			};
			const ancestors = [];
			const seen = /* @__PURE__ */ new Set();
			let cur = byIdRaw.get(sid);
			while (cur && !seen.has(cur.id)) {
				seen.add(cur.id);
				const pid = cur.parentId && cur.parentId !== "WORKSPACE_ROOT" && byIdRaw.has(cur.parentId) ? cur.parentId : cur.parentSession && byIdRaw.has(cur.parentSession) ? cur.parentSession : null;
				if (pid) {
					ancestors.push(pid);
					cur = byIdRaw.get(pid);
				} else break;
			}
			const parentChildrenMap = /* @__PURE__ */ new Map();
			for (const n of rawNodes) {
				if (!n || n.kind !== "session") continue;
				const pKey = n.parentId && byIdRaw.has(n.parentId) ? n.parentId : "WORKSPACE_ROOT";
				if (!parentChildrenMap.has(pKey)) parentChildrenMap.set(pKey, []);
				parentChildrenMap.get(pKey).push(n);
			}
			const defaultUpdatedDesc = (a, b) => Number(b.updatedAtMs || b.updatedAt || b.createdAt || 0) - Number(a.updatedAtMs || a.updatedAt || a.createdAt || 0);
			const defaultCreatedDesc = (a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0);
			const mainCmp = typeof compareMain === "function" ? compareMain : defaultUpdatedDesc;
			const subCmp = typeof compareSub === "function" ? compareSub : defaultCreatedDesc;
			for (const [pKey, list] of parentChildrenMap.entries()) list.sort(pKey === "WORKSPACE_ROOT" ? mainCmp : subCmp);
			const winByGroup = /* @__PURE__ */ new Map();
			if (Array.isArray(currentVirtualWindows)) {
				for (const w of currentVirtualWindows) if (w && w.groupKey) winByGroup.set(w.groupKey, w);
			}
			let windowOffsetUpdates = null;
			const chainToEnsure = [sid, ...ancestors];
			for (const memberId of chainToEnsure) {
				const member = byIdRaw.get(memberId);
				if (!member) continue;
				const pKey = member.parentId && byIdRaw.has(member.parentId) ? member.parentId : "WORKSPACE_ROOT";
				if (expandedWindowGroups && expandedWindowGroups[pKey]) continue;
				const sibs = parentChildrenMap.get(pKey) || [];
				if (sibs.length <= virtualWindowSize) continue;
				const idx = sibs.findIndex((s) => s.id === memberId);
				if (idx < 0) continue;
				const curWin = winByGroup.get(pKey);
				const explicitOff = currentWindowOffsets && currentWindowOffsets[pKey] != null && Number.isFinite(Number(currentWindowOffsets[pKey])) ? Math.round(Number(currentWindowOffsets[pKey])) : null;
				const curStart = explicitOff != null ? explicitOff : curWin && Number.isFinite(Number(curWin.start)) ? Number(curWin.start) : 0;
				const curEnd = curWin && Number.isFinite(Number(curWin.end)) && explicitOff == null ? Number(curWin.end) : curStart + virtualWindowSize;
				if (idx >= curStart && idx < curEnd) continue;
				const maxOff = Math.max(0, sibs.length - virtualWindowSize);
				const desired = Math.max(0, Math.min(maxOff, idx - Math.floor(virtualWindowSize / 2)));
				if (!windowOffsetUpdates) windowOffsetUpdates = {};
				windowOffsetUpdates[pKey] = desired;
			}
			return {
				found: true,
				ancestors,
				sessionsToExpand: [sid, ...ancestors],
				windowOffsetUpdates
			};
		}
		// src/client/chat-snapshot-live.js
		const SKIP_CHAT_NODE_KINDS = /* @__PURE__ */ new Set([
			"turn-process",
			"turn-tail",
			"turn-trigger",
			"context"
		]);
		function shortPreview(raw, maxLen) {
			const s = String(raw || "").replace(/\s+/g, " ").trim();
			if (!s) return "";
			return s.length <= maxLen ? s : `${s.slice(0, Math.max(1, maxLen - 1))}…`;
		}
		function normalizeTextFingerprint(raw, maxLen = 48) {
			return String(raw || "").replace(/[`*_~#>[\]()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, maxLen);
		}
		function extractTextFromContent(content) {
			if (typeof content === "string") return content;
			if (!Array.isArray(content)) return "";
			const parts = [];
			for (let i = 0; i < content.length; i++) {
				const part = content[i];
				if (!part) continue;
				if (typeof part === "string") parts.push(part);
				else if (typeof part.text === "string" && part.text) parts.push(part.text);
				else if (part.type === "image" || part.kind === "image") parts.push("[image]");
			}
			return parts.join("\n");
		}
		function resolveTurnFromNode(node) {
			const data = node?.data;
			if (data && typeof data.turn === "number" && Number.isFinite(data.turn)) return data.turn;
			if (data?.root && typeof data.root.turn === "number" && Number.isFinite(data.root.turn)) return data.root.turn;
			const loc = node?.location;
			if (loc && (loc.kind === "turn" || loc.kind === "step") && typeof loc.turn?.turn === "number") return loc.turn.turn;
			return null;
		}
		function resolveStepFromNode(node) {
			const data = node?.data;
			if (data && typeof data.step === "number" && Number.isFinite(data.step)) return data.step;
			if (data?.root && typeof data.root.step === "number" && Number.isFinite(data.root.step)) return data.root.step;
			const loc = node?.location;
			if (loc && loc.kind === "step" && typeof loc.step === "number") return loc.step;
			return null;
		}
		function extractUsageOutputTokens(usage) {
			if (!usage || typeof usage !== "object") return 0;
			const candidates = [
				usage.outputTokens,
				usage.output_tokens,
				usage.completionTokens,
				usage.completion_tokens
			];
			for (const c of candidates) if (typeof c === "number" && Number.isFinite(c) && c > 0) return Math.round(c);
			return 0;
		}
		function inspectAssistantBlocks(blocks) {
			const list = Array.isArray(blocks) ? blocks : [];
			let replyText = "";
			let reasoningText = "";
			let hasNonReasoningReply = false;
			let hasToolCall = false;
			for (let i = 0; i < list.length; i++) {
				const b = list[i];
				if (!b || typeof b !== "object") continue;
				if (b.kind === "text") {
					const t = String(b.text || "");
					if (t.trim() !== "") {
						hasNonReasoningReply = true;
						replyText += (replyText ? "\n" : "") + t;
					}
				} else if (b.kind === "reasoning") {
					const r = String(b.text || "");
					if (r.trim() !== "") reasoningText += (reasoningText ? "\n" : "") + r;
				} else if (b.kind === "tool-call") hasToolCall = true;
				else hasNonReasoningReply = true;
			}
			return {
				replyText,
				reasoningText,
				hasNonReasoningReply,
				hasToolCall
			};
		}
		function estimateTokensFromChars(charCount) {
			if (!charCount || charCount <= 0) return 1;
			return Math.max(1, Math.round(charCount / 3.5));
		}
		function projectSingleChatNode(node, sessionId, prevId) {
			if (!node || typeof node !== "object") return null;
			if (node.visibility === "hidden") return null;
			const rawKind = String(node.kind || "").trim();
			if (!rawKind || SKIP_CHAT_NODE_KINDS.has(rawKind)) return null;
			const key = String(node.key || "").trim();
			if (!key) return null;
			const turn = resolveTurnFromNode(node);
			const step = resolveStepFromNode(node);
			const data = node.data || {};
			const anchorSeq = typeof node.anchorSeq === "number" && Number.isFinite(node.anchorSeq) ? node.anchorSeq : null;
			const ts = typeof data.time === "number" && Number.isFinite(data.time) ? data.time : typeof data.root?.time === "number" && Number.isFinite(data.root.time) ? data.root.time : null;
			let kind = null;
			let title = "";
			let summary = "";
			let tokens = 1;
			let callId = "";
			let status = "settled";
			let isStreaming = false;
			let hasReplyContent = false;
			let hasReasoningContent = false;
			if (rawKind === "user" || rawKind === "steering") {
				kind = "user";
				const text = extractTextFromContent(data.content);
				title = shortPreview(text, 44) || (rawKind === "steering" ? "插话消息" : "用户消息");
				summary = shortPreview(text, 140);
				tokens = estimateTokensFromChars(text.length);
			} else if (rawKind === "assistant-step") {
				const info = inspectAssistantBlocks(data.blocks);
				hasReplyContent = info.hasNonReasoningReply;
				hasReasoningContent = info.reasoningText.length > 0;
				status = String(data.status || (data.finalNode ? "settled" : "running"));
				isStreaming = status === "running";
				if (!hasReplyContent && !hasReasoningContent) {
					if (status !== "interrupted") return null;
					kind = "assistant";
					title = "助手回复（已中断）";
					summary = title;
				} else if (hasReplyContent) {
					kind = "assistant";
					title = shortPreview(info.replyText, 44) || (isStreaming ? "助手回复中…" : "助手回复");
					summary = shortPreview(info.replyText, 140);
					const usageTok = extractUsageOutputTokens(data.usage);
					tokens = usageTok > 0 ? usageTok : estimateTokensFromChars(info.replyText.length + info.reasoningText.length);
				} else {
					kind = "thinking";
					title = shortPreview(info.reasoningText, 44) || (isStreaming ? "思考中…" : "思考");
					summary = shortPreview(info.reasoningText, 140);
					const usageTok = extractUsageOutputTokens(data.usage);
					tokens = usageTok > 0 ? usageTok : estimateTokensFromChars(info.reasoningText.length);
				}
			} else if (rawKind === "tool-call") {
				const root = data.root;
				if (!root || typeof root !== "object") return null;
				kind = "tool-pair";
				callId = root.callId ? String(root.callId) : "";
				const toolName = String(root.name || "tool");
				const settled = "kind" in root;
				status = settled ? "settled" : "running";
				isStreaming = !settled;
				title = toolName;
				const argsText = typeof root.argsRaw === "string" ? root.argsRaw : typeof root.args?.raw === "string" ? root.args.raw : "";
				const resultText = settled && typeof root.output === "string" ? root.output : "";
				summary = shortPreview(argsText ? `${toolName}(${argsText})` : toolName, 140);
				tokens = estimateTokensFromChars(toolName.length + argsText.length + resultText.length);
			} else if (rawKind === "manual-compaction" || rawKind === "compaction") {
				kind = "summary";
				const text = String(data.compaction?.summary || data.summary || data.command?.name || "上下文压缩");
				title = shortPreview(text, 44) || "上下文压缩";
				summary = shortPreview(text, 140);
				tokens = estimateTokensFromChars(text.length);
			} else if (rawKind === "command") {
				kind = "note";
				const text = String(data.name || data.command || "命令");
				title = shortPreview(text, 44);
				summary = shortPreview(text, 140);
				tokens = estimateTokensFromChars(text.length);
			} else if (rawKind === "turn-error" || rawKind === "turn-max-tokens" || rawKind === "model-retry") {
				kind = "note";
				const text = String(data.error?.message || data.message || data.current?.error?.message || (rawKind === "turn-max-tokens" ? "达到最大输出长度" : rawKind === "model-retry" ? "模型重试" : "回合错误"));
				title = shortPreview(text, 44);
				summary = shortPreview(text, 140);
				tokens = estimateTokensFromChars(text.length);
			} else return null;
			return {
				id: `live_${key}`,
				placementId: `live_${key}`,
				occurrenceKey: key,
				chatNodeKey: key,
				messageId: key,
				nodeId: callId || key,
				callId: callId || void 0,
				parentId: prevId,
				sessionId,
				kind,
				chatFlowKind: rawKind,
				turn: turn ?? void 0,
				step: step ?? void 0,
				anchorSeq: anchorSeq ?? void 0,
				status,
				isLive: true,
				isStreaming,
				hasReplyContent,
				hasReasoningContent,
				title,
				summary,
				effectiveTokens: tokens,
				totalTokens: tokens,
				timestamp: ts ?? void 0,
				createdAt: ts ?? void 0,
				isCursor: false
			};
		}
		/**
		* Project a DSH `ChatSnapshot` (`ctx.uiConversation.binding(sid).target('chat').getSnapshot()`)
		* into an ordered array of NodeTree placement objects.
		*/
		function projectChatSnapshotPlacements(snapshot, sessionId) {
			if (!snapshot || !Array.isArray(snapshot.order) || !snapshot.nodes || typeof snapshot.nodes.get !== "function") return [];
			const out = [];
			let prevId = null;
			for (let i = 0; i < snapshot.order.length; i++) {
				const key = snapshot.order[i];
				const projected = projectSingleChatNode(snapshot.nodes.get(key), sessionId, prevId);
				if (!projected) continue;
				out.push(projected);
				prevId = projected.id;
			}
			if (out.length > 0) out[out.length - 1].isCursor = true;
			return out;
		}
		/**
		* Compact change signature for projected `ChatSnapshot` placements.
		* Quantizes token counts so streaming text growth does not trigger 60fps React thrash,
		* while ANY structural change (new node, kind transition thinking->assistant, status running->settled)
		* updates immediately.
		*/
		function chatSnapshotPlacementsSignature(placements) {
			if (!Array.isArray(placements) || placements.length === 0) return "";
			return placements.map((p) => {
				const tokBucket = Math.floor((Number(p.effectiveTokens) || 0) / 40);
				return `${p.chatNodeKey || p.id}:${p.kind}:${p.status || ""}:${p.turn ?? ""}:${p.step ?? ""}:${p.callId || ""}:${tokBucket}`;
			}).join("|");
		}
		function collectKnownIdsFromPlacement(p, out) {
			if (!p || typeof p !== "object") return;
			const pid = String(p.id || p.placementId || "");
			if (pid) out.pids.add(pid);
			if (p.chatNodeKey) out.keys.add(String(p.chatNodeKey));
			if (p.occurrenceKey) out.keys.add(String(p.occurrenceKey));
			if (p.nodeId) out.nodeIds.add(String(p.nodeId));
			if (p.messageId) out.nodeIds.add(String(p.messageId));
			if (p.callId) out.callIds.add(String(p.callId));
			if (Array.isArray(p.callIds)) {
				for (const cid of p.callIds) if (cid) out.callIds.add(String(cid));
			}
			const kids = Array.isArray(p.containerChildren) ? p.containerChildren : Array.isArray(p.children) ? p.children : [];
			for (let i = 0; i < kids.length; i++) {
				const ch = kids[i];
				if (!ch) continue;
				collectKnownIdsFromPlacement(ch, out);
			}
		}
		/**
		* Reconcile committed backend placements (`existing`) with live `ChatSnapshot` placements.
		*
		* Rules:
		*   1. If `existing` has no placements yet, return the full `ChatSnapshot` projection (`source: 'chat-snapshot'`).
		*   2. For turns strictly older than `maxKnownTurn`, trust committed backend placements (never re-append history).
		*   3. For `turn > maxKnownTurn`, append all projected live placements.
		*   4. For `turn === maxKnownTurn` (the active streaming turn):
		*      - `tool-call`: deduplicate deterministically by `callId`; keep every uncommitted / running call.
		*      - `assistant-step`:
		*          * If `status === 'running'` -> ALWAYS append (in-flight streaming step not yet committed to SQLite).
		*          * If `status !== 'running'` -> skip if backend already holds this exact key/messageId, OR if
		*            this step matches an already-committed assistant/thinking placement in `maxKnownTurn`; otherwise append!
		*      - `user` / `steering`: skip if backend already has this user turn (unless extra steering arrived after it).
		*/
		function mergeChatSnapshotTailPlacements(existing, livePlacements, sessionId) {
			const liveList = Array.isArray(livePlacements) ? livePlacements : [];
			if (liveList.length === 0) return existing || null;
			const existingPlacements = Array.isArray(existing?.placements) ? existing.placements : [];
			if (existingPlacements.length === 0) {
				const cloned = liveList.map((p, idx) => ({
					...p,
					isCursor: idx === liveList.length - 1
				}));
				return {
					sessionId,
					hasContextTree: true,
					hasTimeline: true,
					source: "chat-snapshot",
					placements: cloned,
					activeCursorPlacementId: cloned[cloned.length - 1]?.id || null
				};
			}
			const known = {
				pids: /* @__PURE__ */ new Set(),
				keys: /* @__PURE__ */ new Set(),
				nodeIds: /* @__PURE__ */ new Set(),
				callIds: /* @__PURE__ */ new Set()
			};
			const knownUserCountByTurn = /* @__PURE__ */ new Map();
			const knownAssistantTextsByTurn = /* @__PURE__ */ new Map();
			const knownThinkingCountByTurn = /* @__PURE__ */ new Map();
			const knownAssistantCountByTurn = /* @__PURE__ */ new Map();
			let maxKnownTurn = -Infinity;
			for (let i = 0; i < existingPlacements.length; i++) {
				const p = existingPlacements[i];
				if (!p) continue;
				collectKnownIdsFromPlacement(p, known);
				const t = p.turn != null && Number.isFinite(Number(p.turn)) ? Number(p.turn) : null;
				if (t !== null) {
					if (t > maxKnownTurn) maxKnownTurn = t;
					if (p.kind === "user") knownUserCountByTurn.set(t, (knownUserCountByTurn.get(t) || 0) + 1);
					else if (p.kind === "assistant") {
						knownAssistantCountByTurn.set(t, (knownAssistantCountByTurn.get(t) || 0) + 1);
						const fp = normalizeTextFingerprint(p.summary || p.title || "");
						if (fp) {
							let set = knownAssistantTextsByTurn.get(t);
							if (!set) {
								set = /* @__PURE__ */ new Set();
								knownAssistantTextsByTurn.set(t, set);
							}
							set.add(fp);
						}
					} else if (p.kind === "thinking" || p.kind === "reasoning") knownThinkingCountByTurn.set(t, (knownThinkingCountByTurn.get(t) || 0) + 1);
					else if (Array.isArray(p.containerChildren)) for (const ch of p.containerChildren) {
						if (!ch) continue;
						if (ch.kind === "thinking" || ch.kind === "reasoning") knownThinkingCountByTurn.set(t, (knownThinkingCountByTurn.get(t) || 0) + 1);
						else if (ch.kind === "assistant") {
							knownAssistantCountByTurn.set(t, (knownAssistantCountByTurn.get(t) || 0) + 1);
							const fp = normalizeTextFingerprint(ch.summary || ch.title || "");
							if (fp) {
								let set = knownAssistantTextsByTurn.get(t);
								if (!set) {
									set = /* @__PURE__ */ new Set();
									knownAssistantTextsByTurn.set(t, set);
								}
								set.add(fp);
							}
						}
					}
				}
			}
			let seenUsersInMaxTurn = 0;
			let seenThinkingInMaxTurn = 0;
			let seenAssistantInMaxTurn = 0;
			const knownUsersInMax = Number.isFinite(maxKnownTurn) ? knownUserCountByTurn.get(maxKnownTurn) || 0 : 0;
			const knownThinkingInMax = Number.isFinite(maxKnownTurn) ? knownThinkingCountByTurn.get(maxKnownTurn) || 0 : 0;
			const knownAssistantInMax = Number.isFinite(maxKnownTurn) ? knownAssistantCountByTurn.get(maxKnownTurn) || 0 : 0;
			const knownAssistantFpsInMax = Number.isFinite(maxKnownTurn) ? knownAssistantTextsByTurn.get(maxKnownTurn) : null;
			const extraTail = [];
			for (let i = 0; i < liveList.length; i++) {
				const lp = liveList[i];
				if (!lp) continue;
				const lpKey = String(lp.chatNodeKey || "");
				if (lpKey && (known.keys.has(lpKey) || known.nodeIds.has(lpKey))) continue;
				if (lp.callId && known.callIds.has(String(lp.callId))) continue;
				const lpTurn = lp.turn != null && Number.isFinite(Number(lp.turn)) ? Number(lp.turn) : null;
				if (Number.isFinite(maxKnownTurn)) {
					if (lpTurn !== null && lpTurn < maxKnownTurn) continue;
					if (lpTurn === maxKnownTurn) {
						if (lp.kind === "user") {
							seenUsersInMaxTurn++;
							if (seenUsersInMaxTurn <= knownUsersInMax) continue;
						} else if (lp.chatFlowKind === "tool-call") {
							if (!lp.callId && !lp.isStreaming) continue;
						} else if (lp.chatFlowKind === "assistant-step") {
							if (!lp.isStreaming) {
								if (lp.kind === "assistant") {
									seenAssistantInMaxTurn++;
									const fp = normalizeTextFingerprint(lp.summary || lp.title || "");
									if (Boolean(fp && knownAssistantFpsInMax && knownAssistantFpsInMax.has(fp)) || seenAssistantInMaxTurn <= knownAssistantInMax) continue;
								} else if (lp.kind === "thinking") {
									seenThinkingInMaxTurn++;
									if (seenThinkingInMaxTurn <= knownThinkingInMax || knownAssistantInMax > 0) continue;
								}
							}
						} else if (!lp.isStreaming && knownAssistantInMax > 0) continue;
					} else if (lpTurn === null) {
						if (!lp.isStreaming) continue;
					}
				}
				extraTail.push(lp);
			}
			if (extraTail.length === 0) return existing;
			const lastBackend = existingPlacements[existingPlacements.length - 1];
			const combined = existingPlacements.map((p) => p.isCursor ? {
				...p,
				isCursor: false
			} : p);
			let prevId = lastBackend ? String(lastBackend.id || lastBackend.placementId || "") || null : null;
			for (let i = 0; i < extraTail.length; i++) {
				const item = {
					...extraTail[i],
					parentId: prevId,
					isCursor: false
				};
				combined.push(item);
				prevId = String(item.id || item.placementId || "") || null;
			}
			if (combined.length > 0) combined[combined.length - 1].isCursor = true;
			return {
				...existing,
				placements: combined,
				activeCursorPlacementId: String(combined[combined.length - 1]?.id || "") || existing.activeCursorPlacementId
			};
		}
		/**
		* Subscribe to DSH's `uiConversation` ChatSnapshot for `sessionId`.
		* Returns `{ active, dispose }` where `active === true` means `uiConversation` was found and
		* subscribed cleanly (so DOM scraping should be bypassed).
		*/
		function subscribeSessionChatSnapshot({ ctx, sessionId, onPlacements, onTurnSettled, throttleMs = 120 }) {
			if (!ctx || !sessionId || typeof onPlacements !== "function") return {
				active: false,
				dispose: () => {}
			};
			const readService = (name) => {
				try {
					if (typeof ctx.get === "function") {
						const v = ctx.get(name);
						if (v !== void 0 && v !== null) return v;
					}
				} catch {}
				try {
					if (ctx[name] !== void 0 && ctx[name] !== null) return ctx[name];
				} catch {}
				try {
					if (ctx.root && typeof ctx.root.get === "function") {
						const v = ctx.root.get(name);
						if (v !== void 0 && v !== null) return v;
					}
				} catch {}
				return null;
			};
			const uiConversation = readService("uiConversation");
			if (!uiConversation || typeof uiConversation.binding !== "function") return {
				active: false,
				dispose: () => {}
			};
			let disposed = false;
			let unsubSnapshot = null;
			let unsubTarget = null;
			let unsubOpenTurn = null;
			let retryTimer = null;
			let flushTimer = null;
			let lastSig = "";
			let lastStructuralSig = "";
			let lastOpenTurn = null;
			let prevHadStreaming = false;
			const computeStructuralSig = (list) => list.map((p) => `${p.chatNodeKey || p.id}:${p.kind}:${p.status || ""}`).join("|");
			const emitNow = (convBinding) => {
				if (disposed || !convBinding) return;
				try {
					const chatTarget = typeof convBinding.target === "function" ? convBinding.target("chat") : null;
					const projected = projectChatSnapshotPlacements(chatTarget && typeof chatTarget.getSnapshot === "function" ? chatTarget.getSnapshot() : null, sessionId);
					const nextSig = chatSnapshotPlacementsSignature(projected);
					const hasStreaming = projected.some((p) => p.isStreaming);
					if (nextSig !== lastSig) {
						lastSig = nextSig;
						lastStructuralSig = computeStructuralSig(projected);
						onPlacements(projected);
					}
					if (prevHadStreaming && !hasStreaming && typeof onTurnSettled === "function") onTurnSettled();
					prevHadStreaming = hasStreaming;
				} catch {}
			};
			const scheduleEmit = (convBinding) => {
				if (disposed || !convBinding) return;
				let structuralChanged = false;
				try {
					const chatTarget = typeof convBinding.target === "function" ? convBinding.target("chat") : null;
					const projected = projectChatSnapshotPlacements(chatTarget && typeof chatTarget.getSnapshot === "function" ? chatTarget.getSnapshot() : null, sessionId);
					if (computeStructuralSig(projected) !== lastStructuralSig) structuralChanged = true;
				} catch {}
				if (structuralChanged) {
					if (flushTimer) {
						clearTimeout(flushTimer);
						flushTimer = null;
					}
					emitNow(convBinding);
					return;
				}
				if (flushTimer) return;
				flushTimer = setTimeout(() => {
					flushTimer = null;
					emitNow(convBinding);
				}, Math.max(16, Number(throttleMs) || 120));
			};
			const tryBind = (attempt = 0) => {
				if (disposed) return false;
				let convBinding = null;
				try {
					convBinding = uiConversation.binding(sessionId);
				} catch {
					convBinding = null;
				}
				if (!convBinding) {
					if (attempt < 15) retryTimer = setTimeout(() => {
						retryTimer = null;
						tryBind(attempt + 1);
					}, attempt < 4 ? 120 : 350);
					return false;
				}
				const onUpdate = () => scheduleEmit(convBinding);
				if (convBinding.snapshot && typeof convBinding.snapshot.subscribe === "function") unsubSnapshot = convBinding.snapshot.subscribe(onUpdate);
				try {
					const chatTarget = typeof convBinding.target === "function" ? convBinding.target("chat") : null;
					if (chatTarget && typeof chatTarget.subscribe === "function") unsubTarget = chatTarget.subscribe(onUpdate);
				} catch {}
				if (convBinding.openTurn && typeof convBinding.openTurn.subscribe === "function") {
					try {
						lastOpenTurn = typeof convBinding.openTurn.getSnapshot === "function" ? convBinding.openTurn.getSnapshot() : null;
					} catch {}
					unsubOpenTurn = convBinding.openTurn.subscribe(() => {
						if (disposed) return;
						let curOpen = null;
						try {
							curOpen = typeof convBinding.openTurn.getSnapshot === "function" ? convBinding.openTurn.getSnapshot() : null;
						} catch {}
						const wasOpen = lastOpenTurn != null;
						lastOpenTurn = curOpen;
						scheduleEmit(convBinding);
						if (wasOpen && curOpen == null && typeof onTurnSettled === "function") onTurnSettled();
					});
				}
				emitNow(convBinding);
				return true;
			};
			tryBind(0);
			return {
				active: true,
				dispose: () => {
					disposed = true;
					if (retryTimer) {
						clearTimeout(retryTimer);
						retryTimer = null;
					}
					if (flushTimer) {
						clearTimeout(flushTimer);
						flushTimer = null;
					}
					if (typeof unsubSnapshot === "function") try {
						unsubSnapshot();
					} catch {}
					if (typeof unsubTarget === "function") try {
						unsubTarget();
					} catch {}
					if (typeof unsubOpenTurn === "function") try {
						unsubOpenTurn();
					} catch {}
				}
			};
		}
		// src/client/runtime.js
		const PLUGIN_ID = "@local/dsh-workspace-node-tree";
		const TAB_KIND = "workspace-node-tree";
		const STYLE_ATTR = "data-dsh-node-tree-styles";
		const THEME_STORAGE_KEY = "dsh-node-tree-theme";
		const LAYOUT_DIR_STORAGE_KEY = "dsh-node-tree-dir";
		const TOKEN_HEIGHT_STORAGE_KEY = "dsh-node-tree-token-height";
		const LEGACY_TOKEN_WIDTH_STORAGE_KEY = "dsh-node-tree-token-width";
		const ITEM_GAP_STORAGE_KEY = "dsh-node-tree-item-gap";
		const AUTO_FOLLOW_STORAGE_KEY = "dsh-node-tree-auto-follow";
		const DEFAULT_LAYOUT_DIRECTION = "lr";
		const DEFAULT_TOKEN_HEIGHT_CFG = {
			enabled: false,
			mode: "uniform",
			scale: "sqrt"
		};
		const MAX_STEP_GAP_MS = 9e5;
		const MIN_RATE_DURATION_SEC = .05;
		const DEFAULT_ITEM_GAP = 1;
		const ITEM_GAP_OPTIONS = [
			1,
			0,
			3
		];
		const UNIFORM_BAR_HEIGHT = 18;
		const ZERO_LINE_FLOOR_PX = 0;
		const RATE_ZERO_FLOOR_PX = 0;
		const RATE_UNKNOWN_HEIGHT_PX = 0;
		const RATE_MAX_HEIGHT_PX = 104;
		const INTENT_BAND_PALETTE_LIGHT = [
			"#2563eb",
			"#0d9488",
			"#b45309",
			"#e11d48",
			"#4f46e5",
			"#0284c7",
			"#059669",
			"#be185d",
			"#7c3aed",
			"#c2410c"
		];
		const INTENT_BAND_PALETTE_DARK = [
			"#60a5fa",
			"#2dd4bf",
			"#fbbf24",
			"#fb7185",
			"#818cf8",
			"#38bdf8",
			"#34d399",
			"#f472b6",
			"#a78bfa",
			"#fb923c"
		];
		function resolveIntentRootId(intentId, intentHierarchy) {
			if (!intentId) return "";
			const key = String(intentId);
			const mapped = intentHierarchy?.nodeToRootId?.[key];
			return mapped ? String(mapped) : key;
		}
		function hashIntentRootIndex(rootId, modulo) {
			let hash = 2166136261;
			for (let i = 0; i < rootId.length; i++) {
				hash ^= rootId.charCodeAt(i);
				hash = Math.imul(hash, 16777619);
			}
			return (hash >>> 0) % modulo;
		}
		/**
		* Assign collision-free distinct colors for a set of intent root IDs using deterministic
		* sorted linear probing over the palette (guarantees zero collisions for up to palette.length
		* distinct roots, while keeping identical root IDs stably mapped).
		*/
		function assignDistinctIntentRootColors(rootIds, dark) {
			const palette = dark ? INTENT_BAND_PALETTE_DARK : INTENT_BAND_PALETTE_LIGHT;
			const uniqueSorted = [...new Set((rootIds || []).filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b));
			const used = /* @__PURE__ */ new Set();
			const colorByRoot = /* @__PURE__ */ new Map();
			for (let i = 0; i < uniqueSorted.length; i++) {
				const rid = uniqueSorted[i];
				let idx = hashIntentRootIndex(rid, palette.length);
				if (used.size < palette.length) {
					let probes = 0;
					while (used.has(idx) && probes < palette.length) {
						idx = (idx + 1) % palette.length;
						probes++;
					}
					used.add(idx);
				}
				colorByRoot.set(rid, palette[idx]);
			}
			return colorByRoot;
		}
		function getIntentBandColor(intentId, intentHierarchy, dark, rootColorMap = null) {
			const rootId = resolveIntentRootId(intentId, intentHierarchy);
			const palette = dark ? INTENT_BAND_PALETTE_DARK : INTENT_BAND_PALETTE_LIGHT;
			if (!rootId) return palette[0];
			if (rootColorMap && rootColorMap.has(rootId)) return rootColorMap.get(rootId);
			return palette[hashIntentRootIndex(rootId, palette.length)];
		}
		function isLlmGenerationKind(kind) {
			const k = String(kind || "").toLowerCase();
			return k === "assistant" || k === "reasoning" || k === "thinking" || k === "tool-call";
		}
		const DEFAULT_VIRTUAL_WINDOW_SIZE = 7;
		const DEFAULT_RAIL_WINDOW_SIZE = 22;
		const DEFAULT_RAIL_WINDOW_PX = 360;
		const MIN_RAIL_WINDOW_PX = 240;
		const MAX_RAIL_WINDOW_PX = 1080;
		const RUN_STACK_THRESHOLD = 4;
		const FETCH_TIMEOUT_MS = 15e3;
		function computeRailWindowPixelBudget(viewportSpanPx) {
			const span = Number(viewportSpanPx);
			if (!Number.isFinite(span) || span <= 120) return DEFAULT_RAIL_WINDOW_PX;
			return Math.max(MIN_RAIL_WINDOW_PX, Math.min(MAX_RAIL_WINDOW_PX, Math.round(span * .72)));
		}
		function normalizeTokenHeightConfig(raw) {
			if (!raw || typeof raw !== "object") return { ...DEFAULT_TOKEN_HEIGHT_CFG };
			const scale = raw.scale === "log" || raw.scale === "sqrt" || raw.scale === "linear" ? raw.scale : "sqrt";
			let mode = "uniform";
			if (raw.mode === "rate" || raw.mode === "token" || raw.mode === "uniform") mode = raw.mode;
			else if (raw.enabled) mode = "token";
			return {
				enabled: mode !== "uniform",
				mode,
				scale
			};
		}
		function cycleVizMode(raw) {
			const cur = normalizeTokenHeightConfig(raw);
			const nextMode = cur.mode === "uniform" ? "token" : cur.mode === "token" ? "rate" : "uniform";
			return {
				enabled: nextMode !== "uniform",
				mode: nextMode,
				scale: cur.scale
			};
		}
		function normalizeItemGap(val) {
			const n = Number(val);
			if (n === 0) return 0;
			if (n === 1) return 1;
			if (Number.isFinite(n) && n >= 2) return Math.min(6, Math.round(n));
			return DEFAULT_ITEM_GAP;
		}
		function normalizeTokenWidthConfig(raw) {
			const base = normalizeTokenHeightConfig(raw);
			const gap = raw && typeof raw === "object" && raw.gap != null ? normalizeItemGap(raw.gap) : DEFAULT_ITEM_GAP;
			return {
				...base,
				gap
			};
		}
		const GOLD_SPINE_STROKE_WIDTH = 2.2;
		let nextSvgGradInstanceSeq = 1;
		function getGoldSpineGradientStops(_nestDepth = 0, dark = false, highlighted = false) {
			if (highlighted) return dark ? {
				start: "#fef08a",
				mid: "#facc15",
				end: "#eab308",
				strokeWidth: GOLD_SPINE_STROKE_WIDTH
			} : {
				start: "#f6d87a",
				mid: "#e2b144",
				end: "#c69022",
				strokeWidth: GOLD_SPINE_STROKE_WIDTH
			};
			return dark ? {
				start: "#fde68a",
				mid: "#eab308",
				end: "#ca8a04",
				strokeWidth: GOLD_SPINE_STROKE_WIDTH
			} : {
				start: "#ecc966",
				mid: "#d4a238",
				end: "#b5811c",
				strokeWidth: GOLD_SPINE_STROKE_WIDTH
			};
		}
		function computeRailDragOffset({ startOffset = 0, maxOffset = 0, deltaPx = 0, visiblePx = 320, windowSize = 20, zoom = 1 } = {}) {
			const safeMax = Math.max(0, Math.round(Number(maxOffset) || 0));
			const safeStart = Math.max(0, Math.min(safeMax, Math.round(Number(startOffset) || 0)));
			if (safeMax === 0) return 0;
			const z = Math.max(.2, Number(zoom) || 1);
			const count = Math.max(1, Number(windowSize) || 1);
			const span = Math.max(40, Number(visiblePx) || 320);
			const pxPerItem = Math.max(4, span / count * z);
			const deltaItems = Math.round(-Number(deltaPx || 0) / pxPerItem);
			return Math.max(0, Math.min(safeMax, safeStart + deltaItems));
		}
		const MIN_ZOOM = .22;
		const MAX_ZOOM = 4;
		const LAYOUT_CFG = {
			rootX: 28,
			rootY: 28,
			virtualWindowSize: DEFAULT_VIRTUAL_WINDOW_SIZE,
			railWindowSize: DEFAULT_RAIL_WINDOW_SIZE,
			railWindowPx: DEFAULT_RAIL_WINDOW_PX,
			runStackThreshold: RUN_STACK_THRESHOLD,
			sessionSiblingGapV: 12,
			sessionChildGapV: 8,
			sessionIndentX: 22,
			rootToSessionsGapV: 14,
			sessionSiblingGapH: 18,
			sessionChildGapH: 18,
			rootToSessionsGapH: 18,
			dxSessionToContext: 16,
			dxContextStep: DEFAULT_ITEM_GAP,
			dxContainerItem: DEFAULT_ITEM_GAP,
			dySessionToContext: 16,
			dyContextStep: DEFAULT_ITEM_GAP,
			dyContainerItem: DEFAULT_ITEM_GAP,
			forkGapV: 14,
			forkGapH: 16,
			omittedDrop: 9,
			bypassHeadroom: 11,
			groupBracketPad: 5,
			frozenBayOffset: 24,
			frozenBayPad: 6,
			rotateTicksInTB: true,
			sizes: {
				workspace: {
					w: 96,
					h: 24
				},
				sessionMain: {
					w: 118,
					h: 24
				},
				sessionSub: {
					w: 112,
					h: 22
				},
				sessionMainTB: {
					w: 26,
					h: 122
				},
				sessionSubTB: {
					w: 24,
					h: 114
				},
				windowAnchor: {
					w: 96,
					h: 18
				},
				windowAnchorTB: {
					w: 72,
					h: 18
				},
				railAnchor: {
					w: 56,
					h: 18
				},
				railAnchorCompact: {
					w: 34,
					h: 18
				},
				railAnchorTB: {
					w: 56,
					h: 18
				},
				ctxUserNode: {
					w: 8,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxAssistantNode: {
					w: 6,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxCompressionCollapsed: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxCompressionExpanded: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxGroupCollapsed: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxAutoGroupCollapsed: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxGroupCap: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxOmitted: {
					w: 3,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxToolNode: {
					w: 3,
					h: UNIFORM_BAR_HEIGHT
				},
				ctxNode: {
					w: 3,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildUser: {
					w: 7,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildAssistant: {
					w: 5,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildCompressionCollapsed: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildCompressionExpanded: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildGroupCollapsed: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChildGroupCap: {
					w: 4,
					h: UNIFORM_BAR_HEIGHT
				},
				containerChild: {
					w: 3,
					h: UNIFORM_BAR_HEIGHT
				}
			}
		};
		/**
		* Elastic token ribbon width (default tick-rail mode): small fragments stay crisp ticks (4px),
		* heavy fragments (1.5k -> 5k -> 20k+ tokens) widen smoothly on a log curve
		* so token weight is legible at a glance while the solid rail threads right through.
		*/
		function tokenRibbonWidth(tokens, baseW = 4) {
			const t = Number(tokens) || 0;
			if (t < 1500) return baseW;
			const extra = Math.round(Math.log(t / 1100) * 3.2);
			return Math.max(baseW + 1, Math.min(18, baseW + extra));
		}
		/**
		* Configurable orthogonal-axis token height mapping (LR: vertical height, TB: horizontal width):
		* Keeps the flow axis compact so collapsed groups still save horizontal space while
		* faithfully displaying their total effective token weight along the cross axis.
		* Supports three monotonic scaling curves:
		* - 'linear': strict linear proportion to tokens
		* - 'sqrt': square-root proportion (balanced contrast)
		* - 'log': logarithmic proportion (keeps small messages readable alongside huge ones)
		*/
		function computeProportionalTokenSize(tokens, opts = {}) {
			const t = Math.max(0, Number(tokens) || 0);
			const scale = opts.scale === "log" || opts.scale === "linear" || opts.scale === "sqrt" ? opts.scale : "sqrt";
			const floorPx = opts.minPx != null && Number.isFinite(Number(opts.minPx)) ? Math.max(0, Number(opts.minPx)) : ZERO_LINE_FLOOR_PX;
			const refMax = Math.max(100, Number(opts.maxTokens ?? 4e3) || 4e3);
			const logOrder = Math.log10(Math.max(10, refMax));
			const defaultMaxSpan = Math.round(scale === "log" ? Math.max(84, Math.min(136, logOrder * 28)) : Math.max(104, Math.min(168, logOrder * 34)));
			const maxSpan = opts.maxPx != null && Number.isFinite(Number(opts.maxPx)) ? Math.max(floorPx, Number(opts.maxPx)) : defaultMaxSpan;
			if (t <= 0) return floorPx;
			let ratio = 0;
			if (scale === "linear") ratio = t / refMax;
			else if (scale === "sqrt") ratio = Math.sqrt(t) / Math.sqrt(refMax);
			else {
				const unit = 120;
				ratio = Math.log1p(t / unit) / Math.log1p(refMax / unit);
			}
			const raw = ratio * maxSpan;
			const clamped = Math.max(floorPx, Math.min(maxSpan * 1.15, raw));
			return Math.max(floorPx, Math.round(clamped * 2) / 2);
		}
		function computeDurationWidth(durationMs, { scale = "sqrt", maxDurationMs = 3e4, minW = 3, maxW = 48 } = {}) {
			const d = Number(durationMs);
			if (!Number.isFinite(d) || d <= 0) return Math.max(2, Math.round(minW));
			const refMax = Math.max(1e3, Number(maxDurationMs) || 3e4);
			let ratio = 0;
			if (scale === "linear") ratio = Math.min(1.15, d / refMax);
			else if (scale === "log") ratio = Math.log1p(d / 250) / Math.log1p(refMax / 250);
			else ratio = Math.sqrt(Math.min(1.25, d / refMax));
			const raw = minW + (maxW - minW) * Math.max(0, Math.min(1.15, ratio));
			return Math.max(Math.max(2, Math.round(minW)), Math.min(Math.round(maxW * 1.15), Math.round(raw)));
		}
		function computeRateHeight(rateTokPerSec, { scale = "sqrt", maxRate = 80, minPx = RATE_ZERO_FLOOR_PX, maxPx = RATE_MAX_HEIGHT_PX } = {}) {
			if (rateTokPerSec == null) return null;
			const r = Number(rateTokPerSec);
			if (!Number.isFinite(r) || r < 0) return null;
			const floorPx = minPx != null && Number.isFinite(Number(minPx)) ? Math.max(0, Number(minPx)) : RATE_ZERO_FLOOR_PX;
			const spanPx = Math.max(floorPx, Number(maxPx) || RATE_MAX_HEIGHT_PX);
			if (r === 0) return floorPx;
			const refMax = Math.max(10, Number(maxRate) || 80);
			let ratio = 0;
			if (scale === "linear") ratio = Math.min(1.15, r / refMax);
			else if (scale === "log") ratio = Math.log1p(r / 2) / Math.log1p(refMax / 2);
			else ratio = Math.sqrt(Math.min(1.25, r / refMax));
			const raw = spanPx * Math.max(0, Math.min(1.15, ratio));
			const clamped = Math.max(floorPx, Math.min(spanPx * 1.15, raw));
			return Math.max(floorPx, Math.round(clamped * 2) / 2);
		}
		function computeRobustRateCeiling(rates) {
			if (!Array.isArray(rates) || rates.length === 0) return 40;
			const sorted = rates.map((v) => Number(v)).filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
			if (sorted.length === 0) return 40;
			if (sorted.length <= 3) return Math.max(10, sorted[sorted.length - 1]);
			const quantile = (q) => {
				const pos = (sorted.length - 1) * q;
				const lo = Math.floor(pos);
				const hi = Math.ceil(pos);
				if (lo === hi) return sorted[lo];
				return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
			};
			const p50 = quantile(.5);
			const p75 = quantile(.75);
			const fence = Math.max(p75 * 2.5, p50 * 4, 120);
			return Math.max(10, Math.min(sorted[sorted.length - 1], fence));
		}
		function derivePlacementTimingMap(placements) {
			const byPlacementId = /* @__PURE__ */ new Map();
			const byChildObj = /* @__PURE__ */ new WeakMap();
			const byChildKey = /* @__PURE__ */ new Map();
			let maxDurationMs = 0;
			let maxRate = 0;
			const positiveRates = [];
			if (!Array.isArray(placements) || placements.length === 0) return {
				byPlacementId,
				byChildObj,
				byChildKey,
				maxDurationMs: 1e4,
				maxRate: 40
			};
			const toTs = (v) => {
				const n = Number(v);
				return Number.isFinite(n) && n > 0 ? n : null;
			};
			const toDur = (v) => {
				const n = Number(v);
				return Number.isFinite(n) && n > 0 ? n : null;
			};
			const recordMax = (entry) => {
				if (!entry || entry.isFixedUser) return;
				if (entry.durationMs != null && entry.durationMs > maxDurationMs) maxDurationMs = entry.durationMs;
				if (!entry.isNonModelStep && entry.rateTokPerSec != null && entry.rateTokPerSec > 0) {
					positiveRates.push(entry.rateTokPerSec);
					if (entry.rateTokPerSec > maxRate) maxRate = entry.rateTokPerSec;
				}
			};
			const computeRateFor = (tokens, durationMs) => {
				if (!(durationMs > 0)) return null;
				const tok = Number(tokens) || 0;
				if (tok <= 0) return 0;
				return tok / Math.max(MIN_RATE_DURATION_SEC, durationMs / 1e3);
			};
			const deriveChildren = (kids, initialPrevEndAt, ownerPid) => {
				let prevEndAt = initialPrevEndAt;
				let sumDurationMs = 0;
				let hasAnyDuration = false;
				let llmTokens = 0;
				let llmDurationMs = 0;
				let maxChildEndAt = null;
				let firstChildTs = null;
				for (let idx = 0; idx < kids.length; idx++) {
					const ch = kids[idx];
					if (!ch || typeof ch !== "object") continue;
					const ck = String(ch.kind || "").toLowerCase();
					const cTs = toTs(ch.createdAt);
					if (cTs != null && firstChildTs == null) firstChildTs = cTs;
					if (cTs != null && (maxChildEndAt == null || cTs > maxChildEndAt)) maxChildEndAt = cTs;
					if (ck === "user") {
						const entry = {
							durationMs: null,
							rateTokPerSec: null,
							durationSource: "user-fixed",
							isFixedUser: true,
							isNonModelStep: false,
							llmTokens: 0,
							llmDurationMs: 0
						};
						byChildObj.set(ch, entry);
						if (ch.key) byChildKey.set(String(ch.key), entry);
						if (cTs != null) prevEndAt = cTs;
						continue;
					}
					let childDur = toDur(ch.durationMs);
					let source = childDur != null ? "explicit" : "unknown";
					let nestedEndAt = cTs;
					const hasSubKids = Array.isArray(ch.children) && ch.children.length > 0;
					let sub = null;
					if (hasSubKids) {
						sub = deriveChildren(ch.children, prevEndAt, ownerPid);
						if (sub.maxChildEndAt != null && (nestedEndAt == null || sub.maxChildEndAt > nestedEndAt)) nestedEndAt = sub.maxChildEndAt;
						if (childDur == null && sub.hasAnyDuration && sub.sumDurationMs > 0) {
							childDur = sub.sumDurationMs;
							source = "children-agg";
						}
					}
					if (childDur == null && ck !== "tool-call" && ck !== "tool-result" && cTs != null && prevEndAt != null) {
						const dt = cTs - prevEndAt;
						if (dt >= (isLlmGenerationKind(ck) ? 100 : 1) && dt <= MAX_STEP_GAP_MS) {
							childDur = dt;
							source = "inferred-child";
						}
					}
					const isCompChild = ch.containerKind === "compression";
					const isGroupChild = ch.containerKind === "group" || ch.containerKind === "auto-group";
					const isContainerChild = isCompChild || isGroupChild || hasSubKids;
					let entryLlmTokens = 0;
					let entryLlmDurMs = 0;
					let rate = null;
					let isNonModelStep = false;
					if (isContainerChild) {
						entryLlmTokens = sub ? sub.llmTokens : 0;
						entryLlmDurMs = sub ? sub.llmDurationMs : 0;
						if (entryLlmTokens > 0) {
							rate = childDur != null ? computeRateFor(entryLlmTokens, childDur) : null;
							isNonModelStep = false;
						} else {
							rate = null;
							isNonModelStep = true;
						}
					} else if (isLlmGenerationKind(ck)) {
						const tok = ch.frozen ? ch.totalTokens || 0 : ch.effectiveTokens ?? ch.totalTokens ?? 0;
						entryLlmTokens = Math.max(0, Number(tok) || 0);
						entryLlmDurMs = childDur != null && childDur > 0 ? childDur : 0;
						rate = childDur != null ? computeRateFor(entryLlmTokens, childDur) : null;
						isNonModelStep = false;
					} else {
						entryLlmTokens = 0;
						entryLlmDurMs = 0;
						rate = null;
						isNonModelStep = true;
					}
					const entry = {
						durationMs: childDur,
						rateTokPerSec: rate,
						durationSource: source,
						isFixedUser: false,
						isNonModelStep,
						llmTokens: entryLlmTokens,
						llmDurationMs: entryLlmDurMs
					};
					byChildObj.set(ch, entry);
					if (ch.key) byChildKey.set(String(ch.key), entry);
					recordMax(entry);
					llmTokens += entryLlmTokens;
					llmDurationMs += entryLlmDurMs;
					if (childDur != null && childDur > 0) {
						sumDurationMs += childDur;
						hasAnyDuration = true;
					}
					const cTsAlreadyAtEnd = prevEndAt != null && childDur != null && cTs != null && cTs - prevEndAt >= childDur * .5;
					const childEnd = nestedEndAt != null ? childDur != null && source === "explicit" && cTs != null && !cTsAlreadyAtEnd ? Math.max(nestedEndAt, cTs + childDur) : nestedEndAt : prevEndAt != null && childDur != null ? prevEndAt + childDur : null;
					if (childEnd != null) {
						if (prevEndAt == null || childEnd > prevEndAt) prevEndAt = childEnd;
						if (maxChildEndAt == null || childEnd > maxChildEndAt) maxChildEndAt = childEnd;
					}
				}
				return {
					sumDurationMs,
					hasAnyDuration,
					llmTokens,
					llmDurationMs,
					maxChildEndAt,
					firstChildTs
				};
			};
			const pMap = /* @__PURE__ */ new Map();
			const pKids = /* @__PURE__ */ new Map();
			for (const p of placements) {
				const pid = resolvePlacementId(p);
				if (pid) pMap.set(pid, p);
			}
			const roots = [];
			for (const p of placements) {
				const pid = resolvePlacementId(p);
				if (!pid) continue;
				const par = p.parentId != null && pMap.has(String(p.parentId)) && String(p.parentId) !== pid ? String(p.parentId) : null;
				if (!par) roots.push(p);
				else {
					if (!pKids.has(par)) pKids.set(par, []);
					pKids.get(par).push(p);
				}
			}
			roots.sort(compareCreatedAsc);
			for (const kids of pKids.values()) kids.sort(compareCreatedAsc);
			const visited = /* @__PURE__ */ new Set();
			const walk = (p, parentEndAt, parentTurn) => {
				const pid = resolvePlacementId(p);
				if (!pid || visited.has(pid)) return;
				visited.add(pid);
				const pk = String(p.kind || "").toLowerCase();
				const pTs = toTs(p.createdAt);
				const pTurn = p.turn != null ? p.turn : null;
				const sameTurnOk = pTurn == null || parentTurn == null || pTurn === parentTurn;
				if (pk === "user") {
					byPlacementId.set(pid, {
						durationMs: null,
						rateTokPerSec: null,
						durationSource: "user-fixed",
						isFixedUser: true,
						isNonModelStep: false,
						llmTokens: 0,
						llmDurationMs: 0
					});
					const nextEnd = pTs != null ? pTs : parentEndAt;
					for (const ch of pKids.get(pid) || []) walk(ch, nextEnd, pTurn);
					return;
				}
				const isComp = Boolean(p.isCompressionGroup || p.semanticKind === "compression" || p.containerKind === "compression");
				const isGrp = Boolean(!isComp && (p.isGroup || p.isAutoGroup || p.semanticKind === "fold-group" || p.semanticKind === "auto-group" || p.containerKind === "group" || p.containerKind === "auto-group"));
				const hasKids = Array.isArray(p.containerChildren) && p.containerChildren.length > 0;
				const explicitDur = toDur(p.durationMs);
				const autoGroupDur = toDur(p.autoGroup?.durationMs);
				let childAgg = null;
				if (hasKids) {
					const seedPrev = sameTurnOk ? parentEndAt : null;
					childAgg = deriveChildren(p.containerChildren, seedPrev, pid);
				}
				let dur = null;
				let source = "unknown";
				if (explicitDur != null) {
					dur = explicitDur;
					source = "explicit";
				} else if (autoGroupDur != null) {
					dur = autoGroupDur;
					source = "auto-group";
				} else if (childAgg && childAgg.hasAnyDuration && childAgg.sumDurationMs > 0) {
					dur = childAgg.sumDurationMs;
					source = "children-agg";
				} else if (sameTurnOk && pTs != null && parentEndAt != null) {
					const dt = pTs - parentEndAt;
					if (dt > 0 && dt <= MAX_STEP_GAP_MS) {
						dur = dt;
						source = "inferred-delta";
					}
				}
				let entryLlmTokens = 0;
				let entryLlmDurMs = 0;
				let rate = null;
				let isNonModelStep = false;
				if (isComp || isGrp || hasKids) {
					entryLlmTokens = childAgg ? childAgg.llmTokens : 0;
					entryLlmDurMs = childAgg ? childAgg.llmDurationMs : 0;
					if (entryLlmTokens > 0) {
						rate = dur != null ? computeRateFor(entryLlmTokens, dur) : null;
						isNonModelStep = false;
					} else {
						rate = null;
						isNonModelStep = true;
					}
				} else if (isLlmGenerationKind(pk)) {
					const tok = p.omitted ? p.totalTokens ?? p.tokens ?? 0 : p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0;
					entryLlmTokens = Math.max(0, Number(tok) || 0);
					entryLlmDurMs = dur != null && dur > 0 ? dur : 0;
					rate = dur != null ? computeRateFor(entryLlmTokens, dur) : null;
					isNonModelStep = false;
				} else {
					entryLlmTokens = 0;
					entryLlmDurMs = 0;
					rate = null;
					isNonModelStep = true;
				}
				const entry = {
					durationMs: dur,
					rateTokPerSec: rate,
					durationSource: source,
					isFixedUser: false,
					isNonModelStep,
					llmTokens: entryLlmTokens,
					llmDurationMs: entryLlmDurMs
				};
				byPlacementId.set(pid, entry);
				recordMax(entry);
				let nextEnd = parentEndAt;
				if (childAgg && childAgg.maxChildEndAt != null) {
					const groupStart = childAgg.firstChildTs != null ? pTs != null ? Math.min(pTs, childAgg.firstChildTs) : childAgg.firstChildTs : pTs;
					const agEnd = groupStart != null && autoGroupDur != null ? groupStart + autoGroupDur : null;
					nextEnd = agEnd != null ? Math.max(childAgg.maxChildEndAt, agEnd) : childAgg.maxChildEndAt;
				} else if (pTs != null) {
					const tsAlreadyAtEnd = parentEndAt != null && autoGroupDur != null && pTs - parentEndAt >= autoGroupDur * .5;
					nextEnd = autoGroupDur != null && !tsAlreadyAtEnd ? Math.max(pTs, pTs + autoGroupDur) : pTs;
				} else if (parentEndAt != null && dur != null) nextEnd = parentEndAt + dur;
				const nextTurn = pTurn != null ? pTurn : parentTurn;
				for (const ch of pKids.get(pid) || []) walk(ch, nextEnd, nextTurn);
			};
			for (const r of roots) walk(r, null, null);
			const robustMaxRate = positiveRates.length > 0 ? computeRobustRateCeiling(positiveRates) : 40;
			return {
				byPlacementId,
				byChildObj,
				byChildKey,
				maxDurationMs: Math.max(1e3, maxDurationMs || 1e4),
				maxRate: Math.max(10, robustMaxRate),
				rawMaxRate: Math.max(10, maxRate || 40)
			};
		}
		function nodeDimensions(u, cfg = LAYOUT_CFG, direction = DEFAULT_LAYOUT_DIRECTION, tokenHeightOpt = null, itemGapOpt = null) {
			const s = cfg.sizes || LAYOUT_CFG.sizes;
			if (!u) return {
				w: 4,
				h: 18
			};
			if (u.kind === "workspace") return s.workspace;
			if (u.kind === "intent-group") return direction === "tb" ? {
				w: 26,
				h: 148
			} : {
				w: 204,
				h: 24
			};
			if (u.kind === "session") {
				if (u.mountedOnParent) {
					const span = u.hasInlineRail ? Math.max(20, Math.round(u.ownRailSpanW || u.ownRailSpanH || 36)) : Math.max(24, Math.round(u.mountedStubSpan || 36));
					return direction === "tb" ? {
						w: UNIFORM_BAR_HEIGHT,
						h: span
					} : {
						w: span,
						h: UNIFORM_BAR_HEIGHT
					};
				}
				const allTags = Array.isArray(u.intentTags) ? u.intentTags : [];
				const activeTags = filterActiveSessionIntents(allTags);
				const tagCount = activeTags.length > 0 ? activeTags.length : allTags.length > 0 ? 1 : 0;
				if (direction === "tb") {
					const baseTB = u.isMain ? s.sessionMainTB || {
						w: 26,
						h: 122
					} : s.sessionSubTB || {
						w: 24,
						h: 114
					};
					if (tagCount === 0) return baseTB;
					const extraH = tagCount === 1 ? 26 : tagCount === 2 ? 48 : 64;
					return {
						w: baseTB.w,
						h: baseTB.h + extraH
					};
				}
				const baseLR = u.isMain ? s.sessionMain : s.sessionSub;
				if (tagCount === 0) return baseLR;
				const extraW = tagCount === 1 ? 62 : tagCount === 2 ? 108 : 132;
				return {
					w: baseLR.w + extraW,
					h: baseLR.h
				};
			}
			if (u.kind === "window-anchor") return direction === "tb" ? s.windowAnchorTB || s.windowAnchor : s.windowAnchor;
			if (u.kind === "rail-anchor") {
				const hasHiddenSubs = (Number(u.hiddenSubCount) || 0) > 0;
				if (direction === "tb") return hasHiddenSubs ? {
					w: 88,
					h: 20
				} : s.railAnchorTB || {
					w: 66,
					h: 18
				};
				if (hasHiddenSubs) return {
					w: 108,
					h: 18
				};
				return u.isExpandedAll || u.anchorPosition === "after" ? s.railAnchorCompact || {
					w: 46,
					h: 18
				} : s.railAnchor || {
					w: 66,
					h: 18
				};
			}
			const normCfg = tokenHeightOpt ? normalizeTokenHeightConfig(tokenHeightOpt) : null;
			const vizMode = normCfg ? normCfg.mode : "uniform";
			const th = vizMode === "token" ? normCfg : null;
			const isRateMode = vizMode === "rate";
			const isZeroGap = (itemGapOpt != null ? normalizeItemGap(itemGapOpt) : tokenHeightOpt && tokenHeightOpt.gap != null ? normalizeItemGap(tokenHeightOpt.gap) : DEFAULT_ITEM_GAP) === 0;
			const flowW = (normalW, zeroPxW) => Math.max(2, Math.round(isZeroGap ? zeroPxW : normalW));
			const makeDualBar = (flowWidth, baseH = UNIFORM_BAR_HEIGHT, valH = 0) => {
				const b = Math.max(0, Number(baseH) || UNIFORM_BAR_HEIGHT);
				const v = Math.max(0, Number(valH) || 0);
				return {
					w: flowWidth,
					h: b + v,
					baseSpan: b,
					valSpan: v
				};
			};
			const propHeight = (tok, minH = ZERO_LINE_FLOOR_PX) => computeProportionalTokenSize(tok, {
				scale: th.scale,
				maxTokens: u._sessionMaxTokens || tokenHeightOpt && tokenHeightOpt.maxTokens || 4e3,
				minPx: minH
			});
			const rateDims = ({ fallbackW, fallbackZeroW, baseH = UNIFORM_BAR_HEIGHT, isChild = false }) => {
				const dur = u._durationMs;
				const rate = u._rateTokPerSec;
				const isNonModel = Boolean(u._isNonModelStep);
				const rw = dur != null && dur > 0 ? computeDurationWidth(dur, {
					scale: normCfg.scale,
					maxDurationMs: u._sessionMaxDurationMs || tokenHeightOpt && tokenHeightOpt.maxDurationMs || 3e4,
					minW: isChild ? 2 : 3,
					maxW: isChild ? 36 : 48
				}) : flowW(fallbackW, fallbackZeroW);
				const valH = isNonModel ? RATE_ZERO_FLOOR_PX : rate != null ? computeRateHeight(rate, {
					scale: normCfg.scale,
					maxRate: u._sessionMaxRate || tokenHeightOpt && tokenHeightOpt.maxRate || 80,
					minPx: RATE_ZERO_FLOOR_PX,
					maxPx: RATE_MAX_HEIGHT_PX
				}) : RATE_UNKNOWN_HEIGHT_PX;
				return makeDualBar(rw, baseH, valH);
			};
			let base;
			if (u.kind === "container-child") {
				const it = u.item || {};
				const ck = u.containerKind || it.containerKind;
				if (ck === "compression") {
					const baseC = u.isExpanded ? s.containerChildCompressionExpanded || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					} : s.containerChildCompressionCollapsed || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					const cw = flowW(baseC.w, Math.max(3, baseC.w - 1));
					if (isRateMode) base = rateDims({
						fallbackW: baseC.w,
						fallbackZeroW: Math.max(3, baseC.w - 1),
						baseH: baseC.h,
						isChild: true
					});
					else if (th) {
						const tok = it.summaryChild?.effectiveTokens ?? it.effectiveTokens ?? it.totalTokens ?? 0;
						base = makeDualBar(cw, baseC.h, propHeight(tok));
					} else base = makeDualBar(cw, baseC.h, 0);
				} else if (ck === "group" || ck === "auto-group") {
					const capBase = s.containerChildGroupCap || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					const colBase = s.containerChildGroupCollapsed || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					if (u.isExpanded) base = makeDualBar(flowW(capBase.w, Math.max(3, capBase.w - 1)), capBase.h, 0);
					else if (isRateMode) base = rateDims({
						fallbackW: colBase.w,
						fallbackZeroW: Math.max(3, colBase.w - 1),
						baseH: colBase.h,
						isChild: true
					});
					else if (th) {
						const tok = it.frozen ? it.totalTokens || 0 : it.effectiveTokens ?? it.totalTokens ?? 0;
						base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, propHeight(tok));
					} else base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, 0);
				} else {
					const ik = String(it.kind || "").toLowerCase();
					const isUserChild = ik === "user";
					const baseChild = isUserChild ? s.containerChildUser || {
						w: 7,
						h: UNIFORM_BAR_HEIGHT
					} : ik === "assistant" ? s.containerChildAssistant || {
						w: 5,
						h: UNIFORM_BAR_HEIGHT
					} : s.containerChild || {
						w: 3,
						h: UNIFORM_BAR_HEIGHT
					};
					const cw = flowW(baseChild.w, Math.max(2, baseChild.w - 1));
					const tok = it.frozen ? it.totalTokens || 0 : it.effectiveTokens ?? it.totalTokens ?? 0;
					if (isRateMode) base = isUserChild ? makeDualBar(cw, baseChild.h, 0) : rateDims({
						fallbackW: baseChild.w,
						fallbackZeroW: Math.max(2, baseChild.w - 1),
						baseH: baseChild.h,
						isChild: true
					});
					else base = th ? makeDualBar(cw, baseChild.h, propHeight(tok)) : makeDualBar(cw, baseChild.h, 0);
				}
			} else {
				const p = u.placement || {};
				const pk = String(p.kind || "").toLowerCase();
				if (p.omitted) {
					const baseOmit = s.ctxOmitted || {
						w: 3,
						h: UNIFORM_BAR_HEIGHT
					};
					const ow = flowW(baseOmit.w, Math.max(2, baseOmit.w - 1));
					if (isRateMode) base = pk === "user" ? makeDualBar(ow, baseOmit.h, 0) : rateDims({
						fallbackW: baseOmit.w,
						fallbackZeroW: Math.max(2, baseOmit.w - 1),
						baseH: baseOmit.h,
						isChild: false
					});
					else base = th ? makeDualBar(ow, baseOmit.h, propHeight(p.totalTokens ?? p.tokens ?? 0)) : makeDualBar(ow, baseOmit.h, 0);
				} else if (p.isCompressionGroup || p.semanticKind === "compression" || p.containerKind === "compression") {
					const baseComp = u.isExpanded ? s.ctxCompressionExpanded || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					} : s.ctxCompressionCollapsed || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					const cw = flowW(baseComp.w, Math.max(3, baseComp.w - 1));
					if (isRateMode) base = rateDims({
						fallbackW: baseComp.w,
						fallbackZeroW: Math.max(3, baseComp.w - 1),
						baseH: baseComp.h,
						isChild: false
					});
					else if (th) {
						const tok = p.summaryChild?.effectiveTokens ?? p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0;
						base = makeDualBar(cw, baseComp.h, propHeight(tok));
					} else base = makeDualBar(cw, baseComp.h, 0);
				} else if (p.isAutoGroup || p.semanticKind === "auto-group" || p.containerKind === "auto-group") {
					const capBase = s.ctxGroupCap || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					const colBase = s.ctxAutoGroupCollapsed || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					if (u.isExpanded) base = makeDualBar(flowW(capBase.w, Math.max(3, capBase.w - 1)), capBase.h, 0);
					else if (isRateMode) base = rateDims({
						fallbackW: colBase.w,
						fallbackZeroW: Math.max(3, colBase.w - 1),
						baseH: colBase.h,
						isChild: false
					});
					else if (th) {
						const tok = p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0;
						base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, propHeight(tok));
					} else base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, 0);
				} else if (p.isGroup || p.semanticKind === "fold-group" || p.containerKind === "group") {
					const capBase = s.ctxGroupCap || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					const colBase = s.ctxGroupCollapsed || {
						w: 4,
						h: UNIFORM_BAR_HEIGHT
					};
					if (u.isExpanded) base = makeDualBar(flowW(capBase.w, Math.max(3, capBase.w - 1)), capBase.h, 0);
					else if (isRateMode) base = rateDims({
						fallbackW: colBase.w,
						fallbackZeroW: Math.max(3, colBase.w - 1),
						baseH: colBase.h,
						isChild: false
					});
					else if (th) {
						const tok = p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0;
						base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, propHeight(tok));
					} else base = makeDualBar(flowW(colBase.w, Math.max(3, colBase.w - 1)), colBase.h, 0);
				} else {
					const baseNode = pk === "user" ? s.ctxUserNode || {
						w: 8,
						h: UNIFORM_BAR_HEIGHT
					} : pk === "assistant" ? s.ctxAssistantNode || {
						w: 6,
						h: UNIFORM_BAR_HEIGHT
					} : pk === "tool-pair" || pk === "tool-exchange" || pk === "tool" || pk === "tool-call" || pk === "tool-result" ? s.ctxToolNode || {
						w: 3,
						h: UNIFORM_BAR_HEIGHT
					} : s.ctxNode || {
						w: 3,
						h: UNIFORM_BAR_HEIGHT
					};
					const nw = flowW(baseNode.w, Math.max(2, baseNode.w - 1));
					const tok = p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0;
					if (isRateMode) base = pk === "user" ? makeDualBar(nw, baseNode.h, 0) : rateDims({
						fallbackW: baseNode.w,
						fallbackZeroW: Math.max(2, baseNode.w - 1),
						baseH: baseNode.h,
						isChild: false
					});
					else base = th ? makeDualBar(nw, baseNode.h, propHeight(tok)) : makeDualBar(nw, baseNode.h, 0);
				}
			}
			if (direction === "tb" && cfg.rotateTicksInTB) return {
				w: base.h,
				h: base.w,
				baseSpan: base.baseSpan,
				valSpan: base.valSpan
			};
			return base;
		}
		function isCompressionPlacement(p) {
			return Boolean(p && (p.isCompressionGroup || p.semanticKind === "compression" || p.containerKind === "compression"));
		}
		function isGroupPlacement(p) {
			return Boolean(p && !isCompressionPlacement(p) && (p.isGroup || p.semanticKind === "fold-group" || p.semanticKind === "auto-group" || p.containerKind === "group" || p.containerKind === "auto-group"));
		}
		function resolvePlacementId(p) {
			return p ? String(p.id ?? p.placementId ?? "") : "";
		}
		function collectContainerMaterialization(children, containerKind, placementId, parentKey, outOccurrences, activeChildKeySet, frozenChildKeySet) {
			if (!Array.isArray(children) || children.length === 0) return 0;
			let tokSum = 0;
			for (let i = 0; i < children.length; i++) {
				const ch = children[i];
				if (!ch) continue;
				const occKey = ch.key || `${parentKey}/${ch.slotId || i}`;
				if (containerKind === "compression" && (Boolean(ch.frozen) || ch.slotRole === "frozen")) {
					frozenChildKeySet.add(occKey);
					continue;
				}
				activeChildKeySet.add(occKey);
				const nestedKind = ch.containerKind || null;
				if (Boolean(nestedKind && Array.isArray(ch.children) && ch.children.length > 0)) tokSum += collectContainerMaterialization(ch.children, nestedKind, placementId, occKey, outOccurrences, activeChildKeySet, frozenChildKeySet);
				else {
					const t = Number(ch.effectiveTokens ?? ch.totalTokens ?? 0) || 0;
					tokSum += t;
					outOccurrences.push({
						placementId,
						nodeId: ch.nodeId || null,
						slotId: ch.slotId || null,
						occurrenceKey: occKey,
						kind: ch.kind || "node",
						slotRole: ch.slotRole || "member",
						tokens: t
					});
				}
			}
			return tokSum;
		}
		/**
		* Pure deterministic materialization for any selected branch tip.
		* Guarantees:
		*   - activePlacementIdSet = non-omitted placements on root -> tip path
		*   - omittedOnBranchSet = omitted placements on root -> tip path (excluded from model!)
		*   - fold/group children ARE materialized; compression frozen children are NEVER materialized
		*/
		function computeBranchMaterialization(placements, branchTipPlacementId = null) {
			const list = Array.isArray(placements) ? placements : [];
			if (list.length === 0) return {
				tipPlacementId: null,
				branchPathIds: [],
				branchPathSet: /* @__PURE__ */ new Set(),
				activePlacementIds: [],
				activePlacementIdSet: /* @__PURE__ */ new Set(),
				omittedOnBranchIds: [],
				omittedOnBranchSet: /* @__PURE__ */ new Set(),
				activeChildKeySet: /* @__PURE__ */ new Set(),
				frozenChildKeySet: /* @__PURE__ */ new Set(),
				effectiveOccurrences: [],
				effectiveTokens: 0,
				totalBranchTokens: 0
			};
			const byId = /* @__PURE__ */ new Map();
			for (const p of list) {
				const pid = resolvePlacementId(p);
				if (pid) byId.set(pid, p);
			}
			let tipId = branchTipPlacementId != null && byId.has(String(branchTipPlacementId)) ? String(branchTipPlacementId) : null;
			if (!tipId) {
				const cur = list.find((p) => p.isCursor);
				if (cur) tipId = resolvePlacementId(cur);
			}
			if (!tipId) {
				for (let i = list.length - 1; i >= 0; i--) if (list[i].isOnActivePath) {
					tipId = resolvePlacementId(list[i]);
					break;
				}
			}
			if (!tipId) tipId = resolvePlacementId(list[list.length - 1]);
			const revPath = [];
			const seen = /* @__PURE__ */ new Set();
			let curId = tipId;
			while (curId && byId.has(curId) && !seen.has(curId)) {
				seen.add(curId);
				revPath.push(curId);
				const p = byId.get(curId);
				const par = p.parentId != null ? String(p.parentId) : null;
				curId = par && par !== curId && byId.has(par) ? par : null;
			}
			revPath.reverse();
			const branchPathSet = new Set(revPath);
			const activePlacementIds = [];
			const activePlacementIdSet = /* @__PURE__ */ new Set();
			const omittedOnBranchIds = [];
			const omittedOnBranchSet = /* @__PURE__ */ new Set();
			const activeChildKeySet = /* @__PURE__ */ new Set();
			const frozenChildKeySet = /* @__PURE__ */ new Set();
			const effectiveOccurrences = [];
			let effectiveTokens = 0;
			let totalBranchTokens = 0;
			for (const pid of revPath) {
				const p = byId.get(pid);
				if (!p) continue;
				totalBranchTokens += Number(p.totalTokens ?? p.effectiveTokens ?? p.tokens ?? 0) || 0;
				if (p.omitted) {
					omittedOnBranchIds.push(pid);
					omittedOnBranchSet.add(pid);
					continue;
				}
				activePlacementIds.push(pid);
				activePlacementIdSet.add(pid);
				const isComp = isCompressionPlacement(p);
				const isGrp = isGroupPlacement(p);
				const hasChildren = Array.isArray(p.containerChildren) && p.containerChildren.length > 0;
				if ((isComp || isGrp) && hasChildren) {
					const childTok = collectContainerMaterialization(p.containerChildren, isComp ? "compression" : p.containerKind || "group", pid, p.occurrenceKey || `p:${pid}`, effectiveOccurrences, activeChildKeySet, frozenChildKeySet);
					const explicitTok = Number(p.effectiveTokens);
					effectiveTokens += Number.isFinite(explicitTok) && explicitTok > 0 ? explicitTok : childTok;
				} else {
					const tok = Number(p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0) || 0;
					effectiveTokens += tok;
					effectiveOccurrences.push({
						placementId: pid,
						nodeId: p.nodeId || null,
						slotId: p.slotId || null,
						occurrenceKey: p.occurrenceKey || `p:${pid}`,
						kind: p.kind || "node",
						slotRole: isComp ? "summary" : "placement",
						tokens: tok
					});
				}
			}
			return {
				tipPlacementId: tipId,
				branchPathIds: revPath,
				branchPathSet,
				activePlacementIds,
				activePlacementIdSet,
				omittedOnBranchIds,
				omittedOnBranchSet,
				activeChildKeySet,
				frozenChildKeySet,
				effectiveOccurrences,
				effectiveTokens,
				totalBranchTokens
			};
		}
		/**
		* Retained for backwards compatibility with callers & tests.
		*/
		function deriveClustersFromGraph(graph, activeSessionId) {
			if (Array.isArray(graph?.clusters) && graph.clusters.length > 0) return {
				clusters: graph.clusters,
				clusterBySessionId: graph.clusterBySessionId || {},
				defaultClusterId: graph.defaultClusterId || graph.clusters[0]?.id || null
			};
			const rawNodes = (graph?.nodes || []).filter((n) => n.kind === "session");
			if (!rawNodes.length) return {
				clusters: [],
				clusterBySessionId: {},
				defaultClusterId: null
			};
			const byId = new Map(rawNodes.map((n) => [n.id, n]));
			const childrenMap = /* @__PURE__ */ new Map();
			const mains = [];
			for (const n of rawNodes) {
				const pid = n.parentId && byId.has(n.parentId) && n.parentId !== n.id ? n.parentId : null;
				if (!pid || n.isMain) mains.push(n);
				else {
					if (!childrenMap.has(pid)) childrenMap.set(pid, []);
					childrenMap.get(pid).push(n);
				}
			}
			const clusterBySessionId = {};
			const clusters = mains.map((root) => {
				const members = [];
				const q = [root];
				const seen = /* @__PURE__ */ new Set();
				while (q.length) {
					const cur = q.shift();
					if (!cur || seen.has(cur.id)) continue;
					seen.add(cur.id);
					members.push(cur);
					for (const ch of childrenMap.get(cur.id) || []) q.push(ch);
				}
				let updatedAt = root.updatedAt || 0;
				let createdAt = root.createdAt || 0;
				let treeCount = 0;
				let placementCount = 0;
				let compressionGroupCount = 0;
				let groupCount = 0;
				let forkPointCount = 0;
				for (const m of members) {
					clusterBySessionId[m.id] = root.id;
					if ((m.updatedAt || 0) > updatedAt) updatedAt = m.updatedAt || 0;
					if (m.createdAt && (!createdAt || m.createdAt < createdAt)) createdAt = m.createdAt;
					if (m.hasContextTree) {
						treeCount += 1;
						placementCount += m.contextSummary?.placementCount || m.placementCount || 0;
						compressionGroupCount += m.contextSummary?.compressionGroupCount || m.contextSummary?.foldedCount || 0;
						groupCount += m.contextSummary?.groupCount || 0;
						forkPointCount += m.contextSummary?.forkPointCount || 0;
					}
				}
				return {
					id: root.id,
					rootSessionId: root.id,
					title: root.title,
					model: root.model || null,
					role: root.role || "main",
					sessionIds: members.map((m) => m.id),
					sessionCount: members.length,
					subSessionCount: Math.max(0, members.length - 1),
					hasContextTree: treeCount > 0,
					treeCount,
					placementCount,
					compressionGroupCount,
					groupCount,
					forkPointCount,
					containsActiveSession: Boolean(activeSessionId && members.some((m) => m.id === activeSessionId)),
					createdAt,
					updatedAt
				};
			});
			clusters.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0) || String(a.id).localeCompare(String(b.id)));
			return {
				clusters,
				clusterBySessionId,
				defaultClusterId: activeSessionId && clusterBySessionId[activeSessionId] || clusters.find((c) => c.hasContextTree)?.id || clusters[0]?.id || null
			};
		}
		function compareCreatedAsc(a, b) {
			const ta = Number(a?.createdAt ?? a?.updatedAt ?? a?.mtimeMs ?? 0) || 0;
			const tb = Number(b?.createdAt ?? b?.updatedAt ?? b?.mtimeMs ?? 0) || 0;
			if (ta !== tb) return ta - tb;
			return String(a?.id ?? "").localeCompare(String(b?.id ?? ""));
		}
		function compareCreatedDesc(a, b) {
			const ta = Number(a?.createdAt ?? a?.updatedAt ?? a?.mtimeMs ?? 0) || 0;
			const tb = Number(b?.createdAt ?? b?.updatedAt ?? b?.mtimeMs ?? 0) || 0;
			if (ta !== tb) return tb - ta;
			return String(a?.id ?? "").localeCompare(String(b?.id ?? ""));
		}
		function compareUpdatedDesc(a, b) {
			const ta = Number(a?.updatedAt ?? a?.createdAt ?? a?.mtimeMs ?? 0) || 0;
			const tb = Number(b?.updatedAt ?? b?.createdAt ?? b?.mtimeMs ?? 0) || 0;
			if (ta !== tb) return tb - ta;
			return compareCreatedDesc(a, b);
		}
		function computeTidyTreeLayout(graph, expandedTrees = {}, expandedContainers = {}, options = {}, cfg = LAYOUT_CFG) {
			const direction = options.direction === "tb" ? "tb" : "lr";
			const rawNodes = graph?.nodes || [];
			if (!rawNodes.length) return {
				direction,
				nodes: [],
				edges: [],
				byId: /* @__PURE__ */ new Map(),
				semanticById: /* @__PURE__ */ new Map(),
				parentMap: /* @__PURE__ */ new Map(),
				childrenMap: /* @__PURE__ */ new Map(),
				groupSpines: [],
				groupBrackets: [],
				compressionBays: [],
				virtualWindows: [],
				expandedRailBadges: [],
				projectionPlans: [],
				mountedSubagentLinks: [],
				mountedCommLinks: [],
				geometryIndex: {
					byAtomId: /* @__PURE__ */ new Map(),
					byOccurrenceKey: /* @__PURE__ */ new Map(),
					byPlacementId: /* @__PURE__ */ new Map(),
					byGroupId: /* @__PURE__ */ new Map(),
					lanes: /* @__PURE__ */ new Map(),
					projectSubRange: () => null
				},
				materializationsBySession: {},
				bounds: {
					minX: 0,
					minY: 0,
					maxX: 640,
					maxY: 440,
					width: 640,
					height: 440
				}
			};
			const activeSessionId = options.activeSessionId || graph?.activeSessionId || null;
			const selectedBranchTipBySession = options.selectedBranchTipBySession || {};
			options.expandedRuns;
			const tokenHeight = normalizeTokenHeightConfig(options.tokenHeight || options.tokenWidth);
			const itemGap = options.itemGap != null ? normalizeItemGap(options.itemGap) : options.tokenWidth && options.tokenWidth.enabled && options.tokenWidth.gap != null ? normalizeItemGap(options.tokenWidth.gap) : cfg.dxContextStep ?? DEFAULT_ITEM_GAP;
			Boolean(options.disableRunStack || tokenHeight.enabled);
			const windowOffsets = options.windowOffsets || {};
			const expandedWindowGroups = options.expandedWindowGroups || {};
			const intentLinksBySession = options.intentLinksBySession && typeof options.intentLinksBySession === "object" ? options.intentLinksBySession : null;
			const lensMode = options.lensMode === "intent" ? "intent" : "time";
			const intentHierarchy = options.intentHierarchy && typeof options.intentHierarchy === "object" ? options.intentHierarchy : null;
			const activeIntentFilterId = options.activeIntentFilterId ? String(options.activeIntentFilterId) : null;
			const collapsedIntentGroups = options.collapsedIntentGroups && typeof options.collapsedIntentGroups === "object" ? options.collapsedIntentGroups : {};
			const runningSessionSet = /* @__PURE__ */ new Set();
			if (options.runningSessionIds instanceof Set) {
				for (const sid of options.runningSessionIds) if (sid) runningSessionSet.add(String(sid));
			} else if (Array.isArray(options.runningSessionIds)) {
				for (const sid of options.runningSessionIds) if (sid) runningSessionSet.add(String(sid));
			}
			if (Array.isArray(graph?.runningSessionIds)) {
				for (const sid of graph.runningSessionIds) if (sid) runningSessionSet.add(String(sid));
			}
			const isSessRunning = (sess) => Boolean(sess && (sess.isRunning === true || runningSessionSet.has(sess.id)));
			const expandedSessionChildren = options.expandedSessionChildren || null;
			const collapsedSessionChildren = options.collapsedSessionChildren || {};
			const virtualWindowSize = Math.max(2, Number(options.virtualWindowSize ?? cfg.virtualWindowSize ?? DEFAULT_VIRTUAL_WINDOW_SIZE) || DEFAULT_VIRTUAL_WINDOW_SIZE);
			const hasExplicitRailCount = options.railWindowSize != null && Number.isFinite(Number(options.railWindowSize));
			const hasExplicitRailPx = options.railWindowPx != null && Number.isFinite(Number(options.railWindowPx));
			const railWindowSize = Math.max(4, Number(options.railWindowSize ?? cfg.railWindowSize ?? DEFAULT_RAIL_WINDOW_SIZE) || DEFAULT_RAIL_WINDOW_SIZE);
			const railWindowPx = Math.max(120, Number(hasExplicitRailPx ? options.railWindowPx : cfg.railWindowPx ?? DEFAULT_RAIL_WINDOW_PX) || DEFAULT_RAIL_WINDOW_PX);
			const explicitMaxRailCount = hasExplicitRailCount && !hasExplicitRailPx ? railWindowSize : null;
			const disableRailWindow = Boolean(options.disableRailWindow);
			Math.max(2, Number(options.runStackThreshold ?? cfg.runStackThreshold ?? RUN_STACK_THRESHOLD) || RUN_STACK_THRESHOLD);
			const pinnedVisiblePlacementIds = options.pinnedVisiblePlacementIds instanceof Set ? options.pinnedVisiblePlacementIds : new Set(Array.isArray(options.pinnedVisiblePlacementIds) ? options.pinnedVisiblePlacementIds : []);
			const pinnedDescriptors = Array.isArray(options.pinnedDescriptors) ? options.pinnedDescriptors : [];
			const pinnedAnchorDescriptor = options.pinnedAnchorDescriptor || null;
			const prevRailOffsets = options.prevRailOffsets && typeof options.prevRailOffsets === "object" ? options.prevRailOffsets : {};
			const rawById = /* @__PURE__ */ new Map();
			let rootData = null;
			for (const n of rawNodes) {
				rawById.set(n.id, n);
				if (n.id === "WORKSPACE_ROOT" || n.kind === "workspace") rootData = n;
			}
			if (!rootData) {
				rootData = {
					id: "WORKSPACE_ROOT",
					title: graph?.workspace || "Workspace",
					kind: "workspace"
				};
				rawById.set(rootData.id, rootData);
			}
			const sessionParent = /* @__PURE__ */ new Map();
			const sessionChildren = /* @__PURE__ */ new Map();
			for (const n of rawNodes) {
				if (n.id === rootData.id) continue;
				const pId = n.parentId && rawById.has(n.parentId) && n.parentId !== n.id ? n.parentId : n.parentSession && rawById.has(n.parentSession) && n.parentSession !== n.id ? n.parentSession : rootData.id;
				sessionParent.set(n.id, pId);
				if (!sessionChildren.has(pId)) sessionChildren.set(pId, []);
				sessionChildren.get(pId).push(n);
			}
			for (const [pId, kids] of sessionChildren.entries()) kids.sort(pId === rootData.id ? compareUpdatedDesc : compareCreatedDesc);
			const activeAncestorSet = /* @__PURE__ */ new Set();
			if (activeSessionId && rawById.has(activeSessionId)) {
				let cur = activeSessionId;
				const guard = /* @__PURE__ */ new Set();
				while (cur && !guard.has(cur)) {
					guard.add(cur);
					activeAncestorSet.add(cur);
					cur = sessionParent.get(cur) || null;
				}
			}
			function shouldShowChildrenOf(sid) {
				if (sid === rootData.id) return true;
				if (collapsedSessionChildren[sid]) return false;
				if (expandedSessionChildren && sid in expandedSessionChildren) return Boolean(expandedSessionChildren[sid]);
				if (expandedTrees[sid] && (sessionChildren.get(sid)?.length || 0) > 0) return true;
				return false;
			}
			function sliceVirtualWindow(groupKey, siblings) {
				const total = siblings.length;
				if (total === 0) return {
					items: [],
					start: 0,
					end: 0,
					total: 0,
					hiddenBefore: 0,
					hiddenAfter: 0,
					isExpandedAll: false,
					isWindowed: false
				};
				const isExpandedAll = Boolean(expandedWindowGroups[groupKey]);
				if (isExpandedAll || total <= virtualWindowSize) return {
					items: siblings,
					start: 0,
					end: total,
					total,
					hiddenBefore: 0,
					hiddenAfter: 0,
					isExpandedAll: isExpandedAll && total > virtualWindowSize,
					isWindowed: total > virtualWindowSize
				};
				const maxOffset = Math.max(0, total - virtualWindowSize);
				let offset;
				if (windowOffsets[groupKey] != null && Number.isFinite(Number(windowOffsets[groupKey]))) offset = Math.max(0, Math.min(maxOffset, Math.round(Number(windowOffsets[groupKey]))));
				else {
					let focusIdx = -1;
					for (let i = 0; i < total; i++) if (expandedTrees[siblings[i].id]) {
						focusIdx = i;
						break;
					}
					if (focusIdx < 0) {
						for (let i = 0; i < total; i++) if (activeAncestorSet.has(siblings[i].id)) {
							focusIdx = i;
							break;
						}
					}
					if (focusIdx < 0 || focusIdx < virtualWindowSize) offset = 0;
					else offset = Math.max(0, Math.min(maxOffset, focusIdx - Math.floor(virtualWindowSize / 2)));
				}
				const end = Math.min(total, offset + virtualWindowSize);
				return {
					items: siblings.slice(offset, end),
					start: offset,
					end,
					total,
					hiddenBefore: offset,
					hiddenAfter: Math.max(0, total - end),
					isExpandedAll: false,
					isWindowed: true
				};
			}
			const materializationsBySession = {};
			const semanticById = /* @__PURE__ */ new Map();
			const expandedGroupMetaMap = /* @__PURE__ */ new Map();
			const projectionPlans = [];
			const mountedSubagentLinks = [];
			const mountedCommLinks = [];
			let activeSessionTiming = null;
			const isCommSplitToolCall = (ch) => {
				if (!ch || ch.frozen || ch.slotRole === "frozen") return false;
				const k = String(ch.kind || "");
				const t = String(ch.title || ch.toolName || "");
				return k === "tool-call" && /^(send_message|agent\/message|subagent_message)$/i.test(t);
			};
			function buildContainerChildUnit(ch, sessionId, sessionTitle, parentTreeId, isParentMaterialized, isFrozenContext, nestDepth, ownerPlacement = null, ancestorChain = [], slotPath = [], isOwnerOnBranchPath = true, childPath = [], fallbackIndex = 0) {
				const key = ch.key || `${parentTreeId}/${ch.slotId || ch.position || 0}`;
				const cid = `cchild::${sessionId}::${key}`;
				const ck = ch.containerKind || null;
				const isComp = ck === "compression";
				const isGrp = ck === "group" || ck === "auto-group";
				const isExpanded = Boolean((isComp || isGrp) && Array.isArray(ch.children) && ch.children.length > 0) && Boolean(expandedContainers[cid]);
				const isFrozen = Boolean(isFrozenContext || ch.frozen || ch.slotRole === "frozen");
				const isMat = Boolean(isParentMaterialized && !isFrozen);
				const curSlotPath = ch.slotId ? [...slotPath, String(ch.slotId)] : [...slotPath];
				const stepIndex = Number.isInteger(Number(ch.position)) ? Number(ch.position) : fallbackIndex;
				const stepNodeId = ch.nodeId != null ? String(ch.nodeId) : "";
				const childStepRef = stepNodeId ? {
					index: stepIndex,
					expectedNodeId: stepNodeId
				} : null;
				const curChildPath = childStepRef ? [...childPath, childStepRef] : [...childPath];
				const ownerPlacementId = ownerPlacement ? resolvePlacementId(ownerPlacement) : "";
				const occurrenceKey = ch.occurrenceKey || ch.key || (ownerPlacementId && curSlotPath.length > 0 ? `p:${ownerPlacementId}/${curSlotPath.map((s) => `c:${s}`).join("/")}` : key);
				const semanticChildren = [];
				const retainedChildren = [];
				const frozenChildren = [];
				if (isExpanded) {
					if (isComp) {
						const frozenAncestor = [...ancestorChain, {
							treeNodeId: cid,
							ownerPlacementId,
							slotPath: curSlotPath,
							containerKind: ck,
							isCompression: true,
							needsFrozenReveal: true
						}];
						const retainedAncestor = [...ancestorChain, {
							treeNodeId: cid,
							ownerPlacementId,
							slotPath: curSlotPath,
							containerKind: ck,
							isCompression: true,
							needsFrozenReveal: false
						}];
						for (let subIdx = 0; subIdx < ch.children.length; subIdx++) {
							const sub = ch.children[subIdx];
							if (!sub) continue;
							if (sub.frozen || sub.slotRole === "frozen") frozenChildren.push(buildContainerChildUnit(sub, sessionId, sessionTitle, cid, false, true, nestDepth + 1, ownerPlacement, frozenAncestor, curSlotPath, isOwnerOnBranchPath, curChildPath, subIdx));
							else if (sub.slotRole !== "summary") retainedChildren.push(buildContainerChildUnit(sub, sessionId, sessionTitle, cid, isMat, isFrozen, nestDepth + 1, ownerPlacement, retainedAncestor, curSlotPath, isOwnerOnBranchPath, curChildPath, subIdx));
						}
					} else {
						const groupAncestor = [...ancestorChain, {
							treeNodeId: cid,
							ownerPlacementId,
							slotPath: curSlotPath,
							containerKind: ck,
							isCompression: false,
							needsFrozenReveal: false
						}];
						for (let subIdx = 0; subIdx < ch.children.length; subIdx++) {
							const sub = ch.children[subIdx];
							if (!sub) continue;
							semanticChildren.push(buildContainerChildUnit(sub, sessionId, sessionTitle, cid, isMat, isFrozen, nestDepth + 1, ownerPlacement, groupAncestor, curSlotPath, isOwnerOnBranchPath, curChildPath, subIdx));
						}
					}
				}
				const childTiming = activeSessionTiming ? activeSessionTiming.byChildObj.get(ch) : null;
				const unit = {
					id: cid,
					kind: "container-child",
					sessionId,
					sessionTitle,
					occurrenceKey,
					ownerPlacementId,
					ownerPlacement,
					...isCommSplitToolCall(ch) ? {
						placementId: ch.key ? String(ch.key) : cid,
						isCommSplitAtom: true,
						commTimeMs: Number(ch.createdAt || 0) || 0,
						commPreview: String(ch.summary || ch.preview || ch.title || "")
					} : {},
					slotPath: curSlotPath,
					parentSlotPath: [...slotPath],
					childStepRef,
					childPath: curChildPath,
					parentChildPath: [...childPath],
					ancestorChain,
					isOnBranchPath: isOwnerOnBranchPath,
					title: ch.title || ch.kind || ch.nodeId || cid,
					containerKind: ck,
					item: ch,
					isCompression: isComp,
					isGroup: isGrp,
					isExpanded,
					isFrozen,
					isInherited: Boolean(ch.inherited || ownerPlacement?.inherited),
					isMaterialized: isMat,
					nestDepth,
					_durationMs: childTiming ? childTiming.durationMs : null,
					_rateTokPerSec: childTiming ? childTiming.rateTokPerSec : null,
					_durationSource: childTiming ? childTiming.durationSource : "unknown",
					_isFixedUser: Boolean(childTiming && childTiming.isFixedUser),
					_isNonModelStep: Boolean(childTiming && childTiming.isNonModelStep),
					_llmTokens: childTiming ? childTiming.llmTokens || 0 : 0,
					semanticChildren,
					retainedChildren,
					frozenChildren,
					inlineChildren: [],
					frozenBayChildren: frozenChildren,
					branchChildren: []
				};
				semanticById.set(cid, unit);
				return unit;
			}
			function buildSessionContextRoots(sessionNode, placements, forkMeta = null, railBudgetOverride = null) {
				if (!Array.isArray(placements) || placements.length === 0) return [];
				const localRailWindowPx = railBudgetOverride != null ? Math.max(110, Math.round(Number(railBudgetOverride) || railWindowPx)) : railWindowPx;
				const mat = computeBranchMaterialization(placements, selectedBranchTipBySession[sessionNode.id] || null);
				materializationsBySession[sessionNode.id] = mat;
				const sessionTiming = derivePlacementTimingMap(placements);
				activeSessionTiming = sessionTiming;
				const sessionMaxDurationMs = sessionTiming.maxDurationMs;
				let sessionMaxRate = sessionTiming.maxRate;
				let forkBoundaryPid = null;
				let sawInherited = false;
				for (const p of placements) {
					if (!p) continue;
					const pid = resolvePlacementId(p);
					if (p.inherited) {
						sawInherited = true;
						forkBoundaryPid = pid;
					} else if (sawInherited) {
						forkBoundaryPid = pid;
						break;
					}
				}
				if (!forkBoundaryPid && forkMeta?.forkPlacementId) forkBoundaryPid = String(forkMeta.forkPlacementId);
				let sessionMaxTokens = 100;
				if (tokenHeight.enabled) {
					const visitChildTokens = (kids) => {
						if (!Array.isArray(kids)) return;
						for (const c of kids) {
							if (!c) continue;
							const ct = Number(c.frozen ? c.totalTokens || 0 : c.effectiveTokens ?? c.totalTokens ?? 0) || 0;
							if (ct > sessionMaxTokens) sessionMaxTokens = ct;
							if (Array.isArray(c.children) && c.children.length > 0) visitChildTokens(c.children);
						}
					};
					for (const p of placements) {
						if (!p) continue;
						const pt = Number(p.omitted ? p.totalTokens ?? p.tokens ?? 0 : p.effectiveTokens ?? p.tokens ?? p.totalTokens ?? 0) || 0;
						if (pt > sessionMaxTokens) sessionMaxTokens = pt;
						if (Array.isArray(p.containerChildren) && p.containerChildren.length > 0) visitChildTokens(p.containerChildren);
					}
				}
				const pMap = /* @__PURE__ */ new Map();
				const pKids = /* @__PURE__ */ new Map();
				for (const p of placements) {
					const pid = resolvePlacementId(p);
					if (pid) pMap.set(pid, p);
				}
				const roots = [];
				for (const p of placements) {
					const pid = resolvePlacementId(p);
					if (!pid) continue;
					const par = p.parentId != null && pMap.has(String(p.parentId)) && String(p.parentId) !== pid ? String(p.parentId) : null;
					if (!par) roots.push(p);
					else {
						if (!pKids.has(par)) pKids.set(par, []);
						pKids.get(par).push(p);
					}
				}
				roots.sort(compareCreatedAsc);
				for (const kids of pKids.values()) kids.sort(compareCreatedAsc);
				const seenP = /* @__PURE__ */ new Set();
				function buildUnitFromPlacement(p) {
					const pid = resolvePlacementId(p);
					if (!pid || seenP.has(pid)) return null;
					const isMat = mat.activePlacementIdSet.has(pid);
					seenP.add(pid);
					const cid = `ctx::${sessionNode.id}::${pid}`;
					const isComp = isCompressionPlacement(p);
					const isGrp = isGroupPlacement(p);
					const isExplicitExpanded = Boolean((isComp || isGrp) && Array.isArray(p.containerChildren) && p.containerChildren.length > 0) && Boolean(expandedContainers[cid]);
					const isExpanded = isExplicitExpanded;
					const isOmitted = Boolean(p.omitted);
					const isOnBranch = mat.branchPathSet.has(pid);
					const semanticChildren = [];
					const retainedChildren = [];
					const frozenChildren = [];
					if (isExplicitExpanded) {
						if (isComp) {
							const rootFrozenAnc = [{
								treeNodeId: cid,
								ownerPlacementId: pid,
								slotPath: [],
								containerKind: "compression",
								isCompression: true,
								needsFrozenReveal: true
							}];
							const rootRetainedAnc = [{
								treeNodeId: cid,
								ownerPlacementId: pid,
								slotPath: [],
								containerKind: "compression",
								isCompression: true,
								needsFrozenReveal: false
							}];
							for (let chIdx = 0; chIdx < p.containerChildren.length; chIdx++) {
								const ch = p.containerChildren[chIdx];
								if (!ch) continue;
								if (ch.frozen || ch.slotRole === "frozen") frozenChildren.push(buildContainerChildUnit(ch, sessionNode.id, sessionNode.title, cid, false, true, 1, p, rootFrozenAnc, [], isOnBranch, [], chIdx));
								else if (ch.slotRole !== "summary") retainedChildren.push(buildContainerChildUnit(ch, sessionNode.id, sessionNode.title, cid, isMat, false, 1, p, rootRetainedAnc, [], isOnBranch, [], chIdx));
							}
						} else {
							const rootGroupAnc = [{
								treeNodeId: cid,
								ownerPlacementId: pid,
								slotPath: [],
								containerKind: p.containerKind || (p.isAutoGroup ? "auto-group" : "group"),
								isCompression: false,
								needsFrozenReveal: false
							}];
							for (let chIdx = 0; chIdx < p.containerChildren.length; chIdx++) {
								const ch = p.containerChildren[chIdx];
								if (!ch) continue;
								semanticChildren.push(buildContainerChildUnit(ch, sessionNode.id, sessionNode.title, cid, isMat, false, 1, p, rootGroupAnc, [], isOnBranch, [], chIdx));
							}
						}
					}
					const branchChildren = (pKids.get(pid) || []).map((ch) => buildUnitFromPlacement(ch)).filter(Boolean);
					const pTiming = sessionTiming.byPlacementId.get(pid) || null;
					const unit = {
						id: cid,
						kind: "context",
						sessionId: sessionNode.id,
						sessionTitle: sessionNode.title,
						occurrenceKey: p.occurrenceKey || `p:${pid}`,
						title: p.title || p.label || p.kind || pid,
						placement: p,
						placementId: pid,
						containerKind: p.containerKind || (p.isAutoGroup ? "auto-group" : p.isGroup ? "group" : isComp ? "compression" : null),
						isCompression: isComp,
						isGroup: isGrp,
						isOmitted,
						isExpanded,
						isInherited: Boolean(p.inherited),
						isForkBoundary: Boolean(forkBoundaryPid && pid === forkBoundaryPid && sawInherited),
						isMaterialized: isMat,
						isOnBranchPath: isOnBranch,
						nestDepth: 0,
						_durationMs: pTiming ? pTiming.durationMs : null,
						_rateTokPerSec: pTiming ? pTiming.rateTokPerSec : null,
						_durationSource: pTiming ? pTiming.durationSource : "unknown",
						_isFixedUser: Boolean(pTiming && pTiming.isFixedUser),
						_isNonModelStep: Boolean(pTiming && pTiming.isNonModelStep),
						_llmTokens: pTiming ? pTiming.llmTokens || 0 : 0,
						semanticChildren,
						retainedChildren,
						frozenChildren,
						inlineChildren: [],
						frozenBayChildren: frozenChildren,
						branchChildren
					};
					semanticById.set(cid, unit);
					return unit;
				}
				const semanticRoots = roots.map((r) => buildUnitFromPlacement(r)).filter(Boolean);
				if (tokenHeight.mode === "rate") {
					const visibleRates = [];
					const collectVisibleRates = (u) => {
						if (!u) return;
						if (u.isGroup && u.isExpanded && Array.isArray(u.semanticChildren) && u.semanticChildren.length > 0) for (const ch of u.semanticChildren) collectVisibleRates(ch);
						else {
							if (!u._isFixedUser && !u._isNonModelStep && u._rateTokPerSec != null && u._rateTokPerSec > 0) visibleRates.push(u._rateTokPerSec);
							if (u.isCompression && u.isExpanded) {
								for (const rc of u.retainedChildren || []) collectVisibleRates(rc);
								for (const fc of u.frozenChildren || []) collectVisibleRates(fc);
							}
						}
						for (const bc of u.branchChildren || []) collectVisibleRates(bc);
					};
					for (const sr of semanticRoots) collectVisibleRates(sr);
					if (visibleRates.length > 0) sessionMaxRate = computeRobustRateCeiling(visibleRates);
				}
				function flowSpanOfAtom(a) {
					if (!a) return 4;
					if (tokenHeight.enabled && !a._sessionMaxTokens) a._sessionMaxTokens = sessionMaxTokens;
					if (tokenHeight.mode === "rate") {
						if (!a._sessionMaxDurationMs) a._sessionMaxDurationMs = sessionMaxDurationMs;
						if (!a._sessionMaxRate) a._sessionMaxRate = sessionMaxRate;
					}
					const d = nodeDimensions(a, cfg, direction, tokenHeight, itemGap);
					return Math.max(1, direction === "tb" ? d.h : d.w);
				}
				function projectFrozenBayChildren(frozenSemanticKids) {
					if (!Array.isArray(frozenSemanticKids) || frozenSemanticKids.length === 0) return [];
					const out = [];
					const compileFrozen = (u) => {
						if (!u) return;
						if (u.isGroup && u.isExpanded && u.semanticChildren.length > 0) {
							for (const ch of u.semanticChildren) compileFrozen(ch);
							return;
						}
						const atom = {
							...u,
							semanticNode: u,
							inlineChildren: [],
							frozenBayChildren: u.isCompression && u.isExpanded ? projectFrozenBayChildren(u.frozenChildren) : [],
							branchChildren: [],
							activeGroupIds: [],
							groupBracketIds: [],
							_sessionMaxTokens: tokenHeight.enabled ? sessionMaxTokens : void 0,
							_sessionMaxDurationMs: tokenHeight.mode === "rate" ? sessionMaxDurationMs : void 0,
							_sessionMaxRate: tokenHeight.mode === "rate" ? sessionMaxRate : void 0
						};
						out.push(atom);
					};
					for (const fc of frozenSemanticKids) compileFrozen(fc);
					if (!disableRailWindow && out.length > 1) {
						const bayBudgetPx = Math.max(160, Math.round(railWindowPx * .7));
						let accPx = 0;
						let keepCount = 0;
						for (let bi = out.length - 1; bi >= 0; bi--) {
							const sp = flowSpanOfAtom(out[bi]);
							const add = keepCount > 0 ? sp + itemGap : sp;
							if (keepCount > 0 && (accPx + add > bayBudgetPx || explicitMaxRailCount != null && keepCount >= explicitMaxRailCount)) break;
							accPx += add;
							keepCount++;
						}
						if (keepCount < out.length) {
							const bayTail = out.slice(out.length - Math.max(1, keepCount));
							for (let bi = 0; bi < Math.min(3, bayTail.length); bi++) bayTail[bi].railFadeLevel = 3 - bi;
							return bayTail;
						}
					}
					return out;
				}
				function projectSemanticUnitToAtoms(u, activeGroups = [], out = []) {
					if (!u) return out;
					const isExpandedGroup = Boolean(u.isGroup && u.isExpanded && Array.isArray(u.semanticChildren) && u.semanticChildren.length > 0);
					if (isExpandedGroup) {
						const nestDepth = activeGroups.length;
						const nextGroups = [...activeGroups, u.id];
						const startAtomIdx = out.length;
						for (const ch of u.semanticChildren) projectSemanticUnitToAtoms(ch, nextGroups, out);
						const memberAtoms = out.slice(startAtomIdx);
						if (memberAtoms.length > 0) {
							expandedGroupMetaMap.set(u.id, {
								id: u.id,
								semanticNode: u,
								sessionId: u.sessionId,
								containerKind: u.placement?.containerKind || u.containerKind || "group",
								title: u.title,
								memberCount: u.semanticChildren.length,
								totalAtomCount: memberAtoms.length,
								isMaterialized: Boolean(u.isMaterialized),
								isOnBranchPath: u.isOnBranchPath !== false,
								nestDepth,
								firstMemberAtomId: memberAtoms[0].id,
								lastMemberAtomId: memberAtoms[memberAtoms.length - 1].id,
								memberAtomIds: memberAtoms.map((m) => m.id)
							});
							return out;
						}
					}
					const atom = {
						...u,
						semanticNode: u,
						inlineChildren: [],
						frozenBayChildren: u.isCompression && u.isExpanded ? projectFrozenBayChildren(u.frozenChildren) : [],
						branchChildren: [],
						activeGroupIds: activeGroups.slice(),
						groupBracketIds: activeGroups.slice(),
						isGoldBlock: Boolean(u.isGroup && !isExpandedGroup),
						_sessionMaxTokens: tokenHeight.enabled ? sessionMaxTokens : void 0,
						_sessionMaxDurationMs: tokenHeight.mode === "rate" ? sessionMaxDurationMs : void 0,
						_sessionMaxRate: tokenHeight.mode === "rate" ? sessionMaxRate : void 0
					};
					out.push(atom);
					if (u.isCompression && u.isExpanded && Array.isArray(u.retainedChildren) && u.retainedChildren.length > 0) for (const rc of u.retainedChildren) projectSemanticUnitToAtoms(rc, activeGroups, out);
					return out;
				}
				function atomMatchesExactDescriptor(atom, desc) {
					if (!atom || !desc) return false;
					if (desc.occurrenceKey) {
						if (atom.occurrenceKey === desc.occurrenceKey) return true;
						if (atom.kind === "container-child" && atom.item?.occurrenceKey === desc.occurrenceKey) return true;
					}
					if (desc.placementId) {
						if (atom.kind === "context" && atom.placementId === desc.placementId) return true;
						if (atom.kind === "context-run" && Array.isArray(atom.occurrences) && atom.occurrences.some((o) => o.placementId === desc.placementId)) return true;
					}
					if (desc.nodeId) {
						if (atom.kind === "context" && atom.placement?.nodeId === desc.nodeId) return true;
						if (atom.kind === "container-child" && atom.item?.nodeId === desc.nodeId) return true;
					}
					if (desc.messageId && atom.kind === "context" && atom.placement?.messageId === desc.messageId) return true;
					if (desc.callId) {
						if (atom.kind === "container-child" && (atom.item?.callId === desc.callId || atom.item?.nodeId === desc.callId)) return true;
						if (atom.kind === "context" && placementHasCallId(atom.placement, desc.callId)) return true;
					}
					if (desc.groupKey && atom.kind === "context") {
						if (resolvePlacementId(atom.placement) === `dom_grp_${desc.groupKey}` || atom.placement?.nodeId === desc.groupKey) return true;
					}
					return false;
				}
				function atomMatchesExactPinned(atom) {
					if (!atom) return false;
					if (pinnedVisiblePlacementIds.size > 0) {
						if (atom.id && pinnedVisiblePlacementIds.has(atom.id)) return true;
						if (atom.occurrenceKey && pinnedVisiblePlacementIds.has(atom.occurrenceKey)) return true;
						if (atom.kind === "context" && atom.placementId && pinnedVisiblePlacementIds.has(atom.placementId)) return true;
						if (atom.kind === "context" && atom.placement?.nodeId && pinnedVisiblePlacementIds.has(atom.placement.nodeId)) return true;
						if (atom.kind === "context" && atom.placement?.messageId && pinnedVisiblePlacementIds.has(atom.placement.messageId)) return true;
						if (atom.kind === "container-child") {
							if (atom.item?.occurrenceKey && pinnedVisiblePlacementIds.has(atom.item.occurrenceKey)) return true;
							if (atom.item?.key && pinnedVisiblePlacementIds.has(atom.item.key)) return true;
							if (atom.item?.nodeId && pinnedVisiblePlacementIds.has(atom.item.nodeId)) return true;
							if (atom.item?.callId && pinnedVisiblePlacementIds.has(atom.item.callId)) return true;
						}
						if (atom.kind === "context-run" && Array.isArray(atom.occurrences)) {
							if (atom.occurrences.some((o) => pinnedVisiblePlacementIds.has(o.placementId))) return true;
						}
					}
					if (pinnedDescriptors.length > 0) {
						for (const desc of pinnedDescriptors) if (atomMatchesExactDescriptor(atom, desc)) return true;
					}
					return false;
				}
				function atomMatchesFuzzyDescriptor(atom, desc) {
					if (!atom || !desc || atom.kind !== "context") return false;
					if (!desc.normalizedText || desc.normalizedText.length < 12) return false;
					const pKind = atom.placement?.kind;
					if (desc.kind === "user" && pKind && pKind !== "user") return false;
					if (desc.kind === "assistant" && pKind && pKind !== "assistant") return false;
					const pNorm = normalizeMatchText(`${atom.placement?.summary || ""} ${atom.title || ""}`);
					if (!pNorm || pNorm.length < 12) return false;
					return pNorm.includes(desc.normalizedText) || desc.normalizedText.includes(pNorm);
				}
				function resolvePinnedRangeForAtoms(atoms) {
					if (!atoms || !atoms.length) return null;
					if (activeSessionId && sessionNode.id !== activeSessionId) return null;
					const hasIds = pinnedVisiblePlacementIds.size > 0;
					const hasDescs = pinnedDescriptors.length > 0 || Boolean(pinnedAnchorDescriptor);
					if (!hasIds && !hasDescs) return null;
					let firstIdx = -1;
					let lastIdx = -1;
					let anchorIdx = -1;
					for (let i = 0; i < atoms.length; i++) {
						const a = atoms[i];
						if (pinnedAnchorDescriptor && anchorIdx < 0 && atomMatchesExactDescriptor(a, pinnedAnchorDescriptor)) anchorIdx = i;
						if (atomMatchesExactPinned(a)) {
							if (firstIdx < 0) firstIdx = i;
							lastIdx = i;
						}
					}
					if (firstIdx < 0 && hasDescs) {
						const fuzzyPool = pinnedDescriptors.length > 0 ? pinnedDescriptors : pinnedAnchorDescriptor ? [pinnedAnchorDescriptor] : [];
						for (let i = 0; i < atoms.length; i++) {
							const a = atoms[i];
							if (pinnedAnchorDescriptor && anchorIdx < 0 && atomMatchesFuzzyDescriptor(a, pinnedAnchorDescriptor)) anchorIdx = i;
							if (fuzzyPool.some((d) => atomMatchesFuzzyDescriptor(a, d))) {
								if (firstIdx < 0) firstIdx = i;
								lastIdx = i;
							}
						}
					}
					if (anchorIdx < 0 && pinnedAnchorDescriptor?.turn != null) {
						const { turn, kind } = pinnedAnchorDescriptor;
						const isGroupKind = kind === "auto-group" || kind === "tool-pair" || kind === "container";
						const isContainerAtom = (atom) => {
							const pk = atom.placement?.kind;
							return pk === "container" || pk === "auto-group" || pk === "tool-pair" || Boolean(atom.placement?.isGroup) || Boolean(atom.isGroup);
						};
						const turnIdxs = [];
						for (let i = 0; i < atoms.length; i++) {
							const a = atoms[i];
							if (a.kind === "context" && Number(a.placement?.turn) === turn) turnIdxs.push(i);
						}
						if (turnIdxs.length > 0) {
							if (!kind || kind === "node") anchorIdx = turnIdxs[0];
							else if (isGroupKind) {
								const groupHit = turnIdxs.find((i) => isContainerAtom(atoms[i]));
								anchorIdx = groupHit != null ? groupHit : -1;
							} else {
								const kindHits = turnIdxs.filter((i) => atoms[i].placement?.kind === kind);
								if (kindHits.length > 0) anchorIdx = kind === "assistant" ? kindHits[kindHits.length - 1] : kindHits[0];
								else if (kind === "assistant") {
									const lastContainer = [...turnIdxs].reverse().find((i) => isContainerAtom(atoms[i]));
									anchorIdx = lastContainer != null ? lastContainer : turnIdxs[turnIdxs.length - 1];
								}
							}
						}
					}
					if (firstIdx < 0 && anchorIdx >= 0) {
						firstIdx = anchorIdx;
						lastIdx = anchorIdx;
					}
					if (firstIdx < 0) return null;
					if (anchorIdx < 0) anchorIdx = Math.floor((firstIdx + lastIdx) / 2);
					else {
						firstIdx = Math.min(firstIdx, anchorIdx);
						lastIdx = Math.max(lastIdx, anchorIdx);
					}
					return {
						firstIdx,
						lastIdx,
						anchorIdx
					};
				}
				function compileBranchSegment(startSemanticUnit) {
					if (!startSemanticUnit) return null;
					const semanticChain = [startSemanticUnit];
					let cur = startSemanticUnit;
					while (cur.branchChildren && cur.branchChildren.length === 1) {
						cur = cur.branchChildren[0];
						semanticChain.push(cur);
					}
					const tailSemantic = semanticChain[semanticChain.length - 1];
					const isForkTail = Boolean(tailSemantic.branchChildren && tailSemantic.branchChildren.length > 1);
					const compiledForkBranches = isForkTail ? tailSemantic.branchChildren.map((ch) => compileBranchSegment(ch)).filter(Boolean) : [];
					const windowableSemantics = isForkTail ? semanticChain.slice(0, -1) : semanticChain;
					const lockedTailAtoms = isForkTail ? projectSemanticUnitToAtoms(tailSemantic, [], []) : [];
					const fullAtoms = [];
					for (const su of windowableSemantics) projectSemanticUnitToAtoms(su, [], fullAtoms);
					let lockedTailEntry = null;
					if (lockedTailAtoms.length > 0) {
						for (let i = 0; i < lockedTailAtoms.length - 1; i++) lockedTailAtoms[i].branchChildren = [lockedTailAtoms[i + 1]];
						lockedTailAtoms[lockedTailAtoms.length - 1].branchChildren = compiledForkBranches;
						lockedTailEntry = lockedTailAtoms[0];
					}
					const total = fullAtoms.length;
					if (total === 0) return lockedTailEntry;
					const spans = new Array(total);
					const fullStart = new Array(total);
					const fullEnd = new Array(total);
					let cursor = 0;
					for (let i = 0; i < total; i++) {
						const sp = flowSpanOfAtom(fullAtoms[i]);
						spans[i] = sp;
						fullStart[i] = cursor;
						fullEnd[i] = cursor + sp;
						fullAtoms[i].fullIndex = i;
						fullAtoms[i].fullStart = fullStart[i];
						fullAtoms[i].fullEnd = fullEnd[i];
						fullAtoms[i].fullSpan = sp;
						cursor = fullEnd[i] + itemGap;
					}
					const totalSpanPx = total > 0 ? fullEnd[total - 1] : 0;
					const segKey = `rail::${sessionNode.id}::${startSemanticUnit.id}`;
					const linkLinearAtoms = (atoms, tailNext) => {
						for (let i = 0; i < atoms.length; i++) atoms[i].branchChildren = i + 1 < atoms.length ? [atoms[i + 1]] : tailNext ? [tailNext] : [];
						return atoms[0];
					};
					if (disableRailWindow || total <= 1) {
						projectionPlans.push({
							groupKey: segKey,
							sessionId: sessionNode.id,
							direction,
							fullAtomsCount: total,
							totalSpanPx,
							windowStart: 0,
							windowEnd: total,
							visibleCount: total,
							maxOffset: 0,
							pixelBudget: localRailWindowPx,
							visiblePx: totalSpanPx,
							isWindowed: false,
							isExpandedAll: false,
							prefixSums: {
								fullStart,
								fullEnd,
								spans
							}
						});
						return linkLinearAtoms(fullAtoms, lockedTailEntry);
					}
					if (!(explicitMaxRailCount != null && total > explicitMaxRailCount) && !((explicitMaxRailCount == null || hasExplicitRailPx || railBudgetOverride != null) && totalSpanPx > localRailWindowPx)) {
						projectionPlans.push({
							groupKey: segKey,
							sessionId: sessionNode.id,
							direction,
							fullAtomsCount: total,
							totalSpanPx,
							windowStart: 0,
							windowEnd: total,
							visibleCount: total,
							maxOffset: 0,
							pixelBudget: localRailWindowPx,
							visiblePx: totalSpanPx,
							isWindowed: false,
							isExpandedAll: false,
							prefixSums: {
								fullStart,
								fullEnd,
								spans
							}
						});
						return linkLinearAtoms(fullAtoms, lockedTailEntry);
					}
					if (Boolean(expandedWindowGroups[segKey])) {
						expandedRailBadges.push({
							groupKey: segKey,
							anchorNodeId: fullAtoms[0].id,
							totalCount: total,
							windowSize: Math.min(total, explicitMaxRailCount || total),
							pixelBudget: localRailWindowPx,
							direction
						});
						projectionPlans.push({
							groupKey: segKey,
							sessionId: sessionNode.id,
							direction,
							fullAtomsCount: total,
							totalSpanPx,
							windowStart: 0,
							windowEnd: total,
							visibleCount: total,
							maxOffset: 0,
							pixelBudget: localRailWindowPx,
							visiblePx: totalSpanPx,
							isWindowed: true,
							isExpandedAll: true,
							prefixSums: {
								fullStart,
								fullEnd,
								spans
							}
						});
						return linkLinearAtoms(fullAtoms, lockedTailEntry);
					}
					const beforeDims = nodeDimensions({
						kind: "rail-anchor",
						anchorPosition: "before"
					}, cfg, direction);
					const afterDims = nodeDimensions({
						kind: "rail-anchor",
						anchorPosition: "after"
					}, cfg, direction);
					const beforeAnchorSpan = (direction === "tb" ? beforeDims.h : beforeDims.w) + itemGap;
					const afterAnchorSpan = (direction === "tb" ? afterDims.h : afterDims.w) + itemGap;
					const usePixelCap = explicitMaxRailCount == null || hasExplicitRailPx || railBudgetOverride != null;
					const innerBudgetSingle = Math.max(80, localRailWindowPx - beforeAnchorSpan);
					const innerBudgetDual = Math.max(64, localRailWindowPx - beforeAnchorSpan - afterAnchorSpan);
					const spanOfRange = (sIdx, eIdx) => eIdx <= sIdx ? 0 : fullEnd[eIdx - 1] - fullStart[sIdx];
					const computeTailStart = () => {
						let count = 0;
						let start = total;
						for (let i = total - 1; i >= 0; i--) {
							const rangePx = spanOfRange(i, total);
							if (count > 0) {
								if (explicitMaxRailCount != null && count >= explicitMaxRailCount) break;
								if (usePixelCap && rangePx > innerBudgetSingle) break;
							}
							count++;
							start = i;
						}
						return Math.max(0, start);
					};
					const fitForwardEnd = (startIdx) => {
						const hasBefore = startIdx > 0;
						const budgetIfNoAfter = Math.max(80, localRailWindowPx - (hasBefore ? beforeAnchorSpan : 0));
						const remCnt = total - startIdx;
						const remPx = spanOfRange(startIdx, total);
						if ((explicitMaxRailCount == null || remCnt <= explicitMaxRailCount) && (!usePixelCap || remPx <= budgetIfNoAfter)) return total;
						const budgetWithAfter = hasBefore ? innerBudgetDual : Math.max(80, localRailWindowPx - afterAnchorSpan);
						let count = 0;
						let endIdx = startIdx;
						for (let i = startIdx; i < total; i++) {
							const rangePx = spanOfRange(startIdx, i + 1);
							if (count > 0) {
								if (explicitMaxRailCount != null && count >= explicitMaxRailCount) break;
								if (usePixelCap && rangePx > budgetWithAfter) break;
							}
							count++;
							endIdx = i + 1;
						}
						return Math.max(startIdx + 1, Math.min(total, endIdx));
					};
					const walkBackOffset = (targetIdx, targetLeadPx, targetLeadCount = null) => {
						let backCnt = 0;
						let cand = Math.max(0, Math.min(total - 1, targetIdx));
						for (let i = cand - 1; i >= 0; i--) {
							const backPx = spanOfRange(i, targetIdx + 1);
							if (explicitMaxRailCount != null && targetLeadCount != null && backCnt + 1 >= targetLeadCount) break;
							if (usePixelCap && backPx > targetLeadPx) break;
							backCnt++;
							cand = i;
						}
						cand = Math.max(0, Math.min(maxOffset, cand));
						while (cand < maxOffset && fitForwardEnd(cand) <= targetIdx) cand++;
						return Math.max(0, Math.min(maxOffset, cand));
					};
					const maxOffset = computeTailStart();
					let offset;
					if (windowOffsets[segKey] != null && Number.isFinite(Number(windowOffsets[segKey]))) offset = Math.max(0, Math.min(maxOffset, Math.round(Number(windowOffsets[segKey]))));
					else {
						const prevOff = prevRailOffsets[segKey] != null && Number.isFinite(Number(prevRailOffsets[segKey])) ? Math.max(0, Math.min(maxOffset, Math.round(Number(prevRailOffsets[segKey])))) : null;
						const pinnedRange = resolvePinnedRangeForAtoms(fullAtoms);
						if (!pinnedRange) offset = prevOff != null ? prevOff : maxOffset;
						else if (prevOff == null) {
							const initLeadCount = explicitMaxRailCount != null ? Math.max(1, Math.floor(explicitMaxRailCount * .45)) : null;
							let cand = walkBackOffset(pinnedRange.anchorIdx, innerBudgetDual * .45, initLeadCount);
							if (cand > 0 && usePixelCap && spanOfRange(0, cand) <= beforeAnchorSpan) {
								const end0 = fitForwardEnd(0);
								if (end0 >= total || pinnedRange.lastIdx < end0 && spanOfRange(pinnedRange.lastIdx + 1, end0) >= 16) cand = 0;
							}
							offset = cand;
						} else {
							const prevEnd = fitForwardEnd(prevOff);
							const prevVisPx = spanOfRange(prevOff, prevEnd);
							const prevVisCount = Math.max(1, prevEnd - prevOff);
							const edgeMarginPx = Math.min(56, Math.max(16, Math.round(prevVisPx * .14)));
							const edgeMarginCount = Math.min(3, Math.max(1, Math.floor(prevVisCount * .15)));
							const vpSpanPx = spanOfRange(pinnedRange.firstIdx, pinnedRange.lastIdx + 1);
							const vpCount = pinnedRange.lastIdx - pinnedRange.firstIdx + 1;
							const vpTooWideForSafeZone = usePixelCap && vpSpanPx > Math.max(24, prevVisPx - edgeMarginPx * 2.2) || explicitMaxRailCount != null && vpCount > Math.max(1, prevVisCount - edgeMarginCount * 2);
							const trackFirst = vpTooWideForSafeZone ? pinnedRange.anchorIdx : pinnedRange.firstIdx;
							const trackLast = vpTooWideForSafeZone ? pinnedRange.anchorIdx : pinnedRange.lastIdx;
							const leftOk = prevOff === 0 || trackFirst >= prevOff && (!usePixelCap || spanOfRange(prevOff, trackFirst) >= edgeMarginPx) && (explicitMaxRailCount == null || trackFirst - prevOff >= edgeMarginCount);
							const rightOk = prevEnd >= total || trackLast < prevEnd && (!usePixelCap || spanOfRange(trackLast + 1, prevEnd) >= edgeMarginPx) && (explicitMaxRailCount == null || prevEnd - 1 - trackLast >= edgeMarginCount);
							if (leftOk && rightOk) offset = prevOff;
							else if (!leftOk && rightOk) {
								const leadCount = explicitMaxRailCount != null ? Math.max(1, Math.floor(explicitMaxRailCount * .35)) : null;
								let cand = walkBackOffset(trackFirst, innerBudgetDual * .35, leadCount);
								cand = Math.min(prevOff, cand);
								if (cand > 0 && usePixelCap && spanOfRange(0, cand) <= beforeAnchorSpan) {
									const end0 = fitForwardEnd(0);
									if (end0 >= total || trackLast < end0 && spanOfRange(trackLast + 1, end0) >= edgeMarginPx) cand = 0;
								}
								offset = Math.max(0, Math.min(maxOffset, cand));
							} else if (!rightOk && leftOk) {
								const leadCount = explicitMaxRailCount != null ? Math.max(1, Math.floor(explicitMaxRailCount * .65)) : null;
								let cand = walkBackOffset(trackLast, innerBudgetDual * .65, leadCount);
								cand = Math.max(prevOff, cand);
								while (cand < maxOffset && fitForwardEnd(cand) <= trackLast) cand++;
								offset = Math.max(0, Math.min(maxOffset, cand));
							} else {
								const centerCount = explicitMaxRailCount != null ? Math.max(1, Math.floor(explicitMaxRailCount * .45)) : null;
								offset = walkBackOffset(pinnedRange.anchorIdx, innerBudgetDual * .45, centerCount);
							}
						}
					}
					const end = fitForwardEnd(offset);
					const visible = fullAtoms.slice(offset, end);
					const dynamicWindowCount = Math.max(1, visible.length);
					const hiddenBefore = offset;
					const hiddenAfter = Math.max(0, total - end);
					const visiblePx = spanOfRange(offset, end);
					const memberIds = [];
					for (let i = 0; i < visible.length; i++) {
						const a = visible[i];
						memberIds.push(a.id);
						a.railWindowGroupKey = segKey;
						let fadeLevel = 0;
						if (hiddenBefore > 0 && i < 3) fadeLevel = Math.max(fadeLevel, 3 - i);
						if (hiddenAfter > 0 && i >= visible.length - 3) fadeLevel = Math.max(fadeLevel, 3 - (visible.length - 1 - i));
						a.railFadeLevel = fadeLevel;
						a.branchChildren = i + 1 < visible.length ? [visible[i + 1]] : [];
					}
					const lastVis = visible[visible.length - 1];
					let afterAnchor = null;
					if (hiddenAfter > 0) {
						afterAnchor = {
							id: `rwin_after::${segKey}`,
							kind: "rail-anchor",
							anchorPosition: "after",
							groupKey: segKey,
							railWindowGroupKey: segKey,
							sessionId: sessionNode.id,
							sessionTitle: sessionNode.title,
							title: `后方还有 ${hiddenAfter} 步`,
							hiddenCount: hiddenAfter,
							totalCount: total,
							windowSize: dynamicWindowCount,
							maxOffset,
							pixelBudget: railWindowPx,
							visiblePx,
							offset,
							isExpandedAll: false,
							isMaterialized: lastVis.isMaterialized,
							isOnBranchPath: lastVis.isOnBranchPath,
							isOmitted: false,
							isCompression: false,
							isGroup: false,
							isExpanded: false,
							inlineChildren: [],
							frozenBayChildren: [],
							branchChildren: lockedTailEntry ? [lockedTailEntry] : []
						};
						memberIds.push(afterAnchor.id);
						lastVis.branchChildren = [afterAnchor];
					} else if (lockedTailEntry) lastVis.branchChildren = [lockedTailEntry];
					let entryAtom = visible[0];
					if (hiddenBefore > 0) {
						const beforeAnchor = {
							id: `rwin_before::${segKey}`,
							kind: "rail-anchor",
							anchorPosition: "before",
							groupKey: segKey,
							railWindowGroupKey: segKey,
							sessionId: sessionNode.id,
							sessionTitle: sessionNode.title,
							title: `前方折叠 ${hiddenBefore} 步`,
							hiddenCount: hiddenBefore,
							totalCount: total,
							windowSize: dynamicWindowCount,
							maxOffset,
							pixelBudget: railWindowPx,
							visiblePx,
							offset,
							isExpandedAll: false,
							isMaterialized: visible[0].isMaterialized,
							isOnBranchPath: visible[0].isOnBranchPath,
							isOmitted: false,
							isCompression: false,
							isGroup: false,
							isExpanded: false,
							inlineChildren: [],
							frozenBayChildren: [],
							branchChildren: [visible[0]]
						};
						memberIds.unshift(beforeAnchor.id);
						entryAtom = beforeAnchor;
					}
					entryAtom.railWindowMeta = {
						groupKey: segKey,
						totalCount: total,
						windowSize: dynamicWindowCount,
						maxOffset,
						pixelBudget: railWindowPx,
						visiblePx,
						offset,
						hiddenBefore,
						hiddenAfter,
						isExpandedAll: false,
						memberIds
					};
					const placementIndexById = /* @__PURE__ */ new Map();
					for (let i = 0; i < fullAtoms.length; i++) {
						const a = fullAtoms[i];
						if (!a) continue;
						const pid = a.placementId || a.ownerPlacementId || a.placement && resolvePlacementId(a.placement) || null;
						if (pid && !placementIndexById.has(String(pid))) placementIndexById.set(String(pid), i);
					}
					projectionPlans.push({
						groupKey: segKey,
						sessionId: sessionNode.id,
						direction,
						fullAtomsCount: total,
						totalSpanPx,
						windowStart: offset,
						windowEnd: end,
						visibleCount: dynamicWindowCount,
						maxOffset,
						pixelBudget: railWindowPx,
						visiblePx,
						isWindowed: true,
						isExpandedAll: false,
						beforeAnchorId: hiddenBefore > 0 ? `rwin_before::${segKey}` : null,
						afterAnchorId: hiddenAfter > 0 ? `rwin_after::${segKey}` : null,
						firstVisibleAtomId: visible[0]?.id || null,
						lastVisibleAtomId: visible[visible.length - 1]?.id || null,
						placementIndexById,
						prefixSums: {
							fullStart,
							fullEnd,
							spans
						}
					});
					return entryAtom;
				}
				return semanticRoots.map((r) => compileBranchSegment(r)).filter(Boolean);
			}
			const flatNodes = [];
			const flatEdges = [];
			const byId = /* @__PURE__ */ new Map();
			const parentMap = /* @__PURE__ */ new Map();
			const childrenMap = /* @__PURE__ */ new Map();
			const groupSpines = [];
			const groupBrackets = [];
			const compressionBays = [];
			const virtualWindows = [];
			const pendingRailWindows = [];
			const expandedRailBadges = [];
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			function registerFlatNode(flat, parentId) {
				flatNodes.push(flat);
				byId.set(flat.id, flat);
				if (!childrenMap.has(flat.id)) childrenMap.set(flat.id, []);
				if (parentId) {
					parentMap.set(flat.id, parentId);
					if (!childrenMap.has(parentId)) childrenMap.set(parentId, []);
					childrenMap.get(parentId).push(flat.id);
				}
				if (flat.x - flat.w / 2 < minX) minX = flat.x - flat.w / 2;
				if (flat.x + flat.w / 2 > maxX) maxX = flat.x + flat.w / 2;
				if (flat.y - flat.h / 2 < minY) minY = flat.y - flat.h / 2;
				if (flat.y + flat.h / 2 > maxY) maxY = flat.y + flat.h / 2;
			}
			function pushEdge(edge) {
				flatEdges.push(edge);
			}
			function measureContextUnitLR(u) {
				const dims = nodeDimensions(u, cfg, "lr", tokenHeight, itemGap);
				u.w = dims.w;
				u.h = dims.h;
				u.baseSpan = dims.baseSpan != null ? dims.baseSpan : u.h;
				u.valSpan = dims.valSpan != null ? dims.valSpan : 0;
				const stepGap = itemGap;
				const omittedDrop = cfg.omittedDrop ?? 9;
				const bypassHeadroom = cfg.bypassHeadroom ?? 11;
				const bracketPad = cfg.groupBracketPad ?? 5;
				const bayOffset = cfg.frozenBayOffset ?? 24;
				const bayPad = cfg.frozenBayPad ?? 6;
				const forkGap = cfg.forkGapV ?? 14;
				const capHeadroom = tokenHeight.enabled ? 2 : 0;
				const baselineBottomPad = 10;
				let inlineW = u.w;
				let inlineTop = u.isOmitted ? Math.max(4, bypassHeadroom) : u.valSpan + capHeadroom + (u.valSpan > 0 ? 0 : 2);
				let inlineBottom = u.isOmitted ? omittedDrop + u.h + 2 : u.baseSpan + baselineBottomPad;
				for (const ic of u.inlineChildren) {
					measureContextUnitLR(ic);
					inlineW += itemGap + ic.unitW;
					if (ic.unitTop > inlineTop) inlineTop = ic.unitTop;
					if (ic.unitBottom > inlineBottom) inlineBottom = ic.unitBottom;
				}
				if (u.isGroup && u.isExpanded && u.inlineChildren.length > 0) {
					const extra = bracketPad + (u.nestDepth || 0) * 2;
					inlineTop += extra;
					inlineBottom += extra;
				}
				let bayW = 0;
				let bayTop = 0;
				let bayBaseBottom = 0;
				if (u.isCompression && u.isExpanded && u.frozenBayChildren.length > 0) {
					for (let i = 0; i < u.frozenBayChildren.length; i++) {
						const fc = u.frozenBayChildren[i];
						measureContextUnitLR(fc);
						if (i > 0) bayW += itemGap;
						bayW += fc.unitW;
						if (fc.unitTop > bayTop) bayTop = fc.unitTop;
						const fcBaseBottom = fc.bayCenterOffset > 0 ? Math.max(fc.baseSpan || UNIFORM_BAR_HEIGHT, fc.unitBottom) : fc.baseSpan || UNIFORM_BAR_HEIGHT;
						if (fcBaseBottom > bayBaseBottom) bayBaseBottom = fcBaseBottom;
					}
					const totalBayW = bayW + bayPad * 2;
					const bayCenterOffset = Math.max(bayOffset, (u.baseSpan || UNIFORM_BAR_HEIGHT) + 12);
					u.bayCenterOffset = bayCenterOffset;
					u.bayInnerW = bayW;
					u.bayTopExtent = bayTop;
					u.bayBaseBottom = bayBaseBottom;
					u.bayBottomExtent = bayBaseBottom;
					u.unitW = Math.max(inlineW, totalBayW);
					u.unitTop = Math.max(inlineTop, bayTop - bayCenterOffset);
					u.unitBottom = Math.max(inlineBottom, bayCenterOffset + bayBaseBottom + 6);
				} else {
					u.bayCenterOffset = 0;
					u.bayInnerW = 0;
					u.bayBaseBottom = 0;
					u.unitW = inlineW;
					u.unitTop = inlineTop;
					u.unitBottom = inlineBottom;
				}
				if (!u.branchChildren.length) {
					u.subtreeTop = u.unitTop;
					u.subtreeBottom = u.unitBottom;
					u.subtreeH = u.subtreeTop + u.subtreeBottom;
					return u.subtreeH;
				}
				for (const ch of u.branchChildren) measureContextUnitLR(ch);
				const c0 = u.branchChildren[0];
				c0.relRailY = 0;
				let topAbove = Math.max(u.unitTop, c0.subtreeTop);
				let cursorBelow = Math.max(u.unitBottom, c0.subtreeBottom);
				for (let i = 1; i < u.branchChildren.length; i++) {
					const ci = u.branchChildren[i];
					cursorBelow += forkGap;
					ci.relRailY = cursorBelow + ci.subtreeTop;
					cursorBelow = ci.relRailY + ci.subtreeBottom;
				}
				u.subtreeTop = topAbove;
				u.subtreeBottom = cursorBelow;
				u.subtreeH = u.subtreeTop + u.subtreeBottom;
				u.stepGap = u.branchChildren.length > 1 ? Math.max(stepGap, 26) : stepGap;
				return u.subtreeH;
			}
			function assignContextUnitLR(u, leftX, railY, structuralParentId, lastMaterializedId, omittedStreakCount, depth, waitGapsByPid = null, fromBranchFork = false) {
				const stepGap = itemGap;
				const omittedDrop = cfg.omittedDrop ?? 9;
				const bayPad = cfg.frozenBayPad ?? 6;
				let waitBridgeGap = 0;
				const unitPid = u.kind === "container-child" ? u.placementId || u.id || "" : u.placementId || (u.placement ? resolvePlacementId(u.placement) : "") || u.id || "";
				if (waitGapsByPid && unitPid && waitGapsByPid.has(unitPid)) {
					const extraGap = Number(waitGapsByPid.get(unitPid)) || 0;
					waitGapsByPid.delete(unitPid);
					if (extraGap > 0) {
						leftX += extraGap;
						waitBridgeGap = extraGap;
					}
				}
				const baseH = u.baseSpan != null ? u.baseSpan : u.h;
				const valH = u.valSpan != null ? u.valSpan : 0;
				const nodeY = u.isOmitted ? railY + omittedDrop + u.h / 2 : railY + (baseH - valH) / 2;
				const flat = {
					...u,
					x: leftX + u.w / 2,
					y: nodeY,
					railY,
					baseSpan: baseH,
					valSpan: valH,
					depth,
					isTokenHeightScaled: Boolean(tokenHeight.enabled),
					tokenHeightScale: tokenHeight.scale,
					itemGap,
					hasVisibleChildren: u.branchChildren.length > 0 || u.inlineChildren.length > 0 || u.frozenBayChildren.length > 0
				};
				registerFlatNode(flat, structuralParentId);
				if (u.railWindowMeta) pendingRailWindows.push({
					...u.railWindowMeta,
					direction: "lr"
				});
				const skipMountedRootEdge = Boolean(structuralParentId && structuralParentId === u.sessionId && byId.get(structuralParentId)?.mountedOnParent);
				if (structuralParentId && !skipMountedRootEdge) {
					if (u.isOmitted) pushEdge({
						id: `${structuralParentId}__${flat.id}`,
						source: structuralParentId,
						target: flat.id,
						edgeType: "context-omitted",
						edgeSemantic: "omitted-structural",
						isMaterializedRail: false
					});
					else if (u.isMaterialized) {
						if (omittedStreakCount > 0 && lastMaterializedId) {
							pushEdge({
								id: `${structuralParentId}__${flat.id}`,
								source: structuralParentId,
								target: flat.id,
								edgeType: "context-omitted",
								edgeSemantic: "omitted-structural",
								isMaterializedRail: false
							});
							pushEdge({
								id: `bypass__${lastMaterializedId}__${flat.id}`,
								source: lastMaterializedId,
								target: flat.id,
								edgeType: "context-bypass",
								edgeSemantic: "materialized-bypass",
								isMaterializedRail: true,
								omittedCount: omittedStreakCount,
								bypassRailY: railY
							});
						} else pushEdge({
							id: `${structuralParentId}__${flat.id}`,
							source: structuralParentId,
							target: flat.id,
							edgeType: u.isCompression ? "context-compression" : "context-active",
							edgeSemantic: waitBridgeGap > 0 ? "wait-bridge" : "materialized-rail",
							isMaterializedRail: true,
							isWaitBridge: waitBridgeGap > 0,
							isBranchFork: Boolean(fromBranchFork)
						});
					} else pushEdge({
						id: `${structuralParentId}__${flat.id}`,
						source: structuralParentId,
						target: flat.id,
						edgeType: u.isFrozen ? "container-frozen" : "context",
						edgeSemantic: u.isFrozen ? "provenance-frozen" : "inactive-branch-rail",
						isMaterializedRail: false,
						isBranchFork: Boolean(fromBranchFork)
					});
				}
				let cursorX = leftX + u.w;
				let tailStructuralId = flat.id;
				let tailMaterializedId = u.isOmitted ? lastMaterializedId : u.isMaterialized ? flat.id : null;
				let nextOmittedStreak = u.isOmitted ? omittedStreakCount + 1 : 0;
				for (const ic of u.inlineChildren) {
					cursorX += itemGap;
					const subRes = assignContextUnitLR(ic, cursorX, railY, tailStructuralId, tailMaterializedId, 0, depth + 1, waitGapsByPid);
					cursorX = subRes.endX != null ? subRes.endX : cursorX + ic.unitW;
					tailStructuralId = subRes.tailStructuralId;
					if (u.isMaterialized) tailMaterializedId = subRes.tailMaterializedId;
				}
				if (u.isGroup && u.isExpanded && u.inlineChildren.length > 0) {
					const pad = (cfg.groupBracketPad ?? 5) + (u.nestDepth || 0) * 2;
					groupBrackets.push({
						id: `brk::${flat.id}`,
						nodeId: flat.id,
						containerKind: u.placement?.containerKind || u.containerKind || "group",
						title: u.title,
						memberCount: u.inlineChildren.length,
						isMaterialized: u.isMaterialized,
						direction: "lr",
						x1: leftX - 2,
						x2: cursorX + 2,
						yTop: railY - (u.unitTop - 1),
						yBottom: railY + (u.unitBottom - 1),
						railY,
						pad
					});
				}
				const spanRightX = Math.max(leftX + u.unitW, cursorX);
				if (u.isCompression && u.isExpanded && u.frozenBayChildren.length > 0) {
					const bayY = railY + u.bayCenterOffset;
					const bayStartX = leftX + Math.max(bayPad, (u.unitW - u.bayInnerW) / 2);
					let fx = bayStartX;
					let prevFrozenId = null;
					let firstFrozenId = null;
					let lastFrozenId = null;
					for (const fc of u.frozenBayChildren) {
						const subRes = assignContextUnitLR(fc, fx, bayY, prevFrozenId || flat.id, null, 0, depth + 1);
						if (!firstFrozenId) {
							firstFrozenId = fc.id;
							const lastEdge = flatEdges[flatEdges.length - 1];
							if (lastEdge && lastEdge.target === fc.id) {
								lastEdge.edgeType = "container-frozen";
								lastEdge.edgeSemantic = "provenance-bow-entry";
								lastEdge.isMaterializedRail = false;
								lastEdge.bowAnchorX = leftX + Math.min(2, u.w / 2);
								lastEdge.bowAnchorY = railY + baseH;
							}
						}
						lastFrozenId = subRes.tailStructuralId;
						prevFrozenId = subRes.tailStructuralId;
						fx += fc.unitW + itemGap;
					}
					const exitAnchorX = Math.max(cursorX + 2, spanRightX - 1);
					const exitAnchorY = railY + baseH;
					if (lastFrozenId) pushEdge({
						id: `bow_exit__${flat.id}__${lastFrozenId}`,
						source: lastFrozenId,
						target: flat.id,
						edgeType: "container-frozen",
						edgeSemantic: "provenance-bow-exit",
						isMaterializedRail: false,
						bowExitPoint: {
							x: exitAnchorX,
							y: exitAnchorY
						}
					});
					compressionBays.push({
						id: `bay::${flat.id}`,
						nodeId: flat.id,
						title: u.title,
						frozenCount: u.frozenBayChildren.length,
						direction: "lr",
						x1: bayStartX - 3,
						x2: fx - itemGap + 3,
						yTop: bayY - 2,
						yBottom: bayY + Math.max(UNIFORM_BAR_HEIGHT, u.bayBaseBottom || UNIFORM_BAR_HEIGHT) + 2,
						railY,
						bayY,
						entryX: leftX + Math.min(2, u.w / 2),
						exitX: exitAnchorX
					});
				}
				const isForkOut = u.branchChildren.length > 1;
				const nextLeftX = spanRightX + (isForkOut ? Math.max(stepGap, 26) : stepGap);
				for (const ch of u.branchChildren) assignContextUnitLR(ch, nextLeftX, railY + ch.relRailY, tailStructuralId, tailMaterializedId, nextOmittedStreak, depth + 1, waitGapsByPid, isForkOut);
				return {
					tailStructuralId,
					tailMaterializedId,
					endX: spanRightX
				};
			}
			function measureContextUnitTB(u) {
				const dims = nodeDimensions(u, cfg, "tb", tokenHeight, itemGap);
				u.w = dims.w;
				u.h = dims.h;
				u.baseSpan = dims.baseSpan != null ? dims.baseSpan : u.w;
				u.valSpan = dims.valSpan != null ? dims.valSpan : 0;
				const stepGap = itemGap;
				const omittedDrop = cfg.omittedDrop ?? 9;
				const bypassHeadroom = cfg.bypassHeadroom ?? 11;
				const bracketPad = cfg.groupBracketPad ?? 5;
				const bayOffset = cfg.frozenBayOffset ?? 24;
				const bayPad = cfg.frozenBayPad ?? 6;
				const forkGap = cfg.forkGapH ?? 16;
				const capHeadroom = tokenHeight.enabled ? 2 : 0;
				const baselineLeftPad = 10;
				const isRailAnchor = u.kind === "rail-anchor";
				let inlineH = u.h;
				let inlineLeft = isRailAnchor ? u.w / 2 + 2 : u.isOmitted ? omittedDrop + u.w + 2 : u.baseSpan + baselineLeftPad;
				let inlineRight = isRailAnchor ? u.w / 2 + 2 : u.isOmitted ? Math.max(4, bypassHeadroom) : u.valSpan + capHeadroom + (u.valSpan > 0 ? 0 : 2);
				for (const ic of u.inlineChildren) {
					measureContextUnitTB(ic);
					inlineH += itemGap + ic.unitH;
					if (ic.unitLeft > inlineLeft) inlineLeft = ic.unitLeft;
					if (ic.unitRight > inlineRight) inlineRight = ic.unitRight;
				}
				if (u.isGroup && u.isExpanded && u.inlineChildren.length > 0) {
					const extra = bracketPad + (u.nestDepth || 0) * 2;
					inlineLeft += extra;
					inlineRight += extra;
				}
				let bayH = 0;
				let bayBaseLeft = 0;
				let bayRight = 0;
				if (u.isCompression && u.isExpanded && u.frozenBayChildren.length > 0) {
					for (let i = 0; i < u.frozenBayChildren.length; i++) {
						const fc = u.frozenBayChildren[i];
						measureContextUnitTB(fc);
						if (i > 0) bayH += itemGap;
						bayH += fc.unitH;
						const fcBaseLeft = fc.baseSpan || UNIFORM_BAR_HEIGHT;
						if (fcBaseLeft > bayBaseLeft) bayBaseLeft = fcBaseLeft;
						if (fc.unitRight > bayRight) bayRight = fc.unitRight;
					}
					const totalBayH = bayH + bayPad * 2;
					const bayCenterOffset = Math.max(bayOffset, 12 + bayBaseLeft);
					u.bayCenterOffset = bayCenterOffset;
					u.bayInnerH = bayH;
					u.bayBaseLeft = bayBaseLeft;
					u.bayLeftExtent = bayBaseLeft;
					u.bayRightExtent = bayRight;
					u.unitH = Math.max(inlineH, totalBayH);
					u.unitLeft = inlineLeft;
					u.unitRight = Math.max(inlineRight, bayCenterOffset + bayRight + 2);
				} else {
					u.bayCenterOffset = 0;
					u.bayInnerH = 0;
					u.bayBaseLeft = 0;
					u.unitH = inlineH;
					u.unitLeft = inlineLeft;
					u.unitRight = inlineRight;
				}
				if (!u.branchChildren.length) {
					u.subtreeLeft = u.unitLeft;
					u.subtreeRight = u.unitRight;
					u.subtreeW = u.subtreeLeft + u.subtreeRight;
					return u.subtreeW;
				}
				for (const ch of u.branchChildren) measureContextUnitTB(ch);
				const c0 = u.branchChildren[0];
				c0.relRailX = 0;
				let leftSide = Math.max(u.unitLeft, c0.subtreeLeft);
				let cursorRight = Math.max(u.unitRight, c0.subtreeRight);
				for (let i = 1; i < u.branchChildren.length; i++) {
					const ci = u.branchChildren[i];
					cursorRight += forkGap;
					ci.relRailX = cursorRight + ci.subtreeLeft;
					cursorRight = ci.relRailX + ci.subtreeRight;
				}
				u.subtreeLeft = leftSide;
				u.subtreeRight = cursorRight;
				u.subtreeW = u.subtreeLeft + u.subtreeRight;
				u.stepGap = u.branchChildren.length > 1 ? Math.max(stepGap, 26) : stepGap;
				return u.subtreeW;
			}
			function assignContextUnitTB(u, topY, railX, structuralParentId, lastMaterializedId, omittedStreakCount, depth, waitGapsByPid = null, fromBranchFork = false) {
				const stepGap = itemGap;
				const omittedDrop = cfg.omittedDrop ?? 9;
				const bayPad = cfg.frozenBayPad ?? 6;
				let waitBridgeGap = 0;
				const unitPid = u.kind === "container-child" ? u.placementId || u.id || "" : u.placementId || (u.placement ? resolvePlacementId(u.placement) : "") || u.id || "";
				if (waitGapsByPid && unitPid && waitGapsByPid.has(unitPid)) {
					const extraGap = Number(waitGapsByPid.get(unitPid)) || 0;
					waitGapsByPid.delete(unitPid);
					if (extraGap > 0) {
						topY += extraGap;
						waitBridgeGap = extraGap;
					}
				}
				const isRailAnchor = u.kind === "rail-anchor";
				const baseW = u.baseSpan != null ? u.baseSpan : u.w;
				const valW = u.valSpan != null ? u.valSpan : 0;
				const nodeX = isRailAnchor ? railX : u.isOmitted ? railX - omittedDrop - u.w / 2 : railX + (valW - baseW) / 2;
				const flat = {
					...u,
					x: nodeX,
					y: topY + u.h / 2,
					railX,
					baseSpan: baseW,
					valSpan: valW,
					depth,
					isTokenHeightScaled: Boolean(tokenHeight.enabled),
					tokenHeightScale: tokenHeight.scale,
					itemGap,
					hasVisibleChildren: u.branchChildren.length > 0 || u.inlineChildren.length > 0 || u.frozenBayChildren.length > 0
				};
				registerFlatNode(flat, structuralParentId);
				if (u.railWindowMeta) pendingRailWindows.push({
					...u.railWindowMeta,
					direction: "tb"
				});
				if (structuralParentId) {
					if (u.isOmitted) pushEdge({
						id: `${structuralParentId}__${flat.id}`,
						source: structuralParentId,
						target: flat.id,
						edgeType: "context-omitted",
						edgeSemantic: "omitted-structural",
						isMaterializedRail: false
					});
					else if (u.isMaterialized) {
						if (omittedStreakCount > 0 && lastMaterializedId) {
							pushEdge({
								id: `${structuralParentId}__${flat.id}`,
								source: structuralParentId,
								target: flat.id,
								edgeType: "context-omitted",
								edgeSemantic: "omitted-structural",
								isMaterializedRail: false
							});
							pushEdge({
								id: `bypass__${lastMaterializedId}__${flat.id}`,
								source: lastMaterializedId,
								target: flat.id,
								edgeType: "context-bypass",
								edgeSemantic: "materialized-bypass",
								isMaterializedRail: true,
								omittedCount: omittedStreakCount,
								bypassRailX: railX
							});
						} else pushEdge({
							id: `${structuralParentId}__${flat.id}`,
							source: structuralParentId,
							target: flat.id,
							edgeType: u.isCompression ? "context-compression" : "context-active",
							edgeSemantic: waitBridgeGap > 0 ? "wait-bridge" : "materialized-rail",
							isMaterializedRail: true,
							isWaitBridge: waitBridgeGap > 0,
							isBranchFork: Boolean(fromBranchFork)
						});
					} else pushEdge({
						id: `${structuralParentId}__${flat.id}`,
						source: structuralParentId,
						target: flat.id,
						edgeType: u.isFrozen ? "container-frozen" : "context",
						edgeSemantic: u.isFrozen ? "provenance-frozen" : "inactive-branch-rail",
						isMaterializedRail: false,
						isBranchFork: Boolean(fromBranchFork)
					});
				}
				let cursorY = topY + u.h;
				let tailStructuralId = flat.id;
				let tailMaterializedId = u.isOmitted ? lastMaterializedId : u.isMaterialized ? flat.id : null;
				let nextOmittedStreak = u.isOmitted ? omittedStreakCount + 1 : 0;
				for (const ic of u.inlineChildren) {
					cursorY += itemGap;
					const subRes = assignContextUnitTB(ic, cursorY, railX, tailStructuralId, tailMaterializedId, 0, depth + 1, waitGapsByPid);
					cursorY = subRes.endY != null ? subRes.endY : cursorY + ic.unitH;
					tailStructuralId = subRes.tailStructuralId;
					if (u.isMaterialized) tailMaterializedId = subRes.tailMaterializedId;
				}
				if (u.isGroup && u.isExpanded && u.inlineChildren.length > 0) {
					const pad = (cfg.groupBracketPad ?? 5) + (u.nestDepth || 0) * 2;
					groupBrackets.push({
						id: `brk::${flat.id}`,
						nodeId: flat.id,
						containerKind: u.placement?.containerKind || u.containerKind || "group",
						title: u.title,
						memberCount: u.inlineChildren.length,
						isMaterialized: u.isMaterialized,
						direction: "tb",
						y1: topY - 2,
						y2: cursorY + 2,
						xLeft: railX - (u.unitLeft - 1),
						xRight: railX + (u.unitRight - 1),
						railX,
						pad
					});
				}
				const spanBottomY = Math.max(topY + u.unitH, cursorY);
				if (u.isCompression && u.isExpanded && u.frozenBayChildren.length > 0) {
					const bayX = railX + u.bayCenterOffset;
					const bayStartY = topY + Math.max(bayPad, (u.unitH - u.bayInnerH) / 2);
					let fy = bayStartY;
					let prevFrozenId = null;
					let firstFrozenId = null;
					let lastFrozenId = null;
					for (const fc of u.frozenBayChildren) {
						const subRes = assignContextUnitTB(fc, fy, bayX, prevFrozenId || flat.id, null, 0, depth + 1);
						if (!firstFrozenId) {
							firstFrozenId = fc.id;
							const lastEdge = flatEdges[flatEdges.length - 1];
							if (lastEdge && lastEdge.target === fc.id) {
								lastEdge.edgeType = "container-frozen";
								lastEdge.edgeSemantic = "provenance-bow-entry";
								lastEdge.isMaterializedRail = false;
								lastEdge.bowAnchorX = railX;
								lastEdge.bowAnchorY = topY + Math.min(2, u.h / 2);
							}
						}
						lastFrozenId = subRes.tailStructuralId;
						prevFrozenId = subRes.tailStructuralId;
						fy += fc.unitH + itemGap;
					}
					const exitAnchorX = railX;
					const exitAnchorY = Math.max(cursorY + 2, spanBottomY - 1);
					if (lastFrozenId) pushEdge({
						id: `bow_exit__${flat.id}__${lastFrozenId}`,
						source: lastFrozenId,
						target: flat.id,
						edgeType: "container-frozen",
						edgeSemantic: "provenance-bow-exit",
						isMaterializedRail: false,
						bowExitPoint: {
							x: exitAnchorX,
							y: exitAnchorY
						}
					});
					compressionBays.push({
						id: `bay::${flat.id}`,
						nodeId: flat.id,
						title: u.title,
						frozenCount: u.frozenBayChildren.length,
						direction: "tb",
						y1: bayStartY - 3,
						y2: fy - itemGap + 3,
						xLeft: bayX - Math.max(UNIFORM_BAR_HEIGHT, u.bayBaseLeft || UNIFORM_BAR_HEIGHT) - 2,
						xRight: bayX + 2,
						railX,
						bayX,
						entryY: topY + Math.min(2, u.h / 2),
						exitY: exitAnchorY
					});
				}
				const isForkOut = u.branchChildren.length > 1;
				const nextTopY = spanBottomY + (isForkOut ? Math.max(stepGap, 26) : stepGap);
				for (const ch of u.branchChildren) assignContextUnitTB(ch, nextTopY, railX + ch.relRailX, tailStructuralId, tailMaterializedId, nextOmittedStreak, depth + 1, waitGapsByPid, isForkOut);
				return {
					tailStructuralId,
					tailMaterializedId,
					endY: spanBottomY
				};
			}
			const visitedSessions = /* @__PURE__ */ new Set();
			function matchParentCommToChild(ev, ch, cid, spawnRes, returnRes) {
				if (!ev || !ch) return false;
				const evPeerId = ev.peerSessionId || ev.targetSessionId;
				if (evPeerId) return evPeerId === cid;
				const evPeerName = ev.peerName || ev.targetAgent;
				const spawnNameHint = spawnRes?.event?.childName || spawnRes?.childName || null;
				const retNameHint = returnRes?.childName || null;
				const peerNameLower = evPeerName ? String(evPeerName).trim().toLowerCase() : "";
				return Boolean(sessionMatchesAgentHint(ch, evPeerName, ev.summary || ev.preview) || peerNameLower && spawnNameHint && String(spawnNameHint).trim().toLowerCase() === peerNameLower || peerNameLower && retNameHint && String(retNameHint).trim().toLowerCase() === peerNameLower);
			}
			function computeChildTimeBounds(childNode, childTree, spawnRes, returnRes) {
				const placements = Array.isArray(childTree?.placements) ? childTree.placements : [];
				let startMs = Infinity;
				let endMs = -Infinity;
				const take = (v) => {
					const n = Number(v || 0) || 0;
					if (n > 1e11) {
						if (n < startMs) startMs = n;
						if (n > endMs) endMs = n;
					}
				};
				take(childNode?.createdAtMs || childNode?.createdAt);
				take(spawnRes?.timeMs);
				for (const p of placements) take(p?.createdAt);
				for (const ce of Array.isArray(childTree?.commEvents) ? childTree.commEvents : []) take(ce?.timeMs);
				take(returnRes?.timeMs);
				if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) return null;
				return {
					startMs,
					endMs
				};
			}
			function solveGlobalTimelinePlan(rootSession, isTB) {
				const cacheKey = isTB ? "_globalTimelinePlanTB" : "_globalTimelinePlanLR";
				if (rootSession && rootSession[cacheKey]) return rootSession[cacheKey];
				const emptyPlan = {
					rootLaneId: rootSession?.id || null,
					lanesById: /* @__PURE__ */ new Map(),
					resolvedEdges: [],
					dagResult: {
						waitGapsByLaneId: /* @__PURE__ */ new Map(),
						stepCoordsByLaneId: /* @__PURE__ */ new Map(),
						portCoordById: /* @__PURE__ */ new Map(),
						laneOriginById: /* @__PURE__ */ new Map(),
						laneEndById: /* @__PURE__ */ new Map(),
						acceptedEdgeIds: /* @__PURE__ */ new Set(),
						rejectedEdgeIds: /* @__PURE__ */ new Set(),
						acceptedReturnLaneIds: /* @__PURE__ */ new Set(),
						rejectedReturnLaneIds: /* @__PURE__ */ new Set(),
						diagnostics: []
					}
				};
				if (!rootSession || !rootSession.mountChildrenOnTimeline || !Array.isArray(rootSession.mountedCandidateChildren) || rootSession.mountedCandidateChildren.length === 0) {
					if (rootSession) rootSession[cacheKey] = emptyPlan;
					return emptyPlan;
				}
				const explicitExpandedMap = options.explicitExpandedSessionIds || null;
				const normPreview = (e) => String(e?.preview || e?.summary || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 32);
				const lanesList = [];
				const laneById = /* @__PURE__ */ new Map();
				const ancestorsByLaneId = /* @__PURE__ */ new Map();
				const walkLaneSteps = (u, incomingGap, acc) => {
					if (!u) return;
					const sid = u.kind === "container-child" ? String(u.placementId || u.id || "") : String(u.placementId || u.ownerPlacementId || (u.placement ? resolvePlacementId(u.placement) : "") || u.id || "");
					const hasInline = Array.isArray(u.inlineChildren) && u.inlineChildren.length > 0;
					const ownSpan = hasInline ? Math.max(0, isTB ? u.h || 0 : u.w || 0) : Math.max(0, isTB ? u.unitH || u.h || 0 : u.unitW || u.w || 0);
					if (sid && !acc.stepIndexById.has(sid)) {
						acc.stepIndexById.set(sid, acc.order.length);
						acc.order.push(sid);
						acc.spanById.set(sid, ownSpan);
						acc.metaByStepId.set(sid, u);
						if (incomingGap != null && incomingGap !== itemGap) acc.gapBeforeById.set(sid, Math.max(0, Number(incomingGap) || 0));
						if (u.kind === "container-child" && u.ownerPlacementId) {
							const ownerPid = String(u.ownerPlacementId);
							let list = acc.expandedChildrenByOwnerPid.get(ownerPid);
							if (!list) {
								list = [];
								acc.expandedChildrenByOwnerPid.set(ownerPid, list);
							}
							list.push(sid);
							if (u.isCommSplitAtom) acc.expandedSendAtoms.push({
								stepId: sid,
								ownerPlacementId: ownerPid,
								timeMs: Number(u.commTimeMs || u.placement?.createdAt || 0) || 0,
								preview: String(u.commPreview || u.summary || u.title || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 32)
							});
						}
					}
					if (hasInline) for (let i = 0; i < u.inlineChildren.length; i++) walkLaneSteps(u.inlineChildren[i], itemGap, acc);
					if (Array.isArray(u.branchChildren) && u.branchChildren.length > 0) {
						const branchStepGap = u.branchChildren.length > 1 ? Math.max(itemGap, 26) : itemGap;
						const nextBranch = u.branchChildren.length === 1 ? u.branchChildren[0] : u.branchChildren.find((c) => c && c.isMaterialized) || u.branchChildren[0];
						walkLaneSteps(nextBranch, branchStepGap, acc);
					}
				};
				const collectLane = (s, parentLaneId, spawnInfo, ancestorChain) => {
					if (!s || laneById.has(s.id)) return;
					const tree = expandedTrees[s.id] || null;
					const placements = Array.isArray(tree?.placements) ? tree.placements : [];
					const commEvents = Array.isArray(tree?.commEvents) ? tree.commEvents : [];
					const acc = {
						order: [],
						spanById: /* @__PURE__ */ new Map(),
						gapBeforeById: /* @__PURE__ */ new Map(),
						stepIndexById: /* @__PURE__ */ new Map(),
						metaByStepId: /* @__PURE__ */ new Map(),
						expandedChildrenByOwnerPid: /* @__PURE__ */ new Map(),
						expandedSendAtoms: []
					};
					if (Array.isArray(s.ctxRoots) && s.ctxRoots.length > 0) {
						const primaryRoot = s.ctxRoots.length === 1 ? s.ctxRoots[0] : s.ctxRoots.find((r) => r && r.isMaterialized) || s.ctxRoots[0];
						walkLaneSteps(primaryRoot, null, acc);
					}
					let railAnchorBeforeEndOffset = 0;
					if (s.ctxRoots && s.ctxRoots[0] && s.ctxRoots[0].kind === "rail-anchor" && s.ctxRoots[0].anchorPosition === "before") railAnchorBeforeEndOffset = Math.round((isTB ? s.ctxRoots[0].h || 0 : s.ctxRoots[0].w || 0) + itemGap);
					const pidToIdx = /* @__PURE__ */ new Map();
					const placementsById = /* @__PURE__ */ new Map();
					const prevPlacementTsById = /* @__PURE__ */ new Map();
					let prevTs = 0;
					for (let i = 0; i < placements.length; i++) {
						const pid = resolvePlacementId(placements[i]);
						const pTs = Number(placements[i]?.createdAt || 0) || 0;
						if (pid) {
							pidToIdx.set(pid, i);
							placementsById.set(pid, placements[i]);
							if (prevTs > 1e11) prevPlacementTsById.set(pid, prevTs);
						}
						if (pTs > 1e11) prevTs = pTs;
					}
					const incomingMsgPlacements = [];
					for (let i = 0; i < placements.length; i++) {
						const p = placements[i];
						const pid = resolvePlacementId(p);
						if (!pid || !acc.stepIndexById.has(String(pid))) continue;
						const titleStr = String(p?.title || "").trim();
						if (titleStr === "代理消息" || /代理消息|agent[-_ ]?message/i.test(titleStr)) incomingMsgPlacements.push({
							pid: String(pid),
							stepIdx: acc.stepIndexById.get(String(pid)),
							createdAt: Number(p?.createdAt || 0) || 0
						});
					}
					incomingMsgPlacements.sort((a, b) => a.stepIdx - b.stepIdx);
					const commsPerPid = /* @__PURE__ */ new Map();
					for (let i = 0; i < commEvents.length; i++) {
						const ce = commEvents[i];
						if (!ce?.placementId) continue;
						const k = String(ce.placementId);
						commsPerPid.set(k, (commsPerPid.get(k) || 0) + 1);
					}
					const childFallbackSpan = Math.max(24, Math.round(s.mountedStubSpan || (isTB ? s.ownRailSpanH || s.h || 36 : s.ownRailSpanW || s.w || 36)));
					const laneRec = {
						laneId: s.id,
						session: s,
						tree,
						placements,
						commEvents,
						pidToIdx,
						placementsById,
						prevPlacementTsById,
						incomingMsgPlacements,
						commsPerPid,
						order: acc.order,
						spanById: acc.spanById,
						gapBeforeById: acc.gapBeforeById,
						stepIndexById: acc.stepIndexById,
						metaByStepId: acc.metaByStepId,
						expandedChildrenByOwnerPid: acc.expandedChildrenByOwnerPid,
						expandedSendAtoms: acc.expandedSendAtoms,
						railAnchorBeforeEndOffset,
						parentLaneId,
						spawnRes: spawnInfo?.spawnRes || null,
						returnRes: spawnInfo?.returnRes || null,
						spawnParentLaneId: spawnInfo?.spawnParentLaneId || null,
						spawnParentStepId: spawnInfo?.spawnParentStepId || null,
						spawnOriginOffset: spawnInfo?.spawnOriginOffset || 0,
						spawnClippedBefore: Boolean(spawnInfo?.spawnClippedBefore),
						returnParentLaneId: spawnInfo?.returnParentLaneId || null,
						returnParentStepId: spawnInfo?.returnParentStepId || null,
						totalNaturalSpan: acc.order.length > 0 ? 0 : childFallbackSpan,
						timeBounds: computeChildTimeBounds(s, tree, spawnInfo?.spawnRes || null, spawnInfo?.returnRes || null),
						ports: []
					};
					lanesList.push(laneRec);
					laneById.set(s.id, laneRec);
					ancestorsByLaneId.set(s.id, new Set(ancestorChain));
					if (!s.mountChildrenOnTimeline || !Array.isArray(s.mountedCandidateChildren) || s.mountedCandidateChildren.length === 0) return;
					if (acc.order.length === 0) return;
					let firstVisIdx = Infinity;
					let lastVisIdx = -1;
					for (const sid of acc.order) {
						const idx = pidToIdx.get(sid);
						if (idx != null) {
							if (idx < firstVisIdx) firstVisIdx = idx;
							if (idx > lastVisIdx) lastVisIdx = idx;
						}
					}
					if (!Number.isFinite(firstVisIdx)) firstVisIdx = 0;
					if (lastVisIdx < 0) lastVisIdx = placements.length - 1;
					let mountedCount = 0;
					const nextAncestors = [...ancestorChain, s.id];
					for (const ch of s.mountedCandidateChildren) {
						const childTree = expandedTrees[ch.id] || null;
						const spawnRes = resolveSpawnEventForChildSession(ch, tree, childTree);
						const spawnPid = spawnRes?.placementId ? String(spawnRes.placementId) : null;
						const spawnIdx = spawnPid && pidToIdx.has(spawnPid) ? pidToIdx.get(spawnPid) : null;
						const returnRes = resolveReturnEventForChildSession(ch, tree, spawnRes, childTree);
						const returnIdx = returnRes?.placementIndex != null ? returnRes.placementIndex : null;
						const isExplicitOpen = Boolean(explicitExpandedMap && explicitExpandedMap[ch.id]);
						const forceKeep = Boolean(isSessRunning(ch) || ch.id === activeSessionId || isExplicitOpen);
						let spawnClippedBefore = false;
						if (!forceKeep && spawnIdx != null && firstVisIdx > 0 && spawnIdx < firstVisIdx) {
							if (returnIdx != null && returnIdx >= firstVisIdx) spawnClippedBefore = true;
							else continue;
						} else if (!forceKeep && spawnIdx != null && lastVisIdx >= 0 && spawnIdx > lastVisIdx) continue;
						else if (!forceKeep && spawnIdx == null && firstVisIdx > 0 && mountedCount >= 4) continue;
						const resolveVisibleStepId = (pid, role) => {
							if (!pid) return null;
							if (acc.stepIndexById.has(pid)) return pid;
							const kids = acc.expandedChildrenByOwnerPid.get(pid);
							if (kids && kids.length > 0) return role === "return" ? kids[0] : kids[kids.length - 1];
							return null;
						};
						const resolvedSpawnStepId = resolveVisibleStepId(spawnPid, "spawn");
						const hasVisibleSpawn = Boolean(resolvedSpawnStepId);
						let validReturnPid = null;
						if (!isSessRunning(ch)) {
							const retPid = returnRes?.placementId ? String(returnRes.placementId) : null;
							const resolvedRetStepId = resolveVisibleStepId(retPid, "return");
							if (resolvedRetStepId && retPid !== spawnPid && resolvedRetStepId !== resolvedSpawnStepId) {
								if (acc.stepIndexById.get(resolvedRetStepId) > (hasVisibleSpawn ? acc.stepIndexById.get(resolvedSpawnStepId) : -1)) validReturnPid = resolvedRetStepId;
							}
						}
						mountedCount++;
						collectLane(ch, s.id, {
							spawnRes,
							returnRes,
							spawnParentLaneId: s.id,
							spawnParentStepId: resolvedSpawnStepId,
							spawnOriginOffset: hasVisibleSpawn ? 0 : railAnchorBeforeEndOffset,
							spawnClippedBefore,
							returnParentLaneId: validReturnPid ? s.id : null,
							returnParentStepId: validReturnPid
						}, nextAncestors);
					}
				};
				collectLane(rootSession, null, null, []);
				if (lanesList.length <= 1) {
					rootSession[cacheKey] = emptyPlan;
					return emptyPlan;
				}
				const isAncestor = (maybeAncId, maybeDescId) => {
					const ancSet = ancestorsByLaneId.get(maybeDescId);
					return Boolean(ancSet && ancSet.has(maybeAncId));
				};
				const findSpawnStepIdxOnAncestor = (ancLane, descLane) => {
					let cur = descLane;
					const guard = /* @__PURE__ */ new Set();
					while (cur && !guard.has(cur.laneId)) {
						guard.add(cur.laneId);
						if (cur.spawnParentLaneId === ancLane.laneId) {
							if (cur.spawnParentStepId && ancLane.stepIndexById.has(cur.spawnParentStepId)) return ancLane.stepIndexById.get(cur.spawnParentStepId);
							return -1;
						}
						cur = cur.parentLaneId ? laneById.get(cur.parentLaneId) : null;
					}
					return -1;
				};
				const resolvePeerLaneForEvent = (ev, srcLane) => {
					if (!ev) return null;
					const evPeerId = ev.peerSessionId || ev.targetSessionId;
					if (evPeerId) return laneById.get(String(evPeerId)) || null;
					const evPeerName = String(ev.peerName || ev.targetAgent || "").trim().toLowerCase();
					if (!evPeerName) return null;
					if (evPeerName === "parent") return srcLane.parentLaneId ? laneById.get(srcLane.parentLaneId) || null : null;
					if (evPeerName === "lead" || evPeerName === "main") return lanesList.find((l) => l.session.isMain && l.laneId !== srcLane.laneId) || null;
					for (const cand of lanesList) {
						if (cand.laneId === srcLane.laneId) continue;
						if (cand.parentLaneId === srcLane.laneId && matchParentCommToChild(ev, cand.session, cand.laneId, cand.spawnRes, cand.returnRes)) return cand;
					}
					for (const cand of lanesList) {
						if (cand.laneId === srcLane.laneId || cand.parentLaneId === srcLane.laneId) continue;
						if (isAncestor(srcLane.laneId, cand.laneId) && matchParentCommToChild(ev, cand.session, cand.laneId, cand.spawnRes, null)) return cand;
					}
					for (const cand of lanesList) {
						if (cand.laneId === srcLane.laneId) continue;
						if (sessionMatchesAgentHint(cand.session, evPeerName, ev.summary || ev.preview)) return cand;
					}
					return null;
				};
				const usedEvByLane = /* @__PURE__ */ new Map();
				const isUsedEv = (lid, idx) => Boolean(usedEvByLane.get(lid)?.has(idx));
				const markUsedEv = (lid, idx) => {
					let s = usedEvByLane.get(lid);
					if (!s) {
						s = /* @__PURE__ */ new Set();
						usedEvByLane.set(lid, s);
					}
					s.add(idx);
				};
				const findMatchingCounterpartyEv = (targetLane, expectedDir, srcLane, refEv) => {
					const list = targetLane.commEvents;
					if (!list || list.length === 0) return -1;
					const refPrev = normPreview(refEv);
					const refTs = Number(refEv?.timeMs || 0) || 0;
					if (refPrev.length >= 12) for (let i = 0; i < list.length; i++) {
						if (isUsedEv(targetLane.laneId, i)) continue;
						const ce = list[i];
						if (!ce) continue;
						if ((ce.direction === "in" ? "in" : "out") !== expectedDir) continue;
						const cPeer = resolvePeerLaneForEvent(ce, targetLane);
						if (cPeer && cPeer.laneId !== srcLane.laneId) continue;
						const cPrev = normPreview(ce);
						if (cPrev.length >= 12 && (cPrev === refPrev || cPrev.startsWith(refPrev) || refPrev.startsWith(cPrev))) return i;
					}
					if (refTs > 1e11) {
						let bestI = -1;
						let bestDiff = Infinity;
						for (let i = 0; i < list.length; i++) {
							if (isUsedEv(targetLane.laneId, i)) continue;
							const ce = list[i];
							if (!ce) continue;
							if ((ce.direction === "in" ? "in" : "out") !== expectedDir) continue;
							const cPeer = resolvePeerLaneForEvent(ce, targetLane);
							if (cPeer && cPeer.laneId !== srcLane.laneId) continue;
							const cTs = Number(ce.timeMs || 0) || 0;
							if (cTs <= 1e11) continue;
							const diff = Math.abs(cTs - refTs);
							if (diff <= 6e4 && diff < bestDiff) {
								bestDiff = diff;
								bestI = i;
							}
						}
						if (bestI >= 0) return bestI;
					}
					return -1;
				};
				const canonicalMessages = [];
				const seenEventIds = /* @__PURE__ */ new Set();
				for (const lane of lanesList) for (let i = 0; i < lane.commEvents.length; i++) {
					if (isUsedEv(lane.laneId, i)) continue;
					const ev = lane.commEvents[i];
					if (!ev || ev.direction === "in") continue;
					const peerLane = resolvePeerLaneForEvent(ev, lane);
					if (!peerLane || peerLane.laneId === lane.laneId) continue;
					if (ev.eventId && seenEventIds.has(`out::${lane.laneId}::${ev.eventId}`)) continue;
					markUsedEv(lane.laneId, i);
					if (ev.eventId) seenEventIds.add(`out::${lane.laneId}::${ev.eventId}`);
					const recvIdx = findMatchingCounterpartyEv(peerLane, "in", lane, ev);
					let recvEv = null;
					if (recvIdx >= 0) {
						markUsedEv(peerLane.laneId, recvIdx);
						recvEv = peerLane.commEvents[recvIdx];
						if (recvEv?.eventId) seenEventIds.add(`in::${peerLane.laneId}::${recvEv.eventId}`);
					}
					canonicalMessages.push({
						senderLane: lane,
						receiverLane: peerLane,
						senderEv: ev,
						receiverEv: recvEv
					});
				}
				for (const lane of lanesList) for (let i = 0; i < lane.commEvents.length; i++) {
					if (isUsedEv(lane.laneId, i)) continue;
					const ev = lane.commEvents[i];
					if (!ev || ev.direction !== "in") continue;
					const peerLane = resolvePeerLaneForEvent(ev, lane);
					if (!peerLane || peerLane.laneId === lane.laneId) continue;
					if (ev.eventId && seenEventIds.has(`in::${lane.laneId}::${ev.eventId}`)) continue;
					markUsedEv(lane.laneId, i);
					if (ev.eventId) seenEventIds.add(`in::${lane.laneId}::${ev.eventId}`);
					const sendIdx = findMatchingCounterpartyEv(peerLane, "out", lane, ev);
					let sendEv = null;
					if (sendIdx >= 0) {
						markUsedEv(peerLane.laneId, sendIdx);
						sendEv = peerLane.commEvents[sendIdx];
						if (sendEv?.eventId) seenEventIds.add(`out::${peerLane.laneId}::${sendEv.eventId}`);
					}
					canonicalMessages.push({
						senderLane: peerLane,
						receiverLane: lane,
						senderEv: sendEv,
						receiverEv: ev
					});
				}
				const usedExpandedSendByLane = /* @__PURE__ */ new Map();
				const usedCollapsedKidByLanePid = /* @__PURE__ */ new Map();
				const usedIncomingMsgByLane = /* @__PURE__ */ new Map();
				const getClaimSet = (map, key) => {
					let s = map.get(key);
					if (!s) {
						s = /* @__PURE__ */ new Set();
						map.set(key, s);
					}
					return s;
				};
				const computeContainerBoundsMs = (lane, pid) => {
					const p = lane.metaByStepId.get(pid)?.placement || lane.placementsById.get(pid);
					const kids = Array.isArray(p?.containerChildren) ? p.containerChildren : [];
					let minKidTs = Infinity;
					let maxKidTs = 0;
					for (let i = 0; i < kids.length; i++) {
						const ts = Number(kids[i]?.createdAt || 0) || 0;
						if (ts > 1e11) {
							if (ts < minKidTs) minKidTs = ts;
							if (ts > maxKidTs) maxKidTs = ts;
						}
					}
					const pTs = Number(p?.createdAt || 0) > 1e11 ? Number(p.createdAt) : 0;
					const prevTs = lane.prevPlacementTsById.get(pid) || 0;
					return {
						p,
						kids,
						startMs: Number.isFinite(minKidTs) ? minKidTs : prevTs > 1e11 && pTs > prevTs ? prevTs : 0,
						endMs: Math.max(maxKidTs, pTs)
					};
				};
				const resolveCollapsedContainerPort = (lane, pid, rawTs, targetPrev, dir) => {
					const span = Math.max(0, Number(lane.spanById.get(pid)) || 0);
					const { kids, startMs, endMs } = computeContainerBoundsMs(lane, pid);
					const hasMultiChildOrSpan = kids.length > 0 || (lane.commsPerPid.get(pid) || 0) > 1 || span > 20;
					if (span <= 0 || !hasMultiChildOrSpan) return {
						stepId: pid,
						side: dir === "out" ? "end" : "start",
						offsetInStep: dir === "out" ? span : 0
					};
					if (dir === "in") {
						if (!(rawTs > 1e11 && startMs > 1e11 && endMs > startMs && rawTs > startMs + 500 && rawTs < endMs)) return {
							stepId: pid,
							side: "start",
							offsetInStep: 0
						};
					}
					let matchedKidIdx = -1;
					let matchedKidTs = 0;
					if (dir === "out" && kids.length > 0) {
						const claimed = getClaimSet(usedCollapsedKidByLanePid, `${lane.laneId}::${pid}`);
						if (targetPrev.length >= 10) for (let i = 0; i < kids.length; i++) {
							if (claimed.has(i) || !isCommSplitToolCall(kids[i])) continue;
							const kp = String(kids[i].summary || kids[i].title || "").replace(/\s+/g, " ").trim().toLowerCase();
							if (kp && kp.includes(targetPrev.slice(0, 14))) {
								matchedKidIdx = i;
								break;
							}
						}
						if (matchedKidIdx < 0 && rawTs > 1e11) {
							let bestDiff = Infinity;
							for (let i = 0; i < kids.length; i++) {
								if (claimed.has(i) || !isCommSplitToolCall(kids[i])) continue;
								const kt = Number(kids[i].createdAt || 0) || 0;
								if (kt > 1e11) {
									const diff = Math.abs(kt - rawTs);
									if (diff < bestDiff) {
										bestDiff = diff;
										matchedKidIdx = i;
									}
								}
							}
						}
						if (matchedKidIdx < 0) {
							for (let i = 0; i < kids.length; i++) if (!claimed.has(i) && isCommSplitToolCall(kids[i])) {
								matchedKidIdx = i;
								break;
							}
						}
						if (matchedKidIdx >= 0) {
							claimed.add(matchedKidIdx);
							matchedKidTs = Number(kids[matchedKidIdx]?.createdAt || 0) || 0;
						}
					}
					const effTs = matchedKidTs > 1e11 ? matchedKidTs : rawTs;
					let ratio = null;
					if (effTs > 1e11 && startMs > 1e11 && endMs > startMs) ratio = Math.max(.06, Math.min(.96, (effTs - startMs) / Math.max(1e3, endMs - startMs)));
					else if (matchedKidIdx >= 0 && kids.length > 0) ratio = Math.max(.06, Math.min(.96, (matchedKidIdx + .5) / kids.length));
					else if (lane.timeBounds && effTs > 1e11) ratio = Math.max(.06, Math.min(.96, (effTs - lane.timeBounds.startMs) / Math.max(1e3, lane.timeBounds.endMs - lane.timeBounds.startMs)));
					if (ratio == null) return {
						stepId: pid,
						side: dir === "out" ? "end" : "start",
						offsetInStep: dir === "out" ? span : 0
					};
					return {
						stepId: pid,
						side: "interior",
						offsetInStep: Math.round(ratio * span)
					};
				};
				const resolveEndpointPort = (lane, ownEv, peerEv, dir, minStepIdx) => {
					const rawTs = Number(ownEv?.timeMs || peerEv?.timeMs || 0) || 0;
					const targetPrev = normPreview(ownEv || peerEv);
					if (lane.order.length === 0) {
						let offset = dir === "out" ? lane.totalNaturalSpan : 0;
						if (lane.timeBounds && rawTs > 1e11 && lane.totalNaturalSpan > 0) {
							const r = Math.max(.06, Math.min(.96, (rawTs - lane.timeBounds.startMs) / Math.max(1e3, lane.timeBounds.endMs - lane.timeBounds.startMs)));
							offset = Math.round(r * lane.totalNaturalSpan);
						}
						return {
							stepId: null,
							side: "interior",
							offsetInStep: offset
						};
					}
					const ownPid = ownEv?.placementId ? String(ownEv.placementId) : null;
					if (ownPid) {
						const expandedKids = lane.expandedChildrenByOwnerPid.get(ownPid);
						if (expandedKids && expandedKids.length > 0) {
							if (dir === "out") {
								const claimed = getClaimSet(usedExpandedSendByLane, lane.laneId);
								const sendCandidates = lane.expandedSendAtoms.filter((a) => a.ownerPlacementId === ownPid && !claimed.has(a.stepId));
								let chosen = null;
								if (targetPrev.length >= 10) chosen = sendCandidates.find((a) => a.preview && a.preview.includes(targetPrev.slice(0, 14))) || null;
								if (!chosen && rawTs > 1e11 && sendCandidates.length > 0) {
									let bestDiff = Infinity;
									for (const a of sendCandidates) if (a.timeMs > 1e11) {
										const diff = Math.abs(a.timeMs - rawTs);
										if (diff < bestDiff) {
											bestDiff = diff;
											chosen = a;
										}
									}
								}
								if (!chosen && sendCandidates.length > 0) chosen = sendCandidates[0];
								if (chosen) {
									claimed.add(chosen.stepId);
									return {
										stepId: chosen.stepId,
										side: "end",
										offsetInStep: lane.spanById.get(chosen.stepId) || 0
									};
								}
								const lastKid = expandedKids[expandedKids.length - 1];
								return {
									stepId: lastKid,
									side: "end",
									offsetInStep: lane.spanById.get(lastKid) || 0
								};
							} else {
								let chosenKid = null;
								if (rawTs > 1e11) for (const kidSid of expandedKids) {
									const km = lane.metaByStepId.get(kidSid);
									const kt = Number(km?.placement?.createdAt || 0) || 0;
									if (kt > 1e11 && kt >= rawTs) {
										chosenKid = kidSid;
										break;
									}
								}
								return {
									stepId: chosenKid || expandedKids[0],
									side: "start",
									offsetInStep: 0
								};
							}
						}
						if (lane.stepIndexById.has(ownPid)) {
							const stepIdx = lane.stepIndexById.get(ownPid);
							if (minStepIdx != null && stepIdx < minStepIdx) return null;
							const meta = lane.metaByStepId.get(ownPid);
							if (String(meta?.placement?.kind || lane.placementsById.get(ownPid)?.kind || "") === "container" && !(meta?.isExpanded && meta?.inlineChildren?.length > 0)) return resolveCollapsedContainerPort(lane, ownPid, rawTs, targetPrev, dir);
							return {
								stepId: ownPid,
								side: dir === "out" ? "end" : "start",
								offsetInStep: dir === "out" ? lane.spanById.get(ownPid) || 0 : 0
							};
						}
					}
					if (dir === "out" && lane.expandedSendAtoms.length > 0) {
						const claimed = getClaimSet(usedExpandedSendByLane, lane.laneId);
						let chosen = null;
						if (targetPrev.length >= 10) chosen = lane.expandedSendAtoms.find((a) => !claimed.has(a.stepId) && a.preview && a.preview.includes(targetPrev.slice(0, 14))) || null;
						if (!chosen && rawTs > 1e11) {
							let bestDiff = Infinity;
							for (const a of lane.expandedSendAtoms) {
								if (claimed.has(a.stepId) || a.timeMs <= 1e11) continue;
								const diff = Math.abs(a.timeMs - rawTs);
								if (diff <= 6e4 && diff < bestDiff) {
									bestDiff = diff;
									chosen = a;
								}
							}
						}
						if (chosen) {
							const sIdx = lane.stepIndexById.get(chosen.stepId);
							if (minStepIdx == null || sIdx != null && sIdx >= minStepIdx) {
								claimed.add(chosen.stepId);
								return {
									stepId: chosen.stepId,
									side: "end",
									offsetInStep: lane.spanById.get(chosen.stepId) || 0
								};
							}
						}
					}
					if (dir === "in" && lane.incomingMsgPlacements.length > 0) {
						const claimed = getClaimSet(usedIncomingMsgByLane, lane.laneId);
						let bestMsg = null;
						let bestDiff = Infinity;
						if (rawTs > 1e11) for (const cand of lane.incomingMsgPlacements) {
							if (claimed.has(cand.pid)) continue;
							if (minStepIdx != null && cand.stepIdx < minStepIdx) continue;
							if (cand.createdAt > 1e11) {
								const delta = cand.createdAt - rawTs;
								if (delta >= 0 && delta <= 6e4 && delta < bestDiff) {
									bestDiff = delta;
									bestMsg = cand;
								}
							}
						}
						if (!bestMsg && rawTs <= 1e11) bestMsg = lane.incomingMsgPlacements.find((cand) => !claimed.has(cand.pid) && (minStepIdx == null || cand.stepIdx >= minStepIdx)) || null;
						if (bestMsg) {
							claimed.add(bestMsg.pid);
							return {
								stepId: bestMsg.pid,
								side: "start",
								offsetInStep: 0
							};
						}
					}
					if (rawTs > 1e11) {
						const startIdx = minStepIdx != null ? Math.max(0, minStepIdx) : 0;
						if (dir === "out") for (let idx = startIdx; idx < lane.order.length; idx++) {
							const sid = lane.order[idx];
							const meta = lane.metaByStepId.get(sid);
							if (String(meta?.placement?.kind || lane.placementsById.get(sid)?.kind || "") !== "container" || meta?.isExpanded && meta?.inlineChildren?.length > 0) continue;
							const { startMs, endMs } = computeContainerBoundsMs(lane, sid);
							if (startMs > 1e11 && endMs >= startMs && rawTs >= startMs - 2e3 && rawTs <= endMs + 2e3) return resolveCollapsedContainerPort(lane, sid, rawTs, targetPrev, dir);
						}
						let bestSid = null;
						let bestDiff = Infinity;
						for (let idx = startIdx; idx < lane.order.length; idx++) {
							const sid = lane.order[idx];
							const meta = lane.metaByStepId.get(sid);
							const at = Number(meta?.placement?.createdAt || lane.placementsById.get(sid)?.createdAt || 0) || 0;
							if (at <= 1e11) continue;
							const diff = dir === "in" ? at - rawTs : rawTs - at;
							if (diff < 0 || diff > 18e4) continue;
							if (diff < bestDiff) {
								bestDiff = diff;
								bestSid = sid;
							}
						}
						if (bestSid) {
							const meta = lane.metaByStepId.get(bestSid);
							if (String(meta?.placement?.kind || lane.placementsById.get(bestSid)?.kind || "") === "container" && !(meta?.isExpanded && meta?.inlineChildren?.length > 0)) return resolveCollapsedContainerPort(lane, bestSid, rawTs, targetPrev, dir);
							return {
								stepId: bestSid,
								side: dir === "out" ? "end" : "start",
								offsetInStep: dir === "out" ? lane.spanById.get(bestSid) || 0 : 0
							};
						}
					}
					return null;
				};
				const dagEdges = [];
				const resolvedEdges = [];
				let portSeq = 0;
				for (let i = 0; i < canonicalMessages.length; i++) {
					const { senderLane, receiverLane, senderEv, receiverEv } = canonicalMessages[i];
					const senderIsAnc = isAncestor(senderLane.laneId, receiverLane.laneId);
					const receiverIsAnc = isAncestor(receiverLane.laneId, senderLane.laneId);
					const senderMinIdx = senderIsAnc ? findSpawnStepIdxOnAncestor(senderLane, receiverLane) : null;
					const receiverMinIdx = receiverIsAnc ? findSpawnStepIdxOnAncestor(receiverLane, senderLane) + 1 : null;
					const fromPortSpec = resolveEndpointPort(senderLane, senderEv, receiverEv, "out", senderMinIdx != null && senderMinIdx >= 0 ? senderMinIdx : null);
					const toPortSpec = resolveEndpointPort(receiverLane, receiverEv, senderEv, "in", receiverMinIdx != null && receiverMinIdx > 0 ? receiverMinIdx : null);
					if (!fromPortSpec || !toPortSpec) continue;
					if (!senderEv && senderLane.laneId === receiverLane.spawnParentLaneId && receiverLane.order.length > 0 && toPortSpec.stepId === receiverLane.order[0] && Number(receiverEv?.turn || 0) <= 1) continue;
					const finalFromPortSpec = senderLane.laneId === receiverLane.spawnParentLaneId && fromPortSpec.stepId && fromPortSpec.stepId === receiverLane.spawnParentStepId && fromPortSpec.side === "interior" ? {
						stepId: fromPortSpec.stepId,
						side: "end",
						offsetInStep: senderLane.spanById.get(fromPortSpec.stepId) || 0
					} : fromPortSpec;
					const fromPortId = `gp_out_${portSeq}`;
					const toPortId = `gp_in_${portSeq}`;
					portSeq++;
					senderLane.ports.push({
						portId: fromPortId,
						...finalFromPortSpec
					});
					receiverLane.ports.push({
						portId: toPortId,
						...toPortSpec
					});
					const isPeer = !senderIsAnc && !receiverIsAnc;
					const flowDirection = receiverIsAnc ? "in" : "out";
					const evKey = senderEv?.eventId || receiverEv?.eventId || `${fromPortSpec.stepId || "ul"}::${toPortSpec.stepId || "ul"}::${senderEv?.timeMs || receiverEv?.timeMs || i}::${i}`;
					const edgeId = `comm::${senderLane.laneId}::${receiverLane.laneId}::${flowDirection}::${evKey}`;
					dagEdges.push({
						id: edgeId,
						fromPortId,
						toPortId,
						alignable: true
					});
					resolvedEdges.push({
						id: edgeId,
						fromPortId,
						toPortId,
						fromLaneId: senderLane.laneId,
						toLaneId: receiverLane.laneId,
						parentSessionId: receiverIsAnc ? receiverLane.laneId : senderIsAnc ? senderLane.laneId : rootSession.id,
						isPeer,
						flowDirection,
						summary: senderEv?.summary || senderEv?.preview || receiverEv?.summary || receiverEv?.preview || ""
					});
				}
				const dagResult = solveGlobalTimelineDag({
					lanes: lanesList.map((l) => ({
						laneId: l.laneId,
						order: l.order,
						spanById: l.spanById,
						gapBeforeById: l.gapBeforeById.size > 0 ? l.gapBeforeById : null,
						totalNaturalSpan: l.totalNaturalSpan,
						spawnParentLaneId: l.spawnParentLaneId,
						spawnParentStepId: l.spawnParentStepId,
						spawnOriginOffset: l.spawnOriginOffset,
						spawnClippedBefore: l.spawnClippedBefore,
						returnParentLaneId: l.returnParentLaneId,
						returnParentStepId: l.returnParentStepId,
						ports: l.ports
					})),
					edges: dagEdges,
					itemGap
				});
				const plan = {
					rootLaneId: rootSession.id,
					lanesById: laneById,
					resolvedEdges,
					dagResult
				};
				rootSession[cacheKey] = plan;
				return plan;
			}
			function emitGlobalSolvedCommLinks({ direction, globalPlan, rootOrigin, mountedCommLinks }) {
				if (!globalPlan || !globalPlan.dagResult || !Array.isArray(globalPlan.resolvedEdges)) return;
				const isTB = direction === "tb";
				const { acceptedEdgeIds, portCoordById } = globalPlan.dagResult;
				const seenEdgeIds = /* @__PURE__ */ new Set();
				for (let i = 0; i < globalPlan.resolvedEdges.length; i++) {
					const e = globalPlan.resolvedEdges[i];
					if (!e || !acceptedEdgeIds.has(e.id) || seenEdgeIds.has(e.id)) continue;
					const srcRel = portCoordById.get(e.fromPortId);
					const dstRel = portCoordById.get(e.toPortId);
					if (srcRel == null || dstRel == null) continue;
					const fromBox = byId.get(e.fromLaneId);
					const toBox = byId.get(e.toLaneId);
					if (!fromBox || !toBox) continue;
					seenEdgeIds.add(e.id);
					const srcMain = Math.round(rootOrigin + srcRel);
					const dstMain = Math.round(rootOrigin + dstRel);
					if (isTB) {
						const fromRight = fromBox.railBaselineX != null ? fromBox.railBaselineX : fromBox.x + UNIFORM_BAR_HEIGHT / 2;
						const fromLeft = fromRight - UNIFORM_BAR_HEIGHT;
						const toRight = toBox.railBaselineX != null ? toBox.railBaselineX : toBox.x + UNIFORM_BAR_HEIGHT / 2;
						const toLeft = toRight - UNIFORM_BAR_HEIGHT;
						const x1 = fromRight < toRight ? fromRight : fromRight > toRight ? fromLeft : fromRight;
						const x2 = fromRight < toRight ? toLeft : fromRight > toRight ? toRight : toRight;
						mountedCommLinks.push({
							id: e.id,
							direction: "tb",
							kind: e.isPeer ? "peer" : "parent-child",
							flowDirection: e.flowDirection,
							parentSessionId: e.parentSessionId,
							fromSessionId: e.fromLaneId,
							toSessionId: e.toLaneId,
							x1,
							y1: srcMain,
							x2,
							y2: dstMain,
							barrierY: e.flowDirection === "in" ? dstMain : srcMain,
							childAttachY: e.flowDirection === "in" ? srcMain : dstMain,
							childBaseX: e.flowDirection === "in" ? x1 : x2,
							parentBaseX: e.flowDirection === "in" ? x2 : x1,
							summary: e.summary || ""
						});
					} else {
						const fromTop = fromBox.railBaselineY != null ? fromBox.railBaselineY : fromBox.y - UNIFORM_BAR_HEIGHT / 2;
						const fromBot = fromTop + UNIFORM_BAR_HEIGHT;
						const toTop = toBox.railBaselineY != null ? toBox.railBaselineY : toBox.y - UNIFORM_BAR_HEIGHT / 2;
						const toBot = toTop + UNIFORM_BAR_HEIGHT;
						const y1 = fromTop < toTop ? fromBot : fromTop > toTop ? fromTop : fromBot;
						const y2 = fromTop < toTop ? toTop : fromTop > toTop ? toBot : toBot;
						mountedCommLinks.push({
							id: e.id,
							direction: "lr",
							kind: e.isPeer ? "peer" : "parent-child",
							flowDirection: e.flowDirection,
							parentSessionId: e.parentSessionId,
							fromSessionId: e.fromLaneId,
							toSessionId: e.toLaneId,
							x1: srcMain,
							y1,
							x2: dstMain,
							y2,
							barrierX: e.flowDirection === "in" ? dstMain : srcMain,
							childAttachX: e.flowDirection === "in" ? srcMain : dstMain,
							childBaseY: e.flowDirection === "in" ? y1 : y2,
							parentBaseY: e.flowDirection === "in" ? y2 : y1,
							summary: e.summary || ""
						});
					}
				}
			}
			function collectSessionAndDescendantIntentTags(sid, guard = /* @__PURE__ */ new Set()) {
				if (!sid || guard.has(sid)) return [];
				guard.add(sid);
				const out = [];
				const seen = /* @__PURE__ */ new Set();
				const addList = (list) => {
					if (!Array.isArray(list)) return;
					for (const t of list) {
						if (!t || !t.nodeId || seen.has(t.nodeId)) continue;
						seen.add(t.nodeId);
						out.push(t);
					}
				};
				const raw = rawById.get(sid);
				addList(intentLinksBySession?.[sid]);
				addList(raw?.intentTags);
				for (const ch of sessionChildren.get(sid) || []) addList(collectSessionAndDescendantIntentTags(ch.id, guard));
				return out;
			}
			function resolveIntentRootMeta(tag) {
				if (!tag || !tag.nodeId) return null;
				const nid = String(tag.nodeId);
				const rootId = intentHierarchy?.nodeToRootId?.[nid] || nid;
				const rootNode = intentHierarchy?.rootsById?.[rootId] || intentHierarchy?.nodesById?.[rootId] || null;
				return {
					id: rootId,
					title: rootNode?.title || tag.title || rootId,
					status: rootNode?.status || tag.status || "debt"
				};
			}
			function sessionMatchesIntentFilter(sid, filterId) {
				if (!filterId) return true;
				const tags = collectSessionAndDescendantIntentTags(sid);
				for (const t of tags) {
					if (t.nodeId === filterId) return true;
					const rid = intentHierarchy?.nodeToRootId?.[t.nodeId];
					if (rid && rid === filterId) return true;
				}
				return false;
			}
			function buildSessionNodeModel(raw, depth, modelOpts = null) {
				if (visitedSessions.has(raw.id)) return null;
				visitedSessions.add(raw.id);
				const isRoot = raw.id === rootData.id;
				const isMain = !isRoot && (raw.isMain || depth === 1);
				const rawDirectSubs = sessionChildren.get(raw.id) || [];
				const directSubs = isRoot && activeIntentFilterId ? rawDirectSubs.filter((sub) => sessionMatchesIntentFilter(sub.id, activeIntentFilterId)) : rawDirectSubs;
				const showSubs = shouldShowChildrenOf(raw.id);
				const isMountedSub = Boolean(modelOpts?.mountedOnParent);
				const subRailBudget = isMountedSub && !disableRailWindow ? Math.max(150, Math.min(280, Math.round(railWindowPx * .42))) : null;
				const expanded = !isRoot ? expandedTrees[raw.id] : null;
				const ctxRoots = expanded && Array.isArray(expanded.placements) && expanded.placements.length > 0 ? buildSessionContextRoots(raw, expanded.placements, expanded.forkMeta || null, subRailBudget) : [];
				const mountedStubSpan = isMountedSub ? expanded && ctxRoots.length === 0 ? 12 : Math.max(18, Math.min(48, Math.round(14 + Math.log2(1 + Math.max(1, Number(raw.messageCount || raw.contextSummary?.placementCount || 2))) * 7))) : 0;
				const intentTags = !isRoot && intentLinksBySession && Array.isArray(intentLinksBySession[raw.id]) ? intentLinksBySession[raw.id] : Array.isArray(raw.intentTags) ? raw.intentTags : [];
				const hasTimelineAnchors = Boolean(expanded && (Array.isArray(expanded.spawnEvents) && expanded.spawnEvents.length > 0 || Array.isArray(expanded.placements) && expanded.placements.some((p) => Number(p?.createdAt) > 1e11) && directSubs.some((sub) => Number(sub?.createdAtMs || sub?.createdAt) > 1e11)));
				const mountChildrenOnTimeline = Boolean(!isRoot && showSubs && ctxRoots.length > 0 && directSubs.length > 0 && hasTimelineAnchors);
				let winSlice = null;
				const childSessions = [];
				const mountedCandidateChildren = [];
				if (isRoot && lensMode === "intent" && showSubs) {
					const groupMap = /* @__PURE__ */ new Map();
					const unlinkedSessions = [];
					for (const sub of directSubs) {
						const tags = collectSessionAndDescendantIntentTags(sub.id);
						const chosenTag = filterActiveSessionIntents(tags)[0] || tags[0] || null;
						const rootMeta = chosenTag ? resolveIntentRootMeta(chosenTag) : null;
						if (!rootMeta) {
							unlinkedSessions.push(sub);
							continue;
						}
						if (!groupMap.has(rootMeta.id)) groupMap.set(rootMeta.id, {
							meta: rootMeta,
							sessions: []
						});
						groupMap.get(rootMeta.id).sessions.push(sub);
					}
					const statusRank = (st) => {
						const s = String(st || "").toLowerCase();
						if (s === "running" || s === "in_progress" || s === "active") return 0;
						if (s === "needs_decision" || s === "needs_input" || s === "correction" || s === "blocked") return 1;
						if (s === "debt" || s === "todo" || s === "pending" || s === "open") return 2;
						return 3;
					};
					const orderedGroups = [...groupMap.values()].sort((a, b) => {
						const aRun = a.sessions.some((s) => isSessRunning(s)) ? 0 : 1;
						const bRun = b.sessions.some((s) => isSessRunning(s)) ? 0 : 1;
						if (aRun !== bRun) return aRun - bRun;
						const sr = statusRank(a.meta.status) - statusRank(b.meta.status);
						if (sr !== 0) return sr;
						const aTs = Number(a.sessions[0]?.createdAtMs || 0) || 0;
						return (Number(b.sessions[0]?.createdAtMs || 0) || 0) - aTs;
					});
					const buildGroupNode = (gid, rootId, title, status, members, isUnlinked = false) => {
						const groupOpen = !collapsedIntentGroups[gid];
						const gWin = groupOpen ? sliceVirtualWindow(gid, members) : null;
						const builtMembers = [];
						if (gWin) for (let i = 0; i < gWin.items.length; i++) {
							const sub = gWin.items[i];
							const built = buildSessionNodeModel(sub, depth + 1);
							if (built) {
								if (gWin.hiddenBefore > 0 && i === 0) built.edgeFade = "before";
								else if (gWin.hiddenAfter > 0 && i === gWin.items.length - 1) built.edgeFade = "after";
								else built.edgeFade = null;
								builtMembers.push(built);
							}
						}
						const runningCount = members.filter((m) => isSessRunning(m)).length;
						return {
							id: gid,
							kind: "intent-group",
							isRoot: false,
							isMain: false,
							rootIntentId: rootId,
							title,
							status,
							isUnlinked,
							sessionCount: members.length,
							runningCount,
							directChildCount: members.length,
							childrenExpanded: groupOpen,
							windowSlice: gWin,
							childSessions: builtMembers,
							mountedCandidateChildren: [],
							mountChildrenOnTimeline: false,
							ctxRoots: [],
							intentTags: [],
							edgeType: "root",
							edgeFade: null
						};
					};
					for (const grp of orderedGroups) {
						const gid = `igroup::${grp.meta.id}`;
						childSessions.push(buildGroupNode(gid, grp.meta.id, grp.meta.title, grp.meta.status, grp.sessions, false));
					}
					if (unlinkedSessions.length > 0) childSessions.push(buildGroupNode("igroup::__unlinked__", null, "未挂意图会话", "debt", unlinkedSessions, true));
				} else if (mountChildrenOnTimeline) for (const sub of directSubs) {
					const built = buildSessionNodeModel(sub, depth + 1, { mountedOnParent: true });
					if (built) mountedCandidateChildren.push(built);
				}
				else {
					winSlice = showSubs ? sliceVirtualWindow(raw.id, directSubs) : null;
					if (winSlice) for (let i = 0; i < winSlice.items.length; i++) {
						const sub = winSlice.items[i];
						const built = buildSessionNodeModel(sub, depth + 1);
						if (built) {
							if (winSlice.hiddenBefore > 0 && i === 0) built.edgeFade = "before";
							else if (winSlice.hiddenAfter > 0 && i === winSlice.items.length - 1) built.edgeFade = "after";
							else built.edgeFade = null;
							childSessions.push(built);
						}
					}
				}
				return {
					...raw,
					kind: isRoot ? "workspace" : "session",
					isRoot,
					isMain,
					intentTags,
					mountedOnParent: isMountedSub,
					hasInlineRail: isMountedSub && ctxRoots.length > 0,
					mountedStubSpan,
					mountChildrenOnTimeline,
					mountedCandidateChildren,
					edgeType: isRoot ? "root" : raw.edgeType || (isMain ? "root" : raw.isSeeded ? "lineage" : "spawn"),
					directChildCount: rawDirectSubs.length,
					filteredChildCount: directSubs.length,
					childrenExpanded: showSubs,
					windowSlice: winSlice,
					childSessions,
					ctxRoots,
					edgeFade: null
				};
			}
			const panoramaRoot = buildSessionNodeModel(rootData, 0);
			function estimateContextUnitSpan(u, isTB) {
				if (!u) return 0;
				const own = isTB ? u.unitH || u.h || 0 : u.unitW || u.w || 0;
				const kids = Array.isArray(u.branchChildren) ? u.branchChildren : [];
				if (kids.length === 0) return own;
				let maxKid = 0;
				for (const ch of kids) {
					const sp = estimateContextUnitSpan(ch, isTB);
					if (sp > maxKid) maxKid = sp;
				}
				return own + (u.stepGap ?? itemGap) + maxKid;
			}
			function classifyMountedIntentFlows(parentSession, childSession) {
				const parentAll = Array.isArray(parentSession?.intentTags) ? parentSession.intentTags : [];
				const childAll = Array.isArray(childSession?.intentTags) ? childSession.intentTags : [];
				const parentById = /* @__PURE__ */ new Map();
				for (const t of parentAll) if (t && t.nodeId) parentById.set(String(t.nodeId), t);
				const parentActive = filterActiveSessionIntents(parentAll);
				const flows = [];
				const seen = /* @__PURE__ */ new Set();
				const isDoneStatus = (st) => {
					const k = String(st || "").toLowerCase();
					return k === "accepted" || k === "completed" || k === "done" || k === "archived" || k === "superseded";
				};
				for (const ct of childAll) {
					if (!ct || !ct.nodeId) continue;
					const cid = String(ct.nodeId);
					if (seen.has(cid)) continue;
					seen.add(cid);
					const metaNode = intentHierarchy?.nodesById?.[cid] || null;
					const pId = metaNode?.parentId ? String(metaNode.parentId) : null;
					const rootId = intentHierarchy?.nodeToRootId?.[cid] ? String(intentHierarchy.nodeToRootId[cid]) : null;
					if (parentById.has(cid)) flows.push({
						mode: "same",
						intentId: cid,
						parentIntentId: cid,
						title: ct.title || cid,
						status: ct.status || "running",
						isCompleted: isDoneStatus(ct.status)
					});
					else if (pId && parentById.has(pId) || rootId && rootId !== cid && parentById.has(rootId)) {
						const anchorParentId = pId && parentById.has(pId) ? pId : rootId;
						flows.push({
							mode: "sub-intent",
							intentId: cid,
							parentIntentId: anchorParentId,
							title: ct.title || cid,
							status: ct.status || "running",
							isCompleted: isDoneStatus(ct.status)
						});
					} else flows.push({
						mode: "independent",
						intentId: cid,
						parentIntentId: null,
						title: ct.title || cid,
						status: ct.status || "running",
						isCompleted: isDoneStatus(ct.status)
					});
				}
				if (flows.length === 0 && parentActive.length > 0) {
					const inheritedParent = parentActive[0];
					flows.push({
						mode: "inherited",
						intentId: String(inheritedParent.nodeId),
						parentIntentId: String(inheritedParent.nodeId),
						title: inheritedParent.title || String(inheritedParent.nodeId),
						status: inheritedParent.status || "running",
						isCompleted: false
					});
				}
				return flows;
			}
			if (direction === "lr") {
				const sibGap = cfg.sessionSiblingGapV ?? 12;
				const childGap = cfg.sessionChildGapV ?? 8;
				const indentX = cfg.sessionIndentX ?? 22;
				const anchorDims = nodeDimensions({ kind: "window-anchor" }, cfg, "lr");
				function measureSessionLR(s) {
					if (s.ctxRoots.length > 0) {
						for (const cr of s.ctxRoots) measureContextUnitLR(cr);
						const r0 = s.ctxRoots[0];
						r0.relRailY = 0;
						let maxRailSpan = estimateContextUnitSpan(r0, false);
						for (let i = 1; i < s.ctxRoots.length; i++) maxRailSpan = Math.max(maxRailSpan, estimateContextUnitSpan(s.ctxRoots[i], false));
						s.ownRailSpanW = maxRailSpan;
					} else s.ownRailSpanW = 0;
					const dims = nodeDimensions(s, cfg, "lr");
					s.w = dims.w;
					s.h = dims.h;
					if (s.ctxRoots.length > 0) {
						const r0 = s.ctxRoots[0];
						r0.relRailY = 0;
						let topExt = s.mountedOnParent ? 0 : Math.max(s.h / 2, r0.subtreeTop);
						let botExt = s.mountedOnParent ? Math.max(26, r0.subtreeBottom) : Math.max(s.h / 2, r0.subtreeBottom);
						for (let i = 1; i < s.ctxRoots.length; i++) {
							const ri = s.ctxRoots[i];
							botExt += cfg.forkGapV ?? 14;
							ri.relRailY = botExt + (s.mountedOnParent ? 2 : ri.subtreeTop);
							botExt = ri.relRailY + ri.subtreeBottom;
						}
						s.ownTop = topExt;
						s.ownBottom = botExt;
						s.ownBandH = topExt + botExt;
					} else {
						s.ownTop = s.mountedOnParent ? 0 : s.h / 2;
						s.ownBottom = s.mountedOnParent ? 26 : s.h / 2;
						s.ownBandH = s.ownTop + s.ownBottom;
					}
					if (Array.isArray(s.mountedCandidateChildren) && s.mountedCandidateChildren.length > 0) for (const mc of s.mountedCandidateChildren) measureSessionLR(mc);
					const hasTopAnchor = Boolean(s.windowSlice && (s.windowSlice.hiddenBefore > 0 || s.windowSlice.isExpandedAll));
					const hasBottomAnchor = Boolean(s.windowSlice && s.windowSlice.hiddenAfter > 0);
					s.hasTopAnchor = hasTopAnchor;
					s.hasBottomAnchor = hasBottomAnchor;
					let kidsH = 0;
					if (hasTopAnchor) kidsH += anchorDims.h + childGap;
					for (let i = 0; i < s.childSessions.length; i++) {
						const ch = s.childSessions[i];
						measureSessionLR(ch);
						if (i > 0) kidsH += s.isRoot ? sibGap : childGap;
						kidsH += ch.totalBandH;
					}
					if (hasBottomAnchor) kidsH += childGap + anchorDims.h;
					s.childrenBlockH = kidsH;
					const topToKidsGap = s.isRoot ? cfg.rootToSessionsGapV ?? 14 : childGap;
					s.totalBandH = kidsH > 0 ? s.ownBandH + topToKidsGap + kidsH : s.ownBandH;
					return s.totalBandH;
				}
				measureSessionLR(panoramaRoot);
				function assignSessionLR(s, leftX, bandTopY, parentId, depth, assignOpts = null) {
					const isMountedOnParent = Boolean(assignOpts?.mountedOnParent);
					const pillY = isMountedOnParent ? bandTopY : bandTopY + s.ownTop;
					const boxCenterY = isMountedOnParent ? bandTopY + UNIFORM_BAR_HEIGHT / 2 : pillY;
					const flat = {
						...s,
						x: leftX + s.w / 2,
						y: boxCenterY,
						railBaselineY: pillY,
						depth,
						mountedOnParent: isMountedOnParent,
						hasInlineRail: isMountedOnParent && s.ctxRoots.length > 0,
						hasVisibleChildren: s.childSessions.length > 0 || s.ctxRoots.length > 0 || (s.mountedCandidateChildren?.length || 0) > 0
					};
					registerFlatNode(flat, parentId);
					if (parentId && !isMountedOnParent) {
						const sem = parentId === rootData.id || s.kind === "intent-group" || parentId.startsWith("igroup::") ? "workspace-spine" : s.edgeType === "lineage" ? "session-lineage-fork" : "session-lineage-spawn";
						pushEdge({
							id: `${parentId}__${flat.id}`,
							source: parentId,
							target: flat.id,
							edgeType: s.edgeType || "spawn",
							edgeSemantic: sem,
							isMaterializedRail: false
						});
					}
					const ctxStartX = isMountedOnParent ? Math.round(leftX) : Math.round(leftX + s.w + (cfg.dxSessionToContext ?? 16));
					const isGlobalPlanOwner = Boolean(!isMountedOnParent && s.mountChildrenOnTimeline && Array.isArray(s.mountedCandidateChildren) && s.mountedCandidateChildren.length > 0);
					const globalPlanLR = isGlobalPlanOwner ? solveGlobalTimelinePlan(s, false) : assignOpts?.globalPlan || null;
					const globalRootOriginX = isGlobalPlanOwner ? ctxStartX : assignOpts?.rootOrigin ?? ctxStartX;
					const rawLaneWaitGaps = globalPlanLR?.dagResult?.waitGapsByLaneId?.get(s.id) || null;
					const waitGapsByPid = rawLaneWaitGaps && rawLaneWaitGaps.size > 0 ? new Map(rawLaneWaitGaps) : null;
					const nodesBeforeRail = flatNodes.length;
					for (const cr of s.ctxRoots) assignContextUnitLR(cr, ctxStartX, pillY + (cr.relRailY || 0), flat.id, flat.id, 0, depth + 1, waitGapsByPid);
					if (isMountedOnParent && s.ctxRoots.length > 0) {
						let maxAtomX = leftX;
						for (let k = nodesBeforeRail; k < flatNodes.length; k++) {
							const kn = flatNodes[k];
							if (kn && kn.sessionId === flat.id && !kn.isFrozen) {
								const rightEdge = kn.x + kn.w / 2;
								if (rightEdge > maxAtomX) maxAtomX = rightEdge;
							}
						}
						const realW = Math.max(2, Math.round(maxAtomX - leftX));
						flat.w = realW;
						flat.x = leftX + realW / 2;
					} else if (isMountedOnParent && globalPlanLR?.dagResult?.laneOriginById?.has(s.id)) {
						const lOrig = globalPlanLR.dagResult.laneOriginById.get(s.id);
						const lEnd = globalPlanLR.dagResult.laneEndById.get(s.id);
						if (lOrig != null && lEnd != null && lEnd - lOrig > flat.w) {
							flat.w = Math.round(lEnd - lOrig);
							flat.x = leftX + flat.w / 2;
						}
					}
					let realizedBandH = s.ownBandH;
					if (s.mountChildrenOnTimeline && s.mountedCandidateChildren.length > 0) {
						const parentTree = expandedTrees[s.id];
						const parentPlacements = Array.isArray(parentTree?.placements) ? parentTree.placements : [];
						const pidToIdx = /* @__PURE__ */ new Map();
						for (let i = 0; i < parentPlacements.length; i++) {
							const pid = resolvePlacementId(parentPlacements[i]);
							if (pid) pidToIdx.set(pid, i);
						}
						const parentAtoms = [];
						const atomByPid = /* @__PURE__ */ new Map();
						const firstAtomByOwnerPid = /* @__PURE__ */ new Map();
						const lastAtomByOwnerPid = /* @__PURE__ */ new Map();
						let railAnchorBefore = null;
						let railAnchorAfter = null;
						for (let i = nodesBeforeRail; i < flatNodes.length; i++) {
							const fn = flatNodes[i];
							if (!fn || fn.sessionId !== s.id) continue;
							if (fn.kind === "rail-anchor") {
								if (fn.anchorPosition === "before") railAnchorBefore = fn;
								else if (fn.anchorPosition === "after") railAnchorAfter = fn;
							} else if (fn.kind === "context" || fn.kind === "container-child" || fn.kind === "context-run") {
								parentAtoms.push(fn);
								const pid = fn.placementId || fn.ownerPlacementId || (fn.placement ? resolvePlacementId(fn.placement) : "");
								if (pid && !atomByPid.has(String(pid))) atomByPid.set(String(pid), fn);
								if (fn.kind === "container-child" && fn.ownerPlacementId) {
									const opid = String(fn.ownerPlacementId);
									if (!firstAtomByOwnerPid.has(opid)) firstAtomByOwnerPid.set(opid, fn);
									lastAtomByOwnerPid.set(opid, fn);
								}
							}
						}
						if (parentAtoms.length > 0) {
							let firstVisIdx = Infinity;
							let lastVisIdx = -1;
							let railMinX = Infinity;
							let railMaxX = -Infinity;
							let railBaseBottomY = pillY + UNIFORM_BAR_HEIGHT + 4;
							for (const a of parentAtoms) {
								const ax1 = a.x - a.w / 2;
								const ax2 = a.x + a.w / 2;
								if (ax1 < railMinX) railMinX = ax1;
								if (ax2 > railMaxX) railMaxX = ax2;
								if (!a.isFrozen) {
									const ab = a.y + a.h / 2;
									if (ab > railBaseBottomY) railBaseBottomY = ab;
								}
								const pid = a.placementId || a.ownerPlacementId || (a.placement ? resolvePlacementId(a.placement) : "");
								const idx = pid ? pidToIdx.get(String(pid)) : void 0;
								if (idx != null) {
									if (idx < firstVisIdx) firstVisIdx = idx;
									if (idx > lastVisIdx) lastVisIdx = idx;
								}
							}
							if (!Number.isFinite(firstVisIdx)) firstVisIdx = 0;
							if (lastVisIdx < 0) lastVisIdx = parentPlacements.length - 1;
							const mountedItems = [];
							const hiddenBeforeSubs = [];
							const hiddenAfterSubs = [];
							const hasAnyIntent = Boolean(s.intentTags && s.intentTags.length > 0 || s.mountedCandidateChildren.some((mc) => mc.intentTags && mc.intentTags.length > 0));
							const explicitExpandedMap = options.explicitExpandedSessionIds || null;
							for (const ch of s.mountedCandidateChildren) {
								const childTree = expandedTrees[ch.id] || null;
								const spawnRes = resolveSpawnEventForChildSession(ch, parentTree, childTree);
								const spawnPid = spawnRes?.placementId ? String(spawnRes.placementId) : null;
								const spawnIdx = spawnPid && pidToIdx.has(spawnPid) ? pidToIdx.get(spawnPid) : null;
								const returnRes = resolveReturnEventForChildSession(ch, parentTree, spawnRes, childTree);
								const returnIdx = returnRes?.placementIndex != null ? returnRes.placementIndex : null;
								const isExplicitOpen = Boolean(explicitExpandedMap && explicitExpandedMap[ch.id]);
								const forceKeep = Boolean(isSessRunning(ch) || ch.id === activeSessionId || isExplicitOpen);
								let spawnClippedBefore = false;
								if (!forceKeep && spawnIdx != null && firstVisIdx > 0 && spawnIdx < firstVisIdx) {
									if (returnIdx != null && returnIdx >= firstVisIdx) spawnClippedBefore = true;
									else {
										hiddenBeforeSubs.push(ch);
										continue;
									}
								} else if (!forceKeep && spawnIdx != null && lastVisIdx >= 0 && spawnIdx > lastVisIdx) {
									hiddenAfterSubs.push(ch);
									continue;
								} else if (!forceKeep && spawnIdx == null && firstVisIdx > 0 && mountedItems.length >= 4) {
									hiddenBeforeSubs.push(ch);
									continue;
								}
								const baseRailStartX = railAnchorBefore ? Math.round(railAnchorBefore.x + railAnchorBefore.w / 2 + itemGap) : ctxStartX;
								const spawnAtom = spawnPid ? atomByPid.get(spawnPid) || lastAtomByOwnerPid.get(spawnPid) || null : null;
								const retPidStr = returnRes?.placementId ? String(returnRes.placementId) : null;
								const returnAtom = retPidStr ? atomByPid.get(retPidStr) || firstAtomByOwnerPid.get(retPidStr) || null : null;
								const anchorX = spawnAtom ? Math.round(spawnAtom.x + spawnAtom.w / 2) : spawnClippedBefore ? baseRailStartX : Math.max(ctxStartX, railMinX);
								const returnAnchorX = returnAtom ? Math.round(returnAtom.x - returnAtom.w / 2) : null;
								const solvedOriginRel = globalPlanLR?.dagResult?.laneOriginById?.get(ch.id);
								const solvedEndRel = globalPlanLR?.dagResult?.laneEndById?.get(ch.id);
								const childSpanW = Math.max(8, solvedOriginRel != null && solvedEndRel != null ? Math.round(solvedEndRel - solvedOriginRel) : ch.ctxRoots.length > 0 ? Math.round(ch.ownRailSpanW || ch.w) : Math.round(ch.w));
								const childX = solvedOriginRel != null ? Math.max(ctxStartX, Math.round(globalRootOriginX + solvedOriginRel)) : Math.max(ctxStartX, Math.round(anchorX));
								const returnAcceptedLR = Boolean(globalPlanLR?.dagResult?.acceptedReturnLaneIds?.has(ch.id));
								const hasVisibleReturn = Boolean(returnAcceptedLR && returnAtom && returnAtom.id !== spawnAtom?.id && !isSessRunning(ch) && returnAnchorX != null && returnAnchorX >= childX);
								const reserveEndX = Math.max(childX + childSpanW, hasVisibleReturn ? returnAnchorX : childX + childSpanW);
								mountedItems.push({
									ch,
									spawnRes,
									returnRes,
									spawnAtom,
									returnAtom,
									spawnClippedBefore,
									anchorX,
									returnAnchorX,
									childX,
									childSpanW,
									hasVisibleReturn,
									reserveEndX,
									createdAtMs: Number(ch.createdAtMs || ch.createdAt || 0) || 0
								});
							}
							if (hiddenBeforeSubs.length > 0 && railAnchorBefore) {
								railAnchorBefore.hiddenSubCount = hiddenBeforeSubs.length;
								railAnchorBefore.hiddenSubIds = hiddenBeforeSubs.map((c) => c.id);
							}
							if (hiddenAfterSubs.length > 0 && railAnchorAfter) {
								railAnchorAfter.hiddenSubCount = hiddenAfterSubs.length;
								railAnchorAfter.hiddenSubIds = hiddenAfterSubs.map((c) => c.id);
							}
							flat.foldedSubBeforeCount = hiddenBeforeSubs.length;
							flat.foldedSubAfterCount = hiddenAfterSubs.length;
							flat.mountedSubCount = mountedItems.length;
							mountedItems.sort((a, b) => {
								if (Math.abs(a.childX - b.childX) > 2) return a.childX - b.childX;
								return a.createdAtMs - b.createdAtMs;
							});
							const lanes = [];
							for (const item of mountedItems) {
								let chosen = -1;
								for (let l = 0; l < lanes.length; l++) if (item.childX >= lanes[l].endX + 10) {
									chosen = l;
									break;
								}
								if (chosen === -1) {
									lanes.push({
										endX: -Infinity,
										items: []
									});
									chosen = lanes.length - 1;
								}
								lanes[chosen].items.push(item);
								lanes[chosen].endX = Math.max(lanes[chosen].endX, item.reserveEndX);
							}
							const chapterReserve = hasAnyIntent ? 34 : 12;
							const baseLaneY = Math.max(railBaseBottomY + chapterReserve, bandTopY + s.ownTop + UNIFORM_BAR_HEIGHT + chapterReserve);
							const mountedBoxBySessionId = /* @__PURE__ */ new Map();
							const laneGapV = 6;
							const placedRects = [];
							let maxRealizedBottomY = baseLaneY;
							for (let l = 0; l < lanes.length; l++) for (const item of lanes[l].items) {
								let itemTopY = baseLaneY;
								for (const pr of placedRects) if (item.childX < pr.end + 10 && item.reserveEndX > pr.start - 10) {
									if (pr.bottom + laneGapV > itemTopY) itemTopY = pr.bottom + laneGapV;
								}
								const nodesBeforeChild = flatNodes.length;
								const chBandH = assignSessionLR(item.ch, item.childX, itemTopY, flat.id, depth + 1, {
									mountedOnParent: true,
									globalPlan: globalPlanLR,
									rootOrigin: globalRootOriginX
								});
								const childBox = byId.get(item.ch.id);
								let realizedEndX = item.reserveEndX;
								if (childBox) {
									let tailX = childBox.x + childBox.w / 2;
									for (let k = nodesBeforeChild; k < flatNodes.length; k++) {
										const kn = flatNodes[k];
										if (kn && kn.sessionId === item.ch.id && !kn.isFrozen && kn.x + kn.w / 2 > tailX) tailX = kn.x + kn.w / 2;
									}
									if (tailX > realizedEndX) realizedEndX = tailX;
									mountedBoxBySessionId.set(item.ch.id, {
										box: childBox,
										tailX,
										item
									});
									const fromX = item.spawnAtom ? Math.round(item.spawnAtom.x + item.spawnAtom.w / 2) : railMinX;
									const fromY = item.spawnAtom ? item.spawnAtom.y + item.spawnAtom.h / 2 : railBaseBottomY;
									const childStartX = childBox.x - childBox.w / 2;
									const childBaseTopY = childBox.y - UNIFORM_BAR_HEIGHT / 2;
									const childBaseBottomY = childBox.y + UNIFORM_BAR_HEIGHT / 2;
									const returnAnchorX = item.returnAtom ? Math.round(item.returnAtom.x - item.returnAtom.w / 2) : null;
									const hasVisibleReturn = Boolean(item.hasVisibleReturn && item.returnAtom && returnAnchorX != null && returnAnchorX >= childStartX);
									const intentFlows = classifyMountedIntentFlows(s, item.ch);
									const intentIdSet = /* @__PURE__ */ new Set();
									for (const f of intentFlows) {
										if (f.intentId) intentIdSet.add(f.intentId);
										if (f.parentIntentId) intentIdSet.add(f.parentIntentId);
									}
									mountedSubagentLinks.push({
										id: `mount::${flat.id}::${item.ch.id}`,
										direction: "lr",
										parentSessionId: flat.id,
										childSessionId: item.ch.id,
										childTitle: item.ch.title || item.ch.id,
										kind: item.spawnRes?.isFork ? "fork" : "spawn",
										isRunning: isSessRunning(item.ch),
										spawnClippedBefore: Boolean(item.spawnClippedBefore),
										lane: l,
										fromX,
										fromY,
										toX: childStartX,
										toY: childBaseTopY,
										childStartX,
										childEndX: tailX,
										childMidY: childBox.y,
										childBaseBottomY,
										hasReturn: hasVisibleReturn,
										returnX: hasVisibleReturn ? returnAnchorX : null,
										returnY: hasVisibleReturn ? item.returnAtom.y + item.returnAtom.h / 2 : null,
										childTailX: tailX,
										childTailY: childBox.y,
										intentIds: [...intentIdSet],
										intentFlows
									});
								}
								const itemBottomY = itemTopY + chBandH;
								placedRects.push({
									start: item.childX,
									end: realizedEndX,
									bottom: itemBottomY
								});
								if (itemBottomY + laneGapV > maxRealizedBottomY) maxRealizedBottomY = itemBottomY + laneGapV;
							}
							const laneCursorY = maxRealizedBottomY;
							if (isGlobalPlanOwner && globalPlanLR) emitGlobalSolvedCommLinks({
								direction: "lr",
								globalPlan: globalPlanLR,
								rootOrigin: globalRootOriginX,
								mountedCommLinks
							});
							if (lanes.length > 0) realizedBandH = Math.max(realizedBandH, laneCursorY - bandTopY);
						}
					}
					if (s.childrenBlockH > 0) {
						const topToKidsGap = s.isRoot ? cfg.rootToSessionsGapV ?? 14 : childGap;
						let cursorY = bandTopY + realizedBandH + topToKidsGap;
						const childLeftX = leftX + indentX;
						const blockStartY = cursorY;
						if (s.hasTopAnchor) {
							const aid = `win_top::${s.id}`;
							registerFlatNode({
								id: aid,
								kind: "window-anchor",
								anchorPosition: "before",
								groupKey: s.id,
								hiddenCount: s.windowSlice.hiddenBefore,
								totalCount: s.windowSlice.total,
								windowSize: virtualWindowSize,
								isExpandedAll: s.windowSlice.isExpandedAll,
								x: childLeftX + anchorDims.w / 2,
								y: cursorY + anchorDims.h / 2,
								w: anchorDims.w,
								h: anchorDims.h,
								depth: depth + 1
							}, flat.id);
							pushEdge({
								id: `${flat.id}__${aid}`,
								source: flat.id,
								target: aid,
								edgeType: "window-spine",
								edgeSemantic: "window-spine",
								isMaterializedRail: false
							});
							cursorY += anchorDims.h + childGap;
						}
						for (let i = 0; i < s.childSessions.length; i++) {
							const ch = s.childSessions[i];
							if (i > 0) cursorY += s.isRoot ? sibGap : childGap;
							const chRealizedH = assignSessionLR(ch, childLeftX, cursorY, flat.id, depth + 1);
							cursorY += chRealizedH;
						}
						if (s.hasBottomAnchor) {
							cursorY += childGap;
							const aid = `win_bot::${s.id}`;
							registerFlatNode({
								id: aid,
								kind: "window-anchor",
								anchorPosition: "after",
								groupKey: s.id,
								hiddenCount: s.windowSlice.hiddenAfter,
								totalCount: s.windowSlice.total,
								windowSize: virtualWindowSize,
								isExpandedAll: false,
								x: childLeftX + anchorDims.w / 2,
								y: cursorY + anchorDims.h / 2,
								w: anchorDims.w,
								h: anchorDims.h,
								depth: depth + 1
							}, flat.id);
							pushEdge({
								id: `${flat.id}__${aid}`,
								source: flat.id,
								target: aid,
								edgeType: "window-spine",
								edgeSemantic: "window-spine",
								isMaterializedRail: false
							});
							cursorY += anchorDims.h;
						}
						if (s.windowSlice && s.windowSlice.isWindowed) {
							const pillW = (s.isRoot ? cfg.sizes.sessionMain.w : cfg.sizes.sessionSub.w) || 118;
							virtualWindows.push({
								groupKey: s.id,
								direction: "lr",
								totalCount: s.windowSlice.total,
								windowSize: virtualWindowSize,
								offset: s.windowSlice.start,
								hiddenBefore: s.windowSlice.hiddenBefore,
								hiddenAfter: s.windowSlice.hiddenAfter,
								isExpandedAll: s.windowSlice.isExpandedAll,
								spineX: leftX + 11,
								minX: leftX + 2,
								maxX: childLeftX + pillW + 14,
								minY: blockStartY - 6,
								maxY: cursorY + 6
							});
						}
						realizedBandH = Math.max(realizedBandH, cursorY - bandTopY);
					}
					return realizedBandH;
				}
				assignSessionLR(panoramaRoot, cfg.rootX, cfg.rootY, null, 0);
			} else {
				const sibGap = cfg.sessionSiblingGapH ?? 18;
				const childGap = cfg.sessionChildGapH ?? 16;
				const anchorDims = nodeDimensions({ kind: "window-anchor" }, cfg, "tb");
				function measureSessionTB(s) {
					if (s.ctxRoots.length > 0) {
						for (const cr of s.ctxRoots) measureContextUnitTB(cr);
						const r0 = s.ctxRoots[0];
						r0.relRailX = 0;
						let maxRailSpan = estimateContextUnitSpan(r0, true);
						for (let i = 1; i < s.ctxRoots.length; i++) maxRailSpan = Math.max(maxRailSpan, estimateContextUnitSpan(s.ctxRoots[i], true));
						s.ownRailSpanH = maxRailSpan;
					} else s.ownRailSpanH = 0;
					const dims = nodeDimensions(s, cfg, "tb");
					s.w = dims.w;
					s.h = dims.h;
					if (s.ctxRoots.length > 0) {
						const r0 = s.ctxRoots[0];
						r0.relRailX = 0;
						let leftExt = s.mountedOnParent ? 26 : Math.max(s.w / 2, r0.subtreeLeft);
						let rightExt = s.mountedOnParent ? 2 : Math.max(s.w / 2, r0.subtreeRight);
						for (let i = 1; i < s.ctxRoots.length; i++) {
							const ri = s.ctxRoots[i];
							rightExt += cfg.forkGapH ?? 16;
							ri.relRailX = rightExt + (s.mountedOnParent ? 20 : ri.subtreeLeft);
							rightExt = ri.relRailX + (s.mountedOnParent ? 2 : ri.subtreeRight);
						}
						s.ownLeft = leftExt;
						s.ownRight = rightExt;
						s.ownBandW = leftExt + rightExt;
					} else {
						s.ownLeft = s.mountedOnParent ? 26 : s.w / 2;
						s.ownRight = s.mountedOnParent ? 2 : s.w / 2;
						s.ownBandW = s.ownLeft + s.ownRight;
					}
					if (Array.isArray(s.mountedCandidateChildren) && s.mountedCandidateChildren.length > 0) for (const mc of s.mountedCandidateChildren) measureSessionTB(mc);
					const hasTopAnchor = Boolean(s.windowSlice && (s.windowSlice.hiddenBefore > 0 || s.windowSlice.isExpandedAll));
					const hasBottomAnchor = Boolean(s.windowSlice && s.windowSlice.hiddenAfter > 0);
					s.hasTopAnchor = hasTopAnchor;
					s.hasBottomAnchor = hasBottomAnchor;
					let kidsW = 0;
					if (hasTopAnchor) kidsW += anchorDims.w + childGap;
					for (let i = 0; i < s.childSessions.length; i++) {
						const ch = s.childSessions[i];
						measureSessionTB(ch);
						if (i > 0) kidsW += s.isRoot ? sibGap : childGap;
						kidsW += ch.totalBandW;
					}
					if (hasBottomAnchor) kidsW += childGap + anchorDims.w;
					s.childrenBlockW = kidsW;
					if (s.isRoot) s.totalBandW = Math.max(s.ownBandW, kidsW);
					else s.totalBandW = kidsW > 0 ? s.ownBandW + childGap + kidsW : s.ownBandW;
					return s.totalBandW;
				}
				measureSessionTB(panoramaRoot);
				function assignSessionTB(s, bandLeftX, topY, parentId, depth, assignOpts = null) {
					const isMountedOnParent = Boolean(assignOpts?.mountedOnParent);
					const pillX = isMountedOnParent ? bandLeftX + UNIFORM_BAR_HEIGHT : s.isRoot ? bandLeftX + s.w / 2 : bandLeftX + s.ownLeft;
					const boxCenterX = isMountedOnParent ? bandLeftX + UNIFORM_BAR_HEIGHT / 2 : pillX;
					const pillY = topY + s.h / 2;
					const flat = {
						...s,
						x: boxCenterX,
						y: pillY,
						railBaselineX: pillX,
						depth,
						mountedOnParent: isMountedOnParent,
						hasInlineRail: isMountedOnParent && s.ctxRoots.length > 0,
						hasVisibleChildren: s.childSessions.length > 0 || s.ctxRoots.length > 0 || (s.mountedCandidateChildren?.length || 0) > 0
					};
					registerFlatNode(flat, parentId);
					if (parentId && !isMountedOnParent) {
						const sem = parentId === rootData.id || s.kind === "intent-group" || parentId.startsWith("igroup::") ? "workspace-spine" : s.edgeType === "lineage" ? "session-lineage-fork" : "session-lineage-spawn";
						pushEdge({
							id: `${parentId}__${flat.id}`,
							source: parentId,
							target: flat.id,
							edgeType: s.edgeType || "spawn",
							edgeSemantic: sem,
							isMaterializedRail: false
						});
					}
					const ctxStartY = isMountedOnParent ? Math.round(topY) : Math.round(topY + s.h + (cfg.dySessionToContext ?? 16));
					const isGlobalPlanOwner = Boolean(!isMountedOnParent && s.mountChildrenOnTimeline && Array.isArray(s.mountedCandidateChildren) && s.mountedCandidateChildren.length > 0);
					const globalPlanTB = isGlobalPlanOwner ? solveGlobalTimelinePlan(s, true) : assignOpts?.globalPlan || null;
					const globalRootOriginY = isGlobalPlanOwner ? ctxStartY : assignOpts?.rootOrigin ?? ctxStartY;
					const rawLaneWaitGaps = globalPlanTB?.dagResult?.waitGapsByLaneId?.get(s.id) || null;
					const waitGapsByPid = rawLaneWaitGaps && rawLaneWaitGaps.size > 0 ? new Map(rawLaneWaitGaps) : null;
					const nodesBeforeRail = flatNodes.length;
					for (const cr of s.ctxRoots) assignContextUnitTB(cr, ctxStartY, pillX + (cr.relRailX || 0), flat.id, flat.id, 0, depth + 1, waitGapsByPid);
					if (isMountedOnParent && s.ctxRoots.length > 0) {
						let maxAtomY = topY;
						for (let k = nodesBeforeRail; k < flatNodes.length; k++) {
							const kn = flatNodes[k];
							if (kn && kn.sessionId === flat.id && !kn.isFrozen) {
								const botEdge = kn.y + kn.h / 2;
								if (botEdge > maxAtomY) maxAtomY = botEdge;
							}
						}
						const realH = Math.max(2, Math.round(maxAtomY - topY));
						flat.h = realH;
						flat.y = topY + realH / 2;
					} else if (isMountedOnParent && globalPlanTB?.dagResult?.laneOriginById?.has(s.id)) {
						const lOrig = globalPlanTB.dagResult.laneOriginById.get(s.id);
						const lEnd = globalPlanTB.dagResult.laneEndById.get(s.id);
						if (lOrig != null && lEnd != null && lEnd - lOrig > flat.h) {
							flat.h = Math.round(lEnd - lOrig);
							flat.y = topY + flat.h / 2;
						}
					}
					let realizedBandW = s.ownBandW;
					if (s.mountChildrenOnTimeline && s.mountedCandidateChildren.length > 0) {
						const parentTree = expandedTrees[s.id];
						const parentPlacements = Array.isArray(parentTree?.placements) ? parentTree.placements : [];
						const pidToIdx = /* @__PURE__ */ new Map();
						for (let i = 0; i < parentPlacements.length; i++) {
							const pid = resolvePlacementId(parentPlacements[i]);
							if (pid) pidToIdx.set(pid, i);
						}
						const parentAtoms = [];
						const atomByPid = /* @__PURE__ */ new Map();
						const firstAtomByOwnerPid = /* @__PURE__ */ new Map();
						const lastAtomByOwnerPid = /* @__PURE__ */ new Map();
						let railAnchorBefore = null;
						let railAnchorAfter = null;
						for (let i = nodesBeforeRail; i < flatNodes.length; i++) {
							const fn = flatNodes[i];
							if (!fn || fn.sessionId !== s.id) continue;
							if (fn.kind === "rail-anchor") {
								if (fn.anchorPosition === "before") railAnchorBefore = fn;
								else if (fn.anchorPosition === "after") railAnchorAfter = fn;
							} else if (fn.kind === "context" || fn.kind === "container-child" || fn.kind === "context-run") {
								parentAtoms.push(fn);
								const pid = fn.placementId || fn.ownerPlacementId || (fn.placement ? resolvePlacementId(fn.placement) : "");
								if (pid && !atomByPid.has(String(pid))) atomByPid.set(String(pid), fn);
								if (fn.kind === "container-child" && fn.ownerPlacementId) {
									const opid = String(fn.ownerPlacementId);
									if (!firstAtomByOwnerPid.has(opid)) firstAtomByOwnerPid.set(opid, fn);
									lastAtomByOwnerPid.set(opid, fn);
								}
							}
						}
						if (parentAtoms.length > 0) {
							let firstVisIdx = Infinity;
							let lastVisIdx = -1;
							let railMinY = Infinity;
							let railMaxY = -Infinity;
							let railBaseRightX = pillX + 4;
							for (const a of parentAtoms) {
								const ay1 = a.y - a.h / 2;
								const ay2 = a.y + a.h / 2;
								if (ay1 < railMinY) railMinY = ay1;
								if (ay2 > railMaxY) railMaxY = ay2;
								if (!a.isFrozen) {
									const ar = a.x + a.w / 2;
									if (ar > railBaseRightX) railBaseRightX = ar;
								}
								const pid = a.placementId || a.ownerPlacementId || (a.placement ? resolvePlacementId(a.placement) : "");
								const idx = pid ? pidToIdx.get(String(pid)) : void 0;
								if (idx != null) {
									if (idx < firstVisIdx) firstVisIdx = idx;
									if (idx > lastVisIdx) lastVisIdx = idx;
								}
							}
							if (!Number.isFinite(firstVisIdx)) firstVisIdx = 0;
							if (lastVisIdx < 0) lastVisIdx = parentPlacements.length - 1;
							const mountedItems = [];
							const hiddenBeforeSubs = [];
							const hiddenAfterSubs = [];
							const hasAnyIntent = Boolean(s.intentTags && s.intentTags.length > 0 || s.mountedCandidateChildren.some((mc) => mc.intentTags && mc.intentTags.length > 0));
							const explicitExpandedMap = options.explicitExpandedSessionIds || null;
							for (const ch of s.mountedCandidateChildren) {
								const childTree = expandedTrees[ch.id] || null;
								const spawnRes = resolveSpawnEventForChildSession(ch, parentTree, childTree);
								const spawnPid = spawnRes?.placementId ? String(spawnRes.placementId) : null;
								const spawnIdx = spawnPid && pidToIdx.has(spawnPid) ? pidToIdx.get(spawnPid) : null;
								const returnRes = resolveReturnEventForChildSession(ch, parentTree, spawnRes, childTree);
								const returnIdx = returnRes?.placementIndex != null ? returnRes.placementIndex : null;
								const isExplicitOpen = Boolean(explicitExpandedMap && explicitExpandedMap[ch.id]);
								const forceKeep = Boolean(isSessRunning(ch) || ch.id === activeSessionId || isExplicitOpen);
								let spawnClippedBefore = false;
								if (!forceKeep && spawnIdx != null && firstVisIdx > 0 && spawnIdx < firstVisIdx) {
									if (returnIdx != null && returnIdx >= firstVisIdx) spawnClippedBefore = true;
									else {
										hiddenBeforeSubs.push(ch);
										continue;
									}
								} else if (!forceKeep && spawnIdx != null && lastVisIdx >= 0 && spawnIdx > lastVisIdx) {
									hiddenAfterSubs.push(ch);
									continue;
								} else if (!forceKeep && spawnIdx == null && firstVisIdx > 0 && mountedItems.length >= 4) {
									hiddenBeforeSubs.push(ch);
									continue;
								}
								const baseRailStartY = railAnchorBefore ? Math.round(railAnchorBefore.y + railAnchorBefore.h / 2 + itemGap) : ctxStartY;
								const spawnAtom = spawnPid ? atomByPid.get(spawnPid) || lastAtomByOwnerPid.get(spawnPid) || null : null;
								const retPidStr = returnRes?.placementId ? String(returnRes.placementId) : null;
								const returnAtom = retPidStr ? atomByPid.get(retPidStr) || firstAtomByOwnerPid.get(retPidStr) || null : null;
								const anchorY = spawnAtom ? Math.round(spawnAtom.y + spawnAtom.h / 2) : spawnClippedBefore ? baseRailStartY : Math.max(ctxStartY, railMinY);
								const returnAnchorY = returnAtom ? Math.round(returnAtom.y - returnAtom.h / 2) : null;
								const solvedOriginRel = globalPlanTB?.dagResult?.laneOriginById?.get(ch.id);
								const solvedEndRel = globalPlanTB?.dagResult?.laneEndById?.get(ch.id);
								const childSpanH = Math.max(8, solvedOriginRel != null && solvedEndRel != null ? Math.round(solvedEndRel - solvedOriginRel) : ch.ctxRoots.length > 0 ? Math.round(ch.ownRailSpanH || ch.h) : Math.round(ch.h));
								const childY = solvedOriginRel != null ? Math.max(ctxStartY, Math.round(globalRootOriginY + solvedOriginRel)) : Math.max(ctxStartY, Math.round(anchorY));
								const returnAcceptedTB = Boolean(globalPlanTB?.dagResult?.acceptedReturnLaneIds?.has(ch.id));
								const hasVisibleReturn = Boolean(returnAcceptedTB && returnAtom && returnAtom.id !== spawnAtom?.id && !isSessRunning(ch) && returnAnchorY != null && returnAnchorY >= childY);
								const reserveEndY = Math.max(childY + childSpanH, hasVisibleReturn ? returnAnchorY : childY + childSpanH);
								mountedItems.push({
									ch,
									spawnRes,
									returnRes,
									spawnAtom,
									returnAtom,
									spawnClippedBefore,
									anchorY,
									returnAnchorY,
									childY,
									childSpanH,
									hasVisibleReturn,
									reserveEndY,
									createdAtMs: Number(ch.createdAtMs || ch.createdAt || 0) || 0
								});
							}
							if (hiddenBeforeSubs.length > 0 && railAnchorBefore) {
								railAnchorBefore.hiddenSubCount = hiddenBeforeSubs.length;
								railAnchorBefore.hiddenSubIds = hiddenBeforeSubs.map((c) => c.id);
							}
							if (hiddenAfterSubs.length > 0 && railAnchorAfter) {
								railAnchorAfter.hiddenSubCount = hiddenAfterSubs.length;
								railAnchorAfter.hiddenSubIds = hiddenAfterSubs.map((c) => c.id);
							}
							flat.foldedSubBeforeCount = hiddenBeforeSubs.length;
							flat.foldedSubAfterCount = hiddenAfterSubs.length;
							flat.mountedSubCount = mountedItems.length;
							mountedItems.sort((a, b) => {
								if (Math.abs(a.childY - b.childY) > 2) return a.childY - b.childY;
								return a.createdAtMs - b.createdAtMs;
							});
							const lanes = [];
							for (const item of mountedItems) {
								let chosen = -1;
								for (let l = 0; l < lanes.length; l++) if (item.childY >= lanes[l].endY + 10) {
									chosen = l;
									break;
								}
								if (chosen === -1) {
									lanes.push({
										endY: -Infinity,
										items: []
									});
									chosen = lanes.length - 1;
								}
								lanes[chosen].items.push(item);
								lanes[chosen].endY = Math.max(lanes[chosen].endY, item.reserveEndY);
							}
							const chapterReserve = hasAnyIntent ? 34 : 12;
							const baseLaneX = Math.max(bandLeftX + s.ownLeft + chapterReserve, railBaseRightX + chapterReserve);
							const mountedBoxBySessionId = /* @__PURE__ */ new Map();
							const laneGapH = 8;
							const placedRects = [];
							let maxRealizedRightX = baseLaneX;
							for (let l = 0; l < lanes.length; l++) for (const item of lanes[l].items) {
								let itemLeftX = baseLaneX;
								for (const pr of placedRects) if (item.childY < pr.end + 10 && item.reserveEndY > pr.start - 10) {
									if (pr.right + laneGapH > itemLeftX) itemLeftX = pr.right + laneGapH;
								}
								const nodesBeforeChild = flatNodes.length;
								const chBandW = assignSessionTB(item.ch, itemLeftX, item.childY, flat.id, depth + 1, {
									mountedOnParent: true,
									globalPlan: globalPlanTB,
									rootOrigin: globalRootOriginY
								});
								const childBox = byId.get(item.ch.id);
								let realizedEndY = item.reserveEndY;
								if (childBox) {
									let tailY = childBox.y + childBox.h / 2;
									for (let k = nodesBeforeChild; k < flatNodes.length; k++) {
										const kn = flatNodes[k];
										if (kn && kn.sessionId === item.ch.id && !kn.isFrozen && kn.y + kn.h / 2 > tailY) tailY = kn.y + kn.h / 2;
									}
									if (tailY > realizedEndY) realizedEndY = tailY;
									mountedBoxBySessionId.set(item.ch.id, {
										box: childBox,
										tailY,
										item
									});
									const fromX = item.spawnAtom ? item.spawnAtom.x + item.spawnAtom.w / 2 : railBaseRightX;
									const fromY = item.spawnAtom ? Math.round(item.spawnAtom.y + item.spawnAtom.h / 2) : railMinY;
									const childStartY = childBox.y - childBox.h / 2;
									const childBaseLeftX = childBox.x - UNIFORM_BAR_HEIGHT / 2;
									const childBaseRightX = childBox.x + UNIFORM_BAR_HEIGHT / 2;
									const returnAnchorY = item.returnAtom ? Math.round(item.returnAtom.y - item.returnAtom.h / 2) : null;
									const hasVisibleReturn = Boolean(item.hasVisibleReturn && item.returnAtom && returnAnchorY != null && returnAnchorY >= childStartY);
									const intentFlows = classifyMountedIntentFlows(s, item.ch);
									const intentIdSet = /* @__PURE__ */ new Set();
									for (const f of intentFlows) {
										if (f.intentId) intentIdSet.add(f.intentId);
										if (f.parentIntentId) intentIdSet.add(f.parentIntentId);
									}
									mountedSubagentLinks.push({
										id: `mount::${flat.id}::${item.ch.id}`,
										direction: "tb",
										parentSessionId: flat.id,
										childSessionId: item.ch.id,
										childTitle: item.ch.title || item.ch.id,
										kind: item.spawnRes?.isFork ? "fork" : "spawn",
										isRunning: isSessRunning(item.ch),
										spawnClippedBefore: Boolean(item.spawnClippedBefore),
										lane: l,
										fromX,
										fromY,
										toX: childBaseLeftX,
										toY: childStartY,
										childStartY,
										childEndY: tailY,
										childMidX: childBox.x,
										childBaseRightX,
										hasReturn: hasVisibleReturn,
										returnX: hasVisibleReturn ? item.returnAtom.x + item.returnAtom.w / 2 : null,
										returnY: hasVisibleReturn ? returnAnchorY : null,
										childTailX: childBox.x,
										childTailY: tailY,
										intentIds: [...intentIdSet],
										intentFlows
									});
								}
								const itemRightX = itemLeftX + chBandW;
								placedRects.push({
									start: item.childY,
									end: realizedEndY,
									right: itemRightX
								});
								if (itemRightX + laneGapH > maxRealizedRightX) maxRealizedRightX = itemRightX + laneGapH;
							}
							const laneCursorX = maxRealizedRightX;
							if (isGlobalPlanOwner && globalPlanTB) emitGlobalSolvedCommLinks({
								direction: "tb",
								globalPlan: globalPlanTB,
								rootOrigin: globalRootOriginY,
								mountedCommLinks
							});
							if (lanes.length > 0) realizedBandW = Math.max(realizedBandW, laneCursorX - bandLeftX);
						}
					}
					if (s.childrenBlockW > 0) {
						let cursorX = s.isRoot ? bandLeftX : bandLeftX + realizedBandW + childGap;
						const childTopY = s.isRoot ? topY + s.h + (cfg.rootToSessionsGapH ?? 18) : topY + 26;
						const blockStartX = cursorX;
						if (s.hasTopAnchor) {
							const aid = `win_top::${s.id}`;
							registerFlatNode({
								id: aid,
								kind: "window-anchor",
								anchorPosition: "before",
								groupKey: s.id,
								hiddenCount: s.windowSlice.hiddenBefore,
								totalCount: s.windowSlice.total,
								windowSize: virtualWindowSize,
								isExpandedAll: s.windowSlice.isExpandedAll,
								x: cursorX + anchorDims.w / 2,
								y: childTopY + anchorDims.h / 2,
								w: anchorDims.w,
								h: anchorDims.h,
								depth: depth + 1
							}, flat.id);
							pushEdge({
								id: `${flat.id}__${aid}`,
								source: flat.id,
								target: aid,
								edgeType: "window-spine",
								edgeSemantic: "window-spine",
								isMaterializedRail: false
							});
							cursorX += anchorDims.w + childGap;
						}
						for (let i = 0; i < s.childSessions.length; i++) {
							const ch = s.childSessions[i];
							if (i > 0) cursorX += s.isRoot ? sibGap : childGap;
							const chRealizedW = assignSessionTB(ch, cursorX, childTopY, flat.id, depth + 1);
							cursorX += chRealizedW;
						}
						if (s.hasBottomAnchor) {
							cursorX += childGap;
							const aid = `win_bot::${s.id}`;
							registerFlatNode({
								id: aid,
								kind: "window-anchor",
								anchorPosition: "after",
								groupKey: s.id,
								hiddenCount: s.windowSlice.hiddenAfter,
								totalCount: s.windowSlice.total,
								windowSize: virtualWindowSize,
								isExpandedAll: false,
								x: cursorX + anchorDims.w / 2,
								y: childTopY + anchorDims.h / 2,
								w: anchorDims.w,
								h: anchorDims.h,
								depth: depth + 1
							}, flat.id);
							pushEdge({
								id: `${flat.id}__${aid}`,
								source: flat.id,
								target: aid,
								edgeType: "window-spine",
								edgeSemantic: "window-spine",
								isMaterializedRail: false
							});
							cursorX += anchorDims.w;
						}
						if (s.windowSlice && s.windowSlice.isWindowed) virtualWindows.push({
							groupKey: s.id,
							direction: "tb",
							totalCount: s.windowSlice.total,
							windowSize: virtualWindowSize,
							offset: s.windowSlice.start,
							hiddenBefore: s.windowSlice.hiddenBefore,
							hiddenAfter: s.windowSlice.hiddenAfter,
							isExpandedAll: s.windowSlice.isExpandedAll,
							minX: blockStartX - 6,
							maxX: cursorX + 6,
							minY: childTopY - 8,
							maxY: childTopY + 36
						});
						realizedBandW = Math.max(realizedBandW, cursorX - bandLeftX);
					}
					return realizedBandW;
				}
				assignSessionTB(panoramaRoot, cfg.rootX, cfg.rootY, null, 0);
			}
			for (const rw of pendingRailWindows) {
				let rMinX = Infinity;
				let rMaxX = -Infinity;
				let rMinY = Infinity;
				let rMaxY = -Infinity;
				for (const mid of rw.memberIds || []) {
					const fn = byId.get(mid);
					if (!fn || fn.kind === "rail-anchor" || fn.kind === "window-anchor") continue;
					const left = fn.x - fn.w / 2;
					const top = fn.y - fn.h / 2;
					if (rw.direction === "tb") {
						const valW = Math.max(0, Math.min(fn.w, Number(fn.valSpan) || 0));
						const baseW = fn.baseSpan != null ? Math.max(1, Math.min(fn.w - valW, Number(fn.baseSpan) || 0)) : Math.max(1, fn.w - valW);
						const baseLeft = left;
						const baseRight = left + baseW;
						if (baseLeft < rMinX) rMinX = baseLeft;
						if (baseRight > rMaxX) rMaxX = baseRight;
						if (top < rMinY) rMinY = top;
						if (top + fn.h > rMaxY) rMaxY = top + fn.h;
					} else {
						const baseTop = top + Math.max(0, Math.min(fn.h, Number(fn.valSpan) || 0));
						const baseBot = top + fn.h;
						if (left < rMinX) rMinX = left;
						if (left + fn.w > rMaxX) rMaxX = left + fn.w;
						if (baseTop < rMinY) rMinY = baseTop;
						if (baseBot > rMaxY) rMaxY = baseBot;
					}
				}
				if (Number.isFinite(rMinX) && Number.isFinite(rMinY)) virtualWindows.push({
					kind: "rail",
					groupKey: rw.groupKey,
					direction: rw.direction,
					totalCount: rw.totalCount,
					windowSize: rw.windowSize,
					maxOffset: rw.maxOffset,
					pixelBudget: rw.pixelBudget,
					visiblePx: rw.visiblePx,
					offset: rw.offset,
					hiddenBefore: rw.hiddenBefore,
					hiddenAfter: rw.hiddenAfter,
					isExpandedAll: rw.isExpandedAll,
					minX: rw.direction === "tb" ? rMinX - 8 : rMinX - 10,
					maxX: rw.direction === "tb" ? rMaxX + 2 : rMaxX + 10,
					minY: rw.direction === "tb" ? rMinY - 10 : rMinY - 2,
					maxY: rw.direction === "tb" ? rMaxY + 10 : rMaxY + 8
				});
			}
			const isTBDir = direction === "tb";
			const geomByAtomId = /* @__PURE__ */ new Map();
			const geomByOccurrenceKey = /* @__PURE__ */ new Map();
			const geomByPlacementId = /* @__PURE__ */ new Map();
			const geomByGroupId = /* @__PURE__ */ new Map();
			const geomLanes = /* @__PURE__ */ new Map();
			for (const n of flatNodes) {
				if (n.kind !== "context" && n.kind !== "context-run" && n.kind !== "container-child") continue;
				const railCoord = isTBDir ? n.railX ?? n.x : n.railY ?? n.y;
				const laneKey = `${n.sessionId || ""}::${n.isFrozen ? "frozen" : "main"}::${Math.round(railCoord / 6) * 6}`;
				const flowStart = isTBDir ? n.y - n.h / 2 : n.x - n.w / 2;
				const flowEnd = isTBDir ? n.y + n.h / 2 : n.x + n.w / 2;
				const crossStart = isTBDir ? n.x - n.w / 2 : n.y - n.h / 2;
				const crossEnd = isTBDir ? n.x + n.w / 2 : n.y + n.h / 2;
				const rec = {
					atomId: n.id,
					sessionId: n.sessionId || "",
					laneKey,
					isFrozen: Boolean(n.isFrozen),
					railCoord,
					flowStart,
					flowEnd,
					flowSpan: Math.max(.5, flowEnd - flowStart),
					crossStart,
					crossEnd,
					activeGroupIds: Array.isArray(n.activeGroupIds) ? n.activeGroupIds : [],
					occurrenceKey: n.occurrenceKey || "",
					placementId: n.placementId || n.ownerPlacementId || "",
					node: n
				};
				geomByAtomId.set(n.id, rec);
				if (rec.occurrenceKey) {
					if (!geomByOccurrenceKey.has(rec.occurrenceKey)) geomByOccurrenceKey.set(rec.occurrenceKey, []);
					geomByOccurrenceKey.get(rec.occurrenceKey).push(n.id);
				}
				if (rec.placementId) {
					if (!geomByPlacementId.has(rec.placementId)) geomByPlacementId.set(rec.placementId, []);
					geomByPlacementId.get(rec.placementId).push(n.id);
				}
				if (!geomLanes.has(laneKey)) geomLanes.set(laneKey, {
					laneKey,
					direction,
					isFrozen: rec.isFrozen,
					railCoord,
					atoms: []
				});
				geomLanes.get(laneKey).atoms.push(rec);
			}
			for (const lane of geomLanes.values()) lane.atoms.sort((a, b) => a.flowStart - b.flowStart);
			for (const meta of expandedGroupMetaMap.values()) {
				const members = flatNodes.filter((n) => !n.isFrozen && Array.isArray(n.activeGroupIds) && n.activeGroupIds.includes(meta.id));
				if (!members.length) continue;
				const byLane = /* @__PURE__ */ new Map();
				for (const m of members) {
					const laneCoord = isTBDir ? Math.round((m.railX ?? m.x) * 2) : Math.round((m.railY ?? m.y) * 2);
					const laneKey = `${m.sessionId || ""}::${laneCoord}`;
					if (!byLane.has(laneKey)) byLane.set(laneKey, []);
					byLane.get(laneKey).push(m);
				}
				let laneIdx = 0;
				for (const list of byLane.values()) {
					list.sort((a, b) => isTBDir ? a.y - b.y : a.x - b.x);
					const visibleIds = new Set(list.map((m) => m.id));
					const clippedStart = Boolean(meta.firstMemberAtomId && !visibleIds.has(meta.firstMemberAtomId));
					const clippedEnd = Boolean(meta.lastMemberAtomId && !visibleIds.has(meta.lastMemberAtomId));
					let bMinX = Infinity;
					let bMaxX = -Infinity;
					let bMinY = Infinity;
					let bMaxY = -Infinity;
					for (const m of list) {
						if (m.x - m.w / 2 < bMinX) bMinX = m.x - m.w / 2;
						if (m.x + m.w / 2 > bMaxX) bMaxX = m.x + m.w / 2;
						if (m.y - m.h / 2 < bMinY) bMinY = m.y - m.h / 2;
						if (m.y + m.h / 2 > bMaxY) bMaxY = m.y + m.h / 2;
					}
					if (!Number.isFinite(bMinX) || !Number.isFinite(bMinY)) continue;
					const railWindowGroupKey = list.find((m) => m.railWindowGroupKey)?.railWindowGroupKey || null;
					const depth = Math.max(0, Math.floor(Number(meta.nestDepth) || 0));
					const spine = isTBDir ? (() => {
						const spineX = list[0].railX ?? list[0].x;
						return {
							id: laneIdx === 0 ? `spine::${meta.id}` : `spine::${meta.id}::${laneIdx}`,
							nodeId: meta.id,
							sessionId: meta.sessionId,
							containerKind: meta.containerKind || "group",
							title: meta.title,
							memberCount: meta.memberCount,
							visibleMemberCount: list.length,
							visibleMemberIds: list.map((m) => m.id),
							nestDepth: depth,
							stackSide: "baseline",
							isMaterialized: meta.isMaterialized,
							isOnBranchPath: meta.isOnBranchPath,
							direction: "tb",
							x1: spineX,
							x2: spineX,
							y1: bMinY,
							y2: bMaxY,
							railX: spineX,
							midX: spineX,
							midY: (bMinY + bMaxY) / 2,
							spanPx: Math.max(1, bMaxY - bMinY),
							clippedStart,
							clippedEnd,
							railWindowGroupKey
						};
					})() : (() => {
						const spineY = list[0].railY ?? list[0].y;
						return {
							id: laneIdx === 0 ? `spine::${meta.id}` : `spine::${meta.id}::${laneIdx}`,
							nodeId: meta.id,
							sessionId: meta.sessionId,
							containerKind: meta.containerKind || "group",
							title: meta.title,
							memberCount: meta.memberCount,
							visibleMemberCount: list.length,
							visibleMemberIds: list.map((m) => m.id),
							nestDepth: depth,
							stackSide: "baseline",
							isMaterialized: meta.isMaterialized,
							isOnBranchPath: meta.isOnBranchPath,
							direction: "lr",
							x1: bMinX,
							x2: bMaxX,
							y1: spineY,
							y2: spineY,
							railY: spineY,
							midX: (bMinX + bMaxX) / 2,
							midY: spineY,
							spanPx: Math.max(1, bMaxX - bMinX),
							clippedStart,
							clippedEnd,
							railWindowGroupKey
						};
					})();
					groupSpines.push(spine);
					if (!geomByGroupId.has(meta.id)) geomByGroupId.set(meta.id, {
						groupId: meta.id,
						nestDepth: depth,
						visibleAtomIds: list.map((m) => m.id),
						firstFlowStart: isTBDir ? bMinY : bMinX,
						lastFlowEnd: isTBDir ? bMaxY : bMaxX,
						spanPx: spine.spanPx,
						clippedStart,
						clippedEnd,
						spine,
						semanticNode: meta.semanticNode
					});
					laneIdx++;
				}
			}
			groupSpines.sort((a, b) => a.nestDepth - b.nestDepth || b.spanPx - a.spanPx);
			return {
				direction,
				nodes: flatNodes,
				edges: flatEdges,
				byId,
				semanticById,
				parentMap,
				childrenMap,
				groupSpines,
				groupBrackets,
				compressionBays,
				virtualWindows,
				expandedRailBadges,
				projectionPlans,
				mountedSubagentLinks,
				mountedCommLinks,
				geometryIndex: {
					byAtomId: geomByAtomId,
					byOccurrenceKey: geomByOccurrenceKey,
					byPlacementId: geomByPlacementId,
					byGroupId: geomByGroupId,
					lanes: geomLanes,
					projectSubRange(atomId, startFrac = 0, endFrac = 1) {
						const rec = geomByAtomId.get(atomId);
						if (!rec) return null;
						const sf = Math.max(0, Math.min(1, Number(startFrac) || 0));
						const ef = Math.max(sf, Math.min(1, Number.isFinite(Number(endFrac)) ? Number(endFrac) : 1));
						return {
							atomId,
							laneKey: rec.laneKey,
							start: rec.flowStart + sf * rec.flowSpan,
							end: rec.flowStart + ef * rec.flowSpan,
							startFrac: sf,
							endFrac: ef
						};
					}
				},
				materializationsBySession,
				bounds: {
					minX: Number.isFinite(minX) ? minX - 28 : 0,
					minY: Number.isFinite(minY) ? minY - 28 : 0,
					maxX: Number.isFinite(maxX) ? maxX + 36 : 640,
					maxY: Number.isFinite(maxY) ? maxY + 36 : 440,
					width: Math.max(260, (Number.isFinite(maxX) ? maxX : 640) - (Number.isFinite(minX) ? minX : 0) + 64),
					height: Math.max(220, (Number.isFinite(maxY) ? maxY : 440) - (Number.isFinite(minY) ? minY : 0) + 64)
				}
			};
		}
		function isTickLikeNode(n) {
			return Boolean(n && (n.kind === "context" || n.kind === "container-child" || n.kind === "context-run"));
		}
		function buildHorizontalBezierPath(a, b, edge = null) {
			const sem = edge?.edgeSemantic || "";
			if (sem === "workspace-spine" || sem === "session-lineage-fork" || sem === "session-lineage-spawn" || sem === "window-spine") {
				const spineX = a.x - a.w / 2 + 11;
				const sy = a.y + a.h / 2;
				const tx = b.x - b.w / 2;
				const ty = b.y;
				const r = Math.min(6, Math.max(0, Math.abs(ty - sy) * .4), Math.max(0, Math.abs(tx - spineX) * .5));
				if (r < 1) return `M ${spineX.toFixed(1)} ${sy.toFixed(1)} L ${spineX.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
				const dirY = ty >= sy ? 1 : -1;
				return `M ${spineX.toFixed(1)} ${sy.toFixed(1)} L ${spineX.toFixed(1)} ${(ty - dirY * r).toFixed(1)} Q ${spineX.toFixed(1)} ${ty.toFixed(1)} ${(spineX + r).toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "materialized-bypass") {
				const sx = a.x + a.w / 2;
				const sy = isTickLikeNode(a) && !a.isOmitted ? a.railY ?? a.y : a.y;
				const tx = b.x - b.w / 2;
				const ty = isTickLikeNode(b) && !b.isOmitted ? b.railY ?? b.y : b.y;
				const archY = Math.min(sy, ty) - 10;
				const span = Math.max(12, tx - sx);
				const c1x = sx + span * .25;
				const c2x = tx - span * .25;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${c1x.toFixed(1)} ${archY.toFixed(1)}, ${c2x.toFixed(1)} ${archY.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "provenance-bow-entry") {
				const sx = edge.bowAnchorX != null ? edge.bowAnchorX : a.x - a.w / 2 + 2;
				const sy = edge.bowAnchorY != null ? edge.bowAnchorY : (a.railY ?? a.y) + (a.baseSpan ?? UNIFORM_BAR_HEIGHT);
				const tx = b.x - b.w / 2;
				const ty = b.railY ?? b.y;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "provenance-bow-exit" && edge.bowExitPoint) {
				const sx = a.x + a.w / 2;
				const sy = a.railY ?? a.y;
				const tx = edge.bowExitPoint.x;
				const ty = edge.bowExitPoint.y;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			const baseMidY = (n) => isTickLikeNode(n) && !n.isOmitted ? (n.railY ?? n.y) + (n.baseSpan ?? n.h ?? 18) / 2 : n.y;
			if (sem === "wait-bridge") {
				const sx = a.x + a.w / 2;
				const tx = b.x - b.w / 2;
				const sy = baseMidY(a);
				const ty = baseMidY(b);
				if (Math.abs(sy - ty) < .5) return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${sy.toFixed(1)}`;
				const dx = Math.max(12, tx - sx) * .55;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + dx).toFixed(1)} ${sy.toFixed(1)}, ${(tx - dx).toFixed(1)} ${ty.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (edge?.isBranchFork && isTickLikeNode(a) && isTickLikeNode(b)) {
				const forkSx = a.x + a.w / 2;
				const forkTx = b.x - b.w / 2;
				const forkSy = baseMidY(a);
				const forkTy = baseMidY(b);
				if (Math.abs(forkSy - forkTy) < .5) return `M ${forkSx.toFixed(1)} ${forkSy.toFixed(1)} L ${forkTx.toFixed(1)} ${forkTy.toFixed(1)}`;
				const dx = Math.max(12, forkTx - forkSx) * .55;
				return `M ${forkSx.toFixed(1)} ${forkSy.toFixed(1)} C ${(forkSx + dx).toFixed(1)} ${forkSy.toFixed(1)}, ${(forkTx - dx).toFixed(1)} ${forkTy.toFixed(1)}, ${forkTx.toFixed(1)} ${forkTy.toFixed(1)}`;
			}
			const sx = isTickLikeNode(a) ? a.x - a.w / 2 : a.x + a.w / 2;
			const sy = isTickLikeNode(a) && !a.isOmitted ? a.railY ?? a.y : a.y;
			const tx = isTickLikeNode(b) ? b.x + b.w / 2 : b.x - b.w / 2;
			const ty = isTickLikeNode(b) && !b.isOmitted ? b.railY ?? b.y : b.y;
			if (Math.abs(sy - ty) < .5) return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			const forkSx = a.x + a.w / 2;
			const forkTx = b.x - b.w / 2;
			const dx = Math.max(12, forkTx - forkSx) * .55;
			return `M ${forkSx.toFixed(1)} ${baseMidY(a).toFixed(1)} C ${(forkSx + dx).toFixed(1)} ${baseMidY(a).toFixed(1)}, ${(forkTx - dx).toFixed(1)} ${baseMidY(b).toFixed(1)}, ${forkTx.toFixed(1)} ${baseMidY(b).toFixed(1)}`;
		}
		function buildVerticalBezierPath(a, b, edge = null) {
			const sem = edge?.edgeSemantic || "";
			if (sem === "workspace-spine" || sem === "session-lineage-fork" || sem === "session-lineage-spawn" || sem === "window-spine") {
				const sx = a.isRoot ? a.x : a.x + a.w / 2;
				const sy = a.isRoot ? a.y + a.h / 2 : a.y;
				const tx = b.x;
				const ty = b.y - b.h / 2;
				const midY = a.isRoot ? sy + (ty - sy) * .5 : sy;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${midY.toFixed(1)} L ${tx.toFixed(1)} ${midY.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "materialized-bypass") {
				const sx = isTickLikeNode(a) && !a.isOmitted ? a.railX ?? a.x : a.x;
				const sy = a.y + a.h / 2;
				const tx = isTickLikeNode(b) && !b.isOmitted ? b.railX ?? b.x : b.x;
				const ty = b.y - b.h / 2;
				const archX = Math.max(sx, tx) + 10;
				const span = Math.max(12, ty - sy);
				const c1y = sy + span * .25;
				const c2y = ty - span * .25;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${archX.toFixed(1)} ${c1y.toFixed(1)}, ${archX.toFixed(1)} ${c2y.toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "provenance-bow-entry") {
				const sx = edge.bowAnchorX != null ? edge.bowAnchorX : a.railX ?? a.x;
				const sy = edge.bowAnchorY != null ? edge.bowAnchorY : a.y - a.h / 2 + 2;
				const tx = b.railX ?? b.x;
				const ty = b.y - b.h / 2;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (sem === "provenance-bow-exit" && edge.bowExitPoint) {
				const sx = a.railX ?? a.x;
				const sy = a.y + a.h / 2;
				const tx = edge.bowExitPoint.x;
				const ty = edge.bowExitPoint.y;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${ty.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			const baseMidX = (n) => isTickLikeNode(n) && !n.isOmitted ? (n.railX ?? n.x) - (n.baseSpan ?? n.w ?? 18) / 2 : n.x;
			if (sem === "wait-bridge") {
				const sx = baseMidX(a);
				const tx = baseMidX(b);
				const sy = a.y + a.h / 2;
				const ty = b.y - b.h / 2;
				if (Math.abs(sx - tx) < .5) return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${sx.toFixed(1)} ${ty.toFixed(1)}`;
				const dy = Math.max(12, ty - sy) * .55;
				return `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${(sy + dy).toFixed(1)}, ${tx.toFixed(1)} ${(ty - dy).toFixed(1)}, ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			}
			if (edge?.isBranchFork && isTickLikeNode(a) && isTickLikeNode(b)) {
				const forkSy = a.y + a.h / 2;
				const forkTy = b.y - b.h / 2;
				const forkSx = baseMidX(a);
				const forkTx = baseMidX(b);
				if (Math.abs(forkSx - forkTx) < .5) return `M ${forkSx.toFixed(1)} ${forkSy.toFixed(1)} L ${forkTx.toFixed(1)} ${forkTy.toFixed(1)}`;
				const dy = Math.max(12, forkTy - forkSy) * .55;
				return `M ${forkSx.toFixed(1)} ${forkSy.toFixed(1)} C ${forkSx.toFixed(1)} ${(forkSy + dy).toFixed(1)}, ${forkTx.toFixed(1)} ${(forkTy - dy).toFixed(1)}, ${forkTx.toFixed(1)} ${forkTy.toFixed(1)}`;
			}
			const sx = isTickLikeNode(a) && !a.isOmitted ? a.railX ?? a.x : a.x;
			const sy = isTickLikeNode(a) ? a.y - a.h / 2 : a.y + a.h / 2;
			const tx = isTickLikeNode(b) && !b.isOmitted ? b.railX ?? b.x : b.x;
			const ty = isTickLikeNode(b) ? b.y + b.h / 2 : b.y - b.h / 2;
			if (Math.abs(sx - tx) < .5) return `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`;
			const forkSy = a.y + a.h / 2;
			const forkTy = b.y - b.h / 2;
			const dy = Math.max(12, forkTy - forkSy) * .55;
			return `M ${baseMidX(a).toFixed(1)} ${forkSy.toFixed(1)} C ${baseMidX(a).toFixed(1)} ${(forkSy + dy).toFixed(1)}, ${baseMidX(b).toFixed(1)} ${(forkTy - dy).toFixed(1)}, ${baseMidX(b).toFixed(1)} ${forkTy.toFixed(1)}`;
		}
		function buildBezierPath(a, b, direction = DEFAULT_LAYOUT_DIRECTION, edge = null) {
			return direction === "tb" ? buildVerticalBezierPath(a, b, edge) : buildHorizontalBezierPath(a, b, edge);
		}
		function computeSceneViewport(cam, canvasSize, overscanPx = 80) {
			const { width, height } = canvasSize || {};
			const { x, y, zoom } = cam || {};
			if (!(width > 0 && height > 0 && zoom > 0) || !Number.isFinite(x) || !Number.isFinite(y)) return null;
			const tile = 64 / 2 ** Math.round(Math.log2(zoom));
			const pad = Math.max(0, overscanPx);
			return {
				minX: Math.floor((-x - pad) / zoom / tile) * tile,
				minY: Math.floor((-y - pad) / zoom / tile) * tile,
				maxX: Math.ceil((width - x + pad) / zoom / tile) * tile,
				maxY: Math.ceil((height - y + pad) / zoom / tile) * tile
			};
		}
		function sceneIntersects(view, left, top, right, bottom) {
			return !view || left <= view.maxX && right >= view.minX && top <= view.maxY && bottom >= view.minY;
		}
		function cullScene(layout, view) {
			const atoms = [];
			const cards = [];
			for (const n of layout.nodes) {
				if (!sceneIntersects(view, n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2)) continue;
				if (isTickLikeNode(n)) atoms.push(n);
				else cards.push(n);
			}
			return {
				atoms,
				cards,
				edges: (layout.edges || []).filter((edge) => {
					const a = layout.byId.get(edge.source);
					const b = layout.byId.get(edge.target);
					if (!a || !b) return false;
					const x = edge.bowExitPoint?.x ?? edge.bowAnchorX ?? a.x;
					const y = edge.bowExitPoint?.y ?? edge.bowAnchorY ?? a.y;
					return sceneIntersects(view, Math.min(a.x - a.w / 2, b.x - b.w / 2, x) - 11, Math.min(a.y - a.h / 2, b.y - b.h / 2, y) - 11, Math.max(a.x + a.w / 2, b.x + b.w / 2, x) + 11, Math.max(a.y + a.h / 2, b.y + b.h / 2, y) + 11);
				}),
				groupSpines: (layout.groupSpines || []).filter((s) => sceneIntersects(view, Math.min(s.x1, s.x2), Math.min(s.y1, s.y2), Math.max(s.x1, s.x2), Math.max(s.y1, s.y2))),
				compressionBays: (layout.compressionBays || []).filter((b) => b.direction === "lr" ? sceneIntersects(view, b.x1, b.yTop, b.x2, b.yBottom) : sceneIntersects(view, b.xLeft, b.y1, b.xRight, b.y2)),
				mountedSubagentLinks: (layout.mountedSubagentLinks || []).filter((lnk) => {
					const xs = [
						lnk.fromX,
						lnk.toX,
						lnk.childTailX,
						lnk.returnX
					].filter((v) => Number.isFinite(v));
					const ys = [
						lnk.fromY,
						lnk.toY,
						lnk.childTailY,
						lnk.returnY
					].filter((v) => Number.isFinite(v));
					if (!xs.length || !ys.length) return false;
					return sceneIntersects(view, Math.min(...xs) - 16, Math.min(...ys) - 16, Math.max(...xs) + 16, Math.max(...ys) + 16);
				}),
				mountedCommLinks: (layout.mountedCommLinks || []).filter((lnk) => sceneIntersects(view, Math.min(lnk.x1, lnk.x2) - 18, Math.min(lnk.y1, lnk.y2) - 18, Math.max(lnk.x1, lnk.x2) + 18, Math.max(lnk.y1, lnk.y2) + 18))
			};
		}
		function zoomCameraAt(cam, mx, my, factor) {
			const zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, cam.zoom * factor));
			if (zoom === cam.zoom) return cam;
			const scale = zoom / cam.zoom;
			return {
				zoom,
				x: mx - (mx - cam.x) * scale,
				y: my - (my - cam.y) * scale
			};
		}
		function checkLayoutNoOverlap(nodes, padding = 0) {
			const overlaps = [];
			for (let i = 0; i < nodes.length; i++) {
				const a = nodes[i];
				const ax1 = a.x - a.w / 2 - padding;
				const ax2 = a.x + a.w / 2 + padding;
				const ay1 = a.y - a.h / 2 - padding;
				const ay2 = a.y + a.h / 2 + padding;
				for (let j = i + 1; j < nodes.length; j++) {
					const b = nodes[j];
					const bx1 = b.x - b.w / 2 - padding;
					const bx2 = b.x + b.w / 2 + padding;
					const by1 = b.y - b.h / 2 - padding;
					const by2 = b.y + b.h / 2 + padding;
					if (ax1 < bx2 && ax2 > bx1 && ay1 < by2 && ay2 > by1) overlaps.push({
						a: a.id,
						b: b.id
					});
				}
			}
			return overlaps;
		}
		function computeLineageSet(focusId, parentMap, childrenMap) {
			if (!focusId) return null;
			const ids = /* @__PURE__ */ new Set([focusId]);
			let cur = parentMap.get(focusId);
			while (cur && !ids.has(cur)) {
				ids.add(cur);
				cur = parentMap.get(cur);
			}
			const stack = [...childrenMap.get(focusId) || []];
			while (stack.length) {
				const next = stack.pop();
				if (!ids.has(next)) {
					ids.add(next);
					for (const ch of childrenMap.get(next) || []) stack.push(ch);
				}
			}
			return ids;
		}
		const MIN_VALID_TIMESTAMP_MS = 9466848e5;
		function fmtTime(ms) {
			const n = Number(ms);
			if (!Number.isFinite(n) || n < MIN_VALID_TIMESTAMP_MS) return "—";
			try {
				const d = new Date(n);
				if (Number.isNaN(d.getTime())) return "—";
				return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
			} catch {
				return "—";
			}
		}
		function fmtTimeSec(ms) {
			const n = Number(ms);
			if (!Number.isFinite(n) || n < MIN_VALID_TIMESTAMP_MS) return null;
			try {
				const d = new Date(n);
				if (Number.isNaN(d.getTime())) return null;
				return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}:${String(d.getSeconds()).padStart(2, "0")}`;
			} catch {
				return null;
			}
		}
		function fmtTokens(n) {
			const v = Number(n) || 0;
			if (v <= 0) return "0";
			if (v >= 1e4) return `${(v / 1e3).toFixed(0)}k`;
			if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
			return String(v);
		}
		function fmtDuration(ms) {
			const v = Number(ms);
			if (!Number.isFinite(v) || v <= 0) return null;
			if (v < 1e3) return `${Math.round(v)}ms`;
			const sec = v / 1e3;
			if (sec < 60) return `${sec >= 10 ? sec.toFixed(1) : sec.toFixed(1)}s`;
			const mins = Math.floor(sec / 60);
			const rem = Math.round(sec % 60);
			return rem > 0 ? `${mins}m${rem}s` : `${mins}m`;
		}
		function fmtRate(rateTokPerSec) {
			if (rateTokPerSec == null) return null;
			const v = Number(rateTokPerSec);
			if (!Number.isFinite(v) || v < 0) return null;
			if (v === 0) return "0 tok/s";
			if (v >= 100) return `${Math.round(v)} tok/s`;
			if (v >= 10) return `${v.toFixed(1)} tok/s`;
			return `${v.toFixed(2)} tok/s`;
		}
		function formatTimingBadge(durationMs, rateTokPerSec) {
			const d = fmtDuration(durationMs);
			if (!d) return null;
			const r = fmtRate(rateTokPerSec);
			return r ? `${d} · ${r}` : d;
		}
		function shortModel(model) {
			if (!model) return "";
			return String(model).replace(/^anthropic\//i, "").replace(/^openai\//i, "").replace(/^google\//i, "").slice(0, 18);
		}
		function shortText(s, max) {
			const str = String(s || "").trim();
			if (str.length <= max) return str;
			return str.slice(0, Math.max(4, max - 1)) + "…";
		}
		function edgeTypeLabel(edgeType) {
			if (edgeType === "root") return "主会话";
			if (edgeType === "lineage") return "分叉";
			if (edgeType === "spawn") return "子代理";
			if (edgeType === "context-compression") return "压缩组";
			if (edgeType === "context-active") return "入模";
			if (edgeType === "context-bypass") return "跳过省略";
			if (edgeType === "context-omitted") return "已省略";
			if (edgeType === "container-frozen") return "冻结原件";
			if (edgeType === "container-active") return "有效成员";
			if (edgeType === "container-member") return "折叠成员";
			return "上下文";
		}
		function contextKindMeta(kind, containerKind, slotRole, frozen) {
			const wrapFrozenLabel = (meta) => frozen ? {
				...meta,
				label: `${meta.label} · 冻结`
			} : meta;
			if (slotRole === "summary") return wrapFrozenLabel({
				label: "压缩摘要",
				accent: "#7c5eb5",
				lightAccent: "#b9a2e0",
				darkAccent: "#8d6fd4",
				darkLightAccent: "rgba(167, 139, 250, 0.56)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 2.8
			});
			if (containerKind === "compression") return wrapFrozenLabel({
				label: "压缩组 Σ",
				accent: "#7c5eb5",
				lightAccent: "#b9a2e0",
				darkAccent: "#8d6fd4",
				darkLightAccent: "rgba(167, 139, 250, 0.56)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4
			});
			if (containerKind === "auto-group") return wrapFrozenLabel({
				label: "折叠过程组",
				accent: "#deb24c",
				lightAccent: "#f1db9c",
				darkAccent: "#d9a318",
				darkLightAccent: "rgba(217, 163, 24, 0.45)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4
			});
			if (containerKind === "group") return wrapFrozenLabel({
				label: "折叠分组",
				accent: "#d4a238",
				lightAccent: "#edd089",
				darkAccent: "#eab308",
				darkLightAccent: "rgba(234, 179, 8, 0.45)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4
			});
			const k = String(kind || "").toLowerCase();
			if (k === "user") return wrapFrozenLabel({
				label: "用户",
				accent: "#3d8b6e",
				lightAccent: "#95cbb6",
				darkAccent: "#4ade80",
				darkLightAccent: "rgba(74, 222, 128, 0.42)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 8
			});
			if (k === "assistant") return wrapFrozenLabel({
				label: "助手",
				accent: "#3b6ea5",
				lightAccent: "#91b7dc",
				darkAccent: "#60a5fa",
				darkLightAccent: "rgba(96, 165, 250, 0.45)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 6
			});
			if (k === "reasoning" || k === "thinking") return wrapFrozenLabel({
				label: "思考",
				accent: "#5a7ea6",
				lightAccent: "#a7c2df",
				darkAccent: "#93c5fd",
				darkLightAccent: "rgba(147, 197, 253, 0.42)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4
			});
			if (k === "summary") return wrapFrozenLabel({
				label: "摘要",
				accent: "#7c5eb5",
				lightAccent: "#b9a2e0",
				darkAccent: "#8d6fd4",
				darkLightAccent: "rgba(167, 139, 250, 0.56)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4
			});
			if (k === "system" || k === "runtime-context") return wrapFrozenLabel({
				label: "系统",
				accent: "#a6a095",
				lightAccent: "#cfc9be",
				darkAccent: "#64748b",
				darkLightAccent: "rgba(148, 163, 184, 0.38)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 3
			});
			if (k === "tool-call") return wrapFrozenLabel({
				label: "工具输入",
				accent: "#4d7c8a",
				lightAccent: "#9bc0cb",
				darkAccent: "#38bdf8",
				darkLightAccent: "rgba(56, 189, 248, 0.42)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 4,
				isTool: true
			});
			if (k === "tool-result") return wrapFrozenLabel({
				label: "工具返回",
				accent: "#b8b2a7",
				lightAccent: "#dad5cb",
				darkAccent: "#64748b",
				darkLightAccent: "rgba(148, 163, 184, 0.38)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 3,
				isTool: true
			});
			if (k === "tool-pair" || k === "tool-exchange" || k === "tool") return wrapFrozenLabel({
				label: "工具/过程",
				accent: "#b8b2a7",
				lightAccent: "#dad5cb",
				darkAccent: "#64748b",
				darkLightAccent: "rgba(148, 163, 184, 0.38)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 3,
				isTool: true
			});
			if (k === "note") return wrapFrozenLabel({
				label: "备注",
				accent: "#b8b2a7",
				lightAccent: "#dad5cb",
				darkAccent: "#64748b",
				darkLightAccent: "rgba(148, 163, 184, 0.38)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 3
			});
			return wrapFrozenLabel({
				label: kind || "片段",
				accent: "#b8b2a7",
				lightAccent: "#dad5cb",
				darkAccent: "#64748b",
				darkLightAccent: "rgba(148, 163, 184, 0.38)",
				barLen: UNIFORM_BAR_HEIGHT,
				barThick: 3
			});
		}
		const PURE_TIMESTAMP_RE = /^(\d{4}[-/])?\d{1,2}[-/]\d{1,2}\s+\d{1,2}:\d{2}(:\d{2})?$|^\d{1,2}:\d{2}(:\d{2})?(\s*[AP]M)?$/i;
		function isInsideNodeTreePanel(el) {
			if (!el || typeof el.closest !== "function") return false;
			return Boolean(el.closest(".nt-root") || el.closest("[data-sidebar-right-tab]"));
		}
		const PURE_STATUS_DURATION_RE = /^(?:turn\s*\d+\s*·\s*)?(?:(?:已完成|执行完成|已取消|已中止|运行中|思考中|处理中|done|completed)\s*)+(?:[，,·:\s]*(?:用时|耗时|took)\s*[\d.]+\s*(?:ms|s|m|秒|分|分钟|小时)?(?:\s*[\d.]+\s*(?:秒|s))?)?$/i;
		function isPureStatusDurationText(rawText) {
			const text = String(rawText || "").replace(/\s+/g, " ").trim();
			if (!text) return true;
			return PURE_STATUS_DURATION_RE.test(text);
		}
		function isEmptyLiveStatusShell(dp) {
			if (!dp || typeof dp !== "object") return true;
			const isGrp = Boolean(dp.isGroup || dp.isAutoGroup || dp.containerKind === "auto-group" || dp.containerKind === "group" || dp.semanticKind === "auto-group" || dp.semanticKind === "fold-group");
			const kidsLen = Array.isArray(dp.containerChildren) ? dp.containerChildren.length : 0;
			const memberCnt = Number(dp.memberCount) || 0;
			if (isGrp && kidsLen === 0 && memberCnt === 0) return true;
			if (isPureStatusDurationText(dp.summary || dp.title || "")) return true;
			return false;
		}
		function mergeDomLiveTailPlacements(existing, domLivePlacements, sessionId) {
			const liveList = Array.isArray(domLivePlacements) ? domLivePlacements : [];
			if (liveList.length === 0) return existing || null;
			const existingPlacements = Array.isArray(existing?.placements) ? existing.placements : [];
			if (existingPlacements.length === 0) {
				const cleaned = liveList.filter((dp) => !isEmptyLiveStatusShell(dp));
				if (cleaned.length === 0) return existing || null;
				return {
					sessionId,
					hasContextTree: true,
					hasTimeline: true,
					source: "dom-live",
					placements: cleaned,
					activeCursorPlacementId: cleaned[cleaned.length - 1]?.id || null
				};
			}
			const knownPids = new Set(existingPlacements.map((p) => resolvePlacementId(p)).filter(Boolean));
			const knownNodeIds = /* @__PURE__ */ new Set();
			const knownTurns = /* @__PURE__ */ new Set();
			const knownAssistantTurns = /* @__PURE__ */ new Set();
			const knownProcessTurns = /* @__PURE__ */ new Set();
			let maxKnownTurn = -Infinity;
			for (const p of existingPlacements) {
				if (!p) continue;
				if (p.nodeId) knownNodeIds.add(String(p.nodeId));
				if (p.messageId) knownNodeIds.add(String(p.messageId));
				if (p.turn != null && Number.isFinite(Number(p.turn))) {
					const t = Number(p.turn);
					knownTurns.add(t);
					if (p.kind === "assistant") knownAssistantTurns.add(t);
					else if (p.kind !== "user" && p.kind !== "system") knownProcessTurns.add(t);
					if (t > maxKnownTurn) maxKnownTurn = t;
				}
			}
			let lastKnownDomIdx = -1;
			for (let idx = 0; idx < liveList.length; idx++) {
				const dp = liveList[idx];
				if (!dp) continue;
				const pid = resolvePlacementId(dp);
				const dpTurn = dp.turn != null && Number.isFinite(Number(dp.turn)) ? Number(dp.turn) : null;
				if (pid && !pid.startsWith("dom_") && knownPids.has(pid) || dp.messageId && knownNodeIds.has(String(dp.messageId)) || dpTurn !== null && knownTurns.has(dpTurn) && dp.kind === "user") lastKnownDomIdx = idx;
			}
			const isAuthoritativeStore = existing?.source === "context-sqlite" || existing?.source === "context-store";
			const extraTail = [];
			for (let idx = 0; idx < liveList.length; idx++) {
				const dp = liveList[idx];
				if (!dp || isEmptyLiveStatusShell(dp)) continue;
				const pid = resolvePlacementId(dp);
				if (pid && !pid.startsWith("dom_") && knownPids.has(pid)) continue;
				if (dp.messageId && knownNodeIds.has(String(dp.messageId))) continue;
				const dpTurn = dp.turn != null && Number.isFinite(Number(dp.turn)) ? Number(dp.turn) : null;
				if (dpTurn !== null) {
					const isStreamingCurrentTurnAssistant = Number.isFinite(maxKnownTurn) && dpTurn === maxKnownTurn && dp.kind === "assistant" && !knownAssistantTurns.has(dpTurn);
					const isStreamingCurrentTurnProcess = Number.isFinite(maxKnownTurn) && dpTurn === maxKnownTurn && dp.kind !== "user" && dp.kind !== "system" && dp.kind !== "assistant" && (!knownProcessTurns.has(dpTurn) || dp.messageId && !knownNodeIds.has(String(dp.messageId)));
					if (!isStreamingCurrentTurnAssistant && !isStreamingCurrentTurnProcess) {
						if (knownTurns.has(dpTurn)) continue;
						if (Number.isFinite(maxKnownTurn) && dpTurn <= maxKnownTurn) continue;
					}
				} else {
					if (lastKnownDomIdx >= 0 && idx <= lastKnownDomIdx) continue;
					if (isAuthoritativeStore && Number.isFinite(maxKnownTurn) && lastKnownDomIdx < 0) continue;
				}
				extraTail.push(dp);
			}
			if (extraTail.length === 0) return existing;
			const lastBackend = existingPlacements[existingPlacements.length - 1];
			const combined = existingPlacements.map((p) => p.isCursor ? {
				...p,
				isCursor: false
			} : p);
			let prevId = lastBackend ? resolvePlacementId(lastBackend) : null;
			for (const tail of extraTail) {
				const item = {
					...tail,
					parentId: prevId,
					isCursor: false
				};
				combined.push(item);
				prevId = resolvePlacementId(item);
			}
			if (combined.length > 0) combined[combined.length - 1].isCursor = true;
			return {
				...existing,
				placements: combined,
				activeCursorPlacementId: resolvePlacementId(combined[combined.length - 1]) || existing.activeCursorPlacementId
			};
		}
		function isAuxiliaryDomElement(el, rawText) {
			if (!el) return true;
			if (String(el.tagName || "").toUpperCase() === "TIME") return true;
			if (typeof el.getAttribute === "function") {
				if (el.getAttribute("aria-hidden") === "true") return true;
				if (el.hasAttribute && el.hasAttribute("data-chat-turn-spacer")) return true;
				const flowKind = String(el.getAttribute("data-chat-flow-kind") || "").toLowerCase();
				if (flowKind === "turn-trigger" || flowKind === "turn-tail") return true;
			}
			const cls = String(el.className || "").toLowerCase();
			if (/\b(timestamp|time-label|msg-time|chat-time|meta-time|time-stamp)\b/.test(cls)) return true;
			const text = String(rawText ?? (el.innerText || el.textContent || "")).replace(/\s+/g, " ").trim();
			if (text.length < 2) return true;
			if (PURE_TIMESTAMP_RE.test(text)) return true;
			return false;
		}
		function normalizeDomRole(raw) {
			const k = String(raw || "").trim().toLowerCase();
			if (!k) return "";
			if (k === "user" || k === "human" || k === "prompt" || k === "me" || k === "self" || k === "steering") return "user";
			if (k === "assistant" || k === "assistant-step" || k === "model" || k === "ai" || k === "bot" || k === "agent" || k === "response") return "assistant";
			if (k === "system" || k === "runtime-context" || k === "developer") return "system";
			if (k === "turn-process" || k === "auto-group") return "auto-group";
			if (k === "reasoning" || k === "thinking") return "thinking";
			if (k === "tool" || k === "tool-pair" || k === "tool-call" || k === "tool-result" || k === "tool-exchange" || k === "function" || k === "process") return "tool-pair";
			if (k === "summary") return "summary";
			if (k === "container" || k === "group" || k === "compression") return "container";
			if (k === "note") return "note";
			return "";
		}
		function readRoleAttrs(el) {
			if (!el || typeof el.getAttribute !== "function") return "";
			const flowKind = String(el.getAttribute("data-chat-flow-kind") || "").trim().toLowerCase();
			const groupPart = String(el.getAttribute("data-chat-group-part") || "").trim().toLowerCase();
			if (flowKind === "user" || flowKind === "steering") return "user";
			if (flowKind === "turn-process") return "auto-group";
			if (flowKind === "assistant-step") {
				if (groupPart === "reasoning") return "thinking";
				return "assistant";
			}
			if (flowKind === "tool-call") return "tool-pair";
			if (typeof el.hasAttribute === "function" && el.hasAttribute("data-chat-group-key")) return "auto-group";
			if (groupPart === "response") return "assistant";
			if (groupPart === "reasoning") return "thinking";
			if (groupPart === "process" || groupPart === "tool") return "tool-pair";
			if (typeof el.hasAttribute === "function" && el.hasAttribute("data-chat-call-id") || el.getAttribute("data-turn-process-member") === "true" || el.getAttribute("data-variant") === "think") return "tool-pair";
			for (const a of [
				"data-context-kind",
				"data-role",
				"data-message-role",
				"data-chat-role",
				"data-sender",
				"data-author",
				"data-kind"
			]) {
				const norm = normalizeDomRole(el.getAttribute(a));
				if (norm) return norm;
			}
			return "";
		}
		function inferDomElementKind(el) {
			if (!el) return "node";
			const direct = readRoleAttrs(el);
			if (direct) return direct;
			if (typeof el.closest === "function") {
				const inGroup = el.closest("[data-chat-group-key]");
				if (inGroup && inGroup !== el && !isInsideNodeTreePanel(inGroup)) return "tool-pair";
				const roleHost = el.closest("[data-chat-flow-kind], [data-chat-group-part], [data-context-kind], [data-role], [data-message-role], [data-chat-role], [data-sender], [data-author]");
				if (roleHost && !isInsideNodeTreePanel(roleHost)) {
					const anc = readRoleAttrs(roleHost);
					if (anc) return anc;
				}
			}
			if (typeof el.querySelector === "function") {
				const hasUser = Boolean(el.querySelector("[data-chat-flow-kind=\"user\"], [data-chat-flow-kind=\"steering\"], [data-context-kind=\"user\"], [data-role=\"user\"], [data-message-role=\"user\"], [data-chat-role=\"user\"], [data-sender=\"user\"]"));
				const hasAsst = Boolean(el.querySelector("[data-chat-group-part=\"response\"], [data-context-kind=\"assistant\"], [data-role=\"assistant\"], [data-message-role=\"assistant\"], [data-chat-role=\"assistant\"], [data-sender=\"assistant\"]"));
				if (hasUser && !hasAsst) return "user";
				if (hasAsst && !hasUser) return "assistant";
			}
			const cls = `${String(el.className || "")} ${String(el.parentElement?.className || "")}`.toLowerCase();
			if (/\b(user|human|from-user|msg-user|chat-user|user-message|user-bubble|self-end)\b/.test(cls)) return "user";
			if (/\b(tool|tool-call|tool-result|tool-pair|process-group)\b/.test(cls)) return "tool-pair";
			if (/\b(system|sys-msg)\b/.test(cls)) return "system";
			if (/\b(summary|compression)\b/.test(cls)) return "summary";
			if (/\b(assistant|model|bot|ai-message|assistant-message|assistant-bubble)\b/.test(cls)) return "assistant";
			if (typeof el.hasAttribute === "function" && el.hasAttribute("data-message-bubble") && /\bjustify-end\b/.test(cls)) return "user";
			return "node";
		}
		function queryChatAnchorElements(root = globalThis.document) {
			if (typeof document === "undefined") return [];
			const raw = root.querySelectorAll("[data-placement-id], [data-context-node], [data-chat-group-key], [data-chat-flow-kind], [data-chat-group-part], [data-message-role], [data-chat-turn]");
			const list = [];
			for (const el of raw) {
				if (!el || isInsideNodeTreePanel(el) || isElementEffectivelyHidden(el)) continue;
				if (typeof el.closest === "function" && !(el.hasAttribute && el.hasAttribute("data-placement-id"))) {
					const outerGroup = el.parentElement && el.parentElement.closest ? el.parentElement.closest("[data-chat-group-key]") : null;
					if (outerGroup && !isInsideNodeTreePanel(outerGroup)) continue;
				}
				if (el.hasAttribute?.("data-chat-turn") && !el.hasAttribute?.("data-placement-id") && !el.hasAttribute?.("data-chat-group-key") && !el.hasAttribute?.("data-chat-flow-kind") && !el.hasAttribute?.("data-chat-group-part") && typeof el.querySelector === "function" && el.querySelector("[data-chat-flow-kind], [data-chat-group-key], [data-chat-group-part], [data-message-role], [data-placement-id]")) continue;
				const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
				if (rect && rect.width === 0 && rect.height === 0) continue;
				if (isAuxiliaryDomElement(el, String(el.innerText || el.textContent || "").replace(/\s+/g, " ").trim())) continue;
				list.push(el);
			}
			return list;
		}
		function extractGroupDomChildren(groupEl, parentId) {
			if (!groupEl || typeof groupEl.querySelectorAll !== "function") return [];
			const subEls = groupEl.querySelectorAll("[data-chat-call-id], [data-chat-group-part=\"reasoning\"], [data-variant=\"think\"], [data-chat-node-key]");
			const children = [];
			const seen = /* @__PURE__ */ new Set();
			let idx = 0;
			for (const sub of subEls) {
				if (!sub || sub === groupEl) continue;
				if (sub.parentElement && sub.parentElement.closest) {
					const anc = sub.parentElement.closest("[data-chat-call-id], [data-chat-node-key]");
					if (anc && anc !== groupEl && seen.has(anc)) continue;
				}
				const raw = String(sub.innerText || sub.textContent || "").replace(/\s+/g, " ").trim();
				if (!raw || PURE_TIMESTAMP_RE.test(raw)) continue;
				seen.add(sub);
				const isThink = sub.getAttribute?.("data-chat-group-part") === "reasoning" || sub.getAttribute?.("data-variant") === "think";
				const callId = sub.getAttribute?.("data-chat-call-id") || "";
				const subKind = callId ? "tool-pair" : isThink ? "thinking" : "assistant";
				const tok = Math.max(1, Math.round(raw.length / 3.5));
				children.push({
					key: `${parentId}/c${idx}`,
					nodeId: callId || sub.getAttribute?.("data-chat-node-key") || `${parentId}_c${idx}`,
					slotId: `c${idx}`,
					position: idx,
					kind: subKind,
					slotRole: "member",
					title: shortText(raw, 42),
					summary: shortText(raw, 120),
					effectiveTokens: tok,
					totalTokens: tok,
					frozen: false,
					pinned: false
				});
				idx++;
			}
			return children;
		}
		function readBoundedElementText(el, maxChars = 256) {
			if (!el) return "";
			const limit = Math.max(16, Number(maxChars) || 256);
			if (!el.childNodes || el.childNodes.length === 0) return String(el.textContent || el.innerText || "").slice(0, limit).replace(/\s+/g, " ").trim();
			let out = "";
			const stack = [el];
			while (stack.length > 0 && out.length < limit) {
				const cur = stack.pop();
				if (!cur) continue;
				if (cur.nodeType === 3) {
					const val = cur.nodeValue;
					if (val) out += val.slice(0, limit - out.length + 16);
					continue;
				}
				if (cur.nodeType === 1 && cur !== el) {
					const tag = cur.tagName;
					if (tag === "SCRIPT" || tag === "STYLE" || tag === "SVG") continue;
				}
				const kids = cur.childNodes;
				if (kids && kids.length > 0) for (let i = kids.length - 1; i >= 0; i--) stack.push(kids[i]);
			}
			return out.replace(/\s+/g, " ").trim().slice(0, limit);
		}
		function scanLiveChatDomPlacements(sessionId) {
			const anchors = queryChatAnchorElements();
			if (!anchors.length) return [];
			const placementEls = anchors.filter((el) => typeof el.hasAttribute === "function" && el.hasAttribute("data-placement-id"));
			const hasNativeChatFlow = !placementEls.length && anchors.some((el) => typeof el.hasAttribute === "function" && (el.hasAttribute("data-chat-flow-kind") || el.hasAttribute("data-chat-group-key") || el.hasAttribute("data-chat-group-part")));
			let sourceEls;
			if (placementEls.length > 0) {
				const liveNativeTail = anchors.filter((el) => {
					if (typeof el.hasAttribute !== "function") return false;
					if (el.hasAttribute("data-placement-id") || el.hasAttribute("data-context-block")) return false;
					if (typeof el.closest === "function" && el.closest("[data-placement-id], [data-context-block]")) return false;
					if (!(el.hasAttribute("data-chat-group-key") || el.hasAttribute("data-chat-flow-kind") || el.hasAttribute("data-chat-group-part"))) return false;
					let cur = el.parentElement;
					while (cur) {
						if (cur.hasAttribute && (cur.hasAttribute("data-chat-group-key") || cur.hasAttribute("data-chat-flow-kind") || cur.hasAttribute("data-chat-group-part"))) return false;
						cur = cur.parentElement;
					}
					return true;
				});
				sourceEls = liveNativeTail.length > 0 ? [...placementEls, ...liveNativeTail] : placementEls;
			} else if (hasNativeChatFlow) sourceEls = anchors.filter((el) => {
				if (typeof el.hasAttribute !== "function") return false;
				if (!(el.hasAttribute("data-chat-group-key") || el.hasAttribute("data-chat-flow-kind") || el.hasAttribute("data-chat-group-part"))) return false;
				let cur = el.parentElement;
				while (cur) {
					if (cur.hasAttribute && (cur.hasAttribute("data-chat-group-key") || cur.hasAttribute("data-chat-flow-kind") || cur.hasAttribute("data-chat-group-part"))) return false;
					cur = cur.parentElement;
				}
				return true;
			});
			else sourceEls = anchors.filter((el) => {
				if (typeof el.hasAttribute !== "function" || !el.hasAttribute("data-chat-turn") && !el.hasAttribute("data-context-node") && !el.hasAttribute("data-message-role")) return false;
				if (el.hasAttribute("data-chat-turn") && !el.hasAttribute("data-message-role") && typeof el.querySelector === "function" && el.querySelector("[data-message-role], [data-placement-id]")) return false;
				let cur = el.parentElement;
				while (cur) {
					if (cur.hasAttribute && (cur.hasAttribute("data-placement-id") || cur.hasAttribute("data-message-role"))) return false;
					cur = cur.parentElement;
				}
				return true;
			});
			const rawItems = [];
			const seenKeys = /* @__PURE__ */ new Set();
			for (let i = 0; i < sourceEls.length; i++) {
				const el = sourceEls[i];
				const rawText = readBoundedElementText(el, 320);
				if (isAuxiliaryDomElement(el, rawText)) continue;
				const pidAttr = el.getAttribute("data-placement-id") || "";
				const nidAttr = el.getAttribute("data-context-node") || "";
				const chatNodeKeyAttr = el.getAttribute("data-chat-node-key") || "";
				const groupKeyAttr = el.getAttribute("data-chat-group-key") || "";
				const turnHost = el.hasAttribute("data-chat-turn") ? el : typeof el.closest === "function" ? el.closest("[data-chat-turn]") : null;
				const turnAttr = turnHost ? turnHost.getAttribute("data-chat-turn") : null;
				const turn = turnAttr != null && Number.isFinite(Number(turnAttr)) ? Number(turnAttr) : null;
				let kind = inferDomElementKind(el);
				if (kind === "node" && (hasNativeChatFlow || el.hasAttribute("data-chat-flow-kind"))) kind = String(el.getAttribute("data-chat-flow-kind") || "").toLowerCase() === "turn-process" ? "auto-group" : "assistant";
				const dedupKey = pidAttr ? `pid:${pidAttr}` : chatNodeKeyAttr ? `cnk:${chatNodeKeyAttr}` : groupKeyAttr ? `grp:${groupKeyAttr}` : nidAttr ? `nid:${nidAttr}` : `dom:${turn ?? i}:${kind}:${rawText.slice(0, 24)}:${i}`;
				if (seenKeys.has(dedupKey)) continue;
				seenKeys.add(dedupKey);
				const id = pidAttr || (groupKeyAttr ? `dom_grp_${groupKeyAttr}` : chatNodeKeyAttr ? `dom_node_${chatNodeKeyAttr}` : `dom_${turn != null ? `t${turn}_` : ""}${kind}_${i}`);
				const isAutoGrp = kind === "auto-group";
				const isManualGrp = kind === "container";
				const isGroup = isAutoGrp || isManualGrp;
				const containerChildren = isAutoGrp ? extractGroupDomChildren(el, id) : [];
				if (isGroup && containerChildren.length === 0 || isPureStatusDurationText(rawText)) continue;
				const title = turn != null ? `Turn ${turn} · ${isAutoGrp ? shortText(rawText || "执行过程", 34) : shortText(rawText || kind, 40)}` : shortText(rawText || kind || id, 46);
				const summary = shortText(rawText, 160);
				const tokens = Math.max(1, Math.round(rawText.length / 3.5));
				rawItems.push({
					id,
					placementId: id,
					nodeId: nidAttr || chatNodeKeyAttr || groupKeyAttr || id,
					messageId: chatNodeKeyAttr || "",
					parentId: null,
					childIds: [],
					turn,
					kind: isGroup ? "container" : kind,
					type: isGroup ? "container" : kind,
					semanticKind: isAutoGrp ? "auto-group" : isManualGrp ? "fold-group" : "node",
					containerKind: isAutoGrp ? "auto-group" : isManualGrp ? "group" : null,
					isGroup,
					isAutoGroup: isAutoGrp,
					isCompressionGroup: false,
					autoGroup: isAutoGrp ? {
						kind: "turn-process",
						turn,
						stepCount: containerChildren.length
					} : null,
					containerChildren,
					memberCount: containerChildren.length,
					frozenCount: 0,
					retainedCount: 0,
					title,
					summary,
					source: "dom-live",
					effectiveTokens: tokens,
					totalTokens: tokens,
					isOnActivePath: true,
					inActiveModelView: true,
					isCursor: false,
					isForkPoint: false,
					pinned: false,
					omitted: false,
					createdAt: 0
				});
			}
			const placements = [];
			const flushProcessRun = (buf) => {
				if (!buf.length) return;
				if (buf.length === 1 && !buf[0].isAutoGroup) {
					placements.push(buf[0]);
					return;
				}
				const first = buf[0];
				const gid = buf.length === 1 ? first.id : `dom_t${first.turn ?? 0}_proc_${placements.length}`;
				const children = [];
				let tokSum = 0;
				for (const it of buf) {
					tokSum += it.effectiveTokens || 0;
					if (it.isAutoGroup && Array.isArray(it.containerChildren) && it.containerChildren.length > 0) for (const ch of it.containerChildren) children.push({
						...ch,
						key: `${gid}/c${children.length}`,
						slotId: `c${children.length}`,
						position: children.length
					});
					else children.push({
						key: `${gid}/c${children.length}`,
						nodeId: it.nodeId || it.id,
						slotId: `c${children.length}`,
						position: children.length,
						kind: it.kind === "container" ? "tool-pair" : it.kind,
						slotRole: "member",
						title: it.title,
						summary: it.summary,
						effectiveTokens: it.effectiveTokens,
						totalTokens: it.totalTokens,
						frozen: false,
						pinned: false
					});
				}
				placements.push({
					...first,
					id: gid,
					placementId: gid,
					kind: "container",
					type: "container",
					semanticKind: "auto-group",
					containerKind: "auto-group",
					isGroup: true,
					isAutoGroup: true,
					autoGroup: {
						kind: "turn-process",
						turn: first.turn,
						stepCount: children.length
					},
					containerChildren: children,
					memberCount: children.length,
					title: first.turn != null ? `Turn ${first.turn} · 过程步骤 (${children.length})` : `过程步骤 (${children.length})`,
					summary: children.slice(0, 3).map((c) => c.title).join(" / "),
					effectiveTokens: tokSum,
					totalTokens: tokSum
				});
			};
			const hasLiveNativeTail = placementEls.length > 0 && rawItems.some((it) => it && String(it.id || "").startsWith("dom_"));
			if (placementEls.length > 0 && !hasLiveNativeTail) placements.push(...rawItems);
			else if (placementEls.length > 0 && hasLiveNativeTail) placements.push(...rawItems);
			else {
				let i = 0;
				while (i < rawItems.length) {
					const item = rawItems[i];
					if (item.kind === "user" || item.kind === "system") {
						placements.push(item);
						i++;
						continue;
					}
					const runTurn = item.turn;
					const run = [item];
					let j = i + 1;
					while (j < rawItems.length && rawItems[j].kind !== "user" && rawItems[j].kind !== "system" && rawItems[j].turn === runTurn) {
						run.push(rawItems[j]);
						j++;
					}
					if (run.length === 1) placements.push(run[0]);
					else {
						const last = run[run.length - 1];
						if (last.kind === "assistant" && !last.isAutoGroup) {
							flushProcessRun(run.slice(0, -1));
							placements.push(last);
						} else flushProcessRun(run);
					}
					i = j;
				}
			}
			let prevId = null;
			for (let k = 0; k < placements.length; k++) {
				placements[k].parentId = prevId;
				placements[k].childIds = [];
				placements[k].createdAt = k + 1;
				if (prevId && k > 0) placements[k - 1].childIds.push(placements[k].id);
				prevId = placements[k].id;
			}
			if (placements.length > 0) placements[placements.length - 1].isCursor = true;
			return placements;
		}
		/**
		* Find the real chat scroll container (`[data-conversation-scroll]` or nearest scrollable ancestor)
		* and subtract `--dsh-composer-height` so viewport bounds match the actual visible conversation area
		* (identical to ContextOS AccordionBranchRail).
		*/
		function getChatViewportBounds(fallbackAnchors = [], preferredSessionId = "") {
			const vh = typeof window !== "undefined" ? window.innerHeight : 760;
			if (typeof document === "undefined") return {
				viewTop: 0,
				viewBottom: vh,
				readingCenter: vh * .38
			};
			const isVisibleScroller = (el) => {
				if (!el || isInsideNodeTreePanel(el)) return false;
				const r = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
				if (r) {
					if (r.height <= 40 || r.width <= 40) return false;
					if (r.bottom <= 0 || r.top >= vh) return false;
					return true;
				}
				return (el.clientHeight || 0) > 40;
			};
			let scroller = null;
			if (Array.isArray(fallbackAnchors) && fallbackAnchors.length > 0 && typeof fallbackAnchors[0]?.closest === "function") {
				const hostScroller = fallbackAnchors[0].closest("[data-conversation-scroll]");
				if (isVisibleScroller(hostScroller)) scroller = hostScroller;
			}
			if (!scroller && preferredSessionId) try {
				const scoped = document.querySelector(`[data-conversation-session="${escapeCssAttrValue(preferredSessionId)}"] [data-conversation-scroll]`);
				if (isVisibleScroller(scoped)) scroller = scoped;
			} catch {}
			if (!scroller) {
				const candidates = document.querySelectorAll("[data-conversation-scroll]");
				for (const el of candidates) if (isVisibleScroller(el)) {
					scroller = el;
					break;
				}
			}
			if (!scroller && Array.isArray(fallbackAnchors) && fallbackAnchors.length > 0) {
				let cur = fallbackAnchors[0]?.parentElement || null;
				while (cur && cur !== document.body && cur !== document.documentElement) {
					if (!isInsideNodeTreePanel(cur) && typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
						const ov = window.getComputedStyle(cur).overflowY;
						if ((ov === "auto" || ov === "scroll" || ov === "overlay") && cur.clientHeight > 80) {
							scroller = cur;
							break;
						}
					}
					cur = cur.parentElement;
				}
			}
			if (!scroller) return {
				viewTop: 0,
				viewBottom: vh,
				readingCenter: vh * .38,
				scroller: null
			};
			const viewRect = scroller.getBoundingClientRect();
			if (viewRect.height <= 0) return {
				viewTop: 0,
				viewBottom: vh,
				readingCenter: vh * .38,
				scroller
			};
			let viewTop = Math.max(0, viewRect.top);
			let viewBottom = Math.min(vh, viewRect.bottom);
			if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
				let anc = scroller.parentElement;
				while (anc && anc !== document.body && anc !== document.documentElement) {
					const ovY = window.getComputedStyle(anc)?.overflowY || "";
					if (ovY === "hidden" || ovY === "clip" || ovY === "auto" || ovY === "scroll") {
						const ar = anc.getBoundingClientRect?.();
						if (ar && ar.height > 0) {
							viewTop = Math.max(viewTop, ar.top);
							viewBottom = Math.min(viewBottom, ar.bottom);
						}
					}
					anc = anc.parentElement;
				}
			}
			let appliedComposerRect = false;
			try {
				const seat = scroller.querySelector?.("[data-composer-seat]");
				if (seat && typeof seat.getBoundingClientRect === "function") {
					const seatStyle = typeof window !== "undefined" && typeof window.getComputedStyle === "function" ? window.getComputedStyle(seat) : null;
					if (!seatStyle || seatStyle.display !== "none" && seatStyle.visibility !== "hidden") {
						const seatRect = seat.getBoundingClientRect();
						if (seatRect && seatRect.height > 0 && seatRect.top > viewTop + 20 && seatRect.top < viewBottom) {
							viewBottom = Math.min(viewBottom, seatRect.top);
							appliedComposerRect = true;
						}
					}
				}
			} catch {}
			if (!appliedComposerRect) {
				let composerInset = 0;
				try {
					const rawComposerH = Number.parseFloat(window.getComputedStyle(scroller).getPropertyValue("--dsh-composer-height"));
					if (Number.isFinite(rawComposerH) && rawComposerH > 0 && rawComposerH < viewRect.height * .6) composerInset = rawComposerH;
				} catch {}
				viewBottom = Math.max(viewTop + 20, viewBottom - composerInset);
			} else viewBottom = Math.max(viewTop + 20, viewBottom);
			return {
				viewTop,
				viewBottom,
				readingCenter: viewTop + (viewBottom - viewTop) * .38,
				scroller
			};
		}
		function normalizeMatchText(raw, maxLen = 40) {
			return String(raw || "").replace(/^Turn\s+\d+\s*(?:过程组)?\s*[·:：\-]?\s*(?:回复\s*[·:：]?\s*)?/i, "").replace(/[`*_~#>[\]()]/g, " ").replace(/\s+/g, " ").trim().toLowerCase().slice(0, maxLen);
		}
		function placementHasCallId(p, callId) {
			if (!p || !callId) return false;
			const kids = Array.isArray(p.containerChildren) ? p.containerChildren : [];
			for (const ch of kids) {
				if (!ch) continue;
				if (ch.nodeId === callId || ch.callId === callId) return true;
				if (Array.isArray(ch.children) && ch.children.some((sub) => sub && (sub.nodeId === callId || sub.callId === callId))) return true;
			}
			return false;
		}
		function computeElementViewportFractions(rect, viewTop, viewBottom) {
			if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.height) || rect.height <= 0) return {
				startFrac: 0,
				endFrac: 1,
				visible: false
			};
			if ((Number.isFinite(rect.bottom) ? rect.bottom : rect.top + rect.height) <= viewTop + 1 || rect.top >= viewBottom - 1) return {
				startFrac: 0,
				endFrac: 0,
				visible: false
			};
			const startFrac = Math.max(0, Math.min(1, (viewTop - rect.top) / rect.height));
			const endFrac = Math.max(startFrac, Math.min(1, (viewBottom - rect.top) / rect.height));
			return {
				startFrac,
				endFrac,
				visible: endFrac > startFrac
			};
		}
		function extractChatElementDescriptor(el, viewBounds = null, pointerClientY = null, measuredRect = null) {
			if (!el || isInsideNodeTreePanel(el)) return null;
			const occurrenceKey = el.getAttribute?.("data-context-block") || el.getAttribute?.("data-chat-anchor-key") || "";
			const pidHost = el.hasAttribute?.("data-placement-id") ? el : typeof el.closest === "function" ? el.closest("[data-placement-id]") : null;
			const placementId = pidHost && !isInsideNodeTreePanel(pidHost) ? pidHost.getAttribute("data-placement-id") || "" : "";
			const nodeId = el.getAttribute?.("data-context-node") || "";
			const chatNodeKey = el.getAttribute?.("data-chat-node-key") || "";
			const messageId = el.getAttribute?.("data-chat-message-id") || el.getAttribute?.("data-message-id") || chatNodeKey || "";
			const callId = el.getAttribute?.("data-chat-call-id") || "";
			const groupHost = el.hasAttribute?.("data-chat-group-key") ? el : typeof el.closest === "function" ? el.closest("[data-chat-group-key]") : null;
			const groupKey = groupHost && !isInsideNodeTreePanel(groupHost) ? groupHost.getAttribute("data-chat-group-key") || "" : "";
			const turnHost = el.hasAttribute?.("data-chat-turn") ? el : typeof el.closest === "function" ? el.closest("[data-chat-turn]") : null;
			const turnRaw = turnHost ? turnHost.getAttribute("data-chat-turn") : null;
			const turn = turnRaw != null && Number.isFinite(Number(turnRaw)) ? Number(turnRaw) : null;
			const kind = inferDomElementKind(el);
			const rawText = readBoundedElementText(el, 256);
			const textSnippet = rawText.slice(0, 48);
			const normalizedText = normalizeMatchText(rawText, 40);
			let startFrac = 0;
			let endFrac = 1;
			let pointerFrac = .5;
			let domTop = null;
			let domBottom = null;
			if (typeof el.getBoundingClientRect === "function") {
				const rect = measuredRect || el.getBoundingClientRect();
				if (rect && Number.isFinite(rect.top) && Number.isFinite(rect.bottom)) {
					domTop = rect.top;
					domBottom = rect.bottom;
				}
				if (viewBounds) {
					const fr = computeElementViewportFractions(rect, viewBounds.viewTop, viewBounds.viewBottom);
					startFrac = fr.startFrac;
					endFrac = fr.endFrac;
				}
				if (pointerClientY != null && Number.isFinite(pointerClientY) && rect && Number.isFinite(rect.top) && rect.height > 0) pointerFrac = Math.max(0, Math.min(1, (pointerClientY - rect.top) / rect.height));
			}
			return {
				occurrenceKey,
				placementId,
				nodeId,
				chatNodeKey,
				messageId,
				callId,
				groupKey,
				turn,
				kind,
				textSnippet,
				normalizedText,
				startFrac,
				endFrac,
				pointerFrac,
				domTop,
				domBottom
			};
		}
		function resolveChildInsideExpandedContainerGap(containerEl, pointerClientY) {
			if (!containerEl || pointerClientY == null || !Number.isFinite(pointerClientY) || typeof containerEl.querySelectorAll !== "function") return null;
			const rawKids = Array.from(containerEl.querySelectorAll("[data-context-block]:not([data-window-placeholder]), [data-chat-call-id], [data-chat-group-part=\"response\"]")).filter((el) => el && el !== containerEl && !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el));
			if (!rawKids.length) return null;
			new Set(rawKids);
			const leafKids = rawKids.filter((el) => {
				for (const other of rawKids) if (other !== el && typeof el.contains === "function" && el.contains(other)) return false;
				return true;
			});
			const pool = leafKids.length > 0 ? leafKids : rawKids;
			const rects = [];
			for (const el of pool) {
				if (typeof el.getBoundingClientRect !== "function") continue;
				const r = el.getBoundingClientRect();
				if (!r || !Number.isFinite(r.top) || r.height <= 0) continue;
				rects.push({
					el,
					top: r.top,
					bottom: Number.isFinite(r.bottom) ? r.bottom : r.top + r.height,
					height: r.height
				});
			}
			if (!rects.length) return null;
			rects.sort((a, b) => a.top - b.top);
			if (pointerClientY < rects[0].top) return null;
			const last = rects[rects.length - 1];
			if (pointerClientY > last.bottom) {
				if (pointerClientY - last.bottom <= 16) return {
					el: last.el,
					pointerFrac: 1
				};
				return null;
			}
			for (let i = 0; i < rects.length; i++) {
				const cur = rects[i];
				if (pointerClientY >= cur.top && pointerClientY <= cur.bottom) {
					const frac = cur.height > 0 ? Math.max(0, Math.min(1, (pointerClientY - cur.top) / cur.height)) : .5;
					return {
						el: cur.el,
						pointerFrac: frac
					};
				}
				const next = rects[i + 1];
				if (next && pointerClientY > cur.bottom && pointerClientY < next.top) return pointerClientY - cur.bottom <= next.top - pointerClientY ? {
					el: cur.el,
					pointerFrac: 1
				} : {
					el: next.el,
					pointerFrac: 0
				};
			}
			return null;
		}
		function findDeepestChatDescriptorFromTarget(target, pointerClientY = null) {
			if (!target || typeof target.closest !== "function" || isInsideNodeTreePanel(target)) return null;
			const buildFromEl = (el) => {
				if (!el || isInsideNodeTreePanel(el)) return null;
				const gapChild = resolveChildInsideExpandedContainerGap(el, pointerClientY);
				if (gapChild && gapChild.el) {
					const childDesc = extractChatElementDescriptor(gapChild.el, null, pointerClientY);
					if (childDesc) {
						childDesc.pointerFrac = gapChild.pointerFrac;
						return childDesc;
					}
				}
				return extractChatElementDescriptor(el, null, pointerClientY);
			};
			const ctxBlock = target.closest("[data-context-block]:not([data-window-placeholder])");
			if (ctxBlock && !isInsideNodeTreePanel(ctxBlock)) return buildFromEl(ctxBlock);
			const pidRow = target.closest("[data-placement-id]:not([data-window-placeholder])");
			if (pidRow && !isInsideNodeTreePanel(pidRow)) return buildFromEl(pidRow);
			const nativeEl = target.closest("[data-chat-call-id], [data-chat-group-part=\"response\"], [data-chat-flow-kind=\"assistant-step\"], [data-chat-flow-kind=\"tool-call\"], [data-chat-node-key], [data-chat-group-key], [data-chat-flow-kind=\"user\"], [data-chat-flow-kind=\"steering\"], [data-chat-flow-kind=\"turn-process\"], [data-chat-turn]");
			if (nativeEl && !isInsideNodeTreePanel(nativeEl)) return buildFromEl(nativeEl);
			return null;
		}
		function releaseChatRailOffsets(offsets, sid) {
			const prefix = `rail::${sid}::`;
			const keys = Object.keys(offsets).filter((key) => key.startsWith(prefix));
			if (!keys.length) return offsets;
			const next = { ...offsets };
			for (const key of keys) delete next[key];
			return next;
		}
		function shouldFollowChat(enabled, dragging, manual) {
			return enabled && !dragging && !manual;
		}
		const projectionMembership = /* @__PURE__ */ new WeakMap();
		function projectionRevision(previous, items, anchor, layout, sid) {
			if (!layout) return previous;
			let index = projectionMembership.get(layout);
			if (!index || index.sid !== sid) {
				const projected = /* @__PURE__ */ new Set();
				const windowed = layout.projectionPlans?.some((p) => p.sessionId === sid && p.isWindowed);
				if (windowed) for (const n of layout.nodes) {
					if (n.sessionId !== sid) continue;
					for (const id of [
						n.occurrenceKey,
						n.placementId,
						n.item?.occurrenceKey,
						n.item?.callId,
						n.placement?.nodeId,
						n.placement?.messageId
					]) if (id) projected.add(id);
					for (const o of n.occurrences || []) projected.add(o.placementId);
				}
				index = {
					sid,
					windowed,
					projected
				};
				projectionMembership.set(layout, index);
			}
			if (!index.windowed) return previous;
			const key = (d) => d.occurrenceKey || d.placementId || d.callId || d.messageId || d.nodeId || `${d.turn}:${d.kind}:${d.normalizedText}`;
			if (items.every((d) => index.projected.has(key(d)) || !d.occurrenceKey?.includes("/") && index.projected.has(d.placementId))) return previous;
			return [anchor, ...items].filter(Boolean).map(key).join("|");
		}
		function queryViewportChatElements(root = globalThis.document) {
			if (typeof document === "undefined") return [];
			const blockEls = Array.from(root.querySelectorAll("[data-context-block]")).filter((el) => !isInsideNodeTreePanel(el));
			if (blockEls.length > 0) {
				const liveNativeRaw = root.querySelectorAll("[data-chat-flow-kind], [data-chat-group-key], [data-chat-group-part], [data-chat-call-id]");
				if (!liveNativeRaw || liveNativeRaw.length === 0) return blockEls;
				const seen = new Set(blockEls);
				const liveExtras = [];
				for (const el of liveNativeRaw) {
					if (!el || seen.has(el) || isInsideNodeTreePanel(el) || isElementEffectivelyHidden(el)) continue;
					if (typeof el.closest === "function" && el.closest("[data-context-block]")) continue;
					const flowKind = String(el.getAttribute?.("data-chat-flow-kind") || "").toLowerCase();
					if (flowKind === "turn-trigger" || flowKind === "turn-tail") continue;
					if (el.getAttribute?.("aria-hidden") === "true") continue;
					if (!el.hasAttribute?.("data-chat-call-id") && typeof el.parentElement?.closest === "function") {
						const outerGrp = el.parentElement.closest("[data-chat-group-key]");
						if (outerGrp && !isInsideNodeTreePanel(outerGrp)) continue;
					}
					seen.add(el);
					liveExtras.push(el);
				}
				if (liveExtras.length === 0) return blockEls;
				const combined = [...blockEls, ...liveExtras];
				combined.sort((a, b) => {
					if (a === b) return 0;
					if (typeof a.compareDocumentPosition === "function") {
						const pos = a.compareDocumentPosition(b);
						if (pos & 4) return -1;
						if (pos & 2) return 1;
					}
					return 0;
				});
				return combined;
			}
			const anchors = queryChatAnchorElements(root);
			const callRows = Array.from(root.querySelectorAll("[data-chat-call-id]")).filter((el) => !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el));
			if (!callRows.length) return anchors;
			const seen = new Set(anchors);
			const merged = anchors.slice();
			for (const el of callRows) if (!seen.has(el)) {
				seen.add(el);
				merged.push(el);
			}
			return merged;
		}
		/**
		* Resolves a single chat descriptor (e.g. pointer hover, reading anchor, or visible row) to the most specific
		* layout node: prefers ContextOS `occurrenceKey` / `placementId`, then native `callId` / `groupKey` / `messageId`,
		* then strong text-fingerprint + kind matching (immune to ACP turn-number drift!), then turn + kind fallback.
		*/
		function resolveViewportMatchedNodeId(viewportAnchor, layoutNodes, activeSid, layoutOrSpines = null) {
			if (!viewportAnchor || !Array.isArray(layoutNodes) || !activeSid) return null;
			const childCandidates = layoutNodes.filter((n) => n.sessionId === activeSid && n.kind === "container-child");
			const candidates = layoutNodes.filter((n) => n.sessionId === activeSid && (n.kind === "context" || n.kind === "context-run"));
			const groupSpines = (Array.isArray(layoutOrSpines) ? layoutOrSpines : Array.isArray(layoutOrSpines?.groupSpines) ? layoutOrSpines.groupSpines : []).filter((s) => s && s.sessionId === activeSid).slice().sort((a, b) => (b.nestDepth || 0) - (a.nestDepth || 0));
			const semanticById = layoutOrSpines?.semanticById instanceof Map ? layoutOrSpines.semanticById : null;
			if (!candidates.length && !childCandidates.length && !groupSpines.length) return null;
			const matchExpandedSpine = ({ occ, groupKey, placementId, nodeId }) => {
				for (const spine of groupSpines) {
					const sem = semanticById?.get(spine.nodeId) || null;
					const p = sem?.placement || null;
					const it = sem?.item || null;
					if (occ) {
						const semOcc = it?.occurrenceKey || it?.key || p?.occurrenceKey || "";
						if (semOcc && semOcc === occ) return spine.nodeId;
						if (sem?.ownerPlacementId && Array.isArray(sem.slotPath) && sem.slotPath.length > 0) {
							if (`p:${sem.ownerPlacementId}/${sem.slotPath.map((s) => `c:${s}`).join("/")}` === occ) return spine.nodeId;
						}
					}
					if (groupKey) {
						const domGrpPid = `dom_grp_${groupKey}`;
						if ((spine.placementId || (p ? resolvePlacementId(p) : "")) === domGrpPid || p?.groupKey === groupKey || p?.nodeId === groupKey || it?.nodeId === groupKey) return spine.nodeId;
					}
					if (placementId) {
						const spPid = spine.placementId || (p ? resolvePlacementId(p) : "");
						if (spPid && spPid === placementId && !sem?.slotPath?.length) return spine.nodeId;
					}
					if (nodeId) {
						if (p?.nodeId === nodeId || it?.nodeId === nodeId) return spine.nodeId;
					}
				}
				return null;
			};
			const matchesSemanticKind = (n, wantKind) => {
				if (!wantKind || wantKind === "node") return true;
				if (n.kind === "context-run") return n.runBucket === wantKind;
				const p = n.placement;
				if (!p) return false;
				if (wantKind === "container" || wantKind === "auto-group" || wantKind === "tool-pair") return isGroupPlacement(p) || isCompressionPlacement(p) || p.kind === "tool-pair" || p.kind === "tool";
				return p.kind === wantKind;
			};
			const occ = String(viewportAnchor.occurrenceKey || "").trim();
			if (occ) {
				for (const ch of childCandidates) {
					const chKey = ch.item?.occurrenceKey || ch.item?.key || "";
					if (chKey && chKey === occ) return ch.id;
					if (ch.ownerPlacementId && Array.isArray(ch.slotPath) && ch.slotPath.length > 0) {
						if (`p:${ch.ownerPlacementId}/${ch.slotPath.map((s) => `c:${s}`).join("/")}` === occ) return ch.id;
						const lastSlot = ch.slotPath[ch.slotPath.length - 1];
						if (occ.startsWith(`p:${ch.ownerPlacementId}/`) && occ.endsWith(`/${lastSlot}`)) return ch.id;
					}
				}
				for (const n of candidates) {
					if (n.kind === "context" && n.placement?.occurrenceKey === occ) return n.id;
					if (n.kind === "context-run" && n.occurrences?.some((o) => o.occurrenceKey === occ)) return n.id;
				}
			}
			const callId = String(viewportAnchor.callId || "").trim();
			if (callId) {
				for (const ch of childCandidates) if (ch.item?.nodeId === callId || ch.item?.callId === callId) return ch.id;
				for (const n of candidates) if (n.kind === "context" && placementHasCallId(n.placement, callId)) return n.id;
			}
			const groupKey = String(viewportAnchor.groupKey || "").trim();
			if (groupKey) {
				const domGrpPid = `dom_grp_${groupKey}`;
				for (const n of candidates) if (n.kind === "context") {
					if (resolvePlacementId(n.placement) === domGrpPid || n.placement?.nodeId === groupKey || n.placement?.groupKey === groupKey) return n.id;
				}
			}
			const messageId = String(viewportAnchor.messageId || "").trim();
			if (messageId && !messageId.startsWith("dom_") && !messageId.startsWith("log_")) {
				for (const n of candidates) if (n.kind === "context" && (n.placement?.messageId === messageId || n.placement?.nodeId === messageId)) return n.id;
			}
			if (viewportAnchor.placementId) {
				for (const n of candidates) if (n.kind === "context") {
					if (resolvePlacementId(n.placement) === viewportAnchor.placementId) return n.id;
				} else if (n.kind === "context-run") {
					if (n.occurrences?.some((o) => o.placementId === viewportAnchor.placementId)) return n.id;
				}
			}
			if (viewportAnchor.nodeId) {
				for (const ch of childCandidates) if (ch.item?.nodeId === viewportAnchor.nodeId && (!viewportAnchor.placementId || ch.ownerPlacementId === viewportAnchor.placementId)) return ch.id;
				for (const n of candidates) {
					if (n.kind === "context" && n.placement?.nodeId === viewportAnchor.nodeId) return n.id;
					if (n.kind === "context-run" && n.occurrences?.some((o) => o.nodeId === viewportAnchor.nodeId)) return n.id;
				}
			}
			const spineHit = matchExpandedSpine({
				occ,
				groupKey,
				placementId: viewportAnchor.placementId || "",
				nodeId: viewportAnchor.nodeId || ""
			});
			if (spineHit) return spineHit;
			if (viewportAnchor.placementId) {
				if (childCandidates.some((ch) => ch.ownerPlacementId === viewportAnchor.placementId)) return null;
			}
			if (groupKey) {
				const domGrpPid = `dom_grp_${groupKey}`;
				if (childCandidates.some((ch) => ch.ownerPlacementId === domGrpPid)) return null;
			}
			if (occ && occ.startsWith("p:")) {
				const occPid = occ.slice(2).split("/")[0];
				if (occPid && childCandidates.some((ch) => ch.ownerPlacementId === occPid)) return null;
			}
			const rawSnippet = String(viewportAnchor.textSnippet || "").trim();
			const normSnippet = viewportAnchor.normalizedText || normalizeMatchText(rawSnippet, 40);
			if (normSnippet.length >= 8) {
				const probe = normSnippet.slice(0, 26);
				const scored = [];
				for (const n of candidates) {
					const p = n.placement || {};
					const hayNorm = normalizeMatchText(`${p.summary || ""} ${n.title || ""}`, 140);
					if (!hayNorm) continue;
					if (!(hayNorm.includes(probe) || hayNorm.length >= 8 && normSnippet.includes(hayNorm.slice(0, 24)))) continue;
					let score = 100;
					if (matchesSemanticKind(n, viewportAnchor.kind)) score += 40;
					else if (viewportAnchor.kind === "user" && p.kind !== "user") score -= 45;
					else if (viewportAnchor.kind === "assistant" && p.kind !== "assistant") score -= 35;
					if (viewportAnchor.turn != null && Number.isFinite(Number(p.turn))) {
						const diff = Math.abs(Number(p.turn) - viewportAnchor.turn);
						score += Math.max(0, 25 - diff * 5);
					}
					scored.push({
						id: n.id,
						score
					});
				}
				if (scored.length > 0) {
					scored.sort((a, b) => b.score - a.score);
					if (scored[0].score >= 80) return scored[0].id;
				}
			}
			if (viewportAnchor.turn != null) {
				const turnMatches = candidates.filter((n) => {
					if (n.kind === "context") return Number(n.placement?.turn) === viewportAnchor.turn;
					if (n.kind === "context-run") return n.placements?.some((p) => Number(p.turn) === viewportAnchor.turn);
					return false;
				});
				if (turnMatches.length === 1) {
					if (viewportAnchor.kind && viewportAnchor.kind !== "node" && !matchesSemanticKind(turnMatches[0], viewportAnchor.kind)) {
						if (viewportAnchor.kind === "auto-group" || viewportAnchor.kind === "tool-pair") return null;
					}
					return turnMatches[0].id;
				}
				if (turnMatches.length > 1) {
					if (rawSnippet.length >= 6) {
						const byText = turnMatches.find((n) => {
							return normalizeMatchText(`${n.title || ""} ${n.placement?.summary || ""}`, 140).includes(normSnippet.slice(0, 18));
						});
						if (byText) return byText.id;
					}
					if (viewportAnchor.kind && viewportAnchor.kind !== "node") {
						const byKind = turnMatches.filter((n) => matchesSemanticKind(n, viewportAnchor.kind));
						if (byKind.length > 0) return viewportAnchor.kind === "assistant" ? byKind[byKind.length - 1].id : byKind[0].id;
						if (viewportAnchor.kind === "auto-group" || viewportAnchor.kind === "tool-pair") return null;
						if (viewportAnchor.kind === "assistant") {
							const containers = turnMatches.filter((n) => matchesSemanticKind(n, "container"));
							if (containers.length > 0) return containers[containers.length - 1].id;
							return turnMatches[turnMatches.length - 1].id;
						}
					}
					return turnMatches[0].id;
				}
			}
			if (normSnippet.length >= 6) {
				const hit = candidates.find((n) => normalizeMatchText(`${n.title || ""} ${n.placement?.summary || ""}`, 140).includes(normSnippet.slice(0, 18)));
				if (hit) return hit.id;
			}
			return null;
		}
		/**
		* Prunes expanded container DOM elements that wrap at least one visible descendant
		* in the current viewport sample, preventing outer parent bounding boxes from polluting
		* sub-element proportional [startFrac, endFrac] upper/lower bounds.
		* Container elements with NO visible descendants (e.g. collapsed blocks or header-only peeks)
		* are preserved intact.
		*/
		function pruneSupersededViewportElements(visibleRecords) {
			if (!Array.isArray(visibleRecords) || visibleRecords.length <= 1) return Array.isArray(visibleRecords) ? visibleRecords : [];
			const recByEl = /* @__PURE__ */ new Map();
			for (const rec of visibleRecords) if (rec && rec.el) recByEl.set(rec.el, rec);
			const superseded = /* @__PURE__ */ new Set();
			for (const rec of visibleRecords) {
				let cur = rec?.el?.parentElement || null;
				let nearestParentRec = null;
				while (cur) {
					const parentRec = recByEl.get(cur);
					if (parentRec) {
						superseded.add(cur);
						if (!nearestParentRec) nearestParentRec = parentRec;
					}
					cur = cur.parentElement || null;
				}
				if (nearestParentRec && rec?.desc && nearestParentRec.desc) {
					rec.desc.parentStartFrac = nearestParentRec.desc.startFrac;
					rec.desc.parentEndFrac = nearestParentRec.desc.endFrac;
					rec.desc.parentPlacementId = nearestParentRec.desc.placementId || "";
					rec.desc.parentDomTop = nearestParentRec.desc.domTop;
					rec.desc.parentDomBottom = nearestParentRec.desc.domBottom;
				}
			}
			if (superseded.size === 0) return visibleRecords;
			return visibleRecords.filter((rec) => rec && !superseded.has(rec.el));
		}
		/**
		* Resolves ALL visible left-pane viewport descriptors into a Map<nodeId, { startFrac, endFrac }>
		* preserving exact vertical visibility fractions [0..1] for each matched layout atom.
		* Expanded fold-groups have NO cap node in layoutNodes; if a parent container descriptor is
		* present alongside visible children, the children win exclusively so unseen prefix children
		* are NEVER pulled into the viewport band. If a container descriptor has ZERO matched children,
		* its [startFrac, endFrac] is projected proportionally onto its visible expanded children.
		*/
		function resolveViewportVisibleNodeFractions(visibleItems, layoutNodes, activeSid, layoutOrMeta = null) {
			const fracMap = /* @__PURE__ */ new Map();
			if (!Array.isArray(visibleItems) || !visibleItems.length || !Array.isArray(layoutNodes) || !activeSid) return fracMap;
			const mergeFrac = (id, s, e) => {
				const prev = fracMap.get(id);
				if (!prev) fracMap.set(id, {
					startFrac: s,
					endFrac: e
				});
				else fracMap.set(id, {
					startFrac: Math.min(prev.startFrac, s),
					endFrac: Math.max(prev.endFrac, e)
				});
			};
			const unmatchedItems = [];
			for (const item of visibleItems) {
				if (!item) continue;
				const s = Number.isFinite(Number(item.startFrac)) ? Math.max(0, Math.min(1, Number(item.startFrac))) : 0;
				const e = Number.isFinite(Number(item.endFrac)) ? Math.max(s, Math.min(1, Number(item.endFrac))) : 1;
				const id = resolveViewportMatchedNodeId(item, layoutNodes, activeSid);
				if (id) mergeFrac(id, s, e);
				else unmatchedItems.push({
					item,
					s,
					e
				});
			}
			if (unmatchedItems.length > 0) {
				const childrenByGroupId = /* @__PURE__ */ new Map();
				const childrenByOwnerPid = /* @__PURE__ */ new Map();
				for (const n of layoutNodes) {
					if (n.sessionId !== activeSid || n.isFrozen) continue;
					if (Array.isArray(n.activeGroupIds) && n.activeGroupIds.length > 0) for (const gid of n.activeGroupIds) {
						if (!childrenByGroupId.has(gid)) childrenByGroupId.set(gid, []);
						childrenByGroupId.get(gid).push(n);
					}
					if (n.kind === "container-child" && n.ownerPlacementId) {
						if (!childrenByOwnerPid.has(n.ownerPlacementId)) childrenByOwnerPid.set(n.ownerPlacementId, []);
						childrenByOwnerPid.get(n.ownerPlacementId).push(n);
					}
				}
				const semanticById = layoutOrMeta?.semanticById instanceof Map ? layoutOrMeta.semanticById : null;
				for (const { item, s, e } of unmatchedItems) {
					let groupKids = null;
					if (item.occurrenceKey && semanticById) for (const [gid, kids] of childrenByGroupId.entries()) {
						const sem = semanticById.get(gid);
						if (sem && sem.occurrenceKey === item.occurrenceKey) {
							groupKids = kids;
							break;
						}
					}
					if (!groupKids && item.placementId) {
						const directGid = `ctx::${activeSid}::${item.placementId}`;
						if (childrenByGroupId.has(directGid)) groupKids = childrenByGroupId.get(directGid);
						else if (childrenByOwnerPid.has(item.placementId)) groupKids = childrenByOwnerPid.get(item.placementId);
					}
					if (!groupKids && item.groupKey) {
						const domGid = `ctx::${activeSid}::dom_grp_${item.groupKey}`;
						if (childrenByGroupId.has(domGid)) groupKids = childrenByGroupId.get(domGid);
						else if (semanticById) for (const [gid, kids] of childrenByGroupId.entries()) {
							const sem = semanticById.get(gid);
							if (sem?.placement?.groupKey === item.groupKey || sem?.placement?.nodeId === item.groupKey) {
								groupKids = kids;
								break;
							}
						}
					}
					if (!groupKids || !groupKids.length) continue;
					if (groupKids.some((k) => fracMap.has(k.id))) continue;
					const isTB = layoutOrMeta?.direction === "tb";
					const sorted = groupKids.slice().sort((a, b) => isTB ? a.y - b.y : a.x - b.x);
					const gStart = isTB ? sorted[0].y - sorted[0].h / 2 : sorted[0].x - sorted[0].w / 2;
					const gEnd = isTB ? sorted[sorted.length - 1].y + sorted[sorted.length - 1].h / 2 : sorted[sorted.length - 1].x + sorted[sorted.length - 1].w / 2;
					const gSpan = Math.max(1, gEnd - gStart);
					const subStart = gStart + s * gSpan;
					const subEnd = gStart + e * gSpan;
					for (const k of sorted) {
						const ks = isTB ? k.y - k.h / 2 : k.x - k.w / 2;
						const ke = isTB ? k.y + k.h / 2 : k.x + k.w / 2;
						const kSpan = Math.max(.5, ke - ks);
						if (ke <= subStart + .001 || ks >= subEnd - .001) continue;
						const kfStart = Math.max(0, Math.min(1, (subStart - ks) / kSpan));
						const kfEnd = Math.max(kfStart, Math.min(1, (subEnd - ks) / kSpan));
						mergeFrac(k.id, kfStart, kfEnd);
					}
				}
			}
			return fracMap;
		}
		/**
		* Resolves ALL visible left-pane viewport descriptors into the set of corresponding layout node IDs
		* so the right-hand node tree reflects the true visible span, not a fake single dot!
		*/
		function resolveViewportVisibleNodeIds(visibleItems, layoutNodes, activeSid, layoutOrMeta = null) {
			return new Set(resolveViewportVisibleNodeFractions(visibleItems, layoutNodes, activeSid, layoutOrMeta).keys());
		}
		/**
		* Projects visible left-pane chat elements onto precision viewport cursor bands along the rail axis:
		* - ZERO rounded corners (`rx = 0`) and ZERO fake flow-axis padding (`padFlow = 0`) so spatial boundaries are 100% honest!
		* - Start boundary falls at `firstNode.start + startFrac * firstNode.span`,
		*   end boundary falls at `lastNode.start + endFrac * lastNode.span`,
		*   giving exact sub-element height-proportion precision even while scrolling inside a single tall message!
		* - Accepts either Map<nodeId, { startFrac, endFrac }> or legacy Set<nodeId>.
		*/
		function computeViewportHighlightBands(visibleNodeIdsOrMap, layoutNodes, direction = "lr") {
			if (!visibleNodeIdsOrMap || !Array.isArray(layoutNodes)) return [];
			const isMap = visibleNodeIdsOrMap instanceof Map;
			const visibleIds = isMap ? new Set(visibleNodeIdsOrMap.keys()) : visibleNodeIdsOrMap;
			if (!visibleIds || visibleIds.size === 0) return [];
			const getFrac = (id) => {
				if (!isMap) return {
					startFrac: 0,
					endFrac: 1
				};
				const f = visibleNodeIdsOrMap.get(id);
				if (!f) return {
					startFrac: 0,
					endFrac: 1
				};
				const s = Math.max(0, Math.min(1, Number(f.startFrac) || 0));
				return {
					startFrac: s,
					endFrac: Math.max(s, Math.min(1, Number.isFinite(Number(f.endFrac)) ? Number(f.endFrac) : 1))
				};
			};
			const isTB = direction === "tb";
			const mainLanes = /* @__PURE__ */ new Map();
			const frozenAllLanes = /* @__PURE__ */ new Map();
			const frozenVisibleLanes = /* @__PURE__ */ new Map();
			for (const n of layoutNodes) {
				if (n.kind !== "context" && n.kind !== "context-run" && n.kind !== "container-child") continue;
				const railCoord = isTB ? Math.round((n.railX ?? n.x) / 6) * 6 : Math.round((n.railY ?? n.y) / 6) * 6;
				const laneKey = `${n.sessionId || ""}::${n.isFrozen ? "frozen" : "main"}::${railCoord}`;
				if (n.isFrozen) {
					if (!frozenAllLanes.has(laneKey)) frozenAllLanes.set(laneKey, []);
					frozenAllLanes.get(laneKey).push(n);
					if (visibleIds.has(n.id)) {
						if (!frozenVisibleLanes.has(laneKey)) frozenVisibleLanes.set(laneKey, []);
						frozenVisibleLanes.get(laneKey).push(n);
					}
				} else {
					if (!mainLanes.has(laneKey)) mainLanes.set(laneKey, []);
					mainLanes.get(laneKey).push(n);
				}
			}
			const computeLaneCrossEnvelope = (allLaneItems) => {
				const primary = allLaneItems.filter((it) => !it.isOmitted);
				const pool = primary.length > 0 ? primary : allLaneItems;
				let minCross = Infinity;
				let maxCross = -Infinity;
				for (const item of pool) if (isTB) {
					minCross = Math.min(minCross, item.x - item.w / 2);
					maxCross = Math.max(maxCross, item.x + item.w / 2);
				} else {
					minCross = Math.min(minCross, item.y - item.h / 2);
					maxCross = Math.max(maxCross, item.y + item.h / 2);
				}
				return {
					minCross,
					maxCross
				};
			};
			const bands = [];
			const emitBand = (laneKey, idx, items, startFrac = 0, endFrac = 1, laneEnvelope = null) => {
				if (!items.length) return;
				const first = items[0];
				const last = items[items.length - 1];
				const sf = Math.max(0, Math.min(1, startFrac));
				const ef = Math.max(0, Math.min(1, endFrac));
				const env = laneEnvelope || computeLaneCrossEnvelope(items);
				const minCross = env.minCross;
				const maxCross = env.maxCross;
				const padCross = 3;
				if (isTB) {
					const firstStart = first.y - first.h / 2;
					const lastStart = last.y - last.h / 2;
					const flowStart = firstStart + sf * first.h;
					const rawFlowEnd = lastStart + ef * last.h;
					const flowEnd = Math.max(flowStart + 1, rawFlowEnd);
					bands.push({
						id: `vpband::${laneKey}::${idx}`,
						sessionId: first.sessionId || "",
						isFrozen: Boolean(first.isFrozen),
						direction: "tb",
						x: minCross - padCross,
						y: flowStart,
						w: Math.max(4, maxCross - minCross + 6),
						h: flowEnd - flowStart,
						count: items.length,
						startFrac: sf,
						endFrac: ef
					});
				} else {
					const firstStart = first.x - first.w / 2;
					const lastStart = last.x - last.w / 2;
					const flowStart = firstStart + sf * first.w;
					const rawFlowEnd = lastStart + ef * last.w;
					const flowEnd = Math.max(flowStart + 1, rawFlowEnd);
					bands.push({
						id: `vpband::${laneKey}::${idx}`,
						sessionId: first.sessionId || "",
						isFrozen: Boolean(first.isFrozen),
						direction: "lr",
						x: flowStart,
						y: minCross - padCross,
						w: flowEnd - flowStart,
						h: Math.max(4, maxCross - minCross + 6),
						count: items.length,
						startFrac: sf,
						endFrac: ef
					});
				}
			};
			for (const [laneKey, laneNodes] of mainLanes.entries()) {
				laneNodes.sort((a, b) => isTB ? a.y - b.y : a.x - b.x);
				let firstIdx = -1;
				let lastIdx = -1;
				for (let i = 0; i < laneNodes.length; i++) if (visibleIds.has(laneNodes[i].id)) {
					if (firstIdx === -1) firstIdx = i;
					lastIdx = i;
				}
				if (firstIdx === -1) continue;
				const laneEnv = computeLaneCrossEnvelope(laneNodes);
				const firstFrac = getFrac(laneNodes[firstIdx].id);
				const lastFrac = getFrac(laneNodes[lastIdx].id);
				emitBand(laneKey, 0, laneNodes.slice(firstIdx, lastIdx + 1), firstFrac.startFrac, lastFrac.endFrac, laneEnv);
			}
			const maxGap = 36;
			for (const [laneKey, list] of frozenVisibleLanes.entries()) {
				list.sort((a, b) => isTB ? a.y - b.y : a.x - b.x);
				const laneEnv = computeLaneCrossEnvelope(frozenAllLanes.get(laneKey) || list);
				let group = [list[0]];
				let bIdx = 0;
				for (let i = 1; i < list.length; i++) {
					const prev = list[i - 1];
					const cur = list[i];
					if ((isTB ? cur.y - cur.h / 2 - (prev.y + prev.h / 2) : cur.x - cur.w / 2 - (prev.x + prev.w / 2)) <= maxGap) group.push(cur);
					else {
						emitBand(laneKey, bIdx++, group, getFrac(group[0].id).startFrac, getFrac(group[group.length - 1].id).endFrac, laneEnv);
						group = [cur];
					}
				}
				emitBand(laneKey, bIdx, group, getFrac(group[0].id).startFrac, getFrac(group[group.length - 1].id).endFrac, laneEnv);
			}
			return bands;
		}
		/**
		* Pure camera-pan solver for auto-following the active session's viewport highlight band
		* when the user scrolls the left-pane chat.
		* - NEVER alters `cam.zoom` (only computes new `x` / `y` pan).
		* - Uses per-axis hysteresis safe zones so small in-zone scrolls keep the right canvas rock-steady;
		*   when the band approaches or exits the safe zone (or is completely off-screen), smoothly centers
		*   that axis into the safe zone center so subsequent scrolls enjoy generous quiet buffer.
		* - Returns `null` when no camera movement is needed.
		*/
		function computeViewportFollowCameraTarget({ bands = [], activeSessionId = "", cam = {
			x: 0,
			y: 0,
			zoom: 1
		}, canvasRect = {
			width: 0,
			height: 0
		}, direction = "lr", safeMarginRatio = .16, minSafeMarginPx = 28, maxSafeMarginPx = 88, forceCenter = false } = {}) {
			if (!Array.isArray(bands) || bands.length === 0) return null;
			const viewW = Number(canvasRect?.width) || 0;
			const viewH = Number(canvasRect?.height) || 0;
			if (viewW < 20 || viewH < 20) return null;
			const zoom = Number(cam?.zoom);
			if (!Number.isFinite(zoom) || zoom <= 0) return null;
			const curX = Number.isFinite(Number(cam?.x)) ? Number(cam.x) : 0;
			const curY = Number.isFinite(Number(cam?.y)) ? Number(cam.y) : 0;
			let selected = bands.filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y) && Number.isFinite(b.w) && Number.isFinite(b.h));
			if (!selected.length) return null;
			if (activeSessionId) {
				const sidMatched = selected.filter((b) => {
					if (b.sessionId) return b.sessionId === activeSessionId;
					if (typeof b.id === "string" && b.id.startsWith("vpband::")) return b.id.split("::")[1] === activeSessionId;
					return false;
				});
				if (sidMatched.length > 0) selected = sidMatched;
			}
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			for (const b of selected) {
				minX = Math.min(minX, b.x);
				minY = Math.min(minY, b.y);
				maxX = Math.max(maxX, b.x + Math.max(1, b.w));
				maxY = Math.max(maxY, b.y + Math.max(1, b.h));
			}
			if (!Number.isFinite(minX) || !Number.isFinite(minY)) return null;
			const bw = Math.max(1, maxX - minX);
			const bh = Math.max(1, maxY - minY);
			const bandCenterX = minX + bw / 2;
			const bandCenterY = minY + bh / 2;
			const marginX = Math.min(Math.floor(viewW * .32), Math.min(maxSafeMarginPx, Math.max(minSafeMarginPx, Math.round(viewW * safeMarginRatio))));
			const marginY = Math.min(Math.floor(viewH * .32), Math.min(maxSafeMarginPx, Math.max(minSafeMarginPx, Math.round(viewH * safeMarginRatio))));
			const bottomSafeMargin = Math.min(Math.floor(viewH * .34), Math.max(marginY, Math.min(52, Math.floor(viewH * .24))));
			const safeLeft = marginX;
			const safeRight = Math.max(safeLeft + 8, viewW - marginX);
			const safeTop = marginY;
			const safeBottom = Math.max(safeTop + 8, viewH - bottomSafeMargin);
			const solveAxis = (bandStartScene, bandSpanScene, bandCenterScene, camCoord, viewSpan, safeMin, safeMax) => {
				const screenMin = bandStartScene * zoom + camCoord;
				const screenMax = (bandStartScene + bandSpanScene) * zoom + camCoord;
				const screenSpan = screenMax - screenMin;
				const screenCenter = (screenMin + screenMax) / 2;
				const safeSpan = safeMax - safeMin;
				const idealCenter = (safeMin + safeMax) / 2;
				if (!forceCenter) {
					if (screenSpan <= safeSpan) {
						if (screenMin >= safeMin && screenMax <= safeMax) return {
							moved: false,
							coord: camCoord
						};
					} else {
						const centerSafeMin = Math.min(safeMin + 12, viewSpan * .32);
						const centerSafeMax = Math.max(safeMax - 12, viewSpan * .68);
						if (screenCenter >= centerSafeMin && screenCenter <= centerSafeMax) return {
							moved: false,
							coord: camCoord
						};
					}
				}
				const nextCoord = idealCenter - bandCenterScene * zoom;
				if (!forceCenter && Math.abs(nextCoord - camCoord) < 2) return {
					moved: false,
					coord: camCoord
				};
				return {
					moved: true,
					coord: nextCoord
				};
			};
			const resX = solveAxis(minX, bw, bandCenterX, curX, viewW, safeLeft, safeRight);
			const resY = solveAxis(minY, bh, bandCenterY, curY, viewH, safeTop, safeBottom);
			if (!resX.moved && !resY.moved) return null;
			if (!forceCenter && Math.abs(resX.coord - curX) < 2 && Math.abs(resY.coord - curY) < 2) return null;
			return {
				x: resX.coord,
				y: resY.coord,
				zoom,
				movedX: resX.moved,
				movedY: resY.moved,
				direction: direction === "tb" ? "tb" : "lr",
				targetBounds: {
					x: minX,
					y: minY,
					w: bw,
					h: bh
				}
			};
		}
		function escapeCssAttrValue(val) {
			return String(val || "").replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
		}
		function isElementEffectivelyHidden(el) {
			let cur = el;
			while (cur && cur.nodeType === 1) {
				if (cur.hidden) return true;
				if (cur.hasAttribute?.("hidden")) return true;
				if (cur.getAttribute?.("aria-hidden") === "true") return true;
				if (cur.hasAttribute?.("data-turn-process-hidden")) return true;
				cur = cur.parentElement;
			}
			return false;
		}
		function isNativeChatProcessPlacement(p) {
			if (!p) return false;
			const pid = resolvePlacementId(p);
			if (pid && !pid.startsWith("log_") && !pid.startsWith("dom_")) return false;
			return Boolean(isGroupPlacement(p) || p.isAutoGroup || p.semanticKind === "auto-group" || p.containerKind === "auto-group" || p.autoGroup?.kind === "turn-process");
		}
		function resolveNativeTurnAndGroup(p, fallbackEl = null) {
			if (typeof document === "undefined" || !p) return {
				turn: null,
				groupKey: "",
				groupEl: null,
				matchedByCallId: false
			};
			const pid = resolvePlacementId(p);
			let groupKey = "";
			let groupEl = null;
			let matchedByCallId = false;
			if (pid.startsWith("dom_grp_")) {
				groupKey = pid.slice(8);
				const exact = document.querySelector(`[data-chat-group-key="${escapeCssAttrValue(groupKey)}"]`);
				if (exact && !isInsideNodeTreePanel(exact)) groupEl = exact;
			}
			let turn = Number.isFinite(Number(p.turn)) && Number(p.turn) > 0 ? Number(p.turn) : Number.isFinite(Number(p.autoGroup?.turn)) && Number(p.autoGroup.turn) > 0 ? Number(p.autoGroup.turn) : null;
			if (!groupEl && fallbackEl && !isInsideNodeTreePanel(fallbackEl)) {
				if (fallbackEl.hasAttribute?.("data-chat-group-key")) {
					groupEl = fallbackEl;
					groupKey = fallbackEl.getAttribute("data-chat-group-key") || groupKey;
				}
				if (turn == null) {
					const th = fallbackEl.hasAttribute?.("data-chat-turn") ? fallbackEl : fallbackEl.closest?.("[data-chat-turn]");
					const tv = th ? Number(th.getAttribute("data-chat-turn")) : NaN;
					if (Number.isFinite(tv) && tv > 0) turn = tv;
				}
			}
			const kids = Array.isArray(p.containerChildren) ? p.containerChildren : [];
			for (const ch of kids) {
				const cid = ch?.nodeId ? String(ch.nodeId) : "";
				if (!cid || cid.startsWith("log_") || cid.startsWith("dom_") || cid.startsWith("tc_") || cid.startsWith("tr_")) continue;
				const callEl = document.querySelector(`[data-chat-call-id="${escapeCssAttrValue(cid)}"]`);
				if (callEl && !isInsideNodeTreePanel(callEl)) {
					matchedByCallId = true;
					const hostGrp = callEl.closest?.("[data-chat-group-key]");
					if (hostGrp && !isInsideNodeTreePanel(hostGrp) && !groupEl) {
						groupEl = hostGrp;
						groupKey = hostGrp.getAttribute("data-chat-group-key") || groupKey;
					}
					const hostTurn = callEl.closest?.("[data-chat-turn]");
					const tv = hostTurn ? Number(hostTurn.getAttribute("data-chat-turn")) : NaN;
					if (Number.isFinite(tv) && tv > 0) turn = tv;
					break;
				}
			}
			if (groupEl && turn == null) {
				const tv = Number(groupEl.getAttribute?.("data-chat-turn"));
				if (Number.isFinite(tv) && tv > 0) turn = tv;
			}
			return {
				turn,
				groupKey,
				groupEl,
				matchedByCallId
			};
		}
		function collectTurnProcessControls(turn, specificGroupEl = null) {
			if (typeof document === "undefined") return {
				outerButtons: [],
				collapsibleOuterBtn: null,
				outerExpanded: null,
				outerRow: null,
				groupEls: [],
				collapsibleGroupButtons: [],
				allGroupsFlatExpanded: false
			};
			const outerButtons = [];
			const seenBtns = /* @__PURE__ */ new Set();
			if (turn != null) {
				const sel = `[data-chat-turn="${turn}"][data-chat-flow-kind="turn-process"] button, button[data-turn-process="${turn}"]`;
				for (const b of document.querySelectorAll(sel)) {
					if (!b || isInsideNodeTreePanel(b) || seenBtns.has(b)) continue;
					seenBtns.add(b);
					outerButtons.push(b);
				}
			}
			const collapsibleOuterBtn = outerButtons.find((b) => {
				if (b.disabled || b.hasAttribute?.("disabled")) return false;
				const exp = b.getAttribute?.("aria-expanded");
				return exp === "true" || exp === "false";
			}) || null;
			let outerExpanded = null;
			if (collapsibleOuterBtn) outerExpanded = collapsibleOuterBtn.getAttribute("aria-expanded") === "true" || collapsibleOuterBtn.hasAttribute?.("data-open");
			else if (outerButtons.length > 0) {
				const b0 = outerButtons[0];
				if (b0.getAttribute?.("aria-expanded") === "true" || b0.hasAttribute?.("data-open")) outerExpanded = true;
			}
			const outerRow = (collapsibleOuterBtn || outerButtons[0])?.closest?.("[data-chat-flow-kind=\"turn-process\"], [data-chat-turn]") || null;
			let groupEls = [];
			if (specificGroupEl && !isInsideNodeTreePanel(specificGroupEl)) groupEls = [specificGroupEl];
			else if (turn != null) groupEls = [...document.querySelectorAll(`[data-chat-turn="${turn}"][data-chat-group-key]`)].filter((el) => !isInsideNodeTreePanel(el));
			const collapsibleGroupButtons = [];
			let flatExpandedCount = 0;
			for (const gEl of groupEls) {
				if (gEl.hasAttribute?.("data-group-expanded-mode")) {
					flatExpandedCount += 1;
					continue;
				}
				const btn = gEl.querySelector?.("button[data-process-activity][aria-expanded], button[aria-expanded]");
				if (!btn || isInsideNodeTreePanel(btn) || btn.disabled || btn.hasAttribute?.("disabled")) continue;
				if (btn.closest?.("[data-step-process-body]")) continue;
				collapsibleGroupButtons.push(btn);
			}
			const allGroupsFlatExpanded = groupEls.length > 0 && flatExpandedCount === groupEls.length && collapsibleGroupButtons.length === 0;
			return {
				outerButtons,
				collapsibleOuterBtn,
				outerExpanded,
				outerRow,
				groupEls,
				collapsibleGroupButtons,
				allGroupsFlatExpanded
			};
		}
		function readNativeProcessExpandedState(p, fallbackEl = null) {
			const resolved = resolveNativeTurnAndGroup(p, fallbackEl);
			const isSpecificGroup = Boolean(resolved.groupKey && resolved.groupEl && resolvePlacementId(p).startsWith("dom_grp_"));
			const ctrl = collectTurnProcessControls(resolved.turn, isSpecificGroup ? resolved.groupEl : null);
			if (!ctrl.outerButtons.length && !ctrl.groupEls.length) return {
				found: false,
				expanded: null,
				controllable: false,
				targetEl: fallbackEl || null,
				resolved,
				ctrl
			};
			if (ctrl.collapsibleOuterBtn && ctrl.outerExpanded === false) return {
				found: true,
				expanded: false,
				controllable: true,
				targetEl: ctrl.outerRow || ctrl.collapsibleOuterBtn,
				resolved,
				ctrl
			};
			if (isSpecificGroup) {
				if (ctrl.collapsibleGroupButtons.length > 0) return {
					found: true,
					expanded: ctrl.collapsibleGroupButtons.some((b) => b.getAttribute("aria-expanded") === "true"),
					controllable: true,
					targetEl: resolved.groupEl,
					resolved,
					ctrl
				};
				if (ctrl.allGroupsFlatExpanded) return {
					found: true,
					expanded: true,
					controllable: Boolean(ctrl.collapsibleOuterBtn),
					targetEl: resolved.groupEl,
					resolved,
					ctrl
				};
			}
			if (ctrl.collapsibleOuterBtn) return {
				found: true,
				expanded: true,
				controllable: true,
				targetEl: ctrl.outerRow || ctrl.groupEls[0] || ctrl.collapsibleOuterBtn,
				resolved,
				ctrl
			};
			if (ctrl.collapsibleGroupButtons.length > 0) return {
				found: true,
				expanded: ctrl.collapsibleGroupButtons.some((b) => b.getAttribute("aria-expanded") === "true"),
				controllable: true,
				targetEl: ctrl.groupEls[0] || ctrl.collapsibleGroupButtons[0],
				resolved,
				ctrl
			};
			if (ctrl.allGroupsFlatExpanded || ctrl.outerExpanded === true) return {
				found: true,
				expanded: true,
				controllable: false,
				targetEl: ctrl.groupEls[0] || ctrl.outerRow || fallbackEl,
				resolved,
				ctrl
			};
			return {
				found: true,
				expanded: null,
				controllable: false,
				targetEl: ctrl.outerRow || ctrl.groupEls[0] || fallbackEl,
				resolved,
				ctrl
			};
		}
		function setNativeProcessExpandedState(p, wantExpanded, fallbackEl = null) {
			const state = readNativeProcessExpandedState(p, fallbackEl);
			if (!state.found) return {
				found: false,
				changed: false,
				controllable: false,
				actualExpanded: null,
				needsSecondPass: false
			};
			const { ctrl, resolved } = state;
			const isSpecificGroup = Boolean(resolved.groupKey && resolved.groupEl && resolvePlacementId(p).startsWith("dom_grp_"));
			let changed = false;
			let needsSecondPass = false;
			if (wantExpanded) {
				if (ctrl.collapsibleOuterBtn && ctrl.outerExpanded === false) {
					ctrl.collapsibleOuterBtn.click();
					changed = true;
					needsSecondPass = true;
				}
				for (const btn of ctrl.collapsibleGroupButtons) if (btn.getAttribute("aria-expanded") !== "true") {
					btn.click();
					changed = true;
				}
			} else if (!isSpecificGroup && ctrl.collapsibleOuterBtn && ctrl.outerExpanded === true) {
				ctrl.collapsibleOuterBtn.click();
				changed = true;
			} else if (ctrl.collapsibleGroupButtons.length > 0) {
				for (const btn of ctrl.collapsibleGroupButtons) if (btn.getAttribute("aria-expanded") === "true") {
					btn.click();
					changed = true;
				}
			} else if (isSpecificGroup && ctrl.collapsibleOuterBtn && ctrl.outerExpanded === true) {
				ctrl.collapsibleOuterBtn.click();
				changed = true;
			}
			const after = readNativeProcessExpandedState(p, fallbackEl);
			return {
				found: true,
				changed,
				controllable: state.controllable,
				actualExpanded: after.expanded,
				needsSecondPass
			};
		}
		function findChatDomTargetForPlacement(p) {
			if (typeof document === "undefined" || !p) return null;
			const pid = resolvePlacementId(p);
			if (pid && !pid.startsWith("log_") && !pid.startsWith("dom_") && !pid.startsWith("live_")) {
				const el = document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"]`);
				if (el && !isInsideNodeTreePanel(el)) return el;
			}
			if (p.chatNodeKey) {
				const escKey = escapeCssAttrValue(p.chatNodeKey);
				const liveEl = document.querySelector(`[data-chat-node-key="${escKey}"]`);
				if (liveEl && !isInsideNodeTreePanel(liveEl) && !isElementEffectivelyHidden(liveEl)) return liveEl;
			}
			if (pid.startsWith("dom_grp_")) {
				const gk = pid.slice(8);
				const grpEl = document.querySelector(`[data-chat-group-key="${escapeCssAttrValue(gk)}"]`);
				if (grpEl && !isInsideNodeTreePanel(grpEl)) {
					if (!isElementEffectivelyHidden(grpEl)) return grpEl;
					const tv = Number(grpEl.getAttribute("data-chat-turn"));
					if (Number.isFinite(tv) && tv > 0) {
						const outer = document.querySelector(`[data-chat-turn="${tv}"][data-chat-flow-kind="turn-process"]`);
						if (outer && !isInsideNodeTreePanel(outer)) return outer;
					}
					return grpEl;
				}
			}
			if (p.nodeId && !String(p.nodeId).startsWith("n_log_") && !String(p.nodeId).startsWith("log_") && !String(p.nodeId).startsWith("dom_")) {
				const escId = escapeCssAttrValue(p.nodeId);
				const el = document.querySelector(`[data-context-node="${escId}"], [data-chat-message-id="${escId}"], [data-message-id="${escId}"], [data-chat-node-key="${escId}"]`);
				if (el && !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el)) return el;
			}
			if (p.messageId && !String(p.messageId).startsWith("log_") && !String(p.messageId).startsWith("dom_")) {
				const escMid = escapeCssAttrValue(p.messageId);
				const el = document.querySelector(`[data-chat-message-id="${escMid}"], [data-message-id="${escMid}"], [data-chat-node-key="${escMid}"]`);
				if (el && !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el)) return el;
			}
			const wantUser = p.kind === "user";
			const wantGroup = isGroupPlacement(p) || isCompressionPlacement(p);
			const turn = Number.isFinite(Number(p.turn)) && Number(p.turn) > 0 ? Number(p.turn) : Number.isFinite(Number(p.autoGroup?.turn)) ? Number(p.autoGroup.turn) : null;
			const ensureScrollableVisible = (el) => {
				if (!el || !isElementEffectivelyHidden(el)) return el;
				const tv = Number(el.getAttribute?.("data-chat-turn") || el.closest?.("[data-chat-turn]")?.getAttribute?.("data-chat-turn"));
				if (Number.isFinite(tv) && tv > 0) {
					const outer = document.querySelector(`[data-chat-turn="${tv}"][data-chat-flow-kind="turn-process"]`);
					if (outer && !isInsideNodeTreePanel(outer) && !isElementEffectivelyHidden(outer)) return outer;
				}
				return el;
			};
			if (wantGroup && isNativeChatProcessPlacement(p)) {
				const resolved = resolveNativeTurnAndGroup(p);
				const ctrl = collectTurnProcessControls(resolved.turn, resolved.groupEl);
				if (ctrl.outerRow && (ctrl.outerExpanded === false || !ctrl.groupEls.length || isElementEffectivelyHidden(ctrl.groupEls[0]))) return ctrl.outerRow;
				if (resolved.groupEl && !isElementEffectivelyHidden(resolved.groupEl)) return resolved.groupEl;
				if (ctrl.groupEls.length > 0) {
					const vis = ctrl.groupEls.find((el) => !isElementEffectivelyHidden(el));
					if (vis) return vis;
				}
				if (ctrl.outerRow) return ctrl.outerRow;
				if (ctrl.groupEls[0]) return ensureScrollableVisible(ctrl.groupEls[0]);
			}
			const normProbe = normalizeMatchText(p.summary || p.title || "", 28);
			if (!wantGroup && normProbe.length >= 6) {
				const anchors = queryChatAnchorElements();
				const scored = [];
				for (const el of anchors) {
					const k = inferDomElementKind(el);
					if (wantUser && k !== "user") continue;
					if (!wantUser && (k === "user" || k === "auto-group")) continue;
					const elNorm = normalizeMatchText(el.innerText || el.textContent || "", 120);
					if (!elNorm) continue;
					const directHit = elNorm.includes(normProbe);
					const reverseHit = elNorm === normProbe || elNorm.length >= 16 && normProbe.includes(elNorm.slice(0, 22));
					if (!directHit && !reverseHit) continue;
					const th = el.hasAttribute?.("data-chat-turn") ? el : el.closest?.("[data-chat-turn]");
					const tv = th ? Number(th.getAttribute("data-chat-turn")) : NaN;
					if (turn != null && Number.isFinite(tv) && Math.abs(tv - turn) > 2) {
						if (!directHit && elNorm !== normProbe) continue;
						if (normProbe.length < 14 && elNorm !== normProbe) continue;
					}
					let score = directHit ? 110 : 95;
					if (turn != null && Number.isFinite(tv)) score += Math.max(0, 30 - Math.abs(tv - turn) * 6);
					scored.push({
						el,
						score
					});
				}
				if (scored.length > 0) {
					scored.sort((a, b) => b.score - a.score);
					return ensureScrollableVisible(scored[0].el);
				}
			}
			if (turn != null) {
				if (wantUser) {
					const directUsers = [...document.querySelectorAll(`[data-chat-turn="${turn}"][data-chat-flow-kind="user"], [data-chat-turn="${turn}"][data-chat-flow-kind="steering"]`)].filter((el) => !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el));
					if (directUsers.length === 1) return directUsers[0];
					if (directUsers.length > 1) return directUsers[Math.max(0, Math.min(directUsers.length - 1, (Number(p.step) || 1) - 1))];
				} else if (wantGroup) {
					const directTurnProc = document.querySelector(`[data-chat-turn="${turn}"][data-chat-flow-kind="turn-process"]`);
					if (directTurnProc && !isInsideNodeTreePanel(directTurnProc) && !isElementEffectivelyHidden(directTurnProc)) return directTurnProc;
					const directGrp = document.querySelector(`[data-chat-turn="${turn}"][data-chat-group-key]`);
					if (directGrp && !isInsideNodeTreePanel(directGrp)) return ensureScrollableVisible(directGrp);
					if (directTurnProc && !isInsideNodeTreePanel(directTurnProc)) return directTurnProc;
				} else {
					const directResps = [...document.querySelectorAll(`[data-chat-turn="${turn}"][data-chat-group-part="response"], [data-chat-turn="${turn}"][data-chat-flow-kind="assistant-step"]:not([data-turn-process-hidden])`)].filter((el) => !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el));
					if (directResps.length === 1) return directResps[0];
					if (directResps.length > 1) return directResps[Math.max(0, Math.min(directResps.length - 1, (Number(p.step) || directResps.length) - 1))];
				}
				const turnEls = [...document.querySelectorAll(`[data-chat-turn="${turn}"]`)].filter((el) => !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el));
				if (turnEls.length === 1) return turnEls[0];
				if (turnEls.length > 1) {
					const wantKind = wantUser ? "user" : wantGroup ? "auto-group" : "assistant";
					const exact = turnEls.find((el) => inferDomElementKind(el) === wantKind);
					if (exact) return exact;
					if (wantUser) return turnEls[0];
					if (!wantGroup) return turnEls[turnEls.length - 1];
					return turnEls[0];
				}
			}
			if (normProbe.length >= 6) {
				const hit = [...document.querySelectorAll("[data-message-bubble], [data-message-role], [data-chat-turn], [data-placement-id]")].filter((el) => !isInsideNodeTreePanel(el) && !isElementEffectivelyHidden(el)).find((el) => normalizeMatchText(el.textContent || "", 120).includes(normProbe));
				if (hit) return ensureScrollableVisible(hit);
			}
			return null;
		}
		function isFrozenToggleButton(btn) {
			if (!btn) return false;
			const cls = String(btn.className || "");
			if (/frozenToggle/i.test(cls)) return true;
			const txt = String(btn.textContent || "");
			return /项已压缩|已压缩/.test(txt);
		}
		function findContainerToggleButton(blockEl, isCompression) {
			if (!blockEl || typeof blockEl.querySelectorAll !== "function") return null;
			const ownBlock = blockEl.hasAttribute?.("data-context-block") ? blockEl : blockEl.querySelector?.("[data-context-block]") || blockEl;
			const buttons = [...blockEl.querySelectorAll("button[aria-expanded], [data-process-activity][aria-expanded], button[data-turn-process]")].filter((b) => !isInsideNodeTreePanel(b));
			if (isCompression) {
				for (const b of buttons) {
					if (!isFrozenToggleButton(b)) continue;
					const hostBlock = b.closest?.("[data-context-block]");
					if (!hostBlock || hostBlock === ownBlock || hostBlock === blockEl) return b;
				}
				return buttons.find((b) => isFrozenToggleButton(b)) || null;
			}
			const turnProcBtn = buttons.find((b) => b.hasAttribute?.("data-turn-process") && !b.disabled && !b.hasAttribute?.("disabled"));
			if (turnProcBtn) return turnProcBtn;
			for (const b of buttons) {
				if (isFrozenToggleButton(b)) continue;
				if (b.disabled || b.hasAttribute?.("disabled")) continue;
				if (b.closest?.("[data-step-process-body]")) continue;
				const cls = String(b.className || "");
				if (/toolbarTrigger|handleBtn|menuBtn/i.test(cls)) continue;
				const label = String(b.getAttribute?.("aria-label") || "");
				if (/上下文视图控制|操作|菜单/.test(label)) continue;
				const hostBlock = b.closest?.("[data-context-block]");
				if (!hostBlock || hostBlock === ownBlock || hostBlock === blockEl) return b;
			}
			if (!blockEl.hasAttribute?.("data-group-expanded-mode")) {
				const procAct = blockEl.querySelector?.("[data-process-activity]");
				if (procAct && !isInsideNodeTreePanel(procAct) && !procAct.closest?.("[data-step-process-body]")) return procAct;
			}
			return null;
		}
		function readChatContainerExpanded(blockEl, isCompression) {
			if (!blockEl) return null;
			if (!isCompression && blockEl.hasAttribute?.("data-group-expanded-mode")) return true;
			const btn = findContainerToggleButton(blockEl, isCompression);
			if (!btn || typeof btn.getAttribute !== "function") return null;
			const exp = btn.getAttribute("aria-expanded");
			if (exp === "true") return true;
			if (exp === "false") return false;
			if (btn.hasAttribute?.("data-open")) return true;
			return null;
		}
		function setChatContainerExpanded(blockEl, isCompression, wantExpanded) {
			const btn = findContainerToggleButton(blockEl, isCompression);
			if (!btn || typeof btn.click !== "function") return false;
			if (readChatContainerExpanded(blockEl, isCompression) === wantExpanded) return false;
			btn.click();
			return true;
		}
		function findNestedBlockDom(ownerEl, slotPath = [], item = null) {
			if (!ownerEl || typeof ownerEl.querySelectorAll !== "function") return null;
			if (item?.nodeId) {
				const cidEsc = escapeCssAttrValue(item.nodeId);
				const byCallInOwner = ownerEl.querySelector(`[data-chat-call-id="${cidEsc}"]`);
				if (byCallInOwner && !isInsideNodeTreePanel(byCallInOwner)) return byCallInOwner;
				if (typeof document !== "undefined") {
					const byCallDoc = document.querySelector(`[data-chat-call-id="${cidEsc}"]`);
					if (byCallDoc && !isInsideNodeTreePanel(byCallDoc)) return byCallDoc;
				}
			}
			const blocks = [...ownerEl.querySelectorAll("[data-context-block]")].filter((b) => !isInsideNodeTreePanel(b));
			if (Array.isArray(slotPath) && slotPath.length > 0 && blocks.length > 0) {
				const tailSuffixes = [
					slotPath.map((s) => `c:${s}`).join("/"),
					slotPath.join("/"),
					`c:${slotPath[slotPath.length - 1]}`,
					`/${slotPath[slotPath.length - 1]}`
				];
				for (const suf of tailSuffixes) {
					const hit = blocks.find((b) => {
						const k = String(b.getAttribute("data-context-block") || "");
						return k === suf || k.endsWith("/" + suf) || k.endsWith(suf);
					});
					if (hit) return hit;
				}
			}
			if (item?.nodeId) {
				const byNode = ownerEl.querySelector(`[data-context-node="${escapeCssAttrValue(item.nodeId)}"]`);
				if (byNode && !isInsideNodeTreePanel(byNode)) return byNode;
			}
			const snippet = String(item?.summary || item?.title || "").replace(/^Turn\s+\d+\s*[·:：]?\s*/i, "").trim().slice(0, 26);
			if (snippet.length >= 4) {
				let candidates = blocks.length > 0 ? blocks : [...ownerEl.querySelectorAll("[data-chat-call-id], [data-chat-node-key], [data-chat-group-part], [data-variant=\"think\"]")];
				if (!candidates.length && typeof document !== "undefined") {
					const turnAttr = ownerEl.getAttribute?.("data-chat-turn");
					if (turnAttr) candidates = [...document.querySelectorAll(`[data-chat-turn="${escapeCssAttrValue(turnAttr)}"] [data-chat-call-id], [data-chat-turn="${escapeCssAttrValue(turnAttr)}"][data-chat-node-key]`)].filter((el) => !isInsideNodeTreePanel(el));
				}
				const hit = candidates.find((el) => String(el.textContent || "").includes(snippet));
				if (hit) return hit;
			}
			return null;
		}
		function isChatElementInViewport(el, bounds = null) {
			if (!el || isInsideNodeTreePanel(el) || isElementEffectivelyHidden(el)) return false;
			if (typeof el.getBoundingClientRect !== "function") return false;
			const rect = el.getBoundingClientRect();
			if (!rect || !Number.isFinite(rect.height) || rect.height <= 0) return false;
			const vb = bounds || getChatViewportBounds([el]);
			const fr = computeElementViewportFractions(rect, vb.viewTop, vb.viewBottom);
			return Boolean(fr.visible);
		}
		function computeSmartScrollTop({ scrollerScrollTop = 0, scrollerScrollHeight = 0, scrollerClientHeight = 0, elTop = 0, elHeight = 0, viewTop = 0, viewBottom = 600, align = "auto" } = {}) {
			const visibleH = Math.max(40, viewBottom - viewTop);
			const maxScrollTop = Number.isFinite(scrollerScrollHeight) && Number.isFinite(scrollerClientHeight) && scrollerScrollHeight > 0 ? Math.max(0, scrollerScrollHeight - scrollerClientHeight) : Infinity;
			const isTall = elHeight > visibleH * .52;
			let targetVisualTop;
			if (align === "start" || isTall) targetVisualTop = viewTop + Math.min(36, Math.round(visibleH * .09));
			else targetVisualTop = viewTop + Math.max(16, Math.min(visibleH - elHeight - 16, Math.round((visibleH - elHeight) * .36)));
			const rawNext = scrollerScrollTop + (elTop - targetVisualTop);
			return Math.max(0, Math.min(maxScrollTop, Math.round(rawNext)));
		}
		function captureToggleScrollAnchor(findTargetEl) {
			if (typeof document === "undefined" || typeof findTargetEl !== "function") return () => {};
			const beforeEl = findTargetEl();
			const beforeBounds = getChatViewportBounds(beforeEl ? [beforeEl] : []);
			const initialScroller = beforeBounds.scroller || null;
			const beforeRect = beforeEl && typeof beforeEl.getBoundingClientRect === "function" ? beforeEl.getBoundingClientRect() : null;
			const hasBeforeRect = Boolean(beforeRect && Number.isFinite(beforeRect.height) && beforeRect.height > 0);
			const visibleHBefore = Math.max(40, beforeBounds.viewBottom - beforeBounds.viewTop);
			const beforeHeaderInView = Boolean(hasBeforeRect && beforeRect.top >= beforeBounds.viewTop - 4 && beforeRect.top <= beforeBounds.viewBottom - 12);
			const anchorOffsetFromViewTop = beforeHeaderInView ? Math.max(0, beforeRect.top - beforeBounds.viewTop) : Math.min(36, Math.round(visibleHBefore * .09));
			let cancelled = false;
			const timers = [];
			let rafId = 0;
			const cleanupListeners = () => {
				if (typeof window !== "undefined") {
					window.removeEventListener("wheel", onUserInteract, true);
					window.removeEventListener("touchstart", onUserInteract, true);
					window.removeEventListener("pointerdown", onUserInteract, true);
				}
			};
			const cancelAll = () => {
				cancelled = true;
				for (const t of timers) clearTimeout(t);
				timers.length = 0;
				if (rafId && typeof cancelAnimationFrame === "function") {
					cancelAnimationFrame(rafId);
					rafId = 0;
				}
				cleanupListeners();
			};
			const onUserInteract = () => cancelAll();
			const stabilizeOnce = () => {
				if (cancelled) return;
				const afterEl = findTargetEl() || beforeEl;
				if (!afterEl || typeof afterEl.getBoundingClientRect !== "function") return;
				const afterBounds = getChatViewportBounds([afterEl]);
				const activeScroller = afterBounds.scroller || initialScroller;
				if (!activeScroller) return;
				const afterRect = afterEl.getBoundingClientRect();
				if (!afterRect || !Number.isFinite(afterRect.height) || afterRect.height <= 0) return;
				const visibleH = Math.max(40, afterBounds.viewBottom - afterBounds.viewTop);
				const maxScrollTop = Number.isFinite(activeScroller.scrollHeight) && Number.isFinite(activeScroller.clientHeight) && activeScroller.scrollHeight > 0 ? Math.max(0, activeScroller.scrollHeight - activeScroller.clientHeight) : Infinity;
				const minHeaderClearance = Math.min(36, Math.max(16, afterRect.height));
				const headerVisibleNow = afterRect.top >= afterBounds.viewTop - 2 && afterRect.top <= afterBounds.viewBottom - minHeaderClearance;
				const targetVisualTop = afterBounds.viewTop + Math.max(12, Math.min(visibleH - Math.min(44, Math.max(24, afterRect.height)), anchorOffsetFromViewTop));
				const drift = afterRect.top - targetVisualTop;
				if (!headerVisibleNow || beforeHeaderInView && Math.abs(drift) > 24) {
					const nextTop = Math.max(0, Math.min(maxScrollTop, Math.round((activeScroller.scrollTop || 0) + drift)));
					if (Math.abs(nextTop - (activeScroller.scrollTop || 0)) >= 2) activeScroller.scrollTop = nextTop;
				}
			};
			return function commitAnchor() {
				if (typeof window !== "undefined") {
					window.addEventListener("wheel", onUserInteract, {
						capture: true,
						passive: true
					});
					window.addEventListener("touchstart", onUserInteract, {
						capture: true,
						passive: true
					});
					window.addEventListener("pointerdown", onUserInteract, {
						capture: true,
						passive: true
					});
				}
				stabilizeOnce();
				if (typeof requestAnimationFrame === "function") rafId = requestAnimationFrame(() => {
					rafId = 0;
					stabilizeOnce();
				});
				timers.push(setTimeout(stabilizeOnce, 95));
				timers.push(setTimeout(() => {
					stabilizeOnce();
					cleanupListeners();
				}, 230));
			};
		}
		function isNodeInChatViewport(node, { activeSid = "", viewportVisibleNodeIds = null, layout = null } = {}) {
			if (!node) return false;
			if (node.sessionId && activeSid && node.sessionId !== activeSid) return false;
			if (node.isOnBranchPath === false) return false;
			if (typeof document !== "undefined") {
				const bounds = getChatViewportBounds();
				if (node.kind === "context" && node.placement) {
					const p = node.placement;
					const pid = resolvePlacementId(p);
					if (Boolean(pid && !pid.startsWith("dom_") && !pid.startsWith("log_"))) {
						const el = document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"]:not([data-window-placeholder])`);
						if (!el || isInsideNodeTreePanel(el)) return false;
						const r = el.getBoundingClientRect?.();
						if (r && Number.isFinite(r.height) && r.height > 0) return isChatElementInViewport(el, bounds);
					} else if (!node.isCompression && isNativeChatProcessPlacement(p)) {
						const resolved = resolveNativeTurnAndGroup(p);
						const ctrl = collectTurnProcessControls(resolved.turn, resolved.groupEl);
						const rawCandidates = [
							ctrl.outerRow,
							resolved.groupEl,
							...ctrl.groupEls
						];
						if (resolved.turn != null) {
							const turnCalls = document.querySelectorAll(`[data-chat-turn="${resolved.turn}"][data-chat-call-id], [data-chat-turn="${resolved.turn}"] [data-chat-call-id]`);
							for (const tc of turnCalls) rawCandidates.push(tc);
						}
						const seen = /* @__PURE__ */ new Set();
						const candidates = [];
						for (const c of rawCandidates) {
							if (!c || seen.has(c) || isInsideNodeTreePanel(c) || isElementEffectivelyHidden(c)) continue;
							seen.add(c);
							candidates.push(c);
						}
						if (!candidates.length) return false;
						const measurable = candidates.filter((c) => {
							const r = c.getBoundingClientRect?.();
							return r && Number.isFinite(r.height) && r.height > 0;
						});
						if (measurable.length > 0) return measurable.some((c) => isChatElementInViewport(c, bounds));
					} else {
						const el = findChatDomTargetForPlacement(p);
						if (!el) return false;
						const r = el.getBoundingClientRect?.();
						if (r && Number.isFinite(r.height) && r.height > 0) return isChatElementInViewport(el, bounds);
					}
				} else if (node.kind === "container-child" && node.ownerPlacement) {
					const ownerP = node.ownerPlacement;
					const ownerPid = resolvePlacementId(ownerP);
					const ownerEl = Boolean(ownerPid && !ownerPid.startsWith("dom_") && !ownerPid.startsWith("log_")) ? document.querySelector(`[data-placement-id="${escapeCssAttrValue(ownerPid)}"]:not([data-window-placeholder])`) : findChatDomTargetForPlacement(ownerP);
					if (!ownerEl || isInsideNodeTreePanel(ownerEl)) return false;
					const childEl = findNestedBlockDom(ownerEl, node.slotPath, node.item);
					if (!childEl || isInsideNodeTreePanel(childEl) || isElementEffectivelyHidden(childEl)) return false;
					const r = childEl.getBoundingClientRect?.();
					if (r && Number.isFinite(r.height) && r.height > 0) return isChatElementInViewport(childEl, bounds);
				}
			}
			if (viewportVisibleNodeIds && viewportVisibleNodeIds.has(node.id)) return true;
			if (viewportVisibleNodeIds && node.isGroup && node.isExpanded) {
				const grpGeom = layout?.geometryIndex?.byGroupId?.get(node.id);
				if (grpGeom && Array.isArray(grpGeom.visibleAtomIds)) return grpGeom.visibleAtomIds.some((aid) => viewportVisibleNodeIds.has(aid));
			}
			return false;
		}
		function flashAndScrollChatElement(el, opts = {}) {
			if (!el) return false;
			const align = opts.align || "auto";
			const behavior = opts.behavior || "smooth";
			let scrolledViaContainer = false;
			try {
				const bounds = getChatViewportBounds([el]);
				const scroller = bounds.scroller;
				const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
				if (scroller && rect && Number.isFinite(rect.height) && rect.height > 0 && (scroller.scrollHeight || 0) > (scroller.clientHeight || 0)) {
					const nextTop = computeSmartScrollTop({
						scrollerScrollTop: scroller.scrollTop || 0,
						scrollerScrollHeight: scroller.scrollHeight || 0,
						scrollerClientHeight: scroller.clientHeight || 0,
						elTop: rect.top,
						elHeight: rect.height,
						viewTop: bounds.viewTop,
						viewBottom: bounds.viewBottom,
						align
					});
					if (typeof scroller.scrollTo === "function") scroller.scrollTo({
						top: nextTop,
						behavior
					});
					else scroller.scrollTop = nextTop;
					scrolledViaContainer = true;
				}
			} catch {}
			if (!scrolledViaContainer) try {
				const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
				const vh = typeof window !== "undefined" ? window.innerHeight : 760;
				const isTall = Boolean(rect && Number.isFinite(rect.height) && rect.height > vh * .52);
				const block = align === "start" || isTall ? "start" : "nearest";
				el.scrollIntoView({
					behavior,
					block
				});
			} catch {
				try {
					el.scrollIntoView(true);
				} catch {}
			}
			try {
				el.classList.remove("nt-chat-jump-flash");
				el.offsetWidth;
				el.classList.add("nt-chat-jump-flash");
				setTimeout(() => {
					try {
						el.classList.remove("nt-chat-jump-flash");
					} catch {}
				}, 1250);
			} catch {}
			return true;
		}
		function isRealContextOsPlacementId(pid) {
			const s = String(pid || "");
			return Boolean(s && !s.startsWith("dom_") && !s.startsWith("log_"));
		}
		function findMountedChatTargetForPlacement(p, opts = {}) {
			if (typeof document === "undefined" || !p) return null;
			const excludeEl = opts.excludeEl || null;
			const pid = resolvePlacementId(p);
			if (isRealContextOsPlacementId(pid)) {
				const el = document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"]:not([data-window-placeholder])`);
				if (el && el !== excludeEl && !isInsideNodeTreePanel(el)) return el;
				if (!Boolean(document.querySelector("[data-placement-id]"))) {
					const fallback = findChatDomTargetForPlacement(p);
					if (fallback && fallback !== excludeEl && !isInsideNodeTreePanel(fallback) && !fallback.hasAttribute?.("data-window-placeholder")) return fallback;
				}
				return null;
			}
			const el = findChatDomTargetForPlacement(p);
			if (el && el !== excludeEl && !isInsideNodeTreePanel(el) && !el.hasAttribute?.("data-window-placeholder")) return el;
			return null;
		}
		function findPlaceholderChatTargetForPlacement(p) {
			if (typeof document === "undefined" || !p) return null;
			const pid = resolvePlacementId(p);
			if (!isRealContextOsPlacementId(pid)) return null;
			const el = document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"][data-window-placeholder]`);
			if (el && !isInsideNodeTreePanel(el)) return el;
			return null;
		}
		function captureChatFlowDomSignature() {
			if (typeof document === "undefined") return {
				anchorCount: 0,
				firstKey: "",
				firstTurn: null
			};
			const anchors = queryChatAnchorElements();
			const first = anchors[0] || null;
			let firstKey = "";
			let firstTurn = null;
			if (first && typeof first.getAttribute === "function") {
				firstKey = first.getAttribute("data-placement-id") || first.getAttribute("data-chat-anchor-key") || first.getAttribute("data-chat-flow-key") || first.getAttribute("data-chat-group-key") || first.getAttribute("data-chat-node-key") || normalizeMatchText(first.textContent || "", 32);
				const rawTurn = first.getAttribute("data-chat-turn") || first.closest?.("[data-chat-turn]")?.getAttribute?.("data-chat-turn");
				const tv = Number(rawTurn);
				if (Number.isFinite(tv)) firstTurn = tv;
			}
			return {
				anchorCount: anchors.length,
				firstKey,
				firstTurn
			};
		}
		function readNativeHistoryLoadState() {
			if (typeof document === "undefined") return {
				present: false,
				status: "",
				button: null,
				hasMore: false,
				loading: false,
				error: false
			};
			const container = [...document.querySelectorAll("[data-chat-history]")].filter((el) => !isInsideNodeTreePanel(el))[0] || null;
			if (!container) return {
				present: false,
				status: "",
				button: null,
				hasMore: false,
				loading: false,
				error: false
			};
			const status = String(container.getAttribute("data-chat-history") || "");
			const button = container.querySelector("button");
			return {
				present: true,
				status,
				button,
				hasMore: Boolean(button && !button.disabled && !button.hasAttribute("disabled")),
				loading: status === "loading" || button?.getAttribute?.("aria-busy") === "true",
				error: status === "error"
			};
		}
		const JUMP_SCROLL_ABORT_KEYS = /* @__PURE__ */ new Set([
			"ArrowUp",
			"ArrowDown",
			"PageUp",
			"PageDown",
			"Home",
			"End",
			" "
		]);
		function isEditableTarget(target) {
			if (!target || target.nodeType !== 1) return false;
			const tag = String(target.tagName || "").toUpperCase();
			if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
			return Boolean(target.isContentEditable);
		}
		function isUserScrollAbortEvent(event) {
			if (!event) return false;
			const target = event.target || null;
			if (target && isInsideNodeTreePanel(target)) return false;
			if (event.type === "keydown") {
				if (isEditableTarget(target)) return false;
				return JUMP_SCROLL_ABORT_KEYS.has(event.key);
			}
			return true;
		}
		function createJumpCoordinator() {
			let seq = 0;
			let activeToken = null;
			const cancelToken = (token, reason = "cancelled") => {
				if (!token || token.cancelled || token.finished) return;
				token.cancelled = true;
				token.cancelReason = reason;
				token._detachListeners();
				const cbs = [...token._onCancelCbs];
				token._onCancelCbs.clear();
				for (const cb of cbs) try {
					cb(reason);
				} catch {}
				if (activeToken === token) activeToken = null;
			};
			return {
				begin(label = "jump", { attachUserAbort = true } = {}) {
					if (activeToken) cancelToken(activeToken, "superseded");
					const id = ++seq;
					const onCancelCbs = /* @__PURE__ */ new Set();
					let listenersAttached = false;
					const onUserEvent = (ev) => {
						if (isUserScrollAbortEvent(ev)) cancelToken(token, "user-scroll");
					};
					const detachListeners = () => {
						if (!listenersAttached || typeof window === "undefined") return;
						listenersAttached = false;
						window.removeEventListener("wheel", onUserEvent, true);
						window.removeEventListener("touchstart", onUserEvent, true);
						window.removeEventListener("touchmove", onUserEvent, true);
						window.removeEventListener("pointerdown", onUserEvent, true);
						window.removeEventListener("keydown", onUserEvent, true);
					};
					const token = {
						id,
						label,
						cancelled: false,
						finished: false,
						cancelReason: null,
						_onCancelCbs: onCancelCbs,
						_detachListeners: detachListeners,
						isCancelled() {
							return this.cancelled;
						},
						cancel(reason = "cancelled") {
							cancelToken(this, reason);
						},
						finish() {
							if (this.finished) return;
							this.finished = true;
							detachListeners();
							onCancelCbs.clear();
							if (activeToken === this) activeToken = null;
						},
						onCancel(cb) {
							if (typeof cb !== "function") return () => {};
							if (this.cancelled) {
								try {
									cb(this.cancelReason || "cancelled");
								} catch {}
								return () => {};
							}
							onCancelCbs.add(cb);
							return () => {
								onCancelCbs.delete(cb);
							};
						},
						sleep(ms) {
							if (this.cancelled) return Promise.resolve(false);
							return new Promise((resolve) => {
								let done = false;
								const off = this.onCancel(() => {
									if (done) return;
									done = true;
									clearTimeout(timer);
									resolve(false);
								});
								const timer = setTimeout(() => {
									if (done) return;
									done = true;
									off();
									resolve(!this.cancelled);
								}, Math.max(0, ms));
							});
						}
					};
					if (attachUserAbort && typeof window !== "undefined") {
						listenersAttached = true;
						window.addEventListener("wheel", onUserEvent, {
							capture: true,
							passive: true
						});
						window.addEventListener("touchstart", onUserEvent, {
							capture: true,
							passive: true
						});
						window.addEventListener("touchmove", onUserEvent, {
							capture: true,
							passive: true
						});
						window.addEventListener("pointerdown", onUserEvent, {
							capture: true,
							passive: true
						});
						window.addEventListener("keydown", onUserEvent, {
							capture: true,
							passive: true
						});
					}
					activeToken = token;
					return token;
				},
				cancelActive(reason = "cancelled") {
					if (activeToken) cancelToken(activeToken, reason);
				},
				getActiveToken() {
					return activeToken;
				}
			};
		}
		function nudgeElementIntoChatView(el, align = "auto") {
			if (!el) return false;
			try {
				const bounds = getChatViewportBounds([el]);
				const scroller = bounds.scroller;
				const rect = typeof el.getBoundingClientRect === "function" ? el.getBoundingClientRect() : null;
				if (scroller && rect && Number.isFinite(rect.height) && rect.height > 0 && (scroller.scrollHeight || 0) > (scroller.clientHeight || 0)) {
					scroller.scrollTop = computeSmartScrollTop({
						scrollerScrollTop: scroller.scrollTop || 0,
						scrollerScrollHeight: scroller.scrollHeight || 0,
						scrollerClientHeight: scroller.clientHeight || 0,
						elTop: rect.top,
						elHeight: rect.height,
						viewTop: bounds.viewTop,
						viewBottom: bounds.viewBottom,
						align
					});
					return true;
				}
				if (typeof el.scrollIntoView === "function") {
					el.scrollIntoView({
						behavior: "auto",
						block: align === "start" ? "start" : "center"
					});
					return true;
				}
			} catch {}
			return false;
		}
		async function waitForChatTargetMounted(p, opts = {}) {
			if (typeof document === "undefined" || !p) return {
				el: null,
				status: "not-found",
				pagesLoaded: 0
			};
			const { sessionId = "", targetRevision = void 0, token = null, timeoutMs = 12e3, pollIntervalMs = 80, maxOlderPages = 20, pageWaitTimeoutMs = 4500, align = "auto", excludeEl = null, publishContextJump = null, emitContextChanged = null, noMoreGraceMs = 900 } = opts;
			const pid = resolvePlacementId(p);
			const isRealContextOs = isRealContextOsPlacementId(pid);
			const isCancelled = () => Boolean(token && token.isCancelled && token.isCancelled());
			const sleepStep = (ms) => token && typeof token.sleep === "function" ? token.sleep(ms) : new Promise((r) => setTimeout(() => r(true), ms));
			if (isCancelled()) return {
				el: null,
				status: "cancelled",
				pagesLoaded: 0
			};
			const immediate = findMountedChatTargetForPlacement(p, { excludeEl });
			if (immediate) return {
				el: immediate,
				status: "found",
				pagesLoaded: 0
			};
			const startedAt = Date.now();
			const deadline = startedAt + timeoutMs;
			let lastJumpDispatchAt = 0;
			let contextRenudges = 0;
			let placeholderNudgeCount = 0;
			let lastPlaceholderNudgeAt = 0;
			if (isRealContextOs && typeof publishContextJump === "function" && sessionId) {
				publishContextJump(sessionId, pid, targetRevision, true, { force: true });
				lastJumpDispatchAt = Date.now();
			}
			let pagesLoaded = 0;
			let errorRetries = 0;
			let stalledClicks = 0;
			let lastDomSig = captureChatFlowDomSignature();
			let lastDomChangeAt = startedAt;
			let noMoreObservedAt = 0;
			while (Date.now() < deadline) {
				if (isCancelled()) return {
					el: null,
					status: "cancelled",
					pagesLoaded
				};
				const mounted = findMountedChatTargetForPlacement(p, { excludeEl });
				if (mounted) return {
					el: mounted,
					status: "found",
					pagesLoaded
				};
				const now = Date.now();
				const curSig = captureChatFlowDomSignature();
				if (curSig.anchorCount !== lastDomSig.anchorCount || curSig.firstKey !== lastDomSig.firstKey || curSig.firstTurn !== lastDomSig.firstTurn) {
					lastDomSig = curSig;
					lastDomChangeAt = now;
					noMoreObservedAt = 0;
				}
				if (isRealContextOs) {
					const placeholder = findPlaceholderChatTargetForPlacement(p);
					if (placeholder) {
						if (placeholderNudgeCount < 3 && (placeholderNudgeCount === 0 || now - lastPlaceholderNudgeAt >= 320)) {
							nudgeElementIntoChatView(placeholder, align);
							placeholderNudgeCount += 1;
							lastPlaceholderNudgeAt = now;
						}
						if (typeof publishContextJump === "function" && sessionId && contextRenudges < 2 && now - lastJumpDispatchAt >= 550 && (!window.__DSH_CONTEXT_OS_PENDING_JUMP__ || window.__DSH_CONTEXT_OS_PENDING_JUMP__.placementId !== pid)) {
							publishContextJump(sessionId, pid, targetRevision, true, { force: true });
							lastJumpDispatchAt = now;
							contextRenudges += 1;
						}
						await sleepStep(pollIntervalMs);
						continue;
					}
					if (typeof publishContextJump === "function" && sessionId && contextRenudges < 2 && now - lastJumpDispatchAt >= 900 && (!window.__DSH_CONTEXT_OS_PENDING_JUMP__ || window.__DSH_CONTEXT_OS_PENDING_JUMP__.placementId !== pid)) {
						if (typeof emitContextChanged === "function") emitContextChanged(sessionId);
						publishContextJump(sessionId, pid, targetRevision, true, { force: true });
						lastJumpDispatchAt = now;
						contextRenudges += 1;
						await sleepStep(pollIntervalMs);
						continue;
					}
				}
				const history = readNativeHistoryLoadState();
				if (!isRealContextOs || history.present && now - startedAt >= 1100 && !document.querySelector("[data-placement-id]")) {
					if (history.loading) {
						await sleepStep(pollIntervalMs);
						continue;
					}
					if (history.hasMore && pagesLoaded < maxOlderPages) {
						if (history.error) {
							if (errorRetries >= 1) return {
								el: null,
								status: "history-error",
								pagesLoaded
							};
							errorRetries += 1;
						}
						const beforeSig = captureChatFlowDomSignature();
						try {
							history.button.click();
						} catch {
							return {
								el: null,
								status: "not-found",
								pagesLoaded
							};
						}
						pagesLoaded += 1;
						const pageDeadline = Math.min(deadline, Date.now() + pageWaitTimeoutMs);
						let sawProgress = false;
						let sawLoading = false;
						while (Date.now() < pageDeadline) {
							if (isCancelled()) return {
								el: null,
								status: "cancelled",
								pagesLoaded
							};
							const foundNow = findMountedChatTargetForPlacement(p, { excludeEl });
							if (foundNow) return {
								el: foundNow,
								status: "found",
								pagesLoaded
							};
							const afterSig = captureChatFlowDomSignature();
							if (afterSig.anchorCount !== beforeSig.anchorCount || afterSig.firstKey !== beforeSig.firstKey || afterSig.firstTurn !== beforeSig.firstTurn) {
								lastDomSig = afterSig;
								lastDomChangeAt = Date.now();
								sawProgress = true;
								stalledClicks = 0;
								break;
							}
							const nextHistory = readNativeHistoryLoadState();
							if (nextHistory.loading) sawLoading = true;
							if (nextHistory.error) break;
							if (!nextHistory.hasMore) break;
							if (sawLoading && !nextHistory.loading && nextHistory.status === "idle") {
								await sleepStep(pollIntervalMs);
								const afterCommitFound = findMountedChatTargetForPlacement(p, { excludeEl });
								if (afterCommitFound) return {
									el: afterCommitFound,
									status: "found",
									pagesLoaded
								};
								const afterCommitSig = captureChatFlowDomSignature();
								if (afterCommitSig.anchorCount !== beforeSig.anchorCount || afterCommitSig.firstKey !== beforeSig.firstKey || afterCommitSig.firstTurn !== beforeSig.firstTurn) {
									lastDomSig = afterCommitSig;
									lastDomChangeAt = Date.now();
									sawProgress = true;
									stalledClicks = 0;
								}
								break;
							}
							await sleepStep(pollIntervalMs);
						}
						if (!sawProgress) {
							stalledClicks += 1;
							if (stalledClicks >= 2) return {
								el: null,
								status: "stalled",
								pagesLoaded
							};
						}
						continue;
					}
					if (!isRealContextOs && (!history.present || !history.hasMore)) {
						if (!noMoreObservedAt) noMoreObservedAt = now;
						if (curSig.anchorCount > 0 && now - Math.max(noMoreObservedAt, lastDomChangeAt) >= noMoreGraceMs) break;
					}
				}
				await sleepStep(pollIntervalMs);
			}
			if (isCancelled()) return {
				el: null,
				status: "cancelled",
				pagesLoaded
			};
			const finalEl = findMountedChatTargetForPlacement(p, { excludeEl });
			return {
				el: finalEl,
				status: finalEl ? "found" : "timeout",
				pagesLoaded
			};
		}
		function scrollAndStabilizeChatElement(resolveTargetOrEl, opts = {}) {
			const resolveTarget = typeof resolveTargetOrEl === "function" ? resolveTargetOrEl : () => resolveTargetOrEl;
			const align = opts.align || "auto";
			const behavior = opts.behavior || "smooth";
			const settleWindowMs = Number.isFinite(opts.settleWindowMs) ? opts.settleWindowMs : 1500;
			const quietPeriodMs = Number.isFinite(opts.quietPeriodMs) ? opts.quietPeriodMs : 320;
			const driftThresholdPx = Number.isFinite(opts.driftThresholdPx) ? opts.driftThresholdPx : 18;
			const pollIntervalMs = Number.isFinite(opts.pollIntervalMs) ? opts.pollIntervalMs : 85;
			const flash = opts.flash !== false;
			const externalToken = opts.token || null;
			if (externalToken && externalToken.isCancelled?.()) return Promise.resolve({
				settled: false,
				cancelled: true,
				reason: externalToken.cancelReason || "cancelled",
				corrections: 0,
				finalEl: null
			});
			const initialEl = resolveTarget();
			if (!initialEl) return Promise.resolve({
				settled: false,
				cancelled: false,
				reason: "missing-target",
				corrections: 0,
				finalEl: null
			});
			if (flash) flashAndScrollChatElement(initialEl, {
				align,
				behavior
			});
			else nudgeElementIntoChatView(initialEl, align);
			const initialScroller = getChatViewportBounds([initialEl]).scroller || null;
			if (!initialScroller || settleWindowMs <= 0) return Promise.resolve({
				settled: true,
				cancelled: false,
				reason: "no-scroller",
				corrections: 0,
				finalEl: initialEl
			});
			return new Promise((resolve) => {
				const startedAt = Date.now();
				const deadline = startedAt + settleWindowMs;
				let lastScrollHeight = initialScroller.scrollHeight || 0;
				let lastObservedTop = initialScroller.scrollTop || 0;
				let lastEl = initialEl;
				let lastChangeAt = startedAt;
				let corrections = 0;
				let done = false;
				let ro = null;
				let mo = null;
				let intervalId = null;
				let rafId = 0;
				let offCancel = null;
				let localListenersAttached = false;
				const onLocalUserAbort = (ev) => {
					if (isUserScrollAbortEvent(ev)) finish(false, true, "user-scroll");
				};
				const cleanup = () => {
					if (intervalId !== null) {
						clearInterval(intervalId);
						intervalId = null;
					}
					if (rafId && typeof cancelAnimationFrame === "function") {
						cancelAnimationFrame(rafId);
						rafId = 0;
					}
					if (ro) {
						try {
							ro.disconnect();
						} catch {}
						ro = null;
					}
					if (mo) {
						try {
							mo.disconnect();
						} catch {}
						mo = null;
					}
					if (offCancel) {
						try {
							offCancel();
						} catch {}
						offCancel = null;
					}
					if (localListenersAttached && typeof window !== "undefined") {
						localListenersAttached = false;
						window.removeEventListener("wheel", onLocalUserAbort, true);
						window.removeEventListener("touchstart", onLocalUserAbort, true);
						window.removeEventListener("touchmove", onLocalUserAbort, true);
						window.removeEventListener("pointerdown", onLocalUserAbort, true);
						window.removeEventListener("keydown", onLocalUserAbort, true);
					}
				};
				const finish = (settled, cancelled, reason) => {
					if (done) return;
					done = true;
					cleanup();
					if (opts.finishTokenOnSettle && externalToken && !cancelled) externalToken.finish?.();
					resolve({
						settled,
						cancelled,
						reason,
						corrections,
						finalEl: lastEl
					});
				};
				if (externalToken && typeof externalToken.onCancel === "function") offCancel = externalToken.onCancel((reason) => finish(false, true, reason || "cancelled"));
				else if (typeof window !== "undefined") {
					localListenersAttached = true;
					window.addEventListener("wheel", onLocalUserAbort, {
						capture: true,
						passive: true
					});
					window.addEventListener("touchstart", onLocalUserAbort, {
						capture: true,
						passive: true
					});
					window.addEventListener("touchmove", onLocalUserAbort, {
						capture: true,
						passive: true
					});
					window.addEventListener("pointerdown", onLocalUserAbort, {
						capture: true,
						passive: true
					});
					window.addEventListener("keydown", onLocalUserAbort, {
						capture: true,
						passive: true
					});
				}
				const checkAndAlign = () => {
					if (done) return;
					if (externalToken && externalToken.isCancelled?.()) {
						finish(false, true, externalToken.cancelReason || "cancelled");
						return;
					}
					const now = Date.now();
					const liveEl = resolveTarget() || (lastEl && lastEl.isConnected ? lastEl : null);
					if (!liveEl || !liveEl.isConnected) {
						if (now >= deadline) finish(false, false, "detached");
						return;
					}
					const bounds = getChatViewportBounds([liveEl]);
					const scroller = bounds.scroller || initialScroller;
					const rect = typeof liveEl.getBoundingClientRect === "function" ? liveEl.getBoundingClientRect() : null;
					if (!scroller || !rect || !Number.isFinite(rect.height) || rect.height <= 0) {
						if (now >= deadline) finish(true, false, "unmeasurable");
						return;
					}
					const curHeight = scroller.scrollHeight || 0;
					const curTop = scroller.scrollTop || 0;
					const idealTop = computeSmartScrollTop({
						scrollerScrollTop: curTop,
						scrollerScrollHeight: curHeight,
						scrollerClientHeight: scroller.clientHeight || 0,
						elTop: rect.top,
						elHeight: rect.height,
						viewTop: bounds.viewTop,
						viewBottom: bounds.viewBottom,
						align
					});
					const heightShifted = Math.abs(curHeight - lastScrollHeight) >= 2;
					const nodeReplaced = liveEl !== lastEl;
					const drift = Math.abs(idealTop - curTop);
					const elapsed = now - startedAt;
					const stillGliding = behavior === "smooth" && elapsed < 520 && Math.abs(curTop - lastObservedTop) >= 2;
					const smoothSettled = behavior !== "smooth" || elapsed >= 220 && !stillGliding;
					lastObservedTop = curTop;
					if ((heightShifted || nodeReplaced) && drift >= 4 || smoothSettled && drift > driftThresholdPx) {
						scroller.scrollTop = idealTop;
						lastObservedTop = idealTop;
						corrections += 1;
						lastScrollHeight = curHeight;
						lastEl = liveEl;
						lastChangeAt = now;
					} else if (heightShifted || nodeReplaced) {
						lastScrollHeight = curHeight;
						lastEl = liveEl;
						lastChangeAt = now;
					}
					if (now >= deadline || smoothSettled && now - lastChangeAt >= quietPeriodMs) finish(true, false, now >= deadline ? "deadline" : "quiet");
				};
				const scheduleCheck = () => {
					if (done) return;
					if (typeof requestAnimationFrame === "function") {
						if (rafId) return;
						rafId = requestAnimationFrame(() => {
							rafId = 0;
							checkAndAlign();
						});
					} else checkAndAlign();
				};
				if (typeof ResizeObserver === "function") try {
					ro = new ResizeObserver(scheduleCheck);
					ro.observe(initialScroller);
					const flowCol = initialScroller.querySelector?.("[data-chat-flow]") || initialScroller.firstElementChild;
					if (flowCol) ro.observe(flowCol);
					ro.observe(initialEl);
				} catch {}
				if (typeof MutationObserver === "function") try {
					const flowCol = initialScroller.querySelector?.("[data-chat-flow]") || initialScroller;
					mo = new MutationObserver(scheduleCheck);
					mo.observe(flowCol, {
						childList: true,
						subtree: true
					});
				} catch {}
				intervalId = setInterval(checkAndAlign, pollIntervalMs);
			});
		}
		function extractSessionIdFromLocation() {
			if (typeof window === "undefined" || !window.location) return "";
			const m = `${window.location.pathname || ""} ${window.location.hash || ""} ${window.location.search || ""}`.match(/(?:\/sessions?\/|[?&]sessionId=)(session-[a-zA-Z0-9_-]+|[0-9a-f]{8}-[0-9a-f-]{27})/i);
			return m ? decodeURIComponent(m[1]) : "";
		}
		function extractSessionIdFromStoreObject(sessionsSvc) {
			if (!sessionsSvc) return "";
			try {
				const byId = (typeof sessionsSvc.list?.getSnapshot === "function" ? sessionsSvc.list.getSnapshot() : typeof sessionsSvc.getSnapshot === "function" ? sessionsSvc.getSnapshot() : null)?.byId;
				if (byId && typeof byId === "object") {
					const retained = Object.values(byId).filter((r) => r && (r.retainedBy?.mainView ?? 0) > 0 && r.id);
					if (retained.length === 1) return retained[0].id;
					if (retained.length > 1) {
						retained.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
						return retained[0].id;
					}
				}
			} catch {}
			return "";
		}
		function graphRequestUrl(workspace, sessionId) {
			const params = new URLSearchParams();
			if (workspace) params.set("workspace", workspace);
			if (sessionId) params.set("activeSessionId", sessionId);
			const qs = params.toString();
			return "/api/dsh-node-tree.graph" + (qs ? `?${qs}` : "");
		}
		function resolveGraphViewKey(workspace, sessionId) {
			return workspace ? `ws:${workspace}` : `sid:${sessionId || ""}`;
		}
		function shouldKeepOpenTreeOnSessionSwitch(graphNodes, expandedMap, prevSid, nextSid) {
			if (!prevSid || !nextSid || prevSid === nextSid) return false;
			if (!Array.isArray(graphNodes) || graphNodes.length === 0) return false;
			const byId = /* @__PURE__ */ new Map();
			for (const n of graphNodes) if (n && n.id) byId.set(n.id, n);
			if (byId.has(prevSid) && byId.has(nextSid)) return true;
			const openMap = expandedMap || {};
			let cur = nextSid;
			const guard = /* @__PURE__ */ new Set();
			while (cur && cur !== "WORKSPACE_ROOT" && !guard.has(cur)) {
				guard.add(cur);
				if (cur !== nextSid && openMap[cur]) return true;
				cur = byId.get(cur)?.parentId || null;
			}
			let up = prevSid;
			const guardUp = /* @__PURE__ */ new Set();
			while (up && up !== "WORKSPACE_ROOT" && !guardUp.has(up)) {
				guardUp.add(up);
				if (up === nextSid) return Boolean(openMap[nextSid]);
				up = byId.get(up)?.parentId || null;
			}
			return false;
		}
		function domPlacementsSignature(list) {
			if (!Array.isArray(list) || list.length === 0) return "";
			return list.map((p) => {
				if (!p) return "";
				return `${resolvePlacementId(p)}:${p.turn ?? ""}:${p.kind || ""}:${String(p.title || p.summary || "").slice(0, 32)}`;
			}).join("|");
		}
		function treeRequestUrl(sessionId) {
			return "/api/dsh-node-tree.session-tree?sessionId=" + encodeURIComponent(sessionId);
		}
		function createNodeTreeSync({ fetchImpl = (...args) => fetch(...args), maxEntries = 12, timeoutMs = FETCH_TIMEOUT_MS } = {}) {
			const cache = /* @__PURE__ */ new Map();
			const flights = /* @__PURE__ */ new Map();
			const limit = Math.max(1, Math.floor(maxEntries) || 1);
			function cancel(url) {
				for (const [key, flight] of flights) {
					if (url !== void 0 && url !== key) continue;
					flights.delete(key);
					flight.ctrl?.abort();
				}
			}
			function release(owner) {
				for (const [key, flight] of flights) if (flight.owners.delete(owner) && !flight.owners.size) cancel(key);
			}
			async function request(url, flight) {
				const { ctrl, refresh } = flight;
				const previous = cache.get(url);
				const timer = setTimeout(() => {
					flight.timeout = /* @__PURE__ */ new Error("请求超时，请点击重试或检查服务端");
					ctrl?.abort(flight.timeout);
				}, timeoutMs);
				const checkCurrent = () => {
					if (flights.get(url) !== flight) throw Object.assign(/* @__PURE__ */ new Error("Aborted"), { name: "AbortError" });
					if (flight.timeout) throw flight.timeout;
				};
				try {
					const res = await fetchImpl(refresh ? url + (url.includes("?") ? "&" : "?") + "refresh=1" : url, {
						credentials: "same-origin",
						cache: "no-store",
						signal: ctrl?.signal,
						headers: previous?.etag ? { "If-None-Match": previous.etag } : {}
					});
					checkCurrent();
					const etag = res.headers?.get?.("ETag") || "";
					let entry;
					if (res.status === 304) {
						if (!previous) throw new Error("HTTP 304 缺少本地缓存");
						entry = etag && etag !== previous.etag ? {
							data: previous.data,
							etag
						} : previous;
					} else {
						const text = typeof res.text === "function" ? await res.text() : JSON.stringify(await res.json());
						checkCurrent();
						let data;
						try {
							data = res.ok && previous?.text === text ? previous.data : JSON.parse(text);
						} catch {
							throw new Error(`服务端返回非 JSON（HTTP ${res.status}）`);
						}
						if (!res.ok || data?.ok === false || !data) {
							const msg = data?.error?.message || data?.error || `HTTP ${res.status}`;
							throw Object.assign(new Error(String(msg)), { status: res.status });
						}
						entry = {
							data,
							etag,
							text: etag ? void 0 : text
						};
					}
					cache.delete(url);
					cache.set(url, entry);
					if (cache.size > limit) cache.delete(cache.keys().next().value);
					return entry.data;
				} catch (err) {
					checkCurrent();
					throw err;
				} finally {
					clearTimeout(timer);
					if (flights.get(url) === flight) flights.delete(url);
				}
			}
			function load(url, { refresh = false, owner, invalidate = false } = {}) {
				const pending = flights.get(url);
				if (pending && !invalidate && (!refresh || pending.refresh)) {
					pending.owners.add(owner);
					return pending.promise;
				}
				if (pending) cancel(url);
				const flight = {
					ctrl: typeof AbortController === "function" ? new AbortController() : null,
					refresh,
					owners: /* @__PURE__ */ new Set([owner])
				};
				flights.set(url, flight);
				flight.promise = request(url, flight);
				return flight.promise;
			}
			return {
				load,
				peek: (url) => cache.get(url)?.data ?? null,
				cancel,
				release,
				clear() {
					cancel();
					cache.clear();
				}
			};
		}
		const nodeTreeSync = createNodeTreeSync();
		function extractRunningSessionIdsFromStore(state) {
			const byId = state?.byId;
			if (!byId || typeof byId !== "object") return [];
			const ids = [];
			for (const [key, row] of Object.entries(byId)) {
				if (!row || typeof row !== "object") continue;
				const sid = row.id || key;
				if (!sid) continue;
				if (row.running === true || row.status === "running" || row.phase === "running" || row.activeTurn != null || row.busy === true) ids.push(String(sid));
			}
			ids.sort();
			return ids;
		}
		function isSessionRunning(sessionNode, runningSessionIdSet = null) {
			if (!sessionNode) return false;
			if (sessionNode.isRunning === true) return true;
			if (runningSessionIdSet && sessionNode.id && runningSessionIdSet.has(sessionNode.id)) return true;
			return false;
		}
		function normalizeIntentTag(item) {
			if (!item || typeof item !== "object") return null;
			const nodeId = item.nodeId ?? item.id ?? item.intentId ?? null;
			if (nodeId == null || !String(nodeId).trim()) return null;
			const title = String(item.title ?? item.label ?? item.name ?? nodeId).trim();
			const status = String(item.status ?? item.state ?? "open").trim().toLowerCase();
			const out = {
				nodeId: String(nodeId),
				title: title || String(nodeId),
				status
			};
			if (item.isActiveTurn === true) out.isActiveTurn = true;
			if (item.claimOnly === true) out.claimOnly = true;
			if (typeof item.role === "string" && item.role.trim()) out.role = item.role.trim();
			if (typeof item.note === "string" && item.note.trim()) out.note = item.note.trim();
			return out;
		}
		function normalizeIntentLinksMap(raw) {
			const out = {};
			if (!raw || typeof raw !== "object") return out;
			const append = (sid, tag) => {
				if (!sid || !tag) return;
				const key = String(sid);
				if (!out[key]) out[key] = [];
				if (!out[key].some((x) => x.nodeId === tag.nodeId)) out[key].push(tag);
			};
			if (Array.isArray(raw)) {
				for (const item of raw) {
					if (!item || typeof item !== "object") continue;
					const sid = item.sessionId ?? item.sid ?? null;
					const tag = normalizeIntentTag(item);
					if (sid && tag) append(sid, tag);
				}
				return out;
			}
			const container = raw.bySessionId && typeof raw.bySessionId === "object" && !Array.isArray(raw.bySessionId) && raw.bySessionId || raw.bySession && typeof raw.bySession === "object" && !Array.isArray(raw.bySession) && raw.bySession || raw.links && typeof raw.links === "object" && !Array.isArray(raw.links) && raw.links || raw.sessions && typeof raw.sessions === "object" && !Array.isArray(raw.sessions) && raw.sessions || raw;
			for (const [sid, list] of Object.entries(container)) {
				if (!sid || sid === "ok" || sid === "workspace" || sid === "revision" || sid === "error" || sid === "updatedAt" || sid === "runningSessionIds" || sid === "byNodeId") continue;
				if (Array.isArray(list)) for (const item of list) {
					const tag = normalizeIntentTag(item);
					if (tag) append(sid, tag);
				}
				else if (list && typeof list === "object") {
					const nested = Array.isArray(list.intents) ? list.intents : Array.isArray(list.nodes) ? list.nodes : null;
					if (nested) for (const item of nested) {
						const tag = normalizeIntentTag(item);
						if (tag) append(sid, tag);
					}
					else {
						const tag = normalizeIntentTag(list);
						if (tag) append(sid, tag);
					}
				}
			}
			return out;
		}
		function intentStatusColor(status, dark = false) {
			const s = String(status || "").toLowerCase();
			if (s === "running" || s === "in_progress" || s === "active") return dark ? "#38bdf8" : "#2563eb";
			if (s === "accepted" || s === "done" || s === "completed" || s === "resolved") return dark ? "#4ade80" : "#16a34a";
			if (s === "blocked" || s === "paused" || s === "waiting" || s === "needs_input" || s === "needs_decision") return dark ? "#fbbf24" : "#d97706";
			if (s === "correction") return dark ? "#f87171" : "#dc2626";
			if (s === "dropped" || s === "cancelled" || s === "archived" || s === "rejected" || s === "todo" || s === "pending" || s === "open" || s === "debt") return dark ? "#94a3b8" : "#64748b";
			return dark ? "#a5b4fc" : "#6366f1";
		}
		function isActiveSessionIntentStatus(status) {
			const s = String(status || "").toLowerCase();
			return s === "running" || s === "in_progress" || s === "active" || s === "needs_decision" || s === "needs_input" || s === "correction" || s === "blocked" || s === "paused" || s === "waiting";
		}
		function filterActiveSessionIntents(tags) {
			if (!Array.isArray(tags) || tags.length === 0) return [];
			return tags.filter((t) => t && isActiveSessionIntentStatus(t.status));
		}
		function intentStatusLabel(status) {
			const s = String(status || "").toLowerCase();
			if (s === "running" || s === "in_progress" || s === "active") return "进行中";
			if (s === "accepted" || s === "done" || s === "completed" || s === "resolved") return "已完工";
			if (s === "needs_decision" || s === "needs_input") return "待拍板";
			if (s === "correction") return "纠偏";
			if (s === "blocked" || s === "paused" || s === "waiting") return "受阻";
			if (s === "debt" || s === "todo" || s === "pending" || s === "open") return "待办";
			if (s === "dropped" || s === "cancelled" || s === "archived" || s === "rejected") return "已归档";
			return s || "意图";
		}
		function deriveIntentLinksFromSnapshot(body) {
			const snap = body?.snapshot && typeof body.snapshot === "object" ? body.snapshot : body;
			const nodes = Array.isArray(snap?.nodes) ? snap.nodes : null;
			if (!nodes) return null;
			const bySessionId = {};
			const add = (rawSid, n, role) => {
				if (typeof rawSid !== "string") return;
				const sid = rawSid.trim();
				if (!sid || !sid.startsWith("session-")) return;
				if (!bySessionId[sid]) bySessionId[sid] = [];
				if (bySessionId[sid].some((t) => t.nodeId === n.id)) return;
				bySessionId[sid].push({
					nodeId: n.id,
					title: n.title || n.id,
					status: n.status || "debt",
					role
				});
			};
			for (const n of nodes) {
				if (!n || !n.id) continue;
				if (n.archivedReason || n.isRuleRoot || n.status === "archive_root") continue;
				add(n.holder, n, "holder");
				if (Array.isArray(n.inspections)) {
					for (const insp of n.inspections) if (insp && (insp.status === "pending" || insp.status === "running")) add(insp.inspectorSessionId, n, "inspector");
				}
				add(n.originSession, n, "origin");
			}
			return normalizeIntentLinksMap(bySessionId);
		}
		function deriveIntentHierarchyFromSnapshot(body) {
			const snap = body?.snapshot && typeof body.snapshot === "object" ? body.snapshot : body;
			const nodes = Array.isArray(snap?.nodes) ? snap.nodes : null;
			if (!nodes) return null;
			const nodesById = {};
			for (const n of nodes) {
				if (!n || !n.id) continue;
				if (n.archivedReason || n.isRuleRoot || n.status === "archive_root") continue;
				nodesById[n.id] = {
					id: String(n.id),
					title: String(n.title || n.id),
					status: String(n.status || "debt"),
					parentId: n.parentId ? String(n.parentId) : null,
					updatedAt: n.updatedAt || n.createdAt || null
				};
			}
			const nodeToRootId = {};
			const resolveRootId = (nid) => {
				if (!nid || !nodesById[nid]) return nid || null;
				if (nodeToRootId[nid]) return nodeToRootId[nid];
				let cur = nid;
				const seen = /* @__PURE__ */ new Set();
				while (cur && nodesById[cur] && nodesById[cur].parentId && nodesById[nodesById[cur].parentId] && !seen.has(cur)) {
					seen.add(cur);
					cur = nodesById[cur].parentId;
				}
				nodeToRootId[nid] = cur;
				return cur;
			};
			const rootsById = {};
			for (const nid of Object.keys(nodesById)) {
				const rid = resolveRootId(nid);
				if (rid && nodesById[rid] && !rootsById[rid]) rootsById[rid] = nodesById[rid];
			}
			return {
				nodesById,
				rootsById,
				nodeToRootId
			};
		}
		function createIntentLinksFetcher({ fetchImpl = (...args) => fetch(...args), disabledTtlMs = 6e5 } = {}) {
			const cache = /* @__PURE__ */ new Map();
			const hierarchyCache = /* @__PURE__ */ new Map();
			const activityCache = /* @__PURE__ */ new Map();
			const flights = /* @__PURE__ */ new Map();
			const hierarchyFlights = /* @__PURE__ */ new Map();
			const activityFlights = /* @__PURE__ */ new Map();
			let disabledUntil = 0;
			let activityDisabledUntil = 0;
			let failCount = 0;
			let useSnapshotFallback = false;
			async function loadFromSnapshot(ws, prev) {
				const snapRes = await fetchImpl(`/api/dsh-intent-tree.snapshot?workspace=${encodeURIComponent(ws)}`, {
					credentials: "same-origin",
					cache: "no-store"
				});
				if (snapRes.status === 404 || snapRes.status === 405 || snapRes.status === 501) {
					disabledUntil = Date.now() + disabledTtlMs;
					return prev?.data ?? null;
				}
				if (!snapRes.ok) {
					failCount += 1;
					disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
					console.warn(`[dsh-workspace-node-tree] loadFromSnapshot HTTP ${snapRes.status} for ${ws}`);
					return prev?.data ?? null;
				}
				const body = await snapRes.json();
				if (body && body.ok === false) {
					failCount += 1;
					disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
					console.warn(`[dsh-workspace-node-tree] loadFromSnapshot returned ok=false for ${ws}:`, body.error || "unknown error");
					return prev?.data ?? null;
				}
				failCount = 0;
				const derived = deriveIntentLinksFromSnapshot(body) || {};
				const hier = deriveIntentHierarchyFromSnapshot(body);
				if (hier && Object.keys(hier.nodesById || {}).length > 0) hierarchyCache.set(ws, hier);
				if (Object.keys(derived).length > 0) cache.set(ws, {
					etag: "",
					data: derived
				});
				return derived;
			}
			async function loadHierarchy(workspace) {
				const ws = String(workspace || "").trim();
				if (!ws) return null;
				if (hierarchyCache.has(ws)) return hierarchyCache.get(ws);
				if (Date.now() < disabledUntil) return null;
				if (hierarchyFlights.has(ws)) return hierarchyFlights.get(ws);
				const task = (async () => {
					try {
						const snapRes = await fetchImpl(`/api/dsh-intent-tree.snapshot?workspace=${encodeURIComponent(ws)}`, {
							credentials: "same-origin",
							cache: "no-store"
						});
						if (snapRes.status === 404 || snapRes.status === 405 || snapRes.status === 501) {
							disabledUntil = Date.now() + disabledTtlMs;
							return hierarchyCache.get(ws) ?? null;
						}
						if (!snapRes.ok) {
							failCount += 1;
							disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
							console.warn(`[dsh-workspace-node-tree] loadHierarchy HTTP ${snapRes.status} for ${ws}`);
							return hierarchyCache.get(ws) ?? null;
						}
						const body = await snapRes.json();
						if (body && body.ok === false) {
							failCount += 1;
							disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
							console.warn(`[dsh-workspace-node-tree] loadHierarchy returned ok=false for ${ws}:`, body.error || "unknown error");
							return hierarchyCache.get(ws) ?? null;
						}
						failCount = 0;
						const hier = deriveIntentHierarchyFromSnapshot(body);
						if (hier && Object.keys(hier.nodesById || {}).length > 0) hierarchyCache.set(ws, hier);
						if (!cache.has(ws)) {
							const derived = deriveIntentLinksFromSnapshot(body);
							if (derived && Object.keys(derived).length > 0) cache.set(ws, {
								etag: "",
								data: derived
							});
						}
						return hier;
					} catch (err) {
						failCount += 1;
						disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
						console.warn(`[dsh-workspace-node-tree] loadHierarchy failed for ${ws}:`, err);
						return hierarchyCache.get(ws) ?? null;
					} finally {
						if (hierarchyFlights.get(ws) === task) hierarchyFlights.delete(ws);
					}
				})();
				hierarchyFlights.set(ws, task);
				return task;
			}
			async function load(workspace) {
				const ws = String(workspace || "").trim();
				if (!ws) return null;
				if (Date.now() < disabledUntil) return cache.get(ws)?.data ?? null;
				if (flights.has(ws)) return flights.get(ws);
				const prev = cache.get(ws);
				const url = `/api/dsh-intent-tree.session-links?workspace=${encodeURIComponent(ws)}`;
				const task = (async () => {
					try {
						if (useSnapshotFallback) return await loadFromSnapshot(ws, prev);
						const res = await fetchImpl(url, {
							credentials: "same-origin",
							cache: "no-store",
							headers: prev?.etag ? { "If-None-Match": prev.etag } : {}
						});
						if (res.status === 404 || res.status === 405 || res.status === 501) {
							useSnapshotFallback = true;
							return await loadFromSnapshot(ws, prev);
						}
						if (res.status === 304) {
							failCount = 0;
							return prev?.data ?? {};
						}
						if (!res.ok) {
							failCount += 1;
							disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
							return prev?.data ?? null;
						}
						failCount = 0;
						const etag = res.headers?.get?.("ETag") || "";
						const normalized = normalizeIntentLinksMap(await res.json());
						cache.set(ws, {
							etag,
							data: normalized
						});
						return normalized;
					} catch {
						failCount += 1;
						disabledUntil = Date.now() + Math.min(disabledTtlMs, 15e3 * Math.pow(2, Math.min(failCount, 5)));
						return prev?.data ?? null;
					} finally {
						if (flights.get(ws) === task) flights.delete(ws);
					}
				})();
				flights.set(ws, task);
				return task;
			}
			async function loadActivity(workspace, { force = false } = {}) {
				const ws = String(workspace || "").trim();
				if (!ws) return null;
				if (Date.now() < activityDisabledUntil) return activityCache.get(ws) ?? null;
				if (!force && activityFlights.has(ws)) return activityFlights.get(ws);
				const url = `/api/dsh-intent-tree.activity?workspace=${encodeURIComponent(ws)}`;
				const task = (async () => {
					try {
						const res = await fetchImpl(url, {
							credentials: "same-origin",
							cache: "no-store"
						});
						if (res.status === 404 || res.status === 405 || res.status === 501) {
							activityDisabledUntil = Date.now() + 6e4;
							return activityCache.get(ws) ?? null;
						}
						if (!res.ok) return activityCache.get(ws) ?? null;
						const body = await res.json();
						if (!body || body.ok === false) return activityCache.get(ws) ?? null;
						const normalized = {
							workspace: body.workspace || ws,
							revision: typeof body.revision === "number" ? body.revision : 0,
							runningSessionIds: Array.isArray(body.runningSessionIds) ? body.runningSessionIds : [],
							currentTurnBySession: body.currentTurnBySession && typeof body.currentTurnBySession === "object" ? body.currentTurnBySession : {},
							activeSpanBySession: body.activeSpanBySession && typeof body.activeSpanBySession === "object" ? body.activeSpanBySession : {},
							spansBySession: body.spansBySession && typeof body.spansBySession === "object" ? body.spansBySession : {},
							touchesBySession: body.touchesBySession && typeof body.touchesBySession === "object" ? body.touchesBySession : {}
						};
						activityCache.set(ws, normalized);
						return normalized;
					} catch {
						return activityCache.get(ws) ?? null;
					} finally {
						if (activityFlights.get(ws) === task) activityFlights.delete(ws);
					}
				})();
				activityFlights.set(ws, task);
				return task;
			}
			return {
				load,
				loadHierarchy,
				loadActivity,
				peek: (ws) => cache.get(String(ws || "").trim())?.data ?? null,
				peekHierarchy: (ws) => hierarchyCache.get(String(ws || "").trim()) ?? null,
				peekActivity: (ws) => activityCache.get(String(ws || "").trim()) ?? null,
				isDisabled: () => Date.now() < disabledUntil,
				reset() {
					cache.clear();
					hierarchyCache.clear();
					activityCache.clear();
					flights.clear();
					hierarchyFlights.clear();
					activityFlights.clear();
					disabledUntil = 0;
					activityDisabledUntil = 0;
					failCount = 0;
					useSnapshotFallback = false;
				}
			};
		}
		const intentLinksSync = createIntentLinksFetcher();
		function computeRevealOffsetForAtomIndex(plan, targetAtomIndex) {
			if (!plan || !Number.isFinite(Number(targetAtomIndex))) return 0;
			const idx = Math.max(0, Math.round(Number(targetAtomIndex)));
			const maxOffset = Math.max(0, Number(plan.maxOffset) || 0);
			const lead = Math.min(3, Math.floor((Number(plan.visibleCount) || 8) * .25));
			return Math.max(0, Math.min(maxOffset, idx - lead));
		}
		function normalizeAgentMatchKey(str) {
			return String(str || "").trim().toLowerCase().replace(/\s+/g, " ");
		}
		function sessionMatchesAgentHint(sessionNode, nameHint, descHint = null) {
			if (!sessionNode) return false;
			const candidates = [
				sessionNode.agentName,
				sessionNode.label,
				sessionNode.title,
				sessionNode.role
			].map(normalizeAgentMatchKey).filter(Boolean);
			if (!candidates.length) return false;
			const nHint = normalizeAgentMatchKey(nameHint);
			if (nHint && nHint.length >= 2) {
				for (const c of candidates) if (c === nHint || c.includes(nHint) || nHint.includes(c)) return true;
			}
			const dHint = normalizeAgentMatchKey(descHint);
			if (dHint && dHint.length >= 4) {
				const snippet = dHint.slice(0, 28);
				for (const c of candidates) if (c.includes(snippet) || snippet.includes(c)) return true;
			}
			return false;
		}
		function resolvePlacementPointOnLayout(sessionId, placementId, layout, direction = "lr") {
			if (!sessionId || !placementId || !layout) return null;
			const ctxId = `ctx::${sessionId}::${placementId}`;
			const flat = layout.byId?.get(ctxId);
			if (flat) return {
				found: "visible",
				nodeId: flat.id,
				x: flat.x,
				y: direction === "tb" ? flat.y : flat.railY ?? flat.y,
				node: flat
			};
			const spine = (layout.groupSpines || []).find((s) => s && s.nodeId === ctxId);
			if (spine) return {
				found: "visible",
				nodeId: ctxId,
				x: spine.midX,
				y: spine.midY,
				node: null
			};
			const plans = Array.isArray(layout.projectionPlans) ? layout.projectionPlans : [];
			for (const plan of plans) {
				if (!plan || plan.sessionId !== sessionId || !plan.isWindowed || plan.isExpandedAll) continue;
				const atomIdx = plan.placementIndexById?.get(String(placementId));
				if (atomIdx == null) continue;
				if (atomIdx < plan.windowStart) {
					const anchor = plan.beforeAnchorId && layout.byId?.get(plan.beforeAnchorId) || plan.firstVisibleAtomId && layout.byId?.get(plan.firstVisibleAtomId) || null;
					if (anchor) return {
						found: "hidden",
						side: "before",
						atomIndex: atomIdx,
						plan,
						anchorNode: anchor,
						x: anchor.x,
						y: direction === "tb" ? anchor.y : anchor.railY ?? anchor.y
					};
				} else if (atomIdx >= plan.windowEnd) {
					const anchor = plan.afterAnchorId && layout.byId?.get(plan.afterAnchorId) || plan.lastVisibleAtomId && layout.byId?.get(plan.lastVisibleAtomId) || null;
					if (anchor) return {
						found: "hidden",
						side: "after",
						atomIndex: atomIdx,
						plan,
						anchorNode: anchor,
						x: anchor.x,
						y: direction === "tb" ? anchor.y : anchor.railY ?? anchor.y
					};
				}
			}
			return null;
		}
		function computeHoverLineageOverlay({ hoveredSessionId, locked = false, layout, graph, treeCache = {}, sceneView = null, direction = "lr", canvasSize = null, cam = null }) {
			if (!hoveredSessionId || !layout?.byId) return null;
			const hoveredNode = layout.byId.get(hoveredSessionId);
			if (!hoveredNode || hoveredNode.kind !== "session") return null;
			const isTB = direction === "tb";
			const childCreatedMs = Number(hoveredNode.createdAtMs || hoveredNode.createdAt || 0) || 0;
			const hoveredTree = treeCache?.[hoveredSessionId] || null;
			const isFork = hoveredNode.spawnKind === "fork" || hoveredNode.isSeeded === true || hoveredNode.edgeType === "lineage" || Boolean(hoveredTree?.forkMeta?.isSeeded);
			const isSpawn = !isFork && (hoveredNode.spawnKind === "spawn" || hoveredNode.edgeType === "spawn");
			const parentId = hoveredNode.parentId && hoveredNode.parentId !== "WORKSPACE_ROOT" ? hoveredNode.parentId : hoveredNode.parentSession || hoveredTree?.forkMeta?.parentSessionId || null;
			const parentNode = parentId ? layout.byId.get(parentId) : null;
			const parentTree = parentId ? treeCache?.[parentId] : null;
			let lineageConnector = null;
			let railPortal = null;
			const viewportPortals = [];
			const seenViewportPortalIds = /* @__PURE__ */ new Set();
			const findPlacementInTree = (tree, pid) => {
				if (!tree || !pid || !Array.isArray(tree.placements)) return null;
				const target = String(pid);
				return tree.placements.find((p) => p && resolvePlacementId(p) === target) || null;
			};
			const maybeAddViewportPortal = (peerNode, relation, label) => {
				if (!peerNode || !sceneView || seenViewportPortalIds.has(`${relation}:${peerNode.id}`)) return;
				const offTop = peerNode.y + peerNode.h / 2 < sceneView.minY + 12;
				const offBottom = peerNode.y - peerNode.h / 2 > sceneView.maxY - 12;
				const offLeft = peerNode.x + peerNode.w / 2 < sceneView.minX + 12;
				const offRight = peerNode.x - peerNode.w / 2 > sceneView.maxX - 12;
				if (!offTop && !offBottom && !offLeft && !offRight) return;
				seenViewportPortalIds.add(`${relation}:${peerNode.id}`);
				const edge = offTop ? "top" : offBottom ? "bottom" : offLeft ? "left" : "right";
				const arrow = edge === "top" ? "↑" : edge === "bottom" ? "↓" : edge === "left" ? "←" : "→";
				const screenX = cam && canvasSize?.width ? Math.max(68, Math.min(canvasSize.width - 68, peerNode.x * cam.zoom + cam.x)) : null;
				viewportPortals.push({
					id: `vp-portal::${relation}::${peerNode.id}`,
					targetSessionId: peerNode.id,
					relation,
					edge,
					arrow,
					label: `${arrow} ${label}`,
					screenX,
					node: peerNode
				});
			};
			const existingMountedLink = Boolean(hoveredNode.mountedOnParent) && Array.isArray(layout.mountedSubagentLinks) ? layout.mountedSubagentLinks.find((l) => l && l.childSessionId === hoveredNode.id && !l.spawnClippedBefore) : null;
			if ((isSpawn || isFork) && parentNode) {
				let matchedPlacementId = null;
				let matchedTurn = null;
				let matchedEvent = null;
				const spawnEvents = Array.isArray(parentTree?.spawnEvents) ? parentTree.spawnEvents : [];
				const parentPlacements = Array.isArray(parentTree?.placements) ? parentTree.placements : [];
				if (isFork) {
					const evExact = spawnEvents.find((ev) => ev && ev.isFork && ev.childSessionId === hoveredNode.id) || spawnEvents.find((ev) => ev && ev.childSessionId === hoveredNode.id);
					const evByName = !evExact && spawnEvents.find((ev) => ev && ev.isFork && sessionMatchesAgentHint(hoveredNode, ev.childName, ev.description));
					const chosenEv = evExact || evByName;
					if (chosenEv?.placementId) {
						matchedPlacementId = chosenEv.placementId;
						matchedTurn = chosenEv.turn || null;
						matchedEvent = chosenEv;
					} else if (parentPlacements.length > 0 && childCreatedMs > 0) {
						let best = null;
						for (const p of parentPlacements) {
							const t = Number(p.createdAt) || 0;
							if (t > 0 && t <= childCreatedMs + 5e3) best = p;
						}
						if (best) {
							matchedPlacementId = resolvePlacementId(best);
							matchedTurn = best.turn || null;
						}
					}
				} else {
					const evExact = spawnEvents.find((ev) => ev && ev.childSessionId === hoveredNode.id);
					const evByName = !evExact && spawnEvents.find((ev) => ev && sessionMatchesAgentHint(hoveredNode, ev.childName, ev.description));
					let chosenEv = evExact || evByName || null;
					if (!chosenEv && spawnEvents.length > 0 && childCreatedMs > 0) {
						for (const ev of spawnEvents) if (ev.timeMs > 0 && ev.timeMs <= childCreatedMs + 5e3) {
							if (!chosenEv || ev.timeMs >= chosenEv.timeMs) chosenEv = ev;
						}
					}
					if (chosenEv?.placementId) {
						matchedPlacementId = chosenEv.placementId;
						matchedTurn = chosenEv.turn || null;
						matchedEvent = chosenEv;
					} else if (parentPlacements.length > 0 && childCreatedMs > 0) {
						let best = null;
						for (const p of parentPlacements) {
							const t = Number(p.createdAt) || 0;
							if (t > 0 && t <= childCreatedMs + 5e3) best = p;
						}
						if (best) {
							matchedPlacementId = resolvePlacementId(best);
							matchedTurn = best.turn || null;
						}
					}
				}
				const anchorPlacement = matchedPlacementId ? findPlacementInTree(parentTree, matchedPlacementId) : null;
				if (matchedTurn == null && anchorPlacement?.turn != null) matchedTurn = anchorPlacement.turn;
				const resolvedParentPt = matchedPlacementId ? resolvePlacementPointOnLayout(parentId, matchedPlacementId, layout, direction) : null;
				let fromX = isTB ? parentNode.x : parentNode.x + parentNode.w / 2;
				let fromY = isTB ? parentNode.y + parentNode.h / 2 : parentNode.y;
				let anchorType = "capsule";
				if (resolvedParentPt?.found === "visible") {
					fromX = resolvedParentPt.x;
					fromY = resolvedParentPt.y;
					anchorType = "placement";
				} else if (resolvedParentPt?.found === "hidden") {
					fromX = resolvedParentPt.x;
					fromY = resolvedParentPt.y;
					anchorType = "rail-portal";
					const side = resolvedParentPt.side;
					const turnHint = matchedTurn ? `T${matchedTurn}` : `#${resolvedParentPt.atomIndex + 1}`;
					const portalText = isFork ? side === "before" ? `← 分叉自前文 (${turnHint})` : `分叉自后文 (${turnHint}) →` : side === "before" ? `← 派生于前文 (${turnHint})` : `派生于后文 (${turnHint}) →`;
					railPortal = {
						id: `rail-portal::${parentId}::${matchedPlacementId}`,
						kind: isFork ? "fork" : "spawn",
						side,
						parentSessionId: parentId,
						childSessionId: hoveredNode.id,
						targetPlacementId: matchedPlacementId,
						targetPlacement: anchorPlacement,
						groupKey: resolvedParentPt.plan.groupKey,
						targetAtomIndex: resolvedParentPt.atomIndex,
						revealOffset: computeRevealOffsetForAtomIndex(resolvedParentPt.plan, resolvedParentPt.atomIndex),
						maxOffset: resolvedParentPt.plan.maxOffset,
						x: fromX,
						y: fromY,
						label: portalText
					};
				}
				let toX = isTB ? hoveredNode.x : hoveredNode.x - hoveredNode.w / 2;
				let toY = isTB ? hoveredNode.y - hoveredNode.h / 2 : hoveredNode.y;
				if (isFork) {
					const childForkPid = hoveredTree?.forkMeta?.firstPostForkPlacementId || hoveredTree?.forkMeta?.forkPlacementId || (Array.isArray(hoveredTree?.placements) && hoveredTree.placements[0] ? resolvePlacementId(hoveredTree.placements[0]) : null);
					const childRailPt = childForkPid ? resolvePlacementPointOnLayout(hoveredNode.id, childForkPid, layout, direction) : null;
					if (childRailPt?.found === "visible") {
						toX = childRailPt.x;
						toY = childRailPt.y;
					} else {
						toX = isTB ? hoveredNode.x - hoveredNode.w / 2 : hoveredNode.x;
						toY = isTB ? hoveredNode.y : hoveredNode.y - hoveredNode.h / 2;
					}
				}
				let pathD = "";
				if (existingMountedLink) {
					fromX = existingMountedLink.fromX;
					fromY = existingMountedLink.fromY;
					toX = existingMountedLink.toX;
					toY = existingMountedLink.toY;
					pathD = isTB ? `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} L ${toX.toFixed(1)} ${fromY.toFixed(1)} L ${toX.toFixed(1)} ${toY.toFixed(1)}` : `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} L ${fromX.toFixed(1)} ${toY.toFixed(1)} L ${toX.toFixed(1)} ${toY.toFixed(1)}`;
				} else if (isFork) {
					if (isTB) {
						const midX = Math.round((fromX + toX) / 2);
						pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} L ${midX.toFixed(1)} ${fromY.toFixed(1)} L ${midX.toFixed(1)} ${toY.toFixed(1)} L ${toX.toFixed(1)} ${toY.toFixed(1)}`;
					} else {
						const dropY = Math.round(fromY + (toY - fromY) * .65);
						pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} L ${fromX.toFixed(1)} ${dropY.toFixed(1)} L ${toX.toFixed(1)} ${dropY.toFixed(1)} L ${toX.toFixed(1)} ${toY.toFixed(1)}`;
					}
				} else {
					const dx = toX - fromX;
					const dy = toY - fromY;
					if (isTB) {
						const cx1 = fromX + Math.sign(dx || 1) * Math.max(24, Math.abs(dx) * .45);
						const cy1 = fromY + dy * .25;
						const cx2 = toX - Math.sign(dx || 1) * Math.max(24, Math.abs(dx) * .35);
						const cy2 = toY - dy * .25;
						pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${toX.toFixed(1)} ${toY.toFixed(1)}`;
					} else {
						const cx1 = fromX;
						const cy1 = fromY + Math.sign(dy || 1) * Math.max(24, Math.abs(dy) * .55);
						const cx2 = toX - Math.max(26, Math.abs(dx) * .32);
						const cy2 = toY;
						pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${toX.toFixed(1)} ${toY.toFixed(1)}`;
					}
				}
				const anchorTitle = anchorPlacement?.title || matchedEvent?.description || matchedEvent?.childName || (matchedTurn ? `第 ${matchedTurn} 轮` : parentNode.title || parentId);
				const anchorKind = anchorPlacement?.kind || anchorPlacement?.containerKind || (isFork ? "fork" : "spawn");
				const anchorTimeMs = Number(anchorPlacement?.createdAt || matchedEvent?.timeMs || childCreatedMs || 0) || 0;
				const anchorPreview = anchorPlacement?.summary || matchedEvent?.description || "";
				const stepTag = matchedTurn ? `T${matchedTurn}` : matchedPlacementId ? shortText(String(matchedPlacementId), 10) : "";
				lineageConnector = {
					kind: isFork ? "fork" : "spawn",
					parentSessionId: parentId,
					parentTitle: parentNode.agentName || parentNode.title || parentId,
					childSessionId: hoveredNode.id,
					placementId: matchedPlacementId,
					turn: matchedTurn,
					stepTag,
					anchorType,
					anchorTitle,
					anchorKind,
					anchorTimeMs,
					anchorPreview,
					anchorPlacement,
					railPortal,
					fromX,
					fromY,
					toX,
					toY,
					pathD
				};
				maybeAddViewportPortal(parentNode, "parent", `来自 ${shortText(parentNode.agentName || parentNode.title, 16)}`);
			}
			(graph?.nodes || []).filter((n) => n && n.kind === "session");
			const commArcs = [];
			if (!lineageConnector && !railPortal && viewportPortals.length === 0) return null;
			return {
				hoveredSessionId,
				locked: Boolean(locked),
				lineageConnector,
				railPortal,
				commArcs,
				viewportPortals
			};
		}
		function isSessionContextEditable(tree, sessionNode = null) {
			if (!tree || typeof tree !== "object") return false;
			if (sessionNode?.isAcp === true || sessionNode?.readOnly === true || sessionNode?.driver === "acp") return false;
			if (tree.readOnly === true || tree.isAcp === true || tree.driver === "acp") return false;
			return tree.source === "context-sqlite" || tree.editable === true;
		}
		function resolveSelectableNodeById(layout, id) {
			if (!layout || !id) return null;
			return layout.byId?.get(id) || layout.semanticById?.get(id) || null;
		}
		function computeLinearSelectableRange(layout, expandedTrees, anchorId, targetId, direction = "lr") {
			if (!targetId) return [];
			if (!anchorId || anchorId === targetId) return [targetId];
			const anchor = resolveSelectableNodeById(layout, anchorId);
			const target = resolveSelectableNodeById(layout, targetId);
			if (!anchor || !target) return [targetId];
			const isCtxLike = (n) => n && (n.kind === "context" || n.kind === "container-child");
			if (!isCtxLike(anchor) || !isCtxLike(target)) return [targetId];
			if (!anchor.sessionId || anchor.sessionId !== target.sessionId) return [targetId];
			const sid = anchor.sessionId;
			if (anchor.kind === "context" && target.kind === "context") {
				const mat = layout.materializationsBySession?.[sid];
				const tree = expandedTrees?.[sid];
				const placements = Array.isArray(tree?.placements) ? tree.placements : [];
				let orderedTopIds = [];
				if (Array.isArray(mat?.branchPathIds) && mat.branchPathIds.length > 0) orderedTopIds = mat.branchPathIds.map((pid) => `ctx::${sid}::${pid}`);
				else if (placements.length > 0) orderedTopIds = placements.map((p) => `ctx::${sid}::${resolvePlacementId(p)}`);
				const iA = orderedTopIds.indexOf(anchorId);
				const iT = orderedTopIds.indexOf(targetId);
				if (iA >= 0 && iT >= 0) {
					const lo = Math.min(iA, iT);
					const hi = Math.max(iA, iT);
					return orderedTopIds.slice(lo, hi + 1);
				}
			}
			if (anchor.kind === "container-child" && target.kind === "container-child") {
				const sameOwner = anchor.ownerPlacementId && anchor.ownerPlacementId === target.ownerPlacementId;
				const pSlotA = Array.isArray(anchor.parentSlotPath) ? anchor.parentSlotPath.join("/") : "";
				const pSlotT = Array.isArray(target.parentSlotPath) ? target.parentSlotPath.join("/") : "";
				if (sameOwner && pSlotA === pSlotT) {
					const isTB = direction === "tb";
					const sibs = [];
					const seen = /* @__PURE__ */ new Set();
					const pushSib = (n) => {
						if (!n || seen.has(n.id) || n.kind !== "container-child" || n.sessionId !== sid) return;
						if (n.ownerPlacementId !== anchor.ownerPlacementId) return;
						if ((Array.isArray(n.parentSlotPath) ? n.parentSlotPath.join("/") : "") !== pSlotA) return;
						seen.add(n.id);
						sibs.push(n);
					};
					for (const n of layout.nodes || []) pushSib(n);
					if (layout.semanticById) for (const n of layout.semanticById.values()) pushSib(n);
					sibs.sort((a, b) => {
						const pa = Number(a.item?.position);
						const pb = Number(b.item?.position);
						if (Number.isFinite(pa) && Number.isFinite(pb) && pa !== pb) return pa - pb;
						return (isTB ? a.y || 0 : a.x || 0) - (isTB ? b.y || 0 : b.x || 0);
					});
					const ids = sibs.map((s) => s.id);
					const iA = ids.indexOf(anchorId);
					const iT = ids.indexOf(targetId);
					if (iA >= 0 && iT >= 0) {
						const lo = Math.min(iA, iT);
						const hi = Math.max(iA, iT);
						return ids.slice(lo, hi + 1);
					}
				}
			}
			const isTB = direction === "tb";
			const visibleIds = (layout.nodes || []).filter((n) => n && n.sessionId === sid && (n.kind === "context" || n.kind === "container-child")).sort((a, b) => {
				const ca = isTB ? a.y || 0 : a.x || 0;
				const cb = isTB ? b.y || 0 : b.x || 0;
				if (ca !== cb) return ca - cb;
				return String(a.id).localeCompare(String(b.id));
			}).map((n) => n.id);
			const resolveSpan = (id) => {
				const directIdx = visibleIds.indexOf(id);
				if (directIdx >= 0) return [directIdx, directIdx];
				const geom = layout.geometryIndex?.byGroupId?.get(id);
				if (geom && Array.isArray(geom.visibleAtomIds) && geom.visibleAtomIds.length > 0) {
					let lo = Infinity;
					let hi = -1;
					for (const aid of geom.visibleAtomIds) {
						const idx = visibleIds.indexOf(aid);
						if (idx >= 0) {
							if (idx < lo) lo = idx;
							if (idx > hi) hi = idx;
						}
					}
					if (lo <= hi) return [lo, hi];
				}
				return null;
			};
			const spanA = resolveSpan(anchorId);
			const spanT = resolveSpan(targetId);
			if (!spanA || !spanT) return [targetId];
			const lo = Math.min(spanA[0], spanT[0]);
			const hi = Math.max(spanA[1], spanT[1]);
			return visibleIds.slice(lo, hi + 1);
		}
		function analyzeNodeSelection(selectedIds, layout, expandedTrees, graph) {
			if (!Array.isArray(selectedIds) || selectedIds.length === 0 || !layout) return {
				mode: "none",
				count: 0,
				items: []
			};
			const resolved = [];
			const seen = /* @__PURE__ */ new Set();
			for (const id of selectedIds) {
				if (!id || seen.has(id)) continue;
				const n = resolveSelectableNodeById(layout, id);
				if (!n) continue;
				seen.add(id);
				resolved.push(n);
			}
			if (resolved.length === 0) return {
				mode: "none",
				count: 0,
				items: []
			};
			if (resolved.length === 1 && resolved[0].kind === "session") {
				const sess = resolved[0];
				const tree = expandedTrees?.[sess.id] || null;
				return {
					mode: "session",
					count: 1,
					sessionId: sess.id,
					sessionNode: sess,
					tree,
					editable: tree ? isSessionContextEditable(tree, sess) : !(sess.isAcp || sess.readOnly || sess.driver === "acp"),
					items: resolved
				};
			}
			if (resolved.length === 1 && resolved[0].kind === "workspace") return {
				mode: "workspace",
				count: 1,
				items: resolved
			};
			const ctxItems = resolved.filter((n) => n.kind === "context" || n.kind === "container-child");
			if (ctxItems.length === 0) return {
				mode: "none",
				count: 0,
				items: []
			};
			const sessionId = ctxItems[0].sessionId;
			const sameSessionItems = ctxItems.filter((n) => n.sessionId === sessionId);
			const tree = expandedTrees?.[sessionId] || null;
			const sessionNode = layout.byId?.get(sessionId) || (graph?.nodes || []).find((n) => n && n.id === sessionId) || null;
			const sessionEditable = isSessionContextEditable(tree, sessionNode);
			const mat = layout.materializationsBySession?.[sessionId];
			const branchOrder = Array.isArray(mat?.branchPathIds) ? mat.branchPathIds.map((pid) => String(pid)) : [];
			const branchPos = new Map(branchOrder.map((pid, idx) => [pid, idx]));
			const allTopLevel = sameSessionItems.every((n) => n.kind === "context" && isRealContextOsPlacementId(resolvePlacementId(n.placement)));
			let orderedTopItems = [];
			let topPlacementIds = [];
			let topContiguous = false;
			let beforeIds = [];
			let afterIds = [];
			let beforeDeleteScope = null;
			let afterDeleteScope = null;
			let insertBeforeAnchor = null;
			let insertAfterAnchor = null;
			let hasTailAfterSingle = false;
			let hasTailAfterInsertBefore = false;
			let hasTailAfterInsertAfter = false;
			if (allTopLevel) {
				orderedTopItems = [...sameSessionItems].sort((a, b) => {
					const pa = branchPos.get(resolvePlacementId(a.placement));
					const pb = branchPos.get(resolvePlacementId(b.placement));
					if (pa != null && pb != null && pa !== pb) return pa - pb;
					return (a.x || 0) - (b.x || 0);
				});
				topPlacementIds = orderedTopItems.map((n) => resolvePlacementId(n.placement));
				if (topPlacementIds.length >= 2 && topPlacementIds.every((pid) => branchPos.has(pid))) {
					const indices = topPlacementIds.map((pid) => branchPos.get(pid));
					topContiguous = indices[indices.length - 1] - indices[0] === indices.length - 1;
				} else if (topPlacementIds.length === 1) topContiguous = true;
				const firstPid = topPlacementIds[0];
				const lastPid = topPlacementIds[topPlacementIds.length - 1];
				const firstIdx = firstPid != null ? branchPos.get(firstPid) : void 0;
				const lastIdx = lastPid != null ? branchPos.get(lastPid) : void 0;
				if (firstIdx !== void 0) {
					const beforePids = branchOrder.slice(0, firstIdx);
					beforeIds = beforePids.map((pid) => `ctx::${sessionId}::${pid}`);
					if (beforePids.length > 0) beforeDeleteScope = {
						kind: "top",
						placementIds: beforePids,
						label: "前侧全部"
					};
					insertBeforeAnchor = {
						kind: "topSeam",
						afterPlacementId: firstIdx > 0 ? branchOrder[firstIdx - 1] : null
					};
					hasTailAfterInsertBefore = true;
				}
				if (lastIdx !== void 0) {
					const afterPids = branchOrder.slice(lastIdx + 1);
					afterIds = afterPids.map((pid) => `ctx::${sessionId}::${pid}`);
					if (afterPids.length > 0) afterDeleteScope = {
						kind: "top",
						placementIds: afterPids,
						label: "后侧全部"
					};
					insertAfterAnchor = {
						kind: "topSeam",
						afterPlacementId: lastPid
					};
					hasTailAfterInsertAfter = afterPids.length > 0;
					hasTailAfterSingle = afterPids.length > 0;
				}
			}
			const allNested = sameSessionItems.every((n) => n.kind === "container-child" && isRealContextOsPlacementId(n.ownerPlacementId) && n.childStepRef && n.childStepRef.expectedNodeId);
			let sameContainerGroup = false;
			let nestedOwnerPlacementId = "";
			let nestedContainerPath = [];
			let nestedChildSteps = [];
			let nestedContiguous = false;
			let orderedNestedItems = [];
			if (allNested) {
				const firstOwner = sameSessionItems[0].ownerPlacementId;
				const firstParentKey = JSON.stringify(sameSessionItems[0].parentChildPath || []);
				sameContainerGroup = sameSessionItems.every((n) => n.ownerPlacementId === firstOwner && JSON.stringify(n.parentChildPath || []) === firstParentKey);
				if (sameContainerGroup) {
					nestedOwnerPlacementId = firstOwner;
					nestedContainerPath = sameSessionItems[0].parentChildPath || [];
					orderedNestedItems = [...sameSessionItems].sort((a, b) => a.childStepRef.index - b.childStepRef.index);
					nestedChildSteps = orderedNestedItems.map((n) => n.childStepRef);
					if (nestedChildSteps.length >= 2) nestedContiguous = nestedChildSteps[nestedChildSteps.length - 1].index - nestedChildSteps[0].index === nestedChildSteps.length - 1;
					else if (nestedChildSteps.length === 1) nestedContiguous = true;
					const sibList = [];
					const seenSib = /* @__PURE__ */ new Set();
					const pushSib = (n) => {
						if (!n || seenSib.has(n.id) || n.kind !== "container-child" || n.sessionId !== sessionId) return;
						if (n.ownerPlacementId !== firstOwner) return;
						if (JSON.stringify(n.parentChildPath || []) !== firstParentKey) return;
						if (!n.childStepRef || !n.childStepRef.expectedNodeId) return;
						seenSib.add(n.id);
						sibList.push(n);
					};
					for (const n of layout.nodes || []) pushSib(n);
					if (layout.semanticById) for (const n of layout.semanticById.values()) pushSib(n);
					sibList.sort((a, b) => a.childStepRef.index - b.childStepRef.index);
					const firstChildIdx = nestedChildSteps[0].index;
					const lastChildIdx = nestedChildSteps[nestedChildSteps.length - 1].index;
					const beforeSibs = sibList.filter((s) => s.childStepRef.index < firstChildIdx);
					const afterSibs = sibList.filter((s) => s.childStepRef.index > lastChildIdx);
					beforeIds = beforeSibs.map((s) => s.id);
					afterIds = afterSibs.map((s) => s.id);
					if (beforeSibs.length > 0) beforeDeleteScope = {
						kind: "nested",
						ownerPlacementId: nestedOwnerPlacementId,
						containerPath: nestedContainerPath,
						childSteps: beforeSibs.map((s) => s.childStepRef),
						items: beforeSibs,
						label: "前侧全部"
					};
					if (afterSibs.length > 0) afterDeleteScope = {
						kind: "nested",
						ownerPlacementId: nestedOwnerPlacementId,
						containerPath: nestedContainerPath,
						childSteps: afterSibs.map((s) => s.childStepRef),
						items: afterSibs,
						label: "后侧全部"
					};
					insertBeforeAnchor = {
						kind: "groupSeam",
						ownerPlacementId: nestedOwnerPlacementId,
						containerPath: nestedContainerPath,
						targetIndex: firstChildIdx
					};
					insertAfterAnchor = {
						kind: "groupSeam",
						ownerPlacementId: nestedOwnerPlacementId,
						containerPath: nestedContainerPath,
						targetIndex: lastChildIdx + 1
					};
					const ownerIdx = branchPos.get(String(nestedOwnerPlacementId));
					const ownerHasTail = ownerIdx !== void 0 && ownerIdx < branchOrder.length - 1;
					hasTailAfterInsertBefore = true;
					hasTailAfterInsertAfter = afterSibs.length > 0 || ownerHasTail;
					hasTailAfterSingle = afterSibs.length > 0 || ownerHasTail;
				}
			}
			const orderedItems = allTopLevel ? orderedTopItems : sameContainerGroup ? orderedNestedItems : sameSessionItems;
			const hasRealIds = sameSessionItems.every((n) => n.kind === "context" ? isRealContextOsPlacementId(resolvePlacementId(n.placement)) : isRealContextOsPlacementId(n.ownerPlacementId));
			const editable = sessionEditable && hasRealIds;
			const single = sameSessionItems.length === 1 ? sameSessionItems[0] : null;
			const singleP = single?.kind === "context" ? single.placement : null;
			const singleIt = single?.kind === "container-child" ? single.item : null;
			const singleHasKids = Boolean(single && (single.kind === "context" && Array.isArray(singleP?.containerChildren) && singleP.containerChildren.length > 0 || single.kind === "container-child" && Array.isArray(singleIt?.children) && singleIt.children.length > 0));
			let label = `已选 ${sameSessionItems.length} 项`;
			if (single) {
				if (single.isCompression) {
					const cnt = singleP?.frozenCount || singleP?.memberCount || singleIt?.frozenCount || singleIt?.memberCount || 0;
					label = cnt > 0 ? `压缩组 · ${cnt} 项` : "压缩组";
				} else if (single.isGroup) {
					const cnt = singleP?.memberCount || singleIt?.memberCount || singleP?.containerChildren?.length || singleIt?.children?.length || 0;
					label = cnt > 0 ? `折叠组 · ${cnt} 项` : "折叠组";
				} else label = "已选 1 项";
			}
			const pinNodeIds = [];
			const seenPinNodes = /* @__PURE__ */ new Set();
			const copyNodeIds = [];
			let allPinned = true;
			for (const n of orderedItems) {
				const nid = n.kind === "context" ? n.placement?.nodeId : n.item?.nodeId;
				if (!Boolean(n.kind === "context" ? n.placement?.pinned : n.item?.pinned)) allPinned = false;
				if (nid) {
					copyNodeIds.push(String(nid));
					if (!seenPinNodes.has(String(nid))) {
						seenPinNodes.add(String(nid));
						pinNodeIds.push(String(nid));
					}
				}
			}
			if (pinNodeIds.length === 0) allPinned = false;
			const isSingleSummaryMember = Boolean(single && (single.isCompression || singleIt?.slotRole === "summary" || singleIt?.kind === "summary" || singleP?.kind === "summary"));
			const canViewOriginal = Boolean(single && single.isCompression && singleHasKids);
			const canEditBody = Boolean(editable && single && !single.isGroup && !single.isCompression && (single.kind === "context" || single.kind === "container-child" && Array.isArray(single.childPath) && single.childPath.length > 0));
			const canEditSummary = Boolean(editable && single && single.isCompression && (single.kind === "context" || single.kind === "container-child" && Array.isArray(single.childPath) && single.childPath.length > 0));
			const canDecompress = Boolean(editable && single && single.isCompression && (single.kind === "context" || single.kind === "container-child" && Array.isArray(single.slotPath)));
			const canUngroup = Boolean(editable && single && single.isGroup && !single.isCompression && (single.kind === "context" || single.kind === "container-child" && Array.isArray(single.childPath) && single.childPath.length > 0));
			const canGroup = Boolean(editable && sameSessionItems.length >= 2 && (allTopLevel && topContiguous || sameContainerGroup && nestedContiguous));
			const canCompress = Boolean(editable && (sameSessionItems.length >= 2 && (allTopLevel && topContiguous || sameContainerGroup && nestedContiguous) || single && single.isGroup && !single.isCompression && (allTopLevel || sameContainerGroup)));
			const compressSelection = !canCompress ? null : allTopLevel ? { placementIds: topPlacementIds } : {
				ownerPlacementId: nestedOwnerPlacementId,
				containerPath: nestedContainerPath,
				childSteps: nestedChildSteps
			};
			const canCopy = Boolean(editable && copyNodeIds.length > 0);
			const canPin = Boolean(editable && pinNodeIds.length > 0);
			const deleteScope = !editable ? null : allTopLevel ? {
				kind: "top",
				placementIds: topPlacementIds
			} : sameContainerGroup ? {
				kind: "nested",
				ownerPlacementId: nestedOwnerPlacementId,
				containerPath: nestedContainerPath,
				childSteps: nestedChildSteps,
				items: orderedNestedItems
			} : null;
			return {
				mode: "context",
				sessionId,
				tree,
				sessionNode,
				editable,
				readOnly: !sessionEditable,
				count: sameSessionItems.length,
				label,
				items: orderedItems,
				singleItem: single,
				firstItem: orderedItems[0],
				lastItem: orderedItems[orderedItems.length - 1],
				allTopLevel,
				topPlacementIds,
				topContiguous,
				sameContainerGroup,
				nestedOwnerPlacementId,
				nestedContainerPath,
				nestedChildSteps,
				nestedContiguous,
				beforeIds,
				afterIds,
				beforeCount: beforeIds.length,
				afterCount: afterIds.length,
				beforeDeleteScope: editable ? beforeDeleteScope : null,
				afterDeleteScope: editable ? afterDeleteScope : null,
				insertBeforeAnchor: editable ? insertBeforeAnchor : null,
				insertAfterAnchor: editable ? insertAfterAnchor : null,
				hasTailAfterSingle,
				hasTailAfterInsertBefore,
				hasTailAfterInsertAfter,
				isSingleSummaryMember,
				canEditBody,
				canEditSummary,
				canCompress,
				compressSelection,
				canCopy,
				copyNodeIds,
				canViewOriginal,
				canDecompress,
				canUngroup,
				canGroup,
				canPin,
				pinNodeIds,
				allPinned,
				deleteScope,
				canDelete: Boolean(deleteScope)
			};
		}
		function computeMergedSelectionEnvelopes(selectedIds, layout, resolveFocusBox, direction = "lr", itemGap = 1) {
			if (!Array.isArray(selectedIds) || selectedIds.length === 0 || !layout || typeof resolveFocusBox !== "function") return [];
			const isTB = direction === "tb";
			const bySession = /* @__PURE__ */ new Map();
			const seenIds = /* @__PURE__ */ new Set();
			for (const rawId of selectedIds) {
				if (!rawId || seenIds.has(rawId)) continue;
				seenIds.add(rawId);
				const box = resolveFocusBox(rawId);
				if (!box) continue;
				const node = resolveSelectableNodeById(layout, rawId);
				const sid = node?.sessionId || "__unknown__";
				if (!bySession.has(sid)) bySession.set(sid, []);
				bySession.get(sid).push({
					id: rawId,
					box,
					node,
					start: isTB ? box.top : box.left,
					end: isTB ? box.top + box.h : box.left + box.w,
					crossStart: isTB ? box.left : box.top,
					crossEnd: isTB ? box.left + box.w : box.top + box.h
				});
			}
			const envelopes = [];
			const gapTol = Math.max(4.5, (Number(itemGap) || 0) + 3);
			for (const [sid, entries] of bySession.entries()) {
				const railAtoms = (layout.nodes || []).filter((n) => n && n.sessionId === sid && isTickLikeNode(n)).sort((a, b) => {
					const ca = isTB ? a.y - a.h / 2 : a.x - a.w / 2;
					const cb = isTB ? b.y - b.h / 2 : b.x - b.w / 2;
					if (Math.abs(ca - cb) > .01) return ca - cb;
					return String(a.id).localeCompare(String(b.id));
				});
				const atomIndexMap = new Map(railAtoms.map((n, idx) => [n.id, idx]));
				const annotated = entries.map((entry) => {
					let startIdx = -1;
					let endIdx = -1;
					const direct = atomIndexMap.get(entry.id);
					if (direct !== void 0) {
						startIdx = direct;
						endIdx = direct;
					} else {
						const grpGeom = layout.geometryIndex?.byGroupId?.get(entry.id);
						if (grpGeom && Array.isArray(grpGeom.visibleAtomIds)) {
							let lo = Infinity;
							let hi = -1;
							for (const aid of grpGeom.visibleAtomIds) {
								const ai = atomIndexMap.get(aid);
								if (ai !== void 0) {
									if (ai < lo) lo = ai;
									if (ai > hi) hi = ai;
								}
							}
							if (lo <= hi) {
								startIdx = lo;
								endIdx = hi;
							}
						}
					}
					return {
						...entry,
						startIdx,
						endIdx
					};
				});
				annotated.sort((a, b) => {
					if (a.startIdx >= 0 && b.startIdx >= 0 && a.startIdx !== b.startIdx) return a.startIdx - b.startIdx;
					if (Math.abs(a.start - b.start) > .01) return a.start - b.start;
					return String(a.id).localeCompare(String(b.id));
				});
				let curRun = null;
				for (const item of annotated) {
					if (!curRun) {
						curRun = {
							sessionId: sid,
							ids: [item.id],
							left: item.box.left,
							top: item.box.top,
							right: item.box.left + item.box.w,
							bottom: item.box.top + item.box.h,
							startIdx: item.startIdx,
							endIdx: item.endIdx,
							lastEnd: item.end,
							crossMin: item.crossStart,
							crossMax: item.crossEnd
						};
						continue;
					}
					const idxContiguous = curRun.endIdx >= 0 && item.startIdx >= 0 && item.startIdx <= curRun.endIdx + 1;
					const geomContiguous = item.start - curRun.lastEnd <= gapTol && item.crossStart <= curRun.crossMax + 24 && item.crossEnd >= curRun.crossMin - 24;
					if (idxContiguous || geomContiguous) {
						curRun.ids.push(item.id);
						curRun.left = Math.min(curRun.left, item.box.left);
						curRun.top = Math.min(curRun.top, item.box.top);
						curRun.right = Math.max(curRun.right, item.box.left + item.box.w);
						curRun.bottom = Math.max(curRun.bottom, item.box.top + item.box.h);
						if (item.startIdx >= 0) {
							curRun.startIdx = curRun.startIdx >= 0 ? Math.min(curRun.startIdx, item.startIdx) : item.startIdx;
							curRun.endIdx = Math.max(curRun.endIdx, item.endIdx);
						}
						curRun.lastEnd = Math.max(curRun.lastEnd, item.end);
						curRun.crossMin = Math.min(curRun.crossMin, item.crossStart);
						curRun.crossMax = Math.max(curRun.crossMax, item.crossEnd);
					} else {
						envelopes.push({
							key: `sel-run::${sid}::${curRun.ids[0]}::${curRun.ids.length}`,
							sessionId: sid,
							ids: curRun.ids,
							count: curRun.ids.length,
							left: curRun.left,
							top: curRun.top,
							w: Math.max(2, curRun.right - curRun.left),
							h: Math.max(2, curRun.bottom - curRun.top)
						});
						curRun = {
							sessionId: sid,
							ids: [item.id],
							left: item.box.left,
							top: item.box.top,
							right: item.box.left + item.box.w,
							bottom: item.box.top + item.box.h,
							startIdx: item.startIdx,
							endIdx: item.endIdx,
							lastEnd: item.end,
							crossMin: item.crossStart,
							crossMax: item.crossEnd
						};
					}
				}
				if (curRun) envelopes.push({
					key: `sel-run::${sid}::${curRun.ids[0]}::${curRun.ids.length}`,
					sessionId: sid,
					ids: curRun.ids,
					count: curRun.ids.length,
					left: curRun.left,
					top: curRun.top,
					w: Math.max(2, curRun.right - curRun.left),
					h: Math.max(2, curRun.bottom - curRun.top)
				});
			}
			return envelopes;
		}
		function collectSubtreeDescriptors(items, out) {
			if (!Array.isArray(items)) return;
			for (const it of items) {
				if (!it || typeof it !== "object") continue;
				out.push({
					nodeId: it.nodeId ? String(it.nodeId) : "",
					slotId: it.slotId ? String(it.slotId) : "",
					title: String(it.title || ""),
					summary: String(it.summary || it.text || ""),
					createdAt: Number(it.createdAt) || 0
				});
				if (Array.isArray(it.children) && it.children.length > 0) collectSubtreeDescriptors(it.children, out);
				if (Array.isArray(it.containerChildren) && it.containerChildren.length > 0) collectSubtreeDescriptors(it.containerChildren, out);
			}
		}
		function resolveSpawnEventForChildSession(childNode, parentTree, childTree = null) {
			if (!childNode || !parentTree) return null;
			const childCreatedMs = Number(childNode.createdAtMs || childNode.createdAt || 0) || 0;
			const isFork = childNode.spawnKind === "fork" || childNode.isSeeded === true || childNode.edgeType === "lineage" || Boolean(childTree?.forkMeta?.isSeeded);
			const spawnEvents = Array.isArray(parentTree.spawnEvents) ? parentTree.spawnEvents : [];
			const parentPlacements = Array.isArray(parentTree.placements) ? parentTree.placements : [];
			let matchedPlacementId = null;
			let matchedTurn = null;
			let matchedEvent = null;
			const hasCompatibleEpoch = (a, b) => a > 1e11 && b > 1e11;
			if (isFork) {
				const evExact = spawnEvents.find((ev) => ev && ev.isFork && ev.childSessionId === childNode.id) || spawnEvents.find((ev) => ev && ev.childSessionId === childNode.id);
				const evByName = !evExact && spawnEvents.find((ev) => ev && ev.isFork && sessionMatchesAgentHint(childNode, ev.childName, ev.description));
				const chosenEv = evExact || evByName || null;
				if (chosenEv?.placementId) {
					matchedPlacementId = String(chosenEv.placementId);
					matchedTurn = chosenEv.turn || null;
					matchedEvent = chosenEv;
				} else if (parentPlacements.length > 0 && childCreatedMs > 1e11) {
					let best = null;
					for (const p of parentPlacements) {
						const t = Number(p.createdAt) || 0;
						if (hasCompatibleEpoch(t, childCreatedMs) && t <= childCreatedMs + 5e3) best = p;
					}
					if (best) {
						matchedPlacementId = resolvePlacementId(best);
						matchedTurn = best.turn || null;
					}
				}
			} else {
				const evExact = spawnEvents.find((ev) => ev && ev.childSessionId === childNode.id);
				const evByName = !evExact && spawnEvents.find((ev) => ev && sessionMatchesAgentHint(childNode, ev.childName, ev.description));
				let chosenEv = evExact || evByName || null;
				if (!chosenEv && spawnEvents.length > 0 && childCreatedMs > 1e11) for (const ev of spawnEvents) {
					const et = Number(ev?.timeMs) || 0;
					if (hasCompatibleEpoch(et, childCreatedMs) && et <= childCreatedMs + 5e3) {
						if (!chosenEv || et >= (Number(chosenEv.timeMs) || 0)) chosenEv = ev;
					}
				}
				if (chosenEv?.placementId) {
					matchedPlacementId = String(chosenEv.placementId);
					matchedTurn = chosenEv.turn || null;
					matchedEvent = chosenEv;
				} else if (parentPlacements.length > 0 && childCreatedMs > 1e11) {
					let best = null;
					for (const p of parentPlacements) {
						const t = Number(p.createdAt) || 0;
						if (hasCompatibleEpoch(t, childCreatedMs) && t <= childCreatedMs + 5e3) best = p;
					}
					if (best) {
						matchedPlacementId = resolvePlacementId(best);
						matchedTurn = best.turn || null;
					}
				}
			}
			if (!matchedPlacementId) return null;
			return {
				isFork,
				placementId: matchedPlacementId,
				turn: matchedTurn,
				event: matchedEvent,
				timeMs: Number(matchedEvent?.timeMs || childCreatedMs || 0) || 0
			};
		}
		function resolveReturnEventForChildSession(childNode, parentTree, spawnResolved = null, childTree = null) {
			if (!childNode || !parentTree || childNode.isRunning === true) return null;
			const parentPlacements = Array.isArray(parentTree.placements) ? parentTree.placements : [];
			if (parentPlacements.length === 0) return null;
			const pidToIdx = /* @__PURE__ */ new Map();
			for (let i = 0; i < parentPlacements.length; i++) {
				const pid = resolvePlacementId(parentPlacements[i]);
				if (pid) pidToIdx.set(pid, i);
			}
			const spawnIdx = spawnResolved?.placementId && pidToIdx.has(String(spawnResolved.placementId)) ? pidToIdx.get(String(spawnResolved.placementId)) : -1;
			const spawnTimeMs = Number(spawnResolved?.timeMs || childNode.createdAtMs || childNode.createdAt || 0) || 0;
			const returnEvents = Array.isArray(parentTree.returnEvents) ? parentTree.returnEvents : [];
			if (returnEvents.length > 0) {
				let bestEv = null;
				for (const ev of returnEvents) {
					if (!ev || !ev.placementId) continue;
					const exact = ev.childSessionId && ev.childSessionId === childNode.id;
					const byName = !exact && sessionMatchesAgentHint(childNode, ev.childName || ev.childAgent, ev.summary || ev.preview);
					if (!exact && !byName) continue;
					const idx = pidToIdx.get(String(ev.placementId));
					if (idx == null || spawnIdx >= 0 && idx < spawnIdx) continue;
					if (!bestEv || idx >= bestEv.idx) bestEv = {
						ev,
						idx
					};
				}
				if (bestEv) return {
					placementId: String(bestEv.ev.placementId),
					placementIndex: bestEv.idx,
					turn: bestEv.ev.turn || parentPlacements[bestEv.idx]?.turn || null,
					timeMs: Number(bestEv.ev.timeMs || parentPlacements[bestEv.idx]?.createdAt || 0) || 0,
					status: bestEv.ev.status || "finished",
					childName: bestEv.ev.childName || bestEv.ev.childAgent || null,
					source: "returnEvents"
				};
			}
			const commEvents = Array.isArray(parentTree.commEvents) ? parentTree.commEvents : [];
			if (commEvents.length > 0) {
				let bestComm = null;
				for (const ev of commEvents) {
					if (!ev || ev.direction !== "in" || !ev.placementId) continue;
					const evPeerId = ev.peerSessionId || ev.targetSessionId;
					const exact = evPeerId && evPeerId === childNode.id;
					const byName = !exact && sessionMatchesAgentHint(childNode, ev.peerName || ev.targetAgent, ev.summary || ev.preview);
					if (!exact && !byName) continue;
					const idx = pidToIdx.get(String(ev.placementId));
					if (idx == null || spawnIdx >= 0 && idx < spawnIdx) continue;
					if (!bestComm || idx >= bestComm.idx) bestComm = {
						ev,
						idx
					};
				}
				if (bestComm) return {
					placementId: String(bestComm.ev.placementId),
					placementIndex: bestComm.idx,
					turn: bestComm.ev.turn || parentPlacements[bestComm.idx]?.turn || null,
					timeMs: Number(bestComm.ev.timeMs || parentPlacements[bestComm.idx]?.createdAt || 0) || 0,
					status: "finished",
					source: "commEvents"
				};
			}
			const nameHints = [
				childNode.agentName,
				childNode.label,
				childNode.title
			].map((s) => String(s || "").trim().toLowerCase()).filter((s) => s.length >= 3);
			if (nameHints.length > 0) {
				const startI = Math.max(0, spawnIdx + 1);
				let matchedIdx = -1;
				for (let i = startI; i < parentPlacements.length; i++) {
					const p = parentPlacements[i];
					if (!p) continue;
					const hay = `${p.title || ""} ${p.summary || ""} ${p.preview || ""}`.toLowerCase();
					if (!hay) continue;
					if (!(hay.includes("background subagent") || hay.includes("sent a message") || hay.includes("wait_agent") || hay.includes("finished"))) continue;
					if (nameHints.some((h) => hay.includes(h))) matchedIdx = i;
				}
				if (matchedIdx >= 0) {
					const p = parentPlacements[matchedIdx];
					return {
						placementId: resolvePlacementId(p),
						placementIndex: matchedIdx,
						turn: p.turn || null,
						timeMs: Number(p.createdAt) || 0,
						status: "finished",
						source: "placement-text"
					};
				}
			}
			let treeLastMs = 0;
			if (childTree && Array.isArray(childTree.placements)) for (const cp of childTree.placements) {
				const ct = Number(cp?.createdAt || 0) || 0;
				if (ct > treeLastMs) treeLastMs = ct;
			}
			const rawUpdatedMs = Number(childNode.updatedAtMs || (typeof childNode.updatedAt === "string" ? Date.parse(childNode.updatedAt) : childNode.updatedAt) || 0) || 0;
			const safeRawUpdatedMs = treeLastMs <= 0 && rawUpdatedMs > 0 && (spawnTimeMs <= 0 || rawUpdatedMs - spawnTimeMs <= 54e5) ? rawUpdatedMs : 0;
			const childEndMs = treeLastMs > 0 ? treeLastMs : safeRawUpdatedMs;
			if (childEndMs > 0 && (spawnTimeMs <= 0 || childEndMs >= spawnTimeMs + 1500)) {
				const startI = Math.max(0, spawnIdx + 1);
				let candidateIdx = -1;
				for (let i = startI; i < parentPlacements.length; i++) {
					const t = Number(parentPlacements[i]?.createdAt) || 0;
					if (t > 0 && t >= childEndMs - 3e3) {
						candidateIdx = i;
						break;
					}
				}
				if (candidateIdx >= 0) {
					const p = parentPlacements[candidateIdx];
					return {
						placementId: resolvePlacementId(p),
						placementIndex: candidateIdx,
						turn: p.turn || null,
						timeMs: Number(p.createdAt) || childEndMs,
						status: "finished",
						source: treeLastMs > 0 ? "child-tree-timestamp" : "timestamp"
					};
				}
			}
			return null;
		}
		function computeReverseSpawnOverlay({ focusNodeId, locked = false, layout, graph, treeCache = {}, sceneView = null, direction = "lr", canvasSize = null, cam = null }) {
			if (!focusNodeId || !layout?.byId || !graph?.nodes) return null;
			const focusNode = resolveSelectableNodeById(layout, focusNodeId);
			if (!focusNode || focusNode.kind !== "context" && focusNode.kind !== "container-child") return null;
			const parentSid = focusNode.sessionId;
			if (!parentSid) return null;
			const parentTree = treeCache?.[parentSid] || null;
			if (!parentTree) return null;
			const parentLayoutNode = layout.byId.get(parentSid) || null;
			const isTB = direction === "tb";
			const childSessions = (graph.nodes || []).filter((n) => {
				if (!n || n.kind !== "session" || n.id === parentSid) return false;
				return (n.parentId && n.parentId !== "WORKSPACE_ROOT" ? n.parentId : n.parentSession) === parentSid;
			});
			if (childSessions.length === 0) return null;
			const focusPlacementId = focusNode.kind === "context" ? resolvePlacementId(focusNode.placement) : String(focusNode.ownerPlacementId || "");
			const focusDescriptors = [];
			if (focusNode.kind === "context" && focusNode.placement) {
				focusDescriptors.push({
					nodeId: focusNode.placement.nodeId ? String(focusNode.placement.nodeId) : "",
					title: String(focusNode.placement.title || ""),
					summary: String(focusNode.placement.summary || ""),
					createdAt: Number(focusNode.placement.createdAt) || 0
				});
				collectSubtreeDescriptors(focusNode.placement.containerChildren, focusDescriptors);
			} else if (focusNode.kind === "container-child" && focusNode.item) {
				focusDescriptors.push({
					nodeId: focusNode.item.nodeId ? String(focusNode.item.nodeId) : "",
					slotId: focusNode.item.slotId ? String(focusNode.item.slotId) : "",
					title: String(focusNode.item.title || ""),
					summary: String(focusNode.item.summary || focusNode.item.text || ""),
					createdAt: Number(focusNode.item.createdAt) || 0
				});
				collectSubtreeDescriptors(focusNode.item.children, focusDescriptors);
			}
			const descriptorTextMatchesChild = (desc, childSess, ev) => {
				const hay = `${desc.title} ${desc.summary}`.toLowerCase();
				if (!hay.trim()) return false;
				const hints = [
					childSess.id,
					childSess.agentName,
					childSess.label,
					childSess.title,
					ev?.childName,
					ev?.childSessionId
				].filter((s) => typeof s === "string" && s.trim().length >= 3);
				for (const h of hints) if (hay.includes(h.trim().toLowerCase())) return true;
				return false;
			};
			const matchedChildren = [];
			for (const childSess of childSessions) {
				const resolved = resolveSpawnEventForChildSession(childSess, parentTree, treeCache?.[childSess.id] || null);
				if (!resolved) continue;
				if (resolved.placementId !== focusPlacementId) {
					if (!Boolean(focusNode.kind === "context" && resolved.placementId && focusDescriptors.some((d) => d.nodeId && d.nodeId === resolved.placementId))) continue;
				} else if (focusNode.kind === "container-child") {
					const ev = resolved.event;
					const explicitNodeHit = Boolean(ev?.childNodeId && focusDescriptors.some((d) => d.nodeId === String(ev.childNodeId)) || ev?.slotId && focusDescriptors.some((d) => d.slotId === String(ev.slotId)) || focusDescriptors.some((d) => descriptorTextMatchesChild(d, childSess, ev)));
					let closestTimeHit = false;
					if (!explicitNodeHit && resolved.timeMs > 0) {
						const ownerP = focusNode.ownerPlacement;
						const siblings = [];
						collectSubtreeDescriptors(ownerP?.containerChildren, siblings);
						const withTime = siblings.filter((s) => s.createdAt > 0);
						if (withTime.length > 0) {
							let bestDist = Infinity;
							let bestNodeId = "";
							for (const s of withTime) {
								const d = Math.abs(s.createdAt - resolved.timeMs);
								if (d < bestDist) {
									bestDist = d;
									bestNodeId = s.nodeId;
								}
							}
							closestTimeHit = Boolean(bestNodeId && focusDescriptors.some((d) => d.nodeId === bestNodeId));
						}
					}
					if (!explicitNodeHit && !closestTimeHit) continue;
				}
				matchedChildren.push({
					childSess,
					resolved
				});
			}
			if (matchedChildren.length === 0) return null;
			let fromX = 0;
			let fromY = 0;
			const directNode = layout.byId.get(focusNodeId);
			if (directNode && isTickLikeNode(directNode)) {
				fromX = isTB ? directNode.x + directNode.w / 2 : directNode.x;
				fromY = isTB ? directNode.y : directNode.y + directNode.h / 2;
			} else {
				const spine = (layout.groupSpines || []).find((s) => s && s.nodeId === focusNodeId);
				if (spine) {
					fromX = (spine.x1 + spine.x2) / 2;
					fromY = (spine.y1 + spine.y2) / 2;
				} else if (parentLayoutNode) {
					fromX = parentLayoutNode.x;
					fromY = parentLayoutNode.y;
				} else return null;
			}
			const targets = [];
			const viewportPortals = [];
			const seenPortalIds = /* @__PURE__ */ new Set();
			const winTopAnchor = layout.byId.get(`win_top::${parentSid}`) || null;
			const winBotAnchor = layout.byId.get(`win_bot::${parentSid}`) || null;
			let firstVisibleChildTs = null;
			if (winTopAnchor && winBotAnchor) {
				for (const gn of childSessions) if (layout.byId.has(gn.id)) {
					const ts = Number(gn.updatedAtMs || gn.createdAtMs || 0) || 0;
					if (firstVisibleChildTs === null || ts > firstVisibleChildTs) firstVisibleChildTs = ts;
				}
			}
			for (const { childSess, resolved } of matchedChildren) {
				const childLayoutNode = layout.byId.get(childSess.id) || null;
				const label = shortText(childSess.agentName || childSess.label || childSess.title || childSess.id, 18);
				const isFork = Boolean(resolved.isFork);
				let targetType = "capsule";
				let toX = 0;
				let toY = 0;
				let targetAnchorNode = null;
				if (childLayoutNode) {
					toX = isTB ? childLayoutNode.x : childLayoutNode.x - childLayoutNode.w / 2;
					toY = isTB ? childLayoutNode.y - childLayoutNode.h / 2 : childLayoutNode.y;
					targetAnchorNode = childLayoutNode;
				} else if (winTopAnchor || winBotAnchor) {
					let chosenAnchor = winBotAnchor || winTopAnchor;
					if (winTopAnchor && winBotAnchor && firstVisibleChildTs !== null) chosenAnchor = (Number(childSess.updatedAtMs || childSess.createdAtMs || 0) || 0) > firstVisibleChildTs ? winTopAnchor : winBotAnchor;
					targetType = "window-anchor";
					targetAnchorNode = chosenAnchor;
					toX = isTB ? chosenAnchor.x : chosenAnchor.x + chosenAnchor.w / 2;
					toY = isTB ? chosenAnchor.y - chosenAnchor.h / 2 : chosenAnchor.y;
				} else if (parentLayoutNode) {
					targetType = "collapsed-badge";
					targetAnchorNode = parentLayoutNode;
					toX = isTB ? parentLayoutNode.x : parentLayoutNode.x + parentLayoutNode.w / 2 - 26;
					toY = parentLayoutNode.y + parentLayoutNode.h / 2;
				} else continue;
				if (sceneView && targetAnchorNode && !seenPortalIds.has(childSess.id)) {
					const offTop = targetAnchorNode.y + targetAnchorNode.h / 2 < sceneView.minY + 12;
					const offBottom = targetAnchorNode.y - targetAnchorNode.h / 2 > sceneView.maxY - 12;
					const offLeft = targetAnchorNode.x + targetAnchorNode.w / 2 < sceneView.minX + 12;
					const offRight = targetAnchorNode.x - targetAnchorNode.w / 2 > sceneView.maxX - 12;
					if (offTop || offBottom || offLeft || offRight) {
						seenPortalIds.add(childSess.id);
						const edge = offTop ? "top" : offBottom ? "bottom" : offLeft ? "left" : "right";
						const arrow = edge === "top" ? "↑" : edge === "bottom" ? "↓" : edge === "left" ? "←" : "→";
						const screenX = cam && canvasSize?.width ? Math.max(68, Math.min(canvasSize.width - 68, targetAnchorNode.x * cam.zoom + cam.x)) : null;
						viewportPortals.push({
							id: `vp-portal::reverse-spawn::${childSess.id}`,
							targetSessionId: childSess.id,
							relation: "spawn-child",
							edge,
							arrow,
							label: `${arrow} 子代理 · ${label}`,
							screenX,
							node: childLayoutNode || targetAnchorNode
						});
					}
				}
				const dx = toX - fromX;
				const dy = toY - fromY;
				let pathD = "";
				if (isTB) {
					const cx1 = fromX + Math.sign(dx || 1) * Math.max(24, Math.abs(dx) * .45);
					const cy1 = fromY + dy * .25;
					const cx2 = toX - Math.sign(dx || 1) * Math.max(24, Math.abs(dx) * .35);
					const cy2 = toY - dy * .25;
					pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${toX.toFixed(1)} ${toY.toFixed(1)}`;
				} else {
					const cx1 = fromX;
					const cy1 = fromY + Math.sign(dy || 1) * Math.max(24, Math.abs(dy) * .55);
					const cx2 = toX - Math.max(26, Math.abs(dx) * .32);
					const cy2 = toY;
					pathD = `M ${fromX.toFixed(1)} ${fromY.toFixed(1)} C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${toX.toFixed(1)} ${toY.toFixed(1)}`;
				}
				targets.push({
					childSessionId: childSess.id,
					childTitle: label,
					parentSessionId: parentSid,
					kind: isFork ? "fork" : "spawn",
					targetType,
					toX,
					toY,
					pathD,
					node: childLayoutNode
				});
			}
			if (targets.length === 0) return null;
			return {
				focusNodeId,
				parentSessionId: parentSid,
				locked: Boolean(locked),
				fromX,
				fromY,
				targets,
				viewportPortals
			};
		}
		function detectIntentActionHint(text) {
			const s = String(text || "").toLowerCase();
			if (!s) return "";
			if (/\bdecide\b|拍板|决策/.test(s)) return "decide";
			if (/\bfinish\b|\baccept\b|\bcomplete\b|完工|验收/.test(s)) return "finish";
			if (/\bassign\b|派单|委派/.test(s)) return "assign";
			if (/\btriage\b|分诊|拆解/.test(s)) return "triage";
			if (/\bcreate\b|新建|建树/.test(s)) return "create";
			if (/\bupdate\b|更新|推进/.test(s)) return "update";
			return "";
		}
		function computeIntentChapterOverlays({ layout, graph, expandedTrees = {}, intentLinks = {}, intentActivity = null, direction = "lr" }) {
			const empty = {
				bands: [],
				markers: [],
				atomIntentsByNodeId: /* @__PURE__ */ new Map()
			};
			if (!layout || !Array.isArray(layout.nodes) || layout.nodes.length === 0) return empty;
			const intentMetaById = /* @__PURE__ */ new Map();
			const intentsBySessionId = /* @__PURE__ */ new Map();
			const registerSessionTags = (sid, rawTags) => {
				if (!sid || !Array.isArray(rawTags)) return;
				let list = intentsBySessionId.get(sid);
				if (!list) {
					list = [];
					intentsBySessionId.set(sid, list);
				}
				const seen = new Set(list.map((t) => t.nodeId));
				for (const tag of rawTags) {
					if (!tag || !tag.nodeId) continue;
					const nid = String(tag.nodeId);
					const meta = {
						nodeId: nid,
						title: String(tag.title || nid),
						status: String(tag.status || "running"),
						isRunning: Boolean(tag.isRunning || String(tag.status || "").toLowerCase() === "running"),
						isActiveTurn: Boolean(tag.isActiveTurn)
					};
					if (!intentMetaById.has(nid)) intentMetaById.set(nid, meta);
					if (!seen.has(nid)) {
						seen.add(nid);
						list.push(meta);
					}
				}
			};
			if (intentLinks && typeof intentLinks === "object") for (const [sid, list] of Object.entries(intentLinks)) registerSessionTags(sid, list);
			for (const gn of graph?.nodes || []) if (gn && gn.kind === "session" && Array.isArray(gn.intentTags)) registerSessionTags(gn.id, gn.intentTags);
			const activitySpansBySession = intentActivity && typeof intentActivity.spansBySession === "object" ? intentActivity.spansBySession : null;
			const activityTouchesBySession = intentActivity && typeof intentActivity.touchesBySession === "object" ? intentActivity.touchesBySession : null;
			if (activitySpansBySession) for (const [sid, spans] of Object.entries(activitySpansBySession)) {
				if (!Array.isArray(spans)) continue;
				for (const sp of spans) {
					if (!sp || !Array.isArray(sp.nodes)) continue;
					for (const ne of sp.nodes) {
						if (!ne || !ne.nodeId) continue;
						const nid = String(ne.nodeId);
						if (!intentMetaById.has(nid)) intentMetaById.set(nid, {
							nodeId: nid,
							title: String(ne.title || nid),
							status: String(ne.status || "running"),
							isRunning: String(ne.status || "").toLowerCase() === "running"
						});
					}
				}
			}
			if (activityTouchesBySession) for (const touches of Object.values(activityTouchesBySession)) {
				if (!Array.isArray(touches)) continue;
				for (const tc of touches) {
					if (!tc || !tc.nodeId) continue;
					const nid = String(tc.nodeId);
					if (!intentMetaById.has(nid)) intentMetaById.set(nid, {
						nodeId: nid,
						title: String(tc.title || nid),
						status: String(tc.status || (tc.action === "finish" ? "accepted" : "running")),
						isRunning: String(tc.status || "").toLowerCase() === "running"
					});
				}
			}
			if (intentMetaById.size === 0) return empty;
			const knownIds = [...intentMetaById.keys()];
			const isTB = direction === "tb";
			const atomsBySession = /* @__PURE__ */ new Map();
			for (const n of layout.nodes) {
				if (!n || !n.sessionId || !isTickLikeNode(n)) continue;
				if (!atomsBySession.has(n.sessionId)) atomsBySession.set(n.sessionId, []);
				atomsBySession.get(n.sessionId).push(n);
			}
			const bands = [];
			const markers = [];
			const atomIntentsByNodeId = /* @__PURE__ */ new Map();
			for (const [sid, rawAtoms] of atomsBySession.entries()) {
				const atoms = [...rawAtoms].sort((a, b) => {
					const ca = isTB ? a.y - a.h / 2 : a.x - a.w / 2;
					const cb = isTB ? b.y - b.h / 2 : b.x - b.w / 2;
					if (Math.abs(ca - cb) > .01) return ca - cb;
					return String(a.id).localeCompare(String(b.id));
				});
				if (atoms.length === 0) continue;
				const parentTree = expandedTrees?.[sid] || null;
				const railMinFlow = Math.min(...atoms.map((a) => isTB ? a.y - a.h / 2 : a.x - a.w / 2));
				const railMaxFlow = Math.max(...atoms.map((a) => isTB ? a.y + a.h / 2 : a.x + a.w / 2));
				const defaultBaseRailCoord = isTB ? atoms[0].railX ?? atoms[0].x + atoms[0].w / 2 : atoms[0].railY ?? atoms[0].y - atoms[0].h / 2 + (atoms[0].valSpan || 0);
				const sessionSpans = Array.isArray(activitySpansBySession?.[sid]) ? activitySpansBySession[sid] : [];
				const sessionTouches = Array.isArray(activityTouchesBySession?.[sid]) ? activityTouchesBySession[sid] : [];
				const hasAuthoritativeActivity = sessionSpans.length > 0 || sessionTouches.length > 0;
				let rawItems = [];
				if (hasAuthoritativeActivity) {
					const resolvePlacementTurn = (p) => {
						if (!p || typeof p !== "object") return null;
						if (Number.isFinite(Number(p.turn)) && Number(p.turn) > 0) return Number(p.turn);
						if (Number.isFinite(Number(p.autoGroup?.turn)) && Number(p.autoGroup.turn) > 0) return Number(p.autoGroup.turn);
						return null;
					};
					const placementTurns = [];
					const placementTurnByPid = /* @__PURE__ */ new Map();
					const placementIdxByPid = /* @__PURE__ */ new Map();
					let firstVisIdx = -1;
					let lastVisIdx = -1;
					const visiblePidSet = /* @__PURE__ */ new Set();
					for (const a of atoms) {
						const pid = a.kind === "context" ? resolvePlacementId(a.placement) : String(a.ownerPlacementId || "");
						if (pid) visiblePidSet.add(pid);
					}
					if (parentTree && Array.isArray(parentTree.placements) && parentTree.placements.length > 0) {
						const nP = parentTree.placements.length;
						let lastKnown = null;
						for (let i = 0; i < nP; i++) {
							const p = parentTree.placements[i];
							const t = resolvePlacementTurn(p);
							if (t != null) lastKnown = t;
							placementTurns.push(lastKnown);
							const pid = resolvePlacementId(p);
							if (pid) {
								placementIdxByPid.set(pid, i);
								if (visiblePidSet.has(pid)) {
									if (firstVisIdx === -1) firstVisIdx = i;
									lastVisIdx = i;
								}
							}
						}
						const firstKnown = placementTurns.find((t) => t != null) ?? 1;
						for (let i = 0; i < nP; i++) {
							if (placementTurns[i] == null) placementTurns[i] = firstKnown;
							const pid = resolvePlacementId(parentTree.placements[i]);
							if (pid) placementTurnByPid.set(pid, placementTurns[i]);
						}
					}
					const atomTurns = [];
					let lastAtomTurn = null;
					for (const a of atoms) {
						const pid = a.kind === "context" ? resolvePlacementId(a.placement) : String(a.ownerPlacementId || "");
						let t = null;
						if (a.kind === "context") t = resolvePlacementTurn(a.placement);
						else if (a.kind === "container-child" && Number.isFinite(Number(a.item?.turn)) && Number(a.item.turn) > 0) t = Number(a.item.turn);
						if (t == null && pid && placementTurnByPid.has(pid)) t = placementTurnByPid.get(pid);
						if (t != null) lastAtomTurn = t;
						atomTurns.push(lastAtomTurn);
					}
					const firstAtomTurn = atomTurns.find((t) => t != null) ?? placementTurns[0] ?? 1;
					for (let i = 0; i < atomTurns.length; i++) if (atomTurns[i] == null) atomTurns[i] = firstAtomTurn;
					const maxSessionTurn = Math.max(1, ...atomTurns, ...placementTurns.length > 0 ? placementTurns : [1], Number(intentActivity?.currentTurnBySession?.[sid]) || 1);
					const pushAuthoritativeBand = ({ nodeId, title, status, startTurn, endTurn, isOpenSpan, hasExplicitFinish, finishTurn = null, closeReason = null, claimOnly = false, note = "" }) => {
						const meta = intentMetaById.get(nodeId) || {
							nodeId,
							title: title || nodeId,
							status: status || "running",
							isRunning: String(status || "").toLowerCase() === "running"
						};
						const stTurn = Math.max(1, Number(startTurn) || 1);
						const enTurn = Math.max(stTurn, Number(endTurn) || stTurn);
						let spanFirstIdx = -1;
						let spanLastIdx = -1;
						for (let i = 0; i < placementTurns.length; i++) {
							const pt = placementTurns[i];
							if (pt >= stTurn && pt <= enTurn) {
								if (spanFirstIdx === -1) spanFirstIdx = i;
								spanLastIdx = i;
							}
						}
						const hitAtoms = [];
						for (let i = 0; i < atoms.length; i++) {
							const at = atomTurns[i];
							if (at >= stTurn && at <= enTurn) {
								hitAtoms.push(atoms[i]);
								let aList = atomIntentsByNodeId.get(atoms[i].id);
								if (!aList) {
									aList = [];
									atomIntentsByNodeId.set(atoms[i].id, aList);
								}
								if (!aList.some((x) => x.nodeId === meta.nodeId)) aList.push(meta);
							}
						}
						if (hitAtoms.length === 0) {
							if (firstVisIdx < 0 || lastVisIdx < 0 || spanFirstIdx < 0 || spanLastIdx < 0) return;
							if (spanLastIdx < firstVisIdx || spanFirstIdx > lastVisIdx) return;
						}
						const openLead = firstVisIdx > 0 && spanFirstIdx >= 0 && spanFirstIdx < firstVisIdx;
						const continuesAfterWindow = lastVisIdx >= 0 && spanLastIdx >= 0 && spanLastIdx > lastVisIdx;
						const first = hitAtoms[0] || atoms[0];
						const last = hitAtoms[hitAtoms.length - 1] || atoms[atoms.length - 1];
						const baseRailCoord = hitAtoms.length > 0 ? isTB ? first.railX ?? first.x + first.w / 2 : first.railY ?? first.y - first.h / 2 + (first.valSpan || 0) : defaultBaseRailCoord;
						const isCompleted = Boolean(hasExplicitFinish || !isOpenSpan && (closeReason === "finished" || !isActiveSessionIntentStatus(meta.status)));
						const isRunning = !isCompleted && Boolean(isOpenSpan || meta.isRunning || String(meta.status || "").toLowerCase() === "running");
						let startFlow;
						let endFlow;
						if (hitAtoms.length > 0) {
							const rawMinFlow = Math.min(...hitAtoms.map((a) => isTB ? a.y - a.h / 2 : a.x - a.w / 2));
							const rawMaxFlow = Math.max(...hitAtoms.map((a) => isTB ? a.y + a.h / 2 : a.x + a.w / 2));
							startFlow = openLead ? railMinFlow : rawMinFlow;
							endFlow = continuesAfterWindow ? railMaxFlow : isCompleted ? Math.max(rawMaxFlow, startFlow + 8) : isOpenSpan ? Math.max(rawMaxFlow, railMaxFlow, startFlow + 14) : Math.max(rawMaxFlow, startFlow + 14);
						} else {
							startFlow = railMinFlow;
							endFlow = railMaxFlow;
						}
						const hasEndCap = isCompleted && !continuesAfterWindow;
						const turnRangeLabel = stTurn === enTurn ? `T${stTurn}` : `T${stTurn}–T${enTurn}`;
						const suffixParts = [];
						if (finishTurn) suffixParts.push(`T${finishTurn} 完工`);
						else if (isOpenSpan) suffixParts.push(claimOnly ? "已声明" : "进行中");
						if (note) suffixParts.push(note);
						const anchorSummary = suffixParts.length > 0 ? `${turnRangeLabel} · ${suffixParts.join(" · ")}` : turnRangeLabel;
						rawItems.push({
							kind: "band",
							sessionId: sid,
							nodeId: meta.nodeId,
							title: meta.title,
							status: meta.status,
							isRunning,
							isCompleted,
							hasEndCap,
							openTail: !hasEndCap,
							openLead,
							continuesAfterWindow,
							spansMiddle: hitAtoms.length === 0 && openLead && continuesAfterWindow,
							hitCount: hitAtoms.length,
							totalHits: spanFirstIdx >= 0 && spanLastIdx >= spanFirstIdx ? spanLastIdx - spanFirstIdx + 1 : hitAtoms.length,
							anchorSummary,
							minFlow: startFlow,
							maxFlow: endFlow,
							centerFlow: (startFlow + endFlow) / 2,
							baseRailCoord,
							atomIds: hitAtoms.map((a) => a.id),
							firstAtom: first,
							lastAtom: last,
							startTurn: stTurn,
							endTurn: enTurn,
							authoritative: true
						});
					};
					const coveredNodeTurns = /* @__PURE__ */ new Set();
					for (const sp of sessionSpans) {
						if (!sp || !Array.isArray(sp.nodes)) continue;
						const spStart = Math.max(1, Number(sp.startTurn) || 1);
						for (const ne of sp.nodes) {
							if (!ne || !ne.nodeId) continue;
							const hasFin = Number.isInteger(ne.finishTurn) && ne.finishTurn > 0;
							const isOpen = Boolean(sp.open && ne.active !== false && !hasFin);
							const spEnd = hasFin ? ne.finishTurn : !sp.open && sp.endTurn ? Number(sp.endTurn) : Math.max(Number(sp.lastTurn) || spStart, maxSessionTurn);
							pushAuthoritativeBand({
								nodeId: String(ne.nodeId),
								title: ne.title,
								status: ne.status,
								startTurn: spStart,
								endTurn: spEnd,
								isOpenSpan: isOpen,
								hasExplicitFinish: hasFin,
								finishTurn: hasFin ? ne.finishTurn : null,
								closeReason: sp.closeReason || null,
								claimOnly: Boolean(ne.claimOnly),
								note: sp.note || ""
							});
							for (let tt = spStart; tt <= spEnd; tt++) coveredNodeTurns.add(`${ne.nodeId}@${tt}`);
						}
					}
					for (const tc of sessionTouches) {
						if (!tc || tc.action !== "finish" || !tc.nodeId || !tc.turn) continue;
						const key = `${tc.nodeId}@${tc.turn}`;
						if (coveredNodeTurns.has(key)) continue;
						coveredNodeTurns.add(key);
						pushAuthoritativeBand({
							nodeId: String(tc.nodeId),
							title: tc.title,
							status: "accepted",
							startTurn: tc.turn,
							endTurn: tc.turn,
							isOpenSpan: false,
							hasExplicitFinish: true,
							finishTurn: tc.turn,
							closeReason: "finished"
						});
					}
				}
				if (!hasAuthoritativeActivity) {
					const spawnIntentsByPlacementId = /* @__PURE__ */ new Map();
					const childSessions = (graph?.nodes || []).filter((n) => {
						if (!n || n.kind !== "session" || n.id === sid) return false;
						return (n.parentId && n.parentId !== "WORKSPACE_ROOT" ? n.parentId : n.parentSession) === sid;
					});
					if (parentTree && childSessions.length > 0) for (const childSess of childSessions) {
						const childTags = intentsBySessionId.get(childSess.id);
						if (!childTags || childTags.length === 0) continue;
						const resolved = resolveSpawnEventForChildSession(childSess, parentTree, expandedTrees?.[childSess.id] || null);
						if (!resolved?.placementId) continue;
						if (!spawnIntentsByPlacementId.has(resolved.placementId)) spawnIntentsByPlacementId.set(resolved.placementId, []);
						const bucket = spawnIntentsByPlacementId.get(resolved.placementId);
						const childTitle = shortText(childSess.agentName || childSess.label || childSess.title || childSess.id, 18);
						for (const meta of childTags) bucket.push({
							meta,
							childTitle,
							childSess,
							resolved
						});
					}
					const hitsByIntentId = /* @__PURE__ */ new Map();
					const recordHit = (atom, meta, reason, actionHint = "", isStrong = false) => {
						if (!atom || !meta) return;
						let entry = hitsByIntentId.get(meta.nodeId);
						if (!entry) {
							entry = {
								meta,
								atoms: [],
								strongAtoms: [],
								atomIdSet: /* @__PURE__ */ new Set(),
								strongAtomIdSet: /* @__PURE__ */ new Set(),
								reasons: /* @__PURE__ */ new Set(),
								actions: /* @__PURE__ */ new Set()
							};
							hitsByIntentId.set(meta.nodeId, entry);
						}
						if (!entry.atomIdSet.has(atom.id)) {
							entry.atomIdSet.add(atom.id);
							entry.atoms.push(atom);
						}
						if (isStrong && !entry.strongAtomIdSet.has(atom.id)) {
							entry.strongAtomIdSet.add(atom.id);
							entry.strongAtoms.push(atom);
						}
						if (reason) entry.reasons.add(reason);
						if (actionHint) entry.actions.add(actionHint);
						let atomList = atomIntentsByNodeId.get(atom.id);
						if (!atomList) {
							atomList = [];
							atomIntentsByNodeId.set(atom.id, atomList);
						}
						if (!atomList.some((x) => x.nodeId === meta.nodeId)) atomList.push(meta);
					};
					const sessionActiveIntents = filterActiveSessionIntents(intentsBySessionId.get(sid) || []);
					for (const atom of atoms) {
						const textParts = [];
						const descs = [];
						if (atom.kind === "context" && atom.placement) {
							const p = atom.placement;
							if (p.toolName) textParts.push(String(p.toolName));
							if (p.title) textParts.push(String(p.title));
							if (p.summary) textParts.push(String(p.summary));
							if (p.preview) textParts.push(String(p.preview));
							if (p.compression?.summaryTitle) textParts.push(String(p.compression.summaryTitle));
							if (p.compression?.summaryPreview) textParts.push(String(p.compression.summaryPreview));
							if (Array.isArray(p.containerChildren) && p.containerChildren.length > 0) {
								collectSubtreeDescriptors(p.containerChildren, descs);
								for (const d of descs) {
									if (d.title) textParts.push(d.title);
									if (d.summary) textParts.push(d.summary);
								}
							}
						} else if (atom.kind === "container-child" && atom.item) {
							const it = atom.item;
							if (it.toolName) textParts.push(String(it.toolName));
							if (it.title) textParts.push(String(it.title));
							if (it.summary) textParts.push(String(it.summary));
							if (it.preview) textParts.push(String(it.preview));
							if (it.text) textParts.push(String(it.text));
							if (Array.isArray(it.children) && it.children.length > 0) {
								collectSubtreeDescriptors(it.children, descs);
								for (const d of descs) {
									if (d.title) textParts.push(d.title);
									if (d.summary) textParts.push(d.summary);
								}
							}
						}
						const combinedText = textParts.join("\n");
						const hasIntentToolCall = /\bintent_tree\b/i.test(combinedText);
						const actionHint = hasIntentToolCall ? detectIntentActionHint(combinedText) : "";
						let matchedDirect = false;
						if (combinedText) {
							const explicitMatches = combinedText.match(/\bN-[a-fA-F0-9]{6,}\b/g) || [];
							const seenHit = /* @__PURE__ */ new Set();
							for (const rawId of explicitMatches) {
								const meta = intentMetaById.get(rawId);
								if (meta && !seenHit.has(meta.nodeId)) {
									seenHit.add(meta.nodeId);
									matchedDirect = true;
									recordHit(atom, meta, hasIntentToolCall ? "intent_tree" : "nodeId", actionHint, hasIntentToolCall);
								}
							}
							if (hasIntentToolCall) {
								for (const kid of knownIds) {
									if (seenHit.has(kid)) continue;
									const meta = intentMetaById.get(kid);
									if (!meta) continue;
									if (combinedText.includes(kid) || meta.title.length >= 4 && combinedText.includes(meta.title)) {
										seenHit.add(kid);
										matchedDirect = true;
										recordHit(atom, meta, "intent_tree", actionHint, true);
									}
								}
								if (!matchedDirect && sessionActiveIntents.length === 1) recordHit(atom, sessionActiveIntents[0], "intent_tree", actionHint, true);
							}
						}
						const atomPid = atom.kind === "context" ? resolvePlacementId(atom.placement) : String(atom.ownerPlacementId || "");
						if (atomPid && spawnIntentsByPlacementId.has(atomPid)) {
							const candidates = spawnIntentsByPlacementId.get(atomPid);
							for (const cand of candidates) {
								if (atom.kind === "container-child") {
									const hay = combinedText.toLowerCase();
									if (![
										cand.childSess.id,
										cand.childSess.agentName,
										cand.childSess.title,
										cand.resolved.event?.childName
									].filter((v) => typeof v === "string" && v.trim().length >= 3).some((h) => hay.includes(h.trim().toLowerCase()))) continue;
								}
								recordHit(atom, cand.meta, `派生 ${cand.childTitle}`, "assign", true);
							}
						}
					}
					const fullSpanByIntentId = /* @__PURE__ */ new Map();
					let firstVisIdx = -1;
					let lastVisIdx = -1;
					const placementIdxByPid = /* @__PURE__ */ new Map();
					let totalPlacements = 0;
					if (parentTree && Array.isArray(parentTree.placements) && parentTree.placements.length > 0) {
						totalPlacements = parentTree.placements.length;
						const visiblePidSet = /* @__PURE__ */ new Set();
						for (const a of atoms) {
							const pid = a.kind === "context" ? resolvePlacementId(a.placement) : String(a.ownerPlacementId || "");
							if (pid) visiblePidSet.add(pid);
						}
						for (let i = 0; i < totalPlacements; i++) {
							const pid = resolvePlacementId(parentTree.placements[i]);
							if (pid) {
								placementIdxByPid.set(pid, i);
								if (visiblePidSet.has(pid)) {
									if (firstVisIdx === -1) firstVisIdx = i;
									lastVisIdx = i;
								}
							}
						}
						const recordFullHit = (idx, meta, reason, actionHint = "", isStrong = false) => {
							if (!meta) return;
							let sp = fullSpanByIntentId.get(meta.nodeId);
							if (!sp) {
								sp = {
									meta,
									firstIdx: idx,
									lastIdx: idx,
									lastStrongIdx: -1,
									totalHits: 0,
									reasons: /* @__PURE__ */ new Set(),
									actions: /* @__PURE__ */ new Set()
								};
								fullSpanByIntentId.set(meta.nodeId, sp);
							}
							if (idx < sp.firstIdx) sp.firstIdx = idx;
							if (idx > sp.lastIdx) sp.lastIdx = idx;
							if (isStrong && idx > sp.lastStrongIdx) sp.lastStrongIdx = idx;
							sp.totalHits += 1;
							if (reason) sp.reasons.add(reason);
							if (actionHint) sp.actions.add(actionHint);
						};
						for (let i = 0; i < totalPlacements; i++) {
							const p = parentTree.placements[i];
							if (!p) continue;
							const pid = resolvePlacementId(p);
							if (pid && spawnIntentsByPlacementId.has(pid)) for (const cand of spawnIntentsByPlacementId.get(pid)) recordFullHit(i, cand.meta, `派生 ${cand.childTitle}`, "assign", true);
							const parts = [];
							if (p.toolName) parts.push(String(p.toolName));
							if (p.title) parts.push(String(p.title));
							if (p.summary) parts.push(String(p.summary));
							if (p.preview) parts.push(String(p.preview));
							if (p.compression?.summaryTitle) parts.push(String(p.compression.summaryTitle));
							if (p.compression?.summaryPreview) parts.push(String(p.compression.summaryPreview));
							if (Array.isArray(p.containerChildren) && p.containerChildren.length > 0) {
								const pDescs = [];
								collectSubtreeDescriptors(p.containerChildren, pDescs);
								for (const d of pDescs) {
									if (d.title) parts.push(d.title);
									if (d.summary) parts.push(d.summary);
								}
							}
							if (parts.length === 0) continue;
							const txt = parts.join("\n");
							const hasTool = /\bintent_tree\b/i.test(txt);
							const act = hasTool ? detectIntentActionHint(txt) : "";
							const seenP = /* @__PURE__ */ new Set();
							let matchedP = false;
							const explicitMatches = txt.match(/\bN-[a-fA-F0-9]{6,}\b/g) || [];
							for (const rawId of explicitMatches) {
								const meta = intentMetaById.get(rawId);
								if (meta && !seenP.has(meta.nodeId)) {
									seenP.add(meta.nodeId);
									matchedP = true;
									recordFullHit(i, meta, hasTool ? "intent_tree" : "nodeId", act, hasTool);
								}
							}
							if (hasTool) {
								for (const kid of knownIds) {
									if (seenP.has(kid)) continue;
									const meta = intentMetaById.get(kid);
									if (!meta) continue;
									if (txt.includes(kid) || meta.title.length >= 4 && txt.includes(meta.title)) {
										seenP.add(kid);
										matchedP = true;
										recordFullHit(i, meta, "intent_tree", act, true);
									}
								}
								if (!matchedP && sessionActiveIntents.length === 1) recordFullHit(i, sessionActiveIntents[0], "intent_tree", act, true);
							}
						}
					}
					const candidateIntentIds = /* @__PURE__ */ new Set([...hitsByIntentId.keys(), ...fullSpanByIntentId.keys()]);
					if (candidateIntentIds.size === 0) continue;
					for (const nid of candidateIntentIds) {
						const visEntry = hitsByIntentId.get(nid) || null;
						const fullSpan = fullSpanByIntentId.get(nid) || null;
						const meta = visEntry?.meta || fullSpan?.meta;
						if (!meta) continue;
						const isCompleted = !isActiveSessionIntentStatus(meta.status);
						const isRunning = !isCompleted && (meta.isRunning || String(meta.status || "").toLowerCase() === "running");
						const strongCapIdx = isCompleted && fullSpan && fullSpan.lastStrongIdx >= 0 ? fullSpan.lastStrongIdx : -1;
						const effectiveFirstIdx = fullSpan ? fullSpan.firstIdx : firstVisIdx;
						const effectiveLastIdx = fullSpan ? isRunning ? Math.max(fullSpan.lastIdx, totalPlacements - 1) : strongCapIdx >= 0 ? strongCapIdx : fullSpan.lastIdx : lastVisIdx;
						let hitAtoms = visEntry?.atoms || [];
						if (strongCapIdx >= 0 && hitAtoms.length > 0) hitAtoms = hitAtoms.filter((a) => {
							const pid = a.kind === "context" ? resolvePlacementId(a.placement) : String(a.ownerPlacementId || "");
							const pIdx = pid ? placementIdxByPid.get(pid) : void 0;
							return pIdx === void 0 || pIdx <= strongCapIdx;
						});
						if (hitAtoms.length === 0) {
							if (firstVisIdx < 0 || lastVisIdx < 0) continue;
							if (effectiveLastIdx < firstVisIdx || effectiveFirstIdx > lastVisIdx) continue;
						}
						const openLead = firstVisIdx > 0 && fullSpan != null && effectiveFirstIdx < firstVisIdx;
						const continuesAfterWindow = lastVisIdx >= 0 && fullSpan != null && effectiveLastIdx > lastVisIdx;
						const first = hitAtoms[0] || atoms[0];
						const last = hitAtoms[hitAtoms.length - 1] || atoms[atoms.length - 1];
						const baseRailCoord = hitAtoms.length > 0 ? isTB ? first.railX ?? first.x + first.w / 2 : first.railY ?? first.y - first.h / 2 + (first.valSpan || 0) : defaultBaseRailCoord;
						let startFlow;
						let endFlow;
						if (hitAtoms.length > 0) {
							const rawMinFlow = Math.min(...hitAtoms.map((a) => isTB ? a.y - a.h / 2 : a.x - a.w / 2));
							const rawMaxFlow = Math.max(...hitAtoms.map((a) => isTB ? a.y + a.h / 2 : a.x + a.w / 2));
							startFlow = openLead ? railMinFlow : rawMinFlow;
							endFlow = continuesAfterWindow ? railMaxFlow : isCompleted ? Math.max(rawMaxFlow, startFlow + 8) : isRunning ? Math.max(rawMaxFlow, railMaxFlow, startFlow + 14) : Math.max(rawMaxFlow, startFlow + 14);
						} else {
							startFlow = railMinFlow;
							endFlow = railMaxFlow;
						}
						const hasEndCap = isCompleted && !continuesAfterWindow;
						const spansMiddle = hitAtoms.length === 0 && openLead && continuesAfterWindow;
						const reasonParts = [];
						const actions = [...visEntry?.actions || fullSpan?.actions || []];
						const reasons = [...visEntry?.reasons || fullSpan?.reasons || []];
						if (reasons.length > 0) reasonParts.push(reasons.slice(0, 2).join(" · "));
						if (actions.length > 0) reasonParts.push(actions.slice(0, 2).join("/"));
						const anchorSummary = hitAtoms.length > 0 ? `锚定 ${hitAtoms.length} 步${fullSpan && fullSpan.totalHits > hitAtoms.length ? `（全程 ${fullSpan.totalHits} 步）` : ""}${reasonParts.length > 0 ? ` · ${reasonParts.join(" · ")}` : ""}` : `贯穿当前窗口 · 全程第 ${effectiveFirstIdx + 1}–${effectiveLastIdx + 1} 步（共 ${fullSpan?.totalHits || 0} 步）`;
						rawItems.push({
							kind: "band",
							sessionId: sid,
							nodeId: meta.nodeId,
							title: meta.title,
							status: meta.status,
							isRunning,
							isCompleted,
							hasEndCap,
							openTail: !hasEndCap,
							openLead,
							continuesAfterWindow,
							spansMiddle,
							hitCount: hitAtoms.length,
							totalHits: fullSpan?.totalHits || hitAtoms.length,
							anchorSummary,
							minFlow: startFlow,
							maxFlow: endFlow,
							centerFlow: (startFlow + endFlow) / 2,
							baseRailCoord,
							atomIds: hitAtoms.map((a) => a.id),
							firstAtom: first,
							lastAtom: last
						});
					}
				}
				if (rawItems.length === 0) continue;
				rawItems.sort((a, b) => {
					if (Math.abs(a.minFlow - b.minFlow) > .5) return a.minFlow - b.minFlow;
					return b.maxFlow - b.minFlow - (a.maxFlow - a.minFlow);
				});
				const MAX_LANES = 8;
				const laneEnds = Array(MAX_LANES).fill(-Infinity);
				for (const item of rawItems) {
					let chosenLane = -1;
					for (let l = 0; l < MAX_LANES; l++) if (item.minFlow >= laneEnds[l] + 5) {
						chosenLane = l;
						break;
					}
					if (chosenLane === -1) {
						let bestEnd = Infinity;
						chosenLane = 0;
						for (let l = 0; l < MAX_LANES; l++) if (laneEnds[l] < bestEnd) {
							bestEnd = laneEnds[l];
							chosenLane = l;
						}
					}
					laneEnds[chosenLane] = Math.max(laneEnds[chosenLane], item.maxFlow + (item.hasEndCap ? 5 : 0));
					const trackOffset = 25.5 + chosenLane * 5.2;
					const trackCoord = isTB ? item.baseRailCoord - trackOffset : item.baseRailCoord + trackOffset;
					const spanLen = Math.max(6, item.maxFlow - item.minFlow);
					const placed = {
						...item,
						lane: chosenLane,
						x: isTB ? trackCoord : item.minFlow,
						y: isTB ? item.minFlow : trackCoord,
						w: isTB ? 2.6 : spanLen,
						h: isTB ? spanLen : 2.6,
						cx: isTB ? trackCoord : item.centerFlow,
						cy: isTB ? item.centerFlow : trackCoord,
						endX: isTB ? trackCoord : item.minFlow + spanLen,
						endY: isTB ? item.minFlow + spanLen : trackCoord
					};
					bands.push(placed);
				}
			}
			return {
				bands,
				markers,
				atomIntentsByNodeId
			};
		}
		const NOOP_USE_TAB_INFO = () => null;
		const NOOP_USE_SESSIONS = (selector) => selector(null);
		const NOOP_USE_WORKSPACES = (selector) => selector(null);
		function readCtxService(ctx, name) {
			if (!ctx) return null;
			try {
				if (typeof ctx.get === "function") {
					const val = ctx.get(name);
					if (val !== void 0 && val !== null) return val;
				}
			} catch {}
			try {
				if (ctx[name] !== void 0 && ctx[name] !== null) return ctx[name];
			} catch {}
			try {
				if (ctx.root && typeof ctx.root.get === "function") {
					const val = ctx.root.get(name);
					if (val !== void 0 && val !== null) return val;
				}
			} catch {}
			return null;
		}
		function findBranchLeafForPlacement(placements, startPid) {
			if (!Array.isArray(placements) || !startPid) return startPid;
			const kidsMap = /* @__PURE__ */ new Map();
			for (const p of placements) {
				const pid = resolvePlacementId(p);
				const par = p.parentId != null ? String(p.parentId) : null;
				if (par && par !== pid) {
					if (!kidsMap.has(par)) kidsMap.set(par, []);
					kidsMap.get(par).push(p);
				}
			}
			for (const list of kidsMap.values()) list.sort(compareCreatedDesc);
			let cur = String(startPid);
			const seen = /* @__PURE__ */ new Set();
			while (cur && !seen.has(cur)) {
				seen.add(cur);
				const kids = kidsMap.get(cur) || [];
				if (kids.length === 0) break;
				cur = resolvePlacementId(kids[0]);
			}
			return cur;
		}
		function NodeTreeApp(props) {
			const useTabInfoSafe = typeof props.useTabInfo === "function" ? props.useTabInfo : NOOP_USE_TAB_INFO;
			const useSessionsSafe = typeof props.useSessions === "function" ? props.useSessions : NOOP_USE_SESSIONS;
			const useWorkspacesSafe = typeof props.useWorkspaces === "function" ? props.useWorkspaces : NOOP_USE_WORKSPACES;
			const info = useTabInfoSafe();
			const tabVisible = info?.tab?.visible !== false;
			const fallbackSessionId = props.sessionId || props.sourceSessionId || info?.tab?.sourceSessionId || "";
			const liveMainSessionId = useSessionsSafe((state) => {
				const byId = state?.byId;
				if (!byId || typeof byId !== "object") return "";
				const retained = [];
				for (const row of Object.values(byId)) if (row && (row.retainedBy?.mainView ?? 0) > 0 && row.id) retained.push(row);
				if (retained.length === 1) return retained[0].id;
				if (retained.length > 1) {
					const urlSid = extractSessionIdFromLocation();
					if (urlSid && retained.some((r) => r.id === urlSid)) return urlSid;
					retained.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
					return retained[0].id;
				}
				return "";
			}) || "";
			const [externalActiveSid, setExternalActiveSid] = (0, react.useState)(() => extractSessionIdFromLocation() || extractSessionIdFromStoreObject(readCtxService(props.ctx, "sessions")) || "");
			(0, react.useEffect)(() => {
				if (typeof window === "undefined" || !tabVisible) return;
				const syncExternal = () => {
					if (typeof document !== "undefined" && document.hidden) return;
					const fromUrl = extractSessionIdFromLocation();
					const next = extractSessionIdFromStoreObject(readCtxService(props.ctx, "sessions")) || fromUrl || "";
					if (next) setExternalActiveSid((prev) => prev === next ? prev : next);
				};
				let timer = null;
				const updatePolling = () => {
					if (timer !== null) clearInterval(timer);
					timer = null;
					if (typeof document !== "undefined" && document.hidden) return;
					syncExternal();
					timer = setInterval(syncExternal, 450);
				};
				updatePolling();
				window.addEventListener("popstate", syncExternal);
				window.addEventListener("hashchange", syncExternal);
				if (typeof document !== "undefined") document.addEventListener("visibilitychange", updatePolling);
				return () => {
					window.removeEventListener("popstate", syncExternal);
					window.removeEventListener("hashchange", syncExternal);
					if (typeof document !== "undefined") document.removeEventListener("visibilitychange", updatePolling);
					if (timer !== null) clearInterval(timer);
				};
			}, [props.ctx, tabVisible]);
			const activeSid = liveMainSessionId || externalActiveSid || fallbackSessionId || "";
			const activeSidRef = (0, react.useRef)(activeSid);
			activeSidRef.current = activeSid;
			const jumpCoordinatorRef = (0, react.useRef)(null);
			if (!jumpCoordinatorRef.current) jumpCoordinatorRef.current = createJumpCoordinator();
			(0, react.useEffect)(() => () => {
				jumpCoordinatorRef.current?.cancelActive("unmount");
			}, []);
			const sessionCwd = useSessionsSafe((state) => {
				if (!activeSid) return "";
				return state?.byId?.[activeSid]?.cwd || "";
			}) || "";
			const browserRunningKey = useSessionsSafe((state) => extractRunningSessionIdsFromStore(state).join("")) || "";
			const liveSessionUpdatedKey = useSessionsSafe((state) => {
				const byId = state?.byId;
				if (!byId || typeof byId !== "object") return "";
				const parts = [];
				for (const row of Object.values(byId)) {
					if (!row || !row.id) continue;
					const rawTs = row.updatedAt ?? row.lastActivityAt ?? 0;
					const ts = typeof rawTs === "string" ? Date.parse(rawTs) : Number(rawTs);
					if (Number.isFinite(ts) && ts > 0) parts.push(`${row.id}=${Math.round(ts)}`);
				}
				parts.sort();
				return parts.join("|");
			}) || "";
			const liveUpdatedAtById = (0, react.useMemo)(() => {
				const map = /* @__PURE__ */ new Map();
				if (!liveSessionUpdatedKey) return map;
				for (const part of liveSessionUpdatedKey.split("|")) {
					const eq = part.lastIndexOf("=");
					if (eq <= 0) continue;
					const sid = part.slice(0, eq);
					const ts = Number(part.slice(eq + 1));
					if (sid && Number.isFinite(ts) && ts > 0) map.set(sid, ts);
				}
				return map;
			}, [liveSessionUpdatedKey]);
			const emptyWorkspacesRef = (0, react.useRef)([]);
			const storeWorkspaces = useWorkspacesSafe((state) => Array.isArray(state?.items) ? state.items : emptyWorkspacesRef.current) || emptyWorkspacesRef.current;
			const workspaceMatchBySession = (0, react.useMemo)(() => {
				if (!activeSid || !Array.isArray(storeWorkspaces)) return "";
				for (const ws of storeWorkspaces) if (ws?.path && Array.isArray(ws.sessionIds) && ws.sessionIds.includes(activeSid)) return ws.path;
				return "";
			}, [activeSid, storeWorkspaces]);
			const lastWorkspaceNodesRef = (0, react.useRef)({
				workspace: "",
				nodes: null
			});
			const knownWorkspaceForActive = activeSid && lastWorkspaceNodesRef.current.workspace && Array.isArray(lastWorkspaceNodesRef.current.nodes) && lastWorkspaceNodesRef.current.nodes.some((n) => n && n.id === activeSid) ? lastWorkspaceNodesRef.current.workspace : "";
			const effectiveWorkspace = sessionCwd || workspaceMatchBySession || knownWorkspaceForActive || "";
			const graphViewKey = resolveGraphViewKey(effectiveWorkspace, activeSid);
			const view = (0, react.useMemo)(() => {
				const graphUrl = effectiveWorkspace ? graphRequestUrl(effectiveWorkspace, "") : graphRequestUrl("", activeSid);
				return {
					graphUrl,
					initialGraph: nodeTreeSync.peek(graphUrl),
					pending: /* @__PURE__ */ new Map(),
					visible: false
				};
			}, [graphViewKey]);
			const [graphSnapshot, setGraph] = (0, react.useState)(null);
			const graph = graphSnapshot?.view === view ? graphSnapshot.data : view.initialGraph;
			if (effectiveWorkspace && Array.isArray(graph?.nodes) && graph.nodes.length > 0) lastWorkspaceNodesRef.current = {
				workspace: effectiveWorkspace,
				nodes: graph.nodes
			};
			const [loading, setLoading] = (0, react.useState)(false);
			const [error, setError] = (0, react.useState)("");
			const [selectedIds, setSelectedIds] = (0, react.useState)([]);
			const selectedIdsRef = (0, react.useRef)(selectedIds);
			selectedIdsRef.current = selectedIds;
			const [selectionAnchorId, setSelectionAnchorId] = (0, react.useState)(null);
			const selectionAnchorIdRef = (0, react.useRef)(null);
			selectionAnchorIdRef.current = selectionAnchorId;
			const [hoveredAnchorInfo, setHoveredAnchorInfo] = (0, react.useState)(null);
			const [hoveredIntentChapter, setHoveredIntentChapter] = (0, react.useState)(null);
			const [editBusy, setEditBusy] = (0, react.useState)(false);
			const [deleteConfirmState, setDeleteConfirmState] = (0, react.useState)(null);
			const [actionToast, setActionToast] = (0, react.useState)(null);
			const [commPopoverOpen, setCommPopoverOpen] = (0, react.useState)(false);
			const [reverseSpawnPopoverOpen, setReverseSpawnPopoverOpen] = (0, react.useState)(false);
			const [hoveredWingSide, setHoveredWingSide] = (0, react.useState)(null);
			const [clipboardState, setClipboardState] = (0, react.useState)(null);
			const [draftEditor, setDraftEditor] = (0, react.useState)(null);
			const [compressEditor, setCompressEditor] = (0, react.useState)(null);
			const draftEditorRef = (0, react.useRef)(null);
			draftEditorRef.current = draftEditor;
			const compressEditorRef = (0, react.useRef)(null);
			compressEditorRef.current = compressEditor;
			const compressAbortRef = (0, react.useRef)(null);
			const suppressNextContextMenuRef = (0, react.useRef)(false);
			const suppressContextMenuUntilRef = (0, react.useRef)(0);
			const actionToastTimerRef = (0, react.useRef)(null);
			const selectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
			const selectedIdSet = (0, react.useMemo)(() => new Set(selectedIds), [selectedIds]);
			const setSelectedId = (0, react.useCallback)((id) => {
				setDeleteConfirmState(null);
				setCommPopoverOpen(false);
				setReverseSpawnPopoverOpen(false);
				setHoveredAnchorInfo(null);
				setHoveredWingSide(null);
				setDraftEditor(null);
				setCompressEditor(null);
				if (!id) {
					selectionAnchorIdRef.current = null;
					setSelectedIds([]);
					setSelectionAnchorId(null);
				} else {
					selectionAnchorIdRef.current = id;
					setSelectedIds([id]);
					setSelectionAnchorId(id);
				}
			}, []);
			const clearSelection = (0, react.useCallback)(() => {
				selectionAnchorIdRef.current = null;
				setSelectedIds([]);
				setSelectionAnchorId(null);
				setDetailOpenId(null);
				setDeleteConfirmState(null);
				setCommPopoverOpen(false);
				setReverseSpawnPopoverOpen(false);
				setHoveredAnchorInfo(null);
				setHoveredWingSide(null);
				setDraftEditor(null);
				if (compressAbortRef.current) {
					try {
						compressAbortRef.current.abort();
					} catch {}
					compressAbortRef.current = null;
				}
				setCompressEditor(null);
			}, []);
			const [detailOpenId, setDetailOpenId] = (0, react.useState)(null);
			const [hoveredId, setHoveredId] = (0, react.useState)(null);
			const [portalHoverSessionId, setPortalHoverSessionId] = (0, react.useState)(null);
			const [pulsingNodeId, setPulsingNodeId] = (0, react.useState)(null);
			const [openIntentPopoverSid, setOpenIntentPopoverSid] = (0, react.useState)(null);
			const [intentLinksState, setIntentLinksState] = (0, react.useState)(() => {
				const ws = effectiveWorkspace || "";
				const globalMap = typeof window !== "undefined" ? window.__DSH_INTENT_TREE_LINKS__?.[ws] : null;
				return globalMap ? normalizeIntentLinksMap(globalMap) : {};
			});
			const [intentHierarchyState, setIntentHierarchyState] = (0, react.useState)(() => {
				const ws = effectiveWorkspace || "";
				return intentLinksSync.peekHierarchy(ws);
			});
			const [intentActivityState, setIntentActivityState] = (0, react.useState)(() => {
				const ws = effectiveWorkspace || "";
				return intentLinksSync.peekActivity(ws);
			});
			const [lensMode, setLensMode] = (0, react.useState)(() => {
				try {
					return localStorage.getItem("dsh.nt.lensMode") === "intent" ? "intent" : "time";
				} catch {
					return "time";
				}
			});
			const [activeIntentFilter, setActiveIntentFilter] = (0, react.useState)(null);
			const [collapsedIntentGroups, setCollapsedIntentGroups] = (0, react.useState)({});
			const updateLensMode = (0, react.useCallback)((nextMode) => {
				const m = nextMode === "intent" ? "intent" : "time";
				setLensMode(m);
				try {
					localStorage.setItem("dsh.nt.lensMode", m);
				} catch {}
			}, []);
			const toggleIntentGroupCollapse = (0, react.useCallback)((gid) => {
				if (!gid) return;
				setCollapsedIntentGroups((prev) => ({
					...prev,
					[gid]: !prev[gid]
				}));
			}, []);
			const [search, setSearch] = (0, react.useState)("");
			const [matchIdx, setMatchIdx] = (0, react.useState)(-1);
			const pendingFocusSessionIdRef = (0, react.useRef)(null);
			const suppressNextAutoFocusSidRef = (0, react.useRef)(null);
			const hoverLeaveGraceRef = (0, react.useRef)(null);
			const pulseTimerRef = (0, react.useRef)(null);
			(0, react.useEffect)(() => () => {
				if (hoverLeaveGraceRef.current) clearTimeout(hoverLeaveGraceRef.current);
				if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
				if (actionToastTimerRef.current) clearTimeout(actionToastTimerRef.current);
			}, []);
			const runningSessionIdSet = (0, react.useMemo)(() => {
				const set = /* @__PURE__ */ new Set();
				if (browserRunningKey) {
					for (const sid of browserRunningKey.split("")) if (sid) set.add(sid);
				}
				if (Array.isArray(graph?.runningSessionIds)) {
					for (const sid of graph.runningSessionIds) if (sid) set.add(String(sid));
				}
				if (Array.isArray(graph?.nodes)) {
					for (const n of graph.nodes) if (n && n.kind === "session" && n.isRunning === true && n.id) set.add(String(n.id));
				}
				return set;
			}, [browserRunningKey, graph]);
			const activeWorkspacePath = graph?.workspace || effectiveWorkspace || "";
			(0, react.useEffect)(() => {
				const ws = activeWorkspacePath;
				if (!ws) return;
				let cancelled = false;
				const readGlobal = () => {
					const raw = typeof window !== "undefined" ? window.__DSH_INTENT_TREE_LINKS__?.[ws] : null;
					return raw ? normalizeIntentLinksMap(raw) : null;
				};
				const initialGlobal = readGlobal();
				if (initialGlobal) setIntentLinksState(initialGlobal);
				else {
					const peeked = intentLinksSync.peek(ws);
					if (peeked) setIntentLinksState(peeked);
				}
				const onLinksUpdated = (ev) => {
					const detail = ev?.detail || {};
					if (detail.workspace && detail.workspace !== ws) return;
					const raw = detail.bySessionId || detail.links || detail.bySession || (typeof window !== "undefined" ? window.__DSH_INTENT_TREE_LINKS__?.[ws] : null);
					if (raw) setIntentLinksState(normalizeIntentLinksMap(raw));
					if (tabVisible && typeof fetch === "function") intentLinksSync.loadActivity(ws, { force: true }).then((act) => {
						if (!cancelled && act) setIntentActivityState(act);
					});
				};
				if (typeof window !== "undefined") window.addEventListener("dsh:intent-tree:links-updated", onLinksUpdated);
				if (tabVisible && typeof fetch === "function") {
					intentLinksSync.load(ws).then((fetched) => {
						if (cancelled || !fetched) return;
						const latestGlobal = readGlobal();
						setIntentLinksState(latestGlobal && Object.keys(latestGlobal).length > 0 ? {
							...fetched,
							...latestGlobal
						} : fetched);
						const peekedH = intentLinksSync.peekHierarchy(ws);
						if (peekedH) setIntentHierarchyState(peekedH);
					});
					intentLinksSync.loadActivity(ws).then((act) => {
						if (!cancelled && act) setIntentActivityState(act);
					});
					if (lensMode === "intent") intentLinksSync.loadHierarchy(ws).then((hier) => {
						if (!cancelled && hier) setIntentHierarchyState(hier);
					});
				}
				return () => {
					cancelled = true;
					if (typeof window !== "undefined") window.removeEventListener("dsh:intent-tree:links-updated", onLinksUpdated);
				};
			}, [
				activeWorkspacePath,
				tabVisible,
				lensMode
			]);
			const [treeCache, setTreeCache] = (0, react.useState)(() => {
				const cached = activeSid && nodeTreeSync.peek(treeRequestUrl(activeSid));
				return cached ? { [activeSid]: cached } : {};
			});
			const [expandedSessionIds, setExpandedSessionIds] = (0, react.useState)(() => activeSid ? { [activeSid]: true } : {});
			const [collapsedMountedRails, setCollapsedMountedRails] = (0, react.useState)({});
			const [autoMountedSessionIds, setAutoMountedSessionIds] = (0, react.useState)({});
			const [expandingIds, setExpandingIds] = (0, react.useState)({});
			const [expandedContainers, setExpandedContainers] = (0, react.useState)({});
			const [expandedRuns, setExpandedRuns] = (0, react.useState)({});
			const [selectedBranchTipBySession, setSelectedBranchTipBySession] = (0, react.useState)({});
			const branchSwitchSeqRef = (0, react.useRef)({});
			const confirmedBranchTipRef = (0, react.useRef)({});
			const [windowOffsets, setWindowOffsets] = (0, react.useState)({});
			const [expandedWindowGroups, setExpandedWindowGroups] = (0, react.useState)({});
			const [expandedSessionChildren, setExpandedSessionChildren] = (0, react.useState)({});
			const [collapsedSessionChildren, setCollapsedSessionChildren] = (0, react.useState)({});
			const [chatSnapshotPlacements, setChatSnapshotPlacements] = (0, react.useState)([]);
			const chatSnapshotActiveRef = (0, react.useRef)(false);
			const [domLivePlacements, setDomLivePlacements] = (0, react.useState)([]);
			const domLiveSigRef = (0, react.useRef)("");
			const [viewportState, setViewportState] = (0, react.useState)({
				visibleItems: [],
				anchorItem: null,
				scrollSeq: 0,
				scrollTop: 0,
				viewBounds: null
			});
			const [chatHoverTarget, setChatHoverTarget] = (0, react.useState)(null);
			const [chatPointerY, setChatPointerY] = (0, react.useState)(null);
			const lastOccIndexRef = (0, react.useRef)(null);
			const stableOverlayRef = (0, react.useRef)(null);
			const [canvasSize, setCanvasSize] = (0, react.useState)({
				width: 0,
				height: 0
			});
			const canvasRectRef = (0, react.useRef)(null);
			const canvasHoverWorldRef = (0, react.useRef)(null);
			const hoverFocusBoxRef = (0, react.useRef)(null);
			const hoverPtrElRef = (0, react.useRef)(null);
			const lastDocPointerRef = (0, react.useRef)({
				x: 0,
				y: 0,
				active: false
			});
			const lastCanvasPointerRef = (0, react.useRef)({
				clientX: 0,
				clientY: 0,
				inside: false
			});
			const canvasHoverRafRef = (0, react.useRef)(null);
			const [autoFollow, setAutoFollow] = (0, react.useState)(() => {
				try {
					if (typeof localStorage !== "undefined") {
						const raw = localStorage.getItem(AUTO_FOLLOW_STORAGE_KEY);
						if (raw === "0" || raw === "false") return false;
					}
				} catch {}
				return true;
			});
			const [dark, setDark] = (0, react.useState)(() => {
				try {
					return typeof localStorage !== "undefined" && localStorage.getItem(THEME_STORAGE_KEY) === "dark";
				} catch {
					return false;
				}
			});
			const [layoutDir, setLayoutDir] = (0, react.useState)(() => {
				try {
					return (typeof localStorage !== "undefined" ? localStorage.getItem(LAYOUT_DIR_STORAGE_KEY) : null) === "tb" ? "tb" : DEFAULT_LAYOUT_DIRECTION;
				} catch {
					return DEFAULT_LAYOUT_DIRECTION;
				}
			});
			const [tokenHeightCfg, setTokenHeightCfg] = (0, react.useState)(() => {
				try {
					if (typeof localStorage !== "undefined") {
						const raw = localStorage.getItem(TOKEN_HEIGHT_STORAGE_KEY) || localStorage.getItem(LEGACY_TOKEN_WIDTH_STORAGE_KEY);
						if (raw) return normalizeTokenHeightConfig(JSON.parse(raw));
					}
				} catch {}
				return { ...DEFAULT_TOKEN_HEIGHT_CFG };
			});
			const updateTokenHeightCfg = (0, react.useCallback)((updater) => {
				setTokenHeightCfg((prev) => {
					const next = normalizeTokenHeightConfig(typeof updater === "function" ? updater(prev) : {
						...prev,
						...updater
					});
					try {
						if (typeof localStorage !== "undefined") localStorage.setItem(TOKEN_HEIGHT_STORAGE_KEY, JSON.stringify(next));
					} catch {}
					return next;
				});
			}, []);
			const [itemGap, setItemGap] = (0, react.useState)(() => {
				try {
					if (typeof localStorage !== "undefined") {
						const raw = localStorage.getItem(ITEM_GAP_STORAGE_KEY);
						if (raw != null && raw !== "") return normalizeItemGap(Number(raw));
					}
				} catch {}
				return DEFAULT_ITEM_GAP;
			});
			const cycleItemGap = (0, react.useCallback)(() => {
				setItemGap((prev) => {
					const idx = ITEM_GAP_OPTIONS.indexOf(prev);
					const next = ITEM_GAP_OPTIONS[(idx + 1 + ITEM_GAP_OPTIONS.length) % ITEM_GAP_OPTIONS.length];
					try {
						if (typeof localStorage !== "undefined") localStorage.setItem(ITEM_GAP_STORAGE_KEY, String(next));
					} catch {}
					return next;
				});
			}, []);
			const toggleLayoutDir = (0, react.useCallback)(() => {
				setLayoutDir((prev) => {
					const next = prev === "lr" ? "tb" : "lr";
					try {
						if (typeof localStorage !== "undefined") localStorage.setItem(LAYOUT_DIR_STORAGE_KEY, next);
					} catch {}
					return next;
				});
			}, []);
			const toggleTheme = (0, react.useCallback)(() => {
				setDark((prev) => {
					const next = !prev;
					try {
						if (typeof localStorage !== "undefined") localStorage.setItem(THEME_STORAGE_KEY, next ? "dark" : "light");
					} catch {}
					return next;
				});
			}, []);
			const [cam, setCam] = (0, react.useState)({
				x: 24,
				y: 24,
				zoom: 1
			});
			const [grabbing, setGrabbing] = (0, react.useState)(false);
			const canvasRef = (0, react.useRef)(null);
			const sceneRef = (0, react.useRef)(null);
			const interactingTimerRef = (0, react.useRef)(null);
			const dragRef = (0, react.useRef)(null);
			const suppressClickRef = (0, react.useRef)(false);
			const suppressClickUntilRef = (0, react.useRef)(0);
			const animRef = (0, react.useRef)(null);
			const animTargetRef = (0, react.useRef)(null);
			const camRef = (0, react.useRef)(cam);
			const virtualWindowsRef = (0, react.useRef)([]);
			const windowOffsetsRef = (0, react.useRef)(windowOffsets);
			const expandedWindowGroupsRef = (0, react.useRef)(expandedWindowGroups);
			expandedWindowGroupsRef.current = expandedWindowGroups;
			const prevRailOffsetsRef = (0, react.useRef)({});
			const manualCameraRef = (0, react.useRef)(false);
			const currentProjectionRef = (0, react.useRef)(null);
			const followOnEnableRef = (0, react.useRef)(false);
			const svgGradInstanceRef = (0, react.useRef)(null);
			if (!svgGradInstanceRef.current) svgGradInstanceRef.current = nextSvgGradInstanceSeq++;
			(0, react.useRef)({});
			const expandedIdsRef = (0, react.useRef)(expandedSessionIds);
			expandedIdsRef.current = expandedSessionIds;
			const didAutoFitKeyRef = (0, react.useRef)("");
			const prevActiveSidRef = (0, react.useRef)(activeSid);
			const prevWorkspaceRef = (0, react.useRef)(effectiveWorkspace);
			const liveRefreshTimerRef = (0, react.useRef)(null);
			const syncingFromRightUntilRef = (0, react.useRef)(0);
			const expandedTreesRef = (0, react.useRef)({});
			camRef.current = cam;
			windowOffsetsRef.current = windowOffsets;
			const markSceneInteracting = (0, react.useCallback)(() => {
				const node = sceneRef.current;
				if (node) node.classList.add("is-interacting");
				if (interactingTimerRef.current) clearTimeout(interactingTimerRef.current);
				interactingTimerRef.current = setTimeout(() => {
					interactingTimerRef.current = null;
					sceneRef.current?.classList.remove("is-interacting");
				}, 140);
			}, []);
			(0, react.useEffect)(() => () => {
				if (interactingTimerRef.current) {
					clearTimeout(interactingTimerRef.current);
					interactingTimerRef.current = null;
				}
			}, []);
			const stopAnim = (0, react.useCallback)(() => {
				if (animRef.current) {
					cancelAnimationFrame(animRef.current);
					animRef.current = null;
				}
				animTargetRef.current = null;
			}, []);
			const animateCameraTo = (0, react.useCallback)((target, duration = 220) => {
				stopAnim();
				const safeTarget = {
					x: target.x,
					y: target.y,
					zoom: target.zoom
				};
				if (!duration || duration <= 0 || typeof requestAnimationFrame !== "function") {
					camRef.current = safeTarget;
					setCam(safeTarget);
					return;
				}
				animTargetRef.current = safeTarget;
				const start = { ...camRef.current };
				const t0 = performance.now();
				const step = (now) => {
					markSceneInteracting();
					const p = Math.min(1, (now - t0) / duration);
					const ease = 1 - Math.pow(1 - p, 3);
					setCam({
						x: start.x + (safeTarget.x - start.x) * ease,
						y: start.y + (safeTarget.y - start.y) * ease,
						zoom: start.zoom + (safeTarget.zoom - start.zoom) * ease
					});
					if (p < 1) animRef.current = requestAnimationFrame(step);
					else {
						animRef.current = null;
						animTargetRef.current = null;
					}
				};
				animRef.current = requestAnimationFrame(step);
			}, [stopAnim, markSceneInteracting]);
			const toggleAutoFollow = (0, react.useCallback)(() => {
				setAutoFollow((prev) => {
					const next = !prev;
					try {
						if (typeof localStorage !== "undefined") localStorage.setItem(AUTO_FOLLOW_STORAGE_KEY, next ? "1" : "0");
					} catch {}
					if (next) {
						manualCameraRef.current = false;
						followOnEnableRef.current = true;
					}
					return next;
				});
			}, []);
			const rendered = (0, react.useRef)(null);
			rendered.current = {
				graph,
				treeCache,
				error
			};
			const syncResource = (0, react.useCallback)(async (sessionId, { silent = false, refresh = false, invalidate = false } = {}) => {
				if (!view.visible || typeof document !== "undefined" && document.hidden) return null;
				const url = sessionId ? treeRequestUrl(sessionId) : view.graphUrl;
				const cached = nodeTreeSync.peek(url);
				const previous = view.pending.get(url);
				const promise = nodeTreeSync.load(url, {
					owner: view,
					refresh,
					invalidate
				});
				if (previous?.promise === promise) return promise.catch(() => null);
				const busy = previous?.busy || !silent && !cached;
				const task = {
					promise,
					busy
				};
				view.pending.set(url, task);
				if (busy && !previous?.busy) {
					if (sessionId) setExpandingIds((prev) => ({
						...prev,
						[sessionId]: true
					}));
					else setLoading(true);
				}
				if (!silent && rendered.current.error) setError("");
				try {
					const data = await promise;
					if (view.pending.get(url) !== task) return null;
					if (sessionId) {
						if (data !== rendered.current.treeCache[sessionId]) setTreeCache((prev) => prev[sessionId] === data ? prev : {
							...prev,
							[sessionId]: data
						});
					} else if (data !== rendered.current.graph) setGraph({
						view,
						data
					});
					return data;
				} catch (err) {
					if (view.pending.get(url) === task && err?.name !== "AbortError" && !silent && (!cached || refresh)) {
						const reason = err instanceof Error ? err.message : String(err);
						setError(sessionId ? `读取会话上下文树失败：${reason}` : reason);
					}
					return null;
				} finally {
					if (view.pending.get(url) === task) {
						view.pending.delete(url);
						if (busy && !sessionId) setLoading(false);
						if (busy && sessionId) setExpandingIds((prev) => {
							const next = { ...prev };
							delete next[sessionId];
							return next;
						});
					}
				}
			}, [view]);
			const fetchSessionTreeData = (0, react.useCallback)((sessionId, opts) => sessionId ? syncResource(sessionId, opts) : Promise.resolve(null), [syncResource]);
			const loadGraph = (0, react.useCallback)((refresh = false) => syncResource(null, { refresh }), [syncResource]);
			const revealAndFocusSession = (0, react.useCallback)((sid, { openRail = true, select = false, focusCamera = true, preserveZoom = true } = {}) => {
				const targetSid = String(sid || "").trim();
				if (!targetSid) return false;
				const plan = planSameWorkspaceSessionReveal({
					rawNodes: Array.isArray(rendered.current?.graph?.nodes) ? rendered.current.graph.nodes : [],
					targetSid,
					currentWindowOffsets: windowOffsetsRef.current,
					currentVirtualWindows: virtualWindowsRef.current,
					expandedWindowGroups: expandedWindowGroupsRef.current,
					virtualWindowSize: DEFAULT_VIRTUAL_WINDOW_SIZE,
					compareMain: compareUpdatedDesc,
					compareSub: compareCreatedDesc
				});
				if (plan.ancestors.length > 0) {
					setCollapsedSessionChildren((prev) => {
						let next = null;
						for (const anc of plan.ancestors) if (prev[anc]) {
							if (!next) next = { ...prev };
							delete next[anc];
						}
						return next || prev;
					});
					setExpandedSessionChildren((prev) => {
						let next = null;
						for (const anc of plan.ancestors) if (!prev[anc]) {
							if (!next) next = { ...prev };
							next[anc] = true;
						}
						return next || prev;
					});
				}
				if (openRail && plan.sessionsToExpand.length > 0) {
					setCollapsedMountedRails((prev) => {
						let next = null;
						for (const id of plan.sessionsToExpand) if (prev[id]) {
							if (!next) next = { ...prev };
							delete next[id];
						}
						return next || prev;
					});
					let expandedChanged = false;
					const nextExpandedRef = { ...expandedIdsRef.current || {} };
					for (const id of plan.sessionsToExpand) if (!nextExpandedRef[id]) {
						nextExpandedRef[id] = true;
						expandedChanged = true;
					}
					if (expandedChanged) {
						expandedIdsRef.current = nextExpandedRef;
						setExpandedSessionIds((prev) => {
							let next = null;
							for (const id of plan.sessionsToExpand) if (!prev[id]) {
								if (!next) next = { ...prev };
								next[id] = true;
							}
							return next || prev;
						});
					}
					const curCache = rendered.current?.treeCache || {};
					for (const id of plan.sessionsToExpand) {
						const cached = curCache[id] || nodeTreeSync.peek(treeRequestUrl(id));
						if (cached) {
							if (curCache[id] !== cached) setTreeCache((prev) => prev[id] === cached ? prev : {
								...prev,
								[id]: cached
							});
						} else if (view.visible && !(typeof document !== "undefined" && document.hidden)) fetchSessionTreeData(id, { silent: id !== targetSid });
					}
				}
				if (plan.windowOffsetUpdates) setWindowOffsets((prev) => {
					let next = null;
					for (const [pKey, desired] of Object.entries(plan.windowOffsetUpdates)) if (prev[pKey] !== desired) {
						if (!next) next = { ...prev };
						next[pKey] = desired;
					}
					return next || prev;
				});
				if (select) setSelectedId(targetSid);
				if (focusCamera) pendingFocusSessionIdRef.current = {
					sid: targetSid,
					waitForTree: Boolean(openRail),
					preserveZoom: Boolean(preserveZoom)
				};
				return plan.found;
			}, [view, fetchSessionTreeData]);
			(0, react.useEffect)(() => {
				if (typeof window === "undefined") return;
				const onFocusSession = (ev) => {
					const sid = ev?.detail?.sessionId ? String(ev.detail.sessionId).trim() : "";
					if (!sid) return;
					if (!(Array.isArray(rendered.current?.graph?.nodes) ? rendered.current.graph.nodes : []).some((n) => n && n.id === sid)) return;
					revealAndFocusSession(sid, {
						openRail: true,
						select: true,
						focusCamera: true,
						preserveZoom: false
					});
				};
				window.addEventListener("dsh:node-tree:focus-session", onFocusSession);
				return () => window.removeEventListener("dsh:node-tree:focus-session", onFocusSession);
			}, [revealAndFocusSession]);
			(0, react.useEffect)(() => {
				const sidChanged = prevActiveSidRef.current !== activeSid;
				const wsChanged = prevWorkspaceRef.current !== effectiveWorkspace;
				prevActiveSidRef.current = activeSid;
				prevWorkspaceRef.current = effectiveWorkspace;
				if (!Boolean(sidChanged && !wsChanged)) {
					didAutoFitKeyRef.current = "";
					manualCameraRef.current = false;
				}
				setSelectedId(null);
				setDetailOpenId(null);
				setViewportState({
					visibleItems: [],
					anchorItem: null,
					scrollSeq: 0
				});
				setChatHoverTarget(null);
				if (wsChanged) {
					setExpandedContainers({});
					setExpandedRuns({});
					setWindowOffsets({});
					prevRailOffsetsRef.current = {};
					if (activeSid) {
						setExpandedSessionIds({ [activeSid]: true });
						setCollapsedSessionChildren({});
					} else setExpandedSessionIds({});
					expandedIdsRef.current = activeSid ? { [activeSid]: true } : {};
				}
				if (activeSid && typeof document !== "undefined" && !chatSnapshotActiveRef.current) {
					const scanned = scanLiveChatDomPlacements(activeSid);
					const nextSig = `${activeSid}::${domPlacementsSignature(scanned)}`;
					if (nextSig !== domLiveSigRef.current) {
						domLiveSigRef.current = nextSig;
						setDomLivePlacements(scanned);
					}
				} else if (domLiveSigRef.current !== "") {
					domLiveSigRef.current = "";
					setDomLivePlacements([]);
				}
				if (sidChanged) {
					if (wsChanged) {
						const cached = activeSid && nodeTreeSync.peek(treeRequestUrl(activeSid));
						setTreeCache(cached ? { [activeSid]: cached } : {});
					} else if (activeSid) {
						const suppressCam = suppressNextAutoFocusSidRef.current === activeSid;
						if (suppressCam) suppressNextAutoFocusSidRef.current = null;
						revealAndFocusSession(activeSid, {
							openRail: true,
							select: false,
							focusCamera: !suppressCam,
							preserveZoom: true
						});
					}
				}
				setError("");
			}, [
				activeSid,
				effectiveWorkspace,
				revealAndFocusSession
			]);
			(0, react.useEffect)(() => {
				const pause = () => {
					view.visible = false;
					const hadBusy = [...view.pending.values()].some((task) => task.busy);
					view.pending.clear();
					nodeTreeSync.release(view);
					if (hadBusy) {
						setLoading(false);
						setExpandingIds({});
					}
				};
				const updateVisibility = () => {
					if (!tabVisible || typeof document !== "undefined" && document.hidden) {
						pause();
						return;
					}
					if (view.visible) return;
					view.visible = true;
					loadGraph();
					const curActiveSid = activeSidRef.current;
					if (curActiveSid) fetchSessionTreeData(curActiveSid);
					for (const sid of Object.keys(expandedIdsRef.current)) if (sid !== curActiveSid && expandedIdsRef.current[sid]) fetchSessionTreeData(sid, { silent: true });
				};
				updateVisibility();
				if (typeof document !== "undefined") document.addEventListener("visibilitychange", updateVisibility);
				return () => {
					if (typeof document !== "undefined") document.removeEventListener("visibilitychange", updateVisibility);
					pause();
				};
			}, [
				view,
				tabVisible,
				loadGraph,
				fetchSessionTreeData
			]);
			(0, react.useEffect)(() => {
				if (!view.visible || !activeSid || typeof document !== "undefined" && document.hidden) return;
				if (!expandedIdsRef.current?.[activeSid]) return;
				const cached = rendered.current?.treeCache?.[activeSid] || nodeTreeSync.peek(treeRequestUrl(activeSid));
				if (cached) {
					setTreeCache((prev) => prev[activeSid] === cached ? prev : {
						...prev,
						[activeSid]: cached
					});
					return;
				}
				fetchSessionTreeData(activeSid);
			}, [
				view,
				activeSid,
				fetchSessionTreeData
			]);
			(0, react.useEffect)(() => {
				setChatSnapshotPlacements([]);
				if (!activeSid || !props.ctx) {
					chatSnapshotActiveRef.current = false;
					return;
				}
				const sub = subscribeSessionChatSnapshot({
					ctx: props.ctx,
					sessionId: activeSid,
					onPlacements: (projected) => {
						setChatSnapshotPlacements(projected);
					},
					onTurnSettled: () => {
						fetchSessionTreeData(activeSid, { silent: true });
					}
				});
				chatSnapshotActiveRef.current = Boolean(sub.active);
				if (sub.active && domLiveSigRef.current !== "") {
					domLiveSigRef.current = "";
					setDomLivePlacements([]);
				}
				return () => {
					chatSnapshotActiveRef.current = false;
					sub.dispose();
				};
			}, [
				activeSid,
				props.ctx,
				fetchSessionTreeData
			]);
			const expandedTreesForLayout = (0, react.useMemo)(() => {
				const out = {};
				for (const sid of Object.keys(expandedSessionIds)) {
					if (!expandedSessionIds[sid]) continue;
					const cached = treeCache[sid];
					if (cached && Array.isArray(cached.placements) && cached.placements.length > 0) out[sid] = cached;
				}
				for (const sid of Object.keys(autoMountedSessionIds)) {
					if (!autoMountedSessionIds[sid] || collapsedMountedRails[sid] || out[sid]) continue;
					const cached = treeCache[sid];
					if (cached && Array.isArray(cached.placements) && cached.placements.length > 0) out[sid] = cached;
				}
				if (activeSid && expandedSessionIds[activeSid]) {
					if (chatSnapshotActiveRef.current) {
						if (chatSnapshotPlacements.length > 0) {
							const merged = mergeChatSnapshotTailPlacements(out[activeSid], chatSnapshotPlacements, activeSid);
							if (merged) out[activeSid] = merged;
						}
					} else if (domLivePlacements.length > 0) {
						const merged = mergeDomLiveTailPlacements(out[activeSid], domLivePlacements, activeSid);
						if (merged) out[activeSid] = merged;
					}
				}
				return out;
			}, [
				expandedSessionIds,
				autoMountedSessionIds,
				collapsedMountedRails,
				treeCache,
				activeSid,
				chatSnapshotPlacements,
				domLivePlacements
			]);
			expandedTreesRef.current = expandedTreesForLayout;
			const syncExpandedFromChatDom = (0, react.useCallback)(() => {
				if (typeof document === "undefined" || !activeSid) return;
				if (Date.now() < syncingFromRightUntilRef.current) return;
				const tree = expandedTreesRef.current?.[activeSid];
				const placements = Array.isArray(tree?.placements) ? tree.placements : [];
				if (!placements.length) return;
				const updates = {};
				let changed = false;
				const inspectNestedChildren = (ownerEl, children, parentTreeId, parentSlotPath) => {
					if (!ownerEl || !Array.isArray(children) || !children.length) return;
					for (const ch of children) {
						if (!ch) continue;
						const ck = ch.containerKind || null;
						if (ck !== "compression" && ck !== "group" && ck !== "auto-group") continue;
						const key = ch.key || `${parentTreeId}/${ch.slotId || ch.position || 0}`;
						const cid = `cchild::${activeSid}::${key}`;
						const nextSlotPath = ch.slotId ? [...parentSlotPath, String(ch.slotId)] : [...parentSlotPath];
						const childEl = findNestedBlockDom(ownerEl, nextSlotPath, ch);
						if (!childEl) continue;
						const exp = readChatContainerExpanded(childEl, ck === "compression");
						if (exp !== null) {
							updates[cid] = exp;
							if (exp && Array.isArray(ch.children) && ch.children.length > 0) inspectNestedChildren(childEl, ch.children, cid, nextSlotPath);
						}
					}
				};
				for (const p of placements) {
					const isComp = isCompressionPlacement(p);
					const isGrp = isGroupPlacement(p);
					if (!isComp && !isGrp) continue;
					const pid = resolvePlacementId(p);
					if (!pid) continue;
					const cid = `ctx::${activeSid}::${pid}`;
					if (!isComp && isNativeChatProcessPlacement(p)) {
						const nativeState = readNativeProcessExpandedState(p);
						if (nativeState.found && nativeState.expanded !== null) updates[cid] = nativeState.expanded;
						continue;
					}
					let el = null;
					if (!pid.startsWith("dom_") && !pid.startsWith("log_")) el = document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"]:not([data-window-placeholder])`);
					else if (pid.startsWith("dom_grp_")) {
						const gk = pid.slice(8);
						el = document.querySelector(`[data-chat-group-key="${escapeCssAttrValue(gk)}"]`);
					} else el = findChatDomTargetForPlacement(p);
					if (!el || isInsideNodeTreePanel(el)) continue;
					const exp = readChatContainerExpanded(el, isComp);
					if (exp !== null) {
						updates[cid] = exp;
						if (exp && Array.isArray(p.containerChildren) && p.containerChildren.length > 0) inspectNestedChildren(el, p.containerChildren, cid, []);
					}
				}
				const keys = Object.keys(updates);
				if (!keys.length) return;
				setExpandedContainers((prev) => {
					let next = null;
					for (const k of keys) {
						const want = Boolean(updates[k]);
						if (Boolean(prev[k]) !== want) {
							if (!next) next = { ...prev };
							if (want) next[k] = true;
							else delete next[k];
							changed = true;
						}
					}
					return changed && next ? next : prev;
				});
			}, [activeSid]);
			const activeTreeRefreshed = activeSid ? expandedTreesForLayout[activeSid] : null;
			(0, react.useEffect)(() => {
				if (!activeSid || !activeTreeRefreshed) return;
				const t = setTimeout(() => syncExpandedFromChatDom(), 40);
				return () => clearTimeout(t);
			}, [
				activeSid,
				activeTreeRefreshed,
				syncExpandedFromChatDom
			]);
			(0, react.useEffect)(() => {
				if (typeof document === "undefined" || !activeSid) return;
				let scrollRaf = null;
				let hoverRaf = null;
				let pendingHoverEvent = null;
				let pendingChatScroll = false;
				let clickedY = null;
				let cachedRoot = null;
				let cachedAnchors = null;
				const takeCamera = (e) => {
					if (e.target?.closest?.(".nt-root") && canvasRef.current?.parentElement?.contains(e.target)) manualCameraRef.current = true;
				};
				document.addEventListener("mousedown", takeCamera, true);
				document.addEventListener("pointerdown", takeCamera, true);
				document.addEventListener("wheel", takeCamera, {
					passive: true,
					capture: true
				});
				const descriptorSig = (d) => {
					if (!d) return "";
					const sf = Number.isFinite(Number(d.startFrac)) ? Math.round(Number(d.startFrac) * 100) : 0;
					const ef = Number.isFinite(Number(d.endFrac)) ? Math.round(Number(d.endFrac) * 100) : 100;
					const psf = Number.isFinite(Number(d.parentStartFrac)) ? Math.round(Number(d.parentStartFrac) * 100) : "";
					const pef = Number.isFinite(Number(d.parentEndFrac)) ? Math.round(Number(d.parentEndFrac) * 100) : "";
					const tsf = Number.isFinite(Number(d.turnStartFrac)) ? Math.round(Number(d.turnStartFrac) * 100) : "";
					const tef = Number.isFinite(Number(d.turnEndFrac)) ? Math.round(Number(d.turnEndFrac) * 100) : "";
					const pf = Number.isFinite(Number(d.pointerFrac)) ? Math.round(Number(d.pointerFrac) * 100) : 50;
					const dt = Number.isFinite(Number(d.domTop)) ? Math.round(Number(d.domTop) / 4) : 0;
					const db = Number.isFinite(Number(d.domBottom)) ? Math.round(Number(d.domBottom) / 4) : 0;
					return `${d.occurrenceKey}|${d.placementId}|${d.nodeId}|${d.callId || ""}|${d.groupKey || ""}|${d.turn ?? ""}|${d.turnIndex ?? ""}/${d.turnCount ?? ""}|${d.kind}|${d.textSnippet}|${sf}:${ef}:${pf}|${psf}:${pef}|${tsf}:${tef}|${dt}:${db}`;
				};
				const sampleChatHoverAtPoint = (clientX, clientY, fallbackTarget = null, clearOnMiss = true) => {
					if (typeof document === "undefined") return;
					let hitEl = null;
					if (Number.isFinite(clientX) && Number.isFinite(clientY) && typeof document.elementFromPoint === "function") hitEl = document.elementFromPoint(clientX, clientY);
					if (!hitEl) hitEl = fallbackTarget;
					if (!hitEl || isInsideNodeTreePanel(hitEl)) {
						if (clearOnMiss || hitEl && isInsideNodeTreePanel(hitEl)) {
							setChatHoverTarget((prev) => prev ? null : prev);
							setChatPointerY((prev) => prev !== null ? null : prev);
						}
						return;
					}
					if (Number.isFinite(clientY)) {
						const roundedY = Math.round(clientY);
						setChatPointerY((prev) => prev === roundedY ? prev : roundedY);
					}
					const desc = findDeepestChatDescriptorFromTarget(hitEl, Number.isFinite(clientY) ? clientY : null);
					if (!desc && !clearOnMiss) return;
					const sig = descriptorSig(desc);
					setChatHoverTarget((prev) => {
						if (descriptorSig(prev) === sig) return prev;
						return desc;
					});
				};
				const updateViewportHighlight = (fromScroll = false) => {
					scrollRaf = null;
					const isScrollDriven = Boolean(fromScroll || pendingChatScroll);
					pendingChatScroll = false;
					if (isScrollDriven && lastDocPointerRef.current.active) sampleChatHoverAtPoint(lastDocPointerRef.current.x, lastDocPointerRef.current.y, null, true);
					let bounds = getChatViewportBounds([], activeSid);
					const root = bounds.scroller || document;
					const hasDetachedAnchor = Array.isArray(cachedAnchors) && cachedAnchors.some((el) => el && el.isConnected === false);
					if (root !== cachedRoot || !cachedAnchors || hasDetachedAnchor) {
						cachedRoot = root;
						cachedAnchors = queryViewportChatElements(root);
					}
					const els = cachedAnchors;
					if (!bounds.scroller && els.length) bounds = getChatViewportBounds(els, activeSid);
					const { viewTop, viewBottom } = bounds;
					const readingCenter = clickedY ?? bounds.readingCenter;
					const nextScrollTop = Number(bounds.scroller?.scrollTop) || 0;
					const nextViewBounds = {
						top: viewTop,
						bottom: viewBottom
					};
					const viewBoundsKey = `${Math.round(viewTop)}:${Math.round(viewBottom)}`;
					const emitEmptyViewportFrame = () => {
						const emptySig = `empty|${viewBoundsKey}`;
						setViewportState((prev) => {
							const nextScrollSeq = isScrollDriven ? (prev.scrollSeq || 0) + 1 : prev.scrollSeq || 0;
							if (prev._sig === emptySig && nextScrollSeq === (prev.scrollSeq || 0)) return prev;
							return {
								visibleItems: [],
								anchorItem: null,
								_sig: emptySig,
								scrollSeq: nextScrollSeq,
								scrollTop: nextScrollTop,
								viewBounds: nextViewBounds,
								revision: prev.revision
							};
						});
					};
					if (!els.length) {
						emitEmptyViewportFrame();
						return;
					}
					const allMeasured = [];
					const rawVisibleRecords = [];
					for (const el of els) {
						const r = el.getBoundingClientRect();
						if (r.height <= 0) continue;
						allMeasured.push({
							el,
							r
						});
						const fr = computeElementViewportFractions(r, viewTop, viewBottom);
						if (!fr.visible) continue;
						const desc = extractChatElementDescriptor(el, bounds, readingCenter, r);
						if (!desc) continue;
						desc.startFrac = fr.startFrac;
						desc.endFrac = fr.endFrac;
						rawVisibleRecords.push({
							el,
							r,
							desc
						});
					}
					const prunedRecords = pruneSupersededViewportElements(rawVisibleRecords);
					const visibleTurns = /* @__PURE__ */ new Set();
					for (let i = 0; i < prunedRecords.length; i++) {
						const t = Number(prunedRecords[i]?.desc?.turn || 0);
						if (t > 0) visibleTurns.add(t);
					}
					if (visibleTurns.size > 0) {
						const allElSet = new Set(allMeasured.map((m) => m.el));
						const supersededAll = /* @__PURE__ */ new Set();
						for (let i = 0; i < allMeasured.length; i++) {
							let cur = allMeasured[i].el?.parentElement || null;
							while (cur) {
								if (allElSet.has(cur)) supersededAll.add(cur);
								cur = cur.parentElement || null;
							}
						}
						const turnMembers = /* @__PURE__ */ new Map();
						for (let i = 0; i < allMeasured.length; i++) {
							const m = allMeasured[i];
							if (supersededAll.has(m.el)) continue;
							const turnHost = m.el.hasAttribute?.("data-chat-turn") ? m.el : typeof m.el.closest === "function" ? m.el.closest("[data-chat-turn]") : null;
							const rawT = turnHost ? turnHost.getAttribute("data-chat-turn") : null;
							const t = rawT != null && Number.isFinite(Number(rawT)) ? Number(rawT) : 0;
							if (!visibleTurns.has(t)) continue;
							const bucketKey = `${t}::${inferDomElementKind(m.el) === "user" ? "user" : "nonuser"}`;
							let arr = turnMembers.get(bucketKey);
							if (!arr) {
								arr = [];
								turnMembers.set(bucketKey, arr);
							}
							arr.push(m);
						}
						const turnElMeta = /* @__PURE__ */ new Map();
						for (const [, arr] of turnMembers.entries()) {
							if (arr.length <= 1) continue;
							let minTop = Infinity;
							let maxBot = -Infinity;
							for (let i = 0; i < arr.length; i++) {
								const top = arr[i].r.top;
								const bot = Number.isFinite(arr[i].r.bottom) ? arr[i].r.bottom : top + arr[i].r.height;
								if (top < minTop) minTop = top;
								if (bot > maxBot) maxBot = bot;
							}
							const spanH = Math.max(1, maxBot - minTop);
							const turnStartFrac = Math.max(0, Math.min(1, (viewTop - minTop) / spanH));
							const turnEndFrac = Math.max(turnStartFrac, Math.min(1, (viewBottom - minTop) / spanH));
							for (let i = 0; i < arr.length; i++) turnElMeta.set(arr[i].el, {
								turnIndex: i,
								turnCount: arr.length,
								turnDomTop: minTop,
								turnDomBottom: maxBot,
								turnStartFrac,
								turnEndFrac
							});
						}
						for (let i = 0; i < prunedRecords.length; i++) {
							const rec = prunedRecords[i];
							const meta = turnElMeta.get(rec.el);
							if (meta && rec.desc) {
								rec.desc.turnIndex = meta.turnIndex;
								rec.desc.turnCount = meta.turnCount;
								rec.desc.turnDomTop = meta.turnDomTop;
								rec.desc.turnDomBottom = meta.turnDomBottom;
								rec.desc.turnStartFrac = meta.turnStartFrac;
								rec.desc.turnEndFrac = meta.turnEndFrac;
							}
						}
					}
					const visibleItems = [];
					const seenKeys = /* @__PURE__ */ new Set();
					let bestItem = null;
					let bestDist = Infinity;
					for (const { r, desc } of prunedRecords) {
						const sig = descriptorSig(desc);
						if (!seenKeys.has(sig)) {
							seenKeys.add(sig);
							visibleItems.push(desc);
						}
						const dist = r.top <= readingCenter && r.bottom >= readingCenter ? 0 : Math.min(Math.abs(r.top - readingCenter), Math.abs(r.bottom - readingCenter));
						const isDeeperChild = Boolean(desc.occurrenceKey && desc.occurrenceKey.includes("/"));
						const bestIsDeeper = Boolean(bestItem?.occurrenceKey && bestItem.occurrenceKey.includes("/"));
						if (dist < bestDist || dist === bestDist && isDeeperChild && !bestIsDeeper) {
							bestDist = dist;
							bestItem = desc;
						}
					}
					if (!visibleItems.length) {
						emitEmptyViewportFrame();
						return;
					}
					const projection = currentProjectionRef.current;
					const nextSig = `${viewBoundsKey}##${descriptorSig(bestItem)}##${visibleItems.map(descriptorSig).join(";;")}`;
					setViewportState((prev) => {
						const nextScrollSeq = isScrollDriven ? (prev.scrollSeq || 0) + 1 : prev.scrollSeq || 0;
						if (prev._sig === nextSig && nextScrollSeq === (prev.scrollSeq || 0)) return prev;
						const revision = projectionRevision(prev.revision, visibleItems, bestItem, projection, activeSid);
						return {
							visibleItems,
							anchorItem: bestItem,
							_sig: nextSig,
							scrollSeq: nextScrollSeq,
							scrollTop: nextScrollTop,
							viewBounds: nextViewBounds,
							revision
						};
					});
				};
				const scheduleViewportHighlight = () => {
					if (!scrollRaf) {
						if (typeof requestAnimationFrame === "function") scrollRaf = requestAnimationFrame(() => updateViewportHighlight(false));
						else updateViewportHighlight(false);
					}
				};
				const flushPointerHover = () => {
					hoverRaf = null;
					const ev = pendingHoverEvent;
					pendingHoverEvent = null;
					if (!ev) return;
					const cx = Number.isFinite(ev.clientX) ? ev.clientX : lastDocPointerRef.current.x;
					const cy = Number.isFinite(ev.clientY) ? ev.clientY : lastDocPointerRef.current.y;
					sampleChatHoverAtPoint(cx, cy, ev.target || null);
				};
				const scheduleHoverSample = (ev = null) => {
					if (ev) pendingHoverEvent = ev;
					else if (!pendingHoverEvent && lastDocPointerRef.current.active) pendingHoverEvent = {
						clientX: lastDocPointerRef.current.x,
						clientY: lastDocPointerRef.current.y,
						target: null
					};
					if (!hoverRaf && typeof requestAnimationFrame === "function") hoverRaf = requestAnimationFrame(flushPointerHover);
					else if (typeof requestAnimationFrame !== "function") flushPointerHover();
				};
				const onPointerMoveCapture = (e) => {
					if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) lastDocPointerRef.current = {
						x: e.clientX,
						y: e.clientY,
						active: true
					};
					scheduleHoverSample(e);
				};
				const onWheelHoverCapture = (e) => {
					if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) lastDocPointerRef.current = {
						x: e.clientX,
						y: e.clientY,
						active: true
					};
					if (e && e.target && isInsideNodeTreePanel(e.target)) return;
					scheduleHoverSample(e);
				};
				const onWindowPointerLeave = () => {
					lastDocPointerRef.current.active = false;
					setChatHoverTarget((prev) => prev ? null : prev);
					setChatPointerY((prev) => prev !== null ? null : prev);
				};
				const isEditableTarget = (el) => {
					if (!el || typeof el !== "object") return false;
					const tag = String(el.tagName || "").toUpperCase();
					if (tag === "TEXTAREA" || tag === "INPUT" || tag === "SELECT") return true;
					if (el.isContentEditable) return true;
					return Boolean(el.closest?.("textarea, input, select, [contenteditable=\"true\"], [data-composer]"));
				};
				const onChatScrollCapture = (e) => {
					if (e && e.target && isInsideNodeTreePanel(e.target)) return;
					if (!e || e.type !== "scroll" || dragRef.current) return;
					const target = e.target;
					if (isEditableTarget(target)) return;
					if (!target?.matches?.("[data-conversation-scroll]")) return;
					cachedAnchors = null;
					clickedY = null;
					manualCameraRef.current = false;
					if (Object.keys(windowOffsetsRef.current).length) setWindowOffsets((prev) => releaseChatRailOffsets(prev, activeSid));
					pendingChatScroll = true;
					scheduleViewportHighlight();
				};
				const onWindowResize = () => {
					scheduleViewportHighlight();
				};
				document.addEventListener("scroll", onChatScrollCapture, true);
				document.addEventListener("wheel", onWheelHoverCapture, {
					passive: true,
					capture: true
				});
				document.addEventListener("pointermove", onPointerMoveCapture, {
					passive: true,
					capture: true
				});
				document.addEventListener("pointerleave", onWindowPointerLeave);
				if (typeof window !== "undefined") {
					window.addEventListener("blur", onWindowPointerLeave);
					window.addEventListener("resize", onWindowResize, { passive: true });
				}
				updateViewportHighlight(false);
				let observer = null;
				let observedRoot = null;
				let chatResizeObserver = null;
				let observedResizeTargets = /* @__PURE__ */ new Set();
				let resizeViewportTimer = null;
				let resizeTargetSyncTimer = null;
				const scheduleThrottledResizeViewport = () => {
					if (resizeViewportTimer) return;
					resizeViewportTimer = setTimeout(() => {
						resizeViewportTimer = null;
						scheduleViewportHighlight();
					}, 64);
				};
				const syncChatResizeTargets = () => {
					if (typeof ResizeObserver === "undefined") return;
					if (!chatResizeObserver) chatResizeObserver = new ResizeObserver(() => {
						scheduleThrottledResizeViewport();
					});
					const scroller = getChatViewportBounds([], activeSid).scroller;
					const nextTargets = /* @__PURE__ */ new Set();
					if (scroller) {
						nextTargets.add(scroller);
						if (scroller.firstElementChild) nextTargets.add(scroller.firstElementChild);
						const activeTurnNodes = scroller.querySelectorAll?.("[data-chat-turn], [data-chat-flow-kind], [data-message-bubble], [data-context-block]");
						if (activeTurnNodes && activeTurnNodes.length > 0) {
							const startIdx = Math.max(0, activeTurnNodes.length - 3);
							for (let i = startIdx; i < activeTurnNodes.length; i++) nextTargets.add(activeTurnNodes[i]);
						}
					}
					for (const oldEl of observedResizeTargets) if (!nextTargets.has(oldEl)) chatResizeObserver.unobserve(oldEl);
					for (const newEl of nextTargets) if (!observedResizeTargets.has(newEl)) chatResizeObserver.observe(newEl);
					observedResizeTargets = nextTargets;
				};
				const scheduleSyncChatResizeTargets = (delay = 350) => {
					if (resizeTargetSyncTimer) return;
					resizeTargetSyncTimer = setTimeout(() => {
						resizeTargetSyncTimer = null;
						syncChatResizeTargets();
					}, delay);
				};
				syncChatResizeTargets();
				let expandSyncTimer = null;
				const scheduleExpandSync = (delay = 90) => {
					if (expandSyncTimer) clearTimeout(expandSyncTimer);
					expandSyncTimer = setTimeout(() => {
						expandSyncTimer = null;
						syncExpandedFromChatDom();
					}, delay);
				};
				let expandSettleTimer = null;
				const onChatClickCapture = (e) => {
					if (!e || !e.target || isInsideNodeTreePanel(e.target)) return;
					if (e.target.closest?.("button[aria-expanded], [data-process-activity], [data-turn-process], [data-chat-group-key] button, [data-disclosure-header]")) {
						scheduleExpandSync(90);
						clearTimeout(expandSettleTimer);
						expandSettleTimer = setTimeout(() => syncExpandedFromChatDom(), 380);
					}
				};
				document.addEventListener("click", onChatClickCapture, true);
				let mutationViewportTimer = null;
				const scheduleMutationViewportHighlight = (delay = 250) => {
					if (mutationViewportTimer) return;
					mutationViewportTimer = setTimeout(() => {
						mutationViewportTimer = null;
						scheduleViewportHighlight();
					}, delay);
				};
				const isStructuralChatNode = (node) => {
					if (!node || node.nodeType !== 1 || isInsideNodeTreePanel(node)) return false;
					return Boolean(node.hasAttribute?.("data-placement-id") || node.hasAttribute?.("data-chat-turn") || node.hasAttribute?.("data-message-bubble") || node.hasAttribute?.("data-context-block") || node.hasAttribute?.("data-window-placeholder") || node.hasAttribute?.("data-chat-group-key") || node.hasAttribute?.("data-chat-flow-kind") || node.hasAttribute?.("data-chat-group-part") || node.hasAttribute?.("data-chat-call-id") || node.hasAttribute?.("data-message-role") || node.querySelector?.("[data-placement-id], [data-chat-turn], [data-message-bubble], [data-context-block], [data-window-placeholder], [data-chat-group-key], [data-chat-flow-kind], [data-chat-group-part], [data-chat-call-id], [data-message-role]"));
				};
				let lastLiveGraphRefreshMs = 0;
				const observerOpts = {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: [
						"data-context-block",
						"data-placement-id",
						"data-window-placeholder",
						"data-chat-turn",
						"data-chat-group-key",
						"data-chat-call-id",
						"aria-expanded",
						"data-open",
						"data-turn-process-hidden",
						"data-group-expanded-mode",
						"hidden"
					]
				};
				const attachChatObserver = () => {
					if (!observer || !document.body) return;
					const scroller = getChatViewportBounds().scroller;
					const targetRoot = scroller && scroller.isConnected ? scroller : document.body;
					if (observedRoot === targetRoot) return;
					observer.disconnect();
					observedRoot = targetRoot;
					observer.observe(targetRoot, observerOpts);
				};
				if (typeof MutationObserver !== "undefined" && document.body) {
					observer = new MutationObserver((mutations) => {
						if (observedRoot === document.body) {
							const scroller = getChatViewportBounds().scroller;
							if (scroller && scroller.isConnected) attachChatObserver();
						}
						let relevant = false;
						let structuralRemoved = false;
						let expandAttrChanged = false;
						for (const m of mutations) {
							if (isInsideNodeTreePanel(m.target?.nodeType === 3 ? m.target.parentElement : m.target)) continue;
							if (m.type === "attributes") {
								if (m.attributeName === "aria-expanded" || m.attributeName === "data-open" || m.attributeName === "data-turn-process-hidden" || m.attributeName === "data-group-expanded-mode" || m.attributeName === "hidden") expandAttrChanged = true;
								else if (m.attributeName === "data-context-block" || m.attributeName === "data-placement-id" || m.attributeName === "data-window-placeholder" || m.attributeName === "data-chat-turn" || m.attributeName === "data-chat-group-key" || m.attributeName === "data-chat-call-id") relevant = true;
								continue;
							}
							if (m.type === "childList") {
								for (const node of m.addedNodes) if (isStructuralChatNode(node)) {
									relevant = true;
									break;
								}
								if (!relevant && !structuralRemoved && m.removedNodes.length > 0) {
									for (const node of m.removedNodes) if (isStructuralChatNode(node)) {
										structuralRemoved = true;
										break;
									}
								}
							}
							if (relevant) break;
						}
						if (expandAttrChanged) {
							cachedAnchors = null;
							scheduleSyncChatResizeTargets(350);
							scheduleExpandSync(120);
							scheduleMutationViewportHighlight(250);
						} else if (structuralRemoved) {
							cachedAnchors = null;
							scheduleSyncChatResizeTargets(350);
							scheduleMutationViewportHighlight(250);
						}
						if (!relevant) return;
						cachedAnchors = null;
						scheduleSyncChatResizeTargets(350);
						scheduleMutationViewportHighlight(250);
						if (!liveRefreshTimerRef.current) liveRefreshTimerRef.current = setTimeout(() => {
							liveRefreshTimerRef.current = null;
							if (!chatSnapshotActiveRef.current) {
								const scanned = scanLiveChatDomPlacements(activeSid);
								const nextSig = `${activeSid}::${domPlacementsSignature(scanned)}`;
								if (nextSig !== domLiveSigRef.current) {
									domLiveSigRef.current = nextSig;
									setDomLivePlacements(scanned);
								}
							}
							scheduleViewportHighlight();
							syncExpandedFromChatDom();
							fetchSessionTreeData(activeSid, { silent: true });
							const now = Date.now();
							if (now - lastLiveGraphRefreshMs > 15e3) {
								lastLiveGraphRefreshMs = now;
								loadGraph(false);
							}
						}, 1e3);
					});
					attachChatObserver();
				}
				scheduleExpandSync(260);
				return () => {
					document.removeEventListener("mousedown", takeCamera, true);
					document.removeEventListener("pointerdown", takeCamera, true);
					document.removeEventListener("wheel", takeCamera, true);
					document.removeEventListener("scroll", onChatScrollCapture, true);
					document.removeEventListener("wheel", onWheelHoverCapture, true);
					document.removeEventListener("pointermove", onPointerMoveCapture, true);
					document.removeEventListener("pointerleave", onWindowPointerLeave);
					if (typeof window !== "undefined") {
						window.removeEventListener("blur", onWindowPointerLeave);
						window.removeEventListener("resize", onWindowResize);
					}
					document.removeEventListener("click", onChatClickCapture, true);
					if (scrollRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(scrollRaf);
					if (hoverRaf && typeof cancelAnimationFrame === "function") cancelAnimationFrame(hoverRaf);
					if (mutationViewportTimer) clearTimeout(mutationViewportTimer);
					if (resizeViewportTimer) clearTimeout(resizeViewportTimer);
					if (resizeTargetSyncTimer) clearTimeout(resizeTargetSyncTimer);
					if (observer) observer.disconnect();
					if (chatResizeObserver) chatResizeObserver.disconnect();
					clearTimeout(expandSettleTimer);
					if (expandSyncTimer) clearTimeout(expandSyncTimer);
					if (liveRefreshTimerRef.current) {
						clearTimeout(liveRefreshTimerRef.current);
						liveRefreshTimerRef.current = null;
					}
				};
			}, [
				activeSid,
				fetchSessionTreeData,
				loadGraph,
				syncExpandedFromChatDom
			]);
			(0, react.useEffect)(() => {
				if (typeof window === "undefined") return;
				const onContextChanged = (ev) => {
					const changedSid = ev?.detail?.sessionId || activeSid;
					if (!changedSid) return;
					if (expandedSessionIds[changedSid] || changedSid === activeSid) fetchSessionTreeData(changedSid, {
						silent: true,
						refresh: true
					});
				};
				window.addEventListener("dsh-context-os:changed", onContextChanged);
				return () => window.removeEventListener("dsh-context-os:changed", onContextChanged);
			}, [
				activeSid,
				expandedSessionIds,
				fetchSessionTreeData
			]);
			(0, react.useEffect)(() => {
				const el = canvasRef.current;
				if (!el) return;
				const measure = () => {
					const r = el.getBoundingClientRect();
					if (r && r.width > 0 && r.height > 0) canvasRectRef.current = {
						left: r.left,
						top: r.top,
						width: r.width,
						height: r.height
					};
					const w = Math.round(r.width);
					const h = Math.round(r.height);
					if (w > 20 && h > 20) setCanvasSize((prev) => Math.abs(prev.width - w) < 16 && Math.abs(prev.height - h) < 16 ? prev : {
						width: w,
						height: h
					});
				};
				measure();
				if (typeof ResizeObserver !== "undefined") {
					const ro = new ResizeObserver(measure);
					ro.observe(el);
					return () => ro.disconnect();
				}
				if (typeof window !== "undefined") {
					window.addEventListener("resize", measure, { passive: true });
					return () => window.removeEventListener("resize", measure);
				}
			}, []);
			const dynamicRailWindowPx = (0, react.useMemo)(() => computeRailWindowPixelBudget(layoutDir === "tb" ? canvasSize.height : canvasSize.width), [
				canvasSize.width,
				canvasSize.height,
				layoutDir
			]);
			const effectiveGraph = (0, react.useMemo)(() => {
				if (!graph || !Array.isArray(graph.nodes)) return graph;
				let changed = false;
				const nextNodes = graph.nodes.map((n) => {
					if (!n || n.kind !== "session") return n;
					let next = n;
					const liveTs = liveUpdatedAtById.get(n.id);
					if (liveTs) {
						if (liveTs > (Number(next.updatedAt || next.createdAt || 0) || 0)) next = {
							...next,
							updatedAt: liveTs,
							updatedAtMs: liveTs
						};
					}
					const cachedTree = treeCache[n.id];
					if (cachedTree && cachedTree.summary && Array.isArray(cachedTree.placements) && cachedTree.placements.length > 0 && (!next.turnCount || next.contextSummary?.source === "empty" || !next.hasContextTree)) next = {
						...next,
						hasContextTree: true,
						turnCount: cachedTree.summary.turnCount || next.turnCount || 0,
						contextSummary: {
							...next.contextSummary || {},
							...cachedTree.summary
						}
					};
					if (next !== n) changed = true;
					return next;
				});
				return changed ? {
					...graph,
					nodes: nextNodes
				} : graph;
			}, [
				graph,
				liveUpdatedAtById,
				treeCache
			]);
			const railWindowShiftKey = computeRailWindowShiftKey({
				visibleItems: viewportState.visibleItems,
				anchorItem: viewportState.anchorItem,
				occIndex: lastOccIndexRef.current,
				projectionPlans: currentProjectionRef.current?.projectionPlans,
				activeSid
			});
			const layout = (0, react.useMemo)(() => {
				const pinnedSet = /* @__PURE__ */ new Set();
				const pinnedDescs = [];
				const addPinnedDesc = (desc) => {
					if (!desc) return;
					pinnedDescs.push(desc);
					if (desc.placementId) pinnedSet.add(desc.placementId);
					if (desc.occurrenceKey) pinnedSet.add(desc.occurrenceKey);
					if (desc.nodeId) pinnedSet.add(desc.nodeId);
					if (desc.messageId) pinnedSet.add(desc.messageId);
					if (desc.callId) pinnedSet.add(desc.callId);
					if (desc.groupKey) pinnedSet.add(`dom_grp_${desc.groupKey}`);
				};
				addPinnedDesc(viewportState.anchorItem);
				for (const it of viewportState.visibleItems) addPinnedDesc(it);
				return computeTidyTreeLayout(effectiveGraph, expandedTreesForLayout, expandedContainers, {
					direction: layoutDir,
					activeSessionId: activeSid,
					explicitExpandedSessionIds: expandedSessionIds,
					selectedBranchTipBySession,
					expandedRuns,
					windowOffsets,
					prevRailOffsets: prevRailOffsetsRef.current,
					expandedWindowGroups,
					expandedSessionChildren,
					collapsedSessionChildren,
					pinnedVisiblePlacementIds: pinnedSet,
					pinnedDescriptors: pinnedDescs,
					pinnedAnchorDescriptor: viewportState.anchorItem,
					railWindowPx: dynamicRailWindowPx,
					tokenHeight: tokenHeightCfg,
					itemGap,
					intentLinksBySession: intentLinksState,
					runningSessionIds: runningSessionIdSet,
					lensMode,
					intentHierarchy: intentHierarchyState,
					activeIntentFilterId: activeIntentFilter?.nodeId || null,
					collapsedIntentGroups
				});
			}, [
				effectiveGraph,
				expandedTreesForLayout,
				expandedContainers,
				layoutDir,
				activeSid,
				selectedBranchTipBySession,
				expandedRuns,
				windowOffsets,
				expandedWindowGroups,
				expandedSessionChildren,
				collapsedSessionChildren,
				railWindowShiftKey,
				dynamicRailWindowPx,
				tokenHeightCfg,
				itemGap,
				intentLinksState,
				runningSessionIdSet,
				lensMode,
				intentHierarchyState,
				activeIntentFilter,
				collapsedIntentGroups
			]);
			virtualWindowsRef.current = layout.virtualWindows;
			if (currentProjectionRef.current !== layout && Array.isArray(layout.projectionPlans)) {
				const nextPrev = { ...prevRailOffsetsRef.current };
				for (const plan of layout.projectionPlans) if (plan && plan.groupKey && plan.isWindowed && !plan.isExpandedAll && Number.isFinite(plan.windowStart)) nextPrev[plan.groupKey] = plan.windowStart;
				prevRailOffsetsRef.current = nextPrev;
			}
			currentProjectionRef.current = layout;
			const occIndex = (0, react.useMemo)(() => buildOccurrenceIndex(layout.nodes, activeSid, layoutDir), [
				layout.nodes,
				activeSid,
				layoutDir
			]);
			lastOccIndexRef.current = occIndex;
			const [overlayHoldTick, setOverlayHoldTick] = (0, react.useState)(0);
			const stabilizedViewportResult = (0, react.useMemo)(() => {
				const raw = computeSyncedViewportOverlay({
					visibleItems: viewportState.visibleItems,
					anchorItem: viewportState.anchorItem,
					pointerClientY: chatPointerY,
					viewBounds: viewportState.viewBounds,
					occIndex,
					direction: layoutDir,
					barThickness: UNIFORM_BAR_HEIGHT
				});
				const activePlanForHold = Array.isArray(layout.projectionPlans) ? layout.projectionPlans.find((p) => p && p.sessionId === activeSid && p.isWindowed && !p.isExpandedAll) : null;
				const windowVersion = activePlanForHold ? `w:${activePlanForHold.windowStart}:${activePlanForHold.windowEnd}` : "u";
				const geometryKey = buildViewportGeometryKey({
					direction: layoutDir,
					tokenHeightCfg,
					itemGap,
					windowVersion,
					occIndex
				});
				const stabilized = stabilizeViewportOverlay({
					current: raw,
					previous: stableOverlayRef.current,
					activeSid,
					windowVersion,
					geometryKey,
					scrollTop: viewportState.scrollTop || 0
				});
				stableOverlayRef.current = stabilized;
				return stabilized;
			}, [
				viewportState.visibleItems,
				viewportState.anchorItem,
				viewportState.viewBounds,
				viewportState.scrollTop,
				chatPointerY,
				occIndex,
				layoutDir,
				tokenHeightCfg,
				itemGap,
				layout.projectionPlans,
				activeSid,
				overlayHoldTick
			]);
			(0, react.useEffect)(() => {
				if (!stabilizedViewportResult?.held || !(stabilizedViewportResult.holdRemainingMs > 0)) return void 0;
				const timer = setTimeout(() => {
					setOverlayHoldTick((t) => t + 1);
				}, Math.min(1200, Math.max(24, Math.ceil(stabilizedViewportResult.holdRemainingMs) + 16)));
				return () => clearTimeout(timer);
			}, [stabilizedViewportResult?.held, stabilizedViewportResult?.holdRemainingMs]);
			const syncedViewportOverlay = stabilizedViewportResult.overlay;
			const viewportVisibleNodeIds = (0, react.useMemo)(() => {
				const ids = /* @__PURE__ */ new Set();
				const entries = syncedViewportOverlay?.matchedEntries;
				if (Array.isArray(entries)) {
					for (let i = 0; i < entries.length; i++) if (entries[i]?.node?.id) ids.add(entries[i].node.id);
				}
				return ids;
			}, [syncedViewportOverlay]);
			const readingAnchorNodeId = (0, react.useMemo)(() => {
				if (syncedViewportOverlay?.pointer?.source === "reading" && syncedViewportOverlay.pointer.nodeId) return syncedViewportOverlay.pointer.nodeId;
				return resolveDescriptorNode(viewportState.anchorItem, occIndex)?.id || null;
			}, [
				syncedViewportOverlay,
				viewportState.anchorItem,
				occIndex
			]);
			const chatHoveredNodeId = (0, react.useMemo)(() => resolveDescriptorNode(chatHoverTarget, occIndex)?.id || null, [chatHoverTarget, occIndex]);
			const viewportBands = (0, react.useMemo)(() => Array.isArray(syncedViewportOverlay.bands) ? syncedViewportOverlay.bands : [], [syncedViewportOverlay]);
			const fitSmartOrAll = (0, react.useCallback)((instant = false, mode = "smart") => {
				const el = canvasRef.current;
				if (!el || !layout.nodes.length) return;
				const rect = el.getBoundingClientRect();
				if (rect.width < 20 || rect.height < 20) return;
				const pad = 26;
				const b = layout.bounds;
				const fitZoom = Math.max(MIN_ZOOM, Math.min(1.12, Math.min((rect.width - 52) / b.width, (rect.height - 52) / b.height)));
				let target;
				if (mode === "all") target = {
					zoom: fitZoom,
					x: (rect.width - b.width * fitZoom) / 2 - b.minX * fitZoom,
					y: (rect.height - b.height * fitZoom) / 2 - b.minY * fitZoom
				};
				else {
					const focusNode = activeSid && layout.byId.get(activeSid) || layout.nodes[0];
					const zoom = Math.min(1.08, Math.max(.92, fitZoom > .92 ? fitZoom : 1));
					if (layoutDir === "lr") target = {
						zoom,
						x: pad - b.minX * zoom,
						y: focusNode ? Math.min(pad - b.minY * zoom, rect.height * .42 - focusNode.y * zoom) : pad - b.minY * zoom
					};
					else target = {
						zoom,
						x: focusNode ? rect.width * .35 - focusNode.x * zoom : pad - b.minX * zoom,
						y: pad - b.minY * zoom
					};
				}
				if (instant) {
					stopAnim();
					camRef.current = target;
					setCam(target);
				} else animateCameraTo(target, 220);
			}, [
				layout,
				layoutDir,
				activeSid,
				stopAnim,
				animateCameraTo
			]);
			const flyToNode = (0, react.useCallback)((node, minZoom = 1) => {
				const el = canvasRef.current;
				if (!el || !node) return;
				const rect = el.getBoundingClientRect();
				const targetZoom = Math.max(minZoom, Math.min(MAX_ZOOM, Math.max(camRef.current.zoom, minZoom)));
				animateCameraTo({
					zoom: targetZoom,
					x: rect.width * .38 - node.x * targetZoom,
					y: rect.height * .42 - node.y * targetZoom
				}, 220);
			}, [animateCameraTo]);
			(0, react.useEffect)(() => {
				const rawPending = pendingFocusSessionIdRef.current;
				if (!rawPending) return;
				const pending = typeof rawPending === "string" ? {
					sid: rawPending,
					waitForTree: false,
					preserveZoom: false
				} : rawPending;
				const pendingSid = pending?.sid;
				if (!pendingSid) {
					pendingFocusSessionIdRef.current = null;
					return;
				}
				const el = canvasRef.current;
				if (!el) return;
				const rect = el.getBoundingClientRect();
				if (!rect || rect.width < 20 || rect.height < 20) return;
				if (pending.waitForTree && view.visible && !treeCache[pendingSid] && (expandingIds[pendingSid] || view.pending.has(treeRequestUrl(pendingSid)))) return;
				const target = layout.byId.get(pendingSid);
				if (!target) return;
				pendingFocusSessionIdRef.current = null;
				const camTarget = computeFocusSessionCameraTarget({
					node: target,
					cam: camRef.current,
					canvasRect: rect,
					direction: layoutDir,
					minZoom: pending.preserveZoom ? .72 : 1,
					maxZoom: MAX_ZOOM,
					preserveZoom: Boolean(pending.preserveZoom)
				});
				if (camTarget) animateCameraTo(camTarget, 220);
				else flyToNode(target, pending.preserveZoom ? .72 : 1);
			}, [
				layout,
				layoutDir,
				view,
				treeCache,
				expandingIds,
				canvasSize.width,
				canvasSize.height,
				animateCameraTo,
				flyToNode
			]);
			const lockedSessionId = (0, react.useMemo)(() => {
				if (selectedIds.length !== 1) return null;
				const sid = selectedIds[0];
				return sid && layout.byId.get(sid)?.kind === "session" ? sid : null;
			}, [selectedIds, layout]);
			const activeHoverSessionId = (0, react.useMemo)(() => {
				if (lockedSessionId) return lockedSessionId;
				if (portalHoverSessionId && layout.byId.get(portalHoverSessionId)?.kind === "session") return portalHoverSessionId;
				if (hoveredId && layout.byId.get(hoveredId)?.kind === "session") return hoveredId;
				return null;
			}, [
				lockedSessionId,
				portalHoverSessionId,
				hoveredId,
				layout
			]);
			const isLineageLocked = Boolean(lockedSessionId && activeHoverSessionId === lockedSessionId);
			(0, react.useEffect)(() => {
				if (!activeHoverSessionId || !view.visible) return;
				const n = layout.byId.get(activeHoverSessionId);
				if (!n || n.kind !== "session") return;
				const parentId = n.parentId && n.parentId !== "WORKSPACE_ROOT" ? n.parentId : n.parentSession;
				if (parentId && !treeCache[parentId]) fetchSessionTreeData(parentId, { silent: true });
				if (!treeCache[activeHoverSessionId]) fetchSessionTreeData(activeHoverSessionId, { silent: true });
			}, [
				activeHoverSessionId,
				layout,
				treeCache,
				view.visible,
				fetchSessionTreeData
			]);
			const revealPlacementOnSessionRail = (0, react.useCallback)((targetSessionId, targetPlacementId, portalHint = null) => {
				if (!targetSessionId || !targetPlacementId) return false;
				let portal = portalHint;
				if (!portal) {
					const plans = Array.isArray(layout.projectionPlans) ? layout.projectionPlans : [];
					for (const plan of plans) {
						if (!plan || plan.sessionId !== targetSessionId || !plan.isWindowed || plan.isExpandedAll) continue;
						const atomIdx = plan.placementIndexById?.get(String(targetPlacementId));
						if (atomIdx == null) continue;
						if (atomIdx < plan.windowStart || atomIdx >= plan.windowEnd) {
							portal = {
								parentSessionId: targetSessionId,
								targetPlacementId,
								groupKey: plan.groupKey,
								revealOffset: computeRevealOffsetForAtomIndex(plan, atomIdx)
							};
							break;
						}
					}
				}
				if (portal && portal.groupKey) {
					setExpandedWindowGroups((prev) => {
						if (!prev[portal.groupKey]) return prev;
						const next = { ...prev };
						delete next[portal.groupKey];
						return next;
					});
					setWindowOffsets((prev) => ({
						...prev,
						[portal.groupKey]: portal.revealOffset
					}));
				}
				const targetCtxId = `ctx::${targetSessionId}::${targetPlacementId}`;
				setPulsingNodeId(targetCtxId);
				if (pulseTimerRef.current) clearTimeout(pulseTimerRef.current);
				pulseTimerRef.current = setTimeout(() => {
					setPulsingNodeId((cur) => cur === targetCtxId ? null : cur);
				}, 1700);
				return Boolean(portal);
			}, [layout.projectionPlans]);
			(0, react.useCallback)((portal) => {
				if (!portal || !portal.groupKey) return;
				revealPlacementOnSessionRail(portal.parentSessionId, portal.targetPlacementId, portal);
			}, [revealPlacementOnSessionRail]);
			const selectContextNodeWithModifiers = (0, react.useCallback)((nodeId, e) => {
				if (!nodeId) return;
				setDeleteConfirmState(null);
				setCommPopoverOpen(false);
				setHoveredAnchorInfo(null);
				const isShift = Boolean(e?.shiftKey);
				const isToggle = Boolean(e?.ctrlKey || e?.metaKey);
				const targetNode = resolveSelectableNodeById(layout, nodeId);
				if (!targetNode) return;
				const curAnchorId = selectionAnchorIdRef.current;
				if (isShift && curAnchorId) {
					const range = computeLinearSelectableRange(layout, expandedTreesForLayout, curAnchorId, nodeId, layoutDir);
					if (range.length > 0) {
						setSelectedIds(range);
						return;
					}
				}
				if (isToggle) {
					setSelectedIds((prev) => {
						const prevCtx = prev.filter((id) => {
							const n = resolveSelectableNodeById(layout, id);
							return n && (n.kind === "context" || n.kind === "container-child") && n.sessionId === targetNode.sessionId;
						});
						if (prevCtx.includes(nodeId)) {
							const next = prevCtx.filter((id) => id !== nodeId);
							if (next.length === 0) {
								selectionAnchorIdRef.current = null;
								setSelectionAnchorId(null);
							}
							return next;
						}
						selectionAnchorIdRef.current = nodeId;
						setSelectionAnchorId(nodeId);
						return [...prevCtx, nodeId];
					});
					return;
				}
				selectionAnchorIdRef.current = nodeId;
				setSelectedIds([nodeId]);
				setSelectionAnchorId(nodeId);
			}, [
				layout,
				expandedTreesForLayout,
				layoutDir
			]);
			const handleSessionMouseEnter = (0, react.useCallback)((sid) => {
				if (hoverLeaveGraceRef.current) {
					clearTimeout(hoverLeaveGraceRef.current);
					hoverLeaveGraceRef.current = null;
				}
				setHoveredId(sid);
				setPortalHoverSessionId(null);
			}, []);
			const handleSessionMouseLeave = (0, react.useCallback)((sid) => {
				setHoveredId((cur) => cur === sid ? null : cur);
				if (hoverLeaveGraceRef.current) clearTimeout(hoverLeaveGraceRef.current);
				setPortalHoverSessionId(sid);
				hoverLeaveGraceRef.current = setTimeout(() => {
					setPortalHoverSessionId((cur) => cur === sid ? null : cur);
				}, 180);
			}, []);
			const focusViewportBands = (0, react.useCallback)((forceCenter = false) => {
				if (!viewportBands.length) return false;
				const el = canvasRef.current;
				const rect = el ? el.getBoundingClientRect() : null;
				const canvasRect = rect && rect.width >= 20 && rect.height >= 20 ? {
					width: rect.width,
					height: rect.height
				} : canvasSize;
				if (!canvasRect || canvasRect.width < 20 || canvasRect.height < 20) return false;
				const baseCam = forceCenter ? camRef.current : animTargetRef.current || camRef.current;
				const target = computeViewportFollowCameraTarget({
					bands: viewportBands,
					activeSessionId: activeSid,
					cam: baseCam,
					canvasRect,
					direction: layoutDir,
					forceCenter
				});
				if (!target) return false;
				if (!forceCenter && animTargetRef.current && Math.abs(target.x - animTargetRef.current.x) < 1.5 && Math.abs(target.y - animTargetRef.current.y) < 1.5 && Math.abs(target.zoom - animTargetRef.current.zoom) < .001) return true;
				animateCameraTo({
					x: target.x,
					y: target.y,
					zoom: baseCam.zoom
				}, 200);
				return true;
			}, [
				viewportBands,
				activeSid,
				layoutDir,
				canvasSize,
				animateCameraTo
			]);
			(0, react.useEffect)(() => {
				const fitKey = `${graph?.workspace || ""}::${layoutDir}`;
				if (didAutoFitKeyRef.current !== fitKey && layout.nodes.length > 0 && canvasRef.current) {
					didAutoFitKeyRef.current = fitKey;
					fitSmartOrAll(true, "smart");
				}
			}, [
				graph?.workspace,
				layoutDir,
				layout.nodes.length,
				fitSmartOrAll
			]);
			const lastFollowedScrollSeqRef = (0, react.useRef)(0);
			(0, react.useEffect)(() => {
				if (!shouldFollowChat(autoFollow, dragRef.current, manualCameraRef.current) || !viewportBands.length) return;
				const force = followOnEnableRef.current;
				const curScrollSeq = viewportState.scrollSeq || 0;
				if (!force && curScrollSeq <= lastFollowedScrollSeqRef.current) return;
				followOnEnableRef.current = false;
				lastFollowedScrollSeqRef.current = curScrollSeq;
				focusViewportBands(force);
			}, [
				autoFollow,
				viewportBands,
				viewportState.scrollSeq,
				activeSid,
				layoutDir,
				focusViewportBands
			]);
			const matches = (0, react.useMemo)(() => {
				const q = search.trim().toLowerCase();
				if (!q) return [];
				return layout.nodes.filter((n) => {
					if (n.kind === "window-anchor") return false;
					return [
						n.id,
						n.title,
						n.role,
						n.model,
						n.placement?.kind,
						n.placement?.containerKind,
						n.placement?.summary,
						n.placement?.compression?.summaryTitle,
						n.item?.kind,
						n.item?.summary,
						n.item?.slotRole,
						n.occurrences ? n.occurrences.map((o) => o.title).join(" ") : ""
					].filter(Boolean).join(" ").toLowerCase().includes(q);
				});
			}, [layout.nodes, search]);
			const matchIdSet = (0, react.useMemo)(() => new Set(matches.map((m) => m.id)), [matches]);
			(0, react.useEffect)(() => {
				setMatchIdx(-1);
			}, [search]);
			const handleSearchKeyDown = (e) => {
				if (e.key === "Enter" && matches.length > 0) {
					e.preventDefault();
					const nextIdx = e.shiftKey ? matchIdx <= 0 ? matches.length - 1 : matchIdx - 1 : (matchIdx + 1) % matches.length;
					const target = matches[nextIdx] || matches[0];
					setMatchIdx(nextIdx);
					setSelectedId(target.id);
					flyToNode(target, .95);
				} else if (e.key === "Escape") {
					setSearch("");
					e.currentTarget.blur();
				}
			};
			(0, react.useEffect)(() => {
				const onKey = (e) => {
					if (e.key === "Escape") {
						if (draftEditorRef.current) {
							setDraftEditor(null);
							return;
						}
						if (compressEditorRef.current) {
							if (compressAbortRef.current) {
								try {
									compressAbortRef.current.abort();
								} catch {}
								compressAbortRef.current = null;
							}
							setCompressEditor(null);
							return;
						}
						clearSelection();
					}
				};
				window.addEventListener("keydown", onKey);
				return () => window.removeEventListener("keydown", onKey);
			}, [clearSelection]);
			(0, react.useEffect)(() => {
				if (!view.visible) return;
				const links = Array.isArray(layout.mountedSubagentLinks) ? layout.mountedSubagentLinks : [];
				if (links.length === 0) return;
				const viewBox = computeSceneViewport(camRef.current, canvasSize);
				const vCenterX = viewBox ? (viewBox.minX + viewBox.maxX) * .5 : 0;
				const vCenterY = viewBox ? (viewBox.minY + viewBox.maxY) * .5 : 0;
				const isNearView = (lnk) => {
					if (!viewBox) return true;
					const pad = 320;
					const x = lnk.childStartX ?? lnk.toX ?? 0;
					const y = lnk.childMidY ?? lnk.toY ?? 0;
					return x >= viewBox.minX - pad && x <= viewBox.maxX + pad && y >= viewBox.minY - pad && y <= viewBox.maxY + pad;
				};
				const sortedLinks = [...links].sort((a, b) => {
					const aIn = isNearView(a) ? 0 : 1;
					const bIn = isNearView(b) ? 0 : 1;
					if (aIn !== bIn) return aIn - bIn;
					return Math.hypot((a.childStartX ?? a.toX ?? 0) - vCenterX, (a.childMidY ?? a.toY ?? 0) - vCenterY) - Math.hypot((b.childStartX ?? b.toX ?? 0) - vCenterX, (b.childMidY ?? b.toY ?? 0) - vCenterY);
				});
				const targets = [];
				for (const lnk of sortedLinks) {
					const cid = lnk?.childSessionId;
					if (!cid || collapsedMountedRails[cid]) continue;
					targets.push(cid);
				}
				if (targets.length === 0) return;
				setAutoMountedSessionIds((prev) => {
					let changed = false;
					const next = { ...prev };
					for (const cid of targets) if (!next[cid]) {
						next[cid] = true;
						changed = true;
					}
					return changed ? next : prev;
				});
				let launched = 0;
				for (const cid of targets) if (!treeCache[cid] && !expandingIds[cid]) {
					fetchSessionTreeData(cid, { silent: true });
					launched++;
					if (launched >= 10) break;
				}
			}, [
				layout.mountedSubagentLinks,
				view.visible,
				collapsedMountedRails,
				treeCache,
				expandingIds,
				fetchSessionTreeData,
				canvasSize.width,
				canvasSize.height
			]);
			const toggleSessionContext = (0, react.useCallback)(async (sessionId) => {
				if (!sessionId) return;
				if (expandedSessionIds[sessionId]) {
					setExpandedSessionIds((prev) => {
						const next = { ...prev };
						delete next[sessionId];
						return next;
					});
					setCollapsedMountedRails((prev) => ({
						...prev,
						[sessionId]: true
					}));
					setTreeCache((prev) => {
						if (!prev[sessionId]) return prev;
						const next = { ...prev };
						delete next[sessionId];
						return next;
					});
					return;
				}
				setCollapsedMountedRails((prev) => {
					if (!prev[sessionId]) return prev;
					const next = { ...prev };
					delete next[sessionId];
					return next;
				});
				setExpandedSessionIds((prev) => ({
					...prev,
					[sessionId]: true
				}));
				const cached = nodeTreeSync.peek(treeRequestUrl(sessionId));
				if (cached) setTreeCache((prev) => ({
					...prev,
					[sessionId]: cached
				}));
				await fetchSessionTreeData(sessionId);
			}, [expandedSessionIds, fetchSessionTreeData]);
			const toggleSessionChildren = (0, react.useCallback)((sessionId, currentlyOpen) => {
				if (!sessionId) return;
				if (currentlyOpen) {
					setCollapsedSessionChildren((prev) => ({
						...prev,
						[sessionId]: true
					}));
					setExpandedSessionChildren((prev) => {
						const next = { ...prev };
						delete next[sessionId];
						return next;
					});
				} else {
					setCollapsedSessionChildren((prev) => {
						const next = { ...prev };
						delete next[sessionId];
						return next;
					});
					setExpandedSessionChildren((prev) => ({
						...prev,
						[sessionId]: true
					}));
					if (sessionId !== graphSnapshot?.root?.id) {
						setExpandedSessionIds((prev) => prev[sessionId] ? prev : {
							...prev,
							[sessionId]: true
						});
						fetchSessionTreeData(sessionId);
					}
				}
			}, [fetchSessionTreeData, graphSnapshot?.root?.id]);
			(0, react.useCallback)((runId) => {
				setExpandedRuns((prev) => {
					const next = { ...prev };
					if (next[runId]) delete next[runId];
					else next[runId] = true;
					return next;
				});
			}, []);
			const stepVirtualWindow = (0, react.useCallback)((groupKey, delta, totalCount, windowSize, explicitMaxOffset = null) => {
				setWindowOffsets((prev) => {
					const curWin = virtualWindowsRef.current.find((w) => w.groupKey === groupKey);
					const maxOffset = explicitMaxOffset != null && Number.isFinite(Number(explicitMaxOffset)) ? Math.max(0, Math.round(Number(explicitMaxOffset))) : curWin && curWin.maxOffset != null ? Math.max(0, curWin.maxOffset) : Math.max(0, totalCount - windowSize);
					const cur = prev[groupKey] != null ? prev[groupKey] : curWin ? curWin.offset : 0;
					const next = Math.max(0, Math.min(maxOffset, cur + delta));
					if (next === cur) return prev;
					return {
						...prev,
						[groupKey]: next
					};
				});
			}, []);
			const toggleVirtualWindowExpandAll = (0, react.useCallback)((groupKey) => {
				setExpandedWindowGroups((prev) => ({
					...prev,
					[groupKey]: !prev[groupKey]
				}));
			}, []);
			const getCachedCanvasRect = (0, react.useCallback)(() => {
				const cached = canvasRectRef.current;
				if (cached && cached.width > 0 && cached.height > 0) return cached;
				const el = canvasRef.current;
				if (!el) return null;
				const r = el.getBoundingClientRect();
				if (r && r.width > 0 && r.height > 0) {
					canvasRectRef.current = {
						left: r.left,
						top: r.top,
						width: r.width,
						height: r.height
					};
					return canvasRectRef.current;
				}
				return r;
			}, []);
			const computeViewportPointerAttrs = (left, top, w, bh, isTB, frac = .5) => {
				const clampedFrac = Math.max(0, Math.min(1, Number.isFinite(Number(frac)) ? Number(frac) : .5));
				if (isTB) {
					const py = top + clampedFrac * bh;
					const tx = left - 4.5;
					return {
						clampedFrac,
						points: `${(tx - 4.5).toFixed(1)},${(py - 3.2).toFixed(1)} ${tx.toFixed(1)},${py.toFixed(1)} ${(tx - 4.5).toFixed(1)},${(py + 3.2).toFixed(1)}`
					};
				}
				const px = left + clampedFrac * w;
				const ty = top + bh + 4.5;
				return {
					clampedFrac,
					points: `${(px - 3.4).toFixed(1)},${(ty + 4.5).toFixed(1)} ${(px + 3.4).toFixed(1)},${(ty + 4.5).toFixed(1)} ${px.toFixed(1)},${ty.toFixed(1)}`
				};
			};
			const layoutDirRef = (0, react.useRef)(layoutDir);
			layoutDirRef.current = layoutDir;
			const syncCanvasHoverAtClientPoint = (0, react.useCallback)((clientX, clientY, updateHitTarget = false) => {
				if (!canvasRef.current || !Number.isFinite(clientX) || !Number.isFinite(clientY)) return;
				const rect = getCachedCanvasRect();
				const c = camRef.current;
				const zoom = c.zoom || 1;
				const wx = (clientX - (rect?.left || 0) - c.x) / zoom;
				const wy = (clientY - (rect?.top || 0) - c.y) / zoom;
				const prev = canvasHoverWorldRef.current;
				if (!prev || Math.abs(prev.x - wx) >= .25 || Math.abs(prev.y - wy) >= .25) {
					canvasHoverWorldRef.current = {
						x: wx,
						y: wy
					};
					const ptrEl = hoverPtrElRef.current;
					const box = hoverFocusBoxRef.current;
					if (ptrEl && box) {
						const isTB = layoutDirRef.current === "tb";
						const start = isTB ? box.top : box.left;
						const span = isTB ? box.h : box.w;
						const frac = span > 0 ? Math.max(0, Math.min(1, ((isTB ? wy : wx) - start) / span)) : .5;
						const { clampedFrac, points } = computeViewportPointerAttrs(box.left, box.top, box.w, box.h, isTB, frac);
						ptrEl.setAttribute("points", points);
						ptrEl.setAttribute("data-vp-ptr-frac", clampedFrac.toFixed(4));
					}
				}
				if (updateHitTarget && typeof document !== "undefined" && typeof document.elementFromPoint === "function") {
					const hitEl = document.elementFromPoint(clientX, clientY);
					const spineNodeId = (hitEl?.closest?.("[data-group-spine-hit]"))?.getAttribute?.("data-group-spine-hit") || null;
					const atomNodeId = (spineNodeId ? null : hitEl?.closest?.("[data-node-id]"))?.getAttribute?.("data-node-id") || null;
					const nextHoverId = spineNodeId || atomNodeId || null;
					setHoveredId((cur) => cur === nextHoverId ? cur : nextHoverId);
				}
			}, [getCachedCanvasRect]);
			const onCanvasMouseEnter = (0, react.useCallback)(() => {
				const el = canvasRef.current;
				if (!el) return;
				const r = el.getBoundingClientRect();
				if (r && r.width > 0 && r.height > 0) canvasRectRef.current = {
					left: r.left,
					top: r.top,
					width: r.width,
					height: r.height
				};
			}, []);
			const onCanvasMouseMove = (0, react.useCallback)((e) => {
				if (!Number.isFinite(e.clientX) || !Number.isFinite(e.clientY)) return;
				lastCanvasPointerRef.current = {
					clientX: e.clientX,
					clientY: e.clientY,
					inside: true
				};
				if (dragRef.current || canvasHoverRafRef.current != null) return;
				const run = () => {
					canvasHoverRafRef.current = null;
					const pt = lastCanvasPointerRef.current;
					if (!pt.inside || dragRef.current) return;
					syncCanvasHoverAtClientPoint(pt.clientX, pt.clientY, false);
				};
				if (typeof requestAnimationFrame === "function") canvasHoverRafRef.current = requestAnimationFrame(run);
				else run();
			}, [syncCanvasHoverAtClientPoint]);
			const onCanvasMouseLeave = (0, react.useCallback)(() => {
				lastCanvasPointerRef.current.inside = false;
				if (canvasHoverRafRef.current && typeof cancelAnimationFrame === "function") {
					cancelAnimationFrame(canvasHoverRafRef.current);
					canvasHoverRafRef.current = null;
				}
				canvasHoverWorldRef.current = null;
				hoverFocusBoxRef.current = null;
				setHoveredId(null);
			}, []);
			(0, react.useEffect)(() => {
				if (grabbing || !lastCanvasPointerRef.current.inside) return;
				const timer = setTimeout(() => {
					const pt = lastCanvasPointerRef.current;
					if (pt.inside && !dragRef.current) syncCanvasHoverAtClientPoint(pt.clientX, pt.clientY, true);
				}, 120);
				return () => clearTimeout(timer);
			}, [
				cam,
				layout,
				grabbing,
				syncCanvasHoverAtClientPoint
			]);
			const inputRef = (0, react.useRef)({
				raf: null,
				cam: null,
				rail: null,
				rect: null
			});
			const flushInput = (0, react.useCallback)(() => {
				const pending = inputRef.current;
				if (pending.raf != null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(pending.raf);
				const { cam: next, rail } = pending;
				inputRef.current = {
					raf: null,
					cam: null,
					rail: null,
					rect: null
				};
				if (next) {
					camRef.current = next;
					setCam(next);
				}
				if (rail) {
					const { groupKey, offset } = rail;
					setWindowOffsets((prev) => prev[groupKey] === offset ? prev : {
						...prev,
						[groupKey]: offset
					});
				}
			}, []);
			const scheduleInput = (0, react.useCallback)(() => {
				const pending = inputRef.current;
				if (pending.raf != null) return;
				if (typeof requestAnimationFrame !== "function") return flushInput();
				pending.raf = requestAnimationFrame(() => {
					pending.raf = null;
					if (pending === inputRef.current) flushInput();
				});
			}, [flushInput]);
			(0, react.useEffect)(() => () => {
				const { raf } = inputRef.current;
				if (raf != null && typeof cancelAnimationFrame === "function") cancelAnimationFrame(raf);
				inputRef.current = {
					raf: null,
					cam: null,
					rail: null,
					rect: null
				};
				dragRef.current = null;
				setGrabbing(false);
			}, [activeSid, layoutDir]);
			(0, react.useEffect)(() => {
				const el = canvasRef.current;
				if (!el) return;
				const onWheel = (e) => {
					e.preventDefault();
					stopAnim();
					if (Number.isFinite(e.clientX) && Number.isFinite(e.clientY)) lastCanvasPointerRef.current = {
						clientX: e.clientX,
						clientY: e.clientY,
						inside: true
					};
					const rawDelta = e.deltaY || e.deltaX;
					if (!rawDelta) return;
					markSceneInteracting();
					const pending = inputRef.current;
					const rect = pending.rect ||= getCachedCanvasRect() || el.getBoundingClientRect();
					const mx = Number.isFinite(e.clientX) ? e.clientX - (rect?.left || 0) : 0;
					const my = Number.isFinite(e.clientY) ? e.clientY - (rect?.top || 0) : 0;
					const pixels = rawDelta * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? rect.height : 1);
					const factor = Math.exp(-Math.max(-200, Math.min(200, pixels)) * .0016);
					const prev = pending.cam || camRef.current;
					const next = zoomCameraAt(prev, mx, my, factor);
					const drag = dragRef.current;
					if (drag?.mode === "pan") {
						drag.panX += next.x - prev.x;
						drag.panY += next.y - prev.y;
					}
					pending.cam = next;
					scheduleInput();
				};
				el.addEventListener("wheel", onWheel, { passive: false });
				return () => el.removeEventListener("wheel", onWheel);
			}, [
				stopAnim,
				scheduleInput,
				markSceneInteracting
			]);
			const findWindowedTargetForPointer = (0, react.useCallback)((e) => {
				const wins = virtualWindowsRef.current || [];
				if (!wins.length) return null;
				const isEligible = (w) => {
					if (!w || w.isExpandedAll) return false;
					return (w.maxOffset != null ? w.maxOffset : Math.max(0, (w.totalCount || 0) - (w.windowSize || 0))) > 0 && w.totalCount > w.windowSize;
				};
				const taggedEl = e.target?.closest?.("[data-rail-window-key]");
				if (taggedEl) {
					const gKey = taggedEl.getAttribute("data-rail-window-key");
					if (gKey) {
						const found = wins.find((w) => w.groupKey === gKey && isEligible(w));
						if (found) return found;
					}
				}
				const hitSessionEl = e.target?.closest?.(".nt-node-wrap[data-session-id], .nt-node-wrap[data-node-id], [data-session-id]");
				if (hitSessionEl) {
					const hitId = hitSessionEl.getAttribute("data-session-id") || hitSessionEl.getAttribute("data-node-id");
					const hitNode = hitId ? layoutRef.current?.byId?.get(hitId) : null;
					if (hitNode && hitNode.kind === "session") {
						const pKey = hitNode.parentId || hitNode.parentSession || "WORKSPACE_ROOT";
						const matchedSessWin = wins.find((w) => w.kind !== "rail" && isEligible(w) && w.groupKey === pKey);
						if (matchedSessWin) return matchedSessWin;
					}
				}
				const el = canvasRef.current;
				if (!el) return null;
				const rect = el.getBoundingClientRect();
				const c = camRef.current;
				const mx = e.clientX - (rect?.left || 0);
				const my = e.clientY - (rect?.top || 0);
				const sx = (mx - c.x) / (c.zoom || 1);
				const sy = (my - c.y) / (c.zoom || 1);
				for (let i = wins.length - 1; i >= 0; i--) {
					const w = wins[i];
					if (w.kind !== "rail" || !isEligible(w)) continue;
					if (sx >= w.minX && sx <= w.maxX && sy >= w.minY && sy <= w.maxY) return w;
				}
				return null;
			}, []);
			const layoutRef = (0, react.useRef)(layout);
			layoutRef.current = layout;
			const findContextAtomForPointer = (0, react.useCallback)((e, preferSessionId = null) => {
				const curLayout = layoutRef.current;
				if (!curLayout) return null;
				const targetEl = e?.target;
				if (!preferSessionId && targetEl && typeof targetEl.closest === "function") {
					const hitAtom = targetEl.closest("[data-node-id]");
					if (hitAtom) {
						const node = resolveSelectableNodeById(curLayout, hitAtom.getAttribute("data-node-id"));
						if (node && (node.kind === "context" || node.kind === "container-child")) return node;
					}
					const hitSpine = targetEl.closest("[data-group-spine-hit]");
					if (hitSpine) {
						const node = resolveSelectableNodeById(curLayout, hitSpine.getAttribute("data-group-spine-hit"));
						if (node && (node.kind === "context" || node.kind === "container-child")) return node;
					}
				}
				const canvasEl = canvasRef.current;
				if (!canvasEl) return null;
				const rect = canvasEl.getBoundingClientRect();
				const c = camRef.current;
				const zoom = c.zoom || 1;
				const wx = (e.clientX - rect.left - c.x) / zoom;
				const wy = (e.clientY - rect.top - c.y) / zoom;
				const isTB = layoutDirRef.current === "tb";
				let best = null;
				let bestScore = Infinity;
				const crossLimit = preferSessionId ? Infinity : 34;
				for (const n of curLayout.nodes || []) {
					if (!n || n.kind !== "context" && n.kind !== "container-child") continue;
					if (preferSessionId && n.sessionId !== preferSessionId) continue;
					const left = n.x - n.w / 2;
					const right = n.x + n.w / 2;
					const top = n.y - n.h / 2;
					const bottom = n.y + n.h / 2;
					const flowDist = isTB ? wy < top ? top - wy : wy > bottom ? wy - bottom : 0 : wx < left ? left - wx : wx > right ? wx - right : 0;
					const crossCenter = isTB ? n.railX ?? n.x : n.railY ?? n.y;
					const crossDist = Math.abs((isTB ? wx : wy) - crossCenter);
					if (crossDist > crossLimit) continue;
					const score = preferSessionId ? flowDist : flowDist * 2 + crossDist;
					if (!preferSessionId && flowDist > 26) continue;
					if (score < bestScore) {
						bestScore = score;
						best = n;
					}
				}
				return best;
			}, []);
			const onCanvasMouseDown = (e) => {
				if (e.button !== 0 && e.button !== 2) return;
				if (e.target.closest(".nt-detail") || e.target.closest(".nt-controls") || e.target.closest(".nt-legend") || e.target.closest(".nt-selection-dock") || e.target.closest(".nt-lineage-anchor-btn") || e.target.closest(".nt-reverse-spawn-chip") || e.target.closest(".nt-comm-badge") || e.target.closest(".nt-rail-collapse-pill") || e.target.closest(".nt-rail-anchor") || e.target.closest(".nt-win-anchor") || e.target.closest("button") || e.target.closest("input") || e.target.closest("textarea")) return;
				if (e.button === 2) {
					if (dragRef.current?.mode === "right-select") return;
					const startNode = findContextAtomForPointer(e, null);
					if (!startNode) return;
					stopAnim();
					dragRef.current = {
						mode: "right-select",
						sessionId: startNode.sessionId,
						startNodeId: startNode.id,
						curNodeId: startNode.id,
						startX: e.clientX,
						startY: e.clientY,
						additive: Boolean(e.ctrlKey || e.metaKey),
						baseSelectedIds: [...selectedIdsRef.current || []],
						moved: false
					};
					return;
				}
				suppressClickRef.current = false;
				suppressClickUntilRef.current = 0;
				if (inputRef.current.cam) flushInput();
				const hitWin = findWindowedTargetForPointer(e);
				if (hitWin) {
					stopAnim();
					const maxOff = hitWin.maxOffset != null ? Math.max(0, Math.round(Number(hitWin.maxOffset))) : Math.max(0, (hitWin.totalCount || 0) - (hitWin.windowSize || 0));
					const curOff = windowOffsetsRef.current[hitWin.groupKey] != null ? windowOffsetsRef.current[hitWin.groupKey] : hitWin.offset || 0;
					dragRef.current = {
						mode: "rail",
						groupKey: hitWin.groupKey,
						direction: hitWin.direction,
						kind: hitWin.kind || "session",
						startX: e.clientX,
						startY: e.clientY,
						startOffset: curOff,
						lastOffset: curOff,
						maxOffset: maxOff,
						totalCount: hitWin.totalCount,
						windowSize: hitWin.windowSize,
						visiblePx: hitWin.visiblePx || hitWin.pixelBudget || 320,
						zoom: Math.max(.2, camRef.current.zoom || 1),
						moved: false
					};
					return;
				}
				if (e.target.closest(".nt-node-wrap") || e.target.closest(".nt-atom") || e.target.closest(".nt-group-spine")) return;
				stopAnim();
				dragRef.current = {
					mode: "pan",
					startX: e.clientX,
					startY: e.clientY,
					panX: camRef.current.x,
					panY: camRef.current.y,
					moved: false
				};
				setGrabbing(true);
			};
			const handlePointerDragMove = (0, react.useCallback)((e) => {
				const d = dragRef.current;
				if (!d) return;
				const dx = e.clientX - d.startX;
				const dy = e.clientY - d.startY;
				const dist = Math.hypot(dx, dy);
				if (d.mode === "right-select") {
					if (!d.moved && dist < 6) return;
					if (!d.moved) {
						d.moved = true;
						suppressNextContextMenuRef.current = true;
						suppressContextMenuUntilRef.current = Date.now() + 600;
						setDeleteConfirmState(null);
						setDraftEditor(null);
						setCompressEditor(null);
					}
					const curNode = findContextAtomForPointer(e, d.sessionId);
					if (!curNode) return;
					if (curNode.id === d.curNodeId && d.appliedOnce) return;
					d.curNodeId = curNode.id;
					d.appliedOnce = true;
					const range = computeLinearSelectableRange(layoutRef.current, expandedTreesRef.current, d.startNodeId, curNode.id, layoutDirRef.current);
					if (range.length > 0) {
						selectionAnchorIdRef.current = d.startNodeId;
						setSelectionAnchorId(d.startNodeId);
						if (d.additive) {
							const merged = [...d.baseSelectedIds.filter((id) => {
								const n = resolveSelectableNodeById(layoutRef.current, id);
								return n && (n.kind === "context" || n.kind === "container-child") && n.sessionId === d.sessionId;
							})];
							for (const rid of range) if (!merged.includes(rid)) merged.push(rid);
							setSelectedIds(merged);
						} else setSelectedIds(range);
					}
					return;
				}
				if (!d.moved && dist > 4) {
					d.moved = true;
					suppressClickRef.current = true;
					suppressClickUntilRef.current = Date.now() + 400;
					setGrabbing(true);
				}
				if (!d.moved) return;
				if (d.mode === "rail") {
					const flowDelta = d.kind === "rail" ? d.direction === "tb" ? dy : dx : d.direction === "tb" ? dx : dy;
					const nextOffset = computeRailDragOffset({
						startOffset: d.startOffset,
						maxOffset: d.maxOffset,
						deltaPx: flowDelta,
						visiblePx: d.visiblePx,
						windowSize: d.windowSize,
						zoom: d.zoom
					});
					if (nextOffset !== d.lastOffset) {
						d.lastOffset = nextOffset;
						inputRef.current.rail = {
							groupKey: d.groupKey,
							offset: nextOffset
						};
						scheduleInput();
					}
					return;
				}
				markSceneInteracting();
				inputRef.current.cam = {
					...inputRef.current.cam || camRef.current,
					x: d.panX + dx,
					y: d.panY + dy
				};
				scheduleInput();
			}, [
				scheduleInput,
				markSceneInteracting,
				findContextAtomForPointer
			]);
			const handlePointerDragEnd = (0, react.useCallback)(() => {
				const d = dragRef.current;
				if (!d) return;
				flushInput();
				dragRef.current = null;
				setGrabbing(false);
				if (d.mode === "right-select") {
					if (d.moved) {
						suppressNextContextMenuRef.current = true;
						suppressContextMenuUntilRef.current = Date.now() + 480;
						suppressClickRef.current = true;
						suppressClickUntilRef.current = Date.now() + 260;
					}
					return;
				}
				if (d.moved) {
					suppressClickRef.current = true;
					suppressClickUntilRef.current = Date.now() + 260;
					return;
				}
				if (d.mode === "pan") clearSelection();
			}, [flushInput, clearSelection]);
			const onCanvasContextMenu = (0, react.useCallback)((e) => {
				if (suppressNextContextMenuRef.current || Date.now() < suppressContextMenuUntilRef.current) {
					suppressNextContextMenuRef.current = false;
					suppressContextMenuUntilRef.current = 0;
					e.preventDefault();
					e.stopPropagation();
				}
			}, []);
			(0, react.useEffect)(() => {
				if (typeof window === "undefined") return;
				window.addEventListener("mousemove", handlePointerDragMove);
				window.addEventListener("mouseup", handlePointerDragEnd);
				window.addEventListener("pointermove", handlePointerDragMove);
				window.addEventListener("pointerup", handlePointerDragEnd);
				window.addEventListener("blur", handlePointerDragEnd);
				return () => {
					window.removeEventListener("mousemove", handlePointerDragMove);
					window.removeEventListener("mouseup", handlePointerDragEnd);
					window.removeEventListener("pointermove", handlePointerDragMove);
					window.removeEventListener("pointerup", handlePointerDragEnd);
					window.removeEventListener("blur", handlePointerDragEnd);
				};
			}, [handlePointerDragMove, handlePointerDragEnd]);
			const onCanvasClickCapture = (e) => {
				if (suppressClickRef.current || Date.now() < suppressClickUntilRef.current) {
					const withinSuppressWindow = Date.now() < suppressClickUntilRef.current;
					suppressClickRef.current = false;
					suppressClickUntilRef.current = 0;
					if (e.target?.closest?.(".nt-controls, .nt-detail, .nt-legend, .nt-selection-dock")) return;
					if (withinSuppressWindow) {
						e.stopPropagation();
						e.preventDefault();
					}
				}
			};
			const onCanvasDoubleClickCapture = (e) => {
				if (suppressClickRef.current || Date.now() < suppressClickUntilRef.current) {
					if (e.target?.closest?.(".nt-controls, .nt-detail, .nt-legend, .nt-selection-dock")) return;
					e.stopPropagation();
					e.preventDefault();
				}
			};
			const onCanvasDoubleClick = (e) => {
				if (suppressClickRef.current || Date.now() < suppressClickUntilRef.current) return;
				if (e.target?.closest?.(".nt-node-wrap, .nt-atom, .nt-group-spine, .nt-intent-chapter-hit, .nt-intent-handoff-hit, .nt-controls, .nt-detail, .nt-legend, .nt-selection-dock, .nt-lineage-anchor-btn, .nt-reverse-spawn-chip, .nt-comm-badge, .nt-rail-collapse-pill, .nt-rail-anchor, .nt-win-anchor, .nt-vp-portal-pill, .nt-edge-portal-pill, button, input, textarea, a")) return;
				if (layout.nodes.length === 0) return;
				fitSmartOrAll(false, "smart");
			};
			const zoomBy = (factor) => {
				const el = canvasRef.current;
				if (!el) return;
				const rect = el.getBoundingClientRect();
				const cx = rect.width / 2;
				const cy = rect.height / 2;
				if (inputRef.current.cam) flushInput();
				animateCameraTo(zoomCameraAt(camRef.current, cx, cy, factor), 160);
			};
			const openSession = (sid) => {
				if (!sid || sid === "WORKSPACE_ROOT") return;
				try {
					const uiWs = readCtxService(props.ctx, "uiWorkspace");
					if (uiWs && typeof uiWs.openSession === "function") uiWs.openSession(sid);
				} catch {}
			};
			const lastJumpDispatchRef = (0, react.useRef)({
				key: "",
				ts: 0
			});
			const getCurrentLiveSessionId = (0, react.useCallback)(() => activeSidRef.current || extractSessionIdFromStoreObject(readCtxService(props.ctx, "sessions")) || extractSessionIdFromLocation() || "", [props.ctx]);
			const publishContextPendingJump = (0, react.useCallback)((targetSessionId, placementId, targetRevision, dispatchJumpEvent = true, opts = {}) => {
				if (typeof window === "undefined" || !targetSessionId || !placementId) return;
				const now = Date.now();
				const key = `${targetSessionId}::${placementId}::${targetRevision ?? ""}`;
				const payload = {
					sessionId: targetSessionId,
					placementId,
					...targetRevision !== void 0 ? { targetRevision } : {},
					ts: now
				};
				window.__DSH_CONTEXT_OS_PENDING_JUMP__ = payload;
				if (dispatchJumpEvent) {
					if (!opts.force && lastJumpDispatchRef.current.key === key && now - lastJumpDispatchRef.current.ts < 140) return;
					lastJumpDispatchRef.current = {
						key,
						ts: now
					};
					window.dispatchEvent(new CustomEvent("dsh-context-os:jump", { detail: payload }));
				}
			}, []);
			const emitContextOsChanged = (0, react.useCallback)((targetSessionId) => {
				if (typeof window === "undefined" || !targetSessionId) return;
				window.dispatchEvent(new CustomEvent("dsh-context-os:changed", { detail: { sessionId: targetSessionId } }));
			}, []);
			const ensureTargetSessionActive = (0, react.useCallback)(async (targetSessionId, { token = null, prefillPlacementId = "", targetRevision = void 0, timeoutMs = 4e3 } = {}) => {
				const curSid = getCurrentLiveSessionId();
				if (!targetSessionId || !curSid || targetSessionId === curSid) return {
					switched: false,
					staleEl: null
				};
				const staleFlow = typeof document !== "undefined" ? document.querySelector("[data-chat-flow]") : null;
				const staleSig = captureChatFlowDomSignature();
				if (prefillPlacementId && isRealContextOsPlacementId(prefillPlacementId)) publishContextPendingJump(targetSessionId, prefillPlacementId, targetRevision, false);
				suppressNextAutoFocusSidRef.current = targetSessionId;
				openSession(targetSessionId);
				const deadline = Date.now() + timeoutMs;
				while (Date.now() < deadline) {
					if (token && token.isCancelled?.()) return {
						switched: false,
						cancelled: true,
						staleEl: null
					};
					if (getCurrentLiveSessionId() === targetSessionId) {
						if (token) await token.sleep(45);
						else await new Promise((r) => setTimeout(r, 45));
						return {
							switched: true,
							staleEl: null
						};
					}
					if (staleFlow && !staleFlow.isConnected) return {
						switched: true,
						staleEl: null
					};
					const curSig = captureChatFlowDomSignature();
					if (staleSig.anchorCount > 0 && curSig.anchorCount === 0 || staleSig.firstKey && curSig.firstKey && curSig.firstKey !== staleSig.firstKey) return {
						switched: true,
						staleEl: null
					};
					if (token) await token.sleep(60);
					else await new Promise((r) => setTimeout(r, 60));
				}
				return {
					switched: getCurrentLiveSessionId() === targetSessionId,
					staleEl: null
				};
			}, [getCurrentLiveSessionId, publishContextPendingJump]);
			const waitForPlacementMounted = (0, react.useCallback)(async (p, timeoutMs = 4500, opts = {}) => {
				if (typeof document === "undefined" || !p) return null;
				return (await waitForChatTargetMounted(p, {
					timeoutMs,
					sessionId: opts.sessionId || activeSidRef.current,
					targetRevision: opts.targetRevision,
					token: opts.token || null,
					align: opts.align || "auto",
					excludeEl: opts.excludeEl || null,
					publishContextJump: opts.publishContextJump === false ? null : publishContextPendingJump,
					emitContextChanged: opts.emitContextChanged === false ? null : emitContextOsChanged
				})).el;
			}, [emitContextOsChanged, publishContextPendingJump]);
			const waitForElement = (0, react.useCallback)(async (finderFn, timeoutMs = 3500, token = null) => {
				const deadline = Date.now() + timeoutMs;
				while (Date.now() < deadline) {
					if (token && token.isCancelled?.()) return null;
					const el = finderFn();
					if (el) return el;
					if (token && typeof token.sleep === "function") {
						if (!await token.sleep(80)) return null;
					} else await new Promise((r) => setTimeout(r, 80));
				}
				if (token && token.isCancelled?.()) return null;
				return finderFn();
			}, []);
			const syncRightToggleToChatDom = (0, react.useCallback)(async (node, wantExpanded) => {
				if (!node || typeof document === "undefined") return;
				if (node.sessionId && activeSid && node.sessionId !== activeSid) return;
				syncingFromRightUntilRef.current = Date.now() + 650;
				const reconcileNodeExpandedFromDom = (targetNodeId, readActualFn) => {
					const checkOnce = () => {
						const actual = readActualFn();
						if (actual === null || actual === void 0) return;
						setExpandedContainers((prev) => {
							if (Boolean(prev[targetNodeId]) === Boolean(actual)) return prev;
							const next = { ...prev };
							if (actual) next[targetNodeId] = true;
							else delete next[targetNodeId];
							return next;
						});
					};
					setTimeout(checkOnce, 180);
					setTimeout(checkOnce, 460);
				};
				const isComp = Boolean(node.isCompression);
				if (node.kind === "context" && node.placement) {
					const p = node.placement;
					const pid = resolvePlacementId(p);
					if (!isComp && isNativeChatProcessPlacement(p)) {
						const findNativeHeader = () => {
							const resolved = resolveNativeTurnAndGroup(p);
							const ctrl = collectTurnProcessControls(resolved.turn, resolved.groupEl);
							if (ctrl.outerRow && !isElementEffectivelyHidden(ctrl.outerRow)) return ctrl.outerRow;
							if (resolved.groupEl && !isElementEffectivelyHidden(resolved.groupEl)) return resolved.groupEl;
							return ctrl.groupEls.find((g) => !isElementEffectivelyHidden(g)) || ctrl.outerRow || findChatDomTargetForPlacement(p);
						};
						const commitAnchor = captureToggleScrollAnchor(findNativeHeader);
						syncingFromRightUntilRef.current = Date.now() + 550;
						const res = setNativeProcessExpandedState(p, wantExpanded);
						commitAnchor();
						if (res.needsSecondPass && wantExpanded) setTimeout(() => {
							syncingFromRightUntilRef.current = Date.now() + 450;
							setNativeProcessExpandedState(p, true);
						}, 70);
						if (res.found) reconcileNodeExpandedFromDom(node.id, () => {
							const st = readNativeProcessExpandedState(p);
							return st.found ? st.expanded : null;
						});
						return;
					}
					const findPlacementEl = () => pid && !pid.startsWith("dom_") && !pid.startsWith("log_") ? document.querySelector(`[data-placement-id="${escapeCssAttrValue(pid)}"]:not([data-window-placeholder])`) : findChatDomTargetForPlacement(p);
					let el = findPlacementEl();
					if (!el && wantExpanded && pid && !pid.startsWith("dom_") && !pid.startsWith("log_")) {
						publishContextPendingJump(node.sessionId, pid, void 0, true);
						el = await waitForPlacementMounted(p, 2200);
					}
					if (el) {
						const commitAnchor = captureToggleScrollAnchor(() => findPlacementEl() || el);
						syncingFromRightUntilRef.current = Date.now() + 500;
						setChatContainerExpanded(el, isComp, wantExpanded);
						commitAnchor();
						reconcileNodeExpandedFromDom(node.id, () => readChatContainerExpanded(findPlacementEl() || el, isComp));
					}
					return;
				}
				if (node.kind === "container-child" && node.ownerPlacement) {
					const ownerEl = await waitForPlacementMounted(node.ownerPlacement, 800);
					if (!ownerEl) return;
					const findNestedEl = () => {
						return findNestedBlockDom(findChatDomTargetForPlacement(node.ownerPlacement) || ownerEl, node.slotPath, node.item);
					};
					const targetEl = findNestedEl();
					if (targetEl) {
						const commitAnchor = captureToggleScrollAnchor(() => findNestedEl() || targetEl);
						syncingFromRightUntilRef.current = Date.now() + 500;
						setChatContainerExpanded(targetEl, isComp, wantExpanded);
						commitAnchor();
						reconcileNodeExpandedFromDom(node.id, () => readChatContainerExpanded(findNestedEl() || targetEl, isComp));
					}
				}
			}, [
				activeSid,
				publishContextPendingJump,
				waitForPlacementMounted
			]);
			const toggleContainerExpand = (0, react.useCallback)((nodeId, nodeObj = null, skipChatSync = false) => {
				const wantNext = !expandedContainers[nodeId];
				setExpandedContainers((prev) => {
					const next = { ...prev };
					if (wantNext) next[nodeId] = true;
					else delete next[nodeId];
					return next;
				});
				if (!skipChatSync) {
					const targetNode = nodeObj || layout.byId.get(nodeId) || layout.semanticById?.get(nodeId);
					if (targetNode) syncRightToggleToChatDom(targetNode, wantNext);
				}
				return wantNext;
			}, [
				expandedContainers,
				layout.byId,
				layout.semanticById,
				syncRightToggleToChatDom
			]);
			const jumpToChatForPlacement = (0, react.useCallback)(async (p, sessionId, scrollOpts = {}) => {
				if (!p) return null;
				const pid = resolvePlacementId(p);
				const targetSid = sessionId || getCurrentLiveSessionId();
				const isRealContextOs = isRealContextOsPlacementId(pid);
				const ownToken = !scrollOpts.token;
				const token = scrollOpts.token || jumpCoordinatorRef.current.begin(`placement:${pid || "unknown"}`);
				try {
					const curSid = getCurrentLiveSessionId();
					let excludeEl = null;
					if (targetSid && curSid && targetSid !== curSid) {
						excludeEl = findMountedChatTargetForPlacement(p);
						if ((await ensureTargetSessionActive(targetSid, {
							token,
							prefillPlacementId: isRealContextOs ? pid : "",
							targetRevision: scrollOpts.targetRevision
						})).cancelled || token.isCancelled()) return null;
						if (getCurrentLiveSessionId() === targetSid) excludeEl = null;
					}
					if (token.isCancelled()) return null;
					const mounted = findMountedChatTargetForPlacement(p, { excludeEl });
					if (mounted) {
						if (!scrollOpts.skipFinalScroll) scrollAndStabilizeChatElement(() => findMountedChatTargetForPlacement(p, { excludeEl }), {
							...scrollOpts,
							token,
							finishTokenOnSettle: ownToken
						});
						return mounted;
					}
					const waitRes = await waitForChatTargetMounted(p, {
						sessionId: targetSid,
						targetRevision: scrollOpts.targetRevision,
						token,
						timeoutMs: scrollOpts.timeoutMs || 12e3,
						align: scrollOpts.align || "auto",
						excludeEl,
						publishContextJump: publishContextPendingJump,
						emitContextChanged: emitContextOsChanged
					});
					if (token.isCancelled() || !waitRes.el) {
						if (ownToken) token.finish();
						return null;
					}
					if (!scrollOpts.skipFinalScroll) scrollAndStabilizeChatElement(() => findMountedChatTargetForPlacement(p, { excludeEl }), {
						...scrollOpts,
						token,
						finishTokenOnSettle: ownToken
					});
					return waitRes.el;
				} catch {
					if (ownToken) token.finish();
					return null;
				}
			}, [
				emitContextOsChanged,
				ensureTargetSessionActive,
				getCurrentLiveSessionId,
				publishContextPendingJump
			]);
			(0, react.useCallback)((sessionId, placementId) => {
				if (!sessionId || !placementId) return;
				const leaf = findBranchLeafForPlacement(expandedTreesForLayout[sessionId]?.placements || [], placementId);
				setSelectedBranchTipBySession((prev) => ({
					...prev,
					[sessionId]: leaf
				}));
			}, [expandedTreesForLayout]);
			const switchBranchAndJump = (0, react.useCallback)(async (sessionId, p, scrollOpts = {}) => {
				if (!sessionId || !p) return null;
				const pid = resolvePlacementId(p);
				if (!pid) return null;
				const ownToken = !scrollOpts.token;
				const token = scrollOpts.token || jumpCoordinatorRef.current.begin(`branch:${pid}`);
				const tree = expandedTreesForLayout[sessionId];
				const tipPlacementId = findBranchLeafForPlacement(tree?.placements || [], pid) || pid;
				const reqSeq = (branchSwitchSeqRef.current[sessionId] || 0) + 1;
				branchSwitchSeqRef.current[sessionId] = reqSeq;
				const rollbackToConfirmedTip = () => {
					if (branchSwitchSeqRef.current[sessionId] !== reqSeq) return;
					const confirmed = confirmedBranchTipRef.current[sessionId];
					const serverTip = tree?.activeCursorPlacementId || null;
					setSelectedBranchTipBySession((prev) => {
						if (prev[sessionId] !== tipPlacementId) return prev;
						if (confirmed && confirmed !== serverTip) return {
							...prev,
							[sessionId]: confirmed
						};
						const next = { ...prev };
						delete next[sessionId];
						return next;
					});
				};
				const notifyBranchSwitchError = (msg) => {
					const toast = {
						text: msg,
						error: true,
						canUndo: false
					};
					if (actionToastTimerRef.current) clearTimeout(actionToastTimerRef.current);
					setActionToast(toast);
					actionToastTimerRef.current = setTimeout(() => {
						setActionToast((cur) => cur === toast ? null : cur);
					}, 4e3);
				};
				setSelectedBranchTipBySession((prev) => ({
					...prev,
					[sessionId]: tipPlacementId
				}));
				if (!isRealContextOsPlacementId(pid)) return jumpToChatForPlacement(p, sessionId, {
					...scrollOpts,
					token
				});
				let switchErrorMsg = "";
				try {
					const resp = await fetch("/api/context-os.op", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							sessionId,
							op: {
								type: "cursor.set",
								cursor: {
									kind: "placement",
									placementId: tipPlacementId
								}
							}
						})
					});
					const data = await resp.json().catch(() => null);
					if (resp.ok && data && data.ok !== false) {
						const targetRevision = data.state?.revision;
						const confirmedTip = data.state?.activeCursor?.placementId || tipPlacementId;
						if (branchSwitchSeqRef.current[sessionId] === reqSeq) confirmedBranchTipRef.current[sessionId] = confirmedTip;
						fetchSessionTreeData(sessionId, {
							silent: true,
							refresh: true,
							invalidate: true
						}).then((refreshedTree) => {
							if (branchSwitchSeqRef.current[sessionId] !== reqSeq) return;
							if (!refreshedTree || typeof refreshedTree !== "object") return;
							delete confirmedBranchTipRef.current[sessionId];
							setSelectedBranchTipBySession((prev) => {
								if (prev[sessionId] !== tipPlacementId) return prev;
								const next = { ...prev };
								delete next[sessionId];
								return next;
							});
						});
						if (token.isCancelled()) return null;
						if (getCurrentLiveSessionId() !== sessionId) {
							emitContextOsChanged(sessionId);
							if ((await ensureTargetSessionActive(sessionId, {
								token,
								prefillPlacementId: pid,
								targetRevision
							})).cancelled || token.isCancelled()) return null;
						} else emitContextOsChanged(sessionId);
						publishContextPendingJump(sessionId, pid, targetRevision, true, { force: true });
						const waitRes = await waitForChatTargetMounted(p, {
							sessionId,
							targetRevision,
							token,
							timeoutMs: scrollOpts.timeoutMs || 12e3,
							align: scrollOpts.align || "auto",
							publishContextJump: publishContextPendingJump,
							emitContextChanged: emitContextOsChanged
						});
						if (token.isCancelled() || !waitRes.el) {
							if (ownToken) token.finish();
							return null;
						}
						if (!scrollOpts.skipFinalScroll) scrollAndStabilizeChatElement(() => findMountedChatTargetForPlacement(p), {
							...scrollOpts,
							token,
							finishTokenOnSettle: ownToken
						});
						return waitRes.el;
					}
					switchErrorMsg = data?.error || `切换分支失败 (HTTP ${resp.status})`;
				} catch (err) {
					switchErrorMsg = err instanceof Error ? `切换分支失败：${err.message}` : `切换分支失败：${String(err)}`;
				}
				rollbackToConfirmedTip();
				if (switchErrorMsg && branchSwitchSeqRef.current[sessionId] === reqSeq) {
					console.warn("[dsh-workspace-node-tree] switchBranchAndJump failed:", switchErrorMsg);
					notifyBranchSwitchError(switchErrorMsg);
				}
				if (ownToken) token.finish();
				return null;
			}, [
				expandedTreesForLayout,
				emitContextOsChanged,
				ensureTargetSessionActive,
				fetchSessionTreeData,
				getCurrentLiveSessionId,
				jumpToChatForPlacement,
				publishContextPendingJump
			]);
			const jumpToContainerChild = (0, react.useCallback)(async (childNode, opts = {}) => {
				if (!childNode || !childNode.ownerPlacement) return null;
				const ownerP = childNode.ownerPlacement;
				const sid = childNode.sessionId || getCurrentLiveSessionId();
				const scrollOpts = opts.align ? { align: opts.align } : {};
				const token = jumpCoordinatorRef.current.begin(`child:${childNode.id || resolvePlacementId(ownerP) || "unknown"}`);
				try {
					let ownerEl = null;
					if (childNode.isOnBranchPath === false) ownerEl = await switchBranchAndJump(sid, ownerP, {
						...scrollOpts,
						token,
						skipFinalScroll: true
					});
					else ownerEl = await jumpToChatForPlacement(ownerP, sid, {
						...scrollOpts,
						token,
						skipFinalScroll: true
					});
					if (token.isCancelled() || !ownerEl) {
						token.finish();
						return null;
					}
					const resolveLiveOwnerEl = () => {
						const live = findMountedChatTargetForPlacement(ownerP);
						if (live) {
							ownerEl = live;
							return live;
						}
						return ownerEl && ownerEl.isConnected ? ownerEl : null;
					};
					syncingFromRightUntilRef.current = Date.now() + 1800;
					if (isNativeChatProcessPlacement(ownerP)) {
						const nativeRes = setNativeProcessExpandedState(ownerP, true, resolveLiveOwnerEl());
						if (nativeRes.changed) {
							if (!await token.sleep(120)) return null;
							if (nativeRes.needsSecondPass) {
								setNativeProcessExpandedState(ownerP, true, resolveLiveOwnerEl());
								if (!await token.sleep(90)) return null;
							}
						}
					} else {
						const chain = Array.isArray(childNode.ancestorChain) ? childNode.ancestorChain : [];
						for (const anc of chain) {
							if (token.isCancelled()) return null;
							const ancEl = anc.slotPath && anc.slotPath.length > 0 ? await waitForElement(() => {
								const lo = resolveLiveOwnerEl();
								return lo ? findNestedBlockDom(lo, anc.slotPath, null) : null;
							}, 4e3, token) || resolveLiveOwnerEl() : resolveLiveOwnerEl();
							if (token.isCancelled() || !ancEl) continue;
							const wantFrozenReveal = Boolean(anc.isCompression && anc.needsFrozenReveal);
							if (!anc.isCompression || wantFrozenReveal) {
								if (setChatContainerExpanded(ancEl, wantFrozenReveal, true)) {
									if (!await token.sleep(wantFrozenReveal ? 180 : 110)) return null;
								}
							}
						}
					}
					if (token.isCancelled()) return null;
					const resolveTargetChild = () => {
						const lo = resolveLiveOwnerEl();
						if (!lo) return null;
						return findNestedBlockDom(lo, childNode.slotPath, childNode.item);
					};
					const targetEl = await waitForElement(resolveTargetChild, 4500, token);
					if (token.isCancelled()) return null;
					if (targetEl && typeof opts.syncSelfExpanded === "boolean") {
						syncingFromRightUntilRef.current = Date.now() + 650;
						setChatContainerExpanded(targetEl, Boolean(childNode.isCompression), opts.syncSelfExpanded);
					}
					const finalEl = targetEl || resolveLiveOwnerEl();
					if (!finalEl) {
						token.finish();
						return null;
					}
					scrollAndStabilizeChatElement(() => resolveTargetChild() || resolveLiveOwnerEl(), {
						...scrollOpts,
						token,
						finishTokenOnSettle: true
					});
					return finalEl;
				} catch {
					token.finish();
					return null;
				}
			}, [
				getCurrentLiveSessionId,
				jumpToChatForPlacement,
				switchBranchAndJump,
				waitForElement
			]);
			const resetBranchPreview = (0, react.useCallback)((sessionId) => {
				setSelectedBranchTipBySession((prev) => {
					const next = { ...prev };
					delete next[sessionId];
					return next;
				});
			}, []);
			const showActionToast = (0, react.useCallback)((toast) => {
				if (actionToastTimerRef.current) clearTimeout(actionToastTimerRef.current);
				setActionToast(toast);
				if (toast) actionToastTimerRef.current = setTimeout(() => {
					setActionToast((cur) => cur === toast ? null : cur);
				}, toast.canUndo ? 8e3 : 4e3);
			}, []);
			const jumpToLineageAnchor = (0, react.useCallback)(async ({ sessionId: targetSid, placementId: targetPid, placement: placementHint = null, railPortal: portalHint = null } = {}) => {
				if (!targetSid) return;
				setCommPopoverOpen(false);
				setHoveredAnchorInfo(null);
				if (targetPid) revealPlacementOnSessionRail(targetSid, targetPid, portalHint);
				if (!expandedSessionIds[targetSid]) setExpandedSessionIds((prev) => ({
					...prev,
					[targetSid]: true
				}));
				let targetTree = treeCache[targetSid] || expandedTreesRef.current?.[targetSid] || null;
				if (!targetTree || !Array.isArray(targetTree.placements)) targetTree = await fetchSessionTreeData(targetSid, { silent: true });
				if (targetPid) {
					const targetCtxId = `ctx::${targetSid}::${targetPid}`;
					const flat = layout.byId.get(targetCtxId);
					if (flat) flyToNode(flat, Math.max(.85, camRef.current.zoom || 1));
					const matchedPlacement = placementHint || (Array.isArray(targetTree?.placements) ? targetTree.placements.find((p) => p && resolvePlacementId(p) === String(targetPid)) : null) || { id: String(targetPid) };
					await jumpToChatForPlacement(matchedPlacement, targetSid, { align: "start" });
				} else {
					const sessNode = layout.byId.get(targetSid);
					if (sessNode) flyToNode(sessNode, 1);
					openSession(targetSid);
				}
			}, [
				expandedSessionIds,
				treeCache,
				fetchSessionTreeData,
				revealPlacementOnSessionRail,
				layout.byId,
				flyToNode,
				jumpToChatForPlacement
			]);
			const selectionAnalysis = (0, react.useMemo)(() => analyzeNodeSelection(selectedIds, layout, expandedTreesForLayout, graph), [
				selectedIds,
				layout,
				expandedTreesForLayout,
				graph
			]);
			const runContextEditOp = (0, react.useCallback)(async (sessionId, bodyPayload, successLabel, { clearAfter = false } = {}) => {
				if (!sessionId || !selectionAnalysis.editable) return null;
				setEditBusy(true);
				setDeleteConfirmState(null);
				try {
					const expectedRevision = typeof selectionAnalysis.tree?.revision === "number" ? selectionAnalysis.tree.revision : void 0;
					const resp = await fetch("/api/context-os.op", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							sessionId,
							...expectedRevision !== void 0 ? { expectedRevision } : {},
							...bodyPayload
						})
					});
					const data = await resp.json().catch(() => null);
					if (!resp.ok || !data || data.ok === false) {
						showActionToast({
							text: data?.error || `操作失败 (HTTP ${resp.status})`,
							error: true,
							canUndo: false
						});
						return null;
					}
					if (clearAfter) {
						setSelectedIds([]);
						setSelectionAnchorId(null);
					}
					emitContextOsChanged(sessionId);
					fetchSessionTreeData(sessionId, {
						silent: true,
						refresh: true,
						invalidate: true
					});
					showActionToast({
						text: successLabel,
						error: false,
						canUndo: true,
						sessionId
					});
					return data;
				} catch (err) {
					showActionToast({
						text: err instanceof Error ? err.message : "操作请求失败",
						error: true,
						canUndo: false
					});
					return null;
				} finally {
					setEditBusy(false);
				}
			}, [
				selectionAnalysis,
				emitContextOsChanged,
				fetchSessionTreeData,
				showActionToast
			]);
			const handleUndoLastEdit = (0, react.useCallback)(async (targetSid) => {
				const sid = targetSid || actionToast?.sessionId || selectionAnalysis.sessionId;
				if (!sid) return;
				setEditBusy(true);
				try {
					const resp = await fetch("/api/context-os.undo", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ sessionId: sid })
					});
					const data = await resp.json().catch(() => null);
					if (!resp.ok || !data || data.ok === false) {
						showActionToast({
							text: data?.error || "无可撤销操作",
							error: true,
							canUndo: false
						});
						return;
					}
					emitContextOsChanged(sid);
					fetchSessionTreeData(sid, {
						silent: true,
						refresh: true,
						invalidate: true
					});
					showActionToast({
						text: "已撤销上一步编辑",
						error: false,
						canUndo: false,
						canRedo: true,
						sessionId: sid
					});
				} catch (err) {
					showActionToast({
						text: err instanceof Error ? err.message : "撤销失败",
						error: true,
						canUndo: false
					});
				} finally {
					setEditBusy(false);
				}
			}, [
				actionToast,
				selectionAnalysis.sessionId,
				emitContextOsChanged,
				fetchSessionTreeData,
				showActionToast
			]);
			const handleRedoLastEdit = (0, react.useCallback)(async (targetSid) => {
				const sid = targetSid || actionToast?.sessionId || selectionAnalysis.sessionId;
				if (!sid) return;
				setEditBusy(true);
				try {
					const resp = await fetch("/api/context-os.redo", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({ sessionId: sid })
					});
					const data = await resp.json().catch(() => null);
					if (!resp.ok || !data || data.ok === false) {
						showActionToast({
							text: data?.error || "无可重做操作",
							error: true,
							canUndo: false
						});
						return;
					}
					emitContextOsChanged(sid);
					fetchSessionTreeData(sid, {
						silent: true,
						refresh: true,
						invalidate: true
					});
					showActionToast({
						text: "已重做编辑",
						error: false,
						canUndo: true,
						sessionId: sid
					});
				} catch (err) {
					showActionToast({
						text: err instanceof Error ? err.message : "重做失败",
						error: true,
						canUndo: false
					});
				} finally {
					setEditBusy(false);
				}
			}, [
				actionToast,
				selectionAnalysis.sessionId,
				emitContextOsChanged,
				fetchSessionTreeData,
				showActionToast
			]);
			const handleCopySelected = (0, react.useCallback)(async () => {
				if (!selectionAnalysis.canCopy || !selectionAnalysis.sessionId) return;
				const sid = selectionAnalysis.sessionId;
				setEditBusy(true);
				try {
					const resp = await fetch("/api/context-os.serialize", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							sessionId: sid,
							nodeIds: selectionAnalysis.copyNodeIds
						})
					});
					const data = await resp.json().catch(() => null);
					if (!resp.ok || !data || data.ok === false || !Array.isArray(data.blocks)) {
						showActionToast({
							text: data?.error || `复制失败 (HTTP ${resp.status})`,
							error: true,
							canUndo: false
						});
						return;
					}
					const blocks = data.blocks;
					setClipboardState({
						blocks,
						sourceSessionId: sid,
						count: blocks.length
					});
					try {
						if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") await navigator.clipboard.writeText(JSON.stringify({
							kind: "dsh-context-os-blocks",
							blocks
						}));
					} catch {}
					showActionToast({
						text: `已复制 ${blocks.length} 项，可在选中处前贴/后贴`,
						error: false,
						canUndo: false
					});
				} catch (err) {
					showActionToast({
						text: err instanceof Error ? err.message : "复制失败",
						error: true,
						canUndo: false
					});
				} finally {
					setEditBusy(false);
				}
			}, [selectionAnalysis, showActionToast]);
			const handlePasteAtEdge = (0, react.useCallback)(async (side) => {
				if (!selectionAnalysis.editable || !clipboardState?.blocks?.length) return;
				const anchor = side === "before" ? selectionAnalysis.insertBeforeAnchor : selectionAnalysis.insertAfterAnchor;
				if (!anchor) return;
				const op = anchor.kind === "topSeam" ? {
					type: "placement.paste",
					afterPlacementId: anchor.afterPlacementId,
					blocks: clipboardState.blocks
				} : {
					type: "placement.paste",
					ownerPlacementId: anchor.ownerPlacementId,
					containerPath: anchor.containerPath,
					targetIndex: anchor.targetIndex,
					blocks: clipboardState.blocks
				};
				await runContextEditOp(selectionAnalysis.sessionId, { op }, `已在${side === "before" ? "前侧" : "后侧"}粘贴 ${clipboardState.blocks.length} 项`);
			}, [
				selectionAnalysis,
				clipboardState,
				runContextEditOp
			]);
			const handleSelectSide = (0, react.useCallback)((side) => {
				const ids = side === "before" ? selectionAnalysis.beforeIds : selectionAnalysis.afterIds;
				if (!Array.isArray(ids) || ids.length === 0) return;
				setDeleteConfirmState(null);
				setDraftEditor(null);
				setCompressEditor(null);
				selectionAnchorIdRef.current = ids[0];
				setSelectionAnchorId(ids[0]);
				setSelectedIds(ids);
			}, [selectionAnalysis.beforeIds, selectionAnalysis.afterIds]);
			const handleOpenEditDraft = (0, react.useCallback)(async (isSummaryMode = false) => {
				if (!selectionAnalysis.editable || !selectionAnalysis.singleItem) return;
				const item = selectionAnalysis.singleItem;
				const sid = selectionAnalysis.sessionId;
				const baseRevision = typeof selectionAnalysis.tree?.revision === "number" ? selectionAnalysis.tree.revision : void 0;
				setDeleteConfirmState(null);
				setCompressEditor(null);
				if (isSummaryMode) {
					const children = item.kind === "context" ? item.placement?.containerChildren || [] : item.item?.children || [];
					const sumIdx = children.findIndex((c) => c && (c.slotRole === "summary" || c.kind === "summary"));
					const sumChild = sumIdx >= 0 ? children[sumIdx] : null;
					const sumNodeId = sumChild?.nodeId ? String(sumChild.nodeId) : "";
					const initialTitle = item.placement?.compression?.summaryTitle || sumChild?.title || item.placement?.title || item.item?.title || "上下文摘要";
					const initialText = item.placement?.compression?.summaryPreview || sumChild?.summary || sumChild?.text || "";
					const ownerPlacementId = item.kind === "context" ? resolvePlacementId(item.placement) : item.ownerPlacementId;
					const summaryPath = sumChild && sumNodeId ? [...item.kind === "container-child" ? item.childPath || [] : [], {
						index: sumIdx,
						expectedNodeId: sumNodeId
					}] : null;
					const draftId = `edit-sum::${Date.now()}`;
					setDraftEditor({
						id: draftId,
						mode: "edit-summary",
						sessionId: sid,
						baseRevision,
						ownerPlacementId,
						summaryPath,
						summaryNodeId: sumNodeId,
						role: "summary",
						title: initialTitle,
						text: initialText,
						pinned: false,
						loading: Boolean(sumNodeId),
						loadFailed: false,
						error: "",
						canBranch: false,
						isSummaryMember: true
					});
					if (sumNodeId) try {
						const resp = await fetch(`/api/context-os.node?sessionId=${encodeURIComponent(sid)}&nodeId=${encodeURIComponent(sumNodeId)}`);
						const data = await resp.json().catch(() => null);
						const loadedText = resp.ok && data && data.ok !== false ? data.body?.text ?? data.node?.inlineText ?? null : null;
						if (loadedText !== null) {
							const loadedTitle = data.node?.title || initialTitle;
							setDraftEditor((cur) => cur && cur.id === draftId ? {
								...cur,
								...cur.userEdited ? {} : {
									title: loadedTitle,
									text: loadedText
								},
								loading: false,
								loadFailed: false,
								error: ""
							} : cur);
						} else {
							const reason = data?.error || `HTTP ${resp.status}`;
							setDraftEditor((cur) => cur && cur.id === draftId ? {
								...cur,
								loading: false,
								loadFailed: true,
								error: `加载摘要全文失败（${reason}），为防止覆盖长正文已禁止保存`
							} : cur);
						}
					} catch (err) {
						const reason = err instanceof Error ? err.message : String(err);
						setDraftEditor((cur) => cur && cur.id === draftId ? {
							...cur,
							loading: false,
							loadFailed: true,
							error: `加载摘要全文失败（${reason}），为防止覆盖长正文已禁止保存`
						} : cur);
					}
					return;
				}
				const nodeId = item.kind === "context" ? item.placement?.nodeId : item.item?.nodeId;
				const placementId = item.kind === "context" ? resolvePlacementId(item.placement) : item.ownerPlacementId;
				const path = item.kind === "container-child" ? item.childPath || [] : [];
				const rawKind = (item.kind === "context" ? item.placement?.kind || item.placement?.role : item.item?.kind || item.item?.role) || "user";
				const initialTitle = (item.kind === "context" ? item.placement?.title : item.item?.title) || "";
				const initialText = (item.kind === "context" ? item.placement?.text || item.placement?.summary : item.item?.text || item.item?.summary) || "";
				const isSum = Boolean(selectionAnalysis.isSingleSummaryMember);
				const canBranch = Boolean(!isSum && selectionAnalysis.hasTailAfterSingle);
				const draftId = `edit-body::${Date.now()}`;
				const isNestedChild = item.kind === "container-child" || path.length > 0;
				const needsFetch = Boolean(nodeId || !isNestedChild && placementId && baseRevision !== void 0);
				setDraftEditor({
					id: draftId,
					mode: "edit-body",
					sessionId: sid,
					baseRevision,
					placementId,
					path,
					nodeId: nodeId ? String(nodeId) : "",
					role: String(rawKind),
					title: initialTitle,
					text: initialText,
					pinned: Boolean(item.kind === "context" ? item.placement?.pinned : item.item?.pinned),
					loading: needsFetch,
					loadFailed: isNestedChild && !nodeId,
					userEdited: false,
					error: isNestedChild && !nodeId ? "缺少子节点 nodeId，为防止误用父容器正文已禁止保存" : "",
					canBranch,
					isSummaryMember: isSum
				});
				if (!needsFetch) return;
				try {
					let loadedText = null;
					let loadedTitle = null;
					let lastReason = "";
					if (nodeId) {
						const resp = await fetch(`/api/context-os.node?sessionId=${encodeURIComponent(sid)}&nodeId=${encodeURIComponent(String(nodeId))}`);
						const data = await resp.json().catch(() => null);
						if (resp.ok && data && data.ok !== false) {
							const returnedNodeId = data.node?.id != null && String(data.node.id).trim() !== "" ? String(data.node.id) : null;
							if (!returnedNodeId) lastReason = `返回缺少节点 ID（期望 ${nodeId}）`;
							else if (returnedNodeId !== String(nodeId)) lastReason = `返回节点 ID 不匹配（期望 ${nodeId}，实际 ${returnedNodeId}）`;
							else {
								loadedText = data.body?.text ?? data.node?.inlineText ?? null;
								loadedTitle = data.node?.title ?? null;
							}
						} else lastReason = data?.error || `HTTP ${resp.status}`;
					}
					if (loadedText === null && !isNestedChild && placementId && baseRevision !== void 0) {
						const resp = await fetch(`/api/context-os.detail?sessionId=${encodeURIComponent(sid)}&placementId=${encodeURIComponent(placementId)}&revision=${encodeURIComponent(String(baseRevision))}`);
						const data = await resp.json().catch(() => null);
						if (resp.ok && data && data.ok !== false && data.node) {
							const returnedNodeId = data.node.id != null && String(data.node.id).trim() !== "" ? String(data.node.id) : null;
							if (nodeId && (!returnedNodeId || returnedNodeId !== String(nodeId))) lastReason = returnedNodeId ? `返回节点 ID 不匹配（期望 ${nodeId}，实际 ${returnedNodeId}）` : `返回缺少节点 ID（期望 ${nodeId}）`;
							else {
								loadedText = data.node.effectiveText ?? data.node.body?.text ?? null;
								loadedTitle = data.node.title ?? null;
							}
						} else lastReason = data?.error || `HTTP ${resp.status}`;
					}
					if (loadedText !== null) setDraftEditor((cur) => cur && cur.id === draftId ? {
						...cur,
						...cur.userEdited ? {} : {
							text: loadedText,
							...loadedTitle ? { title: loadedTitle } : {}
						},
						loading: false,
						loadFailed: false,
						error: ""
					} : cur);
					else setDraftEditor((cur) => cur && cur.id === draftId ? {
						...cur,
						loading: false,
						loadFailed: true,
						error: `加载消息全文失败（${lastReason || "未返回正文"}），为防止覆盖长正文已禁止保存`
					} : cur);
				} catch (err) {
					const reason = err instanceof Error ? err.message : String(err);
					setDraftEditor((cur) => cur && cur.id === draftId ? {
						...cur,
						loading: false,
						loadFailed: true,
						error: `加载消息全文失败（${reason}），为防止覆盖长正文已禁止保存`
					} : cur);
				}
			}, [selectionAnalysis]);
			const handleOpenInsertDraft = (0, react.useCallback)((side) => {
				if (!selectionAnalysis.editable) return;
				const anchor = side === "before" ? selectionAnalysis.insertBeforeAnchor : selectionAnalysis.insertAfterAnchor;
				if (!anchor) return;
				const sid = selectionAnalysis.sessionId;
				const baseRevision = typeof selectionAnalysis.tree?.revision === "number" ? selectionAnalysis.tree.revision : void 0;
				const canBranch = side === "before" ? Boolean(selectionAnalysis.hasTailAfterInsertBefore) : Boolean(selectionAnalysis.hasTailAfterInsertAfter);
				setDeleteConfirmState(null);
				setCompressEditor(null);
				setDraftEditor({
					id: `insert-${side}::${Date.now()}`,
					mode: "insert",
					insertSide: side,
					insertAnchor: anchor,
					sessionId: sid,
					baseRevision,
					role: "user",
					title: "",
					text: "",
					pinned: true,
					pinnedTouched: false,
					loading: false,
					error: "",
					canBranch,
					isSummaryMember: false
				});
			}, [selectionAnalysis]);
			const handleCommitDraft = (0, react.useCallback)(async ({ mode = "save", triggerRun = false } = {}) => {
				const draft = draftEditorRef.current;
				if (!draft || editBusy || draft.loading) return;
				if (draft.loadFailed) {
					setDraftEditor((cur) => cur ? {
						...cur,
						error: cur.error || "加载原文失败，为防止覆盖长正文已禁止保存"
					} : cur);
					return;
				}
				if (draft.isSummaryMember && mode !== "save") {
					setDraftEditor((cur) => cur ? {
						...cur,
						error: "截断摘要的后续前请先解压"
					} : cur);
					return;
				}
				const sid = draft.sessionId;
				let payload = null;
				let successLabel = "已保存修改";
				if (draft.mode === "insert") {
					const text = draft.text ?? "";
					if (!text.trim()) {
						setDraftEditor((cur) => cur ? {
							...cur,
							error: "请输入要插入的正文内容"
						} : cur);
						return;
					}
					const role = draft.role || "user";
					const nodeId = `n_${typeof crypto !== "undefined" && typeof crypto.randomUUID === "function" ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10)}`;
					const defaultTitle = role === "user" ? "User" : role === "assistant" ? "Assistant" : "System";
					const createOp = {
						type: "node.create",
						id: nodeId,
						kind: role,
						title: draft.title && draft.title.trim() || defaultTitle,
						text,
						...draft.pinned ? { pinned: true } : {}
					};
					const anchor = draft.insertAnchor;
					payload = { ops: [createOp, anchor.kind === "topSeam" ? {
						type: "placement.insertAfter",
						afterPlacementId: anchor.afterPlacementId,
						nodeId,
						mode
					} : {
						type: "group.insertChild",
						ownerPlacementId: anchor.ownerPlacementId,
						containerPath: anchor.containerPath,
						targetIndex: anchor.targetIndex,
						nodeId,
						mode
					}] };
					successLabel = mode === "branch" ? "已插入并切换到新分支" : "已插入消息";
				} else if (draft.mode === "edit-summary") {
					if (!draft.text || !draft.text.trim()) {
						setDraftEditor((cur) => cur ? {
							...cur,
							error: "摘要正文不能为空"
						} : cur);
						return;
					}
					payload = { op: draft.summaryPath && draft.ownerPlacementId ? {
						type: "placement.editAction",
						mode: "save",
						placementId: draft.ownerPlacementId,
						path: draft.summaryPath,
						...draft.title?.trim() ? { title: draft.title.trim() } : {},
						text: draft.text
					} : {
						type: "node.update",
						nodeId: draft.summaryNodeId,
						...draft.title?.trim() ? { title: draft.title.trim() } : {},
						text: draft.text
					} };
					successLabel = "已更新摘要";
				} else {
					payload = { op: {
						type: "placement.editAction",
						mode,
						placementId: draft.placementId,
						...Array.isArray(draft.path) && draft.path.length > 0 ? { path: draft.path } : {},
						...draft.title?.trim() ? { title: draft.title.trim() } : {},
						text: draft.text ?? ""
					} };
					successLabel = mode === "branch" ? "已保存并切换到新分支" : "已保存正文";
				}
				const res = await runContextEditOp(sid, {
					...typeof draft.baseRevision === "number" ? { expectedRevision: draft.baseRevision } : {},
					...payload
				}, successLabel);
				if (!res) return;
				setDraftEditor(null);
				if (triggerRun) try {
					const nextRev = typeof res.state?.revision === "number" ? res.state.revision : void 0;
					const cursor = res.state?.activeCursor;
					const expectedCursorId = cursor?.kind === "placement" ? `placement:${cursor.placementId}` : cursor?.kind === "slice" ? `slice:${cursor.sliceId}` : void 0;
					const runResp = await fetch("/api/context-os.run", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							sessionId: sid,
							...nextRev !== void 0 ? { expectedRevision: nextRev } : {},
							...expectedCursorId ? { expectedCursorId } : {}
						})
					});
					const runData = await runResp.json().catch(() => null);
					if (!runResp.ok || !runData || runData.ok === false) showActionToast({
						text: runData?.error || "已保存，但触发运行失败",
						error: true,
						canUndo: true,
						sessionId: sid
					});
					else showActionToast({
						text: mode === "branch" ? "已分叉并触发运行" : "已保存并触发运行",
						error: false,
						canUndo: true,
						sessionId: sid
					});
				} catch (err) {
					showActionToast({
						text: err instanceof Error ? err.message : "已保存，但触发运行失败",
						error: true,
						canUndo: true,
						sessionId: sid
					});
				}
			}, [
				editBusy,
				runContextEditOp,
				showActionToast
			]);
			const handleOpenCompressEditor = (0, react.useCallback)(async () => {
				if (!selectionAnalysis.canCompress || !selectionAnalysis.compressSelection) return;
				const sid = selectionAnalysis.sessionId;
				const baseRevision = typeof selectionAnalysis.tree?.revision === "number" ? selectionAnalysis.tree.revision : void 0;
				const sel = selectionAnalysis.compressSelection;
				setDeleteConfirmState(null);
				setDraftEditor(null);
				if (compressAbortRef.current) {
					try {
						compressAbortRef.current.abort();
					} catch {}
					compressAbortRef.current = null;
				}
				const editorId = `comp::${Date.now()}`;
				setCompressEditor({
					id: editorId,
					sessionId: sid,
					baseRevision,
					selection: sel,
					title: "",
					summaryText: "",
					instruction: "",
					preview: null,
					loadingPreview: true,
					generating: false,
					error: ""
				});
				try {
					const resp = await fetch("/api/context-os.compress-preview", {
						method: "POST",
						headers: { "Content-Type": "application/json" },
						body: JSON.stringify({
							sessionId: sid,
							...baseRevision !== void 0 ? { expectedRevision: baseRevision } : {},
							...sel
						})
					});
					const data = await resp.json().catch(() => null);
					if (!resp.ok || !data || data.ok === false) {
						setCompressEditor((cur) => cur && cur.id === editorId ? {
							...cur,
							loadingPreview: false,
							error: data?.error || `压缩预览失败 (HTTP ${resp.status})`
						} : cur);
						return;
					}
					setCompressEditor((cur) => cur && cur.id === editorId ? {
						...cur,
						loadingPreview: false,
						preview: data,
						baseRevision: data.revision ?? cur.baseRevision
					} : cur);
				} catch (err) {
					setCompressEditor((cur) => cur && cur.id === editorId ? {
						...cur,
						loadingPreview: false,
						error: err instanceof Error ? err.message : "压缩预览失败"
					} : cur);
				}
			}, [selectionAnalysis]);
			const handleGenerateCompressSummary = (0, react.useCallback)(async () => {
				const ed = compressEditorRef.current;
				if (!ed || ed.generating) return;
				const controller = new AbortController();
				compressAbortRef.current = controller;
				setCompressEditor((cur) => cur && cur.id === ed.id ? {
					...cur,
					generating: true,
					error: ""
				} : cur);
				try {
					const resp = await fetch("/api/context-os.summarize", {
						method: "POST",
						headers: {
							"Content-Type": "application/json",
							Accept: "application/json"
						},
						signal: controller.signal,
						body: JSON.stringify({
							sessionId: ed.sessionId,
							...ed.baseRevision !== void 0 ? { expectedRevision: ed.baseRevision } : {},
							...ed.selection,
							...ed.instruction?.trim() ? { instruction: ed.instruction.trim() } : {}
						})
					});
					const data = await resp.json().catch(() => null);
					if (controller.signal.aborted) return;
					if (!resp.ok || !data || data.ok === false) {
						setCompressEditor((cur) => cur && cur.id === ed.id ? {
							...cur,
							generating: false,
							error: data?.error || `摘要生成失败 (HTTP ${resp.status})`
						} : cur);
						return;
					}
					setCompressEditor((cur) => cur && cur.id === ed.id ? {
						...cur,
						generating: false,
						title: data.suggestedTitle || cur.title || "上下文摘要",
						summaryText: data.summaryText || cur.summaryText
					} : cur);
				} catch (err) {
					if (controller.signal.aborted) return;
					setCompressEditor((cur) => cur && cur.id === ed.id ? {
						...cur,
						generating: false,
						error: err instanceof Error ? err.message : "摘要生成失败"
					} : cur);
				} finally {
					if (compressAbortRef.current === controller) compressAbortRef.current = null;
				}
			}, []);
			const handleConfirmCompress = (0, react.useCallback)(async (strategyOverride) => {
				const ed = compressEditorRef.current;
				if (!ed || editBusy) return;
				if (!ed.summaryText || !ed.summaryText.trim()) {
					setCompressEditor((cur) => cur ? {
						...cur,
						error: "请输入或生成摘要正文后再压缩"
					} : cur);
					return;
				}
				const impactKind = ed.preview?.branchImpact?.kind || "none";
				const crossBranchStrategy = strategyOverride || (impactKind === "none" ? "requireConfirm" : "branchAndCompress");
				const op = {
					type: "group.compress",
					...ed.selection,
					summaryTitle: ed.title && ed.title.trim() || "上下文摘要",
					summaryText: ed.summaryText.trim(),
					crossBranchStrategy
				};
				if (await runContextEditOp(ed.sessionId, {
					...typeof ed.baseRevision === "number" ? { expectedRevision: ed.baseRevision } : {},
					op
				}, crossBranchStrategy === "branchAndCompress" ? "已分支并压缩为摘要" : "已压缩为摘要", { clearAfter: true })) setCompressEditor(null);
			}, [editBusy, runContextEditOp]);
			const handleDecompressSelected = (0, react.useCallback)((dissolve = false) => {
				if (!selectionAnalysis.canDecompress || !selectionAnalysis.singleItem) return;
				const item = selectionAnalysis.singleItem;
				const op = item.kind === "context" ? {
					type: "group.decompress",
					placementId: resolvePlacementId(item.placement),
					dissolve: Boolean(dissolve)
				} : {
					type: "group.decompress",
					placementId: item.ownerPlacementId,
					childSlotPath: item.slotPath || [],
					dissolve: Boolean(dissolve)
				};
				runContextEditOp(selectionAnalysis.sessionId, { op }, dissolve ? "已解压并解散压缩组" : "已解压并保留组", { clearAfter: dissolve });
			}, [selectionAnalysis, runContextEditOp]);
			const handleUngroupSelected = (0, react.useCallback)(() => {
				if (!selectionAnalysis.canUngroup || !selectionAnalysis.singleItem) return;
				const item = selectionAnalysis.singleItem;
				const op = item.kind === "context" ? {
					type: "group.ungroup",
					placementId: resolvePlacementId(item.placement)
				} : {
					type: "group.ungroup",
					ownerPlacementId: item.ownerPlacementId,
					path: item.childPath || []
				};
				runContextEditOp(selectionAnalysis.sessionId, { op }, "已解散组", { clearAfter: true });
			}, [selectionAnalysis, runContextEditOp]);
			const handleGroupSelected = (0, react.useCallback)(() => {
				if (!selectionAnalysis.canGroup) return;
				const op = selectionAnalysis.allTopLevel ? {
					type: "group.create",
					placementIds: selectionAnalysis.topPlacementIds,
					title: "分组"
				} : {
					type: "group.create",
					ownerPlacementId: selectionAnalysis.nestedOwnerPlacementId,
					containerPath: selectionAnalysis.nestedContainerPath,
					childSteps: selectionAnalysis.nestedChildSteps,
					title: "子组"
				};
				runContextEditOp(selectionAnalysis.sessionId, { op }, "已编为组", { clearAfter: true });
			}, [selectionAnalysis, runContextEditOp]);
			const handleTogglePinSelected = (0, react.useCallback)(() => {
				if (!selectionAnalysis.canPin) return;
				const targetPinned = !selectionAnalysis.allPinned;
				const ops = selectionAnalysis.pinNodeIds.map((nodeId) => ({
					type: "node.setPinned",
					nodeId,
					pinned: targetPinned
				}));
				runContextEditOp(selectionAnalysis.sessionId, ops.length === 1 ? { op: ops[0] } : { ops }, targetPinned ? `已钉住 ${ops.length} 项` : `已取消钉住 ${ops.length} 项`);
			}, [selectionAnalysis, runContextEditOp]);
			const requestDeleteForScope = (0, react.useCallback)(async (sid, scope, itemsForNested = []) => {
				if (!sid || !scope || !selectionAnalysis.editable) return;
				setDraftEditor(null);
				setCompressEditor(null);
				if (scope.kind === "top") {
					setEditBusy(true);
					try {
						const resp = await fetch("/api/context-os.plan-remove", {
							method: "POST",
							headers: { "Content-Type": "application/json" },
							body: JSON.stringify({
								sessionId: sid,
								placementIds: scope.placementIds
							})
						});
						const data = await resp.json().catch(() => null);
						if (!resp.ok || !data || data.ok === false) {
							showActionToast({
								text: data?.error || `删除预览失败 (HTTP ${resp.status})`,
								error: true,
								canUndo: false
							});
							return;
						}
						const plan = data.plan || data;
						setDeleteConfirmState({
							sessionId: sid,
							scope,
							plan
						});
					} catch (err) {
						showActionToast({
							text: err instanceof Error ? err.message : "删除预览请求失败",
							error: true,
							canUndo: false
						});
					} finally {
						setEditBusy(false);
					}
					return;
				}
				const targetItems = Array.isArray(scope.items) && scope.items.length > 0 ? scope.items : itemsForNested;
				const pinnedCount = targetItems.filter((n) => Boolean(n.item?.pinned)).length;
				setDeleteConfirmState({
					sessionId: sid,
					scope,
					plan: {
						removablePlacementIds: targetItems.filter((n) => !n.item?.pinned).map((n) => n.id),
						skippedPinnedPlacementIds: targetItems.filter((n) => Boolean(n.item?.pinned)).map((n) => n.id),
						crossesBranchPoint: false,
						affectedExternalBranches: 0,
						nestedCount: scope.childSteps.length,
						pinnedCount
					}
				});
			}, [selectionAnalysis.editable, showActionToast]);
			const handleRequestDeleteSelected = (0, react.useCallback)(async () => {
				if (!selectionAnalysis.canDelete || !selectionAnalysis.deleteScope) return;
				await requestDeleteForScope(selectionAnalysis.sessionId, selectionAnalysis.deleteScope, selectionAnalysis.items);
			}, [selectionAnalysis, requestDeleteForScope]);
			const handleRequestDeleteSide = (0, react.useCallback)(async (side) => {
				const scope = side === "before" ? selectionAnalysis.beforeDeleteScope : selectionAnalysis.afterDeleteScope;
				if (!scope || !selectionAnalysis.sessionId) return;
				await requestDeleteForScope(selectionAnalysis.sessionId, scope, scope.items || []);
			}, [selectionAnalysis, requestDeleteForScope]);
			const handleConfirmDeleteSelected = (0, react.useCallback)(() => {
				if (!deleteConfirmState || !selectionAnalysis.editable) return;
				const { sessionId: sid, scope, plan } = deleteConfirmState;
				if (scope.kind === "top") {
					const removableCount = Array.isArray(plan?.removablePlacementIds) ? plan.removablePlacementIds.length : scope.placementIds.length;
					if (removableCount === 0) {
						setDeleteConfirmState(null);
						showActionToast({
							text: "所选项均已钉住，未删除任何内容",
							error: false,
							canUndo: false
						});
						return;
					}
					const op = {
						type: "placement.removeRange",
						placementIds: scope.placementIds,
						crossBranchStrategy: plan?.crossesBranchPoint ? "branchAndDelete" : "forceDelete"
					};
					runContextEditOp(sid, {
						op,
						...typeof plan?.baseRevision === "number" ? { expectedRevision: plan.baseRevision } : {}
					}, `已移除 ${removableCount} 项`, { clearAfter: true });
					return;
				}
				const op = scope.childSteps.length === 1 ? {
					type: "group.removeChild",
					ownerPlacementId: scope.ownerPlacementId,
					path: [...scope.containerPath, scope.childSteps[0]]
				} : {
					type: "group.removeChildren",
					ownerPlacementId: scope.ownerPlacementId,
					containerPath: scope.containerPath,
					childSteps: scope.childSteps
				};
				runContextEditOp(sid, { op }, `已移除 ${scope.childSteps.length} 个组内成员`, { clearAfter: true });
			}, [
				deleteConfirmState,
				selectionAnalysis.editable,
				runContextEditOp,
				showActionToast
			]);
			const handleJumpSelected = (0, react.useCallback)(() => {
				const target = selectionAnalysis.firstItem;
				if (!target) return;
				if (target.kind === "container-child") {
					const it = target.item || {};
					const hasKids = Boolean((target.isCompression || target.isGroup) && Array.isArray(it.children) && it.children.length > 0);
					jumpToContainerChild(target, hasKids ? { align: "start" } : {});
					return;
				}
				const p = target.placement;
				if (!p) return;
				const hasKids = Array.isArray(p.containerChildren) && p.containerChildren.length > 0;
				if (target.isOnBranchPath === false) switchBranchAndJump(target.sessionId, p, hasKids ? { align: "start" } : {});
				else jumpToChatForPlacement(p, target.sessionId, hasKids ? { align: "start" } : {});
			}, [
				selectionAnalysis.firstItem,
				jumpToContainerChild,
				switchBranchAndJump,
				jumpToChatForPlacement
			]);
			const lineageSetRef = (0, react.useRef)(null);
			const lineageSet = (0, react.useMemo)(() => {
				let next = null;
				if (hoveredId) {
					const hoveredFlat = layout.byId.get(hoveredId);
					if ((hoveredFlat?.kind === "session" ? hoveredFlat : hoveredFlat?.sessionId ? layout.byId.get(hoveredFlat.sessionId) : null)?.mountedOnParent) next = null;
					else {
						const grpGeom = layout.geometryIndex?.byGroupId?.get(hoveredId);
						if (grpGeom && Array.isArray(grpGeom.visibleAtomIds) && grpGeom.visibleAtomIds.length > 0) {
							const ids = /* @__PURE__ */ new Set([hoveredId]);
							for (const aid of grpGeom.visibleAtomIds) ids.add(aid);
							let cur = grpGeom.spine?.sessionId || grpGeom.semanticNode?.sessionId || null;
							while (cur && !ids.has(cur)) {
								ids.add(cur);
								cur = layout.parentMap.get(cur);
							}
							next = ids;
						} else next = computeLineageSet(hoveredId, layout.parentMap, layout.childrenMap);
					}
				}
				const prev = lineageSetRef.current;
				if (prev === next) return prev;
				if (prev && next && prev.size === next.size) {
					let same = true;
					for (const v of next) if (!prev.has(v)) {
						same = false;
						break;
					}
					if (same) return prev;
				}
				lineageSetRef.current = next;
				return next;
			}, [
				hoveredId,
				layout.parentMap,
				layout.childrenMap,
				layout.geometryIndex
			]);
			const selectedNode = detailOpenId ? layout.byId.get(detailOpenId) || layout.semanticById?.get(detailOpenId) || null : null;
			const activeNode = activeSid ? layout.byId.get(activeSid) || null : null;
			const hasSearch = search.trim().length > 0;
			const activeMat = activeSid ? layout.materializationsBySession[activeSid] || null : null;
			const activeTree = activeSid ? expandedTreesForLayout[activeSid] || null : null;
			const isPreviewingAltBranch = Boolean(activeSid && selectedBranchTipBySession[activeSid] && activeTree?.activeCursorPlacementId && selectedBranchTipBySession[activeSid] !== activeTree.activeCursorPlacementId);
			const renderEdgeStroke = (edge) => {
				const sem = edge.edgeSemantic;
				if (sem === "materialized-rail" || sem === "materialized-bypass") return "var(--nt-rail-solid)";
				if (sem === "provenance-bow-entry" || sem === "provenance-bow-exit" || sem === "provenance-frozen") return "var(--nt-bay-stroke)";
				if (sem === "omitted-structural") return "var(--nt-omitted-stroke)";
				if (sem === "session-lineage-fork") return "var(--nt-spine-fork)";
				if (sem === "session-lineage-spawn") return "var(--nt-spine-spawn)";
				if (sem === "workspace-spine" || sem === "window-spine") return "var(--nt-spine-ws)";
				return "var(--nt-rail-inactive)";
			};
			const buildAtomHitRect = (baseRect, isTB, gap) => {
				const flowPad = gap > 1 ? 1 : 0;
				if (isTB) return (0, react.createElement)("rect", {
					key: "hit",
					className: "nt-atom-hit",
					"data-atom-hit-base": "1",
					x: baseRect.x - 4,
					y: baseRect.y - flowPad,
					width: baseRect.width + 5,
					height: baseRect.height + flowPad * 2,
					fill: "transparent",
					stroke: "none"
				});
				return (0, react.createElement)("rect", {
					key: "hit",
					className: "nt-atom-hit",
					"data-atom-hit-base": "1",
					x: baseRect.x - flowPad,
					y: baseRect.y - 1,
					width: baseRect.width + flowPad * 2,
					height: baseRect.height + 5,
					fill: "transparent",
					stroke: "none"
				});
			};
			const buildPinnedMarkerParts = (geom, isTB) => {
				const br = geom.baseRect;
				if (isTB) {
					const mx = br.x - 2.6;
					const my = br.y + br.height / 2;
					const d = 2.3;
					return (0, react.createElement)("g", {
						key: "pin-marker",
						"data-pinned-marker": "1",
						pointerEvents: "none"
					}, (0, react.createElement)("polygon", {
						points: `${mx.toFixed(1)},${(my - d).toFixed(1)} ${(mx + d).toFixed(1)},${my.toFixed(1)} ${mx.toFixed(1)},${(my + d).toFixed(1)} ${(mx - d).toFixed(1)},${my.toFixed(1)}`,
						fill: "var(--nt-pin-color)",
						stroke: "var(--nt-bg)",
						strokeWidth: .75
					}));
				}
				const my = br.y + br.height + 2.6;
				const mx = br.x + br.width / 2;
				const d = 2.3;
				return (0, react.createElement)("g", {
					key: "pin-marker",
					"data-pinned-marker": "1",
					pointerEvents: "none"
				}, (0, react.createElement)("polygon", {
					points: `${mx.toFixed(1)},${(my - d).toFixed(1)} ${(mx + d).toFixed(1)},${my.toFixed(1)} ${mx.toFixed(1)},${(my + d).toFixed(1)} ${(mx - d).toFixed(1)},${my.toFixed(1)}`,
					fill: "var(--nt-pin-color)",
					stroke: "var(--nt-bg)",
					strokeWidth: .75
				}));
			};
			const buildViewportPointer = (left, top, w, bh, isTB, frac = .5, source = "chat", focusTargetId = null) => {
				const { clampedFrac, points } = computeViewportPointerAttrs(left, top, w, bh, isTB, frac);
				if (isTB) return (0, react.createElement)("polygon", {
					key: "vp-ptr",
					ref: source === "canvas" ? hoverPtrElRef : null,
					"data-vp-ptr": "1",
					"data-vp-ptr-dir": "right",
					"data-vp-ptr-side": "left",
					"data-vp-ptr-source": source,
					"data-vp-ptr-frac": clampedFrac.toFixed(4),
					"data-focus-target-id": focusTargetId || void 0,
					points,
					fill: "var(--nt-viewport-hi)",
					pointerEvents: "none"
				});
				return (0, react.createElement)("polygon", {
					key: "vp-ptr",
					ref: source === "canvas" ? hoverPtrElRef : null,
					"data-vp-ptr": "1",
					"data-vp-ptr-dir": "up",
					"data-vp-ptr-side": "below",
					"data-vp-ptr-source": source,
					"data-vp-ptr-frac": clampedFrac.toFixed(4),
					"data-focus-target-id": focusTargetId || void 0,
					points,
					fill: "var(--nt-viewport-hi)",
					pointerEvents: "none"
				});
			};
			const resolveFocusBoxForId = (targetId) => {
				if (!targetId) return null;
				const node = layout.byId.get(targetId);
				if (node && isTickLikeNode(node)) return {
					kind: "atom",
					id: node.id,
					left: node.x - node.w / 2,
					top: node.y - node.h / 2,
					w: node.w,
					h: node.h
				};
				const spine = (layout.groupSpines || []).find((s) => s && s.nodeId === targetId);
				if (spine) {
					const isTB = spine.direction === "tb";
					const xMin = Math.min(spine.x1, spine.x2);
					const xMax = Math.max(spine.x1, spine.x2);
					const yMin = Math.min(spine.y1, spine.y2);
					const yMax = Math.max(spine.y1, spine.y2);
					let left = xMin;
					let right = xMax;
					let top = isTB ? yMin : spine.y1;
					let bottom = isTB ? yMax : spine.y1 + UNIFORM_BAR_HEIGHT;
					if (isTB) {
						left = spine.x1 - UNIFORM_BAR_HEIGHT;
						right = spine.x1;
					}
					for (const n of layout.nodes) {
						if (!isTickLikeNode(n) || n.sessionId !== spine.sessionId) continue;
						const nl = n.x - n.w / 2;
						const nr = n.x + n.w / 2;
						const nt = n.y - n.h / 2;
						const nb = n.y + n.h / 2;
						if (isTB) {
							if (nb < yMin - 1 || nt > yMax + 1) continue;
							if (Math.abs((n.railX ?? nr) - spine.x1) > 12) continue;
							left = Math.min(left, nl);
							right = Math.max(right, nr);
						} else {
							if (nr < xMin - 1 || nl > xMax + 1) continue;
							if (Math.abs((n.railY ?? nt) - spine.y1) > 12) continue;
							top = Math.min(top, nt);
							bottom = Math.max(bottom, nb);
						}
					}
					return {
						kind: "spine",
						id: spine.nodeId,
						left,
						top,
						w: Math.max(2, right - left),
						h: Math.max(2, bottom - top)
					};
				}
				return null;
			};
			const computeDualRectGeometry = (left, top, w, bh, isTB, baseSpan, valSpan) => {
				const crossTotal = isTB ? w : bh;
				const rawVal = valSpan != null ? Math.max(0, Math.min(crossTotal, Number(valSpan) || 0)) : 0;
				const rawBase = baseSpan != null ? Math.max(0, Math.min(crossTotal - rawVal, Number(baseSpan) || 0)) : Math.max(0, crossTotal - rawVal);
				if (isTB) {
					const railX = left + rawBase;
					return {
						railX,
						railY: top + bh / 2,
						baseSpan: rawBase,
						valSpan: rawVal,
						baseRect: {
							x: left,
							y: top,
							width: rawBase,
							height: bh
						},
						valRect: rawVal > 0 ? {
							x: railX,
							y: top,
							width: rawVal,
							height: bh
						} : null
					};
				}
				const railY = top + rawVal;
				return {
					railX: left + w / 2,
					railY,
					baseSpan: rawBase,
					valSpan: rawVal,
					baseRect: {
						x: left,
						y: railY,
						width: w,
						height: rawBase
					},
					valRect: rawVal > 0 ? {
						x: left,
						y: top,
						width: w,
						height: rawVal
					} : null
				};
			};
			const renderLeafAtomParts = ({ left, top, w, h: bh, baseSpan, valSpan, fill, lightFill, isTool, omitted, frozen, pinned, isCursor, isViewportMatch, isForkPoint, isSelected, isMatch, isHovered, gap = itemGap, includeValBar = true }) => {
				const isTB = layoutDir === "tb";
				const cx = left + w / 2;
				const cy = top + bh / 2;
				const isZeroGap = gap === 0;
				const isHi = isHovered || isSelected || isMatch || isViewportMatch;
				const geom = computeDualRectGeometry(left, top, w, bh, isTB, baseSpan, valSpan);
				const barColor = isMatch ? "var(--nt-match-ring)" : omitted ? "var(--nt-omitted-stroke)" : fill;
				const valColor = isMatch ? "var(--nt-match-ring-light)" : lightFill || fill;
				const parts = [buildAtomHitRect(omitted ? {
					x: left,
					y: top,
					width: w,
					height: bh
				} : geom.baseRect, isTB, gap)];
				const crispAttr = isZeroGap ? { shapeRendering: "crispEdges" } : {};
				if (isMatch) parts.push((0, react.createElement)("rect", {
					key: "match-halo",
					className: "nt-match-pulse",
					x: left - 1,
					y: top - 1,
					width: w + 2,
					height: bh + 2,
					rx: 2,
					fill: "none",
					stroke: "var(--nt-match-ring)",
					strokeWidth: 1.3,
					pointerEvents: "none"
				}));
				if (omitted) {
					const sw = 1;
					parts.push((0, react.createElement)("rect", {
						key: "omit-box",
						"data-atom-rect": "1",
						"data-atom-part": "base",
						...crispAttr,
						x: left + sw / 2,
						y: top + sw / 2,
						width: Math.max(1, w - sw),
						height: Math.max(1, bh - sw),
						rx: 0,
						fill: isHi ? "var(--nt-card-bg)" : "none",
						stroke: barColor,
						strokeWidth: sw,
						strokeDasharray: "2 1.4",
						opacity: isHi ? .95 : .76,
						pointerEvents: "none"
					}));
				} else {
					const barOpacity = frozen ? isHi ? .98 : .82 : isZeroGap || isHi ? 1 : isTool ? .9 : 1;
					parts.push((0, react.createElement)("rect", {
						key: "tick-base",
						"data-atom-rect": "1",
						"data-atom-part": "base",
						...crispAttr,
						x: geom.baseRect.x,
						y: geom.baseRect.y,
						width: geom.baseRect.width,
						height: geom.baseRect.height,
						rx: 0,
						fill: barColor,
						stroke: "none",
						opacity: barOpacity,
						pointerEvents: "none"
					}));
					if (includeValBar && geom.valRect) parts.push((0, react.createElement)("rect", {
						key: "tick-val",
						"data-atom-value-rect": "1",
						"data-atom-height-bar": "1",
						"data-atom-part": "value",
						...crispAttr,
						x: geom.valRect.x,
						y: geom.valRect.y,
						width: geom.valRect.width,
						height: geom.valRect.height,
						rx: 0,
						fill: valColor,
						stroke: "none",
						opacity: barOpacity,
						pointerEvents: "none"
					}));
				}
				if (pinned) parts.push(buildPinnedMarkerParts(geom, isTB));
				if (isCursor) parts.push((0, react.createElement)("circle", {
					key: "tail-dot",
					cx: isTB ? geom.railX : left + w + 4.5,
					cy: isTB ? top + bh + 4.5 : geom.railY,
					r: 2.6,
					fill: "var(--nt-rail-accent)",
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1,
					pointerEvents: "none"
				}));
				if (isForkPoint) {
					const fx = isTB ? left - 2.5 : cx;
					const fy = isTB ? cy : top + bh + 2.5;
					const fr = 1.9;
					parts.push((0, react.createElement)("polygon", {
						key: "fork",
						points: `${fx.toFixed(1)},${(fy - fr).toFixed(1)} ${(fx + fr).toFixed(1)},${fy.toFixed(1)} ${fx.toFixed(1)},${(fy + fr).toFixed(1)} ${(fx - fr).toFixed(1)},${fy.toFixed(1)}`,
						fill: "var(--nt-fork-color)",
						pointerEvents: "none"
					}));
				}
				return parts;
			};
			const renderFoldGroupAtomParts = ({ left, top, w, h: bh, baseSpan, valSpan, isAuto, pinned, isViewportMatch, isCursor, isSelected, isMatch, isHovered, gap = itemGap, includeValBar = true }) => {
				const isTB = layoutDir === "tb";
				const isZeroGap = gap === 0;
				const geom = computeDualRectGeometry(left, top, w, bh, isTB, baseSpan, valSpan);
				const crispAttr = isZeroGap ? { shapeRendering: "crispEdges" } : {};
				const fillVar = isMatch ? "var(--nt-match-ring)" : isAuto ? "var(--nt-gold-auto-bg)" : "var(--nt-gold-block-bg)";
				const valFillVar = isMatch ? "var(--nt-match-ring-light)" : isAuto ? "var(--nt-gold-auto-light)" : "var(--nt-gold-block-light)";
				const parts = [buildAtomHitRect(geom.baseRect, isTB, gap)];
				parts.push((0, react.createElement)("rect", {
					key: "gold-block-base",
					"data-atom-rect": "1",
					"data-atom-part": "base",
					...crispAttr,
					x: geom.baseRect.x,
					y: geom.baseRect.y,
					width: geom.baseRect.width,
					height: geom.baseRect.height,
					rx: 0,
					fill: fillVar,
					stroke: "none",
					pointerEvents: "none"
				}));
				if (includeValBar && geom.valRect) parts.push((0, react.createElement)("rect", {
					key: "gold-block-val",
					"data-atom-value-rect": "1",
					"data-atom-height-bar": "1",
					"data-atom-part": "value",
					...crispAttr,
					x: geom.valRect.x,
					y: geom.valRect.y,
					width: geom.valRect.width,
					height: geom.valRect.height,
					rx: 0,
					fill: valFillVar,
					stroke: "none",
					pointerEvents: "none"
				}));
				if (pinned) parts.push(buildPinnedMarkerParts(geom, isTB));
				if (isCursor) parts.push((0, react.createElement)("circle", {
					key: "tail-dot",
					cx: isTB ? geom.railX : left + w + 4.5,
					cy: isTB ? top + bh + 4.5 : geom.railY,
					r: 2.6,
					fill: "var(--nt-rail-accent)",
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1,
					pointerEvents: "none"
				}));
				return parts;
			};
			const renderCompressionAtomParts = ({ left, top, w, h: bh, baseSpan, valSpan, isExpanded, frozenCount, frozen, pinned, isViewportMatch, isCursor, isSelected, isMatch, isHovered, gap = itemGap, includeValBar = true }) => {
				const isTB = layoutDir === "tb";
				const isZeroGap = gap === 0;
				const geom = computeDualRectGeometry(left, top, w, bh, isTB, baseSpan, valSpan);
				const crispAttr = isZeroGap ? { shapeRendering: "crispEdges" } : {};
				const flowDim = isTB ? bh : w;
				const cx = left + w / 2;
				const cy = top + bh / 2;
				const bcx = geom.baseRect.x + geom.baseRect.width / 2;
				const bcy = geom.baseRect.y + geom.baseRect.height / 2;
				const baseMinDim = Math.min(geom.baseRect.width, geom.baseRect.height);
				const fillVar = isMatch ? "var(--nt-match-ring)" : "var(--nt-comp-bg)";
				const valFillVar = isMatch ? "var(--nt-match-ring-light)" : "var(--nt-comp-light)";
				const parts = [buildAtomHitRect(geom.baseRect, isTB, gap)];
				const compOpacity = frozen ? isHovered || isSelected ? .98 : .84 : 1;
				parts.push((0, react.createElement)("rect", {
					key: "sigma-box-base",
					"data-atom-rect": "1",
					"data-atom-part": "base",
					...crispAttr,
					x: geom.baseRect.x,
					y: geom.baseRect.y,
					width: geom.baseRect.width,
					height: geom.baseRect.height,
					rx: 0,
					fill: fillVar,
					stroke: "none",
					opacity: compOpacity,
					pointerEvents: "none"
				}));
				if (includeValBar && geom.valRect) parts.push((0, react.createElement)("rect", {
					key: "sigma-box-val",
					"data-atom-value-rect": "1",
					"data-atom-height-bar": "1",
					"data-atom-part": "value",
					...crispAttr,
					x: geom.valRect.x,
					y: geom.valRect.y,
					width: geom.valRect.width,
					height: geom.valRect.height,
					rx: 0,
					fill: valFillVar,
					stroke: "none",
					opacity: compOpacity,
					pointerEvents: "none"
				}));
				if (flowDim >= 10 && baseMinDim >= 10) parts.push((0, react.createElement)("text", {
					key: "sigma-glyph",
					x: bcx,
					y: bcy + 3.2,
					textAnchor: "middle",
					fill: "var(--nt-comp-mark)",
					fontSize: 9,
					fontWeight: 600,
					fontFamily: "Georgia, \"Times New Roman\", serif",
					pointerEvents: "none"
				}, "Σ"));
				else if (baseMinDim >= 4) {
					if (isTB) parts.push((0, react.createElement)("line", {
						key: "sigma-bar-1",
						x1: bcx - 1.5,
						y1: geom.baseRect.y + .6,
						x2: bcx - 1.5,
						y2: geom.baseRect.y + geom.baseRect.height - .6,
						stroke: "var(--nt-comp-mark)",
						strokeWidth: .85,
						pointerEvents: "none"
					}), (0, react.createElement)("line", {
						key: "sigma-bar-2",
						x1: bcx + 1.5,
						y1: geom.baseRect.y + .6,
						x2: bcx + 1.5,
						y2: geom.baseRect.y + geom.baseRect.height - .6,
						stroke: "var(--nt-comp-mark)",
						strokeWidth: .85,
						pointerEvents: "none"
					}));
					else parts.push((0, react.createElement)("line", {
						key: "sigma-bar-1",
						x1: geom.baseRect.x + .6,
						y1: bcy - 1.5,
						x2: geom.baseRect.x + geom.baseRect.width - .6,
						y2: bcy - 1.5,
						stroke: "var(--nt-comp-mark)",
						strokeWidth: .85,
						pointerEvents: "none"
					}), (0, react.createElement)("line", {
						key: "sigma-bar-2",
						x1: geom.baseRect.x + .6,
						y1: bcy + 1.5,
						x2: geom.baseRect.x + geom.baseRect.width - .6,
						y2: bcy + 1.5,
						stroke: "var(--nt-comp-mark)",
						strokeWidth: .85,
						pointerEvents: "none"
					}));
				}
				if (!isExpanded && frozenCount > 0) {
					if (isTB) {
						const ax = left + w + .5;
						parts.push((0, react.createElement)("path", {
							key: "mini-arch",
							d: `M ${ax.toFixed(1)} ${top.toFixed(1)} Q ${(ax + 5).toFixed(1)} ${cy.toFixed(1)} ${ax.toFixed(1)} ${(top + bh).toFixed(1)}`,
							fill: "none",
							stroke: "var(--nt-bay-stroke)",
							strokeWidth: .9,
							strokeDasharray: "1.8 1.2",
							pointerEvents: "none"
						}));
					} else {
						const ay = top + bh + .5;
						parts.push((0, react.createElement)("path", {
							key: "mini-arch",
							d: `M ${left.toFixed(1)} ${ay.toFixed(1)} Q ${cx.toFixed(1)} ${(ay + 5).toFixed(1)} ${(left + w).toFixed(1)} ${ay.toFixed(1)}`,
							fill: "none",
							stroke: "var(--nt-bay-stroke)",
							strokeWidth: .9,
							strokeDasharray: "1.8 1.2",
							pointerEvents: "none"
						}));
					}
				}
				if (pinned) parts.push(buildPinnedMarkerParts(geom, isTB));
				if (isCursor) parts.push((0, react.createElement)("circle", {
					key: "tail-dot",
					cx: isTB ? geom.railX : left + w + 4.5,
					cy: isTB ? top + bh + 4.5 : geom.railY,
					r: 2.6,
					fill: "var(--nt-rail-accent)",
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1,
					pointerEvents: "none"
				}));
				return parts;
			};
			const atomHoverOverrideId = (0, react.useMemo)(() => {
				if (!hoveredId) return null;
				if (hasSearch) return hoveredId;
				const hn = layout.byId.get(hoveredId);
				if (hn && (hn.isFrozen || hn.isOmitted)) return hoveredId;
				return null;
			}, [
				hoveredId,
				hasSearch,
				layout
			]);
			const renderAtomValBar = (n) => {
				if (!n || n.isOmitted || !(n.valSpan > 0)) return null;
				const isTB = layoutDir === "tb";
				const left = n.x - n.w / 2;
				const top = n.y - n.h / 2;
				const geom = computeDualRectGeometry(left, top, n.w, n.h, isTB, n.baseSpan, n.valSpan);
				if (!geom.valRect) return null;
				const isMatch = hasSearch && matchIdSet.has(n.id);
				const isZeroGap = (n.itemGap ?? itemGap) === 0;
				const crispAttr = isZeroGap ? { shapeRendering: "crispEdges" } : {};
				let valFill = "var(--nt-match-ring-light)";
				let opacity = 1;
				if (!isMatch) {
					if (n.isCompression) {
						valFill = "var(--nt-comp-light)";
						opacity = n.isFrozen ? .82 : 1;
					} else if (n.isGroup) {
						valFill = (n.kind === "container-child" ? n.item?.containerKind === "auto-group" : Boolean(n.placement?.isAutoGroup || n.placement?.containerKind === "auto-group")) ? "var(--nt-gold-auto-light)" : "var(--nt-gold-block-light)";
						opacity = n.isFrozen ? .82 : 1;
					} else {
						const src = n.kind === "container-child" ? n.item || {} : n.placement || {};
						const meta = contextKindMeta(src.kind, src.containerKind, n.kind === "container-child" ? src.slotRole : null, Boolean(n.isFrozen));
						valFill = dark ? meta.darkLightAccent || meta.darkAccent : meta.lightAccent || meta.accent;
						opacity = n.isFrozen ? .8 : meta.isTool && !isZeroGap ? .9 : 1;
					}
				}
				return (0, react.createElement)("rect", {
					key: `val::${n.id}`,
					"data-atom-value-rect": "1",
					"data-atom-height-bar": "1",
					"data-atom-part": "value",
					"data-atom-session-id": n.sessionId || void 0,
					...crispAttr,
					x: geom.valRect.x,
					y: geom.valRect.y,
					width: geom.valRect.width,
					height: geom.valRect.height,
					rx: 0,
					fill: valFill,
					stroke: "none",
					opacity,
					pointerEvents: "none"
				});
			};
			const renderContextAtom = (n) => {
				const isSelected = false;
				const isHovered = atomHoverOverrideId === n.id;
				const isMatch = hasSearch && matchIdSet.has(n.id);
				const isViewportMatch = chatHoveredNodeId === n.id;
				const isLineageHi = lineageSet ? lineageSet.has(n.id) : true;
				const isDim = Boolean(lineageSet && !isLineageHi || hasSearch && !isMatch && !isHovered);
				let atomCls = "nt-atom";
				if (isDim) atomCls += " dim";
				if (n.edgeFade) atomCls += " edge-fade";
				if (n.railFadeLevel === 1) atomCls += " rail-fade-1";
				else if (n.railFadeLevel === 2) atomCls += " rail-fade-2";
				else if (n.railFadeLevel >= 3) atomCls += " rail-fade-3";
				if (n.isInherited || n.placement?.inherited || n.item?.inherited) atomCls += " nt-atom-inherited";
				if (pulsingNodeId === n.id) atomCls += " nt-atom-pulse";
				if (isMatch || isHovered || isViewportMatch) atomCls += " hi";
				const nodeGap = n.itemGap ?? itemGap;
				const left = n.x - n.w / 2;
				const top = n.y - n.h / 2;
				const handleOpenContextMenu = (e) => {
					e.preventDefault();
					e.stopPropagation();
					setDetailOpenId((cur) => cur === n.id ? null : n.id);
				};
				if (n.kind === "container-child") {
					const it = n.item || {};
					const meta = contextKindMeta(it.kind, it.containerKind, it.slotRole, n.isFrozen);
					const hasKids = Boolean((n.isCompression || n.isGroup) && Array.isArray(it.children) && it.children.length > 0);
					const cls = atomCls + (!n.isMaterialized && !n.isFrozen ? " inactive-branch" : "");
					const handleNestedContainerDoubleClick = (e) => {
						e.stopPropagation();
						if (!hasKids) {
							jumpToContainerChild(n, { align: "start" });
							return;
						}
						if (!isNodeInChatViewport(n, {
							activeSid,
							viewportVisibleNodeIds,
							layout
						})) {
							jumpToContainerChild(n, { align: "start" });
							return;
						}
						toggleContainerExpand(n.id, n);
					};
					const isItemPinned = Boolean(it.pinned ?? it.node?.pinned);
					const parts = n.isCompression ? renderCompressionAtomParts({
						left,
						top,
						w: n.w,
						h: n.h,
						baseSpan: n.baseSpan,
						valSpan: n.valSpan,
						isExpanded: n.isExpanded,
						frozenCount: it.frozenCount || 0,
						frozen: n.isFrozen,
						pinned: isItemPinned,
						isViewportMatch,
						isCursor: false,
						isSelected,
						isMatch,
						isHovered,
						gap: nodeGap,
						includeValBar: false
					}) : n.isGroup ? renderFoldGroupAtomParts({
						left,
						top,
						w: n.w,
						h: n.h,
						baseSpan: n.baseSpan,
						valSpan: n.valSpan,
						isAuto: it.containerKind === "auto-group",
						pinned: isItemPinned,
						isViewportMatch,
						isCursor: false,
						isSelected,
						isMatch,
						isHovered,
						gap: nodeGap,
						includeValBar: false
					}) : renderLeafAtomParts({
						left,
						top,
						w: n.w,
						h: n.h,
						baseSpan: n.baseSpan,
						valSpan: n.valSpan,
						fill: n.isCommSplitAtom || it.isCommSplitAtom ? dark ? "#c084fc" : "#9333ea" : dark ? meta.darkAccent : meta.accent,
						lightFill: n.isCommSplitAtom || it.isCommSplitAtom ? dark ? "#7e22ce" : "#d8b4fe" : dark ? meta.darkLightAccent : meta.lightAccent,
						isTool: Boolean(meta.isTool),
						omitted: false,
						frozen: n.isFrozen,
						pinned: isItemPinned,
						isCursor: false,
						isViewportMatch,
						isForkPoint: false,
						isSelected,
						isMatch,
						isHovered,
						gap: nodeGap,
						includeValBar: false
					});
					return (0, react.createElement)("g", {
						key: n.id,
						className: cls,
						"data-node-id": n.id,
						"data-node-kind": n.kind,
						"data-group-block": n.isGroup ? "1" : void 0,
						"data-compression-block": n.isCompression ? "1" : void 0,
						"data-rail-window-key": n.railWindowGroupKey || void 0,
						onMouseEnter: () => setHoveredId(n.id),
						onMouseLeave: () => setHoveredId((cur) => cur === n.id ? null : cur),
						onClick: (e) => {
							e.stopPropagation();
							selectContextNodeWithModifiers(n.id, e);
						},
						onDoubleClick: hasKids ? handleNestedContainerDoubleClick : (e) => {
							e.stopPropagation();
							jumpToContainerChild(n);
						},
						onContextMenu: handleOpenContextMenu
					}, parts);
				}
				const p = n.placement || {};
				const meta = contextKindMeta(p.kind, p.containerKind, null, false);
				const hasContainerKids = Array.isArray(p.containerChildren) && p.containerChildren.length > 0;
				const cls = atomCls + (!n.isMaterialized && !n.isOmitted ? " inactive-branch" : "");
				const handleContextDoubleClick = (e) => {
					e.stopPropagation();
					const isContainer = (n.isCompression || n.isGroup) && hasContainerKids;
					if (!n.isOnBranchPath) {
						switchBranchAndJump(n.sessionId, p, isContainer ? { align: "start" } : {});
						return;
					}
					if (isContainer) {
						if (!isNodeInChatViewport(n, {
							activeSid,
							viewportVisibleNodeIds,
							layout
						})) {
							jumpToChatForPlacement(p, n.sessionId, { align: "start" });
							return;
						}
						toggleContainerExpand(n.id, n);
						return;
					}
					jumpToChatForPlacement(p, n.sessionId);
				};
				const isPlacementPinned = Boolean(p.pinned ?? p.node?.pinned);
				const showCursorDot = Boolean(p.isCursor) && !Boolean(layout.byId.get(n.sessionId)?.mountedOnParent);
				const parts = n.isCompression ? renderCompressionAtomParts({
					left,
					top,
					w: n.w,
					h: n.h,
					baseSpan: n.baseSpan,
					valSpan: n.valSpan,
					isExpanded: n.isExpanded,
					frozenCount: p.frozenCount || 0,
					frozen: false,
					pinned: isPlacementPinned,
					isViewportMatch,
					isCursor: showCursorDot,
					isSelected,
					isMatch,
					isHovered,
					gap: nodeGap,
					includeValBar: false
				}) : n.isGroup ? renderFoldGroupAtomParts({
					left,
					top,
					w: n.w,
					h: n.h,
					baseSpan: n.baseSpan,
					valSpan: n.valSpan,
					isAuto: Boolean(p.isAutoGroup || p.containerKind === "auto-group"),
					pinned: isPlacementPinned,
					isViewportMatch,
					isCursor: showCursorDot,
					isSelected,
					isMatch,
					isHovered,
					gap: nodeGap,
					includeValBar: false
				}) : renderLeafAtomParts({
					left,
					top,
					w: n.w,
					h: n.h,
					baseSpan: n.baseSpan,
					valSpan: n.valSpan,
					fill: dark ? meta.darkAccent : meta.accent,
					lightFill: dark ? meta.darkLightAccent : meta.lightAccent,
					isTool: Boolean(meta.isTool),
					omitted: n.isOmitted,
					frozen: false,
					pinned: isPlacementPinned,
					isCursor: showCursorDot,
					isViewportMatch,
					isForkPoint: Boolean(p.isForkPoint),
					isSelected,
					isMatch,
					isHovered,
					gap: nodeGap,
					includeValBar: false
				});
				const isInheritedAtom = Boolean(n.isInherited || p.inherited);
				if (Boolean(n.isForkBoundary)) {
					const isTB = layoutDir === "tb";
					const notchX = isTB ? n.railX ?? n.x : left - .5;
					const notchY = isTB ? top - .5 : n.railY ?? n.y;
					parts.push((0, react.createElement)("g", {
						key: "fork-divider",
						"data-fork-divider": "1",
						pointerEvents: "none"
					}, isTB ? (0, react.createElement)("line", {
						x1: left - 3,
						y1: notchY,
						x2: left + n.w + 3,
						y2: notchY,
						stroke: "var(--nt-spine-fork)",
						strokeWidth: 1.5,
						strokeDasharray: "2 1.5"
					}) : (0, react.createElement)("line", {
						x1: notchX,
						y1: top - 3,
						x2: notchX,
						y2: top + n.h + 3,
						stroke: "var(--nt-spine-fork)",
						strokeWidth: 1.5,
						strokeDasharray: "2 1.5"
					}), (0, react.createElement)("polygon", {
						points: `${notchX.toFixed(1)},${(notchY - 3).toFixed(1)} ${(notchX + 3).toFixed(1)},${notchY.toFixed(1)} ${notchX.toFixed(1)},${(notchY + 3).toFixed(1)} ${(notchX - 3).toFixed(1)},${notchY.toFixed(1)}`,
						fill: "var(--nt-active-ring)"
					})));
				}
				return (0, react.createElement)("g", {
					key: n.id,
					className: cls,
					"data-node-id": n.id,
					"data-node-kind": n.kind,
					"data-inherited": isInheritedAtom ? "1" : void 0,
					"data-group-block": n.isGroup ? "1" : void 0,
					"data-compression-block": n.isCompression ? "1" : void 0,
					"data-rail-window-key": n.railWindowGroupKey || void 0,
					onMouseEnter: () => setHoveredId(n.id),
					onMouseLeave: () => setHoveredId((cur) => cur === n.id ? null : cur),
					onClick: (e) => {
						e.stopPropagation();
						selectContextNodeWithModifiers(n.id, e);
					},
					onDoubleClick: handleContextDoubleClick,
					onContextMenu: handleOpenContextMenu
				}, parts);
			};
			const renderHtmlNodeCard = (n) => {
				const isSelected = selectedId === n.id;
				const isHovered = hoveredId === n.id;
				const isMatch = hasSearch && matchIdSet.has(n.id);
				const isLineageHi = lineageSet ? lineageSet.has(n.id) : true;
				const isDim = Boolean(n.kind !== "window-anchor" && n.kind !== "rail-anchor" && (lineageSet && !isLineageHi || hasSearch && !isMatch && !isHovered && !isSelected));
				let wrapBaseCls = "nt-node-wrap";
				if (isDim) wrapBaseCls += " dim";
				if (n.edgeFade) wrapBaseCls += " edge-fade";
				if (isSelected || isMatch || isHovered) wrapBaseCls += " hi";
				const boxStyle = {
					left: n.x - n.w / 2,
					top: n.y - n.h / 2,
					width: n.w,
					height: n.h
				};
				if (n.kind === "rail-anchor") {
					const isBefore = n.anchorPosition === "before";
					const arrow = layoutDir === "tb" ? isBefore ? "↑" : "↓" : isBefore ? "«" : "»";
					const anchorStep = Math.max(6, Math.round((n.windowSize || 20) * .45));
					return (0, react.createElement)("div", {
						key: n.id,
						className: "nt-node-wrap",
						style: boxStyle,
						onMouseDown: (e) => e.stopPropagation()
					}, (0, react.createElement)("div", { className: "nt-rail-anchor" }, (0, react.createElement)("div", { className: "nt-rail-chip" }, isBefore ? [
						(0, react.createElement)("button", {
							key: "step",
							type: "button",
							className: "nt-win-btn",
							title: `往前滚动查看更早的 ${n.hiddenCount} 步${n.hiddenSubCount > 0 ? `（含 ${n.hiddenSubCount} 个历史子代理）` : ""}（悬停轨上直接滚轮也可滑动）`,
							onClick: (e) => {
								e.stopPropagation();
								stepVirtualWindow(n.groupKey, -anchorStep, n.totalCount, n.windowSize, n.maxOffset);
							}
						}, `${arrow}${n.hiddenCount}`),
						n.hiddenSubCount > 0 && (0, react.createElement)("span", {
							key: "subcnt",
							className: "nt-rail-sub-badge",
							"data-nt-folded-subs": String(n.hiddenSubCount),
							title: `当前视窗之前已折叠 ${n.hiddenSubCount} 个历史子代理`
						}, `·${n.hiddenSubCount}子`),
						(0, react.createElement)("button", {
							key: "all",
							type: "button",
							className: "nt-win-all",
							title: `展开该段全部 ${n.totalCount} 步`,
							onClick: (e) => {
								e.stopPropagation();
								toggleVirtualWindowExpandAll(n.groupKey);
							}
						}, "展开")
					] : [(0, react.createElement)("button", {
						key: "step-fwd",
						type: "button",
						className: "nt-win-btn",
						title: `往后滚动查看更新的 ${n.hiddenCount} 步${n.hiddenSubCount > 0 ? `（含 ${n.hiddenSubCount} 个子代理）` : ""}`,
						onClick: (e) => {
							e.stopPropagation();
							stepVirtualWindow(n.groupKey, anchorStep, n.totalCount, n.windowSize, n.maxOffset);
						}
					}, `${n.hiddenCount}${arrow}`), n.hiddenSubCount > 0 && (0, react.createElement)("span", {
						key: "subcnt-fwd",
						className: "nt-rail-sub-badge",
						"data-nt-folded-subs": String(n.hiddenSubCount)
					}, `·${n.hiddenSubCount}子`)])));
				}
				if (n.kind === "window-anchor") {
					const isBefore = n.anchorPosition === "before";
					const arrow = layoutDir === "tb" ? isBefore ? "←" : "→" : isBefore ? "↑" : "↓";
					return (0, react.createElement)("div", {
						key: n.id,
						className: "nt-node-wrap",
						style: boxStyle,
						onMouseDown: (e) => e.stopPropagation()
					}, (0, react.createElement)("div", { className: "nt-win-anchor" }, n.isExpandedAll ? (0, react.createElement)("button", {
						type: "button",
						className: "nt-win-btn",
						title: `恢复 ${n.windowSize} 项滚轮窗口`,
						onClick: (e) => {
							e.stopPropagation();
							toggleVirtualWindowExpandAll(n.groupKey);
						}
					}, `收起 (${n.totalCount})`) : [(0, react.createElement)("button", {
						key: "step",
						type: "button",
						className: "nt-win-btn",
						title: isBefore ? `查看更新的 ${n.hiddenCount} 项` : `查看更早的 ${n.hiddenCount} 项`,
						onClick: (e) => {
							e.stopPropagation();
							stepVirtualWindow(n.groupKey, isBefore ? -3 : 3, n.totalCount, n.windowSize);
						}
					}, `${arrow} ${n.hiddenCount}`), (0, react.createElement)("button", {
						key: "all",
						type: "button",
						className: "nt-win-all",
						title: `展开本组全部 ${n.totalCount} 项`,
						onClick: (e) => {
							e.stopPropagation();
							toggleVirtualWindowExpandAll(n.groupKey);
						}
					}, "· 全部")]));
				}
				const handleOpenContextMenu = (e) => {
					e.preventDefault();
					e.stopPropagation();
					setSelectedId(n.id);
					setDetailOpenId((cur) => cur === n.id ? null : n.id);
				};
				if (n.kind === "workspace") {
					const st = graph?.stats || {};
					let pillCls = "nt-sess-pill ws";
					if (isSelected) pillCls += " selected";
					if (isMatch) pillCls += " matched";
					return (0, react.createElement)("div", {
						key: n.id,
						className: wrapBaseCls,
						style: boxStyle,
						onMouseEnter: () => setHoveredId(n.id),
						onMouseLeave: () => setHoveredId((cur) => cur === n.id ? null : cur),
						onClick: (e) => {
							e.stopPropagation();
							setSelectedId(n.id);
						},
						onContextMenu: handleOpenContextMenu
					}, (0, react.createElement)("div", { className: pillCls }, (0, react.createElement)("span", {
						className: "nt-sess-dot",
						style: { background: "#b47b2b" }
					}), (0, react.createElement)("span", { className: "nt-sess-title" }, n.title), (0, react.createElement)("span", {
						className: "nt-sess-mini-btn",
						style: { pointerEvents: "none" }
					}, String(st.total || 0))));
				}
				if (n.kind === "intent-group") {
					const isVertical = layoutDir === "tb";
					const grpCls = "nt-intent-group-pill" + (n.isUnlinked ? " unlinked" : "") + (isVertical ? " vertical" : "");
					const countTxt = n.runningCount > 0 ? `${n.sessionCount} 会话 · ${n.runningCount} 运行` : `${n.sessionCount} 会话`;
					return (0, react.createElement)("div", {
						key: n.id,
						className: "nt-node-wrap",
						style: boxStyle,
						"data-intent-group-id": n.rootIntentId || "__unlinked__",
						onMouseDown: (e) => e.stopPropagation()
					}, (0, react.createElement)("div", {
						className: grpCls,
						title: `${n.title}（${countTxt}）· 单击折叠/展开，双击跳至意图树`,
						onClick: (e) => {
							e.stopPropagation();
							toggleIntentGroupCollapse(n.id);
						},
						onDoubleClick: (e) => {
							e.stopPropagation();
							if (n.rootIntentId) dispatchFocusIntentNode(n.rootIntentId);
						}
					}, (0, react.createElement)("span", {
						className: "nt-intent-dot",
						style: { background: n.isUnlinked ? "var(--nt-text-sub)" : intentStatusColor(n.status, dark) }
					}), (0, react.createElement)("span", { className: "nt-intent-group-title" }, n.title), (0, react.createElement)("span", { className: "nt-intent-group-meta" }, countTxt), !n.isUnlinked && n.rootIntentId && (0, react.createElement)("button", {
						type: "button",
						className: "nt-sess-mini-btn",
						title: "仅查看该意图关联会话",
						onClick: (e) => {
							e.stopPropagation();
							setActiveIntentFilter((cur) => cur?.nodeId === n.rootIntentId ? null : {
								nodeId: n.rootIntentId,
								title: n.title
							});
						}
					}, activeIntentFilter?.nodeId === n.rootIntentId ? "×" : "筛"), (0, react.createElement)("span", { className: "nt-intent-group-meta" }, n.childrenExpanded ? "▾" : "▸")));
				}
				if (n.kind === "session") {
					const isActive = Boolean(activeSid && n.id === activeSid);
					const isRunning = isSessionRunning(n, runningSessionIdSet);
					const isCtxOpen = Boolean(expandedSessionIds[n.id]);
					const isExpanding = Boolean(expandingIds[n.id]);
					const hasSubs = (n.directChildCount || 0) > 0;
					const subsOpen = Boolean(n.childrenExpanded);
					const allIntentTags = Array.isArray(n.intentTags) ? n.intentTags : intentLinksState[n.id] || [];
					const activeSpanIdsForSession = new Set(Array.isArray(intentActivityState?.activeSpanBySession?.[n.id]?.activeNodeIds) ? intentActivityState.activeSpanBySession[n.id].activeNodeIds : []);
					const intentTags = filterActiveSessionIntents(allIntentTags).map((t) => ({
						...t,
						isActiveTurn: Boolean(t.isActiveTurn || isRunning && activeSpanIdsForSession.has(t.nodeId))
					})).sort((a, b) => a.isActiveTurn === b.isActiveTurn ? 0 : a.isActiveTurn ? -1 : 1);
					const inlineIntentTags = intentTags.slice(0, 2);
					const overflowIntentTags = intentTags.slice(2);
					const completedFallbackTag = intentTags.length === 0 && allIntentTags.length > 0 ? allIntentTags[0] : null;
					const isPopoverOpen = openIntentPopoverSid === n.id && overflowIntentTags.length > 0;
					const isIntentGlow = Boolean(hoveredIntentChapter?.nodeId && allIntentTags.some((t) => t && t.nodeId === hoveredIntentChapter.nodeId));
					const isMountedSub = Boolean(n.mountedOnParent);
					const hoveredFlatNode = hoveredId ? layout.byId.get(hoveredId) : null;
					const isHoveringOwnAtom = Boolean(hoveredFlatNode && hoveredFlatNode.sessionId === n.id);
					const isMountedFloatOpen = Boolean(isMountedSub && (isHovered || isHoveringOwnAtom || isSelected || isMatch || isIntentGlow || isPopoverOpen));
					const isVerticalPill = layoutDir === "tb";
					let pillCls = "nt-sess-pill" + (n.isMain ? "" : " sub") + (isVerticalPill ? " vertical" : "");
					if (isMountedSub) pillCls += " nt-mounted-float-pill";
					if (isSelected) pillCls += " selected";
					if (isMatch) pillCls += " matched";
					if (isActive) pillCls += " active-session";
					if (isIntentGlow) pillCls += " intent-glow";
					const dotColor = isActive ? dark ? "#34d399" : "#3d8b6e" : n.edgeType === "lineage" ? dark ? "#60a5fa" : "#3b6ea5" : n.edgeType === "spawn" ? dark ? "#fbbf24" : "#c4841c" : dark ? "#94a3b8" : "#64594a";
					const dispatchFocusIntent = (e, tag) => {
						e.stopPropagation();
						setOpenIntentPopoverSid(null);
						if (typeof window !== "undefined" && typeof CustomEvent === "function") window.dispatchEvent(new CustomEvent("dsh:intent-tree:focus-node", { detail: {
							workspace: activeWorkspacePath,
							nodeId: tag.nodeId,
							source: "node-tree"
						} }));
					};
					const pillEl = (0, react.createElement)("div", {
						className: pillCls,
						"data-pill-orientation": isVerticalPill ? "vertical" : "horizontal",
						"data-session-running": isRunning ? "1" : void 0,
						"data-mounted-float-pill": isMountedSub ? isMountedFloatOpen ? "open" : "hidden" : void 0,
						onMouseEnter: isMountedSub ? () => handleSessionMouseEnter(n.id) : void 0,
						onMouseLeave: isMountedSub ? () => handleSessionMouseLeave(n.id) : void 0
					}, (0, react.createElement)("span", {
						className: "nt-sess-dot" + (isActive ? " active" : "") + (isRunning ? " dsh-nt-lamp-running" : ""),
						"data-running-lamp": isRunning ? "1" : void 0,
						style: isRunning ? void 0 : { background: dotColor },
						title: isRunning ? "运行中" : void 0
					}), (0, react.createElement)("span", {
						className: "nt-sess-title",
						title: n.title
					}, n.title), intentTags.length > 0 && (0, react.createElement)("span", {
						className: "nt-intent-tags",
						"data-nt-intent-tags": n.id,
						onClick: (e) => e.stopPropagation(),
						onMouseDown: (e) => e.stopPropagation()
					}, inlineIntentTags.map((tag) => (0, react.createElement)("button", {
						key: tag.nodeId,
						type: "button",
						className: `nt-intent-pill${isRunning && tag.isActiveTurn ? " active-turn" : ""}`,
						"data-nt-intent-tag": tag.nodeId,
						"data-nt-active-turn": isRunning && tag.isActiveTurn ? "1" : void 0,
						title: `${tag.title} (${tag.status}${isRunning && tag.isActiveTurn ? " · 当前处理" : ""})`,
						onClick: (e) => dispatchFocusIntent(e, tag)
					}, (0, react.createElement)("span", {
						className: "nt-intent-dot",
						style: { background: intentStatusColor(tag.status, dark) }
					}), (0, react.createElement)("span", { className: "nt-intent-label" }, tag.title))), overflowIntentTags.length > 0 && (0, react.createElement)("button", {
						key: "more",
						type: "button",
						className: "nt-intent-pill nt-intent-more",
						"data-nt-intent-more": String(overflowIntentTags.length),
						title: overflowIntentTags.map((t) => t.title).join(" / "),
						onMouseEnter: () => setOpenIntentPopoverSid(n.id),
						onClick: (e) => {
							e.stopPropagation();
							setOpenIntentPopoverSid((cur) => cur === n.id ? null : n.id);
						}
					}, `+${overflowIntentTags.length}`), isPopoverOpen && (0, react.createElement)("div", {
						className: "nt-intent-popover",
						"data-nt-intent-popover": n.id,
						onMouseLeave: () => setOpenIntentPopoverSid((cur) => cur === n.id ? null : cur)
					}, overflowIntentTags.map((tag) => (0, react.createElement)("button", {
						key: tag.nodeId,
						type: "button",
						className: "nt-intent-popover-item",
						"data-nt-intent-tag": tag.nodeId,
						onClick: (e) => dispatchFocusIntent(e, tag)
					}, (0, react.createElement)("span", {
						className: "nt-intent-dot",
						style: { background: intentStatusColor(tag.status, dark) }
					}), (0, react.createElement)("span", { className: "nt-intent-label" }, tag.title))))), intentTags.length === 0 && completedFallbackTag && (0, react.createElement)("span", {
						className: "nt-intent-tags",
						"data-nt-completed-intent-badge": n.id,
						onClick: (e) => e.stopPropagation(),
						onMouseDown: (e) => e.stopPropagation()
					}, (0, react.createElement)("button", {
						type: "button",
						className: "nt-intent-pill completed",
						"data-nt-intent-tag": completedFallbackTag.nodeId,
						title: allIntentTags.map((t) => `${t.title} (${intentStatusLabel(t.status)})`).join(" / "),
						onClick: (e) => dispatchFocusIntent(e, completedFallbackTag)
					}, (0, react.createElement)("span", { className: "nt-intent-label" }, allIntentTags.length > 1 ? `✓ ${shortText(completedFallbackTag.title, 8)} +${allIntentTags.length - 1}` : `✓ ${shortText(completedFallbackTag.title, 10)}`))), hasSubs && (0, react.createElement)("button", {
						type: "button",
						className: "nt-sess-mini-btn subs",
						title: subsOpen ? `收起 ${n.directChildCount} 个子代理` : `展开 ${n.directChildCount} 个子代理`,
						onClick: (e) => {
							e.stopPropagation();
							toggleSessionChildren(n.id, subsOpen);
						}
					}, subsOpen ? `${n.directChildCount}▾` : `${n.directChildCount}▸`), !isMountedSub && (0, react.createElement)("button", {
						type: "button",
						className: "nt-sess-mini-btn" + (isCtxOpen ? " open" : ""),
						disabled: isExpanding,
						title: isCtxOpen ? "收起该会话上下文轨" : "原地展开该会话上下文轨",
						onClick: (e) => {
							e.stopPropagation();
							toggleSessionContext(n.id);
						}
					}, isExpanding ? "·" : isCtxOpen ? "−" : isVerticalPill ? "↓" : "→"));
					if (isMountedSub) {
						const mountedWrapCls = wrapBaseCls + " nt-mounted-sub-wrap" + (n.hasInlineRail ? " has-inline-rail" : "") + (isMountedFloatOpen ? " is-float-open" : "");
						return (0, react.createElement)("div", {
							key: n.id,
							className: mountedWrapCls,
							style: boxStyle,
							"data-session-id": n.id,
							"data-mounted-subagent": "1",
							"data-mounted-inline-rail": n.hasInlineRail ? "1" : "0",
							"data-session-running": isRunning ? "1" : void 0,
							onMouseEnter: () => handleSessionMouseEnter(n.id),
							onMouseLeave: () => handleSessionMouseLeave(n.id),
							onClick: (e) => {
								e.stopPropagation();
								setSelectedId(n.id);
							},
							onDoubleClick: (e) => {
								e.stopPropagation();
								setSelectedId(n.id);
								openSession(n.id);
							},
							onContextMenu: handleOpenContextMenu
						}, !n.hasInlineRail && (0, react.createElement)("div", {
							className: "nt-mounted-stub" + (n.edgeType === "lineage" ? " fork" : "") + (isRunning ? " running" : ""),
							"data-mounted-stub": n.id,
							title: n.title
						}, isRunning && (0, react.createElement)("span", {
							className: "nt-sess-dot dsh-nt-lamp-running",
							style: {
								width: 5,
								height: 5
							}
						})), pillEl);
					}
					return (0, react.createElement)("div", {
						key: n.id,
						className: wrapBaseCls,
						style: boxStyle,
						"data-session-id": n.id,
						"data-session-running": isRunning ? "1" : void 0,
						onMouseEnter: () => handleSessionMouseEnter(n.id),
						onMouseLeave: () => handleSessionMouseLeave(n.id),
						onClick: (e) => {
							e.stopPropagation();
							setSelectedId(n.id);
						},
						onDoubleClick: (e) => {
							e.stopPropagation();
							setSelectedId(n.id);
							openSession(n.id);
						},
						onContextMenu: handleOpenContextMenu
					}, pillEl);
				}
				return null;
			};
			const renderHoverTooltip = () => {
				if (!hoveredId || grabbing) return null;
				const flatNode = layout.byId.get(hoveredId);
				const spineInfo = !flatNode ? (layout.groupSpines || []).find((s) => s.nodeId === hoveredId) : null;
				const semNode = !flatNode ? layout.semanticById?.get(hoveredId) : null;
				const n = flatNode || (semNode && spineInfo ? {
					...semNode,
					x: spineInfo.midX,
					y: spineInfo.midY,
					w: spineInfo.direction === "lr" ? spineInfo.spanPx : 10,
					h: spineInfo.direction === "tb" ? spineInfo.spanPx : 10
				} : null);
				if (!n || n.kind === "window-anchor" || n.kind === "rail-anchor") return null;
				const rect = canvasRectRef.current;
				const canvasW = rect?.width || canvasSize.width || 800;
				const canvasH = rect?.height || canvasSize.height || 520;
				const tipW = 274;
				const estTipH = 128;
				const focusBox = resolveFocusBoxForId(hoveredId) || {
					left: n.x - n.w / 2,
					top: n.y - n.h / 2,
					w: n.w,
					h: n.h
				};
				const { style, placement: tipPlacement } = computeTooltipPosition({
					boxLeft: focusBox.left * cam.zoom + cam.x,
					boxRight: (focusBox.left + focusBox.w) * cam.zoom + cam.x,
					boxTop: focusBox.top * cam.zoom + cam.y,
					boxBottom: (focusBox.top + focusBox.h) * cam.zoom + cam.y,
					canvasW,
					canvasH,
					tipW,
					estTipH,
					layoutDir,
					hasDetailDrawer: Boolean(selectedNode),
					zoom: cam.zoom,
					isSession: n.kind === "session" || n.kind === "workspace"
				});
				const renderFooter = (dotColor, parts) => {
					const items = parts.filter(Boolean);
					return (0, react.createElement)("div", { className: "nt-tip-footer" }, dotColor && (0, react.createElement)("span", {
						className: "nt-tip-dot",
						style: { background: dotColor }
					}), items.map((txt, i) => [i > 0 && (0, react.createElement)("span", {
						key: `s${i}`,
						className: "nt-tip-sep"
					}, "·"), (0, react.createElement)("span", { key: `t${i}` }, txt)]));
				};
				if (n.kind === "workspace") {
					const st = graph?.stats || {};
					return (0, react.createElement)("div", {
						className: "nt-tooltip",
						"data-tooltip-placement": tipPlacement,
						style
					}, (0, react.createElement)("div", { className: "nt-tip-title" }, shortText(n.title, 48)), graph?.workspace && (0, react.createElement)("div", { className: "nt-tip-summary" }, graph.workspace), renderFooter("#b47b2b", [
						"工作区",
						`${st.mains || 0} 主会话`,
						st.children > 0 ? `${st.children} 子代理` : null
					]));
				}
				if (n.kind === "session") {
					const loadedSummary = treeCache[n.id]?.summary;
					const cs = loadedSummary || n.contextSummary || {};
					const dotColor = n.id === activeSid ? "#15803d" : n.edgeType === "lineage" ? "#2563eb" : n.edgeType === "spawn" ? "#d97706" : "#475569";
					const allSessionIntents = Array.isArray(n.intentTags) ? n.intentTags : intentLinksState[n.id] || [];
					return (0, react.createElement)("div", {
						className: "nt-tooltip",
						"data-tooltip-placement": tipPlacement,
						style
					}, (0, react.createElement)("div", { className: "nt-tip-title" }, shortText(n.title, 52)), renderFooter(dotColor, [
						edgeTypeLabel(n.edgeType),
						loadedSummary || n.hasContextTree ? `${cs.placementCount || 0} 步` : n.summaryPending ? "按需加载" : n.messageCount > 0 ? `${n.messageCount} 条` : null,
						cs.compressionGroupCount > 0 ? `${cs.compressionGroupCount} 压缩` : null,
						cs.groupCount > 0 ? `${cs.groupCount} 折叠` : null,
						cs.forkPointCount > 0 ? `${cs.forkPointCount} 分叉` : null,
						n.directChildCount > 0 ? `${n.directChildCount} 子代理` : null,
						n.model ? shortModel(n.model) : null,
						fmtTime(n.createdAt)
					]), allSessionIntents.length > 0 && (0, react.createElement)("div", {
						className: "nt-tip-intents",
						"data-nt-session-tooltip-intents": n.id
					}, allSessionIntents.slice(0, 5).map((tag) => (0, react.createElement)("div", {
						key: tag.nodeId,
						className: "nt-tip-intent-row"
					}, (0, react.createElement)("span", {
						className: "nt-tip-dot",
						style: { background: intentStatusColor(tag.status, dark) }
					}), (0, react.createElement)("span", null, `${shortText(tag.title, 30)} · ${intentStatusLabel(tag.status)}`))), allSessionIntents.length > 5 && (0, react.createElement)("div", { className: "nt-tip-intent-row" }, `… 共 ${allSessionIntents.length} 条关联意图`)));
				}
				const atomLinkedIntents = intentChapterOverlays.atomIntentsByNodeId?.get(n.id) || [];
				const atomIntentTagText = atomLinkedIntents.length > 0 ? `✦ ${shortText(atomLinkedIntents[0].title, 22)}${atomLinkedIntents.length > 1 ? ` +${atomLinkedIntents.length - 1}` : ""}` : null;
				if (n.kind === "container-child") {
					const it = n.item || {};
					const meta = contextKindMeta(it.kind, it.containerKind, it.slotRole, n.isFrozen);
					const hasKids = Boolean((n.isCompression || n.isGroup) && Array.isArray(it.children) && it.children.length > 0);
					const childTitle = shortText(it.title || n.title, 54);
					const childRawPreview = String(it.summary || "").trim();
					const childPreview = childRawPreview && childRawPreview !== String(it.title || n.title || "").trim() ? shortText(childRawPreview, 115) : "";
					const childTypeLabel = n.isCompression ? "压缩 Σ" : n.isGroup ? "折叠组" : meta.label;
					return (0, react.createElement)("div", {
						className: "nt-tooltip",
						"data-tooltip-placement": tipPlacement,
						style
					}, (0, react.createElement)("div", { className: "nt-tip-title" }, childTitle), childPreview && (0, react.createElement)("div", { className: "nt-tip-summary" }, childPreview), renderFooter(dark ? meta.darkAccent : meta.accent, [
						childTypeLabel,
						n.isCompression && it.frozenCount > 0 ? `${it.frozenCount} 冻结` : null,
						n.isGroup && hasKids ? `${it.children.length} 项` : null,
						it.totalTokens > 0 ? `~${fmtTokens(it.totalTokens)} tok` : null,
						!n._isFixedUser && n._durationMs > 0 ? formatTimingBadge(n._durationMs, n._rateTokPerSec) : null,
						fmtTimeSec(it.createdAt || n.createdAt),
						it.pinned ?? it.node?.pinned ? "📌 已钉住" : null,
						atomIntentTagText,
						n.isOnBranchPath === false ? "历史分支" : null
					]));
				}
				const p = n.placement || {};
				const meta = contextKindMeta(p.kind, p.containerKind, null, false);
				const titleStr = String(p.title || n.title || "").trim();
				const rawPreview = n.isCompression ? String(p.compression?.summaryPreview || p.compression?.summaryTitle || p.summary || "").trim() : String(p.summary || "").trim();
				const previewText = rawPreview && rawPreview !== titleStr ? shortText(rawPreview, 120) : "";
				const tokVal = n.isOmitted ? p.totalTokens : p.effectiveTokens;
				return (0, react.createElement)("div", {
					className: "nt-tooltip",
					"data-tooltip-placement": tipPlacement,
					style
				}, (0, react.createElement)("div", { className: "nt-tip-title" }, shortText(titleStr, 56)), previewText && (0, react.createElement)("div", { className: "nt-tip-summary" }, previewText), renderFooter(n.isOmitted ? "var(--nt-omitted-stroke)" : dark ? meta.darkAccent : meta.accent, [
					n.isOmitted ? "已省略" : n.isCompression ? "压缩 Σ" : n.isGroup ? "折叠组" : meta.label,
					n.isCompression && p.frozenCount > 0 ? `${p.frozenCount} 冻结` : null,
					n.isGroup ? `${p.memberCount || 0} 项` : null,
					tokVal > 0 ? `~${fmtTokens(tokVal)} tok` : null,
					!n._isFixedUser && n._durationMs > 0 ? formatTimingBadge(n._durationMs, n._rateTokPerSec) : null,
					p.turn != null ? `T${p.turn}` : null,
					fmtTimeSec(p.createdAt || n.createdAt),
					p.pinned ?? p.node?.pinned ? "📌 已钉住" : null,
					atomIntentTagText,
					n.isOnBranchPath === false ? "历史分支" : null
				]));
			};
			const renderDetailCard = () => {
				if (!selectedNode || selectedNode.kind === "window-anchor" || selectedNode.kind === "rail-anchor") return null;
				if (selectedNode.kind === "workspace") {
					const st = graph?.stats || {};
					return (0, react.createElement)("div", { className: "nt-detail" }, (0, react.createElement)("div", { className: "nt-detail-head" }, (0, react.createElement)("div", { className: "nt-detail-title" }, selectedNode.title), (0, react.createElement)("button", {
						className: "nt-close",
						onClick: () => setDetailOpenId(null),
						title: "关闭 (Esc)"
					}, "×")), (0, react.createElement)("div", { className: "nt-tags" }, (0, react.createElement)("span", { className: "nt-tag" }, "工作区"), (0, react.createElement)("span", { className: "nt-tag" }, `${st.mains || 0} 主 · ${st.children || 0} 子`)), (0, react.createElement)("div", { className: "nt-kv" }, (0, react.createElement)("span", { className: "nt-k" }, "路径"), (0, react.createElement)("span", { className: "nt-v" }, graph?.workspace || "—"), (0, react.createElement)("span", { className: "nt-k" }, "结构"), (0, react.createElement)("span", { className: "nt-v" }, `${st.pending ? `已统计 ${st.total - st.pending}/${st.total} 会话 · ` : ""}${st.trees || 0} 树 · ${st.groups || 0} 折叠 · ${st.compressionGroups || 0} 压缩 · ${st.forkPoints || 0} 分叉`)));
				}
				if (selectedNode.kind === "container-child") {
					const it = selectedNode.item || {};
					const hasKids = Boolean((selectedNode.isCompression || selectedNode.isGroup) && Array.isArray(it.children) && it.children.length > 0);
					const childTitleStr = String(it.title || selectedNode.title || "").trim();
					const childSummaryStr = String(it.summary || "").trim();
					const effTokStr = fmtTokens(it.effectiveTokens);
					const totTokStr = fmtTokens(it.totalTokens);
					return (0, react.createElement)("div", { className: "nt-detail" }, (0, react.createElement)("div", { className: "nt-detail-head" }, (0, react.createElement)("div", { className: "nt-detail-title" }, childTitleStr), (0, react.createElement)("button", {
						className: "nt-close",
						onClick: () => setDetailOpenId(null),
						title: "关闭 (Esc)"
					}, "×")), (0, react.createElement)("div", { className: "nt-tags" }, (0, react.createElement)("span", { className: "nt-tag" }, selectedNode.isFrozen ? "冻结原件" : "有效成员"), it.slotRole && (0, react.createElement)("span", { className: "nt-tag" }, it.slotRole), it.pinned && (0, react.createElement)("span", { className: "nt-tag" }, "📌 钉住")), childSummaryStr && childSummaryStr !== childTitleStr && (0, react.createElement)("div", { className: "nt-summary-box" }, childSummaryStr), (0, react.createElement)("div", { className: "nt-kv" }, (0, react.createElement)("span", { className: "nt-k" }, "Occurrence"), (0, react.createElement)("span", { className: "nt-v" }, it.key || "—"), (0, react.createElement)("span", { className: "nt-k" }, "Node / Slot"), (0, react.createElement)("span", { className: "nt-v" }, `${it.nodeId || "—"} / ${it.slotId || "—"}`), (0, react.createElement)("span", { className: "nt-k" }, "Token"), (0, react.createElement)("span", { className: "nt-v" }, effTokStr === totTokStr ? `~${effTokStr}` : `有效 ~${effTokStr} / 总 ~${totTokStr}`), !selectedNode._isFixedUser && selectedNode._durationMs > 0 && (0, react.createElement)("span", { className: "nt-k" }, selectedNode._rateTokPerSec != null ? "耗时 / 速率" : "耗时"), !selectedNode._isFixedUser && selectedNode._durationMs > 0 && (0, react.createElement)("span", { className: "nt-v" }, formatTimingBadge(selectedNode._durationMs, selectedNode._rateTokPerSec))), (0, react.createElement)("div", { className: "nt-actions" }, (0, react.createElement)("button", {
						className: "nt-btn nt-btn-primary",
						onClick: () => {
							jumpToContainerChild(selectedNode, hasKids ? { align: "start" } : {});
						}
					}, "定位到对话"), hasKids && (0, react.createElement)("button", {
						className: "nt-btn",
						onClick: () => {
							if (isNodeInChatViewport(selectedNode, {
								activeSid,
								viewportVisibleNodeIds
							})) toggleContainerExpand(selectedNode.id, selectedNode);
							else {
								const wantNext = toggleContainerExpand(selectedNode.id, selectedNode, true);
								jumpToContainerChild(selectedNode, {
									syncSelfExpanded: wantNext,
									align: "start"
								});
							}
						}
					}, selectedNode.isExpanded ? "收起内层" : `展开内层 (${it.children.length})`)));
				}
				if (selectedNode.kind === "context") {
					const p = selectedNode.placement || {};
					const hasKids = Array.isArray(p.containerChildren) && p.containerChildren.length > 0;
					const ctxTitleStr = String(p.title || selectedNode.title || "").trim();
					const ctxSummaryStr = selectedNode.isCompression ? `${p.compression?.summaryTitle && p.compression.summaryTitle !== ctxTitleStr ? `${p.compression.summaryTitle}\n` : ""}${p.compression?.summaryPreview || p.summary || ""}`.trim() : String(p.summary || "").trim();
					const effTokStr = fmtTokens(p.effectiveTokens);
					const totTokStr = fmtTokens(p.totalTokens);
					return (0, react.createElement)("div", { className: "nt-detail" }, (0, react.createElement)("div", { className: "nt-detail-head" }, (0, react.createElement)("div", { className: "nt-detail-title" }, ctxTitleStr), (0, react.createElement)("button", {
						className: "nt-close",
						onClick: () => setDetailOpenId(null),
						title: "关闭 (Esc)"
					}, "×")), (0, react.createElement)("div", { className: "nt-tags" }, (0, react.createElement)("span", { className: "nt-tag" }, selectedNode.isOmitted ? "已省略" : selectedNode.isMaterialized ? "入模" : "历史分支"), selectedNode.isCompression && (0, react.createElement)("span", { className: "nt-tag" }, `压缩 Σ · ${p.frozenCount || 0} 冻结`), selectedNode.isGroup && (0, react.createElement)("span", { className: "nt-tag" }, `折叠组 · ${p.memberCount || 0} 项`), p.isForkPoint && (0, react.createElement)("span", { className: "nt-tag" }, `分叉 (${p.childIds?.length || 2})`), p.pinned && (0, react.createElement)("span", { className: "nt-tag" }, "📌 钉住")), ctxSummaryStr && ctxSummaryStr !== ctxTitleStr && (0, react.createElement)("div", { className: "nt-summary-box" }, ctxSummaryStr), (0, react.createElement)("div", { className: "nt-kv" }, (0, react.createElement)("span", { className: "nt-k" }, "Placement"), (0, react.createElement)("span", { className: "nt-v" }, p.id || "—"), (0, react.createElement)("span", { className: "nt-k" }, "Node / Slot"), (0, react.createElement)("span", { className: "nt-v" }, `${p.nodeId || "—"}${p.slotId ? ` / ${p.slotId}` : ""}`), (0, react.createElement)("span", { className: "nt-k" }, "Token"), (0, react.createElement)("span", { className: "nt-v" }, effTokStr === totTokStr ? `~${effTokStr}` : `有效 ~${effTokStr} / 总 ~${totTokStr}`), !selectedNode._isFixedUser && selectedNode._durationMs > 0 && (0, react.createElement)("span", { className: "nt-k" }, selectedNode._rateTokPerSec != null ? "耗时 / 速率" : "耗时"), !selectedNode._isFixedUser && selectedNode._durationMs > 0 && (0, react.createElement)("span", { className: "nt-v" }, formatTimingBadge(selectedNode._durationMs, selectedNode._rateTokPerSec)), (0, react.createElement)("span", { className: "nt-k" }, "时间"), (0, react.createElement)("span", { className: "nt-v" }, fmtTime(p.createdAt))), (0, react.createElement)("div", { className: "nt-actions" }, (0, react.createElement)("button", {
						className: "nt-btn nt-btn-primary",
						onClick: () => jumpToChatForPlacement(p, selectedNode.sessionId, hasKids ? { align: "start" } : {})
					}, "定位到对话"), !selectedNode.isOnBranchPath && (0, react.createElement)("button", {
						className: "nt-btn",
						onClick: () => {
							switchBranchAndJump(selectedNode.sessionId, p, hasKids ? { align: "start" } : {});
						}
					}, "切换分支并跳转"), hasKids && (0, react.createElement)("button", {
						className: "nt-btn",
						onClick: () => toggleContainerExpand(selectedNode.id, selectedNode)
					}, selectedNode.isExpanded ? "收起" : `展开 (${selectedNode.isCompression ? p.frozenCount || p.memberCount : p.memberCount})`), selectedBranchTipBySession[selectedNode.sessionId] && (0, react.createElement)("button", {
						className: "nt-btn",
						onClick: () => resetBranchPreview(selectedNode.sessionId)
					}, "回到当前分支")));
				}
				const cs = selectedNode.contextSummary || {};
				const isCtxOpen = Boolean(expandedSessionIds[selectedNode.id]);
				const isExpanding = Boolean(expandingIds[selectedNode.id]);
				const mat = layout.materializationsBySession[selectedNode.id];
				return (0, react.createElement)("div", { className: "nt-detail" }, (0, react.createElement)("div", { className: "nt-detail-head" }, (0, react.createElement)("div", { className: "nt-detail-title" }, selectedNode.title), (0, react.createElement)("button", {
					className: "nt-close",
					onClick: () => setDetailOpenId(null),
					title: "关闭 (Esc)"
				}, "×")), (0, react.createElement)("div", { className: "nt-tags" }, (0, react.createElement)("span", { className: "nt-tag" }, edgeTypeLabel(selectedNode.edgeType)), selectedNode.model && (0, react.createElement)("span", { className: "nt-tag" }, shortModel(selectedNode.model)), selectedNode.id === activeSid && (0, react.createElement)("span", { className: "nt-tag" }, "当前会话")), (0, react.createElement)("div", { className: "nt-kv" }, (0, react.createElement)("span", { className: "nt-k" }, "会话 ID"), (0, react.createElement)("span", { className: "nt-v" }, selectedNode.id), (0, react.createElement)("span", { className: "nt-k" }, "时间"), (0, react.createElement)("span", { className: "nt-v" }, fmtTime(selectedNode.createdAt)), selectedNode.directChildCount > 0 && (0, react.createElement)("span", { className: "nt-k" }, "子代理"), selectedNode.directChildCount > 0 && (0, react.createElement)("span", { className: "nt-v" }, String(selectedNode.directChildCount)), (0, react.createElement)("span", { className: "nt-k" }, "上下文"), (0, react.createElement)("span", { className: "nt-v" }, mat ? `${mat.activePlacementIds.length} 步 · ~${fmtTokens(mat.effectiveTokens)} tok` : selectedNode.hasContextTree ? `${cs.placementCount || 0} 步 · ~${fmtTokens(cs.effectiveTokens)} tok` : "未展开")), (0, react.createElement)("div", { className: "nt-actions" }, (0, react.createElement)("button", {
					className: "nt-btn",
					disabled: isExpanding,
					onClick: () => toggleSessionContext(selectedNode.id)
				}, isExpanding ? "加载中…" : isCtxOpen ? "收起上下文" : "展开上下文"), selectedNode.directChildCount > 0 && (0, react.createElement)("button", {
					className: "nt-btn",
					onClick: () => toggleSessionChildren(selectedNode.id, Boolean(selectedNode.childrenExpanded))
				}, selectedNode.childrenExpanded ? `收起子代理 (${selectedNode.directChildCount})` : `展开子代理 (${selectedNode.directChildCount})`), (0, react.createElement)("button", {
					className: "nt-btn nt-btn-primary",
					onClick: () => openSession(selectedNode.id)
				}, "↗ 打开会话")));
			};
			const sceneView = computeSceneViewport(cam, canvasSize);
			const scene = (0, react.useMemo)(() => cullScene(layout, sceneView), [
				layout,
				sceneView?.minX,
				sceneView?.minY,
				sceneView?.maxX,
				sceneView?.maxY
			]);
			const hoverLineageOverlay = (0, react.useMemo)(() => computeHoverLineageOverlay({
				hoveredSessionId: activeHoverSessionId,
				locked: isLineageLocked,
				layout,
				graph,
				treeCache,
				sceneView,
				direction: layoutDir,
				canvasSize,
				cam
			}), [
				activeHoverSessionId,
				isLineageLocked,
				layout,
				graph,
				treeCache,
				sceneView?.minX,
				sceneView?.minY,
				sceneView?.maxX,
				sceneView?.maxY,
				layoutDir,
				canvasSize.width,
				canvasSize.height,
				cam.x,
				cam.y,
				cam.zoom
			]);
			const spotlightSessionId = (0, react.useMemo)(() => {
				const resolveSid = (id) => {
					if (!id) return null;
					const n = layout.byId.get(id);
					if (!n) return null;
					if (n.kind === "session") return n.id;
					if (n.sessionId) return n.sessionId;
					return null;
				};
				return resolveSid(hoveredId) || resolveSid(portalHoverSessionId) || resolveSid(selectedId) || null;
			}, [
				hoveredId,
				portalHoverSessionId,
				selectedId,
				layout
			]);
			const { bgValBarLayer, spotlightValBarLayer } = (0, react.useMemo)(() => {
				const bgParts = [];
				const spotParts = [];
				for (const a of scene.atoms) {
					if (!a || a.isOmitted || !(a.valSpan > 0)) continue;
					const el = renderAtomValBar(a);
					if (!el) continue;
					if (spotlightSessionId && a.sessionId === spotlightSessionId) spotParts.push(el);
					else bgParts.push(el);
				}
				return {
					bgValBarLayer: bgParts.length > 0 ? (0, react.createElement)("g", {
						className: "nt-layer-atom-valbars",
						"data-nt-valbar-layer": "background",
						pointerEvents: "none"
					}, bgParts) : null,
					spotlightValBarLayer: spotParts.length > 0 ? (0, react.createElement)("g", {
						className: "nt-layer-atom-valbars-spotlight",
						"data-nt-valbar-layer": "spotlight",
						pointerEvents: "none"
					}, spotParts) : null
				};
			}, [
				scene.atoms,
				spotlightSessionId,
				layoutDir,
				itemGap,
				dark,
				hasSearch,
				matchIdSet
			]);
			const atomLayer = (0, react.useMemo)(() => (0, react.createElement)("g", { className: "nt-layer-atoms" }, scene.atoms.map(renderContextAtom)), [
				scene,
				layout,
				layoutDir,
				itemGap,
				dark,
				atomHoverOverrideId,
				chatHoveredNodeId,
				pulsingNodeId,
				lineageSet,
				hasSearch,
				matchIdSet,
				activeSid,
				viewportVisibleNodeIds,
				selectContextNodeWithModifiers,
				jumpToContainerChild,
				toggleContainerExpand,
				switchBranchAndJump,
				jumpToChatForPlacement
			]);
			const intentChapterOverlays = (0, react.useMemo)(() => computeIntentChapterOverlays({
				layout,
				graph,
				expandedTrees: expandedTreesForLayout,
				intentLinks: intentLinksState,
				intentActivity: intentActivityState,
				direction: layoutDir
			}), [
				layout,
				graph,
				expandedTreesForLayout,
				intentLinksState,
				intentActivityState,
				layoutDir
			]);
			const intentRootColorMap = (0, react.useMemo)(() => {
				const roots = [];
				if (intentHierarchyState?.nodeToRootId) {
					for (const rid of Object.values(intentHierarchyState.nodeToRootId)) if (rid) roots.push(String(rid));
				}
				for (const b of intentChapterOverlays?.bands || []) if (b?.nodeId) roots.push(resolveIntentRootId(b.nodeId, intentHierarchyState));
				for (const lnk of layout?.mountedSubagentLinks || []) for (const fl of lnk?.intentFlows || []) {
					const target = fl?.parentIntentId || fl?.intentId;
					if (target) roots.push(resolveIntentRootId(target, intentHierarchyState));
				}
				return assignDistinctIntentRootColors(roots, dark);
			}, [
				intentHierarchyState,
				intentChapterOverlays,
				layout?.mountedSubagentLinks,
				dark
			]);
			const dispatchFocusIntentNode = (0, react.useCallback)((nodeId) => {
				if (!nodeId || typeof window === "undefined" || typeof CustomEvent !== "function") return;
				window.dispatchEvent(new CustomEvent("dsh:intent-tree:focus-node", { detail: {
					workspace: activeWorkspacePath,
					nodeId,
					source: "node-tree"
				} }));
			}, [activeWorkspacePath]);
			const renderIntentChapterTooltip = () => {
				if (!hoveredIntentChapter || grabbing) return null;
				const sx = Number.isFinite(hoveredIntentChapter.tipX) ? hoveredIntentChapter.tipX : hoveredIntentChapter.cx * cam.zoom + cam.x;
				const sy = Number.isFinite(hoveredIntentChapter.tipY) ? hoveredIntentChapter.tipY : hoveredIntentChapter.cy * cam.zoom + cam.y;
				const canvasW = canvasRectRef.current?.width || canvasSize.width || 600;
				const left = Math.max(10, Math.min(canvasW - 268, sx - 110));
				const top = Math.max(10, sy + 14);
				return (0, react.createElement)("div", {
					className: "nt-anchor-bubble",
					"data-intent-chapter-tooltip": hoveredIntentChapter.nodeId,
					style: {
						left,
						top
					}
				}, (0, react.createElement)("div", { className: "nt-anchor-bubble-title" }, hoveredIntentChapter.title), (0, react.createElement)("div", { className: "nt-anchor-bubble-meta" }, (0, react.createElement)("span", {
					className: "nt-tip-dot",
					style: { background: intentStatusColor(hoveredIntentChapter.status, dark) }
				}), (0, react.createElement)("span", null, intentStatusLabel(hoveredIntentChapter.status)), (0, react.createElement)("span", null, "· 点击跳至意图树")), hoveredIntentChapter.anchorSummary && (0, react.createElement)("div", { className: "nt-anchor-bubble-preview" }, hoveredIntentChapter.anchorSummary));
			};
			const renderAnchorBubble = () => {
				if (!hoveredAnchorInfo || grabbing) return null;
				const sx = hoveredAnchorInfo.x * cam.zoom + cam.x;
				const sy = hoveredAnchorInfo.y * cam.zoom + cam.y;
				const canvasW = canvasRectRef.current?.width || canvasSize.width || 600;
				const left = Math.max(10, Math.min(canvasW - 258, sx + 12));
				const top = Math.max(10, sy - 44);
				const roleMeta = contextKindMeta(hoveredAnchorInfo.kind, null, null, false);
				return (0, react.createElement)("div", {
					className: "nt-anchor-bubble",
					"data-anchor-bubble": "1",
					style: {
						left,
						top
					}
				}, (0, react.createElement)("div", { className: "nt-anchor-bubble-title" }, hoveredAnchorInfo.title), (0, react.createElement)("div", { className: "nt-anchor-bubble-meta" }, (0, react.createElement)("span", {
					className: "nt-tip-dot",
					style: { background: dark ? roleMeta.darkAccent : roleMeta.accent }
				}), (0, react.createElement)("span", null, hoveredAnchorInfo.tag || roleMeta.label), hoveredAnchorInfo.timeMs > 0 && (0, react.createElement)("span", null, `· ${fmtTimeSec(hoveredAnchorInfo.timeMs)}`), (0, react.createElement)("span", null, "· 点击跳转")), hoveredAnchorInfo.preview && (0, react.createElement)("div", { className: "nt-anchor-bubble-preview" }, hoveredAnchorInfo.preview));
			};
			const lockedReverseSpawnNodeId = (0, react.useMemo)(() => {
				if (selectionAnalysis.mode !== "context" || !selectionAnalysis.singleItem) return null;
				return selectionAnalysis.singleItem.id;
			}, [selectionAnalysis]);
			const activeReverseSpawnNodeId = (0, react.useMemo)(() => {
				if (lockedReverseSpawnNodeId) return lockedReverseSpawnNodeId;
				if (hoveredId) {
					const n = resolveSelectableNodeById(layout, hoveredId);
					if (n && (n.kind === "context" || n.kind === "container-child")) return hoveredId;
				}
				return null;
			}, [
				lockedReverseSpawnNodeId,
				hoveredId,
				layout
			]);
			const isReverseSpawnLocked = Boolean(lockedReverseSpawnNodeId && activeReverseSpawnNodeId === lockedReverseSpawnNodeId);
			const reverseSpawnOverlay = (0, react.useMemo)(() => computeReverseSpawnOverlay({
				focusNodeId: activeReverseSpawnNodeId,
				locked: isReverseSpawnLocked,
				layout,
				graph,
				treeCache: expandedTreesForLayout,
				sceneView,
				direction: layoutDir,
				canvasSize,
				cam
			}), [
				activeReverseSpawnNodeId,
				isReverseSpawnLocked,
				layout,
				graph,
				expandedTreesForLayout,
				sceneView?.minX,
				sceneView?.minY,
				sceneView?.maxX,
				sceneView?.maxY,
				layoutDir,
				canvasSize.width,
				canvasSize.height,
				cam.x,
				cam.y,
				cam.zoom
			]);
			const handleOpenSpawnedSubagent = (0, react.useCallback)((target) => {
				if (!target || !target.childSessionId) return;
				if (target.targetType === "collapsed-badge" && target.parentSessionId) {
					setExpandedSessionChildren((prev) => ({
						...prev,
						[target.parentSessionId]: true
					}));
					setCollapsedSessionChildren((prev) => {
						if (!prev[target.parentSessionId]) return prev;
						const next = { ...prev };
						delete next[target.parentSessionId];
						return next;
					});
				}
				openSession(target.childSessionId);
				const childNode = target.node || layout.byId.get(target.childSessionId);
				if (childNode) flyToNode(childNode, 1);
			}, [layout.byId, flyToNode]);
			const renderSelectionDock = () => {
				const showBar = selectionAnalysis.mode === "context" || selectionAnalysis.mode === "session";
				if (!showBar && !actionToast) return null;
				const lc = hoverLineageOverlay?.lineageConnector || null;
				const commArcs = hoverLineageOverlay?.commArcs || [];
				const isSessionMode = selectionAnalysis.mode === "session";
				const isContextMode = selectionAnalysis.mode === "context";
				const confirmPlan = deleteConfirmState?.plan || null;
				const reverseTargets = isContextMode && reverseSpawnOverlay?.locked ? reverseSpawnOverlay.targets || [] : [];
				const hasClipboard = Boolean(clipboardState && clipboardState.blocks && clipboardState.blocks.length > 0);
				const showWings = Boolean(isContextMode && (selectionAnalysis.insertBeforeAnchor || selectionAnalysis.insertAfterAnchor || selectionAnalysis.beforeCount > 0 || selectionAnalysis.afterCount > 0));
				return (0, react.createElement)("div", {
					className: "nt-selection-dock",
					"data-nt-selection-dock": "1",
					onMouseDown: (e) => e.stopPropagation(),
					onClick: (e) => e.stopPropagation()
				}, actionToast && (0, react.createElement)("div", {
					className: "nt-action-toast" + (actionToast.error ? " error" : ""),
					"data-nt-action-toast": "1"
				}, (0, react.createElement)("span", null, actionToast.text), actionToast.canUndo && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "undo",
					disabled: editBusy,
					onClick: () => {
						handleUndoLastEdit(actionToast.sessionId);
					}
				}, "撤销"), actionToast.canRedo && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "redo",
					disabled: editBusy,
					onClick: () => {
						handleRedoLastEdit(actionToast.sessionId);
					}
				}, "重做"), (0, react.createElement)("button", {
					type: "button",
					className: "nt-close",
					onClick: () => showActionToast(null),
					title: "关闭提示"
				}, "×")), deleteConfirmState && confirmPlan && (0, react.createElement)("div", {
					className: "nt-selection-confirm",
					"data-nt-delete-confirm": "1"
				}, (0, react.createElement)("span", { className: "nt-selection-confirm-text" }, (() => {
					const rem = Array.isArray(confirmPlan.removablePlacementIds) ? confirmPlan.removablePlacementIds.length : confirmPlan.nestedCount || 0;
					const skip = Array.isArray(confirmPlan.skippedPinnedPlacementIds) ? confirmPlan.skippedPinnedPlacementIds.length : confirmPlan.pinnedCount || 0;
					const parts = [`${deleteConfirmState.scope?.label ? `[${deleteConfirmState.scope.label}] ` : ""}将移除 ${rem} 项`];
					if (skip > 0) parts.push(`跳过 ${skip} 个钉住项`);
					if (confirmPlan.crossesBranchPoint) parts.push(`跨分叉点（影响 ${confirmPlan.affectedExternalBranches || 1} 条外部分支，将自动分支后删除）`);
					return parts.join(" · ");
				})()), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn danger",
					"data-nt-action": "confirm-delete",
					disabled: editBusy,
					onClick: handleConfirmDeleteSelected
				}, "确认删除"), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "cancel-delete",
					onClick: () => setDeleteConfirmState(null)
				}, "取消")), isContextMode && draftEditor && (0, react.createElement)("div", {
					className: "nt-draft-popover",
					"data-nt-draft-editor": draftEditor.mode,
					onKeyDown: (e) => {
						if (e.key === "Escape") {
							e.preventDefault();
							e.stopPropagation();
							setDraftEditor(null);
						} else if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
							e.preventDefault();
							e.stopPropagation();
							handleCommitDraft({
								mode: "save",
								triggerRun: false
							});
						}
					}
				}, (0, react.createElement)("div", { className: "nt-draft-head" }, (0, react.createElement)("span", { className: "nt-draft-title" }, draftEditor.mode === "insert" ? draftEditor.insertSide === "before" ? "前侧插入草稿" : "后侧插入草稿" : draftEditor.mode === "edit-summary" ? "编辑摘要草稿" : "编辑正文草稿", draftEditor.loading && (0, react.createElement)("span", { className: "nt-draft-hint" }, "加载原文…")), draftEditor.mode === "insert" && (0, react.createElement)("div", {
					className: "nt-draft-roles",
					"data-nt-draft-roles": "1"
				}, [
					{
						id: "user",
						label: "用户"
					},
					{
						id: "assistant",
						label: "助手"
					},
					{
						id: "system",
						label: "系统"
					}
				].map((opt) => (0, react.createElement)("button", {
					key: opt.id,
					type: "button",
					className: "nt-btn" + (draftEditor.role === opt.id ? " active" : ""),
					"data-nt-draft-role": opt.id,
					onClick: () => setDraftEditor((cur) => cur ? {
						...cur,
						role: opt.id,
						pinned: cur.pinnedTouched ? cur.pinned : opt.id === "user"
					} : cur)
				}, opt.label)))), draftEditor.mode === "edit-summary" && (0, react.createElement)("input", {
					type: "text",
					className: "nt-draft-input",
					"data-nt-draft-title-input": "1",
					value: draftEditor.title || "",
					placeholder: "摘要标题",
					disabled: editBusy || draftEditor.loading || draftEditor.loadFailed,
					onChange: (e) => setDraftEditor((cur) => cur ? {
						...cur,
						title: e.target.value,
						userEdited: true,
						error: ""
					} : cur)
				}), (0, react.createElement)("textarea", {
					className: "nt-draft-textarea",
					"data-nt-draft-textarea": "1",
					value: draftEditor.text || "",
					placeholder: draftEditor.mode === "insert" ? "输入要插入的消息内容…" : draftEditor.mode === "edit-summary" ? "编辑摘要正文…" : "编辑消息正文…",
					disabled: editBusy || draftEditor.loading || draftEditor.loadFailed,
					onChange: (e) => setDraftEditor((cur) => cur ? {
						...cur,
						text: e.target.value,
						userEdited: true,
						error: ""
					} : cur)
				}), draftEditor.isSummaryMember && (0, react.createElement)("div", {
					className: "nt-draft-hint",
					"data-nt-summary-branch-guard": "1"
				}, "截断摘要的后续前请先解压（此处仅支持原地保存）"), draftEditor.error && (0, react.createElement)("div", { className: "nt-draft-error" }, draftEditor.error), (0, react.createElement)("div", { className: "nt-draft-foot" }, draftEditor.mode === "insert" && (0, react.createElement)("label", { className: "nt-draft-pin-label" }, (0, react.createElement)("input", {
					type: "checkbox",
					checked: Boolean(draftEditor.pinned),
					onChange: (e) => setDraftEditor((cur) => cur ? {
						...cur,
						pinned: e.target.checked,
						pinnedTouched: true
					} : cur)
				}), "钉住"), (0, react.createElement)("div", { className: "nt-draft-foot-actions" }, (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-draft-action": "cancel",
					disabled: editBusy,
					onClick: () => setDraftEditor(null)
				}, "取消"), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn nt-btn-primary",
					"data-nt-draft-action": "save",
					disabled: editBusy || draftEditor.loading || draftEditor.loadFailed,
					onClick: () => {
						handleCommitDraft({
							mode: "save",
							triggerRun: false
						});
					}
				}, "仅保存"), draftEditor.canBranch && !draftEditor.isSummaryMember && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-draft-action": "branch",
					disabled: editBusy || draftEditor.loading || draftEditor.loadFailed,
					onClick: () => {
						handleCommitDraft({
							mode: "branch",
							triggerRun: false
						});
					}
				}, "保存并分叉"), !draftEditor.isSummaryMember && draftEditor.role === "user" && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-draft-action": draftEditor.canBranch ? "branch-run" : "save-run",
					disabled: editBusy || draftEditor.loading || draftEditor.loadFailed,
					onClick: () => {
						handleCommitDraft({
							mode: draftEditor.canBranch ? "branch" : "save",
							triggerRun: true
						});
					}
				}, draftEditor.canBranch ? "分叉并运行" : "保存并运行")))), isContextMode && compressEditor && (0, react.createElement)("div", {
					className: "nt-draft-popover",
					"data-nt-compress-editor": "1",
					onKeyDown: (e) => {
						if (e.key === "Escape") {
							e.preventDefault();
							e.stopPropagation();
							if (compressAbortRef.current) {
								try {
									compressAbortRef.current.abort();
								} catch {}
								compressAbortRef.current = null;
							}
							setCompressEditor(null);
						}
					}
				}, (0, react.createElement)("div", { className: "nt-draft-head" }, (0, react.createElement)("span", { className: "nt-draft-title" }, "压缩草稿", (0, react.createElement)("span", { className: "nt-draft-hint" }, compressEditor.loadingPreview ? "正在预览…" : compressEditor.preview ? `冻结 ${compressEditor.preview.frozenCount ?? 0} 项 · 保留 ${compressEditor.preview.retainedCount ?? 0} 项` : "")), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-compress-action": "generate",
					disabled: editBusy || compressEditor.loadingPreview || compressEditor.generating,
					onClick: () => {
						handleGenerateCompressSummary();
					}
				}, compressEditor.generating ? "生成中…" : "自动生成")), (0, react.createElement)("input", {
					type: "text",
					className: "nt-draft-input",
					"data-nt-compress-title": "1",
					value: compressEditor.title || "",
					placeholder: "摘要标题",
					disabled: editBusy,
					onChange: (e) => setCompressEditor((cur) => cur ? {
						...cur,
						title: e.target.value,
						error: ""
					} : cur)
				}), (0, react.createElement)("textarea", {
					className: "nt-draft-textarea",
					"data-nt-compress-textarea": "1",
					value: compressEditor.summaryText || "",
					placeholder: "输入摘要正文，或点击右上角自动生成…",
					disabled: editBusy,
					onChange: (e) => setCompressEditor((cur) => cur ? {
						...cur,
						summaryText: e.target.value,
						error: ""
					} : cur)
				}), compressEditor.preview?.branchImpact?.kind === "middle" && (0, react.createElement)("div", { className: "nt-draft-hint" }, "选区位于中间分叉点，将创建新分支后压缩（保留原分支）"), compressEditor.error && (0, react.createElement)("div", { className: "nt-draft-error" }, compressEditor.error), (0, react.createElement)("div", { className: "nt-draft-foot" }, (0, react.createElement)("div", { className: "nt-draft-foot-actions" }, (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-compress-action": "cancel",
					disabled: editBusy,
					onClick: () => {
						if (compressAbortRef.current) {
							try {
								compressAbortRef.current.abort();
							} catch {}
							compressAbortRef.current = null;
						}
						setCompressEditor(null);
					}
				}, "取消"), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn nt-btn-primary",
					"data-nt-compress-action": "confirm",
					disabled: editBusy || compressEditor.loadingPreview || compressEditor.generating || !compressEditor.summaryText?.trim(),
					onClick: () => {
						handleConfirmCompress();
					}
				}, compressEditor.preview?.branchImpact?.kind && compressEditor.preview.branchImpact.kind !== "none" ? "分支后压缩" : "确认压缩")))), isContextMode && reverseSpawnPopoverOpen && reverseTargets.length > 1 && (0, react.createElement)("div", {
					className: "nt-comm-popover",
					"data-nt-reverse-spawn-popover": "1"
				}, reverseTargets.map((t) => (0, react.createElement)("button", {
					key: t.childSessionId,
					type: "button",
					className: "nt-comm-popover-item",
					"data-nt-open-spawned": t.childSessionId,
					onClick: () => {
						setReverseSpawnPopoverOpen(false);
						handleOpenSpawnedSubagent(t);
					}
				}, (0, react.createElement)("span", null, `↗ ${t.childTitle}`), t.targetType === "collapsed-badge" && (0, react.createElement)("span", { style: {
					color: "var(--nt-text-muted)",
					fontSize: 10
				} }, "已折叠")))), isSessionMode && commPopoverOpen && commArcs.length > 0 && (0, react.createElement)("div", {
					className: "nt-comm-popover",
					"data-nt-comm-popover": "1"
				}, commArcs.map((arc) => (0, react.createElement)("button", {
					key: arc.id,
					type: "button",
					className: "nt-comm-popover-item",
					"data-nt-comm-jump": arc.peerSessionId,
					onClick: () => {
						jumpToLineageAnchor({
							sessionId: arc.anchorSessionId,
							placementId: arc.anchorPlacementId,
							placement: arc.anchorPlacement,
							railPortal: arc.hiddenPortal
						});
					}
				}, (0, react.createElement)("span", null, arc.badgeText), arc.anchorTimeMs > 0 && (0, react.createElement)("span", { style: {
					color: "var(--nt-text-muted)",
					fontSize: 10
				} }, fmtTimeSec(arc.anchorTimeMs))))), showWings && (0, react.createElement)("div", {
					className: "nt-selection-wings",
					"data-nt-selection-wings": "1"
				}, (0, react.createElement)("div", {
					className: "nt-wing-group",
					"data-nt-wing": "left"
				}, selectionAnalysis.editable && selectionAnalysis.insertBeforeAnchor && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "insert-before",
					disabled: editBusy,
					onClick: () => handleOpenInsertDraft("before")
				}, "↖ 前插"), selectionAnalysis.editable && selectionAnalysis.insertBeforeAnchor && hasClipboard && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "paste-before",
					disabled: editBusy,
					onClick: () => {
						handlePasteAtEdge("before");
					}
				}, "前贴"), (0, react.createElement)("span", {
					className: "nt-wing-side-group",
					"data-nt-side-group": "before",
					onMouseEnter: () => setHoveredWingSide("before"),
					onMouseLeave: () => setHoveredWingSide((cur) => cur === "before" ? null : cur),
					onFocus: () => setHoveredWingSide("before"),
					onBlur: (e) => {
						if (!e.currentTarget.contains(e.relatedTarget)) setHoveredWingSide((cur) => cur === "before" ? null : cur);
					}
				}, (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "select-before",
					disabled: editBusy || selectionAnalysis.beforeCount === 0,
					onClick: () => handleSelectSide("before"),
					title: selectionAnalysis.beforeCount > 0 ? `选中前面全部 ${selectionAnalysis.beforeCount} 项` : "前面没有更多项"
				}, "← 选前"), selectionAnalysis.editable && selectionAnalysis.beforeCount > 0 && hoveredWingSide === "before" && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn danger",
					"data-nt-action": "delete-before",
					disabled: editBusy,
					onClick: () => {
						handleRequestDeleteSide("before");
					}
				}, "删前全部"))), (0, react.createElement)("div", {
					className: "nt-wing-group",
					"data-nt-wing": "right"
				}, (0, react.createElement)("span", {
					className: "nt-wing-side-group",
					"data-nt-side-group": "after",
					onMouseEnter: () => setHoveredWingSide("after"),
					onMouseLeave: () => setHoveredWingSide((cur) => cur === "after" ? null : cur),
					onFocus: () => setHoveredWingSide("after"),
					onBlur: (e) => {
						if (!e.currentTarget.contains(e.relatedTarget)) setHoveredWingSide((cur) => cur === "after" ? null : cur);
					}
				}, selectionAnalysis.editable && selectionAnalysis.afterCount > 0 && hoveredWingSide === "after" && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn danger",
					"data-nt-action": "delete-after",
					disabled: editBusy,
					onClick: () => {
						handleRequestDeleteSide("after");
					}
				}, "删后全部"), (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "select-after",
					disabled: editBusy || selectionAnalysis.afterCount === 0,
					onClick: () => handleSelectSide("after"),
					title: selectionAnalysis.afterCount > 0 ? `选中后面全部 ${selectionAnalysis.afterCount} 项` : "后面没有更多项"
				}, "选后 →")), selectionAnalysis.editable && selectionAnalysis.insertAfterAnchor && hasClipboard && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "paste-after",
					disabled: editBusy,
					onClick: () => {
						handlePasteAtEdge("after");
					}
				}, "后贴"), selectionAnalysis.editable && selectionAnalysis.insertAfterAnchor && (0, react.createElement)("button", {
					type: "button",
					className: "nt-btn",
					"data-nt-action": "insert-after",
					disabled: editBusy,
					onClick: () => handleOpenInsertDraft("after")
				}, "后插 ↗"))), showBar && (0, react.createElement)("div", {
					className: "nt-selection-bar",
					"data-nt-selection-bar": selectionAnalysis.mode,
					"data-nt-selected-count": String(selectionAnalysis.count)
				}, isSessionMode && [
					(0, react.createElement)("span", {
						key: "sum",
						className: "nt-selection-summary"
					}, shortText(selectionAnalysis.sessionNode.title || selectionAnalysis.sessionId, 18), !selectionAnalysis.editable && (0, react.createElement)("span", {
						className: "nt-readonly-pill",
						"data-nt-readonly-badge": "1"
					}, "只读")),
					(0, react.createElement)("span", {
						key: "sep1",
						className: "nt-selection-sep"
					}),
					(0, react.createElement)("button", {
						key: "open",
						type: "button",
						className: "nt-btn nt-btn-primary",
						"data-nt-action": "open-session",
						onClick: () => openSession(selectionAnalysis.sessionId)
					}, "打开会话"),
					lc && (0, react.createElement)("button", {
						key: "lineage",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "jump-lineage",
						onClick: () => {
							jumpToLineageAnchor({
								sessionId: lc.parentSessionId,
								placementId: lc.placementId,
								placement: lc.anchorPlacement,
								railPortal: lc.railPortal
							});
						},
						title: `定位到父会话 ${lc.parentTitle} 的${lc.kind === "fork" ? "分叉" : "派生"}步骤`
					}, `${lc.kind === "fork" ? "跳至分叉点" : "跳至派生点"}${lc.stepTag ? ` · ${lc.stepTag}` : ""}`),
					commArcs.length === 1 && (0, react.createElement)("button", {
						key: "comm-one",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "jump-comm",
						onClick: () => {
							const arc = commArcs[0];
							jumpToLineageAnchor({
								sessionId: arc.anchorSessionId,
								placementId: arc.anchorPlacementId,
								placement: arc.anchorPlacement,
								railPortal: arc.hiddenPortal
							});
						}
					}, `通信 · ${commArcs[0].badgeText}`),
					commArcs.length > 1 && (0, react.createElement)("button", {
						key: "comm-many",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "toggle-comm-list",
						onClick: () => setCommPopoverOpen((v) => !v)
					}, `通信 (${commArcs.length}) ▾`),
					(0, react.createElement)("button", {
						key: "clr",
						type: "button",
						className: "nt-close",
						"data-nt-action": "clear-selection",
						onClick: clearSelection,
						title: "取消选中 (Esc)"
					}, "×")
				], isContextMode && [
					(0, react.createElement)("span", {
						key: "sum",
						className: "nt-selection-summary",
						"data-nt-selection-label": "1"
					}, selectionAnalysis.label, selectionAnalysis.readOnly && (0, react.createElement)("span", {
						className: "nt-readonly-pill",
						"data-nt-readonly-badge": "1"
					}, "只读")),
					(0, react.createElement)("span", {
						key: "sep1",
						className: "nt-selection-sep"
					}),
					(0, react.createElement)("button", {
						key: "jump",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "jump-selected",
						onClick: handleJumpSelected
					}, "跳转定位"),
					reverseTargets.length === 1 && (0, react.createElement)("button", {
						key: "open-spawned-one",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "open-spawned-subagent",
						"data-spawned-session-id": reverseTargets[0].childSessionId,
						onClick: () => handleOpenSpawnedSubagent(reverseTargets[0])
					}, `↗ 子代理 · ${shortText(reverseTargets[0].childTitle, 12)}`),
					reverseTargets.length > 1 && (0, react.createElement)("button", {
						key: "open-spawned-many",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "toggle-spawned-list",
						onClick: () => setReverseSpawnPopoverOpen((v) => !v)
					}, `↗ 子代理 (${reverseTargets.length}) ▾`),
					selectionAnalysis.canEditBody && (0, react.createElement)("button", {
						key: "edit-body",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "edit-body",
						disabled: editBusy,
						onClick: () => {
							handleOpenEditDraft(false);
						}
					}, "编辑正文"),
					selectionAnalysis.canEditSummary && (0, react.createElement)("button", {
						key: "edit-summary",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "edit-summary",
						disabled: editBusy,
						onClick: () => {
							handleOpenEditDraft(true);
						}
					}, "编辑摘要"),
					selectionAnalysis.canCompress && (0, react.createElement)("button", {
						key: "compress",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "compress",
						disabled: editBusy,
						onClick: () => {
							handleOpenCompressEditor();
						}
					}, "压缩"),
					selectionAnalysis.canViewOriginal && (0, react.createElement)("button", {
						key: "view-orig",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "view-original",
						onClick: () => toggleContainerExpand(selectionAnalysis.singleItem.id, selectionAnalysis.singleItem)
					}, selectionAnalysis.singleItem.isExpanded ? "收起原文" : "查看原文"),
					selectionAnalysis.canDecompress && (0, react.createElement)("button", {
						key: "decomp-keep",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "decompress-keep",
						disabled: editBusy,
						onClick: () => handleDecompressSelected(false)
					}, "解压保留组"),
					selectionAnalysis.canDecompress && (0, react.createElement)("button", {
						key: "decomp-dissolve",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "decompress-dissolve",
						disabled: editBusy,
						onClick: () => handleDecompressSelected(true)
					}, "解压并解散"),
					selectionAnalysis.canUngroup && (0, react.createElement)("button", {
						key: "ungroup",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "ungroup",
						disabled: editBusy,
						onClick: handleUngroupSelected
					}, "解散组"),
					selectionAnalysis.canGroup && (0, react.createElement)("button", {
						key: "group",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "group",
						disabled: editBusy,
						onClick: handleGroupSelected
					}, "编为组"),
					selectionAnalysis.canCopy && (0, react.createElement)("button", {
						key: "copy",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "copy",
						disabled: editBusy,
						onClick: () => {
							handleCopySelected();
						}
					}, "复制"),
					selectionAnalysis.canPin && (0, react.createElement)("button", {
						key: "pin",
						type: "button",
						className: "nt-btn",
						"data-nt-action": "toggle-pin",
						disabled: editBusy,
						onClick: handleTogglePinSelected
					}, selectionAnalysis.allPinned ? "取消钉住" : "钉住"),
					selectionAnalysis.canDelete && (0, react.createElement)("button", {
						key: "del",
						type: "button",
						className: "nt-btn danger",
						"data-nt-action": "delete",
						disabled: editBusy,
						onClick: () => {
							handleRequestDeleteSelected();
						}
					}, "删除"),
					(0, react.createElement)("button", {
						key: "clr",
						type: "button",
						className: "nt-close",
						"data-nt-action": "clear-selection",
						onClick: clearSelection,
						title: "取消选中 (Esc)"
					}, "×")
				]));
			};
			const currentWsVal = graph?.workspace || effectiveWorkspace || "";
			const wsDisplayName = graph?.root?.title || (currentWsVal ? currentWsVal.split("/").filter(Boolean).pop() : "") || "当前工作区";
			const st = graph?.stats || {};
			return (0, react.createElement)("div", { className: "nt-root" + (dark ? " dark" : "") }, (0, react.createElement)("div", { className: "nt-bar" }, (0, react.createElement)("div", { className: "nt-bar-row" }, (0, react.createElement)("span", {
				className: "nt-ws-badge",
				title: currentWsVal || "当前工作区"
			}, (0, react.createElement)("span", { className: "nt-live-dot" }), wsDisplayName), (0, react.createElement)("div", { className: "nt-stats-row" }, (0, react.createElement)("span", { className: "nt-stat-pill" }, `${st.total || 0} 会话`), activeMat && (0, react.createElement)("span", { className: "nt-stat-pill rail" }, `${activeMat.activePlacementIds.length} 步 · ~${fmtTokens(activeMat.effectiveTokens)} tok`), (st.compressionGroups || 0) > 0 && (0, react.createElement)("span", { className: "nt-stat-pill comp" }, `Σ ${st.compressionGroups}`), activeIntentFilter && (0, react.createElement)("button", {
				type: "button",
				className: "nt-filter-chip",
				"data-nt-intent-filter-chip": activeIntentFilter.nodeId,
				onClick: () => setActiveIntentFilter(null),
				title: `当前仅显示意图「${activeIntentFilter.title}」相关会话 · 点击清除筛选`
			}, `✦ ${shortText(activeIntentFilter.title, 16)} ×`), isPreviewingAltBranch && (0, react.createElement)("button", {
				type: "button",
				className: "nt-stat-pill branch-preview",
				onClick: () => resetBranchPreview(activeSid),
				title: "回到当前分支"
			}, "预览分支 · 回到当前")), (0, react.createElement)("div", { className: "nt-search-wrap" }, (0, react.createElement)("input", {
				className: "nt-search",
				value: search,
				placeholder: "搜索会话 / 摘要 / 节点…",
				onChange: (e) => setSearch(e.target.value),
				onKeyDown: handleSearchKeyDown
			}), hasSearch && (0, react.createElement)("span", { className: "nt-search-count" }, matches.length > 0 ? matchIdx >= 0 ? `${matchIdx % matches.length + 1}/${matches.length}` : `${matches.length}` : "0")), (0, react.createElement)("button", {
				className: "nt-btn" + (tokenHeightCfg.mode !== "uniform" ? " active" : ""),
				"data-nt-token-height-toggle": "1",
				"data-nt-viz-mode": tokenHeightCfg.mode,
				"aria-pressed": tokenHeightCfg.mode !== "uniform" ? "true" : "false",
				onClick: () => updateTokenHeightCfg((prev) => cycleVizMode(prev)),
				title: tokenHeightCfg.mode === "uniform" ? "切换：Token高 / 速率" : tokenHeightCfg.mode === "token" ? "切换：速率模式（用时×速率）" : "切换：等高模式"
			}, tokenHeightCfg.mode === "rate" ? "速率" : "Token高"), tokenHeightCfg.mode !== "uniform" && (0, react.createElement)("div", {
				className: "nt-seg",
				role: "group",
				"aria-label": "映射曲线",
				"data-nt-token-scale-group": "1"
			}, [
				{
					id: "log",
					label: "对数",
					title: "对数映射"
				},
				{
					id: "sqrt",
					label: "根号",
					title: "根号映射"
				},
				{
					id: "linear",
					label: "线性",
					title: "线性映射"
				}
			].map((opt) => (0, react.createElement)("button", {
				key: opt.id,
				type: "button",
				className: "nt-seg-btn" + (tokenHeightCfg.scale === opt.id ? " active" : ""),
				"data-nt-token-scale": opt.id,
				"aria-pressed": tokenHeightCfg.scale === opt.id ? "true" : "false",
				title: opt.title,
				onClick: () => updateTokenHeightCfg({ scale: opt.id })
			}, opt.label))), (0, react.createElement)("button", {
				type: "button",
				className: "nt-btn" + (itemGap === 0 ? " active" : ""),
				"data-nt-gap-toggle": "1",
				"data-nt-gap-value": String(itemGap),
				onClick: cycleItemGap,
				title: `间距 ${itemGap}px（切换 0/1/3px）`
			}, `距${itemGap}px`), (0, react.createElement)("div", {
				className: "nt-seg",
				role: "group",
				"aria-label": "组织视图",
				"data-nt-lens-group": "1"
			}, [{
				id: "time",
				label: "时间",
				title: "按时间倒序平铺主会话"
			}, {
				id: "intent",
				label: "意图",
				title: "按开放意图树分组主会话"
			}].map((opt) => (0, react.createElement)("button", {
				key: opt.id,
				type: "button",
				className: "nt-seg-btn" + (lensMode === opt.id ? " active" : ""),
				"data-nt-lens-mode": opt.id,
				"aria-pressed": lensMode === opt.id ? "true" : "false",
				title: opt.title,
				onClick: () => updateLensMode(opt.id)
			}, opt.label))), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: toggleLayoutDir,
				title: "切换布局方向"
			}, layoutDir === "lr" ? "左→右" : "上→下"), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: () => {
					loadGraph(true);
					if (activeSid) fetchSessionTreeData(activeSid, { refresh: true });
				},
				disabled: loading,
				title: "刷新"
			}, loading ? "…" : "↻"), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: toggleTheme,
				title: dark ? "浅色主题" : "深色主题"
			}, dark ? "☀" : "☾"))), (0, react.createElement)("div", {
				ref: canvasRef,
				className: "nt-canvas" + (grabbing ? " grabbing" : ""),
				onMouseEnter: onCanvasMouseEnter,
				onMouseDown: onCanvasMouseDown,
				onPointerDown: onCanvasMouseDown,
				onMouseMove: onCanvasMouseMove,
				onMouseLeave: onCanvasMouseLeave,
				onContextMenu: onCanvasContextMenu,
				onContextMenuCapture: onCanvasContextMenu,
				onClickCapture: onCanvasClickCapture,
				onDoubleClickCapture: onCanvasDoubleClickCapture,
				onDoubleClick: onCanvasDoubleClick
			}, !loading && !error && layout.nodes.length > 0 && sceneView && layout.bounds && !sceneIntersects(sceneView, layout.bounds.minX, layout.bounds.minY, layout.bounds.maxX, layout.bounds.maxY) && (0, react.createElement)("div", {
				className: "nt-void-reset-hint",
				"data-testid": "nt-void-reset-hint",
				"aria-live": "polite"
			}, "双击背景重置视图"), loading && layout.nodes.length === 0 && (0, react.createElement)("div", { className: "nt-empty" }, (0, react.createElement)("div", null, "加载中…")), error && (0, react.createElement)("div", { className: "nt-empty" }, (0, react.createElement)("div", { className: "nt-error-box" }, (0, react.createElement)("div", { style: {
				fontWeight: 700,
				marginBottom: 6
			} }, "加载失败"), (0, react.createElement)("div", { style: {
				fontSize: 11.5,
				color: "var(--nt-text-sub)",
				marginBottom: 10
			} }, error), (0, react.createElement)("button", {
				className: "nt-btn nt-btn-primary",
				onClick: () => loadGraph(true)
			}, "↻ 重试"))), !error && !loading && layout.nodes.length === 0 && (0, react.createElement)("div", { className: "nt-empty" }, (0, react.createElement)("div", null, "暂无会话")), layout.nodes.length > 0 && (0, react.createElement)("div", {
				ref: sceneRef,
				className: "nt-scene",
				style: { transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.zoom})` }
			}, (0, react.createElement)("svg", {
				className: "nt-canvas-svg",
				"data-nt-unified-svg": "1"
			}, scene.groupSpines.length > 0 && (0, react.createElement)("defs", null, scene.groupSpines.map((spine, idx) => {
				const gradId = `nt-gold-spine-grad-${svgGradInstanceRef.current}-${idx}-${spine.nestDepth}`;
				const isSpineHi = hoveredId === spine.nodeId;
				const stops = getGoldSpineGradientStops(spine.nestDepth, dark, isSpineHi);
				const isTB = spine.direction === "tb";
				const gx1 = isTB ? 0 : Math.min(spine.x1, spine.x2);
				const gx2 = isTB ? 0 : Math.max(gx1 + 1, Math.max(spine.x1, spine.x2));
				const gy1 = isTB ? Math.min(spine.y1, spine.y2) : 0;
				const gy2 = isTB ? Math.max(gy1 + 1, Math.max(spine.y1, spine.y2)) : 0;
				return (0, react.createElement)("linearGradient", {
					key: gradId,
					id: gradId,
					gradientUnits: "userSpaceOnUse",
					x1: gx1,
					y1: gy1,
					x2: gx2,
					y2: gy2
				}, (0, react.createElement)("stop", {
					offset: "0%",
					stopColor: stops.start
				}), (0, react.createElement)("stop", {
					offset: "55%",
					stopColor: stops.mid
				}), (0, react.createElement)("stop", {
					offset: "100%",
					stopColor: stops.end
				}));
			}), (0, react.createElement)("marker", {
				id: `nt-mounted-comm-arrow-pc-${svgGradInstanceRef.current}`,
				viewBox: "0 0 8 8",
				refX: 6.5,
				refY: 4,
				markerWidth: 5.5,
				markerHeight: 5.5,
				orient: "auto"
			}, (0, react.createElement)("path", {
				d: "M 0 1 L 7 4 L 0 7 z",
				fill: dark ? "#c084fc" : "#9333ea"
			})), (0, react.createElement)("marker", {
				id: `nt-mounted-comm-arrow-peer-${svgGradInstanceRef.current}`,
				viewBox: "0 0 8 8",
				refX: 6.5,
				refY: 4,
				markerWidth: 5.5,
				markerHeight: 5.5,
				orient: "auto"
			}, (0, react.createElement)("path", {
				d: "M 0 1 L 7 4 L 0 7 z",
				fill: dark ? "#2dd4bf" : "#0d9488"
			}))), (0, react.createElement)("g", {
				className: "nt-layer-viewport-bands",
				pointerEvents: "none"
			}, viewportBands.map((band) => {
				const isTB = band.direction === "tb";
				const x1 = band.x;
				const y1 = band.y;
				const x2 = band.x + band.w;
				const y2 = band.y + band.h;
				if (!sceneIntersects(sceneView, x1, y1, x2, y2)) return null;
				const tick = Math.min(2.5, (isTB ? band.h : band.w) / 2);
				return (0, react.createElement)("g", {
					key: band.id,
					className: "nt-vp-band",
					"data-viewport-band": "1",
					"data-vp-start-frac": band.startFrac,
					"data-vp-end-frac": band.endFrac
				}, (0, react.createElement)("rect", {
					x: x1,
					y: y1,
					width: band.w,
					height: band.h,
					rx: 0,
					fill: "var(--nt-vp-band-bg)",
					stroke: "var(--nt-vp-band-stroke)",
					strokeWidth: 1.5,
					vectorEffect: "non-scaling-stroke"
				}), isTB ? [(0, react.createElement)("path", {
					key: "s",
					d: `M ${x1.toFixed(1)} ${(y1 + tick).toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${(y1 + tick).toFixed(1)}`,
					fill: "none",
					stroke: "var(--nt-vp-band-stroke)",
					strokeWidth: 1
				}), (0, react.createElement)("path", {
					key: "e",
					d: `M ${x1.toFixed(1)} ${(y2 - tick).toFixed(1)} L ${x1.toFixed(1)} ${y2.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${x2.toFixed(1)} ${(y2 - tick).toFixed(1)}`,
					fill: "none",
					stroke: "var(--nt-vp-band-stroke)",
					strokeWidth: 1
				})] : [(0, react.createElement)("path", {
					key: "s",
					d: `M ${(x1 + tick).toFixed(1)} ${y1.toFixed(1)} L ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x1.toFixed(1)} ${y2.toFixed(1)} L ${(x1 + tick).toFixed(1)} ${y2.toFixed(1)}`,
					fill: "none",
					stroke: "var(--nt-vp-band-stroke)",
					strokeWidth: 1
				}), (0, react.createElement)("path", {
					key: "e",
					d: `M ${(x2 - tick).toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)} L ${(x2 - tick).toFixed(1)} ${y2.toFixed(1)}`,
					fill: "none",
					stroke: "var(--nt-vp-band-stroke)",
					strokeWidth: 1
				})]);
			})), (0, react.createElement)("g", {
				className: "nt-layer-bays",
				pointerEvents: "none"
			}, scene.compressionBays.map((bay) => bay.direction === "lr" ? (0, react.createElement)("g", { key: bay.id }, (0, react.createElement)("rect", {
				x: bay.x1,
				y: bay.yTop,
				width: Math.max(8, bay.x2 - bay.x1),
				height: Math.max(10, bay.yBottom - bay.yTop),
				rx: 0,
				fill: "var(--nt-bay-bg)",
				stroke: "none"
			}), (0, react.createElement)("line", {
				x1: bay.x1,
				y1: bay.yTop,
				x2: bay.x2,
				y2: bay.yTop,
				stroke: "var(--nt-comp-bg)",
				strokeWidth: 1.5,
				opacity: .72
			})) : (0, react.createElement)("g", { key: bay.id }, (0, react.createElement)("rect", {
				x: bay.xLeft,
				y: bay.y1,
				width: Math.max(10, bay.xRight - bay.xLeft),
				height: Math.max(8, bay.y2 - bay.y1),
				rx: 0,
				fill: "var(--nt-bay-bg)",
				stroke: "none"
			}), (0, react.createElement)("line", {
				x1: bay.xLeft,
				y1: bay.y1,
				x2: bay.xLeft,
				y2: bay.y2,
				stroke: "var(--nt-comp-bg)",
				strokeWidth: 1.5,
				opacity: .72
			})))), (0, react.createElement)("g", {
				className: "nt-layer-edges",
				pointerEvents: "none"
			}, scene.edges.map((edge) => {
				const a = layout.byId.get(edge.source);
				const b = layout.byId.get(edge.target);
				if (!a || !b) return null;
				const sem = edge.edgeSemantic;
				const isLineageHi = lineageSet ? lineageSet.has(edge.source) && lineageSet.has(edge.target) : false;
				const isDim = Boolean(lineageSet && !isLineageHi && sem !== "workspace-spine");
				let strokeWidth = 1;
				if (edge.isBranchFork) strokeWidth = edge.isMaterializedRail ? isLineageHi ? 2.1 : 1.8 : 1.25;
				else if (sem === "wait-bridge" || edge.isWaitBridge) strokeWidth = 1.5;
				else if (edge.isMaterializedRail) strokeWidth = isLineageHi ? 1.3 : 1;
				else if (sem === "workspace-spine" || sem === "session-lineage-fork" || sem === "session-lineage-spawn") strokeWidth = isLineageHi ? 1.5 : 1.1;
				else if (sem === "provenance-bow-entry" || sem === "provenance-bow-exit") strokeWidth = 1;
				else if (sem === "provenance-frozen" || sem === "omitted-structural") strokeWidth = .9;
				let dashed;
				if (sem === "wait-bridge" || edge.isWaitBridge) dashed = "3 2.5";
				else if (sem === "provenance-frozen" || sem === "omitted-structural" || sem === "window-spine") dashed = "2 2.2";
				let edgeOpacity;
				if (sem === "wait-bridge" || edge.isWaitBridge) edgeOpacity = isDim ? .25 : .72;
				else if (!isDim) {
					const maxFade = Math.max(a.railFadeLevel || 0, b.railFadeLevel || 0);
					if (a.kind === "rail-anchor" || b.kind === "rail-anchor") {
						edgeOpacity = .24;
						if (!dashed) dashed = "2 2.2";
					} else if (maxFade >= 3) edgeOpacity = .26;
					else if (maxFade === 2) edgeOpacity = .52;
					else if (maxFade === 1) edgeOpacity = .78;
				}
				return (0, react.createElement)("path", {
					key: edge.id,
					className: "nt-edge" + (isDim ? " dim" : ""),
					d: buildBezierPath(a, b, layoutDir, edge),
					stroke: renderEdgeStroke(edge),
					strokeWidth,
					strokeDasharray: dashed,
					opacity: edgeOpacity
				});
			})), bgValBarLayer, atomLayer, scene.groupSpines.length > 0 && (0, react.createElement)("g", { className: "nt-layer-spines" }, scene.groupSpines.map((spine, idx) => {
				const gradId = `nt-gold-spine-grad-${svgGradInstanceRef.current}-${idx}-${spine.nestDepth}`;
				const isSpineHi = hoveredId === spine.nodeId;
				const strokeW = getGoldSpineGradientStops(spine.nestDepth, dark, isSpineHi).strokeWidth + (isSpineHi ? .6 : 0);
				const isTB = spine.direction === "tb";
				const xMin = Math.min(spine.x1, spine.x2);
				const yMin = Math.min(spine.y1, spine.y2);
				const visRect = isTB ? {
					x: spine.x1 - strokeW / 2,
					y: yMin,
					width: strokeW,
					height: Math.max(2, Math.abs(spine.y2 - spine.y1))
				} : {
					x: xMin,
					y: spine.y1 - strokeW / 2,
					width: Math.max(2, Math.abs(spine.x2 - spine.x1)),
					height: strokeW
				};
				const hitW = 4;
				const hitRect = isTB ? {
					x: spine.x1 - hitW / 2,
					y: yMin,
					width: hitW,
					height: Math.max(2, Math.abs(spine.y2 - spine.y1))
				} : {
					x: xMin,
					y: spine.y1 - hitW / 2,
					width: Math.max(2, Math.abs(spine.x2 - spine.x1)),
					height: hitW
				};
				const handleGroupSpineDoubleClick = (e) => {
					e.stopPropagation();
					const semNode = layout.semanticById?.get(spine.nodeId);
					if (!semNode) {
						toggleContainerExpand(spine.nodeId);
						return;
					}
					if (semNode.kind === "container-child") {
						if (!isNodeInChatViewport(semNode, {
							activeSid,
							viewportVisibleNodeIds,
							layout
						})) {
							jumpToContainerChild(semNode, { align: "start" });
							return;
						}
						toggleContainerExpand(spine.nodeId, semNode);
						return;
					}
					const p = semNode.placement;
					if (!semNode.isOnBranchPath && p) {
						switchBranchAndJump(semNode.sessionId, p, { align: "start" });
						return;
					}
					if (!isNodeInChatViewport(semNode, {
						activeSid,
						viewportVisibleNodeIds,
						layout
					}) && p) {
						jumpToChatForPlacement(p, semNode.sessionId, { align: "start" });
						return;
					}
					toggleContainerExpand(spine.nodeId, semNode);
				};
				const handleGroupSpineContextMenu = (e) => {
					e.preventDefault();
					e.stopPropagation();
					setDetailOpenId((cur) => cur === spine.nodeId ? null : spine.nodeId);
				};
				return (0, react.createElement)("g", {
					key: spine.id,
					className: "nt-group-spine" + (isSpineHi || selectedIdSet.has(spine.nodeId) ? " hi" : ""),
					"data-group-spine-id": spine.nodeId,
					"data-nest-depth": String(spine.nestDepth),
					"data-spine-side": "baseline",
					"data-clipped-start": spine.clippedStart ? "1" : "0",
					"data-clipped-end": spine.clippedEnd ? "1" : "0",
					"data-rail-window-key": spine.railWindowGroupKey || void 0,
					opacity: isSpineHi || selectedIdSet.has(spine.nodeId) ? 1 : spine.isMaterialized ? .98 : .68
				}, (0, react.createElement)("rect", {
					className: "nt-group-spine-vis",
					x: visRect.x,
					y: visRect.y,
					width: visRect.width,
					height: visRect.height,
					fill: `url(#${gradId})`,
					stroke: "none"
				}), (0, react.createElement)("rect", {
					className: "nt-group-spine-hit",
					"data-group-spine-hit": spine.nodeId,
					x: hitRect.x,
					y: hitRect.y,
					width: hitRect.width,
					height: hitRect.height,
					fill: "transparent",
					stroke: "none",
					onMouseEnter: () => setHoveredId(spine.nodeId),
					onMouseLeave: () => setHoveredId((cur) => cur === spine.nodeId ? null : cur),
					onClick: (e) => {
						e.stopPropagation();
						selectContextNodeWithModifiers(spine.nodeId, e);
					},
					onDoubleClick: handleGroupSpineDoubleClick,
					onContextMenu: handleGroupSpineContextMenu
				}));
			})), (scene.mountedSubagentLinks && scene.mountedSubagentLinks.length > 0 || scene.mountedCommLinks && scene.mountedCommLinks.length > 0) && (() => {
				const hovIntentId = hoveredIntentChapter?.nodeId || null;
				const focusedSid = spotlightSessionId || hoveredId || selectedId || null;
				const isTB = layoutDir === "tb";
				const parentChapterByKey = /* @__PURE__ */ new Map();
				for (const b of intentChapterOverlays?.bands || []) if (b && b.sessionId && b.nodeId) parentChapterByKey.set(`${b.sessionId}::${b.nodeId}`, b);
				return (0, react.createElement)("g", {
					className: "nt-layer-mounted-subagents",
					"data-nt-mounted-subagents": "1",
					pointerEvents: "none"
				}, (scene.mountedSubagentLinks || []).map((lnk) => {
					const isSelfFocus = focusedSid === lnk.childSessionId;
					const isIntentMatch = Boolean(hovIntentId && Array.isArray(lnk.intentIds) && lnk.intentIds.includes(hovIntentId));
					const isBright = isSelfFocus || isIntentMatch;
					const isMuted = Boolean(hovIntentId && !isIntentMatch);
					const spawnColor = lnk.kind === "fork" ? dark ? "#60a5fa" : "#2563eb" : dark ? "#fbbf24" : "#d97706";
					const returnColor = dark ? "#4ade80" : "#16a34a";
					let spawnD;
					if (isTB) {
						const entryX = lnk.toX;
						const entryY = lnk.childStartY ?? lnk.toY;
						if (lnk.kind === "fork") {
							const spanY = entryY - lnk.fromY;
							if (spanY >= 8) {
								const dy = spanY * .55;
								spawnD = `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} C ${lnk.fromX.toFixed(1)} ${(lnk.fromY + dy).toFixed(1)}, ${entryX.toFixed(1)} ${(entryY - dy).toFixed(1)}, ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
							} else {
								const dx = (entryX - lnk.fromX) * .55;
								spawnD = `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} C ${(lnk.fromX + dx).toFixed(1)} ${lnk.fromY.toFixed(1)}, ${(entryX - dx).toFixed(1)} ${entryY.toFixed(1)}, ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
							}
						} else spawnD = Math.abs(entryY - lnk.fromY) <= 1.5 ? `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} L ${entryX.toFixed(1)} ${lnk.fromY.toFixed(1)}` : `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} L ${entryX.toFixed(1)} ${lnk.fromY.toFixed(1)} L ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
					} else {
						const entryX = lnk.childStartX ?? lnk.toX;
						const entryY = lnk.toY;
						if (lnk.kind === "fork") {
							const spanX = entryX - lnk.fromX;
							if (spanX >= 8) {
								const dx = spanX * .55;
								spawnD = `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} C ${(lnk.fromX + dx).toFixed(1)} ${lnk.fromY.toFixed(1)}, ${(entryX - dx).toFixed(1)} ${entryY.toFixed(1)}, ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
							} else {
								const dy = (entryY - lnk.fromY) * .55;
								spawnD = `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} C ${lnk.fromX.toFixed(1)} ${(lnk.fromY + dy).toFixed(1)}, ${entryX.toFixed(1)} ${(entryY - dy).toFixed(1)}, ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
							}
						} else spawnD = Math.abs(entryX - lnk.fromX) <= 1.5 ? `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} L ${lnk.fromX.toFixed(1)} ${entryY.toFixed(1)}` : `M ${lnk.fromX.toFixed(1)} ${lnk.fromY.toFixed(1)} L ${lnk.fromX.toFixed(1)} ${entryY.toFixed(1)} L ${entryX.toFixed(1)} ${entryY.toFixed(1)}`;
					}
					let returnD = null;
					let arrowPts = null;
					if (lnk.hasReturn && Number.isFinite(lnk.returnX) && Number.isFinite(lnk.returnY)) {
						if (isTB) {
							const tailY = lnk.childEndY ?? lnk.childTailY;
							const midX = lnk.childMidX ?? lnk.childTailX;
							const retY = Math.max(tailY, lnk.returnY);
							returnD = Math.abs(retY - tailY) <= 1.5 ? `M ${(lnk.childBaseRightX ?? midX).toFixed(1)} ${retY.toFixed(1)} L ${(lnk.returnX + 3).toFixed(1)} ${retY.toFixed(1)}` : `M ${midX.toFixed(1)} ${tailY.toFixed(1)} L ${midX.toFixed(1)} ${retY.toFixed(1)} L ${(lnk.returnX + 3).toFixed(1)} ${retY.toFixed(1)}`;
							arrowPts = `${lnk.returnX.toFixed(1)},${retY.toFixed(1)} ${(lnk.returnX + 4.5).toFixed(1)},${(retY - 2.5).toFixed(1)} ${(lnk.returnX + 4.5).toFixed(1)},${(retY + 2.5).toFixed(1)}`;
						} else {
							const tailX = lnk.childEndX ?? lnk.childTailX;
							const midY = lnk.childMidY ?? lnk.childTailY;
							const retX = Math.max(tailX, lnk.returnX);
							returnD = Math.abs(retX - tailX) <= 1.5 ? `M ${retX.toFixed(1)} ${(lnk.childBaseBottomY ?? midY).toFixed(1)} L ${retX.toFixed(1)} ${(lnk.returnY + 3).toFixed(1)}` : `M ${tailX.toFixed(1)} ${midY.toFixed(1)} L ${retX.toFixed(1)} ${midY.toFixed(1)} L ${retX.toFixed(1)} ${(lnk.returnY + 3).toFixed(1)}`;
							arrowPts = `${retX.toFixed(1)},${lnk.returnY.toFixed(1)} ${(retX - 2.5).toFixed(1)},${(lnk.returnY + 4.5).toFixed(1)} ${(retX + 2.5).toFixed(1)},${(lnk.returnY + 4.5).toFixed(1)}`;
						}
					}
					const hovRootId = hovIntentId ? resolveIntentRootId(hovIntentId, intentHierarchyState) : "";
					const flowEls = (Array.isArray(lnk.intentFlows) ? lnk.intentFlows.slice(0, 2) : []).map((fl, fIdx) => {
						const isInherited = fl.mode === "inherited";
						const isSubIntent = fl.mode === "sub-intent";
						const bandRootId = resolveIntentRootId(fl.parentIntentId || fl.intentId, intentHierarchyState);
						const bandColor = getIntentBandColor(fl.parentIntentId || fl.intentId, intentHierarchyState, dark, intentRootColorMap);
						const flowMatch = Boolean(hovIntentId && (hovIntentId === fl.intentId || hovIntentId === fl.parentIntentId || hovRootId && hovRootId === bandRootId));
						const flowOpacity = flowMatch ? 1 : Boolean(hovIntentId && !flowMatch) ? .2 : isInherited ? .46 : isBright ? .94 : .8;
						const bandThickness = flowMatch ? 3.2 : isInherited ? 2.1 : 2.6;
						const modeLabel = fl.mode === "same" ? "同意图委派" : fl.mode === "sub-intent" ? "拆分子意图" : fl.mode === "inherited" ? "继承自父意图" : "独立意图";
						if (isTB) {
							const flowX = (lnk.childBaseRightX ?? lnk.toX + UNIFORM_BAR_HEIGHT) + 3 + fIdx * 4.2;
							const yStart = lnk.childStartY ?? lnk.toY;
							const yEnd = Math.max(yStart + 10, lnk.childEndY ?? lnk.childTailY);
							return (0, react.createElement)("g", {
								key: `ih::${lnk.childSessionId}::${fl.intentId}::${fIdx}`,
								className: "nt-intent-handoff-hit",
								"data-intent-handoff": fl.intentId,
								"data-intent-handoff-mode": fl.mode,
								"data-intent-handoff-child": lnk.childSessionId,
								"data-intent-root-id": bandRootId,
								"data-intent-color": bandColor,
								pointerEvents: "auto",
								onMouseEnter: (e) => {
									const rect = canvasRectRef.current;
									const hasPtr = e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && rect && rect.width > 0;
									setHoveredIntentChapter({
										nodeId: fl.intentId,
										sessionId: lnk.childSessionId,
										title: `${fl.title}（${modeLabel}）`,
										status: fl.status,
										cx: flowX,
										cy: (yStart + yEnd) / 2,
										...hasPtr ? {
											tipX: e.clientX - rect.left,
											tipY: e.clientY - rect.top
										} : {}
									});
								},
								onMouseLeave: () => setHoveredIntentChapter((cur) => cur?.nodeId === fl.intentId && cur?.sessionId === lnk.childSessionId ? null : cur),
								onClick: (e) => {
									e.stopPropagation();
									dispatchFocusIntentNode(fl.intentId);
								}
							}, (0, react.createElement)("rect", {
								x: flowX - 4,
								y: yStart - 2,
								width: 8,
								height: yEnd - yStart + 4,
								fill: "transparent",
								stroke: "none"
							}), (0, react.createElement)("rect", {
								x: flowX - bandThickness / 2,
								y: yStart,
								width: bandThickness,
								height: Math.max(8, yEnd - yStart),
								rx: bandThickness / 2,
								fill: bandColor,
								opacity: flowOpacity,
								pointerEvents: "none"
							}), isSubIntent && (0, react.createElement)("circle", {
								cx: flowX,
								cy: yStart + 2,
								r: 2.2,
								fill: "var(--nt-bg)",
								stroke: bandColor,
								strokeWidth: 1.3,
								opacity: flowOpacity,
								pointerEvents: "none"
							}), fl.isCompleted && (0, react.createElement)("circle", {
								cx: flowX,
								cy: yEnd,
								r: 2.3,
								fill: returnColor,
								stroke: "var(--nt-bg)",
								strokeWidth: .7,
								pointerEvents: "none"
							}));
						}
						const flowY = (lnk.childBaseBottomY ?? lnk.toY + UNIFORM_BAR_HEIGHT) + 3 + fIdx * 4.2;
						const xStart = lnk.childStartX ?? lnk.toX;
						const xEnd = Math.max(xStart + 10, lnk.childEndX ?? lnk.childTailX);
						return (0, react.createElement)("g", {
							key: `ih::${lnk.childSessionId}::${fl.intentId}::${fIdx}`,
							className: "nt-intent-handoff-hit",
							"data-intent-handoff": fl.intentId,
							"data-intent-handoff-mode": fl.mode,
							"data-intent-handoff-child": lnk.childSessionId,
							"data-intent-root-id": bandRootId,
							"data-intent-color": bandColor,
							pointerEvents: "auto",
							onMouseEnter: (e) => {
								const rect = canvasRectRef.current;
								const hasPtr = e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && rect && rect.width > 0;
								setHoveredIntentChapter({
									nodeId: fl.intentId,
									sessionId: lnk.childSessionId,
									title: `${fl.title}（${modeLabel}）`,
									status: fl.status,
									cx: (xStart + xEnd) / 2,
									cy: flowY,
									...hasPtr ? {
										tipX: e.clientX - rect.left,
										tipY: e.clientY - rect.top
									} : {}
								});
							},
							onMouseLeave: () => setHoveredIntentChapter((cur) => cur?.nodeId === fl.intentId && cur?.sessionId === lnk.childSessionId ? null : cur),
							onClick: (e) => {
								e.stopPropagation();
								dispatchFocusIntentNode(fl.intentId);
							}
						}, (0, react.createElement)("rect", {
							x: xStart - 2,
							y: flowY - 4,
							width: xEnd - xStart + 4,
							height: 8,
							fill: "transparent",
							stroke: "none"
						}), (0, react.createElement)("rect", {
							x: xStart,
							y: flowY - bandThickness / 2,
							width: Math.max(8, xEnd - xStart),
							height: bandThickness,
							rx: bandThickness / 2,
							fill: bandColor,
							opacity: flowOpacity,
							pointerEvents: "none"
						}), isSubIntent && (0, react.createElement)("circle", {
							cx: xStart + 2,
							cy: flowY,
							r: 2.2,
							fill: "var(--nt-bg)",
							stroke: bandColor,
							strokeWidth: 1.3,
							opacity: flowOpacity,
							pointerEvents: "none"
						}), fl.isCompleted && (0, react.createElement)("circle", {
							cx: xEnd,
							cy: flowY,
							r: 2.3,
							fill: returnColor,
							stroke: "var(--nt-bg)",
							strokeWidth: .7,
							pointerEvents: "none"
						}));
					});
					return (0, react.createElement)("g", {
						key: lnk.id,
						"data-mounted-link": lnk.childSessionId,
						"data-mounted-kind": lnk.kind,
						"data-mounted-orthogonal": "1",
						"data-mounted-has-return": lnk.hasReturn ? "1" : "0",
						opacity: isBright ? .96 : isMuted ? .18 : .62
					}, (0, react.createElement)("path", {
						d: spawnD,
						fill: "none",
						stroke: spawnColor,
						strokeWidth: isBright ? 1.7 : 1.1,
						strokeLinejoin: "round",
						strokeDasharray: lnk.kind === "fork" ? void 0 : "3 2.2"
					}), (0, react.createElement)("circle", {
						cx: lnk.fromX,
						cy: lnk.fromY,
						r: isBright ? 2.5 : 1.9,
						fill: spawnColor
					}), returnD && (0, react.createElement)("path", {
						d: returnD,
						fill: "none",
						stroke: returnColor,
						strokeWidth: isBright ? 1.6 : 1.05,
						strokeLinejoin: "round",
						"data-mounted-return-arc": lnk.childSessionId
					}), arrowPts && (0, react.createElement)("polygon", {
						points: arrowPts,
						fill: returnColor
					}), flowEls);
				}), (scene.mountedCommLinks || []).map((cm) => {
					const isBright = focusedSid === cm.fromSessionId || focusedSid === cm.toSessionId;
					const commColor = cm.kind === "peer" ? dark ? "#2dd4bf" : "#0d9488" : dark ? "#c084fc" : "#9333ea";
					const strokeW = isBright ? 1.8 : 1.3;
					const opac = isBright ? .96 : hovIntentId ? .16 : .82;
					if (cm.kind === "parent-child") {
						const tipX = cm.x2;
						const tipY = cm.y2;
						const srcX = cm.x1;
						const srcY = cm.y1;
						let d;
						let arrowPts;
						if (isTB) {
							const pointsLeft = srcX > tipX;
							const stemEndX = pointsLeft ? tipX + 3.2 : tipX - 3.2;
							if (Math.abs(srcY - tipY) <= 1.5) d = `M ${srcX.toFixed(1)} ${tipY.toFixed(1)} L ${stemEndX.toFixed(1)} ${tipY.toFixed(1)}`;
							else {
								const midX = (srcX + tipX) / 2;
								d = `M ${srcX.toFixed(1)} ${srcY.toFixed(1)} L ${midX.toFixed(1)} ${srcY.toFixed(1)} L ${midX.toFixed(1)} ${tipY.toFixed(1)} L ${stemEndX.toFixed(1)} ${tipY.toFixed(1)}`;
							}
							arrowPts = pointsLeft ? `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(tipX + 4.2).toFixed(1)},${(tipY - 2.3).toFixed(1)} ${(tipX + 4.2).toFixed(1)},${(tipY + 2.3).toFixed(1)}` : `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(tipX - 4.2).toFixed(1)},${(tipY - 2.3).toFixed(1)} ${(tipX - 4.2).toFixed(1)},${(tipY + 2.3).toFixed(1)}`;
						} else {
							const pointsUp = srcY > tipY;
							const stemEndY = pointsUp ? tipY + 3.2 : tipY - 3.2;
							if (Math.abs(srcX - tipX) <= 1.5) d = `M ${tipX.toFixed(1)} ${srcY.toFixed(1)} L ${tipX.toFixed(1)} ${stemEndY.toFixed(1)}`;
							else {
								const midY = (srcY + tipY) / 2;
								d = `M ${srcX.toFixed(1)} ${srcY.toFixed(1)} L ${srcX.toFixed(1)} ${midY.toFixed(1)} L ${tipX.toFixed(1)} ${midY.toFixed(1)} L ${tipX.toFixed(1)} ${stemEndY.toFixed(1)}`;
							}
							arrowPts = pointsUp ? `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(tipX - 2.3).toFixed(1)},${(tipY + 4.2).toFixed(1)} ${(tipX + 2.3).toFixed(1)},${(tipY + 4.2).toFixed(1)}` : `${tipX.toFixed(1)},${tipY.toFixed(1)} ${(tipX - 2.3).toFixed(1)},${(tipY - 4.2).toFixed(1)} ${(tipX + 2.3).toFixed(1)},${(tipY - 4.2).toFixed(1)}`;
						}
						return (0, react.createElement)("g", {
							key: cm.id,
							opacity: opac,
							"data-mounted-comm-arc": cm.id,
							"data-comm-flow": cm.flowDirection || "out",
							"data-comm-barrier": "1"
						}, (0, react.createElement)("path", {
							d,
							fill: "none",
							stroke: commColor,
							strokeWidth: isBright ? 1.6 : 1.05,
							strokeLinejoin: "round",
							strokeLinecap: "round",
							strokeDasharray: cm.flowDirection === "out" ? "3 2.2" : void 0
						}), (0, react.createElement)("polygon", {
							points: arrowPts,
							fill: commColor
						}));
					}
					const markerId = `nt-mounted-comm-arrow-peer-${svgGradInstanceRef.current}`;
					const bend = 14;
					const cx = (cm.x1 + cm.x2) / 2 + (isTB ? bend : 0);
					const cy = (cm.y1 + cm.y2) / 2 + (isTB ? 0 : bend);
					const d = `M ${cm.x1.toFixed(1)} ${cm.y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${cm.x2.toFixed(1)} ${cm.y2.toFixed(1)}`;
					return (0, react.createElement)("path", {
						key: cm.id,
						d,
						fill: "none",
						stroke: commColor,
						strokeWidth: strokeW,
						strokeDasharray: "2.5 2",
						strokeLinecap: "round",
						markerEnd: `url(#${markerId})`,
						opacity: opac,
						"data-mounted-comm-arc": cm.id,
						"data-comm-flow": cm.flowDirection || "out"
					});
				}));
			})(), intentChapterOverlays.bands.length > 0 && (() => {
				const hovSessionNode = hoveredId ? layout.byId.get(hoveredId) : null;
				const hovSubIntentIds = new Set(hovSessionNode?.kind === "session" ? (Array.isArray(hovSessionNode.intentTags) ? hovSessionNode.intentTags : intentLinksState[hovSessionNode.id] || []).map((t) => t?.nodeId).filter(Boolean) : []);
				const childBandsBySession = /* @__PURE__ */ new Map();
				const bandBySessionAndNode = /* @__PURE__ */ new Map();
				for (const b of intentChapterOverlays.bands) {
					if (!b || !b.sessionId || !b.nodeId) continue;
					bandBySessionAndNode.set(`${b.sessionId}::${b.nodeId}`, b);
					if (!childBandsBySession.has(b.sessionId)) childBandsBySession.set(b.sessionId, []);
					childBandsBySession.get(b.sessionId).push(b);
				}
				const handoffAnchorsByKey = /* @__PURE__ */ new Map();
				const addHandoffAnchor = (parentSid, intentId, coord) => {
					if (!parentSid || !intentId || !Number.isFinite(coord)) return;
					const k = `${parentSid}::${intentId}`;
					if (!handoffAnchorsByKey.has(k)) handoffAnchorsByKey.set(k, []);
					handoffAnchorsByKey.get(k).push(coord);
				};
				const chapterHandoffConnectors = [];
				const seenConnKey = /* @__PURE__ */ new Set();
				for (const lnk of layout.mountedSubagentLinks || []) {
					if (!lnk || !lnk.parentSessionId) continue;
					const anchorCoord = layoutDir === "tb" ? lnk.fromY : lnk.fromX;
					if (!Number.isFinite(anchorCoord)) continue;
					for (const fl of lnk.intentFlows || []) {
						if (!fl || fl.mode === "independent") continue;
						addHandoffAnchor(lnk.parentSessionId, fl.parentIntentId || fl.intentId, anchorCoord);
					}
					const childBands = childBandsBySession.get(lnk.childSessionId) || [];
					for (const cb of childBands) {
						const cid = String(cb.nodeId);
						addHandoffAnchor(lnk.parentSessionId, cid, anchorCoord);
						const meta = intentHierarchyState?.nodesById?.[cid] || null;
						const pIntentId = meta?.parentId ? String(meta.parentId) : null;
						if (pIntentId) addHandoffAnchor(lnk.parentSessionId, pIntentId, anchorCoord);
						const rootId = intentHierarchyState?.nodeToRootId?.[cid] ? String(intentHierarchyState.nodeToRootId[cid]) : null;
						if (rootId) addHandoffAnchor(lnk.parentSessionId, rootId, anchorCoord);
						const pb = bandBySessionAndNode.get(`${lnk.parentSessionId}::${cid}`) || (pIntentId ? bandBySessionAndNode.get(`${lnk.parentSessionId}::${pIntentId}`) : null) || (rootId ? bandBySessionAndNode.get(`${lnk.parentSessionId}::${rootId}`) : null);
						if (!pb) continue;
						const pbStart = layoutDir === "tb" ? pb.y : pb.x;
						const pbEnd = layoutDir === "tb" ? pb.endY : pb.endX;
						if (anchorCoord < pbStart - 14 || anchorCoord > pbEnd + 14) continue;
						const cKey = `${lnk.parentSessionId}::${lnk.childSessionId}::${cid}`;
						if (seenConnKey.has(cKey)) continue;
						seenConnKey.add(cKey);
						chapterHandoffConnectors.push({
							key: cKey,
							parentBand: pb,
							childBand: cb,
							childSessionId: lnk.childSessionId,
							anchorCoord
						});
					}
				}
				const hoveredChapterRootId = hoveredIntentChapter?.nodeId ? resolveIntentRootId(hoveredIntentChapter.nodeId, intentHierarchyState) : "";
				return (0, react.createElement)("g", {
					className: "nt-layer-intent-chapters",
					"data-nt-intent-chapters": "1"
				}, chapterHandoffConnectors.map((conn) => {
					const isTB = layoutDir === "tb";
					const { parentBand: pb, childBand: cb, anchorCoord } = conn;
					const connRootId = resolveIntentRootId(cb.nodeId, intentHierarchyState);
					if (!(hoveredIntentChapter?.nodeId === cb.nodeId || hoveredIntentChapter?.nodeId === pb.nodeId || hoveredChapterRootId && hoveredChapterRootId === connRootId || hovSubIntentIds.has(cb.nodeId) || hovSubIntentIds.has(pb.nodeId) || hoveredId === conn.childSessionId || (Array.isArray(selectedIds) ? selectedIds.includes(conn.childSessionId) : Boolean(selectedIds?.has?.(conn.childSessionId))))) return null;
					const connColor = getIntentBandColor(cb.nodeId, intentHierarchyState, dark, intentRootColorMap);
					const d = isTB ? `M ${pb.x.toFixed(1)} ${anchorCoord.toFixed(1)} L ${cb.x.toFixed(1)} ${anchorCoord.toFixed(1)} L ${cb.x.toFixed(1)} ${(cb.y + (cb.y <= anchorCoord + 2 ? 1.3 : 0)).toFixed(1)}` : `M ${anchorCoord.toFixed(1)} ${pb.y.toFixed(1)} L ${anchorCoord.toFixed(1)} ${cb.y.toFixed(1)} L ${(cb.x + (cb.x <= anchorCoord + 2 ? 1.3 : 0)).toFixed(1)} ${cb.y.toFixed(1)}`;
					return (0, react.createElement)("path", {
						key: `ic-handoff::${conn.key}`,
						d,
						fill: "none",
						stroke: connColor,
						strokeWidth: 1.6,
						strokeLinecap: "round",
						strokeLinejoin: "round",
						opacity: .55,
						"data-intent-chapter-handoff": cb.nodeId,
						"data-intent-handoff-parent": pb.nodeId,
						"data-intent-handoff-child": conn.childSessionId,
						pointerEvents: "none"
					});
				}), intentChapterOverlays.bands.map((band) => {
					const isTB = layoutDir === "tb";
					const bandRootId = resolveIntentRootId(band.nodeId, intentHierarchyState);
					const bandColor = getIntentBandColor(band.nodeId, intentHierarchyState, dark, intentRootColorMap);
					const isHov = hoveredIntentChapter?.nodeId === band.nodeId && hoveredIntentChapter?.sessionId === band.sessionId || hoveredChapterRootId && hoveredChapterRootId === bandRootId || hovSubIntentIds.has(band.nodeId);
					const isDimmed = Boolean(hoveredChapterRootId && !isHov);
					const endCapColor = dark ? "#4ade80" : "#16a34a";
					const hAnchors = handoffAnchorsByKey.get(`${band.sessionId}::${band.nodeId}`) || null;
					let matchedHandoffCoord = null;
					if (hAnchors && hAnchors.length > 0) {
						const bandEnd = isTB ? band.endY : band.endX;
						for (const hc of hAnchors) if (Math.abs(bandEnd - hc) <= 14) {
							matchedHandoffCoord = hc;
							break;
						}
					}
					const effectiveHasEndCap = Boolean(band.hasEndCap && matchedHandoffCoord == null);
					const effW = !isTB && matchedHandoffCoord != null ? Math.max(4, matchedHandoffCoord - band.x) : band.w;
					const effH = isTB && matchedHandoffCoord != null ? Math.max(4, matchedHandoffCoord - band.y) : band.h;
					const thickness = isHov ? 3.2 : 2.6;
					const visX = isTB ? band.x - thickness / 2 : band.x;
					const visY = isTB ? band.y : band.y - thickness / 2;
					const visW = isTB ? thickness : effW;
					const visH = isTB ? effH : thickness;
					const updateHoverFromEvent = (e) => {
						const rect = canvasRectRef.current;
						const hasPtr = e && Number.isFinite(e.clientX) && Number.isFinite(e.clientY) && (e.clientX !== 0 || e.clientY !== 0) && rect && rect.width > 0;
						setHoveredIntentChapter(hasPtr ? {
							...band,
							tipX: e.clientX - rect.left,
							tipY: e.clientY - rect.top
						} : band);
					};
					return (0, react.createElement)("g", {
						key: `ic-band::${band.sessionId}::${band.nodeId}`,
						className: "nt-intent-chapter-hit",
						"data-intent-chapter-band": band.nodeId,
						"data-intent-session-id": band.sessionId,
						"data-intent-root-id": bandRootId,
						"data-intent-color": bandColor,
						"data-intent-status": band.status,
						"data-intent-completed": band.isCompleted ? "1" : "0",
						"data-intent-has-endcap": effectiveHasEndCap ? "1" : "0",
						"data-intent-handoff-clipped": matchedHandoffCoord != null ? "1" : "0",
						"data-intent-open-tail": band.openTail ? "1" : "0",
						"data-intent-lane": String(band.lane),
						onMouseDown: (e) => e.stopPropagation(),
						onMouseEnter: updateHoverFromEvent,
						onMouseMove: updateHoverFromEvent,
						onMouseLeave: () => setHoveredIntentChapter((cur) => cur?.nodeId === band.nodeId && cur?.sessionId === band.sessionId ? null : cur),
						onClick: (e) => {
							e.stopPropagation();
							dispatchFocusIntentNode(band.nodeId);
						}
					}, (0, react.createElement)("rect", {
						x: isTB ? visX - 4.5 : visX - 2,
						y: isTB ? visY - 2 : visY - 4.5,
						width: isTB ? visW + 9 : visW + (effectiveHasEndCap ? 8 : 4),
						height: isTB ? visH + (effectiveHasEndCap ? 8 : 4) : visH + 9,
						fill: "transparent",
						stroke: "none"
					}), (0, react.createElement)("rect", {
						x: visX,
						y: visY,
						width: visW,
						height: visH,
						rx: thickness / 2,
						fill: bandColor,
						opacity: isHov ? 1 : isDimmed ? .22 : .84,
						pointerEvents: "none"
					}), effectiveHasEndCap && (0, react.createElement)("circle", {
						cx: band.endX,
						cy: band.endY,
						r: isHov ? 3.2 : 2.6,
						fill: endCapColor,
						stroke: "var(--nt-bg)",
						strokeWidth: .9,
						opacity: isHov ? 1 : isDimmed ? .25 : .92,
						"data-intent-chapter-endcap": band.nodeId,
						pointerEvents: "none"
					}));
				}));
			})(), spotlightValBarLayer, (() => {
				const isTB = layoutDir === "tb";
				const selectionEnvelopes = selectionAnalysis.mode === "context" ? computeMergedSelectionEnvelopes(selectedIds, layout, resolveFocusBoxForId, layoutDir, itemGap) : [];
				const canvasHoverBox = hoveredId ? resolveFocusBoxForId(hoveredId) : null;
				hoverFocusBoxRef.current = canvasHoverBox || null;
				const syncedPtr = !canvasHoverBox ? syncedViewportOverlay?.pointer : null;
				if (!canvasHoverBox && !syncedPtr && selectionEnvelopes.length === 0) return null;
				let ptrTarget = null;
				let ptrFrac = .5;
				let ptrSource = "reading";
				if (canvasHoverBox) {
					ptrTarget = canvasHoverBox;
					ptrSource = "canvas";
					const curHoverWorld = canvasHoverWorldRef.current;
					if (curHoverWorld) {
						const start = isTB ? canvasHoverBox.top : canvasHoverBox.left;
						const span = isTB ? canvasHoverBox.h : canvasHoverBox.w;
						const worldCoord = isTB ? curHoverWorld.y : curHoverWorld.x;
						ptrFrac = span > 0 ? Math.max(0, Math.min(1, (worldCoord - start) / span)) : .5;
					}
				} else if (syncedPtr) {
					ptrTarget = syncedPtr;
					ptrFrac = syncedPtr.bandFrac;
					ptrSource = syncedPtr.source || "chat";
				}
				return (0, react.createElement)("g", {
					className: "nt-layer-focus-overlay",
					pointerEvents: "none"
				}, selectionEnvelopes.map((env) => (0, react.createElement)("rect", {
					key: env.key,
					"data-selection-frame": "1",
					"data-selection-run-count": String(env.count),
					"data-selected-node-ids": env.ids.join(","),
					...env.count === 1 ? { "data-selected-node-id": env.ids[0] } : {},
					x: env.left - 1.4,
					y: env.top - 1.4,
					width: env.w + 2.8,
					height: env.h + 2.8,
					rx: env.count > 1 ? 3.2 : 1.8,
					fill: dark ? "rgba(248, 250, 252, 0.08)" : "rgba(24, 24, 27, 0.06)",
					stroke: "var(--nt-tick-hover)",
					strokeWidth: 1.8
				})), canvasHoverBox && (0, react.createElement)("rect", {
					key: `hover-frame::${canvasHoverBox.id}`,
					"data-hover-frame": "1",
					"data-hover-source": "canvas",
					"data-focus-target-id": canvasHoverBox.id,
					x: canvasHoverBox.left - .9,
					y: canvasHoverBox.top - .9,
					width: canvasHoverBox.w + 1.8,
					height: canvasHoverBox.h + 1.8,
					rx: 1.8,
					fill: "none",
					stroke: "var(--nt-tick-hover)",
					strokeWidth: 1.8
				}), ptrTarget && buildViewportPointer(ptrTarget.left, ptrTarget.top, ptrTarget.w, ptrTarget.h, isTB, ptrFrac, ptrSource, ptrTarget.nodeId || ptrTarget.id || readingAnchorNodeId || null));
			})()), scene.cards.map(renderHtmlNodeCard), hoverLineageOverlay && (0, react.createElement)("svg", {
				className: "dsh-nt-lineage-overlay",
				"data-nt-lineage-overlay": hoverLineageOverlay.hoveredSessionId,
				"data-lineage-locked": hoverLineageOverlay.locked ? "1" : "0"
			}, (0, react.createElement)("defs", null, (0, react.createElement)("marker", {
				id: `nt-comm-arrow-${svgGradInstanceRef.current}`,
				viewBox: "0 0 8 8",
				refX: 6.5,
				refY: 4,
				markerWidth: 6,
				markerHeight: 6,
				orient: "auto-start-reverse"
			}, (0, react.createElement)("path", {
				d: "M 0 1 L 7 4 L 0 7 z",
				fill: dark ? "#c084fc" : "#9333ea"
			}))), hoverLineageOverlay.lineageConnector && (() => {
				const lc = hoverLineageOverlay.lineageConnector;
				const isForkLine = lc.kind === "fork";
				const strokeColor = isForkLine ? dark ? "#60a5fa" : "#2563eb" : dark ? "#fbbf24" : "#d97706";
				return (0, react.createElement)("g", {
					key: "lineage-conn",
					"data-lineage-kind": lc.kind,
					"data-lineage-anchor-type": lc.anchorType,
					"data-lineage-placement-id": lc.placementId || void 0
				}, (0, react.createElement)("path", {
					d: lc.pathD,
					fill: "none",
					stroke: strokeColor,
					strokeWidth: isForkLine ? 2.1 : 1.75,
					strokeDasharray: isForkLine ? void 0 : "4.5 3",
					strokeLinecap: "round",
					strokeLinejoin: "round",
					opacity: hoverLineageOverlay.locked ? .96 : .9
				}), (0, react.createElement)("circle", {
					cx: lc.fromX,
					cy: lc.fromY,
					r: 4.6,
					fill: strokeColor,
					opacity: .24
				}), (0, react.createElement)("circle", {
					cx: lc.fromX,
					cy: lc.fromY,
					r: 2.6,
					fill: strokeColor,
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1
				}));
			})()), hoverLineageOverlay?.lineageConnector && (() => {
				const lc = hoverLineageOverlay.lineageConnector;
				return (0, react.createElement)("button", {
					key: `lineage-anchor::${lc.parentSessionId}::${lc.placementId || "capsule"}`,
					type: "button",
					className: "nt-lineage-anchor-btn" + (lc.kind === "fork" ? " fork" : ""),
					"data-lineage-anchor": lc.kind,
					"data-lineage-target-session": lc.parentSessionId,
					"data-lineage-target-placement": lc.placementId || "",
					style: {
						left: lc.fromX,
						top: lc.fromY
					},
					title: `${lc.kind === "fork" ? "分叉点" : "派生点"} · ${lc.anchorTitle}（点击跳转）`,
					onMouseDown: (e) => e.stopPropagation(),
					onMouseEnter: () => {
						if (hoverLeaveGraceRef.current) {
							clearTimeout(hoverLeaveGraceRef.current);
							hoverLeaveGraceRef.current = null;
						}
						if (!hoverLineageOverlay.locked) setPortalHoverSessionId(hoverLineageOverlay.hoveredSessionId);
						setHoveredAnchorInfo({
							x: lc.fromX,
							y: lc.fromY,
							title: lc.anchorTitle,
							kind: lc.anchorKind,
							tag: `${lc.kind === "fork" ? "分叉点" : "派生点"}${lc.stepTag ? ` · ${lc.stepTag}` : ""}`,
							timeMs: lc.anchorTimeMs,
							preview: lc.anchorPreview
						});
					},
					onMouseLeave: () => {
						setHoveredAnchorInfo(null);
						if (!hoverLineageOverlay.locked) handleSessionMouseLeave(hoverLineageOverlay.hoveredSessionId);
					},
					onClick: (e) => {
						e.stopPropagation();
						jumpToLineageAnchor({
							sessionId: lc.parentSessionId,
							placementId: lc.placementId,
							placement: lc.anchorPlacement,
							railPortal: lc.railPortal
						});
					}
				});
			})(), hoverLineageOverlay?.railPortal && (() => {
				const rp = hoverLineageOverlay.railPortal;
				return (0, react.createElement)("button", {
					key: rp.id,
					type: "button",
					className: "nt-edge-portal-chip" + (rp.kind === "spawn" ? " spawn" : ""),
					"data-edge-portal": "rail",
					"data-portal-side": rp.side,
					"data-portal-group-key": rp.groupKey,
					style: {
						left: rp.x,
						top: rp.y
					},
					onMouseDown: (e) => e.stopPropagation(),
					onMouseEnter: () => {
						if (hoverLeaveGraceRef.current) {
							clearTimeout(hoverLeaveGraceRef.current);
							hoverLeaveGraceRef.current = null;
						}
						if (!hoverLineageOverlay.locked) setPortalHoverSessionId(hoverLineageOverlay.hoveredSessionId);
					},
					onMouseLeave: () => {
						if (!hoverLineageOverlay.locked) handleSessionMouseLeave(hoverLineageOverlay.hoveredSessionId);
					},
					onClick: (e) => {
						e.stopPropagation();
						jumpToLineageAnchor({
							sessionId: rp.parentSessionId,
							placementId: rp.targetPlacementId,
							placement: rp.targetPlacement,
							railPortal: rp
						});
					},
					title: "点击展开父轨并跳转到该派生/分叉节点"
				}, rp.label);
			})(), reverseSpawnOverlay && (0, react.createElement)("svg", {
				className: "dsh-nt-lineage-overlay",
				"data-nt-reverse-spawn-overlay": reverseSpawnOverlay.focusNodeId,
				"data-reverse-spawn-locked": reverseSpawnOverlay.locked ? "1" : "0"
			}, reverseSpawnOverlay.targets.map((t) => {
				const strokeColor = t.kind === "fork" ? dark ? "#60a5fa" : "#2563eb" : dark ? "#fbbf24" : "#d97706";
				return (0, react.createElement)("g", {
					key: `rev-spawn::${t.childSessionId}`,
					"data-reverse-spawn-edge": t.childSessionId,
					"data-reverse-spawn-target-type": t.targetType
				}, (0, react.createElement)("path", {
					d: t.pathD,
					fill: "none",
					stroke: strokeColor,
					strokeWidth: 1.9,
					strokeDasharray: t.kind === "fork" ? void 0 : "4.5 3",
					strokeLinecap: "round",
					strokeLinejoin: "round",
					opacity: reverseSpawnOverlay.locked ? .96 : .9
				}), (0, react.createElement)("circle", {
					cx: reverseSpawnOverlay.fromX,
					cy: reverseSpawnOverlay.fromY,
					r: 3.2,
					fill: strokeColor,
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1
				}), (0, react.createElement)("circle", {
					cx: t.toX,
					cy: t.toY,
					r: 4.5,
					fill: strokeColor,
					opacity: .25
				}), (0, react.createElement)("circle", {
					cx: t.toX,
					cy: t.toY,
					r: 2.8,
					fill: strokeColor,
					stroke: "var(--nt-bg)",
					strokeWidth: 1.1
				}));
			})), reverseSpawnOverlay && reverseSpawnOverlay.targets.map((t) => (0, react.createElement)("button", {
				key: `rev-spawn-chip::${t.childSessionId}`,
				type: "button",
				className: "nt-reverse-spawn-chip",
				"data-reverse-spawn-target": t.childSessionId,
				"data-reverse-spawn-target-type": t.targetType,
				style: {
					left: t.targetType === "collapsed-badge" || t.targetType === "window-anchor" ? t.toX + 12 : t.toX,
					top: t.targetType === "collapsed-badge" || t.targetType === "window-anchor" ? t.toY - 12 : t.toY - 14
				},
				title: `点击打开子代理 ${t.childTitle}`,
				onMouseDown: (e) => e.stopPropagation(),
				onClick: (e) => {
					e.stopPropagation();
					handleOpenSpawnedSubagent(t);
				}
			}, `↗ ${t.childTitle}`)), (layout.expandedRailBadges || []).map((badge) => {
				const anchor = layout.byId.get(badge.anchorNodeId);
				if (!anchor) return null;
				const isTB = badge.direction === "tb";
				const posStyle = isTB ? {
					left: (anchor.railX ?? anchor.x) - 18,
					top: anchor.y - (anchor.h || 0) / 2
				} : {
					left: anchor.x - (anchor.w || 0) / 2,
					top: (anchor.railY ?? anchor.y) + 18
				};
				const cullMinX = isTB ? posStyle.left - 112 : posStyle.left - 12;
				const cullMaxX = isTB ? posStyle.left + 12 : posStyle.left + 112;
				if (!sceneIntersects(sceneView, cullMinX, posStyle.top - 12, cullMaxX, posStyle.top + 24)) return null;
				return (0, react.createElement)("button", {
					key: `collapse::${badge.groupKey}`,
					type: "button",
					className: "nt-rail-collapse-pill" + (isTB ? " tb" : ""),
					style: posStyle,
					title: "收起窗口",
					onMouseDown: (e) => e.stopPropagation(),
					onClick: (e) => {
						e.stopPropagation();
						toggleVirtualWindowExpandAll(badge.groupKey);
					}
				}, `− 收起 (${badge.totalCount})`);
			})), renderAnchorBubble(), renderIntentChapterTooltip(), renderHoverTooltip(), renderDetailCard(), renderSelectionDock(), (() => {
				const combinedPortals = [...hoverLineageOverlay?.viewportPortals || [], ...reverseSpawnOverlay?.viewportPortals || []];
				if (combinedPortals.length === 0) return null;
				return combinedPortals.map((vp, idx) => {
					const style = {};
					if (vp.edge === "top") {
						style.top = 10 + idx * 28;
						style.left = vp.screenX != null ? vp.screenX : "50%";
						style.transform = "translateX(-50%)";
					} else if (vp.edge === "bottom") {
						style.bottom = 44 + idx * 28;
						style.left = vp.screenX != null ? vp.screenX : "50%";
						style.transform = "translateX(-50%)";
					} else if (vp.edge === "left") {
						style.left = 10;
						style.top = 48 + idx * 28;
					} else {
						style.right = 10;
						style.top = 48 + idx * 28;
					}
					return (0, react.createElement)("button", {
						key: vp.id,
						type: "button",
						className: "nt-vp-portal-pill",
						"data-edge-portal": "viewport",
						"data-portal-edge": vp.edge,
						"data-portal-target-session": vp.targetSessionId,
						style,
						onMouseDown: (e) => e.stopPropagation(),
						onMouseEnter: () => {
							if (hoverLeaveGraceRef.current) {
								clearTimeout(hoverLeaveGraceRef.current);
								hoverLeaveGraceRef.current = null;
							}
							if (hoverLineageOverlay?.hoveredSessionId) setPortalHoverSessionId(hoverLineageOverlay.hoveredSessionId);
						},
						onMouseLeave: () => {
							if (hoverLineageOverlay?.hoveredSessionId) handleSessionMouseLeave(hoverLineageOverlay.hoveredSessionId);
						},
						onClick: (e) => {
							e.stopPropagation();
							if (vp.relation === "spawn-child") openSession(vp.targetSessionId);
							else setSelectedId(vp.targetSessionId);
							if (vp.node) flyToNode(vp.node, 1);
						},
						title: vp.relation === "spawn-child" ? "点击打开并定位该子代理会话" : "点击平滑跳转至该会话"
					}, vp.label);
				});
			})(), (0, react.createElement)("div", { className: "nt-legend" }, (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-rail-solid)",
					width: 14,
					height: 1.5,
					borderRadius: 1
				}
			}), "入模"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-user-fill)",
					width: 8,
					height: 11,
					borderRadius: 0
				}
			}), "用户"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-assistant-fill)",
					width: 6,
					height: 11,
					borderRadius: 0
				}
			}), "助手"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-other-fill)",
					width: 3.5,
					height: 11,
					borderRadius: 0
				}
			}), "其它"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-gold-block-bg)",
					width: 5,
					height: 11,
					borderRadius: 0
				}
			}), "折叠"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					background: "var(--nt-comp-bg)",
					width: 5,
					height: 11,
					borderRadius: 0
				}
			}), "Σ 压缩"), (0, react.createElement)("span", { className: "nt-legend-item" }, (0, react.createElement)("span", {
				className: "nt-legend-swatch",
				style: {
					border: "1px dashed var(--nt-omitted-stroke)",
					width: 5,
					height: 11,
					boxSizing: "border-box",
					borderRadius: 0
				}
			}), "省略"), tokenHeightCfg.mode === "token" && (0, react.createElement)("span", {
				className: "nt-legend-item",
				"data-nt-token-legend": "1"
			}, layoutDir === "tb" ? "右浅=tok" : "上浅=tok"), tokenHeightCfg.mode === "rate" && (0, react.createElement)("span", {
				className: "nt-legend-item",
				"data-nt-rate-legend": "1"
			}, layoutDir === "tb" ? "高=用时 · 右浅=tok/s" : "宽=用时 · 上浅=tok/s")), (0, react.createElement)("div", { className: "nt-controls" }, (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: () => zoomBy(.84),
				title: "缩小"
			}, "−"), (0, react.createElement)("span", { className: "nt-zoom-pct" }, `${Math.round(cam.zoom * 100)}%`), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: () => zoomBy(1.2),
				title: "放大"
			}, "+"), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: () => fitSmartOrAll(false, "smart"),
				title: "回到当前焦点起点"
			}, layoutDir === "lr" ? "⇤ 起点" : "⊤ 顶部"), (0, react.createElement)("button", {
				className: "nt-btn",
				onClick: () => fitSmartOrAll(false, "all"),
				title: "全览工作区全景"
			}, "⌖ 全览"), (0, react.createElement)("button", {
				type: "button",
				className: "nt-btn" + (autoFollow ? " active" : ""),
				"data-nt-auto-follow-toggle": "1",
				"aria-pressed": autoFollow ? "true" : "false",
				onClick: toggleAutoFollow,
				title: autoFollow ? "跟随主界面滚动（点击关闭）" : "跟随主界面滚动（点击开启）"
			}, "跟随"), (0, react.createElement)("button", {
				className: "nt-btn",
				disabled: !activeNode && !viewportBands.length,
				onClick: () => {
					if (activeNode) setSelectedId(activeNode.id);
					if (!focusViewportBands(true) && activeNode) flyToNode(activeNode, .95);
				},
				title: activeNode ? "定位当前视口 / 活跃会话" : "当前会话未加载"
			}, "🎯 当前"))));
		}
		function NodeTreeIcon({ size = 16, className } = {}) {
			return (0, react.createElement)("svg", {
				width: size,
				height: size,
				className,
				viewBox: "0 0 16 16",
				fill: "none",
				stroke: "currentColor",
				strokeWidth: 1.5,
				strokeLinecap: "round"
			}, (0, react.createElement)("circle", {
				cx: 3.5,
				cy: 4,
				r: 1.8,
				fill: "currentColor"
			}), (0, react.createElement)("path", { d: "M5.5 4 L13.5 4" }), (0, react.createElement)("path", { d: "M3.5 5.8 L3.5 12 L7.5 12" }), (0, react.createElement)("circle", {
				cx: 9.5,
				cy: 12,
				r: 1.6
			}));
		}
		function createRightSidebarTabBody(scope) {
			return function RightSidebarNodeTreeBody(props) {
				const { useTabInfo, sessionId, useSessions, useWorkspaces } = props || {};
				return (0, react.createElement)(NodeTreeApp, {
					ctx: scope,
					useTabInfo,
					sessionId,
					useSessions,
					useWorkspaces
				});
			};
		}
		function computeTooltipPosition({ boxLeft, boxRight, boxTop, boxBottom, canvasW = 800, canvasH = 520, tipW = 274, estTipH = 128, layoutDir = "lr", hasDetailDrawer = false, zoom = 1, isSession = false }) {
			const safeZoom = Math.max(.2, Number(zoom) || 1);
			const rightLimit = hasDetailDrawer && canvasW > 600 ? canvasW - 314 - tipW : canvasW - tipW - 12;
			const maxLeft = Math.max(12, rightLimit);
			const boxMidX = (boxLeft + boxRight) / 2;
			const boxMidY = (boxTop + boxBottom) / 2;
			const ptrClear = Math.max(26, Math.ceil(12 * safeZoom) + 14);
			if (layoutDir === "tb") {
				const rightCand = boxRight + 14;
				let left;
				let placement;
				if (rightCand <= rightLimit) {
					left = Math.max(12, rightCand);
					placement = "right";
				} else {
					const leftCand = boxLeft - ptrClear - tipW;
					left = Math.max(12, Math.min(maxLeft, leftCand));
					placement = "left";
				}
				const top = Math.max(12, Math.min(Math.max(12, canvasH - estTipH - 12), boxMidY - estTipH / 2));
				return {
					placement,
					style: {
						left: Math.round(left),
						top: Math.round(top)
					}
				};
			}
			const left = Math.max(12, Math.min(maxLeft, boxMidX - tipW / 2));
			const belowTop = boxBottom + (isSession ? 12 : ptrClear);
			if (belowTop + estTipH <= canvasH - 12 || boxTop - 14 < estTipH + 12) return {
				placement: "below",
				style: {
					left: Math.round(left),
					top: Math.round(Math.min(Math.max(12, canvasH - estTipH - 12), belowTop)),
					transform: "translateY(0)"
				}
			};
			const aboveTop = Math.max(estTipH + 12, boxTop - 14);
			return {
				placement: "above",
				style: {
					left: Math.round(left),
					top: Math.round(aboveTop),
					transform: "translateY(-100%)"
				}
			};
		}
		function RightSidebarNodeTreeTitle() {
			return (0, react.createElement)("span", { "data-sidebar-right-tab-title": "" }, "节点树");
		}
		const pluginExports = {
			inject: ["slots", "layout"],
			__testHelpers: {
				LAYOUT_CFG,
				UNIFORM_BAR_HEIGHT,
				ZERO_LINE_FLOOR_PX,
				RATE_ZERO_FLOOR_PX,
				RATE_UNKNOWN_HEIGHT_PX,
				RATE_MAX_HEIGHT_PX,
				isLlmGenerationKind,
				assignDistinctIntentRootColors,
				buildViewportGeometryKey,
				DEFAULT_LAYOUT_DIRECTION,
				TOKEN_HEIGHT_STORAGE_KEY,
				ITEM_GAP_STORAGE_KEY,
				AUTO_FOLLOW_STORAGE_KEY,
				DEFAULT_TOKEN_HEIGHT_CFG,
				DEFAULT_ITEM_GAP,
				ITEM_GAP_OPTIONS,
				DEFAULT_VIRTUAL_WINDOW_SIZE,
				DEFAULT_RAIL_WINDOW_SIZE,
				RUN_STACK_THRESHOLD,
				normalizeTokenHeightConfig,
				cycleVizMode,
				normalizeItemGap,
				normalizeTokenWidthConfig,
				tokenRibbonWidth,
				computeProportionalTokenSize,
				computeDurationWidth,
				computeRateHeight,
				computeRobustRateCeiling,
				derivePlacementTimingMap,
				fmtDuration,
				fmtRate,
				fmtTime,
				fmtTimeSec,
				formatTimingBadge,
				isPureStatusDurationText,
				isEmptyLiveStatusShell,
				mergeDomLiveTailPlacements,
				projectChatSnapshotPlacements,
				chatSnapshotPlacementsSignature,
				mergeChatSnapshotTailPlacements,
				subscribeSessionChatSnapshot,
				nodeDimensions,
				contextKindMeta,
				computeBranchMaterialization,
				computeTidyTreeLayout,
				computeVerticalTidyLayout: computeTidyTreeLayout,
				buildHorizontalBezierPath,
				buildVerticalBezierPath,
				buildBezierPath,
				checkLayoutNoOverlap,
				computeLineageSet,
				deriveClustersFromGraph,
				releaseChatRailOffsets,
				shouldFollowChat,
				projectionRevision,
				queryViewportChatElements,
				inferDomElementKind,
				isAuxiliaryDomElement,
				scanLiveChatDomPlacements,
				resolveViewportMatchedNodeId,
				resolveViewportVisibleNodeIds,
				extractChatElementDescriptor,
				resolveChildInsideExpandedContainerGap,
				findDeepestChatDescriptorFromTarget,
				computeViewportHighlightBands,
				computeViewportFollowCameraTarget,
				computeFocusSessionCameraTarget,
				planSameWorkspaceSessionReveal,
				readBoundedElementText,
				findChatDomTargetForPlacement,
				isFrozenToggleButton,
				findContainerToggleButton,
				readChatContainerExpanded,
				setChatContainerExpanded,
				isElementEffectivelyHidden,
				isNativeChatProcessPlacement,
				resolveNativeTurnAndGroup,
				collectTurnProcessControls,
				readNativeProcessExpandedState,
				setNativeProcessExpandedState,
				findNestedBlockDom,
				DEFAULT_RAIL_WINDOW_PX,
				computeRailWindowPixelBudget,
				computeElementViewportFractions,
				resolveViewportVisibleNodeFractions,
				normalizeMatchText,
				getChatViewportBounds,
				isChatElementInViewport,
				computeSmartScrollTop,
				captureToggleScrollAnchor,
				isNodeInChatViewport,
				flashAndScrollChatElement,
				isRealContextOsPlacementId,
				findMountedChatTargetForPlacement,
				findPlaceholderChatTargetForPlacement,
				captureChatFlowDomSignature,
				createNodeTreeSync,
				graphRequestUrl,
				resolveGraphViewKey,
				shouldKeepOpenTreeOnSessionSwitch,
				domPlacementsSignature,
				treeRequestUrl,
				readNativeHistoryLoadState,
				createJumpCoordinator,
				waitForChatTargetMounted,
				scrollAndStabilizeChatElement,
				pruneSupersededViewportElements,
				computeRailDragOffset,
				computeSceneViewport,
				cullScene,
				zoomCameraAt,
				GOLD_SPINE_STROKE_WIDTH,
				getGoldSpineGradientStops,
				computeTooltipPosition,
				extractRunningSessionIdsFromStore,
				isSessionRunning,
				normalizeIntentLinksMap,
				intentStatusColor,
				isActiveSessionIntentStatus,
				filterActiveSessionIntents,
				computeIntentChapterOverlays,
				deriveIntentHierarchyFromSnapshot,
				resolveReturnEventForChildSession,
				createIntentLinksFetcher,
				computeRevealOffsetForAtomIndex,
				computeHoverLineageOverlay,
				computeReverseSpawnOverlay,
				computeMergedSelectionEnvelopes,
				isSessionContextEditable,
				computeLinearSelectableRange,
				analyzeNodeSelection,
				NodeTreeApp
			},
			apply(ctx) {
				let styleEl = null;
				if (typeof document !== "undefined" && document.head) {
					styleEl = document.querySelector(`style[${STYLE_ATTR}]`);
					if (!styleEl) {
						styleEl = document.createElement("style");
						styleEl.setAttribute(STYLE_ATTR, "1");
						document.head.appendChild(styleEl);
					}
					styleEl.textContent = CSS;
				}
				const disposers = [];
				const registerRightSidebar = (scope) => {
					const localDisposers = [];
					const tabs = scope.sidebarRightTabs || (typeof scope.get === "function" ? scope.get("sidebarRightTabs") : null);
					if (tabs && typeof tabs.register === "function") {
						localDisposers.push(tabs.register({
							id: PLUGIN_ID,
							kind: TAB_KIND,
							multiple: false,
							keepMounted: true,
							icon: NodeTreeIcon,
							title: () => "节点树",
							guide: [{
								id: "workspace-node-tree",
								order: 11,
								title: () => "工作区节点树",
								description: () => "工作区会话与上下文拓扑图",
								icon: NodeTreeIcon
							}]
						}));
						localDisposers.push(scope.slots.inject("sidebar.right.pane.tab", () => scope.slots.register({
							name: "sidebar.right.pane.tab",
							key: PLUGIN_ID
						}, createRightSidebarTabBody(scope))));
						localDisposers.push(scope.slots.inject("sidebar.right.pane.tab.title", () => scope.slots.register({
							name: "sidebar.right.pane.tab.title",
							key: PLUGIN_ID
						}, RightSidebarNodeTreeTitle)));
						if (typeof window !== "undefined") window.__DSH_NODE_TREE_SIDEBAR__ = { open: () => {
							try {
								const sr = scope.sidebarRight || (typeof scope.get === "function" ? scope.get("sidebarRight") : null);
								if (sr && typeof sr.openTab === "function") {
									sr.openTab(TAB_KIND);
									return true;
								}
							} catch {}
							return false;
						} };
					}
					return () => {
						for (const d of localDisposers.reverse()) try {
							if (typeof d === "function") d();
						} catch {}
					};
				};
				if (typeof ctx?.inject === "function") {
					const rightScope = ctx.inject(["sidebarRight", "sidebarRightTabs"], (scope) => {
						const dispose = registerRightSidebar(scope);
						if (typeof scope.effect === "function") scope.effect(() => dispose, "dsh-workspace-node-tree.right-sidebar");
						else disposers.push(dispose);
					});
					if (rightScope && typeof rightScope.dispose === "function") disposers.push(() => {
						rightScope.dispose();
					});
				} else if (ctx?.sidebarRightTabs) disposers.push(registerRightSidebar(ctx));
				return () => {
					for (const d of disposers.reverse()) try {
						if (typeof d === "function") d();
					} catch {}
					nodeTreeSync.clear();
					if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
				};
			}
		};
		// src/client/index.js
		const inject = pluginExports.inject;
		const __testHelpers = pluginExports.__testHelpers;
		const apply = pluginExports.apply;
		exports.__testHelpers = __testHelpers;
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
