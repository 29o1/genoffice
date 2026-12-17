import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import { useI18n } from '../i18n/locale'

interface Props {
  /** the exact file text: frontmatter block plus body, as a save would write it */
  value: string
  onChange: (value: string) => void
  /** fired on both focus edges so the caller can flush and re-sync */
  onFocusChange: () => void
  /** take focus on mount: the source view does, Split leaves the caret in the canvas */
  autoFocus?: boolean
  /** fired on textarea scroll so Split can mirror it into the preview */
  onScroll?: (element: HTMLTextAreaElement) => void
  /** lets the caller drive the reverse preview-to-source scroll direction */
  textareaRef?: RefObject<HTMLTextAreaElement | null>
}

/** Raw Markdown surface: a bare textarea (native undo, no highlighting) over the exact file text. */
export function SourcePane({
  value,
  onChange,
  onFocusChange,
  autoFocus = true,
  onScroll,
  textareaRef,
}: Props) {
  const { t } = useI18n()
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    if (!textareaRef) return
    const element = ref.current
    textareaRef.current = element
    return () => {
      if (textareaRef.current === element) textareaRef.current = null
    }
  }, [textareaRef])

  return (
    <div className="source-pane">
      <div className="source-head">
        <span className="source-title">{t('sourceView')}</span>
        <span className="source-hint">{t('sourceViewHint')}</span>
      </div>
      <textarea
        ref={ref}
        className="source-textarea"
        value={value}
        spellCheck={false}
        wrap="off"
        onFocus={onFocusChange}
        onBlur={onFocusChange}
        onScroll={onScroll ? (event) => onScroll(event.currentTarget) : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}
