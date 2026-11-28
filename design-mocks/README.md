# Redesign mocks

Static mocks for the frontend redesign. Open `full.html?t=<theme>&p=<page>` in a browser.

- Themes: `railway`, `navy`, `paper`, `paint`
- Pages: `landing`, `picker`, `workspace`, `push`

`screens/` holds a rendered screenshot of every theme and page, plus `references.png`, the nine sites we compared.

## Decided

- Follow the style of railway.com without copying it: a framed hero with an image, a product window rising out of it, centered headings, and a minimal page below the hero.
- Fonts: IBM Plex Serif 500 for headings, Inter for text, JetBrains Mono for code. These are the fonts Railway uses.
- Keep the text short. Below the hero, three short sections (audit, fix, push) joined by a commit rail, then one closing line.
- No green as a theme color. Green appears only for added lines in a diff.
- Hero art must be illustrated, painted or drawn, not photographic. Railway's art looks illustrated, and the photos in `img/` are placeholders only. They are free Unsplash photos.

## Open

- Pick one of the four themes. `railway` is closest to Railway: violet buttons and a dusk sky.
- Find or make illustrated hero art with a license that allows it.
