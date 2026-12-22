import { useLayoutEffect, useRef } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ContextOsChatExtensionWrapper } from '../../src/client/context-os/ContextOsChatExtension.tsx'
import { createReadingMemory, type ReadingPosition } from '../../src/client/context-os/reading-position.ts'
import { testHostKit } from './fixtures/host.tsx'

const snapshot = { order: [], nodes: new Map(), navigation: { items: () => [] }, timeline: { turnOrder: [], turns: new Map() } }
const flowProps = {
  entries: [], pendingInputs: [], actions: {}, t: (key: string) => key,
  useSession: (select: any) => select({ running: false }), useChat: (select: any) => select(snapshot),
  useChatNode: () => undefined, useChatNodeBottom: () => false, useChatNodeProcess: () => undefined,
  useChatGroup: () => undefined, usePresentation: () => false, useStore: () => false,
  useConnectionState: () => 'connected', useGroupAction: () => ({ current: null }),
  renderSlot: () => null, renderFactorySlot: () => null,
}
function Host({ sessionId }: { sessionId: string }) {
  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const flowColumnRef = useRef<HTMLDivElement>(null)
  const input = { sessionId, running: false, blank: false, chatSnapshot: snapshot, entries: [], order: [], turnNavigationItems: [] }
  return <ContextOsChatExtensionWrapper hostKit={testHostKit} input={input as any}>{view => <>
    <div data-conversation-scroll="" ref={scrollContainerRef}><div ref={flowColumnRef}>
      {view?.renderFlow?.(flowProps as any, testHostKit)}
    </div></div>
    {view?.renderFloatingBar?.()}
    {view?.renderNavigator?.({ scrollContainerRef, flowColumnRef, items: [], busyTurn: null, onNavigate: vi.fn() } as any)}
  </>}</ContextOsChatExtensionWrapper>
}

const scroller = () => document.querySelector<HTMLElement>('[data-conversation-scroll]')!
const block = (id: string) => document.querySelector<HTMLElement>(`[data-context-block][data-placement-id="${id}"]`)
const scrollTo = (top: number) => {
  scroller().scrollTop = top
  fireEvent.scroll(scroller())
}
const jumped = vi.fn()
const anchorTop = () => document.querySelector<HTMLElement>('[data-fork-placement-id]')!.getBoundingClientRect().top
beforeEach(() => {
  vi.stubGlobal('CSS', { ...globalThis.CSS, escape: (text: string) => text })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this.querySelectorAll('[data-context-block]').length * 100
  })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(300)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const fork = this.hasAttribute('data-fork-placement-id')
    const i = Number(this.dataset.topBlockIndex)
    const top = fork ? (block('b5') ? 680 : 480) - scroller().scrollTop
      : Number.isFinite(i) ? i * 100 - scroller().scrollTop : 0
    return new DOMRect(0, top, 600, this.hasAttribute('data-conversation-scroll') ? 300 : 100)
  })
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value(this: HTMLElement) { jumped(this.dataset.placementId) } })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  jumped.mockClear()
  delete (Element.prototype as any).scrollIntoView
  delete (window as any).__DSH_CONTEXT_OS_PENDING_JUMP__
})

function service(sessionId: string, branches = false) {
  const calls: URLSearchParams[] = []
  let branch = 'a'
  let revision = 1
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    const params = new URL(url, 'http://example.test/').searchParams
    calls.push(params)
    const switching = url.includes('context-os.op')
    if (switching) {
      branch = JSON.parse(String(init.body)).op.cursor.placementId[0]
      revision++
    }
    const total = branches ? 16 : 112
    const directory = Array.from({ length: total }, (_, i) => ({
      placementId: `${i < 5 ? 'a' : branch}${i}`, nodeId: `node${i}`, kind: (branches || sessionId === 'reading-rail') ? 'user' : 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
      ...(branches && i === 5 ? { siblings: { parentId: 'a4', activeIndex: branch === 'a' ? 0 : 1, total: 2,
        items: ['a', 'b'].map(letter => ({ id: `${letter}5`, nodeId: `n${letter}`, title: letter, tipPlacementId: `${letter}15` })) } } : {}),
    }))
    const index = (name: string) => directory.findIndex(row => row.placementId === params.get(name))
    const anchor = index('anchorPlacementId')
    const before = index('beforePlacementId')
    const after = index('afterPlacementId')
    const size = branches ? 16 : Math.min(10, Number(params.get('windowSize')))
    const end = before >= 0 ? before : Math.min(total, after >= 0 ? after + size + 1 : anchor >= 0 ? Math.max(size, anchor + size / 2) : total)
    const start = after >= 0 ? after + 1 : Math.max(0, end - size)
    const state = { sessionId, revision, exists: true, traceCount: 0, undoRedo: {}, capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: `${branch}${total - 1}` },
      chain: directory.slice(start, end), chatWindow: { start, end, total, directory } }
    return Response.json(switching ? { state, ok: true } : state)
  })
  return calls
}
function remember(sessionId: string, overrides: Partial<ReadingPosition> = {}) {
  const memory = createReadingMemory()
  memory.save({ sessionId, branch: 'main', tip: 'a111', anchorKey: null, anchorPlacementId: 'a4',
    anchorOffset: -12, atBottom: false, scrollTop: 9182, ...overrides })
  memory.flush()
}

it('opens at the real tail after boot, prepends without moving the viewport and persists its anchor across remounts', async () => {
  const sessionId = 'reading-prepend'
  const calls = service(sessionId)
  const view = render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('a111')).toBeTruthy())
  expect(scroller().scrollTop).toBe(700)
  expect(calls[0]?.get('windowSize')).toBe('32')
  expect(calls[0]?.has('anchorPlacementId')).toBe(false)
  scrollTo(65)
  await waitFor(() => expect(block('a92')).toBeTruthy())
  expect(calls[1]?.get('beforePlacementId')).toBe('a102')
  expect(block('a102')!.getBoundingClientRect().top).toBe(-65)
  view.unmount()
  expect(createReadingMemory().read(sessionId)?.anchorPlacementId).toBe('a102')
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('a102')?.getBoundingClientRect().top).toBe(-65))
  expect(calls.at(-1)?.get('anchorPlacementId')).toBe('a102')
})

it('opens around an early persisted anchor and appends the next page without jumping to its tail', async () => {
  const sessionId = 'reading-early'
  remember(sessionId)
  const calls = service(sessionId)
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('a4')).toBeTruthy())
  expect(calls[0]?.get('anchorPlacementId')).toBe('a4')
  expect(scroller().scrollTop).toBe(412)
  scrollTo(680)
  await waitFor(() => expect(block('a19')).toBeTruthy())
  expect(calls[1]?.get('afterPlacementId')).toBe('a9')
  expect(scroller().scrollTop).toBe(680)
})

it('uses the complete rail to reach an unloaded placement and scrolls only after the new window mounts', async () => {
  const sessionId = 'reading-rail'
  const calls = service(sessionId)
  render(<Host sessionId={sessionId} />)
  const link = await screen.findByLabelText('跳转到 turn4（双击选中整段）')
  expect(block('a4')).toBeNull()
  fireEvent.click(link)
  await waitFor(() => expect(jumped).toHaveBeenCalledWith('a4'))
  expect(calls[1]?.get('anchorPlacementId')).toBe('a4')
  expect(block('a4')).toBeTruthy()
})

it('gives an explicit external jump priority over persisted reading during boot', async () => {
  const sessionId = 'reading-jump'
  remember(sessionId)
  ;(window as any).__DSH_CONTEXT_OS_PENDING_JUMP__ = { sessionId, placementId: 'a74', ts: Date.now() }
  const calls = service(sessionId)
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(jumped).toHaveBeenCalledWith('a74'))
  expect(calls[0]?.get('anchorPlacementId')).toBe('a74')
  expect(scroller().scrollTop).toBe(0)
})

it.each(['rail', 'flow'])('respects %s scroll authority with a conflicting saved branch location', async source => {
  const sessionId = `reading-branch-${source}`
  remember(sessionId, { branch: 'a4:b5', tip: 'b15', anchorPlacementId: 'b11' })
  const calls = service(sessionId, true)
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('a5')).toBeTruthy())
  scrollTo(330)
  const previous = anchorTop()
  const button = source === 'rail' ? screen.getAllByLabelText('切换到分支 #2：b')[0]! : screen.getAllByRole('tab')[1]!
  fireEvent.click(button)
  await waitFor(() => expect(block('b5')).toBeTruthy())
  expect(calls.at(-1)?.get('anchorPlacementId')).toBe(source === 'rail' ? 'b11' : 'b5')
  if (source === 'rail') expect(scroller().scrollTop).toBe(1112)
  else expect(anchorTop()).toBe(previous)
})

it('bounds the LRU, ignores corrupt values and keeps working if local storage throws', () => {
  localStorage.setItem('dsh-context-os:v1:reading', '{')
  const memory = createReadingMemory()
  for (let i = 0; i < 65; i++) memory.save({ sessionId: String(i), branch: 'main', tip: null, anchorKey: null,
    anchorPlacementId: null, anchorOffset: 0, scrollTop: 100, atBottom: true })
  memory.flush()
  expect(createReadingMemory().read('0')).toBeUndefined()
  expect(createReadingMemory().read('64')?.atBottom).toBe(true)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
  memory.read('1', 'main')
  expect(() => memory.flush()).not.toThrow()
  expect(memory.read('1')?.atBottom).toBe(true)
})


it.each([true, false])('reaches the tail with atBottom=%s and a stale placement', async atBottom => {
  const sessionId = `reading-stale-${atBottom}`
  remember(sessionId, { anchorPlacementId: 'deleted', atBottom })
  const calls = service(sessionId)
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(scroller().scrollTop).toBe(700))
  expect(calls[0]?.get('anchorPlacementId')).toBe(atBottom ? null : 'deleted')
})

it('restores the same context position after raw mode used a different scroll offset', async () => {
  const sessionId = 'reading-raw-toggle'
  service(sessionId)
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('a111')).toBeTruthy())
  scrollTo(370)
  fireEvent.click(screen.getByLabelText('上下文视图控制'))
  fireEvent.click(screen.getByText('原始记录'))
  expect(block('a111')).toBeNull()
  scrollTo(50)
  fireEvent.click(screen.getByText('活上下文'))
  await waitFor(() => expect(block('a105')?.getBoundingClientRect().top).toBe(-70))
})

it('releases host tail-follow on non-bottom boot restore while keeping tail-follow on fresh tail boot', async () => {
  function HostFollowSync({ token, orderLen, scrollContainerRef, followingRef, lastTokenRef, active, onFollowingChange }: {
    token: number | undefined
    orderLen: number
    scrollContainerRef: React.RefObject<HTMLDivElement | null>
    followingRef: React.MutableRefObject<boolean>
    lastTokenRef: React.MutableRefObject<number | undefined>
    active: boolean
    onFollowingChange: (v: boolean) => void
  }) {
    useLayoutEffect(() => {
      if (token !== undefined && lastTokenRef.current !== undefined && token !== lastTokenRef.current) {
        followingRef.current = false
        onFollowingChange(false)
      }
      if (token !== undefined) lastTokenRef.current = token
      const el = scrollContainerRef.current
      if (el && followingRef.current && active) {
        el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
      }
    }, [token, orderLen, active])
    return null
  }
  function FollowHost({ sessionId, onFollowingChange }: { sessionId: string; onFollowingChange: (v: boolean) => void }) {
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const flowColumnRef = useRef<HTMLDivElement>(null)
    const followingRef = useRef(true)
    const lastTokenRef = useRef<number | undefined>(undefined)
    const input = { sessionId, running: false, blank: false, chatSnapshot: snapshot, entries: [], order: [], turnNavigationItems: [] }
    return <ContextOsChatExtensionWrapper hostKit={testHostKit} input={input as any}>{view => <>
      <HostFollowSync
        token={view?.scrollOverride?.releaseFollowToken}
        orderLen={view?.scrollOverride?.order.length ?? 0}
        scrollContainerRef={scrollContainerRef}
        followingRef={followingRef}
        lastTokenRef={lastTokenRef}
        active={Boolean(view?.scrollOverride)}
        onFollowingChange={onFollowingChange}
      />
      <div
        data-conversation-scroll=""
        ref={scrollContainerRef}
        onScroll={() => {
          const el = scrollContainerRef.current
          if (el && followingRef.current) {
            el.scrollTop = Math.max(0, el.scrollHeight - el.clientHeight)
          }
        }}
      ><div ref={flowColumnRef}>
        {view?.renderFlow?.(flowProps as any, testHostKit)}
      </div></div>
      {view?.renderFloatingBar?.()}
      {view?.renderNavigator?.({ scrollContainerRef, flowColumnRef, items: [], busyTurn: null, onNavigate: vi.fn() } as any)}
    </>}</ContextOsChatExtensionWrapper>
  }

  // Case 1: non-bottom persisted memory must release host followingTail so host does not yank back to bottom
  let following1 = true
  const s1 = 'reading-host-follow-nonbottom'
  remember(s1)
  service(s1)
  const r1 = render(<FollowHost sessionId={s1} onFollowingChange={v => { following1 = v }} />)
  await waitFor(() => expect(block('a4')).toBeTruthy())
  await waitFor(() => expect(following1).toBe(false))
  expect(scroller().scrollTop).toBe(412)
  // Simulate browser async scroll event after programmatic restore
  fireEvent.scroll(scroller())
  expect(scroller().scrollTop).toBe(412)
  r1.unmount()
  expect(createReadingMemory().read(s1)?.atBottom).toBe(false)
  expect(createReadingMemory().read(s1)?.anchorPlacementId).toBe('a4')

  // Case 2: fresh boot with no saved position must keep host followingTail active at the tail
  let following2 = true
  const s2 = 'reading-host-follow-tail'
  service(s2)
  render(<FollowHost sessionId={s2} onFollowingChange={v => { following2 = v }} />)
  await waitFor(() => expect(block('a111')).toBeTruthy())
  expect(scroller().scrollTop).toBe(700)
  expect(following2).toBe(true)
})

it('keeps following bottom across tail window sliding during streaming output and after switching sessions back', async () => {
  let total = 112
  let revision = 1
  const calls: URLSearchParams[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'http://example.test/').searchParams
    calls.push(params)
    const sessionId = params.get('sessionId') ?? 's-stream'
    const isMain = sessionId === 's-stream'
    const count = isMain ? total : 20
    const rev = isMain ? revision : 1
    const directory = Array.from({ length: count }, (_, i) => ({
      placementId: `${sessionId}-${i}`, nodeId: `node${i}`, kind: 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
    }))
    const anchorIdx = directory.findIndex(row => row.placementId === params.get('anchorPlacementId'))
    const size = 10
    const end = anchorIdx >= 0 ? Math.min(count, Math.max(size, anchorIdx + size / 2)) : count
    const start = Math.max(0, end - size)
    return Response.json({
      sessionId, revision: rev, exists: true, traceCount: 0, undoRedo: {},
      capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: `${sessionId}-${count - 1}` },
      chain: directory.slice(start, end),
      chatWindow: { start, end, total: count, directory },
    })
  })

  let releaseCount = 0
  let lastToken: number | undefined
  function StreamingHost({ sessionId, running }: { sessionId: string; running: boolean }) {
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const flowColumnRef = useRef<HTMLDivElement>(null)
    const input = { sessionId, running, blank: false, chatSnapshot: snapshot, entries: [], order: [], turnNavigationItems: [] }
    return <ContextOsChatExtensionWrapper hostKit={testHostKit} input={input as any}>{view => {
      const token = view?.scrollOverride?.releaseFollowToken
      if (token !== undefined && lastToken !== undefined && token !== lastToken) {
        releaseCount += 1
      }
      if (token !== undefined) lastToken = token
      return <>
        <div data-conversation-scroll="" ref={scrollContainerRef}><div ref={flowColumnRef}>
          {view?.renderFlow?.(flowProps as any, testHostKit)}
        </div></div>
        {view?.renderFloatingBar?.()}
        {view?.renderNavigator?.({ scrollContainerRef, flowColumnRef, items: [], busyTurn: null, onNavigate: vi.fn() } as any)}
      </>
    }}</ContextOsChatExtensionWrapper>
  }

  const view = render(<StreamingHost sessionId="s-stream" running={true} />)
  await waitFor(() => expect(block('s-stream-111')).toBeTruthy())
  expect(scroller().scrollTop).toBe(700)
  expect(releaseCount).toBe(0)

  // New committed node arrives during streaming: tail window slides [102..112) -> [103..113) so chain[0] changes.
  total = 113
  revision = 2
  window.dispatchEvent(new CustomEvent('dsh-context-os:changed', { detail: { sessionId: 's-stream' } }))
  await waitFor(() => expect(block('s-stream-112')).toBeTruthy())
  // Must NOT release host tail-follow on tail-window slide, and must stay pinned at the bottom.
  expect(releaseCount).toBe(0)
  expect(scroller().scrollTop).toBe(700)

  // Simulate content height suddenly growing by >24px during streaming before ResizeObserver settles,
  // firing a scroll event with scrollTop lagging behind the new floor: must re-pin and NOT save atBottom=false.
  const heightSpy = vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this.querySelectorAll('[data-context-block]').length * 100 + 200
  })
  fireEvent.scroll(scroller())
  expect(scroller().scrollTop).toBe(900)
  expect(createReadingMemory().read('s-stream')?.atBottom ?? true).toBe(true)

  // Switch away to another session, then switch back while another node arrived: must still open at the tail.
  view.rerender(<StreamingHost sessionId="s-other" running={false} />)
  await waitFor(() => expect(block('s-other-19')).toBeTruthy())
  total = 114
  revision = 3
  heightSpy.mockRestore()
  vi.spyOn(Element.prototype, 'scrollHeight', 'get').mockImplementation(function (this: Element) {
    return this.querySelectorAll('[data-context-block]').length * 100
  })
  view.rerender(<StreamingHost sessionId="s-stream" running={true} />)
  await waitFor(() => expect(block('s-stream-113')).toBeTruthy())
  expect(scroller().scrollTop).toBe(700)
  expect(releaseCount).toBe(0)
  expect(calls.at(-1)?.has('anchorPlacementId')).toBe(false)

  // User explicitly scrolls up via wheel: must release bottom-follow and stay where the user scrolled
  // even when another streaming commit arrives.
  fireEvent.wheel(scroller(), { deltaY: -120 })
  scrollTo(220)
  expect(scroller().scrollTop).toBe(220)
  total = 115
  revision = 4
  window.dispatchEvent(new CustomEvent('dsh-context-os:changed', { detail: { sessionId: 's-stream' } }))
  await waitFor(() => expect(calls.some(p => p.get('anchorPlacementId') === 's-stream-106')).toBe(true))
  expect(scroller().scrollTop).not.toBe(700)
})

it('auto-fills an underfilled tail chatWindow upward until scrollable while keeping bottom-follow pinned', async () => {
  const sessionId = 'reading-autofill-tail'
  const total = 20
  const calls: URLSearchParams[] = []
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(600)
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'http://example.test/').searchParams
    calls.push(params)
    const directory = Array.from({ length: total }, (_, i) => ({
      placementId: `u${i}`, nodeId: `node${i}`, kind: 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
    }))
    const before = directory.findIndex(row => row.placementId === params.get('beforePlacementId'))
    const size = 3
    const end = before >= 0 ? before : total
    const start = Math.max(0, end - size)
    return Response.json({
      sessionId, revision: 1, exists: true, traceCount: 0, undoRedo: {},
      capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: `u${total - 1}` },
      chain: directory.slice(start, end),
      chatWindow: { start, end, total, directory },
    })
  })

  let releaseCount = 0
  let lastToken: number | undefined
  function TailHost() {
    const scrollContainerRef = useRef<HTMLDivElement>(null)
    const flowColumnRef = useRef<HTMLDivElement>(null)
    const input = { sessionId, running: false, blank: false, chatSnapshot: snapshot, entries: [], order: [], turnNavigationItems: [] }
    return <ContextOsChatExtensionWrapper hostKit={testHostKit} input={input as any}>{view => {
      const token = view?.scrollOverride?.releaseFollowToken
      if (token !== undefined && lastToken !== undefined && token !== lastToken) {
        releaseCount += 1
      }
      if (token !== undefined) lastToken = token
      return <>
        <div data-conversation-scroll="" ref={scrollContainerRef}><div ref={flowColumnRef}>
          {view?.renderFlow?.(flowProps as any, testHostKit)}
        </div></div>
        {view?.renderFloatingBar?.()}
        {view?.renderNavigator?.({ scrollContainerRef, flowColumnRef, items: [], busyTurn: null, onNavigate: vi.fn() } as any)}
      </>
    }}</ContextOsChatExtensionWrapper>
  }

  render(<TailHost />)
  // Initial 3 blocks = 300px <= clientHeight(600) + margin(300) = 900px.
  // Should auto-backfill u17 -> u14 -> u11 -> u8 (12 blocks = 1200px > 900px) and stop cleanly.
  await waitFor(() => expect(block('u8')).toBeTruthy())
  expect(calls.map(p => p.get('beforePlacementId'))).toEqual([null, 'u17', 'u14', 'u11'])
  expect(releaseCount).toBe(0)
  expect(scroller().scrollTop).toBe(600)
})

it('auto-fills an underfilled chatWindow until start=0 and stops cleanly on non-advancing pages', async () => {
  const sessionId = 'reading-autofill-bounded'
  const total = 5
  const calls: URLSearchParams[] = []
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'http://example.test/').searchParams
    calls.push(params)
    const directory = Array.from({ length: total }, (_, i) => ({
      placementId: `b${i}`, nodeId: `node${i}`, kind: 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
    }))
    const before = directory.findIndex(row => row.placementId === params.get('beforePlacementId'))
    const end = before >= 0 ? before : total
    const start = Math.max(0, end - 2)
    return Response.json({
      sessionId, revision: 1, exists: true, traceCount: 0, undoRedo: {},
      capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: `b${total - 1}` },
      chain: directory.slice(start, end),
      chatWindow: { start, end, total, directory },
    })
  })

  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('b0')).toBeTruthy())
  expect(calls.map(p => p.get('beforePlacementId'))).toEqual([null, 'b3', 'b1'])
  expect(scroller().scrollTop).toBe(0)

  // Now verify stall protection when a page response fails to advance start/end
  cleanup()
  const stallId = 'reading-autofill-stall'
  const stallCalls: URLSearchParams[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'http://example.test/').searchParams
    stallCalls.push(params)
    const directory = Array.from({ length: 10 }, (_, i) => ({
      placementId: `st${i}`, nodeId: `node${i}`, kind: 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
    }))
    return Response.json({
      sessionId: stallId, revision: 1, exists: true, traceCount: 0, undoRedo: {},
      capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: 'st9' },
      chain: directory.slice(8, 10),
      chatWindow: { start: 8, end: 10, total: 10, directory },
    })
  })
  render(<Host sessionId={stallId} />)
  await waitFor(() => expect(stallCalls.length).toBe(2))
  // Must not loop infinitely after the non-advancing page response
  await new Promise(resolve => setTimeout(resolve, 40))
  expect(stallCalls.length).toBe(2)
})

it('loads older/newer pages on wheel at scroll boundary even when no scroll event fires', async () => {
  const sessionId = 'reading-wheel-edge'
  const total = 40
  const calls: URLSearchParams[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const params = new URL(url, 'http://example.test/').searchParams
    calls.push(params)
    const directory = Array.from({ length: total }, (_, i) => ({
      placementId: `w${i}`, nodeId: `node${i}`, kind: 'note', title: `turn${i}`,
      body: { text: `turn${i}` }, estimatedTokens: 2, updatedAt: 1, pinned: false, omitted: false, origin: { turn: i + 1 },
    }))
    const index = (name: string) => directory.findIndex(row => row.placementId === params.get(name))
    const anchor = index('anchorPlacementId')
    const before = index('beforePlacementId')
    const after = index('afterPlacementId')
    const size = 10
    const end = before >= 0 ? before : Math.min(total, after >= 0 ? after + size + 1 : anchor >= 0 ? Math.max(size, anchor + size / 2) : total)
    const start = after >= 0 ? after + 1 : Math.max(0, end - size)
    return Response.json({
      sessionId, revision: 1, exists: true, traceCount: 0, undoRedo: {},
      capabilities: { driver: 'native', editable: true },
      activeCursor: { kind: 'placement', placementId: `w${total - 1}` },
      chain: directory.slice(start, end),
      chatWindow: { start, end, total, directory },
    })
  })

  // Open at mid window [15..25) (10 blocks = 1000px > 450px, so no auto-fill)
  remember(sessionId, { anchorPlacementId: 'w20', anchorOffset: 0, scrollTop: 0, atBottom: false })
  render(<Host sessionId={sessionId} />)
  await waitFor(() => expect(block('w15')).toBeTruthy())
  expect(calls.length).toBe(1)

  // Place scrollTop at 0 WITHOUT dispatching a scroll event, then wheel up: must fetch beforePlacementId=w15.
  scroller().scrollTop = 0
  fireEvent.wheel(scroller(), { deltaY: -120 })
  await waitFor(() => expect(block('w5')).toBeTruthy())
  expect(calls[1]?.get('beforePlacementId')).toBe('w15')

  // Place scrollTop at bottom WITHOUT dispatching a scroll event, then wheel down: must fetch afterPlacementId=w24.
  scroller().scrollTop = scroller().scrollHeight - scroller().clientHeight
  fireEvent.wheel(scroller(), { deltaY: 120 })
  await waitFor(() => expect(block('w34')).toBeTruthy())
  expect(calls[2]?.get('afterPlacementId')).toBe('w24')
})
