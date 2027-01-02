// Writes the website in docs/: node site/build.js. Its pages are kept in the repo, so GitHub Pages only serves files. Written by hand are docs/css, docs/js, docs/img and docs/gallery/*.js; what is here makes the HTML, the docs as text and their search.
import { createHash } from 'node:crypto'; import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'; import { ROOT } from './chrome.js'; import config from '../docs/js/config.js';
const HERE = fileURLToPath(new URL('.', import.meta.url)), own = (p) => readFileSync(join(HERE, p), 'utf8'); const write = (p, t) => { mkdirSync(dirname(join(ROOT, p)), { recursive: true }); writeFileSync(join(ROOT, p), t); }; const esc = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt()};`);
const program = config.program ? new URL(config.program).origin : '', data = new URL(config.data).origin; const icon = (...d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d.map((x, i) => `<path d="${x}"${i ? ' class="line"' : ''}/>`).join('')}</svg>`;
/** Every style, script and picture is asked for with a mark of what is in it, so that no browser mixes an old one with a new page. For modules the import map does it. */
const sum = (t) => createHash('sha256').update(t).digest('hex').slice(0, 8); const MODULES = readdirSync(join(ROOT, 'js')).filter((f) => f.endsWith('.js')).map((f) => [f, sum(readFileSync(join(ROOT, 'js', f)))]);
const marked = (t, path) => t.replace(/(?<= (?:href|src|data-src)=")([^"?#:]+\.(?:css|js|webp|png))(?=")/g, (to) => { const at = to.startsWith('/') ? join(ROOT, to) : join(ROOT, dirname(path), to); return existsSync(at) ? `${to}?v=${sum(readFileSync(at))}` : to; }).replace(/(?<= srcset=")[^"]+/g, (l) => l.split(', ').map((x) => { const [to, w] = x.split(' '); return `${to}?v=${sum(readFileSync(join(ROOT, dirname(path), to)))} ${w}`; }).join(', '));
const LINKS = [['', 'Overview'], ['gallery/', 'Gallery'], ['hub/', 'Hub'], ['docs/', 'Docs'], ['#install', 'Install']]; const KINDS = [['theme', 'Themes'], ['bubble', 'Bubbles'], ['effect', 'Effects'], ['plugin', 'Plugins']];
/** One page. {root} in it is the way to the front of the website. */
export function page({ path, title, about, body, scripts = [], plain = [], styles = [], head = '', text = '', type = '' }) {
  const lost = path === '404.html', root = lost ? '/' : '../'.repeat(path.split('/').length - 1) || './', in0 = path === 'index.html' ? '' : `${path.split('/')[0]}/`; const SITE = config.site;
  const twice = body.match(/ id="[^"]+"/g)?.find((x, n, l) => l.indexOf(x) !== n || / id="(bar|menu|finder|shade|main|hubToast|found0|hubSearch)"/.test(x)); if (twice) throw new Error(`${path}:${twice} is there twice.`);
  const map = JSON.stringify({ imports: Object.fromEntries(MODULES.map(([f, v]) => [`${root}js/${f}`, `${root}js/${f}?v=${v}`])) });
  write(path, marked(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'sha256-${createHash('sha256').update(map).digest('base64')}'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: ${data}; font-src 'self'; connect-src 'self' ${data}${program && ` ${program}`}; form-action 'self'${program && ` ${program}`}; base-uri 'none'">
<title>${esc(title)}</title>
<meta name="description" content="${esc(about)}">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme:light)"><meta name="theme-color" content="#202124" media="(prefers-color-scheme:dark)">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(about)}"><meta property="og:image" content="${SITE}/img/og.png"><meta name="twitter:card" content="summary_large_image">${lost ? '' : `<meta property="og:url" content="${SITE}/${path.replace(/index\.html$/, '')}"><link rel="canonical" href="${SITE}/${path.replace(/index\.html$/, '')}">`}
<link rel="icon" href="{root}img/icon.png">${text ? `<link rel="alternate" type="text/plain" href="${text}">` : ''}
<link rel="preload" href="{root}font/google-sans-flex.woff2" as="font" type="font/woff2" crossorigin><link rel="preload" href="{root}font/roboto.woff2" as="font" type="font/woff2" crossorigin>
${['site', ...styles].map((s) => `<link rel="stylesheet" href="${s.endsWith('/') ? s.slice(0, -1) : `{root}css/${s}.css`}">`).join('')}${head}
<script src="{root}js/shade.js"></script>
<script type="importmap">${map}</script>
</head>
<body${type ? ` data-type="${type}"` : ''}>
<a class="skip" href="#main">Skip to the content</a>
<header class="bar" id="bar"><button type="button" class="ic needsJs" id="menu" aria-label="Menu" aria-haspopup="dialog">${icon('M3 6h18M3 12h18M3 18h18')}</button><a class="name" href="{root}"><img src="{root}img/icon.png" width="28" height="28" alt="">Paddock</a><nav class="links" aria-label="Main">${LINKS.map(([p, n]) => `<a href="{root}${p}"${p === in0 && !lost ? ' aria-current="page"' : ''}>${n}</a>`).join('')}</nav><button type="button" class="find0 needsJs" id="finder" aria-haspopup="dialog" aria-label="Search the docs and the Hub" aria-keyshortcuts="/">${icon('M10.500 17a6.500 6.500 0 1 0 0-13 6.500 6.500 0 0 0 0 13zM15.300 15.300L20.500 20.500')}<span>Search</span><kbd>/</kbd></button><button type="button" class="ic needsJs" id="shade" aria-label="Dark or light">${icon('M12 3.500a8.500 8.500 0 1 0 0 17z', 'M12 3.500a8.500 8.500 0 0 1 0 17')}</button></header>
<main id="main" tabindex="-1">
${body}
</main>
<footer><div class="in foot"><div><p>Paddock</p><a href="{root}">Overview</a><a href="{root}gallery/">Gallery</a><a href="{root}#install">Install</a><a href="{root}docs/new/">What’s new</a><a href="${config.paddock}">Paddock on GitHub</a></div><div><p>Docs</p><a href="{root}docs/start/">Using Paddock</a><a href="{root}docs/agents/">Working with agents</a><a href="{root}docs/safe/">Running it safely</a><a href="{root}docs/troubleshooting/">Troubleshooting</a><a href="{root}docs/faq/">Questions</a></div><div><p>Hub</p>${KINDS.map(([k, n]) => `<a href="{root}hub/?kind=${k}">${n}</a>`).join('')}<a href="{root}hub/make/">Make something</a><a href="{root}hub/publish/">Publish</a><a data-support hidden>Support Paddock</a></div></div><div class="in footEnd">Free and open source, MIT licence. Everything on the Hub is free too.</div></footer>
<script type="module" src="{root}js/page.js"></script>${scripts.map((s) => `<script type="module" src="{root}js/${s}.js"></script>`).join('')}${plain.map((s) => `<script src="${s}"></script>`).join('')}
</body>
</html>
`.replaceAll('{root}#', root === './' ? '#' : `${root}#`).replace(/\{root\}(?=[a-z])/g, root === './' ? '' : root).replaceAll('{root}', root), path));
}
/** site/pages/*.html: a first comment with what page() takes, in JSON, then the page. */
const HOW = own('how.html'); for (const f of readdirSync(join(HERE, 'pages'))) { const t = own(`pages/${f}`).replaceAll('{how}', HOW), m = /^<!--\s*(\{[\s\S]*?\})\s*-->\n/.exec(t); page({ ...JSON.parse(m[1]), body: t.slice(m[0].length) }); }
const { default: docs, pages } = await import('./docs.js'); await docs({ page, write });
/** Addresses from before the Hub was a page of this website: each leads to where its content is now. GitHub Pages can't send people on by itself. */
const old = (path, to, text) => { write(`${path}index.html`, `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Moved: Paddock</title>\n<link rel="canonical" href="${config.site}${to}">\n<script src="/js/old.js"></script>\n<meta http-equiv="refresh" content="1;url=${to}">\n</head>\n<body><p>This page is now at <a href="${to}">${config.site}${to}</a>.</p></body>\n</html>\n`); if (text) write(`${path}index.txt`, `This page is now at ${config.site}${to}index.txt\n`); };
for (const [k] of KINDS) old(`hub/${k}s/`, `/hub/?kind=${k}`); old('hub/item/', '/hub/');
for (const p of pages()) { const at = `docs/${p.name ? `${p.name}/` : ''}`; old(`hub/${at}`, `/${at}`, true); } write('hub/docs/all.txt', `All of the docs are now at ${config.site}/docs/all.txt\n`); write('hub/llms.txt', `This file is now at ${config.site}/llms.txt\n`);
