import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { cloak, engageEntityCloak } from '../src/systems/cloak.js';

// A01: shared sensor facts are computed once per published view while cloak,
// hostility and range stay observer-relative, and pooled sensor rows never
// publish a previous observer's identity after slot reuse. Drives the real
// aiPorts producer (liveFramesFor / frameFor) — no fabricated sensor fields.
function encounter(t) {
  const sim = createSimulation({ seed: 51, systems: [aiPorts, cloak], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.timeScale = 1;
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 5000, z: 5000 }, vel: { x: 0, z: 0 } });
  state.playerId = player.id;
  const A = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: { ai: {} } });
  // Team 1 is the canonical hostile team production spawns use (enemySpawnSpec).
  // Team 2 is never hostile in isHostileForAI (engagementAuthority:510-511), so a
  // team-2 observer would read every mismatch as friendly.
  const B = sim.spawn({ type: 'ship', team: 1, pos: { x: 120, z: 0 }, data: { ai: {} } });
  // Cloaked hull: 100 WU from A (outside its 60 WU detection ring), 20 WU from B.
  const T = sim.spawn({ type: 'ship', team: 2, pos: { x: 100, z: 0 }, data: { ai: {} } });
  engageEntityCloak(T, 60);
  const U = sim.spawn({ type: 'ship', team: 0, pos: { x: 180, z: 0 }, data: { ai: {} } });
  const F = sim.spawn({ type: 'ship', team: 2, pos: { x: 2200, z: 0 }, data: { ai: {} } });
  state.tick = 10;
  return { sim, state, sensors: sim.helpers.aiSensors, A, B, T, U, F };
}

const shipRows = frame => (frame?.contacts || [])
  .filter(c => c.kind === 'ship')
  .map(c => [c.id, c.hostile === true, c.visible !== false, c.pos?.x, c.pos?.z]);
const rowFor = (rows, id) => rows.find(r => r[0] === id);

test('shared facts once per view, observer-relative visibility, pooled-row invalidation on reuse', t => {
  const { sim, state, sensors, A, B, T, U, F } = encounter(t);
  const inspect = () => sim.helpers.inspectAIPorts();

  // Two observers, different visibility: T is hidden from A by cloak range but
  // visible to B; U is friendly to A and hostile to B; F is out of sensor range.
  const d0 = inspect();
  const frames = sensors.liveFramesFor([A.id, B.id], 10, { ephemeral: true });
  assert.equal(frames.size, 2);
  const projA = shipRows(frames.get(A.id));
  const projB = shipRows(frames.get(B.id));
  assert.equal(rowFor(projA, T.id), undefined, 'cloaked hull outside A detection ring is absent for A');
  assert.deepEqual(rowFor(projB, T.id)?.slice(0, 3), [T.id, false, true],
    'same hull is a visible friendly to B inside its ring');
  assert.equal(rowFor(projA, U.id)?.[1], false, 'U is friendly to A');
  assert.equal(rowFor(projB, U.id)?.[1], true, 'U is hostile to B: hostility is observer-relative');
  assert.equal(rowFor(projA, F.id), undefined, 'out-of-range hull absent for A');
  assert.equal(rowFor(projB, F.id), undefined, 'out-of-range hull absent for B');
  const d1 = inspect();
  assert.equal(d1.sensorFrames - d0.sensorFrames, 2, 'one frame read per requested observer');
  assert.equal(d1.contactBaseBuild - d0.contactBaseBuild, 4,
    'one base build per distinct body (A, B, T, U) shared across both observers');

  // Named batch reuses pooled entry 0 (which just served A as a live row).
  // Before the fix this published A's stale self/events on B's named frame.
  const namedB = sensors.liveFramesFor([B.id], 10, { ephemeral: true, namedIds: new Set([B.id]) }).get(B.id);
  assert.equal(namedB.self, null, 'named frame must not publish the previous pooled observer self');
  assert.equal(namedB.events, null, 'named frame must not publish the previous pooled observer events');
  assert.deepEqual(shipRows(namedB), shipRows(sensors.frameFor(B.id, 10)),
    'named ordered visible rows match the public frame for the same observer');
  const d2 = inspect();
  assert.equal(d2.sensorFrames - d1.sensorFrames, 1, 'one additional frame read for the named batch');
  assert.equal(d2.contactBaseBuild - d1.contactBaseBuild, 0,
    'same-tick repeat reads reuse shared base facts instead of rebuilding');

  // Later spawn joins the next published view; it was not in the captured rows.
  state.tick = 11;
  const V = sim.spawn({ type: 'ship', team: 0, pos: { x: 140, z: 0 }, data: { ai: {} } });
  assert.equal(rowFor(projB, V.id), undefined);
  const namedB2 = sensors.liveFramesFor([B.id], 11, { ephemeral: true, namedIds: new Set([B.id]) }).get(B.id);
  assert.deepEqual(rowFor(shipRows(namedB2), V.id)?.slice(0, 3), [V.id, true, true],
    'later spawn appears hostile-visible in the next view');
  assert.equal(namedB2.self, null);

  // Target dies and a new hull takes the same id: the published row must carry
  // the new occupant pose/team, with exactly one new base build for it.
  const tId = T.id;
  assert.equal(sim.helpers.removeEntity(tId, { immediate: true }), true);
  const T2 = sim.spawn({ type: 'ship', team: 0, pos: { x: 400, z: 0 }, data: { ai: {} } });
  assert.equal(T2.id, tId, 'fixture relies on entity id recycling for the reused slot');
  state.tick = 12;
  const d3 = inspect();
  const rowsB3 = shipRows(sensors.liveFramesFor([B.id], 12, { ephemeral: true }).get(B.id));
  assert.deepEqual(rowFor(rowsB3, tId), [tId, true, true, 400, 0],
    'recycled id publishes the new occupant, not the dead cloaked hull');
  const d4 = inspect();
  assert.equal(d4.sensorFrames - d3.sensorFrames, 1);
  assert.equal(d4.contactBaseBuild - d3.contactBaseBuild, 1, 'one base build for the new occupant only');

  // Observer dies and its slot is reused by a new hull: a named frame for the
  // new occupant must not publish the dead observer's pooled self/events.
  assert.equal(sim.helpers.removeEntity(A.id, { immediate: true }), true);
  const A2 = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 50 }, data: { ai: {} } });
  assert.equal(A2.id, A.id, 'fixture relies on entity id recycling for the observer slot');
  state.tick = 13;
  const namedA2 = sensors.liveFramesFor([A2.id], 13, { ephemeral: true, namedIds: new Set([A2.id]) }).get(A2.id);
  assert.equal(namedA2.self, null, 'recycled observer slot must not publish the dead observer self');
  assert.equal(namedA2.events, null);
});
