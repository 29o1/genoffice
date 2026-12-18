import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'

// shaped-metrics pulls in the harfbuzz wasm (?asset only resolves in electron builds)
vi.mock('../src/main/shaped-metrics', () => ({
  initShapedMetrics: () => {},
  shapedMeasure: () => null,
  shapedFamily: () => null,
  gtMeasure: () => null,
  complexScriptOf: () => null,
}))

import { bundledFontFiles, setBundledFontDirs } from '../src/main/fonts'

/**
 * The main bundle ships no Carlito copy of its own: it reads the slides
 * renderer's build-hashed assets, or the @genoffice/ui sources in a checkout.
 */
describe('bundledFontFiles', () => {
  const dir = mkdtempSync(join(tmpdir(), 'slides-bundled-fonts-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('matches build-hashed renderer assets without confusing Bold and BoldItalic', () => {
    for (const name of [
      'Carlito-Regular-D3x_9a.ttf',
      'Carlito-Bold-Qw-12.ttf',
      'Carlito-BoldItalic-Zz09.ttf',
      'Carlito-Italic-a1B2.ttf',
      'index-abc.js',
      'Carlito-Bold-x.woff2',
    ])
      writeFileSync(join(dir, name), '')
    setBundledFontDirs([join(dir, 'missing'), dir])
    expect(bundledFontFiles()).toEqual({
      'Carlito-Regular': join(dir, 'Carlito-Regular-D3x_9a.ttf'),
      'Carlito-Bold': join(dir, 'Carlito-Bold-Qw-12.ttf'),
      'Carlito-Italic': join(dir, 'Carlito-Italic-a1B2.ttf'),
      'Carlito-BoldItalic': join(dir, 'Carlito-BoldItalic-Zz09.ttf'),
    })
  })

  it('reads the unhashed @genoffice/ui sources of a checkout', () => {
    const src = resolve(process.cwd(), '../../packages/ui/src/fonts')
    setBundledFontDirs([src])
    const files = bundledFontFiles()
    expect(Object.keys(files).sort()).toEqual([
      'Carlito-Bold',
      'Carlito-BoldItalic',
      'Carlito-Italic',
      'Carlito-Regular',
    ])
    expect(files['Carlito-Regular']).toBe(join(src, 'Carlito-Regular.ttf'))
  })
})
