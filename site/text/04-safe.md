# Running it safely
about: Who can sign in, what plugins and agents can do, and how the Hub is protected.
group: Use Paddock
updated: 2027-01-02

> Warning: Anyone who can sign in to your Paddock controls every device in it. Don’t put it on the internet.

## Keep others out
- Paddock answers addresses in your home network and VPN only. It refuses requests that came through a reverse proxy.
- To reach it from outside, use a VPN such as WireGuard.
- Use a long password. Wrong tries are limited. Change it in **Settings**, **General**, **Paddock**. A new one signs out every browser that used the old one.
- Plain `http` can be read by others in the same network. Paddock also serves `https`, on port 8311, with a certificate of its own. Until your device trusts that, its browser warns you once.
- The key for agents, `PADDOCK_MCP_KEY`, is as strong as the password. Keep it in `~/.config/paddock/env` and nowhere else.

## Agents
- An agent can do what its own permissions allow. **Full permissions** lets it act without asking: use that only where you can afford a mistake.
- **Settings**, **MCP**, **Permissions** decides what agents may do with other tabs.
- What an agent reads on a web page or in a repo may hold instructions meant for it. Look at what it is about to do before you say yes.

## Themes, effects and bubbles
They are colours and shapes in a text file. They can’t run anything, whoever made them.

## Plugins
A plugin is a program. It runs in a closed-off page, without access to Paddock’s own page, your sign-in or your home network. It can do only what you agreed to, and Paddock’s server checks each request.

Look twice at these permissions, which Paddock shows in red. [All of them, one by one](../permissions/).

- **Run its scripts on devices you tick**: a script can do there all that you can. You can read each script before you agree, and tick only the devices it needs.
- **Open tabs, and read and type only in those**: it can run any command there.
- **Read your terminals**: everything that is written in them, also what should stay secret.
- **Type in your terminals**: that can run any command on any of your devices.

A plugin that reads your terminals and also uses the internet could send away what it reads. Is there no good reason for both? Don’t add it. When an update asks for more, or changes a script, Paddock asks you again.

## The Hub
- A person looks at every item, and at every new version, before it is listed. A review lowers the risk. It doesn’t prove that a plugin is safe.
- Each approved version is signed with a key that stays on the owner’s computer. Paddock holds the other half of the key, and installs from the Hub only when the signature and the sum of every file are right.
- What you install from a folder or a GitHub address isn’t signed. Paddock says **Not reviewed**.
- Something wrong with an item? Use **Report this item** on its page.

More on this: [what the Hub is and how it is kept safe](../hub/).
