# paddock.json
about: Every field of the file that describes an item, its limits, and what each message means.
group: Reference
updated: 2027-01-02

Each item is a folder with a `paddock.json` in it. Paddock reads it when it installs the item, and the Hub when it is sent.

## The whole file
A theme, an effect and a bubble need this much:

```json paddock.json
{
  "paddock": 1,
  "type": "theme",
  "id": "harbour",
  "name": "Harbour",
  "version": "1.0.0",
  "about": "Dark blue, with the orange of a harbour lamp.",
  "file": "harbour.json",
  "licence": "MIT"
}
```

A plugin with everything in it:

```json paddock.json
{
  "paddock": 1,
  "type": "plugin",
  "id": "disk-watch",
  "name": "Disk watch",
  "version": "1.2.0",
  "about": "How full the disks of your devices are.",
  "file": "disk-watch.js",
  "licence": "MIT",
  "icon": "icon.png",
  "screenshots": ["pictures/panel.png", "pictures/phone.webp"],
  "tags": ["devices", "disk"],
  "needs": "0.1.0",
  "why": {
    "devices": "To show the name of each device.",
    "run": "To read how full its disk is."
  }
}
```

It is plain JSON in UTF-8, 64 KB at most: no comments, and no comma after the last entry. A name that isn’t listed here is refused, so a typing mistake is found at once.

## Fields that have to be there
| Field | What it is | Limits |
|---|---|---|
| `paddock` | The number of this format | Always `1` |
| `type` | What kind of item it is | `theme`, `effect`, `bubble` or `plugin` |
| `id` | Its short name. It never changes | 2 to 40 small letters, digits and dashes. A plugin’s begins with a letter |
| `name` | What people see | 1 to 40 letters, on one line |
| `version` | The number of this version | Three numbers, such as `1.2.3`. No zeros in front, and nothing behind, such as `-beta` |
| `about` | One line on what it is | 1 to 160 letters |
| `file` | The item’s own file | A path inside the folder. Ends in `.json`, for a plugin in `.js`. 1 MB at most, a bubble 64 KB |
| `licence` | The SPDX name of its licence | Written with a c. On the Hub, one of [these](#licences) |

## Fields that can be left out
| Field | What it is | Limits |
|---|---|---|
| `icon` | A small picture | PNG or WebP, 256 KB at most |
| `screenshots` | Pictures of it, the best one first | Up to 6 different PNG or WebP files, 1 MB each |
| `tags` | Words to find it by | Up to 5. On the Hub: small letters, digits, spaces and dashes, 24 letters at most, each word once |
| `needs` | The oldest version of Paddock it works with | Three numbers, such as `0.1.0` |
| `why` | Why a plugin needs each permission | Only for plugins. One sentence each, 200 letters at most |

### why
A plugin’s permissions are read from its own header, never from here. `why` has one sentence for each of them, under the same name. For the internet there is either one entry for all hosts, or one for each:

```json
"why": {
  "type": "It sends the prompt you tap to the tab in front.",
  "internet": "It reads the weather."
}
```

```json
"why": {
  "api.github.com": "To read how many issues are open.",
  "api.open-meteo.com": "To read the weather."
}
```

The user reads these sentences beside the permissions before they agree. Write what they get from it.

### Paths
- They are inside the folder: no `..`, and no `/` in front.
- The Hub takes only letters without accents, digits, dots, dashes and underscores in them, and no name that begins with a dot.
- A link in the folder may only lead to another file in the folder.

### Licences
On the Hub the licence has to let others share copies. These are taken: {{licences}}.

Paddock itself takes any SPDX name for an item from your own folder.

## A plugin says some things twice
A plugin also has a header in its own file. `id` and `version` must be the same in both. `name` and `about` may differ, but why should they?

## What Paddock says when something is wrong
These come up when you install a folder, a GitHub address or an item from the Hub. Nothing is installed then.

| Message | What to do |
|---|---|
| paddock.json isn’t valid JSON. | Look for a missing comma, a comma too many, or curly quotes in place of `"` |
| paddock.json has “…”, which this Paddock doesn’t know. | Correct the name, or take it out. “license” is a common one: here it is `licence` |
| “paddock” in paddock.json must be 1. Another number is for another version of Paddock. | Write `1`. It isn’t the version of your item |
| “type” in paddock.json must be one of: theme, effect, bubble, plugin. | One of the four, in small letters |
| “id” in paddock.json must be 2 to 40 small letters, digits or dashes. | No capitals, spaces or underscores |
| “version” in paddock.json must be three numbers, such as 1.0.0. | `1.0` has one too few, `v1.0.0` a letter too many |
| “about” in paddock.json must have 1 to 160 letters, on one line. | Shorten it. The details belong in the repo’s README |
| “file” in paddock.json must be a path inside its folder, without “..” or a / in front. | Put the file beside `paddock.json` and write only its name |
| “file” of a theme must end in .json. | For a plugin, in `.js` |
| “licence” in paddock.json must be an SPDX name, such as MIT. | “MIT License” isn’t one, `MIT` is |
| “needs” in paddock.json must be a version of Paddock, such as 0.5.0. | Three numbers, without “>=” |
| This needs Paddock … or newer. Yours is …. | Update Paddock, or lower `needs` if it works with yours |
| Only a plugin has “why” in paddock.json. | Take `why` out |
| “why” in paddock.json must say why the plugin needs “…”. | Add a sentence under that name |
| “why” in paddock.json must say why the plugin uses the internet, under “internet” or “…”. | Add one of the two |
| “why” in paddock.json is about “…”, which the plugin doesn’t ask for. | Take that sentence out, or ask for the permission in the header |
| The plugin’s own “version” is “…”, and in paddock.json it is “…”. They must be the same. | Change the older one |
| … isn’t a PNG or WebP picture. | Save it again as PNG or WebP. A new ending isn’t enough |
| There is no such folder on …. | Check the path and the device you chose |
| … isn’t in that folder. | A file named in `paddock.json` is missing, or `paddock.json` itself |
| … is a link out of the folder. | Put the file itself in the folder |
| … is too large. | See the limits above |
| There is something else now: …. | The folder holds another item than the one you update. Install it as a new one |

## What the Hub says when something is wrong
The Hub checks the same and a little more, because others get what it lists.

| What | More than Paddock asks for |
|---|---|
| Licence | One that lets others share copies |
| Paths | Plain letters only, see [paths](#paths) |
| Tags | Small letters, 24 at most, none twice |
| Themes | Contrast, colours that can be told apart, and not nearly the same as another |
| Version | Not one that is on the Hub already: “… is on the Hub already. Give “version” a higher number.” |
| Type | An `id` can’t become another type later |

## Read it from a program
[FORMAT.md](https://github.com/craftpip/paddock-hub/blob/main/FORMAT.md) has the formats as they are agreed between Paddock and the Hub, the listing and its signatures included.
