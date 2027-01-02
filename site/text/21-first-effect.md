# Your first effect
about: A pattern over the terminal, from one line to a finished item.
group: Make your own
updated: 2027-01-02
first: a text editor, and a folder on a device that Paddock knows. To see it over a real terminal you need the next version of Paddock.

You will make Graph paper: a fine grid with a stronger one over it, in the colours of whatever theme is in use.

## 1. Begin with one layer
```sh
mkdir ~/graph-paper
```

An effect is a list of layers. Each is one pattern in one colour. Save this in the folder:

```json graph-paper.json
{
  "effect": 1,
  "layers": [
    { "colour": "text", "alpha": 0.04, "pattern": "grid", "size": 16, "width": 1 }
  ]
}
```

Read it like this: a `grid` in the theme’s `text` colour, 4% solid, with a line of 1 pixel every 16 pixels.

## 2. Say what it is
```json paddock.json
{
  "paddock": 1,
  "type": "effect",
  "id": "graph-paper",
  "name": "Graph paper",
  "version": "1.0.0",
  "about": "A fine grid, with a stronger line every fifth.",
  "file": "graph-paper.json",
  "licence": "MIT",
  "tags": ["grid", "calm"]
}
```

## 3. Add it to Paddock
1. Open **Settings**, **Look**, **Paddock Hub**, then **Installed**.
2. Under **Install your own**, type `~/graph-paper`, choose the device and press **Install**.
3. Press **Use**. The grid lies over every terminal.
4. How strong it looks, you set in **Settings**, **Look**, **Effect over the terminal**, with **Strength**: 20% to 150%.

## 4. Add a second layer
The first layer is at the bottom. This puts a wider grid in the accent colour over it:

```json graph-paper.json
{
  "effect": 1,
  "layers": [
    { "colour": "text", "alpha": 0.04, "pattern": "grid", "size": 16, "width": 1 },
    { "colour": "accent", "alpha": 0.07, "pattern": "grid", "size": 80, "width": 1 }
  ]
}
```

Give `version` in `paddock.json` the number `1.1.0`. Then open the effect in **Installed** and press **Update**.

## 5. Try it in two themes
The names `text` and `accent` are colours of the theme, so the grid fits each of them. Look at it in a dark and in a light theme. Can you still read small text easily? If not, lower `alpha`.

> Tip: For a pattern that lies over every line of text, stay below an `alpha` of 0.15.

## Next
- [Share it on the Hub](../sharing/)
- [The effect file](../effects/), with all patterns and limits
