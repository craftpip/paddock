# Sharing on the Hub
about: What has to be in the repo, how you will send it, and how a new version gets out.
group: Share it
updated: 2027-01-02
first: an item that works from its folder ([testing at home](../testing/)), and a GitHub account.

> Warning: Signing in on the Hub and publishing aren’t open yet. The [publish page](../../hub/publish/) says so until they are. What is under “Get ready” you can do today.

Your work stays in your own GitHub repo. The Hub lists it after a person has looked at it, and keeps a copy of each version it approved.

## Get ready

### 1. The folder
Put these in one folder, or in the top folder of a repo:

- the item’s file: `.json` for a theme, an effect or a bubble, `.js` for a plugin
- [`paddock.json`](../paddock-json/), which says what it is
- a `LICENSE`, if you have one. It goes along to everybody who installs the item
- pictures, if you want. A theme, an effect and a bubble get a preview from the Hub. For a plugin, `screenshots` are all that people see of it

The [theme maker](../../hub/make/theme/) and the [bubble maker](../../hub/make/bubble/) give you a folder with the first two in it.

### 2. A licence
The Hub keeps copies and gives them to others, so the licence has to allow that. It is one of these, by its SPDX name: {{licences}}.

Is your item based on somebody else’s? Say so in `about`, and check that their licence allows it.

### 3. What doesn’t belong in the repo
Everything in a public repo can be read by everybody, older versions too. Leave out keys, passwords, addresses of your network and names of your devices. Look at your screenshots as well.

### 4. Put it on GitHub
```sh
cd ~/harbour
git init
git add .
git commit -m "Harbour 1.0.0"
```

Then make a public repo on GitHub and push to it. Try it once from there: give its address under **Install your own**.

## Send it
This is how it goes when publishing is open.

1. Press **Publish** on the item in Paddock, which opens the [publish page](../../hub/publish/), or open that page yourself. Paddock sends nothing by itself.
2. Sign in with GitHub. The Hub only reads who you are. It gets no right to change anything.
3. Give the repo’s address. For an item in a folder of it, open that folder on GitHub and copy its address.

The repo has to belong to your account, or to an organisation where you may write to it. The Hub reads the newest commit of the repo’s own branch, checks the files, and tells you at once when something isn’t in order. Then it waits for a person.

You see one of three states on the page:

| State | What it means |
|---|---|
| In review | It waits for a person to look at it |
| Published | It is on the Hub, and everybody can install it |
| Needs a change | You are told what has to change. Change it, give it a new version, and send it again |

[How review works](../review/) has the details.

## A new version
1. Change your files.
2. Give `version` a higher number in `paddock.json`, and the same number in a plugin’s header. A number that is on the Hub can’t be used twice.
3. Push, and send the address again.

People keep the version they have until the new one is approved. Then Paddock offers them the update. `id` and `type` stay as they are for good.

## Your name on the Hub
An item’s full name is your GitHub login and its `id`, such as `author/harbour`. It begins with the login of your first sign-in and stays, also when you change your login at GitHub later.
