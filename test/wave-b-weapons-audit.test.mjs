// Wave B verification against build_map "Flight and combat decisions" + fh2.refvid.01/02:
// 1) Gunner's Drum adds exactly ONE projectile every fifth eligible discharge (multi-root vols too).
// 2) Sustained ordinary player fire is free (heat + capacitor), but guided ordnance, deployables
//    and the projectile specials that carry deployment energy (Singularity Mortar, Debris Orbit)
//    still pay. Directed-utility shots follow the ordinary rule (refvid-01 table). NPCs unchanged.
// 3) Lead/turret prediction speed must EXACTLY equal spawned projectile speed for Accelerator
//    (ships.js mount scaling) and for Overclock (temporary spawn multiplier), separately and combined.
import assert from 'node:assert/strict';
import test from 'node:test';

import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { createRunState } from '../src/core/runState.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_TAP_RECORD_KIND } from '../src/data/swarmMods.js';
import { WEAPONS } from '../src/data/weapons.js';
import { createSimulation } from '../src/core/sim.js';
import { ships, makeShipEntitySpec, fittingsFromDefaultModules } from '../src/systems/ships.js';
import { launchVelocity, weapons } from '../src/systems/weapons.js';

const DEF = new Map(WEAPONS.map((w) => [w.id, w]));
const defOf = (id) => DEF.get(id);

function makeSys({ nodes = [], overclock = false } = {}) {
  const events = [];
  const sys = Object.create(weapons);
  sys._byId = DEF;
  sys._beamFiring = new Set();
  sys._beamFiringPrev = new Set();
  sys._beamActiveMeta = new Map();
  sys._opticFamilies = new Map();
  sys._attackLive = new Map();
  sys._rng = () => 0.5;
  sys.bus = { emit(name, payload) { events.push({ name, payload }); } };
  const state = {
    playerId: 1,
    simTime: 10,
    tick: 7,
    mode: 'flight',
    settings: { gameplay: { controlScheme: 'classic' } },
    input: { fire: true },
    player: { pilot: { nodes: [...nodes] } },
    combat: { beams: [] },
    entities: new Map(),
  };
  if (overclock) state.run = { telemetry: { overclockUntil: 10 + 3 }, pilot: { nodes: [...nodes] } };
  sys.state = state;
  const player = {
    id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0,
    cap: 100, radius: 10, mass: 50, data: { weapons: [], combat: {} },
  };
  state.entities.set(1, player);
  return { sys, state, player, events };
}

function projectileMount(id, overrides = {}) {
  const def = defOf(id);
  return {
    defId: id, slotIndex: 0, energyCost: def.energyCost, rof: def.rof, dmg: def.dmg,
    projSpeed: def.projSpeed, range: def.range, tracking: def.tracking,
    heat: def.heatPerShot || def.heatPerSec || 0, heatMax: def.heatMax || 100, heatDissip: def.heatDissip,
    spread: def.spreadDeg || 0, gimbalArc: 10, facingAngle: 0, _cooldown: 0, _heat: 0,
    ...overrides,
  };
}

// ---------- 1. Drum ----------

function drumHarness({ nodes = ['gunner_drum'], specFor = null } = {}) {
  const h = makeSys({ nodes });
  const spawns = [];
  h.sys._spawnProjectile = (e, w, def, dir, tgt, isMissile, state, opts) => {
    spawns.push({ mount: w, dir, isMissile, opts });
  };
  h.sys._attackSpecFor = specFor || (() => null);
  return { ...h, spawns };
}

function fireTimes(h, id, mount, count, { isPlayer = true, entity = null, cap = 100 } = {}) {
  const def = defOf(id);
  const e = entity || h.player;
  for (let i = 0; i < count; i++) {
    mount._cooldown = 0;
    h.sys._serviceProjectileWeapon(e, mount, def, isPlayer, cap, 1 / 60, h.state, 0, null);
  }
}

function heldShots(id, ticks, hairTriggerTick = -1) {
  const { sys, state, player, spawns } = drumHarness({ nodes: [] });
  player.cap = 0;
  player.data.weapons = [projectileMount(id, { _heat: 100, _lockUntil: 999 })];
  sys.helpers = { getEntity: key => state.entities.get(key) };
  sys._tickLock = sys._publishIncomingLock = () => {};
  if (hairTriggerTick >= 0) {
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 });
    state.run.phase = 'active';
    state.run.wave = 1;
  }
  const fired = [];
  for (let tick = 0; tick < ticks; tick++) {
    state.tick = tick;
    state.simTime = tick / 60;
    if (tick === hairTriggerTick) {
      state.run.modifiers = [{ kind: SWARM_TAP_RECORD_KIND, offerId: 'hair_trigger', wave: 1 }];
    }
    sys._tickPlayerWeaponsOnly(1 / 60, state);
    const before = spawns.length;
    sys._serviceShip(player, true, true, 1 / 60, state, 0, null);
    if (spawns.length > before) fired.push(tick);
  }
  return fired;
}

test('30 seconds of held fire sustain fitted rates at zero cap and carry fractional recovery', () => {
  for (const [id, count] of [['wpn_pulse_laser_s', 225], ['wpn_autocannon_s', 120], ['wpn_concussion_cannon_s', 45]]) {
    assert.equal(heldShots(id, 1800).length, count, id);
    assert.equal(heldShots(id, 1800, 0).length, count * 2, id + ' with Hair Trigger');
  }
  assert.deepEqual(heldShots('wpn_autocannon_s', 31, 0), [0, 8, 15, 23, 30]);
  // Five of fifteen ticks are earned. Doubling the rate leaves five more ticks.
  assert.deepEqual(heldShots('wpn_autocannon_s', 26, 6), [0, 10, 18, 25]);
});

test('Rope presses do not interrupt a held gun, its spin-up or a beam in either mode', () => {
  for (const swarm of [false, true]) {
    const { sys, state, player, spawns } = drumHarness({ nodes: ['gunner_spin_up'] });
    if (swarm) state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 });
    player.cap = 0;
    player.flags = {};
    state.entityList = [player];
    player.data.weapons = [projectileMount('wpn_pulse_laser_s'), projectileMount('wpn_beam_laser_m')];
    sys.helpers = { getEntity: key => state.entities.get(key) };
    const fired = [];
    for (let tick = 0; tick <= 16; tick++) {
      state.tick = tick;
      state.simTime = tick / 60;
      state.input.actions = { tetherFire: tick === 8 };
      const before = spawns.length;
      sys._runWeaponsNpcQuietIdle(1 / 60, state);
      if (spawns.length > before) fired.push(tick);
      assert.equal(state.combat.beams.length, 1, 'the beam stays lit on the latch tick');
      if (!swarm) assert.ok(Math.abs(player.data.gunnerSpinHeldS - (tick + 1) / 60) < 1e-8);
    }
    assert.deepEqual(fired, [0, 8, 16]);
    assert.equal(player.cap, 0);
    state.input.fire = false;
    sys._runWeaponsNpcQuietIdle(1 / 60, state);
    assert.equal(player.data._triggerHeld, false);
    if (!swarm) assert.equal(player.data.gunnerSpinHeldS, 0);
    assert.equal(state.combat.beams.length, 0);
  }
});

test('a manual beam still fires against its gimbal stop with a tether target behind it', () => {
  const { sys, player, state } = makeSys();
  const id = 'wpn_beam_laser_m';
  const gate = { target: { pos: { x: -100, z: 0 } }, tolRad: 0.01 };
  sys._serviceBeam(player, projectileMount(id, { gimbalArc: 0 }), defOf(id), true, 0, 1 / 60, state, 0, null, gate);
  assert.equal(state.combat.beams.length, 1);
});

test('a stat refresh preserves earned Drum shots and recovery only on the same fitted gun', () => {
  const id = 'wpn_pulse_laser_s';
  const fittings = fittingsFromDefaultModules('ship_kestrel', [id]);
  const slot = fittings.indexOf(id);
  const owned = { defId: 'ship_kestrel', fittings, fittedInstances: { [slot]: { defId: id, instanceId: 'mi_a' } } };
  const state = createGameState(77);
  state.player.ownedShips = [owned];
  state.player.activeShipIndex = 0;
  const entity = { ...makeShipEntitySpec(owned.defId, { isPlayer: true, fittings }), id: 1, alive: true };
  state.playerId = entity.id;
  state.entities.set(entity.id, entity);
  const owner = Object.assign(Object.create(ships), { state });
  const refresh = () => owner.recomputeEntity(entity.id, fittings, { quiet: true });
  refresh();
  const h = drumHarness();
  fireTimes(h, id, entity.data.weapons[0], 4, { entity });
  const remaining = entity.data.weapons[0]._cooldown;
  assert.ok(remaining > 0);
  refresh();
  assert.equal(entity.data.weapons[0]._cooldown, remaining);
  fireTimes(h, id, entity.data.weapons[0], 1, { entity });
  assert.equal(h.spawns.length, 6);
  owned.fittedInstances[slot].instanceId = 'mi_b';
  refresh();
  assert.equal(entity.data.weapons[0]._cooldown, 0);
  assert.equal(entity.data.weapons[0]._drumShots ?? 0, 0);
});

test('drum: single-mount gun gains exactly +1 projectile on the 5th and 10th discharge', () => {
  const h = drumHarness();
  const mount = projectileMount('wpn_pulse_laser_s');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 4);
  assert.equal(h.spawns.length, 4, 'no bonus before the fifth shot');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 1);
  assert.equal(h.spawns.length, 6, 'fifth discharge adds exactly one projectile');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 5);
  assert.equal(h.spawns.length, 12, 'ten discharges = 10 + 2 bonus');
  assert.equal(mount._drumShots, 10);
});

test('drum: no pilot node means no bonus projectiles', () => {
  const h = drumHarness({ nodes: [] });
  const mount = projectileMount('wpn_pulse_laser_s');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 10);
  assert.equal(h.spawns.length, 10);
});

test('drum: the fifth discharge of a 3-root parallel volley adds ONE central round, not a whole volley', () => {
  const spec = compileAttackSpec({ weapon: defOf('wpn_pulse_laser_s'), modifiers: [['mod_twin_mount', 2]] }).spec;
  const h = drumHarness({ specFor: () => spec });
  const mount = projectileMount('wpn_pulse_laser_s');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 4);
  assert.equal(h.spawns.length, 12, 'four 3-root discharges');
  fireTimes(h, 'wpn_pulse_laser_s', mount, 1);
  assert.equal(h.spawns.length, 16, 'fifth discharge: 3 roots + exactly 1 drum round (was 3+3)');
  const bonus = h.spawns.at(-1);
  assert.equal(bonus.opts?.lateralWu, 0, 'the drum round duplicates the central lane');
  const central = h.spawns.slice(12, 15).find(round => round.opts.lateralWu === 0);
  assert.notEqual(bonus.opts.liveRuntime.visitedTargets, central.opts.liveRuntime.visitedTargets);
  assert.notEqual(bonus.opts.liveRuntime.remaining, central.opts.liveRuntime.remaining);
  fireTimes(h, 'wpn_pulse_laser_s', mount, 5);
  assert.equal(h.spawns.length, 32, 'ten discharges = 30 roots + 2 drum rounds');
});

test('drum: the fifth discharge of a 5-root fan adds ONE central round, not five', () => {
  const base = compileAttackSpec({ weapon: defOf('wpn_plasma_cone_s'), modifiers: [] }).spec;
  // armoryVolleySpecView (weapons.js) rides the def's declared fan onto the compiled emitter.
  const spec = { ...base, emitter: { ...base.emitter, rootCount: 5, spreadDeg: 44 } };
  const h = drumHarness({ specFor: () => spec });
  const mount = projectileMount('wpn_plasma_cone_s');
  fireTimes(h, 'wpn_plasma_cone_s', mount, 10);
  assert.equal(h.spawns.length, 52, 'ten 5-root fans: 50 + exactly 2 drum rounds (was 60)');
});

test('drum: counter is per mount', () => {
  const h = drumHarness();
  const a = projectileMount('wpn_pulse_laser_s');
  const b = projectileMount('wpn_pulse_laser_s', { slotIndex: 1 });
  fireTimes(h, 'wpn_pulse_laser_s', a, 5);
  fireTimes(h, 'wpn_pulse_laser_s', b, 5);
  assert.equal(h.spawns.filter((s) => s.mount === a).length, 6);
  assert.equal(h.spawns.filter((s) => s.mount === b).length, 6, 'second mount earns its own fifth-shot round');
});

test('drum: flame cone and missiles never gain a drum projectile', () => {
  const h = drumHarness();
  let coneEmits = 0;
  h.sys._emitWeaponCone = () => { coneEmits += 1; };
  fireTimes(h, 'wpn_flamethrower_s', projectileMount('wpn_flamethrower_s'), 5);
  assert.equal(coneEmits, 5);
  assert.equal(h.spawns.length, 0, 'cone path spawns no projectiles and no drum round');
  const tgt = { id: 99, alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 } };
  const missile = projectileMount('wpn_missile_rack_m');
  for (let i = 0; i < 5; i++) h.sys._emitProjectileVolley(h.player, missile, defOf('wpn_missile_rack_m'), 0, tgt, true, h.state, null);
  assert.equal(h.spawns.length, 5, 'missile volleys never duplicate');
});

test('Drum cannot replicate special fields and Accelerators never change ordnance travel', () => {
  for (const id of ['wpn_singularity_mortar_m','wpn_debris_orbit_s','wpn_gravity_marker_s','wpn_momentum_sink_s']) {
    const h = drumHarness();
    fireTimes(h,id,projectileMount(id),5);
    assert.equal(h.spawns.length,5,id);
  }
  for (const id of ['wpn_missile_rack_m','wpn_vector_mine_m','wpn_singularity_mortar_m','wpn_debris_orbit_s']) {
    const h = makeSys({overclock:true});
    const ship = makeShipEntitySpec('ship_hornet', {
      isPlayer:true, fittings:fittingsFromDefaultModules('ship_hornet',[id,'mod_thermal_sink_s']),
    });
    const mount = ship.data.weapons.find(m=>m.defId === id);
    assert.ok(mount,id);
    assert.ok(ship.data.derived.weaponProjSpeedMult > 1, 'requires a fitted accelerator');
    assert.equal(mount.projSpeed,defOf(id).projSpeed,id);
    h.player.data.weapons = [mount];
    assert.equal(h.sys._playerProjectileSpeed(h.player),mount.projSpeed,id);
  }
});

test('manual fire at an out-of-arc target still fires along the nearest legal turret bearing', () => {
  const h = drumHarness();
  const id = 'wpn_flak_turret_s';
  const mount = projectileMount(id,{facing:'turret',gimbalArc:Math.PI/2});
  h.sys._serviceProjectileWeapon(h.player,mount,defOf(id),true,0,1/60,h.state,Math.PI/2,null);
  assert.equal(h.spawns.length,1);
  assert.ok(Math.abs(h.spawns[0].dir-Math.PI/4)<1e-6);
});

// ---------- 2. Who pays energy? ----------

test('energy table: ordinary + directed-utility player guns fire free at zero capacitor; guided/deploy/specials pay', (t) => {
  const FREE = [
    ['wpn_pulse_laser_s', 'ordinary'], ['wpn_autocannon_s', 'ordinary'],
    ['wpn_concussion_cannon_s', 'ordinary'], ['wpn_bank_stream_m', 'ordinary'],
    ['wpn_railgun_m', 'ordinary-spinal'], ['wpn_siege_lance_l', 'ordinary-spinal'],
    ['wpn_plasma_cannon_m', 'ordinary'], ['wpn_flamethrower_s', 'ordinary-cone'],
    ['wpn_plasma_cone_s', 'ordinary-fan'], ['wpn_disc_launcher_m', 'ordinary'],
    ['wpn_glaive_s', 'ordinary'], ['wpn_flak_turret_s', 'manual-turret'],
    ['wpn_snarl_s', 'directed-utility'], ['wpn_emp_disruptor_m', 'directed-utility'],
    ['wpn_gravity_marker_s', 'directed-utility'], ['wpn_momentum_sink_s', 'directed-utility'],
    ['wpn_inertial_shunt_s', 'directed-utility'], ['wpn_rcs_disruptor_m', 'directed-utility'],
    ['wpn_tumbler_m', 'directed-utility'],
  ];
  const PAY_AT_ZERO = [
    ['wpn_singularity_mortar_m', 'special-field (mortarShell)'],
    ['wpn_debris_orbit_s', 'special-field (debrisOrbit)'],
    ['wpn_missile_rack_m', 'guided'], ['wpn_micro_barrage_m', 'guided'], ['wpn_torpedo_l', 'guided'],
    ['unique_nestbreaker_rack', 'guided-unique'],
  ];
  const rows = [];
  const probeProjectile = (id, kind, capLeft) => {
    const h = makeSys();
    h.player.data.weapons = [];
    let fired = 0;
    h.sys._emitProjectileVolley = () => { fired += 1; };
    h.sys._emitWeaponCone = () => { fired += 1; };
    const def = defOf(id);
    const mount = projectileMount(id);
    h.sys._serviceProjectileWeapon(h.player, mount, def, true, capLeft, 1 / 60, h.state, 0, null);
    return { fired, capAfter: capLeft, mount, h };
  };
  for (const [id, kind] of FREE) {
    const r = probeProjectile(id, kind, 0);
    rows.push([id, kind, 'FREE', r.fired === 1 ? 'fired@cap0' : 'SILENT@cap0']);
    assert.equal(r.fired, 1, `${id} (${kind}) must fire sustained at zero capacitor, energyCost=${defOf(id).energyCost}`);
    assert.equal(r.mount._heat || 0, 0, `${id} accumulates no player heat`);
  }
  for (const [id, kind] of PAY_AT_ZERO) {
    const r = probeProjectile(id, kind, 0);
    rows.push([id, kind, 'PAYS', r.fired === 0 ? 'held@cap0' : 'FIRED@cap0']);
    assert.equal(r.fired, 0, `${id} (${kind}) must hold fire at zero capacitor`);
    const notices = r.h.events.filter(e => e.name === 'toast').map(e => e.payload.text);
    assert.deepEqual(notices, defOf(id).tracking === 'homing' ? [] : ['Ordnance recharging — keep firing'],
      `${id} only reports recovery when an otherwise valid shot is waiting`);
  }
  // Guided ordnance with a lock and charge: fires and pays exactly its launch cost.
  {
    const h = makeSys();
    let fired = 0;
    h.sys._emitProjectileVolley = () => { fired += 1; };
    h.player.data.combat = { lockTarget: 99, lockProgress: 1 };
    const tgt = { id: 99, alive: true, pos: { x: 100, z: 0 }, vel: { x: 0, z: 0 } };
    const mount = projectileMount('wpn_missile_rack_m');
    const after = h.sys._serviceProjectileWeapon(h.player, mount, defOf('wpn_missile_rack_m'), true, 100, 1 / 60, h.state, 0, tgt);
    rows.push(['wpn_missile_rack_m', 'guided-spend', `PAYS ${defOf('wpn_missile_rack_m').energyCost}`, `cap100->${after}`]);
    assert.equal(fired, 1);
    assert.equal(after, 100 - defOf('wpn_missile_rack_m').energyCost);
  }
  // Mortar with charge: fires the shell and pays its deployment cost.
  {
    const r = probeProjectile('wpn_singularity_mortar_m', 'special-field', 100);
    rows.push(['wpn_singularity_mortar_m', 'special-field-spend', `PAYS ${defOf('wpn_singularity_mortar_m').energyCost}`, `fired=${r.fired}`]);
    assert.equal(r.fired, 1);
  }
  // Deployables pay through the deploy path and hold at zero capacitor.
  for (const id of ['wpn_vector_mine_m', 'wpn_gravity_well_m']) {
    for (const cap of [0, 100]) {
      const h = makeSys();
      h.sys._countOwnerVectorMines = () => 0;
      let deployed = 0;
      h.sys._spawnVectorMine = () => { deployed += 1; };
      const mount = projectileMount(id);
      const after = h.sys._serviceDeployWeapon(h.player, mount, defOf(id), true, cap, h.state, 0);
      rows.push([id, 'deploy', `PAYS ${defOf(id).energyCost}`, `cap${cap}: deployed=${deployed} capAfter=${after}`]);
      if (cap === 0) assert.equal(deployed, 0, `${id} holds at zero capacitor`);
      else { assert.equal(deployed, 1); assert.equal(after, 100 - defOf(id).energyCost); }
    }
  }
  // Sustained player beams are ordinary fire: free at zero capacitor.
  for (const id of ['wpn_beam_laser_m', 'wpn_heavy_beam_l']) {
    const h = makeSys();
    const mount = projectileMount(id);
    const after = h.sys._serviceBeam(h.player, mount, defOf(id), true, 0, 1 / 60, h.state, 0, null, null);
    rows.push([id, 'beam', 'FREE', `beams=${h.state.combat.beams.length} capAfter=${after}`]);
    assert.equal(h.state.combat.beams.length, 1, `${id} beam cuts at zero capacitor`);
    assert.equal(after, 0);
  }
  // NPC controls: enemy guns keep paying and holding, free-fire never leaks to them.
  for (const id of ['wpn_pulse_laser_s', 'wpn_singularity_mortar_m']) {
    const h = makeSys();
    let fired = 0;
    h.sys._emitProjectileVolley = () => { fired += 1; };
    const npc = { id: 9, alive: true, type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: { weapons: [] } };
    h.sys._serviceProjectileWeapon(npc, projectileMount(id), defOf(id), false, 0, 1 / 60, h.state, 0, null);
    rows.push([id, 'NPC', 'PAYS (enemy law)', `fired=${fired}`]);
    assert.equal(fired, 0, `NPC ${id} still holds at zero capacitor`);
  }
  t.diagnostic('\n' + rows.map((r) => r.join(' | ')).join('\n'));
});

// ---------- 3. Lead speed == spawn speed ----------

function closestApproach(origin, angle, projSpeed, shooterVel, target) {
  const u = launchVelocity(angle, projSpeed, shooterVel);
  const rx = origin.x - target.pos.x, rz = origin.z - target.pos.z;
  const vx = u.x - target.vel.x, vz = u.z - target.vel.z;
  const v2 = vx * vx + vz * vz;
  const tt = v2 > 1e-12 ? Math.max(0, -(rx * vx + rz * vz) / v2) : 0;
  return Math.hypot(rx + vx * tt, rz + vz * tt);
}

function leadProbe({ mount, def, entity, isPlayer, state, sys, player }) {
  let leadSpeed = null;
  const realArc = weapons._arcadeMountAngle;
  sys._arcadeMountAngle = (e, w, tgt, speed) => { leadSpeed = speed; return realArc.call(sys, e, w, tgt, speed); };
  sys._attackSpecFor = () => null;
  const shots = [];
  let nextId = 5000;
  sys.helpers = {
    spawnGunBolt: (shot) => { shot.id = nextId++; shots.push(shot); return shot; },
    spawnEntity: (shot) => { shot.id = nextId++; shots.push(shot); return shot; },
    getEntity: (id) => state.entities.get(id) || null,
  };
  const tgt = { id: 77, alive: true, pos: { x: 160, z: 20 }, vel: { x: -10, z: 70 } };
  mount._cooldown = 0;
  sys._serviceProjectileWeapon(entity, mount, def, isPlayer, 1000, 1 / 60, state, 0, tgt);
  assert.equal(shots.length, 1, 'exactly one round spawned for the lead probe');
  const shot = shots[0];
  const spawnedSpeed = Math.hypot(shot.vel.x - 0, shot.vel.z - 0); // stationary shooter: aim-true vel magnitude == projSpeed
  const angle = Math.atan2(shot.vel.z, shot.vel.x);
  const miss = closestApproach({ x: shot.pos.x, z: shot.pos.z }, angle, spawnedSpeed, { x: 0, z: 0 }, tgt);
  return { leadSpeed, spawnedSpeed, miss, shot };
}

test('lead==spawn: unmodified and Accelerator-fitted guns (accelerator is one source via the mount)', () => {
  const base = makeSys();
  const pulseMount = projectileMount('wpn_pulse_laser_s');
  base.player.data.weapons = [pulseMount];
  const plain = leadProbe({ mount: pulseMount, def: defOf('wpn_pulse_laser_s'), entity: base.player, isPlayer: true, state: base.state, sys: base.sys, player: base.player });
  assert.equal(plain.leadSpeed, 480);
  assert.ok(Math.abs(plain.spawnedSpeed - plain.leadSpeed) < 1e-6, 'plain gun: lead speed == spawn speed');
  assert.ok(plain.miss < 1e-3, `plain lead meets the crossing target (miss ${plain.miss})`);
  assert.equal(base.sys._playerProjectileSpeed(base.player), plain.spawnedSpeed);

  // Live producer for the accelerator mount: ships.js stamps weaponProjSpeedMult onto the mount.
  const fitted = makeShipEntitySpec('ship_ironback', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_autocannon_m', 'mod_thermal_sink_m']),
  });
  const accMount = fitted.data.weapons[0];
  assert.equal(accMount.defId, 'wpn_autocannon_m');
  const gained = makeSys();
  gained.player.data.weapons = [accMount];
  const acc = leadProbe({ mount: accMount, def: defOf('wpn_autocannon_m'), entity: gained.player, isPlayer: true, state: gained.state, sys: gained.sys, player: gained.player });
  assert.ok(Math.abs(accMount.projSpeed / defOf('wpn_autocannon_m').projSpeed - 1.4) < 1e-9, 'accelerator mount carries x1.40');
  assert.ok(Math.abs(acc.spawnedSpeed - acc.leadSpeed) < 1e-6, 'accelerator gun: lead speed == spawn speed');
  assert.ok(Math.abs(acc.spawnedSpeed - accMount.projSpeed) < 1e-6);
  assert.ok(acc.miss < 1e-3, `accelerator lead meets the crossing target (miss ${acc.miss})`);
  assert.ok(Math.abs(gained.sys._playerProjectileSpeed(gained.player) - acc.spawnedSpeed) < 1e-6, 'tether-lead speed source agrees too');
});

test('lead==spawn: Overclock temporary speed is included in prediction (and beams reach further)', () => {
  const h = makeSys({ overclock: true });
  const mount = projectileMount('wpn_pulse_laser_s');
  h.player.data.weapons = [mount];
  const r = leadProbe({ mount, def: defOf('wpn_pulse_laser_s'), entity: h.player, isPlayer: true, state: h.state, sys: h.sys, player: h.player });
  assert.ok(Math.abs(r.spawnedSpeed - 480 * 1.35) < 1e-9, `spawn flies at overclock speed, got ${r.spawnedSpeed}`);
  assert.ok(Math.abs(r.leadSpeed - r.spawnedSpeed) < 1e-6, 'lead must be solved at the overclocked speed, not the base speed');
  assert.ok(r.miss < 1e-3, `overclock lead meets the crossing target (miss ${r.miss})`);
  assert.ok(Math.abs(h.sys._playerProjectileSpeed(h.player) - r.spawnedSpeed) < 1e-6, 'player projectile speed source includes overclock');

  // Combined: accelerator mount (x1.40) under overclock (x1.35).
  const fitted = makeShipEntitySpec('ship_ironback', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_autocannon_m', 'mod_thermal_sink_m']),
  });
  const accMount = fitted.data.weapons[0];
  const h2 = makeSys({ overclock: true });
  h2.player.data.weapons = [accMount];
  const r2 = leadProbe({ mount: accMount, def: defOf('wpn_autocannon_m'), entity: h2.player, isPlayer: true, state: h2.state, sys: h2.sys, player: h2.player });
  assert.ok(Math.abs(r2.spawnedSpeed - accMount.projSpeed * 1.35) < 1e-9);
  assert.ok(Math.abs(r2.leadSpeed - r2.spawnedSpeed) < 1e-6, 'accelerator + overclock: lead == spawn');
  assert.ok(r2.miss < 1e-3);

  // NPC control: the player's overclock never speeds enemy fire or its prediction.
  const h3 = makeSys({ overclock: true });
  const npc = { id: 9, alive: true, type: 'ship', team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: { weapons: [] } };
  const npcMount = makeShipEntitySpec('ship_kestrel', {
    isPlayer: false, fittings: fittingsFromDefaultModules('ship_kestrel', ['wpn_pulse_laser_s']),
  }).data.weapons.find(m => m.defId === 'wpn_pulse_laser_s');
  assert.ok(npcMount);
  const r3 = leadProbe({ mount: npcMount, def: defOf('wpn_pulse_laser_s'), entity: npc, isPlayer: false, state: h3.state, sys: h3.sys, player: h3.player });
  assert.equal(r3.leadSpeed, 320);
  assert.ok(Math.abs(r3.spawnedSpeed - 320) < 1e-9, 'NPC spawn untouched by player overclock');

  // Beam reach under overclock extends by the same single-source factor.
  const hb = makeSys({ overclock: true });
  const beamMount = projectileMount('wpn_beam_laser_m');
  hb.sys._serviceBeam(hb.player, beamMount, defOf('wpn_beam_laser_m'), true, 0, 1 / 60, hb.state, 0, null, null);
  const beam = hb.state.combat.beams[0];
  assert.ok(beam, 'beam emitted');
  const reach = Math.hypot(beam.to.x - beam.from.x, beam.to.z - beam.from.z);
  assert.ok(Math.abs(reach - beamMount.range * 1.35) < 1e-9, `beam reach under overclock = range x1.35, got ${reach}`);
});

// ---------- fh2-refvid-02 leftovers: Drum on beams/flame, beam accelerator reach ----------

test('drum: a maintained beam deals 20% more direct damage while firing, player only', () => {
  const beamDamage = (nodes, playerSide = true) => {
    const h = makeSys({ nodes });
    if (!playerSide) h.state.playerId = 99;
    h.sys._serviceBeam(h.player, projectileMount('wpn_beam_laser_m'), defOf('wpn_beam_laser_m'), true, 100, 1 / 60, h.state, 0, null, null);
    assert.equal(h.state.combat.beams.length, 1, 'beam emitted');
    return h.state.combat.beams[0].dpsThisTick;
  };
  const plain = beamDamage([]);
  const drum = beamDamage(['gunner_drum']);
  assert.ok(Math.abs(drum - plain * 1.2) < 1e-9, `drum beam ${drum} vs plain ${plain} x1.2`);
  const npc = beamDamage(['gunner_drum'], false);
  assert.equal(npc, plain, 'an NPC beam never gains the player node bonus');
});

test('drum: a continuous flame cone deals 20% more direct damage, and no extra round', () => {
  const coneDamage = (nodes) => {
    const sim = createSimulation({ seed: 19, systems: [weapons] });
    try {
      const pilot = sim.spawn({ type: 'ship', team: 0, radius: 8, pos: { x: 0, z: 0 } });
      sim.state.playerId = pilot.id;
      sim.state.player = { pilot: { nodes: [...nodes] } };
      const target = sim.spawn({ type: 'ship', team: 1, collides: true, pos: { x: 75, z: 0 }, radius: 4, mass: 5, hull: 100, hullMax: 100 });
      const host = sim.registry.get('weapons');
      const def = defOf('wpn_flamethrower_s');
      const before = target.hull;
      host._emitWeaponCone(pilot, { defId: def.id, dmg: def.dmg }, def, 0, sim.state);
      return before - target.hull;
    } finally { sim.dispose(); }
  };
  const plain = coneDamage([]);
  const drum = coneDamage(['gunner_drum']);
  assert.ok(plain > 0, `cone hurt the target (${plain})`);
  assert.ok(Math.abs(drum - plain * 1.2) < 1e-9, `drum cone ${drum} vs plain ${plain} x1.2`);
});

test('accelerator: beams gain half the speed pct as reach; projectile range and ordnance flight stay authored', () => {
  const beamSpec = makeShipEntitySpec('ship_ironback', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_ironback', ['wpn_beam_laser_m', 'mod_thermal_sink_s']),
  });
  const beam = beamSpec.data.weapons.find((m) => m.defId === 'wpn_beam_laser_m');
  assert.ok(beam, 'beam fitted');
  assert.equal(beam.range, 240 * 1.125, 'Accelerator S on a beam: +12.5% reach, not +25%');

  const pulseSpec = makeShipEntitySpec('ship_kestrel', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_kestrel', ['wpn_pulse_laser_s', 'mod_thermal_sink_s']),
  });
  const pulse = pulseSpec.data.weapons.find((m) => m.defId === 'wpn_pulse_laser_s');
  assert.ok(pulse, 'pulse fitted');
  assert.equal(pulse.projSpeed, 480 * 1.25, 'Accelerator S raises bolt speed a quarter');
  assert.equal(pulse.range, 320, 'a faster bolt crosses the same metres, never farther');

  const rackSpec = makeShipEntitySpec('ship_drifter', {
    isPlayer: true,
    fittings: fittingsFromDefaultModules('ship_drifter', ['wpn_missile_rack_m', 'mod_thermal_sink_m']),
  });
  const rack = rackSpec.data.weapons.find((m) => m.defId === 'wpn_missile_rack_m');
  assert.ok(rack, 'missile rack fitted');
  assert.equal(rack.projSpeed, defOf('wpn_missile_rack_m').projSpeed, 'guided ordnance keeps its authored flight under an Accelerator');
});
