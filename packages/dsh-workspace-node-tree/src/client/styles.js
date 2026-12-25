export const CSS = `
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
`
