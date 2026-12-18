import { expect, test } from '@playwright/test'
import { openSource } from './helpers'

const WIDE_SEQUENCE_DOC = [
  '# Process Architecture',
  '',
  '```mermaid',
  'sequenceDiagram',
  '  participant User as User Shortcut',
  '  participant Launcher as SplashLauncher',
  '  participant Alloc as SlotAllocator',
  '  participant Stub as StubProcess',
  '  participant Boot as ProcessBootstrap',
  '  participant Native as NativeBridge',
  '  participant Target as TargetApp',
  '  User->>Launcher: launch()',
  '  Launcher->>Alloc: acquireSlot(pkg, userId)',
  '  Alloc->>Stub: callProvider(stubN)',
  '  Stub->>Native: ioctl(1001, binder)',
  '  Alloc->>Boot: bindApp(pkg, proc, userId)',
  '  Boot->>Native: initSandbox(rootDir)',
  '  Boot->>Target: Application.onCreate()',
  '  Boot-->>User: startActivity(Target)',
  '```',
  '',
  'Paragraph after diagram.',
  '',
].join('\n')

test.describe('diagram inline zoom and full-screen lightbox', () => {
  test('opens a wide Mermaid sequence diagram standalone, zooms, pans, toggles dark canvas, and supports inline zoom', async ({
    page,
  }) => {
    const errors: string[] = []
    page.on('pageerror', (err) => errors.push(err.message))

    await openSource(page, false, false, WIDE_SEQUENCE_DOC)

    const preview = page.locator('.md-diagram-preview').first()
    await expect(preview).toBeVisible({ timeout: 15000 })
    const inlineSvg = preview.locator('svg').first()
    await expect(inlineSvg).toBeVisible()

    // 1. Inline independent zoom right inside the document card
    await preview.hover()
    const zoomIn = page.locator('.md-diagram-zoom-in').first()
    const zoomValue = page.locator('.md-diagram-zoom-value').first()
    await expect(zoomValue).toHaveText('100%')
    const baseBox = await inlineSvg.boundingBox()
    expect(baseBox).not.toBeNull()

    await zoomIn.click()
    await zoomIn.click()
    await expect(zoomValue).toHaveText('150%')
    const zoomedBox = await inlineSvg.boundingBox()
    expect(zoomedBox!.width).toBeGreaterThan(baseBox!.width * 1.35)

    // Reset inline zoom back to 100%
    await zoomValue.click()
    await expect(zoomValue).toHaveText('100%')

    // 2. Switch to Read mode and single-click the diagram to open the standalone Lightbox
    await page.locator('.rb-view-opt').nth(2).click()
    await expect(page.locator('.editor-scroll.view-read')).toBeVisible()

    const inlineId = await inlineSvg.getAttribute('id')
    await preview.click()

    const dialog = page.locator('.md-diagview-mask[role="dialog"]')
    await expect(dialog).toBeVisible()
    const viewerSvg = dialog.locator('.md-diagview-svg svg')
    await expect(viewerSvg).toBeVisible()

    // Lightbox SVG must isolate its ID so marker/style references never collide with the document SVG
    const viewerId = await viewerSvg.getAttribute('id')
    expect(viewerId).toBeTruthy()
    expect(viewerId).not.toBe(inlineId)

    const viewerBox = await viewerSvg.boundingBox()
    expect(viewerBox!.width).toBeGreaterThan(300)
    expect(viewerBox!.height).toBeGreaterThan(150)

    // 3. Zoom via toolbar & wheel, verify ratio increases smoothly
    const readout = dialog.locator('.md-diagview-zoom')
    const initialPct = Number.parseInt((await readout.textContent()) ?? '0', 10)
    expect(initialPct).toBeGreaterThan(0)

    await dialog.locator('button[aria-label="Zoom in"]').click()
    const afterBtnPct = Number.parseInt((await readout.textContent()) ?? '0', 10)
    expect(afterBtnPct).toBeGreaterThan(initialPct)

    const card = dialog.locator('.md-diagview-card')
    const cardBox = (await card.boundingBox())!
    await page.mouse.move(cardBox.x + cardBox.width * 0.65, cardBox.y + cardBox.height * 0.4)
    await page.mouse.wheel(0, -180)
    const afterWheelPct = Number.parseInt((await readout.textContent()) ?? '0', 10)
    expect(afterWheelPct).toBeGreaterThan(afterBtnPct)

    // 4. Drag to pan and release outside the card — dialog must stay open and card must shift
    const beforePan = (await card.boundingBox())!
    await page.mouse.move(beforePan.x + beforePan.width / 2, beforePan.y + beforePan.height / 2)
    await page.mouse.down()
    await page.mouse.move(
      beforePan.x + beforePan.width / 2 + 90,
      beforePan.y + beforePan.height / 2 + 50,
      {
        steps: 5,
      },
    )
    await page.mouse.up()
    await expect(dialog).toBeVisible()
    const afterPan = (await card.boundingBox())!
    expect(afterPan.x - beforePan.x).toBeGreaterThan(50)
    expect(afterPan.y - beforePan.y).toBeGreaterThan(25)

    // 5. Fit width & 1:1 & dark canvas toggle
    await dialog.locator('button[aria-label="Fit width"]').click()
    const widthBox = (await card.boundingBox())!
    expect(widthBox.width).toBeGreaterThan(800)

    await page.keyboard.press('0')
    await expect(readout).toHaveText('100%')

    const darkBtn = dialog.locator('button[aria-pressed]')
    await darkBtn.click()
    await expect(dialog.locator('.md-diagview-card--dark')).toBeVisible()

    // 6. Double-click toggles zoom; Esc closes cleanly
    await card.dblclick()
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    expect(errors).toEqual([])
  })
})
