// The bar, on both pages: dark and light, the menu on a narrow screen, and the search, which is the Hub’s.
const $ = (id) => document.getElementById(id); const root = document.documentElement;
const light = matchMedia('(prefers-color-scheme:light)'); const shade = () => root.dataset.shade || (light.matches ? 'light' : 'dark');
const name = () => { $('shade').title = $('shade').ariaLabel = `Make this page ${shade() === 'dark' ? 'light' : 'dark'}`; }; name(); light.addEventListener('change', name);
$('shade').onclick = () => { root.dataset.shade = shade() === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('hubShade', root.dataset.shade); } catch { /* until it is closed */ } name(); }; // the Hub reads it too
$('menu').onclick = () => $('sheet').showModal(); $('sheetClose').onclick = () => $('sheet').close(); $('sheet').onclick = (e) => { if (e.target === $('sheet') || e.target.closest('a')) $('sheet').close(); };
matchMedia('(min-width:1100px)').addEventListener('change', () => $('sheet').close());
addEventListener('keydown', (e) => { if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !document.querySelector('dialog[open]')) { e.preventDefault(); location.href = $('finder').href; } });
