import katexCss from 'katex/dist/katex.min.css?inline'

/** `[[target|alias]]` as one whole literal; mirrors the editor's link regex */
const WIKI_ALIAS_RE = /^\[\[[^[\]|\n]+\|([^[\]\n]+)\]\]$/

/** Print-theme CSS: mirrors the editor typography so the PDF matches the canvas */
const PRINT_CSS = `
@page {
  margin: 2cm;
  size: auto;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  color: #1f2328;
  font-size: 12pt;
  line-height: 1.7;
  word-wrap: break-word;
}
h1, h2, h3, h4, h5, h6 { line-height: 1.3; margin: 1.3em 0 0.5em; font-weight: 650; break-after: avoid; }
h1 { font-size: 2em; padding-bottom: 0.25em; border-bottom: 1px solid #e4e7eb; }
h2 { font-size: 1.5em; }
h3 { font-size: 1.25em; }
h4 { font-size: 1.1em; }
p { margin: 0.6em 0; }
ul, ol { padding-left: 1.6em; margin: 0.6em 0; }
li > p { margin: 0.15em 0; }
blockquote { margin: 0.8em 0; padding: 0.1em 1em; border-left: 3px solid #d0d5db; color: #57606a; }
code { font-family: 'SF Mono', Menlo, Consolas, monospace; font-size: 0.875em; background: rgba(129,139,152,0.14); border-radius: 4px; padding: 0.15em 0.35em; }
pre { background: #f6f8fa; border: 1px solid #e4e7eb; border-radius: 8px; padding: 12px 16px; margin: 0.8em 0; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 0.85em; line-height: 1.6; }
hr { border: none; border-top: 2px solid #e4e7eb; margin: 1.6em 0; }
a { color: #0a69da; }
img { max-width: 100%; height: auto; }
.md-diagram-preview { margin: 0.8em 0; text-align: center; break-inside: avoid; }
.md-diagram-preview svg { max-width: 100%; height: auto; }
.tableWrapper { margin: 0.8em 0; }
table { border-collapse: collapse; width: 100%; margin: 0; }
tr { break-inside: avoid; }
th, td { border: 1px solid #d0d5db; padding: 6px 10px; vertical-align: top; text-align: start; overflow-wrap: anywhere; }
th > p, td > p { margin: 0; }
th { background: #f6f8fa; font-weight: 600; }
ul[data-type='taskList'] { list-style: none; padding-left: 0.4em; }
ul[data-type='taskList'] li { display: flex; gap: 8px; }
ul[data-type='taskList'] li > label { flex: 0 0 auto; margin-top: 0.3em; }
ul[data-type='taskList'] li[data-checked='true'] > div { color: #8b929b; text-decoration: line-through; }
sup.md-footnote-ref { color: #0a69da; font-size: 0.78em; }
.md-footnote-def { display: grid; grid-template-columns: max-content 1fr; column-gap: 6px; font-size: 0.92em; color: #57606a; margin: 0.3em 0; }
.md-footnote-def-label { white-space: pre; }
.md-footnote-def-body > p { margin: 0.15em 0; }
.md-footnote-def + .md-footnote-def { margin-top: 0.2em; }
.md-alert { margin: 0.8em 0; padding: 0.5em 1em; border-left: 0.25em solid var(--md-alert-accent); border-radius: 6px; background: var(--md-alert-bg); break-inside: avoid; }
.md-alert-note { --md-alert-accent: #0969da; --md-alert-bg: rgba(9,105,218,0.06); }
.md-alert-tip { --md-alert-accent: #1a7f37; --md-alert-bg: rgba(26,127,55,0.06); }
.md-alert-important { --md-alert-accent: #8250df; --md-alert-bg: rgba(130,80,223,0.06); }
.md-alert-warning { --md-alert-accent: #9a6700; --md-alert-bg: rgba(212,167,44,0.09); }
.md-alert-caution { --md-alert-accent: #cf222e; --md-alert-bg: rgba(207,34,46,0.06); }
.md-alert-header { display: flex; align-items: center; margin-bottom: 0.2em; color: var(--md-alert-accent); font-weight: 600; }
.md-alert-badge { display: inline-flex; align-items: center; gap: 0.45em; padding: 0; border: 0; background: none; color: inherit; font: inherit; }
.md-alert-icon { width: 1em; height: 1em; fill: currentColor; }
.md-alert-body > :first-child { margin-top: 0; }
.md-alert-body > :last-child { margin-bottom: 0; }
@media print {
  /* High-quality rendering for text */
  body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  pre, blockquote, tr, .md-alert { break-inside: avoid; }
  img { max-width: 100% !important; page-break-inside: avoid; }
}
`

/**
 * Build a self-contained print HTML document from the live editor DOM.
 * Editor-only chrome (contenteditable, code block bars) never makes it into
 * the clone.
 */
export function buildPrintHtml(editorRoot: HTMLElement, title: string): string {
  const clone = editorRoot.cloneNode(true) as HTMLElement
  clone.removeAttribute('contenteditable')
  for (const el of clone.querySelectorAll('[contenteditable]'))
    el.removeAttribute('contenteditable')

  // editor-only code block chrome (language picker + copy button + fold UI) must not print
  for (const bar of clone.querySelectorAll(
    '.md-codeblock-bar, .md-codeblock-fold-btn, .md-codeblock-fold-footer, .md-diagram-error, .ProseMirror-separator, .md-alert-menu, .md-alert-caret',
  ))
    bar.remove()
  for (const block of clone.querySelectorAll('.md-codeblock.md-codeblock-folded')) {
    block.classList.remove('md-codeblock-folded')
  }
  for (const block of clone.querySelectorAll('.md-codeblock.md-diagram-pending')) {
    block.classList.remove('md-diagram-pending')
  }
  for (const block of clone.querySelectorAll('.md-diagram-zoomed')) {
    block.classList.remove('md-diagram-zoomed')
  }
  for (const stage of clone.querySelectorAll<HTMLElement>('.md-diagram-stage[style]')) {
    stage.removeAttribute('style')
  }
  // lazy image hints are screen-only: print decodes synchronously and needs no loading hint
  for (const img of clone.querySelectorAll('img')) {
    img.removeAttribute('loading')
    img.setAttribute('decoding', 'sync')
  }
  // an aliased wiki link prints as its alias, from the literal rather than the
  // view's hidden spans: a link under the caret has none, as it shows its syntax
  for (const link of clone.querySelectorAll('a.wiki-link')) {
    // a literal an inline mark splits stays visible on the canvas too
    if ([...link.children].some((el) => el.tagName !== 'SPAN')) continue
    const alias = WIKI_ALIAS_RE.exec(link.textContent ?? '')?.[1]
    if (alias) link.textContent = alias
  }
  // a rendered diagram block prints as its picture; an unrendered one keeps its source
  for (const block of clone.querySelectorAll('[data-diagram="rendered"] pre')) block.remove()
  // Shiki decorations may carry dark-theme ink; print always renders on a light
  // sheet, so clear inline token colors (preserving emphasis styles) for legible ink.
  for (const span of clone.querySelectorAll<HTMLElement>(
    'pre code span[data-shiki], pre code span[style]',
  )) {
    span.style.removeProperty('color')
    if (!span.getAttribute('style')?.trim()) span.removeAttribute('style')
    span.removeAttribute('data-shiki')
  }

  const escapedTitle = title.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  // <base> lets the inlined KaTeX CSS resolve its relative font URLs from the
  // print iframe (which otherwise has no document URL to resolve against)
  const escapedBase = document.baseURI.replace(/"/g, '&quot;')
  return [
    '<!doctype html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    `<base href="${escapedBase}">`,
    `<title>${escapedTitle}</title>`,
    `<style>${katexCss}</style>`,
    `<style>${PRINT_CSS}</style>`,
    '</head>',
    `<body>${clone.innerHTML}</body>`,
    '</html>',
  ].join('\n')
}
