# Swarm

The one reference for the Swarm run: rounds, pressure, bosses, the floor, how a run ends and what it leaves behind. The Pilot Tree, stars, unlocks, Hangar and crossover are in [progression.md](progression.md). Scrap and the Adventure economy are in [economy.md](economy.md).

## 1. What the player meets

Swarm is the fast, replayable run. The title is two doors: Swarm, and Adventure (which offers Continue when a save exists). The Swarm door opens the Crucible setup screen, where the player picks the room, hull, starting gun and difficulty (remembered from the last run); its Launch then shows the optional Threat wager popup right before round 1 starts with zero Scrap. Ten Wasps come through one gate and the room has rocks to throw them into. Every kill drops a Scrap chip. A kill by the room (a throw, a ram, a wall) pays 2.5 times a gun kill, and a kill chain multiplies pay up to a cap.

A round ends when its quota of bodies is dead, not on a timer. Rounds 1 to 30 each have a name and a twist (Doors Open, Rush Hour, The Forge Regent). Every fifth round is a champion. Level-ups bank Pilot Tree picks, dealt as three cards between rounds. Gear is bought in the room by flying to a lit pad: wall guns, the Crate, the Forge and two Taps. Every tenth round is the Bench, the one real menu in a run (refit, change ship, cash out).

Clearing round 30 wins the run. The win screen offers Keep going, which sails on into the deep ladder. Dying shows Run Over, whose one big action is Again: the same seed and kit, back in round 1. Three rooms carry the same course, each with a law (banks, pull, freeze). A separate Circuit mode runs sixteen rounds in four stages.

## 2. How it works

### Owners

- **Run state.** `src/systems/runSession.js` is the only writer of `state.run` (phase, credits, XP, `run.pilot`, `run.telemetry`). Everyone else sends an intent event. Swarm extras ride `run.telemetry`, not new top-level keys.
- **Phase machine.** `survivalRun` requests each change with `run:transitionRequested`. It listens to `run:waveCleared`, `run:draftResolved`, `run:refitClosed`, `run:breathEndRequested`, `run:swarmDeepRequested`, `run:circuitChoiceRequested` and `player:death`, and emits `run:waveStarted` and `run:wavePlanned`.
- **Plan and spawn.** `planSurvivalRound` calls the pure `planWave`. `survivalWave` turns the plan into bodies, runs the reinforcement stream and emits `run:waveCleared` from its own admitted ids, never from an entity scan.
- **The room.** `survivalArena` installs the room per wave and hosts the directors on its fixed step: `swarmFloor`, `freightLane`, `swarmEvents`, `swarmCourseTwists`, `swarmCallins`, `swarmLegendaries`. Three arenas (`ARENA_LAWS`): `helios_core` (the Foundry), `lagrange_crucible`, `cryo_drift`.
- **Pay.** `survivalRewards` pays XP, score and the Scrap chip on `entity:killed` and never writes the wallet; it emits `run:awardRequested`. `swarmChain` owns the kill chain.
- **Floor.** `swarmFloor`: a pad is an ordinary pickup (`SWARM_FLOOR_PAD_KIND`). A buy emits `run:spendRequested`, waits for `run:spent`, then fits through `ships.fitModule`. A refused fit refunds through `run:awardRequested`; a short purse emits `swarm:floorPadRefused`. Data: `src/data/swarmFloor.js` (`SWARM_FLOOR_PLANS`), `swarmMods.js` (Forge, Taps). Drops: `swarmDrops`. Repair cells: `swarmSupply`.
- **Bench and breath.** `survivalDraft` runs the Bench and always ends in one `run:draftResolved`. Armory-era code (`SWARM_WELD_PRICE`, `SWARM_ORDNANCE_PRICE`) remains inside it. Screens: `src/ui/screens/crucibleDraft.js`, and `crucible.js` (the door with other modes behind More, and the Run Over plate).
- **Course data.** `swarmMode.js` (curve, roster, bosses), `swarmCourse.js` (`swarmCourseFor`), `swarmCourseCast.js` (`swarmCastFor`), `swarmJuice.js` (Madame Kiln's lines), all in `src/data`.
- **Feel.** `swarmFeel(state)` reads `SWARM_FEEL_PROFILE` only in a live Swarm run.

### Run flow

`loadout`, `arena_intro` (120 ticks), `wave_intro` (90 ticks), `active`. A clear goes to `cleanup` (`SWARM_CLEANUP_TICKS = 45`). Then:

- Round 30 goes straight to `victory`. There is no bench after the last boss.
- A tenth round goes `draft`, `refit`, `wave_intro`, with cash-out offered (`isExtractionWindow`).
- Every other round passes through `draft`, with no timer. After round 1 it stays there only while a level-up hand is offered. From round 2 the cleared floor is a breath (`swarmFloorBreath`): the run waits for `run:breathEndRequested`, which counts once the hand is taken or put off with Later (`swarmFloorOpen`).
- `run:swarmDeepRequested` on the win banks the purse, sets `telemetry.deepContinued` and runs `victory`, `inactive`, `loadout`, `draft`; from then on `_isLastWave` is false.

### The staged Foundry level (being built)

`src/data/foundryStages.js` holds the 14 stages, the walls, the safe rooms and the functions that say which stage a round is on and which walls stand. A run has the level only while `run.telemetry.foundryLevel` is set. `runSession` sets it when a run begins from the play screen. `FOUNDRY_BUILT_THROUGH_STAGE` is 0, so players get the old rounds. In a dev build, open the game with `?foundryStages=4` to ask for stages 1 to 4, and add `&swarmRound=3` to start on round 3. The Swarm door works too.

In a stamped run `setFoundryHallWalls` in `src/data/foundryHall.js` says which inner walls stand in that run's own hall: the partition plates, the fuel store's yard, the Weighbridge. `src/data/foundryRooms.js` finds the way round them for the ships. With every wall open the hall is the plain hall.

`src/systems/foundryLevel.js` is the level's keeper, reached as `registry.get('survivalArena').foundryLevel`. It sets the walls as each stage starts and as a round is won, takes the bodies away on the tick a wall opens, and decides what breaks what. The rules are each wall's `key` in `foundryStages.js`. Weights are the ones the game shows: a wreck counts as the ship it was, and a haul let go as everything aboard. It tells `foundry:wall` for every change, `foundry:strap` for a strap, and `foundry:lateShips` to ask for the stage's spare key.

A round with a stage has no freight timetable. `src/systems/freightLane.js` keeps one train for it, standing where `foundryTrainPlace` in the stage table says: a standing train is a wall and hurts nobody. The bus events `freight:trainSend` and `freight:trainStand` move it, `freight:train` tells each change of phase, and what it hits while it runs is the pilot's kill, at room pay. The comment above `_placeTrain` lists every field.

### Pressure and spawning

- Pure functions in `swarmMode.js`: `swarmConcurrent`, `swarmPressureAt`, `swarmQuota`, `swarmCourseQuota`, `swarmPlanBlock`, `swarmBossFor`.
- The reinforcement reservoir (`createSwarmPressureState`, `swarmReinforceDecision`) is a live singleton bound through `bindSwarmPressureContext`.
- Rounds 1 to 30 field the authored cast (`swarmCastFor`) at the authored budget (`swarmRoundBudget`). Past the course the endless ladder (`swarmQuota`) applies.
- Every kill that pays must be player-owned (`isPlayerCreditedKill`).

### Boss rounds

`isSwarmBossWave` marks rounds 5, 10, 15, 20, 25, 30, then only multiples of ten. Rounds 1 to 30 use the authored champions: Iron Maw (5), Corsair Wing (10), Mirrorjaw Foreman (15), the Yardmaster (20), the Anvil (25), Forge Regent (30). Past 30, `SWARM_BOSS_ROTATION` plays by decade (60 quiet_choir, 70 brood_queen, 80 brood_tendril, 90 nest_carrier, 100 casket_worm, 110 furnace_maw, 120 yardmaster, 130 adjudicator_44c, 140 hive_hulk), then wraps from 150 with a cycle numeral and up to `SWARM_WRAP_ESCORT_MAX = 4` wardens.

### The Circuit

A mode of an ordinary Swarm run, picked at the Bench through `run:circuitChoiceRequested`; `circuitEntryBlocker` refuses it for practice, daily runs and wagers. Four stages of four rounds (`CIRCUIT_STAGE_COUNT`, `CIRCUIT_ROUNDS_PER_STAGE`, `CIRCUIT_TOTAL_ROUNDS`), in `survivalCircuit.js`. The older `boss_circuit` ruleset (`SURVIVAL_BOSS_CIRCUIT`) is separate.

### Saved state and Again

- Profile bag `sf.save.crucible_meta` (`CRUCIBLE_META_STORAGE_KEY`), owned by `survivalRecords.js` (history, daily board, ghosts, unlocks, hangar, ladder, crossover, resume).
- `writeSwarmResume` runs when a draft opens after a round was flown; `clearSwarmResume` on victory, defeat and a chosen retire. A menu quit keeps the slot.
- The Run Over plate (`_mountRunOver`) shows Kiln's line, the named killer with bearing and a still of the blow, best moment, round stats, the build line and the Adventure shop-window line, then Again. `buildCrucibleRetryRequest` (`src/ui/crucibleLaunch.js`) deep-copies setup, ruleset and opening equipment and goes through the ordinary New Game route (`requestSharedCrucibleRun`).

## 3. Rules and numbers in force

**Course shape**: `SWARM_WAVE_MAX = 30`, `SWARM_DEEP_WAVE_MAX = 999`, a boss every 5 (`SWARM_BOSS_EVERY`), the Bench every 10 (`SWARM_DRAFT_EVERY`, `SWARM_REFIT_EVERY`). `swarmLevel` returns 1 at every wave; Swarm never uses the 12 percent per level stat scaler.

**Pressure**
- `swarmConcurrent` is `10 + floor((wave-1)*1.35)` (`SWARM_CONCURRENT_MIN` 10, `SWARM_CONCURRENT_MAX` 30), and a boss wave caps at 18. `SWARM_SPAWN_CAP = 38` is the live-ship cap.
- A round opens at `SWARM_OPENING_PRESSURE = 0.62` of its ceiling and is full at `SWARM_FULL_PRESSURE_AT = 0.66` of its quota.
- Reinforcement: batches of `SWARM_REINFORCE_BATCH = 3` every `SWARM_REINFORCE_GAP_TICKS = 12`. A hole of `SWARM_CLEAR_KILLS = 3` stores for `SWARM_BREATH_TICKS = 240`, then spends at most `SWARM_REINFORCE_SURGE_MAX = 7`. A course round with `clump: [fewest, most]` (round 2: `[5, 8]`) skips both: it waits for a hole of `fewest`, or of all that are still owed when that is less, then sends up to `most` as one pack through one gate.
- Arrival: `SWARM_SPAWN_DISTANCE = 220`, `SWARM_MIN_ARRIVAL_WU` is 1.3 screens (`SWARM_SCREEN_EDGE_WU = 165`). A specialist debuts alone after the opening burst (`SWARM_DEBUT_TICKS = 240`). With `SWARM_LAST_THREE_MAX = 3` left the survivors pursue (`pack_pursuit`).

**Quotas**
- Course rounds owe `SWARM_ROUND_BUDGET`: 10, 16, 20, 24, 18, 26, 28, 30, 32, 22, then 30 to 40 climbing, boss rounds lighter (round 30 owes 30).
- Past round 30, `swarmQuota` is `max(concurrent + 8, min(26+4w, 4+6w))`, bounded by `SWARM_QUOTA_DELIVERABLE = 42` below round 16 and `SWARM_QUOTA_CAP = 48` from round 16 up. A quota above 42 stops the room rebuilding between breaths.
- A clear pays XP `64 + 14*w` and Scrap `50*w` (`SWARM_CLEAR_SCRAP_PER_ROUND`), scaled by the credited-kill share, on every Swarm run outside the Circuit.

**Roster clock** (`SWARM_ROSTER`, `fromWave`): Wasp 1, Corsair 2, Reaver 3, Dart 3, Tug 4, Bruiser 4, Zealot 6, Lancer 7, Jackal 8, Tether Raider 9, Warden 11, Ghost 13, Anchor 14, Screen 17, Cutter 19, Lawman 19. 

**Pay**
- Base Scrap per kill is the threat class `credits` in `THREAT_REWARDS` (`src/combat/stuntScoring.js`): fodder 10, skirmisher 20, heavy 40, elite 60, boss 200. Score is ten times that.
- `SWARM_ROOM_KILL_PAY = 2.5` for a room kill. The chain tier multiplier stacks with it up to `SWARM_CHAIN_PAY_CAP = 6`. A champion pays `SWARM_BOSS_SCRAP_MULT = 5` outside that cap, plus `SWARM_BOSS_KILL_XP = 100`.
- Chain: `SWARM_CHAIN_WINDOW_S = 4` s, +1 per kill, +2 when the cause differs from the last. Tiers at 5, 10, 25, 50, 100, 200 give x1.5, 2, 3, 4, 5, 6.
- Stakes (`SWARM_STAKES`, default `contender`), as pressure / earn / score: Easy (`exhibition`) 0.65 / 0.75 / 0.5, Standard 1 / 1 / 1, Hard (`veteran`) 1.15 / 1.25 / 1.5, Expert (`ironbound`) 1.3 / 1.5 / 2. Every purse is 0.

**Floor** (`swarmFloor.js`, `swarmMods.js`)
- `SWARM_FLOOR_WALL_GUN_PRICE = 500`. `SWARM_FLOOR_CRATE_PRICE = 950`; the Crate hops after `SWARM_FLOOR_CRATE_PULLS_PER_MOVE = 3` pulls. `SWARM_FORGE_PRICE = 3500`, once per gun per run, damage x`SWARM_FORGE_DMG_MULT` 1.4 and impulse x1.35. Taps cost `SWARM_TAP_PRICES` 900, 1400, 2000, 2800 from one till.
- `SWARM_FORGE_HERO_FORMS` gives all six hero guns a Forged form: Wrecking Ball (Concussion Cannon), Pinball (Bank Stream), Skewer (Railgun), Sunlance (Heavy Beam), Ricochet Saw (Disc Launcher), Event Horizon (Singularity Mortar).

**Drops and repair**
- `SWARM_DROP_INTERVAL = 12` kills, `SWARM_DROP_MAX_LIVE = 2`, `SWARM_DROP_TTL_S = 12`. Eight drops, one of them Free Forge (weight 0.25).
- Repair cell: `SWARM_REPAIR_FRACTION = 0.22` of max hull, `SWARM_REPAIR_TTL_S = 16`, at most 3 live and 2 per round; 14 kills apart when healthy, 5 when hurt (`SWARM_REPAIR_HURT_AT = 0.3`).

**Bounty**. The hangar pays half the earned Scrap on death and all of it on a win or a walk-out after a boss. Earlier extractions pay half. A legacy save adds its secured Bounty once.

## 4. Decided, not yet built

- Doors (a priced pad that opens another wing) and Traps (a priced, cooling-down lever that fires the crusher or furnace door) on the floor, per design/game/12_SWARM_THE_PIT.
- Past round 30 the open ladder recombines the course's named rounds two at a time (Rush Hour plus Lights Out). Today `swarmCourseFor` answers null past 30 and the deep ladder is the older endless course (design/game/12_SWARM_THE_PIT).
- Fortify leaves the run for good. Its screen is already gone but its system and data (`src/systems/swarmFortify.js`, `src/data/swarmFortify.js`) remain. Tower defence moves to Adventure as yard defence (04_SWARM section 5).
- Old Hangar ranks become cosmetic marks and Bounty stops accruing (04_SWARM section 5). The stat tracks, weapon levels and perks are already gone.
- Difficulty pre-selects Easy once after three runs that die before round 3, and Hard is dimmed until round 10 is reached on Standard. No such gate exists in the stake code.
- A run census that lists only run-spawned bodies and the arena set, with no campaign entity, notice or voice inside a run (04_SWARM section 6.1).
- Kiln's Dares and the Nightly, after the Course is winnable (04_SWARM section 9).

Void by the rulings: difficulty levers other than pressure (decision 3), a purse set by difficulty (every run starts at zero), and the Armory and Browse-all (R3).

## 5. Traps

- **Stale comments.** `swarmShopsThisWave` says "every fifth round" but uses `isSwarmDraftWave`. The `swarmFloor.js` header lists a 5000 Forge and `swarmMods.js` says five hero forms are `form: null`; the constants rule. The `survivalEndless.js` header says Swarm never uses endless, but `isSwarmDeepRun` does after Keep going.
- **The pressure singleton.** `livePressure` in `swarmMode.js` is shared. A test that skips `createSwarmPressureState()` shares the live reservoir silently.
- **New kill sources.** A kill that is not player-owned pays no Scrap, XP or chain, so a new source must carry impulse provenance.
- **Wallet writes.** Only `runSession` writes credits; emit `run:spendRequested` or `run:awardRequested`.
- **The Circuit fails closed.** Malformed `run.telemetry.circuit` (`normalizeCircuitState`) stops the draft (`circuitStateError`).
- **Replays.** Waves are deterministic from seed. A change to the curve, roster, cast or reinforcement moves the `check:sim` hash; say so and name the moved replay; the lead re-records.

## 6. Where to change X

- Pressure, quotas, roster, boss cadence: `src/data/swarmMode.js`. Budgets and casts: `swarmCourseCast.js`. Round names and twists: `swarmCourse.js`, `swarmTwists.js`.
- A champion: `SWARM_BOSS_ROTATION`, `swarmBossTricks.js`. Floor pads and prices: `swarmFloor.js`, `swarmMods.js`, run by `src/systems/swarmFloor.js`.
- Pay: `survivalRewards.js`, `swarmChain.js`. Difficulty: `swarmStakes.js`. Phase order and Keep going: `survivalRun.js`. Circuit: `survivalCircuit.js`. Arena law: its arena module and `ARENA_LAWS`. Feel: `swarmFeelProfile.js`.
