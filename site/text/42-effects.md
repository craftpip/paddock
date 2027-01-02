# The effect file
about: The layers of an effect, its four patterns, and every limit.
group: Reference
updated: 2027-01-02

An effect is one small JSON file. It has no code and no CSS. New to this? Begin with [your first effect](../first-effect/).

It has up to six layers, and each is a pattern in one colour. How strong it looks, the user chooses in **Settings**, **Look**, **Effect over the terminal**, with **Strength**.

## The file
```json soft-lines.json
{ "effect": 1, "layers": [
  { "colour": "accent", "alpha": 0.08, "pattern": "lines", "size": 4, "width": 1, "angle": 0 }
] }
```

`effect` is the number of this format, always `1`. `layers` has 1 to 6 layers, and the first is at the bottom.

## A layer
| Name | What it can be |
|---|---|
| `colour` | One of the theme’s page colours, such as `accent` or `text`, or `#rrggbb`. With a name it fits every theme |
| `alpha` | How solid: 0 to 0.5 |
| `pattern` | `fill` (all of it), `lines`, `grid` or `dots` |
| `size` | From one line or dot to the next: 2 to 200 pixels. Not needed for `fill` |
| `width` | How thick a line is, or how wide a dot: 0.5 to 20 pixels. Not needed for `fill` |
| `angle` | 0 to 180 degrees. At 0 the lines lie flat. May be left out |

### The page’s colours by name
`bg`, `side`, `bar`, `raise`, `line`, `text`, `soft`, `muted`, `accent`, `good`, `warn` and `bad`. [Where you see each](../themes/#the-page-s-colours).

## The patterns

### fill
The whole terminal in one colour. Good to warm or cool it a little.

```json warmer.json
{ "effect": 1, "layers": [{ "colour": "#e0902a", "alpha": 0.06, "pattern": "fill" }] }
```

### lines
Parallel lines. `angle` turns them: 0 is flat, 90 upright, 45 slanted.

```json slanted.json
{ "effect": 1, "layers": [{ "colour": "text", "alpha": 0.05, "pattern": "lines", "size": 12, "width": 1, "angle": 45 }] }
```

### grid
Lines both ways. Where they cross, it isn’t darker.

```json squared.json
{ "effect": 1, "layers": [{ "colour": "text", "alpha": 0.05, "pattern": "grid", "size": 24, "width": 1 }] }
```

### dots
Round dots in rows. `width` is how wide a dot is.

```json dotted.json
{ "effect": 1, "layers": [{ "colour": "accent", "alpha": 0.14, "pattern": "dots", "size": 14, "width": 2 }] }
```

## Make it pleasant
- The text has to stay easy to read. Stay below an `alpha` of 0.15 for patterns that lie over every line.
- Try it in a dark and in a light theme.
- Effects that move, or that fit the letters of the font, can’t be made this way yet. The ones Paddock brings along are part of Paddock.

## When something is wrong
| Message | What to do |
|---|---|
| An effect has 1 to 6 layers. | Put some together, or take some out |
| A layer’s “colour” must be the name of a page colour, or #rrggbb. | `accent` and `#e9a66b` are right, `orange` isn’t |
| A layer’s “pattern” must be fill, lines, grid or dots. | One of the four, in small letters |
| A layer’s “alpha” must be a number from 0 to 0.5. | A number without quotes |
| “size” must be a number from 2 to 200. | Each pattern but `fill` needs `size` and `width` |

Next: [share it on the Hub](../sharing/).
