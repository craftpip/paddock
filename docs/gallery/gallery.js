// The gallery: draws what data.js has. The effects are drawn by Paddock's own code, in fx.js.
'use strict';
(() => {
  const G = GALLERY, EXTRAS = '../extras/', $ = (id) => document.getElementById(id);
  const el = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const MONO = '"Geist Mono",ui-monospace,Menlo,Consolas,monospace';
  const LICENSES = { 'MIT': 'https://opensource.org/license/mit', 'CC0-1.0': 'https://creativecommons.org/publicdomain/zero/1.0/', 'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0' };
  const license = (id) => (LICENSES[id] ? el('a', { className: 'lic', href: LICENSES[id], textContent: id }) : el('span', { className: 'lic', textContent: id }));
  const hexes = (s) => s.split(' ').map((c) => `#${c}`);
  const themes = G.themes.map((t) => ({ ...t, page: hexes(t.page), term: hexes(t.term) }));
  const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

  // ---------- a word at the bottom, and copying
  let toastEnds = 0;
  function say(text) {
    const t = $('toast'); (document.querySelector('dialog[open]') || document.body).append(t); // a window that is open lies over the page
    t.textContent = text; t.hidden = false; clearTimeout(toastEnds); toastEnds = setTimeout(() => { t.hidden = true; }, 1800);
  }
  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); } catch {
      const a = el('textarea', { value: text, readOnly: true }); a.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
      (document.querySelector('dialog[open]') || document.body).append(a); a.select(); let done = false;
      try { done = document.execCommand('copy'); } catch { /* not here */ }
      a.remove(); if (!done) return say('This browser didn\u2019t let it be copied');
    }
    say(`Copied ${what}`);
  }

  // ---------- a terminal in a theme's colours
  /** Gives an element a theme's colours, under the names Paddock has for them. */
  function dressIn(e, t) {
    G.pageNames.forEach((k, i) => e.style.setProperty(`--${k}`, t.page[i]));
    t.term.forEach((c, i) => e.style.setProperty(`--t${i}`, c));
    e.style.setProperty('--ink', t.kind === 'light' ? '#ffffff' : '#0b111a'); e.style.colorScheme = t.kind;
  }
  const SHORT = ['<span class="k">$</span> npm test', '<span class="c2">✔</span> 12 passed <span class="c1">✖</span> 1 failed', '<span class="c4">●</span> <b>Edit</b> <span class="c6">cart.js</span>', '<span class="del">- total = sum;</span>', '<span class="add">+ total = sum * off;</span>', '<span class="c3">warning</span> <span class="c5">main</span> <span class="m">2m ago</span>'];
  const blocks = (from) => Array.from({ length: 8 }, (_, i) => `<span class="blk" style="background:var(--t${from + i})"></span>`).join('');
  const LONG = ['<span class="c4">~/code/shop</span> <span class="k">$</span> claude', '<span class="k">›</span> <b>Add discount codes to the cart</b>', '', '<span class="c2">●</span> <b>Edit</b> <span class="c6">cart.js</span>', '<span class="del">- total = sum;              </span>', '<span class="add">+ total = sum * (1 - off);  </span>', '', '<span class="c2">●</span> <b>Run</b> node --test', '  <span class="c2">✔</span> a code takes 10% off', '  <span class="c2">✔</span> a wrong code does nothing', '  <span class="c1">✖</span> <span class="c9">an expired code says so</span>', '  <span class="c3">warning:</span> one test is slow', '', '<span class="c5">main</span> <span class="c12">↑1</span>  <span class="c6">cart.js</span> <span class="c13">notes.md</span>  <span class="m">2 minutes ago</span>', '', blocks(0), blocks(8)];
  const SAMPLE = [0, 3, 4, 5, 7, 8, 10, 13].map((i) => LONG[i]); // for the effects: eight rows
  function mini(t) {
    const e = el('span', { className: 'mini', ariaHidden: 'true', innerHTML: `<span class="mt"><span class="on"><i></i>shop</span><span>notes</span></span><span class="tty">${SHORT.join('\n')}</span><span class="ms"><b>Claude</b><span>~/shop</span><span class="dots">${[1, 2, 3, 4, 5, 6].map((n) => `<i style="background:var(--t${n})"></i>`).join('')}</span></span>` });
    dressIn(e, t); return e;
  }
  function large(t) {
    const e = el('div', { className: 'bw', ariaHidden: 'true', innerHTML: `<div class="bt"><span class="on"><i></i>shop</span><span><i style="background:var(--good)"></i>weather</span><span><i style="background:var(--warn)"></i>notes</span></div><div class="bm"><div class="bl"><b>Desktop</b><span class="on">shop</span><b>Server</b><span>weather</span><b>Laptop</b><span>notes</span></div><pre class="tty">${LONG.join('\n')}</pre></div><div class="bs"><b>Claude</b><span>Desktop</span><span>~/code/shop</span></div>` });
    dressIn(e, t); return e;
  }

  // ---------- themes
  const GROUPS = [['work', 'dark', 'Professional, dark'], ['work', 'light', 'Professional, light'], ['fun', 'dark', 'Fun, dark'], ['fun', 'light', 'Fun, light'], ['extra', '', 'Extras', 'More themes, which the next version downloads from this site when you pick one.']];
  const maker = (t) => (t.from ? `after ${t.from.name}` : `by ${t.by || 'Paddock'}`);
  const cards = new Map(); let kind = '';
  const groups = GROUPS.map(([group, k, title, about]) => {
    const list = themes.filter((t) => t.group === group && (!k || t.kind === k)); const count = el('small');
    const grid = el('div', { className: 'grid' }, ...list.map((t) => {
      const b = el('button', { type: 'button', className: 'theme', onclick: () => openTheme(t) }, mini(t), el('span', { className: 'tn', textContent: t.name }), el('span', { className: 'tk', textContent: `${group === 'extra' ? `${t.kind === 'dark' ? 'Dark' : 'Light'}, ` : ''}${maker(t)}` }));
      cards.set(t.id, b); return b;
    }));
    const box = el('div', { className: 'group' }, el('h3', {}, title, count), ...(about ? [el('p', { textContent: about })] : []), grid);
    return { box, list, count };
  });
  $('groups').append(...groups.map((g) => g.box));
  const shown = () => themes.filter((t) => !cards.get(t.id).hidden);
  function sift() {
    const q = $('q').value.trim().toLowerCase();
    for (const t of themes) cards.get(t.id).hidden = !!(kind && t.kind !== kind) || !!(q && ![t.name, t.id, t.kind, t.from?.name, t.group === 'fun' ? 'fun' : t.group === 'extra' ? 'extras' : 'professional'].some((x) => x && x.toLowerCase().includes(q)));
    for (const g of groups) { const n = g.list.filter((t) => !cards.get(t.id).hidden).length; g.box.hidden = !n; g.count.textContent = n; }
    const n = shown().length; $('found').textContent = n === themes.length ? many(n, 'theme') : `${n} of ${themes.length}`; $('none').hidden = !!n;
  }
  $('q').oninput = sift;
  for (const b of document.querySelectorAll('.seg button')) b.onclick = () => { kind = b.dataset.kind; for (const x of document.querySelectorAll('.seg button')) x.ariaPressed = String(x === b); sift(); };
  sift();

  // one theme, large
  let open = null;
  const named = (t) => Object.fromEntries([...G.pageNames.map((k, i) => [k, t.page[i]])]);
  const ansiName = (i) => (i < 8 ? G.ansi[i] : `bright ${G.ansi[i - 8]}`);
  const swatch = (name, c) => el('button', { type: 'button', className: 'sw', title: `Copy ${c}`, onclick: () => copy(c, c) }, el('i', { style: `background:${c}` }), el('span', { textContent: name }), el('code', { textContent: c }));
  function openTheme(t) {
    open = t; $('bigName').textContent = t.name;
    $('bigMeta').textContent = `${t.kind === 'dark' ? 'Dark' : 'Light'} · ${{ work: 'Professional', fun: 'Fun', extra: 'Extras' }[t.group]}`;
    $('bigLook').replaceChildren(large(t));
    const f = t.from; const lic = f ? f.license : t.license || 'MIT';
    $('bigFrom').replaceChildren(...(f ? ['Paddock\u2019s version of ', el('a', { href: f.url, textContent: f.name }), ` by ${f.by}. `, ...(lic ? [license(lic)] : ['No licence stated.']), ...(f.note ? [el('small', { textContent: f.note })] : [])] : [`By ${t.by || 'Paddock'}. `, license(lic)]));
    $('bigPage').replaceChildren(...G.pageNames.map((k, i) => swatch(k, t.page[i])));
    $('bigTerm').replaceChildren(...t.term.map((c, i) => swatch(ansiName(i), c)));
    if (!$('big').open) $('big').showModal();
    $('big').scrollTop = 0;
    try { history.replaceState(null, '', `#theme-${t.id}`); } catch { /* no address here */ }
  }
  const step = (by) => { const list = shown().length ? shown() : themes, i = list.indexOf(open); openTheme(list[(i + by + list.length) % list.length]); };
  $('bigPrev').onclick = () => step(-1); $('bigNext').onclick = () => step(1); $('bigClose').onclick = () => $('big').close();
  $('big').addEventListener('keydown', (e) => { if (e.ctrlKey || e.altKey || e.metaKey) return; if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); } if (e.key === 'ArrowRight') { e.preventDefault(); step(1); } });
  $('big').addEventListener('close', () => { try { history.replaceState(null, '', location.pathname + location.search); } catch { /* no address here */ } });
  for (const d of document.querySelectorAll('dialog')) d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // beside it
  $('copyJson').onclick = () => { const t = open; copy(JSON.stringify({ id: t.id, name: t.name, kind: t.kind, page: named(t), terminal: Object.fromEntries(t.term.map((c, i) => [ansiName(i), c])) }, null, 2), `${t.name} as JSON`); };
  $('copyCss').onclick = () => { const t = open; copy(`:root {\n${[...G.pageNames.map((k, i) => `  --${k}: ${t.page[i]};`), ...t.term.map((c, i) => `  --${ansiName(i).replace(' ', '-')}: ${c};`)].join('\n')}\n}`, `${t.name} as CSS`); };
  const asked = /^#theme-([a-z0-9-]+)$/.exec(location.hash); if (asked && themes.some((t) => t.id === asked[1])) openTheme(themes.find((t) => t.id === asked[1]));

  // ---------- effects: Paddock's own code draws them, here on a sample
  const calm = matchMedia('(prefers-reduced-motion:reduce)');
  let fxTheme = themes[0], strength = 100, lettersSeen = false, stage = null;
  const fx = paddockFx({ el, $: () => stage, themeNow: () => fxTheme, fxStrength: () => strength, fxChoice: () => (lettersSeen ? 'letters' : ''), calm, fontOf: {}, fontChoice: () => '' });
  const ABOUT = {
    warm: 'The theme\u2019s own colours, leaning a little towards a warm light.', soft: 'Fine screen lines across every row.', matrix: 'A fine grid, like a dot matrix screen. With a pixel font it follows the font\u2019s own pixels.',
    boxes: 'A box for each letter, in the theme\u2019s accent colour.', ruled: 'A line under each row, like ruled paper.', letters: 'Letters fall down the terminal\u2019s own columns, and keep changing.',
  };
  /** The terminal's colours as Warm has them: Paddock's `warmed`, on the names used here. */
  function warmIn(e, t) {
    const c = { background: t.page[0], extendedAnsi: [], text: t.page[5], muted: t.page[7], accent: t.page[8], good: t.page[9], warn: t.page[10], bad: t.page[11] }; t.term.forEach((x, i) => { c[`t${i}`] = x; });
    const w = fx.warmed(c, t.kind === 'light');
    for (const [k, v] of Object.entries(w)) if (typeof v === 'string' && !/^(background|cursorAccent|overviewRulerBorder)$/.test(k)) e.style.setProperty(`--${k}`, v);
    e.style.setProperty('--bg', w.background);
  }
  const fxCards = [...G.effects, { id: 'confetti', name: 'Confetti', about: 'Paper falls once when the agent in front of you is done. It goes with any effect, or none.' }].map(({ id, name, about }) => {
    const words = el('pre', { className: 'tty', innerHTML: SAMPLE.join('\n') }), layer = el('div', { className: 'fx' }), sample = el('div', { className: 'sample', ariaHidden: 'true' }, words, layer);
    const c = { id, sample, words, layer, seen: false, thrown: false };
    c.box = el('figure', { className: 'fxc' }, sample, el('figcaption', {}, el('b', { textContent: name }), about || ABOUT[id] || ''), ...(id === 'confetti' ? [el('button', { type: 'button', className: 'btn', textContent: 'Throw it again', onclick: () => throwPaper(c) })] : []));
    return c;
  });
  function throwPaper(c) { stage = c.sample; fx.confetti(); }
  function drawFx(c) {
    dressIn(c.sample, fxTheme); if (c.id === 'warm') warmIn(c.sample, fxTheme);
    if (c.id === 'confetti') return;
    if (!c.seen) return c.layer.replaceChildren(); // out of sight, nothing runs
    const cs = getComputedStyle(c.words), w = el('span', { textContent: 'WWWWWWWWWW' }); c.words.append(w); const cw = w.getBoundingClientRect().width / 10; w.remove();
    const x = parseFloat(cs.paddingLeft), size = parseFloat(cs.fontSize);
    fx.addFx(c.layer, c.id, { cw, ch: parseFloat(cs.lineHeight), x, y: parseFloat(cs.paddingTop), cols: Math.max(1, Math.floor((c.sample.clientWidth - 2 * x) / cw)), rows: SAMPLE.length, font: MONO, size });
  }
  const drawSeen = () => { for (const c of fxCards) drawFx(c); };
  $('fxGrid').append(...fxCards.map((c) => c.box));
  $('fxTheme').append(...themes.map((t) => el('option', { value: t.id, textContent: t.name })));
  $('fxTheme').onchange = () => { fxTheme = themes.find((t) => t.id === $('fxTheme').value); drawSeen(); };
  $('fxPower').oninput = () => { strength = Number($('fxPower').value); $('fxPowerValue').textContent = strength; for (const b of document.querySelectorAll('.fx')) b.style.setProperty('--fx', strength / 100); };
  const sight = new IntersectionObserver((all) => {
    for (const e of all) {
      const c = fxCards.find((x) => x.sample === e.target); c.seen = e.isIntersecting; drawFx(c);
      if (c.id === 'letters') { lettersSeen = c.seen; fx.turnLetters(); }
      if (c.id === 'confetti' && c.seen && !c.thrown) { c.thrown = true; throwPaper(c); }
    }
  }, { rootMargin: '80px' });
  for (const c of fxCards) { dressIn(c.sample, fxTheme); sight.observe(c.sample); }
  let again = 0; new ResizeObserver(() => { again ||= requestAnimationFrame(() => { again = 0; drawSeen(); }); }).observe($('fxGrid'));
  document.fonts?.ready.then(drawSeen); // the letters have their real width only now
  const calmNow = () => { $('calmNote').hidden = !calm.matches; drawSeen(); fx.turnLetters(); }; calm.addEventListener('change', calmNow); $('calmNote').hidden = !calm.matches;

  // ---------- plugins
  $('plugGrid').append(...G.plugins.map((p) => {
    const asks = [...p.may.map((k) => el('li', {}, el('b', { textContent: k }), ` ${G.may[k] || ''}`)), ...(p.internet.length ? [el('li', {}, el('b', { textContent: 'internet' }), ` ${p.internet.join(', ')}`)] : [])];
    const file = URL.createObjectURL(new Blob([p.code], { type: 'text/javascript' }));
    return el('article', { className: 'plug' }, el('h3', { textContent: p.name }), el('span', { className: 'by', textContent: `Version ${p.version}, by ${p.by}` }), el('p', { textContent: p.about }),
      el('ul', {}, ...(asks.length ? asks : [el('li', { textContent: 'Asks for no permissions.' })])),
      el('div', { className: 'acts' }, el('button', { type: 'button', className: 'btn', textContent: 'Copy the code', onclick: () => copy(p.code, `${p.name}\u2019s code`) }), el('a', { className: 'btn', href: file, download: p.file, textContent: `Download ${p.file}` })),
      el('details', {}, el('summary', { textContent: `Read the code (${many(p.code.trim().split('\n').length, 'line')})` }), el('pre', { tabIndex: 0 }, el('code', { textContent: p.code }))));
  }));

  // ---------- wallpapers: the small pictures load when they come in sight, a whole one when it is opened
  const forWhat = (keys) => { const d = keys.some((k) => k.endsWith('dark')), l = keys.some((k) => k.endsWith('light')); return d && !l ? 'For dark themes' : l && !d ? 'For light themes' : ''; };
  function openWall(w) {
    $('picName').textContent = w.name; $('picMeta').replaceChildren(`By ${w.by}. `, license(w.license));
    $('picBody').className = `picBody${w.files.length > 1 ? ' two' : ''}`;
    $('picBody').replaceChildren(...w.files.map((f) => { const src = `${EXTRAS}wallpapers/${f.file}.webp`; return el('figure', {}, el('img', { src, width: 1920, height: 1920, alt: `${w.name}${w.files.length > 1 ? `: ${f.file.replace(/-/g, ' ')}` : ''}` }), el('figcaption', {}, ...(forWhat(f.for) ? [forWhat(f.for)] : []), el('a', { className: 'btn', href: src, download: `${f.file}.webp`, textContent: 'Download' }))); }));
    $('pic').showModal(); $('pic').scrollTop = 0;
  }
  $('picClose').onclick = () => $('pic').close();
  $('wallGrid').append(...G.wallpapers.map((w) => el('button', { type: 'button', className: 'wall', onclick: () => openWall(w) },
    el('img', { loading: 'lazy', width: 760, height: 760, alt: '', src: `${EXTRAS}../img/wall/${w.id}.webp` }), el('b', { textContent: w.name }), el('span', { textContent: `By ${w.by} · ${w.license}${w.files.length > 1 ? ` · ${w.files.length} pictures` : ''}` }))));

  // ---------- credits: whose work the themes are
  const origins = new Map(); for (const t of themes) if (t.from) { if (!origins.has(t.from.url)) origins.set(t.from.url, { ...t.from, here: [], notes: new Set() }); const o = origins.get(t.from.url); o.here.push(t); if (t.from.note) o.notes.add(t.from.note); }
  const after = themes.filter((t) => t.from).length, own = themes.length - after;
  $('creditLead').textContent = `${after} of the themes are Paddock\u2019s versions of colour schemes that other people made and are known for. The names and the ideas are theirs. Some colours were changed to fit Paddock\u2019s page and terminal, so these are not the official ones: for those, go to the projects below.`;
  const pick = (t) => el('a', { href: `#theme-${t.id}`, textContent: t.name, style: 'font-size:inherit;font-weight:inherit', onclick: (e) => { e.preventDefault(); openTheme(t); } });
  $('creditList').append(...[...origins.values()].sort((a, b) => a.name.localeCompare(b.name)).map((o) => el('li', {}, el('a', { href: o.url, textContent: o.name }), ` by ${o.by} `, o.license ? license(o.license) : el('span', { className: 'lic', textContent: 'No licence stated' }),
    el('small', {}, 'Here as ', ...o.here.flatMap((t, i) => [i ? ', ' : '', pick(t)]), '.', ...[...o.notes].map((n) => ` ${n}`)))));
  $('ownLine').replaceChildren(`The other ${own} themes are Paddock\u2019s own, under the MIT licence like the rest of it. The wallpapers were made for Paddock and are in the public domain (CC0). The licences above are those the projects state themselves.`);

  $('nThemes').textContent = themes.length; $('nEffects').textContent = fxCards.length; $('nPlugins').textContent = G.plugins.length; $('nWalls').textContent = G.wallpapers.length;
})();
