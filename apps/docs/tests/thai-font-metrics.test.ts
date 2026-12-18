/**
 * Chain and line-factor contract of the Thai aliases (fonts/README.md): Word for
 * Mac lays TH SarabunPSK out real and substitutes Cordia New for every other
 * Thai family (probe 2026-11-03). EN/ZH builds keep only the size-adjusted
 * Latin faces of 'GenOffice Cordia' / 'GenOffice Sarabun'; Thai glyphs come
 * from the system Thai face.
 */
import { describe, expect, it } from 'vitest'
import { cssFontFamily, lineHeightFactor } from '../src/renderer/text-layout/font-rules'
import { resolveDeclaredFace } from '../src/renderer/font-resolve'

describe('GenOffice Cordia / Sarabun (Word Thai Latin metrics)', () => {
  it('missing Thai families chain to the Cordia face, TH SarabunPSK to its own', () => {
    expect(cssFontFamily('TH SarabunIT\u0e59')).toMatch(
      /^['"]TH SarabunIT\u0e59['"],'GenOffice Cordia'/,
    )
    expect(cssFontFamily('Angsana New')).toContain("'GenOffice Cordia'")
    expect(cssFontFamily('TH SarabunPSK')).toContain("'GenOffice Sarabun'")
    expect(cssFontFamily('Tahoma')).not.toContain('GenOffice Cordia')
  })

  it('line factors follow the Word faces (Cordia hhea 1.147, Sarabun 1.31; shipped faces real)', () => {
    expect(resolveDeclaredFace('TH SarabunIT\u0e59')?.family).toBe('Cordia New')
    expect(lineHeightFactor('TH SarabunIT\u0e59')).toBeCloseTo(1.147, 3)
    expect(lineHeightFactor('Cordia New')).toBeCloseTo(1.147, 3)
    expect(lineHeightFactor('TH SarabunPSK')).toBeCloseTo(1.31, 3)
    expect(lineHeightFactor('Angsana New')).toBe(1.3508)
    expect(lineHeightFactor('Browallia New')).toBe(1.2495)
  })
})
