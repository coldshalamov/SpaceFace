# Progression

How a pilot gets stronger, and what a profile keeps between runs. Covers the Pilot Tree, level-up cards, Line Class, the Swarm ladder, unlocks and hull access.

Three ladders (ruling R1 in `design/overhaul/00_RULINGS.md`):

- **Pilot Tree**: how I fight. XP buys points; points buy nodes. Swarm resets it every run. Adventure keeps it.
- **Line Class**: what my rope can take. Earned by tonnes held on the Line, in both doors.
- **Ship and gear**: what I fly and carry. Bought, found, earned.

## 1. What the player meets

In Swarm, every kill and every cleared round pays run XP. A level banks one Pilot Tree pick. The picks are dealt as three cards after the round, in the breath before the next one: "Pick one", with a tier badge on each card, a re-roll for Scrap, and `Esc` for "Later" (the pick stays banked). Nothing is taken for the player and the world is never slowed unless the player turns on "Pick level-ups at once" in Settings. The tree is gone when the run ends.

In Adventure, XP comes from kills, jobs, hauls, mining, sales and discoveries. Each level banks one point. The player spends it on the Pilot Tree screen (`T`). Nine branches show: six combat branches (Guns, Knockback, Line, Powers, Ramming, Stealth) and three work branches (Trading, Mining, Building). Taken nodes stay. A respec is sold at a station.

Both doors show a Line Class plate on each new class. Swarm also keeps a profile between runs: ladder stars that open arenas, checkpoint starts at later zones, unlocked starter kits and mutators, a bounty-bought hull rack, and two crossover rewards that Adventure shipyards read.

## 2. How it works

### Pilot Tree

- **Data (pure, frozen):** `src/data/pilotTree.js`. Exports `PILOT_BRANCHES`, `PILOT_NODES`, `PILOT_EVOLUTIONS`, `PILOT_TIER_GATES`, `PILOT_BEND_GROUPS`, `PILOT_BUILD_PARTNERS`, `getPilotCard`, `isPilotCardEligible`, `eligiblePilotCards`, `pilotNodeStanding`, `pilotPicksRemaining`, `pilotWildCardWeight`.
- **Live set:** `src/data/pilotLive.js` (`PILOT_LIVE_NODE_IDS`, `pilotLiveNodeIds`). A node is dealt, shown and choosable only if its id is in this set. All 71 nodes and all 5 evolutions are live today.
- **The one reader:** `activePilotRecord(state)` picks the record in force. A live Swarm or lab run reads its own `state.run.pilot`. Everything else reads `state.player.pilot`. Effect sites call `pilotHas(state, nodeId)` or `pilotPoints(state, branchId)`. 
- **One writer:** `runSession` in `src/systems/runSession.js`.
  - Swarm: `award` adds XP and banks picks. `drawPilotOffer` and `_dealPilotHand` deal. `choosePilotCard` and `rerollPilotOffer` act on the hand. The draw runs `_drawPilotCards` on `state.rng`.
  - Adventure: `awardAdventureXp`, `takeAdventureNode`, `respecAdventurePilot`.
- **Record shapes:** Swarm `createPilotProgress()` in `src/core/runState.js` gives `{ points, nodes, banked, offer }`. Adventure `createAdventurePilot()` and `normalizeAdventurePilot()` in `src/data/pilotAdventure.js` give `{ schema, xp, level, points, nodes, granted, banked, respecs }`. In Adventure `banked` is derived: level minus 1 minus points spent.
- **Events in** (runSession listens): `run:transitioned` (phase `draft` deals the hand), `pilot:xpEarned`, `pilot:nodeRequested`, `pilot:respecRequested`, `run:pilotCardRequested`, `run:pilotRerollRequested`. Adventure XP is emitted by `installAdventureXp` in `src/world/adventureXp.js`.
- **Events out:** `run:awarded`, `run:levelUp`, `pilot:levelUp` (with `door`), `run:pilotOffered`, `run:pilotOfferRerolled`, `run:pilotCardChosen`, `run:pilotCardRejected`, `run:pilotRerollRejected`, `pilot:nodeTaken` (kind `node`, `capstone` or `evolution`), `pilot:xpAwarded`, `pilot:nodeRejected`, `pilot:respecced`, `pilot:respecRejected`. VFX listens in `src/render/vfx.js`.
- **UI:** `src/ui/pilotCards.js` (screen id `pilotCards`, the card view, `createPilotBreathController`, `BRANCH_LOOK`). It only sends intents; it never deals or chooses. `src/ui/screens/pilotTree.js` (screen id `pilotTree`) is the tree: spend points in Adventure, read-only in Swarm. `pilotCards` is in `PAUSING_SCREENS` in `src/ui/screenManager.js`, so the sim is paused while cards are up.
- **Saved:** Adventure's record is `state.player.pilot`, normalized in `src/save/migrations.js`. The Swarm record lives on `state.run` and dies with it.

### Run XP and Swarm in-run buys

- `src/core/runState.js`: `runXpForLevel` and `runLevelForXp`.
- XP sources in code: `killXpFor` in `src/systems/survivalRewards.js`, `SWARM_BOSS_KILL_XP`, and `swarmRewards(wave)` in `src/data/swarmMode.js` (the clear award).
- `src/data/swarmWeaponLevels.js` sells gun levels 1 to 5 as run records. `src/data/swarmCatalog.js` prices armory hulls per run (`swarmHullPrice`).

### Line Class

- `src/data/lineProgression.js`: `LINE_CLASSES` (eight rows), `LINE_CLASS_NAMES`, `LINE_CLASS_BUDGET_MULT`, `lineClassForTonnage`, `LINE_HEADS`, `LINE_META_UNLOCKS`.
- `src/systems/lineProgression.js` (`lineProgression`) is the writer. It counts mass held on the Line and bumps `classIndex`. It emits `line:classChanged` and `line:recordStamped`, and listens to `tether:latched` and `tether:released`. The bag is `state.lineProgression` and saves with the system bag envelope. New Game resets it.
- Class never refuses or snaps the rope for mass (ruling R12). The class sets the rope's physical budget, the cable look, and the readouts. The budget is applied by `scaleMasslineDefForClass` in `src/core/constraints/masslineController.js`, which holds its own copy of the multiplier table (the same numbers as `LINE_CLASS_BUDGET_MULT` in the data file).

### Swarm profile (between runs)

- Owner: `src/systems/survivalRecords.js`. It persists one bag under `CRUCIBLE_META_STORAGE_KEY` (`sf.save.crucible_meta`). Slices include `unlocks`, `hangar`, `ladder`, `crossover` and `lineMeta`.
- **Ladder:** `src/data/swarmLadder.js`. A zone is `SWARM_ZONE_LENGTH` rounds. Names are `SWARM_ZONE_NAMES`. A cleared zone boss pays 1 to 3 stars (`swarmZoneStars`). `swarmArenaIsUnlocked` checks the total against `SWARM_ARENA_STAR_GATES`. A checkpoint start opens at the next zone (`swarmCheckpointStartWave`). Only a run on the arena's authored seed (`SWARM_ARCADE_SEEDS`, `isSwarmLadderRun`) pays stars. `applySwarmLadderResult` writes the slice.
- **Unlocks:** `src/data/survivalUnlocks.js` (`SURVIVAL_UNLOCK_CATALOG`, `SURVIVAL_STARTERS`, `DOOR_PUBLIC_STARTERS`) and `src/systems/survivalUnlocks.js` (`evaluateUnlocks`, `meetsUnlockCondition`, `availableOptions`, `sumProfilePower`). An unlock is granted only by a stated earn rule on a finished run. Loading never grants. Every row carries zero power, so unlocks widen options and never raise damage, hull, speed, credits or XP.
- **Line heads:** `LINE_META_UNLOCKS` rows are earned from run results (`lineMetaUnlocksForRun`) and read through `registerLineMetaReader` by the shipyard buy gate.
- **Hangar:** `src/data/swarmHangar.js`. Bounty buys a permanent hull from `hangarHullRack` (`hangarHullPrice`) and the `rerolls` track. The five stat tracks are retired and not for sale.
- **Crossover:** `src/data/swarmCrossover.js`. `SWARM_CROSSOVER_CATALOG` holds the Saucer hull and the Yard Chit. `crossoverEarnedByRun` and `applyCrossoverResult` write the ledger. Adventure only reads it (`registerCrossoverReader`). A hull marked `swarmEarned` in `src/data/ships.js` is never shop stock.

### Cosmetics

- Racing paint: `src/data/racingCosmetics.js` (`RACING_COSMETICS`, `racingCosmeticUnlocked`) unlocks by career cup points.
- The one Swarm cosmetic unlock (the Foundry Clearance mark) is a catalog row of kind `cosmetic` in `SURVIVAL_UNLOCK_CATALOG`.

## 3. Rules and numbers in force

- **Tier gates:** `PILOT_TIER_GATES = { 1: 0, 2: 2, 3: 4, capstone: 6 }`. A node opens when branch points plus the point in hand reach the gate. A tier-2 card can appear with 1 point held, tier 3 with 3, the capstone with 5.
- **Evolutions:** need `PILOT_EVOLUTION_TOTAL_POINTS_FLOOR = 8` total points and `PILOT_EVOLUTION_BRANCH_POINTS = 4` in each of their two branches. They grant no branch point. Five exist: Orbital Saw, Wrecking Ball, Freight Train, Meteor Shower, Black Hole.
- **Bend groups:** three (`bend_pull`, `bend_shove`, `bend_plow`). Taking one bend locks its sibling.
- **Stealth:** every Stealth node after the Cloak `needs` `ghost_cloak`. Taking the Cloak gives a cloak on `V` with no module.
- **Re-roll:** `PILOT_REROLL_SCRAP = 150` from the run purse. It is refused when nothing is eligible.
- **Banking cap:** a level banks a pick only while `pilotPicksRemaining` exceeds the banked count.
- **The three cards:** rule 1, a card from the deepest branch (Swarm: only past 2 points). Rule 2, a card from a branch that partners the live build (`pilotBuildBranchIds`, `pilotSynergyBranches`, `PILOT_BUILD_PARTNERS`). Rule 3, a wild card weighted by `PILOT_WILD_UNUSED_BRANCH_WEIGHT = 4` toward unused branches. No duplicates. Fewer than three come back when eligibility runs short.
- **Swarm level curve:** the par-keyed table `RUN_XP_TABLE` in `src/core/runState.js` (fh2-feel-swarm-curve-19, replacing the old base 24/step 22 formula). At par income (`killXpFor(1)` = 3 per budgeted body + the `64 + 14 × round` clear, exposed as `swarmParXpThroughRound` in `src/data/swarmCourseCast.js`) a run ends round 1 at level 3, round 10 at level 13 (12 ranks — god mode), round 15 at 17, round 20 at 20, round 30 at 25. Past the table each level costs the last step plus a growing step.
- **Swarm XP:** `KILL_XP_BASE = 2` plus the victim's level, `SWARM_BOSS_KILL_XP = 100`, and a clear pays `64 + 14 * wave` XP (`swarmRewards`).
- **Adventure curve:** `ADVENTURE_XP_POINT_BASE = 100`, `ADVENTURE_XP_POINT_STEP = 60`. Point n costs `100 + 60*(n-1)` XP. One award is capped at `ADVENTURE_XP_AWARD_CAP = 1000`.
- **Respec:** `ADVENTURE_RESPEC_BASE_CR = 2000` plus `ADVENTURE_RESPEC_PER_POINT_CR = 400` per point spent. Docked only. Skills in `granted` stay.
- **Pick at once:** `PILOT_PICK_TIME_SCALE = 0.15`. This is the only slow-down, and it is the player's own setting (`pilotPickAtOnce`, off by default).
- **Line Class thresholds** (`unlockTonnageT`, tonnes held, and full-control mass): I 0 and 20; II 2,000 and 100; III 15,000 and 400; IV 80,000 and 2,000; V 400,000 and 10,000; VI 1.5M and 40,000; VII 6M and 100,000; VIII 10M and 1M. Budget multipliers run 1.0, 1.35, 1.8, 2.4, 3.2, 4.3, 5.8, 8.0. Names: Thread, Cord, Cable, Hawser, Chain, Girder, Span, the Line.
- **Swarm ladder:** the zone chain target is `12 + 6 * zoneIndex`. Stars are 1 for the clear, plus 1 for no deaths in the zone, plus 1 for the chain target. Arena star gates: Foundry (`helios_core`), `lagrange_crucible` and `cryo_drift` 0; `cinder_sluice` 4; `storm_lattice` 6; `asteroid_mill` 8; `the_hive` 10. A checkpoint start gives a zero purse.
- **Crossover earns:** Saucer at wave 30 (`SWARM_SAUCER_EARN_WAVE`), Yard Chit at wave 20 with a service discount of 0.10. The run has to start at or before that wave and clear it. Practice runs earn nothing.

## 4. Decided, not yet built

- Research points, the Research screen and the research alert are removed. Old research points become Pilot XP (ruling R1; jobs `meta.del-research-01`, `meta.del-research-02`, `meta.del-research-03`). Today `researchPoints` and `src/data/tech.js` still exist.
- Level-up cards become a focus scope on the action map, with pad input through menu actions instead of a private gamepad poll (job `ui-screens.pilot-cards-scope`).
- Region access is gated by campaign act, never by level, with a radio line at each opening (CX-150).
- Cosmetics are earned, never bought: ending trims, tally marks, a number plate for Swarm round 30, trial medals, applied at a shipyard Paint panel (CX-158). None of this is built.
- Ladder pacing targets: Line Class II inside the first hour, III by hour three, V near hour ten (design/game/17).
- Money buys sideways, and a first Line head under 5,000 cr fits the starter ship (design/game/17, EC-G19).

Dropped (the rulings win):

- CX-116's node table (+6% / +10% / +16% values, Industry branch). `src/data/pilotTree.js` is the node list.
- CX-144's face spec, "no rerolls", six-second auto-pick and 25% world speed. The shipped screen stays.
- EC-G19's "no experience points". R1 added XP and the tree.
- CX-158's Swarm hull-by-round and head-by-round tables (they name heads and bends the build does not have). Today hulls come from the door's hull pick, the per-run armory shelf, and the Hangar rack.

## 5. Traps

- **A node id is its name, snaked.** `branchNodes` builds `branch_name` ids. Renaming a card orphans saved pilots and the live set. Change the one-line text, not the name. Overrides use `{ id }`.
- **Two names per branch.** Ids are `gunner`, `bruiser`, `rigger`, `conjurer`, `juggernaut`, `ghost`, `trader`, `prospector`, `builder`. Players see Guns, Knockback, Line, Powers, Ramming, Stealth, Trading, Mining, Building.
- **The draw needs `state.rng`.** Without it `_drawPilotCards` returns null. Deals happen only at fixed moments; a display setting must never change when or from which stream a hand is drawn.
- **Never read `state.player.pilot` directly in an effect.** Go through `pilotHas` or `pilotPoints`, so a Swarm run started from an Adventure save cannot inherit its skills.
- **A stale comment.** The comment above `PILOT_BEND_GROUPS` says the bends were cut and the export is empty. The code holds three groups.
- **`RUN_XP_SOURCES` in `src/core/runState.js` is read nowhere.** Swarm XP comes from `survivalRewards.js` and `swarmMode.js`.
- **Crossover read port.** `ships.js` cannot import `survivalRecords` (cycle), so the buy gate reads the ledger through the registered reader. No reader means an empty ledger.

## 6. Where to change X

- A node's text, tier, branch or prerequisite: `src/data/pilotTree.js` (add its id to `src/data/pilotLive.js` once its effect exists). Its effect: the system that calls `pilotHas` for that id.
- Which cards are dealt: `_drawPilotCards` in `src/systems/runSession.js`.
- Swarm XP and level pace: `src/core/runState.js`, `swarmRewards` in `src/data/swarmMode.js`, `src/systems/survivalRewards.js`. Adventure XP and point cost: `src/world/adventureXp.js`, `src/data/pilotAdventure.js`.
- Line Class: `src/data/lineProgression.js`. Ladder: `src/data/swarmLadder.js`. Account unlocks: `src/data/survivalUnlocks.js`. Hangar and crossover: `src/data/swarmHangar.js`, `src/data/swarmCrossover.js`.
- The card screen or tree screen: `src/ui/pilotCards.js`, `src/ui/screens/pilotTree.js`.
