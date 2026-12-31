import assert from 'node:assert/strict';
import test from 'node:test';

// The oracle re-runs the full classification for every body the pass leaves alone, and throws on
// any difference. It is read once, when the module loads.
process.env.SF_CLASSIFY_VERIFY = '1';
const { ensureActivityClassified, requestActivityReclassify } = await import('../src/world/activityRuntime.js');

const { EntityRoster } = await import('../src/core/entity.js');
const { markFixedWall } = await import('../src/core/fixedWalls.js');

const body = (id, type, x, z, extras = {}) => ({
  id, type, alive: true, collides: true, radius: 8, pos: { x, z }, vel: { x: 0, z: 0 },
  rot: 0, angVel: 0, data: {}, flags: {}, ...extras,
});
const wall = (id, x, z) => body(id, 'station', x, z, {
  radius: 6 + (id % 7) * 5, _noMesh: true, physicsBody: { dynamic: false },
  data: { roomSolidId: `wall:${id}`, roomDynamic: false, roomKind: 'plate', foundryHallPiece: 'wall', foundryHallBox: { hx: 6, hz: 6 } },
});

test('room walls sleep until the pilot can matter to them, and never keep a wrong class', () => {
  const player = body(1, 'ship', 0, 0, { isPlayer: true, team: 0, maxSpeed: 220 });
  const walls = [];
  for (let i = 0; i < 300; i++) {
    const turn = i * 2.399963;
    const far = 30 + i * 6;
    walls.push(wall(10 + i, Math.cos(turn) * far, Math.sin(turn) * far));
  }
  const list = [player, ...walls];
  const state = { tick: 1, simTime: 1 / 60, playerId: 1, mode: 'flight', camera: { zoom: 144 },
    settings: { video: { fov: 50 } }, entityList: list, entities: new EntityRoster(list.map(e => [e.id, e])),
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, version: 1, aiShips: [], shipLike: [player], projectiles: [] },
    player: {}, combat: {} };
  const runtime = ensureActivityClassified(state);
  let visits = 0, ticks = 0, wallLookups = 0;
  state.entities.get = function (id) {
    if (id >= 10) wallLookups++;
    return Map.prototype.get.call(this, id);
  };
  const step = (vx, vz) => {
    state.tick++;
    state.simTime = state.tick / 60;
    player.vel.x = vx; player.vel.z = vz;
    player.pos.x += vx / 60; player.pos.z += vz / 60;
    const before = runtime.owner?.stats.recordVisits ?? 0;
    ensureActivityClassified(state);
    ticks++;
    visits += (runtime.owner?.stats.recordVisits ?? 0) - before;
  };
  for (let i = 0; i < 900; i++) step(Math.cos(i / 90) * 200, Math.sin(i / 60) * 200);
  assert.ok(visits / ticks < 45, `300 walls cost ${Math.round(visits / ticks)} visits a step`);
  assert.ok(wallLookups / ticks < 50, `unexpected occupancy scan: ${wallLookups / ticks} wall lookups per tick`);

  // Replace a wall in place without a spawn event or an index bump.
  const old = walls[299], replacement = wall(old.id, 40, 10);
  walls[299] = list[300] = replacement;
  state.entities.set(old.id, replacement);
  step(0, 0);
  assert.equal(runtime.owner.records.has(old), false);
  assert.ok(runtime.owner.records.has(replacement));

  // A dash far above the speed allowance, a jump across the hall, and a camera pull all wake them.
  for (let i = 0; i < 60; i++) step(1400, -900);
  player.pos.x = -700; player.pos.z = 300;
  for (let i = 0; i < 30; i++) step(0, 0);
  for (let i = 0; i < 90; i++) { state.camera.zoom = 144 + i; step(120, 0); }
  // A request by id, a wall that leaves, and a wall that is cut loose are each seen in that step.
  const quiet = () => walls.find(w => runtime.owner.records.get(w)?.parked);
  for (let i = 0; i < 5; i++) step(0, 0);
  const named = quiet();
  // Baseline quiet step, then the requested step: the named wall must be visited again.
  // (2a875d0a88 removed the per-record `seen` epoch; visits are the behaviour it left.)
  let beforeVisits = runtime.owner.stats.recordVisits;
  step(0, 0);
  const quietVisits = runtime.owner.stats.recordVisits - beforeVisits;
  requestActivityReclassify(state, named);
  beforeVisits = runtime.owner.stats.recordVisits;
  step(0, 0);
  assert.ok(runtime.owner.stats.recordVisits - beforeVisits > quietVisits,
    'requested wall was not re-evaluated in the step after requestActivityReclassify');
  const gone = quiet();
  gone.alive = false;
  markFixedWall(gone);
  step(0, 0);
  assert.equal(runtime.owner.records.get(gone), undefined);
  const loose = quiet();
  loose.physicsBody = { dynamic: true };
  markFixedWall(loose);
  step(0, 0);
  step(0, 0);
  assert.equal(runtime.owner.records.get(loose).parked, false);
  // A wall changed without a mark is caught by the slow way.
  quiet().physicsBody = { dynamic: true };
  assert.throws(() => step(0, 0), /SF_CLASSIFY_VERIFY/);
});
