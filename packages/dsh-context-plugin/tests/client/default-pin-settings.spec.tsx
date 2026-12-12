import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { DefaultPinSettings, type DefaultPinSettingsProps } from '../../src/client/DefaultPinSettings.tsx'
import { zh } from '../../src/client/default-pin-settings-locales.ts'

vi.mock('@deepseek-ai/dsh-client-ui-primitives', async importOriginal => ({
  ...await importOriginal<Record<string, unknown>>(),
  Menu: ({ open, anchor, items, onSelect, onClose }: {
    open: boolean; anchor: ReactNode; items: { id: string; label: ReactNode }[]; onSelect: (id: string) => void; onClose: () => void
  }) => <>{anchor}{open && <div role="menu">{items.map(item => <button key={item.id} role="menuitem" onClick={() => { onSelect(item.id); onClose() }}>{item.label}</button>)}</div>}</>,
}))

it('edits and saves rule lists with the accepted revision, retaining drafts on refused writes', async () => {
  const mutate = vi.fn().mockResolvedValue(true)
  const state = { status: 'ready' as const, value: { defaultPinRules: [{ kind: 'system' }, { kind: 'user' }] }, revision: 7, writable: true }
  const props: DefaultPinSettingsProps = { view: 'page', form: { state, mutate }, t: key => zh[key] }
  const { rerender } = render(<DefaultPinSettings {...props} />)
  expect(screen.getByRole('button', { name: '消息类型 1' }).textContent).toContain('系统')
  expect(screen.getByRole('button', { name: '消息类型 2' }).textContent).toContain('用户')
  fireEvent.click(screen.getByRole('button', { name: '删除规则 1' }))
  fireEvent.click(screen.getByRole('button', { name: '删除规则 1' }))
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [] }], 7)
  state.revision = 8
  state.value.defaultPinRules = []
  rerender(<DefaultPinSettings {...props} />)
  fireEvent.click(screen.getByRole('button', { name: '添加规则' }))
  fireEvent.click(screen.getByRole('button', { name: '消息类型 1' }))
  for (const label of ['系统', '用户', '上下文注入', '思考', '助手', '工具调用与结果']) {
    expect(screen.getByRole('menuitem', { name: label })).toBeTruthy()
  }
  fireEvent.click(screen.getByRole('menuitem', { name: '工具调用与结果' }))
  mutate.mockResolvedValueOnce(false)
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('保存失败'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [{ kind: 'tool-pair' }] }], 8)
  expect(screen.getByRole('button', { name: '消息类型 1' }).textContent).toContain('工具调用与结果')
  mutate.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }))
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(screen.getByRole('button', { name: '保存规则' }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'))
  state.revision = 9
  state.value.defaultPinRules = [{ kind: 'assistant' }]
  rerender(<DefaultPinSettings {...props} />)
  fireEvent.click(screen.getByRole('button', { name: '添加规则' }))
  mutate.mockResolvedValueOnce(false)
  fireEvent.click(screen.getByRole('button', { name: '保存规则' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('保存失败'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [{ kind: 'tool-pair' }, { kind: 'user' }] }], 8)
})
