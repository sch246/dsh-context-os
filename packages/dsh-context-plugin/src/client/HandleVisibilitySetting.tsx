import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { useSyncExternalStore, type ReactElement } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DefaultPinSettingsProps } from './DefaultPinSettings.tsx'
import css from './ContextSettings.module.css'

export type SupplementalHandleVisibility = 'hover' | 'always'

/** Browser-wide viewing preference; session graph data is unaffected. */
export function createHandleVisibilityPreference() {
  return createSnapshotStore<SupplementalHandleVisibility>('always', {
    persist: { name: 'dsh.context-os.supplementalHandleVisibility' },
  })
}

export type VisibilityPreference = ReturnType<typeof createHandleVisibilityPreference>

export function HandleVisibilitySetting({ preference, t }: {
  preference: VisibilityPreference
  t: DefaultPinSettingsProps['t']
}): ReactElement {
  const visibility = useSyncExternalStore(preference.subscribe, preference.getSnapshot)
  return <div className={css.row}>
    <div>
      {t('handles')}
      <p className={css.hint}>{t('handlesHint')}</p>
    </div>
    <Switch label={t('handles')} checked={visibility === 'always'}
      onChange={always => preference.set(always ? 'always' : 'hover')} />
  </div>
}
