import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { useSyncExternalStore, type ReactElement } from 'react'
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DefaultPinSettingsProps } from './DefaultPinSettings.tsx'
import css from './ContextSettings.module.css'

export type SupplementalHandleVisibility = 'hover' | 'always'
export type RailJumpAlign = 'top' | 'bottom-center'

/** Browser-wide viewing preference; session graph data is unaffected. */
export function createHandleVisibilityPreference() {
  return createSnapshotStore<SupplementalHandleVisibility>('always', {
    persist: { name: 'dsh.context-os.supplementalHandleVisibility' },
  })
}

export type VisibilityPreference = ReturnType<typeof createHandleVisibilityPreference>

/** Shared browser-wide preference for right-rail click jump alignment. */
export const railJumpAlignPreference = createSnapshotStore<RailJumpAlign>('top', {
  persist: { name: 'dsh.context-os.railJumpAlign' },
})

export function getRailJumpAlign(): RailJumpAlign {
  const val = railJumpAlignPreference.getSnapshot()
  return val === 'bottom-center' ? 'bottom-center' : 'top'
}

/** Shared browser-wide preference for auto-collapsing long user messages. */
export const collapseLongUserMessagesPreference = createSnapshotStore<boolean>(true, {
  persist: { name: 'dsh.context-os.collapseLongUserMessages' },
})

export const collapseLongAssistantMessagesPreference = createSnapshotStore<boolean>(false, {
  persist: { name: 'dsh.context-os.collapseLongAssistantMessages' },
})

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

export function RailJumpAlignSetting({ t }: {
  t: DefaultPinSettingsProps['t']
}): ReactElement {
  const align = useSyncExternalStore(
    railJumpAlignPreference.subscribe,
    getRailJumpAlign,
  )
  return <div className={css.row}>
    <div>
      {t('railJumpAlign')}
      <p className={css.hint}>{t('railJumpAlignHint')}</p>
    </div>
    <div className={css.segmented} role="radiogroup" aria-label={t('railJumpAlign')}>
      <button
        type="button"
        role="radio"
        aria-checked={align === 'top'}
        className={`${css.segmentBtn} ${align === 'top' ? css.segmentBtnActive : ''}`}
        onClick={() => railJumpAlignPreference.set('top')}
      >
        {t('railJumpAlignTop')}
      </button>
      <button
        type="button"
        role="radio"
        aria-checked={align === 'bottom-center'}
        className={`${css.segmentBtn} ${align === 'bottom-center' ? css.segmentBtnActive : ''}`}
        onClick={() => railJumpAlignPreference.set('bottom-center')}
      >
        {t('railJumpAlignBottomCenter')}
      </button>
    </div>
  </div>
}

export function CollapseLongMessagesSetting({ t, role }: {
  t: DefaultPinSettingsProps['t']
  role: 'user' | 'assistant'
}): ReactElement {
  const preference = role === 'user' ? collapseLongUserMessagesPreference : collapseLongAssistantMessagesPreference
  const enabled = useSyncExternalStore(preference.subscribe, preference.getSnapshot)
  const label = t(role === 'user' ? 'collapseLongUser' : 'collapseLongAssistant')
  return <div className={css.row}>
    <div>
      {label}
      <p className={css.hint}>{t(role === 'user' ? 'collapseLongUserHint' : 'collapseLongAssistantHint')}</p>
    </div>
    <Switch label={label} checked={enabled} onChange={checked => preference.set(checked)} />
  </div>
}
