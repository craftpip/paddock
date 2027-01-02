// The first page: themes that change the shown Paddock, the live bubble, a few things from the Hub, the copy button, and pictures that rise.
import { MIDNIGHT } from './draw.js'; import { bubbleCanvas } from './bubbles.js'; import LOOKS from './looks.js'; import { hub } from './page.js'; import { card } from './cards.js'; import { middle } from './middle.js';
const $ = (id) => document.getElementById(id);
const press = (box, b) => { for (const x of box.children) x.ariaPressed = String(x === b); middle(box, b, true); };
const choose = (id, key, done) => { $(id).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; press($(id), b); done(b.dataset[key], b); }; };

// ---------- themes: the pictures come first, then the colours around them, so that all change together
const part = $('themes'); let want = 'strawmilk', now = 'strawmilk';
choose('picks', 'theme', async (t, b) => {
  want = t; const other = (e) => { for (const n of e.querySelectorAll('source,img')) for (const k of ['srcset', 'src']) if (n.hasAttribute(k)) n.setAttribute(k, n.getAttribute(k).replaceAll(`-${now}-`, `-${t}-`).replace(/\?v=\w+/g, '')); return e; };
  const box = $('wearPc').closest('picture'), ph = $('wearPh'), next = other(box.cloneNode(true)), phone = other(ph.parentNode.cloneNode(true)).firstElementChild, img = next.querySelector('img'); for (const i of [img, phone]) i.loading = 'eager'; img.alt = `Paddock in the theme ${b.textContent}`;
  await Promise.race([Promise.allSettled([img.decode(), ...(ph.offsetParent ? [phone.decode()] : [])]), new Promise((r) => setTimeout(r, 8000))]); if (want !== t) return;
  box.replaceWith(next); ph.replaceWith(phone); part.dataset.theme = t; now = t;
});

const rows = () => { for (const row of document.querySelectorAll('.picks')) middle(row, row.querySelector('[aria-pressed=true]')); }; rows(); document.fonts?.ready.then(rows); // the chosen one, as the page opens

// ---------- the bubble: follows a pointer over it, and a phone that is tilted
{
  const live = bubbleCanvas(LOOKS['paper-boat'], MIDNIGHT, { state: 'hears', lean: 0.15 }, 500); live.auto = true; live.c.role = 'img'; live.c.ariaLabel = 'The bubble, drawn live'; $('orb').replaceChildren(live.c); live.draw();
  choose('looks', 'look', (l) => { live.bubble = LOOKS[l]; live.draw(); }); choose('states', 'state', (s) => { live.now.state = s; live.draw(); });
  const tilt = (x, y) => { live.now.tilt = Math.max(-1, Math.min(1, x)); live.now.lean = Math.max(-1, Math.min(1, y)); live.draw(); };
  $('orb').onpointermove = (e) => { const r = live.c.getBoundingClientRect(); tilt(((e.clientX - r.left) / r.width - 0.5) * 0.8, 0.15 + ((e.clientY - r.top) / r.height - 0.5) * 0.8); }; $('orb').onpointerleave = () => tilt(0, 0.15);
  if (matchMedia('(pointer:coarse)').matches) addEventListener('deviceorientation', (e) => { if (e.gamma !== null) tilt(e.gamma / 90, 0.15 + (e.beta - 50) / 90); });
}

// ---------- from the Hub
hub().then(({ items }) => {
  const first = ['craftpip/harbour', 'craftpip/sunrise', 'craftpip/ration', 'craftpip/pine'].map((k) => items.find((i) => i.key === k)).filter(Boolean); if (first.length < 4) return;
  $('shelf').append(...first.map(card)); $('shelf').hidden = false;
}).catch(() => {}); // the button to the Hub is there anyway

$('copy').onclick = async () => {
  const lines = [...$('lines').querySelectorAll('span')].map((l) => l.textContent).join('\n');
  try { await navigator.clipboard.writeText(lines); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('lines')); $('copy').textContent = 'Selected'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 2200);
};
const seen = new IntersectionObserver((all) => { for (const x of all) if (x.isIntersecting) { x.target.classList.add('here'); seen.unobserve(x.target); } }, { rootMargin: '0px 0px -8% 0px' });
for (const e of document.querySelectorAll('main .show, main .pair, main .t, main .shelf')) if (e.getBoundingClientRect().top > innerHeight) { e.classList.add('rise'); seen.observe(e); } // what is in view already stays
