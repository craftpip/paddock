// tmux scrolls the pane with `CSI Ps S`, and xterm throws
// those lines away instead of moving them into the scrollback, so there is nothing to scroll back to.
// Runs after `npm install`; safe to run again.
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '../node_modules/@xterm/xterm/lib/xterm.js');
const MARK = '/*PADDOCK PATCH: keep scrolled lines*/';
const dirty = 'this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop,this._activeBuffer.scrollBottom)';
const from = 'scrollUp(e){let t=e.params[0]||1;';
const src = fs.readFileSync(file, 'utf8');
if (src.includes(MARK)) process.exit(0);
if (src.split(from).length !== 2) {
  console.error('patch-xterm: scrollUp() is not in the expected shape; scrollback would be lost. Not patched.');
  process.exit(1);
}
fs.writeFileSync(file, src.replace(from, () =>
  `${MARK}${from}if(0===this._activeBuffer.scrollTop){for(;t--;)this._bufferService.scroll(this._eraseAttrData());return ${dirty},!0}`));
console.log('patch-xterm: patched');
