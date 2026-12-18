/**
 * EN/ZH builds bundle no CJK font files (fonts/README.md "CJK fallback"): the
 * CJK and KR chain families resolve to installed system faces through local()
 * sources only, and keep the content box of the subsets they replaced so the
 * grid strut (stand-in-boxes.json) and pagination stay put. Every url() the
 * renderer's font CSS names must exist, so no face 404s at runtime.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import standInBoxes from '../src/renderer/fonts/stand-in-boxes.json'

const FONTS = join(__dirname, '../src/renderer/fonts')
const UI_FONTS = join(__dirname, '../../../packages/ui/src/fonts')
/** both stylesheets without comments (provenance notes name the removed files) */
const css = ['fonts.css', 'fonts.generated.css']
  .map((f) => readFileSync(join(FONTS, f), 'utf8'))
  .join('\n')
  .replace(/\/\*[\s\S]*?\*\//g, '')

function faces(family: string) {
  return [...css.matchAll(/@font-face\s*\{([^}]*)\}/g)]
    .map((m) => m[1]!)
    .filter((body) => body.includes(`font-family: '${family}'`))
    .map((body) => ({
      src: /src:\s*([^;]+);/.exec(body)?.[1] ?? '',
      range: /unicode-range:\s*([^;]+);/.exec(body)?.[1],
      ascent: Number(/ascent-override:\s*([\d.]+)%/.exec(body)?.[1] ?? NaN) / 100,
      descent: Number(/descent-override:\s*([\d.]+)%/.exec(body)?.[1] ?? NaN) / 100,
      lineGap: /line-gap-override:\s*([\d.]+)%/.exec(body)?.[1],
      bold: /font-weight:\s*(bold|[6-9]00)/.test(body),
    }))
}

const SYSTEM_FAMILIES: Record<string, string[]> = {
  'Noto Sans CJK SC': ["local('PingFangSC-Regular')", "local('Microsoft YaHei')"],
  'Noto Serif CJK SC': ["local('STSongti-SC-Regular')", "local('SimSun')"],
  'Noto Sans CJK GO': ["local('PingFangSC-Regular')", "local('Microsoft YaHei')"],
  'Noto Serif CJK GO': ["local('STSongti-SC-Regular')", "local('SimSun')"],
  'GenOffice Fullwidth TC': ["local('PingFangTC-Regular')"],
  'GenOffice Sans KR': ["local('AppleSDGothicNeo-Regular')", "local('Malgun Gothic')"],
  'GenOffice Serif KR': ["local('AppleMyungjo')", "local('Batang')"],
  'GenOffice Gothic KR': ["local('NanumGothic')"],
}

describe('CJK / KR families resolve to system faces', () => {
  for (const [family, expected] of Object.entries(SYSTEM_FAMILIES)) {
    it(`${family}: local()-only source with the pinned stand-in box`, () => {
      const base = faces(family).filter((f) => !Number.isNaN(f.ascent))
      expect(base).toHaveLength(1)
      const face = base[0]!
      expect(face.src).not.toMatch(/url\(/)
      for (const part of face.src.split(/,\s*/)) expect(part).toMatch(/^local\('[^']+'\)$/)
      for (const name of expected) expect(face.src).toContain(name)
      // weight-normal only: bold is synthesized like the bundled subsets were
      expect(face.bold).toBe(false)
      expect(face.lineGap).toBe('0')
      const box = (standInBoxes.bundled as Record<string, { ascent: number; descent: number }>)[
        family.toLowerCase()
      ]
      expect(box).toBeDefined()
      expect(face.ascent).toBeCloseTo(box!.ascent, 4)
      expect(face.descent).toBeCloseTo(box!.descent, 4)
    })
  }

  it('the CJK-range views stay range-limited (Latin punctuation keeps the generic face)', () => {
    for (const family of ['Noto Sans CJK GO', 'Noto Serif CJK GO']) {
      const [face] = faces(family)
      expect(face?.range).toContain('U+4E00-9FFF')
      expect(face?.range).not.toMatch(/U\+2018|U\+0020/)
    }
  })
})

describe('font CSS sources', () => {
  it('every url() names a file that exists (no runtime 404s)', () => {
    const urls = [...css.matchAll(/url\(\s*['"]?([^'")]+)['"]?\s*\)/g)].map((m) => m[1]!)
    expect(urls.length).toBeGreaterThan(50)
    const missing = urls.filter((url) => {
      const path = url.startsWith('@genoffice/ui/fonts/')
        ? join(UI_FONTS, url.slice('@genoffice/ui/fonts/'.length))
        : join(FONTS, url)
      return !existsSync(path)
    })
    expect(missing).toEqual([])
  })

  it('no CJK, Hangul or minor-script subset is bundled any more', () => {
    expect(css).not.toMatch(
      /NotoS\w+CJK\w*-Regular-subset|GenOffice(?:Sans|Serif|Gothic)KR-|GenOfficeBengali|GenOfficeTamil|NotoNaskhArabic-|NotoSansArabic-|KanaJP|DavidGO-|CambriaCyrillicGO-|GenOfficeCordia-|GenOfficeSarabun-/,
    )
  })
})
