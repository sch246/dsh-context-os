import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { DefaultPinSettings, type DefaultPinSettingsProps } from '../../src/client/DefaultPinSettings.tsx'
import { zh } from '../../src/client/default-pin-settings-locales.ts'

afterEach(cleanup)

it('defaults new compression groups to pinned and allows disabling just that rule', async () => {
  const mutate = vi.fn().mockResolvedValue(true)
  const state = { status: 'ready' as const, value: {}, revision: 1, writable: true }
  render(<DefaultPinSettings view="page" form={{ state, mutate }} t={key => zh[key]} />)
  const checkbox = screen.getByRole('checkbox', { name: '压缩组' }) as HTMLInputElement
  expect(checkbox.checked).toBe(true)
  fireEvent.click(checkbox)
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'))
  expect(mutate).toHaveBeenCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [{ kind: 'system' }, { kind: 'user' }] }], 1)
})

it('edits and saves rule lists with the accepted revision, retaining drafts on refused writes', async () => {
  const mutate = vi.fn().mockResolvedValue(true)
  const state = { status: 'ready' as const, value: { defaultPinRules: [{ kind: 'system' }, { kind: 'user' }] }, revision: 7, writable: true }
  const props: DefaultPinSettingsProps = { view: 'page', form: { state, mutate }, t: key => zh[key] }
  const { rerender } = render(<DefaultPinSettings {...props} />)
  expect(screen.getByRole('switch', { name: zh.deleteSkipsPinned }).getAttribute('aria-checked')).toBe('false')
  const rule = (name: string) => screen.getByRole('checkbox', { name }) as HTMLInputElement
  expect(screen.getAllByRole('checkbox')).toHaveLength(7)
  expect(rule('压缩组').checked).toBe(false)
  expect(rule('系统').checked).toBe(true)
  expect(rule('用户').checked).toBe(true)
  fireEvent.click(rule('系统'))
  fireEvent.click(rule('用户'))
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [] }], 7)
  state.revision = 8
  state.value.defaultPinRules = []
  rerender(<DefaultPinSettings {...props} />)
  fireEvent.click(rule('工具调用与结果'))
  mutate.mockResolvedValueOnce(false)
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('保存失败'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [{ kind: 'tool-pair' }] }], 8)
  expect(rule('工具调用与结果').checked).toBe(true)
  mutate.mockRejectedValueOnce(new Error('offline'))
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(mutate).toHaveBeenCalledTimes(3))
  await waitFor(() => expect(screen.getByRole('button', { name: '保存设置' }).hasAttribute('disabled')).toBe(false))
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(screen.getByRole('status').textContent).toContain('已保存'))
  state.revision = 9
  state.value.defaultPinRules = [{ kind: 'assistant' }]
  rerender(<DefaultPinSettings {...props} />)
  fireEvent.click(rule('用户'))
  mutate.mockResolvedValueOnce(false)
  fireEvent.click(screen.getByRole('button', { name: '保存设置' }))
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('保存失败'))
  expect(mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['defaultPinRules'], value: [{ kind: 'tool-pair' }, { kind: 'user' }] }], 8)
})
