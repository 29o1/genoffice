import { LocaleType } from '@univerjs/core'
import { describe, expect, it } from 'vitest'

import {
  insertRowsBelowLocale,
  loadUniverLocale,
  numberAsTextAlertLocale,
  overrideLocale,
  univerLocaleFor,
} from '../src/renderer/univer-locales'

describe('univerLocaleFor', () => {
  it('maps bundled Chinese languages to Univer locales', () => {
    expect(univerLocaleFor('zh')).toBe(LocaleType.ZH_CN)
    expect(univerLocaleFor('zh-TW')).toBe(LocaleType.ZH_TW)
  })

  it('falls back to English for English and unbundled locales', () => {
    for (const lang of [
      'en',
      'ja',
      'ko',
      'ar',
      'de',
      'fr',
      'th',
      'nl',
      'ms',
      'he',
      'hi',
      'tr',
      'hu',
    ]) {
      expect(univerLocaleFor(lang)).toBeNull()
    }
  })

  it('zh and zh-TW packs resolve and localize the DV rule name', async () => {
    const zh = await loadUniverLocale('zh')
    expect(zh).not.toBeNull()
    const dv = zh?.['sheets-data-validation'] as { list?: { name?: string } } | undefined
    expect(dv?.list?.name).toBe('值必须是列表中的值')
    expect(await loadUniverLocale('zh-TW')).not.toBeNull()
    expect(await loadUniverLocale('ja')).toBeNull()
    expect(await loadUniverLocale('ko')).toBeNull()
  })
})

describe('numberAsTextAlertLocale', () => {
  it('replaces the "Error" titles and keeps the rest of the namespaces', async () => {
    const core = (await import('@univerjs/preset-sheets-core/locales/en-US')).default as Record<
      string,
      Record<string, unknown>
    >
    const coreUi = core['sheets-ui'] as { info: Record<string, string> }
    const patched = numberAsTextAlertLocale(core)
    const numfmt = patched['sheets-numfmt-ui'] as { info: Record<string, string> }
    const ui = patched['sheets-ui'] as { info: Record<string, string> }
    expect(numfmt.info.error).toBe('Number stored as text')
    expect(ui.info.error).toBe('Number stored as text')
    expect(numfmt.info.forceStringInfo).toMatch(/stored as text/)
    expect(ui.info.forceStringInfo).toBe(numfmt.info.forceStringInfo)
    expect(Object.keys(numfmt).length).toBe(Object.keys(core['sheets-numfmt-ui'] ?? {}).length)
    expect(Object.keys(ui).length).toBe(Object.keys(coreUi).length)
    for (const key of Object.keys(coreUi.info)) {
      expect(ui.info).toHaveProperty(key)
    }
  })

  it('localizes the title from the numfmt pack', async () => {
    const core = (await import('@univerjs/preset-sheets-core/locales/zh-CN')).default as Record<
      string,
      Record<string, unknown>
    >
    const patched = numberAsTextAlertLocale(core)
    const coreNumfmt = core['sheets-numfmt-ui'] as { info: Record<string, string> }
    const title = (patched['sheets-numfmt-ui'] as { info: Record<string, string> }).info.error
    expect(title).not.toBe(coreNumfmt.info.error)
    expect(title).toBe(coreNumfmt.info.forceStringInfo)
    expect((patched['sheets-ui'] as { info: Record<string, string> }).info.error).toBe(title)
  })
})

describe('insertRowsBelowLocale', () => {
  it('rewords the English insert-rows-after entry to "rows below"', async () => {
    const core = (await import('@univerjs/preset-sheets-core/locales/en-US')).default as Record<
      string,
      Record<string, unknown>
    >
    const patched = insertRowsBelowLocale(core)
    const rightClick = (patched['sheets-ui'] as { rightClick: Record<string, string> }).rightClick
    const coreRightClick = (core['sheets-ui'] as { rightClick: Record<string, string> }).rightClick
    expect(rightClick.insertRowsAfterSuffix).toBe('rows below')
    expect(rightClick.insertRowsAboveSuffix).toBe(coreRightClick.insertRowsAboveSuffix)
    expect(Object.keys(rightClick).length).toBe(Object.keys(coreRightClick).length)
  })

  it('composes with the number-as-text patch (both survive the shallow merge)', async () => {
    const core = (await import('@univerjs/preset-sheets-core/locales/en-US')).default as Record<
      string,
      Record<string, unknown>
    >
    const patched = insertRowsBelowLocale(numberAsTextAlertLocale(core))
    const ui = patched['sheets-ui'] as {
      info: Record<string, string>
      rightClick: Record<string, string>
    }
    expect(ui.info.error).toBe('Number stored as text')
    expect(ui.rightClick.insertRowsAfterSuffix).toBe('rows below')
  })

  it('leaves translated packs untouched', async () => {
    const core = (await import('@univerjs/preset-sheets-core/locales/zh-CN')).default as Record<
      string,
      Record<string, unknown>
    >
    const patched = insertRowsBelowLocale(core)
    expect(patched['sheets-ui']).toBe(core['sheets-ui'])
  })
})

describe('overrideLocale', () => {
  it('replaces untranslated function link titles without mutating the base pack', () => {
    const pack = {
      ns: { a: 'A' },
      'sheets-formula': {
        functionList: {
          SUM: { links: [{ title: 'Instruction', url: 'https://example.com' }] },
        },
      },
    }
    const merged = overrideLocale(pack, {
      default: { ns: { a: 'B' } },
      functionLinkTitle: 'Help',
    })
    expect(pack.ns.a).toBe('A')
    expect((merged.ns as { a: string }).a).toBe('B')
    const sum = (
      merged['sheets-formula'] as { functionList: { SUM: { links: { title: string }[] } } }
    ).functionList.SUM
    expect(sum.links[0]?.title).toBe('Help')
    expect(pack['sheets-formula'].functionList.SUM.links[0]?.title).toBe('Instruction')
  })

  it('does not mutate the pack it is laid over', () => {
    const pack = { ns: { a: 'A', list: [{ title: 'Instruction' }] } }
    const merged = overrideLocale(pack, { default: { ns: { a: 'B' } } })
    expect(pack.ns.a).toBe('A')
    expect(merged.ns).toEqual({ a: 'B', list: [{ title: 'Instruction' }] })
  })
})
