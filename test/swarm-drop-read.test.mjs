// What a screen may say about the timed Swarm bonuses: the same seconds in the live simulation and on
// the page behind a worker. Real round owner, real core clock, real mirror differ.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { SWARM_DROP_BY_ID } from '../src/data/swarmDrops.js';
import { canonicalSystemId, PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/sim/schedule.js';
import { applyDomainPathUpdate } from '../src/sim/runtime/simFacade.js';
import { createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { readSwarmDropTimers } from '../src/systems/runModifierReads.js';
import { runSession } from '../src/systems/runSession.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun, WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';

const IDS = ['heavy_hands', 'dead_weight', 'double_scrap', 'loose_cannon', 'magnet'];
const full = (id) => SWARM_DROP_BY_ID.get(id).durationS;
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} is not ${b}`);

function seat(t) {
  resetCrucibleMetaForTests();
  const gun = { name: 'weapons', init() {}, update() {}, _spawnProjectile() {} };
  const byId = new Map([runSession, survivalRewards, swarmDrops, survivalRun, gun].map((s) => [canonicalSystemId(s.name), s]));
  const ordered = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  const sim = createSimulation({
    seed: 1, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER),
    helpers: { routeCombatDamage: () => ({ ok: true }) },
  });
  t.after(() => { sim.dispose(); resetCrucibleMetaForTests(); });
  const { state, bus } = sim;
  state.mode = 'flight';
  state.fields ??= {};
  const pilot = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 8, hull: 100, hullMax: 100, data: {} });
  state.playerId = pilot.id;

  const differ = createDomainDiffer(), domains = new Map(), page = {};
  const h = {
    state, bus, page,
    drops: sim.registry.get('swarmDrops'),
    give: (id) => h.drops._applyDrop(SWARM_DROP_BY_ID.get(id), pilot, null, state.run),
    wait(s) { state.simTime += s - SIM_DT; sim.step(); },
    until(phase) {
      for (let i = 0; i < 400 && state.run.phase !== phase; i++) sim.step();
      assert.equal(state.run.phase, phase);
    },
    openBreak() { bus.emit(WAVE_CLEARED_SEAM, { wave: state.run.wave }); h.until('draft'); },
    launch() {
      bus.emit('run:breathEndRequested', { wave: state.run.wave, runToken: state.run.retireToken });
      h.until('active');
    },
    /** One worker reply. Returns how many times it sent the leaf the clocks travel in. */
    publish() {
      const sent = differ.diff(state, ++h.passes).updates.filter((u) => u.segs[0] === 'fields');
      for (const u of sent) applyDomainPathUpdate(domains, structuredClone(u));
      page.fields = domains.get('fields');
      page.simTime = state.simTime;
      return sent.length;
    },
    passes: 0,
    /** Live timers by id, after checking that the page says the same. */
    read() {
      h.publish();
      const live = readSwarmDropTimers(state);
      assert.deepEqual(readSwarmDropTimers(page), live, 'the page agrees');
      return Object.fromEntries(live.map((r) => [r.id, r]));
    },
  };
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 1, arenaId: 'helios_core' });
  bus.emit('run:loadoutReady', {});
  h.until('active');
  return h;
}

test('each bonus reads its full time when granted and is gone at its end', (t) => {
  const h = seat(t);
  assert.deepEqual(h.read(), {});
  IDS.forEach(h.give);
  assert.deepEqual(readSwarmDropTimers(h.state).map((r) => r.id), IDS);
  const at = h.read();
  for (const id of IDS) {
    near(at[id].remainingS, full(id), id);
    assert.equal(at[id].held, false, id);
  }
  h.wait(1.25);
  for (const id of IDS) near(h.read()[id].remainingS, full(id) - 1.25, `${id} unrounded`);
  const start = h.state.simTime - 1.25;
  // Two bonuses share a length, so step through the distinct ends.
  for (const end of [...new Set(IDS.map(full))].sort((a, b) => a - b)) {
    h.wait(start + end - 0.02 - h.state.simTime);
    assert.deepEqual(Object.keys(h.read()), IDS.filter((id) => full(id) >= end), `just before ${end}s`);
    h.wait(0.04);
    assert.deepEqual(Object.keys(h.read()), IDS.filter((id) => full(id) > end), `just after ${end}s`);
  }
  assert.deepEqual(h.read(), {});
});

test('bonuses with no clock are never listed', (t) => {
  const h = seat(t);
  for (const id of ['full_rack', 'big_bang', 'free_forge']) h.give(id);
  assert.deepEqual(h.read(), {});
});

test('a break holds the four fighting bonuses at the same number while Magnet runs on', (t) => {
  const h = seat(t);
  IDS.forEach(h.give);
  h.openBreak();
  h.give('magnet');
  const before = h.read();
  h.wait(2);
  const during = h.read();
  for (const id of IDS.slice(0, 4)) {
    assert.equal(during[id].held, true, id);
    assert.equal(during[id].remainingS, before[id].remainingS, id);
  }
  assert.equal(during.magnet.held, false);
  near(during.magnet.remainingS, before.magnet.remainingS - 2, 'magnet');
  h.wait(90);
  assert.equal(h.read().magnet, undefined);

  h.give('dead_weight');
  assert.deepEqual(h.read().dead_weight, { id: 'dead_weight', remainingS: full('dead_weight'), held: true });

  while (h.state.run.pilot?.offer) {
    h.bus.emit('run:pilotCardRequested', { index: h.state.run.pilot.offer.cards.findIndex(Boolean) });
  }
  h.launch();
  const after = h.read();
  assert.equal(after.heavy_hands.held, false);
  near(after.heavy_hands.remainingS, before.heavy_hands.remainingS, 'the held seconds come back');
  h.wait(1);
  near(h.read().heavy_hands.remainingS, before.heavy_hands.remainingS - 1, 'and run again');
});

test('two cannons read as the one that lasts longest, and a wreck counts for nothing', (t) => {
  const h = seat(t);
  h.give('loose_cannon');
  h.wait(3);
  h.give('loose_cannon');
  near(h.read().loose_cannon.remainingS, full('loose_cannon'), 'the newer one');
  const [older, newer] = h.state.entityList.filter((e) => e.data?.looseCannon);
  newer.alive = false;
  near(h.read().loose_cannon.remainingS, full('loose_cannon') - 3, 'the survivor, before the next step');
  older.alive = false;
  assert.deepEqual(h.read(), {});
});

test('the worker sends end times once and stays quiet while they run or wait', (t) => {
  const h = seat(t);
  h.publish();
  for (const id of IDS.slice(0, 4)) h.give(id);
  assert.equal(h.publish(), 1);
  assert.deepEqual(Object.keys(h.page.fields.swarmDropClocks).sort(), ['heldAt', ...IDS].sort(), 'nothing else crosses');
  for (let i = 0; i < 30; i++) { h.wait(0.1); assert.equal(h.publish(), 0, 'running'); }
  h.openBreak();
  assert.equal(h.publish(), 1, 'the hold');
  for (let i = 0; i < 30; i++) { h.wait(1); assert.equal(h.publish(), 0, 'waiting'); }

  // The page's own clock ends a bonus that no packet has ended yet.
  h.launch();
  h.publish();
  h.page.simTime += 60;
  assert.deepEqual(readSwarmDropTimers(h.page), []);
});

test('a reload or the end of the run clears both readings', (t) => {
  const h = seat(t);
  IDS.forEach(h.give);
  assert.equal(Object.keys(h.read()).length, 5);
  h.bus.emit('save:loaded', {});
  assert.deepEqual(h.read(), {});
  IDS.forEach(h.give);
  h.bus.emit('run:endRequested', { outcome: 'aborted', reason: 'test' });
  assert.deepEqual(h.read(), {});
});

test('reading changes nothing, and an idle read makes nothing', (t) => {
  const h = seat(t);
  assert.equal(readSwarmDropTimers(h.state), readSwarmDropTimers(h.page), 'one shared empty list');
  assert.equal(readSwarmDropTimers(null), readSwarmDropTimers(h.state));
  assert.equal(h.drops.dropClocks(), null);
  const keys = Object.keys(h.state);
  IDS.forEach(h.give);
  const own = () => JSON.stringify([h.state.swarmDropHeavyHandsUntil, h.state.swarmDropMagnetUntil, h.drops._heldAt,
    h.drops._deadWeightUntil, h.drops._doubleScrapUntil, [...h.drops._turrets]]);
  const before = own();
  for (let i = 0; i < 5; i++) readSwarmDropTimers(h.state);
  assert.equal(own(), before);
  assert.deepEqual(Object.keys(h.state), keys);
});
