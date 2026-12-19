// X12 — simulation snapshot cost: share only demonstrably identical fields
// within one publication.
//
// Full-snapshot path (src/core/simSnapshot.js): snapshotSimState sanitizes
// each field once per call. A source object referenced twice inside one
// field (or as two entities' data) was sanitized twice per publication;
// it is now sanitized once per publication, keyed by (identity, depth),
// stored post-order so cycles still depth-cap exactly as before. Memos
// die with the call: mutated-in-place source is re-sanitized next
// publication, and no published copy aliases across publications.
//
// Incremental path (src/sim/runtime/simReadModel.js domain differ): a
// changed leaf is hashed, then cloned for shipment. The clone graph now
// lives for one diff pass, so a subtree shipped under two paths in the
// same pass (the whole missions leaf and missions.active) is cloned once.
// The seen map is rebuilt every pass — changed-in-place content re-clones
// next pass — and hashes/probe digests are untouched.
//
// Documented NO_CHANGE sites (pinned below):
//  - canonicalStringify re-sanitizes snapshotSimState output; removing
//    that second pass would change bytes (depth truncation shifts by the
//    snapshot root), so the double pass stays.
//  - the differ hash walks a shared subtree once per occurrence per sign:
//    subtree hashes depend on ancestor context (cycle tokens), so an
//    identity memo could miss a real change. Hash+clone stay two walks.

import test from 'node:test';
import assert from 'node:assert/strict';

import { canonicalStringify, snapshotSimState } from '../src/core/simSnapshot.js';
import {
  applyDomainPathUpdate,
  configureDomainMirroring,
  createDomainDiffer,
} from '../src/sim/runtime/simReadModel.js';

function baseState(over = {}) {
  return {
    meta: { version: 1, seed: 47 }, tick: 600, simTime: 10, mode: 'flight', playerId: 1,
    player: {}, input: {}, economy: {}, missions: {}, scenario: {}, story: {},
    combat: { beams: [] }, entityList: [],
    settings: { gameplay: { physicsBackend: 'custom' } },
    ...over,
  };
}

// Object whose single field counts reads, so sanitize/hash/clone passes
// over it are directly observable.
function counted(get) {
  const o = {};
  Object.defineProperty(o, 'v', { enumerable: true, get });
  return o;
}

test('snapshot: shared nested object sanitizes once per publication, bytes base-identical', () => {
  let reads = 0;
  const shared = counted(() => { reads++; return 7; });
  const state = baseState({ player: { a: shared, b: shared } });

  reads = 0;
  const snap = snapshotSimState(state);
  assert.equal(reads, 1, 'shared subtree read once, not once per path (kills re-sanitize mutant)');
  assert.equal(snap.player.a.v, 7);
  assert.equal(snap.player.b.v, 7);
  assert.equal(snap.player.a, snap.player.b, 'one copy shared within the publication');

  // Independently derived canonical text: keys sorted; the second sanitize
  // drops the top-level "entities" key via OMIT_KEYS (base behavior).
  assert.equal(
    canonicalStringify(snap),
    '{"combat":{"beams":0},"economy":{},"input":{},"meta":{"seed":47,"version":1},'
      + '"missions":{},"mode":"flight","player":{"a":{"v":7},"b":{"v":7}},"playerId":1,'
      + '"scenario":{},"schema":"spaceface.simSnapshot.v1","simTime":10,"story":{},"tick":600}',
  );

  // Next publication re-reads: the memo never crosses publications.
  reads = 0;
  snapshotSimState(state);
  assert.equal(reads, 1, 'exactly one read again in the next publication');
});

test('snapshot: sharing is depth-keyed so base truncation at depth is preserved', () => {
  const shared = { x: { y: { z: 1 } } };
  const state = baseState({
    player: { shallow: shared, deep: { l1: { l2: { l3: { l4: { l5: shared } } } } } },
  });
  const snap = snapshotSimState(state);
  assert.deepEqual(snap.player.shallow, { x: { y: { z: 1 } } });
  // Same object at depth 6: z sits at depth 9 and truncates, exactly as the
  // unmemoized walk produced (kills a depth-less identity memo).
  assert.deepEqual(snap.player.deep.l1.l2.l3.l4.l5, { x: { y: { z: '[depth]' } } });
});

test('snapshot: changed-in-place source re-sanitizes next publication; publications stay independent', () => {
  let val = 1;
  const shared = counted(() => val);
  const state = baseState({ player: { a: shared, b: shared } });

  const snap1 = snapshotSimState(state);
  assert.equal(snap1.player.a.v, 1);

  // Mutating a published snapshot never reaches sim state.
  snap1.player.a.v = 999;
  assert.equal(val, 1, 'source untouched by snapshot mutation');
  assert.equal(shared.v, 1);

  // Mutating the source in place is picked up by the next publication
  // (kills a cross-publication identity memo)...
  val = 2;
  const snap2 = snapshotSimState(state);
  assert.equal(snap2.player.a.v, 2);
  assert.equal(snap2.player.b.v, 2);
  // ...and never reaches back into the earlier publication.
  assert.equal(snap1.player.a.v, 999);
  snap2.player.a.v = 555;
  assert.equal(snap1.player.a.v, 999, 'publications do not alias each other');
});

test('snapshot: entities sharing one data object sanitize it once across rows', () => {
  let reads = 0;
  const data = counted(() => { reads++; return 5; });
  const mk = (id) => ({
    id, type: 'ship', team: 1, factionId: null, alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, data,
  });
  const state = baseState({ entityList: [mk(2), mk(1)] });

  reads = 0;
  const snap = snapshotSimState(state);
  assert.equal(reads, 1, 'shared entity data read once for both rows');
  assert.deepEqual(snap.entities.map((e) => e.id), [1, 2]);
  assert.equal(snap.entities[0].data.v, 5);
  assert.equal(snap.entities[1].data.v, 5);
});

test('snapshot: deleted and reordered nested data, and restored round-trip', () => {
  const state = baseState({ player: { arr: [{ id: 1 }, { id: 2 }], gone: { x: 1 }, keep: { y: 2 } } });
  const text1 = canonicalStringify(snapshotSimState(state));
  assert.deepEqual(JSON.parse(text1).player, {
    arr: [{ id: 1 }, { id: 2 }], gone: { x: 1 }, keep: { y: 2 },
  });

  delete state.player.gone;
  state.player.arr.reverse();
  const text2 = canonicalStringify(snapshotSimState(state));
  assert.deepEqual(JSON.parse(text2).player, { arr: [{ id: 2 }, { id: 1 }], keep: { y: 2 } });
  assert.equal(text2.includes('"gone"'), false, 'deleted key absent from shipment');

  // Restored: parsing the canonical text and re-stringifying is stable.
  assert.equal(canonicalStringify(JSON.parse(text2)), text2);
});

test('snapshot: double-sanitize depth truncation is unchanged (documented NO_CHANGE)', () => {
  let deep = { leaf: 'END' };
  for (let i = 0; i < 11; i++) deep = { lvl: deep };
  const state = baseState({ player: { chain: deep } });

  const countChain = (node) => {
    let n = 0;
    while (node && typeof node === 'object') { node = node.lvl; n++; }
    return { n, terminal: node };
  };
  const snap = snapshotSimState(state);
  assert.deepEqual(countChain(snap.player.chain), { n: 8, terminal: '[depth]' });
  // canonicalStringify sanitizes again under the snapshot root, truncating
  // one level earlier — the exact base bytes, kept deliberately.
  const reparsed = JSON.parse(canonicalStringify(snap));
  assert.deepEqual(countChain(reparsed.player.chain), { n: 7, terminal: '[depth]' });
});

test('snapshot: cyclic source still depth-caps identically inside one publication', () => {
  const cyc = { name: 'c' };
  cyc.self = cyc;
  const state = baseState({ player: { a: cyc, b: cyc } });
  const snap = snapshotSimState(state);
  let node = snap.player.a, hops = 0;
  while (node && typeof node === 'object') { node = node.self; hops++; }
  assert.equal(node, '[depth]');
  assert.equal(hops, 8);
  assert.equal(canonicalStringify(snap).includes('[depth]'), true);
});

test('snapshot: markets history strip does not leak to a shared entry outside markets', () => {
  // One source entry at the same depth (3) under markets and outside them:
  // the (identity, depth) memo gives both paths one sanitized copy. The
  // markets strip must replace that copy on the markets paths only — base
  // per-occurrence sanitize kept `history` on the non-markets copy. On the
  // pre-fix code the strip deleted `history` on the shared memoized copy
  // itself, so the watch assertions below (retained history, distinct
  // objects) fail there.
  const entry = { price: 10, history: [1, 2, 3] };
  const state = baseState({
    economy: {
      markets: { stationA: { ore: entry }, stationB: { ore: entry } },
      watch: { pinned: { ore: entry } },
    },
  });
  const snap = snapshotSimState(state);
  const marketA = snap.economy.markets.stationA.ore;
  const marketB = snap.economy.markets.stationB.ore;
  const watch = snap.economy.watch.pinned.ore;
  assert.deepEqual(marketA, { price: 10 }, 'markets copy stripped');
  assert.equal('history' in marketA, false);
  assert.deepEqual(marketB, { price: 10 }, 'second markets copy stripped');
  assert.deepEqual(watch, { history: [1, 2, 3], price: 10 }, 'non-markets copy retains history, as base');
  assert.notEqual(marketA, watch, 'stripped copy is a fresh object, not the shared memoized copy');
  assert.notEqual(marketA, marketB, 'each markets path gets its own stripped copy, as base');
  assert.deepEqual(entry.history, [1, 2, 3], 'source entry untouched');

  // Byte level: the published canonical text keeps history outside markets.
  const reparsed = JSON.parse(canonicalStringify(snap));
  assert.deepEqual(reparsed.economy.watch.pinned.ore, { history: [1, 2, 3], price: 10 });
  assert.deepEqual(reparsed.economy.markets.stationA.ore, { price: 10 });

  // Same class one level up: a whole station shared between markets and a
  // non-markets path at the same depth. Replacing its entry must copy the
  // station too, or the strip leaks through the shared station copy.
  const stationEntry = { price: 4, history: [9] };
  const sharedStation = { ore: stationEntry };
  const state2 = baseState({
    economy: {
      markets: { stationA: sharedStation },
      watch: { pinned: sharedStation },
    },
  });
  const snap2 = snapshotSimState(state2);
  assert.deepEqual(snap2.economy.markets.stationA.ore, { price: 4 }, 'markets station stripped');
  assert.deepEqual(
    snap2.economy.watch.pinned.ore,
    { history: [9], price: 4 },
    'entry under the shared station outside markets retains history, as base',
  );
  assert.notEqual(
    snap2.economy.markets.stationA,
    snap2.economy.watch.pinned,
    'markets station is a fresh copy when its entry is stripped',
  );
});

// --- incremental read-model path -------------------------------------------

function landUpdates(domains, updates) {
  for (const u of updates) {
    // Mirror simLaneMain: a one-segment dotted key grafts as nested path,
    // and each wire update merges with a fresh touched set.
    const segs = u.segs.length === 1 && u.segs[0].includes('.') ? u.segs[0].split('.') : u.segs;
    applyDomainPathUpdate(domains, { ...u, segs }, new Set());
  }
}

const bySeg = (updates, seg) => updates.find((u) => u.segs.length === 1 && u.segs[0] === seg);

test('differ: overlapping roots clone the shared subtree once per pass', () => {
  configureDomainMirroring({});
  let reads = 0;
  const active = {};
  Object.defineProperty(active, 'x', { enumerable: true, get: () => { reads++; return 11; } });
  const state = { playerId: 1, missions: { active, completed: {}, failed: {} }, tick: 0 };
  const differ = createDomainDiffer();

  reads = 0;
  const r0 = differ.diff(state, 0);
  // missions hash (1) + one shared clone (1) + missions.active hash (1);
  // the second clone reads nothing (kills the re-clone mutant: base = 4).
  assert.equal(reads, 3);
  const upMissions = bySeg(r0.updates, 'missions');
  const upActive = bySeg(r0.updates, 'missions.active');
  assert.ok(upMissions && upActive);
  assert.equal(upMissions.v.active.x, 11);
  assert.equal(upActive.v.x, 11);
  assert.equal(upMissions.v.active, upActive.v, 'one clone shared within the pass');

  // Reconstructed worker view equals the live projected source.
  const domains = new Map();
  landUpdates(domains, r0.updates);
  assert.deepEqual(domains.get('missions'), { active: { x: 11 }, completed: {}, failed: {} });

  // Restored: structured-cloning the shipment rebuilds the same facade.
  const restoredDomains = new Map();
  landUpdates(restoredDomains, structuredClone(r0.updates));
  assert.deepEqual(restoredDomains.get('missions'), { active: { x: 11 }, completed: {}, failed: {} });
});

test('differ: changed-in-place ships next pass with fresh content; shipments stay independent', () => {
  configureDomainMirroring({});
  let xval = 11;
  const active = {};
  Object.defineProperty(active, 'x', { enumerable: true, get: () => xval });
  const state = { playerId: 1, missions: { active, completed: {}, failed: {} }, tick: 0 };
  const differ = createDomainDiffer();
  const upActive = bySeg(differ.diff(state, 0).updates, 'missions.active');
  assert.equal(upActive.v.x, 11);

  xval = 12; // same object identity, mutated content
  let shipped = null;
  for (let t = 1; t <= 20 && !shipped; t++) {
    shipped = bySeg(differ.diff(state, t).updates, 'missions.active');
  }
  assert.ok(shipped, 'change shipped within cadence');
  assert.equal(shipped.v.x, 12, 'fresh clone carries mutated content (kills identity-only memo)');
  assert.equal(upActive.v.x, 11, 'earlier shipment untouched by source mutation');

  // Mutating a shipment never reaches live state.
  shipped.v.x = 999;
  assert.equal(active.x, 12);
});

test('differ: in-place reorder and delete of nested data reach the facade', () => {
  configureDomainMirroring({});
  const state = {
    playerId: 1,
    missions: { active: { list: [{ id: 1 }, { id: 2 }] }, completed: {}, failed: {} },
  };
  const differ = createDomainDiffer();
  const domains = new Map();
  landUpdates(domains, differ.diff(state, 0).updates);
  assert.deepEqual(domains.get('missions').active, { list: [{ id: 1 }, { id: 2 }] });

  state.missions.active.list.reverse(); // same array identity, new order
  let shipped = null;
  for (let t = 1; t <= 20 && !shipped; t++) {
    const r = differ.diff(state, t);
    shipped = bySeg(r.updates, 'missions.active');
    if (shipped) landUpdates(domains, r.updates);
  }
  assert.ok(shipped);
  assert.deepEqual(domains.get('missions').active, { list: [{ id: 2 }, { id: 1 }] });

  delete state.missions.active.list;
  shipped = null;
  for (let t = 21; t <= 40 && !shipped; t++) {
    const r = differ.diff(state, t);
    shipped = bySeg(r.updates, 'missions.active');
    if (shipped) landUpdates(domains, r.updates);
  }
  assert.ok(shipped);
  assert.deepEqual(domains.get('missions').active, {});
});

test('differ: within-leaf shared subtree hashes per occurrence (documented NO_CHANGE)', () => {
  configureDomainMirroring({});
  let reads = 0;
  const shared = counted(() => { reads++; return 3; });
  const state = { playerId: 1, factions: { a: shared, b: shared } };
  const differ = createDomainDiffer();

  reads = 0;
  const r0 = differ.diff(state, 0);
  // Hash walks both occurrences (2) + clone memoizes (1). The signer stays
  // exact: an identity hash memo is unsound across ancestor contexts.
  assert.equal(reads, 3);
  const up = r0.updates.find((u) => u.segs[0] === 'factions');
  assert.deepEqual(JSON.parse(JSON.stringify(up.v)), { a: { v: 3 }, b: { v: 3 } });

  // Unchanged re-sign: two hash reads, no clone, no shipment.
  let resigned = null;
  for (let t = 1; t <= 60 && !resigned; t++) {
    reads = 0;
    const r = differ.diff(state, t);
    if (reads > 0 && !r.updates.some((u) => u.segs[0] === 'factions')) resigned = reads;
  }
  assert.equal(resigned, 2);
});
