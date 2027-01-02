# Working with agents
about: Agents in Paddock can find each other, share a task list, open other agents and make pages for you.
group: Use Paddock
updated: 2027-01-02
first: Paddock, and at least one coding agent on a device. [Using Paddock](../start/) has the steps.

Paddock is also an MCP server. An agent that is connected to it gets tools for working with the other tabs. MCP is the way coding agents reach tools outside themselves.

## Connect them
1. On the machine Paddock runs on, put a key in `~/.config/paddock/env`, and restart Paddock. Without a key this is off.

   ```sh
   (umask 077; echo "PADDOCK_MCP_KEY=$(openssl rand -hex 32)" >> ~/.config/paddock/env)
   systemctl --user restart paddock
   ```

2. Open **Settings**, **MCP**, **Servers**. Tap a device and press **Dock** for one agent, or **Dock all agents**. **Dock on all devices** does everything at once.
3. Start the agents that are open again, so that they see it.

Docking gives an agent Paddock’s tools and a short text on how to use them. **Undock** takes both back. It works for Claude, Codex, opencode, Gemini, Antigravity and Hermes.

> Warning: The key lets whoever has it run anything on your devices. Keep it like a password.

## What they can do then
| Tools | What for |
|---|---|
| `list_tabs`, `send_message`, `read_messages` | See who is in the other tabs and what they work on, and message them. A message is typed in the other tab, so you can follow it and join in |
| `list_devices`, `open_agent`, `wait`, `read_tab`, `send`, `read_file`, `close_tab` | Open other agents on any device, give them work and read the result |
| `attach_tab`, `detach_tab` | Give a tab to an agent as its child, or make a child your own |
| `create_tasks`, `update_tasks`, `list_tasks` | Keep the task list of the project |
| `publish_version`, `publish_files`, `edit_version`, `read_artifact`, `get_artifact`, `list_artifacts`, `list_files` | Make pages for you, called artifacts |
| `set_tab_title`, `notify`, `ask_plugin` | Name their tab, send you a notification, ask one of your plugins |

You don’t have to name a tool. Say what you want, for example: “Ask the agent in the api tab which port it uses”, or “Have Codex review this on my desktop while you write the tests”.

## Child tabs
An agent that opens another gets it as a child tab. The child sits after the tab that opened it, reports back once when it is done, and closes a minute later. Right-click it and choose **Detach** to keep it as your own. A child of Claude, Codex or Antigravity that is closed isn’t gone: a message from its parent opens it again, with its conversation.

## Tasks
Agents of one project share one list. You see it under **Tasks** in the panel at the right: to do, in progress and done. A done task waits until you have looked at it and tick it off.

## Artifacts
A report, a chart or a small app is easier to look at as a page than in a terminal. An agent publishes it, and you find it under **Artifacts** in the side panel. Each version is kept. Artifacts run closed off: they can’t reach Paddock, your sign-in or your devices.

## What they may do
**Settings**, **MCP**, **Permissions** has it for all agents at once: whether they may read, message, attach, type in and close the tabs you opened, and whether they may open tabs, read files, publish artifacts and send notifications. Typing in your tabs and closing them are off until you turn them on.

These cover Paddock’s own tools only. An agent with a shell can do whatever its own permissions allow.
