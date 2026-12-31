// A dead ship says once that its wreck now stands in the world, whichever way it died. Real physics
// and real damage, with aftermathWrecks ahead of mining as the live game has them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../src/core/inputCapture.js';
import { input } from '../src/systems/input.js';
import { actions } from '../src/systems/actions.js';
import { physics } from '../src/core/physics.js';
import { tumbleStates } from '../src/systems/tumbleStates.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { aftermathWrecks } from '../src/systems/aftermathWrecks.js';
import { mining } from '../src/systems/mining.js';
import { combat } from '../src/systems/combat.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { consumeBreakup } from '../src/systems/hullFracture.js';
import { sweepUp } from './helpers/rockBreak.mjs';
import { haulStrengthNow, noteHaulHit, readHaul, readHaulStamp, settleFacts, stampHaulWreck, thrownHaulBrokeWith } from '../src/combat/haulState.js';
import { createRunState } from '../src/core/runState.js';
import { planFoundryHall } from '../src/data/foundryHall.js';
import { ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { swarmFeel } from '../src/data/swarmFeelProfile.js';

async function boot(t, spawn) {
  const sim = createSimulation({ seed: 9, systems: [input, actions, tumbleStates, collisionConsequences,
    physics, combat, aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage,
    survivalRewards, mining] });
  const { state, registry, bus } = sim;
  const system = registry.get('physics');
  t.after(() => { system._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 9 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const { start } = planFoundryHall({ at: { x: 700, z: -650 } });
  const pilot = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player }));
  state.playerId = pilot.id;
  ensureFoundryHall(state);
  const enemy = (kind, x, z, { vel = { x: 0, z: 0 }, type = 'ship', data = {} } = {}) => {
    const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + x, z: start.z + z });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    applySwarmFeelSpec(spec, kind, swarmFeel(state));
    Object.assign(spec.data, { runCohort: 'survival', runWave: 1 }, data);
    return sim.spawn({ ...spec, type, vel });
  };
  const crate = (x, z, vel) => sim.spawn({ type: 'payload', pos: { x: start.x + x, z: start.z + z }, vel,
    radius: 7, mass: 10, hull: 200, hullMax: 200,
    physicsBody: { schemaVersion: 1, mass: 10, radius: 7, inertiaY: 245, material: 'payload', dynamic: true, ccd: true, revision: 0 },
    data: { payloadType: 'freight' } });
  const bodies = spawn({ enemy, crate });
  const settled = [], facts = [];
  bus.on('wreck:settled', p => settled.push(p));
  bus.on('entity:killed', p => facts.push(settleFacts(state, p)));
  assert.ok(await system.prepareBackend(state, { reset: true }));
  assert.ok(system._sg02._floorLaw, 'the hall floor is on');
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  const step = (n = 1) => { for (let i = 0; i < n; i++) sim.step(SIM_DT); };
  const latch = body => {
    const point = { ...body.pos, active: true, screenX: 750, screenY: 320 };
    send({ type: 'cursorProjection', ...point, tetherPointer: point });
    send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
    step();
    send(flightKeyUpDescriptor({ code: 'KeyF' }));
    step();
    assert.equal(state.player.tether.active && state.player.tether.targetId, body.id, 'F latches it');
  };
  // The round holds all harm until the pilot's first input, so make one.
  const wake = () => {
    send(flightKeyDownDescriptor(state, { code: 'KeyW' }, () => null));
    step(3);
    send(flightKeyUpDescriptor({ code: 'KeyW' }));
    step();
  };
  const shoot = (body, damage) => registry.get('combat').kernel.routeDamage({
    attackerId: pilot.id, targetId: body.id,
    packet: scalarHitToDamagePacket({ damage, damageType: 'kinetic', pos: { ...body.pos } }),
    origin: { kind: 'weapon', id: 'wpn_autocannon_m' },
  });
  const shootDead = body => {
    for (let i = 0; i < 40 && body.alive; i++) shoot(body, 6);
    assert.equal(body.alive, false, 'the shots kill it');
  };
  const wrecks = () => state.entityList.filter(e => e.alive && e.type === 'wreck');
  return { state, step, wake, latch, shoot, shootDead, wrecks, settled, facts, ...bodies };
}

test('a Wasp shot dead settles once, later, as its wreck and not the shard', async t => {
  const h = await boot(t, ({ enemy }) => ({ wasp: enemy('wasp_swarmer', 200, 0) }));
  h.wake();
  h.shootDead(h.wasp);
  assert.deepEqual(h.wrecks(), [], 'no wreck stands when the kill returns');
  assert.deepEqual(h.settled, []);
  for (let i = 0; i < 30 && !h.wrecks().length; i++) h.step();
  h.step(10);
  const bodies = h.state.entityList.filter(e => e.alive && (e.type === 'wreck' || e.type === 'debris'));
  t.diagnostic(`left behind: ${bodies.map(e => `${e.id} ${e.type} ${e.mass.toFixed(1)} ${e.data.arenaShardOf ? 'shard' : 'wreck'}`).join(', ')}`);
  assert.equal(h.settled.length, 1);
  const [event] = h.settled;
  const wreck = bodies.find(e => !e.data.arenaShardOf);
  assert.ok(bodies.some(e => e.data.arenaShardOf), 'its debris shard is there too');
  assert.deepEqual(event.pieceIds, [wreck.id]);
  assert.deepEqual(event, { victimId: h.wasp.id, victimKind: 'wasp_swarmer', pieceIds: [wreck.id], mass: 16, sticks: true,
    coreId: null, coreGen: null, x: null, z: null });
});

test('a Wasp broken by the thing on the Rope settles once and names that body', async t => {
  const h = await boot(t, ({ enemy, crate }) => ({
    core: crate(170, -70, { x: 0, z: 120 }), wasp: enemy('wasp_swarmer', 155, 0) }));
  h.step();
  h.latch(h.core);
  for (let i = 0; i < 60 && h.wasp.alive; i++) h.step();
  assert.equal(h.wasp.alive, false, 'the crate breaks it');
  h.step(10);
  const mine = h.settled.filter(p => p.victimId === h.wasp.id);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].coreId, h.core.id);
  assert.equal(mine[0].coreGen, h.core.occupantGeneration);
  assert.equal(mine[0].mass, 16);
  assert.equal(mine[0].sticks, true);
  assert.ok(Math.hypot(mine[0].x - h.wasp.pos.x, mine[0].z - h.wasp.pos.z) < 30, 'at the place they met');
});

test('a Bruiser that splits settles once with both pieces', async t => {
  const h = await boot(t, ({ enemy }) => ({ bruiser: enemy('bruiser_brawler', 190, 50, { vel: { x: 0, z: 85 } }) }));
  h.step();
  h.latch(h.bruiser);
  // Past the grip's 72 ticks, inside which a held ship cannot be shot dead.
  h.step(75);
  h.shoot(h.bruiser, h.bruiser.hullMax * 3);
  assert.equal(h.bruiser.alive, false);
  h.step(10);
  const mine = h.settled.filter(p => p.victimId === h.bruiser.id);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].pieceIds.length, 2);
  assert.deepEqual([...mine[0].pieceIds].sort(), h.wrecks().map(e => e.id).sort());
  assert.equal(mine[0].mass, 150);
  assert.equal(mine[0].victimKind, 'bruiser_brawler');
  assert.equal(mine[0].sticks, true);
});

// A hit can leave the main wreck or split it at a seam. The main wreck can
// also have shed scrap. Only the original ship's weight enters the haul.
for (const split of [true, false]) {
  test('F releases a Bruiser at its full living weight, ' + (split ? 'seam fragment' : 'main wreck'), async t => {
    const pickups = [], releases = [];
    await sweepUp(t, 'bruiser_brawler', { watch({ state, bus }, foe) {
      if (!split) consumeBreakup(foe);
      bus.on('haul:grew', ({ coreId, memberId }) => {
        const wreck = state.entities.get(memberId);
        const stamp = readHaulStamp(wreck);
        const load = readHaul(state, state.entities.get(coreId));
        pickups.push({ source: stamp?.victimId === foe.id, fragment: !!wreck.data.fracturePiece,
          physical: wreck.mass, live: load.livingMass, held: haulStrengthNow(state, load) });
      });
      bus.on('haul:launched', ({ coreId }) => {
        const load = readHaul(state, state.entities.get(coreId));
        releases.push([load.held, load.count, load.livingMass, haulStrengthNow(state, load)]);
      });
      return () => {};
    } });
    assert.equal(pickups.length, 1);
    const [piece] = pickups;
    assert.equal(piece.source, true);
    assert.equal(piece.fragment, split);
    if (split) assert.ok(piece.physical > 0 && piece.physical < piece.live);
    assert.deepEqual([piece.live, piece.held], [150, 105]);
    assert.deepEqual(releases, [[false, 1, 150, 180]]);
  });
}

test('a carried kill names the original wreck, only on the actual released blow', () => {
  const kind = 'bruiser_brawler';
  const core = { id: 1, occupantGeneration: 2 };
  const wreck = { id: 3, alive: true, occupantGeneration: 4 };
  const victim = { id: 5, occupantGeneration: 6 };
  const entities = new Map([core, wreck, victim].map(e => [e.id, e]));
  const load = { coreId: core.id, coreGen: 2, ships: [{ id: wreck.id, gen: 4 }] };
  const state = { tick: 80, entities, haul: load };
  stampHaulWreck(state, wreck, { mass: 150, victimId: 7, victimKind: kind });
  const scored = () => thrownHaulBrokeWith(state, victim, kind);
  noteHaulHit(state, { victimId: victim.id, victimGen: 6, coreId: core.id, coreGen: 2, tick: state.tick });
  assert.equal(scored(), false, 'on the line');
  state.haul = null;
  state.haulFlying = load;
  assert.ok(scored());
  assert.equal(thrownHaulBrokeWith(state, victim, 'wasp_swarmer'), false);
  for (const body of [core, wreck, victim]) {
    body.occupantGeneration++;
    assert.equal(scored(), false, 'a recycled slot cannot inherit the blow');
    body.occupantGeneration--;
  }
  state.tick++;
  assert.equal(scored(), false, 'a later kill in the same flight');
});

test('a drone and a boss never stick', async t => {
  const h = await boot(t, ({ enemy }) => ({
    drone: enemy('wasp_swarmer', 200, 0, { type: 'drone' }),
    boss: enemy('wasp_swarmer', 200, 120, { data: { boss: { id: 'champion' } } }) }));
  h.wake();
  h.shootDead(h.drone);
  h.shootDead(h.boss);
  h.step(20);
  t.diagnostic(`wrecks announced for ${JSON.stringify(h.settled.map(p => p.victimId))} (drone ${h.drone.id}, boss ${h.boss.id})`);
  for (const body of [h.drone, h.boss]) {
    assert.equal(h.facts.find(f => f.victimId === body.id).sticks, false);
    assert.ok(h.settled.filter(p => p.victimId === body.id).every(p => p.sticks === false));
  }
});
