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

## Also, with the same captures (owed from ADV-FIRST-FIGHT-1, your own work 25d6c0c8bf / c5b7de2347)
Make the AFTER capture `--minutes=6` so it reaches the first haul lane, the pirate ambush and the first jump. OPEN those
frames: the ambush (2–3 raiders near rocks), a throw or ram kill if the probe gets one, the jump arrival (the place in
frame, its name card — not empty black), and cruise (speed readable from dust/streaks). Fix what looks wrong there and
say what you saw in the receipt. Also count the toasts on screen in the opening: the lead saw 6 stacked in one column —
if it is still more than ~2 at once, find the toast owner and make it queue/coalesce (one readable message at a time).

## Seat change (2026-11-30 21:00)
Devin was rate-limited for the whole first attempt (no work landed). This packet now runs on DeepSeek. The toast pile
item above moved to UI-DECLUTTER-1 (another deepseek lane owns the toast system): skip it. Everything else stands. Read
`git log --since=12:00 --oneline` first: LOAD-2, HITCH-HUNT-2 and TEXTURE-LATE-1 are changing the load/warm and
post-veil paths tonight — build on their commits, do not undo them.
