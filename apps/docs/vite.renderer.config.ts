import { createReadStream } from 'node:fs'
import { createRequire } from 'node:module'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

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

// renderer-only dev server (embedded by the shell via DOCS_RENDERER_URL for HMR; no standalone Electron)
export default defineConfig({
  root: 'src/renderer',
  plugins: [react(), serveSharedPdfjsDevPlugin()],
  server: {
    port: Number(process.env.DOCS_DEV_PORT) || 5173,
    strictPort: true,
  },
})
