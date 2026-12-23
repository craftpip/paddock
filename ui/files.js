/* The file explorer: the folders of a device, to look at files, download, upload, move, rename, make and delete.
   A tap opens; the icon, a hold on a phone, or Ctrl and Shift with a mouse select; moving is by dragging onto a folder, or "Move here". */
'use strict';
const files = (() => {
  const $ = (id) => document.getElementById(id);
  const d = $('files'); const list = $('fList');
  const coarse = matchMedia('(pointer:coarse)');
  const SHOW_MAX = 3000; // rows drawn at once; the filter finds the others
  const VIEW_MAX = 32 * 1024 * 1024; // larger ones are downloaded, not shown
  const SORTS = { name: 'Name', time: 'Modified', size: 'Size' };
  const ICONS = {
    dir: '<path d="M2 4.500A1.500 1.500 0 0 1 3.500 3h2.800l1.400 1.600h4.800A1.500 1.500 0 0 1 14 6.100v5.400a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z"/>',
    file: '<path d="M4 2.500h5L12 5.500v8H4z"/><path d="M9 2.500v3h3"/>',
    image: '<rect x="2.500" y="3" width="11" height="10" rx="1.500"/><circle cx="6" cy="6.500" r="1.200"/><path d="M3 12l3.500-3.500 2.500 2.500 1.500-1.500 2.500 2.500"/>',
    video: '<rect x="2" y="3.500" width="9" height="9" rx="1.500"/><path d="M11 7l3-2v6l-3-2"/>',
    audio: '<path d="M6 11.500V3.500l7-1.500v8"/><circle cx="4.500" cy="11.500" r="1.500"/><circle cx="11.500" cy="10" r="1.500"/>',
    code: '<path d="M5.500 4.500L2 8l3.500 3.500M10.500 4.500L14 8l-3.500 3.500"/>',
    archive: '<path d="M4 2.500h5L12 5.500v8H4z"/><path d="M7 4v1M7 6.500v1M7 9h1.500v2H7z"/>',
    text: '<path d="M4 2.500h5L12 5.500v8H4z"/><path d="M6 8h4M6 10.500h4"/>',
    check: '<path d="M3.500 8.300l3 3 6-6.300"/>',
  };
  const KIND = [[/\.(png|jpe?g|gif|webp|avif|bmp|svg|ico|heic)$/i, 'image'], [/\.(mp4|m4v|webm|mov|mkv|avi)$/i, 'video'], [/\.(mp3|wav|ogg|m4a|flac|opus)$/i, 'audio'],
    [/\.(zip|tar|gz|tgz|bz2|xz|7z|rar|zst|deb|rpm)$/i, 'archive'], [/\.(md|txt|log|csv|pdf|docx?|rtf)$/i, 'text'],
    [/\.(js|mjs|cjs|ts|tsx|jsx|py|rs|go|c|h|cc|cpp|hpp|java|kt|rb|php|sh|bash|zsh|fish|lua|swift|cs|json|ya?ml|toml|ini|conf|html?|css|scss|sql|xml|vue|svelte|dart|nix|lock)$/i, 'code']];
  const kind = (e) => (e.dir ? 'dir' : KIND.find(([re]) => re.test(e.name))?.[1] || 'file');
  const icon = (k) => `<svg viewBox="0 0 16 16">${ICONS[k]}</svg>`;

  let dev = ''; let tab = ''; let at = ''; let home = ''; let entries = []; let shown = [];
  let sel = new Set(); let anchor = -1; let cur = -1; let moving = null; let loading = 0; let renaming = null; let noting = 0;
  let hidden = localStorage.getItem('filesHidden') === '1'; let sort = SORTS[localStorage.getItem('filesSort')] ? localStorage.getItem('filesSort') : 'name';

  const join = (dir, name) => (dir === '/' ? `/${name}` : `${dir}/${name}`);
  const pretty = (p) => (home && (p === home || p.startsWith(`${home}/`)) ? `~${p.slice(home.length)}` : p);
  const size = (n) => (n < 1000 ? `${n} B` : n < 1e6 ? `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);
  const when = (t) => {
    if (!t) return '';
    const dt = new Date(t); const now = new Date();
    if (dt.toDateString() === now.toDateString()) return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return dt.toLocaleDateString([], { day: 'numeric', month: 'short', ...(dt.getFullYear() !== now.getFullYear() && { year: 'numeric' }) });
  };
  const picked = () => shown.filter((e) => sel.has(e.name));
  const as = () => (tab ? `&tab=${encodeURIComponent(tab)}` : '');
  const raw = (p, download) => `/api/files/${encodeURIComponent(dev)}/raw?${download ? 'download=1&' : ''}path=${encodeURIComponent(p)}${as()}`;
  const post = (op, body) => api('POST', `files/${encodeURIComponent(dev)}/${op}?${as().slice(1)}`, body);

  function note(text, bad) {
    clearTimeout(noting);
    $('fNote').textContent = text || ''; $('fNote').classList.toggle('bad', !!bad);
    if (text && !bad) noting = setTimeout(() => note(), 5000);
  }

  /** Opens the explorer on a device, in a folder: the last one looked at there when none is given. */
  async function open(device, path, from) {
    dev = device; tab = from || ''; moving = null; sel.clear();
    if (!d.open) d.showModal();
    $('fDevice').textContent = deviceName(device);
    await go(path || localStorage.getItem(`filesAt:${device}`) || '~');
    if (!coarse.matches) list.focus({ preventScroll: true });
  }
  async function go(path, { keep, backing } = {}) {
    const from = at;
    const n = ++loading; const slow = setTimeout(() => n === loading && note('Loading…'), 300);
    try {
      const r = await api('GET', `files/${encodeURIComponent(dev)}/list?path=${encodeURIComponent(path)}${as()}`);
      if (n !== loading) return;
      const moved = r.at !== at; at = r.at; home = r.home; entries = r.entries;
      localStorage.setItem(`filesAt:${dev}`, at);
      if (moved) { $('fFind').value = ''; cur = -1; anchor = -1; list.scrollTop = 0; }
      if (moved && from && !backing && d.open) backSteps.push('files:dir', () => go(from, { backing: true }));
      if (!keep || moved) sel.clear(); else sel = new Set([...sel].filter((x) => entries.some((e) => e.name === x)));
      if (!keep || $('fNote').textContent === 'Loading…') note(); draw();
    } catch (e) { if (n === loading) note(e.message, true); } finally { clearTimeout(slow); }
  }
  const reload = () => go(at, { keep: true });

  function sorted() {
    const q = $('fFind').value.trim().toLowerCase();
    const by = { name: () => 0, time: (a, b) => b.mtime - a.mtime, size: (a, b) => b.size - a.size }[sort];
    const named = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    return entries.filter((e) => (hidden || !e.name.startsWith('.') || q.startsWith('.')) && (!q || e.name.toLowerCase().includes(q)))
      .sort((a, b) => (b.dir - a.dir) || (a.dir && sort === 'size' ? 0 : by(a, b)) || named(a, b));
  }

  function draw() {
    // Where: each folder on the way is a button, and a place to drop on.
    const parts = []; const rel = pretty(at);
    if (rel.startsWith('~')) { parts.push(['~', home]); rel.slice(2).split('/').filter(Boolean).reduce((p, s) => { const next = `${p}/${s}`; parts.push([s, next]); return next; }, home); }
    else { parts.push(['/', '/']); at.split('/').filter(Boolean).reduce((p, s) => { const next = join(p, s); parts.push([s, next]); return next; }, '/'); }
    $('fCrumbs').replaceChildren(...parts.flatMap(([label, p], i) => {
      const b = el('button', { type: 'button', className: 'fCrumb', textContent: label, title: pretty(p) }); b.dataset.path = p;
      if (i === parts.length - 1) b.ariaCurrent = 'location';
      b.onclick = () => (moving || p !== at) && go(p);
      return i && parts[i - 1][1] !== '/' ? [el('span', { className: 'fSep', textContent: '/' }), b] : [b];
    }));
    $('fCrumbs').scrollLeft = $('fCrumbs').scrollWidth;
    $('fUp').disabled = at === '/';
    $('fHidden').ariaPressed = String(hidden); $('fSortName').textContent = SORTS[sort];

    shown = sorted();
    const rows = shown.slice(0, SHOW_MAX).map((e, i) => {
      const k = kind(e); const on = sel.has(e.name);
      const meta = e.dir ? (e.type === 'link' ? 'Link to a folder' : 'Folder') : size(e.size);
      const row = el('div', { className: `fRow${e.dir ? ' dir' : ''}${on ? ' on' : ''}${e.name.startsWith('.') ? ' dot' : ''}`, role: 'option', ariaSelected: String(on), id: `fRow${i}` },
        el('button', { type: 'button', className: `fIco k-${k}`, ariaLabel: `${on ? 'Unselect' : 'Select'} ${e.name}`, tabIndex: -1, innerHTML: icon(on ? 'check' : k) }),
        el('span', { className: 'fName' }, el('span', { className: 'fText', textContent: e.name }), el('small', { textContent: `${meta}${e.mtime ? ` · ${when(e.mtime)}` : ''}` })),
        el('span', { className: 'fSize', textContent: e.dir ? '' : size(e.size) }),
        el('span', { className: 'fTime', textContent: when(e.mtime) }));
      row.dataset.i = i;
      if (e.type === 'link') row.title = 'A link';
      if (!coarse.matches) row.draggable = true;
      return row;
    });
    list.replaceChildren(...rows);
    if (!shown.length) list.append(el('p', { className: 'fEmpty', textContent: $('fFind').value ? 'Nothing here has that in its name.' : entries.length ? 'Only hidden files are here.' : 'This folder is empty.' }));
    if (shown.length > SHOW_MAX) list.append(el('p', { className: 'fEmpty', textContent: `Showing ${SHOW_MAX} of ${shown.length}. Type in Filter to find the others.` }));
    if (cur >= rows.length) cur = rows.length - 1;
    if (cur >= 0) { rows[cur].classList.add('cur'); list.setAttribute('aria-activedescendant', rows[cur].id); } else list.removeAttribute('aria-activedescendant');
    drawBar();
  }
  let choosing = false; // a selection, or a move under way: one Back step that clears it
  function drawBar() {
    const p = picked(); const one = p.length === 1;
    const now = sel.size > 0 || !!moving;
    if (now !== choosing) { choosing = now; if (now) backSteps.push('files:sel', () => { moving = null; sel.clear(); draw(); }); else backSteps.drop('files:sel'); }
    $('fBar').hidden = !p.length || !!moving;
    $('fCount').textContent = one ? p[0].name : `${p.length} selected`;
    $('fRename').disabled = !one;
    $('fMoving').hidden = !moving;
    if (moving) {
      $('fMovingText').textContent = `Move ${moving.paths.length === 1 ? moving.paths[0].split('/').pop() : `${moving.paths.length} items`} to a folder: open it, then Move here.`;
      $('fMoveHere').disabled = at === moving.from;
    }
    d.classList.toggle('picking', p.length > 0);
  }
  /** One row's look, without drawing them all again. */
  function mark(i) {
    const row = list.children[i]; const e = shown[i]; if (!row || !e) return;
    const on = sel.has(e.name); row.classList.toggle('on', on); row.ariaSelected = String(on);
    const ico = row.querySelector('.fIco'); ico.ariaLabel = `${on ? 'Unselect' : 'Select'} ${e.name}`; ico.innerHTML = icon(on ? 'check' : kind(e));
  }
  function select(i, how) { // how: 'toggle', 'only', 'range', 'add'
    const e = shown[i]; if (!e) return;
    if (how === 'only') { sel = new Set([e.name]); anchor = i; draw(); return; }
    if (how === 'range' && anchor >= 0) { const [a, b] = [Math.min(anchor, i), Math.max(anchor, i)]; for (let j = a; j <= b; j++) sel.add(shown[j].name); draw(); return; }
    if (how === 'add') sel.add(e.name); else if (sel.has(e.name)) sel.delete(e.name); else sel.add(e.name);
    anchor = i; mark(i); drawBar();
  }
  function focusRow(i) {
    const rows = list.querySelectorAll('.fRow'); if (!rows.length) return;
    i = Math.max(0, Math.min(rows.length - 1, i));
    rows[cur]?.classList.remove('cur'); cur = i; rows[i].classList.add('cur'); list.setAttribute('aria-activedescendant', rows[i].id);
    rows[i].scrollIntoView({ block: 'nearest' });
  }

  async function activate(e) {
    if (e.dir) return go(join(at, e.name));
    const p = join(at, e.name);
    if (mediaType(e.name)) return viewFile(p, { size: e.size, type: mediaType(e.name) }, dev, raw(p)); // plays as it comes, any size
    if (e.size > VIEW_MAX) { if (await ask(`${e.name} is ${size(e.size)}`, 'That is too large to show here. Download it instead?', 'Download', 'Cancel')) download([p]); return; }
    note(`Opening ${e.name}…`);
    try {
      const r = await fetch(raw(p));
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Couldn't open ${e.name}.`);
      const blob = await r.blob(); note();
      await viewFile(p, new File([blob], e.name, { type: blob.type }), dev);
    } catch (err) { note(err.message, true); }
  }
  function download(paths) {
    paths.forEach((p, i) => setTimeout(() => { const a = el('a', { href: raw(p, true), download: '' }); document.body.append(a); a.click(); a.remove(); }, i * 400));
    note(paths.length > 1 ? `Downloading ${paths.length} items. Folders come as .tar.gz.` : 'Downloading…');
  }
  async function moveTo(to, paths) {
    paths = paths.filter((p) => p !== to);
    if (!paths.length) return;
    note('Moving…');
    try {
      const { results } = await post('move', { to, paths });
      const why = { taken: 'one of that name is there', inside: "it can't go into itself", failed: "it couldn't be moved" };
      const left = results.filter((r) => why[r.how]);
      note(left.length ? `Not moved: ${left.map((r) => `${r.name} (${why[r.how]})`).join(', ')}.` : `Moved ${paths.length === 1 ? paths[0].split('/').pop() : `${paths.length} items`} to ${pretty(to).split('/').pop() || pretty(to)}.`, left.length > 0);
    } catch (err) { note(err.message, true); }
    sel.clear(); await reload();
  }
  async function remove(p) {
    const what = p.length === 1 ? p[0].name : `${p.length} items`;
    const folders = p.some((e) => e.dir);
    if (!await ask(`Delete ${what}?`, `${folders ? 'Folders go with everything in them. ' : ''}Where ${deviceName(dev)} has a trash, they go there. Otherwise they are gone for good.`, 'Delete', 'Keep')) return;
    try {
      const { results } = await post('remove', { paths: p.map((e) => join(at, e.name)) });
      const bad = results.filter((r) => r.how === 'failed' || r.how === 'refused');
      note(bad.length ? `Couldn't delete ${bad.map((r) => r.name.split('/').pop()).join(', ')}.` : results.every((r) => r.how === 'trash') ? `Moved ${what} to the trash.` : `Deleted ${what}.`, bad.length > 0);
    } catch (err) { note(err.message, true); }
    sel.clear(); await reload();
  }
  async function copyPaths(p) {
    const text = p.map((e) => join(at, e.name)).join('\n');
    try { await navigator.clipboard.writeText(text); } catch {
      const t = el('textarea', { value: text }); document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    note(p.length === 1 ? `Copied ${pretty(join(at, p[0].name))}` : `Copied ${p.length} paths.`);
  }
  async function upload(list, to = at) {
    list = [...list]; if (!list.length) return;
    let done = 0; const failed = [];
    for (const f of list) {
      note(`Uploading ${list.length > 1 ? `${done + 1} of ${list.length}: ` : ''}${f.name}…`);
      try {
        const r = await fetch(`/api/files/${encodeURIComponent(dev)}/upload?dir=${encodeURIComponent(to)}&name=${encodeURIComponent(f.name)}${as()}`, { method: 'POST', body: f });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'failed');
        done++;
      } catch (e) { failed.push(`${f.name} (${e.message})`); }
    }
    note(failed.length ? `Couldn't upload ${failed.join(', ')}.` : `Uploaded ${done === 1 ? list[0].name : `${done} files`}${to === at ? '' : ` to ${to.split('/').pop()}`}.`, failed.length > 0);
    await reload();
  }

  /** A name typed in place: in the row for a rename, or in a new row for a new folder. */
  function nameIn(row, value, done) {
    const box = row.querySelector('.fName'); const was = [...box.childNodes];
    const input = el('input', { className: 'fInput', value, ariaLabel: 'Name', spellcheck: false, autocomplete: 'off' });
    box.replaceChildren(input); renaming = input;
    const dot = value.lastIndexOf('.');
    input.focus(); input.setSelectionRange(0, dot > 0 && !row.classList.contains('dir') ? dot : value.length);
    let over = false;
    const finish = async (keep) => {
      if (over) return; over = true; renaming = null;
      const name = input.value.trim();
      if (!keep || !name || name === value && !row.classList.contains('new')) { box.replaceChildren(...was); if (row.classList.contains('new')) row.remove(); list.focus({ preventScroll: true }); return; }
      if (name.includes('/')) { note('A name can\'t have / in it.', true); over = false; renaming = input; input.focus(); return; }
      try { await done(name); } catch (err) { note(err.message, true); }
      await reload(); list.focus({ preventScroll: true });
    };
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); finish(true); } if (e.key === 'Escape') { e.preventDefault(); finish(false); } };
    input.onblur = () => finish(true);
  }
  function rename() {
    const [e] = picked(); if (!e) return;
    const i = shown.indexOf(e); const row = list.children[i]; if (!row) return;
    nameIn(row, e.name, async (name) => { await post('rename', { path: join(at, e.name), name }); sel = new Set([name]); note(`Renamed to ${name}.`); });
  }
  function newFolder() {
    const row = el('div', { className: 'fRow dir new' }, el('span', { className: 'fIco k-dir', innerHTML: icon('dir') }), el('span', { className: 'fName' }), el('span', { className: 'fSize' }), el('span', { className: 'fTime' }));
    list.prepend(row); list.scrollTop = 0;
    nameIn(row, 'New folder', async (name) => { await post('mkdir', { dir: at, name }); sel = new Set([name]); note(`Made ${name}.`); });
  }

  // ---------- pointer, touch and keys
  const rowOf = (t) => t.closest('.fRow:not(.new)');
  list.addEventListener('click', (e) => {
    const row = rowOf(e.target); if (!row || renaming) return;
    const i = +row.dataset.i; const ent = shown[i];
    if (Date.now() - held < 600) return; // the hold that selected it
    if (e.target.closest('.fIco')) return select(i, 'toggle');
    if (e.shiftKey) return select(i, 'range');
    if (e.ctrlKey || e.metaKey) return select(i, 'toggle');
    if (sel.size && coarse.matches) return select(i, 'toggle'); // choosing more on a phone
    focusRow(i); activate(ent);
  });
  // A hold on a phone selects, as does a right-click with a mouse.
  let held = 0; let holdTimer = 0; let holdAt = null;
  list.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || renaming) return;
    const row = rowOf(e.target); if (!row) return;
    holdAt = [e.clientX, e.clientY];
    holdTimer = setTimeout(() => { held = Date.now(); select(+row.dataset.i, 'add'); navigator.vibrate?.(10); }, 450);
  });
  list.addEventListener('pointermove', (e) => { if (holdAt && Math.hypot(e.clientX - holdAt[0], e.clientY - holdAt[1]) > 10) { clearTimeout(holdTimer); holdAt = null; } });
  for (const t of ['pointerup', 'pointercancel']) list.addEventListener(t, () => { clearTimeout(holdTimer); holdAt = null; });
  list.addEventListener('contextmenu', (e) => {
    e.preventDefault(); const row = rowOf(e.target); if (!row || coarse.matches) return;
    const i = +row.dataset.i; if (!sel.has(shown[i].name)) select(i, 'only');
  });
  list.addEventListener('keydown', (e) => {
    if (renaming) return;
    const rows = list.querySelectorAll('.fRow').length; const page = Math.max(1, Math.floor(list.clientHeight / 44) - 1);
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }[e.key];
    if (step) { e.preventDefault(); const to = cur < 0 ? 0 : cur + step; focusRow(to); if (e.shiftKey) select(Math.max(0, Math.min(rows - 1, to)), 'range'); return; }
    if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); focusRow(e.key === 'Home' ? 0 : rows - 1); return; }
    const ent = shown[cur];
    if (e.key === 'Enter' && ent) { e.preventDefault(); activate(ent); return; }
    if (e.key === ' ' && ent) { e.preventDefault(); select(cur, 'toggle'); return; }
    if (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowUp')) { e.preventDefault(); up(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); sel = new Set(shown.map((x) => x.name)); draw(); return; }
    const p = picked().length ? picked() : ent ? [ent] : [];
    if (e.key === 'Delete' && p.length) { e.preventDefault(); remove(p); return; }
    if (e.key === 'F2' && p.length === 1) { e.preventDefault(); sel = new Set([p[0].name]); draw(); rename(); return; }
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) { $('fFind').focus(); } // typing filters
  });
  // Dragging with a mouse: rows onto a folder, a folder on the way, or Up. Files from the computer are uploaded where they are dropped.
  const TYPE = 'application/x-paddock-files';
  list.addEventListener('dragstart', (e) => {
    const row = rowOf(e.target); if (!row) return;
    const i = +row.dataset.i; if (!sel.has(shown[i].name)) select(i, 'only');
    const paths = picked().map((x) => join(at, x.name));
    e.dataTransfer.setData(TYPE, JSON.stringify({ dev, paths })); e.dataTransfer.setData('text/plain', paths.join('\n')); e.dataTransfer.effectAllowed = 'move';
    d.classList.add('dragging');
  });
  list.addEventListener('dragend', () => d.classList.remove('dragging'));
  const targetOf = (t) => {
    const row = t.closest?.('.fRow.dir:not(.new)'); if (row && list.contains(row)) { const e = shown[+row.dataset.i]; if (e && !sel.has(e.name)) return [row, join(at, e.name)]; }
    const crumb = t.closest?.('.fCrumb'); if (crumb) return [crumb, crumb.dataset.path];
    if (t.closest?.('#fUp') && at !== '/') return [$('fUp'), at.replace(/\/[^/]+$/, '') || '/'];
    if (t.closest?.('#fList')) return [list, at];
    return null;
  };
  let over = null;
  const lit = (x) => { if (over !== x) { over?.classList.remove('drop'); over = x; x?.classList.add('drop'); } };
  d.addEventListener('dragover', (e) => {
    const ours = e.dataTransfer.types.includes(TYPE); const theirs = e.dataTransfer.types.includes('Files');
    const t = (ours || theirs) && targetOf(e.target);
    if (!t || (ours && t[1] === at)) { lit(null); return; }
    e.preventDefault(); e.dataTransfer.dropEffect = ours ? 'move' : 'copy'; lit(t[0]);
  });
  d.addEventListener('dragleave', (e) => { if (!d.contains(e.relatedTarget)) lit(null); });
  d.addEventListener('drop', (e) => {
    const t = targetOf(e.target); lit(null); d.classList.remove('dragging'); if (!t) return;
    e.preventDefault();
    const ours = e.dataTransfer.getData(TYPE);
    if (ours) { const { dev: from, paths } = JSON.parse(ours); if (from === dev && t[1] !== at) moveTo(t[1], paths); return; }
    if (e.dataTransfer.files.length) upload(e.dataTransfer.files, t[1]);
  });

  // ---------- the buttons
  const up = () => { if (at !== '/') go(at.replace(/\/[^/]+$/, '') || '/'); };
  $('fUp').onclick = up;
  $('fClose').onclick = () => d.close();
  $('fFind').oninput = () => { cur = -1; draw(); };
  $('fFind').onkeydown = (e) => { if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); list.focus(); focusRow(0); if (e.key === 'Enter' && shown.length === 1) activate(shown[0]); } if (e.key === 'Escape' && $('fFind').value) { e.preventDefault(); e.stopPropagation(); $('fFind').value = ''; draw(); } };
  $('fHidden').onclick = () => { hidden = !hidden; localStorage.setItem('filesHidden', hidden ? '1' : '0'); draw(); };
  $('fSort').onclick = () => { const k = Object.keys(SORTS); sort = k[(k.indexOf(sort) + 1) % k.length]; localStorage.setItem('filesSort', sort); draw(); };
  $('fNew').onclick = newFolder;
  const picker = el('input', { type: 'file', multiple: true, hidden: true }); d.append(picker);
  picker.onchange = () => { const f = [...picker.files]; picker.value = ''; upload(f); };
  $('fUpload').onclick = () => picker.click();
  $('fTerminal').onclick = () => { d.close(); terminalHere(dev, at); };
  $('fClear').onclick = () => { sel.clear(); draw(); };
  $('fDownload').onclick = () => download(picked().map((e) => join(at, e.name)));
  $('fMove').onclick = () => { moving = { paths: picked().map((e) => join(at, e.name)), from: at }; sel.clear(); draw(); };
  $('fMoveCancel').onclick = () => { moving = null; draw(); };
  $('fMoveHere').onclick = async () => { const m = moving; moving = null; drawBar(); await moveTo(at, m.paths); };
  $('fRename').onclick = rename;
  $('fCopy').onclick = () => copyPaths(picked());
  $('fDelete').onclick = () => remove(picked());
  // Escape clears what is chosen first, then closes.
  d.addEventListener('cancel', (e) => {
    if (renaming) { e.preventDefault(); return; }
    if (moving || sel.size) { e.preventDefault(); moving = null; sel.clear(); draw(); }
  });
  d.addEventListener('close', () => { loading++; moving = null; sel.clear(); choosing = false; at = ''; entries = []; list.replaceChildren(); note(); });

  return { open };
})();
