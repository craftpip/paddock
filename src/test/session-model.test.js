'use strict';
/**
 * Plan 130 — session models. A throwaway DB (set before db.js loads), every
 * tmux / exec call stubbed and restored (S28). No docker, no instances/.
 */
const { describe, it, beforeEach, afterEach, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DB_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pad-model-'));
process.env.PAD_DB_PATH = path.join(DB_DIR, 'model.test.db');
process.on('exit', () => fs.rmSync(DB_DIR, { recursive: true, force: true }));

const Database = require('better-sqlite3');
const { getDb } = require('../services/db');
const mission = require('../services/mission');
const sessionModel = require('../services/mission/session-model');
const liveness = require('../services/mission/liveness');
const padTmux = require('../services/pad-tmux');
const agentStore = require('../services/agent-store');
const drivers = require('../services/drivers');

const opencode = drivers.getDriver('opencode');
const FIXTURE = fs.readFileSync(path.join(__dirname, 'fixtures', 'opencode-models-verbose.txt'), 'utf8');

const realTmux = { ...padTmux };
const realStore = { readModels: agentStore.readModels };
const realBusy = liveness.busyForSessions;

const IDLE = [
  '  ┃  reply with PONG',
  '     PONG',
  '  ┃',
  '  ┃',
  '  ┃  Build · Big Pickle OpenCode                         ~/x',
  '  ╹▀▀▀▀▀▀▀▀▀▀',
  '   /x                                  8.5K (4%)  ctrl+p commands',
].join('\n');

function seed() {
  const db = getDb();
  for (const [name, type] of [['pad-mdl-oc', 'opencode'], ['pad-mdl-cx', 'codex']]) {
    db.prepare(`INSERT OR REPLACE INTO agents (id, name, agent_type, runtime_type, runtime_ref, status, owner_id)
      VALUES (?, ?, ?, 'docker', ?, 'running', 'user-1')`).run(name, name, type, name);
  }
  db.prepare('DELETE FROM mission_sessions').run();
  db.prepare('DELETE FROM infinite_runners').run();
  db.prepare('DELETE FROM mission_projects').run();
}

function newSession(agent = 'pad-mdl-oc', { conv = 'ses_abc' } = {}) {
  const p = mission.createProject({ name: `p${Math.random().toString(36).slice(2, 7)}`, agent, folder: '/www1/x' });
  const db = getDb();
  const id = `msn_${Math.random().toString(36).slice(2, 10)}`;
  db.prepare(`INSERT INTO mission_sessions (id, project_id, tmux_id, label, origin, agent_session_id, created_at)
    VALUES (?, ?, ?, '', 'human', ?, ?)`).run(id, p.id, `msn-${id.slice(4, 12)}`, conv, new Date().toISOString());
  return { project: p, session: mission.getSession(id) };
}

/** A fake opencode screen that reacts to what is typed, like the real picker. */
function fakeTui({ opens = true, variant = true, footerName = null } = {}) {
  const st = { screen: IDLE, log: [] };
  padTmux.captureScreen = async () => ({ live: true, text: st.screen });
  padTmux.paneState = async () => ({ live: true, tuiAlive: true, cwd: '/www1/x' });
  padTmux.sendText = async (vm, t, text, opts = {}) => {
    st.log.push(['text', text, opts.enter !== false]);
    if (text === '/models' && opens) st.screen = `${IDLE}\n      Select model     esc\n      Search\n`;
    else if (text === 'Default') st.screen = `${IDLE}\n      Select variant\n      Search Default\n`;
    else if (opts.enter === false) st.typed = text;
    return { lines: 1 };
  };
  padTmux.sendKeys = async (vm, t, keys) => {
    st.log.push(['keys', ...keys]);
    if (keys[0] === 'Enter' && /Select model/.test(st.screen)) {
      st.screen = variant ? `${IDLE}\n      Select variant\n      Default\n      low\n` : IDLE.replace('Big Pickle', footerName || st.typed);
    } else if (keys[0] === 'Enter' && /Select variant/.test(st.screen)) {
      st.screen = IDLE.replace('Big Pickle', footerName || st.typed);
    } else if (keys[0] === 'Escape') {
      st.screen = IDLE;
    }
    return { keys: keys.length };
  };
  return st;
}

beforeEach(() => {
  seed();
  sessionModel._clearModelsCache();
  sessionModel._setModelsRunner(async () => ({ stdout: FIXTURE, stderr: '' }));
  sessionModel._setPickerTiming({ stepMs: 5, dialogBudgetMs: 200, footerBudgetMs: 200 });
  liveness.busyForSessions = async (rows) => ({
    busyOf: new Map(rows.map((r) => [r.agent_session_id, false])),
    knownOf: new Map(rows.map((r) => [r.agent_session_id, true])),
    titleOf: new Map(),
  });
  agentStore.readModels = (agent, ids) => new Map(ids.map((id) => [id, { lastReply: { id: 'opencode/big-pickle', at: '2026-01-01T00:00:00.000Z' }, lastUser: { id: 'opencode/big-pickle', at: '2026-01-01T00:00:00.000Z' } }]));
});

afterEach(() => {
  Object.assign(padTmux, realTmux);
  agentStore.readModels = realStore.readModels;
  liveness.busyForSessions = realBusy;
  sessionModel._setModelsRunner(null);
});

after(() => { getDb().prepare('DELETE FROM mission_sessions').run(); });

// ─── driver facts ────────────────────────────────────────────────────────────

describe('opencode driver: models', () => {
  it('parses `opencode models --verbose` (real 1.19.5 output)', () => {
    const list = opencode.models.parseList(FIXTURE);
    assert.strictEqual(list.length, 12);
    const bp = list.find((m) => m.id === 'opencode/big-pickle');
    assert.deepStrictEqual(
      [bp.name, bp.free, bp.context, bp.toolcall, bp.usable, bp.provider],
      ['Big Pickle', true, 200000, true, true, 'opencode'],
    );
  });

  it('marks a model without tool calls unusable, with the reason', () => {
    const doctored = FIXTURE.replace(/("id": "beam-free"[\s\S]*?"toolcall": )true/, '$1false');
    const beam = opencode.models.parseList(doctored).find((m) => m.id === 'opencode/beam-free');
    assert.strictEqual(beam.usable, false);
    assert.match(beam.why, /toolcall/);
  });

  it('-m only on a FRESH launch, and only for a well-formed id', () => {
    assert.strictEqual(opencode.tuiLaunch.fresh({ model: 'opencode/big-pickle' }), "opencode -m 'opencode/big-pickle'");
    assert.strictEqual(opencode.tuiLaunch.fresh({}), 'opencode');
    assert.strictEqual(opencode.tuiLaunch.fresh({ model: "x'; rm -rf /" }), 'opencode');
    // Resume takes no model on purpose: opencode ignores -m there.
    assert.strictEqual(opencode.tuiLaunch.resume({ sessionId: 'ses_a', model: 'opencode/big-pickle' }), 'opencode -s ses_a');
  });

  it('composerEmpty: empty / draft / box not on screen', () => {
    assert.strictEqual(opencode.models.composerEmpty(IDLE), true);
    assert.strictEqual(opencode.models.composerEmpty(IDLE.replace('  ┃\n  ┃\n  ┃  Build', '  ┃  my half-typed draft\n  ┃\n  ┃  Build')), false);
    assert.strictEqual(opencode.models.composerEmpty('booting…'), null);
  });

  it('composerEmpty: a WIDE pane\'s sidebar text is not a draft (found in the browser test)', () => {
    // Captured 2026-11-14 at 160 cols: opencode draws a sidebar to the right,
    // so the composer's own `┃` lines carry sidebar text far from the border.
    const wide = [
      '  ┃                                                                                                                         Connect provider        /connect',
      '  ┃',
      '  ┃',
      '  ┃  Build · Big Pickle OpenCode                                                                                        ~/.opencode/workspace/p130-probe',
      '  ╹▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀',
    ].join('\n');
    assert.strictEqual(opencode.models.composerEmpty(wide), true);
    // ...while a real draft in the same wide pane is still a draft.
    assert.strictEqual(opencode.models.composerEmpty(wide.replace('  ┃\n  ┃\n  ┃  Build', '  ┃  fix the footer please                                                         Context\n  ┃\n  ┃  Build')), false);
  });

  it('footerShows matches the model name exactly, not a prefix', () => {
    const re = opencode.models.picker.footerShows('Big Pickle', 'opencode');
    assert.ok(re.test(IDLE));
    assert.ok(!opencode.models.picker.footerShows('Big', 'opencode').test(IDLE), 'a prefix of another model is not a match');
    assert.ok(!opencode.models.picker.footerShows('Big').test(IDLE));
    // The real wide-pane footer (sidebar text to the right of it).
    assert.ok(re.test('  ┃  Build · Big Pickle OpenCode                                     ~/.opencode/workspace/p130-probe'));
  });
});

describe('agent-store.readModels (a real sqlite with opencode\'s message shape)', () => {
  it('returns the last reply and last user model per conversation', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-store-'));
    fs.mkdirSync(path.join(root, 'data', 'opencode'), { recursive: true });
    const db = new Database(path.join(root, 'data', 'opencode', 'opencode.db'));
    db.exec('CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER, time_updated INTEGER, data TEXT)');
    const add = (id, sid, t, data) => db.prepare('INSERT INTO message VALUES (?,?,?,?,?)').run(id, sid, t, t, JSON.stringify(data));
    add('m1', 'ses_a', 1000, { role: 'user', model: { providerID: 'opencode', modelID: 'big-pickle' } });
    add('m2', 'ses_a', 2000, { role: 'assistant', providerID: 'opencode', modelID: 'big-pickle' });
    add('m3', 'ses_a', 3000, { role: 'user', model: { providerID: 'opencode', modelID: 'deepseek-v4.1-flash-free' } });
    db.close();
    try {
      const r = realStore.readModels({ agent_type: 'opencode', workspace_root: root }, ['ses_a', 'ses_none']);
      assert.deepStrictEqual(r.get('ses_a').lastReply, { id: 'opencode/big-pickle', at: new Date(2000).toISOString() });
      assert.strictEqual(r.get('ses_a').lastUser.id, 'opencode/deepseek-v4.1-flash-free');
      assert.deepStrictEqual(r.get('ses_none'), { lastReply: null, lastUser: null });
      assert.match(realStore.readModels({ agent_type: 'codex', workspace_root: root }, ['x']).get('x').unknown, /not supported for codex yet/);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
});

describe('modelFacts: confirmed is three-valued', () => {
  const row = (o) => ({ agent_session_id: 'ses_a', model: 'opencode/x', model_pinned_at: '2026-01-02T00:00:00.000Z', ...o });
  it('null with no reply since the pin (not yet known — never false)', () => {
    const f = sessionModel.modelFacts(row(), { lastReply: { id: 'opencode/y', at: '2026-01-01T00:00:00.000Z' }, lastUser: null }, 'opencode');
    assert.strictEqual(f.confirmed, null);
  });
  it('resumesOn is internal: it never reaches the wire', () => {
    const f = sessionModel.modelFacts(row(), { lastReply: null, lastUser: { id: 'opencode/y', at: '2026-01-01T00:00:00.000Z' } }, 'opencode');
    assert.strictEqual(f.resumesOn, 'opencode/y', 'the re-apply step can read it');
    assert.ok(!('resumesOn' in JSON.parse(JSON.stringify(f))), 'JSON does not carry it');
  });
  it('true when a reply after the pin used the pinned model', () => {
    const f = sessionModel.modelFacts(row(), { lastReply: { id: 'opencode/x', at: '2026-01-03T00:00:00.000Z' }, lastUser: null }, 'opencode');
    assert.strictEqual(f.confirmed, true);
  });
  it('false only on a real post-pin mismatch', () => {
    const f = sessionModel.modelFacts(row(), { lastReply: { id: 'opencode/y', at: '2026-01-03T00:00:00.000Z' }, lastUser: null }, 'opencode');
    assert.strictEqual(f.confirmed, false);
  });
  it('codex/claude: pending, said as a reason, nothing guessed', () => {
    const f = sessionModel.modelFacts(row(), null, 'codex');
    assert.deepStrictEqual([f.lastUsed, f.confirmed], [null, null]);
    assert.match(f.lastUsedReason, /not supported for codex yet/);
  });
  it('an unreadable store is a reason, not an empty answer', () => {
    const f = sessionModel.modelFacts(row(), { unknown: 'store unreadable: SQLITE_BUSY' }, 'opencode');
    assert.match(f.lastUsedReason, /SQLITE_BUSY/);
  });
});

// ─── listModels ──────────────────────────────────────────────────────────────

describe('listModels', () => {
  it('filters BEFORE the cap and reports the cache', async () => {
    const r = await mission.listModels('pad-mdl-oc', { query: 'deepseek' });
    assert.deepStrictEqual(r.models.map((m) => m.id), ['opencode/deepseek-v4.1-flash-free']);
    assert.strictEqual(r.total, 1);
    assert.strictEqual(r.truncated, false);
    const again = await mission.listModels('pad-mdl-oc');
    assert.strictEqual(again.cached, true);
  });
  it('codex is pending', async () => {
    await assert.rejects(mission.listModels('pad-mdl-cx'), (e) => e.code === 'mission_model_unsupported');
  });
  it('a stopped pad is refused with the next step', async () => {
    getDb().prepare("UPDATE agents SET status = 'exited' WHERE name = 'pad-mdl-oc'").run();
    await assert.rejects(mission.listModels('pad-mdl-oc'), (e) => e.code === 'mission_agent_stopped' && /start it/.test(e.message));
  });
  it('an empty listing is an error, not "no models"', async () => {
    sessionModel._setModelsRunner(async () => ({ stdout: '', stderr: 'ProviderInitError' }));
    await assert.rejects(mission.listModels('pad-mdl-oc'), (e) => e.code === 'mission_models_unreadable' && /ProviderInitError/.test(e.message));
  });
});

// ─── setSessionModel ─────────────────────────────────────────────────────────

describe('setSessionModel: the switch', () => {
  it('drives the picker (model, then variant) and pins only after the footer shows it', async () => {
    const tui = fakeTui();
    const { session } = newSession();
    const r = await mission.setSessionModel(session.id, 'opencode/deepseek-v4.1-flash-free', { actor: 'test' });
    assert.strictEqual(r.applied, 'switched');
    assert.strictEqual(r.model.pinned, 'opencode/deepseek-v4.1-flash-free');
    assert.strictEqual(r.model.previous, null);
    assert.strictEqual(r.model.confirmed, null, 'no reply yet — not confirmed, not false');
    assert.deepStrictEqual(tui.log.map((l) => l[1]), ['/models', 'DeepSeek V4.1 Flash Free', 'Enter', 'Default', 'Enter']);
    assert.strictEqual(mission.getSession(session.id).model, 'opencode/deepseek-v4.1-flash-free');
  });

  it('a picker that never opens backs out with Escape and leaves the pin unchanged', async () => {
    const tui = fakeTui({ opens: false });
    const { session } = newSession();
    await assert.rejects(
      mission.setSessionModel(session.id, 'opencode/deepseek-v4.1-flash-free'),
      (e) => e.code === 'mission_model_switch_failed' && /Select model/.test(e.message),
    );
    assert.ok(tui.log.some((l) => l[0] === 'keys' && l[1] === 'Escape'));
    assert.strictEqual(mission.getSession(session.id).model, null);
  });

  it('a footer that shows a DIFFERENT model is a failure, not a success', async () => {
    fakeTui({ variant: false, footerName: 'Beam Free' });
    const { session } = newSession();
    await assert.rejects(mission.setSessionModel(session.id, 'opencode/deepseek-v4.1-flash-free'), (e) => e.code === 'mission_model_switch_failed');
    assert.strictEqual(mission.getSession(session.id).model, null);
  });

  // Every refusal: the right code, and NOT ONE key typed.
  const refusals = [
    ['unknown model, with candidates', async (s) => {
      try { return await mission.setSessionModel(s.id, 'opencode/deepseek-v9') } catch (e) {
        assert.strictEqual(e.candidates[0], 'opencode/deepseek-v4.1-flash-free', 'the name match ranks first');
        throw e;
      }
    }, 'mission_model_unknown'],
    ['not a provider/model id', async (s) => mission.setSessionModel(s.id, '--help'), 'mission_model_unknown'],
    ['busy', async (s) => {
      liveness.busyForSessions = async (rows) => ({ busyOf: new Map([[rows[0].agent_session_id, true]]), knownOf: new Map([[rows[0].agent_session_id, true]]), titleOf: new Map() });
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_session_busy'],
    ['busy shown on screen (esc interrupt)', async (s) => {
      padTmux.captureScreen = async () => ({ live: true, text: `${IDLE}\n ■⬝⬝  esc interrupt` });
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_session_busy'],
    ['busy unknown', async (s) => {
      liveness.busyForSessions = async () => ({ busyOf: new Map(), knownOf: new Map(), titleOf: new Map() });
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_session_busy_unknown'],
    ['draft in the composer', async (s) => {
      padTmux.captureScreen = async () => ({ live: true, text: IDLE.replace('  ┃\n  ┃\n  ┃  Build', '  ┃  draft\n  ┃\n  ┃  Build') });
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_composer_not_empty'],
    ['locked', async (s) => {
      getDb().prepare('UPDATE mission_sessions SET locked = 1 WHERE id = ?').run(s.id);
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_session_locked'],
    ['runner driving', async (s) => {
      getDb().prepare(`INSERT INTO infinite_runners (id, name, project_id, session_id, enabled, control_state, created_at, updated_at)
        VALUES ('run_t', 'r', ?, ?, 1, 'running', datetime('now'), datetime('now'))`).run(s.project_id, s.id);
      return mission.setSessionModel(s.id, 'opencode/big-pickle');
    }, 'mission_runner_driving'],
  ];
  for (const [name, act, code] of refusals) {
    it(`refuses (${name}) with ${code} and types nothing`, async () => {
      const tui = fakeTui();
      const { session } = newSession();
      await assert.rejects(act(session), (e) => e.code === code || (console.error(e), false));
      assert.deepStrictEqual(tui.log, [], 'a refusal must not touch the pane');
      assert.strictEqual(mission.getSession(session.id).model, null);
    });
  }

  it('codex: pending, refused', async () => {
    fakeTui();
    const { session } = newSession('pad-mdl-cx');
    await assert.rejects(mission.setSessionModel(session.id, 'opencode/big-pickle'), (e) => e.code === 'mission_model_unsupported');
  });

  it('a shell pane is PINNED for the next launch, nothing typed', async () => {
    const tui = fakeTui();
    padTmux.paneState = async () => ({ live: true, tuiAlive: false, cwd: '/www1/x' });
    const { session } = newSession();
    const r = await mission.setSessionModel(session.id, 'opencode/big-pickle');
    assert.match(r.applied, /next launch/);
    assert.deepStrictEqual(tui.log, []);
    assert.strictEqual(mission.getSession(session.id).model, 'opencode/big-pickle');
  });
});

// ─── the pin survives launches ───────────────────────────────────────────────

describe('launch paths keep the pin', () => {
  it('relaunch of a pinned conversation resumes, then re-applies through the picker', async () => {
    const tui = fakeTui();
    const sent = [];
    padTmux.paneState = async () => ({ live: true, tuiAlive: false, cwd: '/www1/x' });
    padTmux.sendCommand = async (vm, t, cmd) => { sent.push(cmd); };
    const { session } = newSession();
    getDb().prepare("UPDATE mission_sessions SET model = 'opencode/deepseek-v4.1-flash-free', model_pinned_at = ? WHERE id = ?").run(new Date().toISOString(), session.id);
    const r = await mission.relaunchTui(session.id, { actor: 'test' });
    assert.match(sent[0], /opencode -s ses_abc$/);
    assert.strictEqual(r.modelReapply.state, 'reapplied');
    assert.ok(tui.log.some((l) => l[1] === '/models'));
    assert.ok(mission.getSession(session.id).launched_at, 'the launch is stamped');
  });

  it('a pinned session already resuming on the pin is left alone', async () => {
    const tui = fakeTui();
    padTmux.paneState = async () => ({ live: true, tuiAlive: false, cwd: '/www1/x' });
    padTmux.sendCommand = async () => {};
    const { session } = newSession();
    getDb().prepare("UPDATE mission_sessions SET model = 'opencode/big-pickle', model_pinned_at = ? WHERE id = ?").run(new Date().toISOString(), session.id);
    const r = await mission.relaunchTui(session.id);
    assert.strictEqual(r.modelReapply.state, 'already');
    assert.deepStrictEqual(tui.log, []);
  });

  it('a relaunch with NO conversation id starts fresh with -m', async () => {
    fakeTui();
    const sent = [];
    padTmux.paneState = async () => ({ live: true, tuiAlive: false, cwd: '/www1/x' });
    padTmux.sendCommand = async (vm, t, cmd) => { sent.push(cmd); };
    const { session } = newSession('pad-mdl-oc', { conv: null });
    getDb().prepare("UPDATE mission_sessions SET model = 'opencode/big-pickle' WHERE id = ?").run(session.id);
    await mission.relaunchTui(session.id);
    assert.strictEqual(sent[0], "opencode -m 'opencode/big-pickle'");
  });
});

// ─── Q4: the runner applies its model between plans ─────────────────────────

describe('ensureRunnerModel', () => {
  it('no runner model → nothing to do', async () => {
    const { session } = newSession();
    assert.deepStrictEqual(await sessionModel.ensureRunnerModel({ id: 'r', model: null }, session), { ok: true });
  });
  it('switches the worker, bypassing the "runner driving" refusal it owns', async () => {
    fakeTui();
    const { session } = newSession();
    getDb().prepare(`INSERT INTO infinite_runners (id, name, project_id, session_id, enabled, control_state, created_at, updated_at)
      VALUES ('run_q4', 'r', ?, ?, 1, 'running', datetime('now'), datetime('now'))`).run(session.project_id, session.id);
    const r = await sessionModel.ensureRunnerModel({ id: 'run_q4', model: 'opencode/deepseek-v4.1-flash-free' }, session);
    assert.strictEqual(r.ok, true);
    assert.strictEqual(mission.getSession(session.id).model, 'opencode/deepseek-v4.1-flash-free');
  });
  it('a failed switch WITHHOLDS the plan, and is not re-typed on the next tick', async () => {
    const tui = fakeTui({ opens: false });
    const { session } = newSession();
    const runner = { id: 'run_fail', model: 'opencode/deepseek-v4.1-flash-free' };
    const a = await sessionModel.ensureRunnerModel(runner, session);
    assert.strictEqual(a.ok, false);
    assert.match(a.reason, /withheld/);
    const typedBefore = tui.log.length;
    const b = await sessionModel.ensureRunnerModel(runner, session);
    assert.strictEqual(b.ok, false);
    assert.strictEqual(tui.log.length, typedBefore, 'retry is throttled — nothing typed on the second tick');
  });
});

// ─── grants ──────────────────────────────────────────────────────────────────

describe('grants', () => {
  it('a read key may list models but may not switch one', () => {
    const { toolAllowed } = require('../mcp');
    const readKey = { id: 'u', role: 'admin', scopes: ['read'] };
    assert.strictEqual(toolAllowed(readKey, 'mission_models', 'pad-x'), true);
    assert.strictEqual(toolAllowed(readKey, 'mission_session_set_model', 'pad-x'), false);
    assert.strictEqual(toolAllowed(readKey, 'runner_set_model', 'pad-x'), false);
    const execKey = { id: 'u', role: 'admin', scopes: ['tools:exec'] };
    assert.strictEqual(toolAllowed(execKey, 'mission_session_set_model', 'pad-x'), true);
    assert.strictEqual(toolAllowed(execKey, 'runner_set_model', 'pad-x'), true);
  });
});

describe('every next step a message names is a real tool', () => {
  it('each `tool {…}` in session-model.js and the model tools is a registered MCP tool', () => {
    const registered = new Set(require('./fixtures/mcp-tools-all.json'));
    const src = ['../services/mission/session-model.js', '../mcp/tools-mission.js', '../mcp/tools-runners.js']
      .map((f) => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
    // A call the caller is told to make reads `name {` — error CODES share the
    // prefix but are never followed by an argument block.
    const named = [...src.matchAll(/\b((?:mission|runner|plan|queue|agent_queue)_[a-z_]+) \{/g)].map((m) => m[1]);
    assert.ok(named.includes('runner_set_model'), 'positive twin: the scan sees the hint we know is there');
    const missing = [...new Set(named)].filter((n) => !registered.has(n));
    assert.deepStrictEqual(missing, [], `messages point callers at tools that do not exist: ${missing.join(', ')}`);
  });
});

describe('the model facts carry the display name once the list is cached', () => {
  it('name/free come from the cached list only — no exec on a read', async () => {
    const { session } = newSession();
    getDb().prepare("UPDATE mission_sessions SET model = 'opencode/big-pickle' WHERE id = ?").run(session.id);
    let execs = 0;
    sessionModel._setModelsRunner(async () => { execs++; return { stdout: FIXTURE, stderr: '' }; });
    const before = mission.withModels([mission.getSession(session.id)], () => 'pad-mdl-oc')[0].model;
    assert.strictEqual(before.name, undefined, 'nothing cached yet: no name, and no exec to get one');
    assert.strictEqual(execs, 0);
    await mission.listModels('pad-mdl-oc');
    const after = mission.withModels([mission.getSession(session.id)], () => 'pad-mdl-oc')[0].model;
    assert.deepStrictEqual([after.name, after.free], ['Big Pickle', true]);
    assert.strictEqual(execs, 1);
  });
});
