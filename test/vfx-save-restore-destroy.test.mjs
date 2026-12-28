// M6: entity:destroyed with reason:'save_restore' must not spawn destruction VFX.
// saveSystem._clearEntities() emits that reason for every entity on F9 load; treating those
// as gameplay explosions fills the particle cap and stalls the frame.
//
// The inverse also has to hold, and that is the half that rotted: a real destroy must still put
// destruction on the glass. The explosion no longer draws as sprite/particle cards — `_explosions`
// hands each phase to the instanced `_explosionRupture` fan, which owns its own mesh and its own
// per-frame update. A test that only counted `inspect().liveParticles/liveSprites` therefore read
// a working explosion as a dead one. The census below counts every channel destruction can use and
// drives the rupture update the render loop drives, so this fails again if explosions stop.
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { DynamicLightPool } from '../src/render/dynamicLightPool.js';
import { bindNocturneScene } from '../src/render/nocturne/bridge.js';

const { vfx } = await import('../src/render/vfx.js');

function makeVfxSystem(coordinated = false) {
  const scene = new THREE.Scene();
  if (coordinated) createDynamicBufferCoordinator(scene);
  const handlers = new Map();
  const state = {
    playerId: 1,
    entities: new Map(),
    entityList: [],
    settings: { video: { particleQuality: 'medium' } },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({
    state,
    bus: {
      on(name, fn) {
        const list = handlers.get(name) || [];
        list.push(fn);
        handlers.set(name, list);
        return () => {
          const index = list.indexOf(fn);
          if (index >= 0) list.splice(index, 1);
        };
      },
      emit(name, payload) {
        for (const fn of handlers.get(name) || []) fn(payload);
      },
    },
    helpers: {},
  });
  system.__emitForTest = (name, payload) => {
    for (const fn of handlers.get(name) || []) fn(payload);
  };
  assert.ok(system._scene, 'vfx must attach to the provided render scene');
  // FX-11: effect lights resolve through the mounted scene owner; an
  // unmounted standalone harness drops every request (activeLights reads 0
  // vacuously). Bind a real pool, as the migrated row tests do.
  bindNocturneScene(scene, new DynamicLightPool(scene));
  return system;
}

function snapshot(system) {
  const snap = system.inspect();
  return {
    liveParticles: snap.liveParticles,
    liveSprites: snap.liveSprites,
    activeLights: snap.activeLights,
    // The rupture fan is real destruction presentation too — it is instanced geometry attached to
    // the scene, not a CPU particle. Counting it is what lets this test see a real explosion again.
    ruptureInstances: system._explosionRupture ? system._explosionRupture.activeCount : 0,
    ruptureVisible: !!(system._explosionRupture && system._explosionRupture.mesh
      && system._explosionRupture.mesh.visible),
  };
}

// Total destruction presentation across every channel an explosion can own.
function destructionCensus(system) {
  const s = snapshot(system);
  return s.liveParticles + s.liveSprites + s.ruptureInstances + s.activeLights;
}

// The render loop advances the rupture immediately after the phase lifecycle (vfx.js update), which
// is what resolves the fan's on-glass visibility. A test that skips it sees a latched fan as absent.
function advanceExplosion(system, dt = 0.2) {
  // Delayed fractures become visible on the world clock, even when this
  // fixture advances the phase lifecycle without a full simulation tick.
  system.state.simTime = (system.state.simTime ?? 0) + dt;
  system._explosions.update(dt, system._explosionEmitter);
  system._explosionRupture?.update(system.state.simTime, system.state.settings);
}

const asteroidPayload = {
  id: 42,
  type: 'asteroid',
  pos: { x: 10, z: -20 },
  radius: 12,
  factionId: null,
};

// ── save_restore: no destruction VFX ────────────────────────────────────────
const restoreSys = makeVfxSystem();
const beforeRestore = snapshot(restoreSys);
assert.equal(beforeRestore.liveParticles, 0);
assert.equal(beforeRestore.liveSprites, 0);
assert.equal(beforeRestore.activeLights, 0);

// Simulate a bulk clear (many entities) — still must stay at zero.
for (let i = 0; i < 40; i++) {
  restoreSys._onDestroyed({
    ...asteroidPayload,
    id: 1000 + i,
    pos: { x: i * 3, z: -i * 2 },
    reason: 'save_restore',
  });
}
advanceExplosion(restoreSys);
const afterRestore = snapshot(restoreSys);
assert.equal(afterRestore.liveParticles, 0,
  'save_restore must spawn zero particles (F9 clear is not a combat destroy)');
assert.equal(afterRestore.liveSprites, 0,
  'save_restore must spawn zero explosion sprites');
assert.equal(afterRestore.activeLights, 0,
  'save_restore must activate zero flash lights');
assert.equal(afterRestore.ruptureInstances, 0,
  'save_restore must emit zero rupture instances');
assert.equal(afterRestore.ruptureVisible, false,
  'save_restore must leave the rupture fan hidden');

// Non-asteroid types that would otherwise explode must also stay silent.
for (const type of ['wreck', 'drone', 'asteroid_large', 'station_debris']) {
  restoreSys._onDestroyed({
    id: 2000,
    type,
    pos: { x: 1, z: 1 },
    radius: 8,
    reason: 'save_restore',
  });
}
assert.deepEqual(snapshot(restoreSys), afterRestore,
  'save_restore must remain a no-op for all explode-eligible types');

for (const reason of ['sector_residency', 'virtualize']) {
  const event = projectBridgeEvent('entity:destroyed', { ...asteroidPayload, id: 2001, type: 'wreck', reason });
  assert.equal(event.flat.reason, reason);
  restoreSys._onDestroyed(event.flat);
  advanceExplosion(restoreSys);
  assert.equal(destructionCensus(restoreSys), 0, reason + ' keeps an intact wreck quiet');
}
restoreSys._onDestroyed({ ...asteroidPayload, id: 2001, type: 'payload', reason: 'counterweight_retire' });
advanceExplosion(restoreSys);
assert.equal(destructionCensus(restoreSys), 0, 'the intact training load and receiver retire silently');

// Again clears the old roster after the new-game reset. The worker bridge preserves the reason,
// so these later lifecycle receipts must leave the already-cleared effect pools empty.
restoreSys.__emitForTest('game:new');
for (const [index, type] of ['asteroid', 'wreck', 'structure', 'payload'].entries()) {
  const event = projectBridgeEvent('entity:destroyed', {
    ...asteroidPayload, id: 3000 + index, type, reason: 'run_reset',
  });
  assert.equal(event.flat?.reason, 'run_reset');
  restoreSys.__emitForTest('entity:destroyed', event.flat);
}
advanceExplosion(restoreSys);
assert.deepEqual(snapshot(restoreSys), afterRestore, 'Again teardown stays silent through the destruction subscriber');

// Production propulsion pools are transient world-space presentation too. They must not survive
// a save restore or sector boundary at their old coordinates.
const energySys = makeVfxSystem();
energySys._initEnergy();
energySys._energy.rcsSystem.fire([4, 0, -3], [0, 0, -1], 1);
energySys._energy.rcsSystem.update(1 / 60, {});
assert.equal(energySys._energy.rcsSystem.pool.activeImpulseCount, 1,
  'precondition: a production RCS impulse is live');
energySys.__emitForTest('save:loaded');
assert.equal(energySys._energy.rcsSystem.pool.activeImpulseCount, 0,
  'save:loaded must clear production RCS impulses at pre-load coordinates');
assert.equal(energySys._energy.plumeDrive, 0);
assert.equal(energySys._energy.rcsCooldown, 0);

energySys._energy.rcsSystem.fire([-2, 0, 6], [0, 0, 1], 1);
energySys._energy.rcsSystem.update(1 / 60, {});
assert.equal(energySys._energy.rcsSystem.pool.activeImpulseCount, 1);
energySys.__emitForTest('sector:enter');
assert.equal(energySys._energy.rcsSystem.pool.activeImpulseCount, 0,
  'sector:enter must clear production RCS impulses at old-sector coordinates');

// Cosmetic pools belong to the world that emitted them. A load/jump can reuse its local
// coordinates while paused, so retirement must also publish empty draws before another update.
for (const boundary of ['sector:exit', 'sector:enter', 'game:new', 'game:newGame', 'save:restoring', 'save:loaded']) {
  const coordinated = boundary === 'sector:enter' || boundary === 'save:loaded';
  const system = makeVfxSystem(coordinated);
  assert.equal(!!system._leanEffects.families.shard.owner, coordinated,
    `${boundary}: cover both production buffer coordination and standalone consumers`);
  system.state.simTime = 40;
  const fields = [{ id: 'durable-field', radius: 20 }];
  system.state.fields = { active: fields };
  const particleMesh = system._leanEffects.families.shard.mesh;
  const spriteBatches = system._spriteBatches;
  const color = new THREE.Color('#ffb35c');
  system._spawnParticle(10, 20, 4, 2, 3, 2, 0.2, color, color, 0, 0.2, 0);
  for (const kind of [0, 1, 2, 4]) {
    system._spawnSprite(kind, 10, 0.2, 20, 3, 2, 5, 0.8, 0, '#ffb35c', 0, 0);
  }
  system._leanEffects.advance(1 / 60);
  system._leanEffects.commit();
  system._integrateSprites(1 / 60);
  system._gas.emitCombustion({ x: 10, z: 20, scale: 5 });
  system._gas.update(40);
  system._gas.update(40 + 1 / 60);
  system._weaponPresenter.handleFire({ ownerId: 1, weaponId: 'wpn_pulse_laser_s' }, { x: 10, z: 20 }, 0);
  system._weaponPresenter.update(1 / 60, { state: system.state });
  const particles = system._leanEffects;
  particles.fragments.spawnCollisionSpall(10, 0.2, 20, 1, 0, 0, 3);
  particles.advance(1 / 60);
  particles.commit();
  assert.ok(particleMesh.count >= 1, `${boundary}: shard draw is live before the boundary`);
  assert.equal(Object.values(spriteBatches).filter((bucket) => bucket?.mesh)
    .reduce((sum, bucket) => sum + bucket.mesh.count, 0), 4,
  `${boundary}: each transient-volume draw is live before the boundary`);
  assert.equal(system._gas.liveCount, 1, `${boundary}: gas is live before the boundary`);
  assert.ok(system._weaponPresenter.discharges.mesh.count > 0,
    `${boundary}: real weapon discharge is drawn before the boundary`);
  assert.ok(particles.liveCount('stone') > 0, `${boundary}: debris is live before the boundary`);

  system.__emitForTest(boundary);
  assert.equal(system.inspect().liveParticles, 0, `${boundary}: retire old-world shards`);
  assert.equal(system.inspect().liveSprites, 0, `${boundary}: retire old-world transient volumes`);
  assert.equal(particleMesh.count, 0, `${boundary}: paused draw cannot retain old-world shards`);
  assert.ok(Object.values(spriteBatches).filter((bucket) => bucket?.mesh)
    .every((bucket) => bucket.mesh.count === 0), `${boundary}: publish empty transient-volume draws`);
  assert.equal(system._gas.liveCount, 0, `${boundary}: retire old-world gas`);
  assert.equal(system._gas.mesh.count, 0, `${boundary}: publish empty gas draw`);
  assert.equal(system._weaponPresenter.discharges.mesh.count, 0,
    `${boundary}: publish empty old-world weapon discharge draw`);
  assert.equal(particles.liveCount('stone'), 0, `${boundary}: retire old-world debris`);
  assert.ok(particles.fragments.families.every((family) => family.mesh.count === 0),
    `${boundary}: publish empty debris draws`);
  assert.equal(system.state.fields.active, fields, `${boundary}: simulation fields remain owned by simulation`);
  assert.equal(system._leanEffects.families.shard.mesh, particleMesh, `${boundary}: retain the existing particle pool`);
  assert.equal(system._spriteBatches, spriteBatches, `${boundary}: retain the existing volume pools`);

  // Repeated boundary notifications must not duplicate free slots or strand the next event.
  system.__emitForTest(boundary);
  system._spawnParticle(30, 40, 1, 0, 1, 2, 0.2, color, color, 0, 0.2, 0);
  system._spawnSprite(1, 30, 0.2, 40, 1, 2, 5, 0.8, 0, '#ffb35c', 0, 0);
  system._leanEffects.advance(1 / 60);
  system._leanEffects.commit();
  system._integrateSprites(1 / 60);
  assert.equal(system.inspect().liveParticles, 1, `${boundary}: next-world particle is admitted`);
  assert.equal(system.inspect().liveSprites, 1, `${boundary}: next-world volume is admitted`);
  assert.equal(particles.families.shard.highWater, 1, `${boundary}: no old slots survive`);
  assert.equal(system._freeSpriteCount, system._spr.length - 1, `${boundary}: volume slots remain balanced`);
  system.destroy();
}

// ── normal destroy: still produces destruction VFX ──────────────────────────
const combatSys = makeVfxSystem();
const beforeCombat = destructionCensus(combatSys);
assert.equal(beforeCombat, 0, 'precondition: no destruction presentation before the destroy');
combatSys._onDestroyed({
  ...asteroidPayload,
  // no reason, or an explicit gameplay reason — either must explode
});
advanceExplosion(combatSys);
const afterCombat = snapshot(combatSys);
assert.ok(afterCombat.ruptureInstances > 0,
  `normal entity:destroyed must emit rupture instances (got ${afterCombat.ruptureInstances})`);
assert.equal(afterCombat.ruptureVisible, true,
  'the destruction rupture fan must be visible on the glass, not merely latched');
assert.equal(afterCombat.activeLights, 0,
  'an inert asteroid must fracture without an ignition flash');
assert.ok(destructionCensus(combatSys) > beforeCombat,
  'normal entity:destroyed must put destruction presentation on the glass');

// Explicit non-restore reason still explodes (combat/mining/sector paths).
const combatSys2 = makeVfxSystem();
combatSys2._onDestroyed({
  ...asteroidPayload,
  id: 99,
  type: 'payload',
  materialId: 'reactor',
  reason: 'combat',
});
advanceExplosion(combatSys2);
const afterCombat2 = snapshot(combatSys2);
assert.ok(afterCombat2.ruptureInstances > 0, 'reason:combat must still explode');
assert.equal(afterCombat2.ruptureVisible, true, 'reason:combat must show the rupture fan');
assert.ok(afterCombat2.activeLights > 0, 'a ruptured reactor must still flash lights');

// Ships remain no-op on entity:destroyed (entity:killed owns ship explosions) — regression guard.
const shipSys = makeVfxSystem();
shipSys._onDestroyed({
  id: 7,
  type: 'ship',
  pos: { x: 0, z: 0 },
  radius: 10,
});
assert.deepEqual(snapshot(shipSys),
  { liveParticles: 0, liveSprites: 0, activeLights: 0, ruptureInstances: 0, ruptureVisible: false },
  'ship entity:destroyed must still skip explode (entity:killed path)');

console.log(JSON.stringify({
  ok: true,
  test: 'vfx-save-restore-destroy',
  saveRestore: afterRestore,
  normalDestroy: afterCombat,
  combatReason: {
    liveParticles: afterCombat2.liveParticles,
    liveSprites: afterCombat2.liveSprites,
    activeLights: afterCombat2.activeLights,
  },
}, null, 2));

import test from 'node:test';
import { collectEntityVitals, entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { createReadModel, applyEntityVitals, applySpawnInfos, applyFacadePose } from '../src/sim/runtime/simReadModel.js';
import { createPhaseBlinkPresentation } from '../src/render/phaseBlinkPresentation.js';

function blinkRig(t) {
  const scene = new THREE.Scene(), model = createReadModel(), shadow = new Map();
  const ship = { id: 1, alive: true, type: 'ship', pos: { x: 8, z: 2 }, data: {}, occupantGeneration: 1 };
  const sim = { entityList: [ship], entities: new Map([[1,ship]]), playerId: 1, simTime: 10 };
  const state = { entities: model.entities, playerId: 1, simTime: 10, render: { scene } };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(14,3,8));
  scene.add(mesh);
  const listeners = new Map();
  const bus = {
    on(name, fn) { listeners.set(name, fn); return () => listeners.delete(name); },
    emit(name, payload) { listeners.get(name)?.(payload); },
  };
  const picture = createPhaseBlinkPresentation();
  picture.attach(scene,bus);
  t.after(() => { picture.dispose(); mesh.material.dispose(); mesh.geometry.dispose(); });
  function spawn() {
    applySpawnInfos(model,[{ entityId: 1, type: 'ship', ...ship.pos, radius: 6, occupantGeneration: ship.occupantGeneration, vitals: entityVitalsOf(ship) }]);
  }
  function sync(dt = .02) {
    sim.simTime += dt;
    state.simTime = sim.simTime;
    applyEntityVitals(model,collectEntityVitals(sim,shadow));
    applyFacadePose(model,1,ship.pos);
    const row = model.entities.get(1);
    mesh.position.set(row.pos.x,0,row.pos.z);
    picture.sync(state,mesh,null,1);
    return row;
  }
  const aim = { aiming: true, active: true, charge: .5, dist: 138, x: 146, z: 2, rot: 0, readyAt: 0 };
  ship._phaseBlink = { ...aim };
  spawn();
  assert.deepEqual(model.entities.get(1).phaseBlink,aim);
  function commit() {
    const payload = { shipId: 1, from: { ...ship.pos }, to: { x: ship.pos.x+138, z: 2 }, rot: 0, dist: 138 };
    const event = projectBridgeEvent('ship:phaseBlink',payload);
    assert.deepEqual(event.flat,payload);
    bus.emit('ship:phaseBlink',event.flat);
    ship.pos = payload.to;
    ship._phaseBlink = null;
    sync();
  }
  const echoes = () => scene.children.filter(m => m.name === 'SF_HullEcho' && m.visible);
  return { scene, state, mesh, aim, ship, bus, spawn, sync, commit, echoes };
}

test('lane vitals update both blink aliases and clear them, failed release drains only at source', t => {
  const { scene, ship, sync, echoes } = blinkRig(t);
  ship._phaseBlink.charge = .7;
  const row = sync();
  assert.equal(row._phaseBlink,row.phaseBlink);
  assert.equal(row.phaseBlink.charge,.7);
  assert.equal(scene.getObjectByName('SF_BlinkPreview').visible,true);
  ship._phaseBlink.aiming = ship._phaseBlink.active = false;
  sync();
  const rim = scene.getObjectByName('SF_HullFold');
  assert.equal(rim.position.x,8);
  assert.equal(rim.material.uniforms.uBreak.value,0);
  assert.equal(scene.getObjectByName('SF_BlinkPreview').visible,false);
  assert.equal(echoes().length,0);
  assert.equal(scene.children.some(m => m.isGroup && m.visible && m.position.x > 20),false);
  ship._phaseBlink = null;
  sync(.5);
  assert.ok(!('_phaseBlink' in row) && !('phaseBlink' in row));
  assert.equal(rim.visible,false);
});

test('bridged steps leave separate committed poses and reassemble at the new hull, never between poses', t => {
  const { scene, sync, commit, echoes } = blinkRig(t);
  sync();
  commit();
  commit();
  assert.deepEqual(echoes().map(m => m.position.x),[146],'one after-image, from the latest Blink');
  const rim = scene.getObjectByName('SF_HullFold');
  assert.equal(rim.position.x,284);
  assert.equal(rim.material.uniforms.uBreak.value,0);
  assert.ok(!scene.children.some(m => m.isGroup && m.visible &&
    m.children.some(child => child.material?.uniforms?.uLength.value > 25)));
  sync(.2);
  assert.ok(rim.material.uniforms.uBreak.value > .6);
  assert.ok(echoes()[0].material.uniforms.uFade.value < .3);
  sync(.22);
  assert.equal(echoes().length,0);
});

test('paused restore, run reset, lost visibility, death and same-id respawn retire the fold history', t => {
  const { sync, commit, echoes, mesh, ship, bus, spawn } = blinkRig(t);
  sync();
  for (const boundary of ['save:loaded','game:new','hidden','dead','respawn']) {
    commit();
    assert.equal(echoes().length,1);
    if (boundary === 'hidden') mesh.visible = false;
    else if (boundary === 'dead') ship.alive = false;
    else if (boundary === 'respawn') {
      spawn();
      sync(0);
      assert.equal(echoes().length,1,'journal replay preserves the same occupant');
      ship.occupantGeneration++;
      spawn();
    }
    else bus.emit(boundary);
    sync(0);
    assert.equal(echoes().length,0,boundary);
    mesh.visible = ship.alive = true;
    sync();
  }
});

test('a hull that cannot bake on first sight retries until it can', t => {
  const { scene, mesh, sync } = blinkRig(t);
  const solid = mesh.geometry;
  mesh.geometry = new THREE.BufferGeometry();
  sync();
  assert.equal(scene.getObjectByName('SF_HullFold'), undefined, 'no contour from an empty placeholder');
  mesh.geometry.dispose();
  mesh.geometry = solid;
  sync();
  const rim = scene.getObjectByName('SF_HullFold');
  assert.ok(rim, 'contour bakes on retry without reset');
  assert.equal(rim.visible, true);
});


import { damageSubsystem, repairSubsystem, applyPendingSubsystemTransitions } from '../src/combat/subsystems.js';
import { SUBSYSTEM_DEFS } from '../src/data/combatDefs.js';

import { DamagedPortVfxPlanner } from '../src/render/vfx/damagedPortVfx.js';
import { createScarBook, noteHullScar } from '../src/render/vfx/effectsCause.js';
import { resolveWoundBeat, woundWorldPoint } from '../src/render/vfx/woundSmoke.js';

function portFixture(ids = ['subsystem_drive']) {
  const hull = { id: 17, occupantGeneration: 4, alive: true, hull: 8, hullMax: 100,
    radius: 10, pos: { x: 2, z: 1 }, vel: { x: 3, z: 9 } };
  const subsystems = new Map(SUBSYSTEM_DEFS.map(d => [d.id, d]));
  const runtime = { subsystems: {} };
  for (const id of ids) {
    const health = subsystems.get(id).health;
    runtime.subsystems[id] = { health, maxHealth: health };
  }
  const state = { tick: 60, entities: new Map([[17, hull]]), combat: { entities: { 17: runtime } } };
  const ctx = { state, catalog: { subsystems } };
  function change(id, repair = false) {
    if (repair) repairSubsystem(ctx, hull, runtime, id, 200);
    else damageSubsystem(ctx, hull, runtime, id, 200, { kinetic: 1 });
    state.tick++;
    applyPendingSubsystemTransitions(ctx, hull, runtime);
  }
  return { hull, runtime, state, change };
}

test('FX-39 restore resumes steady damage without replay, removal and slot reuse forget the old life', () => {
  const { hull, state, change, runtime } = portFixture();
  change('subsystem_drive');
  hull.hull = hull.hullMax;
  const saved = JSON.stringify(runtime.subsystems);
  runtime.subsystems = JSON.parse(saved);
  const planner = new DamagedPortVfxPlanner();
  const scars = createScarBook(1);
  const slot = noteHullScar(scars, { hullId: 17, hullGeneration: 4, lx: -5.8, weapon: [1, 0, 0] });
  const first = planner.collect(state);
  assert.equal(first[0].phase, 'flame');
  assert.equal(planner._records.size, 1);
  assert.equal(woundWorldPoint(slot, hull, {}).subsystemId, 'subsystem_drive');
  state.tick += 300;
  assert.equal(planner.collect(state)[0].phase, 'flame');
  change('subsystem_drive', true);
  assert.deepEqual(planner.collect(state), []);
  change('subsystem_drive');
  planner.collect(state);
  state.entities.delete(17);
  assert.deepEqual(planner.collect(state), []);
  assert.equal(planner._records.size, 0);
  hull.occupantGeneration++;
  state.entities.set(17, hull);
  assert.equal(woundWorldPoint(slot, hull, {}), null);
  const reused = noteHullScar(scars, { hullId: 17, hullGeneration: 5, lx: 7, now: 9 });
  assert.equal(reused, slot);
  assert.equal(reused.wr, null);
  planner.reset();
  assert.equal(planner.collect(state)[0].phase, 'flame');
  assert.equal(woundWorldPoint(reused, hull, {}).subsystemId, null);
  assert.equal(resolveWoundBeat(reused, 9.2).vent01, 0);
  for (const patch of [{ alive: false }, { docked: true }, { hidden: true }, { visible: false }, { hull: 0 }]) {
    Object.assign(hull, patch);
    assert.deepEqual(planner.collect(state), []);
    assert.equal(planner._records.size, 0);
    Object.assign(hull, { alive: true, docked: false, hidden: false, visible: true, hull: hull.hullMax });
    planner.collect(state);
  }
  delete state.combat.entities;
  assert.deepEqual(planner.collect(state), []);
  assert.equal(planner._records.size, 0);
});

import { serializeCombatState } from '../src/combat/persistence.js';
import { save } from '../src/save/saveSystem.js';

function portPresentation(t, velocity = { x: 0, z: 0 }) {
  const system = makeVfxSystem();
  t.after(() => system.destroy());
  const { hull, state, change } = portFixture();
  Object.assign(hull, { type: 'ship', rot: 0, vel: velocity, data: {}, flags: {} });
  Object.assign(system.state, state, { playerId: hull.id, entityList: [hull], simTime: 1 });
  function destroyDrive() {
    change('subsystem_drive');
    system.state.tick = state.tick;
  }
  function vent() {
    system.state.tick += 9;
    system.state.simTime = system.state.tick / 60;
    system._vfxFrameSeq++;
    system._inVfxFrame = true;
    try {
      const table = system._buildPresentedSockets(0.15);
      system._updateDamageVenting(0.15);
      return table.damageRows.slice();
    } finally {
      system._inVfxFrame = false;
    }
  }
  return { system, hull, destroyDrive, vent };
}

test('FX-39B save:loaded seeds steady drive flame on monotonic ticks without release or sweep', t => {
  const { system, hull, destroyDrive, vent } = portPresentation(t);
  const { state } = system;
  destroyDrive();
  const saved = JSON.parse(JSON.stringify(serializeCombatState(state)));
  // A running planner that has seen an intact ship would treat the loaded fault as a fresh hit.
  const runtime = state.combat.entities[hull.id];
  const ctx = { state, catalog: { subsystems: new Map(SUBSYSTEM_DEFS.map(d => [d.id, d])) } };
  repairSubsystem(ctx, hull, runtime, 'subsystem_drive', 200);
  state.tick++;
  applyPendingSubsystemTransitions(ctx, hull, runtime);
  assert.deepEqual(vent(), []);
  const before = state.tick;
  const loader = Object.assign(Object.create(save), { state });
  loader._restoreCombat(saved, new Map());
  assert.ok(state.combat.entities[hull.id].subsystems.subsystem_drive.destroyed);
  system.__emitForTest('save:loaded');
  assert.equal(state.tick, before);
  for (let i = 1; i <= 5; i++) {
    const rows = vent();
    assert.equal(state.tick, before + 9 * i);
    assert.deepEqual(rows.map(row => row.phase), ['flame'], 'no missing beat, release or repair sweep');
    assert.ok(rows[0].ageS >= 0.6 && rows[0].pulse > 0, 'resume an aged flame on the first vent');
  }
  assert.ok(system._gas.liveCount > 0, 'steady vents reach the live gas field');
});

test('FX-39B port gas adds world velocity to the stationary vent drift', t => {
  function drift(velocity) {
    const { system, destroyDrive, vent } = portPresentation(t, velocity);
    destroyDrive();
    const [row] = vent();
    assert.equal(row.phase, 'flame');
    const gas = system._gas;
    assert.equal(gas.liveCount, 1);
    const slot = gas._active[0];
    return [gas._driftX[slot], gas._driftZ[slot]];
  }
  const [x, z] = drift({ x: 0, z: 0 });
  assert.ok(Math.hypot(x, z) > 0, 'stationary vent keeps its outward drift');
  const [mx, mz] = drift({ x: 42, z: -17 });
  assert.ok(Math.abs(mx - x - 42) < 1e-5 && Math.abs(mz - z + 17) < 1e-5,
    'heading alone used to leave gas behind a moving port');
});

test('FX-39B cooled wounds stop centre smoke only on fitted hulls', t => {
  const { system, hull, destroyDrive, vent } = portPresentation(t);
  destroyDrive();
  assert.equal(vent()[0].phase, 'flame');
  const scar = noteHullScar(system._ensureCauseMarks().scars, {
    hullId: hull.id, hullGeneration: hull.occupantGeneration, lx: -5.8, severity: 1, now: system._causeNow(),
  });
  system.state.simTime += 5;
  assert.ok(system._causeNow() - scar.born > 4);
  const before = system.inspect().liveParticles;
  system._emitDamageSmoke(hull, hull.hull / hull.hullMax, 0.1);
  assert.equal(system.inspect().liveParticles, before, 'a cold scar cannot fall back to centre puffs');
  delete system.state.combat.entities[hull.id];
  system._emitDamageSmoke(hull, hull.hull / hull.hullMax, 0.1);
  assert.ok(system.inspect().liveParticles > before, 'health-only hulls keep legacy smoke');
});
