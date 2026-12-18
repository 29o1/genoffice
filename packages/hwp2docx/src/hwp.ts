/**
 * Hancom HWPX (.hwpx) → .docx entry point routed by file signature.
 *
 * Legacy binary .hwp (HWP 5.x OLE compound file and HWP 3.x) is no longer
 * supported and rejects with `HwpConvertError('hwp-binary')` so callers can
 * surface a clear error without bundling a binary HWP decoder.
 */

import { convertHwpxToDocx, type HwpxToDocxResult } from './hwpx-docx'
import { HwpConvertError, isHwpBinary } from './package'

function isZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b
}

/** HWP 3.x files open with this ASCII signature */
function isHwp3(bytes: Uint8Array): boolean {
  return new TextDecoder('latin1').decode(bytes.subarray(0, 17)) === 'HWP Document File'
}

/**
 * Convert a Hancom HWPX document → .docx, routed by content signature.
 * Rejects legacy binary HWP 5.x / HWP 3.x with `HwpConvertError('hwp-binary')`.
 */
export async function convertHwpToDocx(bytes: Uint8Array): Promise<HwpxToDocxResult> {
  if (isZip(bytes)) return convertHwpxToDocx(bytes)
  if (isHwpBinary(bytes) || isHwp3(bytes)) throw new HwpConvertError('hwp-binary')
  throw new HwpConvertError('unreadable')
}
