/**
 * Character classification and flanking rules for CJK-aware emphasis parsing.
 *
 * CommonMark treats every Unicode punctuation/symbol as punctuation when it
 * computes delimiter flanking. Fullwidth and CJK punctuation next to a CJK
 * character is common in Chinese/Japanese/Korean prose and should not block
 * emphasis delimiters there, so the delimiter pass relaxes that one case while
 * leaving Latin punctuation rules unchanged.
 */

export interface DelimiterFlanking {
  canOpen: boolean
  canClose: boolean
}

const CJK_CHAR_RE =
  /[\u2E80-\u2FFF\u3040-\u30FF\u3100-\u312F\u3190-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uA000-\uA4CF\uAC00-\uD7AF\uF900-\uFAFF\uFE30-\uFE4F]/
const CJK_PUNCT_RE = /[\u2010-\u2027\u3000-\u303F\uFF00-\uFFEF]/
const PUNCT_RE = /[\p{P}\p{S}]/u

export function isCjkChar(ch: string | null | undefined): boolean {
  return !!ch && CJK_CHAR_RE.test(ch)
}

export function isCjkPunctuation(ch: string | null | undefined): boolean {
  return !!ch && CJK_PUNCT_RE.test(ch)
}

export function isPunctuationChar(ch: string | null | undefined): boolean {
  return !!ch && PUNCT_RE.test(ch)
}

function isSpaceChar(ch: string | null): boolean {
  return ch === null || /\s/.test(ch)
}

/** left/right flanking for a `*` or `_` run between `prev` and `next` */
export function delimiterFlanking(
  prev: string | null,
  next: string | null,
  char: '*' | '_',
): DelimiterFlanking {
  const prevSpace = isSpaceChar(prev)
  const nextSpace = isSpaceChar(next)
  const prevRawPunct = prev !== null && isPunctuationChar(prev)
  const nextRawPunct = next !== null && isPunctuationChar(next)
  // CJK/fullwidth punctuation counts as non-punctuation when the other side is
  // a CJK character, which is the CommonMark intraword failure mode this pass fixes.
  const prevPunct = prevRawPunct && !(isCjkPunctuation(prev) && isCjkChar(next))
  const nextPunct = nextRawPunct && !(isCjkPunctuation(next) && isCjkChar(prev))
  const leftFlanking = !nextSpace && (!nextPunct || prevSpace || prevPunct)
  const rightFlanking = !prevSpace && (!prevPunct || nextSpace || nextPunct)
  if (char === '_') {
    return {
      canOpen: leftFlanking && (!rightFlanking || prevRawPunct || isCjkChar(prev)),
      canClose: rightFlanking && (!leftFlanking || nextRawPunct || isCjkChar(next)),
    }
  }
  return { canOpen: leftFlanking, canClose: rightFlanking }
}

/** whether an underscore input rule may open after `prev` */
export function canOpenUnderscoreAfter(prev: string | null): boolean {
  if (prev === null) return true
  if (isSpaceChar(prev)) return true
  if (isPunctuationChar(prev)) return true
  return isCjkChar(prev)
}
