import { defineConfig } from 'vitest/config'
import { fileURLToPath } from 'node:url'
const fixture = (name: string) => fileURLToPath(new URL(`./packages/dsh-context-plugin/tests/client/fixtures/${name}`, import.meta.url))
export default defineConfig({
  resolve: { alias: {
    '@deepseek-ai/dsh-client-ui-primitives': fixture('primitives.tsx'),
    '@deepseek-ai/dsh-client-store': fixture('store.ts'),
  } },
  test: { environment: 'jsdom', include: ['packages/dsh-context-plugin/tests/client/**/*.spec.tsx'], setupFiles: [fixture('setup.ts')], css: { modules: { classNameStrategy: 'non-scoped' } } },
})
