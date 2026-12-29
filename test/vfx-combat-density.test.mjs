import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { PowerFx } from '../src/render/vfx/kit/powerFx.js';
import { createGasSystem } from '../src/render/combat/gas/gasVolumeField.js';
import { WeaponVfxPresenter, resolveWeaponRecipe } from '../src/render/weapons/index.js';
import { HullScorchPool, metalScarForVariant } from '../src/render/weapons/contactMarks.js';
import { updateHullVent } from '../src/combat/damage.js';
import { STATUS_ATTACHED_VENT_ID } from '../src/render/statusAttachedVfx.js';
import { StatusMatterVfx } from '../src/render/vfx/statusMatterVfx.js';
import { StationOperationVfx } from '../src/render/vfx/stationOperationVfx.js';
import { STATION_SIDE_EVENT_VFX_PROFILES } from '../src/render/stationSideEventVfx.js';
import { ActionPrimitiveComposer } from '../src/render/vfx/actionPrimitives.js';

function rig() {
  const ship = { id: 1, team: 0, alive: true, radius: 10, pos: { x: 0, y: 0, z: 0 } };
  const scene = new THREE.Scene();
  const state = { simTime: 1, tick: 60, playerId: 1, entities: new Map([[1, ship]]),
    entityList: [ship], fields: { active: [] }, settings: { video: {} }, render: {} };
  const lights = new Map(), lenses = [];
  const fx = new PowerFx(scene, {
    foundryDeck: true, wuPerPx: () => 1, distortion(v) { lenses.push(v); },
    setPowerLight(k, v) { lights.set(k, v.intensity); return true; },
    releasePowerLight(k) { lights.delete(k); },
  });
  fx.update(0, state);
  return { fx, lights, lenses, state, scene };
}

test('only overlapping fresh blasts share flash, fragments and lens distortion', () => {
  const { fx, lights, lenses, state } = rig();
  try {
    const detonate = (x, id) => {
      const start = fx.sparks.cursor;
      fx.bomb(x, 0, 88, id, { cast: true, hostRadius: 7 });
      return fx.sparks.cursor - start;
    };
    const solo = detonate(5, 'a');
    const near = detonate(9, 'b');
    assert.ok(near > 0 && near < solo);
    assert.ok(lights.get('bomb:b') < lights.get('bomb:a'));
    assert.equal(lenses.length, 1);
    assert.equal(detonate(800, 'c'), solo);
    assert.equal(lenses.length, 2);
    state.simTime += .08;
    fx.update(.08, state);
    assert.ok(lights.get('bomb:b') < lights.get('bomb:a'), 'the decay envelope keeps the reduced peak');
    state.simTime += .26;
    fx.update(.26, state);
    assert.equal(detonate(5, 'd'), solo, 'old smoke cannot suppress the next flash');
    assert.equal(lenses.length, 3);
  } finally { fx.dispose(); }
});

test('only local overlapping fields or an incoming hostile bolt open space around the ship', () => {
  const { scene, fx, state } = rig();
  const wp = new WeaponVfxPresenter({ scene, state });
  const pressure = () => fx.sheets.material.uniforms.uPlayer.value.y;
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, .5, 4000);
  camera.position.set(0, 80, 80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const shot = { type: 'projectile', alive: true, id: 17, team: 1, ownerId: 2, radius: .5,
    pos: { x: -20, y: 0, z: 0 }, vel: { x: 320, y: 0, z: 0 },
    visualRecipe: resolveWeaponRecipe('wpn_pulse_laser_m') };
  function draw(shots) {
    wp._syncBolts(shots, 1, camera);
    fx.update(0, state);
    return pressure();
  }
  try {
    state.fields.active = [{ id: 'p', kind: 'well', center: { x: 2, z: 0 }, radius: 60 }];
    assert.equal(draw([]), 0);
    assert.ok(draw([shot]) > .8);
    assert.equal(draw([]), 0);
    assert.equal(draw([{ ...shot, ownerId: 1 }]), 0);
    assert.equal(draw([{ ...shot, team: 0 }]), 0);
    assert.equal(draw([{ ...shot, team: 2 }]), 0, 'an allied team is friendly too');
    assert.equal(draw([{ ...shot, pos: { x: -20, y: 35, z: 0 } }]), 0);
    assert.equal(draw([{ ...shot, terminal: true }]), 0);
    assert.equal(draw([{ ...shot, vel: { x: -320, z: 0 } }]), 0);
    assert.equal(draw([{ ...shot, pos: { x: -20, z: 35 } }]), 0);
    const second = { id: 'r', kind: 'repulsor', center: { x: 100, z: 0 }, radius: 60 };
    state.fields.active.push(second);
    assert.equal(draw([]), 0);
    second.center.x = 0;
    assert.equal(draw([]), 1);
    state.entities.clear();
    assert.equal(draw([]), 0);
  } finally { wp.dispose(); fx.dispose(); }
});

test('metal loses its heat before its scar and recycled mineral marks inherit no weapon profile', () => {
  const pool = new HullScorchPool(new THREE.Scene(), { capacity: 1 });
  try {
    const profiles = new Set();
    for (const variant of ['autocannon', 'thermal-bolt', 'continuous-beam']) {
      const metal = metalScarForVariant(variant);
      pool.spawn({ targetId: 8, metal, heat: .85 });
      pool.update(.10);
      assert.ok(pool.size.getW(0) > 0);
      profiles.add(pool.mark.getX(0));
      pool.update(metal.heatLife);
      assert.equal(pool.size.getW(0), 0);
      assert.ok(pool.size.getZ(0) > .6);
    }
    assert.equal(profiles.size, 3);
    assert.equal(resolveWeaponRecipe('wpn_emp_disruptor_m').hull.scorch, false);
    pool.spawn({ targetId: 4, markKind: 1, fracture: .75 });
    pool.update(.12);
    assert.equal(pool.mark.getX(0), 1);
    assert.equal(pool.slots[0].heatLife, 0);
    assert.equal(pool.slots[0].metalProfile, 0);
  } finally { pool.dispose(); }
});

test('paused cloud uploads sleep until pose, emission, origin or quality changes', () => {
  const gas = createGasSystem(new THREE.Scene());
  const camera = new THREE.PerspectiveCamera(55, 1, .1, 2000);
  camera.position.set(0, 90, 0);
  const emit = () => gas.emitCombustion({ x: 0, y: 0, z: 0, scale: 10, severity: 1 });
  try {
    assert.ok(emit());
    gas.update(1, camera);
    gas.update(1.1, camera);
    const stream = gas.mesh.geometry.attributes.aGasPose.data;
    let last = stream.version;
    gas.setAccessibility({ flashOpacityScale: .4 });
    assert.equal(gas.update(1.1, camera), 1);
    assert.equal(stream.version, last);
    assert.equal(gas.material.uniforms.uRadiance.value, .4);
    const pose = gas.mesh.geometry.attributes.aGasPose;
    const beforeRebase = pose.getX(0);
    for (const change of [() => camera.position.x++, () => gas.reproject(20, 0), () => gas.setBudgetActive(true), emit]) {
      change();
      gas.update(1.1, camera);
      assert.ok(stream.version > last);
      last = stream.version;
    }
    assert.equal(gas.mesh.count, 2);
    assert.ok(Math.abs(pose.getX(0) - beforeRebase - 20) < .00001);
    gas.clear();
    assert.equal(gas.update(1.1, camera), 0);
  } finally { gas.dispose(); }
});

test('full cargo closes a gate and overheat cools the tool, neither emits a pickup', () => {
  const rows = [], particles = [];
  const c = new ActionPrimitiveComposer({ material: {}, add(data) { rows.push([...data]); } },
    { emit(p) { particles.push(p.kind); } });
  const s = { x: 12, y: 3, z: 0, angle: 0, radius: 10, seed: .3, born: 0, particlePulse: -1,
    recipe: { primitive: 'capture', verb: 'prime', life: .68, color: new THREE.Color() } };
  for (const reduced of [true, false]) {
    function draw(kind, age) {
      rows.length = 0;
      s.kind = kind;
      c.render(s, age, reduced, false);
      return rows.map(row => row[4]);
    }
    assert.deepEqual(draw('mining.cargo.full', .2), [6, 6, 3]);
    assert.deepEqual(draw('mining.heat.overheated', .2), [3, 5, 3, 5]);
    const heat = rows[1][17];
    draw('mining.heat.overheated', .5);
    assert.ok(rows[1][17] < heat);
    assert.equal(particles.length, 0);
  }
});

test('a renewed vent stays on the same plate through translation, turn and repair', () => {
  const owner = new StatusMatterVfx(new THREE.Scene());
  const body = { id: 1, type: 'ship', alive: true, hull: 42, hullMax: 100, radius: 10,
    rot: 0, pos: { x: 10, z: 20 } };
  const runtime = {};
  const state = { tick: 2, simTime: 1, settings: { accessibility: { motionPreference: 'reduce' } },
    combat: { entities: { 1: runtime } }, entities: new Map([[1, body]]) };
  const touch = () => owner.touchStatus({ entityId: 1, statusId: STATUS_ATTACHED_VENT_ID }, state);
  try {
    updateHullVent(state, body, runtime, { hit: { pos: { x: 14, z: 22 } } }, 80, 42);
    assert.ok(touch());
    state.simTime += .15;
    body.rot = Math.PI / 2;
    body.pos = { x: 50, z: 70 };
    runtime.hullVent = { ...runtime.hullVent };
    assert.ok(touch());
    owner.update(state);
    const pose = owner.batch.attributes[0];
    assert.equal(owner.batch.count, 1);
    assert.equal(pose.getX(0), 48);
    assert.equal(pose.getZ(0), 74);
    body.hull = 90;
    state.simTime += .05;
    owner.update(state);
    assert.equal(owner.stats.powered, 0);
    state.simTime += 1;
    assert.equal(owner.update(state), 0);
  } finally { owner.dispose(); }
});

test('a repair and a load share one station without sharing their contact or lifetime', () => {
  const owner = new StationOperationVfx(new THREE.Scene());
  const state = { simTime: 1, settings: {}, entities: new Map() };
  for (const [id, x] of [[1, -30], [2, 0], [3, 35]]) {
    state.entities.set(id, { id, alive: true, pos: { x, z: 0 }, radius: 6 });
  }
  function admit(kind, entityId) {
    const n = { alive: true, eventId: kind, kind, entityId, stationId: 2, duration: 3.8, age: 0,
      profile: STATION_SIDE_EVENT_VFX_PROFILES[kind], fromX: 26, fromZ: 0, toX: -14, toZ: 0,
      centerX: 0, centerZ: 0, bearing: 0 };
    assert.ok(owner.acceptStation(n, state));
    return n;
  }
  try {
    const repair = admit('repair_drone', 1);
    admit('cargo_tractor', 3);
    state.simTime += .34;
    owner.update(state);
    assert.equal(owner.live, 2);
    const paths = () => Array.from({ length: owner.batch.count }, (_, i) => owner.batch.attributes[1].getX(i));
    assert.deepEqual(paths(), [2, 2, 3, 3, 3, 5, 5, 2, 2, 2, 6, 6]);
    repair.alive = false;
    owner.update(state);
    assert.equal(owner.live, 1);
    assert.deepEqual(paths(), [2, 2, 2, 6, 6]);
    state.entities.delete(3);
    owner.update(state);
    assert.equal(owner.live, 0);
  } finally { owner.dispose(); }
});
