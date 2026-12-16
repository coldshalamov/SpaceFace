import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import { BOMB_LAMP_COLOR, BOMB_LAMP_PERIOD, BOMB_LAMP_RADIUS, BOMB_LIGHT_SECONDS,
  BOMB_SCORCH_SECONDS, bombFireballRadius, bombLampBrightness } from '../src/render/vfx/kit/powerPinBomb.js';
import { SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';

function fixture(foundryDeck = true) {
  const body = { id: 7, type: 'ship', alive: true, radius: 14, pos: { x: 70, z: 0 }, vel: { x: 13, z: -9 } };
  const charge = { id: 8, type: 'charge', alive: true, radius: 1.2, pos: { x: 70, z: 0 },
    vel: { x: 0, z: 0 }, data: { hostId: 7, armed: true } };
  const state = { tick: 0, simTime: 0, settings: {}, entities: new Map([[7, body], [8, charge]]),
    entityList: [body, charge], fields: { active: [] } };
  const scene = new THREE.Scene(), lights = new Map();
  const fx = new PowerFx(scene, { foundryDeck,
    setPowerLight(key, value) { lights.set(key, { ...value }); return true; },
    releasePowerLight(key) { lights.delete(key); } });
  fx.update(0, state);
  return { scene, lights, fx, state, body, charge };
}

function detonate(f) {
  f.charge.alive = false;
  f.fx.bomb(70, 0, 84, 8, { cast: true, hostRadius: 14, velocity: { ...f.body.vel } });
}

test('P7 Bomb builds with existing instanced depth-tested programs and a single host lamp', () => {
  const f = fixture(), before = JSON.stringify(f.state.entityList);
  const mockRenderer = { compile(root) { let meshes = 0; root.traverse(node => {
    if (!node.isMesh) return;
    assert.ok(node.isInstancedMesh || node.geometry.isInstancedBufferGeometry);
    assert.equal(node.material.depthTest, true);
    meshes++;
  }); return meshes; } };
  assert.ok(mockRenderer.compile(f.scene) <= 6, 'the ordinary kit has at most six prepared meshes');
  assert.deepEqual(f.fx.sheets.batches.map(batch => batch.geometry.instanceCount), [1, 0, 0, 0],
    'the armed charge only submits its sustained sheet');
  assert.equal(mockRenderer.compile(createPowerFxPrecompileGroup()), 7, 'the kit and asteroid material are prewarmed');
  assert.equal(f.lights.size, 1);
  assert.equal(f.lights.get('bomb:8').color, '#ff5a3c');
  assert.equal(f.lights.get('bomb:8').radius, 40);
  assert.equal(BOMB_LAMP_COLOR, '#ff5a3c');
  assert.equal(BOMB_LAMP_RADIUS, 40);
  assert.equal(BOMB_LAMP_PERIOD, 0.5);
  assert.equal(bombLampBrightness(0.125), bombLampBrightness(0.625));
  assert.ok(bombLampBrightness(0.125) > bombLampBrightness(0.375));
  assert.equal(JSON.stringify(f.state.entityList), before);
  f.fx.dispose();
});

test('P7 detonation reuses its charge light for .25 s and sizes fire from the carrying body', () => {
  const f = fixture();
  detonate(f);
  assert.equal(bombFireballRadius(14), 42);
  assert.equal(bombFireballRadius(40), 120);
  assert.equal(f.lights.size, 1, 'the host lamp and room pulse share one source lease');
  assert.equal(f.lights.get('bomb:8').until, BOMB_LIGHT_SECONDS);
  assert.ok(f.lights.get('bomb:8').radius >= 300);
  const [, B, C, D] = f.fx.sheets.arrays;
  const lobes = [];
  for (let i = 0; i < f.fx.sheets.capacity; i++) {
    const o = i * 4;
    if (D[o + 3] === SHEET_KIND.PLUME_SHEET && B[o + 3] > 0 && B[o + 3] < 0.47) lobes.push(C[o + 1]);
  }
  assert.equal(lobes.length, 7);
  assert.ok(lobes.every(width => Math.abs(width - 42 * 1.04) < 1e-4), 'the 84-WU force radius does not enlarge the fireball');
  for (let tick = 1; tick <= 15; tick++) {
    f.state.simTime = tick / 60; f.state.tick = tick; f.fx.update(1 / 60, f.state);
  }
  assert.equal(f.lights.size, 0);
  f.fx.dispose();
});

test('P7 the Foundry shock stays on plating and the scorch fades for six seconds', () => {
  for (const foundry of [true, false]) {
    const f = fixture(foundry); detonate(f);
    const [A, B, , D] = f.fx.sheets.arrays;
    let scorch = 0, surfaceFronts = 0;
    for (let i = 0; i < f.fx.sheets.capacity; i++) {
      const o = i * 4;
      if (B[o + 3] <= 0) continue;
      assert.notEqual(D[o + 3], SHEET_KIND.BOW_WALL, 'no closed blast wall or ring');
      if (D[o + 3] === SHEET_KIND.HEAT_SHIMMER) {
        scorch++; assert.equal(B[o + 3], BOMB_SCORCH_SECONDS);
        assert.ok(Math.abs(A[o + 1] - FOUNDRY_FLOOR_TOP_Y - 0.04) < 1e-4);
      }
      if (D[o + 3] === SHEET_KIND.PLUME_SHEET && A[o + 1] < -20) surfaceFronts++;
    }
    assert.equal(scorch, foundry ? 1 : 0);
    assert.equal(surfaceFronts, foundry ? 8 : 0);
    f.fx.dispose();
  }
});

test('P7 kicked fragments retain host momentum and ignition has no halo sprite', () => {
  const f = fixture(); detonate(f);
  const [, V, S, C0] = f.fx.sparks.attrs;
  let fragments = 0, ignition = 0;
  for (let i = 0; i < f.fx.sparks.highWater; i++) {
    assert.notEqual(C0.getW(i), SPARK_SHAPE.GLOW);
    if (C0.getW(i) === SPARK_SHAPE.CHIP) {
      fragments++; assert.equal(S.getZ(i), 0, 'no drag destroys thrown momentum');
      assert.ok(Math.hypot(V.getX(i) - 13, V.getZ(i) + 9) >= 89.99);
      assert.ok(V.getW(i) >= 2);
    }
    if (C0.getX(i) >= 12) { ignition++; assert.ok(V.getW(i) <= 0.08); assert.ok(S.getX(i) <= 3); }
  }
  assert.equal(fragments, 24); assert.equal(ignition, 1);
  f.fx.dispose();
});

test('overlapping charge fireballs shed smoke before shape and respect reduced flash', () => {
  const f = fixture(false);
  f.fx.host.wuPerPx = () => 0.5;
  f.state.settings.video = { flashReduce: true };
  f.state.tick++; f.state.simTime += 1 / 60;
  f.fx.update(1 / 60, f.state);
  const count = () => {
    const [, B, , D] = f.fx.sheets.arrays;
    let n = 0;
    for (let i = 0; i < f.fx.sheets.capacity * 4; i += 4) {
      if (D[i + 3] === SHEET_KIND.PLUME_SHEET && B[i + 3] > 0) n++;
    }
    return n;
  };
  detonate(f);
  const first = count();
  assert.ok(f.lights.get('bomb:8').intensity < 14);
  f.state.tick += 16; f.state.simTime += 16 / 60;
  f.fx.update(16 / 60, f.state);
  assert.equal(f.fx._bombBursts.size, 0, 'the first light has already retired');
  f.fx.bomb(72, 0, 84, 9, { cast: true, hostRadius: 14, light: false });
  const second = count() - first;
  assert.ok(second >= 4 && second < first);
  f.fx.dispose();
});
