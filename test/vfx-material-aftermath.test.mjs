import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBus } from '../src/core/eventBus.js';
import { mining } from '../src/systems/mining.js';
import { vfx } from '../src/render/vfx.js';

import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';

function fixture() {
  const solids = [], surfaces = [];
  const miner = { pos: { x: -20, z: 0 } };
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { fragments: true });
  for (const [method, kind] of [['spawnMiningEjecta', 'ore'], ['spawnCollisionSpall', 'rock'], ['emitFromImpact', null], ['spawnBrittleImpact', null]]) {
    const emit = pool.fragments[method].bind(pool.fragments);
    pool.fragments[method] = (...args) => {
      solids.push({ kind: kind ?? args[0].materialId, args });
      return emit(...args);
    };
  }
  const system = Object.assign(Object.create(vfx), {
    _scene: scene, _leanEffects: pool, _burst: 1, _c0: new THREE.Color(), _c1: new THREE.Color(),
    _spawnLocalXZ: {}, state: { playerId: 1, simTime: 3 },
    helpers: { player: () => miner },
    _ent: () => miner,
    _posFrom: (p) => p.pos,
    _toLocalXZ: (x, z, out) => Object.assign(out, { x, z }),
    _spawnParticle: () => assert.fail('mineral matter uses lit solids and cutting heat uses the GPU spark family'),
    _spawnSprite: (...args) => surfaces.push(args),
    _flashLight() {}, _emitJuiceCue() {},

  });
  return { system, pool, solids, surfaces };
}

test('mining contact feeds GPU sparks off the work face and delegates mineral mass to lit solids', (t) => {
  const { system, pool, solids, surfaces } = fixture();
  t.after(() => pool.dispose());
  system._onMiningTick({ pos: { x: 0, z: 0 }, oreType: 'iron', sourceEntityId: 1, targetId: 2 });
  // One contact, one composed recipe: the mineral yield AND the cut-face spall, which are
  // different materials, not the same burst emitted twice.
  assert.deepEqual(solids.map((s) => s.kind), ['ore', 'rock']);
  const ore = solids.find((s) => s.kind === 'ore');
  assert.ok(ore.args[3] < 0, 'chips leave the rock face toward the source, not through the rock');
  assert.equal(pool.liveCount('spark'), 5, 'the hot accent has its own bounded GPU family');
  for (let i = 0; i < 5; i++) {
    const velocityX = pool.families.spark.data[i * GPU_PARTICLE_RECORD_STRIDE + 4];
    assert.ok(velocityX < 0, 'each spark travels toward the miner');
  }
  assert.ok(surfaces.length >= 2, 'contact and evolving dust remain');
});

test('yield and asteroid fracture carry solid matter without duplicating it as luminous glitter', (t) => {
  const { system, pool, solids, surfaces } = fixture();
  t.after(() => pool.dispose());
  system._onMiningYield({ pos: { x: 4, z: 8 }, qty: 6 });
  system._onAsteroidShatter({ pos: { x: 4, z: 8 } }, false);
  assert.deepEqual(solids.map((s) => s.kind), ['ore', 'rock']);
  assert.equal(pool.liveCount('spark'), 0);
  assert.ok(surfaces.length >= 4, 'fracture contact and dust still articulate both events');
});

test('collection resolves through one native transfer from the pickup to the collector hull', (t) => {
  const { system, pool, surfaces } = fixture();
  const collector = { id: 1, alive: true, radius: 6, pos: { x: -20, z: 0 } };
  const pickup = { id: 2, alive: true, pos: { x: 8, z: 0 }, data: { kind: 'credits', amount: 2 } };
  system.state.entities = new Map([[collector.id, collector], [pickup.id, pickup]]);
  system.bus = createBus();
  system._subs = [];
  system._subscribe();
  t.after(() => {
    for (const off of system._subs) off();
    system._actionVfx?.dispose();
    pool.dispose();
  });

  const collectorSystem = Object.assign(Object.create(mining), { state: system.state, bus: system.bus });
  assert.equal(collectorSystem._collectPickupViaEvent(pickup, collector).accepted, 2);
  system.state.simTime += 0.12;
  system._actionVfx?.update(system.state);
  const action = system._actionVfx?.inspect();
  assert.equal(action?.instances.length, 1, 'the pickup produces one transfer effect');
  const [transfer] = action.instances;
  assert.equal(transfer.primitive, 'connection');
  assert.equal(transfer.id, collector.id);
  assert.deepEqual([transfer.sx, transfer.sz], [pickup.pos.x, pickup.pos.z]);
  assert.deepEqual([transfer.x, transfer.z], [collector.pos.x + collector.radius, collector.pos.z]);
  assert.ok(action.surfaces > 0, 'the approach and intake draw native transfer geometry');
  assert.equal(pool.liveCount('spark'), 0, 'collection does not emit a legacy spark burst');
  assert.equal(surfaces.length, 0, 'collection does not paint a second legacy flash or trail');
});

test('shared contact slivers have tapered folded depth and preserve the pooled buffer contract on resize', () => {
  const pool = createGpuParticlePool(new THREE.Scene(), { shardCapacity: 4 });
  const cloud = pool.families.shard;
  for (const capacity of [4, 8]) {
    if (capacity !== 4) pool.resize('shard', capacity);
    const geometry = cloud.geometry;
    geometry.computeBoundingBox();
    assert.ok(geometry.boundingBox.max.z > geometry.boundingBox.min.z, 'fold has real transverse depth');
    assert.equal(geometry.attributes.aGp0.data.count, capacity);
    assert.equal(geometry.attributes.aGp3.data, cloud.buffer);
    assert.ok(geometry.getAttribute('position').array.every(Number.isFinite));
  }
  assert.equal(cloud.material.forceSinglePass, true);
  pool.dispose();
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

import { resolveDyingDrive } from '../src/render/thruster/systems/dyingDrive.js';

test('FX-39 full hull with an intact fit has only a surface scar', () => {
  const { hull, state, runtime } = portFixture(['subsystem_drive', 'subsystem_weapon']);
  hull.hull = hull.hullMax;
  const planner = new DamagedPortVfxPlanner();
  const scar = noteHullScar(createScarBook(), { hullId: 17, hullGeneration: 4, lx: -5.8, lz: 0,
    severity: 1, now: 1, weapon: [1, 0, 0] });
  for (const tick of [60, 78, 96]) {
    state.tick = tick;
    assert.deepEqual(planner.collect(state), []);
    assert.equal(planner._records.size, 0);
  }
  assert.equal(woundWorldPoint(scar, hull, {}, runtime).subsystemId, null);
  assert.equal(resolveWoundBeat(scar, 1.2).vent01, 0);
});

test('FX-39 a drive destroyed at full hull vents, faults and burns at its seated wound', () => {
  const { hull, state, runtime, change } = portFixture();
  hull.hull = hull.hullMax;
  const planner = new DamagedPortVfxPlanner();
  planner.collect(state);
  change('subsystem_drive');
  assert.equal(hull.hull, hull.hullMax);
  const drive = runtime.subsystems.subsystem_drive;
  assert.ok(drive.destroyed);
  assert.ok(resolveDyingDrive(1, 0.1, 0, null, drive).sputter > 0);
  assert.deepEqual(planner.collect(state), []);
  const scar = noteHullScar(createScarBook(), { hullId: 17, hullGeneration: 4, lx: -5.8, lz: 0,
    severity: 1, now: 1, weapon: [1, 0, 0] });
  const point = woundWorldPoint(scar, hull, {});
  assert.equal(point.subsystemId, 'subsystem_drive');
  assert.ok(resolveWoundBeat(scar, 1.2).vent01 > 0);
  assert.equal(resolveWoundBeat(scar, 5).heat, 0);
  for (const [age, phase, fault, flame] of [
    [9, 'release', false, false], [18, 'sustain', true, false], [36, 'flame', true, true],
  ]) {
    state.tick = 61 + age;
    const [row] = planner.collect(state);
    assert.equal(row.subsystemId, point.subsystemId);
    assert.deepEqual([row.phase, row.fault, row.flame], [phase, fault, flame]);
    assert.ok(Math.hypot(row.contactPoint.x - point.x, row.contactPoint.z - point.z) < 1e-6);
  }
});

test('FX-39 a surface scar stays quiet until a broken seat vents, faults, burns and clears once', () => {
  const { hull, state, change } = portFixture(['subsystem_drive', 'subsystem_weapon']);
  const planner = new DamagedPortVfxPlanner();
  const scar = noteHullScar(createScarBook(), { hullId: 17, hullGeneration: 4, lx: -5.8, lz: 0,
    severity: 1, now: 1, weapon: [1, 0, 0] });
  assert.deepEqual(planner.collect(state), []);
  assert.equal(woundWorldPoint(scar, hull, {}).subsystemId, null);
  assert.ok(resolveWoundBeat(scar, 1).heat > 0);
  assert.equal(resolveWoundBeat(scar, 1.2).vent01, 0);
  change('subsystem_drive');
  assert.deepEqual(planner.collect(state), []);
  function at(age) {
    state.tick = 61 + age;
    const rows = planner.collect(state);
    assert.deepEqual(rows.map(r => r.subsystemId), ['subsystem_drive']);
    return rows[0];
  }
  const vent = at(9);
  assert.equal(vent.phase, 'release');
  assert.equal(vent.fault, false);
  assert.equal(vent.flame, false);
  assert.ok(resolveWoundBeat(scar, 1.2).vent01 > 0);
  const fault = at(18);
  assert.ok(fault.fault && !fault.flame);
  const pulses = [fault, at(27), at(36), at(45)];
  assert.ok(new Set(pulses.map(r => r.dying.sputter)).size > 1);
  assert.ok(pulses[2].flame);
  state.settings = { video: { particleQuality: 'low' } };
  const steady = at(54);
  assert.ok(steady.dying.dim > 0 && steady.dying.dim < 1);
  assert.deepEqual(at(63).dying, steady.dying);
  change('subsystem_drive', true);
  assert.deepEqual(planner.collect(state).map(r => r.phase), ['sweep']);
  assert.equal(resolveWoundBeat(scar, 2.1).vent01, 0);
  change('subsystem_drive', true);
  assert.deepEqual(planner.collect(state), []);
  assert.equal(planner._records.size, 0);
  change('subsystem_weapon');
  planner.collect(state);
  state.tick += 45;
  assert.deepEqual(planner.collect(state), [], 'forwardmost seat remains clear');
});

test('FX-39 power loss cools the dependent drive without a fuel rupture', () => {
  const { state, change } = portFixture(['subsystem_drive', 'subsystem_power']);
  const planner = new DamagedPortVfxPlanner();
  planner.collect(state);
  change('subsystem_power');
  planner.collect(state);
  state.tick += 40;
  const [drive, power] = planner.collect(state);
  assert.equal(drive.mode, 'dependencyCooling');
  assert.ok(drive.fault && !drive.flame && drive.severity < power.severity);
  assert.ok(power.flame);
});

test('FX-39 a ruptured spool releases coolant at the fitted socket without ignition', () => {
  const { hull, state, change, runtime } = portFixture(['subsystem_tether_spool']);
  runtime.sockets = { socket_tether_spool: { localPos: [-0.3, 0.6] } };
  change('subsystem_tether_spool');
  const planner = new DamagedPortVfxPlanner();
  const [row] = planner.collect(state);
  assert.equal(row.portSource, 'combatSocket');
  assert.equal(row.contactPoint.x, hull.pos.x - 3);
  assert.equal(row.contactPoint.z, hull.pos.z + 6);
  assert.equal(row.mode, 'coolant');
  assert.ok(!row.fault && !row.flame);
  const outside = { hullId: hull.id, hullGeneration: 4, lx: -3, lz: 8 };
  assert.equal(woundWorldPoint(outside, hull, {}).subsystemId, null);
});

import { PhasedExplosionLifecycle } from '../src/render/combat/phasedExplosions.js';

test('FX-41 reactor and burning fuel retain their breach after delayed victim removal', t => {
  for (const evidence of [{ materialId:'reactor' }, { burningFuel:true }, { payload:{materialId:'fuel'} }, { ignition:true }]) {
    const {system:h,pool,surfaces}=fixture();
    t.after(()=>pool.dispose());
    const victim={id:5,type:'ship',radius:50,mass:300,vel:{x:20,z:0},rot:1.25,angVel:-2,data:evidence};
    Object.assign(h,{
      _explosions:new PhasedExplosionLifecycle(),_pendingDetonations:[],_detonationCount:0,
      _noteKillHandoff(){}, _eventLight(){}, _killBreachHeat(){}, _admitAndSpawnArcadeStructural(){},
      bus:{emit(){}}, _ensurePowerFx:()=>assert.fail('stacked ship blast'),
    });
    h.state.entities=new Map([[5,victim]]);
    const position = {x:8,z:1};
    h._onKilled({id:5,type:'ship',pos:{x:0,z:0},capital:true, ...evidence,
      presentation:{position,normal:{x:0,z:1}}});
    victim.vel.x=0;
    position.x=300;
    h.state.entities.clear();
    if (evidence.ignition) h.state.entities.set(5, {id:5,rot:3,angVel:8});
    h.state.simTime+=1;
    h._updatePendingDetonations();
    h._explosions.update(0,h._emitExplosionPhase.bind(h));
    // bc15703227 (FX-HIT-WEIGHT kill hold): the kill flash fires when the held
    // detonation matures, not inside _onKilled; the breach snapshot (8,1) is
    // still what the flash lands on after the victim is gone.
    assert.deepEqual(surfaces.map(a=>[a[0],a[1],a[3]])[0],[0,8,1]);
    assert.deepEqual(surfaces.map(a=>[a[0],a[10]]),[[0,20],[4,20]]);
    assert.equal(h._explosions.entries[0].extent,50);
    assert.equal(h._explosions.entries[0].x,8);
    assert.equal(h._explosions.entries[0].rot,1.25);
    assert.equal(h._explosions.entries[0].angVel,-2);
  }
});

import { createCombatCatalog, ensureCombatant } from '../src/combat/runtime.js';
import { createStatusService } from '../src/combat/statuses.js';
import { StatusMatterVfx } from '../src/render/vfx/statusMatterVfx.js';

test('live combat stacks spread unevenly from fixed seats, cleanse drains and recycling drops residue', () => {
  for (const id of ['status_goo', 'status_burning']) {
    const body = { id: 7, type: 'ship', alive: true, occupantGeneration: 1, hull: 100, hullMax: 100,
      pos: { x: 20, z: 40 }, rot: .3, radius: 10, data: {}, flags: {}, vel: { x: 0, z: 0 } };
    const state = { tick: 60, simTime: 1, entities: new Map([[7, body]]), entityList: [body], settings: {} };
    const catalog = createCombatCatalog(), runtime = ensureCombatant(state, body, catalog);
    const service = createStatusService({ state, catalog, bus: createBus() });
    const owner = new StatusMatterVfx(new THREE.Scene());
    const apply = () => {
      assert.ok(service.schedule(body, runtime, { id, stacks: 1 }).ok);
      state.simTime = ++state.tick / 60;
      service.advance(body, runtime, () => {});
      assert.ok(owner.touchStatus({ entityId: 7, statusId: id }, state));
      owner.update(state);
    };
    const at = tick => { state.tick = tick; state.simTime = tick / 60; owner.update(state); };
    const seats = () => [0, 2, 4].map(i => ({
      x: owner.batch.attributes[0].array[i * 4], edge: owner.batch.attributes[1].array[i * 4 + 2],
    }));
    apply();
    at(70);
    const one = seats();
    apply();
    apply();
    const three = seats();
    assert.equal(owner.slots[0].stacks, 3);
    assert.deepEqual(three.map(s => s.x), one.map(s => s.x));
    const growth = three.map((s, i) => s.edge - one[i].edge);
    assert.ok(growth[2] > growth[1] && growth[1] > growth[0] && growth[0] > 0);
    if (id === 'status_goo') assert.equal(owner.stats.particles, 0);
    else assert.ok(owner.stats.particles > 0);
    assert.ok(service.clear(body, runtime, id));
    at(73);
    assert.equal(owner.stats.powered, 0);
    assert.equal(owner.live, 1);
    const opacity = owner.batch.attributes[3].array[3];
    at(84);
    assert.ok(owner.batch.attributes[3].array[3] < opacity);
    at(73 + Math.ceil(owner.slots[0].recipe.life * 60));
    assert.equal(owner.live, 0);
    apply();
    at(state.tick + 6);
    service.clear(body, runtime, id);
    owner.update(state);
    body.occupantGeneration++;
    body.pos.x = 500;
    owner.update(state);
    assert.equal(owner.live, 0);
    assert.equal(owner.batch.count, 0);
    owner.dispose();
  }
});

test('heated metal clings in dull pits with no strike flash or spark parcels', () => {
  const rock = { id: 9, alive: true, radius: 10, type: 'asteroid', pos: { x: 12, z: 6 },
    data: { material: 'metal', materialCondition: { heat: 36 } } };
  const state = { tick: 60, simTime: 1, entities: new Map([[9, rock]]) };
  const owner = new StatusMatterVfx(new THREE.Scene());
  for (let i = 0; i < 12; i++) {
    assert.ok(owner.touchMaterial(rock, state));
    state.simTime = ++state.tick / 60;
    owner.update(state);
    assert.equal(owner.stats.particles, 0);
    assert.equal(owner.batch.count, 5);
    assert.ok(owner.batch.attributes[4].array[1] < .1);
  }
  owner.dispose();
});
