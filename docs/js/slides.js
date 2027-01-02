// The slider at the top of the first page. The browser scrolls it, so a finger moves it as smoothly as the page, and it never moves by itself.
// Only the first picture is in the page: the next ones come when somebody turns to them. Without this script the first one stands there alone.
const box = document.getElementById('slides'), rail = box.querySelector('.strip'), all = [...rail.children], marks = [...box.querySelectorAll('.marks button')], says = [...box.querySelectorAll('.says>*')], [back, next] = box.querySelectorAll('.turn');
const calm = matchMedia('(prefers-reduced-motion:reduce)'); let at = 0;
const load = (n) => { const t = all[n]?.querySelector('template'); if (t) t.replaceWith(t.content); };
const near = () => { load(at - 1); load(at + 1); };
function is(n) { at = n; load(n); all.forEach((s, i) => { s.inert = i !== n; }); marks.forEach((m, i) => { if (i === n) m.setAttribute('aria-current', 'true'); else m.removeAttribute('aria-current'); }); says.forEach((s, i) => { s.hidden = i !== n; }); back.disabled = !n; next.disabled = n === all.length - 1; }
function go(n) { n = Math.max(0, Math.min(all.length - 1, n)); if (n === at) return; const held = document.activeElement; is(n); near(); rail.scrollTo({ left: n * rail.clientWidth, behavior: calm.matches ? 'instant' : 'smooth' }); if (held === back && back.disabled) next.focus(); if (held === next && next.disabled) back.focus(); }
for (const s of all) s.hidden = false; box.dataset.on = ''; is(0);
back.onclick = () => go(at - 1); next.onclick = () => go(at + 1); marks.forEach((m, i) => { m.onclick = () => go(i); });
box.onkeydown = (e) => { const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[e.key]; if (to === undefined || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); go(to); };
for (const k of ['pointerenter', 'touchstart', 'focusin']) box.addEventListener(k, near, { once: true, passive: true }); // somebody is here: the neighbour can come
let rests = 0; const rested = () => { const n = Math.round(rail.scrollLeft / rail.clientWidth); if (n !== at) { is(n); near(); } };
rail.addEventListener('scroll', () => { near(); clearTimeout(rests); rests = setTimeout(rested, 90); }, { passive: true }); // a finger let go: what stands there now
addEventListener('resize', () => rail.scrollTo({ left: at * rail.clientWidth, behavior: 'instant' }));
