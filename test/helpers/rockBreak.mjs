// A real break: F on the Rope, Rapier contacts, the wreck owners' own order.
import assert from 'node:assert/strict';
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

/**
 * A pilot over the Foundry's floor swings a rock on the Rope through one real enemy. `heard` is what the bus
 * said of the events named in `hear`, each with its tick.
 */
export async function breakWithRock(t, kind, { mass = 30, speed = 120, hear = [] } = {}) {
  const sim = createSimulation({ seed: 4, systems: [input, actions, tumbleStates, collisionConsequences, physics, combat,
    aftermathWrecks, tetherGameplay, masslineImpacts, masslineThrow, masslineImpactDamage, survivalRewards, mining, haul, heroBeat] });
  const { state, registry } = sim;
  const solver = registry.get('physics');
  t.after(() => { solver._disableSg02DynamicAuthority(); sim.dispose(); });
  state.mode = 'flight';
  state.settings.gameplay.physicsBackend = 'rapier-dynamic';
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed: 4 });
  Object.assign(state.run, { arenaId: 'helios_core', wave: 1, phase: 'active' });
  const start = { ...planFoundryHall({ at: { x: 700, z: -650 } }).start };
  state.playerId = sim.spawn(makeShipEntitySpec('ship_kestrel', { isPlayer: true, team: 0, pos: start, player: state.player })).id;
  ensureFoundryHall(state);
  const spec = makeEnemySpawnSpec(kind, 1, { x: start.x + 170, z: start.z });
  Object.assign(spec.data, { runCohort: 'survival', runWave: 1 });
  Object.assign(spec.data.ai, { spawnContext: 'encounter', forcePlayerTarget: true, huntPlayer: true });
  const foe = sim.spawn(applySwarmFeelSpec(spec, kind, swarmFeel(state)));
  const live = wholeShipVisualForEntity(foe, { requiredWholeShip: true }).file;
  const rock = sim.spawn({ type: 'asteroid', pos: { x: start.x + 170, z: start.z - foe.radius - 58 }, vel: { x: 0, z: 0 }, radius: 9,
    mass, hull: 400, hullMax: 400, physicsBody: { mass, dynamic: true }, data: { typeId: 'ast_common_rock' } });
  const heard = [];
  for (const name of hear) sim.bus.on(name, p => heard.push({ name, tick: state.tick, p: structuredClone(p) }));
  assert.ok(await solver.prepareBackend(state, { reset: true }));
  queuePhysicsImpulse(rock, { x: 0, y: 0, z: speed * mass }, { tick: 0, kind: 'test' });
  const step = () => sim.step(SIM_DT);
  const send = event => registry.get('input').ingestLaneDomEvent(event);
  step();
  const point = { ...rock.pos, active: true, screenX: 750, screenY: 320 };
  send({ type: 'cursorProjection', ...point, tetherPointer: point });
  send(flightKeyDownDescriptor(state, { code: 'KeyF' }, () => point));
  step();
  send(flightKeyUpDescriptor({ code: 'KeyF' }));
  assert.equal(state.player.tether.targetId, rock.id, 'F puts the rock on the Rope');
  for (let i = 0; i < 90 && foe.alive; i++) step();
  for (let i = 0; i < 3; i++) step();
  const wrecks = state.entityList.filter(e => e.type === 'wreck' && e.alive !== false);
  return { state, heard, foe, live, wrecks, aboard: wrecks.find(e => e.collides === false) || null };
}
