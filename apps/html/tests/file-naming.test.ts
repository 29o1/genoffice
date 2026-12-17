import { describe, expect, it } from 'vitest'

import { localFileName } from '../src/renderer/file-naming'

const PAGE = [
  '<!doctype html><html><head>',
  '<title>Checkout rollout</title>',
  '</head><body>',
  '<h1>Checkout rollout</h1>',
  '<p>Roll out the new checkout flow today</p>',
  '</body></html>',
].join('\n')

describe("the page's own name", () => {
  it('is the page title', () => {
    expect(localFileName(PAGE, null)).toBe('Checkout rollout')
  })

  it('falls back to the request name for a page with no title of its own', () => {
    const untitled = '<html><body><p>body words only</p></body></html>'
    expect(localFileName(untitled, 'From the prompt')).toBe('From the prompt')
  })

  it('falls back to the first words of the page when there is neither', () => {
    const untitled = '<html><body><p>body words only</p></body></html>'
    expect(localFileName(untitled, null)).toBe('body words only')
  })
})

/**
 * The renderer source, read rather than rendered: the call sites are the claim.
 *
 * Read through Vite's `import.meta.glob` rather than from a path: the test
 * environment is a DOM, where `import.meta.url` is the page's URL and not a
 * file's, and the working directory a test runs in is not the one it names.
 */
const APP_SOURCE = import.meta.glob('../src/renderer/App.tsx', {
  query: '?raw',
  import: 'default',
  eager: true,
})['../src/renderer/App.tsx'] as string

function appSource(): string {
  return APP_SOURCE
}

/**
 * The save path's own source: the `doSave` callback, up to its dependency list.
 *
 * Read from the file rather than exercised through the component: the claim is
 * about which calls the save path makes, and a component that renders is a
 * slow and indirect way to ask that.
 */
function savePathSource(): string {
  const src = appSource()
  const start = src.indexOf('const doSave = useCallback(')
  expect(start, 'the save path was not found').toBeGreaterThan(-1)
  const end = src.indexOf('\n  )\n', start)
  expect(end, 'the end of the save path was not found').toBeGreaterThan(start)
  return src.slice(start, end)
}

describe('the save path never asks the model', () => {
  it('names a first save from the page itself', () => {
    const savePath = savePathSource()
    // The region is the save path: it has to be, or the assertions below are
    // about nothing.
    expect(savePath).toContain('window.htmlApi.save(')
    expect(savePath).toContain('localFileName(')
    expect(savePath).not.toMatch(/modelSaveAsName|suggestFileName|aiNamingApi/)
  })
})
