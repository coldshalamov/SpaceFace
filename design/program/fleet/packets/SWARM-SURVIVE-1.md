# SWARM-SURVIVE-1 — a newcomer survives the first Swarm rounds on Easy (blocker)

Seat: DeepSeek (OpenCode Go, max reasoning) — reassigned 2026-11-30 09:55 after the muse allowance ran out (Wonder made no edits). Files: whatever owns the cause — likely src/combat/impulseKernel.js
(TERRAIN_CRUMPLE_LAW ~:450), src/systems/survivalArena.js (`_applyPlayerSlam`), src/systems/survivalWave.js /
src/data/swarmMode.js (round timing, Easy tuning), player hull/shield defaults for Swarm, plus tests. NOT:
src/render/**, src/ui/screens/crucible.js, styles/crucible.css, src/ui/swarmCabinet.js (other agents' live work).

## Why
The owner plays the game in front of people tomorrow evening; strangers will pick it up. A fresh-eyes capture
(frames under `.devshots/director/fresh-eyes/swarm-*/`, `swarm2-*/`, `powers-*/`) on default **Easy** with the Hornet:
- boosting toward enemies: two hits on the Foundry rim (150 and 155 damage) → dead at 0:18;
- thrust + fire: dead at 0:35; standing still pressing powers: dead at 0:22;
- with NO input the shield fell 100 → 43 in 9 s; round 2 began ~17 s after control every run.
Likely causes: wall/terrain crumple damage starts at 30 m/s while boost runs ~170 m/s; something drains shields with
no input (find what hits the idle player: contact, hazard, a turret, a beam?); round 1 ends too fast for a newcomer.
The game's laws (design/overhaul/01_THE_GAME.md §3): the room is a weapon *for the player*; calm until you touch it;
readable at any density. Hitting a wall at boost should bounce and sting, not kill.

## Do
1. Reproduce headlessly with the sim (no browser needed if a sim harness exists; otherwise
   `node scripts/fleet/game-lock.mjs run -- <capture>`): log every damage event to the player in the first 60 s of
   round 1 on Easy for (a) idle, (b) boost into the rim, (c) thrust and fire — source, amount, speed.
2. Fix the causes so a newcomer on Easy survives rounds 1–3 with sloppy flying while a skilled player still feels the
   rim: player wall damage scales with impact speed from a threshold well above cruise (around boost speed), capped
   per hit, with a bounce; enemies slammed into the room keep their full damage (the room stays a weapon). Whatever
   drains the idle player's shield is fixed or explained (if it is an enemy shooting, Easy's early rounds give the
   player time to act). Round 1 lasts long enough to learn to fly and shoot (target ~60–90 s for a newcomer).
   Normal/Veteran keep their bite.
3. Do not touch the fight's feel for the AI or the knockback laws beyond the player's own damage intake.

## Check (all required)
- A focused test: on Easy, a player boosting into the rim at boost speed loses ≤ 25 % hull per hit and survives two
  hits; an idle player survives 30 s of round 1.
- `npm run check:sim` — if the top-level sha256 moves ONLY because of an intended Swarm/combat tuning change,
  re-record the golden in the same change and say so in the commit message; otherwise a moved hash is a bug.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit by exact paths. Receipt: before/after damage logs for the three behaviours, the numbers you changed and why.
