const $ = (id) => document.getElementById(id);
let request = ''; let busy = false;
const say = (id, text = '') => { $(id).textContent = text; $(id).hidden = !text; };
async function post(call, body = {}) {
  let r;
  try { r = await fetch(`/api/signin/${call}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); } catch { throw new Error("Termy can't be reached."); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}
/** One thing at a time; a problem is shown below. */
async function attempt(work) {
  if (busy) return;
  busy = true; say('error');
  try { await work(); } catch (e) { say('error', e.message); }
  busy = false;
}
function askCode(text) {
  say('lead', text); $('codeForm').hidden = false; $('have').hidden = true; $('passwordForm').hidden = true;
  $('send').textContent = 'Send a new code'; $('send').className = 'plain'; $('code').value = ''; $('code').focus();
}
$('passwordForm').onsubmit = (e) => { e.preventDefault(); attempt(async () => { try { await post('password', { password: $('password').value }); location.reload(); } catch (x) { $('password').select(); throw x; } }); };
$('send').onclick = () => attempt(async () => {
  const was = $('send').textContent; $('send').disabled = true; $('send').textContent = 'Sending…';
  try { const r = await post('send'); request = r.request; askCode(`${r.channel} sent you a code. It works for ${Math.round(r.seconds / 60)} minutes.`); } catch (e) { $('send').textContent = was; throw e; } finally { $('send').disabled = false; }
});
$('have').onclick = () => { say('error'); askCode('Type the code you have.'); };
const verify = () => attempt(async () => { try { await post('verify', { request, code: $('code').value }); location.reload(); } catch (e) { $('code').select(); throw e; } });
$('codeForm').onsubmit = (e) => { e.preventDefault(); verify(); };
$('code').oninput = () => { if (request && /^\d{6}$/.test($('code').value.trim())) verify(); };

(async () => {
  try {
    const ways = await (await fetch('/api/signin')).json();
    $('passwordForm').hidden = !ways.password; $('send').hidden = $('have').hidden = !ways.knock;
    if (ways.password) $('password').focus(); else $('send').className = 'main';
    if (!ways.password && !ways.knock) say('error', 'No sign-in is set up yet. Run ./install.sh password on the machine Termy runs on.');
  } catch { say('error', "Termy can't be reached."); }
})();
// Signed in from another tab or app meanwhile: open by itself.
const check = async () => { try { if (!busy && !document.hidden && (await fetch('/api/state')).ok) location.reload(); } catch { /* offline */ } };
setInterval(check, 5000); document.addEventListener('visibilitychange', check);
