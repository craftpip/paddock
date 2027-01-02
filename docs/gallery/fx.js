// Made by scripts/gallery.js from ui/app.js and ui/themes.js: don't edit. The code that draws Paddock's terminal effects, as the app has it.
// `has` is what it needs from the page around it: el, $, themeNow, fxStrength, fxChoice, calm, fontOf, fontChoice.
function paddockFx(has) {
const { el, $, themeNow, fxStrength, fxChoice, calm, fontOf, fontChoice } = has;
// From ui/themes.js
const mixHex = (a, b, x) => `#${[1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - x) + parseInt(b.slice(i, i + 2), 16) * x).toString(16).padStart(2, '0')).join('')}`;
const WARM = '#ffb45c';
function warmed(c, light) {
  const lean = (x, by) => (/^#[0-9a-f]{6}$/i.test(x) ? mixHex(x, WARM, by) : x);
  const w = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, typeof v === 'string' ? lean(v, light ? 0.06 : 0.2) : v]));
  w.background = w.cursorAccent = w.overviewRulerBorder = light ? mixHex(c.background, '#ffe3b3', 0.4) : mixHex(c.background, '#3a2a14', 0.3); w.extendedAnsi = c.extendedAnsi.map((x) => x && lean(x, 0.06));
  return w;
}
// From ui/app.js
const FX = {
  warm: ['Warm', 'tint'], // the theme's own colours, a little warmer (themes.js)
  soft: ['Soft lines', 'lines'],
  matrix: ['Dot matrix', 'dots'], boxes: ['Letter boxes', 'boxes'], ruled: ['Ruled paper', 'ruled'], // a line under each row
  letters: ['Falling letters', 'letters'], // in the terminal's own columns
};
const tiles = new Map();
const PIXELS = {
  'Doto': [0.1, 0.1, 0, 0], 'Bitcount Single': [0.1, 0.1, 0, 0], 'Bitcount Double': [0.1, 0.1, 0, 0], 'Press Start 2P': [0.125, 0.125, 0, 0], 'Departure Mono': [1 / 11, 1 / 11, 0, 0],
  'Monocraft': [1 / 9, 1 / 9, 0, 0], 'Miracode': [1 / 9, 1 / 9, 0, 0], 'Sixtyfour': [0.125, 0.125, 0.007, 0], 'Workbench': [0.0625, 0.125, 0.007, 0], 'VT323': [0.04, 0.08, 0, 0], 'DotGothic16': [0.0741, 0.0741, 0.028, -0.028],
  'Pixelify Sans': [0, 0.104, 0, 0], 'Jersey 10': [0, 0.0663, 0, 0], 'Tiny5': [0, 0.1307, 0, 0], 'Jacquard 12': [0, 0.0663, 0, 0],
};
function baseline(font, size, ch) {
  const mark = el('i'), row = el('div', {}, el('span', {}, 'W', mark));
  row.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;white-space:pre;height:${ch}px;line-height:${ch}px;font-size:${size}px`; row.style.fontFamily = font;
  row.firstChild.style.cssText = 'display:inline-block;height:100%;vertical-align:top'; mark.style.cssText = 'display:inline-block;width:0;height:0';
  document.body.append(row); const y = mark.getBoundingClientRect().bottom - row.getBoundingClientRect().top; row.remove(); return y;
}
function dotRow([pw, ph, ox, oy], em, { cw, ch, cols, font, size }) {
  const d = devicePixelRatio, w = Math.max(1, Math.round(cw * cols * d)), h = Math.max(1, Math.round(ch * d)), base = Math.round(baseline(font, size, ch) * d);
  const key = `row ${w} ${h} ${cols} ${base} ${em} ${pw} ${ph} ${d}`; if (tiles.has(key)) return tiles.get(key);
  const c = el('canvas', { width: w, height: h }), g = c.getContext('2d'), cell = w / cols;
  const y1 = ph * em * d, x1 = pw ? pw * em * d : cell / Math.max(1, Math.round(cell / y1)), thin = (n) => Math.min(n * 0.3, Math.max(1, d));
  const first = (at, step) => at - Math.ceil(at / step) * step; // the last one at or before the edge
  const tx = thin(x1), ty = thin(y1);
  g.beginPath(); // all in one shape, so that crossings aren't darker
  for (let y = first(base - oy * em * d, y1); y < h + ty; y += y1) g.rect(0, y - ty / 2, w, ty);
  for (let i = 0; i < cols; i++) for (let x = first(ox * em * d, x1); x < cell - 0.01; x += x1) if (x > -0.01) g.rect(i * cell + x - tx / 2, 0, tx, h);
  g.fill();
  if (tiles.size > 40) tiles.clear();
  const url = `url(${c.toDataURL()})`; tiles.set(key, url); return url;
}
function fxTile(name, w, h) {
  const key = `${name} ${w} ${h}`; if (tiles.has(key)) return tiles.get(key);
  const u = Math.max(1, Math.round(devicePixelRatio)); const c = el('canvas', { width: w, height: h }), g = c.getContext('2d');
  const cuts = (size) => { const n = Math.max(2, Math.round(size / (3 * u))); return Array.from({ length: n }, (_, i) => Math.round((i * size) / n)); }; // even, and always one on the letter's edge
  if (name === 'lines' || name === 'dots') for (const y of cuts(h)) g.fillRect(0, y, w, u);
  if (name === 'dots') for (const x of cuts(w)) g.fillRect(x, 0, u, h);
  if (name === 'boxes' || name === 'ruled') { g.fillStyle = themeNow().page[8]; g.fillRect(0, h - u, w, u); if (name === 'boxes') g.fillRect(w - u, 0, u, h); }
  if (tiles.size > 40) tiles.clear();
  const url = `url(${c.toDataURL()})`; if (!['boxes', 'ruled'].includes(name)) tiles.set(key, url); return url; // those are in the theme's colour, which can change
}
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZabdefghkmnqrstxyz0123456789{}[]<>=/*+;:$#%&@?!'; const fxLetter = () => LETTERS[Math.floor(Math.random() * LETTERS.length)];
let fxTurning = 0;
function turnLetters() {
  clearInterval(fxTurning); if (fxChoice() !== 'letters' || calm.matches) return;
  fxTurning = setInterval(() => {
    if (document.hidden) return;
    for (const e of document.querySelectorAll('.fx:not(.still)>.letters')) if (e.offsetParent && getComputedStyle(e).visibility === 'visible') e.firstChild.data = e.firstChild.data.replace(/[^\n]/g, fxLetter);
  }, 80);
}
function addFx(box, kind, { cw, ch, x, y, cols, rows, font, size, pixels }) {
  if (!kind) return box.replaceChildren();
  box.style.setProperty('--fx', fxStrength() / 100);
  const d = devicePixelRatio, px = (n) => `${n}px`;
  const fall = (e, high, seconds, from = 0) => { // `high` rows, one row at a time from above the first to below the last
    const steps = rows + high; Object.assign(e.style, { top: px(y - high * ch), height: px(high * ch), animationDuration: `${steps * seconds}s`, animationDelay: `${-from * steps * seconds}s`, animationTimingFunction: `steps(${steps})` }); e.style.setProperty('--way', px(steps * ch)); return e;
  };
  const make = (c) => {
    if (c === 'tint') return el('u', { className: c });
    const n = Math.min(12, Math.ceil(cols / 4));
    if (c === 'letters') return Array.from({ length: n }, (_, i) => { // a letter below the other, each in a letter's place
      const e = fall(el('u', { className: 'letters', textContent: Array.from({ length: 6 }, fxLetter).join('\n') }), 6, 0.09 + Math.random() * 0.12, Math.random());
      Object.assign(e.style, { left: px(x + Math.floor(((i + Math.random()) * cols) / n) * cw), width: px(cw), font: `${size}px ${font}`, lineHeight: px(ch) }); return e; });
    if (c === 'dots' && pixels) { // a font made of pixels: the effect has the same ones
      const e = el('u', { className: c }); Object.assign(e.style, { backgroundImage: dotRow(pixels, size * fontOf[fontChoice()][2] / 100, { cw, ch, cols, font, size }), backgroundSize: `${px(cw * cols)} ${px(ch)}`, backgroundPosition: `${px(x)} ${px(y)}` }); return e;
    }
    const e = el('u', { className: c }); Object.assign(e.style, { backgroundImage: fxTile(c, Math.max(1, Math.round(cw * d)), Math.max(1, Math.round(ch * d))), backgroundSize: `${px(cw)} ${px(ch)}`, backgroundPosition: `${px(x)} ${px(y)}` }); return e;
  };
  box.replaceChildren(...FX[kind][1].split(' ').filter((c) => !calm.matches || c !== 'letters').flatMap(make)); // calm: the device asks for less movement
}
function confetti() {
  if (calm.matches || document.hidden) return;
  const box = el('div', { className: 'fx paper', ariaHidden: 'true' });
  for (let i = 0; i < 24; i++) { const e = el('i', { innerHTML: '<b></b>' }); const at = (k, v) => e.style.setProperty(k, v); at('left', `${(i + Math.random()) / 24 * 100}%`); at('--t', `${(1.3 + Math.random() * 1.2).toFixed(2)}s`); at('--d', `${(Math.random() * 0.4).toFixed(2)}s`); at('--x', `${Math.round(Math.random() * 80 - 40)}px`); at('color', `var(--${['accent', 'good', 'warn', 'bad'][i % 4]})`); box.append(e); }
  $('panes').append(box); setTimeout(() => box.remove(), 3000);
}
return { FX, addFx, confetti, turnLetters, warmed, mixHex };
}
