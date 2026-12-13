import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { engageEntityCloak } from '../src/systems/cloak.js';
import { PerceptionMemory } from '../src/ai/perception.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';

function makeSim() {
  const sim = createSimulation({ seed: 777, systems: [aiPorts] });
  const state = sim.state;
  state.mode = 'flight';
  return sim;
}

function observer(sim, x, z) {
  return sim.spawn({
    type: 'ship', team: 2, pos: { x, z }, radius: 12, collides: true,
    data: { ai: { sensorRange: 300 } },
  });
}

function ship(sim, x, z, team = 3) {
  return sim.spawn({ type: 'ship', team, pos: { x, z }, radius: 12, collides: true });
}

function fillers(sim) {
  for (let i = 0; i < 100; i++) {
    sim.spawn({ type: 'asteroid', pos: { x: 5000 + i * 20, z: 5000 }, radius: 8, collides: true });
  }
}

function snapshotFrames(frames) {
  const out = new Map();
  for (const [id, frame] of frames) out.set(id, structuredClone(frame.contacts));
  return out;
}

function sortedPlain(contacts) {
  return [...contacts].sort((a, b) => {
    const ak = `${a.kind}|${a.id}`, bk = `${b.kind}|${b.id}`;
    return ak < bk ? -1 : (ak > bk ? 1 : 0);
  });
}

test('compact pack keeps one shared query and identical live contacts', (t) => {
  const sim = makeSim();
  t.after(() => sim.dispose());
  const state = sim.state;
  const a = observer(sim, 0, 0);
  const b = observer(sim, 0, 10);
  ship(sim, 150, 0);
  ship(sim, -120, 30);
  ship(sim, 10, 150, 2);
  sim.spawn({ type: 'asteroid', pos: { x: 200, z: 0 }, radius: 8, collides: true });
  fillers(sim);
  sim.step();

  const sensors = sim.helpers.aiSensors;
  const splitsBefore = sim.helpers.inspectAIPorts().sensorSplits ?? 0;
  const batch = snapshotFrames(sensors.liveFramesFor([a.id, b.id], state.tick, { ephemeral: true }));
  assert.equal(sim.helpers.inspectAIPorts().sensorSplits ?? 0, splitsBefore,
    'a compact pack must not pay for a split');

  for (const id of [a.id, b.id]) {
    const single = structuredClone(sensors.liveFrameFor(id, state.tick).contacts);
    assert.deepEqual(batch.get(id), single, `observer ${id} batch contacts match the single fallback, order included`);
  }
});

test('widely separated wings split and reproduce the union-wide contacts exactly', (t) => {
  const sim = makeSim();
  t.after(() => sim.dispose());
  const state = sim.state;
  const a1 = observer(sim, 0, 0);
  const a2 = observer(sim, 0, 10);
  const b1 = observer(sim, 20000, 0);
  const b2 = observer(sim, 20000, 10);
  ship(sim, 150, 0);
  ship(sim, -100, 20);
  ship(sim, 20150, 0);
  ship(sim, 19900, -40);
  const midpoint = ship(sim, 10000, 0);
  sim.spawn({ type: 'asteroid', pos: { x: 200, z: 0 }, radius: 8, collides: true });
  fillers(sim);
  sim.step();

  const sensors = sim.helpers.aiSensors;
  const idsA = [a1.id, a2.id];
  const idsB = [b1.id, b2.id];
  const oracleA = snapshotFrames(sensors.liveFramesFor(idsA, state.tick, { ephemeral: true }));
  const oracleB = snapshotFrames(sensors.liveFramesFor(idsB, state.tick, { ephemeral: true }));
  const splitsBefore = sim.helpers.inspectAIPorts().sensorSplits ?? 0;
  assert.equal(splitsBefore, 0, 'each compact wing alone uses the union query');

  const full = snapshotFrames(sensors.liveFramesFor([...idsA, ...idsB], state.tick, { ephemeral: true }));
  assert.equal(sim.helpers.inspectAIPorts().sensorSplits ?? 0, splitsBefore + 1,
    'the separated wings take the split batch');

  for (const id of idsA) assert.deepEqual(full.get(id), oracleA.get(id), `wing A observer ${id} unchanged by the split`);
  for (const id of idsB) assert.deepEqual(full.get(id), oracleB.get(id), `wing B observer ${id} unchanged by the split`);
  for (const contacts of full.values()) {
    assert.ok(!contacts.some((contact) => contact.id === midpoint.id),
      'the midpoint hull is within no sensor range and stays absent');
  }

  // Single-member fallback (urgent refresh shape): same contact set, same fields.
  const single = structuredClone(sensors.liveFrameFor(a1.id, state.tick).contacts);
  assert.deepEqual(sortedPlain(full.get(a1.id)), sortedPlain(single));
});

test('split wings preserve a distant fading cloak track in the original order', (t) => {
  const sim = makeSim();
  t.after(() => sim.dispose());
  const state = sim.state;
  state.runtime = {
    ...state.runtime,
    features: { ...state.runtime?.features, massline2: { enabled: true, cloak: true } },
  };
  const a1 = observer(sim, 0, 0);
  const a2 = observer(sim, 0, 10);
  const b1 = observer(sim, 20000, 0);
  const b2 = observer(sim, 20000, 10);
  const tracked = ship(sim, 120, 0);
  const nearA = ship(sim, 250, 0);
  fillers(sim);
  sim.step();

  const sensors = sim.helpers.aiSensors;
  const idsA = [a1.id, a2.id];
  const idsB = [b1.id, b2.id];
  const all = [...idsA, ...idsB];
  const seen = structuredClone(sensors.liveFramesFor(all, state.tick, { ephemeral: true }).get(a1.id).contacts
    .find((contact) => contact.id === tracked.id));
  assert.ok(seen?.visible, 'wing A holds the live fix before the cloak engages');

  tracked.pos.x = 20120;
  engageEntityCloak(tracked, 40, state.simTime + 0.1);
  state.tick++;
  state.simTime += 0.2;

  const oracleA = snapshotFrames(sensors.liveFramesFor(idsA, state.tick, { ephemeral: true }));
  const oracleB = snapshotFrames(sensors.liveFramesFor(idsB, state.tick, { ephemeral: true }));
  const oracleGhost = oracleA.get(a1.id).find((contact) => contact.id === tracked.id);
  assert.ok(oracleGhost && oracleGhost.visible === false, 'the established track fades, it does not vanish');
  assert.equal(oracleGhost.pos.x, seen.pos.x, 'the ghost keeps the last real fix');
  assert.ok(oracleGhost.confidence > 0 && oracleGhost.confidence < seen.confidence);
  assert.ok(!oracleB.get(b1.id).some((contact) => contact.id === tracked.id),
    'wing B never held the track, so in-range-but-cloaked reads as absent there');

  const splitsBefore = sim.helpers.inspectAIPorts().sensorSplits ?? 0;
  const full = snapshotFrames(sensors.liveFramesFor(all, state.tick, { ephemeral: true }));
  assert.equal(sim.helpers.inspectAIPorts().sensorSplits ?? 0, splitsBefore + 1, 'the full batch splits');
  // A-only batches cannot see the far hull at all, so their ghost rides the tail loop;
  // the full union batch (and the split reproducing it) carries it in id order. The
  // contact set and fields must match exactly either way.
  for (const id of idsA) assert.deepEqual(sortedPlain(full.get(id)), sortedPlain(oracleA.get(id)), `wing A observer ${id} keeps every contact`);
  for (const id of idsB) assert.deepEqual(full.get(id), oracleB.get(id), `wing B observer ${id} unchanged by the split`);
  const ghostAt = full.get(a1.id).findIndex((contact) => contact.id === tracked.id);
  const nearAt = full.get(a1.id).findIndex((contact) => contact.id === nearA.id);
  assert.ok(ghostAt >= 0 && nearAt >= 0 && ghostAt < nearAt,
    'the fading track keeps its original id-order position ahead of the later live contact');

  // Memory sees the same picture from the split batch and from the single fallback.
  const batchFrameMemory = new PerceptionMemory({ freezeResults: true });
  const batchFrame = sensors.liveFramesFor(all, state.tick, { ephemeral: true }).get(a1.id);
  batchFrameMemory.observe(a1.id, batchFrame, state.tick);
  const singleMemory = new PerceptionMemory({ freezeResults: true });
  singleMemory.observe(a1.id, sensors.liveFrameFor(a1.id, state.tick), state.tick);
  assert.deepEqual(
    structuredClone(batchFrameMemory.snapshot(a1.id, state.tick).contacts),
    structuredClone(singleMemory.snapshot(a1.id, state.tick).contacts),
    'perception memory is identical whichever producer refreshes the hull',
  );

  // Empty refresh releases the retained scratch; the next split batch rebuilds it identically.
  assert.equal(sensors.liveFramesFor([], state.tick, { ephemeral: true }).size, 0);
  const again = snapshotFrames(sensors.liveFramesFor(all, state.tick, { ephemeral: true }));
  for (const id of all) assert.deepEqual(again.get(id), full.get(id), `observer ${id} identical after an empty refresh`);
});

test('ephemeral tether views refresh geometry and slack; owner-only fields stay owner-only', (t) => {
  const sim = makeSim();
  t.after(() => sim.dispose());
  const state = sim.state, sensors = sim.helpers.aiSensors;
  const owner = observer(sim, 0, 0), mate = observer(sim, 30, 20);
  const target = sim.spawn({ type: 'ship', team: 3, pos: { x: 120, z: 0 }, radius: 12, collides: true, data: { ai: { sensorRange: 300 } } });
  ensureCombatState(state);
  const created = createAttachmentService({ state, catalog: createCombatCatalog(), bus: sim.bus,
    helpers: { combatPhysics: { createAttachment: (input) => ({ id: input.attachmentId }) } } })
    .create({ defId: 'tether_standard', ownerId: owner.id, targetId: target.id,
      sourceWorld: { x: 0, z: 0 }, targetWorld: { x: 120, z: 0 } });
  assert.ok(created.ok, created.reason);
  const line = created.attachment;
  const ids = [owner.id, mate.id, target.id];
  const tethers = (contacts) => contacts.filter((c) => c.kind === 'tether');
  const check = (midX, slack) => {
    const batch = snapshotFrames(sensors.liveFramesFor(ids, state.tick, { ephemeral: true }));
    for (const id of ids) {
      const seen = tethers(batch.get(id));
      assert.equal(seen.length, 1, `observer ${id} sees the one line`);
      assert.deepEqual(seen, tethers(structuredClone(sensors.liveFrameFor(id, state.tick).contacts)),
        `observer ${id} batch matches single`);
      assert.deepEqual(seen[0].pos, { x: midX, z: 0 });
      assert.equal(seen[0].tags.includes('slack'), slack);
    }
    const [own, foreign, end] = ids.map((id) => tethers(batch.get(id))[0]);
    assert.deepEqual([own.ownedBySelf, own.exposed, own.tethered], [true, true, true]);
    assert.ok(own.tags.includes('owned_by_self') && !own.tags.includes('hostile'));
    assert.deepEqual([foreign.ownedBySelf, foreign.exposed, foreign.tethered], [false, false, false]);
    assert.deepEqual([end.ownedBySelf, end.exposed, end.tethered], [false, false, true]);
    assert.ok([foreign, end].every((c) => !c.tags.includes('owned_by_self') && c.tags.includes('massline')));
  };
  check(60, false);
  target.pos.x = 160; line.restLength = 220; state.tick++;
  check(80, true);
});
