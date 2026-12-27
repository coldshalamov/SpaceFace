// inf-salvage-lamp — a wreck whose salvagePool still pays is something you can SEE.
//
// A fresh kill worth thousands and a worked-out husk were identical wrecks in the picture: the
// salvage pool truth lived on `data.salvagePool` and no renderer read it, so the player had to
// beam every hulk to learn which one was worth a stop. Now a paying wreck wears a slow amber
// work-lamp (the dock-sodium family tint) and a stripped husk goes dark.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { vfx } from '../src/render/vfx.js';

import {
  createSalvageLampGeometry,
  SALVAGE_LAMP_CAP,
  SALVAGE_LAMP_FLOOR,
  SALVAGE_LAMP_PERIOD_S,
  SALVAGE_LAMP_QUADS_PER_WRECK,
  SALVAGE_LAMP_REDUCED_PERIOD_MUL,
  salvageLampGlow01,
  salvageLampHalfWidthWu,
  salvageLampLive,
  salvageLampPhase,
  writeSalvageLampQuads,
} from '../src/render/salvageLamp.js';

test('a wreck with any live pool entry pays — the same truth the beam and aftermath read', () => {
  assert.equal(salvageLampLive({ cmdty_scrap_metal: 4 }), true);
  assert.equal(salvageLampLive({ cmdty_scrap_metal: 0, cmdty_refined_metals: 0.5 }), true);
  // Worked out: every entry drained.
  assert.equal(salvageLampLive({ cmdty_scrap_metal: 0 }), false);
  // Set dressing and env husks carry no pool at all.
  assert.equal(salvageLampLive(null), false);
  assert.equal(salvageLampLive(undefined), false);
  assert.equal(salvageLampLive('not a pool'), false);
});

test('the lamp breathes on sim time with a per-wreck phase, and never drops below its floor', () => {
  const samples = [];
  for (let t = 0; t < 8; t += 0.05) samples.push(salvageLampGlow01('wreck_7', t, false));
  const lo = Math.min(...samples);
  const hi = Math.max(...samples);
  assert.ok(lo >= SALVAGE_LAMP_FLOOR - 1e-9, 'a paying lamp keeps a lit floor');
  assert.ok(hi > lo + 0.3, 'the breath is visible, not a flat glow');
  // Two wrecks never pulse in lockstep.
  const a = salvageLampGlow01('wreck_7', 3.3, false);
  const b = salvageLampGlow01('wreck_11', 3.3, false);
  assert.notEqual(a, b);
  // The clock is the sim clock: a frozen sim holds the breath still.
  assert.equal(salvageLampGlow01('wreck_7', 5, false), salvageLampGlow01('wreck_7', 5, false));
});

test('reduced motion stretches the breath period and never darkens the lamp', () => {
  const reduced = [];
  for (let t = 0; t < 72; t += 0.1) reduced.push(salvageLampGlow01('wreck_3', t, true));
  const lo = Math.min(...reduced);
  const hi = Math.max(...reduced);
  assert.ok(lo >= SALVAGE_LAMP_FLOOR - 1e-9, 'the floor survives reduced motion');
  assert.ok(hi > lo + 0.3, 'reduced motion slows the breath, it does not silence it');
  assert.equal(
    salvageLampGlow01('wreck_3', 600, true),
    salvageLampGlow01('wreck_3', 600 + SALVAGE_LAMP_PERIOD_S * SALVAGE_LAMP_REDUCED_PERIOD_MUL, true),
    'the reduced period is the authored multiple',
  );
  // And the same instant reads differently under the two clocks — the breath really is slower.
  assert.notEqual(salvageLampGlow01('wreck_3', 0.3, false), salvageLampGlow01('wreck_3', 0.3, true));
});

test('lamp size follows the wreck radius, NaN-safe', () => {
  assert.equal(salvageLampHalfWidthWu(8), 8 * 0.95);
  assert.equal(salvageLampHalfWidthWu(0), 7 * 0.95, 'a bodyless radius falls back to the wreck default');
  assert.equal(salvageLampHalfWidthWu(NaN), 7 * 0.95);
  assert.equal(salvageLampHalfWidthWu(40), 40 * 0.95, 'a capital husk glows wider');
});

test('phases are deterministic and spread across wrecks', () => {
  const seen = new Set();
  for (let i = 0; i < 40; i++) seen.add(salvageLampPhase(`wreck_${i}`));
  assert.equal(seen.size, 40);
  assert.equal(salvageLampPhase('wreck_7'), salvageLampPhase('wreck_7'), 'same id, same phase — no wall time');
});

test('one wreck writes exactly its tears and sparks into the shared pool, appends, and reports the pool total', () => {
  const out = createSalvageLampGeometry();
  assert.equal(out.quadCapacity, SALVAGE_LAMP_CAP * SALVAGE_LAMP_QUADS_PER_WRECK);
  writeSalvageLampQuads(out, 100, -40, 8, 0.7, 0);
  assert.equal(out.indexCount, SALVAGE_LAMP_QUADS_PER_WRECK * 6);
  // A second wreck appends; the reported count is the pool total, not one wreck's share.
  writeSalvageLampQuads(out, -200, 500, 6, 0.5, out.indexCount / 6);
  assert.equal(out.indexCount, 2 * SALVAGE_LAMP_QUADS_PER_WRECK * 6);
  // Every glint is a thin sliver flat on the play plane near the wreck: hot across its waist, black at both points,
  // so nothing in it can draw as a flat card.
  const { positions: p, colors: c } = out;
  for (let q = 0; q < SALVAGE_LAMP_QUADS_PER_WRECK; q++) {
    const corner = v => [p[(q * 4 + v) * 3], p[(q * 4 + v) * 3 + 2]];
    const heat = v => c[(q * 4 + v) * 3];
    const far = (a, b) => Math.hypot(corner(a)[0] - corner(b)[0], corner(a)[1] - corner(b)[1]);
    assert.ok(Math.abs(p[q * 12 + 1] - 0.45) < 1e-6);
    assert.ok(far(0, 2) < 8 * 0.11 && far(1, 3) > far(0, 2) * 1.2, 'a sliver, not a square');
    assert.ok(Math.hypot(corner(0)[0] - 100, corner(0)[1] + 40) < 8 * 1.6, 'on the wreck');
    assert.equal(heat(1) + heat(3), 0, 'the points fade out');
    assert.ok(heat(0) > c[q * 12 + 1] && c[q * 12 + 1] > c[q * 12 + 2], 'sodium amber');
  }
});

test('sparks leave the torn plate on the sim clock, and reduced motion holds them still', () => {
  const at = (simTime, reduced) => {
    const out = createSalvageLampGeometry();
    writeSalvageLampQuads(out, 0, 0, 8, 0.7, 0, 'wreck_7', simTime, reduced);
    return Array.from(out.positions);
  };
  assert.deepEqual(at(4, false), at(4, false));
  assert.notDeepEqual(at(4, false), at(4.2, false));
  assert.deepEqual(at(4, true), at(4.2, true));
});

test('a dark lamp writes nothing — the pool total is unchanged', () => {
  const out = createSalvageLampGeometry();
  writeSalvageLampQuads(out, 100, -40, 8, 0, 0);
  assert.equal(out.indexCount, 0);
  writeSalvageLampQuads(out, 100, -40, 8, NaN, 0);
  assert.equal(out.indexCount, 0);
  writeSalvageLampQuads(out, 100, -40, 0, 0.7, 0);
  assert.equal(out.indexCount, 0, 'a wreck with no width has no lamp at all');
});

test('capacity holds: an eleventh hour furball cannot overflow the pool', () => {
  const out = createSalvageLampGeometry();
  let quads = 0;
  for (let i = 0; i < SALVAGE_LAMP_CAP + 6; i++) {
    writeSalvageLampQuads(out, i * 10, 0, 5, 0.6, quads);
    quads = out.indexCount / 6;
  }
  assert.ok(quads <= out.quadCapacity, 'emission stops at capacity instead of overrunning');
});

test('a wreck with no collider hangs on a haul in Swarm, and anywhere else keeps the lamp that warns of its reactor', () => {
  const wreck = { id: 2, type: 'wreck', pos: { x: 40, z: 20 }, radius: 10, collides: false,
    data: { salvagePool: { scrap: 2 }, unstableReactor: { dueAt: 9 } } };
  const lit = run => {
    const state = { playerId: 1, entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }], [2, wreck]]), entityList: [wreck], settings: {}, run };
    return Object.assign(Object.create(vfx), { state, _scene: new THREE.Scene() })._updateSalvageLamp(1);
  };
  assert.equal(lit(null), true);
  assert.equal(lit({ kind: 'survival', ruleset: 'swarm' }), false);
});

test('a carrier weld stays on metal as the hull turns and drops out of the camera corridor', t => {
  const scene = new THREE.Scene(), root = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(110, 5, 30), new THREE.MeshBasicMaterial());
  root.add(panel);
  root.position.set(110, -25, 70);
  scene.add(root);
  const wreck = { id: 2, type: 'wreck', pos: { x: 110, z: 70 }, radius: 92, data: { salvagePool: { scrap: 8 } } };
  const state = { playerId: 1, render: { meshes: new Map([[2, root]]) }, settings: {},
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }], [2, wreck]]), entityList: [wreck] };
  const host = Object.assign(Object.create(vfx), { state, _scene: scene });
  t.after(() => {
    panel.geometry.dispose(); panel.material.dispose();
    host._salvageLamp?.mesh.geometry.dispose(); host._salvageLamp?.mesh.material.dispose();
  });
  const read = () => {
    assert.equal(host._updateSalvageLamp(1), true);
    const p = host._salvageLamp.scratch.positions;
    const local = i => root.worldToLocal(new THREE.Vector3().fromArray(p, 3 * i));
    assert.ok(local(1).distanceTo(local(3)) < 4, 'a weld is not carrier-sized');
    const mid = local(0).lerp(local(2), .5);
    assert.ok(Math.abs(Math.abs(mid.x) - 55) < .01 && Math.abs(Math.abs(mid.z) - 15) < .01);
    return mid;
  };
  const first = read();
  root.position.y = -65;
  root.rotation.y = Math.PI / 2;
  assert.ok(first.distanceTo(read()) < .001, 'glint follows the hull');
  root.visible = false;
  assert.equal(host._updateSalvageLamp(1), false);
});

test('welds and held sparks stay on a ruptured plate through admission, bank and rebase', t => {
  const scene = new THREE.Scene(), root = new THREE.Group(), hinge = new THREE.Group();
  const panel = new THREE.Mesh(new THREE.BoxGeometry(24, 3, 5), new THREE.MeshBasicMaterial());
  panel.position.x = 8;
  panel.updateMatrix();
  panel.matrixAutoUpdate = false;
  root.add(hinge);
  hinge.add(panel);
  scene.add(root);
  root.position.set(120, 14, -58);
  const wreck = { id: 2, type: 'wreck', pos: { x: 120, y: 14, z: -58 }, radius: 18,
    data: { salvagePool: { scrap: 2 } } };
  const state = { playerId: 1, render: { meshes: new Map([[2, root]]) }, settings: { video: { motionReduce: true } },
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }], [2, wreck]]), entityList: [wreck] };
  const host = Object.assign(Object.create(vfx), { state, _scene: scene });
  t.after(() => {
    panel.geometry.dispose(); panel.material.dispose();
    host._salvageLamp?.mesh.geometry.dispose(); host._salvageLamp?.mesh.material.dispose();
  });
  root.userData.authoredAssetState = 'awaiting-authored-admission';
  hinge.visible = false;
  assert.equal(host._updateSalvageLamp(1), false, 'the hidden stand-in does not shed sparks');
  root.userData.authoredAssetState = 'authored';
  root.userData.hull = hinge;
  hinge.visible = true;
  const read = () => {
    // The lamps run before the normal scene matrix walk.
    assert.equal(host._updateSalvageLamp(1), true);
    const { positions, indexCount } = host._salvageLamp.scratch;
    assert.equal(indexCount, 6 * SALVAGE_LAMP_QUADS_PER_WRECK);
    scene.updateMatrixWorld(true);
    const inverse = panel.matrixWorld.clone().invert();
    return Array.from({ length: 4 * SALVAGE_LAMP_QUADS_PER_WRECK }, (_, i) =>
      new THREE.Vector3().fromArray(positions, 3 * i).applyMatrix4(inverse));
  };
  const first = read();
  wreck.pos.x += 25; // the authoritative tick can lead the displayed hull
  root.position.set(-220, 56, 219);
  root.rotation.set(0.31, 1.2, -0.5);
  hinge.rotation.z = 0.65;
  read().forEach((point, i) => assert.ok(point.distanceTo(first[i]) < 0.0001, 'plate-local corner ' + i));
  panel.visible = false;
  assert.equal(host._updateSalvageLamp(1), false);
  panel.visible = true;
  read();

  // A refit can expose a much smaller cut beyond the ordinary vertex budget.
  const cut = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial());
  t.after(() => { cut.geometry.dispose(); cut.material.dispose(); });
  cut.material.userData.hulkCut = true;
  cut.position.set(8, 1.5, 0);
  for (let i = 0; i < 12; ++i) hinge.add(panel.clone());
  hinge.add(cut);
  const refit = read();
  for (const k of [1, 4]) {
    const mid = refit[4 * k].lerp(refit[4 * k + 2], 0.5);
    assert.ok(Math.abs(Math.abs(mid.x) - 0.5) < 0.07, 'within the weld lift of the fracture');
  }
});

test('a live lamp follows its moving wreck until stripped, distant or gone', () => {
  const player = { id: 1, pos: { x: 0, z: 0 } };
  const wreck = { id: 2, type: 'wreck', pos: { x: 40, z: 20 }, radius: 10,
    data: { salvagePool: { scrap: 2 } } };
  const state = { playerId: 1, entities: new Map([[1, player], [2, wreck]]), entityList: [wreck], settings: {} };
  const host = Object.assign(Object.create(vfx), { state, _scene: new THREE.Scene() });
  assert.equal(host._updateSalvageLamp(1), true);
  const { mesh, scratch } = host._salvageLamp;
  const x = scratch.positions[0], z = scratch.positions[2];
  wreck.pos.x += 13;
  wreck.pos.z -= 9;
  assert.equal(host._updateSalvageLamp(.016), true);
  assert.ok(Math.abs(scratch.positions[0] - x - 13) < 1e-4);
  assert.ok(Math.abs(scratch.positions[2] - z + 9) < 1e-4);
  for (const leave of [() => { wreck.data.salvagePool.scrap = 0; },
    () => { wreck.pos.x = 5000; }, () => { state.entityList.length = 0; state.entities.delete(2); }]) {
    wreck.data.salvagePool.scrap = 2;
    wreck.pos.x = 40;
    assert.equal(host._updateSalvageLamp(1), true);
    leave();
    assert.equal(host._updateSalvageLamp(.016), false);
    assert.equal(mesh.visible, false);
    assert.equal(mesh.geometry.drawRange.count, 0);
  }
});
