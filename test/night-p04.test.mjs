// P04: active-bolt iteration in ProjectileStore.visitOrdered/visitOrderedLive.
//
// Contract derived from the BEFORE code (src/core/projectileStore.js):
// - Visit order is admission order in the active span, never slot order.
// - visitOrdered snapshots active.length at pass start: bolts admitted by
//   the callback wait for the next pass. visitOrderedLive walks to the
//   (growing) tail, so callback admissions join the same pass at the tail.
// - Retiring during a visit tombstones the entry in place (no shift, no
//   skip, no revisit); a bolt retired before its turn is not visited.
// - A respawned bolt that reuses a retired bolt's slot is a new entry at
//   the tail with a bumped store generation and its own occupant
//   generation; it is never visited as the old entry.
// - A bound entry whose row was freed (or whose occupant generation was
//   restamped) is dropped by live validation, never visited under a
//   recycled slot.
//
// Count seam: store.boundSlot. BEFORE, visitOrdered called boundSlot once
// per bound visit per pass to re-derive the row. AFTER, visitOrdered never
// calls boundSlot on any path: gated by the activeBound admission
// snapshot, it validates a single read of entity._slot inline (the
// boundSlot predicate inlined), so the monkeypatched counter below stays
// 0 through ordinary, freed-row, and rebound visits alike. The public
// boundSlot method itself is unchanged for its other callers; this
// counter pins only that visitOrdered does not dispatch through it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectileStore } from '../src/core/projectileStore.js';
import { bindBoltColumns, freeProjectileSlot } from '../src/core/projectileFlight.js';

function makeBolt(store, id, occupantGeneration, kind = 'bullet') {
  const bolt = {
    id, type: 'projectile', alive: true, occupantGeneration, collides: true,
    ttl: 5, radius: 1, team: 2, ownerId: 9, flags: {}, rot: 0,
    pos: { x: id, z: 0 }, prevPos: { x: id, z: 0 }, vel: { x: 1, z: 0 },
    data: { kind, damage: 10 + id },
  };
  bindBoltColumns(bolt, 0, store);
  return bolt;
}

// [id, slot, store generation at that slot, occupant generation]
function collect(store, mutate = null, live = false) {
  const seen = [];
  const visited = live
    ? store.visitOrderedLive((entity, slot) => {
        seen.push([entity.id, slot, slot >= 0 ? store.generation[slot] : -1, entity.occupantGeneration]);
        if (mutate) return mutate(entity, slot);
      })
    : store.visitOrdered((entity, slot) => {
        seen.push([entity.id, slot, slot >= 0 ? store.generation[slot] : -1, entity.occupantGeneration]);
        if (mutate) return mutate(entity, slot);
      });
  return { seen, visited };
}

function countBoundSlot(store) {
  const original = store.boundSlot.bind(store);
  const counter = { calls: 0 };
  store.boundSlot = entity => { counter.calls++; return original(entity); };
  return counter;
}

test('visit pass validates _slot inline: zero boundSlot calls per pass', () => {
  const store = new ProjectileStore();
  makeBolt(store, 1, 101); makeBolt(store, 2, 102); makeBolt(store, 3, 103);
  const counter = countBoundSlot(store);
  const first = collect(store);
  assert.deepEqual(first.seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103]]);
  assert.equal(first.visited, 3);
  assert.equal(counter.calls, 0, 'visitOrdered never calls boundSlot (before: 1 per bound visit, 3 per pass)');
  counter.calls = 0;
  const second = collect(store);
  assert.deepEqual(second.seen, first.seen);
  assert.equal(counter.calls, 0, 'each pass re-reads _slot live inline; there is no cached slot to reuse');
});

test('pool rollover keeps admission order while slots recycle underneath', () => {
  // Lowest-hole reuse: freed middle rows are refilled low-first, but the
  // new bolts join the span at the tail in admission order.
  const store = new ProjectileStore();
  const bolts = [1, 2, 3, 4, 5].map(id => makeBolt(store, id, 100 + id));
  freeProjectileSlot(bolts[1], store); // slot 1, generation -> 1
  freeProjectileSlot(bolts[3], store); // slot 3, generation -> 1
  makeBolt(store, 6, 106); // reuses slot 1
  makeBolt(store, 7, 107); // reuses slot 3
  assert.deepEqual(collect(store).seen, [
    [1, 0, 0, 101], [3, 2, 0, 103], [5, 4, 0, 105], [6, 1, 1, 106], [7, 3, 1, 107],
  ]);

  // Tail rollover: freeing the last rows shrinks `high`; regrowth climbs
  // back through the same slot numbers with bumped generations.
  const tail = new ProjectileStore();
  const [a, b, c] = [makeBolt(tail, 1, 201), makeBolt(tail, 2, 202), makeBolt(tail, 3, 203)];
  freeProjectileSlot(c, tail);
  freeProjectileSlot(b, tail);
  assert.equal(tail.high, 1);
  makeBolt(tail, 4, 204);
  makeBolt(tail, 5, 205);
  assert.deepEqual(collect(tail).seen, [[1, 0, 0, 201], [4, 1, 1, 204], [5, 2, 1, 205]]);
  assert.equal(a.alive, true);
});

test('callback retiring the current bolt neither skips nor revisits another bolt', () => {
  const store = new ProjectileStore();
  const [a, b, c, d] = [1, 2, 3, 4].map(id => makeBolt(store, id, 100 + id));
  const { seen, visited } = collect(store, entity => {
    if (entity === a) freeProjectileSlot(a, store);
  });
  assert.deepEqual(seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103], [4, 3, 0, 104]]);
  assert.equal(visited, 4);
  assert.deepEqual(collect(store).seen, [[2, 1, 0, 102], [3, 2, 0, 103], [4, 3, 0, 104]]);
  assert.ok(b && c && d);
});

test('callback retiring a later bolt skips only that bolt this pass', () => {
  const store = new ProjectileStore();
  const [a, , c, d] = [1, 2, 3, 4].map(id => makeBolt(store, id, 100 + id));
  const { seen } = collect(store, entity => {
    if (entity === a) freeProjectileSlot(c, store);
  });
  assert.deepEqual(seen, [[1, 0, 0, 101], [2, 1, 0, 102], [4, 3, 0, 104]]);
  assert.deepEqual(collect(store).seen, [[1, 0, 0, 101], [2, 1, 0, 102], [4, 3, 0, 104]]);
  assert.ok(d);
});

test('spawn during a snapshot visit waits for the next pass; spawn during a live visit joins the tail', () => {
  const snap = new ProjectileStore();
  const [a] = [makeBolt(snap, 1, 101), makeBolt(snap, 2, 102)];
  let spawned = null;
  const snapPass = collect(snap, entity => {
    if (entity === a && !spawned) spawned = makeBolt(snap, 3, 103);
  });
  assert.deepEqual(snapPass.seen, [[1, 0, 0, 101], [2, 1, 0, 102]], 'admission during snapshot pass is beyond the snapshot end');
  assert.deepEqual(collect(snap).seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103]]);

  const live = new ProjectileStore();
  const [first] = [makeBolt(live, 1, 201), makeBolt(live, 2, 202)];
  let child = null;
  const livePass = collect(live, entity => {
    if (entity === first && !child) child = makeBolt(live, 3, 203);
  }, true);
  assert.deepEqual(livePass.seen, [[1, 0, 0, 201], [2, 1, 0, 202], [3, 2, 0, 203]], 'live pass walks the growing tail');
  assert.equal(livePass.visited, 3);
  assert.ok(child);
});

test('retire+respawn reusing the same slot: new generation is not visited as the old bolt in a snapshot pass', () => {
  const store = new ProjectileStore();
  const [a, b, c] = [makeBolt(store, 1, 101), makeBolt(store, 2, 102), makeBolt(store, 3, 103)];
  let respawned = null;
  const pass = collect(store, entity => {
    if (entity === a) {
      freeProjectileSlot(a, store); // slot 0 freed, generation -> 1
      respawned = makeBolt(store, 4, 104); // lowest free row is slot 0 again
    }
  });
  assert.equal(respawned._slot, 0);
  assert.deepEqual(pass.seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103]],
    'the respawned occupant (generation 1 at slot 0) is a tail entry, not the retired bolt revisited');
  assert.deepEqual(collect(store).seen, [[2, 1, 0, 102], [3, 2, 0, 103], [4, 0, 1, 104]]);
  assert.ok(b && c);
});

test('retire+respawn in a live visit is visited once, as the new generation, at the tail', () => {
  const store = new ProjectileStore();
  const [a, b, c] = [makeBolt(store, 1, 101), makeBolt(store, 2, 102), makeBolt(store, 3, 103)];
  let respawned = null;
  const pass = collect(store, entity => {
    if (entity === a) {
      freeProjectileSlot(a, store);
      respawned = makeBolt(store, 4, 104);
    }
  }, true);
  assert.equal(respawned._slot, 0);
  assert.deepEqual(pass.seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103], [4, 0, 1, 104]]);
  assert.ok(b && c);
});

test('drained lane visits empty, resets its span, and repopulates from the front', () => {
  const store = new ProjectileStore();
  const [a, b] = [makeBolt(store, 1, 101), makeBolt(store, 2, 102)];
  freeProjectileSlot(a, store);
  freeProjectileSlot(b, store);
  assert.equal(store.active.length, 0, 'full drain compacts the span away');
  const empty = collect(store);
  assert.deepEqual(empty.seen, []);
  assert.equal(empty.visited, 0);
  makeBolt(store, 3, 103);
  makeBolt(store, 4, 104);
  assert.deepEqual(collect(store).seen, [[3, 0, 1, 103], [4, 1, 1, 104]]);

  // Drain inside a callback: tombstones stay put until the pass finishes,
  // then the finally-compaction only fires on a fully dead span.
  const during = new ProjectileStore();
  const [x, y, z] = [makeBolt(during, 1, 201), makeBolt(during, 2, 202), makeBolt(during, 3, 203)];
  const pass = collect(during, entity => {
    if (entity === x) { freeProjectileSlot(y, during); freeProjectileSlot(z, during); }
  });
  assert.deepEqual(pass.seen, [[1, 0, 0, 201]]);
  assert.equal(during.active.length, 3, 'partial drain keeps tombstones for the running span');
  assert.deepEqual(collect(during).seen, [[1, 0, 0, 201]]);
  freeProjectileSlot(x, during);
  assert.equal(during.active.length, 0);
  assert.deepEqual(collect(during).seen, []);
  makeBolt(during, 4, 204);
  assert.deepEqual(collect(during).seen, [[4, 0, 1, 204]]);
});

test('a row freed under a live entry is dropped by live validation, never visited under its recycled slot', () => {
  const store = new ProjectileStore();
  const a = makeBolt(store, 1, 101);
  makeBolt(store, 2, 102);
  store.free(a._slot); // row freed while its active entry still stands (slot 0, generation -> 1)
  makeBolt(store, 3, 103); // recycles slot 0 as its own admission entry at the tail
  const counter = countBoundSlot(store);
  const { seen } = collect(store);
  assert.deepEqual(seen, [[2, 1, 0, 102], [3, 0, 1, 103]],
    'stale entry 1 is dropped; slot 0 is visited once, as occupant 3 generation 1');
  assert.equal(counter.calls, 0, 'visitOrdered never calls boundSlot, even for the stale entry: inline _slot validation found the freed row (before: 1 call for it, 3 per pass)');
});

test('a restamped occupant generation is not visited as the old entry', () => {
  const store = new ProjectileStore();
  const a = makeBolt(store, 1, 5);
  makeBolt(store, 2, 7);
  a.occupantGeneration = 6;
  assert.deepEqual(collect(store).seen, [[2, 1, 0, 7]]);
  assert.deepEqual(collect(store).seen, [[2, 1, 0, 7]], 'the stale entry stays dropped');
});

test('an entry rebound to a new live row is visited at its current row by live inline validation', () => {
  const store = new ProjectileStore();
  const a = makeBolt(store, 1, 101);
  makeBolt(store, 2, 102);
  const counter = countBoundSlot(store);
  // Simulate a rebind: the live row for this occupant is now slot 2.
  const newSlot = store.alloc(a);
  store.columnBound[newSlot] = true;
  store.boundCount++;
  counter.calls = 0;
  const first = collect(store);
  assert.deepEqual(first.seen, [[1, 2, 0, 101], [2, 1, 0, 102]],
    'live inline semantics (identical to boundSlot): the occupant is visited at its current row, not dropped');
  assert.equal(counter.calls, 0, 'visitOrdered never calls boundSlot, even on rebound: inline validation reads the current _slot (before: 1 call for this entry)');
  counter.calls = 0;
  assert.deepEqual(collect(store).seen, first.seen);
  assert.equal(counter.calls, 0, 'still zero: each pass re-reads _slot live inline, nothing cached to refresh');
});

test('unbound ordnance passes slot -1 in admission order and never costs a boundSlot call', () => {
  const store = new ProjectileStore();
  makeBolt(store, 1, 101);
  makeBolt(store, 2, 102, 'missile');
  makeBolt(store, 3, 103);
  const counter = countBoundSlot(store);
  assert.deepEqual(collect(store).seen, [[1, 0, 0, 101], [2, -1, -1, 102], [3, 1, 0, 103]]);
  assert.equal(counter.calls, 0, 'bound entries validate inline and the unbound entry needs no validation (before: 2 boundSlot calls per pass)');
});

test('a callback returning false stops the pass after counting that visit', () => {
  const store = new ProjectileStore();
  const [, b] = [makeBolt(store, 1, 101), makeBolt(store, 2, 102), makeBolt(store, 3, 103)];
  const counter = countBoundSlot(store);
  const pass = collect(store, entity => (entity === b ? false : undefined));
  assert.deepEqual(pass.seen, [[1, 0, 0, 101], [2, 1, 0, 102]]);
  assert.equal(pass.visited, 2);
  assert.equal(counter.calls, 0);
  assert.deepEqual(collect(store).seen, [[1, 0, 0, 101], [2, 1, 0, 102], [3, 2, 0, 103]]);
});
