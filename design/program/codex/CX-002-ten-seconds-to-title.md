# CX-002: Ten seconds to the title, five seconds into a run, and a first picture that sells it

Chunk: A · Wave 2 · Conflicts: CX-001 (renderer), WEB-FIRST-RUN-1's receipt (read it first)

## The truth today (measured 2026-12-01, cold profile, owner's laptop, Electron)
`launchToTitleS` 35.7, `reloadToTitleS` 25.9, **`launchToFirstControlS` 104** (Adventure). Sources:
`.devshots/director/marathon/adv-berth-1/after2/summary.txt`, and the LOAD-2/LOAD-3 receipts in
`.devshots/director/marathon/`. The web build ships 606 MB. The bar: ≤ 10 s to the title, ≤ 5 s into a new run.

## Creative call (made)
- **Contextualize:** a loading bar over a black screen is the exact "web game" first impression the owner hates.
- **Approaches considered:**
  - (A) a smaller first payload;
  - (B) a lit title scene that is itself the loading screen;
  - (C) a pre-baked video;
  - (D) a stream-while-playing tutorial;
  - (E) a persistent warm shader and asset cache.
- **Chosen:** A+B+E. The title is a small, lit, moving 3D place: one hull under a work light in a hangar mouth, the
  starfield beyond. It loads in under 2 s, and everything else streams behind it while the player reads the doors.
- **Amplified:** the title scene *is* the warm-up. Every material and shader the first run needs is compiled by
  rendering it once, off-camera, inside the title scene, so pressing Swarm never compiles anything.
- **Anchor:** DOOM (2016) and Hades open on an interactive, lit menu scene while assets stream. Nobody sees a progress
  bar.

## Build
1. **Measure the cold path** with a trace of every request and the time to first byte, parse, decode and upload. Find
   the five largest blockers before the title and before the first control.
2. **Split the payload:**
   - a **title tier** (≤ 25 MB: the title scene, UI, fonts, one hull);
   - a **first-run tier** (the Swarm arena and the round 1-5 roster);
   - **everything else**, streamed after the first control by priority.
   Use KTX2/Basis textures (compressed GPU upload, no decode stall), Draco or meshopt geometry, and parallel decode in
   workers.
3. **A persistent shader and program cache:** Electron's disk shader cache, plus a warm-up pass in the title scene
   that draws every first-run material once. The PR #1138 lab found programs compiled on first use. Prove zero
   compiles after the first control: read the renderer's program counter before and after round 1.
4. **The title as a lit place:** see CX-054 for the look. This plan delivers the speed.

## Targets
| Target | Measure |
|---|---|
| Electron cold launch → title interactive ≤ 10 s | `probe-owner-baseline` `launchToTitleS` |
| Title → first control in Swarm ≤ 5 s | `playToControl.liveS` |
| Web, 50 Mbps, empty cache → title ≤ 10 s, first Swarm frame ≤ 30 s | WEB-FIRST-RUN-1's measure script |
| Zero shader-program compiles during rounds 1-5 | the renderer's program counter |
| No new hitch: round 1's p99 frame time is unchanged or better | probe pacing |

## Don'ts
- Never stream a thing into play that hitches. Warm it behind the title instead (R27).
- No fake progress bars. Progress shown is real bytes or real assets.
