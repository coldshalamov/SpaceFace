import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import assert from 'node:assert/strict';

import { AICoreBrain } from '../src/ai/core/brain.js';
import { AI_CONTRACT_VERSION } from '../src/ai/contracts.js';
import { core } from '../src/core/coreSystem.js';
import { createGameState } from '../src/core/gameState.js';
import { readPhysicsTelemetry, requestPhysicsTelemetry } from '../src/core/physicsAuthority.js';
import { physics } from '../src/core/physics.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { makeEnemySpawnSpec } from '../src/systems/combat.js';
import { flightV3 as flight } from '../src/systems/flightV3.js';
import { aiPorts } from '../src/systems/aiPorts.js';

const DT = 1 / 60;

class MutationCountingMap extends Map {
  constructor(entries = []) {
    super();
    this.mutations = 0;
    for (const [key, value] of entries) Map.prototype.set.call(this, key, value);
  }

  set(key, value) {
    this.mutations++;
    return super.set(key, value);
  }

  delete(key) {
    this.mutations++;
    return super.delete(key);
  }

  resetMutations() {
    this.mutations = 0;
  }
}

const harness = makeHarness({ backend: 'rapier-dynamic' });
const { state, helpers } = harness;
const player = helpers.spawnEntity(makeShipSpec({ team: 0, x: -220, factionId: 'faction_free' }));
const wingA = helpers.spawnEntity(makeShipSpec({
  team: 1,
  x: 0,
  factionId: 'faction_scn',
  ai: { squadId: 'sg06_port_wing', doctrine: 'official', preferredRole: 'leader', capabilities: ['ranged', 'disable'] },
}));
const wingB = helpers.spawnEntity(makeShipSpec({
  team: 1,
  x: 84,
  factionId: 'faction_scn',
  ai: { squadId: 'sg06_port_wing', doctrine: 'official', preferredRole: 'tug', capabilities: ['tug', 'counter_tether_cut'] },
}));
helpers.spawnEntity(makeShipSpec({
  team: 1,
  x: 180,
  factionId: 'faction_mts',
  ai: { passive: true, squadId: 'traffic_should_not_join' },
}));
state.playerId = player.id;
harness.kernel = getCombatKernel(harness.ctx);
// Combatants are created lazily. Give the disable probe a live weapon and sensor runtime.
harness.kernel.capabilities(wingA.id);
harness.publishStepQuery();
poisonHiddenState(state, wingA);

const frame = helpers.aiSensors.frameFor(wingA.id, 7);
assertFrameWhitelist(frame);
assert.equal(frame.self.id, wingA.id, 'sensor self id should identify the requested entity');
assert.notEqual(frame.self.pos, wingA.pos, 'sensor frame must copy position, not expose entity refs');
assert(frame.contacts.some((contact) => contact.id === player.id), 'sensor frame should expose nearby hostile ship contacts');
for (const contact of frame.contacts) {
  assertNoForbiddenKeys(contact);
  if (contact.id === player.id) assert.notEqual(contact.pos, player.pos, 'contacts must copy positions');
}
assertNoForbiddenKeys(frame);
assert.equal(JSON.stringify(frame).includes('private'), false, 'sensor frame must not serialize poisoned private state');
assert(Object.isFrozen(frame), 'normalized sensor frame should be immutable');
assert(Object.isFrozen(frame.self), 'normalized sensor self should be immutable');

const liveFrameA = helpers.aiSensors.liveFrameFor(wingA.id, 7);
const liveContacts = liveFrameA.contacts;
assert.equal(Object.isFrozen(liveFrameA), false, 'live sensor frame should stay mutable for runtime scratch reuse');
assert(liveFrameA.contacts.some((contact) => contact.id === player.id), 'live sensor frame should expose the same nearby hostile contacts');
const liveFrameB = helpers.aiSensors.liveFrameFor(wingB.id, 7);
assert.equal(liveFrameB, liveFrameA, 'live sensor frame should reuse the same frame object instead of allocating per ship');
assert.equal(liveFrameB.contacts, liveContacts, 'live sensor frame should reuse the same contacts array between immediate consumers');
assert(liveFrameB.contacts.some((contact) => contact.id === player.id), 'reused live contacts should be repopulated for the requested ship');
const livePlayerContact = liveFrameB.contacts.find((contact) => contact.id === player.id);
const livePlayerTags = livePlayerContact && livePlayerContact.tags;
const liveSubsystemFractions = liveFrameB.self.subsystemFractions;
const liveFrameBRepeat = helpers.aiSensors.liveFrameFor(wingB.id, 7);
const livePlayerContactRepeat = liveFrameBRepeat.contacts.find((contact) => contact.id === player.id);
assert.equal(livePlayerContactRepeat && livePlayerContactRepeat.tags, livePlayerTags,
  'same-tick live sensor contacts should reuse cached tag arrays instead of rebuilding Sets per AI member');
assert.equal(liveFrameBRepeat.self.subsystemFractions, liveSubsystemFractions,
  'same-tick live sensor self frames should reuse cached subsystem fraction views');
// Production decision batches borrow scratch. Public two-argument reads must stay durable.
const durableFrame = helpers.aiSensors.liveFramesFor([wingA.id], 7).get(wingA.id);
const batchOptions = { ephemeral: true };
const singletonFramesA = helpers.aiSensors.liveFramesFor([wingA.id], 7, batchOptions);
const singletonFrameA = singletonFramesA.get(wingA.id);
const singletonContactsA = singletonFrameA.contacts;
const singletonPlayerX = singletonContactsA.find((contact) => contact.id === player.id)?.pos?.x;
const singletonStateTick = state.tick;
player.pos.x += 1;
state.tick = 8;
const singletonFramesB = helpers.aiSensors.liveFramesFor([wingA.id], 8, batchOptions);
const singletonFrameB = singletonFramesB.get(wingA.id);
assert.equal(singletonFramesB, singletonFramesA,
  'one-member production batches should reuse their frames Map');
assert.equal(singletonFrameB, singletonFrameA,
  'one-member production batches should reuse the scalar live frame scratch');
assert.equal(singletonFrameB.contacts, singletonContactsA,
  'one-member production batches should reuse the scalar contacts scratch');
assert.equal(singletonFrameB.contacts.find((contact) => contact.id === player.id)?.pos?.x,
  singletonPlayerX + 1,
  'reused one-member sensor frames must still refresh live contact positions');
assert.equal(durableFrame.tick, 7);
assert.equal(durableFrame.contacts.find((contact) => contact.id === player.id)?.pos?.x, singletonPlayerX);
player.pos.x -= 1;
const multiFrames = helpers.aiSensors.liveFramesFor([wingA.id, wingB.id], 8, batchOptions);
assert.notEqual(multiFrames.get(wingA.id), multiFrames.get(wingB.id),
  'real multi-member batches must retain distinct per-member frame objects');
state.tick = singletonStateTick;
const frozenAfterLive = helpers.aiSensors.frameFor(wingA.id, 7);
assert(Object.isFrozen(frozenAfterLive), 'normal sensor frame should remain immutable after live scratch reuse');
assert.notEqual(frozenAfterLive.contacts, liveContacts, 'immutable sensor frames must not expose live scratch arrays');

const sensorGrid = harness.publishStepQuery();
const beforeSensorQueries = sensorGrid.counts.queries;
const hiddenNonIndexedContact = makeShipSpec({ team: 0, x: -120, factionId: 'faction_hidden' });
hiddenNonIndexedContact.id = 9905;
Object.defineProperty(hiddenNonIndexedContact, 'type', {
  configurable: true,
  enumerable: true,
  get() { throw new Error('small-field sensor touched non-indexed entityList contact'); },
});
state.entityList.push(hiddenNonIndexedContact);
try {
  const indexedFrame = helpers.aiSensors.liveFrameFor(wingA.id, 7);
  assert(indexedFrame.contacts.some((contact) => contact.id === player.id),
    'small-field live sensor path should still report indexed hostile contacts');
  assert.equal(sensorGrid.counts.queries, beforeSensorQueries + 1,
    'a lone full-contact observer should take exactly one indexed radius sample');
} finally {
  state.entityList.pop();
}

const rosterA = helpers.aiRoster.listSquads(8);
const rosterB = helpers.aiRoster.listSquads(8);
assert.deepEqual(rosterB, rosterA, 'unchanged production roster should be deterministic');
assert.equal(rosterA.length, 1, 'passive traffic should not enter the SG-06 tactical roster');
assert.equal(rosterA[0].members.length, 2, 'active tactical wing should contain both AI ships');
assertUniqueRosterMembers(rosterA);
for (const member of rosterA[0].members) {
  assert.deepEqual(member.capabilities, [...member.capabilities].sort(), 'member capabilities should be sorted');
}

const nonIndexedShip = makeShipSpec({ team: 1, x: 320, factionId: 'faction_scn' });
nonIndexedShip.id = 9906;
Object.defineProperty(nonIndexedShip, 'data', {
  configurable: true,
  enumerable: true,
  get() { throw new Error('full entityList scan touched non-AI ship data'); },
});
state.entityList.push(nonIndexedShip);
try {
  assert.deepEqual(helpers.aiRoster.listSquads(8), rosterA,
    'production roster should use the indexed AI ship list instead of scanning every entity');
} finally {
  state.entityList.pop();
}

const wingARuntime = combatRuntime(state, wingA.id);
const wingAOriginalCaps = { ...wingARuntime.capabilities };
wingARuntime.capabilities = { ...wingARuntime.capabilities, weapon: false, sensor: false };
const disabledFrame = helpers.aiSensors.frameFor(wingA.id, 9);
assert(!disabledFrame.self.capabilities.includes('weapon'), 'disabled weapon subsystem should be absent from sensor self capabilities');
assert(!disabledFrame.self.capabilities.includes('sensor'), 'disabled sensor subsystem should be absent from sensor self capabilities');
assert(!disabledFrame.self.capabilities.includes('ranged'), 'authored ranged tag must not override disabled weapon/sensor capability');
assert(!disabledFrame.self.capabilities.includes('disable'), 'authored disable tag must not override disabled weapon/sensor capability');
const disabledRoster = helpers.aiRoster.listSquads(9);
const disabledMember = disabledRoster[0].members.find((member) => member.id === wingA.id);
assert(disabledMember, 'disabled test ship should remain in the tactical roster');
assert(!disabledMember.capabilities.includes('ranged'), 'roster capabilities must reflect disabled weapon/sensor state');
assert(!disabledMember.capabilities.includes('disable'), 'roster capabilities must not re-add authored tags blocked by runtime capabilities');
wingARuntime.capabilities = wingAOriginalCaps;

const lawmanSpec = makeEnemySpawnSpec('patrol_lawman', 3, { x: 0, z: 0 });
assert(lawmanSpec.data.ai.capabilities.includes('ranged'), 'production enemy spawns should carry ranged tactical capabilities');
assert(lawmanSpec.data.ai.capabilities.includes('disable'), 'lawful interceptor spawns should carry disable tactical capabilities');
assert.deepEqual(lawmanSpec.data.ai.capabilities, [...lawmanSpec.data.ai.capabilities].sort(),
  'production enemy tactical capabilities should be stable and sorted');

const shadowManeuvers = [];
const stack = new AICoreBrain({
  seed: state.meta.seed,
  ports: {
    sensors: helpers.aiSensors,
    roster: helpers.aiRoster,
    actions: noopActions(),
    maneuver: { request: (request) => { shadowManeuvers.push(request); return true; } },
  },
});
const rolesAt8 = roleMap(stack.update(8, authoredEnvelope()));
const countedEntitySquads = new MutationCountingMap(stack.entitySquad);
stack.entitySquad = countedEntitySquads;
countedEntitySquads.resetMutations();
const rolesAt9 = roleMap(stack.update(9, authoredEnvelope()));
assert.deepEqual(rolesAt9, rolesAt8, 'stable production roster should preserve SG-06 roles across ticks');
assert.equal(countedEntitySquads.mutations, 0,
  'stable signed production rosters should not rewrite unchanged entity membership');
assert(shadowManeuvers.length > 0, 'shadow SG-06 brain should emit maneuver requests through the port boundary');

const wingC = helpers.spawnEntity(makeShipSpec({
  team: 1,
  x: 140,
  factionId: 'faction_scn',
  ai: { squadId: 'sg06_port_wing', doctrine: 'official', preferredRole: 'screen', capabilities: ['screen'] },
}));
harness.publishStepQuery();
const rosterC = helpers.aiRoster.listSquads(10);
assert.notEqual(JSON.stringify(rosterC), JSON.stringify(rosterA), 'roster signature should change when tactical membership changes');
assert(rosterC[0].members.some((member) => member.id === wingC.id), 'new tactical member should enter the roster');
const mutationsBeforeWingC = countedEntitySquads.mutations;
stack.update(10, authoredEnvelope());
assert.equal(countedEntitySquads.mutations - mutationsBeforeWingC, 1,
  'joining a wing should write only the new member');
assert.equal(stack.entitySquad.get(wingC.id), 'sg06_port_wing',
  'the full roster sync must bind a newly joined tactical member');

Map.prototype.set.call(stack.entitySquad, 999_991, 'stale_ghost_squad');
countedEntitySquads.resetMutations();
stack.update(11, authoredEnvelope());
assert.equal(stack.entitySquad.has(999_991), false,
  'a stale entity map entry must defeat the fast path and be forgotten');
assert.equal(countedEntitySquads.mutations, 1,
  'stale membership cleanup should delete only the departed member');

const restoredMembership = new MutationCountingMap(stack.entitySquad);
Map.prototype.set.call(restoredMembership, wingB.id, 'previous_wing');
stack.entitySquad = restoredMembership;
stack.update(12, authoredEnvelope());
assert.equal(restoredMembership.get(wingB.id), 'sg06_port_wing');
assert.equal(restoredMembership.mutations, 1, 'only the reassigned pilot needs a new binding after restore');
assert.deepEqual([...restoredMembership.keys()], [...countedEntitySquads.keys()]);

assert.throws(() => {
  const duplicateStack = new AICoreBrain({
    seed: 1,
    ports: {
      sensors: helpers.aiSensors,
      roster: { listSquads: () => [{ ...rosterA[0], members: [rosterA[0].members[0], rosterA[0].members[0]] }] },
      actions: noopActions(),
      maneuver: { request: () => true },
    },
  });
  duplicateStack.update(0, authoredEnvelope());
}, /appears in more than one squad/, 'SG-06 brain should reject duplicate roster membership');

// Only measured craft publish a post-solve thruster receipt.
requestPhysicsTelemetry(wingA);
await ensureSg02Ready(harness);
const grid = harness.publishStepQuery();
const beforeRefits = grid.counts.refits;
harness.physics.update(DT, state);
assert.equal(grid.counts.refits - beforeRefits, 1,
  'rapier-dynamic should refit the published step grid once after native motion');
const query = helpers.queryRadius(wingA.pos, 260);
assert(query.some((entity) => entity.id === player.id),
  'helper radius queries should find nearby entities');

wingA.pos.x = 0;
wingA.pos.z = 0;
wingA.vel.x = 0;
wingA.vel.z = 0;
wingA.rot = 0;
wingA.angVel = 0;
wingA.data.intent = null;
harness.flight.update(DT, state);
const request = {
  version: AI_CONTRACT_VERSION,
  entityId: wingA.id,
  tick: state.tick,
  kind: 'intercept',
  forceLocal: { forward: 1, right: 0.25 },
  torqueYaw: 0.5,
  boost: false,
  brake: false,
  targetHeading: 0.5,
  horizonTicks: 45,
  trajectory: [{ x: 80, z: 12, tick: state.tick + 45 }],
  reason: 'sg06_production_port_fixture',
};
assert.equal(helpers.aiManeuver.request(request), true, 'SG-06 maneuver port should accept when SG-02 is ready');
harness.aiPorts.update(DT, state);
assert.equal(wingA.pos.x, 0, 'aiManeuver should not move entities before physics consumes the command');
assert.equal(wingA.vel.x, 0, 'aiManeuver should not mutate velocity directly');
harness.physics.update(DT, state);
const telemetry = readPhysicsTelemetry(wingA);
assert(telemetry, 'SG-02 should publish telemetry after consuming an AI maneuver');
assert.equal(telemetry.mode, 'rapier-dynamic', 'AI maneuver should flow through the rapier-dynamic owner');
assert(telemetry.force.x > 0, 'AI maneuver should apply positive forward force through SG-02');
assert(telemetry.torque.y > 0, 'AI maneuver should apply yaw torque through SG-02');
assert(wingA.pos.x > 0, 'craft should move only after the SG-02 physics step');
assert.equal(harness.aiPorts.inspect().flushedManeuvers > 0, true, 'aiPorts diagnostics should report flushed maneuvers');

const customHarness = makeHarness({ backend: 'custom' });
const customShip = customHarness.helpers.spawnEntity(makeShipSpec({ team: 1, x: 0, factionId: 'faction_scn', ai: { squadId: 'custom' } }));
customHarness.state.playerId = 0;
assert.equal(customHarness.helpers.aiManeuver.request({ ...request, entityId: customShip.id }), false,
  'AI maneuver must fail closed outside rapier-dynamic');
assert.equal(customShip.data.intent, undefined, 'AI maneuver must not fall back to legacy intent');
customHarness.aiPorts.update(DT, customHarness.state);
customHarness.physics.update(DT, customHarness.state);
assert.equal(readPhysicsTelemetry(customShip), null, 'custom backend must not produce SG-02 telemetry');
assert.equal(customShip.pos.x, 0, 'custom-backend rejected maneuver should not move the craft');

disposeHarness(customHarness);
disposeHarness(harness);

console.log('SG-06 production port checks OK');

function makeHarness({ backend }) {
  const state = createGameState(0x4706);
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = backend;
  const bus = createBus();
  const helpers = {};
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  const runtime = {
    state,
    bus,
    helpers,
    ctx,
    core: Object.create(core),
    physics: Object.create(physics),
    flight: Object.create(flight),
    aiPorts: Object.create(aiPorts),
    kernel: null,
    publishStepQuery() {
      return buildStepSpatialQuery(state);
    },
  };
  runtime.core.init(ctx);
  runtime.physics.init(ctx);
  runtime.aiPorts.init(ctx);
  runtime.flight.init(ctx);
  return runtime;
}

async function ensureSg02Ready(harness) {
  harness.physics.update(DT, harness.state);
  if (harness.physics._sg02Init) await harness.physics._sg02Init;
  harness.physics.update(DT, harness.state);
  assert(harness.physics._sg02, 'SG-02 owner should initialize for production port fixture');
  assert.equal(harness.state.physicsRuntime.diagnostics.sg02Ready, true, 'physics diagnostics should mark SG-02 ready');
}

function makeShipSpec({ team, x, factionId, ai = null }) {
  return {
    type: 'ship',
    alive: true,
    collides: true,
    radius: 12,
    mass: 32,
    thrust: 90,
    turnRate: 3,
    drag: 1.2,
    maxSpeed: 140,
    pos: { x, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    team,
    factionId,
    hull: 150,
    hullMax: 150,
    armorHp: 40,
    armorMax: 40,
    armorFlat: 2,
    shield: 60,
    shieldMax: 60,
    cap: 100,
    capMax: 100,
    capRegen: 8,
    flightModel: { inertia: 88 },
    data: ai ? {
      ai,
      weapons: [{ id: 'wpn_fixture', projSpeed: 360 }],
      combatProfileId: 'combat_profile_standard_ship',
    } : {
      combatProfileId: 'combat_profile_standard_ship',
    },
  };
}

function poisonHiddenState(state, entity) {
  // `state.player` is sim-owned GameState (gameState.js), not hidden presentation state —
  // activityRuntime's mining pin legitimately reads state.player.miningTargetId (D173).
  // A null record keeps guarded reads honest and still turns an unguarded `player.x`
  // dereference into a failure.
  Object.defineProperty(state, 'player', {
    configurable: true,
    enumerable: true,
    value: null,
    writable: true,
  });
  Object.defineProperty(state, 'render', {
    configurable: true,
    enumerable: true,
    get() { throw new Error('renderer state read'); },
  });
  Object.defineProperty(entity.data, 'privateMissionState', {
    configurable: true,
    enumerable: true,
    get() { throw new Error('private entity data read'); },
  });
}

function assertFrameWhitelist(frame) {
  assertExactKeys(frame, ['contacts', 'events', 'self', 'tick'], 'SensorFrame');
  // `tumbling` (INF-021) and `recovering` (INF-027) are intentional additions: aiPorts stamps both
  // from live tumble status, contracts.js normalizes them, and maneuver planning relents while
  // `self.tumbling` so a decontrolled ship drifts instead of fighting the yank.
  // `aimProjectileSpeed` (SF-050) is an intentional addition: aiPorts stamps the fastest
  // aim-following mount's real bolt speed, contracts.js normalizes it, and combatDoctrine's
  // committed-corridor forecast leads with it so the telegraphed line and the volley agree.
  // `woundedFallbackSpent` is an intentional addition: the doctrine runtime rebuilds empty on
  // save:loaded, so the spent latch is mirrored onto serialized ai state and re-exposed here
  // for the doctrine's own read of it.
  // `occupantGeneration` (NXI-049) is an intentional addition: aiPorts stamps the live occupant
  // token so a squad never follows a ship that reused a dead leader's entity id.
  // `turretsLost`/`turretPhaseEdges` (FB-018/019/020, landed in 183b91a57) are intentional
  // additions: aiPorts stamps the live mount-loss count and phase edges from
  // combat/turretSubsystems.js, contracts.js normalizes both, and combatDoctrine's mount-loss
  // phase planner reads exactly these to shift doctrine phases as turrets die.
  assertExactKeys(frame.self, [
    'activity', 'aimProjectileSpeed', 'arenaPursuit', 'bodyDodge', 'bodyDodgeTier', 'capabilities', 'cargoBand', 'combatDoctrineId', 'disabled', 'energyFraction',
    'factionBehavior', 'heatFraction', 'hullFraction', 'id', 'mobilityBand', 'moraleImmune', 'occupantGeneration', 'operationalMassBand', 'pos', 'radius',
    'ramAuthorized', 'recovering', 'roe', 'rot', 'subsystemFractions', 'swarmSpecialistKind', 'swarmWardTargetId', 'team', 'tetherabilityBand', 'tethered', 'tumbling', 'turretPhaseEdges', 'turretsLost', 'vel',
    'woundedFallbackSpent',
  ], 'SensorFrame.self');
  assert.ok(['fodder', 'light', 'medium', 'heavy', 'capital'].includes(frame.self.bodyDodgeTier));
  assert.equal(frame.self.bodyDodge, ['light', 'medium'].includes(frame.self.bodyDodgeTier));
  // A bounded timing hint for three Swarm cohort specialists, never an entity/data reference.
  assert.ok([null, 'warden', 'jackal', 'anchor'].includes(frame.self.swarmSpecialistKind));
  assert.ok(frame.self.swarmWardTargetId === null || Number.isSafeInteger(frame.self.swarmWardTargetId));
  assertExactKeys(frame.self.pos, ['x', 'z'], 'SensorFrame.self.pos');
  assertExactKeys(frame.self.vel, ['x', 'z'], 'SensorFrame.self.vel');
  if (frame.self.activity) {
    assertExactKeys(frame.self.activity, [
      'anchor', 'deadlineTick', 'encounterId', 'kind', 'leashRadius', 'preferredRange',
      'reason', 'routeId', 'startedTick', 'targetId',
    ], 'SensorFrame.self.activity');
    if (frame.self.activity.anchor) assertExactKeys(frame.self.activity.anchor, ['x', 'z'], 'SensorFrame.self.activity.anchor');
  }
  for (const contact of frame.contacts) {
    assertExactKeys(contact, [
      'alive', 'attachmentId', 'classification', 'confidence', 'disabled', 'exposed', 'id', 'kind',
      'cargoBand', 'hostile', 'massClass', 'mobilityBand', 'objectiveValue', 'operationalMassBand',
      'ownedBySelf', 'ownerId', 'planarRadius', 'pos', 'radius', 'sourceSocketId', 'tags', 'targetId',
      'targetSocketId', 'team', 'tetherabilityBand', 'tethered', 'threat', 'tumbling', 'valid', 'vel', 'visible',
      // `tumbling` (SFQ-B045, landed in 8d965f4a0) is an intentional addition: aiPorts stamps the
      // live tumble status on contacts, contracts.js normalizes it, and reflexes.js reads exactly
      // this field so pilots can dodge a thrown body instead of treating it as cover.
      // `planarRadius` is the MEASURED steering clearance - the radius the collider physics
      // actually builds, which differs from the gameplay `radius` for a fixed solid carrying a
      // measured planar skin (aiPorts.steeringPlanarRadius -> modelTruthPlanarRadius). maneuver.js
      // bodyRadius() reads exactly this field, so it is the AI's own steering contract, not a leak
      // of entity internals: it is a number, it is derived from published model-truth data, and
      // withholding it would make every AI ship steer by the wrong radius. It is still bounded by
      // this whitelist - any NEW key on a contact still fails the row.
    ], 'SensorFrame.contact');
    assertExactKeys(contact.pos, ['x', 'z'], 'SensorFrame.contact.pos');
    assertExactKeys(contact.vel, ['x', 'z'], 'SensorFrame.contact.vel');
  }
  for (const event of frame.events) {
    assertExactKeys(event, ['magnitude', 'sourceId', 'tags', 'targetId', 'type'], 'SensorFrame.event');
  }
}

function assertExactKeys(value, keys, label) {
  assert.deepEqual(Object.keys(value).sort(), keys.slice().sort(), `${label} should expose only the SG-06 whitelist`);
}

function assertNoForbiddenKeys(value) {
  const forbidden = new Set(['camera', 'data', 'entity', 'mesh', 'player', 'render', 'state', 'ui', 'view']);
  visit(value, (node) => {
    if (!node || typeof node !== 'object') return;
    for (const key of Object.keys(node)) {
      assert.equal(forbidden.has(key), false, `forbidden key leaked through SG-06 port: ${key}`);
    }
  });
}

function visit(value, fn, seen = new Set()) {
  if (!value || typeof value !== 'object' || seen.has(value)) return;
  seen.add(value);
  fn(value);
  for (const item of Array.isArray(value) ? value : Object.values(value)) visit(item, fn, seen);
}

function assertUniqueRosterMembers(roster) {
  const seen = new Set();
  for (const squad of roster) {
    for (const member of squad.members) {
      const key = String(member.id);
      assert.equal(seen.has(key), false, `duplicate roster member ${key}`);
      seen.add(key);
    }
  }
}

function combatRuntime(state, entityId) {
  const runtime = state.combat && state.combat.entities && state.combat.entities[String(entityId)];
  assert(runtime, `expected SG-03 combat runtime for entity ${entityId}`);
  return runtime;
}

function roleMap(result) {
  const out = {};
  for (const squad of result.squads) {
    for (const directive of squad.directives) out[`${directive.squadId}:${directive.memberId}`] = directive.role;
  }
  return out;
}

function noopActions() {
  return Object.freeze({
    list() { return Object.freeze([]); },
    canStart() { return { ok: false, reason: 'no_actions_in_port_fixture' }; },
    start() { return null; },
    status() { return 'failed'; },
    interrupt() { return false; },
  });
}

function authoredEnvelope() {
  return { threatEnvelope: { min: 0.16, max: 0.76 } };
}

function disposeHarness(harness) {
  if (harness.kernel && typeof harness.kernel.dispose === 'function') harness.kernel.dispose();
  if (harness.physics && typeof harness.physics._disableSg02DynamicAuthority === 'function') {
    harness.physics._disableSg02DynamicAuthority();
  }
}

function createBus() {
  const listeners = new Map();
  return {
    on(event, fn) {
      let set = listeners.get(event);
      if (!set) listeners.set(event, set = new Set());
      set.add(fn);
      return () => set.delete(fn);
    },
    emit(event, payload) {
      for (const fn of [...(listeners.get(event) || [])]) fn(payload, event);
    },
    queue(event, payload) {
      this.emit(event, payload);
    },
    flush() {},
  };
}
