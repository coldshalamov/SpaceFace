# CX-001: Sixty on the owner's laptop. The Swarm frame rebuilt as a short draw list, with nothing dumber, uglier or emptier

Chunk: A · Wave 2 · Director's cut · 2026-12-02 · Track A, first · Conflicts: CX-181 and CX-182 share
`src/render/arenaSets/foundrySet.js` (one seat owns that file at a time; CX-181 goes first)

Owners: `src/render/bloom.js` (the present path named `bloom`), `src/render/renderer.js`, `src/render/presentPath.js`,
`src/render/nocturne/**`, `src/render/arenaSets/**`, `src/ui/hud.js`, and the worker (CX-003).

**This replaces the 2026-12-01 text of this plan.** The old text assumed a 30 cap at preset Low and listed "expected
wins" to try. The default is now fixed 1280×720, Balanced, 60 cap (`cadd9d9d30`), the game does not reach it, and a
day of small trials has shown the present frame cannot be tuned there. This plan changes how the frame is built.

## The frame target of record (one target; it settles `28_PERFORMANCE_TARGETS.md` vs `10_ENGINE.md` vs the old CX-001)

| What | Number | Where it is read |
|---|---|---|
| Machine | the owner's laptop: Intel Core Ultra 7 155U, Intel integrated graphics, ANGLE D3D11, 60 Hz panel | — |
| Setting | the default Video profile: 1280×720, Balanced effects, 60 cap. Never a lower setting, never a smaller picture | `startSettings` in the report |
| Scene | Swarm in the Foundry, rounds 1-10, the ordinary route from the title's Swarm door | the play-route check |
| **Picture interval** | p50 ≤ 16.7 ms, p95 ≤ 18 ms, p99 ≤ 33.4 ms, over 120 s | `flightCadenceEvidence.SWARM.intervalMs` |
| Main-thread work per picture | p50 ≤ 9 ms, p95 ≤ 12 ms | `callbackWork` |
| Worker step | p95 ≤ 8 ms (CX-003) | `authoritativeWorker.completeStepMsP95` |
| Floor that may never be crossed again | 30 pictures a second, evenly spaced (doc 28's number) | same |

Adventure's opening gets the same treatment **after** Swarm holds (stage 9).

## The truth today (measured 2026-12-02; `.devshots/play-route/source-720-d3d11-after-cook-receipt/report.json`)

| | Swarm, first fight (10 Wasps) | Adventure, opening |
|---|---:|---:|
| Pictures per second | 20.1 | 15.6 |
| Interval p50 / p95 / p99 | 44.3 / 72.9 / 91.7 ms | — |
| Main-thread work per picture, p50 | 37.2 ms | 46.9 ms |
| …of which draw (`renderDrawMs`) | **22.4** | **22.5** |
| …prepare (`renderPrepareMs`) | 6.9 | 11.0 |
| …interface (`uiMs`) | 3.1 | 4.6 |
| …effects (`vfxMs`) | 2.0 | 4.6 |
| Worker step p50 / p95 | 6.4 / 9.4 ms | p95 23.4 ms |

**What this proves.** Draw costs the same in a closed hall with ten small ships as in open space beside a station.
The cost does not follow the scene. It follows the way a frame is built. Finding one slow function will not fix it;
earlier profiles were flat for the same reason.

## Stage 0: the ledger (one session; nothing else in this plan is accepted without it)

Record on the ordinary route, default setting, three runs, report the median. Write
`.devshots/codex/CX-001/ledger.json` and put the table in the receipt.

1. **Counts per presented picture:** draw calls, triangles, shader programs bound, texture binds, render-target
   switches, full-screen passes (each with its size and format), lights in the per-pixel loop, bodies drawn into the
   shadow map. Read them from `renderer.info` and the pass owners; add the counters to `flightCadenceEvidence`.
2. **Where the 22.4 ms of draw goes on the main thread,** split into: scene walk and sort; the per-draw guard
   (`unreadyDrawGuard`, `src/render/bloom.js:1789`); program select and uniform upload; the draw submit itself; the
   post passes.
3. **Chip time per pass** with `EXT_disjoint_timer_query_webgl2` when the context offers it. When it does not, use
   subtraction (next item).
4. **Six subtraction runs,** each a development-only query flag that is never a player setting. Each run reports how
   many milliseconds the picture interval changes:
   `?sfx=hud0` (interface hidden), `?sfx=post0` (scene straight to the canvas), `?sfx=shadow0` (no shadow pass),
   `?sfx=world0` (the static Foundry hidden), `?sfx=lights1` (one light in the per-pixel loop),
   `?sfx=footage0` (the flight footage recorder in `src/ui/screens/flightFootageCapture.js` off).
5. **State the three largest lines in one sentence each.** The stages below are in the order the director expects.
   If the ledger says otherwise, **the ledger wins**: reorder the stages and say so in the receipt.

## The stages (each is one commit series; re-run the ledger after each; keep the look)

The technique at each stage is what current top-down games use to run crowds on handheld-class chips: the room is
decided before the game runs, each kind of body is one draw, and the frame has two or three full-screen steps.

### Stage 1: the static room is at most 12 draws, with stored light
Plan CX-181 owns what the Foundry looks like. This plan owns its cost.
- All Foundry geometry that never moves (floor, walls, partitions, 166 machines, racks, gantries, pillars) is joined
  at load into **8 sector meshes** (a 4×2 grid over the 5,200×4,000 WU hall) per material, at most 3 materials. Only
  sectors that touch the camera's floor footprint are drawn. At play zoom that is 1-4 sectors.
- Light from lamps and furnaces that never move is **stored** (CX-181 §4). The room's material reads that stored
  light and does no per-pixel light loop for static lamps.
- Exit: `?sfx=world0` changes the interval by ≤ 1.5 ms.

### Stage 2: one draw per kind for everything that moves
- Each enemy kind's hull is joined into **one geometry with one material** when it is first loaded. All live bodies of
  that kind are drawn by one instanced draw with per-instance transform, team tint, and one `flash` scalar (CX-018
  reads it). Ten Wasps are one draw. Forty Wasps are one draw.
- Rocks: one instanced draw per rock mesh. Chunks and debris: one instanced draw. Scrap: one instanced draw.
- The player's hull and a boss keep their own full-detail draws.
- Tumble, squash and recoil are written into the instance transform. No scene object per Swarm enemy.
- Exit: a round-6 picture (26 bodies) is ≤ 90 draws. Round 1 is ≤ 60. Round 20 is ≤ 150.

### Stage 3: the pass diet
- **One** scene colour target. Use the packed high-range format already in the file (`UnsignedInt101111Type`,
  `src/render/bloom.js:175`) on integrated chips.
- Edges: 4× multisample on that target if the chip budget holds, else 2×. Decide once from the ledger; never per
  frame. (The P3 packet found zero geometric multisample on ordinary Intel today. Fix that here.)
- Bloom from a half-size bright pass (640×360) down five steps and back up.
- Tone, grade and bloom-add in **one** pass to the canvas.
- Exit: full-screen work totals ≤ 2.5 screens of pixels per picture; `?sfx=post0` is worth ≤ 2 ms.

### Stage 4: a fixed light pool, and shadows without a shadow pass
- At most **4** lights in the per-pixel loop on Balanced, always exactly 4 so no shader is rebuilt during play: the
  player's work light, plus three handed out by priority (explosion, muzzle, furnace flare, the Line).
- Grounding shadows come from CX-182 (the body's own outline laid on the floor, one extra draw per kind). The
  Balanced setting draws **no** shadow-map pass. High may add one.
- Exit: `?sfx=shadow0` and `?sfx=lights1` are each worth ≤ 0.5 ms.

### Stage 5: no checks on the frame path
- A body is admitted to the draw list **once**, when its geometry, textures and program are proven, off the presented
  frame, before the round that needs it (CX-004 owns the prewarm).
- The presented frame runs no readiness logic for list draws. `unreadyDrawGuard` stays only for objects still on the
  old scene path.
- Exit: the guard's share in the ledger is ≤ 0.3 ms.

### Stage 6: poses arrive packed
- The renderer writes instance transforms straight from the worker's packed pose array, blended between the two
  newest steps. No per-enemy scene object, no world-matrix walk.
- `syncEntityViews` handles only the player, bosses and special bodies.
- Exit: `renderPrepareMs` p50 ≤ 2 ms.

### Stage 7: the interface costs under a millisecond
- Write to the page only when a value changes. Numbers update at most ten times a second. The three fast gauges move
  by `transform` only. No layout read inside a frame.
- CX-138's smaller HUD also means fewer pixels for the browser to blend over the game.
- Exit: `uiMs` p50 ≤ 1 ms, p95 ≤ 2 ms.

### Stage 8: the worker (CX-003)
Step p95 ≤ 8 ms in Swarm through round 10, then round 20.

### Stage 9: the other rooms and Adventure
Move Lagrange and Cryo onto the same list path, then Adventure's opening. Same ledger, same exits.

## Expected staircase (targets, not promises; if a stage misses, stop and write why before the next)
| After stages | Pictures per second, Swarm rounds 1-5 |
|---|---:|
| today | 20 |
| 1-2 | ≥ 30, evenly spaced |
| 3-4 | ≥ 45 |
| 5-8 | 60 |

## The budget at sixty (every other plan's feature must fit its line; CX-082's overlay shows these live)
| Line | Main thread | Worker | Chip |
|---|---:|---:|---:|
| Sim step | — | ≤ 8 ms | — |
| Pose write, culling | ≤ 2.0 ms | — | — |
| Draw submit (≤ 150 draws) | ≤ 4.0 ms | — | — |
| Opaque world and bodies | — | — | ≤ 5.5 ms |
| Effects (CX-135: ≤ 1,500 particles, ≤ 40 draws) | ≤ 1.5 ms | — | ≤ 2.0 ms |
| Marks and shadows (CX-182) | ≤ 0.3 ms | — | ≤ 1.0 ms |
| Full-screen passes | — | — | ≤ 3.0 ms |
| Interface | ≤ 1.0 ms | — | ≤ 0.5 ms |
| Sound | ≤ 0.5 ms | — | — |
| Headroom | ≥ 7 ms | ≥ 8 ms | ≥ 4.5 ms |

## Don'ts
- Never lower a count, a resolution, an effect or a setting to reach a number (R14). Never add a governor that
  changes quality during play (owner rule). Never trade smooth play for load time (R27).
- Do not change the default Video profile or the 60 cap in this plan.
- Do not run more micro-trials on the present scene-walk path. They have been measured adverse and reverted.
- Do not build a second renderer. This is the first concrete slice of the retained-draw decision in
  `design/overhaul/10_ENGINE.md` (2026-11-25). Where that work already built a piece (the draw packet, the picture
  worker), use it.
- Never touch `build/show-873a4e4`, `build/web` or `Play SpaceFace - Show.bat`.

## Done when
The target-of-record table is green on three runs, the before and after frames of rounds 1 and 5 sit side by side in
the receipt and the after frames look **better** (CX-181 landed), and `npm run check:sim` is unchanged.
