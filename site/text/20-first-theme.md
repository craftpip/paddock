# Your first theme
about: From an empty folder to your own colours in Paddock, in about 40 lines of JSON.
group: Make your own
updated: 2027-01-02
first: a text editor, and a folder on a device that Paddock knows. To see it in Paddock itself you need the next version; the [theme maker](../../hub/make/theme/) shows it now.

You will make a theme called Saddle room: warm, dark brown with a brass accent. In the end you have a folder with two files that Paddock can install and the Hub can list.

> Tip: The [theme maker](../../hub/make/theme/) makes the same two files with colour pickers. Writing them by hand once shows you what is in them.

## 1. Make the folder
```sh
mkdir ~/saddle-room
```

## 2. Write the colours
A theme has 12 colours for the page and 16 for the terminal. Each is written as `#rrggbb`. Save this in the folder:

```json saddle-room.json
{
  "theme": 1,
  "kind": "dark",
  "page": {
    "bg": "#1a1512", "side": "#15110e", "bar": "#221b17", "raise": "#30261f", "line": "#43352b",
    "text": "#efe4d6", "soft": "#cbbba8", "muted": "#a8957f",
    "accent": "#d9a441", "good": "#9dbb6f", "warn": "#e6c07a", "bad": "#e8836b"
  },
  "term": {
    "black": "#3a2e26", "red": "#e8836b", "green": "#9dbb6f", "yellow": "#e0b75c",
    "blue": "#86aecb", "magenta": "#cf9bb5", "cyan": "#7fc0ab", "white": "#d8c9b6",
    "brightBlack": "#8c7a68", "brightRed": "#f2a08c", "brightGreen": "#b6d08c", "brightYellow": "#eed08a",
    "brightBlue": "#a8c8df", "brightMagenta": "#e0b8cb", "brightCyan": "#a1d6c5", "brightWhite": "#f7efe4"
  }
}
```

Three things are easy to get wrong:

- `theme` is the number of the format, and always 1. It isn’t your version.
- `kind` is `dark` or `light`, and the background has to fit it.
- All 28 names have to be there, and no others. What each is for is in the [theme file](../themes/).

## 3. Say what it is
Every item has a `paddock.json` beside it:

```json paddock.json
{
  "paddock": 1,
  "type": "theme",
  "id": "saddle-room",
  "name": "Saddle room",
  "version": "1.0.0",
  "about": "Warm, dark brown, with a brass accent.",
  "file": "saddle-room.json",
  "licence": "MIT",
  "tags": ["dark", "warm"]
}
```

`id` is the name Paddock knows the theme by. Pick it well: it never changes. All the fields are in the [paddock.json reference](../paddock-json/).

## 4. Look at it
1. Open the [theme maker](../../hub/make/theme/) and press **Open a file**. Choose `saddle-room.json`.
2. You see Paddock in your colours. Under **Checks** it says what can’t be read well.

Try a mistake: give `muted` the colour `#5f5347`. The check then says:

```text
“muted” is 2.4:1 on “bg”. It needs 4.5:1.
```

That is the contrast between two colours. 1:1 is the same colour, 21:1 is black on white. The maker offers the nearest colour that passes.

## 5. Add it to Paddock
1. Open **Settings**, **Look**, **Paddock Hub**, then **Installed**.
2. Under **Install your own**, type `~/saddle-room` and choose the device the folder is on.
3. Press **Install**, say yes, then press **Use**.

Your Paddock is brown now, on all your devices.

## 6. Change it
1. Change a colour in `saddle-room.json`.
2. Give `version` in `paddock.json` a higher number, such as `1.0.1`.
3. Open the theme in **Installed** and press **Update**.

> Note: Paddock itself installs a theme whose colours are hard to read: it is your eyes. The Hub doesn’t list one. The limits are under [what the Hub checks](../themes/#what-the-hub-checks).

## Next
- [Share it on the Hub](../sharing/)
- [The theme file](../themes/), with what each colour is for
