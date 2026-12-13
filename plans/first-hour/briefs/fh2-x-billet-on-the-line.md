# fh2-x-billet-on-the-line — the roped billet is a hammer at ship height; the boss replays get their second act back

**Tier 3** (simulation behaviour, moves Swarm replays on purpose).

**Files:** src/core/sg02DynamicBodyOwner.js, src/systems/survivalArena.js, src/data/foundryArenaPlan.js,
design/program/engine/replays/manifest.json, design/program/vm-fixtures/ (the round-12 tape), test/foundry-works.test.mjs,
test/foundry-bridge-crane.test.mjs, test/foundry-billet-prop.test.mjs.
Never edit src/systems/capitalBossEncounters.js, src/systems/aiEncounter.js or src/ai/ (Codex is rebuilding enemy brains there).

## What the player should feel

The Foundry's whole joke is that the factory is a weapon. The crane swings a billet over your head. You rope it,
the jaws let go, and now you are swinging a lump of hot iron on a line. That lump must hit like one.

Today it does not. A roped billet keeps the crane's overhead height, so a swing or a throw sails over every hull
(a live bot throw passed 36 wu from the Iron Maw's centre and landed 220 wu past it with no hit). And at 20 t it
weighs less than a crate, so even a hit would feel light. That is a trap that looks like a weapon.

## Design call (binding)

1. **On a line, the billet comes down to the ship plane.** The moment a pilot's line takes it from the jaws, it
   drops off the crane's clearance and settles to ship height over about a quarter second. From then on it swings,
   drags and throws like any body on a line. The overhead carry rule applies only while the crane itself holds it.
2. **Its blow is authored, not derived from its mass.** It stays at the round-1 line's full-control weight (20 t), so
   the line never says TOO HEAVY. But a billet that strikes a hull above a clear speed delivers the billet's own
   verdict: a boss loses `bossHullShare` (0.25) of its hull, and an ordinary hull is flattened. One blow per strike,
   with a short per-target cooldown so a billet resting on a hull does not grind it. The pilot who last held it
   gets the credit. Put the speed and cooldown in the billet's data beside `bossHullShare`.
3. **The crane's own drop stays the overhead hammer**, and its landing reach now adds the target's radius, so a
   billet that visibly lands on a boss's edge counts.
4. **The bot is done.** Do not tune pilotBot to make floors pass.

## The boss replays (do this first, it decides the rest)

boss-iron_maw, boss-forge_regent and swarm-r12-tape refuse to record at HEAD before any change. Their floors need
`ai:encounterPhase` and `ai:reinforcementScheduled`: the boss must reach its second act inside the window. Mirrorjaw
reaches it at tick 2163 of 2200, so it flips on the next unrelated change.

1. Record iron_maw and forge_regent once in a private folder (`--dir=.devshots/lock/billet-on-the-line`) with a
   long window (4000 ticks; use a private manifest copy if behaviour-lock has no ticks override).
2. If the second act arrives, set each boss window in manifest.json to its arrival plus about 25%. Widen
   mirrorjaw the same way.
3. If it never arrives, read the event log: does the boss's own phase trigger fire at all (the Maw's mouth
   window)? If it does not, that is a boss bug a player would hit. Write it up in your report with ticks and events;
   it goes to the boss director job. Do not touch the boss files.
4. swarm-r12-tape replays an input tape recorded against the hall before the Foundry rebuild, so it is invalid by
   construction. First check whether scripts/perf-crowd.mjs or scripts/run-vm-lane.mjs reads the same tape as a
   performance reference. Re-record the tape over the current hall at the same seed and round if a recorder exists;
   otherwise move this replay to the bot driver (same seed and round) and leave the perf tape alone.

## Acceptance

- After your change, all four (boss-iron_maw, boss-mirrorjaw_foreman, boss-forge_regent, swarm-r12-tape) record
  in your private folder with every floor met.
- Focused tests through the live producer: a pilot ropes the clamped billet, it reaches ship height, and a swing
  into a boss lands one blow of 25% of its hull. The crane's drop on a boss's edge counts.
- `npm run -s check:sim:quick` through game-lock and own-tree.
- Report every replay that moves, with hashes. Never edit the `.expected.json` goldens; the director re-records.
