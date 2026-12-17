// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { ErrorBoundary } from '../src/error-boundary'

let root: Root | null = null

afterEach(() => {
  if (root) {
    act(() => root?.unmount())
    root = null
  }
  document.body.innerHTML = ''
  document.documentElement.lang = ''
  vi.restoreAllMocks()
})

function mount(node: React.ReactNode): HTMLDivElement {
  const host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => {
    root!.render(node)
  })
  return host
}

describe('ErrorBoundary', () => {
  it('renders children directly without an extra wrapper on the happy path', () => {
    const host = mount(
      createElement(ErrorBoundary, null, createElement('span', { className: 'ok' }, 'ready')),
    )
    expect(host.firstElementChild?.className).toBe('ok')
    expect(host.textContent).toBe('ready')
  })

  it('contains render crashes, shows an accessible alert, and recovers on retry', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let shouldThrow = true
    const Flaky = () => {
      if (shouldThrow) throw new Error('boom-render')
      return createElement('div', { className: 'recovered' }, 'back online')
    }
    const onReset = vi.fn()
    const host = mount(createElement(ErrorBoundary, { onReset }, createElement(Flaky)))

    const alert = host.querySelector('[role="alert"]')
    expect(alert).not.toBeNull()
    expect(alert?.textContent).toContain('boom-render')

    shouldThrow = false
    const retryBtn = host.querySelector<HTMLButtonElement>('.gx-error-boundary-btn-primary')!
    act(() => {
      retryBtn.click()
    })

    expect(onReset).toHaveBeenCalledTimes(1)
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.querySelector('.recovered')?.textContent).toBe('back online')
  })

  it('auto-clears the caught error when resetKey changes', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let broken = true
    const Child = () => {
      if (broken) throw new Error('stale-crash')
      return createElement('p', null, 'clean')
    }
    const host = mount(
      createElement(ErrorBoundary, { resetKey: 'doc-1', compact: true }, createElement(Child)),
    )
    expect(host.querySelector('.gx-error-boundary-compact')).not.toBeNull()

    broken = false
    act(() => {
      root!.render(
        createElement(ErrorBoundary, { resetKey: 'doc-2', compact: true }, createElement(Child)),
      )
    })
    expect(host.querySelector('[role="alert"]')).toBeNull()
    expect(host.textContent).toBe('clean')
  })

  it('localizes the fallback for Chinese (zh-CN) from the document language', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    document.documentElement.lang = 'zh-CN'
    const Boom = () => {
      throw new Error('boom-zh')
    }
    const host = mount(createElement(ErrorBoundary, null, createElement(Boom)))
    expect(host.querySelector('.gx-error-boundary-title')?.textContent).toBe('出了点问题')
    expect(host.querySelector('.gx-error-boundary-desc')?.textContent).toContain('渲染错误')
    expect(host.querySelector('summary')?.textContent).toBe('详细信息')
    expect(host.querySelector('.gx-error-boundary-btn-primary')?.textContent).toBe('重试')
    expect(host.querySelectorAll('.gx-error-boundary-btn')[1]?.textContent).toBe('重新加载视图')
  })

  it('falls back to English for an English document language', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    document.documentElement.lang = 'en'
    const Boom = () => {
      throw new Error('boom-en')
    }
    const host = mount(createElement(ErrorBoundary, null, createElement(Boom)))
    expect(host.querySelector('.gx-error-boundary-title')?.textContent).toBe('Something went wrong')
    expect(host.querySelector('summary')?.textContent).toBe('Details')
    expect(host.querySelector('.gx-error-boundary-btn-primary')?.textContent).toBe('Try again')
    expect(host.querySelectorAll('.gx-error-boundary-btn')[1]?.textContent).toBe('Reload view')
  })
})
