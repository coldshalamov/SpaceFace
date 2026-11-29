# 22 — The unified systems: what replaces the layers

2026-11-29. Companion to [21 One owner per job](21_ONE_OWNER_PLAN.md) (owners, gates, measured split, symptom
table). This doc is the SPEC: each unified system's input, output, budget, gate, what it replaces, and how it is
built. CONVENTIONAL-1 fills the "technique / open-source reference" cells from real engine source.

## Why this exists (owner, 2026-11-29)
"We're not attempting to do anything no other game does... other games simply don't have these problems or
anywhere near the severity... agents have tried and failed to fix it over many months, which taken together imply
the problems are foundational. If they weren't, agents would have been able to clone in conventional solutions by
now." The layers are the problem: per-object, per-frame bookkeeping spread across ~10 systems, several of them
duplicates, built for a prototype and patched since. Measured: the main-thread frame is a ~24 ms FLOOR regardless
of enemy count (6 ships or 21), with no hot spot. That is the signature of layers, not of content.

## How "all at once" works
- **Contract first.** One session defines the shared contracts below (types, not code paths). Every system builds
  against them.
- **Build beside, cut over, delete.** Each new system is a new module next to the old path, proven standalone on
  the reference scene (doc 21). Only the cutover touches src/render/renderer.js (one writer at a time), and the
  cutover deletes the old path in the same change — no flag left behind.
- **Parallel by system.** Systems with disjoint files build at once; the game lock serialises live checks, so
  each lane proves itself on fixtures/held frames first and spends one live capture at the end.

## The contracts

**C1 — Presented World Table (built once per rendered frame, after the fence picks the moment).**
Flat typed arrays, one row per presented thing: `id, generation, kind, archetype (recipe id), x, z, heading, roll,
vx, vz, scale, state flags (alive, dying, cloaked, riding, damaged tier…), owner/faction, ageS`. Built from the
sim's pose feed + the WorldFrame clock. **Everything world-space reads only this:** render world, effect anchors,
camera, HUD markers, audio panning. Nothing reads the main-thread state mirror for drawing. (Which types are not
yet on the fresh feed: MIRROR-FEED report — open.)

**C2 — Fact stream.** Ordered, deduplicated gameplay facts per presented tick (kill, hit, spawn, despawn, pickup,
level-up…), each `{type, tick, id, generation, payload}`, delivered on the frame they become presentable. Effects,
HUD and audio subscribe here; nobody polls.

**C3 — Content manifest for a run.** Before the veil lifts: the exact set of archetypes, materials, textures,
programs and effect definitions the run can show (from the wave plan / sector plan — known in advance), with a
ready receipt per item. After the veil: zero builds, decodes, links or uploads.

## The systems

| System | Input → output | Replaces (deletion ledger) | Budget (main thread, round 6) | Gate |
|---|---|---|---|---|
| **S1 Sim scheduler** | commands → fixed 60 Hz step, staggered AI cohorts, one ordered consequence phase | ad-hoc per-system ticking, nested kill broadcast | step ≤ 8 ms p99 (worker) | probe worker line; check:sim |
| **S2 World feed** | sim → C1 rows + C2 facts, one transport | pose table + combat draw packets + reliable replies/mirror/journal/ACK for drawing + fact ring + transfer fallback | apply ≤ 0.5 ms | mirror never read in src/render; drawn-vs-pose count 0 |
| **S3 World clock** | fence → WorldFrame | (done: ea6cbef2f4) | — | check:one-clock; spread 0 |
| **S4 Content library** | C3 manifest → resident GPU assets + compiled programs, kept for the run | render-package admission/CPU-detach/residency service/stock reserves/warm paths/static-batch cache | 0 after veil | after-veil builds/links/decodes/uploads = 0; no marker/stand-in on glass |
| **S5 Render world** | C1 → draw lists: per material family, instanced/batched, shared materials with per-instance params; static set merged at load | per-entity Object3D sync, representative actors, mesh rebind, instance-pool sync, per-frame residency checks, scene walk of ~3,300 objects | ≤ 4 ms incl. submission; ≤ 60 draws | per-category draw/ms lines |
| **S6 Effects** | C2 facts + C1 anchors → one GPU particle/effect system, effects as data | vfx.js's bespoke per-effect updaters (16k lines) | ≤ 1 ms | effect draws by shader; anchored to C1 |
| **S7 Post stack** | one merged pass (bloom, grade, tonemap) at native resolution | bloom chain variants, hitch relief | GPU ≤ 4 ms | one pass list |
| **S8 HUD** | C1 + C2 + a HUD model → DOM/canvas writes only on change at fixed per-element rates | per-frame HUD polling, per-frame querySelectorAll, avoid-rect measuring | ≤ 0.7 ms + its layout | HUD ms line |
| **S9 Quality** | one preset chosen at first launch | 3 resolution governors, live cap switching, hitch shedding | 0 | frameCapSeen one value; dynRes constant |
| **S10 Observability** | every system → named scopes, per-frame budgets, after-veil work audit, motion invariants (drawn-vs-pose), hitch recorder | ad-hoc probes per packet | ≤ 0.2 ms | every packet quotes its lines |

Sum of budgets at round 6: ~7 ms of main-thread game work + browser overhead, against 33 ms (30 fps) today and
16.7 ms (60 fps) next — the headroom the owner asked for.

## Open (fill before the build order is fixed)
1. **Per-system ms, cleanly:** a ladder on a held reference frame on a quiet machine — empty, + backdrop, + arena,
   + player, + enemies, + effects, + HUD — so budgets above are measured, not estimated.
2. **Which entity types draw from the stale mirror** (MIRROR-FEED).
3. **The owner's 1–4 s frames:** every capture has one 1–2 s main-thread task in the first seconds of a fight
   (clock-after: a 1,002 ms task 5 s after control, outside the frame callback, frame gap 1,100 ms) — counted
   under "all" not "clean". It is the nearest reproduction: S4's "nothing after the veil" is the structural fix;
   HITCH-RECORDER-1 confirms from his sessions.
4. **Technique per system** from open-source engines (CONVENTIONAL-1): PlayCanvas, Babylon.js, three.js examples,
   three.quarks, pmndrs postprocessing, @three.ez/instanced-mesh — and the candidate choice (convert in three.js vs
   other render layer vs WebGPU vs engine port), with hard math.

## Order (first cut; revise when the opens close)
Session A (now): contracts C1–C3 written as code types + fixtures; S9 (preset) and S8 (HUD) in flight; S1 in flight;
S10 recorder in flight. Session B: S4 content library + S2 feed (they make pop-in and freezes impossible by
construction). Session C: S5 render world + S6 effects + S7 post, category by category with cutovers. Each session
ends with one reference capture and the symptom table updated.
