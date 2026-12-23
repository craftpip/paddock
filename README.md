# Paddock

Terminals on all your devices, as tabs in one web page. Made for coding agents: start Claude, Codex or a plain shell on any computer you own, close the laptop, and carry on from your phone.

**[Website](https://craftpip.github.io/paddock/)** · [Install](#install) · [Signing in](#signing-in)

![Paddock on a computer: Claude, Codex, opencode, a shell and htop side by side, with tabs and a projects sidebar](docs/img/desktop.webp)

<p><img src="docs/img/phone.webp" width="32%" alt="Paddock on a phone"> <img src="docs/img/phone-keys.webp" width="32%" alt="The extra keys above a phone's keyboard"> <img src="docs/img/phone-tabs.webp" width="32%" alt="The list of open tabs on a phone"></p>

## Using it

Press `+` and go down the window: **Device**, **Project**, **Open**.

- **Device**: your computers, and any container you add with **+ Device**. Paddock looks inside a container for its agents.
- **Project**: the home folder, or a folder you saved with **+ Project**.
- **Open**: what Paddock found there: a plain shell, coding agents, Hermes profiles and OpenClaw agents. Click a name for a new session. **Continue** goes back to the last one: its open tab, or the agent's last conversation. **New command** adds your own. **Full permissions** starts the agent with its own flag for never asking before it acts (`--dangerously-skip-permissions` for Claude and Antigravity, `--approve-for-me` for Codex, which keeps its sandbox and has its automatic reviewer answer in your place, `--yolo` for Gemini, `--auto` for opencode); the tab shows FULL. It is off again each time the window opens.

- Sessions run in tmux on the device, so they survive closing the browser, changing device and restarting Paddock. A reboot of the device ends them.
- Quitting the command leaves a normal shell in the same folder.
- Every browser shows the same tabs. A tab can be live on several screens at once, and takes the size of the one you used last.
- The button at the right of the tabs opens the tab in its own window, with its agent's icon. Closing the window brings the tab back; opening it again puts it where it was.
- On a phone everything sits in one slim bar below the terminal: tabs are icons that overlap like a stack of cards, and only the current one shows its name; the number at the end opens the full list. On a computer the same list appears beside the tabs once they no longer fit.
- Split view, on a computer: drag a tab onto a terminal. Near an edge it opens beside, above or below it; in the middle it takes its place. Drag the line above a terminal, which names its project, to move it, its × to take it out of the split (the tab stays open), and the lines between terminals to resize them (double-click to even out). Each browser remembers its own layout.
- Drag a tab out of the page to open it in its own window. The letters on a tab's icon are its device's initials; on a phone the project's letters stand beside it.
- Drag the side panel's edge to resize it, or far to the left to hide it. Its projects are in order of latest activity: where you sent something or opened a tab last, or where an agent is working. A **?** on a tab and its project means the agent asks you something and waits (Claude, Codex, opencode and Antigravity; also a program that ends in `(y/n)` or asks for a password). Tabs outside any project are under **Home folder**, which is there while one is open. The icons beside a project show what is open in it; point at the project for a list of those tabs, and click one to go to it (on the keyboard `→`).
- **+ Project** has a folder browser: tap into a folder to choose it, or type and the list narrows to what fits (`Enter` or `Tab` picks the marked one). The line below the list says which folder the project will open in.
- Pick up a tab or a project with the mouse and drop it somewhere else. On a phone, reorder tabs in the list of open tabs: hold one, then drag.
- Right-click a tab, or tap and hold it on a phone, for **New chat**: a new session in the same project with the same agent, or under **New chat with** another agent. On a project in the side panel, **New chat** opens the agent used there last.
- **Files**: right-click a tab, or tap and hold it on a phone, then **Show in Files** to see the folder its shell is in now. The folder at the bottom left of the status bar, and the menu of a project, open it too. Tap a folder to go in, a file to look at it (pictures, video, sound, text). A folder path that an agent shows in a terminal opens here too. Select with the icon in front of a name, a hold on a phone, or `Ctrl` and `Shift` with a mouse; then **Download** (a folder comes as a `.tar.gz`), **Move**, **Rename**, **Copy path** or **Delete** (to the device's trash where it has one). Drag files onto a folder, a folder in the path at the top, or ↑ to move them; drop files from your computer to upload them, or use **Upload**. **Filter** narrows the list, **Hidden** shows dotfiles, and the terminal button opens a new tab in that folder. Keys: arrows, `Enter`, `Space` to select, `Backspace` to go up, `F2`, `Delete`, `Ctrl+A`, and typing filters..
- **Artifacts**: pages that agents make with Paddock's tools, such as a report, a chart or a small app, listed under **Artifacts** at the bottom of the side panel, a list you can fold. Each opens as a tab, with all its versions, that moves and splits like the terminals; a newer version shows by itself while it is open, and a link to one in a terminal opens it there too. The button beside each opens it in a new window. They run sandboxed, with no way to reach Paddock or your sign-in.
- **Settings**, at the bottom of the side panel, has the themes: five dark ones (one full black), three light ones, or the same as the device. On Android it also has **Open links in my browser**: links then open in your default browser instead of a tab inside the app. Each browser remembers its own.
- Keys in the installed app (on a Mac `Cmd` for all but the first). In a normal browser window the browser keeps them for its own tabs.

  | Keys | |
  |---|---|
  | `Ctrl+Tab`, `Ctrl+Shift+Tab` | Next tab, previous tab |
  | `Ctrl+W` | Close the tab, or the window that is open over it |
  | `Ctrl+T` | New tab |
  | `Ctrl+Shift+T` | Reopen the tab you closed last, up to ten. Its agent goes on with the same conversation; a shell starts fresh |
  | `Ctrl+1` to `Ctrl+9` | The first to the ninth tab |

  In every window that opens over the page, `Enter` presses the main button and `Escape` closes it. In **New tab**, type to search the projects of all devices, choose one (**Device** shows where it is) with `←` `→` and an agent with `↑` `↓`, then press `Enter` to open it or `C` to continue its last session. The agent you used there last is already marked. `C` continues only after an arrow key; before that it is a letter to search for.

  To delete a word in a terminal use `Alt+Backspace`; `Ctrl+W` did that too.
- On a computer the windows button at the top right (`Ctrl+Shift+E`) turns all tabs into windows, and back. While it is on, new tabs open as windows too. Allow pop-ups for the page, or the browser gives one window per click.
- Text size: `Ctrl` with `+`, `-` or `0`, `Ctrl` and the wheel, or **A− A+** at the bottom right. On a phone, pinch the terminal or press FN, then **A− A+**. Each browser remembers its own size.
- On a phone, tap the terminal to show the keyboard with two rows of extra keys above it, and tap again to hide both. The keys are laid out like JuiceSSH. FN shows more (Shift+Tab, Ctrl shortcuts, symbols, F1 to F12). Ctrl and Alt apply to the next key; hold an arrow to repeat it.
- Paste an image with `Ctrl+V`, or drop images or files on the terminal. Paddock saves them on that tab's device and types the path, which Claude Code and Codex attach as an image. They are kept for a week in `~/.cache/paddock` (in a container: `/tmp/paddock-<uid>`), 32 MB each at most.
- **Install app**, at the bottom of the side panel, installs Paddock as an app. Browsers allow that only on a secure address (`https://` or `localhost`); elsewhere the button says so. It is hidden inside the app.
- A tab glows while its terminal is working, which means the text in it keeps changing. Its project in the side panel glows with it. Your own typing doesn't count.
- Copy: select text with the mouse; that copies it. `Ctrl+C` right after it copies again instead of stopping the program. If a program uses the mouse for something else, hold `Shift` (on a Mac `Option`) while you select. On a phone, hold a word, drag for more, and let go.
- Click a web address in a terminal to open it in your browser, also one that continues on the next line.
- Closing a tab ends its session, and asks first if something is running.

## How it works

`browser (xterm.js) ⇄ WebSocket ⇄ server.js ⇄ PTY ⇄ ssh ⇄ tmux attach`

| File | What it does |
|---|---|
| `server.js` | The page, the API, the terminal WebSocket |
| `devices.js` | Runs tmux on a device, directly or over SSH |
| `auth.js` | Who may connect |
| `mcp.js` | The tools for agents, at `/mcp` |
| `ui/` | The page, no build step |
| `scripts/patch-xterm.js` | Keeps scrolled lines in the scrollback  |

Paddock uses its own tmux server. To attach from a normal terminal: `tmux -L paddock ls`, then `tmux -L paddock attach -t <name>`.

## Install

You need one Linux machine that is always on, with systemd, Node 18 or newer, `tmux`, `ssh`, `curl`, and build tools for `node-pty` (`sudo apt install tmux curl build-essential python3`).

```sh
git clone https://github.com/craftpip/paddock.git
cd paddock
./install.sh              # install or update; starts now and at boot
```

It prints a password. Open `http://<that machine>:8310` and sign in.

```sh
./install.sh password     # change the password
./install.sh uninstall    # remove the service; settings and open terminals stay
systemctl --user status|restart|stop paddock
journalctl --user -u paddock -f
```

### Your other devices

List them in `~/.config/paddock/config.json` (see `config.example.json`) and restart Paddock. Each one needs `tmux`, and must accept the SSH key of the machine Paddock runs on. Containers are added in the page, with **+ Device**. Projects and open tabs are in `state.json` beside it.

`./deploy.sh <host>:</full/path>` copies your clone to another machine and installs it there.

## Agents that work together

Paddock is also an MCP server, for Claude, Codex, opencode or any other MCP client. Agents that have it can:

- **Find and message each other.** An agent sees who is in the other tabs and what they work on. A message is typed in the other's tab, and the answer comes back the same way, so you can follow the talk and join in.
- **Open other agents**, on any of your devices, give them work and read the result, like subagents that you can watch and take over. They are child tabs: they sit after the tab that opened them, report back to its agent by themselves, once, when they finish, then close a minute later unless they are asking something or you are typing in them; they also close with their parent. A Claude can also fork itself: the child starts with a copy of its conversation. A closed Claude, Codex or Antigravity child isn't gone, whether you or an agent closed it: a message from its parent opens it again, with its conversation. They stay beside their parent: they can be reordered only among themselves.
- **Make artifacts**, as Claude does: a whole HTML page, published with `publish_version`, changed with `edit_version` (each version is kept), and read back with `read_artifact`. A page with pictures or other files goes up with `publish_files`: Paddock reads them from the agent's device and serves them with the page, which loads them by relative path (up to 256 files, 32 MB each, 64 MB in all); `list_files` lists them. You see them under **Artifacts** in the side panel.

Put a key in `~/.config/paddock/env` on the machine Paddock runs on, and restart Paddock. Without a key this is off.

```sh
(umask 077; echo "PADDOCK_MCP_KEY=$(openssl rand -hex 32)" >> ~/.config/paddock/env)
```

Then give your agents the address `http://<that machine>:8310/mcp` and the key, as a bearer token. The second header tells Paddock which tab an agent is in; without it, agents have to look that up.

```sh
# Claude Code
claude mcp add -s user -t http paddock http://<that machine>:8310/mcp \
  -H "Authorization: Bearer <the key>" -H 'X-Paddock-Tab: ${PADDOCK:-none}'
```

```toml
# Codex, in ~/.codex/config.toml
[mcp_servers.paddock]
url = "http://<that machine>:8310/mcp"
http_headers = { Authorization = "Bearer <the key>" }
env_http_headers = { X-Paddock-Tab = "PADDOCK" }
```

```json
// opencode, in ~/.config/opencode/opencode.json
"mcp": { "paddock": { "type": "remote", "url": "http://<that machine>:8310/mcp", "oauth": false,
  "headers": { "Authorization": "Bearer <the key>", "X-Paddock-Tab": "{env:PADDOCK}" } } }
```

Then ask, for example: "Ask the agent in the api tab which port it uses", or "Have Codex review this on my desktop while you write the tests".

- A message says which agent it is from, and that it is not from you. It never goes to a plain shell, and waits while an agent asks you something or you are typing in its tab.
- Agents can type in and close only the tabs that agents opened. At most 12 of those are open at once. Agents ask for their usual permissions, in their tab.
- The key lets its owner run anything on your devices. Keep it like a password. It works from your home network or VPN only.

## Signing in

There are two ways, and you can use either or both.

- **Password.** Kept as a scrypt hash in `~/.config/paddock/password.json`. Wrong tries are limited, and a new password signs every browser out.
- **Knock.** A small separate service that sends one-time codes through a messaging bot, and gives several apps one sign-in. Register Paddock there and add this to `config.json`. Paddock accepts only sign-ins made with a code, not other sign-ins Knock may trust. (Knock isn't published yet.)

  ```json
  "knock": { "url": "http://127.0.0.1:8340", "key": "the key Knock printed" }
  ```

  To use only Knock, delete `password.json`.

**Sign out** is at the bottom of the side panel. With Knock it signs this browser out of your other Knock apps on the same address too.

## Security

**Anyone who can sign in to Paddock controls every device in it. Don't put it on the internet.**

- It answers private addresses only (home network, VPN) and refuses requests that came through a reverse proxy.
- Other websites can't use your sign-in: every change and every terminal must come from Paddock's own page.
- Plain HTTP can be read by others on the same network. Use it on a network you trust, over a VPN, or with https.

To reach it from outside, use a VPN such as WireGuard.

### HTTPS

Browsers install Paddock as an app only from an `https://` address, so Paddock serves one by itself, on port 8311 (`"httpsPort"` in `config.json`; `0` turns it off). Opening a page at the plain `http://` address takes you there; scripts and agents keep plain http.

Its certificate is its own: on first start Paddock makes a small certificate authority in `~/.config/paddock/tls/own/`, and from it a certificate for the machine's addresses, renewed by itself when they change. The authority can sign only for home-network addresses and the machine's own name, so it can't be used to pose as other websites.

Until a device trusts that authority, its browser warns about the address once (Advanced, then Proceed) and won't offer to install the app. The sign-in page then says so, and after you sign in, **Install certificate** at the bottom of the side panel has the download and the steps for that device. The certificate can't be downloaded without signing in. On Android: download it, search Settings for *CA certificate*, and install it from there.

With a certificate of your own for a name (such as a wildcard from Let's Encrypt), put it in `~/.config/paddock/tls/cert.pem` and `key.pem`, and point that name at the machine in your home DNS. Paddock uses it for the names it is for, its own certificate for the rest, and notices a renewed one by itself. With Nginx Proxy Manager on the same machine, `extras/https/install.sh <container> '*.example.com'` copies its certificate and looks for a renewed one daily; the proxy is not involved in answering.

## Window positions on KDE Wayland

There a web page can't see or set its window's position, so a small KWin script does it. On the PC where the windows open, run `extras/kwin/install.sh`. Positions are in `~/.config/paddockwindowsrc`. Elsewhere the browser handles it.

## Development

There is no build step: edit, restart, reload. `npm test` runs the server against this machine's tmux, with its own settings, and closes its own sessions. See `AGENTS.md` for the rules of the house.

## License

[MIT](LICENSE). The names and logos of the agents belong to their owners.
