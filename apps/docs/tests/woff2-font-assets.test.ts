/**
 * tools/vite-woff2-font-assets.mjs ships the renderer's TrueType assets as
 * WOFF2 (null-transform tables + Brotli). The decoded sfnt must hold the
 * master's tables byte for byte, or Chromium would draw different glyphs and
 * advances than the layout model measures from the .ttf files.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { woff2ToSfnt } from '@genoffice/font-metrics'
import { ttfToWoff2, woff2FontAssets } from '../../../tools/vite-woff2-font-assets.mjs'

const FONTS = join(__dirname, '../src/renderer/fonts')
const UI_FONTS = join(__dirname, '../../../packages/ui/src/fonts')

function tables(sfnt: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>()
  for (let i = 0, n = sfnt.readUInt16BE(4); i < n; i++) {
    const rec = 12 + 16 * i
    const offset = sfnt.readUInt32BE(rec + 8)
    out.set(
      sfnt.toString('latin1', rec, rec + 4),
      sfnt.subarray(offset, offset + sfnt.readUInt32BE(rec + 12)),
    )
  }
  return out
}

describe('ttfToWoff2', () => {
  for (const path of [
    join(UI_FONTS, 'Carlito-Regular.ttf'),
    join(FONTS, 'LiberationSerif-Bold.ttf'),
    join(FONTS, 'MonaspaceNeon-VF.ttf'),
    join(FONTS, 'AptosGO-Regular.ttf'),
  ]) {
    it(`round-trips ${path.slice(path.lastIndexOf('/') + 1)} table for table`, () => {
      const ttf = readFileSync(path)
      const woff2 = ttfToWoff2(ttf)!
      expect(woff2.readUInt32BE(0)).toBe(0x774f4632)
      expect(woff2.readUInt32BE(8)).toBe(woff2.length)
      expect(woff2.length % 4).toBe(0)
      expect(woff2.length).toBeLessThan(ttf.length * 0.6)
      const original = tables(ttf)
      original.delete('DSIG')
      const decoded = tables(woff2ToSfnt(woff2)!)
      expect([...decoded.keys()].sort()).toEqual([...original.keys()].sort())
      for (const [tag, bytes] of original) expect(decoded.get(tag)!.equals(bytes), tag).toBe(true)
      // totalSfntSize: header + directory + 4-byte padded tables
      let size = 12 + 16 * original.size
      for (const bytes of original.values()) size += (bytes.length + 3) & ~3
      expect(woff2.readUInt32BE(16)).toBe(size)
    }, 60_000)
  }

  it('leaves non-TrueType input alone', () => {
    expect(ttfToWoff2(readFileSync(join(FONTS, 'GenOfficePUABlank.woff2')))).toBeNull()
    expect(ttfToWoff2(Buffer.from('OTTO0000'))).toBeNull()
  })
})

describe('woff2FontAssets', () => {
  it('re-emits .ttf assets as .woff2 and rewrites CSS, JS and format() hints', () => {
    const ttf = readFileSync(join(UI_FONTS, 'Carlito-Bold.ttf'))
    const bundle: Record<
      string,
      { type: string; fileName: string; source?: unknown; code?: string }
    > = {
      'assets/Carlito-Bold-Ab_1.ttf': {
        type: 'asset',
        fileName: 'assets/Carlito-Bold-Ab_1.ttf',
        source: new Uint8Array(ttf),
      },
      'assets/index.css': {
        type: 'asset',
        fileName: 'assets/index.css',
        source:
          '@font-face{src:url(./Carlito-Bold-Ab_1.ttf) format("truetype")}' +
          "@font-face{src:local(x),url('./Carlito-Bold-Ab_1.ttf')}" +
          '@font-face{src:url(./Other.woff2) format("truetype")}',
      },
      'assets/index.js': {
        type: 'chunk',
        fileName: 'assets/index.js',
        code: 'const u=new URL("Carlito-Bold-Ab_1.ttf",import.meta.url).href',
      },
    }
    const emitted: Array<{ fileName: string; source: Buffer }> = []
    const plugin = woff2FontAssets() as unknown as {
      generateBundle: (this: unknown, o: unknown, b: typeof bundle) => void
    }
    plugin.generateBundle.call(
      { emitFile: (f: (typeof emitted)[0]) => emitted.push(f) },
      {},
      bundle,
    )
    expect(bundle['assets/Carlito-Bold-Ab_1.ttf']).toBeUndefined()
    expect(emitted.map((f) => f.fileName)).toEqual(['assets/Carlito-Bold-Ab_1.woff2'])
    expect(woff2ToSfnt(emitted[0]!.source)).not.toBeNull()
    expect(bundle['assets/index.css']!.source).toBe(
      '@font-face{src:url(./Carlito-Bold-Ab_1.woff2) format("woff2")}' +
        "@font-face{src:local(x),url('./Carlito-Bold-Ab_1.woff2')}" +
        // only renamed urls change their hint
        '@font-face{src:url(./Other.woff2) format("truetype")}',
    )
    expect(bundle['assets/index.js']!.code).toBe(
      'const u=new URL("Carlito-Bold-Ab_1.woff2",import.meta.url).href',
    )
  }, 60_000)
})
