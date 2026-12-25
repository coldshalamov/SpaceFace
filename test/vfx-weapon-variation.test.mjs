import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { EnergyBoltPool } from '../src/render/weapons/energyBoltPool.js';
import { WeaponRibbonPool, RIBBON_PROFILE } from '../src/render/weapons/ribbonPool.js';
import { WeaponVfxPresenter } from '../src/render/weapons/presenter.js';
import { collectStatusAttachedVictims, planStatusAttachedEmit } from '../src/render/statusAttachedVfx.js';
import { ENEMY_HULL_SCORCH_MIN_LIFE_S, HullScorchPool } from '../src/render/weapons/contactMarks.js';
import { IMPACT_KIND, SURFACE_ROLE } from '../src/render/forceLanguage/weaponDischargePool.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { physics } from '../src/core/physics.js';
import { WEAPONS } from '../src/data/weapons.js';
import { weaponEffect } from '../src/data/vfxProfiles.js';
import { vfx } from '../src/render/vfx.js';
import { snapshotCombatImpactCue } from '../src/runtime/requiredCombatOutcomes.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';

// One autocannon round from the weapon's own spawner, swept by physics into a ship, committed the
// way the worker commits it.
function firedHit(t, { shield = 0, damageScale = 1 } = {}) {
  // FX-37B: the committed cue must carry the settled damage split, so the
  // combat owner settles the hit before the snapshot observer freezes it.
  const sim = createSimulation({ seed: 27, systems: [physics, weapons, combat] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  sim.helpers.combatPhysics = { applyImpulse: () => true };
  const def = WEAPONS.find(w => w.id === 'wpn_autocannon_s');
  const shooter = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 2 });
  state.playerId = shooter.id;
  const target = sim.spawn({ type: 'ship', team: 1, pos: { x: 12, z: 0 }, radius: 8, collides: true });
  target.shield = shield;
  target.shieldMax = shield;
  const cues = [], damages = [];
  bus.observe(({ payload }) => cues.push(snapshotCombatImpactCue(state, 'projectile:hit', payload)),
    { onlyType: 'projectile:hit' });
  bus.observe(({ payload }) => damages.push(payload), { onlyType: 'combat:damage' });
  sim.registry.get('weapons')._spawnProjectile(shooter,
    { ...def, defId: def.id, dmg: def.dmg * damageScale }, def, 0, null, false, state, {});
  const host = sim.registry.get('physics');
  host._integrateProjectiles(state, { world: { integrationParameters: { numSolverIterations: 4 } },
    fixedDt: 1 / 60, _frameOrigin: { x: 0, z: 0 } }, 1);
  host.sweepProjectiles(1 / 60, state, { record() {} });
  assert.equal(cues.length, 1, 'one round, one confirmed contact');
  // FX-37B joins the hit to its settled splits on the combat:damage envelope;
  // freeze those splits onto the cue the presentation harness delivers.
  const settled = damages[0];
  assert.ok(settled, 'the combat owner settles the hit');
  return { ...cues[0], hullDamage: settled.hullDamage, shieldDamage: settled.shieldDamage,
    armorDamage: settled.armorDamage, applied: settled.applied, amount: settled.amount,
    before: settled.before, after: settled.after };
}

function contactScene(t, hit, video = {}) {
  const canvas = { addEventListener() {}, removeEventListener() {}, dispatchEvent() { return true; } };
  const ship = (id, x, radius) => ({ id, type: 'ship', alive: true, pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius, shield: 0 });
  const player = ship(hit.ownerId, 0, 2), target = ship(hit.targetId, 12, 8);
  target.occupantGeneration = hit.targetGeneration;
  const state = {
    playerId: player.id, player: { targetId: target.id },
    entities: new Map([[player.id, player], [target.id, target]]), entityList: [player, target],
    simTime: 12, tick: 720,
    settings: { video: { particleQuality: 'high', motionReduce: false, engineTrails: true }, accessibility: { flashReduce: false } },
    render: { scene: new THREE.Scene(), meshes: new Map(), renderer: { domElement: canvas } },
  };
  const targetMesh = new THREE.Group();
  targetMesh.position.set(target.pos.x, 0, target.pos.z);
  state.render.scene.add(targetMesh);
  state.render.meshes.set(target.id, targetMesh);
  const bus = createBus(), system = Object.create(vfx);
  system.init({ state, bus, helpers: { player: () => player } });
  t.after(() => system.destroy());
  Object.assign(state.settings.video, video);
  const strokes = [], spawn = system._spawnProjectileTrailStreak;
  system._spawnProjectileTrailStreak = (...args) => {
    const [x, y, z, life, width, length, opacity, color, vx, vz, axisX, axisZ] = args;
    strokes.push({ x, z, life, length, opacity, vx, vz, axisX, axisZ });
    return spawn.apply(system, args);
  };
  return { strokes, system, deliver: cue => {
    bus.emit('projectile:hit', cue);
    bus.emit('combat:damage', { ...cue, attackerId: cue.ownerId });
  },
    surfaces: () => system._weaponPresenter.discharges.slots.filter(s => s.alive && s.role === SURFACE_ROLE.IMPACT) };
}

const near = (a, b, message) => assert.ok(Math.abs(a - b) < 1e-4, `${message}: ${a} vs ${b}`);

test('a fired slug seats its hull surface along its flight, once per contact', t => {
  // FX-37 (9c29b716a2) deleted the trail-streak stroke fan: the cut/kick now
  // ride the presenter discharge surface wedged on the hit plate.
  const hit = firedHit(t), view = contactScene(t, hit);
  near(hit.normal.x, -1, 'the hull faces the gun');
  assert.ok(hit.bolt.slot >= 0, 'the contact names its flight life');
  view.deliver(hit);
  const [surface] = view.surfaces();
  assert.equal(view.surfaces().length, 1);
  assert.equal(surface.kind, IMPACT_KIND.HULL);
  assert.equal(surface.variant, 'autocannon');
  near(Math.cos(surface.angle), hit.normal.x, 'the surface faces along the contact normal');
  near(Math.sin(surface.angle), hit.normal.z, 'the surface faces along the contact normal');
  assert.equal(surface.attached, true);
  near(surface.approachX, 1, 'the surface keeps the flight axis');
  assert.ok(surface.length > 0 && surface.life > 0);
  assert.equal(view.strokes.length, 0, 'FX-37 retired the trail-streak stroke fan');
  view.deliver(hit);
  assert.equal(view.surfaces().length, 1, 'the same contact never replays');
  view.deliver({ ...hit, bolt: { ...hit.bolt, generation: hit.bolt.generation + 1 } });
  assert.equal(view.surfaces().length, 2, 'the next life in that flight slot is its own hit');
});

test('the same gun on a shield selects the field surface and sheds no metal', t => {
  // FX-38B (aa1bd9ef48) retired the presenter duplicate shield ring: the vfx
  // damage path is the live owner, seating the strike through shieldContacts.
  const hit = firedHit(t, { shield: 25 }), view = contactScene(t, hit);
  view.deliver(hit);
  assert.equal(view.surfaces().length, 0, 'no presenter hull surface is spent on a shield hit');
  assert.equal(view.system._weaponPresenter.scorches.slots.filter(slot => slot.alive).length, 0,
    'no hull scar is seated through the field');
  assert.equal(view.strokes.length, 0, 'the field sheds no metal strokes');
});

test('every damage and accessibility variant keeps the surface direction and flight axis', t => {
  // FX-37 replaced the damage-scaled stroke fan with a fixed-size discharge
  // surface, so variants now scale accessibility, not wound length.
  const hit = firedHit(t), heavy = firedHit(t, { damageScale: 4 });
  const draw = (cue, video) => { const view = contactScene(t, cue, video); view.deliver(cue); return view.surfaces(); };
  const full = draw(hit);
  assert.ok(heavy.damage > hit.damage);
  for (const [label, surfaces] of [['heavy', draw(heavy)], ['low', draw(hit, { particleQuality: 'low' })],
    ['reduced-motion', draw(hit, { motionReduce: true })], ['reduced-flash', draw(hit, { flashReduce: true })]]) {
    assert.equal(surfaces.length, 1, label);
    assert.equal(surfaces[0].kind, IMPACT_KIND.HULL, label);
    assert.equal(surfaces[0].variant, 'autocannon', label);
    near(Math.cos(surfaces[0].angle), hit.normal.x, `${label} keeps the normal direction`);
    near(surfaces[0].approachX, 1, `${label} keeps the flight axis`);
    assert.ok(surfaces[0].length > 0 && surfaces[0].life > 0, label);
  }
  assert.equal(full.length, 1);
});

function bolt(entityId, x) {
  return {
    entityId, x, y: 0, z: 0, prevX: x - 1, prevY: 0, prevZ: 0, ax: 1, ay: 0, az: 0,
    length: 7, width: 2, intensity: 2, variant: 1,
    coreR: 1, coreG: 0.9, coreB: 0.5, sheathR: 1, sheathG: 0.2, sheathB: 0.1,
  };
}

test('hull contact texture identity survives pose motion, origin rebase, packed slot changes and the enemy scar floor', () => {
  const pool = new HullScorchPool(null, { capacity: 3 });
  try {
    const first = pool.spawn({ localX: 1, localZ: 3, life: 0.6 });
    const retained = pool.spawn({ targetId: 82, localX: 2, localZ: 5, life: 2 });
    assert.equal(pool.slots[retained].life, ENEMY_HULL_SCORCH_MIN_LIFE_S,
      'an enemy hull scar keeps the 24 s readable floor');
    const seed = pool.slots[retained].seed;
    assert.notEqual(seed, pool.slots[first].seed);
    const pose = { x: 12, y: 0, z: 50, nx: 0, ny: 1, nz: 0 };
    pool.update(0.05, () => pose);
    assert.equal(pool.mark.getZ(1), Math.fround(seed));
    pose.x = -720; pose.z = 900;
    pool.update(0.6, () => pose);
    assert.equal(pool.live, 1);
    assert.equal(pool.mark.getZ(0), Math.fround(seed), 'packing and moving a contact do not create a new crack field');
    assert.equal(pool.pos.getX(0), pose.x);
    const age = pool.slots[retained].age;
    pool.update(-0.2, () => pose);
    assert.equal(pool.slots[retained].age, age, 'a negative timestep never rewinds heat');
    const explicit = pool.spawn({ targetId: 83, seed: 0.375 });
    assert.equal(pool.slots[explicit].seed, 0.375);
  } finally { pool.dispose(); }
});

test('weapon wake carries emission and transmission with coverage applied once', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 1, segments: 4 });
  try {
    assert.equal(pool.material.blending, THREE.NormalBlending);
    assert.equal(pool.material.premultipliedAlpha, true,
      'the shader already weights radiance by coverage; multiplying by alpha again erases thin tails');
    assert.match(pool.material.fragmentShader, /vec4\(c \* a \* uIntensity, special \? a : 0\.0\)/);
  } finally { pool.dispose(); }
});

test('sparse wake histories submit only live volume geometry and preserve identity', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 64, segments: 8 });
  try {
    pool._cursor = 61;
    const first = pool.spawn({ entityId: 11, x: 0, y: 0, z: 0, width: 1, linger: 0.05 });
    const retained = pool.spawn({ entityId: 12, x: 0, y: 0, z: 8, width: 1, linger: 1 });
    pool.pushHead(11, 5, 0, 0);
    pool.pushHead(12, 5, 0, 8);
    pool.update(0.016, { x: 0, y: 60, z: 140 });
    const strip = (pool.sectionVertices - 1) * 6;
    const oneWakeIndices = (pool.segments - 1) * strip;
    assert.equal(pool.geometry.drawRange.count, oneWakeIndices + 2 * strip,
      'the last draw slot ends after two rings and their cap');
    pool.release(11);
    pool.update(0.1, { x: 0, y: 60, z: 140 });
    assert.equal(pool.byEntity.get(12), retained, 'history identity is not repacked');
    assert.equal(pool.drawSlots[first], -1);
    assert.equal(pool.drawSlots[retained], 0, 'GPU output closes the retired slot');
    assert.equal(pool.geometry.drawRange.count, 2 * strip, 'the sole survivor also ends at its cap');
    assert.ok(pool.geometry.attributes.aAlpha.getX(0) > 0);
    assert.equal(pool.hist[retained * pool.segments * 3 + 2], 8);
  } finally { pool.dispose(); }
});

test('projectile variation belongs to identity across sorting and frame reordering', () => {
  const pool = new EnergyBoltPool(new THREE.Scene(), { capacity: 4 });
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 0);
  camera.lookAt(1, 0, 0);
  camera.updateMatrixWorld();
  pool.setCamera(camera, 1000);
  pool.beginFrame(0.016);
  pool.writeBolt(bolt('near', 5));
  pool.writeBolt(bolt('far', 30));
  const near = [pool.variation.getX(0), pool.variation.getY(0)];
  const far = [pool.variation.getX(1), pool.variation.getY(1)];
  assert.notDeepEqual(near, far, 'two otherwise identical shots have different internal phase and structure');
  pool.commit();
  for (const [id, expected] of [['near', near], ['far', far]]) {
    const slot = pool.byEntity.get(id);
    assert.deepEqual([pool.variation.getX(slot), pool.variation.getY(slot)], expected);
  }
  const time = pool.material.uniforms.uBoltTime.value;
  pool.beginFrame(0.05, { id: 'reduced-motion' });
  pool.writeBolt(bolt('far', 40));
  pool.writeBolt(bolt('near', 8));
  assert.deepEqual([pool.variation.getX(1), pool.variation.getY(1)], near);
  assert.equal(pool.material.uniforms.uBoltTime.value, time);
  assert.equal(pool.mesh.parent.children.filter((mesh) => mesh.isInstancedMesh).length, 1);
  pool.dispose();
});

test('wakes evolve by local age but retain the exact path and retire under reduced motion', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 3, segments: 6 });
  const spec = { x: 0, y: 0, z: 0, width: 0.9, linger: 0.2, profile: RIBBON_PROFILE.BRAID };
  const a = pool.spawn({ ...spec, entityId: 101 });
  const b = pool.spawn({ ...spec, entityId: 202 });
  assert.notEqual(pool.phase[a], pool.phase[b]);
  pool.pushHead(101, 3, 0, 0);
  const path = pool.hist.slice();
  pool.update(0.05, { x: 0, y: 30, z: 20 });
  assert.ok(pool.age[a] > 0);
  assert.deepEqual(pool.hist, path, 'material flow never manufactures a flight path');
  const age = pool.age[a];
  pool.update(0.05, { x: 0, y: 30, z: 20 }, { id: 'reduced-motion-and-flash' });
  // 10595151ad: the retirement clock ages in the submission walk even under
  // reduced motion, but the vertex transport age is frozen at zero.
  assert.ok(Math.abs(pool.age[a] - age * 2) < 1e-5, 'the retirement clock still ages on schedule');
  assert.equal(pool.geometry.attributes.aShape.getW(0), 0, 'reduced motion freezes the vertex transport age');
  assert.equal(pool.material.uniforms.uModulation.value, 0);
  pool.pushHead(101, 5, 0, 0);
  assert.equal(pool.hist[a * pool.segments * 3], 5, 'real source motion still updates');
  pool.release(101);
  pool.update(0.3, { x: 0, y: 30, z: 20 }, { id: 'reduced-motion' });
  assert.equal(pool.alive[a], 0, 'accessibility never strands a retired wake');
  pool.dispose();
});

test('live weapon presenter forwards accessibility to seeded wakes', () => {
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene() });
  const projectile = {
    id: 7, type: 'projectile', alive: true, team: 0,
    pos: { x: 4, z: 0 }, prevPos: { x: 1, z: 0 }, vel: { x: 100, z: 0 },
    data: { weaponId: 'wpn_emp_disruptor_m' },
  };
  const state = { entityList: [projectile], entities: new Map([[7, projectile]]), simTime: 0, settings: {}, render: { meshes: new Map() } };
  presenter.update(0.016, { state, interpolationAlpha: 1 });
  const slot = presenter.ribbons.byEntity.get(7);
  assert.ok(slot != null, 'the wake seeds on the first presented frame');
  state.simTime = 0.016;
  projectile.pos.x = 5;
  presenter.update(0.016, { state, interpolationAlpha: 1 });
  const age = presenter.ribbons.age[slot];
  assert.ok(age > 0, 'the wake ages once a second sample lands');
  state.settings.video = { motionReduce: true };
  state.simTime = 0.032;
  projectile.pos.x = 9;
  presenter.update(0.016, { state, interpolationAlpha: 1 });
  assert.equal(presenter.ribbons.hist[slot * presenter.ribbons.segments * 3], 9,
    'real source motion still updates the wake under reduced motion');
  const drawSlot = presenter.ribbons.drawSlots[slot];
  assert.equal(presenter.ribbons.geometry.attributes.aShape.getW(drawSlot * presenter.ribbons.segments * presenter.ribbons.sectionVertices), 0,
    'reduced motion freezes the vertex transport age');
  presenter.dispose();
});

test('status parcels vary by hull and cadence, inherit velocity and keep expiry authority', () => {
  const ship = { id: 3, alive: true, radius: 8, pos: { x: 80, z: 40 }, vel: { x: 50, z: -20 } };
  const active = { stacks: 2, expiresTick: 130 };
  const state = {
    tick: 10, entities: new Map([[3, ship]]),
    combat: { entities: { 3: { statuses: { status_burning: active, status_goo: active } } } },
  };
  const victim = { ...collectStatusAttachedVictims(state).find((row) => row.kind === 'burn') };
  const first = planStatusAttachedEmit(victim, 0.08);
  assert.deepEqual(first, planStatusAttachedEmit(victim, 0.08), 'same causal state reconstructs the same parcel');
  const next = planStatusAttachedEmit({ ...victim, tick: 20 }, 0.08);
  const other = planStatusAttachedEmit({ ...victim, entityId: 4 }, 0.08);
  assert.notDeepEqual(first.sprites, next.sprites);
  assert.notDeepEqual(first.sprites, other.sprites);
  const stationary = planStatusAttachedEmit({ ...victim, vx: 0, vz: 0 }, 0.08);
  assert.ok(Math.abs(first.sprites[0].vx - stationary.sprites[0].vx - 36) < 1e-9);
  assert.ok(Math.abs(first.sprites[0].vz - stationary.sprites[0].vz + 14.4) < 1e-9);
  const reduced = planStatusAttachedEmit(victim, 0.08, { motionReduce: true });
  assert.deepEqual(reduced.sprites, planStatusAttachedEmit({ ...victim, tick: 100 }, 0.08, { motionReduce: true }).sprites);
  assert.ok(reduced.sprites.every((p) => p.vx === 0 && p.vz === 0));
  for (const kind of ['burn', 'goo']) {
    const row = { ...collectStatusAttachedVictims(state).find((item) => item.kind === kind), remainingS: 0.05 };
    const plan = planStatusAttachedEmit(row, 0.2);
    assert.ok(plan.sprites.every((p) => p.life <= 0.05 && Math.abs(p.offset) <= ship.radius * 0.35));
  }
  assert.deepEqual(active, { stacks: 2, expiresTick: 130 });
  assert.deepEqual(ship.vel, { x: 50, z: -20 });
});
