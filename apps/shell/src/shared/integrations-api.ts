import type { InstallOutcome } from '@genoffice/cli/install'

export interface CliStatus extends InstallOutcome {
  /** directory holding the genoffice launcher (what `~/.genoffice/launcher` points at) */
  launcherDir: string
  /** app runs from a dmg / AppImage mount: the launcher path will not survive a restart */
  ephemeral: boolean
  /** version of the bundled command line */
  version: string
}

export interface IntegrationsStatus {
  cli: CliStatus
}

export interface IntegrationsApi {
  /** probe the CLI link (no writes) */
  status(): Promise<IntegrationsStatus>
  /** put text on the clipboard (paths, the manual PATH command) */
  copyText(text: string): Promise<void>
}

export const INTEGRATIONS_CHANNELS = {
  status: 'integrations:status',
  copyText: 'integrations:copy-text',
} as const
