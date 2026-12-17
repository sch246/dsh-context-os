import type { ReactElement, ReactNode } from 'react'
import { IconTrashOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ContextOS.module.css'

export interface DiagnosticBlockRowProps {
  readonly occurrenceKey: string
  readonly dismissKey: string
  readonly kindLabel: string
  readonly onDismiss: (dismissKey: string) => void
  readonly children: ReactNode
}

export function DiagnosticBlockRow({
  occurrenceKey,
  dismissKey,
  kindLabel,
  onDismiss,
  children,
}: DiagnosticBlockRowProps): ReactElement {
  const label = `删除此${kindLabel}`
  return (
    <div className={css.blockItem} data-context-block={occurrenceKey} data-diagnostic-block={dismissKey}>
      <div className={`${css.blockBody} ${css.diagnosticBlockBody}`} tabIndex={-1}>
        {children}
        <div className={css.diagnosticInlineActions} data-text-interaction-exclude="">
          <Tooltip label={label} side="bottom">
            <button
              type="button"
              className={`${css.rowIconBtn} ${css.editWingDanger}`}
              aria-label={label}
              data-diagnostic-delete=""
              onClick={(event) => {
                event.stopPropagation()
                onDismiss(dismissKey)
              }}
            >
              <IconTrashOutlineRegular size={14} />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
