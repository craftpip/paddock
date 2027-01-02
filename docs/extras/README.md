# Paddock extras

Free wallpapers, terminal fonts and themes for Paddock. GitHub Pages serves this folder; Paddock reads `extras.json` and downloads a file only when someone picks it. Nothing here is sold, and nothing here is code.

To add one, put its files here, add a line to `extras.json`, and run `npm test`, which checks it.

| | Files | In `extras.json` |
| --- | --- | --- |
| Wallpaper | `wallpapers/<id>.webp`, at most 600 KB, and a small square of it, `thumbs/<id>.webp` | `id`, `name`, `by`, `license`. A set has `files` too: which picture is for `phone-dark`, `phone-light`, `desktop-dark` and `desktop-light`; leave out those that use another one's |
| Theme | none | `id`, `name`, `kind` (`dark` or `light`), `page` (12 colours) and `term` (16 colours) as in `ui/themes.js`, `by`, `license` |
| Font | `fonts/<file>.woff2`, monospaced, at most 1 MB; its licence in `fonts/LICENSES.txt` | `name`, `group`, `file`, `weights`, `size`, `lines`, as in `ui/app.js` |

Add only what its licence lets you give away, and say who made it.
