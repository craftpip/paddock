# Plan 130 — Switch the model a Mission session runs on (orchestrator-first)

## Status: In progress — 2026-11-14, 9/10 steps done (built, tested, mutation-controlled, live on pad-dev via MCP + REST + browser, docs absorbed); remaining: deploy to live + read-only verify on the steam-gallery worker. codex + claude: **pending** (reported as unsupported, not guessed).

## Why

An orchestrator LLM supervising a worker cannot tell which model the worker is
on, and cannot change it. Found 2026-11-14 on the live `steam-gallery` runner:
the worker was building accounts + password hashing (plan 04) on
`opencode/deepseek-v4.1-flash-free`, and the only evidence was the opencode
footer text in a `mission_sessions` screen tail (`Build · DeepSeek V4.1 Flash
Free`) — a scrape, true only at the instant of capture (`lastScreenAt`), and
gone the moment opencode changes its footer. `config_get` returned
`config: null` (the pad has no `opencode.json`), and no tool reads the model.

This plan is written from the **orchestrator's** side first: the questions it
has, in the order it has them, and the exact answers the tools must give.
The UI is a second consumer of the same service.

## The orchestrator's questions (the contract)

### Q1 — "What model is this worker on?" (a FACT, not a screen)

Every session row in `mission_sessions` (list + detail) and the `session` in
`runner_get` gains:

```json
"model": {
  "pinned": "opencode/deepseek-v4.1-flash-free",   // what Paddock launches this session with; null = agent default
  "lastUsed": { "id": "opencode/deepseek-v4.1-flash-free", "at": "2026-11-13T20:21:40Z" },  // last assistant message's model, from the agent's own store
  "launchedAt": "2026-11-13T20:19:14Z",             // when the current TUI was launched by Paddock
  "confirmed": true,                                 // lastUsed.id === pinned AND lastUsed.at > launchedAt
  "source": "agent-store"
}
```

Rules (S05 — unreadable ≠ negative):

- `confirmed: null` when there has been **no turn since launch** — "not yet
  known", never `false`. `false` only when a turn after launch answered with a
  different model (a real contradiction worth surfacing).
- `lastUsed: null` + `lastUsedReason` (`"no assistant message yet"`,
  `"store unreadable: …"`, `"not supported for codex yet"`) — never omitted
  silently.
- `pinned: null` means "the agent's own default", and says so in
  `pinnedReason: "not pinned — the agent picks its default"`.
- opencode: read `message.data` JSON (`role:"assistant"`, `providerID`,
  `modelID`, `time.created`) for the row's `agent_session_id`, newest first
  (index `message_session_time_created_id_idx` exists). One query per session,
  batched for the list. Verified shape 2026-11-14:
  `{"role":"assistant",…,"modelID":"big-pickle","providerID":"opencode","time":{…}}`.
- codex / claude: `lastUsed: null, lastUsedReason: "not supported for <type> yet"`
  in v1; `pinned` still works only where step 4 says it does.

### Q2 — "What can I switch it to?"

New read tool **`mission_models {agent? | session_id? | project_id?, query?, refresh?}`**:

```json
{
  "agent": "pad-opencode-proj",
  "source": "opencode models --verbose",
  "fetchedAt": "…", "cached": true,
  "models": [
    { "id": "opencode/big-pickle", "name": "Big Pickle", "free": true,
      "context": 200000, "output": 32000, "toolcall": true, "reasoning": true,
      "status": "active", "usable": true },
    { "id": "opencode/flint-40b-free", …, "toolcall": false, "usable": false,
      "why": "cannot call tools — a coding agent needs toolcall" }
  ],
  "shown": 12, "total": 12, "truncated": false,
  "current": { "session": "msn_…", "pinned": "…", "lastUsed": "…" }   // when session_id given
}
```

- Runs `opencode models --verbose` inside the pad **as the pad user**
  (`termUserArgs` — the user's providers/credentials live in their HOME),
  parses the `provider/id` header line + JSON block per model. `--refresh`
  only when `refresh: true`.
- Cached per pad for 10 min; `cached`/`fetchedAt` always reported.
- `query` filters id + name **before** any cap (S16/S33). Cap 200.
- `free` = every `cost.*` is 0 — said as a fact from the metadata, not a judgement.
- `usable: false` + `why` for `toolcall: false` or `status` not `active`.
- A pad that is stopped → refused with "start the PAD" (the list comes from inside it).

### Q3 — "Switch it." (and tell me exactly what happened)

New exec-bucket tool **`mission_session_set_model {session_id, model}`**:

Refusals come first, each naming the next step:

| State | Code | Message's next step |
|---|---|---|
| model not in `mission_models` for this pad | `mission_model_unknown` | lists up to 5 nearest ids (substring / same provider) |
| model `usable: false` | `mission_model_unusable` | the `why` |
| session `busy` (turn streaming) | `mission_session_busy` | "retry when `busy:false`; or set the runner's model (Q4) to switch between plans" |
| `busyKnown: false` | `mission_session_busy_unknown` | "could not tell if a turn is running — not switching blind" |
| parked on a permission dialog | `mission_permission_pending` | `mission_permission_answer` first |
| `locked: true` (human driving solo) | `mission_session_locked` | the human's call |
| bound to a RUNNING runner with an item `in_progress` | `mission_runner_mid_plan` | `runner_set_model {runner_id, model}` applies at the next plan |
| agent type without model support | `mission_model_unsupported` | which types are supported |

Then:

1. Pin it: `mission_sessions.model = <id>` (new column), audit `session_set_model` with old → new.
2. If the TUI is running: quit it cleanly (driver hook `tuiQuit`, opencode: verified sequence — see step 3) and wait (≤10 s) for the pane to drop to the shell; if it does not, **unpin is NOT done** — report `applied: false, reason` and leave the TUI as it was.
3. Relaunch into the SAME conversation with the model:
   `opencode -s <agent_session_id> -m <provider/model>`.
4. Respond:

```json
{
  "session": {…},
  "model": { "pinned": "opencode/big-pickle", "previous": "…", "confirmed": null,
             "lastUsed": {…old…}, "launchedAt": "<now>" },
  "applied": "relaunched",              // or "pinned — applies on next launch" when the TUI was not running
  "next": "The conversation continues on opencode/big-pickle. model.confirmed turns true after the next turn — check mission_sessions {session_id}."
}
```

Every later relaunch / restart / runner recovery goes through
`relaunchCommand()` and **keeps** the pin — the switch is not undone by the
next recovery.

### Q4 — "Run the rest of this queue on model X."

`runner_create` / `runner_update` gain `model` (nullable). `runner_get` shows
`model: {pinned, workerSession: <Q1 shape>}`. When the runner is about to send
the next plan and the worker session's pin differs from the runner's, it pins +
relaunches the worker **between plans** (the same Q3 path, never mid-turn),
then sends. Audit `runner_model_applied`. `next` text in `runner_get` says when
it will take effect ("applies before 05-claim-profile.md").

### Q5 — "Did it actually work?"

Answered by Q1 on the next read: `confirmed: true` once a turn after
`launchedAt` reports the pinned model. The guide recipe tells the orchestrator
to check it, not assume.

## Guide (llm-guide.js) — a new recipe

"**Choose the worker's model**: `mission_sessions {session_id}` → `model`;
`mission_models {session_id, query}` → pick a `usable` one; between turns,
`mission_session_set_model`; for a queue, `runner_set_model {runner_id, model}`;
then confirm with `model.confirmed` after the next turn. A screen tail is NOT
how to learn the model."

## UI (second consumer)

- Mission session header: a model chip (`Big Pickle · free`), from Q1.
  `confirmed:false` shows a warning dot with the mismatch in its title.
- Click → picker from `mission_models` (search box, free/context/toolcall
  shown, unusable greyed with `why`). Choosing → confirm "Restart the agent on
  Big Pickle? The conversation continues." → the Q3 path. Disabled with the
  refusal text as tooltip when busy / locked / mid-plan.
- Runner panel: "Model for this queue" select (Q4).
- Stable classes: `msn-model-chip`, `msn-model-picker`, `msn-model-option`, `msn-runner-model`.

## Implementation (ordered)

Files: `src/services/drivers/opencode.js` (launch with model, `tuiQuit`,
`listModels`, `lastModel`), `src/services/mission/session-lifecycle.js`
(`relaunchCommand` takes the pin; `setSessionModel`), `src/services/mission/sessions.js`
(column, row shape), `src/services/db.js` (migration: `mission_sessions.model`,
`infinite_runners.model`), `src/services/mission/runner-control.js` / scheduler
(apply between plans), `src/mcp/tools-mission.js` + `tools-runners.js`,
`src/mcp.js` (grants: `mission_models` READ, `mission_session_set_model` exec),
`src/services/llm-guide.js`, `src/routes/mission.js` (REST for the UI),
`src/client/src/components/MissionSessionView.jsx` + runner panel, tests, docs.

1. **Verify opencode mechanics in `pad-dev`** before coding: (a) `opencode -s <id> -m <model>` resumes the conversation AND uses the model (check `message.modelID` of the next turn); (b) the clean quit key sequence for the TUI (try `/exit` + Enter, then `C-c`); (c) `opencode models --verbose` parse across all providers on the pad; (d) runs as the pad user in a user-mode pad. Record results in Findings.
2. DB: `mission_sessions.model TEXT NULL`, `mission_sessions.launched_at TEXT NULL` (set on every Paddock launch), `infinite_runners.model TEXT NULL`. Migration test per O24 (derive the old schema from the real one; assert columns ABSENT before — S46).
3. Driver: `tuiLaunch.resume/fresh({…, model})` append `-m <sq(model)>`; `tuiQuit`; `listModels(vm)`; `lastModels(vm, sessionIds)`.
4. `relaunchCommand` + `startSession` + `restartSession` pass the row's pin; stamp `launched_at`.
5. Service `setSessionModel` with the refusal table, quit-wait-relaunch, audit.
6. Q1 enrichment in `mission_sessions` list/detail and `runner_get` (one batched store read; S20 — computed on the server only).
7. `mission_models` tool + 10-min cache + query-before-cap.
8. Runner `model` + between-plans apply (sequence-predicate test, S47: never relaunch while an item is `in_progress`).
9. UI chip + picker + runner select; browser verification per AGENTS.md (click, then assert the resulting DOM in a second evaluate).
10. Guide recipe, docs absorb (`docs/reference/backend/services.md` Mission + MCP tables, `docs/reference/backend/mission-queue.md`), live test on `pad-dev` via MCP, full suite, commit, deploy to live, verify on the steam-gallery runner.

## Tests that matter (beyond unit shape)

- A relaunch / restart after a switch keeps `-m` (the pin survives recovery).
- `confirmed` is `null` (not false) with no turn since launch; `false` only on a real post-launch mismatch.
- Busy / busyKnown:false / permission / locked / mid-plan each refuse and do NOT touch the pane (pane command count unchanged).
- Quit that never drops to the shell → `applied:false`, pin unchanged, TUI untouched.
- `mission_models` query filters before the cap; stopped pad refused.
- Live suite (`npm run test:live`, pad-dev): switch a real session, send a turn, read `message.modelID`.

## Out of scope

Per-plan model in plan frontmatter; codex/claude switching (Q1 reports them as
unsupported; add when their flags are verified); cost accounting.

## Progress

- [x] 1 verify mechanics
- [x] 2 DB
- [x] 3 driver
- [x] 4 launch paths keep the pin
- [x] 5 setSessionModel
- [x] 6 Q1 enrichment
- [x] 7 mission_models
- [x] 8 runner model
- [x] 9 UI
- [ ] 10 guide, docs, live, deploy

## Findings

Verified on `pad-dev`, opencode 1.19.5, 2026-11-14 (throwaway tmux session `p130-probe`, removed after):

- **Fresh launch `opencode -m opencode/big-pickle` works** — the store's first user + assistant messages carry `big-pickle`.
- **`opencode -s <id> -m <other>` does NOT switch.** On resume the TUI takes the model from the session's **last user message** (`message.data.model = {providerID, modelID}`); `-m` is ignored (two turns after `-s … -m deepseek` were both `big-pickle`, footer stayed `Big Pickle`). So the plan's "quit + relaunch with -m" design for Q3 is wrong and is replaced below.
- **The in-TUI picker works:** type `/models` + Enter → "Select model" dialog with a Search box; type the model's display `name` (from `opencode models --verbose`) + Enter → for a reasoning model a second **"Select variant"** dialog (Default / low / high / max) appears; type `Default` + Enter → footer reads `Build · <name>`; the NEXT turn's user and assistant messages carry the new model, and `~/.local/state/opencode/model.json` records it in `recent`.
- Because the model lives on the session's last user message, **a switch persists across relaunch only after one turn has run on it**. A switch followed by a relaunch before any turn would revert — so Paddock re-applies its pin after a resume launch when the session's last user message disagrees.
- `/exit` + Enter quits the TUI to the shell in ~3 s (printed `Continue opencode -s <id>`). Not needed by the final design but recorded.
- `opencode models --verbose` prints, per model, a `provider/id` line followed by a pretty JSON object (`id, providerID, name, family, status, cost{input,output,cache}, limit{context,output}, capabilities{toolcall, reasoning, …}`).

### Q3 as built (replaces the relaunch design above)

1. Refuse per the table (busy / busyKnown:false / permission / locked / mid-plan / unknown model / unsupported / TUI not ready / composer not empty).
2. TUI running and idle → drive the picker: `/models` Enter → wait for `Select model` → type display name → Enter → if `Select variant` shows, type `Default` → Enter → wait ≤5 s for the footer `Build · <name>`. Any step that does not appear → `Escape` ×2 and report `applied: false` with the step that failed; the pin is NOT recorded.
3. TUI not running (shell pane) → record the pin, `applied: "on next launch"`.
4. Every Paddock launch: fresh → `-m <pin>`; resume → launch, wait for ready, re-apply via the picker when the last user message's model ≠ pin (best effort; outcome audited).

### Live results on pad-dev (2026-11-14)

- MCP `mission_session_start` → `mission_send` ALPHA (deepseek) → REST switch to big-pickle (`applied: switched`) → BRAVO's user + assistant messages are `big-pickle` in the store.
- Switch fired while a long turn ran → `mission_session_busy`, nothing typed.
- MCP `mission_sessions` detail returned `model.confirmed: true` after a reply on the pin.
- `/exit` → shell → pin big-pickle (`pinned — applies on next launch`) → `mission_session_relaunch` → opencode resumed on deepseek, Paddock re-applied big-pickle through the picker → CHARLIE ran on Big Pickle.
- Browser: chip → picker (12 models, current disabled) → search "deep" → Switch → picker closed, chip `DeepSeek V4.1 Flash Free · free`, tooltip "Not confirmed yet"; pane footer confirmed. Runner dialog "Model for this queue" saved `devrunner.model`, cleared again via MCP `runner_set_model {model: null}`.
- Bugs the live run found and fixed: wide-pane sidebar text read as a draft (every browser-attached switch refused); `footerShows("Big")` matched "Big Pickle"; refusal hints named a non-existent `runner_update`; relaunch/restart MCP tools dropped `modelReapply`; "closest" candidates were arbitrary; `resumesOn` on the wire contradicted `pinned`.
