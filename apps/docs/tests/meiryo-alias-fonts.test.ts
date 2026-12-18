/**
 * Meiryo / Meiryo UI metric aliases (fonts.generated.css): Word renders the real faces
 * (probe 2026-09-03, advances read from Word's meiryo.ttc). Latin rides a
 * Verdana size-adjust so text advances like Meiryo instead of Helvetica widths;
 * kana fall through to the system Japanese faces (EN/ZH builds bundle no kana
 * stand-in).
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const FONTS = join(__dirname, '../src/renderer/fonts')
const css = readFileSync(join(FONTS, 'fonts.generated.css'), 'utf8')

function faces(family: string) {
  return [...css.matchAll(/@font-face \{([^}]*)\}/g)]
    .map((m) => m[1])
    .filter((body) => body.includes(`font-family: '${family}'`))
    .map((body) => ({
      range: /unicode-range:\s*([^;]+);/.exec(body)?.[1].replace(/\s+/g, ' ').trim(),
      adjust: /size-adjust:\s*([\d.]+)%/.exec(body)?.[1],
      bold: /font-weight: bold/.test(body),
      src: /src:\s*([^;]+);/.exec(body)?.[1] ?? '',
    }))
}

describe('Meiryo UI GO', () => {
  const rules = faces('Meiryo UI GO')
  const find = (range: string, bold = false) =>
    rules.find((r) => r.range === range && r.bold === bold)

  it('bundles no kana face: kana fall through to the system JP chain', () => {
    expect(rules.some((r) => /KanaJP/.test(r.src))).toBe(false)
    expect(rules.filter((r) => /Hiragino/.test(r.src) && !/Verdana/.test(r.src))).toHaveLength(0)
  })

  it('leaves 1em glyphs (kanji, fullwidth parens/colon) to the chain', () => {
    for (const r of rules) {
      expect(r.range).not.toMatch(/U\+4E00|U\+FF08|U\+FF1A/)
    }
  })

  it('Latin range is Verdana-based with a Hiragino backstop, PostScript names for local()', () => {
    const latin = find('U+0020-007E, U+00A0-024F')
    expect(latin?.adjust).toBe('97.05')
    expect(latin?.src).toContain("local('Verdana')")
    expect(latin?.src).toContain("local('HiraginoSans-W3')")
    expect(find('U+0020-007E, U+00A0-024F', true)?.adjust).toBe('94.8')
  })
})

describe('Meiryo GO', () => {
  it('only rescales Latin (Meiryo kana/kanji/punctuation are 1em like Hiragino)', () => {
    const rules = faces('Meiryo GO')
    expect(rules).toHaveLength(2)
    expect(rules.every((r) => r.range === 'U+0020-007E, U+00A0-024F')).toBe(true)
    expect(rules.map((r) => r.adjust).sort()).toEqual(['94.8', '97.05'])
  })
})
