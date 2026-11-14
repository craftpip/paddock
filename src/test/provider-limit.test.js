const { it } = require('node:test');
const assert = require('node:assert/strict');
const { screenUsageEvidence } = require('../services/provider-limit');

it('detects the captured quota retry notice on the live worker pane', () => {
  const result = screenUsageEvidence({ live: true, text: '   ⬝⬝■■■■■■ Free usage exceeded, subscribe to Go [retrying in 8h 58m attempt #1]   esc interrupt' });
  assert.equal(result.state, 'exhausted');
  assert.equal(result.definitive, true);
});

it('does not infer exhaustion from transient limits, empty steps, or quoted notices', () => {
  for (const text of ['429 Rate limit exceeded', 'FreeUsageLimitError', '', 'assistant output: 0', 'The error says Free usage exceeded, subscribe to Go [retrying in 8h attempt #1]']) {
    assert.equal(screenUsageEvidence({ live: true, text }), null);
  }
  assert.equal(screenUsageEvidence({ live: false, text: 'Free usage exceeded, subscribe to Go [retrying in 8h attempt #1]' }), null);
});

// Real panes, captured 2026-11-11 on OpenCode 1.19.5 from one stuck worker,
// first at 40x12 (queue panel open) and then at 117x51. The narrow one is the
// pane the status-line-only detector missed for three minutes.
const fs = require('node:fs');
const path = require('node:path');
const pane = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

it('detects the notice in a pane too narrow to draw the status line', () => {
  const narrow = pane('opencode-quota-40x12.txt');
  assert.equal(/Free usage exceeded/.test(narrow), false, 'the status line really is absent at this width');
  const result = screenUsageEvidence({ live: true, text: narrow });
  assert.equal(result?.state, 'exhausted');
  assert.equal(result.evidence.via, 'modal');
});

it('still prefers the status line when the pane is wide enough to show it', () => {
  const result = screenUsageEvidence({ live: true, text: pane('opencode-quota-117x51.txt') });
  assert.equal(result?.state, 'exhausted');
  assert.equal(result.evidence.via, 'status-line');
  assert.match(result.evidence.notice, /retrying in \d+h \d+m attempt #1/);
});

it('does not take a quoted or partial modal for the modal', () => {
  for (const text of [
    'The dialog said Free limit reached and I pressed esc',
    'Free limit reached',
    '    Free limit reached           esc\n\n    some other dialog body\n',
    'Subscribe to OpenCode Go for reliable access to the best open-source models for $10/month.',
    '    Free limit reached           esc\n' + '\n'.repeat(12) + 'Subscribe to OpenCode Go',
  ]) assert.equal(screenUsageEvidence({ live: true, text }), null, JSON.stringify(text.slice(0, 50)));
  assert.equal(screenUsageEvidence({ live: false, text: pane('opencode-quota-40x12.txt') }), null);
});

it('the retry delay on the status line becomes an estimated retryAt', () => {
  const { retryInMs } = require('../services/provider-limit');
  assert.deepStrictEqual(retryInMs('[retrying in 2h 56m attempt #1]'), { ms: (2 * 60 + 56) * 60000, text: '2h 56m' });
  assert.deepStrictEqual(retryInMs('retrying in 45s'), { ms: 45000, text: '45s' });
  assert.strictEqual(retryInMs('no time here'), null);
  const before = Date.now();
  const r = screenUsageEvidence({ live: true, text: '   ⬝⬝■■■■■■ Free usage exceeded, subscribe to Go [retrying in 8h 58m attempt #1]' });
  const at = Date.parse(r.evidence.retryAt);
  assert.ok(at >= before + (8 * 60 + 58) * 60000 && at <= Date.now() + (8 * 60 + 58) * 60000);
  assert.match(r.evidence.retryAtIs, /estimate/);
  assert.strictEqual(r.reason, 'OpenCode free usage limit reached — subscribe to Go or wait for quota reset', 'the reason text stays stable');
});

it('runner_get turns a stored usage episode into a retry ETA anchored on when it was read', () => {
  const { usageLimitEta } = require('../mcp/tools-runners');
  const row = { observed_at: '2026-11-13T21:45:58.173Z', evidence: JSON.stringify({ notice: '⬝■■■■■■⬝ Free usage exceeded, subscribe to Go [retrying in 3h attempt #1]', via: 'status-line' }) };
  const eta = usageLimitEta(row);
  assert.equal(eta.retryAt, '2026-11-14T00:45:58.173Z');
  assert.equal(eta.retryIn, '3h');
  assert.match(eta.note, /estimate/);
  assert.equal(usageLimitEta({ observed_at: row.observed_at, evidence: JSON.stringify({ notice: 'Free limit reached — Subscribe to OpenCode Go', via: 'modal' }) }), null, 'the modal carries no time');
  assert.equal(usageLimitEta({ observed_at: 'x', evidence: '{bad' }), null);
});

it('a status line CLIPPED by the pane width is still the notice, and still carries its retry time', () => {
  const clipped = '   ⬝■■■■■■⬝ Free usage exceeded, subscribe to Go [retrying in 15h 28m attemp';
  const r = screenUsageEvidence({ live: true, text: `  ┃  Build · Big Pickle\n${clipped}` });
  assert.ok(r, 'a clipped status line is recognised');
  assert.equal(r.evidence.via, 'status-line');
  assert.equal(r.evidence.retryIn, '15h 28m');
  assert.ok(screenUsageEvidence({ live: true, text: ' ⬝⬝ Free usage exceeded, subscribe to Go' }), 'clipped right after "Go"');
  assert.equal(screenUsageEvidence({ live: true, text: 'The error says Free usage exceeded, subscribe to Go [retrying in 15h 28m attemp' }), null, 'a quote is still not the notice');
  assert.equal(screenUsageEvidence({ live: true, text: ' ⬝⬝ Free usage exceeded, subscribe to Golang tips' }), null, 'a longer word after Go is not the notice');
});
