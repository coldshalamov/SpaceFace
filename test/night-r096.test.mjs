// R096 (night packet): _feedRelayFor running-winner selection + _tickRefineryFeed
// deferred sort. Pins guard the exact (ordinal, id) winner, tie stability, capacity
// filter, forward order/threshold, cadence re-entry, and the untouched RNG stream.
import test from 'node:test';
import assert from 'node:assert/strict';

import { claims as claimsBase, RELAY_FEED_EVERY_S } from '../src/systems/claims.js';
import { BODY_SPECIALIZATION_BY_ID } from '../src/data/claimableBodies.js';

const SECTOR = 'sector_io_reach';
const RELAY_DEF = BODY_SPECIALIZATION_BY_ID.get('spec_relay');

function busHarness() {
  const handlers = new Map();
  const log = [];
  return {
    log,
    on(name, fn) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(fn);
    },
    off() {},
    emit(name, payload) { log.push({ name, payload }); },
  };
}

function specBody(id, specId, { sectorId = SECTOR, status = 'active', input = {}, output = {}, outputFull = false } = {}) {
  return {
    id, sectorId, poiId: `poi_${id}`, name: id, size: 'M', slots: 3, modules: [],
    linkedStationId: null, x: 0, z: 0, claimedAt: 0,
    spec: {
      id: specId, status, statusUntil: 0,
      store: { input: { ...input }, output: { ...output } },
      acc: 0, nextForwardAt: 0, outputFull, receipts: [], defense: null,
      totals: {
        forwardedU: 0, receivedU: 0, refinedTotalU: 0, soldTotalCr: 0,
        lostU: 0, upkeepPaidCr: 0, raidsRepelled: 0, raidsSuffered: 0,
      },
    },
  };
}

function boot(bodies) {
  const state = {
    simTime: 1000, tick: 60000, mode: 'flight', meta: { seed: 47 }, playerId: 'player',
    player: { credits: 0, stats: {}, cargo: { items: {} } },
    world: { currentSectorId: SECTOR },
    entities: new Map(), entityList: [],
    claims: { bodies, meta: { rngSeed: 424242, upkeepAccum: 0, raidAccum: 0, nextRaidId: 1 } },
  };
  const bus = busHarness();
  const sys = Object.create(claimsBase);
  sys.init({ state, bus, helpers: {}, registry: { get: () => null } });
  return { state, bus, sys };
}

function refinery(output, extra = {}) {
  return specBody('claim_1', 'spec_refinery', { output, ...extra });
}

function relay(id, extra = {}) {
  return specBody(id, 'spec_relay', extra);
}

test('feed winner is the lowest (ordinal, id) relay with room, regardless of roster order', () => {
  for (const order of ['shuffle', 'reverse']) {
    const full = relay('claim_2', { input: { filler: RELAY_DEF.storeCapU } });
    const winner = relay('claim_3');
    const later = relay('claim_10');
    const ref = refinery({ cmdty_refined_metals: 50 });
    const bodies = order === 'shuffle' ? [later, ref, winner, full] : [full, winner, ref, later];
    const h = boot(bodies);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 50, `${order}: whole output forwards`);
    assert.equal(winner.spec.store.input.cmdty_refined_metals, 50, `${order}: claim_3 wins (ordinal 3, room)`);
    assert.equal(later.spec.store.input.cmdty_refined_metals, undefined, `${order}: claim_10 loses (ordinal 10 > 3)`);
    assert.equal(full.spec.store.input.cmdty_refined_metals, undefined, `${order}: full claim_2 is skipped, never shadows`);
    assert.equal(ref.spec.store.output.cmdty_refined_metals, undefined, `${order}: refinery drained`);
    assert.equal(ref.spec.totals.forwardedU, 50);
    assert.equal(winner.spec.totals.receivedU, 50);
    assert.equal(ref.spec.nextForwardAt, h.state.simTime + RELAY_FEED_EVERY_S);
    const kinds = ref.spec.receipts.map((r) => r.kind);
    assert.deepEqual(kinds, ['relay_forwarded']);
    assert.equal(ref.spec.receipts[0].data.toBodyId, 'claim_3');
    assert.deepEqual(winner.spec.receipts.map((r) => r.kind), ['relay_received']);
    assert.equal(h.state.claims.meta.rngSeed, 424242, `${order}: feed path draws no RNG`);
  }
});

test('feed winner ties: non-numeric ids fall to lexicographic order; duplicate ids keep the first body', () => {
  // Both ordinals are Infinity -> diff is NaN -> old `||` fell to the id compare.
  for (const bodiesFirst of ['b-first', 'a-first']) {
    const a = relay('relay_a');
    const b = relay('relay_b');
    const ref = refinery({ good_x: 25 });
    const h = boot(bodiesFirst === 'b-first' ? [b, a, ref] : [a, b, ref]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 25);
    assert.equal(a.spec.store.input.good_x, 25, `${bodiesFirst}: relay_a wins the Infinity tie`);
    assert.equal(b.spec.store.input.good_x, undefined, `${bodiesFirst}: relay_b untouched`);
  }
  // Exact duplicate id: stable sort [0] is the first-listed body; strict-less running
  // winner must NOT replace it with the second (guards a `<=` mutant).
  const first = relay('claim_2');
  const second = relay('claim_2');
  const ref = refinery({ good_x: 25 });
  const h = boot([first, ref, second]);
  assert.equal(h.sys._tickRefineryFeed(ref, h.state), 25);
  assert.equal(first.spec.store.input.good_x, 25, 'first duplicate receives');
  assert.equal(second.spec.store.input.good_x, undefined, 'second duplicate does not replace on tie');
});

test('feed with no eligible relay moves nothing and leaves cadence state untouched', () => {
  const wrongSector = relay('claim_2', { sectorId: 'sector_elsewhere' });
  const cold = relay('claim_3', { status: 'cold' });
  const raided = relay('claim_4', { status: 'raided' });
  const full = relay('claim_5', { input: { filler: RELAY_DEF.storeCapU } });
  const bare = { id: 'claim_6', sectorId: SECTOR, name: 'bare', modules: [], spec: null, x: 0, z: 0 };
  const ref = refinery({ good_x: 50 });
  const h = boot([wrongSector, cold, raided, full, bare, ref]);
  assert.equal(h.sys._tickRefineryFeed(ref, h.state), 0, 'no eligible relay -> no forward');
  assert.equal(ref.spec.store.output.good_x, 50, 'output retained');
  assert.equal(ref.spec.nextForwardAt, 0, 'retry cadence state unchanged (next tick retries cheaply)');
  assert.equal(ref.spec.receipts.length, 0, 'no receipts written');
  assert.equal(h.state.claims.meta.rngSeed, 424242, 'RNG stream untouched');
});

test('feed threshold, empty store, fractional stock, and sorted forward order under limited room', () => {
  // Below minLoadU and not outputFull: nothing moves (deferred-sort path must not forward).
  {
    const r = relay('claim_2');
    const ref = refinery({ good_x: RELAY_DEF.minLoadU - 1 });
    const h = boot([ref, r]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 0, 'below min load holds');
    assert.equal(ref.spec.store.output.good_x, RELAY_DEF.minLoadU - 1);
    assert.equal(r.spec.store.input.good_x, undefined);
    assert.equal(ref.spec.nextForwardAt, 0);
  }
  // Below minLoadU but outputFull: forwards anyway and clears the flag.
  {
    const r = relay('claim_2');
    const ref = refinery({ good_x: 10 }, { outputFull: true });
    const h = boot([ref, r]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 10, 'output-full overrides min load');
    assert.equal(ref.spec.outputFull, false, 'forward clears outputFull');
    assert.equal(r.spec.store.input.good_x, 10);
  }
  // Empty store: no-op, no receipts.
  {
    const r = relay('claim_2');
    const ref = refinery({});
    const h = boot([ref, r]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 0, 'empty output is a no-op');
    assert.equal(ref.spec.receipts.length, 0);
  }
  // Fractional stock floors per good, exactly as before.
  {
    const r = relay('claim_2');
    const ref = refinery({ good_x: 25.9 });
    const h = boot([ref, r]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), 25, 'only whole floored units move');
    assert.equal(ref.spec.store.output.good_x, 25.9 - 25);
  }
  // Room-limited forward consumes goods in sorted id order, not insertion order.
  {
    const room = 30;
    const r = relay('claim_2', { input: { filler: RELAY_DEF.storeCapU - room } });
    const ref = refinery({ good_z: 30, good_a: 30 });
    const h = boot([ref, r]);
    assert.equal(h.sys._tickRefineryFeed(ref, h.state), room);
    assert.equal(r.spec.store.input.good_a, 30, 'alphabetically first good moves first');
    assert.equal(r.spec.store.input.good_z, undefined, 'later good waits for room');
    assert.equal(ref.spec.store.output.good_z, 30);
    assert.deepEqual(Object.keys(ref.spec.receipts[0].data.goods), ['good_a']);
  }
});

test('feed cadence: immediate retry is gated, re-entry after nextForwardAt forwards again and accumulates', () => {
  const r = relay('claim_2');
  const ref = refinery({ good_x: 25 });
  const h = boot([ref, r]);
  assert.equal(h.sys._tickRefineryFeed(ref, h.state), 25);
  ref.spec.store.output.good_x = 25;
  assert.equal(h.sys._tickRefineryFeed(ref, h.state), 0, 'second call inside the cadence window is gated');
  assert.equal(r.spec.store.input.good_x, 25, 'no duplicate forward');
  assert.equal(ref.spec.receipts.length, 1, 'no duplicate receipt');
  h.state.simTime = ref.spec.nextForwardAt;
  assert.equal(h.sys._tickRefineryFeed(ref, h.state), 25, 're-entry at cadence forwards again');
  assert.equal(r.spec.store.input.good_x, 50, 'relay accumulates across forwards');
  assert.equal(ref.spec.totals.forwardedU, 50);
  assert.equal(r.spec.totals.receivedU, 50);
  assert.equal(ref.spec.receipts.length, 2);
  assert.equal(h.state.claims.meta.rngSeed, 424242, 'RNG stream untouched across retries');
});
