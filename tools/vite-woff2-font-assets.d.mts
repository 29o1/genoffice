import type { Plugin } from 'vite'

/** WOFF2 bytes (null-transform tables, Brotli) for a single-face TrueType font, else null */
export function ttfToWoff2(ttf: Uint8Array): Buffer | null

/** Vite plugin: ship a renderer bundle's `.ttf` assets as `.woff2` */
export function woff2FontAssets(): Plugin
