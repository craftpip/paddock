const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const dev = require('./devices');

const MCP_KEY = process.env.PADDOCK_MCP_KEY || '';
delete process.env.PADDOCK_MCP_KEY; // terminals on this machine inherit our environment

const DATA = process.env.PADDOCK_DATA || path.join(os.homedir(), '.config/paddock');
fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
const config = JSON.parse(fs.readFileSync(path.join(DATA, 'config.json'), 'utf8'));
if (config.knock && !(/^https?:\/\/./.test(config.knock.url) && config.knock.key)) throw new Error('"knock" in config.json needs a url and a key');
const { SignInError, ...signIn } = require('./auth');
const auth = signIn.auth(DATA, config.knock);

const newId = () => crypto.randomBytes(5).toString('hex');
/** Agents Paddock looks for, by command name. Names that are also common other programs (amp, pi) are left out. */
const KNOWN = { codex: 'Codex', claude: 'Claude', opencode: 'opencode', gemini: 'Gemini', agy: 'Antigravity', qwen: 'Qwen', deepseek: 'DeepSeek', codewhale: 'CodeWhale',
  kimi: 'Kimi', hermes: 'Hermes', openclaw: 'OpenClaw', copilot: 'Copilot', 'cursor-agent': 'Cursor', aider: 'Aider', crush: 'Crush', droid: 'Droid',
  auggie: 'Auggie', cline: 'Cline', kilo: 'Kilo', 'kiro-cli': 'Kiro', goose: 'Goose', vibe: 'Vibe', grok: 'Grok', openhands: 'OpenHands', iflow: 'iFlow',
  codebuddy: 'CodeBuddy', mimo: 'MiMo' };

// ---------- state: projects, added agents and open tabs, shared by every browser
const STATE = path.join(DATA, 'state.json');
let state = { devices: [], projects: [], agents: [], tabs: [] };
if (fs.existsSync(STATE)) state = JSON.parse(fs.readFileSync(STATE, 'utf8')); // a broken file must stop us, not be overwritten
if (!state.agents) { // before 2026-12-21 a project carried its own command
  fs.copyFileSync(STATE, STATE + '.old');
  state.agents = [];
  const agentFor = (x) => {
    const word = x.command.split(/\s+/)[0];
    if (!x.command) return 'shell';
    if (x.command === word && Object.hasOwn(KNOWN, word)) return word;
    let a = state.agents.find((y) => y.device === x.device && y.command === x.command);
    if (!a) state.agents.push(a = { id: newId(), name: word.split('/').pop().slice(0, 40), device: x.device, command: x.command });
    return a.id;
  };
  for (const t of state.tabs) {
    t.agent = agentFor(t);
    t.place = /^home:/.test(t.project) ? `home:${t.device}` : t.project || `home:${t.device}`;
    delete t.project;
  }
  for (const p of state.projects) { p.last = agentFor(p); delete p.command; }
  save();
}
state.closed ||= []; // the last tabs the user closed
state.homes ||= {}; // when something last happened in a device's home folder, which is no project
state.mail ||= []; // messages between agents that aren't delivered yet
state.past ||= []; // closed child tabs with their conversation: a message from their parent continues them
state.devices ||= []; // added in the page: containers and other computers
const inBoxes = state.agents.filter((x) => x.container); // before container devices, these were listed on the device around them
if (inBoxes.length) fs.copyFileSync(STATE, STATE + '.before-containers');
for (const a of inBoxes) {
  let d = state.devices.find((x) => x.on === a.device && x.container === a.container);
  if (!d) state.devices.push(d = { id: newId(), name: a.container, on: a.device, container: a.container });
  const id = Object.hasOwn(KNOWN, a.command) ? a.command : a.id;
  for (const t of state.tabs.filter((x) => x.agent === a.id)) { Object.assign(t, { device: d.id, place: `home:${d.id}`, agent: id }); delete t.container; }
  for (const p of state.projects.filter((x) => x.last === a.id)) delete p.last;
  if (id === a.id) { a.device = d.id; delete a.container; } else state.agents = state.agents.filter((x) => x !== a);
}
if (inBoxes.length) save();
function save() {
  fs.writeFileSync(STATE + '.tmp', JSON.stringify(state, null, 1), { mode: 0o600 });
  fs.renameSync(STATE + '.tmp', STATE);
}

/** A device to run things on. A container is reached through the device it runs on. */
function device(id) {
  const own = config.devices.find((d) => d.id === id);
  if (own) return own;
  const added = state.devices.find((d) => d.id === id);
  if (!added || !added.container) return added;
  const on = device(added.on);
  return on && { ...on, id: added.id, name: added.name, container: added.container, icon: 'container' };
}
const allDevices = () => [...config.devices, ...state.devices].map((x) => device(x.id)).filter(Boolean);
const clamp = (n, lo, hi, def) => Math.max(lo, Math.min(hi, parseInt(n, 10) || def));
class Fail extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }

function explain(r, d, dir) {
  if (r.offline) return new Fail(502, `Can't reach ${d.name}. Is it on?`, { offline: true });
  if (r.code === 41) return new Fail(400, `${dir} doesn't exist on ${d.name}.`);
  if (r.code === 45) return new Fail(502, `The container ${d.container} isn't running.`);
  if (r.code === 46) return new Fail(400, `${dir} doesn't exist in ${d.name}.`);
  if (r.code === 47) return new Fail(400, `Docker isn't available on ${d.name}.`);
  if (r.code === 42) return new Fail(500, `tmux isn't installed on ${d.name}.`);
  return new Fail(500, r.err || `Couldn't start the terminal on ${d.name}.`);
}

const badPath = (p) => (!/^(\/|~$|~\/)/.test(p) ? 'The folder must start with / or ~/.' : /[\x00-\x1f\x7f]/.test(p) ? 'The folder must be one line.' : '');

/** What the folder browser shows. Paths in the home folder are written with ~. */
async function browse(d, dir) {
  const bad = badPath(dir);
  if (bad) throw new Fail(400, bad);
  const setup = d.container && await dev.containerSetup(d, { container: d.container, agent: '', dir }, DATA);
  if (setup && setup.code !== 0) throw explain(setup, d, dir);
  const r = await dev.folders(d, dir, setup, DATA);
  if (r.code !== 0) throw explain(r, d, dir);
  const home = r.home.replace(/\/+$/, '');
  const short = (p) => (home && p === home ? '~' : home && p.startsWith(home + '/') ? '~' + p.slice(home.length) : p);
  const byName = (a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
  return { path: short(r.at), parent: r.at === '/' ? '' : short(path.posix.dirname(r.at)), folders: r.names.sort(byName) };
}

async function readProject(b) {
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const p = { name: text(b.name, 40), device: text(b.device, 40), path: text(b.path, 500) || '~' };
  if (!p.name) throw new Fail(400, 'Give the project a name.');
  const d = device(p.device);
  if (!d) throw new Fail(400, 'Pick a device.');
  const bad = badPath(p.path);
  if (bad) throw new Fail(400, bad);
  const r = d.container ? await dev.containerSetup(d, { container: d.container, agent: '', dir: p.path }, DATA) : await dev.folderExists(d, p.path, DATA);
  if (r.code === 41 || r.code === 46) throw explain(r, d, p.path); // an offline device is fine: the folder is checked again on open
  return p;
}

/** Full permissions: each agent's own way to never ask before it acts. Others (a shell, Hermes, OpenClaw) start as they are.
 *  Codex keeps its sandbox and works as always; what it would ask you, its automatic reviewer decides. */
const FULL = { claude: '--dangerously-skip-permissions', codex: '--approve-for-me', gemini: '--yolo', opencode: '--auto', agy: '--dangerously-skip-permissions' };
function fullCommand(command) {
  const m = /^((?:\S*\/)?(claude|codex|opencode|gemini|agy))((?:\s+[\w@%+=:,.\/~-]+)*)$/.exec(command);
  if (!m || (m[3] && !/^\s+-/.test(m[3]))) return command; // not an agent, or a subcommand: left alone
  const flag = FULL[m[2]];
  return m[3].split(/\s+/).includes(flag.split(' ')[0]) ? command : `${m[1]} ${flag}${m[3]}`;
}

/** The command that picks up the agent's last conversation in this folder, or '' when there is no such thing. */
function resumeCommand(command) {
  if (/^hermes( -p [\w.-]+)?$/.test(command)) return `${command} --continue`;
  if (/^openclaw tui --session agent:[\w.-]+:new$/.test(command)) return command.replace(/new$/, 'main');
  const m = /^((?:\S*\/)?(claude|codex|opencode|gemini|agy))((?:\s+[\w@%+=:,.\/~-]+)*)$/.exec(command);
  if (!m) return ''; // not an agent, or a line too complex to change safely
  const [, bin, agent, rest] = m;
  if (rest && !/^\s+-/.test(rest)) return ''; // a subcommand or a prompt
  return bin + { claude: ' --continue', codex: ' resume --last', opencode: ' --continue', gemini: ' --resume latest', agy: ' --continue' }[agent] + rest;
}

// ---------- agents: the ones found on a device, the ones added by hand, and a plain shell
const found = new Map(); // device id -> { at, list }

async function agentsOn(d) {
  let f = found.get(d.id);
  if (!f || Date.now() - f.at > 60000) {
    const r = await dev.installed(d, Object.keys(KNOWN), DATA);
    if (r.offline || r.code === 45) throw explain(r, d);
    // A tool with several agents lists them right below it.
    const list = r.names.flatMap((n) => (n === 'hermes' ? [n, ...r.hermes.map((p) => `hermes:${p}`)]
      : n === 'openclaw' ? (r.openclaw.length ? r.openclaw : ['main']).map((a) => `openclaw:${a}`) : [n]));
    f = { at: Date.now(), list };
    found.set(d.id, f);
  }
  return [...f.list.map((n) => agentOn(d.id, n)), ...state.agents.filter((a) => a.device === d.id), agentOn(d.id, 'shell')];
}

function agentOn(deviceId, id) {
  if (id === 'shell') return { id, name: 'Shell', command: '' };
  if (Object.hasOwn(KNOWN, id)) return { id, name: KNOWN[id], command: id };
  const m = /^(hermes|openclaw):([A-Za-z0-9][\w.-]{0,63})$/.exec(id);
  if (m) {
    const name = m[2] === 'main' ? 'OpenClaw' : m[2][0].toUpperCase() + m[2].slice(1);
    // OpenClaw names its conversations. `new` becomes one of this tab's own; Continue opens the agent's main one.
    return { id, name, group: KNOWN[m[1]], command: m[1] === 'hermes' ? `hermes -p ${m[2]}` : `openclaw tui --session agent:${m[2]}:new` };
  }
  return find(state.agents.filter((a) => a.device === deviceId), id);
}

/** A container on a device, or another computer reached over SSH. */
async function addDevice(b) {
  const name = String(b.name ?? '').trim().slice(0, 40);
  const d = { id: newId(), name };
  if (b.container) {
    d.container = String(b.container); d.on = String(b.on);
    if (!/^[a-zA-Z0-9][\w.-]{0,127}$/.test(d.container)) throw new Fail(400, "That isn't a container name.");
    if (!config.devices.some((x) => x.id === d.on) && !state.devices.some((x) => x.id === d.on && !x.container)) throw new Fail(400, 'Pick the device it runs on.');
    if (state.devices.some((x) => x.on === d.on && x.container === d.container)) throw new Fail(409, `${d.container} is already added.`);
    d.name ||= d.container;
    return d;
  }
  const m = /^([A-Za-z0-9_][\w.-]*@[A-Za-z0-9][\w.-]*)(?::(\d{1,5}))?$/.exec(String(b.ssh ?? '').trim());
  if (!m) throw new Fail(400, 'Write the address as user@host, or user@host:port.');
  if (!name) throw new Fail(400, 'Give the computer a name.');
  d.ssh = m[1]; d.icon = 'desktop';
  if (m[2]) d.port = Number(m[2]);
  const r = await dev.run(d, 'command -v tmux >/dev/null 2>&1 || exit 42', DATA);
  if (r.offline) throw new Fail(502, `Can't sign in to ${d.ssh}. It must be on and accept Paddock's SSH key. ${r.err.split('\n').pop()}`);
  if (r.code) throw explain(r, d);
  return d;
}

function readAgent(b) {
  const text = (v, max) => String(v ?? '').trim().slice(0, max);
  const a = { name: text(b.name, 40), device: text(b.device, 40), command: text(b.command, 1000) };
  if (!device(a.device)) throw new Fail(400, 'Pick a device.');
  if (!a.name || !a.command) throw new Fail(400, 'Give the agent a name and a command.');
  if (/[\x00-\x1f\x7f]/.test(a.command)) throw new Fail(400, 'The command must be one line.');
  return a;
}

/** Where a tab opens: a device's home folder (`home:<device>`) or a project's folder. */
function placeOf(id) {
  const d = /^home:/.test(id) && device(id.slice(5));
  return d ? { id, device: d.id, path: '~' } : find(state.projects, id);
}

/** The line to type for a tab in a container. */
async function containerCommand(d, tab, command, prompt) {
  const agent = command.split(/\s+/)[0].split('/').pop();
  const c = await dev.containerSetup(d, { container: d.container, agent, dir: tab.path }, DATA);
  if (c.code !== 0) throw explain(c, d, tab.path);
  tab.user = c.user;
  if (prompt) command = await withPrompt(d, tab, command, prompt);
  const run = !command ? `sh -c ${dev.q('exec $(command -v bash || echo sh)')}` : /^[\w@%+=:,.\/ -]+$/.test(command) ? command : `sh -c ${dev.q(command)}`;
  return ['docker exec -it', '-u', c.user, '-e', dev.q(`HOME=${c.home}`), '-e TERM=xterm-256color -e LANG=C.UTF-8 -e', `PADDOCK=t-${tab.id}`,
    '-w', dev.q(c.dir), d.container, run].join(' ');
}

/** How an agent takes its first prompt and then stays open. Others get it typed. */
const FIRST = { claude: ' -- ', codex: ' -- ', opencode: ' --prompt=', gemini: ' --prompt-interactive=', agy: ' --prompt-interactive=' };
const firstPrompt = (command) => FIRST[/^(?:\S*\/)?([\w-]+)(?:\s+-[\w@%+=:,.\/~-]+)*$/.exec(command)?.[1]];
/** The prompt goes through a file: it can be long, and have any character in it. */
async function withPrompt(d, tab, command, prompt) {
  const r = await dev.putFile(d, { name: `${tab.id}-prompt.txt`, data: Buffer.from(prompt), user: tab.user }, DATA);
  if (r.offline) throw explain(r, d);
  if (r.code !== 0 || !r.path) throw new Fail(502, `Couldn't save the prompt on ${d.name}.`);
  return `${command}${firstPrompt(command) || firstPrompt(tab.command)}"$(cat ${dev.q(r.path)})"`; // a fork starts with more than its usual command
}

function tabName(base) {
  const used = new Set(state.tabs.map((t) => t.name));
  let name = base;
  for (let i = 2; used.has(name); i++) name = `${base} ${i}`;
  return name;
}

async function start(tab, size, prompt, resume) {
  const d = device(tab.device);
  if (!d) throw new Fail(400, 'That device is no longer configured.');
  let command = resume || (size.continue === true && resumeCommand(tab.command)) || tab.command;
  if (/^openclaw tui --session agent:[\w.-]+:new$/.test(command)) command = command.replace(/new$/, `paddock-${tab.id}`);
  command = inline(command);
  if (d.container) command = await containerCommand(d, tab, command, prompt);
  else if (prompt) command = await withPrompt(d, tab, command, prompt);
  const r = await dev.create(d, `t-${tab.id}`, {
    dir: d.container ? '~' : tab.path, command, cols: clamp(size.cols, 24, 400, 120), rows: clamp(size.rows, 8, 150, 32),
  }, DATA);
  if (r.code !== 0) throw explain(r, d, tab.path);
}

/** Tabs in order, each child right after its parent, among its brothers and sisters as they were: a child never leaves its parent's side. */
function grouped(tabs) {
  const ids = new Set(tabs.map((t) => t.id)); const kids = new Map(); const out = [];
  for (const t of tabs) if (t.parent && ids.has(t.parent) && t.parent !== t.id) kids.set(t.parent, [...(kids.get(t.parent) || []), t]);
  const put = (t, n = 0) => { if (out.includes(t) || n > 50) return; out.push(t); for (const k of kids.get(t.id) || []) put(k, n + 1); };
  for (const t of tabs) if (!(t.parent && ids.has(t.parent))) put(t);
  for (const t of tabs) put(t); // a loop of parents, which shouldn't be
  return out;
}

/** Whether tab t was opened by the agent in tab id, or by one of its children. */
const under = (t, id) => { for (let x = t, n = 0; x?.parent && n < 50; x = state.tabs.find((y) => y.id === x.parent), n++) if (x.parent === id) return true; return false; };
/** Open a tab: { tab, prompted }. Only /mcp gives a folder, a name, a prompt, the agent's tab it is a child of, and a first command (a fork's);
 *  `prompted` says if the agent got the prompt along. */
async function openTab(place, agent, size, { folder, name, prompt, mcp, after, parent, first, full } = {}) {
  const bad = folder && (folder.length > 500 ? 'That folder is too long.' : badPath(folder));
  if (bad) throw new Fail(400, bad);
  const base = name || place.name || agent.name;
  const tab = { id: newId(), place: place.id, agent: agent.id, name: base, device: place.device, path: folder || place.path, command: full ? fullCommand(agent.command) : agent.command, opened: Date.now(), ...(full && fullCommand(agent.command) !== agent.command && { full: true }), ...(mcp && { mcp }), ...(parent && { parent }) };
  const prompted = !!prompt && !!firstPrompt(agent.command);
  await start(tab, size, prompted && prompt, first);
  if (parent) after = state.tabs.findLast((t) => t.id === parent || under(t, parent))?.id; // a child goes after its parent and the children it has
  tab.name = tabName(base);
  const at = after ? state.tabs.findIndex((t) => t.id === after) : -1; // right after the tab it was opened from, or last
  state.tabs.splice(at < 0 ? state.tabs.length : at + 1, 0, tab); state.tabs = grouped(state.tabs); // opened beside a parent: after its whole group
  if (place.name && !mcp) place.last = agent.id;
  active(tab, !mcp);
  save();
  return { tab, prompted };
}
async function closeTab(tab, { onlyKept } = {}) {
  const d = device(tab.device);
  const kind = /^(?:\S*\/)?(claude|codex|agy)(?:\s|$)/.exec(tab.command)?.[1];
  const talk = d && !d.container && kind && (kind === 'claude' ? !tab.mcp || tab.parent : tab.mcp && tab.parent)
    ? await dev.conversation(d, `t-${tab.id}`, DATA, kind, { dir: tab.path, since: tab.opened || 0,
      until: Math.min(...state.tabs.filter((x) => x !== tab && x.device === tab.device && x.path === tab.path && /^(?:\S*\/)?codex(?:\s|$)/.test(x.command) && x.opened > (tab.opened || 0)).map((x) => x.opened), Infinity) % Infinity || 0 }).catch(() => '') : ''; // none: no end
  if (onlyKept && !(tab.mcp && tab.parent && /^[0-9a-f]{8}-/.test(talk))) return false; // it couldn't be opened again: stays
  if (!tab.mcp) { // can be opened again
    if (state.tabs.includes(tab)) state.closed = [...state.closed, { tab, talk, at: state.tabs.indexOf(tab) }].slice(-10);
  } else if (tab.parent && /^[0-9a-f]{8}-/.test(talk) && state.tabs.includes(tab)) { // a child: finished, not gone, as Claude's subagents are
    state.past = [...state.past.filter((p) => p.tab.id !== tab.id), { tab, talk, at: Date.now() }].slice(-40);
  }
  if (d?.container) dev.killInContainer(d, { container: d.container, user: tab.user }, `t-${tab.id}`, DATA); // takes a few seconds; no need to wait
  if (d) await dev.kill(d, `t-${tab.id}`, DATA);
  state.tabs = state.tabs.filter((t) => t !== tab); state.mail = state.mail.filter((m) => m.to !== tab.id); save();
  for (const live of clients.get(tab.id) || []) live.close(4004, 'closed');
  for (const child of state.tabs.filter((t) => t.parent === tab.id)) await closeTab(child).catch((e) => console.error(e)); // its children go with it, as subagents do
  return true;
}

/** Open the tab that was closed last again, where it was: a new session, in which the agent goes on with its conversation. */
async function reopenTab(size) {
  const last = state.closed.pop();
  if (!last) throw new Fail(404, 'There is no closed tab to reopen.');
  save(); // at once, so that two requests don't open the same one
  const { id: was, user, ...old } = last.tab; const { command } = old;
  const tab = { ...old, id: newId() };
  let resume = resumeCommand(command) || command;
  if (/^openclaw tui --session agent:[\w.-]+:new$/.test(command)) { tab.talk = old.talk || was; resume = command.replace(/new$/, `paddock-${tab.talk}`); } // named after the tab it began in
  else if (last.talk && last.talk !== 'new') resume = command.replace(/^(\S+)/, `$1 --resume ${last.talk}`);
  // "The last conversation" in that folder may be the one another tab is in.
  else if (last.talk === 'new' || state.tabs.some((t) => t.device === tab.device && t.path === tab.path && t.command === command)) resume = command;
  try { await start(tab, { cols: size.cols, rows: size.rows }, undefined, resume); } catch (e) {
    if (e.extra?.offline) { state.closed.push(last); save(); } // later, perhaps; a folder or device that is gone won't come back
    throw e;
  }
  if (state.tabs.some((t) => t.name === tab.name)) tab.name = tabName(tab.name.replace(/ \d+$/, ''));
  state.tabs.splice(last.at, 0, tab); state.tabs = grouped(state.tabs);
  for (const p of state.past) if (p.tab.parent === was) p.tab.parent = tab.id; // its closed children are its own again
  save();
  return tab;
}

/** The command that opens conversation `talk` again, in each agent's own way. */
/** Codex draws on the full-screen page and takes no wheel there, so nothing scrolls: in the terminal's own lines it scrolls as Claude does. */
function inline(command) {
  const m = /^((?:\S*\/)?codex)((?:\s+(?:resume|fork)\b)?(?:\s+[\w@%+=:,.\/~-]+)*)$/.exec(command);
  if (!m || /\s--no-alt-screen\b/.test(command)) return command;
  if (m[2] && !/^\s+(?:-|resume\b|fork\b)/.test(m[2])) return command; // another subcommand: left alone
  return `${command} --no-alt-screen`;
}
function again(command, talk) {
  const m = /^((?:\S*\/)?(claude|codex|agy))(\s.*)?$/.exec(command); const rest = m?.[3] || '';
  if (m?.[2] === 'codex') return `${m[1]} resume ${talk}${rest}`;
  if (m?.[2] === 'agy') return `${m[1]} --conversation ${talk}${rest}`;
  return `${command} --resume ${talk}`;
}

/** A closed child again, with the same id, going on with its conversation: { tab, prompted }. */
async function reviveTab(id, size, prompt) {
  const i = state.past.findIndex((p) => p.tab.id === id);
  if (i < 0) throw new Fail(404, 'That child tab is gone.');
  const [last] = state.past.splice(i, 1); save(); // at once, so that two requests don't open it twice
  const tab = { ...last.tab };
  const prompted = !!prompt && !!firstPrompt(tab.command);
  try { await start(tab, size, prompted && prompt, again(tab.command, last.talk)); } catch (e) {
    if (e.extra?.offline) { state.past.push(last); save(); } // later, perhaps
    throw e;
  }
  if (state.tabs.some((t) => t.name === tab.name)) tab.name = tabName(tab.name.replace(/ \d+$/, ''));
  const after = state.tabs.findLastIndex((t) => t.id === tab.parent || under(t, tab.parent));
  state.tabs.splice(after < 0 ? state.tabs.length : after + 1, 0, tab);
  save();
  return { tab, prompted };
}

const find = (list, id) => list.find((x) => x.id === id) || (() => { throw new Fail(404, 'That is already gone.'); })();

const agentOrNull = (p) => { try { return agentOn(p.device, p.last); } catch { return null; } };
const agentName = (t) => agentOrNull({ device: t.device, last: t.agent })?.name || t.command.split(/\s+/)[0] || 'Shell';
const mark = (x) => ({ ...x, resumes: !!resumeCommand(x.command) });

// ---------- which terminals are working: those whose text keeps changing. Looked up only while a page asks, so an unwatched Paddock does nothing.
const entered = new Map(); // tab id -> when the user last pressed Enter there: new work for a child, so it reports again
const touched = new Map(); // tab id -> when the user last typed, resized or opened it: what it prints then is an answer to that
const changing = new Map(); // tab id -> up to 5: one more for each look that found new text, one less for each that didn't. Working from 3
const text = new Map(); // tab id -> checksum of its text at the last look
const asking = new Set(); // ids of the tabs whose program asks the user something
const waiting = new Set(); // ids of the tabs whose agent has work going on in the background, its screen still meanwhile
const looked = new Map(); // device id -> { at, wait }
const running = new Map(); // device id -> the look under way
async function look(d) {
  const last = looked.get(d.id);
  if (last && Date.now() - last.at < last.wait) return;
  if (last && Date.now() - last.at > 15000) for (const t of state.tabs) if (t.device === d.id) { changing.delete(t.id); text.delete(t.id); waiting.delete(t.id); } // nobody watched for a while; all screens are read again below
  const me = { at: Date.now(), wait: 20000 }; looked.set(d.id, me); // no second look while this one runs
  const gap = last ? (Date.now() - last.at) / 1000 : Infinity; // a question stays still, so after a while without looking all screens are read
  const now = await dev.screens(d, DATA, gap > 15 ? 1e9 : Math.ceil(gap) + 3, state.tabs.filter((t) => t.device === d.id && asking.has(t.id)).map((t) => `t-${t.id}`));
  if (!now) { me.at = Date.now(); me.wait = 60000; } else me.wait = 700; // every 0.7 s from the start of the last look; a device that is off is left alone for a minute
  for (const t of state.tabs) {
    if (t.device !== d.id) continue;
    const seen = now?.get(`t-${t.id}`); const sum = seen?.sum; const was = text.get(t.id); const n = changing.get(t.id) || 0;
    if (sum) { text.set(t.id, sum); asking[seen.asks ? 'add' : 'delete'](t.id); waiting[seen.behind ? 'add' : 'delete'](t.id); } // a still screen isn't read again, and doesn't need to be: it changes when that work ends
    const on = sum && ((was && sum !== was && (n >= 3 || Date.now() - (touched.get(t.id) || 0) > 2500)) || seen.spins); // typing doesn't start it, and doesn't stop it; a spinner shows work
    changing.set(t.id, seen?.spins ? 5 : on ? Math.min(5, n + 1) : Math.max(0, n - 1)); // looks come every 0.7 s: working after 3 in a row, until 3 without; at once when the agent says so
    if (on && n >= 2) active(t);
  }
}
/** Something happened in a tab: the user sent something or opened it, or its agent is working. Its project, or home folder, keeps when (`used`) and since when without a pause (`since`). */
const PAUSE = 60_000;
let saving = null;
function active(tab, byUser) {
  const p = tab && (state.projects.find((x) => x.id === tab.place) || /^home:/.test(tab.place) && (state.homes[tab.place] ||= { id: tab.place })); if (!p) return;
  const now = Date.now();
  if (byUser || now - (p.used || 0) > PAUSE) p.since = now;
  p.used = now;
  saving ||= setTimeout(() => { saving = null; save(); }, 5000).unref();
}
/** Projects by latest activity. Those active right now go by when that began, or two agents at work would keep changing places. */
function recent() {
  const now = Date.now(); const on = (p) => now - p.used < PAUSE;
  return [...state.projects, ...Object.values(state.homes)].filter((p) => p.used).sort((a, b) => on(b) - on(a) || (on(a) ? b.since - a.since : b.used - a.used)).map((p) => p.id);
}
/** What the screens show now: it waits for the look it starts, but a slow device doesn't hold it up for long. */
async function working() {
  const looks = [];
  for (const id of new Set(state.tabs.map((t) => t.device))) {
    const d = device(id); if (!d) continue;
    if (!running.has(id)) running.set(id, look(d).catch(() => {}).finally(() => running.delete(id)));
    looks.push(running.get(id));
  }
  await Promise.race([Promise.all(looks), new Promise((r) => setTimeout(r, 1200))]); // a fresh answer, unless a device is slow
  return { tabs: state.tabs.filter((t) => (changing.get(t.id) >= 3 || waiting.has(t.id)) && !asking.has(t.id)).map((t) => t.id), asks: state.tabs.filter((t) => asking.has(t.id)).map((t) => t.id), recent: recent() };
}

async function api(method, parts, query, body) {
  if (method === 'GET' && parts[0] === 'working') return working();
  const [what, id, action] = parts;
  if (method === 'GET' && what === 'tabs' && action === 'cwd') { // where its shell is now, for the file explorer
    const tab = find(state.tabs, id); const d = device(tab.device);
    const r = d && !d.container ? await dev.cwd(d, `t-${id}`, DATA) : { code: 1 };
    return { device: tab.device, path: (r.code === 0 && r.out.trim()) || tab.path };
  }
  if (method === 'POST' && action === 'move' && (what === 'tabs' || what === 'projects')) { // put it before another one, or last
    const item = find(state[what], id);
    const rest = state[what].filter((x) => x !== item);
    const at = rest.findIndex((x) => x.id === body.before);
    rest.splice(at < 0 ? rest.length : at, 0, item);
    state[what] = what === 'tabs' ? grouped(rest) : rest; save();
    return {};
  }
  if (what === 'artifacts') { // pages agents made; the user looks at them and deletes them, only agents make them
    try {
      if (method === 'GET' && !id) return arts.list();
      if (method === 'GET') return { ...arts.meta(id), key: arts.key(id) }; // its page and files load under this
      if (method === 'DELETE') { arts.remove(id); return {}; }
    } catch (e) { throw e instanceof arts.Refused ? new Fail(404, 'That artifact is gone.') : e; }
  }
  if (method === 'GET' && what === 'state') {
    return { artifacts: arts.list().map((a) => ({ ...a, key: arts.key(a.slug) })), recent: recent(), projects: state.projects.map(({ used, since, ...p }) => {
      const last = p.last && agentOrNull(p);
      return { ...p, resumes: !!last && !!resumeCommand(last.command) };
    }), tabs: state.tabs.map((t) => ({ ...mark(t), agentName: agentName(t) })), devices: allDevices().map((d) => {
      const added = state.devices.find((x) => x.id === d.id);
      return { id: d.id, name: d.name, icon: d.icon || (d.local ? 'server' : 'desktop'), added: !!added, container: !!d.container, on: added?.on && device(added.on)?.name };
    }) };
  }
  if (what === 'agents') {
    if (method === 'GET') return (await agentsOn(find(allDevices(), id))).map(mark);
    if (method === 'POST') { const a = { id: newId(), ...readAgent(body) }; state.agents.push(a); save(); return a; }
    if (method === 'DELETE') { const a = find(state.agents, id); state.agents = state.agents.filter((x) => x !== a); save(); return {}; }
  }
  if (method === 'GET' && what === 'folders') return browse(find(allDevices(), id), (query.get('path') || '~').slice(0, 500));
  if (method === 'GET' && what === 'containers') {
    const d = find(allDevices().filter((x) => !x.container), id);
    const r = await dev.scanContainers(d, Object.keys(KNOWN), DATA);
    if (r.code !== 0) throw explain(r, d);
    return r.found.map((f) => ({ container: f.container, agents: f.agents.map((a) => KNOWN[a]), added: state.devices.some((x) => x.on === d.id && x.container === f.container) }));
  }
  if (what === 'devices') {
    if (method === 'POST') { const d = await addDevice(body); state.devices.push(d); save(); return d; }
    if (method === 'DELETE') {
      const d = find(state.devices, id);
      if (state.tabs.some((t) => t.device === id)) throw new Fail(409, `Close the tabs on ${d.name} first.`);
      if (state.projects.some((p) => p.device === id)) throw new Fail(409, `Delete the projects on ${d.name} first.`);
      if (state.devices.some((x) => x.on === id)) throw new Fail(409, `Remove the containers on ${d.name} first.`);
      state.devices = state.devices.filter((x) => x !== d);
      state.agents = state.agents.filter((a) => a.device !== id); save();
      return {};
    }
  }
  if (what === 'projects') {
    if (method === 'POST') { const p = { id: newId(), ...await readProject(body) }; state.projects.push(p); save(); return p; }
    if (method === 'PUT') { const next = await readProject(body); const p = Object.assign(find(state.projects, id), next); save(); return p; }
    if (method === 'DELETE') { const p = find(state.projects, id); state.projects = state.projects.filter((x) => x !== p); save(); return {}; }
  }
  if (what === 'tabs') {
    if (method === 'POST' && !id) {
      const place = placeOf(String(body.place));
      const folder = typeof body.folder === 'string' && body.folder ? body.folder : undefined; // from the file explorer
      return (await openTab(place, agentOn(place.device, String(body.agent)), body, { folder, full: body.full === true, after: typeof body.after === 'string' ? body.after : undefined })).tab;
    }
    if (method === 'POST' && id === 'reopen') return reopenTab(body);
    const tab = find(state.tabs, id);
    const d = device(tab.device);
    if (method === 'POST' && action === 'restart') {
      if (d && await dev.status(d, `t-${id}`, DATA) === 'alive') return tab;
      await start(tab, body); save();
      return tab;
    }
    if (method === 'DELETE') {
      if (d && !query.has('force')) {
        const f = await dev.foreground(d, `t-${id}`, DATA);
        if (f.offline) throw new Fail(409, `${d.name} can't be reached, so anything running in this tab stays running there. Remove the tab anyway?`);
        if (f.name) throw new Fail(409, `${d.container ? tab.command.split(/\s+/)[0] || 'A shell' : f.name} is still running in ${tab.name}. Closing the tab stops it.`);
      }
      await closeTab(tab);
      return {};
    }
  }
  throw new Fail(404, 'Not found');
}

// ---------- http
const nm = (p) => path.join(__dirname, 'node_modules', p);
const FILES = {
  '/themes.js': [path.join(__dirname, 'ui/themes.js'), 'text/javascript; charset=utf-8'],
  '/springs.js': [path.join(__dirname, 'ui/springs.js'), 'text/javascript; charset=utf-8'],
  '/': [path.join(__dirname, 'ui/index.html'), 'text/html; charset=utf-8'],
  '/icons.js': [path.join(__dirname, 'ui/icons.js'), 'text/javascript; charset=utf-8'],
  '/links.js': [path.join(__dirname, 'ui/links.js'), 'text/javascript; charset=utf-8'],
  '/painter.js': [path.join(__dirname, 'ui/painter.js'), 'text/javascript; charset=utf-8'],
  '/files.js': [path.join(__dirname, 'ui/files.js'), 'text/javascript; charset=utf-8'],
  '/app.js': [path.join(__dirname, 'ui/app.js'), 'text/javascript; charset=utf-8'],
  '/manifest.json': [path.join(__dirname, 'ui/manifest.json'), 'application/manifest+json'],
  '/sw.js': [path.join(__dirname, 'ui/sw.js'), 'text/javascript'],
  '/icon-192.png': [path.join(__dirname, 'ui/icon-192.png'), 'image/png'],
  '/icon-512.png': [path.join(__dirname, 'ui/icon-512.png'), 'image/png'],
  '/icon-full.png': [path.join(__dirname, 'ui/icon-full.png'), 'image/png'],
  '/logo.svg': [path.join(__dirname, 'ui/logo.svg'), 'image/svg+xml'],
  '/xterm.js': [nm('@xterm/xterm/lib/xterm.js'), 'text/javascript; charset=utf-8'],
  '/xterm.css': [nm('@xterm/xterm/css/xterm.css'), 'text/css; charset=utf-8'],
  '/fit.js': [nm('@xterm/addon-fit/lib/addon-fit.js'), 'text/javascript; charset=utf-8'],
};
// A page that stays open keeps running the code it was loaded with. It says which version that is when it connects.
const VERSION = require('crypto').createHash('sha256').update(Object.values(FILES).map(([f]) => fs.readFileSync(f, 'utf8')).join('')).digest('hex').slice(0, 12);
const HEADERS = {
  'X-Frame-Options': 'DENY', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-cache',
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; img-src 'self' data: blob:; media-src 'self' blob:; frame-ancestors 'none'",
};

const MAX_FILE = 32 * 1024 * 1024;
function readFile(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size <= MAX_FILE) parts.push(c); else { parts.length = 0; reject(new Fail(413, 'That file is larger than 32 MB.')); }
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

/** A pasted or dropped file, saved on the tab's device. The answer is its path there. */
async function addFile(id, name, req) {
  const tab = find(state.tabs, id);
  const d = device(tab.device);
  if (!d) throw new Fail(400, 'That device is no longer configured.');
  const data = await readFile(req);
  if (!data.length) throw new Fail(400, 'That file is empty.');
  // Plain names only: the path is typed into the terminal.
  const safe = name.normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/^[-.]+/, '').slice(-60) || 'file';
  const r = await dev.putFile(d, { name: `${newId()}-${safe}`, data, user: tab.user }, DATA);
  if (r.offline) throw explain(r, d);
  if (r.code !== 0 || !r.path) throw new Fail(502, `Couldn't save the file on ${d.name}.`);
  return { path: r.path };
}

const TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', svg: 'image/svg+xml',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', pdf: 'application/pdf',
};
// Keys pressed in an artifact's page stay there: Paddock's own ones (the next tab, close, new, the first to the ninth) are passed up to it. Added as it is served, not kept.
const KEYS_UP = `<script>addEventListener('keydown',function(e){var m=e.ctrlKey||e.metaKey;if(!m||e.altKey||!(e.key==='Tab'||/^[1-9wWtT]$/.test(e.key)))return;if(e.key==='Tab')e.preventDefault();parent.postMessage({paddockKey:{key:e.key,code:e.code,ctrl:e.ctrlKey,meta:e.metaKey,shift:e.shiftKey}},'*')},true)</script>`;
const withKeys = (html) => (/<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => h + KEYS_UP) : html.replace(/^(\s*<!doctype[^>]*>)/i, (d) => d + KEYS_UP));
/** The bytes of one file on a tab's device, as the tab's user: for an artifact's files. Up to 32 MB. */
async function fileBytes(tab, p) {
  const d = device(tab.device);
  if (!d) throw new Fail(400, 'That device is no longer configured.');
  if (!p || p.length > 4096 || /[\x00-\x1f\x7f]/.test(p)) throw new Fail(400, `${p} is not a file name.`);
  const r = await dev.getFile(d, `t-${tab.id}`, { names: [p], dir: tab.path, user: tab.user, max: MAX_FILE }, DATA);
  if (r.offline) throw explain(r, d);
  if (r.code === 50) throw new Fail(400, `${p} is a folder: name each file.`);
  if (r.code === 51) throw new Fail(403, `${p} can't be read by the user Paddock signs in as.`);
  if (r.code !== 0 || !r.path) throw new Fail(404, `${p} isn't on ${d.name}.`);
  if (r.size > MAX_FILE) throw new Fail(413, `${p} is larger than 32 MB.`);
  return r.data;
}
const WEB = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', json: 'application/json', txt: 'text/plain; charset=utf-8', csv: 'text/csv; charset=utf-8', html: 'text/html; charset=utf-8', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf', otf: 'font/otf', glb: 'model/gltf-binary', wasm: 'application/wasm' }; // an artifact's other files
/** A file named in a tab's terminal. Never sent as a page or a script: it must not run here, where it could use every terminal. */
async function showFile(id, names) {
  const tab = find(state.tabs, id);
  const d = device(tab.device);
  if (!d) throw new Fail(400, 'That device is no longer configured.');
  names = names.slice(0, 8);
  if (!names.length || names.some((n) => !n || n.length > 4096 || /[\x00-\x1f\x7f]/.test(n))) throw new Fail(400, 'That is not a file name.');
  const r = await dev.getFile(d, `t-${id}`, { names, dir: tab.path, user: tab.user, max: MAX_FILE }, DATA);
  const name = names[0].split('/').pop() || names[0];
  if (r.offline) throw explain(r, d);
  if (r.code === 50) return [{ folder: r.out.toString().trim().split('\n').pop() }, 'application/json', { 'X-Folder': '1', 'Cache-Control': 'no-store' }]; // shown in Files
  if (r.code === 51) throw new Fail(403, `${name} can't be read by the user Paddock signs in as.`);
  if (r.code !== 0 || !r.path) throw new Fail(404, `${name} isn't on ${d.name}.`);
  const media = /^(video|audio)\//.test(TYPES[/\.(\w+)$/.exec(r.path)?.[1].toLowerCase()] || '');
  if (media) return [{ stream: r.path, size: r.size }, 'application/json', { 'X-Stream': '1', 'Cache-Control': 'no-store' }]; // played as it comes, any size: from the file explorer's route
  if (r.size > MAX_FILE) throw new Fail(413, `${name} is larger than 32 MB.`);
  const type = TYPES[/\.(\w+)$/.exec(r.path)?.[1].toLowerCase()] || (r.data.subarray(0, 8000).includes(0) ? 'application/octet-stream' : 'text/plain; charset=utf-8');
  return [r.data, type, { 'X-Path': encodeURIComponent(r.path), 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' }];
}

// ---------- the file explorer: a device's folders, to look at, download, upload, move, rename, make and delete. As the user, the same as their shell.
const goodPath = (p) => typeof p === 'string' && p.length > 0 && p.length <= 4096 && !/[\x00-\x1f\x7f]/.test(p) && (p[0] === '/' || p === '~' || p.startsWith('~/'));
const goodName = (n) => typeof n === 'string' && n.length > 0 && n.length <= 255 && !/[/\x00-\x1f\x7f]/.test(n) && n !== '.' && n !== '..';
async function files(req, res, send, id, op, url) {
  const d = device(id);
  if (!d) throw new Fail(404, 'That device is no longer in Paddock.');
  // In a container, as the user of the tab it was opened from (the agent's own), or else the container's own user.
  const from = url.searchParams.get('tab'); const tab = from && state.tabs.find((t) => t.id === from && t.device === d.id);
  const user = d.container ? tab?.user : undefined;
  if (req.method !== 'GET' && !auth.sameOrigin(req)) throw new Fail(403, 'Cross-site request refused.');
  const arg = (k) => { const v = url.searchParams.get(k); if (!goodPath(v)) throw new Fail(400, 'That is not a path.'); return v; };
  const short = (p) => p.split('/').filter(Boolean).pop() || p;
  if (op === 'list' && req.method === 'GET') {
    const p = url.searchParams.get('path') || '~'; if (!goodPath(p)) throw new Fail(400, 'That is not a path.');
    const r = await dev.listDir(d, p, user, DATA);
    if (r.offline) throw explain(r, d);
    if (r.code === 41) throw new Fail(404, `${p} isn't a folder on ${d.name}.`);
    if (r.code === 51) throw new Fail(403, `${short(p)} can't be opened by the user Paddock signs in as.`);
    if (d.container && (r.code === 125 || r.code === 126)) throw new Fail(502, `The container ${d.container} isn't running.`);
    if (r.code) throw new Fail(502, `Couldn't read ${p} on ${d.name}.`);
    return send(200, { device: d.id, at: r.at, home: r.home, entries: r.entries });
  }
  if (op === 'raw' && req.method === 'GET') { // as it comes: any size, and a folder as a .tar.gz
    const p = arg('path'); const range = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(req.headers.range || ''); // a part, for a video player
    const child = dev.readPath(d, p, user, DATA, range ? { from: +range[1], upto: range[2] ? +range[2] : undefined } : {}); const out = child.stdout;
    const ended = new Promise((r) => child.on('close', (code) => r(code)));
    req.on('close', () => child.kill());
    const first = await new Promise((resolve) => {
      let buf = Buffer.alloc(0);
      const done = (v) => { out.off('data', onData); out.off('end', onEnd); out.pause(); resolve(v); };
      const onData = (c) => { buf = Buffer.concat([buf, c]); const i = buf.indexOf(10); if (i >= 0) done({ line: buf.subarray(0, i).toString(), rest: buf.subarray(i + 1) }); else if (buf.length > 100) done(null); };
      const onEnd = () => done(null);
      out.on('data', onData); out.on('end', onEnd);
    });
    if (!first) {
      const code = await ended;
      if (code === 255) throw explain({ offline: true }, d);
      if (code === 51) throw new Fail(403, `${short(p)} can't be read by the user Paddock signs in as.`);
      throw new Fail(404, `${short(p)} isn't on ${d.name}.`);
    }
    const folder = first.line === 'dir'; const size = folder ? undefined : Number(first.line.split(' ')[1]);
    const name = folder ? `${short(p)}.tar.gz` : short(p);
    const type = folder ? 'application/gzip' : TYPES[/\.(\w+)$/.exec(name)?.[1].toLowerCase()] || (first.rest.subarray(0, 8000).includes(0) ? 'application/octet-stream' : 'text/plain; charset=utf-8');
    const part = range && Number.isFinite(size) && +range[1] < size && [+range[1], Math.min(size - 1, range[2] ? +range[2] : size - 1)];
    if (range && Number.isFinite(size) && !part) { child.kill(); res.writeHead(416, { ...HEADERS, 'Content-Range': `bytes */${size}` }); return res.end(); }
    res.writeHead(part ? 206 : 200, { ...HEADERS, 'Content-Type': type, ...(Number.isFinite(size) && { 'Content-Length': part ? part[1] - part[0] + 1 : size, 'Accept-Ranges': 'bytes' }),
      ...(part && { 'Content-Range': `bytes ${part[0]}-${part[1]}/${size}` }), 'Cache-Control': 'no-store',
      'Content-Disposition': `${url.searchParams.get('download') ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Content-Security-Policy': "default-src 'none'; sandbox; frame-ancestors 'none'", 'Cross-Origin-Resource-Policy': 'same-origin' });
    res.write(first.rest); out.pipe(res); out.resume();
    return;
  }
  if (req.method !== 'POST') throw new Fail(405, 'Use POST.');
  if (op === 'upload') {
    const dir = arg('dir'); const name = url.searchParams.get('name');
    if (!goodName(name)) throw new Fail(400, 'That is not a file name.');
    const data = await readFile(req);
    const r = await dev.saveIn(d, dir, name, data, user, DATA);
    if (r.offline) throw explain(r, d);
    if (r.code === 41) throw new Fail(404, `${short(dir)} isn't a folder on ${d.name}.`);
    if (r.code) throw new Fail(502, `Couldn't save ${name} in ${short(dir)}.`);
    return send(200, { name: r.out });
  }
  const body = (await readBody(req)) || {};
  const paths = (list) => { if (!Array.isArray(list) || !list.length || list.length > 200 || !list.every(goodPath)) throw new Fail(400, 'Those are not paths.'); return list; };
  let r;
  if (op === 'move') { if (!goodPath(body.to)) throw new Fail(400, 'That is not a folder.'); r = await dev.fileOp(d, 'move', [body.to, ...paths(body.paths)], user, DATA); }
  if (op === 'rename') { if (!goodPath(body.path) || !goodName(body.name)) throw new Fail(400, 'That name has a / in it, or is empty.'); r = await dev.fileOp(d, 'rename', [body.path, body.name], user, DATA); }
  if (op === 'mkdir') { if (!goodPath(body.dir) || !goodName(body.name)) throw new Fail(400, 'That name has a / in it, or is empty.'); r = await dev.fileOp(d, 'mkdir', [body.dir, body.name], user, DATA); }
  if (op === 'remove') r = await dev.fileOp(d, 'remove', paths(body.paths), user, DATA);
  if (r.offline) throw explain(r, d);
  if (r.code === 41) throw new Fail(404, "That folder isn't there any more.");
  if (r.code === 47) throw new Fail(409, `There is already something called ${body.name} there.`);
  if (r.code) throw new Fail(502, r.err.split('\n').pop().replace(/^\S+: /, '') || 'That did not work.');
  return send(200, { results: r.out.split('\n').filter(Boolean).map((l) => { const [how, ...n] = l.split('\t'); return { how, name: n.join('\t') }; }) });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => { s += c; if (s.length > 65536) { reject(new Fail(413, 'Too large')); req.destroy(); } });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch { reject(new Fail(400, 'Bad request')); } });
    req.on('error', reject);
  });
}

const arts = require('./artifacts')(DATA);
const mcp = require('./mcp')(MCP_KEY, { arts, get state() { return state; }, save, touched, entered, agentName, devices: allDevices, device, agentsOn, placeOf, openTab, closeTab, reviveTab, file: showFile, bytes: fileBytes, body: readFile, dev, DATA, Fail });

async function answer(req, res) {
  const send = (code, data, type = 'application/json', more = {}) => {
    res.writeHead(code, { ...HEADERS, 'Content-Type': type, ...more });
    res.end(type === 'application/json' ? JSON.stringify(data) : data);
  };
  try {
    if (!auth.reachable(req)) return send(403, { error: 'Home network or VPN only.' });
    const url = new URL(req.url, 'http://paddock');
    if (url.pathname === '/health') return send(200, { ok: true });
    const asked = (() => { try { return new URL(`http://${req.headers.host}`).hostname; } catch { return ''; } })();
    if (tls.on && asked && !req.socket.encrypted && req.method === 'GET' && (req.headers['sec-fetch-dest'] === 'document' || req.headers['upgrade-insecure-requests'] === '1') && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(asked)) {
      return send(302, '', 'text/plain', { Location: `https://${asked}:${tls.port}${url.pathname}${url.search}` }); // pages open over https; scripts and agents keep http. Over http Chrome sends no Sec-Fetch headers, but asks for https this way
    }
    if (url.pathname === '/mcp') return await mcp(req, res, send); // has a key of its own, good for nothing else
    if (url.pathname === '/api/signin' && req.method === 'GET') return send(200, { ...auth.ways(), frame: await auth.frame(), ownCert: !!(tls.ca && req.socket.encrypted && tls.ownFor(req.socket.servername)) });
    if (url.pathname.startsWith('/api/signin/') && req.method === 'POST') {
      if (!auth.sameOrigin(req)) return send(403, { error: 'Cross-site request refused.' });
      const body = await readBody(req);
      const way = url.pathname.slice(12);
      if (way === 'send') return send(200, await auth.sendCode(req));
      if (way === 'password') return send(200, { ok: true }, undefined, { 'Set-Cookie': await auth.password(req, body?.password) });
      if (way === 'verify') return send(200, { ok: true }, undefined, { 'Set-Cookie': await auth.verifyCode(req, body || {}) });
      return send(404, { error: 'Not found' });
    }
    // The sign-in page's own script, whatever the answer below: a page shown as signed out must work even if the next check says otherwise.
    if (url.pathname === '/signin.js') return send(200, fs.readFileSync(path.join(__dirname, 'ui/signin.js')), 'text/javascript');
    // An artifact's own files, such as its pictures: its sandboxed page sends no cookie, so they go by the artifact's key, which only a signed-in page gets. Nothing else is served this way.
    const own = /^\/artifacts\/([0-9a-f]{12})\/(v\d{1,6})\/([0-9a-f]{32})\/(.+)$/.exec(url.pathname);
    if (own && own[4] !== 'index.html' && req.method === 'GET') {
      let as; try { as = decodeURIComponent(own[4]); } catch { return send(404, { error: 'Not found' }); }
      const f = arts.keyOk(own[1], own[3]) && arts.goodAs(as) && arts.fileOf(own[1], own[2], as);
      if (!f) return send(404, { error: 'Not found' });
      const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let from = 0; let upto = f.size - 1;
      if (range && (range[1] || range[2])) { from = range[1] ? Number(range[1]) : Math.max(0, f.size - Number(range[2])); upto = range[1] && range[2] ? Math.min(Number(range[2]), f.size - 1) : f.size - 1; }
      if (from > upto || from >= f.size) return send(416, '', 'text/plain', { 'Content-Range': `bytes */${f.size}` });
      res.writeHead(range ? 206 : 200, { 'Content-Type': ({ ...TYPES, ...WEB })[/\.(\w+)$/.exec(as)?.[1].toLowerCase()] || 'application/octet-stream', 'Content-Length': upto - from + 1, 'Accept-Ranges': 'bytes', ...(range && { 'Content-Range': `bytes ${from}-${upto}/${f.size}` }),
        'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin', 'Content-Security-Policy': "sandbox; default-src 'none'" }); // its sandboxed page is another origin; the key keeps them its own
      return fs.createReadStream(f.path, { start: from, end: upto }).pipe(res);
    }
    const known = await auth.signedIn(req);
    if (known !== true) {
      if (url.pathname === '/') {
        const knock = (await auth.frame())?.url; // its login may open over this page, and only over this one
        const csp = HEADERS['Content-Security-Policy'] + (knock ? `; script-src 'self' ${knock}; frame-src ${knock}` : '');
        return send(401, fs.readFileSync(path.join(__dirname, 'ui/signin.html')), 'text/html; charset=utf-8', { 'Content-Security-Policy': csp });
      }
      if (url.pathname === '/logo.svg') return send(200, fs.readFileSync(FILES['/logo.svg'][0]), FILES['/logo.svg'][1]); // the sign-in page's icon
      if (url.pathname === '/themes.js') return send(200, fs.readFileSync(FILES['/themes.js'][0]), FILES['/themes.js'][1]);
      if (url.pathname === '/sw.js') return send(200, fs.readFileSync(FILES['/sw.js'][0]), FILES['/sw.js'][1]); // empty: tells the sign-in page whether the certificate is trusted
      return known === null ? send(503, { error: "Knock can't be reached to check your sign-in." }) : send(401, { error: 'Sign in first.' });
    }
    const fm = /^\/api\/files\/([\w-]{1,64})\/(list|raw|move|rename|mkdir|remove|upload)$/.exec(url.pathname);
    if (fm) return await files(req, res, send, fm[1], fm[2], url);
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && !auth.sameOrigin(req)) return send(403, { error: 'Cross-site request refused.' });
      const parts = url.pathname.slice(5).split('/');
      if (req.method === 'POST' && parts[0] === 'tabs' && parts[2] === 'files') return send(200, await addFile(parts[1], url.searchParams.get('name') || '', req));
      if (req.method === 'GET' && parts[0] === 'tabs' && parts[2] === 'file') return send(200, ...await showFile(parts[1], url.searchParams.getAll('path')));
      const body = req.method === 'GET' ? {} : await readBody(req);
      if (req.method === 'POST' && url.pathname === '/api/signout') { await auth.signOut(req); return send(200, { ok: true }); }
      return send(200, await api(req.method, parts, url.searchParams, body));
    }
    // An artifact's page runs anything an agent put in it, so it gets an origin of its own (sandbox): no cookie, no Paddock, no other page of it.
    const art = /^\/artifacts\/([0-9a-f]{12})\/(v\d{1,6})(?:\/([0-9a-f]{32})\/(?:index\.html)?)?$/.exec(url.pathname);
    if (art && (!art[3] || arts.keyOk(art[1], art[3]))) {
      let page; try { page = arts.content(art[1], art[2]).html; } catch { return send(404, { error: 'Not found' }); }
      page = withKeys(page);
      return send(200, page, 'text/html; charset=utf-8', {
        'Content-Security-Policy': `sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; default-src ${req.socket.encrypted ? 'https' : 'http'}://${String(req.headers.host || 'localhost').replace(/[^\w.:[\]-]/g, '')} https: data: blob: 'unsafe-inline' 'unsafe-eval'; frame-ancestors 'self'`, // its own files: 'self' means nothing in a sandbox
        'X-Frame-Options': 'SAMEORIGIN', 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin',
      });
    }
    if (url.pathname === '/paddock.crt' && tls.ca) return send(200, tls.ca, 'application/x-x509-ca-cert', { 'Content-Disposition': 'attachment; filename="paddock.crt"' }); // for the signed in only; its key never leaves here
    const f = FILES[url.pathname];
    if (!f) return send(404, { error: 'Not found' });
    send(200, url.pathname === '/' ? fs.readFileSync(f[0], 'utf8').replace('<html', `<html data-v="${VERSION}"`) : fs.readFileSync(f[0]), f[1]);
  } catch (e) {
    const told = e instanceof Fail || e instanceof SignInError;
    if (!told) console.error(e);
    if (!res.headersSent) send(e.status || 500, { error: told ? e.message : 'Something went wrong.', ...(e.extra || {}) });
  }
}
const server = http.createServer(answer);

// ---------- terminals
// Close codes: 4002 device unreachable (retry), 4004 session ended or closed, 4401 reload the page: signed out, or Paddock was updated.
const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });
const clients = new Map(); // tab id -> Set of the browsers showing it. All of them are live; tmux fits the session to the one used last.
const front = new Map(); // tab id -> that one

async function upgrade(req, socket, head) {
  socket.on('error', () => {}); // a refused connection that drops must not take the server down
  const m = /^\/ws\/([0-9a-f]{10})(?:\?|$)/.exec(req.url);
  if (!m || !auth.reachable(req) || !auth.sameOrigin(req) || await auth.signedIn(req) !== true) {
    return socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
  }
  wss.handleUpgrade(req, socket, head, (ws) => terminal(ws, req, m[1]));
}
const onUpgrade = (req, socket, head) => upgrade(req, socket, head).catch((e) => { console.error(e); socket.destroy(); });
server.on('upgrade', onUpgrade);

async function terminal(ws, req, id) {
  const qs = new URL(req.url, 'http://paddock').searchParams;
  if (qs.get('v') !== VERSION) return ws.close(4401, 'old page'); // the page reloads itself; the session is untouched
  let size = { cols: clamp(qs.get('cols'), 24, 400, 120), rows: clamp(qs.get('rows'), 8, 150, 32) };
  let term = null;
  let early = ''; // typed while tmux is attaching; null once it has
  let closed = false;
  ws.isAlive = true;
  let good = Date.now();
  ws.stillSignedIn = async () => { // while Knock restarts, an open terminal stays for two minutes
    const s = await auth.signedIn(req);
    if (s) good = Date.now();
    return s || (s === null && Date.now() - good < 120_000);
  };
  ws.on('pong', () => { ws.isAlive = true; });
  ws.on('error', () => {});

  // Listen at once: a resize that arrives while tmux is attaching must not be lost. Typing before that is dropped.
  touched.set(id, Date.now());
  ws.on('message', (data) => {
    const msg = data.toString();
    touched.set(id, msg.includes('\r') && !msg.startsWith('\0\0') ? 0 : Date.now()); // after Enter, what changes is the program's answer, not the typing
    if (msg.includes('\r') && !msg.startsWith('\0\0')) entered.set(id, Date.now());
    if (msg.includes('\r') && !msg.startsWith('\0\0')) active(state.tabs.find((t) => t.id === id), true);
    if (msg.startsWith('\0\0')) {
      try {
        const f = JSON.parse(msg.slice(2));
        // A squeezed pane must not shrink the program running in it.
        if (f.type === 'resize' && f.cols >= 24 && f.rows >= 8) {
          size = { cols: clamp(f.cols, 24, 400, 120), rows: clamp(f.rows, 8, 150, 32) };
          if (term) term.resize(size.cols, size.rows);
        }
        if (f.type === 'history') sendHistory();
        if (f.type === 'front') toFront();
        if (f.type === 'ping' && ws.readyState === 1) ws.send('\0\0' + JSON.stringify({ type: 'pong' })); // the page checks its connection is still there
      } catch { /* not ours */ }
    } else if (term && early !== null) early = (early + msg).slice(0, 1e6);
    else if (term) { front.set(id, ws); term.write(msg); }
  });
  const since = Date.now();
  ws.on('close', (code, why) => {
    console.log(`tab ${id}: browser gone after ${Math.round((Date.now() - since) / 1000)}s (${code}${why.length ? ` ${why}` : ''})`);
    closed = true;
    const all = clients.get(id);
    if (all?.delete(ws) && !all.size) clients.delete(id);
    if (front.get(id) === ws) front.delete(id);
    if (!state.tabs.some((t) => t.id === id)) { touched.delete(id); entered.delete(id); changing.delete(id); text.delete(id); asking.delete(id); waiting.delete(id); }
    if (term) { const t = term; term = null; try { t.kill('SIGHUP'); } catch { /* gone */ } } // only the viewer; the session stays
  });

  const tab = state.tabs.find((t) => t.id === id);
  const d = tab && device(tab.device);
  if (!d) return ws.close(4004, 'closed');

  /** This screen is the one in use now. tmux notices when its size changes, so change it for a moment. */
  function toFront() {
    if (!term || front.get(id) === ws) return;
    front.set(id, ws);
    if (clients.get(id)?.size < 2) return;
    term.resize(size.cols - 1, size.rows);
    setTimeout(() => { if (term) term.resize(size.cols, size.rows); }, 120);
  }

  // When output comes fast tmux skips lines instead of drawing them, so the browser asks for the real history before scrolling.
  let fetching = false;
  async function sendHistory() {
    if (fetching || !term) return;
    fetching = true;
    const text = await dev.history(d, session, DATA);
    if (!closed && text) { ws.send('\0\0' + JSON.stringify({ type: 'history', text })); await dev.repaint(d, session, DATA); }
    fetching = false;
  }

  if (!clients.has(id)) clients.set(id, new Set());
  clients.get(id).add(ws);

  const session = `t-${id}`;
  const bail = (s) => ws.close(s === 'ended' ? 4004 : 4002, s);
  const s = await dev.status(d, session, DATA);
  if (closed) return;
  if (s !== 'alive') return bail(s);
  const past = await dev.history(d, session, DATA);
  if (closed) return;
  // Push the history fully off screen; tmux then paints the current screen below it.
  if (past) ws.send(past.replace(/\r?\n/g, '\r\n') + '\x1b[0m' + '\r\n'.repeat(size.rows));

  const t = dev.attach(d, session, size, DATA);
  term = t; front.set(id, ws);
  t.onData((out) => {
    if (ws.readyState !== ws.OPEN) return;
    ws.send(out);
    if (early === null) return;
    // Only now has tmux taken over: a key sent before its first output gets lost, and Ctrl+C would end the connection.
    const typed = early; early = null;
    ws.send('\0\0' + JSON.stringify({ type: 'ready' }));
    if (typed) t.write(typed);
  });
  t.onExit(async () => {
    if (term === t) term = null;
    if (closed) return;
    const now = await dev.status(d, session, DATA);
    if (!closed) bail(now);
  });
}

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.stillSignedIn().then((ok) => { if (!ok) ws.close(4401, 'signed out'); }, () => ws.close(4401, 'signed out'));
    ws.isAlive = false;
    ws.ping();
  }
}, 20000).unref();

const port = Number(process.env.PADDOCK_PORT || config.port || 8310);
const host = process.env.PADDOCK_HOST || '0.0.0.0';
server.listen(port, host, () => console.log(`Paddock on ${host}:${port}`));

// The same page over https, which browsers want before they install it as an app. Same checks as above.
// Paddock's own certificate (cert.js) by default; one given in tls/cert.pem is used for the names it is for. See README, HTTPS.
const tls = { port: Number(process.env.PADDOCK_HTTPS_PORT ?? config.httpsPort ?? 8311), cert: path.join(DATA, 'tls/cert.pem'), key: path.join(DATA, 'tls/key.pem'), on: false };
if (tls.port) {
  let given = null;
  const readGiven = () => {
    try { const cert = fs.readFileSync(tls.cert); given = { x509: new crypto.X509Certificate(cert), ctx: require('tls').createSecureContext({ cert, key: fs.readFileSync(tls.key) }) }; }
    catch (e) { if (e.code !== 'ENOENT') console.error(`https: ${tls.cert}: ${e.message}`); given = null; }
  };
  readGiven();
  tls.ownFor = (servername) => !(given && servername && given.x509.checkHost(servername)); // which one a browser was shown
  try {
    const mine = require('./cert.js').own(path.join(DATA, 'tls/own'));
    tls.ca = mine.ca;
    const secure = https.createServer({ cert: mine.cert, key: mine.key, SNICallback: (name, done) => done(null, tls.ownFor(name) ? null : given.ctx) }, answer);
    secure.on('upgrade', onUpgrade);
    secure.on('error', (e) => console.error(`https: ${e.message}`)); // plain http keeps working
    secure.listen(tls.port, host, () => { tls.on = true; console.log(`Paddock on https ${host}:${tls.port}`); });
    fs.watchFile(tls.cert, { interval: 60000 }, () => { readGiven(); console.log('https: new certificate'); }); // renewed
    setInterval(() => { // a new address, or a year gone by
      try { const m = require('./cert.js').own(path.join(DATA, 'tls/own')); if (m.made) { secure.setSecureContext({ cert: m.cert, key: m.key }); console.log('https: new certificate of its own'); } }
      catch (e) { console.error(`https: ${e.message}`); }
    }, 3600000).unref();
  } catch (e) { console.error(`No https: ${e.message}`); }
}
