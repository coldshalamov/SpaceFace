import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { installIllustratedSurface, hostileRimParams } from '../src/render/illustratedSurface.js';
import { paletteFor, sharedMaterialFor } from '../src/render/partsLibrary.js';
import { applyFlightFinish } from '../src/render/look.js';
import { deadenPackagedHulkSteps } from '../src/render/visualFactory.js';
import { createBus } from '../src/core/eventBus.js';
import { createDamageRouter, scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createCombatCatalog } from '../src/combat/runtime.js';
import { vfx } from '../src/render/vfx.js';
import { hasShieldContact, clearShieldContacts } from '../src/render/weapons/shieldContacts.js';
import { hullHitFlashBook } from '../src/render/hullHitFlash.js';

test('a hit lights the plates it struck, not the glass and not the far side, and sparks fly off toward the reflection', () => {
  const bus = createBus();
  const target = { id: 2, team: 2, type: 'ship', alive: true, occupantGeneration: 5,
    radius: 10, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, mass: 16,
    hull: 200, hullMax: 200, shield: 20, shieldMax: 20, armorHp: 25, armorMax: 25, data: { defId: 'ship_wasp' } };
  const state = { tick: 1, simTime: 1, playerId: 1, combat: { traces: [] }, settings: {},
    entities: new Map([[1, { id: 1, type: 'ship', team: 0, alive: true }], [2, target]]) };
  const damage = createDamageRouter({ state, catalog: createCombatCatalog(), bus, helpers: {} }, { schedule() {} });
  const lights = [], fans = [];
  const host = Object.assign(Object.create(vfx), { state, bus, _scene: new THREE.Scene(), _subs: [],
    _c0: new THREE.Color(), _c1: new THREE.Color(), _emitJuiceCue() {}, _spawnParticle() {},
    _spawnSprite() {}, _composeImpact() {}, _spawnProjectileTrailStreak() {},
    _impactParticleCone(x, z, angle) { fans.push(angle); },
    _requestEffect(light) { lights.push(light); return light; },
    _playerPos() { return target.pos; },
    _toLocalXZ(x, z) { return { x, z }; },
  });
  host._subscribe();
  function hit(amount) {
    state.tick++;
    const projectileContact = { projectileId: state.tick + 10, targetId: 2, targetGeneration: 5,
      tick: state.tick, bolt: { slot: 1, generation: state.tick } };
    // Worker snapshot precedes the damage router. The contact cannot light
    // a hull using the projectile's unsplit, raw damage.
    bus.emitCommittedPresentation('projectile:hit', { ...projectileContact,
      ownerId: 1, cueTargetId: 2, weaponId: 'wpn_pulse_laser_s', damage: amount,
      pos: { x: -10, z: 0 }, normal: { x: -1, z: 0 },
      projectileVelocity: { x: 80, z: 60 }, targetVelocity: { x: 0, z: 0 } });
    damage({ attackerId: 1, targetId: target.id, projectileContact, origin: { kind: 'weapon', weaponId: 'wpn_pulse_laser_s' },
      packet: scalarHitToDamagePacket({ damage: amount, damageType: 'kinetic',
        pos: { x: -10, z: 0 }, normal: { x: -1, z: 0 }, approach: { x: .8, z: .6 } }) });
  }
  try {
    hit(5);
    assert.ok(hasShieldContact(2, 5), 'glass takes the first hit');
    assert.equal(hullHitFlashBook.level(2, 1, false, 5), 0, 'and no plate is lit');
    assert.ok(Math.abs(fans[0] - Math.atan2(.6, -.8)) < .001);
    hit(22);
    assert.ok(target.shield === 0 && target.armorHp > 0);
    hit(55);
    assert.ok(target.hull < 200);
    const spot = {}, level = hullHitFlashBook.level(2, 1, false, 5);
    assert.ok(hullHitFlashBook.strike(2, level, false, spot), 'the plates are lit where the shot landed');
    assert.ok(spot.x < -target.radius / 2 && Math.abs(spot.z) < 1, 'on the side it came from');
    assert.ok(spot.power > level, 'far brighter there than over the rest of the hull');
    assert.equal(lights.length, 0, 'no lamp is hung in the air beside it');
    assert.equal(fans.length, 3, 'one measured fan for each damaging contact');
  } finally {
    for (const off of host._subs) off();
    clearShieldContacts(target.id);
  }
});

test('the shadow lift follows live hulls through palette reuse and stays off scenery and signals', () => {
  const base = new THREE.MeshStandardMaterial();
  base.userData.spacefaceMaterialRole = 'hull';
  installIllustratedSurface(base);
  const finish = (type, team = 2, data = {}) =>
    sharedMaterialFor(base, {}, paletteFor({ type, team, data, radius: 10, mass: 20 }));
  const traffic = finish('freighter');
  const paint = m => {
    const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader };
    m.onBeforeCompile(shader, {});
    return shader.uniforms.sfFlightPlate.value;
  };
  for (const m of [traffic, finish('ship'), finish('ship', 1), finish('drone')]) {
    assert.equal(paint(m), 1);
    assert.equal(m.customProgramCacheKey(), traffic.customProgramCacheKey());
  }
  for (const m of [base, finish('station'), finish('place'), finish('rock'), finish('ship', 2, { derelict: true })]) {
    assert.equal(paint(m), 0);
  }
  assert.equal(paint(traffic), 1);
  for (const role of ['signal', 'glass', 'drive', 'geology']) {
    const m = new THREE.MeshStandardMaterial();
    m.userData.spacefaceMaterialRole = role;
    applyFlightFinish(m, { flightBody: true, wearClass: 'player' });
    assert.ok(!m.userData.sfFlightPlate);
  }
});

test('only flagged hostile hulls get the value floor and rim, by weight class', () => {
  assert.deepEqual(hostileRimParams({}), { floor: 0, rim: 0 });
  assert.deepEqual(hostileRimParams(undefined), { floor: 0, rim: 0 });
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'light' }).rim, 0.85);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'medium' }).rim, 0.72);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'heavy' }).rim, 0.54);
  assert.equal(hostileRimParams({ sfHostile: true, sfHostileWeight: 'boss' }).rim, 0.54);
  assert.equal(hostileRimParams({ sfHostile: true }).floor, 0.28);
});

test('the pilot is the pale ship: its dark paint is lifted further than traffic', () => {
  const lifted = (wearClass) => {
    const m = new THREE.MeshStandardMaterial();
    m.color.setRGB(0.12, 0.12, 0.12);
    m.userData.spacefaceMaterialRole = 'hull';
    m.userData.forgeFinish = 'paint';
    applyFlightFinish(m, { wearClass });
    return m.color.g;
  };
  assert.ok(Math.abs(lifted('player') - 0.30) < 1e-6);
  assert.ok(Math.abs(lifted('civil_trader') - 0.12) < 1e-6);
});

test('the shader hook reads the hostile flag live and leaves other materials at zero', () => {
  const mk = () => {
    const m = new THREE.MeshStandardMaterial({ color: 0x101820 });
    installIllustratedSurface(m);
    return m;
  };
  const friendly = mk();
  const foe = mk();
  foe.userData.sfHostile = true;
  foe.userData.sfHostileWeight = 'light';
  const compile = (m) => {
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    m.onBeforeCompile(shader, {});
    return shader;
  };
  const a = compile(friendly), b = compile(foe);
  assert.equal(a.uniforms.sfAlbedoFloor.value, 0);
  assert.equal(a.uniforms.sfHostileRim.value.w, 0);
  assert.equal(b.uniforms.sfAlbedoFloor.value, 0.28);
  assert.ok(Math.abs(b.uniforms.sfHostileRim.value.w - 0.85) < 1e-9);
  assert.ok(b.fragmentShader.includes('sfHostileRim') && b.fragmentShader.includes('sfAlbedoFloor'));
  assert.ok(b.fragmentShader.includes('diffuseColor.rgb *= min(sqrt(sfAlbedoFloor / max(sfFloorY'), 'the floor scales the paint');
  assert.ok(!b.fragmentShader.includes('+= vec3(max(sfAlbedoFloor'), 'and never adds grey');
  assert.ok(b.fragmentShader.includes('sfHostileKey * sfSideOn'), 'the rim is for edges: a flat deck seen from behind keeps its paint');
  friendly.userData.sfHostile = true;
  assert.equal(a.uniforms.sfAlbedoFloor.value, 0.28, 'flag set after compile still lands');
});

test('a dead clone of a hostile hull has no floor and no rim; the living hull it came from keeps both', () => {
  const plate = new THREE.MeshStandardMaterial({ name: 'Material_Hull', color: 0x101820 });
  plate.userData.spacefaceMaterialRole = 'hull';
  installIllustratedSurface(plate);
  // The hull builder's own path flags the hostile copy (installHullFinish).
  const living = sharedMaterialFor(plate, {}, paletteFor({ type: 'ship', team: 1, mass: 10, radius: 10 }));
  const body = new THREE.Group();
  body.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), living));
  for (const _ of deadenPackagedHulkSteps(body)) { /* the wreck's own pass */ }
  const dead = body.children[0].material;
  assert.notEqual(dead, living);
  const compile = (m) => {
    const shader = {
      uniforms: {},
      vertexShader: THREE.ShaderLib.standard.vertexShader,
      fragmentShader: THREE.ShaderLib.physical.fragmentShader,
    };
    m.onBeforeCompile(shader, {});
    return shader.uniforms;
  };
  const corpse = compile(dead), alive = compile(living);
  assert.equal(corpse.sfFlightPlate.value, 0);
  assert.equal(alive.sfFlightPlate.value, 1);
  assert.equal(corpse.sfAlbedoFloor.value, 0);
  assert.equal(corpse.sfHostileRim.value.w, 0);
  assert.equal(alive.sfAlbedoFloor.value, 0.28);
  assert.ok(Math.abs(alive.sfHostileRim.value.w - 0.85) < 1e-9);
});
