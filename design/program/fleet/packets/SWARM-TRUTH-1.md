# SWARM-TRUTH-1 — nothing dies, explodes or pays in Swarm unless the player started it

Seat: Gemini Neon (implementation). Commit each step when its tests are green (stage exact paths
only, never `git add -A`; other agents have uncommitted edits in this tree, so stage only your own
hunks; merge never rebase). Write RECEIPT.md with RAW output of every check. Do not boot the game.

## Read first
Your own audit: `.devshots/fleet/runs/AUDIT-SWARM-CHAOS-1.neon2.2026-11-29T02-17-20/RECEIPT.md`
(sections A, B, C, E1-E3 — every file:line you need is there). Then design/overhaul/00_RULINGS.md
R11 ("no pinball; contacts nobody caused cannot kill"), R15 (every Swarm enemy comes for you, no attack
caps), R19 (composed episodes of distinct kinds, DOZENS not hundreds).

The owner: "it'd feel infinitely chaotic with things exploding instantly and so much jostling that
enemies actually start blowing up for no reason and I'm gaining experience and levels for nothing."
Your audit proved it: cruising with ZERO shots cleared R1 in 7.6 s and levelled L1 -> L10.
KEEP the comedy he loves: a rock the player throws into a pack, a cannon shot that turns a fighter
into a projectile, a chain the player started — those still explode and still pay.

## Build (your E1-E3)
1. Brood flood: cut R1-R6 Brood from 100-175 bodies per wave to small composed packs (roughly 12-28,
   arriving as groups with a job, not dumped on tick 1); spawn them outside the ship arrival floor
   (>= 215 WU) and register them with the `reserved` spacing like ships. Spitter acid no longer kills
   its own Brood or enemy ships; enemy ships no longer plough Brood into piles of remains.
2. Causality gate on chains: well:grind priming and field energising of ships only from
   player-owned fields; light_cookoff, detonator_dart chains and sympathetic detonation only
   propagate from a player-rooted chain. Raise fodder hullMult so Wasp/Zealot ~25 HP and Dart ~20 HP
   (one light cook-off must not one-shot them). Keep arena hazards (furnace, freight lane, mines)
   lethal only when the player put the body there (thrown, rammed, roped, shot within the window).
3. One assist-chain credit rule: stamp {rootActorId, rootVerb, startedAt, hops} only on deliberate
   player verbs (weapon hit, tether throw, power field, boost ram, player charge — never passive
   cruising bumps); propagate across caused collisions, energise-by-contact, thrown rocks, cook-offs
   while hops <= 3 and age <= 4 s (+2 s while tumbling). Pay XP, Scrap, chips, drops and chain only
   when the root is the player. Scale `wave_cleared` XP by the credited share of kills. Non-boost
   Brood plowing pays nothing.

## Verify
- Commit your headless harness as `scripts/check-swarm-causality.mjs` (production Rapier runtime,
  seed fixed, Foundry) with three scenarios: passive (no input), cruise_nofire (141 WU/s, no shots),
  spark_then_cruise (player starts one chain then cruises). Add a `node --test` file asserting:
  passive and cruise_nofire -> 0 unattributed ship deaths that pay, 0 XP, 0 Scrap, no level-ups, R1 not
  self-cleared; spark_then_cruise -> the player's chain still kills and pays.
- Run test/swarm-intentional-calm-and-credit.test.mjs, test/swarm-fair-credit.test.mjs, the tests that
  touch the files you change, and `npm run check:sim` (if it moves because of an intended change,
  re-record the golden in the same commit and say so).

## Files you own
src/data/swarmBrood.js, src/systems/swarmBrood.js, src/data/swarmFeelProfile.js,
src/systems/impulseCharges.js, src/data/impulseCharges.js, src/combat/lightCookoff.js,
src/systems/fields.js (the energise/priming parts), src/combat/impulseKernel.js,
src/systems/collisionConsequences.js, src/systems/survivalRewards.js, src/systems/swarmDrops.js,
src/systems/swarmMode.js / src/data/swarmMode.js (wave-clear XP only), src/combat/damage.js
(friendly-fire hole only). NOT src/systems/weapons.js (another agent owns it now), NOT ship/gun
tuning data (another agent is tuning hulls and guns).

## Continuation (2026-11-29 03:25Z)
A previous attempt (this seat, 21 min) ended its turn while the Brood test suite was running, before
writing a receipt. In this harness your session ENDS when you stop calling tools: run every test in the
foreground and wait for it; never end your turn until RECEIPT.md is written. Its partial, uncommitted
Step 1 edits are in src/data/swarmBrood.js, src/systems/swarmBrood.js and src/combat/damage.js: read
`git diff` on them, keep what is correct, and continue from there.
