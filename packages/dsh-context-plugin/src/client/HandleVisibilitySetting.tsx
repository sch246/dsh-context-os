import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ReactElement } from 'react'
import css from './context-os/ContextOS.module.css'

export type SupplementalHandleVisibility = 'hover' | 'always'

/** Browser-wide viewing preference; session graph data is unaffected. */
export function createHandleVisibilityPreference() {
  return createSnapshotStore<SupplementalHandleVisibility>('hover', {
    persist: { name: 'dsh.context-os.supplementalHandleVisibility' },
  })
}

export interface HandleVisibilitySettingProps {
  readonly useVisibility: <T>(selector: (value: SupplementalHandleVisibility) => T) => T
  readonly setVisibility: (value: SupplementalHandleVisibility) => void
}

/** A single additive preference row in the host General settings page. */
export function HandleVisibilitySetting({ useVisibility, setVisibility }: HandleVisibilitySettingProps): ReactElement {
  const visibility = useVisibility((value) => value)
  return (
    <label className={css.handleVisibilitySetting}>
      <span>ContextOS 把手</span>
      <select
        aria-label="ContextOS 补充把手显示方式"
        value={visibility === 'always' ? 'always' : 'hover'}
        onChange={(event) => setVisibility(event.currentTarget.value === 'always' ? 'always' : 'hover')}
      >
        <option value="hover">悬浮才显示</option>
        <option value="always">始终显示</option>
      </select>
    </label>
  )
}
