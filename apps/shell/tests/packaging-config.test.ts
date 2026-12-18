import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const shellRoot = resolve(import.meta.dirname, '..')

// ELF e_machine values the linux packaging guard reads out of the sidecar.
const ELF_X86_64 = 0x3e
const ELF_AARCH64 = 0xb7

const MODULES = ['docs', 'sheets', 'slides', 'pdf', 'markdown', 'html', 'whiteboard']

interface Spawn {
  file: string
  args: string[]
}

interface ExtraResource {
  from: string
  to: string
  filter?: string[]
}

interface PackContext {
  electronPlatformName: string
  appOutDir?: string
  packager?: { appInfo: { productFilename: string } }
}

interface ArtifactEvent {
  file: string
  target?: { signDmg?: (file: string) => Promise<void> } | null
  updateInfo?: Record<string, unknown> | null
}

interface Config {
  beforePack: (context: PackContext) => Promise<void>
  afterPack: (context: PackContext) => Promise<void>
  artifactBuildCompleted: (event: ArtifactEvent) => Promise<void>
  extraResources: ExtraResource[]
  fileAssociations: Array<{ ext: string }>
  dmg: { format?: string; sign?: boolean }
  linux?: { target?: Array<{ target: string; arch: string[] }> }
}

/** A 20-byte ELF header (e_ident + e_machine) for the given architecture. */
function elfHeader(machine: number): Buffer {
  const header = Buffer.alloc(20)
  header.write('\x7fELF', 0, 'latin1')
  header.writeUInt16LE(machine, 18)
  return header
}

/**
 * Loads the real packaging config in a sandbox. Every child process is
 * recorded and answered by `spawn` (default: succeed with no output), and the
 * linux sidecar is faked unless `realFs` hands the hooks the real file system.
 */
function loadConfig(
  opts: {
    /** e_machine the fake linux sidecar reports (defaults to x86_64). */
    sidecarMachine?: number
    /** Extra env for the packaged config, e.g. GENOFFICE_LINUX_ARM64=1. */
    env?: Record<string, string>
    /** Whether the fake linux sidecar exists at all (false → missing source). */
    sidecarExists?: boolean
    /** Use the real fs (hooks that work on a temp tree). */
    realFs?: boolean
    spawn?: (call: Spawn) => void
  } = {},
): { config: Config; spawns: Spawn[] } {
  const spawns: Spawn[] = []
  const configModule = { exports: {} as Record<string, unknown> }
  const sandboxRequire = Object.assign(
    (id: string) => {
      if (id === 'node:child_process') {
        return {
          execFileSync: (file: string, args: string[]) => {
            const call = { file, args }
            spawns.push(call)
            opts.spawn?.(call)
            return Buffer.from('')
          },
        }
      }
      if (id === 'node:fs' && !opts.realFs) {
        return {
          ...require(id),
          existsSync: (path: string) =>
            String(path).endsWith('xlsx-sidecar') ? opts.sidecarExists !== false : true,
          // The linux packaging guard reads the sidecar's ELF header to learn
          // its architecture: serve the header of the requested one.
          openSync: () => 42,
          readSync: (_fd: number, buffer: Buffer, offset: number, length: number) => {
            const header = elfHeader(opts.sidecarMachine ?? ELF_X86_64)
            const count = Math.min(length, header.length)
            header.copy(buffer, offset, 0, count)
            return count
          },
          closeSync: () => undefined,
        }
      }
      return require(id)
    },
    { resolve: require.resolve },
  )
  runInNewContext(readFileSync(resolve(shellRoot, 'electron-builder.cjs'), 'utf8'), {
    module: configModule,
    __dirname: shellRoot,
    process: {
      platform: 'linux',
      arch: 'x64',
      env: { ...opts.env },
      execPath: '/usr/bin/node',
    },
    require: sandboxRequire,
  })
  return { config: configModule.exports as unknown as Config, spawns }
}

const tempDirs: string[] = []
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'genoffice-packaging-'))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

describe('packaged resources', () => {
  it('ships no command line, rhwp engine or bundled notice files', () => {
    const { config } = loadConfig()
    const targets = config.extraResources.map((entry) => entry.to)
    expect(targets.filter((to) => to.startsWith('cli/'))).toEqual([])
    expect(targets).not.toContain('wasm/rhwp_bg.wasm')
    expect(targets).not.toContain('THIRD-PARTY-NOTICES.txt')
    expect(targets).not.toContain('LICENSES.chromium.html')
    expect(config.extraResources.some((entry) => entry.from.includes('packages/cli'))).toBe(false)
    // the PDF engines the bundled main resolves under Resources/wasm stay
    expect(targets).toContain('wasm/pdfium.wasm')
    expect(targets).toContain('wasm/hb-subset.wasm')
  })

  it('copies only the preload and renderer trees of every module', () => {
    const { config } = loadConfig()
    for (const name of MODULES) {
      const entry = config.extraResources.find((e) => e.to === `modules/${name}`)
      expect(entry, `modules/${name} missing`).toBeTruthy()
      expect(entry!.from).toBe(`../${name}/out`)
      expect(entry!.filter).toEqual(['**/*', '!main/**'])
    }
  })

  it('drops the binary .hwp association and keeps the XML word formats', () => {
    const { config } = loadConfig()
    const exts = config.fileAssociations.map((entry) => entry.ext)
    expect(exts).not.toContain('hwp')
    for (const ext of ['docx', 'doc', 'dot', 'odt', 'ott', 'hwpx']) expect(exts).toContain(ext)
  })

  it('packs without rebuilding a CLI bundle or generating notices', async () => {
    const { config, spawns } = loadConfig()
    await config.beforePack({ electronPlatformName: 'linux' })
    expect(spawns).toEqual([])
  })

  it('passes the electron-builder configuration schema', () => {
    const { config } = loadConfig()
    const { validateSchema } = require('app-builder-lib/out/util/config/schemaValidator') as {
      validateSchema: (schema: unknown, data: unknown, options: { name: string }) => void
    }
    const scheme = require('app-builder-lib/scheme.json') as unknown
    expect(() => validateSchema(scheme, config, { name: 'electron-builder' })).not.toThrow()
    // the reason the dmg is built as UDRO and converted in a hook
    expect(config.dmg).toEqual({ format: 'UDRO', sign: true })
    expect(() =>
      validateSchema(scheme, { ...config, dmg: { format: 'ULMO' } }, { name: 'electron-builder' }),
    ).toThrow(/dmg\.format/)
  })
})

describe('Chromium locale trim (afterPack)', () => {
  const MAC_RESOURCES =
    'GenOffice.app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources'

  function macTree(lproj: string[]): { appOutDir: string; resources: string } {
    const appOutDir = tempDir()
    const resources = join(appOutDir, MAC_RESOURCES)
    for (const name of lproj) {
      mkdirSync(join(resources, name), { recursive: true })
      writeFileSync(join(resources, name, 'locale.pak'), name)
    }
    for (const file of ['resources.pak', 'icudtl.dat']) writeFileSync(join(resources, file), file)
    mkdirSync(join(resources, 'MainMenu.nib'))
    return { appOutDir, resources }
  }

  const macContext = (appOutDir: string): PackContext => ({
    electronPlatformName: 'darwin',
    appOutDir,
    packager: { appInfo: { productFilename: 'GenOffice' } },
  })

  it('keeps only the English and Chinese .lproj directories on macOS', async () => {
    const { appOutDir, resources } = macTree([
      'en.lproj',
      'en_FEMININE.lproj',
      'en_GB.lproj',
      'en_GB_NEUTER.lproj',
      'zh_CN.lproj',
      'zh_CN_MASCULINE.lproj',
      'zh_TW.lproj',
      'fr.lproj',
      'fr_FEMININE.lproj',
      'ja.lproj',
      'es_419.lproj',
      'pt_BR_NEUTER.lproj',
    ])
    const { config } = loadConfig({ realFs: true })
    await config.afterPack(macContext(appOutDir))
    expect(readdirSync(resources).sort()).toEqual([
      'MainMenu.nib',
      'en.lproj',
      'en_FEMININE.lproj',
      'en_GB.lproj',
      'en_GB_NEUTER.lproj',
      'icudtl.dat',
      'resources.pak',
      'zh_CN.lproj',
      'zh_CN_MASCULINE.lproj',
      'zh_TW.lproj',
    ])
  })

  it('keeps only the English and Chinese locale packs on Windows and Linux', async () => {
    for (const platform of ['linux', 'win32']) {
      const appOutDir = tempDir()
      const locales = join(appOutDir, 'locales')
      mkdirSync(locales)
      const packs = ['en-US.pak', 'en-GB.pak', 'zh-CN.pak', 'zh-TW.pak', 'de.pak', 'fr.pak']
      for (const pack of [...packs, 'en-US_FEMININE.pak', 'ja_NEUTER.pak']) {
        writeFileSync(join(locales, pack), pack)
      }
      const { config } = loadConfig({ realFs: true })
      await config.afterPack({ electronPlatformName: platform, appOutDir })
      expect(readdirSync(locales).sort()).toEqual([
        'en-GB.pak',
        'en-US.pak',
        'en-US_FEMININE.pak',
        'zh-CN.pak',
        'zh-TW.pak',
      ])
    }
  })

  it('refuses to trim when the fallback locale is missing', async () => {
    const { appOutDir, resources } = macTree(['fr.lproj', 'zh_CN.lproj'])
    const { config } = loadConfig({ realFs: true })
    await expect(config.afterPack(macContext(appOutDir))).rejects.toThrow(/fallback locale en/)
    expect(existsSync(join(resources, 'fr.lproj'))).toBe(true)
  })

  it('fails loudly when the Electron layout is not where it is expected', async () => {
    const { config } = loadConfig({ realFs: true })
    await expect(
      config.afterPack({ electronPlatformName: 'linux', appOutDir: tempDir() }),
    ).rejects.toThrow(/locale directory missing/)
  })
})

describe('LZMA dmg conversion (artifactBuildCompleted)', () => {
  /** Fakes hdiutil (writes `converted` to the -o path) and codesign (per `signed`). */
  function fakeTools(signed: () => boolean) {
    return (call: Spawn) => {
      if (call.file === 'hdiutil') {
        writeFileSync(call.args[call.args.indexOf('-o') + 1], 'converted')
      } else if (call.file === 'codesign' && !signed()) {
        throw new Error('code object is not signed at all')
      }
    }
  }

  it('leaves every other artifact alone', async () => {
    const { config, spawns } = loadConfig({ realFs: true })
    for (const file of ['GenOffice-1.0.0-arm64-mac.zip', 'GenOffice-1.0.0-arm64.dmg.blockmap']) {
      await config.artifactBuildCompleted({ file })
    }
    expect(spawns).toEqual([])
  })

  it('replaces the built image with an LZMA (ULMO) conversion', async () => {
    const file = join(tempDir(), 'GenOffice-1.0.0-arm64.dmg')
    writeFileSync(file, 'udro')
    const { config, spawns } = loadConfig({ realFs: true, spawn: fakeTools(() => false) })
    await config.artifactBuildCompleted({ file, updateInfo: null })
    expect(readFileSync(file, 'utf8')).toBe('converted')
    const convert = spawns.find((call) => call.file === 'hdiutil')
    expect(convert?.args.slice(0, 4)).toEqual(['convert', file, '-format', 'ULMO'])
    expect(readdirSync(join(file, '..'))).toEqual(['GenOffice-1.0.0-arm64.dmg'])
  })

  it('re-signs a signed image after converting it', async () => {
    const file = join(tempDir(), 'GenOffice.dmg')
    writeFileSync(file, 'udro')
    let signed = true
    const signedFiles: string[] = []
    const target = {
      signDmg: async (path: string) => {
        signedFiles.push(path)
        signed = true
      },
    }
    const { config } = loadConfig({
      realFs: true,
      spawn: (call) => {
        fakeTools(() => signed)(call)
        // the conversion writes a fresh, unsigned image
        if (call.file === 'hdiutil') signed = false
      },
    })
    await config.artifactBuildCompleted({ file, target })
    expect(signedFiles).toEqual([file])
  })

  it('fails instead of shipping an unsigned image when re-signing is impossible', async () => {
    const file = join(tempDir(), 'GenOffice.dmg')
    writeFileSync(file, 'udro')
    let signed = true
    const { config } = loadConfig({
      realFs: true,
      spawn: (call) => {
        fakeTools(() => signed)(call)
        if (call.file === 'hdiutil') signed = false
      },
    })
    await expect(config.artifactBuildCompleted({ file, target: null })).rejects.toThrow(
      /signature lost/,
    )
  })

  it('refreshes the update-feed hash and blockmap of the converted image', async () => {
    const file = join(tempDir(), 'GenOffice.dmg')
    writeFileSync(file, 'udro')
    const updateInfo: Record<string, unknown> = { sha512: 'stale', size: 4 }
    const { config } = loadConfig({ realFs: true, spawn: fakeTools(() => false) })
    await config.artifactBuildCompleted({ file, updateInfo })
    expect(updateInfo.sha512).toBe(createHash('sha512').update('converted').digest('base64'))
    expect(updateInfo.size).toBe('converted'.length)
    expect(existsSync(`${file}.blockmap`)).toBe(true)
  })
})

describe('linux sidecar architecture guard', () => {
  it('packages an x86_64 sidecar into the x64 linux targets', async () => {
    const { config } = loadConfig({ sidecarMachine: ELF_X86_64 })
    await config.beforePack({ electronPlatformName: 'linux' })
    const targets = config.linux?.target ?? []
    expect(targets.length).toBeGreaterThan(0)
    expect(targets.every((entry) => entry.arch[0] === 'x64')).toBe(true)
  })

  it('packages an aarch64 sidecar into the arm64 linux targets', async () => {
    const { config } = loadConfig({
      sidecarMachine: ELF_AARCH64,
      env: { GENOFFICE_LINUX_ARM64: '1' },
    })
    await config.beforePack({ electronPlatformName: 'linux' })
    const targets = config.linux?.target ?? []
    expect(targets.length).toBeGreaterThan(0)
    expect(targets.every((entry) => entry.arch[0] === 'arm64')).toBe(true)
  })

  it('refuses an aarch64 sidecar in an x64 package', async () => {
    const { config } = loadConfig({ sidecarMachine: ELF_AARCH64 })
    await expect(config.beforePack({ electronPlatformName: 'linux' })).rejects.toThrow(
      /linux sidecar is aarch64 but this package ships x86_64/,
    )
  })

  it('refuses an x86_64 sidecar in an arm64 package', async () => {
    const { config } = loadConfig({
      sidecarMachine: ELF_X86_64,
      env: { GENOFFICE_LINUX_ARM64: '1' },
    })
    await expect(config.beforePack({ electronPlatformName: 'linux' })).rejects.toThrow(
      /linux sidecar is x86_64 but this package ships aarch64/,
    )
  })

  it('names the x64 sidecar candidates when the x64 source is missing', async () => {
    const { config } = loadConfig({ sidecarExists: false })
    const message = await config.beforePack({ electronPlatformName: 'linux' }).then(
      () => '',
      (err: unknown) => (err as Error).message,
    )
    expect(message).toContain('x86_64-unknown-linux-gnu')
    expect(message).not.toContain('aarch64-unknown-linux-gnu')
  })

  it('names the arm64 sidecar candidates when the arm64 source is missing', async () => {
    const { config } = loadConfig({
      sidecarExists: false,
      env: { GENOFFICE_LINUX_ARM64: '1' },
    })
    const message = await config.beforePack({ electronPlatformName: 'linux' }).then(
      () => '',
      (err: unknown) => (err as Error).message,
    )
    expect(message).toContain('aarch64-unknown-linux-gnu')
    expect(message).not.toContain('x86_64-unknown-linux-gnu')
  })
})
