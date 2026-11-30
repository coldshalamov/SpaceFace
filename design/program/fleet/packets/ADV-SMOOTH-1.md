# ADV-SMOOTH-1 — Adventure's first flight is smooth (frame p95 83 ms today)

Seat: Devin SWE-2.1 Max (devin3 — read SOAK-1's receipt `.devshots/fleet/runs/SOAK-1.devin3.2026-11-30T21-12-08/RECEIPT.md`
and its Adventure route soak report). Files: whatever owns the long frames you find (render prepare, HUD/station UI,
traffic/encounter spawning, texture/mesh uploads, the post-Adventure → Swarm relaunch path), small Edit-tool hunks only
in src/render/renderer.js, plus tests.

## Why
The owner's #1 priority is play that feels smooth: no hitches, nothing late (rulings R25/R27; plan 25 B). SOAK-1 measured
Adventure's first flight at frame p95 ≈ 83 ms (a 30 fps preset's frame is 33 ms) and Adventure → Menu → Swarm taking
10.8 s to control (Swarm → Again is now 2.3–3.1 s). The owner plays Adventure in front of developers tomorrow evening.
B8 in plan 25 also noted 300–820 ms frames near minute 7 of an Adventure capture and a geometry cache rebuilt ~144× per
30 s (source never found — the waste hunt suggested dockingCorridor.js:265-315 near Helios stations).

## Do
1. Measure: an Adventure capture through the lock (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --profile=devin3 --minutes=3 --out=<run>/before`)
   — name the long frames' owners (the report's long-task owners, render split prepare/draw/post, slow applies) for
   the first 3 minutes (harbour, latch lesson, dock, undock, first haul).
2. Fix the top causes the way a shipped game would (prepare before the veil, time-slice, cache, write-on-change), never
   by lowering quality at runtime (owner rule). Find the 144× geometry cache rebuild.
3. The Adventure → Menu → Swarm path: reuse what can be reused, tear down what must go, target ≤ 5 s to control.

## Check (all required)
- After capture (same command, `<run>/after`): frame p50/p95, over-50/over-100 per minute before vs after in the receipt.
- Focused tests for each fix. `npm run check:sim` unchanged. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Keep each lock turn ≤ ~10 min; if your runs are queued, WAIT — do not exit while queued. Commit by exact paths.
