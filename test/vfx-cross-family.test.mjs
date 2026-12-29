import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { ActionPrimitiveComposer, createActionPrimitivePrecompileMesh, createActionSurfaceBatch } from '../src/render/vfx/actionPrimitives.js';
import { IMPACT_KIND, WeaponDischargePool } from '../src/render/forceLanguage/weaponDischargePool.js';
import { ForceSheetField, SHEET_KIND, sheetSpec } from '../src/render/vfx/kit/forceSheets.js';
import { PlasmaStreamSystem } from '../src/render/thruster/systems/plasmaStream.js';
import { installDom } from './helpers/mini-dom.mjs';
import { createRouteBeam } from '../src/ui/effects/routeBeam.js';
import { createSpring } from '../src/ui/orrery/motion.js';
import { pumpUiFrame, resetUiFrameClockForTests, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';

test('short action and discharge surfaces preserve tip samples and cross sections at lower cost', t => {
  const action = createActionSurfaceBatch(null, { capacity: 1 });
  const warm = createActionPrimitivePrecompileMesh();
  const weapon = new WeaponDischargePool(null, { capacity: 1 });
  t.after(() => {
    action.dispose();
    weapon.dispose();
    warm.geometry.dispose();
    warm.material.dispose();
    warm.dispose();
  });
  for (const [geometry, sections, sides, first] of [
    [action.geometry, 32, 12, 1 / 64],
    [warm.geometry, 32, 12, 1 / 64],
    [weapon.mesh.geometry, 24, 8, 1 / 48],
  ]) {
    const positions = geometry.attributes.position;
    assert.equal(geometry.index.count, sections * sides * 6);
    assert.equal(positions.count, (sections + 1) * (sides + 1));
    for (let i = 0; i <= sections; i++) {
      const row = i * (sides + 1);
      assert.equal(positions.getY(row), -1);
      assert.equal(positions.getY(row + sides), 1);
      if (i) assert.ok(positions.getX(row) > positions.getX(row - 1));
    }
    assert.equal(positions.getX(0), 0);
    assert.equal(positions.getX(sides + 1), Math.fround(first));
    assert.equal(positions.getX(positions.count - 2 - sides), Math.fround(1 - first));
    assert.equal(positions.getX(positions.count - 1), 1);
  }
  // A second pitch rotation sent EMP branches past a raised receiver,
  // even though both endpoints were correct in the CPU descriptor.
  assert.equal(warm.material.vertexShader.match(/mat2\(iMotion\.z,iMotion\.w/g)?.length, 1);
});

test('a quiet front after a full burst costs one slot, follows its new colour and survives a rewind', t => {
  const field = new ForceSheetField(null, { capacity: 8, sustainedCapacity: 1 });
  t.after(() => field.dispose());
  const arc = { ...sheetSpec(), kind: SHEET_KIND.BOUNDARY_ARC, p2: 28, p3: .5 };
  const visible = () => field.batches.reduce((sum, b) => sum + b.geometry.instanceCount, 0);
  field.beginSustained();
  field.emitSustained(arc);
  for (let i = 0; i < field.transientCapacity; i++) field.emit(sheetSpec());
  field.update(.1);
  assert.equal(visible(), field.capacity);
  field.beginSustained();
  field.emitSustained({ ...arc, y0: 5, b0: .25, w0: 3 });
  field.update(1, { reducedMotion: true });
  assert.equal(visible(), 1);
  const row = field.sustained.stream.array;
  assert.deepEqual([row[1], row[8], row[14]], [5, 3, .25], 'height, width and colour reach the GPU');
  assert.equal(field.material.uniforms.uMotion.value, 0);
  assert.equal(field.material.uniforms.uTime.value, 1);
  assert.match(field.material.fragmentShader, /float tick = .*\bclock\b/);
  field.update(.2);
  assert.equal(visible(), field.capacity);
  field.clear();
  assert.equal(field.time, 0);
  assert.equal(field.update(0), false);
  assert.equal(visible(), 0);
  assert.equal(field.emitSustained(arc), 0);
  field.beginSustained(); // no refresh in the next frame releases the arc
  assert.equal(field.update(.1), false);
});

test('reduced flash and motion quiet the pilot flame without delaying the live nozzle', t => {
  const stream = new PlasmaStreamSystem(THREE);
  stream.attach(new THREE.Scene());
  t.after(() => stream.dispose());
  const owner = { id: 1, radius: 14 };
  const sockets = [{ x: 0, y: 0, z: 0, ax: 0, az: 1 }];
  const drive = { drive: 1, throttle: 1, speed: 160, speedDrive: .6 };
  const u = stream._ribbons.material.uniforms;
  for (const settings of [{ reducedFlash: true }, { reducedMotion: true }, {}]) {
    for (let i = 0; i < 12; i++) {
      sockets[0].x++;
      stream.update(1 / 60, sockets, drive, settings, owner);
    }
    assert.equal(stream._ribbons.mesh.visible, true);
    assert.equal(u.uNozzlePos.value.x, sockets[0].x);
    assert.equal(u.uFlicker.value === 1, !!(settings.reducedMotion || settings.reducedFlash));
  }
});

test('HUD springs settle on a live preference change and ignore decorative kicks while reduced', t => {
  const { document, requestAnimationFrame } = globalThis;
  t.after(() => {
    resetUiFrameClockForTests();
    if (document === undefined) delete globalThis.document;
    else globalThis.document = document;
    if (requestAnimationFrame === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = requestAnimationFrame;
  });
  resetUiFrameClockForTests();
  let reduced = false;
  globalThis.document = { documentElement: { classList: { contains: () => reduced } } };
  globalThis.requestAnimationFrame = () => 1;
  const spring = createSpring();
  spring.set(1);
  pumpUiFrame(10);
  pumpUiFrame(26);
  assert.ok(spring.value > 0 && spring.value < 1);
  reduced = true;
  pumpUiFrame(42);
  assert.equal(spring.value, 1);
  spring.kick(8);
  assert.equal(uiFrameClockBusy(), false);
  reduced = false;
  spring.kick(8);
  assert.equal(uiFrameClockBusy(), true);
  spring.stop();
});

test('grinding sheds material along the seam while harvest brings it back in', () => {
  const rows = [];
  const composer = new ActionPrimitiveComposer({ material: {}, add: d => rows.push(d.slice()) }, null);
  function sample(verb, age, reduced = false) {
    rows.length = 0;
    composer.render({
      x: 3, y: 5, z: 7, angle: .4, born: 0, radius: 8, seed: .2, particlePulse: 100,
      recipe: { verb, life: 1, primitive: 'deposition', color: { r: 1, g: .6, b: .3 } },
    }, age, reduced);
    assert.deepEqual(rows.map(d => d[4]), [3, 3, 5, 3, 3]);
    const filings = rows.slice(-2);
    for (const d of filings) {
      assert.ok(Math.abs(Math.cos(d[3] - .4)) < .3);
      assert.ok(d[6] > d[5]);
    }
    return filings.map(d => d[6]);
  }
  for (const verb of ['grind', 'harvest']) {
    const early = sample(verb, .12);
    const late = sample(verb, .48);
    for (let i = 0; i < 2; i++) assert.ok(verb === 'grind' ? late[i] > early[i] : late[i] < early[i]);
    assert.deepEqual(sample(verb, .12, true), sample(verb, .48, true));
  }
});

test('the pulse pair and kinetic spall stay distinct even with identical tint and contact', t => {
  function impact(variant) {
    const pool = new WeaponDischargePool(null, { capacity: 1 });
    t.after(() => pool.dispose());
    const strips = [];
    const add = pool.batch.add.bind(pool.batch);
    pool.batch.add = d => { strips.push(d.slice()); return add(d); };
    pool.spawnImpact({ x: 0, y: 0, z: 0, ax: 1, az: 0 }, IMPACT_KIND.HULL, variant,
      { life: .16, size0: 1.9, size1: 3.3, opacity0: 1.15, pxw: .1 });
    pool.update(1 / 60);
    // Both hits retain a common contact slit, hot seat and pressure front.
    return strips.slice(2, -1);
  }
  const [long, short] = impact('pulse-bolt');
  assert.ok(long[2] < 0 && short[2] > 0);
  assert.ok(long[8] > short[8] * 1.4);
  assert.ok(Math.abs(long[5] - short[5]) < .1);
  const fan = impact('autocannon');
  assert.equal(fan.length, 3);
  assert.ok(fan[2][5] - fan[0][5] > .6);
  assert.ok(fan.every(d => d[2] === 0));
});

test('a static beam points down its last real segment and redraws only changed geometry', t => {
  const { document, restore } = installDom();
  t.after(restore);
  const mount = document.createElement('div');
  const beam = createRouteBeam(mount);
  const [line, head] = beam.svg.children;
  const path = [{ x: 5, y: 0 }, { x: 5, y: 20 }, { x: 5, y: 20 }];
  beam.setPath(path, { active: true });
  const arrow = head.getAttribute('points').split(' ').map(p => p.split(',').map(Number));
  assert.equal(head.getAttribute('opacity'), '1');
  assert.ok(arrow[1][1] < 20 && arrow[2][1] < 20);
  const original = line.setAttribute.bind(line);
  let writes = 0;
  line.setAttribute = (k, v) => { if (k === 'd') writes++; original(k, v); };
  beam.update({ points: path, active: false });
  assert.equal(writes, 0);
  assert.equal(line.classList.contains('is-flowing'), false);
  beam.setPath(path, { direction: 'from' });
  assert.equal(writes, 1);
  assert.equal(path[0].y, 0);
  assert.ok(head.getAttribute('points').startsWith('5.0,0.0 '));
  beam.setPath(path.slice(1));
  assert.equal(head.getAttribute('opacity'), '0');
  beam.dispose();
});
