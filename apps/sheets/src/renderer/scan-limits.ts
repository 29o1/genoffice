/**
 * Scan and error-taxonomy constants shared by streamed workbook Find & Error Checking.
 */

/** Every error value Excel can display (ECMA-376 ST_CellType plus modern data-type errors). */
export const ERROR_VALUE_RE =
  /^#(?:REF!|DIV\/0!|VALUE!|NAME\?|N\/A|NUM!|NULL!|SPILL!|CALC!|FIELD!|CONNECT!|BLOCKED!|UNKNOWN!|GETTING_DATA)$/

/** Total cells (by scanned extent) one range-paged scan may cover. */
export const MAX_SCAN_CELLS = 400_000

/** Row batches sized to stay under the sidecar's per-read cell budget. */
export const FILE_READ_BATCH_CELLS = 18_000
