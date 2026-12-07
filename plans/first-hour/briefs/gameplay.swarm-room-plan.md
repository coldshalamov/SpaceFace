# gameplay.swarm-room-plan: each Swarm round names its room; the six-round cycle and the rock ring go

Lead brief, 2026-12-07 00:05. The design call is made, and the consumer trace is done (below); this is construction.
Starts after `content.swarm-harness-move` lands (DeepSeek, FH1-HARNESS-MOVE), because both edit
`src/data/survivalArenas.js`.

## What the player gets

Every Swarm round has a room that fits what the round teaches. Today a modulo picks it:
`SWARM_ARENA_PHASE_CYCLE[(w-1)%6]` (`src/data/swarmMode.js` ~836, read by `swarmArenaPhase(w)` ~1560). So
round 7, "Long Shots" (hide behind rocks), gets whatever the cycle lands on.

After this job:
- The course row says which hall machines are live, at most two, none armed in the first 6 s.
- Lights Out and the quiet rounds name none.
- Rocks are authored stockpiles in the hall, restocked only when one drains. Nothing ever spawns around the pilot.

## The consumer trace (lead, 23:55; every reader of the phase today)

Writer: `swarmArenaPhase(w)` (`swarmMode.js` ~1560). Its only caller is `survivalWavePlanner.js` ~785:
`arenaPhase: applyMutators((act && act.arenaPhase) || swarmArenaPhase(w), mutators)`.
- The value is stored on `plan.arenaPhase` and carried on `run:wavePlanned`.
- It is hashed by `hashSemanticWavePlan` (~342) and validated by `validateWaveRecipe` / `hasArenaPhase` (`survivalWaves.js` ~661).
- Authored act rounds (`SWARM_ACT` waves 26-28, 32-34) and the pact mutator `shutter_alternating`
  (`survivalWavePlanner.js` ~299-304) override it.

Readers (Swarm/Foundry, live):
1. `survivalArena.js` `_onWavePlanned` ~1565 calls `planArenaInstall` ~360 and then `planArenaInstallBody` ~440. Its generic
   switch (~524-640) builds the phase's fields, mines and cover:
   - `loose_plate`: cover plus a soft sag well;
   - `furnace_active`: a centre repulsor;
   - `shutter_slow`: a room-leaning well;
   - `shutter_lane_close`: a cross-current cone plus 4 mines;
   - `shutter_alternating`: a well plus a repulsor;
   - `absorbent_screen`: a drag well.

   On `boss` it dispatches `bossRoom`. An empty phase returns with no room (~1565). An unknown phase gives the inert room (~939).
2. `foundryArenaPlan.js` `planFoundryToys` ~135. It adds the furnace on `furnace_active` or `boss` (~187), and the shutter pair
   on `shutter_slow` or `shutter_alternating` (~260).
   - Phase-independent, so the room column must not drop them: the start press ram (~201; first warning 12 s, 9.5 s on wave 4), the crusher on wave % 10 === 0 (~240), and plates 1-3 (~150-163).
3. `swarmArena.js` `_onLawInstalled` ~2797-2830 reads `installed.arenaPhase` and the toys. It handles the voice alert
   (once per arena:phase:note), `swarmArena:lawPhase`, and the shutter and crusher machinery lines.
4. `partsLibrary.js` ~9790 plans native Foundry furniture for `['furnace_active','shutter_slow']` (the window-recovery
   whitelist). Feeding it from the column must still cover both machines.
5. `survivalWaves.js` `questionFromSwarmPlan` ~454 has no caller found in src. `survivalAnnounce.js` ~260 uses
   `swarmCourseFor(wave).question`. Confirm with `git grep`, and delete it if it is dead.

Not this job: the other arenas' own phase translators (lagrange, cinder, cryo, storm, mill, hive). Their
`STORM_ARENA_ID` checks at `survivalArena.js` ~2963-3151 are Storm only. Swarm runs in the Foundry (helios_core).
If `git grep` shows a Swarm run can start on another arena, those arenas read the same column value. Keep the 8-id
vocabulary so they keep working.

## Build

1. **Room column.**
   - `courseRound()` in `src/data/swarmCourse.js` gains `room: { phase, machines }`.
     - `phase` is one of the existing `SURVIVAL_ARENA_PHASES` ids (`survivalWaves.js` ~48), chosen per round for what the round teaches.
     - `machines` lists the live hall machines by name, at most 2: `furnace`, `shutters` (the pair counts as one), `crusher`.
     - The start press is the hall's own and is not counted.
   - Author all 30 rows, guided by each round's twist line:
     - round 7 "Long Shots" gets `loose_plate` (cover);
     - round 8 "Breadcrumbs" gets mines, via `shutter_lane_close`;
     - rounds 1 and 2 stay `idle` or the softest field (Lights Out and the quiet rounds are `idle`, no machines);
     - the boss rounds keep `boss` plus their `bossRoom`.
   - Put one line per row in a comment saying why.
2. `swarmArenaPhase(w)` returns `swarmCourseFor(w)?.room?.phase`, with the act and mutator overrides kept as today.
   Delete `SWARM_ARENA_PHASE_CYCLE` and the modulo in the same change. Rounds past 30 (the open ladder) use the
   row of `((w - 1) % 30) + 1` until the ladder job authors its own. Name that in a comment as the ladder's owner.
3. `planFoundryToys` takes the row's `machines` list instead of deriving the furnace and shutters from the phase. Any
   machine a row names is armed no earlier than 6 s after `machineStartedAt`. Extend the existing `roomStill`
   deferral (`survivalArena.js` ~2166-2185), which today skips non-ram crushers, currents and the reentry furnace,
   to the shutters and the plain furnace. No second timer.
4. **Rocks.** The Foundry debris is authored stockpiles, not a ring.
   - Today the top-up runs `planSwarmDebris` around a moving anchor (`swarmArena.js` ~1741-1880; the anchor is `playerAnchor(state)` outside a space level).
   - In the hall, the field becomes 3-4 named stockpiles at authored hall coordinates (in `foundryArenaPlan.js` beside the plates), with a fixed count each.
   - A stockpile restocks only when it falls to zero live rocks, and only if the pilot is more than 600 WU from it.
   - Place one stockpile within rope reach of the round-1 pack's gate, so the rope lesson happens because the room offers it.
   - The 20-body loose cap stays.
   - The ring planner stays for non-hall arenas only.
5. Split plan from host where you touch it. `planArenaInstall` stays pure (no state writes), and the host applies.
   Do not hoist the six hosted directors in this job. That is its own job. Leave a one-line note in your report if you
   see the seam.

## Files

`src/data/swarmCourse.js`, `src/data/swarmMode.js`, `src/systems/survivalWavePlanner.js`,
`src/data/foundryArenaPlan.js`, `src/systems/survivalArena.js`, `src/systems/swarmArena.js`,
`src/data/survivalWaves.js` (dead `questionFromSwarmPlan` only), and tests. `src/render/partsLibrary.js` ~9790 only if
the furniture whitelist must read the column. Name that in your report.

## Checks

- `node --check` on every edited file.
- Tests through own-tree, at most 8 files per call: `git grep -l -E "arenaPhase|swarmArenaPhase|planFoundryToys|SWARM_COURSE" -- test`.
- A test that pins the modulo cycle is rewritten to the room column, with "room column replaces the 6-round cycle" in its message.
- New test: every course row names a valid phase and at most 2 machines; no machine arms before 6 s; rounds marked quiet have none.
- check:sim moves by design (the Swarm plan hash includes the phase). Record it in a private lock folder:
  `node scripts/fleet/game-lock.mjs run -- node scripts/engine/behaviour-lock.mjs record --jobs=2 --dir=.devshots/lock/room-plan`.
  - Name every replay that moves. The swarm-* replays are expected to move; adventure-* must stay exact.
  - Copy the moved `.expected.json` files into `design/program/engine/replays` only at commit time, after checking that `git log -1 -- design/program/engine/replays` has not moved since you recorded.

## Commit

By exact path, in three commits: the room column and the cycle deletion; machine arming; rock stockpiles.
End each with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Do not push.

## Report

Plain words, done or not done first. Then:
- what a player now meets in rounds 1-10;
- the 30-row table (round, phase, machines);
- test counts;
- the replays that moved;
- anything in this brief that turned out wrong against the code.
