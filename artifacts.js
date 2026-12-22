// Artifacts: pages that agents make for the user, as Claude makes them, with every version kept.
// Each is a folder in DATA/artifacts: meta.json, and v1.html, v2.html, ... A new version names the one it replaces, so two agents can't overwrite each other.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_SIZE = 5 * 1024 * 1024; // one version
const MAX_ARTIFACTS = 500;
const MAX_VERSIONS = 200; // of one artifact; the oldest go first
const SLUG = /^[0-9a-f]{12}$/;

class Refused extends Error {} // a mistake the caller can read and correct

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
/** The page's own <title> says what the artifact is called. */
function withTitle(html, title) {
  const t = `<title>${esc(title)}</title>`;
  if (/<title[\s>][^]*?<\/title>/i.test(html)) return html.replace(/<title[\s>][^]*?<\/title>/i, t);
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (h) => `${h}${t}`);
  return html.replace(/<html[^>]*>/i, (h) => `${h}<head>${t}</head>`);
}
const titleIn = (html) => /<title[^>]*>([^]*?)<\/title>/i.exec(html)?.[1].replace(/<[^>]*>/g, '').trim();

module.exports = function artifacts(DATA) {
  const root = path.join(DATA, 'artifacts');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const dir = (slug) => path.join(root, slug);
  const write = (f, data) => { fs.writeFileSync(`${f}.new`, data, { mode: 0o600 }); fs.renameSync(`${f}.new`, f); };

  function meta(slug) {
    if (!SLUG.test(String(slug))) throw new Refused(`There is no artifact ${slug}. See list_artifacts.`);
    try { return JSON.parse(fs.readFileSync(path.join(dir(slug), 'meta.json'), 'utf8')); } catch { throw new Refused(`There is no artifact ${slug}. See list_artifacts.`); }
  }
  const live = (m) => m.versions.at(-1);
  const summary = (m) => ({ slug: m.slug, title: m.title, version: live(m).id, versions: m.versions.length, created: m.created, updated: live(m).at, by: live(m).by });

  function list() {
    const all = [];
    for (const slug of fs.readdirSync(root)) { try { all.push(summary(meta(slug))); } catch { /* half written, or not one */ } }
    return all.sort((a, b) => b.updated - a.updated);
  }

  function check(content) {
    if (typeof content !== 'string' || !/^\s*<!doctype html/i.test(content)) throw new Refused('An artifact is a whole HTML document: begin it with <!DOCTYPE html>.');
    if (Buffer.byteLength(content) > MAX_SIZE) throw new Refused(`That is more than ${MAX_SIZE / 1024 / 1024} MB.`);
  }
  const cleanTitle = (t) => String(t || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 120);

  /** A new version: the first one when no slug is given. */
  function publish({ slug, base, title, content, label, by }) {
    check(content);
    let m;
    if (!slug) {
      if (list().length >= MAX_ARTIFACTS) throw new Refused(`There are ${MAX_ARTIFACTS} artifacts already. Ask the user to delete some.`);
      title = cleanTitle(title) || cleanTitle(titleIn(content));
      if (!title) throw new Refused('Give the artifact a title.');
      slug = crypto.randomBytes(6).toString('hex');
      fs.mkdirSync(dir(slug), { mode: 0o700 });
      m = { slug, title, created: Date.now(), versions: [] };
    } else {
      m = meta(slug);
      if (base !== live(m).id) throw new Refused(`${base ? `${base} is not the live version` : 'Give base_version'}: the live version of "${m.title}" is ${live(m).id}. Read it again with read_artifact, and make your change to that.`);
      if (title) m.title = cleanTitle(title) || m.title;
    }
    const n = m.versions.length ? Number(live(m).id.slice(1)) + 1 : 1; const id = `v${n}`;
    const html = withTitle(content, m.title);
    write(path.join(dir(slug), `${id}.html`), html);
    m.versions.push({ id, at: Date.now(), size: Buffer.byteLength(html), ...(label && { label: cleanTitle(label).slice(0, 60) }), ...(by && { by }) });
    while (m.versions.length > MAX_VERSIONS) { const old = m.versions.shift(); fs.rmSync(path.join(dir(slug), `${old.id}.html`), { force: true }); }
    write(path.join(dir(slug), 'meta.json'), JSON.stringify(m));
    return summary(m);
  }

  /** Text of one version: the live one by default. */
  function content(slug, version) {
    const m = meta(slug); const v = version ? m.versions.find((x) => x.id === version) : live(m);
    if (!v) throw new Refused(`"${m.title}" has no version ${version}. It has ${m.versions.map((x) => x.id).join(', ')}.`);
    return { meta: m, version: v, html: fs.readFileSync(path.join(dir(slug), `${v.id}.html`), 'utf8') };
  }

  /** Replacements in the live version, published as a new one. Each old text must be there exactly once when it is applied. */
  function edit({ slug, base, edits, title, label, by }) {
    const { meta: m, html } = content(slug);
    if (base !== live(m).id) throw new Refused(`${base} is not the live version: the live version of "${m.title}" is ${live(m).id}. Read it again with read_artifact, and make your edits to that.`);
    let doc = html;
    edits.forEach(({ old_text: from, new_text: to }, i) => {
      if (!from) throw new Refused(`Edit ${i + 1}: old_text is empty.`);
      if (/<title[\s>]/i.test(from)) throw new Refused(`Edit ${i + 1} changes the <title>. Give title instead: the page's <title> follows it.`);
      const at = doc.indexOf(from);
      if (at < 0) throw new Refused(`Edit ${i + 1}: old_text isn't in the document${i ? ' as it is after the edits before it' : ''}. Nothing was published.`);
      if (doc.indexOf(from, at + 1) >= 0) throw new Refused(`Edit ${i + 1}: old_text is in the document more than once. Add some of the text around it. Nothing was published.`);
      doc = doc.slice(0, at) + to + doc.slice(at + from.length);
    });
    return publish({ slug, base, title, content: doc, label, by });
  }

  function remove(slug) { meta(slug); fs.rmSync(dir(slug), { recursive: true, force: true }); }

  return { list, meta, summary, publish, content, edit, remove, Refused, SLUG };
};
