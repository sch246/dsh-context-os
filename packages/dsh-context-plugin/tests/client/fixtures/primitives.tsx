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
