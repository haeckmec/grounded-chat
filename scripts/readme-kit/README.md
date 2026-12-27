# readme-kit

Designed README graphics that GitHub actually renders, in light and dark. A brand-neutral core (`kit.py`), a theme file per brand (`themes/`), and a small build script per repo that adds what only that brand has (`build_grounded_chat.py` here).

Written to be copied into other repos as is: only the theme and the build script change.

## Why SVG, and the GitHub rules it works around

GitHub sanitises README HTML. Knowing what survives decides the whole design:

| Works | Stripped or ignored |
|---|---|
| `<img>` of an SVG in the repo, including CSS animations inside it | `<style>`, `<script>`, `style=""`, `class` on README HTML |
| `<picture>` with `prefers-color-scheme` sources, to swap light and dark | Web fonts inside an SVG shown through `<img>` |
| `<table>`, `<details>`, `<summary>`, `<sub>`, `<br>`, `align`, `width`, `valign` | Interactivity inside an SVG (links, hover, JavaScript) |
| Markdown tables, headings with automatic anchors, `<a name>` anchors | Custom colours on text, backgrounds and borders |

So every designed element is an SVG with its text outlined into paths from the brand font, built twice, once per colour scheme. Anything a reader needs to search, copy or translate stays real Markdown text next to it; the SVG's `<title>` and the `<img alt>` carry the same words for screen readers.

## Core components (`kit.py`)

| Component | What it makes |
|---|---|
| `Text` | Outlines a run of text with kerning and CSS-style tracking; `wrap()` breaks lines to a width |
| `embed` | Places a logo, icon or drawing file inside a graphic, with colour remapping for dark mode |
| `badge` | A status pill: icon, word and tone, as the app draws its status badges |
| `flow` | Cards joined by right-angled arrows, laid out in columns; a `decorate` hook adds brand marks |
| `roadmap` | Phases on one track, each done, in progress or open, with the word printed under it |
| `banner` | A flat header for a sub-README: icon tile, title, one line |
| `section_heading` | A heading drawn in a topic colour, numbered, with the code path it covers; the README keeps the anchor with `<a name>` |
| `heading_mark` | A small diamond or icon tile in a topic colour, for contents tables |
| `picture` | The `<picture>` markup that swaps a light and a dark file |
| `REDUCED_MOTION` | CSS that turns animations off for readers who ask for reduced motion |

Rules the core keeps for every brand: colour never carries a status alone (each state prints its word), a graphic's resting state is its final state (so reduced motion loses nothing), and no font binary enters a repo (fonts download to `.fonts/`, which git ignores).

## Theme file

`themes/<brand>.json` holds:

- `font`: family, a file or URL per weight, and which weight plays body, label, heading and display.
- `radius`: card, panel and control radii.
- `palette.light` and `palette.dark`: `surface`, `card`, `ink`, `ink-muted`, `line`, `brand`, `brand-text`, `brand-tint`, `on-brand`, and each status (`success`, `info`, `warning`, `error`, `inactive`) with its `-tint`. Brands may add their own keys.
- `assets`: paths to logo, icons and other drawings, relative to the repo root.

Take the values from the brand's own token file, never hand-pick them.

## This repo's add-ons (`build_grounded_chat.py`)

Built on the core, following the janportfolio design system. The theme file is the portfolio's, with 2 changes: `line` equals `card`, because the system draws no outlines, and the logo path: `assets/logo-full.svg` is a copy of the portfolio's `design/logos/logo-full.svg`.

- **Hero**: the site's plain menu bar with the repo's name in the coral pill, the headline that ends on the coral dot, and 2 turns of the tea example on one field. The 2 figures the guard replaced are struck through in coral text, which only ever means bad news. That strike is the one thing that moves.
- **Example check**: the card quotes `examples/grounded-kb`. The build stops if the example no longer says those lines.
- **Badges**: quiet pills with an icon and a word.
- **Turn path**: the core `flow`, with the loop between the model and the tools drawn in, and the reply on the coral tint.
- **Phone versions**: the hero and the turn path in one column, shown below 640px.
- **Footer**: the full logo, whose full stop is the coral dot.

## Build

From the repo root:

```bash
pip install -r scripts/readme-kit/requirements.txt
python3 scripts/readme-kit/build_grounded_chat.py
```

It writes `.github/readme/`. Commit the SVGs; GitHub serves them from there.

## Using it in another repo

1. Copy `kit.py`, `requirements.txt` and `.gitignore` into the repo.
2. Write `themes/<brand>.json` from that repo's tokens and logo files.
3. Write `build_<brand>.py`: call the core components, and add the brand's own pieces (its hero, its mascot or mark, its signature effect).
4. Build, then lay out the README with `picture()` markup, real Markdown for anything people read closely, and `<details>` for setup notes that most visitors skip.
5. Check both colour schemes on GitHub itself; a local Markdown preview does not apply GitHub's sanitiser.
