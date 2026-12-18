/**
 * Univer UI locale wiring. createUniver boots with en-US (the packs are needed
 * synchronously); once the runtime exists, Chinese languages load their Univer
 * language packs and switch LocaleService, which re-renders the Univer React
 * tree (rule-management panels, dialogs, menus). English boots directly, and
 * all other languages gracefully fall back to English so non-EN/ZH packs are
 * not bundled into the renderer.
 */
import { LocaleService, LocaleType, mergeLocales, type ILocales } from '@univerjs/core'
import type { Lang } from '@genoffice/i18n'

import type { UniverRuntime } from './univer-state'

type LocalePack = Record<string, unknown>

const UNIVER_LOCALES: Record<
  string,
  { type: LocaleType; load(): Promise<{ default: LocalePack }[]> }
> = {
  zh: {
    type: LocaleType.ZH_CN,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/zh-CN'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/zh-CN'),
        import('@univerjs/preset-sheets-data-validation/locales/zh-CN'),
        import('@univerjs/preset-sheets-drawing/locales/zh-CN'),
        import('@univerjs/preset-sheets-filter/locales/zh-CN'),
        import('@univerjs/preset-sheets-find-replace/locales/zh-CN'),
        import('@univerjs/preset-sheets-note/locales/zh-CN'),
        import('@univerjs/preset-sheets-sort/locales/zh-CN'),
        import('@univerjs/preset-sheets-table/locales/zh-CN'),
      ]),
  },
  'zh-TW': {
    type: LocaleType.ZH_TW,
    load: () =>
      Promise.all([
        import('@univerjs/preset-sheets-core/locales/zh-TW'),
        import('@univerjs/preset-sheets-conditional-formatting/locales/zh-TW'),
        import('@univerjs/preset-sheets-data-validation/locales/zh-TW'),
        import('@univerjs/preset-sheets-drawing/locales/zh-TW'),
        import('@univerjs/preset-sheets-filter/locales/zh-TW'),
        import('@univerjs/preset-sheets-find-replace/locales/zh-TW'),
        import('@univerjs/preset-sheets-note/locales/zh-TW'),
        import('@univerjs/preset-sheets-sort/locales/zh-TW'),
        import('@univerjs/preset-sheets-table/locales/zh-TW'),
      ]),
  },
}

const NUMBER_AS_TEXT_MESSAGE =
  'The value in this cell is stored as text — it will not be treated as a number in formulas.'

/**
 * Both "number stored as text" alerts title themselves "Error" (and sheets-ui
 * 0.25.1 references info keys no pack ships). Title with the numfmt pack's
 * localized "Number stored as text"; spread the namespaces because mergeLocales
 * merges shallowly.
 */
export function numberAsTextAlertLocale(pack: LocalePack): LocalePack {
  const ns = (name: string) => (pack[name] ?? {}) as Record<string, unknown>
  const info = (name: string) => (ns(name).info ?? {}) as Record<string, string>
  const title = info('sheets-numfmt-ui').forceStringInfo ?? 'Number stored as text'
  const patched = (name: string) => ({
    ...ns(name),
    info: { ...info(name), error: title, forceStringInfo: NUMBER_AS_TEXT_MESSAGE },
  })
  return { 'sheets-ui': patched('sheets-ui'), 'sheets-numfmt-ui': patched('sheets-numfmt-ui') }
}

/**
 * Excel wording for the insert-rows context entries: the upstream en pack
 * pairs "Insert N rows above" with "Insert N rows AFTER" (feedback #302 —
 * "it should be below, not after"; the insert itself lands directly under
 * the selection, only the label misleads). Non-English packs already say
 * below (the zh pack reads "insert below"), so the guard keys the patch to
 * the English text.
 */
export function insertRowsBelowLocale(pack: LocalePack): LocalePack {
  const sheetsUi = (pack['sheets-ui'] ?? {}) as Record<string, unknown>
  const rightClick = (sheetsUi.rightClick ?? {}) as Record<string, string>
  if (rightClick.insertRowsAfterSuffix !== 'rows after') return { 'sheets-ui': sheetsUi }
  return {
    'sheets-ui': {
      ...sheetsUi,
      rightClick: { ...rightClick, insertRowsAfterSuffix: 'rows below' },
    },
  }
}

interface LocaleOverride {
  default: LocalePack
  functionLinkTitle?: string
}

/// Keys a Univer pack ships untranslated, supplied here per bundled language.
const UNIVER_LOCALE_OVERRIDES: Record<string, (() => Promise<LocaleOverride>) | undefined> = {}

const isBranch = (value: unknown): value is LocalePack =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function mergeDeep(base: LocalePack, patch: LocalePack): LocalePack {
  const out: LocalePack = { ...base }
  for (const [key, value] of Object.entries(patch)) {
    const existing = out[key]
    out[key] = isBranch(value) && isBranch(existing) ? mergeDeep(existing, value) : value
  }
  return out
}

const UNTRANSLATED_LINK_TITLE = 'Instruction'

/** The pack with a language's override layer on top; the pack itself is not mutated. */
export function overrideLocale(pack: LocalePack, override: LocaleOverride): LocalePack {
  const merged = mergeDeep(pack, override.default)
  const title = override.functionLinkTitle
  const formula = merged['sheets-formula']
  if (!title || !isBranch(formula) || !isBranch(formula.functionList)) return merged
  const functionList: LocalePack = {}
  for (const [name, entry] of Object.entries(formula.functionList)) {
    const links = isBranch(entry) ? entry.links : undefined
    functionList[name] =
      isBranch(entry) && Array.isArray(links)
        ? {
            ...entry,
            links: links.map((link: unknown) =>
              isBranch(link) && link.title === UNTRANSLATED_LINK_TITLE ? { ...link, title } : link,
            ),
          }
        : entry
  }
  return { ...merged, 'sheets-formula': { ...formula, functionList } }
}

export function univerLocaleFor(lang: string): LocaleType | null {
  return UNIVER_LOCALES[lang]?.type ?? null
}

/** A language's Univer packs merged, with its override layer; null without packs. */
export async function loadUniverLocale(lang: string, overrides = true): Promise<LocalePack | null> {
  const entry = UNIVER_LOCALES[lang]
  if (!entry) return null
  const packs = (await entry.load()).map((mod) => mod.default)
  const base = mergeLocales(...packs) as LocalePack
  const override = overrides ? await UNIVER_LOCALE_OVERRIDES[lang]?.() : undefined
  return override ? overrideLocale(base, override) : base
}

export async function applyUniverLocale(runtime: UniverRuntime, lang: Lang): Promise<void> {
  const entry = UNIVER_LOCALES[lang]
  const merged = await loadUniverLocale(lang)
  if (!entry || !merged) return
  Object.assign(merged, numberAsTextAlertLocale(merged))
  Object.assign(merged, insertRowsBelowLocale(merged))
  const localeService = runtime.univer.__getInjector().get(LocaleService)
  localeService.load({ [entry.type]: merged } as unknown as ILocales)
  localeService.setLocale(entry.type)
}
