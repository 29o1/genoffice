import { deriveAutoFileName, derivePageTitleName } from './document/auto-name'

export function localFileName(source: string, promptName: string | null): string {
  return derivePageTitleName(source) || promptName || deriveAutoFileName(source)
}
