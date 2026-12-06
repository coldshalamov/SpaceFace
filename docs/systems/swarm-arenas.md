# Swarm arenas

The one reference for the rooms Swarm is flown in: which rooms exist, what law each one runs, who builds the room, what is on its floor and what loose mass it throws. The run itself (rounds, pay, bosses, Bench) is in [swarm.md](swarm.md).

## 1. What the player meets

The Swarm door remembers the room last flown and launches it. A blank profile gets Madame Kiln's Foundry, a walled factory hall with a floor and gravity for loose rocks while ships hover. Seven rooms carry a law: banks (Foundry), pull (Lagrange Rift), current (Cinder Sluice), freeze (Cryo Graveyard), conduct (Storm Lattice), grind (Asteroid Mill) and breathe (The Hive). The results card and the bounty system name each law and its signature trick.

Each room throws its own mass: slag and ore in the Foundry, ice in the Cryo Graveyard, ore in the Mill, and so on. A first-time pilot gets throwable pebbles inside about 300 WU of the spawn. Lit pads on the floor sell wall guns, the Crate, the Forge and two Taps. The wave-10 champion in each law room wears that room's name and trick. Two more rooms, Ceres Mining Belt and Tethys Exchange, are side rooms with no law.

## 2. How it works

### Which rooms exist

- **Room list.** `COMBAT_LAB_ARENAS` in `src/data/combatLabSetups.js` holds the nine ids: `helios_core`, `ceres_belt`, `tethys_hub`, `lagrange_crucible`, `cinder_sluice`, `cryo_drift`, `storm_lattice`, `asteroid_mill`, `the_hive`. `survivalArenaById` and `survivalArenaSpawn` in `src/data/survivalArenas.js` read it. `ENCLOSED_SKY_ARENA_IDS` (`the_hive`, `cinder_sluice`) hides the sky backdrop.
- **Laws.** `ARENA_LAWS` in `src/data/survivalArenas.js` gives each law room its `law`, `verb`, `line` and `signatureTrick` (`bank_job`, `slingshot_golf`, `well_golf`, `ore_shotgun`, `clothesline`, `rock_discovery`, `dead_mans_mass`). `arenaLawBountyFor` pays a bounty when that trick lands in its room.
- **Law arenas.** `LAW_ARENA_IDS` in `src/systems/survivalArena.js` lists the six non-Foundry law rooms.
- **Chosen and remembered.** The door picks the room and stores it in `localStorage` under `SWARM_DOOR_PICK_KEY` (`src/data/swarmDoorRound.js`). `lastSwarmDoorPick` and `rememberSwarmDoorPick` in `src/ui/crucibleLaunch.js` read and write it; an unknown id falls back to the Foundry (`CRUCIBLE_ARENA_ID`). The room rides on the run as `run.arenaId`, written by `runSession`. A Circuit run changes `run.arenaId` between stages (`survivalRun`).

### Who builds the room

- **Installer.** `survivalArena` (`src/systems/survivalArena.js`) owns the room's solids and fields per round. Its `planArenaInstallBody` dispatches on `arenaId` to one installer per law: `planLagrangeSpaceInstall`, `planCinderInstall`, `planCryoInstall`, `planStormInstall`, `planMillInstall`, `planHiveInstall`. The Foundry uses `planFoundryFurniture` (`src/data/foundryArenaPlan.js`). Ceres and Tethys use `planSideRoomToys`. It emits `survivalArena:installed` and `survivalArena:released`, plus `survivalArena:hallBuilt` / `hallReleased` and `survivalArena:spaceLevelBuilt` / `spaceLevelReleased`.
- **Field slots.** The room uses two fixed kernel slots, `ARENA_FIELD_SLOT_IDS`, so it can never leak fields past the kernel's active cap.
- **Law modules.** `src/systems/lagrangeCrucible.js`, `cinderSluiceArena.js`, `cryoDriftArena.js`, `stormLatticeArena.js`, `asteroidMillArena.js` and `theHiveArena.js` hold each law's pure numbers and helpers. `ARENA_MODULE_LIBRARY` in `src/data/arenaModuleLibrary.js` is the validated catalogue over them (three to twelve toys per room, `ARENA_TOY_MIN` / `ARENA_TOY_MAX`).
- **Swarm-side machinery.** `src/systems/swarmArena.js` runs the debris field, the optic lattice (`_syncOpticLattice`, recipes in `swarmOpticLayout` / `compileSwarmOptic`), the Hive's walls and sacs, and the Mill's ore shake.
- **Fixed anchors.** The Foundry hall (`src/data/foundryHall.js`) and the two zero-g levels (`src/data/lagrangeLevel.js`, `src/data/cryoLevel.js`, joined in `src/data/swarmSpaceLevels.js` as `SPACE_LEVEL_ARENA_IDS`) are fixed once per run. `ensureSwarmSpaceLevel` in `src/systems/swarmSpaceLevelRuntime.js` stamps the level with the run's retire token and seed, so a new run cannot inherit old geometry.
- **Floor law.** `arenaFloorLawFor` in `src/data/arenaFloorLaw.js` returns `FOUNDRY_FLOOR_LAW` for the Foundry only; every other room has no floor law (open space, world gravity 0). `FLOOR_LAW_LOOSE_TYPES` names the bodies it drops. The physics owner (`src/core/physics.js`) applies it.
- **Render.** `src/render/arenaSets/foundrySet.js` draws the Foundry; `arenaStageSet.js` (`ARENA_STAGE_SPECS`, `createArenaStageSet`) draws the other eight stages on a deck at `ARENA_STAGE_DECK_Y`, with no sim writes.
- **Loose mass.** `SWARM_ARENA_MASS` and `swarmArenaMassFor` in `src/data/swarmArenaMass.js` give each room's material families and rock substances. `environmentFamiliesFor` in `swarmArena.js` reads them. `FOUNDRY_MASS_BODIES` caps Foundry bodies at `FOUNDRY_MASS_MAX_RADIUS`.
- **Rock ladder.** `SWARM_ARENA_LADDER` in `src/data/swarmArenaLadder.js` is four tiers (Pebble Field, Boulder Belt, Giant-Rock Graveyard, Derelict-Station Yard). `swarmArenaTierForRun({ wave, ratingT })` takes the deepest tier either the wave band or the Line rating unlocks. `planOpeningThrowables` places the authored first-round rocks.
- **Bosses.** `arenaBossIdentityFor` in `src/data/arenaBossIdentities.js` names the champion for each non-Foundry room (Quarry Overseer, Exchange Enforcer, Tidal Engine, Chain Tug, Manifold Warden, Grid Tyrant, Seam Crusher, Queen Warden). `swarmBossFor(wave, arenaId)` in `src/data/swarmMode.js` applies it. Boss roles `LAGRANGE_BOSS_ROLE`, `CINDER_BOSS_ROLE`, `CRYO_BOSS_ROLE`, `STORM_BOSS_ROLE`, `MILL_BOSS_ROLE` and `HIVE_BOSS_ROLE` sit on the `dreadnought_boss` hull.
- **Floor shops.** `SWARM_FLOOR_PLANS` in `src/data/swarmFloor.js` has one row per room that mounts pads (all nine; Lagrange and Cryo import theirs from their level files). Each row has two `wallGuns` (a gun id, `defId`, offset and debut `wave`), three `crateSpots`, one `forge` and two `taps`. `swarmFloorPlanFor` reads it. `swarmFloorKeepClear` returns the clear seats the rock planner honours. The `swarmFloor` system buys and arms pads and emits `swarm:floorPadBought`, `swarm:floorPadRefused`, `swarm:floorArmed`, `swarm:floorCrateMoved` and `swarm:floorRepriced`.
- **Other events.** The Foundry emits `foundry:machineClock`; Cryo emits `swarm:cryoWeather`; Storm emits `swarm:stormDischarge` and `survivalArena:stormWarning` / `stormResolve` / `stormCancel`.

### Saving

The room is not saved state. `run.arenaId` rides the run; the door's pick lives in `localStorage`; geometry is rebuilt from data and the run seed.

## 3. Rules and numbers in force

- **Foundry hall.** `FOUNDRY_HALL_HALF_X` 2600, `FOUNDRY_HALL_HALF_Z` 2000, floor top `FOUNDRY_FLOOR_TOP_Y` -24, start `FOUNDRY_HALL_START` (0, 260), partition at `FOUNDRY_PARTITION_X` 1150, freight lane at `FOUNDRY_FREIGHT_LANE_Z` 800. The crusher wakes every `FOUNDRY_CRUSHER_WAVE_PERIOD` 10 waves.
- **Foundry floor law.** gravity 150, floorFriction 0.5, bodyFriction 0.6, restitution 0.12, maxSpeed 2400, landingMinSpeed 45.
- **Lagrange.** Half extents 2200 x 1600. Throat radius 95 / strength 780; slingshot band 350 to 750 WU at x2.5 (`LAGRANGE_SLINGSHOT_*`); well radius 500 / strength 110 / falloff 1.2.
- **Cinder.** One cone current, radius 620, strength 150, falloff 1.15, half-angle 0.32 rad (`CINDER_SLUICE_FIELD`). Warning, surge and calm cycle from sim time (`stepCinderMachinery`).
- **Cryo.** Half extents 2100 x 1600, three warm islands, three straight cold channels. Cold copies momentum and scales the helm to 0.35 (`cryoDriftArena.js`).
- **Storm.** Six pylons (`STORM_PYLON_COUNT`), two relays, conduct range 110, island radius 32. Discharge every 7 s, first at 4 s, 1.25 s warning, 22 damage, radius 30 (`STORM_DISCHARGE_*`).
- **Mill.** Two opposed grind cones: radius 500, strength 55, half-angle 0.62. Ore pickup worth 9 credits, 20 s life, 35 percent double chance (`MILL_ORE_*`).
- **Hive.** Wall rings of 13 rocks, a new ring every 9 s, 3 rings, step 60 WU (`HIVE_WALL_*`). Four sacs on a ring of 150, a birth every 5 s of 3 bodies (`HIVE_SAC_*`).
- **Rock ladder.** Tiers open at wave 1, 4, 7, 10 or Line rating 0, 25, 80, 180 t. Debris targets 14, 16, 18, 20. Opening rocks: five authored spots, at least `OPENING_THROWABLE_MIN` 3 must place; pocket reach `OPENING_POCKET_FLY_WU` 300. `SWARM_DEBRIS_MAX` is 20.
- **Floor pads.** Wall gun `SWARM_FLOOR_WALL_GUN_PRICE` 500, Crate `SWARM_FLOOR_CRATE_PRICE` 950, reach `SWARM_FLOOR_INTERACT_REACH` 112, apron `SWARM_FLOOR_APRON_WU` 14. Foundry wall guns debut on wave 2 and 3; the Foundry's first gun has its own price (12).
- **Gates.** Eight gate bearings (`GATE_BEARINGS` in `src/data/swarmArenaLayout.js`), player-relative.

## 4. Decided, not yet built

- Wave 15 transformations (a slag pour in the Foundry, a falling pylon in the Lattice, a loose drum in the Mill, the Brood Mother waking in the Hive). Only the wave-10 crusher and boss roles exist in code.
- The Foundry's secret: three different heavy wrecks fed to the furnace pour one legendary plate. Not in code.
- Lagrange secret: keep one object in orbit for three rounds to open the still point.
- Cinder secret: ride the slag against the flow and shut the gate to reveal the dry bed.
- Cryo secret: shatter all four corners in one slide.
- Storm secret: redraw the web into a closed ring to charge the line for the run.
- Mill secret: jam the wheel with a boss wreck to open a door.
- Hive secret: pull a hull free so a wall is missing in every later run.
- Depots on moving anchors, islands and hulks: the code uses floor pads instead.
- Menu picture taken from the real round for each arena.

The old wave-15 and depot sketches that describe an open-space Foundry or hidden gates are superseded by the enclosed hall (ruling R26: bounded places have gravity).

## 5. Traps

- Foundry offsets in `SWARM_FLOOR_PLANS` are from the hall centre; the other rooms use offsets from the room anchor. Do not mix the two frames.
- Only the Foundry has a floor law. A loose body in another room never carries `entity.quat`, so `isFloorLawBody` is false there.
- `arenaModuleLibrary.js` documents that the Mill and Hive author no `install.toys`; their seam, walls and sacs spawn from `swarmArena`. A toy-count check will not see them.
- `ARENA_LAWS` names the fiction (`grind`, `breathe`); the library's `law` names the field mechanism (current, pull). Keep both in step.
- Ceres and Tethys have no `ARENA_LAWS` row, no `ARENA_MODULE_LIBRARY` entry and no boss-dressing kind.
- A side room has no authored ladder seed, so the title's pre-warm declines it (`swarmDoorRound.js`).
- Crystal rock is a placeholder body; no arena row may list it (`environmentFamiliesFor`).
- The two zero-g rooms must stay `omitDeck`; adding a floor law to them would drop loose rocks out of their pockets.

## 6. Where to change X

- A room's law numbers: its module in `src/systems/` (for example `cinderSluiceArena.js`), plus its `ARENA_LAWS` row.
- A new law room: add the id to `COMBAT_LAB_ARENAS`, `LAW_ARENA_IDS`, `ARENA_LAWS`, a `planXInstall` branch in `planArenaInstallBody`, `ARENA_MODULE_LIBRARY`, `ARENA_BOSS_IDENTITIES`, `SWARM_ARENA_MASS`, `SWARM_FLOOR_PLANS` and `ARENA_STAGE_SPECS`.
- Where a shop stands or what a wall gun sells: `SWARM_FLOOR_PLANS` in `src/data/swarmFloor.js` (zero-g rooms: their level file).
- What rocks a room throws: `src/data/swarmArenaMass.js`; rock count and size by tier: `src/data/swarmArenaLadder.js`.
- Foundry walls, doors, freight lane: `src/data/foundryHall.js`; its machines: `src/data/foundryArenaPlan.js`.
- A room's champion name or line: `src/data/arenaBossIdentities.js`.
- The look of a room: `src/render/arenaSets/`.
