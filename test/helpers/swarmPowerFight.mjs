import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { runXpForLevel } from '../../src/core/runState.js';
import { flightKeyDownDescriptor } from '../../src/core/inputCapture.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { createSwarmCardTricks } from '../../src/systems/swarmCardTricks.js';
import { runSession } from '../../src/systems/runSession.js';
import { input, applyFlightKeyEvent } from '../../src/systems/input.js';
import { fields } from '../../src/systems/fields.js';
import { battle } from '../../src/systems/battle.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';
import { combat } from '../../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { applySwarmFeelSpec } from '../../src/systems/waveMaterialization.js';
import { swarmFeel } from '../../src/data/swarmFeelProfile.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';

await preloadBattleCore();

function dealCards({ state, bus }, seed, cards) {
  state.mode = 'flight';
  Object.assign(state.settings.gameplay, { lightSwarm: true, powerFire: 'press', controlScheme: 'pilot' });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  const enter = nextPhase => {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: 0 });
    assert.equal(state.run.phase, nextPhase);
  };
  enter('arena_intro'); enter('wave_intro'); enter('active');
  bus.emit('run:awardRequested', { xp: runXpForLevel(1 + cards.length), reason: 'kill' });
  enter('cleanup'); enter('draft');
  for (const id of cards) {
    const hand = state.run.pilot.offer.cards;
    if (!hand.includes(id)) return false;
    bus.emit('run:pilotCardRequested', { index: hand.indexOf(id) });
  }
  assert.deepEqual(state.run.pilot.nodes, cards);
  enter('wave_intro'); enter('active');
  return true;
}

// Exercise the real hand owner when partner cards change the seeded pool.
// Pick a reproducible fight seed once, without loading physics for each try.
export function seedForHand(cards) {
  for (let seed = 1; seed <= 128; seed++) {
    const sim = createSimulation({ seed, systems: [runSession, survivalRewards] });
    try { if (dealCards(sim, seed, cards)) return seed; }
    finally { sim.dispose(); }
  }
  assert.fail(`No earned hand for ${cards.join(', ')} in the first 128 seeds`);
}

/** Earn the cards through a real break and wire the card owner's ordinary tick slot. */
export function fight(t, cards, { seed = 95, beforeArena = [], beforeBattle = [], afterCombat = [], fittings } = {}) {
  let tricks;
  const arena = {
    name: 'tricks',
    init(ctx) { tricks = createSwarmCardTricks(ctx); tricks.init(); },
    update() { tricks.update(); },
    destroy() { tricks.destroy(); },
  };
  const sim = createSimulation({ seed, systems: [input, runSession, survivalRewards, ...beforeArena, arena, fields,
    ...beforeBattle, battle, combat, ...afterCombat] });
  t.after(() => { sim.registry.get('physics')?._disableSg02DynamicAuthority(); sim.dispose(); });
  const { state, bus, registry, helpers } = sim;
  assert.ok(dealCards(sim, seed, cards), `Seed ${seed} failed to deal ${cards.join(', ')} at ${state.run.pilot.offer?.cards}`);
  if (fittings) state.player.combatProfile = 'crucible';
  const player = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0,
    pos: { x: 0, z: 0 }, rot: 0, player: state.player, fittings }));
  state.playerId = player.id;
  registry.get('combat').ensureKernel();
  const cast = (code, x, z) => {
    const host = registry.get('input');
    host.ingestLaneDomEvent({ type: 'cursorProjection', x, z, active: true });
    host.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }, () => ({ x, z, active: true })));
    applyFlightKeyEvent(host, { code, pressed: false });
    sim.step();
  };
  const spawn = (x, z) => assert.ok(helpers.pack.spawn({ enemyId: 'wasp_swarmer', swarm: true, x, z }));
  const pairs = [], deaths = [], hits = [], awards = [], seen = [];
  bus.on('run:awardRequested', p => { if (p.reason === 'kill') awards.push(p); });
  bus.on('run:comboSeen', p => seen.push(p.id));
  bus.on('swarm:pair', p => pairs.push({ ...p }));
  bus.on('light:killed', p => deaths.push(...p.rows));
  bus.on('combat:damage', p => hits.push([p.targetId, p.attackerId, p.origin?.id, p.hullDamage, p.shieldDamage]));
  const fullEnemy = (enemyId, x, z) => {
    const spec = makeEnemySpawnSpec(enemyId, 1, { x, z });
    Object.assign(spec.data, { runCohort: 'survival', runWave: 2 });
    Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
    return sim.spawn(applySwarmFeelSpec(spec, enemyId, swarmFeel(state)));
  };
  const fullWasp = (x, z) => fullEnemy('wasp_swarmer', x, z);
  return { sim, state, player, tricks, fullEnemy, pairs, deaths, hits, awards, seen, spawn, cast, fullWasp };
}
