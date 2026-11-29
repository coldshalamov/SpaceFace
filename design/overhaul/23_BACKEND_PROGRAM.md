# 23 — The backend program: the complete solution set

2026-11-29. Plan of record for making SpaceFace run like a shipped game. Read with [21](21_ONE_OWNER_PLAN.md)
(owners, measured split, the owner's symptom table) and [22](22_UNIFIED_SYSTEMS.md) (contracts and the ten
systems). This doc is the PROGRAM: every work package, its order, its gate, and the safety net that lets large
changes land without regressions. Any agent can take the next unblocked package from the table and run it.

## The end state (one paragraph)
The sim runs a fixed 60 Hz step in a worker inside an 8 ms budget and publishes one feed: a table of presented
things and an ordered fact stream. Before a run starts, everything it can show is loaded, compiled and resident;
after the veil nothing is built. Each frame the main thread builds one presented-world table on one clock; a
render world turns it into ~60 draws by material family; one effects system and one post pass run on the GPU;
the HUD writes only what changed. Quality is a preset chosen once. Every system reports its time and its
"waste counters"; a reference-scene gate fails any change that regresses them. Main-thread game work ~7 ms at
round-6 density — far inside 33 ms (30 fps) and 16.7 ms (60 fps).

## Rules every package obeys
1. One owner per job (doc 21). Extend the owner; never add a second.
2. Nothing reacts to measured frame time at runtime (owner rule). Fix the cost.
3. Nothing is built, decoded, linked or uploaded after the veil. Content is known in advance.
4. Build beside, cut over, delete: new module next to the old path, proven on the reference scene, then a
   cutover that deletes the old path in the same change. No flags left behind.
5. Every package quotes the reference-scene lines before and after, opens the frames, and updates the
   symptom table in doc 21.
6. Determinism: `npm run check:sim` holds unless the package intends to move it (then re-record and say so).
7. One writer at a time in src/render/renderer.js; one game instance at a time (game lock).

## P0 — The safety net (first; everything else is judged by it)

| Package | What | Gate it creates |
|---|---|---|
| **NET-1 Reference scenes** | Fixed-seed, fixed-stop scenes: Swarm R6 Foundry (start-round seam), Swarm R12, opening from the door, Adventure flight route, one Again cycle. One command runs them headless or inactive and prints one line per owner. Ship count beside every number. | the comparable "before/after" |
| **NET-2 Budget gate** | `npm run check:backend`: fails if a reference scene regresses past thresholds. Thresholds: per-system ms, draws, world pace (worst 10 s ≥ 0.99 target), frame p95/p99, clock spread 0, after-veil work 0, drawn-vs-pose 0, markers/stand-ins on glass 0, kill counts conserved (worker = listeners = painted). Ratchet: a threshold may only tighten. | regressions blocked |
| **NET-3 Visual baselines** | Same scenes held at fixed ticks → screenshots; per-image diff with tolerance and a human-readable diff sheet; an agent must open diffs over tolerance. Protects the look through every port (incl. WebGPU). | "looks the same or better" |
| **NET-4 Hitch recorder** | HITCH-RECORDER-1 (in flight): the owner's real sessions → 30 s reports on Ctrl+Shift+H and on any frame > 750 ms. | his 1–4 s frames become data |
| **NET-5 Motion invariants** | Per frame, per on-glass entity: drawn transform vs feed pose → frozen-while-world-moves, blip (> v·dt allowance), wrong-clock; effects whose anchor is frozen. Counted by type. (MIRROR-FEED designs it.) | the owner's visual symptoms are numbers |

## P1 — The waste hunt (systematic, not by luck)
The repo keeps yielding "built then thrown away" surprises because nothing counts waste. **WASTE-1** adds
detectors that must read zero (or a fixed small number) in steady play, reported per system in the reference
scene:
- geometry/material/texture/program constructed and disposed per second; Object3D created per second;
- buffer and texture uploads per second after the veil;
- JS heap growth per second and GC pauses (Electron `--trace-gc` run, or `performance.memory` sampling);
- per-frame scene traversals per system (how many times something walks the scene graph);
- DOM writes whose value did not change; layout reads after a write in the same frame; `querySelector*` per frame;
- `postMessage`s and structured-clone bytes per frame; JSON stringify/parse in frame paths;
- program switches and uniform uploads per draw;
- listeners, timers and intervals alive (leaks);
- per-entity work that runs every frame for things that did not change (the "re-sync" pattern).
Then **WASTE-2** runs them all, ranks offenders by ms, and files each as a small package (or folds it into the
system package that deletes it). Re-run after every system cutover. Gate: NET-2 thresholds include the detectors.

## P2 — The systems (doc 22), in dependency order

| Package | System | Depends | Size | Seat | Gate |
|---|---|---|---|---|---|
| **CONTRACTS-1** | C1 presented-world table, C2 fact stream, C3 run content manifest as code types + fixtures + adapters from today's data | — | 1 session | strongest | fixtures round-trip; consumers can read them |
| **SIM-STEP-1** (in flight) | S1 sim scheduler: staggered AI cohorts, one ordered consequence phase, shared spatial queries; fix the stowaway leak in Swarm | — | 1–2 | Neon/Claude | step ≤ 8 ms p99; pace ≥ 0.99 |
| **HUD-RATE-1** (in flight) | S8 HUD: per-element rates, no-op writes skipped, no per-frame queries; then reads C1/C2 | CONTRACTS-1 for phase 2 | 1 | Claude/Neon | HUD ≤ 0.7 ms + its layout |
| **NO-WHIPSAW-1** | S9 quality: preset once, delete governors (resolution part landed: bbb6453041) | renderer writer | 1 | Claude | one cap, constant scale |
| **POPIN-RENDERER-1** (in flight) | markers never on glass; cast programs linked before the veil; Again rebuilds | renderer writer | 1 | Claude | no marker/stand-in on glass |
| **FEED-1** | S2 world feed: one transport sim → C1 rows + C2 facts; mirror kept only for UI/saves/inspect; ACK/merge behaviour so nothing lags seconds | CONTRACTS-1, MIRROR-FEED report | 1–2 | strongest | drawn-vs-pose 0; mirror never read in src/render |
| **CONTENT-1** | S4 content library: C3 manifest → standard loaders (GLTF + KTX2 + meshopt), compileAsync of every program, uploads before the veil, resident for the run; pools sized to the manifest's worst case | CONTRACTS-1 | 2 | strongest | after-veil work 0; late 0; Again from cache |
| **RENDER-WORLD-1** | S5: C1 → draw lists by material family; shared materials with per-instance params; player ship merged by material; static arena merged at load; flat draw list instead of the scene walk | CONTRACTS-1, CONTENT-1, RENDER-CORE-0 + CONVENTIONAL-1 findings | 2–3 | strongest, one writer | ≤ 60 draws; render world ≤ 4 ms |
| **EFFECTS-1** | S6: one batched GPU effect system (three.quarks or equivalent), effects as data, anchored to C1, driven by C2 | CONTRACTS-1, RENDER-WORLD-1 slot | 2 | Neon/Claude (taste) | effects ≤ 1 ms; NET-3 parity or better |
| **POST-1** | S7: one merged pass (bloom, grade, tonemap) at native resolution | RENDER-WORLD-1 | 1 | Neon/Claude | GPU post ≤ 4 ms; NET-3 |
| **ASSET-COOK-1** | Offline: consolidate materials per family (gltf-transform), shared texture sets for siblings, KTX2 everywhere, strip unused emissive bindings; unify colour-in-tint vs colour-in-map | CONTENT-1 manifest shape | 1–2 | Neon (3D) | materials per family down; program count down; NET-3 |
| **ROUTE-1** | One render route: keep the window renderer; delete or finish the worker-picture route by evidence | RENDER-CORE-0 | 1 | Claude | one route in launcher and tests |
| **OBSERVE-1** | S10: named scopes in every system, budgets in one table, NET-2 wiring | each system as it lands | ongoing | any | every package quotes its lines |

Parallel lanes at any time: one renderer-writer lane (POPIN → NO-WHIPSAW → RENDER-WORLD → EFFECTS → POST),
one sim lane (SIM-STEP → FEED sim side), one content lane (CONTENT-1, ASSET-COOK-1), one UI lane (HUD), one net
lane (NET/WASTE/OBSERVE). The game lock serialises live checks; each lane proves on fixtures/held frames first.

## P3 — The convergence loop (how inference converges instead of hill-climbing blind)
1. Run NET-1. Read the symptom table and the per-system budget table.
2. Take the unblocked package whose system is furthest over its budget (or whose symptom the owner named).
3. Build beside, prove on fixtures, cut over and delete, run NET-1/2/3, open frames.
4. Independent review (an Opus/Fable reviewer reads the diff against this doc's rules) before landing.
5. Update doc 21's symptom table and ledger. Repeat.
Stop rule: a change that does not move its own budget line, or moves another system's line the wrong way, is
reverted, not tuned.

## P4 — Future, deliberately later: WebGPU (and other big-but-clear wins)
**WGPU-1 — three.js WebGPURenderer.** Unambiguously better once the render world is unified: cheaper draws
(~5–10 µs vs ~40 µs per draw here), compute-shader particles and culling, render bundles. Prerequisites:
RENDER-WORLD-1, EFFECTS-1, POST-1, ASSET-COOK-1 landed (they collapse ~84 onBeforeCompile hooks and ~80 custom
ShaderMaterials into a few material families, which is what makes a port tractable), and NET-1..3 green.
Method: port the few material families to TSL node materials; run both backends against the same contracts on the
reference scenes until NET-3 (visual) and NET-2 (budgets) say parity or better; then delete the WebGL backend in
the same change. Regression guard: NET-3 baselines + NET-2 gate + check:sim. Keep a WebGL2 fallback only if a
supported route lacks WebGPU (decide by evidence then).
**Also later:** a 60 fps default preset once main-thread work is ≤ ~8 ms and GPU fits at full resolution (it may
need a lower GPU-cost post or ~0.55 scale on the iGPU — decide once, by measurement); GPU-driven culling; moving
HUD to a canvas layer if DOM cannot meet its budget.

## Status at writing (2026-11-29)
Landed: one world clock (ea6cbef2f4, ba1c4c76b9, 14159920d5, 078055e4b8); kill facts on time (3ea2fab50a,
2a74f9bb11); full-resolution fights (bbb6453041); Brood ≤ 40 (557eda8808); instanced pools no longer blink
(578d9b47c2). In flight: SIM-STEP-1, RENDER-CORE-0, HUD-RATE-1, HITCH-RECORDER-1, POPIN-RENDERER-1,
MIRROR-FEED. Next to start: CONTRACTS-1, NET-1/NET-2, WASTE-1, CONVENTIONAL-1.
