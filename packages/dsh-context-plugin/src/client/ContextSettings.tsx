import { useId, useState, useSyncExternalStore } from 'react'
import { SegmentedTabs, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import { compactNotices, collapseCompressionPreview } from './context-os/compact-preference.ts'
import { DefaultPinSettings, type DefaultPinSettingsProps } from './DefaultPinSettings.tsx'
import {
  CollapseLongMessagesSetting,
  HandleVisibilitySetting,
  RailJumpAlignSetting,
  type VisibilityPreference,
} from './HandleVisibilitySetting.tsx'
import { zh, en } from './default-pin-settings-locales.ts'
import css from './ContextSettings.module.css'

type Form = NonNullable<DefaultPinSettingsProps['form']>
interface FormSource {
  getSnapshot(): Form['state']
  subscribe(listener: () => void): () => void
  mutate: Form['mutate']
}
interface ConfigMirror {
  getSnapshot(): { view?: { writable: boolean; namespaces: readonly {
    ns: string; revision: number; value: Record<string, unknown>
  }[] } }
  subscribe(listener: () => void): () => void
}
export interface ConfigForms { get(id: string): FormSource; describe(): ConfigMirror }

/** Both entry points use the same host form and browser preference. */
export function createSettingsPages(preference: VisibilityPreference, getForms: () => ConfigForms | undefined) {
  function Page(props: DefaultPinSettingsProps) {
    if (props.view === 'summary') return <DefaultPinSettings {...props} />
    return <Settings {...props} />
  }

  function Settings(props: DefaultPinSettingsProps) {
    const forms = getForms()
    const source = forms?.get('dsh-context-os')
    // The host's generic decoder cannot reconstruct the pin-rule transform from JSON.
    // Read the accepted namespace and let RuleEditor decode it, retaining the host write queue.
    const mirror = forms?.describe()
    const view = useSyncExternalStore(
      listener => mirror?.subscribe(listener) ?? (() => {}),
      () => mirror?.getSnapshot().view,
    )
    const entry = view?.namespaces.find(item => item.ns === 'dsh-context-os')
    const form: Form | undefined = source && entry && view ? {
      state: { status: 'ready', value: entry.value, revision: entry.revision, writable: view.writable },
      mutate: (ops, revision) => source.mutate(ops, revision),
    } : props.form
    const { t } = props
    const id = useId()
    const [tab, setTab] = useState<'display' | 'features'>('display')
    const collapse = useSyncExternalStore(collapseCompressionPreview.subscribe, collapseCompressionPreview.getSnapshot)
    const notices = useSyncExternalStore(compactNotices.subscribe, compactNotices.getSnapshot)
    return <div className={css.contextSettings}>
      <SegmentedTabs label={t('categories')} value={tab} onChange={setTab} items={[
        { value: 'display', label: t('display'), id: `${id}-display`, panelId: `${id}-display-panel` },
        { value: 'features', label: t('features'), id: `${id}-features`, panelId: `${id}-features-panel` },
      ]} />
      <div role="tabpanel" id={`${id}-display-panel`} aria-labelledby={`${id}-display`} hidden={tab !== 'display'}>
        <p className={css.scope}>{t('displayHint')}</p>
        <HandleVisibilitySetting preference={preference} t={t} />
        <RailJumpAlignSetting t={t} />
        <CollapseLongMessagesSetting role="user" t={t} />
        <CollapseLongMessagesSetting role="assistant" t={t} />
        <div className={css.row}>
          {t('collapsePreview')}
          <Switch label={t('collapsePreview')} checked={collapse} onChange={checked => collapseCompressionPreview.set(checked)} />
        </div>
        <div className={css.row}>
          {t('compactNotice')}
          <Switch label={t('compactNotice')} checked={notices} onChange={checked => compactNotices.set(checked)} />
        </div>
      </div>
      {/* Keep the editor mounted so changing tabs preserves drafts and in-flight saves. */}
      <div role="tabpanel" id={`${id}-features-panel`} aria-labelledby={`${id}-features`} hidden={tab !== 'features'}>
        <DefaultPinSettings {...props} form={form} />
      </div>
    </div>
  }

  function QuickSettings() {
    const labels = document.documentElement.lang.startsWith('en') ? en : zh
    return <Settings view="page" t={key => labels[key]} />
  }
  return { Page, QuickSettings }
}
