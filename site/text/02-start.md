# Using Paddock
about: Install Paddock, add your devices, and find your way around.
group: Use Paddock
updated: 2027-01-02
first: a Linux machine that is always on, and the SSH login of your other computers.

## Install it
You need one Linux machine that is always on, with systemd, `tmux`, `ssh` and `curl`. The server is built there, which needs [Rust](https://rustup.rs) 1.89 or newer, a C compiler, and Node with npm. Once it is built, it needs none of these three.

```sh
sudo apt install tmux curl build-essential nodejs npm
curl https://sh.rustup.rs -sSf | sh -s -- -y
git clone https://github.com/craftpip/paddock.git
cd paddock
./install.sh
```

The first build takes some minutes. Then it prints a password. Open `http://<that machine>:8310` and sign in.

To update, run `git pull` and `./install.sh` again. Your settings, projects and open tabs stay.

## Add your other computers
Press **+ Device**, or open **Settings**, **General**, **Devices**. Add a computer by a name and `user@host`. Each one needs `tmux`, and must accept the SSH key of the machine Paddock runs on. Tap a computer to see its containers and add those too.

## Open a tab
Press `+`, then go down the window: the device, the project, and what to open. A project is a folder you saved. Paddock lists the shells and agents it found on that device.

- Click a name for a new session. **Continue** goes back to the last one.
- **Model** starts the agent with a model you pick.
- **Full permissions** starts it with its own flag for never asking before it acts. The tab then shows FULL. It is off again each time the window opens.

> Warning: With full permissions an agent changes and deletes files, and runs programs, without asking. Use it only where you can afford a mistake.


Sessions run in tmux on the device. They go on when you close the browser, change to another device or restart Paddock. A reboot of the device ends them.

## Find your way
- A tab glows while its terminal is working. A **?** on it means that the agent asks you something and waits.
- **Split view**, on a computer: drag a tab onto a terminal. Near an edge it opens beside, above or below it.
- **Explore Files** and **Tasks** above a terminal open the panel at the right, which follows the tab you are in.
- Right-click a tab, or hold it on a phone, for **New chat**, **Show in Files** and the tabs that were closed in that project.
- **Resume**, at the top of a tab whose agent has ended, starts it again in the same conversation. That works for Claude, Codex, opencode and Antigravity.
- On a phone, tap the terminal for the keyboard, with two rows of extra keys above it.
- Paste a picture with `Ctrl+V`, or drop files on the terminal. Paddock saves them on that device and types the path.

## Keys
These work in the installed app. In a browser window, the browser keeps some of them for itself. On a Mac, `Cmd` works like `Ctrl`, except for `Ctrl+Tab`.

| Keys | What they do |
|---|---|
| `Ctrl+Tab`, `Ctrl+Shift+Tab` | The next tab, the one before |
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close the tab, or the window open over it |
| `Ctrl+Shift+T` | Open the tab you closed last again |
| `Ctrl+P` | Find a tab |
| `Ctrl+B` | Open or close the sidebar |
| `Ctrl+Shift+F` | Find in the terminal |
| `Ctrl+Shift+O` | Explore Files |
| `Ctrl+,` | Settings |
| `Ctrl+/` | All the shortcuts |

## Make it look as you like
**Settings**, **Look** has the theme, font, wallpaper and effects. Paddock brings 50 themes: 32 dark ones and 18 light ones. More are on the Hub: [how to install them](../install/).

{{not-yet}}

## Talk instead of typing
Voice needs one program of your own, [Lipi](https://github.com/craftpip/lipi), with its server on. It writes down what you say and speaks the answers. Connect it in **Settings**, **Voice**. Then tap the microphone beside the tabs: what you say is sent when you have finished, the agent answers aloud, and it listens again.

## Install it as an app
Browsers allow that only on a secure address. Paddock serves one by itself, on port 8311, with a certificate of its own. After you sign in, **Install certificate** at the bottom of the side panel has the download and the steps for your device.
