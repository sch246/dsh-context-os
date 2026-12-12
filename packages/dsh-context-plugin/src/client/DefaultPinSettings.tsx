/** Plugin-owned editor for the Host settings form supplied by plugins.row.config. */
import { useState } from 'react'
import { Button, Menu, IconChevronDownOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives'
import type { DefaultPinSettingsKey } from './default-pin-settings-locales.ts'

const KINDS = ['system', 'user', 'context', 'reasoning', 'assistant', 'tool-pair'] as const
type Kind = typeof KINDS[number]
interface Rule { readonly kind: Kind }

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
    readonly mutate: (ops: readonly { op: 'set'; path: string[]; value: Rule[] }[], expectedRevision?: number) => Promise<boolean>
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
  const [draft, setDraft] = useState(() => readRules(form.state.value?.['defaultPinRules']).map((rule, id) => ({ ...rule, id })))
  const [nextId, setNextId] = useState(draft.length)
  const [revision, setRevision] = useState(form.state.revision)
  const [openId, setOpenId] = useState<number | null>(null)
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const disabled = status === 'saving' || !form.state.writable
  const change = (rows: typeof draft): void => {
    if (status === 'saved' && JSON.stringify(readRules(form.state.value?.['defaultPinRules'])) === JSON.stringify(draft.map(({ kind }) => ({ kind })))) {
      setRevision(form.state.revision)
    }
    setDraft(rows)
    setStatus('idle')
  }
  const save = async (): Promise<void> => {
    setOpenId(null)
    setStatus('saving')
    try {
      const accepted = await form.mutate([{ op: 'set', path: ['defaultPinRules'], value: draft.map(({ kind }) => ({ kind })) }], revision)
      setStatus(accepted ? 'saved' : 'failed')
    } catch {
      // The Host owns diagnostics; keep the draft and show the failed transaction here.
      setStatus('failed')
    }
  }
  return <section aria-label={t('title')}>
    <h4>{t('title')}</h4>
    <p>{t('description')}</p>
    {draft.map((rule, index) => <div key={rule.id}>
      <Menu open={openId === rule.id} portal autoFocus compact selectedId={rule.kind}
        onClose={() => setOpenId(null)}
        items={KINDS.map(kind => ({ id: kind, label: t(kind) }))}
        onSelect={value => {
          const kind = KINDS.find(kind => kind === value)
          if (kind !== undefined) change(draft.map(row => row.id === rule.id ? { ...row, kind } : row))
          setOpenId(null)
        }}
        anchor={<Button variant="outline" disabled={disabled} aria-label={`${t('kind')} ${index + 1}`} aria-haspopup="menu" aria-expanded={openId === rule.id}
          onClick={() => setOpenId(openId === rule.id ? null : rule.id)}>{t(rule.kind)} <IconChevronDownOutlineRegular aria-hidden="true" /></Button>} />
      <Button variant="ghost" disabled={disabled} aria-label={`${t('remove')} ${index + 1}`} onClick={() => {
        change(draft.filter(row => row.id !== rule.id)); setOpenId(null)
      }}>{t('remove')}</Button>
    </div>)}
    <Button variant="outline" disabled={disabled} onClick={() => {
      change([...draft, { kind: 'user', id: nextId }]); setNextId(nextId + 1)
    }}>{t('add')}</Button>
    <Button variant="primary" disabled={disabled || status === 'saved'} onClick={() => { void save() }}>{t(status === 'saving' ? 'saving' : 'save')}</Button>
    {status === 'saved' && <p role="status">{t('saved')}</p>}
    {status === 'failed' && <p role="alert">{t('failure')}</p>}
    {!form.state.writable && <p role="status">{t('unavailable')}</p>}
  </section>
}

/** Render configuration only once the Host has accepted the entry's settings. */
export function DefaultPinSettings({ view, form, t }: DefaultPinSettingsProps) {
  if (view === 'summary') return <>{t('description')}</>
  if (form === undefined || form.state.status !== 'ready') return <p role="status">{t('unavailable')}</p>
  return <RuleEditor form={form} t={t} />
}
