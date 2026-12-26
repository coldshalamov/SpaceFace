# Swarm arenas

The one reference for the rooms Swarm is flown in: which rooms exist, what law each one runs, who builds the room, what is on its floor and what loose mass it throws. The run itself (rounds, pay, bosses, Bench) is in [swarm.md](swarm.md).

## 1. What the player meets

The Swarm door remembers the room last flown and launches it. A blank profile gets Madame Kiln's Foundry, a walled factory hall with a floor and gravity for loose rocks while ships hover. Three rooms carry a law: banks (Foundry), pull (Lagrange Rift) and freeze (Cryo Graveyard). The results card and the bounty system name each law and its signature trick. The four retired rooms — Cinder Sluice, Storm Lattice, Asteroid Mill and the Hive — have left the game; a save or door pick naming one loads onto the Foundry with no law.

Each room throws its own mass: slag and ore in the Foundry, ice in the Cryo Graveyard, and so on. A first-time pilot gets throwable pebbles inside about 300 WU of the spawn. Lit pads on the floor sell wall guns, the Crate, the Forge and two Taps. The wave-10 champion in each non-Foundry law room wears that room's name and trick.

## 2. How it works

### Which rooms exist

- **Room list.** The Swarm door launches three rooms (`SWARM_LADDER_ARENA_ORDER` in `src/data/swarmLadder.js`): `helios_core`, `lagrange_crucible`, `cryo_drift`. `COMBAT_LAB_ARENAS` in `src/data/combatLabSetups.js` still carries the retired room ids as spawn rows; `survivalArenaById` and `survivalArenaSpawn` in `src/data/survivalArenas.js` read it, and `swarmRoomFor` folds a retired id onto the Foundry.
- **Laws.** `ARENA_LAWS` in `src/data/survivalArenas.js` gives each law room its `law`, `verb`, `line` and `signatureTrick` (`bank_job`, `slingshot_golf`, `ore_shotgun`). `arenaLawBountyFor` pays a bounty when that trick lands in its room.
- **Law arenas.** `LAW_ARENA_IDS` in `src/systems/survivalArena.js` lists the two non-Foundry law rooms.
- **Chosen and remembered.** The door picks the room and stores it in the page profile file (`profile/page-prefs.sfs`) under `SWARM_DOOR_PICK_KEY` (`src/data/swarmDoorRound.js`). `lastSwarmDoorPick` and `rememberSwarmDoorPick` in `src/ui/crucibleLaunch.js` read and write it; an unknown or retired-room id falls back to the Foundry (`CRUCIBLE_ARENA_ID`). The room rides on the run as `run.arenaId`, written by `runSession`. A Circuit run changes `run.arenaId` between stages (`survivalRun`).

### Who builds the room

- **Installer.** `survivalArena` (`src/systems/survivalArena.js`) owns the room's solids and fields per round. Its `planArenaInstallBody` dispatches on `arenaId` to one installer per law room: `planLagrangeSpaceInstall` and `planCryoInstall`. The Foundry uses `planFoundryFurniture` (`src/data/foundryArenaPlan.js`). It emits `survivalArena:installed` and `survivalArena:released`, plus `survivalArena:hallBuilt` / `hallReleased` and `survivalArena:spaceLevelBuilt` / `spaceLevelReleased`.
- **Field slots.** The room uses two fixed kernel slots, `ARENA_FIELD_SLOT_IDS`, so it can never leak fields past the kernel's active cap.
- **Law modules.** `src/systems/lagrangeCrucible.js` and `src/systems/cryoDriftArena.js` hold each non-Foundry law's pure numbers and helpers. `ARENA_MODULE_LIBRARY` in `src/data/arenaModuleLibrary.js` is the validated catalogue over them (three to twelve toys per room, `ARENA_TOY_MIN` / `ARENA_TOY_MAX`).
- **Swarm-side machinery.** `src/systems/swarmArena.js` runs the debris field and the optic lattice (`_syncOpticLattice`, recipes in `swarmOpticLayout` / `compileSwarmOptic`).
- **Fixed anchors.** The Foundry hall (`src/data/foundryHall.js`) and the two zero-g levels (`src/data/lagrangeLevel.js`, `src/data/cryoLevel.js`, joined in `src/data/swarmSpaceLevels.js` as `SPACE_LEVEL_ARENA_IDS`) are fixed once per run. `ensureSwarmSpaceLevel` in `src/systems/swarmSpaceLevelRuntime.js` stamps the level with the run's retire token and seed, so a new run cannot inherit old geometry.
- **Floor law.** `arenaFloorLawFor` in `src/data/arenaFloorLaw.js` returns `FOUNDRY_FLOOR_LAW` for the Foundry only; every other room has no floor law (open space, world gravity 0). `FLOOR_LAW_LOOSE_TYPES` names the bodies it drops. The physics owner (`src/core/physics.js`) applies it.
- **Render.** `src/render/arenaSets/foundrySet.js` draws the Foundry; `arenaStageSet.js` (`ARENA_STAGE_SPECS`, `createArenaStageSet`) draws the other two stages on a deck at `ARENA_STAGE_DECK_Y`, with no sim writes.
- **Loose mass.** `SWARM_ARENA_MASS` and `swarmArenaMassFor` in `src/data/swarmArenaMass.js` give each room's material families and rock substances. `environmentFamiliesFor` in `swarmArena.js` reads them. `FOUNDRY_MASS_BODIES` caps Foundry bodies at `FOUNDRY_MASS_MAX_RADIUS`.
- **Launch totem.** From round `LAUNCH_TOTEM.fromRound` 7 in all three rooms; numbers and spots in `src/data/launchTotems.js`, one handler in `src/systems/launchTotem.js`, picture in `src/render/vfx/launchTotemVfx.js`. Rope the lit post to wind up (full in 1.5 s, runs down after 5), let go to be fired where you point, 600 at 700 WU/s. The pilot is untouchable only while wound up and in flight (`ship:untouchable`, answered by `combat.js`). The Foundry's shot bounces three times, Lagrange's bends round the core. Which are dark lives in `run.telemetry.launchDark`, written by `runSession` on `run:launchDarkRequested`. The arrow and the shot are the same walk (`walkLaunch`).
- **Rock ladder.** `SWARM_ARENA_LADDER` in `src/data/swarmArenaLadder.js` is four tiers (Pebble Field, Boulder Belt, Giant-Rock Graveyard, Derelict-Station Yard). `swarmArenaTierForRun({ wave, ratingT })` takes the deepest tier either the wave band or the Line rating unlocks. `planOpeningThrowables` places the authored first-round rocks.
- **Bosses.** `arenaBossIdentityFor` in `src/data/arenaBossIdentities.js` names the champion for each non-Foundry room (Tidal Engine in Lagrange Rift, Manifold Warden in the Cryo Graveyard). `swarmBossFor(wave, arenaId)` in `src/data/swarmMode.js` applies it. Boss roles `LAGRANGE_BOSS_ROLE` and `CRYO_BOSS_ROLE` sit on the `dreadnought_boss` hull.
- **Floor shops.** `SWARM_FLOOR_PLANS` in `src/data/swarmFloor.js` has one row per room that mounts pads (all three; Lagrange and Cryo import theirs from their level files). Each row has two `wallGuns` (a gun id, `defId`, offset and debut `wave`), three `crateSpots`, one `forge` and two `taps`. `swarmFloorPlanFor` reads it. `swarmFloorKeepClear` returns the clear seats the rock planner honours. The `swarmFloor` system buys and arms pads and emits `swarm:floorPadBought`, `swarm:floorPadRefused`, `swarm:floorArmed`, `swarm:floorCrateMoved` and `swarm:floorRepriced`.
- **Other events.** The Foundry emits `foundry:machineClock`; Cryo emits `swarm:cryoWeather`.

### Saving

The room is not saved state. `run.arenaId` rides the run; the door's pick lives in the page profile file; geometry is rebuilt from data and the run seed.

## 3. Rules and numbers in force

- **Foundry hall.** `FOUNDRY_HALL_HALF_X` 2600, `FOUNDRY_HALL_HALF_Z` 2000, floor top `FOUNDRY_FLOOR_TOP_Y` -24, start `FOUNDRY_HALL_START` (0, 260), partition at `FOUNDRY_PARTITION_X` 1150, freight lane at `FOUNDRY_FREIGHT_LANE_Z` 800. The crusher wakes every `FOUNDRY_CRUSHER_WAVE_PERIOD` 10 waves.
- **Foundry floor law.** gravity 150, floorFriction 0.5, bodyFriction 0.6, restitution 0.12, maxSpeed 2400, landingMinSpeed 45.
- **Lagrange.** Half extents 2200 x 1600. Throat radius 60 (155 when fed full) / strength 780; slingshot band 350 to 750 WU at x1.6 (`LAGRANGE_SLINGSHOT_*`); well radius 1050 / strength 185 / falloff 1.15. A load let go while circling in the band dives to 300 from the core (`LAGRANGE_RIDE_RADIUS`, clear of the jaws), whips round it in about 3 to 8 seconds and, back where it was let go, is thrown on along the same line at x1.6 (`stepLagrangeRide`); one lap a throw. Point at the star once it is half way round and it goes in instead. The star (`src/systems/lagrangeStar.js`, state in `run.telemetry.star`, written by `runSession` on `run:starRequested`) takes what the pilot throws in, pays 1.5 Scrap a point and up to twice that as it fills, and adds up to 155 to the well's pull. Things that fall in by themselves stop it at 57 of 60. The pilot's next piece makes it swell for 2 seconds (the pull drops, ships run for cover) and shove everything within 1150 outward; a hull standing between you and it takes most of that. The round does not clear until the shove is spent (`lagrangeStarBusy`), and a Sling Gust never pulls harder than a full star does. The picture is `src/render/arenaSets/lagrangeWell.js`: one glowing funnel, one buffer of wrecks far below flight height.
- **Cryo.** Half extents 2100 x 1600, three warm islands, three straight cold channels. Cold copies momentum and scales the helm to 0.35 (`cryoDriftArena.js`). Ships and thrown loads leave fading frost above a buried convoy. `combat:shattered` stars the ice at the hit (`src/render/arenaSets/cryoIce.js`).
- **Rock ladder.** Tiers open at wave 1, 4, 7, 10 or Line rating 0, 25, 80, 180 t. Debris targets 14, 16, 18, 20. Opening rocks: five authored spots, at least `OPENING_THROWABLE_MIN` 3 must place; pocket reach `OPENING_POCKET_FLY_WU` 300. `SWARM_DEBRIS_MAX` is 20.
- **Floor pads.** Wall gun `SWARM_FLOOR_WALL_GUN_PRICE` 500, Crate `SWARM_FLOOR_CRATE_PRICE` 950, reach `SWARM_FLOOR_INTERACT_REACH` 112, apron `SWARM_FLOOR_APRON_WU` 14. Foundry wall guns debut on wave 2 and 3; the Foundry's first gun has its own price (12).
- **Gates.** Eight gate bearings (`GATE_BEARINGS` in `src/data/swarmArenaLayout.js`), player-relative.

## 4. Decided, not yet built

- Wave 15 transformations (a slag pour in the Foundry). Only the wave-10 crusher and boss roles exist in code.
- The Foundry's secret: three different heavy wrecks fed to the furnace pour one legendary plate. Not in code.
- Lagrange secret: keep one object in orbit for three rounds to open the still point.
- Cryo secret: shatter all four corners in one slide.
- Depots on moving anchors, islands and hulks: the code uses floor pads instead.
- Menu picture taken from the real round for each arena.

The old wave-15 and depot sketches that describe an open-space Foundry or hidden gates are superseded by the enclosed hall (ruling R26: bounded places have gravity).

## 5. Traps

- Foundry offsets in `SWARM_FLOOR_PLANS` are from the hall centre; the other rooms use offsets from the room anchor. Do not mix the two frames.
- Only the Foundry has a floor law. A loose body in another room never carries `entity.quat`, so `isFloorLawBody` is false there.
- Shots stay at flight height. They pass above low scrap and under airborne loads, and strike loose bodies where the swept round meets the tilted Rapier box. A hovering hull only contacts loose mass between its belly and roof.
- Telekinesis lifts boxed throws and orbit salvos into the hull band. Each body flies level for 300 WU or the distance to the release point, whichever is farther, measured from where it clears the pilot. Gravity resumes at that range, on the first hit (even a pierce), or after two seconds, whichever comes first. A body that leaves a rope at 45 WU/s or more along the deck, let go or snapped, flies level the same way (`flyLevelOnRelease` in `src/core/physics/floorLaw.js`) for 300 WU or two and a half seconds. It breaks ships and flies on for all of that way, and drops when it slows below 45, meets a wall or a plate at 45 or more, takes a hit that changes its speed by 45 or more (a kick gun or a strong blast, never an ordinary round), or a line catches it. A slower release falls at once.
- Rope length, tension and snags use the planar span. The cable follows the load's actual height as it rises off the deck or drops from the crane, so the jaws can open without leaving slack.
- `ARENA_LAWS` names the fiction (`banks`, `pull`, `freeze`); the library's `law` names the field mechanism (pull, freeze). Keep both in step.
- Crystal rock is a placeholder body; no arena row may list it (`environmentFamiliesFor`).
- The two zero-g rooms must stay `omitDeck`; adding a floor law to them would drop loose rocks out of their pockets.

## 6. Where to change X

- A room's law numbers: its module in `src/systems/` (for example `cryoDriftArena.js`), plus its `ARENA_LAWS` row.
- A new law room: add the id to `COMBAT_LAB_ARENAS`, `LAW_ARENA_IDS`, `ARENA_LAWS`, a `planXInstall` branch in `planArenaInstallBody`, `ARENA_MODULE_LIBRARY`, `ARENA_BOSS_IDENTITIES`, `SWARM_ARENA_MASS`, `SWARM_FLOOR_PLANS` and `ARENA_STAGE_SPECS`.
- Where a shop stands or what a wall gun sells: `SWARM_FLOOR_PLANS` in `src/data/swarmFloor.js` (zero-g rooms: their level file).
- What rocks a room throws: `src/data/swarmArenaMass.js`; rock count and size by tier: `src/data/swarmArenaLadder.js`.
- Foundry walls, doors, freight lane: `src/data/foundryHall.js`; its machines: `src/data/foundryArenaPlan.js`.
- A room's champion name or line: `src/data/arenaBossIdentities.js`.
- The look of a room: `src/render/arenaSets/`.
