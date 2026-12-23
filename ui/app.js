const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
/** The phone's Back button: each step (a window, a folder in Files, a selection) is one entry in the history, and Back undoes the last one.
 *  A step undone another way is taken out: at the top at once, below it when Back reaches it. */
const backSteps = (() => {
  const steps = []; let skip = 0;
  addEventListener('popstate', () => {
    if (skip) { skip--; return; }
    const s = steps.pop(); if (!s) return;
    if (s.dead) { if (steps.length) history.back(); return; }
    s.popping = true; s.undo();
  });
  return {
    push(kind, undo) { steps.push({ kind, undo }); history.pushState({ paddock: steps.length }, ''); },
    /** The last live step of this kind was undone some other way. */
    drop(kind) {
      const i = steps.findLastIndex((x) => x.kind === kind && !x.dead); if (i < 0) return;
      if (i === steps.length - 1) { steps.pop(); skip++; history.back(); } else steps[i].dead = true;
    },
    /** This step and all above it, at once: a window closed with what was done in it. */
    dropFrom(kind) {
      const i = steps.findLastIndex((x) => x.kind === kind); if (i < 0) return;
      const n = steps.length - i; steps.length = i; skip++; history.go(-n);
    },
    has: (kind) => steps.some((x) => x.kind === kind && !x.dead),
  };
})();
const touch = matchMedia('(pointer: coarse)').matches;

let state = { projects: [], tabs: [], devices: [] };
const POP = new URLSearchParams(location.search).get('pop'); // this window shows one popped-out tab
let active = POP || localStorage.getItem('tab') || '';
const held = { ctrl: false, alt: false }; // on-screen Ctrl and Alt, waiting for the next key
const panes = new Map(); // tab id -> Pane, created the first time a tab is shown

async function api(method, url, body) {
  let r;
  try {
    r = await fetch('/api/' + url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  } catch { throw new Error("Can't reach Paddock. Check your connection."); }
  if (r.status === 401) { location.reload(); throw new Error('Signed out.'); }
  const data = await r.json();
  if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
  return data;
}

/** Fades from as visible as it is now, which may be halfway in or not at all. */
function fadeAway(e, then) {
  const now = getComputedStyle(e).opacity;
  e.style.opacity = now; e.dataset.gone = '1';
  return setTimeout(then, now === '0' ? 0 : 400);
}

// ---------- text size, remembered by each browser
const FONT = touch ? { min: 8, max: 20, normal: 12 } : { min: 8, max: 32, normal: 14 };
let fontSize = FONT.normal;
const readFont = () => { fontSize = Math.max(FONT.min, Math.min(FONT.max, parseInt(localStorage.getItem('fontSize'), 10) || FONT.normal)); };
readFont();
function drawFont() {
  for (const p of panes.values()) if (p.term.options.fontSize !== fontSize) { p.term.options.fontSize = fontSize; p.resize(); }
  drawStatus();
}
function setFont(size) {
  size = Math.max(FONT.min, Math.min(FONT.max, Math.round(size)));
  if (size === fontSize) return;
  fontSize = size; localStorage.setItem('fontSize', size); drawFont();
}
addEventListener('storage', (e) => { if (e.key === 'fontSize') { readFont(); drawFont(); } }); // changed in another window

// ---------- themes, remembered by each browser
function drawTheme() {
  paintPage();
  for (const p of panes.values()) { p.term.options.theme = terminalTheme(); p.term.options.minimumContrastRatio = terminalContrast(); }
  drawThemes();
}
function drawThemes() {
  const card = (id, name, looks) => {
    const b = el('button', { className: 'card', ariaPressed: String(themeChoice() === id), onclick: () => { localStorage.setItem('theme', id); drawTheme(); } });
    const look = el('span', { className: 'look' });
    look.style.background = looks.length > 1 ? `linear-gradient(115deg, ${looks[0].page[0]} 50%, ${looks[1].page[0]} 50%)` : looks[0].page[0];
    look.style.border = `1px solid ${looks[0].page[4]}`;
    [[looks[0].page[8], 38], [looks[0].page[5], 72], [looks[0].term[2], 52]].forEach(([c, w]) => { const l = el('i'); l.style.background = c; l.style.width = `${looks.length > 1 ? w * 0.55 : w}%`; look.append(l); });
    b.append(look, name);
    return b;
  };
  const group = (title, cards) => [el('h3', { textContent: title }), el('div', { className: 'cards' }, ...cards)];
  const of = (kind) => THEMES.filter((t) => t.kind === kind).map((t) => card(t.id, t.name, [t]));
  $('themes').replaceChildren(...group('Dark themes', of('dark')), ...group('Light themes', of('light')),
    ...group('Automatic', [card('system', 'Same as device', [THEMES[0], THEMES.find((t) => t.id === 'light')])]));
}
daylight.addEventListener('change', drawTheme);
addEventListener('storage', (e) => { if (e.key === 'theme') drawTheme(); });
$('settingsButton').onclick = () => { hideDrawer(); drawThemes(); $('settings').showModal(); };
$('settingsClose').onclick = () => $('settings').close();
// The installed app on Android opens links in a tab of its own. With this on, they go to the default browser: an intent: link, which Android hands to it.
const android = /Android/i.test(navigator.userAgent);
const linkOut = () => android && localStorage.getItem('linkOut') === '1';
$('linkOut').hidden = !android; $('linkOut').ariaChecked = String(linkOut());
$('linkOut').onclick = () => { localStorage.setItem('linkOut', linkOut() ? '0' : '1'); $('linkOut').ariaChecked = String(linkOut()); };
function openUrl(url) {
  const mine = /^https?:\/\/[^/]+\/#artifact=([0-9a-f]{12})$/.exec(url); // an artifact an agent gave: a tab here
  if (mine) return openArt(mine[1]);
  if (!linkOut()) return window.open(url, '_blank', 'noopener');
  const u = new URL(url);
  el('a', { href: `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=${u.protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end` }).click();
}
$('signOut').onclick = async () => {
  if (!await ask('Sign out?', 'Your terminals keep running.', 'Sign out', 'Cancel')) return;
  try { await api('POST', 'signout', {}); } catch { return; }
  location.reload();
};

// ---------- install as an app. The browser offers it only on a secure address (HTTPS or localhost); elsewhere the button says so.
let offer = null; // the browser's own install question, kept until the button is pressed
const isApp = matchMedia('(display-mode: standalone)');
let untrusted = false; // on Paddock's own certificate, which this browser doesn't trust yet: it offers the certificate before the app
const drawInstall = () => { $('install').hidden = !!POP || untrusted || isApp.matches || !!navigator.standalone; $('certButton').hidden = !!POP || !untrusted; };
// Browsers refuse a service worker on an address whose certificate they don't trust.
if (!POP && location.protocol === 'https:' && navigator.serviceWorker) {
  navigator.serviceWorker.register('/sw.js').catch(async (e) => {
    if (!/SSL|certificate/i.test(e.message)) return;
    try { untrusted = !!(await (await fetch('/api/signin')).json()).ownCert; } catch { /* offline */ }
    drawInstall();
  });
}
const MOD = /Mac/.test(navigator.platform) ? 'metaKey' : 'ctrlKey'; // of the app's own keys, see appKeys()
const appHint = (text, key) => (isApp.matches ? `${text} (${MOD === 'ctrlKey' ? 'Ctrl+' : '⌘'}${key})` : text);
const drawApp = () => { drawInstall(); $('add').title = appHint('New tab', 'T') + (isApp.matches ? `\n${appHint('Reopen closed tab', MOD === 'ctrlKey' ? 'Shift+T' : '⇧T')}` : ''); };
drawApp(); isApp.addEventListener('change', drawApp);
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer = e; drawInstall(); });
addEventListener('appinstalled', () => { offer = null; $('install').hidden = true; });
$('install').onclick = async () => {
  hideDrawer();
  if (offer) { offer.prompt(); offer = null; return; } // an offer works once; the browser sends a new one if it was declined
  $('installHow').textContent = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && /^((?!Chrome|Chromium|CriOS|Firefox|Edg).)*$/.test(navigator.userAgent)
    ? (touch ? 'Press Share in Safari, then Add to Home Screen.' : 'In Safari, choose File, then Add to Dock.')
    : isSecureContext ? "Open the browser's menu and choose Install app or Add to Home screen. If it isn't there, Paddock may already be installed, or this browser can't install apps."
    : `This address (${location.host}) isn't secure, so the browser won't install Paddock as an app. It needs an https:// address.`;
  $('installTitle').textContent = 'Install Paddock'; $('installCert').hidden = true; $('installer').showModal();
};
$('certButton').onclick = () => {
  hideDrawer();
  const ua = navigator.userAgent; const b = (t) => `<b>${t}</b>`;
  $('installTitle').textContent = "Install Paddock's certificate";
  $('installHow').textContent = "This device doesn't trust Paddock's address yet, so the browser warns about it and won't install Paddock as an app. Install the certificate once, and both go away.";
  $('certHow').innerHTML = /Android/.test(ua) ? `Then search Settings for ${b('CA certificate')}, choose ${b('Install a certificate')}, then ${b('CA certificate')}, and pick paddock.crt. Close Paddock and open it again.`
    : /iPhone|iPad/.test(ua) ? `Then open Settings, ${b('Profile Downloaded')}, and install it. After that, turn on Paddock in Settings → General → About → ${b('Certificate Trust Settings')}.`
    : /Macintosh/.test(ua) ? `Then open it, add it to your keychain, double-click ${b('Paddock')} in Keychain Access and set ${b('When using this certificate')} to Always Trust.`
    : /Windows/.test(ua) ? `Then open it, choose ${b('Install Certificate')}, Current User, and put it in ${b('Trusted Root Certification Authorities')}.`
    : `Then in Chrome open Settings → Privacy and security → Security → ${b('Manage certificates')}, and import it under your own authorities, trusted for websites. Restart the browser.`;
  $('installCert').hidden = false; $('installer').showModal();
};
$('installClose').onclick = () => $('installer').close();

const keysShown = () => !$('app').classList.contains('nokeys');
const showKeys = (on) => $('app').classList.toggle('nokeys', !on);
if (touch) showKeys(false); // a tap on the terminal brings them
// On a phone the terminal keeps the focus while the keyboard is closed, with no keyboard asked for, so a dictation app can still type or paste into it.
function keyboard(t, on) {
  t.textarea.inputMode = on ? '' : 'none';
  t.blur(); t.focus(); // the phone looks at inputmode only as the focus arrives
}
// And gets it back whenever it went nowhere: after a menu, the image editor, a question, or a tap on the tab bar.
if (touch) {
  const keep = (typing) => {
    const a = document.activeElement;
    if ((a && a !== document.body) || document.hidden || document.querySelector('dialog:modal') || popped.has(active)) return;
    const t = panes.get(active)?.term; if (!t) return;
    t.textarea.inputMode = typing === true ? '' : 'none'; t.focus(); // without opening the keyboard, unless it was open: as when a tab is held for its menu
  };
  document.addEventListener('focusout', (e) => {
    const typing = !!e.target?.classList?.contains('xterm-helper-textarea') && e.target.inputMode !== 'none' && (!window.visualViewport || innerHeight - visualViewport.height > 120);
    setTimeout(() => keep(typing), 0);
  });
  // Also when Paddock opens or is come back to: then focus was never lost here, so nothing above runs. Again a little later, once the tab is shown.
  const soon = () => { setTimeout(keep, 0); setTimeout(keep, 600); };
  document.addEventListener('visibilitychange', soon); addEventListener('pageshow', soon); addEventListener('focus', soon);
  window.keepFocus = soon;
  // Focus given before any tap may not get an input session from Android: give it again on the first touch, keyboard still closed.
  addEventListener('pointerdown', () => setTimeout(() => {
    const t = panes.get(active)?.term;
    if (t && document.activeElement === t.textarea && t.textarea.inputMode === 'none') { t.blur(); t.focus(); }
  }, 350), { once: true, capture: true });
}

/** Put text on the clipboard. Browsers offer the modern way on secure addresses only. */
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* the old way */ }
  let done = false;
  const put = (e) => { e.clipboardData.setData('text/plain', text); e.preventDefault(); e.stopImmediatePropagation(); done = true; };
  document.addEventListener('copy', put, true);
  try { return document.execCommand('copy') && done; } finally { document.removeEventListener('copy', put, true); }
}

// ---------- one terminal
const PING = '\0\0' + JSON.stringify({ type: 'ping' }); const PONG = '\0\0' + JSON.stringify({ type: 'pong' });
class Pane {
  constructor(tab) {
    this.tab = tab;
    this.host = el('div', { className: 'host' });
    this.note = el('div', { className: 'note', hidden: true });
    this.tip = el('div', { className: 'tip', hidden: true, role: 'status' });
    this.head = el('div', { className: 'head' });
    this.root = el('div', { className: 'pane' }, this.head, this.host, this.note, this.tip);
    this.root.addEventListener('pointerdown', (e) => { if (active !== tab.id && !e.target.closest('.head button')) { active = tab.id; render(); } this.front(); }, true);
    $('panes').append(this.root);
    this.term = new Terminal({
      cursorBlink: true, scrollback: 10000, lineHeight: 1.15, fontSize,
      ...(touch ? { overviewRuler: { width: 1 } } : {}), // no room kept for a scrollbar: you scroll by dragging
      fontFamily: '"Cascadia Code","Fira Code","DejaVu Sans Mono",Menlo,monospace',
      theme: terminalTheme(), minimumContrastRatio: terminalContrast(),
      macOptionClickForcesSelection: true, // Option on a Mac, Shift elsewhere: select here although the program asked for the mouse
    });
    this.fit = new FitAddon.FitAddon();
    this.term.loadAddon(this.fit);
    this.term.open(this.host);
    this.fit.fit();
    this.term.onData((d) => this.type(d));
    this.term.attachCustomKeyEventHandler((e) => {
      // Leave copy (with a selection) and paste to the browser.
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && ['+', '=', '-', '0'].includes(k)) {
        if (e.type === 'keydown') { e.preventDefault(); setFont(k === '0' ? FONT.normal : fontSize + (k === '-' ? -1 : 1)); }
        return false;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'c') {
        // Copy what is selected, or what the program itself just copied: passed on it would stop the program, or empty the line being written.
        // Once only: the next Ctrl+C is for the program again. Ctrl+Shift+C would open the browser's developer tools.
        const text = this.term.getSelection() || (this.copied && Date.now() - this.copied.at < 15000 ? this.copied.text : '');
        if (text || e.shiftKey) {
          if (e.type === 'keydown') { e.preventDefault(); this.copied = null; if (text) { this.copy(text); this.term.clearSelection(); } }
          return false;
        }
      }
      if (e.type === 'keydown' && !['Control', 'Meta', 'Shift', 'Alt'].includes(e.key)) this.copied = null;
      if ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'v') return false;
      return true;
    });
    // The wheel must never turn into arrow keys inside a full-screen program.
    this.term.attachCustomWheelEventHandler(() => this.term.buffer.active.type !== 'alternate');
    this.holdToSelect(); // before the next one: a finger that selects must not scroll
    this.dragToScroll();
    this.zoomText();
    this.takeFiles();
    this.openLinks();
    this.takeCopies();
    if (touch) { this.tapForKeys(); this.catchSetText(); }
    this.watch = new ResizeObserver(() => {
      if (!sizing) return this.resize();
      this.soon ||= setTimeout(() => { this.soon = null; this.resize(); }, 80); // a line is being dragged: not on every step
    });
    this.watch.observe(this.host);
    this.delay = 1000; this.held = ''; this.doubt = false;
    if (popped.has(tab.id)) this.away(); else this.connect();
  }

  /** On a phone a tap shows our keys together with the phone's keyboard; the next tap hides both. */
  /** A tap on the terminal goes round three steps: the keyboard and the extra keys; then the extra keys only; then neither. */
  tapForKeys() {
    let keys = false; let typing = false; // before this tap
    // The keyboard counts as open only when it takes up the screen: Back on the phone may have closed it without telling the page.
    const keyboardUp = () => this.term.textarea.inputMode !== 'none' && document.activeElement === this.term.textarea
      && (!window.visualViewport || innerHeight - visualViewport.height > 120);
    this.host.addEventListener('touchstart', () => { keys = keysShown(); typing = keyboardUp(); }, { capture: true, passive: true });
    this.term.textarea.addEventListener('focus', () => { if (this.term.textarea.inputMode !== 'none') showKeys(true); });
    this.host.addEventListener('click', () => { // only a real tap gets here, not a drag or a pinch
      if (this.onLink) return; // it opened a web address: the keyboard stays as it was
      if (typing) { keyboard(this.term, false); showKeys(true); } // keyboard down, extra keys stay
      else if (keys) { keyboard(this.term, false); showKeys(false); } // nothing
      else { keyboard(this.term, true); showKeys(true); } // both
    });
  }

  /** A dictation app with no input session (as after a reload, before the first tap) may set the text box's text directly, with no key
   *  or input event that xterm reads. Such text is sent from here, once, and the box emptied. Typing, composing and pasting go as before. */
  catchSetText() {
    const ta = this.term.textarea; let seen = ta.value; let keyAt = 0;
    const mark = () => { keyAt = performance.now(); };
    for (const t of ['keydown', 'compositionstart', 'compositionupdate', 'compositionend', 'paste', 'cut']) ta.addEventListener(t, mark, true);
    const look = () => {
      const now = ta.value;
      if (now === seen) return;
      if (performance.now() - keyAt < 400) { seen = now; return; } // xterm's own: it came with a key, a composition or a paste
      const text = now.startsWith(seen) ? now.slice(seen.length) : now;
      ta.value = ''; seen = '';
      if (text && !/[\x00-\x08\x0e-\x1f]/.test(text)) this.type(text.replace(/\r?\n$/, '\r'));
    };
    ta.addEventListener('input', (e) => { if (['insertText', 'insertCompositionText', 'insertFromPaste', 'insertFromDrop', 'deleteContentBackward', 'deleteContentForward'].includes(e.inputType)) { seen = ta.value; mark(); return; } setTimeout(look, 0); });
    setInterval(() => { if (document.activeElement === ta) look(); }, 300); // some ways in give no event at all
  }

  /** A click on a web address opens it here, in this browser: a program in the terminal may run on a device without one. On a file name it shows the file. */
  openLinks() {
    const open = (e, url) => { if (/^https?:\/\//i.test(url)) openUrl(url); else if (/^file:\/\//i.test(url)) this.showFile([url]); };
    let over = false;
    const hover = () => { over = true; }; const leave = () => { over = false; };
    this.term.options.linkHandler = { activate: open, hover, leave, allowNonHttpProtocols: true }; // names with a link behind them
    this.term.registerLinkProvider({ provideLinks: (y, done) => {
      const b = this.term.buffer.active; const first = Math.max(0, y - 13); const rows = [];
      for (let r = first; r < Math.min(b.length, y + 12); r++) {
        const line = b.getLine(r); const cells = [];
        for (let x = 0; x < line.length; x++) { const c = line.getCell(x); cells.push(c.getWidth() ? c.getChars() || ' ' : ''); } // '' is the second half of a wide character
        rows.push({ cells, wrapped: line.isWrapped });
      }
      const at = (p) => ({ x: p.x + 1, y: p.y + first + 1 });
      done(findLinks(rows).map((l) => ({ text: l.url || l.paths[0], range: { start: at(l.start), end: at(l.end) }, activate: l.url ? open : () => this.showFile(l.paths), hover, leave }))
        .filter((l) => l.range.start.y <= y && l.range.end.y >= y));
    } });
    // A program that asked for the mouse must not get this click too, and a tap must not move the focus, which would open the keyboard.
    this.term.element.querySelector('.xterm-screen').addEventListener('mousedown', (e) => {
      this.onLink = over && !e.button;
      if (this.onLink && (this.term.modes.mouseTrackingMode !== 'none' || matchMedia('(pointer:coarse)').matches)) { e.stopPropagation(); e.preventDefault(); }
    });
  }

  /** Full-screen programs (Claude, opencode) select text themselves and hand the copy to the terminal, as OSC 52. Pass it on to this device.
   *  Only right after the user did something here: what a terminal prints must not change the clipboard by itself. */
  takeCopies() {
    let used = 0;
    for (const what of ['pointerdown', 'pointerup', 'keydown']) this.root.addEventListener(what, () => { used = Date.now(); }, { capture: true, passive: true });
    this.term.parser.registerOscHandler(52, (data) => {
      const code = data.slice(data.indexOf(';') + 1);
      if (!code || code === '?' || Date.now() - used > 5000 || !document.hasFocus()) return true; // `?` asks what is on the clipboard: never answered
      let text; try { text = new TextDecoder().decode(Uint8Array.from(atob(code), (c) => c.charCodeAt(0))); } catch { return true; }
      this.copied = { text, at: Date.now() };
      this.copy(text);
      return true;
    });
    // Selecting here copies too, so that it is the same in every tab.
    this.host.addEventListener('pointerdown', (e) => {
      this.copied = null;
      if (e.pointerType !== 'mouse' || e.button) return;
      window.addEventListener('pointerup', () => setTimeout(() => { const text = this.term.getSelection(); if (text.trim()) this.copy(text); }), { once: true }); // also when let go outside
    }, { capture: true, passive: true });
  }
  async copy(text) {
    const ok = await copyText(text);
    this.hint(ok ? 'Copied' : touch ? "The browser didn't allow copying." : "The browser didn't allow copying. Press Ctrl+C.", ok ? 1200 : 5000);
  }

  /** On a phone: hold a word to select it, drag on for more, let go to copy. Also in programs that asked for the mouse. */
  holdToSelect() {
    const screen = this.term.element.querySelector('.xterm-screen');
    let wait; let from = null; let at = null;
    const cell = (t) => {
      const r = screen.getBoundingClientRect(); const within = (n, max) => Math.max(0, Math.min(max - 1, Math.floor(n)));
      return (within((t.clientY - r.top) / r.height * this.term.rows, this.term.rows) + this.term.buffer.active.viewportY) * this.term.cols + within((t.clientX - r.left) / r.width * this.term.cols, this.term.cols);
    };
    const select = (a, b) => this.term.select(a % this.term.cols, Math.floor(a / this.term.cols), b - a + 1);
    const stop = () => { clearTimeout(wait); from = null; };
    this.host.addEventListener('touchstart', (e) => {
      stop(); this.term.clearSelection();
      if (e.touches.length !== 1) return;
      at = { clientX: e.touches[0].clientX, clientY: e.touches[0].clientY };
      wait = setTimeout(() => {
        const n = cell(at); const cols = this.term.cols; const line = this.term.buffer.active.getLine(Math.floor(n / cols));
        const part = (x) => { const c = line?.getCell(x); return !!c && (!c.getWidth() || /[^\s│┃|]/.test(c.getChars())); };
        let a = n % cols; let b = a;
        if (part(a)) { while (a > 0 && part(a - 1)) a--; while (b < cols - 1 && part(b + 1)) b++; }
        from = { a: n - n % cols + a, b: n - n % cols + b };
        select(from.a, from.b); navigator.vibrate?.(10);
      }, 450);
    }, { capture: true, passive: true });
    this.host.addEventListener('touchmove', (e) => {
      const t = e.touches[0];
      if (!from) { if (Math.hypot(t.clientX - at.clientX, t.clientY - at.clientY) > 8) clearTimeout(wait); return; }
      e.preventDefault(); e.stopImmediatePropagation();
      const n = cell(t); select(Math.min(from.a, n), Math.max(from.b, n));
    }, { capture: true, passive: false });
    this.host.addEventListener('touchend', (e) => {
      const text = from && this.term.getSelection(); if (from) e.preventDefault(); // not a tap: the keyboard stays as it is
      stop(); if (text?.trim()) this.copy(text);
    }, { capture: true, passive: false });
    this.host.addEventListener('touchcancel', stop, { capture: true, passive: true });
    if (touch) this.host.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); }, true); // xterm would open the keyboard
  }

  async showFile(paths) {
    const names = paths.flatMap((p) => {
      if (!/^file:/i.test(p)) return [p];
      p = p.replace(/^file:\/\/[^/]*/i, ''); try { p = decodeURIComponent(p); } catch { /* as it is */ }
      return [p, p.replace(/#[^/]*$/, ''), p.replace(/(:\d+)+$/, '')];
    });
    const name = names[0].split('/').pop();
    this.hint(`Opening ${name}…`);
    try {
      let r;
      try { r = await fetch(`/api/tabs/${this.tab.id}/file?${new URLSearchParams([...new Set(names)].map((p) => ['path', p]))}`); } catch { throw new Error("Paddock can't be reached."); }
      if (!r.ok) throw new Error((await r.json()).error);
      if (r.headers.get('X-Folder')) { const { folder } = await r.json(); this.hint(); showFiles(this.tab.device, folder, this.tab.id); return; } // a folder opens in Files
      if (r.headers.get('X-Stream')) { const { stream, size: n } = await r.json(); this.hint(); return viewFile(stream, { size: n, type: mediaType(stream) }, this.tab.device, streamUrl(this.tab.device, stream, this.tab.id)); } // a video plays as it comes
      const file = await r.blob(); this.hint();
      await viewFile(decodeURIComponent(r.headers.get('X-Path')), file, this.tab.device);
    } catch (e) { this.hint(e.message, 5000); }
  }

  /** Pasted or dropped images and files go to the tab's device, and their path is typed in. Claude Code and Codex attach an image by its path. */
  takeFiles() {
    this.root.addEventListener('paste', (e) => {
      const files = [...e.clipboardData.files];
      const text = e.clipboardData.getData('text/plain').trim();
      // Copied text can carry a picture of itself; then the text is what was meant. A file manager adds only the files' own paths.
      if (!files.length || (text && !text.split(/\r?\n/).every((l) => files.some((f) => l.endsWith(f.name) || l.endsWith(encodeURIComponent(f.name)))))) return;
      e.preventDefault(); e.stopPropagation();
      this.addFiles(files);
    }, true);
    const has = (e) => e.dataTransfer?.types.includes('Files');
    this.root.addEventListener('dragover', (e) => { if (has(e)) { this.root.classList.add('over'); this.hint('Drop to add it here'); } });
    this.root.addEventListener('dragleave', (e) => { if (!this.root.contains(e.relatedTarget)) { this.root.classList.remove('over'); this.hint(); } });
    this.root.addEventListener('drop', (e) => {
      this.root.classList.remove('over'); this.hint();
      if (has(e)) this.addFiles([...e.dataTransfer.files]);
    });
  }

  async addFiles(files) {
    let sent = 0;
    for (const [i, file] of files.entries()) {
      let f = file; // sent over its own request: the terminal's connection is only needed for the paste, and is waited for then
      if (painter.editable(f)) { // drawn on, highlighted or cropped first
        f = await painter.edit(f, files.length > 1 ? `Image ${i + 1} of ${files.length}` : 'Edit image', files.length > 1);
        if (!f) continue;
      }
      this.hint(`Adding ${f.type.startsWith('image/') ? 'image' : f.name}${files.length > 1 ? ` ${i + 1} of ${files.length}` : ''}…`);
      try {
        let r;
        try { r = await fetch(`/api/tabs/${this.tab.id}/files?name=${encodeURIComponent(f.name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f }); }
        catch { throw new Error(`Couldn't send ${f.name}.`); }
        const data = await r.json();
        if (!r.ok) throw new Error(data.error);
        if (!await this.live()) throw new Error(`This tab couldn't reconnect. The file is at ${data.path}`);
        if (sent++) this.term.paste(' ');
        this.term.paste(data.path);
      } catch (e) { return this.hint(e.message, 6000); }
    }
    this.hint(); this.term.focus();
  }

  /** A line at the bottom of the terminal. */
  hint(text, ms) {
    clearTimeout(this.hinting);
    this.tip.hidden = !text; this.tip.textContent = text || '';
    if (ms) this.hinting = setTimeout(() => this.hint(), ms);
  }

  /** Ctrl and the wheel, or two fingers, change the text size. */
  zoomText() {
    let turned = 0;
    this.host.addEventListener('wheel', (e) => {
      if (!e.ctrlKey && !e.metaKey) { if (e.deltaY < 0) this.fetchPast(); return; }
      e.preventDefault(); e.stopPropagation();
      turned += e.deltaMode ? e.deltaY * 40 : e.deltaY;
      if (Math.abs(turned) >= 40) { setFont(fontSize - Math.sign(turned)); turned = 0; }
    }, { capture: true, passive: false });
    let from = null;
    const apart = (e) => Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    this.host.addEventListener('touchstart', (e) => { from = e.touches.length === 2 ? { apart: apart(e), size: fontSize } : null; }, { passive: true });
    this.host.addEventListener('touchmove', (e) => {
      if (!from || e.touches.length !== 2) return;
      e.preventDefault(); setFont(from.size * apart(e) / from.apart);
    }, { passive: false });
    this.host.addEventListener('touchend', () => { from = null; }, { passive: true });
  }

  connect() {
    clearTimeout(this.retry); this.retry = null;
    this.ready = false;
    this.old = this.ws;
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = this.ws = new WebSocket(`${proto}://${location.host}/ws/${this.tab.id}?cols=${this.term.cols}&rows=${this.term.rows}&v=${document.documentElement.dataset.v}`);
    if (this.old) this.old.close();
    setTimeout(() => { if (ws === this.ws && !this.ready && ws.readyState < 2 && (this.note.hidden || this.note.dataset.gone)) this.linking(this.lost ? 'Reconnecting…' : 'Connecting…'); }, this.lost ? 1200 : 500); // a quick reconnect shows nothing
    setTimeout(() => { if (ws === this.ws && !this.ready && ws.readyState < 2) ws.onclose({ code: 0 }); }, 15000); // stuck: try a new one
    let first = true;
    ws.onmessage = ({ data }) => {
      if (ws !== this.ws) return;
      this.heard = performance.now();
      if (this.doubt) { this.doubt = false; this.flush(); } // it answered: it is there
      if (data === PONG) return;
      if (first) { first = false; this.term.reset(); }
      if (data.startsWith('\0\0')) {
        const f = JSON.parse(data.slice(2));
        if (f.type === 'history') return this.refill(f.text);
        this.ready = true; this.delay = 1000; this.lost = false; this.doubt = false; this.flush(); this.say(); this.resize(true); drawStatus(); this.front();
        if (active === this.tab.id && !touch && !document.querySelector('dialog:modal')) this.term.focus();
        return;
      }
      this.stale = true;
      this.term.write(data);
    };
    ws.onclose = ({ code }) => {
      if (ws !== this.ws) return;
      this.ready = false; drawStatus();
      if (code === 4004) { this.held = ''; load().catch(() => {}); return this.ended(); }
      if (code === 4401) return location.reload();
      clearTimeout(this.checking); this.checking = null;
      if (code !== 4002 && !this.lost && !document.hidden) { this.lost = true; return this.connect(); } // lost just now: at once, and quietly
      this.linking(code === 4002 ? `Can't reach ${deviceName(this.tab.device)}. Trying again…` : 'Connection lost. Reconnecting…');
      clearTimeout(this.retry); this.retry = setTimeout(() => { this.retry = null; this.connect(); }, this.delay);
      this.delay = Math.min(this.delay * 2, 10000);
    };
  }

  wake() { if (this.retry) { this.delay = 1000; this.connect(); } else if (this.ready) { this.doubt = true; clearTimeout(this.checking); this.checking = null; this.check(1500); } } // typing waits until it answers. Ask anew each time: the last question may be answered already
  /** Resolves true once the connection is there and answers, reconnecting if it must: a phone back from its camera has often lost it. */
  async live(ms = 20000) {
    const end = performance.now() + ms; const wait = () => new Promise((ok) => setTimeout(ok, 50));
    if (this.ready && this.ws?.readyState === 1) {
      const ws = this.ws; const asked = performance.now(); ws.send(PING);
      while (performance.now() < asked + 1500) { if (this.heard > asked) return true; if (ws !== this.ws) break; await wait(); }
      if (ws === this.ws) { this.lost = true; this.connect(); }
    } else if (this.retry) { this.delay = 1000; this.connect(); }
    if (!this.ready) this.hint('Reconnecting…');
    while (performance.now() < end) { if (this.ready && this.ws?.readyState === 1) return true; if (!this.ws && !this.retry) return false; await wait(); }
    return false;
  }
  /** A connection a phone dropped in the background can look open for minutes. Ask, and start a new one when there is no answer. */
  check(wait) {
    const ws = this.ws; if (!this.ready || ws?.readyState !== 1 || this.checking) return;
    const asked = performance.now(); ws.send(PING);
    this.checking = setTimeout(() => { this.checking = null; if (ws === this.ws && !(this.heard > asked)) { this.lost = true; this.connect(); } }, wait);
  }

  /** The tab lives in its own window now. */
  away() {
    clearTimeout(this.retry);
    const ws = this.ws; this.ws = null; this.ready = false;
    if (ws) ws.close();
    this.say('This tab is in its own window.', 'Show window', () => popOut(this.tab));
    this.note.append(el('button', { className: 'btn', textContent: 'Bring it back', onclick: () => channel.postMessage({ type: 'close', id: this.tab.id }) }));
    if (active === this.tab.id) drawStatus();
  }

  ended() {
    this.say('This session has ended.', 'Start new', () => this.restart(false));
    if (this.tab.resumes) this.note.append(el('button', { className: 'btn', textContent: 'Continue last session', onclick: () => this.restart(true) }));
  }

  async restart(resume) {
    this.say('Starting…');
    this.held = ''; // typed into the ended one
    try { await api('POST', `tabs/${this.tab.id}/restart`, { cols: this.term.cols, rows: this.term.rows, continue: resume }); this.connect(); }
    catch (e) { this.say(e.message, 'Try again', () => this.restart(resume)); }
  }

  /** While it connects: the agent's icon, with a light running below it. Another text leaves the movement as it is. */
  linking(text) {
    const on = !this.note.hidden && this.note.querySelector('.linking');
    if (on) { clearTimeout(this.going); delete this.note.dataset.gone; this.note.style.opacity = ''; on.lastChild.textContent = text; return; }
    this.say(' '); this.note.replaceChildren(el('div', { className: 'linking', role: 'status' }, glyph(this.tab), el('i', {}), el('span', { textContent: text })));
  }
  say(text, action, fn) {
    clearTimeout(this.going); delete this.note.dataset.gone;
    if (!text && !this.note.hidden && this.note.querySelector('.linking')) { // connected: it fades away over the terminal
      this.going = fadeAway(this.note, () => { this.note.replaceChildren(); this.say(); }); return;
    }
    this.note.style.opacity = '';
    this.note.hidden = !text;
    this.note.replaceChildren(text || '');
    if (action) this.note.append(el('button', { className: 'btn main', textContent: action, onclick: fn }));
  }

  /** Used here now: the session takes this screen's size. It stays live on the others. */
  front() { if (!document.hidden && active === this.tab.id) this.send('\0\0' + JSON.stringify({ type: 'front' })); }

  /** Typing that can't go yet waits here: while it reconnects, and just after coming back, until the connection has answered. */
  send(s) {
    if (this.ready && this.ws?.readyState === 1 && !this.doubt) return this.ws.send(s);
    if (s.startsWith('\0\0') || !this.ws) return; // its own messages: a new connection sends them again. In another window: typed there
    this.held = (this.held + s).slice(-100000);
    if (this.doubt) this.check(1500);
  }
  flush() {
    if (!this.held || !this.ready || this.ws?.readyState !== 1 || this.doubt) return;
    const s = this.held; this.held = ''; this.ws.send(s);
  }

  type(d) {
    if (d.length === 1 && (held.ctrl || held.alt)) {
      if (held.ctrl && /[a-z@[\\\]^_ ]/i.test(d)) d = String.fromCharCode(d.toUpperCase().charCodeAt(0) & 31);
      if (held.alt) d = '\x1b' + d;
      release();
    }
    this.send(d);
  }

  resize(force) {
    if (!this.host.clientWidth || !this.host.clientHeight) return;
    const { cols, rows } = this.term;
    this.fit.fit();
    if (force || cols !== this.term.cols || rows !== this.term.rows) {
      this.send('\0\0' + JSON.stringify({ type: 'resize', cols: this.term.cols, rows: this.term.rows }));
      if (active === this.tab.id) drawStatus();
    }
  }

  /** Scrolling up from the bottom: get the lines tmux skipped while output was fast. */
  fetchPast() {
    const b = this.term.buffer.active;
    if (!this.stale || b.viewportY < b.baseY || this.term.modes.mouseTrackingMode !== 'none' || Date.now() - (this.fetched || 0) < 2000) return;
    this.stale = false; this.fetched = Date.now();
    this.send('\0\0' + JSON.stringify({ type: 'history' }));
  }

  /** Put tmux's history above the screen and stay where the user has scrolled to. tmux repaints the screen right after. */
  refill(text) {
    if (this.term.modes.mouseTrackingMode !== 'none') return;
    const was = this.term.buffer.active;
    const up = was.baseY - was.viewportY;
    this.term.write('\x1b[0m\x1b[H\x1b[2J\x1b[3J' + text.replace(/\r?\n/g, '\r\n') + '\x1b[0m' + '\r\n'.repeat(this.term.rows), () => {
      this.term.scrollToLine(Math.max(0, this.term.buffer.active.baseY - up));
    });
  }

  dragToScroll() {
    let y = null;
    this.host.addEventListener('touchstart', (e) => { y = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
    this.host.addEventListener('touchmove', (e) => {
      if (y === null) return;
      const line = this.host.clientHeight / this.term.rows;
      const n = Math.trunc((y - e.touches[0].clientY) / line);
      if (n) {
        y -= n * line;
        if (n < 0) this.fetchPast();
        // A program that asked for the mouse (Claude, opencode) keeps its own history: turn the wheel there instead.
        if (this.term.modes.mouseTrackingMode === 'none') this.term.scrollLines(n);
        else for (let i = Math.abs(n); i--;) this.turnWheel(Math.sign(n), e.touches[0]);
      }
      e.preventDefault(); e.stopPropagation();
    }, { passive: false, capture: true });
  }

  turnWheel(way, at) {
    this.term.element.dispatchEvent(new WheelEvent('wheel', { deltaY: way, deltaMode: 1, clientX: at.clientX, clientY: at.clientY, bubbles: true, cancelable: true }));
  }

  dispose() {
    clearTimeout(this.retry); clearTimeout(this.soon);
    const ws = this.ws; this.ws = null; if (ws) ws.close();
    this.watch.disconnect(); this.term.dispose(); this.root.remove();
  }
}

// ---------- artifact tabs: an artifact open among the terminal tabs, kept by this browser. It moves and splits as they do.
const ART_SVG = '<svg viewBox="0 0 16 16"><rect x="2.500" y="2.500" width="11" height="11" rx="2"/><path d="M2.500 6h11M6 6v7.500"/></svg>';
const NIL = new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : NIL), apply: () => NIL, set: () => true }); // an artifact has no terminal: whatever is asked of one does nothing
let artTabs = (() => { try { return JSON.parse(localStorage.getItem('artTabs')) || []; } catch { return []; } })(); // [{ id, slug, name, before }]
const saveArtTabs = () => localStorage.setItem('artTabs', JSON.stringify(artTabs));
/** The terminal tabs with the artifact tabs among them, each before the tab it was put before. */
function withArtTabs(tabs) {
  const out = tabs.filter((t) => !t.art);
  for (const a of artTabs) { const at = out.findIndex((x) => x.id === a.before); out.splice(at < 0 ? out.length : at, 0, { id: a.id, art: a.slug, name: a.name, command: '', device: '', path: '', place: '' }); }
  return out;
}
const artUrl = (m, v) => `/artifacts/${m.slug}/${v.id}/${m.key}/`; // its files load beside it, by relative path
class ArtPane {
  constructor(tab) {
    this.tab = tab; this.term = NIL; this.meta = null; this.at = -1;
    this.head = el('div', { className: 'head' });
    this.frame = this.newFrame('');
    this.root = el('div', { className: 'pane art' }, this.head, this.frame);
    this.root.addEventListener('pointerdown', () => { if (active !== tab.id) { active = tab.id; render(); } }, true);
    $('panes').append(this.root);
    this.refresh();
  }
  newFrame(url) {
    const f = el('iframe', { className: 'artFrame', title: this.tab.name }); f.setAttribute('sandbox', 'allow-scripts allow-forms allow-popups allow-modals allow-downloads'); f.referrerPolicy = 'no-referrer';
    if (url) f.src = url; return f;
  }
  async refresh() {
    let m; try { m = await api('GET', `artifacts/${this.tab.art}`); } catch { this.meta = null; this.draw(); return; }
    const live = !this.meta || this.at === this.meta.versions.length - 1;
    this.meta = m; if (live) this.at = m.versions.length - 1;
    const mine = artTabs.find((a) => a.id === this.tab.id); if (mine && mine.name !== m.title) { mine.name = m.title; saveArtTabs(); load().catch(() => {}); }
    this.draw();
  }
  /** Its page, a fresh frame for each: a browser can bring an old frame's page back from its history and show it under another title. */
  draw() {
    const m = this.meta; const v = m?.versions[this.at]; const url = v ? artUrl(m, v) : '';
    if (this.frame.getAttribute('src') !== (url || null)) { const f = this.newFrame(url); this.frame.replaceWith(f); this.frame = f; }
    if (this.tab.id === active) drawStatus();
    const t = state.tabs.find((x) => x.id === this.tab.id); if (t) drawHead(this, t);
  }
  version(step) { if (!this.meta) return; this.at = Math.max(0, Math.min(this.meta.versions.length - 1, this.at + step)); this.draw(); }
  resize() {} front() {} hint() {} away() {} addFiles() {} fetchPast() {}
  dispose() { this.root.remove(); }
}
// Paddock's keys pressed in an artifact's page come here from it, as if pressed here: the next tab, and the app's own
addEventListener('message', (e) => {
  const k = e.data?.paddockKey; if (!k || typeof k.key !== 'string' || ![...panes.values()].some((p) => p instanceof ArtPane && p.frame.contentWindow === e.source)) return;
  if (!(k.key === 'Tab' || /^[1-9wWtT]$/.test(k.key))) return;
  document.dispatchEvent(new KeyboardEvent('keydown', { key: k.key, code: String(k.code || '').slice(0, 20), ctrlKey: !!k.ctrl, metaKey: !!k.meta, shiftKey: !!k.shift, bubbles: true, cancelable: true }));
});
async function openArt(slug) {
  let m; try { m = await api('GET', `artifacts/${slug}`); } catch (e) { await ask("Can't open that artifact", e.message, 'OK'); return; }
  const id = `a${slug}`;
  if (!artTabs.some((a) => a.id === id)) { // after the tab in front, and the children it has
    const at = state.tabs.findIndex((t) => t.id === active); const group = new Set([active]); let i = at + 1;
    while (at >= 0 && state.tabs[i]?.parent && group.has(state.tabs[i].parent)) group.add(state.tabs[i++].id);
    artTabs.push({ id, slug, name: m.title, before: at < 0 ? '' : state.tabs[i]?.id || '' }); saveArtTabs();
    state.tabs = withArtTabs(state.tabs);
  }
  hideDrawer(); $('artView').close(); show(id); drawArts();
}
function closeArtTab(t) {
  const i = state.tabs.findIndex((x) => x.id === t.id);
  artTabs = artTabs.filter((a) => a.id !== t.id).map((a) => (a.before === t.id ? { ...a, before: state.tabs[i + 1]?.id || '' } : a)); saveArtTabs();
  layout = prune(layout, (id) => id !== t.id);
  if (active === t.id) active = leaves(layout)[0] || (state.tabs[i - 1] || state.tabs[i + 1])?.id || '';
  state.tabs = withArtTabs(state.tabs); render(); drawArts();
}

// A file dropped anywhere must not replace the page.
for (const type of ['dragover', 'drop']) addEventListener(type, (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });

// ---------- tabs in their own windows
/** A pop-up has the icon of its agent, so the windows can be told apart. */
function windowIcon(t) {
  const g = glyph(t); const c = g.style.getPropertyValue('--c'); const color = /^#/.test(c) ? c : '#e6edf3'; const solid = !!g.querySelector('.solid');
  const art = g.innerHTML.replace('<svg ', `<svg x="5" y="5" width="22" height="22" color="${color}" fill="${solid ? color : 'none'}" stroke="${solid ? 'none' : color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" `);
  const href = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#121b26"/>${art}</svg>`)}`;
  const link = document.querySelector('link[rel=icon]'); if (link.href !== href) link.href = href;
}
// The main page and the windows talk over a channel, so this also works after either one is reloaded.
const popped = new Set();
const channel = new BroadcastChannel('paddock');
channel.onmessage = ({ data: { type, id } }) => {
  if (POP) {
    if (type === 'who') channel.postMessage({ type: 'here', id: POP });
    if (id === POP && type === 'close') window.close();
    if (id === POP && type === 'focus') window.focus();
    return;
  }
  if (type === 'switch' && inWindows()) switchMode();
  const p = panes.get(id);
  if (type === 'here' && !popped.has(id)) { popped.add(id); if (p) p.away(); render(); }
  if (type === 'gone' && popped.delete(id)) { if (p) p.connect(); render(); }
};

/** Open the tab's window where it was last time. Kept by tab name, so closing and reopening a project finds it again.
 *  False when the browser blocked it. */
function openWindow(t, nth = 0, spot = null) {
  if (t.art) { const p = panes.get(t.id); const v = p?.meta?.versions[p.at]; return !!window.open(v ? artUrl(p.meta, v) : `/#artifact=${t.art}`, '_blank'); }
  let at = { x: screenX + 60 + (nth % 8) * 44, y: screenY + 60 + (nth % 8) * 36, w: 900, h: 600 };
  try { at = JSON.parse(localStorage.getItem(`window:${t.name}`)) || at; } catch { /* use the default */ }
  if (spot) Object.assign(at, spot);
  const name = `paddock-${t.id}`;
  if (popped.has(t.id)) { channel.postMessage({ type: 'focus', id: t.id }); window.open('', name)?.focus(); return true; }
  if (!window.open(`/?pop=${t.id}`, name, `popup,width=${at.w},height=${at.h},left=${at.x},top=${at.y}`)) return false;
  popped.add(t.id); panes.get(t.id)?.away(); // don't wait for the window to say so
  return true;
}
/** Open windows for these tabs. Until pop-ups are allowed a browser gives one window per click, so ask for another click. */
async function popOut(...list) {
  let left = list.filter((t, i) => !openWindow(t, i));
  while (left.length) {
    render();
    if (!await ask(`The browser blocked ${left.length === 1 ? 'a window' : `${left.length} windows`}`, `To stop this, allow pop-ups for this page: the small icon at the end of the address bar.`, left.length === 1 ? 'Open it' : 'Open next', 'Cancel')) break;
    left = left.filter((t) => state.tabs.some((x) => x.id === t.id) && !openWindow(t, list.indexOf(t)));
  }
  render();
}

// Windows mode, on a computer: every tab lives in its own window, new ones too.
const inWindows = () => !POP && !touch && localStorage.getItem('windows') === '1';
function drawMode() {
  $('popAll').ariaPressed = String(inWindows());
  $('popAll').title = $('popAll').ariaLabel = `${inWindows() ? 'Turn all windows back into tabs' : 'Open all tabs as windows'} (Ctrl+Shift+E)`;
}
function switchMode() {
  if (POP) { channel.postMessage({ type: 'switch' }); return; }
  if (touch) return;
  const on = !inWindows();
  localStorage.setItem('windows', on ? '1' : '0'); drawMode();
  if (on) popOut(...state.tabs.filter((t) => !popped.has(t.id) && !t.art));
  else for (const id of popped) channel.postMessage({ type: 'close', id });
}
addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === 'KeyE') { e.preventDefault(); e.stopPropagation(); if (!e.repeat) switchMode(); }
  // Next and previous tab. Only an installed app gets these keys; in a normal browser window they are the browser's own.
  if (e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'Tab' && !POP && !document.querySelector('dialog:modal')) {
    e.preventDefault(); e.stopPropagation();
    const n = state.tabs.length; const i = state.tabs.findIndex((t) => t.id === active);
    if (n > 1) show(state.tabs[(i + (e.shiftKey ? n - 1 : 1)) % n].id);
  }
  appKeys(e);
}, true);
/** The keys of a browser's tabs, in the installed app: close, new, reopen, and the first to the ninth. On a Mac with Cmd, so Ctrl stays the terminal's. */
let closing = null; let reopening = false;
async function appKeys(e) {
  if (!e[MOD] || e.ctrlKey === e.metaKey || e.altKey || !(isApp.matches || POP)) return;
  const k = e.key.toLowerCase(); const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
  if (e.shiftKey ? k !== 't' || POP : k !== 'w' && (POP || (k !== 't' && !digit))) return;
  e.stopPropagation(); // not for the terminal
  if (POP) return; // the browser closes the window, and the tab goes back
  const open = [...document.querySelectorAll('dialog:modal')].at(-1);
  if (k === 'w' && !open && !state.tabs.length) return; // nothing left to close but the app
  e.preventDefault();
  if (e.repeat) return;
  if (e.shiftKey) { if (!open || open === $('menu')) reopen(); return; }
  if (open) { if (k === 'w') open.close(); return; }
  if (k === 't') return openMenu();
  if (digit) { const t = state.tabs[digit - 1] || (digit === '9' && state.tabs.at(-1)); if (t) show(t.id); return; }
  const t = state.tabs.find((x) => x.id === active);
  if (!t || closing) return;
  closing = closeTab(t);
  try { await closing; } finally { closing = null; }
  if (!inWindows() && !document.querySelector('dialog:modal')) panes.get(active)?.term.focus(); // type on in the next one
}
/** Bring back the tab that was closed last, here or on another screen. */
async function reopen() {
  if (reopening) return;
  reopening = true;
  try {
    await closing; // still on its way out
    const size = panes.get(active)?.term || { cols: 120, rows: 32 };
    const t = await api('POST', 'tabs/reopen', { cols: size.cols, rows: size.rows });
    $('menu').close(); active = t.id; await load(); show(t.id);
  } catch (e) {
    if ($('menu').open) $('menuErr').textContent = e.message; else if (panes.get(active)) panes.get(active).hint(e.message, 4000); else ask("Can't reopen it", e.message, 'OK');
  } finally { reopening = false; }
}
// In every dialog Enter presses the main button, and Escape closes it (the browser does that). Another button you moved to yourself is pressed instead.
addEventListener('keydown', (e) => {
  const d = [...document.querySelectorAll('dialog:modal')].at(-1);
  if (e.key !== 'Enter' || !d || e.defaultPrevented || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const at = document.activeElement;
  if (at?.matches('input')) return; // its form does it
  if (e.repeat) return e.preventDefault(); // still held from before the dialog came
  if (d.contains(at) && at.matches('a,button:not([aria-pressed=true])')) return;
  e.preventDefault(); d.querySelector('[data-main] .open, .foot .btn.main')?.click();
});
$('popAll').onclick = switchMode;
drawMode();

if (POP) {
  $('app').classList.add('pop');
  const remember = () => {
    const t = state.tabs.find((x) => x.id === POP);
    if (t && innerWidth > 100) localStorage.setItem(`window:${t.name}`, JSON.stringify({ x: screenX, y: screenY, w: innerWidth, h: innerHeight }));
  };
  setInterval(remember, 1000); // there is no event for a moved window
  addEventListener('pagehide', () => { remember(); channel.postMessage({ type: 'gone', id: POP }); });
  channel.postMessage({ type: 'here', id: POP });
} else channel.postMessage({ type: 'who' });
$('pop').onclick = () => { const t = state.tabs.find((x) => x.id === active); if (t) popOut(t); };

// ---------- tabs
const deviceName = (id) => state.devices.find((d) => d.id === id)?.name || id;
const where = (p) => (p.art ? `Artifact: ${p.name}` : [deviceName(p.device), p.path, p.command].filter(Boolean).join(' · '));

const CROSS = '<svg viewBox="0 0 12 12"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7"/></svg>';
const PENCIL = '<svg viewBox="0 0 16 16"><path d="M3 13l.7-3L10.5 3.2l2.3 2.3L6 12.3z"/></svg>';
/** The icon for what runs in a tab or project: an agent, a plain shell, or some other command. */
function glyph({ command, art }) {
  if (art) { const g = el('span', { className: 'glyph', innerHTML: ART_SVG }); g.ariaHidden = 'true'; return g; }
  const name = command.trim().split(/\s+/)[0].split('/').pop();
  return icon(Object.hasOwn(COLORS, name) ? name : name ? 'command' : 'shell');
}
/** A device's initial, or as many letters as it takes to tell it from the others: H, but Me and Ma. */
function initials(id) {
  const name = deviceName(id); const others = state.devices.filter((d) => d.id !== id).map((d) => d.name.toLowerCase());
  let n = 1;
  while (n < 3 && n < name.length && others.some((o) => o.startsWith(name.slice(0, n).toLowerCase()))) n++;
  return name[0].toUpperCase() + name.slice(1, n);
}
/** A project's letters: Pa for paddock, MS for medu-server, and one more where two projects would get the same. */
function projectLetters(name) {
  const code = (s, more) => {
    const words = s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    if (words.length < 2) { const w = words[0] || s; return w[0].toUpperCase() + w.slice(1, 2 + more); }
    return words.slice(0, 3).map((w) => w[0].toUpperCase()).join('') + words[Math.min(words.length, 3) - 1].slice(1, 1 + more);
  };
  const others = state.projects.map((p) => p.name).filter((o) => o.toLowerCase() !== name.toLowerCase());
  let more = 0;
  while (more < 3 && others.some((o) => code(o, more).toLowerCase() === code(name, more).toLowerCase())) more++;
  return code(name, more);
}
/** A tab's icon, with its device's letters on the corner. */
function tabGlyph(t) { const g = glyph(t); if (!t.art) g.dataset.device = initials(t.device); return g; }
const deviceIcon = (id) => icon(state.devices.find((d) => d.id === id)?.icon);

/** The sidebar's order: latest activity first, also between devices. It waits while you are pointing at it, so nothing moves away from under the mouse. */
let order = [];
function setOrder(recent) {
  if (!recent || recent.join() === order.join()) return false;
  if (order.length && (!touch && $('tree').matches(':hover') || beside || $('tree').querySelector(':focus-visible'))) return false;
  order = recent; return true;
}
/** Every open tab has a row in the sidebar: one outside any project is under its device's home folder, or the folder it is in. */
function rowsOf() {
  const others = new Map();
  for (const t of state.tabs) {
    if (others.has(t.place) || state.projects.some((p) => p.id === t.place)) continue;
    const home = t.place === `home:${t.device}`;
    others.set(t.place, { id: t.place, device: t.device, path: home ? '~' : t.path, name: home ? 'Home folder' : t.path.replace(/\/+$/, '').split('/').pop() || t.path, loose: true });
  }
  return [...state.projects, ...others.values()];
}
/** A home folder: ~, /home/<name>, /root or /Users/<name>. */
const atHome = (path) => /^(~|\/home\/[^/]+|\/root|\/Users\/[^/]+)\/*$/.test(path || '');
function drawTree(now) {
  const rows = [];
  const place = (p) => { const n = order.indexOf(p.id); return n < 0 ? order.length : n; };
  const all = rowsOf().sort((a, b) => place(a) - place(b));
  const first = (d) => { const n = all.findIndex((p) => p.device === d.id); return n < 0 || place(all[n]) === order.length ? order.length : n; };
  for (const d of [...state.devices].sort((a, b) => first(a) - first(b))) {
    const list = all.filter((p) => p.device === d.id);
    if (list.length) rows.push(el('div', { className: 'device' }, deviceIcon(d.id), d.name));
    for (const p of list) {
      const open = state.tabs.filter((t) => t.place === p.id);
      const item = el('div', { className: 'item', title: open.length ? '' : where(p) }, // with tabs open, its list says where
        el('button', { className: 'go', onclick: () => { hideDrawer(); choose(p.device, p.loose ? '' : p.id); openMenu(); } }, ...(p.loose || atHome(p.path) ? [icon(atHome(p.path) ? 'home' : 'folder')] : []), el('span', { textContent: p.name })));
      if (open.length || p.resumes) item.append(el('button', { className: 'act cont', ariaLabel: `Continue ${p.name}`, onclick: () => { hideDrawer(); continueProject(p); } }, el('span', { textContent: 'Continue' })));
      if (!p.loose) item.append(el('button', { className: 'act', innerHTML: PENCIL, title: 'Edit', ariaLabel: `Edit ${p.name}`, onclick: () => edit(p, true) }));
      if (open.length) item.append(el('span', { className: 'live' }, ...open.slice(0, 3).map(glyph), ...(open.length > 3 ? [`+${open.length - 3}`] : [])));
      if (now && now.place === p.id) item.dataset.on = '';
      item.dataset.project = p.id;
      if (!touch) item.oncontextmenu = (e) => projectMenu(e, p);
      if (open.length) { item.dataset.tabs = open.map((t) => t.id).join(' '); addLight(item, open[0].id); }
      rows.push(item);
    }
  }
  $('tree').replaceChildren(...(rows.length ? rows : [el('p', { textContent: 'No projects yet. Press + to add one.' })]));
  drawBeside();
}

// Beside a project in the sidebar: its open tabs, to go to one. It comes with the mouse, or with → on the keyboard.
let beside = ''; let besideSoon = 0;
function drawBeside() {
  const box = $('beside'); const p = beside && rowsOf().find((x) => x.id === beside);
  const item = p && $('tree').querySelector(`[data-project="${beside}"][data-tabs]`);
  if (!item) { beside = ''; box.hidden = true; return; }
  const had = box.contains(document.activeElement) && document.activeElement.closest('[data-id]')?.dataset.id;
  box.replaceChildren(el('p', { textContent: where(p) }), ...state.tabs.filter((t) => t.place === p.id).map((t) => {
    const row = el('div', { className: 'project' }, glyph(t),
      el('button', { className: 'open', onclick: () => { hideBeside(); hideDrawer(); goTo(t); } }, t.name, el('span', { textContent: t.agentName || '' })));
    row.dataset.id = t.id;
    if (t.parent && state.tabs.some((x) => x.id === t.parent)) row.classList.add('child'); // under the tab whose agent opened it
    if (t.id === active) { row.dataset.on = ''; row.querySelector('.open').ariaCurrent = 'page'; }
    addLight(row);
    return row;
  }));
  box.ariaLabel = `Open tabs of ${p.name}`; box.hidden = false;
  const r = item.getBoundingClientRect();
  box.style.left = `${Math.min($('side').getBoundingClientRect().right - 1, innerWidth - box.offsetWidth - 6)}px`; // over the sidebar's line, so the two are one
  box.style.top = `${Math.max(6, Math.min(r.top - 5, innerHeight - box.offsetHeight - 6))}px`;
  if (had) box.querySelector(`[data-id="${had}"] .open`)?.focus();
}
function hideBeside() { clearTimeout(besideSoon); beside = ''; $('beside').hidden = true; }
function besideOf(id, wait) { clearTimeout(besideSoon); besideSoon = setTimeout(() => { if (id === beside) return; beside = id; drawBeside(); drawWork(); }, wait); }
$('tree').addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse' || e.buttons) return;
  besideOf(e.target.closest('[data-tabs]')?.dataset.project || '', beside ? 180 : 90); // slow enough to cross a neighbour on the way to the list
});
for (const x of ['tree', 'beside']) $(x).addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') besideOf('', 220); });
$('beside').addEventListener('pointerenter', () => clearTimeout(besideSoon));
$('tree').addEventListener('pointerdown', hideBeside); $('tree').addEventListener('scroll', hideBeside);
$('tree').addEventListener('keydown', (e) => {
  const id = e.key === 'ArrowRight' && e.target.closest('[data-tabs]')?.dataset.project; if (!id) return;
  e.preventDefault(); clearTimeout(besideSoon); beside = id; drawBeside(); drawWork(); $('beside').querySelector('.open').focus();
});
$('beside').addEventListener('keydown', (e) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; const all = [...$('beside').querySelectorAll('.open')];
  if (step) { e.preventDefault(); all.at((all.indexOf(document.activeElement) + step) % all.length).focus(); }
  if (e.key === 'ArrowLeft' || e.key === 'Escape') { e.preventDefault(); const id = beside; hideBeside(); $('tree').querySelector(`[data-project="${id}"] .go`)?.focus(); }
});
$('beside').addEventListener('focusout', (e) => { if (e.relatedTarget && !$('beside').contains(e.relatedTarget)) hideBeside(); });

// ---------- right-click menus: on a tab, a new chat with its agent or another; on a project, a new chat with the agent used there last.
async function agentsOf(deviceId) {
  if (!agents.has(deviceId)) agents.set(deviceId, await api('GET', `agents/${deviceId}`));
  return agents.get(deviceId);
}
const hideCtx = () => { $('ctx').hidden = true; };
/** A row of the menu: it opens a new tab with agent `a` in `place`. */
function ctxRow(place, a, text, note, after = active) {
  return el('div', { className: 'project' }, glyph(a), el('button', { className: 'open', role: 'menuitem', onclick: async () => {
    hideCtx(); hideDrawer();
    try { await openTab(place, a, false, after); panes.get(active)?.term.focus(); } catch (e) { await ask("Couldn't open a new chat", e.message, 'OK'); }
  } }, text, ...(note ? [el('span', { textContent: note })] : [])));
}
function showCtx(e, label, rows) {
  e.preventDefault(); hideBeside();
  const box = $('ctx'); box.ariaLabel = label; box.replaceChildren(...rows); box.hidden = false;
  box.style.left = `${Math.max(6, Math.min(e.clientX, innerWidth - box.offsetWidth - 6))}px`;
  box.style.top = `${Math.max(6, Math.min(e.clientY, innerHeight - box.offsetHeight - 6))}px`;
  focusCtx();
}
const focusCtx = () => { if (!touch) $('ctx').querySelector('.open')?.focus(); }; // for the arrow keys; a finger lifting would take it away again
const fill = (rows) => { if ($('ctx').hidden) return; const at = $('ctx').getBoundingClientRect(); $('ctx').replaceChildren(...rows); $('ctx').style.top = `${Math.max(6, Math.min(at.top, innerHeight - $('ctx').offsetHeight - 6))}px`; };
/** A row in a menu that opens the file explorer. `where` gives the folder, which may take a moment. */
function filesRow(text, device, where, tab) {
  return el('div', { className: 'project' }, el('span', { className: 'glyph', innerHTML: '<svg viewBox="0 0 16 16"><path d="M2 4.500A1.500 1.500 0 0 1 3.500 3h2.800l1.400 1.600h4.800A1.500 1.500 0 0 1 14 6.100v5.400a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z"/></svg>' }),
    el('button', { className: 'open', role: 'menuitem', onclick: async () => { hideCtx(); hideDrawer(); showFiles(device, await where(), tab); } }, text));
}
/** The folder a tab's shell is in now, or the one it opened in. */
const tabFolder = (t) => api('GET', `tabs/${t.id}/cwd`).then((r) => r.path, () => t.path);
/** `tab`: the one it was opened from. In a container the explorer works as that tab's user. */
function showFiles(device, path, tab) { files.open(device, path, tab); }
/** A new tab in a folder the explorer is showing, with a shell. */
async function terminalHere(device, path) {
  const size = panes.get(active)?.term || { cols: 120, rows: 32 };
  try {
    const t = await api('POST', 'tabs', { place: `home:${device}`, agent: 'shell', folder: path, cols: size.cols, rows: size.rows, after: active });
    active = t.id; await load(); show(t.id);
  } catch (e) { await ask("Couldn't open a tab there", e.message, 'OK'); }
}
async function tabMenu(e, t) {
  if (t.art) return;
  const me = { id: t.agent, command: t.command };
  const head = [ctxRow(t.place, me, 'New chat', t.agentName || '', t.id), filesRow('Show in Files', t.device, () => tabFolder(t), t.id), el('hr'), el('p', { textContent: 'New chat with' })];
  showCtx(e, `${t.name} menu`, [...head, el('p', { textContent: `Looking for agents on ${deviceName(t.device)}…` })]);
  let list; try { list = await agentsOf(t.device); } catch (err) { return fill([...head, el('p', { textContent: err.message })]); }
  const others = list.filter((a) => a.id !== t.agent);
  fill([...head, ...(others.length ? others.map((a) => ctxRow(t.place, a, a.name, '', t.id)) : [el('p', { textContent: 'No other agents' })])]);
  focusCtx();
}
async function projectMenu(e, p) {
  const id = p.last || state.tabs.findLast((t) => t.place === p.id)?.agent;
  const browse = [filesRow('Show in Files', p.device, async () => p.path)];
  showCtx(e, `${p.name} menu`, [el('p', { textContent: p.name }), ...browse]);
  let list; try { list = await agentsOf(p.device); } catch (err) { return fill([el('p', { textContent: p.name }), ...browse, el('p', { textContent: err.message })]); }
  const a = list.find((x) => x.id === id) || list[0];
  if (!a) return fill([el('p', { textContent: p.name }), ...browse, el('p', { textContent: `No agents on ${deviceName(p.device)}` })]);
  const others = list.filter((x) => x !== a); // as on a tab: the one used there last, then the others
  fill([el('p', { textContent: p.name }), ctxRow(p.id, a, 'New chat', a.name), ...browse,
    ...(others.length ? [el('hr'), el('p', { textContent: 'New chat with' }), ...others.map((x) => ctxRow(p.id, x, x.name))] : [])]);
  focusCtx();
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#ctx')) hideCtx(); }, true);
/** On a phone a tap and hold opens the menu that a right-click opens with a mouse. `find` gives what was held, or nothing. */
function holdMenu(box, find, open) {
  let h = null; let swallow = 0;
  const stop = () => { clearTimeout(h?.timer); h = null; };
  box.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || e.button) return;
    const what = find(e.target); stop(); if (!what) return;
    h = { id: e.pointerId, x: e.clientX, y: e.clientY };
    h.timer = setTimeout(() => { h.done = true; navigator.vibrate?.(12); open({ clientX: h.x, clientY: h.y, preventDefault() {} }, what); }, 450);
  });
  addEventListener('pointermove', (e) => { if (h && e.pointerId === h.id && !h.done && Math.hypot(e.clientX - h.x, e.clientY - h.y) > 9) stop(); }); // that scrolls
  for (const type of ['pointerup', 'pointercancel']) addEventListener(type, (e) => { if (h && e.pointerId === h.id) { if (h.done) swallow = performance.now(); stop(); } });
  box.addEventListener('click', (e) => { if (performance.now() - swallow < 600) { e.stopPropagation(); e.preventDefault(); } }, true); // letting go is not a tap
  box.addEventListener('contextmenu', (e) => { if (touch) e.preventDefault(); });
}
const tabOf = (x) => state.tabs.find((t) => t.id === x.closest('[data-id]')?.dataset.id);
holdMenu($('tabs'), (x) => !x.closest('.x') && tabOf(x), tabMenu);
holdMenu($('tree'), (x) => { const id = x.closest('[data-project]')?.dataset.project; return id && rowsOf().find((p) => p.id === id); }, projectMenu);
// A narrower or wider window moves things, so the menu goes; the keyboard opening or closing changes only the height, and it stays.
let ctxWidth = innerWidth;
addEventListener('blur', hideCtx); addEventListener('resize', () => { if (innerWidth !== ctxWidth) hideCtx(); ctxWidth = innerWidth; });
$('tree').addEventListener('scroll', hideCtx);
$('ctx').addEventListener('keydown', (e) => {
  const step = { ArrowUp: -1, ArrowDown: 1 }[e.key]; const all = [...$('ctx').querySelectorAll('.open')];
  if (step && all.length) { e.preventDefault(); all.at((all.indexOf(document.activeElement) + step) % all.length).focus(); }
  if (e.key === 'Escape') { e.preventDefault(); hideCtx(); panes.get(active)?.term.focus(); }
});
$('ctx').addEventListener('focusout', (e) => { if (e.relatedTarget && !$('ctx').contains(e.relatedTarget)) hideCtx(); });

const fontButton = (text, label, by) => el('button', { textContent: text, title: label, ariaLabel: label, tabIndex: -1, onmousedown: (e) => e.preventDefault(), onclick: () => setFont(fontSize + by) });
function drawStatus() {
  const bar = $('status');
  const p = panes.get(active);
  if (!p) return bar.replaceChildren(el('span', { className: 'seg1', textContent: 'No terminal open' }));
  const t = state.tabs.find((x) => x.id === active) || p.tab;
  if (t.art) { const v = p.meta?.versions[p.at]; return bar.replaceChildren(el('span', { className: 'agent' }, glyph(t), 'Artifact'), el('span', { className: 'seg1', textContent: v ? `${v.id} of ${p.meta.versions.length} · ${madeBy(v.by, true)}` : t.name })); }
  const mark = glyph(t);
  const agent = el('span', { className: 'agent' }, mark, t.agentName || t.name);
  agent.style.background = mark.style.getPropertyValue('--c');
  if (agent.style.background.includes('--plain')) agent.style.color = 'var(--bg)'; // the opposite of black or white
  const away = popped.has(t.id) && !POP;
  const device = el('span', { className: 'device1' }, deviceIcon(t.device), deviceName(t.device));
  const folder = el('button', { className: 'path', title: 'Show in Files', onclick: async () => showFiles(t.device, await tabFolder(t), t.id) }, icon('folder'), el('span', { textContent: t.path }));
  bar.replaceChildren(agent, device, folder,
    ...(p.ready || away ? [] : [el('span', { className: 'lost', textContent: 'Not connected' })]),
    el('span', { className: 'size', textContent: `${p.term.cols} × ${p.term.rows}` }),
    el('span', { className: 'font' }, fontButton('A−', 'Smaller text', -1), el('button', { textContent: fontSize, ariaLabel: `Text size ${fontSize}. Reset`, title: 'Reset text size', onclick: () => setFont(FONT.normal) }), fontButton('A+', 'Larger text', 1)));
}

// The sidebar: docked on a wide screen (remembered), a drawer on a phone.
const narrow = matchMedia('(max-width: 700px)');
const side = (on) => {
  const was = !$('app').classList.contains('noside');
  $('app').classList.toggle('noside', !on);
  if (narrow.matches && on !== was) { if (on) backSteps.push('side', () => side(false)); else backSteps.drop('side'); } // the drawer on a phone is a Back step
};
// Every window is a Back step; closing one takes its step, and those made inside it, out.
for (const d of document.querySelectorAll('dialog')) {
  new MutationObserver(() => { if (d.open) backSteps.push(`dialog:${d.id}`, () => d.close()); else backSteps.dropFrom(`dialog:${d.id}`); }).observe(d, { attributes: true, attributeFilter: ['open'] });
}
const hideDrawer = () => { if (narrow.matches) side(false); };
$('toggle').onclick = () => {
  const on = $('app').classList.contains('noside');
  side(on);
  if (!narrow.matches) localStorage.setItem('side', on ? '1' : '0');
};
const dock = () => { side(!narrow.matches && localStorage.getItem('side') !== '0'); $('app').dataset.live = ''; }; // until here a phone keeps the sidebar closed
narrow.addEventListener('change', dock); dock();
document.addEventListener('pointerdown', (e) => { if (narrow.matches && !e.target.closest('#side, #toggle, dialog, #ctx')) side(false); });

// ---------- split view: one tab bar, and the terminals side by side. Remembered by each browser; a phone shows one at a time.
// A layout is a tab id, or { dir: 'row' | 'col', at: where the line is (0 to 1), a, b }.
let layout = null;
try { layout = JSON.parse(localStorage.getItem('layout')); } catch { /* start with one terminal */ }
let cell = active; // the tab whose place the next one takes
let sizing = false; // a line is being dragged
const leaves = (n) => (!n ? [] : typeof n === 'string' ? [n] : [...leaves(n.a), ...leaves(n.b)]);
const relabel = (n, f) => { if (typeof n === 'string') return f(n); if (n) { n.a = relabel(n.a, f); n.b = relabel(n.b, f); } return n; };
function prune(n, keep) {
  if (!n || typeof n === 'string') return n && keep(n) ? n : null;
  n.a = prune(n.a, keep); n.b = prune(n.b, keep);
  return n.a && n.b ? n : n.a || n.b;
}
const shown = () => (POP || narrow.matches ? [active].filter(Boolean) : leaves(layout));
/** Make the layout fit the open tabs, with the active one in it. */
function settleLayout() {
  if (POP) return;
  layout = prune(layout, (id) => state.tabs.some((t) => t.id === id));
  const all = leaves(layout);
  if (active && !all.includes(active)) {
    const from = all.includes(cell) ? cell : all[0];
    layout = from ? relabel(layout, (id) => (id === from ? active : id)) : active;
  }
  cell = active;
  localStorage.setItem('layout', JSON.stringify(layout));
}
const lines = new Map(); // layout node -> its draggable line
let cells = []; // { id, x, y, w, h } in fractions of the whole
function placePanes() {
  const ids = shown(); const used = new Set(); cells = [];
  const pc = (v) => `${v * 100}%`;
  const put = (n, x, y, w, h) => {
    if (typeof n === 'string') {
      cells.push({ id: n, x, y, w, h });
      const root = panes.get(n)?.root;
      if (root) Object.assign(root.style, { left: pc(x), top: pc(y), width: pc(w), height: pc(h) });
      return;
    }
    const row = n.dir === 'row';
    if (row) { put(n.a, x, y, w * n.at, h); put(n.b, x + w * n.at, y, w * (1 - n.at), h); }
    else { put(n.a, x, y, w, h * n.at); put(n.b, x, y + h * n.at, w, h * (1 - n.at)); }
    used.add(n);
    let line = lines.get(n);
    if (!line) {
      line = el('div', { className: `line ${n.dir}`, tabIndex: 0, role: 'separator', ariaLabel: 'Resize', ariaOrientation: row ? 'vertical' : 'horizontal', title: 'Drag to resize, double-click to even out' });
      const set = (at) => {
        const px = row ? line.area.w * $('panes').clientWidth : line.area.h * $('panes').clientHeight;
        const least = Math.min(0.45, (row ? 140 : 80) / px);
        n.at = Math.max(least, Math.min(1 - least, at)); placePanes();
      };
      const keep = () => localStorage.setItem('layout', JSON.stringify(layout));
      line.onpointerdown = (e) => pull(e, n.dir, (ev) => {
        const r = $('panes').getBoundingClientRect();
        set(row ? ((ev.clientX - r.left) / r.width - line.area.x) / line.area.w : ((ev.clientY - r.top) / r.height - line.area.y) / line.area.h);
      }, keep);
      line.ondblclick = () => { set(0.5); keep(); };
      line.onkeydown = (e) => { const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key]; if (by) { e.preventDefault(); set(n.at + by * 0.03); keep(); } };
      lines.set(n, line); $('panes').append(line);
    }
    line.area = { x, y, w, h }; line.ariaValueNow = Math.round(n.at * 100);
    Object.assign(line.style, row ? { left: pc(x + w * n.at), top: pc(y), height: pc(h) } : { left: pc(x), top: pc(y + h * n.at), width: pc(w) });
  };
  if (ids.length) put(ids.length > 1 ? layout : ids[0], 0, 0, 1, 1);
  for (const [n, line] of lines) if (!used.has(n)) { line.remove(); lines.delete(n); }
  $('panes').classList.toggle('split', ids.length > 1);
}
/** Follow the pointer until it is let go. */
function pull(e, dir, move, done) {
  if (e.button) return;
  e.preventDefault(); sizing = true;
  document.documentElement.dataset.sizing = dir;
  const go = (ev) => { if (ev.pointerId === e.pointerId) move(ev); };
  const stop = (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
    sizing = false; delete document.documentElement.dataset.sizing;
    done(); for (const id of shown()) panes.get(id)?.resize();
    if (late) { late = false; render(); } else fitAll();
  };
  addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
}

/** Where a tab would go if it were let go here: { at: the tab that is there, zone }, or null. */
function dropSpot(id, x, y) {
  const r = $('panes').getBoundingClientRect();
  if (POP || narrow.matches || x < r.left || x > r.right || y < r.top || y > r.bottom) return null;
  const fx = (x - r.left) / r.width; const fy = (y - r.top) / r.height;
  const c = cells.find((k) => fx >= k.x && fx <= k.x + k.w && fy >= k.y && fy <= k.y + k.h);
  if (!c) return null;
  const inX = (fx - c.x) / c.w; const inY = (fy - c.y) / c.h;
  const room = [c.w * r.width >= 280, c.h * r.height >= 160];
  const near = [['left', inX, room[0]], ['right', 1 - inX, room[0]], ['top', inY, room[1]], ['bottom', 1 - inY, room[1]]].filter((k) => k[2]).sort((p, q) => p[1] - q[1])[0];
  const zone = near && near[1] < 0.3 ? near[0] : 'middle';
  if (c.id === id && (zone === 'middle' || cells.length > 1 || state.tabs.length < 2)) return null;
  const half = { left: [0, 0, 0.5, 1], right: [0.5, 0, 0.5, 1], top: [0, 0, 1, 0.5], bottom: [0, 0.5, 1, 0.5], middle: [0, 0, 1, 1] }[zone];
  return { at: c.id, zone, box: { left: c.x + c.w * half[0], top: c.y + c.h * half[1], width: c.w * half[2], height: c.h * half[3] } };
}
/** Dragged out of the page: the tab gets its own window. A little past the edge, so moving along the row of tabs never does it. */
const outside = (x, y) => !POP && !touch && (x < -10 || y < -24 || x > innerWidth + 10 || y > innerHeight + 10);
const dropping = {
  over(id, x, y) {
    const s = dropSpot(id, x, y);
    $('drop').hidden = !s;
    if (s) for (const k in s.box) $('drop').style[k] = `${s.box[k] * 100}%`;
    const r = $('panes').getBoundingClientRect();
    return outside(x, y) || x > r.left && x < r.right && y > r.top && y < r.bottom; // over the terminals: the row of tabs stays as it is
  },
  drop(id, x, y, e) {
    const s = dropSpot(id, x, y);
    $('drop').hidden = true;
    if (outside(x, y)) {
      const t = state.tabs.find((k) => k.id === id);
      if (!t) return false;
      const opened = openWindow(t, 0, { x: Math.round(e.screenX - 80), y: Math.round(e.screenY - 12) });
      if (leaves(layout).length > 1 && leaves(layout).includes(id)) unsplit(id); else render();
      if (!opened) popOut(t); // blocked: explains, and asks for a click
      return true;
    }
    if (!s) return false;
    if (s.zone === 'middle') layout = relabel(layout, (k) => (k === s.at ? id : k === id ? s.at : k));
    else {
      let { at } = s;
      if (at === id) { // the only one shown: its neighbour in the row takes the other half
        const i = state.tabs.findIndex((t) => t.id === id);
        at = layout = (state.tabs[i - 1] || state.tabs[i + 1]).id;
      } else layout = prune(layout, (k) => k !== id);
      const first = s.zone === 'left' || s.zone === 'top';
      const node = { dir: s.zone === 'left' || s.zone === 'right' ? 'row' : 'col', at: 0.5, a: first ? id : at, b: first ? at : id };
      const insert = (n) => { if (typeof n === 'string') return n === at ? node : n; n.a = insert(n.a); n.b = insert(n.b); return n; };
      layout = insert(layout);
    }
    active = cell = id; render(); panes.get(id)?.term.focus();
    return true;
  },
};
/** Take a terminal out of the split; its tab stays open. */
function unsplit(id) {
  layout = prune(layout, (k) => k !== id);
  if (active === id) active = leaves(layout)[0];
  cell = active; render(); panes.get(active)?.term.focus();
}
/** The project a tab belongs to, with what tells it from its other tabs. Outside any project: its folder. */
function projectOf(t) {
  if (t.art) return t.name;
  const name = state.projects.find((p) => p.id === t.place)?.name;
  if (!name) return /^~?\/*$/.test(t.path) ? `Home folder · ${t.name}` : `${t.path.replace(/\/+$/, '').split('/').pop()} · ${t.name}`;
  return t.name === name || (t.name.startsWith(`${name} `) && /^ \d+$/.test(t.name.slice(name.length))) ? t.name : `${name} · ${t.name}`;
}
/** The line of text above each terminal. In a split: drag it to move the terminal. */
function drawHead(p, t) {
  const split = shown().length > 1;
  if (t.art) {
    const m = p.meta; const v = m?.versions[p.at];
    const nav = (step, label, d) => el('button', { className: 'ver', innerHTML: `<svg viewBox="0 0 16 16"><path d="${d}"/></svg>`, title: label, ariaLabel: label, disabled: !m || (step < 0 ? p.at <= 0 : p.at >= m.versions.length - 1), onpointerdown: (e) => e.stopPropagation(), onclick: () => p.version(step) });
    p.head.replaceChildren(glyph(t), el('span', { className: 'name', textContent: m?.title || t.name }), el('span', { className: 'at', textContent: v ? `${madeBy(v.by, true)} · ${ago(v.at)}${v.label ? ` · ${v.label}` : ''}` : m === null ? 'This artifact is gone' : '' }),
      ...(m ? [nav(-1, 'Older version', 'M10 3.500L5.500 8l4.500 4.500'), el('span', { className: 'vn', textContent: `${v.id} of ${m.versions.length}` }), nav(1, 'Newer version', 'M6 3.500L10.500 8 6 12.500'),
        el('a', { className: 'browse', href: artUrl(m, v), target: '_blank', rel: 'noopener', title: 'Open in new window', onpointerdown: (e) => e.stopPropagation(), innerHTML: '<svg viewBox="0 0 16 16"><path d="M9 2.500h4.500V7M13.500 2.500L7.500 8.500M11.500 9.500v3.500a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5h3.500"/></svg><span>New window</span>' })] : []),
      ...(split ? [el('button', { innerHTML: CROSS, title: 'Take out of the split (the tab stays open)', ariaLabel: `Take ${t.name} out of the split`, onclick: () => unsplit(t.id) })] : []));
    p.head.title = t.name;
  } else {
  const browse = el('button', { className: 'browse', innerHTML: '<svg viewBox="0 0 16 16"><path d="M2 4.500A1.500 1.500 0 0 1 3.500 3h2.800l1.400 1.600h4.800A1.500 1.500 0 0 1 14 6.100v5.400a1.500 1.500 0 0 1-1.500 1.500h-9A1.500 1.500 0 0 1 2 11.500z"/></svg><span>Explore Files</span>',
    title: 'Explore Files', ariaLabel: `Explore the files in ${t.name}'s folder`, onpointerdown: (e) => e.stopPropagation(),
    onclick: async () => { browse.classList.add('down'); try { showFiles(t.device, await tabFolder(t), t.id); } finally { setTimeout(() => browse.classList.remove('down'), 150); } } });
  p.head.replaceChildren(tabGlyph(t), el('span', { className: 'name', textContent: projectOf(t) }), el('span', { className: 'at', textContent: t.path }),
    ...(t.full ? [el('span', { className: 'full', textContent: 'Full permissions' })] : []), browse,
    ...(split ? [el('button', { innerHTML: CROSS, title: 'Take out of the split (the tab stays open)', ariaLabel: `Take ${t.name} out of the split`, onclick: () => unsplit(t.id) })] : []));
  p.head.title = `${projectOf(t)}: ${where(t)}`;
  }
  if (!split) { p.head.onpointerdown = null; return; }
  p.head.onpointerdown = (e) => {
    if (e.button || e.target.closest('button')) return;
    e.preventDefault();
    let chip = null;
    const go = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!chip && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;
      if (!chip) { chip = el('div', { className: 'chip' }, glyph(t), t.name); document.body.append(chip); lifted = chip; document.documentElement.dataset.sizing = 'move'; }
      chip.style.translate = `${ev.clientX + 10}px ${ev.clientY + 10}px`;
      dropping.over(t.id, ev.clientX, ev.clientY);
    };
    const stop = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      removeEventListener('pointermove', go); removeEventListener('pointerup', stop); removeEventListener('pointercancel', stop);
      if (!chip) return;
      chip.remove(); lifted = null; delete document.documentElement.dataset.sizing; $('drop').hidden = true;
      if (ev.type === 'pointerup' && dropping.drop(t.id, ev.clientX, ev.clientY, ev)) late = false;
      else if (late) { late = false; render(); }
    };
    addEventListener('pointermove', go); addEventListener('pointerup', stop); addEventListener('pointercancel', stop);
  };
}

// The sidebar's edge: drag it to any width, or far to the left to hide the sidebar.
const SIDE = 232;
function setSide(w) {
  w = Math.round(Math.max(170, Math.min(480, innerWidth - 320, w)));
  $('app').style.setProperty('--sidew', `${w}px`); $('sideGrip').ariaValueNow = w;
  return w;
}
let sideWidth = setSide(Number(localStorage.getItem('sideWidth')) || SIDE);
const keepSide = () => { localStorage.setItem('sideWidth', sideWidth); localStorage.setItem('side', $('app').classList.contains('noside') ? '0' : '1'); };
$('sideGrip').onpointerdown = (e) => pull(e, 'row', (ev) => { side(ev.clientX > 90); if (ev.clientX > 90) sideWidth = setSide(ev.clientX); }, keepSide);
$('sideGrip').ondblclick = () => { sideWidth = setSide(SIDE); keepSide(); };
$('sideGrip').onkeydown = (e) => { const by = { ArrowLeft: -16, ArrowRight: 16 }[e.key]; if (by) { e.preventDefault(); sideWidth = setSide(sideWidth + by); keepSide(); } };
narrow.addEventListener('change', () => render());

/** The last session in a project: its newest open tab, else the last conversation of the agent used there last. */
async function continueProject(p) {
  const last = state.tabs.findLast((t) => t.place === p.id);
  if (last) return goTo(last);
  try { await openTab(p.id, { id: p.last }, true); } catch (e) { choose(p.device, p.id); openMenu(); $('menuErr').textContent = e.message; }
}

let late = false; // something changed while a tab was in the user's hand
let inView = ''; // the tab the bar has scrolled to: after that it stays where you scroll it, until another is chosen
function render() {
  if (lifted || sizing) { late = true; return; }
  for (const [id, p] of panes) if (!state.tabs.some((t) => t.id === id)) { p.dispose(); panes.delete(id); }
  if (POP && !state.tabs.some((t) => t.id === POP)) return window.close(); // its tab was closed
  if (!state.tabs.some((t) => t.id === active)) active = leaves(prune(layout, (id) => state.tabs.some((t) => t.id === id)))[0] || state.tabs.at(-1)?.id || '';
  settleLayout();
  if (!POP) localStorage.setItem('tab', active);
  $('pop').hidden = !active;
  const visible = shown();
  const scrolled = $('tabs').scrollLeft;
  reflow($('tabs'), () => { $('tabs').replaceChildren(...state.tabs.map((t) => {
    const tab = el('div', { className: 'tab', title: where(t) },
      el('button', { className: 'pick', onclick: () => show(t.id) }, tabGlyph(t), el('span', { className: 'name', textContent: t.name }), ...(t.full ? [el('span', { className: 'full', textContent: 'FULL', title: 'Full permissions: it asks no questions before it acts' })] : [])),
      el('button', { className: 'x', innerHTML: CROSS, title: appHint('Close tab', 'W'), ariaLabel: `Close ${t.name}`, onclick: () => closeTab(t) }));
    tab.onauxclick = (e) => { if (e.button === 1) closeTab(t); };
    if (!touch) tab.oncontextmenu = (e) => tabMenu(e, t);
    tab.onmousedown = (e) => { if (e.button === 1) e.preventDefault(); };
    tab.querySelector('.pick').ariaLabel = `${t.name}, on ${deviceName(t.device)}`; // on a phone only the icon shows, with the project's letters and the number of a "paddock 2"
    const project = state.projects.find((p) => p.id === t.place)?.name;
    const n = / (\d{1,3})$/.exec(project && t.name.startsWith(project) ? t.name.slice(project.length) : t.name)?.[1] || '';
    if (project || n) tab.querySelector('.glyph').dataset.n = (project ? projectLetters(project) : '') + n;
    tab.dataset.id = t.id;
    const parent = t.parent && state.tabs.find((x) => x.id === t.parent);
    if (parent) { tab.classList.add('child'); tab.title += `\nOpened by the agent in ${parent.name}`; }
    addLight(tab);
    if (visible.length > 1 && visible.includes(t.id)) tab.dataset.shown = '';
    if (t.id === active) { tab.dataset.on = ''; tab.querySelector('.pick').ariaCurrent = 'page'; }
    return tab;
  })); overlap(); });
  const now = state.tabs.find((t) => t.id === active);
  for (const id of visible) {
    const t = state.tabs.find((x) => x.id === id);
    if (!panes.has(id)) panes.set(id, t.art ? new ArtPane(t) : new Pane(t));
    drawHead(panes.get(id), t);
  }
  for (const [id, p] of panes) { p.root.toggleAttribute('data-on', visible.includes(id)); p.root.toggleAttribute('data-active', id === active); }
  $('empty').hidden = !!state.tabs.length;
  placePanes();
  drawTree(now); drawStatus(); drawAll(now); drawWork(); if (!POP) drawArts(); // its list marks the artifact in front
  // extras/kwin looks for the title of a pop-up. In front of the app's own title the browser puts "Paddock - ": without a word between, that reads as the project.
  document.title = POP ? `${now.name} · Paddock` : !now ? 'Paddock' : isApp.matches ? `Project: ${projectOf(now)}` : now.name;
  if (POP) windowIcon(now);
  $('tabs').scrollLeft = scrolled;
  if (inView !== active) { inView = active; $('tabs').querySelector('[data-on]')?.scrollIntoView({ block: 'nearest', inline: narrow.matches ? 'center' : 'nearest' }); }
}

/** On a phone the tabs lie over each other, further when there are more of them, but the icon and its letters always stay in sight. Then the row scrolls. */
function overlap() {
  const box = $('tabs'); const all = [...box.children];
  for (const x of all) x.style.marginLeft = '';
  if (!narrow.matches || all.length < 2) return;
  const wide = all.map((x) => x.offsetWidth); const on = all.findIndex((x) => x.dataset.on !== undefined);
  const covered = all.map((x, i) => i).filter((i) => i !== on && i < all.length - 1);
  const free = box.clientWidth - 8 - wide.reduce((w, x, i) => w + (covered.includes(i) ? 0 : x), 0);
  const fair = Math.floor(free / Math.max(1, covered.length));
  const seen = all.map((x) => Math.max(fair, 37, Math.ceil(x.querySelector('.glyph').getBoundingClientRect().right - x.getBoundingClientRect().left) + 5)); // how much of a covered tab still shows
  all.forEach((x, i) => { if (i) x.style.marginLeft = `${-(i - 1 === on ? 8 : Math.max(i - 2 === on ? 4 : 8, wide[i - 1] - seen[i - 1]))}px`; });
}
addEventListener('resize', overlap);

// Terminals that are working: their tabs are lit from behind.
let work = new Set(); let asking = new Set(); // tabs whose agent works, tabs whose agent waits for the user's answer
function addLight(x, id = x.dataset.id) {
  x.prepend(el('i', { className: 'work' }));
  const mark = el('i', { className: 'asks', textContent: '?', title: 'Waiting for your answer' }); const end = x.querySelector(':scope>.x, :scope>.live');
  if (end) end.before(mark); else x.append(mark);
  x.style.setProperty('--glow', x.querySelector('.glyph').style.getPropertyValue('--c') || 'var(--accent)');
  // Every tab has its own pace and place in the movement, taken from its id. Counted from the page's clock, so a redraw doesn't make it jump.
  const n = parseInt(id.slice(0, 6), 16);
  x.style.setProperty('--pace', `${2.2 + (n % 19) / 10}s`); x.style.setProperty('--pace2', `${3.1 + (n % 23) / 10}s`);
  x.style.setProperty('--since', `${-(performance.now() / 1000 + (n % 97) / 10).toFixed(2)}s`);
}
const lights = new Map(); // tab or project id -> its light: on or going out, since when, and how bright it was then. A redraw carries on from there
const glowOf = new Map(); // project id -> the colour of its light
const FADE = 1400; // ms, on and off alike; the same time is in the styles
function brightness(l, now) {
  const n = Math.min(1, (now - l.at) / FADE); const part = n * n * (3 - 2 * n);
  return l.from + ((l.on ? 1 : 0) - l.from) * part;
}
/** The light behind a tab or project comes on and goes out slowly, from wherever it is. */
function light(x, id, on, asks) {
  x.toggleAttribute('data-asks', asks);
  const now = performance.now(); let l = lights.get(id);
  if (on !== !!l?.on && (on || l)) lights.set(id, l = { on, at: now, from: l ? brightness(l, now) : 0 });
  if (l && !on && now - l.at >= FADE) { lights.delete(id); l = null; }
  if (l) {
    const state = on ? 'data-work' : 'data-fade';
    if (!x.hasAttribute(state) || x.style.getPropertyValue('--from') !== l.from.toFixed(2)) { x.style.setProperty('--lit', `${Math.round(l.at - now)}ms`); x.style.setProperty('--from', l.from.toFixed(2)); }
  }
  x.toggleAttribute('data-work', on); x.toggleAttribute('data-fade', !!l && !on);
  x.querySelector('.pick, .open, .go').ariaDescription = asks ? 'Waiting for your answer' : on ? 'Working' : '';
}
function drawWork() {
  $('all').toggleAttribute('data-asks', state.tabs.some((t) => asking.has(t.id))); // on a phone the tab may be out of sight
  for (const x of document.querySelectorAll('#tabs [data-id], #tabList [data-id], #beside [data-id]')) light(x, x.dataset.id, work.has(x.dataset.id), asking.has(x.dataset.id));
  for (const x of document.querySelectorAll('#tree [data-tabs]')) { // a project is lit while any of its tabs works, in that agent's colour
    const id = x.dataset.project; const busy = state.tabs.find((t) => work.has(t.id) && t.place === id);
    if (busy) glowOf.set(id, glyph(busy).style.getPropertyValue('--c') || 'var(--accent)');
    if (glowOf.has(id)) x.style.setProperty('--glow', glowOf.get(id)); // also while it goes out
    light(x, id, !!busy, state.tabs.some((t) => asking.has(t.id) && t.place === id));
  }
}
let asked = false; // a question still on its way is not asked again
async function askWork() {
  if (document.hidden || !state.tabs.length || asked) return;
  asked = true;
  try {
    const now = await api('GET', 'working'); work = new Set(now.tabs); asking = new Set(now.asks);
    if (setOrder(now.recent)) drawTree(state.tabs.find((t) => t.id === active));
    drawWork();
  } catch { /* the next one will do */ } finally { asked = false; }
}
if (!POP) { setInterval(askWork, 700); document.addEventListener('visibilitychange', askWork); }

/** The button with the number of open tabs, and the list it opens. */
function drawAll(now) {
  const n = state.tabs.length;
  $('all').lastChild.textContent = n;
  $('all').ariaLabel = `${now ? `${now.name}. ` : ''}Show all ${n} open tabs`;
  fitAll();
  reflow($('tabList'), () => $('tabList').replaceChildren(...state.tabs.map((t) => {
    const row = el('div', { className: 'project' }, glyph(t),
      el('button', { className: 'open', onclick: () => { $('switcher').close(); show(t.id); } }, t.name, el('span', { textContent: t.art ? 'Artifact' : `${deviceName(t.device)} · ${t.path}` })),
      el('button', { className: 'x', innerHTML: CROSS, ariaLabel: `Close ${t.name}`, onclick: () => closeTab(t) }));
    row.dataset.id = t.id;
    if (t.parent && state.tabs.some((x) => x.id === t.parent)) row.classList.add('child'); // under the tab whose agent opened it
    if (t.id === active) { row.dataset.on = ''; row.querySelector('.open').ariaCurrent = 'page'; }
    addLight(row);
    return row;
  })));
}
/** Saves a new order; called with no id when an item was put back where it was. */
/** Tabs in order, each child right after its parent, among its brothers and sisters as they were. The server keeps the same order. */
function grouped(tabs) {
  const ids = new Set(tabs.map((t) => t.id)); const kids = new Map(); const out = [];
  for (const t of tabs) if (t.parent && ids.has(t.parent) && t.parent !== t.id) kids.set(t.parent, [...(kids.get(t.parent) || []), t]);
  const put = (t, n = 0) => { if (out.includes(t) || n > 50) return; out.push(t); for (const k of kids.get(t.id) || []) put(k, n + 1); };
  for (const t of tabs) if (!(t.parent && ids.has(t.parent))) put(t);
  for (const t of tabs) put(t); // a loop of parents, which shouldn't be
  return out;
}
const mover = (what, draw) => async (id, before) => {
  if (id) {
    const list = state[what]; const item = list.find((x) => x.id === id);
    if (item) {
      const rest = list.filter((x) => x !== item); const at = rest.findIndex((x) => x.id === before);
      rest.splice(at < 0 ? rest.length : at, 0, item); state[what] = what === 'tabs' ? grouped(rest) : rest; late = true;
    }
  }
  if (late) { late = false; draw(); }
  if (!id) return;
  if (what === 'tabs') {
    const order = state.tabs.map((t) => t.id); const nextReal = (from) => order.slice(order.indexOf(from)).find((x) => !x.startsWith('a') || !artTabs.some((a) => a.id === x)) || '';
    const mine = artTabs.find((a) => a.id === id);
    if (mine) { mine.before = order[order.indexOf(id) + 1] || ''; saveArtTabs(); return; } // kept by this browser
    for (const a of artTabs) a.before = order[order.indexOf(a.id) + 1] || ''; saveArtTabs(); // they stay where they are seen
    before = before && artTabs.some((a) => a.id === before) ? nextReal(before) : before;
  }
  loading++; // an answer already on its way has the old order
  try { await api('POST', `${what}/${id}/move`, { before }); } catch { /* the next refresh shows the real order */ }
  load().catch(() => {});
};
// A child tab stays beside its parent: it moves only among its brothers and sisters, and others go past the whole group.
const parentIn = (x) => { const t = state.tabs.find((y) => y.id === x.dataset.id); return t?.parent && state.tabs.some((y) => y.id === t.parent) ? t.parent : ''; };
const tabRules = {
  can: (it, o) => parentIn(it) === parentIn(o),
  last: (o) => { const of = (id) => state.tabs.filter((t) => t.parent === id).map((t) => t.id); const ids = new Set(); const add = (id) => { for (const k of of(id)) if (!ids.has(k)) { ids.add(k); add(k); } }; add(o.dataset.id);
    let end = o; for (let x = o.nextElementSibling; x && ids.has(x.dataset.id); x = x.nextElementSibling) end = x; return end; },
};
sortable($('tabs'), mover('tabs', () => render()), dropping, false, tabRules);
sortable($('tabList'), mover('tabs', () => render()), null, true, tabRules); // on a phone tabs are reordered here: the tab bar's hold opens a menu
function fitAll() {
  $('all').hidden = true; // measure the tabs without it
  $('all').hidden = !state.tabs.length || (!narrow.matches && $('tabs').scrollWidth <= $('tabs').clientWidth);
}
addEventListener('resize', fitAll);
$('all').onclick = () => { $('switcher').showModal(); const on = $('tabList').querySelector('[data-on]'); on?.scrollIntoView({ block: 'nearest' }); if (!touch) on?.querySelector('.open').focus(); };
$('switcherClose').onclick = () => $('switcher').close();
$('switcherNew').onclick = () => { $('switcher').close(); openMenu(); };

function show(id) {
  active = id; inView = ''; render();
  const t = inWindows() && state.tabs.find((x) => x.id === id && !x.art);
  if (t) { popOut(t); return; }
  const p = panes.get(id);
  if (p && !t?.art && !(p instanceof ArtPane)) { p.resize(); p.front(); if (touch) keyboard(p.term, keysShown()); else p.term.focus(); } // on a phone, don't open the keyboard just to look at a tab
}

let loading = 0;
let latest; let lastState = '';
function load() {
  const n = ++loading;
  return latest = (async () => {
    const next = await api('GET', 'state');
    if (n !== loading) return latest; // something newer happened meanwhile: done when that is in
    const json = JSON.stringify(next); const same = json === lastState;
    lastState = json; state = next; state.tabs = withArtTabs(next.tabs); setOrder(next.recent);
    if (!same) { render(); drawArts(); for (const p of panes.values()) if (p instanceof ArtPane && p.meta && state.artifacts?.find((a) => a.slug === p.tab.art)?.version !== p.meta.versions.at(-1).id) p.refresh(); }
  })();
}

// ---------- artifacts: pages agents made. A list, like Open tabs, and each page in a window of its own, with its versions.
const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(); };
/** "Claude in paddock": the agent and the project it was in; `full` adds the device and the tab. */
const madeBy = (by, full) => {
  if (!by) return 'Made outside any tab';
  const where = by.project || by.name;
  return `${by.agent} in ${where}${full && by.device ? ` on ${by.device}` : ''}${full && by.project && by.name !== by.project ? ` · tab ${by.name}` : ''}`;
};
let art = null; // the one open: { slug, meta, at: which version }
function drawArts() {
  const list = state.artifacts || [];
  $('artsButton').hidden = !!POP; // always there, so it can be found before the first one
  const shut = localStorage.getItem('artsShut') === '1';
  $('sideArts').classList.toggle('shut', shut); $('artsButton').setAttribute('aria-expanded', String(!shut));
  if (!shut) localStorage.setItem('artsSeen', Date.now()); // seen: the list is in sight
  $('artsNew').hidden = !shut || !list.some((a) => a.updated > Number(localStorage.getItem('artsSeen') || 0)); // changed since the list was last open
  $('sideArtList').replaceChildren(...list.map((a) => { // in the sidebar, under the projects
    const item = el('div', { className: 'item', title: `${madeBy(a.by)} · ${a.version} · ${ago(a.updated)}` },
      el('button', { className: 'go', onclick: () => { hideDrawer(); openArt(a.slug); } }, el('span', { className: 'glyph', innerHTML: '<svg viewBox="0 0 16 16"><rect x="2.500" y="2.500" width="11" height="11" rx="2"/><path d="M2.500 6h11M6 6v7.500"/></svg>' }), el('span', { textContent: a.title })));
    item.append(el('a', { className: 'act', href: `/artifacts/${a.slug}/${a.version}/${a.key}/`, target: '_blank', rel: 'noopener', title: 'Open in new window', ariaLabel: `Open ${a.title} in a new window`, onclick: hideDrawer,
      innerHTML: '<svg viewBox="0 0 16 16"><path d="M9 2.500h4.500V7M13.500 2.500L7.500 8.500M11.500 9.500v3.500a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V5a.5.5 0 0 1 .5-.5h3.500"/></svg>' }));
    if (active === `a${a.slug}`) item.dataset.on = '';
    return item;
  }));
  if ($('arts').open) {
    $('artList').replaceChildren(...list.map((a) => {
      const row = el('div', { className: 'project' }, el('span', { className: 'glyph', innerHTML: '<svg viewBox="0 0 16 16"><rect x="2.500" y="2.500" width="11" height="11" rx="2"/><path d="M2.500 6h11M6 6v7.500"/></svg>' }),
        el('button', { className: 'open', onclick: () => openArt(a.slug) }, a.title, el('span', { textContent: `${madeBy(a.by)} · ${a.version} · ${ago(a.updated)}` })));
      row.dataset.slug = a.slug;
      return row;
    }));
  }
  if (art && $('artView').open) { // a new version while it is open: shown, if the live one was
    const now = list.find((a) => a.slug === art.slug);
    if (!now) { $('artView').close(); return; }
    if (now.version !== art.meta.versions.at(-1).id) {
      const wasLive = art.at === art.meta.versions.length - 1;
      api('GET', `artifacts/${art.slug}`).then((m) => { if (art?.slug !== m.slug) return; art.meta = m; if (wasLive) art.at = m.versions.length - 1; drawArt(); }, () => {});
    }
  }
}
function drawArt() {
  const m = art.meta; const v = m.versions[art.at]; const url = `/artifacts/${m.slug}/${v.id}/${m.key}/`; // its files load beside it, by relative path
  $('artTitle').textContent = m.title;
  $('artWhere').textContent = `${madeBy(v.by, true)} · ${ago(v.at)}${v.label ? ` · ${v.label}` : ''}`;
  $('artVersion').textContent = `${v.id} of ${m.versions.length}`;
  $('artPrev').disabled = art.at === 0; $('artNext').disabled = art.at === m.versions.length - 1;
  if ($('artFrame').getAttribute('src') !== url) frameFor(url);
  $('artOpen').href = url;
}
/** A new frame for each page: a browser can bring an old frame's page back from its history (Chrome on Android does, after a reload), and show it under another title. */
function frameFor(url) {
  const old = $('artFrame'); const f = old.cloneNode(false);
  if (url) f.src = url; else f.removeAttribute('src');
  old.replaceWith(f);
}
$('artsButton').onclick = () => { localStorage.setItem('artsShut', $('sideArts').classList.contains('shut') ? '0' : '1'); drawArts(); }; // folds open and shut
$('artsClose').onclick = () => $('arts').close();
$('artPrev').onclick = () => { if (art.at > 0) { art.at--; drawArt(); } };
$('artNext').onclick = () => { if (art.at < art.meta.versions.length - 1) { art.at++; drawArt(); } };
$('artClose').onclick = () => $('artView').close();
$('artView').addEventListener('close', () => { art = null; frameFor(''); drawArts(); });
// Moved by its head, as a window is
$('artView').querySelector('.artHead').addEventListener('pointerdown', (e) => {
  if (touch || e.button || e.target.closest('button')) return;
  const v = $('artView'); const [x0, y0] = (v.style.translate || '0px 0px').split(' ').map(parseFloat); const sx = e.clientX; const sy = e.clientY;
  const r = v.getBoundingClientRect(); $('artFrame').style.pointerEvents = 'none'; // or the page in it takes the pointer
  const move = (m) => { const dx = Math.max(-r.left, Math.min(innerWidth - r.right, m.clientX - sx)); const dy = Math.max(-r.top, Math.min(innerHeight - r.top - 40, m.clientY - sy)); v.style.translate = `${x0 + dx}px ${y0 + dy}px`; };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); $('artFrame').style.pointerEvents = ''; };
  addEventListener('pointermove', move); addEventListener('pointerup', up);
});
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('artView').open && $('artView').contains(document.activeElement)) $('artView').close(); });
$('artDelete').onclick = async () => {
  const a = art; if (!a) return;
  if (!await ask(`Delete ${a.meta.title}?`, 'All its versions go. Agents can\'t bring it back.', 'Delete', 'Keep')) return;
  try { await api('DELETE', `artifacts/${a.slug}`); } catch (e) { await ask("Couldn't delete it", e.message, 'OK'); return; }
  $('artView').close(); await load();
};
// A link an agent gave: …/#artifact=<slug>
const artFromLink = () => { const slug = /^#artifact=([0-9a-f]{12})$/.exec(location.hash)?.[1]; if (!slug) return; history.replaceState(null, '', location.pathname + location.search); openArt(slug); };
addEventListener('hashchange', artFromLink);

/** A question with two answers. Without `no` it only tells something. */
function ask(title, text, yes, no) {
  $('askTitle').textContent = title; $('askNo').textContent = no || ''; $('askNo').hidden = !no;
  $('askText').textContent = text; $('askYes').textContent = yes;
  $('ask').returnValue = ''; $('ask').showModal(); $('askYes').focus();
  return new Promise((done) => { $('ask').onclose = () => done($('ask').returnValue === 'yes'); });
}
$('askYes').onclick = () => $('ask').close('yes');
$('askNo').onclick = () => $('ask').close();

async function closeTab(t) {
  if (t.art) return closeArtTab(t);
  const going = (on) => { for (const x of document.querySelectorAll(`[data-id="${t.id}"]`)) x.toggleAttribute('data-going', on); };
  going(true);
  try { await api('DELETE', `tabs/${t.id}`); }
  catch (e) {
    if (e.status === 409) {
      if (!await ask(`Close ${t.name}?`, e.message, 'Close tab', 'Keep open')) return going(false);
      try { await api('DELETE', `tabs/${t.id}?force=1`); } catch (e2) { await ask(`${t.name} is still open`, e2.message, 'OK'); }
    } else if (e.status !== 404) { going(false); await ask(`${t.name} is still open`, e.message, 'OK'); return; }
  }
  if (active === t.id) { layout = prune(layout, (id) => id !== t.id); const i = state.tabs.findIndex((x) => x.id === t.id); active = leaves(layout)[0] || (state.tabs[i - 1] || state.tabs[i + 1])?.id || ''; }
  await load();
  if (!state.tabs.length) { $('switcher').close(); openMenu(); }
}

// ---------- projects
// A new tab is a device, a folder on it (its home folder or a project's) and what to open there.
let homeDevice = localStorage.getItem('homeDevice') || '';
let placeId = localStorage.getItem('place') || ''; // the chosen project, '' for the home folder
function choose(deviceId, projectId = '') {
  homeDevice = deviceId; placeId = projectId;
  localStorage.setItem('homeDevice', deviceId); localStorage.setItem('place', projectId);
}
const agents = new Map(); // device id -> its agents
// New tab by keyboard: type to find a project, left and right choose it, up and down the app, Enter opens, C continues.
let marked = ''; // the app chosen with up and down, '' for the one used here last
let steering = false; // an arrow was the last key: C means Continue, not a letter to search for
const findText = () => $('find').value.trim().toLowerCase();
let startDevice = ''; // the device before the search: its projects are chosen first
let byHand = false; // the project was chosen with an arrow or a click, so typing on keeps it
/** The folders to choose from: those of the chosen device, or while searching the matches on every device. */
function places() {
  const q = findText(); const on = (d) => [{ id: '', name: 'Home folder', device: d }, ...state.projects.filter((p) => p.device === d)];
  if (!q) return on(homeDevice);
  const name = (p) => p.name.toLowerCase();
  const found = state.devices.flatMap((d) => on(d.id)).filter((p) => name(p).includes(q)); const names = [...new Set(found.map(name))];
  // Names that start with the search first, and the same name on two devices side by side.
  return found.sort((a, b) => name(b).startsWith(q) - name(a).startsWith(q) || names.indexOf(name(a)) - names.indexOf(name(b)));
}
const isChosen = (p) => p.id === placeId && p.device === homeDevice;

const lastTab = (place, a) => state.tabs.findLast((t) => t.place === place && t.agent === a.id);

function agentRow(place, a) {
  const about = a.group ? `${a.group} ${a.group === 'Hermes' ? 'profile' : 'agent'}` : a.id === 'hermes' ? 'Default profile'
    : a.device && a.command !== a.name ? a.command : ''; // the user's own command
  const custom = !!a.device; // added by the user
  const row = el('div', { className: 'project' }, glyph(a),
    el('button', { className: 'open', onclick: (e) => openAgent(place, a, e.currentTarget) }, a.name, ...(about ? [el('span', { textContent: about })] : [])),
    ...(lastTab(place, a) || a.resumes ? [el('button', { className: 'btn cont', textContent: 'Continue', ariaLabel: `Continue ${a.name}`, onclick: (e) => openAgent(place, a, e.currentTarget, true) })] : []),
    ...(custom ? [el('button', { className: 'edit', textContent: 'Remove', ariaLabel: `Remove ${a.name}`, onclick: () => removeAgent(a) })] : []));
  row.dataset.id = a.id;
  return row;
}

function chips(box, list, on, pick, mark) {
  const at = box.scrollLeft;
  reflow(box, () => box.replaceChildren(...list.map((x) => {
    const b = el('button', { ariaPressed: String(typeof on === 'function' ? on(x) : x.id === on), onclick: () => pick(x) }, mark(x), x.name);
    if (x.id) b.dataset.id = x.id;
    return b;
  })));
  box.scrollLeft = at; // a redraw starts it at the front
}

const addChip = (text, label, onclick) => el('button', { className: 'new', textContent: text, ariaLabel: label, onclick });

async function drawMenu(look = true) {
  if (!state.devices.some((d) => d.id === homeDevice)) homeDevice = state.devices[0]?.id || '';
  const deviceId = homeDevice;
  const here = state.devices.find((d) => d.id === deviceId);
  const project = state.projects.find((p) => p.id === placeId && p.device === deviceId);
  if (!project) placeId = '';
  chips($('devices'), state.devices, deviceId, (d) => { $('find').value = ''; startDevice = d.id; pickPlace(d.id); }, (d) => deviceIcon(d.id));
  $('devices').append(addChip('+ Device', 'Add device', () => openDevicer(state.devices.find((d) => !d.container)?.id)));
  $('deviceNote').hidden = !here?.added;
  $('deviceNote').firstChild.textContent = here?.container ? `Container on ${here.on}` : 'Added by you';
  const list = places(); const several = new Set(list.map((p) => p.device)).size > 1;
  chips($('places'), list, isChosen, (p) => { byHand = true; pickPlace(p.device, p.id); }, (p) => icon(p.id ? 'folder' : 'home'));
  if (several) list.forEach((p, i) => $('places').children[i].append(el('span', { className: 'on', textContent: deviceName(p.device) })));
  if (!list.length) $('places').append(el('p', { className: 'none', textContent: 'No project with that name' }));
  $('places').append(addChip('+ Project', 'New project', () => edit(null)));
  $('placeNote').hidden = !project || !list.length;
  $('placeNote').firstChild.textContent = project?.path || '';
  const place = placeId || `home:${deviceId}`;
  const current = () => place === (placeId || `home:${homeDevice}`) && places().length > 0;
  if (!deviceId || !list.length) { $('keyC').hidden = true; return $('projects').replaceChildren(); }
  const rows = () => {
    $('projects').replaceChildren(...agents.get(deviceId).map((a) => agentRow(place, a)), el('button', { className: 'newrow', onclick: newCommand }, el('span', { className: 'plus', textContent: '+' }), 'New command'));
    const all = [...$('projects').querySelectorAll('.project')]; const last = project?.last || state.tabs.findLast((t) => t.place === place)?.agent;
    const at = (id) => agents.get(deviceId).findIndex((a) => a.id === id);
    markRow(all[Math.max(0, at(marked) < 0 ? at(last) : at(marked))]); // what Enter opens: the agent used here last
  };
  if (agents.has(deviceId)) rows(); else $('projects').replaceChildren(el('p', { textContent: `Looking for agents on ${deviceName(deviceId)}…` }));
  if (!look && agents.has(deviceId)) return; // only another project: the device has the same agents
  const before = JSON.stringify(agents.get(deviceId));
  try { agents.set(deviceId, await api('GET', `agents/${deviceId}`)); }
  catch (e) { if (current()) $('projects').replaceChildren(el('p', { textContent: e.message })); return; }
  if (current() && before !== JSON.stringify(agents.get(deviceId))) rows();
}
const redraw = (look) => { $('menuErr').textContent = ''; drawMenu(look); };
function markRow(row) {
  $('projects').querySelector('[data-main]')?.removeAttribute('data-main');
  row?.setAttribute('data-main', '');
  hintC();
  showMain();
}
const hintC = () => { $('keyC').hidden = !steering || !$('projects').querySelector('[data-main] .cont'); };
const typeHere = () => { if (!touch) $('find').focus({ preventScroll: true }); };
function pickPlace(deviceId, projectId = '') {
  const look = deviceId !== homeDevice;
  choose(deviceId, projectId); marked = ''; redraw(look); showChosen(); typeHere();
}
$('find').oninput = () => {
  steering = false;
  const list = places(); const q = findText();
  if (!q) byHand = false;
  if (!list.length) return redraw(false);
  // Names that start with the search go first, and among them those on the device you started from.
  const starts = list.filter((p) => p.name.toLowerCase().startsWith(q)); const from = starts.length ? starts : list;
  const best = (!q || byHand) && list.find(isChosen) || from.find((p) => p.device === startDevice) || from[0];
  pickPlace(best.device, best.id);
};
/** New tab keeps the height of the tallest device or project it has shown, so moving through them doesn't make it jump. */
let menuTall = 0;
const steadyMenu = () => { const m = $('menu'); if (!m.open) return; m.style.height = ''; menuTall = Math.max(menuTall, m.offsetHeight); m.style.height = `${menuTall}px`; };
const menuSizes = new ResizeObserver(steadyMenu);
for (const id of ['devices', 'deviceNote', 'places', 'placeNote', 'projects', 'menuErr']) menuSizes.observe($(id));
$('menu').addEventListener('keydown', (e) => {
  if (touch || e.isComposing || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
  const typing = e.target === $('find'); const step = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key];
  if (step) {
    e.preventDefault(); steering = true; $('menuErr').textContent = '';
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const list = places(); const next = list[list.findIndex(isChosen) + step];
      if (next) { byHand = true; pickPlace(next.device, next.id); }
    } else {
      const rows = [...$('projects').querySelectorAll('.project')]; const next = rows[rows.findIndex((r) => r.hasAttribute('data-main')) + step];
      if (next) { marked = next.dataset.id; markRow(next); }
    }
    hintC(); return typeHere();
  }
  const row = $('projects').querySelector('[data-main]');
  if (e.key === 'Enter' && typing) { e.preventDefault(); if (!e.repeat) row?.querySelector('.open').click(); return; }
  if (e.key.toLowerCase() === 'c' && steering) {
    e.preventDefault(); if (e.repeat) return;
    const go = row?.querySelector('.cont');
    if (go) go.click(); else if (row) $('menuErr').textContent = 'Nothing to continue here. Press Enter for a new session.';
    return;
  }
  if (e.key.length === 1 && e.key !== ' ' && !typing) typeHere(); // the letter then goes into the search
});
/** A mouse wheel scrolls a row sideways, without Shift, and glides to where it is going. */
function wheelRow(box) {
  let to = 0; let at = 0; let last = 0; let frame = 0;
  const step = (now) => {
    // Something else moved it, such as another tab that was chosen: leave it there.
    if (Math.abs(box.scrollLeft - at) > 2) { frame = 0; return; }
    at += (to - at) * (1 - Math.exp(-Math.max(0, Math.min(now - last, 50)) / 70)); last = Math.max(last, now); // a frame's time can be from just before the wheel
    if (Math.abs(to - at) < 0.5) at = to;
    box.scrollLeft = at; frame = at === to ? 0 : requestAnimationFrame(step);
  };
  box.addEventListener('wheel', (e) => {
    if (e.deltaX || e.ctrlKey) { cancelAnimationFrame(frame); frame = 0; return; }
    const from = frame ? to : box.scrollLeft;
    const next = Math.max(0, Math.min(box.scrollWidth - box.clientWidth, from + e.deltaY * (e.deltaMode === 1 ? 32 : 1))); // Firefox may count in lines
    if (next === from && !frame) return; // at its end: the window scrolls
    e.preventDefault(); to = next;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { box.scrollLeft = to; return; }
    if (!frame) { at = box.scrollLeft; last = performance.now(); frame = requestAnimationFrame(step); }
  }, { passive: false });
}
[$('tabs'), $('devices'), $('places')].forEach(wheelRow);
const showMain = () => { if (!touch) $('projects').querySelector('[data-main]')?.scrollIntoView({ block: 'nearest' }); };
/** The chosen one in view, and not under the + at the end. */
function showChosen() {
  for (const box of [$('devices'), $('places')]) {
    const on = box.querySelector('[aria-pressed=true]'); if (!on) continue;
    const room = box.clientWidth - box.querySelector('.new').offsetWidth;
    box.scrollLeft = Math.max(Math.min(box.scrollLeft, on.offsetLeft - 3), on.offsetLeft + on.offsetWidth + 3 - room);
  }
}
sortable($('places'), mover('projects', () => { render(); drawMenu(); }));
$('fullPerm').onclick = () => { fullPerm = !fullPerm; $('fullPerm').ariaChecked = String(fullPerm); };
function openMenu() {
  if (!$('menu').open) { $('find').value = ''; marked = ''; steering = byHand = false; fullPerm = false; $('fullPerm').ariaChecked = 'false'; } // off again each time: it is not for every tab
  redraw(); startDevice = homeDevice;
  // A search can go to any device: have its agents ready.
  if (!touch) for (const d of state.devices) if (d.id !== homeDevice && !agents.has(d.id)) api('GET', `agents/${d.id}`).then((list) => { if (!agents.has(d.id)) agents.set(d.id, list); }, () => {});
  if (!$('menu').open) $('menu').showModal(); showChosen(); showMain(); typeHere();
}

/** Go to a tab that is already open, and say so: you may be on it already. */
function goTo(t) {
  const here = t.id === active; show(t.id);
  if (popped.has(t.id) && !POP) openWindow(t); // it has its own window: bring that to the front
  else if (here) panes.get(t.id)?.hint('You are already in this tab', 2500);
}
/** A new session, or with `resume` the last one: its open tab, else the agent's last conversation in that folder. */
/** A new tab goes right after `after`, the tab you were on, not at the end. */
let fullPerm = false; // the switch in New tab: the agent starts with its flag for no permission questions
async function openTab(place, a, resume = false, after = active, full = false) {
  if (resume) {
    await load(); // it may have been closed on another device
    const last = lastTab(place, a);
    if (last) return goTo(last);
  }
  const size = panes.get(active)?.term || { cols: 120, rows: 32 };
  const t = await api('POST', 'tabs', { place, agent: a.id, cols: size.cols, rows: size.rows, continue: resume, after, full });
  active = t.id; await load(); show(t.id);
}
async function openAgent(place, a, btn, resume) {
  $('menuErr').textContent = ''; btn.disabled = true;
  try { await openTab(place, a, resume, active, fullPerm); $('menu').close(); panes.get(active)?.term.focus(); }
  catch (e) { $('menuErr').textContent = e.message; btn.disabled = false; }
}
async function removeAgent(a) {
  if (!await ask(`Remove ${a.name} from this list?`, 'Its open tabs stay open.', 'Remove', 'Cancel')) return;
  try { await api('DELETE', `agents/${a.id}`); } catch (e) { $('menuErr').textContent = e.message; }
  drawMenu();
}

// ---------- adding agents and devices
let adderDevice = '';
function newCommand() {
  adderDevice = homeDevice;
  $('adder').querySelector('form').reset(); $('adderErr').textContent = '';
  $('adderOn').textContent = `It joins the list for ${deviceName(adderDevice)}.`;
  $('menu').close(); $('adder').showModal();
}
$('adderBack').onclick = () => { $('adder').close(); openMenu(); };
$('adder').querySelector('form').onsubmit = async (e) => {
  e.preventDefault(); $('adderErr').textContent = '';
  const f = Object.fromEntries(new FormData(e.target));
  try { await api('POST', 'agents', { ...f, device: adderDevice }); $('adder').close(); openMenu(); }
  catch (err) { $('adderErr').textContent = err.message; }
};

async function addDevice(body) {
  const d = await api('POST', 'devices', body);
  choose(d.id);
  await load(); $('devicer').close(); openMenu();
}
let host = '';
async function openDevicer(id) {
  host = id; $('devicerErr').textContent = '';
  if (!$('devicer').open) { $('devicer').querySelector('form').reset(); $('menu').close(); $('devicer').showModal(); }
  chips($('hosts'), state.devices.filter((d) => !d.container), id, (d) => openDevicer(d.id), (d) => deviceIcon(d.id));
  $('containers').replaceChildren(el('p', { textContent: 'Looking for running containers…' }));
  let rows;
  try {
    const all = await api('GET', `containers/${id}`);
    rows = all.map((f) => {
      const b = el('button', { className: 'btn cont', textContent: f.added ? 'Added' : 'Add', disabled: f.added, ariaLabel: `Add ${f.container}` });
      b.onclick = async () => { b.disabled = true; try { await addDevice({ on: id, container: f.container }); } catch (e) { $('devicerErr').textContent = e.message; b.disabled = false; } };
      return el('div', { className: 'project' }, icon('container'), el('div', { className: 'in' }, f.container, el('span', { textContent: f.agents.join(', ') || 'No agents found' })), b);
    });
    const rest = rows.slice(all.filter((f) => f.agents.length).length);
    if (rest.length) {
      for (const r of rest) r.hidden = true;
      rows.push(el('button', { className: 'btn', textContent: `Show ${rest.length} without agents`, onclick: (e) => { for (const r of rest) r.hidden = false; e.currentTarget.remove(); } }));
    }
    if (!rows.length) rows = [el('p', { textContent: `No containers are running on ${deviceName(id)}.` })];
  } catch (e) { rows = [el('p', { textContent: e.message })]; }
  if (host === id) $('containers').replaceChildren(...rows);
}
$('devicerBack').onclick = () => { $('devicer').close(); openMenu(); };
$('devicer').querySelector('form').onsubmit = async (e) => {
  e.preventDefault(); $('devicerErr').textContent = ''; e.submitter.disabled = true;
  try { await addDevice(Object.fromEntries(new FormData(e.target))); } catch (err) { $('devicerErr').textContent = err.message; }
  e.submitter.disabled = false;
};
async function removeDevice(d) {
  if (!await ask(`Remove ${d.name} from Paddock?`, 'Nothing on it is changed.', 'Remove', 'Cancel')) return;
  try { await api('DELETE', `devices/${d.id}`); await load(); redraw(); } catch (e) { $('menuErr').textContent = e.message; }
}

// ---------- a file named in a terminal
let viewing = ''; // its address in this browser
/** A video or audio file plays from the device as it comes, whatever its size: the player asks for the parts it needs. */
const MEDIA = { mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', mkv: 'video/x-matroska', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', opus: 'audio/ogg' };
const mediaType = (p) => MEDIA[/\.(\w+)$/.exec(p)?.[1].toLowerCase()] || '';
const streamUrl = (device, p, tab) => `/api/files/${encodeURIComponent(device)}/raw?${new URLSearchParams({ path: p, ...(tab && { tab }) })}`;
const size = (n) => (n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1000)} KB` : `${(n / 1e6).toFixed(1)} MB`);
async function viewFile(path, file, device, src = '') { // src: where it streams from, instead of a file already here
  URL.revokeObjectURL(viewing); viewing = src || URL.createObjectURL(file);
  const kind = file.type.split('/')[0]; const pdf = file.type === 'application/pdf'; const name = path.split('/').pop();
  let show;
  if (kind === 'image') {
    show = el('img', { src: viewing, alt: name, draggable: false });
    show.onerror = () => { $('viewBody').classList.remove('zoom'); $('viewer').classList.remove('pic'); show.replaceWith(el('p', { textContent: "This picture can't be shown here. You can download it." })); };
  } else if (kind === 'video' || kind === 'audio') show = el(kind, { src: viewing, controls: true, autoplay: kind === 'video', muted: kind === 'video', playsInline: true });
  else if (kind === 'text') {
    const text = await file.slice(0, 1e6).text();
    show = el('pre', { tabIndex: 0, textContent: text || 'This file is empty.' });
    if (file.size > 1e6) show.append('\n\nThis is the first 1 MB. Download the file for the rest.');
  } else show = el('p', { textContent: pdf ? 'Open the PDF in its own window to read it.' : "This kind of file can't be shown here. You can download it." });
  $('viewName').textContent = name; $('viewWhere').textContent = `${deviceName(device)} · ${path.slice(0, -name.length - 1) || '/'} · ${size(file.size)}`;
  zoom.off(); if (kind === 'image') zoom.on(show);
  $('viewBody').classList.toggle('zoom', kind === 'image'); $('viewer').classList.toggle('pic', kind === 'image');
  $('viewBody').replaceChildren(show); $('viewOpen').hidden = !pdf; $('viewOpen').href = viewing; $('viewSave').href = src ? `${src}&download=1` : viewing; $('viewSave').download = name;
  if (!$('viewer').open) $('viewer').showModal();
  $('viewBody').scrollTop = 0; $('viewClose').focus({ preventScroll: true });
}
// A picture zooms with two fingers, the wheel, or a double tap, and moves with one finger or the mouse once it is bigger.
const zoom = (() => {
  let img = null; let s = 1; let x = 0; let y = 0; const fingers = new Map(); let pinch = null; let tap = 0; let kind = '';
  const stage = $('viewBody');
  const draw = () => {
    const w = img.offsetWidth * s; const h = img.offsetHeight * s;
    const mx = Math.max(0, (w - stage.clientWidth) / 2); const my = Math.max(0, (h - stage.clientHeight) / 2);
    x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
    img.style.transform = s === 1 ? '' : `translate(${x}px, ${y}px) scale(${s})`;
    stage.classList.toggle('in', s > 1);
  };
  const to = (next, px, py) => { // keeps the point under (px, py) where it is
    next = Math.min(8, Math.max(1, next));
    if (next > 1) stage.classList.add('in'); // the frame grows first, so the point is found where the picture then is
    const r = img.getBoundingClientRect(); const cx = r.left + r.width / 2; const cy = r.top + r.height / 2; // its centre on screen, as it is now
    x += (px - cx) * (1 - next / s); y += (py - cy) * (1 - next / s); s = next;
    if (s === 1) x = y = 0;
    draw();
  };
  stage.addEventListener('wheel', (e) => { if (!img) return; e.preventDefault(); to(s * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)), e.clientX, e.clientY); }, { passive: false });
  stage.addEventListener('dblclick', (e) => { if (img && kind !== 'touch') to(s > 1 ? 1 : 2.5, e.clientX, e.clientY); });
  stage.addEventListener('pointerdown', (e) => {
    kind = e.pointerType; if (!img || e.button > 0) return;
    stage.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s }; }
    if (e.pointerType === 'touch' && fingers.size === 1) { const now = performance.now(); if (now - tap < 300) { to(s > 1 ? 1 : 2.5, e.clientX, e.clientY); tap = 0; } else tap = now; }
  });
  stage.addEventListener('pointermove', (e) => {
    const was = fingers.get(e.pointerId); if (!img || !was) return;
    fingers.set(e.pointerId, [e.clientX, e.clientY]);
    if (fingers.size === 2 && pinch) {
      const [a, b] = [...fingers.values()];
      to(pinch.s * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      x += (e.clientX - was[0]) / 2; y += (e.clientY - was[1]) / 2; draw(); // the two fingers moving together move it too
    } else if (fingers.size === 1 && s > 1) { x += e.clientX - was[0]; y += e.clientY - was[1]; draw(); }
  });
  const up = (e) => { fingers.delete(e.pointerId); if (fingers.size < 2) pinch = null; };
  stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up);
  addEventListener('resize', () => img && draw());
  return { on(i) { img = i; s = 1; x = y = 0; fingers.clear(); pinch = null; }, off() { img = null; s = 1; stage.classList.remove('in'); }, get zoomed() { return !!img && (s > 1 || fingers.size > 0); } };
})();
$('viewClose').onclick = () => $('viewer').close();
$('viewer').addEventListener('close', () => { zoom.off(); $('viewBody').replaceChildren(); URL.revokeObjectURL(viewing); viewing = ''; });

// On a phone the dialogs are sheets: tap outside to close, or drag one down from anywhere. What is scrolled inside goes back to its top first.
for (const d of [$('menu'), $('editor'), $('adder'), $('devicer'), $('switcher'), $('settings'), $('installer'), $('viewer'), $('ask'), $('arts'), $('artView'), $('files')]) {
  const head = d.querySelector('h2');
  let g = null; // the drag: where it started, and how far down it is
  d.addEventListener('click', (e) => { if (e.target === d && (d === $('menu') || d === $('switcher') || d === $('settings') || d === $('installer') || d === $('viewer') || d === $('arts'))) d.close(); });
  const start = (x, y) => { g = { x, y, down: 0, on: false, trail: [[performance.now(), 0]] }; };
  const move = (y) => {
    const down = g.down = Math.max(0, y - g.y);
    g.trail.push([performance.now(), down]);
    d.style.translate = `0 ${down}px`;
  };
  const end = (ok) => {
    const { on, down, trail } = g; g = null;
    if (!on) return;
    const now = performance.now(); const [at, from] = trail.find(([t]) => now - t < 120) || [now, down]; // its speed in the last moment
    const speed = (down - from) / Math.max(16, now - at);
    const close = ok && (down > Math.min(90, d.offsetHeight * 0.35) || (down > 24 && speed > 0.4)); // far enough, or a flick
    const to = close ? `0 ${d.offsetHeight}px` : '0 0';
    d.style.translate = to;
    d.animate({ translate: [`0 ${down}px`, to] }, { duration: calm.matches ? 0 : 180, easing: 'ease-out' }).onfinish = () => { d.style.translate = ''; if (close) d.close(); };
  };
  const scrolled = (x) => { for (; x && d.contains(x); x = x.parentElement) if (x.scrollTop > 0) return true; return false; };
  d.addEventListener('touchstart', (e) => {
    if (g?.on) return end(false); // a second finger
    g = null;
    if (narrow.matches && e.touches.length === 1 && e.target !== d && !(d === $('viewer') && $('viewBody').contains(e.target) && $('viewBody').classList.contains('zoom'))) start(e.touches[0].clientX, e.touches[0].clientY);
  }, { passive: true });
  d.addEventListener('touchmove', (e) => {
    if (!g) return;
    if (lifted) return g.on ? end(false) : (g = null); // this finger is moving a tab in the list
    const { clientX: x, clientY: y } = e.touches[0];
    if (!g.on) {
      if (Math.hypot(x - g.x, y - g.y) < 4) return;
      if (y - g.y <= Math.abs(x - g.x) || !e.cancelable || (!head.contains(e.target) && scrolled(e.target))) { g = null; return; }
      g.on = true;
    }
    e.preventDefault(); move(y);
  }, { passive: false });
  d.addEventListener('touchend', () => { if (g) end(true); }); d.addEventListener('touchcancel', () => { if (g) end(false); });
  // In a narrow window on a computer: the title, with the mouse.
  head.onpointerdown = (e) => { if (narrow.matches && e.pointerType === 'mouse') { start(e.clientX, e.clientY); g.on = true; head.setPointerCapture(e.pointerId); } };
  head.onpointermove = (e) => { if (g?.on && e.pointerType === 'mouse') move(e.clientY); };
  head.onpointerup = head.onpointercancel = (e) => { if (g?.on && e.pointerType === 'mouse') end(e.type === 'pointerup'); };
}

let editing = null;
let fromSide = false; // opened from the sidebar, so don't go back to the menu
const back = () => { $('editor').close(); if (!fromSide) openMenu(); };
function edit(p, sidebar = false) {
  editing = p; fromSide = sidebar; hideDrawer();
  const f = $('editor').querySelector('form');
  $('editorTitle').textContent = p ? `Edit ${p.name}` : 'New project';
  $('remove').hidden = !p; $('editorErr').textContent = '';
  f.device.replaceChildren(...state.devices.map((d) => el('option', { value: d.id, textContent: d.name })));
  f.reset(); f.device.value = homeDevice || state.devices[0]?.id;
  if (p) for (const k of ['name', 'device', 'path']) f.elements[k].value = p[k];
  $('menu').close(); $('editor').showModal();
  seen = new Map();
  enter(f.path.value || '~');
}

// The folder browser in the project form. The list follows the typed path: the part after the last / narrows it.
// Going into a folder chooses it, and the line below the list always says which folder that is.
let browsing = 0;
let seen = new Map(); // folders already listed while the form is open: device + path -> listing
let mark = -1; // the row Enter and Tab pick
const form = $('editor').querySelector('form');
const join = (dir, name) => `${dir.replace(/\/$/, '')}/${name}`;
const bare = (dir) => dir.trim().replace(/(.)\/+$/, '$1');
async function listing(dir) {
  const key = `${form.device.value} ${dir}`;
  if (!seen.has(key)) {
    const got = api('GET', `folders/${form.device.value}?path=${encodeURIComponent(dir)}`);
    seen.set(key, got); got.catch(() => seen.delete(key));
  }
  return seen.get(key);
}
const row = (cls, name, text, go) => el('button', { type: 'button', className: cls, onclick: go }, icon(name), el('span', {}, ...[text].flat()));
function opensIn(dir, problem) {
  const on = deviceName(form.device.value);
  $('where').className = problem ? 'no' : '';
  $('where').replaceChildren(...(problem ? [problem] : ['Opens in ', el('b', { textContent: dir }), ` on ${on}`]));
  form.elements.name.placeholder = dir ? bare(dir).split('/').pop().replace(/^~?$/, 'Home') : '';
}
/** Go into a folder. The / at the end lets typing continue from there. */
async function enter(dir) {
  const n = ++browsing;
  let r;
  try { r = await listing(dir); } catch (e) { if (n === browsing) lost(dir, e.message); return; }
  if (n !== browsing) return;
  form.path.value = r.path.replace(/\/?$/, '/');
  draw(r, '', r.path);
}
function lost(dir, message) {
  mark = -1; opensIn('', message);
  $('folders').replaceChildren(row('', 'home', 'Go to the home folder', () => enter('~')));
}
/** Show what fits the typed text, without touching the text. */
async function follow() {
  const n = ++browsing;
  let typed = form.path.value.trim();
  if (!/^(~($|\/)|\/)/.test(typed)) typed = `~/${typed}`;
  const cut = typed.lastIndexOf('/');
  const dir = cut < 0 ? typed : typed.slice(0, cut) || '/'; const part = cut < 0 ? '' : typed.slice(cut + 1);
  if (!seen.has(`${form.device.value} ${dir}`)) await new Promise((ok) => setTimeout(ok, 250)); // still typing
  if (n !== browsing) return;
  try {
    const r = await listing(dir);
    const exact = part && r.folders.includes(part);
    const only = exact && !r.folders.some((x) => x !== part && x.toLowerCase().startsWith(part.toLowerCase()));
    const inside = only && await listing(join(r.path, part));
    if (n !== browsing) return;
    if (inside) draw(inside, '', inside.path);
    else draw(r, part, exact ? join(r.path, part) : part ? '' : r.path);
  } catch (e) { if (n === browsing) lost(dir, e.message); }
}
function draw(r, part, chosen) {
  const low = part.toLowerCase(); const box = $('folders');
  const hit = (x) => x.toLowerCase().indexOf(low);
  const fits = r.folders.filter((x) => hit(x) >= 0);
  if (part) fits.sort((a, b) => (hit(a) > 0) - (hit(b) > 0) || a.length - b.length); // those that start with it first
  const into = (x) => {
    const at = hit(x);
    return row('in', 'folder', part ? [x.slice(0, at), el('b', { textContent: x.slice(at, at + part.length) }), x.slice(at + part.length)] : x, () => enter(join(r.path, x)));
  };
  const hidden = part ? [] : fits.filter((x) => x.startsWith('.')); const shown = part ? fits : fits.filter((x) => !x.startsWith('.'));
  const head = el('div', { className: 'head' }, el('span', { textContent: part ? `In ${r.path}, matching “${part}”` : `Inside ${r.path}` }),
    ...(r.parent ? [el('button', { type: 'button', ariaLabel: `Up to ${r.parent}`, title: `Up to ${r.parent}`, onclick: () => enter(r.parent) }, icon('up'), 'Up')] : []));
  box.replaceChildren(head, ...(shown.length ? shown.map(into) : [el('p', { textContent: part ? 'Nothing here matches.' : 'No folders in here.' })]));
  if (hidden.length) {
    const more = el('button', { type: 'button', className: 'more', textContent: `Show ${hidden.length} hidden`, onclick: () => more.replaceWith(...hidden.map(into)) });
    box.append(more);
  }
  box.scrollTop = 0;
  point(part && shown.length ? 0 : -1);
  opensIn(chosen, chosen ? '' : shown.length ? `No folder called “${part}”. Pick one above.` : `There is no folder “${part}” in ${r.path}.`);
}
function point(i) {
  const all = [...$('folders').querySelectorAll('.in')];
  mark = all.length ? Math.min(i, all.length - 1) : -1;
  all.forEach((b, k) => b.toggleAttribute('data-on', k === mark));
  all[mark]?.scrollIntoView({ block: 'nearest' });
}
form.device.onchange = () => enter('~');
form.path.oninput = follow;
form.path.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); point(Math.max(0, mark + (e.key === 'ArrowDown' ? 1 : -1))); return; }
  if ((e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey)) && mark >= 0) { e.preventDefault(); $('folders').querySelectorAll('.in')[mark].click(); }
};
$('editor').querySelector('form').onsubmit = async (e) => {
  e.preventDefault();
  const b = e.submitter; b.disabled = true; $('editorErr').textContent = '';
  try {
    const body = Object.fromEntries(new FormData(e.target));
    body.path = bare(body.path);
    body.name = body.name.trim() || (body.path.replace(/\/+$/, '').split('/').pop().replace(/^~?$/, 'Home')).slice(0, 40);
    const saved = await api(editing ? 'PUT' : 'POST', 'projects' + (editing ? `/${editing.id}` : ''), body);
    choose(saved.device, saved.id);
    await load(); back();
  } catch (err) { $('editorErr').textContent = err.message; }
  b.disabled = false;
};
$('remove').onclick = async () => {
  if (!await ask(`Delete the project ${editing.name}?`, 'Its open tabs stay open.', 'Delete', 'Cancel')) return;
  try { await api('DELETE', `projects/${editing.id}`); await load(); back(); }
  catch (e) { $('editorErr').textContent = e.message; }
};
$('cancelEdit').onclick = back;
$('cancelMenu').onclick = () => $('menu').close();
$('editPlace').onclick = () => edit(state.projects.find((p) => p.id === placeId));
$('removeDevice').onclick = () => removeDevice(state.devices.find((d) => d.id === homeDevice));
$('newSide').onclick = () => edit(null, true);
$('add').onclick = openMenu;
// Files, at the top: the folder the open tab's shell is in now; with no tab open, home on this machine.
$('filesTop').onclick = async () => {
  const t = state.tabs.find((x) => x.id === active);
  if (t) showFiles(t.device, await tabFolder(t), t.id); else showFiles(homeDevice || state.devices[0]?.id, '~');
};
for (const d of [$('menu'), $('editor'), $('adder'), $('devicer'), $('switcher'), $('settings'), $('installer'), $('viewer'), $('arts'), $('artView'), $('files')]) d.addEventListener('close', () => { const t = panes.get(active)?.term; if (!t || document.querySelector('dialog:modal')) return; if (touch) keyboard(t, false); else t.focus(); });

// ---------- the keys a phone keyboard doesn't have, right above it
const CURSOR = { Up: 'A', Down: 'B', Right: 'C', Left: 'D', End: 'F', Home: 'H' };
// The layout is JuiceSSH's: two rows, with / | - sharing the width of two keys. 'empty' is a place the user keeps free.
const KEYS = [
  ['ESC', '\x1b', 'Escape'], ['/'], ['|'], ['-'], ['HOME', 'Home'], ['↑', 'Up'], ['END', 'End'], ['PGUP', '\x1b[5~', 'Page up'], ['📎', 'attach', 'Add a photo or file'], ['FN', 'fn', 'More keys'],
  ['TAB', '\t', 'Tab'], ['CTRL', 'ctrl', 'Control'], ['ALT', 'alt', 'Alt'], ['←', 'Left'], ['↓', 'Down'], ['→', 'Right'], ['PGDN', '\x1b[6~', 'Page down'], ['⏎', '\r', 'Enter'], ['⌨', 'keyboard', 'Show or hide the keyboard'],
];
// Shown by FN, in one row that scrolls sideways: what AI tools use first, then F1 to F12.
const MORE_KEYS = [
  ['A−', 'smaller', 'Smaller text'], ['A+', 'larger', 'Larger text'],
  ['⇧TAB', '\x1b[Z', 'Shift Tab'], ['^C', '\x03'], ['NEW LINE', '\n', 'New line'], ['@'], ['!'], ['\\', '\\', 'Backslash'], ['~'],
  ['ESC ESC', '\x1b\x1b', 'Escape twice'], ['^O', '\x0f'], ['^R', '\x12'], ['^T', '\x14'], ['^B', '\x02'], ['^X', '\x18'], ['^P', '\x10'], ['^D', '\x04'],
  ...['OP', 'OQ', 'OR', 'OS', '[15~', '[17~', '[18~', '[19~', '[20~', '[21~', '[23~', '[24~'].map((c, i) => [`F${i + 1}`, '\x1b' + c]),
].map(([label, code = label, name]) => [label, code, name || (/^\^[A-Z]$/.test(label) ? `Control ${label[1]}` : label)]);
const KEYBOARD = '<svg viewBox="0 0 24 24"><rect x="2.500" y="6" width="19" height="12" rx="1.500"/><path d="M6 9.500h.1M9 9.500h.1M12 9.500h.1M15 9.500h.1M18 9.500h.1M6 12h.1M9 12h.1M12 12h.1M15 12h.1M18 12h.1M8.500 15h7"/></svg>';
// The page gets shorter while the keyboard is open.
let tallest = innerHeight;
addEventListener('resize', () => { tallest = Math.max(tallest, innerHeight); });
matchMedia('(orientation: portrait)').addEventListener('change', () => { tallest = innerHeight; });
function toggleKeyboard() {
  const t = panes.get(active)?.term;
  if (!t) return;
  const open = (window.visualViewport?.height ?? innerHeight) < tallest - 120;
  keyboard(t, !open); // blurred first, also when opening: the terminal may still have focus after the keyboard was dismissed
}
const ARROWS = { Up: 'M12 19V5M5.5 11.500L12 5l6.500 6.500', Down: 'M12 5v14M5.500 12.500L12 19l6.500-6.500', Left: 'M19 12H5M11.500 5.500L5 12l6.500 6.500', Right: 'M5 12h14M12.500 5.500L19 12l-6.500 6.500' };
function release() { held.ctrl = held.alt = false; drawHeld(); }
function drawHeld() { for (const k of ['ctrl', 'alt']) $(`key-${k}`).ariaPressed = String(held[k]); }
function press(code) {
  const p = panes.get(active);
  if (!p) return;
  if (!CURSOR[code]) { if (code.length === 1 && code >= ' ') p.type(code); else { p.send(code); release(); } return; }
  const mod = 1 + (held.alt ? 2 : 0) + (held.ctrl ? 4 : 0);
  p.send(mod > 1 ? `\x1b[1;${mod}${CURSOR[code]}` : (p.term.modes.applicationCursorKeysMode ? '\x1bO' : '\x1b[') + CURSOR[code]);
  release();
}
// The phone's own picker, for photos and files: they go where a dropped file goes.
const CLIP = '<svg viewBox="0 0 24 24"><path d="M20 11.500l-8 8a5 5 0 0 1-7-7l8.500-8.500a3.300 3.300 0 0 1 4.700 4.700L9.700 17.200a1.700 1.700 0 0 1-2.400-2.400L15 7.100"/></svg>';
const picker = el('input', { type: 'file', multiple: true, hidden: true });
picker.onchange = () => { const files = [...picker.files]; picker.value = ''; if (files.length) panes.get(active)?.addFiles(files); };
document.body.append(picker);
const moreRow = el('div', { id: 'moreKeys' });
$('keys').append(moreRow);
for (const [label, code = label, name] of [...MORE_KEYS, ...KEYS]) {
  if (code === 'empty') { $('keys').append(el('span')); continue; }
  const b = el('button', { textContent: label, ariaLabel: name || (CURSOR[code] ? code : label), tabIndex: -1 });
  if (['/', '|', '-'].includes(label)) b.className = 'third';
  if (ARROWS[code]) { b.innerHTML = `<svg viewBox="0 0 24 24"><path d="${ARROWS[code]}"/></svg>`; }
  if (code === '\r') b.className = 'slim';
  if (code === '\r') b.innerHTML = '<svg viewBox="0 0 24 24"><path d="M19 6v6.500H5.500M10 8l-4.500 4.500L10 17"/></svg>';
  b.onmousedown = (e) => e.preventDefault(); // keep the keyboard open
  if (code === 'fn') { b.id = 'fn'; b.onclick = () => { showMore(moreRow.hidden); localStorage.setItem('moreKeys', moreRow.hidden ? '0' : '1'); }; }
  else if (code === 'smaller' || code === 'larger') b.onclick = () => setFont(fontSize + (code === 'larger' ? 1 : -1));
  else if (code === 'keyboard') { b.innerHTML = KEYBOARD; b.onclick = toggleKeyboard; }
  else if (code === 'attach') { b.className = 'slim'; b.innerHTML = CLIP; b.onclick = () => panes.get(active) && picker.click(); }
  else if (code in held) { b.id = `key-${code}`; b.ariaPressed = 'false'; b.onclick = () => { held[code] = !held[code]; drawHeld(); }; }
  else {
    let timer = null; let repeated = false;
    const stop = () => { clearTimeout(timer); timer = null; };
    const again = () => { repeated = true; press(code); timer = setTimeout(again, 70); };
    if (CURSOR[code] || /^PG/.test(label)) b.onpointerdown = () => { repeated = false; stop(); timer = setTimeout(again, 400); }; // hold to repeat
    b.onpointerup = b.onpointercancel = b.onpointerleave = stop;
    b.oncontextmenu = (e) => e.preventDefault();
    b.onclick = () => { if (!repeated) press(code); repeated = false; };
  }
  (MORE_KEYS.some((k) => k[0] === label) ? moreRow : $('keys')).append(b);
}
// A tap on these keys leaves the phone's keyboard as it was: the tap ends here, so the phone never moves the focus, and the key is pressed by hand.
// A swipe along the FN row still scrolls it: by then the touch can't be cancelled.
$('keys').addEventListener('touchend', (e) => { const b = e.target.closest('button'); if (!b || !e.cancelable) return; e.preventDefault(); b.click(); });
// Each key lights up as the finger lands, and stays lit a moment, so even a quick tap is seen.
let lit = null; let litX = 0;
const unlight = (b) => { const at = b.dataset.down; setTimeout(() => { if (b.dataset.down === at) b.classList.remove('down'); }, Math.max(0, 140 - (performance.now() - at))); };
$('keys').addEventListener('touchstart', (e) => { const b = e.target.closest('button'); if (!b) return; lit = b; litX = e.touches[0].clientX; b.dataset.down = performance.now(); b.classList.add('down'); }, { passive: true });
for (const t of ['touchend', 'touchcancel']) $('keys').addEventListener(t, () => { if (lit) unlight(lit); lit = null; }, { passive: true });
$('keys').addEventListener('touchmove', (e) => { if (lit && lit.closest('#moreKeys') && Math.abs(e.touches[0].clientX - litX) > 8) { unlight(lit); lit = null; } }, { passive: true }); // a swipe along the FN row is no press
function showMore(on) { moreRow.hidden = !on; $('fn').ariaExpanded = String(on); }
showMore(localStorage.getItem('moreKeys') === '1');
// Safari doesn't shrink the page for the keyboard, which would hide the keys behind it.
if (touch && window.visualViewport) visualViewport.addEventListener('resize', () => { $('app').style.height = `${visualViewport.height}px`; scrollTo(0, 0); });

// Tabs opened or closed on another device show up here too.
/** Loaded, or failed to: the animation over the empty page goes. */
$('emptyNew').onclick = () => openMenu();
const booted = () => { if (!state.tabs.length) render(); const b = $('boot'); if (b) fadeAway(b, () => b.remove()); };
const refresh = () => { if (!document.hidden) load().catch(() => {}); };
setInterval(refresh, 2000);
addEventListener('focus', () => panes.get(active)?.front());
document.addEventListener('visibilitychange', () => { refresh(); panes.get(active)?.front(); });
// Phones cut connections in the background. Coming back, each tab checks its own at once, and reconnects without waiting out the pause between tries.
const wake = () => { if (!document.hidden) for (const p of panes.values()) p.wake(); };
document.addEventListener('visibilitychange', wake); addEventListener('online', wake); addEventListener('pageshow', wake); addEventListener('focus', wake);
setInterval(() => { if (!document.hidden) for (const p of panes.values()) p.check(5000); }, 20000); // a network that changed under it
// Give popped-out windows a moment to say they are there, so the main page doesn't take their terminals.
new Promise((r) => setTimeout(r, POP ? 0 : 120)).then(load).finally(booted).then(() => { window.keepFocus?.(); if (!POP && location.hash.startsWith('#artifact=')) artFromLink(); else if (!state.tabs.length && !POP) openMenu(); }, (e) => { $('menuErr').textContent = e.message; $('menu').showModal(); });
