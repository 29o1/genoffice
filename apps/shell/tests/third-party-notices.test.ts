import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

interface LicenseTextModule {
  licenseText(name: string, dir: string): string | null
}

describe('third-party license aggregation', () => {
  it('includes the PDFium wrapper and binary redistribution terms', async () => {
    const root = join(__dirname, '../../..')
    const modulePath = pathToFileURL(join(root, 'tools/license-text.mjs')).href
    const { licenseText } = (await import(modulePath)) as LicenseTextModule
    const text = licenseText('@embedpdf/pdfium', join(root, 'node_modules/@embedpdf/pdfium'))

    expect(text).toContain('MIT License')
    expect(text).toContain('Copyright 2014 PDFium Authors')
    expect(text).toContain('Apache License')
  })

  it('still generates the full notice from a source checkout', () => {
    const root = join(__dirname, '../../..')
    execFileSync(process.execPath, [join(root, 'tools/gen-third-party-notices.mjs')], {
      cwd: root,
      stdio: 'pipe',
    })
    const text = readFileSync(join(root, 'apps/shell/build/THIRD-PARTY-NOTICES.txt'), 'utf8')
    expect(text).toContain('@embedpdf/pdfium')
    expect(text).toContain('Copyright 2014 PDFium Authors')
    expect(text).toContain('Apache License')
  })

  it('keeps the notice files out of the packaging pipeline', () => {
    const root = join(__dirname, '../../..')
    // packaged builds no longer bundle the notices, so no dist entrypoint may
    // spend time generating them or fail on a missing generator input
    for (const pkg of ['package.json', 'apps/shell/package.json']) {
      const { scripts } = JSON.parse(readFileSync(join(root, pkg), 'utf8')) as {
        scripts: Record<string, string>
      }
      for (const target of ['dist:mac', 'dist:win', 'dist:linux']) {
        expect(scripts[target], `${pkg} ${target}`).not.toContain('notices')
      }
    }
    const builder = readFileSync(join(root, 'apps/shell/electron-builder.cjs'), 'utf8')
    expect(builder).not.toContain('THIRD-PARTY-NOTICES.txt')
    expect(builder).not.toContain('LICENSES.chromium.html')
    // the Help menu offers the notice only when a local file exists (offline app)
    const main = readFileSync(join(root, 'apps/shell/src/main/index.ts'), 'utf8')
    expect(main).toMatch(/if \(!existsSync\(path\)\) return \[\]/)
    expect(main).not.toMatch(/openThirdPartyNotices\(\)/)
  })
})
