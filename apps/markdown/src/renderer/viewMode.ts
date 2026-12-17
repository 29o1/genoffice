/**
 * The markdown surface has three reading/editing layouts plus the raw source
 * view that predates them:
 *
 *  - rich:  the WYSIWYG editor alone;
 *  - split: the raw source pane beside the live editor, both editable and
 *           kept in sync (source keystrokes re-parse into the editor, editor
 *           edits re-serialize into the pane);
 *  - read:  the rendered document, non-editable, with the editing chrome
 *           (drag handles, placeholders, slash menu) out of the way.
 *
 * The source view (Cmd/Ctrl+E) stays an independent toggle layered over the
 * mode: it hides the canvas and shows only the pane, and closing it returns
 * to whichever mode was active. Picking a mode always closes it.
 */

export type ViewMode = 'rich' | 'split' | 'read'

export const VIEW_MODES: readonly ViewMode[] = ['rich', 'split', 'read']

export const VIEW_MODE_STORAGE_KEY = 'mdapp.viewMode'

export interface ViewState {
  mode: ViewMode
  /** the source-only view (canvas hidden, pane alone) */
  source: boolean
}

export interface ViewFlags {
  /** the ProseMirror canvas is on screen */
  canvasVisible: boolean
  /** the canvas accepts edits */
  editable: boolean
  /** the raw source pane is on screen */
  paneVisible: boolean
  /** the pane takes focus when it appears (not in split: the caret stays in the canvas) */
  paneAutoFocus: boolean
  /** ribbon formatting controls act on a visible, editable selection */
  formatting: boolean
  /** Find has a visible target */
  find: boolean
}

export function parseViewMode(value: unknown): ViewMode {
  return VIEW_MODES.includes(value as ViewMode) ? (value as ViewMode) : 'rich'
}

export function viewFlags(state: ViewState): ViewFlags {
  if (state.source) {
    return {
      canvasVisible: false,
      // the hidden canvas keeps the underlying mode's editability: Read stays read-only
      editable: state.mode !== 'read',
      paneVisible: true,
      paneAutoFocus: true,
      formatting: false,
      find: false,
    }
  }
  return {
    canvasVisible: true,
    editable: state.mode !== 'read',
    paneVisible: state.mode === 'split',
    paneAutoFocus: false,
    formatting: state.mode !== 'read',
    find: true,
  }
}

/** Picking a mode closes the source view. */
export function selectMode(state: ViewState, mode: ViewMode): ViewState {
  return state.mode === mode && !state.source ? state : { mode, source: false }
}

/** The source view toggles on top of the current mode and leaves it untouched. */
export function toggleSourceView(state: ViewState): ViewState {
  return { ...state, source: !state.source }
}

/** What the pane needs when the layout changes: seed it, flush it, or nothing. */
export function paneTransition(prev: ViewState, next: ViewState): 'open' | 'close' | 'none' {
  const before = viewFlags(prev).paneVisible
  const after = viewFlags(next).paneVisible
  if (before === after) return 'none'
  return after ? 'open' : 'close'
}

/**
 * Mod+Alt+1/2/3 picks Rich/Split/Read. `code` is matched rather than `key`
 * because Alt rewrites the produced character on macOS (Alt+1 types '¡').
 */
export function viewModeForShortcut(event: {
  code: string
  altKey: boolean
  shiftKey: boolean
  commandKey: boolean
}): ViewMode | null {
  if (!event.altKey || !event.commandKey || event.shiftKey) return null
  const index = ['Digit1', 'Digit2', 'Digit3'].indexOf(event.code)
  return index >= 0 ? VIEW_MODES[index]! : null
}
