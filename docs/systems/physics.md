# Physics

The one reference for how bodies move, collide and fail in SpaceFace. Read it before changing
contacts, body shapes, collision damage or the physics step.

## 1. What the player meets

Ships, rocks, wrecks, pickups and debris are real rigid bodies. A rock that meets a hull at speed
hurts it, whoever caused the speed. Gentle scrapes and drifting touches stay soft: damage begins only
above a closing speed of a few world units per second, and a light hull hit hard enough tumbles.
A hull that has lost its helm flies as a projectile and hurts what it hits. Slams throw hull
chips and can tear off plating.

The world stays calm without faking the physics. Loose rocks rest until something disturbs them.
A contact between two bodies that neither the player nor a hazard has moved recently cannot kill
and takes only a small share of hull. The player's own throws, rams, tows and gun knocks always
count in full and pay kill credit. The same bodies and the same law run in Swarm and Adventure.

If the physics engine fails to build one body, the world keeps running. The body is retried a few
times, then removed. If the failed body is the player's ship, the player loses the ship through the
normal ship-lost path (a wreck and an after-action receipt), never a frozen world.

## 2. How it works

**Engine.** Rapier (a WebAssembly solver) is the live physics authority, and the only body
path there is: every interacting body — ships, rocks, wrecks, pickups and debris, near or far,
awake or asleep — is a Rapier body. The `physicsBackend` setting is `'rapier-dynamic'`
(`src/core/defaultSettings.js`); restored settings are normalized back to it on load
(`sanitizeRestoredSettings` in `src/save/saveSystem.js`), and the Settings screen's Gameplay
tab forces it too, so the ordinary route cannot select another backend. The old
free-flight integrator (`src/core/crowdCore/coreFreeFlight.js`, behind `SF_PHYS_CORE`), custom
circle solver and optional Rapier observer world are deleted. `SF_PHYS_CHAOS` remains a
development yardstick, not a second ordinary body solver. Projectiles are the
one exception to "everything is a Rapier body": they fly in `src/core/projectileFlight.js`
and hit through `sweepProjectiles` (below).

**Compiled physics.** At title startup the page fetches the Rapier and battle Wasm files
while the worker graph loads. `src/core/physicsModules.js` pins their SHA-256 digests and
keeps one compile promise per asset URL and digest. Retail copies both files to the
release root and checks them before promotion. Node reads the same bytes locally.
Run `node scripts/engine/build-rapier-bulk.mjs --extract` to reproduce the Rapier glue
and binary from the pinned npm package. Update the crowd digest when rebuilding that core.

**Measured geometry.** At title startup the page downloads the full `modelTruthCensus.json`
once and verifies its SHA-256 before publishing a single `SharedArrayBuffer`. The page and
each new simulation worker decode the bytes into private rows and indexes. The loader is
the sole writer and only writes before publication. Title init and Retry send the same
buffer by structured clone. Each worker checks the digest against its own release before
initializing physics and returns it in `ready`. The channel rejects a missing or mismatched
acknowledgement. Node tools still load the JSON directly.

When regenerating the census, update `CENSUS_SHA256` in `src/data/modelTruth.js` with the
SHA-256 of the LF file. Run `node --test test/model-truth-census-bytes.test.mjs` to check
the pin and compare measured geometry across successive workers.

**Worker lifetime.** The channel checks the worker's physics build before sending both
compiled modules in the init message by structured clone. Only code crosses the boundary.
Each worker instantiates Rapier under the CSP bridge and loads its private crowd instance before it
creates game state. One transform table owns those columns until shutdown. Clearing a
roster retires its vectors before reusing slots. The page mirror uses ordinary arrays.
Rapier worlds, body records, query epochs and bolt columns stay in their worker, even
when two workers use the same entity IDs. Only the attempt ID and channel incarnation
identify a native completion on the wire. The channel drops stale receipts. Orderly
shutdown retires pending initialization and frees the world and event queue once.
Cancellation or a crash discards the worker.

**Modules and owners**
- `src/core/physics.js`: the `physics` system. It syncs entities to native bodies each tick, steps
  the world, sweeps projectiles (`sweepProjectiles`, a JS swept-segment test; projectiles fly in
  `src/core/projectileFlight.js` and are not Rapier bodies), and publishes impact receipts as
  `physics:impact` events. Collision materials per class are in
  its `COLLISION_MATERIALS` table.
- `src/core/sg02DynamicBodyOwner.js`: the one owner of native bodies, colliders, joints and
  attachments. It builds a body from an entity's `physicsBody` spec, rebuilds failed bodies, and
  holds the failure ladder (`takeExhaustedNativeBodyRebuilds`).
- `src/core/physics/bodySave.js` reads schema 5 body and attachment records, accepts legacy
  schemas 3 and 4, and stages the replacement world. Immediate and paced loads share the
  same restore and publication steps. Closing a paced load frees its uncommitted world.
- `src/core/physics/bodyPlugins.js` registers Orchard, Ceres and Latch-9 in that order on
  each owner. Orchard guards native construction, pod transfers and recovery. Ceres syncs
  articulated colliders and steps its registered rigs, including the fixed cradle, before
  the dynamic roster. Latch-9 advances paddles in that roster after the yaw read opens.
  Hooks receive the active owner or its isolated staging view, so a reload can replace
  the world without leaving callbacks bound to the old bodies.
- `src/core/physics/contactResponse.js` chooses continuous collision detection on sync and wake,
  applies mass and tumble changes, merges impact receipts and limits solver-induced motion.
  `src/core/physics/floorLaw.js` builds the arena floor and keels, tracks loose bodies through
  carries, throws and landings, and keeps planar bodies on the flight plane. Both operate on
  the owner's current native world and body table, including after a save reload.
- The owner calls `src/core/physics/attachmentSprings.js` to create, reel, solve, cut and
  restore lines. `src/core/physics/sleepPolicy.js` keeps held bodies awake and publishes rest
  after the solve. Both work on the owner's records using the flags, snapshot fields and
  native body helpers in `src/core/physics/bodyRecord.js`.
- `src/core/physicsAuthority.js`: the intent surface other systems use: `queuePhysicsImpulse`,
  `queuePhysicsTorqueImpulse`, `writePhysicsControl`, `writePhysicsBodyResponse`,
  `consumePhysicsCommand`, `resolvePhysicsBodySpec`, `PHYSICS_NATIVE_BODY_FAILED_REASON`
  (`'physics-native-body-failed'`).
- `src/core/physicsBodyTable.js` keeps one row per native body. `src/core/rapierBodyIO.js`
  transfers the rows and steering commands. Change collider selection in
  `src/data/collisionProxyManifests.js` so the solver and sweep see the same shape.
- For ordinary gunfire, `coreSystem.js` stamps the occupant before `bindBoltColumns` admits
  the bolt to `projectileStore.js`. The ordered iterator rejects a recycled life. Keep team,
  owner, flags, lifetime and radius in the store and access them through the view. A guided
  missile keeps its own fields. See `test/projectile-spawn-rows.test.mjs`.
- `src/core/collisionProxySweep.js`, `src/core/planarProxyGeometry.js`,
  `src/core/convexHullQuery.js`: collider shape proxies (the `collisionProxyManifest` on a
  `physicsBody`, shared with measured skins).
- `src/core/spatialQuery.js` owns the fixed-step candidate list. The prelude bins moving
  centres once. Static colliders and solid dressing keep their own CSR bins until the sector,
  spatial static roster or physical dressing revision changes. A broken Foundry panel leaves
  cover before the next query, even within a sweep. Publish geometry changes through the
  entity index or dressing table so the revision follows the change.
- Fields, mines and projectile sweeps call `syncStepSpatialQuery` after motion. It updates
  displacement and radius bounds, including the previous step of relative motion for mines.
  `queryStepCandidates` merges both layers and later spawns in stable ID order. Masks select
  eligible bodies before sorting. Field shape, fuse and exact hull contact stay with their
  respective owners. The AI ship view uses the same `createCsrGrid` builder.
- Dormant rocks and far actors share the ordered cell walk in `src/world/fieldGridDisc.js`.
  A miss queries only its own corridor. Before a promotion or hit listener can change the
  field, `sweepProjectiles` captures the remaining shots' candidates. Banks, split children
  and pierces query their own segments. Keep new mutations behind `freezeRemainder()`.
  Exercise ordering and promotion limits in `test/projectile-sweep-store.test.mjs`.
- `src/core/battle/battleCore.js`: the lane's one battle world. Its memory holds the entity
  transform columns (`src/core/transformTable.js`) and the projectile-flight kernel
  (`engine/battle/flight.blood` `fb_fly`, driven by `src/core/projectileFlight.js`); neither
  integrates bodies. Far and loose bodies stay Rapier bodies and rest through Rapier's own
  island sleep.
- `src/combat/impulseKernel.js`: the damage and knock law for a contact (`COLLISION_CONSEQUENCE_LIMITS`,
  `PROJECTILE_HULL_LAW`, `UNCAUSED_HULL_SHARE`, `HEAVY_AS_TERRAIN_MASS`, `COLLISION_DEBRIS_*`).
- `src/systems/collisionConsequences.js`: listens to `physics:impact` and `tether:whipImpact`,
  decides if a contact is caused (`isUncausedContact`), applies damage, stagger, tumble, debris and
  tear-offs, and credits kills. It also owns `mawCollisionDamageAllowed` (the Swarm Iron Maw takes
  collision damage only from player-rooted contacts).
- `src/combat/killCausality.js`: traces a death back to a direct or indirect impact cause.
- `src/combat/tumbleStatus.js`: `COLLISION_TUMBLE_KIND = 'collision_tumble'`.

**State ownership.** Physics owns native body pose and velocity. Every other system sends an
impulse or control through `physicsAuthority.js`. Collision consequences own hull damage from
contacts. `physics._diag.nativeBodyQuarantines` holds the last 16 failure rows (exported in the runtime
diagnostics as `physicsDiag.nativeBodyQuarantines`).

**Determinism.** The step runs at the fixed 60 Hz sim step, usually in the worker. Rebuild
back-off counts fixed-step ticks, never wall time. `npm run check:sim` replays a recorded flight.

**Saving.** The native world is not saved. Bodies are rebuilt from entity `physicsBody` specs on
load. `_nativeRestorePending` holds stepping until restore finishes.

**Failure handling (one failed body is never fatal).**
1. A live tick syncs with `requireDynamicMints: true`, so an admitted dynamic body must get a native
   body that tick.
2. If building one body's native allocation fails, `sg02DynamicBodyOwner.js` puts it in
   `_pendingNativeRebuilds` and the sync still succeeds. The rest of the roster steps without it.
3. The body is retried with the rungs below. After the last rung it appears in
   `takeExhaustedNativeBodyRebuilds()`.
4. `_despawnExhaustedSg02NativeBodies` in `physics.js` logs a `native-body-quarantined` row and
   calls `removeEntity(id, { reason: PHYSICS_NATIVE_BODY_FAILED_REASON })`. For the player it calls
   `combat.kill` with context `physics_failure` instead of deleting the hull.
5. Still fatal on purpose: an unexplained missing record, owner or world mutation faults, and a
   WebAssembly trap (`isNativeModuleTrap`), because those can tear shared solver state. Only
   isolated allocation failures (`isIsolatedNativeAllocationFailure`) are quarantined.
6. `canStepAuthoritativeWorld` is false only while a restore is pending or the owner is not
   available.

## 3. Rules and numbers in force

Body rebuild ladder (`sg02DynamicBodyOwner.js`):
- `NATIVE_BODY_REBUILD_ATTEMPTS` = 4 (ordinary bodies).
- `PLAYER_NATIVE_BODY_REBUILD_ATTEMPTS` = 8, with exponential tick back-off capped at
  `PLAYER_NATIVE_BODY_REBUILD_BACKOFF_CAP_TICKS` = 60 (one second).

Collision law (`COLLISION_CONSEQUENCE_LIMITS` in `impulseKernel.js`):
- `staggerDeltaV` 3, `tumbleDeltaV` 18, `damageDeltaV` 8 (closing speed in WU/s).
- `maxDamage` 190, `damageMassRef` 60, `maxDamageMassBoost` 2.5, `maxDamageMassFloor` 0.5
  (lighter hulls take more, heavier less).
- `energyDamageScale` 0.011, `maxStaggerTicks` 90, `maxDebris` 18, `minMomentum` 1.
- Surface multipliers (`SURFACE_DAMAGE_MULTIPLIER`): terrain 1.15, structure 1.
- `HEAVY_AS_TERRAIN_MASS` = 150: a hull this heavy counts as terrain against lighter ships.
- `PROJECTILE_HULL_LAW`: a loose (helmless) hull striking another uses restitution 0.6 and
  `minClosingSpeed` 20.
- Debris speed ramp: `COLLISION_DEBRIS_SPEED_TOUCH` 8, `COLLISION_DEBRIS_SPEED_SLAM` 150,
  `COLLISION_DEBRIS_MIN_SEVERITY` 0.08.

The calm net (R11):
- `UNCAUSED_HULL_SHARE` = 0.15. An uncaused contact (`isUncausedContact`) takes at most 15 percent of
  max hull, never the last hit point, cannot kill, cannot tumble, and gets no stagger.
- The player, a rope or tow target, a ram plate, an energised body (`ENERGISED_S` = 3 seconds) or a
  contact hazard makes a contact caused. In Swarm, a player bump without boost, Ram Plate, Tow Flail
  or a Juggernaut perk is always a passive bump. Outside Swarm, the pilot rams only what it drove
  into: the pilot is the contact's causal actor and the pre-solve closing speed is at least
  `PLAYER_RAM_CLOSING_SPEED_WU_S` = 18 (`pilotDroveIntoContact`, read by `isPassivePlayerBump`).
- In Adventure, loose hulls and boosting heavies always keep full authored contact physics.
- `COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS` = 12 per pair.

Other:
- The step grid defaults to 160 WU. Shots admit dormant rocks and far actors from their own grids
  (`ASTEROID_FIELD_CELL` 220 WU, `FAR_ACTOR_CELL` 400 WU).
- Tear-off plating: admitted only when spall count reaches `TEAROFF_MIN_DEBRIS_COUNT` 10, with at
  most 20 torn plates live at once (`reserveFracture` in `src/systems/hullFracture.js`).
- `PILOT_BOSS_STRUCTURAL_CHUNK` = 250: a pilot-collision kill on a boss takes at most this much hull in one hit.
- Collider cost: fixed bodies never pair with each other (Rapier's default active collision types),
  so a lattice of stone cells costs sweep candidates, not solver pairs. Each non-ghost collider
  arms `CONTACT_FORCE_EVENTS` (`physics/contactResponse.js`). Measured: a 16-cell Swarm lattice is
  below noise; a 42-cell Ceres set stamped on a live fight added about 0.6 ms mean physics time.

## 4. Decided, not yet built

- One collision verdict: a bump is an accident, a sustained or fast ram is a ram; one law for every
  contact (job `meta.law-verdict-01`).
- A per-class material row replaces by-entity physics branches, with a tumble substrate (job
  `engine.phys-material-rows`).
- Rapier sleep stays on and is saved; `physicsBackend` leaves saves (job `engine.phys-sleep-saved`).
- If lattice cost ever matters, merge each contiguous run of stone cells into one cuboid
  collider; diamonds stay separate because visit tracking is per surface
  (optic-collider-cost-2026-09-25).
- A player-caused-only chain rule and a "30-minute calm test with zero uncaused collision deaths"
  (CX-177). The shipped rule is the R11 net above; the test does not exist.

## 5. Traps

- A WebAssembly trap is not a bad body. It stays outside the rebuild ladder: it can tear the
  solver, so it is fatal.
- Reading `entity.physicsBody` or `collisionProxyManifest` inside failure bookkeeping can rethrow
  the same fault that failed the build. Failure bookkeeping reads `nativeBodyFailureContract` instead.
- Changing a body's shape without bumping `physicsBody.revision` leaves the old native shape.
- Projectiles are not Rapier bodies. A change to bullet hits goes in `sweepProjectiles`, not the
  collider setup.
- Simulation rules use `state.rng` and `state.simTime`. Wall time in a retry or cooldown breaks
  replay (`npm run check:sim`).
- The uncaused net reads who moved a body recently. A new push verb that skips
  `queuePhysicsImpulse` provenance looks uncaused and is capped at 15 percent hull.
- A Swarm Iron Maw takes contact damage only from player-rooted contacts; a new contact source must
  pass `mawCollisionDamageAllowed`.
- Many fixed colliders in one sector do not pair with each other, but hostile-by-cell contacts
  grow with the count. Stacking several large sets in one sector raises the pair count.

## 6. Where to change X

- Contact damage, stagger or tumble thresholds: `COLLISION_CONSEQUENCE_LIMITS` in
  `src/combat/impulseKernel.js`.
- Which contacts count as accidents: `isUncausedContact` in `src/systems/collisionConsequences.js`,
  and `UNCAUSED_HULL_SHARE` in `impulseKernel.js`.
- Bounce, push or friction by class: `COLLISION_MATERIALS` in `src/core/physics.js`.
- A body's shape, density or proxy: the entity's `physicsBody` spec and
  `resolvePhysicsBodySpec` in `src/core/physicsAuthority.js`.
- Push or spin something from a system: `queuePhysicsImpulse` and `queuePhysicsTorqueImpulse`.
- Native body build, retry or removal rules: `src/core/sg02DynamicBodyOwner.js` (ladder constants)
  and `_despawnExhaustedSg02NativeBodies` in `src/core/physics.js`.
- Projectile hit tests: `sweepProjectiles` in `src/core/physics.js`.
- Kill credit for a contact death: `src/combat/killCausality.js`.
