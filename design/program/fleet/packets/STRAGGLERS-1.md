# STRAGGLERS-1 — the last few enemies come and fight; no long chases across the hall

Seat: DeepSeek. Swarm's first fifteen minutes are the show's hook. Commit as you go, by exact paths.

## Evidence
SWARM-15-LOOK-1 run 1 (report finding 11): the last 1-3 enemies drift 1.8-2.4 km away across the 5,200 WU Foundry hall
(frames `.devshots/director/marathon/swarm-15-look/run1-rounds1-5/frames/054`, `056`, `060`, `062`), making 20-40 s lulls
of chasing lone Wasps in rounds 3-4. `shipsMedian` was 2.

## The design (the lead's decision)
The last enemies of a round HUNT you. When a round has 3 or fewer hostiles left and none of them has been within 900 WU of
the pilot for 6 s of sim time, each remaining hostile switches to a hunt order: it closes to its own engagement range at
its boost speed, flying (never teleporting), and fights. Their off-screen arrows pulse once when the hunt starts. The boss
is exempt. The rule reads as aggression, not as a rubber band: they come at you.

## Do
1. Find the Swarm round/wave owner (`src/systems/survivalArena.js` and the Swarm AI orders under `src/ai/`). Add the hunt
   order through the existing order system. Deterministic: sim time and `state.rng` only.
2. A sim test: 2 hostiles left at 2.4 km, pilot idle → within 10 s of sim time both are within 900 WU and attacking.
3. **One lock turn**: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm
   --rounds=4 --max-min=7 --out=.devshots/director/marathon/stragglers-1/swarm`. Report, per round, the seconds with no
   hostile within 900 WU after first contact. Target: under 8 s per round.

## Checks
`npm run check:sim` (sha256 unchanged: Adventure must not move), `node scripts/check-swarm-causality.mjs --waves=3
--seconds=30`, `npm run check:src-syntax`, your test. Receipt: `.devshots/director/marathon/STRAGGLERS-1.RECEIPT.md`.

## Rules
Shared checkout; never stash/reset/amend/rebase. Do not touch the boss (BOSS-UNSTICK-1), physics, the floor law or ship
data. The lead runs playable and pushes. Never write the word "demo".
