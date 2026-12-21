import test from 'node:test';
import { createSimulation } from '../src/core/sim.js';
import { createRubric } from '../src/systems/rubric.js';
import assert from 'node:assert/strict';
import { createRubricFixture } from '../tools/rubric/labRuntime.js';
import { RUBRIC_GLOBAL_ANCHOR as O } from '../src/systems/rubric.js';
import { freshRubricMemory } from '../src/data/rubric.js';

const f41Rec = { k: 'f41', c: 'l', s: 1, x: 'Hull F-41. Marked NOT CLEARED.', t: 1 };
const markRec = k => ({ k, c: 'o', s: 1, x: `${k}. Killed by another hull.`, t: 5 });
const memory = keys => ({ ...freshRubricMemory(), met: true, f41: true, witness: keys.length,
  told: ['hello', 'brief', 'f41'], marks: [f41Rec, ...keys.map(markRec)] });

/** Publish the production-shaped wrecks lane over a fixture and maintain it the way
 * coreSystem's append/remove do: push + bump on spawn, splice + bump on removal. */
function publishWreckLane(f) {
  const idx = { __spacefaceEntityIndexV1: true, ready: true, version: 0, laneEpoch: 0,
    laneVersions: Object.create(null), wrecks: [] };
  f.state.entityIndex = idx;
  const bump = () => { idx.laneVersions.wrecks = (idx.laneVersions.wrecks || 0) + 1; idx.version++; };
  for (const e of f.state.entityList) if (e?.alive && e.type === 'wreck') { idx.wrecks.push(e); bump(); }
  const spawn = f.helpers.spawnEntity;
  f.helpers.spawnEntity = spec => {
    const e = spawn(spec);
    if (e?.type === 'wreck') { idx.wrecks.push(e); bump(); }
    return e;
  };
  const remove = f.helpers.removeEntity;
  f.helpers.removeEntity = id => {
    const e = f.state.entities.get(id);
    remove(id);
    const i = e ? idx.wrecks.indexOf(e) : -1;
    if (i >= 0) { idx.wrecks.splice(i, 1); bump(); }
  };
  return idx;
}

const KEYS = ['aft_a', 'aft_b', 'aft_dup'];
const snapshot = f => ({
  keys: [...f.system._marks.keys()],
  marks: KEYS.map(k => {
    const m = f.system._marks.get(k);
    return m ? { x: m.pos.x, z: m.pos.z, rot: m.rot, vx: m.vel?.x ?? null, vz: m.vel?.z ?? null,
      targetId: m.data.targetId } : null;
  }),
});

function scenario(indexed) {
  const f = createRubricFixture(memory([...KEYS, 'aft_far']));
  const idx = indexed ? publishWreckLane(f) : null;
  const wA = f.addWreck({ x: O.x + 100, z: O.z + 100, vx: 5, markerId: 'aft_a', killerId: 7 });
  const wB = f.addWreck({ x: O.x - 80, z: O.z + 140, markerId: 'aft_b', killerId: 7 });
  f.addWreck({ x: O.x + 300, z: O.z - 100, markerId: 'aft_dup', killerId: 7 });
  const dup2 = f.addWreck({ x: O.x + 320, z: O.z - 100, markerId: 'aft_dup', killerId: 7 });
  f.run(2);
  const snaps = [];
  for (let i = 1; i <= 30; i++) {
    wA.pos.x = O.x + 100 + i * 3; wA.pos.z = O.z + 100 - i; wA.vel.x = 5; wA.vel.z = -2; wA.rot = i * 0.1;
    wB.pos.x = O.x - 80 - i * 2; wB.pos.z = O.z + 140 + i; wB.vel.x = -4; wB.vel.z = 1; wB.rot = -i * 0.05;
    dup2.pos.x = O.x + 320 + i * 4; dup2.vel.x = 8;
    f.step();
    snaps.push(snapshot(f));
  }
  return { f, idx, snaps, dup2 };
}

test('streaming follow-marks: the published lane moves the same marks, in the same order, last dup wins', () => {
  const a = scenario(true), b = scenario(false);
  assert.deepEqual(a.snaps, b.snaps, 'every tick moves the same marks to the same poses');
  for (const snap of a.snaps) {
    assert.equal(snap.marks[2].targetId, a.dup2.id, 'duplicate marker id: last holder wins');
    assert.equal(snap.keys.includes('aft_far'), false, 'a hull with no live-list row gets no mark');
  }
  a.f.destroy(); b.f.destroy();
});

test('lane version bump: a replacement wreck is followed next tick, a removed wreck drops, a late wreck rejoins', () => {
  const f = createRubricFixture(memory(['aft_old']));
  const idx = publishWreckLane(f);
  const w1 = f.addWreck({ x: O.x + 100, z: O.z + 100, markerId: 'aft_old', killerId: 7 });
  f.run(2);
  const mark = f.system._marks.get('aft_old');
  assert.ok(mark, 'mark materialized on the first hull');
  assert.equal(f.system._wrecksByKey().get('aft_old'), w1);
  // Swap the hull holder inside one sync window: no steps between removal and respawn.
  f.helpers.removeEntity(w1.id);
  const w2 = f.addWreck({ x: O.x - 300, z: O.z + 50, markerId: 'aft_old', killerId: 7 });
  assert.ok(idx.laneVersions.wrecks > 0);
  f.step();
  assert.equal(f.system._wrecksByKey().get('aft_old'), w2);
  assert.equal(f.system._marks.get('aft_old'), mark, 'same mark entity');
  assert.equal(mark.pos.x, w2.pos.x, 'mark is on the replacement hull next tick');
  assert.equal(mark.pos.z, w2.pos.z);
  assert.equal(mark.data.targetId, w2.id);
  // Removal drops the mark entity at the next census.
  f.helpers.removeEntity(w2.id);
  f.run(2);
  assert.equal(f.system._marks.has('aft_old'), false, 'no hull, no mark entity');
  // A late spawn under the same marker id rejoins at the next census.
  const w3 = f.addWreck({ x: O.x + 60, z: O.z + 60, markerId: 'aft_old', killerId: 7 });
  f.run(2);
  const rejoined = f.system._marks.get('aft_old');
  assert.ok(rejoined, 'mark re-materialized on the late hull');
  assert.equal(rejoined.data.targetId, w3.id);
  assert.equal(rejoined.pos.x, w3.pos.x);
  f.destroy();
});

test('a wreck that dies before its lane row is swept is never chosen as the target', () => {
  // memory([]), not memory(['aft_dead']): _reset seeds _tagged from memory marks, and
  // scoreTarget returns -Infinity for tagged keys, so a pre-seeded aft_dead could never
  // be chosen. _chooseTarget needs no seeded mark (it iterates the wrecks map behind
  // the m.f41 gate, which this helper still satisfies via f41Rec/met).
  const f = createRubricFixture(memory([]));
  publishWreckLane(f);
  const body = f.system._body();
  const w = f.addWreck({ x: body.pos.x + 24, z: body.pos.z, markerId: 'aft_dead', killerId: 7 });
  for (let i = 0; i < 60 && f.system._target?.key !== 'aft_dead'; i++) f.run(1);
  assert.equal(f.system._target?.key, 'aft_dead', 'the live hull is the work');
  w.alive = false; // dead, but the lane row (and the prior lookup) still holds it: no bump yet
  f.system._retargetAt = 0;
  f.run(1);
  assert.notEqual(f.system._target?.key, 'aft_dead', 'the corpse is skipped');
  f.destroy();
});

test('a marked wreck killed deferred (lane row not yet swept) loses its mark at the next census and none respawns on the corpse', () => {
  // Seeded WITH the key (unlike the _chooseTarget pin above): _syncMarks materializes from
  // memory marks + the wrecks map, so the real producer mints the mark we then watch die.
  const f = createRubricFixture(memory(['aft_corpse']));
  publishWreckLane(f);
  const w = f.addWreck({ x: O.x + 100, z: O.z + 100, markerId: 'aft_corpse', killerId: 7 });
  f.run(2);
  const mark = f.system._marks.get('aft_corpse');
  assert.ok(mark, 'mark materialized on the live wreck');
  assert.equal(mark.data.targetId, w.id);
  w.alive = false; // deferred kill: no lane splice/bump, the prior lookup still holds the corpse
  // Step the real producer to the next census (update fires _sync when simTime reaches
  // _syncAt, ~1s cadence) and stop on the step that runs it, so the asserts see exactly
  // the first post-death census.
  const syncAt = f.system._syncAt;
  for (let i = 0; i < 120 && f.system._syncAt === syncAt; i++) f.step();
  assert.notEqual(f.system._syncAt, syncAt, 'a census ran after the kill');
  assert.equal(f.system._marks.has('aft_corpse'), false, 'no mark respawns on the corpse');
  assert.equal(mark.alive, false, 'the census tore the old mark entity down');
  assert.notEqual(f.system._marks.get('aft_corpse'), mark, 'the old mark entity is not reused');
  f.destroy();
});

test('a non-wreck swap changes the last live marker holder without a wreck spawn', t => {
  const sim = createSimulation({ seed: 87, systems: [createRubric()] });
  t.after(() => sim.dispose());
  const owner = sim.registry.get('rubric');
  const spawn = type => sim.spawn({ type, pos: { x: 1, z: 1 }, data: { markerId: 'same' } });
  const other = spawn('asteroid');
  const first = spawn('wreck');
  const last = spawn('wreck');
  assert.equal(owner._wrecksByKey().get('same'), last);
  sim.helpers.removeEntity(other.id, { immediate: true });
  assert.equal(owner._wrecksByKey().get('same'), first);
  first.alive = false;
  assert.equal(owner._wrecksByKey().get('same'), last);
});
