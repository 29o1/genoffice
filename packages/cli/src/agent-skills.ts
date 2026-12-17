import { statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Coding-agent metadata and config-directory detection shared by `genoffice mcp`
 * and Settings -> Integrations. Pure functions over an injected home / env so
 * detection stays unit-testable without touching the real dotfolders.
 */

export type AgentId =
  | 'claude-code'
  | 'agents'
  | 'codex'
  | 'cursor'
  | 'gemini'
  | 'windsurf'
  | 'openclaw'
  | 'copilot'
  | 'opencode'
  | 'dsh'

interface AgentDef {
  id: AgentId
  label: string
  /** the folder whose presence means the tool is installed */
  probe: (env: NodeJS.ProcessEnv, home: string) => string
}

const AGENTS: readonly AgentDef[] = [
  {
    id: 'claude-code',
    label: 'Claude Code',
    probe: (env, home) => env.CLAUDE_CONFIG_DIR || join(home, '.claude'),
  },
  {
    id: 'agents',
    label: '.agents',
    probe: (env, home) =>
      [
        join(home, '.agents'),
        env.CODEX_HOME || join(home, '.codex'),
        join(home, '.cursor'),
        join(home, '.gemini'),
        join(home, '.copilot'),
        join(home, '.dsh'),
        join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode'),
      ].find(isDir) ?? join(home, '.agents'),
  },
  {
    id: 'windsurf',
    label: 'Windsurf',
    probe: (_env, home) => join(home, '.codeium', 'windsurf'),
  },
  {
    id: 'openclaw',
    label: 'OpenClaw',
    probe: (_env, home) => join(home, '.openclaw'),
  },
  {
    id: 'codex',
    label: 'Codex',
    probe: (env, home) => env.CODEX_HOME || join(home, '.codex'),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    probe: (_env, home) => join(home, '.cursor'),
  },
  {
    id: 'gemini',
    label: 'Gemini CLI',
    probe: (_env, home) => join(home, '.gemini'),
  },
  {
    id: 'copilot',
    label: 'GitHub Copilot',
    probe: (_env, home) => join(home, '.copilot'),
  },
  {
    id: 'opencode',
    label: 'OpenCode',
    probe: (env, home) => join(env.XDG_CONFIG_HOME || join(home, '.config'), 'opencode'),
  },
  {
    // DSH_HOME (default ~/.dsh): allows `agentConfigDir('dsh')` to locate the
    // dotfolder so `genoffice mcp` can write its Cordis patch.
    id: 'dsh',
    label: 'DeepSeek Harness (dsh)',
    probe: (env, home) => env.DSH_HOME || join(home, '.dsh'),
  },
]

/** The dotfolder probed for `id` (env overrides applied): where the agent keeps its own config files. */
export function agentConfigDir(
  id: AgentId,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): string | null {
  const a = AGENTS.find((x) => x.id === id)
  return a ? a.probe(env, home) : null
}

/** The product name for any id in the agent table. */
export function agentLabel(id: AgentId): string {
  return AGENTS.find((x) => x.id === id)?.label ?? id
}

/** Whether the dotfolder probed for `id` exists on disk. */
export function agentPresent(
  id: AgentId,
  env: NodeJS.ProcessEnv = process.env,
  home = homedir(),
): boolean {
  const a = AGENTS.find((x) => x.id === id)
  return a ? isDir(a.probe(env, home)) : false
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}
