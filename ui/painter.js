/* The image editor. A pasted, dropped or attached picture can be drawn on, highlighted and cropped before it goes to the terminal.
   The crop is always there: pull its edges. Anywhere else a finger draws with the brush or the highlighter. Two fingers zoom. */
'use strict';
const painter = (() => {
  const $ = (id) => document.getElementById(id);
  const COLOURS = [['#ff4d4f', 'Red'], ['#ffd400', 'Yellow'], ['#2ecc71', 'Green'], ['#3d9bff', 'Blue'], ['#ffffff', 'White'], ['#111111', 'Black']];
  const WIDTH = { brush: 4, mark: 22 }; // on the screen, in CSS pixels
  const GRAB = 22; // how near a crop edge a finger must be, outside it
  const GRAB_IN = 12; // and inside it, where a finger near the edge more likely means to draw
  const d = $('painter'), area = $('paintArea'), cv = $('paintCanvas'), g = cv.getContext('2d');
  let img, shown, W, H, ops, line, tool, colour, view, live, grab, finish, drawing = 0, pointer = null;
  let zoom = { z: 1, x: 0, y: 0 }; let pinch = null; const fingers = new Map(); let box = { w: 1, h: 1 };

  for (const [c, name] of COLOURS) {
    const b = document.createElement('button');
    Object.assign(b, { type: 'button', ariaLabel: name, title: name }); b.style.background = c; b.dataset.colour = c;
    b.onclick = () => pick(c);
    $('paintColours').append(b);
  }
  for (const b of $('paintTools').children) b.onclick = () => use(b.dataset.tool);
  $('paintUndo').onclick = () => { ops.pop(); changed(); redraw(); };
  $('paintAttach').onclick = async () => { const f = await result(); finish?.(f); finish = null; d.close(); };
  $('paintCancel').onclick = () => d.close();
  d.addEventListener('close', () => { finish?.(null); finish = null; img?.close?.(); img = shown = null; });
  d.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && ops.length) { e.preventDefault(); $('paintUndo').click(); } });
  new ResizeObserver(() => d.open && fit()).observe(area);

  const full = () => ({ x: 0, y: 0, w: W, h: H });
  const crop = () => live || ops.findLast((o) => o.crop)?.crop || full();
  function pick(c) { colour = c; for (const b of $('paintColours').children) b.ariaPressed = String(b.dataset.colour === c); }
  function use(t) {
    tool = t;
    for (const b of $('paintTools').children) b.ariaPressed = String(b.dataset.tool === t);
  }
  function changed() { $('paintUndo').disabled = !ops.length; }

  /** The whole picture is on the screen, with the crop over it; two fingers or the wheel zoom in. */
  function fit() {
    if (!img) return;
    const r = area.getBoundingClientRect(); const dpr = devicePixelRatio || 1;
    box = { w: r.width, h: r.height };
    cv.width = Math.max(1, Math.round(r.width * dpr)); cv.height = Math.max(1, Math.round(r.height * dpr));
    place();
  }
  const base = () => Math.min((box.w - 2 * GRAB) / W, (box.h - 2 * GRAB) / H, 4);
  function place() {
    const s = base() * zoom.z;
    const lim = (size, room) => Math.max(0, (size - room) / 2 + GRAB); // the picture may not be pushed off the screen
    zoom.x = Math.min(lim(W * s, box.w), Math.max(-lim(W * s, box.w), zoom.x));
    zoom.y = Math.min(lim(H * s, box.h), Math.max(-lim(H * s, box.h), zoom.y));
    if (zoom.z === 1) zoom.x = zoom.y = 0;
    view = { x: 0, y: 0, w: W, h: H, s, ox: (box.w - W * s) / 2 + zoom.x, oy: (box.h - H * s) / 2 + zoom.y, dpr: devicePixelRatio || 1 };
    redraw();
  }
  /** Zooms to z, with the picture's point p (in its own pixels) at (sx, sy) on the screen. */
  function zoomTo(z, p, sx, sy) {
    zoom.z = Math.min(8, Math.max(1, z));
    const s = base() * zoom.z;
    zoom.x = sx - p[0] * s - (box.w - W * s) / 2; zoom.y = sy - p[1] * s - (box.h - H * s) / 2;
    place();
  }
  const redraw = () => { if (!drawing) drawing = requestAnimationFrame(() => { drawing = 0; draw(); }); };

  function stroke(c, o) {
    c.save();
    c.lineCap = c.lineJoin = 'round'; c.strokeStyle = o.colour; c.lineWidth = o.width;
    if (o.tool === 'mark') c.globalAlpha = 0.4; // one path is filled once, so where it crosses itself it doesn't get darker
    c.beginPath(); c.moveTo(...o.pts[0]);
    for (let i = 1; i < o.pts.length - 1; i++) { const [x, y] = o.pts[i], [nx, ny] = o.pts[i + 1]; c.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2); }
    c.lineTo(...o.pts.at(-1));
    c.stroke(); c.restore();
  }
  function paintOn(c) {
    c.drawImage(shown, 0, 0, W, H);
    for (const o of ops) if (o.pts) stroke(c, o);
    if (line) stroke(c, line);
  }
  function draw() {
    const { s, ox, oy, dpr, x, y, w, h } = view;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * (ox - x * s), dpr * (oy - y * s));
    g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); paintOn(g); g.restore();
    // Outside the crop is dimmed; the crop has a frame with corners to pull.
    const c = crop(); const L = ox + (c.x - x) * s, T = oy + (c.y - y) * s, R = L + c.w * s, B = T + c.h * s;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = 'rgba(0,0,0,.6)'; g.beginPath(); g.rect(ox, oy, w * s, h * s); g.rect(L, T, R - L, B - T); g.fill('evenodd');
    g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(L + 0.5, T + 0.5, R - L - 1, B - T - 1);
    g.lineWidth = 2; g.globalAlpha = 0.35; g.beginPath();
    for (const k of [1, 2]) { g.moveTo(L + (R - L) * k / 3, T); g.lineTo(L + (R - L) * k / 3, B); g.moveTo(L, T + (B - T) * k / 3); g.lineTo(R, T + (B - T) * k / 3); }
    g.lineWidth = 1; g.stroke(); g.globalAlpha = 1;
    const n = Math.min(18, (R - L) / 2, (B - T) / 2); g.lineWidth = 4; g.beginPath();
    for (const [cx, cy, dx, dy] of [[L, T, 1, 1], [R, T, -1, 1], [L, B, 1, -1], [R, B, -1, -1]]) { g.moveTo(cx, cy + dy * n); g.lineTo(cx, cy); g.lineTo(cx + dx * n, cy); }
    g.stroke();
  }

  const at = (e) => { const r = cv.getBoundingClientRect(); return [view.x + (e.clientX - r.left - view.ox) / view.s, view.y + (e.clientY - r.top - view.oy) / view.s]; };
  const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  /** The crop's edges near p, to pull; null when p is not near one, and a finger there draws. */
  function edges(p) {
    const c = crop(); const out = GRAB / view.s, inn = GRAB_IN / view.s;
    const near = (v, edge, sign) => { const dd = (v - edge) * sign; return dd > -inn && dd < out; }; // sign: which way is outside
    const within = (v, lo, hi) => v > lo - out && v < hi + out;
    const sides = {
      l: within(p[1], c.y, c.y + c.h) && near(p[0], c.x, -1), r: within(p[1], c.y, c.y + c.h) && near(p[0], c.x + c.w, 1),
      t: within(p[0], c.x, c.x + c.w) && near(p[1], c.y, -1), b: within(p[0], c.x, c.x + c.w) && near(p[1], c.y + c.h, 1),
    };
    if (sides.l && sides.r) sides[p[0] < c.x + c.w / 2 ? 'r' : 'l'] = false; // a small crop: the nearer side
    if (sides.t && sides.b) sides[p[1] < c.y + c.h / 2 ? 'b' : 't'] = false;
    return sides.l || sides.r || sides.t || sides.b ? sides : null;
  }
  const CURSORS = { lt: 'nwse-resize', rb: 'nwse-resize', rt: 'nesw-resize', lb: 'nesw-resize', l: 'ew-resize', r: 'ew-resize', t: 'ns-resize', b: 'ns-resize' };
  const cursor = (sides) => (sides ? CURSORS[['l', 'r'].filter((k) => sides[k]).join('') + ['t', 'b'].filter((k) => sides[k]).join('')] : 'crosshair');
  cv.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !img) return;
    cv.setPointerCapture(e.pointerId); e.preventDefault();
    fingers.set(e.pointerId, local(e));
    if (fingers.size === 2) { // two fingers zoom: what the first began is undone
      line = null; live = null; grab = null; pointer = null;
      const [a, b] = [...fingers.values()]; const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      pinch = { d: Math.max(1, Math.hypot(a[0] - b[0], a[1] - b[1])), z: zoom.z, p: [(mid[0] - view.ox) / view.s, (mid[1] - view.oy) / view.s] };
      return redraw();
    }
    if (fingers.size > 1 || pinch) return;
    pointer = e.pointerId;
    const p = at(e); const sides = edges(p);
    if (sides) grab = { p, c: crop(), sides };
    else { line = { tool, colour, width: WIDTH[tool] / view.s, pts: [p] }; redraw(); }
  });
  cv.addEventListener('pointermove', (e) => {
    if (fingers.has(e.pointerId)) fingers.set(e.pointerId, local(e));
    if (pinch && fingers.size >= 2) {
      const [a, b] = [...fingers.values()];
      return zoomTo(pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d, pinch.p, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    }
    if (e.pointerId !== pointer) { if (e.pointerType === 'mouse' && img && !fingers.size) cv.style.cursor = cursor(edges(at(e))); return; }
    const p = at(e);
    if (line) {
      const [lx, ly] = line.pts.at(-1);
      if (Math.hypot(p[0] - lx, p[1] - ly) * view.s >= 1.5) { line.pts.push(p); redraw(); }
      return;
    }
    if (!grab) return;
    const { c, sides } = grab; const dx = p[0] - grab.p[0], dy = p[1] - grab.p[1]; const min = Math.max(4, 32 / view.s);
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h;
    if (sides.l) x0 = clamp(x0 + dx, 0, x1 - min); if (sides.r) x1 = clamp(x1 + dx, x0 + min, W);
    if (sides.t) y0 = clamp(y0 + dy, 0, y1 - min); if (sides.b) y1 = clamp(y1 + dy, y0 + min, H);
    live = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; redraw();
  });
  const up = (e) => {
    fingers.delete(e.pointerId);
    if (!fingers.size) pinch = null; // a finger left after zooming draws nothing: lift it first
    if (e.pointerId !== pointer) return;
    pointer = null;
    if (line) { ops.push(line); line = null; }
    if (live) {
      const c = ops.findLast((o) => o.crop)?.crop || full();
      if (['x', 'y', 'w', 'h'].some((k) => Math.abs(live[k] - c[k]) > 0.5)) ops.push({ crop: live });
      live = null;
    }
    grab = null; changed(); redraw();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', (e) => {
    if (!img) return; e.preventDefault();
    const [sx, sy] = local(e);
    zoomTo(zoom.z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0025)), [(sx - view.ox) / view.s, (sy - view.oy) / view.s], sx, sy);
  }, { passive: false });
  cv.addEventListener('dblclick', () => { zoom = { z: 1, x: 0, y: 0 }; place(); }); // back to the whole picture

  /** The edited picture, or the file itself when nothing was changed. */
  async function result() {
    if (!ops.length) return file;
    const c = crop(); const k = document.createElement('canvas');
    k.width = Math.max(1, Math.round(c.w)); k.height = Math.max(1, Math.round(c.h));
    const x = k.getContext('2d'); x.translate(-Math.round(c.x), -Math.round(c.y));
    shown = img; paintOn(x); // the full-size picture, not the one sized for the screen
    const type = file.type === 'image/jpeg' ? 'image/jpeg' : 'image/png';
    const blob = await new Promise((r) => k.toBlob(r, type, 0.92));
    if (!blob) return file;
    return new File([blob], `${file.name.replace(/\.[^.]*$/, '') || 'image'}${type === 'image/jpeg' ? '.jpg' : '.png'}`, { type });
  }

  let file;
  /** Opens the editor on an image file. Gives the file to send, or null when it was cancelled. */
  async function edit(f, title, many) {
    if (d.open) d.close();
    try { img = await createImageBitmap(f, { imageOrientation: 'from-image' }); } catch { return f; } // can't be shown here: send it as it is
    file = f; W = img.width; H = img.height; ops = []; line = live = grab = pinch = null; pointer = null; fingers.clear(); zoom = { z: 1, x: 0, y: 0 };
    // A smaller copy to draw on the screen with; the full picture is used only when it is saved.
    const most = 2400; const k = Math.min(1, most / Math.max(W, H));
    shown = k < 1 ? await createImageBitmap(img, { resizeWidth: Math.round(W * k), resizeHeight: Math.round(H * k), resizeQuality: 'medium' }) : img;
    $('paintTitle').textContent = title; $('paintCancel').textContent = many ? 'Skip' : 'Cancel';
    pick(colour || COLOURS[0][0]); changed();
    d.showModal(); use('brush'); fit(); $('paintAttach').focus();
    return new Promise((done) => { finish = done; });
  }
  return { edit, editable: (f) => /^image\/(png|jpeg|webp|bmp|avif)$/.test(f.type) };
})();
