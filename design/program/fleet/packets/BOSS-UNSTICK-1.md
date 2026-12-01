# BOSS-UNSTICK-1 — the round-five boss never wedges on a pillar

Seat: DeepSeek. The owner shows the round-five boss live tonight (run sheet beat 8). Commit as you go, by exact paths.

## Evidence
SWARM-15-LOOK-1 run 1 (`.devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md`, finding 1): the round-5 boss "Iron Maw"
(`ship_leviathan`) pinned its nose on the corner of a bay pillar for 4.5+ minutes, fired its cone into the pillar, and never
hit a motionless pilot in 300 s. Frames: `.devshots/director/marathon/swarm-15-look/run1-rounds1-5/frames/160-t0496.png`,
`200-t0623.png`, `245-t0765.png`.

## Do — the SMALLEST fix, no new steering system
1. Read the boss's orders (`src/ai/capitalBossOrders.js`) and how it picks its seat near the pilot. Find the Foundry hall's
   static solids on the sim side (the colliders FOUNDRY-HALL-1 added).
2. **Seat validation.** A seat is valid only if the straight line from the boss to the seat clears every hall solid by the
   boss's collision radius. Reject blocked seats; take the next candidate in the existing order. Deterministic.
3. **Stuck fallback.** If the boss's distance to its seat has not dropped by at least its own radius in 2 s of sim time
   while it is ordered to move, it backs off 1.5 radii along the contact normal (or straight back if no contact) and
   re-picks a seat. Sim time only.
4. **Deterministic repro test, OFF the lock:** a sim test places the boss facing a pillar corner with the pilot behind the
   pillar (the run-1 geometry). Assert: within 6 s of sim time the boss has a clear line to the pilot; two runs are equal.
5. **One lock turn**: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm
   --start-round=5 --max-min=5 --out=.devshots/director/marathon/boss-unstick-1/r5` (read the probe's options; keep the turn
   short). Open the frames: the boss leaves the gate, reaches its seat and fights within 20 s of its entrance.

## Checks
- `npm run check:sim` exits 0 and the sha256 stays `1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`. A
  moved hash means you changed Adventure: fix it, never re-record.
- `node scripts/check-swarm-causality.mjs --waves=3 --seconds=30`, `npm run check:src-syntax`, your test.
- Write `.devshots/director/marathon/BOSS-UNSTICK-1.RECEIPT.md`: the cause in one paragraph, the fix, the frames.

## Rules
Shared checkout: edit only the files this needs; never stash, reset, amend or rebase. The lead runs playable and pushes.
Do not touch the boss's art, the reserve (BOSS-RESERVE-1) or the hall's layout. Never write the word "demo".
