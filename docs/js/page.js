// On every page: the button for dark and light, the support button, and what the others share.
import config from './config.js'; import { el } from './draw.js';
export { config, el }; export const $ = (id) => document.getElementById(id); export const ROOT = new URL('..', import.meta.url);
const light = matchMedia('(prefers-color-scheme:light)'); export const shade = () => document.documentElement.dataset.shade || (light.matches ? 'light' : 'dark');
const button = $('shade'); const name = () => { button.ariaLabel = `Make this page ${shade() === 'dark' ? 'light' : 'dark'}`; button.title = button.ariaLabel; };
if (button) { name(); light.addEventListener('change', name); button.onclick = () => { const to = shade() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.shade = to; try { localStorage.setItem('hubShade', to); } catch { /* until it is closed */ } name(); document.dispatchEvent(new Event('shade')); }; }
export const https = (u, host = '') => { try { const x = new URL(u); return x.protocol === 'https:' && !x.username && (!host || x.hostname === host) ? x.href : ''; } catch { return ''; } };
// The bar on a narrow screen: the menu is the same links again, and in the docs the list of pages.
let sheet = null; if ($('menu')) $('menu').onclick = () => {
  if (!sheet) { sheet = el('dialog', { className: 'sheet', ariaLabel: 'Menu' }, el('div', { className: 'sheetTop' }, el('button', { type: 'button', className: 'ic', ariaLabel: 'Close the menu', onclick: () => sheet.close() }, $('menu').firstElementChild.cloneNode(true)), 'Menu')); const links = document.querySelector('.bar .links').cloneNode(true), docs = document.querySelector('.docNav')?.cloneNode(true); for (const e of docs?.querySelectorAll('[id]') || []) e.id += 'm'; for (const e of docs?.querySelectorAll('[aria-labelledby]') || []) e.setAttribute('aria-labelledby', `${e.getAttribute('aria-labelledby')}m`); sheet.append(links, ...(docs ? [docs] : [])); sheet.onclick = (e) => { if (e.target === sheet || e.target.closest('a')) sheet.close(); }; document.body.append(sheet); }
  sheet.showModal(); sheet.querySelector('.docNav [aria-current]')?.scrollIntoView({ block: 'center' });
};
const find = () => import('./search.js').then((s) => s.open(), () => toast('The search can’t be loaded just now')); if ($('finder')) $('finder').onclick = find;
addEventListener('keydown', (e) => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]') && !e.target.closest?.('input, textarea, select, [contenteditable]')) { e.preventDefault(); find(); } });
if (location.hash === '#search') { history.replaceState(null, '', location.pathname + location.search); find(); } // from the bar of Paddock's website
for (const a of document.querySelectorAll('[data-support]')) { const to = https(config.sponsor); if (to) { a.href = to; a.hidden = false; } }

/** The hub program’s address without a last slash, or nothing. Only https, or this computer while it is being built. */
export const program = https(config.program).replace(/\/$/, '') || (/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(config.program) ? config.program : '');
/** The Hub's data: its repo on GitHub, or while the website is looked at on this computer, the folder beside it. */
export const DATA = /^(127\.0\.0\.1|localhost)$/.test(location.hostname) ? new URL('/data/', location) : new URL(config.data);
/** The listing, once for a page. Only entries whose names and paths are as they should be. */
let listing; export const hub = () => (listing ||= fetch(new URL('index.json', DATA), { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error('The listing can’t be read just now.'); return r.json(); }).then((x) => ({ ...x, items: x.items.filter((i) => /^[a-z0-9-]+\/[a-z0-9-]{2,40}$/.test(i.key) && /^\d+\.\d+\.\d+$/.test(i.version) && ['theme', 'effect', 'bubble', 'plugin'].includes(i.type)) })));
export const fileOf = (i, path) => new URL(`items/${i.key}/${i.version}/${path.split('/').map(encodeURIComponent).join('/')}`, DATA).href;
export const pageOf = (i) => new URL(`hub/?i=${i.key}`, ROOT).href;
export const pictureOf = (i) => (i.type === 'plugin' ? i.screenshots[0] || i.icon : 'preview.webp');
export const authorOf = (i) => i.author.name || i.author.login;
export const toast = (t) => { let e = $('hubToast'); if (!e) { e = el('div', { id: 'hubToast', role: 'status' }); document.body.append(e); } e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { e.hidden = true; }, 2200); };
export const copy = async (t, say = 'Copied') => { try { await navigator.clipboard.writeText(t); toast(say); } catch { toast('Your browser didn’t allow copying'); } };
export const failed = (box, e) => box.replaceChildren(el('p', { className: 'note', textContent: e?.message || 'This couldn’t be loaded.' }));
