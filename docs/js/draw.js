// Draws themes, effects and bubbles: for the website, the makers and the previews. Nothing of an item is ever used as HTML.
import { PAGE, TERM } from './format.js';
export const el = (tag, props = {}, ...kids) => { const { style, data, ...rest } = props; const e = Object.assign(document.createElement(tag), rest); if (style) for (const [k, v] of Object.entries(style)) k.startsWith('--') ? e.style.setProperty(k, v) : (e.style[k] = v); if (data) Object.assign(e.dataset, data); e.append(...kids.flat().filter((k) => k != null && k !== false)); return e; };
export const MIDNIGHT = { theme: 1, kind: 'dark', page: Object.fromEntries('0d131b 111922 151f2a 1e2b39 263443 dde6ee b3c2ce 8b9cac 74b3e3 6cc08c e2b566 e8807e'.split(' ').map((c, i) => [PAGE[i], `#${c}`])), term: Object.fromEntries('2a3542 e07a78 7fbf88 d9b56a 74a9dc b496d4 68b5b8 c9d3dc 66778a ee9a97 9bd2a2 e8cb8c 97c2ea cbb2e4 8acdd0 eef3f7'.split(' ').map((c, i) => [TERM[i], `#${c}`])) };
/** A theme's colours on an element, under the names Paddock uses: --bg and so on, and --t0 to --t15. */
export function wear(e, t) { for (const k of PAGE) e.style.setProperty(`--${k}`, t.page[k]); TERM.forEach((k, i) => e.style.setProperty(`--t${i}`, t.term[k])); e.style.setProperty('--ink', t.kind === 'light' ? '#ffffff' : '#0b111a'); return e; }

// What the sample terminal shows: [class, text] in each line. c1 to c15 are the terminal's colours.
const LINES = [
  [['c2', '~/shop'], ['c8', ' on '], ['c5', 'main'], ['', ' $ claude']], [],
  [['k', '› '], ['', 'Why does the cart forget its items?']], [],
  [['c2', '● '], ['', 'The cart is saved after the page has gone.']],
  [['', '  I save it on each change now.']], [],
  [['b', '  cart.js']],
  [['del', '  - window.onunload = save            ']],
  [['add', '  + cart.on("change", save)            ']], [],
  [['c2', '  ✓ 24 passed'], ['c3', '  1 slow'], ['c1', '  0 failed']],
  [['c4', '  src/cart.js'], ['c6', '  +1 -1'], ['c8', '  2.1 s']],
];
/** Paddock's window in a theme's colours. */
export function paddockWindow(t, { effect = null, strength = 1, small = false } = {}) {
  const dot = (c) => el('i', { style: { background: `var(--${c})` } });
  const tty = el('div', { className: 'pw-tty' }, LINES.map((l) => el('div', {}, l.length ? l.map(([c, s]) => el('span', { className: c, textContent: s })) : '\u00a0')));
  const pane = el('div', { className: 'pw-pane' }, tty); if (effect) pane.append(effectLayer(effect, t, strength));
  const w = el('div', { className: small ? 'pw small' : 'pw', ariaHidden: 'true' },
    el('div', { className: 'pw-tabs' }, el('span', { className: 'on' }, dot('accent'), 'shop'), el('span', {}, dot('good'), 'weather'), el('span', {}, dot('warn'), 'notes')),
    el('div', { className: 'pw-mid' }, el('div', { className: 'pw-side' }, el('b', { textContent: 'Desktop' }), el('span', { className: 'on', textContent: 'shop' }), el('b', { textContent: 'Server' }), el('span', { textContent: 'weather' }), el('b', { textContent: 'Laptop' }), el('span', { textContent: 'notes' })), pane),
    el('div', { className: 'pw-foot' }, el('b', { textContent: 'Claude' }), el('span', { textContent: 'Desktop' }), el('span', { textContent: '~/code/shop' }), el('div', { className: 'pw-dots' }, [1, 2, 3, 4, 5, 6].map((n) => dot(`t${n}`)))));
  return wear(w, t);
}

export const colourOf = (c, t) => (c[0] === '#' ? c : t.page[c]);
/** An effect as a layer over a terminal: one canvas, drawn again when its size changes.
 *  lines: `size` from one to the next, `width` thick, at `angle` 0 they lie flat. grid: the same, both ways. dots: `width` across, `size` apart. */
export function drawEffect(g, w, h, e, t, strength = 1) {
  for (const l of e.layers) {
    g.save(); g.globalAlpha = Math.min(1, l.alpha * strength); g.fillStyle = colourOf(l.colour, t);
    if (l.pattern === 'fill') { g.fillRect(0, 0, w, h); g.restore(); continue; }
    const a = ((l.angle || 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); g.rotate(a);
    const at = [[0, 0], [w, 0], [0, h], [w, h]].map(([x, y]) => [x * c + y * s, y * c - x * s]); const from = [0, 1].map((i) => Math.floor(Math.min(...at.map((p) => p[i])) / l.size) * l.size), to = [0, 1].map((i) => Math.max(...at.map((p) => p[i])));
    g.beginPath(); // one shape, so that crossings aren't darker
    if (l.pattern === 'dots') { for (let y = from[1] - l.size; y <= to[1] + l.size; y += l.size) for (let x = from[0] - l.size; x <= to[0] + l.size; x += l.size) { const cx = x + l.size / 2, cy = y + l.size / 2; g.moveTo(cx + l.width / 2, cy); g.arc(cx, cy, l.width / 2, 0, 7); } }
    else { for (let y = from[1]; y <= to[1]; y += l.size) g.rect(from[0], y, to[0] - from[0], l.width); if (l.pattern === 'grid') for (let x = from[0]; x <= to[0]; x += l.size) g.rect(x, from[1], l.width, to[1] - from[1]); }
    g.fill(); g.restore();
  }
}
export function effectLayer(e, t, strength = 1) {
  const c = el('canvas', { className: 'pw-fx' });
  const draw = () => { const w = c.clientWidth, h = c.clientHeight, d = devicePixelRatio || 1; if (!w) return; c.width = w * d; c.height = h * d; const g = c.getContext('2d'); g.scale(d, d); drawEffect(g, w, h, e, t, strength); };
  new ResizeObserver(draw).observe(c); return c;
}
