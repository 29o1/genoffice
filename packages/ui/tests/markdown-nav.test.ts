/** @vitest-environment jsdom */
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Markdown, type MarkdownNav } from '../src/Markdown'

let host: HTMLDivElement
let root: ReturnType<typeof createRoot>

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const render = (text: string, navs?: readonly MarkdownNav[], nav?: MarkdownNav): void => {
  act(() => {
    root.render(createElement(Markdown, { text, navs, nav }))
  })
}

const navLink = (): HTMLAnchorElement | null => host.querySelector('a.ai-md-nav')

const click = (el: HTMLAnchorElement): void =>
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  })

describe('Markdown multi-scheme navs', () => {
  it('renders a matching scheme link as a clickable nav anchor and reports the href', () => {
    const onNavigate = vi.fn()
    render('see [Getting started](help://getting-started)', [{ scheme: 'help://', onNavigate }])
    const link = navLink()
    expect(link).not.toBeNull()
    expect(link!.textContent).toBe('Getting started')
    expect(link!.getAttribute('href')).toBe('help://getting-started')
    click(link!)
    expect(onNavigate).toHaveBeenCalledWith('help://getting-started')
  })

  it('keeps a nav link clickable inside bold or italic emphasis', () => {
    const onNavigate = vi.fn()
    render('**[Docs](help://docs)** and *[Sheets](help://sheets)*', [
      { scheme: 'help://', onNavigate },
    ])
    const links = host.querySelectorAll('a.ai-md-nav')
    expect(links).toHaveLength(2)
    expect(host.querySelector('strong a.ai-md-nav')?.textContent).toBe('Docs')
    expect(host.querySelector('em a.ai-md-nav')?.textContent).toBe('Sheets')
    click(links[0] as HTMLAnchorElement)
    expect(onNavigate).toHaveBeenCalledWith('help://docs')
  })

  it('matches each nav by its own scheme in one answer', () => {
    const gotoBlock = vi.fn()
    const openHelp = vi.fn()
    render('[Section 3](docnav://block/3) cites [CLI](help://cli)', [
      { scheme: 'help://', onNavigate: openHelp },
      { scheme: 'docnav://', onNavigate: gotoBlock },
    ])
    const links = Array.from(host.querySelectorAll('a.ai-md-nav'))
    expect(links).toHaveLength(2)
    click(links[0]!)
    expect(gotoBlock).toHaveBeenCalledWith('docnav://block/3')
    expect(openHelp).not.toHaveBeenCalled()
    click(links[1]!)
    expect(openHelp).toHaveBeenCalledWith('help://cli')
    expect(gotoBlock).toHaveBeenCalledTimes(1)
  })

  it('keeps non-matching schemes as dead literal text', () => {
    render('see [docs](https://example.com/a.md) and [page](pdfnav://page/2)', [
      { scheme: 'help://', onNavigate: vi.fn() },
    ])
    expect(navLink()).toBeNull()
    expect(host.textContent).toContain('[docs](https://example.com/a.md)')
    expect(host.textContent).toContain('[page](pdfnav://page/2)')
  })

  it('still honors the legacy single nav prop on its own', () => {
    const onNavigate = vi.fn()
    render('[go](docnav://block/7)', undefined, { scheme: 'docnav://', onNavigate })
    click(navLink()!)
    expect(onNavigate).toHaveBeenCalledWith('docnav://block/7')
  })

  it('accepts the legacy nav prop alongside a navs list', () => {
    const onNavigate = vi.fn()
    const openHelp = vi.fn()
    render(
      '[go](docnav://block/7) then [help](help://shortcuts)',
      [{ scheme: 'help://', onNavigate: openHelp }],
      {
        scheme: 'docnav://',
        onNavigate,
      },
    )
    const links = Array.from(host.querySelectorAll('a.ai-md-nav'))
    expect(links).toHaveLength(2)
    click(links[0]!)
    expect(onNavigate).toHaveBeenCalledWith('docnav://block/7')
    click(links[1]!)
    expect(openHelp).toHaveBeenCalledWith('help://shortcuts')
  })
})
