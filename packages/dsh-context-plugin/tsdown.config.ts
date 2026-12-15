import { readFile } from 'node:fs/promises'
import { basename, dirname, resolve } from 'node:path'
import { transform } from 'lightningcss'
import type { TsdownPlugin } from 'tsdown'

const CSS_VIRTUAL_PREFIX = '\0dsh-css:'
const CSS_VIRTUAL_SUFFIX = '.mjs'

function cssModules(): TsdownPlugin {
  return {
    name: 'context-os-css-modules',
    resolveId(source, importer) {
      if (!source.endsWith('.module.css')) return
      const path = resolve(importer ? dirname(importer) : process.cwd(), source)
      return `${CSS_VIRTUAL_PREFIX}${path}${CSS_VIRTUAL_SUFFIX}`
    },
    async load(id) {
      if (!id.startsWith(CSS_VIRTUAL_PREFIX)) return
      const filename = id.slice(CSS_VIRTUAL_PREFIX.length, -CSS_VIRTUAL_SUFFIX.length)
      this.addWatchFile(filename)
      const result = transform({ filename, code: await readFile(filename), cssModules: true, minify: true })
      const classes = Object.fromEntries(Object.entries(result.exports ?? {}).map(([key, value]) => [key, value.name]))
      return [
        `const tagId = ${JSON.stringify(`${PLUGIN_ID}/`)} + ${JSON.stringify(basename(filename))};`,
        'if (typeof document !== "undefined") {',
        ' let tag = document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]");',
        ' if (!tag) { tag = document.createElement("style"); tag.dataset.pluginCss = tagId; document.head.appendChild(tag); }',
        ` tag.textContent = ${JSON.stringify(result.code.toString())};`,
        '}',
        `export default ${JSON.stringify(classes)};`,
      ].join('\n')
    },
  }
}

const PLUGIN_ID = '@dsh-external/dsh-context-os'

const CLIENT_EXTERNALS = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-primitives',
]

export default [
  {
    entry: ['src/index.ts', 'src/history-worker.ts'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: true,
    deps: {
      onlyBundle: false,
      alwaysBundle: [/.*/],
    },
  },
  {
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: ['cjs'],
    platform: 'browser',
    target: 'es2022',
    fixedExtension: false,
    dts: false,
    sourcemap: true,
    clean: false,
    define: {
      'process.env.NODE_ENV': JSON.stringify(process.env['NODE_ENV'] ?? 'production'),
    },
    deps: {
      neverBundle: [...CLIENT_EXTERNALS],
      alwaysBundle: (id: string) => !CLIENT_EXTERNALS.includes(id),
    },
    plugins: [cssModules()],
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(PLUGIN_ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
      codeSplitting: false,
    },
  },
]
