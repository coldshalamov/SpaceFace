# Performance review handoff (owner request, 2026-12-09)

**What this is.** A review request from the owner. It is not a plan of record and it opens no work
queue. It gives you the owner's goal, the recorded evidence with its sources, a set of performance
ideas with the files and the method for each, a list of defects found in the plans, and the output
the owner wants (section 8).

**What the owner asked for.** Review the ideas. Review the performance plans in the repo. Decide what
to add or change to get the best result. Gameplay performance only: the frame rate during play and
whether the world keeps up with real time. Boot and loading time are out of scope.

**How to read the numbers.** "Recorded" means somebody measured it and the source is named; the date
matters because every frame-time number predates the landings of Dec 8-9. "Projected" means
arithmetic on a recorded breakdown, not a measurement of the finished change. "Verify" marks a claim
this handoff could not confirm.

## 1. Goal

| Number | Release requirement (`design/overhaul/10_ENGINE.md`, "The goal") | What the player feels when it is missed |
|---|---|---|
| Frames per second | 60 at authored quality on the reference machine; no game-caused gap of 50 ms or more | Steering, aiming and reading the fight |
| World pace | at least 0.99x of real time over the worst ten seconds | The game is in slow motion |
| Simulation step | at most 8 ms at p99; 16.7 ms is the line for holding 60 steps a second | Holds and slow motion |
| Input to picture | at most 50 ms p95, 75 ms p99 | Slack controls |

The documents disagree on the target in one place. `design/perf/DEMO_PERF_LEDGER.md` accepts "a
locked, hitch-free 30 fps" where the hardware cannot do 60. The owner's request today is a game that
plays like a released game. Treat 60 fps and full world speed as the goal. Where a change trades one
against the other, name the trade instead of choosing.

**Reference machine.** The owner's laptop is the machine this checkout is on: Intel Core Ultra 7
155U (12 cores, 14 threads), Intel integrated Graphics (device `0x7D45`, driver 32.0.101.8991),
31.5 GB RAM, 1920x1080 at 60 Hz (read from `Win32_VideoController` on 2026-12-09). The spec's
reference workload is a 720p scene, Balanced effects, VSync and a 60 fps ceiling.

## 2. Three budgets, and which one binds

Each frame has three separate limits. A change helps the player only if it moves the one that is
over.

| Budget | Limit | Recorded | Binds on this machine? |
|---|---|---|---|
| Simulation step (worker thread) | 16.7 ms to keep real time; 8 ms p99 goal | 17.8 ms mean, 46 ms p99 in an ordinary round-6 fight | Yes. The world runs slow. |
| Main thread (prepares and submits the frame) | 16.7 ms | 24-45 ms per frame | Yes. This is the frame-rate limit. |
| GPU | 16.7 ms | 20-22 ms colour pass at High, 1080p | No at the default preset, by the ledger's test. Yes at High. |

No single level in section 4 is enough. Level B alone gives full world speed at whatever frame rate
the main thread allows; the only recorded figure is 22-25 frames per second, at High 1080p. Levels C
and D alone give a faster frame rate of a world that still slows down when busy.

## 3. Evidence on record

### 3.1 Simulation step on the quiet reference machine

`design/program/vm-results/lane1-prod-bench.md` at commit `b4fde745950`, Windows/T4 VM, Intel Xeon
8259CL, production build, nothing else running. The folder was deleted as history on 2026-12-13
(`0669158b3d0`); the table lives in git history at its last commit. Read it with
`git show 0669158b3d0^:design/program/vm-results/lane1-prod-bench.md`.

| Scene | Step mean | Step p99 | Max | Steps over 16.7 ms |
|---|---:|---:|---:|---:|
| swarm6 | 17.83 ms | 46.24 ms | 127.6 ms | 1779 of 3600 |
| swarm12 | 19.89 ms | 49.32 ms | 128.1 ms | 2728 of 3600 |
| adventure | 20.27 ms | 43.72 ms | 60.0 ms | 3099 of 3600 |

swarm6 breakdown (mean ms per step; indented rows are inside the row above and must not be added):

| Row | ms | Note |
|---|---:|---|
| physics | 4.469 | of which Rapier's own `world.step` is about 0.95 |
| tacticalAI | 4.328 | think 1.950, apply 0.928, sensorBatch 0.927 |
| fields | 1.136 | |
| reply tail | 3.08 | the worker's reply after the step systems: vitals, domain diffs, events, spawn and ack lists |
| everything else | about 4.8 | weapons, flight, actions and about fifty small systems |

Scene facts at swarm6: 398 entities, 15 ships, 392 physics bodies of which 93 dynamic.

### 3.2 Simulation step on this machine, quiet

`.devshots/sim-bench/swarm6.json` (2026-12-08 16:48). Use the proportions, not the absolute numbers.
Step mean 11.67 ms, p95 20.26, p99 35.39, max 89.4; 407 of 3600 steps over 16.7 ms, 45 over 33 ms.
tacticalAI 3.33, physics 2.72, fields 0.80, weapons 0.48, flight 0.46, actions 0.35, 52 other
systems 2.16, of which the named reply rows are 0.53 (`lane.reply.vitals` 0.22, `lane.reply.domains`
0.29). A further 1.37 ms sits outside every timed system. Allocation 1.63 MB per tick; garbage
collection 124 pauses a minute, 3.5 ms each.

`.devshots/sim-bench/swarm12.json` (2026-12-08 20:00) was taken while the machine was heavily
loaded (mean step 77.6 ms). Proportions only: physics 40%, tacticalAI 29%, and inside physics
`physics.post.sweepProjectiles` is half.

### 3.3 Main thread

`design/perf/DEMO_PERF_LEDGER.md` (2026-11-07/08, this machine, 1280x720):

- "The frame is CPU/submit-bound, not fill-bound": `drawPreparedFrame` 15.75 ms, `prepareFrame`
  8.19 ms, `setProgram` 5.72 ms, at 152 draws and 86.7 program switches per frame.
- Resolution is not the lever here. In one session a 2.25x pixel cut moved render p95 by about
  1 ms, inside the noise: 0.90 scale 34.1 ms p95, 0.75 scale 37.0, 0.60 scale 36.4.
- Last accepted state in the ledger: a native 1832x973 buffer, bloom 2 levels, particles medium, a
  30 fps cap, presentation p95 24.4-25.8 ms against a 33.3 ms budget.

`design/overhaul/10_ENGINE.md`, "Current state", at High 1920x1080 on the same Intel GPU:

- Round 6: 22.0-24.6 world frames per second (about 41-45 ms per frame); world pace 0.908-0.979x.
- Round 12: world pace 0.62-0.75x; the main-thread task averaged 100.41 ms, of which 49.13 ms before
  `drawPreparedFrame`, 28.14 ms inside it and 23.15 ms after it.
- The active Round 6 draw census averaged 42 colour draws and about 39,000 triangles per frame.

### 3.4 GPU, High preset only

`design/overhaul/10_ENGINE.md`, High 1920x1080, Intel `0x7D45`:

- Scene colour pass 19.79-21.65 ms; whole graph 25.6-32 ms (composite 3.37, normals 2.53, AO 1.98).
- Round 12 omissions from a 15.69 ms colour pass: 12.55 with the 18 deck draws suppressed, 11.39 with
  the 68 actor-root draws suppressed. About 11 ms is neither deck nor actors and is unattributed.
- Sun shadow maps cost +14.6 ms on this GPU (`src/core/videoSettingsDefaults.js:144`).

No GPU number exists for the low or medium preset, which is what this machine runs by default.

### 3.5 Graphics presets

`src/core/videoSettingsDefaults.js`: `low` (:95), `medium` (:121, the default), `high` (:147),
`igpu60` (:173), `phone` (:201), `integrated` (:229, opt-in). `low`, `medium`, `igpu60`, `phone` and
`integrated` have no sun shadows and no render graph. Only `high` has both. Every launch resolves to
one fixed Manual preset (`src/core/graphicsProfileBootstrap.js`; `renderer.js:11465`), and an
integrated GPU maps to `low` (`autoWebQualityPresetForGpu`). The documents' "60 fps on the owner's
laptop" claims are at preset low (`design/overhaul/04_SWARM.md:197`,
and CX-054 in git history).

**Verify:** launch once and read Settings > Video for the preset and frame cap this machine actually
gets. It decides how much of Level E matters here.

### 3.6 What is stale

- No frame-time measurement exists after the 720p render landed on 2026-12-08
  (`fh2-engine-render-frame-contract-one-cap`). Its checks were settings resolution and two stills;
  its acceptance did not include a frame rate.
- The ledger's main-thread numbers predate the state-sorted opaque queue (landed 2026-11-20,
  `src/render/opaqueStateSort.js`), the lean passes and the one-table work.
- `node scripts/engine/read-proof.mjs` found no saved session with a proof record on 2026-12-09.

## 4. The ideas, by level of work

Each item lists the planned jobs that cover it, the files, the method, the basis for the gain, the
risk and its check, and what the plan is missing. Brief paths are under `plans/first-hour/briefs/`.
Job fields (kind, wave, budget, dependencies, files) are in `plans/first-hour/fh2-jobs.json`.

### Level A: hours. Already designed, mostly already written

**A1. Land the first stage of the row-based enemy brain.**

- Jobs: `fh2-engine-sim-a1-land-pr1365` (rebuild, wave 1, 90 min, depends on nothing; brief
  `fh2.engine-sim.a1-land-pr1365.md`). Proof job `fh2-engine-sim-15` (brief
  `fh2.engine-sim.15-ai-event-gate.md`). Design: `rebuild.A-ai-core.md` (947 lines).
- State: PR 1365, branch `lane1/rebuild-a-ai-core`, opened 2026-12-08 07:50 UTC, +713/-229 over 22
  files, open, and GitHub reports it conflicting with master (read 2026-12-09).
- Files: new `src/ai/core/brain.js` (from `src/ai/pack/packBrain.js`), `src/ai/core/steer.js` (from
  `src/ai/pack/contextSteering.js`), `src/ai/core/motor.js`, `src/core/csrGrid.js`,
  `src/data/aiBehaviours.js` (from `src/data/packArchetypes.js`); edits to `src/ai/fodderCohort.js`,
  `src/ai/squadFrame.js`, `src/data/enemyJobs.js`, `src/systems/aiPorts.js` (2,618 lines),
  `src/systems/tacticalAI.js` (1,989 lines), `scripts/bench-sim-fight.mjs`,
  `scripts/sim-crowd-stress.mjs`, and 7 tests.
- Method (the brief's): bring each file to "master plus the PR's change" with a three-way apply
  (`git diff <merge-base> refs/remotes/pr/1365 -- <path> | git apply --3way`); write renamed files
  new and delete the old ones; keep both sides in the bench conflict; `git grep` every removed name
  (`packBrain`, `contextSteering`, `packArchetypes`) and move any caller master added since. Old
  files are deleted in the same commit, behind no switch. Then `sim-15` adds
  `scripts/engine/ai-event-gate.mjs`, which counts `ai:telegraph`, `ai:doctrinePhase`, `ai:flee`,
  damage taken by the player and the round-clear tick on swarm-r1 to r4 and swarm-r12-tape, before
  and after, and fails outside 25%.
- Basis: tacticalAI is 4.33 of 17.83 ms on the reference (24%). The design target is at most 1.0 ms;
  the critic's realistic figure is 1.2-1.8 ms. Projected: about 3 ms off the step.
- Risk: enemy behaviour. Replays move and are re-recorded in the same commit. Adventure saves in
  flight are untouched until stage 3.
- Plan defects: 5.2 and 5.3.

**A2. Shrink the worker's reply tail.**

- Job: `fh2-engine-sim-46` (fix, wave 2, 80 min; brief `fh2.engine-sim.46-reply-residual.md`).
- Basis: recorded 3.08 ms at swarm6 and 4.12 ms at adventure, 17-20% of the step. Definition of the
  tail: `design/program/waste/24-hitch-gc.md`, "What Tail mean ms measures".
- Files: `src/runtime/laneSimulationService.js` (3,695 lines): `projectSimulationTurn` at :3385, the
  `tailMs` stamp at :3534, `collectEntityVitals` at :1010, `diffDomains`; plus
  `src/core/simStepProfiler.js`.
- Method (designed in the brief): vitals visit only entities whose change stamp moved; `diffDomains`
  compares each domain's version before building a diff; events and acks write into reply-owned
  reused buffers; aux rows are built only on detail steps.
- Uncommitted candidate in this checkout, written 2026-12-09: `src/runtime/laneSimulationService.js`
  (13 hunks; the file also carries another writer's two-line `entityIndexLane` edit),
  `test/vitals-pose-table-fed.test.mjs` (5 tests) and `test/vitals-pose-table-fed-live.test.mjs`.
  A body whose pose the shared pose table already writes each frame skips the six pose fields in the
  vitals diff. Result in a 900-tick round-6 fight: rows per tick 4.1 to 0.7, keys per tick 99 to 16,
  dial rows identical, final state hash identical, `check:sim` green. Time gain not measured. It is
  one row of the tail. Decide: fold into sim-46, or drop.
- Risk: none to the fight; publication only. `check:sim` must stay exact.

**A3. Measure where the frame is now.** Nothing in section 4 can be sized honestly until this exists.

- Job: `fh2-engine-render-gpu-frame-split` (build, wave 2, 70 min; brief
  `fh2.engine-render.gpu-frame-split.md`). It is in the job file and not on the schedule page (5.1).
- Files: `src/render/gpuTimers.js` (577 lines, `EXT_disjoint_timer_query`, off in the player build at
  `renderer.js:10979-10982` and on the restore path at :10292-10295), `src/core/hitchRecorder.js`.
- Method: enable the timers at renderer creation; one query per pass (shadow, world, AO, atmosphere,
  bloom, composite) into the 256-slot hitch ring with draw calls, triangles and program count; read
  back two to three frames late by frame sequence.
- With it: one played session to a busy round, then `node scripts/engine/read-proof.mjs` for frames
  per second, world pace, worst frames and the GPU split. For the step, on a quiet machine:
  `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=swarm6 --profile`
  (then swarm12 and adventure).

### Level B: days. The simulation keeps up with real time

**B1. Physics: pay for the solver, not the wrapping.**

- Jobs: `fh2-engine-sim-40` (rebuild, 90 min) and `fh2-engine-sim-41` (80 min); briefs
  `fh2.engine-sim.40-physics-raw-batch-io.md` and `fh2.engine-sim.41-physics-raw-single-body.md`.
- Basis: physics is 4.47 ms at swarm6 on the reference. Rapier's own step is about 0.95 ms
  (`sg02.worldStep`). The rest is JavaScript around it: authority 3.66, preStep 1.06, syncDynamic
  0.64, publish 0.57, readback 0.33 (the last five from the sim-40 brief at swarm12).
- Files: `src/core/rapierBodyIO.js`, whose `readRows`/`writeRows` (:60-138 per the brief) call class
  accessors that wrap each wasm box in a `RawVector` registered with a `FinalizationRegistry`; three
  crossings and garbage per field per body. `src/core/rapierBatchIO.js` (`readPlanar`/`writePlanar`
  at :98) exists, is f32-exact and self-checked, and has no caller (built-but-off row 9).
- Method: `readRows`/`writeRows` go through `rapierBatchIOFor(world)`, the class path staying only as
  the fallback; a test that batch and accessor paths give bit-identical columns for 200 random
  bodies; a test pinning exactly one Rapier `world.step` per tick on the production host.
- Correction: there is one physics step, not two. `physics.worldStep` (`src/core/physics.js:1216`)
  times `owner.step(...)` at :1210, which contains `sg02.worldStep`
  (`src/core/sg02DynamicBodyOwner.js:2140` and `:2145`). The rows are nested.
- Open: a legacy collision-only backend steps its own world at `src/core/physics.js:2787-2808`
  (`this._rapier.syncFromEntities`, `this._rapier.step(dt)`) when `backendWorld` is set, and
  `src/core/rapierCollisionWorld.js` exists. **Verify** whether it runs on the shipping route. No job
  in the job file deletes it (5.8).
- Gain: the brief gives none. Upper bound about 3.5 ms; a realistic first target is 1-2 ms.
- Risk: collisions. Exact replay is the check.

**B2. Bolts as rows in a table.**

- Jobs: `fh2-engine-sim-11` to `-14c` (six jobs, 80-90 min each); briefs
  `fh2.engine-sim.11-projectile-store.md`, `12-projectile-sweep-on-store.md`,
  `13-weapons-spawn-rows.md`, `14-projectile-readers-and-feed.md`, `14b-projectile-feed-and-delete.md`,
  `14c-bolt-readers-audio-render.md`.
- Basis: `physics.post.sweepProjectiles` is 0.44 ms in the quiet local round-6 capture and 13.5 ms in
  the loaded heavy capture. It matters in strong late-game builds.
- Files: new `src/core/projectileStore.js`; `src/core/physics.js` (4,244 lines),
  `src/core/projectileFlight.js`, `src/core/crowdCore/loader.js`, `src/systems/weapons.js`,
  `src/systems/combat.js`, `src/data/swarmRanks.js`, `src/ai/perception.js`,
  `src/systems/mines.js`, `src/systems/impulseCharges.js`, `src/systems/killReplay.js`,
  `src/runtime/laneSimulationService.js`, `src/audio/audioSystem.js`,
  `src/render/vfx/weaponImpactVfx.js`.
- Method (the brief's): typed columns with a free list and a per-slot generation, capacity 512; the
  flight kernel runs over the columns; the sweep runs over the store; guns write rows so a bolt takes
  no entity id; readers move; the old entity path is deleted in job 14. One branch and one PR,
  nothing merged before 14c. Plain bolts and lasers only.
- Risk: hit order and damage attribution. Moves replays; judged "plays the same".

**B3. Force fields ask a per-step grid.**

- Job: `fh2-engine-sim-36` (rebuild, 90 min; brief `fh2.engine-sim.36-fields-membership-grid.md`).
- Basis: fields 1.14 ms on the reference, 0.80 ms locally.
- Files: `src/core/fields/fieldStepAccelerator.js:1145-1200` (`helpers.queryRadius` and per-field
  distance tests, per the brief), `src/core/csrGrid.js` (arrives with PR 1365),
  `src/core/spatialHash.js`.
- Method: build the grid once per step from the pose columns; fields read it; candidates identical
  and iterated ascending by body id. Check: 1,000 random queries equal the old helper.

**B4. Classify activity when a body is born, retires or changes type.** No job exists.

- Basis: `tacticalAI.classify` is 0.52 ms locally, 1.46 ms on the reference adventure scene and 8 ms
  in the loaded heavy capture. `rebuild.A-ai-core.md` item 6 names incremental classification on
  spawn and despawn as the activity owner's next job and asks that the cost be counted honestly.
- File: `ensureActivityClassified`, `src/world/activityRuntime.js:2596`, called each tick at
  `src/systems/tacticalAI.js:838` and timed as `tacticalAI.classify` at :839.
- Method (sketch; the module was not read for this handoff): update one entity's class and the tier
  lists on spawn, retirement and type change instead of rebuilding on a membership change, keeping
  ascending-id order.
- Risk: tier-list order changes a replay. The landed roster job `fh2-engine-sim-29b` already follows
  type changes and is the likely feed.

**B5. Finish the enemy brain.** Stages 2-5 of `rebuild.A-ai-core.md`: jobs `fh2-engine-sim-16` to
`-28b` (18 jobs). The old stack is deleted at `-28b`.

**B6. Swarm stops stepping systems with no Swarm work.**

- Job: `fh2-engine-sim-31` (fix, 80 min; brief `fh2.engine-sim.31-swarm-system-trim.md`).
- Correction: the per-mode system list already exists (`SYSTEM_MODE_DECLARATIONS`,
  `src/runtime/authoritativeSystemManifest.js:842`; `catchupPolicy.partition` builds one queue per
  mode). What remains is a trim: DOM-guarded HUD rows that return at their first line in the worker,
  plants (0.14 ms locally), titles, chronicler, voiceArbiter. Worth about 0.2 ms.
- Rule from the brief: a system leaves a mode only when a test proves its update is a no-op there.
- Also recorded: enemies already decide on a staggered six-tick cadence in production
  (`decisionIntervalTicks`, `src/systems/tacticalAI.js:425`; phased think at :917-920). A slower
  decision rate is not an available saving.

**B7. Garbage.** 1.6 MB per tick locally and 3.5 MB in the heavy capture. Rows and reused buffers
(A1, A2, B1, B2) remove most of it. `fh2-engine-render-sim-garbage` has landed.

**Projected combined:** the step from 17.8 ms to about 9-11 ms mean (AI minus 3, tail minus 2 to 3,
physics minus 1 to 2, fields minus 0.7, bolts minus 0.3 in an ordinary fight). That holds 60 steps a
second on the mean. The p99 of 46 ms is burst work, addressed by the slicing jobs `fh2-engine-sim-45`,
`-47`, `-48`, `-48b`, `-49`, `-61` (45 and 47 have landed).

### Level C: about a week of deletions. The frame stops doing bookkeeping

This is the frame-rate lever: the ledger's ranked bottleneck 1. The lean transport, passes, effects
and presentation are already on by default (`TRANSPORT_LEAN_DEFAULT`, `PASSES_LEAN_DEFAULT`,
`EFFECTS_LEAN_DEFAULT` are `true` at `src/core/renderTable.js:61`, `src/render/leanDrawProof.js:49`,
`src/render/vfx/gpuParticlePool.js:58`), so these are deletions, not builds. Jobs in dependency
order:

1. **The worker publishes each step once.** `fh2-engine-render-worker-single-publish` (brief
   `fh2.engine-render.worker-single-publish.md`). `src/core/wholeSimBrowserWorker.js` writes the pose
   table at :220 and :952 and the render table at :221 and :954. Keep the render table only; delete
   `writePoseTable` (:91), the committed combat frame, and `src/runtime/combatDrawPacket.js`,
   `committedCombatFrame.js`, `combatPicturePublisher.js`. Replay-exact.
2. **The snapshot fence goes.** `fh2-engine-render-fence-delete` (brief
   `fh2.engine-render.fence-delete.md`). Delete `src/render/snapshotFence.js` (2,187 lines),
   `presentationBindMemo.js`, `presentationPublisher.js`; `src/render/worldFrame.js` is the one
   presented clock. Test `test/presented-clock-one.test.mjs`.
3. **Bodies are copied once.** `fh2-engine-render-facade-copy-delete` (brief
   `fh2.engine-render.facade-copy-delete.md`). Delete `src/render/presentationWorld.js` (1,695
   lines) and the facade pose writer at `src/core/simLaneMain.js:1196-1410`
   (`applyPoseFeedToFacade` is at :1340); `syncEntityViews` keeps the closed list of resident actors.
4. **Nothing is built or swapped in flight.** `fh2-engine-render-in-flight-build-queue-delete`
   (brief `fh2.engine-render.in-flight-build-queue-delete.md`). Remove the three
   `enqueueBoundaryUpgrade` call sites in `src/render/partsLibrary.js` (:3320, :3495, :4267); delete
   `src/render/authoredUpgradePolicy.js`; one `bodyDrawn(id)` predicate in
   `src/render/entityMeshVisibility.js`.
5. **The per-draw guards go.** `fh2-engine-render-draw-guards-delete` (brief
   `fh2.engine-render.draw-guards-delete.md`). Delete `installUnreadyDrawGuard` in
   `src/render/bloom.js` (about :1780 and :2260), the `renderBufferDirect` patches and
   `src/render/leanDrawProof.js` (499 lines). 27 lines in `renderer.js` match "unready".
6. **One residency owner.** `fh2-engine-render-residency-fold` (brief
   `fh2.engine-render.residency-fold.md`). 18 modules decide "ready to draw"; fold
   `assetResidency.js`, `startupGpuResidency.js`, `openingGpuAdmission.js`,
   `shadowDepthAdmission.js`, `liveGeometryAdmission.js`, `latePipelineAdmission.js` and
   `textureReadiness.js` into `residencyManager.js` and `contentManifest.js`.
7. `fh2-engine-render-transport-misc-delete` and `fh2-engine-render-lean-gates-delete-render`.

Risk for all seven: the picture only (a body missing, late or wrongly hidden; hover picking). The
fight is untouched. Check for all seven: `node scripts/engine/world-stills.mjs` before and after at
the same seed (a hero ship with lit trim, one rock, one wreck, the Foundry hall, an open-space flight
frame), both PNGs opened; `npm run -s check:sim` exact for job 1; and the A3 frame numbers.

Structural note: every one of these edits `src/render/renderer.js` (37,992 lines) except where noted,
so they run one at a time on one file.

### Level D: one to two weeks. Fewer draws and fewer program switches

Basis: 152 draws and 86.7 program switches cost 15.75 plus 5.72 ms of main thread (ledger,
2026-11-07). The lean passes are recorded as saving "about 65 microseconds of JavaScript per draw per
frame" (built-but-off row 3). Program switches have not been counted since the state sort landed.

1. **Feed the instance layer that is built but unfed.** `fh2-engine-render-instance-table-feed`
   (brief `fh2.engine-render.instance-table-feed.md`). `src/render/instanceLayer/instanceLayer.js`
   (676 lines), `leanBodies.js` (912; line 8 says "Nothing feeds members yet";
   `BODIES_LEAN_DEFAULT = false` at :43), `feedFromPoseTable.js` (276, test-only readers), new
   `tableFeed.js` reading the render table (`src/core/renderTable.js`, `RENDER_ROW` at :49). Brief's
   budget: 300 members in under 1 ms on the owner's laptop. `scripts/engine/instance-layer-bench.mjs`
   exists.
2. **Move the families:** `fh2-engine-render-instance-rocks`, `-ships-crowd`, `-pickups-bolts`,
   `-debris-wrecks`, `-appearance-channels`, `-picking`, `-ui-adapters`.
   `src/render/asteroidInstancePool.js` already culls and draws rocks;
   `src/render/assetIndex.json` carries lod1 and lod2 for 35 hull families and
   `src/render/wholeShipLodPolicy.js` decides which ships may step down.
3. **Flip and delete:** `fh2-engine-render-instance-flip-delete`, `-batchers`, `-hull-merge`. About
   5,000 lines: `src/render/rigidOpaqueBatch.js` (2,091), `rigidOpaqueBatchPolicy.js`,
   `rigidBatchShadowGate.js`, `compiledWorldDrawCommands.js` (142), the load-time hull merge at
   `src/render/visualFactory.js:456-640` (8,285 lines in all).
4. **Draw order:** `src/render/opaqueStateSort.js` (`byState` at :33) groups opaque draws by program.
   Count the switches now.

Mapping to the ledger's "E7" list: material-coherent order is item 4; per-instance colour and the
retained view list are items 1-3. Root-wide player cohort, per-entry batch fallback,
damage-scoped static merge and the release-time COLOR_0 bake have no job in the job file.

### Level E: GPU. Secondary at the default preset; binding at High and in the Foundry hall

All of these are in the job file and none is on the schedule page (5.1). Waves 2-6.

| Job | Brief | Files | What it does |
|---|---|---|---|
| `fh2-engine-render-gpu-frame-split` | `fh2.engine-render.gpu-frame-split.md` | `src/render/gpuTimers.js`, `src/core/hitchRecorder.js` | A3 |
| `fh2-engine-render-wide-receivers-last` | `…wide-receivers-last.md` | `src/render/opaqueStateSort.js`, `src/render/arenaSets/foundrySet.js`, `src/render/arenaSets/arenaStageSet.js` | Wide lit floors draw after what covers them, so early depth rejects covered pixels |
| `fh2-engine-render-post-chain-preset-plan` | `…post-chain-preset-plan.md` | `src/render/post/postChainPlan.js` (new), `post/spaceRenderGraph.js` (:412-418, :1006-1012, :1018), `src/core/videoSettingsDefaults.js` | The graph ignores the preset's cost fields today: always four bloom levels, a half-resolution distortion target, AO at 0.5 |
| `fh2-engine-render-far-hull-cheap-shader` | `…far-hull-cheap-shader.md` | `src/render/instanceLayer/bodyArchetypes.js`, `src/render/partsLibrary.js` | A cheaper material tier on lod1 and lod2 hulls |
| `fh2-engine-render-ship-lod-all-hulls` | `…ship-lod-all-hulls.md` | `src/render/wholeShipLodPolicy.js` | Every hull but the player's and bosses' steps down by projected size |
| `fh2-engine-render-shadow-caster-cap` | `…shadow-caster-cap.md` | `src/render/shadowCasterPolicy.js`, `shadowDepthAdmission.js` | A fixed ranked caster set, lod2 proxies |
| `fh2-engine-render-static-shadow-cache` | `…static-shadow-cache.md` | `src/render/shadowCasterPolicy.js` | Fixed walls cast from a map drawn once |
| `fh2-engine-render-particle-overdraw-budget` | `…particle-overdraw-budget.md` | `src/render/vfx/gpuParticlePool.js`, `src/core/videoSettingsDefaults.js` | A cover budget per preset; octagon sprites for round particles |
| `fh2-engine-render-light-pool-uniform` | `…light-pool-uniform.md` | `src/render/dynamicLightPool.js` (131 lines) | 16 slots in one uniform array; no recompile when the light count changes |
| `fh2-engine-render-shadows-freeze` | `…shadows-freeze.md` | `shadowCasterPolicy.js`, `shadowPresentCadence.js`, `shadowReceiverTally.js` | The shadow plan is resolved once per preset |
| `fh2-engine-render-post-graph-parity`, `-default` | `…post-graph-parity.md`, `…post-graph-default.md` | `src/render/post/spaceRenderGraph.js` (1,247), `src/render/bloom.js` (4,327) | One post pipeline; the bloom composite is deleted |

Facts that constrain this level:

- Resolution is not the lever on this machine (3.3). The 720p render is right for sharpness, not for
  frame time.
- A deep-field reorder was tried and measured neutral; the wide-receivers brief says not to flag the
  deep field or sky.
- The 11 ms that is neither deck nor actors at High (3.4) is unattributed. If `gpu-frame-split` shows
  the world pass dominating at High, the candidate owners are `src/render/spaceBackground.js` (4,284
  lines, a layered deep field), `src/render/deepFieldPresentation.js`,
  `src/render/sectorLandmarkBackground.js`, `src/render/foundryEnvironment.js` and the transparent
  effects under `src/render/vfx/`. The spec's method was to suppress one group at a time on a frozen
  frame; `scripts/capture-spector-frame.mjs` lists what a frame draws.

### Level F: one to two weeks each. Only if late rounds still overrun after B, C and D

- **Move steering, motor and the bolt sweep into the compiled core.** `engine/crowd-core/src/lib.rs`,
  `src/core/crowdCore/loader.js`, `src/core/crowdCore/crowd_core.wasm` (59 KB), `scripts/engine/build-crowd-core.mjs`.
  Jobs `fh2-engine-sim-52` to `-59`. The design rule (`rebuild.A-ai-core.md` item 2): plain
  JavaScript rows by default; the core takes a loop only when it measures above 0.5 ms at 60 ships.
  The core's unused flight integrator is deleted first (`fh2-engine-sim-39`: 
  `src/core/crowdCore/coreFreeFlight.js`, `engine/crowd-core/src/flight.rs`).
- **Rendering on its own thread.** 10_ENGINE, "Give one host the flight picture". No job in the job
  file. Worth it only if the main thread is still over 16.7 ms after Level D.
- **Caps on effects and debris in the strongest builds.** Partly covered by
  `fh2-engine-render-particle-overdraw-budget` and `fh2-engine-render-frame-budget-one-ledger`.

### Not recommended

- An engine swap. 10_ENGINE: the retained Godot comparison did not reach art and input parity.
- WebGPU. It changes neither the pixels nor the bookkeeping.
- Rendering below 720p. The ledger's slope test.
- More fixes worth under about 2% of a budget each. The plan's first two days landed 14 simulation
  jobs and none of them was a rebuild.

## 5. Review of the plans: defects found, with the change each implies

### 5.1 The schedule page and the job file disagree

`plans/first-hour/fh2-jobs.json` (committed 2026-12-09 08:33, `a6f98ee101d`) holds 529 jobs.
`plans/first-hour/schedule-v2.md` (committed 2026-12-09 08:21, `7e3bd7ccfb0`) lists 508. The 21
missing are: `content.swarm-rounds-1-5`, `fh2-engine-render-gpu-frame-split`,
`-wide-receivers-last`, `-ship-lod-all-hulls`, `-post-chain-preset-plan`, `-shadow-caster-cap`,
`-far-hull-cheap-shader`, `-particle-overdraw-budget`, `-static-shadow-cache`, `-hud-bind-massline`,
`-hud-bind-cluster`, `-hud-steady-frame-gate`, `-scene-leave-disposal`, `-global-listeners-owned`,
`-screen-stays-awake`, `-fonts-ready-before-title`, `-leave-page-guard`,
`fh2-engine-sim-reply-coalesce-no-garbage`, `fh2-engine-sim-run-cycle-flat-counts`,
`fh2-engine-boot-save-input-warm-gpu-cache-kept`, `fh2-engine-boot-save-input-storage-health-persist`.
The whole GPU frame family is among them. **Change:** regenerate the page from the job file
(`plans/first-hour/reorder.mjs`), or make the page say the job file is the source.

### 5.2 Two jobs land the same PR, and the blocked one still gates the chain

`fh2-engine-sim-16b` (brief `fh2.engine-sim.16b-land-ai-core-pr-1365.md`, 2026-12-08) lands PR 1365
and depends on `fh2-engine-sim-44`. `fh2-engine-sim-a1-land-pr1365` (2026-12-09 07:48) lands the
same PR and depends on nothing. `fh2-engine-sim-15`, `-16` and `-17` depend on both, so the unblocked
one unblocks nothing in the schedule. Their file lists also disagree (16b names
`src/ai/core/worldView.js` and `geometry.js`; a1 names `motor.js` and `steer.js`).
**Change:** delete `fh2-engine-sim-16b` and remove it from the `dependsOn` of `-15`, `-16`, `-17`.

### 5.3 A 40-minute bookkeeping job gates 90 jobs and 104 hours

`fh2-engine-sim-44` re-records every replay "so nobody has to guess which job moved which hash". 90
jobs are downstream of it (104.1 hours of budget; 55 rebuilds, 11 deletions), directly through
`fh2-engine-sim-16b` and `fh2-engine-sim-11`. Its four prerequisites have not landed
(`fh2-feel-environment-totems-on`, `-floor-law-always-on`, `-totem-floor-proof`,
`fh2-feel-swarm-curve-38`; the one with a commit touched only a test). Every structural job already
re-records the replays it moves in its own commit. The behaviour lock is also 8 of 17 red at HEAD
today (six `boss-*` at tick 100, `adv-sector-traffic` at tick 100, `adv-econ-mining` at tick 30;
identical without the uncommitted change in A2), so it is not a 40-minute job right now.
**Change:** remove `fh2-engine-sim-44` from the `dependsOn` of `fh2-engine-sim-16b` and
`fh2-engine-sim-11`. Keep it as a standalone job for after its prerequisites land.

### 5.4 Ordering edges that no code needs

- `fh2-engine-sim-39` (physics) depends on `fh2-engine-sim-15` (AI proof), and `fh2-engine-sim-11`
  (bolts) depends on `-39`. The physics and AI job families share no source file. The edge exists
  because five jobs in a row edit `scripts/bench-sim-fight.mjs` (the sim-15 and sim-40 briefs say so);
  seven jobs in the file name that script.
- The longest dependency chain to "the ship motor runs inside the core" (`fh2-engine-sim-58b`) is 36
  jobs and 43.3 hours of budget, all in the simulation lane.
- Other cross-family edges are real: the AI jobs 15-28b and the crowd-core jobs 52-59 share six
  source files (`src/ai/core/brain.js`, `steer.js`, `motor.js`, `src/ai/perception.js`,
  `src/systems/aiPorts.js`, `src/systems/aiFireIntent.js`).

**Change:** drop the two edges. Consider giving each job's bench addition its own small module so the
bench script stops being the serialization point.

### 5.5 Composition and delivery so far

Engine work in the job file: 197 jobs, about 236 hours of budget; rebuild 116 h (49%), delete 35 h
(15%), fix 66 h (28%), build 12 h. The simulation lane holds 259 jobs and 281 hours. In the plan's
first two days the simulation lane landed 14 jobs, none a rebuild (allocation copies, counts, sleeping
owners, slicing, guards); the render and other lanes landed 30, including the one-table work. The
README ordered hitches first and the mean after the show, so the test is what lands next.

### 5.6 No structural job has to move a player-facing number

Of the briefs read for this handoff, none requires a frame-rate or world-pace reading as its
acceptance. `fh2.engine-render.frame-contract-one-cap.md` is titled "Sharp 60 on the owner's laptop"
and its checks are settings resolution and two stills. The job that produces the reading
(`gpu-frame-split`) is at wave 2 and not on the page.

**Change:** every job under Levels B, C and D names in "Done means on" the number it moves (step mean
and steps over 16.7 ms for the simulation; frames per second and world pace for the frame) and
requires one reading before and after.

### 5.7 Gaps: ideas with no job

- B4, the activity classifier.
- B1's open half: verifying one world step on the shipping route, and deleting the legacy
  collision-only backend if it is active.
- The render thread (Level F), optional.
- Four of the ledger's E7 items (Level D, last paragraph).
- A time reading of the reply tail after `fh2-engine-sim-46`.

### 5.8 Stale references

- `build_map.md:3` calls itself "the plan of work" and `:288` names the retired backend-program page
  (2026-11-29, now in git history) the "plan of record for performance". That list is ranked cheapest first, the
  simulation step is one row, and it predates the row-based brain, the bolt table and the one render
  table. `plans/first-hour/README.md` says it replaces every older queue. **Change:** re-point
  `build_map.md` at `plans/first-hour/README.md`, or retire the performance pointer.
- `design/program/vm-results/lane1-prod-bench.md`, the only quiet reference table, was deleted with
  its folder on 2026-12-13 (`0669158b3d0`) and lives in git history at its last commit.
  **Done:** cite it by commit, `git show 0669158b3d0^:design/program/vm-results/lane1-prod-bench.md`.
- `fh2.engine-render.instance-flip-delete-batchers.md` lists `src/render/opaqueMaterialBatch.js`,
  which was deleted on 2026-12-08 (`66355916a5d`). **Change:** remove it from the job's files.

### 5.9 Three positions on compiled code

`build_map.md` "Refusals" refuses "a Rust port or WebGPU swap as a performance fix".
`design/program/engine/TARGET.md` plans the crowd core. `rebuild.A-ai-core.md` decides plain
JavaScript rows with the core only for a loop above 0.5 ms at 60 ships. The third is the working
rule; the other two should say so.

## 6. Decisions that bind any change

- No runtime adaptive quality (owner, 2026-11-29 and 2026-11-30). A preset is chosen once at boot.
- Never fix slowness by making the game dumber, uglier or emptier (`AGENTS.md`).
- Do not silently change the authored look; quality tiers are named and announced (ledger rules).
- A port is judged "plays the same", not bit-for-bit; ordinary changes keep every replay exact
  (`AGENTS.md`). Replays a port moves are re-recorded in the same commit.
- A feature lands switched on and wired into the ordinary route; `test/no-new-off-switches.test.mjs`
  fails on a new default-off switch.
- Build, do not tune (owner, 2026-12-04).

## 7. Constraints of this checkout

`AGENTS.md` governs. The ones that touch this work: many writers share the folder, so revert only
your own hunks and never run a tree-wide `git reset`, `restore`, `checkout -- .`, `clean` or `stash`;
never `git merge` or `pull`. Do not boot the game by default; when a reading needs it, wrap it in
`node scripts/fleet/game-lock.mjs run -- <command>`. Run tests against HEAD plus your own edits with
`node scripts/test-kit/own-tree.mjs --own=<files> -- <command>`. Search with `git grep`, never from
the repo root. Record behaviour-lock goldens in a private folder (`--dir=.devshots/lock/<job>`).

## 8. Output the owner wants

1. A ranked list of at most ten changes to the plans. For each: the job ids; the field or brief text
   to change (`dependsOn`, `wave`, `files`, a brief's acceptance, a new job); the evidence, with its
   path; the number from section 1 it should move; and its size in focused days.
2. For each idea in section 4: keep, change, or drop, with one line of reason.
3. Any claim in this handoff you find wrong, with what you found.
4. The first three jobs to run, in order, and the single reading that should be taken first.

## Appendix A: commands

| Purpose | Command |
|---|---|
| Quiet reference step table (in git history at its last commit) | `git show 0669158b3d0^:design/program/vm-results/lane1-prod-bench.md` |
| Step profile, one scene | `node scripts/fleet/game-lock.mjs run -- node scripts/bench-sim-fight.mjs --scene=swarm6 --profile` |
| Replay exactness | `npm run -s check:sim` |
| Replay behaviour, private goldens | `node scripts/engine/behaviour-lock.mjs check --dir=.devshots/lock/<job>` |
| A session's proof record | `node scripts/engine/read-proof.mjs` |
| Headed hitch gate (boots the game) | `node scripts/fleet/game-lock.mjs run -- node scripts/check-hitch-budget.mjs --headed --warmup=20000 --duration=30000` |
| Still frames at a seed | `node scripts/engine/world-stills.mjs` |
| What one frame draws | `scripts/capture-spector-frame.mjs` |
| Instance layer cost | `scripts/engine/instance-layer-bench.mjs` |
| Tests with only your edits | `node scripts/test-kit/own-tree.mjs --own=<files> -- node --test <tests>` |

## Appendix B: Corrections to the owner's earlier verbal summary

The owner received a shorter summary before this handoff. These statements in it were wrong and must
not be carried forward:

| Said | Correct |
|---|---|
| Physics makes "two step calls" | One step. `physics.worldStep` contains `sg02.worldStep`. |
| "Swarm runs only Swarm's systems" is worth half a millisecond to a millisecond | The per-mode list exists. The trim is worth about 0.2 ms. |
| "Enemies decide 30 times a second" is an available cut | They already decide every six ticks, staggered. |
| The 720p render "probably" halved the GPU row and GPU work is Level 4 | On this machine the frame is main-thread-bound; a 2.25x pixel cut moved render p95 about 1 ms. GPU work is secondary at the default preset. |
| The reply tail is "about 1.4 ms" of an 11.7 ms step | It is 3.1-4.1 ms on the reference machine, 17-20% of the step. The uncommitted change covers one row of it. |
| The simulation step is "AI 3.3, physics 2.7" | Those are this machine's numbers. On the reference: physics 4.47, AI 4.33, tail 3.08, fields 1.14, rest 4.8. |
