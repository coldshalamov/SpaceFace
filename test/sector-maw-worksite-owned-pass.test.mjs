import test from 'node:test';
import assert from 'node:assert/strict';
import { syncMawWorksite, loseMawBody } from '../src/missions/mawWorksite.js';

const globalPos = p => ({ x: p.x + 4096, z: p.z });
function fixture() {
  const m = { id: 'test-maw', type: 'tow_recovery', status: 'active', storyTag: 'campaign47a:b3:maw',
    destSectorId: 'sector_ceres_belt', destStationId: 'station_ceres', targetEntityIds: [],
    params: { mawWorksiteVersion: 1, mawStunsNeeded: 3 } };
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {},
    world: { currentSectorId: m.destSectorId }, missions: { active: [m] }, entities: new Map(), entityList: [] };
  let id = 1;
  const lines = [], released = [];
  const owner = { state, helpers: { spawnEntity(spec) {
    const e = { ...spec, id: ++id, alive: true }; state.entities.set(e.id, e); state.entityList.push(e); return e;
  }, spawnBudget: { releaseEntity(entityId) { released.push(entityId); } } },
    _sayStoryLine(text) { lines.push(text); },
    _failMission(mission, index, reason) { mission.status = 'failed'; mission.failure = reason; } };
  syncMawWorksite(owner, m, globalPos);
  const body = slot => state.entities.get(m.params.mawBodies[slot].entityId);
  // Count traversals: every for-of over entityList touches Symbol.iterator once.
  const countScans = () => {
    const counter = { scans: 0 };
    state.entityList = new Proxy(state.entityList, { get(target, prop) {
      if (prop === Symbol.iterator) counter.scans++;
      const value = Reflect.get(target, prop);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
    return counter;
  };
  const twin = (slot, id, mutate = () => {}) => {
    const src = body(slot);
    const e = { ...src, id, alive: true, pos: { ...src.pos }, vel: { ...src.vel },
      data: { ...src.data } };
    mutate(e);
    state.entities.set(e.id, e); state.entityList.push(e);
    return e;
  };
  return { owner, state, m, body, lines, released, countScans, twin };
}

test('lost Maw bodies retire every exact twin in one entityList pass and keep the failure', () => {
  const f = fixture();
  const twin1 = f.twin(1, 101), twin0 = f.twin(0, 102), twin2 = f.twin(2, 103);
  const fragment = f.twin(1, 104, e => { e.data.materialFragment = true; });
  const foreign = f.twin(2, 105, e => { e.data.mawMissionId = 'another-job'; });
  assert.equal(loseMawBody(f.owner, f.m, { id: f.body(1).id, entity: f.body(1) }), true);
  // A second terminal slot: the old code rescanned entityList for each terminal row.
  f.m.params.mawBodies[2].spent = true; f.m.params.mawStuns = 1;
  const counter = f.countScans();
  assert.equal(syncMawWorksite(f.owner, f.m, globalPos), true);
  assert.equal(counter.scans, 1, 'one traversal collects all terminal slots');
  for (const e of [f.body(1), twin1, f.body(2), twin2]) assert.equal(e.alive, false, `entity ${e.id} retired`);
  assert.deepEqual(f.released, [f.body(1).id, twin1.id, f.body(2).id, twin2.id],
    'row order, then entityList order, each released once');
  assert.equal(fragment.alive, true, 'material fragments keep their independent lifecycle');
  assert.equal(foreign.alive, true, 'foreign bodies are not exact-owned');
  assert.equal(twin0.alive, true); assert.equal(f.body(0).alive, true); assert.equal(f.body(3).alive, true);
  assert.equal(f.m.status, 'failed'); assert.equal(f.m.failure, 'maw_slag_lost');
  assert.match(f.lines.join('\n'), /cannot settle/);
});

test('spent slot retires its twins in one pass without failing the worksite', () => {
  const f = fixture();
  const twin = f.twin(1, 101);
  const fragment = f.twin(1, 102, e => { e.data.materialFragment = true; });
  f.m.params.mawBodies[1].spent = true; f.m.params.mawStuns = 1;
  const counter = f.countScans();
  assert.equal(syncMawWorksite(f.owner, f.m, globalPos), true);
  assert.equal(counter.scans, 1);
  assert.equal(f.body(1).alive, false); assert.equal(twin.alive, false);
  assert.deepEqual(f.released, [f.body(1).id, twin.id]);
  assert.equal(fragment.alive, true);
  assert.equal(f.m.status, 'active');
  assert.equal(f.body(0).alive, true); assert.equal(f.body(2).alive, true); assert.equal(f.body(3).alive, true);
});

test('no terminal slots means no entityList scan for the owned pass', () => {
  const f = fixture();
  // Off-sector returns right after the terminal pass, isolating it from the spawn loop.
  f.state.world.currentSectorId = 'sector_elsewhere';
  const counter = f.countScans();
  assert.equal(syncMawWorksite(f.owner, f.m, globalPos), true);
  assert.equal(counter.scans, 0);
  assert.equal(f.state.entityList.filter(e => e.alive).length, 4);
  assert.deepEqual(f.released, []);
});
