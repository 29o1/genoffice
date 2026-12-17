import { afterEach, describe, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { buildExtensions } from '../src/renderer/editor/extensions'

const editors: Editor[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function createEditor(markdown: string): { editor: Editor; host: HTMLDivElement } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const editor = new Editor({
    element: host,
    extensions: buildExtensions({
      slashController: { onOpen() {}, onUpdate() {}, onKeyDown: () => false, onClose() {} },
      slashItems: () => [],
    }),
    content: markdown,
    contentType: 'markdown',
  })
  editors.push(editor)
  return { editor, host }
}

describe('CodeBlockNodeView teardown', () => {
  it('clears the copy feedback timeout when destroyed', async () => {
    vi.useFakeTimers()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(async () => {}) },
    })
    const { editor, host } = createEditor('```ts\nconst answer = 42\n```\n')
    const copyBtn = host.querySelector<HTMLButtonElement>('.md-codeblock-copy')
    expect(copyBtn).not.toBeNull()
    copyBtn!.click()
    await Promise.resolve()
    await Promise.resolve()
    expect(copyBtn!.getAttribute('data-copied')).toBe('true')

    const clearTimeout = vi.spyOn(window, 'clearTimeout')
    editor.destroy()
    editors.splice(editors.indexOf(editor), 1)
    expect(clearTimeout).toHaveBeenCalled()
  })

  it('unregisters one shared hub and releases the shared lang observer on the last view', () => {
    const { editor, host } = createEditor('```ts\na\n```\n\n```js\nb\n```\n')
    expect(host.querySelectorAll('.md-codeblock')).toHaveLength(2)
    const off = vi.spyOn(editor, 'off')
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect')
    editor.destroy()
    editors.splice(editors.indexOf(editor), 1)
    expect(off).toHaveBeenCalledWith('transaction', expect.any(Function))
    expect(off).toHaveBeenCalledWith('selectionUpdate', expect.any(Function))
    expect(disconnect).toHaveBeenCalled()
  })
})
