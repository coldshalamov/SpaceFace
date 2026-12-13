> **HISTORY ONLY (12-10).** This is not the plan and gives no orders. The plan is `plans/first-hour/README.md`.

# 23 — The backend program, ranked by return

2026-11-29. Reference for making SpaceFace run like a shipped game (the work list is `plans/first-hour/fh2-jobs.json`; this page is not an order). Rows were ranked top to bottom. Each row is ranked
by expected return per unit of cost, where cost includes the expected cost of regressions:
`net return ≈ player value ÷ (build cost + P(regression) × cleanup cost)`. Rows near the top are cheap,
nearly risk-free and unblock the rest; rows further down are larger and riskier and only start once their guards
exist. Companions: [21](21_ONE_OWNER_PLAN.md) (owners, measured split, the owner's symptom table) and
[22](22_UNIFIED_SYSTEMS.md) (contracts C1–C3 and the ten systems S1–S10).

Current performance targets: [the performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md) (the 30 fps-era numbers on this page are history). Units: ms = main-thread milliseconds per frame at the reference scene (Swarm R6 Foundry), from today's
measured split; "sessions" = one strong agent session. Values marked ≈ are estimates until R2's ladder measures
them. A packet file exists where named; otherwise the row IS the brief.

## Rules that prevent going backwards (every row obeys)
1. **Measure on the pinned reference scene** (R2): same seed, same stop, ship count printed beside every number,
   quiet machine (check free memory and other load first). Never compare across workloads.
2. **Build beside → prove → cut over → delete in the same change.** No flags left behind, no two owners.
3. **One writer in src/render/renderer.js at a time; one game at a time (game lock).**
4. **Every landing: one live reference capture + open the frames + update doc 21's symptom table.** A unit test
   is not a look.
5. **Cheap seats draft, a strong seat reviews before it counts.**
6. **Stop rule:** a change that does not move its own line, or moves another line the wrong way, is reverted —
   not tuned.
7. Determinism (`npm run check:sim`), saves keep loading, controls on every device, text legible.

## The ranked list

| # | Do | Player value | Cost | Regression risk × cleanup | Guard (how we don't go backwards) | Status / packet |
|---|---|---|---|---|---|---|
| R1 | **One live reference capture of today's build**, plus a three-way kill count (worker emits = gameplay listeners = explosions painted) | Verifies 15 landings, including the blur fix, the kill key and the one clock, before anything builds on them | 10 min | none (measure only) | — | owed now |
| R2 | **Pin the reference scene and the ladder (NET-1).** Seed + stop time honoured; ship count, time-to-control, peak memory, after-veil work, kill conservation and mirror age in the summary. A held-frame ladder (empty → + backdrop → + arena → + player → + enemies → + effects → + HUD) gives per-system ms | Every later decision is comparable; the budgets become measured, not guessed | 0.5 | ~0 (probe only) | ladder repeated twice must agree within 10% | packet NET-1 |
| R3 | **Profile veil-lift → first 10 s** with the frame-cost tool | Finds the cause of the 1–2 s freeze every capture shows early in a fight. That's the nearest reproduction of the owner's 1–4 s frames. Decides R11 vs R12 order | 1 capture | none | — | owed |
| R4 | **Waste detectors (WASTE-1):** per-second build/dispose pairs, uploads after veil, heap growth and GC, scene walks per frame, DOM writes of unchanged values, layout-after-write, `querySelector` per frame, postMessage bytes, program switches per draw, live listeners and timers, per-entity work for unchanged things | Finds the "built and thrown away" craziness by instrument instead of luck; feeds R7–R9 | 0.5–1 | ~0 (measure only) | detector cost ≤ 0.2 ms; values ratchet down only | packet WASTE-1 |
| R5 | **HUD rates + no-op writes (S8 phase 1)** | ≈ −3 to −4 ms script plus part of ~4 ms browser style/paint. The largest single lever | 1 | medium-low: a readout stops refreshing or a prompt lags (P≈0.3 × 0.2 sessions) | rate table pinned by test; "immediate" list (speed, reticle, lock, Line, hit flash, kill feed); ui-bench `--walk` every control; strong-seat review of the DeepSeek draft | HUD-RATE-1 — LANDED (c428870c12, d991a6aabc) |
| R6 | **Hitch recorder (NET-4)** | The owner's real 1–4 s frames become data | 1 | low: recorder cost or a save error (P≈0.2 × 0.1) | measured cost < 0.1 ms; rate-limited saves | HITCH-RECORDER-1 — LANDED (97b799dfd7) |
| R7 | **Bind on change, not per frame (S5 prep).** Stop re-walking each ship for `warmHullHitFlash`, rebinding presentation meshes, and servicing residency and instance pools per entity every frame; act on spawn/LOD/damage/load events | ≈ −3 ms | 1 | medium: a ship misses a visual state change (LOD, damage tier, hit flash) (P≈0.35 × 0.3) | enumerate every state change as an event with a test each; NET-3 visual baselines; R1-style capture | renderer-writer queue |
| R8 | **One frame loop.** Fold stray per-frame callbacks into the runner (main-menu tick running during flight, orrery motion tick, hudAvoidRects, other rAF/timers) | ≈ −1.8 ms; one place to budget | 0.5 | low-medium: something stops ticking (P≈0.25 × 0.2) | inventory test: no rAF/setInterval outside the runner except allow-listed | packet FRAME-LOOP-1 — UI slice LANDED (HUD-MARKERS-1 f8fd838393, markers on one canvas); full rAF inventory open |
| R9 | **Stowaway leak + sim step (S1).** Freight stowaways accumulating in Swarm (ship count 21 → 44); staggered AI cohorts; one ordered kill-consequence phase; shared spatial queries | World pace 0.585 → ≥ 0.99 worst 10 s; the felt "battle slowdown" ends; the main thread also gets lighter (fewer entities) | 1–2 | medium: AI behaves differently when staggered; determinism moves (P≈0.4 × 0.5) | check:sim golden (re-record only on purpose); ordered-outcome comparison on the CPU tape; a short gameplay look at R6 | SIM-STEP-1 (in flight) |
| R10 | **Fixed quality preset (S9).** Cap chosen once at launch, governors deleted (the resolution part landed in bbb6453041) | Consistent look and pace; no whipsaw | 1 | low: the cap or scale is wrong on another tier (P≈0.2 × 0.2) | settings migration test; frameCapSeen one value per run | NO-WHIPSAW-1 — LANDED (bae7769a2d; fixed 30 on iGPU) |
| R11 | **Markers never on glass; the cast's programs linked before the veil; Again rebuilds** | Removes the white diamonds and most mid-fight shader stalls | 1 | low-medium: load time grows (P≈0.3 × 0.2) | time-to-control line (≤ +10%); after-veil links = 0 | POPIN-RENDERER-1 — LANDED (d53b83747c, POPIN-4 0d04a12ec9) |
| R12 | **Contracts C1–C3 as code (CONTRACTS-1)** | Enabler: every system builds against the same types. Coherence for agents | 1 | ~0 (new types + fixtures) | fixtures round-trip; adapters from today's data | packet CONTRACTS-1 |
| R13 | **World feed (S2, FEED-1)**: everything drawn reads C1 from the fresh feed; the mirror is for UI, saves and inspect only; the reply/ACK path never lags seconds | Ends "positions freeze while effects play, then blip" (if MIRROR-FEED confirms the mechanism) | 1–2 | medium-high: transport, UI reading the mirror, saves (P≈0.5 × 0.6) | migrate one entity type at a time; NET-5 drawn-vs-pose = 0 per type; save round-trip tests; mirror kept for UI | brief after MIRROR-FEED reports |
| R14 | **Content library (S4, CONTENT-1)**: the run manifest is loaded, compiled and uploaded before the veil, resident for the run, pools sized to the manifest's worst case | Pop-in and post-veil stalls impossible by construction | 2 | medium: load time and memory grow; a missing manifest entry pops (P≈0.4 × 0.5) | time-to-control and peak-memory budgets in R2; manifest completeness test against the wave plan; markers-on-glass = 0 | brief after R3 + R12 |
| R15 | **Player ship merged by material (render-world spike)** | ≈ −24 draws, ≈ −1 ms; the cleanest first test of the render world (one entity, no content dependency) | 0.5–1 | medium: per-part hit flash, detach and damage visuals (P≈0.35 × 0.3) | pass bar set before building (draws −20, ms −0.8, NET-3 parity); revert if missed | renderer-writer queue |
| R16 | **Material consolidation offline (ASSET-COOK-1)** — do before R15/R17 (see scout verdicts): per-family materials, shared texture sets for siblings, KTX2 everywhere, strip dead emissive bindings, unify colour-in-tint vs colour-in-map | Fewer programs and draws (114 distinct materials today); faster uploads; consistent look | 1–2 | medium: look shifts (P≈0.4 × 0.3) | NET-3 visual baselines per family; program count line | Neon (3D taste) |
| R17 | **Render world (S5, RENDER-WORLD-1)**: C1 → draw lists by material family; static arena merged at load; flat draw list instead of walking ~3,300 objects | ≈ −4 to −6 ms; draws ~157 → ~60 | 2–3 | high: visual parity across ships/props, picking, culling (P≈0.5 × 0.8) | only after R2, R12, R15 pass; category by category with NET-3 per category; delete old path per cutover | brief after R15 + RENDER-CORE-0 + CONVENTIONAL-1 |
| R18 | **Effects system (S6, EFFECTS-1)**: one batched GPU effect system, effects as data, anchored to C1, driven by C2 | ≈ −2 ms; consistent effect timing and look | 2 | high: the look of every effect (P≈0.5 × 0.6) | NET-3 effect sheets (each effect at fixed ages); owner look check | brief after R17 slot |
| R19 | **Post stack (S7, POST-1)**: one merged pass at native resolution | ≈ −2 ms GPU; prerequisite for 60 fps | 1 | medium: bloom and grade look (P≈0.35 × 0.3) | NET-3 | after R17 |
| R20 | **One render route (ROUTE-1)**: delete or finish the worker-picture route by evidence | Half the bug surface in the frame path | 1 | medium (P≈0.3 × 0.4) | RENDER-CORE-0 evidence; route tests | ROUTE-RESIDUE-2 — LANDED (1d4b0b5be7; worker-picture route deleted) |
| R21 | **Budget gate + ratchet (NET-2)**: `npm run check:backend` fails on regressions in any R2 line; thresholds only tighten | Locks in every win | 0.5 | ~0 | — | after R2 (then run on every landing); landed: npm run check:backend (31e2e90c0c) |

**Later, deliberately (big and clearly better, once the guards exist):**
- **W1 — WebGPU, in two safe steps.** Step 1: move to three.js `WebGPURenderer` with `forceWebGL: true`. That puts the
  same node/TSL materials on the WebGL2 backend, so the port's visual risk is isolated from the API change. NET-3 must
  be at parity. Step 2: flip to the WebGPU backend. That gives cheaper draws, compute particles and render bundles.
  Only after R16–R19 have collapsed today's ~84 onBeforeCompile hooks and ~80 custom shaders into a few material
  families. First run the written benchmark (scripts/bench/webgpu-draw-cost/) on this laptop to get the real per-draw
  saving. Today's ~40 µs per draw is measured; the WebGPU figure is not yet. Confirm 0.186's WebGL2 fallback works
  here.
- **W2 — 60 fps preset**, once main-thread work is ≤ ~8 ms and the GPU fits. It may need a cheaper post or ~0.55
  scale on the integrated GPU. Decide once, by measurement.
- **W3 — Canvas HUD layer**, only if R5 cannot meet its budget in DOM.

## Scout verdicts folded in (RENDER-CORE-0, receipt .devshots/fleet/runs/RENDER-CORE-0.neon2.2026-11-29T13-19-23/RECEIPT.md)
- **Why every past batching trial lost:** each one wrapped the live per-entity Object3D + partsLibrary hierarchy
  instead of replacing it. What won: static up-front merging + authored LOD1 (Foundry deck 3.87 draws; freighter
  bow 308 → 15 draws). R17 law: an instanced actor has zero Object3Ds, zero proxy slots, zero per-frame bounds,
  zero hit-flash material clones; every kind's fixed-capacity InstancedMesh and program is built behind the veil.
- **R16 moves up — it is the prerequisite for R17:** 6,727 material slots across 829 GLBs share only 2,104 texture
  sets; **4,623 (68.7%) are tint-only duplicates** (hornet ≈ 41 draws; Ashline 20, incl. 10 tiny Retro thruster
  parts). Offline @gltf-transform: bake tint to vertex colour or per-instance colour, collapse to 1–3 materials per
  hull, weld micro-parts, emit enemy LOD1. Offline = no runtime risk until cutover; NET-3 guards the look.
- **Packages:** plain THREE.InstancedMesh (fits our 77 onBeforeCompile hooks); keep @gltf-transform (offline) and
  three.quarks for 3D bursts; reject @three.ez/instanced-mesh (shader patching collides with our hooks),
  pmndrs/postprocessing (peer three < 0.186; bloom.js already one merged composite), bitECS/miniplex (a second mirror).
- **R20 decided: delete the worker-picture route** (~6,771 lines: src/render/worker/*, ordinaryFlightPicture.js,
  pictureWorkerCandidate.js). It is gated off under the owner's settings, fails to mount when forced
  (`roster-opening-stock-rejected`), adds +33.6 s to startup and 5.7 GiB commit.
- **Live programs:** 135 programs compiled live in R6–R7 in the scout's run — R11 and R14 are not optional.
- **Projected main thread at R6:** ~30 ms JS + ~7 ms browser → ~8 ms JS + ~2.5 ms browser (draw 10.9 → 2.8,
  prepare 9.3 → 1.4, vfx 3.7 → 1.0, HUD per R5). Projection, not measurement.

## Failure modes we have already hit, and the guard for each
| Failure mode | Seen | Guard |
|---|---|---|
| Comparing different workloads (21 vs 44 ships; load window vs steady fight) | today, all month | R2 pinned scene; ship count beside every number |
| A busy host corrupts the measurements (Cursor at 36 GB, agents running in parallel) | today | check memory and other load before scored runs; quiet machine for R2 |
| Unverified landings pile up and are believed | today | Rule 4: one live capture per landing |
| Two systems for one job; flags left in | all month | Rule 2; deletion ledger in doc 21 |
| Tests that pin the old rule read as regressions | today | rewrite them with the new rule in the message (AGENTS.md) |
| Exact-path commits sweep another agent's hunks | today | commit finished piles on their own first (Cursor pile: d3da4017e9) |
| A fix moves cost elsewhere (e.g. loading moved before the veil doubles load time) | — | R2 time-to-control and peak-memory lines in the gate |
| A look regression from consolidation or a port | — | NET-3 visual baselines and an owner look at milestones |
| A cheap seat's work counted without review | earlier | Rule 5 |
| Agents tune locally instead of fixing the structure | all month | the stop rule; this ranked list |
| Runtime "adaptive" systems hide costs and whipsaw | all month | owner rule: no runtime adaptation; S9 |

## What is not established yet (don't build on these)
- What causes the 1–2 s early-fight freeze: content building vs feed/worker backlog (the worker had 99 retained
  replies at that moment). R3 decides.
- That 0.6 scale "bought nothing": measured on the callback; the live pin's viewport was not read back, and one
  scene measured 29 ms of GPU at full resolution. R2's ladder and a GPU per-pass line settle it.
- Whether the kill-key change dropped kills: R1's three-way count settles it.
- The ~7 ms "end state" total: a target until R2's ladder measures each system.

## Lead revision (2026-11-29, second lead) — what changed and why

Three findings re-order the list. Evidence paths are in each line.

1. **Freezes-while-effects-play are task starvation, not the render path.** When a fight frame overruns, Chromium keeps
   running animation frames but starves ordinary tasks for seconds: worker `message` events and timers arrive 3–15 s late
   (.devshots/director/polish/mirror-feed-1/mirror-feed.json: 93% of stale rows "posted by the worker, not yet delivered",
   timers late p50 3.7 s). Poses already travel through shared memory; spawns, deaths and every reliable reply do not.
   **Fix (T1, in flight):** the worker writes replies into the SharedArrayBuffer ring and the frame drains it (pull model).
   The ring existed behind `?simEnvelope=1` and was never turned on. Same lesson for every async pipeline: anything the
   picture depends on must be pulled inside the frame, never wait for a task (asset admissions, compile completions).
2. **The ~24 ms floor is bookkeeping, and the audit names it.** Waste census (this revision): per-draw readiness guard
   (~6 ms incl. program switches), whole-scene matrix walk + projection over ~1,159 dormant instance chunks (~2.5 ms),
   residency sweep + two rebind passes + hit-flash re-traversal every frame (~3 ms), ~20 unconditional prepare steps,
   field-effect queries per emitter per candidate (~1 ms), HUD layout/paint (~4–7 ms native). Seven mechanisms feed sim
   positions to render; eight overlap on asset residency; ten react to frame time; ~43 `frameCostFixOn` switches keep
   dead alternate branches; ~11 clocks tick outside the runner.
3. **Memory is ~5 GB in a fight** (renderer 3.0 GB private, GPU process 2.2 GB, live sample 2026-11-29; game-lock job peak
   commit 7.2 of 8 GB). Paging under host pressure is a credible cause of the owner's 1–4 s frames. Budget it.

Revised order (each row still obeys the rules above; renderer.js keeps one writer):
- T1 pull-model reply transport (simLaneMain/worker) — in flight. Gate: mirror age p95 < 150 ms, unborn/orphan ≈ 0.
- R11+ POPIN-RENDERER-1 finish (pools pre-sized behind the veil, Again rebuild, refill) — in flight.
- T2 **No adaptation, no switches:** delete every governor (adaptive/GPU-budget/smooth DRS, auto present governor,
  hitch gate, frame-time-keyed shadow refresh and vfx caps) and bake + delete every `frameCostFixOn/Pending` switch,
  keeping the shipped branch. Delete the worker-picture route (R20), `rigidOpaqueBatch*`, `compiledWorldDrawCommands`.
- T3 **Bind on change (R7 widened):** memoize draw readiness per frame; skip clean static subtrees in the matrix walk;
  dormant chunks out of the scene graph; residency event-driven; one bind per (entity, life, recipe, appearance);
  prepare steps early-out on dirty bits; camera clearance on cell change.
- T4 one frame loop (R8) + HUD remainder (picking on pointer move, threat halo/minimap at their rates).
- T5 one pose store (survivor: the snapshot fence) and one residency authority, then the run manifest (R14).
- T6 material collapse (R16) → enemy render world by kind (R17) → effects (R18) → post (R19).
- T7 memory budget: target < 2 GB total in a round-6 fight; heap snapshot + GPU texture/geometry census; CPU copies freed.
- R9 sim step continues; R21 `check:backend` ratchets every line above.

## Status, 2026-11-29 afternoon (third lead: Claude Opus, after the Devin lead's quota ran out)

Reference capture `.devshots/perf/r1-lead2-1313` (round 6, otherLoad 0.17, before the governor removal): 28.9 fps at
the 30 cap, frame p50 33.3 / p95 50 / p99 66.7 / max 200 ms, 5 frames over 100 ms in 6.5 min, callback p50 13.3 ms
(was ~24–30), render p50 9.0, UI p50 1.2; mirror age p95 −40 ms; world clock spread 0; world pace 0.998 (worst 10 s
0.952); worker complete-step p99 worst window 26 ms; memory peak 5.8 GB; programs after veil 4, on glass 0; late
bodies 11 (10 freight stowaway Wasps, 1 Atlas), stand-ins 1; frameCapSeen [30, 60] (the governor still flipping).
Long frames: 80 % have a short callback — the time is GPU/native after it, so the next frame-time lever is the GPU
(R17–R19) and the memory budget (T7), not more script trimming.

Landed this afternoon:
- POPIN-RENDERER-1 finish (d53b83747c) and the R18 effects slice the Devin lane left (9aec204190: one draw per
  drive for forges/throats, single-pass additive trails, one presented pose per body per frame, shared field reads).
- **T2 done:** every runtime governor and the hitch ladder deleted, Auto on iGPU = native and a fixed 30
  (bae7769a2d); every `frameCostFixOn/Pending` switch baked (7a1e5c4199 + this lead's renderer bake) and
  `src/render/frameCostSwitches.js` deleted. Settled ships' idle motion now runs every frame (it ran every 3rd
  frame — 10 Hz at the 30 cap — the owner's "pumps like a lower framerate").
- Stowaway pop-in: a Swarm ship is packet-owned from birth when it has a representative recipe (not "when it is
  team 1"): stowaways (team 2) no longer race a direct authored build, and a hostile with no recipe (champion,
  scripted boss) is never hidden from the mirror.
- In flight: R20 worker-picture route deletion; T7 memory budget; R2/R21 `npm run check:backend`.

Still open, in order: re-measure late bodies/stand-ins; T7; GPU per pass on the iGPU (post chain ~4.3 ms, scene
~14 ms at native) → R19 post merge and R17 render world; T3 bind-on-change (lower priority now that the callback
is ~13 ms); R13/R14 one feed + run manifest; sim step p99 26 → 8 ms (R9); the three-way kill count (R1).

**Measured after the fixes (ec0da7303e, `.devshots/perf/check-backend-20261129-140111`, quiet machine):** 28.5 fps,
callback p50 12.1 ms, late bodies 3 (was 11), stand-ins 0, after-veil programs 1, frameCapSeen [30], memory 5.4 GB;
`npm run check:backend` passes and its budgets are ratcheted (c631f6bec3). Long frames cluster in the busy first
~140 s of the round (≈25 % of frames there present at 50 ms), then the round is smooth. Breakdown
(`.devshots/perf/owner-ab-lead2`, diagnostic run, numbers inflated by the profiler): GPU on a held fight frame
15 ms (world 8.6, post/bloom chain 5.8) — not the limit at 30; hiding the HUD removes ~5 ms of native
style/layout/paint per frame; the renderer's `prepare` stays ~7–8 ms even with the whole world hidden (bookkeeping
→ T3, in flight). Remaining late bodies: one stowaway on the direct path, an ambient tanker (Atlas) and a faction
Warden whose hulls are not in the run's stock (in flight). Next after T3: the HUD's native cost (W3 canvas HUD or
fewer live DOM nodes), then R17.

**Evening, quiet machine (86eda6f20a, `.devshots/perf/check-backend-20261129-203441`, other load 0.02):** 29.6 fps at
the 30 cap, frame p95 33.4 ms, 0.15 frames over 100 ms per minute, callback p50 11.4 ms, late bodies 0, stand-ins 0,
on-glass programs 0, memory peak 5.2 GB, world pace 0.997. Busy-fight window (first 140 s): 8.1 % of frames over
50 ms (was 22.5 % at ec0da7303e); the thinned-out tail 0.1 %. Landed since the afternoon: faction presence gated out
of Swarm + stowaway stock claim (005e5d5467), bind memo (b9ca932925), spawn reconcile gate (ad270ca0c2), HUD glance
chrome by one stylesheet rule (4973d5178b), shared-texture refill draws (0719282cb3), census credits ready off-glass
hulls (34eec020e2), transmission targets released (8439c93a8f), lean worker source (daa3d8c5fb).
On a loaded machine the round-6 seam start still builds its stock during the intro countdown and loses the race
(POPIN-4). A host crash at ~20:00 (five agents + a capture) killed the first lane wave; at most three agents now.
In flight: POPIN-4, BIND-2, MEMORY-2. Queued: HUD-NATIVE-1, ROUTE-RESIDUE-1.

**POPIN-4 landed (0d04a12ec9, Gemini lane, reviewed):** every Swarm round — door, round-6 seam, Again, between rounds —
starts with its ship stock complete, also under 25 % extra CPU load (0–2 late, both concealed stowaways; 0 on Again).
Causes: Again's opening cohort stayed frozen from the first launch so every stock row was refused; run end discarded
the idle stock; Armory/Pilot Cards/Refit (`mode 'paused'`) aborted the next-wave build; `wave_intro` could go active
before the stock existed (now held by `run:waveStockHold`, Swarm only, 120 s ceiling; check:sim unchanged).
Cost: launch → control 37.7 → ~57 s on the round-6 seam, because the stock build runs after the arena cook instead of
beside it — over doc 23's +10 % guard. LOAD-TIME-1 (in flight) overlaps them. Again → control 7.8–8.7 s.
Seats tonight: neon1 and dsx are out of credits/usage; Devin acct1/2/4 cannot run SWE-2.1 Max or Sonnet; devin3 (two
sessions) and neon2 work. BIND-2 is parked: its patch made render-package-pilots allocate without bound (88 GB).

**MEMORY-2 partial (eae3a7f74a, Devin lane, reviewed and pushed):** idle decode workers retire; byte-identical shader
sources dedupe; plain/instanced/instance-colour/vertex-colour draws share canonical vertex programs via a per-draw
feature uniform (vendor three.js patch). Programs ~333 → 277; gate capture memory peak 4.9 GB (was 5.2–5.8); frames
look right. Not done: GPU-process malloc ~1.5 GB, renderer partition_alloc ~0.67 GB, V8 ~0.76 GB remain; target
< 2 GB unmet. Owed: a quiet-machine `check:backend` on this commit — its busy capture (49 ships, other load 0.12, other
lanes' edits in the tree) read callback p50 19.7 ms / world pace 0.963, in line with ship count but not a clean read;
revert the per-draw-uniform part if a quiet run shows the callback regressed.

**HUD-NATIVE-1 partial (6087e5104e, Devin lane, reviewed and pushed):** target micro-bars on a fixed 96×24 instrument
(one transform per bar, no per-frame SVG resize), speed-dial needle/visor/halo writes only on change, cursor classes
only on mode change, `contain: layout style` on moving markers and independent flight panels (no paint containment:
marker glow overflows). Native time outside the callback 6.86 → 6.47 ms/frame (owner-ab), HUD DOM mutations 47.7 →
40.7 per frame; bench shots unchanged (pixel diff confined to the easing speed dial). The 2 ms target needs a redesign:
~40 genuine per-frame mutations remain (world markers, contact rows, instruments) — doc 23 W3 (canvas HUD layer) or one
batched compositor-only marker layer.

**2026-11-30 ~01:40 — two reverts, one open blocker (third lead).** `node scripts/check-game-playable.mjs` (New Game →
Adventure → Save → Continue; never run by the Swarm round-6 gate) found New Game broken twice: MEMORY-2 eae3a7f74a
(canonical vertex programs pushed SF_ActionPrimitiveMatter over the vertex-attribute limit — pushed, reverted) and
ROUTE-RESIDUE-1 a120f5ed53 (opening publish touch "no-selected-color-draw"; it had also swept in BIND-3's unverified
chunk-dormancy hunks — never pushed, reverted in 90bf393e96; re-land in pieces). Open: HULL~LOAD — after Continue
the player's ship is not drawn (not POPIN-4) → CONTINUE-HULL-1 (Devin, bisecting today's commits).
**Rule added:** the gate covers only the Swarm seam. Every landing that touches loading, opening, shaders or the
renderer also runs `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` and must not
lose a check. (Doc 23 R21 should fold it into `check:backend`.)

**2026-11-30 ~02:20 — state on master 4cec48b59b.** `check-game-playable` 18/18 (New Game, Save, Continue with the
ship drawn — CONTINUE-HULL-1 fix 52a1d0e2af; stale modulepreload resynced 4cec48b59b). `check:backend` on a quiet
machine: 26.9 fps, 0.38 over-100/min, world pace 0.991, late 3, stand-ins 1, on-glass 0 — but **51 ships** (budgets
were set on a 29-ship run), so callback 19.1 ms / p95 66.6 / worker p99 34.6 broke budget. Ship count per run varies
29–53 with the bot's kill rate and every cost line scales with it: **R2 (pin the reference scene) is now the gate's
biggest gap** — until then compare captures only at similar ship counts. Memory 5.7 GB with MEMORY-2 reverted.
In flight (Devin acct3, the only working seat): LOAD-TIME-1, MEMORY-3. Queued: BIND-3 (patch in
.devshots/fleet/crash-2026-11-29 + a120f5ed53), ROUTE-RESIDUE re-land (a120f5ed53 minus BIND-3, plus the
loadWindowLibrary repair), R2 pin, HUD redesign (W3).

**2026-11-30 ~04:30 — LOAD-TIME-1 and MEMORY-3 landed (Devin acct3, reviewed; playable 18/18 re-run by the lead).**
- LOAD-TIME-1 (321660ddc6): flight stock now cooks alongside the arena cook behind the same veil (visible opening
  admissions keep fixed priority 0.65 ahead of hidden ship stock 0.75). Door route launch → control 55.1 → 32.0 s,
  round-6 seam 41.8 → 37.5 s; Again recook overlaps too (final Again timing not yet re-measured).
- MEMORY-3 (c3aa217a49, 3740dd5ede, 9bf88140a2, 9c8819966d): MEMORY-2's savings re-landed safely — idle GLB/KTX2
  workers retire (28 → 8 live workers), byte-identical shader programs share one GL program, static texture CPU
  payloads release after proven upload, canonical vertex programs only when the merged attribute count is safe, and
  the opening gate understands shared program aliases. Gate memory peak 5701 → 5318 MB, after-veil programs 5 → 0.
- Gate on 9c8819966d (33 ships): 28.2 fps, p95 50.1, callback p50 14.6, worker complete-step p99 38.2 (over budget;
  render-only changes, sim untouched — scene variance until R2 pins the reference).
Next (only devin3 works): R2 pinned reference scene; BIND-3 smallest piece; ROUTE-RESIDUE re-land in pieces; W3 HUD.

**2026-11-30 ~05:30 — ROUTE-RESIDUE-2 landed (1d4b0b5be7, Devin):** the worker-picture route's leftover readers,
recovery-only legs and probe arms are gone (−3,062 / +182 lines) without BIND-3's dormancy hunks; playable 18/18 three
runs in a row, check:sim unchanged. **New blocker found by three lanes: about one New Game in five fails to start**
("Required authored publish touch failed: no-selected-color-draw") on unmodified master — a startup race, now
STARTUP-FLAKE-1 (Devin). HungerG (OpenCode, free) joined the fleet and is on ASSET-COOK-2 (R16 for the rest of the
fleet); DeepSeek waits for account 2's OpenCode Go key.

**2026-11-30 ~06:30 — the New Game startup race is fixed (STARTUP-FLAKE-1, 4a8f14a70c, Devin):** package-pool
promotion could move a required opening ship's hull panels into the cross-owner instance pool while the opening
publish proof was in flight; the proof then found no direct colour draw and failed the whole start. The required
touch now accepts "no-selected-color-draw" only when the root's colour surface is entirely pool-backed (the pool
chunk is admitted on its own). Deterministic fixture test/startup-publish-touch-proxy-race.test.mjs; five
consecutive check-game-playable runs 18/18; check:sim unchanged. Also 888b354111: game-lock's no-job path launches
Node correctly (the pinned gate's capture could not start). GATE-PIN-1 (dd22ba1ff8): the gate replays a fixed input
tape over sim s 10–120 of round 6 — 21 ships every run, cbP50 21.6–22.2 ms, fps 27.1–28.3 (three quiet runs).

**2026-11-30 ~07:45 — HUD markers on one canvas, round-stock hold fixed, ship cooks reviewed (pushed 62e0fc9224):**
- HUD-MARKERS-1 (f8fd838393, Devin) + lead fix f10bd5c404: the per-frame world markers (contact marks, lock
  diamond/ring, lead pip, target arcs, threat ring, objective arrows, sense pips, aim tag) draw on one DPR canvas
  instead of ~40 moving DOM nodes. Lead fix: the canvas read its type tokens from :root, where the size is an
  unresolved max()/calc() and the face is undefined, so every label fell back to 12 px bold and ignored the player's
  text-size setting; it now resolves size and face through a hidden probe inside #hud. Before/after shots match.
- HOLD-FIX-1 (dbc738736c, DeepSeek via OpenCode Go account 2): REVIEW-NIGHT-1 findings 2–4 — the round-stock hold is
  owned per prep (a re-plan hands its share over instead of releasing early), a wedged admission releases at a
  wall deadline measured only while the player waits at the wave intro, and a stale wave can no longer downgrade it.
- ASSET-COOK-2 (HungerG): of ~20 cooked families, six were reverted after measurement/tests — scissorwake, red_kite,
  helios_span_dmc (engine plume lost: the cook drops the `drive: core` node extras), kilnback (tint shift), Kestrel
  (lost the named cyan accent that sector profiles recolour and the isolated personal-mark piece), Mule (hull surface
  moved under authored cargo seats). The lane certified all of them "identical to eye"; the packet now requires a
  measured drift check per family. A shared-service OpenCode session survives killing its client (interrupt it at the
  service). Cooks also silently dropped fitted wreck collision for ten hulls (release-hash pins in
  src/data/wreckHulkCollision.js) — re-qualified after re-measuring shape (778ec44c16, 62e0fc9224). All 422 render
  packages fresh again.
- Gate on a quiet machine (pinned, 21 ships): run 1 cbP50 20.5 ms, fps 29.4, p95 50.0, pace 0.987 — but
  **programsOnGlass 3** (three unnamed `physical,STANDARD,uv` programs compiled in one 11.7 ms pass at ~15 s); run 2
  PASS with 0 on glass, cbP50 23.6. An intermittent on-screen compile — open item. The lanes' "frameP95 66.7" was
  machine load, not a regression.
BIND-3 LANDED (8a34455b9a, hidden instance chunks off the per-frame path). Next: the on-glass compile flake, REVIEW-NIGHT-1 findings 1/5/6/7, W3 HUD remainder.
