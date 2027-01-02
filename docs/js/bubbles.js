// Draws a bubble file (see FORMAT.md): flat shapes in a circle of radius 1, moved by what Paddock knows of the voice and the phone.
import { colourOf } from './draw.js';
const DROP = Math.PI / 2; // tilt 1 is a quarter turn
/** now: { level, time, travel, tilt, lean, state }. The middle of `g` is the middle of the bubble, `R` its radius in pixels. */
export function drawBubble(g, R, b, theme, now) {
  const sum = (terms) => (terms || []).reduce((s, t) => s + t.times * (t.wave ? Math.sin(2 * Math.PI * (now[t.by] / t.wave + (t.phase || 0))) : now[t.by]), 0);
  const lean = Math.max(-1, Math.min(1, now.lean)), far = Math.abs(lean);
  const seen = (s) => { if (!s) return 1; const side = s.side ?? 1, other = (lean > 0 ? s.above : s.below) ?? 1; return side * (1 - far) + other * far; };
  g.save(); g.beginPath(); g.arc(0, 0, R, 0, 7); g.clip(); g.fillStyle = colourOf(b.back || 'raise', theme); g.fillRect(-R, -R, 2 * R, 2 * R); g.scale(R, R); g.lineJoin = g.lineCap = 'round';
  for (const l of b.layers) {
    if (l.in && !l.in.includes(now.state)) continue; const m = l.move || {}; const alpha = Math.max(0, Math.min(1, (l.alpha ?? 1) + sum(m.alpha))) * seen(l.seen); if (alpha <= 0.002) continue;
    g.save(); g.globalAlpha = alpha; g.beginPath();
    if (l.shape === 'water') g.rotate(-now.tilt * DROP); // it keeps level: down is where the phone's low side is
    const pts = l.points || []; const mid = l.shape === 'path' ? [0, 1].map((i) => (Math.min(...pts.map((p) => p[i])) + Math.max(...pts.map((p) => p[i]))) / 2) : l.at; // turn and scale go round its own middle
    g.translate(mid[0] + sum(m.x), mid[1] + sum(m.y)); g.rotate((sum(m.turn) * Math.PI) / 180); const k = Math.max(0, 1 + sum(m.scale)); if (!k) { g.restore(); continue; }
    if (l.shape === 'circle') g.arc(0, 0, l.r * k, 0, 7);
    else if (l.shape === 'path') {
      const p = pts.map(([x, y]) => [(x - mid[0]) * k, (y - mid[1]) * k]);
      if (!l.smooth || p.length < 3) { p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (!l.open) g.closePath(); }
      else { const n = p.length, half = (i, j) => [(p[i % n][0] + p[j % n][0]) / 2, (p[i % n][1] + p[j % n][1]) / 2]; // round corners: through the middles of its sides, or from end to end when open
        if (l.open) { g.moveTo(...p[0]); for (let i = 1; i < n - 1; i++) g.quadraticCurveTo(...p[i], ...(i === n - 2 ? p[n - 1] : half(i, i + 1))); } else { g.moveTo(...half(n - 1, 0)); for (let i = 0; i < n; i++) g.quadraticCurveTo(...p[i], ...half(i, i + 1)); g.closePath(); } }
    } else { // water: the surface from side to side, then down past the bottom
      const top = (x) => (l.waves || []).reduce((s, w) => s + w.high * Math.sin(2 * Math.PI * (x / w.long + now.time * (w.speed || 0))), 0);
      g.moveTo(-3, 4); for (let i = 0; i <= 48; i++) { const x = -1.5 + i / 16; g.lineTo(x, top(x) * k); } g.lineTo(3, 4); g.closePath();
    }
    if (l.fill) { g.fillStyle = colourOf(l.fill, theme); g.fill(); } if (l.line) { g.strokeStyle = colourOf(l.line, theme); g.lineWidth = l.width ?? 0.04; g.stroke(); }
    g.restore();
  }
  g.restore();
}
/** A canvas with a bubble that moves, at most 30 pictures a second, and only while it can be seen. `now` may be changed at any time. */
export function bubbleCanvas(bubble, theme, now = {}, size = 160) {
  const c = document.createElement('canvas'), d = Math.min(2, devicePixelRatio || 1); c.width = c.height = size * d; c.style.width = c.style.height = `${size}px`; c.className = 'bubble';
  const live = { c, bubble, theme, now: { level: 0, time: 0, travel: 0, tilt: 0, lean: 0.2, state: 'hears', ...now }, auto: false, stop: false }; let was = 0, shows = true; const calm = matchMedia('(prefers-reduced-motion:reduce)');
  new IntersectionObserver(([e]) => { shows = e.isIntersecting; }).observe(c);
  live.draw = () => { const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.translate(c.width / 2, c.height / 2); drawBubble(g, c.width / 2, live.bubble, live.theme, live.now); };
  const step = (at) => { if (live.stop) return; requestAnimationFrame(step); if (!shows || document.hidden || at - was < 32) return; const dt = Math.min(0.1, (at - was) / 1000); was = at; const n = live.now;
    if (!calm.matches) { n.time += dt; if (live.auto) n.level = n.state === 'hears' || n.state === 'speaks' ? Math.max(0, 0.42 + 0.3 * Math.sin(n.time * 5.1) + 0.28 * Math.sin(n.time * 8.7 + 1)) * (Math.sin(n.time * 0.9) > -0.5 ? 1 : 0.1) : 0; n.travel += dt * (1 + 4 * n.level); } live.draw(); };
  requestAnimationFrame(step); return live;
}
