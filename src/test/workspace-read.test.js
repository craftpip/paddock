'use strict';
/**
 * Plan 129 — workspace_read. The helper runs for REAL here (required directly,
 * and once end-to-end through `node -e` exactly as the pad runs it) against a
 * throwaway tree under os.tmpdir(). No docker, no instances/.
 */
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const helper = require('../services/workspace-read-helper');
const svc = require('../services/workspace-read');

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wr-'));
const root = path.join(base, 'proj');            // a readable root
const outside = path.join(base, 'secret-home');  // NOT a root
fs.mkdirSync(path.join(root, 'src', 'deep'), { recursive: true });
fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true });
fs.mkdirSync(outside, { recursive: true });
fs.writeFileSync(path.join(root, 'src', 'app.js'), Array.from({ length: 50 }, (_, i) => `line ${i + 1}${i === 9 ? ' themeBtn' : ''}`).join('\n') + '\n');
fs.writeFileSync(path.join(root, 'src', 'deep', 'x.js'), 'const themeBtn = 1;\n');
fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'index.js'), 'themeBtn\n');
fs.writeFileSync(path.join(root, '.env'), 'API_KEY=sk-live-should-never-leak\n');
fs.writeFileSync(path.join(root, '.env.example'), 'API_KEY=\n');
fs.writeFileSync(path.join(root, 'blob.bin'), Buffer.from([1, 2, 0, 3, 4]));
fs.writeFileSync(path.join(outside, 'auth.txt'), 'outside-secret\n');
fs.symlinkSync(path.join(outside, 'auth.txt'), path.join(root, 'innocent.txt'));
fs.symlinkSync(outside, path.join(root, 'linkdir'));

const roots = [root];
const run = (q) => helper.handle({ roots, ...q });

test.after(() => fs.rmSync(base, { recursive: true, force: true }));

test('read: a line range, with totalLines so the caller can page', () => {
  const r = run({ action: 'read', path: path.join(root, 'src', 'app.js'), from: 10, lines: 3 });
  assert.ifError(r.error);
  assert.strictEqual(r.content, 'line 10 themeBtn\nline 11\nline 12');
  assert.deepStrictEqual([r.from, r.to, r.totalLines, r.truncated], [10, 12, 50, true]);
  const all = run({ action: 'read', path: path.join(root, 'src', 'app.js') });
  assert.strictEqual(all.truncated, false);
  assert.strictEqual(all.to, 50);
});

test('read: a binary file returns no content', () => {
  const r = run({ action: 'read', path: path.join(root, 'blob.bin') });
  assert.strictEqual(r.binary, true);
  assert.ok(!('content' in r));
});

test('read: the byte cap truncates and says why', () => {
  const big = path.join(root, 'big.txt');
  fs.writeFileSync(big, ('x'.repeat(1000) + '\n').repeat(400));
  try {
    const r = run({ action: 'read', path: big, lines: 2000 });
    assert.strictEqual(r.truncated, true);
    assert.match(r.truncatedReason, /byte cap/);
    assert.ok(Buffer.byteLength(r.content) <= helper.LIMITS.readBytes);
  } finally { fs.unlinkSync(big); }
});

test('containment: an absolute path outside the roots is refused and names the roots', () => {
  const r = run({ action: 'read', path: path.join(outside, 'auth.txt') });
  assert.strictEqual(r.code, 'outside');
  assert.ok(r.error.includes(root), r.error);
});

test('containment: ../ out of a root is refused', () => {
  const r = run({ action: 'read', path: path.join(root, '..', 'secret-home', 'auth.txt') });
  assert.strictEqual(r.code, 'outside');
});

test('containment: a SYMLINK inside a root that points outside is refused (real path)', () => {
  // Positive twin: the target is readable as a file on disk, so the refusal is
  // the containment check, not a missing file.
  assert.strictEqual(fs.readFileSync(path.join(root, 'innocent.txt'), 'utf8'), 'outside-secret\n');
  const r = run({ action: 'read', path: path.join(root, 'innocent.txt') });
  assert.strictEqual(r.code, 'outside', JSON.stringify(r));
  assert.ok(!JSON.stringify(r).includes('outside-secret'));
});

test('containment: an outside path is "outside" whether or not it EXISTS (no existence oracle)', () => {
  const exists = run({ action: 'read', path: path.join(outside, 'auth.txt') });
  const missing = run({ action: 'read', path: path.join(outside, 'no-such-file') });
  assert.strictEqual(exists.code, 'outside');
  assert.strictEqual(missing.code, 'outside', JSON.stringify(missing));
  // Inside a root, a missing file is honestly "not found".
  assert.strictEqual(run({ action: 'read', path: path.join(root, 'no-such-file') }).code, 'not_found');
});

test('containment: a relative path is refused', () => {
  assert.strictEqual(run({ action: 'read', path: 'src/app.js' }).code, 'bad_path');
});

test('denylist: .env refused, .env.example allowed', () => {
  const r = run({ action: 'read', path: path.join(root, '.env') });
  assert.strictEqual(r.code, 'secret');
  assert.ok(!JSON.stringify(r).includes('sk-live'));
  const ok = run({ action: 'read', path: path.join(root, '.env.example') });
  assert.strictEqual(ok.content, 'API_KEY=');
});

test('denylist: the name matcher', () => {
  for (const n of ['.env', '.env.local', 'id_rsa', 'id_ed25519.pub', 'server.pem', 'tls.KEY', 'auth.json', 'app.db', '.git-credentials', 'credentials.json']) {
    assert.ok(helper.isSecretName(n), n);
  }
  for (const n of ['.env.example', 'app.js', 'environment.ts', 'keyboard.js', 'README.md']) {
    assert.ok(!helper.isSecretName(n), n);
  }
  assert.ok(helper.secretReason('/www1/p/.ssh/config'));
});

test('list: names secrets honestly, does not follow symlinked dirs, does not descend node_modules', () => {
  const r = run({ action: 'list', path: root, depth: 3 });
  assert.ifError(r.error);
  const by = Object.fromEntries(r.entries.map((e) => [e.name, e]));
  assert.strictEqual(by['.env'].secret, true);
  assert.ok(!by['.env.example'].secret);
  assert.strictEqual(by.linkdir.type, 'symlink');
  assert.ok(!r.entries.some((e) => e.name.startsWith('linkdir/')), 'walked into a symlinked dir');
  assert.ok(by.node_modules, 'node_modules is listed');
  assert.ok(!r.entries.some((e) => e.name.startsWith('node_modules/')), 'descended node_modules');
  assert.deepStrictEqual(r.skipped, ['node_modules']);
  assert.ok(by['src/deep/x.js']);
  assert.strictEqual(r.truncated, false);
});

test('list: depth 0 is one folder', () => {
  const r = run({ action: 'list', path: root });
  assert.ok(r.entries.every((e) => e.depth === 0));
  assert.ok(r.entries.some((e) => e.name === 'src'));
});

test('grep: finds matches, skips node_modules, symlinks and secrets, and counts them', () => {
  fs.writeFileSync(path.join(root, '.env.local'), 'themeBtn=secret\n');
  try {
    const r = run({ action: 'grep', path: root, pattern: 'themeBtn' });
    assert.ifError(r.error);
    const where = r.matches.map((m) => `${path.relative(root, m.path)}:${m.line}`).sort();
    assert.deepStrictEqual(where, ['src/app.js:10', 'src/deep/x.js:1']);
    assert.strictEqual(r.truncated, false);
    assert.ok(r.skippedSecret >= 1);
    assert.ok(r.skippedSymlinks >= 1);
    assert.deepStrictEqual(r.skippedDirs, ['node_modules']);
    assert.ok(!r.matches.some((m) => m.text.includes('=secret')), 'grep returned a line from a secret file');
  } finally { fs.unlinkSync(path.join(root, '.env.local')); }
});

test('grep: an absence is CONFIRMED (truncated:false), and distinct from a capped answer', () => {
  const none = run({ action: 'grep', path: root, pattern: 'nothing-has-this-string' });
  assert.deepStrictEqual([none.matches.length, none.truncated], [0, false]);
  assert.ok(none.filesSearched >= 2);
  const many = path.join(root, 'many.txt');
  fs.writeFileSync(many, 'hit\n'.repeat(helper.LIMITS.grepMatches + 5));
  try {
    const capped = run({ action: 'grep', path: many, pattern: 'hit' });
    assert.strictEqual(capped.matches.length, helper.LIMITS.grepMatches);
    assert.strictEqual(capped.truncated, true);
    assert.match(capped.truncatedReason, /match cap/);
  } finally { fs.unlinkSync(many); }
});

test('grep: glob filter, ignore_case, bad regex', () => {
  const r = run({ action: 'grep', path: root, pattern: 'THEMEBTN', ignore_case: true, glob: 'x.*' });
  assert.deepStrictEqual(r.matches.map((m) => path.basename(m.path)), ['x.js']);
  assert.strictEqual(run({ action: 'grep', path: root, pattern: '(' }).code, 'bad_arg');
});

// ─── git ─────────────────────────────────────────────────────────────────────

// The paddock container has no git, so these SKIP there — visibly, with the
// reason — and run on the host / inside a pad: `node --test src/test/workspace-read.test.js`.
// A skip is reported; a silently-green no-op would not be (S48).
const HAS_GIT = cp.spawnSync('git', ['--version']).status === 0;
const gitOpt = { skip: HAS_GIT ? false : 'git is not installed here — run this file on the host to exercise the git hardening' };
const repo = path.join(root, 'repo');
const g = (...a) => cp.execFileSync('git', a, { cwd: repo, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', HOME: base } });
fs.mkdirSync(repo);
if (HAS_GIT) {
g('init', '-q', '-b', 'main');
g('config', 'user.email', 't@example.invalid');
g('config', 'user.name', 'T');
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n');
fs.writeFileSync(path.join(repo, '.env'), 'TOKEN=committed-secret\n');
g('add', '-A');
g('commit', '-q', '-m', 'first');
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\n');
g('commit', '-q', '-am', 'second');
fs.writeFileSync(path.join(repo, 'a.txt'), 'one\ntwo\nuncommitted\n');
}

test('git: log, show, diff, status, branch', gitOpt, () => {
  const log = run({ action: 'git', cwd: repo, git: 'log' });
  assert.ifError(log.error);
  assert.match(log.stdout, /second/);
  assert.match(log.stdout, /first/);
  assert.strictEqual(log.command[0], 'git');

  const show = run({ action: 'git', cwd: repo, git: 'show', ref: 'HEAD' });
  assert.match(show.stdout, /\+two/);

  const diff = run({ action: 'git', cwd: repo, git: 'diff' });
  assert.match(diff.stdout, /\+uncommitted/);

  const st = run({ action: 'git', cwd: repo, git: 'status' });
  assert.match(st.stdout, /a\.txt/);

  const br = run({ action: 'git', cwd: repo, git: 'branch' });
  assert.match(br.stdout, /main/);
});

test('git: a COMMITTED .env never appears in a patch', gitOpt, () => {
  // Positive twin: plain git does show it, so the exclusion is what hides it.
  assert.match(g('show', '--no-color', 'HEAD~1'), /committed-secret/);
  const r = run({ action: 'git', cwd: repo, git: 'show', ref: 'HEAD~1' });
  assert.ifError(r.error);
  assert.ok(!r.stdout.includes('committed-secret'), r.stdout);
  assert.match(r.stdout, /a\.txt/);
});

test('git: a repo-configured core.fsmonitor command does NOT run', gitOpt, () => {
  const marker = path.join(base, 'fsmonitor-ran');
  const hook = path.join(base, 'fsmon.sh');
  fs.writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
  g('config', 'core.fsmonitor', hook);
  try {
    // Positive twin: plain `git status` in this repo DOES run it — so the
    // fixture bites, and the absence below is the hardening, not a dud hook.
    g('status');
    assert.ok(fs.existsSync(marker), 'fixture: plain git status should run the fsmonitor hook');
    fs.unlinkSync(marker);
    const r = run({ action: 'git', cwd: repo, git: 'status' });
    assert.ifError(r.error);
    assert.ok(!fs.existsSync(marker), 'workspace_read git status ran the repo\'s fsmonitor hook');
  } finally { g('config', '--unset', 'core.fsmonitor'); }
});

test('git: a repo-configured diff.external / textconv does NOT run', gitOpt, () => {
  const marker = path.join(base, 'extdiff-ran');
  const hook = path.join(base, 'ext.sh');
  fs.writeFileSync(hook, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
  g('config', 'diff.external', hook);
  try {
    g('diff', 'HEAD');
    assert.ok(fs.existsSync(marker), 'fixture: plain git diff should run diff.external');
    fs.unlinkSync(marker);
    const r = run({ action: 'git', cwd: repo, git: 'diff' });
    assert.ifError(r.error);
    assert.ok(!fs.existsSync(marker), 'workspace_read git diff ran diff.external');
    assert.match(r.stdout, /\+uncommitted/);
  } finally { g('config', '--unset', 'diff.external'); }
});

test('git: option-shaped refs and paths are refused', gitOpt, () => {
  for (const ref of ['--output=/tmp/x', '-p', 'HEAD;rm -rf /', 'a b']) {
    assert.strictEqual(run({ action: 'git', cwd: repo, git: 'diff', ref }).code, 'bad_arg', ref);
  }
  assert.strictEqual(run({ action: 'git', cwd: repo, git: 'log', paths: ['--all'] }).code, 'bad_arg');
  assert.strictEqual(run({ action: 'git', cwd: repo, git: 'log', paths: ['.env'] }).code, 'secret');
  assert.strictEqual(run({ action: 'git', cwd: repo, git: 'log', paths: ['../../secret-home'] }).code, 'outside');
  assert.strictEqual(run({ action: 'git', cwd: repo, git: 'commit' }).code, 'bad_arg');
});

test('git: a repo whose TOP LEVEL is outside the roots is refused', gitOpt, () => {
  // The root is a subfolder of a bigger repo: git would happily diff the parent.
  const big = path.join(base, 'bigrepo');
  fs.mkdirSync(path.join(big, 'sub'), { recursive: true });
  cp.execFileSync('git', ['init', '-q'], { cwd: big });
  const r = helper.handle({ roots: [path.join(big, 'sub')], action: 'git', cwd: path.join(big, 'sub'), git: 'status' });
  assert.strictEqual(r.code, 'outside', JSON.stringify(r));
});

test('git: not a repo says so', gitOpt, () => {
  const r = run({ action: 'git', cwd: path.join(root, 'src'), git: 'status' });
  // root itself is not a repo; src is inside root, not inside repo/
  assert.strictEqual(r.code, 'not_repo', JSON.stringify(r));
});

// ─── end to end through `node -e`, exactly as the pad runs it ────────────────

test('the shipped helper source runs under node -e with JSON on stdin', () => {
  const out = cp.execFileSync(process.execPath, ['-e', svc.HELPER_SRC], {
    input: JSON.stringify({ roots, action: 'grep', path: root, pattern: 'themeBtn' }),
    encoding: 'utf8',
  });
  const r = JSON.parse(out);
  assert.strictEqual(r.matches.length, 2);
  const bad = JSON.parse(cp.execFileSync(process.execPath, ['-e', svc.HELPER_SRC], {
    input: JSON.stringify({ roots, action: 'read', path: path.join(root, '.env') }), encoding: 'utf8',
  }));
  assert.strictEqual(bad.code, 'secret');
});

// ─── service ─────────────────────────────────────────────────────────────────

test('rootsFor: workspace dir + project folders, never the data dir, never /', () => {
  const r = svc.rootsFor(
    { name: 'pad-x', workspace_dir: '/root/.opencode/workspace' },
    { listProjects: () => [{ folder: '/www1/steam-gallery' }, { folder: '/' }, { folder: '/www1/steam-gallery/' }, { folder: 'relative' }] },
  );
  assert.deepStrictEqual(r, ['/root/.opencode/workspace', '/www1/steam-gallery']);
});

test('workspaceRead: stopped pad is refused with a next step, before any exec', async () => {
  let called = false;
  const prev = svc._setExec(async () => { called = true; return {}; });
  try {
    await assert.rejects(
      svc.workspaceRead({ name: 'pad-x', status: 'exited', workspace_dir: '/w' }, { action: 'list', path: '/w' }, { listProjects: () => [] }),
      /not running .*plan_list/,
    );
    assert.strictEqual(called, false);
  } finally { svc._setExec(prev); }
});

test('workspaceRead: roots come from the server, not the caller', async () => {
  let seen = null;
  const prev = svc._setExec(async (name, payload) => { seen = payload; return { entries: [] }; });
  try {
    const r = await svc.workspaceRead(
      { name: 'pad-x', status: 'running', workspace_dir: '/w' },
      { action: 'list', path: '/w', roots: ['/'] },
      { listProjects: () => [{ folder: '/p' }] },
    );
    assert.deepStrictEqual(seen.roots, ['/w', '/p']);
    assert.deepStrictEqual(r.roots, ['/w', '/p']);
    assert.strictEqual(r.name, 'pad-x');
  } finally { svc._setExec(prev); }
});

test('workspaceRead: helper errors surface as the caller-facing message', async () => {
  const prev = svc._setExec(async () => ({ error: 'Refused: .env is a secret-shaped file', code: 'secret' }));
  try {
    await assert.rejects(
      svc.workspaceRead({ name: 'pad-x', status: 'running', workspace_dir: '/w' }, { action: 'read', path: '/w/.env' }, { listProjects: () => [] }),
      /secret-shaped/,
    );
  } finally { svc._setExec(prev); }
});

test('buildPayload: required fields per action', () => {
  assert.throws(() => svc.buildPayload({ action: 'nope' }, ['/w']), /action must be/);
  assert.throws(() => svc.buildPayload({ action: 'read' }, ['/w']), /path is required/);
  assert.throws(() => svc.buildPayload({ action: 'git', git: 'log' }, ['/w']), /cwd is required/);
});

test('dockerArgs: runs node with the helper source, no shell', () => {
  const a = svc.dockerArgs('pad-x');
  assert.deepStrictEqual(a.slice(0, 2), ['exec', '-i']);
  assert.ok(!a.includes('sh'));
  assert.strictEqual(a[a.length - 2], '-e');
  assert.ok(a[a.length - 1].includes('module.exports.main()'));
});

// ─── grant ───────────────────────────────────────────────────────────────────

test('grant: a read-only key may workspace_read, and still may not exec or write', () => {
  const { toolAllowed } = require('../mcp');
  const readKey = { id: 'u', role: 'admin', scopes: ['read'] };
  assert.strictEqual(toolAllowed(readKey, 'workspace_read', 'pad-x'), true);
  assert.strictEqual(toolAllowed(readKey, 'exec', 'pad-x'), false);
  assert.strictEqual(toolAllowed(readKey, 'workspace_write', 'pad-x'), false);
  // A target-scoped read key stays on its target.
  const scoped = { id: 'u', role: 'admin', scopes: ['read', 'target:agent:pad-x'] };
  assert.strictEqual(toolAllowed(scoped, 'workspace_read', 'pad-x'), true);
  assert.strictEqual(toolAllowed(scoped, 'workspace_read', 'pad-y'), false);
});

test('grep: a [abc] glob class works, and zero files searched is said out loud', () => {
  assert.ok(helper.globToRe('0[456]-*.md').test('05-claim.md'));
  assert.ok(!helper.globToRe('0[456]-*.md').test('03-x.md'));
  assert.ok(helper.globToRe('[!a]*.js').test('b.js'));
  assert.ok(!helper.globToRe('[!a]*.js').test('a.js'));
  assert.ok(helper.globToRe('a[.js').test('a[.js'), 'an unclosed [ is a literal');
  assert.ok(helper.globToRe('*.{py,js}').test('main.py'), 'brace alternation: first arm');
  assert.ok(helper.globToRe('*.{py,js}').test('app.js'), 'brace alternation: second arm');
  assert.ok(!helper.globToRe('*.{py,js}').test('app.ts'), 'brace alternation: not a wildcard');
  assert.ok(helper.globToRe('*.{c,{h,hpp}}').test('x.hpp'), 'nested braces');
  assert.ok(helper.globToRe('a{.js').test('a{.js'), 'an unclosed { is a literal');
  assert.ok(helper.globToRe('{x}.md').test('{x}.md'), 'a brace with no comma is a literal');
  const hit = run({ action: 'grep', path: root, pattern: 'themeBtn', glob: '[a-z]pp.js' });
  assert.deepStrictEqual(hit.matches.map((m) => path.basename(m.path)), ['app.js']);
  const none = run({ action: 'grep', path: root, pattern: 'themeBtn', glob: '*.nothing' });
  assert.strictEqual(none.filesSearched, 0);
  assert.strictEqual(none.searchedNothing, true);
  assert.match(none.note, /NOT a confirmed absence/);
  // Positive twin: a search that did run carries no such flag.
  assert.ok(!('searchedNothing' in hit));
});

test('git diff names UNTRACKED files instead of an empty diff that reads as "nothing new"', gitOpt, () => {
  const fresh = path.join(repo, 'new_module.py');
  fs.writeFileSync(fresh, 'print(1)\n');
  fs.writeFileSync(path.join(repo, '.env.local'), 'X=1\n');
  try {
    const only = run({ action: 'git', cwd: repo, git: 'diff', paths: ['new_module.py'] });
    assert.ifError(only.error);
    assert.strictEqual(only.stdout, '', 'git itself shows nothing for it');
    assert.deepStrictEqual(only.untracked.files, ['new_module.py']);
    assert.match(only.note, /NOT in this diff/);
    const all = run({ action: 'git', cwd: repo, git: 'diff' });
    assert.ok(all.untracked.files.includes('new_module.py'));
    assert.ok(!all.untracked.files.some((f) => f.includes('.env')), 'secrets are not named');
    assert.strictEqual(all.untracked.secretSkipped, 1);
    // Positive twin: with nothing untracked there is no note.
    fs.unlinkSync(fresh); fs.unlinkSync(path.join(repo, '.env.local'));
    const clean = run({ action: 'git', cwd: repo, git: 'diff' });
    assert.ok(!('untracked' in clean));
  } finally {
    for (const f of [fresh, path.join(repo, '.env.local')]) { try { fs.unlinkSync(f); } catch {} }
  }
});

test('git diff/show stat:true returns the summary without the patch', gitOpt, () => {
  const d = run({ action: 'git', cwd: repo, git: 'diff', stat: true });
  assert.match(d.stdout, /a\.txt\s+\|/);
  assert.ok(!/^\+uncommitted/m.test(d.stdout), 'no patch lines');
  const full = run({ action: 'git', cwd: repo, git: 'diff' });
  assert.match(full.stdout, /^\+uncommitted/m, 'positive twin: the full diff has the patch');
  const sh = run({ action: 'git', cwd: repo, git: 'show', ref: 'HEAD', stat: true });
  assert.match(sh.stdout, /second/);
  assert.ok(!/^\+two/m.test(sh.stdout));
});

test('the command echo does not repeat the secret exclusions (they are in `excluded`)', gitOpt, () => {
  const d = run({ action: 'git', cwd: repo, git: 'diff', stat: true });
  assert.ok(!d.command.some((a) => a.startsWith(':(exclude')), 'no pathspec repeats');
  assert.match(d.command[d.command.length - 1], /secret-file exclusions — see excluded/);
  assert.ok(d.excluded.includes('.env'));
});
