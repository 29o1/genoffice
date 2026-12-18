import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import { woff2FontAssets } from '../../tools/vite-woff2-font-assets.mjs'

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
    plugins: [react(), woff2FontAssets()],
  },
})
