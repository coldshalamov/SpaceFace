// The timed Swarm bonuses count fighting time. The cards and the bench stop the sim clock, but the
// open floor between rounds does not, and it has no time limit. Real round owner, real core clock.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { SWARM_DROP_BY_ID } from '../src/data/swarmDrops.js';
import { swarmFloorOpen } from '../src/data/swarmFloor.js';
import { canonicalSystemId, PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER } from '../src/sim/schedule.js';
import { runSession } from '../src/systems/runSession.js';
import { swarmDropMagnetRange } from '../src/systems/mining.js';
import { resetCrucibleMetaForTests } from '../src/systems/survivalRecords.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun, WAVE_CLEARED_SEAM } from '../src/systems/survivalRun.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';

const BREAK_S = 90; // longer than every one of the four bonuses
const FIGHTING = ['heavy_hands', 'dead_weight', 'double_scrap', 'loose_cannon'];
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} is not ${b}`);

function seat(t) {
  resetCrucibleMetaForTests();
  const shots = [], hits = [];
  const gun = { name: 'weapons', init() {}, update() {}, _spawnProjectile: (owner) => { shots.push(owner.id); } };
  const systems = [runSession, survivalRewards, swarmDrops, survivalRun, gun];
  const byId = new Map(systems.map((s) => [canonicalSystemId(s.name), s]));
  const ordered = (ids) => ids.map((id) => byId.get(id)).filter(Boolean);
  const sim = createSimulation({
    seed: 1, systems: ordered(PRODUCTION_INIT_ORDER), updateOrder: ordered(PRODUCTION_UPDATE_ORDER),
    helpers: { routeCombatDamage(r) { hits.push(r.targetId); return { ok: true }; } },
  });
  t.after(() => { sim.dispose(); resetCrucibleMetaForTests(); });
  const { state, bus } = sim;
  const drops = sim.registry.get('swarmDrops');
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 1, pos: { x: 0, z: 0 }, radius: 8, hull: 100, hullMax: 100, data: {} });
  state.playerId = pilot.id;

  const until = (phase) => {
    for (let i = 0; i < 400 && state.run.phase !== phase; i++) sim.step();
    assert.equal(state.run.phase, phase);
  };
  const begin = () => {
    bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: 1, arenaId: 'helios_core' });
    bus.emit('run:loadoutReady', {});
    until('active');
  };
  const clear = () => {
    bus.emit(WAVE_CLEARED_SEAM, { wave: state.run.wave });
    until('draft');
  };
  const launch = () => {
    bus.emit('run:breathEndRequested', { wave: state.run.wave, runToken: state.run.retireToken });
    until('active');
  };
  // The pilot takes the hand, then the floor is open to fly and shop on.
  const takeHand = () => {
    for (let n = 0; state.run.pilot?.offer; n++) {
      assert.ok(n < 4, 'hand settled');
      bus.emit('run:pilotCardRequested', { index: state.run.pilot.offer.cards.findIndex(Boolean) });
    }
  };
  const wait = (s) => { state.simTime += s - SIM_DT; sim.step(); };
  const give = (id) => drops._applyDrop(SWARM_DROP_BY_ID.get(id), pilot, null, state.run);
  const left = (id) => ({
    heavy_hands: () => state.swarmDropHeavyHandsUntil,
    dead_weight: () => drops._deadWeightUntil,
    double_scrap: () => drops._doubleScrapUntil,
    loose_cannon: () => [...drops._turrets.values()][0]?.until,
  }[id]() - drops._fightNow());
  const on = {
    heavy_hands: () => drops.isHeavyHandsActive(), dead_weight: () => drops.isDeadWeightActive(),
    double_scrap: () => drops.isDoubleScrapActive(), loose_cannon: () => drops.activeTurretCount() === 1,
  };
  const foe = (x, z) => sim.spawn({ type: 'ship', team: 3, pos: { x, z }, radius: 8, mass: 20, hull: 50, hullMax: 50,
    data: { combat: { targetId: pilot.id } } });
  const pay = (reason) => {
    const before = state.run.credits;
    bus.emit('run:awardRequested', { credits: 10, reason, wave: state.run.wave });
    return state.run.credits - before;
  };
  return { sim, state, bus, drops, pilot, shots, hits, until, begin, clear, launch, takeHand, wait, give, left, on, foe, pay };
}

/** Round two is cleared and the pilot is flying the open floor. */
function floor(t, before = () => {}) {
  const h = seat(t);
  h.begin();
  h.clear();
  h.takeHand();
  h.launch();
  assert.equal(h.state.run.wave, 2);
  before(h);
  h.clear();
  h.takeHand();
  assert.equal(swarmFloorOpen(h.state.run), true);
  return h;
}

test('the open floor runs the sim clock for as long as the pilot stays', (t) => {
  const h = floor(t);
  const at = h.state.simTime;
  for (let i = 0; i < 600; i++) h.sim.step();
  near(h.state.simTime - at, 10, 'sim seconds spent on the floor');
  assert.equal(h.state.run.phase, 'draft');
});

for (const id of FIGHTING) {
  test(`${id} keeps its exact fighting seconds through a long break`, (t) => {
    const h = floor(t, (x) => { x.give(id); x.wait(5); });
    const held = h.left(id);
    const full = SWARM_DROP_BY_ID.get(id).durationS;
    assert.ok(held > full - 7 && held < full - 5, `only the fight and its cleanup were spent: ${held}`);
    h.wait(BREAK_S);
    near(h.left(id), held, 'on the floor');
    h.launch();
    assert.equal(h.on[id](), true, 'working again');
    near(h.left(id), held, 'when the next foes arrive');
    h.wait(held - 0.01);
    assert.equal(h.on[id](), true, 'just before the edge');
    h.wait(0.02);
    assert.equal(h.on[id](), false, 'just after the edge');
  });

  test(`${id} earned or renewed during a break starts with its full time`, (t) => {
    const h = floor(t, (x) => { if (id !== 'loose_cannon') x.give(id); });
    h.wait(30);
    h.give(id);
    h.wait(BREAK_S);
    h.launch();
    near(h.left(id), SWARM_DROP_BY_ID.get(id).durationS, 'full time');
    assert.equal(h.on[id](), true);
  });

  test(`${id} that ran out in the fight does not come back`, (t) => {
    const h = floor(t, (x) => { x.give(id); x.wait(SWARM_DROP_BY_ID.get(id).durationS + 0.01); });
    h.wait(BREAK_S);
    h.launch();
    assert.equal(h.on[id](), false);
  });
}

test('the bench stop holds the same seconds from the cards to the next fight', (t) => {
  const h = seat(t);
  h.begin();
  h.give('dead_weight');
  const held = h.left('dead_weight');
  const go = (nextPhase) => {
    h.bus.emit('run:transitionRequested', { expectedPhase: h.state.run.phase, nextPhase, reason: 'test' });
    assert.equal(h.state.run.phase, nextPhase);
  };
  go('cleanup');
  for (const phase of ['draft', 'refit', 'wave_intro']) { go(phase); h.state.simTime += 40; }
  go('active');
  near(h.left('dead_weight'), held, 'fighting seconds');
});

test('a bonus held through a break pays nothing extra and fires nothing', (t) => {
  const h = floor(t, (x) => FIGHTING.forEach(x.give));
  const rock = h.foe(300, 300), straggler = h.foe(60, 25);
  h.bus.emit('massline:throw', { payloadId: rock.id });
  for (let i = 0; i < 120; i++) h.sim.step();
  h.bus.emit('tether:whipImpact', { targetId: rock.id, victimId: straggler.id, slung: true });
  assert.deepEqual(h.shots, []);
  assert.deepEqual(h.hits, []);
  assert.equal(h.drops.isHeavyHandsActive(), false);
  assert.equal(h.pay('chip_scooped'), 10);
  assert.equal(h.drops.killScrap(10), 10);

  h.launch();
  h.sim.step();
  h.bus.emit('tether:whipImpact', { targetId: rock.id, victimId: straggler.id, slung: true });
  assert.equal(h.shots.length, 1, 'one shot, with no burst saved up');
  assert.deepEqual(h.hits, [straggler.id]);
  assert.equal(h.drops.isHeavyHandsActive(), true);
  assert.equal(h.pay('chip_scooped'), 20);
});

test('Double Scrap still doubles the chips swept up as the break opens', (t) => {
  const h = seat(t);
  h.begin();
  h.give('double_scrap');
  h.bus.emit(WAVE_CLEARED_SEAM, { wave: 1 });
  h.until('cleanup');
  // A chip from the last kill, after the sweep at the clear itself.
  h.sim.registry.get('survivalRewards')._ensure().entitlements.late = { credits: 10, wave: 1, settled: false };
  const paid = [];
  h.bus.on('run:awardRequested', (p) => { if (/^sweep:|doubleScrapBonus$/.test(p.reason)) paid.push([p.reason, p.credits]); });
  h.until('draft');
  assert.deepEqual(paid.sort(), [['swarm:doubleScrapBonus', 10], ['sweep:cleanup', 10]]);
});

test('a real pause spends nothing and adds nothing, in a fight or on the floor', (t) => {
  const h = floor(t, (x) => {
    x.give('double_scrap');
    const before = x.left('double_scrap');
    x.bus.emit('sim:pause', {});
    x.drops.update(SIM_DT);
    x.bus.emit('sim:resume', {});
    near(x.left('double_scrap'), before, 'paused in the fight');
  });
  const held = h.left('double_scrap');
  h.bus.emit('sim:pause', {});
  h.drops.update(SIM_DT);
  h.bus.emit('sim:resume', {});
  h.launch();
  near(h.left('double_scrap'), held, 'paused on the floor');
});

test('Magnet keeps pulling loot into the break and ends on its own clock', (t) => {
  const h = floor(t, (x) => x.give('magnet'));
  assert.ok(swarmDropMagnetRange(h.state) > 0, 'still pulling as the floor opens');
  h.wait(5);
  assert.equal(swarmDropMagnetRange(h.state), 0);
});

test('a run left during a break hands nothing to the next one', (t) => {
  const h = floor(t, (x) => FIGHTING.forEach(x.give));
  const turret = h.state.entityList.find((e) => e.data?.looseCannon);
  h.wait(BREAK_S);
  h.bus.emit('run:endRequested', { outcome: 'aborted', reason: 'test' });
  for (const id of FIGHTING) assert.equal(h.on[id](), false, id);
  assert.notEqual(h.state.entities.get(turret.id)?.alive, true, 'the turret went with its run');
  h.bus.emit('run:transitionRequested', { expectedPhase: 'ended', nextPhase: 'inactive', reason: 'test' });
  h.begin();
  for (const id of FIGHTING) {
    assert.equal(h.on[id](), false, id);
    h.give(id);
    near(h.left(id), SWARM_DROP_BY_ID.get(id).durationS, id);
  }
});
