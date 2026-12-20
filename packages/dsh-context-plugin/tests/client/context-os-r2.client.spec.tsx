// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { render } from './fixtures/render.tsx'
import { bindControlledDisclosure } from './fixtures/host.tsx'
import { makeChainNode } from './fixtures/context-flow.tsx'
import { BlockEditor, GroupDraftEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { makeBlockCollapseKey } from '../../src/client/context-os/ContextBlock.tsx'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Controlled disclosure & BlockEditor commit contracts', () => {
  it('binds root caller of bindControlledDisclosure to store while keeping sub-callers local', () => {
    const reset = createSnapshotStore(0)
    const openStore = createSnapshotStore(false)
    const onOpenChange = vi.fn((next: boolean) => { openStore.set(next) })
    const useBound = bindControlledDisclosure(reset, openStore, onOpenChange)

    function Caller({ label }: { label: string }) {
      const { expanded, toggle } = useBound()
      return <button type="button" onClick={toggle}>{label}:{expanded ? 'open' : 'closed'}</button>
    }

    render(<><Caller label="root" /><Caller label="sub" /></>)
    expect(screen.getByRole('button', { name: 'root:closed' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'sub:closed' })).toBeTruthy()

    act(() => { openStore.set(true) })
    expect(screen.getByRole('button', { name: 'root:open' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'sub:closed' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'sub:closed' }))
    expect(screen.getByRole('button', { name: 'sub:open' })).toBeTruthy()
    expect(onOpenChange).not.toHaveBeenCalled()
  })

  it('generates distinct collapse keys for duplicate nodeIds at different occurrences', () => {
    const dupA = makeChainNode({ placementId: 'pl-a', nodeId: 'shared-node', pinned: true })
    const dupB = makeChainNode({ placementId: 'pl-b', nodeId: 'shared-node', pinned: true })
    expect(makeBlockCollapseKey(dupA, false)).not.toBe(makeBlockCollapseKey(dupB, false))
    const childA = makeBlockCollapseKey(dupA, true, 'pl-owner', [{ index: 0, expectedNodeId: 'shared-node' }])
    const childB = makeBlockCollapseKey(dupB, true, 'pl-owner', [{ index: 1, expectedNodeId: 'shared-node' }])
    expect(childA).not.toBe(childB)
  })

  it('hides reasoning add button on user nodes and allows explicit clearing of legacy reasoning', () => {
    const onCommit = vi.fn()
    const { rerender } = render(
      <BlockEditor
        node={makeChainNode({ kind: 'user', pinned: true, body: { text: 'hello' } })}
        onCommit={onCommit}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /\+ 编辑思考过程/ })).toBeNull()

    rerender(
      <BlockEditor
        key="legacy"
        node={makeChainNode({ kind: 'user', pinned: true, body: { text: 'hello', reasoning: 'old-thought' } })}
        onCommit={onCommit}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.getByDisplayValue('old-thought')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '清空' }))
    fireEvent.click(screen.getByRole('button', { name: '保存' }))
    expect(onCommit).toHaveBeenCalledWith(
      { mode: 'save', triggerRun: false },
      expect.objectContaining({ text: 'hello', reasoning: '' }),
    )
  })

  it('uses 分支生成 as default for user, 分支 as default for assistant/group, and Save-only insideGroup', () => {
    const onCommit = vi.fn()
    const { rerender } = render(
      <BlockEditor node={makeChainNode({ kind: 'user', pinned: true })} onCommit={onCommit} onCancel={vi.fn()} />,
    )
    const userPrimary = screen.getByRole('button', { name: '分支生成' })
    fireEvent.click(userPrimary)
    expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: true }, expect.any(Object))

    fireEvent.keyDown(userPrimary, { key: 'ArrowDown' })
    expect(screen.getByRole('menuitem', { name: /复制并分支/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: /⑂ 分支/ }))
    expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))

    rerender(
      <BlockEditor
        key="asst"
        node={makeChainNode({ kind: 'assistant', pinned: true, body: { text: 'reply' } })}
        onCommit={onCommit}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: /\+ 编辑思考过程/ })).toBeNull()
    const asstPrimary = screen.getByRole('button', { name: '分支' })
    fireEvent.click(asstPrimary)
    expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))
    fireEvent.keyDown(asstPrimary, { key: 'ArrowDown' })
    fireEvent.click(screen.getByRole('menuitem', { name: /分支生成/ }))
    expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: true }, expect.any(Object))

    rerender(
      <BlockEditor
        key="child"
        node={makeChainNode({ kind: 'context', placementId: undefined, pinned: true })}
        insideGroup
        onCommit={onCommit}
        onCancel={vi.fn()}
      />,
    )
    expect(screen.queryByRole('button', { name: '分支' })).toBeNull()
    expect(screen.queryByRole('button', { name: '分支生成' })).toBeNull()
    expect(screen.getByRole('button', { name: '保存' })).toBeTruthy()

    const onGroupCommit = vi.fn()
    rerender(
      <GroupDraftEditor
        node={makeChainNode({ kind: 'container', pinned: true, children: [] })}
        onCommit={onGroupCommit}
        onCancel={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: '分支' }))
    expect(onGroupCommit).toHaveBeenCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))
  })
})
