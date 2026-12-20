import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { missions } from '../src/systems/missions.js';
import { barkDirector } from '../src/systems/barkDirector.js';
import { combatOutcome } from '../src/systems/combatOutcome.js';
import { lossLedger } from '../src/systems/lossLedger.js';
import { ships } from '../src/systems/ships.js';
import { traffic } from '../src/systems/traffic.js';

const HELIOS = 'sector_helios_prime';
const DT = 1 / 60;

function flight() {
  const state = createGameState(47);
  state.mode = 'flight';
  state.world.currentSectorId = HELIOS;
  const bus = createBus();
  const ctx = { state, bus, helpers: { voice: { say: () => true } }, registry: new Map() };
  function ship(x, team, data) {
    const e = { id: state.nextEntityId++, type: 'ship', team, alive: true, pos: { x, z: 0 },
      vel: { x: 0, z: 0 }, hull: 100, hullMax: 100, data };
    state.entities.set(e.id, e);
    state.entityList.push(e);
    return e;
  }
  state.playerId = ship(0, 0, { defId: 'ship_kestrel' }).id;
  state.player.ownedShips = [{ defId: 'ship_kestrel', fittings: [] }];
  function init(system) {
    const instance = Object.create(system);
    instance.init(ctx);
    return instance;
  }
  return { state, bus, ship, init, registry: ctx.registry };
}

function loaded(bus) {
  bus.emit('save:loaded', {
    slot: 1, visualGatePending: false, recovered: false,
    restoredEconomy: { credits: 0, cargoItems: {} },
    tensionDirector: null, tacticalAI: null, tacticalAIEntityBindings: [],
  });
}

test('LANE RECORD scans and retries the first Book interlude after New Game or a clock rewind', () => {
  const { state, init, registry } = flight();
  const requests = [];
  let ok = false;
  registry.set('encounterDirector', {
    requestAuthoredEncounter(request) {
      requests.push(request.data.interlude);
      return { ok };
    },
  });
  const system = init(missions);
  function step(now) {
    state.simTime = now;
    state.story.beatIndex = 1;
    requests.length = 0;
    system.update(DT, state);
    return requests.slice();
  }
  const due = ['unknown_vessel'];
  assert.deepEqual(step(900), due);
  assert.equal(system._interludeScanAt, 904);
  assert.equal(system._interludeRetryAt.unknown_vessel, 945);
  system.newGame();
  assert.equal(system._interludeScanAt, 0);
  assert.deepEqual(system._interludeRetryAt, {});
  ok = true;
  assert.deepEqual(step(0), due);
  assert.deepEqual(step(900), due);
  assert.deepEqual(step(901), [], 'the normal scan gap still applies');
  assert.deepEqual(step(0), due, 'rewind without a reset bypasses the old scan');
  ok = false;
  assert.deepEqual(step(900), due);
  assert.deepEqual(step(904), [], 'a refused request still backs off on the same clock');
  assert.deepEqual(step(0), due, 'a refusal in the future cannot delay this Book');
});

test('save:loaded keeps current voice windows and releases old combat, hail, scan and recognition deadlines', () => {
  const { state, bus, ship, init } = flight();
  const director = init(barkDirector);
  init(combatOutcome);
  init(ships);
  init(lossLedger);
  const heard = [];
  bus.on('barkDirector:voice', line => heard.push(line.situation));
  const miner = ship(60, 2, { trafficRole: 'miner', ai: {} });
  // An early save. The telegraph lull refuses this hail, so the sector has a radio row but no
  // voice window has been spent. serialize() hands back live references; the save owner copies them.
  state.simTime = 5;
  bus.emit('ai:telegraph', {});
  assert.equal(director._speak(miner, 'patrol-greeting', 'state'), false);
  assert.deepEqual(deadlines(), [0, 0, 0, 0], 'the early save holds no voice window');
  const earlySave = JSON.parse(JSON.stringify(director.serialize()));
  state.simTime = 900;
  ship(80, 2, { ai: { lawful: true, fsm: 'scan' } });
  ship(30, 2, { ai: {} }); // A nearby witness who has not already spoken.
  director.update(DT, state);
  const raider = ship(120, 1, { defId: 'ship_wasp', ai: { hostileTeams: [0] } });
  raider.alive = false;
  bus.emit('entity:killed', {
    id: raider.id, killerId: state.playerId, type: raider.type, pos: raider.pos, impactorId: null,
  });
  for (const situation of ['patrol-greeting', 'scan', 'hull-recognition']) {
    assert.ok(heard.includes(situation), `missing ${situation} among ${heard}`);
  }
  function deadlines() {
    const own = state.barkDirector;
    const sector = own.ambientBySector[HELIOS];
    return [own.postCombatSilenceUntil, sector.nextAt, sector.scanNextAt, own.hullRecognition.nextAt];
  }
  const before = deadlines();
  assert.equal(before[0], 908);
  assert.ok(before.every(at => at > 900));
  state.simTime = 903;
  loaded(bus);
  assert.deepEqual(deadlines(), before, 'Continue keeps the remaining five seconds of silence and all voice gaps');
  state.simTime = 10;
  // Same order as the save owner: restore('barkDirector'), then save:loaded.
  director.deserialize(earlySave);
  loaded(bus);
  assert.deepEqual(deadlines(), [0, 0, 0, 0],
    'restore replaces bark state on load, so no discarded-timeline deadline survives; a bare save:loaded clears nothing by design (LIFE-15)');
});

test('a scan takes the speaker’s turn on Continue but cannot block its greeting after a rewind', () => {
  const { state, bus, ship, init } = flight();
  const director = init(barkDirector);
  const crew = ship(60, 2, { trafficRole: 'miner', ai: { lawful: true, fsm: 'scan' } });
  const heard = [];
  bus.on('barkDirector:voice', line => heard.push([line.entityId, line.situation]));
  state.simTime = 900;
  director.update(DT, state);
  assert.deepEqual(heard, [[crew.id, 'scan']]);
  crew.data.ai = {};
  for (const now of [903, 10]) {
    state.simTime = now;
    state.tick = now * 60;
    loaded(bus);
    director.update(DT, state);
    assert.equal(heard.length, now === 903 ? 1 : 2);
  }
  assert.deepEqual(heard[1], [crew.id, 'patrol-greeting']);
});

test('lane chatter restarts after the first-sighting stagger on New Game and save:restoring', () => {
  for (const boundary of ['newGame', 'save:restoring']) {
    const { state, bus, ship, init } = flight();
    const director = init(barkDirector);
    const lanes = init(traffic);
    const miner = ship(60, 2, { trafficRole: 'miner', ai: {} });
    const heard = [];
    bus.on('barkDirector:voice', line => {
      if (line.reason === 'traffic-radio') heard.push([line.t, line.voiceId]);
    });
    function pass(start) {
      state.traffic.freighters = [{ id: miner.id, role: 'miner' }];
      state.simTime = start;
      lanes._stepTrafficRadio(state);
      state.simTime += 12; // First sighting staggers the role by 3–11 seconds.
      lanes._stepTrafficRadio(state);
    }
    pass(888);
    const firstId = `trafficRadio:${miner.id}:1`;
    assert.deepEqual(heard, [[900, firstId]]);
    if (boundary === 'newGame') {
      state.simTime = 0;
      director.newGame();
      lanes.newGame();
    } else {
      bus.emit('save:restoring', { slot: 1, source: 'save:restore:1' });
      state.simTime = 0;
      loaded(bus);
    }
    pass(0);
    assert.deepEqual(heard, [[900, firstId], [12, firstId]], boundary);
  }
});
