const $ = (id) => document.getElementById(id);
const START = 'Your terminals keep running while you are away.';
let ways = {}; let request = ''; let busy = false; let ends = 0; let sentAt = 0; let bot = ''; let framed = false;
$('host').textContent = location.hostname; document.body.hidden = true; // until it is sure that a login is needed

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

const send = (button) => attempt/** Browsers refuse a service worker on an address whose certificate they don't trust. */
const untrusted = () => (navigator.serviceWorker ? navigator.serviceWorker.register('/sw.js').then(() => false, (e) => /SSL|certificate/i.test(e.message)) : Promise.resolve(false));

(async () => {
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

(async () => {
  // Opened by a link elsewhere, the browser holds its sign-in back once, so ask again from here before showing a login.
  try {
    if (Date.now() - sessionStorage.getItem('checked') > 10000 && (await fetch('/api/state', { signal: AbortSignal.timeout(6000) })).ok) { sessionStorage.setItem('checked', Date.now()); return location.reload(); }
  } catch { /* then sign in */ }
  document.body.hidden = false;
  try {
    ways = await (await fetch('/api/signin')).json(); step('start'); useFrame(ways);
    if (ways.ownCert && await untrusted()) $('certNote').hidden = false;
    if (!ways.password && !ways.knock) { $('lead').textContent = ''; $('error').textContent = 'No sign-in is set up yet. Run ./install.sh password on the machine Paddock runs on.'; }
  } catch { $('error').textContent = "Paddock can't be reached."; }
})();
