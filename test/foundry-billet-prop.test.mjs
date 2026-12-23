import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { getCombatKernel } from '../src/combat/kernel.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { FOUNDRY_BILLET } from '../src/data/foundryArenaPlan.js';
import { buildKillPresentationReceipt } from '../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { killXpFor, SWARM_ROOM_KILL_PAY, survivalRewards } from '../src/systems/survivalRewards.js';

const DT = 1 / 60;
async function run() {
  const state = createGameState(4);
  state.mode = 'flight';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const bus = createBus();
  const helpers = { spawnEntity(spec) { const entity = { ...spec, alive: true }; state.entities.set(entity.id, entity); return entity; } };
  const ctx = { state, bus, helpers };
  const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: { x: -200, z: 0 } }), id: 1, alive: true };
  state.playerId = pilot.id; state.entities.set(pilot.id, pilot);
  // Two under the footprint, one whose centre is just outside it but whose hull is under the billet's
  // edge (fh2-x-billet-on-the-line: the reach adds the hull's own radius), one a hair past that reach.
  const waspRadius = makeEnemySpawnSpec('wasp_swarmer', 1, { x: 0, z: 0 }).radius;
  const enemies = [0, FOUNDRY_BILLET.radius - 25, FOUNDRY_BILLET.radius + 1, FOUNDRY_BILLET.radius + waspRadius + 1].map((x, i) => {
    const e = { ...makeEnemySpawnSpec('wasp_swarmer', 1, { x, z: 0 }), id: 10 + i, alive: true };
    Object.assign(e.data, { runCohort: 'survival', runWave: 1 }); state.entities.set(e.id, e); return e;
  });
  noteSwarmPilotAction(state); // The pilot has towed and released the load.
  const room = Object.create(survivalArena); room.init(ctx);
  const billet = room._spawnRoomSolid({ ...FOUNDRY_BILLET, pos: { x: 0, z: 0 } }, 'billet', { clearPilot: false });
  billet.pos.y = FOUNDRY_FLOOR_LAW.floorTopY + 0.8 * billet.radius + 60;
  const awards = [], kills = [], slag = [];
  bus.on('foundry:billetReclaimed', p => slag.push(p));
  const rewards = Object.create(survivalRewards); rewards.init(ctx);
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push(p); });
  getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
    victim.alive = false;
    const receipt = { id: victim.id, killerId, presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) };
    kills.push(receipt); bus.emit('entity:killed', receipt);
  });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false, fixedDt: DT });
  owner.setFloorLaw({ ...FOUNDRY_FLOOR_LAW, at: { x: 0, z: 0 }, halfX: 2600, halfZ: 2000 });
  const bodies = [billet, pilot];
  let landing;
  try {
    for (let i = 0; i < 240; i++) {
      state.tick = i; state.simTime = i * DT;
      owner.syncFromEntities(bodies); owner.step(DT);
      for (const event of owner.drainFloorLandings() || []) { if (!landing && event.entityId === billet.id) landing = event; bus.emit('physics:floorLanding', event); }
    }
    assert.ok(landing && landing.speed >= 120 && landing.speed <= 150, `landing speed ${landing?.speed}`);
    assert.ok(Math.abs(billet.pos.y - 0.8 * billet.radius - FOUNDRY_FLOOR_LAW.floorTopY) < 0.5);
    assert.deepEqual(enemies.map(e => e.alive), [false, false, false, true]);
    assert.deepEqual(kills.map(k => [k.killerId, k.presentation.cause, k.presentation.surface]), Array(3).fill([1, 'terrain_collision', null]));
    assert.deepEqual(awards.map(a => [a.causePhrase, a.xp]), Array(3).fill(['The arena', Math.round(killXpFor(1) * SWARM_ROOM_KILL_PAY)]));
    // fh2-x-billet-one-blow: one billet, one blow. The landing that flattened the pack spent the
    // billet: at the room's next tick it slumps into the deck as glowing slag where it lay.
    assert.equal(billet.alive, true, 'the footprint is judged whole before the billet melts');
    room.update(DT, state);
    assert.equal(billet.alive, false, 'the spent billet melts down');
    assert.deepEqual(slag.map(p => [p.entityId, p.x, p.z]), [[billet.id, billet.pos.x, billet.pos.z]]);
    return { speed: landing.speed, kills, awards: awards.map(a => a.xp), x: billet.pos.x };
  } finally { owner.dispose(); rewards.destroy(); room.destroy(); }
}

test('a 20 t billet lands on a pack (every hull under its edge), pays the room kill and is spent as slag, deterministically', async () => {
  assert.deepEqual(await run(), await run());
});

test('a billet on the Rope is the pilot\'s ball: what it flattens is his wrecking ball or his throw, not the arena', () => {
  for (const [slung, phrase] of [[false, 'Wrecking ball'], [true, 'Thrown ball']]) {
    const state = createGameState(4);
    state.mode = 'flight';
    state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
    Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
    const bus = createBus();
    const ctx = { state, bus, helpers: { spawnEntity(spec) { const entity = { ...spec, alive: true }; state.entities.set(entity.id, entity); return entity; } } };
    const pilot = { ...makeShipEntitySpec('ship_kestrel', { team: 0, pos: { x: -200, z: 0 } }), id: 1, alive: true };
    const wasp = { ...makeEnemySpawnSpec('wasp_swarmer', 1, { x: 0, z: 0 }), id: 10, alive: true };
    Object.assign(wasp.data, { runCohort: 'survival', runWave: 1 });
    state.playerId = pilot.id;
    for (const body of [pilot, wasp]) state.entities.set(body.id, body);
    noteSwarmPilotAction(state);
    const room = Object.create(survivalArena), rewards = Object.create(survivalRewards);
    room.init(ctx); rewards.init(ctx);
    try {
      const billet = room._spawnRoomSolid({ ...FOUNDRY_BILLET, pos: { x: 90, z: 0 } }, 'billet', { clearPilot: false });
      const awards = [];
      bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push([p.causePhrase, p.roomPay]); });
      getCombatKernel(ctx).setKillHandler((victim, killerId, lethal) => {
        victim.alive = false;
        bus.emit('entity:killed', { id: victim.id, killerId, provenance: { ...lethal.origin, actorId: killerId },
          presentation: buildKillPresentationReceipt(state, victim, killerId, lethal) });
      });
      bus.emit('tether:whipImpact', { targetId: billet.id, victimId: wasp.id, relSpeed: 200, massSpeed: 200, slung });
      assert.deepEqual(awards, [[phrase, SWARM_ROOM_KILL_PAY]]);
    } finally { rewards.destroy(); room.destroy(); }
  }
});
