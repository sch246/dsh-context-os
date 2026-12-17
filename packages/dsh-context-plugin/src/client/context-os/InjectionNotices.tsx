import { useSyncExternalStore } from 'react'
import { zh, en } from '../default-pin-settings-locales.ts'
import { injectionSources } from '../../injection-policy.ts'
import { dismissedDiagnosticsStore, dismissDiagnosticForSession } from './dismissed-diagnostics.ts'
import type { WorkspaceViewState } from './types.ts'
import css from './CompactNotice.module.css'

export function InjectionNotices({ state }: { state: WorkspaceViewState }) {
  const hidden = useSyncExternalStore(dismissedDiagnosticsStore.subscribe, dismissedDiagnosticsStore.getSnapshot)
  const english = document.documentElement.lang.startsWith('en')
  const labels = english ? en : zh
  return <>{state.injectionNotices?.map(item => {
    const key = `notice:${item.id}`
    if (hidden[state.sessionId]?.includes(key)) return null
    const label = labels[injectionSources[item.source]]
    return <div key={key} className={css.notice} data-text-interaction-exclude="">
      <span>{item.source === 'model-selection' ? `${label} · ${item.summary || item.text}` :
        <details><summary>{label}{item.summary && ` · ${item.summary}`}</summary>
          <div style={{ whiteSpace: 'pre-wrap' }}>{item.text}</div>
        </details>}</span>
      <button type="button" aria-label={`${english ? 'Dismiss' : '关闭'}${label}`} onClick={() => dismissDiagnosticForSession(state.sessionId, key)}>×</button>
    </div>
  })}</>
}
