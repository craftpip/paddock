// Runs the real server against this machine's tmux, with its own data folder and session file.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const WebSocket = require('ws'); const https = require('https');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'termy-test-'));
const PORT = 18310 + (process.pid % 1000) * 10; const SPORT = PORT + 1; // its own, so that two runs at once don't talk to each other's server
const base = `http://127.0.0.1:${PORT}`;
const H = { Cookie: '', Origin: base, 'Content-Type': 'application/json' };
let srv; let v;
const hasImage = (() => { try { execFileSync('docker', ['image', 'inspect', 'busybox'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const call = async (m, u, b, h = H) => { const r = await fetch(base + u, { method: m, headers: h, body: b && JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what) { for (let i = 0; i < 80; i++) { if (await fn()) return; await sleep(100); } assert.fail('timed out: ' + what); }
function open(id, headers = { Cookie: H.Cookie, Origin: base }) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws/${id}?cols=90&rows=20&v=${v}`, { headers });
  const c = { ws, out: '', ready: false, code: 0, err: null };
  ws.on('message', (d) => { d = d.toString(); if (d.startsWith('\0\0')) c.ready = true; else c.out += d; });
  ws.on('close', (code) => { c.code = code; }); ws.on('error', (e) => { c.err = e.message; });
  return c;
}
/** Stop the server and wait until it is gone: until then its port is taken. */
const stop = () => new Promise((r) => { if (srv.exitCode !== null || srv.signalCode) return r(); srv.once('exit', r); srv.kill(); });
function boot() {
  srv = spawn(process.execPath, ['server.js'], { cwd: __dirname, stdio: 'inherit', env: { ...process.env, TERMY_DATA: dir, TERMY_PORT: PORT, TERMY_HTTPS_PORT: SPORT, TERMY_HOST: '127.0.0.1' } });
  return until(async () => { assert.equal(srv.exitCode, null, 'the server stopped'); try { return (await fetch(base + '/health')).ok; } catch { return false; } }, 'server start');
}
const PASSWORD = 'correct horse battery';
const signIn = (password, headers = {}) => fetch(`${base}/api/signin/password`, { method: 'POST', headers: { Origin: base, ...headers }, body: JSON.stringify({ password }) });
before(async () => {
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ devices: [{ id: 'here', name: 'Here', local: true }, { id: 'off', name: 'Off', ssh: 'x@127.0.0.1', port: 1 }] }));
  execFileSync(process.execPath, ['scripts/password.js'], { cwd: __dirname, env: { ...process.env, TERMY_DATA: dir }, input: `${PASSWORD}\n` });
  fs.mkdirSync(path.join(dir, "it's a $(folder)"));
  fs.mkdirSync(path.join(dir, 'tls'));
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', path.join(dir, 'tls/key.pem'), '-out', path.join(dir, 'tls/cert.pem')], { stdio: 'ignore' });
  await boot();
  H.Cookie = (await signIn(PASSWORD)).headers.get('set-cookie').split(';')[0];
  v = /data-v="(\w+)"/.exec(await (await fetch(base, { headers: H })).text())[1];
});
after(async () => { await stop(); fs.rmSync(dir, { recursive: true, force: true }); });

test('web addresses are found whole, also over several lines', () => {
  const { findLinks } = require('./ui/links.js');
  const find = (width, ...text) => findLinks(text.map((t) => ({ cells: [...t.padEnd(width)], wrapped: false }))).map((l) => l.url);
  const long = 'https://example.com/docs/a-long-page/with/parts?id=12345&name=some-thing#the-end';
  assert.deepEqual(find(30, long.slice(0, 30), long.slice(30, 60), `${long.slice(60)} and more`), [long]); // a shell
  assert.deepEqual(find(34, `  ${long.slice(0, 30)}`, `  ${long.slice(30, 60)}`, `  ${long.slice(60)}`), [long]); // indented, with a margin
  assert.deepEqual(find(36, `│ ${long.slice(0, 32)} │`, `│ ${long.slice(32, 64)} │`, `│ ${long.slice(64).padEnd(32)} │`), [long]); // in a frame
  assert.deepEqual(find(30, `${'x'.repeat(25)} http`, 's://example.com/a b'), ['https://example.com/a']); // broken inside https
  assert.deepEqual(find(30, '  see https://example.com/a1', '  then press the button'), ['https://example.com/a1']);
  assert.deepEqual(find(30, '- at https://example.com/abc', '- the next item/thing'), ['https://example.com/abc']);
  assert.deepEqual(find(30, 'https://example.com/abcdefghi', 'https://example.com/second'), ['https://example.com/abcdefghi', 'https://example.com/second']);
  assert.deepEqual(find(80, 'https://example.com/short', 'path/that/is/not/part'), ['https://example.com/short']);
  assert.deepEqual(find(80, '(see https://a.test/b_(c)), http://b.test.'), ['https://a.test/b_(c)', 'http://b.test']);
});

test('file names are found, and ordinary words are not', () => {
  const { findLinks } = require('./ui/links.js');
  const find = (width, ...text) => findLinks(text.map((t) => ({ cells: [...t.padEnd(width)], wrapped: false }))).map((l) => l.url || l.paths[0]);
  assert.deepEqual(find(90, '/home/me/shop/plans/244-every-page/hero/before-after.png'), ['/home/me/shop/plans/244-every-page/hero/before-after.png']);
  assert.deepEqual(find(90, '- Plan: plans/236-core.md; on test, then run clip.sh and the last line of videos/AGENTS.md.'), ['plans/236-core.md', 'clip.sh', 'videos/AGENTS.md']);
  assert.deepEqual(find(90, 'Update(src/cart.js) at ./a/b.ts:12:3, "~/notes/x.txt" `file:///tmp/a%20b.png`'), ['src/cart.js', './a/b.ts', '~/notes/x.txt', 'file:///tmp/a%20b.png']);
  assert.deepEqual(find(90, 'Use /login and/or 12/20, e.g. v2.1.353, 1/2. Then see https://a.test/b.png or me@a.test'), ['https://a.test/b.png']);
  const long = '/home/me/shop/plans/244-every-page-passes/hero/before-after.png';
  assert.deepEqual(find(34, `  ${long.slice(0, 32)}`, `  ${long.slice(32)}`), [long]); // over two lines
  assert.deepEqual(find(20, '  plans/first-one.md', '  plans/other-one.md'), ['plans/first-one.md', 'plans/other-one.md']);
  assert.deepEqual(find(20, ' see plans/first1.md', ' then press it'), ['plans/first1.mdthen']); // can't be told apart; the shorter one is asked for too
  assert.deepEqual(findLinks([' see plans/first1.md', ' then press it'].map((t) => ({ cells: [...t.padEnd(20)] })))[0].paths, ['plans/first1.mdthen', 'plans/first1.md']);
});

test('refuses strangers, proxies and other sites', async () => {
  assert.equal((await call('GET', '/api/state', null, {})).status, 401);
  assert.equal((await call('GET', '/api/state', null, { ...H, 'X-Forwarded-For': '1.2.3.4' })).status, 403);
  assert.equal((await call('POST', '/api/projects', {}, { ...H, Origin: 'http://evil.example' })).status, 403);
  for (const h of [{ Origin: base }, { Cookie: H.Cookie }, { Cookie: H.Cookie, Origin: 'http://evil.example' }]) {
    const c = open('0123456789', h); await until(() => c.err, 'refusal'); assert.match(c.err, /403/);
  }
});

test('the page can be installed as an app, for signed-in browsers only', async () => {
  const r = await fetch(`${base}/manifest.json`, { headers: H });
  assert.equal(r.headers.get('content-type'), 'application/manifest+json');
  for (const i of (await r.json()).icons) {
    const png = await fetch(base + i.src, { headers: H });
    assert.equal(png.status, 200);
    const data = Buffer.from(await png.arrayBuffer());
    assert.equal(`${data.readUInt32BE(16)}`, i.sizes.split('x')[0]);
    assert.ok(data.length > 1000, `${i.src} is blank`);
    assert.equal((await fetch(base + i.src)).status, 401);
  }
});

test('password: wrong ones are refused and limited, a new one signs everyone out', async () => {
  const { auth, setPassword } = require('./auth');
  const own = fs.mkdtempSync(path.join(dir, 'pw-'));
  const req = (cookie = '', ip = '10.0.0.5') => ({ headers: { cookie }, socket: { remoteAddress: ip } });
  const a = auth(own);
  assert.deepEqual(a.ways(), { password: false, knock: false }); await assert.rejects(a.password(req(), ''), { status: 404 });
  await assert.rejects(setPassword(own, 'short')); await setPassword(own, PASSWORD);
  assert.equal(fs.statSync(path.join(own, 'password.json')).mode & 0o77, 0);
  for (const bad of ['', undefined, {}, 'nope']) await assert.rejects(a.password(req(), bad), { status: 401 });
  const set = await a.password(req(), PASSWORD); assert.match(set, /HttpOnly; SameSite=Strict/);
  const mine = set.split(';')[0];
  assert.ok(!fs.readFileSync(path.join(own, 'sessions.json'), 'utf8').includes(mine.split('=')[1])); // only a hash is kept
  assert.equal(await a.signedIn(req(mine)), true); assert.equal(await auth(own).signedIn(req(mine)), true); // also after a restart
  for (const c of ['', 'termy_session=' + 'A'.repeat(43), 'termy_session=__proto__', mine + 'x']) assert.equal(await a.signedIn(req(c)), false);
  await a.signOut(req(mine)); assert.equal(await a.signedIn(req(mine)), false);
  const again = (await a.password(req(), PASSWORD)).split(';')[0];
  const tries = await Promise.allSettled(Array.from({ length: 9 }, () => a.password(req(), 'nope')));
  assert.equal(tries.filter((t) => t.reason.status === 429).length, 3); // 4 before, 6 more, all at once
  await assert.rejects(a.password(req(), PASSWORD), { status: 429 }); // even the right one has to wait
  await a.password(req('', '10.0.0.6'), PASSWORD); // another address doesn't
  await setPassword(own, 'another password'); assert.equal(await a.signedIn(req(again)), false);
  assert.equal((await signIn('nope')).status, 401);
  assert.equal((await signIn(PASSWORD, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await signIn(PASSWORD, { 'X-Forwarded-For': '1.2.3.4' })).status, 403);
});

test('Knock: only a clear yes lets a browser in', async () => {
  const { auth } = require('./auth');
  let mode = 200; const seen = [];
  const k = require('http').createServer((req, res) => {
    let body = ''; req.on('data', (d) => { body += d; }); req.on('end', () => {
      seen.push({ url: req.url, key: req.headers.authorization, cookie: req.headers.cookie, ip: req.headers['x-forwarded-for'], body: body && JSON.parse(body) });
      const say = (code, data) => { res.writeHead(code, code === 302 ? { Location: '/health' } : {}); res.end(JSON.stringify(data)); };
      if (req.url === '/check') return say(mode === 200 && !/knock=good|panel=/.test(req.headers.cookie) ? 401 : mode, { by: /panel=/.test(req.headers.cookie) ? 'Other panel' : 'code' });
      if (req.url === '/send') return say(200, { request: 'r1', channel: 'Bot', seconds: 120, extra: 'x' });
      if (req.url === '/verify') return body.includes('123456') ? say(200, { token: 'g'.repeat(43), cookie: 'knock', max_age: 100 }) : say(401, { error: 'Wrong code.' });
      say(200, { signed_out: 1 });
    });
  });
  await new Promise((r) => k.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${k.address().port}`;
  const own = fs.mkdtempSync(path.join(dir, 'knock-')); const a = auth(own, { url, key: 'KEY' });
  const req = (cookie, ip = '10.0.0.5') => ({ headers: { cookie, 'user-agent': 'Firefox' }, socket: { remoteAddress: ip } });
  assert.deepEqual(a.ways(), { password: false, knock: true });
  assert.equal(await a.signedIn(req('')), false); assert.equal(seen.length, 0);
  assert.equal(await a.signedIn(req('knock=bad')), false);
  assert.equal(await a.signedIn(req('panel=x')), false); // a sign-in Knock only trusts
  assert.equal(await a.signedIn(req('knock=good; termy_session=secret')), true);
  assert.deepEqual(seen.at(-1), { url: '/check', key: 'Bearer KEY', cookie: 'knock=good', ip: '10.0.0.5', body: '' });
  const n = seen.length; await a.signedIn(req('knock=good')); assert.equal(seen.length, n); // remembered for a moment
  await a.signedIn(req('knock=good', '10.0.0.6')); assert.equal(seen.length, n + 1);
  for (mode of [500, 403, 302, 204]) assert.notEqual(await a.signedIn(req(`knock=good; m=${mode}`)), true);
  assert.deepEqual(await a.sendCode(req('')), { request: 'r1', channel: 'Bot', seconds: 120 });
  await assert.rejects(a.verifyCode(req(''), { request: 'r1', code: '000000' }), { status: 401, message: 'Wrong code.' });
  assert.equal(await a.verifyCode(req(''), { request: 'r1', code: '123456' }), `knock=${'g'.repeat(43)}; Path=/; Max-Age=100; HttpOnly; SameSite=Strict`);
  mode = 401; await a.signOut(req('knock=good')); assert.equal(seen.at(-1).url, '/signout'); assert.equal(await a.signedIn(req('knock=good')), false);
  k.closeAllConnections(); await new Promise((r) => k.close(r));
  assert.equal(await a.signedIn(req('knock=other')), null); // not reachable: no answer is not a yes
  await assert.rejects(a.sendCode(req('')), { status: 502 });
});

test('https has the same checks as http', async () => {
  const get = (p, headers) => new Promise((ok, no) => https.get({ host: '127.0.0.1', port: SPORT, path: p, headers, rejectUnauthorized: false }, (r) => { r.resume(); ok(r.statusCode); }).on('error', no));
  const own = `https://127.0.0.1:${SPORT}`;
  assert.equal(await get('/api/state', {}), 401);
  assert.equal(await get('/api/state', { Cookie: H.Cookie }), 200);
  assert.equal(await get('/api/state', { Cookie: H.Cookie, 'X-Forwarded-For': '1.2.3.4' }), 403);
  const socket = (headers) => new Promise((ok) => { const w = new WebSocket(`wss://127.0.0.1:${SPORT}/ws/0123456789?v=${v}`, { headers, rejectUnauthorized: false }); w.on('close', (c) => ok(c)); w.on('error', (e) => ok(e.message)); });
  assert.match(await socket({ Cookie: H.Cookie, Origin: 'https://evil.example' }), /403|ECONNRESET/); // refused; over TLS the answer can get lost
  assert.match(await socket({ Origin: own }), /403|ECONNRESET/);
  assert.equal(await socket({ Cookie: H.Cookie, Origin: own }), 4004); // let in; there is no such tab
});

test('project input is checked', async () => {
  assert.equal((await call('POST', '/api/projects', { name: 'x', device: 'here', path: '/nope/nope' })).status, 400);
  assert.equal((await call('POST', '/api/projects', { name: 'x', device: 'here', path: 'relative' })).status, 400);
  assert.equal((await call('POST', '/api/agents', { name: 'x', device: 'here', command: 'a\nb' })).status, 400);
  assert.equal((await call('POST', '/api/devices', { on: 'here', container: 'a; rm' })).status, 400);
  for (const ssh of ['-oProxyCommand=x@y', 'a b@c', 'root', 'x@-oProxyCommand=y']) assert.equal((await call('POST', '/api/devices', { name: 'x', ssh })).status, 400);
  const off = await call('POST', '/api/projects', { name: 'x', device: 'off', path: '~' });
  assert.equal(off.status, 200);
  assert.equal((await call('POST', '/api/tabs', { place: off.id, agent: 'shell' })).status, 502);
});

test('a tab runs its command in its folder and outlives the browser and the server', async () => {
  const folder = path.join(dir, "it's a $(folder)");
  const p = await call('POST', '/api/projects', { name: 'Demo', device: 'here', path: folder });
  const g = await call('POST', '/api/agents', { name: 'Counter', device: 'here', command: `echo "got 'it' $PWD"; seq 1 300; sleep 987` });
  const t = await call('POST', '/api/tabs', { place: p.id, agent: g.id, cols: 90, rows: 20 });
  assert.equal(t.status, 200, t.error);
  let a = open(t.id);
  await until(() => a.ready && a.out.includes('299'), 'output'); // 300 is also in the typed command;
  await sleep(500);
  await until(async () => (await call('DELETE', `/api/tabs/${t.id}`)).error?.includes('sleep'), 'running check');

  const b = open(t.id); // a second screen joins; both stay live
  await until(() => b.ready, 'second screen'); await sleep(500);
  assert.equal(a.code, 0);

  await stop(); await until(() => b.code, 'drop'); await boot();
  a = open(t.id);
  await until(() => a.ready && a.out.includes(`got 'it' ${folder}`) && /\b42\r\n/.test(a.out), 'history after restart');
  a.ws.send('\x03'); await sleep(500); a.ws.send('echo back-$((40+2))\r');
  await until(() => a.out.includes('back-42'), 'shell after the command');
  a.ws.send('\0\0' + JSON.stringify({ type: 'resize', cols: 101, rows: 25 })); await sleep(300); a.ws.send('stty size\r');
  await until(() => a.out.includes('25 101'), 'resize');

  a.ws.send('exit\r');
  await until(() => a.code === 4004, 'ended');
  assert.equal((await call('POST', `/api/tabs/${t.id}/restart`, {})).status, 200);
  assert.equal((await call('DELETE', `/api/tabs/${t.id}?force=1`)).status, 200);
  assert.equal((await call('GET', '/api/state')).tabs.length, 0);
  assert.throws(() => execFileSync('tmux', ['-L', 'termy', 'has-session', '-t', `=t-${t.id}`], { stdio: 'ignore' }));
});

test('a terminal whose text keeps changing counts as working, one that redraws the same does not', async () => {
  const add = async (name, command) => (await call('POST', '/api/tabs', { place: 'home:here', agent: (await call('POST', '/api/agents', { name, device: 'here', command })).id })).id;
  const loud = await add('Loud', 'while :; do date +%N; sleep 0.3; done'); const still = await add('Still', 'while :; do printf "\\rsame"; sleep 0.3; done');
  const now = async () => (await call('GET', '/api/working')).tabs;
  await sleep(3000); // both print their command at first
  await until(async () => (await now()).includes(loud), 'loud tab working');
  for (let i = 0; i < 12; i++) { assert.ok(!(await now()).includes(still)); await sleep(500); }
  const c = open(loud); await until(() => c.ready, 'ready'); c.ws.send('\x03'); // stopped
  await until(async () => !(await now()).includes(loud), 'loud tab stopped');
  for (const id of [loud, still]) await call('DELETE', `/api/tabs/${id}?force=1`);
});

test('a key pressed the moment a tab is ready arrives', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' }); await sleep(800);
  for (let i = 0; i < 4; i++) {
    const c = open(t.id); c.ws.on('message', (m) => { if (m.toString().includes('"ready"')) c.ws.send(i % 2 ? '\x03' : `echo early${i}-$((40+2))\r`); });
    if (i % 2) { await until(() => c.ready, 'ready'); await sleep(400); c.ws.send(`echo early${i}-$((40+2))\r`); }
    await until(() => c.out.includes(`early${i}-42`), 'early key'); assert.equal(c.code, 0); c.ws.close();
  }
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

test('a tab is live on several screens and fits the one used last', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const a = open(t.id); await until(() => a.ready, 'first');
  const b = open(t.id); await until(() => b.ready, 'second'); await sleep(600);
  const tell = (c, o) => c.ws.send('\0\0' + JSON.stringify(o));
  const size = () => execFileSync('tmux', ['-L', 'termy', 'display-message', '-p', '-t', `=t-${t.id}:`, '#{window_width}x#{window_height}']).toString().trim();
  tell(b, { type: 'resize', cols: 45, rows: 30 }); await until(() => size() === '45x30', 'fits the second');
  tell(a, { type: 'front' }); await until(() => size() === '90x20', 'fits the first again');
  a.ws.send('echo both-$((40+2))\r');
  await until(() => a.out.includes('both-42') && b.out.includes('both-42'), 'output on both');
  a.ws.close(); await until(() => size() === '45x30', 'fits the one left'); assert.equal(b.code, 0);
  await call('DELETE', `/api/tabs/${t.id}?force=1`); await until(() => b.code === 4004, 'closed everywhere');
});

test('a pasted file is saved on the device and its path returned', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const put = async (name, data, h = {}) => { const r = await fetch(`${base}/api/tabs/${t.id}/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/octet-stream', ...h }, body: data }); return { status: r.status, ...(await r.json()) }; };
  const data = crypto.randomBytes(300000);
  const r = await put("../a '$(id)' b.png", data);
  try {
    assert.equal(r.status, 200, r.error);
    assert.match(r.path, /\/\.cache\/termy\/[0-9a-f]{10}-[\w.-]+\.png$/);
    assert.ok(fs.readFileSync(r.path).equals(data));
    assert.equal(fs.statSync(r.path).mode & 0o77, 0);
  } finally { if (r.path) fs.rmSync(r.path); }
  assert.equal((await put('x.png', data, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await put('x.png', data, { Cookie: '' })).status, 401);
  assert.equal((await put('x.png', '')).status, 400);
  assert.equal((await put('x.png', Buffer.alloc(33 * 1024 * 1024))).status, 413);
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

test('a file named in the terminal can be looked at, and never runs as a page', async () => {
  const repo = path.join(dir, 'repo'); fs.mkdirSync(path.join(repo, 'deep/in'), { recursive: true }); execFileSync('git', ['init', '-q', repo]);
  const data = crypto.randomBytes(200000); const odd = "it's $(x) é.png";
  fs.writeFileSync(path.join(repo, 'deep', odd), data); fs.writeFileSync(path.join(repo, 'deep/in/only.html'), '<script>1</script>'); fs.writeFileSync(path.join(repo, 'a.js'), 'x'); fs.writeFileSync(path.join(repo, 'deep/a.svg'), '<svg/>');
  fs.writeFileSync(path.join(repo, 'big.txt'), ''); fs.truncateSync(path.join(repo, 'big.txt'), 33 * 1024 * 1024);
  const p = await call('POST', '/api/projects', { name: 'repo', device: 'here', path: repo });
  const t = await call('POST', '/api/tabs', { place: p.id, agent: 'shell' });
  const get = (names, h = H) => fetch(`${base}/api/tabs/${t.id}/file?${new URLSearchParams(names.map((n) => ['path', n]))}`, { headers: h });
  let r = await get([`deep/${odd}`]);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal(decodeURIComponent(r.headers.get('x-path')), path.join(repo, 'deep', odd));
  assert.ok(Buffer.from(await r.arrayBuffer()).equals(data));
  r = await get(['onlyX.html', 'only.html']); // the second way to read it, found somewhere in the repository
  assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/plain/); assert.match(r.headers.get('content-security-policy'), /default-src 'none'; sandbox/); assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.match((await get([path.join(repo, 'a.js')])).headers.get('content-type'), /^text\/plain/);
  assert.match((await get(['a.svg'])).headers.get('content-security-policy'), /sandbox/);
  for (const [names, want] of [[['nope.png'], 404], [['deep'], 400], [['big.txt'], 413], [['a\nb'], 400], [[], 400], [["'; touch /tmp/termy-no; '"], 404], [['/dev/zero'], 404]]) assert.equal((await get(names)).status, want, String(names));
  assert.ok(!fs.existsSync('/tmp/termy-no'));
  assert.equal((await get(['a.js'], {})).status, 401);
  await call('DELETE', `/api/tabs/${t.id}?force=1`); await call('DELETE', `/api/projects/${p.id}`);
});

test('continue resumes the agent, and is only offered when it can', async () => {
  const bin = path.join(dir, 'codex'); // a stand-in that prints how it was started
  fs.writeFileSync(bin, '#!/bin/sh\necho "args:[$*]"\n', { mode: 0o755 });
  const add = (command) => call('POST', '/api/agents', { name: command, device: 'here', command });
  const a = await add(`${bin} --search`);
  const no = []; for (const c of ['codex exec hi', 'claude && ls', 'codex "fix it"', 'htop']) no.push((await add(c)).id);
  const list = Object.values(await call('GET', '/api/agents/here')).filter((x) => x?.id);
  assert.equal(list.find((x) => x.id === a.id).resumes, true);
  assert.ok(list.filter((x) => no.includes(x.id)).every((x) => x.resumes === false));
  for (const [resume, want] of [[false, 'args:[--search]'], [true, 'args:[resume --last --search]']]) {
    const t = await call('POST', '/api/tabs', { place: 'home:here', agent: a.id, continue: resume });
    const c = open(t.id);
    await until(() => c.out.includes(want), want);
    await call('DELETE', `/api/tabs/${t.id}?force=1`);
  }
  for (const [name, want] of [['gemini', 'args:[--resume latest --sandbox]'], ['agy', 'args:[--continue --sandbox]']]) {
    fs.copyFileSync(bin, path.join(dir, name));
    const other = await add(`${path.join(dir, name)} --sandbox`);
    const t = await call('POST', '/api/tabs', { place: 'home:here', agent: other.id, continue: true });
    const c = open(t.id);
    await until(() => c.out.includes(want), want);
    await call('DELETE', `/api/tabs/${t.id}?force=1`);
  }
});

test('an agent in a container runs as its own user and stops with its tab', { skip: !hasImage && 'needs Docker and the busybox image' }, async () => {
  const name = `termy-test-${process.pid}`;
  const sh = (...a) => execFileSync('docker', ['exec', name, 'sh', '-c', ...a]).toString();
  execFileSync('docker', ['run', '-d', '--rm', '--name', name, 'busybox', 'sleep', '300']);
  try {
    // The container is root, but the agent's files belong to user 1000.
    sh('mkdir -p /root/.codex /work && chmod 755 /root && chown 1000:1000 /root/.codex && printf \'#!/bin/sh\\necho "who:$(id -u) $HOME $PWD [$*]"; sleep 777\\n\' > /bin/codex && chmod 755 /bin/codex');
    sh('mkdir -p /root/.hermes/profiles/mist && printf "#!/bin/sh\\necho \\"hermes:[\\$*]\\"\\n" > /bin/hermes && chmod 755 /bin/hermes');
    const seen = Object.values(await call('GET', '/api/containers/here')).find((x) => x?.container === name);
    assert.deepEqual(seen.agents, ['Codex', 'Hermes']);
    const box = await call('POST', '/api/devices', { on: 'here', container: name });
    const ids = Object.values(await call('GET', `/api/agents/${box.id}`)).filter((x) => x?.id).map((x) => x.id);
    assert.deepEqual(ids, ['codex', 'hermes', 'hermes:mist', 'shell']);
    assert.equal((await call('POST', '/api/projects', { name: 'Tmp', device: box.id, path: dir })).status, 400);
    const top = await call('GET', `/api/folders/${box.id}?path=/`);
    assert.ok(top.folders.includes('work') && top.folders.includes('etc'), top.error);
    const p = await call('POST', '/api/projects', { name: 'Work', device: box.id, path: '/work' });
    assert.equal(p.status, 200, p.error);
    const m = await call('POST', '/api/tabs', { place: p.id, agent: 'hermes:mist', continue: true });
    const mc = open(m.id);
    await until(() => mc.out.includes('hermes:[-p mist --continue]'), 'hermes profile');
    await call('DELETE', `/api/tabs/${m.id}?force=1`);
    const t = await call('POST', '/api/tabs', { place: `home:${box.id}`, agent: 'codex', continue: true });
    assert.equal((await call('DELETE', `/api/devices/${box.id}`)).status, 409);
    const c = open(t.id);
    await until(() => c.out.includes('who:1000 /root /root [resume --last]'), 'agent in container');
    assert.match((await call('DELETE', `/api/tabs/${t.id}`)).error, /^codex is still running/);
    await call('DELETE', `/api/tabs/${t.id}?force=1`);
    await until(() => !sh('ps').includes('777'), 'agent stopped');
  } finally { execFileSync('docker', ['rm', '-f', name]); }
});

test('lines tmux skipped in fast output can be fetched', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const c = open(t.id);
  await until(() => c.ready, 'ready'); await sleep(800);
  const frames = []; c.ws.on('message', (m) => { m = m.toString(); if (m.startsWith('\0\0')) frames.push(JSON.parse(m.slice(2))); });
  c.ws.send('seq 1 500\r'); await sleep(1000);
  c.out = ''; c.ws.send('\0\0{"type":"history"}');
  await until(() => frames.some((f) => f.type === 'history') && c.out.includes('500'), 'history, then the screen again');
  const lines = frames.find((f) => f.type === 'history').text.split(/\r?\n/);
  for (const n of [1, 100, 250, 400]) assert.ok(lines.includes(String(n)), `line ${n}`);
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

test('folders can be browsed', async () => {
  const root = fs.mkdtempSync(path.join(os.homedir(), '.cache', 'termy-test-'));
  for (const n of ["it's a $(x) folder", '.hid', 'b10', 'b9']) fs.mkdirSync(path.join(root, n));
  fs.writeFileSync(path.join(root, 'file'), '');
  const ls = (p) => call('GET', `/api/folders/here?path=${encodeURIComponent(p)}`);
  const short = root.replace(os.homedir(), '~');
  const r = await ls(root);
  assert.deepEqual([r.path, r.parent, r.folders], [short, path.dirname(short), ['.hid', 'b9', 'b10', "it's a $(x) folder"]]);
  assert.deepEqual((await ls(`${r.path}/it's a $(x) folder`)).folders, []);
  assert.equal((await ls('~')).path, '~');
  assert.equal((await ls('/')).parent, '');
  assert.equal((await ls(`${short}/none`)).status, 400);
  assert.equal((await ls('etc; ls')).status, 400);
  assert.equal((await fetch(`${base}/api/folders/here`)).status, 401);
  fs.rmSync(root, { recursive: true });
});

test('tabs and projects keep the order they are dropped in', async () => {
  const ids = [];
  for (let i = 0; i < 3; i++) ids.push((await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' })).id);
  const order = async () => (await call('GET', '/api/state')).tabs.map((x) => x.id).filter((x) => ids.includes(x));
  await call('POST', `/api/tabs/${ids[2]}/move`, { before: ids[0] });
  assert.deepEqual(await order(), [ids[2], ids[0], ids[1]]);
  await call('POST', `/api/tabs/${ids[2]}/move`, { before: '' });
  assert.deepEqual(await order(), ids);
  assert.equal((await call('POST', '/api/tabs/nope/move', { before: '' })).status, 404);
  for (const id of ids) await call('DELETE', `/api/tabs/${id}?force=1`);
});

test('default starts in the home folder', async () => {
  const list = Object.values(await call('GET', '/api/agents/here')).filter((x) => x?.id);
  assert.equal(list.at(-1).name, 'Shell');
  assert.equal((await call('GET', '/api/agents/off')).status, 502);
  assert.equal((await call('POST', '/api/tabs', { place: 'home:here', agent: 'rm' })).status, 404);
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const c = open(t.id);
  await until(() => c.ready, 'ready'); await sleep(800); c.ws.send('echo "at:$PWD"\r');
  await until(() => c.out.includes(`at:${os.homedir()}`), 'home folder');
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

test('container agents from before container devices are carried over', async () => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'termy-test-'));
  fs.copyFileSync(path.join(dir, 'config.json'), path.join(old, 'config.json'));
  fs.writeFileSync(path.join(old, 'state.json'), JSON.stringify({ projects: [],
    agents: [{ id: 'a1', name: 'opencode', device: 'here', container: 'box', command: 'opencode' }, { id: 'a2', name: 'Mine', device: 'here', command: 'htop' }],
    tabs: [{ id: 'aaaaaaaaaa', place: 'home:here', agent: 'a1', container: 'box', user: '1:1', name: 'x', device: 'here', path: '~', command: 'opencode' }] }));
  const s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, TERMY_DATA: old, TERMY_PORT: PORT + 6, TERMY_HOST: '127.0.0.1' } });
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT + 6}/health`)).ok; } catch { return false; } }, 'start');
  s.kill();
  const n = JSON.parse(fs.readFileSync(path.join(old, 'state.json')));
  const box = n.devices.find((d) => d.container);
  assert.deepEqual([box.name, box.on, n.tabs[0].device, n.tabs[0].place, n.tabs[0].agent], ['box', 'here', box.id, `home:${box.id}`, 'opencode']);
  fs.rmSync(old, { recursive: true });
});

test('settings from before agents are carried over', async () => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'termy-test-'));
  fs.copyFileSync(path.join(dir, 'config.json'), path.join(old, 'config.json'));
  fs.writeFileSync(path.join(old, 'state.json'), JSON.stringify({
    projects: [{ id: 'p1', name: 'home', device: 'here', path: '~', command: 'codex' }, { id: 'p2', name: 'x', device: 'here', path: '/', command: 'htop -d 5' }],
    tabs: [{ id: 'aaaaaaaaaa', project: 'p1', name: 'home', device: 'here', path: '~', command: 'codex' }, { id: 'bbbbbbbbbb', project: 'home:here:claude', name: 'Claude', device: 'here', path: '~', command: 'claude' }],
  }));
  const s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, TERMY_DATA: old, TERMY_PORT: PORT + 5, TERMY_HOST: '127.0.0.1' } });
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT + 5}/health`)).ok; } catch { return false; } }, 'start');
  s.kill();
  const n = JSON.parse(fs.readFileSync(path.join(old, 'state.json')));
  assert.deepEqual(n.tabs.map((t) => [t.id, t.place, t.agent]), [['aaaaaaaaaa', 'p1', 'codex'], ['bbbbbbbbbb', 'home:here', 'claude']]);
  assert.equal(n.projects[0].last, 'codex');
  assert.deepEqual([n.agents[0].command, n.projects[1].last], ['htop -d 5', n.agents[0].id]);
  fs.rmSync(old, { recursive: true });
});

test('a page from before an update is told to reload, and its session stays', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell', cols: 90, rows: 20 });
  const now = v; v = 'old'; const c = open(t.id); v = now;
  await until(() => c.code === 4401, 'asked to reload');
  const again = open(t.id); await until(() => again.ready, 'session still there');
  await call('DELETE', `/api/tabs/${t.id}`);
});
