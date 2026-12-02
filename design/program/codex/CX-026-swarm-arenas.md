# CX-026: Five Swarm arenas, each a lit industrial room with its own machines and a sky you'd recognise

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: C/H · Wave 4 · Owners: `src/render/arenaSets/**` (the Foundry is the reference: `foundrySet.js`), the arena
data, and the Forge kit (`docs/visual-assets/README.md`, skill `forge-graphics`)

## The truth
The Foundry is the show arena. The owner wants it "an enclosed hall, not a deck into space" (memory
`owner-hill-climb-each-place-to-its-experience`), and FOUNDRY-PROPS-1 (2026-12-01) is clearing stray cubes and keeping
normal and AO maps on integrated GPUs. The owner's look: "industrial machinery pushed to arcade energy, lit like a real
place" (01 §6).

## The five rooms (the creative call: each is a place, a palette, a machine set and a twist bias)
| Arena | Place | Palette | Kill machines (CX-012) | Twist bias (CX-020) |
|---|---|---|---|---|
| **Foundry** (exists) | an enclosed smelting hall, crane gantries, pour channels | molten orange key, deep blue shadow | crusher, furnace mouth, pour channel | crusher-wake, totem-drop |
| **Breaker Yard** | a ship-breaking dock where hulls are cut | sodium amber and cutting-torch white | saw line, shredder conveyor, airlock | mind-the-gap, convoy |
| **Ice Quarry** | a mined comet interior, cut faces of blue ice | cold cyan rim and warm work-lights | ice-cutter laser, thermal lance, cavern collapse | rock-rain, lights-out |
| **Signal Spire** | a relay tower's open service ring around a gas giant | storm violet sky, white beacons | pylon arcs, the antenna dish focus | magnet-storm, well-tide |
| **Drydock 9** | a pressurised drydock with a half-built carrier | clinical white floods, red alarms | gantry clamps, the hull-welding rig, a ballast drop | only-room-pays, hot-potato |

## Build (one arena per slice, Foundry polish first)
1. **The Foundry to the bar:**
   - enclosed walls and ceiling with gravity (R26);
   - every prop standing on geometry (no floating);
   - light from the furnace mouths and pour channels landing on the deck;
   - its three machines working on ambient junk.
2. **The other four,** each with:
   - layout geometry (a 2400×1600 WU playable floor, walls, gates for enemy entry);
   - one sky and backdrop;
   - lights with sources;
   - three machines;
   - kit-built props (no new art pipeline);
   - a residency reserve (CX-004).
3. **Rotation:** arenas rotate every 5 rounds (rounds 1-5 Foundry, 6-10 Breaker Yard, …), and the Daily seed (CX-025)
   picks the order.

## Targets
| Target | Measure |
|---|---|
| Each arena holds the CX-001 frame budget at round 20 density | the probe per arena |
| 0 floating props: every prop's bounding box touches geometry or a mount | `test/arena-layout-clearance.test.mjs`, extending FOUNDRY-PROPS-1's |
| A 6-frame filmstrip per arena (wide, mid, a machine kill) reads as a lit place | the frames |

## Don'ts
- No deck floating in open space for an enclosed place. No bloom blobs standing in for light.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- Foundry set: `src/render/arenaSets/foundrySet.js`, imported by `src/render/renderer.js:534`; its level rows are authored in `src/render/arenaSets/foundryLevelArchitecture.js` (`buildFoundryLevelRows()` `:505`, `gatehouseRows()` `:244`, roof rows `:260-274`), from the pure hall plan `src/data/foundryHall.js` (`FOUNDRY_HALL_HALF_X` 2600 / `FOUNDRY_HALL_HALF_Z` 2000 at `:24-25`, start `:41`, wall tops `:34`, doors/portals `:77-117`, obstacles `FOUNDRY_OBSTACLE_KINDS` `:322-340`). Sim solids are built by `src/systems/survivalArena.js`; gate bearings by `src/data/swarmArenaLayout.js:25-34`; movement/floor by `src/data/swarmFloor.js`, `src/data/foundryArenaPlan.js`, `src/render/arenaSets/stageDeckUtils.js`.
- **The eight non-Foundry stages already exist** in `src/render/arenaSets/arenaStageSet.js`: `ARENA_STAGE_SPECS` `:28-78` (ceres_belt, tethys_hub, lagrange_crucible, cinder_sluice, cryo_drift, storm_lattice, asteroid_mill, the_hive), `STAGE_ARENA_IDS` `:79`, `createArenaStageSet()` `:1203`, precompile group `:151`; mounted by `src/render/renderer.js:33801`.
- Arena records: `src/data/combatLabSetups.js` (`COMBAT_LAB_ARENAS` `:255`; `helios_core` `:257`, `ceres_belt` `:276`, `tethys_hub` `:282`). Swarm's run ladder: `src/data/swarmLadder.js` `SWARM_ARCADE_SEEDS` `:83-91`, `SWARM_LADDER_ARENA_ORDER` `:94`, `SWARM_ARENA_STAR_GATES` `:99-106`.
- Per-arena probe: `scripts/probe-owner-baseline.mjs --capture=arena` (`:21`, arena loop `:1572-1598`, summary `:2143`); frame budget owner is `design/program/codex/CX-001-sixty-on-the-laptop.md` (measure script `scripts/probe-frame-cost.mjs`).
- Foundry clearance test: `test/foundry-layout-clearance.test.mjs:1-30` (machine clearance, boss lane, plate-free start, cargo on belt, lamp housings, material switch); related `test/foundry-furniture-contact.test.mjs`, `test/foundry-render-set.test.mjs`.

**What already exists**
- Nine lit stage sets exist in code: the Foundry and eight others. Every non-Foundry stage already carries a label, a three-colour palette, an authored architecture note, light pools (2-3 per stage, e.g. `arenaStageSet.js:347-349`, `:468-470`), instanced deck/girder bays and authored Blender LOD1 props merged per material (`:1-8`). The plan's "five rooms" are not starting from zero.
- The Foundry is a bounded, walled level with a start pocket, partitions, doors, a freight lane, a gatehouse with a roof and machines (press, pillar, smelter, beds, ingots, racks, gantry) and a clearance test. FOUNDRY-PROPS-1 cleared floating props and kept normal/AO maps on integrated GPUs.
- The per-arena capture path already exists and reports programs linked at each arena entry and after 25 s.
- Arena lighting already uses the Nocturne point-light pool with no runtime `PointLight` mutation (`arenaStageSet.js:3-8`).

**Current numbers**
- Swarm ladder owns 7 arenas (`SWARM_ARCADE_SEEDS`), not 5, with star gates 0, 2, 4, 6, 8, 10, 12; the Foundry is the only one open at zero stars.
- The visual stage set knows 9 rooms (Foundry + 8), including `ceres_belt` and `tethys_hub` which are not Swarm ladder arenas but are framed as non-Foundry Swarm stages by the file header.
- Non-Foundry visible deck: `DECK_HALF_SPAN = 595` (`arenaStageSet.js:92`), i.e. about 1190 × 1190 WU, at `ARENA_STAGE_DECK_Y = -62` (`:24`), with **zero collisions** by design (`:3-6`). The Foundry interior is 5200 × 4000 WU.
- The plan's 2400 × 1600 WU playable floor with walls sits between those two and does not match either.
- `SWARM_DEBRIS_MAX = 20` (`src/data/swarmArenaLayout.js:13`) caps in-fight rocks, well below a "round 20 density" measurement.
- The Daily seed exists (`src/systems/survivalRecords.js:138 dailySeedForDateKey()`), but it picks the run seed, not the arena order.

**Contradictions**
- LEAD-QUESTION: the plan's five rooms (Foundry, Breaker Yard, Ice Quarry, Signal Spire, Drydock 9) versus the seven ladder arenas and eight non-Foundry stages that ship. Breaker Yard, Ice Quarry, Signal Spire and Drydock 9 map closely to `cull_breaker_field`, `cryo_drift`/`cull_ice_orchard`, `storm_lattice` and `lagrange_crucible`. Is the plan renaming/reskinning the existing rooms, or adding four more beside them? If it adds, the ladder and the stage precompile grow from 7 to 11 rooms.
- LEAD-QUESTION: "arenas rotate every 5 rounds" contradicts the shipped model: one `run.arenaId` is chosen at launch and stays for the whole run; arena access is star-gated per profile (`SWARM_ARENA_STAR_GATES`). Rotation inside a run would end the "this run is the Foundry" identity the show route depends on. State which model wins.
- "Layout geometry (a 2400×1600 WU playable floor, walls, gates)": the non-Foundry rooms are open decks with no walls and no collision, and the fight anchor follows the player. Turning them into walled 2400×1600 levels is new level architecture per room, not a palette pass, and must satisfy R26 (enclosed, gravity, no space sky from inside).
- "enclosed walls and ceiling with gravity" for the Foundry: the hall has walls and a floor gravity law (FOUNDRY-HALL-1, FLOOR-GRAVITY-1) but no hall ceiling; only the gatehouse has a roof (`foundryLevelArchitecture.js:241-274`). The fixed chase camera looks at the south wall; a full ceiling may obstruct it. Decide ceiling treatment before building it.
- "0 floating props: ... `test/arena-layout-clearance.test.mjs`, extending FOUNDRY-PROPS-1's": the file does not exist; the shipped test is `test/foundry-layout-clearance.test.mjs`. Extend that name or create the new one deliberately.
- "Each arena holds the CX-001 frame budget at round 20 density": `--capture=arena` reports program counts and a whole-run frame summary, not a fixed-density per-arena p99. A per-arena, round-20-density probe is new work.

**Risks and order**
- `src/render/arenaSets/arenaStageSet.js` is the actual owner of the non-Foundry rooms; the plan only names `foundrySet.js`. Any new room must enter `createArenaStagePrecompileGroup()` and `STAGE_ARENA_IDS`, or it will compile on first sight and break R27.
- `src/render/renderer.js` is shared with CX-001, CX-002 and CX-087; `src/data/foundryHall.js` and `src/systems/survivalArena.js` are shared with CX-012/CX-020 floor law. One room per commit, Foundry first, as the plan says.
- The ladder gates are saves (`state.swarmLadder` stars); adding or renaming arenas needs a migration or the existing profile loses its unlock mapping.
- Order: settle the five-vs-nine room question, then polish the Foundry ceiling/gravity and clearance, then dress one existing non-Foundry room to the bar and measure it, before adding any new room.
