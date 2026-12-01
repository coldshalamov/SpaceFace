# LOAD-3 — title → Swarm round 1 in about 10 s, without ever costing a frame (and without breaking the launch)

Seat: Gemini Neon (neon1). You fixed SWARM-LAUNCH-1 tonight and know this launch path. The owner plays Swarm first,
live, this evening. The title → round-1 wait is the first thing the audience sits through.

## Where the time goes
LOAD-2's receipt (`.devshots/fleet/runs/LOAD-2.deepseek.*/RECEIPT.md`, the "remaining seconds, named" table) broke down
a 21.4 s press → control. Your proof capture read round-1 control at 26.3 s; Again is ~3 s because the sector cook
receipt is kept.

| step | time |
|---|---|
| `cook.rockPools` (drain dominates) | ~7.0–9.7 s |
| stamp/field census (`cook.fieldStock`) | ~2.8 s |
| `live.openingComposition` | 1.4 s |
| buffers + layers | 1.2 s |
| touch | 1.0 s |
| material settle | 0.9 s |
| post-opening pipelines | 1.3 s |
| press → gate | ~1.5 s |
| pre-roll | ~1.2 s |

The title already warms the round-1 stock (41 bodies adopted, ~1 s).

## Do
1. **Measure once on current HEAD** with your hook and the soak (first launch from a cold title with a 20 s dwell, then
   Again ×2). Confirm the table.
2. **Take the biggest items off the press path the way Again already does.**
   - Can the sector cook's rock pools and field census run on the title (time-sliced, adopted like the stock) or be
     kept from a previous session's receipt?
   - Prefer reusing what Again reuses over inventing a new cache.
3. **R27 is absolute.**
   - No title frame over ~50 ms while warming.
   - No post-lift frame over ~50 ms.
   - `programsAfterVeil 0`, `programsOnGlass 0`, `bodiesLate 0`, `standIns 0`, `texturesLate 0` (TEXTURE-LATE-1's new
     gate line).
4. **Target:** title → round-1 control ≈ 10 s after a 20 s title dwell. Report the honest number either way.

## Safety (the launch broke tonight from a scoping slip in this exact code)
- Land each step only after:
  - the playable check passes (now 23 cells including the Swarm door) — `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`;
  - a Swarm soak with Again ×2 is green.
- **Hard stop at 2026-12-01 11:00 ET.** Anything not proven by then stays uncommitted or is reverted by you, so the
  afternoon freeze gets a proven build.

## Files and rules
- The cook/reserve/title-warm owners: `src/render/renderer.js` (Edit-tool hunks; commit promptly), `partsLibrary.js`,
  `openingGpuAdmission.js`, `src/render/titleAttractStage.js`, `textureUploadLane.js` (read TEXTURE-LATE-1's design;
  build on it).
- Keep out of: hazard, floor-gravity physics, SHIP-TRIAD data, tumble files.
- Shared checkout: commit by exact paths, one per step; never stash, reset, amend or rebase.
- Lock turns ≤ ~10 min.
- Receipt `.devshots/director/marathon/LOAD-3.RECEIPT.md`, written as you go: before/after table, frames, gate lines.
- Never write the word "demo".
