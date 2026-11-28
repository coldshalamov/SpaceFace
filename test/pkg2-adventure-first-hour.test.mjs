// Package 2 — Adventure's first hour: enemy senses, live trading trends, the progression
// cleanup, and the cargo bag contract.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  SENSE_STATE, evaluateAdventureSense, shouldBlockForAdventureSense,
  isAdventureSensesActive, resetAdventureSenses,
  DEFAULT_ADVENTURE_PERCEPTION_WU, SUSPICIOUS_RING_MULT, ADVENTURE_LEASH_WU,
} from '../src/ai/adventureSenses.js';
import { sectorTradeRead, regimeToTrend } from '../src/ui/map/chartTradeRead.js';
import { presentMarketDrivers, lastMoveCause } from '../src/ui/marketDriverPresenter.js';
import { STORY_BEATS } from '../src/data/missionsData.js';
import { COMMODITIES } from '../src/data/commodities.js';
import { WEAPONS } from '../src/data/weapons.js';
import { ADVENTURE_XP, installAdventureXp } from '../src/world/adventureXp.js';
import { bagModel } from '../src/ui/cargoBag.js';

function makeBus() {
  const handlers = new Map();
  const events = [];
  return {
    events,
    on(ev, fn) {
      const list = handlers.get(ev) || [];
      list.push(fn);
      handlers.set(ev, list);
      return () => {
        const arr = handlers.get(ev) || [];
        const i = arr.indexOf(fn);
        if (i >= 0) arr.splice(i, 1);
      };
    },
    emit(ev, payload) {
      events.push({ name: ev, payload });
      for (const fn of [...(handlers.get(ev) || [])]) fn(payload);
    },
    find(name) { return events.filter((e) => e.name === name); },
  };
}

// ── 1: Adventure enemy senses ────────────────────────────────────────────────
function senseWorld() {
  const state = {
    simTime: 0, playerId: 'pilot', run: { kind: 'adventure', phase: 'active' },
    entityList: [], entities: new Map(), world: {},
  };
  const pirate = {
    id: 'pirate1', type: 'ship', team: 2, alive: true, hull: 100, hullMax: 100,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data: { ai: {} },
  };
  const player = { id: 'pilot', type: 'ship', team: 1, pos: { x: 5000, z: 0 }, data: {} };
  state.entityList.push(pirate, player);
  return { state, pirate, player };
}

test('senses walk unaware -> suspicious -> engaged and back home again', () => {
  const { state, pirate, player } = senseWorld();
  // Far away: unaware.
  let res = evaluateAdventureSense(state, pirate, player);
  assert.equal(res.state, SENSE_STATE.UNAWARE);
  // Inside the outer ring but outside perception: suspicious.
  player.pos.x = DEFAULT_ADVENTURE_PERCEPTION_WU * SUSPICIOUS_RING_MULT - 40;
  res = evaluateAdventureSense(state, pirate, player, { nowS: 1 });
  assert.equal(res.state, SENSE_STATE.SUSPICIOUS);
  // Loitering in the ring past the alert fuse: engaged even outside perception.
  res = evaluateAdventureSense(state, pirate, player, { nowS: 1 + 2.6 });
  assert.equal(res.state, SENSE_STATE.ENGAGED, 'the alert fuse escalates a lingering contact');
  // Leaving entirely: engaged holds (it has seen you) until the leash logic bites.
  resetAdventureSenses(state);
  player.pos.x = 5000;
  res = evaluateAdventureSense(state, pirate, player, { nowS: 5 });
  assert.equal(res.state, SENSE_STATE.UNAWARE, 'a fresh evaluation far off stays unaware');
});

test('close contact engages at once; damage and wingman earshot engage instantly', () => {
  const { state, pirate, player } = senseWorld();
  player.pos.x = 200;
  const res = evaluateAdventureSense(state, pirate, player);
  assert.equal(res.state, SENSE_STATE.ENGAGED);

  resetAdventureSenses(state);
  player.pos.x = 5000;
  const shot = evaluateAdventureSense(state, pirate, player, { recentlyDamaged: true });
  assert.equal(shot.state, SENSE_STATE.ENGAGED, 'being shot is being seen');

  // Earshot: a wingman already fighting within 450 WU is the alarm.
  resetAdventureSenses(state);
  const wingman = {
    id: 'pirate2', type: 'ship', team: 2, pos: { x: 100, z: 0 }, data: { ai: {} },
    hull: 100, hullMax: 100, alive: true, vel: { x: 0, z: 0 },
  };
  state.entityList.push(wingman);
  evaluateAdventureSense(state, wingman, player, { recentlyDamaged: true });
  const heard = evaluateAdventureSense(state, pirate, player, { nowS: 2 });
  assert.equal(heard.state, SENSE_STATE.ENGAGED, 'the wingman\'s fight carries across earshot');
});

test('stealth halves perception; the leash sends a lost or wounded hunter home', () => {
  const { state, pirate, player } = senseWorld();
  player.pos.x = 700;
  let res = evaluateAdventureSense(state, pirate, player, { stealthFactor: 0.5 });
  assert.equal(res.perception, 450, 'stealth scales perception down');
  assert.notEqual(res.state, SENSE_STATE.ENGAGED, 'cloaked at 700 WU a 450 WU eye does not see');

  // Engaged, then the player is lost beyond the leash while the pirate drifts far off post.
  resetAdventureSenses(state);
  evaluateAdventureSense(state, pirate, player, { nowS: 0 });
  pirate.pos.x = ADVENTURE_LEASH_WU + 100;
  player.pos.x = 9000;
  res = evaluateAdventureSense(state, pirate, player, { nowS: 20 });
  assert.equal(res.state, SENSE_STATE.RETURNING, 'lost the player past the leash: turn for home');
  pirate.pos.x = 50;
  res = evaluateAdventureSense(state, pirate, player, { nowS: 21 });
  assert.equal(res.state, SENSE_STATE.UNAWARE, 'back on the post the watch resets');
});

test('swarm, scripted, and boss actors are exempt; the block adapter reads clean', () => {
  const { state, pirate, player } = senseWorld();
  state.run = { kind: 'survival', phase: 'active' };
  assert.equal(isAdventureSensesActive(state, pirate), false, 'the arena owns its own aggression');
  state.run = { kind: 'adventure', phase: 'active' };
  pirate.data.missionTag = 'mission_x';
  assert.equal(isAdventureSensesActive(state, pirate), false, 'scripted actors keep authored behavior');
  delete pirate.data.missionTag;
  player.pos.x = 5000;
  resetAdventureSenses(state);
  const blocked = shouldBlockForAdventureSense(state, pirate, player);
  assert.equal(blocked.blocked, true, 'unaware of the player: blocked');
  assert.equal(blocked.sense, SENSE_STATE.UNAWARE);
  player.pos.x = 200;
  const open = shouldBlockForAdventureSense(state, pirate, player);
  assert.equal(open.blocked, false, 'seen: the gate is open');
});

// ── 2: live trading trends ───────────────────────────────────────────────────
test('regimeToTrend maps every regime family and nothing else', () => {
  assert.equal(regimeToTrend('climb'), 'rising');
  assert.equal(regimeToTrend('squeeze'), 'rising');
  assert.equal(regimeToTrend('slide'), 'falling');
  assert.equal(regimeToTrend('glut'), 'falling');
  assert.equal(regimeToTrend('steady'), 'flat');
  assert.equal(regimeToTrend('swing'), 'flat');
  assert.equal(regimeToTrend('bogus'), null);
});

const IRON = COMMODITIES.find((c) => c.id === 'cmdty_ore_iron');

function marketState(nodes) {
  return {
    simTime: 1200, meta: { seed: 'pkg2' },
    economy: {
      markets: {
        station_helios: {
          cmdty_ore_iron: { eq: 100, equilibrium: 100, stock: 100, price: 50 },
        },
      },
    },
    world: {},
    player: nodes ? { pilot: { nodes } } : {},
  };
}

test('every pilot sees the short-term trend; Market Sense adds the duration', () => {
  const cycle = { kind: 'climb', label: 'Climbing', elapsed: 600, duration: 1800 };
  const plain = presentMarketDrivers({ state: marketState(null), stationId: 'station_helios', commodity: IRON, entry: {}, cycle });
  const trendDriver = plain.primary.find((d) => d.id === 'cycle');
  assert.ok(trendDriver, 'the trend row shows for a pilot with no perks');
  assert.match(trendDriver.explanation, /trend/i);
  assert.doesNotMatch(trendDriver.explanation, /Running for/, 'no duration without Market Sense');

  const reader = presentMarketDrivers({ state: marketState(['trader_market_sense']), stationId: 'station_helios', commodity: IRON, entry: {}, cycle });
  const senseDriver = reader.primary.find((d) => d.id === 'cycle');
  assert.match(senseDriver.explanation, /Running for 10 min/, 'Market Sense reads the elapsed duration');
});

test('lastMoveCause falls back to the regime for every pilot, duration with Market Sense', () => {
  const plain = lastMoveCause({ state: marketState(null), stationId: 'station_helios', commodity: IRON, entry: {} });
  assert.match(plain.text, /^Last move: /);
  const sensed = lastMoveCause({ state: marketState(['trader_market_sense']), stationId: 'station_helios', commodity: IRON, entry: {} });
  assert.match(sensed.text, /^Last move: /);
  if (plain.kind === 'cycle') {
    assert.doesNotMatch(plain.text, /\(\d+ min\)/, 'no duration without Market Sense');
    assert.match(sensed.text, /\(\d+ min\)/, 'Market Sense appends the duration');
  }
});

test('sectorTradeRead carries a live regime on each sector row', () => {
  const state = marketState(null);
  state.player.marketMemory = {
    station_helios: { cmdty_ore_iron: { buy: 48, sell: 52, seenAt: 1100 } },
  };
  const sectors = [{ id: 'sec1', stations: [{ id: 'station_helios' }] }];
  const read = sectorTradeRead(state, 'cmdty_ore_iron', sectors);
  const row = read.bySector.get('sec1');
  assert.ok(row, 'the sector row resolves');
  assert.ok(row.trend === 'rising' || row.trend === 'falling' || row.trend === 'flat', `live trend present, got ${row.trend}`);
  assert.ok(row.regime, 'the regime kind rides the row');
  assert.ok(row.regimeLabel, 'the regime label rides the row');
});

// ── 3: first-hour progression cleanup ────────────────────────────────────────
test('opening mission carries zero research points (R1/W5-1)', () => {
  const beat0 = STORY_BEATS[0];
  assert.equal(beat0.reward.rp, undefined, 'no rp on the first mission');
  assert.equal(beat0.reward.credits, 450);
  assert.equal(beat0.reward.unlock, 'mod_mining_laser_s');
});

test('tier 1-2 guns are bought, not research-gated (R7)', () => {
  const early = ['wpn_pulse_laser_m', 'wpn_bank_stream_m', 'wpn_autocannon_m', 'wpn_railgun_m',
    'wpn_missile_rack_m', 'wpn_concussion_cannon_m', 'wpn_vector_mine_m',
    'wpn_gravity_marker_s', 'wpn_momentum_sink_s', 'wpn_inertial_shunt_s'];
  for (const id of early) {
    const def = WEAPONS.find((w) => w.id === id);
    assert.ok(def, `${id} exists`);
    assert.equal(def.requiresTech, undefined, `${id} carries no tech gate`);
  }
  // Tier 3+ exotic guns keep their research gates.
  const plasma = WEAPONS.find((w) => w.id === 'wpn_plasma_cannon_m');
  assert.ok(plasma.requiresTech, 'tier 3 plasma stays research-gated');
});

test('sector scan XP is capped per sector and resets on a new game (W4-5)', () => {
  assert.equal(ADVENTURE_XP.poiDiscovery, 15);
  assert.equal(ADVENTURE_XP.poiSectorCap, 60);
  const bus = makeBus();
  const state = { simTime: 0, run: { kind: 'adventure', phase: 'active' }, world: { currentSectorId: 'sector_helios' }, entities: new Map(), player: {} };
  installAdventureXp({ state, bus });
  // Twenty discoveries in one scan: the sector cap bites at 60.
  for (let i = 0; i < 20; i += 1) bus.emit('poi:discovered', { sectorId: 'sector_helios' });
  const xpEvents = bus.find('pilot:xpEarned');
  const total = xpEvents.reduce((sum, e) => sum + e.payload.xp, 0);
  assert.equal(total, 60, 'twenty POIs in one sector pay exactly the 60 XP cap');
  // Another sector pays its own cap.
  bus.emit('poi:discovered', { sectorId: 'sector_tethys' });
  const after = bus.find('pilot:xpEarned').reduce((sum, e) => sum + e.payload.xp, 0);
  assert.equal(after, 75, 'a new sector pays its own discovery XP');
  // A new game resets the ledger.
  bus.emit('game:newGame', {});
  bus.emit('poi:discovered', { sectorId: 'sector_helios' });
  const final = bus.find('pilot:xpEarned').reduce((sum, e) => sum + e.payload.xp, 0);
  assert.equal(final, 90, 'the cap resets on a new game');
});

// ── 4: cargo bag contract ────────────────────────────────────────────────────
test('bagModel reads the cargo tab with slots, capacity, and the droppable contract', () => {
  const state = {
    player: {
      cargo: {
        capacity: 8,
        slots: [
          { kind: 'commodity', commodityId: 'cmdty_iron', name: 'Iron', qty: 10, cap: 20, sealed: false, illegal: false },
          null,
        ],
      },
    },
  };
  const model = bagModel(state, 'cargo');
  assert.equal(model.droppable, true, 'cargo drops in space');
  assert.equal(model.slots[0].commodityId, 'cmdty_iron');
  assert.equal(model.overCapacity, false);
  const gear = bagModel(state, 'gear');
  assert.equal(gear.droppable, false, 'gear stays aboard until a station');
});
