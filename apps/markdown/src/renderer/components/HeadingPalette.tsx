import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent, MouseEvent, ReactElement } from 'react'
import { useI18n } from '../i18n/locale'
import type { OutlineItem } from '../editor/outline'

export interface HeadingPaletteProps {
  open: boolean
  items: OutlineItem[]
  onJump: (pos: number) => void
  onClose: () => void
}

const PALETTE_RESULT_LIMIT = 80

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  let needleIndex = 0
  for (let i = 0; i < haystack.length && needleIndex < needle.length; i += 1) {
    if (haystack.charCodeAt(i) === needle.charCodeAt(needleIndex)) needleIndex += 1
  }
  return needleIndex === needle.length
}

function rankHeadings(
  indexed: Array<{ item: OutlineItem; text: string }>,
  items: OutlineItem[],
  query: string,
): OutlineItem[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return items.slice(0, PALETTE_RESULT_LIMIT)
  const exact: OutlineItem[] = []
  const prefix: OutlineItem[] = []
  const substring: OutlineItem[] = []
  const subsequence: OutlineItem[] = []
  for (const entry of indexed) {
    const { item, text } = entry
    if (text === needle) {
      if (exact.length < PALETTE_RESULT_LIMIT) exact.push(item)
    } else if (text.startsWith(needle)) {
      if (prefix.length < PALETTE_RESULT_LIMIT) prefix.push(item)
    } else if (text.includes(needle)) {
      if (substring.length < PALETTE_RESULT_LIMIT) substring.push(item)
    } else if (isOrderedSubsequence(needle, text)) {
      if (subsequence.length < PALETTE_RESULT_LIMIT) subsequence.push(item)
    }
  }
  const ranked = [...exact, ...prefix, ...substring, ...subsequence]
  return ranked.slice(0, PALETTE_RESULT_LIMIT)
}

function HeadingPaletteDialog({
  items,
  onJump,
  onClose,
}: Omit<HeadingPaletteProps, 'open'>): ReactElement {
  const { t } = useI18n()
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const dialogRef = useRef<HTMLDivElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const composingRef = useRef(false)

  const indexed = useMemo(
    () => items.map((item) => ({ item, text: item.text.toLowerCase() })),
    [items],
  )
  const results = useMemo(() => rankHeadings(indexed, items, query), [indexed, items, query])
  const selectedIndex = results.length > 0 ? Math.min(selected, results.length - 1) : -1

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>('.md-palette-item.active')
    active?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedIndex, query])

  // Escape fallback at the document capture phase: even if focus somehow
  // leaves the dialog, the palette still closes instead of leaving a stray
  // modal behind.
  useEffect(() => {
    const onDocumentKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      if (event.isComposing || event.keyCode === 229 || composingRef.current) return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    document.addEventListener('keydown', onDocumentKeyDown, true)
    return () => document.removeEventListener('keydown', onDocumentKeyDown, true)
  }, [onClose])

  // Keep focus inside the dialog while it is open.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const dialog = dialogRef.current
      if (!dialog || !dialog.isConnected) return
      const target = event.target
      if (target instanceof Node && !dialog.contains(target)) inputRef.current?.focus()
    }
    document.addEventListener('focusin', onFocusIn)
    return () => document.removeEventListener('focusin', onFocusIn)
  }, [])

  const jumpTo = (item: OutlineItem | undefined) => {
    if (!item) return
    onJump(item.pos)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || composingRef.current) return
    if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
      return
    }
    if (e.key === 'Tab') {
      const dialog = dialogRef.current
      if (!dialog) return
      const focusables = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusables.length === 0) {
        e.preventDefault()
        return
      }
      const activeIndex = focusables.indexOf(document.activeElement as HTMLElement)
      const nextIndex = e.shiftKey
        ? activeIndex <= 0
          ? focusables.length - 1
          : activeIndex - 1
        : activeIndex === -1 || activeIndex === focusables.length - 1
          ? 0
          : activeIndex + 1
      e.preventDefault()
      focusables[nextIndex]!.focus()
      return
    }
    if (e.key === 'ArrowDown') {
      if (results.length === 0) return
      e.preventDefault()
      setSelected(Math.min(results.length - 1, Math.max(0, selectedIndex) + 1))
      return
    }
    if (e.key === 'ArrowUp') {
      if (results.length === 0) return
      e.preventDefault()
      setSelected(Math.max(0, Math.max(0, selectedIndex) - 1))
      return
    }
    if (e.key === 'Home') {
      if (results.length === 0) return
      e.preventDefault()
      setSelected(0)
      return
    }
    if (e.key === 'End') {
      if (results.length === 0) return
      e.preventDefault()
      setSelected(results.length - 1)
      return
    }
    if (e.key === 'Enter') {
      e.preventDefault()
      jumpTo(results[selectedIndex] ?? results[0])
    }
  }

  const onBackdropClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return
    onClose()
  }

  return (
    <div className="md-palette-backdrop" onClick={onBackdropClick}>
      <div
        ref={dialogRef}
        className="md-palette"
        role="dialog"
        aria-modal="true"
        aria-label={t('headingPaletteTitle')}
        onKeyDown={onKeyDown}
      >
        <input
          ref={inputRef}
          type="search"
          className="md-palette-input"
          value={query}
          placeholder={t('headingPalettePlaceholder')}
          aria-label={t('headingPalettePlaceholder')}
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls="md-palette-list"
          aria-activedescendant={
            results[selectedIndex] ? `md-palette-opt-${selectedIndex}` : undefined
          }
          onCompositionStart={() => {
            composingRef.current = true
          }}
          onCompositionEnd={() => {
            composingRef.current = false
          }}
          onChange={(e) => {
            setQuery(e.target.value)
            setSelected(0)
          }}
        />
        {results.length === 0 ? (
          <div className="md-palette-empty">{t('outlineNoMatches')}</div>
        ) : (
          <div className="md-palette-list" ref={listRef} id="md-palette-list" role="listbox">
            {results.map((item, index) => (
              <button
                key={`${item.pos}-${index}`}
                id={`md-palette-opt-${index}`}
                type="button"
                role="option"
                aria-selected={index === selectedIndex}
                className={`md-palette-item${index === selectedIndex ? ' active' : ''}`}
                onClick={() => jumpTo(item)}
              >
                <span className="md-palette-level">H{item.level}</span>
                <span className="md-palette-text">{item.text}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

export function HeadingPalette({
  open,
  items,
  onJump,
  onClose,
}: HeadingPaletteProps): ReactElement | null {
  const previousFocus = useRef<HTMLElement | null>(null)
  const jumpedRef = useRef(false)

  useLayoutEffect(() => {
    if (!open) return
    const previous = document.activeElement
    previousFocus.current = previous instanceof HTMLElement ? previous : null
    jumpedRef.current = false
    return () => {
      if (jumpedRef.current) return
      const target = previousFocus.current
      if (target && target.isConnected) target.focus()
    }
  }, [open])

  if (!open) return null

  return (
    <HeadingPaletteDialog
      items={items}
      onJump={(pos) => {
        jumpedRef.current = true
        onJump(pos)
      }}
      onClose={onClose}
    />
  )
}
