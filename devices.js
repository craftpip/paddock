// Runs tmux on a device: directly on this machine, over SSH on the others.
// Paddock uses its own tmux server (`-L paddock`) and never reads or edits the user's ~/.tmux.conf.
const { execFile, spawn } = require('child_process');
const path = require('path');
const pty = require('node-pty');

const HISTORY = 10000;
const TMUX = 'tmux -u -L paddock -f /dev/null';
const SETUP = 'PATH="$PATH:/opt/homebrew/bin:/usr/local/bin"; export PATH; ';

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;
/** Quote a folder for the shell, keeping a leading ~ meaningful. */
function qPath(p) {
  if (p === '~') return '"$HOME"';
  if (p.startsWith('~/')) return `"$HOME"/${q(p.slice(2))}`;
  return q(p);
}

function sshArgs(d, { tty = false, dataDir }) {
  const a = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=6', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3',
    '-o', 'StrictHostKeyChecking=accept-new', '-o', 'LogLevel=ERROR'];
  // Short commands share one connection. A terminal gets its own: sshd allows only 10 sessions per connection.
  if (tty) a.push('-tt', '-o', 'ControlPath=none');
  else a.push('-o', 'ControlMaster=auto', '-o', `ControlPath=${path.join(process.env.XDG_RUNTIME_DIR || dataDir, 'paddock-%C')}`, '-o', 'ControlPersist=10m');
  if (d.port) a.push('-p', String(d.port));
  if (d.hostKeyAlias) a.push('-o', `HostKeyAlias=${d.hostKeyAlias}`);
  a.push(d.ssh);
  return a;
}

function argv(d, script, opts) {
  return d.local ? ['/bin/sh', ['-c', SETUP + script]] : ['ssh', [...sshArgs(d, opts), SETUP + script]];
}

/** Run a short script. Never rejects: { code, out, err, offline }. */
function run(d, script, dataDir, timeout = 15000, input, encoding = 'utf8') {
  const [cmd, args] = argv(d, script, { dataDir });
  return new Promise((resolve) => {
    const child = execFile(cmd, args, { timeout, maxBuffer: 40 * 1024 * 1024, encoding }, (e, out, err) => {
      const code = e ? (typeof e.code === 'number' ? e.code : 255) : 0;
      // 255 is ssh's own failure code, so the device could not be reached.
      resolve({ code, out, err: String(err || '').trim(), offline: code === 255 });
    });
    if (input) { child.stdin.on('error', () => {}); child.stdin.end(input); } // an early exit is reported above
  });
}

const folderExists = (d, dir, dataDir) => run(d, `test -d ${qPath(dir)} || exit 41`, dataDir);

/** The folders inside `dir`: { home, at, names }. Follows links; `setup` is containerSetup()'s answer on a container device. */
async function folders(d, dir, setup, dataDir) {
  const list = `printf '%s\\0' "$HOME" "$PWD"; for f in */ .*/; do [ -d "$f" ] && printf '%s\\0' "\${f%/}"; done; true`;
  const r = await run(d, d.container
    ? `docker exec -u ${q(setup.user)} -e ${q(`HOME=${setup.home}`)} -w ${q(setup.dir)} ${q(d.container)} sh -c ${q(list)}`
    : `cd ${qPath(dir)} 2>/dev/null || exit 41; sh -c ${q(list)}`, dataDir);
  const [home, at, ...names] = r.out.split('\0');
  return { ...r, home, at, names: names.filter((n) => n && n !== '.' && n !== '..' && !/[\x00-\x1f\x7f]/.test(n)) };
}

/** Start a session in `dir` and type `command` into its shell, so quitting it leaves a normal shell. */
function create(d, session, { dir, command, cols, rows }, dataDir) {
  // Our own service restart must not kill sessions on this machine, so tmux starts in its own scope.
  const scope = d.local ? 'systemd-run --user --scope --quiet -- ' : '';
  return run(d, [
    `cd ${qPath(dir)} 2>/dev/null || exit 41`,
    'command -v tmux >/dev/null 2>&1 || exit 42',
    // PADDOCK says which tab this is, for agents that talk to each other. tmux before 3.2 can't set it; they can ask tmux then.
    `case "$(tmux -V)" in *" "[012].*|*" 3."[01]*) e=;; *) e=-ePADDOCK=${session};; esac`,
    `${scope}${TMUX} start-server \\; set-option -g history-limit ${HISTORY} \\; set-option -g status off`
      + ' \\; set-option -g escape-time 10 \\; set-option -g default-terminal screen-256color'
      // No alternate screen on the outer terminal, so output lands in the browser's scrollback.
      + " \\; set-option -g terminal-overrides 'xterm*:smcup@:rmcup@:Tc'"
      + ` \\; new-session -d -s ${session} $e -c "$PWD" -x ${cols} -y ${rows} || exit 43`,
    command ? `${TMUX} send-keys -t =${session}: -l -- ${q(command)} && ${TMUX} send-keys -t =${session}: Enter` : 'true',
  ].join('\n'), dataDir, 20000);
}

/** 'alive' | 'ended' | 'offline' */
async function status(d, session, dataDir) {
  const r = await run(d, `${TMUX} has-session -t =${session} 2>/dev/null || exit 44`, dataDir);
  return r.code === 0 ? 'alive' : r.code === 44 ? 'ended' : 'offline';
}

/** A checksum of the text on screen, for each session that printed something in the last seconds: a Map, or null when the device can't say.
 *  The text, because some programs (Antigravity) keep redrawing the same screen while they wait. */
async function screens(d, dataDir, within = 4, also = []) { // also: sessions to read even if still (one that asks: it may have been answered as it was read)
  const keep = also.filter((s) => /^t-[0-9a-f]+$/.test(s)).join(' ');
  const r = await run(d, `now=$(date +%s); ${TMUX} list-windows -a -F '#{session_name} #{window_activity}' 2>/dev/null | while read -r s at; do
case " ${keep} " in *" $s "*) ;; *) [ $((now - at)) -gt ${+within} ] && continue;; esac; c=$(${TMUX} capture-pane -p -t "=$s:" 2>/dev/null </dev/null)
echo "$s $(printf '%s\n' "$c" | cksum | tr ' ' :) $(printf '%s\n' "$c" | grep -v '^[[:space:]]*$' | tail -n 8 | base64 | tr -d '\n')"; done; true`, dataDir);
  if (r.code !== 0) return null;
  return new Map(r.out.trim().split(/\r?\n/).filter(Boolean).map((x) => { const [s, sum, end = ''] = x.split(' '); const tail = Buffer.from(end, 'base64').toString(); return [s, { sum, asks: asks(tail), behind: behind(tail), spins: spins(tail) }]; }));
}
/** Is the program asking the user something? The last lines of a question say which key answers it (Claude, Codex, opencode, Antigravity), or it ends in (y/n) or a password. */
function asks(screen) {
  const end = screen.split('\n').map((l) => l.replace(/[\u2500-\u259f|]/g, ' ').trim()).filter(Boolean).slice(-3);
  // An empty input line means the agent is at work, and "esc to cancel" then stops it (Antigravity), unless a menu's hints are there too.
  const working = end.some((l) => /^[❯›>]$/.test(l)) && !end.some((l) => /navigate|↑\s*\/?\s*↓|needs you/i.test(l));
  return /\((y|yes)\/(n|no)\)[\s:?]*$|\[y\/n\][\s:?]*$|\bpass(word|phrase)\b[^:]*:$/i.test(end.at(-1) || '')
    || (!working && end.some((l) => !/^[❯›>]/.test(l) && /\b(enter|esc) (to )?(confirm|select|submit|continue|cancel|dismiss|reject)\b|\(esc\)$/i.test(l))); // a line with a mark in front is what the user is typing
}

/** The agent says it is at work: a spinner in front of a line near the bottom (⠋ ⣻ ⡿ ...: Antigravity, Gemini), or "esc to interrupt",
 *  which Claude and Codex show only then. It counts at once, and even while the screen changes too slowly to see at every look. */
function spins(screen) {
  return screen.split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).some((l) => /^[\u2801-\u28ff]\s+\S/.test(l) || (!/^[❯›>]/.test(l) && /\besc to interrupt\b/i.test(l)));
}

/** Is the agent waiting on work of its own in the background? Claude's bottom line counts it ("· 2 shells", "· 1 background task"); the screen stays still meanwhile. */
function behind(screen) {
  const end = screen.split('\n').map((l) => l.trim()).filter(Boolean).slice(-3);
  if (screen.split('\n').map((l) => l.trim()).filter(Boolean).slice(-6).some((l) => /^[●○•]\s*\[\d\d:\d\d(:\d\d)?\].*\brunning$/.test(l))) return true; // Antigravity: "● [05:46:19] uv pip install ... running"
  return end.some((l) => /·/.test(l) && /(^|·)\s*\d+ (shells?|bash(es)?|background (tasks?|agents?|jobs?)|local agents?|agents?)\b/i.test(l) && !/^[❯›>]/.test(l)); // not in what the user is typing
}

/** Have tmux paint the whole screen again in the browser. */
const repaint = (d, session, dataDir) => run(d, `${TMUX} list-clients -t =${session} -F '#{client_name}' 2>/dev/null | while read -r c; do ${TMUX} refresh-client -t "$c"; done`, dataDir);

/** The program in front in the session, or '' when the shell is just waiting at its prompt. A running
 *  shell script also shows up as `bash`, so compare process groups instead of trusting the name. */
async function foreground(d, session, dataDir) {
  const r = await run(d, `set -- $(${TMUX} display-message -p -t =${session}: '#{pane_pid} #{pane_current_command}' 2>/dev/null)\n`
    + '[ -n "$1" ] || exit 44; [ "$(ps -o tpgid= -p "$1" | tr -d " ")" = "$1" ] || echo "$2"', dataDir);
  return { offline: r.offline, name: r.out.trim() };
}

/** One look at some sessions: session -> { at: 'run' | 'prompt' | 'ended', sum: checksum of the text on screen, title }, or null when the device can't say. */
async function glance(d, sessions, dataDir) {
  const r = await run(d, `for s in ${sessions.join(' ')}; do p=$(${TMUX} display-message -p -t "=$s:" '#{pane_pid}' 2>/dev/null </dev/null); [ -n "$p" ] || { echo "$s ended"; continue; }
at=run; [ "$(ps -o tpgid= -p "$p" | tr -d ' ')" = "$p" ] && at=prompt
echo "$s $at $(${TMUX} capture-pane -p -t "=$s:" 2>/dev/null </dev/null | cksum) $(${TMUX} display-message -p -t "=$s:" '#{pane_title}' </dev/null)"; done; true`, dataDir);
  if (r.code !== 0) return null;
  return new Map(r.out.trim().split(/\r?\n/).map((x) => { const [s, at, a, b, ...title] = x.split(' '); return [s, { at, sum: `${a} ${b}`, title: title.join(' ').replace(/[\x00-\x1f\x7f]/g, '') }]; }));
}

/** The last lines of a session as plain text, with the lines above the screen. */
const capture = (d, session, lines, dataDir) => run(d, `${TMUX} capture-pane -p -J -t =${session}: -S -${lines}`, dataDir);

/** What someone would see before typing in a session: { code, at, before: the text left of the cursor, screen }. */
async function peek(d, session, dataDir) {
  const r = await run(d, `p=$(${TMUX} display-message -p -t =${session}: '#{pane_pid}' 2>/dev/null); [ -n "$p" ] || exit 44
at=run; [ "$(ps -o tpgid= -p "$p" | tr -d ' ')" = "$p" ] && at=prompt
set -- $(${TMUX} display-message -p -t =${session}: '#{cursor_x} #{cursor_y}'); echo "$at $1"
${TMUX} capture-pane -p -t =${session}: -S "$2" -E "$2"; ${TMUX} capture-pane -p -t =${session}:`, dataDir);
  const [first, line = '', ...screen] = r.out.split(/\r?\n/); const [at, x] = first.split(' ');
  return { ...r, at, before: [...line].slice(0, +x).join(''), screen: screen.join('\n') };
}

/** Type text as a paste, so that a new line in it doesn't send it. Enter follows a moment later: some agents take a quick one as part of the paste. */
const type = (d, session, text, enter, dataDir, agentOnly) => run(d, `${agentOnly // a message must never end up in a shell, as a command
  ? `p=$(${TMUX} display-message -p -t =${session}: '#{pane_pid}' 2>/dev/null); [ -n "$p" ] || exit 44; [ "$(ps -o tpgid= -p "$p" | tr -d ' ')" != "$p" ] || exit 52\n` : ''}b=paddock-$$; ${TMUX} load-buffer -b "$b" - && ${TMUX} paste-buffer -p -d -b "$b" -t =${session}: || exit 44
${enter ? `sleep 0.5; ${TMUX} send-keys -t =${session}: Enter` : 'true'}`, dataDir, 15000, text);

/** Press keys, by tmux's names for them. */
const press = (d, session, keys, dataDir) => run(d, keys.map((k) => `${TMUX} send-keys -t =${session}: ${q(k)} || exit 44`).join('\nsleep 0.1\n'), dataDir, 20000);

/** What is installed there: { names, hermes: profiles, openclaw: agents }. On a container device it looks inside the container.
 *  Elsewhere it needs the user's login shell: agents are often on a PATH set in ~/.bashrc. */
async function installed(d, names, dataDir) {
  const look = `for c in ${names.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "paddock:$c"; done
for p in "$HOME"/.hermes/profiles/*/ "$HOME"/.openclaw/agents/*/; do [ -d "$p" ] && echo "paddocksub:$p"; done; true`;
  const r = await run(d, d.container
    ? `docker exec ${q(d.container)} true 2>/dev/null || exit 45; docker exec ${q(d.container)} sh -c ${q(look)} 2>/dev/null`
    : `"\${SHELL:-/bin/sh}" -lic ${q(look)} 2>/dev/null </dev/null`, dataDir, 20000);
  const subs = (kind) => [...r.out.matchAll(/^paddocksub:.*\/\.(hermes|openclaw)\/\w+\/([\w.-]+)\/\r?$/gm)].filter((m) => m[1] === kind).map((m) => m[2]);
  return { ...r, names: names.filter((n) => r.out.split(/\r?\n/).includes(`paddock:${n}`)), hermes: subs('hermes'), openclaw: subs('openclaw') };
}

/** The device's running containers and the agents in each: [{ container, agents }], the ones with agents first. */
async function scanContainers(d, names, dataDir) {
  const look = `for c in ${names.join(' ')}; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done; true`;
  const r = await run(d, `command -v docker >/dev/null 2>&1 || exit 47; list=$(docker ps --format '{{.Names}}' 2>/dev/null) || exit 47
[ -n "$list" ] || exit 0; printf 'paddock:%s\n' $list
printf '%s\n' "$list" | xargs -P 8 -I{} sh -c 'for a in $(timeout 8 docker exec "$1" sh -c "$2" 2>/dev/null); do echo "paddock:$1:$a"; done' sh {} ${q(look)}; true`, dataDir, 30000);
  const all = new Map();
  for (const [, name, agent] of r.out.matchAll(/^paddock:([\w.-]+)(?::(\S+))?$/gm)) {
    if (!all.has(name)) all.set(name, []);
    if (names.includes(agent)) all.get(name).push(agent);
  }
  const found = [...all].map(([container, agents]) => ({ container, agents }));
  return { ...r, found: found.sort((a, b) => !b.agents.length - !a.agents.length ? !a.agents.length - !b.agents.length : a.container.localeCompare(b.container)) };
}

/** How to start `agent` in a container: { user: 'uid:gid', dir, home }.
 *  It must run as the user the agent already uses there. A different one (root, usually) leaves files behind
 *  that the container's own agent can't write, which breaks it. So copy a running one, else the owner of its settings. */
async function containerSetup(d, { container, agent, dir }, dataDir) {
  const probe = `set -f; for p in $(set +f; echo /proc/[0-9]*); do
  set -- $(tr "\\0" " " <"$p/cmdline" 2>/dev/null)
  a=\${1##*/}; if [ "$a" = "$A" ] || [ "\${a#"$A"-}" != "$a" ] || [ "\${2##*/}" = "$A" ]; then
    echo "$(stat -c %u:%g "$p") $(tr "\\0" "\\n" <"$p/environ" | sed -n "s/^HOME=//p" | head -n 1)"; exit; fi; done
for f in "$H/.$A" "$H/.local/share/$A" "$H/.config/$A"; do [ -e "$f" ] && { echo "$(stat -c %u:%g "$f") $H"; exit; }; done; true`;
  const r = await run(d, `C=${q(container)}
own=$(docker exec "$C" sh -c 'echo "$(id -u):$(id -g) $HOME"' 2>/dev/null) || exit 45
as=$(docker exec -u 0 -e A=${q(agent)} -e H="\${own#* }" "$C" sh -c ${q(agent ? probe : 'true')} 2>/dev/null)
[ -n "$as" ] || as=$own
home=\${as#* }; [ -n "$home" ] || home=\${own#* }
docker exec -u "\${as%% *}" "$C" test -r "$home" || { as=$own; home=\${own#* }; }
dir=${dir === '~' ? '$home' : dir.startsWith('~/') ? `$home/${q(dir.slice(2))}` : q(dir)}
docker exec -u "\${as%% *}" "$C" test -d "$dir" || exit 46
printf '%s\\n' "\${as%% *}" "$home" "$dir"`, dataDir, 20000);
  const [user, home, at] = r.out.trim().split('\n');
  return { ...r, user, home, dir: at };
}

/** Ending a tab only ends `docker exec` on the device; the agent inside would keep running. Find it by its PADDOCK mark.
 *  This runs as the agent's own user: root in a container may not read another user's /proc/<pid>/environ. */
const killInContainer = (d, { container, user }, session, dataDir) => run(d, `docker exec -u ${q(user || '0')} ${q(container)} sh -c ${q(
  `for s in TERM KILL; do for p in /proc/[0-9]*; do tr "\\0" "\\n" <"$p/environ" 2>/dev/null | grep -qx "PADDOCK=${session}" && kill -$s "\${p#/proc/}"; done; [ $s = KILL ] || sleep 2; done; true`)} >/dev/null 2>&1; true`, dataDir);

/** Which conversation the agent in a session has open: its id, 'new' when nothing was said yet (Claude), or '' when that isn't known.
 *  Claude names it in ~/.claude/sessions; Antigravity holds a lock named after it; Codex runs it in a shared server, so its thread is
 *  the one last used of those begun in this folder since the tab opened (`since`, in ms) and before the next Codex tab there did (`until`). */
async function conversation(d, session, dataDir, agent = 'claude', { dir = '', since = 0, until = 0 } = {}) {
  const ID = /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|new)$/;
  if (agent === 'agy') {
    const r = await run(d, `p=$(${TMUX} display-message -p -t =${session}: '#{pane_pid}' 2>/dev/null); [ -n "$p" ] || exit 0
for c in $p $(pgrep -P "$p"); do for f in /proc/$c/fd/*; do l=$(readlink "$f" 2>/dev/null); case "$l" in */antigravity-cli/presence/*.lock) id=\${l##*/}; id=\${id%.lock}
[ -f "$HOME/.gemini/antigravity-cli/conversations/$id.db" ] && { echo "$id"; exit; };; esac; done; done; true`, dataDir, 8000);
    return ID.exec(r.out.trim())?.[1]?.replace(/^new$/, '') || '';
  }
  if (agent === 'codex') {
    const py = `import sqlite3,os,sys
d=os.path.realpath(os.path.expanduser(sys.argv[1])); c=sqlite3.connect('file:'+os.path.expanduser('~/.codex/state_5.sqlite')+'?mode=ro',uri=True)
r=c.execute("select id from threads where cwd=? and created_at>=? and created_at<? and archived=0 and id not in (select child_thread_id from thread_spawn_edges) order by updated_at desc limit 1",(d,int(sys.argv[2]),int(sys.argv[3]))).fetchone()
print(r[0] if r else '')`;
    const r = await run(d, `cd ${qPath(dir || '~')} 2>/dev/null && python3 -c ${q(py)} "$PWD" ${Math.floor(since / 1000) - 5} ${until ? Math.floor(until / 1000) : 9e12} 2>/dev/null; true`, dataDir, 8000);
    return ID.exec(r.out.trim())?.[1]?.replace(/^new$/, '') || '';
  }
  const r = await run(d, `p=$(${TMUX} display-message -p -t =${session}: '#{pane_pid}' 2>/dev/null); [ -n "$p" ] || exit 0
for c in $(pgrep -P "$p"); do f=$HOME/.claude/sessions/$c.json; [ -f "$f" ] || continue
id=$(sed -n 's/.*"sessionId" *: *"\\([0-9a-f-]*\\)".*/\\1/p' "$f" | head -n 1); [ -n "$id" ] || continue
[ -n "$(find "$HOME/.claude/projects" -maxdepth 2 -name "$id.jsonl" 2>/dev/null)" ] && echo "$id" || echo new; exit; done; true`, dataDir, 8000);
  return /^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|new)$/.exec(r.out.trim())?.[1] || '';
}

const kill = (d, session, dataDir) => run(d, `${TMUX} kill-session -t =${session} 2>/dev/null; true`, dataDir);

/** Save a pasted or dropped file where the tab's program can read it: { path }. Ours older than a week are cleared out. */
async function putFile(d, { name, data, user }, dataDir) {
  const save = (dir) => `umask 077; f=${dir}; mkdir -p "$f" || exit 48; find "$f" -type f -mtime +7 -delete 2>/dev/null
f=$f/${q(name)}; cat >"$f" && [ "$(wc -c <"$f")" -eq ${data.length} ] || { rm -f "$f"; exit 48; }; echo "$f"`;
  const r = await run(d, d.container
    ? `docker exec -i ${user ? `-u ${q(user)} ` : ''}${q(d.container)} sh -c ${q(save('/tmp/paddock-$(id -u)'))}`
    : save('"$HOME/.cache/paddock"'), dataDir, 90000, data);
  return { ...r, path: r.out.trim() };
}

/** Read a file that a program in the session named. `names` are the ways to read what was on screen, the likeliest first. A name without
 *  a folder in front is looked for from the folder the program is in, its git repository and the tab's folder; then anywhere in that repository.
 *  Gives { code, path, size, data }; 49: not there, 50: a folder, 51: not readable. Larger than `max`: no data. */
async function getFile(d, session, { names, dir, user, max }, dataDir) {
  const look = `at=$1; top=$(cd "$at" 2>/dev/null && git rev-parse --show-toplevel 2>/dev/null); own=$2; shift 2; folder=
case $own in "~") own=$HOME;; "~/"*) own=$HOME/\${own#"~/"};; esac
out() { [ -d "$1" ] && [ -z "$folder" ] && { folder=$(cd "$1" 2>/dev/null && pwd) || folder=$1; }; [ -f "$1" ] || return 0; [ -r "$1" ] || exit 51
n=$(($(wc -c <"$1"))); printf '%s\\n%s\\n' "$1" "$n"; [ "$n" -gt ${max} ] || cat "$1"; exit 0; }
for p in "$@"; do case $p in "~/"*) out "$HOME/\${p#"~/"}";; /*) out "$p";; *) for b in "$at" "$top" "$own"; do [ -z "$b" ] || out "$b/$p"; done;; esac; done
[ -z "$folder" ] || { printf '%s\\n' "$folder"; exit 50; }
[ -z "$top" ] || for p in "$@"; do case $p in /*|"~"*|.*/*) ;; *)
found=$(cd "$top" && git -c core.quotePath=false ls-files -co --exclude-standard -- ":(glob)**/$p" 2>/dev/null | head -n 2)
[ "$(printf '%s\\n' "$found" | wc -l)" -eq 1 ] && [ -n "$found" ] && out "$top/$found";; esac; done; exit 49`;
  const args = names.map(q).join(' ');
  const r = await run(d, d.container
    ? `docker exec ${user ? `-u ${q(user)} ` : ''}${q(d.container)} sh -c ${q(look)} sh ${q(dir)} ${q(dir)} ${args}`
    : `at=$(${TMUX} display-message -p -t =${session}: '#{pane_current_path}' 2>/dev/null); sh -c ${q(look)} sh "$at" ${q(dir)} ${args}`, dataDir, 60000, undefined, 'buffer');
  const a = r.out.indexOf(10); const b = r.out.indexOf(10, a + 1);
  return r.code === 0 && b > 0 ? { ...r, path: r.out.toString('utf8', 0, a), size: +r.out.toString('utf8', a + 1, b), data: r.out.subarray(b + 1) } : r;
}

// ---------- the file explorer. Every path from the browser is quoted with qPath; names with q.
/** The script as it runs on the device: in a container through docker exec, as `user` (uid:gid) when given. */
const inside = (d, script, user) => (d.container ? `docker exec -i ${user ? `-u ${q(user)} ` : ''}${q(d.container)} sh -c ${q(script)}` : script);
/** What is in a folder: { at, home, entries: [{ name, type: 'dir' | 'file' | 'link', dir, size, mtime }] }. 41: no such folder, 51: can't be read. */
async function listDir(d, dir, user, dataDir) {
  const r = await run(d, inside(d, `cd ${qPath(dir)} 2>/dev/null || { [ -d ${qPath(dir)} ] && exit 51; exit 41; }; [ -r . ] && [ -x . ] || exit 51; pwd; printf '%s\\n' "$HOME"
if find . -maxdepth 0 -printf '' >/dev/null 2>&1; then find . -mindepth 1 -maxdepth 1 -printf '%y\\t%Y\\t%s\\t%T@\\t%f\\0' 2>/dev/null
else for f in .* *; do case $f in .|..) continue;; esac; [ -e "$f" ] || [ -L "$f" ] || continue
if [ -L "$f" ]; then y=l; elif [ -d "$f" ]; then y=d; else y=f; fi; if [ -d "$f" ]; then Y=d; elif [ -e "$f" ]; then Y=f; else Y=N; fi
t=$(stat -c %Y "$f" 2>/dev/null || stat -f %m "$f" 2>/dev/null || echo 0); z=0; [ -f "$f" ] && z=$(wc -c <"$f" 2>/dev/null | tr -d ' ')
printf '%s\\t%s\\t%s\\t%s\\t%s\\0' "$y" "$Y" "\${z:-0}" "$t" "$f"; done; fi; true`, user), dataDir, 30000);
  if (r.code) return r;
  const a = r.out.indexOf('\n'); const b = r.out.indexOf('\n', a + 1);
  const entries = [];
  for (const line of r.out.slice(b + 1).split('\0')) {
    const [y, Y, size, mtime, ...rest] = line.split('\t'); const name = rest.join('\t');
    if (!name || name === '.' || name === '..' || /[\x00-\x1f\x7f]/.test(name)) continue;
    entries.push({ name, type: y === 'd' ? 'dir' : y === 'l' ? 'link' : 'file', dir: Y === 'd', size: +size || 0, mtime: Math.round(+mtime * 1000) || 0 });
    if (entries.length >= 20000) break;
  }
  return { ...r, at: r.out.slice(0, a), home: r.out.slice(a + 1, b), entries };
}

/** A file's bytes, or a folder's as a .tar.gz, read as they come: the first line says which, and the size. 49: not there, 51: can't be read.
 *  `from` and `upto` (bytes, upto included) read only part of a file: a video player asks for the part it plays. */
function readPath(d, p, user, dataDir, { from = 0, upto } = {}) {
  const part = Number.isSafeInteger(from) && from > 0 ? `tail -c +${from + 1} -- "$f"` : 'cat -- "$f"';
  const cut = Number.isSafeInteger(upto) && upto >= from ? ` | head -c ${upto - from + 1}` : '';
  const [cmd, args] = argv(d, inside(d, `f=${qPath(p)}; [ -e "$f" ] || exit 49; [ -r "$f" ] || exit 51
if [ -d "$f" ]; then echo dir; cd "$f/.." && exec tar -czf - -- "$(basename "$f")"; fi
echo "file $(wc -c <"$f" | tr -d ' ')"; ${cut ? `${part}${cut}` : `exec ${part}`}`, user), { dataDir });
  return spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] });
}

/** Changes, each a short script. Paths come as $1, $2, ... Exit 41: the folder isn't there, 47: the name is taken. */
const FILE_OPS = {
  // Into folder $1. Each one that can't go is named: taken, inside itself, or failed.
  move: `to=$1; shift; [ -d "$to" ] || exit 41
for s; do b=\${s%/}; b=\${b##*/}; [ -n "$b" ] || continue
case "$to/" in "$s/"*) printf 'inside\\t%s\\n' "$b"; continue;; esac
if [ -e "$to/$b" ] || [ -L "$to/$b" ]; then printf 'taken\\t%s\\n' "$b"; continue; fi
mv -- "$s" "$to/$b" 2>/dev/null || printf 'failed\\t%s\\n' "$b"; done; true`,
  rename: `n=$(dirname -- "$1")/$2; { [ -e "$n" ] || [ -L "$n" ]; } && exit 47; mv -- "$1" "$n" || exit 1`,
  mkdir: `[ -d "$1" ] || exit 41; { [ -e "$1/$2" ] || [ -L "$1/$2" ]; } && exit 47; mkdir -- "$1/$2" || exit 1`,
  // To the trash where the device has one; otherwise gone. Never / or the home folder.
  remove: `for s; do case $s in /|"$HOME"|"$HOME/") printf 'refused\\t%s\\n' "$s"; continue;; esac
if [ -z "\${PADDOCK_NO_TRASH:-}" ] && command -v gio >/dev/null 2>&1 && gio trash -- "$s" 2>/dev/null; then printf 'trash\\t%s\\n' "$s"
elif rm -rf -- "$s" 2>/dev/null && ! [ -e "$s" ]; then printf 'gone\\t%s\\n' "$s"; else printf 'failed\\t%s\\n' "$s"; fi; done; true`,
};
function fileOp(d, op, paths, user, dataDir) {
  return run(d, inside(d, `set -- ${paths.map(qPath).join(' ')}\n${FILE_OPS[op]}`, user), dataDir, 60000);
}
/** A dropped or picked file saved in folder `dir`, under a free name: "a (2).txt" if "a.txt" is taken. Gives the name. */
function saveIn(d, dir, name, data, user, dataDir) {
  return run(d, inside(d, `cd ${qPath(dir)} 2>/dev/null || exit 41; n=${q(name)}; b=\${n%.*}; e=; [ "$b" != "$n" ] && [ -n "$b" ] && e=.\${n##*.} || b=$n
i=2; while [ -e "$n" ] || [ -L "$n" ]; do n="$b ($i)$e"; i=$((i+1)); done
t=".$n.paddock-$$"; cat >"$t" && [ "$(wc -c <"$t" | tr -d ' ')" -eq ${data.length} ] && mv -- "$t" "$n" || { rm -f -- "$t"; exit 48; }; printf '%s' "$n"`, user), dataDir, 300000, data);
}
/** The folder a tab's shell is in now. */
const cwd = (d, session, dataDir) => run(d, `${TMUX} display-message -p -t =${session}: '#{pane_current_path}' 2>/dev/null`, dataDir);

/** Lines that have scrolled off the session's screen. */
async function history(d, session, dataDir) {
  const r = await run(d, `n=$(${TMUX} display-message -p -t =${session}: '#{history_size}') && [ "$n" -gt 0 ] && `
    + `${TMUX} capture-pane -t =${session}: -p -e -S -${HISTORY} -E -1; true`, dataDir, 20000);
  return r.code === 0 ? r.out.replace(/\r?\n$/, '') : '';
}

/** A real PTY on `tmux attach`. `set-clipboard on` lets a program in it copy to the browser's clipboard. `-d` detaches whoever else was attached. */
function attach(d, session, { cols, rows }, dataDir) {
  const [cmd, args] = argv(d, `${TMUX} set-option -gw fill-character ' ' 2>/dev/null; ${TMUX} set-option -sq 'terminal-features[97]' 'xterm*:hyperlinks' 2>/dev/null; ${TMUX} set-option -s set-clipboard on 2>/dev/null; exec ${TMUX} attach-session -t =${session}`, { tty: true, dataDir });
  return pty.spawn(cmd, args, {
    name: 'xterm-256color', cols, rows, cwd: '/', env: { ...process.env, TERM: 'xterm-256color' },
  });
}

module.exports = { spins, listDir, readPath, fileOp, saveIn, cwd, q, qPath, argv, run, folderExists, create, status, screens, asks, behind, foreground, glance, peek, capture, type, press, installed, scanContainers, containerSetup, killInContainer, conversation, kill, repaint, folders, history, putFile, getFile, attach };
