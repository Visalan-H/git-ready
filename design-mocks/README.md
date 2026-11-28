# Redesign mocks

Static mocks for the frontend redesign. Open `full.html?t=<theme>&p=<page>` in a browser.

- Themes: `railway` (default), `navy`, `paper`, `paint`
- Pages: `landing`, `picker`, `workspace`, `push`

`screens/` holds a rendered screenshot of every theme and page, plus `references.png`, the nine sites we compared. `screens/app/` holds screenshots of the built app on `feat/ui-redesign`: every screen in dark and light, at 1440 and 390 px wide.

## Decided

- Follow the style of railway.com without copying it: a framed hero with an image, a product window rising out of it, centered headings, and a minimal page below the hero.
- Fonts: IBM Plex Serif 500 for headings, Inter for text, JetBrains Mono for code. These are the fonts Railway uses.
- Keep the text short. Below the hero, three short sections (audit, fix, push) joined by a commit rail, then one closing line.
- No green as a theme color. Green appears only for added lines in a diff.
- Hero art must be illustrated, painted or drawn, not photographic. Railway's art looks illustrated, and the photos in `img/` are placeholders only. They are free Unsplash photos.

## Themes

| Theme | Hero art | Base | Accent | Mode |
| --- | --- | --- | --- | --- |
| `railway` | `art/dusk.svg`, violet dusk over ridges and a lake | `#13111c` | violet `#7c5cd6` | dark |
| `navy` | `art/night.svg`, snow peaks under an amber moon | `#0b0e16` | amber `#f2b24a` | dark |
| `paper` | `art/wave.svg`, a blue swell, a far peak and a red sun | `#f5f0e6` | terracotta `#c4572e` | light |
| `paint` | `art/desert.svg`, mesas and dunes at sundown | `#0f0e0c` | cream `#efe6d2` | dark |

`railway` follows the Railway look: violet buttons, a dusk sky and a dark violet base. It is the theme the app ships with.

## Art

The four hero images are original SVG illustrations drawn for GitReady in a flat, layered woodblock manner, with a paper grain and inked edges from SVG filters. `art/generate.ts` draws them (`bun art/generate.ts art`). They are part of this repository and carry its license. No third-party art is used, and the placeholder photos are gone.
