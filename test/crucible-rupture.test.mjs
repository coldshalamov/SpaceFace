import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { combat } from '../src/systems/combat.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { createHazardTotemDirector, HAZARD_FIRE_WAKE_EVENT } from '../src/systems/hazardTotems.js';
import { FOUNDRY_GATE_FACE_X } from '../src/data/foundryHall.js';
import { ensureFoundryHall, pilotReach } from '../src/systems/foundryHallRuntime.js';
import { CRUCIBLE_RUPTURE, firePotDamage } from '../src/data/redBarrel.js';
import { pl66RedBarrels, PL66_DETONATED_EVENT } from '../src/systems/plants/pl66RedBarrels.js';

function fixture(t) {
  const sim = createSimulation({ seed: 4701, systems: [impulseCharges, combat] });
  const { state, bus, registry } = sim;
  state.mode = 'flight';
  state.run = { kind: 'survival', ruleset: 'swarm', arenaId: 'helios_core', phase: 'active',
    wave: 1, seed: 4701, retireToken: 1, telemetry: { foundryLevel: { through: 4 } } };
  const player = sim.spawn({ type: 'ship', team: 0, isPlayer: true, pos: { x: 0, z: 0 },
    radius: 14, mass: 33, hull: 1000, hullMax: 1000, shield: 0, shieldMax: 0, armorHp: 0,
    physicsBody: { schemaVersion: 1, mass: 33, radius: 14, shape: 'ball', dynamic: true, material: 'ship', inertiaY: 900 } });
  state.playerId = player.id;
  const hall = ensureFoundryHall(state);
  Object.assign(player.pos, hall.start);
  const director = createHazardTotemDirector(registry.ctx);
  director.init();
  const plant = Object.create(pl66RedBarrels);
  plant.init(registry.ctx);
  plant._armedWave = 1; // exercise only the pot
  t.after(() => { plant.destroy(); director.destroy(); sim.dispose(); });
  const blasts = [];
  const charges = registry.get('impulseCharges');
  const fire = charges.blastAt.bind(charges);
  charges.blastAt = (state, opts) => {
    const result = fire(state, opts);
    blasts.push({ opts, result });
    return result;
  };
  const booms = [], warnings = [], wakes = [], receipts = [];
  bus.on(PL66_DETONATED_EVENT, p => booms.push(p));
  bus.on('toast', p => warnings.push(p.text));
  bus.on(HAZARD_FIRE_WAKE_EVENT, p => wakes.push(p));
  bus.on('combat:damage', p => receipts.push({ ...p }));
  // The opening is planned before the round counter advances.
  state.run.wave = 0;
  bus.emit('survivalArena:installed', { wave: 1 });
  state.run.wave = 1;
  const pot = state.entityList.find(e => e.data?.hazardTotem === 'fire');
  assert.ok(pot && pilotReach(state)(pot.pos), 'reachable in the first court');
  const distance = Math.hypot(pot.pos.x - player.pos.x, pot.pos.z - player.pos.z);
  assert.ok(distance > CRUCIBLE_RUPTURE.safeTow && distance < CRUCIBLE_RUPTURE.radius, String(distance));
  const foe = sim.spawn({ type: 'drone', team: 1, radius: 8, mass: 20, hull: 500, hullMax: 500,
    pos: { x: pot.pos.x + 50, z: pot.pos.z }, data: { ai: { huntPlayer: true } } });
  const step = () => {
    state.simTime += SIM_DT;
    state.tick++;
    director.update(SIM_DT, state);
    plant.update(SIM_DT, state);
  };
  const hit = speed => bus.emit('physics:impact', { aId: pot.id, bId: foe.id, preSolveClosingSpeed: speed });
  const shoot = (damage, attackerId = player.id) => {
    noteSwarmPilotAction(state);
    const result = getCombatKernel(registry.ctx).routeDamage({ attackerId, targetId: pot.id,
      packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: pot.pos,
        source: { kind: 'weapon', weaponId: 'gun' } }), origin: { kind: 'weapon', id: attackerId } });
    assert.ok(firePotDamage(pot) > 0, JSON.stringify(result));
    step();
  };
  return { blasts, bus, pot, foe, player, hall, state, booms, warnings, wakes, receipts, step, hit, shoot };
}

for (const gap of [74, 160]) test('tow a burning pot, prime it and collide at line length ' + gap, t => {
  const h = fixture(t);
  const { state, pot, player, foe } = h;
  Object.assign(player.pos, { x: pot.pos.x, z: pot.pos.z + gap });
  state.player.tether = { active: true, targetId: pot.id };
  state.combat.attachments.byId.line = { state: 'active', ownerId: player.id, targetId: pot.id, id: 'line' };
  for (let i = 0; i < 12; i++) h.step();
  assert.ok(h.wakes.length, 'burning wake');
  h.hit(130);
  assert.equal(pot.alive, true, 'the intact pot survives the same hit');
  h.shoot(20);
  assert.ok(h.warnings.some(line => line.includes('cracked')));
  h.hit(24);
  assert.equal(pot.alive, true);
  h.hit(130);
  h.hit(130);
  h.step();
  assert.equal(h.booms.length, 1);
  assert.equal(h.booms[0].blastRadius, CRUCIBLE_RUPTURE.radius);
  assert.equal(h.booms[0].cause, 'impact');
  assert.ok(foe.hull < 500 && h.receipts.some(r => r.targetId === foe.id && r.attackerId === player.id));
  const shove = h.blasts[0].result.shoves.find(row => row.id === player.id);
  assert.ok(shove?.dz > 0 && shove.mag > 0, 'even a safe tow sends the pilot away from the blast');
  t.diagnostic(JSON.stringify({ gap, damage: 1000 - player.hull, shove: Math.round(shove.mag) }));
  assert.equal(player.hull < 1000, gap < CRUCIBLE_RUPTURE.safeTow);
  assert.ok(player.hull >= 975, 'bounded pilot damage');
});

test('shoot straight through the casing without a tether or a collision', t => {
  const h = fixture(t);
  h.shoot(24);
  h.shoot(24);
  assert.equal(h.booms.length, 0);
  h.shoot(24);
  h.step();
  assert.equal(h.booms.length, 1);
  assert.equal(h.booms[0].cause, 'shot');
  assert.equal(h.player.hull, 1000, 'clear of the damage band even without a line');
  assert.ok(h.blasts[0].result.shoves.some(row => row.id === h.player.id), 'still inside the pressure wave');
  assert.equal(h.pot.alive, false);
  assert.ok(h.foe.hull < 500);
});

for (const gap of [74, 160]) test('an enemy finishes the held pot at ' + gap + ' without stealing the tow protection', t => {
  const h = fixture(t);
  h.state.player.tether = { active: true, targetId: h.pot.id };
  Object.assign(h.player.pos, { x: h.pot.pos.x, z: h.pot.pos.z + gap });
  h.shoot(20);
  h.shoot(80, h.foe.id);
  assert.equal(h.blasts[0].opts.ownerId, h.foe.id);
  assert.equal(h.player.hull, gap < CRUCIBLE_RUPTURE.safeTow ? 975 : 1000);
  assert.ok(h.blasts[0].result.shoves.some(row => row.id === h.player.id && row.dz > 0));
});

test('the shutter screens a hull in the bay even inside the pot’s shove ring', t => {
  const h = fixture(t);
  Object.assign(h.player.pos, { x: h.hall.at.x + FOUNDRY_GATE_FACE_X - 20, z: h.pot.pos.z });
  const gap = Math.abs(h.pot.pos.x - h.player.pos.x);
  assert.ok(gap > CRUCIBLE_RUPTURE.safeTow && gap < CRUCIBLE_RUPTURE.radius);
  h.shoot(80);
  assert.ok(h.blasts[0].result.shoves.every(row => row.id !== h.player.id));
  assert.ok(h.foe.hull < 500, 'the exposed side still takes the hit');
});

test('a live pilot-caused impact takes precedence over the enemy who primed it', t => {
  const h = fixture(t);
  h.shoot(20, h.foe.id);
  h.bus.emit('physics:impact', { aId: h.foe.id, bId: h.pot.id, playerCaused: true, preSolveClosingSpeed: 80 });
  assert.equal(h.blasts[0].opts.ownerId, h.player.id);
});
