# Asteroid works

The one reference for rocks, mining, the rover bore, claimed asteroid sites and the belt that links them. 

## 1. What the player meets

Rocks fill every belt sector. The player cuts them with the mining beam: the beam shaves ore off a locked rock, the ore spills as pickups, and the magnet pulls them in. Aiming at the seam pays full ore; off-seam pays about a third. Beam heat is a rhythm gauge: releasing inside the amber band pays a vent bonus. Some rocks hide a rich core or a volatile pocket. A big rock can be chunked, and a large chunk can be a haulable core that must be towed on the line.

In Adventure a Massline tether to a rock opens the rover bore, the Asteroid Works screen. The rover digs a 28 by 45 cross-section with ore veins, gas pockets, heat and energy gauges and a cable to the surface. Bore charges cut nine cells at once. Wide halls drop their roof.

The first machine installed in a bored rock claims it. The claim survives leaving the sector. Machines read the eight cells around them, so digging out a vein beside a machine ends that contact for good. Machines make goods on ship time; courier pods carry them out and bank credits. Mined rocks regrow slowly, only out of sight. Swarm has no rover or works; it uses rocks as ammunition.

## 2. How it works

### Owners and state

- `src/systems/mining.js`, export `mining`: the beam, ore ejection, pickups, magnet pull, wreck salvage, rock chunking (`asteroid:chunked`), rich cores and volatile pockets. Beam state lives on `state.player.miningBeam` and `state.player.mining`. Cargo is written only through `src/systems/cargo.js` (`addCargo`). Credits are granted through `economy:grantCredits`.
- `src/systems/miningBeamTargetingRead.js`: `isBeamTargetEligible`, `beamRangeFor`, `BULK_HAUL_MIN_U` (read only).
- `src/systems/drill.js`, export `drill`: the rover session. It owns only `state.drill`. `drill.begin(asteroidId)` builds the field from the rock's seed; `drill.end` settles it. Excavation facts (cleared cells, rubble, fill, vented seams, scars, faults, vein remainders) are stored on the rock's own `data`, so a re-entry resumes the same bore. The session itself is never saved: `drill.serialize` returns null and `deserialize` clears `state.drill`.
- `src/systems/drillFieldModel.js`: `generateDrillField(seed, family)`, `COLS`, `ROWS`, `ROCK_GEOLOGY`, `geologyFamilyForRock`, `resolveBoreFamily`, `applyClearedTiles`, `recoverClearedGeometry`, `FILL_TILE`. Rock-type geology is live (`ROCK_GEOLOGY_LIVE` is on): each known rock type generates with its `ROCK_GEOLOGY` profile; unknown types and rocks bored before families existed keep the legacy interior.
- `src/systems/asteroidSites.js`, export `asteroidSites`: the one owner of `state.sites` (machines, networks, stores, pods, ledger, survey, belt links, drones). It reads the same field math with no live session, so contact rings recompute while the player is away. Its per-step signature pass calls `buildSiteSignature` (`siteSignatureModel.js`), keeps the record on `rt.signature`, writes `signatureClass` and `signatureLabel` on the site, and emits `site:signatureBand` on a rising band and `site:claimContested` on the first blazing claim; `siteRadiatorReadModel.js` also calls the kernel for detached reads. Read helpers are in `asteroidSiteReadModel.js` (`getAsteroidSiteFromState`, `canInstallAsteroidSiteFromState`).
- Site math, all pure: `siteProduction.js` (`contactProfile`, `machineCapability`, `stepContinuousRecipe`, `stepFabricator`, `RING_OFFSETS`), `siteLogistics.js` (`buildComponents`, `laneThroughput`, `podLossChance`, `podTravelS`), `siteThermalModel.js` (`stepSiteThermal`, `SITE_THERMAL`), `siteSignatureModel.js` (`buildSiteSignature`), `siteStructuralModel.js` (`stepSiteStructure`), `siteSurvey.js`, `siteIndustryPlanner.js` (`planSiteKit`, `planSiteProduction`), `asteroidInteriorPuzzle.js`.
- `src/systems/beltEmpireSystem.js` (`stepBeltDroneFleet`, `stepBeltEmpireSector`, `autoBalanceSectorNetwork`) with `src/data/beltEmpireData.js` (`BELT_ORBITAL_STRUCTURES`, `BELT_DRONE_TYPES`, blueprints, weather, charters): the belt layer over claimed rocks. Its state sits under `state.sites.empire`. Drones are records, not bodies in the world.
- `src/systems/asteroidFormations.js`, export `asteroidFormations`: owns `state.formations`, the discovered rock clusters. The ambient model (`asteroidFormationModel.js`, `buildAsteroidFormations`) is never saved.
- `src/systems/fieldDepletion.js`: the depletion ledger in `state.fieldDepletion`; mining raises it, time heals it, and it gates rich seams (`claimRichSeamOpportunity`).
- `src/world/asteroidField.js`: the cell-indexed store of field rocks (`ensureAsteroidField`, `queryAsteroidField`, `promoteAsteroidFieldRock`). `src/world/resourceBodyRecords.js` keeps a worked rock's state (`asteroidHasDrillProgress`). Rock chunks come from `mining.js`, not `hullFracture.js`.
- Ceres work sites (`ceresWorkfleet.js` in `src/systems` and `src/data`) are authored set pieces; see `docs/systems/adventure-set-pieces.md`.
- UI, read and intent only: `src/ui/asteroid/asteroidScreen.js` (registered as screen id `drill`), `asteroidController.js`, `asteroidRenderer3d.js`; `src/ui/screens/drill.js` keeps the input controller and helpers. Render: `src/render/instanceLayer/instanceLayer.js` batches rock bodies into instanced draws.

### Entry and events

- Entry: `src/ui/input.js` (and `src/ui/fieldBuild/fieldBuildMode.js`) emit `drill:approachRequested`; `src/systems/tetherGameplay.js` handles it, flies the approach and emits `drill:approachCompleted`; `src/ui/uiRoot.js` then opens the `drill` screen, which sends the begin intent that reaches `drill.begin`. The page's B routing reads the mining soft-lock from the mirrored `state.player.miningTargetId` (written by `mining._setLockTargetId`), never `registry.get('mining')._lockTargetId`: there is no `mining` facade on the worker lane.
- The Site drawer's robot assignment emits the `ui:fleetOrder` intent (`order: 'assignProgram'`) through the bus, which crosses into the worker; page code reads no `automation` registry singleton.
- `drill` emits `drill:start`, `drill:end`, `drill:yield`, `drill:break`, `drill:caveIn`, `drill:gasVent`, `drill:chargePlanted`, `drill:chargeBlast`, `drill:cargoFull`, `drill:rockDepleted`, `drill:scanPulse` and `economy:chargeCredits`.
- `asteroidSites` listens to `drill:start`, `drill:break`, `drill:caveIn`, `drill:end`, `drill:gasVent`, `drill:scanPulse`, the charge events, `sector:enter`, `sector:exit`, `save:loaded`, `save:restoring`. It emits `site:created`, `site:anchored`, `site:machineInstalled`, `site:machineRemoved`, `site:producing`, `site:courierLaunched`, `site:courierDelivered`, `site:courierLost`, `site:laneSpilled`, `site:lost`, `site:linkCreated`, `site:defenseDeployed`, `site:surveyCommitted` and others, plus `drill:fill`.
- `mining` emits `mining:start`, `mining:stop`, `mining:yield`, `mining:heatChanged`, `mining:ventBonus`, `mining:seamHit`, `mining:richCoreExposed`, `mining:bulkHaulDelivered`, `asteroid:chunked`, `asteroid:destroyed`, `danger:miningNoise`, `field:richSeamWorked`. `asteroidFormations` listens to `asteroid:destroyed`, `scan:completed`, `sector:enter` and emits `formation:discovered`.

### Data tables

- `src/data/mining.js`: `ORES`, `ASTEROIDS` (six types), `BEAMS` (four tiers), `RECIPES`, `FIELDS` (per sector tier), `hasVolatilePocket`, `oreTableByWeight`, `deriveAsteroidSeams`.
- `src/data/sites.js`: `SITE_MACHINES` (15 rows, from `sm_massline_core` to `sm_harmonic_resonator`), `SITE_RECIPES` (`sr_*`), `CONTACT_YIELD`, `CONTACT_RULES`, `NEIGHBOUR_RULES`, `RAID_RULES`, `PACKED_FILL`, `SITE_BALANCE`, `SITE_SPECIALIZATIONS`.
- `rockSubstances.js` (`ROCK_SUBSTANCES`, `ROCK_LADDER_RADII`, `rockSubstanceForSlot`), `rockRegrowth.js` (`ROCK_REGROWTH`), `pilotWork.js` (prospector perks), all in `src/data`.

### Saves

`asteroidSites.serialize` writes `state.sites` and ships only anchored sites; an unanchored claim dies with its rock. `asteroidFormations.serialize` writes only discovered formations. Rock excavation rides on each rock's saved body record. `state.fieldDepletion` is saved by its own section. `drill` saves nothing and settles a cooking charge first.

## 3. Rules and numbers in force

Mining beam (`src/systems/mining.js`):
- `SEAM_YIELD_OFF` 0.35 (off-seam ore share), `SEAM_SPEED_OFF` 0.7.
- `BEAM_VENT_BAND_LO` 0.62, `BEAM_VENT_BONUS_MAX` 0.75. The peg never shuts the beam off; heat only sizes the vent bonus.
- `RICH_CORE_CHANCE` 0.15, `RICH_CORE_DURATION_S` 3.5 s.
- Bulk core: `BULK_CORE_MASS_FRAC` 0.6; `BULK_HAUL_PAY_MULT` 0.8, `BULK_HAUL_REFINERY_FEE` 0.06.
- Magnet: `MAGNET_ACCEL` 2400. Uncollected pickups expire after 90 s.

Beam tiers (`BEAMS`, dps / range): mk1 18 / 240, mk2 30 / 300, mk3 48 / 360, industrial 70 / 420.

Rock types (`ASTEROIDS`, spawn weight/tier cap): common 45/0, metallic 22/2, icy 14/1, crystalline 9/2, gas cloud 7/2, rare exotic 3/4. `FIELDS` rock counts by sector tier: 60, 90, 130, 110; respawn 90, 120, 150, 200 s.

Regrowth (`ROCK_REGROWTH`, play-time seconds): `quietS` 1200, `recoverS` 7200, `restockS` 14400, `beltFloor` 0.4. Restock happens only out of sight. Field depletion: 0.0025 per yield unit, recovery over 45 minutes, used up at 0.85.

Rover (`src/systems/drill.js`, `drillFieldModel.js`):
- Grid `COLS` 28, `ROWS` 45. Energy `DRILL_ENERGY_MAX` 100, `SCAN_RADIUS` 5, `SCAN_COOLDOWN_S` 6, `DEEP_CORE_YIELD_MULT` 4.
- Movement: `MOVE_HOLD_DELAY_S` 0.14, `MOVE_CRUISE_INTERVAL_S` 0.22, `MOVE_SPRINT_INTERVAL_S` 0.12. A tap seats exactly one cell.
- Charges: `CHARGE_FUSE_S` 1.4, `CHARGE_YIELD_FRACTION` 0.6, `CHARGE_BACKBLAST_PCT` 10. Payloads `blast`, `shape`, `vent`, `seismic` cost 180, 120, 90, 140 credits.
- Roof: `CAVE_SPAN_WARN` 5, `CAVE_SPAN_FALL` 6, `CAVE_IN_PCT` 15. Gas pockets hit the hull for 18 percent when drilled.
- Dug geometry heals in about 30 minutes (`DRILL_GEOMETRY_RECOVERY_PER_S`); depletion in about 10 minutes. A rock with a site never heals shut.

Sites (`src/data/sites.js`):
- `CONTACT_YIELD` per min: matrix 1.2, basalt 0.45, ore by tier 1.2, 0.8, 0.45, 0.18, 0.06; gas 8 MW.
- `CONTACT_RULES`: ice beside a processor cools it (1, 1.5, 2 times); copper and crystal veins conduct power; three basalt contacts seat a heavy machine.
- `SITE_BALANCE`: lane 12 units per min, lane store 80 plus 12 per cell, `podCapacity` 12, launch cooldown 20 s, pod loss 0.03 plus 0.3 times danger (cap 0.35), `podSalvageMult` 0.92, `linkRangeWu` 2600, `linkMaxPerSite` 6, `maxDefensesPerSite` 8.
- `RAID_RULES`: `lootShare` 0.2 (the builder skill halves it). Raids: `yardAlarm.js` looks every 300 s in flight for the claim in this sector worth 1,500 cr or more and gives 45 s to get within 1,200 WU of its rock. Arrive and `yardRaid.js` runs the fight; stay away and it takes the share, unless there is one turret for every two raiders. Docking, dying or leaving the sector drops the alarm.
- `SITE_THERMAL` conduction per solid contact: ore 1.5, basalt 1.2, matrix 0.7, gas 0. `SITE_STRUCTURE`: rumble 8 s, fracture 12 s.
- The first installed machine claims the rock. `sm_massline_core` is unique per rock.
- A dug-out contact pays nothing for good. `PACKED_FILL` (one `cmdty_regocrete`) is the only way to close a cell.

## 4. Decided, not yet built

- The rover session ends at 120 s or 100 fuel, moves cost 1 fuel per cell, digging costs 2, 4 and 8 by depth, with a `Surface` button, a 2.5x-laser value target (CX-128), a `Keep dirt` toggle and a vent-and-lift gas hazard (CX-128). The code has an energy and heat gauge and a cable, no timer, no fuel, no `Keep dirt`.
- Rocks split into 2 to 3 pieces at high damage, with chips, scrape decals and cracks, and a test that the pieces sum to the parent mass within 1 percent (CX-087). Rock chunking lives only in `mining.js`.
- Mass-to-look mapping as data with a monotonic test, six base meshes by four material shaders, and field generation with clusters, lanes and a density gradient (CX-087). Rocks today are seeded by `FIELDS` and `rockSubstanceForSlot` with no lane composition. Render jobs in `plans/first-hour/fh2-jobs.json`: `render-frame.bodies-rocks`, `rc.rocks-instances`, `rc.rocks-surface`, `render-frame.rock-material-triplanar`.
- Buildings drawn on the rock from kit parts, each with its own light source, interior cells as a lit mine-mouth, and a yard readable from 2,000 WU as warm lights (CX-152). Related job: `rc.asteroid-works-look` covers the board look only.
- Transport drones (a boxy hauler at 0.8 of the Kestrel's speed) and security drones (a Wasp silhouette, escort weave) as physical bodies that fly the lane, can be towed, hit or destroyed, and escort (CX-152, R4). `BELT_DRONE_TYPES` drones are records only today.
- Raids on your works as named Swarm rounds on your own ground (R9, `01_THE_GAME.md`). Today there is one round, Knock Knock.
- Heat, signature, structure, belt links (`linkRangeWu`) and `sm_mass_driver` (a link boost) exist. The one open piece of the old cluster tier is an assembly frame that builds a station in the flight world; no code has one (ASTEROID_OPS_VISION).
- In the rover: ice dug without the Industry ice skill shatters to nothing, gas vents for 3 s and pushes the rover up 2 cells, the camera leads downward when digging (CX-128).
- Rover input as menu-context actions (job `ui-screens.drill-rover-context`); mining and claims selling through the contract core (job `meta.industry-01`).

Dropped: the CX-127 view spec (48 px wells, S-hold survey, left building list; fog of war is removed; screen law is `design/ASTEROID_WORKS_DESIGN_LAW.md`), and the vision's "no cave-in" cut and "reserved empty bays".

## 5. Traps

- Machines read the 8-cell contact ring. Digging, fill, charges or cave-in that add or remove solid cells beside a machine change production. `test/asteroid-contact-ring-law.test.mjs` pins the law.
- `contactProfile` counts gas in `solid`; heat code sums materials one by one (as `rockSinkFor` does) or a gas pocket becomes a heatsink.
- Rock excavation lives on the rock's body record. If a body record is compacted, dropped or re-keyed, the bore resets. A body with `playerModified`, `tethered`, `missionOwned`, `tracked`, `displaced` or a destroyed/depleted outcome is protected from compaction (`resourceBodyHasProtectedState`).
- Determinism: ore rolls use `state.rng`; volatile pockets and rich cores hash from seed and rock id; courier losses draw from `state.sites.meta`. Never use `Math.random()` or wall time there; changing a roll order moves `npm run check:sim`.
- `asteroidSites.init` guards its bus subscriptions per bus; a listener added outside that guard doubles on re-init.
- Site code never credits money or cargo directly. Credits go through economy intents and passive income through the automation cap; cargo through `addCargo` and `removeCargo`.

## 6. Where to change X

- Beam, heat band, seams, rich cores: `mining.js`; tiers in `BEAMS`. Rock types, fields: `ASTEROIDS`, `FIELDS` in `src/data/mining.js`; substances in `rockSubstances.js`. Regrowth: `rockRegrowth.js`, `fieldDepletion.js`.
- Machines, recipes, pods, lanes, links: `src/data/sites.js` (`SITE_MACHINES`, `SITE_RECIPES`, `SITE_BALANCE`), capability in `siteProduction.js`, flow in `siteLogistics.js`.
- Heat, noise, collapse: `siteThermalModel.js`, `siteSignatureModel.js`, `siteStructuralModel.js`. Belt structures, drones, raids: `beltEmpireData.js`, `beltEmpireSystem.js`.
- Rover: `drill.js`, `drillFieldModel.js`. Works screen: `src/ui/asteroid/`.
