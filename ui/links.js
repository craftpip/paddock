// Web addresses in a terminal, also those that go on over the next lines. A terminal doesn't mark such a break: tmux and the
// programs in it draw every line on its own, often indented or inside a frame. So an address that runs up to the edge is
// continued with the start of the next line, if that can be a part of it.
const EDGE = 8; // a program may keep this many columns free on the right
const URL_CHAR = '[^\\s"\'<>`│┃║|▏▕]';
const FRAME = /^[\s│┃║|▏▕]*/;

/** rows: [{ cells: [text of each column], wrapped }]. Gives [{ url, start: { x, y }, end: { x, y } }], counted from 0. */
function findLinks(rows) {
  const lines = rows.map(({ cells, wrapped }) => {
    let text = ''; const at = []; // at[i]: the column of character i
    cells.forEach((c, x) => { for (let i = 0; i < c.length; i++) at.push(x); text += c; });
    return { text, at, wrapped, width: cells.length, stop: text.replace(/[\s│┃║|▏▕]+$/, '').length };
  });
  const links = []; const used = lines.map(() => 0); // how much of each line already belongs to an address above it
  lines.forEach((line, y) => {
    const start = new RegExp(`https?://${URL_CHAR}+|h(?:t(?:t(?:p(?:s?(?::/?)?)?)?)?)?$`, 'gi');
    start.lastIndex = used[y];
    for (let m; (m = start.exec(line.text.slice(0, line.stop)));) {
      const chars = [...m[0]].flatMap((c, i, all) => { const from = m.index + all.slice(0, i).join('').length; return [...Array(c.length).keys()].map((k) => ({ x: line.at[from + k], y })); });
      let url = m[0]; let row = y; let to = m.index + url.length;
      while (to === lines[row].stop && row + 1 < lines.length) { // up to the end of its line: does it go on?
        const here = lines[row]; const next = lines[row + 1];
        const free = here.width - 1 - here.at[to - 1];
        const indent = FRAME.exec(next.text)[0].length;
        const part = new RegExp(`^${URL_CHAR}+`).exec(next.text.slice(indent))?.[0] || '';
        if (!part || free > EDGE || /^https?:/i.test(part) || (next.wrapped && indent)) break;
        const alone = indent + part.length === next.stop;
        if (!next.wrapped) {
          if (/^([-*•●○◦⎿└├❯›>+]+|\d+[.)])$/.test(part) && !alone) break; // the next item of a list
          if (free && !alone && !/[/=&%#_]|[a-z]\d|\d[a-z]/i.test(part)) break; // an ordinary word
        }
        url += part; row++; to = indent + part.length;
        for (let i = indent; i < to; i++) chars.push({ x: next.at[i], y: row });
      }
      if (!/^https?:\/\/./i.test(url)) continue; // only looked like the start of one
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
