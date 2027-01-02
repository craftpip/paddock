// Can one read the letters in every picture of the program? Smallest letter in it, as measured in the program, times the size at which the page shows it: 11 px or more.
//   node site/readable.js [path …]      W=360,412 limits it
import { browser } from './chrome.js';
// file: [width of the program's window in the picture, its smallest letter in px]. A new picture of the program needs a line here.
const FROM = [[/^hero-(\d+)/, 11], [/^t-(900|652)/, 11], [/^t-(320)/, 12], [/^sync-(840)/, 11], [/^sync-(320)/, 12], [/^art-(\d+)/, 12], [/^paint-(\d+)/, 12], [/^ration-4x/, 11, 320], [/^side-4x/, 11, 320], [/^(voice|ask|tabs|atlas)-4x/, 12, 320], [/^plug-.*-w\./, 12, 720], [/^plug-/, 12, 340]];
const W = (process.env.W || '360,390,412,800,1300,1900').split(',').map(Number), LEAST = 11, pages = process.argv.slice(2).length ? process.argv.slice(2) : ['/', '/hub/', '/hub/?kind=plugin', '/hub/?i=craftpip/ration', '/hub/?i=craftpip/notes', '/docs/', '/gallery/'];
const c = await browser(), bad = new Map(); let n = 0, low = 99; try {
  for (const w of W) for (const p of pages) {
    await c.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: 1, mobile: w < 500 }); await c.go('/404-none'); await c.go(p);
    const all = await c.run(`(async () => { await new Promise((r) => setTimeout(r, 300)); for (const i of document.images) i.loading = 'eager'; await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), new Promise((r) => setTimeout(r, 2500))]); return [...document.images].filter((i) => i.getClientRects().length && /\\/img\\/[^/]+\\.webp/.test(i.currentSrc)).map((i) => [new URL(i.currentSrc).pathname.split('/').pop(), i.clientWidth]); })()`);
    for (const [f, shown] of all) { const r = FROM.find(([x]) => x.test(f)); n++; if (!r) { bad.set(`${f}: has no line in this file`, 1); continue; } const px = r[1] * shown / (r[2] || Number(f.match(r[0])[1])); low = Math.min(low, px); if (px < LEAST - 0.05) bad.set(`${px.toFixed(1)} px  ${p} ${f} at ${w}`, 1); }
  }
} finally { await c.close(); }
for (const k of bad.keys()) console.log(k); console.log(bad.size ? `${bad.size} pictures can’t be read, of ${n}.` : `All readable: ${n} pictures, smallest letter ${low.toFixed(1)} px.`); process.exitCode = bad.size ? 1 : 0;
