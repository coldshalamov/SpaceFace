import assert from 'node:assert/strict';
import { createSimulation } from '../../src/core/sim.js';
import { runXpForLevel } from '../../src/core/runState.js';
import { physics } from '../../src/core/physics.js';
import { input } from '../../src/systems/input.js';
import { actions } from '../../src/systems/actions.js';
import { autoTargetAssist } from '../../src/systems/autoTargetAssist.js';
import { combat } from '../../src/systems/combat.js';
import { battle } from '../../src/systems/battle.js';
import { flightV3 } from '../../src/systems/flightV3.js';
import { runSession } from '../../src/systems/runSession.js';
import { swarmChain } from '../../src/systems/swarmChain.js';
import { weapons } from '../../src/systems/weapons.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { NEW_GAME_STARTERS } from '../../src/data/newGameDefaults.js';
import { swarmDoorFittings } from '../../src/ui/swarmDoorTraits.js';
import { ownedSwarmLegendaryIds } from '../../src/data/swarmDraft.js';

function begin(sim, seed) {
  const { state, bus } = sim;
  state.mode = 'flight';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed });
  for (const nextPhase of ['arena_intro', 'wave_intro', 'active']) {
    bus.emit('run:transitionRequested', { expectedPhase: state.run.phase, nextPhase, reason: 'test', tick: 0 });
  }
  assert.equal(state.run.phase, 'active');
}

function prize(sim, wave) {
  const { state, bus } = sim;
  state.run.wave = wave;
  bus.emit('run:awardRequested', { xp: runXpForLevel(state.run.level + 1) - state.run.xp, reason: 'kill' });
  if (wave === 5) bus.emit('swarm:bossDown', { wave });
  state.run.phase = 'draft';
  bus.emit('run:transitioned', { previousPhase: 'active', phase: 'draft' });
  const cards = state.run.pilot.offer.cards;
  assert.match(cards[2], /^legendary_/);
  bus.emit('run:pilotCardRequested', { index: 2 });
  assert.equal(state.run.pilot.banked, 0);
  state.run.phase = 'active';
  state.run.wave++;
  bus.emit('run:transitioned', { previousPhase: 'draft', phase: 'active' });
  assert.equal(cards[2], 'legendary_' + ownedSwarmLegendaryIds(state.run).at(-1));
}

export async function fight(t, { seed = 10, cards = 1, nodes = [], systems = [], light = true } = {}) {
  const sim = createSimulation({ seed, systems: [runSession, input, actions, flightV3, autoTargetAssist,
    ...systems, weapons, physics, combat, battle, swarmChain] });
  const { registry, state, bus } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  begin(sim, seed);
  for (let i = 0; i < cards; i++) prize(sim, 5 + i);
  state.run.pilot.nodes.push(...nodes);
  Object.assign(state.settings.gameplay, { lightSwarm: light, physicsBackend: 'rapier-dynamic' });
  state.player.combatProfile = 'crucible';
  const hull = 'ship_kestrel';
  const starter = NEW_GAME_STARTERS.find(s => s.shipId === hull);
  const ship = sim.spawn(makeShipEntitySpec(hull, { isPlayer: true, team: 0, player: state.player,
    pos: { x: 0, z: 0 }, rot: 0, fittings: swarmDoorFittings(starter) }));
  state.playerId = ship.id;
  registry.get('combat').ensureKernel();
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  const helm = registry.get('input');
  const volley = [], hits = [];
  const seen = new Map();
  bus.on('combat:fire', event => {
    if (event.ownerId !== ship.id) return;
    const shots = [];
    for (const p of state.entityIndex.projectiles) {
      if (p.ownerId !== ship.id || seen.get(p.id) === p.occupantGeneration) continue;
      seen.set(p.id, p.occupantGeneration);
      shots.push({ id: p.id, life: p.occupantGeneration, dir: p.rot, pos: { ...p.pos }, hot: p.data.hotStreak === true,
        damage: p.data.damage, gun: p.data.weaponId });
    }
    volley.push({ tick: state.tick, slot: event.hardpointIdx, origin: { ...event.origin }, dir: event.dir, shots });
  });
  bus.on('projectile:hit', p => {
    if (p.ownerId === ship.id) hits.push({ id: p.targetId, tick: state.tick, through: p.pierceThrough, damage: p.damage });
  });
  function fire(count, x = 550, z = 0) {
    const aim = { x, z, active: true };
    const start = volley.length;
    helm.ingestLaneDomEvent({ type: 'cursorProjection', ...aim });
    helm.ingestLaneDomEvent({ type: 'mousedown', button: 0, cursorWorld: aim });
    for (let tick = 0; tick < 120 * count && volley.length < start + count; tick++) sim.step();
    helm.ingestLaneDomEvent({ type: 'mouseup', button: 0, cursorWorld: aim });
    assert.equal(volley.length, start + count);
    return volley.slice(start);
  }
  const kill = count => bus.emit('swarm:broodKills', { count, cause: 'direct' });
  return { sim, ship, fire, hits, kill, meter: registry.get('swarmChain') };
}
