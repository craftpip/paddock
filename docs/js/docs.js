// The docs: Copy on each piece of code, and the mark that goes along “On this page”.
import { $ } from './page.js'; import { follow } from './toc.js';
for (const b of document.querySelectorAll('.copy')) b.onclick = async () => { let ok = true; try { await navigator.clipboard.writeText(b.closest('.code').querySelector('code').textContent); } catch { ok = false; } b.textContent = ok ? 'Copied' : 'Not copied'; clearTimeout(b.t); b.t = setTimeout(() => { b.textContent = 'Copy'; }, 2000); };
if ($('toc')) follow($('toc')); const fold = document.querySelector('.onPage'); fold?.addEventListener('click', (e) => { if (e.target.closest('a')) fold.open = false; });
const here = document.querySelector('.side [aria-current]'), side = document.querySelector('.side'); if (here && here.offsetTop + 60 > side.clientHeight) side.scrollTop = here.offsetTop - side.clientHeight / 2;
