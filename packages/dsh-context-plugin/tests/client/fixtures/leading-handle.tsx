import type { LeadingHandleOptions } from '@deepseek-ai/dsh-client-ui-primitives'

/** Simulate the host's opt-in icon button without implementing host layout. */
export function NativeLeadingHandle({ options, name }: { readonly options?: LeadingHandleOptions; readonly name: string }) {
  if (!options) return <span data-native-leading={name}>native icon</span>
  return (
    <div data-leading-handle-rail="" style={options.style}>
      <button
        {...options.buttonProps}
        ref={options.buttonRef}
        type="button"
        aria-label={options.label}
        data-leading-handle=""
        data-pinned={options.pinned || undefined}
        data-native-leading={name}
        onClick={(event) => { event.stopPropagation(); options.buttonProps?.onClick?.(event) }}
      >
        native icon
      </button>
    </div>
  )
}
