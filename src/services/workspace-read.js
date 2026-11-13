'use strict';
/**
 * `workspace_read` (plan 129): bounded, read-only access to a PAD's code for a
 * caller that may not run commands — list, read, grep, and five fixed git verbs.
 *
 * The server's job is to decide WHICH directories are readable (the roots) and
 * to ship the request into the pad. Everything that depends on what a path
 * really IS — symlinks, the secret denylist, the repo's top level — is decided
 * by workspace-read-helper.js inside the container.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { termUserArgs } = require('./pad-tmux');

const HELPER_SRC = fs.readFileSync(path.join(__dirname, 'workspace-read-helper.js'), 'utf8') + '\nmodule.exports.main();\n';

const ACTIONS = ['list', 'read', 'grep', 'git'];

/** The readable roots for one pad, computed on the server and never from the
 *  caller: the effective workspace dir (a custom mount's container path, else
 *  the driver default) plus every Mission project folder on this pad. The
 *  driver's data dir is deliberately NOT a root — /root/.opencode holds
 *  auth.json even though /root/.opencode/workspace inside it is readable. */
function rootsFor(agent, { listProjects } = {}) {
  const roots = [];
  const norm = (p) => { const n = path.posix.normalize(p); return n.length > 1 ? n.replace(/\/+$/, '') : n; };
  if (agent && typeof agent.workspace_dir === 'string' && agent.workspace_dir.startsWith('/')) {
    roots.push(norm(agent.workspace_dir));
  }
  let projects = [];
  try {
    const lp = listProjects || require('./mission/projects').listProjects;
    projects = lp({ agent: agent.name }) || [];
  } catch { projects = []; }
  for (const p of projects) {
    if (p && typeof p.folder === 'string' && p.folder.startsWith('/')) roots.push(norm(p.folder));
  }
  // `/` as a root would admit the whole container — never let a project whose
  // folder is `/` widen this tool to everything.
  return [...new Set(roots)].filter((r) => r !== '/');
}

function dockerArgs(agentName) {
  return ['exec', '-i', ...termUserArgs(agentName), agentName, 'node', '-e', HELPER_SRC];
}

function defaultExec(agentName, payload, timeout) {
  return new Promise((resolve, reject) => {
    const child = spawn('docker', dockerArgs(agentName), { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error(`workspace_read timed out after ${timeout / 1000}s`)); }, timeout);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) {
        if (/is not running|No such container/i.test(err)) return reject(new Error('not_running'));
        return reject(new Error(`workspace_read could not run inside the PAD: ${err.trim().split('\n')[0] || `exit ${code}`}`));
      }
      try { resolve(JSON.parse(out)); } catch { reject(new Error('workspace_read got an unexpected response from the PAD')); }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

let _exec = defaultExec;
/** Test seam: replace the docker round trip. Returns the previous impl. */
function _setExec(fn) { const prev = _exec; _exec = fn || defaultExec; return prev; }

/** Validate the request shape on the server so a bad call is refused before a
 *  container is touched. Path SAFETY is the helper's job; this is only shape. */
function buildPayload(args, roots) {
  const a = args || {};
  if (!ACTIONS.includes(a.action)) throw new Error(`action must be one of ${ACTIONS.join(', ')}`);
  const q = { action: a.action, roots };
  if (a.action === 'git') {
    if (!a.cwd) throw new Error('cwd is required for action "git" (the repository folder inside the PAD, e.g. a Mission project folder)');
    Object.assign(q, { cwd: a.cwd, git: a.git, ref: a.ref, limit: a.limit, paths: a.paths, stat: !!a.stat });
  } else {
    if (!a.path) throw new Error(`path is required for action "${a.action}" (an absolute path inside the PAD)`);
    q.path = a.path;
    if (a.action === 'read') Object.assign(q, { from: a.from, lines: a.lines });
    if (a.action === 'list') q.depth = a.depth;
    if (a.action === 'grep') Object.assign(q, { pattern: a.pattern, ignore_case: !!a.ignore_case, glob: a.glob });
  }
  return q;
}

/** Run one workspace_read request against a resolved agent object. Throws an
 *  Error whose message is the caller-facing text. */
async function workspaceRead(agent, args, opts = {}) {
  if (agent.status && agent.status !== 'running') {
    throw new Error(`PAD ${agent.name} is not running (${agent.status}) — workspace_read reads inside the container. Start it, or use plan_list for plan files.`);
  }
  const roots = rootsFor(agent, opts);
  if (!roots.length) throw new Error(`PAD ${agent.name} has no readable roots (no workspace dir and no Mission project folders)`);
  const payload = buildPayload(args, roots);
  let r;
  try {
    r = await _exec(agent.name, payload, 60000);
  } catch (e) {
    if (e.message === 'not_running') {
      throw new Error(`PAD ${agent.name} is not running — workspace_read reads inside the container. Start it, or use plan_list for plan files.`);
    }
    throw e;
  }
  if (r && r.error) {
    const err = new Error(r.error);
    err.code = r.code;
    throw err;
  }
  return { name: agent.name, action: payload.action, roots, ...r };
}

module.exports = { workspaceRead, rootsFor, buildPayload, dockerArgs, _setExec, HELPER_SRC, ACTIONS };
