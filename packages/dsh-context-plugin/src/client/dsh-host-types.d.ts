/** Type-only host package faces. Runtime modules are supplied by the DSH client loader. */
declare module '@deepseek-ai/dsh-client-store' {
  export interface ObservableSnapshot<T> {
    readonly getSnapshot: () => T
    readonly subscribe: (listener: () => void) => () => void
  }
  export interface SnapshotStore<T> extends ObservableSnapshot<T> {
    update(mutator: (draft: T) => void): void
    set(next: T): void
  }
  export function createSnapshotStore<T>(init: T, opts?: { flush?: 'raf' | 'sync'; persist?: { name: string } }): SnapshotStore<T>
}
declare module '@deepseek-ai/dsh-client-ui-primitives' {
  import type { ButtonHTMLAttributes, ComponentType, CSSProperties, ForwardRefExoticComponent, KeyboardEventHandler, ReactElement, ReactNode, Ref, RefAttributes, SVGProps } from 'react'
  export interface LeadingHandleOptions {
    readonly label: string
    readonly pinned?: boolean | undefined
    readonly buttonRef?: Ref<HTMLButtonElement> | undefined
    readonly style?: (CSSProperties & { [key: `--dsh-leading-handle-${string}`]: string | number | undefined }) | undefined
    readonly buttonProps?: Pick<ButtonHTMLAttributes<HTMLButtonElement>,
      'onClick' | 'onContextMenu' | 'onMouseEnter' | 'onMouseLeave' | 'onPointerDown' | 'onPointerUp'
      | 'onFocus' | 'onBlur' | 'onKeyDown' | 'draggable' | 'onDragStart' | 'onDragEnd' | 'title'> | undefined
  }
  export type MarkdownLabels = import('./context-os/host-kit.tsx').MarkdownLabels
  export interface IconProps extends SVGProps<SVGSVGElement> { readonly size?: number | string }
  export const IconApiOutlineRegular: ComponentType<IconProps>
  export const IconBranchOutlineRegular: ComponentType<IconProps>
  export const IconBrowseOutlineRegular: ComponentType<IconProps>
  export const IconChevronDownOutlineRegular: ComponentType<IconProps>
  export const IconChevronUpOutlineRegular: ComponentType<IconProps>
  export const IconChevronRightOutlineRegular: ComponentType<IconProps>
  export const IconCompactOutlineRegular: ComponentType<IconProps>
  export const IconDataOutlineRegular: ComponentType<IconProps>
  export const IconContextInjectionOutlineRegular: ComponentType<IconProps>
  export const IconCopyOutlineRegular: ComponentType<IconProps>
  export const IconDeliverDocRegular: ComponentType<IconProps>
  export const IconDragHandleOutlineRegular: ComponentType<IconProps>
  export const IconEditOutlineRegular: ComponentType<IconProps>
  export const IconEyeOutlineRegular: ComponentType<IconProps>
  export const IconLayersOutlineRegular: ComponentType<IconProps>
  export const IconListPenOutlineRegular: ComponentType<IconProps>
  export const IconPinFillRegular: ComponentType<IconProps>
  export const IconSettingsOutlineRegular: ComponentType<IconProps>
  export const IconPlayOutlineRegular: ComponentType<IconProps>
  export const IconRightUpOutlineRegular: ComponentType<IconProps>
  export const IconThinkOutlineRegular: ComponentType<IconProps>
  export const IconTrashOutlineRegular: ComponentType<IconProps>
  export const IconUnarchiveOutlineRegular: ComponentType<IconProps>
  export const IconWarningOutlineRegular: ComponentType<IconProps>
  export interface TooltipProps {
    readonly label: string | (() => string)
    readonly shortcutKeys?: readonly string[] | undefined
    readonly side?: 'top' | 'right' | 'bottom' | 'left'
    readonly align?: 'center' | 'end'
    readonly delayMs?: number
    readonly focusDelayMs?: number
    readonly gap?: number
    readonly disabled?: boolean
    readonly portal?: boolean
    readonly maxWidth?: number
    readonly openOnClick?: boolean
    readonly onlyWhenClipped?: boolean
    readonly children: ReactElement
  }
  export const Tooltip: ComponentType<TooltipProps>
  interface SegmentedTab<T extends string> { id: string; panelId: string; value: T; label: ReactNode }
  export function SegmentedTabs<T extends string>(props: {
    items: readonly [SegmentedTab<T>, ...SegmentedTab<T>[]]
    label: string
    value: T
    onChange: (value: T) => void
  }): ReactNode
  interface ToggleProps {
    checked: boolean
    onChange: (next: boolean) => void
    label: string
    disabled?: boolean
  }
  export const Switch: ComponentType<ToggleProps>
  export const Checkbox: ComponentType<ToggleProps>
  export const Input: ComponentType<import('react').InputHTMLAttributes<HTMLInputElement>>
  export type ButtonVariant = 'primary' | 'ghost' | 'outline' | 'toolbar'
  export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
    readonly variant?: ButtonVariant
    readonly size?: 'md' | 'sm'
    readonly icon?: ReactNode
    readonly className?: string | undefined
    readonly children?: ReactNode
  }
  export const Button: ForwardRefExoticComponent<ButtonProps & RefAttributes<HTMLButtonElement>>
  export interface MenuProps {
    readonly open: boolean
    readonly anchor: ReactNode
    readonly items?: readonly { id: string; label: ReactNode; disabled?: boolean }[]
    readonly selectedId?: string
    readonly onSelect?: (id: string) => void
    readonly onClose: () => void
    readonly portal?: boolean
    readonly compact?: boolean
    readonly autoFocus?: boolean
  }
  export const Menu: ComponentType<MenuProps>
  export interface ModalBaseProps {
    readonly open: boolean
    readonly onClose: () => void
    readonly title: string
    readonly tone?: 'warning'
    readonly description?: string
    readonly children?: ReactNode
    readonly footer?: ReactNode
    readonly className?: string
    readonly contentClassName?: string
    readonly shortcutModal?: string
    readonly onKeyDownCapture?: KeyboardEventHandler<HTMLDivElement>
    readonly backdropBlur?: boolean
  }
  export type ModalProps = ModalBaseProps & ({ readonly headless: true; readonly closeLabel?: never } | { readonly headless?: false; readonly closeLabel: string })
  export const Modal: ComponentType<ModalProps>
  export interface MarkdownTextProps {
    readonly text: string
    readonly labels: MarkdownLabels
    readonly streaming?: boolean
    readonly className?: string
    readonly variant?: 'default' | 'compact'
    readonly omitHtml?: boolean
  }
  export const MarkdownText: ComponentType<MarkdownTextProps>
}
declare module '@deepseek-ai/dsh-api-session-controller/client' {
  export type PendingSubmission = import('./context-os/host-kit.tsx').PendingSubmission
}
declare module '@deepseek-ai/dsh-attachment' {
  export type ImageAttachmentRef = import('./context-os/host-kit.tsx').ImageAttachmentRef
  export type FileAttachmentRef = import('./context-os/host-kit.tsx').FileAttachmentRef
}
declare module '@deepseek-ai/dsh-llm/brand' {
  export type MessageId = import('./context-os/host-kit.tsx').MessageId
}
declare module '@deepseek-ai/dsh-llm/types' {
  export type ContentBlock = import('./context-os/host-kit.tsx').ContentBlock
}
