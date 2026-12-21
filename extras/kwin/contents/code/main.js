// On Wayland a web page can't see or set its window's position, so KWin does it for Paddock's pop-out windows.
// They are recognised by their title, "<tab name> · Paddock". Positions are kept in ~/.config/paddockwindowsrc;
// a KWin script can't write files, so plasmashell's scripting does it.
let places = null; // tab name -> [x, y, width, height]

function plasma(script, done) {
  callDBus('org.kde.plasmashell', '/PlasmaShell', 'org.kde.PlasmaShell', 'evaluateScript', script, done || (() => {}));
}
function withPlaces(fn) {
  if (places) return fn();
  plasma("print(ConfigFile('paddockwindowsrc', 'Windows').readEntry('places'))", (out) => {
    if (!places) { try { places = JSON.parse(out) || {}; } catch (e) { places = {}; } }
    fn();
  });
}

const nameOf = (w) => { const m = /^(.+) · Paddock(?: [-–—] .*)?$/.exec(w.caption); return m && m[1]; };
const onScreen = ([x, y, wd]) => workspace.screens.some((s) => {
  const g = s.geometry; // enough of the title bar must be reachable
  return x + wd > g.x + 80 && x < g.x + g.width - 80 && y >= g.y - 5 && y < g.y + g.height - 40;
});

function watch(w) {
  if (!w || !w.normalWindow) return;
  let name = null;
  const save = () => {
    if (!name || !places || w.fullScreen || w.minimized) return;
    const g = w.frameGeometry;
    const now = [g.x, g.y, g.width, g.height].map(Math.round);
    if (now[2] < 100 || String(places[name]) === String(now)) return;
    places[name] = now;
    plasma(`ConfigFile('paddockwindowsrc', 'Windows').writeEntry('places', ${JSON.stringify(JSON.stringify(places))})`);
  };
  const recognise = () => {
    if (name || !nameOf(w)) return;
    const found = nameOf(w);
    withPlaces(() => {
      const p = places[found];
      if (p && onScreen(p)) w.frameGeometry = { x: p[0], y: p[1], width: p[2], height: p[3] };
      name = found;
    });
  };
  w.captionChanged.connect(recognise);
  w.interactiveMoveResizeFinished.connect(save);
  w.closed.connect(save);
  recognise();
}
workspace.windowAdded.connect(watch);
workspace.windowList().forEach(watch);
