# World

The galaxy as data and as a place: the sector graph, placement inside a sector, sector character, precursor machine sites, charting and saves.

## 1. What the player meets

In Adventure the galaxy is 25 sectors on a chart: Helios Prime (the safe starting harbour), the core ring (Ceres Belt, Tethys Junction, Vesta Forge, Pallas Drift, Io Reach, Charon Expanse, Sker Haven, Veil Nebula, Ashfall Reach), 14 frontier sectors beyond them, and The Bolus. Each sector has a fixed set of stations, gates, asteroid fields and points of interest, plus named zones (a trade lane, an outlaw zone, a derelict field) that say who loiters where and why.

Danger climbs with distance from Helios. Helios has no hostile spawns and a protected starter pocket. Rocks, patrols and approach rules differ by sector: heavy rock at Vesta, thin gravity at Phoebe, a crosswind fence at Nyx. Ceres reads as an ore yard (hauling and tending), Helios as a trade hub.

Sectors are charted or fogged. Jumping to a sector or scanning it files a chart entry and pays a small discovery reward. Some places are hidden until a scan or a rumor finds them. A few sites hold precursor machines that speak in exact directive lines ("HOLD POSITION.", "ROUTE AUTHORITY CLOSED.") and judge the player by protocol state, not reputation. Swarm does not use the galaxy graph; its arenas are covered in `docs/systems/swarm-arenas.md`.

## 2. How it works

### Which bodies update

Both modes use [activityRuntime.js](../../src/world/activityRuntime.js). Start at `ensureActivityClassified`. The initial sector scan and later changes publish the same tier lists. A same-tick change selects candidates in record order before evaluating them, because an evaluation can replace a body. Fresh projectiles reuse unrelated non-AI asteroid pins until the next boundary. If a mission changes an asteroid's pin and needs it visible immediately, call `requestActivityReclassify(state, entity)` in that tick. Deadlines still wake bodies.

### Sector graph and places (pure data)

- `src/data/sectors.js`: `SECTORS` (the final merged list), `STATION_BY_ID`, `STATION_SECTOR_BY_ID`, `SECTOR_NAME_BY_ID`, `SECTOR_PALETTE_CLASSES` (`core`, `belt`, `fringe`, `anomaly`, `viscera`), `dangerTier`, `wealthIndex`, `dangerIndex`, `surveyDataPrice`, `STATION_GROWTH_LADDERS`. `SECTORS` is built from the core cards, `FRONTIER_SECTORS` and the Bolus card (`bolusSectorCard` in `src/data/theBolus.js`), then passed through `appendPq019FacilityPois`, `applySectorAnchors`, `appendSectorWonderPois`, `applyClaimableBodySites`, `applyPlanetStateAssignments`.
- `src/data/sectorAnchors.js`: `SECTOR_ANCHORS` (stations, gates, fields, POIs in sector-local units), `applySectorAnchors`. Core gate additions come from `FRONTIER_CORE_GATE_PATCHES`.
- `src/data/frontierRegions/` (`index.js` aggregates `west.js`, `north.js`, `east.js`, `south.js`): `FRONTIER_SECTOR_IDS`, `FRONTIER_SECTORS`, `FRONTIER_ORIGINS`, `FRONTIER_ANCHORS`, `FRONTIER_ZONES`, `FRONTIER_CORE_NEIGHBOR_PATCHES`.
- `src/data/sectorCoordinates.js`: `SECTOR_GLOBAL_ORIGINS` (frozen, one origin per sector, lattice `SECTOR_ORIGIN_LATTICE_WU`), `CORRIDOR_SECTOR_IDS`, `sectorLocalToGlobalForSector`, `globalToSectorLocalForSector`, `sectorMembershipAtGlobal` (nearest origin wins), `planDesiredResidency`, `planMaterializedResidents`, `RESIDENCY_TIER` (`FULL`, `REDUCED`, `RECORD_ONLY`), `HELIOS_STARTER_PROTECTION_RADIUS_WU`, `DEFAULT_SECTOR_ID`.
- `src/data/sectorZones.js`: `ZONE_TYPES`, `SECTOR_ZONES` (authored zones plus accepted user-content places), `zonesForSector`, `zoneAt` (smallest containing disc wins), `zoneThreat`, `planZoneSpawns` (needs the caller's sim RNG; places hostile squads on zones that carry `presence`).
- `src/data/authoredPlaces.js`: `AUTHORED_PLACE_ZONES` and `appendAuthoredZones(base, additions)`, an additive seam into the same zone map. It appends; it never replaces a sector's list.
- `src/core/atlasIndex.js`: `buildAtlasIndex`, `ATLAS_SCHEMA`, `ATLAS_NODE_KINDS` (sector, station, gate, zone, poi), `ATLAS_EDGE_KINDS`, `DISCOVERY_TIER`, `gateNodeId`. A derived read model of sectors and zones with global positions. It is not a registry and holds no live discovery.

### Sector character (read-only tables)

- `src/data/sectorCompositions.js`: `SECTOR_COMPOSITIONS` (art-direction relations per sector, never moving stations, gates, fields or POIs), `sectorCompositionFor`, `ARRANGEMENT_VERSION`, `ARRANGEMENT_LIMITS`. Consumed by `createSectorArranger` in `src/world/arranger.js`.
- `src/data/sectorVisualProfiles.js`: `SECTOR_VISUAL_PROFILES`, `resolveSectorVisualProfile`, `resolveBackgroundComposition`.
- `src/data/sectorWayOfLife.js`: `SECTOR_WAY_OF_LIFE`, `getSectorWayOfLife`, `WAY_OF_LIFE_COLUMNS` (verb, rhythm, law, crime, ships, structures, hazardGeometry, landmark, signatureToy), one entry for each of the 25 sectors. Read by `src/ui/sectorPostcard.js` and `src/render/sectorLandmarkBackground.js`.
- `src/data/sectorPhysical.js`: `SECTOR_PHYSICAL` (each sector moves at most one ratio away from 1: `rockMass`, `trafficSpeed`, `gravity`, `patrolResponse`), `sectorPhysical`, `scaleBySector`, `asteroidMass`.
- `src/data/sectorPhysicalLaws.js`: `SECTOR_PHYSICAL_LAW_SPECS` and `SECTOR_PHYSICAL_LAW_BY_ID`, ten frontier approach hazards (sheet or cone fields across the gate-to-berth line).
- `src/data/sectorActivityPockets.js` (authored crews, see `docs/systems/living-world.md`), `src/data/sectorCausalChains.js` (`SECTOR_CAUSAL_CHAIN_DEFS`), `src/data/sectorWonders.js` (`SECTOR_WONDER_MANIFESTS`, `appendSectorWonderPois`), `src/data/worldOneOffs.js` (`WORLD_ONE_OFFS`).

### Runtime owner

- `src/systems/world.js`, export `world`, is the registered owner of `state.world`: sectors (including `owner`), fuel, jump, discovery, membership and residency, ambient cast, asteroid field regrowth, scans. `src/world/AGENTS.md` lists what `src/world/*` may and may not write; `factions.js` is the only other writer of `state.world.sectors[id].owner`.
- Travel events it listens to: `world:requestJump`, `world:requestUnfiledJump`, `world:confirmUnfiledJump`, `world:abortJumpCharge`, `world:requestRoute`, `world:requestSectorScan`, `ui:setCourse`, `fuel:crackCell`. Other inputs include `mining:rockSpent`, `field:depletedChanged`, `signal:investigated`, `anomaly:triangulated`, `sectorsim:embodiment`, `sectorsim:intel`, `spawn:request`, `save:loaded`, `save:restoring`.
- It emits: `sector:enter`, `sector:exit`, `sector:discovered`, `discovery:chartFiled`, `jump:start`, `jump:arrive`, `jump:chargeStart`, `world:membership`, `world:residency`, `world:zoneEntered`, `world:zoneExited`, `world:originShift`, `poi:discovered`, `poi:identified`, `hazard:enter`, `hazard:exit`, `scan:completed`.
- `src/world/worldRecords.js` (`WORLD_RECORDS_SCHEMA_VERSION`, `RECORD_KIND`, `RETENTION_CLASS`) is the durable record schema for entities that leave residency; `src/world/worldCatchup.js` and `src/world/farActorTable.js` advance them (see the living-world page).
- `src/systems/worldPressure.js` with `src/data/worldPressure.js`: the slow world clock in `state.worldPressure` (tide, gate audits, slow gray), `WORLD_PRESSURE_SCHEMA_VERSION`, `normalizeWorldPressure`, `gateTransitClosed`. `src/data/worldCalendar.js` is the one calendar.

### Precursor machines

- `src/data/precursorMachines.js`: `MACHINE_KINDS` (14 kinds, from surveyor_prism and custodian to mason and sleeping_jury), `MACHINE_SITES` (18 sites across Helios, Charon, Veil, Ashfall, Sker, Io and Pallas), `machineSitesForSector`, `suppressionFieldAt`, `MACHINE_DIRECTIVES` (nine, PRESENT through APPEAL), `machineDirectiveLine`, `MACHINE_PROTOCOL_ORDER` (unknown, observed, compliant, witnessed, exception) and `MACHINE_PROTOCOL_FAULTS` (violation, revoked), `advanceMachineProtocol`.
- `src/systems/precursorMachines.js` is not a registered system. World calls `materializeMachineLayer` when dressing a sector and `tickMachineLayer` each update; `handleMachinePickupCollected` and `handleMachineTokenDestroyed` are wired from world's bus handlers. Machines are kinematic `machine` entities that do not fight.
- Protocol standing is `machineProtocol` inside `state.world.alienEcology` (written only through `advanceMachineProtocol`). A fault state is terminal; only `excepted` clears it. `machineRouteOpen` (in `src/systems/precursorMachines.js`) gates routes whose `wormholeTo` carries a `machineGate`.

### Saves

The Swarm door reads `swarm/resume.sfs`. Each break records the next round, seed, ship, purse, build and pilot. A normal quit saves the break again, so leaving a fight replays the round from its start. Victory, defeat, extraction, retirement and a fresh launch remove the checkpoint and backup. The Swarm hangar, ladder, challenges and pilot progress live in `swarm/meta.sfs`. Erasing Adventure removes campaign slots and backups only.

The supported save-schema window is `SUPPORTED_SAVE_WINDOW` in `src/save/saveVersionWindow.js` (`oldest: 26` to `newest: CURRENT_VERSION`, currently 33; set at each Play release to cover what the owner may still hold). Each supported version has one pure `vN -> vN+1` migration in `src/save/migrations/` and one fixture in `test/fixtures/save-migrations/`; in-window saves migrate to current on load. A save below the floor, or one naming content that no longer exists (retired hulls, sectors or pilot-tree nodes), is refused cleanly with reason `older_version` and the plain message "Older version, can't be continued" — Load offers Delete and New game, and the world is never half-loaded. Restore backup follows the same rule: a backup outside the window or naming retired content is refused the same way, while an intact in-window backup still restores.

`save:started` tells the page that a write has begun. Gameplay owners commit changes on their own ticks and events. The Weir releases captured ships on custody transfer, and the Tool Ledger records the first tow when the line attaches.

The simulation seals F5, autosave checkpoints and exit saves at the first completed step after the command batch. Paused turns seal after commands even when no physics step runs. A pending automatic request still waits for calm. Once admitted, the save reads each section once, including inventory, markets, tow and sector. It pins the registry revision and dirty journal page and sends only detached data to the page's persistent writer. A successful receipt acknowledges only that journal generation through the captured sequence. A retry uses the same snapshot.

Each ordered write takes a copy of the cargo hold, salvage bay and ships. It pins immutable loose module records and station price rows. A trade, demand change or new listing invalidates that station before its next write. A later snapshot replaces changed records while earlier writes keep their own prices, dents, cargo, trade receipts and paid drill fuse. Each write releases its references on success, refusal or cancellation. Rollback keeps its private inventory writable for restore.

Slot sections in `src/save/sectionTable.js` pair capture, validation and restore. The table fixes checksum order. Restore follows world dependencies, including feature rows that run at the start or before `save:loaded`. Both synchronous and paced loads validate the detached candidate before opening a restore session.

Version 33 stores the next claim, attack lineage, loose module and field rock numbers in `runIds`. Removing the newest object leaves its number spent. The module number is a decimal string so a large inventory id survives JSON. Older slots resume above the largest reference still present, including references in receipts. A deleted id with no surviving reference cannot be recovered from v32. Sector reconstruction uses the upper half of the 37-bit rock life range so streaming extra neighbors never spends a new gameplay number. The `barkDirector` section keeps radio deadlines, recent lines and queued recognition across Continue. Entity-specific speaker records follow the save id remap.

Adventure's `entropyContinuation.v2` stores the next draw positions for session streams. Seed fields and private generators have separate bindings in `src/save/sectionRegistry.js`. Owners of additional private streams register a named capture, validator and restore on their session. Construction and load listeners use the incoming timeline's streams. The final adoption restores their positions again before flight resumes. A v1 section migrates using the seeds it stored. Missing private draw counts cannot be recovered, so those generators start from the incoming campaign seed.

At capture, the encounter director projects the Nest visit and the Runaway Kiln's current motion into the save. A pending Nest kill stays pending until gameplay settles it. Shipjack refreshes assigned wing hulls only in the detached player record. World overlays current Bolus poses on the saved ecology flags. These reads leave the live encounter ledger, tow and rewards alone.

The world projects the current sector first, followed by its other FULL and REDUCED residents. `projectSectorRecords` keeps actor order for convoy admission and uses stable record IDs for wrecks, salvor workpieces and carriers. `serializeRecordsBag` sorts the output by ID. A new carrier ID or an over-cap convoy refusal affects only the save's entity, job, navigation and combat copies. Live identity stamps, index changes, job release and despawn belong to residency strip and eviction.

`projectHeatedDeposits` reads both physical rocks and dormant field slots. Saving writes heat into the detached resource ledger. Eviction commits it before the field disappears. A strip leaves the field in place.

`world.serialize()` writes `discovery`, `records` (`serializeRecordsBag`), `resourceBodies`, `farActors`, `embodiment` and `alienEcology`, among others. New game seeds discovery from authored `charted` flags (`_seedChartedDiscovery`). `world` sets `saveSnapshotOwned`. Zone, anchor, origin and composition tables are code, not save data.

## 3. Rules and numbers in force

- `SECTOR_ORIGIN_LATTICE_WU` = 4096. Helios origin (0, 0); Ceres (-3, 2) and Tethys (3, 2) lattice steps.
- `RESIDENCY_MATERIALIZED_CAP` = 3 (membership sector FULL, nearest corridor neighbours REDUCED, the rest RECORD_ONLY). `CORRIDOR_PLAYABLE_MARGIN_WU` = 1500.
- Membership flips with hysteresis: `MEMBERSHIP_SWITCH_FRACTION` 0.35, `MEMBERSHIP_MIN_PENETRATION_WU` 2500, `MEMBERSHIP_DWELL_S` = 8 (these three live in `src/systems/world.js`).
- `HELIOS_STARTER_PROTECTION_RADIUS_WU` = 1400. Helios: tier 0, security 0.98, `enemyDensity` 0, `worldRadius` 3500; unknown worlds use `DEFAULT_WORLD_RADIUS` 4000 (in `src/systems/world.js`).
- `dangerTier` = clamp(round((1 - security) x 5), 0, 5). `wealthIndex` = clamp(0.3 + 0.16 x tier + 0.10 x (1 - security), 0.3, 1.6). `dangerIndex` = clamp(0.05 + 0.22 x tier + 0.25 x (1 - security), 0, 1). `surveyDataPrice` = round(750 + 1250 x tier). In the last three, `tier` is the sector card's own `tier` field, not the `dangerTier` result.
- World tuning: `DRIVE_COOLDOWN` 6 s, `JUMPING_DURATION` 1.2 s, `SCAN_RANGE` 400 WU, `SECTOR_SCAN_TIME` 2 s, `STATION_SAFE_RADIUS` 1100, `GATE_SAFE_RADIUS` 900, `ZONE_HOSTILE_PLAYER_CLEARANCE` 1200, `AMBIENT_HEADROOM` 8, `AMBIENT_REPLACE_DELAY_S` 600 (one game day), `AMBIENT_MAX_VACANCIES` 16, `FIELD_REGROWTH_LIVE_CAP` 24, `RESOURCE_WORK_PUBLISHED_CAP` 48, `WIRE_REPORT_COOLDOWN_S` 300.
- Record caps (`worldRecords.js`): 48 records per sector, 24 alive convoy and 24 ambient tombstone records, 180 s recent memory, 200 hull losses.
- Tide (`TIDE`): creep 0.004 per day, settle 0.006, wrecks add 0.05 per day each (up to 6), spread 0.10, one completed salvage clears 0.22; bands at 0.15 (film), 0.45 (bloom), 0.75 (choked). Slow Gray: start 64, falls 3 per Book to a floor of 9. A Book is 5 days; there are 8.
- Physical ratios (`SECTOR_PHYSICAL`): rock mass Vesta 2.2, Nereid 1.9, Hyperion 1.7; patrol response Ceres 1.6, Pallas 1.75, Charon 2.2; gravity Rhea 1.55, Triton 1.75. Helios is the all-1 baseline and no other sector moves more than one ratio.
- Machine hold window is 12 s, or 6 s with a fitted precursor handshake module.
- Sector identity is measured, not asserted: `scripts/lib/bench/scenarios/world.sector_identity.mjs` (`measureSectorIdentity`, `columnDiffers`, `compareSignatures`) compares Helios and Ceres on eight activity columns (verb, rhythm, law, crime, ships, structures, affordance, aftermath) at seed 4242 over a 30 s watch, and `test/sector-identity.test.mjs` requires at least `REQUIRED_DIFFERING_COLUMNS` (4, exported by the bench scenario) of them to differ. Identity is activity, never a palette, label or skybox.
- Registration gates: `npm run check:atlas-integrity` (reads `src/data/PLACE_REGISTRATION.md` and checks its worked example `zone_tethys_driftmark`) and `npm run check:map-frames`.

## 4. Decided, not yet built

- Crime should differ by place (Helios on the lane, Ceres at the seams) through the owners that already model crime; today neither door produces any in a 30 s window (SECTOR_IDENTITY).
- Helios's identity should read at camera range (144 WU), not only inside the pocket (SECTOR_IDENTITY).
- Ceres and Helios rhythm should be clearly distinct; the open rhythm work is PQ-143.01 (SECTOR_IDENTITY).
- Precursor "wardens" that contain by closing routes, disabling ships and sterilizing small volumes, and a rare Mason waking as a world event (gate changes shape, a station evacuates a berth) (07_PRECURSOR_MACHINE_LAYER). No warden kind exists in `MACHINE_KINDS`.
- A late reveal that several unrelated ruins align into one quarantine boundary (07_PRECURSOR_MACHINE_LAYER).
- Activity pockets as the unit of sector work (landmark, route, visible job, opportunity, terrain physics, a deliberate absence); a 5x sector holds 3 to 5 (WF-03_SECTOR_WORLD_COMPOSITION).
- Foreground, midground and background layering of activity, where background life never pretends to be an interactable (06_PORTFOLIO_INTEGRATION_AND_LEARNING).

## 5. Traps

- Authored positions are sector-local; a global value in a local field looks right only in Helios (origin 0, 0). Test new places in a sector with a nonzero origin.
- `{ ...base, ...additions }` on zone tables replaces a sector's whole zone list. Use `appendAuthoredZones`.
- Ids are shared across all place kinds and are save keys. Never recycle one; bump the record schema and normalize instead.
- A zone with no `presence` spawns nothing. Adding `presence` changes combat spawn plans, so the sim golden moves (`npm run check:sim`).
- Unknown sector ids fail closed to Helios in `sectorGlobalOrigin`, which hides a typo as a wrong-place result. `planZoneSpawns` returns nothing without the sim RNG function.
- Gate anchors carry no authored id; the atlas synthesizes one from direction (`gateNodeId`), so the two ends of a link are different nodes.
- Machine protocol faults are terminal. A routine `seen` or `satisfied` event does not lift `violation` or `revoked`.
- `suppressionFieldAt` answers in both sector-local and galactic frames; machine centers are local while live fauna positions are global.

## 6. Where to change X

- A new station, gate, field or POI in an existing sector: `src/data/sectorAnchors.js` (core) or the region file under `src/data/frontierRegions/`.
- A new named zone or hostile presence: `src/data/sectorZones.js`, or `src/data/authoredPlaces.js` (`AUTHORED_PLACE_ZONES`) for a self-contained place. Then run `npm run check:atlas-integrity`.
- A new sector: card in `sectors.js` or a region file, origin in `sectorCoordinates.js` (or `FRONTIER_ORIGINS`), anchors, zones, a `SECTOR_PHYSICAL` row.
- A sector's look and rock layout: `sectorVisualProfiles.js`, `sectorCompositions.js` (bump `ARRANGEMENT_VERSION`).
- A precursor site or machine: `MACHINE_SITES` and `MACHINE_KINDS` in `src/data/precursorMachines.js`; behaviour in `src/systems/precursorMachines.js`.
- Jump, scan, membership, residency, discovery: `src/systems/world.js`, with the pure rules in `src/data/sectorCoordinates.js`.
