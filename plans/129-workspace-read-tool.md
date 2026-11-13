# Plan 129 — `workspace_read`: let a read-only key read a pad's code

## Status: In progress — 2026-11-14, 8/9 steps done (built, tested, mutation-controlled, live-checked on pad-dev, docs absorbed); remaining: deploy to live + verify on /www1/steam-gallery.

## Why

A watcher LLM (an orchestrator supervising a pad's coding agent) can today see
the agent's **narration** — `plan_activity`, `mission_sessions`, plan files —
but not the **code**. The only way to read a file over MCP is `exec`
(`cat`/`grep`/`git diff`), and `exec` is arbitrary command execution, so a
`read`-scope key cannot have it. Found 2026-11-14 supervising the live
`steam-gallery` project through `paddock_live` (key `orchestratorlive`,
scope `read`): `exec` → `Not permitted by API key tool grant: exec`, so
"the agent says it removed light mode" could not be checked against the code.

"Agent says X" and "the code shows X" are different claims; only the second
counts (S34: a lookup that was never run is indistinguishable from a fact).
A supervisor that cannot read the diff cannot catch the agent's mistakes.

The fix is one **read-bucket** tool, `workspace_read`, that can list, read,
search, and run a fixed set of read-only git commands inside a pad — and can
do nothing else. No shell, no caller-controlled argv, bounded output, and
secret files refused.

This reverses a deliberate earlier call: `llm-guide.js` § recipe 7 says
"There is deliberately NO browse tool: listing a whole tree into your context
is a large, usually unwanted read". That reasoning was about **unbounded**
reads; every action here is capped and says so when it truncates, and the
guide text is updated in step 7.

## User journey (the LLM caller)

1. `mission_projects` → project `steam-gallery`, folder `/www1/steam-gallery` on `pad-opencode-proj`.
2. `workspace_read {name: "pad-opencode-proj", action: "git", git: "log", cwd: "/www1/steam-gallery"}` → last 20 commits.
3. `workspace_read {…, action: "git", git: "diff", cwd: "/www1/steam-gallery", ref: "HEAD~1"}` → the diff of the agent's last commit.
4. `workspace_read {…, action: "grep", path: "/www1/steam-gallery/static", pattern: "themeBtn"}` → `{matches: [], filesSearched: 14, truncated: false}` — a **confirmed** absence, distinguishable from "not searched".
5. `workspace_read {…, action: "read", path: "/www1/steam-gallery/static/app.js", from: 120, lines: 80}` → those lines + `{totalLines, truncated}`.
6. If something is wrong, the caller steers with `mission_send` (needs `exec`) — or, with a read key, reports it to the human. `workspace_read` itself never changes anything.

## Tool contract

```
workspace_read {
  name:    string            // PAD (resolved via resolveAgentName, like every tool)
  action:  "list" | "read" | "grep" | "git"
  path?:   string            // absolute path INSIDE the container (list/read/grep)
  cwd?:    string            // absolute repo dir inside the container (git)
  // read
  from?:   int ≥1 (default 1), lines?: int 1..2000 (default 400)
  // list
  depth?:  int 0..4 (default 0 = this dir only)
  // grep
  pattern?: string (JS regex source, ≤200 chars), ignore_case?: bool, glob?: string ("*.js")
  // git
  git?:    "status" | "log" | "diff" | "show" | "branch"
  ref?:    string            // diff/show/log: a ref or range matching ^[A-Za-z0-9._/~^@{}-]+(\.\.\.?[A-Za-z0-9._/~^@{}-]+)?$ — never starts with '-'
  limit?:  int 1..100        // log: commits (default 20)
  paths?:  string[]          // diff/log/show: pathspec limits, each must pass the path policy
}
```

### Responses (every one names the resolved pad and echoes what was read)

- **list** → `{name, path, entries: [{name, type, size, size_hr, modified, depth}], shown, total, truncated}`. Cap 500 entries. Skips `node_modules`, `.git`, `.venv`, `__pycache__`, `dist`, `build` when `depth > 0` and says so in `skipped: [...]`.
- **read** → `{name, path, from, to, totalLines, truncated, size, modified, content}`. Byte cap 256 KiB per call regardless of `lines`. A file whose first 8 KiB contains a NUL → `{binary: true, size}` and **no** `content`.
- **grep** → `{name, path, pattern, matches: [{path, line, text}], shown, filesSearched, truncated}`. Caps: 200 matches, 5,000 files, 2 MiB per file (larger files listed in `skippedLarge`), each `text` ≤ 300 chars. `truncated: true` means **"there may be more"**; `truncated: false` with `matches: []` means **"searched everything in scope, none found"** (S16/S33/S05: an empty capped list and a confirmed absence must not look the same).
- **git** → `{name, cwd, command: ["git", …], exitCode, stdout, truncated}`. Output cap 256 KiB. `command` is the exact argv run, so the caller can see what it got.

### Errors (MCP error text, each actionable)

| Condition | Message |
|---|---|
| pad not running | `PAD pad-x is not running — workspace_read reads inside the container. Start it, or use plan_list for plan files.` |
| path not absolute / outside allowed roots (after realpath) | `Path /etc/passwd is outside this PAD's readable roots: /www1/steam-gallery, /root/.opencode/workspace` (lists the roots) |
| secret-shaped file | `Refused: .env is a secret-shaped file and workspace_read never returns secrets (use the Vault / config_get)` |
| not a directory / not found / not a git repo | plain statement + the path |
| bad `ref` / `git` value / pattern | which field, what is accepted |

## Security rules (the heart of the plan)

1. **Read bucket, no new scope.** Add `'workspace_read'` to `READ_TOOLS` in `src/mcp.js`. It must NOT appear in `TOOL_GRANT_FOR`. Target grant + owner check apply as for every tool (`requirePad`).
2. **Allowed roots, computed on the server**, never from the caller:
   - the effective workspace dir (`agent.workspace_dir` — the custom mount's container path, else the driver's `workspaceDir`);
   - every Mission project folder on that pad (`listProjects({agent})` in `src/services/mission/projects.js`).
   Nothing else. The driver `dataDir` (e.g. `/root/.opencode`, which holds `auth.json`) is **not** a root even though `/root/.opencode/workspace` inside it is.
3. **Containment on the REAL path, inside the container.** The helper `realpathSync`s the target and every root and requires `target === root || target.startsWith(root + '/')`. A symlink inside a project pointing at `/root/.opencode/auth.json` is refused. (Same lesson as the host-scope `assertRealPathInside` in `workspace.js`.) `list`/`grep` walks use `lstat` and do **not** follow symlinked directories.
4. **Secret denylist**, applied to every path read, listed, grepped, or passed as a git pathspec — basename match, case-insensitive:
   `.env`, `.env.*` (but allow `.env.example`, `.env.sample`), `*.pem`, `*.key`, `*.p12`, `*.pfx`, `id_rsa*`, `id_ed25519*`, `id_ecdsa*`, `.netrc`, `.git-credentials`, `.npmrc`, `.pypirc`, `auth.json`, `credentials*`, `secrets.*`, `*.sqlite`, `*.db`.
   `list` still shows such entries (name only, `secret: true`) so the tree is honest; `read`/`grep` skip/refuse them; grep reports `skippedSecret: n`.
   For git: `diff`/`show`/`log -p` always append `-- . ':(exclude,glob)**/.env' ':(exclude,glob)**/.env.*' …` for each denylist glob, and the response says `excluded: [...]`.
5. **No shell, no repo-configured execution.** git runs via `child_process.execFileSync('git', argv)` inside the helper (argv array, never a string), with:
   `-c core.pager=cat -c core.fsmonitor=false -c core.hooksPath=/dev/null -c diff.external= -c core.sshCommand=false -c protocol.allow=never --no-pager`, plus `--no-ext-diff --no-textconv` on diff/show/log. These matter: `core.fsmonitor` and `diff.external`/textconv are commands a repo's own `.git/config` can name, so without them "read-only git status" executes code from the repo. Fixed argv per verb:
   - `status` → `status --porcelain=v1 -b`
   - `log` → `log --no-color --format=%h%x09%an%x09%ad%x09%s --date=iso -n <limit> [ref] [-- paths]`
   - `diff` → `diff --no-color --stat --patch [ref] [-- paths]` (no ref = working tree vs index+HEAD: run `diff HEAD`)
   - `show` → `show --no-color --stat --patch <ref default HEAD> [-- paths]`
   - `branch` → `branch -a --no-color -vv`
   Env: `GIT_TERMINAL_PROMPT=0`, `GIT_CONFIG_NOSYSTEM=1`, `GIT_OPTIONAL_LOCKS=0` (status must not write `.git/index.lock` — this is a read).
6. **Runs as the pad user** in a user-mode pad (`termUserArgs` is already in `containerDockerArgs`), root in a root-mode pad — same identity as the file browser.
7. **Regex safety:** pattern ≤ 200 chars, compiled with `new RegExp(pattern, ignore_case ? 'i' : '')` inside try/catch; each line tested only if ≤ 10,000 chars (longer lines skipped and counted); whole grep has a 20 s wall-clock budget → `truncated: true, reason: "time budget"`.

## Implementation (ordered)

Files: `src/services/workspace-read.js` (new), `src/services/workspace.js` (helper ops), `src/mcp.js` (READ_TOOLS), `src/mcp/tools-agents.js` (register), `src/services/llm-guide.js`, `src/test/workspace-read.test.js` (new), `docs/reference/backend/services.md`, `docs/reference/backend/security.md`, MCP tab doc under `docs/reference/tabs/`.

1. **Helper ops.** (Built as a standalone `src/services/workspace-read-helper.js` instead — shipped with `node -e`, `require`d by the tests — rather than more ops in `CONTAINER_HELPER`.) Originally: add to `CONTAINER_HELPER` in `src/services/workspace.js` four ops: `wrList`, `wrRead`, `wrGrep`, `wrGit`. Each receives `{roots, deny, …}` from the server, performs the realpath containment + denylist itself (the container's filesystem is the only one that can answer what a path really is), and returns JSON. Keep the existing `read` op untouched (the file browser uses it). To keep the helper testable, write the four ops as a plain JS source string `WR_OPS_FN` (like `AGENT_SESSIONS_FN`) and interpolate it.
2. **Service** `src/services/workspace-read.js`: `rootsFor(agent)` (rule 2, deduped, absolute), `DENY` globs, argument validation (absolute path, `ref` regex, enums, int ranges), then `containerExec(agent.name, {op, roots, deny, …}, 30000)`; map `{error}` to thrown `Error` with the messages in the table. Export a `_setExec` seam so tests never touch docker.
3. **Grant.** `'workspace_read'` into `READ_TOOLS` with a comment: a read key may read code because the tool cannot write, execute, or return secrets — if any of those ever stops being true it leaves the read bucket.
4. **Register** in `src/mcp/tools-agents.js` next to `workspace_write`, via `registerToolBound` (the source-hygiene test requires the wrapper). Description must say: bounded, read-only, which roots, that secrets are refused, and that `truncated:false` + empty means confirmed absence.
5. **Tests** (`src/test/workspace-read.test.js`, run the helper ops for real with `node -e` against a throwaway tree under `os.tmpdir()` — no docker, no `instances/`):
   - read: range, totalLines, byte cap, binary detection.
   - containment: `../` escape, absolute outside path, **symlink to a file outside the roots**, symlinked dir not followed by list/grep.
   - denylist: `.env` refused, `.env.example` allowed, list marks `secret: true`, grep skips + counts.
   - grep: found, confirmed-absent (`truncated:false`), match cap → `truncated:true`, bad regex → error.
   - git (create a real temp repo with `git init`): status/log/diff/show/branch outputs; a repo whose `.git/config` sets `core.fsmonitor` to a script that touches a marker file → after `status`, **marker absent** (positive twin: running plain `git status` in the same repo DOES create it, proving the fixture bites — S48); `.env` committed in the repo does not appear in `show` output.
   - `ref` validation refuses `--output=/tmp/x` and `-p`.
   - grant: `toolAllowed({scopes:['read']}, 'workspace_read')` true; `toolAllowed({scopes:['read']}, 'workspace_write')` and `'exec'` still false. The existing classification test in `mcp.test.js` stays green.
6. **Mutation controls** with `scripts/mutate.sh`: (a) drop the realpath check → symlink test goes red; (b) drop `-c core.fsmonitor=false` → fsmonitor test goes red; (c) remove `workspace_read` from READ_TOOLS → grant test red.
7. **Guide:** update `llm-guide.js` recipe 7 — replace "There is deliberately NO browse tool" with a `workspace_read` recipe (supervise an agent: `git log` → `git diff` → `grep`/`read`), and add it to the tool list near line 27.
8. **Live check on meridian** (`paddock_dev`, key `orchestrator`, and a fresh key with scope `read` only targeting `pad-dev`): `docker restart paddock`; through the MCP: list `/root/.opencode/workspace`, read a file, grep a known string and a known-absent one, `git log`/`diff` in `paddock-self`; `read` of `/root/.opencode/auth.json` → refused; `exec` with the read key → still refused. Full suite `docker exec paddock npm test`.
9. **Docs + deploy:** absorb into `docs/reference/backend/services.md` (workspace-read service), `security.md` (roots, denylist, git hardening), the MCP tab doc; delete this plan; commit. Deploy to live per AGENTS.md (push `lap`, ff-merge, build client, restart) — then verify with `paddock_live` on `/www1/steam-gallery` (the original use case).

## Out of scope

Writing (that is `workspace_write`/`exec`); binary download; host-scope reads of stopped pads (a stopped pad answers "not running" — `plan_list` still works); widening any existing key.

## Progress

- [x] 1 helper ops
- [x] 2 service
- [x] 3 grant
- [x] 4 register
- [x] 5 tests
- [x] 6 mutation controls
- [x] 7 guide
- [x] 8 live check (dev)
- [ ] 9 docs + deploy + live verify on steam-gallery

## Findings

- The paddock container has no `git`; the 7 git tests skip there with a stated reason and pass on the host (`node --test --test-name-pattern=git src/test/workspace-read.test.js`).
- Live check exposed an existence oracle (outside path answered `not_found` vs `outside`); fixed with a lexical containment check before any fs call, guarded by a test that bites under mutation.
- `diff.external` is covered twice (`-c diff.external=` and `--no-ext-diff`); the test bites only when both are removed — defence in depth, verified.
