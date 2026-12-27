import test from 'node:test';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFile } from 'node:fs/promises';
import { inflateSync } from 'node:zlib';
import { FLIPBOOK_SHEETS, flipbookSheetPath, getFlipbookTexture } from '../src/render/combat/flipbookSprites.js';
import { createInstancedSpriteBuckets } from '../src/render/combat/instancedSpritePool.js';

// The sheets are 8-bit, non-interlaced RGBA; undo the per-row PNG filter.
function decodeRgba(file) {
  assert.deepEqual([...file.subarray(24, 29)], [8, 6, 0, 0, 0], '8-bit RGBA, not interlaced');
  const width = file.readUInt32BE(16), height = file.readUInt32BE(20), stride = width * 4;
  const parts = [];
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at);
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(file.subarray(at + 8, at + 8 + length));
    at += length + 12;
  }
  const raw = inflateSync(Buffer.concat(parts)), data = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let i = 0; i < stride; i++) {
      const at = y * stride + i;
      const left = i >= 4 ? data[at - 4] : 0;
      const up = y ? data[at - stride] : 0;
      const corner = y && i >= 4 ? data[at - stride - 4] : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const dl = Math.abs(p - left), du = Math.abs(p - up), dc = Math.abs(p - corner);
        guess = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      }
      data[at] = raw[y * (stride + 1) + 1 + i] + guess;
    }
  }
  return { width, data };
}

test('the baked motion field opens outward for fire and smoke and stops on the last frame', async () => {
  const { width, data } = decodeRgba(await readFile(new URL('../assets/fx/sprites/thermal_motion.png', import.meta.url)));
  const tile = width / 4;
  for (const [name, channel] of [['fire', 0], ['smoke', 2]]) {
    // Image rows run down while UV v runs up, so outward motion is positive v above the centre.
    let outward = 0;
    for (let frame = 0; frame < 3; frame++) {
      for (let y = 0; y < tile; y++) {
        for (let x = 0; x < tile; x++) {
          const at = (y * width + frame * tile + x) * 4 + channel;
          outward += (data[at] - 128) * (x + 0.5 - tile / 2) + (data[at + 1] - 128) * (tile / 2 - y - 0.5);
        }
      }
    }
    assert.ok(outward > 0, `${name} expands through the first frames`);
    for (let y = 3 * tile; y < 4 * tile; y++) {
      for (let x = 3 * tile; x < 4 * tile; x++) {
        const at = (y * width + x) * 4 + channel;
        if (data[at] !== 128 || data[at + 1] !== 128) assert.fail(`${name} still moves on its last frame`);
      }
    }
  }
});

test('fire and smoke stay inside their tiles, carry colour under clear texels and thin out to a faint last frame', async () => {
  for (const name of ['fire_burst', 'smoke_billow']) {
    const { width, data } = decodeRgba(await readFile(new URL(`../assets/fx/sprites/${name}_sheet.png`, import.meta.url)));
    assert.equal(width, 1024);
    assert.equal(data.length, 1024 * 1024 * 4);
    const density = new Array(16).fill(0);
    let spill = 0, black = 0, lastPeak = 0;
    for (let y = 0; y < 1024; y++) {
      for (let x = 0; x < 1024; x++) {
        const at = (y * 1024 + x) * 4, alpha = data[at + 3];
        const frame = (y >> 8) * 4 + (x >> 8);
        const tx = x & 255, ty = y & 255;
        density[frame] += alpha;
        if (alpha && Math.min(tx, ty, 255 - tx, 255 - ty) < 4) spill++;
        if (!alpha && data[at] + data[at + 1] + data[at + 2] === 0) black++;
        if (frame === 15) lastPeak = Math.max(lastPeak, alpha);
      }
    }
    assert.equal(spill, 0, `${name} keeps a clear border so filtering cannot show a tile seam`);
    assert.equal(black, 0, `${name} has colour under its clear texels so edges gain no dark fringe`);
    for (let frame = 12; frame < 16; frame++) {
      assert.ok(density[frame] < density[frame - 1], `${name} frame ${frame} is thinner than the one before`);
    }
    assert.ok(density[15] > 0 && lastPeak <= 80, `${name} ends as a faint wisp`);
  }
});

test('the combat loader supplies a single linear motion field for fire and smoke', async () => {
  const file = await readFile(new URL('../' + flipbookSheetPath('motion'), import.meta.url));
  assert.equal(file.readUInt32BE(16), 512);
  assert.equal(file.readUInt32BE(20), 512);
  // The live loader needs only an image element to start a load.
  const image = { addEventListener() {}, removeEventListener() {} };
  const hadDocument = globalThis.document;
  globalThis.document = { createElementNS: () => image };
  let flow;
  try { flow = getFlipbookTexture('motion'); } finally { globalThis.document = hadDocument; }
  const sheets = Object.fromEntries(Object.keys(FLIPBOOK_SHEETS)
    .map(family => [family, family === 'motion' ? flow : new THREE.Texture()]));
  assert.equal(flow.colorSpace,THREE.NoColorSpace);
  const { flip } = createInstancedSpriteBuckets(new THREE.Scene(),4,undefined,undefined,undefined,undefined,sheets);
  for (const [name, channel] of [['fire',1],['smoke',2]]) {
    const material = flip[name].mesh.material;
    assert.equal(material.uniforms.uFlow.value,flow);
    assert.equal(material.uniforms.uFlowChannel.value,channel);
    assert.ok(material.forceSinglePass);
  }
  assert.equal(flip.fire.mesh.material.blendDst,THREE.OneMinusSrcAlphaFactor);
  assert.equal(flip.spark.mesh.material.uniforms.uFlowChannel.value,0);
  assert.equal(flip.spark.mesh.material.uniforms.uAdditive.value,1);
  assert.equal(flip.fire.mesh.material.uniforms.uAdditive.value,2);
  const pool = createGpuParticlePool(new THREE.Scene(), {
    puffCapacity: 4, smokeSheet: sheets.smoke, smokeFlow: flow,
  });
  assert.equal(pool.families.puff.material.uniforms.uFlow.value, flow);
  assert.equal(pool.families.puff.material.uniforms.uFlowChannel.value, 2);
  pool.dispose();
});

import { vfx } from '../src/render/vfx.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';

test('volatile faults vent in opposite directions and keep the measured normal in a bank', () => {
  const fired = [];
  const camera = new THREE.PerspectiveCamera();
  camera.rotation.set(-Math.PI / 2, 0, Math.PI / 2, 'XYZ');
  camera.updateMatrixWorld();
  const h = Object.assign(Object.create(vfx), {
    state: { settings: {}, render: { camera } }, _scene: new THREE.Scene(),
    _ent: () => null, _admitAndSpawnArcadeStructural() {}, _eventLight() {},
    _explosions: new PhasedExplosionLifecycle(), _spawnSprite: (...args) => fired.push(args),
  });
  const input = { type: 'volatile', id: 712, radius: 12, rot: 1, targetVelocity: { x: 3, z: -5 } };
  const bearing = (id, rot = 1) => h._destructionInput({ ...input, id, rot }, { x: 0, z: 0 }, 12, 'fuel').angle;
  assert.notEqual(bearing(712), bearing(713));
  assert.ok(Math.abs(bearing(712, 2) - bearing(712) - 1) < 1e-6);
  h._onEnvironmentDetonated({ ...input, pos: { x: 4, z: 9 }, normal: { x: 1, z: 0 } });
  for (let i = 0; i < 42; i++) h._explosions.update(.01, h._emitExplosionPhase.bind(h));
  const films = fired.filter(args => args[0] === 4);
  assert.equal(films.length, 3);
  const [core, jet, returnJet] = films;
  assert.ok(Math.abs(core[13] + Math.PI / 2) < 1e-6);
  assert.ok(jet[10] > core[10] && returnJet[10] < core[10]);
  assert.ok(jet[12] > returnJet[12] && returnJet[12] > 1);
});

test('FX-41 fuel film survives a paused origin shift and restore clears the live pools', t => {
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { fragments:true, smokeSheet:new THREE.Texture() });
  const buckets = createInstancedSpriteBuckets(scene, 10);
  t.after(() => {
    pool.dispose();
    scene.traverse(o => { o.geometry?.dispose(); o.material?.dispose(); });
  });
  let origin=0;
  const h = Object.assign(Object.create(vfx), {
    _scene:scene, _spriteBatches:buckets, _leanEffects:pool, _explosions:new PhasedExplosionLifecycle(),
    state:{settings:{},entities:new Map()}, _eventLight(){}, _ent:()=>null, _admitAndSpawnArcadeStructural(){},
    _toLocalXZ:(x,z,out)=>Object.assign(out,{x:x-origin,z}), _spawnLocalXZ:{}, _ctmp:new THREE.Color(),
    _spr:Array.from({length:10},()=>({})), _freeSprites:[9,8,7,6,5,4,3,2,1,0],
    _freeSpriteCount:10, _activeSpritePos:[], _activeSprites:[], _liveSpriteCount:0, _admissionSerial:0,
    _smokeSpriteOrder:[],
  });
  const step = dt => {
    h._explosions.update(dt,h._emitExplosionPhase.bind(h));
    pool.advance(dt);
    h._integrateSprites(dt);
  };
  const ignite = () => h._onEnvironmentDetonated({pos:{x:100,z:3},radius:14,vel:{x:10,z:0},normal:{x:0,z:1}});
  ignite();
  step(0.02);
  const film=h._spr[1];
  assert.equal(film.x,100.2);
  origin=80;
  h.reprojectFrame(-80,0);
  step(0);
  assert.ok(Math.abs(film.x-20.2)<1e-5 && film.age===0.02);
  for(let i=0;i<40;i++) step(0.02);
  assert.equal(pool.liveCount('puff'),1);
  h._clearWorldTransientMatter();
  h._explosions.clear();
  step(0);
  assert.equal(pool.liveCount('puff'),0);
  assert.equal(pool.liveCount('metal'),0);
  assert.equal(h._liveSpriteCount,0);
  ignite();
  step(2);
  assert.equal(h._liveSpriteCount,0,'crossing retirement cannot replay ignition');
  assert.equal(pool.liveCount('puff'),0);
});
