// Items you can pick up; the others glide aside. The user does not want bounce, wobble or tilt. Everything moves by transform only, so weak phone GPUs keep up.
// The page order is always the real layout; a moving item is just drawn away from its place and glides back to it.
const bodies = new Map(); // element -> { x, y, vx, vy, s, vs, held }
const calm = matchMedia('(prefers-reduced-motion:reduce)');
const STIFF = 900; const DAMP = 60; // critically damped: quick, and never past its place

function body(item) {
  let b = bodies.get(item);
  if (!b) {
    bodies.set(item, b = { x: 0, y: 0, vx: 0, vy: 0, s: 1, vs: 0, held: null });
    item.style.transition = 'none';
    if (bodies.size === 1) { last = performance.now(); requestAnimationFrame(tick); }
  }
  return b;
}
// A picked-up item is drawn as a copy above the whole page: its own row scrolls, which would cut it off at the edges.
function float(item, b) {
  const layer = document.createElement('div');
  layer.className = `lift ${item.parentNode.className}`;
  const g = item.cloneNode(true);
  Object.assign(g.style, { position: 'fixed', margin: 0, width: `${item.offsetWidth + 1}px`, height: `${item.offsetHeight}px`, maxWidth: 'none', transition: 'none' });
  layer.append(g); (item.closest('dialog') || document.body).append(layer);
  b.ghost = g; item.style.visibility = 'hidden';
}
function land(item, b) {
  b.ghost?.parentNode.remove(); b.ghost = null; item.style.visibility = '';
}
/** Where an item's real place is on the screen. */
function spot(item) {
  const box = item.parentNode; const r = box.getBoundingClientRect();
  return [r.left + box.clientLeft + item.offsetLeft - box.scrollLeft, r.top + box.clientTop + item.offsetTop - box.scrollTop];
}
let last = 0;
function tick(now) {
  const dt = Math.min(0.032, (now - last) / 1000) / 2; last = now;
  for (const [item, b] of bodies) {
    for (let i = 0; i < 2; i++) {
      const pull = (at, v, to) => v + (STIFF * (to - at) - DAMP * v) * dt;
      if (b.held) {
        Object.assign(b, b.held(), { vx: 0, vy: 0 });
      } else {
        b.vx = pull(b.x, b.vx, 0); b.x += b.vx * dt;
        b.vy = pull(b.y, b.vy, 0); b.y += b.vy * dt;
      }
      b.vs = pull(b.s, b.vs, b.held ? 1.03 : 1); b.s += b.vs * dt;
    }
    const still = !b.held && Math.abs(b.x) + Math.abs(b.y) < 0.3 && Math.abs(b.vx) + Math.abs(b.vy) < 6 && Math.abs(b.s - 1) < 0.004;
    if (still || !item.isConnected || (calm.matches && !b.held)) {
      land(item, b); bodies.delete(item); item.style.translate = item.style.scale = item.style.transition = '';
    } else {
      const at = (b.ghost || item).style;
      if (b.ghost) { const [left, top] = spot(item); at.left = `${left}px`; at.top = `${top}px`; }
      at.translate = `${b.x.toFixed(2)}px ${b.y.toFixed(2)}px`; at.scale = b.s.toFixed(4);
    }
  }
  if (bodies.size) requestAnimationFrame(tick);
}

const items = (box) => [...box.children].filter((x) => x.dataset.id !== undefined);

/** Change a box's items with `change`; the ones that stay glide from where they were. */
function reflow(box, change) {
  const seen = box.offsetWidth > 0;
  const was = new Map(seen ? items(box).map((i) => { const b = bodies.get(i); return [i.dataset.id, { i, x: i.offsetLeft + (b?.x || 0), y: i.offsetTop + (b?.y || 0), b }]; }) : []);
  change();
  if (!was.size || calm.matches) return;
  for (const i of items(box)) {
    const w = was.get(i.dataset.id);
    if (!w) continue;
    const x = w.x - i.offsetLeft; const y = w.y - i.offsetTop;
    if (i !== w.i && w.b) { Object.assign(body(i), w.b, { held: null }); if (w.b.ghost) { i.style.visibility = 'hidden'; w.b.ghost = null; } } // the copy now belongs to the new item
    if (Math.abs(x) + Math.abs(y) > 0.5 || bodies.has(i)) { const b = body(i); if (!b.held) { b.x = x; b.y = y; } }
  }
}

let lifted = null; // the item in the user's hand
let dropped = 0;
/** Let the user pick up and reorder a box's items: drag with a mouse, or where `fingers` is set hold then drag with a finger. `save(id, beforeId)` gets the result.
 *  `out` is another place to let an item go: over(id, x, y) says if the pointer is there, drop(id, x, y) if it took the item.
 *  `rules`, if given: can(item, other) says if the item may take the other's place; last(other) is where an item going past it lands (the end of its group). */
function sortable(box, save, out, fingers = false, rules = null) {
  let d = null;
  const keep = (e) => { if (d?.on && e.cancelable) e.preventDefault(); };
  const inside = () => { const r = box.getBoundingClientRect(); return { x: d.px - r.left - box.clientLeft + box.scrollLeft, y: d.py - r.top - box.clientTop + box.scrollTop }; };
  function lift() {
    if (!d.item.isConnected) d.item = items(box).find((i) => i.dataset.id === d.item.dataset.id); // redrawn under the finger
    if (!d.item) { d = null; return; }
    const at = inside();
    d.gx = at.x - d.item.offsetLeft; d.gy = at.y - d.item.offsetTop;
    lifted = d.item; d.on = true; d.swapped = 0; d.item.dataset.held = '';
    try { box.setPointerCapture(d.id); } catch { /* the finger is already gone */ }
    if (d.touch) navigator.vibrate?.(12);
    const b = body(d.item); land(d.item, b); float(d.item, b);
    b.held = () => { edge(); const p = inside(); return { x: p.x - d.gx - d.item.offsetLeft, y: p.y - d.gy - d.item.offsetTop }; };
  }
  function edge() { // near an end of the row: scroll it
    if (out?.over(d.item.dataset.id, d.px, d.py)) return;
    const r = box.getBoundingClientRect();
    if (box.scrollWidth > box.clientWidth) box.scrollLeft += d.px < r.left + 28 ? -5 : d.px > r.right - 28 ? 5 : 0;
    place();
  }
  function place() {
    if (performance.now() - d.swapped < 90) return;
    const all = items(box); const me = all.indexOf(d.item); const it = d.item;
    const p = inside(); const cx = p.x - d.gx + it.offsetWidth / 2; const cy = p.y - d.gy + it.offsetHeight / 2;
    const first = all[0]; const end = all.at(-1);
    const x = Math.max(first.offsetLeft + 1, Math.min(cx, Math.max(...all.map((i) => i.offsetLeft + i.offsetWidth)) - 1));
    const y = Math.max(first.offsetTop + 1, Math.min(cy, end.offsetTop + end.offsetHeight - 1));
    const over = all.findIndex((i) => i !== it && x >= i.offsetLeft && x <= i.offsetLeft + i.offsetWidth && y >= i.offsetTop && y <= i.offsetTop + i.offsetHeight);
    if (over < 0) return;
    const o = all[over]; if (rules && !rules.can(it, o)) return;
    const row = Math.abs(o.offsetTop - it.offsetTop) < 4;
    const past = row ? cx - (o.offsetLeft + o.offsetWidth / 2) : cy - (o.offsetTop + o.offsetHeight / 2);
    if (over > me ? past < 0 : past > 0) return;
    d.swapped = performance.now();
    reflow(box, () => (over > me ? (rules?.last(o) || o).after(it) : o.before(it)));
  }
  function end(e) {
    if (!d || e.pointerId !== d.id) return;
    clearTimeout(d.timer);
    const { on, item, next, moved, touch, px, py } = d; d = null;
    if (!on) return;
    const b = body(item); b.held = null; delete item.dataset.held; if (b.ghost) delete b.ghost.dataset.held;
    lifted = null;
    if (touch && !moved && e.type === 'pointerup') { dropped = 0; (item.matches('button') ? item : item.querySelector('button')).click(); } // held, not moved: still a tap
    dropped = performance.now();
    if (e.type === 'pointerup' && out?.drop(item.dataset.id, px, py, e)) return;
    const after = items(box); const before = after[after.indexOf(item) + 1]?.dataset.id || '';
    if (before !== next) save(item.dataset.id, before); else save('', '');
  }
  box.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('[data-id]');
    if (d || e.button || !fingers && e.pointerType !== 'mouse' || !item || e.target.closest('.x') || items(box).length < (out ? 1 : 2)) return;
    const all = items(box);
    d = { id: e.pointerId, item, px: e.clientX, py: e.clientY, x0: e.clientX, y0: e.clientY, touch: e.pointerType !== 'mouse', next: all[all.indexOf(item) + 1]?.dataset.id || '' };
    if (!d.touch) return;
    d.timer = setTimeout(() => { if (d && !d.on) lift(); }, 200);
    // On the touched element itself: it keeps getting the finger's events even when a redraw removes it.
    e.target.addEventListener('touchmove', keep, { passive: false });
  });
  addEventListener('pointermove', (e) => {
    if (!d || e.pointerId !== d.id) return;
    d.px = e.clientX; d.py = e.clientY;
    const far = Math.hypot(d.px - d.x0, d.py - d.y0);
    if (far > 6) d.moved = true;
    if (d.on) return;
    if (!d.touch) { if (far > 5) lift(); return; }
    if (far <= 9) return;
    clearTimeout(d.timer); d = null; // moved before the hold was over: that scrolls
  });
  addEventListener('pointerup', end); addEventListener('pointercancel', end);
  box.addEventListener('touchmove', keep, { passive: false });
  box.addEventListener('contextmenu', (e) => { if (d?.touch) e.preventDefault(); });
  box.addEventListener('click', (e) => { if (performance.now() - dropped < 80) { e.stopPropagation(); e.preventDefault(); } }, true);
}
