# Salvage

Wrecks, the beam that strips them, the bay that holds the take, the scavengers that race you for it, the law that watches military hulks, and the court cases off a dead communicator.

## 1. What the player meets

Every ship that dies leaves a hulk: a solid, towable wreck body with a small pool of scrap, electronics or its own cargo. Hold the mining beam on it and the pool drains into pickups over about eight seconds. In Swarm and in the Crucible the hulk is the grabbable remains of the ship you just killed. Kill loot goes into a separate salvage bay, not the trade hold, and the bay is cashed in at the scrap rate when you dock.

In Adventure, derelict-field zones scatter up to two salvage points each. Some are plain debris. Some hold a sealed "sorting pocket": a heavy core under a breakable clamp, ringed by light debris, with a cradle a tow away. Some are a dead communicator whose black-box log offers a mission. A communicator tied to a recorded loss opens a Wreck Court case: a physical investigation that ends in a ruling, not a fight.

A fresh wreck draws a scavenger within about fifty seconds, which strips the pool into its own hold and leaves. Press its hull and it drops half its cut. Military hulks are restricted: stripping one pays classified salvage, which scanners fine until the Quiet launders it at a black-market dock.

## 2. How it works

**Owners and the state each writes**

| Module | Owns |
|---|---|
| `src/systems/aftermathWrecks.js` (`aftermathWrecks`, `ensureAftermathState`, `aftermathForSector`) | `state.aftermathWrecks`: per-sector wreck markers (`bySector`), causes, and scavenger ecology. Records live kills as durable markers and respawns them as wreck entities on sector entry. |
| `src/systems/salvage.js` (`salvage`) | `state.salvage`: derelict salvage points, sort pockets (transient, rebuilt with the sector) and the durable source ledger (`sources`). Also exposes `helpers.salvage` (`source`, `entityForPoint`, `claimSource`, `releaseSourceClaim`, `takeSource`, `drainSource`). |
| `src/systems/mining.js` (`_drainWreck`, `_crackDebrisCache`) | The beam drain of a wreck's `data.salvagePool`. It never writes the source ledger directly; it goes through `helpers.salvage.drainSource`. |
| `src/systems/cargo.js` (`addSalvage`, `cashInSalvage`, `salvageBayCap`, `SALVAGE_BAY`) | `state.player.salvageBay`. |
| `src/systems/lootShards.js` (`lootShards`, `lootShardItemsFor`, `spawnJettisonedCargoPod`, `salvagePoolFromManifest`) | Jettisoned and spilled cargo pods and kill-loot shards. |
| `src/systems/wreckCourt.js` (`createWreckCourtSystem`, `openCourt`, `act`, `buildAdventureOffer`, `serializeCourt`, `restoreCourt`) | `state.wreckCourt` and `state.wreckCourtPublic`. |
| `src/systems/uniqueWrecks.js` (`uniqueWrecks`) | `state.player.uniqueWrecks`: authored rumor, bearing, scan and recovery wrecks. |
| `src/systems/lossInvestigation.js` | Stamps `wreckCourtCaseId` and `wreckCourtSeed` on a promoted loss's salvage point. |

**Data tables**

- `src/data/salvageActions.js`: `SALVAGE_ACTIONS` (`cut_panel`, `pull_module`, `decode_blackbox`, `vent_reactor`), `actionForWreck`, `poolForAction`.
- `src/data/wreckClasses.js`: `WRECK_CLASSES`, `pickWreckClass`, `WRECK_COLLIDER_PROPORTIONS`.
- `src/data/salvageLegality.js`: `restrictedSalvageForWreck`, `salvagePoolForWreck`, `launderCutFrac`, `applyLaunderStamp`.
- `src/data/wreckMissions.js` (`pickWreckMission`, `wreckMissionById`): the communicator mission templates.
- `src/data/sectorZones.js`: `derelict_field` zones, `VESTA_DERELICT_SALVAGE_SOURCE`.
- `src/data/uniqueWrecks.js`: authored wrecks.
- `src/data/wreckCourt/` (`index.js`, `cases.js`, `physics.js`, `support.js`, `reconstruct.js`, `caseForLoss.js`, `places.js`, `variants.js`): 12 cases, entry case `wc_desperate_rescue`, `WRECK_COURT_SCHEMA_VERSION`.

**Flow**

1. `entity:killed` -> `aftermathWrecks` records a marker (pool from `initialPoolForMarker`) -> on entry or at once it spawns a wreck with a capsule collider (`WRECK_COLLIDER_PROPORTIONS`) and `salvageTimeLeft`.
2. `sector:enter` -> `salvage._planForSector` scatters points for each `derelict_field` zone, seeded by `hash32(seed, sectorId, zoneId, ...)`. It never uses `state.rng`.
3. The beam calls `mining._drainWreck`, which spawns pickups, emits `mining:yield`, and at an empty pool emits `salvage:completed`. `aftermathWrecks` listens to `salvage:completed` and retires the marker.
4. Kill pickups go through `addSalvage`; docking cashes the bay in.
5. A communicator is revealed by proximity or `scan:completed`. `salvage._offerFromPoint` logs the black-box line and emits `mission:offered`. If the point carries `wreckCourtCaseId`, `_buildOffer` returns the court offer (`buildAdventureOffer`) with zero reward instead of a template mission.
6. `mission:accepted` with `params.wreckCourtCaseId` makes `wreckCourt` open a live session of real physics bodies. The player scans, tows and files. An accepted ruling emits `economy:grantCredits` (only when the payee is the player), `wreckCourt:worldFact`, `wreckCourt:lawFact`, `wreckCourt:ruled` and `mission:venueProof`.

**Events**

- `salvage` emits: `salvage:placed`, `salvage:communicatorFound`, `salvage:sortSeparated`, `salvage:sortImpact`, `salvage:sortDelivered`, `salvage:sortLost`, `wreckField:source`, `mission:offered`, `comms:log`, `toast`, `audio:cue`. It listens to: `sector:enter`, `aftermathWreck:recorded`, `aftermathWreck:spawned`, `scan:completed`, `save:restoring`, `salvage:reactorTowedClear`, `salvage:fieldVulture`.
- `aftermathWrecks` emits: `aftermathWreck:recorded`, `:spawned`, `:retired`, `:completed`, `wreckEcology:seeded`, `:spawned`, `:scavenged`, `:departed`, `:rivalPressured`, `:decayed`, `aftermathWreck:siteUnavailable`, `aftermath:causeRecorded`, `:remedied`, `:causeExhausted`, `:custodyFreight`, `:custodySurvivor`.
- `mining` emits: `salvage:completed`, `salvage:cutComplete`, `salvage:claimJumped`, `mining:yield`.
- `cargo` emits: `salvage:changed`, `salvage:bayCashedIn`.

**Save**

- `salvage.serialize` writes only `{ schema: 'spaceface.salvageSourceLedger.v1', sources }`. Points and pockets are rebuilt on load.
- `aftermathWrecks` keeps `state.aftermathWrecks` at `schemaVersion` 3 (`STATE_VERSION`).
- `wreckCourt.serialize` writes `{ schema: 2, failures, court }`. Restore keeps the notebook and the stamped body identities and does not replay interventions.
- The salvage bay lives at `state.player.salvageBay`, created on the first pickup.

## 3. Rules and numbers in force

**Salvage points (`salvage.js`)**

- `MAX_SALVAGE_PER_ZONE` 2. `COMMUNICATOR_CHANCE` 0.6. `COMMUNICATOR_FIND_RADIUS` 140 wu.
- `WRECK_RADIUS` 9. `WRECK_MASS` 1800. `WRECK_SALVAGE_TIME` 8 s.
- `DEBRIS_POOLS` has four rolls, for example `{ cmdty_scrap_metal: 4 }` and `{ cmdty_salvage_electronics: 2 }`.
- `MAX_DURABLE_SOURCES` 16.

**Sorting pocket (`salvage.js`)**

- `SORT_POCKET_ODDS` 0.35 per debris wreck.
- Core: `SORT_CORE_MASS` 620, `SORT_CORE_HULL` 60.
- Ring: `SORT_DEBRIS_COUNT` 7, each `SORT_DEBRIS_MASS` 45, at `SORT_RING_INNER` 60 to `SORT_RING_OUTER` 110 wu.
- Safe pull lanes: `SORT_GAP_HALF_RAD` 0.55.
- Cradle: `SORT_CRADLE_DISTANCE` 320 wu, deliver at under `SORT_DELIVER_MAX_SPEED` 25 wu/s.
- Each debris hit costs `SORT_IMPACT_DAMAGE` 0.15 integrity. The pay is `floor(qty x integrity)`. The clamp is `attachment_salvage_clamp`.

**Beam drain (`mining.js`)**

- `SALVAGE_TIME_DEFAULT` 6 s when the wreck sets none. The drain rate scales with beam dps over an 18 dps baseline, and the rest flushes when time runs out.

**Actions (`SALVAGE_ACTIONS`)**

- `cut_panel` pays 4 scrap.
- `pull_module` pays 2 electronics.
- `decode_blackbox` pays 1 electronics and 1 scrap.
- `vent_reactor` pays 1 fuel cell and 1 electronics. It has an 8 s timer (`timerS`) and 18 `burstDamage`, and is countered by venting or towing clear.

**Wreck classes (`wreckClasses.js`)**

- `pickWreckClass` weights: fresh 0.40, battlefield 0.30, military 0.15, ancient 0.15, keyed by loss id plus sector id.
- A wreck with no recorded loss stays `debris`.
- `military` is the only restricted class. Authored classes `consigned_hulk`, `archive_folio` and `filed_copy` are never rolled.

**Legality (`salvageLegality.js`)**

- A restricted wreck swaps its electronics for `cmdty_classified_salvage`, with a +1 floor.
- Launder cut: `LAUNDER_CUT_BASE_FRAC` 0.35, falling to `LAUNDER_CUT_MIN_FRAC` 0.10 at reputation 1000.
- The dock range is `LAUNDER_DOCK_RANGE` 200. Only black-market stations launder.

**Aftermath and ecology (`aftermathWrecks.js`)**

- `MAX_PER_SECTOR` 8 markers. `MAX_SPAWNED_PER_SECTOR` 6 live. `ARENA_WRECK_CAP` 8 (arena field ids start `arena:`).
- Over the cap, the wreck FARTHEST from the player retires. Marker trimming evicts the oldest.
- `DEFAULT_POOL` is 3 scrap and 1 electronics. A military marker is 2 scrap and 2 electronics. A drone is 2 scrap and 1 iron. Manifest residue adds +1 scrap.
- `WRECK_ECOLOGY_DAY_S` 600. `WRECK_ECOLOGY_BUDGET` 2. `WRECK_ECOLOGY_DECAY_S` 2400. `WRECK_FRESH_SCAV_RESPONSE_S` 50.
- Scavengers fly `ship_wasp` or `ship_corsair`: `SCAV_WORK_RANGE_WU` 70, `SCAV_WORK_INTERVAL_S` 4, `SCAV_TAKE_PER_WORK` 1, `SCAV_HOLD_CAP` 6.
- A rival pressed below `SCAV_PRESSURE_HULL_FRAC` 0.6 jettisons `SCAV_PRESSURE_DROP_FRAC` 0.5 of its cut.
- Arena kills also leave a companion shard with a 1-scrap pool (`ARENA_SHARD_SALVAGE_POOL`).

**Bay (`cargo.js`)**

- `SALVAGE_BAY`: `capMult` 5 times the hold, `capFloor` 600, `saleRate` 0.6. A full bay refuses the pickup, and mining pays the remainder as credits.
- `salvageScrapValue` pays 0 for non-legal goods.

**Loot bodies (`lootShards.js`)**

- `MAX_JETTISONED_CARGO_PODS` 48. `LOOT_MAGNET_ACCEL` 26. `EXPLOSIVE_BLAST_RADIUS` 80.

**Wreck Court**

- `buildAdventureOffer` makes offers with `reward_cr` 0, `scanTargets` 4 and `settlesExternally`. The salvage host (`_buildOffer`) sets `duration_s` 2400.
- The ruling is the payout, as a settlement range per case (`settlementRangeForCase`). A supported claim closes only when no measurement contradicts it.
- Rumors, mayday loops and paint are flavor; the support checker never reads them.
- Tamper paths are not undone. A spectro burn on a volatile pod cooks it. Towing a body before its velocity is sampled spoils the reading. A rock towed into a hidden hull crushes it.
- Each case publishes three claims: the careful reading, the plausible misreading, and "older than the lane".
- The incident integrator steps the shared sim step (`SIM_DT`, 1/60 s) on the XZ plane. Live court bodies are Rapier.
- Verbs: `scan` (visual, spectro, structure, trajectory, mass, thermal, magazine, signal, fuel), `position`, `grapple`, `release`, `tow` / `moveObstruction`, `compare`, `bringPod`, `reconstruct`, `file`. `reconstructAll` fits only readings already taken.

## 4. Decided, not yet built

- Crack a towed wreck by shoving it into rock hard enough, so it breaks into 3-6 loot bodies (parts, cargo, a gun chance), each towable (CX-049). Today the beam drain is how a wreck gives up its pool.
- Tow a wreck into a station salvage yard to crack it (CX-049). No such service exists.
- Pirate salvage: tow a disabled hauler whole to a fence station for its cargo's value, with Concord standing dropping if seen (CX-049). No fence exists.
- Parts sell, new guns go to the catalogue, and cargo follows market events (CX-049). Today only the bay cash-in at 0.6 and commodity pricing exist.
- Retire unseen wrecks after 10 minutes, oldest first (CX-049). Today the cap retires the farthest wreck.
- Promote the Wreck Court meshes from code-native silhouettes to Forge GLBs and parts manifest entries (ADAPTER). The court draws through `src/render/wreckCourt/present.js`.

Not planned: loot-rarity colour tiers (CX-049 refuses them). Nothing in the code tiers loot by colour.

## 5. Traps

- A wreck is solid because its spawn site stamps a capsule `physicsBody`, not because of a collision mask. A new wreck spawn site must stamp it (`WRECK_COLLIDER_PROPORTIONS`) or it falls back to a ball collider.
- `_drainWreck` mutates the live `data.salvagePool`. Hand each spawn its own copy, never a frozen shared pool.
- A source-backed wreck (`data.salvageSourceKey`) is a mirror of the `state.salvage.sources` ledger. Draining the entity pool directly mints value; go through `helpers.salvage.drainSource`.
- Restricted pools must be remapped once. `salvagePoolForWreck` is idempotent only because of the `cmdty_classified_salvage` check, so do not add a second floor.
- Salvage points are never saved. To survive Continue, key one with a source descriptor; `deserialize` drops anything else.
- `sector:enter` payloads carry an `enterEpoch`. Replanning on a stale one filters `state.salvage.points` to a dead sector. Keep the epoch guard.
- A marker-bound wreck is persisted by `state.aftermathWrecks`. Capturing it again in `farActorTable.js` double-books it.
- Court offers are re-pointed at the loss's own case in `lossInvestigation._stampOffer`. Mission code that spawns targets must skip `params.wreckCourtCaseId`, as `missionObjectiveOps.js` and `missionSpawningOps.js` do.
- `wreckCourt` credits only fire once per `receipt`. A second path that also pays settlement double-pays, because `settlesExternally` is what keeps the mission reward at 0.

## 6. Where to change X

- Wreck yield: `initialPoolForMarker` (`aftermathWrecks.js`), `DEBRIS_POOLS` (`salvage.js`).
- Drain time: `_drainWreck` and `SALVAGE_TIME_DEFAULT` in `src/systems/mining.js`. The wreck's own time is `WRECK_SALVAGE_TIME`.
- Verb on a wreck: `actionForWreck` in `src/data/salvageActions.js`.
- Restricted salvage and laundering: `src/data/salvageLegality.js`. Class odds: `src/data/wreckClasses.js`.
- Bay size, scrap rate: `SALVAGE_BAY`, `cashInSalvage` in `src/systems/cargo.js`.
- Scavengers and wreck caps: `SCAV_*`, `MAX_*`, `WRECK_ECOLOGY_*` in `src/systems/aftermathWrecks.js`.
- Sorting pocket: the `SORT_*` constants and `_makeSortPocket` in `src/systems/salvage.js`.
- A new court case: `src/data/wreckCourt/cases.js`, then `LOSS_SHAPE_CASES` in `caseForLoss.js`.
- Court rulings and payouts: `act` in `src/systems/wreckCourt.js`.
