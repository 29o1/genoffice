import { describe, expect, it, vi } from 'vitest'

import { buildPrintHtml } from '../src/renderer/export/printHtml'

// The KaTeX stylesheet is inlined with Vite's `?inline` query; stub it so the
// test asserts the builder's own behavior rather than the bundler's.
vi.mock('katex/dist/katex.min.css?inline', () => ({ default: '' }))

function editorRoot(innerHtml: string): HTMLElement {
  const root = document.createElement('div')
  root.setAttribute('contenteditable', 'true')
  root.innerHTML = innerHtml
  return root
}

describe('buildPrintHtml', () => {
  it('builds a self-contained document with base, title, and styles', () => {
    const html = buildPrintHtml(editorRoot('<h1>Hello</h1><p>World</p>'), 'Notes')
    expect(html).toContain('<!doctype html>')
    expect(html).toContain('<base href="')
    expect(html).toContain('<title>Notes</title>')
    // KaTeX stylesheet plus the print-theme stylesheet.
    expect(html.match(/<style>/g)?.length).toBeGreaterThanOrEqual(2)
    expect(html).toContain('<h1>Hello</h1>')
  })

  it('prints an aliased wiki link as the alias the canvas shows', () => {
    const html = buildPrintHtml(
      editorRoot(
        '<p><a class="wiki-link"><span class="wiki-alias-hidden">[[Note|</span><span class="wiki-link-resolved">Alias</span><span class="wiki-alias-hidden">]]</span></a>' +
          // the link under the caret shows its syntax and carries no hidden spans
          '<a class="wiki-link">[[Other|Two]]</a>' +
          // no alias: the literal is what the canvas shows
          '<a class="wiki-link">[[Plain]]</a>' +
          // a literal an inline mark splits stays visible on the canvas too
          '<a class="wiki-link">[[Note|bo<strong>ld</strong>]]</a></p>',
      ),
      'x',
    )
    expect(html).toContain('<a class="wiki-link">Alias</a>')
    expect(html).toContain('<a class="wiki-link">Two</a>')
    expect(html).toContain('<a class="wiki-link">[[Plain]]</a>')
    expect(html).toContain('<a class="wiki-link">[[Note|bo<strong>ld</strong>]]</a>')
    expect(html).not.toContain('[[Note|</span>')
  })

  it('escapes the document title', () => {
    const html = buildPrintHtml(editorRoot('<p>x</p>'), 'A&B <C>')
    expect(html).toContain('<title>A&amp;B &lt;C></title>')
    expect(html).not.toContain('<title>A&B <C></title>')
  })

  it('strips editor-only chrome from the clone', () => {
    const html = buildPrintHtml(
      editorRoot(
        '<p contenteditable="true">text<img class="ProseMirror-separator" alt=""></p>' +
          '<div class="md-codeblock-bar"><button>copy</button></div>',
      ),
      'Notes',
    )
    expect(html).not.toContain('contenteditable')
    expect(html).not.toContain('md-codeblock-bar')
    expect(html).not.toContain('ProseMirror-separator')
    expect(html).toContain('<p>text</p>')
  })

  // A table taller than the space left on the page used to jump whole to the
  // next page (leaving a near-empty page) and then split there anyway.
  it('lets tables split between rows, never inside one', () => {
    const html = buildPrintHtml(editorRoot('<p>x</p>'), 'Notes')
    const rules = [...html.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /break-inside\s*:\s*avoid/.test(body))
      .flatMap(([, sel]) => sel.split(',').map((s) => s.trim()))
    expect(rules).toContain('tr')
    expect(rules).not.toContain('table')
  })

  it('strips dark Shiki inline colors from code blocks while preserving font emphasis', () => {
    const html = buildPrintHtml(
      editorRoot(
        '<div class="md-codeblock"><pre><code>' +
          '<span data-shiki="1" style="color: #ff7b72">const</span> ' +
          '<span data-shiki="1" style="color: #8b949e; font-style: italic">// comment</span>' +
          '<span style="color: #79c0ff; font-weight: 600">42</span>' +
          '</code></pre></div>',
      ),
      'Dark Code',
    )
    const doc = new DOMParser().parseFromString(html, 'text/html')
    const spans = [...doc.querySelectorAll<HTMLElement>('pre code span')]
    expect(spans).toHaveLength(3)
    expect(html).not.toContain('#ff7b72')
    expect(html).not.toContain('#8b949e')
    expect(html).not.toContain('#79c0ff')
    expect(html).not.toContain('data-shiki')
    // Color-only span loses its style attribute completely; emphasis spans keep font styles.
    expect(spans[0]!.getAttribute('style')).toBeNull()
    expect(spans[1]!.style.color).toBe('')
    expect(spans[1]!.style.fontStyle).toBe('italic')
    expect(spans[2]!.style.color).toBe('')
    expect(spans[2]!.style.fontWeight).toBe('600')
  })
})
