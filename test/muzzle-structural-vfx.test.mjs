import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { EXPLOSION_SCHEDULES } from '../src/render/combat/phasedExplosions.js';
import { vfx } from '../src/render/vfx.js';
import {
  FLIGHT_MODE,
  WEAPON_SOCKET_NAME,
  WeaponVfxPresenter,
  recipeUsesSweptMuzzle,
  resolveWeaponRecipe,
} from '../src/render/weapons/index.js';

test('pulse muzzle is a socket-tracked split aperture, without stacked glow cards', () => {
  const recipe = resolveWeaponRecipe('wpn_pulse_laser_s');
  assert.equal(recipe.variant, 'pulse-bolt');
  assert.equal(recipeUsesSweptMuzzle(recipe), true);
  assert.equal(recipe.muzzle.bore, true);
  assert.equal(recipe.flight.mode, FLIGHT_MODE.ENERGY_CARD);

  const scene = new THREE.Scene();
  const socket = { x: 12, y: 0.82, z: 0, forwardX: 1, forwardY: 0, forwardZ: 0 };
  const presenter = new WeaponVfxPresenter({
    scene,
    helpers: {
      socketWorldPose: (ownerId, name) => {
        assert.equal(name, WEAPON_SOCKET_NAME);
        return ownerId === 'ship' ? socket : null;
      },
    },
    toLocalXZ: (x, z, out) => {
      const target = out || { x: 0, z: 0 };
      target.x = x;
      target.z = z;
      return target;
    },
  });
  presenter.handleFire({
    weaponId: 'wpn_pulse_laser_s',
    ownerId: 'ship',
    origin: { x: 0, z: 0 },
  }, { x: 0, z: 0 }, 0, recipe.muzzle);
  presenter.discharges.update(0, presenter._dischargePoseResolver, presenter._a11y());
  const sources = presenter.discharges.slots.filter((slot) => slot.alive);
  assert.equal(sources.length, 1, 'pulse ignition has one retained source owner');
  assert.equal(sources[0].source, 'split-aperture');
  assert.equal(sources[0].ownerId, 'ship');
  assert.equal(
    presenter.getOwnerRoots().some((root) => root.name === 'SF_WeaponDischargeSurfaces'),
    true,
    'the swept source pool owns the muzzle; no card atlas survives to stack over it',
  );
  assert.ok(Math.abs(presenter.discharges.batch.attributes[0].getX(0) - 12) < 1e-6,
    'source reads SOCKET_Weapon_Front, not ship center');
  socket.x = 18;
  presenter.discharges.update(0.02, presenter._dischargePoseResolver, presenter._a11y());
  assert.equal(sources[0].x, 18, 'source follows a moving weapon socket');
  presenter.dispose();
});

test('two simultaneous mounted Pulses follow their own launch points through the drawn frames', () => {
  const {player, state, fires, shots} = fittedFire('wpn_pulse_laser_s',2);
  assert.equal(fires.length,2);
  assert.equal(shots.length,2);
  const mesh = new THREE.Group();
  mesh.userData.presentationOccupantGeneration = fires[0].ownerGeneration;
  state.render = { meshes: new Map([[player.id, mesh]]) };
  const helpers = {
    socketWorldPose: () => ({x: 2, y: 0, z: 18}),
    socketWorldPos: () => ({x: 2, z: 18}),
  };
  const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), state, helpers,
    toLocalXZ: (x, z, out) => Object.assign(out || {}, { x, z }) });
  const system = Object.assign(Object.create(vfx), {
    state, helpers, _scene: {}, _burst: 1, _weaponPresenter: presenter,
    _ent: () => player, _ensurePowerFx: () => null,
    _muzzleProfile: () => ({lane:'energy', sizeMul:1}), _emitBallisticMuzzleExhaust() {},
  });
  try {
    for (const p of fires) system._onFire(p);
    for (const x of [0, 2, 3]) {
      mesh.position.x = x;
      mesh.rotation.y = x*.25;
      presenter.discharges.update(0.01, presenter._dischargePoseResolver, presenter._a11y());
      const live = presenter.discharges.slots.filter(s => s.alive);
      assert.equal(live.length,2);
      for (const slot of live) {
        const p = fires.find(p => p.hardpointIdx === slot.hardpoint);
        const world = mesh.localToWorld(new THREE.Vector3(p.origin.x,0,p.origin.z));
        assert.ok(Math.hypot(slot.x-world.x,slot.z-world.z)<.001, JSON.stringify({slot,world,p}));
        assert.ok(Math.abs(slot.angle+mesh.rotation.y-p.dir)<.001);
      }
    }
  } finally { presenter.dispose(); }
});

test('live pulse fire skips the legacy SPR_FLASH muzzle path', () => {
  const system = Object.create(vfx);
  system._scene = {};
  system._burst = 1;
  system._ent = () => ({ id: 'ship', rot: 0 });
  system._posFrom = () => ({ x: 4, z: 2 });
  system._dirAngle = () => 0;
  system._muzzleProfile = () => ({
    family: 'plasma', variant: 'pulse-bolt', lane: 'energy', sizeMul: 1,
  });
  const sprites = [];
  const streaks = [];
  system._spawnSprite = (...args) => sprites.push(args);
  system._spawnProjectileTrailStreak = (...args) => streaks.push(args);
  system._flashLight = () => {};
  system._weaponPresenter = {
    handleFire() { return true; },
  };
  system._onFire({
    weaponId: 'wpn_pulse_laser_s',
    ownerId: 'ship',
    origin: { x: 4, z: 2 },
    dir: { x: 1, z: 0 },
  });
  assert.equal(sprites.length, 0, 'pulse must not ignite a detached SPR_FLASH beside the nose');
  assert.equal(streaks.length, 0, 'pulse must not fall back to a trail-streak muzzle');
});

test('shield-only damage leaves the hull quiet and exposed metal emits a fan', () => {
  const {state, target, shots:[shot], fight} = fittedFire('wpn_pulse_laser_s');
  const system = Object.assign(Object.create(vfx), {
    state, _scene:{}, _burst:1, _ent:id => state.entities.get(id),
    _isReduced:()=>false, _flashLight(){}, _spawnSprite(){}, _spawnProjectileTrailStreak(){},
  });
  const fans = [];
  system._impactParticleCone = (...args) => fans.push(args);
  const hit = { ...shot.data, projectileId:shot.id, ownerId:shot.ownerId,
    targetId:target.id, pos:target.pos, projectileVelocity:shot.vel, targetVelocity:target.vel,
    normal:{x:-1,z:0} };
  let shield = false;
  for (let i=0; i<60; i++) {
    const result = fight.onHit(hit);
    assert.ok(result.ok, result.reason);
    system._onProjectileHit({...hit, ...result});
    if (result.hullDamage > 0 || result.armorDamage > 0) break;
    assert.ok(result.shieldDamage > 0);
    shield = true;
    assert.equal(fans.length,0);
  }
  assert.ok(shield);
  assert.equal(fans.length,1, JSON.stringify(system._weaponContact));
});

test('reduced destruction prunes cost without replacing or disabling phased identity', () => {
  const runClass = (classId, reduced) => {
    const system = Object.create(vfx);
    system._burst = 1;
    system.state = {
      settings: {
        video: { motionReduce: reduced },
        accessibility: { flashReduce: reduced },
      },
    };
    system.bus = { emit: () => {} };
    system._flashLight = () => {};
    const phases = new Map();
    for (const event of EXPLOSION_SCHEDULES[classId].events) {
      const cues = { sprites: 0, streaks: 0, embers: 0 };
      system._spawnSprite = () => { cues.sprites++; };
      system._spawnProjectileTrailStreak = () => { cues.streaks++; };
      system._tableVfxCulled = () => false;
      system._toLocalXZ = (x, z) => ({ x, z });
      system._leanEffects = { spawnEmber() { cues.embers++; } };
      system._emitExplosionPhase(event.phase, {
        classId,
        serial: 73,
        x: 0,
        z: 0,
        radius: classId === 'capital' ? 15 : 8,
        dirX: 0.92,
        dirZ: 0.38,
      });
      phases.set(event.phase, cues);
    }
    return phases;
  };

  for (const classId of ['ordinary', 'capital']) {
    const normal = runClass(classId, false);
    const reduced = runClass(classId, true);
    let normalTotal = 0;
    let reducedTotal = 0;
    for (const event of EXPLOSION_SCHEDULES[classId].events) {
      const phase = event.phase;
      const normalCount = Object.values(normal.get(phase)).reduce((sum, count) => sum + count, 0);
      const reducedCount = Object.values(reduced.get(phase)).reduce((sum, count) => sum + count, 0);
      assert.ok(normalCount > 0, `${classId}/${phase} must emit a presentation cue`);
      assert.ok(reducedCount > 0, `${classId}/${phase} must retain a useful reduced-mode cue`);
      assert.ok(reducedCount <= normalCount, `${classId}/${phase} reduced mode cannot add density`);
      normalTotal += normalCount;
      reducedTotal += reducedCount;
    }
    assert.ok(reducedTotal < normalTotal, `${classId} reduced mode must prune bounded pool pressure`);
  }
});

test('continuous beam muzzle ignition follows the pool start transition instead of receipt spelling', () => {
  const scene = new THREE.Scene();
  const owner = { id: 'ship', type: 'ship', alive: true, pos: { x: 0, z: 0 }, rot: 0 };
  const system = Object.create(vfx);
  system.init({
    state: {
      playerId: owner.id,
      entities: new Map([[owner.id, owner]]),
      entityList: [owner],
      settings: {
        video: { particleQuality: 'high', motionReduce: false, engineTrails: true },
        accessibility: { flashReduce: false },
      },
      render: { scene },
    },
    bus: createBus(),
    helpers: {},
  });
  let ignitions = 0;
  const originalHandleFire = system._weaponPresenter.handleFire.bind(system._weaponPresenter);
  system._weaponPresenter.handleFire = (...args) => {
    ignitions++;
    return originalHandleFire(...args);
  };
  const receipt = {
    beamKey: 'ship:0', ownerId: owner.id, weaponId: 'wpn_beam_laser_m', hardpointIdx: 0,
    continuous: true, origin: { x: 0, z: 0 }, to: { x: 100, z: 0 }, dir: { x: 1, z: 0 },
  };

  system._onFire(receipt);
  system._onFire(receipt);
  assert.equal(ignitions, 1,
    'an update receipt without phase:update must still move the resident beam without re-igniting');
  system._onBeamStop(receipt);
  system._onFire(receipt);
  assert.equal(ignitions, 2, 'a genuine stop followed by a new start gets a new source ignition');
});

import { createGameState } from '../src/core/gameState.js';
import { fittingsFromDefaultModules, makeShipEntitySpec } from '../src/systems/ships.js';
import { weapons } from '../src/systems/weapons.js';
import { combat } from '../src/systems/combat.js';
import { EmergentPayloadPresentation } from '../src/render/forceLanguage/emergentPayloadPresentation.js';
import { WEAPONS } from '../src/data/weapons.js';

function fittedFire(id, count = 1, x = 0) {
  const state = createGameState(47), bus = createBus();
  state.mode = 'flight';
  const hull = WEAPONS.find(w => w.id === id).size === 'S' ? 'ship_wasp' : 'ship_hornet';
  const spawnEntity = spec => {
    const entity = { id: state.nextEntityId++, alive: true, flags: {}, vel:{x:0,z:0}, ...spec };
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  };
  const helpers = { spawnEntity, getEntity: id => state.entities.get(id),
    despawnEntity: id => state.entities.delete(id), mulberry32: () => () => .5, hash32: () => 1 };
  const player = spawnEntity(makeShipEntitySpec(hull, { isPlayer: true, pos: { x,z:0 }, rot:0,
    fittings: fittingsFromDefaultModules(hull, Array(count).fill(id)) }));
  const target = spawnEntity(makeShipEntitySpec('ship_wasp', {team:1,pos:{x:100,z:0},rot:Math.PI}));
  state.playerId = player.id;
  state.entityIndex = { ships:[player,target], weaponShips:[player] };
  const guns = {...weapons}, fight = {...combat};
  guns.init({state,bus,helpers});
  fight.init({state,bus,helpers});
  bus.emit('entity:spawned', {id:target.id,entity:target});
  fight.kernel.prePhysics(1/60);
  const fires = [];
  bus.on('combat:fire', p => fires.push(structuredClone(p)));
  assert.equal(player.data.weapons.filter(w => w.defId === id).length, count, id);
  function fire(held = true) {
    const missile = resolveWeaponRecipe(id).delivery === 'homing';
    if (missile) Object.assign(player.data.combat, {lockTarget:target.id,lockProgress:1});
    guns._serviceShip(player,held,true,1/60,state,player.rot,missile ? target : null);
    state.tick++; state.simTime += 1/60;
  }
  fire();
  const shots = state.entityList.filter(e => e.type === 'projectile');
  return {state, player, target, fire, fires, shots, fight, bus, helpers};
}

test('fitted fire feeds the live signature for every firing delivery', () => {
  for (const id of ['wpn_pulse_laser_s','wpn_beam_laser_m','wpn_vector_mine_m','wpn_missile_rack_m',
    'wpn_flamethrower_s','wpn_plasma_cone_s','wpn_disc_launcher_m','wpn_debris_orbit_s',
    'wpn_glaive_s','wpn_singularity_mortar_m','wpn_tumbler_m','wpn_conductive_primer','wpn_snarl_s','wpn_mass_driver','wpn_sticky_detonator']) {
    const {state, fire, fires, shots} = fittedFire(id);
    const recipe = resolveWeaponRecipe(id);
    assert.equal(fires[0]?.weaponId,id,id);
    const presenter = new WeaponVfxPresenter({scene:null,state,helpers:{}});
    try {
      const p = fires[0];
      assert.ok(presenter.handleFire(p,p.origin,p.dir,null,false), id);
      assert.equal(presenter.discharges.slots.find(s => s.alive).variant,recipe.variant);
      if (recipe.delivery === 'beam') {
        fire();
        assert.ok(fires.length > 1 && fires[1].continuous);
      } else if (recipe.delivery === 'deploy') assert.ok(p.deploy);
      else if (recipe.primitive) {
        const carrier = new EmergentPayloadPresentation(new THREE.Scene(),{toLocal:presenter.toLocalXZ});
        try {
          carrier.update(1/60,state);
          assert.equal(carrier.meshes.get(recipe.primitive).count,1,id);
        } finally { carrier.dispose(); }
      }
      else if (recipe.coneRange) assert.equal(shots.length,0);
      else {
        assert.ok(shots.length > 0,id);
        if (id === 'wpn_plasma_cone_s') assert.equal(shots.length,5);
        presenter._syncBolts(shots,1,null,1/60);
        assert.equal(presenter.projectileSample.byId.get(shots[0].id).recipe.variant,recipe.variant);
        presenter._syncBolts([],1,null,1/60);
        presenter.ribbons.update(.5,null);
        assert.equal(presenter.ribbons.live,0);
      }
    } finally { presenter.dispose(); }
  }
});

test('a refired projectile id detaches the old wake even before the next despawn frame', () => {
  const first = fittedFire('wpn_pulse_laser_s');
  const next = fittedFire('wpn_pulse_laser_s',1,120);
  const presenter = new WeaponVfxPresenter({state:first.state});
  try {
    const id = first.shots[0].id;
    assert.equal(next.shots[0].id,id);
    presenter._syncBolts(first.shots,1,null,1/60);
    const pool = presenter.ribbons, old = pool.byEntity.get(id);
    presenter._syncBolts(next.shots,1,null,1/60);
    const current = pool.byEntity.get(id);
    assert.notEqual(current,old);
    assert.ok(pool.lingerAge[old] > 0);
    assert.equal(pool.histLen[current],1);
    assert.ok(Math.abs(pool.hist[current*pool.segments*3]-next.shots[0].pos.x)<.001);
  } finally { presenter.dispose(); }
});

import { audio } from '../src/audio/audioSystem.js';

test('paired discharges share a decay, preserve attacks and cap slower tails at three', () => {
  const {state, fires} = fittedFire('wpn_pulse_laser_s',2);
  const voices = [], released = [];
  const mixer = Object.assign(Object.create(audio), {
    state, rt:{voices,ctx:{currentTime:1}},
    play(recipeId) { const voice = {recipeId}; voices.push(voice); return voice; },
    _maybeChargeWhine(){},
    _fadeOutVoice(v,when){released.push([v,when]);},
  });
  for (const p of fires) mixer._onFire(p);
  const firstPair = voices[0];
  for (const p of fires) mixer._onFire(p);
  assert.equal(released[1][0],firstPair);
  const oldest = voices[0];
  assert.equal(voices.length,1);
  assert.equal(released.length,3);
  assert.ok(released.every(([,when]) => when > 1));
  for (let i=0; i<3; i++) {
    mixer.rt.ctx.currentTime += .08;
    mixer._onFire(fires[0]);
  }
  assert.equal(voices.length,3);
  assert.equal(released[3][0],oldest);
});

test('equipped cooker, prism and viscosity field use the sustained ray or placed body', () => {
  const cooker = fittedFire('wpn_thermal_cooker');
  assert.equal(cooker.state.emergent.ray.weaponId,'wpn_thermal_cooker');
  cooker.fire(false);
  assert.equal(cooker.state.emergent.ray,null);
  for (const [id, key] of [['tool_hardlight_prism','prisms'], ['tool_viscosity_field','fields']]) {
    const {state, shots, fires} = fittedFire(id);
    assert.equal(state.emergent[key].length,1);
    assert.equal(fires[0].weaponId,id);
    assert.equal(shots.length,0);
  }
});

test('a fitted beam firing away from a live target reaches its endpoint without hit feedback', () => {
  const {state, target, fight, bus, fires} = fittedFire('wpn_beam_laser_m',1,200);
  const beam = state.combat.beams[0];
  assert.ok(beam.from.x > target.pos.x && beam.to.x > beam.from.x);
  const damage = [];
  bus.on('combat:damage', p => damage.push(p.targetId));
  fight._applyBeamDamage(state);
  assert.deepEqual(damage,[]);
  assert.equal(beam.contactId,undefined);
  assert.equal(beam.to.x,fires[0].to.x);
});

test('five fitted plasma pellets share one victim sound for 50 ms', () => {
  const {state, shots, target, fight, bus} = fittedFire('wpn_plasma_cone_s');
  let now = 100;
  const heard = [];
  const mixer = Object.assign(Object.create(audio), {
    state, rt:{}, _wallClockMs:()=>now, play(id){heard.push(id);},
  });
  bus.on('combat:damage', p => mixer._onDamage(p));
  for (const shot of shots) {
    assert.ok(fight.onHit({...shot.data,ownerId:shot.ownerId,targetId:target.id,pos:target.pos}).ok);
    now += 12;
  }
  assert.equal(heard.length,1);
  const shot = shots[0];
  assert.ok(fight.onHit({...shot.data,ownerId:shot.ownerId,targetId:target.id,pos:target.pos}).ok);
  assert.equal(heard.length,2);
});
