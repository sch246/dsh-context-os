/** Plugin-owned editor for the Host settings form supplied by plugins.row.config. */
import { useState } from 'react'
import { Button, Checkbox, Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DefaultPinSettingsKey } from './default-pin-settings-locales.ts'
import css from './ContextSettings.module.css'

const KINDS = ['system', 'user', 'context', 'reasoning', 'assistant', 'tool-pair'] as const
type Kind = typeof KINDS[number]
interface Rule { readonly kind: Kind }
type SettingOp = { op: 'set'; path: string[]; value: Rule[] | boolean | string | number }
  | { op: 'unset'; path: string[] }

function advancedValues(value: Record<string, unknown> = {}) {
  return {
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

function readRules(value: unknown): Rule[] {
  if (value === undefined) return [{ kind: 'system' }, { kind: 'user' }]
  if (!Array.isArray(value)) throw new Error('Invalid defaultPinRules configuration')
  return value.map((rule: unknown) => {
    const kind = typeof rule === 'object' && rule !== null && 'kind' in rule
      ? KINDS.find(kind => kind === rule.kind) : undefined
    if (kind === undefined) throw new Error('Invalid defaultPinRules kind')
    return { kind }
  })
}

function RuleEditor({ form, t }: { form: NonNullable<DefaultPinSettingsProps['form']>; t: DefaultPinSettingsProps['t'] }) {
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
    {value && ('compactKeepRecentTurns' in value || 'rootDir' in value || 'refuseWithBillionContext' in value) &&
      <details className={css.field}>
        <summary>{t('advanced')}</summary>
        {'compactKeepRecentTurns' in value && <label className={css.input}>
          {t('turns')}
          <Input type="number" min="0" step="1" required disabled={disabled} value={advanced.compactKeepRecentTurns}
            onChange={e => updateAdvanced({ compactKeepRecentTurns: e.currentTarget.value })} />
        </label>}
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
