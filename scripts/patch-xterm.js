// Changes to xterm's own code. Runs after `npm install`; safe to run again: each change is made once, and refused if xterm's code isn't as expected.
const fs = require('fs');
const path = require('path');
const file = path.join(__dirname, '../node_modules/@xterm/xterm/lib/xterm.js');
const dirty = 'this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop,this._activeBuffer.scrollBottom)';
const PATCHES = [
  // tmux scrolls the pane with `CSI Ps S`, and xterm throws those lines away instead of moving them into the scrollback,
  // so there is nothing to scroll back to.
  {
    mark: '/*PADDOCK PATCH: keep scrolled lines*/', what: 'scrollUp()',
    edits: [['scrollUp(e){let t=e.params[0]||1;', (from) => `${from}if(0===this._activeBuffer.scrollTop){for(;t--;)this._bufferService.scroll(this._eraseAttrData());return ${dirty},!0}`]],
  },
  // Text from a phone keyboard or a dictation app comes as keydown 229, and xterm sends it only after a timer, by comparing the text box
  // with before. An Enter that comes sooner empties the box first, and the text is lost. So any other key sends what is waiting first.
  {
    mark: '/*PADDOCK PATCH: text before the next key*/', what: '_handleAnyTextareaChanges()',
    edits: [
      ['_handleAnyTextareaChanges(){const e=this._textarea.value;setTimeout((()=>{if(!this._isComposing){',
        () => '_handleAnyTextareaChanges(){const e=this._textarea.value;const r=()=>{if(this._paddockRun!==r)return;this._paddockRun=null;if(!this._isComposing){'],
      ['}}),0)}updateCompositionElements(', () => '}};this._paddockRun=r;setTimeout(r,0)}updateCompositionElements('],
      ['keyDown(e){if(this._keyDownHandled=!1,', () => 'keyDown(e){if(229!==e.keyCode)this._compositionHelper?._paddockRun?.();if(this._keyDownHandled=!1,'],
    ],
  },
];
let src = fs.readFileSync(file, 'utf8');
let failed = false;
for (const p of PATCHES) {
  if (src.includes(p.mark)) continue;
  if (p.edits.some(([from]) => src.split(from).length !== 2)) {
    console.error(`patch-xterm: ${p.what} is not in the expected shape. Not patched.`);
    failed = true; continue;
  }
  p.edits.forEach(([from, to], i) => { src = src.replace(from, () => (i ? '' : p.mark) + to(from)); });
  console.log(`patch-xterm: patched ${p.what}`);
}
fs.writeFileSync(file, src);
process.exit(failed ? 1 : 0);
