// SWARM-07 B2 — the Brood attack language: the family roster clock, the spitter's marked arc,
// the charger's line-telegraphed pass, the leecher's latch-and-scrape-to-shed, and the law that
// the ship wave's quota/concurrency semantics are untouched (SWARM_EXPANSION §4 B2).
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { mulberry32 } from '../src/core/rng.js';
import {
  BROOD_CHARGER_DASH_SPEED,
  BROOD_CHARGER_WINDUP_S,
  BROOD_SPITTER_SPLASH_DAMAGE,
  BROOD_SPITTER_WINDUP_S,
  SWARM_BROOD_FAMILIES,
  SWARM_BROOD_MAX,
  SWARM_BROOD_MIN,
  swarmBroodIssues,
  swarmBroodPlan,
  swarmBroodPopulation,
  swarmBroodRosterFor,
} from '../src/data/swarmBrood.js';
import {
  SWARM_BOSS_EVERY,
  SWARM_BOSS_FIRST,
  SWARM_CONCURRENT_MAX,
  SWARM_OPENING_QUOTA,
  SWARM_ROSTER,
  swarmConcurrent,
  swarmPlanBlock,
  swarmQuota,
} from '../src/data/swarmMode.js';
const DT = 1 / 60;
const SEED = 4242;

function boot({ wave = 12, seed = SEED, phase = 'active' } = {}) {
  const state = createGameState(seed);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, radius: 6, mass: 400, hull: 200, hullMax: 200,
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.entityIndex = {
    __spacefaceEntityIndexV1: true, ready: true,
    shipLike: [player], asteroids: [],
  };
  state.run = createRunState({ kind: 'survival', ruleset: 'swarm', seed });
  state.run.phase = phase;
  state.run.wave = wave;
  state.mode = 'flight';
  state.player = state.player || { tether: null };
  return { state, bus, emitted, player };
}

function stepSeconds(engine, state, seconds) {
  const ticks = Math.max(1, Math.round(seconds / DT));
  for (let i = 0; i < ticks; i++) {
    state.simTime += DT;
    state.tick += 1;
    engine.step(state);
  }
}

function familySlot(engine, familyId) {
  const idx = SWARM_BROOD_FAMILIES.findIndex((f) => f.id === familyId);
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i] && engine.census().body.family[i] === idx) return i;
  }
  return -1;
}

test('the family roster clock unlocks one silhouette at a time, lawfully', () => {
  assert.deepEqual(swarmBroodIssues(), []);
  assert.deepEqual(swarmBroodRosterFor(1).map((r) => r.id), ['mite']);
  assert.deepEqual(swarmBroodRosterFor(3).map((r) => r.id), ['mite', 'spitter']);
  assert.deepEqual(swarmBroodRosterFor(7).map((r) => r.id), ['mite', 'spitter', 'spore_drift', 'charger']);
  assert.deepEqual(swarmBroodRosterFor(11).map((r) => r.id), ['mite', 'spitter', 'spore_drift', 'charger', 'lantern_cyst', 'leecher']);
  // The W-BLOOM-LOW tiers complete the clock: glassback 13, wake_eel 15, bellows 17.
  assert.deepEqual(swarmBroodRosterFor(17).map((r) => r.id), [
    'mite', 'spitter', 'spore_drift', 'charger', 'lantern_cyst', 'leecher',
    'glassback', 'wake_eel', 'bellows',
  ]);
  // Every family telegraphs {bark,line,cue} — the FB-016/017 language, verbatim shape.
  for (const family of SWARM_BROOD_FAMILIES) {
    assert.ok(family.telegraph.bark && family.telegraph.line && family.telegraph.cue,
      `${family.id} telegraphs`);
  }
});

test('the ship wave is untouched: quota, concurrency and roster pins hold', () => {
  // Wave-1 opening quota and the concurrency curve are the ship wave's own; the Brood never
  // touch them (swarmMode.js is not this packet's file).
  assert.equal(SWARM_OPENING_QUOTA, 15);
  assert.equal(SWARM_CONCURRENT_MAX, 30);
  assert.equal(SWARM_BOSS_EVERY, 5);
  assert.equal(SWARM_BOSS_FIRST, 5);
  assert.equal(swarmConcurrent(1), 10);
  assert.equal(swarmQuota(1), 15);
  // Wave-2+ quota re-ramped by PIT-01 (min(26 + 4w, 4 + 6w) under the same clamps —
  // the round-2 concurrency floor holds 19); the ship wave's own shape — opening
  // quota, concurrency, boss cadence — is still the pins above/below.
  assert.equal(swarmQuota(2), 19);
  assert.equal(swarmConcurrent(25), 18); // a boss round holds fewer bodies (C01-01: 5, 10, 15, 20, 25, 30)
  assert.equal(swarmConcurrent(26), 30);
  assert.equal(swarmQuota(10), 26); // wave 10 is a champion round now — this is its discounted quota
  // The ship plan block carries no brood families and no brood keys.
  const block = swarmPlanBlock(12);
  assert.ok(block.roster.every((r) => !SWARM_BROOD_FAMILIES.some((f) => f.id === r.enemyId)));
  assert.ok(!('brood' in block));
  // The ship roster itself is unchanged by this packet: every entry is a known ship archetype
  // id (the mite is not among them).
  assert.ok(SWARM_ROSTER.every((r) => r.enemyId !== 'mite'));
});
