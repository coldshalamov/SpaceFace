# BUILD BRIEF: audio-save.save-autosave-constants — Autosave rules from CX-145

Lane SAVE. Stage 2. First hour true. Priority: per jobs-v2.json (no priority field on the record; treat as normal). About 2 hours. movesSim false. dependsOn none (but see trap T1: the physics save slice must land first).
Files owned: `src/save/saveSystem.js`, `test/save-autosave-policy.test.mjs` (new), `test/pb-cont-c-save-continuity.test.mjs` (delete one line, section 9), `src/ui/screens/pause.js` (lines 397-405 only: the fallback constant and its comment). Nothing else.

## QUESTIONS FOR THE LEAD (build proceeds on the stated default; none block)

Q1. "Ring of 3 plus 3 manual slots" and "the write path is unchanged". Today the autosave keeps exactly three generations: the primary slot `auto` (`slotKey sf.save.auto`), the recovery copy `sf.recovery.auto` (`AUTOSAVE_RECOVERY_KEY`, saveSystem.js:177), and one older generation `sf.recovery.index` (`OLDER_AUTOSAVE_KEY`, :179, written by `_writeOlderAutosave` :2062). So the ring of 3 already exists and the write path needs no change. Default: the test pins "after three autosaves three generations exist". If you meant a fourth file, that is a write-path change and a separate job.
Q2. The Settings screen offers autosave `Off / 60s / 120s / 300s` (`src/ui/screens/settings.js:1161`) and the pause sheet reads it (`pause.js:404`). CX-145 says "every 5 real minutes". The new-game default is already 300 (`src/core/gameState.js:62`); only the invalid-value fallback constant is 120 (saveSystem.js:280, used at :10737). Neither settings.js nor gameState.js is in this job's file list. Default: the user's chosen interval stays honoured (it is a player setting, not a constant); this job changes the fallback to 300 and the gates. Trimming the 60 s and 120 s menu rows is one line in settings.js and is yours to order.
Q3. Intent lists four triggers (dock, undock, job complete, payment over 5,000). Today there are more: `sector:enter` (:582), `jump:arrive` forced (:583), `mission:accepted` (:584), `mission:failed` and `mission:expired` (:586-587), every `economy:tradeCompleted` (:588), `story:beatAdvanced` (:589), `hud:layoutChanged` (:597), `player:respawn` forced (:599). Default (follows the intent literally): the builder deletes the ones CX-145 does not list. Cost: a sector hop or a HUD drag no longer writes by itself; the next dock, undock, job or 5-minute tick writes it (a HUD drag still records its journal entry at :593-596 for that save). Respawn is covered because an Adventure respawn is a dock. Tell the builder to keep any of these if you disagree.
Q4. The 60 s hard cap (`AUTOSAVE_DEFER_HARD_CAP_S`, :228) lets a starved deferred save flush in the middle of a fight. CX-145 says never. Default: delete the cap (a save waits as long as a fight lasts; the next calm second writes). Exit-to-menu and tab-close saves are separate paths (:606 `requestExitAutosave`, the unload hook) and are not gated by this job; they must keep writing.

## 1. What the player gets (plain words)

Autosave becomes predictable. It writes when you dock, undock, finish a job, or pay or spend over 5,000 cr, and otherwise every 5 minutes of flight. It never starts while a hostile is within 1,000 world units of you, never while you are docking (corridor or capture phase), never during a raid, never while dead or restoring. When a hostile is near it simply waits, one second at a time, and writes the first calm moment. How long it can block: unchanged. The write is already cut into slices of at most 8 ms target and 12 ms hard (`AUTOSAVE_TARGET_SLICE_MS`, `AUTOSAVE_HARD_SLICE_MS`, saveSystem.js:230-231) with the encode and storage on the save worker, pinned by `test/bounded-autosave.test.mjs:932,937`. This job must not touch them. Where it shows: the existing save receipt (`state.save.pendingWrite`, then `lastWriteOk`, `_noteWritePending` :~2990) and the `save:started` / `save:completed` events that the pause sheet and save screens already read. No new toast, no new UI. A player in a long fight loses nothing the next calm second does not write.

## 2. What exists today (HEAD, verified with git show HEAD:src/save/saveSystem.js and git grep -n HEAD)

HEAD of saveSystem.js is 10,854 lines. The working tree has uncommitted edits by the physics-save builder (13 insertions, 42 deletions). Every line number below is HEAD (T1).

Constants (:224-231, :280):
- `AUTOSAVE_DEBOUNCE_MS = 10000` (:224), one write per 10 s unless `force`.
- `AUTOSAVE_DEFER_CALM_S = 3` (:227): defers for 3 s of SIM time after the player dealt or took damage. This is the "3 s after combat" rule to replace.
- `AUTOSAVE_DEFER_HARD_CAP_S = 60` (:228).
- `DEFERRABLE_AUTOSAVE_REASONS = new Set(['interval','trade','hud_layout'])` (:229): only these defer; dock, undock, jump, mission, story, respawn never defer, so a dock or undock write can start in the middle of a fight today.
- `DEFAULT_AUTOSAVE_INTERVAL_S = 120` (:280), used only by settings normalisation at :10735-10737 (invalid or out of 0..3600 value falls back to it).

State and signals:
- `this._lastPlayerCombatSimTime` (:340) is written by a `combat:damage` listener (:511-519) whenever the player dealt or took damage, cleared at :520 (`clearPlayerDeathGate`) and :4674. This is the only combat signal. It knows nothing about hostiles that have not fired.
- `this._playerDead` (:339, set :508).
- Interval: `update(dt, state)` (:970-979) fires `requestAutosave('interval')` when `playtimeS - _lastAutosavePlaytime >= settings.gameplay.autosaveIntervalS` (0 = off). `_lastAutosavePlaytime` is set at :5107, :5768 and :8176 (after a load).
- Triggers (:579-599): see Q3.
- `requestAutosave(reason, {force})` (:4210-4251): refuses on `_campaignAutosaveSuppressed()`, `_restoring`, `mode !== 'flight'`, `_playerDead`; coalesces a pending job and promotes a pending non-forced job to forced (:4218-4227); applies the 10 s debounce (:4230); builds the job `{reason, force, requestedAt, requestedSimTime, runEpoch}` and schedules `_flushAutosave` with `setTimeout(...,0)` via `_scheduleAutosaveWork` (:4268-4270).
- `_flushAutosave(job)` (:4272-4308): retries every 120 ms while `_restoring`, `_playerDead`, jump CHARGING/JUMPING, or `mode === 'paused'`; then the calm-window deferral at :4291-4299 (`!job.force && DEFERRABLE.has(reason)`, `sinceCombat < 3 && sinceRequest < 60`, retry 120 ms); then starts capture. The write path from `_captureAutosaveSlice` (:4392) on is NOT to be touched.
- `_saveJumpInProgress()` (:2967) and `_refuseSaveBoundary` (:2974) guard the direct (non-autosave) save paths.

Mid-dock and raid signals available today (none read by save code): `state.dockingCorridor.phase` is `'approach' | 'corridor' | 'capture' | 'berthed'` (read at `src/core/coreSystem.js:583-584`: corridor and capture mean docking); `state.ui.docked === true` and `self.flags.docked` mean berthed (`coreSystem.js:577-578`). The tutorial raid is `state.onboarding.raid.active && !state.onboarding.finished` (`src/systems/onboarding.js:4224`). Builder: before coding, run `git grep -n "raid" -- src/systems | head -40` for the Adventure raid warning state CX-145 means ("raid warnings: 2 h"); if one exists beyond the onboarding raid, gate on it too, if none exists, gate only on the onboarding raid and say so.

Payment events: `economy:tradeCompleted` carries `total` (`src/systems/economy.js:3111-3115`); `ship:purchased` carries `price` (`ships.js:3057, 3097`); `module:purchased` carries `price` (`ships.js:2950`). There is no single "payment" event; ticket payment (CX-108) has no event name on HEAD (grep `emit('.*[Pp]aid'` finds only faction-specific ones). Define payment over 5,000 as: any of those three with `total` or `price` strictly over 5,000 cr. Job complete = `mission:completed` (`missions.js:5403` and the story emitters).

Hostile test: `isHostileToPlayer(e, playerTeam, state)` at `src/systems/scannerReadModel.js:42` (already imported by combat and AI code), entities in `state.entities` (Map-like, saveSystem.js:1511, :1961), player pos from `state.entities.get(state.playerId)`.

Tests touching these: `test/bounded-autosave.test.mjs:587` sets `autosaveIntervalS = 120` and advances playtime by 120 (still valid, the user setting is honoured); `test/bug-perf-sweep.test.mjs:160` sets 60 (still valid); `test/save-growth-dock-trade-flat.test.mjs:351` emits eight `combat:damage` to the player then undocks (read it first: it measures a flat cost around dock, trade and undock; see section 6). No test names `AUTOSAVE_DEFER_CALM_S`, `AUTOSAVE_DEFER_HARD_CAP_S` or `DEFERRABLE_AUTOSAVE_REASONS`. ONE test names `_lastPlayerCombatSimTime`: `test/pb-cont-c-save-continuity.test.mjs:186` (`save._lastPlayerCombatSimTime = -Infinity;`, a hand-built `Object.create(saveDefinition)` harness; it would only set a dead property, but delete the line so the sweep is empty). HEAD moved today (title dwell runner b6e956d31ef..5152b3aa0f3; c147d9fb743 Foundry hall veil gate): neither touches `src/save/`; no effect on this job.

## 3. CX-145 saves rules, quoted (design/program/codex/CX-145-death-time-and-saves-decided.md, "Saves")

- "Autosave on dock, undock, job complete, ticket payment, purchases over 5,000 cr, and every 5 real minutes in flight (in a calm second: no hostile within 1,000 WU)."
- "3 manual slots plus the autosave ring (the last 3, CX-009). Continue loads the newest."
- "Never save during combat (hostiles within 1,000 WU), mid-dock, or in a raid."
- "The shape is versioned, with migrations (CX-073)."
- Targets: "autosave triggers, and no save in combat." In-game clock: "Time pauses while docked in menus and while paused." (interval counts flight playtime, which `meta.playtimeS` already is).

## 4. The design call (made by the lead and Neon; do not reopen)

Align constants and predicates with CX-145 and say so in the commit message: calm interval 5 minutes; calm means no hostile within 1,000 WU (today 3 s after combat, :224-244; measure the distance once per interval, not per frame); triggers dock, undock, job complete, payment over 5,000 cr; never in combat, mid-dock or raid; ring of 3 plus 3 manual slots; one test per rule; the write path is unchanged. Open points are answered by defaults in the QUESTIONS section; they refine, they do not reopen.

## 5. Files owned and NOT to touch

Owned: `src/save/saveSystem.js` (autosave gate and trigger code only: constants :224-231, :280; init listeners :507-599; `update` :970-979; `requestAutosave` :4210; `_flushAutosave` :4272; the settings fallback :10735-10737), `test/save-autosave-policy.test.mjs` (new).
Not to touch: everything from `_captureAutosaveSlice` (:4392) down and `_writeSlot`, `_writeOlderAutosave`, worker code (`src/save/saveWorker.js`), `AUTOSAVE_TARGET_SLICE_MS`, `AUTOSAVE_HARD_SLICE_MS`; `src/ui/screens/settings.js`, `src/core/gameState.js`, anything in `pause.js` outside lines 397-405 (Q2); any physics save section (other builder); fixtures under `test/fixtures/saves/`. The only test edit allowed outside the new file is the one-line deletion in `pb-cont-c-save-continuity.test.mjs` (section 9) and any autosave assertion rewritten per section 9.

## 6. Steps (each lands on its own, game working after each)

Step A, the gate (one coherent edit, no behaviour change except the gate):
1. Add one constant block replacing :227-229: `AUTOSAVE_CALM_RADIUS_WU = 1000`, `AUTOSAVE_CALM_RETRY_MS = 1000`, `AUTOSAVE_PAYMENT_MIN_CR = 5000`, `AUTOSAVE_INTERVAL_DEFAULT_S = 300`. Delete `AUTOSAVE_DEFER_CALM_S`, `AUTOSAVE_DEFER_HARD_CAP_S`, `DEFERRABLE_AUTOSAVE_REASONS`.
2. Add `_autosaveCalm()` returning `{ ok, why }`. It reads, in order and cheapest first: `state.dockingCorridor?.phase` in `corridor|capture` -> `why 'mid_dock'`; `state.onboarding?.raid` active (plus the Adventure raid state if the grep in section 2 finds one) -> `'raid'`; then the hostile scan: iterate `state.entities.values()` once. Per entity skip when `!e || e.id === state.playerId || e.alive === false || !e.pos || (e.type !== 'ship' && e.type !== 'drone')` (the same liveness and type fields `lockedHostileEntity` uses, `src/combat/autoTargetMode.js:~86`; never skip on `data.encounter`, because `isHostileToPlayer` returns true for every encounter entity, `scannerReadModel.js:42-70`). Read `e.pos.x` and `e.pos.z` live at scan time (pos is a ColumnVec3 view since b522384e296; a freed slot keeps its last value, so the `alive` check must come first, never cache positions). Squared distance against `1000*1000`, then call `isHostileToPlayer(e, player.team, state)` only after the distance passes. No allocation in the loop (no `Array.from`, no closures per entity). This is the single measurement per attempt.
   - PARTIAL HOSTS: `_autosaveCalm()` must never throw. If `!this._hasPlayerEntity()` (`saveSystem.js:1960`), or `state.entities.values` is not a function, return `{ ok: true }`. Read `state.dockingCorridor?.phase`, `state.onboarding?.raid` with optional chaining. A throw inside `_flushAutosave` would leave `_autosavePending` stuck. Many existing tests drive forced jobs through hand-built harnesses (section 9).
   - `state.dockingCorridor.phase` is the live corridor state written by `dockingCorridor.js:~262` and read at `coreSystem.js:582`; the builder confirms by reading the writer that it is a state field, not a readout copy. `claim:raidWarning` (`claims.js:1534`) is a one-shot event with no persistent raid state; it is deliberately NOT gated.
3. In `_flushAutosave`, replace the :4291-4299 block with: for EVERY reason including forced ones, `const calm = this._autosaveCalm(); if (!calm.ok) { this._scheduleAutosaveWork(() => this._flushAutosave(job), true, AUTOSAVE_CALM_RETRY_MS); return false; }`. Extend `_scheduleAutosaveWork(callback, retry, delayMs)` (:4268) so a calm retry waits 1000 ms, not the 120 ms jump/pause retry, so the scan runs at most once per second while a hostile is near, and never per frame. Keep `force` meaning only "skip the 10 s debounce and win the pending-job promotion" (:4218-4227, :4230).
   - KNOWN CONSEQUENCE (state it in the report): while a hostile is in range the job stays in `_autosavePending`, and `requestAutosave` (:4216-4227) returns false for every other request except force-promotion. The 1 s retry timer is the only thing that clears it. With no cap (Q4) this is intended: the job waits, and the same job is written at the first calm second. Two ways it is dropped: the `runEpoch` check at :4273 (`save:loaded` or `game:started` mid-fight bumps the epoch, the retry returns false and the job dies), and `_playerDead`/`_restoring` refusals.
4. Remove the `combat:damage` listener at :511-519 and the field `_lastPlayerCombatSimTime` (:340, :520, :4674), and the line `save._lastPlayerCombatSimTime = -Infinity;` at `test/pb-cont-c-save-continuity.test.mjs:186`. The distance scan replaces it. (Delete, do not keep as a second signal.)
5. `DEFAULT_AUTOSAVE_INTERVAL_S` 120 -> 300 (:280), so :10735-10737 falls back to the CX-145 5 minutes.
Gate: node --check; the two builder test files below; check:sim exact.

Step B, the triggers (delete what CX-145 does not list):
6. In init (:579-599) keep `dock:docked` (:580), `dock:undocked` (:581), `mission:completed` (:585). Delete the listeners for `sector:enter`, `jump:arrive`, `mission:accepted`, `mission:failed`, `mission:expired`, `story:beatAdvanced`, `player:respawn` (its `_playerDead = false` at :508 stays; only the forced `requestAutosave('respawn')` goes) and the `requestAutosave('hud_layout')` call at :597 (keep the `recordDirty` at :593-596). Replace the bare `economy:tradeCompleted` listener (the 12 autosave `bus.on` registrations at :580-599 become 3 plus 3 payment ones) with `if ((Number(p?.total) || 0) > AUTOSAVE_PAYMENT_MIN_CR) this.requestAutosave('payment')`; add the same predicate on `ship:purchased` and `module:purchased` using `p.price`. Add the ticket-payment event if the builder finds one by `git grep -n "emit('.*[Tt]icket" -- src`; if none exists, say so in the report (do not invent one).
7. `dock:undocked` stays `{ force: true }` (skips the 10 s debounce) but now passes the calm gate. `dock:docked` is not forced.
8. Interval (`update` :970-979) is unchanged in shape: it already measures playtime, not wall time, and `requestAutosave('interval')` now meets the calm gate in `_flushAutosave`. Do NOT add a per-frame hostile check in `update`.
Gate: same as Step A, plus the new test file complete.

Step C (same change, delete-list sweep): `git grep -n "DEFERRABLE_AUTOSAVE_REASONS\|AUTOSAVE_DEFER_\|_lastPlayerCombatSimTime" -- src test scripts` must be empty (the test hit is the line above). Update the header comment at :27-32, the comment above :224, the comment at :4169 ("defers on the combat calm window") and the promotion comment at :4214-4217 ("short-circuits the deferral gate") so no doc line describes the 3 s rule or a forced bypass. In `src/ui/screens/pause.js:397-405` set `SHIPPED_AUTOSAVE_INTERVAL_S = 300` and rewrite its comment (it lists docking, jumping and finishing a contract as saves; the triggers are now dock, undock, job complete, payment over 5,000 cr). Run the sweep over `src test scripts docs` as well; fix any live hit.

## 7. Traps

T1. `src/save/saveSystem.js` has uncommitted edits by the physics save builder right now (13 insertions, 42 deletions at HEAD time). All line numbers here are HEAD. The builder starts after that job lands and must re-find every line with `git grep -n` on the working file before editing. If the file is still dirty when you start, do not start.
T2. `requestAutosave` returns false early when `state.mode !== 'flight'` (:4213). Docked-in-station is `state.ui.docked`, with `mode` still `'flight'` (no source sets `mode = 'docked'`; `catchupPolicy.js:53` reads a mode that nothing writes). So a dock save works only because mode stays 'flight'. Do not "fix" this.
T3. The hostile scan runs on the main thread inside the save system's host. Read `_hasPlayerEntity()` (:1960) for the safe way to get the player. The scan must never allocate; at crowd size (hundreds of entities) one pass per second is cheap, one per frame is not (R27: a gameplay hitch is never acceptable).
T4. `_flushAutosave` identity: the pending job object is compared by identity in `_flushAutosave` (:4273) and promoted in place (:4218-4227). The calm retry must reschedule the same `job`, exactly as the old deferral did. Do not create a new job per retry.
T5. A forced job used to bypass the calm gate; now it does not. An undock in the middle of a fight therefore saves after the fight. Pin that in the test (rule: never in combat).
T6. `settings.gameplay.autosaveIntervalS` is a saved player setting (default 300 at `gameState.js:62`). Never rewrite it on load; only the invalid-value fallback changes. Fixtures carry 120 and must keep loading.
T7. `test/save-growth-dock-trade-flat.test.mjs:351` fires eight player damages before undock and measures flat save cost. With the hostile scan replacing the damage signal those eight events no longer defer the save (there are no hostile entities in that harness unless it spawns them). Read the file and run it; if it asserted a deferral, rewrite that assertion with the new rule in its message (AGENTS.md: a test that pins an old rule is rewritten).
T8. Exit saves (`game:exitToMenu` :606, unload) must keep bypassing `requestAutosave`; do not route them through the calm gate (a quit during a fight must still save).
T9. No per-frame work, no `Math.random`, no wall-time in anything the sim reads (this system is not in the sim hash; `check:sim` must still print the golden below).

## 8. Tests to add (one per rule) — `test/save-autosave-policy.test.mjs`

Follow the harness in `test/bounded-autosave.test.mjs` (h.state, h.drain, save._lastAutosaveAt = -Infinity trick at :591). Each test is one rule, named after it:
1. calm interval default is 5 minutes: normalise settings with a bad `autosaveIntervalS` -> 300; with 0 -> 0 (Off kept).
2. interval fires only after 300 s of playtime (299 no, 300 yes) with a 300 setting.
3. hostile inside 1,000 WU blocks the write; the same hostile at 1,001 WU does not (boundary both sides).
4. hostile blocks a forced undock write and the write lands after the hostile leaves (T5); the job object is the same across retries (T4).
5. no hard cap: a hostile held for 120 sim seconds never lets the save through.
6. the scan is rate-limited: stub `_scheduleAutosaveWork` with the deterministic queue (its doc comment at :4260 says tests replace it) and record the `delayMs` argument; with a hostile held, run N retries and assert `isHostileToPlayer` is called exactly once per retry and every retry delay is 1000. No simulated clock.
7. never mid-dock: `dockingCorridor.phase` of `corridor` and `capture` block, `berthed` allows.
8. never in a raid: `onboarding.raid.active` blocks, cleared allows.
9. triggers: `dock:docked`, `dock:undocked`, `mission:completed` each request one autosave; `sector:enter`, `jump:arrive`, `mission:accepted`, `story:beatAdvanced`, `hud:layoutChanged` request none.
10. payment: `economy:tradeCompleted` total 5,000 no, 5,001 yes; `ship:purchased` and `module:purchased` price likewise.
11. ring of 3 (Q1): three successful autosaves leave the primary, the recovery copy and the older generation (use the existing `sf.save.auto`, `sf.recovery.auto`, `sf.recovery.index` keys).
12. dead or restoring still refuses (regression guard for :4212-4215).
13. a job pending during a fight is the one written afterwards (same object identity, T4), and `save:loaded` or `game:started` mid-fight drops it through the `runEpoch` check at :4273 (nothing is written, `_autosavePending` clears).
14. partial host: a forced job on a harness with no `state.entities` or no player entity runs and writes (`_autosaveCalm` returns ok, never throws).
Test 4 and any undock-in-a-fight test need a real hostile entity in `state.entities` (`alive`, `type: 'ship'`, `team` hostile, `data.encounter` or a `hostileTeams` AI), not combat:damage events.

## 9. Pinned tests to rewrite

Only `test/pb-cont-c-save-continuity.test.mjs:186` names a deleted symbol (`_lastPlayerCombatSimTime`): delete that line. No test names `AUTOSAVE_DEFER_CALM_S`, `AUTOSAVE_DEFER_HARD_CAP_S` or `DEFERRABLE_AUTOSAVE_REASONS`. Files that exercise autosave and must still pass: `test/bounded-autosave.test.mjs` (line 587 sets 120, still honoured; its source-text pins at :873-947 cover the slice constants, which stay), `test/save-growth-dock-trade-flat.test.mjs` (T7), `test/bug-perf-sweep.test.mjs:160`, and the harnesses that now run the calm scan on forced jobs: `test/pb-cont-c-save-continuity.test.mjs`, `test/autosave-capture-plan-contract.test.mjs` (:43), `test/save-writelane-fixes.test.mjs` (:277, :319), `test/save-player-bounded-capture.test.mjs` (:248, :276), `test/m6-corrupt-save-recovery.test.mjs` (:189), `test/save-paced-stale-generation.test.mjs` (:134), `test/lantern-ward-autosave*.test.mjs`, `test/worker-save-flight-admission*.test.mjs`. `git grep -ln "_scheduleAutosaveWork\|_flushAutosave" HEAD -- test` finds nine files; read each. Any test that emits `sector:enter`, `jump:arrive` or `mission:accepted` and expects an autosave breaks: run `git grep -ln "requestAutosave\|lastAutosaveAt\|save:started" -- test` and for each hit that is not in the list above, read its autosave assertion before concluding it is unaffected; report any you rewrite.

## 10. Checks (builder runs; no boots)

- `node --check src/save/saveSystem.js test/save-autosave-policy.test.mjs`
- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with `test/save-autosave-policy.test.mjs test/save-growth-dock-trade-flat.test.mjs` first, then `test/bounded-autosave.test.mjs test/bug-perf-sweep.test.mjs` (at most 8 files per call).
- `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (this job moves no sim state).
- Lead after landing: `node scripts/engine/behaviour-lock.mjs check --jobs=2`, then one play: fight near a station, dock mid-fight (nothing writes until calm), finish a job (writes), watch the receipt.

## 11. Done means

- `git grep -n "DEFERRABLE_AUTOSAVE_REASONS\|AUTOSAVE_DEFER_\|_lastPlayerCombatSimTime" -- src test` prints 0 lines (the pb-cont-c line deleted).
- `DEFAULT_AUTOSAVE_INTERVAL_S` and the fallback are 300; calm radius 1,000 WU; payment threshold 5,000 cr; autosave listeners in init: 3 plus the three payment listeners (were 12); `pause.js` fallback also 300.
- 14 new tests pass, plus every existing file listed in section 9; `check:sim` prints the golden above; `node --check` clean.
- The hostile scan: at most one pass per second while blocked, zero per frame, zero allocation (state it in the report with the call-count test result).
- Write path byte-identical: `git diff` touches nothing from `_captureAutosaveSlice` down.
- Report order: what a player now gets; what was checked and what it showed; what is still wrong or unverified (the raid state if only the onboarding raid exists; ticket-payment event if none; known risk: a stationary `data.encounter` hostile within 1,000 WU of a station blocks dock and undock saves for as long as it stays, and sector:enter/jump:arrive no longer write, so a crash in a hostile-held sector loses everything since the last dock; exit-to-menu still saves. Not checked how common this is in Adventure sectors).

## Review folded

Applied after checking HEAD:
- MUST 1 confirmed (`pb-cont-c-save-continuity.test.mjs:186`): file added to owned list, line deletion in Step A.4, sections 2, 9, 11 corrected.
- MUST 2 confirmed (`_hasPlayerEntity` at :1960 exists): `_autosaveCalm` returns ok on partial hosts; seven harness test files added to section 9.
- MUST 3 confirmed (requestAutosave refuses other requests while pending): stated in A.3; tests 13 added (identity preserved, runEpoch drop).
- MUST 4 confirmed: test 6 now stubs `_scheduleAutosaveWork`; nine-file sweep listed.
- MUST 5 confirmed (`isHostileToPlayer` returns true on `data.encounter`): filter fields named (`alive`, `type` ship/drone, live `pos.x/z`), taken from `autoTargetMode.js` and `aimAssist.js`.
- SHOULD 6, 7 (pause.js 397-405 now owned, set to 300), 8, 9 (recorded as known risk, design call not reopened), 10 (`claim:raidWarning` deliberately not gated; builder confirms corridor phase is live state), 11 applied.
- Refused: none.

## LEAD ANSWERS (2026-12-06, final)
- Q1: agreed; the three generations exist; pin them.
- Q2: the player's chosen interval stays honoured; the fallback becomes 300 s. Do not trim the Settings rows.
- Q3: NOT the literal four. Autosave triggers after this job: dock, undock, job completed / failed / expired, a payment of 5,000 or more, `jump:arrive` (it lands behind the jump tunnel, the one moment a save is invisible: keep it forced), `story:beatAdvanced` (story progress is a checkpoint), `player:respawn` (forced). Every non-forced trigger waits for calm. Delete: plain `sector:enter` without a jump, `mission:accepted`, every `economy:tradeCompleted`, and `hud:layoutChanged` (a HUD layout is a setting, written by the settings store, not a game save).
- Q4: agreed; delete the 60 s hard cap. A deferred save waits for the first calm second however long the fight lasts. Exit-to-menu and tab-close saves keep writing unconditionally.
- Start only after the save-physics-slice job has landed in saveSystem.js; re-check every line number then.
- CLARIFICATION (lead, 16:08): the calm gate applies to EVERY automatic autosave, forced ones included (section 6 step 3 and T5 stand). "Forced" means only: skip the 10 s debounce and win the pending-job promotion. So `jump:arrive` writes immediately behind the tunnel when no hostile is within 1,000 WU, and otherwise waits for the first calm second like every other trigger; `player:respawn` likewise. Payment threshold is `>= 5,000` cr (test 10: 4,999 no, 5,000 yes), on `economy:tradeCompleted.total` (only when >= 5,000), `ship:purchased.price`, `module:purchased.price`. Keep `mission:failed` and `mission:expired` (job completed / failed / expired). Test 9 becomes: `dock:docked`, `dock:undocked`, `mission:completed`, `mission:failed`, `mission:expired`, `jump:arrive`, `story:beatAdvanced`, `player:respawn` each request one autosave; `sector:enter`, `mission:accepted`, a trade under 5,000 and `hud:layoutChanged` request none. Section 11's listener count follows from this list.
