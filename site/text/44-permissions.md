# Permissions
about: What a plugin can do without asking, each of the eight permissions, and which one to take.
group: Reference
updated: 2027-01-02

A plugin runs in a closed-off page inside Paddock. What goes beyond its own panel it has to ask for, in `may` and `internet` in its header. Paddock shows the list before the plugin is added, and its server checks every request against what was agreed.

```json
"may": ["devices", "run", "notify"],
"internet": ["api.github.com"]
```

## Without any permission
- a panel of its own in the right sidebar: [`paddock.panel`](../api/#panel)
- commands in `Ctrl+P`: [`paddock.command`](../api/#command)
- text and buttons in the status bar: [`paddock.status`](../api/#status)
- a short message at the bottom: [`paddock.toast`](../api/#toast)
- keeping data on Paddock’s server: [`paddock.store`](../api/#store)
- the colours of the user’s theme

It can’t see tabs, terminals or devices, can’t use the internet and can’t reach the home network. Cookies, `localStorage` and Paddock’s own page are out of its reach too.

## All permissions
| `may` | What the user reads | Shown in red |
|---|---|---|
| `devices` | See your devices | no |
| `run` | Run its scripts on devices you tick | yes |
| `tabs` | See your tabs | no |
| `tabs:own` | Open tabs, and read and type only in those | yes |
| `read` | Read your terminals | yes |
| `type` | Type in your terminals | yes |
| `notify` | Send you notifications | no |
| `answer` | Answer your agents | no |

Each host under `internet` is shown as “Use api.github.com”.

### devices
Gives `paddock.devices()`: the names of the devices, whether they can be reached, and the names of the agents on them. No addresses and no logins.

Why to ask: “To show the name of each device.”

### run
Gives `paddock.run` and `paddock.last`, and lets scripts run by themselves with `every`. Only the scripts in the plugin’s file, only on the devices the user ticked, and never changed without asking. Needs `scripts` in the header. [Scripts and jobs](../scripts/) has the rest.

Why to ask: “To read how full the disk is. It changes nothing.”

### tabs
Gives `paddock.tabs`, `paddock.show` and `paddock.tabAction`, and the events `done`, `asks` and `front`, for all tabs. It sees names, folders, devices and whether an agent works or asks. It doesn’t see what is written in them.

Why to ask: “To list the agents that wait for an answer.”

### tabs:own
Gives `paddock.open` and `paddock.close`, and everything else about tabs, but only for the tabs the plugin opened itself: `tabs`, `show`, `read`, `type`, `tabAction` and the events. In such a tab it can run any command, so it is shown in red.

Why to ask: “To open a tab in which the tests run, and to read how they went.”

### read
Gives `paddock.read` for every terminal: all that is written there, also what should stay secret.

Why to ask: “To find web addresses in the tab in front.”

### type
Gives `paddock.type` for every terminal. Whoever can type can run any command.

Why to ask: “To send the prompt you tap to the tab in front.”

### notify
Gives `paddock.notify`, and lets a script send a notification. At most 4 an hour, always with the plugin’s name.

Why to ask: “To tell you when a limit is about to run out.”

### answer
Lets the plugin’s scripts leave a text for the user’s agents, which they get with `ask_plugin`. Only together with `run`.

Why to ask: “So that agents know how much room is left before a big build.”

## The internet
`internet` is a list of up to 10 full host names, such as `api.github.com`. Everything else is blocked.

- Only https, on its usual port. No `*`, no port, no IP address.
- No names of a home network: nothing that ends in `.local`, `.lan`, `.home`, `.internal`, `.localhost` or `.arpa`.
- The host has to allow requests from any origin (CORS). Does it not? Then let a script get the data on a device.
- Pictures may come from the same hosts. Scripts, styles and fonts from elsewhere don’t load.

```js
const answer = await fetch('https://api.github.com/repos/craftpip/paddock');
if (answer.ok) console.log((await answer.json()).open_issues_count);
```

> Warning: A plugin with `read` and an open way to the internet could send away what it reads. Ask for both only when it can’t be done otherwise, and expect to be asked about it in the review.

## Which one to take
| You want to | Take | Not |
|---|---|---|
| Read something on a device | `run` | a tab in which you type a command |
| Show a terminal to the user | `tabs:own` | `type` |
| Know whether an agent is done | `tabs` | `read` |
| Send a text to the tab in front | `type` | |
| Tell the user something while Paddock is open | `paddock.toast` | `notify` |
| Tell the user something at any time | `run` with `notify` | |

## When a plugin asks for more later
An update with a new permission, host or script, with a changed script or another name, is shown to the user first. Until they say yes, the old version goes on running. An update that asks for less, or for the same, needs no second yes.

## When it isn’t allowed
The call fails with an error that says what is missing:

```text
This plugin may not do that: add "type" to "may".
```

It is a mistake in the plugin, not something the user can allow on the spot.
