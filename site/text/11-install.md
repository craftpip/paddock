# Install, update and remove
about: How to add something from the Hub, from a folder or from GitHub, keep it up to date, and take it away.
group: The Hub
updated: 2027-01-02
first: Paddock, and being signed in to it. Nothing else has to be installed.

{{not-yet}}

## Install something from the Hub
1. In Paddock, open **Settings**, **Look**, **Paddock Hub**.
2. Pick **Themes**, **Effects**, **Bubbles** or **Plugins**, or type a word in the search field.
3. Press an item. You see its pictures, its version, its author and its licence. For a plugin you also see **Permissions it needs**.
4. Press **Install**. Paddock gets the files and checks them.
5. For a plugin, read what it asks for. Does it bring scripts? Open each to read it, and tick the devices it may run on. Then press **Add plugin**.
6. For a theme, an effect or a bubble, press **Use**.

Plugins are also reached from **Settings**, **General**, **Paddock**, **Plugins**, and bubbles from the settings of the voice bubble.

> Tip: The themes marked “Comes with Paddock” are there already. For them the button says **Use** at once.

### Where it is then
What you install is on all your devices: every browser that is signed in to the same Paddock gets it by itself. A theme, an effect and a bubble are then also in their own lists in **Settings**.

You can have up to 200 items, and 40 of them can be plugins.

## Install from a folder or from GitHub
This is for your own work, and for items that aren’t on the Hub. The folder needs a [paddock.json](../paddock-json/).

1. Open **Settings**, **Look**, **Paddock Hub**, then **Installed**.
2. Under **Install your own**, type where it is:
   - a folder on one of your devices, such as `~/harbour`. Choose the device beside the button
   - or an address on GitHub, such as `https://github.com/author/repo`. For an item inside a folder, open that folder on GitHub and copy its address: `https://github.com/author/repo/tree/main/harbour`
3. Press **Install**.

Paddock says **Not reviewed**, because nobody at the Hub has looked at it. The files are checked for their form and size just the same.

> Warning: Anybody can put a plugin on GitHub. Read its code before you add one that nobody has reviewed, or ask somebody who can.

## Update
Nothing changes by itself. When the Hub has a newer version of something you have, **Installed** shows how many, for example “Installed (2)”.

1. Open the item in **Installed**.
2. Press **Update**.
3. Does a plugin ask for something new, or has a script changed? Then Paddock shows you exactly that, and asks. Otherwise it is updated at once.

For an item from a folder or from GitHub, **Update** reads the same place again. When nothing is new there, it says: “No change: … is still version …”. For a plugin added as a single file, use **Refresh** beside it in **Plugins**.

An update keeps what a plugin has saved, and the devices you ticked.

## Turn off and remove
- To stop using a theme, an effect or a bubble, press **Stop using** on its page, or choose another one.
- To turn a plugin off for a while, use its switch in **Settings**, **General**, **Paddock**, **Plugins**. Its scripts stop too. What it saved stays.
- To remove an item, open it in **Installed** and press **Remove**. It goes from all your devices.

> Warning: Removing a plugin also deletes what it has saved, such as your notes. That can’t be undone.

## Two items with the same id
- A new version takes the place of the one before, and Paddock says so first.
- A plugin from the Hub can’t take the place of another author’s plugin with the same `id`, because it would get all that one has saved. Remove that one first.

Something else went wrong? [Troubleshooting](../troubleshooting/) has the messages.
