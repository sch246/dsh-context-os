import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  DshContextManager,
  createContextTools,
  registerContextHttpRoutes,
  type ConnectionFetchRegistration,
} from '../../src/index.ts'

export function withTempDir(fn: (dir: string) => void | Promise<void>): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-ctx-plugin-'))
  return Promise.resolve()
    .then(() => fn(dir))
    .finally(() => {
      rmSync(dir, { recursive: true, force: true })
    })
}

export function getToolMap(manager: DshContextManager) {
  return new Map(createContextTools(manager).map((t) => [t.name, t]))
}

export function mountHttpRoutes(
  manager: DshContextManager,
  options?: Parameters<typeof registerContextHttpRoutes>[2],
) {
  const routes = new Map<string, ConnectionFetchRegistration>()
  const dispose = registerContextHttpRoutes(
    {
      fetch: {
        register(route) {
          routes.set(route.path, route)
          return () => {
            routes.delete(route.path)
          }
        },
      },
    },
    manager,
    options,
  )

  const callRoute = async (path: string, init?: RequestInit) => {
    const cleanPath = path.split('?')[0]!
    const route = routes.get(cleanPath)
    if (!route) throw new Error(`Route not registered: ${cleanPath}`)
    return route.fetch(new Request(`http://localhost${path}`, init))
  }

  const postJson = (path: string, body: unknown) =>
    callRoute(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })

  return { routes, dispose, callRoute, postJson }
}
