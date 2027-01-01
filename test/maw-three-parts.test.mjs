// SIM-MAW-THIRDS: in Swarm the Iron Maw breaks in three hull parts (a blow finishes the part
// it is in and wastes the rest), guns land at half strength, no screen joins it, and its halves
// drift apart at 140. Adventure keeps full damage across acts and still calls its wing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { createSimulation } from '../src/core/sim.js';
import { createRunState } from '../src/core/runState.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { combat } from '../src/systems/combat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';

const DT = 1 / 60;

function fight(t, mode = 'swarm') {
  // Combat asks the active encounter to split the hull before settling
  // the kill. Use the same owner for that request and the death receipt.
  const sim = createSimulation({ seed: 42, systems: [combat, createProductionCapitalBossEncounters()] });
  const { state, bus, helpers } = sim;
  state.mode = 'flight';
  state.run = {
    ...createRunState({ kind: mode === 'swarm' ? 'survival' : 'adventure', ruleset: mode === 'swarm' ? 'swarm' : null, seed: 42 }),
    phase: 'active', arenaId: 'helios_core', wave: 5,
  };
  // Detached armour spends real mass before the kill. A 100 t dummy
  // leaves less than the jaw alone after the first two part breaks.
  const hull = mode === 'swarm' ? requireCapitalBossEncounter('capital_boss_hulk').swarmHull
    : { radius: 28, mass: 100 };
  const ship = (team, x, z) => sim.spawn({ type: 'ship', team, hull: 680, hullMax: 680, shield: 0,
    radius: team ? hull.radius : 5, mass: team ? hull.mass : 100, pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, data: {} });
  const player = ship(0, 30, 155), boss = ship(1, 0, 0);
  state.playerId = player.id;
  noteSwarmPilotAction(state);
  if (mode === 'adventure') {
    state.missions = { active: [{ id: 'adv:maw', status: 'active', destSectorId: 'helios_core' }] };
    state.world = { ...(state.world || {}), currentSectorId: 'helios_core' };
  }
  const owner = sim.registry.get('capitalBossEncounters');
  t.after(() => { owner.destroy(); sim.dispose(); });
  const wingRequested = [];
  bus.on('capitalBoss:wingRequested', p => wingRequested.push(p));
  bus.emit('capitalBoss:start', { fightId: mode === 'swarm' ? 'swarm:w5' : 'adv:maw', mode, wave: 5,
    bossId: boss.id, targetId: player.id, encounterId: 'capital_boss_hulk' });
  const record = () => state.capitalBossEncounters.fights[mode === 'swarm' ? 'swarm:w5' : 'adv:maw'];
  const tick = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; owner.update(DT); } };
  const hit = (damage, kind) => helpers.routeCombatDamage({ attackerId: player.id, targetId: boss.id,
    origin: { kind }, packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic' }) });
  const actWithin = (want, ticks = 2) => {
    for (let i = 0; i < ticks; i++) { tick(1); if (record().actIndex === want) return true; }
    return record().actIndex === want;
  };
  tick(5);
  return { sim, state, bus, helpers, player, boss, record, tick, hit, actWithin, wingRequested };
}

test('a 2,000 blow finishes the part it is in: 680 to 462 to 204 to dead, acts following at once', t => {
  const h = fight(t);
  for (let i = 0; i < 900 && !(h.record().actIndex >= 0); i++) h.tick(1);
  assert.ok(h.record().actIndex >= 0, 'the fight is live');
  assert.equal(h.boss.data.hullPartEnd, 462, 'part one ends at 462 of 680');
  assert.equal(h.boss.data.weaponDamageMult, 0.5, 'guns land at half strength');
  h.hit(2000, 'collision');
  assert.equal(h.boss.hull, 462, 'the rest of the blow is wasted');
  assert.ok(h.actWithin(1), 'act II begins within two ticks, long before the stall clock');
  h.hit(2000, 'collision');
  assert.equal(h.boss.hull, 204, 'the second part ends at 204');
  assert.ok(h.actWithin(2), 'act III begins within two ticks');
  assert.equal(h.wingRequested.filter(p => p.wing?.id === 'maw_screen').length, 0, 'no PD screen joins the Maw in Swarm');
  assert.equal(h.record().wings.maw_screen, undefined, 'the Maw comes alone');
  h.hit(2000, 'collision');
  assert.equal(h.boss.hull, 0, 'the last part dies to anything');
  assert.equal(h.boss.alive, false, 'the Maw is dead');
  h.tick(2);
  const halves = [...h.state.entities.values()].filter(e => e.data?.mawHalf === true);
  assert.equal(halves.length, 2, 'its two halves are left');
  const jaw = h.state.entities.get(h.record().swarmAmmoChunks[0]);
  assert.equal(jaw?.data?.fractureVisual?.partId, 'maw_jaw');
  assert.equal(jaw.mass, 40, 'the jaw is part of this break');
  const pieces = halves.concat(h.record().swarmAmmoChunks.map(id => h.state.entities.get(id)));
  assert.ok(Math.abs(pieces.reduce((sum, e) => sum + e.mass, 0) - h.boss.mass) < 1e-6,
    'the jaw and both halves share only the mass still aboard at the kill');
  const apart = Math.hypot(halves[0].vel.x - halves[1].vel.x, halves[0].vel.z - halves[1].vel.z);
  assert.ok(Math.abs(apart - 140) < 0.5, `the halves drift apart at 140 (got ${apart.toFixed(2)})`);
});

test('a gun packet takes half of the same packet as a collision, and guns alone win', t => {
  const h = fight(t);
  h.hit(100, 'weapon');
  assert.equal(h.boss.hull, 630, '100 gun damage lands as 50');
  h.hit(2000, 'weapon');
  assert.equal(h.boss.hull, 462, 'gunfire finishes part one and wastes the rest');
  h.tick(1);
  h.hit(2000, 'weapon');
  assert.equal(h.boss.hull, 204, 'gunfire finishes part two');
  h.tick(1);
  h.hit(2000, 'weapon');
  assert.equal(h.boss.alive, false, 'gun packets alone finish all three parts and win');
});

test('an Adventure Maw takes full damage across acts and still calls its wing', t => {
  const h = fight(t, 'adventure');
  assert.equal(h.boss.data.hullPartEnd, undefined, 'no part stamp outside Swarm');
  assert.equal(h.boss.data.weaponDamageMult, undefined, 'no gun fraction outside Swarm');
  h.hit(100, 'collision');
  h.hit(100, 'collision');
  assert.ok(h.boss.hull < 462, 'full damage crosses the first part end uncapped');
  h.hit(100, 'collision');
  h.hit(100, 'collision');
  h.hit(100, 'collision');
  assert.ok(h.boss.hull < 204, 'full damage crosses the second part end uncapped');
  const beforeShot = h.boss.hull;
  h.hit(40, 'weapon');
  assert.ok(h.boss.hull < beforeShot, 'Adventure guns land whole');
  for (let i = 0; i < 900 && !(h.record().actIndex >= 1); i++) h.tick(1);
  assert.ok(h.record().actIndex >= 1, 'acts advance on the hull as before');
  h.tick(5);
  assert.ok(h.wingRequested.some(p => p.wing?.id === 'maw_screen') || h.record().wings.maw_screen,
    'Adventure still calls the Maw screen wing');
});

test('floating scraps never cost the player the two halves and the jaw', t => {
  const h = fight(t);
  const spots = [];
  for (let x = -260; x <= 260; x += 26) for (let z = -260; z <= 260; z += 26) spots.push({ x, z });
  for (const [i, pos] of spots.entries()) h.sim.spawn({ type: 'wreck', team: 2, hull: 1, hullMax: 1, radius: 4,
    mass: [1, 6, 13][i % 3], collides: true, pos, vel: { x: 0, z: 0 }, data: { kind: 'scrap' } });
  const deaths = [];
  h.bus.on('capitalBoss:mawDeath', p => deaths.push(p));
  for (let i = 0; i < 4 && h.boss.alive; i++) { h.hit(2000, 'collision'); h.tick(1); }
  assert.equal(h.boss.alive, false);
  assert.equal(deaths.length, 1);
  assert.equal(deaths[0].halves.length, 2, 'both halves, whatever was drifting there');
});
