# ADV-FIRST-FIGHT-1 — Adventure's first fight uses mass, the first jump arrives somewhere, speed reads

Seat: Devin SWE-2.1 Max (devin3 — you did ADV-PICTURE-1 and ADV-HARBOUR-1/2). Files: the first-hour encounter owner
(src/onboarding/onboarding.js ~:292, ~:4322 the crippled raider; the encounter director for the Helios→Ceres haul lane),
the gate/jump arrival (src/systems/** jump/arrival, the sector arrival camera/name card), the cruise speed read (parallax
dust/streaks: src/render/renderer.js ~:10741 — small Edit-tool hunks only), plus tests. NOT Swarm files.

## Why (experience audit 2026-11-30 findings 7–9; ruling R26 — every moment commits to what it is)
1. The first fight is one crippled raider with 150 hull, "a slow drifter" (onboarding.js). This is a game about mass:
   the first real fight should let a new player win the way the game is meant to be won — a small composed pirate
   ambush (2–3 light raiders) on the first haul lane (Ice Volatiles, Helios → Ceres), near loose rocks/debris, where
   throwing a rock or ramming a raider into a rock is the obvious, rewarded answer (one short hint the first time). It
   must stay winnable for a stranger (they fly the starter hull, carrying fragile cargo — the cargo rule "knock it harder
   than 18" makes it tense, good).
2. The first jump arrives in empty black (11-25 frames). Arrival should land on a vista: the destination's landmark
   (Ceres belt / station) in frame, its name card, traffic — the place, not space.
3. At cruise nothing passes the ship; speed reads only from the dial. Verify the parallax dust/streaks are visible at
   cruise on the owner's preset; if not, make speed readable with world-space dust/streaks that stay subtle.

## Check (all required)
- An Adventure capture through the lock that takes the first job, flies the lane and meets the ambush, then jumps
  (`node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --profile=devin3 --minutes=6 --out=<run>/probe`
  — extend the probe's taught route if it stops at undock). Open frames: the ambush, a throw/ram kill, arrival, cruise.
- Focused tests: ambush composition and placement on the lane; first-time hint fires once; arrival framing.
- `npm run check:sim` — if the 47-A hash moves only because the opening encounter changed on purpose, re-record the
  golden in the same commit and say so. `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Keep each lock turn under ~10 minutes. Commit by exact paths.

## Continue (2026-11-30): the first attempt committed the work, not the live check
Committed: 25d6c0c8bf (first-haul ambush, mass hint, nearby rocks, cruise streaks, arrival framing test) and c5b7de2347
(probe keeps flying through the opening lesson). Left: the live capture through the lock and LOOKING at the ambush,
a throw/ram kill, the jump arrival and cruise frames; fix what looks wrong; playable 18/18; receipt. The lock is shared
by several lanes tonight — waiting your turn is normal (do not stop because it is busy; keep each turn ≤ ~10 min).
