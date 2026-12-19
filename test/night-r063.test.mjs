/**
 * R063 — pod-hunt bookkeeping passes must not materialise key arrays they only count or prune.
 *
 * Changed sites (behaviour identical before and after; only the Object.keys materialisation
 * is gone, so the count assertions below fail on the pre-change code):
 *   - dispatchForPod / tickPodHunts errand-cap checks: capped own-key count, no array.
 *   - seen/cooldown prune passes: for-in deleting the just-visited key (callback-free bodies).
 *   - quiet-sector pod scan: existence peek before the snapshot, so an empty causal table
 *     costs no array. The snapshot itself is kept (the dispatch loop emits, so mid-pass
 *     additions must stay invisible to the pass).
 * Kept deliberately, locked by the order tests below:
 *   - the errand snapshot in tickPodHunts (tickErrand emits/captures through the host; a
 *     listener chain may claim mid-pass, and the pass set must stay fixed).
 *   - podIds.sort numeric: canonical integer keys enumerate ascending on their own, but
 *     non-index keys (negative, >= 2^32-1, '01' spellings) enumerate in insertion order,
 *     and pod order decides which pod claims a scarce hunter.
 *
 * Drives the real tickPodHunts / onPodEjected producer with a host ctx shaped like
 * survivorPod._podHuntCtx (real isCausalSurvivorPod/isPlayerWreckPod predicates, real bus).
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { POD_HUNT, onPodEjected, tickPodHunts } from '../src/ai/podHunt.js';
import {
  CAUSAL_SURVIVOR_PAYLOAD_TYPE,
  isCausalSurvivorPod,
  isPlayerWreckPod,
} from '../src/systems/survivorPod.js';

function boot(seed = 4242) {
  const bus = createBus();
  const state = createGameState(seed);
  state.mode = 'flight';
  state.world = state.world || {};
  state.world.currentSectorId = 'sector_tethys_junction';
  state.playerId = 1;
  state.nextEntityId = 500;
  state.runtime = { profileId: 'production' }; // scan due on every tickPodHunts call
  state.simTime = 100;

  const log = [];
  for (const name of ['survivorPod:huntDispatched', 'survivorPod:huntEnded', 'toast']) {
    bus.on(name, (payload) => log.push({ name, payload }));
  }

  function add(entity) {
    state.entities.set(entity.id, entity);
    state.entityList.push(entity);
    return entity;
  }
  add({
    id: 1, type: 'ship', team: 0, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 100,
    hull: 200, hullMax: 200, data: {}, flags: {},
  });
  state.player.tether = { active: false, targetId: null };

  const own = {
    causal: { byEntityId: {}, receipts: [] },
    hunt: { byPod: {}, errands: {}, cooldown: {}, seen: {} },
  };
  const ctx = {
    state,
    own,
    bus,
    helpers: {},
    isHuntablePod: (pod) => isCausalSurvivorPod(pod) && !isPlayerWreckPod(pod),
    playerLatchedTo: () => false,
    capture: () => false,
    disarm: () => {},
  };

  const now = () => state.simTime;
  const pirate = ({ id, x, z, hull = 30 }) => add({
    id, type: 'ship', team: 1, factionId: 'faction_reach', alive: true,
    pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 12, mass: 80,
    hull, hullMax: 100, data: {
      ai: {
        archetype: 'pirate_raider', roe: 'weapons_free', forcePlayerTarget: true,
        activity: { kind: 'attack_run', reason: 'raid:attack:raider', targetId: 1 },
      },
      combat: { targetId: 1, lockTarget: 1 },
      intent: { moveX: 0, moveZ: 0, fire: true, fireGroup: 0 },
    },
    flags: {},
  });

  // A causal pod entity + its live record, registered under `key` (defaults to the entity id;
  // tests pass non-canonical keys to prove the passes treat every key shape alike).
  function pod(id, x, z, { key = id, factionId = 'faction_mts' } = {}) {
    const ent = add({
      id, type: 'payload', alive: true, factionId,
      pos: { x, z }, vel: { x: 0, z: 0 }, rot: 0, radius: 5, mass: 24,
      hull: 40, hullMax: 40,
      data: { kind: 'payload', payloadType: CAUSAL_SURVIVOR_PAYLOAD_TYPE },
      flags: {},
    });
    const rec = {
      entityId: id, victimId: 9000, factionId, phase: 'adrift', resolved: false,
    };
    own.causal.byEntityId[key] = rec;
    return { ent, rec };
  }

  const dispatched = () => log.filter((r) => r.name === 'survivorPod:huntDispatched').map((r) => r.payload);
  return { state, bus, own, ctx, add, pirate, pod, now, dispatched, log };
}

/** Run fn with Object.keys wrapped; return how often it was called on each target object. */
function countKeysOn(targets, fn) {
  const orig = Object.keys;
  const counts = new Map();
  Object.keys = (o) => {
    if (targets.has(o)) counts.set(o, (counts.get(o) || 0) + 1);
    return orig(o);
  };
  try {
    fn();
    return (o) => counts.get(o) || 0;
  } finally {
    Object.keys = orig;
  }
}

test('R063 prune passes keep exactly the live seen/cooldown rows, incl. non-canonical keys, with no key arrays', () => {
  const h = boot();
  const { own, state } = h;
  const hunt = own.hunt;
  const live501 = h.pod(501, 400, 0);
  const rec01 = { entityId: 1, victimId: 9001, factionId: 'faction_mts', phase: 'adrift', resolved: false };
  own.causal.byEntityId['01'] = rec01;
  hunt.seen = { 501: live501.rec, 502: { entityId: 502, resolved: false }, '01': rec01 };
  hunt.cooldown = { 21: h.now() + 60, 22: h.now() - 1, '01': h.now() + 60, '-3': h.now() - 5 };

  const seenCount = countKeysOn(new Set([hunt.seen, hunt.cooldown, hunt.errands, own.causal.byEntityId]), () => {
    tickPodHunts(h.ctx);
  });

  assert.deepEqual(Object.keys(hunt.seen).sort(), ['01', '501'], 'live seen rows kept (501 + non-canonical 01), stale 502 pruned');
  assert.deepEqual(Object.keys(hunt.cooldown).sort(), ['01', '21'], 'unexpired cooldowns kept (incl. 01), expired pruned');
  // Pre-change code materialised Object.keys(seen) and Object.keys(cooldown) here (1 each).
  assert.equal(seenCount(hunt.seen), 0);
  assert.equal(seenCount(hunt.cooldown), 0);
  // Kept snapshots: errand pass set and the pod scan still take their Object.keys snapshot.
  assert.equal(seenCount(hunt.errands), 1, 'errand snapshot retained');
  assert.equal(seenCount(own.causal.byEntityId), 1, 'pod snapshot retained when pods exist');
  assert.equal(state.tick, 0, 'no ticks invented');
});

test('R063 quiet sector: empty tables cost no key arrays, errand snapshot retained', () => {
  const h = boot();
  const { own } = h;
  const hunt = own.hunt;

  const count = countKeysOn(new Set([hunt.seen, hunt.cooldown, hunt.errands, own.causal.byEntityId]), () => {
    tickPodHunts(h.ctx);
  });

  assert.equal(Object.keys(hunt.seen).length, 0);
  assert.equal(Object.keys(hunt.cooldown).length, 0);
  assert.equal(Object.keys(hunt.errands).length, 0);
  // Pre-change code materialised keys(seen), keys(cooldown) and keys(byEntityId) on this tick.
  assert.equal(count(hunt.seen), 0);
  assert.equal(count(hunt.cooldown), 0);
  assert.equal(count(own.causal.byEntityId), 0, 'existence peek replaces the empty-table snapshot');
  assert.equal(count(hunt.errands), 1, 'errand snapshot retained even when empty');
  assert.equal(h.dispatched().length, 0);
});

test('R063 errand cap blocks dispatch through onPodEjected for canonical and non-canonical keys; below cap dispatches', () => {
  for (const keys of [['21', '22', '23'], ['01', '-2', 'x']]) {
    const h = boot();
    const { own } = h;
    const hunter = h.pirate({ id: 61, x: 300, z: 0 });
    const { rec } = h.pod(601, 400, 0);
    for (const k of keys) own.hunt.errands[k] = { hunterId: 999, podId: 601 };

    const count = countKeysOn(new Set([own.hunt.errands]), () => {
      assert.equal(onPodEjected(h.ctx, { entityId: 601 }), null, `cap reached with keys ${keys.join(',')}`);
    });

    assert.equal(h.dispatched().length, 0, 'no dispatch at cap');
    assert.equal(hunter.data.ai.podHunt, undefined, 'hunter untouched at cap');
    assert.equal(Object.keys(own.hunt.errands).length, 3, 'book unchanged');
    assert.equal(own.hunt.seen[601], rec, 'once-per-pod seen stamp still written');
    assert.equal(count(own.hunt.errands), 0, 'cap check materialises no key array (pre-change: 1)');
  }

  // Below-cap control: the capped count must not block a legal dispatch.
  const h = boot();
  h.pirate({ id: 61, x: 300, z: 0 });
  h.pod(601, 400, 0);
  h.own.hunt.errands = { 21: { hunterId: 21, podId: 601 }, 22: { hunterId: 22, podId: 601 } };
  const count = countKeysOn(new Set([h.own.hunt.errands]), () => {
    assert.ok(onPodEjected(h.ctx, { entityId: 601 }), 'below cap dispatches');
  });
  assert.equal(h.dispatched().length, 1);
  assert.equal(h.dispatched()[0].hunterId, 61);
  assert.equal(h.dispatched()[0].entityId, 601);
  assert.equal(count(h.own.hunt.errands), 0, 'cap check materialises no key array (pre-change: 1)');
});

test('R063 scan cap blocks dispatch with only the retained errand snapshot materialised', () => {
  const h = boot();
  const { own } = h;
  const now = h.now();
  const claimed = h.pod(701, 400, 0);
  const seedErrand = (hunter) => {
    hunter.data.ai.podHunt = { podId: 701, phase: 'seek', since: now };
    return {
      hunterId: hunter.id, podId: 701, phase: 'seek', startedAt: now,
      deadlineAt: now + POD_HUNT.errandDeadlineS, lastHull: hunter.hull,
      lastRefreshTick: h.state.tick | 0,
      snapshot: { activity: null, roe: null, forcePlayerTarget: false, huntPlayer: false },
    };
  };
  const h31 = h.pirate({ id: 31, x: -500, z: 0 });
  const h32 = h.pirate({ id: 32, x: -520, z: 20 });
  const h33 = h.pirate({ id: 33, x: -540, z: -20 });
  own.hunt.errands = { 31: seedErrand(h31), 32: seedErrand(h32), 33: seedErrand(h33) };
  own.hunt.byPod = { 701: 31 };
  assert.ok(claimed.rec && !claimed.rec.resolved);
  h.pod(702, 400, 200);
  const free = h.pirate({ id: 34, x: 300, z: 200 }); // in reach of 702: would claim if uncapped

  const count = countKeysOn(new Set([own.hunt.errands]), () => tickPodHunts(h.ctx));

  assert.equal(h.dispatched().length, 0, 'scan cap reached: no dispatch for the free pod');
  assert.equal(free.data.ai.podHunt, undefined);
  assert.equal(own.hunt.byPod[702], undefined);
  assert.equal(Object.keys(own.hunt.errands).length, 3, 'seeded errands survive their no-op tick');
  // Pre-change code materialised keys(errands) twice (tick snapshot + scan cap check).
  assert.equal(count(own.hunt.errands), 1, 'only the retained tick snapshot materialises');
});

test('R063 pod dispatch order stays numeric for non-index keys: the sort is load-bearing', () => {
  // Two pods with ids >= 2^32-1 are NOT array-index keys: Object.keys enumerates them in
  // insertion order (5000000000 first). Numeric sort puts 4294967296 first, and with one
  // hunter that pod wins the claim. Removing the sort flips the winner.
  {
    const h = boot();
    h.pirate({ id: 41, x: 0, z: 0 });
    h.pod(5000000000, 100, 0);
    h.pod(4294967296, 100, 100);
    tickPodHunts(h.ctx);
    assert.equal(h.dispatched().length, 1);
    assert.equal(h.dispatched()[0].entityId, 4294967296, 'numerically-first pod claims the scarce hunter');
    assert.equal(h.dispatched()[0].hunterId, 41);
    assert.equal(h.own.hunt.byPod[4294967296], 41);
    assert.equal(h.own.hunt.byPod[5000000000], undefined);
  }
  // Negative keys sort before index keys numerically but enumerate after them.
  {
    const h = boot();
    h.pirate({ id: 77, x: 0, z: 0 });
    h.pod(21, 100, 100);
    h.pod(-5, 100, 0);
    tickPodHunts(h.ctx);
    assert.equal(h.dispatched().length, 1);
    assert.equal(h.dispatched()[0].entityId, -5, 'negative pod sorts first and claims');
    assert.equal(h.own.hunt.byPod[-5], 77);
  }
  // Numeric tie: '21' and '021' both name pod 21 (Number tie, stable order). Exactly one
  // dispatch; the second key finds the pod already claimed.
  {
    const h = boot();
    h.pirate({ id: 88, x: 0, z: 0 });
    const { rec } = h.pod(21, 100, 0);
    h.own.causal.byEntityId['021'] = rec;
    tickPodHunts(h.ctx);
    assert.equal(h.dispatched().length, 1);
    assert.equal(h.dispatched()[0].entityId, 21);
    assert.equal(h.dispatched()[0].hunterId, 88);
  }
  // Hunter tie inside nearestHunterFor: equidistant hunters, lower id wins even though the
  // higher-id hull was inserted (and is scanned) first.
  {
    const h = boot();
    h.pirate({ id: 52, x: 100, z: 0 });
    h.pirate({ id: 51, x: 300, z: 0 });
    h.pod(801, 200, 0);
    tickPodHunts(h.ctx);
    assert.equal(h.dispatched().length, 1);
    assert.equal(h.dispatched()[0].hunterId, 51, 'stable id breaks the distance tie');
    assert.equal(h.dispatched()[0].entityId, 801);
  }
});
