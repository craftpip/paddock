// Who may use Paddock. Two ways to sign in, and a machine can offer either or both:
// - a password, kept in password.json as a scrypt hash (set it with ./install.sh password)
// - Knock, a separate service that sends one-time codes: "knock": {"url", "key"} in config.json
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const net = require('net');

const COOKIE = 'paddock_session';
const MAX_AGE = 30 * 86400; // signed out after this long without use
const MIN_PASSWORD = 10;
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KNOCK_YES = 20_000; // how long a yes from Knock is remembered
const local = new net.BlockList();
for (const [ip, bits] of [['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16], ['127.0.0.0', 8]]) local.addSubnet(ip, bits);

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const scrypt = (password, salt) => new Promise((ok, no) => crypto.scrypt(password.normalize('NFKC'), Buffer.from(salt, 'hex'), 32, SCRYPT, (e, k) => (e ? no(e) : ok(k))));
const address = (req) => (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
function write(file, data) {
  fs.writeFileSync(file + '.tmp', JSON.stringify(data, null, 1), { mode: 0o600 });
  fs.renameSync(file + '.tmp', file);
}
class SignInError extends Error { constructor(status, message) { super(message); this.status = status; } }

async function setPassword(dir, password) {
  if (password.length < MIN_PASSWORD) throw new Error(`Use at least ${MIN_PASSWORD} characters.`);
  const salt = crypto.randomBytes(16).toString('hex');
  write(path.join(dir, 'password.json'), { salt, hash: (await scrypt(password, salt)).toString('hex') });
}

function auth(dir, knock) {
  const passwordFile = path.join(dir, 'password.json');
  const sessionFile = path.join(dir, 'sessions.json');
  const readPassword = () => { try { const p = JSON.parse(fs.readFileSync(passwordFile, 'utf8')); return p.salt && p.hash ? p : null; } catch { return null; } };
  let sessions = {}; // hash of the cookie -> { seen, password: which password it was made with }
  try { sessions = JSON.parse(fs.readFileSync(sessionFile, 'utf8')); } catch { /* none yet */ }
  const now = () => Date.now() / 1000;

  // ---------- password
  const cookie = (req) => (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{43})(?:;|$)`))?.[1];
  function byPassword(req) {
    const token = cookie(req); const key = token && sha(token);
    const s = key && Object.hasOwn(sessions, key) && sessions[key];
    if (!s || now() - s.seen > MAX_AGE) return false;
    const p = readPassword();
    if (!p || s.password !== sha(p.hash)) return false; // a new password signs everyone out
    if (now() - s.seen > 3600) { s.seen = now(); write(sessionFile, sessions); }
    return true;
  }
  // Wrong passwords: at most 10 per address and 50 in all, per 15 minutes.
  let misses = [];
  async function password(req, given) {
    const p = readPassword();
    if (!p) throw new SignInError(404, 'No password is set on this machine.');
    misses = misses.filter((m) => Date.now() - m.at < 900_000);
    const from = address(req);
    if (misses.length >= 50 || misses.filter((m) => m.from === from).length >= 10) throw new SignInError(429, 'Too many tries. Wait 15 minutes.');
    const miss = { at: Date.now(), from }; misses.push(miss); // counted before the slow check, so parallel tries count too
    const right = typeof given === 'string' && given.length <= 1000 && crypto.timingSafeEqual(await scrypt(given, p.salt), Buffer.from(p.hash, 'hex'));
    if (!right) throw new SignInError(401, 'Wrong password.');
    misses = misses.filter((m) => m !== miss);
    const token = crypto.randomBytes(32).toString('base64url');
    sessions = Object.fromEntries(Object.entries(sessions).filter(([, s]) => now() - s.seen <= MAX_AGE));
    sessions[sha(token)] = { seen: now(), password: sha(p.hash) };
    write(sessionFile, sessions);
    return `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Strict`;
  }

  // ---------- Knock
  const others = (req) => (req.headers.cookie || '').split(/;\s*/).filter((c) => c && !c.startsWith(`${COOKIE}=`)).join('; ');
  const ask = (call, options = {}) => fetch(knock.url.replace(/\/$/, '') + call, {
    ...options, redirect: 'manual', signal: AbortSignal.timeout(options.wait || 8000), headers: { Authorization: `Bearer ${knock.key}`, 'Content-Type': 'application/json', ...options.headers },
  });
  const yes = new Map(); // hash of cookies and address -> when that was confirmed
  async function byKnock(req) {
    const cookies = knock && others(req);
    if (!cookies) return false;
    const key = sha(`${address(req)}\n${cookies}`);
    if (Date.now() - (yes.get(key) || 0) < KNOCK_YES) return true;
    yes.delete(key);
    let r; let who;
    try { r = await ask('/check', { headers: { Cookie: cookies, 'X-Forwarded-For': address(req) } }); who = await r.json(); } catch { return null; }
    if (r.status === 401) return false;
    if (r.status !== 200) { console.error(`Knock answered ${r.status}`); return null; }
    if (who?.by !== 'code') return false; // Knock can also trust other sign-ins; a terminal on every device wants a code, and signing out must work
    if (yes.size > 500) yes.clear();
    yes.set(key, Date.now());
    return true;
  }
  async function post(call, body, headers) {
    if (!knock) throw new SignInError(404, 'Knock is not set up on this machine.');
    let r; let data;
    try { r = await ask(call, { method: 'POST', body: JSON.stringify(body), headers, wait: 60000 }); data = await r.json(); } catch { throw new SignInError(502, "Knock can't be reached."); }
    if (r.status === 403) { console.error('Knock refused the key in config.json'); throw new SignInError(502, "Knock doesn't know this Paddock."); }
    if (!r.ok) throw new SignInError(r.status, String(data.error || 'Knock had a problem.'));
    return data;
  }
  // Knock's own login, in a frame over this page: where it is and from which addresses it may open. Asked at most twice a minute.
  let framed = { until: 0, at: null };
  async function frame() {
    if (!knock) return null;
    if (Date.now() > framed.until) {
      let at = null;
      try {
        const r = await ask('/info', { wait: 3000 }); const info = r.ok && await r.json();
        if (info?.frame && /^https?:\/\/[\w.:[\]-]+$/.test(info.frame.url)) at = { app: info.app, ...info.frame }; // the address goes in a header
      } catch { /* then the page asks for the code itself */ }
      framed = { until: Date.now() + 30_000, at };
    }
    return framed.at;
  }
  const browser = (req) => ({ agent: String(req.headers['user-agent'] || '').slice(0, 300), address: address(req) });

  return {
    /** Home network or VPN only, and never through a reverse proxy. */
    reachable(req) {
      const ip = address(req);
      const ok = ip === '::1' || (net.isIPv4(ip) && local.check(ip));
      return ok && !req.headers['x-forwarded-for'] && !req.headers['x-real-ip'];
    },
    /** Another website must not be able to open a terminal with the user's cookie. */
    sameOrigin(req) {
      try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
    },
    /** true, false, or null when Knock can't say right now. Only true lets anyone in. */
    async signedIn(req) { return byPassword(req) || byKnock(req); },
    ways: () => ({ password: !!readPassword(), knock: !!knock }),
    frame,
    password,
    async sendCode(req) { const { request, channel, seconds } = await post('/send', browser(req)); return { request, channel, seconds }; },
    async verifyCode(req, { request, code, grant }) {
      const r = await post('/verify', grant ? { grant: String(grant).slice(0, 100) } : { request: String(request || '').slice(0, 100), code: String(code || '').slice(0, 20), ...browser(req) });
      if (!/^[\w-]{1,40}$/.test(r.cookie) || !/^[\w-]{20,200}$/.test(r.token)) throw new SignInError(502, 'Knock had a problem.');
      return `${r.cookie}=${r.token}; Path=/; Max-Age=${Number(r.max_age) || MAX_AGE}; HttpOnly; SameSite=Strict`;
    },
    async signOut(req) {
      const token = cookie(req);
      if (token && Object.hasOwn(sessions, sha(token))) { delete sessions[sha(token)]; write(sessionFile, sessions); }
      yes.clear();
      if (knock && others(req)) await post('/signout', {}, { Cookie: others(req) }).catch((e) => { if (e.status !== 401) throw e; });
    },
  };
}
module.exports = { auth, setPassword, SignInError };
