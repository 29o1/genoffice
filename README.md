# GenOffice (Offline Edition)

An open-source, local-first desktop office suite for macOS, Windows, and Linux (forked from [`genspark-ai/genoffice`](https://github.com/genspark-ai/genoffice) with all built-in AI, cloud sign-in, and remote search/generation features removed, and an upgraded Markdown workspace).

All document opening, editing, rendering, format conversion, and full-text search run locally on your machine with **byte-preserving round-trip saving** for native `.docx`, `.xlsx`, and `.pptx` files.

## Included Applications

- **Docs (`apps/docs`)**: Native `.docx` editor with Word-compatible pagination, tracked changes, comments, footnotes, tables, styles, mail merge, and local imports for `.doc`/`.odt`/`.hwp`/`.hwpx`.
- **Sheets (`apps/sheets`)**: Native `.xlsx` spreadsheet editor backed by a local Rust OOXML engine (`xlsx-sidecar`), supporting live formulas, pivot tables, charts, conditional formatting, workbook merge, and local imports for `.xls`/`.ods`/`.csv`.
- **Slides (`apps/slides`)**: Native `.pptx` presentation editor with Konva canvas rendering, masters/layouts, animations, speaker notes, Slide Show recording, PDF/image export, and `.ppt`/`.odp` import.
- **PDF (`apps/pdf`)**: Local PDF viewer, annotator, in-place text editor, native redaction tool, and on-device converters (PDF → Word / Excel / PowerPoint).
- **Markdown (`apps/markdown`)**: Enhanced Markdown editor & reader with:
  - **Rich / Split / Read** view modes (`Mod+Alt+1/2/3`) plus raw **Source** view (`Mod+E`) with byte-preserving round-trip serialization.
  - **Shiki** syntax highlighting (`github-light` / `github-dark` synced to UI & paper themes), language badge/selector, and one-click code copy.
  - **GitHub Alerts / Callouts** (`NOTE`, `TIP`, `IMPORTANT`, `WARNING`, `CAUTION`) with slash commands, Ribbon picker, type switcher, and print/DOCX export support.
  - **KaTeX** math, **Mermaid** / WaveDrom diagrams, horizontally-scrolling wide tables, wikilinks, backlinks, relationship graph, and local Markdown → Word export.
- **HTML (`apps/html`)**: Split-pane CodeMirror source editor + live preview inspector with inline text editing, style panel, presentation mode, and local HTML → Word export.
- **Whiteboard (`apps/whiteboard`)**: Infinite canvas for flowcharts, sequence diagrams, shapes, sticky notes, connectors, and Mermaid import.
- **Shell (`apps/shell`)**: Multi-tab desktop host with local SQLite filename & full-text search, light/dark/system themes, 23 UI languages, and local CLI / MCP integration settings.

## Local CLI & MCP Server

`packages/cli` ships the local `genoffice` command-line tool and MCP server (`genoffice mcp`) so local scripts or external tools can inspect, convert, render, and edit Office files using the same engines as the desktop app.

See [packages/cli/README.md](packages/cli/README.md) for CLI subcommands and MCP setup.

## Development

Prerequisites: **Node >= 22.12.0**, **npm >= 10**, and a **Rust toolchain (`cargo`)** for `npm run build:all`, `npm run shell`, `npm run dist:*`, and the `apps/sheets` native `xlsx-sidecar` tests. (Running `npm run dev` or individual non-Sheets workspaces does not require Rust.)

```bash
npm install
npm run fixtures                     # generate .docx test fixtures
npm run dev                          # start all renderers + Electron shell in dev mode
npm run dev -w @genoffice/markdown   # run only the Markdown editor in dev mode
```

To launch an already-built desktop shell directly (once `apps/*/out` and `packages/cli/dist` exist):

```bash
npx electron apps/shell
```

## Verification Checks

See [.github/workflows/ci.yml](.github/workflows/ci.yml) for the complete CI check matrix. Common local gates:

```bash
npm run format:check                 # Prettier formatting check on changed files
npm run check:theme-colors           # ensure renderer CSS uses semantic theme tokens
npm run check:english-comments       # ensure code comments and docs remain in English
npm run check:help-langs             # verify 23-language help manual structural parity
npm run lint                         # ESLint across all workspaces
npm run typecheck                    # TypeScript check across all workspaces
npm run licenses                     # verify production dependency license allowlist
npm test                             # run workspace unit tests
```

## Privacy & License

- See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md) for privacy and security details.
- Licensed under the **Apache License 2.0** (see [LICENSE](LICENSE)), except for files under `ee/` which are governed by [ee/LICENSE](ee/LICENSE).
