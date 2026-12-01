import test from 'node:test';
import assert from 'node:assert/strict';
import { PilotBot, createBotWorldSnapshot } from '../src/testing/bots/pilotBot.js';

function entity(id, type, x, z, extra = {}) {
  return {
    id, type, pos: { x, z }, vel: { x: 0, z: 0 }, heading: 0,
    radius: 10, hull: 50, hullMax: 50, team: type === 'ship' ? 1 : 0, alive: true,
    ...extra,
  };
}

function stateFor(entities) {
  const map = new Map(entities.map((e) => [e.id, e]));
  return {
    tick: 60,
    simTime: 1,
    playerId: 1,
    entities: map,
    entityList: [...map.values()],
    player: {},
    ui: {},
    mode: 'flight',
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1 },
  };
}

test('snapshot exposes only player-facing body facts and HUD/run state', () => {
  const player = entity(1, 'ship', 0, 0, { team: 0 });
  const hostile = entity(2, 'ship', 100, 0);
  hostile.data = { ai: { secretPlan: true }, name: 'Wasp' };
  const snapshot = createBotWorldSnapshot(stateFor([player, hostile]));
  assert.equal(snapshot.player.id, 1);
  assert.equal(snapshot.hostiles.length, 1);
  assert.equal(snapshot.hostiles[0].label, 'Wasp');
  assert.equal(snapshot.hostiles[0].data, undefined);
  assert.equal(snapshot.run.wave, 1);
});

test('pilot produces device intent and a greppable intent line', () => {
  const player = entity(1, 'ship', 0, 0, { team: 0 });
  const hostile = entity(2, 'ship', 180, 0);
  const bot = new PilotBot({ persona: 'gunner:ordinary', seed: 73311 });
  const intent = bot.decide(createBotWorldSnapshot(stateFor([player, hostile])));
  assert.ok(intent.keys instanceof Set);
  assert.ok(intent.aim && Number.isFinite(intent.aim.x));
  assert.equal(typeof intent.fire, 'boolean');
  assert.match(intent.log, /\[bot gunner:ordinary\]/);
});

test('adventure contacts use the same hostility read as the player scanner', () => {
  const player = entity(1, 'ship', 0, 0, { team: 0 });
  const traffic = entity(2, 'ship', 100, 0);
  traffic.data = { trafficRole: 'hauler', ai: { passive: true }, name: 'Helios freight' };
  const raider = entity(3, 'ship', 140, 0);
  raider.data = { encounter: { id: 'first_haul' }, name: 'first-haul raider' };
  const state = stateFor([player, traffic, raider]);
  state.run = null;
  const snapshot = createBotWorldSnapshot(state);
  assert.deepEqual(snapshot.hostiles.map((h) => h.id), [3]);
});

