const $ = (id) => document.getElementById(id);
const START = 'Your terminals keep running while you are away.';
let ways = {}; let request = ''; let busy = false; let ends = 0; let sentAt = 0; let bot = ''; let framed = false;
$('host').textContent = location.hostname;

async function post(call, body = {}) {
  let r;
  try { r = await fetch(`/api/signin/${call}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error("Paddock can't be reached."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
/** One thing at a time; a problem is shown below. */
async function attempt(work) {
  if (busy) return;
  busy = true; $('error').textContent = '';
  try { await work(); } catch (e) { $('error').textContent = e.message; }
  busy = false;
}

/** 'start', 'code' (one was sent) or 'spare' */
function step(name) {
  const start = name === 'start';
  $('title').textContent = name === 'code' ? 'Type your code' : 'Sign in to Paddock';
  $('lead').textContent = start ? START : name === 'spare' ? 'Eight digits, made on the machine Knock runs on.' : '';
  $('passwordForm').hidden = !start || !ways.password;
  $('send').hidden = !start || !ways.knock || ways.password;
  $('useCode').hidden = !start || !(ways.knock && ways.password);
  $('codeForm').hidden = $('again').hidden = name !== 'code';
  $('spareForm').hidden = name !== 'spare'; $('useSpare').hidden = !start || !ways.knock || framed; $('back').hidden = start;
  $('bar').hidden = !start; // the cursor is now where the code goes
  ends = name === 'code' ? ends : 0; $('error').textContent = '';
  if (name === 'code') { $('code').value = ''; drawCode(); tick(); }
  (name === 'code' ? $('code') : name === 'spare' ? $('spare') : ways.password ? $('password') : $('send')).focus({ preventScroll: true });
}
function drawCode(look = '') {
  const typed = $('code').value;
  [...$('six').querySelectorAll('span')].forEach((s, i) => { s.textContent = typed[i] || ''; s.className = i === typed.length ? 'next' : ''; });
  $('six').className = `six ${look}`;
}
function tick() {
  if (!ends) return;
  const left = Math.max(0, Math.round((ends - Date.now()) / 1000));
  $('lead').textContent = left ? `${bot} sent it to you. It works for ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}.` : 'That code has expired.';
  const wait = Math.ceil((sentAt + 20000 - Date.now()) / 1000); // Knock sends one per 20 seconds
  $('again').disabled = wait > 0; $('again').textContent = wait > 0 ? `Send a new code in ${wait}s` : 'Send a new code';
}
setInterval(tick, 500);

const send = (button) => attempt(async () => {
  const was = button.textContent; button.disabled = true; button.textContent = 'Sending…';
  try {
    const r = await post('send');
    request = r.request; bot = r.channel; sentAt = Date.now(); ends = sentAt + r.seconds * 1000;
    step('code');
  } finally { button.disabled = false; if (button !== $('again') || !ends) button.textContent = was; tick(); }
});
$('send').onclick = () => framed || send($('send')); $('useCode').onclick = () => framed || send($('useCode')); $('again').onclick = () => send($('again'));
$('useSpare').onclick = () => step('spare'); $('back').onclick = () => step('start');

$('passwordForm').onsubmit = (e) => { e.preventDefault(); attempt(async () => { try { await post('password', { password: $('password').value }); location.reload(); } catch (x) { $('password').select(); throw x; } }); };
$('spareForm').onsubmit = (e) => { e.preventDefault(); attempt(async () => { try { await post('verify', { code: $('spare').value }); location.reload(); } catch (x) { $('spare').select(); throw x; } }); };
$('codeForm').onsubmit = (e) => e.preventDefault();
const verify = () => attempt(async () => {
  try { await post('verify', { request, code: $('code').value }); drawCode('right'); location.reload(); } catch (e) { drawCode('wrong'); throw e; }
});
$('code').oninput = () => {
  const c = $('code'); c.value = c.value.replace(/\D/g, '').slice(0, 6);
  $('error').textContent = ''; drawCode();
  if (c.value.length === 6) verify();
};
$('code').onbeforeinput = (e) => { if (busy) e.preventDefault(); else if ($('six').classList.contains('wrong')) $('code').value = ''; }; // after a wrong code, typing starts over
$('code').onpaste = (e) => { // a code is often copied with spaces around or in it
  e.preventDefault(); if (busy) return;
  $('code').value = e.clipboardData.getData('text'); $('code').oninput();
};

/** Knock's own login, in a frame over this page. Where it can't open, this page asks for the code itself. */
function useFrame({ frame }) {
  if (!frame?.addresses.includes(location.origin)) return;
  const button = ways.password ? $('useCode') : $('send'); const s = document.createElement('script');
  s.src = `${frame.url}/knock.js`; Object.assign(s.dataset, { app: frame.app, callback: '/api/signin/verify', button: `#${button.id}` });
  s.onload = () => { framed = true; button.textContent = 'Sign in with Knock'; $('useSpare').hidden = true; };
  document.body.append(s);
}

/** On Paddock's own certificate: how to make this device trust it. */
function showCert(on) {
  $('cert').hidden = !on;
  if (!on) return;
  const ua = navigator.userAgent; const b = (t) => `<b>${t}</b>`;
  $('certHow').innerHTML = /Android/.test(ua) ? `Then search Settings for ${b('CA certificate')}, choose ${b('Install a certificate')}, then ${b('CA certificate')}, and pick paddock.crt. Close Paddock and open it again.`
    : /iPhone|iPad/.test(ua) ? `Then open Settings, ${b('Profile Downloaded')}, and install it. After that, turn on Paddock in Settings → General → About → ${b('Certificate Trust Settings')}.`
    : /Macintosh/.test(ua) ? `Then open it, add it to your keychain, double-click ${b('Paddock')} in Keychain Access and set ${b('When using this certificate')} to Always Trust.`
    : /Windows/.test(ua) ? `Then open it, choose ${b('Install Certificate')}, Current User, and put it in ${b('Trusted Root Certification Authorities')}.`
    : `Then in Chrome open Settings → Privacy and security → Security → ${b('Manage certificates')}, and import it under your own authorities, trusted for websites. Restart the browser.`;
}

(async () => {
  try {
    ways = await (await fetch('/api/signin')).json(); step('start'); useFrame(ways); showCert(ways.ownCert);
    if (!ways.password && !ways.knock) { $('lead').textContent = ''; $('error').textContent = 'No sign-in is set up yet. Run ./install.sh password on the machine Paddock runs on.'; }
  } catch { $('error').textContent = "Paddock can't be reached."; }
})();
// Signed in from another tab or app meanwhile: open by itself.
const check = async () => { try { if (!busy && !document.hidden && (await fetch('/api/state')).ok) location.reload(); } catch { /* offline */ } };
setInterval(check, 5000); document.addEventListener('visibilitychange', check);
