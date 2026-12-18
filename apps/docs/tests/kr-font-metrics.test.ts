/**
 * Advance-width contract of the one bundled KR-derived face (fonts/README.md):
 * GenOfficeCheLatinKR.woff2 backs 'GenOffice Che Latin KR' and
 * 'GenOffice SimSun Latin' (SimSun's half-width ASCII). The hangul subsets are
 * no longer bundled; their families resolve to system faces.
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { advanceEm, readWoff2 } from './helpers/woff2-metrics'

const FONTS = join(__dirname, '../src/renderer/fonts')

describe('GenOffice Che Latin KR (fixed-pitch half-width)', () => {
  const che = readWoff2(join(FONTS, 'GenOfficeCheLatinKR.woff2'))

  it('every printable ASCII advance is exactly 0.5em (probe 2026-08-24: real -Che faces)', () => {
    for (let cp = 0x20; cp <= 0x7e; cp++) {
      expect(advanceEm(che, cp), `U+${cp.toString(16)}`).toBeCloseTo(0.5, 3)
    }
  })
})
