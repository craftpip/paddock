'use strict';
/**
 * The in-container half of `workspace_read` (plan 129).
 *
 * This file runs in TWO places, which is why it is plain CommonJS with no
 * dependency beyond node core:
 *   - inside a PAD, via `docker exec -i <pad> node -e "<this source>\nmain()"`
 *     with the request as JSON on stdin (see workspace-read.js);
 *   - in the unit tests, `require`d directly against a throwaway tree.
 *
 * Containment, the secret denylist and the git hardening are all decided HERE,
 * not on the server, because only the container's filesystem can say what a
 * path really is: a symlink inside a project that points at
 * /root/.opencode/auth.json looks harmless to anything that reads the string.
 *
 * Nothing in this file writes, and nothing runs a shell. The only child process
 * is `git`, with a fixed argv per verb and every repo-configurable command hook
 * switched off (see GIT_HARDEN) — `core.fsmonitor`, `diff.external` and
 * textconv are commands a repo's own .git/config can name, so a "read-only git
 * status" without them executes code from the repo it is reading.
 */
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const LIMITS = {
  readBytes: 256 * 1024,
  readLinesMax: 2000,
  readLinesDefault: 400,
  listEntries: 500,
  listDepthMax: 4,
  grepMatches: 200,
  grepFiles: 5000,
  grepFileBytes: 2 * 1024 * 1024,
  grepLineChars: 10000,
  grepTextChars: 300,
  grepBudgetMs: 20000,
  gitBytes: 256 * 1024,
  gitTimeoutMs: 20000,
  logDefault: 20,
  logMax: 100,
  patternChars: 200,
};

/** Directories a recursive list/grep does not descend into (still listed). */
const SKIP_DIRS = ['node_modules', '.git', '.venv', 'venv', '__pycache__', 'dist', 'build', '.next', '.cache'];

/** Secret-shaped basenames, case-insensitive globs. Never read, never grepped,
 *  excluded from git patches. A listing still NAMES them (secret: true) so the
 *  tree is honest about what is there. */
const DENY_FILES = [
  '.env', '.env.*', '*.pem', '*.key', '*.p12', '*.pfx',
  'id_rsa*', 'id_ed25519*', 'id_ecdsa*', 'id_dsa*',
  '.netrc', '.git-credentials', '.npmrc', '.pypirc',
  'auth.json', 'credentials*', 'secrets.*', '*.sqlite', '*.sqlite3', '*.db',
];
/** Templates that are secret-SHAPED but not secret. */
const ALLOW_FILES = ['.env.example', '.env.sample', '.env.template', '.env.dist'];
/** A path through one of these directories is refused whatever the file. */
const DENY_DIRS = ['.ssh', '.gnupg', '.aws', '.docker', '.kube'];

/** Shell-style glob → RegExp: `*`, `?`, `[abc]` / `[a-z]` / `[!x]`, and
 *  brace alternation `{py,js}` (nestable). A `[` with no closing `]`, and a
 *  `{` with no closing `}` or no comma, are literals, as in a shell. (A
 *  `0[456]-*.md` glob, and later a `*.{py,js}` one — the first thing an LLM
 *  writes — used to match nothing.) */
function globBody(s) {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '*') out += '.*';
    else if (c === '?') out += '.';
    else if (c === '[') {
      const end = s.indexOf(']', i + 2);
      if (end === -1) { out += '\\['; continue; }
      let body = s.slice(i + 1, end);
      const neg = body[0] === '!' || body[0] === '^';
      if (neg) body = body.slice(1);
      out += `[${neg ? '^' : ''}${body.replace(/[\\\]]/g, '\\$&')}]`;
      i = end;
    } else if (c === '{') {
      let depth = 0, end = -1;
      const alts = [];
      let start = i + 1;
      for (let j = i; j < s.length; j++) {
        if (s[j] === '{') depth++;
        else if (s[j] === '}') { depth--; if (depth === 0) { end = j; break; } }
        else if (s[j] === ',' && depth === 1) { alts.push(s.slice(start, j)); start = j + 1; }
      }
      if (end === -1 || !alts.length) { out += '\\{'; continue; }
      alts.push(s.slice(start, end));
      out += `(?:${alts.map(globBody).join('|')})`;
      i = end;
    } else out += c.replace(/[.+^${}()|\]\\]/g, '\\$&');
  }
  return out;
}
function globToRe(g) {
  return new RegExp(`^${globBody(String(g))}$`, 'i');
}
const DENY_RE = DENY_FILES.map(globToRe);
const ALLOW_RE = ALLOW_FILES.map(globToRe);

function isSecretName(name) {
  const b = path.basename(String(name || ''));
  if (ALLOW_RE.some((r) => r.test(b))) return false;
  return DENY_RE.some((r) => r.test(b));
}

/** Any directory component (or the file itself) that the denylist refuses. */
function secretReason(absPath) {
  const parts = String(absPath).split('/').filter(Boolean);
  for (const p of parts.slice(0, -1)) {
    if (DENY_DIRS.includes(p.toLowerCase())) return `${p}/ is a secret directory`;
  }
  const last = parts[parts.length - 1] || '';
  if (DENY_DIRS.includes(last.toLowerCase())) return `${last}/ is a secret directory`;
  if (isSecretName(last)) return `${last} is a secret-shaped file`;
  return null;
}

class WrError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function realRoots(roots) {
  const out = [];
  for (const r of roots || []) {
    if (typeof r !== 'string' || !r.startsWith('/')) continue;
    try { out.push(fs.realpathSync(r)); } catch { /* a root that does not exist admits nothing */ }
  }
  return [...new Set(out)];
}

function insideAny(real, rroots) {
  return rroots.some((r) => real === r || real.startsWith(r === '/' ? '/' : r + '/'));
}

/** Resolve a caller path to its REAL path and require it inside a root. */
function contain(p, rroots, roots) {
  if (typeof p !== 'string' || !p.startsWith('/')) {
    throw new WrError('bad_path', `path must be an absolute path inside the container, got ${JSON.stringify(p)}`);
  }
  if (p.includes('\0')) throw new WrError('bad_path', 'path contains a NUL byte');
  // LEXICAL containment first, before the filesystem is touched: otherwise an
  // outside path answers "not found" or "outside" depending on whether it
  // exists, and a read key can probe the whole container for files. The real
  // path is checked again below (that is what catches symlinks).
  const lexRoots = (roots || []).filter((r) => typeof r === 'string' && r.startsWith('/')).map((r) => path.normalize(r).replace(/\/+$/, '') || '/');
  if (!insideAny(path.normalize(p), lexRoots) && !insideAny(path.normalize(p), rroots)) {
    throw new WrError('outside', `Path ${p} is outside this PAD's readable roots: ${(roots || []).join(', ') || '(none)'}`);
  }
  let real;
  try { real = fs.realpathSync(p); } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new WrError('not_found', `Not found: ${p}`);
    throw new WrError('unreadable', `Cannot read ${p}: ${e.code || e.message}`);
  }
  if (!insideAny(real, rroots)) {
    const shown = real === path.normalize(p) ? p : `${p} (really ${real})`;
    throw new WrError('outside', `Path ${shown} is outside this PAD's readable roots: ${(roots || []).join(', ') || '(none)'}`);
  }
  const why = secretReason(real) || secretReason(path.normalize(p));
  if (why) throw new WrError('secret', `Refused: ${why}, and workspace_read never returns secrets (use the Vault / config_get)`);
  return real;
}

function isBinaryFd(fd, size) {
  const n = Math.min(size, 8192);
  if (!n) return false;
  const buf = Buffer.alloc(n);
  fs.readSync(fd, buf, 0, n, 0);
  return buf.includes(0);
}

function hr(n) {
  if (n == null || isNaN(n) || n < 0) return null;
  if (n === 0) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
  const v = n / Math.pow(1024, i);
  return (v >= 100 ? v.toFixed(0) : v.toFixed(1)) + ' ' + u[i];
}

function intIn(v, lo, hi, dflt, field) {
  if (v === undefined || v === null) return dflt;
  if (!Number.isInteger(v) || v < lo || v > hi) throw new WrError('bad_arg', `${field} must be an integer ${lo}..${hi}, got ${JSON.stringify(v)}`);
  return v;
}

// ─── read ───────────────────────────────────────────────────────────────────

function opRead(q) {
  const rroots = realRoots(q.roots);
  const real = contain(q.path, rroots, q.roots);
  const st = fs.statSync(real);
  if (st.isDirectory()) throw new WrError('is_dir', `${q.path} is a directory — use action "list"`);
  const from = intIn(q.from, 1, Number.MAX_SAFE_INTEGER, 1, 'from');
  const want = intIn(q.lines, 1, LIMITS.readLinesMax, LIMITS.readLinesDefault, 'lines');
  const fd = fs.openSync(real, 'r');
  try {
    if (isBinaryFd(fd, st.size)) {
      return { path: q.path, binary: true, size: st.size, size_hr: hr(st.size), modified: st.mtime.toISOString() };
    }
  } finally { fs.closeSync(fd); }
  const all = fs.readFileSync(real, 'utf8').split('\n');
  // A trailing newline is not an extra empty line.
  if (all.length > 1 && all[all.length - 1] === '') all.pop();
  const totalLines = all.length;
  const out = [];
  let bytes = 0;
  let byteCut = false;
  let i = from - 1;
  for (; i < totalLines && out.length < want; i++) {
    const l = all[i];
    const b = Buffer.byteLength(l, 'utf8') + 1;
    if (bytes + b > LIMITS.readBytes) { byteCut = true; break; }
    bytes += b;
    out.push(l);
  }
  const to = from - 1 + out.length;
  return {
    path: q.path,
    from,
    to,
    totalLines,
    truncated: to < totalLines,
    ...(byteCut ? { truncatedReason: `byte cap ${LIMITS.readBytes}` } : {}),
    size: st.size,
    size_hr: hr(st.size),
    modified: st.mtime.toISOString(),
    content: out.join('\n'),
  };
}

// ─── list ───────────────────────────────────────────────────────────────────

function opList(q) {
  const rroots = realRoots(q.roots);
  const real = contain(q.path, rroots, q.roots);
  if (!fs.statSync(real).isDirectory()) throw new WrError('not_dir', `${q.path} is not a directory — use action "read"`);
  const depth = intIn(q.depth, 0, LIMITS.listDepthMax, 0, 'depth');
  const entries = [];
  const skipped = new Set();
  let total = 0;
  const walk = (dir, rel, d) => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => (a.isDirectory() !== b.isDirectory() ? (a.isDirectory() ? -1 : 1) : a.name.localeCompare(b.name)));
    for (const e of ents) {
      total++;
      const fp = path.join(dir, e.name);
      let ls = null;
      try { ls = fs.lstatSync(fp); } catch { /* vanished */ }
      const isLink = !!(ls && ls.isSymbolicLink());
      const isDir = !!(ls && ls.isDirectory());
      if (entries.length < LIMITS.listEntries) {
        const row = {
          name: rel ? `${rel}/${e.name}` : e.name,
          type: isLink ? 'symlink' : isDir ? 'directory' : 'file',
          size: ls && !isDir ? ls.size : 0,
          size_hr: ls && !isDir ? hr(ls.size) : null,
          modified: ls ? ls.mtime.toISOString() : null,
          depth: d,
        };
        if (secretReason(fp)) row.secret = true;
        entries.push(row);
      }
      // Never follow a symlinked directory: that is how a walk leaves the roots.
      if (isDir && !isLink && d < depth) {
        if (SKIP_DIRS.includes(e.name) || DENY_DIRS.includes(e.name.toLowerCase())) { skipped.add(e.name); continue; }
        walk(fp, rel ? `${rel}/${e.name}` : e.name, d + 1);
      }
    }
  };
  walk(real, '', 0);
  return {
    path: q.path,
    depth,
    entries,
    shown: entries.length,
    total,
    truncated: total > entries.length,
    ...(skipped.size ? { skipped: [...skipped].sort() } : {}),
  };
}

// ─── grep ───────────────────────────────────────────────────────────────────

function opGrep(q) {
  const rroots = realRoots(q.roots);
  const real = contain(q.path, rroots, q.roots);
  if (typeof q.pattern !== 'string' || !q.pattern) throw new WrError('bad_arg', 'pattern is required for action "grep"');
  if (q.pattern.length > LIMITS.patternChars) throw new WrError('bad_arg', `pattern is longer than ${LIMITS.patternChars} characters`);
  let re;
  try { re = new RegExp(q.pattern, q.ignore_case ? 'i' : ''); } catch (e) {
    throw new WrError('bad_arg', `pattern is not a valid JavaScript regex: ${e.message}`);
  }
  const globRe = q.glob ? globToRe(String(q.glob)) : null;
  const t0 = Date.now();
  const matches = [];
  let filesSearched = 0;
  let skippedSecret = 0;
  let skippedBinary = 0;
  let skippedLongLines = 0;
  let skippedSymlinks = 0;
  const skippedLarge = [];
  const skippedDirs = new Set();
  let stop = null;

  const searchFile = (fp, shown) => {
    if (secretReason(fp)) { skippedSecret++; return; }
    let st;
    try { st = fs.statSync(fp); } catch { return; }
    if (st.size > LIMITS.grepFileBytes) { skippedLarge.push(shown); return; }
    let fd;
    try { fd = fs.openSync(fp, 'r'); } catch { return; }
    try { if (isBinaryFd(fd, st.size)) { skippedBinary++; return; } } finally { fs.closeSync(fd); }
    filesSearched++;
    const lines = fs.readFileSync(fp, 'utf8').split('\n');
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.length > LIMITS.grepLineChars) { skippedLongLines++; continue; }
      if (re.test(l)) {
        if (matches.length >= LIMITS.grepMatches) { stop = stop || `match cap ${LIMITS.grepMatches}`; return; }
        matches.push({ path: shown, line: i + 1, text: l.length > LIMITS.grepTextChars ? l.slice(0, LIMITS.grepTextChars) + '…' : l });
      }
    }
  };

  const walk = (dir) => {
    if (stop) return;
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of ents) {
      if (stop) return;
      if (Date.now() - t0 > LIMITS.grepBudgetMs) { stop = 'time budget'; return; }
      if (filesSearched >= LIMITS.grepFiles) { stop = `file cap ${LIMITS.grepFiles}`; return; }
      const fp = path.join(dir, e.name);
      let ls;
      try { ls = fs.lstatSync(fp); } catch { continue; }
      if (ls.isSymbolicLink()) { skippedSymlinks++; continue; }
      if (ls.isDirectory()) {
        if (SKIP_DIRS.includes(e.name) || DENY_DIRS.includes(e.name.toLowerCase())) { skippedDirs.add(e.name); continue; }
        walk(fp);
      } else if (ls.isFile()) {
        if (globRe && !globRe.test(e.name)) continue;
        searchFile(fp, path.join(q.path, path.relative(real, fp)));
      }
    }
  };

  if (fs.statSync(real).isDirectory()) walk(real);
  else searchFile(real, q.path);

  return {
    path: q.path,
    pattern: q.pattern,
    matches,
    shown: matches.length,
    filesSearched,
    // truncated:false + matches:[] is a CONFIRMED absence over everything in
    // scope (minus what the skipped* fields name); truncated:true means "there
    // may be more" — the two must never look alike.
    truncated: !!stop,
    ...(stop ? { truncatedReason: stop } : {}),
    // An absence is only an answer if something was searched. Zero files is
    // said out loud, because `matches: []` + `truncated: false` alone reads
    // as "confirmed: nothing there".
    ...(filesSearched === 0 ? { searchedNothing: true, note: `no file was searched${globRe ? ` — the glob "${q.glob}" matched no file name under ${q.path}` : ''}; this is NOT a confirmed absence` } : {}),
    ...(skippedSecret ? { skippedSecret } : {}),
    ...(skippedBinary ? { skippedBinary } : {}),
    ...(skippedLongLines ? { skippedLongLines } : {}),
    ...(skippedSymlinks ? { skippedSymlinks } : {}),
    ...(skippedLarge.length ? { skippedLarge } : {}),
    ...(skippedDirs.size ? { skippedDirs: [...skippedDirs].sort() } : {}),
  };
}

// ─── git ────────────────────────────────────────────────────────────────────

const GIT_HARDEN = [
  '-c', 'core.pager=cat',
  '-c', 'core.fsmonitor=false',
  '-c', 'core.hooksPath=/dev/null',
  '-c', 'diff.external=',
  '-c', 'core.sshCommand=false',
  '-c', 'protocol.allow=never',
  '-c', 'color.ui=false',
  '--no-pager',
];
const GIT_ENV_OVERRIDES = {
  GIT_TERMINAL_PROMPT: '0',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_OPTIONAL_LOCKS: '0',
  GIT_PAGER: 'cat',
  PAGER: 'cat',
  GIT_EXTERNAL_DIFF: '',
};
const REF_RE = /^[A-Za-z0-9._/~^@{}-]+(\.\.\.?[A-Za-z0-9._/~^@{}-]+)?$/;
const GIT_VERBS = ['status', 'log', 'diff', 'show', 'branch'];

function gitEnv() {
  const env = { ...process.env, ...GIT_ENV_OVERRIDES };
  // A caller cannot set these, but the container's own env could: never let
  // one point git somewhere other than the repo at cwd.
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_CONFIG', 'GIT_CONFIG_GLOBAL', 'GIT_EXEC_PATH', 'GIT_SSH', 'GIT_SSH_COMMAND', 'GIT_ASKPASS']) delete env[k];
  delete env.GIT_EXTERNAL_DIFF;
  return env;
}

function runGit(args, cwd) {
  const r = cp.spawnSync('git', [...GIT_HARDEN, ...args], {
    cwd,
    env: gitEnv(),
    encoding: 'buffer',
    timeout: LIMITS.gitTimeoutMs,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (r.error && r.error.code === 'ENOENT') throw new WrError('no_git', 'git is not installed in this PAD');
  const stdout = r.stdout || Buffer.alloc(0);
  const cut = stdout.length > LIMITS.gitBytes;
  return {
    exitCode: r.status == null ? -1 : r.status,
    stdout: (cut ? stdout.subarray(0, LIMITS.gitBytes) : stdout).toString('utf8'),
    stderr: (r.stderr || Buffer.alloc(0)).toString('utf8').slice(0, 2000),
    truncated: cut || (r.error && r.error.code === 'ENOBUFS') || false,
    timedOut: !!(r.error && r.error.code === 'ETIMEDOUT'),
  };
}

function opGit(q) {
  const rroots = realRoots(q.roots);
  const cwd = contain(q.cwd, rroots, q.roots);
  if (!fs.statSync(cwd).isDirectory()) throw new WrError('not_dir', `cwd ${q.cwd} is not a directory`);
  const verb = q.git;
  if (!GIT_VERBS.includes(verb)) throw new WrError('bad_arg', `git must be one of ${GIT_VERBS.join(', ')}, got ${JSON.stringify(verb)}`);
  if (q.ref !== undefined && q.ref !== null && q.ref !== '') {
    if (typeof q.ref !== 'string' || q.ref.startsWith('-') || !REF_RE.test(q.ref) || q.ref.length > 200) {
      throw new WrError('bad_arg', `ref must be a commit, branch, tag or range like HEAD~3 or main..feature, got ${JSON.stringify(q.ref)}`);
    }
  }
  const ref = q.ref || '';

  // The repo's TOP LEVEL must be inside the roots too. Otherwise a project
  // folder that sits inside a bigger repo (say, a repo rooted at the agent's
  // data dir) would let `git diff` show files the roots never admitted.
  const top = runGit(['rev-parse', '--show-toplevel'], cwd);
  if (top.exitCode !== 0) {
    throw new WrError('not_repo', `${q.cwd} is not inside a git repository${top.stderr ? `: ${top.stderr.trim().split('\n')[0]}` : ''}`);
  }
  let topReal = top.stdout.trim();
  try { topReal = fs.realpathSync(topReal); } catch { /* keep git's answer */ }
  if (!insideAny(topReal, rroots)) {
    throw new WrError('outside', `The git repository at ${topReal} is outside this PAD's readable roots: ${(q.roots || []).join(', ')}`);
  }

  // Pathspec limits: resolve against cwd, keep them lexically inside the
  // repo's top level, and never name a secret.
  const paths = [];
  for (const p of Array.isArray(q.paths) ? q.paths : []) {
    if (typeof p !== 'string' || !p || p.startsWith('-') || p.startsWith(':') || p.includes('\0')) {
      throw new WrError('bad_arg', `paths entries must be plain file or folder paths, got ${JSON.stringify(p)}`);
    }
    const abs = path.resolve(cwd, p);
    if (abs !== topReal && !abs.startsWith(topReal + '/')) throw new WrError('outside', `paths entry ${p} is outside the repository at ${topReal}`);
    const why = secretReason(abs);
    if (why) throw new WrError('secret', `Refused: ${why}, and workspace_read never returns secrets`);
    paths.push(abs);
  }
  // Patches never carry a secret-shaped file, even one that was committed.
  const excludes = DENY_FILES.map((g) => `:(exclude,glob,icase)**/${g}`)
    .concat(DENY_DIRS.map((d) => `:(exclude,glob,icase)**/${d}/**`));
  const spec = (withExcludes) => {
    if (!paths.length && !withExcludes) return [];
    return ['--', ...(paths.length ? paths : [topReal]), ...(withExcludes ? excludes : [])];
  };

  let args;
  switch (verb) {
    case 'status':
      args = ['status', '--porcelain=v1', '-b', '--untracked-files=normal'];
      break;
    case 'branch':
      args = ['branch', '-a', '--no-color', '-vv'];
      break;
    case 'log': {
      const n = intIn(q.limit, 1, LIMITS.logMax, LIMITS.logDefault, 'limit');
      args = ['log', '--no-color', '--format=%h%x09%an%x09%ad%x09%s', '--date=iso', '-n', String(n), ...(ref ? [ref] : []), ...spec(false)];
      break;
    }
    case 'diff':
      // No ref: everything not yet committed (working tree + index vs HEAD).
      // `stat: true` is the cheap first look — the file list and counts only —
      // because a whole-folder patch is easily more than a model's context.
      args = ['diff', '--no-color', '--no-ext-diff', '--no-textconv', '--stat', ...(q.stat ? [] : ['--patch']), ref || 'HEAD', ...spec(true)];
      break;
    case 'show':
      args = ['show', '--no-color', '--no-ext-diff', '--no-textconv', '--stat', ...(q.stat ? ['--format=%h %an %ad%n%s%n'] : ['--patch']), ref || 'HEAD', ...spec(true)];
      break;
  }
  const r = runGit(args, cwd);
  // `git diff HEAD` never shows UNTRACKED files, so a review of "what changed"
  // was silent about every new file (live 2026-11-14: the worker's new
  // auth.py came back as an empty diff). Name them, under the same path
  // limits and the same secret rule, so an empty diff is never read as "no
  // new code".
  let untracked = null;
  if (verb === 'diff' && !ref) {
    const u = runGit(['ls-files', '--others', '--exclude-standard', '-z', '--', ...(paths.length ? paths : [topReal])], cwd);
    if (u.exitCode === 0) {
      const all = u.stdout.split('\0').filter(Boolean);
      const shown = all.filter((f) => !secretReason(path.join(topReal, f)));
      untracked = { files: shown.slice(0, 200), total: shown.length, truncated: shown.length > 200, ...(all.length > shown.length ? { secretSkipped: all.length - shown.length } : {}) };
    }
  }
  return {
    cwd: q.cwd,
    repo: topReal,
    // The secret exclusions are listed ONCE, in `excluded`; repeating all 25
    // pathspecs here doubled every diff's noise in a model's context.
    command: ['git', ...args.filter((a) => !a.startsWith(':(exclude')), ...(args.some((a) => a.startsWith(':(exclude')) ? [`<${args.filter((a) => a.startsWith(':(exclude')).length} secret-file exclusions — see excluded>`] : [])],
    exitCode: r.exitCode,
    stdout: r.stdout,
    ...(r.stderr ? { stderr: r.stderr } : {}),
    truncated: !!r.truncated,
    ...(r.timedOut ? { timedOut: true } : {}),
    ...(verb === 'diff' || verb === 'show' ? { excluded: DENY_FILES.concat(DENY_DIRS.map((d) => `${d}/`)) } : {}),
    ...(untracked && untracked.total ? {
      untracked,
      note: `${untracked.total} untracked file(s) are NOT in this diff (git never diffs them) — read them with action "read"`,
    } : {}),
  };
}

// ─── entry ──────────────────────────────────────────────────────────────────

const OPS = { read: opRead, list: opList, grep: opGrep, git: opGit };

function handle(q) {
  try {
    const fn = OPS[q && q.action];
    if (!fn) throw new WrError('bad_arg', `action must be one of ${Object.keys(OPS).join(', ')}`);
    return fn(q);
  } catch (e) {
    return { error: e.message, code: e.code || 'failed' };
  }
}

function main() {
  let s = '';
  process.stdin.on('data', (d) => { s += d; });
  process.stdin.on('end', () => {
    let q;
    try { q = JSON.parse(s); } catch { q = null; }
    process.stdout.write(JSON.stringify(q ? handle(q) : { error: 'bad request JSON', code: 'bad_arg' }));
  });
}

module.exports = { handle, main, globToRe, isSecretName, secretReason, LIMITS, DENY_FILES, DENY_DIRS, GIT_HARDEN, REF_RE };
