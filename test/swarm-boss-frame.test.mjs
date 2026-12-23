import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { createChaseCamera } from '../src/render/camera.js';
import { stampBoss } from '../src/systems/capitalBossRecord.js';
import { swarmPackCap, swarmRopeCap, swarmBossBodies } from '../src/render/tabletopPolicy.js';

function rig(x, z, rope = false, adventure = false) {
  const ship = (id, x, z, radius) => ({
    id, type: 'ship', alive: true, hull: 400, hullMax: 400, team: id - 1, radius,
    pos: { x, z }, prevPos: { x, z }, vel: { x: 0, z: 0 }, maxSpeed: 120,
    flags: {}, data: id === 1 ? {} : { combat: { targetId: 1, lockTarget: 1 } },
  });
  const player = ship(1, 0, 0, 6);
  const boss = ship(2, x, z, 56);
  stampBoss(boss, { kind: 'swarm', wave: 5, mode: 'swarm' });
  const rock = { ...ship(3, -108, 0, 14), type: 'asteroid', data: {} };
  const bodies = rope ? [player, boss, rock] : [player, boss];
  const state = {
    mode: 'flight', playerId: 1, simTime: 0, tick: 0, timeScale: 1,
    run: adventure ? { kind: 'adventure' } : { kind: 'survival', phase: 'active', ruleset: 'swarm' },
    settings: { video: { fov: 50 }, accessibility: {} }, ui: { screenStack: [] },
    world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 },
    entities: new Map(bodies.map(b => [b.id, b])),
    player: { tether: { active: rope, targetId: rope ? 3 : null }, flybyFocus: {} },
    combat: { attachments: { byId: {} } }, camera: { zoom: 160, tilt: 60, lerp: 6, trauma: 0 },
    input: {}, render: {},
  };
  const cam = createChaseCamera(state, { innerWidth: 1600, innerHeight: 900 });
  cam.snapToPlayer();
  function settle() {
    for (let i = 0; i < 180; i++) {
      state.tick++;
      state.simTime += 1 / 60;
      cam.follow({ gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60 }, 1);
    }
    cam.obj.updateMatrixWorld(true);
    return state.camera.displayedZoom;
  }
  function visible(x, z) {
    const p = new Vector3(x, 0, z).project(cam.obj);
    assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y)) <= 1, [x, z, p.x, p.y].join(', '));
  }
  return { state, bodies, boss, settle, visible };
}

for (const [x, z, rope] of [[250, 0], [0, 190], [0, -150], [250, 0, true]]) {
  test('boss frame ' + [x, z, !!rope], () => {
    const { settle, bodies, visible, boss } = rig(x, z, rope);
    const zoom = settle();
    assert.ok(zoom >= 199.99 && zoom <= 300.01, String(zoom));
    for (const { pos, radius } of bodies) for (const d of [-radius, radius]) {
      visible(pos.x + d, pos.z);
      visible(pos.x, pos.z + d);
    }
    boss.alive = false;
    if (!rope) assert.ok(settle() < 201);
  });
}

test('range, release and non-Swarm exclusions', () => {
  const h = rig(380, 0);
  assert.ok(Math.abs(h.settle() - 300) < .01);
  h.visible(0, 0);
  h.visible(324, 0);
  h.boss.pos.x = 450;
  assert.ok(h.settle() > 299);
  h.boss.pos.x = 600;
  assert.equal(Math.round(h.settle()), 160);
  const adventure = rig(250, 0, false, true);
  assert.equal(swarmBossBodies(adventure.state, []).length, 0);
  const before = adventure.settle();
  delete adventure.boss.data.boss;
  assert.ok(Math.abs(adventure.settle() - before) < .01);
});

test('ace wings and commanders leave both caps alone', () => {
  const { state, boss } = rig(250, 0);
  for (const kind of ['wing', 'commander']) {
    for (let i = 2; i < 7; i++) {
      const data = { boss: { kind }, swarmBossWing: kind === 'wing' ? 'corsair_wing' : null };
      state.entities.set(i, { ...boss, id: i, data });
    }
    assert.equal(swarmPackCap(state, Infinity, 160), 200);
    assert.equal(swarmRopeCap(state, Infinity, 160), 240);
  }
});
