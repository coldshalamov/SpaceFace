# SpaceFace foundation program: the plan of record

Owner, 12-14: converge the repo into a professional foundation before any new powers, levels or ships. This folder is
the program guide. It includes this page, [the shared job list](../fh2-jobs.json),
`SAVE-STANDARD.md` (the save track) and `BUILD-RULES.md` (what every builder follows). Older plans are references only.

## Lead decisions after the plan check (12-14 evening)

Four verifiers read every job against HEAD; about 195 of 265 had a concrete defect (an owned-file list missing the
callers of a delete, a premise already false at HEAD, or a design call left open). The plan is therefore repaired by
rule, not rewritten row by row, because a second full pass would go stale the same way:

1. **Repairs happen at dispatch.** Every job carries its verifier result (`verify.problems`, `verify.fix`); the packet
   writer prints them as "apply these first". The packet writer also computes, at HEAD, every importer and caller of
   each delete and adds them to the job's files. Premises are re-checked by the builder against the code it opens.
2. **Order comes from real dependencies plus a file lease.** Plan-time file-order edges are gone. The dispatcher runs a
   job when its dependencies have landed and no running job owns any of its files. `wave` is now the earliest the job
   can start, not a schedule.
3. **The save track is SAVE-STANDARD** (SAVE-S1..S6). LIFE-10, LIFE-11, LIFE-31 and LIFE-32 are absorbed into it; LIFE-9
   routes page storage through the store's profile handle; GATE-13's fixture uses the new layout. Saves keep loading:
   SAVE-S4 imports every old save once, tested on copies of the owner's stores only.
4. **Guards land before the work they guard:** GATE-10 (done means deleted), GATE-5 (one ratchet tool), STRUCT-1 (one
   job list), LIFE-15 (module-state ratchet) and a non-blocking CI report (GATE-16) start first.
5. **Gates look where the player looks.** Release-depth checks, the owner bug ledger and the pop-in rows run on the
   laptop's hardware graphics under game-lock, never software GL (which is how fixes "passed" and did not stick).
6. **One frame budget, on the owner's laptop** (Core Ultra 7 155U, integrated graphics, Balanced preset). Main thread:
   prepare <= 1.5 ms, submit <= 5 ms, HUD script + style + paint <= 1.5 ms. Sim worker: step p99 <= 12 ms, allocation
   per tick near zero. GPU <= 12 ms. Every performance job names the line it moves; counters (material switches,
   programs linked, buffer uploads, allocations, scene walks) gate in CI, milliseconds are advisory.
7. **Lead calls with dates, not investigation jobs:** hardware trace of the "(program)" bucket and prepareFrame before
   the DRAW registry jobs; the ~120 material keys census before DRAW-3; a sim step profile before the SIM cost jobs;
   in-realm sessions versus a fresh worker per run before the LIFE session jobs (Neon answers first, then Astra xhigh).
8. **Content contract (CONTENT-1..3, vision rows):** a throwaway ship, power and arena added end to end by touching only
   their definition files, validator green, then removed. These are re-planned against HEAD when their turn comes.
9. **The orphan renderer hunks** (~855 uncommitted lines in renderer.js, 41 in partsLibrary.js, saved under
   `.devshots/foundation/orphans/`) are settled by RENDER-ORPHANS-1 before any other renderer job starts.
10. **Builders:** Astra (high) builds tier-3 and critical-path jobs and delegates mechanical sub-work to Ember and
    DeepSeek; DeepSeek builds bounded tier-1/2 jobs; Ember never touches 3D or look work. Over 90 minutes, a job
    commits a working slice by minute 90.
11. **A run is a fresh simulation worker (12-14 night).** Every run boundary (New game, Swarm Again, NG+, Continue,
    Load, F9) gets a new worker; in-place reset lists and in-realm session isolation are not built. Neon proposed it
    and Astra (xhigh) checked every claim at HEAD and adopted it with changes: one stable page host with a channel
    incarnation and run generation; F9 builds the new world in a second worker and commits only after a coherent first
    frame, so a failed load returns to the same fight; page caches keyed by entity id are swapped per run; the defeat
    sequence and the Again press keep their current timing; quit is a drained save transaction; reload must replay
    exactly like straight play (LIFE-W10); a sector jump stays inside the current worker. COI and SharedArrayBuffer
    are required for gameplay, checked before the worker spawns. LIFE-16/17/18 fold into LIFE-15 and LIFE-24 into
    LIFE-23; LIFE-W1..W11 are new. Sources: NEON-SESSION-REALM and ORACLE-SESSION-REALM receipts (12-14).

The completeness critique that drove these calls is `verify/completeness.md`.

---


14 December 2026 · lead engine architect · one program merged from the eight domain plans (GATE, LOAD, TIME, LIFE, DRAW, FX, SIM, STRUCT), 272 domain jobs in, 265 out.

- **Work list.** [fh2-jobs.json](../fh2-jobs.json) holds the current assignments and delivery rows. The wave and size estimates below describe the original merge.
- **Size:** 20 waves, 23,910 builder-minutes in all, 23,700 still open. With 4 seats the plan finishes in about 6,000 minutes of continuous running (about 100 hours). The longest dependency chain is 5,200 minutes over 52 jobs.
- **Tools.** Run `node plans/first-hour/fh2-status.mjs --json` for current status and `--lint --open` to check outstanding work.

## (a) Verdict

**No.** Neither the plan of record nor the earlier Codex plan's claim of a professional engine holds. The Codex first-hour program (plans/first-hour/fh2-jobs.json: 128 assignments over 1,082 briefs) reports 1,003 parts landed, 6 open in 4 active assignments and 17 later assignments. The release candidate it produced (rc-b0918b9f38cb, FACTS-1214, quiet machine) shows:
- **Swarm fight.** The main thread is 100% busy, at 31.6 fps unprofiled.
  - Frame work is 745 ms/s: draw 359 (renderBufferDirect 181, setProgram and material switching 144, uniform upload 59), prepareFrame 150 and the DOM HUD 83.
  - About 123 draws/frame fall over about 120 distinct material/program keys.
  - The cost is per-draw state, not draw count, and the old plan budgets draw count.
- **Adventure flight.** About 32 fps, with a worst frame of 1.57 s and 103 frames over 100 ms in two minutes. It makes 69,501 buffer uploads/min and links 8 shader programs after the loading veil.
- **Loads.** Swarm round 1 took 55 s and Play Again 50 s on that build. LOAD-4 has since brought Play Again to 2.1 to 2.8 s; the first Continue took 46 s.
- **The same bug classes come back after each one-off fix:**
  - saving changed the live world (the drill charge detonated on autosave);
  - timers stayed on an old clock after New Game or load;
  - hand-kept reset lists missed systems;
  - page and worker read different moments (aim over the HUD, F9 tripping the stall watchdog);
  - the F-drill soft-lock still reads worker state on the page (src/ui/input.js:1201).
- **Structure a studio would not ship:**
  - giant files: renderer.js 32,325 lines, partsLibrary.js 21,516, vfx.js 18,081, residencyManager.js 12,841, audioSystem.js 12,067, saveSystem.js 11,615;
  - four WebGLRenderer constructions (renderer.js, asteroidRenderer3d.js, pipSpannerPreview.js, shipPreviewMount.js);
  - SpatialHash (src/core/spatialHash.js) beside the CSR grid (src/core/csrGrid.js);
  - 779 npm scripts, 684 of them `check:*`, and 20 CI workflows.
- **Documents describe code that is not there.** TARGET.md and INVARIANTS I19 promise bounded event-light slots and about 8 material models; the code has 2 GPU point lights (NOCTURNE_GPU_POINTS = 2) and about 120 material keys. INVARIANTS I16 bans BatchedMesh, which is the crowd carrier. TARGET step 3 says the display supplies the target tick; the worker clock does.

**Why the plans of record cannot get there.**
1. A job counts as done when a commit carries its tag, not when the old code is gone. Fixes land in a new path while the old path keeps running.
2. They budget draw count instead of per-draw cost.
3. They have no design for how a run starts, resets, saves and loads, and that is where the recurring bugs live.
4. Four plans compete: fh2-jobs.json, FND-ASTRA-1 (runtime), FND-ASTRA-2 (code) and the Claude draft.

The two Astra plans are right in direction: both answered "No, keep the engine, change the contracts". They are folded in here. **Keep:**
- the fixed 60 Hz worker simulation;
- main-thread three.js WebGL2 on browser and Electron;
- the native contact owner and the render table;
- typed transforms, the async save codec and migrations;
- the heavy-fight slow-down (0.88 when 3+ hostiles are inside 900 units, src/core/flightPacing.js).

**Target, release build, Balanced preset (60 fps cap), the owner's laptop:**
- Swarm round 6 and Adventure flight hold 60 fps;
- no frame over 100 ms in two minutes of flight;
- Play Again under 3 s;
- zero programs linked and zero first uploads after the veil on both doors.

If a wave ends without moving its number, the lead makes the next design call. Nobody tunes the old path.

**Ten decisions that shape the program.**
1. **One list, one checker.** 272 domain jobs become 265: 7 cross-domain duplicates are merged (STRUCT-13 into FX-2, STRUCT-11 into FX-3, STRUCT-27 into FX-5, STRUCT-28 into FX-7, STRUCT-23 into FX-24, STRUCT-24 into FX-25, LOAD-29 into DRAW-28). The LOAD-8/FX-6 overlap is split: LOAD-8 moves the Works frame out of residencyManager.js, and FX-6 rewrites it. Every file has one writer at a time, enforced by a dependency between any two jobs sharing it.
2. **The gate and the floors come first, and "done" means deleted.** GATE-1 and GATE-2 have landed; GATE-10 makes the deletions themselves the receipt; CI runs the gate (GATE-16) and the archive (GATE-22).
3. **Wave 1 is a clean base plus the F-drill fix**, before structural work: orphaned hunks land (TIME-1, DRAW-4), one lane supervisor (LIFE-1), page reads through the mirror (LIFE-20).
4. **Saving only reads and every run is a fresh session** (LIFE-3, LIFE-4, LIFE-29, LIFE-43, LIFE-45, LIFE-46). This removes the three biggest recurring bug classes at the root.
5. **One clock.** The worker publishes the one game speed, and main draws everything from one frame record per presented frame. DisplayClock and the private render clocks are deleted; the heavy-fight slow-down stays, under a test.
6. **Cost per draw, not draw count.** One material family registry with one ABI and one frame block, a cooked shader program set, and a no-material-after-reveal assertion.
7. **One load promise, one byte ledger, zero pop-in.** Cooked place sets; residencyManager.js is deleted (LOAD-35); an exact pop-in gate on both doors and the jump (LOAD-36).
8. **One WebGL context.** Works and ship previews draw through the UI stage (FX-5, FX-7).
9. **Giant files are carved last.** renderer.js, vfx.js, audioSystem.js, partsLibrary.js and hud.js split only after every other job on that file has landed, so no carve is redone.
10. **Concurrency.** 4 builder seats, each with at most 2 subagents. One machine-wide heavy-test slot. One replay-moving job at a time (13 open) with a 20-minute re-record hold. One integrator writes generated outputs and row registries.

## (b) The foundation in one page

| Concern | Target architecture | Why |
|---|---|---|
| Landing | One `npm run gate` on one immutable candidate. Landing depth runs per job: resolve, source, contracts, cases, sim-47a, lockset and deletes, with no build. Release depth runs per batch: retail build, bundle verification and the journey smoke under game-lock. | One door, so a red is always real and always the same red. |
| Done | A job is landed only when its listed files and symbols are gone from HEAD (GATE-10). | Fixes that did not stick were new paths beside old ones. |
| Determinism | behaviour-lock owns every replay golden, 47-A included (GATE-8). Replays prove a save never touches the world and a restart equals a cold start (GATE-7). | One place to look when a hash moves. |
| Time | The worker owns the fixed 60 Hz step and publishes the one game speed. Main builds one frame record per presented frame, and every drawer reads it. | Different speeds, camera swing and judder come from several clocks. |
| Frame host | One requestAnimationFrame host from title to game. One frame pump; audio and paced work ride it. One afterPresent queue with one budget. | Private loops drift and run menus at half speed. |
| Input | One physical-input owner, one focus stack, one gamepad poll and one touch action set. Global keys register with the input router. Aim and press read on the displayed frame. | Key traps and aim through the HUD come from private listeners. |
| Liveness | One lane supervisor judges progress, not elapsed time (LIFE-1). | A long restore that is still moving must never read as a stall. |
| Session | New Game, Again, NG+, Load, Continue and F9 each build a fresh session. The old one is disposed only after the new one commits. One lifecycle owner writes state.mode. | Hand-kept reset lists always miss a system; a new object cannot carry stale state. |
| Save | Capture only reads, once at the end of a step. Encode once. One page storage writer. Stores commit only if current. One verified card list. | A save that can write the world will one day write it. |
| Transport | One render table on shared and transfer hosts. The PSE1 pose table and the debug combat-picture port retire. | Two wires draw shots, hulls and hits from different moments. |
| Loading | Cooked place sets (packages, shader program set, bounds). One require promise owns the reveal. Required work pumps from the task queue, never from a drawn frame. One authoritative byte ledger. | Pop-in, late shaders and 50 s loads came from a ladder of readiness gates waiting on each other and on drawn frames. |
| Draw | A small set of material families in one registry with one ABI (one material per family, texture page set, pipeline state and carrier kind) and one frame uniform block. Fixed scenery comes from static grid cells. Crowds, the player hull, debris and pickups use one instanced draw. One retained visible list per view, one LOD selector per life. | The measured cost is state switching per draw (144 ms/s), not the number of draws. |
| One context | Works and ship previews draw through the main renderer's UI stage. | Each extra context duplicates programs, textures and memory outside the cooked set. |
| HUD, effects, audio | One HUD scheduler at each presenter's true rate. Marks projected once per frame. Sparks aged in gpuParticlePool. Effect lights requested from one light pool. Per-session audio in one object. | The DOM HUD costs 83 ms/s, and duplicate painters draw doubled markers. |
| Simulation | One dispatch loop. Declared wakes. A world-store change journal for motion and death. One CSR spatial query in place of SpatialHash. A projectile store. One fracture ledger. One arbitrated helm per pilot. | Cost spread evenly is a design problem; these remove whole walks instead of trimming them. |
| Structure | Giants carved by owner, last. Bench latches and dead twins deleted. Generated outputs written by one command (`npm run generate`). About 30 npm entry commands. | No agent can hold a 32,000-line file, and two writers corrupt a generated one. |
| Plan and docs | One work list (fh2-jobs.json). TARGET, INVARIANTS and PERFORMANCE-PLAN describe today's code, with each target marked by its job id. | Agents build whatever the documents say. |

## (c) Principles for when the code surprises you

1. **One owner per concern.** If you find two implementations, keep the better one, move every caller over and delete the other in the same change. Never add a third.
2. **Delete what you replace in the same commit.** The job's `deletes` list is its receipt, and GATE-10 reads HEAD for it. A surviving symbol means the job is open.
3. **No switches, no second paths.** Never add a default-off flag, a fallback to the old path, or "keep it for now".
4. **Test through the live producer.** A test that sets the field by hand proves nothing. Drive the real worker lane, the real session and the real save.
5. **Lifecycles are data.** A run's state belongs to its worker, and a new run is a new worker. Never add a reset list, a `newGame` method or a listener that clears state.
6. **Saving reads.** Capture never writes a live field. If you need a value at save time, compute it from the world.
7. **One time source.** Simulation reads `state.simTime` and `state.rng`; drawers read the frame record. Never `performance.now()` in a drawer, and never a private clock.
8. **Cost per draw, not draw count.** Judge a render change by material and program switches and upload bytes (DRAW-2's counter). A lower draw count never excuses a worse frame.
9. **Required work never waits for a drawn frame.** Loading is a promise on the task queue; the veil reveals when the promise resolves.
10. **Move before you change.** Carves and moves are byte-identical commits; behaviour changes come in a separate commit.
11. **Your files only.** Edit only the job's `files`. If you need another file, say so in the receipt. In a shared file, use `own-commit --as=<id>`.
12. **Surprises go to the lead, not into scope.** If the design is wrong for the code you find, finish what is right, stop at the budget and write two lines. The lead makes the next call. Never widen a job, never tune.
13. **The player's features stay.** Never remove a player-facing feature, never add runtime adaptive quality, and keep the heavy-fight slow-down. F attaches and detaches the rope; the pointer aims and never flies the hull.

## (d) Waves

Every wave has the same base exit:
- every job's own check is green through own-tree;
- `npm run gate` is green on the wave's last commit;
- if the wave moved replays, the lead re-records once.

"Replay" names the one job in the wave that moves replays; it lands alone, and the others run beside it. Times are planned lane-minutes from the start of the program, at 4 seats.

A wave is a landing group, not a stop: a job starts as soon as its dependencies have landed and a seat is free, so the first jobs of one wave often start before the last job of the previous wave lands. A wave's exit is checked when its last job lands.

### Wave 0: Landed: one landing gate and the replay floors
2 jobs, 210 builder-minutes; replay: GATE-2.

- **Goal:** One `npm run gate` on one immutable candidate, and recorded fights that prove a reload continues right, Swarm Again happens in order, the hold survives a save and the Anvil reaches its act.
- **Jobs:** GATE-1 One landing gate on one immutable candidate (landed); GATE-2 Replay continuation and outcome floors (landed, ran on zcode GLM 5.4).
- **Exit:** Met. `npm run gate` passed on 529d4f9678a in 711.6 s (green record in .devshots/fleet/gate/green/). GATE-2 ran on zcode GLM 5.4 and landed as a9b45e0b4ea; the lead re-recorded the three reload replays at 529d4f9678a.
- **Deletes:** no whole files; plus 2 named functions, sections or rows (see each job's `deletes`).

### Wave 1: Clean base and the quick player fix
16 jobs, 1,020 builder-minutes, lane-minutes 0 to 290.

- **Goal:** Start every later job from a tree with no orphaned hunks and no dead twins, and end the F-drill soft-lock now. TIME-1 lands the wall-clock wrapper hunks; DRAW-4 settles the uncommitted AST-W9 hunks in renderer.js, vendor/three.module.js and presentedSceneMatrices.js; LIFE-1 puts one progress-based lane supervisor in place of four stall timers; LIFE-20 makes page code read worker systems through the mirror (src/ui/input.js:1201 still reads `mining._lockTargetId` today).
- **Jobs:** TIME-1 Land the orphaned wall-clock wrapper hunks; DRAW-4 Update matrices only for registered moving roots; settle the AST-W9 hunks; TIME-2 Make the clock and input rules describe today's code; LIFE-1 One lane supervisor replaces the four stall timers; SIM-1 One dispatch loop with a nullable recorder; TIME-5 Menus, pause, dock stage and held frames at full speed under the frame cap; GATE-5 check-arch is the one ratchet tool; STRUCT-20 Carve renderer.js: Foundry and arena set plus shadow policy move to owner files; DRAW-7 Delete the dead generic InstanceLayer class; LOAD-5 Every readiness timer reports to the one load stall watch; STRUCT-14 Offline ledgers, telemetry and microbenches leave shipping modules; TIME-4 Speed lines and shadows redraw at a fixed cadence; LIFE-20 Page reads of worker systems use the mirror (F-drill soft-lock); GATE-4 One source graph with player, worker, worklet, style, tool and test closures; LOAD-6 Move the renderer's warm and prefetch methods into their own file; FX-17 Delete the threat halo's dead DOM path.
- **Exit:** test/page-facade-reads.test.mjs drives the real worker lane and the soft-lock target reaches input.js; ui-bench `--walk` on the drill screen; no uncommitted hunk left in the files TIME-1 and DRAW-4 own; `npm run gate` green.
- **Deletes:** plans/first-hour/briefs/fh2-perf-display-clock.md, plans/first-hour/briefs/fh2-perf-display-clock-main.md, src/render/instanceLayer/feedFromPoseTable.js, scripts/engine/instance-layer-bench.mjs, test/instance-layer.test.mjs, test/lean-bodies-part-overrides.test.mjs, src/render/lookCostLedger.js, src/combat/masslineOrbitTelemetry.js; plus 36 named functions, sections or rows (see each job's `deletes`).

### Wave 2: Saving only reads; the gate gets two depths
18 jobs, 1,365 builder-minutes, lane-minutes 150 to 670; replay: LIFE-3.

- **Goal:** Saving can no longer change the live world (LIFE-3 removes the save:started mutators, LIFE-4 makes the world projection pure); saveSystem.js (11,615 lines) is carved by owner, move only (LIFE-2); the gate gets landing and release depth in one stage table and one source graph (GATE-3, GATE-4); DRAW-2 counts material and program switches per pass so the draw waves have a number to move.
- **Jobs:** SIM-27 Debug globals become host flags; the DOM check reads the AST; LIFE-3 Saving only reads: remove save:started mutators; STRUCT-15 Simulation bench latches become the one path; STRUCT-18 One PRNG for presentation code; FX-2 Delete the fixture-only HUD views; SIM-4 Carve the attachment solver and sleep policy out of the body owner; GATE-3 Two depths in one stage table, retail cache keyed on bundle inputs; LIFE-4 Saving only reads: pure world projection; STRUCT-16 Presentation bench latches become the one path; LIFE-2 Carve saveSystem.js into lifecycle, capture, restore and slot modules (move only); DRAW-2 Count material switches and distinct materials per pass; STRUCT-12 Delete the forwarding barrels, the shadow disaster adapter and the isolated title-verb lab; FX-1 Move the projectile-trail self-check out of vfx.js; GATE-12 Delete the CI workflows that never passed; STRUCT-3 Source-tree AGENTS files hold facts only (systems half) and COMMON_BUGS is current; STRUCT-4 Asset, render, UI and tool AGENTS files hold facts only (view half); TIME-6 Delete the dead main-thread simulation clock; LIFE-12 Session object with one disposal path.
- **Exit:** test/save-capture-purity.test.mjs and test/save-mid-flight-read-only.test.mjs green (a hot rock, refused convoy and unassigned carrier saved mid-flight leave index, RNG, job set and tow identical); one re-record after LIFE-3; landing depth runs with no build and no game-lock. **RC-A** (section g).
- **Deletes:** src/ui/views/fhGlyphs.js, src/ui/views/flightInstruments.js, src/ui/views/velocityRail.js, src/ui/views/velocityRailStyles.js, src/ui/station/moduleCardMetrics.js, src/ai/index.js, src/ai/counterplay/index.js, src/features/derelictExpedition/index.js, src/features/industrialDisasters/manifestAdapter.js, src/testing/lab/titleVerbScenario.js, .github/workflows/agent-code-packet.yml, .github/workflows/agent-fast-loop.yml, .github/workflows/boot-media-regression.yml, .github/workflows/boot-visualizer-bake.yml, .github/workflows/deep-field-background.yml, .github/workflows/intro-visualizer-proof.yml, .github/workflows/living-vfx.yml, .github/workflows/mobile-readiness.yml, .github/workflows/player-surface-vfx.yml, .github/workflows/ravel-character.yml, .github/workflows/retail-smoke.yml, .github/workflows/ruckus-character.yml, .github/workflows/ruckus-delivery.yml, .github/workflows/strategic-chaos-foundations.yml, .github/workflows/ui-budgets-remint.yml, .github/workflows/ui-pr-review.yml, scripts/probe-catchup-cost.mjs; plus 57 named functions, sections or rows (see each job's `deletes`).

### Wave 3: One frame host and the first cooked places
6 jobs, 535 builder-minutes, lane-minutes 405 to 780; replay: LIFE-5.

- **Goal:** One browser frame host drives title, load, flight and title again (TIME-8); traffic maintenance moves onto the schedule cadence (LIFE-5); the Swarm and title place sets are cooked from the content manifest (LOAD-10); body-owner carving continues (SIM-5).
- **Jobs:** SIM-5 Carve contact response, CCD and floor law out of the body owner; LIFE-5 Traffic maintenance on the schedule cadence; LIFE-6 Port transport fixtures onto the production render table; TIME-8 One browser frame host from title to game; LOAD-10 Cook Swarm and title place sets from the content manifest; LIFE-13 Declarations validator: one name, no shared mutable defaults.
- **Exit:** TIME-8's fake-rAF test: exactly one callback chain in flight at every point, the film advances under cover, cap-skipped callbacks still sample input; LIFE-5 re-record.
- **Deletes:** no whole files; plus 19 named functions, sections or rows (see each job's `deletes`).

### Wave 4: One clock
20 jobs, 1,650 builder-minutes, lane-minutes 480 to 1,205; replay: TIME-7.

- **Goal:** The worker publishes the one game speed and main keeps a 4-tick history (TIME-7); one frame record per presented frame that hulls, fence, combat, camera, renderer, bombs and the HUD registry all read (TIME-9 to TIME-14); DisplayClock and main's pacing ramp are deleted; one frame pump; one physical-input owner, one gamepad poll and one touch action set; one material per carrier finish (DRAW-3); one CSR step query (SIM-11); one generated-products table (GATE-6); replays that prove a save never touches the world and a restart equals a cold start (GATE-7).
- **Jobs:** SIM-6 Carve body save and turn content hooks into body plugins; TIME-7 The worker publishes the one game speed, and main keeps a 4-tick history; DRAW-3 Share one material per carrier finish instead of one per range; LIFE-9 One page storage writer; TIME-22 One physical-input owner and one focus stack; TIME-9 The frame record and the drawn-time law; TIME-19 Self-scheduling UI and presentation animators ride the UI frame clock; TIME-26 One touch action set for the phone deck and the reducer; TIME-23 One gamepad poll; TIME-10 Hulls, fence and combat draw from the frame record; DisplayClock deleted; SIM-11 One CSR step query with a cached cover layer and a shared candidate API; TIME-11 The renderer reads the frame record; main's pacing ramp is deleted; LIFE-7 Retire the debug attached combat picture port; SIM-22 Pilots: incremental cast membership; GATE-6 One generated-products table, checked in the gate, written by one command; GATE-7 Replays prove a save never touches the world and a restart equals a cold start; TIME-12 Bombs, set pieces, the HUD registry and free frames read the record; the runner alpha goes; TIME-16 One frame pump: audio and the paced-work boundary ride the host; TIME-14 renderer.js and authored motion read presented time, never sim time; TIME-13 The camera reads the frame record.
- **Exit:** TIME-7: with 3 hostiles inside 900 units the applied rate reaches 0.88 within 500 ms and returns to 1 within 500 ms after the third leaves (the heavy-fight slow-down is kept). `git grep DisplayClock -- src` returns nothing. `npm run generate -- --check` names every stale output.
- **Deletes:** src/ui/titlePadPoller.js, test/title-pad-poller.test.mjs, src/runtime/combatPicturePublisher.js, test/combat-picture-publisher.test.mjs, scripts/check-live-combat-picture-source.mjs; plus 83 named functions, sections or rows (see each job's `deletes`).

### Wave 5: One determinism system, deletion receipts, residency moved
19 jobs, 1,820 builder-minutes, lane-minutes 910 to 1,625; replay: GATE-8.

- **Goal:** behaviour-lock owns the 47-A golden (GATE-8); a job counts as landed only when its deletions are gone from HEAD (GATE-10); the residency registry, plan table and byte ledger move into src/render/residency/ and required load work pumps from the task queue, never from a drawn frame (LOAD-7, LOAD-9, LOAD-15); both save stores commit only if current; the HUD runs on one scheduler (FX-14); fixed scenery draws from culled grid cells (DRAW-5); one frame uniform block (DRAW-6).
- **Jobs:** TIME-24 Global key listeners register with the input router, batch 1 (flight overlays, HUD, tools); STRUCT-9 Chart and automation screens read through read models; GATE-8 behaviour-lock owns the 47-A golden; one determinism system; LIFE-10 Browser save store commits only if current; TIME-17 afterPresent: one deferred-work queue and one budget in pacedSlice; FX-14 Run every HUD presenter on one scheduler at its true rate; GATE-9 Replay lockset stage: reuse by closure fingerprint, else all replays serially; TIME-18 One world-run state that the LIFE-1 lane supervisor reads; LOAD-7 Move the residency registry, plan table and byte ledger into src/render/residency/; LIFE-11 Electron save store commits only if current; GATE-10 A job is landed only when its deletions are gone from HEAD; TIME-21 One frame sample ring for diagnostics; LOAD-9 Pump required load work from the task queue, never from a drawn frame; SIM-15 One per-world fracture admission ledger; DRAW-6 Move camera, pass and light uniforms into one frame block; TIME-27 Ordered input edges on both transports, sampled before the cap; LOAD-12 Cook every hull as one package with its LOD tiers, sockets and bounds; DRAW-5 Draw fixed scenery from culled grid cells; LOAD-15 Finish the resource state machine and key it by device epoch.
- **Exit:** test/fh2-status-deletes.test.mjs: a tagged job whose deleted file or symbol survives reads open, and a reverted tag reads open. `npm run -s check:sim:quick` reports adv-47a deterministic and equal to its golden.
- **Deletes:** test/47a.telemetry.save-v24.expected.json, test/47a.telemetry.v3.native-contact.expected.json, test/47a.telemetry.v3.native-contact.save-v23.expected.json, test/47a.telemetry.v3.native-contact.save-v24.expected.json, test/47a.telemetry.v3.native-contact.save-v25.expected.json, test/47a.telemetry.v3.native-contact.save-v26.expected.json, test/47a.telemetry.v3.native-contact.save-v27.expected.json, scripts/reference.mjs, test/reference-append-only-safety.test.mjs, src/ui/hudSkipUnchanged.js, src/render/flightReadySet.js, src/render/readyPackagedBodies.js, src/render/runtime/residencyAdmissionQueries.js; plus 53 named functions, sections or rows (see each job's `deletes`).

### Wave 6: Aim on the displayed frame; one load promise; one work list
16 jobs, 1,410 builder-minutes, lane-minutes 1,555 to 1,975; replay: TIME-28.

- **Goal:** Pointer aim and press ownership on the displayed frame (TIME-28); one require promise that the load session owns, with the loading screen following it (LOAD-16, LOAD-17); clock ratchet rows across the client (TIME-3); the foundation rows move into plans/first-hour/fh2-jobs.json, which becomes the only work list (STRUCT-1); TARGET, INVARIANTS and PERFORMANCE-PLAN rewritten to today's code (STRUCT-2).
- **Jobs:** TIME-28 Pointer aim and press ownership on the displayed frame; TIME-3 Clock and pump ratchet rows across the whole client; FX-16 Make the minimap tick draw only what moved; LOAD-11 Cook Adventure sector place sets and add the runtime player set; LOAD-8 Move shadow-depth staging and the Works frame out of residencyManager.js; STRUCT-8 STRUCT's check-arch rows: per-file size ceilings, presentation boundary, raw run-kind count; STRUCT-10 Target panel and dock arrival read data and read models; FX-3 Give Works a pure read model and one automation path; LOAD-16 One require promise: the load session owns the reveal; STRUCT-1 One work list: the foundation rows, in-flight packets and the built-but-off catalogue go into fh2-jobs.json; STRUCT-2 TARGET, INVARIANTS and PERFORMANCE-PLAN describe today's code; FX-15 Read HUD avoid rects from the geometry cache; LIFE-15 Per-run module state onto owners (named set) plus ratchet; DRAW-8 Keep crowd bindings between frames; LOAD-17 The loading screen and boot follow the one promise; LIFE-23 Native handles live and die with the session.
- **Exit:** TIME-28: F attaches and detaches once under aim through a HUD plate, and Tab leads. `node plans/first-hour/fh2-status.mjs --parallel=4` hands out the remaining foundation rows. **RC-B** (section g).
- **Deletes:** scripts/check-one-world-clock.mjs, scripts/one-world-clock-inventory.mjs, test/one-world-clock-check.test.mjs, plans/first-hour/catalog/built-but-off.md, src/ui/veilPreroll.js; plus 30 named functions, sections or rows (see each job's `deletes`).

### Wave 7: Cost per draw: the material registry and the crowd draw
13 jobs, 1,165 builder-minutes, lane-minutes 1,930 to 2,345.

- **Goal:** One material family registry with one ABI (DRAW-12); hull finishes leave the material share key (DRAW-13); one retained visible list per view (DRAW-27); the player hull through the crowd draw and the rigid opaque batcher deleted (DRAW-9, DRAW-10); every dynamic buffer through one span publisher (DRAW-14); the PSE1 pose table retires (LIFE-8).
- **Jobs:** LIFE-16 Per-run module state onto owners: combat, ai, world, missions, careers, features; DRAW-27 Publish one retained visible list per view; DRAW-12 Add the material family registry with one ABI; LIFE-21 Profile ledger owned by the session; DRAW-9 Draw the player's hull through the crowd draw; DRAW-14 Publish every dynamic buffer through one span publisher; LIFE-14 Plants and child owners fork per runtime; DRAW-10 Delete the rigid opaque batcher; DRAW-11 Keep hit flash only in finish data; GATE-11 One owner-case selection for builders and the gate; GATE-13 A tracked landing profile built with the production save codec; DRAW-13 Take hull finishes out of the material share key; LIFE-8 Retire the PSE1 pose table.
- **Exit:** DRAW-12: 40 hull materials that differ only in paint, roughness, metalness and emissive resolve to one material per family; DRAW-2's counter shows material switches per pass falling; world-stills of the Swarm opening within threshold, opened and looked at. **RC-C** (section g) measures the frame.
- **Deletes:** src/render/materialLibrary.js, src/render/rigidOpaqueBatch.js, src/render/rigidOpaqueBatchPolicy.js, src/render/rigidBatchShadowGate.js, test/rigid-opaque-batch.test.mjs, test/rigid-opaque-batch-policy.test.mjs, test/rigid-opaque-batch-retention.test.mjs, test/rigid-opaque-ship-cohort.test.mjs, test/rigid-opaque-ashline-retro-cohort.test.mjs, scripts/test-tier.mjs, scripts/lib/testTier.mjs, test/tiers/fast.txt, test/tiers/route.txt, test/tiers/reference.txt, test/test-tiers.test.mjs, src/core/simPoseTable.js; plus 39 named functions, sections or rows (see each job's `deletes`).

### Wave 8: One capture lane; cooked shader set and packages
13 jobs, 1,440 builder-minutes, lane-minutes 2,020 to 2,765; replay: LIFE-29.

- **Goal:** Saves are captured once at the end of a step (LIFE-29); the shader program set is baked from the place sets (LOAD-14); packages unpack in the decode worker under a byte reservation (LOAD-25); one link gate (LOAD-20); the short player journey becomes the release gate's smoke (GATE-14).
- **Jobs:** LIFE-17 Per-run module state onto owners: systems, first half; LIFE-29 One capture lane at the end of a step; GATE-14 The short player journey is the release gate's smoke; LOAD-14 Bake the shader program set from the place sets; LIFE-22 Realm store: rehearsal is its own disposed session; LOAD-25 Unpack packages in the decode worker under a byte reservation; LIFE-31 Encode once and one slot repository; LOAD-20 One link gate: bounded groups, a per-context pending set, the fallback inside the gate; LIFE-25 One bus per session, no emit patches; LIFE-19 Direct singleton imports go through the registry; LOAD-32 One prefetch call for Swarm and Crucible; LOAD-13 Cook static props, rooms and crowd props into flat packages; FX-8 Feed every emitter from one socket table and the presenter's projectile sample.
- **Exit:** LOAD-14: every material recipe in every place set resolves to a table program, and the bake's `--check` fails on a stale place set; GATE-14's journey test fails on a 50 s stalled transition and on a duplicate marker.
- **Deletes:** src/render/titlePipelineWarm.js, src/render/crucibleWarmPackageResidency.js, scripts/promote-zero-popin-packages.mjs; plus 27 named functions, sections or rows (see each job's `deletes`).

### Wave 9: Per-run state on owners
6 jobs, 565 builder-minutes, lane-minutes 2,110 to 3,145.

- **Goal:** The last third of per-run module state moves onto owners (LIFE-18); one verified save card list for menu, load screen and game over (LIFE-32); textureBank owns texture lifetime (LOAD-27); compatible maps cook into shared texture pages (DRAW-21).
- **Jobs:** LIFE-18 Per-run module state onto owners: systems, second half; LIFE-32 One verified card list for menu, load screen and game over; LOAD-27 textureBank owns texture lifetime; DRAW-16 Keep rock identity stable through pool compaction; FX-9 Publish moving strips through the range publisher; DRAW-21 Cook compatible maps into shared texture pages.
- **Exit:** test/sim-module-state-ratchet.test.mjs green with the ratchet lowered.
- **Deletes:** no whole files; plus 11 named functions, sections or rows (see each job's `deletes`).

### Wave 10: Fresh sessions: New Game, Again and NG+
20 jobs, 2,030 builder-minutes, lane-minutes 2,200 to 3,270; replay: LIFE-43.

- **Goal:** One session host with one active session; New Game, Again and NG+ build a fresh session in the worker (LIFE-43) and runReset.js is deleted; candidate slot beside the active session (LIFE-34); restore and new-game fixtures move onto simTestHost (LIFE-36 to LIFE-42); no picture ahead of its durable facts (LIFE-27).
- **Jobs:** LIFE-24 Core physics and query maps scoped to the session; LIFE-26 Host slot: one active session, rehearsal equals cold; LIFE-27 Ordered prefix: no picture ahead of its durable facts; LIFE-34 Candidate slot beside the active session; LIFE-40 Port restore fixtures onto simTestHost (batch 1 of 3); LIFE-41 Port restore fixtures onto simTestHost (batch 2 of 3); LIFE-28 Roster overflow resyncs instead of dropping rows; LIFE-42 Port restore fixtures onto simTestHost (batch 3 of 3); LIFE-36 Port new-game fixtures onto simTestHost (batch 1 of 4); LIFE-37 Port new-game fixtures onto simTestHost (batch 2 of 4); LIFE-35 One commit per attempt, one generation on the page; LIFE-38 Port new-game fixtures onto simTestHost (batch 3 of 4); LIFE-39 Port new-game fixtures onto simTestHost (batch 4 of 4); LIFE-33 Sections own their restore rows; LIFE-43 New Game, Again and NG+ build a fresh session (worker); TIME-20 UI screens read one UI dt; FX-10 Give world cues static geometry placed by transform and animated in the shader; LIFE-30 Bounded inventory and market pages; SIM-26 Pointer lock and onboarding cards leave the sim systems; LIFE-44 New run on the page: one session:started, no page boot branch.
- **Exit:** test/session-restart-equivalence.test.mjs: same-seed Again, NG+ and Adventure to Swarm to Adventure equal a cold start (state digest after 600 ticks, registry identities, first deadline).
- **Deletes:** src/core/runReset.js; plus 32 named functions, sections or rows (see each job's `deletes`).

### Wave 11: Fresh sessions: Load, Continue and F9; the world-store journal
8 jobs, 750 builder-minutes, lane-minutes 3,240 to 3,475; replay: LIFE-45.

- **Goal:** Load, Continue and F9 build a candidate session from the save envelope (LIFE-45); the world store keeps a change journal for motion and death, and a deadline wheel replaces the corpse sweep (SIM-3, SIM-14, SIM-7); every effect light is a request to the one light pool; decorative sparks age in gpuParticlePool and sparkField.js goes; world marks are projected once per frame.
- **Jobs:** LIFE-45 Load, Continue and F9 build a candidate from the envelope; SIM-3 World store change journal for motion and death; FX-11 Make every effect light a request to the dynamic light pool; FX-21 Start Elementary at unlock and take the listener pose from the sealed view; FX-12 Age every decorative sprite and spark in gpuParticlePool; SIM-14 Death journal and deadline wheel replace the corpse sweep; SIM-7 Body bindings by life consume the store journal; FX-18 Project every world mark once per frame and paint it once.
- **Exit:** LIFE-45: a failure after sector entry and a late native restore leave the old world playable. **RC-D** (section g).
- **Deletes:** src/render/vfx/kit/sparkField.js; plus 12 named functions, sections or rows (see each job's `deletes`).

### Wave 12: Delete the rollback twins
5 jobs, 540 builder-minutes, lane-minutes 3,410 to 3,645; replay: LIFE-46.

- **Goal:** The swap deletes the rollback twins (LIFE-46); one page gate tail and no entity removal loop on the page (LIFE-47); a per-world projectile store (SIM-17); ForceParticleFlow and three.quarks retire (FX-13); one ledger runner replaces the competing boot-and-play scripts (GATE-15).
- **Jobs:** LIFE-46 Swap: delete the rollback twins; SIM-17 Per-world projectile store; FX-13 Retire ForceParticleFlow and three.quarks; GATE-15 Ledger mode on the same runner; delete the competing boot-and-play scripts; LIFE-47 Page shell: one gate tail, no entity removal loop.
- **Exit:** test/save-restore-atomicity.test.mjs and test/save-old-version-continue-matrix.test.mjs green; LIFE-46 re-record.
- **Deletes:** src/render/vfx/forceParticleFlow.js, scripts/check-retail-boot.mjs, test/check-retail-boot.test.mjs, scripts/gate-show-route.mjs, test/gate-show-route-eval.test.mjs, test/gate-show-route-fixtures.test.mjs, scripts/check-game-playable.mjs, test/check-game-playable-lock.test.mjs; plus 15 named functions, sections or rows (see each job's `deletes`).

### Wave 13: One at-rest fact; CI runs the gate
7 jobs, 605 builder-minutes, lane-minutes 3,490 to 3,845; replay: SIM-8.

- **Goal:** Wake before solve and publish sleep transitions (SIM-8); activity membership and far actors run on the journal (SIM-9, SIM-10); a hit is a captured fact listeners never change (SIM-18); CI runs the landing gate and the whole archive, and the competing gates go (GATE-16); a sector crossing commits whole or not at all (LIFE-49).
- **Jobs:** SIM-18 A hit is a captured fact that listeners read and never change; SIM-19 Bolt readers use the store's ordered span; SIM-8 One at-rest fact: wake before solve, publish sleep transitions; GATE-16 CI runs the landing gate and the whole archive; delete the competing gates; LIFE-49 Sector crossing commits whole or not at all; SIM-9 Activity membership runs on a journal and a deadline wheel; SIM-10 Far actors follow membership transitions.
- **Exit:** SIM-8: a moving shot, tether, collapsing support and old save miss no first contact; the first CI run on master shows `gate` green.
- **Deletes:** scripts/check-ci-report.mjs, test/check-ci-report.test.mjs, scripts/check-all.mjs, scripts/check-gate-reachability.mjs, scripts/lib/ciGateGraph.mjs, test/gate-reachability-contract.test.mjs, scripts/check-clean-build.mjs, scripts/SCRIPT_TIERS.md, docs/VALIDATION_WORKFLOW.md; plus 15 named functions, sections or rows (see each job's `deletes`).

### Wave 14: One lifecycle owner; the second compile pass goes
13 jobs, 1,255 builder-minutes, lane-minutes 3,645 to 4,130; replay: SIM-16.

- **Goal:** One lifecycle owner and one state.mode writer (LIFE-51); quit to title disposes the session (LIFE-50); every fracture piece producer pays through the ledger (SIM-16); the renderer's opening-ladder closures and the second compile and warm passes go (LOAD-18, LOAD-21); declared wakes replace idle probes (SIM-2).
- **Jobs:** LIFE-48 One seat assignment with a life barrier; SIM-23 Sense: one range gather per occupied wing; SIM-20 Store-owned bolt life and dense flight; LIFE-50 Quit to title disposes the session; session.kind decides saving; SIM-16 Every piece producer pays through the fracture ledger; FX-22 Hold per-session audio in one object replaced at the session boundary; LOAD-18 Delete the renderer's opening-ladder closures; GATE-18 Every check script becomes an owner case, a journey row, a hand tool, or is deleted; SIM-2 Declared wakes replace idle probes; FX-19 Remove the always-true ORRERY skin branches and overridden legacy chrome; LOAD-21 Delete the second compile and warm passes; LOAD-33 One prefetch call for Adventure and the menus; LIFE-51 One lifecycle owner and one state.mode writer.
- **Exit:** LOAD-21: none of the deleted warm symbols on the flight route, and one release run shows no program linked after the veil from those passes; SIM-16 re-record.
- **Deletes:** scripts/bughunt-sweep.mjs, src/render/openingEffectWarm.js, src/render/deferredAdventureStock.js; plus 39 named functions, sections or rows (see each job's `deletes`).

### Wave 15: Plain bolts leave the entity list; hulls from packages
7 jobs, 645 builder-minutes, lane-minutes 3,745 to 4,275; replay: SIM-21.

- **Goal:** Plain bolts leave the entity list, with promote-on-grab for telekinesis (SIM-21); hulls instantiate from cooked packages and runtime composition goes (LOAD-26); the pipelineReadiness opening ladder goes (LOAD-19); tests check behaviour, and pure-text tests are deleted (GATE-17).
- **Jobs:** SIM-24 Helm: one arbitrated request per pilot life; SIM-21 Plain bolts leave the entity list; LOAD-19 Delete the pipelineReadiness opening ladder and the authored-queue opening holds; FX-4 Make the Works board renderer-agnostic on main-renderer settings; GATE-17 Tests check behaviour: delete pure-text tests, rewrite the named pins; FX-20 Give the Swarm HUD one owner; LOAD-26 Instantiate hulls from cooked packages; delete runtime composition and stand-ins.
- **Exit:** test/projectile-flight.test.mjs plus an old-save fixture with live bolts green; SIM-21 re-record.
- **Deletes:** test/feel-bars-contract.test.mjs, scripts/check-vision-assertions.mjs, scripts/check-perf-budget-contract.mjs, scripts/check-render-hotpath-contract.mjs, design/overhaul/15_RED_TESTS.txt, src/render/authoredUpgradePolicy.js; plus 19 named functions, sections or rows (see each job's `deletes`).

### Wave 16: Zero pop-in, one context, residencyManager.js deleted
24 jobs, 2,295 builder-minutes, lane-minutes 3,845 to 4,845; replay: SIM-12.

- **Goal:** SpatialHash retires (SIM-12, SIM-13); the byte ledger becomes authoritative and residencyManager.js (12,841 lines) is deleted (LOAD-35); an exact pop-in gate on both doors and the jump (LOAD-36); Works and ship previews draw through the UI stage and the extra WebGL contexts go (FX-5, FX-6, FX-7); one LOD selector per life (DRAW-28); global keys register with the input router and the row locks at 0 (TIME-25); the Play pin moves only to a release-gate-green build (GATE-23).
- **Jobs:** SIM-25 Routes submit to the pilot resolver; SIM-12 Retire SpatialHash: core, combat and AI callers; TIME-25 Global key listeners register with the input router, batch 2 (menus, station, asteroid, boot), and lock the row at 0; STRUCT-5 Retire the overhaul program pages after one salvage read; SIM-13 Retire SpatialHash: remaining readers and the class; LOAD-22 Delete the opening admission helper modules; DRAW-18 Draw arena scenery through the static cells; FX-5 Draw Works through the UI stage and delete its second WebGL context; GATE-19 package.json keeps about 30 entry commands; LOAD-23 Delete per-draw readiness checks and holds; FX-7 Draw ship previews through the UI stage; DRAW-26 Delete the dead vendored draw paths; LOAD-28 Instantiate static and prop packages; retire packageCpuDetach.js; LOAD-34 Sectors swap place sets behind the jump; GATE-24 One coherent player graph in the release build; DRAW-29 Reuse the visible list across an explicit pass graph; FX-6 Compile Works programs with the release set and delete the Works-only warm pass; LOAD-30 Cull from cooked bounds; DRAW-28 Use one LOD selector per life; LOAD-35 Make the byte ledger authoritative and delete residencyManager.js; LOAD-36 Exact pop-in gate on both doors and the jump; GATE-23 The Play pin moves only to a release-gate-green build; DRAW-17 Move partsLibrary's authored instance pools onto the two paths; LOAD-24 Remove the vendored three.js draw-deferral patches.
- **Exit:** `git grep -n SpatialHash -- src` returns nothing; `git grep -n "new THREE.WebGLRenderer" -- src` shows only the main renderer; LOAD-36's rows pass on the release gate. **RC-E** (section g).
- **Deletes:** design/overhaul/11_ORDER_OF_WORK.md, design/overhaul/14_PERF_HANDOFF.md, design/overhaul/14_PERF_PLAN.md, design/overhaul/17_AGENTIC_CAMPAIGN.md, design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md, design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md, design/overhaul/20_POLISH_PASS_HANDOFF.md, design/overhaul/21_ONE_OWNER_PLAN.md, design/overhaul/22_UNIFIED_SYSTEMS.md, design/overhaul/23_BACKEND_PROGRAM.md, design/overhaul/24_FINISH_PROGRAM.md, design/overhaul/25_FIRST_HOUR_PLAN.md, design/overhaul/27_DUPLICATE_SYSTEMS.md, design/overhaul/29_MATURITY_MAP.md, design/overhaul/30_SHOW_RUN_SHEET.md, src/core/spatialHash.js, test/spatial-hash-coherence.test.mjs, test/fb-spatial-hash-gate.test.mjs, src/render/openingSubmissionPlan.js, src/render/runtime/openingAdmissionPlanning.js, src/render/openingAdmission.js, src/render/asyncAdmission.js, src/render/bodyAdmissionFamilies.js, test/opening-submission-plan.test.mjs, src/render/arenaSets/foundryStaticIndexPrefix.js, src/render/scenarioPropBatching.js, test/scenario-prop-opaque-batches.test.mjs, test/scenario-prop-merge-attributes.test.mjs, src/render/leanDrawProof.js, src/render/compiledWorldDrawCommands.js, scripts/lib/depthNormalReplay.mjs, test/compiled-world-draw-commands.test.mjs, src/render/packageCpuDetach.js, src/render/sectorArchetypeBank.js, src/render/instanceLayer/sectorResidency.js, src/render/hlod.js, src/render/residencyManager.js, src/render/instanceChunkSubmitPolicy.js, src/render/materialBatchKey.js; plus 58 named functions, sections or rows (see each job's `deletes`).

### Wave 17: Finish the registry and sweep the resets
29 jobs, 2,625 builder-minutes, lane-minutes 4,375 to 5,445.

- **Goal:** Rock, deck, structure, glass, emissive-trim and remaining lit-world materials resolve through the registry, with a no-material-after-reveal assertion (DRAW-19 to DRAW-25); system and page reset code is classified and deleted (LIFE-52 to LIFE-61); one memory and upload plateau gate (LOAD-37); entity walks go to entityQuery lanes (SIM-28, SIM-30); partsLibrary.js is cut by owner (STRUCT-22); duplicate performance and process documents retire (STRUCT-6).
- **Jobs:** STRUCT-6 Retire the duplicate performance and process documents; STRUCT-7 Fleet packets are generated from rows; tracked terminal packets retire by exact path; LOAD-37 One memory and upload plateau gate; LIFE-56 Classify and delete system reset code: src/systems n-r; LIFE-57 Classify and delete system reset code: src/systems s (including spectrum/); DRAW-20 Resolve glass and emissive-trim materials through the registry; LIFE-53 Classify and delete system reset code: src/systems a-c; STRUCT-29 Range flight drills run on the game simulation; LIFE-54 Classify and delete system reset code: src/systems d-h; DRAW-19 Resolve rock, deck and structure materials through the registry; LIFE-55 Classify and delete system reset code: src/systems i-m; STRUCT-30 Range rope rungs on the real rope, under the F ruling; DRAW-22 Sample texture pages in the family shaders; LOAD-31 Size instance ranges from the place set at load; LIFE-58 Classify and delete system reset code: src/systems t-z; LIFE-59 Classify and delete reset code: features (worker) and worker misc; DRAW-24 Add a registry ratchet and a no-material-after-reveal assertion; DRAW-15 Put debris, wreck and pickup draws on the same bindings; DRAW-23 Generate the program table from the registry; DRAW-25 Move the remaining lit-world materials and shader hooks into the registry; SIM-28 The entity index is total; fallback walks go; walks are ratcheted; LIFE-61 Page reset listeners move to session:started (batch 2 of 2); STRUCT-32 Delete the orphan modules GATE-4 lists: simulation, data and runtime half; TIME-15 Render presenters and private render clocks read the frame record; SIM-30 Remaining system walks iterate entityQuery lanes; STRUCT-22 partsLibrary.js cut by owner; test probes leave the shipping module; GATE-21 Delete the scripts nothing references; LIFE-60 Page reset listeners move to session:started (batch 1 of 2); LIFE-52 Delete plant reset subscriptions.
- **Exit:** DRAW-24: a material constructed after a simulated reveal is counted, and in dev it throws naming its site; the check-arch lit-world row falls.
- **Deletes:** design/program/ASSET_PERFORMANCE_PROGRAM.md, design/program/ENGINE_PLAN.md, design/program/SPEED_CHECKLIST.md, docs/PERFORMANCE_AUDIT_PLAYBOOK.md, docs/agentic-development/PERFORMANCE_GOVERNANCE.md, design/graphics-sprints/PERF_AUDIT_VALIDATION.md, plans/first-hour/design/performance-review-handoff.md, design/perf/DEMO_PERF_LEDGER.md, design/perf/PERF_2026_10_14.md, design/perf/PERF_BUDGET.md, design/perf/PERF_OPTION_SPACE.md, design/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md, design/perf/STRUCTURAL-HORIZON.md, design/perf/TABLE_AUTHORITY_PLAN.md, design/program/fleet/packets/AST-X1-free-run.md, design/program/fleet/packets/AST-X2-load.md, scripts/check-release-soak.mjs, scripts/check-release-soak-browser.mjs, scripts/check-release-soak-electron.mjs, scripts/soak-runloop.mjs, scripts/scratch-genie-packets.mjs, scripts/scratch-genie-probe.mjs; plus 35 named functions, sections or rows (see each job's `deletes`).

### Wave 18: Carve the giants
13 jobs, 1,175 builder-minutes, lane-minutes 5,395 to 5,775.

- **Goal:** With every other owner of each file landed, renderer.js becomes the host (STRUCT-21), vfx.js and audioSystem.js split by owner (FX-23 to FX-25), hud.js helpers leave the HUD host (STRUCT-25); orphan modules and the dead flight model go; the closing documentation sync (STRUCT-31).
- **Jobs:** STRUCT-17 The dead flight model goes; flightDynamics keeps only the flight profile; STRUCT-26 crucible.js: per-section mounts, the results screen and the door model leave the lobby method; FX-23 Split vfx.js: world cues and line presentation; STRUCT-21 renderer.js becomes the host; FX-25 Split audioSystem.js by owner; STRUCT-25 hud.js pure helpers leave the HUD host; FX-24 Split vfx.js: combat and event effects; STRUCT-33 Delete the orphan modules GATE-4 lists: UI, render and audio half; STRUCT-19 Run-kind codemod: one scripted commit at a quiet point; SIM-29 Plant systems iterate entityQuery lanes; STRUCT-34 Docs, briefs and rows name the surviving commands after GATE-19; SIM-31 Walks outside src/systems iterate entityQuery lanes; STRUCT-31 Closing sync: engine pages and orientation match the landed foundation.
- **Exit:** Each carve: world-stills pixel-identical and the file's check-arch size ceiling lowered; FX-23 leaves vfx.js at least 5,000 lines shorter.
- **Deletes:** scripts/check-helm-leash.mjs, scripts/flight-lab-sim.mjs; plus 18 named functions, sections or rows (see each job's `deletes`).

### Wave 19: Test archive triage; the archive is required
10 jobs, 810 builder-minutes, lane-minutes 5,730 to 6,000.

- **Goal:** The never-run test archive is triaged in eight groups (GATE-20a to GATE-20h): run once in CI, a red that is not a live first-hour bug is deleted with one line of reason; then the archive becomes required in CI (GATE-22). LIFE-62 deletes the game:newGame alias and the save:restoring emit.
- **Jobs:** LIFE-62 Delete the game:newGame alias and the save:restoring emit; GATE-20a Archive triage: core, sim and runtime tests; GATE-20b Archive triage: save, data, localization and story tests; GATE-20c Archive triage: combat, AI and physics tests; GATE-20d Archive triage: systems tests, owners a to l; GATE-20e Archive triage: systems tests, owners m to z; GATE-20f Archive triage: render tests; GATE-20g Archive triage: UI tests; GATE-20h Archive triage: audio, features, tooling and tests importing no src; GATE-22 The archive becomes required in CI.
- **Exit:** The CI run on master is green in both jobs, and a planted red test fails the archive job. **RC-F** (section g).
- **Deletes:** no whole files; plus 5 named functions, sections or rows (see each job's `deletes`).

**Critical path** (5,200 min, 52 jobs): LIFE-1 > TIME-6 > TIME-8 > TIME-9 > TIME-10 > TIME-11 > TIME-12 > TIME-16 > TIME-17 > LOAD-7 > LOAD-9 > LOAD-15 > LOAD-11 > LOAD-16 > DRAW-8 > DRAW-27 > DRAW-9 > DRAW-10 > LIFE-8 > LIFE-22 > LIFE-25 > LIFE-26 > LIFE-27 > LIFE-28 > LIFE-35 > LIFE-43 > LIFE-45 > LIFE-46 > LIFE-47 > LIFE-49 > LIFE-50 > LOAD-18 > LOAD-21 > LOAD-19 > LOAD-26 > LOAD-22 > LOAD-23 > LOAD-28 > DRAW-28 > DRAW-17 > DRAW-20 > DRAW-19 > DRAW-22 > DRAW-24 > DRAW-25 > TIME-15 > LIFE-60 > FX-23 > FX-24 > STRUCT-31 > GATE-20a > GATE-22.

## (e) Operating model

**Workers.**
- **Ember** (seats ember11, ember11b) takes the mechanical work: moves, deletes, codemods and fixture ports. 17 jobs are marked `ember`.
- **DeepSeek V4.1 Flash** (seats deepseek, deepseek2) takes bounded judgement: triage, ports that need a decision and test rewrites. 97 jobs are marked `deepseek`.
- **Codex GPT-6.3 Astra at high reasoning** is the builder. It runs 111 `astra-high` jobs and 37 `astra-high+subagents` jobs.
  - It hands mechanical slices to Ember and judgement slices to DeepSeek with `node scripts/fleet/run.mjs <ID>-sub-<n> deepseek|deepseek2|ember11|ember11b --timeout-min=40`, at most 2 at once.
  - It owns and checks the result, and commits by path tagged `[FND:<id>]`.
- **xhigh reasoning** is for planning only: the lead's design call before a wave, never a build.
- **The advisor and Codex are oracles.** They answer the open questions below and review design calls; they do not build.
- **FX-12** (shader-side particle ageing) is the one `specialist` job. The lead gives it to the strongest available 3D builder.

**Concurrency decision.**
- **4 builder seats at once.** A seat is one running job, whatever its worker: a job marked `ember` or `deepseek` runs directly on that seat, and an Astra job runs there with its subagents. The list is throughput-bound: 2 seats finish in about 11,885 lane-minutes, 3 in 7,970, 4 in 6,000, 5 in 5,735 and 6 in 5,650. A fifth seat buys about 4% and costs machine stability.
- **Why 4 and not FND-ASTRA-2's two writers.** Its cap guarded against two builders editing one file. Here every shared file is ordered by a dependency, so seats three and four cannot collide. The real limits are the heavy-test slot and the process cap below, and 2 seats would double the program to about 11,885 lane-minutes.
- **Disjoint files.** Any two open jobs that own the same file are ordered by a dependency (checker X3), so two builders never write one file.
- **Subagents and slots.** Each seat runs at most 2 subagents, and at most 4 subagents run machine-wide. That keeps the machine at 8 agent processes or fewer (4 builders plus 4 subagents), the cap the laptop holds. A builder whose subagent would be the fifth does the slice itself. Heavy tests take the single machine-wide own-tree slot (`node scripts/test-kit/own-tree.mjs --own=<files> -- <cmd>`). Anything that boots goes through `node scripts/fleet/game-lock.mjs run -- <cmd>`. Never two games.
- **One replay-moving job at a time.** There are 13 open ones, at most one per wave. Each is followed by a 20-minute hold while the lead re-records the goldens; non-moving jobs keep running beside it.
- **One integrator writes shared outputs.** The lead runs `npm run generate` (GATE-6) for every generated output and tightens ratchets once per wave. These row registries do not order jobs: scripts/engine/ratchets.json, package.json, src/ui/gameGraphModules.js, test/src-reachability.baseline.json, plans/first-hour/fh2-jobs.json. A builder adds only its own rows there and commits them with `bash scripts/fleet/own-commit.sh commit --as=<id>`; The jobs that rewrite one of these files whole (GATE-4, GATE-5, GATE-19, STRUCT-1) stay ordered by a dependency against every other writer of that file.

**The landing gate.**
- **Builder, per job:** its own `check` through own-tree; `npm run -s check:sim:quick` if it touches the simulation; behaviour-lock in `.devshots/lock/<id>` if it can move replays; a commit by path.
- **Lead, per landed job:** `npm run gate` at landing depth. Today it runs everything in 711.6 s (export 221.9, contracts 42.5, sim-47a 44.5, retail 141, player-bundle 241.9); GATE-3 moves retail and bundle to release depth.
- **Lead, per wave:** the re-record after the replay job, `npm run gate -- --release`, and the 20-repeat `npm run check:sim`.
- **Never landed:** a red gate, a deletion still in HEAD, or a job without its receipt. One fix round, then commit what is right or revert.

**The one work list.**
- Each foundation domain has one assignment in [fh2-jobs.json](../fh2-jobs.json). Each part carries its design, files, check, verifier repairs, budget and seat. The gate checks its `deletes` against the committed tree. The `builtButOff` entries preserve the catalogue numbers and completed commits.
- `node plans/first-hour/fh2-status.mjs --parallel=4` forecasts independent parts across domains. `node scripts/fleet/fnd-next.mjs 20` accounts for live FND runs and queue leases. Both respect `serialOn` for replay writers and shared paths.
- `node scripts/fleet/fnd-packet.mjs STRUCT-2 --dry-run` prints a packet with current callers. Omit `--dry-run` to write the packet and print the queue line.
- New findings become rows, never documents.

## (f) Documents

**Retired whole** (65 entries from the domain plans; each retires in the job named in its domain plan, after a one-pass salvage of anything still true into a job or a page that stays):

docs/VALIDATION_WORKFLOW.md; scripts/SCRIPT_TIERS.md; test/tiers/fast.txt; test/tiers/route.txt; test/tiers/reference.txt; design/overhaul/15_RED_TESTS.txt; .devshots/accept-1213/ledger-accept.mjs; design/program/fleet/packets/AST-X2-load.md; design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md; design/graphics-sprints/PERF_AUDIT_VALIDATION.md; plans/first-hour/briefs/fh2-departure-actors.md, fh2-departure-join.md, fh2-departure-partition.md, fh2-departure-progress.md, fh2-departure-receipt.md, fh2-departure-release.md, fh2-departure-replay.md, fh2-departure-submit.md, fh2-departure-ticket.md, fh2-departure-turn.md; plans/first-hour/briefs/fh2-resident-breaks.md, fh2-resident-cinder.md, fh2-resident-closure.md, fh2-resident-course.md, fh2-resident-dock.md, fh2-resident-epoch.md, fh2-resident-link.md, fh2-resident-pool.md, fh2-resident-raider.md; plans/first-hour/briefs/fh2-perf-program-table-gate.md, fh2-perf-program-table-live-veil.md, fh2-perf-program-table-veil-compile.md, fh2-perf-program-table-veil-feed.md; plans/first-hour/briefs/fh2-picture-arrival.md, fh2-picture-lod.md, fh2-engine-render-ship-lod-family-tiers.md; plans/first-hour/briefs/fh2.engine-render.archetype-load-step.md, fh2.engine-render.archetype-table-cook.md, fh2.engine-render.draw-guards-delete.md, fh2.engine-render.in-flight-build-queue-delete.md, fh2.engine-render.load-step-hooks.md, fh2.engine-render.readiness-dead-lines-delete.md, fh2.engine-render.residency-fold.md, fh2.engine-render.residency-fold-rest.md, fh2.engine-render.resident-actor-templates.md, fh2.engine-render.ship-lod-all-hulls.md; plans/first-hour/briefs/fh2-perf-display-clock.md; plans/first-hour/briefs/fh2-perf-display-clock-main.md; scripts/check-one-world-clock.mjs and scripts/one-world-clock-inventory.mjs; .devshots/foundation/CLAUDE-draft.md Layer 6 items S1-S9; plans/first-hour/briefs/fh2-x-system-table.md; plans/first-hour/briefs/fh2.engine-sim.37-schedule-one-file.md; plans/first-hour/briefs/fh2.engine-sim.38-cadence-one-source.md; plans/first-hour/briefs/fh2.engine-sim.30-dormant-owners-hoist.md; plans/first-hour/briefs/fh2.engine-sim.30b-dormant-owners-three.md; plans/first-hour/briefs/fh2-x-rest-wake.md; plans/first-hour/briefs/fh2-x-one-brain.md; plans/first-hour/briefs/fh2.engine-sim.11-projectile-store.md; plans/first-hour/briefs/fh2.engine-sim.11a-bolt-flight-columns.md; plans/first-hour/briefs/fh2.engine-sim.11b-bolt-scalars-in-columns.md; plans/first-hour/briefs/fh2.engine-sim.11c-bolt-combat-scalars-in-columns.md; plans/first-hour/briefs/fh2.converge.hit-bridge-damage-packets.md; plans/first-hour/briefs/fh2.converge.hit-bridge-damage-packets-b.md; design/program/fleet/packets/CX-fh2-engine-sim-11c.md; design/program/fleet/packets/CX-fh2-engine-sim-a1-land-pr1365.md; design/overhaul/11_ORDER_OF_WORK.md; design/overhaul/14_PERF_HANDOFF.md; design/overhaul/14_PERF_PLAN.md; design/overhaul/17_AGENTIC_CAMPAIGN.md; design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md; design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md; design/overhaul/20_POLISH_PASS_HANDOFF.md; design/overhaul/21_ONE_OWNER_PLAN.md; design/overhaul/22_UNIFIED_SYSTEMS.md; design/overhaul/23_BACKEND_PROGRAM.md; design/overhaul/24_FINISH_PROGRAM.md; design/overhaul/25_FIRST_HOUR_PLAN.md; design/overhaul/27_DUPLICATE_SYSTEMS.md; design/overhaul/29_MATURITY_MAP.md; design/overhaul/30_SHOW_RUN_SHEET.md; design/program/ASSET_PERFORMANCE_PROGRAM.md; design/program/ENGINE_PLAN.md; design/program/SPEED_CHECKLIST.md; docs/PERFORMANCE_AUDIT_PLAYBOOK.md; docs/agentic-development/PERFORMANCE_GOVERNANCE.md; design/graphics-sprints/PERF_AUDIT_VALIDATION.md; plans/first-hour/design/performance-review-handoff.md; design/perf/DEMO_PERF_LEDGER.md; design/perf/PERF_2026_10_14.md; design/perf/PERF_BUDGET.md; design/perf/PERF_OPTION_SPACE.md; design/perf/PERF_TOP10_AND_BACKLOG_2026-09-13.md; design/perf/STRUCTURAL-HORIZON.md; design/perf/TABLE_AUTHORITY_PLAN.md; plans/first-hour/catalog/built-but-off.md; design/program/fleet/packets/AST-X1-free-run.md.

**Rewritten in place, not retired** (13; the file stays and the named part changes in the job given):

design/program/engine/INVARIANTS.md I18 sentence 'A family is ready only after a fenced touch draw' (rewritten to the link-gate plus clean-hidden-frame rule; the docs domain applies it); plans/first-hour/fh2-jobs.json display-time assignment (superseded by TIME; TIME-2 marks it); design/program/engine/INVARIANTS.md §9 row I2 display-slaved target tick text (rewritten in TIME-2); design/program/engine/TARGET.md step 3 'The display supplies the target tick' (rewritten in TIME-2); src/features/derelictExpedition/INTEGRATION.md (FRESH_RUN_SYSTEMS and resetRunState instructions, rewritten in LIFE-62); src/features/salvageOutfits/INTEGRATION.md (same); src/features/salvageTender/INTEGRATION.md (same); src/features/shipbreakingYard/INTEGRATION.md (same); src/features/stormChase/INTEGRATION.md (game:new and game:newGame listener instructions, rewritten in LIFE-62); src/features/rigWorkshop/README.md (fresh-run reset section); src/runtime/AGENTS.md (runtime lifecycle description, updated to sessions in LIFE-62); src/save/AGENTS.md (file map, updated for the four carved modules in LIFE-2); INVARIANTS I16 BatchedMesh ban (corrected rather than retired: BatchedMesh is the crowd carrier; the docs domain applies the change).

**Also superseded by this program:** .devshots/foundation/FND-ASTRA-1-runtime-foundation.md, FND-ASTRA-2-code-foundation.md, CLAUDE-draft.md and FND-BUILD-RULES.md. Their jobs and rules live here and in [fh2-jobs.json](../fh2-jobs.json).

**Stay:**
- Agent rules: AGENTS.md and CLAUDE.md.
- The game and rulings: design/overhaul/00_RULINGS.md, 01_THE_GAME.md and 10_ENGINE.md.
- Engine pages: design/program/engine/TARGET.md and INVARIANTS.md (rewritten to today's code in STRUCT-2, closing sync in STRUCT-31).
- Plans: plans/first-hour/PERFORMANCE-PLAN.md, plans/first-hour/README.md and fh2-jobs.json.
- Docs: ARCHITECTURE.md, docs/ORIENTATION.md, docs/MODULE_MAP.md, docs/TASK_ROUTER.md, docs/COMMON_BUGS.md, docs/systems/, docs/UI_VISUAL_ITERATION.md and design/frontend/STATION_STANDARD.md.
- Save design: .devshots/foundation/SAVE-STANDARD.md, until it is folded into docs/systems/.
- This page, until STRUCT-31.

**Already done and not re-planned:**
- the gate and the replay floors: GATE-1 and GATE-2;
- loading: LOAD-3 (the film owns the frame behind the veil) and LOAD-4 (Play Again 2.1 to 2.8 s);
- saves: SAVE-2 (no live resource-id writes during capture) and SAVE-3 31bba2f40ab (Adventure saves protected from Swarm);
- flight and worker: FIX-CONTINUE-1 9ce06356ba9, F-AIM-1 (aim over the HUD), SIM-WORKER-1 51c3d1d5bc8 (restore versus stall);
- draw: DRAW-1 991c667e336 (crowd carrier), PERF-SWARM-1 155057c2748 (range publisher), AST-W8 ef6f0d19635 (material block);
- simulation: the one system table bcae4d7a646 and one cadence source daf51c2e0b8;
- HUD: PERF-HUD-1 7bc4c280623 (forced layout reads at 0).
Each domain's `alreadyDone` in domains.json lists the rest.

**Open questions for the oracles** (57 in domains.json; the ones that change a wave):
- GATE: should Play Again keep the same seed or take a fresh one? This is an owner design call; restart equivalence compares against whichever is chosen.
- GATE: should every landing also include the retail build, or only the per-batch release depth? The plan chooses per batch.
- LOAD: is a Swarm place one room? What are the byte budgets per place and preset on a shared-memory iGPU?
- TIME: once the stalls are gone, should the worker keep a bounded lead over the presented tick, or stay free-running?
- LIFE: in-realm sessions, or a fresh worker realm per run? Should Electron require cross-origin isolation?
- DRAW: can every hull stay at lod0 in normal Swarm framing on the iGPU at 60 fps?
- FX: if Elementary fails on a shipped host, should the engine and Line voices get a WebAudio fallback? Today they are silent.
- SIM: what makes Adventure's busy-yard step p99 158.9 ms? Answer it with one profile before SIM-2.
- STRUCT: should the Range become a lab session on the real simulation? This is an owner design call.

## (g) Release milestones

Each release candidate is built by the lead on this laptop (PowerShell, RC_BUILD_LIMIT_MIN=25) from one landed commit, and goes through these steps:
1. `npm run gate -- --release`;
2. the owner's bug list (the ledger journey: GATE-15's `--journey=ledger` once it lands, the existing ledger run before that);
3. one play of each door;
4. one quiet-machine profile of Swarm round 6 and Adventure flight.

Play (build/player-release.json) is repinned only when all of these are green. A red candidate never moves the pin; the lead writes the fix into a job. From wave 16, GATE-23 enforces the rule mechanically.

| RC | After | About lane-minute | What the owner should feel |
|---|---|---|---|
| RC-A | wave 2 | 670 | F-drill soft-lock gone; autosave never changes the world; no false stall on a long restore. |
| RC-B | wave 6 | 1,975 | One speed everywhere: no camera swing, menus at full rate. Aim and F work over HUD plates. Loading reveals once. |
| RC-C | wave 7 | 2,345 | The first draw-cost step: fewer material switches per frame and a faster Swarm fight. The profile shows whether the registry moved setProgram and material switching (144 ms/s on rc-b0918b9f38cb); if not, the lead makes the next draw call before wave 17. |
| RC-D | wave 11 | 3,475 | Fresh sessions for New Game, Again, Load, Continue and F9: nothing left over from the last run. |
| RC-E | wave 16 | 4,845 | Zero pop-in and no late shaders on both doors and the jump; one WebGL context; the pin rule enforced. |
| RC-F | wave 19 | 6,000 | The program target: 60 fps on both doors at Balanced, no frame over 100 ms, Play Again under 3 s. |
