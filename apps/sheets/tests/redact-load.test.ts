/**
 * The load side of the passive `xl/gxRedactions.json` round-trip: reading the
 * part at open, or, when that part is gone, the copy of the same marks in the
 * workbook's defined names.
 *
 * The load has to tell three cases apart:
 *
 * - **absent**: a workbook that carries no marks. The common case.
 * - **ok**: the marks, read from the part or recovered from the mirror.
 * - **unreadable**: the record exists and this version cannot make sense of it.
 *
 * An unreadable record must never be reported as "no marks", otherwise the next
 * save would silently drop marks the file still carries. The defined-name
 * fallback exists so that a file which has been through another spreadsheet
 * program lands on `ok` rather than `unreadable`.
 */
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { readWorkbookRedactionPart } from '../src/main/workbook-redactions'
import type { ArchiveClient } from '@genoffice/xlsx-gateway/gateway/xlsx-package-io'
import {
  REDACTION_PART_PATH,
  applyRedactionNameMirror,
  type SheetRedactionState,
} from '@genoffice/xlsx-gateway/gateway/xlsx-redaction'
import { workbookRedactionsResultSchema } from '../src/shared/desktop-api'

const SHEET_ORDER = ['Customers', 'Orders']

const MARK = { startRow: 1, endRow: 1, startColumn: 1, endColumn: 1, label: 'client phone' }
const STATES: SheetRedactionState[] = [{ sheetName: 'Customers', marks: [MARK] }]

const PART = JSON.stringify({ version: 1, sheets: [{ name: 'Customers', marks: [MARK] }] })

const WORKBOOK_XML =
  '<workbook xmlns:r="urn:r"><sheets>' +
  '<sheet name="Customers" sheetId="1" r:id="rId1"/>' +
  '<sheet name="Orders" sheetId="2" r:id="rId2"/>' +
  '</sheets></workbook>'

/** A workbook that has been saved with the marks mirrored into its defined names. */
const MIRRORED = applyRedactionNameMirror(WORKBOOK_XML, STATES, SHEET_ORDER)

/** The same thing after a reader rebuilt the package and dropped the part. */
const CLEAN_WORKBOOK_XML = MIRRORED

/**
 * An archive client that answers from a fixed list of entry names.
 *
 * `readArchiveEntryText` reads the extracted file off disk, so the texts are
 * written to a real temp dir rather than returned inline.
 */
function client(entries: readonly string[], texts: Record<string, string> = {}): ArchiveClient {
  const dir = mkdtempSync(join(tmpdir(), 'redaction-load-'))
  return {
    archiveManifest: () => Promise.resolve({ entries: entries.map((name) => ({ name })) }),
    readEntries: ({ entries: wanted }: { entries: readonly string[] }) => {
      const name = wanted[0]
      const text = name === undefined ? undefined : texts[name]
      if (name === undefined || text === undefined) {
        return Promise.reject(new Error(`Workbook is missing ${name ?? ''}.`))
      }
      const extracted = join(dir, name.replace(/[\\/]/g, '_'))
      writeFileSync(extracted, text)
      return Promise.resolve({ entries: [{ name, path: extracted }] })
    },
    scanEntries: () => Promise.resolve({ matches: [] }),
    saveArchive: () => Promise.resolve({ beforeEntries: [], afterEntries: [] }),
  } as unknown as ArchiveClient
}

/** A snapshot of an ordinary workbook: workbook.xml, and no redaction part. */
function cleanSnapshot(workbookXml = WORKBOOK_XML): ArchiveClient {
  return client(['[Content_Types].xml', 'xl/workbook.xml'], { 'xl/workbook.xml': workbookXml })
}

/**
 * The hop the answer really makes: main hands its `RedactionPartRead` to the
 * IPC schema, which is the shape the renderer is typed against. Running every
 * recovery through it keeps the schema honest — a `source` the schema does not
 * declare would throw here rather than in a user's session.
 */
const overIpc = workbookRedactionsResultSchema.parse

describe('reading the redaction part out of a session snapshot', () => {
  it('reports a workbook with no part and no mirror as absent', async () => {
    // The distinction is the whole contract: absent means "this file withholds
    // nothing", which is true, and is not the same claim as "we could not tell".
    const result = await readWorkbookRedactionPart(cleanSnapshot(), '/snap.xlsx')
    expect(result).toEqual({ status: 'absent' })
  })

  it('parses the marks when the part is there', async () => {
    const result = await readWorkbookRedactionPart(
      client([REDACTION_PART_PATH, 'xl/workbook.xml'], {
        [REDACTION_PART_PATH]: PART,
        'xl/workbook.xml': MIRRORED,
      }),
      '/snap.xlsx',
    )
    expect(result).toEqual({ status: 'ok', states: STATES, source: 'part' })
  })

  it('refuses a corrupt part when there is nothing to fall back on', async () => {
    // Version 2 is a part this build does not understand. Returning `ok` with
    // zero states here is the leak: the model would read the marked cell.
    const future = JSON.stringify({ version: 2, sheets: [{ name: 'Customers', marks: [MARK] }] })
    const result = await readWorkbookRedactionPart(
      client([REDACTION_PART_PATH, 'xl/workbook.xml'], {
        [REDACTION_PART_PATH]: future,
        'xl/workbook.xml': WORKBOOK_XML,
      }),
      '/snap.xlsx',
    )
    expect(result.status).toBe('unreadable')
    if (result.status !== 'unreadable') throw new Error('expected an unreadable result')
    expect(result.error).toContain('version')
    // The marks are in the part; nothing may report them as absent.
    expect(JSON.stringify(result)).not.toContain('absent')
  })

  it('refuses a part that is not JSON at all, with no mirror either', async () => {
    const result = await readWorkbookRedactionPart(
      client([REDACTION_PART_PATH, 'xl/workbook.xml'], {
        [REDACTION_PART_PATH]: '{ not json',
        'xl/workbook.xml': WORKBOOK_XML,
      }),
      '/snap.xlsx',
    )
    expect(result.status).toBe('unreadable')
  })

  it('refuses rather than guessing when the part cannot be read back', async () => {
    // The manifest says it exists, so "missing" cannot be the answer — and a
    // read that failed is not evidence that nothing is withheld.
    const result = await readWorkbookRedactionPart(client([REDACTION_PART_PATH]), '/snap.xlsx')
    expect(result.status).toBe('unreadable')
  })
})

describe('when the part is gone — the LibreOffice case', () => {
  it('rebuilds the marks from the defined names', async () => {
    // `soffice --convert-to xlsx` rebuilds the package and drops the part, its
    // relationship, and its content-type override. workbook.xml is the one file
    // it keeps, so it is the one place the marks can still be found.
    const result = await readWorkbookRedactionPart(cleanSnapshot(CLEAN_WORKBOOK_XML), '/snap.xlsx')
    expect(result).toEqual({ status: 'ok', states: STATES, source: 'mirror' })
  })

  it('hands the recovered marks over IPC unchanged', async () => {
    // The answer crosses the IPC schema on its way to the renderer; a `source`
    // the schema does not declare would throw here rather than in a session.
    const result = await readWorkbookRedactionPart(cleanSnapshot(CLEAN_WORKBOOK_XML), '/snap.xlsx')
    expect(overIpc(result)).toEqual(result)
  })

  it('still reports unreadable when the mirrored names cannot be read', async () => {
    // A mirror is a record of the marks too. Damaging it must not turn into
    // "no marks", or the next save would drop them.
    const damaged = MIRRORED.replace('{""v"":1', '{""v"":2')
    const result = await readWorkbookRedactionPart(cleanSnapshot(damaged), '/snap.xlsx')
    expect(result.status).toBe('unreadable')
  })

  it('prefers the part whenever it can be read', async () => {
    // Both copies hold the same marks, but the part is the record: if the
    // mirror has fallen behind, the part is the newer of the two.
    const stale = applyRedactionNameMirror(
      WORKBOOK_XML,
      [{ sheetName: 'Orders', marks: [{ ...MARK, label: 'stale' }] }],
      SHEET_ORDER,
    )
    const result = await readWorkbookRedactionPart(
      client([REDACTION_PART_PATH, 'xl/workbook.xml'], {
        [REDACTION_PART_PATH]: PART,
        'xl/workbook.xml': stale,
      }),
      '/snap.xlsx',
    )
    expect(result).toEqual({ status: 'ok', states: STATES, source: 'part' })
  })

  it('falls back to the mirror when the part is present but unreadable', async () => {
    const result = await readWorkbookRedactionPart(
      client([REDACTION_PART_PATH, 'xl/workbook.xml'], {
        [REDACTION_PART_PATH]: '{ not json',
        'xl/workbook.xml': CLEAN_WORKBOOK_XML,
      }),
      '/snap.xlsx',
    )
    expect(result).toEqual({ status: 'ok', states: STATES, source: 'mirror' })
  })

  it('resolves the mirror against the sheet order in the file, not the name it had', async () => {
    // The mirror records a position, so the mark follows whichever sheet is at
    // that position. A rename moves the mark with the table instead of
    // orphaning it — the trade the mirror makes, stated as a test.
    const renamed = applyRedactionNameMirror(
      WORKBOOK_XML.replace('name="Customers"', 'name="Clients"'),
      STATES,
      SHEET_ORDER,
    )
    const result = await readWorkbookRedactionPart(cleanSnapshot(renamed), '/snap.xlsx')
    expect(result).toEqual({
      status: 'ok',
      source: 'mirror',
      states: [{ sheetName: 'Clients', marks: [MARK] }],
    })
  })
})
