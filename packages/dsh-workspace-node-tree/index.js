import { registerNodeTreeRoutes, createRunningSessionObserver } from './src/http.js'

export const name = 'dsh-workspace-node-tree'
export const inject = []

export function apply(ctx) {
  const observer = createRunningSessionObserver({ ctx, rootCtx: ctx })
  if (typeof ctx?.effect === 'function') {
    ctx.effect(() => () => observer.dispose(), 'dsh-workspace-node-tree.running-observer')
  }

  const mount = (scope) => {
    const conn = scope?.connection || ctx?.connection
    if (!conn?.fetch?.register) return
    const register = () => registerNodeTreeRoutes(conn, { ctx: scope || ctx, rootCtx: ctx, observer })
    if (typeof scope?.effect === 'function') {
      scope.effect(register, 'dsh-workspace-node-tree.http')
    } else if (typeof ctx?.effect === 'function') {
      ctx.effect(register, 'dsh-workspace-node-tree.http')
    } else {
      register()
    }
    scope?.logger?.info?.('[dsh-workspace-node-tree] Registered HTTP routes at /api/dsh-node-tree.*')
  }

  if (typeof ctx?.inject === 'function') {
    ctx.inject(['connection'], mount)
  } else {
    mount(ctx)
  }

  ctx?.logger?.info?.('[dsh-workspace-node-tree] Active')
}
