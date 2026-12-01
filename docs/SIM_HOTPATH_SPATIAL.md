# H4 spatial ownership and equivalence audit

## Status and measured scope

**H4 is partial.** The physics main and projectile broad phases now share one 64-WU
coordinate table and exact pose-span cache. Their accepted membership, insertion history,
and publication phases remain distinct. The other independent searches listed below have
not all moved to this storage, so this change does not claim that every body query uses one
index or that an immutable index is built once at the beginning of a tick.

[H2](SIM_HOTPATH_BEFORE.md) identifies physics as the largest Swarm20 owner by both CPU and
observed allocation. This change targets duplicate geometry/index work inside that owner.
It does not change any AI schedule, body count, range, eligibility test, exact collision
test, promotion budget, or saved field. CPU claims belong to the interleaved runs in the
before/after reports; the focused test below reports deterministic work separately.

## What is shared

[`SpatialGridStorage`](../src/core/spatialGridStorage.js) owns one `Map<x, row>` and one
`Map<z, cell>` per occupied row. A cell contains ordered bucket references for each accepted
view/layer. Empty coordinate rows and cells are pooled. Releasing a view reuses its layer
slots, including when the physics object survives a GameState/hash replacement.

[`SpatialHash`](../src/core/spatialHash.js) retains its existing query traversal, caches,
deduplication, membership records, and active-cell arrays. The main dynamic/static and
projectile dynamic/static layers are projections into the same coordinate table. There are
no second main/projectile coordinate maps. Each exact `(entity identity, x, z, radius)`
span is computed once while unchanged; both membership gates and both publications reuse
it. A newer cached span does not update an older view's accepted cells.

[`physics`](../src/core/physics.js) is the owner that publishes these two views. The second
publication is an incremental update at the existing projectile phase. Its full-domain
membership walk remains: sharing coordinate geometry cannot remove the different domain or
move the publication earlier. Main-grid readers need no query rewrite because their
existing handle now reads the shared storage.

The following observable ordering is preserved:

- Dynamic candidates precede static candidates.
- Small-footprint queries traverse x/z cells; large queries traverse active cells in their
  creation order, using the existing cost threshold.
- Buckets retain their insertion/removal history. Reinserted bodies stay at the same tail
  position the original implementation would assign.
- Query caches, coherent queries, batch sharing, duplicate-ID suppression, and their
  diagnostics retain their original behavior.
- Projectile equal-time hits retain the first candidate. No entity-ID sort is inserted
  into a path whose shipped tie rule observes a different order.

## Publication phases and the immutable-build counterexample

The canonical order is [`authoritativeSystemManifest`](../src/runtime/authoritativeSystemManifest.js).

| Phase | Membership visible to the reader | Position/geometry read | Why it cannot be replaced with the other phase |
|---|---|---|---|
| Input, perception, steering, weapons, fields, shield interception | Previously published main cells, or each owner's explicit live/snapshot domain | Main queries return live entity references; exact filters read their current positions | A tick-start rebuild would change which old cells are queried and which new bodies are visible. |
| Native physics solve | Activity-selected physical roster, compact/static admissions, native bodies | Native authority owns the solve | Its internal broad phase is separate from the JavaScript query facade; the native owner is outside this edit. |
| Main publication | Activity `physicsStatics`/`physicsDynamics`, falling back to entity-index spatial lanes | Exact current pose spans | Far inactive bodies can be absent even when they remain in the full entity index. |
| Pickup collection | Main cells, or the original small-roster nested loop | Live pickup/collector poses | A collection callback can spawn a new collider. |
| Projectile publication/sweep | Full entity-index spatial lanes plus solid dressing | Current spans after pickup callbacks, with the original compact-rock/far-actor supplement | New colliders must be visible here even when absent from the main publication. |
| Post-physics combat, tether, mining and other owners | Published main cells plus their original supplements | Live entities, packed table snapshots, or explicit owner snapshots as before | Later direct pose changes do not universally publish a grid dirty receipt. |

A concrete counterexample is included in the focused native-owner fixture: a pickup is
collected after main publication; its listener creates an asteroid and a projectile whose
segment crosses it. The main view must omit the new asteroid in that tick and the projectile
view must include it and issue the hit. A single immutable membership set cannot satisfy
both reads. The retained phase-specific views satisfy both without a second coordinate
table. This is an equivalence witness for the timing constraint, not a deliberately broken
candidate patch.

The legacy custom physics path also retains its own order: integrate, main publication,
ship/static sweep, projectile sweep, pickup collection, optional corrected-pose publication,
then pair resolution. The focused test runs that path independently.

## Consumers already using the main view

`queryNearbyEntities` uses the main view when active and retains its original fallback.
`queryPhysicalBodies` combines the main view with the packed combat table, loose-body lanes,
and compact-rock admission; its default result ordering is distance then entity ID.
`core.helpers.queryRadius` retains its exact live-center filter. None of those supplements
is silently removed by sharing storage.

| Consumer paths/functions | Phase / trigger | Eligibility and order contract | H4 action |
|---|---|---|---|
| `systems/aiPorts`: `_sensorFramesFor`, `_ephemeralSensorFramesFor`, `nearbyEntities`; `ai/fodderCohort`: `steerMembers`; `ai/pack/packBrain`: `_refreshHazards` | AI decisions/steering, before physics | Existing hash/batch candidates and each caller's exact filters, caches and ordering | Already shared main view; backend consolidated. |
| `core/physics`: `collide`, `sweepShipStatics`, `_collectPickupsSpatial` | Physics phases described above | Existing collidable/activity domain; pair order and first-hit ties preserved | Already shared main view; backend consolidated. |
| `systems/fields`: `_collectFieldCandidates`, `_applyForces`; `core/fields/thermalFields`: `applyThermalFields`; `systems/gyreSnare`: pull/snag/suck passes; `systems/planetRuntime`: `_tickShips` | Before physics, while effects are live | Field physical-body union and caller-owned field containment/ordering; thermal visibility still uses the separate witness plan | Main component consolidated; supplements retained. |
| `systems/countermeasures`: `projectilesNear`; `systems/cruise`: `_massLocked`; `systems/jumpMassLock`: `driveJumpMassLocked`; `systems/mines`: `_findStrikingMass` | Before physics | Existing query domain and exact projectile/mass/impact predicates | Already shared main view. |
| `systems/weapons`: `_tickGravityWell`, `_mortarPullTick`; `systems/bombs`: `_collect`; `systems/emergentPrimitives`: `nearbyEntities`; `systems/environmentMaterials`: `_resolve` | Live ordnance/effect ticks or detonation | Physical-body union, original distance/ID order and effect exclusions | Main component consolidated. |
| `systems/hullBurst`: `candidatesNear`, `_sweep`; `systems/impulseCharges`: `stickCandidatesNear`, `_blastVictims`; `systems/uniqueLootAbilities`: `_updateTideline` | Ability ticks/activation before physics | Original ability and body predicates; physical-body order where used | Main component consolidated. |
| `systems/environmentalMachinery`: aperture occupancy/plug clearance and kill collateral; `systems/encounterScripts`: `convoyGapBlocker` | Machinery tick or encounter event | Original obstacle/domain predicates and existing query order | Already shared main view; dressing obstacle supplement retained. |
| `systems/combat`: `beamSharedDisc`, `beamDamageCandidates`, `beamEnvironmentCandidates`, `admitBeamTarget`, `beamOpticCandidates` | Combat, after physics | Shared disc plus table/environment union; existing beam acceptance and ordering | Main component consolidated. |
| `systems/tetherGameplay`: acquisition, command candidates, snag obstacles, monofilament; `combat/tetherWebs`: `update`, `fillCrossers` | Post-physics tether ticks/commands | Existing attachable supplements and body filters; original acquisition/hit order | Main component consolidated. |
| `systems/masslineThreats`, `masslineImpacts`, `masslineSnares`, `masslineThrow` | Post-physics sweep/throw evaluation | Original sweep, crossing, aim and event ordering | Already shared main view. |
| `systems/lootShards`: radial impulses/thrown explosive fuse; `systems/volatileExposure`: `_exposurePass` | Post-physics; exposure has its own 15-tick gate | Existing live body and volatile predicates | Already shared main view. |
| `systems/mining`: pickup/mineable/repair candidates; `systems/automation`: threat, nearest asteroid and detour queries | Mining tick or worker decision | Existing table/compact/body supplements and final selection order | Main component consolidated. |
| `systems/scanner`: `_pulse`; `systems/beacons`: skirmish interest/lure; `systems/alphabet`: threat/beacon candidates | Pulse, beacon or authored encounter cadence | Existing target predicates; noncolliding scan-target supplement retained | Main component consolidated. |
| `systems/factions`: `_witnessed`; `systems/claims`: infrastructure point/corridor clearance; `systems/freightLane`: `_contactSweep` | Faction event, placement command or freight sweep | Original helper range filter and original caller order | Already shared main view. |
| `systems/swarmCallins`: smart bomb/hostile damage/lances; `systems/swarmLegendaries`: effect application; `systems/plow`: `tickPlow` | Ability/effect tick or event | Physical-body union and original hostile/owner gates | Main component consolidated. |
| `systems/phaseBlink`: `phaseBlinkBlocked`; `systems/rookReceivingBrake`: beam clearance; `combat/attackHit`: `collectAttackCandidates`; `combat/stuntProjectileEvidence`: `sampleProjectileEvidence` | Command, beam, hit or evidence sample | Existing obstacle/attack predicates and candidate order | Already shared main view. |
| `core/spatialQuery`: nearest-entity service; `core/combatTable`: `queryCombatTableEntities`; `core/physicalObstacleQuery`: `queryNearbyPhysicalObstacles` | Called by the owners above | Batch nearest service, packed-position filter, or dressing union respectively | Main component consolidated; existing fallbacks remain. |

## Independent indices and per-tick body searches retained

These are explicit remaining H4 work. Reusing only the main view would change a domain,
snapshot lifetime, or order; retaining a full scan behind a renamed adapter would not remove
its work. A future exact adapter needs a separately published view and a proof of when its
source coordinates change.

| Owner / function | Eligibility / source | Phase and order | Remaining constraint |
|---|---|---|---|
| `core/physics`: `_syncProjectileBroadphase` | Full spatial index plus solid dressing | After pickup callbacks in native mode; independent historical dynamic/static order | **Moved to shared coordinate storage.** Independent accepted membership is retained intentionally. |
| `core/physics`: `_binSweepUnionRows`, `_gatherSweepAdmitIndices` | Once-per-sweep compact-rock and far-actor union lists | Projectile sweep; separate 256-WU bins, deduped indices sorted back to union-list order | Retained. Admission order affects promotion budget and same-sweep wake results. |
| `world/asteroidField`: field query functions | Compact field-resident rocks, including bodies not represented by live entities | Owner-maintained 220-WU grid; original ordered cell/row walk and live ballistic supplements | Retained. Replacing it changes compact-domain and promotion contracts unless explicitly adapted. |
| `world/farActorTable`: `queryFarActors` | Shelved actors outside the live entity domain | Owner-maintained 400-WU grid, explicit motion/rekey receipts | Retained. This storage also serves world residency and streaming. |
| `combat/lineOfSight`: `witnessOccluderPlan`, `witnessLineOfSight` | Covered collidables lane or entity map; ship/station/asteroid/planet/wreck/debris or sensor-blocking; dressing separately | Membership-keyed static 256-WU grid; mobile/large rows scanned before static cells; live pose checks | Retained. Its deliberate membership lifetime differs from physics, and mobile/articulated bodies remain live-scanned. |
| `systems/lawSecurity`: `lawWitnessOccluderPlan`, `lawWitnessSightBlocked` | Non-asteroid entity cover plus all compact field rocks; ordinary ships excluded unless sensor-blocking | Tick/membership/field-identity-keyed 256-WU plan; moving rows first, then static cells; world-space proxy snapshots | Retained. A pose-free replacement would change within-tick snapshot semantics. |
| `systems/input`: `findPadAimAssistTarget` | Entity-map values, current hostility, finite range/cone filters; no collidable-only restriction | Input before physics; original map order, including last accepted equal-angle/equal-distance tie | Retained. A previous-membership collidable view is not this live full domain. |
| `systems/flybyFocus`: `pickFlybyTarget` | Live eligible shipLike roster and cooldown predicate | Before physics; existing empty-result latch; explicit kinematic/ID ranking | Retained. Needs live full shipLike positions without weakening the original quiet-latch contract. |
| `ai/adventureSenses`: `evaluateAdventureSense` earshot | Same-team ship/drone rows from `entityList`, including the function's original absence of an alive test | AI decision; first engaged ally in original list order | Retained. Main membership would silently exclude permitted noncolliding/dead rows. |
| `ai/fireDiscipline`: `assessFriendlyFireLane` | Friendly ship/drone lane supplied by `aiFireIntent` | Firing decision; closest along-ray blocker, stable-ID tie | Retained. Live full shipLike domain and finite-ray predicate differ from main membership. |
| `ai/fireDiscipline`: optic lane/bank planning | Live collidable corpus plus shelved optic field records | Firing decision; original optic intersection/branch order | Retained. Optic material, frozen corpus, and compact-body contracts need their own view proof. |
| `systems/aiFireIntent`: `collectPdContacts`; `core/combatTable`: `queryCombatTableRadius` | Packed ship/projectile/wreck x/z snapshots; live fallback projectile and ship lanes | AI firing decision; table row order, or projectile lane then ship lane | Retained. Main live positions cannot replace deliberately packed coordinates. |
| `systems/tumbleStates` / `ai/tumbleRake`: `stepTumbleRake` | Live same-team ship/drone victims from shipLike, excluding player | Before physics; input roster order and per-victim hit cooldown | Retained. Noncolliding/live full-roster membership is allowed. |
| `systems/mines`: `_findTriggerVictim` | Live trigger types in shipLike, owner/team/grace/assist rules | Before physics; nearest center, first equal-distance candidate | Retained. Exact live range uses `Math.hypot`, including finite extreme-coordinate behavior. |
| `systems/weapons`: `_tickVectorMines` proximity | Packed combat-table ship rows, otherwise live ship roster | Before physics; original table/roster order, first qualifying trigger | Retained. Frozen positions and radius-sensitive overlap are part of the contract. |
| `systems/weapons`: `_tickDebrisOrbit` capture | Loose allowed rock/debris types in full `entityList`, with attachment/custody exclusions | Before physics; original list order fills a bounded number of slots | Retained. Order changes alter which rocks are claimed. |
| `systems/shieldPylons`: `_interceptBodies` | Live entities with pose/velocity; craft or dynamic debris, independent of main collidable eligibility | Before physics; entity-list order, then panel-pair order | Retained. Energy/pending budgets make pair ordering observable; same-tick panel geometry is live. |
| `systems/swarmBrood`: `stepPools` | Friendly live shipLike bodies, excluding player and enemy survival cohort | Brood update; roster order then pool order, existing damage cadence | Retained. Full friendly roster and compact pool domain are not the main hash. |
| `systems/swarmFortifyEffects`: hostile collection, Tesla sweep, nearest turret target | Live hostile survival-wave ships/drones | Fortify update; Tesla along-segment/ID ranking, turret distance/ID ranking | Retained. It builds its own eligible hostile cohort and also considers compact Brood targets. |
| `systems/swarmDrops`: `_tickTurrets` | Live hostile ships/drones in full entity list | Turret fire opportunity; closest target, first equal-distance row | Retained. Fire cadence and original full-domain nearest selection remain. |
| `systems/hazardTotems`: `hazardTargetCandidates` | Live hostile ships/drones, finite positions, excluding pilot/allies | Due discharge, hosted by survivalArena; ID-sorted candidates and score/distance/ID selection | Retained. This is cadenced discharge work, not an unconditional census every tick. |
| `systems/scanner`: `appendNonCollidingScanTargets`; `systems/tetherGameplay`: `appendNonCollidingAttachableCandidates` | Eligible noncolliding indexed/full-domain rows | Scan pulse or attachment acquisition; appended in original roster order | Retained supplements. Collidable-only shared cells cannot cover them. |
| `combat/physicalEffects`: loose-body, optional fauna and compact-rock supplements; `core/physicalObstacleQuery`: dressing supplement | Pickups/wrecks/payloads/mines, optional fauna, compact rocks or dressing outside main membership | Each physical/obstacle query; original union, deduplication and final ordering | Retained supplements. No unproven source-domain contraction. |
| `core/dockRange`: `resolveDockRange`; `systems/dockingCorridor`: nearest manifest station | Restricted station/gate rosters | Physics range publication / pre-physics corridor selection; original nearest tie handling | Retained restricted-body scans; not a second global all-body grid. |

Witness-plan callers include AI fire, `thermalFields`, `barkDirector`, `borrowedVoice`,
`kilnback`, `mothlight`, `lastArgument`, `contactClassifier`, `stuntEvidence`,
`stuntProjectileEvidence`, and `stuntWitnesses`. They share the witness plan with each other,
but that plan is still independent of the physics coordinate table.

## Restricted rosters, authored work and event queries

The source census also checks direct `entityList`, entity-map and indexed-roster loops
containing range/segment tests, rather than assuming every search calls a named query
helper. These additional families retain their source roster order and each owner's
current phase/cadence. They are not claimed as migrated:

| Family | Paths / functions with spatial body tests | Domain / scheduling distinction |
|---|---|---|
| Navigation and worker clearance | `anvilWork` fixed clearance/traffic yield; `ceresAnchorWinching.mastSiteClear`; `ceresNinthMouth.admissionClear`; `ceresWorkfleetRecoveryClear`; `heroManeuvers.lineOfApproachClear`; `morrow._clearAhead`; `palletJack._candidate/_blocked`; `trafficRoleOps._nearestHullAhead`; `automation.resolveDroneDetour` | Live clearance bodies or a role-specific indexed lane; some are already main-query callers, others retain direct scans. |
| Rescue, salvage and gathering | `beltEmpireSystem.findNearestHarvestRock`; `lastShift._recoveryReceiver`; `survivorPod.findRescueHullNear`; `trafficRoleOps._findNearbyRescuePod`; `surrenderRecovery.pickSquadRescuer`; `wingmen._mineTargetRock/guardThreatFor`; `lootShards._catchPodsInNets`; `massSeed.massSeedStakeTarget` | Restricted resource/rescue/ship candidates; first/nearest rules remain owner-specific. |
| Faction authored work | `faction_archive` censors/page drones/couriers; `faction_choir` relics/offerings/pilgrims; `faction_concord`; `faction_meridian`; `faction_drift`; `faction_frontier` raising/homesteads/disputes/raids; `faction_fulfillment` escort/delivery; `faction_pitborn` accretion/anchors/reserves; `faction_understory` receiver/digest/gardener work; `faction_vael` tender/anchor/debtor work; `faction_verge` checkpoint/permit/pursuit/engine/jury work | Post-physics faction owners and their authored local rosters; live geometry and effect order are preserved. |
| Authored set pieces and occupations | `borrowedSun` berth/wash work; `bracket`; `bellhop`; `choirReliefBerth`; `foundryPlateTheft`; `furnaceIntake`; `gateThreeWeir`; `holdfast`; `latchNineTender`; `morrow`; `quill`; `ravel`; `ruckus`; `ruud`; `solstice`; `tallyho`; `theBolus`; `vesper`; `towlineTable` | Scene-specific bodies/segments and owner updates; not automatically equivalent to main collider membership. |
| World and mission selection | `alienEcology` nursery/relocation/site updates; `precursorMachines`; `heistFacilities` cradle/monitors/counterweight; `npcJobsRuntime` work/hot-zone/crew response; `missionSpawningOps` escort/quiet passage; `traffic` and `trafficRoleOps`; `travelLanes._updateSlingThrows`; `bandRadio._sampleLiveLandmarkProximity`; `stationBroadcast.nearestVisibleStation` | Domain-specific live body or authored-location selections at their existing calendar/table cadence. |
| Event/placement-only spatial work | `spawnClearance`; `waveMaterialization.overlapsObstacle`; `missionShared.capitalBossPlacementClear`; `encounterDirector.computeLeePlacement`; `shieldPylons.siteBlocker/spanBlocker`; `ceresWorkfleet.validateCeresWorkfleetOperation`; `cargo.kesslerCargoRelease`; `economy` release/chute routing; `salvageActions` cooker/core/burst effects; `dyingHull._rupture`; `collisionConsequences._onImpact`; `massSignature._onScanPulse`; `rubberneckers` kill response; `scramblePlant` spill response; `shipjack` return/entry; `wreckCourt.open` | These do not independently rebuild an all-body query every fixed tick. Their source order and live event visibility still matter if migrated later. |
| Observer/selected-target calculations | `bulletTime._framingSafe`; `killReplay.nearestOther`; `combat/rockCueLine`; `combat/stuntFlightEvidence`; `combat/ploughFlight`; `combat/lineHeadBehaviors`; `systems/lineHeads`; `autoTargetMode`, homing and return-arc guidance | Selected IDs, observer witnesses or attached-body rosters; a distance to an already-selected target is not itself a neighbour search. |

The catalog includes authored content that can be inactive in all three measured scenarios.
Absence from a profile is not evidence that its query contract may be changed. Scene-specific
plant handlers likewise retain their authored event/cadence and are not included in the
claimed migration. Full H4 completion needs a dedicated publication adapter for each
remaining live/snapshot domain, followed by its own exact owned-state comparison.

## Focused proof and deterministic work

[`pro-hotpath-spatial.test.mjs`](../test/pro-hotpath-spatial.test.mjs) compares the changed
implementation with SHA-checked compressed copies of the original spatial and physics
modules from the published H2 commit. No recorded simulation golden is updated.

The isolated 3,600-tick history compares ordered radius/coherent/batch results, accepted
membership records, active-cell order, diagnostics and cache behavior on every tick. It
exercises negative coordinates, same-cell sub-quantum radius changes, cell crossings,
collides/alive changes, reordered rosters, recycled IDs, object replacement, static version
gates, full-domain dressing/far additions, differing publication times, view clears, pooled
row/cell reuse, retained query references, and repeated state/hash rehoming.

The owner fixture runs two fresh serial processes per backend for 3,600 ticks, one with the
original modules and one with the candidate. It deep-compares physics-owned entity state,
ordered events and queries, membership/diagnostic state, compact-rock state and native
quantized state. It uses actual projectile hits, pickup callbacks, field queries, solid
dressing and hash replacement. The native run asserts that pickup-created colliders are
absent from the earlier main view, present in the later projectile view, and hit that tick.

The deterministic work metric wraps `Math.floor` only during isolated grid maintenance;
query work and fixture setup are outside the bracket. Summed coordinate-cell occupancy
compares the four original layer coordinate tables against the single shared table. These
are structural work counts, not VM timing or byte-allocation estimates.

The first exact-source validation passed all three tests on tree
`3b28870fe8e4ff1efaf1627f5819fa233b01942c`: 3,600 isolated grid-history ticks, 3,600 custom
physics frames per arm, and 3,600 native physics frames per arm. Every compared frame is
deep-equal; there was no failed equivalence attempt or changed golden.

| Deterministic fixture metric | Original separate storage | Shared storage | Reduction |
|---|---:|---:|---:|
| Grid-maintenance `Math.floor` calls, 3,600 ticks | 1,577,876 | 778,404 | 50.7% |
| Sum of occupied coordinate cells over those ticks | 755,286 | 350,201 | 53.6% |

These counts describe the adversarial focused fixture, not Swarm20 CPU or allocation
percentages. H7 owns the full-scene allocation and interleaved CPU conclusions. The required
publication gates also passed: `check:sim` retained SHA-256
`1abc1d302514cd8c1df1173019efa7911a930ffeb9d47995d17f1aee6635cd2b`;
the default fight retained fingerprint `32f7f5dc`; Swarm20 retained `76464842`.
All recorded deterministic diagnostic groups matched their corresponding baseline. Those
gates used tree `f0af913dffffd9346d19274e9323f6891caecec1`, whose only change from the focused
test tree was this report.

## Packed-table follow-on cost decision

A further exact integration was considered for `queryCombatTableRadius`: publish an ordered
view from the existing combat-table packing loop, using the stored **Float64** coordinates
and original row ordinals, including duplicate entity IDs. It was deferred because an
opt-in source-load counter observed **zero calls to that query over both complete required
fight routes**, including startup and the default fight's warmup. The counter incremented
visited rows inside the actual radius loop and confirmed that the pinned module loaded.

| Whole route | Pack calls | Full rows written | Pose rows written | Radius calls / visited rows | Existing `queryCombatTableEntities` calls |
|---|---:|---:|---:|---:|---:|
| Default fight, including boot and warmup | 4,593 | 75,757 | 125,817 | 0 / 0 | 4,546 |
| Swarm20, 3,600 measured ticks plus boot | 3,693 | 62,817 | 96,595 | 0 / 0 | 4,257 |

The repeated 47a golden/reload gate also observed zero radius-query calls across 15,120
pack calls. `queryCombatTableRadius` has one production caller, point-defense contact
collection. `queryCombatTableEntities` is already a main-grid consumer and retains its
intentional small-table linear fallback. A new maintained view would remove no independent
point-defense scans from these routes while adding publication work. No follow-on index or
test was added for an unused path; this decision follows the observed readers, not file
ownership restrictions. These counters make no CPU-time or allocation claim.
