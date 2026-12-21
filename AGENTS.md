# Agent notes for Paddock

Read `README.md` first.

- The page looks like an IDE: tabs, a hideable projects sidebar, a status bar, and the terminal. Keep it to that; no settings pages.
- Run `npm test` before `./deploy.sh`.
- Never weaken `auth.js` or the origin checks: this page is a shell on every device.
- `/mcp` has its own key, off unless one is set. Keep it away from the page's sign-in, and keep refusing requests from web pages there.
- Never run `tmux -L paddock kill-server`; it ends the user's open sessions. Tests clean up only their own.
- Anything from the browser that reaches a shell goes through `q()` or `qPath()` in `devices.js`.
- Keep xterm pinned: the patch depends on its exact code.
- It must run smoothly on Android phones with a MediaTek Helio GPU: no blur, shadows, gradients or WebGL. Flat colours, and animate only `translate`.
- Pop-out windows are titled `<tab name> · Paddock`; `extras/kwin` finds them by that title.
