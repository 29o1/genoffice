import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { woff2FontAssets } from '../../tools/vite-woff2-font-assets.mjs'

const ENGINE_RENDER_ENTRY_RE = /@univerjs[\\/]engine-render[\\/]lib[\\/]es[\\/]index\.js$/
const PATTERN_LOADERS_BLOCK_RE = /const PATTERN_LOADERS = \{[\s\S]*?\};/
const PATTERN_LOADER_ENTRY_RE = /\["([a-z0-9-]+)"\]:\s*\(\)\s*=>\s*import\("\.\/[^"]+"\)/g
const KEPT_HYPHEN_LOCALES = new Set(['en-us', 'en-gb', 'zh-latn-pinyin'])

/**
 * Strip non-EN/ZH TeX hyphenation pattern chunks from @univerjs/engine-render.
 * Hyphen.loadPattern gracefully no-ops when a loader resolves to an empty object.
 */
function trimUniverHyphenationPlugin(): Plugin {
  return {
    name: 'trim-univer-hyphenation',
    transform(code, id) {
      if (!ENGINE_RENDER_ENTRY_RE.test(id)) return null
      const next = code.replace(PATTERN_LOADERS_BLOCK_RE, (block) =>
        block.replace(PATTERN_LOADER_ENTRY_RE, (match, lang: string) =>
          KEPT_HYPHEN_LOCALES.has(lang) ? match : `["${lang}"]: () => Promise.resolve({})`,
        ),
      )
      return next === code ? null : { code: next, map: null }
    },
  }
}

export default defineConfig({
  main: {
    // @genoffice/* workspace packages ship TS source (no build step, no
    // compiled entry point) — externalizing them makes Node's ESM loader try
    // to resolve their relative imports at runtime and fail. Bundle those;
    // externalize everything else (Electron, zod, node builtins).
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          '@genoffice/docx-engine',
          '@genoffice/electron-utils',
          '@genoffice/i18n',
          '@genoffice/pptx-render',
          '@genoffice/xlsx-gateway',
        ],
      }),
    ],
  },
  preload: {
    // Sandboxed preload scripts cannot require arbitrary npm packages at
    // runtime, so the drop-open bridge and the measurement-unit channels
    // must be bundled, not externalized.
    plugins: [externalizeDepsPlugin({ exclude: ['@genoffice/electron-utils', '@genoffice/ui'] })],
  },
  renderer: {
    // the Carlito faces are TrueType masters shared with slides main; ship WOFF2
    plugins: [react(), trimUniverHyphenationPlugin(), woff2FontAssets()],
  },
})
