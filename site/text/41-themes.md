# The theme file
about: The 28 colours of a theme, where you see each, and what the Hub checks.
group: Reference
updated: 2027-01-02

A theme is one JSON file with 28 colours. New to this? Begin with [your first theme](../first-theme/), or with the [theme maker](../../hub/make/theme/), which shows Paddock in your colours and gives you the finished folder.

## The file
```json harbour.json
{ "theme": 1, "kind": "dark",
  "page": { "bg": "#101c26", "side": "#0c161f", "bar": "#15242f", "raise": "#1d3040", "line": "#2a4257", "text": "#dce7ec", "soft": "#b2c4ce", "muted": "#8aa1ae",
    "accent": "#e9a66b", "good": "#86c5a0", "warn": "#e8cf86", "bad": "#ec8f82" },
  "term": { "black": "#2a4050", "red": "#ec8f82", "green": "#86c5a0", "yellow": "#e8cf86", "blue": "#7fb4dc", "magenta": "#c6a3d8", "cyan": "#7cc8cc", "white": "#d3dfe5",
    "brightBlack": "#6d8797", "brightRed": "#f4ab9f", "brightGreen": "#a2d6b8", "brightYellow": "#f1dea6", "brightBlue": "#9fc8e7", "brightMagenta": "#d8bde5", "brightCyan": "#9ddadc", "brightWhite": "#f0f6f8" } }
```

| Name | What it is |
|---|---|
| `theme` | The number of this format, always `1` |
| `kind` | `dark` or `light`. Paddock and its plugins use it to pick what fits, for example the text on a coloured button |
| `page` | The 12 colours of Paddock’s own page |
| `term` | The 16 colours of the terminal |

All 28 colours have to be there, each as `#rrggbb`, and nothing else. Short forms such as `#fff`, names such as `red` and colours with transparency aren’t taken.

## The page’s colours

| Colour | Where you see it |
|---|---|
| `bg` | The page and the terminal |
| `side` | The sidebar and the row of tabs |
| `bar` | Menus and bars |
| `raise` | Buttons, and what is picked |
| `line` | Lines between parts |
| `text`, `soft`, `muted` | The text, quieter text, and the quietest |
| `accent` | The colour that stands out |
| `good`, `warn`, `bad` | Went well, needs a look, went wrong |

## The terminal’s colours
Programs in a terminal pick from 16 colours by number, and you say how each looks. There is no colour for the terminal’s background or its plain text: those are `bg` and `text` of the page.

| Colour | What programs often use it for |
|---|---|
| `red`, `brightRed` | Errors, and lines that were removed |
| `green`, `brightGreen` | What went well, and lines that were added |
| `yellow`, `brightYellow` | Warnings |
| `blue`, `magenta`, `cyan` and their bright ones | Folders, links, names in code |
| `black` | Backgrounds of marked text. The only one without a check, because it is seldom used for text |
| `white` | Quiet text, and backgrounds |
| `brightBlack` | Comments and hints. It is a grey, so don’t make it too dark |
| `brightWhite` | Text that stands out |

## What the Hub checks
Paddock itself installs a theme whose colours are hard to read. The Hub doesn’t list it. The theme maker checks the same.

The numbers are contrast, as in the web’s own rules (WCAG): 1:1 is the same colour, 21:1 is black on white.

- `text` is at least 7:1 on `bg`, and 4.5:1 on `side`, `bar` and `raise`
- `soft`, `muted`, `accent`, `good`, `warn` and `bad` are at least 4.5:1 on `bg`, and 3:1 on `side`, `bar` and `raise`
- `red` to `cyan` are at least 4.5:1 on `bg`, their bright ones 3:1, `white` and `brightBlack` 2.5:1
- Red and green can be told apart, and so can any two of the six: at least 0.05 and 0.04 in the OKLab colour space
- A dark theme has a dark background, a light one a light background
- It isn’t nearly the same as one that is on the Hub already

| Message | What to do |
|---|---|
| “muted” is 2.4:1 on “bg”. It needs 4.5:1. | Make it lighter in a dark theme, darker in a light one. The maker offers the nearest colour that passes |
| “red” and “green” can hardly be told apart (…). | Move one of them to another hue, or make one clearly lighter |
| This theme says it is dark, but its background is light. | Change `kind` |
| It is nearly the same as “…”. | Look at that one. Is yours really another theme? |

### What Paddock says
| Message | What to do |
|---|---|
| The theme’s “kind” must be dark or light. | One of the two, in small letters |
| The theme’s colour “…” in “…” is missing, or isn’t written as #rrggbb. | It names the colour and its group, `page` or `term` |

## For people
Publish your own work. Is it based on somebody else’s? Then say so in `about`, and check that the licence allows it. Don’t name a theme as if a company had made it.

Next: [share it on the Hub](../sharing/).
