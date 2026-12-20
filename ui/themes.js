// Colours for the page and the terminal. Loaded in <head>, so the page never flashes in the wrong theme.
// page: bg side bar raise line text soft muted accent good warn bad; term: black red green yellow blue magenta cyan white, then the bright ones
const THEMES = [
  ['midnight', 'Midnight', 'dark', '0d131b 111922 151f2a 1e2b39 243241 e3ecf3 b3c2ce 8496a7 6fb6ec 4fc47f f0b43a ef6262', '2e3436 cc0000 4e9a06 c4a000 5f8fd0 a06ca0 06989a d3d7cf 686a66 ef4b4b 8ae234 fce94f 8fb4e0 c58fc0 34e2e2 eeeeec'],
  ['black', 'Full black', 'dark', '000000 000000 0b0b0c 1a1a1c 262629 f2f2f2 c4c4c8 8e8e94 6fb6ec 4fc47f f0b43a ef6262', '2a2a2c ff5c57 5af78e f3f99d 57a6ff ff6ac1 9aedfe e6e6e6 6b6b70 ff7a75 7dfaa5 f7fbb5 82bcff ff8fd0 b5f2ff ffffff'],
  ['dracula', 'Dracula', 'dark', '282a36 21222c 2d303e 3b3e50 44475a f8f8f2 d0d1dc aeb4d0 c4a0fa 50fa7b f1fa8c ff8585', '21222c ff5555 50fa7b f1fa8c bd93f9 ff79c6 8be9fd f8f8f2 6272a4 ff6e6e 69ff94 ffffa5 d6acff ff92df a4ffff ffffff'],
  ['nord', 'Nord', 'dark', '2e3440 292e39 343b49 3f4758 4c566a eceff4 d0d6e2 b3bccc 88c0d0 a3be8c ebcb8b f0a0a8', '3b4252 bf616a a3be8c ebcb8b 81a1c1 b48ead 88c0d0 e5e9f0 616e88 d08770 b1cf99 f0d8a0 94b4d4 c5a1be 8fbcbb eceff4'],
  ['gruvbox', 'Gruvbox', 'dark', '282828 1f2021 32302f 45403d 504945 ebdbb2 d5c4a1 bdae93 fabd2f b8bb26 fe8019 ff8f7d', '3c3836 cc241d 98971a d79921 458588 b16286 689d6a a89984 928374 fb4934 b8bb26 fabd2f 83a598 d3869b 8ec07c ebdbb2'],
  ['light', 'Light', 'light', 'ffffff f3f5f8 ffffff e6ebf1 d3dae2 17212b 3c4a58 5d6b79 1769b5 1a7f45 96650a c22f2f', '24292f cf222e 116329 7d5200 0969da 8250df 1b7c83 6e7781 57606a a40e26 1a7f37 633c01 218bff a475f9 3192aa 8c959f'],
  ['paper', 'Solarized', 'light', 'fdf6e3 f4ecd8 fbf4e0 e8e0c9 d8cfb6 3b4d54 4f626a 55646a 17619a 5f7000 946b00 b02420', '073642 dc322f 859900 b58900 268bd2 d33682 2aa198 93a1a1 586e75 cb4b16 6f8000 966f00 1f76b4 6c71c4 238a82 657b83'],
  ['latte', 'Latte', 'light', 'eff1f5 e6e9ef f5f6f9 dce0e8 c8cdd8 3e4159 54586f 5d6178 7a35d9 2f7d20 9a5f00 bd0c33', '5c5f77 d20f39 40a02b df8e1d 1e66f5 ea76cb 179299 acb0be 6c6f85 de293e 49af3d eea02d 456eff fe85d8 2d9fa8 bcc0cc'],
].map(([id, name, kind, page, term]) => ({ id, name, kind, page: page.split(' ').map((c) => `#${c}`), term: term.split(' ').map((c) => `#${c}`) }));
const PAGE = ['bg', 'side', 'bar', 'raise', 'line', 'text', 'soft', 'muted', 'accent', 'good', 'warn', 'bad'];
const ANSI = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];
const daylight = matchMedia('(prefers-color-scheme:light)');

const themeChoice = () => { const t = localStorage.getItem('theme'); return t === 'system' || THEMES.some((x) => x.id === t) ? t : 'midnight'; };
const themeNow = () => { const c = themeChoice(); return THEMES.find((t) => t.id === (c === 'system' ? (daylight.matches ? 'light' : 'midnight') : c)); };
function paintPage() {
  const t = themeNow(); const root = document.documentElement.style;
  PAGE.forEach((k, i) => root.setProperty(`--${k}`, t.page[i]));
  root.setProperty('--ink', t.kind === 'light' ? '#ffffff' : '#0b111a'); // text on the accent colour
  root.setProperty('--plain', t.kind === 'light' ? '#000000' : '#ffffff'); // Hermes: black or white, whichever shows
  root.setProperty('--tint', t.kind === 'light' ? '32%' : '0%'); // darker agent icons on a light page
  root.colorScheme = t.kind;
  document.querySelector('meta[name=theme-color]').content = t.page[1];
}
function terminalTheme() {
  const t = themeNow(); const [bg, , , , , text, , , accent] = t.page;
  const c = { background: bg, foreground: text, cursor: accent, cursorAccent: bg, selectionBackground: `${accent}59`, overviewRulerBorder: bg };
  t.term.forEach((x, i) => { c[i < 8 ? ANSI[i] : `bright${ANSI[i - 8][0].toUpperCase()}${ANSI[i - 8].slice(1)}`] = x; });
  return c;
}
// Programs often pick colours meant for a dark screen; on a light one xterm darkens them until they can be read.
const terminalContrast = () => (themeNow().kind === 'light' ? 4.5 : 1);
paintPage();
