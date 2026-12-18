import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileAdvanceWidths, isWoff2, woff2ToSfnt } from '../src'

const DOCS_FONTS = resolve(__dirname, '../../../apps/docs/src/renderer/fonts')
const POPPINS = resolve(DOCS_FONTS, 'GenOfficePoppins-Regular-subset.woff2')
const CHE_LATIN = resolve(DOCS_FONTS, 'GenOfficeCheLatinKR.woff2')
const CARLITO = resolve(__dirname, '../../ui/src/fonts/Carlito-Regular.ttf')

describe('woff2ToSfnt', () => {
  it('keeps the untransformed metric tables of a bundled subset', () => {
    const data = readFileSync(POPPINS)
    expect(isWoff2(data)).toBe(true)
    const sfnt = woff2ToSfnt(data)!
    const tags = new Set<string>()
    for (let t = 0; t < sfnt.readUInt16BE(4); t++)
      tags.add(sfnt.toString('latin1', 12 + 16 * t, 16 + 16 * t))
    for (const tag of ['cmap', 'head', 'hhea', 'hmtx']) expect(tags.has(tag)).toBe(true)
  })

  it('is not a woff2: plain sfnt and garbage return null', () => {
    expect(woff2ToSfnt(readFileSync(CARLITO))).toBeNull()
    expect(woff2ToSfnt(Buffer.from('wOF2 but far too short'))).toBeNull()
  })

  it('fileAdvanceWidths reads a .woff2 face', () => {
    // Poppins subset: proportional Latin (W wider than i), no Han
    const [i, w, han] = fileAdvanceWidths(POPPINS, 'iW中', 1000)!
    expect(i).toBeGreaterThan(2000)
    expect(i).toBeLessThan(8000)
    expect(w).toBeGreaterThan(14000)
    expect(w).toBeLessThan(24000)
    expect(han).toBeNaN()
    // Che Latin subset: fixed 0.5em ASCII (10000 twips at 1000pt)
    const [a] = fileAdvanceWidths(CHE_LATIN, 'a', 1000)!
    expect(a).toBe(10000)
  })
})
