// Real breaks: F on the Rope, Rapier contacts, the wreck owners' own order.
import assert from 'node:assert/strict';
import { scalarHitToDamagePacket } from '../../src/combat/damage.js';
import { createSimulation, SIM_DT } from '../../src/core/sim.js';
import { createRunState } from '../../src/core/runState.js';
import { flightKeyDownDescriptor, flightKeyUpDescriptor } from '../../src/core/inputCapture.js';
import { physics } from '../../src/core/physics.js';
import { queuePhysicsImpulse } from '../../src/core/physicsAuthority.js';
import { planFoundryHall } from '../../src/data/foundryHall.js';
import { swarmFeel } from '../../src/data/swarmFeelProfile.js';
import { actions } from '../../src/systems/actions.js';
import { aftermathWrecks } from '../../src/systems/aftermathWrecks.js';
import { collisionConsequences } from '../../src/systems/collisionConsequences.js';
import { combat } from '../../src/systems/combat.js';
import { makeEnemySpawnSpec } from '../../src/systems/enemySpawnSpec.js';
import { ensureFoundryHall } from '../../src/systems/foundryHallRuntime.js';
import { haul } from '../../src/systems/haul.js';
import { consumeBreakup } from '../../src/systems/hullFracture.js';
import { input } from '../../src/systems/input.js';
import { masslineImpactDamage } from '../../src/systems/masslineImpactDamage.js';
import { masslineImpacts } from '../../src/systems/masslineImpacts.js';
import { masslineThrow } from '../../src/systems/masslineThrow.js';
import { mining } from '../../src/systems/mining.js';
import { survivalRewards } from '../../src/systems/survivalRewards.js';
import { heroBeat } from '../../src/systems/heroBeat.js';
import { makeShipEntitySpec } from '../../src/systems/ships.js';
import { tetherGameplay } from '../../src/systems/tetherGameplay.js';
import { tumbleStates } from '../../src/systems/tumbleStates.js';
import { applySwarmFeelSpec } from '../../src/systems/waveMaterialization.js';
import { wholeShipVisualForEntity } from '../../src/render/partsLibrary.js';

/** The real systems a rock on the Rope goes through, in a Swarm round, with the pilot at `start`. */
function swarmRoom(t, start) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences, physics, combat,
    aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul, heroBeat] });
  const { state, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player })).id;
  return sim;
}

function spawnFoe(sim, kind, pos) {
  const spec = makeEnemySpawnSpec(kind, 1, pos);
  Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
  Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
  return sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(sim.state)));
}

function spawnRock(sim, pos, mass) {
  return sim.spawn({ type: 'asteroid', pos, vel: { x: 0, z: 0 }, radius: 9,
    mass, hull: 400, hullMax: 400, physicsBody: { mass, dynamic: true }, data: { typeId: 'ast_common_rock' } });
}

/** Send the rock off along z and press F on it. */
async function ropeRock(sim, rock, speed) {
  const { state, registry } = sim;
  assert.ok(await registry.get('physics').prepareBackend(state, { reset: true }));
  queuePhysicsImpulse(rock, { x: 0, y: 0, z: speed * rock.mass }, { tick: 0, kind: 'test' });
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  sim.step(SIM_DT);
  const point = { ...rock.pos, active: true, screenX: 750, screenY: 320 };
  send({ type: 'cursorProjection', ...point, tetherPointer: point });
  send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  sim.step(SIM_DT);
  send(flightKeyUpDescriptor({ code: 'KeyF' }));
  assert.equal(state.player.tether.targetId, rock.id, 'F puts the rock on the Rope');
}

/**
 * A pilot in an open room swings a rock on the Rope through `ships` Wasps, one after another, and keeps swinging
 * with his hands off the engine. `each` is called after every step.
 */
export async function swingThrough(t, { ships = 0, mass = 30, speed = 190, ticks = 240, before = () => {}, each }) {
  const start = { x: 700, z: -650 };
  const sim = swarmRoom(t, start), { state } = sim;
  const rock = spawnRock(sim, { x: start.x + 75, z: start.z }, mass);
  await ropeRock(sim, rock, speed);
  before(sim, rock);
  for (let i = 0; i < ticks; i++) {
    if (i > 20 && i % 20 === 0 && state.haul.ships.length < ships) {
      spawnFoe(sim, 'wasp_swarmer', { x: rock.pos.x + rock.vel.x * 0.16, z: rock.pos.z + rock.vel.z * 0.16 });
    }
    sim.step(SIM_DT);
    each(sim, rock);
  }
  return { sim, state, rock };
}

/**
 * A pilot over the Foundry's floor swings a rock on the Rope through one real enemy. `heard` is what the bus
 * said of the events named in `hear`, each with its tick. `whole`: the ship has shed its plate before, so it
 * leaves one whole wreck.
 */
export async function breakWithRock(t, kind, { mass = 30, speed = 120, hear = [], whole = false } = {}) {
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const sim = swarmRoom(t, start), { state } = sim;
  ensureFoundryHall(state);
  const foe = spawnFoe(sim, kind, { x: start.x + 170, z: start.z });
  if (whole) consumeBreakup(foe);
  const live = wholeShipVisualForEntity(foe, { requiredWholeShip: true }).file;
  const rock = spawnRock(sim, { x: start.x + 170, z: start.z - foe.radius - 58 }, mass);
  const heard = [];
  for (const name of hear) sim.bus.on(name, p => heard.push({ name, tick: state.tick, p: structuredClone(p) }));
  await ropeRock(sim, rock, speed);
  for (let i = 0; i < 90 && foe.alive; i++) sim.step(SIM_DT);
  for (let i = 0; i < 3; i++) sim.step(SIM_DT);
  const wrecks = state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  return { state, heard, foe, live, wrecks, aboard: wrecks.find(e => e.collides === false) || null };
}

/**
 * The pilot's guns kill the ship his roped rock is flying at, and the rock sweeps its loose wreck up. He carries
 * it for `carry` ticks and lets go. `watch(sim, foe)` is called before the ship dies, and what it returns after every
 * step. `floor: false` is an arena in open space.
 */
export async function sweepUp(t, kind, { floor = true, carry = 40, ticks = 160, watch }) {
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  const sim = swarmRoom(t, start), { state, registry } = sim;
  if (floor) ensureFoundryHall(state);
  else state.run.arenaId = 'open_space';
  const foe = spawnFoe(sim, kind, { x: start.x + 170, z: start.z });
  // The taut line bends the rock's path in towards the pilot, so it starts that much further out.
  const run = foe.radius + 58, rock = spawnRock(sim, { x: start.x + 181, z: start.z - run }, 30);
  await ropeRock(sim, rock, 120);
  const each = watch(sim, foe);
  const packet = scalarHitToDamagePacket({ damage: 5000, damageType: 'kinetic', pos: { ...foe.pos }, shieldBypass: 1,
    subsystemShare: 0, source: { kind: 'weapon' } });
  registry.get('combat').kernel.routeDamage({ attackerId: state.playerId, targetId: foe.id, packet, origin: { kind: 'weapon', id: 'test' } });
  assert.equal(foe.alive, false, 'his guns kill it');
  for (let i = 0, aboard = 0; i < ticks; i++) {
    if (state.haul.ships.length && ++aboard === carry) {
      const send = event => registry.get('input').ingestLaneDomEvent(event);
      send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => null));
      sim.step(SIM_DT);
      send(flightKeyUpDescriptor({ code: 'KeyF' }));
    } else sim.step(SIM_DT);
    each();
  }
}
