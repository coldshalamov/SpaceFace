> **HISTORY ONLY (12-10).** This is not the plan and gives no orders. The plan is `plans/first-hour/README.md`.

<!-- LIFETIME: LIVE — the only active engine/performance plan. Supersedes SPEED_CHECKLIST.md. -->
# Engine plan (lead, 2026-12-04)

The single plan of record for the engine. Every earlier performance or architecture plan is reference only.
Each phase has an exit test that a **script** checks. An agent saying "done" counts for nothing. Any session,
after any reset, continues from the first unmet exit test; nobody writes a new plan.

## How work is checked (owner, 2026-12-04: "cut the bullshit… just get the code written")
- **Every edit:** focused `node --test`, `cargo test` for the core, and `node scripts/engine/behaviour-lock.mjs check`
  (all replays, headless, minutes). That is the whole loop. No game boots, play scripts, probes or captures.
- **Once per landed family** (e.g. all bullet code moved and the old code deleted): the lead boots the game once and
  looks. The T4 VM takes one speed number. Nobody else boots.
- **Ports are judged "plays the same" (owner, 2026-12-04, AGENTS.md drastic rules).** A commit that moves a system to
  the new engine passes when every replay is deterministic run-to-run, nothing crashes, the event and population
  digests stay close to the old path, and every reward or kill-credit difference is explained by contact chaos, not a
  credit bug. The lead re-records in the next commit. Bit-for-bit parity with the old engine is not required.
- **Re-recording replays:** lead only, and only when the event-log and population digests are unchanged and just
  the state hash moved (same gameplay, different float bits), **or** for a deliberate gameplay/data change landed in
  its own commit (e.g. the model census re-measured after an art update, 2026-12-04). Never mixed into a port
  commit. Any other moved replay is a bug in the change.
- **Code lanes run in parallel with Phases 1–3.** New files (core crate, loaders, unit tests) start now; edits to
  existing simulation code wait only for the behaviour lock's first commit. Render fixed-cost work (lights, room
  LODs, prewarm manifest) starts now — it survives any renderer and is the frame-rate the owner feels first.

## Phase 0 — Goals (owner, 2026-12-04) ✅
| Requirement | Value |
|---|---|
| Design machine | the owner's laptop: Intel Core Ultra 7 155U, built-in Intel graphics, 60 Hz panel |
| Frame rate | steady 60 fps (16.7 ms) in the worst fight, default 1280×720 Balanced; never a lower setting |
| Worst fight | ~60 ships, ~300 rocks, ~2,000 bullets + particles on screen at once (owner: "dozens, not hundreds") |
| Platforms, day one | Electron desktop app, desktop web browser, **phones** (touch, weak GPUs) |
| Must never break | saves keep loading; simulation stays deterministic (replays exact); nothing in the game is lost |
| Frame budget (laptop) | simulation ≤ 4 ms/step · render preparation ≤ 4 ms · GPU ≤ 10 ms · interface ≤ 1 ms |

## Phase 1 — Full inventory (exit: `node scripts/engine/inventory.mjs --check` = 100% classified)
Script-generated `design/program/engine/inventory.json`: every src file and every system in the update order,
classified hot / warm / cold (per-object per-step or per-frame = hot), duplicate groups, dead code, every saved
field, every draw path, and the feature + test each belongs to. Each file gets a destination: keep, port (to which
core module), merge (into which), delete.

## Phase 2 — Behaviour lock (exit: every hot/warm feature in the inventory maps to ≥1 passing replay)
Deterministic replays of every mode and feature (Swarm rounds and bosses, Adventure sectors, tether, mining,
economy, save/load), each recording full state hashes, the event log and the per-frame **draw list** (what should
be on screen, not pixels). Runs headless in minutes. This is how "nothing is lost" is checked by a machine.

## Phase 3 — Final design + proof prototype (exit: prototype meets the frame budget on the laptop)
Exact target structure (written by the lead in `design/program/engine/TARGET.md`):
- Crowd families (ships, rocks, bullets, pickups, debris) in a Rust→WASM core (`engine/crowd-core`, plain
  `cargo build --target wasm32-unknown-unknown`, raw exports, the built `.wasm` committed so nothing else needs
  Rust); column tables in f64; one spatial grid per step; owned deterministic sleep; bullets as data; AI
  time-sliced; zero allocation per step; iteration order equals today's insertion order; `state.rng` drawn by one
  owner in today's order. Cold systems (economy, story, stations) stay in JavaScript.
- Physics boundary: start as a separate module exchanging column buffers with the prebuilt Rapier
  (`@dimforge/rapier3d-compat` 0.19.3). Sharing one memory with Rapier needs Rapier compiled from source; decided at
  the physics port by whether a source build reproduces `check:sim` exactly.
- Deterministic math: `src/core/detMath.js` is a bit-exact port of V8's fdlibm (0 mismatches on 2M inputs per
  function, 297c7fe8e32). V8's own `Math.*` already equals it, so the JS simulation keeps native `Math.*` (the port is
  ~2× slower for sin/cos) and **no codemod runs**. The Rust core ports the same fdlibm code, so JS and Rust agree to
  the bit. Exception: V8 13.6's `Math.pow` uses the platform libm; a `pow` call site moves to `detMath.pow` (with a
  lead re-record) only when its code is ported to the core.
- One feed: the simulation writes one shared render table.
- Render on its own thread (OffscreenCanvas): thin instanced layer, one draw per mesh×material, WebGPU with a
  WebGL2 path of the same shape (phones), every program prepared at load from a content manifest, baked static
  lighting + a 4-light dynamic pool, static-room LODs.
- Interface redraws only on change.
Stand-alone prototype with a synthetic worst fight on the laptop. Miss → redesign before porting anything.

## Phase 4 — Foundation (exit: core runs inside the game behind one boundary; all replays still exact)

## Phase 5 — Port family by family (exit per family: all replays exact + old code deleted + inventory lines done)
Order: bullets → pickups/debris → rocks → ships/AI → physics → render families. Saved patches from the stopped
sim jobs (`.devshots/handoff-2026-12-04/S1-*.patch`, `S2-*.patch`) are inputs to this phase.

## Phase 6 — Cutover (exit: zero imports of any legacy path; full replay set exact)

## Phase 7 — Performance on the clean structure (exit: Phase 0 budget met on the laptop worst fight)

## Phase 8 — Permanent guards
Speed budget and art budgets (triangles, materials, lights) in the automatic checks; architecture lint forbids crowd
objects outside the core.

## Wave board (lead updates as waves land; a session after a reset resumes from the first open line)
- Wave 0 (no sim edits): behaviour lock · crowd core crate ✅ dd4ea2e2f6c · transform table / ColumnVec3 ✅ 9386cf89c3a
  (1.5× accessor cost, accepted: hot loops move into the core) · ColumnVec3 wired, the only path ✅ b522384e296 · detMath port · 4-light pool · Foundry room LODs ·
  content manifest ✅ e0fa403dab6 · behaviour lock ✅ 17 replays · detMath ✅ 297c7fe8e32 (no codemod) · 4-light pool ✅ (look pending) · inventory ✅ 9e2706372c9 · dead-file deletion (DeepSeek) · legacy clock deletion (Neon).
- Wave 1 (render only): instance layer ✅ 36a619e332b (unwired; 54 draw keys vs 2,660 draws) · world-stills render lock · one presentation clock (presentationSimClock → worldFrame).
- Wave 2 (lock ✅ 17 replays): ColumnVec3 wired into `makeEntity`
  behind a flag, all replays exact, flag removed · bullets into the core + patch S1, projectile Rapier branch deleted.
- Measured sim cost, swarm12 laptop (lead, 2026-12-04, `bench-sim-fight --scene=swarm12 --profile`): step ~36 ms
  = tacticalAI 13.0 (think 8.3: sensorBatch 4.0, decisions 2.8; classify 1.8) · physics 9.8 (authority 8.0, Rapier
  worldStep 5.6, sync 1.7) · fields 2.7 · flight 1.5 · weapons 1.5 · sweepProjectiles 1.1 · the other ~50 systems
  4.5 together. Order follows cost: AI → physics (owned sleep, S2) → fields; story-system scans are not worth it yet.
- Wave 3: AI perception/think cost (running) · pickups/debris → rocks + owned sleep (patch S2, save migration) → ships/AI motor · HOT story systems switch
  from full scans to core queries (one Haiku job per system, each checked by the replays).
- Wave 4: one render table (publication group deleted) · instance layer wired, batching group deleted · readiness
  collapsed to manifest + residencyManager · render thread (OffscreenCanvas) · WebGPU/WebGL2.
- **Running build workflows (lead, 12-04 13:30), the resume point after any reset:** `lean-gameplay-frame` (sim->render
  table without ACKs, bodies on the instance layer, merged static room + stored light + 4-light pool, change-only HUD,
  effects pool; tracks behind `SF_RENDER_PATH=legacy|lean`, patches of failed steps in `.devshots/lean-frame/`) ·
  `lean-sim-step` (staggered AI decisions + one perception grid + hostility table behind `SF_SIM_LEAN=1`; HOT story
  systems' entity scans -> queries, exact; failed steps in `.devshots/lean-sim/`) · bullets into the crowd core
  (plays-the-same, then the lead flips + re-records) · then a second sim workflow: rocks/pickups/debris into the core,
  Rapier fed in bulk, owned sleep (patch S2).
- Lead boots once per landed wave; the T4 takes one speed number per wave.

## Status log
- 2026-12-04: Phase 0 set by the owner. Sim baseline: `check:sim` exact on master; perf-crowd sim cpu ≈ 33-37 ms on
  the loaded laptop.
