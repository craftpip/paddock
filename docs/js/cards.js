// An item as a card in a list.
import { PERMS } from './format.js'; import { MIDNIGHT, paddockWindow } from './draw.js'; import { bubbleCanvas } from './bubbles.js'; import { authorOf, el, fileOf, pageOf } from './page.js';
const asks = (i) => { const n = i.may.length + i.internet.length; if (!n) return el('span', { className: 'asks', textContent: 'Asks for nothing' }); const first = i.may.find((m) => PERMS[m]?.[2]) || i.may[0]; const care = first && PERMS[first]?.[2]; return el('span', { className: care ? 'asks care' : 'asks', textContent: `${first ? PERMS[first]?.[0] || first : `Use ${i.internet[0]}`}${n > 1 ? ` and ${n - 1} more` : ''}` }); };
// What a card shows is drawn here from the item's own file, when it comes into view: sharp on every screen, and its letters stay as large as in Paddock.
const MINE = { 'craftpip/ration': ['ration-4x', 640], 'craftpip/notes': ['plug-notes', 300], 'craftpip/quick-prompts': ['plug-quick-prompts', 300], 'craftpip/focus-timer': ['plug-focus-timer', 300] }; // our own plugins, photographed larger than their files on the Hub
export const shotOf = (i, wide = false) => { const m = MINE[i.key]; if (!m) return i.screenshots[0] ? { src: fileOf(i, i.screenshots[0]) } : null; const w = wide && m[1] === 300; return { src: new URL(`../img/${m[0]}${w ? '-w' : ''}.webp`, import.meta.url).href, width: w ? 720 : m[1] === 300 ? 340 : 320, height: w ? 420 : m[1] }; };
const drawn = async (i, box) => {
  const o = await fetch(fileOf(i, i.file)).then((r) => { if (!r.ok) throw new Error(); return r.json(); });
  if (i.type === 'bubble') { const look = (lean, size) => { const b = bubbleCanvas(o, MIDNIGHT, { lean, level: 0.4, time: 1 }, size); b.draw(); return b; }; const mid = look(0.15, 128); mid.auto = true; const sides = [look(-0.9, 76), look(0.95, 76)]; for (const b of sides) b.stop = true; box.replaceChildren(sides[0].c, mid.c, sides[1].c); return; }
  const w = i.type === 'theme' ? paddockWindow(o) : paddockWindow(MIDNIGHT, { effect: o }); w.classList.add('fixed'); box.replaceChildren(w);
};
const near = new IntersectionObserver((all) => { for (const x of all) if (x.isIntersecting) { near.unobserve(x.target); const [i, box] = waiting.get(x.target); drawn(i, box).catch(() => box.replaceChildren(el('b', { textContent: [...i.name][0] }))); } }, { rootMargin: '300px' }); const waiting = new WeakMap();
export function card(i) {
  const pic = el('span', { className: `pic ${i.type}` }); const shot = i.type === 'plugin' && shotOf(i);
  if (i.type !== 'plugin') { waiting.set(pic, [i, pic]); near.observe(pic); } else pic.append(shot ? el('img', { ...shot, alt: '', loading: 'lazy' }) : el('b', { textContent: [...i.name][0] }));
  return el('a', { className: 'card', href: pageOf(i) }, pic, el('span', { className: 'cn', textContent: i.name }), ...(i.type === 'theme' ? [] : [el('span', { className: 'ca', textContent: i.about })]), el('span', { className: 'cb', textContent: `By ${authorOf(i)}` }), ...(i.type === 'plugin' ? [asks(i)] : []));
}
/** How well an item fits the words: 0 is not at all. */
export function fits(i, words) { let n = 0; for (const w of words) { const at = [i.name.toLowerCase().includes(w) * 5, (i.tags.some((t) => t.includes(w)) || i.type.includes(w)) * 3, `${i.author.login} ${i.author.name}`.toLowerCase().includes(w) * 2, i.about.toLowerCase().includes(w) * 1]; const best = Math.max(...at); if (!best) return 0; n += best; } return n || 1; }
export const wordsOf = (q) => q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/^(theme|effect|bubble|plugin)s$/, '$1'));
