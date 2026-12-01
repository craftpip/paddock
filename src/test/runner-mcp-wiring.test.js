// Plan 117: Run wires the pad-scoped runner MCP surface automatically, restarts an
// idle worker TUI so it loads the tools, and refuses only when wiring fails.
const { after, afterEach, beforeEach, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-mcp-preflight-'));
process.env.WORKSPACE_ROOT = root;
process.env.PAD_DB_PATH = path.join(root, 'preflight.db');
const PAD = 'pad-mcp-preflight';
const FOLDER = '/root/.opencode/workspace';
fs.mkdirSync(path.join(root, 'instances', PAD), { recursive: true });
fs.writeFileSync(path.join(root, 'instances', PAD, 'meta.env'), 'AGENT=opencode\n');

const { getDb } = require('../services/db');
const mission = require('../services/mission');
const runnerTransition = require('../services/runner-transition');
const registry = require('../services/agent-registry');
const tmux = require('../services/pad-tmux');
const store = require('../services/agent-store');
const opencode = require('../services/drivers/opencode');
const realStatus = opencode.mcpServerStatus;
const realConnect = opencode.connectMcpServer;
const tokens = require('../services/runner-mcp-token');
let mcpState;      // what the probe reports BEFORE any wiring
let connectWorks;  // whether connectMcpServer makes the probe report connected
let connects;      // recorded connectMcpServer calls
let paneAlive;     // fake pane: kill -> dead, createSession -> alive
let kills;

let saved;
let project;
let session;
let runner;
let turn;
let sends;
let screenCalls;

const idle = () => ({ state: 'idle', userId: 'baseline', inputHash: 'baseline', completedAt: new Date(Date.now() - 60000).toISOString(), progressAt: new Date(Date.now() - 60000).toISOString() });
const busy = () => ({ state: 'working', userId: 'human-answer', inputHash: 'human-answer', progressAt: new Date().toISOString() });

after(() => fs.rmSync(root, { recursive: true, force: true }));

afterEach(() => {
  opencode.mcpServerStatus = realStatus;
  opencode.connectMcpServer = realConnect;
  if (!saved) return;
  Object.assign(tmux, saved.tmux);
  Object.assign(store, saved.store);
  saved = null;
});

beforeEach(async () => {
  getDb().exec(`
    DELETE FROM runner_quota_recoveries; DELETE FROM runner_operations; DELETE FROM runner_transitions;
    DELETE FROM runner_publications; DELETE FROM runner_publication_leases; DELETE FROM runner_projection_owners;
    DELETE FROM runner_runtime; DELETE FROM runner_queue_events; DELETE FROM runner_queue_items; DELETE FROM runner_queues;
    DELETE FROM runner_history; DELETE FROM runner_queue_observations; DELETE FROM infinite_runners;
    DELETE FROM mission_sessions; DELETE FROM mission_projects; DELETE FROM activity_events; DELETE FROM agents;
  `);
  getDb().prepare("INSERT INTO agents (id, name, agent_type, runtime_type, runtime_ref, status) VALUES (?, ?, 'opencode', 'docker', ?, 'running')")
    .run(PAD, PAD, PAD);
  fs.rmSync(path.join(root, 'instances', PAD, 'opencode', 'workspace'), { recursive: true, force: true });

  saved = {
    tmux: { hasSession: tmux.hasSession, paneState: tmux.paneState, captureScreen: tmux.captureScreen, sendText: tmux.sendText, killSession: tmux.killSession, createSession: tmux.createSession, sendCommand: tmux.sendCommand, folderExists: tmux.folderExists },
    store: { readTurn: store.readTurn, readActivity: store.readActivity, findFreshConversation: store.findFreshConversation },
  };
  turn = idle();
  mcpState = { state: 'connected', detail: '' };
  connectWorks = true;
  connects = [];
  paneAlive = true;
  kills = 0;
  opencode.mcpServerStatus = async () => mcpState;
  opencode.connectMcpServer = async (name, opts) => {
    connects.push({ name, ...opts });
    if (connectWorks) mcpState = { state: 'connected', detail: '' };
    return { ok: connectWorks, output: connectWorks ? 'added' : 'Error: connect ECONNREFUSED' };
  };
  tmux.killSession = async () => { kills++; paneAlive = false; };
  tmux.createSession = async () => { paneAlive = true; };
  tmux.sendCommand = async () => true;
  tmux.folderExists = async () => true;
  sends = [];
  screenCalls = 0;
  tmux.hasSession = async () => paneAlive;
  tmux.paneState = async () => (paneAlive ? { live: true, tuiAlive: true, command: 'opencode', cwd: FOLDER } : { live: false, tuiAlive: false, command: '', cwd: '' });
  tmux.captureScreen = async () => ({ live: true, text: `screen ${screenCalls++} ctrl+p commands` });
  store.readActivity = () => ({ store: { available: false }, lastActivityAt: null });
  store.readTurn = () => turn;
  tmux.sendText = async (_pad, _tmux, text) => {
    sends.push(text);
    turn = { state: 'working', userId: `input-${sends.length}`, inputHash: require('node:crypto').createHash('sha256').update(text.trimEnd()).digest('hex'), progressAt: new Date().toISOString() };
    return { lines: 1 };
  };

  project = mission.createProject({ name: 'preflight', agent: PAD, folder: FOLDER, plansFolder: 'plans' });
  session = mission.createSession(project.id, { agentSessionId: 'ses_preflight' });
  runner = await mission.createRunner({ projectId: project.id, name: 'preflight', sessionId: session.id });
  await mission.updateRunner(runner.id, { idleGraceMs: 0, minNudgeIntervalMs: 0 });
  await mission.addRunnerQueueItems(runner.id, ['first.md', 'second.md'], 0);
});


const ESC = String.fromCharCode(27);
it('parses the real opencode mcp list layouts', () => {
  const ok = '┌  MCP Servers\n│\n●  ✓ paddock ' + ESC + '[90mconnected\n│      ' + ESC + '[90mhttp://h:6789/mcp\n│\n└  1 server(s)';
  const bad = '┌  MCP Servers\n│\n●  ✗ paddock ' + ESC + '[90mfailed\n│      JSON Parse error: Unrecognized token ' + "'<'" + '\n└  1 server(s)';
  const none = '┌  MCP Servers\n│\n▲  No MCP servers configured\n│\n└  Add servers with: opencode mcp add';
  const other = '┌  MCP Servers\n│\n●  ✓ navigator connected\n│\n└  1 server(s)';
  // Cut off before opencode finished (a dead server held the list past the
  // probe's budget): that is UNKNOWN, never "absent" (2026-11-14, live).
  const cut = '┌  MCP Servers\n│\n●  ✗ browser ' + ESC + '[90mfailed\n│      Operation timed out after 30000ms';
  assert.equal(opencode.parseMcpList(cut, 'paddock_runner').state, 'unknown');
  assert.equal(opencode.parseMcpList('', 'paddock_runner').state, 'unknown', 'an empty listing says nothing');
  // Positive twin: the same servers, listed to the end, with ours present.
  const full = cut + '\n│\n●  ✓ paddock_runner ' + ESC + '[90mconnected\n│\n└  2 server(s)';
  assert.equal(opencode.parseMcpList(full, 'paddock_runner').state, 'connected');
  assert.equal(opencode.parseMcpList(ok, 'paddock').state, 'connected');
  const f = opencode.parseMcpList(bad, 'paddock');
  assert.equal(f.state, 'failed');
  assert.match(f.detail, /JSON Parse error/);
  assert.equal(opencode.parseMcpList(none, 'paddock').state, 'absent');
  assert.equal(opencode.parseMcpList(other, 'paddock').state, 'absent', 'another server is not ours');
});

it('a pad without the runner MCP is wired automatically on Run, with a pad token on stdin', async () => {
  mcpState = { state: 'absent', detail: 'no "paddock_runner" MCP server is configured in this pad' };
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(connects.length, 1);
  assert.equal(connects[0].server, 'paddock_runner');
  assert.match(connects[0].url, /\/mcp\/runner$/);
  assert.match(connects[0].token, /^prk_[0-9a-f]{48}$/);
  assert.equal(tokens.authenticate(connects[0].token), PAD, 'the token handed to the pad authenticates as that pad');
  assert.equal(sends.length, 1);
  const wired = getDb().prepare("SELECT COUNT(*) AS n FROM runner_history WHERE runner_id = ? AND type = 'runner_tools_wired'").get(runner.id).n;
  assert.equal(wired, 1);
});

it('a re-probe that cannot answer does NOT block Run (an unreadable listing is not a failed wiring)', async () => {
  // Live 2026-11-14: a dead MCP server held `opencode mcp list` past the probe,
  // the cut-off listing read "absent", the reinstall's re-probe was cut off
  // too, and Run was refused for a server that was in fact connected.
  mcpState = { state: 'absent', detail: '' };
  opencode.connectMcpServer = async (name, opts) => {
    connects.push({ name, ...opts });
    mcpState = { state: 'unknown', detail: 'opencode mcp list did not finish listing' };
    return { ok: true, output: 'added' };
  };
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true, 'Run goes ahead');
  assert.equal(sends.length, 1);
});

it('a worker whose TUI predates the pad\'s CURRENT token is restarted even though the server reads connected', async () => {
  // Live 2026-11-14: a refused Run had re-minted the token; the next Run saw
  // "connected" (the config has the new token) and left the TUI on the old one.
  mcpState = { state: 'connected', detail: '' };
  tokens.mint(PAD);
  getDb().prepare('UPDATE mission_sessions SET launched_at = ? WHERE id = ?').run(new Date(Date.now() - 60000).toISOString(), session.id);
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(kills, 1, 'restarted so it loads the current token');
  const why = getDb().prepare("SELECT details FROM runner_history WHERE runner_id = ? AND type = 'worker_restarted'").get(runner.id);
  assert.match(JSON.stringify(why), /re-issued/);
});

it('a worker launched AFTER the current token was minted is left alone', async () => {
  mcpState = { state: 'connected', detail: '' };
  tokens.mint(PAD);
  getDb().prepare('UPDATE mission_sessions SET launched_at = ? WHERE id = ?').run(new Date(Date.now() + 60000).toISOString(), session.id);
  await mission.startRunner(runner.id);
  assert.equal(kills, 0);
});

it('an idle worker TUI that predates the wiring is restarted into the same conversation', async () => {
  mcpState = { state: 'absent', detail: '' };
  const before = mission.getSession(session.id).agent_session_id;
  await mission.startRunner(runner.id);
  assert.equal(kills, 1, 'the old TUI was stopped so the new one loads the tools');
  assert.equal(mission.getSession(session.id).agent_session_id, before, 'same conversation');
  assert.equal(sends.length, 1);
});

it('a BUSY worker is never restarted: Run refuses and nothing is sent', async () => {
  mcpState = { state: 'absent', detail: '' };
  turn = busy();
  await assert.rejects(() => mission.startRunner(runner.id), (e) => e.code === 'runner_worker_not_idle' && /mid-turn/.test(e.message));
  assert.equal(kills, 0);
  assert.equal(sends.length, 0);
});

it('wiring that does not connect refuses with the reason, nothing sent', async () => {
  mcpState = { state: 'absent', detail: '' };
  connectWorks = false;
  await assert.rejects(() => mission.startRunner(runner.id),
    (e) => e.code === 'runner_worker_tools_missing' && /ECONNREFUSED/.test(e.message) && /HOST_NAME/.test(e.message));
  assert.equal(sends.length, 0);
  assert.notEqual(runnerTransition.getRuntime(runner.id).state, 'running');
});

it('an UNKNOWN probe neither wires nor blocks', async () => {
  mcpState = { state: 'unknown', detail: 'could not run' };
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(connects.length, 0);
});

it('positive twin: an already-connected pad is not rewired and its worker is not restarted', async () => {
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(connects.length, 0);
  assert.equal(kills, 0);
  assert.equal(sends.length, 1);
});

it('a worker with no conversation id is refused as identity-unavailable, not "not idle"', async () => {
  getDb().prepare('UPDATE mission_sessions SET agent_session_id = NULL WHERE id = ?').run(session.id);
  await assert.rejects(() => mission.startRunner(runner.id),
    (e) => e.code === 'runner_worker_identity_unavailable' && /conversation id/.test(e.message));
  assert.equal(sends.length, 0);
});

it('plan 126: an id-less worker whose conversation is not written yet is told how to unblock it', async () => {
  getDb().prepare('UPDATE mission_sessions SET agent_session_id = NULL WHERE id = ?').run(session.id);
  store.findFreshConversation = () => ({ state: 'none' });
  await assert.rejects(() => mission.startRunner(runner.id),
    (e) => e.code === 'runner_worker_identity_unavailable' && /first message is typed/.test(e.message));
  store.findFreshConversation = () => ({ state: 'many', ids: ['a', 'b'] });
  await assert.rejects(() => mission.startRunner(runner.id),
    (e) => e.code === 'runner_worker_identity_unavailable' && /cannot tell which one/.test(e.message));
  assert.equal(sends.length, 0);
});

it('plan 126 positive twin: the gate adopts the one conversation and the run goes ahead with it', async () => {
  getDb().prepare('UPDATE mission_sessions SET agent_session_id = NULL WHERE id = ?').run(session.id);
  store.findFreshConversation = () => ({ state: 'one', id: '019d0000-0000-7000-8000-0000000000aa' });
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(sends.length, 1, 'the instruction went out');
  assert.equal(mission.getSession(session.id).agent_session_id, '019d0000-0000-7000-8000-0000000000aa');
  const op = getDb().prepare('SELECT conversation_id FROM runner_operations WHERE runner_id = ? ORDER BY rowid DESC LIMIT 1').get(runner.id);
  assert.equal(op.conversation_id, '019d0000-0000-7000-8000-0000000000aa', 'the operation is stamped with the adopted id, not a placeholder');
});

// A provider quota stop with no recovery script: Run reads the worker's screen.
function quotaStop() {
  runnerTransition.applyRun(runner.id, { details: { conversationId: session.agent_session_id } });
  const active = runnerTransition.getRuntime(runner.id);
  runnerTransition.applyNeedInput(runner.id, { details: { operationId: active.operation_id, cause: 'usage_exhausted', reason: 'OpenCode free usage limit reached — subscribe to Go or wait for quota reset' } });
  assert.equal(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
}

it('quota stop: while the limit notice is still on screen, Run refuses, sends nothing and stays stopped', async () => {
  quotaStop();
  tmux.captureScreen = async () => ({ live: true, text: '  ┃  hello\n Free usage exceeded, subscribe to Go [retrying in 8h 58m attempt #1]\n ctrl+p commands' });
  await assert.rejects(() => mission.startRunner(runner.id),
    (e) => e.code === 'runner_quota_still_exhausted' && /still on the worker's screen/.test(e.message));
  assert.equal(sends.length, 0);
  assert.equal(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
});

it('quota stop positive twin: once the notice is gone, Run resumes the queue on the same session', async () => {
  quotaStop();
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(sends.length, 1, 'the next instruction was typed into the worker');
  assert.notEqual(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
  const kinds = getDb().prepare('SELECT type FROM runner_history WHERE runner_id = ? ORDER BY id').all(runner.id).map((h) => h.type);
  assert.ok(kinds.includes('usage_recovered'), 'History says why it resumed');
});

// A store turn that says "working" but nothing runs it (a quota error ended
// opencode's step without completing it): an explicit Run must not stay stuck.
const stuckTurn = (minutesAgo) => ({ state: 'working', userId: 'stuck-input', inputHash: 'stuck', progressAt: new Date(Date.now() - minutesAgo * 60000).toISOString(), completedAt: null });

it('stalled turn: working in the store, idle pane, quiet for minutes — Run goes ahead and says why', async () => {
  quotaStop();
  turn = stuckTurn(10);
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  assert.equal(sends.length, 1);
  const kinds = getDb().prepare('SELECT type FROM runner_history WHERE runner_id = ? ORDER BY id').all(runner.id).map((h) => h.type);
  assert.ok(kinds.includes('worker_stalled'));
});

it('stalled-turn twins: a pane showing a running turn, or a turn that moved recently, still refuses', async () => {
  quotaStop();
  turn = stuckTurn(10);
  tmux.captureScreen = async () => ({ live: true, text: '■■■⬝⬝ esc interrupt 8.2K (4%) ctrl+p commands' });
  await assert.rejects(() => mission.startRunner(runner.id), (e) => e.code === 'runner_worker_not_idle');
  assert.equal(sends.length, 0, 'a turn the pane shows running is never talked over');
  tmux.captureScreen = async () => ({ live: true, text: 'idle ctrl+p commands' });
  turn = stuckTurn(0.5);
  await assert.rejects(() => mission.startRunner(runner.id), (e) => e.code === 'runner_worker_not_idle');
  assert.equal(sends.length, 0, 'a turn that moved 30s ago is not called stalled');
});

// The quota stop is lifted by the watcher once the provider has demonstrably
// answered since the stop — and not on weaker evidence.
it('quota stop lifts itself: notice gone and a turn finished after the stop -> the queue resumes', async () => {
  quotaStop();
  turn = { state: 'idle', userId: 'human-after', inputHash: 'h', completedAt: new Date(Date.now() + 5000).toISOString(), progressAt: new Date(Date.now() + 5000).toISOString() };
  assert.equal(await mission.observeQuotaStops(), 1);
  assert.equal(sends.length, 1, 'the next instruction went out');
  assert.notEqual(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
});

it('quota stop stays: notice still on screen, or no answer since the stop, or a turn still running', async () => {
  quotaStop();
  turn = { state: 'idle', userId: 'old', inputHash: 'h', completedAt: new Date(Date.now() + 5000).toISOString() };
  tmux.captureScreen = async () => ({ live: true, text: ' Free usage exceeded, subscribe to Go [retrying in 8h 58m attempt #1]\n ctrl+p commands' });
  assert.equal(await mission.observeQuotaStops(), 0, 'the limit still shows');
  tmux.captureScreen = async () => ({ live: true, text: 'idle ctrl+p commands' });
  turn = { state: 'idle', userId: 'old', inputHash: 'h', completedAt: new Date(Date.now() - 600000).toISOString() };
  assert.equal(await mission.observeQuotaStops(), 0, 'nothing answered since the stop (a dismissed notice is not proof)');
  turn = { state: 'working', userId: 'x', inputHash: 'h', progressAt: new Date().toISOString() };
  assert.equal(await mission.observeQuotaStops(), 0, 'a running turn is not an answer yet');
  assert.equal(sends.length, 0);
  assert.equal(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
});

// Plan 127 finding: a permission dialog stranded the runner in waiting_input.
const DIALOG = '  ┃  △ Permission required\n  ┃    ← Access external directory /proc/self\n  ┃\n  ┃  Patterns\n  ┃\n  ┃  - /proc/self/*\n  ┃\n  ┃   Allow once   Allow always   Reject  ctrl+f fullscreen\n';

it('a permission dialog is a wait, not a stop: the runner stays running and the view names it', async () => {
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  turn = { ...turn, state: 'working', progressAt: new Date().toISOString() };
  tmux.captureScreen = async () => ({ live: true, text: DIALOG });
  await mission.runnerWatchOnce(runner.id);
  assert.equal(runnerTransition.getRuntime(runner.id).state, 'running', 'never moved to waiting_input');
  const q = (await mission.readRunnerQueue(runner.id)).queue;
  assert.equal(q.execution.label, 'Waiting for permission');
  assert.match(q.scheduler.reason, /Access external directory \/proc\/self/);
  const { runnerBrief } = require('../mcp/tools-runners');
  const b = await runnerBrief(runner.id);
  assert.equal(b.waiting_for, 'permission');
  assert.match(b.next, new RegExp(`mission_permission_answer \\{session_id: "${session.id}"`));
  const sentBefore = sends.length;
  tmux.captureScreen = async () => ({ live: true, text: 'esc interrupt ctrl+p commands' });
  await mission.runnerWatchOnce(runner.id);
  assert.notEqual((await mission.readRunnerQueue(runner.id)).queue.execution.label, 'Waiting for permission', 'answered: the wait is gone on the next pass');
  assert.equal(sends.length, sentBefore, 'nothing was typed over the live turn');
});

it('a stale permission stop from an older build is lifted once the dialog is gone, and not before', async () => {
  runnerTransition.applyRun(runner.id, { details: { conversationId: session.agent_session_id } });
  const active = runnerTransition.getRuntime(runner.id);
  runnerTransition.applyNeedInput(runner.id, { details: { operationId: active.operation_id, cause: 'permission_dialog', reason: 'Worker is waiting on a permission dialog' } });
  assert.equal(runnerTransition.getRuntime(runner.id).reason_code, 'permission_dialog');
  tmux.captureScreen = async () => ({ live: true, text: DIALOG });
  assert.equal(await mission.observeQuotaStops(), 0, 'the dialog still shows');
  await assert.rejects(() => mission.startRunner(runner.id), (e) => e.code === 'mission_permission_pending' && e.message.includes(session.id));
  let n = 0;
  tmux.captureScreen = async () => ({ live: true, text: `idle ${n++} ctrl+p commands` });
  assert.equal(await mission.observeQuotaStops(), 1);
  assert.notEqual(runnerTransition.getRuntime(runner.id).state, 'waiting_input');
});

// Auto-allow (runner setting): the observer answers the worker session's
// permission dialog "Allow once" — only when the human turned it on, never on a
// solo-locked session, and with the request written to the runner's history.
it('auto-allow answers a worker permission dialog with Allow once, only when the runner opted in', async () => {
  const realKeys = tmux.sendKeys;
  const keys = [];
  let showing = true;
  tmux.sendKeys = async (_pad, _tmux, k) => { keys.push(k); showing = false; return { keys: k.length }; };
  tmux.captureScreen = async () => ({ live: true, text: showing ? DIALOG : 'esc interrupt ctrl+p commands' });
  try {
    // Off (the default): the dialog stays for the human.
    assert.equal(await mission.observeRunnerPermissions(), 0);
    assert.deepEqual(keys, [], 'nothing pressed while auto-allow is off');
    // An omitted / non-true value never turns it on (S30).
    await mission.updateRunner(runner.id, { autoAllowPermissions: 'yes' });
    assert.equal(mission.getRunner(runner.id).auto_allow_permissions, 0);

    await mission.updateRunner(runner.id, { autoAllowPermissions: true });
    assert.equal(mission.getRunner(runner.id).auto_allow_permissions, 1);
    // Solo-locked: the human is driving alone, so it is theirs to answer.
    getDb().prepare('UPDATE mission_sessions SET locked = 1 WHERE id = ?').run(session.id);
    assert.equal(await mission.observeRunnerPermissions(), 0);
    assert.deepEqual(keys, [], 'a locked session is left alone');
    getDb().prepare('UPDATE mission_sessions SET locked = 0 WHERE id = ?').run(session.id);

    // The runner is NOT running (never started): the session is still watched,
    // because an orchestrator's mission_send task parks it just the same.
    assert.equal(await mission.observeRunnerPermissions(), 1);
    assert.deepEqual(keys, [['Home', 'Enter']], 'Allow once — the FIRST option, never Allow always');
    const row = getDb().prepare("SELECT * FROM runner_history WHERE runner_id = ? AND type = 'permission_auto_allowed'").get(runner.id);
    assert.ok(row, 'journalled');
    assert.match(JSON.parse(row.details).reason, /Access external directory \/proc\/self/);

    // No dialog: nothing pressed.
    assert.equal(await mission.observeRunnerPermissions(), 0);
    assert.equal(keys.length, 1);

    // The brief tells an orchestrator it need not answer.
    showing = true;
    const { runnerBrief } = require('../mcp/tools-runners');
    assert.equal((await runnerBrief(runner.id)).auto_allow_permissions, true);
  } finally {
    tmux.sendKeys = realKeys;
  }
});

it('an adopted turn owns its plan: the worker can close the item it was already working on', async () => {
  const r = await mission.startRunner(runner.id);
  assert.equal(r.started, true);
  const q1 = (await mission.readRunnerQueue(runner.id)).queue;
  const first = q1.items[0];
  await mission.updateRunnerQueueItem(runner.id, first.id, { status: 'in_progress', reason: '' }, q1.revision, { actor: 'worker', source: 'worker' });
  // Supervision is dropped (e.g. a stop that was later lifted) while the worker keeps going.
  await mission.pauseRunner(runner.id, { actor: 'test' });
  turn = { state: 'working', userId: 'still-working', inputHash: 'x', progressAt: new Date().toISOString() };
  const adopted = await mission.startRunner(runner.id);
  assert.equal(adopted.reason, 'adopted_active_turn');
  assert.equal(sends.length, 1, 'adopting sends nothing');
  const rt = runnerTransition.getRuntime(runner.id);
  assert.ok(rt.operation_id, 'the adopted turn has an operation');
  const op = getDb().prepare('SELECT item_id, status, operation_kind FROM runner_operations WHERE id = ?').get(rt.operation_id);
  assert.deepEqual(op, { item_id: first.id, status: 'running', operation_kind: 'adopted' });
  const rev = (await mission.readRunnerQueue(runner.id)).queue.revision;
  await mission.updateRunnerQueueItem(runner.id, first.id, { status: 'done', reason: '' }, rev, { actor: 'worker', source: 'worker' });
  assert.equal((await mission.readRunnerQueue(runner.id)).queue.items[0].status, 'done', 'the worker closed its own plan');
});
