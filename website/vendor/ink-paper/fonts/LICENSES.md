# Fonts — self-hosted, licence record

All three families are served **locally** from this folder. No consumer loads a
font from a third-party host (Google Fonts, CDN) — that is a DSGVO requirement
for the public pages and keeps the stack independent of external uptime.

| File | Family | Licence | Source |
|---|---|---|---|
| `SourceSerif4-latin*.woff2` | Source Serif 4 (variable 200–900) | SIL Open Font License 1.1 | Adobe, <https://github.com/adobe-fonts/source-serif> |
| `Inter-latin*.woff2` | Inter (variable 400–700) | SIL Open Font License 1.1 | Rasmus Andersson, <https://github.com/rsms/inter> |
| `JetBrainsMono-latin*.woff2` | JetBrains Mono (variable 400–700) | SIL Open Font License 1.1 | JetBrains, <https://github.com/JetBrains/JetBrainsMono> |

Subsets: `latin` + `latin-ext`, variable weight axes, `font-display: swap`.
The `@font-face` blocks (including the `unicode-range` values) live in
`tokens/tokens.css`.

## Licence texts (vendored)

Each family ships its own copy of SIL Open Font License 1.1, taken byte-exact from the
upstream project on 2026-09-30. They are the authoritative text for the files in this
folder — keep them here.

| File | Family | Source of the text |
|---|---|---|
| `Inter-OFL.txt` | Inter | <https://github.com/rsms/inter/blob/master/LICENSE.txt> |
| `JetBrainsMono-OFL.txt` | JetBrains Mono | <https://github.com/JetBrains/JetBrainsMono/blob/master/OFL.txt> |
| `SourceSerif4-OFL.txt` | Source Serif 4 | <https://github.com/adobe-fonts/source-serif/blob/release/LICENSE.md> |

Each starts with the Copyright line of the family it covers — including Adobe's
declaration of the **Reserved Font Name** `Source`, which is why a derivative of Source
Serif 4 has to be renamed. `npm run check:hygiene` fails if one of these files goes
missing.

## Reproducing / updating

The subsets were taken from the upstream releases — Adobe `source-serif`,
`rsms/inter`, `JetBrains/JetBrainsMono` — subset to `latin` + `latin-ext` with the
variable axes kept intact. If a family is ever replaced, take the `unicode-range`
values from the upstream CSS and keep `tokens/tokens.css` in sync: they define the
subsetting, and a wrong range silently drops glyphs.

## What is bundled

No proprietary or system font ships with this system. Every webfont in `fonts/`
is **SIL Open Font License 1.1**, the only families the CSS declares are the three
listed above, and nothing is fetched from a third-party host at runtime. Anything
added later must be OFL, Apache-2.0 or similarly redistributable — never a
commercial webfont licence, which would make the whole bundle non-redistributable.

## OFL obligations

The SIL Open Font License 1.1 requires that:

1. the fonts are **not sold on their own** (bundling them with an application is
   expressly allowed);
2. the licence notice travels with them — the full text ships in this folder
   (`Inter-OFL.txt`, `JetBrainsMono-OFL.txt`, `SourceSerif4-OFL.txt`) and the record
   above travels with it: keep both alongside the shipped `fonts/` folder and in any
   archive that contains it;
3. a **modified** copy is renamed wherever the family declares a Reserved Font
   Name. The Adobe Source families do declare one (`Source`), so a re-subset or
   derivative of Source Serif 4 must not keep that name; check the upstream OFL
   text for the other two families before modifying them.

Embedding the woff2 files in CSS that is served from this repository or from a
site/app that consumes it is permitted and is what `tokens/tokens.css` does.
