import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, clipboard, ipcMain } from 'electron'
import { inspectCliLink } from '@genoffice/cli/install'
import { isEphemeralInstall } from './cli-link'
import { INTEGRATIONS_CHANNELS, type IntegrationsStatus } from '../shared/integrations-api'

export interface IntegrationsDeps {
  /** directory holding genoffice / genoffice.cmd */
  cliDir: string
  /** packages/cli/package.json (its version is the CLI version) */
  cliPackageJson: string
}

/** Settings -> Integrations: probe CLI link & copy config snippets. */
export function registerIntegrationsIpc(deps: IntegrationsDeps): void {
  ipcMain.handle(INTEGRATIONS_CHANNELS.status, (): IntegrationsStatus => {
    const launcher = join(deps.cliDir, process.platform === 'win32' ? 'genoffice.cmd' : 'genoffice')
    return {
      cli: {
        ...inspectCliLink({ launcher }),
        launcherDir: deps.cliDir,
        ephemeral: app.isPackaged && isEphemeralInstall(process.resourcesPath, process.env),
        version: cliVersion(deps.cliPackageJson),
      },
    }
  })

  ipcMain.handle(INTEGRATIONS_CHANNELS.copyText, (_e, text: string): void => {
    if (typeof text === 'string') clipboard.writeText(text)
  })
}

function cliVersion(packageJson: string): string {
  try {
    return String(JSON.parse(readFileSync(packageJson, 'utf-8')).version ?? '')
  } catch {
    return ''
  }
}
