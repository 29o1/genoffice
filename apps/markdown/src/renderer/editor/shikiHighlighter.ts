/**
 * Shiki highlighter for fenced code blocks.
 *
 * Uses `shiki/core` with the JavaScript regex engine (no WASM). Grammars and
 * themes are loaded lazily, one dynamic import per language, so each grammar
 * becomes its own chunk and only the languages a document actually uses are
 * fetched. Every public entry point resolves (never rejects): an unknown
 * language, a diagram fence or a load/tokenize failure degrades to plain text.
 */
import { createHighlighterCore } from 'shiki/core'
import type { HighlighterCore, LanguageRegistration, ThemeRegistration } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { DIAGRAM_LANGUAGES, splitInfoString } from './diagrams'

export { splitInfoString }

export type CodeTheme = 'light' | 'dark'

/** One colored run of code text; offsets are UTF-16 indices into the code string. */
export interface HighlightSpan {
  readonly from: number
  readonly to: number
  readonly style: string
}

type LangModule = { default: LanguageRegistration[] }
type ThemeModule = { default: ThemeRegistration }

/*
 * Static import specifiers (one per grammar) so the bundler can split them.
 * Keys are canonical ids; `shiki/langs/*` re-exports `@shikijs/langs/*`.
 */
const LANGUAGE_LOADERS: Record<string, () => Promise<LangModule>> = {
  bash: () => import('shiki/langs/bash.mjs'),
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  dart: () => import('shiki/langs/dart.mjs'),
  diff: () => import('shiki/langs/diff.mjs'),
  dockerfile: () => import('shiki/langs/dockerfile.mjs'),
  elixir: () => import('shiki/langs/elixir.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  graphql: () => import('shiki/langs/graphql.mjs'),
  haskell: () => import('shiki/langs/haskell.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  ini: () => import('shiki/langs/ini.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  javascript: () => import('shiki/langs/javascript.mjs'),
  json: () => import('shiki/langs/json.mjs'),
  jsonc: () => import('shiki/langs/jsonc.mjs'),
  jsx: () => import('shiki/langs/jsx.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  latex: () => import('shiki/langs/latex.mjs'),
  lua: () => import('shiki/langs/lua.mjs'),
  makefile: () => import('shiki/langs/makefile.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  objectivec: () => import('shiki/langs/objective-c.mjs'),
  perl: () => import('shiki/langs/perl.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  powershell: () => import('shiki/langs/powershell.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  r: () => import('shiki/langs/r.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  scala: () => import('shiki/langs/scala.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs'),
  zig: () => import('shiki/langs/zig.mjs'),
}

/** Shiki's registered name for a canonical id, where the two differ. */
const SHIKI_NAMES: Record<string, string> = { objectivec: 'objective-c' }

const THEME_NAMES: Record<CodeTheme, string> = { light: 'github-light', dark: 'github-dark' }

const THEME_LOADERS: Record<CodeTheme, () => Promise<ThemeModule>> = {
  light: () => import('shiki/themes/github-light.mjs'),
  dark: () => import('shiki/themes/github-dark.mjs'),
}

/** Common fence spellings mapped to canonical ids. */
const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  node: 'javascript',
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  sh: 'bash',
  shell: 'bash',
  shellscript: 'bash',
  zsh: 'bash',
  console: 'bash',
  py: 'python',
  python3: 'python',
  py3: 'python',
  yml: 'yaml',
  md: 'markdown',
  mdx: 'markdown',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  kts: 'kotlin',
  cs: 'csharp',
  'c#': 'csharp',
  'c++': 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  hpp: 'cpp',
  h: 'c',
  objc: 'objectivec',
  'objective-c': 'objectivec',
  golang: 'go',
  docker: 'dockerfile',
  gql: 'graphql',
  htm: 'html',
  xhtml: 'html',
  svg: 'xml',
  plist: 'xml',
  ps1: 'powershell',
  ps: 'powershell',
  pwsh: 'powershell',
  patch: 'diff',
  json5: 'jsonc',
  tex: 'latex',
  hs: 'haskell',
  ex: 'elixir',
  exs: 'elixir',
  pl: 'perl',
  make: 'makefile',
  mk: 'makefile',
  conf: 'ini',
  cfg: 'ini',
  sass: 'scss',
}

const PLAIN_LANGUAGES = new Set(['', 'plaintext', 'plain', 'text', 'txt', 'none', 'nohighlight'])

/** Longer code is left plain: tokenizing it would stall typing for little gain. */
const MAX_CODE_LENGTH = 100_000
const MAX_LINE_LENGTH = 5_000
/**
 * First tokenization of a large grammar (e.g. TypeScript) compiles its regexes
 * on the fly; Shiki's 500ms default can trip under CPU load and leave line 1
 * half-tokenized.
 */
const TOKENIZE_TIME_LIMIT_MS = 5_000
const CACHE_LIMIT = 400
const MAX_CACHE_CHARS = 2_000_000

// FontStyle bit flags from @shikijs/types
const ITALIC = 1
const BOLD = 2
const UNDERLINE = 4
const STRIKETHROUGH = 8

/**
 * Canonical highlighter id for a fence info string, or null when the block
 * should stay plain (no language, plaintext, diagram fences, unknown names).
 */
export function resolveLanguage(language: unknown): string | null {
  if (typeof language !== 'string') return null
  // the info string may carry attributes after the name (```ts title="x")
  const name = splitInfoString(language).name.toLowerCase()
  if (PLAIN_LANGUAGES.has(name)) return null
  if ((DIAGRAM_LANGUAGES as readonly string[]).includes(name)) return null
  const canonical = LANGUAGE_ALIASES[name] ?? name
  return Object.prototype.hasOwnProperty.call(LANGUAGE_LOADERS, canonical) ? canonical : null
}

/**
 * Paper themes whose code fences sit on a dark background. blubook is a light
 * paper but paints fences dark (--mdt-code-fence-bg in markdown-themes.css),
 * so its tokens need the dark palette to stay readable.
 */
const DARK_CODE_PAPERS = new Set(['notion-dark', 'drake-dark', 'nord', 'blubook'])

/**
 * Code theme for the document paper: a picked markdown paper theme wins, then
 * an explicit light document page (`data-doc-theme='light'`), then the UI
 * theme (`data-theme`), then the OS color scheme.
 */
export function resolveCodeTheme(
  root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement,
  matchMedia: ((query: string) => { matches: boolean }) | undefined = typeof window === 'undefined'
    ? undefined
    : window.matchMedia?.bind(window),
): CodeTheme {
  const paper = root?.getAttribute('data-markdown-theme')
  if (paper && paper !== 'default') return DARK_CODE_PAPERS.has(paper) ? 'dark' : 'light'
  if (root?.getAttribute('data-doc-theme') === 'light') return 'light'
  const ui = root?.getAttribute('data-theme')
  if (ui === 'dark') return 'dark'
  if (ui === 'light') return 'light'
  try {
    return matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Pure variant of resolveCodeTheme returning the Shiki theme name. */
export function resolveShikiTheme(
  root: HTMLElement,
  prefersDark: boolean,
): 'github-light' | 'github-dark' {
  return THEME_NAMES[resolveCodeTheme(root, () => ({ matches: prefersDark }))] as
    'github-light' | 'github-dark'
}

const THEME_ATTRIBUTES = ['data-theme', 'data-doc-theme', 'data-markdown-theme']

/**
 * Calls `onChange` whenever the resolved code theme changes (root attribute
 * edits or an OS color-scheme flip). Returns the unsubscribe function.
 */
export function watchCodeTheme(onChange: (theme: CodeTheme) => void): () => void {
  if (typeof document === 'undefined') return () => {}
  let current = resolveCodeTheme()
  const check = () => {
    const next = resolveCodeTheme()
    if (next === current) return
    current = next
    onChange(next)
  }
  const observer = typeof MutationObserver === 'undefined' ? null : new MutationObserver(check)
  observer?.observe(document.documentElement, {
    attributes: true,
    attributeFilter: THEME_ATTRIBUTES,
  })
  let media: MediaQueryList | null = null
  try {
    media = window.matchMedia?.('(prefers-color-scheme: dark)') ?? null
  } catch {
    media = null
  }
  media?.addEventListener?.('change', check)
  return () => {
    observer?.disconnect()
    media?.removeEventListener?.('change', check)
  }
}

let highlighterPromise: Promise<HighlighterCore> | null = null
const languageLoads = new Map<string, Promise<boolean>>()
const themeLoads = new Map<CodeTheme, Promise<boolean>>()

function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    const created = createHighlighterCore({
      themes: [],
      langs: [],
      // forgiving: skip the rare grammar pattern the JS engine cannot translate.
      // ES2024 (`v` flag) is pinned: 'auto' picks ES2025 on Node 22 / older V8,
      // whose regex-modifier output mis-tokenizes grammars such as TypeScript
      // (a whole line comes back as one token); ES2024 matches Oniguruma.
      engine: createJavaScriptRegexEngine({ forgiving: true, target: 'ES2024' }),
    }).catch((err) => {
      if (highlighterPromise === created) highlighterPromise = null
      throw err
    })
    highlighterPromise = created
  }
  return highlighterPromise
}

function ensureLanguage(highlighter: HighlighterCore, id: string): Promise<boolean> {
  let load = languageLoads.get(id)
  if (!load) {
    load = LANGUAGE_LOADERS[id]!()
      .then((mod) => highlighter.loadLanguage(...mod.default))
      .then(() => true)
      .catch(() => {
        if (languageLoads.get(id) === load) languageLoads.delete(id)
        return false
      })
    languageLoads.set(id, load)
  }
  return load
}

function ensureTheme(highlighter: HighlighterCore, theme: CodeTheme): Promise<boolean> {
  let load = themeLoads.get(theme)
  if (!load) {
    load = THEME_LOADERS[theme]()
      .then((mod) => highlighter.loadTheme(mod.default))
      .then(() => true)
      .catch(() => {
        if (themeLoads.get(theme) === load) themeLoads.delete(theme)
        return false
      })
    themeLoads.set(theme, load)
  }
  return load
}

/** null = plain text (unknown language, failure, oversized input) */
type CacheEntry = readonly HighlightSpan[] | null

const cache = new Map<string, CacheEntry>()
const pending = new Map<string, Promise<CacheEntry>>()
let cachedChars = 0

function cacheKey(code: string, language: string, theme: CodeTheme): string {
  return `${theme}\u0000${language}\u0000${code}`
}

function remember(key: string, entry: CacheEntry): void {
  if (cache.has(key)) {
    cache.delete(key)
    cachedChars -= key.length
  }
  cache.set(key, entry)
  cachedChars += key.length
  // Map keeps insertion order: the first key is the least recently used one
  while (cache.size > CACHE_LIMIT || (cachedChars > MAX_CACHE_CHARS && cache.size > 0)) {
    const oldest = cache.keys().next().value!
    cache.delete(oldest)
    cachedChars -= oldest.length
  }
}

/**
 * Cached result for (code, language, theme). `undefined` means not highlighted
 * yet; `null` means the block renders as plain text.
 */
export function getCachedHighlight(
  code: string,
  language: unknown,
  theme: CodeTheme,
): CacheEntry | undefined {
  const id = resolveLanguage(language)
  if (!id || !code || code.length > MAX_CODE_LENGTH) return null
  const key = cacheKey(code, id, theme)
  const hit = cache.get(key)
  if (hit !== undefined) remember(key, hit)
  return hit
}

function tokenStyle(color: string | undefined, fontStyle: number, foreground: string): string {
  const parts: string[] = []
  // the theme's default ink is left to the page so plain text matches the paper
  if (color && color.toLowerCase() !== foreground) parts.push(`color: ${color}`)
  if (fontStyle > 0) {
    if (fontStyle & ITALIC) parts.push('font-style: italic')
    if (fontStyle & BOLD) parts.push('font-weight: 600')
    const lines = [
      fontStyle & UNDERLINE && 'underline',
      fontStyle & STRIKETHROUGH && 'line-through',
    ]
      .filter(Boolean)
      .join(' ')
    if (lines) parts.push(`text-decoration: ${lines}`)
  }
  return parts.join('; ')
}

async function tokenize(code: string, id: string, theme: CodeTheme): Promise<CacheEntry> {
  try {
    const highlighter = await getHighlighter()
    const [langOk, themeOk] = await Promise.all([
      ensureLanguage(highlighter, id),
      ensureTheme(highlighter, theme),
    ])
    if (!langOk || !themeOk) return null
    const themeName = THEME_NAMES[theme]
    const lang = SHIKI_NAMES[id] ?? id
    const foreground = String(highlighter.getTheme(themeName).fg ?? '').toLowerCase()
    const lines = highlighter.codeToTokensBase(code, {
      lang,
      theme: themeName,
      tokenizeMaxLineLength: MAX_LINE_LENGTH,
      tokenizeTimeLimit: TOKENIZE_TIME_LIMIT_MS,
    })
    const spans: HighlightSpan[] = []
    for (const line of lines) {
      for (const token of line) {
        if (!token.content) continue
        const style = tokenStyle(token.color, token.fontStyle ?? 0, foreground)
        if (!style) continue
        const from = token.offset
        const to = from + token.content.length
        const last = spans[spans.length - 1]
        // merge touching runs of the same style to keep the decoration count low
        if (last && last.to === from && last.style === style) {
          spans[spans.length - 1] = { from: last.from, to, style }
        } else {
          spans.push({ from, to, style })
        }
      }
    }
    return spans
  } catch {
    return null
  }
}

/**
 * Highlights `code` as `language` in `theme`. Resolves to colored spans, or
 * null when the block should render as plain text. Never rejects.
 */
export function highlightCode(
  code: string,
  language: unknown,
  theme: CodeTheme,
): Promise<CacheEntry> {
  const cached = getCachedHighlight(code, language, theme)
  if (cached !== undefined) return Promise.resolve(cached)
  const id = resolveLanguage(language)!
  const key = cacheKey(code, id, theme)
  let job = pending.get(key)
  if (!job) {
    job = tokenize(code, id, theme).then((entry) => {
      pending.delete(key)
      // Do not poison the cache on transient loader/tokenizer failures.
      if (entry !== null) remember(key, entry)
      return entry
    })
    pending.set(key, job)
  }
  return job
}

/** Test hook: drops cached results (loaded grammars stay loaded). */
export function clearHighlightCache(): void {
  cache.clear()
  cachedChars = 0
}
