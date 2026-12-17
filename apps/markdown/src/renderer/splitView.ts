/** Split-view ratio state: clamped to 0.25..0.75 and persisted in localStorage. */

export const SPLIT_RATIO_STORAGE_KEY = 'mdapp.splitRatio'
export const SPLIT_MIN_RATIO = 0.25
export const SPLIT_MAX_RATIO = 0.75
export const SPLIT_DEFAULT_RATIO = 0.5
export const SPLIT_RATIO_STEP = 0.05

export function clampSplitRatio(value: number): number {
  if (!Number.isFinite(value)) return SPLIT_DEFAULT_RATIO
  return Math.min(SPLIT_MAX_RATIO, Math.max(SPLIT_MIN_RATIO, value))
}

export function parseSplitRatio(raw: unknown): number {
  if (raw === null || raw === undefined || raw === '') return SPLIT_DEFAULT_RATIO
  const value = typeof raw === 'number' ? raw : Number(raw)
  return Number.isFinite(value) ? clampSplitRatio(value) : SPLIT_DEFAULT_RATIO
}

export function readSplitRatio(): number {
  try {
    return parseSplitRatio(localStorage.getItem(SPLIT_RATIO_STORAGE_KEY))
  } catch {
    return SPLIT_DEFAULT_RATIO
  }
}

export function persistSplitRatio(ratio: number): void {
  try {
    localStorage.setItem(SPLIT_RATIO_STORAGE_KEY, String(clampSplitRatio(ratio)))
  } catch {
    /* storage may be unavailable */
  }
}
