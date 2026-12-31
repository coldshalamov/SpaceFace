// A light ship's death is sent to the graphics card once. Nothing is written for it on the pictures after.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';
import { POP_CAP, PUFF_LIFE, popVertexShader } from '../src/render/vfx/popRing.js';
import { vfx } from '../src/render/vfx.js';

const DT = 1 / 60;
function rig({ flashReduce = false } = {}) {
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 3, z: 4 }, radius: 9 };
  const scene = new THREE.Scene();
  createDynamicBufferCoordinator(scene);
  const state = { playerId: 1, player: {}, entities: new Map([[1, player]]), entityList: [player], content: {}, render: { scene },
    settings: { video: { particleQuality: 'low', motionReduce: false, engineTrails: true }, accessibility: { flashReduce } } };
  const system = Object.create(vfx);
  bindNocturneScene(scene, new DynamicLightPool(scene));
  system.init({ state, bus: createBus(), helpers: {} });
  const pops = system._pops;
  return { system, pops, player };
}
const places = (n) => Array.from({ length: n }, (_, i) => ({ x: i, z: -i }));

test('five hundred deaths are written once, and leave when their quarter second is over', () => {
  const { system, pops } = rig();
  system._popKills(places(500));
  assert.equal(pops.live, 500);
  const writes = pops.draws.map((d) => d.stream.array.slice());
  let pictures = 0;
  while (pops.live) {
    system._presentPops(DT);
    pictures++;
    if (pops.live) assert.deepEqual(pops.draws.map((d) => d.mesh.count), [500, 500]);
    pops.draws.forEach((d, i) => assert.deepEqual(d.stream.array, writes[i], 'no row is touched again'));
  }
  assert.equal(pictures, Math.ceil(PUFF_LIFE / DT - 1e-6));
  assert.deepEqual(pops.draws.map((d) => [d.mesh.count, d.mesh.material.visible]), [[0, false], [0, false]]);
  assert.equal(pops.clock.value, 0, 'an empty ring starts its clock again');
});

test('a ring that has come round keeps every death still alive; past its size the oldest gives way', () => {
  const { system, pops } = rig();
  let told = 0;
  for (let i = 0; i < 40; i++) { system._popKills(places(60)); told += 60; if (i < 39) system._presentPops(DT); }
  const alive = Math.min(told, 15 * 60);
  assert.ok(pops.live >= alive - 60 && pops.live <= POP_CAP, `${pops.live}`);
  const born = pops.flash.stream.array;
  let last = -1;
  for (let n = 0; n < pops.live; n++) { const t = born[((pops.tail + n) % POP_CAP) * 8 + 2]; assert.ok(t >= last); last = t; }
  system._popKills(places(3000));
  assert.equal(pops.live, POP_CAP);
  system._presentPops(DT);
  assert.equal(pops.flash.mesh.count, POP_CAP);
});

test('the look follows accessibility, smoke thins over the pilot, and an origin move carries the live ones', () => {
  const plain = rig(), soft = rig({ flashReduce: true });
  for (const r of [plain, soft]) { r.system._popKills([{ x: 10, z: 20 }]); r.system._presentPops(DT); }
  assert.ok(soft.pops.flash.uniforms.uPopLook.value.w < plain.pops.flash.uniforms.uPopLook.value.w);
  const { pops, player } = plain, u = pops.puff.uniforms;
  assert.equal(u.uPopHullCount.value, 1);
  assert.deepEqual(u.uPopHulls.value[0].toArray(), [player.pos.x, player.pos.z, player.radius]);
  const rows = pops.puff.stream.array, x = rows[0], z = rows[1];
  pops.reproject(100, -50);
  assert.deepEqual([rows[0], rows[1]], [x + 100, z - 50]);
  plain.system._clearWorldTransientMatter();
  assert.equal(pops.live, 0);
});

test('both shaders read births in place of rows, and a changed sprite shader is refused', () => {
  const { pops } = rig();
  for (const { mesh } of pops.draws) {
    const glsl = mesh.material.vertexShader;
    assert.doesNotMatch(glsl, /attribute \w+ aSprite/);
    assert.match(glsl, /if \(!popBorn\(\)\)/);
    assert.match(mesh.name, /^SF_VFX_.*_sprite_instances$/, 'compiled before the first flight');
  }
  assert.throws(() => popVertexShader('in vec3 aSpritePosition;\nvoid main(){}', ''), /changed shape/);
});
