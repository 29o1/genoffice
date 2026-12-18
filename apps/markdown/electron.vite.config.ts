import { createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)

const KATEX_CSS_RE = /[\\/]katex[\\/]dist[\\/]katex(?:\.min)?\.css(?:$|\?)/
const KATEX_FALLBACK_FONT_RE =
  /,url\(fonts\/[^)]+\.(?:woff|ttf)\)\s*format\(["'](?:woff|truetype)["']\)/g

// Electron runs modern Chromium where woff2 is always supported; drop legacy
// woff/ttf fallbacks from KaTeX CSS (both main stylesheet and ?inline print CSS)
// so Vite emits only woff2 font files without broken references.
function katexWoff2OnlyPlugin(): Plugin {
  return {
    name: 'katex-woff2-only',
    enforce: 'pre',
    transform(code, id) {
      if (!KATEX_CSS_RE.test(id)) return null
      const next = code.replace(KATEX_FALLBACK_FONT_RE, '')
      return next === code ? null : { code: next, map: null }
    },
  }
}

// Serve shared pdf.js assets in dev mode; packaged builds route /shared-pdfjs/*
// to Resources/modules/pdf/renderer/pdfjs/ via the genoffice-app:// protocol.
function serveSharedPdfjsDevPlugin(): Plugin {
  const files = new Map([
    ['/shared-pdfjs/pdf.min.mjs', require.resolve('pdfjs-dist/legacy/build/pdf.min.mjs')],
    [
      '/shared-pdfjs/pdf.worker.min.mjs',
      require.resolve('pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
    ],
  ])
  return {
    name: 'serve-shared-pdfjs-dev',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?')[0]
        const filePath = pathname ? files.get(pathname) : undefined
        if (!filePath) return next()
        res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
        createReadStream(filePath).pipe(res)
      })
    },
  }
}

// npm hoists some @tiptap packages to the repo root (shared with docs at a
// different version) and nests others under this app — dedupe forces every
// import onto this app's single copy so the bundle never carries two cores.
const TIPTAP_DEDUPE = [
  '@tiptap/core',
  '@tiptap/pm',
  '@tiptap/react',
  '@tiptap/extensions',
  '@tiptap/extension-list',
  '@tiptap/extension-table',
  '@tiptap/extension-image',
  '@tiptap/suggestion',
  '@tiptap/markdown',
  '@tiptap/extension-code-block',
]

export default defineConfig({
  // @genoffice/i18n and @genoffice/electron-utils ship as TS source — must be bundled
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@genoffice/i18n', '@genoffice/electron-utils'] })],
  },
  preload: {
    // same bundling requirement as main (see comment above)
    plugins: [externalizeDepsPlugin({ exclude: ['@genoffice/i18n', '@genoffice/electron-utils'] })],
  },
  renderer: {
    plugins: [react(), katexWoff2OnlyPlugin(), serveSharedPdfjsDevPlugin()],
    resolve: { dedupe: TIPTAP_DEDUPE },
    server: {
      port: Number(process.env.MARKDOWN_DEV_PORT) || 5177,
      strictPort: Boolean(process.env.MARKDOWN_DEV_PORT),
    },
  },
})
