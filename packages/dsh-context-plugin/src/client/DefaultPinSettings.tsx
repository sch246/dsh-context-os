/** Plugin-owned editor for the Host settings form supplied by plugins.row.config. */
import { useState, useSyncExternalStore } from 'react'
import { Button, Checkbox, Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DefaultPinSettingsKey } from './default-pin-settings-locales.ts'
import { compactNotices, collapseCompressionPreview } from './context-os/compact-preference.ts'
import { COMPACT_PROMPT } from '../compact-prompt.ts'
import { injectionSources, audiences } from '../injection-policy.ts'
import css from './ContextSettings.module.css'

import { DEFAULT_PIN_KINDS as KINDS, normalizeDefaultPinRules as readRules, type DefaultPinRule as Rule } from '../default-pin-rules.ts'

type SettingOp = { op: 'set'; path: string[]; value: readonly Rule[] | boolean | string | number }
  | { op: 'unset'; path: string[] }

function advancedValues(value: Record<string, unknown> = {}) {
  return {
    modelNotice: String(value.modelNotice ?? 'inherit'),
    timeNotice: String(value.timeNotice ?? 'inherit'),
    runtimeNotice: String(value.runtimeNotice ?? 'inherit'),
    compactPrompt: String(value.compactPrompt || COMPACT_PROMPT),
    compactInstruction: String(value.compactInstruction ?? ''),
    compactKeepRecentTurns: String(value.compactKeepRecentTurns ?? 2),
    rootDir: String(value.rootDir ?? ''),
    refuseWithBillionContext: value.refuseWithBillionContext !== false,
  }
}

/** The page owner's accepted settings and atomic write operation. */
export interface DefaultPinSettingsProps {
  readonly view: 'summary' | 'page'
  readonly t: (key: DefaultPinSettingsKey) => string
  readonly form?: {
    readonly state: {
      readonly status: 'loading' | 'ready' | 'unavailable'
      readonly value: Record<string, unknown> | undefined
      readonly revision: number | undefined
      readonly writable: boolean
    }
    readonly mutate: (ops: readonly SettingOp[], expectedRevision?: number) => Promise<boolean>
  } | undefined
}

function RuleEditor({ form, t }: { form: NonNullable<DefaultPinSettingsProps['form']>; t: DefaultPinSettingsProps['t'] }) {
  const collapse = useSyncExternalStore(collapseCompressionPreview.subscribe, collapseCompressionPreview.getSnapshot)
  const notices = useSyncExternalStore(compactNotices.subscribe, compactNotices.getSnapshot)
  const [draft, setDraft] = useState(() => readRules(form.state.value?.['defaultPinRules']))
  const [deleteSkipsPinned, setDeleteSkipsPinned] = useState(form.state.value?.['deleteSkipsPinned'] === true)
  const [advanced, setAdvanced] = useState(() => advancedValues(form.state.value))
  const [revision, setRevision] = useState(form.state.revision)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const disabled = status === 'saving' || !form.state.writable
  const change = (rows: typeof draft): void => {
    if (status === 'saved') {
      const current = readRules(form.state.value?.['defaultPinRules'])
      if (current.length === draft.length && current.every((rule, i) => rule.kind === draft[i]?.kind))
        setRevision(form.state.revision)
    }
    setDraft(rows)
    setStatus('idle')
  }
  const updateAdvanced = (fields: Partial<typeof advanced>) => {
    change(draft)
    setAdvanced({ ...advanced, ...fields })
  }
  const save = async (): Promise<void> => {
    setStatus('saving')
    try {
      const ops: SettingOp[] = [{ op: 'set', path: ['defaultPinRules'], value: draft }]
      const previous = advancedValues(form.state.value)
      if (deleteSkipsPinned !== (form.state.value?.['deleteSkipsPinned'] === true))
        ops.push({ op: 'set', path: ['deleteSkipsPinned'], value: deleteSkipsPinned })
      if (advanced.compactKeepRecentTurns !== previous.compactKeepRecentTurns)
        ops.push({ op: 'set', path: ['compactKeepRecentTurns'], value: Number(advanced.compactKeepRecentTurns) })
      for (const key of Object.values(injectionSources)) {
        if (advanced[key] !== previous[key]) ops.push({ op: 'set', path: [key], value: advanced[key] })
      }
      if (advanced.compactPrompt !== previous.compactPrompt) {
        const body = advanced.compactPrompt.trim()
        ops.push({ op: 'set', path: ['compactPrompt'], value: body === COMPACT_PROMPT ? '' : body })
      }
      if (advanced.compactInstruction !== previous.compactInstruction)
        ops.push({ op: 'set', path: ['compactInstruction'], value: advanced.compactInstruction.trim() })
      if (advanced.refuseWithBillionContext !== previous.refuseWithBillionContext)
        ops.push({ op: 'set', path: ['refuseWithBillionContext'], value: advanced.refuseWithBillionContext })
      const directory = advanced.rootDir.trim()
      if (directory !== previous.rootDir) ops.push(directory
        ? { op: 'set', path: ['rootDir'], value: directory }
        : { op: 'unset', path: ['rootDir'] })
      const accepted = await form.mutate(ops, revision)
      if (accepted) window.dispatchEvent(new CustomEvent('context-os:delete-skips-pinned', { detail: deleteSkipsPinned }))
      setStatus(accepted ? 'saved' : 'failed')
    } catch {
      // The Host owns diagnostics; keep the draft and show the failed transaction here.
      setStatus('failed')
    }
  }
  const value = form.state.value
  return <>
    <section className={css.field} aria-label={t('title')}>
      <h3 className={css.title}>{t('title')}</h3>
      <p className={css.hint}>{t('description')}</p>
      <div className={css.kinds}>
        {KINDS.map(kind => <Checkbox key={kind} label={t(kind)} disabled={disabled}
          checked={draft.some(rule => rule.kind === kind)}
          onChange={checked => change(checked ? [...draft, { kind }] : draft.filter(rule => rule.kind !== kind))} />)}
      </div>
    </section>
    <div className={css.row}>
      <span>{t('deleteSkipsPinned')}</span>
      <Switch label={t('deleteSkipsPinned')} checked={deleteSkipsPinned} disabled={disabled}
        onChange={checked => { change(draft); setDeleteSkipsPinned(checked) }} />
    </div>
    <section className={css.field}>
      <label className={css.input}>
        {t('turns')}
        <Input type="number" min="0" step="1" required disabled={disabled} value={advanced.compactKeepRecentTurns}
          onChange={e => updateAdvanced({ compactKeepRecentTurns: e.currentTarget.value })} />
      </label>
      <p className={css.hint}>{t('turnsHint')}</p>
      <details className={css.compactEditor}>
        <summary>{t('promptSettings')}</summary>
        <p className={css.hint}>{t('promptHint')}</p>
        <label className={css.input}>
          {t('promptBody')}
          <textarea rows={8} disabled={disabled} value={advanced.compactPrompt}
            onChange={e => updateAdvanced({ compactPrompt: e.currentTarget.value })} />
        </label>
        <button type="button" className={css.segmentBtn} disabled={disabled || advanced.compactPrompt === COMPACT_PROMPT}
          onClick={() => updateAdvanced({ compactPrompt: COMPACT_PROMPT })}>{t('resetPrompt')}</button>
        <label className={css.input}>
          {t('compactInstruction')}
          <Input type="text" disabled={disabled} value={advanced.compactInstruction}
            onChange={e => updateAdvanced({ compactInstruction: e.currentTarget.value })} />
        </label>
      </details>
      <div className={css.row}>
        {t('collapsePreview')}
        <Switch label={t('collapsePreview')} checked={collapse} onChange={checked => collapseCompressionPreview.set(checked)} />
      </div>
      <div className={css.row}>
        {t('compactNotice')}
        <Switch label={t('compactNotice')} checked={notices} onChange={checked => compactNotices.set(checked)} />
      </div>
    </section>
    <details className={css.field}>
      <summary>{t('injectionSettings')}</summary>
      <p className={css.hint}>{t('injectionHint')}</p>
      {Object.values(injectionSources).map(key => <label key={key} className={css.row}>
        {t(key)}
        <select className={css.audience} disabled={disabled} value={advanced[key]}
          onChange={event => updateAdvanced({ [key]: event.currentTarget.value })}>
          {audiences.map(mode => <option key={mode} value={mode}>
            {t(mode === 'model' ? 'modelOnly' : mode === 'user' ? 'userOnly' : mode)}
          </option>)}
        </select>
      </label>)}
    </details>
    {value && ('rootDir' in value || 'refuseWithBillionContext' in value) &&
      <details className={css.field}>
        <summary>{t('advanced')}</summary>
        {'rootDir' in value && <label className={css.input}>
          {t('directory')}
          <Input type="text" disabled={disabled} placeholder={t('defaultDirectory')} value={advanced.rootDir}
            onChange={e => updateAdvanced({ rootDir: e.currentTarget.value })} />
          <span className={css.hint}>{t('directoryHint')}</span>
        </label>}
        {'refuseWithBillionContext' in value && <div className={css.row}>
          {t('conflict')}
          <Switch label={t('conflict')} disabled={disabled} checked={advanced.refuseWithBillionContext}
            onChange={checked => updateAdvanced({ refuseWithBillionContext: checked })} />
        </div>}
      </details>}
    <div className={css.actions}>
      {!form.state.writable ? <span role="status">{t('unavailable')}</span>
        : status === 'failed' ? <span role="alert">{t('failure')}</span>
        : status === 'saved' ? <span role="status">{t('saved')}</span>
        : null}
      <Button variant="primary" disabled={disabled || status === 'saved' || !/^\d+$/.test(advanced.compactKeepRecentTurns)}
        onClick={() => { void save() }}>{t(status === 'saving' ? 'saving' : 'save')}</Button>
    </div>
  </>
}

/** Render configuration only once the Host has accepted the entry's settings. */
export function DefaultPinSettings({ view, form, t }: DefaultPinSettingsProps) {
  if (view === 'summary') return <>{t('description')}</>
  if (form?.state.status === 'loading') return <p role="status">{t('loading')}</p>
  if (form === undefined || form.state.status !== 'ready') return <p role="status">{t('unavailable')}</p>
  return <RuleEditor form={form} t={t} />
}
