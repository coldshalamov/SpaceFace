// META-01: deeper rounds pay more Scrap. Measured by flying the shipped rounds, not from a table.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { swarmDepthPay } from '../src/data/swarmScrap.js';
import { SURVIVAL_ARENAS } from '../src/data/survivalArenas.js';
import { battle } from '../src/systems/battle.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { createCircuitState } from '../src/systems/survivalCircuit.js';
import { flyRound, paidThrough, roundPay } from './helpers/swarm-round-pay.mjs';

const swarm = (wave, more = {}) => ({ kind: 'survival', ruleset: 'swarm', wave, ...more });
const between = (value, low, high, what) => assert.ok(value >= low && value <= high, `${what}: ${value}, wanted ${low} to ${high}`);
/** Guessed typical chain meter. */
const TYPICAL = 2;

test('a kill is worth 5% more with every round down, and levels off after 30', () => {
  assert.equal(swarmDepthPay(swarm(1)), 1);
  assert.ok(Math.abs(swarmDepthPay(swarm(10)) - 1.45) < 1e-9);
  assert.ok(Math.abs(swarmDepthPay(swarm(30)) - 2.45) < 1e-9);
  assert.equal(swarmDepthPay(swarm(90)), swarmDepthPay(swarm(30)));
  for (const run of [null, { kind: 'survival', ruleset: 'gauntlet', wave: 20 }, swarm(20, { telemetry: { circuit: {} } })]) {
    assert.equal(swarmDepthPay(run), 1, 'only an ordinary Swarm run has depth');
  }
  assert.equal(Math.min(...flyRound(1).kills), 10);
  assert.equal(Math.min(...flyRound(20).kills), 20, 'the smallest ship of round 20 pays twice the first');
});

test('five rounds always pay more than the five before them, and never run away', () => {
  const blocks = [0, 5, 10, 15, 20, 25].map((from) => (paidThrough(from + 5, TYPICAL) - paidThrough(from, TYPICAL)) / 5);
  for (let i = 1; i < blocks.length; i += 1) between(blocks[i] / blocks[i - 1], 0.95, 2.5, `rounds ${i * 5 + 1} to ${i * 5 + 5} against the five before`);
  between(roundPay(10, TYPICAL) / ((roundPay(9, TYPICAL) + roundPay(11, TYPICAL)) / 2), 0.8, 1.3, 'round 10 beside its neighbours');
  // What the shops of the first ten rounds were priced for.
  between(paidThrough(10, TYPICAL) / 11676, 0.85, 1.25, 'Scrap to spend by round 10');
});

test('one champion purse in a boss round, shared by a wing, in every room', () => {
  const champion = (round) => round.awards.filter((a) => a.reason === 'kill' && a.xp >= 100).map((a) => a.credits);
  assert.deepEqual(champion(flyRound(5)), [360], '300, and 5% for each of four rounds down');
  const wing = champion(flyRound(10));
  assert.deepEqual(wing, [87, 87, 87, 87, 87]);
  assert.equal(champion(flyRound(25)).reduce((n, c) => n + c, 0), 660, 'a champion and its two guards');
  for (const { id } of SURVIVAL_ARENAS) {
    for (const wave of [5, 10]) {
      const purse = champion(flyRound(wave, { arenaId: id })).reduce((n, c) => n + c, 0);
      between(purse, 300 * swarmDepthPay(swarm(wave)) - 3, 300 * swarmDepthPay(swarm(wave)) + 3, `${id} round ${wave}`);
    }
  }
});

test('killing the champion first does not cut the clear pay for the ships that ran', () => {
  const round = flyRound(10, { bossFirst: true });
  assert.ok(round.kills.length < round.plan.swarm.killTarget, 'the rest of the pack ran');
  assert.equal(round.clearPay, 500);
  const { xp } = round.awards.find((a) => a.reason === 'wave_cleared');
  assert.ok(xp > 0 && xp < round.plan.rewards.xp, 'experience still counts the whole pack, as it always has');
});

test('a clocked round pays by the ships sunk, so hiding from it pays almost nothing', () => {
  const full = flyRound(8);
  assert.equal(full.clear.completionKind, 'duration');
  between(full.clearPay, 380, 400, 'all of round 8');
  between(flyRound(8, { maxKills: 1 }).clearPay, 1, 40, 'one ship in round 8');
  assert.equal(flyRound(8, { maxKills: 0 }).clearPay, 0);
  between(flyRound(8, { maxKills: 15 }).clearPay, 150, 250, 'half of it');
});

test('the Circuit pays the first round\'s price at any depth', () => {
  const round = flyRound(8, { circuit: createCircuitState() });
  assert.equal(Math.min(...round.kills), 10);
  assert.equal(round.clearPay, 0);
});

test('small stuff pays every coin it is worth, one at a time or all together', () => {
  const pay = (sizes, wave) => {
    const bus = createBus();
    const run = swarm(wave, { phase: 'active' });
    const owner = Object.assign(Object.create(battle), { state: { run, mode: 'flight' }, bus, registry: null, _broodOwed: 0 });
    let paid = 0, told = 0;
    bus.on('run:awardRequested', (p) => { paid += p.credits; });
    bus.on('swarm:broodKills', (p) => { told += p.credits; });
    for (const size of sizes) {
      owner._tellBrood(Array.from({ length: size }, () => ({ id: 'mite', cause: 'direct', credited: true, x: 0, z: 0,
        threat: { credits: 1, baseScore: 12 } })));
    }
    assert.equal(paid, told);
    return paid;
  };
  const singles = Array(40).fill(1);
  assert.equal(pay(singles, 1), 40);
  assert.equal(pay(singles, 10), 58);
  assert.equal(pay([40], 10), 58);
  assert.equal(pay(singles, 30), 98);
});

test('light enemies share out what their ships would have paid at that depth', () => {
  const pay = (wave) => {
    const bus = createBus();
    const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave });
    const state = { run, mode: 'flight', playerId: 1, entities: new Map(), simTime: 0, tick: 0 };
    const paid = [];
    bus.on('run:awardRequested', (p) => { if (p.reason === 'kill') paid.push(p.credits); });
    survivalRewards.init({ state, bus, helpers: {}, registry: { get: () => null } });
    bus.emit('light:planned', { wave, total: 100, replaced: 20, level: 1, mix: [{ role: 'mass', weight: 1 }] });
    const owner = Object.assign(Object.create(battle), { state, bus });
    for (let i = 0; i < 100; i += 1) {
      owner._tellKills([{ kind: 'wasp_swarmer', cause: 'direct', credited: true, x: 0, z: 0, level: 1,
        threat: { credits: 10, baseScore: 100 } }], null, 'run');
    }
    survivalRewards.destroy();
    return paid.reduce((n, c) => n + c, 0);
  };
  assert.equal(pay(1), 140);
  assert.equal(pay(21), 280);
});
