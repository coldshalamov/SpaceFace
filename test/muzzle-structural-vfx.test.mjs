import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { fittedGunSocketName } from '../src/data/playerGunMounts.js';
import { FragmentBursts } from '../src/render/vfx/fragmentBursts.js';
import { resolveVfxAccessibilityProfile } from '../src/render/vfxAccessibility.js';
import { EXPLOSION_SCHEDULES } from '../src/render/combat/phasedExplosions.js';
import { vfx } from '../src/render/vfx.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import {
  BOLT_HUE_WARM,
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

for (const fitted of [false, true]) {
  test(`two simultaneous mounted Pulses follow their own ${fitted ? 'drawn tips' : 'launch points without tip sockets'}`, () => {
    const { player, state, fires, shots } = fittedFire('wpn_pulse_laser_s', 2);
    assert.equal(fires.length, 2);
    assert.equal(shots.length, 2);
    const mesh = new THREE.Group();
    mesh.userData.presentationOccupantGeneration = fires[0].ownerGeneration;
    state.render = { meshes: new Map([[player.id, mesh]]) };
    // Socket queries return world coordinates. A generic nose exists even
    // when the two fitted muzzle sockets haven't been built yet.
    const baseX = fitted ? 2048 : 0, baseZ = fitted ? -4096 : 0;
    const tips = new Map(fires.map((p, i) => [
      fittedGunSocketName(p.hardpointIdx),
      new THREE.Vector3(p.origin.x + 0.65, 1.2, p.origin.z + (i ? 0.4 : -0.4)),
    ]));
    assert.equal(tips.size, 2);
    const helpers = {
      socketWorldPose: (id, name) => {
        if (name === WEAPON_SOCKET_NAME) return { x: 2, y: 0, z: 18 };
        const tip = fitted && id === player.id && tips.get(name);
        return tip ? { x: baseX + tip.x, y: tip.y, z: baseZ + tip.z } : null;
      },
      socketWorldPos: () => ({ x: 2, z: 18 }),
    };
    const presenter = new WeaponVfxPresenter({ scene: new THREE.Scene(), state, helpers,
      toLocalXZ: (x, z, out) => Object.assign(out || {}, { x: x - baseX, z: z - baseZ }) });
    const system = Object.assign(Object.create(vfx), {
      state, helpers, _scene: {}, _burst: 1, _weaponPresenter: presenter,
      _ent: () => player, _ensurePowerFx: () => null,
      _muzzleProfile: () => ({ lane: 'energy', sizeMul: 1 }), _emitBallisticMuzzleExhaust() {},
    });
    try {
      for (const p of fires) system._onFire(p);
      for (const x of [0, 2, 3]) {
        mesh.position.x = x;
        mesh.rotation.y = x * 0.25;
        presenter.discharges.update(0.01, presenter._dischargePoseResolver, presenter._a11y());
        const live = presenter.discharges.slots.filter(s => s.alive);
        assert.equal(live.length, 2);
        assert.equal(new Set(live.map(s => s.hardpoint)).size, 2);
        for (const slot of live) {
          const p = fires.find(p => p.hardpointIdx === slot.hardpoint);
          const tip = fitted ? tips.get(fittedGunSocketName(p.hardpointIdx)).clone()
            : new THREE.Vector3(p.origin.x, 0, p.origin.z);
          const world = mesh.localToWorld(tip);
          assert.ok(Math.hypot(slot.x - world.x, slot.z - world.z) < .001, JSON.stringify({ slot, world, p }));
          if (fitted) assert.ok(Math.abs(slot.y - world.y) < .001);
          assert.ok(Math.abs(slot.angle + mesh.rotation.y - p.dir) < .001);
        }
      }
    } finally { presenter.dispose(); }
  });
}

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

/** One real shot from each side's Pulse, with the discharge rows, haze, light and sparks it makes. */
function shotPicture(team, settings, weaponId = 'wpn_pulse_laser_s') {
  const scene = new THREE.Scene();
  const pool = createGpuParticlePool(scene, { fragments: true });
  const owner = { id: 7, team, vel: { x: 90, z: 0 } };
  const state = { playerId: 1, settings, entities: new Map([[7, owner]]), entityList: [], render: { meshes: new Map() } };
  const presenter = new WeaponVfxPresenter({ scene, state });
  const rows = [], lights = [], shards = [];
  const add = presenter.discharges.batch.add.bind(presenter.discharges.batch);
  presenter.discharges.batch.add = row => { rows.push(Array.from(row)); return add(row); };
  presenter.lights.spawn = spec => { lights.push(spec.color); };
  pool.spawnShard = (...args) => { shards.push(args); return 0; };
  try {
    presenter.handleFire({ weaponId, ownerId: 7 }, { x: 0, z: 0 }, 0, {});
    const slot = presenter.discharges.slots.find(s => s.alive);
    const life = slot.life, opacity = slot.opacity;
    presenter.discharges.update(0.03, null, presenter._a11y());
    return { rows, lights, shards, haze: presenter.distortion.live, life, opacity };
  } finally { presenter.dispose(); pool.dispose(); }
}

test('a hostile Pulse spits light in the colour of its own bolt and bends no air round the hull', () => {
  const settings = { video: {}, accessibility: {} };
  const hostile = shotPicture(1, settings), friend = shotPicture(2, settings);
  assert.ok(hostile.rows.length > 0 && hostile.rows.length === friend.rows.length, 'the same strips, so no extra drawing');
  for (const row of hostile.rows) assert.ok(row[12] > row[13] * 2 && row[13] > row[14], 'the tongue is hot orange like the bolt');
  for (const row of friend.rows) assert.ok(row[14] > row[12], 'a friendly Pulse keeps its cool aperture');
  assert.equal(hostile.haze, 0);
  assert.equal(friend.haze, 1);
  assert.deepEqual(hostile.lights, [BOLT_HUE_WARM.sheath]);
  assert.ok(hostile.life <= 0.12);
  assert.ok(hostile.shards.length > 0 && hostile.shards.length <= 8);
  for (const s of hostile.shards) {
    assert.ok(s[6] <= 0.1, 'sparks die with the flash');
    assert.ok(s[3] > 90, 'sparks leave ahead of the ship that is already moving');
    assert.ok(s[12] > s[14], 'and cool to the bolt colour');
  }
  const quiet = shotPicture(1, { video: {}, accessibility: { flashReduce: true } });
  assert.ok(quiet.opacity < hostile.opacity * 0.5, 'reduced flash still dims it');
});

test('a small gun leaves no smoke; a heavy bore breathes a little, dark and quick', () => {
  const spawned = (weaponId, team = 0) => {
    const system = Object.create(vfx);
    const owner = { id: 'ship', rot: 0, team, vel: { x: 100, z: 0 } };
    system._scene = {}; system._burst = 1; system._ent = () => owner;
    system._dirAngle = () => 0;
    system._entityMeshMeta = () => null; system.state = { settings: {} };
    system._weaponPresenter = { handleFire() { return true; } };
    const out = [];
    system._spawnSprite = (kind, x, y, z, life, size0, size1, op0, op1, color, vx, vz, aspect) => {
      out.push({ kind, x, life, size: size1, length: size1 * aspect, color, vx });
    };
    system._onFire({ weaponId, ownerId: 'ship', origin: { x: 4, z: 2 }, dir: { x: 1, z: 0 } });
    return out;
  };
  for (const id of ['wpn_autocannon_s', 'wpn_autocannon_m', 'wpn_flak_turret_s']) {
    const [slit, ...rest] = spawned(id);
    assert.equal(rest.length, 0, `${id} makes one slit and no smoke`);
    assert.ok(slit.life <= 0.1 && slit.length <= 4);
    assert.ok(slit.x - 4 >= slit.length / 2 - 1e-9, 'it stands ahead of the bore, not over the hull');
    assert.ok(slit.vx >= 100, 'it keeps up with the ship');
    assert.notEqual(slit.color, '#ffffff');
  }
  assert.equal(spawned('wpn_autocannon_s', 1)[0].color, BOLT_HUE_WARM.core);
  for (const id of ['wpn_railgun_m', 'wpn_siege_lance_l', 'wpn_concussion_cannon_m']) {
    const smoke = spawned(id).slice(1);
    assert.ok(smoke.length >= 2, `${id} still smokes`);
    for (const puff of smoke) {
      assert.ok(puff.life <= 0.25 && puff.size <= 1.5 && puff.vx > 100);
      assert.ok(parseInt(puff.color.slice(1, 3), 16) < 0x20, 'dark, never grey');
    }
  }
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
    const settings = {
      video: { motionReduce: !reduced },
      accessibility: { flashReduce: !reduced },
    };
    system.state = { settings };
    system.bus = { emit: () => {} };
    system._flashLight = () => {};
    system._tableVfxCulled = () => false;
    system._toLocalXZ = (x, z) => ({ x, z });

    // Count the submissions accepted by the fragment owner, after pruning.
    let cues;
    const fragments = Object.create(FragmentBursts.prototype);
    system._leanEffects = fragments.pool = {
      families: { shard: { highWater: 0 }, streak: { highWater: 0 }, metal: {} },
      fragments, advance() {},
      spawnEmber() { cues.embers++; },
      spawnFragment() { cues.embers++; return 0; },
    };
    system._commitLeanEffects = () => {};
    system._spawnSprite = () => { cues.sprites++; };
    system._spawnProjectileTrailStreak = () => { cues.streaks++; };
    system._explosionRupture = { emitPhase: () => { cues.ruptures++; return true; } };
    const emit = phase => {
      cues = { sprites: 0, streaks: 0, embers: 0, ruptures: 0 };
      system._emitExplosionPhase(phase, {
        classId,
        serial: 73,
        x: 0,
        z: 0,
        radius: classId === 'capital' ? 15 : 8,
        dirX: 0.92,
        dirZ: 0.38,
        combustible: true,
        sourceType: 'ship',
        cause: 'generic',
      });
      return cues;
    };

    // Explosion births precede the transient matter tick. Toggle in both
    // directions and compare that very first ignition with the next frame.
    const tick = () => system._updateTransientMatter(0, {}, null, resolveVfxAccessibilityProfile(settings));
    tick();
    assert.equal(fragments.reduced, !reduced);
    settings.video.motionReduce = settings.accessibility.flashReduce = reduced;
    const first = emit('ignition');
    tick();
    const phases = new Map();
    for (const event of EXPLOSION_SCHEDULES[classId].events) phases.set(event.phase, emit(event.phase));
    assert.deepEqual(first, phases.get('ignition'), `${classId} ignition lagged the accessibility change`);
    return phases;
  };

  for (const classId of ['ordinary', 'capital']) {
    const normal = runClass(classId, false);
    const reduced = runClass(classId, true);
    assert.ok(reduced.get('ignition').embers < normal.get('ignition').embers,
      `${classId} reduced ignition must submit fewer hot edges`);
    let normalTotal = 0;
    let reducedTotal = 0;
    for (const event of EXPLOSION_SCHEDULES[classId].events) {
      const phase = event.phase;
      const normalCount = Object.values(normal.get(phase)).reduce((sum, count) => sum + count, 0);
      const reducedCount = Object.values(reduced.get(phase)).reduce((sum, count) => sum + count, 0);
      // FX-41 deleted the inert legacy beats: pressure (thermal-atlas owned) and
      // capital breakup emit no sprite/streak/ember/rupture cue here by design.
      if (phase !== 'pressure' && phase !== 'breakup') {
        assert.ok(normalCount > 0, `${classId}/${phase} must emit a presentation cue`);
        assert.ok(reducedCount > 0, `${classId}/${phase} must retain a useful reduced-mode cue`);
      }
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
