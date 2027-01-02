// The formats of FORMAT.md, as checks. The same file runs in the tool (tools/hub.js) and in the makers on the website.
// Every check gives a list of { bad, field, say, try }: bad false is only a hint; try is a colour that would pass.
export const TYPES = ['theme', 'effect', 'bubble', 'plugin'];
export const PAGE = ['bg', 'side', 'bar', 'raise', 'line', 'text', 'soft', 'muted', 'accent', 'good', 'warn', 'bad'];
export const TERM = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white', 'brightBlack', 'brightRed', 'brightGreen', 'brightYellow', 'brightBlue', 'brightMagenta', 'brightCyan', 'brightWhite'];
export const LICENCES = ['MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'MPL-2.0', 'Zlib', 'Unlicense', 'BSL-1.0', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0', 'LGPL-2.1-only', 'LGPL-2.1-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'GPL-2.0-only', 'GPL-2.0-or-later', 'GPL-3.0-only', 'GPL-3.0-or-later', 'AGPL-3.0-only', 'AGPL-3.0-or-later', 'EUPL-1.2'];
/** What a theme must reach. Contrast as in WCAG; `apart` is the distance in OKLab, where about 0.02 is the least that eyes notice. */
export const LIMITS = { text: 7, quiet: 4.5, textElsewhere: 4.5, elsewhere: 3, term: 4.5, bright: 3, faint: 2.5, apart: 0.04, redGreen: 0.05, same: 0.02, darkest: 0.5, lightest: 0.8 };

const HEX = /^#[0-9a-f]{6}$/i;
const isObject = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const bad = (field, say, more = {}) => ({ bad: true, field, say, ...more });
const hint = (field, say, more = {}) => ({ bad: false, field, say, ...more });
const unknown = (o, known, where = '') => Object.keys(o).filter((k) => !known.includes(k)).map((k) => bad(where + k, `“${k.slice(0, 40)}” isn’t a name this format knows.`));
const plain = (v) => typeof v === 'string' && v.trim() === v && v !== '' && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200b-\u200f\ufeff]/.test(v);
const letters = (v) => [...v].length;
export const goodPath = (p) => typeof p === 'string' && p.length <= 200 && /^[A-Za-z0-9_-][A-Za-z0-9._-]*(\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/.test(p);
export const isBad = (list) => list.some((x) => x.bad);

// ---------- paddock.json
const NEEDED = ['paddock', 'type', 'id', 'name', 'version', 'about', 'file', 'licence'];
const MORE = ['icon', 'screenshots', 'tags', 'needs', 'why'];
export function checkManifest(m) {
  if (!isObject(m)) return [bad('', 'paddock.json must be one JSON object.')];
  const out = unknown(m, [...NEEDED, ...MORE]);
  for (const k of NEEDED) if (m[k] === undefined) out.push(bad(k, `“${k}” is missing.`));
  const check = (k, ok, say) => { if (m[k] !== undefined && !ok(m[k])) out.push(bad(k, say)); };
  check('paddock', (v) => v === 1, '“paddock” must be 1.');
  check('type', (v) => TYPES.includes(v), `“type” must be one of: ${TYPES.join(', ')}.`);
  check('id', (v) => typeof v === 'string' && /^[a-z0-9-]{2,40}$/.test(v), '“id” must be 2 to 40 small letters, digits or dashes.');
  check('name', (v) => plain(v) && letters(v) <= 40, '“name” must be 1 to 40 letters.');
  check('version', (v) => typeof v === 'string' && /^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(v), '“version” must look like 1.2.3.');
  check('about', (v) => plain(v) && letters(v) <= 160, '“about” must be one line of 1 to 160 letters.');
  check('file', goodPath, '“file” must be a path inside the folder.');
  if (goodPath(m.file) && TYPES.includes(m.type) && !m.file.endsWith(m.type === 'plugin' ? '.js' : '.json')) out.push(bad('file', `A ${m.type}’s file must end in ${m.type === 'plugin' ? '.js' : '.json'}.`)); // the website serves it: never as a page
  check('licence', (v) => LICENCES.includes(v), `“licence” must be the SPDX name of a licence that lets others share copies, such as ${LICENCES.slice(0, 3).join(', ')} or CC-BY-4.0.`);
  const picture = (v) => goodPath(v) && /\.(png|webp)$/i.test(v);
  check('icon', picture, '“icon” must be a PNG or WebP inside the folder.');
  check('screenshots', (v) => Array.isArray(v) && v.length <= 6 && v.every(picture) && new Set(v).size === v.length, '“screenshots” must be at most 6 different PNG or WebP files inside the folder.');
  check('tags', (v) => Array.isArray(v) && v.length <= 5 && v.every((t) => typeof t === 'string' && /^[a-z0-9][a-z0-9 -]{0,23}$/.test(t)) && new Set(v).size === v.length, '“tags” must be at most 5 short words in small letters.');
  check('needs', (v) => typeof v === 'string' && /^\d+\.\d+\.\d+$/.test(v), '“needs” must be a Paddock version such as 0.5.0.');
  check('why', (v) => isObject(v) && Object.values(v).every((x) => plain(x) && letters(x) <= 200), '“why” must have one sentence of at most 200 letters for each permission.');
  return out;
}

// ---------- colours
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const light = (h) => { const [r, g, b] = rgb(h).map((v) => linear(v / 255)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const x = light(a), y = light(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
export const oklab = (h) => { const [r, g, b] = rgb(h).map((v) => linear(v / 255)); const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459086 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b); return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
export const distance = (a, b) => { const x = oklab(a), y = oklab(b); return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]); };
export const mix = (a, b, x) => { const p = rgb(a), q = rgb(b); return `#${p.map((v, i) => Math.round(v * (1 - x) + q[i] * x).toString(16).padStart(2, '0')).join('')}`; };
/** The nearest colour, lighter or darker, that reaches `least` on `on`. */
export function nearest(c, on, least) { const to = light(on) < 0.18 ? '#ffffff' : '#000000'; for (let x = 0; x <= 1; x += 0.02) { const t = mix(c, to, x); if (contrast(t, on) >= least) return t; } return to; }
/** How far two themes are apart: the mean distance of their 28 colours. */
export const themesApart = (a, b) => (PAGE.reduce((s, k) => s + distance(a.page[k], b.page[k]), 0) + TERM.reduce((s, k) => s + distance(a.term[k], b.term[k]), 0)) / 28;

// ---------- theme. `others`: [{ name, theme }], the ones already on the Hub
export function checkTheme(t, others = []) {
  if (!isObject(t)) return [bad('', 'A theme must be one JSON object.')];
  const out = unknown(t, ['theme', 'kind', 'page', 'term']);
  if (t.theme !== 1) out.push(bad('theme', '“theme” must be 1.'));
  if (!['dark', 'light'].includes(t.kind)) out.push(bad('kind', '“kind” must be dark or light.'));
  for (const [part, names] of [['page', PAGE], ['term', TERM]]) {
    if (!isObject(t[part])) { out.push(bad(part, `“${part}” with its ${names.length} colours is missing.`)); continue; }
    out.push(...unknown(t[part], names, `${part}.`));
    for (const k of names) if (typeof t[part][k] !== 'string' || !HEX.test(t[part][k])) out.push(bad(`${part}.${k}`, `“${k}” must be a colour such as #1a2b3c.`));
  }
  if (isBad(out)) return out;
  const { page: p, term: m } = t, n = (x) => x.toFixed(1);
  const needs = (field, c, where, on, least) => { const is = contrast(c, on); if (is < least) out.push(bad(field, `“${field.split('.')[1]}” is ${n(Math.floor(is * 10) / 10)}:1 on “${where}”. It needs ${least}:1.`, { try: nearest(c, on, least) })); };
  needs('page.text', p.text, 'bg', p.bg, LIMITS.text);
  for (const k of ['soft', 'muted', 'accent', 'good', 'warn', 'bad']) needs(`page.${k}`, p[k], 'bg', p.bg, LIMITS.quiet);
  for (const on of ['side', 'bar', 'raise']) { needs('page.text', p.text, on, p[on], LIMITS.textElsewhere); for (const k of ['soft', 'muted', 'accent', 'good', 'warn', 'bad']) needs(`page.${k}`, p[k], on, p[on], LIMITS.elsewhere); }
  TERM.forEach((k, i) => { if (i) needs(`term.${k}`, m[k], 'bg', p.bg, k === 'white' || k === 'brightBlack' ? LIMITS.faint : i < 7 ? LIMITS.term : LIMITS.bright); });
  const apart = (x, y, least) => { const d = distance(...[x, y].map((f) => t[f.split('.')[0]][f.split('.')[1]])); if (d < least) out.push(bad(y, `“${x.split('.')[1]}” and “${y.split('.')[1]}” can hardly be told apart (${d.toFixed(3)}, at least ${least}).`, { with: x })); };
  apart('term.red', 'term.green', LIMITS.redGreen); apart('page.good', 'page.bad', LIMITS.redGreen);
  for (let i = 1; i < 7; i++) for (let j = i + 1; j < 7; j++) if (!(i === 1 && j === 2)) apart(`term.${TERM[i]}`, `term.${TERM[j]}`, LIMITS.apart);
  const l = oklab(p.bg)[0];
  if (t.kind === 'dark' && l > LIMITS.darkest) out.push(bad('kind', 'This theme says it is dark, but its background is light.'));
  if (t.kind === 'light' && l < LIMITS.lightest) out.push(bad('kind', 'This theme says it is light, but its background is dark.'));
  for (const o of others) if (themesApart(t, o.theme) < LIMITS.same) out.push(bad('', `It is nearly the same as “${o.name}”.`));
  return out;
}

// ---------- effect and bubble
const number = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const colour = (v) => typeof v === 'string' && (PAGE.includes(v) || HEX.test(v));
function checker(out, o, where) { return (k, ok, say, need = false) => { if (o[k] === undefined ? need : !ok(o[k])) out.push(bad(`${where}.${k}`, `${where}: “${k}” ${say}.`)); }; }
export const PATTERNS = ['fill', 'lines', 'grid', 'dots'];
export function checkEffect(e) {
  if (!isObject(e)) return [bad('', 'An effect must be one JSON object.')];
  const out = unknown(e, ['effect', 'layers']);
  if (e.effect !== 1) out.push(bad('effect', '“effect” must be 1.'));
  if (!Array.isArray(e.layers) || !e.layers.length || e.layers.length > 6) return [...out, bad('layers', '“layers” must be 1 to 6 layers.')];
  e.layers.forEach((l, i) => {
    const where = `Layer ${i + 1}`; if (!isObject(l)) { out.push(bad(where, `${where} must be an object.`)); return; }
    out.push(...unknown(l, ['colour', 'alpha', 'pattern', 'size', 'width', 'angle'], `${where}.`)); const has = checker(out, l, where), tiled = l.pattern !== 'fill';
    has('colour', colour, 'must be a page colour’s name or #rrggbb', true); has('alpha', (v) => number(v, 0, 0.5), 'must be 0 to 0.5', true); has('pattern', (v) => PATTERNS.includes(v), `must be one of: ${PATTERNS.join(', ')}`, true);
    has('size', (v) => number(v, 2, 200), 'must be 2 to 200', tiled); has('width', (v) => number(v, 0.5, 20), 'must be 0.5 to 20', tiled); has('angle', (v) => number(v, 0, 180), 'must be 0 to 180');
    if (tiled && l.width >= l.size) out.push(hint(`${where}.width`, `${where} covers everything: its width is as large as its size.`));
  });
  return out;
}
export const SHAPES = ['circle', 'path', 'water']; export const INPUTS = ['level', 'time', 'travel', 'tilt', 'lean']; export const MOVES = ['x', 'y', 'turn', 'scale', 'alpha']; export const STATES = ['waits', 'hears', 'works', 'speaks']; export const SIDES = ['side', 'above', 'below'];
export function checkBubble(b) {
  if (!isObject(b)) return [bad('', 'A bubble must be one JSON object.')];
  const out = unknown(b, ['bubble', 'back', 'layers']);
  if (b.bubble !== 1) out.push(bad('bubble', '“bubble” must be 1.'));
  if (!colour(b.back)) out.push(bad('back', '“back” must be a page colour’s name or #rrggbb.'));
  if (!Array.isArray(b.layers) || !b.layers.length || b.layers.length > 40) return [...out, bad('layers', '“layers” must be 1 to 40 layers.')];
  const point = (v) => Array.isArray(v) && v.length === 2 && v.every((x) => number(x, -10, 10));
  b.layers.forEach((l, i) => {
    const where = `Layer ${i + 1}`; if (!isObject(l)) { out.push(bad(where, `${where} must be an object.`)); return; }
    const own = { circle: ['at', 'r'], path: ['points', 'open', 'smooth'], water: ['at', 'waves'] }[l.shape]; if (!own) { out.push(bad(`${where}.shape`, `${where}: “shape” must be one of: ${SHAPES.join(', ')}.`)); return; }
    out.push(...unknown(l, ['shape', 'fill', 'line', 'width', 'alpha', 'seen', 'in', 'move', ...own], `${where}.`)); const has = checker(out, l, where);
    if (l.shape === 'circle') { has('at', point, 'must be [x, y]', true); has('r', (v) => number(v, 0, 10), 'must be a radius', true); }
    if (l.shape === 'path') { has('points', (v) => Array.isArray(v) && v.length >= 2 && v.length <= 64 && v.every(point), 'must be 2 to 64 points [x, y]', true); has('open', (v) => typeof v === 'boolean', 'must be true or false'); has('smooth', (v) => typeof v === 'boolean', 'must be true or false'); }
    if (l.shape === 'water') { has('at', (v) => point(v) && v[0] === 0, 'must be [0, height of the surface]', true); has('waves', (v) => Array.isArray(v) && v.length <= 3 && v.every((w) => isObject(w) && Object.keys(w).every((k) => ['high', 'long', 'speed'].includes(k)) && number(w.high, 0, 2) && number(w.long, 0.05, 20) && number(w.speed, -10, 10)), 'must be at most 3 of { high, long, speed }'); }
    if (l.fill === undefined && l.line === undefined) out.push(bad(where, `${where} needs a “fill” or a “line”, or it can’t be seen.`));
    has('fill', colour, 'must be a page colour’s name or #rrggbb'); has('line', colour, 'must be a page colour’s name or #rrggbb'); has('width', (v) => number(v, 0, 2), 'must be 0 to 2'); has('alpha', (v) => number(v, 0, 1), 'must be 0 to 1');
    has('seen', (v) => isObject(v) && Object.entries(v).every(([k, x]) => SIDES.includes(k) && number(x, 0, 1)), 'must have side, above and below, each 0 to 1');
    has('in', (v) => Array.isArray(v) && v.length && v.every((s) => STATES.includes(s)) && new Set(v).size === v.length, `must be some of: ${STATES.join(', ')}`);
    const term = (t) => isObject(t) && Object.keys(t).every((k) => ['by', 'times', 'wave', 'phase'].includes(k)) && INPUTS.includes(t.by) && number(t.times, -1000, 1000) && (t.wave === undefined || (number(t.wave, 0.05, 3600))) && (t.phase === undefined || (t.wave !== undefined && number(t.phase, 0, 1)));
    has('move', (v) => isObject(v) && Object.entries(v).every(([k, x]) => MOVES.includes(k) && Array.isArray(x) && x.length <= 4 && x.every(term)), `must have lists of at most 4 terms { by, times, wave, phase } under ${MOVES.join(', ')}`);
  });
  if (new TextEncoder().encode(JSON.stringify(b)).length > 65536) out.push(bad('', 'A bubble can be 64 KB at most.'));
  if (!isBad(out)) {
    for (const s of STATES.slice(1)) if (!b.layers.some((l) => !l.in || l.in.includes(s))) out.push(hint('in', `Nothing is drawn while it ${s}.`));
    for (const s of SIDES) if (!b.layers.some((l) => (l.seen?.[s] ?? 1) > 0)) out.push(hint('seen', `Nothing is seen from ${s === 'side' ? 'the side' : s}.`));
    if (!b.layers.some((l) => Object.values(l.move || {}).flat().some((t) => t.by === 'level' || t.by === 'travel') || l.shape === 'water')) out.push(hint('move', 'Nothing moves with the voice: use “level” or “travel” somewhere.'));
  }
  return out;
}

// ---------- plugin: its own header, read as Paddock's server does (src/plugins.rs)
export const MAY = ['devices', 'run', 'tabs', 'tabs:own', 'read', 'type', 'notify', 'answer'], MAY1 = ['tabs', 'read', 'type', 'open'];
/** What each permission is called and means, in Paddock's words. `care`: shown in red. */
export const PERMS = {
  devices: ['See your devices', 'Their names, and the names of the agents on them'],
  run: ['Run its scripts on devices you tick', 'A script can do there all that you can. Only the ones shown here, and never changed without asking you', true],
  tabs: ['See your tabs', 'Their names and folders, and whether an agent is working'],
  'tabs:own': ['Open tabs, and read and type only in those', 'It can run any command there, on any of your devices', true],
  read: ['Read your terminals', 'Everything that is written in them', true],
  type: ['Type in your terminals', 'That can run any command on any of your devices', true],
  open: ['Open new tabs', 'A terminal or an agent, on any of your devices'],
  notify: ['Send you notifications', 'At most 4 an hour, always with its name'],
  answer: ['Answer your agents', 'They can read the last text its scripts left for them'],
};
export function readPlugin(code) { // { head, scripts: { name: { about, every, timeout, with, text } }, list }
  const no = (say, field = '') => ({ list: [bad(field, say)] });
  const m = /^\ufeff?\s*\/\*\s*paddock-plugin\s*(\{[\s\S]*?\})\s*\*\//.exec(code); if (!m) return no('This isn’t a Paddock plugin: it doesn’t begin with a paddock-plugin comment.');
  let o; try { o = JSON.parse(m[1]); } catch { return no('The paddock-plugin comment at the top isn’t valid JSON.'); }
  const list = [], api = o.api ?? 1; if (api !== 1 && api !== 2) return no('“api” can be 2 at most.', 'api');
  if (api === 2) list.push(...unknown(o, ['id', 'name', 'version', 'by', 'about', 'api', 'may', 'internet', 'scripts'])); else list.push(hint('api', 'It uses version 1 of the plugin interface. New plugins should have “api”: 2.'));
  if (!/^[a-z][a-z0-9-]{1,39}$/.test(o.id)) list.push(bad('id', 'The plugin’s id must be 2 to 40 small letters, digits or dashes, and begin with a letter.'));
  if (typeof o.name !== 'string' || !o.name.trim()) list.push(bad('name', 'The plugin has no name.'));
  const known = api === 2 ? MAY : MAY1, may = o.may ?? [], net = o.internet ?? [], told = (api === 2 && o.scripts) || {};
  if (!Array.isArray(may) || !may.every((x) => known.includes(x))) return { list: [...list, bad('may', `“may” can only have: ${known.join(', ')}.`)] };
  if (!Array.isArray(net) || net.length > 10 || !net.every((h) => typeof h === 'string' && h.length >= 4 && h.length <= 100 && /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*[a-z0-9]$/.test(h) && !/\.(local|lan|home|internal|localhost|arpa)$/.test(h))) return { list: [...list, bad('internet', '“internet” must be at most 10 full host names, such as api.github.com.')] };
  if (!isObject(told) || Object.keys(told).length > 10) return { list: [...list, bad('scripts', '“scripts” must be at most 10 scripts by name.')] };
  const texts = new Map(); if (api === 2) for (const [, name, text] of code.slice(0, code.lastIndexOf('*/') + 2).replaceAll('\r\n', '\n') /* without the cut, many unclosed ones take seconds */.matchAll(/(?:^|\n)\/\* paddock-script ([a-z][a-z0-9-]{0,29})[ \t]*\n([\s\S]*?)\*\//g)) { if (texts.has(name)) list.push(bad('scripts', `The script “${name}” is there twice.`)); texts.set(name, text.replace(/\*\\(\\*)\//g, '*$1/')); }
  for (const name of texts.keys()) if (!Object.hasOwn(told, name)) list.push(bad('scripts', `The script “${name}” isn’t in “scripts” in the paddock-plugin comment.`));
  const scripts = {}; for (const [name, s] of Object.entries(told)) {
    const say = (t) => list.push(bad('scripts', `The script “${name.slice(0, 40)}” ${t}`)); if (!/^[a-z][a-z0-9-]{0,29}$/.test(name) || !isObject(s)) { say('needs a name of small letters, and what it does.'); continue; }
    if (Object.keys(s).some((k) => !['about', 'every', 'timeout', 'with'].includes(k))) say('says something Paddock doesn’t know: only about, every, timeout and with.');
    if (typeof s.about !== 'string' || !s.about.trim()) say('needs an “about”: what it does, for the user.'); const text = texts.get(name) ?? '';
    if (s.every != null && !(Number.isInteger(s.every) && s.every >= 60 && s.every <= 86400)) say('can run every 60 to 86400 seconds.'); if (s.timeout != null && !(Number.isInteger(s.timeout) && s.timeout >= 1 && s.timeout <= 120)) say('can take 1 to 120 seconds.');
    if (!['sh', 'bash', 'python3', 'node', 'perl'].includes(s.with ?? 'sh')) say('can only run with sh, bash, python3, node or perl.'); if (!text.trim()) say('has no text.'); if (/[\0-\x08\x0b-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)) say('has hidden characters.'); if (new TextEncoder().encode(text).length > 65536) say('is longer than 64 KB.');
    scripts[name] = { about: String(s.about).slice(0, 200), every: s.every ?? null, timeout: s.timeout ?? 60, with: s.with ?? 'sh', text };
  }
  if (api === 2 && !Object.keys(told).length === may.includes('run')) list.push(bad('may', may.includes('run') ? 'A plugin with “run” needs “scripts”.' : 'A plugin with “scripts” needs “run” in “may”.'));
  if (may.includes('answer') && !may.includes('run')) list.push(bad('may', 'A plugin with “answer” needs “run” too.'));
  return { head: { id: o.id, name: o.name, version: String(o.version ?? '1'), by: String(o.by ?? ''), about: String(o.about ?? ''), api, may: known.filter((x) => may.includes(x)), internet: [...new Set(net)].sort() }, scripts, list };
}
/** A plugin against its paddock.json: the same id and version, and a reason for all it asks. */
export function checkPlugin(code, m) {
  const r = readPlugin(code), list = [...r.list]; if (!r.head) return { ...r, list };
  for (const k of ['id', 'version']) if (r.head[k] !== m[k]) list.push(bad(k, `“${k}” is “${r.head[k]}” in the plugin and “${m[k]}” in paddock.json. They must be the same.`));
  const why = isObject(m.why) ? m.why : {}, hosts = r.head.internet; const asks = [...r.head.may, ...(hosts.length ? (hosts.some((h) => Object.hasOwn(why, h)) ? hosts : ['internet']) : [])];
  for (const k of asks) if (!why[k]) list.push(bad('why', `“why” needs a sentence for “${k}”.`));
  for (const k of Object.keys(why)) if (!asks.includes(k)) list.push(bad('why', `“why” explains “${k.slice(0, 40)}”, which the plugin doesn’t ask for.`));
  return { ...r, list };
}

// ---------- what is signed
export const signText = (i) => ['paddock-hub-1', i.key, i.version, i.type, ...[...i.files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => `${f.sha256} ${f.path}`)].map((l) => `${l}\n`).join('');
export const signRemoved = (r) => ['paddock-hub-removed-1', r.key, r.versions, r.on, r.why].map((l) => `${l}\n`).join('');
