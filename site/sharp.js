// Is every picture of the website sharp? The file that the browser chose has to have at least as many pixels as it is shown with.
//   node site/sharp.js [path …]      W=360,412 R=3 limits it
import { browser } from './chrome.js';
const W = (process.env.W || '360,390,412,800,1300,1900').split(',').map(Number), R = (process.env.R || '1,2,2.625,3').split(',').map(Number), LEAST = 0.95;
const pages = process.argv.slice(2).length ? process.argv.slice(2) : ['/', '/gallery/', '/hub/', '/hub/?kind=plugin', '/hub/?i=craftpip/ration', '/hub/?i=craftpip/notes', '/hub/?i=craftpip/harbour', '/hub/?i=craftpip/paper-boat', '/hub/make/', '/docs/', '/docs/start/'];
const bad = new Map(); let n = 0; const jobs = pages.flatMap((p) => W.flatMap((w) => R.map((r) => [p, w, r]))); const c0 = Date.now();
await Promise.all([0, 1, 2, 3].map(async () => {
  const c = await browser(); try {
    for (let j; (j = jobs.shift());) {
      const [p, w, r] = j; await c.cdp('Emulation.setDeviceMetricsOverride', { width: w, height: 900, deviceScaleFactor: r, mobile: w < 500 }); await c.go('/404-none'); await c.go(p);
      const all = await c.run(`(async () => { const wait = (t) => new Promise((r) => setTimeout(r, t)); for (let t = 0; t < 40 && /^Opening it/.test(document.querySelector('main').innerText.trim()); t++) await wait(100); if (/^Opening it/.test(document.querySelector('main').innerText.trim())) return [['the page isn’t drawn', 0, 0, 0]]; await wait(250); for (const i of document.images) i.loading = 'eager'; await wait(50); await Promise.race([Promise.all([...document.images].map((i) => i.decode().catch(() => {}))), wait(6000)]);
        return Promise.all([...document.images].filter((i) => i.getClientRects().length && !/svg/.test(i.currentSrc)).map(async (i) => { const b = await createImageBitmap(await (await fetch(i.currentSrc)).blob()).catch(() => ({ width: 0, height: 0 })); const s = getComputedStyle(i), bw = i.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight), bh = i.clientHeight - parseFloat(s.paddingTop) - parseFloat(s.paddingBottom); const k = s.objectFit === 'cover' ? Math.max(bw / b.width, bh / b.height) : s.objectFit === 'contain' ? Math.min(bw / b.width, bh / b.height) : Math.max(bw / b.width, bh / b.height); return [new URL(i.currentSrc).pathname, Math.round(bw), b.width, 1 / k / devicePixelRatio]; })); })()`);
      for (const [f, shown, has, k] of all) { n++; if (!(k >= LEAST)) { const o = bad.get(`${p} ${f}`) || { worst: 9, at: [] }; if (k < o.worst) { o.worst = k; o.says = `${shown} px at ${r}x, file ${has}`; } o.at.push(`${w}@${r}`); bad.set(`${p} ${f}`, o); } }
    }
  } finally { await c.close(); }
}));
for (const [k, o] of [...bad].sort((a, b) => a[1].worst - b[1].worst)) console.log(`${o.worst.toFixed(2)}  ${k}  ${o.says}  (${o.at.length} times)`);
console.log(bad.size ? `${bad.size} pictures aren’t sharp, of ${n} looked at.` : `All sharp: ${n} pictures looked at.`); process.exitCode = bad.size ? 1 : 0;
