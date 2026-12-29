import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { flushStepSpatialCounters, stepSpatialCellSize } from '../src/core/spatialQuery.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { samplePilotFrames } from '../src/ai/core/worldView.js';
import { selectDoctrineTarget } from '../src/ai/combatDoctrine.js';
import { engageEntityCloak } from '../src/systems/cloak.js';

test('carried pilot turns stay ahead of new arrivals and overflow keeps roster order', () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({
    id: i, entity: { hull: 100, shield: 0 }, lastHull: 100, lastShield: 0,
    pendingThink: i >= 11, thinkSlot: 0, arch: { doctrineId: 'interceptor_flyby' },
  }));
  const brain = { doctrineRows: rows, sensorIds: [], lastStats: {}, records: new Map(rows.map(r => [r.id, r])) };
  const sensors = { liveFramesFor: ids => new Map(ids.map(id => [id, { id }])) };
  const turn = tick => [...samplePilotFrames(brain, sensors, tick).keys()];
  assert.deepEqual(turn(0), [11, 12, 13, 14, 15, 0, 1, 2, 3, 4, 5, 6]);
  rows[0].entity.hull -= 1;
  assert.deepEqual(turn(1), [7, 8, 9, 10, 0]);
});

test('fighter targeting retains cloak fixes and same-team threats while an escort sees its wards and a squad slot sees cover', t => {
  const sim = createSimulation({ seed: 37, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  const ship = x => sim.spawn({ type: 'ship', team: 1, pos: { x, z: 0 }, radius: 10,
    collides: true, data: { ai: { sensorRange: 300 } } });
  const fighter = ship(0), escort = ship(40), mate = ship(80), offender = ship(120);
  const rock = sim.spawn({ type: 'asteroid', pos: { x: 60, z: 40 }, radius: 12, collides: true });
  offender.data.ai.retaliationTargetId = fighter.id;
  sim.step();
  const rows = [fighter, escort].map((entity, i) => ({
    id: entity.id, entity, pendingThink: true, arch: { doctrineId: i ? 'escort_screen' : 'interceptor_flyby' },
  }));
  const brain = { doctrineRows: rows, sensorIds: [], lastStats: {}, records: new Map(rows.map(r => [r.id, r])) };
  const frames = samplePilotFrames(brain, helpers.aiSensors, state.tick, [mate.id]);
  const attack = frames.get(fighter.id);
  assert.equal(selectDoctrineTarget('interceptor_flyby', attack)?.id, offender.id);
  assert.ok(state.massline2.cloakTracks.get(fighter.id).has(mate.id));
  assert.ok(!attack.contacts.some(c => c.id === rock.id || c.id === mate.id));
  // An escort's doctrine reads its wards, not cover: its motor finds rocks itself. A squad slot reads everything.
  assert.ok(frames.get(escort.id).contacts.some(c => c.id === mate.id));
  assert.ok(!frames.get(escort.id).contacts.some(c => c.id === rock.id));
  assert.ok(frames.get(mate.id).contacts.some(c => c.id === rock.id));
  const full = helpers.aiSensors.liveFramesFor([fighter.id, escort.id], state.tick, { ephemeral: true });
  assert.equal(selectDoctrineTarget('interceptor_flyby', full.get(fighter.id))?.id, offender.id);
  assert.ok(full.get(fighter.id).contacts.some(c => c.id === mate.id));
});

test('a tracked ship cloaking just outside sensor range leaves a fading contact', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.mode = 'flight';
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 95, z: 0 }, radius: 12, collides: true });
  sim.step();
  const sensors = sim.helpers.aiSensors;
  const seen = sensors.frameFor(observer.id, state.tick).contacts.find(contact => contact.id === target.id);
  assert.ok(seen?.visible);
  target.pos.x = 105;
  engageEntityCloak(target, 40, 0.1);
  sim.runTicks(11);
  const ghost = sensors.frameFor(observer.id, state.tick).contacts.find(contact => contact.id === target.id);
  assert.ok(ghost, 'the last known contact remains after going dark');
  assert.equal(ghost.visible, false);
  assert.ok(ghost.confidence > 0 && ghost.confidence < seen.confidence);
  assert.equal(ghost.pos.x, seen.pos.x);
});

test('dense live batches retain a fading cloak contact beyond sensor range', (t) => {
  const sim = createSimulation({ seed: 4242, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const state = sim.state;
  state.mode = 'flight';
  const observer = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const wing = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 10 }, radius: 12, collides: true, data: { ai: { sensorRange: 100 } } });
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 95, z: 0 }, radius: 12, collides: true });
  for (let i = 0; i < 100; i++) sim.spawn({ type: 'asteroid', pos: { x: 3000 + i * 20, z: 3000 }, radius: 8, collides: true });
  sim.step();
  const sensors = sim.helpers.aiSensors;
  const ids = [observer.id, wing.id];
  const read = () => sensors.liveFramesFor(ids, state.tick, { ephemeral: true }).get(observer.id).contacts.find(contact => contact.id === target.id);
  const seen = { ...read() };
  assert.equal(seen.visible, true);
  target.pos.x = 105;
  engageEntityCloak(target, 40, 0.1);
  sim.runTicks(11);
  const ghost = read();
  assert.ok(ghost, 'the last known contact remains after going dark');
  assert.equal(ghost.visible, false);
  assert.ok(ghost.confidence > 0 && ghost.confidence < seen.confidence);
  assert.equal(ghost.pos.x, seen.pos.x);
  assert.ok(sim.helpers.inspectAIPorts().sensorBatches >= 2, 'the dense live batch was used');
});

test('a split wing crossing a cell edge keeps cloak detection and last fixes per pilot', t => {
  const sim = createSimulation({ seed: 42, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  sim.step();
  const edge = stepSpatialCellSize(state);
  const pilot = x => sim.spawn({ type: 'ship', team: 2, pos: { x, z: 0 }, radius: 8,
    collides: true, data: { ai: { sensorRange: 100 } } });
  const left = pilot(edge - 1), right = pilot(edge + 1), far = pilot(edge + 1800);
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: edge + 25, z: 0 }, radius: 8, collides: true });
  const ids = [far.id, right.id, left.id];
  function read() {
    sim.step();
    const frames = helpers.aiSensors.liveFramesFor(ids, state.tick, { ephemeral: true });
    return [left, right, far].map(ship => frames.get(ship.id).contacts
      .filter(c => c.id === target.id).map(c => [c.visible, c.pos.x]));
  }
  assert.deepEqual(read(), [[[true, edge + 25]], [[true, edge + 25]], []]);
  target.pos.x = edge + 40;
  engageEntityCloak(target, 40, state.simTime);
  assert.deepEqual(read(), [[[false, edge + 25]], [[true, edge + 40]], []]);
  left.pos.x = edge + 1;
  right.pos.x = edge - 1;
  target.pos.x = edge + 41;
  assert.deepEqual(read(), [[[true, edge + 41]], [[false, edge + 40]], []]);
  assert.ok(helpers.inspectAIPorts().sensorSplits > 0);
});

// SIM-32: a wing split across three far-apart clusters gathers once per
// occupied cell group. Ordered output must match individual queries exactly
// through cloak fade, reveal and same-tick death, with fewer broad queries.
test('a three-cluster split wing batch matches individual queries with fewer broad visits', t => {
  const sim = createSimulation({ seed: 7, systems: [aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  sim.step();
  const pilot = (x) => sim.spawn({ type: 'ship', team: 2, pos: { x, z: 0 }, radius: 8,
    collides: true, data: { ai: { sensorRange: 100 } } });
  const a1 = pilot(-15), a2 = pilot(15);
  const b1 = pilot(5985), b2 = pilot(6015);
  const c1 = pilot(11985), c2 = pilot(12015);
  const rockA = sim.spawn({ type: 'asteroid', pos: { x: 40, z: 0 }, radius: 10, collides: true });
  sim.spawn({ type: 'asteroid', pos: { x: 6040, z: 0 }, radius: 10, collides: true });
  sim.spawn({ type: 'asteroid', pos: { x: 12040, z: 0 }, radius: 10, collides: true });
  // Bodies in the gaps: an unbatched union disc would visit every one.
  for (let x = 1000; x <= 11000; x += 1000) {
    sim.spawn({ type: 'asteroid', pos: { x, z: 300 }, radius: 8, collides: true });
  }
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 5960, z: 0 }, radius: 8, collides: true });
  const ids = [c2.id, a1.id, b2.id, c1.id, a2.id, b1.id];
  const sensors = helpers.aiSensors;
  const simplify = (contacts) => contacts.map(c => [c.id, c.kind, c.visible, c.pos.x, c.pos.z, c.confidence]);
  const readBoth = () => {
    const batch = sensors.liveFramesFor(ids, state.tick, { ephemeral: true });
    for (const id of ids) {
      // The live individual path is the oracle: live frames keep body order,
      // while the public frameFor additionally sorts by contactOrder.
      assert.deepEqual(simplify(batch.get(id).contacts), simplify(sensors.liveFrameFor(id, state.tick).contacts),
        `batch frame for ${id} matches its individual query`);
    }
    return batch;
  };
  const flush = () => {
    let snap = null;
    flushStepSpatialCounters(state, { recordSpatialQuery(c) { snap = { queries: c.queries, candidates: c.candidates }; } });
    return snap;
  };
  flush();
  const batch = sensors.liveFramesFor(ids, state.tick, { ephemeral: true });
  const batchCounts = flush();
  for (const id of ids) sensors.liveFrameFor(id, state.tick);
  const indivCounts = flush();
  assert.equal(batchCounts.queries, 3, 'one broad query per occupied cluster');
  assert.equal(indivCounts.queries, 6, 'one broad query per individual pilot');
  assert.ok(batchCounts.candidates <= indivCounts.candidates,
    `batch visits ${batchCounts.candidates} candidates, individual queries ${indivCounts.candidates}`);
  assert.deepEqual(simplify(batch.get(a1.id).contacts), simplify(sensors.liveFrameFor(a1.id, state.tick).contacts));
  // The rock threatens the first cluster only; no pilot borrows another's picture.
  assert.ok(batch.get(a1.id).contacts.some(c => c.id === rockA.id));
  assert.ok(!batch.get(b1.id).contacts.some(c => c.id === rockA.id));
  assert.ok(helpers.inspectAIPorts().sensorSplits > 0);

  // Cloak: b1 sits inside the 40 WU detection ring and keeps the live hull;
  // b2 loses sight and keeps only the fading fix at the last seen position.
  engageEntityCloak(target, 40, state.simTime);
  sim.runTicks(11);
  const cloaked = readBoth();
  const b1Hit = cloaked.get(b1.id).contacts.find(c => c.id === target.id);
  const b2Hit = cloaked.get(b2.id).contacts.find(c => c.id === target.id);
  assert.equal(b1Hit.visible, true);
  assert.equal(b2Hit.visible, false);
  assert.equal(b2Hit.pos.x, 5960);

  // Reveal (scan burn): the ring no longer hides the hull from anyone.
  target.data.cloak.revealUntil = state.simTime + 60;
  const revealed = readBoth();
  assert.equal(revealed.get(b2.id).contacts.find(c => c.id === target.id).visible, true);

  // Same-tick death: nothing dead stays on any pilot's picture.
  rockA.alive = false;
  target.alive = false;
  const afterDeath = readBoth();
  for (const id of ids) {
    assert.ok(!afterDeath.get(id).contacts.some(c => c.id === rockA.id || c.id === target.id));
  }
});
