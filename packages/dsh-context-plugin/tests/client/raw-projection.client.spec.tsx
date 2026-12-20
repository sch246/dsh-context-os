// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, screen } from '@testing-library/react'
import type { ConversationGroupData, GroupKey, GroupSnapshot, NodeKey, RenderEntry } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MessageId } from '@deepseek-ai/dsh-llm/brand'
import { PartialArguments, type ChatNode, type ChatSnapshot } from '../../src/client/context-os/host-kit.tsx'
import { clearAvailableToolsCache } from '../../src/client/context-os/api.ts'
import {
  buildNativeAssistantNode,
  buildNativeToolPairNode,
  getLiveNodeIndex,
  getLiveNodeIndexForSnapshot,
} from '../../src/client/context-os/native-adapters.ts'
import { deriveFallbackRawProjection, filterRawChatView } from '../../src/client/context-os/raw-projection.ts'
import { extractVisibleScrollOrder, reconcileContextFlowItems } from '../../src/client/context-os/reconcile-step.ts'
import type { ChainNodeView, RawBranchProjection } from '../../src/client/context-os/types.ts'
import { zh } from './fixtures/locale.ts'
import { makeChainNode, renderContextFlow } from './fixtures/context-flow.tsx'

afterEach(() => {
  cleanup()
  clearAvailableToolsCache()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('Raw projection, retry isolation & live-native reconciliation', () => {
  it('excludes other branch replies/tools, hides context-os-continue, recomputes ProcessGroup counts, and re-points rail anchors', () => {
    const mkTurn = (turn: number) => ({ turn, status: 'closed' as const, data: new Map() as never })
    const mkUser = (key: string, id: string, turn: number, text: string, source: Record<string, unknown>): ChatNode<'user'> => ({
      key, id, kind: 'user', target: 'chat', anchorSeq: turn * 10,
      location: { kind: 'turn', turn: mkTurn(turn) }, visibility: 'visible',
      data: { kind: 'user', messageId: id as MessageId, seq: turn * 10, time: turn * 1000, content: text ? [{ type: 'text', text }] : [], source: source as never },
    })
    const mkTool = (key: string, callId: string, turn: number, name: string): ChatNode<'tool-call'> => ({
      key, id: callId, kind: 'tool-call', target: 'chat', anchorSeq: turn * 10 + 1,
      location: { kind: 'step', turn: mkTurn(turn), step: { step: 1 } as never }, visibility: 'visible',
      data: {
        root: {
          kind: 'tool-result', seq: turn * 10 + 1, time: turn * 1000 + 1, callId: callId as never, name,
          args: PartialArguments.fromText('{}'), call: { name, argsRaw: '{}' }, callTime: turn * 1000,
          content: [{ type: 'text', text: `${name}-out` }], isError: false, subCalls: [],
        },
      },
    })
    const mkReplyAndTail = (turn: number, suffix: string, text: string): [ChatNode<'assistant-step'>, ChatNode<'turn-tail'>] => {
      const finalNode = { kind: 'assistant' as const, seq: turn * 10 + 2, messageId: `msg-a${suffix}` as MessageId, time: turn * 1000 + 2, turn, step: 1, blocks: [{ kind: 'text' as const, text }] }
      const closing = { status: 'settled' as const, turn, step: 1, blocks: [{ kind: 'text' as const, text }], time: turn * 1000 + 2, finalNode }
      return [
        { key: `k-a${suffix}`, id: `a${suffix}`, kind: 'assistant-step', target: 'chat', anchorSeq: turn * 10 + 2, location: { kind: 'step', turn: mkTurn(turn), step: { step: 1 } as never }, visibility: 'visible', data: closing },
        { key: `k-tail${suffix}`, id: `tail${suffix}`, kind: 'turn-tail', target: 'chat', anchorSeq: turn * 10 + 3, location: { kind: 'turn', turn: mkTurn(turn) }, visibility: 'visible', data: { turn, seq: turn * 10 + 3, time: turn * 1000 + 3, closing, branchUnavailable: false } },
      ]
    }
    const [turn2Reply, turn2Tail] = mkReplyAndTail(2, '2', 'old branch reply')
    const [turn4Reply, turn4Tail] = mkReplyAndTail(4, '4', 'new branch reply')
    const allNodes: ChatNode[] = [
      mkUser('k-u2', 'msg-u2', 2, 'awa', { kind: 'user' }),
      mkTool('k-t2', 'call-old', 2, 'bash'), turn2Reply, turn2Tail,
      mkUser('k-cont', 'msg-cont', 4, '', { kind: 'context-os-continue' }),
      mkTool('k-t4-keep', 'call-new', 4, 'read'), turn4Reply, turn4Tail,
    ]
    const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
    const snapshot = {
      order: allNodes.map((n) => n.key),
      nodes: { get: (k: string) => nodeMap.get(k), values: () => allNodes },
      timeline: { turnOrder: [2, 4], turns: new Map() },
    } as unknown as ChatSnapshot
    const gOldKey = 'g-old' as GroupKey
    const gNewKey = 'g-new' as GroupKey
    const groups = new Map<GroupKey, GroupSnapshot<ConversationGroupData<'chat'>>>([
      [gOldKey, { key: gOldKey, members: [{ kind: 'node', key: 'k-t2' as NodeKey }], data: { turn: 2, closed: true, summary: { counts: [{ kind: 'commands', count: 1 }], running: undefined, runningDetail: '' } } }],
      [gNewKey, { key: gNewKey, members: [{ kind: 'node', key: 'k-t2' as NodeKey }, { kind: 'node', key: 'k-t4-keep' as NodeKey }], data: { turn: 4, closed: true, summary: { counts: [{ kind: 'commands', count: 1 }, { kind: 'read', count: 1 }], running: undefined, runningDetail: '' } } }],
    ])
    const entries: readonly RenderEntry[] = [
      { kind: 'node', key: 'k-u2' as NodeKey }, { kind: 'group', key: gOldKey },
      { kind: 'node', key: 'k-a2' as NodeKey }, { kind: 'node', key: 'k-tail2' as NodeKey },
      { kind: 'node', key: 'k-cont' as NodeKey }, { kind: 'group', key: gNewKey },
      { kind: 'node', key: 'k-a4' as NodeKey }, { kind: 'node', key: 'k-tail4' as NodeKey },
    ]
    const filtered = filterRawChatView({
      projection: { revision: 5, cursorId: 'pl-4', ownedMessageIds: ['msg-a4'], clonedInputMessageIds: ['msg-u2'], ownedCallIds: ['call-new'], ownedTurnSteps: ['4:1'], activeRunningTurn: null },
      entries, order: snapshot.order, chatSnapshot: snapshot, readGroup: (k) => groups.get(k),
      turnNavigationItems: [
        { turn: 2, anchorKey: 'k-u2', prompt: 'awa', response: 'old branch reply' },
        { turn: 4, anchorKey: 'k-cont', prompt: '', response: 'new branch reply' },
      ],
    })
    expect(filtered.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual(['k-u2', 'group:g-new', 'k-a4', 'k-tail4'])
    const filteredNewGroup = filtered.filteredGroups.get(gNewKey)
    expect(filteredNewGroup?.members.map((m) => m.key)).toEqual(['k-t4-keep'])
    expect(filteredNewGroup?.data.summary.counts).toEqual([{ kind: 'read', count: 1 }])
    expect(filtered.railItems.map((r) => r.turn)).toEqual([2, 4])
    expect(filtered.railItems[1]?.anchor).toEqual({ kind: 'loaded', key: 'group:g-new' })
  })

  it('retains idle active-branch model-retry and turn-error rows without leaking foreign branches', () => {
    const userTurn1 = makeChainNode({
      placementId: 'pl-u1',
      nodeId: 'n-u1',
      kind: 'user',
      body: { text: '你好' },
      origin: { turn: 1, seq: 1 },
    })
    const activeRetry = {
      key: 'retry:1:1',
      id: 'retry-1',
      kind: 'model-retry',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: { turn: 1, attempt: 2, maxAttempts: 5, delayMs: 1000, error: '503' },
    } as unknown as ChatNode
    const activeError = {
      key: 'err:1',
      id: 'err-1',
      kind: 'turn-error',
      target: 'chat',
      anchorSeq: 3,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: { turn: 1, error: '503 model_not_found' },
    } as unknown as ChatNode
    const foreignUser = {
      key: 'user:2',
      id: 'user-2',
      kind: 'user',
      target: 'chat',
      anchorSeq: 10,
      location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
      visibility: 'visible',
      data: { turn: 2, messageId: 'foreign-msg-2' },
    } as unknown as ChatNode
    const foreignError = {
      key: 'err:2',
      id: 'err-2',
      kind: 'turn-error',
      target: 'chat',
      anchorSeq: 11,
      location: { kind: 'turn', turn: { turn: 2, status: 'closed' } },
      visibility: 'visible',
      data: { turn: 2, error: 'foreign branch error' },
    } as unknown as ChatNode

    const snapshot = {
      order: [activeRetry.key, activeError.key, foreignUser.key, foreignError.key],
      nodes: new Map<string, ChatNode>([
        [activeRetry.key, activeRetry],
        [activeError.key, activeError],
        [foreignUser.key, foreignUser],
        [foreignError.key, foreignError],
      ]),
      locations: { getTurn: () => [] },
      timeline: {
        turnOrder: [1, 2],
        turns: new Map([
          [1, { turn: 1, status: 'closed' }],
          [2, { turn: 2, status: 'closed' }],
        ]),
      },
    } as unknown as ChatSnapshot

    const reconciled = reconcileContextFlowItems({
      chain: [userTurn1],
      chatSnapshot: snapshot,
      running: false,
    })
    const liveKeys = reconciled
      .filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')
      .map((it) => it.chatNodeKey)

    expect(liveKeys).toEqual(['retry:1:1', 'err:1'])
    // Diagnostic rows stay anchored on turn 1 rather than creating blank navigator turns
    const scrollOrder = extractVisibleScrollOrder(reconciled)
    expect(scrollOrder.turns.map((item) => item.turn)).toEqual([1])
    expect(scrollOrder.turnByOccurrenceKey.get('live:retry:1:1')).toBe(1)
    expect(scrollOrder.turnByOccurrenceKey.get('live:err:1')).toBe(1)
  })

  it('reconciles 1:N atomic step commit [reasoning, tool-pair #1, tool-pair #2] deduplicating settled step 1 while preserving streaming step 2', () => {
    const userTurn1 = makeChainNode({
      placementId: 'pl-u1',
      nodeId: 'n-u1',
      kind: 'user',
      origin: { turn: 1, messageId: 'msg-u1' },
      body: { text: '查一下两个文件' },
    })
    const step1Reasoning = makeChainNode({
      placementId: 'pl-r1',
      stepId: 'step-1',
      nodeId: 'n-r1',
      kind: 'reasoning',
      title: '思考过程',
      origin: { turn: 1, step: 1, messageId: 'msg-s1' },
      body: { text: '同时调用两个工具' },
    })
    const step1Pair1 = makeChainNode({
      placementId: 'pl-tp1',
      stepId: 'step-1',
      nodeId: 'n-tp1',
      kind: 'tool-pair',
      title: 'read_file',
      origin: { turn: 1, step: 1, callIds: ['call_1'] },
      body: {
        toolPair: {
          call: { callId: 'call_1', name: 'read_file', arguments: '{"path":"a.ts"}' },
          result: { callId: 'call_1', name: 'read_file', content: 'A', estimatedTokens: 5 },
        },
      },
    })
    const step1Pair2 = makeChainNode({
      placementId: 'pl-tp2',
      stepId: 'step-1',
      nodeId: 'n-tp2',
      kind: 'tool-pair',
      title: 'grep',
      origin: { turn: 1, step: 1, callIds: ['call_2'] },
      body: {
        toolPair: {
          call: { callId: 'call_2', name: 'grep', arguments: '{"pattern":"x"}' },
          result: { callId: 'call_2', name: 'grep', content: 'X', estimatedTokens: 5 },
        },
      },
    })

    const liveUser = {
      key: 'user:1',
      id: 'user-1',
      kind: 'user',
      target: 'chat',
      anchorSeq: 1,
      location: { kind: 'turn', turn: { turn: 1, status: 'open' } },
      visibility: 'visible',
      data: { messageId: 'msg-u1', content: [{ type: 'text', text: '查一下两个文件' }] },
    } as unknown as ChatNode
    const settledAsstStep1 = {
      key: 'asst:1:1',
      id: 'asst-1-1',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 1,
        step: 1,
        blocks: [{ kind: 'reasoning', text: '同时调用两个工具' }],
        finalNode: { messageId: 'msg-s1' },
      },
    } as unknown as ChatNode
    const settledTool1 = {
      key: 'tool:call_1',
      id: 'call_1',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 3,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
      visibility: 'visible',
      data: { root: { kind: 'tool-result', callId: 'call_1', name: 'read_file', content: [{ type: 'text', text: 'A' }], isError: false, subCalls: [] } },
    } as unknown as ChatNode
    const settledTool2 = {
      key: 'tool:call_2',
      id: 'call_2',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 4,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 1 } },
      visibility: 'visible',
      data: { root: { kind: 'tool-result', callId: 'call_2', name: 'grep', content: [{ type: 'text', text: 'X' }], isError: false, subCalls: [] } },
    } as unknown as ChatNode
    const streamingAsstStep2 = {
      key: 'asst:1:2',
      id: 'asst-1-2',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 5,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
      visibility: 'visible',
      data: {
        status: 'running',
        turn: 1,
        step: 2,
        blocks: [{ kind: 'text', text: '正在整理结果…' }],
      },
    } as unknown as ChatNode
    const runningTool3 = {
      key: 'tool:call_3',
      id: 'call_3',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 6,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
      visibility: 'visible',
      data: { root: { callId: 'call_3', name: 'bash', turn: 1, step: 2, subCalls: [] } },
    } as unknown as ChatNode

    const snapshot = {
      order: [liveUser.key, settledAsstStep1.key, settledTool1.key, settledTool2.key, streamingAsstStep2.key, runningTool3.key],
      nodes: new Map<string, ChatNode>([
        [liveUser.key, liveUser],
        [settledAsstStep1.key, settledAsstStep1],
        [settledTool1.key, settledTool1],
        [settledTool2.key, settledTool2],
        [streamingAsstStep2.key, streamingAsstStep2],
        [runningTool3.key, runningTool3],
      ]),
      locations: { getTurn: () => [liveUser.key, settledAsstStep1.key, settledTool1.key, settledTool2.key, streamingAsstStep2.key, runningTool3.key] },
      timeline: {
        turnOrder: [1],
        turns: new Map([[1, { turn: 1, status: 'open' }]]),
      },
    } as unknown as ChatSnapshot

    const reconciled = reconcileContextFlowItems({
      chain: [userTurn1, step1Reasoning, step1Pair1, step1Pair2],
      chatSnapshot: snapshot,
      running: true,
    })

    const committed = reconciled.filter((it): it is Extract<ReconciledFlowItem, { kind: 'committed' }> => it.kind === 'committed')
    const live = reconciled.filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')

    expect(committed.map((c) => c.occurrenceKey)).toEqual([
      'origin:msg:msg-u1',
      'origin:reasoning:1:1',
      'origin:call:call_1',
      'origin:call:call_2',
    ])
    // Settled step 1 assistant-step & both tool-calls are completely deduplicated;
    // streaming step 2 assistant-step and running tool-call #3 are preserved untouched!
    expect(live.map((l) => l.chatNodeKey)).toEqual(['asst:1:2', 'tool:call_3'])
  })

  it('filters partial assistant-step blocks by atomic ownership and derives TurnNavigator previews strictly from filtered nodes', () => {
    const userNode = {
      key: 'k-u1',
      id: 'u1',
      kind: 'user',
      target: 'chat',
      anchorSeq: 1,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: { messageId: 'msg-u1', content: [{ type: 'text', text: '隐藏前的问题' }] },
    } as unknown as ChatNode
    const asstStep = {
      key: 'k-a1',
      id: 'a1',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 1,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '私密思考步骤' },
          { kind: 'text', text: '最终文本回复' },
        ],
        finalNode: {
          kind: 'assistant',
          messageId: 'msg-a1',
          blocks: [
            { kind: 'reasoning', text: '私密思考步骤' },
            { kind: 'text', text: '最终文本回复' },
          ],
        },
      },
    } as unknown as ChatNode
    const toolNode = {
      key: 'k-t1',
      id: 'call-1',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 3,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        root: {
          kind: 'tool-result',
          callId: 'call-1',
          name: 'read_file',
          call: { name: 'read_file', argsRaw: '{}' },
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
          subCalls: [],
        },
      },
    } as unknown as ChatNode
    const tailNode = {
      key: 'k-tail1',
      id: 'tail1',
      kind: 'turn-tail',
      target: 'chat',
      anchorSeq: 4,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: {
        turn: 1,
        closing: {
          turn: 1,
          step: 1,
          blocks: [{ kind: 'text', text: '最终文本回复' }],
          finalNode: { messageId: 'msg-a1' },
        },
      },
    } as unknown as ChatNode

    const allNodes = [userNode, asstStep, toolNode, tailNode]
    const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
    const snapshot = {
      order: allNodes.map((n) => n.key),
      nodes: { get: (k: string) => nodeMap.get(k), values: () => allNodes },
      timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
    } as unknown as ChatSnapshot

    const procGroupKey = 'g-1' as GroupKey
    const procGroup: GroupSnapshot<ConversationGroupData<'chat'>> = {
      key: procGroupKey,
      members: [
        { kind: 'node', key: 'k-a1' as NodeKey, groupPart: 'reasoning' },
        { kind: 'node', key: 'k-t1' as NodeKey },
      ],
      data: {
        turn: 1,
        closed: true,
        summary: {
          counts: [{ kind: 'read', count: 1 }],
          running: undefined,
          runningDetail: '',
        },
      },
    }
    const entries: readonly RenderEntry[] = [
      { kind: 'node', key: 'k-u1' as NodeKey },
      { kind: 'group', key: procGroupKey },
      { kind: 'node', key: 'k-a1' as NodeKey, groupPart: 'response' },
      { kind: 'node', key: 'k-tail1' as NodeKey },
    ]
    const unfilteredNav = [
      { turn: 1, anchorKey: 'k-u1', prompt: '隐藏前的问题', response: '最终文本回复' },
    ]

    // Case 1: Only tool-pair remains on active branch (reasoning, assistant text, and user are shadowed)
    const toolOnlyView = filterRawChatView({
      projection: {
        revision: 2,
        cursorId: 'pl-t1',
        ownedMessageIds: [],
        clonedInputMessageIds: [],
        ownedCallIds: ['call-1'],
        ownedTurnSteps: ['1:1'],
        ownedReasoningTurnSteps: [],
        ownedAssistantTurnSteps: [],
        activeRunningTurn: null,
      },
      entries,
      order: snapshot.order,
      chatSnapshot: snapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    expect(toolOnlyView.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual(['group:g-1'])
    expect(toolOnlyView.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-t1'])
    expect(toolOnlyView.order).toEqual(['k-t1'])
    expect(toolOnlyView.loadedTurns).toEqual([
      { turn: 1, anchorKey: 'group:g-1', prompt: '', response: '' },
    ])

    // Case 2: Only assistant text remains (reasoning shadowed) -> filteredNodes strips reasoning block
    const textOnlyView = filterRawChatView({
      projection: {
        revision: 3,
        cursorId: 'pl-a1',
        ownedMessageIds: ['msg-u1', 'msg-a1'],
        clonedInputMessageIds: [],
        ownedCallIds: ['call-1'],
        ownedTurnSteps: ['1:1'],
        ownedReasoningTurnSteps: [],
        ownedAssistantTurnSteps: ['1:1'],
        activeRunningTurn: null,
      },
      entries,
      order: snapshot.order,
      chatSnapshot: snapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    const filteredTextAsst = textOnlyView.filteredNodes.get('k-a1') as ChatNode<'assistant-step'> | undefined
    expect(filteredTextAsst?.data.blocks).toEqual([{ kind: 'text', text: '最终文本回复' }])
    expect(textOnlyView.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-t1'])
    expect(textOnlyView.loadedTurns[0]).toMatchObject({
      turn: 1,
      prompt: '隐藏前的问题',
      response: '最终文本回复',
    })

    // Case 3: Only reasoning remains (assistant text shadowed) -> filteredNodes keeps reasoning only, response preview empty
    const reasoningOnlyView = filterRawChatView({
      projection: {
        revision: 4,
        cursorId: 'pl-r1',
        ownedMessageIds: ['msg-u1'],
        clonedInputMessageIds: [],
        ownedCallIds: [],
        ownedTurnSteps: ['1:1'],
        ownedReasoningTurnSteps: ['1:1'],
        ownedAssistantTurnSteps: [],
        activeRunningTurn: null,
      },
      entries,
      order: snapshot.order,
      chatSnapshot: snapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    const filteredReasoningAsst = reasoningOnlyView.filteredNodes.get('k-a1') as ChatNode<'assistant-step'> | undefined
    expect(filteredReasoningAsst?.data.blocks).toEqual([{ kind: 'reasoning', text: '私密思考步骤' }])
    expect(reasoningOnlyView.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
      'k-u1',
      'group:g-1',
    ])
    expect(reasoningOnlyView.loadedTurns[0]).toMatchObject({
      turn: 1,
      prompt: '隐藏前的问题',
      response: '',
    })

    // Case 4: deriveFallbackRawProjection matches atomic ownership rules (reasoning with origin.messageId does NOT grant text)
    const fallback = deriveFallbackRawProjection(
      [
        makeChainNode({
          placementId: 'pl-r1',
          nodeId: 'n-r1',
          kind: 'reasoning',
          origin: { turn: 1, step: 1, messageId: 'msg-a1' },
          body: { text: '私密思考步骤' },
        }),
        makeChainNode({
          placementId: 'pl-tp1',
          nodeId: 'n-tp1',
          kind: 'tool-pair',
          origin: { turn: 1, step: 1, callIds: ['call-1'] },
          body: {
            toolPair: {
              call: { callId: 'call-1', name: 'read_file', arguments: '{}' },
              result: { callId: 'call-1', name: 'read_file', content: 'ok', estimatedTokens: 2 },
            },
          },
        }),
      ],
      snapshot,
      false,
      5,
      'pl-tp1',
    )
    expect(fallback.ownedReasoningTurnSteps).toEqual(['1:1'])
    expect(fallback.ownedAssistantTurnSteps).toEqual([])
    expect(fallback.ownedMessageIds).toEqual([])
    expect(fallback.ownedCallIds).toEqual(['call-1'])
  })

  it('binds streaming handoff and RunningStatus to activeRunningTurn so sibling branches never leak foreign live tails', () => {
    const activeBranchUser = makeChainNode({
      placementId: 'pl-u1',
      nodeId: 'n-u1',
      kind: 'user',
      origin: { turn: 1, messageId: 'msg-u1' },
      body: { text: '主分支提问' },
    })
    const foreignLiveUser = {
      key: 'user:2',
      id: 'u2',
      kind: 'user',
      target: 'chat',
      anchorSeq: 10,
      location: { kind: 'turn', turn: { turn: 2, status: 'open' } },
      visibility: 'visible',
      data: { messageId: 'msg-u2', content: [{ type: 'text', text: '异支正在运行的问题' }] },
    } as unknown as ChatNode
    const foreignLiveAsst = {
      key: 'asst:2:1',
      id: 'a2-1',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 11,
      location: { kind: 'step', turn: { turn: 2, status: 'open' }, step: { step: 1 } },
      visibility: 'visible',
      data: { status: 'running', turn: 2, step: 1, blocks: [{ kind: 'text', text: '异支流式输出…' }] },
    } as unknown as ChatNode
    const foreignLiveTool = {
      key: 'tool:call_foreign',
      id: 'call_foreign',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 12,
      location: { kind: 'step', turn: { turn: 2, status: 'open' }, step: { step: 1 } },
      visibility: 'visible',
      data: { root: { callId: 'call_foreign', name: 'bash', turn: 2, step: 1, subCalls: [] } },
    } as unknown as ChatNode
    const foreignLiveRetry = {
      key: 'retry:2:1',
      id: 'retry-2',
      kind: 'model-retry',
      target: 'chat',
      anchorSeq: 13,
      location: { kind: 'turn', turn: { turn: 2, status: 'open' } },
      visibility: 'visible',
      data: { current: { turn: 2, step: 1, retryState: 'scheduled' } },
    } as unknown as ChatNode

    const foreignSnapshot = {
      order: [foreignLiveUser.key, foreignLiveAsst.key, foreignLiveTool.key, foreignLiveRetry.key],
      nodes: new Map<string, ChatNode>([
        [foreignLiveUser.key, foreignLiveUser],
        [foreignLiveAsst.key, foreignLiveAsst],
        [foreignLiveTool.key, foreignLiveTool],
        [foreignLiveRetry.key, foreignLiveRetry],
      ]),
      locations: { getTurn: (turn: number) => (turn === 2 ? [foreignLiveUser.key, foreignLiveAsst.key, foreignLiveTool.key, foreignLiveRetry.key] : []) },
      timeline: { turnOrder: [1, 2], turns: new Map([[1, { turn: 1, status: 'closed' }], [2, { turn: 2, status: 'open' }]]) },
    } as unknown as ChatSnapshot

    // Viewing non-running sibling branch while session is globally running -> activeRunningTurn === null
    const isolated = reconcileContextFlowItems({
      chain: [activeBranchUser],
      chatSnapshot: foreignSnapshot,
      running: true,
      activeRunningTurn: null,
    })
    expect(isolated.filter((it) => it.kind === 'live-native')).toEqual([])

    // Switching to the running branch (activeRunningTurn === 2) -> attaches turn 2 streaming tail & diagnostics
    const ownedLive = reconcileContextFlowItems({
      chain: [activeBranchUser],
      chatSnapshot: foreignSnapshot,
      running: true,
      activeRunningTurn: 2,
    })
    expect(
      ownedLive
        .filter((it): it is Extract<ReconciledFlowItem, { kind: 'live-native' }> => it.kind === 'live-native')
        .map((it) => it.chatNodeKey),
    ).toEqual(['user:2', 'asst:2:1', 'tool:call_foreign', 'retry:2:1'])

    // ContextFlow omits RunningStatus when viewing a non-running sibling branch (activeRunningTurn === null)
    const { container } = renderContextFlow([activeBranchUser], vi.fn(), {
      running: true,
      reconciledItems: isolated,
      rawProjection: {
        revision: 1,
        cursorId: 'pl-u1',
        ownedMessageIds: ['msg-u1'],
        clonedInputMessageIds: [],
        ownedCallIds: [],
        ownedTurnSteps: [],
        activeRunningTurn: null,
      },
    })
    expect(container.textContent).not.toContain(zh['chat.deepDiving'])
  })

  it('caches live node index per snapshot (avoiding O(N^2) scans) and compares full rich content before reusing native nodes', () => {
    const liveTool1 = {
      key: 'tool:c1',
      id: 'c1',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 1,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        root: {
          kind: 'tool-result',
          callId: 'c1',
          name: 'read_image',
          call: { name: 'read_image', argsRaw: '{"path":"a.png"}' },
          content: [
            { type: 'text', text: 'same caption' },
            { type: 'image', attachment: { id: 'img-A', mediaType: 'image/png' } },
          ],
          isError: false,
          subCalls: [],
        },
      },
    } as unknown as ChatNode<'tool-call'>
    const liveTool2 = {
      key: 'tool:c2',
      id: 'c2',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        root: {
          kind: 'tool-result',
          callId: 'c2',
          name: 'bash',
          call: { name: 'bash', argsRaw: '{}' },
          content: [{ type: 'text', text: 'ok' }],
          isError: false,
          subCalls: [],
        },
      },
    } as unknown as ChatNode<'tool-call'>
    const liveAsst = {
      key: 'asst:1:2',
      id: 'asst-1-2',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 3,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 2 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 1,
        step: 2,
        blocks: [
          { kind: 'text', text: '看这张图' },
          { kind: 'image', attachment: { id: 'img-live-1', mediaType: 'image/png' } },
        ],
        finalNode: { messageId: 'msg-asst-rich', blocks: [] },
      },
    } as unknown as ChatNode<'assistant-step'>

    const stableValues = [liveTool1, liveTool2, liveAsst]
    const valuesSpy = vi.fn(() => stableValues)
    const store = {
      get: (k: string) => stableValues.find((n) => n.key === k),
      values: valuesSpy,
    } as unknown as ChatSnapshot['nodes']
    const snapshot = {
      order: stableValues.map((n) => n.key),
      nodes: store,
      navigation: { items: () => [] },
      timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
    } as unknown as ChatSnapshot

    // 1. Repeated calls for the same snapshot hit WeakMap in O(1) without rescanning
    const idx1 = getLiveNodeIndexForSnapshot(snapshot)
    const idx2 = getLiveNodeIndexForSnapshot(snapshot)
    expect(idx1).toBe(idx2)
    expect(valuesSpy).toHaveBeenCalledTimes(1)
    // Direct store lookup against the same stable values() array reuses the exact cached LiveNodeIndex
    const idx3 = getLiveNodeIndex(store)
    expect(idx3).toBe(idx1)

    // 2. Tool-pair with matching text AND matching image reuses liveNode; different image rebuilds from ContextOS data
    const matchingPair = makeChainNode({
      placementId: 'pl-c1-same',
      nodeId: 'n-c1-same',
      kind: 'tool-pair',
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read_image', arguments: '{"path":"a.png"}' },
          result: { callId: 'c1', name: 'read_image', content: 'same caption', estimatedTokens: 4 },
        },
      },
      toolMeta: {
        c1: {
          contentBlocks: [
            { type: 'text', text: 'same caption' },
            { type: 'image', attachment: { id: 'img-A', mediaType: 'image/png' } },
          ],
        },
      },
    })
    const reused = buildNativeToolPairNode(matchingPair, store, idx1)
    expect(reused?.chatNode).toBe(liveTool1)

    const differentImagePair = makeChainNode({
      placementId: 'pl-c1-diff',
      nodeId: 'n-c1-diff',
      kind: 'tool-pair',
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read_image', arguments: '{"path":"a.png"}' },
          result: { callId: 'c1', name: 'read_image', content: 'same caption', estimatedTokens: 4 },
        },
      },
      toolMeta: {
        c1: {
          contentBlocks: [
            { type: 'text', text: 'same caption' },
            { type: 'image', attachment: { id: 'img-B', mediaType: 'image/png' } },
          ],
        },
      },
    })
    const rebuiltTool = buildNativeToolPairNode(differentImagePair, store, idx1)
    expect(rebuiltTool?.chatNode).not.toBe(liveTool1)
    expect(rebuiltTool?.chatNode.data.root).toMatchObject({
      content: [
        { type: 'text', text: 'same caption' },
        { type: 'image', attachment: { id: 'img-B', mediaType: 'image/png' } },
      ],
    })

    // 3. Assistant node with same text but different image attachment does NOT reuse liveAsst
    const differentAsst = makeChainNode({
      placementId: 'pl-asst-diff',
      nodeId: 'n-asst-diff',
      kind: 'assistant',
      origin: { turn: 1, step: 2, messageId: 'msg-asst-rich' },
      body: { text: '看这张图' },
      contentBlocks: [
        { type: 'text', text: '看这张图' },
        { type: 'image', attachment: { id: 'img-new-2', mediaType: 'image/png' } },
      ],
    })
    const rebuiltAsst = buildNativeAssistantNode(differentAsst, store, idx1)
    expect(rebuiltAsst).not.toBe(liveAsst)
    expect(rebuiltAsst.data.blocks).toEqual([
      { kind: 'text', text: '看这张图' },
      { kind: 'image', attachment: { id: 'img-new-2', mediaType: 'image/png' } },
    ])

    // 4. ContextFlow rendering multiple tool-pairs builds live index only once per ChatSnapshot
    const flowValuesSpy = vi.fn(() => [liveTool1, liveTool2])
    const flowSnapshot = {
      order: ['tool:c1', 'tool:c2'],
      nodes: { get: (k: string) => stableValues.find((n) => n.key === k), values: flowValuesSpy },
      navigation: { items: () => [] },
      timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
    } as unknown as ChatSnapshot
    renderContextFlow([matchingPair, differentImagePair], vi.fn(), { chatSnapshot: flowSnapshot })
    expect(flowValuesSpy).toHaveBeenCalledTimes(1)
  })

  it('isolates same-turn:step retry attempts by messageId/attemptId, keeps retry diagnostics without leaking unowned text, guards settled isLive, and supports legacy fallbackTurnSteps', () => {
    const userNode = {
      key: 'k-u1',
      id: 'u1',
      kind: 'user',
      target: 'chat',
      anchorSeq: 1,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: { messageId: 'msg-u1', content: [{ type: 'text', text: '重试隔离问题' }] },
    } as unknown as ChatNode

    const attempt1Asst = {
      key: 'k-a1-att1',
      id: 'a1-att1',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 2,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 1,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '第一次尝试思考' },
          { kind: 'text', text: '第一次尝试失败正文' },
        ],
        finalNode: {
          kind: 'assistant',
          messageId: 'msg_attempt_1',
          blocks: [
            { kind: 'reasoning', text: '第一次尝试思考' },
            { kind: 'text', text: '第一次尝试失败正文' },
          ],
        },
      },
    } as unknown as ChatNode

    const retryDiag = {
      key: 'k-retry-1',
      id: 'retry-1',
      kind: 'model-retry',
      target: 'chat',
      anchorSeq: 3,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: {
        attempts: [{ turn: 1, step: 1, retryState: 'scheduled' }],
        current: { turn: 1, step: 1, retryState: 'scheduled' },
      },
    } as unknown as ChatNode

    const attempt2Asst = {
      key: 'k-a1-att2',
      id: 'a1-att2',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 4,
      location: { kind: 'step', turn: { turn: 1, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 1,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '第二次尝试思考' },
          { kind: 'text', text: '第二次尝试成功正文' },
        ],
        finalNode: {
          kind: 'assistant',
          messageId: 'msg_attempt_2',
          blocks: [
            { kind: 'reasoning', text: '第二次尝试思考' },
            { kind: 'text', text: '第二次尝试成功正文' },
          ],
        },
      },
    } as unknown as ChatNode

    const tailAttempt1 = {
      key: 'k-tail-att1',
      id: 'tail-att1',
      kind: 'turn-tail',
      target: 'chat',
      anchorSeq: 5,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: {
        turn: 1,
        closing: {
          turn: 1,
          step: 1,
          blocks: [{ kind: 'text', text: '第一次尝试失败正文' }],
          finalNode: { messageId: 'msg_attempt_1' },
        },
      },
    } as unknown as ChatNode

    const tailAttempt2 = {
      key: 'k-tail-att2',
      id: 'tail-att2',
      kind: 'turn-tail',
      target: 'chat',
      anchorSeq: 6,
      location: { kind: 'turn', turn: { turn: 1, status: 'closed' } },
      visibility: 'visible',
      data: {
        turn: 1,
        closing: {
          turn: 1,
          step: 1,
          blocks: [{ kind: 'text', text: '第二次尝试成功正文' }],
          finalNode: { messageId: 'msg_attempt_2' },
        },
      },
    } as unknown as ChatNode

    const allNodes = [userNode, attempt1Asst, retryDiag, attempt2Asst, tailAttempt1, tailAttempt2]
    const nodeMap = new Map<string, ChatNode>(allNodes.map((n) => [n.key, n]))
    const snapshot = {
      order: allNodes.map((n) => n.key),
      nodes: { get: (k: string) => nodeMap.get(k), values: () => allNodes },
      timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'closed' }]]) },
    } as unknown as ChatSnapshot

    const procGroupKey = 'g-retry-1' as GroupKey
    const procGroup: GroupSnapshot<ConversationGroupData<'chat'>> = {
      key: procGroupKey,
      members: [
        { kind: 'node', key: 'k-a1-att1' as NodeKey, groupPart: 'reasoning' },
        { kind: 'node', key: 'k-a1-att2' as NodeKey, groupPart: 'reasoning' },
      ],
      data: {
        turn: 1,
        closed: true,
        summary: {
          counts: [],
          running: undefined,
          runningDetail: '',
        },
      },
    }
    const entries: readonly RenderEntry[] = [
      { kind: 'node', key: 'k-u1' as NodeKey },
      { kind: 'group', key: procGroupKey },
      { kind: 'node', key: 'k-a1-att1' as NodeKey, groupPart: 'response' },
      { kind: 'node', key: 'k-retry-1' as NodeKey },
      { kind: 'node', key: 'k-a1-att2' as NodeKey, groupPart: 'response' },
      { kind: 'node', key: 'k-tail-att1' as NodeKey },
      { kind: 'node', key: 'k-tail-att2' as NodeKey },
    ]
    const unfilteredNav = [
      { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '第一次尝试失败正文' },
    ]

    // 1. Active branch owns ONLY msg_attempt_2 text (no reasoning, no msg_attempt_1)
    const projOwnAtt2Text = deriveFallbackRawProjection(
      [
        makeChainNode({
          placementId: 'pl-u1',
          nodeId: 'n-u1',
          kind: 'user',
          origin: { turn: 1, messageId: 'msg-u1' },
          body: { text: '重试隔离问题' },
        }),
        makeChainNode({
          placementId: 'pl-att2',
          nodeId: 'n-att2',
          kind: 'assistant',
          origin: { turn: 1, step: 1, messageId: 'msg_attempt_2' },
          body: { text: '第二次尝试成功正文' },
        }),
      ],
      snapshot,
      false,
      10,
      'pl-att2',
    )
    expect(projOwnAtt2Text.ownedAssistantMessageIds).toEqual(['msg_attempt_2'])
    expect(projOwnAtt2Text.ownedReasoningMessageIds).toEqual([])
    expect(projOwnAtt2Text.fallbackAssistantTurnSteps).toEqual([])
    expect(projOwnAtt2Text.fallbackReasoningTurnSteps).toEqual([])

    const viewAtt2Text = filterRawChatView({
      projection: projOwnAtt2Text,
      entries,
      order: snapshot.order,
      chatSnapshot: snapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    // msg_attempt_1 text/reasoning & tailAttempt1 are strictly excluded; retry diag is preserved; msg_attempt_2 text & tailAttempt2 remain
    expect(viewAtt2Text.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
      'k-u1',
      'k-retry-1',
      'k-a1-att2',
      'k-tail-att2',
    ])
    expect(viewAtt2Text.order).toEqual(['k-u1', 'k-retry-1', 'k-a1-att2', 'k-tail-att2'])
    expect(viewAtt2Text.filteredGroups.has(procGroupKey)).toBe(false)
    expect((viewAtt2Text.filteredNodes.get('k-a1-att2') as ChatNode<'assistant-step'> | undefined)?.data.blocks).toEqual([
      { kind: 'text', text: '第二次尝试成功正文' },
    ])
    expect(viewAtt2Text.loadedTurns).toEqual([
      { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '第二次尝试成功正文' },
    ])
    expect(viewAtt2Text.railItems[0]?.response).toBe('第二次尝试成功正文')

    // 2. Active branch owns ONLY msg_attempt_1 reasoning (no text, no msg_attempt_2)
    const projOwnAtt1Reasoning = deriveFallbackRawProjection(
      [
        makeChainNode({
          placementId: 'pl-u1',
          nodeId: 'n-u1',
          kind: 'user',
          origin: { turn: 1, messageId: 'msg-u1' },
          body: { text: '重试隔离问题' },
        }),
        makeChainNode({
          placementId: 'pl-r-att1',
          nodeId: 'n-r-att1',
          kind: 'reasoning',
          origin: { turn: 1, step: 1, messageId: 'msg_attempt_1' },
          body: { text: '第一次尝试思考' },
        }),
      ],
      snapshot,
      false,
      11,
      'pl-r-att1',
    )
    expect(projOwnAtt1Reasoning.ownedReasoningMessageIds).toEqual(['msg_attempt_1'])
    expect(projOwnAtt1Reasoning.ownedAssistantMessageIds).toEqual([])
    expect(projOwnAtt1Reasoning.ownedMessageIds).toEqual(['msg-u1'])
    expect(projOwnAtt1Reasoning.fallbackReasoningTurnSteps).toEqual([])

    const viewAtt1Reasoning = filterRawChatView({
      projection: projOwnAtt1Reasoning,
      entries,
      order: snapshot.order,
      chatSnapshot: snapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    // Only msg_attempt_1 reasoning (inside procGroup) and retry diag are kept; neither attempt's text nor msg_attempt_2 reasoning leaks!
    expect(viewAtt1Reasoning.entries.map((e) => (e.kind === 'node' ? e.key : `group:${e.key}`))).toEqual([
      'k-u1',
      'group:g-retry-1',
      'k-retry-1',
    ])
    expect(viewAtt1Reasoning.filteredGroups.get(procGroupKey)?.members.map((m) => m.key)).toEqual(['k-a1-att1'])
    expect((viewAtt1Reasoning.filteredNodes.get('k-a1-att1') as ChatNode<'assistant-step'> | undefined)?.data.blocks).toEqual([
      { kind: 'reasoning', text: '第一次尝试思考' },
    ])
    expect(viewAtt1Reasoning.order).toEqual(['k-u1', 'k-a1-att1', 'k-retry-1'])
    expect(viewAtt1Reasoning.loadedTurns).toEqual([
      { turn: 1, anchorKey: 'k-u1', prompt: '重试隔离问题', response: '' },
    ])

    // 3. Even while turn 1 is actively running (activeRunningTurn === 1), settled unowned msg_attempt_1 must NOT slip through isLive,
    //    while a genuinely running streaming step in turn 1 is still admitted.
    const streamingStep2 = {
      key: 'k-a1-live',
      id: 'a1-live',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 7,
      location: { kind: 'step', turn: { turn: 1, status: 'open' }, step: { step: 2 } },
      visibility: 'visible',
      data: {
        status: 'running',
        turn: 1,
        step: 2,
        blocks: [{ kind: 'text', text: '正在流式生成中' }],
      },
    } as unknown as ChatNode
    const liveNodes = [...allNodes, streamingStep2]
    const liveNodeMap = new Map<string, ChatNode>(liveNodes.map((n) => [n.key, n]))
    const liveSnapshot = {
      order: liveNodes.map((n) => n.key),
      nodes: { get: (k: string) => liveNodeMap.get(k), values: () => liveNodes },
      timeline: { turnOrder: [1], turns: new Map([[1, { turn: 1, status: 'open' }]]) },
    } as unknown as ChatSnapshot
    const liveEntries: readonly RenderEntry[] = [
      ...entries,
      { kind: 'node', key: 'k-a1-live' as NodeKey, groupPart: 'response' },
    ]

    const liveView = filterRawChatView({
      projection: { ...projOwnAtt2Text, activeRunningTurn: 1 },
      entries: liveEntries,
      order: liveSnapshot.order,
      chatSnapshot: liveSnapshot,
      readGroup: (k) => (k === procGroupKey ? procGroup : undefined),
      turnNavigationItems: unfilteredNav,
    })
    expect(liveView.order).not.toContain('k-a1-att1')
    expect(liveView.order).toContain('k-a1-att2')
    expect(liveView.order).toContain('k-a1-live')

    // 4. AttemptId-only isolation when messageId is absent
    const attId1Node = {
      key: 'k-attid-1',
      id: 'attid-1',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 20,
      location: { kind: 'step', turn: { turn: 2, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 2,
        step: 1,
        blocks: [{ kind: 'text', text: '旧 attemptId 文本' }],
        finalNode: { kind: 'assistant', attemptId: 'att_1', blocks: [{ kind: 'text', text: '旧 attemptId 文本' }] },
      },
    } as unknown as ChatNode
    const attId2Node = {
      key: 'k-attid-2',
      id: 'attid-2',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 21,
      location: { kind: 'step', turn: { turn: 2, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 2,
        step: 1,
        blocks: [{ kind: 'text', text: '新 attemptId 文本' }],
        finalNode: { kind: 'assistant', attemptId: 'att_2', blocks: [{ kind: 'text', text: '新 attemptId 文本' }] },
      },
    } as unknown as ChatNode
    const attNodes = [attId1Node, attId2Node]
    const attNodeMap = new Map<string, ChatNode>(attNodes.map((n) => [n.key, n]))
    const attSnapshot = {
      order: attNodes.map((n) => n.key),
      nodes: { get: (k: string) => attNodeMap.get(k), values: () => attNodes },
      timeline: { turnOrder: [2], turns: new Map([[2, { turn: 2, status: 'closed' }]]) },
    } as unknown as ChatSnapshot
    const projAttId2 = deriveFallbackRawProjection(
      [
        makeChainNode({
          placementId: 'pl-attid-2',
          nodeId: 'n-attid-2',
          kind: 'assistant',
          origin: { turn: 2, step: 1, attemptId: 'att_2' },
          body: { text: '新 attemptId 文本' },
        }),
      ],
      attSnapshot,
      false,
      12,
      'pl-attid-2',
    )
    expect(projAttId2.ownedAssistantAttemptIds).toEqual(['att_2'])
    expect(projAttId2.fallbackAssistantTurnSteps).toEqual([])
    const attView = filterRawChatView({
      projection: projAttId2,
      entries: [
        { kind: 'node', key: 'k-attid-1' as NodeKey, groupPart: 'response' },
        { kind: 'node', key: 'k-attid-2' as NodeKey, groupPart: 'response' },
      ],
      order: attSnapshot.order,
      chatSnapshot: attSnapshot,
      readGroup: () => undefined,
      turnNavigationItems: [],
    })
    expect(attView.order).toEqual(['k-attid-2'])
    expect(attView.loadedTurns).toEqual([
      { turn: 2, anchorKey: 'k-attid-2', prompt: '', response: '新 attemptId 文本' },
    ])

    // 5. Legacy data lacking origin.messageId & origin.attemptId falls back via fallback*TurnSteps
    const legacyAsst = {
      key: 'k-legacy-asst',
      id: 'legacy-asst',
      kind: 'assistant-step',
      target: 'chat',
      anchorSeq: 30,
      location: { kind: 'step', turn: { turn: 3, status: 'closed' }, step: { step: 1 } },
      visibility: 'visible',
      data: {
        status: 'settled',
        turn: 3,
        step: 1,
        blocks: [
          { kind: 'reasoning', text: '旧数据思考' },
          { kind: 'text', text: '旧数据正文' },
        ],
        finalNode: {
          kind: 'assistant',
          blocks: [
            { kind: 'reasoning', text: '旧数据思考' },
            { kind: 'text', text: '旧数据正文' },
          ],
        },
      },
    } as unknown as ChatNode
    const legacySnapshot = {
      order: ['k-legacy-asst'],
      nodes: { get: (k: string) => (k === 'k-legacy-asst' ? legacyAsst : undefined), values: () => [legacyAsst] },
      timeline: { turnOrder: [3], turns: new Map([[3, { turn: 3, status: 'closed' }]]) },
    } as unknown as ChatSnapshot
    const legacyProj = deriveFallbackRawProjection(
      [
        makeChainNode({
          placementId: 'pl-legacy-r',
          nodeId: 'n-legacy-r',
          kind: 'reasoning',
          origin: { turn: 3, step: 1 },
          body: { text: '旧数据思考' },
        }),
        makeChainNode({
          placementId: 'pl-legacy-a',
          nodeId: 'n-legacy-a',
          kind: 'assistant',
          origin: { turn: 3, step: 1 },
          body: { text: '旧数据正文' },
        }),
      ],
      legacySnapshot,
      false,
      13,
      'pl-legacy-a',
    )
    expect(legacyProj.ownedReasoningMessageIds).toEqual([])
    expect(legacyProj.ownedAssistantMessageIds).toEqual([])
    expect(legacyProj.fallbackReasoningTurnSteps).toEqual(['3:1'])
    expect(legacyProj.fallbackAssistantTurnSteps).toEqual(['3:1'])
    const legacyView = filterRawChatView({
      projection: legacyProj,
      entries: [{ kind: 'node', key: 'k-legacy-asst' as NodeKey }],
      order: legacySnapshot.order,
      chatSnapshot: legacySnapshot,
      readGroup: () => undefined,
      turnNavigationItems: [],
    })
    expect(legacyView.order).toEqual(['k-legacy-asst'])
    expect(legacyView.filteredNodes.has('k-legacy-asst')).toBe(false)
    expect(legacyView.loadedTurns).toEqual([
      { turn: 3, anchorKey: 'k-legacy-asst', prompt: '', response: '旧数据正文' },
    ])
  })
})
