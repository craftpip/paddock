# The plugin API
about: Every call of the object paddock: what it needs, what it gives back, when it fails, with an example.
group: Reference
updated: 2027-01-02
first: a plugin that runs. [Your first plugin](../first-plugin/) gets you there.

A plugin’s code finds one object, `paddock`. All its calls that give something back return a promise, so use `await` or `then`.

> Note: The code runs as a plain script and not as a module. `await` works only inside an `async` function, and there is no `import`. The examples below stand inside one:

```js
async function start() {
  // the examples on this page
}
start();
```

## All calls
| Call | Needs | What it does |
|---|---|---|
| [`command`](#command) | nothing | A command in `Ctrl+P` |
| [`status`](#status) | nothing | Text or a button in the status bar |
| [`tabAction`](#tabaction) | `tabs` or `tabs:own` | A line in a tab’s menu |
| [`panel.open`, `panel.close`](#panel) | nothing | The plugin’s own page, at the right |
| [`toast`](#toast) | nothing | A short message |
| [`store.get`, `store.set`, `store.keys`](#store) | nothing | Data that stays |
| [`tabs`](#tabs) | `tabs` or `tabs:own` | The open tabs |
| [`show`](#show) | `tabs` or `tabs:own` | Brings a tab to the front |
| [`open`, `close`](#open-and-close) | `tabs:own` | Tabs of its own |
| [`read`](#read) | `read` or `tabs:own` | The text of a terminal |
| [`type`](#type) | `type` or `tabs:own` | Types in a terminal |
| [`devices`](#devices) | `devices` | The devices and their agents |
| [`run`, `last`](#run-and-last) | `run` | Scripts on devices |
| [`notify`](#notify) | `notify` | A notification |
| [`on`](#on) | depends | Calls you when something happens |

## The header
The file begins with a comment that holds JSON:

```js
/* paddock-plugin
{ "id": "hello", "name": "Hello", "version": "1.0.0", "api": 2, "by": "Your name",
  "about": "One line on what it does.", "may": ["tabs"], "internet": ["api.github.com"] } */
```

| Name | What it is | Limits |
|---|---|---|
| `id` | Its short name. The same `id` takes the place of an older version | 2 to 40 small letters, digits and dashes, a letter first |
| `name` | What people see | Needed. 40 letters |
| `version` | Its version | 20 letters. On the Hub, three numbers |
| `api` | The version of this interface | Always `2` for a new plugin |
| `by` | Who made it | 40 letters |
| `about` | One line on what it does | 200 letters |
| `may` | [Permissions](../permissions/) | Only known ones |
| `internet` | Hosts it may reach | 10 |
| `scripts` | [Scripts](../scripts/) | 10 |

Paddock refuses a header with a name it doesn’t know, and a file of more than 1 MB.

## What others see of it

### command
`paddock.command({ id, title, hint, run })` puts a command in `Ctrl+P`. It is also found on a phone.

| Name | What it is |
|---|---|
| `id` | Your own name for it. The same `id` again changes the command |
| `title` | What the user reads and searches. 60 letters |
| `hint` | Quieter text beside it. 80 letters. Can be left out |
| `run` | The function that runs |

Gives back an object with `set({ … })`, which changes some of it, and `remove()`.

```js
const hello = paddock.command({ id: 'hi', title: 'Say hello', hint: 'Just a test', run: () => paddock.toast('Hello') });
await hello.set({ title: 'Say hello again' });
```

At most 30 at once. Longer texts are cut.

### status
`paddock.status({ id, text, title, run })` puts a text in the status bar. With `run` it is a button. `text` has 40 letters, `title` is shown when the mouse rests on it.

```js
const item = paddock.status({ id: 'n', text: '0 done', title: 'Show the list', run: () => paddock.panel.open('Done') });
await item.set({ text: '1 done' });
```

Gives back `set` and `remove`, as above. At most 3 at once. The status bar is only on computers, so everything in it must also be reached by a command.

### tabAction
`paddock.tabAction({ id, title, run })` puts a line in the menu of every tab. Needs `tabs`. With only `tabs:own` it is in the menus of the plugin’s own tabs.

`run` gets the [tab](#tabs) whose menu was open. Gives back `set` and `remove`. At most 6 at once.

```js
paddock.tabAction({ id: 'where', title: 'Where is this?', run: (tab) => paddock.toast(`${tab.folder} on ${tab.deviceName}`) });
```

### panel
The plugin’s page, `document.body`, is its panel: a tab in the right sidebar beside Files and Tasks. It is 260 to 720 pixels wide, as the user drags it, and the whole width on a phone.

`paddock.panel.open(title)` shows it, `paddock.panel.close()` closes it. The title has 40 letters. Left out, it is the plugin’s name.

```js
document.body.textContent = 'Nothing to do.';
await paddock.panel.open('My list');
await paddock.panel.close();
```

The page goes on running while the panel is closed. To hear that the user closed it, use [`panelclose`](#on).

### toast
`paddock.toast(text)` shows a short message with the plugin’s name before it. 160 letters.

```js
await paddock.toast('Saved');
```

## Data that stays

### store
Kept on Paddock’s server, and so the same on all devices. Each plugin sees only its own.

| Call | What it does |
|---|---|
| `store.get(key)` | The value, or `null` when there is none |
| `store.set(key, value)` | Keeps anything that can be JSON. `null` takes it away |
| `store.keys()` | The names, in order of the alphabet |

```js
await paddock.store.set('settings', { sound: true });
const settings = await paddock.store.get('settings'); // { sound: true }
const names = await paddock.store.keys();             // ['settings']
await paddock.store.set('settings', null);
```

- A name has 1 to 100 letters. 1 MB under one name, 1,000 names, 10 MB in all.
- Each name is saved whole. Two open pages that write the same one overwrite each other, so keep apart what changes apart.
- `localStorage` and cookies don’t work in a plugin.

## Tabs and terminals

### tabs
`paddock.tabs()` gives a list. With only `tabs:own`, just the plugin’s own tabs.

| Name | What it is |
|---|---|
| `id` | The tab’s id, for the other calls |
| `name` | What is on the tab |
| `agent` | The agent in it, such as `claude`, or `shell` |
| `device`, `deviceName` | The id and name of its device |
| `folder` | The folder it was opened in |
| `project` | The name of its project, or an empty text |
| `front` | Whether it is the tab in front |
| `working` | Whether its agent works just now |
| `asks` | Whether its agent asks something and waits |
| `unread` | Whether something happened that the user hasn’t seen |
| `own` | Whether this plugin opened it |

```js
const tabs = await paddock.tabs();
const busy = tabs.filter((tab) => tab.working).map((tab) => tab.name);
```

Artifacts aren’t in the list.

### show
`paddock.show(id)` brings a tab to the front.

```js
const [first] = await paddock.tabs();
if (first) await paddock.show(first.id);
```

Fails with “No such tab.” when it is closed already.

### open and close
`paddock.open({ device, folder, agent, title, front })` opens a tab that is the plugin’s own, and gives back its id. Everything can be left out.

| Name | What it is | Left out |
|---|---|---|
| `device` | The id of a device | That of the tab in front |
| `folder` | A folder on it, such as `~/work` | The home folder |
| `agent` | An agent on that device, such as `claude` | `shell`, a plain terminal |
| `title` | The tab’s name, 60 letters | Paddock picks one |
| `front` | `false` leaves it behind the others | It comes to the front |

`paddock.close(id)` closes one of its own tabs, with all that runs in it.

```js
const own = await paddock.open({ title: 'Tests', front: false });
await paddock.type(own, 'echo ready');
await paddock.close(own);
```

- At most 12 at once: “A plugin can have 12 tabs open at most.”
- A tab stays the plugin’s own after a reload, and when the user closes and reopens it. Then it has a new id: find it with `tabs()`.
- `close` fails when the device can’t be reached, because the program would go on there with nobody to see it.

### read
`paddock.read(id, lines)` gives the last lines of a terminal as text. 200 when `lines` is left out, 2,000 at most. `null` as the id is the tab in front.

```js
const text = await paddock.read(null, 50);
const errors = text.split('\n').filter((line) => /error/i.test(line));
```

What a terminal shows is untrusted: programs, web pages and agents write in it.

### type
`paddock.type(id, text, enter)` types in a terminal and presses Enter. With `false` at the end it doesn’t. `null` is the tab in front. 1 to 20,000 letters at once.

```js
await paddock.type(null, 'echo "Run the tests"');
await paddock.type(null, 'not yet', false);
```

> Warning: Never type something in a terminal that came from the internet or from another terminal, unless the user has read it and pressed a button.

## Devices, scripts and notifications

### devices
`paddock.devices()` gives a list of the user’s devices. It asks each of them, which can take some seconds.

| Name | What it is |
|---|---|
| `id`, `name` | Which one it is |
| `container` | Whether it is a container |
| `online` | Whether it answers |
| `agents` | The agents on it: `{ id, name }` |
| `ticked` | Only with `run`: whether the scripts may run there |

```js
const devices = await paddock.devices();
const ready = devices.filter((device) => device.online && device.ticked);
```

### run and last
`paddock.run(name, { device, input })` runs one of the plugin’s own scripts now and waits for it. `paddock.last(name, { device })` gives the last answer without running anything, or `null`.

`input` is what the script reads from its standard input: a text, or anything else, which becomes JSON. 100 KB at most.

Both give the same:

| Name | What it is |
|---|---|
| `script`, `device` | Which script, and the id of the device |
| `ok` | Whether it ended with code 0 |
| `out` | What it printed, 1 MB at most |
| `error` | Why it isn’t `ok`, or an empty text |
| `at` | When it began, in milliseconds since 1970 |
| `ms` | How long it took |

```js
for (const device of await paddock.devices()) {
  if (!device.ticked) continue;
  const last = await paddock.last('free', { device: device.id });
  if (last?.ok) document.body.append(`${device.name}: ${last.out}`);
}
```

```js
const here = (await paddock.devices()).find((device) => device.ticked);
try {
  const answer = await paddock.run('free', { device: here.id });
  paddock.toast(answer.ok ? answer.out : answer.error);
} catch (error) {
  paddock.toast(error.message); // not ticked, too soon, or turned off
}
```

A script that fails gives an answer with `ok: false`. A run that Paddock refuses is an error. The rules are in [scripts and jobs](../scripts/#when-a-script-may-run).

### notify
`paddock.notify({ title, text })` sends the user a notification. `title` is needed and has 80 letters at most, `text` 300.

```js
const sent = await paddock.notify({ title: 'The build is ready', text: 'It took 12 minutes' });
```

- Gives back `true`, or `false` when the same words went out less than an hour ago.
- At most 4 an hour for a plugin, its scripts included. One more fails: “A plugin can send 4 notifications an hour. Again in … minutes.”
- It comes where the user lets agents message them. A press on it opens Paddock, not the plugin.

## on
`paddock.on(what, run)` calls your function when something happens. It gives back a function that stops it.

| `what` | When | What your function gets | Needs |
|---|---|---|---|
| `done` | An agent has finished | The tab | `tabs` or `tabs:own` |
| `asks` | An agent asks something | The tab | `tabs` or `tabs:own` |
| `front` | Another tab came to the front | The tab | `tabs` or `tabs:own` |
| `ran` | A script has run, by itself or asked for | The same as from `run` | `run` |
| `theme` | The user’s colours changed, and once at the start | `'light'` or `'dark'` | nothing |
| `panelclose` | The panel was closed | nothing | nothing |

```js
const stop = paddock.on('done', (tab) => paddock.toast(`${tab.name} is done`));
paddock.on('theme', (kind) => { document.body.dataset.kind = kind; });
stop();
```

With only `tabs:own`, you hear of the plugin’s own tabs. `ran` comes a few seconds after the script has ended.

## How it looks
The panel has Paddock’s look from the start: its font, its colours, and its buttons and fields. For more, use the colours of the user’s theme as CSS variables:

```css
.card { background: var(--raise); border: 1px solid var(--line); color: var(--text); }
.card small { color: var(--soft); }
.card button { background: var(--accent); color: var(--ink); }
:root[data-theme=light] .card { background: var(--bar); }
```

| Variable | For |
|---|---|
| `--bg`, `--bar`, `--raise` | Backgrounds: the page, a bar, something raised |
| `--line` | Borders |
| `--text`, `--soft`, `--muted` | Text, from clear to quiet |
| `--accent`, `--ink` | The colour that stands out, and text on it |
| `--good`, `--warn`, `--bad` | Went well, needs a look, went wrong |

Don’t use `prefers-color-scheme`: the user picks the theme in Paddock, not in the system.

## When a call fails
A refused call is an `Error` with a `message` for people. One that you don’t catch is shown to the user in **Plugins**: “Something went wrong in it: …”.

| Message | Why |
|---|---|
| This plugin may not do that: add "…" to "may". | The permission isn’t in the header |
| This plugin may only do that in open tabs that it opened itself. | With only `tabs:own`: the tab is another’s, or closed |
| No such tab. | It is closed |
| … can't be reached. | The device is off or away |
| That is too many. | More commands, status items or menu lines than allowed |
| A plugin can keep 1 MB at most under one name. | Split it up, or keep less |
| This plugin is turned off. | The user turned it off while the page was open |

## Good to know
- The plugin runs in every open Paddock page. With Paddock open on two devices, it runs twice. With no page open it doesn’t run at all, only its scripts do.
- When the page reloads, the code starts from the beginning. Keep in `store` what has to last.
- It may not leave its page: a plugin that opens another address in its own frame is stopped.
- The user can have 40 plugins.

## Version 1
Plugins without `"api"` are of the older version 1 and go on working. They have the permissions `tabs`, `read`, `type` and `open`, and no scripts, `devices`, `notify` or `store.keys`, and keep 256 KB in all. To move one to version 2, add `"api": 2` and put `tabs:own` in place of `open`. What it saved comes along.
