// R038 (EMBER-NIGHT 20261219T000100Z) — census + parity for
// src/systems/swarmFortifyEffects.js. Line refs are pre-hunk.
//
// CENSUS (derived at the attack sites from live producers):
//
// ROSTER collectWaveHostiles (pre-hunk L239-251) — LANDED. Owner/cadence:
// createSwarmFortifyEffects.update (pre-hunk L30-78), called once per fixed
// tick by swarmFortify.update (swarmFortify.js:211, schedule rank 120) and
// per tick by the swarmFloor wall gun (swarmFloor.js:1109, one gun per run).
// Collect is lazy and shared: hostileCount sentinel (L44) collects at most
// once per update invocation, only when a tesla pair is operational+due
// (72 ticks, data/swarmFortify.js:84) or a turret is operational, due
// (30 ticks, :99) and selectAmmo. Carriers: the closure-retained `hostiles`
// array (L21), length reset per collect, then read by every due consumer in
// that tick. Predicate (pre-hunk L241-244): alive!==false, type ship|drone,
// hull>0 test written as `hull <= 0` reject, pos, data, runCohort
// 'survival', runWave === current wave, isHostileToPlayer last. Order:
// entityList order. Eligible rows are exactly live ship/drone survival
// current-wave hostiles; Brood typed bodies are a different owner reached
// separately (queryBroodTarget L64-68, damageBroodSegment L290-296) and are
// not covered by entityList at all, so no Brood roster can substitute.
// Published roster: entityQuery 'shipLike' lane = types [ship, drone]
// (entityQuery.js:79). queryLane(state,'shipLike',out,'list') contract
// (:8-23, :746-760): live members only, entityList order, full filtered
// walk fallback (same type+alive predicate over entityList) when the index
// is not fresh, when the lane array is missing, or when gather validation
// fails (list position / member identity mismatch); it never repairs the
// index mid-tick. entityList is core-owned and always an array; Map-only
// entities are excluded by both the old walk (list only) and list-order
// lane serving (position-validated, fallback walks the list).
// Cover derivation: lane candidates = live ship/drone subset of old walk
// candidates; the landed code re-applies the FULL pre-hunk predicate
// (incl. alive/type/hull<=0 wording) in place over lane candidates, so the
// surviving set, order, hostile-check subset/order and copied eligible
// references are identical. Fallback walk preserves duplicate list entries
// (walkInto pushes per list entry; compaction keeps them) — pinned below.
// Phase sharing is UNCHANGED per update invocation, not extended across
// ticks: fires after collect mutate the world (routeCombatDamage
// L284-288 kills/hulls, _spawnProjectile L385-401 appends projectiles,
// combat:fire/beamStop emits L305-312/L411-416 run listeners), and the
// cached list is stale for the rest of that tick by existing design; late
// spawns between ticks are seen at the next collect (pinned). No provably
// immutable phase exists for cross-tick sharing (spawns, deaths, hostility
// flips and damage all land between collections), so none is added; nested
// invocation exposure is unchanged (gather predicate is type-only, the
// compaction hostile check is a pure read, consumption happens after the
// gather; a listener re-entering update mid-fire meets the same retained
// `hostiles` timing as before, reload serviceLock aside).
//
// ALLOC createSwarmFortifyEffects L14 nextFireTick Map, L19
// timerKeyByEntityId Map, L20 serviceLocks Set, L22 hitTargets Array(4)
// (+L23 hitT Float64Array(4)) — all STOP-COLD. Each is constructed once per
// createSwarmFortifyEffects call: swarmFortify.init (swarmFortify.js:180,
// once per system init) or swarmFloor commitWallGun (swarmFloor.js:708,
// once per wall gun, guarded by !wallGun at :693). None recurs per tick.
// Sizes/bounds: keys are `turret:{runToken}:{entityId}` /
// `tesla:{runToken}:{pairId}` and entityIds (pre-hunk L124-135), at most
// one timer per placed device; production placement is socket-gated
// (6 sockets, data/swarmFortify.js:36-42; 1 position per device, 2 for a
// tesla pair, swarmFortify.js _placement; live colliders incl. placed
// beacons block re-placement, swarmSafety.js:65-101), so <=6 purchases /
// <=12 endpoint timers; test harnesses pass <=2. nextFireTick is pruned
// per rebuild (L147) and in remove() (L150-155); timerKeyByEntityId is
// cleared per rebuild (L109). hitTargets/hitT are fixed 4-slot retained
// scratch (MAX_TESLA_TARGETS_PER_SWEEP=4, L9) already overwriting in
// insertTeslaHit — the per-sweep transient they replaced does not exist.
// Retained-for-lifetime (Maps/Set) or retained scratch (arrays): fusing
// the Maps/Set away would trade O(1) string/entityId keys for scans on
// the per-tick due check, and no recurring construction exists to remove.
//
// ALLOC syncStructureTopology L110 pairByKey Map (+L111 liveTimerKeys
// Set) — STOP-COLD. syncStructureTopology runs every update (L33) but the
// rebuild allocating pairByKey/liveTimerKeys runs only when topology
// changed: first sync, size mismatch, or record-identity mismatch, else
// early return with zero allocations (L91-101; compare path is a reused
// closure over structures.forEach for Maps, a plain loop for arrays).
// Rebuild triggers are build/repair/replace/destroy/cleanup edits to
// runtime.structures (swarmFortify.js build set :530-533, retire delete,
// _onEntityDestroyed delete, _cleanupAll update(0,[])) — purchase-phase
// events, a handful per run, never per tick in a populated fight where
// bought structures persist across the wave. pairByKey (<= pair count)
// and liveTimerKeys (<= endpoint timers) are transient per rebuild; the
// row/turret/pair objects they build are the retained carriers in
// records/turrets/teslaPairs until the next rebuild replaces them whole.
// Rebuild makes no bus/helper/projectile calls (effectFor is a pure data
// read of frozen device effects), so no nested sync can interleave — but
// reuse would save only 2 cold collections per rebuild. Not landed; the
// shrink/empty/recycle/re-enter pin below proves the retained Maps/Set
// and arrays behave across empty and re-entry with no stale carriers.
//
// Evidence seams: candidate counts are sampled on identical input before
// each due update — before = state.entityList.length (the old walk's
// per-collect candidates), after = live shipLike lane length via queryLane
// (the landed gather's per-collect candidates; a stale index would fall
// back to the walk, pinned by the duplicate test). Eligible copied
// references are identical (oracle below replays the pre-hunk predicate).

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { physics } from '../src/core/physics.js';
import { weapons } from '../src/systems/weapons.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { createSwarmFortifyEffects } from '../src/systems/swarmFortifyEffects.js';
import { queryLane } from '../src/core/entityQuery.js';
import { isHostileToPlayer } from '../src/systems/scanner.js';
import { getLoadSession } from '../src/core/loadSession.js';

function runState(sim, wave = 1) {
  sim.state.mode = 'flight';
  sim.state.settings.gameplay.physicsBackend = 'custom';
  sim.state.ui.screenStack = [];
  sim.state.ui.docked = false;
  getLoadSession(sim.state.render).holds.sectorShellAdmission = false;
  sim.state.run = {
    kind: 'survival', ruleset: 'swarm', phase: 'active', wave,
    seed: 8181, credits: 1000, score: 0,
  };
}

function ship(sim, { x, z, team, wave = 1, idTag = 'hostile', hull = 100 } = {}) {
  return sim.spawn({
    type: 'ship', team, factionId: team === 0 ? 'faction_player' : 'faction_brood',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 24, hull, hullMax: hull, armorHp: 0, shield: 0,
    collides: true, data: team === 0 ? { combatProfileId: 'combat_profile_standard_ship' } : {
      combatProfileId: 'combat_profile_standard_ship', runCohort: 'survival', runWave: wave,
      ai: { forcePlayerTarget: true, archetype: idTag }, weapons: [{ id: 'wpn_pulse_laser_s' }],
    },
  });
}

function drone(sim, { x, z, wave = 3 } = {}) {
  return sim.spawn({
    type: 'drone', team: 1, factionId: 'faction_brood',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 24, hull: 100, hullMax: 100, armorHp: 0, shield: 0,
    collides: true, data: {
      combatProfileId: 'combat_profile_standard_ship', runCohort: 'survival', runWave: wave,
      ai: { forcePlayerTarget: true, archetype: 'hostile' }, weapons: [{ id: 'wpn_pulse_laser_s' }],
    },
  });
}

function station(sim, x, z, radius = 20) {
  return sim.spawn({
    type: 'station', team: 0, factionId: 'faction_player',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius, mass: 1000, hull: 500, hullMax: 500, collides: true, data: {},
  });
}

function fortifyEntity(sim, deviceId, x, z, marker = {}) {
  return sim.spawn({
    type: 'beacon', ownerId: sim.state.playerId, team: 0, factionId: 'faction_player',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0,
    radius: deviceId === 'kinetic_turret' ? 16 : 8, mass: 300, hull: 90, hullMax: 90,
    collides: true,
    data: { swarmFortify: {
      schemaVersion: 1, deviceId, requestId: 1, runWave: 1, socketId: 'front-near',
      runToken: 11, ordinal: 1, operational: true, ...marker,
    } },
  });
}

// Pre-hunk collectWaveHostiles predicate, verbatim, as the oracle.
function eligibleOracle(state, playerTeam, wave) {
  const ids = [];
  for (const entity of state.entityList || []) {
    if (!entity || entity.alive === false || (entity.type !== 'ship' && entity.type !== 'drone')
      || entity.hull <= 0 || !entity.pos || !entity.data
      || entity.data.runCohort !== 'survival' || entity.data.runWave !== wave
      || !isHostileToPlayer(entity, playerTeam, state)) continue;
    ids.push(entity.id);
  }
  return ids;
}

function laneIds(state) {
  return queryLane(state, 'shipLike', [], 'list').map((e) => e.id);
}

// combat:damage payloads are pooled per dispatch depth and refilled on every
// hit (damage.js createDamageEmitPayload/acquireDamageEmitPayload; listeners
// consume synchronously within the emit), so a retained receipt reference
// shows the LAST hit routed, not the hit it arrived on. Snapshot the
// primitive fields at emit time before retaining them.
function snapshotDamageReceipts(bus) {
  const receipts = [];
  bus.on('combat:damage', (receipt) => receipts.push({
    attackerId: receipt.attackerId, targetId: receipt.targetId,
  }));
  return receipts;
}

// Tesla hull loss per hit, full live chain at the fixture geometry
// (targets at segment centre (0,0); ship() gives shield/armorHp 0):
// authored damage 7 'energy' (data/swarmFortify.js:85), routed unscaled
// (systems/swarmFortifyEffects.js:282-292 — range 220 only gates pair
// length at :266, no distance/falloff factor on damage):
//   scalarHitToDamagePacket energy split (combat/damage.js:1259):
//     thermal 7*0.72 = 5.04, ion 7*0.28 = 1.96;
//   shield 0 / armorHp 0 / armorFlat absent leave terminalRaw == raw
//     (damage.js:537,545 — armor multipliers absorb nothing from an
//     empty pool);
//   the centre hit pos selects a subsystem (combat/geometry.js:57-61
//     exact-point match; authored power volume combatDefs.js:348
//     contains local (0,0) at radius 8), and the packet carries no
//     subsystemShare (systems/weapons.js:4295 undefined -> scalar null),
//     so routeDamage takes DAMAGE_MODEL subsystemShare 0.35
//     (data/combatDefs.js:95; damage.js:566): hullInput is 65% of
//     terminalRaw (damage.js:574-576), subsystem overflow 0 (power
//     flat 3 consumes the 2.45 share, combat/subsystems.js:259-268);
//   hull loop (damage.js:607) with every other fixture gate 1 (no
//     directional/plate/boss/derived mods; survival difficultyScale 1
//     off-player, data/difficulty.js:102-103; attacker is the endpoint,
//     not the player) applies hullMultipliers thermal 1.0 / ion 0.55
//     (combatDefs.js:91):
//   5.04*0.65*1.0 + 1.96*0.65*0.55 = 3.276 + 0.7007 = 3.9767 (not 6.118).
const TESLA_HULL_PER_HIT = 7 * 0.72 * (1 - 0.35) * 1.0 + 7 * 0.28 * (1 - 0.35) * 0.55;
function assertTeslaHull(entity, hits) {
  const expected = 100 - hits * TESLA_HULL_PER_HIT;
  assert.ok(Math.abs(entity.hull - expected) < 1e-9,
    `hull after ${hits} tesla hit(s): expected ${expected}, got ${entity.hull}`);
}

function teslaPairRecords(endpointA, endpointB, pairId = 'pair-a') {
  return [endpointA, endpointB].map((entity, endpointIndex) => ({
    entityId: entity.id, entity, deviceId: 'tesla_pair', socketId: 'front-near', requestId: 1,
    pairId, endpointIndex, runToken: 11, ordinal: 1,
  }));
}

test('roster: tesla eligible set identical on populated shuffled roster; lane prunes candidates per collect', (t) => {
  const bus = createBus();
  const sim = createSimulation({ seed: 3838, bus, systems: [combat] });
  t.after(() => sim.dispose());
  runState(sim, 3);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;

  // Shuffled spawn order: roster-eligible but off-segment first, then the
  // stationary large bodies, then the on-segment rows.
  const eligibleFar = ship(sim, { x: 0, z: 200, team: 1, wave: 3 });
  const stations = [];
  for (let i = 0; i < 16; i++) stations.push(station(sim, 1000 + i * 60, 500));
  const bigStation = station(sim, -1000, -500, 120);
  const endpointA = fortifyEntity(sim, 'tesla_pair', -50, 0, { pairId: 'pair-a', endpointIndex: 0 });
  const endpointB = fortifyEntity(sim, 'tesla_pair', 50, 0, { pairId: 'pair-a', endpointIndex: 1 });
  const eligibleShip = ship(sim, { x: 0, z: 0, team: 1, wave: 3 });
  const eligibleDrone = drone(sim, { x: 0, z: 0, wave: 3 });
  const stale = ship(sim, { x: 0, z: 3, team: 1, wave: 2 });
  const friendly = ship(sim, { x: 0, z: 2, team: 0 });
  const noncohort = sim.spawn({
    type: 'ship', team: 1, factionId: 'faction_brood',
    pos: { x: 0, z: -3 }, vel: { x: 0, z: 0 }, rot: 0,
    radius: 8, mass: 24, hull: 100, hullMax: 100, armorHp: 0, shield: 0,
    collides: true, data: {
      combatProfileId: 'combat_profile_standard_ship',
      ai: { forcePlayerTarget: true, archetype: 'hostile' }, weapons: [{ id: 'wpn_pulse_laser_s' }],
    },
  });
  const dead = ship(sim, { x: 0, z: -2, team: 1, wave: 3 });
  dead.hull = 0;
  dead.alive = false;
  noteSwarmPilotAction(sim.state);

  const receipts = snapshotDamageReceipts(bus);
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const pair = teslaPairRecords(endpointA, endpointB);

  assert.deepEqual(eligibleOracle(sim.state, 0, 3), [eligibleFar.id, eligibleShip.id, eligibleDrone.id],
    'oracle (pre-hunk predicate over entityList) eligible rows in list order');
  const lane = laneIds(sim.state);
  assert.ok(lane.includes(eligibleDrone.id), 'shipLike lane covers drone rows');
  assert.ok(!lane.includes(dead.id), 'lane excludes dead rows as the old predicate did');
  assert.ok(!lane.includes(bigStation.id), 'lane excludes non-shipLike stationary bodies');
  assert.ok(sim.state.entityList.length - lane.length >= 17,
    `populated roster: entityList=${sim.state.entityList.length} shipLike=${lane.length}`);

  let collects = 0;
  let beforeCandidates = 0;
  let afterCandidates = 0;
  const sample = () => {
    collects += 1;
    beforeCandidates += sim.state.entityList.length;
    afterCandidates += laneIds(sim.state).length;
  };

  sample();
  effects.update(1 / 60, pair);
  assert.deepEqual(receipts.map((r) => r.targetId), [eligibleShip.id, eligibleDrone.id],
    'equal-t segment hits keep t-then-id order through the lane');
  assertTeslaHull(eligibleShip, 1);
  assertTeslaHull(eligibleDrone, 1);
  assert.equal(eligibleFar.hull, 100, 'roster-eligible off-segment row is not hit');
  assert.equal(stale.hull, 100);
  assert.equal(friendly.hull, 100);
  assert.equal(noncohort.hull, 100);
  assert.equal(dead.hull, 0);

  sim.state.tick = 71;
  effects.update(1 / 60, pair);
  assert.equal(receipts.length, 2, 'not-due tick neither collects nor fires');

  sample();
  sim.state.tick = 72;
  effects.update(1 / 60, pair);
  assert.equal(receipts.length, 4);
  assert.deepEqual(receipts.slice(2).map((r) => r.targetId), [eligibleShip.id, eligibleDrone.id]);
  assertTeslaHull(eligibleShip, 2);
  assert.equal(collects, 2, 'one shared collect per due update');
  assert.ok(beforeCandidates > afterCandidates, 'lane prunes full-list candidates on identical input');
  t.diagnostic(`tesla collects=${collects} beforeCandidates(full list)=${beforeCandidates} `
    + `afterCandidates(shipLike lane)=${afterCandidates} eligibleCopiedPerCollect=${eligibleOracle(sim.state, 0, 3).length}`);
});

test('roster: turret nearest wins over list order, late spawn lands at next due collect, counts per due tick', (t) => {
  const bus = createBus();
  const sim = createSimulation({ seed: 3839, bus, systems: [physics, weapons, combat],
    updateOrder: [physics, weapons, combat] });
  t.after(() => sim.dispose());
  runState(sim);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  for (let i = 0; i < 12; i++) station(sim, 900 + i * 60, 400);
  const turret = fortifyEntity(sim, 'kinetic_turret', 0, 0, { ammo: 3 });
  const far = ship(sim, { x: 200, z: 0, team: 1 });
  const near = ship(sim, { x: 0, z: 120, team: 1 });
  noteSwarmPilotAction(sim.state);

  const fire = [];
  bus.on('combat:fire', (receipt) => { if (receipt.fortifyDeviceId === 'kinetic_turret') fire.push(receipt); });
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const structures = new Map([[turret.id, { entityId: turret.id, entity: turret, deviceId: 'kinetic_turret',
    socketId: 'front-near', requestId: 1, runToken: 11, ordinal: 1 }]]);
  const projectiles = () => sim.state.entityList.filter(
    (e) => e.type === 'projectile' && e.ownerId === turret.id).length;

  let collects = 0;
  let beforeCandidates = 0;
  let afterCandidates = 0;
  const sample = () => {
    collects += 1;
    beforeCandidates += sim.state.entityList.length;
    afterCandidates += laneIds(sim.state).length;
  };

  sample();
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 1);
  assert.ok(Math.abs(fire[0].dir - Math.PI / 2) < 1e-6, 'nearest (0,120) wins over earlier-listed (200,0)');
  assert.equal(turret.data.swarmFortify.ammo, 2);
  assert.equal(projectiles(), 1);

  sim.state.tick = 15;
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 1, 'not-due tick does not collect or fire');
  assert.equal(turret.data.swarmFortify.ammo, 2);

  const late = ship(sim, { x: -60, z: 0, team: 1 });
  sample();
  sim.state.tick = 30;
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 2, 'late spawn between collects is seen at the next due collect');
  assert.ok(Math.abs(Math.abs(fire[1].dir) - Math.PI) < 1e-6, 'new closest (-60,0) targeted');
  assert.equal(turret.data.swarmFortify.ammo, 1);

  sample();
  sim.state.tick = 60;
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 3);
  assert.equal(turret.data.swarmFortify.ammo, 0);
  assert.equal(projectiles(), 3);
  assert.deepEqual(new Set(eligibleOracle(sim.state, 0, 1)), new Set([far.id, near.id, late.id]));

  sim.state.tick = 90;
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 3, 'empty magazine: selectAmmo gate fires and collects nothing more');
  assert.equal(collects, 3, 'collects only on due+armed ticks');
  assert.ok(beforeCandidates > afterCandidates);
  t.diagnostic(`turret collects=${collects} beforeCandidates(full list)=${beforeCandidates} `
    + `afterCandidates(shipLike lane)=${afterCandidates} eligibleCopiedPerCollect=3`);
});

test('roster: equidistant tie keeps id order, not list order (recycled id spawned last)', (t) => {
  const bus = createBus();
  const sim = createSimulation({ seed: 3840, bus, systems: [physics, weapons, combat],
    updateOrder: [physics, weapons, combat] });
  t.after(() => sim.dispose());
  runState(sim);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  const turret = fortifyEntity(sim, 'kinetic_turret', 0, 0, { ammo: 1 });
  const placeholder = ship(sim, { x: 500, z: 500, team: 0 });
  const west = ship(sim, { x: -120, z: 0, team: 1 });
  assert.equal(sim.helpers.removeEntity(placeholder.id, { immediate: true }), true);
  sim.bus.flush();
  const east = ship(sim, { x: 120, z: 0, team: 1 });
  assert.equal(east.id, placeholder.id, 'allocator pops the just-freed id (pinned core behaviour)');
  assert.ok(east.id < west.id, 'east carries the lower id from the later list position');
  assert.ok(sim.state.entityList.indexOf(east) > sim.state.entityList.indexOf(west));
  noteSwarmPilotAction(sim.state);

  const fire = [];
  bus.on('combat:fire', (receipt) => { if (receipt.fortifyDeviceId === 'kinetic_turret') fire.push(receipt); });
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const structures = new Map([[turret.id, { entityId: turret.id, entity: turret, deviceId: 'kinetic_turret',
    socketId: 'front-near', requestId: 1, runToken: 11, ordinal: 1 }]]);
  effects.update(1 / 60, structures);
  assert.equal(fire.length, 1);
  assert.ok(Math.abs(fire[0].dir) < 1e-6,
    'equal-distance tie resolves by compareId to recycled-id east, not earlier-list west');
});

test('roster fallback: foreign duplicate list entry keeps exact multiplicity on stale index', (t) => {
  const bus = createBus();
  const sim = createSimulation({ seed: 3841, bus, systems: [combat] });
  t.after(() => sim.dispose());
  runState(sim, 3);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  const endpointA = fortifyEntity(sim, 'tesla_pair', -50, 0, { pairId: 'pair-a', endpointIndex: 0 });
  const endpointB = fortifyEntity(sim, 'tesla_pair', 50, 0, { pairId: 'pair-a', endpointIndex: 1 });
  const target = ship(sim, { x: 0, z: 0, team: 1, wave: 3 });
  noteSwarmPilotAction(sim.state);
  const receipts = snapshotDamageReceipts(bus);
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const pair = teslaPairRecords(endpointA, endpointB);

  effects.update(1 / 60, pair);
  assert.equal(receipts.length, 1);
  assertTeslaHull(target, 1);
  const listLength = sim.state.entityList.length;

  // Foreign push of the same live object: list length no longer matches the
  // index source stamp, so queryLane falls back to its full-list walk,
  // which (like the old collect) emits the duplicate twice.
  sim.state.entityList.push(target);
  assert.equal(sim.state.entityList.length, listLength + 1);
  sim.state.tick = 72;
  effects.update(1 / 60, pair);
  assert.equal(receipts.length, 3, 'fallback walk preserves duplicate multiplicity exactly');
  assert.deepEqual(receipts.slice(1).map((r) => r.targetId), [target.id, target.id]);
  assertTeslaHull(target, 3); // both duplicate candidates apply the packet

  sim.state.entityList.pop();
  assert.equal(sim.state.entityList.length, listLength);
  sim.state.tick = 144;
  effects.update(1 / 60, pair);
  assert.equal(receipts.length, 4, 'restored list length serves the lane again, single multiplicity');
  assertTeslaHull(target, 4);
});

test('alloc STOP-COLD pins: topology shrink/empty/recycle/re-enter, retained receipt unchanged', (t) => {
  const bus = createBus();
  const sim = createSimulation({ seed: 3842, bus, systems: [combat] });
  t.after(() => sim.dispose());
  runState(sim, 1);
  const player = ship(sim, { x: -300, z: 300, team: 0 });
  sim.state.playerId = player.id;
  const endpointA = fortifyEntity(sim, 'tesla_pair', -50, 0, { pairId: 'pair-x', endpointIndex: 0 });
  const endpointB = fortifyEntity(sim, 'tesla_pair', 50, 0, { pairId: 'pair-x', endpointIndex: 1 });
  const target = ship(sim, { x: 0, z: 0, team: 1, wave: 1 });
  noteSwarmPilotAction(sim.state);
  const receipts = snapshotDamageReceipts(bus);
  const effects = createSwarmFortifyEffects({ state: sim.state, bus, helpers: sim.helpers, registry: sim.registry });
  const [recA, recB] = teslaPairRecords(endpointA, endpointB, 'pair-x');
  const full = new Map([[endpointA.id, recA], [endpointB.id, recB]]);

  effects.update(1 / 60, full);
  assert.equal(receipts.length, 1);
  assertTeslaHull(target, 1);
  const retainedSnapshot = { attackerId: receipts[0].attackerId, targetId: receipts[0].targetId };

  // Shrink to one endpoint: rebuild drops the incomplete pair and its timer.
  sim.state.tick = 1;
  effects.update(1 / 60, new Map([[endpointA.id, recA]]));
  assert.equal(receipts.length, 1, 'incomplete pair retains no fire capacity');
  assertTeslaHull(target, 1);

  // Empty, then re-enter the identical record objects: the pruned timer is
  // due immediately, proving no stale nextFireTick/timerKey carrier leaks.
  sim.state.tick = 2;
  effects.update(1 / 60, new Map());
  assert.equal(receipts.length, 1);
  sim.state.tick = 3;
  effects.update(1 / 60, full);
  assert.equal(receipts.length, 2, 're-entered pair fires on the recycled topology');
  assertTeslaHull(target, 2);

  assert.deepEqual({ attackerId: receipts[0].attackerId, targetId: receipts[0].targetId }, retainedSnapshot,
    'retained first receipt is unchanged by later collects/scratch reuse');

  // Array-form cleanup (swarmFortify._cleanupAll shape) then array re-enter.
  effects.update(0, []);
  assert.equal(receipts.length, 2);
  sim.state.tick = 4;
  effects.update(1 / 60, [recA, recB]);
  assert.equal(receipts.length, 3, 'array-form topology path re-enters identically');

  effects.remove(endpointA.id);
  t.diagnostic('topology rebuilds driven: populate, shrink-to-one, empty, Map re-enter, [] cleanup, array re-enter; '
    + 'pairByKey+liveTimerKeys transient collections per rebuild=2, cold (purchase-event) frequency — STOP-COLD');
});
