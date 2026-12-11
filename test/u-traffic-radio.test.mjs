// fh2-u-traffic-radio: traffic ships talk on the radio in role.
// Drives the real producer: traffic.init + traffic.update over a real sector id, with the
// real voiceArbiter installed on the shared helpers (the arbiter the player hears).
// A calm hauler/courier/miner/patrol each keys one role line per 30 s of sim time, the
// line reaches the arbiter queue with its barkDirector:voice receipt, and a real fight
// (combat:damage through the bus, the emitter combat actually sends) silences the lane.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { TRAFFIC_RADIO_REGISTER } from '../src/data/barks.js';
import { traffic, TRAFFIC_RADIO_ROLE_GAP_S } from '../src/systems/traffic.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';

const ROLES = ['hauler', 'courier', 'miner', 'patrol'];

function makeShip(id, role, x, z) {
  return {
    id, type: 'ship', alive: true, team: 2, factionId: 'faction_free',
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 8,
    occupantGeneration: 1,
    data: {
      trafficRole: role,
      factionId: 'faction_free',
      intent: { strafe: 0, throttle: 1, boost: false, brake: false, fire: false, aim: 0 },
      ai: { fsm: 'cruise', passive: true },
    },
  };
}

function harness(roles = ROLES) {
  try { traffic.destroy(); } catch (_) {}
  // Fresh session clock: drop the previous harness's gunfire-ring stamps (simTime resets
  // to 10 here; in a real run it never goes backwards, so stamps never sit in the future).
  traffic._violenceRing = null;
  traffic._violenceWrite = 0;
  try { voiceArbiter.destroy(); } catch (_) {}
  const bus = createBus();
  const player = {
    id: 'player_1', type: 'ship', alive: true, team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 6,
    occupantGeneration: 1, data: {},
  };
  const station = {
    id: 'station_helios', type: 'station', alive: true,
    pos: { x: 900, z: 900 }, radius: 60, data: { stationId: 'station_helios' },
  };
  const ships = roles.map((role, i) => makeShip(`radio_${role}`, role, 200 + i * 40, 0));
  const entities = new Map([
    [player.id, player],
    [station.id, station],
    ...ships.map((s) => [s.id, s]),
  ]);
  const state = {
    mode: 'flight',
    simTime: 10,
    tick: 600,
    playerId: player.id,
    meta: { seed: 4242 },
    entities,
    entityList: [player, station, ...ships],
    traffic: {
      freighters: ships.map((s, i) => ({
        id: s.id, role: roles[i], pos: { ...s.pos }, vel: { x: 0, z: 0 }, rot: 0,
      })),
    },
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const helpers = {};
  voiceArbiter.init({ state, bus, helpers, registry: null });
  const receipts = [];
  bus.on('barkDirector:voice', (p) => { if (p && p.reason === 'traffic-radio') receipts.push(p); });
  traffic.init({ state, bus, helpers, registry: null });
  return { bus, state, helpers, player, ships, receipts };
}

function advance(h, from, to) {
  for (let t = from; t <= to; t++) {
    h.state.simTime = t;
    h.state.tick = Math.round(t * 60);
    traffic.update(1 / 60, h.state);
  }
}

function queueEntries() {
  const q = voiceArbiter.queue;
  return [...(q && q.active ? [q.active] : []), ...((q && q.pending) || [])];
}

test.afterEach(() => {
  try { traffic.destroy(); } catch (_) {}
  try { voiceArbiter.destroy(); } catch (_) {}
});

test('calm traffic of each role speaks one in-role line per 30 s through the arbiter', () => {
  const h = harness();
  advance(h, 10, 70);

  assert.ok(h.receipts.length >= ROLES.length, `radio receipts landed (${h.receipts.length})`);
  for (const role of ROLES) {
    const mine = h.receipts.filter((r) => r.register === role);
    assert.ok(mine.length >= 1, `${role} speaks at least once in 60 s`);
    assert.ok(mine[0].t <= 40, `${role} first line inside the first 30 s window (t=${mine[0].t})`);
    for (let i = 1; i < mine.length; i++) {
      assert.ok(mine[i].t - mine[i - 1].t >= TRAFFIC_RADIO_ROLE_GAP_S,
        `${role} lines respect the ${TRAFFIC_RADIO_ROLE_GAP_S} s cap (${mine[i - 1].t} -> ${mine[i].t})`);
    }
    for (const r of mine) {
      assert.ok(TRAFFIC_RADIO_REGISTER[role].includes(r.text), `${role} line comes from its role set: ${r.text}`);
      assert.equal(r.situation, `${role}-hail`);
      assert.equal(r.entityId, `radio_${role}`);
    }
  }

  // The lines reached the real arbiter queue, id-matched to their receipts (audible route).
  const queued = queueEntries().filter((e) => String(e.id || '').startsWith('trafficRadio:'));
  assert.ok(queued.length >= 1, 'arbiter queue holds traffic-radio entries');
  for (const entry of queued) {
    assert.equal(entry.channel, 'bark');
    assert.ok(h.receipts.some((r) => r.voiceId === entry.id), `queue entry ${entry.id} has its receipt`);
  }
});

test('a real gunfire hit silences lane radio until the fight passes', () => {
  const h = harness(['hauler']);
  advance(h, 10, 30);
  const before = h.receipts.length;
  assert.ok(before >= 1, 'hauler spoke while calm');

  // The same payload combat sends on a landed hit (applied damage, attacker, victim, pos).
  const tFight = 31;
  h.state.simTime = tFight;
  h.bus.emit('combat:damage', {
    applied: 12,
    attackerId: 'raider_1',
    targetId: 'radio_hauler',
    pos: { x: 200, z: 0 },
  });
  // Tick through the violence window and past the next due time: radio stays silent.
  advance(h, tFight, tFight + TRAFFIC_RADIO_ROLE_GAP_S + 2);
  const during = h.receipts.filter((r) => r.t > tFight && r.t <= tFight + 5);
  assert.equal(during.length, 0, 'no lane radio inside the fight window');

  // Once the ring expires the lane speaks again without any hand-reset.
  advance(h, tFight + TRAFFIC_RADIO_ROLE_GAP_S + 3, tFight + TRAFFIC_RADIO_ROLE_GAP_S + 10);
  assert.ok(h.receipts.length > before, 'radio resumes after the fight');
});

test('a hull whose AI is fighting does not key calm radio', () => {
  const h = harness(['courier']);
  const ship = h.ships[0];
  advance(h, 10, 25);
  const before = h.receipts.length;
  assert.ok(before >= 1, 'courier spoke while calm');

  ship.data.ai.fsm = 'attack';
  advance(h, 26, 26 + TRAFFIC_RADIO_ROLE_GAP_S + 5);
  assert.equal(h.receipts.length, before, 'no calm line while the hull fights');

  ship.data.ai.fsm = 'cruise';
  advance(h, 26 + TRAFFIC_RADIO_ROLE_GAP_S + 6, 26 + TRAFFIC_RADIO_ROLE_GAP_S + 12);
  assert.ok(h.receipts.length > before, 'radio resumes when the hull is calm again');
});
