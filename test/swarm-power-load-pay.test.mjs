import assert from 'node:assert/strict';
import test from 'node:test';
import { armedOrdnanceCounts } from '../src/data/impulseChargeReadModel.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';
import { SWARM_ROOM_KILL_PAY } from '../src/data/swarmJuice.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { swarmKillClass } from '../src/systems/survivalRewards.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { openingFlight } from './helpers/swarmOpeningFlight.mjs';

// The Wasp is outside the power. Only a solid hit by the load can kill it.
// For Bomb the load rolls down the lane, so the plate has to catch it first.
async function bowl(t, power, type) {
  const { sim, state, bus, pilot, tap, step, close } = await openingFlight({ course: false });
  t.after(close);
  const bomb = power === 'Bomb', mass = 30, radius = 18;
  const body = sim.spawn({ type, pos: { x: 100, z: 0 }, vel: { x: bomb ? 70 : 0, z: 0 },
    radius, mass, hull: 900, hullMax: 900, collides: true, data: { isSwarmDebris: true },
    physicsBody: { schemaVersion: 1, mass, radius, inertiaY: mass * radius ** 2 / 2,
      material: type === 'prop' ? 'debris' : 'rock', dynamic: true, ccd: true, revision: 0 } });
  const spec = makeEnemySpawnSpec('wasp_swarmer', 1, { x: bomb ? 300 : 234, z: 0 });
  spec.rot = Math.PI;
  spec.vel = { x: bomb ? -45 : 0, z: 0 };
  spec.data.ai.huntPlayer = true;
  Object.assign(spec.data, { runCohort: 'survival', runWave: state.run.wave });
  const wasp = sim.spawn(applySwarmFeelSpec(spec, 'wasp_swarmer', swarmFeel(state)));
  const awards = [], deaths = [], cells = [], damage = [], impacts = [];
  let blast;
  bus.on('charge:detonated', e => { if (e.trigger === 'manual') blast = e; });
  bus.on('combat:damage', e => { if (e.targetId === wasp.id) damage.push(e.origin?.kind); });
  bus.on('run:awarded', e => { if (e.reason === 'kill') awards.push(e); });
  bus.on('entity:killed', e => { if (e.id === wasp.id) deaths.push(e); });
  bus.on('entity:spawned', e => { if (e.entity?.data?.chargeCell) cells.push(e.entity); });
  bus.on('physics:impact', e => {
    if (e.aId === wasp.id || e.bId === wasp.id) impacts.push([e.causalActorId, e.preSolveClosingSpeed]);
  });
  if (bomb) {
    tap('Digit4', body.pos);
    for (let i = 0; i < 90 && !armedOrdnanceCounts(state).total; i++) step();
    assert.equal(armedOrdnanceCounts(state).charges, 1);
    tap('Digit4', body.pos);
    step();
    assert.equal(blast?.hostId, body.id);
    assert.ok(blast.hits.includes(body.id) && !blast.hits.includes(wasp.id));
  } else tap('Digit2', body.pos);
  for (let i = 0; i < 120 && wasp.alive; i++) step();
  assert.deepEqual(damage, ['collision']);
  assert.equal(impacts[0]?.[0], body.id);
  assert.ok(impacts[0][1] > 80);
  assert.equal(deaths.length, 1);
  const kill = deaths[0];
  assert.equal(kill.killerId, pilot.id);
  assert.equal(kill.impactorId, body.id);
  assert.equal(kill.presentation.impactLink?.tag, bomb ? 'impulse_charge_blast' : 'field_repulsor');
  assert.equal(swarmKillClass(kill, wasp, state), 'room');
  bus.emit('entity:killed', kill);
  assert.equal(cells.length, 1);
  assert.equal(awards.length, 1);
  assert.equal(awards[0].roomPay, SWARM_ROOM_KILL_PAY);
  assert.equal(state.run.credits, awards[0].credits);
  return { cause: kill.presentation.cause, surface: kill.presentation.surface,
    credits: awards[0].credits, xp: awards[0].xp };
}

for (const power of ['Shove', 'Bomb']) {
  test(`${power} into a loose prop pays like the same hit with a rock`, async t => {
    const prop = await bowl(t, power, 'prop');
    const rock = await bowl(t, power, 'asteroid');
    assert.equal(rock.cause, 'terrain_collision');
    assert.equal(rock.surface, 'terrain');
    assert.deepEqual(prop, { ...rock, cause: 'body_collision', surface: null });
  });
}

test('a prior push, a foreign impact or an Adventure fight does not claim the Swarm load bonus', () => {
  const state = { playerId: 1, run: { kind: 'survival', ruleset: 'swarm' } };
  const target = { id: 2, type: 'ship', pos: { x: 60, z: 0 } };
  const hit = { otherId: 3, provenance: { actorId: 1, tag: 'field_repulsor' } };
  const lethal = { origin: { kind: 'collision', id: 'debris' },
    packet: { source: { kind: 'collision_debris', collisionPresentation: hit } } };
  const cause = () => buildKillPresentationReceipt(state, target, 1, lethal).cause;
  assert.equal(cause(), 'body_collision');
  hit.provenance.actorId = 9;
  assert.equal(cause(), 'generic');
  hit.provenance = { actorId: 1, tag: 'direct_contact' };
  assert.equal(cause(), 'generic');
  hit.provenance.tag = 'impulse_charge_blast';
  const gun = { origin: { kind: 'weapon', weaponId: 'wpn_autocannon_s' }, packet: lethal.packet };
  assert.equal(buildKillPresentationReceipt(state, target, 1, gun).cause, 'kinetic');
  state.run = { kind: 'adventure' };
  assert.equal(cause(), 'generic');
});
