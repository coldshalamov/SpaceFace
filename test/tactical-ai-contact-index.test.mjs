import test from 'node:test';
import assert from 'node:assert/strict';

import { ContactKind, makeTrustedSensorFrame, ManeuverKind } from '../src/ai/contracts.js';
import { ManeuverPlanner } from '../src/ai/maneuver.js';
import { PerceptionMemory } from '../src/ai/perception.js';
import { stepSpatialCellSize } from '../src/core/spatialQuery.js';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { engageEntityCloak } from '../src/systems/cloak.js';
import { updateAdventureSenses } from '../src/ai/adventureSenses.js';

test('a swap-pop and a synchronous reinforcement preserve list order for wing alerts', t => {
  const sim = createSimulation({ seed: 47, systems: [], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.playerId = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 } }).id;
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 3000, z: 0 } });
  const ship = x => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 },
    data: { ai: { archetype: 'pirate', perceptionRange: 900 } } });
  const mate = ship(1250);
  for (let i = 0; i < 15; i++) sim.spawn({ type: 'asteroid', pos: { x: 4000 + i, z: 0 } });
  const spotter = ship(850);
  sim.helpers.removeEntity(rock.id, { immediate: true });
  const seen = [];
  let reinforcement;
  sim.bus.on('ai:senseTransition', event => {
    seen.push([event.entityId, event.to]);
    if (event.entityId === spotter.id) reinforcement = ship(1650);
  });
  assert.equal(updateAdventureSenses(state, sim.bus), 3);
  assert.deepEqual(seen, [spotter, mate, reinforcement].map(e => [e.id, 'engaged']));
});

test('a replacement hull gets its own live sensor pose and tags when an ID recycles within a tick', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 } });
  const first = sim.spawn({ type: 'ship', team: 1, pos: { x: 120, z: 0 }, factionId: 'faction_free' });
  const find = () => sim.helpers.aiSensors.liveFrameFor(observer.id, sim.state.tick).contacts
    .find(contact => contact.id === first.id);
  assert.equal(find().pos.x, 120);
  assert.ok(find().tags.includes('faction_free'));
  sim.helpers.removeEntity(first.id, { immediate: true });
  const next = sim.spawn({ type: 'ship', team: 2, pos: { x: 265, z: 0 }, factionId: 'faction_scn' });
  assert.equal(next.id, first.id);
  const contact = find();
  assert.equal(contact.pos.x, 265);
  assert.equal(contact.team, 2);
  assert.ok(contact.tags.includes('faction_scn'));
  assert.ok(!contact.tags.includes('faction_free'));
});

test('a dense wing shares a hull fix while each observer keeps its own sight and remembered vectors', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  const listeners = [0, 130].map(x => sim.spawn({ type: 'ship', team: 2, pos: { x, z: 0 },
    collides: true, radius: 10, data: { ai: { sensorRange: 400 } } }).id);
  const courier = sim.spawn({ type: 'ship', team: 1, pos: { x: 200, z: 0 }, vel: { x: -20, z: 0 },
    collides: true, radius: 12, factionId: 'faction_free', mass: 55,
    data: { combat: { targetId: listeners[1] }, weapons: [{}], derived: { cargoMass: 0 } } });
  for (let i = 0; i < 100; i++) sim.spawn({ type: 'asteroid', collides: true,
    radius: 10, pos: { x: 900 + i, z: 100 } });
  sim.step();
  const read = () => {
    const frames = sim.helpers.aiSensors.liveFramesFor(listeners, state.tick);
    return listeners.map(id => frames.get(id).contacts.find(c => c.id === courier.id));
  };
  const [a, b] = read();
  assert.ok(sim.helpers.inspectAIPorts().sensorBatches > 0);
  assert.ok(a.confidence < b.confidence);
  assert.equal(a.pos, b.pos);
  assert.equal(a.vel, b.vel);
  assert.ok(a.tags.includes('armed'));
  courier.pos.x = 246;
  courier.vel.x = 12;
  courier.mass = 812;
  courier.data.derived.cargoMass = 42;
  courier.data.weapons.length = 0;
  courier.data.combat.targetId = listeners[0];
  sim.step();
  const [next] = read();
  assert.deepEqual([next.pos.x, next.vel.x, next.cargoBand, next.operationalMassBand, next.targetId],
    [246, 12, 'rich', 'capital', listeners[0]]);
  assert.ok(!next.tags.includes('armed'));
  assert.deepEqual([a.pos.x, a.vel.x, a.cargoBand, a.operationalMassBand, a.targetId],
    [200, -20, 'empty', 'medium', listeners[1]]);
  assert.ok(a.tags.includes('armed'));
});

test('attack pilots in a mixed wing keep the ordered standalone targets and cloak fades', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, helpers: { aiSensors } } = sim;
  const spawn = (type, team, x, data) => sim.spawn({ type, team, pos: { x, z: 0 }, radius: 10, data });
  const pilots = [0, 10, 20].map(x => spawn('ship', 1, x, { ai: { sensorRange: 800, forcePlayerTarget: true } }).id);
  const player = spawn('ship', 0, 90);
  state.playerId = player.id;
  const rock = spawn('asteroid', 0, 120);
  const drone = spawn('drone', 0, 150);
  spawn('pickup', 0, 170);
  const post = spawn('station', 0, 200, { swarmFortify: { schemaVersion: 1 } });
  const read = () => aiSensors.liveFramesFor(pilots, state.tick, { targetMask: 5 });
  for (const cloaked of [false, true]) {
    if (cloaked) {
      state.tick++;
      engageEntityCloak(drone, 25, state.simTime);
    }
    const mixed = read();
    assert.ok(mixed.get(pilots[1]).contacts.some(c => c.id === rock.id));
    for (const id of [pilots[0], pilots[2]]) {
      const actual = mixed.get(id).contacts;
      const solo = aiSensors.liveFramesFor([id], state.tick, { targetMask: 1 });
      assert.deepEqual(actual, solo.get(id).contacts);
      assert.deepEqual(actual.map(c => c.id), [player.id, drone.id, post.id]);
      assert.equal(actual[1].visible, !cloaked);
    }
  }
});

test('a small patrol shares the gather and keeps its own braking distance and ghost order', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers: { aiSensors } } = sim;
  const wing = [0, 200, 1100].map(x => sim.spawn({ type: 'ship', team: 2, radius: 12,
    pos: { x, z: 0 }, vel: { x: x === 200 ? 240 : 0, z: 0 }, data: { ai: { sensorRange: 800 } } }));
  const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 350, z: 0 }, radius: 10 });
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 710, z: 0 }, radius: 20 });
  const buoy = sim.spawn({ type: 'pickup', pos: { x: 440, z: 0 }, radius: 5 });
  const ids = wing.map(ship => ship.id);
  const read = () => aiSensors.liveFramesFor(ids, state.tick, { ephemeral: true });
  const first = read();
  assert.equal(sim.helpers.inspectAIPorts().sensorBatches, 1, 'a sparse sector shares one query');
  assert.ok(!first.get(ids[0]).contacts.some(c => c.id === rock.id));
  assert.ok(first.get(ids[1]).contacts.some(c => c.id === rock.id), 'the approaching hull brakes earlier');
  assert.ok(first.get(ids[2]).contacts.some(c => c.id === rock.id), 'radius counts at the range edge');
  // Straddle the two padded search discs even when the spatial grid is retuned.
  target.pos.x = Math.SQRT2 * (800 + stepSpatialCellSize(state)) + 100;
  engageEntityCloak(target, 40, 0.1);
  state.tick++;
  state.simTime = 0.3;
  const next = read();
  const contacts = id => next.get(id).contacts;
  assert.equal(contacts(ids[0]).at(-1).id, target.id, 'the far ghost follows the live buoy');
  assert.ok(contacts(ids[1]).findIndex(c => c.id === target.id)
    < contacts(ids[1]).findIndex(c => c.id === buoy.id), 'the nearer ghost retains body order');
  for (const id of ids) {
    const ghost = contacts(id).find(c => c.id === target.id);
    assert.equal(ghost.visible, false);
    assert.equal(ghost.pos.x, 350);
    assert.deepEqual(contacts(id), aiSensors.liveFrameFor(id, state.tick).contacts);
  }
});

test('live batches reuse contact bases without changing accepted contact order', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const observers = Array.from({ length: 6 }, (_, i) =>
    sim.spawn({ type: 'ship', team: 1, pos: { x: i * 8, z: 0 } }).id);
  const rocks = Array.from({ length: 12 }, (_, i) =>
    sim.spawn({ type: 'asteroid', team: 2, pos: { x: 48 + i * 7, z: 0 } }));
  const ports = sim.registry.get(aiPorts.name);
  const contactBaseFor = ports._contactBaseFor.bind(ports);
  let baseReads = 0;
  ports._contactBaseFor = (...args) => {
    baseReads++;
    return contactBaseFor(...args);
  };

  function checkBatch(ids, liveRocks, expectedReads) {
    const orderedIds = [...observers, ...liveRocks.map(rock => rock.id)];
    baseReads = 0;
    const frames = sim.helpers.aiSensors.liveFramesFor(ids, sim.state.tick, { ephemeral: true });
    assert.deepEqual([...frames.keys()], ids);
    for (const [id, frame] of frames) {
      assert.deepEqual(frame.contacts.map(contact => contact.id), orderedIds.filter(other => other !== id));
    }
    assert.equal(baseReads, expectedReads, 'only distinct uncached bodies need the base accessor');
    return frames;
  }

  checkBatch(observers, rocks, 18);
  checkBatch(observers.slice(2).reverse(), rocks, 0);
  sim.state.tick++;
  rocks[0].pos.x = 800;
  rocks[1].pos.z = 12;
  const frames = checkBatch(observers, rocks.slice(1), 17);
  assert.deepEqual(frames.get(observers[0]).contacts.find(contact => contact.id === rocks[1].id).pos,
    { x: 55, z: 12 });
});

// One contact path: the planner always indexes. A build happens once per perception revision;
// a same-revision re-plan reuses the retained index. Builds are counted by wrapping
// _contactIndexFor and reproducing its cache-hit condition (same array, tick, self, revision).
function countIndexBuilds(planner) {
  const counter = { calls: 0, builds: 0 };
  const orig = planner._contactIndexFor.bind(planner);
  planner._contactIndexFor = (perception, targetId) => {
    counter.calls++;
    const cached = perception && typeof perception === 'object'
      ? planner.contactIndexes.get(perception)
      : null;
    const hit = cached
      && cached.contacts === perception.contacts
      && cached.tick === perception.tick
      && cached.self === perception.self
      && cached.revision === perception.revision;
    if (!hit) counter.builds++;
    return orig(perception, targetId);
  };
  return counter;
}

test('the contact index builds once per perception revision and reuses within it', () => {
  const directive = makeDirective();
  const cases = [
    { kind: ManeuverKind.INTERCEPT, targetId: 2, reason: 'indexed_intercept' },
    { kind: ManeuverKind.ESCAPE_TETHER, targetId: null, reason: 'indexed_escape' },
    { kind: ManeuverKind.RETREAT, targetId: null, reason: 'indexed_retreat' },
  ];

  for (const [caseIndex, maneuver] of cases.entries()) {
    const perception = makePerception();
    const planner = new ManeuverPlanner({ seed: 47, config: {} });
    const counter = countIndexBuilds(planner);
    const plans = [];
    for (let tick = 0; tick < 6; tick++) {
      const behavior = { maneuver: { ...maneuver, formationSlot: directive.formation.slot } };
      plans.push(planner.plan({ tick, entityId: `pilot-${caseIndex}`, perception, behavior, directive }));
    }
    assert.equal(counter.builds, 1, `${maneuver.kind} builds once for an unchanging snapshot`);

    // A changed tick/self identity and revision invalidates the retained index exactly once.
    perception.tick = 6;
    perception.self = { ...perception.self, pos: { x: 4, z: 0 } };
    perception.revision = 2;
    const behavior = { maneuver: { ...maneuver, formationSlot: directive.formation.slot } };
    planner.plan({ tick: 6, entityId: `pilot-${caseIndex}`, perception, behavior, directive });
    assert.equal(counter.builds, 2, `${maneuver.kind} rebuilds only when the snapshot refreshes`);
    assert.ok(plans.every((plan) => plan && Array.isArray(plan.trajectory) && plan.trajectory.length === 0),
      `${maneuver.kind} emits the one-shape request (empty trajectory)`);
  }
});

test('fresh snapshots rebuild once per distinct sensor snapshot', () => {
  const directive = makeDirective();
  const planner = new ManeuverPlanner({ seed: 47, config: {} });
  const counter = countIndexBuilds(planner);
  const behavior = {
    maneuver: {
      kind: ManeuverKind.INTERCEPT,
      targetId: 2,
      formationSlot: directive.formation.slot,
      reason: 'fresh_snapshot_intercept',
    },
  };

  for (let tick = 0; tick < 6; tick++) {
    // The frozen PerceptionMemory shape: each observe publishes a new object and contact array,
    // while revision makes the live-snapshot contract explicit as well.
    const perception = makePerception(tick, tick + 1);
    planner.plan({ tick, entityId: 'fresh-pilot', perception, behavior, directive });
  }
  assert.equal(counter.builds, 6, 'each distinct sensor snapshot is indexed once');
});

test('snapshot revision invalidates a retained index after same-array replacement and reclassification', () => {
  const perception = makePerception(0, 1);
  const directive = makeDirective();
  const behavior = {
    maneuver: {
      kind: ManeuverKind.INTERCEPT,
      targetId: 2,
      formationSlot: directive.formation.slot,
      reason: 'in_place_reclassification',
    },
  };
  const planner = new ManeuverPlanner({ seed: 47, config: {} });
  const counter = countIndexBuilds(planner);

  const before = planner.plan({ tick: 0, entityId: 'replacement-pilot', perception, behavior, directive });

  // Same perception and contacts array, entry replaced in place: category membership and
  // position both change; a contacts-array identity sentinel alone is stale. contacts[1] is a
  // bystander (the maneuver's own intercept target is ignored in the obstacle lane).
  perception.contacts[1] = {
    ...perception.contacts[1],
    kind: ContactKind.WAYPOINT,
    pos: { x: 18, z: 0 },
    tags: ['solid'],
  };
  perception.revision = 2;

  const after = planner.plan({ tick: 1, entityId: 'replacement-pilot', perception, behavior, directive });
  assert.notDeepEqual(after.forceLocal, before.forceLocal,
    'the changed category and position must affect the resulting avoidance request');
  assert.equal(counter.builds, 2,
    'same-array mutation causes one explicit revision rebuild, not per-lane rescans');
});

test('retargeting a retained contact index still picks the first matching contact', () => {
  const perception = makePerception();
  perception.contacts.push({ ...perception.contacts[1], kind: ContactKind.WAYPOINT, pos: { x: -170, z: 50 } });
  const directive = makeDirective();
  const planner = new ManeuverPlanner({ seed: 47, config: {} });
  const counter = countIndexBuilds(planner);
  const twin = new ManeuverPlanner({ seed: 47, config: {} });

  for (const [tick, targetId] of [2, 3, 3, null, 999, 2].entries()) {
    const behavior = { maneuver: { kind: ManeuverKind.INTERCEPT, targetId } };
    const input = { tick, entityId: 'retarget-pilot', perception, behavior, directive };
    assert.deepEqual(planner.plan(input), twin.plan(input), `same-snapshot retarget stays deterministic at tick ${tick}`);
  }
  assert.equal(counter.builds, 1, 'retargeting reuses the one snapshot index');
});

test('live perception snapshots advance their revision for every accepted sensor batch', () => {
  const memory = new PerceptionMemory({ freezeResults: false });
  const frame = {
    self: {
      id: 'revision-pilot',
      team: 1,
      pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 },
      rot: 0,
    },
    contacts: [],
    events: [],
  };
  const first = memory.observe('revision-pilot', frame, 0);
  const firstRevision = first.revision;
  const second = memory.observe('revision-pilot', frame, 0);
  assert.equal(second, first, 'live perception retains one snapshot object');
  assert.equal(firstRevision, 1, 'the first accepted batch starts at revision one');
  assert.equal(second.revision, firstRevision + 1,
    'same-tick batches still invalidate indexes through the producer-owned revision');
});

test('live perception still expires unseen contacts when the current key set shrinks', () => {
  const memory = new PerceptionMemory({ freezeResults: false, memoryTicks: 1 });
  const frame = (contacts) => ({
    self: { id: 'expiry-pilot', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 },
    contacts,
    events: [],
  });
  const contact = (id) => ({ id, kind: 'ship', pos: { x: 50, z: 0 }, vel: { x: 0, z: 0 }, confidence: 1 });

  memory.observe('expiry-pilot', frame([contact('stale')]), 0);
  const current = memory.observe('expiry-pilot', frame([contact('current')]), 2);

  assert.deepEqual(current.contacts.map((row) => row.id), ['current'],
    'the skipped cleanup scan must still prune stale rows after a new key replaces an old one');
  assert.deepEqual([...memory.byEntity.get('expiry-pilot').contacts.keys()], ['ship|s:current']);
});

test('reused sensor rows refresh owned memory and preserve supplemental fields', t => {
  const sim = createSimulation({ seed: 47, systems: [aiPorts], updateOrder: [] });
  t.after(() => sim.dispose());
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 } });
  const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 120, z: 0 } });
  const memory = new PerceptionMemory({ freezeResults: false });
  const sensorFrame = tick => {
    sim.state.tick = tick;
    return sim.helpers.aiSensors.liveFramesFor([observer.id], tick, { ephemeral: true }).get(observer.id);
  };
  const frame = sensorFrame(0);
  const pooled = frame.contacts[0];
  // Simulate a row accepted from another normalized producer before the production refresh.
  const first = makeTrustedSensorFrame({ ...frame, contacts: [{ ...pooled, supplemental: 'authored' }] });
  const remembered = memory.observe(observer.id, first, 0).contacts[0];

  target.team = 2;
  target.pos.x = 250;
  target.vel.z = 12;
  const second = sensorFrame(1);
  assert.equal(second.contacts[0], pooled);
  assert.equal(remembered.pos.x, 120, 'refreshing sensor scratch leaves memory untouched until observation');
  const current = memory.observe(observer.id, second, 1).contacts[0];
  assert.equal(current, remembered);
  assert.deepEqual(current, {
    ...pooled, supplemental: 'authored', firstSeenTick: 0, lastSeenTick: 1,
    observedConfidence: pooled.confidence, ageTicks: 0,
  });
});

test('live perception keeps duplicate ordering and expires cold contacts across rewound observations', () => {
  const memory = new PerceptionMemory({ freezeResults: false });
  const frame = (contacts) => ({ self: { id: 'pilot' }, contacts, events: [] });
  const contact = (id, x, tags = []) => ({ id, kind: 'hazard', pos: { x, z: 0 }, confidence: 1, tags });
  const cold = contact('cold', 1, ['cold_dressing']);
  const reported = contact('reported', 2);
  const observe = (tick, ...contacts) => memory.observe('pilot', frame(contacts), tick).contacts;

  observe(0, cold, reported);
  const duplicate = observe(1, reported, contact('reported', 3));
  assert.deepEqual(duplicate.map(({ id, pos, firstSeenTick, lastSeenTick }) => [id, pos.x, firstSeenTick, lastSeenTick]),
    [['reported', 3, 0, 1]], 'duplicate keys count once and the last report wins');

  const reinserted = observe(4, cold, reported);
  assert.deepEqual(reinserted.map(({ id, firstSeenTick }) => [id, firstSeenTick]),
    [['reported', 0], ['cold', 4]], 'an expired key reenters at the end with its own sighting');

  observe(4, reported);
  assert.deepEqual(observe(4, reported).map(({ id }) => id), ['reported'], 'a same-tick omission expires cold geometry');
  observe(10, cold, reported);
  observe(3, cold, reported);
  const row = memory.byEntity.get('pilot').contacts.get('hazard|s:cold');
  assert.equal(row.lastSeenTick, 3, 'a rewind keeps the actual observation tick');

  // A remembered row can carry a future stamp after a rewind or on restore.
  // Ordinary contacts retain that observation until replaced or aged out.
  const future = contact('future', 5);
  const fading = { ...contact('fading', 6), confidence: 0.0799 };
  observe(10, future, cold, fading);
  observe(6, cold);
  assert.ok(memory.byEntity.get('pilot').contacts.has('hazard|s:fading'));
  assert.equal(observe(10, cold).find(({ id }) => id === 'future')?.lastSeenTick, 10);
  assert.ok(!memory.byEntity.get('pilot').contacts.has('hazard|s:fading'), 'revisiting a tick cannot mark an absent row as seen');
  assert.deepEqual(observe(11, reported).map(({ id }) => id), ['reported', 'future']);

  observe(12, cold, reported);
  const restored = memory.byEntity.get('pilot');
  restored.tick = 9;
  delete restored.observedThroughTick; // Restores carry contact stamps, without the runtime high-water mark.
  assert.deepEqual(observe(12, reported).map(({ id }) => id), ['reported', 'future']);
});

function makeDirective() {
  return {
    squadId: 'fixture',
    formation: {
      slot: { x: 0, z: 0 },
      velocity: { x: 0, z: 0 },
      bound: 170,
      breakFormation: true,
    },
  };
}

function makePerception(tick = 0, revision = 1) {
  return {
    tick,
    revision,
    self: {
      id: 1,
      team: 1,
      pos: { x: 0, z: 0 },
      vel: { x: 0, z: 0 },
      rot: 0,
      radius: 18,
      energyFraction: 1,
      heatFraction: 0,
      operationalMassBand: 'medium',
      activity: { kind: 'attack_run', reason: 'fixture' },
    },
    contacts: [
      {
        id: 2,
        kind: ContactKind.SHIP,
        team: 2,
        alive: true,
        radius: 24,
        pos: { x: 92, z: 0 },
        vel: { x: 0, z: 0 },
        threat: 0.8,
        confidence: 1,
        operationalMassBand: 'medium',
        tags: [],
      },
      {
        id: 3,
        kind: ContactKind.SHIP,
        team: 1,
        alive: true,
        radius: 16,
        pos: { x: 12, z: 8 },
        vel: { x: 0, z: 0 },
        threat: 0.1,
        confidence: 1,
        operationalMassBand: 'light',
        tags: [],
      },
      {
        id: 4,
        kind: ContactKind.HAZARD,
        team: null,
        alive: true,
        radius: 20,
        pos: { x: 50, z: 0 },
        tags: [],
      },
      {
        id: 5,
        kind: ContactKind.TETHER,
        team: 2,
        alive: true,
        radius: 2,
        pos: { x: 25, z: 10 },
        tags: ['massline'],
      },
      {
        id: 6,
        kind: ContactKind.WAYPOINT,
        team: null,
        alive: true,
        radius: 4,
        pos: { x: -30, z: -20 },
        tags: ['solid'],
      },
    ],
    events: [],
  };
}
