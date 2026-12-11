// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'

import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, screen } from '@testing-library/react'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { makeTranslate } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'
import type { ConversationGroupData, GroupKey, GroupSnapshot, NodeKey, RenderEntry } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MessageId } from '@deepseek-ai/dsh-llm/brand'
import { PartialArguments } from '../../src/client/context-os/host-kit.tsx'
import type { ChatNode } from '../../src/client/context-os/host-kit.tsx'
import type { ChatNodeViewProps } from '../../src/client/context-os/host-kit.tsx'
import type { ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { CompactionItem } from './fixtures/host.tsx'
import { ContextInjectionRow } from './fixtures/host.tsx'
import { MessageIconActions } from './fixtures/host.tsx'
import { bindControlledDisclosure } from './fixtures/host.tsx'
import { BlockEditor, GroupDraftEditor } from '../../src/client/context-os/BlockEditor.tsx'
import { BranchDots } from '../../src/client/context-os/BranchDots.tsx'
import { makeBlockCollapseKey } from '../../src/client/context-os/ContextBlock.tsx'
import { EditActionCluster } from '../../src/client/context-os/EditActionCluster.tsx'
import { filterRawChatView } from '../../src/client/context-os/raw-projection.ts'
import { Seam } from '../../src/client/context-os/Seam.tsx'
import type { ChainNodeView, RawBranchProjection } from '../../src/client/context-os/types.ts'
import { zh } from './fixtures/locale.ts'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const t: ChatNodeViewProps['t'] = makeTranslate(zh, commonZh)

function makeChainNode(overrides: Partial<ChainNodeView> = {}): ChainNodeView {
  return {
    placementId: 'pl-1',
    nodeId: 'node-1',
    kind: 'user',
    title: '用户消息',
    pinned: true,
    omitted: false,
    updatedAt: 1_700_000_000_000,
    estimatedTokens: 20,
    body: { text: '你好' },
    ...overrides,
  }
}

describe('ContextOS R2 UI architecture', () => {
  describe('R2-1 & R2-8: EditActionCluster wings & read-only fallback', () => {
    it('shows only right Delete wing on message variant and fires delete preview', () => {
      const onEdit = vi.fn()
      const onDelete = vi.fn()
      const onHoverDelete = vi.fn()
      render(
        <EditActionCluster
          variant="message"
          size="action"
          editable
          canDelete
          onEdit={onEdit}
          onDelete={onDelete}
          onHoverDelete={onHoverDelete}
        />,
      )

      const editBtn = screen.getByRole('button', { name: '编辑' })
      expect(screen.queryByRole('button', { name: '复制片段' })).toBeNull()

      fireEvent.mouseEnter(editBtn.closest('[data-edit-cluster]')!)
      const deleteBtn = screen.getByRole('button', { name: '删除' })
      fireEvent.mouseEnter(deleteBtn)
      expect(onHoverDelete).toHaveBeenCalledWith(true)
      fireEvent.click(deleteBtn)
      expect(onDelete).toHaveBeenCalledTimes(1)
    })

    it('shows left Copy and right Delete wings on fragment variant, and preserves Copy when read-only', () => {
      const onCopy = vi.fn()
      const onDelete = vi.fn()
      const { rerender } = render(
        <EditActionCluster
          variant="fragment"
          editable
          canDelete
          onCopy={onCopy}
          onDelete={onDelete}
        />,
      )

      const cluster = screen.getByRole('button', { name: '编辑' }).closest('[data-edit-cluster]')!
      fireEvent.mouseEnter(cluster)
      fireEvent.click(screen.getByRole('button', { name: '复制片段' }))
      expect(onCopy).toHaveBeenCalledTimes(1)

      rerender(
        <EditActionCluster
          variant="fragment"
          editable={false}
          canDelete={false}
          onCopy={onCopy}
        />,
      )
      expect(screen.queryByRole('button', { name: '编辑' })).toBeNull()
      expect(screen.queryByRole('button', { name: '删除' })).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '复制片段' }))
      expect(onCopy).toHaveBeenCalledTimes(2)
    })
  })

  describe('R2-3 / R3-U6+U7: Seam 3-point controls on root and container seams', () => {
    it('renders [↑] [+] [↓] three-point slots on both top-level and inside-container seams', () => {
      const onSelectAbove = vi.fn()
      const onSelectBelow = vi.fn()
      const onInsert = vi.fn()
      const { container, rerender } = render(
        <Seam
          seamIndex={2}
          afterPlacementId="pl-1"
          hasClipboard={false}
          isActiveTarget
          onSelectAbove={onSelectAbove}
          onSelectBelow={onSelectBelow}
          onInsert={onInsert}
        />,
      )
      expect(container.querySelector('[data-seam-slot="above"]')).not.toBeNull()
      expect(container.querySelector('[data-seam-slot="insert"]')).not.toBeNull()
      expect(container.querySelector('[data-seam-slot="below"]')).not.toBeNull()
      expect(screen.getByRole('button', { name: '选择上方所有片段' })).toBeTruthy()
      expect(screen.getByRole('button', { name: '选择下方所有片段' })).toBeTruthy()
      expect(screen.getByRole('button', { name: /插入用户消息/ })).toBeTruthy()

      rerender(
        <Seam
          seamIndex={1}
          afterPlacementId={null}
          insideContainer
          hasClipboard={false}
          isActiveTarget
          onSelectAbove={onSelectAbove}
          onSelectBelow={onSelectBelow}
          onInsert={onInsert}
        />,
      )
      expect(screen.getByRole('button', { name: '选择上方所有片段' })).toBeTruthy()
      expect(screen.getByRole('button', { name: '选择下方所有片段' })).toBeTruthy()
      expect(screen.getByRole('button', { name: /插入用户消息/ })).toBeTruthy()
    })
  })

  describe('R2-4: Single controlled disclosure source', () => {
    it('syncs ContextInjectionRow open state externally while keeping uncontrolled default', () => {
      function ControlledHarness() {
        const [open, setOpen] = useState(false)
        return (
          <>
            <button type="button" onClick={() => setOpen((v) => !v)}>external-toggle</button>
            <ContextInjectionRow
              content={[{ type: 'text', text: 'injected-body-text' }]}
              source={{ kind: 'runtime' }}
              producer={{ role: 'context', label: 'runtime-context' }}
              form={null}
              t={t}
              open={open}
              onOpenChange={setOpen}
            />
          </>
        )
      }

      render(<ControlledHarness />)
      const rowBtn = screen.getByRole('button', { name: /runtime-context/ })
      expect(rowBtn.getAttribute('aria-expanded')).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: 'external-toggle' }))
      expect(rowBtn.getAttribute('aria-expanded')).toBe('true')
      fireEvent.click(rowBtn)
      expect(rowBtn.getAttribute('aria-expanded')).toBe('false')
    })

    it('syncs CompactionItem open state externally', () => {
      function ControlledSummary() {
        const [open, setOpen] = useState(false)
        return (
          <>
            <button type="button" onClick={() => setOpen((v) => !v)}>summary-toggle</button>
            <CompactionItem
              node={{
                kind: 'compaction',
                seq: 0,
                time: 0,
                summary: '摘要正文内容',
                summaryEventSeq: null,
                shadowedItemCount: 3,
                shadowedTokenCount: 120,
              }}
              title="阶段摘要"
              t={t}
              open={open}
              onOpenChange={setOpen}
            />
          </>
        )
      }

      render(<ControlledSummary />)
      const btn = screen.getByRole('button', { name: /阶段摘要/ })
      expect(btn.getAttribute('aria-expanded')).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: 'summary-toggle' }))
      expect(btn.getAttribute('aria-expanded')).toBe('true')
      expect(screen.getByText('摘要正文内容')).toBeTruthy()
    })

    it('binds root caller of bindControlledDisclosure to store while keeping sub-callers local', () => {
      const reset = createSnapshotStore(0)
      const openStore = createSnapshotStore(false)
      const onOpenChange = vi.fn((next: boolean) => { openStore.set(next) })
      const useBound = bindControlledDisclosure(reset, openStore, onOpenChange)

      function Caller({ label }: { label: string }) {
        const { expanded, toggle } = useBound()
        return (
          <button type="button" onClick={toggle}>
            {label}:{expanded ? 'open' : 'closed'}
          </button>
        )
      }

      render(
        <>
          <Caller label="root" />
          <Caller label="sub" />
        </>,
      )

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
      const dupA = makeChainNode({ placementId: 'pl-a', nodeId: 'shared-node' })
      const dupB = makeChainNode({ placementId: 'pl-b', nodeId: 'shared-node' })
      expect(makeBlockCollapseKey(dupA, false)).not.toBe(makeBlockCollapseKey(dupB, false))
      const childA = makeBlockCollapseKey(dupA, true, 'pl-owner', [{ index: 0, expectedNodeId: 'shared-node' }])
      const childB = makeBlockCollapseKey(dupB, true, 'pl-owner', [{ index: 1, expectedNodeId: 'shared-node' }])
      expect(childA).not.toBe(childB)
    })
  })

  describe('R2-6 & R2-10: BlockEditor reasoning policy and role-aware 2x2 action matrix', () => {
    it('hides reasoning add button on user nodes and allows explicit clearing of legacy reasoning', () => {
      const onCommit = vi.fn()
      const { rerender } = render(
        <BlockEditor
          node={makeChainNode({ kind: 'user', body: { text: 'hello' } })}
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(screen.queryByRole('button', { name: /\+ 编辑思考过程/ })).toBeNull()

      rerender(
        <BlockEditor
          key="legacy"
          node={makeChainNode({ kind: 'user', body: { text: 'hello', reasoning: 'old-thought' } })}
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
      const { container, rerender } = render(
        <BlockEditor
          node={makeChainNode({ kind: 'user' })}
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(container.querySelector('[data-actions-placement="footer"][data-actions-align="end"]')).not.toBeNull()
      const userPrimary = screen.getByRole('button', { name: '分支生成' })
      fireEvent.click(userPrimary)
      expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: true }, expect.any(Object))

      // Open upper menu on user right column via ArrowUp -> shows 复制并分支 & 分支
      fireEvent.keyDown(userPrimary, { key: 'ArrowUp' })
      expect(screen.getByRole('menuitem', { name: /复制并分支/ })).toBeTruthy()
      fireEvent.click(screen.getByRole('menuitem', { name: /⑂ 分支/ }))
      expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))

      // Assistant block defaults right column to 分支 (triggerRun: false), left-aligned footer; A1 pure assistant hides redundant reasoning toggle
      rerender(
        <BlockEditor
          key="asst"
          node={makeChainNode({ kind: 'assistant', body: { text: 'reply' } })}
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(container.querySelector('[data-actions-placement="footer"][data-actions-align="start"]')).not.toBeNull()
      expect(screen.queryByRole('button', { name: /\+ 编辑思考过程/ })).toBeNull()
      const asstPrimary = screen.getByRole('button', { name: '分支' })
      fireEvent.click(asstPrimary)
      expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))
      fireEvent.keyDown(asstPrimary, { key: 'ArrowUp' })
      fireEvent.click(screen.getByRole('menuitem', { name: /分支生成/ }))
      expect(onCommit).toHaveBeenLastCalledWith({ mode: 'branch', triggerRun: true }, expect.any(Object))

      // Group child edit keeps ONLY Cancel & Save in header right for context fragment
      rerender(
        <BlockEditor
          key="child"
          node={makeChainNode({ kind: 'context', placementId: undefined })}
          insideGroup
          onCommit={onCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(container.querySelector('[data-actions-placement="header"][data-actions-align="end"]')).not.toBeNull()
      expect(screen.queryByRole('button', { name: '分支' })).toBeNull()
      expect(screen.queryByRole('button', { name: '分支生成' })).toBeNull()
      expect(screen.getByRole('button', { name: '保存' })).toBeTruthy()

      // GroupDraftEditor defaults right column to 分支 (triggerRun: false) in header right with downward popover
      const onGroupCommit = vi.fn()
      rerender(
        <GroupDraftEditor
          node={makeChainNode({ kind: 'container', children: [] })}
          onCommit={onGroupCommit}
          onCancel={vi.fn()}
        />,
      )
      expect(container.querySelector('[data-actions-placement="header"][data-actions-align="end"][data-popover-side="down"]')).not.toBeNull()
      fireEvent.click(screen.getByRole('button', { name: '分支' }))
      expect(onGroupCommit).toHaveBeenCalledWith({ mode: 'branch', triggerRun: false }, expect.any(Object))
    })
  })

  describe('R2-11: Minimal BranchDots & MessageIconActions slot ordering', () => {
    it('renders only dots without arrows or 1/2 counter and supports keyboard navigation', () => {
      const onSelectTip = vi.fn()
      const { container } = render(
        <BranchDots
          siblings={{
            parentId: 'p0',
            activeIndex: 0,
            total: 2,
            items: [
              { id: 's1', nodeId: 'n1', title: '一', tipPlacementId: 'tip-1' },
              { id: 's2', nodeId: 'n2', title: '二', tipPlacementId: 'tip-2' },
            ],
          }}
          onSelectTip={onSelectTip}
        />,
      )
      expect(container.textContent).toBe('')
      const tabs = screen.getAllByRole('tab')
      expect(tabs).toHaveLength(2)
      expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
      fireEvent.keyDown(screen.getByRole('tablist'), { key: 'ArrowRight' })
      expect(onSelectTip).toHaveBeenCalledWith('tip-2')
    })

    it('places leadingActions before clock/copy and trailingActions after endInfo', () => {
      const { container } = render(
        <MessageIconActions
          text="hello"
          time={1_700_000_000_000}
          clock="end"
          leadingActions={<span data-testid="dots">DOTS</span>}
          trailingActions={<span data-testid="edit">EDIT</span>}
          t={t}
        />,
      )
      const root = container.firstElementChild as HTMLElement
      expect(root.hasAttribute('data-has-leading-actions')).toBe(true)
      const dots = screen.getByTestId('dots')
      const copyBtn = screen.getByRole('button', { name: '复制' })
      const edit = screen.getByTestId('edit')
      expect(dots.compareDocumentPosition(copyBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(copyBtn.compareDocumentPosition(edit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    })
  })

  describe('R2-12: filterRawChatView active-branch projection', () => {
    it('excludes other branch replies/tools, hides context-os-continue, recomputes ProcessGroup counts, and filters rail items', () => {
      const turn2User: ChatNode<'user'> = {
        key: 'k-u2',
        id: 'msg-u2',
        kind: 'user',
        target: 'chat',
        anchorSeq: 1,
        location: { kind: 'turn', turn: { turn: 2, status: 'closed', data: new Map() as never } },
        visibility: 'visible',
        data: {
          kind: 'user',
          messageId: 'msg-u2' as MessageId,
          seq: 1,
          time: 1000,
          content: [{ type: 'text', text: 'awa' }],
          source: { kind: 'user' },
        },
      }
      const turn2Tool: ChatNode<'tool-call'> = {
        key: 'k-t2',
        id: 'call-old',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 2,
        location: { kind: 'step', turn: { turn: 2, status: 'closed', data: new Map() as never }, step: { step: 1 } as never },
        visibility: 'visible',
        data: {
          root: {
            kind: 'tool-result',
            seq: 2,
            time: 1001,
            callId: 'call-old' as never,
            name: 'bash',
            args: PartialArguments.fromText('{}'),
            call: { name: 'bash', argsRaw: '{}' },
            callTime: 1000,
            content: [{ type: 'text', text: 'old output' }],
            isError: false,
            subCalls: [],
          },
        },
      }
      const turn2Reply: ChatNode<'assistant-step'> = {
        key: 'k-a2',
        id: 'a2',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 3,
        location: { kind: 'step', turn: { turn: 2, status: 'closed', data: new Map() as never }, step: { step: 1 } as never },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 2,
          step: 1,
          blocks: [{ kind: 'text', text: 'old branch reply' }],
          time: 1002,
          finalNode: {
            kind: 'assistant',
            seq: 3,
            messageId: 'msg-a2' as MessageId,
            time: 1002,
            turn: 2,
            step: 1,
            blocks: [{ kind: 'text', text: 'old branch reply' }],
          },
        },
      }
      const turn2Tail: ChatNode<'turn-tail'> = {
        key: 'k-tail2',
        id: 'tail2',
        kind: 'turn-tail',
        target: 'chat',
        anchorSeq: 4,
        location: { kind: 'turn', turn: { turn: 2, status: 'closed', data: new Map() as never } },
        visibility: 'visible',
        data: {
          turn: 2,
          seq: 4,
          time: 1003,
          closing: {
            status: 'settled',
            turn: 2,
            step: 1,
            blocks: [{ kind: 'text', text: 'old branch reply' }],
            time: 1002,
            finalNode: turn2Reply.data.finalNode!,
          },
          branchUnavailable: false,
        },
      }
      const continueSentinel: ChatNode<'user'> = {
        key: 'k-cont',
        id: 'msg-cont',
        kind: 'user',
        target: 'chat',
        anchorSeq: 5,
        location: { kind: 'turn', turn: { turn: 4, status: 'closed', data: new Map() as never } },
        visibility: 'visible',
        data: {
          kind: 'user',
          messageId: 'msg-cont' as MessageId,
          seq: 5,
          time: 2000,
          content: [],
          source: { kind: 'context-os-continue' },
        },
      }
      const turn4ToolKeep: ChatNode<'tool-call'> = {
        key: 'k-t4-keep',
        id: 'call-new',
        kind: 'tool-call',
        target: 'chat',
        anchorSeq: 6,
        location: { kind: 'step', turn: { turn: 4, status: 'closed', data: new Map() as never }, step: { step: 1 } as never },
        visibility: 'visible',
        data: {
          root: {
            kind: 'tool-result',
            seq: 6,
            time: 2001,
            callId: 'call-new' as never,
            name: 'read',
            args: PartialArguments.fromText('{}'),
            call: { name: 'read', argsRaw: '{}' },
            callTime: 2000,
            content: [{ type: 'text', text: 'new read' }],
            isError: false,
            subCalls: [],
          },
        },
      }
      const turn4Reply: ChatNode<'assistant-step'> = {
        key: 'k-a4',
        id: 'a4',
        kind: 'assistant-step',
        target: 'chat',
        anchorSeq: 7,
        location: { kind: 'step', turn: { turn: 4, status: 'closed', data: new Map() as never }, step: { step: 1 } as never },
        visibility: 'visible',
        data: {
          status: 'settled',
          turn: 4,
          step: 1,
          blocks: [{ kind: 'text', text: 'new branch reply' }],
          time: 2002,
          finalNode: {
            kind: 'assistant',
            seq: 7,
            messageId: 'msg-a4' as MessageId,
            time: 2002,
            turn: 4,
            step: 1,
            blocks: [{ kind: 'text', text: 'new branch reply' }],
          },
        },
      }
      const turn4Tail: ChatNode<'turn-tail'> = {
        key: 'k-tail4',
        id: 'tail4',
        kind: 'turn-tail',
        target: 'chat',
        anchorSeq: 8,
        location: { kind: 'turn', turn: { turn: 4, status: 'closed', data: new Map() as never } },
        visibility: 'visible',
        data: {
          turn: 4,
          seq: 8,
          time: 2003,
          closing: {
            status: 'settled',
            turn: 4,
            step: 1,
            blocks: [{ kind: 'text', text: 'new branch reply' }],
            time: 2002,
            finalNode: turn4Reply.data.finalNode!,
          },
          branchUnavailable: false,
        },
      }

      const allNodes: ChatNode[] = [
        turn2User, turn2Tool, turn2Reply, turn2Tail,
        continueSentinel, turn4ToolKeep, turn4Reply, turn4Tail,
      ]
      const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
      const snapshot = {
        order: allNodes.map((n) => n.key),
        nodes: {
          get: (key: string) => nodeMap.get(key),
          values: () => allNodes,
        },
        timeline: { turnOrder: [2, 4], turns: new Map() },
      } as unknown as ChatSnapshot

      const gOldKey = 'g-old' as GroupKey
      const gNewKey = 'g-new' as GroupKey
      const groups = new Map<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>([
        [gOldKey, {
          key: gOldKey,
          members: [{ kind: 'node', key: 'k-t2' as NodeKey }],
          data: { turn: 2, closed: true, summary: { counts: [{ kind: 'commands', count: 1 }], running: undefined, runningDetail: '' } },
        }],
        [gNewKey, {
          key: gNewKey,
          members: [
            { kind: 'node', key: 'k-t2' as NodeKey },
            { kind: 'node', key: 'k-t4-keep' as NodeKey },
          ],
          data: { turn: 4, closed: true, summary: { counts: [{ kind: 'commands', count: 1 }, { kind: 'read', count: 1 }], running: undefined, runningDetail: '' } },
        }],
      ])

      const entries: readonly RenderEntry[] = [
        { kind: 'node', key: 'k-u2' as NodeKey },
        { kind: 'group', key: gOldKey },
        { kind: 'node', key: 'k-a2' as NodeKey },
        { kind: 'node', key: 'k-tail2' as NodeKey },
        { kind: 'node', key: 'k-cont' as NodeKey },
        { kind: 'group', key: gNewKey },
        { kind: 'node', key: 'k-a4' as NodeKey },
        { kind: 'node', key: 'k-tail4' as NodeKey },
      ]

      const projection: RawBranchProjection = {
        revision: 5,
        cursorId: 'pl-4',
        ownedMessageIds: ['msg-a4'],
        clonedInputMessageIds: ['msg-u2'],
        ownedCallIds: ['call-new'],
        ownedTurnSteps: ['4:1'],
        activeRunningTurn: null,
      }

      const filtered = filterRawChatView({
        projection,
        entries,
        order: snapshot.order,
        chatSnapshot: snapshot,
        readGroup: (k) => groups.get(k),
        turnNavigationItems: [
          { turn: 2, anchorKey: 'k-u2', prompt: 'awa', response: 'old branch reply' },
          { turn: 4, anchorKey: 'k-cont', prompt: '', response: 'new branch reply' },
        ],
      })

      // Old group dropped, old reply & tail dropped, context-os-continue dropped
      expect(filtered.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
        'k-u2',
        'group:g-new',
        'k-a4',
        'k-tail4',
      ])
      // Group g-new filtered down to only call-new with recomputed count = read: 1
      const filteredNewGroup = filtered.filteredGroups.get(gNewKey)
      expect(filteredNewGroup?.members.map((m) => m.key)).toEqual(['k-t4-keep'])
      expect(filteredNewGroup?.data.summary.counts).toEqual([{ kind: 'read', count: 1 }])
      // Navigator turn 4 anchor re-pointed away from hidden k-cont to visible group:g-new
      expect(filtered.railItems.map((r) => r.turn)).toEqual([2, 4])
      expect(filtered.railItems[1]?.anchor).toEqual({ kind: 'loaded', key: 'group:g-new' })
    })
  })
})
