import type { ReactElement } from 'react'
import { render as testingRender, type RenderOptions } from '@testing-library/react'
import { HostKitProvider } from '../../../src/client/context-os/host-kit.tsx'
import { testHostKit } from './host.tsx'
export function render(ui: ReactElement, options?: RenderOptions) {
  const rendered = testingRender(<HostKitProvider kit={testHostKit}>{ui}</HostKitProvider>, options)
  return { ...rendered, rerender: (next: ReactElement) => rendered.rerender(<HostKitProvider kit={testHostKit}>{next}</HostKitProvider>) }
}
