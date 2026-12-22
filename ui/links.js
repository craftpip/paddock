// Web addresses and file names in a terminal, also those that go on over the next lines. A terminal doesn't mark such a break: tmux and the
// programs in it draw every line on its own, often indented or inside a frame. So an address that runs up to the edge is
// continued with the start of the next line, if that can be a part of it.
const EDGE = 8; // a program may keep this many columns free on the right
const URL_CHAR = '[^\\s"\'<>`│┃║|▏▕]';
// A file name: with a folder in front, or on its own if it ends like a file people look at. Whether it exists is only asked when it is opened.
const PATH_CHAR = '[^\\s"\'<>`│┃║|▏▕(),;:*?{}$…]';
const PATH = `(?<![\\w/.~@+-])(?:file://(?:(?!https?://)${URL_CHAR})+|(?:~/|[\\w./@_-])(?:(?!https?://)${PATH_CHAR})*)`;
const KNOWN = /^[\w@-][\w.@+-]*\.(png|jpe?g|gif|webp|svg|avif|bmp|ico|pdf|mp4|m4v|webm|mov|mp3|wav|ogg|m4a|flac|md|txt|log|jsonc?|ya?ml|toml|csv|html?|css|[mc]?[jt]sx?|py|sh|rb|go|rs|java|kt|[ch]|cpp|hpp|php|sql|xml|ini|conf|lua|vue|svelte|diff|patch|zip)$/i;
const ENDED = /\.[a-z][a-z0-9]{0,7}$/i;
// A folder named from where the agent works: src/lib, ui/, extras/kwin. Not words with a slash between them, numbers or dates.
const WORDS = new Set('and or with without read write input output client server yes no on off true false he she his her him they them s n a an the this that if when before after up down in out'.split(' '));
const SEG = /^(?=[^/]*[a-z])[\w@.+-]+$/i; // has a letter: not 12/20 or 1/2
function relative(p, folder) {
  const parts = p.split('/');
  if (!parts.every((x) => SEG.test(x) && x !== '.' && x !== '..')) return false;
  if (folder || parts.length > 2) return true; // ui/, src/lib/, a/b/c
  // Two plain words, as in item/thing, only when they look like a folder: a name like a file's, or a usual first folder
  if (parts.some((x) => WORDS.has(x.toLowerCase())) || parts.every((x) => x === x.toUpperCase())) return false; // and/or, TCP/IP
  return parts.some((x) => /[-_.\d]/.test(x)) || DIRS.has(parts[0]);
}
const DIRS = new Set('src lib libs ui app apps test tests spec specs docs doc scripts script extras bin cmd config conf public static assets components pages packages pkg internal web api build dist tools utils vendor examples plans include'.split(' '));
/** `folder`: it was written with a / at the end. */
const isPath = (p, folder) => /^file:\/\/./i.test(p) || (p.includes('/') ? !/\/\/|^\.+\/?$/.test(p) && (ENDED.test(p) || /^(~|\.{1,2})\/[^/]|^\/[^/]+\/[^/]/.test(p) || relative(p, folder)) : KNOWN.test(p) || (folder && relative(p, true)));
const FRAME = /^[\s│┃║|▏▕]*/;

/** rows: [{ cells: [text of each column], wrapped }]. Gives [{ url, start: { x, y }, end: { x, y } }], counted from 0.
 *  A file name has `paths` instead of `url`: itself, then what it is if it did end at the end of a line. */
function findLinks(rows) {
  const lines = rows.map(({ cells, wrapped }) => {
    let text = ''; const at = []; // at[i]: the column of character i
    cells.forEach((c, x) => { for (let i = 0; i < c.length; i++) at.push(x); text += c; });
    return { text, at, wrapped, width: cells.length, stop: text.replace(/[\s│┃║|▏▕]+$/, '').length };
  });
  const links = []; const used = lines.map(() => 0); // how much of each line already belongs to an address above it
  lines.forEach((line, y) => {
    const start = new RegExp(`https?://${URL_CHAR}+|h(?:t(?:t(?:p(?:s?(?::/?)?)?)?)?)?$|${PATH}`, 'gi');
    start.lastIndex = used[y];
    for (let m; (m = start.exec(line.text.slice(0, line.stop)));) {
      const chars = [...m[0]].flatMap((c, i, all) => { const from = m.index + all.slice(0, i).join('').length; return [...Array(c.length).keys()].map((k) => ({ x: line.at[from + k], y })); });
      let url = m[0]; let row = y; let to = m.index + url.length; const ends = [];
      const web = /^h(t(t(p(s?(:(\/|$)|$)|$)|$)|$)|$)/i.test(url); const CHARS = web ? URL_CHAR : PATH_CHAR;
      while (to === lines[row].stop && row + 1 < lines.length) { // up to the end of its line: does it go on?
        const here = lines[row]; const next = lines[row + 1];
        const free = here.width - 1 - here.at[to - 1];
        const indent = FRAME.exec(next.text)[0].length;
        const part = new RegExp(`^${CHARS}+`).exec(next.text.slice(indent))?.[0] || '';
        if (!part || free > EDGE || /^https?:/i.test(part) || (next.wrapped && indent)) break;
        if (!web && !next.wrapped && ENDED.test(url) && (free || isPath(part))) break; // it was complete
        const alone = indent + part.length === next.stop;
        if (!next.wrapped) {
          if (/^([-*•●○◦⎿└├❯›>+]+|\d+[.)])$/.test(part) && !alone) break; // the next item of a list
          if (free && !alone && !/[/=&%#_]|[a-z]\d|\d[a-z]/i.test(part)) break; // an ordinary word
        }
        ends.push(url); url += part; row++; to = indent + part.length;
        for (let i = indent; i < to; i++) chars.push({ x: next.at[i], y: row });
      }
      if (!/^https?:\/\/./i.test(url)) {
        const paths = [url, ...ends.reverse()].map((raw) => { const p = raw.replace(/[.!]+$/, ''); return [p.replace(/\/+$/, ''), /\/$/.test(p)]; })
          .filter(([p, folder]) => isPath(p, folder)).map(([p]) => p);
        if (!paths.length) continue; // only looked like the start of one
        if (paths[0].length <= (ends.at(-1) || '').length) row = y; // the next line wasn't part of it
        for (let r = y + 1; r <= row; r++) used[r] = r === row ? to : lines[r].stop;
        links.push({ paths, start: chars[0], end: chars[paths[0].length - 1] });
        continue;
      }
      for (let r = y + 1; r <= row; r++) used[r] = r === row ? to : lines[r].stop;
      url = url.replace(/[.,;:!?*]+$/, '');
      const open = { ')': '(', ']': '[', '}': '{' };
      while (open[url.at(-1)] && url.split(url.at(-1)).length > url.split(open[url.at(-1)]).length) url = url.slice(0, -1).replace(/[.,;:!?*]+$/, '');
      links.push({ url, start: chars[0], end: chars[url.length - 1] });
    }
  });
  return links;
}
if (typeof module !== 'undefined') module.exports = { findLinks };
