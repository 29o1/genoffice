declare module '*.md?raw' {
  const content: string
  export default content
}

import type { DesktopApi } from '../shared/desktop-api'

declare global {
  interface Window {
    readonly desktopApi: DesktopApi
    /** the frame's spell engine, bridged from webFrame in the preload */
    readonly nativeSpell?: {
      readonly isWordMisspelled: (word: string) => boolean
      readonly getWordSuggestions: (word: string) => string[]
    }
  }
}

export {}
