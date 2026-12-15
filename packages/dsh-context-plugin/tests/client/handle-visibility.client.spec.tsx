// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { PortalMenu } from '../../src/client/context-os/PortalMenu.tsx'
import { apply } from '../../src/client/index.ts'
import type { DefaultPinSettingsProps } from '../../src/client/DefaultPinSettings.tsx'
import { zh } from '../../src/client/default-pin-settings-locales.ts'
import type { ComponentType } from 'react'

afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals() })

function box(x: number, y: number, width: number, height: number): DOMRect {
  return { x, y, width, height, top: y, left: x, right: x + width, bottom: y + height, toJSON: () => ({}) }
}

describe('left-start portal menus', () => {
  it.each([
    [500, 1000, 296, 80],
    [30, 1000, 56, 80],
    [80, 250, 42, 80],
    [500, 1000, 296, 492],
  ])('places anchor x=%i within viewport width=%i', (x, width, left, top) => {
    const anchor = document.createElement('button')
    document.body.append(anchor)
    vi.stubGlobal('innerWidth', width)
    vi.stubGlobal('innerHeight', 800)
    const y = top === 492 ? 760 : 80
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this === anchor ? box(x, y, 22, 22) : box(0, 0, 200, 300)
    })
    const view = render(<PortalMenu open anchorEl={anchor} placement="left-start" onClose={vi.fn()}>menu</PortalMenu>)
    const menu = screen.getByRole('menu')
    expect(menu.style.left).toBe(`${left}px`)
    expect(menu.style.top).toBe(`${top}px`)
    view.unmount()
    anchor.remove()
  })

  it('remeasures changed menu size and disconnects its observer', () => {
    let resize: (() => void) | undefined
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe() {}
      disconnect = disconnect
    })
    const anchor = document.createElement('button')
    document.body.append(anchor)
    let menuWidth = 150
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this === anchor ? box(500, 80, 22, 22) : box(0, 0, menuWidth, 300)
    })
    const view = render(<PortalMenu open anchorEl={anchor} placement="left-start" onClose={vi.fn()}>menu</PortalMenu>)
    expect(screen.getByRole('menu').style.left).toBe('346px')
    menuWidth = 200
    act(() => resize?.())
    expect(screen.getByRole('menu').style.left).toBe('296px')
    view.unmount()
    expect(disconnect).toHaveBeenCalledOnce()
    anchor.remove()
  })

  it('keeps the default bottom-start direction', () => {
    const anchor = document.createElement('button')
    document.body.append(anchor)
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this === anchor ? box(500, 80, 22, 22) : box(0, 0, 200, 300)
    })
    const view = render(<PortalMenu open anchorEl={anchor} onClose={vi.fn()}>menu</PortalMenu>)
    expect(screen.getByRole('menu').style.left).toBe('500px')
    expect(screen.getByRole('menu').style.top).toBe('106px')
    view.unmount()
    anchor.remove()
  })
})

it('registers handle preferences only on the plugin page, updates global handle opacity, and disposes its resources', () => {
  const disposers: Array<() => void> = []
  const registrations = new Map<string, { descriptor: Record<string, unknown>; component: ComponentType<DefaultPinSettingsProps> }>()
  apply({
    effect: (setup) => { const dispose = setup(); if (dispose) disposers.push(dispose); return () => dispose?.() },
    slots: {
      inject: (_name, setup) => { const dispose = setup(); disposers.push(dispose); return dispose },
      register: (descriptor, component) => {
        const id = String(descriptor.id ?? descriptor.name)
        registrations.set(id, { descriptor, component: component as ComponentType<DefaultPinSettingsProps> })
        return () => { registrations.delete(id) }
      },
    },
  })
  expect(registrations.has('context-os-handle-visibility')).toBe(false)
  const Setting = registrations.get('plugins.row.config')!.component
  render(<Setting view="page" t={key => zh[key]} />)
  const toggle = screen.getByRole('switch', { name: zh.handles })
  expect(toggle.getAttribute('aria-checked')).toBe('true')
  expect(document.documentElement.style.getPropertyValue('--dsh-context-supplemental-handle-opacity')).toBe('0.72')
  fireEvent.click(toggle)
  expect(toggle.getAttribute('aria-checked')).toBe('false')
  expect(document.documentElement.style.getPropertyValue('--dsh-context-supplemental-handle-opacity')).toBe('0')
  for (const dispose of disposers.reverse()) dispose()
  expect(registrations.size).toBe(0)
  expect(document.documentElement.style.getPropertyValue('--dsh-context-supplemental-handle-opacity')).toBe('')
})
