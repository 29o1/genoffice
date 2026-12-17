// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Home } from '../src/renderer/src/Home'
import { LocaleProvider } from '../src/renderer/src/locale'
import type { FileSearchPage } from '../src/shared/home-api'

let root: Root
let container: HTMLDivElement
let searchFiles: ReturnType<typeof vi.fn>
let openPath: ReturnType<typeof vi.fn>

const emptyPage = (): FileSearchPage => ({
  hits: [],
  total: 0,
  index: { indexed: 0, pending: 0, scanning: false },
})

const pageFor = (query: string, paths: string[]): FileSearchPage => ({
  hits: paths.map((path) => ({
    path,
    name: path.split('/').pop()!,
    ext: 'docx',
    mtimeMs: 1,
    sizeBytes: 10,
    starred: false,
    snippet: null,
    needles: [query],
  })),
  total: paths.length,
  index: { indexed: paths.length, pending: 0, scanning: false },
})

const recents = vi.fn(async () => ({
  entries: [],
  total: 0,
  totalAll: 0,
  offset: 0,
}))

beforeEach(async () => {
  HTMLElement.prototype.scrollTo = vi.fn()
  searchFiles = vi.fn(async (query: { q: string }) =>
    query.q === 'alpha'
      ? pageFor('alpha', ['/fixtures/alpha-one.docx', '/fixtures/alpha-two.docx'])
      : emptyPage(),
  )
  openPath = vi.fn(async () => {})
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      throw new Error('No network in search tests')
    }),
  )
  window.aiOffice = {
    folderRoots: async () => [],
    onFolderChanged: () => () => {},
    recents,
    starred: recents,
    starredGroups: async () => [],
    onOpenSettings: () => () => {},
    searchFiles,
    openPath,
  } as unknown as Window['aiOffice']
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  await act(async () =>
    root.render(createElement(LocaleProvider, { initial: 'en', children: createElement(Home) })),
  )
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

function searchInput(): HTMLInputElement {
  return container.querySelector<HTMLInputElement>('.file-search input')!
}

async function typeQuery(query: string): Promise<void> {
  const input = searchInput()
  input.focus()
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(input, query)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

function press(key: string, init: KeyboardEventInit = {}): void {
  searchInput().dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }),
  )
}

async function wait(ms: number): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

describe('Home search keyboard navigation', () => {
  it('navigates results with arrows, tracks aria-activedescendant and opens the active hit', async () => {
    await typeQuery('alpha')
    await wait(220)

    const rows = () => [...container.querySelectorAll<HTMLElement>('.search-row')]
    expect(rows()).toHaveLength(2)
    const input = searchInput()
    expect(document.activeElement).toBe(input)

    const scrollIntoView = vi.fn()
    rows()[0]!.scrollIntoView = scrollIntoView

    await act(async () => press('ArrowDown'))
    expect(rows()[0]!.classList.contains('active')).toBe(true)
    expect(rows()[1]!.classList.contains('active')).toBe(false)
    expect(input.getAttribute('aria-activedescendant')).toBe(rows()[0]!.id)
    expect(document.activeElement).toBe(input)
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })

    await act(async () => press('ArrowDown'))
    expect(rows()[1]!.classList.contains('active')).toBe(true)
    expect(input.getAttribute('aria-activedescendant')).toBe(rows()[1]!.id)

    await act(async () => press('ArrowUp'))
    expect(rows()[0]!.classList.contains('active')).toBe(true)

    await act(async () => press('ArrowUp'))
    expect(rows()[1]!.classList.contains('active')).toBe(true)

    await act(async () => press('Enter'))
    expect(openPath).toHaveBeenCalledWith('/fixtures/alpha-two.docx')

    await act(async () => press('Escape'))
    expect(input.value).toBe('')
  })

  it('does not open a stale hit while a new query is debouncing or in flight', async () => {
    let resolveBeta: (page: FileSearchPage) => void = () => {}
    searchFiles.mockImplementation((query: { q: string }) => {
      if (query.q === 'alpha') {
        return Promise.resolve(pageFor('alpha', ['/fixtures/alpha-one.docx']))
      }
      return new Promise<FileSearchPage>((resolve) => {
        resolveBeta = resolve
      })
    })

    await typeQuery('alpha')
    await wait(220)
    await act(async () => press('ArrowDown'))
    expect(container.querySelector('.search-row.active')).not.toBeNull()

    await typeQuery('beta')
    await act(async () => press('Enter'))
    expect(openPath).not.toHaveBeenCalled()

    await wait(200)
    expect(searchFiles).toHaveBeenLastCalledWith({ q: 'beta', ext: undefined, limit: 100 })
    await act(async () => press('Enter'))
    expect(openPath).not.toHaveBeenCalled()

    await act(async () => {
      resolveBeta(pageFor('beta', ['/fixtures/beta.docx']))
      await Promise.resolve()
    })
    expect(container.querySelector('.search-row.active')).toBeNull()
    await act(async () => press('ArrowDown'))
    await act(async () => press('Enter'))
    expect(openPath).toHaveBeenCalledWith('/fixtures/beta.docx')
  })

  it('keeps IME composition from selecting or clearing results', async () => {
    await typeQuery('alpha')
    await wait(220)
    await act(async () => press('ArrowDown', { isComposing: true }))
    expect(container.querySelector('.search-row.active')).toBeNull()
    await act(async () => press('Escape', { isComposing: true }))
    expect(searchInput().value).toBe('alpha')
  })

  it('ignores keys while composingRef is active and for legacy keyCode 229', async () => {
    await typeQuery('alpha')
    await wait(220)
    const input = searchInput()
    await act(async () => {
      input.dispatchEvent(new Event('compositionstart', { bubbles: true }))
    })
    await act(async () => press('ArrowDown'))
    expect(container.querySelector('.search-row.active')).toBeNull()
    await act(async () => press('Enter'))
    expect(openPath).not.toHaveBeenCalled()
    await act(async () => press('Escape'))
    expect(input.value).toBe('alpha')
    await act(async () => {
      input.dispatchEvent(new Event('compositionend', { bubbles: true }))
    })
    const legacy = new KeyboardEvent('keydown', {
      key: 'ArrowDown',
      bubbles: true,
      cancelable: true,
    })
    Object.defineProperty(legacy, 'keyCode', { value: 229 })
    await act(async () => {
      input.dispatchEvent(legacy)
    })
    expect(container.querySelector('.search-row.active')).toBeNull()
    await act(async () => press('ArrowDown'))
    expect(container.querySelector('.search-row.active')).not.toBeNull()
  })

  it('exposes combobox/listbox/option ARIA for search results', async () => {
    const input = searchInput()
    expect(input.getAttribute('role')).toBe('combobox')
    expect(input.getAttribute('aria-controls')).toBe('search-results-list')
    expect(input.getAttribute('aria-expanded')).toBe('false')

    await typeQuery('alpha')
    await wait(220)
    expect(input.getAttribute('aria-expanded')).toBe('true')
    const list = container.querySelector('#search-results-list')
    expect(list?.getAttribute('role')).toBe('listbox')
    const rows = () => [...container.querySelectorAll<HTMLElement>('.search-row')]
    expect(rows()).toHaveLength(2)
    for (const row of rows()) {
      expect(row.getAttribute('role')).toBe('option')
      expect(row.getAttribute('aria-selected')).toBe('false')
      expect(row.hasAttribute('aria-current')).toBe(false)
    }
    await act(async () => press('ArrowDown'))
    expect(rows()[0]!.getAttribute('aria-selected')).toBe('true')
    expect(rows()[1]!.getAttribute('aria-selected')).toBe('false')
    expect(input.getAttribute('aria-activedescendant')).toBe(rows()[0]!.id)
  })

  it('preserves the keyboard-active hit by path across a background poll', async () => {
    let call = 0
    searchFiles.mockImplementation(async (query: { q: string }) => {
      if (query.q !== 'alpha') return emptyPage()
      call += 1
      if (call === 1) {
        return {
          ...pageFor('alpha', ['/fixtures/alpha-one.docx', '/fixtures/alpha-two.docx']),
          index: { indexed: 2, pending: 1, scanning: false },
        }
      }
      return {
        ...pageFor('alpha', ['/fixtures/alpha-two.docx', '/fixtures/alpha-new.docx']),
        index: { indexed: 3, pending: 0, scanning: false },
      }
    })
    await typeQuery('alpha')
    await wait(220)
    await act(async () => press('ArrowDown'))
    await act(async () => press('ArrowDown'))
    const rowsBefore = [...container.querySelectorAll<HTMLElement>('.search-row')]
    expect(rowsBefore[1]!.getAttribute('aria-selected')).toBe('true')
    expect(rowsBefore[1]!.querySelector('.search-name')?.textContent).toBe('alpha-two.docx')

    await wait(1700)
    const rowsAfter = [...container.querySelectorAll<HTMLElement>('.search-row')]
    expect(rowsAfter).toHaveLength(2)
    expect(rowsAfter[0]!.querySelector('.search-name')?.textContent).toBe('alpha-two.docx')
    expect(rowsAfter[0]!.classList.contains('active')).toBe(true)
    expect(rowsAfter[0]!.getAttribute('aria-selected')).toBe('true')
    expect(rowsAfter[1]!.getAttribute('aria-selected')).toBe('false')
    expect(searchInput().getAttribute('aria-activedescendant')).toBe(rowsAfter[0]!.id)
    expect(searchInput().getAttribute('aria-expanded')).toBe('true')
    await act(async () => press('Enter'))
    expect(openPath).toHaveBeenCalledWith('/fixtures/alpha-two.docx')
  })

  it('blocks stale result row clicks while a new query is pending', async () => {
    let resolveBeta: (page: FileSearchPage) => void = () => {}
    searchFiles.mockImplementation((query: { q: string }) => {
      if (query.q === 'alpha') {
        return Promise.resolve(pageFor('alpha', ['/fixtures/alpha-one.docx']))
      }
      return new Promise<FileSearchPage>((resolve) => {
        resolveBeta = resolve
      })
    })
    await typeQuery('alpha')
    await wait(220)
    const row = container.querySelector<HTMLElement>('.search-row')!
    await typeQuery('beta')
    expect(container.querySelector('.search-results')?.getAttribute('aria-busy')).toBe('true')
    await act(async () => row.click())
    expect(openPath).not.toHaveBeenCalled()
    await wait(200)
    await act(async () => {
      resolveBeta(pageFor('beta', ['/fixtures/beta.docx']))
      await Promise.resolve()
    })
    expect(container.querySelector('.search-results')?.getAttribute('aria-busy')).toBe('false')
    const freshRow = container.querySelector<HTMLElement>('.search-row')!
    await act(async () => freshRow.click())
    expect(openPath).toHaveBeenCalledWith('/fixtures/beta.docx')
  })
})
