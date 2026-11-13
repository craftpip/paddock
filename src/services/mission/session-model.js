/**
 * Plan 130 — which model a Mission session runs on, which models it could run
 * on, and switching it.
 *
 * The answers come from the agent's OWN store (agent-store.readModels) and the
 * agent's OWN model list (`opencode models --verbose` inside the pad), never
 * from a screen scrape. The switch drives opencode's own picker, because on
 * resume opencode ignores `-m` and takes the model from the conversation's
 * last user message (verified on 1.19.5 — see the plan's Findings).
 *
 * codex and claude: pending. Every read says `not supported for <type> yet`
 * and the switch refuses with `mission_model_unsupported` — nothing guessed.
 */
Object.assign(exports, {
  ensureRunnerModel,
  modelFacts,
  withModels,
  listModels,
  setSessionModel,
  reapplyPinAfterLaunch,
  _setModelsRunner,
  _clearModelsCache,
  _setPickerTiming,
});

const padTmux = require('../pad-tmux');
const agentStore = require('../agent-store');
const { getDb } = require('../db');
const { agentRow, assertMissionAgent } = require('./internal');
const { MissionError } = require('./errors');
const { getProject } = require('./projects');
const { getSession, audit } = require('./sessions');

// ─── Q1: what model is this session on ──────────────────────────────────────

const isoMs = (s) => { const t = Date.parse(s || ''); return Number.isFinite(t) ? t : null; };

/** The `model` field for one session row, from its pin and the store facts.
 *  `confirmed` is three-valued on purpose: true = a reply AFTER the pin used
 *  the pinned model; false = a reply after the pin used a DIFFERENT one;
 *  null = no reply since the pin (not yet known) or nothing pinned. */
function modelFacts(row, facts, agentType) {
  const pinned = row.model || null;
  const base = {
    pinned,
    ...(pinned ? { pinnedAt: row.model_pinned_at || null } : { pinnedReason: 'not pinned — the agent uses its own default' }),
    launchedAt: row.launched_at || null,
    source: 'agent-store',
  };
  if (agentType && agentType !== 'opencode') {
    return { ...base, lastUsed: null, lastUsedReason: `not supported for ${agentType} yet`, confirmed: null };
  }
  if (!row.agent_session_id) {
    return { ...base, lastUsed: null, lastUsedReason: 'this session has no conversation id, so its store cannot be read', confirmed: null };
  }
  if (!facts || facts.unknown) {
    return { ...base, lastUsed: null, lastUsedReason: (facts && facts.unknown) || 'store not read', confirmed: null };
  }
  const lastUsed = facts.lastReply || null;
  const next = facts.lastUser ? facts.lastUser.id : null;
  let confirmed = null;
  if (pinned && lastUsed) {
    const pinT = isoMs(row.model_pinned_at);
    const usedT = isoMs(lastUsed.at);
    if (pinT != null && usedT != null && usedT > pinT) confirmed = lastUsed.id === pinned;
  }
  const out = {
    ...base,
    lastUsed,
    ...(lastUsed ? {} : { lastUsedReason: 'no reply yet in this conversation' }),
    confirmed,
  };
  // What a RESUMED opencode would start on (the conversation's last user
  // message) — the re-apply step needs it, but it is NOT on the wire: right
  // after a switch it still names the old model, and a second answer beside
  // `pinned` reads as a contradiction (S37). Non-enumerable, so JSON skips it.
  Object.defineProperty(out, 'resumesOn', { value: next, enumerable: false });
  return out;
}

/** Stamp `model` on session rows. `agentOf(row)` names the pad; rows of one
 *  pad are read in ONE store open. */
function withModels(rows, agentOf) {
  if (!Array.isArray(rows) || !rows.length) return rows || [];
  const byPad = new Map();
  rows.forEach((r, i) => {
    const vm = agentOf(r, i);
    if (!vm) return;
    if (!byPad.has(vm)) byPad.set(vm, []);
    byPad.get(vm).push(r);
  });
  const factsByPad = new Map();
  const typeOf = new Map();
  for (const [vm, list] of byPad) {
    let type = null;
    try { type = agentRow(vm).agent_type; } catch { type = null; }
    typeOf.set(vm, type);
    try { factsByPad.set(vm, agentStore.readModels(vm, list.map((r) => r.agent_session_id))); }
    catch (e) { factsByPad.set(vm, null); }
  }
  return rows.map((r, i) => {
    const vm = agentOf(r, i);
    const facts = vm && factsByPad.get(vm) ? factsByPad.get(vm).get(String(r.agent_session_id || '')) : null;
    const model = modelFacts(r, facts, vm ? typeOf.get(vm) : null);
    // The display name, from the pad's CACHED model list only (never an exec
    // here): the chip showed "big-pickle" until the picker had been opened.
    const cached = vm ? _cache.get(vm) : null;
    const id = model.pinned || (model.lastUsed && model.lastUsed.id) || null;
    const hit = cached && id ? cached.list.find((m) => m.id === id) : null;
    if (hit) { model.name = hit.name; model.free = hit.free; }
    return { ...r, model };
  });
}

// ─── Q2: what can it run on ─────────────────────────────────────────────────

const MODELS_TTL_MS = 10 * 60 * 1000;
const MODELS_CAP = 200;
const _cache = new Map();
let _runner = (vm, cmd) => padTmux.padExec(vm, cmd, { timeout: 60000, check: false });
function _setModelsRunner(fn) { const prev = _runner; _runner = fn || ((vm, cmd) => padTmux.padExec(vm, cmd, { timeout: 60000, check: false })); return prev; }
function _clearModelsCache() { _cache.clear(); }

/** The models a pad's agent can use, from the agent itself. Runs as the pad
 *  user (padExec → termUserArgs), because providers and credentials live in
 *  that user's HOME. `query` filters BEFORE the cap. */
async function listModels(agentName, { query = '', refresh = false } = {}) {
  const row = agentRow(agentName);
  const driver = assertMissionAgent(row.agent_type);
  if (!driver.models || !driver.models.supported) {
    throw new MissionError('mission_model_unsupported', `Model listing is not supported for ${row.agent_type} yet (pending) — supported: opencode`, 409);
  }
  if (row.status !== 'running') {
    throw new MissionError('mission_agent_stopped', `${agentName} is not running — the model list comes from inside the PAD; start it first`, 409);
  }
  let entry = _cache.get(agentName);
  const fresh = entry && Date.now() - entry.at < MODELS_TTL_MS;
  if (!fresh || refresh) {
    const cmd = driver.models.listCommand + (refresh ? ' --refresh' : '');
    const r = await _runner(agentName, cmd);
    const list = driver.models.parseList(r.stdout || '');
    if (!list.length) {
      const why = String(r.stderr || r.stdout || '').trim().split('\n').slice(-2).join(' ').slice(0, 300);
      throw new MissionError('mission_models_unreadable', `\`${cmd}\` inside ${agentName} returned no models${why ? `: ${why}` : ''}`, 502);
    }
    entry = { at: Date.now(), list };
    _cache.set(agentName, entry);
  }
  const q = String(query || '').trim().toLowerCase();
  const matched = q ? entry.list.filter((m) => m.id.toLowerCase().includes(q) || String(m.name).toLowerCase().includes(q)) : entry.list;
  return {
    agent: agentName,
    source: driver.models.listCommand,
    fetchedAt: new Date(entry.at).toISOString(),
    cached: fresh && !refresh,
    ...(q ? { query: q } : {}),
    models: matched.slice(0, MODELS_CAP),
    shown: Math.min(matched.length, MODELS_CAP),
    total: matched.length,
    truncated: matched.length > MODELS_CAP,
  };
}

// ─── Q3: switch ─────────────────────────────────────────────────────────────

let PICKER = { stepMs: 250, dialogBudgetMs: 4000, footerBudgetMs: 5000 };
function _setPickerTiming(t) { const prev = PICKER; PICKER = { ...PICKER, ...t }; return prev; }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(vm, tmux, re, budget) {
  const until = Date.now() + budget;
  let cap = await padTmux.captureScreen(vm, tmux, 60);
  while (!(cap.live && re.test(cap.text)) && Date.now() < until) {
    await sleep(PICKER.stepMs);
    cap = await padTmux.captureScreen(vm, tmux, 60);
  }
  return cap.live && re.test(cap.text) ? cap : null;
}

/** Drive opencode's picker to `model`. Returns {ok:true} or {ok:false, step}.
 *  Any step that does not appear backs out with Escape so the TUI is left as
 *  it was found (the composer was empty, so nothing of the human's is lost). */
async function drivePicker(driver, vm, tmux, model) {
  const p = driver.models.picker;
  const back = async () => { await padTmux.sendKeys(vm, tmux, ['Escape']); await sleep(150); await padTmux.sendKeys(vm, tmux, ['Escape']); };
  await padTmux.sendText(vm, tmux, p.open);
  if (!(await waitFor(vm, tmux, p.modelDialog, PICKER.dialogBudgetMs))) { await back(); return { ok: false, step: 'the "Select model" dialog did not open' }; }
  await padTmux.sendText(vm, tmux, model.name, { enter: false });
  await sleep(400);
  await padTmux.sendKeys(vm, tmux, ['Enter']);
  await sleep(600);
  let cap = await padTmux.captureScreen(vm, tmux, 60);
  if (cap.live && p.variantDialog.test(cap.text)) {
    await padTmux.sendText(vm, tmux, p.variantChoice, { enter: false });
    await sleep(400);
    await padTmux.sendKeys(vm, tmux, ['Enter']);
  }
  const shown = await waitFor(vm, tmux, p.footerShows(model.name, model.provider), PICKER.footerBudgetMs);
  if (!shown) {
    cap = await padTmux.captureScreen(vm, tmux, 60);
    if (cap.live && (p.modelDialog.test(cap.text) || p.variantDialog.test(cap.text))) await back();
    return { ok: false, step: `the footer never showed "${model.name}"` };
  }
  return { ok: true };
}

function boundRunner(sessionId) {
  try {
    return getDb().prepare('SELECT id, name, control_state, enabled FROM infinite_runners WHERE session_id = ?').get(String(sessionId)) || null;
  } catch { return null; }
}

/** Switch (or pin) the model of one session. Every refusal happens before a
 *  single key is sent, and names the next step. */
async function setSessionModel(sessionId, modelId, { actor = null, byRunner = false } = {}) {
  const session = getSession(sessionId);
  const project = getProject(session.project_id);
  const driver = assertMissionAgent(project.agent_type);
  const vm = project.agent_name;
  const where = ` [project:${project.name} session:${session.id}]`;
  if (!driver.models || !driver.models.supported) {
    throw new MissionError('mission_model_unsupported', `Switching the model is not supported for ${project.agent_type} yet (pending) — supported: opencode${where}`, 409);
  }
  const id = String(modelId || '').trim();
  if (!driver.models.idPattern.test(id)) {
    throw new MissionError('mission_model_unknown', `"${id}" is not a provider/model id — read mission_models for the ids${where}`, 400);
  }
  const listing = await listModels(vm);
  const all = listing.models;
  const model = all.find((m) => m.id === id);
  if (!model) {
    // Rank real name matches first (the "deepseek" in deepseek-v9), then the
    // same provider — five arbitrary same-provider ids are not "closest".
    const needle = id.split('/').pop().toLowerCase().split(/[-.]/)[0];
    const named = all.filter((m) => needle && (m.id.toLowerCase().includes(needle) || String(m.name).toLowerCase().includes(needle)));
    const sameProvider = all.filter((m) => !named.includes(m) && m.provider === id.split('/')[0]);
    const near = [...named, ...sameProvider].slice(0, 5).map((m) => m.id);
    throw new MissionError('mission_model_unknown', `${id} is not a model ${vm} can use${near.length ? ` — closest: ${near.join(', ')}` : ''} (mission_models lists all ${listing.total})${where}`, 400, { candidates: near });
  }
  if (!model.usable) {
    throw new MissionError('mission_model_unusable', `${id} cannot be used here: ${model.why}${where}`, 409);
  }
  const runner = boundRunner(session.id);
  if (!byRunner && runner && (runner.enabled || runner.control_state === 'running')) {
    throw new MissionError('mission_runner_driving', `Runner "${runner.name}" is driving this session — set the queue's model with runner_set_model {runner_id: "${runner.id}", model} (applies between plans), or pause the runner first${where}`, 409);
  }
  const previous = session.model || null;
  const pane = await padTmux.paneState(vm, session.tmux_id);
  const pin = (applied, extra = {}) => {
    const now = new Date().toISOString();
    getDb().prepare('UPDATE mission_sessions SET model = ?, model_pinned_at = ? WHERE id = ?').run(id, now, session.id);
    audit(project, 'session_set_model', { actor, session, details: `${previous || 'default'} -> ${id} (${applied})` });
    const fresh = withModels([getSession(session.id)], () => vm)[0];
    return {
      session: fresh,
      model: { ...fresh.model, previous },
      applied,
      ...extra,
      next: applied === 'switched'
        ? `The conversation continues on ${id}. model.confirmed turns true after the next reply — check mission_sessions {session_id: "${session.id}"}.`
        : `Pinned. The next launch of this session (mission_session_relaunch / restart) starts on ${id}.`,
    };
  };

  if (!pane.live || !pane.tuiAlive) {
    // A shell pane or a gone session: nothing to type into, but the pin is the
    // whole answer for the next launch.
    return pin('pinned — applies on next launch', { pane: pane.live ? 'shell' : 'gone' });
  }
  if (session.locked) {
    throw new MissionError('mission_session_locked', `solo-locked — the human is driving alone; they can unlock it on the Mission page${where}`, 409);
  }
  const { busyOf, knownOf } = await require('./liveness').busyForSessions([{ ...session, agent_name: vm }]);
  const key = String(session.agent_session_id || '');
  if (key && knownOf.get(key) !== true) {
    throw new MissionError('mission_session_busy_unknown', `Could not tell whether a turn is running — not switching blind; retry in a moment${where}`, 409);
  }
  const cap = await padTmux.captureScreen(vm, session.tmux_id, 60);
  if ((key && busyOf.get(key)) || (driver.tuiBusyPattern && driver.tuiBusyPattern.test(cap.text))) {
    throw new MissionError('mission_session_busy', `A turn is running — switch when busy:false (mission_sessions shows it), or for a runner set runner_set_model {runner_id, model}${where}`, 409);
  }
  const perm = require('./session-io').detectPermission(cap.text);
  if (perm) {
    throw new MissionError('mission_permission_pending', `Blocked on a permission prompt — answer it with mission_permission_answer first${where}`, 409);
  }
  if (driver.tuiReadyPattern && !driver.tuiReadyPattern.test(cap.text)) {
    throw new MissionError('mission_tui_not_ready', `The agent TUI has not finished starting — nothing was typed; retry in a few seconds${where}`, 409);
  }
  const empty = driver.models.composerEmpty(cap.text);
  if (empty !== true) {
    throw new MissionError('mission_composer_not_empty', `${empty === false ? 'There is unsent text in the input box' : 'Could not find the input box on screen'} — switching would type into it; nothing was typed${where}`, 409);
  }
  if (model.id === (withModels([session], () => vm)[0].model.resumesOn) && driver.models.picker.footerShows(model.name, model.provider).test(cap.text)) {
    return pin('switched', { alreadyOn: true });
  }
  const r = await drivePicker(driver, vm, session.tmux_id, model);
  if (!r.ok) {
    audit(project, 'session_set_model_failed', { actor, session, details: `${id}: ${r.step}` });
    throw new MissionError('mission_model_switch_failed', `Did not switch to ${id}: ${r.step}. The TUI was backed out with Escape and the pin is unchanged (${previous || 'default'})${where}`, 502, { step: r.step });
  }
  return pin('switched');
}

/** After Paddock RESUMES a session whose row carries a pin: opencode starts on
 *  the conversation's last user message's model, so re-apply the pin through
 *  the picker when they differ. Best effort — the outcome is audited and
 *  returned, never thrown, because the launch itself already succeeded. */
async function reapplyPinAfterLaunch(sessionId, { actor = null, readyBudgetMs = 15000 } = {}) {
  let session;
  try { session = getSession(sessionId); } catch { return { state: 'gone' }; }
  if (!session.model) return { state: 'no-pin' };
  const project = getProject(session.project_id);
  const driver = assertMissionAgent(project.agent_type);
  if (!driver.models || !driver.models.supported) return { state: 'unsupported' };
  const vm = project.agent_name;
  const facts = withModels([session], () => vm)[0].model;
  // A brand-new conversation has no user message yet (resumesOn null) and the
  // TUI starts on the agent default — that needs the picker too.
  if (facts.resumesOn === session.model) return { state: 'already', resumesOn: facts.resumesOn };
  if (!(await waitFor(vm, session.tmux_id, driver.tuiReadyPattern, readyBudgetMs))) return { state: 'not-ready' };
  let model;
  try { model = (await listModels(vm)).models.find((m) => m.id === session.model); } catch (e) { return { state: 'models-unreadable', reason: e.message }; }
  if (!model) return { state: 'pin-not-available', pinned: session.model };
  const cap = await padTmux.captureScreen(vm, session.tmux_id, 60);
  if (driver.models.composerEmpty(cap.text) !== true) return { state: 'composer-busy' };
  const r = await drivePicker(driver, vm, session.tmux_id, model);
  audit(project, r.ok ? 'session_model_reapplied' : 'session_model_reapply_failed', { actor, session, details: `${session.model}${r.ok ? '' : `: ${r.step}`}` });
  return r.ok ? { state: 'reapplied', model: session.model } : { state: 'failed', step: r.step };
}

// ─── Q4: a runner's model, applied between plans ────────────────────────────

const RUNNER_RETRY_MS = 2 * 60 * 1000;
const _runnerFail = new Map();

/** Called by the scheduler at the one point it has already proven the worker
 *  idle between plans. Returns {ok:true} when the worker is on the runner's
 *  model (or the runner has none), {ok:false, reason} when the next plan must
 *  be withheld. A failure is retried at most every 2 minutes, so a picker that
 *  keeps failing is not re-typed into the TUI on every tick. */
async function ensureRunnerModel(runner, session) {
  if (!runner || !runner.model) return { ok: true };
  let current;
  try { current = getSession(session.id); } catch { return { ok: true }; }
  if (current.model === runner.model) return { ok: true };
  const last = _runnerFail.get(runner.id);
  if (last && Date.now() - last.at < RUNNER_RETRY_MS) return { ok: false, reason: last.reason };
  try {
    const r = await setSessionModel(session.id, runner.model, { actor: 'runner', byRunner: true });
    _runnerFail.delete(runner.id);
    return { ok: true, switched: r.applied };
  } catch (e) {
    const reason = `Model switch to ${runner.model} failed: ${e.message} — next plan withheld; retrying in 2 min (or runner_set_model {model: null} to keep the current model)`;
    _runnerFail.set(runner.id, { at: Date.now(), reason });
    return { ok: false, reason };
  }
}
