// @vitest-environment jsdom
import { render } from './fixtures/render.tsx'
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PartialArguments, type ChatNode } from '../../src/client/context-os/host-kit.tsx'
import { ContextBlock, type ContextBlockProps } from '../../src/client/context-os/ContextBlock.tsx'
import { buildNativeToolPairNode } from '../../src/client/context-os/native-adapters.ts'
import type { ChainNodeView } from '../../src/client/context-os/types.ts'
import { makeTranslate, zh } from './fixtures/locale.ts'
import { zh as commonZh } from './fixtures/common-zh.ts'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function makeToolPairProps(nodeOverrides: Partial<ChainNodeView>): ContextBlockProps {
  const baseNode: ChainNodeView = {
    kind: 'tool-pair',
    nodeId: 'n-tp-1',
    placementId: 'pl-tp-1',
    title: 'read',
    pinned: false,
    omitted: false,
    updatedAt: 1,
    estimatedTokens: 12,
    body: {
      toolPair: {
        call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
        result: {
          callId: 'c1',
          name: 'read',
          content: 'full original file output\nline 2\nline 3',
        },
      },
    },
    ...nodeOverrides,
  }
  return {
    sessionId: 'sess-proj-ui',
    occurrenceKey: 'pl:pl-tp-1',
    topIndex: 0,
    node: baseNode,
    editable: true,
    busy: false,
    hasClipboard: false,
    nodeStore: { get: () => undefined, values: () => [] } as never,
    renderSlot: (() => null) as never,
    renderFactorySlot: (() => null) as never,
    useGroupAction: (() => ({ current: null })) as never,
    t: makeTranslate(zh, commonZh),
    cwd: '/tmp',
    openFile: vi.fn(),
    inspectCall: undefined,
    forkAt: vi.fn(),
    loadImage: vi.fn() as never,
    collapsedMap: {},
    onSetCollapsed: vi.fn(),
    edits: new Map(),
    editKey: 'n-tp-1',
    onStartEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onCommitEdit: vi.fn(),
    onDeleteSide: vi.fn(),
    activeSelection: null,
    selectionLayoutVersion: '1',
    hoveredSeam: null,
    seamAnchor: null,
    seamDragState: null,
    onHoverSeam: vi.fn(),
    onSeamDragStart: vi.fn(),
    onSeamPointerMove: vi.fn(),
    onSeamPointerEnd: vi.fn(),
    onSeamClick: vi.fn(),
    onSelectAbove: vi.fn(),
    onSelectBelow: vi.fn(),
    onPasteAtSeam: vi.fn(),
    onDragSourceStart: vi.fn(),
    onDragSourceEnd: vi.fn(),
    onDropAtTarget: vi.fn(),
    baseRevision: 1,
    onBlockClick: vi.fn(),
    onRecordShiftAnchor: vi.fn(),
    onTogglePin: vi.fn(),
    onUngroup: vi.fn(),
    onSummarizeSelection: vi.fn(),
    onCopyNodes: vi.fn(),
    onDeletePlacement: vi.fn(),
    onDeleteGroupChild: vi.fn(),
    onHoverBlockPreview: vi.fn(),
    onTempGroupPreviewChange: vi.fn(),
    onSolidifySelection: vi.fn(),
    onTogglePinSelection: vi.fn(),
    onCopySelection: vi.fn(),
    onBatchDeleteSelection: vi.fn(),
    onClearSelection: vi.fn(),
  }
}

describe('non-destructive tool projection UI', () => {
  it('keeps native fast-path liveNode when result uses non-destructive projection alongside pruned=true', () => {
    const liveNode: ChatNode<'tool-call'> = {
      key: 'k-live-1',
      id: 'c1',
      kind: 'tool-call',
      target: 'chat',
      anchorSeq: 10,
      location: { kind: 'step', turn: { turn: 1, status: 'closed', data: new Map() } as never, step: { step: 1 } as never },
      visibility: 'visible',
      data: {
        root: {
          kind: 'tool-result',
          seq: 10,
          time: 1000,
          callId: 'c1' as never,
          name: 'read',
          args: PartialArguments.fromText('{"path":"a.ts"}'),
          call: { name: 'read', argsRaw: '{"path":"a.ts"}' },
          callTime: 900,
          content: [{ type: 'text', text: 'full original file output' }],
          isError: false,
          subCalls: [],
        },
      },
    }

    const projectedNode: ChainNodeView = {
      kind: 'tool-pair',
      nodeId: 'n-1',
      placementId: 'pl-1',
      title: 'read',
      pinned: false,
      omitted: false,
      updatedAt: 1,
      estimatedTokens: 12,
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          result: {
            callId: 'c1',
            name: 'read',
            content: 'full original file output',
            pruned: true,
            projection: {
              source: 'explicit',
              text: '[pruned summary]',
              rule: 'prune',
              rawTokens: 200,
              projectedTokens: 12,
            },
          },
        },
      },
    }

    const liveStore = {
      get: (k: string) => (k === liveNode.key ? liveNode : undefined),
      values: () => [liveNode],
    } as never

    const fastPathResult = buildNativeToolPairNode(projectedNode, liveStore)
    expect(fastPathResult?.chatNode).toBe(liveNode)

    // Legacy raw-rewritten prune (pruned=true without projection) still builds synthetic node
    const legacyPrunedNode: ChainNodeView = {
      ...projectedNode,
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          result: {
            callId: 'c1',
            name: 'read',
            content: '[legacy overwritten]',
            pruned: true,
          },
        },
      },
    }
    const syntheticResult = buildNativeToolPairNode(legacyPrunedNode, liveStore)
    expect(syntheticResult?.chatNode).not.toBe(liveNode)
  })

  it('shows light indicator pill only on projected or externally-archived rows, and toggles via API', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    })
    vi.stubGlobal('fetch', fetchMock)

    // 1) Normal unprojected tool row renders no extra pill
    const normalProps = makeToolPairProps({})
    const { rerender } = render(<ContextBlock {...normalProps} />)
    expect(screen.queryByTestId('tool-projection-pill-c1')).toBeNull()
    expect(screen.queryByTestId('tool-external-archive-c1')).toBeNull()

    // 2) Overlay-projected row renders compact right-side pill and clicks to expand
    const projectedProps = makeToolPairProps({
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          result: {
            callId: 'c1',
            name: 'read',
            content: 'full original content',
            projection: {
              source: 'overlay',
              text: '[auto slim preview]',
              rule: 'l1-archive',
              overlayKey: 'ov-key-1',
              rawTokens: 4800,
              projectedTokens: 64,
            },
          },
        },
      },
    })
    rerender(<ContextBlock {...projectedProps} />)
    const pill = screen.getByTestId('tool-projection-pill-c1')
    expect(pill.textContent).toContain('模型见 64t')

    fireEvent.click(pill)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe('./api/context-os.projection')
    expect(JSON.parse(String(init.body))).toMatchObject({
      sessionId: 'sess-proj-ui',
      nodeId: 'n-tp-1',
      callId: 'c1',
      action: 'expand',
      overlayKey: 'ov-key-1',
    })

    // 3) Expanded overlay row shows "已放回" and clicks to re-project
    fetchMock.mockClear()
    const expandedProps = makeToolPairProps({
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          result: {
            callId: 'c1',
            name: 'read',
            content: 'full original content',
            projection: {
              source: 'expanded',
              text: '[auto slim preview]',
              rule: 'l1-archive',
              overlayKey: 'ov-key-1',
              rawTokens: 4800,
              projectedTokens: 64,
            },
          },
        },
      },
    })
    rerender(<ContextBlock {...expandedProps} />)
    const expandedPill = screen.getByTestId('tool-projection-pill-c1')
    expect(expandedPill.textContent).toContain('已放回')
    fireEvent.click(expandedPill)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      action: 'project',
      overlayKey: 'ov-key-1',
    })

    // 4) Externally archived row renders "外部归档" badge
    const externalProps = makeToolPairProps({
      body: {
        toolPair: {
          call: { callId: 'c1', name: 'read', arguments: '{"path":"a.ts"}' },
          result: {
            callId: 'c1',
            name: 'read',
            content: '[shadow:ingress:abc] preview',
            externalArchive: true,
          },
        },
      },
    })
    rerender(<ContextBlock {...externalProps} />)
    expect(screen.getByTestId('tool-external-archive-c1').textContent).toContain('外部归档')

    // 5) Call-side argument projection renders "入参见 Xt" pill and toggles via side='call'
    fetchMock.mockClear()
    const callProjectedProps = makeToolPairProps({
      body: {
        toolPair: {
          call: {
            callId: 'c1',
            name: 'write_file',
            arguments: '{"path":"src/big.ts","content":"huge payload..."}',
            projection: {
              source: 'overlay',
              text: '{"path":"src/big.ts","content":"[folded write_file args]"}',
              rule: 'l1-call:large-write',
              overlayKey: 'ov-call-key-1',
              rawTokens: 2400,
              projectedTokens: 32,
            },
          },
          result: {
            callId: 'c1',
            name: 'write_file',
            content: 'Wrote 9600 bytes to src/big.ts',
          },
        },
      },
    })
    rerender(<ContextBlock {...callProjectedProps} />)
    const callPill = screen.getByTestId('tool-call-projection-pill-c1')
    expect(callPill.textContent).toContain('入参见 32t')
    fireEvent.click(callPill)
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1))
    expect(JSON.parse(String((fetchMock.mock.calls[0] as [string, RequestInit])[1].body))).toMatchObject({
      sessionId: 'sess-proj-ui',
      nodeId: 'n-tp-1',
      callId: 'c1',
      side: 'call',
      action: 'expand',
      overlayKey: 'ov-call-key-1',
    })
  })
})
