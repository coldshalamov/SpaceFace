# BUILD BRIEF: engine.del-probe-scaffolding — delete the fault injectors and probe hooks inside the shipping sim worker, lane and service

Lane SIM. Stage 1. First hour true. Priority: none on the record (treat as normal). About 3 hours. movesSim false. dependsOn engine.del-dead-modules (landed, merge e3c2317ba4c). Serves INVARIANTS I34 (no dead switch survives) and AGENTS.md "delete the replaced code and move every caller in the same change".
Runs on a cloud lane branch. Five steps (A to E), each lands on its own with the game working after each. Builder boots nothing.

## QUESTIONS FOR THE LEAD (build proceeds on the stated default; none block)

Q1. EVIDENCE AGAINST THE INTENT, reference input tape. The intent deletes `src/runtime/referenceInputTape.js`, `captureReferenceTapeComparison` and bench-sim-fight's TAPE option as dead because "no src setter ever sets msg.referenceInputTape". True for the player path, false for the tooling that measures speed. The tape is the pinned fixture of the measurement chain:
- `scripts/perf-crowd.mjs:32,96,175` runs `bench-sim-fight.mjs --reference-tape=design/program/vm-fixtures/reference-round12-seed73311-600.json` (sim arm) and `probe-adaptive-combat-pace.mjs --tape=` (full arm), and fails if the tape's sha256 changes (:86-88, :102).
- `scripts/run-vm-lane.mjs:12-13,106,141,232` pins the same tape and digest for the T4 VM rounds (`test/vm-lane-runner.test.mjs:149` reads the probe's source).
- `scripts/probe-smooth-electron.mjs:309,327,1097` (behind `npm run check:smooth`, `package.json:517`), `scripts/probe-owner-baseline.mjs:818,1028,1058` plus its `capture-tape.mjs` generator at :978 (behind `check:backend`, `package.json:122`, and `scripts/fleet/lead/freeze.sh:48-49`) all inject or read `referenceInputTape`. `test/player-truth-environment.test.mjs:87` writes a tape file and `test/reference-input-tape.test.mjs` pins the module.
Deleting it would end the speed scoreboard and the VM lane's fixed input, and force edits (some large) into three probe scripts other people use.
Default (built as written below): the tape stays. Nothing in `referenceInputTape.js`, `captureReferenceTapeComparison`, the tape lines of `laneSimulationService.js` (:2680, :2836-2838, :2943-2960, :3245-3250, :3433) or any of the scripts above is touched, and `scripts/bench-sim-fight.mjs` is not edited at all (so the Adventure builder's edits merge cleanly). If you order the tape deleted, the extra step F is listed at the end with every file; I think it is wrong while perf-crowd and the VM lane stand.
Q2. EVIDENCE AGAINST THE INTENT, perf window. The intent deletes the perf window in `wholeSimBrowserWorker.js`. `localPerf` (:2305-2415, reply field `perfWindow` at :2609) is the authoritative-timing feed read by `scripts/probe-smooth-electron.mjs:569-580,1318` (the `authoritativeTiming` block of `check:smooth`), `probe-owner-baseline.mjs:501`, `probe-frame-cost.mjs:344`, `probe-held-keys.mjs:75`, `probe-held-keys-electron.mjs:89`, `probe-no-freeze-electron.mjs:256,454`, and `simLaneMain.js:491,3031` (`laneBoundedPerfWindow`) carries it to `window.SF.simLaneDiag()`. It injects nothing; it only measures. Default: keep the perf window and `__SF_LANE_FLIGHT_TIMING__`; delete the stall harness, directive marks and pad rows (the injectors). Deleting the window is a follow-up that must first move `check:smooth` onto `__SF_LANE_FLIGHT_TIMING__` (probe-smooth already calls it at :1134).
Q3. WRONG FILE, main-lane-force-provenance. The intent says delete `test/main-lane-force-provenance.test.mjs` "with" `__SF_LANE_FORCE__`. The test is about physics impulse provenance (field forces queued through `queuePhysicsImpulse`, read back by the player-truth impulse observer), not the lane hook: `git grep -n "LANE_FORCE" -- test/main-lane-force-provenance.test.mjs` is empty. It is a member of `check:player-truth` (`package.json:529`). Default: KEEP it untouched. The tests that do use the lane hook are `test/sim-lane-reply-steps.test.mjs:263-290` and `test/sim-no-freeze-lane.test.mjs:80-95` (step D).
Q4. `?simStall=` is not dev-gated. `resolveSimLaneFlags` (`simLaneMain.js:417-431`) reads it on every build, so a shipped page opened with `?simStall=2000` blocks the sim worker for two seconds per tick. This is a live bug fixed by step C, not just tidiness. Default: delete.
Q5. `scripts/probe-runtime-continue-electron.mjs` calls `__SF_LANE_FORCE__?.({ holdRepliesMs })` (:816, :839, :868, :1019, :1031, :1053). The calls are optional-chained, so after step D they do nothing and its hold phases silently measure something else. Cloud lane 1 is building `audio-save.save-continue-nowait` and may use this probe. Default: do not delete it, and edit the six hold calls out only if `git log --oneline -15 -- scripts/probe-runtime-continue-electron.mjs src/save/saveSystem.js` shows that job already landed; otherwise leave the script and say so in the report.

## 1. What the player gets (plain words)

Nothing visible changes. Test switches that could freeze or slow the real game are gone from the shipped worker: a web address ending in `?simStall=...` no longer makes the simulation stall, and the hidden console hooks that held back replies, padded replies and stalled the worker are removed. About 1,700 lines of code that only measurement scripts exercised leave the three biggest runtime files, so later jobs that rewrite them read less. Gameplay, load time and frame time are unchanged.

## 2. What exists today (HEAD cffe1bdd807; every citation checked with `git grep -n`)

Proof method for every row: `git grep -n "<name>" -- src electron workers index.html package.json` finds no caller on the player path (a "caller" means code that runs without a probe, test or console). Scripts and tests are listed separately because they are what dies or gets edited.

**simLaneMain.js** (`src/core/`, clean in git status)
| Piece | Where | Who sets or calls it |
|---|---|---|
| `window.__SF_LANE_FORCE__` (withholdAcksMs, holdRepliesMs, padRows, detailEveryCommand) and its state | :1990-2005 (`laneForce`, `heldReplies`, `heldReplyTimer`, `acksWithheld`, `scheduleHeldReplyRelease`), :2024-2046 (the hook; gated on `__SPACEFACE_DEV__`) | scripts only: probe-browser-combat-packets.mjs:215,299,712,758,823; probe-no-freeze-electron.mjs:343; probe-runtime-continue-electron.mjs (Q5); test/sim-lane-reply-steps.test.mjs:270 |
| held-reply hold in `onChannelMessage` | :2142-2147 | reads `heldReplies` and `laneForce.holdRepliesUntilMs`, both only set by the hook |
| `acksWithheld()` guards | :2683, :4304 (`const withholding = acksWithheld() \|\| leanActive`), :4786 | always false once the hook is gone |
| `heldReplies` in diag; teardown of the timer and queue | :5181; :5376-5389 | test/sim-lane-reply-steps.test.mjs:281,286; scripts/probe-no-freeze-electron.mjs:257 |
| `?simStall=` parse, doc and flag | doc :333-337; parse :414-431; returned in `resolveSimLaneFlags` :437 | nobody sets it but a typed address; `test/frame-truth.test.mjs:86-98` |
| `simStall` to the worker and into the heartbeat | :5121 (`simStallCycle`), :5286 (`simStall:` on init) | worker init :3175 |
| `window.__SF_INJECT_WORKER_STALL__` | :3840-3846 | no caller anywhere (`git grep -n "__SF_INJECT_WORKER_STALL__"` finds only the definition) |
| `directiveMarks:` on init | :5298 (reads `sessionStorage['sf.directiveMarks']`, dev only) | set only by probe-no-freeze-electron.mjs:135 |
KEEP in this file: `__SF_LANE_FLIGHT_TIMING__` (:2008-2023, used by probe-smooth, probe-adaptive-combat-pace, probe-player-build), `__SF_FREEZE_LOG__` (:3838), `laneBoundedPerfWindow` (:491, :3031, Q2), and the `stallMs` / `stallTotalMs` reads at :920-934, :3293-3301, :3490-3504, :4231, :5064 (they feed `frameTruth` through `presentationRunner.js:1955` and read as null once the worker stops reporting a total; `frameTruth.js` and `presentationRunner.js` are not this job's files).
False positives to ignore: `scripts/capture-opening.mjs:1065`, `scripts/check-crucible-route.mjs:703-713`, `scripts/player-truth/checks.mjs:47` use the word `simStall` as a local name.

**wholeSimBrowserWorker.js** (`src/core/`, clean)
| Piece | Where |
|---|---|
| stall state in `localClock` | :1474-1479 (`stallCycle`, `stallIndex`, `oneShotStallMs`, `stallApplications`, `stallTotalMs`) |
| the harness: `stallWaitCell`, `stallBlock`, `runInjectedStall` | :1511-1549 (section header :1511) |
| the call that applies it each tick | :2419-2422 (the comment and `runInjectedStall();`) |
| `detailEveryCommand` A/B flag | :2482 (`localClock.detailEveryCommand === true \|\|`) |
| directive marks | :2495 (`markStart`), :2509-2520 (`traceTurn` and four `markAuthorityPhase` calls), :2531-2536 (the `performance.measure`), :3158 (`localClock.directiveMarks = ...`); the helper `markAuthorityPhase` :2337 has no other caller |
| pad rows | :1617-1618 (`'probePad'` in `LOCAL_DURABLE_KEYS`), :2543-2545 (`reply.probePad`), :471 and :482 and :485 (the key tables name `probePad`, `auxJournalBreaches`, `collectProbe`, `commandsProbe`, `commandProbe`) |
| stall counters in the clock diagnostics | :2604-2605 (`stallApplications`, `stallTotalMs`) |
| init resets | :3174-3179 |
| the two message handlers | :3368-3374 (`laneInjectStall`), :3374-3382 (`laneForce`) |
KEEP: `localPerf` and `perfWindow` (:2305-2415, :2565, :2579, :2609), `laneFlightTiming` (:3359), `flightStepDiagnostics`, `extendedFlightTiming`.

**laneSimulationService.js** (`src/runtime/`, clean; 3835 lines)
| Piece | Where |
|---|---|
| `verifyAuxJournal` and its call | def :1702-1731 (comment :1698-1701); call :3621; init field `auxVerify` :1535; counters :1536-1537; reply fields :3635 and :3721-3722; header comment :1292-1296 |
| `runDomainProbeMutations` | :1812-1850 (comment :1812-1815) and its call `if (msg.domains) {...}` at :3510-3512 |
| probe injectors in `projectSimulationTurn` | :3466-3535: `if (msg.aux) {...}` (scripted spawn/shelve/promote, :3470-3509), `if (msg.domains)`, `msg.commandsProbe` far-actor prep (:3514-3524), `msg.churn` spawn loop (:3525-3538; the block closes at :3539, just above `let journalEnd`) |
| probe reply fields | :3638 (`collectProbe: ... msg.aux === true`), :3656 (`commandsProbe:`) |
| `floorProofScene` RPC | import :50, entry :2313-2319 (comment :2313-2315) |
| imports that die with the injectors | `insertAsteroidFieldRock` (:106), `insertFarActor`/`promoteFarActor` (:107; `promoteFarActor` is still used at :3239, keep that name), `dropDressingRow`/`insertDressingRow` (:108), `markAuxRowDirty` (:110; check other uses first) |
Everyone who sets `msg.aux`, `msg.domains`, `msg.commandsProbe`, `msg.churn`: only `scripts/sf-sim-worker-spike.mjs:608-609,859-863` (a 1,764-line stage-6 gate script with no `package.json` entry, no test and no other reference: `git grep -n "sf-sim-worker-spike" -- package.json test scripts .github` finds only itself). `src/core/simLaneMain.js` never sends those fields.
NOT this job (leave exactly as is): the legacy47a init (:3001-3213: `host.auxVerify = msg.auxVerify` :3017, `host.domainProbeEnabled` :3018, `initCollectProbe` :3190 and :3200 stay; `collectProbeBlock` :1372 stays because :3190 still calls it), `domainProbeEnabled` and `createDomainDiffer({ probe })` (6 tests use the differ's probe), the tape lines (Q1).

**floorProofScene.js** (`src/runtime/`, 430 lines): one importer, `laneSimulationService.js:50`; reachable only through `window.SF.laneRpc('floorProofScene')`. No script or test names it (`git grep -n floorProofScene -- scripts test package.json` is empty). Mentioned in a comment at `src/core/sg02DynamicBodyOwner.js:1811` (that file belongs to the save-physics lane; do not touch it, see trap T4).

**Scripts that exercise the dying hooks**
- `scripts/sf-sim-worker-spike.mjs` (1,764 lines): dies (step A).
- `scripts/probe-browser-combat-packets.mjs` (846 lines): `__SF_LANE_FORCE__` stall phases; no `package.json`, test or script reference; dies (step E).
- `scripts/probe-no-freeze-electron.mjs` (928 lines) behind `npm run check:no-freeze` (`package.json:516`, `scripts/check-no-freeze.mjs:49`); `test/bounded-diagnostic-trace.test.mjs:140-148` requires the file to exist and to refuse to start without a game lock. It is the freeze regression gate, so it stays and loses only the forced phases (step D).
- `scripts/probe-runtime-continue-electron.mjs`: Q5.
- `package.json` entries that die: none. No entry names the spike, the combat-packets probe or `floorProofScene`.

## 3. The design call (made by the lead and Neon; not reopened)

Test fault injection and measurement scaffolding does not belong inside the shipping worker, lane and service. Delete the injectors, their callers and the scripts that only exist to drive them, in the same change; nothing stays behind a switch. Q1 to Q5 record only where the live tree makes the literal list delete a live fixture, a live gate or the wrong file; the stated defaults keep the direction (every injector gone) and nothing else.

## 4. Files owned and NOT to touch

Owned (edit): `src/core/simLaneMain.js` (only the pieces in section 2), `src/core/wholeSimBrowserWorker.js` (only the pieces in section 2), `src/runtime/laneSimulationService.js` (only the hunks below), `test/frame-truth.test.mjs` (lines 84-99 only), `test/sim-lane-reply-steps.test.mjs` (the one test), `test/sim-no-freeze-lane.test.mjs` (the one test), `scripts/probe-no-freeze-electron.mjs` (the forced phases only).
Delete: `src/runtime/floorProofScene.js`, `scripts/sf-sim-worker-spike.mjs`, `scripts/probe-browser-combat-packets.mjs`.
NOT to touch: `src/runtime/referenceInputTape.js`, `test/reference-input-tape.test.mjs`, `scripts/bench-sim-fight.mjs` (the Adventure builder `engine.adventure-sim-early` is editing it; Q1 means this job makes no edit there), `scripts/perf-crowd.mjs`, `run-vm-lane.mjs`, `probe-adaptive-combat-pace.mjs`, `probe-smooth-electron.mjs`, `probe-owner-baseline.mjs`, `scripts/runtime-engine-comparison/*` (all dirty or live), `test/main-lane-force-provenance.test.mjs` (Q3), `src/core/sg02DynamicBodyOwner.js` and `src/save/*` (cloud lane 1 save-physics), `src/core/presentationRunner.js` and `frameTruth.js` (not named), `src/core/simGameplayFactChannel.js:224-225` (wire key list), `src/core/simLaneSharedCommands.js`, `simLaneCommands.js`, `eventBus.js`, `graphicsProfileBootstrap.js`, `src/main.js` (the boot-chunk-split builder owns them), `design/program/engine/inventory.json` (generated).

**Merge hunks in `laneSimulationService.js`** (the render-frame.jump-sector-load builder edits only the two `warmSectorFullExtras` callbacks, at :2862 (production init) and :3098 (legacy init), and may touch `host` setup nearby; this job owns exactly these ranges, none within 30 lines of either callback, and none of them is the callback bodies):
1. import line :50 (`floorProofScene`) and the dead-import lines in :106-110 (names only; do not reflow neighbours).
2. header comment :1292-1296 (reword to say the journal path is verified by `test/` only).
3. host fields :1535-1537 (`auxVerify`, `auxJournalBreaches`, `auxJournalBreachSamples`; delete the three lines).
4. `verifyAuxJournal` :1698-1731 and `runDomainProbeMutations` :1812-1850.
5. RPC entry :2313-2319.
6. `projectSimulationTurn` :3466-3539 (the four injector blocks), :3621 (the `auxJournalBreaches` const), :3635, :3638, :3656.
7. final diagnostics :3721-3722.
Re-find each range with `git grep -n` first: line numbers move whenever the jump builder lands. If the jump builder has uncommitted hunks in the file (`git diff --stat -- src/runtime/laneSimulationService.js`), edit by exact string, not by line number.
The legacy47a lines :3017-3018, :3190, :3200 are untouched.

## 5. Steps (each lands on its own; game working after each; commit by exact path)

Step A, probe injectors in the service (nothing on the player path sets them).
1. In `laneSimulationService.js` delete hunks 2, 3, 4, 6, 7 of section 4 and the matching dead imports (grep each name inside the file before removing it; `node --check` does not catch unused imports). Keep `host.auxVerify = msg.auxVerify` in the legacy init as is: it now writes a field nothing reads; the legacy-profile delete job removes that line.
2. Delete `scripts/sf-sim-worker-spike.mjs`. `git grep -n "createDomainProbeChecker" -- scripts src test` then shows only its definition at `scripts/lib/simReadModel.mjs:3008`: leave it and name it in the report as a dead export for the next sweep.
3. Also delete the reply field `commandProbe: msg.commandProbe ? drain.applied : undefined,` (:3664): its only setter was the spike (`git grep -n "msg.commandProbe\|commandProbe:" -- src scripts test` shows no other sender). Keep `drain.applied` itself if anything else reads it. `makeShipEntitySpec` (:28) stays imported: :3137 and :3156 use it.
4. Check: `git grep -n -E "verifyAuxJournal|runDomainProbeMutations|auxProbe|cmdProbe|churnEntities|domainProbeSavedMode|commandsProbe|commandProbe" -- src test scripts` prints nothing except the legacy lines named above and the wire-key names in `simGameplayFactChannel.js:224-225` (not this job's file).

Step B, floor proof scene.
1. Delete `src/runtime/floorProofScene.js`, the import (:50) and the RPC entry with its three-line comment (hunk 1 and 5).
2. `git grep -n -E "floorProofScene" -- src test scripts package.json electron` must print only the comment at `sg02DynamicBodyOwner.js:1811` (leave it; say in the report that it names a deleted file). Check the imports that file alone used are still used elsewhere in `laneSimulationService.js` (the file imports none of them).

Step C, stall harness and `?simStall=`.
1. `wholeSimBrowserWorker.js`: delete the :1474-1479 stall fields, the section :1511-1549 (`stallWaitCell`, `stallBlock`, `runInjectedStall`), the call and its comment at :2419-2422, :2604-2605, :3174-3179, and the `laneInjectStall` handler. Delete `stallApplications` and `stallTotalMs` from the clock diagnostics; the lane already reads a missing total as null (`simLaneMain.js:920-924,3293-3296,3490-3494`).
2. `simLaneMain.js`: delete the `simStall` doc lines (:333-337), the parse (:414-431) and `simStall` in the returned object (:437), `simStallCycle` (:5121), `simStall:` on init (:5286) and its two comment lines, `__SF_INJECT_WORKER_STALL__` with its comment (:3840-3846), and `stallApplications` / `stallTotalMs` in `laneBoundedClockDiagnostics` (:3067-3068).
3. `test/frame-truth.test.mjs`: delete the test `E1 stall harness flag: cycle parsed, bounded, invalid entries warned` (:84-99). Keep :196 and :207 (free-text note strings).
4. Say in the report: `presentationRunner.js:467-468` still reads `simStall` from the address to label a trace note; it becomes a dead branch for whoever owns that file.
5. Check: `git grep -n -E "simStall|runInjectedStall|stallBlock|laneInjectStall|oneShotStall|__SF_INJECT_WORKER_STALL__" -- src test` prints only `presentationRunner.js:467-468` and the `frame-truth.test.mjs:196,207` note strings.

Step D, lane force hook, held replies, pad rows, directive marks.
1. `simLaneMain.js`: delete the `laneForce`, `heldReplies`, `heldReplyTimer`, `acksWithheld`, `scheduleHeldReplyRelease` block (:1990-2005), the `window.__SF_LANE_FORCE__` definition (:2024-2046; keep the `__SF_LANE_FLIGHT_TIMING__` definition above it and the `if (typeof window ...)` wrapper that holds it), the hold branch in `onChannelMessage` (:2142-2147) and the now-unused `releasingHeldReply` parameter and its two callers, `heldReplies:` in the diag (:5181), the timer and queue teardown (:5376-5389; keep the rest of `close()`), the `directiveMarks:` line (:5298). Replace the three `acksWithheld()` uses: line :2683 `if (acksWithheld()) return false;` is deleted; :4304 becomes `const withholding = leanActive;`; :4786 becomes `const appliedAck = episode ? workerClockAppliedAck : null;`.
2. `wholeSimBrowserWorker.js`: delete `detailEveryCommand` (:2482 term), the directive marks (:2495, :2509-2520 `traceTurn`/`traceId` and the four `markAuthorityPhase` calls, :2531-2536, :3158) and the helper `markAuthorityPhase` (:2337) and `localClock.directiveMarks`, the pad rows (:1617-1618, :2543-2545, the `laneForce` handler), and `probePad` from the key tables at :471, :482 (re-read the three tables at :470-485 and remove only the names whose writers are gone this step or step A: `probePad`, `auxJournalBreaches`, `collectProbe` is still written by the legacy init so it stays, `commandsProbe` and `commandProbe` go too, since step A deleted both writers). `src/core/simGameplayFactChannel.js:224-225` keeps its longer name list (not this job's file); `test/lean-transport-worker.test.mjs:346-352` only requires every durable worker key to appear in that list, so a shorter worker table passes. Do not add the removed names back anywhere.
3. Tests: after deleting, grep each import and helper only the deleted tests used (`createSharedPoseTable`, `createPoseTableReader`, `clockReply`, `sleep`, `waitFor`) and remove the ones left unused; `node --check` does not catch them.
   `test/sim-lane-reply-steps.test.mjs`: delete the test `releasing several held clock replies drains the original FIFO once` (:263-290) and any helper only it used. `test/sim-no-freeze-lane.test.mjs`: delete `a dense retained reply (thousands of durable rows) never stops the clock` (:80-95). The ACK-withheld test at :60 does not use the hook and stays.
4. `scripts/probe-no-freeze-electron.mjs`: delete the `force` helper (:343), the phases at :417-419 and :435-438 (forced ACK withhold, dense replies, the old-vs-new A/B and its reset), the `sf.directiveMarks` sessionStorage write at :135 and the `heldReplies` read at :257. Keep every real-play phase and the `perfWindow` reads (Q2). `scripts/check-no-freeze.mjs:9,53` still say "forced stalls": reword to "dense input".
5. Check: `git grep -n -E "__SF_LANE_FORCE__|laneForce|heldReplies|acksWithheld|detailEveryCommand|directiveMarks|probePad|forcePadRows|markAuthorityPhase" -- src test scripts package.json` prints only `scripts/probe-browser-combat-packets.mjs` (step E), `scripts/probe-runtime-continue-electron.mjs` (Q5), and the unrelated test locals `heldReplies` in `test/sim-worker-local-clock.test.mjs` and `test/worker-tether-forward-progress.test.mjs` (their own arrays).

Step E, orphan probe.
1. Delete `scripts/probe-browser-combat-packets.mjs`.
2. Apply Q5 only if its condition holds.
3. `git grep -n "probe-browser-combat-packets" -- . ':!review' ':!.devshots' ':!plans' ':!design' ':!docs'` prints nothing.

## 6. Traps

T1. The `localClock` object (`wholeSimBrowserWorker.js:~1440-1500`) is read by many sites; after deleting fields, `git grep -n "localClock\.\(stall\|oneShot\|forcePad\|detailEvery\|directiveMarks\)"` must be empty or the next read is `undefined` and silently falsy.
T2. `laneForce` handler shares a branch with nothing else in the worker's `onmessage`; after deleting it a stale `{kind:'laneForce'}` post falls to the unknown-kind path: confirm that path does not throw (read the end of the handler; `test/sim-no-freeze-lane.test.mjs` no longer sends it).
T3. `localCommandsNeedDetail(commands)` stays; only the `|| localClock.detailEveryCommand === true` term goes. Do not change the `replyDetail` rule (R27 and the Continue-never-waits lane read it).
T4. `src/core/sg02DynamicBodyOwner.js:1811` names `floorProofScene.js` in a comment and is under edit by the save-physics lane. Do not touch; report the stale comment.
T5. `__SF_LANE_FLIGHT_TIMING__` shares the dev-gated `if` block with `__SF_LANE_FORCE__` (`simLaneMain.js:2007`). Delete only the second assignment; keep the first and the braces.
T6. The legacy47a init (`laneSimulationService.js:3001-3213`) still reads `msg.auxVerify`, `msg.domainProbe` and calls `collectProbeBlock`. `engine.legacy47a-profile-delete` removes them. Do not tidy there; a later merge of that job depends on those lines being where it expects.
T7. `check:sim` replays the sim directly and does not run the worker; it must still print the golden hash. If it moves, the cause is an edit outside the files listed, not this job's intent.
T8. `package.json` is CRLF and shared. This job should not edit it at all; if a step tempts you to, stop and re-read the table in section 2.
T9. Line numbers above are HEAD cffe1bdd807. Other agents are active in `src/core/` today; re-find each with `git grep -n` and use exact-string edits.
T10. `scripts/probe-smooth-electron.mjs`, `probe-adaptive-combat-pace.mjs` and `runtime-engine-comparison/capture-tape.mjs` are modified in the working tree by another agent. This job does not edit them (Q1 and Q2 keep them valid); do not "fix" them if a probe line mentions a deleted field. `c.perfWindow || null` style reads stay valid.

## 7. Tests to add and tests to rewrite or delete

Add (one small test, `test/sim-lane-flags.test.mjs`, so the new rule is pinned): `resolveSimLaneFlags('?simStall=400')` returns an object with no `simStall` key and no warning about it, and `resolveSimLaneFlags` still honours `?domainProfile=` and the sab flag (copy the neighbouring assertions from the deleted frame-truth test's sibling cases). One test, five minutes.
Delete or rewrite, with every name grepped:
- `test/frame-truth.test.mjs`: delete the `simStall` flags test (:84-99). `git grep -n "simStall" -- test` afterwards finds only the note strings :196 and :207.
- `test/sim-lane-reply-steps.test.mjs`: delete the held-reply FIFO test (:263-290).
- `test/sim-no-freeze-lane.test.mjs`: delete the dense-reply test (:80-95).
- `test/main-lane-force-provenance.test.mjs`: not touched (Q3).
- `test/reference-input-tape.test.mjs`: not touched (Q1).
Names deleted and the files that named them (all handled above): `__SF_LANE_FORCE__` (sim-lane-reply-steps, probe-no-freeze, probe-browser-combat-packets, probe-runtime-continue), `heldReplies` diag (sim-lane-reply-steps, probe-no-freeze), `laneForce` message (sim-no-freeze-lane), `resolveSimLaneFlags().simStall` (frame-truth), `verifyAuxJournal`, `floorProofScene`, `runDomainProbeMutations` (no test names any).

## 8. Checks

- `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1` with at most 8 files per call: `test/frame-truth.test.mjs test/sim-lane-reply-steps.test.mjs test/sim-no-freeze-lane.test.mjs test/sim-worker-local-clock.test.mjs test/bounded-diagnostic-trace.test.mjs test/sim-gameplay-fact-channel.test.mjs test/lean-transport-worker.test.mjs test/sim-lane-flags.test.mjs`; then in a second call `test/main-lane-force-provenance.test.mjs test/reference-input-tape.test.mjs test/domain-differ-node-lifecycle.test.mjs test/worker-tether-forward-progress.test.mjs`.
- `node --check` on `src/core/simLaneMain.js`, `src/core/wholeSimBrowserWorker.js`, `src/runtime/laneSimulationService.js`, `scripts/probe-no-freeze-electron.mjs`, `scripts/check-no-freeze.mjs`.
- `npm run -s check:src-imports` (catches the deleted `floorProofScene` import and any module left with no importer).
- `npm run -s check:sim` must print `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (movesSim false).
- No screen work, no `ui-bench`, no game boot, capture or probe run by the builder. The lead runs `node scripts/engine/behaviour-lock.mjs check --jobs=2` afterwards and plays once.

## 9. Done means

- No `simStall`, `__SF_LANE_FORCE__`, `__SF_INJECT_WORKER_STALL__`, `laneForce`, `directiveMarks`, `probePad`, `verifyAuxJournal`, `floorProofScene` or injector block remains in `src/` (apart from the legacy47a lines, the stale comment at `sg02DynamicBodyOwner.js:1811` and the `presentationRunner.js:467-468` note, all named in the report).
- `src/runtime/floorProofScene.js`, `scripts/sf-sim-worker-spike.mjs`, `scripts/probe-browser-combat-packets.mjs` are gone; the freeze gate (`check:no-freeze`) still runs its real-play phases; `check:smooth`, perf-crowd and the VM lane are untouched.
- `bench-sim-fight.mjs` has no diff from this job.
- Report order: what the player now gets; what ran and showed; what is still open (the dead `createDomainProbeChecker` export, `LEAN_DURABLE_POST_KEYS` names whose writers are gone, always-null `stallMs` through `frameTruth`, the `perfWindow` and tape follow-ups).

## 10. Step F, only if the lead orders Q1 (tape deleted) and Q2 (perf window deleted)

Q1 extras: delete `src/runtime/referenceInputTape.js`, `test/reference-input-tape.test.mjs`, `scripts/runtime-engine-comparison/capture-tape.mjs`; remove `captureReferenceTapeComparison` (:1351-~1370) and the tape lines at `laneSimulationService.js` :91 (import), :2680, :2836-2838, :2943-2960, :3245-3250, :3433 (these sit near the `warmSectorFullExtras` callbacks' file region: land after the jump builder); in `scripts/bench-sim-fight.mjs` remove the `--reference-tape` option and every `TAPE` use (lines 21, 60, 70-78, 145, 603-605, 631-632, 656, 710, 806, 996, 1016, 1062-1063; land after `engine.adventure-sim-early`); edit `probe-adaptive-combat-pace.mjs` (:983, :1169), `probe-owner-baseline.mjs` (:818, :978-1058), `probe-smooth-electron.mjs` (:309-327, :1097), delete the tape arm of `scripts/perf-crowd.mjs` and `scripts/run-vm-lane.mjs:12-13,106,141,232`, `design/program/vm-fixtures/reference-round12-seed73311-600.json`, and rewrite `test/vm-lane-runner.test.mjs:149` and `test/player-truth-environment.test.mjs:87`.
Q2 extras: delete `localPerf` (:2305-2415, :2565, :2579, :2609), `laneBoundedPerfWindow` (`simLaneMain.js:491,3031`), and move `probe-smooth-electron.mjs:569-580,1318` plus the five other readers onto `__SF_LANE_FLIGHT_TIMING__`.

## Review folded

Checked against HEAD db58e3448cc (up from cffe1bdd807; the jump-sector builder has landed, and every line number in sections 2 and 5 still matched; no uncommitted diff in the three owned src files).
Changed:
- Step A: `commandProbe` reply field (:3664) is also dead (only the deleted spike set `msg.commandProbe`); added to the deletions, and the step A grep check now includes `commandsProbe|commandProbe`.
- Step D: the worker key tables drop both `commandsProbe` and `commandProbe` (not conditional any more); noted that `simGameplayFactChannel.js:224-225` is untouched and `lean-transport-worker.test.mjs:346` only checks durable keys are a subset of its list, so it still passes.
- Step D: added the unused-test-import sweep (pose table helpers, `clockReply`, `sleep`, `waitFor`) after the two test deletions.
Checked and refused: every other claim held (simStall live on shipped builds, `__SF_INJECT_WORKER_STALL__` has no caller, floorProofScene has no player route, the injector setters exist only in the spike, `msg.aux`/`msg.domains`/`msg.churn` have no src sender, tests and scripts named are complete). Keep Q1 to Q5 defaults; save-continue-nowait has not visibly landed (git log of saveSystem.js shows only autosave and physics-save commits), so Q5 stays leave-the-script. T2 (unknown message kind in the worker) was not confirmed by reading; the builder must read it as already instructed.

## LEAD ANSWERS (17:55 2026-12-06)

1. Q1 default accepted: the reference input tape stays (it is the fixed input of perf-crowd and the VM lane). bench-sim-fight.mjs is not edited.
2. Q2 default accepted: the perf window and __SF_LANE_FLIGHT_TIMING__ stay; the injectors go.
3. Q3 default accepted: test/main-lane-force-provenance.test.mjs stays untouched.
4. Q4: delete ?simStall= (a shipped page must not be able to stall its own sim).
5. Q5 CHANGED: a probe that silently measures something else is worse than no probe. In this change, take the six holdRepliesMs phases out of scripts/probe-runtime-continue-electron.mjs (the hook they call is gone), keep the rest of the probe, and say so in the report. Continue-never-waits is judged by its own headless test in lane 1, not by this probe.
