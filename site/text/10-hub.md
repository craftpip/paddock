# What the Hub is
about: Where the Hub’s items come from, who looks at them, and what Paddock checks before it adds one.
group: The Hub
updated: 2027-01-02

The Paddock Hub is a list of themes, effects, bubbles and plugins that people made for Paddock. You see it on [this website](../../hub/) and in Paddock itself, under **Settings**, **Look**, **Paddock Hub**.

{{not-yet}}

## How an item gets there
1. Somebody makes it and keeps it in a public GitHub repo of their own.
2. They send the repo’s address to the Hub. The Hub keeps the exact commit that was sent.
3. A program checks the files: their form, their size, and that `paddock.json` and a plugin’s own header say the same.
4. A person looks at it. For a plugin that means its code, its scripts and what it asks for.
5. Said yes to? Then that version is signed, and the Hub keeps a copy of its files.

A new version goes the same way again. More in [how review works](../review/).

> Note: Steps 2 to 4 are for other people’s items. Signing in and sending aren’t open yet, so all items on the Hub today are Paddock’s own.

## What is on the Hub
The Hub is a public repo on GitHub with plain files, [craftpip/paddock-hub](https://github.com/craftpip/paddock-hub). This website and Paddock read them from there:

- `index.json` is the listing: each item with its author, version, permissions, files and their sums
- `items/<author>/<id>/<version>/` has the files of that version
- a signature for each item, made with a key that isn’t in the repo

An item’s full name is its author and its `id`, such as `craftpip/harbour`.

## How Paddock checks an item
Before it adds anything from the Hub, your Paddock server:

1. gets the listing, and the files that belong to the item
2. checks the item’s Ed25519 signature with the Hub’s public key, which is built into Paddock
3. checks the size and the SHA-256 sum of each file against what was signed
4. checks that `paddock.json` says the same as the listing
5. checks the item’s file itself, as it does for one from your own folder

If any of these is wrong, nothing is installed. So somebody who could change the repo or the website, or sits between you and it, still can’t slip you another file. They would need the key that signs, and that stays on the computer of the Hub’s owner.

## What each kind can do

| Kind | What it is | What it can do |
|---|---|---|
| Theme | 28 colours | Change how Paddock looks. Nothing else |
| Effect | Up to 6 still patterns | Lie over the terminal. Nothing else |
| Bubble | Up to 40 flat shapes | Be drawn while you talk. Nothing else |
| Plugin | A program in one file | What you agreed to, and nothing more |

A plugin runs in a closed-off page. It can’t reach Paddock’s page, your sign-in, cookies or your home network. Each thing it asks for goes to Paddock’s server, which checks it against what you agreed to. [All permissions](../permissions/).

> Warning: A review lowers the risk. It doesn’t prove that a plugin is safe. A plugin that may run scripts or type in your terminals can do there all that you can. Add one only if you trust where it comes from.

## When something turns out to be bad
The Hub takes the item off. Every Paddock looks at the listing every 6 hours, a minute after it starts, and whenever you open the Hub. If something you have was taken off, Paddock:

- switches it off on all your devices
- tells you once, with the reason: “… was switched off”
- keeps it in **Installed** with a red border, where you can remove it

It can’t be turned on again. Found something yourself? Use **Report this item** on its page.

## What the Hub learns about you
- The website has no tracking. It and the Hub’s files come from GitHub, and nothing comes from anywhere else. Its search runs in your browser.
- Paddock’s server gets the listing and the files. It doesn’t send which items you have.
- GitHub’s servers see the address a request comes from, as every website does.

## What it costs
Nothing. All items are free, and each has a licence that lets others share copies. Sponsors get no better place in the lists and no easier review.
