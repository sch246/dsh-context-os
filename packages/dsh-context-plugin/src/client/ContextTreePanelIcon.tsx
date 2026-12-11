import type { ReactElement } from 'react'

export interface ContextTreePanelIconProps {
  /** Requested square edge in pixels supplied by `sidebar.panellist`. */
  size?: number
  /** Whether this panel is currently selected in the main column. */
  active?: boolean
}

/**
 * Direct `<svg>` icon for the `sidebar.panellist` entry.
 * Mirrors DSH's official panel icons (`TaskManagerIcon`, `PluginsPanelIcon`):
 * returns the `<svg>` directly without an inline wrapper so the sidebar row's
 * glyph slot aligns it cleanly with the label.
 */
export function ContextTreePanelIcon({
  size = 16,
}: ContextTreePanelIconProps): ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ display: 'block', flexShrink: 0 }}
    >
      <circle cx="4.5" cy="3.5" r="1.75" />
      <circle cx="4.5" cy="12.5" r="1.75" />
      <circle cx="11.5" cy="8" r="1.75" />
      <path d="M4.5 5.25V10.75" />
      <path d="M4.5 7.5C4.5 7.78 4.72 8 5 8H9.75" />
    </svg>
  )
}
