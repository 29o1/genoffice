import { spawnSync } from 'node:child_process'
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const BUILD = join(__dirname, '..', 'build')

/** The scripts hardcode the package paths; a copy with the two roots swapped runs against a temp tree. */
function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'genoffice-postinst-'))
  const opt = join(root, 'opt', 'GenOffice')
  const bin = join(root, 'usr', 'bin')
  mkdirSync(join(opt, 'resources'), { recursive: true })
  mkdirSync(bin, { recursive: true })
  const script = (name: string) => {
    const file = join(root, name)
    const body = readFileSync(join(BUILD, name), 'utf-8')
      .replaceAll('/opt/GenOffice', opt)
      .replaceAll('/usr/bin/', `${bin}/`)
    writeFileSync(file, body)
    return (arg = '') => {
      const r = spawnSync('sh', [file, arg], { encoding: 'utf-8' })
      return { code: r.status, stderr: r.stderr }
    }
  }
  return {
    // where packages that still shipped the command line pointed the link
    legacyLauncher: join(opt, 'resources', 'cli', 'genoffice'),
    root,
    link: join(bin, 'genoffice'),
    install: script('linux-after-install.sh'),
    remove: script('linux-after-remove.sh'),
    cleanup: () => rmSync(root, { recursive: true, force: true }),
  }
}

describe.skipIf(process.platform === 'win32')(
  'linux legacy cli link cleanup (genoffice#893)',
  () => {
    it('creates no command-line link on a fresh install', () => {
      const t = makeRoot()
      expect(t.install()).toEqual({ code: 0, stderr: '' })
      expect(existsSync(t.link)).toBe(false)
      expect(lstatSync(join(t.link, '..')).isDirectory()).toBe(true)
      t.cleanup()
    })

    it('drops the dangling link an upgraded package left behind', () => {
      const t = makeRoot()
      symlinkSync(t.legacyLauncher, t.link)
      expect(t.install()).toEqual({ code: 0, stderr: '' })
      expect(lstatSync(t.link, { throwIfNoEntry: false })).toBeUndefined()
      t.cleanup()
    })

    it('leaves a foreign command or symlink alone', () => {
      const t = makeRoot()
      writeFileSync(t.link, '#!/bin/sh\necho other\n')
      expect(t.install()).toEqual({ code: 0, stderr: '' })
      expect(readFileSync(t.link, 'utf-8')).toContain('other')
      expect(t.remove('remove').code).toBe(0)
      expect(existsSync(t.link)).toBe(true)

      rmSync(t.link)
      const vendor = join(t.root, 'vendor', 'cli', 'genoffice')
      mkdirSync(join(vendor, '..'), { recursive: true })
      writeFileSync(vendor, '#!/bin/sh\n')
      symlinkSync(vendor, t.link)
      expect(t.install().code).toBe(0)
      expect(readlinkSync(t.link)).toBe(vendor)
      expect(t.remove('remove').code).toBe(0)
      expect(readlinkSync(t.link)).toBe(vendor)
      t.cleanup()
    })

    it('removes a leftover link of ours only on a real uninstall', () => {
      const t = makeRoot()
      symlinkSync(t.legacyLauncher, t.link)
      expect(t.remove('1').code).toBe(0)
      expect(readlinkSync(t.link)).toBe(t.legacyLauncher)
      expect(t.remove('upgrade').code).toBe(0)
      expect(readlinkSync(t.link)).toBe(t.legacyLauncher)
      expect(t.remove('0').code).toBe(0)
      expect(lstatSync(t.link, { throwIfNoEntry: false })).toBeUndefined()
      t.cleanup()
    })
  },
)
