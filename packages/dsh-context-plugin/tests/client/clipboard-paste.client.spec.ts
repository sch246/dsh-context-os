import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  readContextClipboardForPaste,
  writeContextClipboard,
} from '../../src/client/context-os/api.ts'

describe('readContextClipboardForPaste', () => {
  afterEach(() => {
    window.localStorage.clear()
    vi.restoreAllMocks()
  })

  it('falls back to local envelope on clipboard read permission errors or empty text', async () => {
    await writeContextClipboard([{ kind: 'note', title: 'Saved', text: 'local-body' }])

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockRejectedValue(new DOMException('Denied', 'NotAllowedError')),
      },
    })
    const fromDenied = await readContextClipboardForPaste()
    expect(fromDenied?.[0]?.title).toBe('Saved')

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockResolvedValue('   '),
      },
    })
    const fromEmpty = await readContextClipboardForPaste()
    expect(fromEmpty?.[0]?.title).toBe('Saved')
  })

  it('propagates corrupted ContextOS clipboard marker errors instead of silently pasting stale localStorage', async () => {
    await writeContextClipboard([{ kind: 'note', title: 'StaleLocal', text: 'stale-body' }])

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockResolvedValue('text\n\n<!-- DSH_CONTEXT_OS_CLIPBOARD_V1:{bad json -->'),
      },
    })
    await expect(readContextClipboardForPaste()).rejects.toThrow(/结构数据已损坏/)

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        readText: vi.fn().mockResolvedValue('text\n\n<!-- DSH_CONTEXT_OS_CLIPBOARD_V1:{"version":1,"blocks":[]}'),
      },
    })
    await expect(readContextClipboardForPaste()).rejects.toThrow(/结构标记不完整/)
  })
})
