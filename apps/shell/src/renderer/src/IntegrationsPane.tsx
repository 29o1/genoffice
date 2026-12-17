import { mcpLaunch, type McpLaunch } from '@genoffice/cli/mcp-launch'
import { useCallback, useEffect, useState } from 'react'
import type { TFunc } from './locale'
import { McpServerSection } from './McpServerSection'
import type { IntegrationsStatus } from '../../shared/integrations-api'

// Settings -> Integrations: local CLI launcher + local MCP server configuration.

export { mcpLaunch, type McpLaunch }

const shellWord = (w: string) => (/\s/.test(w) ? `"${w}"` : w)

/** `-e` is variadic in `claude mcp add`, so it goes before `--transport`, never right before the name. */
export function mcpClaudeCommand(launch: McpLaunch): string {
  const env = Object.entries(launch.env ?? {}).map(([k, v]) => `-e ${k}=${v} `)
  const words = [launch.command, ...launch.args].map(shellWord).join(' ')
  return `claude mcp add ${env.join('')}--transport stdio genoffice -- ${words}`
}

export function mcpConfigJson(launch: McpLaunch): string {
  const json = JSON.stringify({ mcpServers: { genoffice: launch } }, null, 2)
  return json.replace(/"args": \[[^\]]*\]/, `"args": ${JSON.stringify(launch.args)}`)
}

const api = () => window.aiOfficeIntegrations

export function IntegrationsPane({ t }: { t: TFunc }) {
  const [status, setStatus] = useState<IntegrationsStatus | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    const s = await api()?.status()
    if (!s) return
    setStatus(s)
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const copy = (text: string, key: string) => {
    void api()?.copyText(text)
    setCopied(key)
    window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1500)
  }

  if (!status) {
    return (
      <>
        <h3 className="set-pane-title">{t('setSecIntegrations')}</h3>
        <div className="set-field-desc">{t('intgLoading')}</div>
      </>
    )
  }

  const launch = mcpLaunch(status.cli)
  const cliOnPath = status.cli.status === 'present' && !status.cli.pathHint
  const cliFix = status.cli.pathHint ?? status.cli.manual

  return (
    <>
      <h3 className="set-pane-title">{t('setSecIntegrations')}</h3>

      <section className="set-intg-part">
        <details className="set-intg-details set-intg-cli" open>
          <summary>{t('intgCliTitle')}</summary>
          <div className="set-field-desc set-intg-lead">
            {status.cli.ephemeral
              ? t('intgCliEphemeral')
              : cliOnPath
                ? t('intgCliReady', { v: status.cli.version, path: status.cli.location ?? '' })
                : t('intgCliNotOnPath', { v: status.cli.version })}
          </div>
          {!cliOnPath && cliFix && !status.cli.ephemeral && (
            <div className="set-intg-code">
              <code>{cliFix}</code>
              <button className="set-btn" onClick={() => copy(cliFix, 'manual')}>
                {copied === 'manual' ? t('intgCopied') : t('intgCopy')}
              </button>
            </div>
          )}
          <div className="set-field">
            <div className="set-field-text">
              <div className="set-field-stack">
                <div className="set-field-desc">{t('intgCliLauncher')}</div>
                <div className="set-field-value set-intg-path" data-tip={status.cli.launcherDir}>
                  {status.cli.launcherDir}
                </div>
              </div>
            </div>
            <div className="set-intg-actions">
              <button className="set-btn" onClick={() => copy(status.cli.launcherDir, 'path')}>
                {copied === 'path' ? t('intgCopied') : t('intgCopyPath')}
              </button>
            </div>
          </div>
        </details>
      </section>

      <section className="set-intg-part">
        <h4 className="set-pane-subtitle set-intg-step">{t('intgMcpPartTitle')}</h4>
        <div className="set-field-desc set-intg-lead">{t('intgMcpPartDesc')}</div>

        <div className="set-intg-mcp">
          <h5 className="set-intg-sub">
            <span className="set-intg-option-letter">A</span>
            {t('intgMcpStdioTitle')}
          </h5>
          <div className="set-field-desc set-intg-lead">{t('intgMcpStdioDesc')}</div>
          {status.cli.ephemeral ? (
            <div className="set-field-desc set-intg-lead">{t('intgCliEphemeral')}</div>
          ) : (
            <>
              <div className="set-intg-option">
                <div className="set-field-stack">
                  <div className="set-field-label">{t('intgMcpClaudeTitle')}</div>
                  <div className="set-field-desc">{t('intgMcpClaudeDesc')}</div>
                  <div className="set-intg-code">
                    <code>{mcpClaudeCommand(launch)}</code>
                    <button
                      className="set-btn"
                      onClick={() => copy(mcpClaudeCommand(launch), 'mcp-claude')}
                    >
                      {copied === 'mcp-claude' ? t('intgCopied') : t('intgCopy')}
                    </button>
                  </div>
                </div>
              </div>
              <div className="set-intg-option">
                <div className="set-field-stack">
                  <div className="set-field-label">{t('intgMcpOtherTitle')}</div>
                  <div className="set-field-desc">{t('intgMcpOtherDesc')}</div>
                  <div className="set-intg-code set-intg-code-block">
                    <code>{mcpConfigJson(launch)}</code>
                    <button
                      className="set-btn"
                      onClick={() => copy(mcpConfigJson(launch), 'mcp-json')}
                    >
                      {copied === 'mcp-json' ? t('intgCopied') : t('intgCopy')}
                    </button>
                  </div>
                </div>
              </div>
            </>
          )}
          <div className="set-field-desc set-intg-lead">{t('intgMcpNote')}</div>
        </div>

        <div className="set-intg-mcp-http">
          <h5 className="set-intg-sub">
            <span className="set-intg-option-letter">B</span>
            {t('intgMcpHttpTitle')}
          </h5>
          <div className="set-field-desc set-intg-lead">{t('intgMcpHttpDesc')}</div>
          <McpServerSection t={t} />
        </div>
      </section>
    </>
  )
}
