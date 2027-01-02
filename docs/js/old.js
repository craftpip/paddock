// An old address of the Hub or its docs: on to the new one, with what was asked for and the part of the page. On 404.html too: what is no old address stays there.
const was = location.pathname.replace(/index\.html$/, ''), kind = /^\/hub\/(theme|bubble|effect|plugin)s\/$/.exec(was); const q = new URLSearchParams(location.search); if (kind) q.set('kind', kind[1]);
const to = kind || was === '/hub/item/' ? (kind ? `/hub/?${q}` : `/hub/${location.search}`) : was.startsWith('/hub/docs/') ? was.slice(4) : ''; if (to) location.replace(to + location.hash);
