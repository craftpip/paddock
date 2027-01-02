# How review works
about: What is checked by a program, what a person looks at, and why an item is refused or taken off.
group: Share it
updated: 2027-01-02

> Note: Sending items isn’t open yet. This is how it is built, so that you know what to expect.

## What happens to what you send
1. The Hub reads your repo at its newest commit, and keeps the number of that commit. Only that commit is reviewed. What you push later isn’t looked at until you send it again.
2. A program checks the form of everything: `paddock.json`, the item’s file, the plugin’s header. When something is wrong, you see the list at once, and nothing waits.
3. On the computer of the Hub’s owner, the files are fetched again at that commit. Nothing of them is run or installed. The full check is made once more, now also with the other items on the Hub, for example whether a theme is nearly the same as another.
4. A person reads the result, and the files. For a new version they also see what changed since the last one, and which permissions are new.
5. With a yes, the item is signed and added to the listing. You see “Published” after it is online.

There is no promise of how long that takes.

## What a person looks at
- Does it do what `about` says, and nothing else?
- For a plugin: what each permission is used for. Could it do with less?
- For a plugin: each script, line by line, and each host it reaches
- Can the code be read? Code that was made unreadable, or that loads other code from the internet, can’t be reviewed.
- Is it the author’s own work, or does it say whose it is?
- Can the pictures, the name and the text be shown to everybody?

## Why an item is refused
| Reason | What to do |
|---|---|
| A file doesn’t pass the checks | The message says which field. See [paddock.json](../paddock-json/#what-the-hub-says-when-something-is-wrong) |
| It asks for more than it needs | Take the smaller permission, such as `tabs:own` in place of `type`, and say in `why` what it is for |
| `why` doesn’t explain it | Write what the user gets from it, not what the permission is called |
| What it does can’t be seen from its code | Publish the readable code |
| It is somebody else’s work | Say so in `about`, and use a licence that fits theirs |
| It pretends to come from a company | Give it a name of its own |
| A theme can hardly be read, or is nearly the same as another | See [what the Hub checks](../themes/#what-the-hub-checks) |
| It does harm, or hides what it does | It isn’t taken |

“Needs a change” isn’t the end: change it, give it a higher `version`, and send it again.

## Why an item is taken off
When something bad is found later, or an author may not share what they shared, the Hub takes the item off. The reason is one sentence, which everybody who has the item sees. Paddock switches it off on their devices. An item that was taken off for good can’t be sent again.

## What a review doesn’t do
It is one person reading code. It can miss something. That is why Paddock shows the permissions and the scripts to you as well, and why a plugin can only do what you agreed to. Read [running it safely](../safe/).

## Report something
Each item’s page has **Report this item**. Use it when an item does harm, isn’t the author’s own work, or doesn’t do what it says.
