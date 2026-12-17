import { useSyncExternalStore } from 'react'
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
    return <div className={css.contextSettings}>
      <HandleVisibilitySetting preference={preference} t={props.t} />
      <RailJumpAlignSetting t={props.t} />
      <CollapseLongMessagesSetting role="user" t={props.t} />
      <CollapseLongMessagesSetting role="assistant" t={props.t} />
      <DefaultPinSettings {...props} form={form} />
    </div>
  }

  function QuickSettings() {
    const labels = document.documentElement.lang.startsWith('en') ? en : zh
    return <Settings view="page" t={key => labels[key]} />
  }
  return { Page, QuickSettings }
}
