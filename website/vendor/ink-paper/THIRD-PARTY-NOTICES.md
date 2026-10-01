# Third-party notices

`Totema.de-Ink&Paper` is first-party work: the tokens, the `--ip-*` component CSS, the React
components, the Tailwind layers, the documentation, the preview pages and the verification scripts are
all original to this repository. Everything that is **not** is listed here.

The one category that ships with the system is the fonts. Everything else is development tooling that
never leaves this machine, and is listed for completeness.

## Fonts (bundled — redistributed with the system)

The woff2 files in `fonts/` are subsets (`latin`, `latin-ext`) of the upstream variable families. They
are redistributed with this repository and with any package or copy of it.

| Family | Files | Copyright | Licence | Upstream |
|---|---|---|---|---|
| Source Serif 4 | `SourceSerif4-latin.woff2`, `SourceSerif4-latin-ext.woff2` | © Adobe | SIL Open Font License 1.1 ([text](fonts/SourceSerif4-OFL.txt)) | <https://github.com/adobe-fonts/source-serif> |
| Inter | `Inter-latin.woff2`, `Inter-latin-ext.woff2` | © The Inter Project Authors | SIL Open Font License 1.1 ([text](fonts/Inter-OFL.txt)) | <https://github.com/rsms/inter> |
| JetBrains Mono | `JetBrainsMono-latin.woff2`, `JetBrainsMono-latin-ext.woff2` | © JetBrains s.r.o. | SIL Open Font License 1.1 ([text](fonts/JetBrainsMono-OFL.txt)) | <https://github.com/JetBrains/JetBrainsMono> |

The SIL Open Font License 1.1 applies to these font files independently of the [license](LICENSE) of the
code. It requires that:

1. the fonts are **not sold on their own** (bundling them with an application is expressly permitted);
2. the licence notice **travels with them** — that is what this file and `fonts/LICENSES.md` are for;
   keep both alongside any copy of `fonts/`;
3. a **modified** copy is renamed wherever the family declares a Reserved Font Name. The Adobe Source
   families declare one (`Source`), so a re-subset or derivative of Source Serif 4 must not keep that
   name.

The authoritative licence text ships with each family in `fonts/` — `Inter-OFL.txt`,
`JetBrainsMono-OFL.txt` and `SourceSerif4-OFL.txt`, each a byte-exact copy of the file
published by the upstream project (retrieved 2026-09-30) with that family's own copyright
line at the top. `fonts/LICENSES.md` records the provenance. No other font, icon font or web
asset is bundled, and nothing is fetched from a third-party host at runtime: the `@font-face`
rules in `tokens/tokens.css` point at `../fonts/`.

## Development tooling (not distributed)

These are development dependencies only. They are not copied into `dist/`, not published with the
package, and not required by anything that consumes the system at build or runtime.

| Package | Version | Licence | Role |
|---|---|---|---|
| `react`, `react-dom` | 18.3.1 | MIT | peer dependency for the React layer, and the test renderer |
| `typescript` | 5.9.3 | Apache-2.0 | type checking and the `dist/` build |
| `jsdom` | 29.1.1 | MIT | DOM for the behaviour tests |
| `playwright` | 1.63.0 | Apache-2.0 | the rendered contrast and layout screen |
| `@types/react`, `@types/react-dom`, `@types/prop-types` | 18.3.x / 15.7.15 | MIT | type definitions |

`react` and `react-dom` are declared as **optional peer dependencies**: a consumer that does not use
`@ink-paper/core/react` never installs them. Their transitive dependencies are not listed here — each
installed package carries its own licence in `node_modules/<package>/LICENSE`.

The compiled JavaScript in `dist/` is our own output from `react/`; it contains no vendored third-party
code, and it imports `react` at runtime rather than bundling it.

## Keeping this file true

`.github`-free and dependency-light by design: the lists above are short enough to check by hand.

- Fonts: if a family is ever added or replaced, update the table here **and** `fonts/LICENSES.md`, and
  keep `tokens/tokens.css` and its `unicode-range` values in sync.
- Tooling: `node scripts/check-hygiene.mjs` asserts this file exists; the versions above must match
  `package.json` (`npm ls --depth 0`).
- Only redistributable licences may enter `fonts/`. A commercial webfont licence would make the whole
  bundle non-redistributable.
