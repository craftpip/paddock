# Scripts and jobs
about: How a plugin runs something on your devices, now and then or by itself, and leaves the result for you and your agents.
group: Reference
updated: 2027-01-02
first: a plugin that runs ([your first plugin](../first-plugin/)), and a few lines of shell, Python, Node or Perl.

A plugin’s page can’t reach your devices. A script can: a short program in the plugin’s file, which Paddock runs there for it. The user reads it before they add the plugin, and ticks the devices where it may run.

## A whole example
Disk watch reads every 10 minutes how full the disk is, warns when it is nearly full, and tells agents when they ask.

```js disk-watch.js
/* paddock-plugin
{ "id": "disk-watch", "name": "Disk watch", "version": "1.0.0", "api": 2, "by": "Your name",
  "about": "How full the disks of your devices are. Ask it before a big build.",
  "may": ["devices", "run", "notify", "answer"],
  "scripts": {
    "free": { "about": "Reads how full the disk of your home folder is. Changes nothing.", "every": 600, "timeout": 20, "with": "sh" }
  } } */
/* paddock-script free
df -Pk "$HOME" | awk 'NR == 2 {
  used = $5; sub("%", "", used); free = int($4 / 1048576)
  printf "{ \"used\": %d, \"free\": %d", used, free
  printf ", \"answer\": \"The disk is %d%% full: %d GB are free.\"", used, free
  if (used >= 90) printf ", \"notify\": { \"title\": \"The disk is nearly full\", \"text\": \"%d GB are free\" }", free
  print " }"
}'
*/

const rows = new Map(); // one line for each device

function show(name, device, answer) {
  if (!rows.has(device)) { const p = document.createElement('p'); rows.set(device, p); document.body.append(p); }
  let text = 'not read yet';
  if (answer && !answer.ok) text = answer.error;
  if (answer?.ok) { const { used, free } = JSON.parse(answer.out); text = `${used}% full, ${free} GB free`; }
  rows.get(device).textContent = `${name}: ${text}`;
}

async function start() {
  const names = new Map();
  for (const device of await paddock.devices()) {
    if (!device.ticked) continue;
    names.set(device.id, device.name);
    show(device.name, device.id, await paddock.last('free', { device: device.id }));
  }
  paddock.on('ran', (answer) => show(names.get(answer.device) || answer.device, answer.device, answer));
}

paddock.command({ id: 'open', title: 'Disk watch', hint: 'How full the disks are', run: () => paddock.panel.open() });
start();
```

Its `paddock.json` needs a reason for each of the four:

```json paddock.json
{
  "paddock": 1,
  "type": "plugin",
  "id": "disk-watch",
  "name": "Disk watch",
  "version": "1.0.0",
  "about": "How full the disks of your devices are.",
  "file": "disk-watch.js",
  "licence": "MIT",
  "why": {
    "devices": "To show the name of each device.",
    "run": "To read how full its disk is. It changes nothing.",
    "notify": "To warn you when a disk is 90% full.",
    "answer": "So that agents know how much room is left before a big build."
  }
}
```

## Say what a script does
In the header, under `scripts`, each script has a name and this:

| Name | What it is | Left out |
|---|---|---|
| `about` | For the user: what it reads or changes, in plain words | Has to be there |
| `every` | Runs by itself every so many seconds, 60 to 86400 | It runs only when the plugin asks |
| `timeout` | How long it may take, 1 to 120 seconds | 60 |
| `with` | `sh`, `bash`, `python3`, `node` or `perl` | `sh` |

A name has 1 to 30 small letters, digits and dashes, and begins with a letter. What `with` names must be installed on the device.

## Write its text
The text is in a comment of its own, which begins a line with `/* paddock-script` and the name, and ends with `*/`.

- Does the script itself have a `*/` in it? Write `*\/`. Paddock takes the backslash out again.
- 64 KB at most, and less with very many quotes. No hidden characters.
- It begins in the home folder. In a container it runs as the container’s usual user.
- What it is given with `input` comes on its standard input.
- Print one line of JSON when there is more than one thing to say. 1 MB at most.
- End with a code other than 0 when something went wrong, and print why as an error. The user sees it at the plugin’s **Last runs**.

With input, in Python:

```js word-count.js
/* paddock-plugin
{ "id": "word-count", "name": "Word count", "version": "1.0.0", "api": 2, "about": "Counts the words of a text on a device.",
  "may": ["devices", "run"],
  "scripts": { "count": { "about": "Counts the words it is given. Reads no files.", "with": "python3", "timeout": 10 } } } */
/* paddock-script count
import json, sys
text = json.load(sys.stdin)["text"]
print(json.dumps({"words": len(text.split())}))
*/

async function count() {
  const device = (await paddock.devices()).find((d) => d.ticked && d.online);
  if (!device) return paddock.toast('Tick a device in Settings, Plugins');
  const answer = await paddock.run('count', { device: device.id, input: { text: 'one two three' } });
  paddock.toast(answer.ok ? `${JSON.parse(answer.out).words} words` : answer.error);
}

paddock.command({ id: 'count', title: 'Count words', run: () => count().catch((error) => paddock.toast(error.message)) });
```

> Warning: Never build a command out of input. Read it as data, as above. What comes from a terminal or the internet could hold anything.

## When a script may run
- Only on devices that the user ticked. None is ticked beforehand. They change it with **Devices** at the plugin in **Plugins**.
- At most once a minute on each device. Asked for sooner, it fails: “A script can run once a minute on a device. Again in … seconds.”
- Only once at a time on a device. Two pages that ask for the same thing get the same answer.
- At most 3 scripts at once on one device, of all plugins together.
- After 3 failures in a row, it waits twice as long each time, up to an hour. While the device can’t be reached, up to 10 minutes.
- It is stopped, with everything it started, when its time is over, when the user turns the plugin off and when Paddock restarts.

Scripts with `every` are run by Paddock’s server, also with no page open.

> Tip: When the page opens, show `paddock.last` first and then listen for `ran`. Don’t run a script because the page opened.

## Send a notification from a script
With `notify` in `may`. The script prints one JSON object, and nothing else, with a `notify` in it:

```sh
echo '{ "used": 93, "notify": { "title": "The disk is nearly full", "text": "12 GB are free" } }'
```

The limits are those of [`paddock.notify`](../api/#notify). The same words are sent once an hour at most, so leave out what changes each time, such as the exact minutes left. Was it refused? The user sees why at **Last runs**.

## Leave an answer for agents
With `answer` in `may`. An agent in Paddock can ask a plugin with its tool `ask_plugin`, and gets the last text that its scripts left. Asking runs nothing.

```sh
echo '{ "used": 93, "answer": "The disk is 93% full: 12 GB are free. Clean up before you build something big." }'
```

- Text, 4,000 letters at most.
- It stays until the same script leaves another on that device. A run without `answer`, or one that fails, changes nothing. `"answer": ""` takes it away.
- The agent is told how old it is. Write a time of day in it, not “in 3 hours”.
- The agent picks a plugin by its `name` and `about`. Say there what it can be asked.
- Any agent of the user can ask, so leave out names, addresses and keys.

## When something is wrong
Before the plugin is added:

| Message | What to do |
|---|---|
| A plugin with "run" in “may” needs “scripts”. | Describe the script in the header, or take `run` out |
| A plugin with “scripts” needs "run" in “may”. | Add `run` |
| A plugin with "answer" in “may” needs "run" too: only its scripts can leave something for agents. | Add `run` and a script |
| The script “…” needs an “about”: what it does, for the user. | Add it |
| The text of the script “…” is missing: it goes in a comment that begins with /* paddock-script … | Check the name, and that the comment begins at the start of a line |
| “every” must be 60 to 86400 seconds. | Once a minute is the most often |
| The script “…” has hidden characters. | Type the line again instead of copying it |

At its last runs, or as an error of `run`:

| Message | What to do |
|---|---|
| You didn’t allow this plugin to run anything on that device. Choose its devices in Settings, Plugins. | Tick the device |
| It took longer than … seconds. | Raise `timeout`, or do less at once |
| It answered more than 1 MB. | Print only what the plugin needs |
| It failed … times in a row. It can run there again in … seconds. | Look at **Last runs** for the reason |
| That script is already running there, with something else to work on. | Wait for `ran`, then ask again |
| It was stopped: the plugin was turned off or changed. | Nothing is wrong |
