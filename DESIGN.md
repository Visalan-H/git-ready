# Design

GitReady looks like a calm product page that turns into a tool. A framed hero with illustrated art sits at the top, the product window rises out of it, and everything below is quiet: centered serif headings, short lines, and a commit rail that joins the sections.

The approved mocks live on the `design/redesign-mocks` branch in `design-mocks/`. Open `full.html?t=<theme>&p=<page>` to see any theme on any page.

## Principles

- Short text. One line where one line works.
- One accent per theme. It marks the main action, the selected row and staged work.
- No green as a theme color. Green appears only on added lines in a diff and the `+` marker beside a fixed commit.
- Art is illustrated, never photographic.
- Every pair of text and background passes WCAG AA.

## Type

| Role | Font | Notes |
| --- | --- | --- |
| Headings | IBM Plex Serif 500 | `font-display-heading`, `text-heading-lg` |
| Text | Inter Variable | the default `font-sans` |
| Code, shas, branches | JetBrains Mono Variable | `font-mono` |

All three are self-hosted from `@fontsource` packages and imported in `src/main.tsx`.

Sizes: hero 62 px (40 px on phones), section heading 40 px, page heading 36 to 48 px, dialog title 22 px, body 16 px, UI text 13 to 14 px.

## Color

Every color is a CSS variable in `frontend/src/index.css`. `:root` holds the light values and `.dark` the dark ones. `@theme inline` maps them to Tailwind utilities, so components only ever use names like `bg-surface`, `text-mute` or `border-line`.

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `bg` | `#13111c` | `#f7f5fb` | page |
| `surface` | `#1a1726` | `#ffffff` | panels, dialogs |
| `surface-2` | `#211d30` | `#f0edf7` | hover, selected, subtle fills |
| `sunken` | `#0f0d16` | `#ffffff` | inputs, code |
| `line` / `line-strong` | white 8% / 18% | ink 10% / 22% | borders |
| `fg` | `#f2eff7` | `#1a1625` | text |
| `mute` | `#a39cb3` | `#5d566e` | secondary text |
| `faint` | `#8a83a0` | `#6b6480` | labels, hints |
| `accent` | `#7c5cd6` | `#6e4fd0` | primary buttons |
| `accent-text` | `#cbbcff` | `#5b3fc0` | accent text, focus ring |
| `accent-soft` / `accent-line` | violet 16% / 40% | violet 10% / 35% | selected rows, staged work |
| `danger` / `danger-solid` | `#ff8a7a` / `#d92d20` | `#b42318` | errors, force-push |
| `warn` | `#ffc07a` | `#8f5400` | warnings |
| `scrim`, `glass`, `on-danger` | dark tints, white | same | dialog backdrop, hero glass button, text on danger |
| `add` / `del` | `#7ee0a8` / `#ff8a7a` | `#1a7f45` / `#b42318` | diff lines only |

Checked contrast, lowest cases: `faint` on `surface` 4.9:1 (dark) and 4.8:1 on `surface-2` (light); white on `accent` 4.8:1 (dark) and 5.7:1 (light); white on `danger-solid` 4.8:1.

### Adding a theme

Copy the two variable blocks, change the values, and point `--hero-art` at a new image. The four mock themes (`railway`, `navy`, `paper`, `paint`) show the range. The app ships `railway`.

## Shape and depth

Radius: 6 px for small controls, 8 to 10 px for buttons and inputs, 12 to 14 px for panels, 16 px for the hero frame and dialogs. Panels sit on a 1 px `line` border. Floating things (the product window, the picker, dialogs, the push dock) use `--shadow`.

## Pages

- **Landing.** A 16 px inset hero frame with the art, a centered serif headline, one line of text and two buttons. The product window rises out of the frame and is cut off by its bottom edge. Below, three sections (Audit, Fix, Push) hang off a vertical commit rail with a node per section, then a closing line and button.
- **Repo picker.** The hero art fades in as a band behind a serif heading. The list is a command palette: search field, grouped rows, keyboard hints and paging in the footer.
- **Workspace.** A breadcrumb top bar (`owner / repo`). A serif heading counts what is left to clean, a step indicator (Audit, Fix, Review, Push) follows the work, and the Commits and Backups switch sits beside it. Commits take the wide column. Findings and quick fixes sit in a sticky side panel. A floating dock appears once edits are staged.
- **Push dialog.** A serif question, a short lead, a fact list (edits, commits rewritten, restore point, contributors), any warnings, and a type-the-branch-name check before the force-push button unlocks.

## Motion and access

Transitions are 150 ms on color, border and shadow. `prefers-reduced-motion: reduce` turns transitions and animations off. Focus shows a 2 px `accent-text` outline. Dialogs trap focus, close on Escape and return focus on close. Decorative art and the rail are `aria-hidden`.

## Art

| Image | Use | Source | License |
| --- | --- | --- | --- |
| `frontend/src/assets/dusk.svg` | hero and picker band (`railway`) | original illustration, drawn for GitReady | owned by this project, no third-party rights |
| `design-mocks/art/night.svg` | `navy` mock | original illustration, drawn for GitReady | owned by this project, no third-party rights |
| `design-mocks/art/wave.svg` | `paper` mock | original illustration, drawn for GitReady | owned by this project, no third-party rights |
| `design-mocks/art/desert.svg` | `paint` mock | original illustration, drawn for GitReady | owned by this project, no third-party rights |

The four images are flat, layered landscapes in a woodblock-print manner. SVG filters add paper grain and inked edges. `design-mocks/art/generate.ts` on the mocks branch draws all four, so they can be changed and redrawn. No third-party art, photos or brand assets are used.
