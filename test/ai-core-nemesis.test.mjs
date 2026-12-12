import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { cloak } from '../src/systems/cloak.js';
import { adventureManeuverFor } from '../src/ai/core/actions.js';
import { namedFrameFor } from '../src/ai/core/worldView.js';
import { driveCounterplay } from '../src/ai/counterplay/live.js';
import { freshEpisode, freshNemesis } from '../src/nemesis/model.js';
import { admitEvidence, prepareNemesisPlan } from '../src/nemesis/learning.js';

function encounter(t) {
  const sim = createSimulation({ seed: 51, systems: [aiPorts, cloak], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  state.timeScale = 1;
  state.runtime = { ...state.runtime, features: { massline2: { enabled: true, cloak: true } } };
  const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 180, z: 0 }, vel: { x: 40, z: 0 } });
  state.playerId = player.id;
  const rival = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 },
    data: { ai: {}, nemesis: { encounterId: 'hunt', role: 'boss' } } });
  const memory = state.nemesis = freshNemesis();
  const episode = freshEpisode('last-hunt', 0);
  for (let i = 0; i < 3; i++) admitEvidence(memory, episode, { style: 'tether', key: 'sling-' + i });
  memory.episodes.push(episode);
  const plan = prepareNemesisPlan(memory, 1);
  assert.equal(plan.primary, 'tether');
  memory.active = { id: 'hunt', bossId: rival.id, crewIds: [rival.id], plan, startedAt: 0, actChangedAt: 0 };
  return { sim, state, player, rival, sensors: sim.helpers.aiSensors };
}

test('a captain who learned the sling cuts across the wake only on a confirmed sighting', t => {
  const { sim, state, player, rival, sensors } = encounter(t);
  for (let i = 0; i < 12; i++) sim.spawn({ type: 'asteroid', pos: { x: 100, z: 70 + i }, radius: 6 });
  const read = frame => frame.contacts.map(({ id, kind, valid, visible, confidence, pos }) =>
    [id, kind, valid, visible, confidence, pos]);
  assert.deepEqual(read(namedFrameFor(sensors, rival.id, 0)), read(sensors.frameFor(rival.id, 0)));
  const request = { entityId: rival.id, kind: 'intercept', forceLocal: { forward: 1, right: 0 } };
  const shaped = adventureManeuverFor(request, state, rival, sensors);
  assert.equal(shaped.reason, 'nemesis:committed_counter');
  assert.ok(shaped.targetHeading > 1, 'cuts across the flight line instead of following the tail');
  player.pos.x = 600;
  state.player.ownedShips = [{ fittings: ['mod_cloak_mk1'] }];
  state.player.activeShipIndex = 0;
  state.input.actions = { cloakToggle: true };
  state.tick++;
  state.simTime = 0.2;
  sim.registry.get(cloak.name).update(1 / 60, state);
  assert.equal(state.massline2.cloak.active, true);
  const ghost = namedFrameFor(sensors, rival.id, state.tick).contacts.find(c => c.id === player.id);
  assert.equal(ghost.visible, false);
  assert.equal(adventureManeuverFor(request, state, rival, sensors), request, 'a fading fix never directs the counter');
});

test('specialist movement shares its live observation and retains only detached delay memory', t => {
  const { sim, state, player, rival, sensors } = encounter(t);
  rival.data.ai.counterplayDoctrineId = 'cp_collateral_hold';
  const ctx = { state, bus: sim.bus, helpers: sim.helpers };
  const routes = [];
  let reads = 0;
  const sensorPort = { liveNamedFrameFor(id, tick) { reads++; return sensors.liveNamedFrameFor(id, tick); } };
  const maneuverPort = { request(packet, frame) {
    routes.push(adventureManeuverFor(packet, state, rival, sensorPort, frame));
    return true;
  } };
  const fly = () => driveCounterplay({ ctx, entities: [rival], sensorPort, maneuverPort });
  fly();
  const first = rival.data.ai.counterplayMemory.delay[0].contacts.find(c => c.id === player.id);
  assert.equal(first.pos.x, 180);
  assert.equal(rival.data.intent.fire, false, 'the specialist must wait out the reaction delay');
  player.pos.x = 216;
  state.tick++;
  fly();
  assert.equal(reads, 2, 'one fresh observation per move, including the rival correction');
  assert.equal(routes.length, 2);
  assert.equal(first.pos.x, 180);
  assert.equal(rival.data.ai.counterplayMemory.delay.at(-1).contacts.find(c => c.id === player.id).pos.x, 216);
});
