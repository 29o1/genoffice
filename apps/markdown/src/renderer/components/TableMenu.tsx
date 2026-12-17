import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import { useI18n } from '../i18n/locale'
import {
  IconAlignCenter,
  IconAlignClear,
  IconAlignLeft,
  IconAlignRight,
  IconColDelete,
  IconColInsertLeft,
  IconColInsertRight,
  IconHeaderRow,
  IconRowDelete,
  IconRowInsertAbove,
  IconRowInsertBelow,
  IconTableDelete,
} from './icons'
import { uiOp, type TableAction } from '../editor/ops'

interface Props {
  editor: Editor | null
  /** scroll container of the editor canvas, for repositioning on scroll */
  scrollRef: React.RefObject<HTMLElement | null>
  /** Reposition the viewport-anchored menu after document zoom changes. */
  zoom: number
}

function Btn({
  title,
  danger,
  onClick,
  children,
}: {
  title: string
  danger?: boolean
  onClick: () => void
  children: ReactNode
}) {
  // data-tip drives the fast custom tooltip (the native title is too slow to
  // explain icon-only buttons)
  return (
    <button
      type="button"
      className={`tm-btn${danger ? ' danger' : ''}`}
      aria-label={title}
      data-tip={title}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

/**
 * Floating table toolbar shown while the caret is inside a table, docked to
 * the table's top-right corner. Only markdown-expressible operations: row/
 * column insert & delete, header-row toggle, delete table (no merge — GFM
 * tables cannot serialize spans).
 */
const VIEWPORT_MARGIN = 8
const FALLBACK_WIDTH = 380
const FALLBACK_HEIGHT = 36
/** keep the toolbar a few pixels off the table edge it floats above */
const TABLE_GAP = 4

export function TableMenu({ editor, scrollRef, zoom }: Props) {
  const { t } = useI18n()
  const [rect, setRect] = useState<{ top: number; left: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const inTable = useEditorState({
    editor,
    selector: ({ editor: e }) => Boolean(e?.isActive('table')),
  })

  useEffect(() => {
    if (!editor || !inTable) {
      setRect(null)
      return
    }
    let activeWrapper: Element | null = null
    const syncWrapperListener = (next: Element | null) => {
      if (activeWrapper === next) return
      activeWrapper?.removeEventListener('scroll', reposition)
      activeWrapper = next
      activeWrapper?.addEventListener('scroll', reposition, { passive: true })
    }
    const reposition = () => {
      const { from } = editor.state.selection
      const dom = editor.view.domAtPos(from).node
      const el = dom instanceof HTMLElement ? dom : dom.parentElement
      const table = el?.closest('table')
      if (!table) {
        syncWrapperListener(null)
        setRect(null)
        return
      }
      const wrapper = table.closest('.tableWrapper')
      syncWrapperListener(wrapper)
      const r = (wrapper ?? table).getBoundingClientRect()
      const menuEl = menuRef.current
      const width = menuEl && menuEl.offsetWidth > 0 ? menuEl.offsetWidth : FALLBACK_WIDTH
      const height = menuEl && menuEl.offsetHeight > 0 ? menuEl.offsetHeight : FALLBACK_HEIGHT
      let top = r.top - height - TABLE_GAP
      if (r.top < 80) {
        const below = r.bottom + VIEWPORT_MARGIN
        top = below + height <= window.innerHeight - VIEWPORT_MARGIN ? below : VIEWPORT_MARGIN
      }
      const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
      const minLeft = width + VIEWPORT_MARGIN
      const maxLeft = Math.max(minLeft, window.innerWidth - VIEWPORT_MARGIN)
      setRect({
        top: Math.min(maxTop, Math.max(VIEWPORT_MARGIN, top)),
        left: Math.min(maxLeft, Math.max(minLeft, r.right - VIEWPORT_MARGIN)),
      })
    }
    reposition()
    editor.on('selectionUpdate', reposition)
    editor.on('update', reposition)
    const scroller = scrollRef.current
    scroller?.addEventListener('scroll', reposition, { passive: true })
    const observer =
      scroller && typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => reposition())
        : null
    if (observer && scroller) observer.observe(scroller)
    window.addEventListener('resize', reposition)
    return () => {
      editor.off('selectionUpdate', reposition)
      editor.off('update', reposition)
      scroller?.removeEventListener('scroll', reposition)
      observer?.disconnect()
      syncWrapperListener(null)
      window.removeEventListener('resize', reposition)
    }
  }, [editor, inTable, scrollRef, zoom])

  if (!editor || !inTable || !rect) return null
  const run = (action: TableAction) =>
    uiOp(editor, { op: 'editTable', target: 'selection', action })
  const ICON = 15

  return (
    <div
      ref={menuRef}
      className="table-menu"
      style={{ position: 'fixed', top: rect.top, left: rect.left, transform: 'translateX(-100%)' }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <Btn title={t('tableRowAbove')} onClick={() => run('addRowBefore')}>
        <IconRowInsertAbove size={ICON} />
      </Btn>
      <Btn title={t('tableRowBelow')} onClick={() => run('addRowAfter')}>
        <IconRowInsertBelow size={ICON} />
      </Btn>
      <Btn title={t('tableDeleteRow')} danger onClick={() => run('deleteRow')}>
        <IconRowDelete size={ICON} />
      </Btn>
      <span className="tm-sep" />
      <Btn title={t('tableColLeft')} onClick={() => run('addColumnBefore')}>
        <IconColInsertLeft size={ICON} />
      </Btn>
      <Btn title={t('tableColRight')} onClick={() => run('addColumnAfter')}>
        <IconColInsertRight size={ICON} />
      </Btn>
      <Btn title={t('tableDeleteCol')} danger onClick={() => run('deleteColumn')}>
        <IconColDelete size={ICON} />
      </Btn>
      <span className="tm-sep" />
      <Btn title={t('tableToggleHeaderRow')} onClick={() => run('toggleHeaderRow')}>
        <IconHeaderRow size={ICON} />
      </Btn>
      <span className="tm-sep" />
      <Btn title={t('tableAlignLeft')} onClick={() => run('alignLeft')}>
        <IconAlignLeft size={ICON} />
      </Btn>
      <Btn title={t('tableAlignCenter')} onClick={() => run('alignCenter')}>
        <IconAlignCenter size={ICON} />
      </Btn>
      <Btn title={t('tableAlignRight')} onClick={() => run('alignRight')}>
        <IconAlignRight size={ICON} />
      </Btn>
      <Btn title={t('tableAlignClear')} onClick={() => run('alignClear')}>
        <IconAlignClear size={ICON} />
      </Btn>
      <span className="tm-sep" />
      <Btn title={t('tableDeleteTable')} danger onClick={() => run('deleteTable')}>
        <IconTableDelete size={ICON} />
      </Btn>
    </div>
  )
}
