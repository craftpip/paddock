// An item as a card in a list.
import { PERMS } from './format.js'; import { authorOf, el, fileOf, pageOf, pictureOf } from './page.js';
const asks = (i) => { const n = i.may.length + i.internet.length; if (!n) return el('span', { className: 'asks', textContent: 'Asks for nothing' }); const first = i.may.find((m) => PERMS[m]?.[2]) || i.may[0]; const care = first && PERMS[first]?.[2]; return el('span', { className: care ? 'asks care' : 'asks', textContent: `${first ? PERMS[first]?.[0] || first : `Use ${i.internet[0]}`}${n > 1 ? ` and ${n - 1} more` : ''}` }); };
export function card(i) {
  const src = pictureOf(i); const pic = el('span', { className: `pic ${i.type}` }, src ? el('img', { src: fileOf(i, src), alt: '', loading: 'lazy', width: 640, height: 400 }) : el('b', { textContent: [...i.name][0] }));
  return el('a', { className: 'card', href: pageOf(i) }, pic, el('span', { className: 'cn', textContent: i.name }), ...(i.type === 'theme' ? [] : [el('span', { className: 'ca', textContent: i.about })]), el('span', { className: 'cb', textContent: `By ${authorOf(i)}` }), ...(i.type === 'plugin' ? [asks(i)] : []));
}
/** How well an item fits the words: 0 is not at all. */
export function fits(i, words) { let n = 0; for (const w of words) { const at = [i.name.toLowerCase().includes(w) * 5, (i.tags.some((t) => t.includes(w)) || i.type.includes(w)) * 3, `${i.author.login} ${i.author.name}`.toLowerCase().includes(w) * 2, i.about.toLowerCase().includes(w) * 1]; const best = Math.max(...at); if (!best) return 0; n += best; } return n || 1; }
export const wordsOf = (q) => q.toLowerCase().split(/\s+/).filter(Boolean).map((w) => w.replace(/^(theme|effect|bubble|plugin)s$/, '$1'));
