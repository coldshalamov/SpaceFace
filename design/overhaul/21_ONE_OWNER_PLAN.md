# 21 — One owner per job: the plan to make SpaceFace smooth for good

2026-11-29. Owner's diagnosis, in his words: the game feels "like 10 things all playing at different
speeds, different frame rates, loading at different times", and the codebase is "this drawing system
doing these things over here and that drawing system doing some arbitrary number of things over there".
Fixes have been whack-a-mole because the same job is done by several systems, nobody can see what each
one costs, and nothing stops a second copy from being added.

**The rule of this plan: every job has exactly one owner, a budget, a timing line in the probe, and a
check that fails when a second owner appears.** Read this before any performance or presentation work.
Owner rulings it depends on: no runtime adaptive quality (preset chosen once); A-list techniques, never
web shortcuts; dozens of enemies, not hundreds (R19).

## The seven owners

| # | Job | The one owner | Gate (fails when broken) | State |
|---|---|---|---|---|
| 1 | Time | `WorldFrame` (src/render/worldFrame.js): one clock per rendered frame; every world layer reads it; UI/camera on wall time | `npm run check:one-clock`; probe `worldClockSpreadMs` = 0 | Landed 2026-11-29 (ea6cbef2f4, ba1c4c76b9, 14159920d5); live check pending |
| 2 | Quality | One preset (Low/Med/High + cap) chosen at first launch, changed only in Settings | no render module changes resolution/cap/bloom from frame timing; probe `frameCapSeen` one value, `dynResMin` constant | Packet NO-WHIPSAW-1 |
| 3 | Asset lifetime | One residency owner: everything a run can show is built, uploaded and shader-linked behind the veil, kept for the run, released at run end; pools sized to the worst legal batch | probe: after-veil builds, disposes, links, decodes, uploads = 0; late = 0; stand-ins = 0 | Half landed (578d9b47c2, 2d821a6b21, 8639f628ae); renderer half = POPIN-RENDERER-1 |
| 4 | Drawing | One draw owner per category — ships by kind (instanced/batched), Brood bodies, bolts, particles (one GPU particle system), arena set (merged once at load), backdrop, post chain | per-category draw budget + timing scope in the probe; no new category outside the registry | Measuring (FRAME-COST) |
| 5 | Sim step | The worker's fixed 60 Hz step fits its budget: ≤8 ms p99 complete step | probe worker line: step p99 ≤ 8 ms, world pace worst 10 s ≥ 0.99 | Not started — see below |
| 6 | Sim → picture feed | One feed: the renderer reads one interpolated snapshot stream; render code never reads the main-thread state mirror | grep gate: no `state.simTime`/mirror reads in src/render (check:one-clock covers part); probe mirror age irrelevant to drawing | Partly (kill facts on time: 3ea2fab50a; mirror readers moved to WorldFrame) |
| 7 | Render route | One render route: the window renderer the owner plays. The opt-in worker-picture route (`?pictureHost=`) is decided after the frame-cost split — keep and finish it, or delete it | one route in the default launcher and tests | Decide after FRAME-COST |

Why #5 matters now: with step debt cut to three ticks (ba1c4c76b9), every sim overrun is a visible
whole-world slowdown instead of a freeze-then-fast-forward. That is the honest picture, and it makes the
sim's cost the next thing the player feels. Measured round 6: step p50 5–14 ms, worst-window p95 25–31 ms,
max 70–87 ms. First targets (design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md §1): the ~76 ms
projectile-hit → damage → kill consequence chain on one tick; tactical AI ticks of ~39 ms (due cohorts,
sensing, candidate queries). Deterministic: `npm run check:sim` must hold unless a change means to move it.

## The chain (order matters; each step makes the next measurable)

1. **Stop the bleeding (in flight):** ONE-WORLD-CLOCK (landed, live check pending), FRAME-COST measurement,
   SWARM-RAMP-2 (Brood ≤ 40).
2. **renderer.js single-writer queue** (one agent at a time owns src/render/renderer.js and vfx.js):
   POPIN-RENDERER-1 (narrowed: no marker/stand-in on glass for any type, the cast's programs linked behind
   the veil, Again rebuilds) → NO-WHIPSAW-1 → the render core (RENDER-CORE-0 scout, then a spike with a
   pass bar). The render core is a structural REPLACEMENT, category by category, deleting the old path in
   the same change (no flag left behind). The earlier "extraction only, never a rewrite" line is withdrawn:
   the frame-cost split showed no hot spot to extract around.
3. **In parallel, outside renderer.js:** SIM-STEP-1 (#5); asset cooking (gltf-transform material and
   texture consolidation per family — 237 packages carry >6 materials; shared texture sets for sibling
   parts; KTX2 everywhere; emissive surfaces that bind albedo+normal for nothing) — measured with
   `?perfCounters=1` counter deltas, which are machine-independent.
4. **Scaffolding that makes every later packet self-measuring:** the owner-baseline probe prints one line
   per owner: per-system CPU ms (scopes), draws per category, after-veil work counters, clock spread,
   world pace, sim step. Every packet quotes its own before/after lines.
5. **One feed (#6)** — finish the state-to-picture cutover so drawing never touches the mirror.
6. **WebGPU — decided by measurement, last.** three.js ships a WebGPU renderer and Electron supports it.
   It cuts CPU cost per draw and runs particles on the GPU, but it does not fix clocks, churn, pop-in or
   governors, and the game has ~84 onBeforeCompile hooks and ~80 ShaderMaterials that must be rewritten
   for its shader system. If, after steps 2–4, the frame is still bound by draw submission on the owner's
   laptop, port. The cleanup shrinks the port (one particle system, fewer custom materials), so it is
   not wasted either way. FRAME-COST includes a side-by-side benchmark on this laptop.

## Measured 2026-11-29 (FRAME-COST, owner's laptop: Core Ultra 7 155U hybrid CPU, Intel iGPU, ANGLE D3D11)
Evidence: .devshots/director/polish/frame-cost-1..3, scripts/probe-frame-cost.mjs.
- Main-thread callback ~23.5 ms + ~8 ms browser-native per frame, against 33 ms at the fixed 30 cap.
  **It is a floor, not per enemy:** ~24 ms at 6–9 ships and 23.5 ms at 21. No hot spot (top self-time
  0.8 ms); slow frames are every bucket ×1.8 together. Late frames are overruns, not stalls (<5% hold a
  link/decode/batch build).
- Callback split (untraced): draw submission 5.3 (program/uniform setup 3.3) · scene walk 1.2 ·
  updateMatrixWorld 0.9 · prepare 7.2 (entity view sync 1.8, residency service 1.05, instance-pool sync +
  representative actors + mesh rebind 2.4 — `_bindPresentationMesh` re-walks each ship for
  `warmHullHitFlash` every frame, ~1 ms; camera + rest 2.0) · VFX 2.9 · HUD/DOM 2.8 · sim reply 1.3.
- **HUD is the biggest single lever:** hiding all DOM cut native time 6.5 → 2.5 ms; HUD ≈ 3 ms script +
  ~4 ms style/paint/layout. (HUD-RATE-1.)
- **Draws (157): VFX 38, enemy pools 34, player ship un-pooled parts 28, arena/props/rocks 26, backdrop 21,
  post 4, other 6.** Instancing by kind buys almost nothing here (only 8 draws repeat geometry+material);
  the count comes from 114 distinct materials and single-instance pools. The draw levers are shared
  materials with per-instance parameters, merging the player ship by material (−24), the arena static set
  (−20), VFX by shader (−20), single-instance pools (−10), and a flat draw list instead of walking ~3,300
  Object3Ds. Hiding the whole world cut draw 11 → 3 ms but the callback stayed ~24 ms: **a draw core
  alone reaches at most about a third of the callback.**
- GPU 18–29 ms at full resolution depending on scene (world 80%, post 18%). Dynamic resolution at the 30
  cap bought nothing (callback p50 24.5 at 1.0 vs 26.3 at 0.6).
- Sim worker step p50 10–14.5 ms, p95 20–31 ms against 16.7 ms.

## The owner's symptoms (each row: mechanism, the counter that shows it, seen gone on the current build?)

| Symptom (his words) | Mechanism | Counter | Gone? |
|---|---|---|---|
| "10 things at different speeds", VFX faster/slower than ships | ~5 clocks | probe `worldClockSpreadMs` | Spread 0 since ea6cbef2f4; not yet seen by him |
| VFX "snapping forward in pumps like a lower framerate" | 30/45/24/20/12 Hz stepped updates; settled ships' idle motion (breath, turret, drill, gimbal) ran every 3rd frame = 10 Hz at the 30 cap (cosmeticCadence) | `check:one-clock`; test/cosmetic-cadence-sockets | Removed in ea6cbef2f4; idle-motion cadence removed 2026-11-29 (lead 2); not yet seen by him |
| Positions freeze while effects animate in place, then blip | Chromium starves worker `message` tasks for seconds under heavy frames; spawns/deaths/mirror arrived 3–15 s late (MIRROR-FEED). Fixed by the pull model: the frame drains the shared reply ring (b65679f39a) | probe mirror age; `--page-hook=scripts/probe-mirror-feed-hook.js` drawn-vs-pose | Mirror age p95 12.3 s → ~0, max 201 ms; 0 stale, 0 unborn/orphan (transport-after-2); not yet seen by him |
| Whole battle slows ("adrenaline slowdown") | Sim step over budget → uniform world slowdown since ba1c4c76b9 | probe world pace, worst 10 s (0.585 in clock-after) | Pace 0.998 overall, worst 10 s 0.952 (r1-lead2-1313, after SIM-STEP-1 slices 1–5 + SIM-STEP-2); worker complete-step p99 worst window 26 ms (target 8) |
| Frames taking 1–4 s in battles | Not reproduced by bot captures (worst ~1.1 s; r1-lead2-1313 worst 200 ms, 5 frames over 100 ms in 6.5 min). Suspects: host memory paging when another app spikes (game ~4.7–5.8 GB private; machine 31.5 GB), hybrid-CPU scheduling, his route | HITCH-RECORDER-1 reports (eb9fa55057) | Open: memory budget (T7) in flight |
| Things appear out of nowhere / white diamonds | Pool misses, run-scoped reserve not rebuilt on Again, stowaways raced by a direct authored build (team-2 riders were not packet-superseded) | probe bodies/late/stand-in lines | r1-lead2-1313: late 11 (10 stowaway Wasps + 1 Atlas), stand-ins 1, after-veil programs 4, on-glass 0. Stowaway race fixed (packet ownership by recipe, not by team) — re-measure |
| Choppy at a "30 fps" game | 23–32 ms of main-thread work against 33 ms → 12–19% of frames at 50 ms+ | probe frame over50, callback p95 | r1-lead2-1313: 28.9 fps, callback p50 13.3 ms (was ~24–30), 6.9% of frames over 50 ms. 80% of those have a short callback: the time is GPU/native after it (iGPU 18–29 ms at full res) — next lever is GPU (R17–R19), not script |
| Fights go blurry | Dynamic resolution 0.6 at no gain | probe `dynResMin` | Gone: every runtime governor deleted (bae7769a2d); Auto on iGPU = native, fixed 30 |

**Reference scene for every before/after:** Swarm round 6, Foundry, start-round seam, same stop time; print
the ship count beside every number (ship median drifted 21 → 24 → 44 across today's captures; the stowaway
leak inflates long runs).

## Deletion ledger (each duplicate: who survives, who removes it)

| Duplicate | Survivor | Removed by | State |
|---|---|---|---|
| presentedClock smoothed ratio, wall×timeScale, mirror-simTime readers in render | WorldFrame | ONE-WORLD-CLOCK | Done (30 reads remain listed as debt in check:one-clock; may only shrink) |
| Two extrapolation coasts (fence + pose facade) | fence, capped ~100 ms | ONE-WORLD-CLOCK | Done |
| createAdaptiveResolution, createGpuBudgetResolution, createSmoothDrsGovernor, createAutoPresentationGovernor, presentation hitch governor, late-frame skipping | fixed preset | NO-WHIPSAW-1 | Done (bae7769a2d); every frameCostFixOn switch baked and frameCostSwitches.js deleted |
| _warmSwarmDeferredRoster, _admitSurvivalRosterPrewarm, src/render/worker/pictureFoundryStock.js vs _prepareFlightStockReserve | the stock reserve (onboarding prewarm may stay for onboarding only) | POPIN-RENDERER-1 | Packet |
| Static-batch cache (48 entries) rebuilding merged geometry during flight (Cursor: ~144 build+dispose per 30 s in Adventure) | build once per assembly behind the veil, keep for the run | after FRAME-COST confirms hit/miss/evict in Swarm | Unmeasured in Swarm |
| Sim→picture channels: pose table, combat draw packets, reliable replies + mirror, journal, gameplay fact ring, transfer fallback | one snapshot feed (+ reliable facts) | One-feed packet | Not started |
| Window renderer vs worker-picture route | window renderer | R20 | Done (97bb703910, −17,570 lines). Left: readers of flags nothing sets (workerPicture, workerOpening, workerPictureRecovering, windowGpuParked) in renderer/partsLibrary/simLaneMain/input/loadingPresenter; the sim-side openCombatPictureSource; four mixed probes |

## What every agent does differently from now on

- Before building: name the owner your work belongs to. If you are about to write a second one, stop
  and extend the owner instead.
- Never react to measured frame time at runtime (owner rule). Fix the cost.
- Quote your packet's probe lines before and after; a passing unit test is not a look.
- Live checks: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --out=<dir>`; open the frames.
- Never run `git log -S/-G --all` here (walks every asset blob; ~900 MB per process).
