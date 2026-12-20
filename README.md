# Termy

Terminals on all your devices, as tabs in one web page. Made for coding agents: start Claude, Codex or a plain shell on any computer you own, close the laptop, and carry on from your phone.

**[Website](https://craftpip.github.io/termy/)** · [Install](#install) · [Signing in](#signing-in)

![Termy on a computer: Claude, Codex, opencode, a shell and htop side by side, with tabs and a projects sidebar](docs/img/desktop.webp)

<p><img src="docs/img/phone.webp" width="32%" alt="Termy on a phone"> <img src="docs/img/phone-keys.webp" width="32%" alt="The extra keys above a phone's keyboard"> <img src="docs/img/phone-tabs.webp" width="32%" alt="The list of open tabs on a phone"></p>

## Using it

Press `+` and go down the window: **Device**, **Project**, **Open**.

- **Device**: your computers, and any container you add with **+ Device**. Termy looks inside a container for its agents.
- **Project**: the home folder, or a folder you saved with **+ Project**.
- **Open**: what Termy found there: a plain shell, coding agents, Hermes profiles and OpenClaw agents. Click a name for a new session. **Continue** goes back to the last one: its open tab, or the agent's last conversation. **New command** adds your own.

- Sessions run in tmux on the device, so they survive closing the browser, changing device and restarting Termy. A reboot of the device ends them.
- Quitting the command leaves a normal shell in the same folder.
- Every browser shows the same tabs. A tab can be live on several screens at once, and takes the size of the one you used last.
- The button at the right of the tabs opens the tab in its own window. Closing the window brings the tab back; opening it again puts it where it was.
- On a phone everything sits in one slim bar below the terminal: tabs are icons that overlap like a stack of cards, and only the current one shows its name; the number at the end opens the full list. On a computer the same list appears beside the tabs once they no longer fit.
- Split view, on a computer: drag a tab onto a terminal. Near an edge it opens beside, above or below it; in the middle it takes its place. Drag the line above a terminal to move it, its × to take it out of the split (the tab stays open), and the lines between terminals to resize them (double-click to even out). Each browser remembers its own layout.
- Drag a tab out of the page to open it in its own window. The letters on a tab's icon are its device's initials; on a phone the project's letters stand beside it.
- Drag the side panel's edge to resize it, or far to the left to hide it. The icons beside a project show what is open in it.
- **+ Project** has a folder browser: tap into a folder to choose it, or type and the list narrows to what fits (`Enter` or `Tab` picks the marked one). The line below the list says which folder the project will open in.
- Pick up a tab or a project and drop it somewhere else: drag with a mouse, or hold and then drag with a finger. Also in the list of open tabs.
- **Settings**, at the bottom of the side panel, has the themes: five dark ones (one full black), three light ones, or the same as the device. Each browser remembers its own.
- `Ctrl+Tab` goes to the next tab and `Ctrl+Shift+Tab` to the previous one, in the installed app. In a normal browser window the browser keeps these keys for its own tabs.
- On a computer the windows button at the top right (`Ctrl+Shift+E`) turns all tabs into windows, and back. While it is on, new tabs open as windows too. Allow pop-ups for the page, or the browser gives one window per click.
- Text size: `Ctrl` with `+`, `-` or `0`, `Ctrl` and the wheel, or **A− A+** at the bottom right. On a phone, pinch the terminal or press FN, then **A− A+**. Each browser remembers its own size.
- On a phone, tap the terminal to show the keyboard with two rows of extra keys above it, and tap again to hide both. The keys are laid out like JuiceSSH. FN shows more (Shift+Tab, Ctrl shortcuts, symbols, F1 to F12). Ctrl and Alt apply to the next key; hold an arrow to repeat it.
- Paste an image with `Ctrl+V`, or drop images or files on the terminal. Termy saves them on that tab's device and types the path, which Claude Code and Codex attach as an image. They are kept for a week in `~/.cache/termy` (in a container: `/tmp/termy-<uid>`), 32 MB each at most.
- **Install app**, at the bottom of the side panel, installs Termy as an app. Browsers allow that only on a secure address (`https://` or `localhost`); elsewhere the button says so. It is hidden inside the app.
- A tab glows while its terminal is working, which means the text in it keeps changing. Your own typing doesn't count.
- Click a web address in a terminal to open it in your browser, also one that continues on the next line.
- Closing a tab ends its session, and asks first if something is running.

## How it works

`browser (xterm.js) ⇄ WebSocket ⇄ server.js ⇄ PTY ⇄ ssh ⇄ tmux attach`

| File | What it does |
|---|---|
| `server.js` | The page, the API, the terminal WebSocket |
| `devices.js` | Runs tmux on a device, directly or over SSH |
| `auth.js` | Who may connect |
| `ui/` | The page, no build step |
| `scripts/patch-xterm.js` | Keeps scrolled lines in the scrollback  |

Termy uses its own tmux server. To attach from a normal terminal: `tmux -L termy ls`, then `tmux -L termy attach -t <name>`.

## Install

You need one Linux machine that is always on, with systemd, Node 18 or newer, `tmux`, `ssh`, `curl`, and build tools for `node-pty` (`sudo apt install tmux curl build-essential python3`).

```sh
git clone https://github.com/craftpip/termy.git
cd termy
./install.sh              # install or update; starts now and at boot
```

It prints a password. Open `http://<that machine>:8310` and sign in.

```sh
./install.sh password     # change the password
./install.sh uninstall    # remove the service; settings and open terminals stay
systemctl --user status|restart|stop termy
journalctl --user -u termy -f
```

### Your other devices

List them in `~/.config/termy/config.json` (see `config.example.json`) and restart Termy. Each one needs `tmux`, and must accept the SSH key of the machine Termy runs on. Containers are added in the page, with **+ Device**. Projects and open tabs are in `state.json` beside it.

`./deploy.sh <host>:</full/path>` copies your clone to another machine and installs it there.

## Signing in

There are two ways, and you can use either or both.

- **Password.** Kept as a scrypt hash in `~/.config/termy/password.json`. Wrong tries are limited, and a new password signs every browser out.
- **Knock.** A small separate service that sends one-time codes through a messaging bot, and gives several apps one sign-in. Register Termy there and add this to `config.json`. Termy accepts only sign-ins made with a code, not other sign-ins Knock may trust. (Knock isn't published yet.)

  ```json
  "knock": { "url": "http://127.0.0.1:8340", "key": "the key Knock printed" }
  ```

  To use only Knock, delete `password.json`.

**Sign out** is at the bottom of the side panel. With Knock it signs this browser out of your other Knock apps on the same address too.

## Security

**Anyone who can sign in to Termy controls every device in it. Don't put it on the internet.**

- It answers private addresses only (home network, VPN) and refuses requests that came through a reverse proxy.
- Other websites can't use your sign-in: every change and every terminal must come from Termy's own page.
- Plain HTTP can be read by others on the same network. Use it on a network you trust, over a VPN, or with https.

To reach it from outside, use a VPN such as WireGuard.

### HTTPS

Browsers install Termy as an app only from an `https://` address. Put a certificate in `~/.config/termy/tls/cert.pem` and `key.pem`, set `"httpsPort": 8311` in `config.json`, restart, and point a name at the machine in your home DNS (Pi-hole: Local DNS records). Termy notices a renewed certificate by itself.

With Nginx Proxy Manager on the same machine, `extras/https/install.sh <container> '*.example.com'` copies its certificate and looks for a renewed one daily. Termy still answers directly; the proxy is not involved.

## Window positions on KDE Wayland

There a web page can't see or set its window's position, so a small KWin script does it. On the PC where the windows open, run `extras/kwin/install.sh`. Positions are in `~/.config/termywindowsrc`. Elsewhere the browser handles it.

## Development

There is no build step: edit, restart, reload. `npm test` runs the server against this machine's tmux, with its own settings, and closes its own sessions. See `AGENTS.md` for the rules of the house.

## License

[MIT](LICENSE). The names and logos of the agents belong to their owners.
