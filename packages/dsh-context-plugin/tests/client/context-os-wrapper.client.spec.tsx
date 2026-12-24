import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ContextOsChatExtensionWrapper, createContextOsChatExtension } from '../../src/client/context-os/ContextOsChatExtension.tsx'
import * as stateModule from '../../src/client/context-os/useContextState.ts'
import { HostKitProvider } from '../../src/client/context-os/host-kit.tsx'
import { createSettingsPages } from '../../src/client/ContextSettings.tsx'
import { createHandleVisibilityPreference } from '../../src/client/HandleVisibilitySetting.tsx'
import { testHostKit } from './fixtures/host.tsx'
import { CompactNotice } from '../../src/client/context-os/CompactNotice.tsx'
import { act } from '@testing-library/react'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const snapshot = { order: [], nodes: { values: () => [], get: () => undefined }, timeline: {turnOrder: [], turns: new Map()}, navigation: {items: () => []} }
const input = {sessionId: 'wrapper-session', running: false, blank: false, sessionRow: undefined, agentPreset: undefined, chatSnapshot: snapshot, entries: [], order: [], turnNavigationItems: []} as any

describe('ContextOS chat extension host boundary', () => {
  it('keeps native rendering untouched when ContextOS is unavailable', () => {
    vi.spyOn(stateModule, 'useContextState').mockReturnValue({available: false, state: null, effectiveMode: 'raw'} as any)
    const child = vi.fn(() => <div>Native chat</div>)
    render(<ContextOsChatExtensionWrapper input={input} hostKit={testHostKit}>{child}</ContextOsChatExtensionWrapper>)
    expect(child).toHaveBeenCalledWith(null)
    expect(screen.getByText('Native chat')).toBeTruthy()
    expect(createContextOsChatExtension()).toMatchObject({id: 'dsh-context-os', priority: 10})
  })
  it('supplies ordered context scrolling and explicitly wraps the flow with the host kit', () => {
    const state = {sessionId: input.sessionId, exists: true, revision: 1, chain: [], capabilities: {editable: true, driver: 'native'}, traceCount: 0}
    vi.spyOn(stateModule, 'useContextState').mockReturnValue({available: true, state, effectiveMode: 'context', setState: vi.fn(), refresh: vi.fn()} as any)
    let override: any
    render(<ContextOsChatExtensionWrapper input={input} hostKit={testHostKit}>{value => {override = value; return <div>Context chat</div>}}</ContextOsChatExtensionWrapper>)
    expect(override.scrollOverride).toMatchObject({order: [], disableHistoryPaging: true, disableDeferCollapse: true, firstSeq: null})
    expect(override.hideLoadOlder).toBe(true)
    const flow = override.renderFlow({}, testHostKit)
    expect(flow.type).toBe(HostKitProvider)
    expect(flow.props.kit).toBe(testHostKit)
    expect(flow.props.children.props.contextOs.state).toBe(state)
  })
})

it('opens the shared settings from a collapsed toolbar and reads the form only on demand', async () => {
  const state = { sessionId: input.sessionId, exists: true, chain: [], revision: 1, traceCount: 18 }
  vi.spyOn(stateModule, 'useContextState').mockReturnValue({available: true, state, effectiveMode: 'context'} as any)
  const view = { writable: true, namespaces: [{ ns: 'dsh-context-os', value: { compactKeepRecentTurns: 2 }, revision: 3 }] }
  const mutate = vi.fn().mockResolvedValue(true)
  const getForm = vi.fn(() => ({
    get: () => ({ getSnapshot: () => ({ status: 'loading' as const, value: undefined, writable: false, revision: undefined }), subscribe: () => () => {}, mutate }),
    describe: () => ({ getSnapshot: () => ({ view }), subscribe: () => () => {} }),
  }))
  const { QuickSettings } = createSettingsPages(createHandleVisibilityPreference(), getForm)
  const { Wrapper } = createContextOsChatExtension(QuickSettings)
  render(<Wrapper hostKit={testHostKit} input={input}>{view => view?.renderFloatingBar?.() ?? null}</Wrapper>)
  const trigger = screen.getByRole('button', { name: '上下文视图控制' })
  expect(screen.queryByRole('toolbar')).toBeNull()
  fireEvent.pointerEnter(trigger)
  expect(screen.getByRole('toolbar').getAttribute('aria-orientation')).toBe('vertical')
  expect(screen.getByText('18')).toBeTruthy()
  fireEvent.pointerLeave(trigger.parentElement!)
  expect(screen.queryByRole('toolbar')).toBeNull()
  fireEvent.click(trigger)
  expect(getForm).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'ContextOS 设置' }))
  expect(screen.getByRole('switch', { name: '始终显示把手' })).toBeTruthy()
  expect(screen.getByRole('tabpanel', { name: '显示' }).textContent).toMatch(/4 行.*12 行/)
  expect(screen.queryByRole('button', { name: '保存设置' })).toBeNull()
  fireEvent.click(screen.getByRole('tab', { name: '功能' }))
  fireEvent.change(screen.getByLabelText('手动压缩保留的最近轮数'), { target: { value: '0' } })
  fireEvent.change(screen.getByLabelText('自动压缩阈值（Token）'), { target: { value: '250000' } })
  fireEvent.click(screen.getByLabelText('删除时跳过已钉住的内容'))
  fireEvent.click(screen.getByText('压缩提示词'))
  fireEvent.change(screen.getByLabelText('压缩附加要求'), { target: { value: '保留测试结果' } })
  fireEvent.click(screen.getByText('上下文注入', { selector: 'summary' }))
  fireEvent.click(screen.getByRole('button', { name: /时间提醒/ }))
  fireEvent.click(screen.getByRole('menuitem', { name: '仅用户' }))
  fireEvent.click(screen.getByRole('tab', { name: '显示' }))
  fireEvent.click(screen.getByRole('switch', { name: '始终显示把手' }))
  expect(mutate).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('tab', { name: '功能' }))
  expect(screen.getByRole('textbox', { name: '压缩附加要求' })).toHaveProperty('value', '保留测试结果')
  fireEvent.click(screen.getByText('保存设置'))
  await screen.findByText('已保存')
  expect(mutate).toHaveBeenCalledWith(expect.arrayContaining([
    { op: 'set', path: ['compactKeepRecentTurns'], value: 0 },
    { op: 'set', path: ['autoCompactThresholdTokens'], value: 250000 },
    { op: 'set', path: ['compactInstruction'], value: '保留测试结果' },
    { op: 'set', path: ['timeNotice'], value: 'user' },
    { op: 'set', path: ['deleteSkipsPinned'], value: true },
  ]), 3)
  fireEvent.click(screen.getByRole('button', { name: '关闭设置' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

it('refreshes on compact completion even when the pending notice was dismissed', () => {
  const command = { commandId: 'compact-test', name: 'compact', time: Date.now(), outcome: null }
  let node: any = { kind: 'manual-compaction', data: { command } }
  let notify = () => {}
  const source = { getSnapshot: () => node, subscribe: (fn: () => void) => { notify = fn; return () => {} } }
  const chat = { order: ['compact'], nodes: { get: source.getSnapshot, source: () => source } }
  const refresh = vi.fn()
  render(<CompactNotice state={{ sessionId: 'notice-test', chain: [] } as any} chat={chat as any} navigate={vi.fn()} refresh={refresh} />)
  fireEvent.click(screen.getByRole('button', { name: '关闭压缩提示' }))
  act(() => {
    node = { ...node, data: { command: { ...command, outcome: { kind: 'success', sourceEventSeq: 4 } } } }
    notify()
  })
  expect(refresh).toHaveBeenCalledWith(true)
  expect(screen.queryByRole('status')).toBeNull()
})
