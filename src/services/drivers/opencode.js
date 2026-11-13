/** A conversation id as it is typed into a shell: anything that is not a plain
 *  token character is dropped. startSession already refuses such an id; this
 *  is the second lock, for ids already stored before that check existed. */
const safeSessionId = (id) => String(id == null ? '' : id).replace(/[^A-Za-z0-9_-]/g, '');

const { execFile } = require('child_process');
const { imageFor } = require('../instance-image');
const { sq, bootstrap } = require('./mcp-util');

function runCmd(cmd, args, options = {}) {
  const { timeout = 120000 } = options;
  return new Promise((resolve, reject) => {
    execFile(cmd, args || [], { timeout }, (err, stdout, stderr) => {
      if (err) reject(err);
      else resolve({ stdout: stdout || '', stderr: stderr || '', code: 0 });
    });
  });
}

function parseVersion(output) {
  // opencode prints a bare semver ("0.1.5") or "opencode 0.1.5"
  const m = /(\d+\.\d+\.\d+(?:[-+][\w.+-]+)?)/.exec(output || '');
  return m ? m[1] : '';
}

/** A `provider/model` id as opencode prints it in `opencode models`. */
const MODEL_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._:\/-]*$/;

/** Parse `opencode models --verbose`: each model is a `provider/id` line
 *  followed by a pretty-printed JSON object. Anything that does not parse is
 *  skipped rather than guessed at. */
function parseModelsVerbose(stdout) {
  const lines = String(stdout || '').split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i].trim();
    if (!MODEL_ID_RE.test(head) || (lines[i + 1] || '').trim() !== '{') continue;
    let depth = 0;
    let j = i + 1;
    const buf = [];
    for (; j < lines.length; j++) {
      const l = lines[j];
      buf.push(l);
      for (const ch of l) { if (ch === '{') depth++; else if (ch === '}') depth--; }
      if (depth === 0) break;
    }
    i = j;
    let m;
    try { m = JSON.parse(buf.join('\n')); } catch { continue; }
    const cost = m.cost || {};
    const nums = [cost.input, cost.output, cost.cache && cost.cache.read, cost.cache && cost.cache.write].filter((v) => v !== undefined);
    const caps = m.capabilities || {};
    const status = m.status || 'active';
    const toolcall = caps.toolcall !== false;
    const usable = toolcall && status === 'active';
    out.push({
      id: head,
      name: m.name || head,
      provider: m.providerID || head.split('/')[0],
      family: m.family || null,
      free: nums.length > 0 && nums.every((v) => Number(v) === 0),
      cost: { input: cost.input ?? null, output: cost.output ?? null },
      context: (m.limit && m.limit.context) || null,
      output: (m.limit && m.limit.output) || null,
      toolcall,
      reasoning: !!caps.reasoning,
      status,
      usable,
      ...(usable ? {} : { why: !toolcall ? 'cannot call tools — a coding agent needs toolcall' : `status is ${status}` }),
    });
  }
  return out;
}

/** opencode's input box: the bordered block that ends in the `Build · <model>`
 *  line. Empty when every bordered line above it carries no text. Returns
 *  true / false, or null when the box is not on screen (cannot tell). */
function composerEmpty(screen) {
  const lines = String(screen || '').split('\n');
  let foot = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/┃\s+\S.*·/.test(lines[i]) && /Build|Plan|·/.test(lines[i])) { foot = i; break; }
  }
  if (foot < 0) return null;
  for (let i = foot - 1; i >= 0 && i >= foot - 12; i--) {
    const m = /^\s*┃(.*)$/.exec(lines[i]);
    if (!m) break;
    // The composer writes 2 columns after the border. A WIDE pane (120+ cols)
    // draws a sidebar on the same rows, far to the right ("Connect provider",
    // "Context"), and that is not a draft — only text that starts near the
    // border is. Found by the browser test: an attached browser terminal made
    // the pane wide and every switch was refused as "unsent text".
    const lead = m[1].length - m[1].trimStart().length;
    if (m[1].trim() && lead <= 8) return false;
  }
  return true;
}

const OPENCODE = {
  type: 'opencode',
  label: 'Opencode',
  templateDir: '../../src/vm-builds/opencode',
  baseImage: '',
  dataDir: '/root/.opencode',
  workspaceDir: '/root/.opencode/workspace',
  workspaceCapability: 'editable',
  configFile: 'opencode.json',
  tuiCommand: 'opencode',

  /** Mission (plan 53): this is a coding model, so it gets Mission projects and
   *  sessions. The personal agents (openclaw, picoclaw, hermes) have no `mission`
   *  key and are rejected by the service, not just hidden in the UI. */
  mission: { supported: true },

  /** How the Mission page launches a TUI inside a session's tmux pane. `fresh`
   *  reuses tuiCommand so the two can never drift. The session's tmux pane is
   *  created with `-c <project folder>`, so every command already runs there —
   *  no path flag is needed (and `opencode` has no `--cwd` to invent one with). */
  tuiLaunch: {
    // Plan 130: `-m` is honoured on a FRESH launch only. On resume opencode
    // takes the model from the conversation's last user message and ignores
    // `-m` (verified on 1.19.5), so resume deliberately takes no model —
    // a pin is re-applied after a resume through the in-TUI picker instead.
    fresh: ({ model } = {}) => (model && MODEL_ID_RE.test(model) ? `${OPENCODE.tuiCommand} -m ${sq(model)}` : OPENCODE.tuiCommand),
    resume: ({ sessionId }) => `${OPENCODE.tuiCommand} -s ${safeSessionId(sessionId)}`,
    continueLatest: () => `${OPENCODE.tuiCommand} -c`,
  },

  /** Plan 116: the TUI accepts input only once it has painted its footer —
   *  input typed during the ~5s boot is silently dropped. The footer reads
   *  `ctrl+p commands` both idle and mid-turn (measured on 1.19.5), so it marks
   *  readiness without blocking a deliberate mid-turn send. `sendText` waits for
   *  it before writing. */
  // A narrow pane shortens the footer: 60+ cols `… ctrl+p commands`, 40 cols
  // `workspace commands` (measured) — so match the footer line ending. A WIDE
  // pane (120+ cols) draws a sidebar to the right, so the footer line then ends
  // in sidebar text (`ctrl+p commands    • OpenCode 1.19.5`) and only the hint
  // itself matches; a line-ending-only pattern refused every send there.
  tuiReadyPattern: /ctrl\+p\s+commands|commands\s*$/m,

  /** The TUI is mid-turn: opencode draws `esc interrupt` in its status line
   *  for exactly as long as a turn runs (and shows it during a quota retry).
   *  Used only to judge a store turn that claims "working" but has not moved:
   *  if the pane is live and this is absent, nothing is running it. */
  tuiBusyPattern: /esc\s+interrupt/,

  /** Plan 130: switching the model of a running TUI. opencode's own picker
   *  is the only switch that sticks (see tuiLaunch.fresh): `/models` opens a
   *  "Select model" dialog with a search box; typing the model's display name
   *  and Enter selects it; a reasoning model then asks "Select variant", and
   *  `Default` + Enter keeps its default. The footer then reads
   *  `Build · <name>`. Verified on opencode 1.19.5. */
  models: {
    supported: true,
    idPattern: MODEL_ID_RE,
    listCommand: 'opencode models --verbose',
    parseList: parseModelsVerbose,
    composerEmpty,
    picker: {
      open: '/models',
      modelDialog: /Select model/,
      variantDialog: /Select variant/,
      variantChoice: 'Default',
      // The footer is `Build · <model name> <provider name>`. The name must be
      // followed by the provider (opencode prints its display name, e.g.
      // "OpenCode" for `opencode`), a wide gap, or the end of the line —
      // otherwise "Big" would match "Big Pickle" and a prefix of ANOTHER
      // model's name would read as a successful switch.
      footerShows: (name, provider = '') => {
        const esc = (v) => String(v).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const after = provider ? `(\\s+${esc(provider)}\\b|\\s{2,}|\\s*$)` : '(\\s{2,}|\\s*$)';
        return new RegExp(`┃\\s+\\S+\\s+·\\s+${esc(name)}${after}`, 'mi');
      },
    },
  },

  /** No gateway/onboard flow — opencode config is created on first run. */
  setupSteps: [],

  /** Built-in web app the PAD can publish (Web tab). null/absent = no web
   *  app (e.g. codex, claude). `startCommand(opts)` builds the shell command
   *  from { containerPort, hostPort, password }; it is used both for the
   *  on-boot hook (start-web.sh) and the terminal "Start" button. */
  webApp: {
    label: 'OpenCode Web',
    docs: 'https://opencode.ai/docs/web/',
    containerPort: 8080,
    auth: {
      label: 'Server password',
      hint: 'Optional — protects the web UI with a password. The username is always "opencode".',
      target: 'env',
      envKey: 'OPENCODE_SERVER_PASSWORD',
    },
    startCommand({ password = '', containerPort }) {
      const pass = password ? `${this.auth.envKey}='${password}' ` : '';
      return `${pass}opencode web --hostname 0.0.0.0 --port ${containerPort}`;
    },
  },

  /** Command groups served to the Commands tab. */
  commands: [
    {
      title: 'Model', color: 'info',
      commands: [
        { cmd: 'opencode providers list', label: 'List providers', desc: 'Providers + saved credentials' },
        { cmd: 'opencode providers login', label: 'Login', desc: 'Log in to a provider (interactive)' },
        { cmd: 'opencode providers logout', label: 'Logout', desc: 'Log out a configured provider' },
        { cmd: 'opencode models', label: 'Available models', desc: 'List available models' },
        { cmd: 'opencode models --refresh', label: 'Refresh models', desc: 'Refresh the models cache from models.dev' },
      ],
    },
    {
      title: 'Session', color: 'info',
      commands: [
        { cmd: 'opencode session list', label: 'List sessions', desc: 'Recent sessions' },
        { cmd: 'opencode stats', label: 'Token usage', desc: 'Usage + cost statistics' },
        { cmd: 'opencode export', label: 'Export session', desc: 'Export session data as JSON' },
        { cmd: 'opencode session delete {sessionID}', label: 'Delete session', desc: 'Delete a session by ID', danger: true, fields: [
          { key: 'sessionID', label: 'Session ID', placeholder: 'e.g. abc123' },
        ]},
      ],
    },
    {
      title: 'MCP', color: 'success',
      commands: [
        { cmd: 'opencode mcp list', label: 'List servers', desc: 'Health check — MCP servers + status' },
        { cmd: 'opencode mcp add', label: 'Add server', desc: 'Add an MCP server (interactive)' },
        { cmd: 'opencode mcp auth', label: 'Auth server', desc: 'OAuth login for an MCP server' },
        { cmd: 'opencode mcp logout {name}', label: 'Logout OAuth', desc: 'Remove OAuth credentials for an MCP server', fields: [
          { key: 'name', label: 'Server name', placeholder: 'e.g. my-server', hint: 'Leave blank if unsure.' },
        ]},
        { cmd: 'opencode mcp debug {name}', label: 'Debug OAuth', desc: 'Debug the OAuth connection for an MCP server', fields: [
          { key: 'name', label: 'Server name', placeholder: 'e.g. my-server' },
        ]},
      ],
    },
    {
      title: 'Agent', color: 'brand',
      commands: [
        { cmd: 'opencode agent list', label: 'List agents', desc: 'Available agents' },
        { cmd: 'opencode agent create', label: 'Create agent', desc: 'Create a new agent (interactive)' },
      ],
    },
    {
      title: 'Plugin', color: 'brand',
      commands: [
        { cmd: 'opencode plugin {module}', label: 'Install plugin', desc: 'Install an npm plugin module and update config', fields: [
          { key: 'module', label: 'npm module', placeholder: 'e.g. @opencode/plugin-…' },
        ]},
      ],
    },
    {
      title: 'Other', color: 'slate',
      commands: [
        { cmd: 'opencode --version', label: 'Version', desc: 'opencode version' },
        { cmd: 'opencode debug info', label: 'Debug info', desc: 'opencode + system info' },
        { cmd: 'opencode debug config', label: 'Config', desc: 'Show resolved configuration' },
        { cmd: 'opencode upgrade', label: 'Upgrade', desc: 'Upgrade opencode to latest', confirm: true },
      ],
    },
  ],

  /** Set B — the non-interactive LLM command catalog (plan 35a). Safe to run
   *  without a TTY through the MCP `exec` tool. */
  llmCommands: [
    {
      title: 'Run', commands: [
        { label: 'Run a task headlessly', cmd: 'opencode run --format json --dir <workspace> -- "<prompt>"', desc: 'Non-interactive run for scripting and task execution.' },
        { label: 'Run with model and agent', cmd: 'opencode run --format json --model <provider/model> --agent <name> -- "<prompt>"', desc: 'Pin the model and agent. Never select an agent with an @mention — headless runs silently fall through to the primary agent.', caveats: 'Add --auto to approve permissions not explicitly denied, or the run can hang waiting for approval with no TTY.' },
      ],
    },
    {
      title: 'Model', commands: [
        { label: 'List providers', cmd: 'opencode providers list', desc: 'Providers + saved credentials.' },
        { label: 'Logout provider', cmd: 'opencode providers logout', desc: 'Log out a configured provider.' },
        { label: 'Available models', cmd: 'opencode models', desc: 'List available models.' },
        { label: 'Refresh models', cmd: 'opencode models --refresh', desc: 'Refresh the models cache from models.dev.' },
      ],
    },
    {
      title: 'Session', commands: [
        { label: 'List sessions', cmd: 'opencode session list', desc: 'Recent sessions.' },
        { label: 'Token usage', cmd: 'opencode stats', desc: 'Usage + cost statistics.' },
        { label: 'Export session', cmd: 'opencode export', desc: 'Export session data as JSON.' },
        { label: 'Delete session', cmd: 'opencode session delete {sessionID}', desc: 'Delete a session by ID.', caveats: 'Destructive — confirm with the user first.' },
      ],
    },
    {
      title: 'MCP', commands: [
        { label: 'List servers', cmd: 'opencode mcp list', desc: 'MCP servers + status.' },
        { label: 'Logout OAuth', cmd: 'opencode mcp logout {name}', desc: 'Remove OAuth credentials for an MCP server.' },
        { label: 'Debug OAuth', cmd: 'opencode mcp debug {name}', desc: 'Debug the OAuth connection for an MCP server.' },
      ],
    },
    {
      title: 'Agent', commands: [
        { label: 'List agents', cmd: 'opencode agent list', desc: 'Available agents.' },
      ],
    },
    {
      title: 'Plugin', commands: [
        { label: 'Install plugin', cmd: 'opencode plugin {module}', desc: 'Install an npm plugin module and update config.' },
      ],
    },
    {
      title: 'Other', commands: [
        { label: 'Version', cmd: 'opencode --version', desc: 'opencode version.' },
        { label: 'Debug info', cmd: 'opencode debug info', desc: 'opencode + system info.' },
        { label: 'Config', cmd: 'opencode debug config', desc: 'Show resolved configuration.' },
        { label: 'Upgrade', cmd: 'opencode upgrade', desc: 'Upgrade opencode to latest.', caveats: 'Confirm with the user before running.' },
      ],
    },
  ],

  /** Interactive-only opencode commands — no non-interactive form. */
  notUsable: [
    { label: 'Login', cmd: 'opencode providers login', desc: 'Interactive provider login.' },
    { label: 'Add MCP server', cmd: 'opencode mcp add', desc: 'Interactive MCP add flow.' },
    { label: 'MCP OAuth login', cmd: 'opencode mcp auth', desc: 'Interactive OAuth flow.' },
    { label: 'Create agent', cmd: 'opencode agent create', desc: 'Interactive agent creation.' },
  ],

  /** Headless task capability (plan 48). Presence = the type can run queued
   *  tasks through the MCP task tools. The runner builds the machine wrapper
   *  (pidfile + PADDOCK_TASK_ID + `exec`), the driver supplies the inner CLI. */
  task: {
    supported: true,
    buildCommand(prompt, { workspaceDir, model, agent, autoApprove }) {
      const parts = ['opencode run', '--format json'];
      if (workspaceDir) parts.push('--dir', sq(workspaceDir));
      if (model && String(model).trim()) parts.push('--model', sq(String(model).trim()));
      if (agent && String(agent).trim()) parts.push('--agent', sq(String(agent).trim()));
      if (autoApprove) parts.push('--auto');
      parts.push('--', sq(prompt));
      return parts.join(' ');
    },
    /** `--format json` emits one raw event per line. Live shape (plan 47):
     *  `{"type":"text",…,"part":{"type":"text","text":"Done."}}` — the answer
     *  sits at `part.text`. Top-level `text` is kept as a fallback. Non-JSON
     *  output is kept whole. */
    extractSummary(raw) {
      const texts = [];
      for (const line of String(raw || '').split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        let ev;
        try { ev = JSON.parse(trimmed); } catch { continue; }
        if (!ev || typeof ev !== 'object') continue;
        if (typeof ev.text === 'string') texts.push(ev.text);
        else if (ev.part && typeof ev.part === 'object' && typeof ev.part.text === 'string') {
          texts.push(ev.part.text);
        }
      }
      if (texts.length) return texts[texts.length - 1];
      return String(raw || '').trim();
    },
  },

  /** Paddock MCP server operations (plan 35b). opencode has no `mcp remove` in
   *  the installed build, so disconnect edits the global jsonc config
   *  (`/root/.opencode/config/opencode/opencode.jsonc`, confirmed live). Remote
   *  add does not probe at add time — no `--no-probe` equivalent needed. */
  mcp: {
    serverName: 'paddock',
    capabilities: { list: true, add: 'command', remove: 'configPatch', test: false },
    buildConnect({ url }) {
      const name = this.serverName;
      // opencode --header takes `KEY=VALUE` (equals form); remote-only.
      return bootstrap(
        `opencode mcp add ${name} --url ${sq(url)} --header "Authorization=Bearer $PADDOCK_MCP_TOKEN"`
      );
    },
    buildDisconnect() {
      // Remove the paddock entry by patching opencode's global jsonc config.
      // Comment stripping is string-aware: a naive /\/\// regex mangles
      // `"$schema": "https://..."` URLs. We re-serialize as plain JSON.
      const script = [
        "const fs=require('fs');const p='/root/.opencode/config/opencode/opencode.jsonc';",
        "if(!fs.existsSync(p))process.exit(0);",
        "function strip(s){let o='',q=!1,i=0;while(i<s.length){const c=s[i],n=s[i+1];if(q){if(c==='\\\\'){o+=c+n;i+=2;continue}o+=c;if(c==='\"')q=!1;i++;continue}if(c==='\"'){q=!0;o+=c;i++;continue}if(c==='/'&&n==='/'){while(i<s.length&&s[i]!=='\\n')i++;continue}if(c==='/'&&n==='*'){i+=2;while(i<s.length&&!(s[i]==='*'&&s[i+1]==='/'))i++;i+=2;continue}o+=c;i++}return o}",
        'const c=JSON.parse(strip(fs.readFileSync(p,"utf8")));',
        'if(c.mcp){delete c.mcp.paddock;if(Object.keys(c.mcp).length===0)delete c.mcp;}',
        'fs.writeFileSync(p,JSON.stringify(c,null,2));',
      ].join('\n');
      return `node -e ${sq(script)}`;
    },
    buildInspect() {
      return `opencode mcp list`;
    },
    buildTest() {
      return null;
    },
  },

  /** Current version in a running container; falls back to the built image. */
  async currentVersion(name) {
    try {
      const r = await runCmd('docker', ['exec', name, 'opencode', '--version'], { timeout: 15000 });
      const v = parseVersion(r.stdout || r.stderr);
      if (v) return v;
    } catch {}
    try {
      const r = await runCmd('docker', ['run', '--rm', '--entrypoint', 'opencode', imageFor(name), '--version'], { timeout: 60000 });
      return parseVersion(r.stdout || r.stderr);
    } catch {}
    return '';
  },

  /** No base image tag → no update available. */
  async availableVersion() {
    return '';
  },

  /** Create an EMPTY conversation in a folder and return its id, so a Mission
   *  session can be handed one it KNOWS about before its TUI ever starts.
   *
   *  This exists because `opencode` mints a conversation id at TUI start and
   *  never tells anybody. A fresh start therefore left the mission row with
   *  `agent_session_id = NULL` FOREVER, and every later read had nothing to
   *  intersect the agent's live-work map with — so it reported `busy: false,
   *  busyKnown: true` ("I looked, it is idle") for a pane that was visibly
   *  mid-turn, lost the session title, and could not resume on a relaunch.
   *
   *  Creating it ourselves and launching with `-s <id>` makes the id a FACT at
   *  start time rather than a deduction made afterwards from timestamps, which
   *  cannot tell two panes apart when one folder holds several sessions (and
   *  the user's own web-UI chat sits in that same candidate set).
   *
   *  Returns '' rather than throwing: a start must still be able to proceed
   *  without the id, exactly as it did before — the row just loses its busy
   *  stamp. The password is read from INSIDE the container so it never reaches
   *  a host command line. */
  async createConversation(name, folder, containerPort) {
    const port = parseInt(containerPort, 10);
    if (!name || !folder) return '';
    // Plan 116: an UNPUBLISHED pad (the default) has no web server to ask, so
    // this used to return '' — the session row then carried no conversation id
    // and an infinite runner on that pad could never start ("Worker identity
    // unavailable"). Mint through a short-lived headless server instead.
    if (!port) return this.createConversationHeadless(name, folder);
    // Percent-encoded in JS, and single-quoted here, so a folder with a space
    // or an `&` cannot smuggle itself into the query string.
    const dir = encodeURIComponent(folder);
    const url = `"http://127.0.0.1:${port}/session?directory=${dir}"`;
    try {
      const r = await runCmd('docker', [
        'exec',
        name,
        'sh',
        '-lc',
        [
          `u=${url}`,
          `out=$(curl -s -m 8 -X POST "$u" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)`,
          'case "$out" in',
          `  '{'*) printf '%s' "$out" ;;`,
          '  *) if [ -n "$OPENCODE_SERVER_PASSWORD" ]; then',
          `       curl -s -m 8 -u "opencode:$OPENCODE_SERVER_PASSWORD" -X POST "$u" -H 'Content-Type: application/json' -d '{}' 2>/dev/null`,
          '     fi ;;',
          'esac',
        ].join('\n'),
      ], { timeout: 15000, check: false });
      const id = String(r.stdout || '').match(/"id"\s*:\s*"(ses_[^"]+)"/);
      return id ? id[1] : '';
    } catch {
      return '';
    }
  },

  /** Plan 116: is Paddock's own MCP server connected in this pad? An infinite
   *  runner's worker can only touch the queue through it, and a worker without
   *  it correctly "stops and reports" — which the supervisor cannot see, so Run
   *  used to nudge a toolless worker forever. Returns
   *  `{ state: 'connected' | 'failed' | 'absent', detail }`, or
   *  `{ state: 'unknown', detail }` when the probe itself could not run —
   *  UNKNOWN is never reported as absent. Runs as the pad user, logs to stderr
   *  (the TUI holds the log file). */
  async mcpServerStatus(name, folder, server = this.mcp.serverName) {
    try {
      const { termUserArgs } = require('../pad-tmux');
      const r = await runCmd('docker', ['exec', ...termUserArgs(name), ...(folder ? ['-w', folder] : []), name,
        // 90s, not 30: `opencode mcp list` waits on EVERY configured server, and
        // one dead server holds it for its own 30s timeout — so a 30s probe was
        // cut off on a pad with an unreachable server and read as "absent".
        'sh', '-lc', 'opencode mcp list --print-logs 2>/dev/null'], { timeout: 90000 });
      return this.parseMcpList(r.stdout, server);
    } catch (e) {
      return { state: 'unknown', detail: `could not run opencode mcp list: ${e.message}` };
    }
  },

  /** Plan 117: (re)wire a remote MCP server into this pad's global opencode
   *  config. Any existing entry of that name is removed first (`opencode mcp add`
   *  will not replace one), then added with a bearer header. The token is read
   *  from STDIN inside the pad — it never appears in an argv, a log or `ps` —
   *  and the write goes through `spawn` + `stdin.end` (an execFile `input`
   *  hangs a `read` through the docker CLI). Runs as the pad user. Resolves to
   *  `{ ok, output }`; never throws. */
  connectMcpServer(name, { server, url, token, folder }) {
    const { spawn } = require('child_process');
    const { termUserArgs } = require('../pad-tmux');
    const remove = [
      "const fs=require('fs');const p=process.argv[1],n=process.argv[2];",
      'if(!fs.existsSync(p))process.exit(0);',
      "function strip(s){let o='',q=!1,i=0;while(i<s.length){const c=s[i],m=s[i+1];if(q){if(c==='\\\\'){o+=c+m;i+=2;continue}o+=c;if(c==='\"')q=!1;i++;continue}if(c==='\"'){q=!0;o+=c;i++;continue}if(c==='/'&&m==='/'){while(i<s.length&&s[i]!=='\\n')i++;continue}if(c==='/'&&m==='*'){i+=2;while(i<s.length&&!(s[i]==='*'&&s[i+1]==='/'))i++;i+=2;continue}o+=c;i++}return o}",
      'const c=JSON.parse(strip(fs.readFileSync(p,"utf8")));',
      'if(c.mcp&&c.mcp[n]){delete c.mcp[n];fs.writeFileSync(p,JSON.stringify(c,null,2));}',
    ].join('');
    const script = [
      'set -e',
      'IFS= read -r T',
      `node -e ${sq(remove)} /root/.opencode/config/opencode/opencode.jsonc ${sq(server)} 2>/dev/null || true`,
      `opencode mcp add ${sq(server)} --url ${sq(url)} --header "Authorization=Bearer $T" --print-logs 2>/dev/null`,
    ].join('\n');
    return new Promise((resolve) => {
      let out = '';
      const child = spawn('docker', ['exec', '-i', ...termUserArgs(name), ...(folder ? ['-w', folder] : []), name, 'sh', '-lc', script]);
      const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 60000);
      child.stdout.on('data', (d) => { out += d; });
      child.stderr.on('data', (d) => { out += d; });
      child.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, output: e.message }); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ ok: code === 0, output: out }); });
      child.stdin.write(`${token}\n`);
      child.stdin.end();
    });
  },

  /** Pure parser for `opencode mcp list` (1.19.5 layout: `●  ✓ paddock connected`
   *  / `●  ✗ paddock failed` followed by an indented reason line). */
  parseMcpList(stdout, server) {
    // eslint-disable-next-line no-control-regex
    const lines = String(stdout || '').replace(/\x1b\[[0-9;]*m/g, '').split('\n');
    const i = lines.findIndex((l) => new RegExp(`[✓✗]\\s+${server}\\b`).test(l));
    // A listing is COMPLETE only when opencode printed its closing `└` row
    // ("N server(s)" or "Add servers with…"). A cut-off or empty listing cannot
    // say a server is absent — that is UNKNOWN (S05), and answering "absent"
    // made Run reinstall a connected server and then refuse (2026-11-14).
    const complete = lines.some((l) => /^\s*└\s+(\d+\s+server\(s\)|Add servers)/.test(l));
    if (i === -1 && !complete) return { state: 'unknown', detail: `opencode mcp list did not finish listing (${lines.filter((l) => l.trim()).length} lines) — cannot tell whether "${server}" is configured` };
    if (i === -1) return { state: 'absent', detail: `no "${server}" MCP server is configured in this pad` };
    if (/✓/.test(lines[i]) && /connected/.test(lines[i])) return { state: 'connected', detail: '' };
    const why = (lines[i + 1] || '').replace(/^[│\s]+/, '').trim();
    return { state: 'failed', detail: `the "${server}" MCP server is configured but not connected${why ? `: ${why}` : ''}` };
  },

  /** Mint a conversation on a pad with no published server (plan 116): start
   *  `opencode serve` on a random loopback port, POST /session for the folder,
   *  stop it. Measured ~4s. Three details are load-bearing:
   *  - it runs as the PAD user (`termUserArgs`), so a user-mode pad never gets
   *    root-owned opencode state (the zero-MCP-tools trap);
   *  - `--print-logs` sends logs to stderr: the running TUI holds the log file,
   *    and a second process opening it dies with `PermissionDenied`;
   *  - the server shares the store with the TUI, so `opencode -s <id>` resumes it.
   *  Best effort like the published path: any failure returns ''. */
  async createConversationHeadless(name, folder) {
    const dir = encodeURIComponent(folder);
    const script = [
      'p=$(( 40000 + $(od -An -N2 -tu2 /dev/urandom | tr -d " ") % 20000 ))',
      'opencode serve --print-logs --port "$p" --hostname 127.0.0.1 >/dev/null 2>&1 & pid=$!',
      'i=0; out=""',
      'while [ $i -lt 60 ]; do',
      `  out=$(curl -s -m 3 -X POST "http://127.0.0.1:$p/session?directory=${dir}" -H 'Content-Type: application/json' -d '{}' 2>/dev/null)`,
      `  case "$out" in '{'*) break ;; esac`,
      '  kill -0 $pid 2>/dev/null || break',
      '  i=$((i+1)); sleep 0.25',
      'done',
      'kill $pid 2>/dev/null; wait $pid 2>/dev/null',
      `printf '%s' "$out"`,
    ].join('\n');
    try {
      const { termUserArgs } = require('../pad-tmux');
      const r = await runCmd('docker', ['exec', ...termUserArgs(name), '-w', folder, name, 'sh', '-lc', script],
        { timeout: 30000, check: false });
      const id = String(r.stdout || '').match(/"id"\s*:\s*"(ses_[^"]+)"/);
      return id ? id[1] : '';
    } catch {
      return '';
    }
  },

  /** The title the AGENT gives one of its own conversations (plan 62 1i).
   *  Keyed by the session id, so it is the title of THAT conversation and not
   *  "whatever was updated last" — the terminal's title is the latter, because
   *  it has one window. A row's `label` is the operator's name for it and is
   *  often empty or stale, which is worse than no label at all because it looks
   *  like an answer, so the two are kept apart and the caller shows this one.
   *
   *  Returns '' rather than throwing: the sqlite3 dependency is a lazy install
   *  and a title is never worth an error. */
  async sessionTitle(name, sessionId) {
    const id = String(sessionId || '').trim();
    if (!id) return '';
    const q = id.replace(/'/g, "'\\''");
    try {
      const r = await runCmd('docker', [
        'exec',
        name,
        'sh',
        '-lc',
        `sqlite3 /root/.opencode/data/opencode/opencode.db "SELECT title FROM session WHERE id='${q}' AND time_archived IS NULL LIMIT 1" 2>/dev/null`,
      ], { timeout: 15000, check: false });
      const t = String(r.stdout || '').trim();
      return t ? t.slice(0, 200) : '';
    } catch {
      return '';
    }
  },
};

module.exports = OPENCODE;
