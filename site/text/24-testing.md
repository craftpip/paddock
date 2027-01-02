# Testing at home
about: How to try an item the way others will get it, and what to look at before you share it.
group: Make your own
updated: 2027-01-02
first: a folder with the item’s file and its [paddock.json](../paddock-json/).

{{not-yet}}

## Install it from its folder
1. Open **Settings**, **Look**, **Paddock Hub**, then **Installed**.
2. Under **Install your own**, type the folder, such as `~/harbour`, and choose its device.
3. Press **Install**.

Paddock reads `paddock.json` and only the files it names. It checks them as it checks an item from the Hub, without the signature, and says what is wrong in one sentence. Each sentence is explained in the [paddock.json reference](../paddock-json/#what-paddock-says-when-something-is-wrong).

## Try a change
1. Change the file.
2. Give `version` a higher number in `paddock.json`. For a plugin, give it the same number in its header.
3. Open the item in **Installed** and press **Update**.

> Tip: While you work on a plugin, adding the single file is quicker: **Settings**, **General**, **Paddock**, **Plugins**, **Your own**. Then **Refresh** reads it again. Install the folder at the end.

## Try it from GitHub
Push the folder to a public repo and give its address in place of the folder. This finds what a folder on your own computer hides: a file you forgot to commit, a wrong branch, a repo that isn’t public.

Paddock asks GitHub for the newest commit of the branch, and gets all files at that commit. Without an account, GitHub allows a limited number of requests an hour. When they are used up, Paddock says: “GitHub wants no more requests from here for now. Try again in an hour.”

## Check it before you share it

### A theme
- The [theme maker](../../hub/make/theme/) checks it as strictly as the Hub does. Paddock itself doesn’t check contrast.
- Look at a terminal with coloured output, at **Settings**, and at a tab that glows.

### An effect
- Read a page of small text with it, in a dark and in a light theme, with **Strength** at 100%.

### A bubble
- Look at each state: waiting, hearing, working, speaking.
- Look from the side, from above and from below, and at the size of a thumbnail.

### A plugin
- On a phone, or in a window 360 pixels wide. There is no status bar there, so is everything reached by a command or the panel?
- In a dark and in a light theme
- With Paddock open in two browsers at once: the plugin then runs twice
- With a device switched off
- Turned off and on again, and after a reload of the page
- With nothing saved yet, as on the first day

## Test without touching your own Paddock
You can run a second Paddock from its source, with data of its own. In Paddock’s folder:

```sh
node scripts/own.js bash
```

Everything started in that shell has its own temporary folder and its own tmux server. Both are deleted when the shell ends. It needs the source and a built server, so it is meant for people who work on Paddock itself.

## Next
[Share it on the Hub](../sharing/)
