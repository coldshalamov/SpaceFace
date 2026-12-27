import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { runSession } from '../src/systems/runSession.js';
import { fields } from '../src/systems/fields.js';
import { combat } from '../src/systems/combat.js';
import { swarmFortify } from '../src/systems/swarmFortify.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { fortifiedArrivalCentre } from '../src/systems/swarmSafety.js';
import { SWARM_MIN_ARRIVAL_WU } from '../src/data/swarmMode.js';
import { fakeBroodRows } from './helpers/broodRows.mjs';

const plan = (seed, wave) => planWave({ seed, wave, arenaId: 'helios_core', ruleset: 'swarm' });

// A real run through the real owners: the paid device is bought over the bus, the pack is the
// Brood engine the arena really hosts.
function fixture(t, { seed = 4242, wave = 2, buy = [['kinetic_turret', 'front-near']] } = {}) {
  const sim = createSimulation({ seed, systems: [runSession, fields, combat, swarmFortify, swarmArena] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'custom';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: 'helios_core' });
  state.run.phase = 'draft'; state.run.wave = 1; state.run.credits = 2000;
  const player = sim.spawn({ type: 'ship', team: 0, factionId: 'faction_player', pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 20, hull: 100, hullMax: 100, data: {} });
  state.playerId = player.id;
  bus.emit('run:wavePlanned', { wave: 1 });
  const owner = sim.registry.get('swarmFortify');
  let receipt; bus.on('swarm:fortifyBuildResolved', r => { receipt = r; });
  buy.forEach(([deviceId, socketId], i) => {
    bus.emit('swarm:fortifyBuildRequested', { requestId: i + 1, runToken: owner.getReadModel().runToken, deviceId, socketId });
    assert.equal(receipt.accepted, true, JSON.stringify(receipt));
  });
  state.run.phase = 'active'; state.run.wave = wave;
  const rows_ = fakeBroodRows();
  sim.registry.get('swarmArena').helpers.broodRows = rows_;
  const brood = sim.registry.get('swarmArena')._brood;
  brood.bodies = rows_.bodies;
  brood.prepareWave(state.run, wave, plan(seed, wave));
  return { sim, state, owner, brood, player };
}

function packs(brood) {
  return brood.bodies().map((b) => ({ x: b.x, z: b.z, life: b.serial }));
}

test('packs prefer defended approaches and skip an empty corridor', t => {
  const h = fixture(t, { buy: [['kinetic_turret', 'front-near'], ['kinetic_turret', 'port-far']] });
  const anchor = h.owner.getArenaAnchor();
  const guards = h.owner.getArrivalGuards();
  assert.deepEqual(guards.guards.map(g => g.corridor).sort(), ['diagonal_a', 'front']);
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const c = fortifiedArrivalCentre(guards, i);
    const ang = Math.round(Math.atan2(c.z - anchor.z, c.x - anchor.x) / (Math.PI / 2));
    seen.add(ang);
    assert.ok(Math.hypot(c.x - anchor.x, c.z - anchor.z) > 370 + 12);
  }
  assert.equal(seen.size, 2, 'two defended approaches, never the starboard one');
});

test('no paid field: the opening pack still lands clear of the pilot', t => {
  const h = fixture(t, { buy: [] });
  assert.equal(h.owner.getArrivalGuards(), null);
  const spawned = h.brood.spawnWave(h.state);
  const rows = packs(h.brood);
  assert.ok(spawned >= 4, `a pack, not one straggler (${spawned})`);
  assert.equal(rows.length, spawned);
  for (const body of rows) assert.ok(Math.hypot(body.x - h.player.pos.x, body.z - h.player.pos.z) >= SWARM_MIN_ARRIVAL_WU);
});

test('a destroyed defence stops drawing the pack; same seed, same round', t => {
  const a = fixture(t), b = fixture(t);
  a.brood.spawnWave(a.state); b.brood.spawnWave(b.state);
  assert.deepEqual(packs(a.brood), packs(b.brood));
  const dead = fixture(t);
  const turret = dead.state.entityList.find(e => e.data?.swarmFortify);
  turret.hull = 0; turret.alive = false;
  dead.sim.helpers.removeEntity(turret.id, { immediate: true, reason: 'combat_killed' }); dead.sim.bus.flush();
  assert.equal(dead.owner.getArrivalGuards(), null);
});
