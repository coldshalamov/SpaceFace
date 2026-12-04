<!-- LIFETIME: LIVE — the only active engine/performance plan. Supersedes SPEED_CHECKLIST.md. -->
# Engine plan (lead, 2026-12-04)

The single plan of record for the engine. Every earlier performance or architecture plan is reference only.
Each phase has an exit test that a **script** checks. An agent saying "done" counts for nothing. Any session,
after any reset, continues from the first unmet exit test; nobody writes a new plan.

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
- Crowd families (ships, rocks, bullets, pickups, debris) in a Rust→WASM core sharing one module and memory with
  the physics engine; column tables; one spatial grid per step; owned deterministic sleep; bullets as data; AI
  time-sliced; zero allocation per step. Cold systems (economy, story, stations) stay in JavaScript.
- Deterministic math (own sin/cos/atan2/sqrt-based helpers) used by JS first, then by Rust, so ports replay exactly.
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

## Status log
- 2026-12-04: Phase 0 set by the owner. Sim baseline: `check:sim` exact on master; perf-crowd sim cpu ≈ 33-37 ms on
  the loaded laptop.
