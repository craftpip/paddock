# Troubleshooting
about: What the messages mean and what to do, from installing to plugins that don’t run.
group: Help
updated: 2027-01-02

Paddock says what is wrong in one sentence. Search for its words here, with the search at the top.

## The Hub and installing

| What you see | Why | What to do |
|---|---|---|
| There is no **Paddock Hub** in **Settings** | Your Paddock is the public version, which doesn’t have it yet | Wait for the next version |
| The Hub isn’t open yet, or can’t be reached now. What you have installed goes on working. | Your server can’t reach paddock.prrr.in | Check that the server has internet, then press **Try again** |
| The Hub’s list is for a newer Paddock. Update Paddock to see it. | The list has a newer form | Update Paddock |
| A file on the Hub isn’t the one that was signed. Nothing was installed. | A file differs from what was approved. Perhaps the Hub changed just now | Try again in some minutes. Does it stay? Report it on [GitHub](https://github.com/craftpip/paddock-hub/issues) |
| That was too long ago. Look at it again. | You looked at the item more than 15 minutes ago, and then said yes | Open it again, and install it |
| This needs Paddock … or newer. Yours is …. | The item uses something your version doesn’t have | Update Paddock |
| You have another plugin with this id. Remove that one first: it would hand over all it has saved. | Two authors use the same `id` | Keep one of them |
| 200 things from the Hub and elsewhere is the most. | There is no room for more | Remove what you don’t use |

Messages about `paddock.json` are in [its reference](../paddock-json/#what-paddock-says-when-something-is-wrong).

## Folders and GitHub

| What you see | What to do |
|---|---|
| The folder has to begin with / or ~/. | Write the whole path, such as `~/harbour` |
| There is no such folder on …. | Did you choose the device the folder is on? |
| … can’t be reached. | The device is off or away |
| That isn’t the address of a GitHub repo. … | Copy it from the browser’s address bar, without what comes after `?` |
| … isn’t there, or isn’t public. | Check the name, the branch and the folder. A private repo can’t be read |
| … has moved on GitHub. Open it there, and use its new address. | The repo was renamed, or given to somebody else |
| GitHub wants no more requests from here for now. Try again in an hour. | GitHub counts requests without an account. Wait, or use a folder |

## Themes, effects and bubbles

### It is installed, but nothing looks different
Installing isn’t using. Open it in **Installed** and press **Use**.

### An effect can’t be seen
Look at **Strength** in **Settings**, **Look**, **Effect over the terminal**. A layer with the colour `bg` can’t be seen on the background either.

### The colours in the terminal are wrong
Some programs bring their own colours instead of the 16 of the theme. Look in the settings of that program for “terminal colours” or “ANSI”.

### The colours on another device are older
That browser gets the new ones when it reaches Paddock again. Reload the page.

## Plugins

### It isn’t in the status bar
- The status bar is only on computers, not on phones.
- Is the plugin on? Look at its switch in **Settings**, **General**, **Paddock**, **Plugins**.
- Does it say “Something went wrong in it: …” there? That is a mistake in the plugin. Tell its author.

### Its scripts don’t run
Look at **Last runs** below it in **Plugins**.

- “No device ticked: its scripts run nowhere”: press **Devices** and tick one.
- “its address changed, so tick it again”: the device has another address than when you ticked it. Paddock asks again, because it could be another computer.
- A run with an error shows what the script said. Often the program it needs isn’t on that device.
- After 3 failures it waits longer each time, up to an hour.

[All messages of scripts](../scripts/#when-something-is-wrong).

### No notification comes
Notifications come where you let agents message you. Look at **Notifications** in **Settings**, **General**, on that device. A plugin can send 4 an hour, and the same words once an hour.

### It was switched off by itself
The Hub took it off. The reason is on its page in **Installed**. You can remove it there.

### Refresh finds nothing new
Paddock reads the file it was added from. Did you save it there? When the device has another address now, or the file moved, it asks where the file is.

## While making a plugin

| What you see | What to do |
|---|---|
| This isn’t a Paddock plugin: it doesn’t begin with a paddock-plugin comment. | Nothing may stand before the comment |
| The paddock-plugin comment at the top isn’t valid JSON. | Names and texts need straight quotes, and there is no comma after the last entry |
| This Paddock doesn’t know “…” in the paddock-plugin comment. | Correct the name. [All names](../api/#the-header) |
| “may” can only have: …. | Check the spelling: it is `tabs:own` |
| “internet” must be at most 10 full host names, such as api.github.com. | No `https://`, no path, no port |
| await is only valid in async functions | The code is a plain script. Put it in an `async` function |
| A request to the internet fails | The host isn’t in `internet`, or it doesn’t allow other origins (CORS). The browser’s console says which |
| This plugin may not do that: add "…" to "may". | Add it, and say why in `paddock.json` |

## Still stuck?
Ask on GitHub, with what you did, what you saw and your version of Paddock: [Paddock](https://github.com/craftpip/paddock/issues) for the program, [Paddock Hub](https://github.com/craftpip/paddock-hub/issues) for this website and its items. Look over your text first: leave out keys, addresses and names of devices.
