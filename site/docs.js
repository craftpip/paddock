// The docs: site/text/*.md to docs/docs/<name>/index.html and index.txt, docs/docs/all.txt, docs/docs/search.json and docs/llms.txt. Called by build.js.
// A page begins with "# Title" and lines "about:", "group:", "updated:" and, if one needs something first, "first:". Then an empty line and the text:
// the usual marks, and   ```js hello.js   (the file's name over the code),   > Note: …  > Tip: …  > Warning: …   and {{plugin-guide}}.
import { readFileSync, readdirSync } from 'node:fs'; import { join } from 'node:path'; import { fileURLToPath } from 'node:url'; import config from '../docs/js/config.js'; import { LICENCES } from '../docs/js/format.js'; const HERE = fileURLToPath(new URL('.', import.meta.url));
const esc = (t) => t.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt()};`); const slug = (t) => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** Inline marks can have code inside: **`x`** and [`x`](y). So code is set aside first. */
const marks = (t) => { const kept = []; return esc(t.replace(/`([^`]+)`/g, (_, c) => `\u0001${kept.push(`<code>${esc(c)}</code>`) - 1}\u0002`)).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2">$1</a>').replace(/\u0001(\d+)\u0002/g, (_, n) => kept[n]); };
const plain = (t) => t.replace(/`([^`]+)`/g, '$1').replace(/\*\*(.+?)\*\*/g, '$1').replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1').replace(/\\\|/g, '|');
const LANGS = { js: 'JavaScript', json: 'JSON', sh: 'Terminal', html: 'HTML', css: 'CSS', text: 'Text' };
/** The colours in code: remarks, text in quotes, words of the language, numbers. Only for the eye: the text stays as it is. */
const WORDS = /^(?:const|let|var|function|return|if|else|for|of|in|while|new|await|async|try|catch|throw|true|false|null|undefined|typeof|import|export|from|class|break|continue|this)$/;
const paint = (code, lang) => { if (!['js', 'json', 'sh', 'html', 'css'].includes(lang)) return esc(code); const re = lang === 'sh' ? /(^|\s)(#.*)|('[^'\n]*'|"[^"\n]*")/gm : lang === 'html' ? /()(<!--[\s\S]*?-->)|("[^"\n]*")/g : /()(\/\*[\s\S]*?\*\/|(?<!:)\/\/.*)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(#[0-9a-fA-F]{3,8}\b|\b\d[\d.]*\b)|([A-Za-z_$][\w$]*)/g; let out = '', at = 0; for (const m of code.matchAll(re)) { const [all, gap = '', rem, str, num, word] = m; out += esc(code.slice(at, m.index) + gap); const k = rem ? 'cr' : str ? 'cs' : num ? 'cn0' : word && WORDS.test(word) ? 'ck' : ''; const t = esc(all.slice(gap.length)); out += k ? `<span class="${k}">${t}</span>` : t; at = m.index + all.length; } return out + esc(code.slice(at)); };
export const codeBox = (code, lang, name) => `<div class="code"><div class="codeTop"><span>${esc(name || LANGS[lang] || 'Text')}</span><button type="button" class="copy needsJs"${name ? ` aria-label="Copy ${esc(name)}"` : ''}>Copy</button></div><pre tabindex="0"><code>${paint(code, lang)}</code></pre></div>`;
export function html(md) {
  const heads = [], ids = new Set(); const idOf = (t) => { const s = slug(plain(t)) || 'part'; let id = s; for (let n = 2; ids.has(id); n++) id = `${s}-${n}`; ids.add(id); return id; };
  const blocks = (lines) => {
    const out = []; let i = 0;
    while (i < lines.length) {
      const l = lines[i]; let m;
      if (!l.trim()) { i++; continue; }
      if ((m = /^```(\w*) ?(.*)$/.exec(l))) { const code = []; i++; while (i < lines.length && !/^```/.test(lines[i])) code.push(lines[i++]); i++; out.push(codeBox(code.join('\n'), m[1], m[2])); continue; }
      if ((m = /^(#{1,4}) (.+)/.exec(l))) { const n = m[1].length, id = idOf(m[2]); if (n === 2 || n === 3) heads.push([n, id, m[2]]); out.push(`<div class="h"><h${n} id="${id}">${marks(m[2])}</h${n}><a href="#${id}" aria-label="Link to “${esc(plain(m[2]))}”">#</a></div>`); i++; continue; }
      if ((m = /^> (Note|Tip|Warning): (.*)/.exec(l))) { const t = [m[2]]; i++; while (i < lines.length && /^>/.test(lines[i])) t.push(lines[i++].replace(/^> ?/, '')); out.push(`<div class="box ${{ Note: 'says', Tip: 'tip', Warning: 'warning' }[m[1]]}" role="note">${blocks(t).replace('<p>', `<p><strong>${m[1]}:</strong> `)}</div>`); continue; }
      if (/^\|/.test(l)) {
        const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++].replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'))); const [head, , ...body] = rows; const many = head.length > 2; const role = (r) => (many ? ` role="${r}"` : ''); // on a phone a wide table becomes a list, and the roles keep it a table for screen readers
        out.push(`<div class="table${many ? ' many' : ''}"><table${role('table')}><thead${role('rowgroup')}><tr${role('row')}>${head.map((c) => `<th scope="col"${role('columnheader')}>${marks(c)}</th>`).join('')}</tr></thead><tbody${role('rowgroup')}>${body.map((r) => `<tr${role('row')}>${r.map((c, n) => `<td${role('cell')}${many && n ? ` data-of="${esc(plain(head[n]))}"` : ''}>${marks(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); continue;
      }
      if (/^(-|\d+\.) /.test(l)) {
        const ol = /^\d/.test(l), first = ol ? parseInt(l, 10) : 1, mark = ol ? /^\d+\. / : /^- /, items = [];
        while (i < lines.length) { const t = lines[i]; if (mark.test(t)) items.push([t.replace(mark, '')]); else if (/^ {2,}\S/.test(t)) items.at(-1).push(t); else if (!t.trim() && /^ {2,}\S/.test(lines[i + 1] || '')) items.at(-1).push(''); else if (!t.trim() && mark.test(lines[i + 1] || '') && (!ol || parseInt(lines[i + 1], 10) > 1)) { /* the next one */ } else break; i++; }
        const item = ([a, ...more]) => { const by = Math.min(...more.filter((x) => x.trim()).map((x) => /^ */.exec(x)[0].length)); return blocks([a, ...more.map((x) => x.slice(by))]).replace(/^<p>([\s\S]*?)<\/p>/, '$1'); };
        out.push(`<${ol ? `ol${first > 1 ? ` start="${first}"` : ''}` : 'ul'}>${items.map((x) => `<li>${item(x)}</li>`).join('')}</${ol ? 'ol' : 'ul'}>`); continue;
      }
      const p = []; while (i < lines.length && lines[i].trim() && (!p.length || !/^(#{1,4} |\||- |\d+\. |```|> )/.test(lines[i]))) p.push(lines[i++]); out.push(`<p>${marks(p.join(' '))}</p>`);
    }
    return out.join('\n');
  };
  return { html: blocks(md.split('\n')), heads };
}
export function pages() {
  const read = (p) => readFileSync(join(HERE, p), 'utf8');
  return readdirSync(join(HERE, 'text')).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const t = read(`text/${f}`), at = t.indexOf('\n\n'), [title, ...lines] = t.slice(0, at).split('\n'); const o = Object.fromEntries(lines.map((l) => { const n = l.indexOf(': '); return [l.slice(0, n), l.slice(n + 2)]; })); const name = f.replace(/^\d+-|\.md$/g, '');
    for (const k of ['about', 'group', 'updated']) if (!o[k]) throw new Error(`site/text/${f} has no “${k}”.`);
    return { ...o, name: name === 'index' ? '' : name, title: title.replace(/^# /, ''), md: t.slice(at).replace('{{not-yet}}', () => read('not-yet.md').trim()).replace('{{licences}}', () => `${LICENCES.slice(0, -1).map((l) => `\`${l}\``).join(', ')} and \`${LICENCES.at(-1)}\``).replace('{{plugin-guide}}', () => read('../ui/plugin-guide.md').replace(/^# .+\n+/, '')).trim() };
  });
}
/** The text under each heading, for the search. */
function parts(p) {
  const out = [{ h: '', id: '', t: p.about }]; const { heads } = html(p.md); let n = 0, code = false;
  for (const l of p.md.split('\n')) { if (/^\s*```/.test(l)) { code = !code; continue; } if (!code && /^#{2,3} /.test(l)) { const [, id, h] = heads[n++]; out.push({ h: plain(h), id, t: '' }); continue; } if (/^\|[-| ]+\|$/.test(l)) continue; out.at(-1).t += ` ${code ? l : plain(l.replace(/^(\s*(-|\d+\.)|>|####) /, '').replace(/(?<!\\)\|/g, ' '))}`; }
  return out.map((x) => [`${p.name ? `${p.name}/` : ''}${x.id ? `#${x.id}` : ''}`, p.name ? p.title : 'Overview', x.h, x.t.replace(/\s+/g, ' ').trim()]);
}
const day = (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
export default async function docs({ page, write }) {
  const SITE = config.site;
  const all = pages(), at = (x) => `{root}docs/${x.name ? `${x.name}/` : ''}`, called = (x) => (x.name ? x.title : 'Overview'); const groups = [...new Set(all.map((p) => p.group))];
  const text = (p) => `# ${p.title}\n\n${p.about}\n\n${p.first ? `What you need first: ${p.first}\n\n` : ''}${p.md}\n`;
  const menu = (p) => `<nav class="docNav" aria-label="Docs">${groups.map((g, n) => `<p id="g${n}">${g}</p><ul aria-labelledby="g${n}">${all.filter((x) => x.group === g).map((x) => `<li><a href="${at(x)}"${x === p ? ' aria-current="page"' : ''}>${called(x)}</a></li>`).join('')}</ul>`).join('')}</nav>`;
  all.forEach((p, n) => {
    const dir = `docs/${p.name ? `${p.name}/` : ''}`, { html: body, heads } = html(p.md), next = all[n + 1], before = all[n - 1]; write(`${dir}index.txt`, text(p));
    const on = `<ul>${heads.map(([d, id, t]) => `<li${d === 3 ? ' class="sub"' : ''}><a href="#${id}">${marks(t)}</a></li>`).join('')}</ul>`; const has = heads.length > 1;
    page({ path: `${dir}index.html`, title: p.name ? `${p.title}: Paddock docs` : 'Paddock docs', about: p.about, text: 'index.txt', scripts: ['docs'], head: '<link rel="preload" href="{root}font/roboto-mono.woff2" as="font" type="font/woff2" crossorigin>', styles: ['hub', 'docs'], body: `<div class="docs"><div class="side">${menu(p)}</div>
<article><nav class="crumbs" aria-label="Where you are"><ol><li><a href="{root}">Paddock</a></li><li>${p.name ? `<a href="{root}docs/">Docs</a></li><li>${p.group}</li><li><span aria-current="page">${p.title}</span>` : '<span aria-current="page">Docs</span>'}</li></ol></nav>
<h1>${p.title}</h1>
<p class="lead">${marks(p.about)}</p>
${p.first ? `<div class="box first" role="note"><p><strong>What you need first:</strong> ${marks(p.first)}</p></div>\n` : ''}${has ? `<details class="onPage"><summary>On this page</summary><nav class="toc" aria-label="On this page">${on}</nav></details>\n` : ''}${body}
<nav class="pager" aria-label="Previous and next page">${before ? `<a href="${at(before)}"><small>Previous</small><b>${called(before)}</b></a>` : '<span></span>'}${next ? `<a class="next" href="${at(next)}"><small>Next</small><b>${called(next)}</b></a>` : ''}</nav>
<p class="last"><span>Last updated <time datetime="${p.updated}">${day(p.updated)}</time></span><a href="index.txt">This page as plain text</a><a href="${config.paddock}/issues/new?title=${encodeURIComponent(`Docs: ${called(p)}`)}">Report a mistake</a></p></article>
<aside class="right">${has ? `<nav class="toc" id="toc" aria-labelledby="tocName"><p id="tocName">On this page</p>${on}</nav>` : ''}</aside></div>` });
  });
  write('docs/all.txt', all.filter((p) => p.name).map(text).join('\n\n')); write('docs/search.json', JSON.stringify(all.flatMap(parts)));
  write('llms.txt', `# Paddock\n\n> Terminals on all your devices, as tabs in one web page, made for coding agents. Paddock Hub is where people share themes, effects, bubbles and plugins for it.\n\n${readFileSync(join(HERE, 'not-yet.md'), 'utf8').trim().replace(/^> /gm, '').replace(/\]\((?!http)[^)]*\)/g, ']').replace(/\[([^\]]+)\]/g, '$1')}\n\nEach page below is plain text. To build something, the page of that kind under “Make your own” and the one under “Reference” are enough.\n\n${groups.map((g) => `## ${g}\n\n${all.filter((p) => p.group === g && p.name).map((p) => `- [${p.title}](${SITE}/docs/${p.name}/index.txt): ${plain(p.about)}`).join('\n')}`).join('\n\n')}\n\n## All of it\n\n- [Every page in one file](${SITE}/docs/all.txt)\n\n## The listing\n\n- [index.json](${config.data}index.json): every item on the Hub, signed\n- [The format](${config.data}FORMAT.md)\n`);
}
