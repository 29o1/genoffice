import { createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import type { Plugin } from 'vite'
import { woff2FontAssets } from '../../tools/vite-woff2-font-assets.mjs'

const require = createRequire(import.meta.url)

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

// Resolve workspace packages from this checkout's sources: in a git worktree
// node_modules is a symlink into the main checkout, so bare specifiers would
// silently bundle the other checkout's (possibly stale) code.
const localAlias = {
  '@genoffice/docx-engine/lazy-media': resolve(
    __dirname,
    '../../packages/docx-engine/src/lazy-media.ts',
  ),
  '@genoffice/docx-engine/zip-splice': resolve(
    __dirname,
    '../../packages/docx-engine/src/zip-splice.ts',
  ),
  '@genoffice/docx-engine': resolve(__dirname, '../../packages/docx-engine/src/index.ts'),
}

export default defineConfig({
  // Main and preload use only electron + node builtins; bundle everything so
  // the packaged app doesn't rely on node_modules at runtime.
  // @genoffice/* deps ship as raw TS source with extensionless imports, so they
  // must be bundled — externalizing them yields ERR_MODULE_NOT_FOUND under Node
  // (same setup as apps/slides).
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          '@genoffice/docx-engine',
          '@genoffice/electron-utils',
          '@genoffice/font-metrics',
          '@genoffice/xlsx-gateway',
        ],
      }),
    ],
    resolve: { alias: localAlias },
  },
  preload: {
    // Sandboxed preload scripts cannot require arbitrary npm packages at
    // runtime, so the drop-open bridge must be bundled, not externalized.
    plugins: [externalizeDepsPlugin({ exclude: ['@genoffice/electron-utils'] })],
  },
  renderer: {
    // fonts.css names TrueType masters (tests and font tools read them); ship WOFF2
    plugins: [react(), serveSharedPdfjsDevPlugin(), woff2FontAssets()],
    resolve: { alias: localAlias },
    server: {
      // Overridable so multiple genoffice dev instances can coexist (default 5173).
      port: Number(process.env.DOCS_DEV_PORT) || 5173,
      strictPort: Boolean(process.env.DOCS_DEV_PORT),
    },
  },
})
