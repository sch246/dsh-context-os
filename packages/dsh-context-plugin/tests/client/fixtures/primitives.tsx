// Thin UI-primitive adapter harness aliased in vitest.config.ts for isolated plugin tests.
// Scope boundary: provides minimal accessible DOM semantics (roles, aria-*, portals) without
// styling or host design-system behavior; real primitive rendering belongs to the host runtime.
import { createPortal } from 'react-dom'
import { cloneElement, useState, type ReactElement, type ReactNode, type ButtonHTMLAttributes } from 'react'
export function Tooltip({ children, label, side = 'right' }: {children: ReactElement<any>; label: string | (() => string); side?: string; [key: string]: unknown}) {
  const [open, setOpen] = useState(false)
  return <>{cloneElement(children, { onPointerEnter: (event: unknown) => { children.props.onPointerEnter?.(event); setOpen(true) }, onPointerLeave: (event: unknown) => {children.props.onPointerLeave?.(event); setOpen(false)} })}{open && <span role="tooltip" data-side={side}>{typeof label === 'function' ? label() : label}</span>}</>
}
export function MarkdownText({ text }: {text: string; [key: string]: unknown}) { return <div>{text}</div> }
export function Button({ variant, size, children, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {variant?: string; size?: string}) { return <button type="button" {...props}>{children}</button> }
export function Modal({ open = true, title, description, children, footer, onClose, closeLabel }: {open?: boolean; title?: ReactNode; description?: ReactNode; children?: ReactNode; footer?: ReactNode; onClose?: () => void; closeLabel?: string; [key: string]: unknown}) { return open ? createPortal(<div role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined}><h2>{title}</h2><button type="button" aria-label={closeLabel} onClick={onClose} />{description && <p>{description}</p>}{children}{footer}</div>, document.body) : null }
export function useClipboardCopy(text: string) { const [copied, setCopied] = useState(false); return {copied, onCopy: () => { void navigator.clipboard?.writeText(text); setCopied(true) }} }
export function IconApiOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconBranchOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconBrowseOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconChevronDownOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconChevronRightOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconChevronUpOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconCompactOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconDataOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconContextInjectionOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconCopyOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconDeliverDocRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconDragHandleOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconEditOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconEyeOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconLayersOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconListPenOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconPlayOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconPinFillRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconRightUpOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconThinkOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconTrashOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconUnarchiveOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconWarningOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function IconSettingsOutlineRegular(_props: Record<string, unknown>) { return <span aria-hidden="true" /> }
export function Menu({ anchor, open, items, onSelect }: {
  anchor: ReactNode; open: boolean; items?: readonly { id: string; label: ReactNode }[]; onSelect?: (id: string) => void
}) {
  return <>{anchor}{open && items?.map(item => <button key={item.id} role="menuitem"
    onClick={() => onSelect?.(item.id)}>{item.label}</button>)}</>
}
export function SegmentedTabs({ items, value, onChange, label }: {
  items: readonly { id: string; panelId: string; value: string; label: ReactNode }[]
  value: string; onChange: (value: string) => void; label: string
}) {
  return <div role="tablist" aria-label={label}>{items.map(item => <button key={item.value} role="tab"
    id={item.id} aria-controls={item.panelId} aria-selected={item.value === value}
    onClick={() => onChange(item.value)}>{item.label}</button>)}</div>
}

interface ToggleProps { label: string; checked: boolean; disabled?: boolean; onChange: (next: boolean) => void }
export function Switch({ label, checked, disabled, onChange }: ToggleProps) {
  return <button role="switch" aria-label={label} aria-checked={checked} disabled={disabled} onClick={() => onChange(!checked)} />
}
export function Checkbox({ label, checked, disabled, onChange }: ToggleProps) {
  return <label><input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />{label}</label>
}
export function Input(props: import('react').InputHTMLAttributes<HTMLInputElement>) { return <input {...props} /> }
