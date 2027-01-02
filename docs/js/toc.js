// “On this page”: marks the part one is reading, and keeps the mark in sight.
export function follow(nav) {
  const list = [...nav.querySelectorAll('a')].map((a) => [a, document.getElementById(decodeURIComponent(a.hash.slice(1)))]).filter(([, h]) => h); const box = nav.closest('aside') || nav; let now = null, asked = null, busy = false;
  const mark = () => {
    busy = false; let at = list[0]?.[0]; const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    for (const [a, h] of list) if (h.getBoundingClientRect().top <= 100) at = a; if (scrollY > 0 && end) at = list.findLast(([, h]) => h.getBoundingClientRect().top < innerHeight)?.[0] || at;
    if (asked) { const h = list.find(([a]) => a === asked)[1].getBoundingClientRect(); if (h.top >= 0 && h.top < innerHeight) at = asked; } // the last parts can’t come to the top, so what was pressed is marked
    if (at === now) return; now?.removeAttribute('aria-current'); at?.setAttribute('aria-current', 'true'); now = at; if (at && box.clientHeight) { const y = at.getBoundingClientRect().top - box.getBoundingClientRect().top; if (y < 60 || y > box.clientHeight - 60) box.scrollTop += y - box.clientHeight / 2; }
  };
  const soon = () => { if (!busy) { busy = true; requestAnimationFrame(mark); } }; addEventListener('scroll', soon, { passive: true }); addEventListener('resize', soon);
  const pick = () => { asked = list.find(([a]) => a.hash === location.hash)?.[0] || null; soon(); }; addEventListener('hashchange', pick); nav.addEventListener('click', (e) => { const a = e.target.closest('a'); if (a) { asked = a; soon(); } }); for (const k of ['wheel', 'touchmove', 'keydown']) addEventListener(k, () => { asked = null; }, { passive: true }); pick();
}
