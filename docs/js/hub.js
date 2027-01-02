// The Hub: everything on one page. The address says what is shown: ?kind=theme, ?tag=calm, ?q=water, and ?i=author/name for one item.
import { $, el, failed, hub } from './page.js'; import { card, fits, wordsOf } from './cards.js'; import { MIDNIGHT } from './draw.js'; import { bubbleCanvas } from './bubbles.js'; import LOOKS from './looks.js';
const KINDS = { bubble: ['Bubbles', 3, ' wide'], theme: ['Themes', 8, ''], effect: ['Effects', 3, ' wide'], plugin: ['Plugins', 3, ' wide'] }; const q = $('q'), sort = $('sort'); let kind = '', tag = '', items = [];
const read = () => { const p = new URLSearchParams(location.search); kind = p.get('kind') in KINDS ? p.get('kind') : ''; tag = p.get('tag') || ''; q.value = p.get('q') || ''; };
const address = (o = {}) => { const s = new URLSearchParams(); for (const [k, v] of Object.entries({ kind, tag, q: q.value.trim(), ...o })) if (v) s.set(k, v); return `${location.pathname}${s.size ? `?${s}` : ''}`; };
const go = (o) => { history.pushState(null, '', address(o)); read(); draw(); }; const plain = (e) => !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey;
const best = (l) => [...l].sort((a, b) => b.featured - a.featured || b.published.localeCompare(a.published) || a.name.localeCompare(b.name));
function draw() {
  for (const a of $('kinds').children) { const k = a.dataset.kind; a.toggleAttribute('aria-current', k === kind); if (k === kind) a.setAttribute('aria-current', 'page'); a.querySelector('span')?.remove(); a.append(el('span', { textContent: k ? items.filter((i) => i.type === k).length : items.length })); }
  const words = wordsOf(q.value), all = !kind && !tag && !words.length; $('sortRow').hidden = all; document.querySelector('.hubTop').classList.toggle('short', !all); document.title = `${kind ? `${KINDS[kind][0]} on the` : 'Paddock'} Hub`;
  if (all) return $('grid').replaceChildren(...Object.entries(KINDS).map(([k, [name, n, wide]]) => { const l = best(items.filter((i) => i.type === k)); return el('section', { className: 'group' }, el('div', { className: 'secHead' }, el('div', {}, el('h2', { textContent: name })), ...(l.length > n ? [el('a', { href: address({ kind: k }), textContent: `All ${l.length}`, ariaLabel: `All ${l.length} ${name.toLowerCase()}`, onclick: (e) => { if (!plain(e)) return; e.preventDefault(); go({ kind: k }); scrollTo(0, 0); } })] : [])), el('div', { className: `grid${wide}` }, l.slice(0, n).map(card))); }));
  const here = items.filter((i) => !kind || i.type === kind); const count = new Map(); for (const i of here) for (const t of i.tags) count.set(t, (count.get(t) || 0) + 1); const tags = [...count].filter(([, n]) => n > 1 || here.length < 12).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([t]) => t); if (tag && !tags.includes(tag)) tags.push(tag);
  const got = here.map((i) => [words.length ? fits(i, words) : 1, i]).filter(([n, i]) => n && (!tag || i.tags.includes(tag))); got.sort((a, b) => (words.length && b[0] - a[0]) || (sort.value === 'name' ? 0 : b[1].published.localeCompare(a[1].published) || b[1].featured - a[1].featured) || a[1].name.localeCompare(b[1].name));
  const one = kind || 'item'; $('found').textContent = got.length ? `${got.length} ${got.length === 1 ? one : `${one}s`}` : 'Nothing fits that. Try another word, such as dark, calm or water.';
  $('tags').replaceChildren(...tags.map((t) => el('button', { type: 'button', textContent: t, ariaPressed: String(t === tag), onclick: () => go({ tag: t === tag ? '' : t }) }))); $('tags').hidden = !tags.length; $('grid').replaceChildren(el('div', { className: `grid${kind ? KINDS[kind][2] : ''}` }, got.map(([, i]) => card(i))));
}
if (new URLSearchParams(location.search).get('i')) { $('shop').hidden = true; $('item').hidden = false; await import('./item.js'); } else {
  const wide = innerWidth > 999, d = wide ? [170, 260, 170] : innerWidth > 699 ? [150, 200, 150] : [92, 136, 92]; for (const [n, k] of ['water', 'paper-boat', 'sunrise'].entries()) { const live = bubbleCanvas(LOOKS[k], MIDNIGHT, { time: n * 1.7 }, d[n]); live.auto = true; live.draw(); $('float').append(el('a', { href: `?i=craftpip/${k}`, tabIndex: -1 }, live.c)); }
  try {
    items = (await hub()).items; read(); draw(); q.oninput = () => { history.replaceState(null, '', address()); draw(); }; sort.onchange = draw; q.form.onsubmit = (e) => e.preventDefault(); addEventListener('popstate', () => { read(); draw(); });
    $('kinds').onclick = (e) => { const a = e.target.closest('a'); if (!a || !plain(e)) return; e.preventDefault(); go({ kind: a.dataset.kind, tag: '' }); };
  } catch (e) { failed($('grid'), e); }
}
