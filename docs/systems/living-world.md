# Living world

The one reference for the ships that go about their business in a sector: ambient traffic, working trades, patrols, faction presence, raiders that hunt haulers, and the population ceiling they share.

## 1. What the player meets

In Adventure, a sector is never empty on arrival. At Helios Prime, haulers, couriers, miners and patrol wasps already fly lanes between the station and the rocks. Further out, small authored crews work named pockets: surveyors stop to read, salvors cut and drag plate, tenders race to a venting hull, ore barges unload at a refinery.

Each ship carries real cargo. If the player shoots a hauler, the cargo spills as pods and the neutral ships nearby run or hold. A haul that is stolen or lost moves the market. Lawful hulls witness the shot and a response arrives. In poor-security space a raider may stalk a hauler on its own, with no player involved.

Stations run three watches a day, and traffic rushes around each change of watch. Rare staged scenes (a patrol hail, a ship in trouble) start when the player stands in the right kind of place. Unvisited places catch up on arrival.

Swarm has no ambient traffic: a survival run is a sealed box.

## 2. How it works

### Owners (one writer per piece of state)

- `src/systems/traffic.js`, export `traffic`, spawns and steers ambient hulls on `sector:enter` and owns `state.traffic`. It is assembled from op bundles (`trafficRoleOps`, `trafficJobOps`, `trafficConvoyOps`, `trafficEscortOps`, `trafficRecoveryOps`, `trafficTugOps`, `trafficCausalChainOps`, `trafficNearMissOps`, and plant ops under `src/systems/plants/`). It never touches player state; economy effects go out as events. A hull with a `data.jobId` is steered by the job runtime, and traffic skips it.
- `src/data/trafficPresentationReads.js` holds the read-only identity: `TRAFFIC_ROLES`, `MAX_PER_SECTOR`, `CORE_MIN_TRAFFIC`, `DEFAULT_TRAFFIC`, `ambientCountForSector`, `trafficRoleMixForSector`, `FLEET_BY_FACTION`.
- `src/systems/npcJobs.js` is the pure job kernel: `NPC_JOB_KIND` (miner, hauler, patrol, surveyor, salvor, tender), `NPC_JOB_PHASE`, `createJob`, `advance`, `interrupt`, `resume`, `virtualize`, `materialize`, `serializeJob`, `restoreJob`. Each kind has its own phase graph. It touches no entities.
- `src/systems/npcJobsRuntime.js`, export `npcJobsRuntime`, is the sole writer of `state.npcJobs`. It drives the kernel into live hulls and writes the same `data.intent` traffic writes. It sits after `sectorSim` and before `traffic` in the system order (`src/sim/schedule.js`), and ticks the staged-scene scan (`tickLivedVignettes`).
- `src/data/sectorActivityPockets.js` is the authored cast: per-sector pockets with actor slots, routes and service slots (`CERES_` to `SKER_ACTIVITY_POCKETS`, `activityPocketsForSector`).
- `src/world/farActorTable.js` keeps out-of-range ships as bounded rows (`insertFarActor`, `promoteFarActor`, `tickFarActors`, `catchUpFarRecord`, `enforceFarRowBudget`). `src/world/worldCatchup.js` advances them along itineraries and never resolves a fight. `src/world/activityClassification.js` (`SIM_TIER`, `PIN_REASON`) and `activityRuntime.js` decide which ships get full simulation.
- `src/systems/spawnBudget.js`, export `spawnBudget`, owns `state.spawnBudget`: the one ledger of live ship slots. It only counts. Callers use `ctx.helpers.spawnBudget` (`request`, `bindEntity`, `releaseEntity`, `release`, `available`, `consumeMint`).
- `src/systems/factionPresence.js`, export `factionPresence`, owns `state.factionPresence`: keepers at berths, fixed routes and conflict garrisons, planned by `src/data/factionPresence.js` (`planFactionPresence`, `planBerthKeepers`, `planConflictPresence`).
- `src/systems/sectorSim.js` exposes its read-only field report through `getReport()`; diagnostics reach probes over the `simDiagnostics` worker RPC (host flag `simDiagnostics`), not a page global.
- `src/systems/regionalEcology.js`, export `regionalEcology`, scales density, role mix and effective security per sector, driven by `aftermath:*` events.
- `src/ai/ambientPredation.js` (`AMBIENT_PREDATION`) binds an idle raider to a manifested hauler. `encounterDirector` runs it inside its 1 Hz tick, and the raid goes through `src/ai/engagementAuthority.js`, the one fire gate.
- `src/systems/livedWorldDirector.js` (`pickLivedVignette`, `tickLivedVignettes`) asks `encounterDirector.requestAuthoredEncounter` for one staged scene when the player stands in a matching zone (`src/data/livedSectorOverlays.js`). Scenes live in `src/data/encounters/`.
- `src/data/worldCalendar.js` is the one world calendar (`CAL_DAY_S`, `STATION_SHIFTS`, `stationShiftAt`, `rushHourAt`, `FESTIVALS`).
- Law: `src/systems/lawSecurity.js` and `src/law/authorityResponse.js` decide witnesses and responders; ambient lawful hulls carry `ai.lawful`.

### Events

- Traffic listens to: `sector:enter`, `sector:exit`, `entity:killed`, `entity:destroyed`, `world:farActorShelved|Restored`, `npcjobs:*` phase intents, `combat:damage`, `combat:fire`, `law:incidentOpened`, `freight:cargoSpilled`, `pickup:collected`, `contactHail:response`, `field:richSeamOpened`, `claim:*`, `industry:haulRequested`, `save:loaded`, `save:restoring`.
- Traffic emits `traffic:*` receipts (`vesselRelinquished`, `spillNoticed`, `oreCollected`, `freightTallied`, `haulerRegroup`, `passengerLinerReceipt`, `passengerLinerSuspended`, `jobActionReceipt`, `ceresCausalChain` named in `src/contracts/trafficEvents.js`) plus `freight:loss`, `distress:call`, `economy:applyTradePressure`, `comms:message`, `news:publish`. The job runtime emits `npcjobs:distress`, `threatened`, `closeCall`, `crewResponse`, `lotPosted`, `lotClaimed`, `yardDispatch`.
- `spawnBudget` resets on hard `sector:exit` (a continuous hand-off keeps slots) and on `save:restoring`, and frees a slot on `entity:destroyed`.

### Data it reads

`src/data/sectors.js` (`trafficPerMin`, `security`, `industries`), `src/data/occupationalTrafficCraft.js`, `src/data/laneContacts.js` (named contacts, priority courier, passenger liner), `src/data/sectorZones.js`, and commodities through `src/economy/freightCausality.js` (cargo manifests).

### Saves

- `traffic.serialize()` and `deserialize()` (in `trafficCausalChainOps.js`) save the bounded work ledgers, captain roster and incident records. Live hulls are not saved as such.
- `npcJobsRuntime.serialize()` saves each non-transient job through `serializeJob`. Entity ids are not saved; jobs relink to rematerialized hulls by `worldRecordId`.
- The far table is saved under `state.world.farActors` (`serializeFarActorTable`, `restoreFarActorTable`); `state.spawnBudget` reservations are transient.
- Traffic and the job runtime set `saveSnapshotOwned`: the save layer does not clone their payloads.

## 3. Rules and numbers in force

- Ambient count per sector: `round(trafficPerMin / 3)`, capped at `MAX_PER_SECTOR` = 8; no `trafficPerMin` gives `DEFAULT_TRAFFIC` = 3; security 0.85 or more lifts a non-zero count to at least `CORE_MIN_TRAFFIC` = 4. Then it is scaled by the regional density multiplier and the sector-sim density field (clamped 0.35 to 2.75), each re-capped at 8. `trafficPerMin: 0` is authored silence. A sealed run (`isRunSealed`) gets 0.
- Role weights (`TRAFFIC_ROLES.weight`): hauler 30, courier 18, miner 16, patrol 14, surveyor 9, escort 8, smuggler 6, tender 6, pirate 5, prospector 5; the rest 4 or less. `trafficRoleMixForSector` zeroes salvor, tug, arclight, tanker and customs (they are dispatched against real demand, not rolled). Mining or refinery sectors multiply miner and ore carrier by 2.5; a sector with authored rock and no flag gets miner x1.7. Security 0.6 or more multiplies patrol by 2.5 and zeroes pirates. Security 0.9 or more also zeroes smugglers. Security 0.35 or less, or tier 3+, multiplies pirates by 4. Express liners need the `hitchhiking` flag.
- Spawn budget: `DEFAULT_MAX` = 24, `HARD_MAX` = 40, per-step mint cap `STEP_MINT_CAP` = 16 (hard 64); eight of the 24 are meant for ambient ships. No ambient hull seats within `TRAFFIC_PLAYER_CLEAR_WU` = 400 of the player.
- Civilians hear gunfire within 300 wu (`CIVILIAN_VIOLENCE_RADIUS_WU`) for `CIVILIAN_ALARM_TTL_S` = 5 s. Flee roles: hauler, courier, ore carrier, shuttle, tug, miner, prospector, tourist, rescue. Hold roles: surveyor, tender, salvor.
- Job planning speeds (wu/s): miner 60, hauler 45, patrol 80, surveyor 34, salvor 40, tender 66. Work stop (s): miner 30, surveyor 22, salvor 40, tender 45. Patrol dwell at a waypoint 12 s.
- Authored crew capacity: Ceres 9, Helios 4, Pallas 10, Vesta 8, Tethys 12, Sedna 4, Sker 4.
- Far table: `FAR_ROW_BUDGET` = 128 rows, `FAR_ACTOR_CELL` = 400, `FAR_ROW_ORPHAN_GRACE_S` = 180.
- Law response (`authorityResponsePolicy`): responder cap 3 at security 0.85+, 2 at 0.5+, else 1; dispatch delay `1.25 + (1 - security) * 5` s rounded to a quarter; reserves allowed at 0.55+.
- Ambient raids (`AMBIENT_PREDATION`): one per sector, effective security 0.55 or lower, pairing radius 1500 wu, suppressed by any lawful hull or station within 2800 wu of the victim, telegraph 3 s plus up to 1.5 s, deadline 90 s, raider cooldown 120 s, victim cooldown 90 s. Victims: hauler, shuttle, tanker, arclight.
- Calendar: `CAL_DAY_S` = 600, three watches, each station offset by a hash of its id; rush windows `RUSH_BEFORE_S` = 45 and `RUSH_AFTER_S` = 75 around each change.
- Staged scenes: scan every 6 s (`SCAN_S`), gap 90 s after a start (`GAP_S`), 15 s after a refusal (`AMBIENT_GAP_S`). Only scenes marked `livedRotation` start uninvited; a scene that has started leaves the pool for good, even if it aborted. Ambient-flagged scenes repeat after a 1200 s per-scene cooldown. Nothing starts while docked, in the opening settle, in a racing corridor, in a survival run, or while a fight is live.
- Claim convoys: at most 4 hulls live (`CLAIM_CONVOY_MAX_LIVE`).
- Depot supply haulers and claim convoys (`_maintainClaimDepotTraffic`, `_maintainClaimConvoys`) are maintained on traffic's declared 60-tick `maintenance` scan in `src/sim/schedule.js` (phase 2, the traffic near-clock tick): once per second, never a private timer.

## 4. Decided, not yet built

- A district is a composition over existing owners (pockets, jobs, faction presence, law), never a second entity store or an "area director"; eight authored districts were specified in the living-world program (03-SYSTEMS-AND-CONTRACTS, in git history). None exists in code beyond the pockets above.
- A standing garrison is a finite roster with named reserve, launching from real berths through `spawnBudget`, ending a chase under stated rules, and refilled only by a visible reinforcement transport; a base never raises the cap or keeps a private pool. Niner Bastion and the COUNTERSIGN tender are not in code. (03)
- Every worker job completes on a physical receipt (right actor, target, relationship, owner-side transaction), not on its phase timer; cargo is conserved across source, transit, receiver and spill. The kernel still ends phases on time. (03, WF-01)
- The spawn ledger gains classes and rings, with one ceiling shared with Swarm (job `content.dir-ledger-classes`). Gate control, station side events and ambient predation stop spawning on their own clocks and become candidate suppliers to `encounterDirector`, one place director per door (job `content.dir-harbour-provider`). Unseen factions and places cost nothing until visited (job `F-FACTIONS-DORMANCY`). The opening grace extends to hostile spawns and law dispatches during the first lesson (job `content.dir-grace`). (03)
- Named residents have a findable berth, a want, a one-line voice and a memory; each dock has a Berth Board where the player's name climbs from stranger to a town nickname; contacts are hailable from flight. Memory shows as changed life (a rescued worker back, a service closed until restitution), not a "friendly" label. The code has only bark text for this today. (EC-G01)
- One shared "Mark": a town keeps a permanent visible change (lit lamp, painted arrow, counted window) through save and Continue, projected from one causal chain, with stages that change what the player can do and recovery as play. Helios lamp and Ashfall window count first. (EC-G06)
- New occupations come as a package: one full job choreography, three situational states, one link to another occupation, one player opportunity, a visible work signal. Roles differ in silhouette, route and work signal, not just hull. (WF-01, WF-16)

R11 in `design/overhaul/00_RULINGS.md` (a calm world: pilots manage speed near rocks and each other, spawns clear of bodies, and a contact neither player nor hazard moved cannot kill) governs everything here.

## 5. Traps

- Two writers of one hull's intent. A hull with `data.jobId` belongs to `npcJobsRuntime`; a system steering a traffic hull has to check for `jobId` or ships jitter between two plans.
- Entity ids recycle. Match a hull by `worldRecordId` or generation (`occupantGenerationOf`), not numeric id, or a stale destroy receipt frees the wrong ship's budget slot or job.
- A neutral hull called "pirate" is not a crime. Raiders that matter are real team-1 hulls going through `engagementAuthority` and `lawSecurity`.
- Ambient counts are re-capped at 8 after every multiplier, so `trafficPerMin` alone will not crowd a sector.
- Offscreen catch-up moves ships along itineraries only: it never decides a fight, consumes a unique target or finishes a delivery.
- A far row that anchors nothing for `FAR_ROW_ORPHAN_GRACE_S` is dropped; a row carrying a live `jobId` or `worldRecordId` is kept. A new durable record without one of those ids is lost on eviction.
- Sector-enter spawning can be deferred (`deferSectorEnterMaterialization`, `src/core/sectorEnterDefer.js`) and a stale replayed enter is ignored by `enterEpoch`; a second listener minting its own roster breaks this.
- Traffic and jobs use `state.rng`, `hash32`, `state.simTime` and `state.tick`; a `Math.random` or wall-clock read moves the `check:sim` golden.

## 6. Where to change X

- Ship counts, kinds, new roles: `src/data/trafficPresentationReads.js`, `trafficPerMin` in `src/data/sectors.js`, `src/data/occupationalTrafficCraft.js`, `src/systems/trafficRoleOps.js`.
- A working trade or phase order: `src/systems/npcJobs.js`, `src/systems/npcJobsRuntime.js`, work cue in `src/render/npcJobSignatureVfx.js`.
- Authored crews: `src/data/sectorActivityPockets.js`. Ship ceiling: `src/systems/spawnBudget.js`. Faction keepers: `src/data/factionPresence.js`.
- Civilian reaction: `CIVILIAN_*`, `_onCombatFire`, `_onNpcJobDistress` in `src/systems/traffic.js`. Raids: `src/ai/ambientPredation.js`. Shifts: `src/data/worldCalendar.js`. Staged scenes: `src/systems/livedWorldDirector.js`.
