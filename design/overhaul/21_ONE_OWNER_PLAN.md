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
   NO-WHIPSAW-1 → POPIN-RENDERER-1 → draw-owner work chosen by the FRAME-COST ranking. Each packet
   EXTRACTS the area it touches out of renderer.js (36k lines) into its own module with its own timing
   scope — the split happens by extraction as work lands, never as a separate rewrite.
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

## Deletion ledger (each duplicate: who survives, who removes it)

| Duplicate | Survivor | Removed by | State |
|---|---|---|---|
| presentedClock smoothed ratio, wall×timeScale, mirror-simTime readers in render | WorldFrame | ONE-WORLD-CLOCK | Done (30 reads remain listed as debt in check:one-clock; may only shrink) |
| Two extrapolation coasts (fence + pose facade) | fence, capped ~100 ms | ONE-WORLD-CLOCK | Done |
| createAdaptiveResolution, createGpuBudgetResolution, createSmoothDrsGovernor, createAutoPresentationGovernor, presentation hitch governor, late-frame skipping | fixed preset | NO-WHIPSAW-1 | Packet |
| _warmSwarmDeferredRoster, _admitSurvivalRosterPrewarm, src/render/worker/pictureFoundryStock.js vs _prepareFlightStockReserve | the stock reserve (onboarding prewarm may stay for onboarding only) | POPIN-RENDERER-1 | Packet |
| Static-batch cache (48 entries) rebuilding merged geometry during flight (Cursor: ~144 build+dispose per 30 s in Adventure) | build once per assembly behind the veil, keep for the run | after FRAME-COST confirms hit/miss/evict in Swarm | Unmeasured in Swarm |
| Sim→picture channels: pose table, combat draw packets, reliable replies + mirror, journal, gameplay fact ring, transfer fallback | one snapshot feed (+ reliable facts) | One-feed packet | Not started |
| Window renderer vs worker-picture route | decided after FRAME-COST | — | Open |

## What every agent does differently from now on

- Before building: name the owner your work belongs to. If you are about to write a second one, stop
  and extend the owner instead.
- Never react to measured frame time at runtime (owner rule). Fix the cost.
- Quote your packet's probe lines before and after; a passing unit test is not a look.
- Live checks: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=4 --out=<dir>`; open the frames.
- Never run `git log -S/-G --all` here (walks every asset blob; ~900 MB per process).
