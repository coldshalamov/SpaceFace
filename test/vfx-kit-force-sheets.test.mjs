// Unit contracts for ForceSheetField & PowerVisuals (POWERS-LOOK-1): pooled non-ring 3D force
// sheets, independent live sustained and transient instances, premultiplied
// HDR+absorption blending, origin reprojection, budget capping, three-beat choreography for all
// five powers, and zero NaN attribute writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  ForceSheetField,
  SHEET_BUDGET_CAPACITY,
  SHEET_CAPACITY,
  SHEET_KIND,
  SHEET_SUSTAINED_BUDGET,
  sheetSpec,
} from '../src/render/vfx/kit/forceSheets.js';
import { sparkSpec } from '../src/render/vfx/kit/sparkLook.js';
import { createKitSparks } from '../src/render/vfx/gpuParticlePool.js';
import { PowerFx, createPowerFxPrecompileGroup } from '../src/render/vfx/kit/powerFx.js';
import {
  emitBombPower,
  emitPinAnchorFired,
  emitPinAnchorLanding,
  emitPinStakeCast,
  emitPinStaked,
  emitPinStakeReleased,
  emitPlowLaunchedPower,
  emitPullPower,
  emitPullReleaseAfterglow,
  emitShovePower,
  sustainShovePower,
  sustainEnergisedTrails,
  sustainLiveCharges,
  sustainPinAnchor,
  sustainPinStakes,
  sustainPlowPower,
} from '../src/render/vfx/kit/powerVisuals.js';

test('a power lifecycle reset retires old sheets and keeps a cast received before the first new frame', t => {
  const scene = new THREE.Scene();
  const fx = new PowerFx(scene);
  t.after(() => fx.dispose());
  const state = {
    mode: 'flight', simTime: 10, entities: new Map(), entityList: [],
    fields: { active: [] }, settings: { video: {} },
  };
  const cast = (fieldId, x) => fx.onFieldDeployed({
    fieldId, kind: 'repulsor', center: { x, z: 0 }, radius: 100,
  }, state);
  const { root, material, transient } = fx.sheets;
  const { geometry } = transient;
  // FX-30 (178656e576): a repulsor cast publishes through the sustained slice
  // (sustainShovePower), not the transient ring the old three-beat reader used.
  const anchors = () => Array.from({ length: fx.sheets.geometry.instanceCount }, (_, i) => fx.sheets.attrs[0].getX(i));

  cast('old', 200);
  fx.update(0, state);
  assert.deepEqual(anchors(), [200, 200, 200]);
  fx.update(1 / 60, state);
  assert.deepEqual(anchors(), [200, 200, 200], 'a pinned world clock leaves active sheets alone');

  fx.resetLifecycle();
  assert.deepEqual(anchors(), []);
  assert.equal(root.parent, scene);
  assert.equal(fx.sheets.material, material);
  assert.equal(fx.sheets.transient.geometry, geometry);
  state.simTime = 10.05;
  fx.update(0, state);
  assert.deepEqual(anchors(), [], 'a newer save cannot inherit prior-world sheets');

  fx.resetLifecycle();
  state.simTime = 0;
  cast('new', 400);
  fx.update(0, state);
  assert.deepEqual(anchors(), [400, 400, 400], 'the first new-world frame publishes the early receipt');

  state.simTime = 0.05;
  fx.update(0, state);
  state.simTime = 0;
  fx.update(0, state);
  assert.deepEqual(anchors(), [], 'unannounced clock rewinds still clear existing sheets');
});

function makeMockFx(scene) {
  const lights = [];
  const distortions = [];
  const fx = {
    sparks: createKitSparks(scene),
    sheets: new ForceSheetField(scene),
    p: sparkSpec(),
    sheet: sheetSpec(),
    local: { x: 0, z: 0 },
    time: 1.0,
    reduced: { motion: false, flash: false },
    budgetActive: false,
    echoes: new Map(),
    wells: new Map(),
    trails: new Map(),
    sched: [],
    pendingHits: [],
    pin: null,
    plow: null,
    stats: { casts: 0, particles: 0, sheets: 0, lights: 0, boundaries: 0 },
    host: {
      foundryDeck: true,
      toLocal: (x, z, out) => { out.x = x; out.z = z; return out; },
      flashLight: (pos, color, peak, decay, dist) => { lights.push({ pos, color, peak, decay, dist }); return true; },
      distortion: (spec) => { distortions.push(spec); },
    },
    _toLocal(x, z) { this.local.x = x; this.local.z = z; return this.local; },
    _spark(x, y, z, vx, vy, vz, birth, life, size0, size1, drag, stretch, r0, g0, b0, r1, g1, b1, shape, blend) {
      const p = this.p;
      p.x = x; p.y = y; p.z = z; p.vx = vx; p.vy = vy; p.vz = vz; p.birth = birth; p.life = life;
      p.size0 = size0; p.size1 = size1; p.drag = drag; p.stretch = stretch;
      p.r0 = r0; p.g0 = g0; p.b0 = b0; p.r1 = r1; p.g1 = g1; p.b1 = b1; p.shape = shape; p.blend = blend;
      p.cx = 0; p.cz = 0; p.accel = 0; p.swirl = 0;
      this.sparks.emit(p);
      this.stats.particles++;
    },
    _pullMotes(x, z, R, seed, base, n, t0) {
      for (let i = 0; i < n; i++) {
        this._spark(x + R, 1.3, z, 0, 0, 0, t0, 0.8, 2, 1, 0, 0.08, 1, 1, 2, 4, 4, 7, 0, 0);
      }
    },
    lights,
    distortions,
  };
  return fx;
}

function assertFiniteBuffers(sheets) {
  for (let a = 0; a < sheets.arrays.length; a++) {
    const arr = sheets.arrays[a];
    for (let i = 0; i < arr.length; i++) {
      assert.ok(Number.isFinite(arr[i]), `sheet buffer ${a}[${i}] must be finite (got ${arr[i]})`);
    }
  }
  // Every emitted BOW_WALL instance must keep halfSpan <= 1.25 (strictly open, never a closed ring).
  const [, B, C, D] = sheets.arrays;
  for (let slot = 0; slot < sheets.capacity; slot++) {
    const o = slot * 4;
    if (B[o + 3] === 0) continue;
    if (D[o + 3] === SHEET_KIND.BOW_WALL) {
      assert.ok(Math.abs(C[o + 3]) <= 1.25 + 1e-6, `BOW_WALL slot ${slot} halfSpan ${C[o + 3]} must stay < 1.25 rad`);
    }
  }
}

test('ForceSheetField uses premultiplied HDR+matter blending and clamps BOW_WALL below a closed ring', () => {
  const scene = new THREE.Scene();
  const sheets = new ForceSheetField(scene);
  assert.equal(sheets.capacity, SHEET_CAPACITY);
  assert.equal(sheets.material.blending, THREE.CustomBlending);
  assert.equal(sheets.material.blendSrc, THREE.OneFactor);
  assert.equal(sheets.material.blendDst, THREE.OneMinusSrcAlphaFactor);
  assert.equal(sheets.material.depthWrite, false);
  assert.equal(sheets.material.toneMapped, false);
  assert.match(sheets.material.vertexShader, /clamp\(abs\(fC\.w\), 0\.08, 1\.25\)/,
    'BOW_WALL angular half-span is hard-clamped well below PI so it can never draw a closed ring');
  sheets.dispose();
  assert.equal(scene.children.length, 0);
});

test('ForceSheetField reprojects both sustained and transient anchors accurately', () => {
  const sheets = new ForceSheetField(new THREE.Scene(), { capacity: 16, sustainedCapacity: 8 });
  const s = sheetSpec();
  sheets.beginSustained();
  s.x0 = 10; s.y0 = 1; s.z0 = 20; s.p1 = 110; s.p2 = 1; s.p3 = 80;
  s.kind = SHEET_KIND.TENSION_CABLE;
  const sustIdx = sheets.emitSustained(s);
  assert.equal(sustIdx, 0);

  s.x0 = 10; s.y0 = 1; s.z0 = 20; s.birth = 0; s.life = 1;
  s.p1 = 0.5; s.p2 = 20; s.p3 = 120; s.kind = SHEET_KIND.BOW_WALL;
  const bowIdx = sheets.emit(s);

  s.x0 = 10; s.y0 = 1; s.z0 = 20; s.p1 = 110; s.p2 = 1; s.p3 = 80;
  s.kind = SHEET_KIND.TENSION_CABLE;
  const cabIdx = sheets.emit(s);

  sheets.reproject(-50, 30);
  const [A, B] = sheets.arrays;
  assert.equal(A[sustIdx * 4], -40); assert.equal(A[sustIdx * 4 + 2], 50);
  assert.equal(B[sustIdx * 4], 60); assert.equal(B[sustIdx * 4 + 2], 110);
  assert.equal(A[bowIdx * 4], -40); assert.equal(A[bowIdx * 4 + 2], 50);
  assert.equal(B[bowIdx * 4], 0.5, 'BOW_WALL heading is not shifted on reproject');
  assert.equal(A[cabIdx * 4], -40); assert.equal(A[cabIdx * 4 + 2], 50);
  assert.equal(B[cabIdx * 4], 60); assert.equal(B[cabIdx * 4 + 2], 110);
  sheets.dispose();
});

test('ForceSheetField sustained slice resets cleanly with zero ghosting and respects low-budget cap', () => {
  const sheets = new ForceSheetField(new THREE.Scene());
  sheets.setBudgetActive(true);
  const s = sheetSpec();

  sheets.beginSustained();
  for (let i = 0; i < SHEET_SUSTAINED_BUDGET + 8; i++) sheets.emitSustained(s);
  sheets.update(0.1, { budgetActive: true });
  assert.equal(sheets.sustainedCursor, SHEET_SUSTAINED_BUDGET);
  assert.equal(sheets.geometry.instanceCount, SHEET_SUSTAINED_BUDGET);
  assert.equal(sheets.mesh.visible, true);

  sheets.beginSustained();
  for (let i = 0; i < 3; i++) sheets.emitSustained(s);
  sheets.update(0.12, { budgetActive: true });
  assert.equal(sheets.geometry.instanceCount, 3);
  const B = sheets.arrays[1];
  assert.equal(B[2 * 4 + 3], -1.0, 'active sustained slot carries sustained sentinel');
  assert.equal(B[3 * 4 + 3], 0.0, 'retired sustained slot is zeroed immediately');

  sheets.beginSustained();
  s.birth = 0.12; s.life = 0.25;
  for (let i = 0; i < 150; i++) sheets.emit(s);
  sheets.update(0.20, { budgetActive: true });
  assert.equal(sheets.geometry.instanceCount, 0);
  assert.equal(sheets.mesh.visible, false);
  assert.equal(sheets.transient.geometry.instanceCount, SHEET_BUDGET_CAPACITY - SHEET_SUSTAINED_BUDGET);
  assert.equal(sheets.transient.mesh.visible, true);

  sheets.beginSustained();
  sheets.update(0.60, { budgetActive: true });
  assert.equal(sheets.geometry.instanceCount, 0);
  assert.equal(sheets.mesh.visible, false);
  assert.equal(sheets.transient.mesh.visible, false);

  sheets.clear();
  assert.equal(sheets.highWater, 0);
  sheets.dispose();
});

test('sustained powers send one contiguous stream per draw in blend order, including origin shifts', () => {
  const sheets = new ForceSheetField(new THREE.Scene());
  const s = sheetSpec();
  sheets.beginSustained();
  sheets.emitSustained(s);
  s.kind = SHEET_KIND.TENSION_CABLE; s.height = 0;
  for (let i = 1; i <= 2; i++) sheets.emitStraightSustained(Object.assign(s, { x0: i, p1: 10 + i }));
  sheets.emitSustained(Object.assign(s, { x0: 3, p1: 13 }));
  sheets.update(1);
  const draws = [sheets.sustained, sheets.straight, sheets.trailing];
  const checkRecords = () => {
    let row = 0;
    for (const { attrs, geometry } of draws) {
      const stream = attrs[0].data;
      assert.ok(attrs.every(a => a.data === stream));
      assert.deepEqual(stream.updateRanges, [{ start: 0, count: geometry.instanceCount * 24 }]);
      for (let i = 0; i < geometry.instanceCount; i++, row++) {
        attrs.forEach((a, col) => assert.deepEqual([a.getX(i), a.getY(i), a.getZ(i), a.getW(i)],
          Array.from(sheets.arrays[col].subarray(row * 4, row * 4 + 4))));
      }
    }
    assert.equal(row, 4);
  };
  checkRecords();
  sheets.reproject(24, -15);
  checkRecords();
  assert.equal(sheets.straight.attrs[1].getX(1), 36);
  sheets.dispose();
});

test('transients submit only live slots and keep exact ring order after holes, wraps and skipped draws', () => {
  const sheets = new ForceSheetField(new THREE.Scene(), { capacity: 7, sustainedCapacity: 4 });
  const s = sheetSpec();
  const emit = (x, birth, life) => sheets.emit(Object.assign(s, { x0: x, birth, life }));
  const batch = sheets.transient;
  const visibleX = () => Array.from({ length: batch.geometry.instanceCount }, (_, i) => batch.arrays[0][i * 4]);

  emit(10, 0.1, 0.9);
  sheets.update(0.1);
  assert.equal(sheets.geometry.instanceCount, 0);
  assert.deepEqual(visibleX(), [10]);
  assert.equal(batch.geometry.index.count / 3, 384);

  // No draw has cleared the upload range for slot zero yet. The lower row remains pending.
  emit(20, 0.1, 0.2);
  emit(30, 0.5, 0.8);
  sheets.update(0.2);
  assert.deepEqual(visibleX(), [10, 20]);
  assert.deepEqual(batch.attrs[0].updateRanges, [{ start: 0, count: 8 }]);
  const unchangedVersion = batch.attrs[0].version;
  sheets.update(0.2);
  assert.equal(batch.attrs[0].version, unchangedVersion, 'pausing the clock does no transient upload work');

  sheets.update(0.5);
  assert.deepEqual(visibleX(), [10, 30], 'expired interior slot and future births do not submit');
  // Protected births search expired/lower-lane slots first; a live protected sheet is
  // overwritten only when the whole ring holds live protected sheets.
  emit(40, 0.5, 0.8);
  sheets.update(0.5);
  assert.deepEqual(visibleX(), [10, 40, 30], 'wrapping reuses the expired slot and preserves its live protected neighbor');
  sheets.reproject(100, 0);
  assert.deepEqual(visibleX(), [110, 140, 130]);
  sheets.update(0.5);
  assert.deepEqual(visibleX(), [110, 140, 130], 'reprojection of resident data and the ring agrees');
  emit(120, 0.5, 0.8);
  emit(130, 0.5, 0.8);
  sheets.update(0.5);
  batch.attrs.forEach(attr => attr.clearUpdateRanges());
  const colorVersion = batch.attrs[3].version;
  emit(150, 0.5, 0.8);
  sheets.update(0.5);
  assert.equal(batch.attrs[3].version, colorVersion, 'changing position does not upload unchanged color');
  assert.deepEqual(batch.attrs[0].updateRanges, [{ start: 4, count: 1 }]);
  sheets.update(2);
  assert.equal(batch.mesh.visible, false);
  sheets.dispose();
});

test('switching the sheet budget keeps existing high-slot births until they expire', () => {
  const sheets = new ForceSheetField(new THREE.Scene());
  const s = Object.assign(sheetSpec(), { birth: 0.1, life: 0.45 });
  for (let i = 0; i < 70; i++) sheets.emit(s);
  sheets.update(0.2, { budgetActive: false });
  assert.equal(sheets.transient.geometry.instanceCount, 70);
  sheets.update(0.25, { budgetActive: true });
  assert.equal(sheets.transient.geometry.instanceCount, 70);
  assert.ok(sheets.emit(s) - sheets.transientBase < 64, 'new births respect the lower cap');
  sheets.update(0.6, { budgetActive: true });
  assert.equal(sheets.transient.geometry.instanceCount, 0);
  sheets.update(0.7, { budgetActive: false });
  assert.equal(sheets.transient.mesh.visible, false, 'a budget raise cannot resurrect expired births');
  sheets.dispose();
});

test('PowerVisuals emits finite, ring-free three-beat force sheets for all five powers', () => {
  const scene = new THREE.Scene();
  const fx = makeMockFx(scene);
  const me = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 10 };
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 80, z: 12 }, vel: { x: 180, z: 15 }, radius: 14, data: { energisedUntil: 4 } };
  const charge = { id: 9, type: 'charge', alive: true, pos: { x: 75, z: 8 }, rot: 0.4, data: { armed: true } };
  const state = {
    simTime: 1.0,
    playerId: 1,
    entities: new Map([[1, me], [5, rock], [9, charge]]),
    entityList: [me, rock, charge],
    fields: {
      active: [{ id: 'c1', ownerId: 1, kind: 'cone', center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 260, halfAngleRad: 0.56 }],
      plow: { held: [{ id: 5, f: 80, l: 12 }] },
    },
    massSeedStakes: { list: [{ targetId: 5, pos: { x: 120, z: 45 }, started: true }] },
  };
  const shoveFrontDelay = (d, R) => 0.34 * (1 - Math.pow(1 - Math.max(0, Math.min(1, d / R)), 1 / 2.6));

  // 1. Shove
  emitShovePower(fx, 0, 0, 170, 's1', state, { shoveFrontDelay, SHOVE_FRONT_S: 0.34, SHOVE_EASE: 2.6, seed: 101 });
  // FX-30 (178656e576): emit registers the echo; sustainShovePower writes the fronts.
  sustainShovePower(fx, state);
  assert.equal(fx.stats.sheets, 3, 'Shove emits three separated thin pressure-front ridges');
  // 2. Pull + release afterglow
  emitPullPower(fx, 90, 20, 190, 'w1', state, { seed: 202 });
  emitPullReleaseAfterglow(fx, { x: 90, z: 20, R: 190, seed: 202 }, fx.time + 1.0);
  // 3. Pin (stake + anchor)
  fx.sheets.beginSustained();
  emitPinStakeCast(fx, { from: { x: 0, z: 0 }, to: { x: 80, z: 12 }, startAt: 1, endAt: 1.15 }, state);
  emitPinStaked(fx, { targetId: 5, pos: { x: 120, z: 45 } }, state, 303);
  sustainPinStakes(fx, state);
  emitPinStakeReleased(fx, { targetId: 5, pos: { x: 120, z: 45 } }, state, 304);
  emitPinAnchorFired(fx, { seedId: 12, spawnPos: { x: 0, z: 0 }, lockPos: { x: 90, z: 0 } }, 305);
  emitPinAnchorLanding(fx, { seedId: 12, pos: { x: 90, z: 0 } }, false, 306);
  emitPinAnchorLanding(fx, { seedId: 12, pos: { x: 90, z: 0 } }, true, 307);
  sustainPinAnchor(fx, fx.pin);
  // 4. Bomb (armed anticipation + blast)
  sustainLiveCharges(fx, state);
  emitBombPower(fx, 75, 8, 48, 'b1', { shoves: [{ dx: 1, dz: 0 }] }, 404);
  // 5. Plow (bulldoze + launch + energised wake)
  sustainPlowPower(fx, state, () => 505);
  sustainEnergisedTrails(fx, state);
  emitPlowLaunchedPower(fx, { dir: { x: 1, z: 0 } }, state, 506);

  fx.sheets.update(fx.time);
  assert.ok(fx.sheets.sustainedCursor > 0, 'sustained powers write into frame-immediate slice');
  assert.ok(fx.sheets.highWater > 0, 'transient beats write into GPU-timed ring buffer');
  assertFiniteBuffers(fx.sheets);

  fx.sparks.dispose();
  fx.sheets.dispose();
});

test('Pin flies between real heights and the tooth follows a changing hull while the stake stays put', () => {
  const fx = makeMockFx(new THREE.Scene());
  const from = { x: 0, y: 82, z: 0 }, to = { x: 80, y: 22, z: 0 };
  const ship = { id: 5, alive: true, radius: 10, pos: { ...to }, type: 'ship' };
  const state = { simTime: 1, entities: new Map([[5, ship]]) };
  const [A, B, , , , F] = fx.sheets.arrays;
  const offset = 4 * fx.sheets.transientBase;
  emitPinStakeCast(fx, { from, to, targetId: 5, startAt: 1.12 }, state);
  assert.equal(A[offset + 1], 87.5);
  assert.equal(B[offset + 1], -60);
  assert.equal(B[offset + 2], 80);
  assert.ok(Math.abs(F[offset + 2] + 1 / 100) < 1e-6);
  assert.equal(fx.p.y, 27.5);
  emitPinStaked(fx, { targetId: 5, pos: to }, state, 10);
  assert.equal(fx.lights.at(-1).pos.y, 34);
  assert.equal(fx.p.y, 26.5);
  ship.pos.y = 37;
  const impactCount = fx.sparks.emitted;
  fx.sheets.beginSustained();
  sustainPinStakes(fx, state);
  assert.equal(A[1], 35.5, 'fixed stake');
  assert.equal(A[5], 50.5, 'jaw');
  assert.equal(A[9], 39.5, 'ship end of cable');
  assert.equal(B[9], 38, 'stake end of cable');
  for (const dt of [0, 1 / 60, 1 / 20]) {
    fx.time += dt;
    fx.sheets.beginSustained();
    sustainPinStakes(fx, state);
    assert.equal(fx.sparks.emitted, impactCount, 'the held braid leaves no free particles at previous hull poses');
    assert.ok(fx.sheets.arrays[4][11] > 0.5, 'armored cable carries the moving highlights');
  }
  emitPinStakeReleased(fx, { targetId: 5 }, state, 11);
  assert.equal(A[offset + 5], 39.5);
  assert.equal(B[offset + 5], 38);
  emitPinAnchorFired(fx, { seedId: 9, spawnPos: from, lockPos: from }, 12, state);
  emitPinAnchorLanding(fx, { seedId: 9, pos: from }, true, 13);
  fx.sheets.beginSustained();
  sustainPinAnchor(fx, fx.pin);
  assert.equal(A[1], 83);
  assert.equal(fx.lights.at(-1).pos.y, 94);
  fx.sparks.dispose();
  fx.sheets.dispose();
});

test('a carried Bomb keeps its level from armed lamp to airborne fire, chips and fading light', () => {
  const fx = makeMockFx(new THREE.Scene());
  const rock = { id: 6, alive: true, type: 'asteroid', radius: 10, rot: 0,
    pos: { x: 13, y: 85, z: 29 }, vel: { x: 2, y: -12, z: 0 } };
  const mine = { id: 7, type: 'charge', alive: true, pos: { x: 23, y: 85, z: 29 },
    data: { hostId: 6, localOffset: { x: 10, z: 0 }, armed: true } };
  const state = { entityList: [mine, rock], entities: new Map([[6, rock], [7, mine]]) };
  fx.sheets.beginSustained();
  sustainLiveCharges(fx, state);
  assert.ok(Math.abs(fx.sheets.arrays[0][1] - 88.2) < .001);
  assert.ok(Math.abs(fx.lights.at(-1).pos.y - 89.7) < .001);
  rock.alive = mine.alive = false;
  emitBombPower(fx, 23, 29, 48, 7, { hostRadius: 10 }, 404);
  assert.equal(fx.p.vy, -12);
  assert.equal(fx.p.y, 86.5);
  assert.equal(fx.distortions.at(-1).y, 86);
  assert.equal(fx.lights.at(-1).pos.y, 101);
  assert.equal(fx.sheets.arrays[0][4 * fx.sheets.transientBase + 1], 86, 'fire is on the hull and the deck was out of reach');
  fx.time += .1;
  sustainLiveCharges(fx, state);
  assert.equal(fx.lights.at(-1).pos.y, 101);
  fx.sparks.dispose();
  fx.sheets.dispose();
});

test('PowerVisuals render Pin receipts, a Bomb lamp and authoritative Plow capture ids', () => {
  const scene = new THREE.Scene();
  const fx = makeMockFx(scene);
  fx._seen = new Set();
  fx.activeStakes = new Map();
  fx._chargeSeenAt = new Map();
  fx._chargeBlinkNext = new Map();
  fx._plowPocket = [];

  const me = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 10 };
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 75, z: 10 }, vel: { x: 0, z: 0 }, radius: 12 };
  const charge = { id: 9, type: 'charge', alive: true, pos: { x: 70, z: 8 }, vel: { x: 0, z: 0 }, rot: 0.2, data: {} };
  const workerState = {
    simTime: 2.0,
    playerId: 1,
    entities: new Map([[1, me], [5, rock], [9, charge]]),
    entityList: [me, rock, charge],
    fields: {
      active: [{ id: 'cone', ownerId: 1, kind: 'cone', center: { x: 0, z: 0 }, dir: { x: 1, z: 0 }, radius: 260, halfAngleRad: 0.56 }],
      plow: { held: [{ id: 5, f: 75, l: 10 }] }, // authoritative captured ids from the simulation owner
    },
    massSeedStakes: { list: [] }, // empty on main thread in worker mode
  };

  // Pin staked via bus receipt -> activeStakes draws taut cable even with empty massSeedStakes.list
  emitPinStaked(fx, { targetId: 5, pos: { x: 115, z: 40 } }, workerState, 901);
  fx.sheets.beginSustained();
  sustainPinStakes(fx, workerState);
  const afterPinSust = fx.sheets.sustainedCursor;
  assert.equal(afterPinSust, 3, 'worker-safe Pin seats the first tooth alongside its stake and cable');

  // Charge presentation retains one tiny lamp, including snapshots without data.armed.
  sustainLiveCharges(fx, workerState);
  const afterChargeSust = fx.sheets.sustainedCursor;
  assert.equal(afterChargeSust, afterPinSust + 1, 'worker-safe Bomb draws one raised charge lamp');

  // Plow uses the authoritative captured set; free rocks never receive capture arcs.
  sustainPlowPower(fx, workerState, () => 902);
  const afterPlowSust = fx.sheets.sustainedCursor;
  assert.equal(afterPlowSust, afterChargeSust + 11, 'two prongs, two rails, one cargo grip and the leading wall');
  assert.equal(fx.stats.plowHeldBodies, 1);

  fx.sheets.update(fx.time);
  assertFiniteBuffers(fx.sheets);
  fx.sparks.dispose();
  fx.sheets.dispose();
});

test('power recipes preserve open fronts, authoritative flight timing, and warmed pooled materials', () => {
  const scene = new THREE.Scene();
  const me = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 10 };
  const rock = { id: 5, type: 'asteroid', alive: true, pos: { x: 80, z: 12 }, vel: { x: 0, z: 0 }, radius: 14 };
  const state = {
    simTime: 2.0,
    playerId: 1,
    entities: new Map([[1, me], [5, rock]]),
    entityList: [me, rock],
    fields: { active: [] },
    massSeedStakes: { list: [{ targetId: 5, pos: { x: 112, z: 24 }, started: true }] },
  };
  const shoveFrontDelay = (d, R) => 0.34 * (1 - Math.pow(1 - Math.max(0, Math.min(1, d / R)), 1 / 2.6));

  // Radial Shove uses three thin separated pressure-front segments; no closed circumference.
  const fxShove = makeMockFx(scene);
  emitShovePower(fxShove, 0, 0, 170, 's2', state, { shoveFrontDelay, SHOVE_FRONT_S: 0.34, SHOVE_EASE: 2.6, seed: 707 });
  sustainShovePower(fxShove, state);
  let shoveBowWalls = 0;
  let shovePlumes = 0;
  const [, sB, , sD] = fxShove.sheets.arrays;
  for (let slot = 0; slot < fxShove.sheets.capacity; slot++) {
    const o = slot * 4;
    if (sB[o + 3] === 0) continue;
    if (sD[o + 3] === SHEET_KIND.BOW_WALL) shoveBowWalls++;
    if (sD[o + 3] === SHEET_KIND.PLUME_SHEET) shovePlumes++;
  }
  assert.equal(shoveBowWalls, 3, 'three separated open fronts follow the radial force');
  assert.equal(shovePlumes, 0, 'outward deck matter is pooled particles, with no fabricated forward cone');
  assert.equal(fxShove.distortions.length, 3);
  assert.ok(fxShove.distortions.every(front => front.mode === 2 && front.arcSpan < Math.PI));
  fxShove.sparks.dispose();
  fxShove.sheets.dispose();

  // Bomb: zero BOW_WALL ring segments, volumetric boiling fireball + dark smoke plumes
  const fxBomb = makeMockFx(scene);
  emitBombPower(fxBomb, 75, 8, 48, 'b2', { shoves: [{ dx: 1, dz: 0 }] }, 808);
  let bombBowWalls = 0;
  let bombFirePlumes = 0;
  let bombSmokePlumes = 0;
  const [, bB, , bD, , bF] = fxBomb.sheets.arrays;
  for (let slot = 0; slot < fxBomb.sheets.capacity; slot++) {
    const o = slot * 4;
    if (bB[o + 3] === 0) continue;
    if (bD[o + 3] === SHEET_KIND.BOW_WALL) bombBowWalls++;
    if (bD[o + 3] === SHEET_KIND.PLUME_SHEET) {
      if (bF[o + 2] < 0) bombFirePlumes++;
      else bombSmokePlumes++;
    }
  }
  assert.equal(bombBowWalls, 0, 'Bomb must emit ZERO BOW_WALL ring/arc segments');
  assert.ok(bombFirePlumes >= 7, `Bomb emits multi-lobed volumetric boiling fireball (${bombFirePlumes})`);
  assert.ok(bombSmokePlumes >= 4, `Bomb emits rolling dark detonation smoke plumes (${bombSmokePlumes})`);
  fxBomb.sparks.dispose();
  fxBomb.sheets.dispose();

  // Pin: honors real sim stakeCast payload (startAt = now + flightS, endAt = startAt + holdS)
  // The held state is a thin taut cable and one compact bright spike.
  const fxPin = makeMockFx(scene);
  fxPin.time = 2.0;
  emitPinStakeCast(fxPin, { from: { x: 0, z: 0 }, to: { x: 120, z: 0 }, startAt: 2.12, endAt: 7.12 }, state);
  let lastSparkBirth = 0;
  for (let i = 0; i < fxPin.sparks.highWater; i++) lastSparkBirth = Math.max(lastSparkBirth, fxPin.sparks.attrs[0].getW(i));
  assert.ok(Math.abs(lastSparkBirth - 2.12) < 1e-4, `Pin stakeCast uses real flightS = startAt - now (${lastSparkBirth})`);

  fxPin.sheets.beginSustained();
  sustainPinStakes(fxPin, state);
  const [, pB, pC, pD, pE] = fxPin.sheets.arrays;
  let tautCables = 0;
  let stakes = 0;
  for (let slot = 0; slot < fxPin.sheets.sustainedCursor; slot++) {
    const o = slot * 4;
    if (pB[o + 3] >= 0) continue;
    if (pD[o + 3] === SHEET_KIND.TENSION_CABLE && pC[o] <= 2 && pC[o + 2] === 0) tautCables++;
    if (pD[o + 3] === SHEET_KIND.CLAMP_VANE && pC[o] <= 10) stakes++;
  }
  assert.equal(tautCables, 1, 'Pin renders one straight taut cable');
  assert.equal(stakes, 4, 'A restored Pin has its spike and three seated teeth');
  fxPin.sparks.dispose();
  fxPin.sheets.dispose();

  // Precompile warms the ordinary kit geometry, including each force-sheet partition.
  const preGroup = createPowerFxPrecompileGroup();
  const meshes = [];
  preGroup.traverse(mesh => { if (mesh.isMesh) meshes.push(mesh); });
  const names = meshes.map(mesh => mesh.name);
  assert.ok(names.includes('SF_Kit_SparkField') && names.includes('SF_Kit_ForceSheets'));
  for (const mesh of meshes) {
    assert.equal(mesh.visible, true, `${mesh.name} visible for precompile`);
    assert.ok((mesh.isInstancedMesh ? mesh.count : mesh.geometry.instanceCount) >= 1, `${mesh.name} has a precompile instance`);
  }
});
