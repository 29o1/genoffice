// Build-time TrueType -> WOFF2 for renderer font assets.
//
// The renderers reference TrueType masters (`url('./X.ttf')`, `X.ttf?url`)
// because tests, the font tools and the slides main process read those files as
// raw sfnt bytes. Chromium only needs WOFF2 to draw them, which is ~40% of the
// size. This Vite plugin re-encodes every emitted `.ttf` asset of a renderer
// bundle as WOFF2 and rewrites the references in the emitted CSS / JS, so the
// sources stay TrueType and only the shipped copy shrinks.
//
// Encoding follows the W3C WOFF2 recommendation with the null transform for
// every table (glyf/loca transform version 3, all others version 0): the table
// bytes are carried over unchanged and Brotli-compressed as one stream, so the
// decoded sfnt holds exactly the master's tables (DSIG, which no longer signs
// anything, is dropped as the spec recommends). Node's zlib supplies Brotli; no
// font tooling is needed at build time.
import { brotliCompressSync, constants } from 'node:zlib'

const TRUETYPE_FLAVOR = 0x00010000
const WOFF2_SIGNATURE = 0x774f4632 // 'wOF2'

/** UIntBase128 (WOFF2 section 4.1): big-endian 7-bit groups, high bit = more */
function base128(value) {
  const bytes = [value & 0x7f]
  for (let v = value >>> 7; v > 0; v >>>= 7) bytes.unshift(0x80 | (v & 0x7f))
  return bytes
}

/**
 * WOFF2 bytes for a single-face TrueType font, or null when `ttf` is not one
 * (collections and CFF flavours are left alone).
 * @param {Uint8Array} ttf
 * @returns {Buffer | null}
 */
export function ttfToWoff2(ttf) {
  const src = Buffer.from(ttf.buffer, ttf.byteOffset, ttf.byteLength)
  if (src.length < 12 || src.readUInt32BE(0) !== TRUETYPE_FLAVOR) return null
  const numTables = src.readUInt16BE(4)
  if (src.length < 12 + 16 * numTables) return null
  const tables = []
  for (let i = 0; i < numTables; i++) {
    const rec = 12 + 16 * i
    const tag = src.toString('latin1', rec, rec + 4)
    const offset = src.readUInt32BE(rec + 8)
    const length = src.readUInt32BE(rec + 12)
    if (offset + length > src.length) return null
    if (tag !== 'DSIG') tables.push({ tag, data: src.subarray(offset, offset + length) })
  }
  tables.sort((a, b) => (a.tag < b.tag ? -1 : a.tag > b.tag ? 1 : 0))

  const directory = []
  for (const { tag, data } of tables) {
    // tag index 63 = explicit tag; bits 6-7 = transform version (3 = null for glyf/loca)
    directory.push((tag === 'glyf' || tag === 'loca' ? 0xc0 : 0) | 63)
    for (let k = 0; k < 4; k++) directory.push(tag.charCodeAt(k))
    directory.push(...base128(data.length))
  }
  const compressed = brotliCompressSync(Buffer.concat(tables.map((t) => t.data)), {
    params: {
      [constants.BROTLI_PARAM_MODE]: constants.BROTLI_MODE_FONT,
      [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
    },
  })
  const totalSfntSize = tables.reduce(
    (n, t) => n + ((t.data.length + 3) & ~3),
    12 + 16 * tables.length,
  )
  const unpadded = 48 + directory.length + compressed.length
  const out = Buffer.alloc((unpadded + 3) & ~3)
  out.writeUInt32BE(WOFF2_SIGNATURE, 0)
  out.writeUInt32BE(TRUETYPE_FLAVOR, 4)
  out.writeUInt32BE(out.length, 8)
  out.writeUInt16BE(tables.length, 12)
  out.writeUInt32BE(totalSfntSize, 16)
  out.writeUInt32BE(compressed.length, 20)
  out.writeUInt16BE(1, 24) // majorVersion of the encoded font data
  Buffer.from(directory).copy(out, 48)
  compressed.copy(out, 48 + directory.length)
  return out
}

const basename = (path) => path.slice(path.lastIndexOf('/') + 1)
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Vite plugin: ship the bundle's `.ttf` assets as `.woff2`. References are
 * rewritten by file name (the build hash keeps them unique) and a `truetype`
 * format() hint next to a rewritten url() becomes `woff2`.
 * @returns {import('vite').Plugin}
 */
export function woff2FontAssets() {
  return {
    name: 'genoffice:woff2-font-assets',
    apply: 'build',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const renamed = new Map()
      for (const [key, file] of Object.entries(bundle)) {
        if (file.type !== 'asset' || !file.fileName.endsWith('.ttf')) continue
        const woff2 = ttfToWoff2(
          typeof file.source === 'string' ? Buffer.from(file.source, 'latin1') : file.source,
        )
        if (!woff2) continue
        const fileName = file.fileName.replace(/\.ttf$/, '.woff2')
        delete bundle[key]
        this.emitFile({ type: 'asset', fileName, source: woff2 })
        renamed.set(basename(file.fileName), basename(fileName))
      }
      if (!renamed.size) return
      const names = new RegExp([...renamed.keys()].map(escapeRe).join('|'), 'g')
      const rename = (text) => text.replace(names, (name) => renamed.get(name))
      // url(<renamed>.woff2) format("truetype"[-variations]) -> format("woff2"[-variations])
      const targets = [...renamed.values()].map(escapeRe).join('|')
      const hint = new RegExp(
        `(url\\(\\s*["']?[^"')]*(?:${targets})["']?\\s*\\)\\s*)format\\(\\s*(["'])truetype(-variations)?\\2\\s*\\)`,
        'g',
      )
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') file.code = rename(file.code)
        else if (file.fileName.endsWith('.css') && typeof file.source === 'string')
          file.source = rename(file.source).replace(hint, '$1format($2woff2$3$2)')
        else if (file.fileName.endsWith('.html') && typeof file.source === 'string')
          file.source = rename(file.source)
      }
    },
  }
}
