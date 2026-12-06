# BUILD BRIEF: render-frame.startup-ceilings-delete — Delete the startup ceilings, failsafes and fail-open timers; the readiness owner lifts the veil

Lane RENDER. Stage 2. firstHour true. Priority P1. dependsOn none. movesSim false (nothing under src/core, src/systems, src/sim, src/ai, src/combat changes; `npm run -s check:sim` must print the golden unchanged). Plan said 3 h; realistic is 6-8 h in six steps (see Q3). Checklist terms: Starvation; Liveness. Invariant I18 (Readiness) and owner rule R27.

## QUESTIONS FOR THE LEAD (answer or the defaults below ship)

Q1. **Who raises "a load that cannot finish" once every wall ceiling is gone?** Today nothing but the ceilings. A hang that never rejects (a wedged promise, a worker that never replies) has no exit. Default I wrote into the brief: ONE no-progress detector, `loadStallWatch`, in `pipelineReadiness.js`. It fires only when `renderWorkProgressMark(render)` (pipelineReadiness.js:934) has not advanced for `LOAD_STALL_MS = 90000` of foreground, visible time (reuse the `canCount` rule at pipelineReadiness.js:314-332: hidden tab, context recovery and lifecycle-inactive time do not count). It never releases anything; its only action is `bus.emit('game:startFailed', { code: 'LOADING_STALLED', stage })`, which shows the existing error screen with Retry and Back to menu (loadingPresenter.js:1196-1253). It is a liveness detector, not a ceiling: total load time is unbounded while work moves (R27's "2 full minutes is fine"). If you want no detector at all, delete Step 1b and a wedged load sits behind the veil forever with only the explicit-failure routes below. I do not recommend that.

Q2. **FIRST_FLIGHT_PIPELINE_HOLD_S=20 is not a load ceiling; it is an in-flight deferral** (it keeps the leftover compile tail out of the first 20 sim seconds, then makes the one `resumeDeferredPipelineAdmissions({force:true})` call: renderer.js:40385-40394, 40515-40523, 13566-13570). Deleting the number means the tail has to be finished behind the veil instead (R27 says it should be; today `preparePostOpeningPipelines` already runs in loading, renderer.js:22070-22125, and sets `_postOpeningPipelineAdmissionReleased`). Default: Step 6 makes that flag a named hard gate and turns the three 20-second clocks into one event (the veil lifting). Risk: the veil lasts as long as the post-opening pass takes (design/overhaul/10 and INVARIANTS section on F3-READINESS note the boss-iron_maw run where 2-3 compiles stayed in flight 65 s). Step 6 lands last and is revertable alone; if you want the deferral kept until F3-READINESS, drop Step 6 and the constant stays (it is then the one allowed clock, renamed, not a ceiling).

Q3. **Scope is wider than the job's five files and the 3 h.** The job lists `startupPacing.js`, `veilSettle.js`, `renderer.js`, `loadingPresenter.js`, `pipelineAutoFlushPolicy.js`. Also required: `src/main.js` (9 budget call sites), `src/render/pipelineReadiness.js` (the budget owner, 15 sites), `src/ui/screens/crucibleDraft.js:54,176`, `src/ui/veilPreroll.js` (only if you answer Q5 "delete"), `src/render/titleDwellRunner.js` (no edit expected, read-only). Tests: 19 test files pin the deleted names (about 100 hits), plus 3 scripts. I granted those files in section 5. If another lane holds `renderer.js` or `main.js`, take only the hunks named here.

Q4. **ADMISSION_DRAIN_CAP_MS (3000) and SWARM_ADMISSION_DRAIN_CAP_MS (500) (loadingPresenter.js:98-99) also release with soft admissions pending** ("whatever is still pending then links after the lift", loadingPresenter.js:159). That is the same half-loaded release. Default: KEPT in this job, because the soft count is dominated by the parts-library upgrade queue that I18/F3-READINESS rebuilds (the queue crawls 22 to 18 in a minute, INVARIANTS line 148); removing the cap before that lands would hold the veil on a queue that cannot finish. They stay as tuning of the soft quiet window, named in the table with fate KEEP-F3. Say if you want them deleted now; it is a one-line change in `createRevealAdmission` (hard gates then become "all pending").

Q5. **PREROLL_CAP_MS 2500 (veilPreroll.js:14)** lifts the veil with jittery frames. Not a readiness release (the world is fully loaded), so default KEEP; a veil that waits forever for smooth frames on a slow GPU would be a hang.

Q6. The intent says `renderer.js:1306-1320` for OPENING_PICTURE_HOLD_FAILSAFE_MS; on HEAD the constant is at **renderer.js:1433**, its comment at 1306-1311, uses at 37335, 37637, 37879. "Drain escalation" (the intent's phrase) I read as `veilSettle.drainStep` (veilSettle.js:46-60) plus `VEIL_DRAIN_CAP_MS`; `OPENING_PUBLICATION_RESUME_ESCALATE_MS` (partsLibrary.js:7624) is a 2 s queue-priority bump, not a ceiling, and is out of scope.

## 1. What the player gets (plain words)

A launch finishes when its work finishes, never when a timer says stop. On a slow phone or a contended laptop the loading screen stays up (needle moving, stage words changing) until the ship and the room are ready, then lifts onto a picture that does not hitch; today the same machine lifts at 15-25 s with leftover compiles landing in the first seconds of flight. A launch that truly cannot finish (a crashed worker, a lost GPU, no progress for 90 s of watched time) shows the one existing "Startup could not finish" screen with Retry and Back to menu, never a half-built room. Fast machines see no change: every gate already settles the moment its work completes.

## 2. What exists today (HEAD, verified with git grep -n; `git diff HEAD` on the owned files is clean)

Two families of timer. **Closed** = refuses the launch (error screen). **Open** = stops waiting and lets half-loaded state into flight. Open ones are what R27 forbids; closed ones are replaced by Q1.

### 2.1 The veil lift itself (src/ui/loadingPresenter.js)

- `FIRST_DRAW_REVEAL_CAP_MS = 20000` (:94). Armed at :1083 (`revealCapTimer`), fires `onRevealCap` (:1073-1081) which sets `capped = true`. The lift test at :1120 is `firstDrawReady && (capped || (sceneReady && preroll.settled(now)))`: **when capped the lift skips `admissionsSettled()`, which includes the hard gates (:160-163).** So the 20 s cap defeats the hall gate c147d9fb743 added. OPEN. Also :1137 `finishMs = ... capped ? REVEAL_FINISH_MS`.
- Second use at :981 (`reviewOpeningArmory`: `deadline = now() + FIRST_DRAW_REVEAL_CAP_MS`, gives up at :996 and resolves false). OPEN for the armory mount.
- The 20500 ms `revealDeadlineTimer` (:1084-1097): `poll('deadline')` if the first draw exists (OPEN: lifts with gates pending), else `continueAdmission.fail()` or emits `game:startFailed FIRST_VISIBLE_FRAME_TIMEOUT` (CLOSED).
- `FIRST_DRAW_STAGE_LABEL_MS = 3000` (:95, used :1066): a label change only. KEEP.
- `ADMISSION_DRAIN_CAP_MS` / `SWARM_ADMISSION_DRAIN_CAP_MS` (:98-99): see Q4. KEEP-F3.
- `createRevealAdmission` (:127-185): `readHardPending` (:137, :160-163) is the hall gate's door; comment at :135-136 says "only the 20 s first-draw ceiling bounds it".
- The error screen: `showStartupFailure` (:1196-1253), Retry emits `game:retryStart` (:1224), listener `bus.on('game:startFailed')` (:1315); `save:error` route (:1331-1343); retry handled by `src/core/gameStartRecovery.js:18-19`; emitters: `src/main.js:1590` (the one `failStart` path every `GameStartReadinessError` ends in: main.js:1016, 1053, 1193, 1331, 1367, 1394, 1428, 1565), `loadingPresenter.js:1092`, `:1343`. This IS the one error screen; this job adds no new screen.

### 2.2 The readiness gates

- `src/render/startupPacing.js` (92 lines): `startupBudgetScale` (2 desktop, 4 touch, 6 handset or `?dev=screen:`), `openingGateBudgetMs` (base 20000 times scale), `authoredVisualBudgetMs` (180000, 540000 on handsets), `authoredAdmissionDeadlineMs` (120000/240000/480000; **no caller outside the file**), `flightStockReserveBudgetMs` (180000/300000/540000), `__setStartupBudgetScaleForTests`.
- `src/render/veilSettle.js` (111 lines): synthetic pending unit after first picture until 3 idle periods and 1200 ms (`VEIL_SETTLE_MIN_MS`), capped at `VEIL_SETTLE_CAP_MS 2600` (OPEN); also **drains never-drawn programs one per frame** (`drainStep`, :46-60, cap `VEIL_DRAIN_CAP_MS 4000` OPEN, gap `VEIL_DRAIN_GAP_MS 8`) so their driver link is paid behind the veil (oc1v7); and publishes `render.veilSettleTerm` (:88) which `createRevealAdmission.evaluate` subtracts (loadingPresenter.js:149-150) to decide the resident lift. Callers: renderer.js:40 (import), :15403-15418 (`pendingPipelineAdmissions = pipelineAdmissions.pendingCount + veilSettlePending()`), loadingPresenter.js:1054 (`settleTerm`), scripts/soak-runloop.mjs:427, scripts/one-world-clock-inventory.mjs:31. **Not only timers: deleting it must move the program drain and the idle-GC wait to the owner (Step 4) or R27 breaks.**
- `src/render/pipelineReadiness.js`: `DEFAULT_OPENING_BUDGET_MS = openingGateBudgetMs(20000)` (:15); `onTimer` closed failure "The first world picture could not be presented" after `activeElapsedMs >= timeoutMs` (:322-326); `openingPresentBudgetMs` 360000 Swarm / 120000 other (:355-359) (CLOSED, and OPEN where a phase "stops waiting"); `waitForOpeningFirstPictureWithSingleOwnerRetry` total budget (:688-720); `settleWhileProgressing` sliding window with `extensionCapMs` hard deadline (:862-895) and `createProgressDeadline` (:903) (CLOSED; the progress mark idea is reused by Q1); `LINK_RUN_TAIL_TIMEOUT_MS 50000` (:1137, :1300, OPEN: "tailTimeout" result lets the caller go on); `REQUIRED_PACKAGE_SETTLE_TIMEOUT_MS 45000` (:2185-2200, OPEN); `waitForOpeningGpuResources` settle tail `budgetMs: DEFAULT_OPENING_BUDGET_MS` (:2300) and `settleWithin(preparePromise, timeoutMs)` (:2326); the present phase `settleWithin(presentCook, presentBudgetMs)` (:2408-2413) whose comment calls itself "a wedged cook still fails open"; on timeout "the cook keeps running into flight" (OPEN); other `settleWithin(..., timeoutMs)` sites :1836-1970. `waitForCurrentRenderPipelines(state, timeoutMs)` :1830.
- `registerHardAdmissionGate` (:1637-1660, from c147d9fb743): **three releases that half-load the veil**: `GATE_SAFETY_MS = 25000` timer (:1643, :1651, OPEN), `Promise.resolve(promise).then(release, release)` (:1655; a rejected gate lifts the veil, OPEN), and the gate body `_admitFoundryHallForFlight` (renderer.js:28489-28515) swallows each chunk's compile error in `catch (_) {}` (OPEN; it also returns early with `null` when the renderer or `compileScenePipelinesForRenderTarget` is missing). Registered at renderer.js:35022 and by the title hand-over at main.js:565-571 (`registerHardAdmissionGate('title:...', ...)`; same three releases).
- `src/main.js`: `INITIAL_AUTHORED_VISUAL_TIMEOUT_MS = authoredVisualBudgetMs(180000)` (:84), `AUTHORED_VISUAL_RETRY_TIMEOUT_MS = openingGateBudgetMs(30000)` (:89), physics prep races (:1135-1145 reject at the budget; :1312-1325 resolves false, then throws `PHYSICS_BACKEND_UNAVAILABLE` :1331), `waitForRequiredOpeningPicture` (:1183-1190), locale race (:1360, throws `LOCALE_UNAVAILABLE`). All CLOSED. Comment :880 ("fail-closed startup budgets").
- `src/ui/screens/crucibleDraft.js:176`: `setTimeout(resolve, flightStockReserveBudgetMs(180000))` racing the opening armory's stock wait (OPEN: resolves and lets the armory open on an unready stock).
- renderer.js `openingGateBudgetMs`/`flightStockReserveBudgetMs` sites: :15653 (mobile exact picture, `timeoutMs`), :15765 (actor admission `createProgressDeadline`), :15903, :16562 (`PREPARE_BUDGET_MS = survivalRunHoldsArena ? openingGateBudgetMs(60000) : 20000`, comment :16561 "a fail-open ceiling"; the 60 s ceiling), :17816, :18057 (`Math.max(30000, remainingMs())` for Swarm), :18961, :28072 (`warmDeadline`, adventure deferred stock), :28126 (`_foundryBetweenRoundStockBudgetMs`, min(scaled 15000, 90000)), :28576 (`deadline = reserveStarted + flightStockReserveBudgetMs()`; `active()` goes false at the deadline so the reserve ends early, OPEN), :36292 (`prepareOpeningFirstPicture(timeoutMs = openingGateBudgetMs())`).
- Opening-picture failsafes in the frame path: `OPENING_PICTURE_HOLD_FAILSAFE_MS = 15000` (:1433); uses: :37335 (after 15 s releases the mesh defer and resumes admissions: OPEN), :37637 (the admission-pending pre-submit gate refuses the first draw for at most 15 s then falls through: OPEN), :37879 (same for the missing-resource set, then `console.error('... failed open after failsafe')` :37884: OPEN). `OPENING_ADMISSION_HANDLE_KEYS` comment :1306-1311 says "bounded by OPENING_PICTURE_HOLD_FAILSAFE_MS". `FIRST_PLAYABLE_PAINT_REARM_MS = 2000` (:1436): re-arms a lost paint task, releases nothing. KEEP.
- First-flight clocks (Q2): `FIRST_FLIGHT_PIPELINE_HOLD_S = 20` (pipelineAutoFlushPolicy.js:15, default of `holdSeconds` :37, clause `simTime < holdSeconds` :52); `FIRST_FLIGHT_DEFERRED_HOLD_SECONDS` alias (renderer.js:40394; uses :23964, :40407-40409, :40522); hard-coded `+ 20` at renderer.js:40552 (`firstFlightResidencyHoldUntil`); renderer.js:708 import; `shouldDeferPipelineAutoFlush` caller :13570 ("the veil is not a license to spend the first-control window..." comment :13566-13569).
- Out of scope (in-play draw guards, owned by F3-READINESS per INVARIANTS I18, which deletes per-draw readiness): residencyManager.js fail-open deadlines (:45, :50, :623, :780, :1365, :1433), partsLibrary.js:5007 and :11655, `unreadyDrawGuard`. Listed so nobody thinks they were missed.
- The Foundry hall gate and title hand-over (c147d9fb743) and the title dwell runner (b6e956d31ef..5152b3aa0f3) are correct as designed; this job keeps them and removes only their releases.

## 3. The design call (lead + Neon; not reopened)

Delete the fail-closed ceilings, `startupPacing`, the opening-picture failsafe, the first-flight 20 s, drain escalation and `veilSettle`. The readiness owner lifts the veil when the work is complete. A load that cannot finish raises one error screen with Retry; it never releases half-loaded state. The hall gate stays; the 20 s cap that overrides it dies.

How it lands, in this repo's terms:

1. **One owner for completion.** `src/render/pipelineReadiness.js` gains `createVeilReadiness(render)`: it answers `veilReady()` = first draw submitted AND soft admissions settled (existing quiet window logic) AND `pendingHardAdmissionGates() === 0` AND unused-program drain empty AND idle periods done. `loadingPresenter.poll` asks it; there is no `capped` variable. The presenter keeps the preroll smoothness rule and the lift animation.
2. **Hard gates fail loud, never open.** `registerHardAdmissionGate` loses the 25 s timer; a rejected promise or a gate that reports an incomplete result becomes `bus`-free failure state `render.hardGateFailure = { name, error }` that the presenter polls and turns into `game:startFailed { code: 'GATE_FAILED', stage: name }`. `_admitFoundryHallForFlight` stops swallowing: a chunk compile error rethrows (after disposing the scratch target); a missing renderer or compile function returns a rejected promise, not `null`.
3. **Waits settle or fail by event.** Every `settleWithin(p, budget)` / `bounded(p, budget)` / `raceDeadline` on the startup path becomes `waitUntilSettled(p, { stage })`: resolves on settlement, rejects with the promise's own error, and is observed by `loadStallWatch` (Q1). A phase that today "stops waiting and lets the cook run into flight" now keeps waiting.
4. **One liveness detector** (`loadStallWatch`, Q1) replaces ~25 wall budgets and the progress-deadline family.
5. **Error screen: unchanged and singular.** Reuse `game:startFailed`; the new codes are `LOADING_STALLED`, `GATE_FAILED`. Both land in `startupFailureCopy` (loadingPresenter.js:1170-1185) with plain-words headline "Startup could not finish" already used by `showStartupFailure`. No new screen, no new buttons.

R27 check: nothing here defers work into play; the veil may get longer on slow hardware, which R27 accepts. The opening-picture refusal (:37637, :37879) becomes unbounded refusal of the first draw while the veil is up, ended by completion or by the stall watch.

## 4. Fate of every timer, cap and failsafe

| Name | File:line (HEAD) | Class | Fate |
|---|---|---|---|
| FIRST_DRAW_REVEAL_CAP_MS 20000, `revealCapTimer`, `capped` | loadingPresenter.js:94, 1073-1083, 1120, 1137 | open | DELETE; lift needs `veilReady()` |
| armory-mount deadline `now()+FIRST_DRAW_REVEAL_CAP_MS` | loadingPresenter.js:981, 996 | open | DELETE the deadline; the mount ends by `openingArmoryPresented()`, flight-mode exit, or the stall watch (the 50 ms re-check stays, it is polling) |
| 20500 ms `revealDeadlineTimer` (first-draw part) | loadingPresenter.js:1084-1097 | open+closed | DELETE; first-draw absence is covered by the stall watch (the visible-time no-progress rule) |
| FIRST_DRAW_STAGE_LABEL_MS 3000 | :95, :1066 | label | KEEP |
| ADMISSION_DRAIN_CAP_MS 3000 / SWARM 500 | :98-99, 159 | open | KEEP-F3 (Q4) |
| PREROLL_CAP_MS 2500 | veilPreroll.js:14 | smoothness | KEEP (Q5) |
| REVEAL_FINISH_MS 200, PCT_STALL_MS 1500, ADMISSION_QUIET_MS 400 | :96-97, 100 | animation/quiet window | KEEP |
| GATE_SAFETY_MS 25000 | pipelineReadiness.js:1643 | open | DELETE |
| gate `then(release, release)` | pipelineReadiness.js:1655 | open | CHANGE: resolve releases, reject records `hardGateFailure` |
| `_admitFoundryHallForFlight` `catch (_) {}` | renderer.js:28509-28510 | open | CHANGE: rethrow |
| startupPacing.js (all five exports + scale) | whole file | closed+open | DELETE FILE |
| `DEFAULT_OPENING_BUDGET_MS` | pipelineReadiness.js:15 | closed | DELETE (default arg removed) |
| `onTimer` first-picture timeout | pipelineReadiness.js:314-332 | closed | DELETE (keep `canCount` rule; it moves into the stall watch) |
| `openingPresentBudgetMs` 360000/120000 | pipelineReadiness.js:355-359 and callers :475, :523, :688-720, :2408 | closed+open | DELETE |
| `settleWhileProgressing`, `createProgressDeadline` | :862-935 | closed | DELETE (replaced by stall watch; `renderWorkProgressMark` stays, it is the progress source) |
| LINK_RUN_TAIL_TIMEOUT_MS 50000 | :1137, 1300 | open | DELETE; the tail wait stays on the owner promise |
| REQUIRED_PACKAGE_SETTLE_TIMEOUT_MS 45000 | :2185-2200 | open | DELETE |
| other `settleWithin(x, timeoutMs)` | :1836-1970, 2326 | open | `waitUntilSettled` |
| `INITIAL_AUTHORED_VISUAL_TIMEOUT_MS` 180000 / `AUTHORED_VISUAL_RETRY_TIMEOUT_MS` | main.js:84, 89, 1183-1190 | closed | DELETE; waits become `waitUntilSettled` |
| physics prep timeouts | main.js:1135-1145, 1312-1325 | closed | DELETE the race; an explicit init failure still throws `PHYSICS_BACKEND_UNAVAILABLE` |
| locale race | main.js:1360 | closed | DELETE the race; a rejected load still throws `LOCALE_UNAVAILABLE` |
| crucibleDraft stock race | crucibleDraft.js:176 | open | DELETE the timer; await the stock promise |
| `PREPARE_BUDGET_MS` 60000/20000 and `remainingMs()` | renderer.js:16562-16563, 17816, 18057 | open | DELETE; steps await their own promise |
| first-picture `timeoutMs` args | renderer.js:15653, 15903, 18961, 36292 | closed | DELETE the parameter |
| `actorBudget` progress deadline | renderer.js:15765 | closed | DELETE (stall watch) |
| `warmDeadline`, `reserve deadline`, `_foundryBetweenRoundStockBudgetMs` | renderer.js:28072, 28576, 28126 | open | DELETE; `active()` keeps only staleness and mode checks |
| OPENING_PICTURE_HOLD_FAILSAFE_MS 15000 | renderer.js:1433, 37335, 37637, 37879 (+ comment 1306-1311, console.error 37884, `_openingPictureHoldSinceMs`, `_openingAdmissionHoldSinceMs`, `_openingMissingHoldSinceMs`, `_openingMissingHoldFailOpen`) | open | DELETE with all four state fields |
| FIRST_PLAYABLE_PAINT_REARM_MS 2000 | renderer.js:1436 | re-arm | KEEP |
| veilSettle min/cap/idle/drain (`VEIL_*`) | veilSettle.js | open | DELETE FILE; drain + idle move per Step 4 |
| FIRST_FLIGHT_PIPELINE_HOLD_S / FIRST_FLIGHT_DEFERRED_HOLD_SECONDS / `+ 20` | see 2.2 | in-play deferral | Step 6 (Q2) |
| SECTOR_ARRIVAL_PUBLISH_HOLD_SECONDS 1.5 | renderer.js:~40399 | in-flight jump | KEEP (arrival, not startup) |
| OPENING_PUBLICATION_RESUME_ESCALATE_MS 2000 | partsLibrary.js:7624 | priority bump | KEEP, out of scope |

## 5. Files owned, and files NOT to touch

Owned (edit): `index.html` (only the modulepreload lines, via `node scripts/sync-modulepreload.mjs`), `design/program/engine/inventory.json` (rows for the two deleted files), `src/render/startupPacing.js` (delete), `src/render/veilSettle.js` (delete), `src/render/pipelineAutoFlushPolicy.js`, `src/render/pipelineReadiness.js`, `src/render/renderer.js` (only the lines in section 4), `src/ui/loadingPresenter.js`, `src/main.js` (only the lines in section 4), `src/ui/screens/crucibleDraft.js` (:54, :176 only), the tests and scripts in section 7.
Do NOT touch: anything under `src/core`, `src/systems`, `src/sim`, `src/ai`, `src/combat` (movesSim false; `src/core/newGameStartTransition.js` and `gameStartRecovery.js` keep their current contracts); `src/render/titleDwellRunner.js`, `titleDwellLanes.js`; `residencyManager.js`, `partsLibrary.js`, `unreadyDrawGuard` (F3-READINESS); `src/ui/veilPreroll.js` (Q5); the hall gate's design.

Section 8 grep additions: add `index.html` and `design/program/engine` to the paths, and these names: `settleWhileProgressing|createProgressDeadline|LINK_RUN_TAIL_TIMEOUT_MS|REQUIRED_PACKAGE_SETTLE_TIMEOUT_MS|openingPresentBudgetMs|DEFAULT_OPENING_BUDGET_MS|FIRST_VISIBLE_FRAME_TIMEOUT|_openingMissingHoldFailOpen|_opening\w*HoldSinceMs`. The "19 files, about 100 hits" count is not reproducible; use this grep as the list.

## 6. Steps (each lands alone; the game works after each; a hang always has an exit)

**Step 1 (error route first).** (a) `startupFailureCopy` accepts `LOADING_STALLED` and `GATE_FAILED` (already generic; add tests). (b) Add `loadStallWatch` in pipelineReadiness.js (progress source = `renderWorkProgressMark` PLUS cook-step/ledger counters (`progressMark` :823), physics/worker progress and bytes fetched, because `renderWorkProgressMark` is GPU-only and constant 0 before a renderer exists; pre-GPU waits (physics prep, locale, authored-visual load) are armed only through those counters, otherwise they fail only on a rejected promise; the `crucibleDraft` stock wait is in the armed set): started by the launch routes (main.js new-game and Continue entry, the same places that today arm the budgets), stopped on lift, failure or exit; each tick reads `renderWorkProgressMark(render)` plus a hard-gate/queue count; counts only visible foreground time; on `LOAD_STALL_MS` without change emits `game:startFailed`. Land it WITH the ceilings still present (it only adds an exit). Game works: unchanged on every path that works today.

**Step 2 (hard gates stop opening).** Delete `GATE_SAFETY_MS`; record rejection in `render.hardGateFailure`; presenter polls it in `poll` and emits `GATE_FAILED`; `_admitFoundryHallForFlight` rethrows; the title hand-over sink (main.js:565-571) keeps registering gates with unchanged `setTitleHandOverSink` / `registerHardAdmissionGate` signatures. DECIDED: title items are best-effort warm work, so a rejected `title:*` item still RELEASES its gate and records `render.hardGateFailure` as telemetry only (dwell runner contract: hand-over never blocks Play, titleDwellRunner.js:211-212). Only `foundry-hall` fails the launch. `_admitFoundryHallForFlight`: a chunk whose program fails to compile stays best-effort (driver result, keep the per-chunk `catch`); rethrow only on context loss or a real owner exception, and the early `return null` (:28489, renderer or compile function missing) becomes an explicit rejection. `hardGates` entries are keyed to `admissionRunGeneration` and cleared in `cancelRevealWait` / launch start (replaces what `GATE_SAFETY_MS` did across abandoned launches); `render.hardGateFailure` lives on `render` and is cleared on Retry. Keep `clearHardAdmissionGatesForTests`, `hardAdmissionGateNames`, `pendingHardAdmissionGates` exported.

**Step 3 (the veil lifts on completion).** Add `createVeilReadiness` and move `loadingPresenter.poll` to it; delete `FIRST_DRAW_REVEAL_CAP_MS`, `revealCapTimer`, `capped`, the 20500 timer's lift branch, the armory deadline (:981). `createRevealAdmission` keeps the soft drain caps (Q4) but hard gates no longer have any bound. Rewrite `test/title-veil-handover-gate.test.mjs:57`.

**Step 4 (veilSettle).** Move into `createVeilReadiness`: (i) the idle-period wait (3 idle callbacks of 16 ms, 1200 ms floor, resident lift skips the floor) with a NON-WALL exit: done when 3 consecutive idle periods are seen OR after K=120 presented frames behind the veil (a frame count, not a clock; veilSettle.js:68-69 resets the streak on a timed-out callback, so a saturated main thread may never idle); (ii) the unused-program drain (`renderer.userData.spacefaceUnusedPrograms.drain(1)` one per frame) done at `pool.size === 0`, with a progress rule: if `drain(1)` leaves the pool size unchanged for 30 consecutive drain steps (context lost, program disposed) the drain ends and records `render.veilDrain.stuck` (not a launch failure); (iii) keep `render.veilSettleTerm`'s role by publishing `render.veilSettleOpen` boolean; `createRevealAdmission.evaluate` subtracts it as before. Delete `veilSettle.js`, renderer.js:40, :15403-15418 (pendingPipelineAdmissions returns `pipelineAdmissions.pendingCount` plus the readiness term), `scripts/soak-runloop.mjs:427` field `veilSettle`, `scripts/one-world-clock-inventory.mjs:31`.

**Step 5 (delete the budgets).** Also run `node scripts/sync-modulepreload.mjs` (index.html:1347 preloads startupPacing.js; `check:contracts` and `check:html-preload-targets` fail otherwise) and drop the inventory.json rows (:1055, :8200, :8268). Convert every startup wait in the section-4 table to `waitUntilSettled`; delete `startupPacing.js`; remove its imports (main.js:69, renderer.js:700, pipelineReadiness.js:9, crucibleDraft.js:54); delete the `OPENING_PICTURE_HOLD_FAILSAFE_MS` machinery (the refusals at :37637 and :37879 now refuse until the pending count is 0 or the load fails; the 4 `_opening*Hold*` fields go). Convert in this order, running the safe-test batch after each file: pipelineReadiness.js, main.js, crucibleDraft.js, renderer.js.

**Step 6 (DROPPED from this job; moved to F3-READINESS, see Review folded).** Original text kept for that lane: (a) `registerHardAdmissionGate('post-opening-pipelines', ...)` around the `preparePostOpeningPipelines` run the loading path already awaits (renderer.js:22070-22125); (b) `shouldDeferPipelineAutoFlush` drops the `simTime < holdSeconds` clause and `holdSeconds`; (c) `FIRST_FLIGHT_DEFERRED_HOLD_SECONDS`, `firstFlightDeferredReleaseSimTime`'s default and the `+ 20` at renderer.js:40552 become one event: the first flight frame after `flightVeilHoldsSim` goes false calls `resumeDeferredPipelineAdmissions({ force: true })` once (`shouldReleaseFirstFlightDeferredHold`, :40427-40434); `armSectorArrivalPublishRelease` uses only the 1.5 s arrival hold; (d) delete `FIRST_FLIGHT_PIPELINE_HOLD_S`.

## 7. Tests: pinned tests to rewrite and tests to add

Also pinned and unlisted: `test/pipeline-deadline-cleanup.test.mjs:57,64` (`tailTimeout`, 50000), `test/startup-loading-presentation.test.mjs:471-480` (2900/200/16800/800 ms ticks, `firstPlayableFrameAt = 21_000`), `test/title-continue-failure.test.mjs:204`, `test/title-veil-handover-gate.test.mjs:44-49` (rejected gate releases: now only the hall gate fails the launch, title items still release), `:89`, `:91-92` (source regexes), `test/live-sector-cook-owner-runtime.test.mjs:24`.

Pin the old rules (rewrite with the new rule in the message; names below were found with `git grep -c` on HEAD):
- `test/veil-settle.test.mjs` (22 hits): delete the file; its drain/idle cases move to the new `test/veil-readiness.test.mjs`.
- `test/veil-preroll.test.mjs` (5), `test/shader-link-reporter.test.mjs` (3): drop `createVeilSettle`, use `createVeilReadiness` with the same fake host.
- `test/title-veil-handover-gate.test.mjs` (:9, :57 `FIRST_DRAW_REVEAL_CAP_MS >= 20000`): the gate holds with no bound; add a case that a rejected gate yields `GATE_FAILED` and that nothing lifts at 30 s fake time.
- `test/startup-loading-presentation.test.mjs` (:876 asserts `FIRST_VISIBLE_FRAME_TIMEOUT`): rewrite to the stall error code.
- `test/load-finalizer-bounded-waits.test.mjs` (6), `test/worker-continue-finalizer.test.mjs` (1), `test/fixtures/production-continue-finalizer.mjs` (2), `test/mobile-startup-interruption.test.mjs`, `test/mobile-startup-error-propagation.test.mjs`: these pin the closed budgets; rewrite "bounded wait" to "fails on a rejected owner promise and on the stall watch".
- `test/first-picture-slow-gl-budget.test.mjs` (9), `test/actor-admission-slow-gl-budget.test.mjs` (9): they pin the sliding deadline; delete and replace with stall-watch cases.
- `test/opening-loading-admission.test.mjs` (7), `test/opening-loading-entry-lifetime.test.mjs` (2), `test/opening-cook-ledger.test.mjs` (2), `test/opening-final-composition-window.test.mjs` (2), `test/live-sector-cook-owner-runtime.test.mjs` (5; also :933 `FIRST_FLIGHT_DEFERRED_HOLD_SECONDS: 20`), `test/popin-4-flight-stock-invariants.test.mjs` (13), `test/admission-slice-budget.test.mjs` (3), `test/next-wave-nxb-060.test.mjs` (3), `test/lspr-assign-race.test.mjs` (1): remove `__setStartupBudgetScaleForTests`/budget imports; keep what each proves.
- Step 6 (F3-READINESS, not this job): `test/pipeline-auto-flush-policy.test.mjs` (:6, :36), `test/sector-arrival-publish-release.test.mjs` (9; :56 asserts the alias equals the constant), plus read-only check that `first-flight-gpu-hold.test.mjs`, `decode-runway-residency.test.mjs`, `opening-mesh-defer.test.mjs`, `player-truth-fresh-target-chain.test.mjs` set `firstFlightResidencyHoldUntil: 20` as a fixture value (leave, it is just a number).
- Scripts: `scripts/check-boot-flow.mjs`, `scripts/soak-runloop.mjs:427`, `scripts/one-world-clock-inventory.mjs:31, :66` (remove the two inventory rows).

Add: `test/load-stall-watch.test.mjs` (progress mark moving keeps it quiet for 10x `LOAD_STALL_MS` of fake time; hidden time does not count; stall emits one `game:startFailed LOADING_STALLED`); `test/veil-readiness.test.mjs` (lifts only when drain and idle done; resident lift; never lifts with a pending hard gate however long); `test/hard-gate-failure.test.mjs` (reject leads to `GATE_FAILED`, resolve leads to lift, no timer remains: assert `GATE_SAFETY_MS` is not exported); a source pin that `startupPacing.js`, `veilSettle.js` and the string `OPENING_PICTURE_HOLD_FAILSAFE_MS` are gone.

## 8. Checks (builder runs only these; no boots, no browsers, no captures)

- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with at most 8 test files per call, using the files named in section 7 in batches.
- `node --check` on every edited src file.
- `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- `git grep -n -E "startupPacing|openingGateBudgetMs|authoredVisualBudgetMs|flightStockReserveBudgetMs|veilSettle|createVeilSettle|FIRST_DRAW_REVEAL_CAP_MS|OPENING_PICTURE_HOLD_FAILSAFE_MS|GATE_SAFETY_MS|FIRST_FLIGHT_PIPELINE_HOLD_S" -- src test scripts` prints nothing (Step 6 not landed: the last name excepted).
The lead boots once after the batch lands (a first Swarm start, a first Adventure start, and one phone-size run for the error screen by forcing a stalled gate).

## 9. Traps

- **The 20 s cap currently bypasses the hall gate** (:1120). Removing it without Step 2 makes a failed hall compile hang the veil; land order matters (Step 1 then 2 then 3).
- **veilSettle drains programs.** Deleting the file without Step 4(ii) puts first-use links back into the first seconds of flight (oc1v7).
- `veilSettleTerm` feeds the resident-lift decision; a wrong sign there makes every Again wait the full pending count.
- The pre-submit refusals (renderer.js:37637, :37879) return `false` each frame and re-capture; unbounded now, so a stale receipt row (comment :37868-37873 "a missing-set entry whose owner churned out of the plan") will refuse forever. Before deleting the failsafe, make the gate re-derive its missing set each frame from the live plan (read :37840-37870) or fail the load with the missing keys in the error message; do not silently re-add a timer.
- The Intel TDR note (renderer.js:40541, "the 15s opening-hold failsafe dumps them in one Intel TDR") is the reason `deferAutoFlush` exists; Step 6(b) must keep the `mode === 'loading'` and `!firstPlayableFrameAt` clauses.
- Continue: `continueAdmission.fail` (main.js:1565) and `currentContinueAdmission()` (loadingPresenter.js:1071-1079) are the Continue error path; the stall watch must call the same `fail`, not emit a second event. Step 3 moves `onRevealCap`'s Continue `fail()` (loadingPresenter.js:1074-1079) onto the watch; test: a Continue launch with no first draw ends in exactly one `game:startFailed`.
- Replacement for the :37879 refusal (Step 5, mandatory): re-derive the missing set from the live plan every frame (read :37840-37870) so a churned-out owner's row cannot refuse forever; on stall the watch error carries `missingProgramKeys` and the other missing-set fields the deleted `console.error` (:37884) used to print.
- `renderer.js:9992` and `:24336` also write `_openingPictureHoldSinceMs`; delete those too. Also update `scripts/probe-flight-visual.mjs:362` (`_openingMissingHoldFailOpen`).

## 10. Done means

- The git-grep in section 8 (with additions) prints nothing, except the first-flight names; `startupPacing.js` and `veilSettle.js` do not exist; net deletion at least 450 lines (startupPacing 92 + veilSettle 111 + budget plumbing), no new module besides `loadStallWatch` and `createVeilReadiness` inside pipelineReadiness.js.
- Exactly one new wall constant: `LOAD_STALL_MS = 90000` of watched visible time with no progress. KEEP rows stay: `ADMISSION_DRAIN_CAP_MS` and `SWARM_ADMISSION_DRAIN_CAP_MS` still release with SOFT admissions pending (the R27 half-loaded release remains for soft admissions until F3-READINESS), and `PREROLL_CAP_MS` stays. The first-flight 20 s clocks (`FIRST_FLIGHT_PIPELINE_HOLD_S` etc.) also stay and move to F3-READINESS.
- All edited tests pass in the safe-test batches; `check:sim` prints the golden hash above; `node --check` clean.
- In a fake-time test: a hard gate pending 10 minutes keeps the veil up; a rejected gate shows the error screen once; a stalled load shows it once; a normal load lifts at the same moment as before.
- Report: what a player now gets, what you ran and saw, and anything still wrong (list any section-4 row you changed from the table and why).

## Review folded

Verified against HEAD; all 14 points held, none refused.
1. Folded: `index.html:1347` preloads startupPacing.js (confirmed); index.html and inventory.json owned, sync-modulepreload in Step 5.
2. Folded: idle wait exits on a presented-frame count (K=120); drain gets a no-progress rule (veilSettle.js:68-69 streak reset confirmed).
3. Folded: stall mark includes cook/ledger/worker/bytes counters; pre-GPU waits fail only on rejection or those counters.
4. Folded: title hand-over items release on rejection (telemetry only); only foundry-hall fails the launch (titleDwellRunner.js:211-212 confirmed).
5. Folded: per-chunk compile failure stays best-effort; rethrow only on context loss or owner exception; early `null` becomes a rejection.
6. Folded: missing-set re-derivation and error fields written into Traps and Step 5.
7. Folded: extra pinned tests, the `_openingPictureHoldSinceMs` sites 9992/24336 and the probe script listed.
8. Folded: Done-means states the soft-admission caps and PREROLL stay.
9. Folded: Continue `fail()` moves onto the watch with a one-event test.
10. Folded: gates keyed to run generation and cleared on cancel; `hardGateFailure` cleared on Retry.
11. Folded: Step 6 and its two test edits dropped from this job and moved to F3-READINESS; Q2 is moot (the constants stay).
12. Folded: signatures and the three exports stay stable (w2-title-dwell-1 is active on the dwell runner).
13. Folded: grep additions for the second family of names.
14. Folded: crucibleDraft stock wait is in the stall watch's armed set.
