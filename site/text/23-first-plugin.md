# Your first plugin
about: A plugin that shows which agents wait for you, in four small steps.
group: Make your own
updated: 2027-01-02
first: a little JavaScript, a text editor, and a version of Paddock with plugins: the next one. No build step and no other program.

A plugin is one JavaScript file. You will make Waiting: it counts in the status bar how many agents ask you something, and lists them in a panel. A press on one brings its tab to the front.

> Tip: You can also let a coding agent write a plugin. Give it the address of [the plugin guide as text](../plugins/index.txt) and say what you want. Doing one yourself first makes it easier to read what it wrote.

## 1. The smallest plugin
A plugin begins with a comment that says what it is, in JSON. Below that comes its code. Everything it does with Paddock goes through the object `paddock`.

```sh
mkdir -p ~/paddock-plugins/waiting
```

```js waiting.js
/* paddock-plugin
{ "id": "waiting", "name": "Waiting", "version": "0.1.0", "api": 2, "by": "Your name",
  "about": "Shows which agents wait for an answer." } */

paddock.command({ id: 'hi', title: 'Say hello', run: () => paddock.toast('Hello') });
```

Save it as `~/paddock-plugins/waiting/waiting.js`.

## 2. Add it
1. In Paddock, open **Settings**, **General**, **Paddock**, **Plugins**.
2. Under **Your own**, type `~/paddock-plugins/waiting/waiting.js`. That is a path on the device of the tab in front.
3. Press **Add**. Paddock shows what it asks for: **None**. Press **Add plugin**.
4. Press `Ctrl+P` and type `hello`. Press the command, and “Waiting: Hello” comes up.

## 3. Ask for what it needs
To know which agents wait, the plugin has to see your tabs. That is the permission `tabs`. Put the whole plugin in place of the first one:

```js waiting.js
/* paddock-plugin
{ "id": "waiting", "name": "Waiting", "version": "1.0.0", "api": 2, "by": "Your name",
  "about": "Shows which agents wait for an answer.", "may": ["tabs"] } */

const list = document.createElement('div');
document.body.append(list); // document.body is the plugin's own panel

const count = paddock.status({ id: 'count', text: '0 waiting', title: 'Show who waits', run: open });
paddock.command({ id: 'open', title: 'Waiting', hint: 'Agents that ask something', run: open });

async function open() {
  await draw();
  await paddock.panel.open('Waiting');
}

async function draw() {
  const waiting = (await paddock.tabs()).filter((tab) => tab.asks);
  count.set({ text: `${waiting.length} waiting` });
  list.replaceChildren(...waiting.map(row));
  if (!waiting.length) list.textContent = 'Nobody waits for you.';
}

function row(tab) {
  const button = document.createElement('button');
  button.style.cssText = 'display:block;width:100%;margin-bottom:8px;text-align:left';
  button.textContent = `${tab.name}, on ${tab.deviceName}`; // textContent, never innerHTML
  button.onclick = () => paddock.show(tab.id);
  return button;
}

paddock.on('asks', draw);  // an agent asks something
paddock.on('front', draw); // another tab came to the front
setInterval(draw, 10000);  // and every 10 seconds, for what was answered meanwhile
draw();
```

What is new in it:

- `"may": ["tabs"]` in the header. Without it, `paddock.tabs()` fails with “This plugin may not do that: add "tabs" to "may".”
- `paddock.status` puts a text in the status bar. What it returns can change it later, with `set`.
- `paddock.panel.open` shows the plugin’s own page as a tab in the panel at the right.
- `paddock.on` calls your function when something happens.

> Warning: Names of tabs, and everything from a terminal or the internet, can hold anything. Put them in the page with `textContent`, never with `innerHTML`.

## 4. Update it
Save the file, then press **Refresh** beside the plugin in **Plugins**. Because the new version asks for something, Paddock shows that and waits for your yes.

Now let an agent ask you something. The status bar says “1 waiting”. On a phone there is no status bar: open Waiting with the command.

## 5. Make it an item
To install it as others will, and to share it later, it needs a `paddock.json` beside it. `why` says for each permission why you need it:

```json paddock.json
{
  "paddock": 1,
  "type": "plugin",
  "id": "waiting",
  "name": "Waiting",
  "version": "1.0.0",
  "about": "Shows which agents wait for an answer.",
  "file": "waiting.js",
  "licence": "MIT",
  "tags": ["agents"],
  "why": { "tabs": "To see which agents ask something, and to bring that tab to the front." }
}
```

`id` and `version` have to be the same as in the plugin’s header. Then give the folder `~/paddock-plugins/waiting` under **Install your own**, as in [testing at home](../testing/).

## When it doesn’t work
- Open **Plugins**. A mistake in the code is shown there: “Something went wrong in it: …”.
- Nothing there? Open the browser’s own console. The plugin is a page of its own inside Paddock’s page.
- Each refused call is an error with a `message` that says why. Catch it where that can happen.

## Next
- [The plugin API](../api/), call by call
- [Scripts and jobs](../scripts/), for a plugin that reads something on your devices
- [Permissions](../permissions/), and which one to take
