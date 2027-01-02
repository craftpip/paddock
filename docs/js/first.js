// The first page: themes that change the shown Paddock, the live bubble, a few things from the Hub, the copy button, and pictures that rise.
import { MIDNIGHT } from './draw.js'; import { bubbleCanvas } from './bubbles.js'; import LOOKS from './looks.js'; import { el, fileOf, hub, pageOf, pictureOf } from './page.js';
const $ = (id) => document.getElementById(id);
const press = (box, b) => { for (const x of box.children) x.ariaPressed = String(x === b); };
const choose = (id, key, done) => { $(id).onclick = (e) => { const b = e.target.closest('button'); if (!b) return; press($(id), b); done(b.dataset[key], b); }; };

// ---------- themes: the pictures come first, then the colours around them, so that both change together
const pc = $('wearPc'), ph = $('wearPh'), part = $('themes'); const src = pc.getAttribute('src'), set = pc.getAttribute('srcset'), phone = ph.getAttribute('src'); let want = 'strawmilk';
const other = (s, t) => s.replaceAll('strawmilk', t).replace(/\?v=\w+/g, '');
choose('picks', 'theme', async (t, b) => {
  want = t; const big = new Image(), small = new Image(); big.sizes = pc.sizes; big.srcset = other(set, t); big.src = other(src, t); small.src = other(phone, t); b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  await Promise.allSettled([big.decode(), small.decode()]); if (want !== t) return;
  pc.srcset = big.srcset; pc.src = big.src; ph.src = small.src; part.dataset.theme = t; pc.alt = `Two agents side by side in the theme ${b.textContent}`;
});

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
  $('shelf').append(...first.map((i) => el('a', { href: pageOf(i) }, el('div', { className: `p ${i.type}` }, el('img', { src: fileOf(i, pictureOf(i)), alt: '', loading: 'lazy' })), i.name, el('span', { textContent: i.type[0].toUpperCase() + i.type.slice(1) })))); $('shelf').hidden = false;
}).catch(() => {}); // the button to the Hub is there anyway

$('copy').onclick = async () => {
  const lines = [...$('lines').querySelectorAll('span')].map((l) => l.textContent).join('\n');
  try { await navigator.clipboard.writeText(lines); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('lines')); $('copy').textContent = 'Selected'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 2200);
};
const seen = new IntersectionObserver((all) => { for (const x of all) if (x.isIntersecting) { x.target.classList.add('here'); seen.unobserve(x.target); } }, { rootMargin: '0px 0px -8% 0px' });
for (const e of document.querySelectorAll('main .stage, main .desk, main .t, main .shelf')) if (e.getBoundingClientRect().top > innerHeight) { e.classList.add('rise'); seen.observe(e); } // what is in view already stays
