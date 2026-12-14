**Verdict:** No. If every job in this program lands, the result is a cleaner engine, but it does not give the owner what he asked for. Four gaps cause that. The save system he asked for is not in it. The worker simulation's measured cost has no target. Most of its player-facing checks still run on software graphics and so miss what he sees. Nothing proves that a new power, ship or level can be added safely.

The direction is right: sessions, saves that only read, one clock, cost per draw, and "done" meaning deleted. The order fights the program, though. Guards and ratchets land last, and carving the giant files last is what makes the critical path long.

## Missing

**1. The save standard the owner asked for is not built, and some jobs harden the code it deletes.** Source: `C:\Users\93rob\Documents\GitHub\SpaceFace\.devshots\foundation\SAVE-STANDARD.md`.
- Covered: capture at a step boundary and encode in the worker (LIFE-29, LIFE-31); shadow load and atomic swap (LIFE-34, LIFE-45, LIFE-46).
- Not covered by any job:
  - one store in one folder;
  - crash-safe writes (tmp file, fsync, rename, .bak) and a writer lock;
  - campaign namespaces by construction (SAVE-3 is only a patch);
  - self-authenticating .sfs files with no index;
  - a supported-version window with a clean refusal;
  - import-once with a sentinel;
  - the standard's deletion list (saveSystem.js storage paths, unloadHome, the slot index and the fallback scanners).
- The contradiction:
  - LIFE-9 says "Save slots keep their own stores (saveBlobStore, sharedPlayerStore)".
  - LIFE-10 and LIFE-11 add generation checks to saveBlobStore.js, sharedPlayerStore.js and playerSaveStore.cjs, which the standard deletes.
  - GATE-13 builds its fixture "in the Electron player-store layout (scripts/lib/playerSaveStore.cjs)".
- Edit: strike LIFE-9, LIFE-10 and LIFE-11. Add SAVE rows in waves 2 to 5:
  - store, crash-safe write and writer lock;
  - .sfs format with the slot list read from headers (absorbs LIFE-32);
  - campaign and Swarm handles;
  - import and quarantine;
  - supported window, with a migration fixture per version;
  - deletes sharedPlayerStore.js, playerSaveStore.cjs, saveBlobStore.js and saveStoreGeneration.js.
- Retarget GATE-13 to the new layout, and track the standard as docs/systems/saving.md in wave 1. It lives in a gitignored folder today.
- What the player sees otherwise: the owner's own complaints keep happening (saves scrambled, other modes wiped).

**2. Saves leave some random-number streams behind, and the reload check cannot see it.**
- `C:\Users\93rob\Documents\GitHub\SpaceFace\src\save\saveSystem.js:1763-1769` declares these streams uncovered: automation, claims, sectorSim, interventionMeta, and other system-private streams.
- The reload floor (a9b45e0b4ea, `scripts\engine\behaviour-lock.mjs`) compares the reload run with the straight run only at the reload tick. After the load it compares against a stored copy of the reload run, so a divergent game after reload became the golden.
- No job touches either problem.
- Edit: add a wave 2 to 4 row next to LIFE-29. Session-owned streams register by name, capture covers every one, and a ratchet holds `uncovered` at an empty list. Change GATE-7 to require that the reload digests equal the straight run for N ticks, with an explicit, shrinking list of volatile fields.
- What the player sees: after a reload, the world behaves differently from how it would have played on.

**3. The worker simulation's measured cost has no target and no owner.**
- `design/program/engine/budget.json` records step p99 of 37.2 ms (swarm6), 57.9 ms (swarm12), 104.7 ms (god) and 158.9 ms (Adventure, max 428.9 ms), against the 16.7 ms that 60 Hz allows.
- It also records 0.74 to 2.2 MB allocated per tick. SIM-3's check quotes a swarm12 median of 18.15 ms.
- budget-check.mjs:46 marks the p99 rows "never gating". SIM jobs only say "must not rise" or "within noise".
- The profile question is deferred to "before SIM-2", which is wave 14 (lane-minute 3,920). The verdict section never mentions the simulation's cost.
- Caveat: these are headless bench numbers on a shared machine. Even so, the median is over budget.
- What the player sees: the 60 fps target cannot be met while the simulation steps slower than 60 Hz.

**4. A quarter of the main thread is unexplained.**
- In `.devshots\accept-1213\prof-swarm-quiet-b0918b9\top.txt`, "(program)" takes 245 ms/s (23.2%). FACTS calls it "native GL", but the named GL calls in the same profile come to about 25 ms/s.
- About 220 ms/s is therefore unexplained: likely the browser's style, layout, paint and compositing for the DOM HUD, or waits on the GPU process. No job covers it.
- prepareFrame (150 ms/s) is touched by DRAW-4, DRAW-8 and DRAW-27. DRAW-27 even states "about 7 ms a frame against a 1.5 ms line", but no check or wave exit measures it.
- DRAW-14 admits that Adventure's "69,501 buffer uploads a minute have no named writer" and leaves effects writers to the effects jobs.
- No job measures GPU time on the integrated graphics, although gpuTimers.js exists.

**5. Gates look where the player does not.** Files: `C:\Users\93rob\Documents\GitHub\SpaceFace\electron\main.cjs:484-493` and `C:\Users\93rob\Documents\GitHub\SpaceFace\scripts\probe-player-build.mjs:1491-1494`.
- Isolated evidence runs on Windows use software WebGL (SwiftShader). The probe throws if the desktop shell is not in software mode, unless SPACEFACE_EVIDENCE_HARDWARE_GPU=1 is set.
- GATE-14 (the journey), GATE-15 (the ledger) and LOAD-36 (the pop-in rows) all run through that probe.
- LOAD-36's proof is a hand-fed fixture: "a fixture with one late program".
- The owner memory note from 12-14 names exactly this as why fixes never stuck: the smoke ran on software graphics, and the pop-in meter read 0 while he saw pop-in. That is a memory note, not code.
- Edit: the release-depth journey, ledger and pop-in rows run on hardware D3D11 under game-lock, once per batch. LOAD-36 must also catch a planted late body on hardware.

**6. Docs and plans left to drift.**
- The plan of record (FOUNDATION.md and the jobs file) is gitignored (.gitignore:1, `.devshots/`) until STRUCT-1 at about lane-minute 1,750. Until then two work lists are live, and AGENTS.md still sends agents to fh2-jobs.json.
- The repo tracks 2,644 markdown files: 1,182 briefs, 553 under design/program, 401 packets and 47 AGENTS.md files. The plan retires about 100 by path.
- These have no owning job: ARCHITECTURE.md (976 lines), build_map.md and INFERENCE_IDEAS.md (both named by root AGENTS.md as work sources), and root AGENTS.md's "Who runs the work" section.
- docs/systems is synced only at STRUCT-31 (wave 18).
- The owner's bug ledger is untracked until GATE-15 (wave 12).

**7. No proof that powers, ships or levels can be added.**
- No job touches powerVerbs, swarmMods, runModifiers, uniqueLootAbilities or swarmLegendaries.
- Ship data spans 14 files in src/data (ships.js, shipRoleLattice.js, shipRegistry.js, hullIdentity.js, shipPaints.js and others). No exit proves a new one can be added.

**8. Smaller gaps.**
- No load target for the first Continue (46 s), Swarm round 1 or F9.
- GATE-24 says per-mode chunk splitting "is LOAD's", but no LOAD job does it (the retail JS is 33 MB).
- The silent-audio fallback for Elementary is an open question, not a job.

## Mis-ordered

**1. Carving the giant files last makes the critical path.**
- renderer.js has 22 serial writer jobs. Other hubs: simLaneMain.js 16, partsLibrary.js 10, vfx.js 10, wholeSimBrowserWorker.js 9, laneSimulationService.js 8, pipelineReadiness.js 8.
- 35 of the critical path's 51 edges exist only because two jobs share a file. The path is 5,200 of 6,000 minutes, which is why a fifth seat buys only 4%.
- Decision 9 (carve last) contradicts principle 10 (move before you change).
- Edit: in waves 1 and 2, do move-only, byte-identical carves of those hubs into the owner files the later jobs need (Ember, stills pixel-identical). Replace plan-time file-order edges with a runtime file lease and keep only the edges that reflect a real dependency.

**2. Guards land after the work they guard.**
- GATE-10 ("done means deleted") starts at lane-minute 1,320, after 71 jobs have landed. Its dependency on GATE-9 is not needed.
- STRUCT-1 starts at 1,750, the DRAW-24 material ratchet at 5,115, the GATE-16 CI run at 3,585, and the LIFE-15 module-state ratchet in wave 6.
- Edit: all of these move to waves 1 and 2. The CI run is a non-blocking full-archive report; it becomes required at GATE-22.

**3. The fix for the biggest measured cost waits on unrelated file ordering.** DRAW-12 (material registry) starts at 1,950 because DRAW-8 has 11 dependencies that come from renderer.js ordering. DRAW-3 at 730 is correctly early.

**4. Unknowns that gate large spend have no date.** Make these lead calls with dates, not investigation jobs:
- hardware trace of the (program) bucket and prepareFrame: before wave 4;
- census of the ~120 material keys: before DRAW-3;
- simulation step profile: before wave 3;
- in-realm sessions versus a fresh worker per run: before wave 7. That call decides 24 jobs (LIFE-14 to 19, 24, 36 to 42, 52 to 61; 2,240 minutes).

**5. Builder assignments.**
- 97 jobs run with DeepSeek as the builder, 14 of them on the critical path. The owner's roster says Astra builds and delegates to DeepSeek.
- 95 open jobs (10,380 minutes) are over 90 minutes, against AGENTS.md's 90-minute stop rule.

## What a studio would do differently

- Keep one frame budget table on the owner's laptop: hardware D3D11, Balanced preset, 60 fps.
  - Main thread: prepare ≤ 1.5 ms, submit ≤ 5 ms, HUD script plus style and paint ≤ 1.5 ms.
  - Worker: step p99 ≤ 12 ms, allocation per tick near zero.
  - GPU ≤ 12 ms.
- Each performance job names the budget line it moves. Counters gate in CI (material switches, programs linked, uploads, allocations, walks); milliseconds are advisory. Today the plan's only performance exits are observations at release candidates.

## Corrections to the plan's facts

- It says there is one heavy-test slot; host-slots.mjs:45 defaults to 3.
- Adventure hitches: the clear-of-capture figures are 417 ms worst and 11 frames over 100 ms. FOUNDATION.md still quotes 1.57 s and 103.
- Play Again: the plan says 2.1 to 2.8 s. The rc-e1cbb53f106 log, line 650, shows "SWARM_AGAIN flight veil lifted after 7341 ms", but that is a software-graphics smoke run, so the two numbers are not directly comparable.

## The five changes that matter most

1. **Adopt the save standard as the save track.** Strike LIFE-9, LIFE-10 and LIFE-11, add the SAVE rows, and retarget GATE-13. Capture every random-number stream, and require that reload equals the straight run.
2. **Make the gates see what the player sees.** Release depth runs on hardware, LOAD-36 must catch a planted late body, GATE-7 compares reload against the straight run, GATE-14 and GATE-15 move to waves 2 and 3, and the owner's ledger is tracked.
3. **Give every measured cost a number and an owner.** That means the simulation step and allocations, the (program) bucket, prepareFrame, the uploads and GPU time. Use the frame budget table, and make the four dated lead calls above.
4. **Re-sequence.** Carve the hub files first and drop file-order edges. In wave 1, put the plan of record into git, land GATE-10, STRUCT-1, the ratchets and the CI report, rewrite root AGENTS.md, archive in one commit every markdown file not on the keep list, and have jobs update their docs/systems page in the same commit.
5. **Prove the content contract.** Add a track for one ability and modifier pipeline (built on SIM-18's hit facts), one ship definition (row, cooked package, spawn) and one place and encounter definition. The RC-F exit is a throwaway ship, power and arena added end to end on the ordinary route by touching only their definition files, with the validator green, then removed.

I did not launch zcode: this step is read-only, and GLM 5.4 already ran GATE-2. If the orchestrator wants a medium, self-contained job for it, GATE-10 moved to wave 1 fits.

Files read: `C:\Users\93rob\Documents\GitHub\SpaceFace\.devshots\foundation\merged\FOUNDATION.md`, `C:\Users\93rob\Documents\GitHub\SpaceFace\.devshots\foundation\merged\FOUNDATION.jobs.json`, `C:\Users\93rob\Documents\GitHub\SpaceFace\.devshots\foundation\FACTS-1214.md`, `C:\Users\93rob\Documents\GitHub\SpaceFace\design\program\engine\budget.json`.