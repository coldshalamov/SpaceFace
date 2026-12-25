import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { core } from '../src/core/coreSystem.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { primeCoreRows } from './helpers/primeCoreRows.js';
import { mulberry32FromContinuation } from '../src/core/rng.js';
import { consumePhysicsCommand, queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { composePlayerDriveAuthority } from '../src/core/flight/driveAuthority.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { STATUS_DEFS } from '../src/data/combatDefs.js';
import { WEAPONS } from '../src/data/weapons.js';
import { HAZARD_TOTEM_TAG } from '../src/data/hazardTotems.js';
import { combat } from '../src/systems/combat.js';
import { weapons, weaponBankReadiness } from '../src/systems/weapons.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { HAZARD_DISCHARGE_EVENT } from '../src/systems/hazardTotems.js';

const ID = 'status_ionized', GUN = 'wpn_flamethrower_s', DT = SIM_DT;

function firingWorld({ weaponId = GUN } = {}) {
  const state = createGameState(5029), bus = createBus(), helpers = {};
  state.mode = 'flight';
  const ctx = { state, bus, helpers, registry: { get() { return null; } } };
  Object.create(core).init(ctx);
  const gun = Object.create(weapons), fight = Object.create(combat);
  gun.init(ctx); fight.init(ctx);
  const spawn = (extra = {}) => helpers.spawnEntity({ type: 'ship', pos: { x: 0, z: 0 },
    radius: 6, mass: 12, hull: 400, hullMax: 400, cap: 10000, capMax: 10000, capRegen: 0,
    collides: true, team: 0, rot: 0,
    data: { weapons: [{ defId: weaponId, slotIndex: 0, heatMax: 1e9 }] }, ...extra });
  const ship = spawn();
  state.playerId = ship.id; ship.isPlayer = true;
  const runtime = (entity = ship) => ensureCombatant(state, entity, fight.kernel.catalog);
  const shock = (entity = ship) => fight.kernel.statuses.schedule(entity, runtime(entity),
    { id: ID, stacks: 1, applyTick: state.tick });
  const tick = (fire = true) => {
    primeCoreRows(state);
    state.input.fire = fire; state.input.aimAngle = 0;
    fight.kernel.prePhysics(DT);
    gun.update(DT, state); fight.update(DT, state);
    state.simTime += DT; state.tick++;
  };
  return { state, bus, gun, fight, ship, spawn, runtime, shock, tick };
}

test('D5: ionization lasts exactly 24 ticks and both existing readers honor the expiry boundary', () => {
  const def = STATUS_DEFS.find((row) => row.id === ID);
  assert.equal(def.durationTicks, 24);
  assert.equal(def.effects.weaponMisfireChance, 0.5);
  assert.equal(def.effects.thrustInputScale, 0.6);
  assert.equal(def.effects.multipliers.capRegen, 0.7, 'the pre-existing capacitor effect remains');
  const w = firingWorld();
  assert.equal(w.shock().ok, true);
  w.tick(false);
  const rt = w.runtime();
  assert.equal(rt.statuses[ID].expiresTick, 24);
  assert.equal(weaponBankReadiness(w.ship.data.weapons[0], rt, 23).misfireChance, 0.5);
  assert.equal(composePlayerDriveAuthority(null, rt, 23).forward, 0.6);
  assert.equal(weaponBankReadiness(w.ship.data.weapons[0], rt, 24).misfireChance, undefined);
  assert.equal(composePlayerDriveAuthority(null, rt, 24).forward, 1);
  while (w.state.tick <= 24) w.tick(false);
  assert.equal(rt.statuses[ID], undefined);
});

// Wave B (5fb64eb12f): the ionized shot-swallow is gone from player guns; NPC mounts keep
// the misfire law, so the seeded statistics live on the NPC shooter.
test('D5: 1000 seeded live NPC shot attempts misfire within five percentage points and draw once each', (t) => {
  const w = firingWorld();
  const npc = w.spawn({ team: 1, pos: { x: 70, z: 20 },
    data: { weapons: [{ defId: GUN, slotIndex: 0, heatMax: 1e9 }], intent: { fire: true, aimAngle: 0 } } });
  const before = w.state.rng.getState();
  const expectedRng = mulberry32FromContinuation(before);
  let expectedMisfires = 0;
  for (let i = 0; i < 1000; i++) if (expectedRng() < 0.5) expectedMisfires++;
  let fired = 0;
  w.bus.on('combat:fire', (event) => { if (event.ownerId === npc.id) fired++; });
  for (let tick = 0; tick < 6000; tick++) {
    if (tick % 18 === 0) w.shock(npc);
    w.tick(false);
  }
  const misfires = 1000 - fired;
  assert.equal(misfires, expectedMisfires, 'the exact seeded sequence decides the outcome');
  assert.ok(misfires >= 450 && misfires <= 550, `${misfires}/1000 misfires`);
  t.diagnostic(`${misfires}/1000 seeded attempts misfired (${misfires / 10} percent)`);
  assert.equal(w.state.rng.getState().draws - before.draws, 1000);
  assert.ok(Math.abs(npc.cap - (10000 - 1000 * WEAPONS.find((row) => row.id === GUN).energyCost)) < 1e-6,
    'failed emissions still pay the normal shot cost');
});

test('D5: player guns never swallow ionized shots; idle and cooldown ticks draw nothing', () => {
  const w = firingWorld(), def = WEAPONS.find((row) => row.id === GUN);
  w.shock();
  let draws = 0;
  w.state.rng = () => { draws++; return 0.25; };
  const fired = [];
  w.bus.on('combat:fire', (event) => fired.push(event.tick));
  w.tick(false);
  assert.equal(draws, 0);
  w.tick();
  assert.equal(draws, 0, 'player guns never swallow shots (Wave B, 5fb64eb12f), so no roll is drawn');
  assert.deepEqual(fired, [1]);
  // Since 5fb64eb12f ordinary player shots are free: the gun pays cadence (cooldown below),
  // not capacitor. The NPC case above still pins the capacitor charge.
  for (let i = 0; i < 5; i++) w.tick();
  assert.equal(draws, 0, 'no per-tick retries during the spent cooldown');
  assert.equal(fired.length, 1);
  w.tick();
  assert.equal(draws, 0);
  assert.deepEqual(fired, [1, 7]);
  const clean = firingWorld();
  clean.state.rng = () => { throw new Error('an un-ionized zero-spread weapon must not draw'); };
  clean.tick();
});

test('D5: NPC weapon attempts use the same shock gate and retain their cooldown', () => {
  const w = firingWorld();
  const npc = w.spawn({ team: 1, pos: { x: 70, z: 20 },
    data: { weapons: [{ defId: GUN, slotIndex: 0, heatMax: 1e9 }], intent: { fire: true, aimAngle: 0 } } });
  w.shock(npc);
  let value = 0.25, draws = 0;
  w.state.rng = () => { draws++; return value; };
  const fired = [];
  w.bus.on('combat:fire', (event) => { if (event.ownerId === npc.id) fired.push(event.tick); });
  w.tick(false);
  assert.ok(draws >= 1);
  assert.equal(fired.length, 0);
  assert.ok(npc.data.weapons[0]._cooldown > 0);
  const firstDraws = draws;
  for (let i = 0; i < 5; i++) w.tick(false);
  assert.equal(draws, firstDraws, 'NPC cooldown does not consume extra chance rolls');
  value = 0.75;
  w.tick(false);
  assert.deepEqual(fired, [6]);
});

test('D5: a player twin beam never rolls for ionization and emits both rays', () => {
  const w = firingWorld({ weaponId: 'wpn_incinerator_m' });
  w.shock();
  let draws = 0;
  w.state.rng = () => { draws++; return 0.25; };
  w.tick();
  assert.equal(draws, 0, 'player beams are exempt from the ionized shot-swallow (5fb64eb12f)');
  assert.equal(w.state.combat.beams.length, 2, 'one successful battery attempt feeds both real apertures');
});

function liveFlight({ shocked, role = 'player', throttle = 1, strafe = 1 } = {}) {
  const entity = { id: 7, type: role === 'drone' ? 'drone' : 'ship', alive: true,
    isPlayer: role === 'player', pos: { x: 3, z: 5 }, vel: { x: 40, z: -8 }, rot: 0, angVel: 0,
    mass: 28, radius: 12, physicsBody: { schemaVersion: 1, mass: 28, inertiaY: 90, radius: 12,
      dynamic: true, revision: 1 }, flightModel: { inertia: 90 }, flags: {},
    data: { combatProfileId: 'combat_profile_standard_ship' },
    boost: { energy: 40, max: 40, drainRate: 40, regenRate: 18, dashImpulse: 0, dashCost: 28, dashCd: 3, dashCdT: 0 } };
  const state = { seed: 4242, tick: 8, simTime: 8 / 60, mode: 'flight',
    playerId: role === 'player' ? entity.id : 1, entities: new Map([[entity.id, entity]]), entityList: [entity],
    input: {}, settings: { gameplay: { physicsBackend: 'rapier-dynamic', velocityVectoring: false },
      controls: { flightMode: 'newtonian' } }, combat: { entities: {} } };
  ensureCombatState(state);
  const runtime = ensureCombatant(state, entity, createCombatCatalog());
  if (shocked) runtime.statuses[ID] = { statusId: ID, stacks: 3, expiresTick: 24 };
  const flight = Object.create(flightV3);
  flight.init({ state, bus: createBus() });
  queuePhysicsImpulse(entity, { x: 25, y: 0, z: -4 });
  flight._stepCraft(entity, { throttle, strafe, turn: 1, brake: false, assistMode: 'newtonian' }, DT, state, role === 'player');
  return { state, entity, command: consumePhysicsCommand(entity) };
}

test('D5: live player, NPC and drone flight scale thrust to 0.6 while preserving yaw and outside impulses', () => {
  for (const role of ['player', 'npc', 'drone']) {
    const fine = liveFlight({ role, shocked: false }), shocked = liveFlight({ role, shocked: true });
    const a = fine.command.control, b = shocked.command.control;
    assert.ok(Math.abs(a.force.x) > 0 && Math.abs(a.force.z) > 0, `${role} has thrust to compare`);
    assert.ok(Math.abs(b.force.x / a.force.x - 0.6) < 1e-9, `${role} forward`);
    assert.ok(Math.abs(b.force.z / a.force.z - 0.6) < 1e-9, `${role} strafe`);
    assert.equal(b.torque.y, a.torque.y, `${role} yaw stays available`);
    assert.deepEqual(shocked.command.impulses, fine.command.impulses, `${role} outside shove remains intact`);
    assert.deepEqual(shocked.entity.vel, { x: 40, z: -8 }, `${role} momentum is untouched`);
    const reverse = liveFlight({ role, shocked: false, throttle: -1, strafe: 0 });
    const reverseShock = liveFlight({ role, shocked: true, throttle: -1, strafe: 0 });
    assert.ok(Math.abs(reverseShock.command.control.force.x / reverse.command.control.force.x - 0.6) < 1e-9, `${role} reverse`);
  }
});

test('D5: every charged Arc Coil strike schedules one ionized stack through the damage owner', (t) => {
  const fields = { name: 'fields', init() { this.rows = new Map(); },
    registerEnvironmental(row) { this.rows.set(row.id, { ...row }); return this.rows.get(row.id); },
    registerExternal(row) { return this.registerEnvironmental(row); },
    updateExternal(id, patch) { const row = this.rows.get(id); if (row) Object.assign(row, patch); return row; },
    unregisterExternal(id) { return this.rows.delete(id); }, hasExternal(id) { return this.rows.has(id); } };
  const sim = createSimulation({ seed: 11, systems: [fields, runSession, survivalArena] });
  t.after(() => sim.dispose());
  const { state, bus, helpers } = sim;
  helpers.combatPhysics = { createAttachment: () => ({ id: 'joint' }), cutAttachment: () => true };
  state.mode = 'flight';
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 14, mass: 36, hull: 300, hullMax: 300 });
  state.playerId = player.id;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed: 11 }),
    arenaId: 'helios_core', phase: 'wave_intro', wave: 6 };
  bus.emit('run:wavePlanned', { wave: 6, plan: planWave({ seed: 11, arenaId: 'helios_core', wave: 6 }), tick: state.tick });
  state.run.phase = 'active'; noteSwarmPilotAction(state);
  const coil = [...state.entities.values()].find((entity) => entity.data?.[HAZARD_TOTEM_TAG]
    && entity.data.hazardTotemSpot === 'arc_start');
  assert.ok(coil);
  for (const offset of [60, 220, 360]) sim.spawn({ type: 'drone', team: 1,
    pos: { x: coil.pos.x + offset, z: coil.pos.z }, vel: { x: 0, z: 0 }, radius: 8,
    hull: 5000, hullMax: 5000, shield: 0, shieldMax: 0,
    data: { runCohort: 'survival', runWave: 1, ai: { huntPlayer: true } } });
  const kernel = getCombatKernel(sim.registry.ctx);
  assert.equal(kernel.attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: coil.id }).ok, true);
  let discharge = null;
  bus.on(HAZARD_DISCHARGE_EVENT, (event) => { if (event.coilId === coil.id) discharge = structuredClone(event); });
  const arena = sim.registry.get('survivalArena');
  for (let i = 0; i < 40 && !discharge; i++) {
    state.tick++; state.simTime += DT; arena.update(DT, state);
  }
  assert.ok(discharge?.charged && discharge.hits.length >= 2);
  for (const hit of discharge.hits) {
    const pending = state.combat.entities[hit.id].pendingStatuses.filter((status) => status.id === ID);
    assert.equal(pending.length, 1, `strike on ${hit.id}`);
    assert.equal(pending[0].stacks, 1);
    assert.equal(pending[0].durationTicks, 24);
  }
});
