import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { spreadRows } from '../src/renderer/spread'
import { PAGE_GAP } from '../src/renderer/view-config'

const here = dirname(fileURLToPath(import.meta.url))
const appPath = join(here, '../src/renderer/App.tsx')
const appSource = readFileSync(appPath, 'utf8')

type RowTopsBuilder = (rowHeights: readonly number[], gap: number, scale: number) => number[]
type RowAtOffset = (rowTops: readonly number[], offset: number) => number

function loadHelpers(): { rowTopsFromHeights: RowTopsBuilder; rowIndexAtOffset: RowAtOffset } {
  const source = ts.createSourceFile(appPath, appSource, ts.ScriptTarget.Latest, true)
  const wanted = new Set(['rowTopsFromHeights', 'rowIndexAtOffset'])
  const exported: string[] = []
  for (const statement of source.statements) {
    if (!ts.isFunctionDeclaration(statement) || !statement.name) continue
    if (!wanted.has(statement.name.text)) continue
    const isExported = statement.modifiers?.some(
      (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
    )
    if (isExported) exported.push(statement.getText(source))
  }
  expect(exported).toHaveLength(wanted.size)
  const compiled = ts.transpileModule(exported.join('\n'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const scope: Record<string, unknown> = {}
  runInNewContext(`(function (exports) {\n${compiled}\n})(exports)`, { exports: scope })
  const rowTopsFromHeights = scope.rowTopsFromHeights as RowTopsBuilder
  const rowIndexAtOffset = scope.rowIndexAtOffset as RowAtOffset
  expect(typeof rowTopsFromHeights).toBe('function')
  expect(typeof rowIndexAtOffset).toBe('function')
  return { rowTopsFromHeights, rowIndexAtOffset }
}

const { rowTopsFromHeights, rowIndexAtOffset } = loadHelpers()

/** Original O(N) per-row offset calculation from App.tsx. */
function naiveRowTop(
  rowHeights: readonly number[],
  rowIdx: number,
  gap: number,
  scale: number,
): number {
  let y = gap
  for (let i = 0; i < rowIdx; i++) y += rowHeights[i]! * scale + gap
  return y
}

/** Original handleScroll scan, O(N^2) overall because it calls naiveRowTop per row. */
function naiveRowIndexAtOffset(
  rowHeights: readonly number[],
  offset: number,
  gap: number,
  scale: number,
): number {
  let rowIdx = 0
  for (let i = 0; i < rowHeights.length; i++) {
    if (naiveRowTop(rowHeights, i, gap, scale) <= offset) rowIdx = i
    else break
  }
  return rowIdx
}

const pageSize = (idx: number) => ({
  width: 612 + ((idx * 37) % 240),
  height: 792 + ((idx * 73) % 360) + (idx % 5) * 11,
})

/** Mixed page heights stacked into `rowCount` rows, in 1-up or 2-up spread layout. */
function rowHeightsFor(rowCount: number, spread: 1 | 2): number[] {
  const pages = Array.from({ length: rowCount * spread }, (_, idx) => pageSize(idx))
  const rows = spreadRows(
    pages.map((_, idx) => idx),
    spread,
  )
  return rows.map((row) => Math.max(...row.map((idx) => pages[idx]!.height)))
}

describe('PDF row scroll geometry', () => {
  it('matches naive rowTop for row 0, middle rows and the last row across 1-1,000 rows', () => {
    for (const spread of [1, 2] as const) {
      for (let rowCount = 1; rowCount <= 1000; rowCount++) {
        const heights = rowHeightsFor(rowCount, spread)
        const scale = rowCount % 2 === 0 ? 1.25 : 0.75
        const tops = rowTopsFromHeights(heights, PAGE_GAP, scale)
        expect(tops).toHaveLength(rowCount)
        for (const idx of [0, Math.floor(rowCount / 2), rowCount - 1]) {
          expect(tops[idx]).toBe(naiveRowTop(heights, idx, PAGE_GAP, scale))
        }
      }
    }
  })

  it('keeps the exact handleScroll threshold semantics including row boundaries', () => {
    const counts = [1, 2, 3, 5, 10, 25, 50, 100, 250, 500, 1000]
    for (const spread of [1, 2] as const) {
      for (const rowCount of counts) {
        const heights = rowHeightsFor(rowCount, spread)
        const scale = 1.4
        const tops = rowTopsFromHeights(heights, PAGE_GAP, scale)
        const firstTop = tops[0]!
        const lastTop = tops[rowCount - 1]!
        const anchors = [
          -100,
          0,
          firstTop - 0.001,
          firstTop,
          firstTop + 0.001,
          lastTop - 0.001,
          lastTop,
          lastTop + 0.001,
          lastTop + heights[rowCount - 1]! * scale + PAGE_GAP,
          lastTop + heights[rowCount - 1]! * scale + PAGE_GAP * 2 + 1000,
        ]
        const step = Math.max(1, Math.floor(rowCount / 10))
        for (let idx = 0; idx < rowCount; idx += step) {
          const top = tops[idx]!
          anchors.push(top - 0.001, top, top + 0.001)
        }
        for (const anchor of anchors) {
          expect(rowIndexAtOffset(tops, anchor)).toBe(
            naiveRowIndexAtOffset(heights, anchor, PAGE_GAP, scale),
          )
        }
      }
    }
  })

  it('handles an odd page count in 2-up spread mode with a trailing single-page row', () => {
    for (const pageCount of [7, 15, 31]) {
      const pages = Array.from({ length: pageCount }, (_, idx) => pageSize(idx))
      const rows = spreadRows(
        pages.map((_, idx) => idx),
        2,
      )
      expect(rows).toHaveLength(Math.ceil(pageCount / 2))
      expect(rows[rows.length - 1]).toHaveLength(1)
      const heights = rows.map((row) => Math.max(...row.map((idx) => pages[idx]!.height)))
      const scale = 1.25
      const tops = rowTopsFromHeights(heights, PAGE_GAP, scale)
      expect(tops).toHaveLength(rows.length)
      for (let idx = 0; idx < rows.length; idx++) {
        expect(tops[idx]).toBe(naiveRowTop(heights, idx, PAGE_GAP, scale))
      }
      const lastRow = rows.length - 1
      const lastTop = tops[lastRow]!
      const anchors = [
        -100,
        0,
        ...tops.flatMap((top) => [top - 0.001, top, top + 0.001]),
        lastTop + heights[lastRow]! * scale + PAGE_GAP,
        lastTop + heights[lastRow]! * scale + PAGE_GAP * 2 + 1000,
      ]
      for (const anchor of anchors) {
        expect(rowIndexAtOffset(tops, anchor)).toBe(
          naiveRowIndexAtOffset(heights, anchor, PAGE_GAP, scale),
        )
      }
    }
  })

  it('wires the memoized cumulative tops into rowTop and handleScroll', () => {
    expect(appSource).toMatch(
      /const rowTops = useMemo\(\s*\(\) => rowTopsFromHeights\(rowHeights, PAGE_GAP, scale\),\s*\[rowHeights, scale\],?\s*\)/,
    )
    expect(appSource).toContain('const rowIdx = rowIndexAtOffset(rowTops, anchor)')
  })
})
