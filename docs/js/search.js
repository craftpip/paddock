// The search in the bar, for the docs and the items. Loaded when it is first opened.
import { ROOT, el, hub } from './page.js'; import { fits, wordsOf } from './cards.js';
const input = el('input', { type: 'search', placeholder: 'Search the docs and the items', ariaLabel: 'Search the docs and the items', autocomplete: 'off', spellcheck: false }); input.setAttribute('autocapitalize', 'off');
for (const [k, v] of Object.entries({ role: 'combobox', 'aria-expanded': 'false', 'aria-controls': 'found0', 'aria-autocomplete': 'list' })) input.setAttribute(k, v);
const hits = el('div', { className: 'hits', id: 'found0' }); hits.setAttribute('role', 'listbox'); hits.ariaLabel = 'What was found'; const says = el('p', { className: 'searchSays' }); says.setAttribute('role', 'status');
const box = el('dialog', { className: 'search', ariaLabel: 'Search' }, el('div', {}, el('div', { className: 'searchTop' }, input, el('button', { type: 'button', textContent: 'Close', onclick: () => box.close() })), says, hits)); document.body.append(box);
let docs = null, items = null, at = -1, turn = 0; const START = 'Try “permissions”, “update” or “dark”.';
const load = async () => { const [d, h] = await Promise.allSettled([docs || fetch(new URL('docs/search.json', ROOT), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw 0; return r.json(); }), items || hub().then((x) => x.items)]); docs = d.value || null; items = h.value || null; };
/** All the words must be there: in a heading they count most, then in the page’s title, then in the text. */
function inDocs(words) {
  const out = []; for (const [to, title, head, text] of docs || []) { const [t, h, b] = [title, head, text].map((x) => x.toLowerCase()); let n = 0; for (const w of words) { const s = (h.startsWith(w) ? 9 : h.includes(w) ? 6 : 0) + (t.includes(w) ? (head ? 2 : 8) : 0) + (b.includes(w) ? 1 + Math.min(3, b.split(w).length - 1) * 0.3 : 0); if (!s) { n = 0; break; } n += s; } if (n) out.push([n, to, title, head, text]); }
  return out.sort((a, b) => b[0] - a[0]).slice(0, 8);
}
/** The text with the words marked. Never HTML: the pieces are put in as text. */
const marked = (text, words) => { const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi'); return text.split(re).map((x, n) => (n % 2 ? el('mark', { textContent: x }) : x)); };
const around = (text, words) => { const i = Math.max(0, Math.min(...words.map((w) => text.toLowerCase().indexOf(w)).filter((x) => x >= 0), text.length)); if (i === text.length) return text.slice(0, 120); const from = i < 36 ? 0 : text.indexOf(' ', i - 30) + 1; return `${from ? '… ' : ''}${text.slice(from, from + 140)}`; };
const choose = (n) => { const l = [...hits.querySelectorAll('.hit')]; l[at]?.setAttribute('aria-selected', 'false'); at = l.length ? (n + l.length) % l.length : -1; const x = l[at]; if (x) { x.setAttribute('aria-selected', 'true'); x.scrollIntoView({ block: 'nearest' }); input.setAttribute('aria-activedescendant', x.id); } else input.removeAttribute('aria-activedescendant'); };
async function draw() {
  const n = ++turn, words = wordsOf(input.value); if (!words.length) { hits.replaceChildren(); says.hidden = false; says.textContent = START; input.setAttribute('aria-expanded', 'false'); return choose(0); }
  if (!docs || !items) { says.hidden = false; says.textContent = 'Searching…'; await load(); if (n !== turn) return; }
  const d = inDocs(words), i = (items || []).map((x) => [fits(x, words), x]).filter(([s]) => s).sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name)); let id = 0;
  const hit = (href, name, more) => { const a = el('a', { className: 'hit', href, id: `hit${id++}`, tabIndex: -1, onclick: () => box.close() }, el('b', {}, marked(name, words)), el('small', {}, marked(more, words))); a.setAttribute('role', 'option'); a.setAttribute('aria-selected', 'false'); return a; };
  const group = (name, l) => { const g = el('div', { ariaLabel: name }, el('span', { textContent: name }), ...l); g.setAttribute('role', 'group'); g.firstChild.ariaHidden = 'true'; return g; };
  const a = d.length ? [group('Docs', d.map(([, to, title, head, text]) => hit(new URL(`docs/${to}`, ROOT).href, head ? `${head} · ${title}` : title, around(text, words))))] : []; const b = i.length ? [group('On the Hub', [...i.slice(0, 5).map(([, x]) => hit(new URL(`hub/item/?i=${x.key}`, ROOT).href, x.name, `${x.type[0].toUpperCase()}${x.type.slice(1)}. ${x.about}`)), ...(i.length > 5 ? [hit(new URL(`hub/?q=${encodeURIComponent(input.value.trim())}`, ROOT).href, `All ${i.length} items`, 'Show them as pictures')] : [])])] : [];
  hits.replaceChildren(...a, ...b); const many = a.length + b.length > 0; says.hidden = many; says.textContent = many ? '' : docs || items ? 'Nothing found. Try another word.' : 'The search can’t be loaded just now.'; input.setAttribute('aria-expanded', String(many)); hits.scrollTop = 0; at = -1; choose(0);
}
input.oninput = draw; box.onclick = (e) => { if (e.target === box) box.close(); };
input.onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); choose(at + (e.key === 'ArrowDown' ? 1 : -1)); } else if (e.key === 'Escape') { e.preventDefault(); box.close(); } else if (e.key === 'Enter') { e.preventDefault(); hits.querySelectorAll('.hit')[at]?.click(); } };
export function open() { if (box.open) return; box.showModal(); input.focus(); input.select(); draw(); load(); }
