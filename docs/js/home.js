// The first page: the copy button, and the pictures that rise.
const $ = (id) => document.getElementById(id);
$('copy').onclick = async () => {
  const lines = [...$('lines').querySelectorAll('span')].map((l) => l.textContent).join('\n');
  try { await navigator.clipboard.writeText(lines); $('copy').textContent = 'Copied'; } catch { getSelection().selectAllChildren($('lines')); $('copy').textContent = 'Selected'; }
  setTimeout(() => { $('copy').textContent = 'Copy'; }, 2200);
};
const seen = new IntersectionObserver((all) => { for (const x of all) if (x.isIntersecting) { x.target.classList.add('here'); seen.unobserve(x.target); } }, { rootMargin: '0px 0px -8% 0px' });
for (const e of document.querySelectorAll('main .both, main .cut, main .strip, main .looks, main .tels, main .tiles')) if (e.getBoundingClientRect().top > innerHeight) { e.classList.add('rise'); seen.observe(e); } // what is in view already stays
