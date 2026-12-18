# Metric-compatible fallback fonts

Source: fonts bundled with LibreOffice (`/Applications/LibreOffice.app/Contents/Resources/fonts/truetype`),
freely redistributable with the app. Licenses: Carlito and Liberation are
**SIL Open Font License 1.1** (see `LICENSE-OFL.txt`); Caladea is
**Apache License 2.0** (copyright Huerta Tipografica).

| Font                 | License    | Metric-compatible Word counterpart        |
| -------------------- | ---------- | ----------------------------------------- |
| Carlito GO           | OFL 1.1    | Calibri (Word's default body font)        |
| Caladea              | Apache-2.0 | Cambria                                   |
| Cambria Math GO      | Apache-2.0 | Cambria Math (Caladea, adjusted)          |
| Liberation Serif     | OFL 1.1    | Times New Roman                           |
| Liberation Sans      | OFL 1.1    | Arial                                     |
| Liberation Mono      | OFL 1.1    | Courier New                               |
| Aptos GO             | OFL 1.1    | Aptos (Carlito, advance-matched)          |
| Aptos Display GO     | OFL 1.1    | Aptos Display (Carlito, advance-matched)  |
| Aptos Narrow GO      | OFL 1.1    | Aptos Narrow (Carlito, adv.-matched)      |
| Bookman Old Style GO | Apache-2.0 | Bookman Old Style (Caladea, adv.-matched) |
| Century Gothic GO    | OFL 1.1    | Century Gothic (Liberation Sans, adv.-m.) |

"Carlito GO" (`Carlito-*.ttf`) is a derivative of Carlito 1.103: a build-time patch
(`tools/patch-carlito-vi.py`) rebuilds Vietnamese precomposed glyphs whose above mark
(circumflex/breve) was dropped (Ậ/Ệ/Ộ in Regular/Bold); advance widths are unchanged.
Renamed per OFL 1.1 §2 — "Carlito" is a Reserved Font Name. The files live in
`packages/ui/src/fonts/` (shared with sheets and slides, which alias Calibri/Aptos
to the same faces) and are referenced here as `@genoffice/ui/fonts/Carlito-*.ttf`.

Purpose: when a Word font declared by the document is missing on this machine, the
browser's silent fallback (Helvetica etc.) changes glyph widths, so line-break points
and pagination diverge from Word. Falling back to a metric-compatible font keeps
canvas line breaking aligned with Word, and stays consistent with the offline
pagination model (`tests/helpers/lo-fonts.ts` measures the same set of files).

Registration lives in `fonts.css`; family-name mapping in `cssFontFamily()` of `line-metrics.ts`.

"Aptos GO", "Aptos Display GO", "Aptos Narrow GO", "Bookman Old Style GO" and
"Century Gothic GO" are advance-matched derivatives built by
`tools/build-metric-fonts.py` (`AptosGO-*.ttf`, `AptosDisplayGO-*.ttf`,
`AptosNarrowGO-*.ttf` from Carlito, `BookmanOldStyleGO-*.ttf` from Caladea,
`CenturyGothicGO-*.ttf` from Liberation Sans;
manifest `refit.method: advance-matched`). The Word faces are not a scale of
their stand-ins (per glyph Aptos/Carlito spans 0.87 to 1.22, Bookman/Caladea
1.0 to 1.96), and a size-adjusted face per advance bucket drew letters of one
word at different heights. Each derivative subsets the base to the Latin
repertoire shared with the Word font, scales every outline horizontally to the
Word hmtx advance (times the corpus pair-kerning factor for Aptos, since the
renderer does not kern unless w:kern is on), applies one uniform vertical
factor (mean H/x ink ratio), and takes the general face's line box into
hhea/OS2; GPOS/GSUB/kern and hinting are dropped. The rangeless Carlito /
Caladea face stays as the non-Latin fallback. Carlito-based files are renamed
per OFL 1.1 §2. The Aptos Display source lives only in Word's cloud-font cache
(`cloud:` locator), so its cuts rebuild on a machine where Word has downloaded
the face. Pitch stays Calibri's 1.22 for Aptos
(`lineHeightFactor`), the hhea 1.1738 for Bookman and the probed 1.226 for Century
Gothic.
`tests/aptos-alias-metrics.test.ts` holds the Word-probed sentence widths
(2026-09-03, 2026-10-20); the Bookman widths live in the
`font-bookman-old-style-alias` truth fixture.

## CJK fallback (system faces)

EN/ZH builds bundle no CJK font files. The CJK chain families are manifest
families (`packages/font-metrics/measurements/families/*.json`, emitted into
`fonts.generated.css`) whose `src` lists only `local()` system faces:

| Family                     | Resolves to (first installed)                                                      |
| -------------------------- | ---------------------------------------------------------------------------------- |
| Noto Sans CJK SC (and GO)  | Noto Sans CJK SC, Source Han Sans SC, PingFang SC, Microsoft YaHei, Hiragino GB    |
| Noto Serif CJK SC (and GO) | Noto Serif CJK SC, Source Han Serif SC, Songti SC, SimSun, STSong                  |
| GenOffice Fullwidth TC     | Noto Serif CJK TC/SC, PingFang TC, Microsoft JhengHei (U+FF0D/FF0F/FF3C/FF3F/FF5E) |
| GenOffice Sans KR          | Noto Sans CJK KR, Malgun Gothic, Apple SD Gothic Neo, NanumGothic                  |
| GenOffice Serif KR         | Noto Serif CJK KR, Batang, AppleMyungjo, NanumMyeongjo                             |
| GenOffice Gothic KR        | NanumGothic, Apple SD Gothic Neo, Malgun Gothic                                    |

Each face keeps the content box (`ascent-override` / `descent-override` /
`line-gap-override`) of the subset it replaces (Noto Sans CJK 1.16/0.288,
Noto Serif CJK 1.151/0.286, NanumGothic 0.844/0.156), so `stand-in-boxes.json`,
the grid strut and pagination are unchanged; Han advances are 1em in every
candidate, so Chinese line breaks keep too. Faces register weight-normal only,
so bold is synthesized as before. A machine with none of the candidates skips
the face and falls through the chain to the generic family (Chromium's own CJK
fallback). The sub/superscript overlays (Carlito / Liberation Serif for
U+2070-209F) live in the same manifest families.

`GenOfficeCheLatinKR.woff2` (8.7 KB, ASCII only) stays bundled: it backs both
`GenOffice Che Latin KR` and `GenOffice SimSun Latin`, the 0.5em fixed-pitch
ASCII of SimSun-declaring Chinese documents. It is a Noto Sans CJK KR
derivative (`tools/build-kr-che-latin-font.py`) with fixed 0.5em advances and
outlines transformed to measured DotumChe ink boxes; Microsoft Office fonts are
measurement references only. Renamed because the upstream OFL notice reserves
the name "Source".

Korean, Japanese-kana, Thai, Bengali, Tamil, Arabic, Hebrew and Cambria
Cyrillic stand-in files are not bundled in EN/ZH builds; those scripts fall
through their chains to the installed system faces (Apple SD Gothic Neo,
Hiragino, Thonburi, Kohinoor Bangla, Tamil Sangam MN, Geeza Pro, ...).

## Poppins (M365 cloud font)

| Font                             | Role                                 |
| -------------------------------- | ------------------------------------ |
| GenOffice Poppins (subset woff2) | real face for Poppins-declaring docs |

Source: Poppins Regular/Bold from [google/fonts](https://github.com/google/fonts/tree/main/ofl/poppins)
(SIL OFL 1.1). Poppins is an M365 cloud font: Word downloads the real face and
lays out with its metrics (line box hhea = typo = 1.500em; Word probe
2026-09-01 measured factor exactly 1.500 at 10/12/16/28pt, regular and bold,
with the PDF embedding Poppins-Regular/Bold), while the Helvetica-class
fallback runs ~12.6% narrower per line and 1.172-spaced — a 13-page document
paginated as 11. Subset to Latin + Latin Extended + punctuation/currency,
advances and vertical metrics **unmodified** (`tools/build-poppins-font.py`),
checked in as `GenOfficePoppins-{Regular,Bold}-subset.woff2`. Renamed (no
Reserved Font Name upstream) so a locally installed Poppins wins by chain
order. Italic synthesizes oblique from these faces.

## DM Sans (Google Fonts)

| Font                             | Role                                 |
| -------------------------------- | ------------------------------------ |
| GenOffice DM Sans (subset woff2) | real face for DM Sans-declaring docs |

Source: DM Sans 1.200 Regular/Bold statics from [google/fonts](https://github.com/google/fonts/tree/af0704e25dfad3e8999a2955cbbdfa2b28099617/ofl/dmsans)
(SIL OFL 1.1; the current upstream is a variable font whose instances no
longer share the 1.200 advances). Word lays a DM Sans document out with the
installed Google Fonts face: corpus 2026-09-30 PDFs embed DMSans-Regular/Bold
whose hmtx equals the 1.200 statics glyph for glyph (hhea = typo = win =
992/-310/0, line box 1.302em, 9 pt body pitch 11.7), while the Helvetica-class
fallback runs ~7% narrower per line and 1.15-spaced. Subset to Latin + Latin
Extended + punctuation/currency, advances and vertical metrics **unmodified**
(`tools/build-dm-sans-font.py`), checked in as
`GenOfficeDMSans-{Regular,Bold}-subset.woff2`. Renamed (no Reserved Font Name
of its own upstream) so a locally installed DM Sans wins by chain order.
Italic synthesizes oblique from these faces.

## Barlow (M365 cloud font)

| Font                            | Role                                |
| ------------------------------- | ----------------------------------- |
| GenOffice Barlow (subset woff2) | real face for Barlow-declaring docs |

Source: Barlow 1.408 Regular/Bold statics from [google/fonts](https://github.com/google/fonts/tree/main/ofl/barlow)
(SIL OFL 1.1). Barlow is an M365 cloud font: Word downloads the real face
(corpus 2026-11-19: the PDF embeds Barlow-Bold, a 36 pt heading paces 43.2 pt =
hhea 1000/-200/0; the cloud copy's hmtx equals the upstream statics glyph for
glyph), while Helvetica Bold runs ~10% wider. Subset to Latin + Latin Extended

- punctuation/currency, advances and vertical metrics **unmodified**
  (`tools/build-barlow-font.py`), checked in as
  `GenOfficeBarlow-{Regular,Bold}-subset.woff2`. Renamed (no Reserved Font Name
  upstream) so a locally installed Barlow wins by chain order. Barlow Condensed
  keeps its size-adjusted alias.

## Thai Latin aliases

`GenOffice Cordia` / `GenOffice Sarabun` keep only their Latin faces: Liberation
Sans size-adjusted to the Latin advances of Cordia New / TH SarabunPSK (family
manifests `genoffice-cordia.json` / `genoffice-sarabun.json`), so Latin text in
Thai documents still wraps like Word. Thai glyphs come from the system Thai face.

## Story view writing faces

| Font                      | Role                                             |
| ------------------------- | ------------------------------------------------ |
| Monaspace Neon (variable) | the writing view's default face (`--story-face`) |
| IBM Plex Mono Reg/Bold    | its mono fallback in the same stack              |

Source: Monaspace Neon from [githubnext/monaspace](https://github.com/githubnext/monaspace)
release v1.400 (`Variable Fonts/Monaspace Neon Var.ttf`, SIL OFL 1.1); IBM Plex
Mono Regular/Bold statics from [Google Fonts](https://fonts.google.com/specimen/IBM+Plex+Mono)
(SIL OFL 1.1). The story view names these two families first
(`styles.css --story-face`, followed by installed writing fonts and system
fallbacks); bundling them keeps the writing view's type identical on machines
that have neither installed, without webfont fetches.

Both ship **unmodified upstream files under their own family names** — no
subsetting, no renames — so the OFL Reserved Font Name clause (GitHub reserves
"Monaspace"; IBM reserves "Plex") does not apply. Monaspace Neon is the
upstream variable TTF (glyf outlines, wght 200–800): one file covers regular
through bold, and it meets the TrueType-outline rule under "Outline format"
(the upstream webfonts are CFF and would print as Type3 paths). The variable
file carries the Latin repertoire; CJK and other scripts fall through the
`--story-face` stack to the system faces as before. Registration lives in
`fonts.css` ("Writing-view faces").

## PUA blanker

| Font                              | Role                                             |
| --------------------------------- | ------------------------------------------------ |
| GenOffice PUA Blank (woff2, 312B) | blank 1em glyph for all of U+E000-F8FF (BMP PUA) |

Generated from scratch by `tools/build-pua-blank-font.py` (no upstream font;
two glyphs, both empty). Chromium never system-falls-back for Private Use
codepoints: an unmapped PUA character renders the chain's primary font's
`.notdef`. Chains headed by a real face (Calibri, Carlito GO) therefore draw
tofu boxes for AI-residue PUA tokens, while Word shows nothing. This face sits
in the Aptos chain and behind the range-limited `Noto Sans/Serif CJK GO`
aliases so PUA stays invisible there too.

## Outline format

Every bundled face carries TrueType (glyf) outlines. Chromium's PDF backend
(Skia, `printToPDF`) cannot embed CFF-flavoured faces: each glyph drawn with
one lands in the exported PDF as a Type3 path procedure instead of an embedded
font (no font name in the viewer, unreliable text selection and search).
GenOffice Che Latin KR (a Noto Sans CJK KR derivative) comes from a CFF
source, so the last build step for it is `tools/convert-cff-to-glyf.py`: cu2qu at 1 font unit,
glyph order, cmap, advances, OS/2, hhea/vhea, name and layout tables carried
over byte for byte (the script asserts it), VORG dropped with each vertical
origin kept in vmtx. Only outlines change, so the OFL Reserved Font Name
"Source" (not part of any shipped family name) stays unused.

`tools/scale-kr-sans-latin-ink.py` and `tools/build-kr-che-latin-font.py`
edit CFF charstrings: run them on a CFF build, then convert. Those charstrings
also carried their own widths, which no longer matched the normalized hmtx
(hangul 0.92em, `A` 1.275em in the former GenOffice Sans KR). Chromium on Windows
measured the CFF faces with those widths (probe 2026-10-31) while macOS used
hmtx; glyf has no widths of its own, so hmtx now holds on every platform.
