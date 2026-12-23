// Runs the real server against this machine's tmux, with its own data folder and session file.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path'); const crypto = require('crypto');
const WebSocket = require('ws'); const https = require('https');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-test-'));
const PORT = 18310 + (process.pid % 1000) * 10; const SPORT = PORT + 1; // its own, so that two runs at once don't talk to each other's server
const base = `http://127.0.0.1:${PORT}`;
const H = { Cookie: '', Origin: base, 'Content-Type': 'application/json' };
let srv; let v;
const hasImage = (() => { try { execFileSync('docker', ['image', 'inspect', 'busybox'], { stdio: 'ignore' }); return true; } catch { return false; } })();
const call = async (m, u, b, h = H) => { const r = await fetch(base + u, { method: m, headers: h, body: b && JSON.stringify(b) }); return { status: r.status, ...(await r.json()) }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, tries = 80) { for (let i = 0; i < tries; i++) { if (await fn()) return; await sleep(100); } assert.fail('timed out: ' + what); }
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
  srv = spawn(process.execPath, ['server.js'], { cwd: __dirname, stdio: 'inherit', env: { ...process.env, PADDOCK_DATA: dir, PADDOCK_PORT: PORT, PADDOCK_HTTPS_PORT: SPORT, PADDOCK_HOST: '127.0.0.1', PADDOCK_MCP_KEY: MCP_KEY, PADDOCK_NO_TRASH: '1' } });
  return until(async () => { assert.equal(srv.exitCode, null, 'the server stopped'); try { return (await fetch(base + '/health')).ok; } catch { return false; } }, 'server start');
}
const MCP_KEY = crypto.randomBytes(32).toString('hex');
const PASSWORD = 'correct horse battery';
const signIn = (password, headers = {}) => fetch(`${base}/api/signin/password`, { method: 'POST', headers: { Origin: base, ...headers }, body: JSON.stringify({ password }) });
before(async () => {
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ devices: [{ id: 'here', name: 'Here', local: true }, { id: 'off', name: 'Off', ssh: 'x@127.0.0.1', port: 1 }] }));
  execFileSync(process.execPath, ['scripts/password.js'], { cwd: __dirname, env: { ...process.env, PADDOCK_DATA: dir }, input: `${PASSWORD}\n` });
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
  assert.deepEqual(find(80, 'https://example.com/short', 'path/that/is/not/part').filter(Boolean), ['https://example.com/short']); // the path on its own line is a link of its own
  assert.deepEqual(find(80, '(see https://a.test/b_(c)), http://b.test.'), ['https://a.test/b_(c)', 'http://b.test']);
});

test('file names are found, and ordinary words are not', () => {
  const { findLinks } = require('./ui/links.js');
  const find = (width, ...text) => findLinks(text.map((t) => ({ cells: [...t.padEnd(width)], wrapped: false }))).map((l) => l.url || l.paths[0]);
  assert.deepEqual(find(90, '/home/me/shop/plans/244-every-page/hero/before-after.png'), ['/home/me/shop/plans/244-every-page/hero/before-after.png']);
  assert.deepEqual(find(90, '- Plan: plans/236-core.md; on test, then run clip.sh and the last line of videos/AGENTS.md.'), ['plans/236-core.md', 'clip.sh', 'videos/AGENTS.md']);
  assert.deepEqual(find(90, 'Update(src/cart.js) at ./a/b.ts:12:3, "~/notes/x.txt" `file:///tmp/a%20b.png`'), ['src/cart.js', './a/b.ts', '~/notes/x.txt', 'file:///tmp/a%20b.png']);
  assert.deepEqual(find(90, 'Use /login and/or 12/20, e.g. v2.1.353, 1/2. Then see https://a.test/b.png or me@a.test'), ['https://a.test/b.png']);
  assert.deepEqual(find(90, 'Folders: src/lib, ui/, extras/kwin and a/b/c; not read/write, TCP/IP, 12/23 or 1/2.'), ['src/lib', 'ui', 'extras/kwin', 'a/b/c']);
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
  for (const c of ['', 'paddock_session=' + 'A'.repeat(43), 'paddock_session=__proto__', mine + 'x']) assert.equal(await a.signedIn(req(c)), false);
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
      if (req.url === '/info') return say(200, { app: 'paddock', frame: { url: 'http://10.0.0.1:8341', addresses: ['http://10.0.0.1:8310'] } });
      if (req.url === '/verify') return body === '{"grant":"g1"}' || body.includes('123456') ? say(200, { token: 'g'.repeat(43), cookie: 'knock', max_age: 100 }) : say(401, { error: 'Wrong code.' });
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
  assert.equal(await a.signedIn(req('knock=good; paddock_session=secret')), true);
  assert.deepEqual(seen.at(-1), { url: '/check', key: 'Bearer KEY', cookie: 'knock=good', ip: '10.0.0.5', body: '' });
  const n = seen.length; await a.signedIn(req('knock=good')); assert.equal(seen.length, n); // remembered for a moment
  await a.signedIn(req('knock=good', '10.0.0.6')); assert.equal(seen.length, n + 1);
  for (mode of [500, 403, 302, 204]) assert.notEqual(await a.signedIn(req(`knock=good; m=${mode}`)), true);
  assert.deepEqual(await a.sendCode(req('')), { request: 'r1', channel: 'Bot', seconds: 120 });
  await assert.rejects(a.verifyCode(req(''), { request: 'r1', code: '000000' }), { status: 401, message: 'Wrong code.' });
  assert.equal(await a.verifyCode(req(''), { request: 'r1', code: '123456' }), `knock=${'g'.repeat(43)}; Path=/; Max-Age=100; HttpOnly; SameSite=Strict`);
  assert.match(await a.verifyCode(req(''), { grant: 'g1' }), /^knock=ggg/);
  assert.deepEqual(await a.frame(), { app: 'paddock', url: 'http://10.0.0.1:8341', addresses: ['http://10.0.0.1:8310'] });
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

test('https with a certificate of its own, a given one for its names, and pages moved from http', async () => {
  assert.equal((await fetch(`${base}/paddock.crt`)).status, 401, 'the certificate is for the signed in only');
  assert.equal((await fetch(`${base}/sw.js`)).status, 200, 'the sign-in page can check whether it is trusted');
  const caPem = await (await fetch(`${base}/paddock.crt`, { headers: H })).text();
  const ca = new crypto.X509Certificate(caPem);
  assert.ok(ca.ca, 'an authority');
  assert.doesNotMatch(caPem, /PRIVATE KEY/); // its key stays on the machine
  const shown = (o) => new Promise((ok, no) => { const r = https.get({ host: '127.0.0.1', port: SPORT, path: '/api/signin', agent: false, ...o }, (x) => { const cert = x.socket.getPeerX509Certificate(); let b = ''; x.on('data', (d) => { b += d; }); x.on('end', () => ok({ cert, body: JSON.parse(b) })); }); r.on('error', no); });
  const ip = await shown({ ca: caPem }); // trusted once the authority is installed
  assert.ok(ip.cert.verify(ca.publicKey));
  assert.equal(ip.body.ownCert, true);
  const named = await shown({ servername: 'localhost', rejectUnauthorized: false }); // the given one is for localhost
  assert.equal(named.cert.subject, 'CN=localhost');
  assert.equal(named.body.ownCert, false);
  assert.equal((await (await fetch(`${base}/api/signin`)).json()).ownCert, false);
  const page = (host) => new Promise((ok, no) => require('http').get({ host: '127.0.0.1', port: PORT, agent: false, path: '/?x=1', headers: { Host: host, 'Upgrade-Insecure-Requests': '1', Accept: 'text/html' } }, (r) => { r.resume(); ok([r.statusCode, r.headers.location]); }).on('error', no));
  assert.deepEqual(await page('10.1.2.3:8310'), [302, `https://10.1.2.3:${SPORT}/?x=1`]);
  assert.deepEqual(await page(`localhost:${PORT}`), [401, undefined]); // localhost is already secure
  assert.equal((await fetch(`${base}/health`, { headers: { Host: '10.1.2.3' } })).status, 200); // and scripts keep http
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
  assert.throws(() => execFileSync('tmux', ['-L', 'paddock', 'has-session', '-t', `=t-${t.id}`], { stdio: 'ignore' }));
});

test('a tab opened with full permissions starts its agent with the flag that asks nothing', async () => {
  const agent = async (command) => (await call('POST', '/api/agents', { name: `Full ${command}`, device: 'here', command })).id;
  const open = async (command, full) => call('POST', '/api/tabs', { place: 'home:here', agent: await agent(command), full });
  const tabs = [];
  for (const [command, want, full] of [['/nowhere/claude --model x', '/nowhere/claude --dangerously-skip-permissions --model x', true], ['/nowhere/gemini', '/nowhere/gemini --yolo', true], ['/nowhere/codex', '/nowhere/codex --approve-for-me', true],
    ['/nowhere/codex', '/nowhere/codex', false], ['sleep 30', 'sleep 30', true]]) {
    const t = await open(command, full); tabs.push(t.id);
    assert.equal(t.command, want, command); assert.equal(!!t.full, want !== command, command);
  }
  for (const id of tabs) if (id) await call('DELETE', `/api/tabs/${id}`);
});

test('a terminal whose text keeps changing counts as working, one that redraws the same does not', async () => {
  const add = async (name, command) => (await call('POST', '/api/tabs', { place: 'home:here', agent: (await call('POST', '/api/agents', { name, device: 'here', command })).id })).id;
  const loud = await add('Loud', 'while :; do date +%N; sleep 0.3; done'); const still = await add('Still', 'while :; do printf "\\rsame"; sleep 0.3; done');
  const now = async () => (await call('GET', '/api/working')).tabs;
  await sleep(3000); // both print their command at first
  let at = Date.now(); await until(async () => (await now()).includes(loud), 'loud tab working');
  assert.ok(Date.now() - at < 4000, `working after ${Date.now() - at} ms`); // the first look only learns the text
  for (let i = 0; i < 12; i++) { assert.ok(!(await now()).includes(still)); await sleep(500); }
  const c = open(loud); await until(() => c.ready, 'ready'); await sleep(3000); c.ws.send('\x03'); // stopped
  at = Date.now(); await until(async () => !(await now()).includes(loud), 'loud tab stopped');
  assert.ok(Date.now() - at < 4000, `stopped after ${Date.now() - at} ms`);
  await sleep(1500); c.ws.send('while :; do date +%N; sleep 0.3; done\r'); // started by hand: after Enter it is the program's output, not typing
  at = Date.now(); await until(async () => (await now()).includes(loud), 'loud tab working again');
  assert.ok(Date.now() - at < 3500, `working again after ${Date.now() - at} ms`);
  for (const id of [loud, still]) await call('DELETE', `/api/tabs/${id}?force=1`);
});

test('a program that asks the user something is found', async () => {
  const { asks } = require('./devices');
  const box = (s) => `\n\n${s}\n\n`;
  for (const q of ['Which color?\n❯ 1. Red\n  2. Blue\n  ↑/↓ to navigate · enter to select · esc to cancel', // Claude
    'Do you want to proceed?\n ❯ 1. Yes\n   4. No\n tab to amend · ctrl+x r to report unwanted prompt · esc to cancel',
    '› 1. Yes, proceed (y)\n  3. No, and tell Codex what to do differently (esc)\n\n  Press enter to confirm or esc to cancel', // Codex
    '  ┃  3. Type your own answer\n  ┃\n  ┃  ↑↓ select  enter submit  esc dismiss\n  ┃', // opencode
    '  ┃   Allow once   Allow always   Reject     ctrl+f fullscreen  ⇆ select  enter confirm\n  ┃',
    '> Yes, I trust this folder\n  No, exit\n  ↑/↓ Navigate · enter Confirm\n                auto · high', // Antigravity
    '  4. No, cancel\n  ↑/↓ Navigate · tab Amend · ctrl+g edit/expand command\nesc to cancel              ⚑ 1 needs you · alt+[ agents', // Antigravity, a command to allow
    'Continue? [Y/n] ', '[sudo] password for me: ']) assert.ok(asks(box(q)), q);
  for (const q of ['✻ Thinking… (35s)\n────\n❯ \n────\n  ⏵⏵ auto mode on (shift+tab to cycle) · esc to interrupt', 'Press enter to confirm, it said.\nDone.\n────\n❯ \n────\n  ? for shortcuts',
    '────\n❯ press enter to confirm\n────\n  ? for shortcuts', 'Continue? [Y/n] y\nme@here:~$ ',
    '⣻ Catalog metadata lacks comprehensive... 2s\n└ Tip: View and review artifacts with /artifact.\n────\n>\n────\nesc to cancel                 auto · Gemini Neon · high']) assert.ok(!asks(box(q)), q); // Antigravity at work
  const { spins } = require('./devices'); // a spinner that turns slowly: Antigravity
  assert.ok(spins(box('○ Running (uv pip install ...)\n⡿ Running command...\n────\n>\n────\nesc to cancel   auto · Gemini Neon · high')));
  assert.ok(!spins(box('● Explored 2 files\n────\n>\n────\n? for shortcuts')));
  assert.ok(spins(box('✻ Thinking… (3s)\n────\n❯ \n────\n  ⏵⏵ auto mode on · esc to interrupt'))); // Claude at work
  assert.ok(spins(box('• Working (2s • esc to interrupt)\n\n› Ask Codex'))); // Codex
  assert.ok(!spins(box('────\n❯ why does esc to interrupt not work\n────\n  ? for shortcuts'))); // what the user is typing
  assert.ok(require('./devices').behind(box('────\n>\n────\n  ● [05:46:19] uv pip install --python /home... running\n────\n? for shortcuts   auto · Gemini Neon · high')));
  const { behind } = require('./devices'); // work in the background: Claude's screen is still meanwhile
  for (const q of ['done 9:53 PM · 2 shells still running\n────\n❯ \n────\n  ⏵⏵ auto mode on · 2 shells · ctrl+t to hide tasks', '❯ \n────\n  ⏵⏵ auto mode on · 1 background task · ↓ to manage']) assert.ok(behind(box(q)), q);
  for (const q of ['❯ tell me about 2 shells · please\n────\n  ⏵⏵ auto mode on', 'I started 3 agents · all done\n❯ \n────\n  ⏵⏵ auto mode on', 'me@here:~$ ']) assert.ok(!behind(box(q)), q);
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' }); const now = async () => (await call('GET', '/api/working')).asks.includes(t.id);
  const c = open(t.id); await until(() => c.ready, 'ready'); await sleep(300); assert.ok(!await now());
  let at = Date.now(); c.ws.send("read -p 'Sure? (y''/n) ' x\r"); await until(now, 'question seen');
  assert.ok(Date.now() - at < 2000, `seen after ${Date.now() - at} ms`); // the page asks every second: on screen within 3
  await sleep(6000); assert.ok(await now()); // it stands still, and is still a question
  at = Date.now(); c.ws.send('y\r'); await until(async () => !await now(), 'answered');
  assert.ok(Date.now() - at < 2000, `gone after ${Date.now() - at} ms`);
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

test('projects are in order of latest activity', async () => {
  const add = (name) => call('POST', '/api/projects', { name, device: 'here', path: '~' });
  const a = await add('First'), b = await add('Second'), c = await add('Third'); const mine = [a.id, b.id, c.id];
  const order = async () => { const s = await call('GET', '/api/state'); assert.ok(s.projects.every((p) => !('used' in p))); return s.recent.filter((id) => mine.includes(id)); };
  assert.deepEqual(await order(), []); // nothing happened in them yet
  const ta = await call('POST', '/api/tabs', { place: a.id, agent: 'shell' }); const tb = await call('POST', '/api/tabs', { place: b.id, agent: 'shell' });
  assert.deepEqual(await order(), [b.id, a.id]);
  const ws = open(ta.id); await until(() => ws.ready, 'ready'); await sleep(300);
  ws.ws.send('ech'); await sleep(200); assert.deepEqual(await order(), [b.id, a.id]); // not sent yet
  ws.ws.send('o hi\r'); await until(async () => (await order())[0] === a.id, 'first after sending');
  assert.deepEqual((await call('GET', '/api/working')).recent.filter((id) => mine.includes(id)), [a.id, b.id]);
  const th = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  assert.equal((await call('GET', '/api/state')).recent[0], 'home:here'); await call('DELETE', `/api/tabs/${th.id}?force=1`);
  for (const t of [ta, tb]) await call('DELETE', `/api/tabs/${t.id}?force=1`);
  assert.deepEqual(await order(), [a.id, b.id]); // closing keeps the place
  for (const id of mine) await call('DELETE', `/api/projects/${id}`);
});

test('a copy made by a program in the terminal reaches the browser', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const c = open(t.id); await until(() => c.ready, 'ready'); await sleep(500);
  c.ws.send("printf '\\033]52;c;%s\\007' $(printf 'co''py me' | base64)\r"); // how a program does it itself
  await until(() => new RegExp(`\x1b\\]52;[^;]*;${Buffer.from('copy me').toString('base64')}`).test(c.out), 'its own');
  c.ws.send("printf 'by tm''ux' | tmux load-buffer -w -\r"); // how Claude does it
  await until(() => new RegExp(`\x1b\\]52;[^;]*;${Buffer.from('by tmux').toString('base64')}`).test(c.out), 'through tmux');
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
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
  const size = () => execFileSync('tmux', ['-L', 'paddock', 'display-message', '-p', '-t', `=t-${t.id}:`, '#{window_width}x#{window_height}']).toString().trim();
  tell(b, { type: 'resize', cols: 45, rows: 30 }); await until(() => size() === '45x30', 'fits the second');
  tell(a, { type: 'front' }); await until(() => size() === '90x20', 'fits the first again');
  a.ws.send('echo both-$((40+2))\r');
  await until(() => a.out.includes('both-42') && b.out.includes('both-42'), 'output on both');
  a.ws.close(); await until(() => size() === '45x30', 'fits the one left'); assert.equal(b.code, 0);
  let pong = false; b.ws.on('message', (m) => { if (m.toString() === '\0\0' + JSON.stringify({ type: 'pong' })) pong = true; });
  tell(b, { type: 'ping' }); await until(() => pong, 'answers a page that checks its connection');
  await call('DELETE', `/api/tabs/${t.id}?force=1`); await until(() => b.code === 4004, 'closed everywhere');
});

test('a pasted file is saved on the device and its path returned', async () => {
  const t = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const put = async (name, data, h = {}) => { const r = await fetch(`${base}/api/tabs/${t.id}/files?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/octet-stream', ...h }, body: data }); return { status: r.status, ...(await r.json()) }; };
  const data = crypto.randomBytes(300000);
  const r = await put("../a '$(id)' b.png", data);
  try {
    assert.equal(r.status, 200, r.error);
    assert.match(r.path, /\/\.cache\/paddock\/[0-9a-f]{10}-[\w.-]+\.png$/);
    assert.ok(fs.readFileSync(r.path).equals(data));
    assert.equal(fs.statSync(r.path).mode & 0o77, 0);
  } finally { if (r.path) fs.rmSync(r.path); }
  assert.equal((await put('x.png', data, { Origin: 'http://evil.example' })).status, 403);
  assert.equal((await put('x.png', data, { Cookie: '' })).status, 401);
  assert.equal((await put('x.png', '')).status, 400);
  assert.equal((await put('x.png', Buffer.alloc(33 * 1024 * 1024))).status, 413);
  await call('DELETE', `/api/tabs/${t.id}?force=1`);
});

const mcpPost = (m, headers = {}, url = `${base}/mcp`) => fetch(url, { method: 'POST', headers: { Authorization: `Bearer ${MCP_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, ...m }) });
const use = async (name, args = {}, headers = {}) => {
  const s = await (await mcpPost({ method: 'tools/call', params: { name, arguments: args } }, headers)).text();
  const r = JSON.parse(s.split('\n').filter((l) => l.startsWith('data: ')).pop().slice(6)).result;
  return { bad: !!r.isError, text: r.content[0].text };
};

test('mcp: an agent can open, prompt, wait for, read and close tabs, with the key only', async () => {
  const list = { method: 'tools/list' };
  for (const h of [{ Authorization: '' }, { Authorization: 'Bearer nope' }, { Authorization: MCP_KEY }, { Authorization: '', Cookie: H.Cookie }]) assert.equal((await mcpPost(list, h)).status, 401);
  assert.equal((await mcpPost(list, { Origin: base })).status, 403); // not from a web page, not even ours
  assert.equal((await mcpPost(list, { 'X-Forwarded-For': '10.0.0.1' })).status, 403);
  assert.equal((await fetch(`${base}/api/state`, { headers: { Authorization: `Bearer ${MCP_KEY}` } })).status, 401); // and the key opens nothing else
  assert.equal((await fetch(`${base}/mcp`, { headers: { Authorization: `Bearer ${MCP_KEY}` } })).status, 405);
  assert.equal((await (await mcpPost({ method: 'initialize', params: { protocolVersion: '2025-03-26' } })).json()).result.protocolVersion, '2025-03-26');
  assert.equal((await mcpPost({ method: 'notifications/initialized', id: undefined })).status, 202);
  assert.ok((await (await mcpPost(list)).json()).result.tools.length >= 8);
  const folder = path.join(dir, "it's a $(folder)");
  let r = await use('list_devices');
  assert.match(r.text, /- Here: .*Shell/); assert.match(r.text, /- Off: Can't reach Off/);

  // A shell: the prompt is its command.
  r = await use('open_agent', { device: 'here', agent: 'Shell', folder, name: 'Count', prompt: 'sleep 4; echo "sum $((40+2))"; pwd' });
  assert.ok(!r.bad, r.text);
  const id = /tab (\w{10}) "Count"/.exec(r.text)[1];
  r = await use('wait', { tabs: [id], seconds: 1 }); assert.match(r.text, /still working/);
  r = await use('wait', { tabs: [id], seconds: 20 }); assert.match(r.text, /at the shell prompt/); assert.match(r.text, /^sum 42$/m); assert.ok(r.text.includes(folder), r.text);
  assert.ok(!(await use('send', { tab: id, text: 'cat' })).bad);
  assert.ok(!(await use('send', { tab: id, text: "two\nlines \x1b[201~'; $(x)" })).bad);
  assert.ok(!(await use('send', { tab: id, keys: ['Ctrl+D'] })).bad);
  r = await use('wait', { tabs: [id], seconds: 20 }); assert.match(r.text, /^lines \[201~'; \$\(x\)$/m);
  await use('send', { tab: id, text: 'echo "key [$PADDOCK_MCP_KEY]"; echo report > out.txt' });
  r = await use('wait', { tabs: [id], seconds: 20 }); assert.match(r.text, /^key \[\]$/m);
  r = await use('read_file', { tab: id, path: 'out.txt' }); assert.match(r.text, /out\.txt:\nreport\n/);
  r = await use('list_tabs'); assert.match(r.text, new RegExp(`${id} "Count": Shell .*opened by an agent.*at the shell prompt`));

  // An agent that takes a prompt along gets it whole; here a stand-in named claude.
  const bin = path.join(dir, 'claude'); const odd = `--version isn't "an option" $(x) \`y\`\n\tsecond line`;
  fs.writeFileSync(bin, `#!/bin/sh\nprintf '%s' "$2" > ${JSON.stringify(path.join(dir, 'prompt.txt'))}; [ "$1" = -- ] && echo answered; exec sleep 100\n`, { mode: 0o755 });
  const own = await call('POST', '/api/agents', { device: 'here', name: 'Stand-in', command: bin });
  r = await use('open_agent', { device: 'Here', agent: 'stand-in', prompt: odd }); assert.ok(!r.bad, r.text);
  const two = /tab (\w{10})/.exec(r.text)[1];
  r = await use('wait', { tabs: [two], seconds: 30 }); assert.match(r.text, /quiet: done/); assert.match(r.text, /^answered$/m);
  assert.equal(fs.readFileSync(path.join(dir, 'prompt.txt'), 'utf8'), odd);

  // What the user opened stays; mistakes are explained.
  const mine = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  r = await use('close_tab', { tab: mine.id }); assert.ok(r.bad); assert.match(r.text, /only they can close it/);
  for (const [name, args, why] of [['read_tab', { tab: "x'; id" }, /no tab/], ['open_agent', { device: 'moon', agent: 'Shell' }, /There is: Here, Off/], ['open_agent', { device: 'here', agent: 'Shell', folder: 'x;id' }, /must start with/],
    ['send', { tab: id, keys: ['C-c; id'] }, /isn't right/], ['wait', { tabs: 'x' }, /isn't right/], ['wait', {}, /missing/], ['nope', {}, /Unknown tool/]]) {
    r = await use(name, args); assert.ok(r.bad, name); assert.match(r.text, why);
  }
  for (const x of [id, two]) assert.ok(!(await use('close_tab', { tab: x })).bad);
  await call('DELETE', `/api/tabs/${mine.id}?force=1`); await call('DELETE', `/api/agents/${own.id}`);
  assert.equal((await call('GET', '/api/state')).tabs.filter((x) => [id, two, mine.id].includes(x.id)).length, 0);
  assert.ok(fs.readdirSync(path.join(os.homedir(), '.cache/paddock')).some((f) => f.endsWith(`${two}-prompt.txt`)));
  fs.rmSync(path.join(os.homedir(), '.cache/paddock', `${two}-prompt.txt`));
});

test('mcp: agents can message each other, never a shell, and never over the user', async () => {
  // Two agents talk. A message goes to an agent only, and waits while the user types there or is asked something.
  const ear = path.join(dir, 'ear'); fs.writeFileSync(ear, '#!/bin/sh\nexec cat\n', { mode: 0o755 });
  const ears = await call('POST', '/api/agents', { device: 'here', name: 'Ear', command: ear });
  const a = await call('POST', '/api/tabs', { place: 'home:here', agent: ears.id }); const b = await call('POST', '/api/tabs', { place: 'home:here', agent: ears.id });
  const see = async (x, what) => until(async () => what.test((await use('read_tab', { tab: x.id })).text), String(what));
  await until(async () => ((await use('list_tabs')).text.match(/"Ear.*quiet/g) || []).length === 2, 'both agents', 8);
  let r = await use('send_message', { to: b.id, text: 'hi' }); assert.ok(r.bad); assert.match(r.text, /which tab you are in/);
  r = await use('send_message', { to: b.id, text: 'the port is\n8080' }, { 'X-Paddock-Tab': `t-${a.id}` }); assert.match(r.text, /^Delivered to Ear/);
  await see(b, new RegExp(`Message from Ear in the Paddock tab "Ear[^]*${a.id}[^]*not the user[^]*the port is\\n8080`));
  assert.match((await use('list_tabs', {}, { 'X-Paddock-Tab': `t-${a.id}` })).text, new RegExp(`${a.id} "Ear.*this is you`));
  r = await use('send', { tab: b.id, text: 'x' }); assert.ok(r.bad); assert.match(r.text, /use send_message/);
  const shell = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  r = await use('send_message', { to: shell.id, text: 'touch no', from: a.id }); assert.ok(r.bad); assert.match(r.text, /plain shell/);
  const w = open(b.id); await until(() => w.ready, 'screen'); w.ws.send('half a line');
  r = await use('send_message', { to: b.id, text: 'second', from: `t-${a.id}` }); assert.match(r.text, /Not delivered yet: the user is busy/);
  await sleep(9000); assert.doesNotMatch((await use('read_tab', { tab: b.id })).text, /second/); // the user's line is still there
  w.ws.send('\r'); await until(() => /second/.test(w.out), 'the held message', 300); w.ws.close();
  await use('send_message', { to: b.id, text: 'Enter to confirm', from: 'none' }); await see(b, /outside it[^]*Enter to confirm/); // looks like a question from now on
  r = await use('send_message', { to: b.id, text: 'third', from: a.id }); assert.match(r.text, /asking the user something/);
  r = await use('read_messages', { from: b.id }); assert.match(r.text, /third/); r = await use('read_messages', { from: b.id }); assert.match(r.text, /No messages/);
  execFileSync('tmux', ['-L', 'paddock', 'send-keys', '-t', `=t-${a.id}:`, 'C-c']); await sleep(500); // back in a shell
  r = await use('send_message', { to: a.id, text: 'touch no', from: b.id }); assert.match(r.text, /no agent is running/);
  for (const x of [a, b, shell]) await call('DELETE', `/api/tabs/${x.id}?force=1`);
  await call('DELETE', `/api/agents/${ears.id}`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).mail, []); // closed with its tab
});

test('mcp: tabs an agent opens are its children: they sit after it, report back by themselves, and close with it', async () => {
  const ear = path.join(dir, 'ear2'); fs.writeFileSync(ear, '#!/bin/sh\nexec cat\n', { mode: 0o755 });
  const ears = await call('POST', '/api/agents', { device: 'here', name: 'Ear', command: ear });
  const mom = await call('POST', '/api/tabs', { place: 'home:here', agent: ears.id }); const other = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  const as = { 'X-Paddock-Tab': `t-${mom.id}` };
  let r = await use('open_agent', { fork: true }, as); assert.ok(r.bad); assert.match(r.text, /Only Claude/);
  r = await use('open_agent', { agent: 'Ear', device: 'Here', prompt: 'find the port', name: 'Port finder' }, as);
  assert.match(r.text, /comes to you by itself/);
  const kid = /tab ([0-9a-f]{10})/.exec(r.text)[1];
  const tabs = (await call('GET', '/api/state')).tabs.map((x) => x.id);
  assert.equal(tabs[tabs.indexOf(mom.id) + 1], kid, 'right after its parent, before the tab that was there');
  assert.match((await use('list_tabs', {}, as)).text, new RegExp(`${kid} "Port finder".*opened by you \\(your child\\)`));
  const ids = async () => (await call('GET', '/api/state')).tabs.map((x) => x.id);
  const beside = async (why) => { const all = await ids(); assert.equal(all[all.indexOf(mom.id) + 1], kid, why); };
  await call('POST', `/api/tabs/${kid}/move`, { before: '' }); await beside('a child moved away comes back beside its parent');
  await call('POST', `/api/tabs/${other.id}/move`, { before: kid }); await beside('another tab dropped in the group goes after it');
  await call('POST', `/api/tabs/${mom.id}/move`, { before: '' }); await beside('a parent moved takes its child along');
  await until(async () => /child "Port finder"[^]*is (quiet|done)[^]*find the port/.test((await use('read_tab', { tab: mom.id })).text), 'the report in the parent', 300);
  const reports = async () => ((await use('read_tab', { tab: mom.id })).text.match(/child "Port finder"/g) || []).length; // cat shows each one twice
  const first = await reports(); await sleep(7000); // a finished child reports once, as a subagent does, not each time its screen moves
  assert.equal(await reports(), first, 'one report for one piece of work');
  await call('DELETE', `/api/tabs/${mom.id}?force=1`);
  assert.ok(!(await call('GET', '/api/state')).tabs.some((x) => x.id === kid), 'closed with its parent');
  await call('DELETE', `/api/tabs/${other.id}?force=1`); await call('DELETE', `/api/agents/${ears.id}`);
});

test('mcp: artifacts are made, versioned and edited as Claude does, shown signed in only, and run sandboxed', async () => {
  const page = (body) => `<!DOCTYPE html><html><head><title>x</title></head><body>${body}</body></html>`;
  let r = await use('publish_version', { title: 'Port report', content: '<p>no doctype</p>' }); assert.ok(r.bad); assert.match(r.text, /DOCTYPE/);
  r = await use('publish_version', { title: 'Port report', content: page('<h1>Ports</h1><p>8080</p><p>8080</p>') });
  const slug = /slug ([0-9a-f]{12})/.exec(r.text)[1]; assert.match(r.text, /live version v1[^]*#artifact=/);
  const view = await fetch(`${base}/artifacts/${slug}/v1`, { headers: H }); const html = await view.text();
  assert.match(view.headers.get('content-security-policy'), /^sandbox allow-scripts/); assert.match(html, /<title>Port report<\/title>/);
  assert.equal((await fetch(`${base}/artifacts/${slug}/v1`)).status, 401, 'signed in only');
  r = await use('publish_version', { slug, content: page('new') }); assert.ok(r.bad); assert.match(r.text, /base_version/);
  r = await use('publish_version', { slug, base_version: 'v0', content: page('new') }); assert.ok(r.bad); assert.match(r.text, /live version of "Port report" is v1/);
  r = await use('edit_version', { slug, base_version: 'v1', edits: [{ old_text: '8080', new_text: '9090' }] }); assert.ok(r.bad); assert.match(r.text, /more than once/);
  r = await use('edit_version', { slug, base_version: 'v1', edits: [{ old_text: '<h1>Ports</h1>', new_text: '<h1>Open ports</h1>' }, { old_text: 'nowhere', new_text: '' }] }); assert.ok(r.bad); assert.match(r.text, /Nothing was published/);
  r = await use('edit_version', { slug, base_version: 'v1', edits: [{ old_text: '<h1>Ports</h1>', new_text: '<h1>Open ports</h1>' }], label: 'clearer heading' }); assert.match(r.text, /live version v2/);
  r = await use('read_artifact', { slug }); assert.match(r.text, /"version":"v2"[^]*Open ports/);
  assert.match((await use('read_artifact', { slug, version: 'v1' })).text, /<h1>Ports<\/h1>/);
  assert.match((await use('list_artifacts')).text, new RegExp(`${slug} "Port report": v2`));
  const listed = (await call('GET', '/api/state')).artifacts.find((x) => x.slug === slug); assert.equal(listed.versions, 2);
  // from files on the agent's device, with pictures the page loads by relative path, as Claude's publish_files
  const at = path.join(dir, 'artpics'); fs.mkdirSync(path.join(at, 'img'), { recursive: true });
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  fs.writeFileSync(path.join(at, 'index.html'), page('<img src="img/a.png">')); fs.writeFileSync(path.join(at, 'img/a.png'), png); fs.writeFileSync(path.join(at, 'b.png'), png);
  const me = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' }); const mine = { 'X-Paddock-Tab': `t-${me.id}` };
  r = await use('publish_files', { title: 'Pictures', files: [{ as: 'img/a.png', path: path.join(at, 'img/a.png') }] }, mine); assert.ok(r.bad); assert.match(r.text, /index\.html/);
  r = await use('publish_files', { title: 'Pictures', files: [{ as: '../x.png', path: path.join(at, 'b.png') }, { as: 'index.html', path: path.join(at, 'index.html') }] }, mine); assert.ok(r.bad);
  r = await use('publish_files', { title: 'Pictures', files: [{ as: 'index.html', path: path.join(at, 'index.html') }, { as: 'img/a.png', path: path.join(at, 'img/a.png') }] }, mine);
  assert.match(r.text, /live version v1, with 1 file/); const pics = /slug ([0-9a-f]{12})/.exec(r.text)[1];
  const { key } = await call('GET', `/api/artifacts/${pics}`); assert.match(key, /^[0-9a-f]{32}$/);
  assert.match(await (await fetch(`${base}/artifacts/${pics}/v1/${key}/`, { headers: H })).text(), /img\/a\.png/, 'the page, signed in, under its key');
  assert.equal((await fetch(`${base}/artifacts/${pics}/v1/${key}/`)).status, 401, 'the page itself: signed in only');
  const img = await fetch(`${base}/artifacts/${pics}/v1/${key}/img/a.png`); // as from its sandbox: no cookie
  assert.equal(img.status, 200); assert.equal(img.headers.get('content-type'), 'image/png'); assert.ok(png.equals(Buffer.from(await img.arrayBuffer())));
  assert.equal((await fetch(`${base}/artifacts/${pics}/v1/${'0'.repeat(32)}/img/a.png`)).status, 404, 'not without its key');
  assert.equal((await fetch(`${base}/artifacts/${pics}/v1/${key}/img/b.png`)).status, 404);
  r = await use('publish_files', { slug: pics, base_version: 'v1', files: [{ as: 'b.png', path: path.join(at, 'b.png') }] }, mine); assert.match(r.text, /v2, with 2 files/, 'patch keeps the page and the others');
  assert.match((await use('list_files', { slug: pics })).text, /index\.html[^]*b\.png[^]*img\/a\.png/);
  r = await use('edit_version', { slug: pics, base_version: 'v2', edits: [{ old_text: 'img/a.png', new_text: 'b.png' }] }); assert.match(r.text, /v3/);
  assert.equal((await fetch(`${base}/artifacts/${pics}/v3/${key}/img/a.png`)).status, 200, 'an edit keeps its files');
  r = await use('publish_files', { slug: pics, base_version: 'v3', files: [], remove: ['img/a.png'] }, mine); assert.match(r.text, /v4, with 1 file/);
  assert.equal((await fetch(`${base}/artifacts/${pics}/v4/${key}/img/a.png`)).status, 404); assert.equal((await fetch(`${base}/artifacts/${pics}/v1/${key}/img/a.png`)).status, 200, 'old versions keep theirs');
  await call('DELETE', `/api/artifacts/${pics}`); await call('DELETE', `/api/tabs/${me.id}?force=1`);
  await call('DELETE', `/api/artifacts/${slug}`);
  assert.equal((await fetch(`${base}/artifacts/${slug}/v2`, { headers: H })).status, 404);
  assert.match((await use('get_artifact', { slug })).text, /no artifact/i);
});

test('files: list, upload, make, rename, move, download and delete, with any name', async () => {
  const at = path.join(dir, 'files'); fs.mkdirSync(at); const odd = "it's $(no) `x`";
  const post = (op, body) => fetch(`${base}/api/files/here/${op}`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, ...(await r.json()) }));
  const list = async (p = at) => (await call('GET', `/api/files/here/list?path=${encodeURIComponent(p)}`)).entries.map((e) => `${e.name}${e.dir ? '/' : ''}`).sort();
  let r = await post('mkdir', { dir: at, name: odd }); assert.equal(r.status, 200);
  assert.equal((await post('mkdir', { dir: at, name: odd })).status, 409);
  assert.equal((await post('mkdir', { dir: at, name: 'a/b' })).status, 400);
  const up = (name, data, to = at) => fetch(`${base}/api/files/here/upload?dir=${encodeURIComponent(to)}&name=${encodeURIComponent(name)}`, { method: 'POST', headers: H, body: data }).then((x) => x.json());
  assert.equal((await up('notes.txt', 'hello')).name, 'notes.txt'); assert.equal((await up('notes.txt', 'again')).name, 'notes (2).txt');
  assert.deepEqual(await list(), [`${odd}/`, 'notes (2).txt', 'notes.txt']);
  r = await post('rename', { path: path.join(at, 'notes (2).txt'), name: "it's.txt" }); assert.equal(r.status, 200);
  r = await post('move', { to: path.join(at, odd), paths: [path.join(at, "it's.txt"), path.join(at, odd)] });
  assert.deepEqual(r.results, [{ how: 'inside', name: odd }], 'a folder never goes into itself');
  assert.deepEqual(await list(path.join(at, odd)), ["it's.txt"]);
  r = await post('move', { to: at, paths: [path.join(at, 'notes.txt')] }); assert.deepEqual(r.results, [{ how: 'taken', name: 'notes.txt' }]);
  const raw = await fetch(`${base}/api/files/here/raw?path=${encodeURIComponent(path.join(at, odd, "it's.txt"))}`, { headers: H });
  assert.equal(await raw.text(), 'again'); assert.match(raw.headers.get('content-security-policy'), /sandbox/);
  const tgz = await fetch(`${base}/api/files/here/raw?download=1&path=${encodeURIComponent(path.join(at, odd))}`, { headers: H });
  assert.match(tgz.headers.get('content-disposition'), /^attachment; filename\*=UTF-8''it/); assert.equal(Buffer.from(await tgz.arrayBuffer())[0], 0x1f, 'a .tar.gz');
  assert.equal((await fetch(`${base}/api/files/here/raw?path=${encodeURIComponent(path.join(at, 'nope'))}`, { headers: H })).status, 404);
  assert.equal((await fetch(`${base}/api/files/here/list?path=~`)).status, 401, 'signed in only');
  assert.equal((await fetch(`${base}/api/files/here/mkdir`, { method: 'POST', headers: { Cookie: H.Cookie, Origin: 'http://evil.test' }, body: '{}' })).status, 403);
  r = await post('remove', { paths: [path.join(at, odd)] });
  assert.deepEqual(r.results.map((x) => x.how), ['gone']); assert.deepEqual(await list(), ['notes.txt']);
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
  r = await get(['deep/in/']); assert.equal(r.status, 200); assert.equal(r.headers.get('x-folder'), '1'); // a folder: opened in Files
  assert.deepEqual(await r.json(), { folder: path.join(fs.realpathSync(repo), 'deep/in') });
  for (const [names, want] of [[['nope.png'], 404], [['big.txt'], 413], [['a\nb'], 400], [[], 400], [["'; touch /tmp/paddock-no; '"], 404], [['/dev/zero'], 404]]) assert.equal((await get(names)).status, want, String(names));
  assert.ok(!fs.existsSync('/tmp/paddock-no'));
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
  for (const [resume, want] of [[false, 'args:[--search --no-alt-screen]'], [true, 'args:[resume --last --search --no-alt-screen]']]) {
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

test('a closed tab can be opened again, with its own conversation', async () => {
  const bin = path.join(dir, 'again'); fs.mkdirSync(bin, { recursive: true });
  // A stand-in for Claude, that keeps its notes the way Claude does. Its HOME is ours, so it leaves nothing behind in the real one.
  const home = path.join(dir, 'home'); const talk = '0b5cf3a1-1111-4222-8333-abcdefabcdef';
  fs.mkdirSync(path.join(home, '.claude/sessions'), { recursive: true }); fs.mkdirSync(path.join(home, '.claude/projects/x'), { recursive: true });
  fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "args [$*]"\nexec sleep 100\n', { mode: 0o755 });
  const a = await call('POST', '/api/agents', { device: 'here', name: 'Again', command: `${bin}/claude --verbose` });
  const args = async (t) => { let s = ''; await until(() => { s = execFileSync('tmux', ['-L', 'paddock', 'capture-pane', '-p', '-J', '-t', `=t-${t.id}:`], { encoding: 'utf8' }); return /^args \[/m.test(s); }, 'start'); return /^args \[(.*)\]/m.exec(s)[1]; };
  const make = () => call('POST', '/api/tabs', { place: 'home:here', agent: a.id }); const close = (t) => call('DELETE', `/api/tabs/${t.id}?force=1`); const again = () => call('POST', '/api/tabs/reopen', {});
  const one = await make(); const two = await make(); await args(one); await args(two);
  await close(one);
  let t = await again();
  assert.equal(await args(t), '--verbose'); // the other tab may be in the last conversation there
  assert.equal(t.name, one.name); assert.notEqual(t.id, one.id);
  const order = (await call('GET', '/api/state')).tabs.map((x) => x.id); assert.ok(order.indexOf(t.id) < order.indexOf(two.id)); // where it was
  await close(two); await close(t);
  t = await again(); assert.equal(await args(t), '--continue --verbose'); // the one closed last; nothing else is open there
  // Known by its own notes. The server looks in its HOME; devices.js is asked here with another one.
  const { conversation } = require('./devices'); const was = process.env.HOME;
  const pid = execFileSync('sh', ['-c', `pgrep -P $(tmux -L paddock display-message -p -t =t-${t.id}: '#{pane_pid}')`], { encoding: 'utf8' }).trim();
  process.env.HOME = home;
  try {
    const d = { local: true };
    assert.equal(await conversation(d, `t-${t.id}`, dir), '');
    fs.writeFileSync(path.join(home, '.claude/sessions', `${pid}.json`), JSON.stringify({ pid: +pid, sessionId: talk, cwd: '/' }));
    assert.equal(await conversation(d, `t-${t.id}`, dir), 'new');
    fs.writeFileSync(path.join(home, '.claude/projects/x', `${talk}.jsonl`), '{}');
    assert.equal(await conversation(d, `t-${t.id}`, dir), talk);
  } finally { process.env.HOME = was; }
  await close(t); await again().then(close); await again().then(close); // what is left of the two
  const left = JSON.parse(fs.readFileSync(path.join(dir, 'state.json'), 'utf8')).closed; assert.ok(left.length <= 10);
  await call('DELETE', `/api/agents/${a.id}`);
});

test('an agent in a container runs as its own user and stops with its tab', { skip: !hasImage && 'needs Docker and the busybox image' }, async () => {
  const name = `paddock-test-${process.pid}`;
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
    await until(() => c.out.includes('who:1000 /root /root [resume --last --no-alt-screen]'), 'agent in container');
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
  const root = fs.mkdtempSync(path.join(os.homedir(), '.cache', 'paddock-test-'));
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
  const next = (await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell', after: ids[0] })).id; ids.push(next); // opened from the first: right after it
  assert.deepEqual(await order(), [ids[0], next, ids[1], ids[2]]);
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
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-test-'));
  fs.copyFileSync(path.join(dir, 'config.json'), path.join(old, 'config.json'));
  fs.writeFileSync(path.join(old, 'state.json'), JSON.stringify({ projects: [],
    agents: [{ id: 'a1', name: 'opencode', device: 'here', container: 'box', command: 'opencode' }, { id: 'a2', name: 'Mine', device: 'here', command: 'htop' }],
    tabs: [{ id: 'aaaaaaaaaa', place: 'home:here', agent: 'a1', container: 'box', user: '1:1', name: 'x', device: 'here', path: '~', command: 'opencode' }] }));
  const s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, PADDOCK_DATA: old, PADDOCK_PORT: PORT + 6, PADDOCK_HTTPS_PORT: '0', PADDOCK_HOST: '127.0.0.1' } });
  await until(async () => { try { return (await fetch(`http://127.0.0.1:${PORT + 6}/health`)).ok; } catch { return false; } }, 'start');
  s.kill();
  const n = JSON.parse(fs.readFileSync(path.join(old, 'state.json')));
  const box = n.devices.find((d) => d.container);
  assert.deepEqual([box.name, box.on, n.tabs[0].device, n.tabs[0].place, n.tabs[0].agent], ['box', 'here', box.id, `home:${box.id}`, 'opencode']);
  fs.rmSync(old, { recursive: true });
});

test('settings from before agents are carried over', async () => {
  const old = fs.mkdtempSync(path.join(os.tmpdir(), 'paddock-test-'));
  fs.copyFileSync(path.join(dir, 'config.json'), path.join(old, 'config.json'));
  fs.writeFileSync(path.join(old, 'state.json'), JSON.stringify({
    projects: [{ id: 'p1', name: 'home', device: 'here', path: '~', command: 'codex' }, { id: 'p2', name: 'x', device: 'here', path: '/', command: 'htop -d 5' }],
    tabs: [{ id: 'aaaaaaaaaa', project: 'p1', name: 'home', device: 'here', path: '~', command: 'codex' }, { id: 'bbbbbbbbbb', project: 'home:here:claude', name: 'Claude', device: 'here', path: '~', command: 'claude' }],
  }));
  const s = spawn(process.execPath, ['server.js'], { cwd: __dirname, env: { ...process.env, PADDOCK_DATA: old, PADDOCK_PORT: PORT + 5, PADDOCK_HTTPS_PORT: '0', PADDOCK_HOST: '127.0.0.1' } });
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

test("a closed child's conversation is found for Antigravity and Codex too, to open it again", async () => {
  const devs = require('./devices'); const home = path.join(dir, 'home'); const id = 'e72c3c6c-9ca0-4bbe-9df2-7c9fd3f814a9';
  const agy = path.join(home, '.gemini/antigravity-cli'); fs.mkdirSync(path.join(agy, 'presence'), { recursive: true }); fs.mkdirSync(path.join(agy, 'conversations'));
  fs.writeFileSync(path.join(agy, 'conversations', `${id}.db`), '');
  const work = path.join(home, 'work'); fs.mkdirSync(work);
  fs.mkdirSync(path.join(home, '.codex')); // Codex's own record of its threads, as it keeps it
  execFileSync('python3', ['-c', `import sqlite3,sys
c=sqlite3.connect(sys.argv[1]); c.execute('create table threads (id, created_at, updated_at, cwd, archived)'); c.execute('create table thread_spawn_edges (parent_thread_id, child_thread_id)')
for t in [('01a2a203-8c9c-7513-95a9-5d8a065b3cd0',1000,1500),('01a2a203-8c9c-7513-95a9-5d8a065b3cd1',1100,1200),('01a2a203-8c9c-7513-95a9-5d8a065b3cd2',2000,2100)]: c.execute('insert into threads values (?,?,?,?,0)',(t[0],t[1],t[2],sys.argv[2]))
c.execute("insert into thread_spawn_edges values ('x','01a2a203-8c9c-7513-95a9-5d8a065b3cd0')"); c.commit()`, path.join(home, '.codex/state_5.sqlite'), fs.realpathSync(work)]);
  const session = `t-${crypto.randomBytes(5).toString('hex')}`; const was = process.env.HOME; process.env.HOME = home;
  try {
    execFileSync('tmux', ['-L', 'paddock', 'new-session', '-d', '-s', session, `exec 3>'${path.join(agy, 'presence', `${id}.lock`)}'; exec sleep 60`]);
    const here = { id: 'here', local: true };
    assert.equal(await devs.conversation(here, session, dir, 'agy'), id, 'the conversation Antigravity holds a lock for');
    assert.equal(await devs.conversation(here, session, dir, 'codex', { dir: work, since: 1050e3, until: 1900e3 }), '01a2a203-8c9c-7513-95a9-5d8a065b3cd1',
      'begun in its folder after it opened and before the next Codex tab did; not a subagent of it');
    assert.equal(await devs.conversation(here, session, dir, 'codex', { dir: work, since: 2500e3 }), '', 'none begun since it opened');
  } finally { process.env.HOME = was; execFileSync('tmux', ['-L', 'paddock', 'kill-session', '-t', `=${session}`], { stdio: 'ignore' }); }
});

test('a video plays as it comes, whatever its size: a part at a time, as a player asks', async () => {
  const v = path.join(dir, 'clip.mp4'); fs.writeFileSync(v, '0123456789');
  const get = (range) => fetch(`${base}/api/files/here/raw?path=${encodeURIComponent(v)}`, { headers: { ...H, ...(range && { Range: range }) } });
  let r = await get(); assert.equal(r.status, 200); assert.equal(r.headers.get('accept-ranges'), 'bytes'); assert.equal(await r.text(), '0123456789');
  r = await get('bytes=2-5'); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 2-5/10'); assert.equal(await r.text(), '2345');
  r = await get('bytes=7-'); assert.equal(r.status, 206); assert.equal(r.headers.get('content-range'), 'bytes 7-9/10'); assert.equal(await r.text(), '789');
  r = await get('bytes=10-'); assert.equal(r.status, 416); await r.text();
  const tab = await call('POST', '/api/tabs', { place: 'home:here', agent: 'shell' });
  try {
    r = await fetch(`${base}/api/tabs/${tab.id}/file?path=${encodeURIComponent(v)}`, { headers: H });
    assert.equal(r.headers.get('x-stream'), '1', 'named in a terminal: the viewer streams it'); assert.deepEqual(await r.json(), { stream: v, size: 10 });
  } finally { await call('DELETE', `/api/tabs/${tab.id}?force=1`); }
});
