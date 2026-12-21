// VFX-CLOUDS-1 — hits never white out the player.
//
// Guards the structural contracts behind the four white-out fixes:
//   1. ExplosionRupture bounds every material family (mineral, armor, reactor, fuel), stays low
//      behind ship silhouettes, and carries shorter lifetimes + lower opacity.
//   2. PowerFx.bomb() seats its six-second scorch below the raised fire sheets, keeps
//      ignition compact, clears cleanly on simTime rewind (Again -> round 1), and
//      feeds the player hull position to SparkField's silhouette-clearance uniform.
//   3. Event & flipbook shaders cap peak HDR/opacity, dissolve over life, fade radially from
//      the impact center, and keep broad flash/smoke layers behind ship hulls.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { ExplosionRupture } from '../src/render/combat/explosionRupture.js';
import { createTransientVfxMaterial } from '../src/render/combat/transientVfxMaterials.js';
import { FLIPBOOK_SHEETS, createFlipbookMaterial } from '../src/render/combat/flipbookSprites.js';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { ForceSheetField, SHEET_KIND, sheetSpec } from '../src/render/vfx/kit/forceSheets.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { SPARK_SHAPE } from '../src/render/vfx/kit/sparkField.js';
import { GAS_FAMILY_BY_ID } from '../src/render/combat/gas/gasFamilies.js';
import { createExplosionPresentationMethods } from '../src/render/vfx/explosionPresentationVfx.js';
import { vfx } from '../src/render/vfx.js';
import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';

test('ExplosionRupture keeps each material family within its translucent envelope', () => {
  const cases = [
    { family: 'mineral', sourceType: 'asteroid', maxAlpha: 0.56, maxLife: 1 },
    { family: 'armor', sourceType: 'ship', cause: 'kinetic', maxAlpha: 0.42, maxLife: 0.8 },
    { family: 'reactor', sourceType: 'ship', cause: 'generic', maxAlpha: 0.42, maxLife: 0.8 },
    { family: 'fuel', sourceType: 'volatile_asteroid', maxAlpha: 0.42, maxLife: 0.8 },
  ];
  for (const { family, maxAlpha, maxLife, ...receipt } of cases) {
    const owner = new ExplosionRupture(new THREE.Scene());
    owner.emitPhase('rupture', { serial: 9, classId: 'ordinary', radius: 60, x: 0, z: 0, dirX: 1, dirZ: 0, ...receipt });
    const parcels = owner.records.filter((r) => r.alive);
    if (family === 'fuel') {
      assert.equal(parcels.length,0,'the flame sheet owns fuel without a secondary volume');
      owner.dispose();
      continue;
    }
    assert.ok(parcels.length > 0 && parcels.length <= 4, `${family} parcel count stays bounded`);
    assert.ok(parcels.every((r) => r.family === family), 'the ruptured material owns the parcel family');
    assert.ok(parcels.every((r) => r.length < 18), 'no oversized cream-white curved shell on large hits');
    assert.ok(parcels.every((r) => r.height <= 2.0 && r.y < 0), 'rupture sits below ship hulls via depth test');
    assert.ok(parcels.every((r) => r.alpha <= maxAlpha && r.life < maxLife), `${family} coverage and lifetime stay bounded`);
    const { material, geometry } = owner.mesh;
    assert.equal(material.blending, THREE.NormalBlending);
    assert.ok(material.transparent && material.depthTest && !material.depthWrite);
    assert.match(material.fragmentShader, /min\(0\.56,\s*vSurface\.y\*split\*exposure\*end/, 'shader applies the dissolve and caps parcel coverage');

    owner.update(0.16, { video: { flashReduce: true } });
    assert.equal(geometry.instanceCount, parcels.length);
    const appearance = geometry.getAttribute('aAppearance');
    parcels.forEach((record, i) => assert.equal(appearance.getX(i), Math.fround(record.alpha * 0.3)));
    owner.dispose();
  }
});

test('PowerFx Bomb seats scorch below raised fire, tracks player clearance, and clears on rewind', () => {
  const fx = new PowerFx(new THREE.Scene(), {
    toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
    flashLight: () => true,
    foundryDeck: true,
  });
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 42, z: -18 }, radius: 10 };
  const s = {
    simTime: 32,
    playerId: 1,
    entities: new Map([[1, player]]),
    entityList: [player],
    fields: { active: [] },
    settings: { video: {}, accessibility: {} },
  };
  fx.update(0.016, s);
  const uPlayer = fx.sparks.material.uniforms.uPlayer.value;
  assert.equal(uPlayer.x, 42);
  assert.equal(uPlayer.z, -18);
  assert.ok(uPlayer.w >= 10, 'player protection radius reaches SparkField shader');

  fx.bomb(42, -18, 24, 'death-blast');
  const [A, B, , D, , F] = fx.sheets.arrays;
  let scorchSlot = -1, firstFire = Infinity;
  for (let i = 0; i < fx.sheets.capacity; i++) {
    const o = i * 4;
    if (B[o + 3] <= 0) continue;
    if (D[o + 3] === SHEET_KIND.HEAT_SHIMMER) {
      scorchSlot = i;
      assert.ok(A[o + 1] < 0, 'scorch stays on the Foundry plating, below ship hulls');
      assert.equal(B[o + 3], 6);
    }
    if (D[o + 3] === SHEET_KIND.PLUME_SHEET && F[o + 2] < 0) {
      firstFire = Math.min(firstFire, i);
      assert.ok(B[o + 3] < 0.5, 'raised fire lobes cool within half a second');
    }
  }
  assert.ok(scorchSlot >= 0 && firstFire > scorchSlot, 'the surface decal draws before the raised fire');
  for (let i = 0; i < fx.sparks.highWater; i++) {
    assert.notEqual(fx.sparks.attrs[3].getW(i), SPARK_SHAPE.GLOW, 'Bomb has no radial halo sprite');
  }

  // Rewind (Again -> new round at simTime 0): clears prior run death explosion completely.
  s.simTime = 0.016;
  fx.update(0.016, s);
  assert.equal(fx.sparks.highWater, 0, 'clock rewind clears lingering sparks from the prior run');
  assert.equal(fx.sparks.mesh.visible, false);
  assert.equal(fx.shells.highWater, 0, 'no rings emitted');
  fx.dispose();
});

// The live power owner and the particle pool share one scene, so the pool's draw hook places the
// view both are charged against: a lens 100 wu up, seeing 400 x 200 wu.
function coverFight(coverBudget, settings = {}) {
  const scene = new THREE.Scene();
  const fx = new PowerFx(scene, {
    toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
    flashLight: () => true,
    foundryDeck: true,
  });
  const pool = createGpuParticlePool(scene, { coverBudget });
  const camera = new THREE.PerspectiveCamera(90, 2, 0.1, 2000);
  camera.up.set(0, 0, -1);
  camera.position.set(0, 100, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const player = { id: 1, type: 'ship', alive: true, pos: { x: -100, z: -50 }, radius: 10 };
  const state = {
    simTime: 32, playerId: 1, entities: new Map([[1, player]]), entityList: [player],
    fields: { active: [] }, settings: { video: {}, accessibility: {}, ...settings },
  };
  const step = (dt) => { state.simTime += dt; fx.update(dt, state); };
  step(0);
  pool.families.shard.mesh.onBeforeRender({ getCurrentViewport: (out) => out.set(0, 0, 1600, 800) }, scene, camera);
  pool.setCoverFrame(4, 1600 * 800);
  step(0.016);
  // Live one-shot sheets by what they are for.
  const census = () => {
    const [, , , D, , F] = fx.sheets.arrays, B = fx.sheets.arrays[1];
    const out = { core: 0, flame: 0, smoke: 0, force: 0 };
    for (let slot = 0; slot < fx.sheets.highWater; slot++) {
      if (!(fx.sheets.endTimes[slot] > fx.time)) continue;
      const o = (fx.sheets.transientBase + slot) * 4;
      if (D[o + 3] === SHEET_KIND.PLUME_SHEET) {
        out[F[o + 2] < 0 ? (B[o + 2] === 0 ? 'core' : 'flame') : 'smoke']++;
      } else if (D[o + 3] !== SHEET_KIND.HEAT_SHIMMER) out.force++;
    }
    return out;
  };
  return { fx, pool, state, step, census, dispose: () => { fx.dispose(); pool.dispose(); } };
}
const blast = (fight, i) => fight.fx.bomb(25, 25, 24, `kill-${i}`, { cast: false, hostRadius: 30, light: false });

test('overlapping blasts keep every fire core while surplus flame and smoke give way', () => {
  const free = coverFight(0), limited = coverFight(1.5);
  for (let i = 0; i < 5; i++) { blast(free, i); blast(limited, i); }
  const full = free.census(), kept = limited.census();
  assert.equal(full.core, 5);
  assert.equal(kept.core, 5, 'each blast keeps its connected core');
  assert.ok(kept.flame + kept.smoke < full.flame + full.smoke,
    `decoration gave way: ${kept.flame + kept.smoke} of ${full.flame + full.smoke}`);
  free.dispose();
  limited.dispose();
});

test('a lone blast in a quiet scene keeps every flame on the lowest budget', () => {
  const free = coverFight(0), limited = coverFight(1.5);
  blast(free, 0); blast(limited, 0);
  const full = free.census(), kept = limited.census();
  assert.equal(kept.core, full.core);
  assert.equal(kept.flame, full.flame);
  free.dispose();
  limited.dispose();
});

test('the field edge, cable and held powers survive a cell full of dust, and all cover is returned', () => {
  for (const settings of [
    {},
    { video: { motionReduce: true } },
    { video: { flashReduce: true } },
  ]) {
    const fight = coverFight(1.5, settings);
    const { fx, pool } = fight, { sheets } = fx;
    const dust = () => sheets.emit(Object.assign(sheetSpec(), {
      x0: 25, y0: 0, z0: 25, birth: fx.time, life: 0.6, p1: 0, p2: 0, p3: 0,
      w0: 20, w1: 20, height: 20, bow: 20, kind: SHEET_KIND.PLUME_SHEET, speed: 1, matter: 0.8,
    }));
    const wall = Object.assign(sheetSpec(), {
      x0: 0, y0: 0, z0: 25, birth: fx.time, life: 0.6, p1: 0, p2: 10, p3: 30, w0: 6, w1: 6, bow: 0.6,
      kind: SHEET_KIND.BOW_WALL,
    });
    const cable = Object.assign(sheetSpec(), {
      x0: -50, y0: 0, z0: 25, birth: fx.time, life: 0.6, p1: 60, p2: 0, p3: 25, w0: 1, w1: 1,
      height: 0, bow: 0, kind: SHEET_KIND.TENSION_CABLE, speed: -1,
    });
    let drawn = 0;
    while (drawn < sheets.transientCapacity && dust() >= 0) drawn++;
    assert.ok(drawn >= 8 && drawn < 40, `dust stops at the local limit: ${drawn}`);

    const edge = sheets.emit(wall), line = sheets.emit(cable);
    assert.ok(edge >= 0 && line >= 0, 'the field edge and cable are never refused');
    for (let i = 0; i < 200; i++) assert.equal(dust(), -1);
    assert.equal(sheets.arrays[3][edge * 4 + 3], SHEET_KIND.BOW_WALL, 'refused dust overwrites nothing');
    assert.equal(sheets.arrays[3][line * 4 + 3], SHEET_KIND.TENSION_CABLE);
    assert.ok(sheets.emitSustained(Object.assign(wall, { p3: 10 })) >= 0);
    assert.ok(sheets.ledger.sheets.total > 0, 'held powers are charged to the frame');

    sheets.update(fx.time, { reducedMotion: !!settings.video?.motionReduce, reducedFlash: !!settings.video?.flashReduce });
    assert.equal(sheets.material.uniforms.uFlash.value, settings.video?.flashReduce ? 0.56 : 1,
      'flash scaling is applied once, in the shader');
    assert.equal(sheets.cover.count, drawn + 2);

    fight.step(0.9);
    assert.equal(sheets.cover.count, 0, 'expiry returns every reservation');
    assert.equal(sheets.ledger.sheets.total, 0, 'the held wall was charged for its own frame only');
    assert.equal(pool.ledger.heldTotal, 0);
    assert.equal(sheets.transient.mesh.visible, false);
    assert.ok(dust() >= 0, 'the freed cell takes smoke again');
    fx.clear();
    assert.equal(pool.ledger.heldTotal, 0);
    fight.dispose();
  }
});

test('free space in the sheet ring never comes from a live field edge', () => {
  const fight = coverFight(6);
  const { fx } = fight, { sheets } = fx;
  const sheet = (kind, x) => sheets.emit(Object.assign(sheetSpec(), {
    x0: x, y0: 0, z0: 0, birth: fx.time, life: 1, p1: 0, p2: 2, p3: 4, w0: 1, w1: 1, height: 1, bow: 0.3, kind, speed: 1,
  }));
  const walls = [];
  for (let i = 0; i < 4; i++) walls.push(sheet(SHEET_KIND.BOW_WALL, 25));
  for (let i = 0; i < sheets.transientCapacity * 2; i++) sheet(SHEET_KIND.PLUME_SHEET, -175 + (i % 8) * 50);
  for (const slot of walls) assert.equal(sheets.arrays[3][slot * 4 + 3], SHEET_KIND.BOW_WALL);
  fight.dispose();
});

test('a new contact sheet spares a live one while the ring holds an expired or decorative slot', () => {
  // Two sustained slots, then a four-slot one-shot ring.
  for (const [label, kind, life] of [
    ['an expired edge', SHEET_KIND.BOW_WALL, 0.1],
    ['live smoke', SHEET_KIND.PLUME_SHEET, 5],
  ]) {
    const sheets = new ForceSheetField(new THREE.Scene(), { capacity: 6, sustainedCapacity: 2 });
    const emit = (x0, kind, life) => sheets.emit(Object.assign(sheetSpec(), { x0, birth: sheets.time, life, kind }));
    const ring = () => Array.from({ length: 4 }, (_, i) => sheets.arrays[0][(sheets.transientBase + i) * 4]);
    const drawn = () => Array.from({ length: sheets.transient.geometry.instanceCount },
      (_, i) => sheets.transient.arrays[0][i * 4]);
    sheets.update(1);
    emit(10, SHEET_KIND.BOW_WALL, 5);
    emit(20, SHEET_KIND.BOW_WALL, 5);
    emit(30, kind, life);
    emit(40, SHEET_KIND.BOW_WALL, 5);
    sheets.update(1.5);
    assert.equal(sheets.cursor, 0, 'the next write lands on a live field edge');

    assert.equal(emit(50, SHEET_KIND.BOW_WALL, 1), sheets.transientBase + 2, `${label} is what gives way`);
    assert.deepEqual(ring(), [10, 20, 50, 40]);
    sheets.update(5.9);
    assert.deepEqual(drawn(), [10, 20, 40], 'every older edge draws to the end it was authored with');
    sheets.update(6.1);
    assert.deepEqual(drawn(), []);
    sheets.dispose();
  }
});

test('a contact sheet still draws when every slot is a live contact sheet', () => {
  const sheets = new ForceSheetField(new THREE.Scene(), { capacity: 6, sustainedCapacity: 2 });
  const emit = (x0, kind) => sheets.emit(Object.assign(sheetSpec(), { x0, birth: 1, life: 5, kind }));
  sheets.update(1);
  for (let i = 0; i < 4; i++) emit(10 + i, SHEET_KIND.BOW_WALL);
  assert.equal(emit(99, SHEET_KIND.PLUME_SHEET), -1, 'smoke finds no slot');
  for (let i = 0; i < 4; i++) {
    assert.equal(emit(50 + i, SHEET_KIND.BOW_WALL), sheets.transientBase + i, 'the oldest edge is replaced in turn');
  }
  sheets.update(1.5);
  assert.equal(sheets.transient.geometry.instanceCount, 4);
  sheets.dispose();
});

test('flipbook frame selection stays constant across each instance', (t) => {
  const texture = new THREE.Texture();
  const ring = createFlipbookMaterial('ring', texture);
  t.after(() => { ring.dispose(); texture.dispose(); });
  assert.match(ring.vertexShader, /\bflat varying vec2 vPhase;/);
  assert.match(ring.vertexShader, /vPhase = aSpritePhase;/);
  assert.match(ring.fragmentShader, /\bflat varying vec2 vPhase;/);
});

test('transient glow, flipbook, and gas settings cap HDR/opacity and stay readable', () => {
  const glow = createTransientVfxMaterial('glow', 1.7);
  assert.match(glow.vertexShader, /yDrop/, 'medium/large glow volumes drop below ship roof height');
  assert.match(glow.fragmentShader, /radialFade/, 'event volumes fade radially from the impact center');
  assert.match(glow.fragmentShader, /min\(event\.a/, 'glow bucket opacity stays capped');
  glow.dispose();

  assert.ok(FLIPBOOK_SHEETS.fire.hdr <= 2.5, 'fire flipbook HDR stays below white-out');
  assert.ok(FLIPBOOK_SHEETS.spark.hdr <= 2.6, 'spark flipbook HDR stays below white-out');
  const smokeMat = createFlipbookMaterial('smoke', new THREE.Texture());
  assert.match(smokeMat.vertexShader, /backOff/, 'flipbook smoke sits behind opaque hulls');
  assert.match(smokeMat.fragmentShader, /smokeAlpha/, 'flipbook smoke alpha stays capped');
  smokeMat.dispose();

  assert.ok(GAS_FAMILY_BY_ID.combustion.opacity <= 0.7);
  assert.ok(GAS_FAMILY_BY_ID.dust.opacity <= 0.65);
  assert.ok(GAS_FAMILY_BY_ID.vent.opacity <= 0.55);

  const kinds = { SPR_COMBUSTION: 4, SPR_FLASH: 0, SPR_PUFF: 2, SPR_RING: 1 };
  const methods = createExplosionPresentationMethods(kinds);
  const entry = { x: 16, z: -5, radius: 14, classId: 'ordinary', sourceType: 'ship', serial: 1, dirX: 1, dirZ: 0 };
  function capture(phase, settings = {}) {
    const spawned = [];
    const host = {
      ...methods,
      state: { settings },
      _spawnSprite: (...args) => spawned.push(args),
    };
    host._emitPaintedExplosionBody(phase, entry);
    return { spawned };
  }
  const ignition = capture('ignition');
  const flash = ignition.spawned.find((a) => a[0] === kinds.SPR_FLASH);
  assert.ok(flash, 'ignition still delivers a punch flash');
  const [, x, y, z, life, startSize, endSize, opacity, endOpacity] = flash;
  assert.deepEqual([x, z], [entry.x, entry.z], 'the punch flash stays on the victim');
  assert.ok(Math.abs(y) <= 2 && life <= 0.12, 'ignition is seated at the hull and clears immediately');
  assert.ok(startSize < endSize && endSize < 24, 'ignition grows only within the local hull scale');
  assert.ok(opacity > 0 && opacity <= 1 && endOpacity === 0, 'the local punch fades out');

  const reduced = capture('ignition', { video: { flashReduce: true } });
  const reducedFlash = reduced.spawned.find((a) => a[0] === kinds.SPR_FLASH);
  assert.ok(reducedFlash[7] > 0 && reducedFlash[7] < opacity && reducedFlash[7] <= 0.65);

  const smoke = capture('residue').spawned.filter((a) => a[0] === kinds.SPR_PUFF);
  assert.equal(smoke.length, 2);
  assert.ok(smoke.every((a) => a[2] < 0 && a[7] <= 0.3 && a[8] < a[7]),
    'broad residue billows stay below hulls and begin translucent');
});

test('FX-41 close zoom keeps the first film, culls fringe and dims live fire and ejecta', t => {
  function capture(reduced, zoom) {
    const scene = new THREE.Scene();
    const pool = createGpuParticlePool(scene, { fragments:true, smokeSheet:new THREE.Texture() });
    t.after(()=>pool.dispose());
    const h = Object.assign(Object.create(vfx), {
      state:{settings:{video:{flashReduce:reduced}},camera:{liveZoom:zoom},entities:new Map()},
      _scene:scene, _explosions:new PhasedExplosionLifecycle(), _leanEffects:pool,
      _ent:()=>null, _eventLight(){}, _admitAndSpawnArcadeStructural(){},
      _toLocalXZ:(x,z,out)=>Object.assign(out,{x,z}), _spawnLocalXZ:{}, _ctmp:new THREE.Color(),
      _spr:Array.from({length:10},()=>({})), _freeSprites:[9,8,7,6,5,4,3,2,1,0],
      _freeSpriteCount:10, _activeSpritePos:[], _activeSprites:[], _liveSpriteCount:0, _admissionSerial:0,
    });
    h._onEnvironmentDetonated({pos:{x:16,z:-5},radius:14});
    for(let i=0;i<81;i++) h._explosions.update(0.01,h._emitExplosionPhase.bind(h));
    const [flash,film]=h._spr;
    assert.deepEqual([flash.kind,flash.x,flash.z,film.kind],[0,16,-5,4]);
    assert.ok(flash.life<=0.12 && flash.size0<flash.size1 && flash.size1<24 && flash.op1===0);
    const puff=pool.families.puff;
    assert.equal(puff.spawned,1);
    assert.ok(puff.data[1]<0 && puff.data[19]<=0.2 && puff.data[23]===0);
    return { flash:flash.op0, film:film.op0, heat:pool.families.metal.data[16],
      smoke:puff.data[13], count:h._liveSpriteCount };
  }
  const full=capture(false,144), dim=capture(true,144), tight=capture(false,24);
  assert.ok(dim.flash>0 && dim.flash<full.flash && dim.flash<=0.65);
  assert.ok(dim.film>0 && dim.film<full.film && dim.heat<full.heat);
  assert.ok(tight.count<full.count && tight.smoke<full.smoke);
});
