// R077 (reserve packet) — repeated searches / roster scans / temp allocs in
// src/systems/faction_vael.js. Line refs are pre-hunk.
//
// CENSUS (verified against live callers; update() runs _tickInvoices/_tickWrits/
// _tickPatrols/_tickClauses/_tickDebtors every tick, _scan refreshes on the
// schedule's scan slot (period 3), hasWork is the stepper's idle probe):
//
// CHANGED _scan roster walk (was ~L625) — LANDED. The full entityList walk ran
//   at scan cadence to bucket a handful of Vael hulls. Now the VAEL_TAG lane
//   (every ledger-flagged hull) merges with the shipLike lane (plain authored
//   Vael ships/drones the tag predicate cannot see) by list position. Both
//   lanes answer in entityList order and exclude the dead, so buckets keep the
//   walk's objects and order; a stale index falls back to each query's own
//   filtered walk (still list-ordered, still correct, just not faster).
//   Pin trace: free payloads carry counting flag getters — the old walk read
//   their bucket flags every scan (96 reads); the lanes never touch them (0).
//
// CHANGED _tickWrits telegraph sweep (was ~L1340 v.writs.some per key) —
//   LANDED. Open writ ids are collected once after the main loop (states are
//   final there: closes already landed), then each wind-up is one includes().
//   Object.keys snapshot replaced by for-in + own-key guard (the sweep only
//   deletes the key it visits; no emits, no adds). Pin trace: writ.state
//   counting getters — old code 3 (main loop) + 9 (sweeps) = 12 reads; new
//   code 3 + 3 = 6. Object.keys(writTelegraphs) calls: 1 -> 0.
//
// CHANGED _tickPatrols (was ~L1422-1442) — LANDED. hasOpenVaelBusiness keeps
//   its short-circuit some() but _keyed(liens) replaces the per-tick
//   Object.keys array; the Reading's filter+reduce fuse into one counting
//   pass at the same mutation point (nothing emits between the old filter
//   site and the fused loop); authored.concat(patrols) in both the Reading
//   and hull-script walks fuse into two passes in the same order.
//   Pin traces: Array.prototype.filter/concat calls with the ledger/scan
//   arrays as receivers during one direct _tickPatrols: 1/2 -> 0/0.
//   Object.keys(liens) during one direct _tickPatrols: 1 -> 0.
//
// CHANGED _tickPatrols patrol removal (was ~L1371/~L1410 filter) — LANDED.
//   Backwards splice removes every occurrence of the row reference, matching
//   filter(r => r !== row) contents and order without replacing the array.
//   Array identity is not a contract here: ensureVaelState itself swaps
//   v.patrols via dropMalformed. Pin trace: v.patrols === captured array
//   after a lost/withdrawn patrol (filter replaced it).
//
// CHANGED _tickAnchors liens sweep (was ~L853 Object.keys) — LANDED.
//   for-in + own-key guard; the body only deletes the visited key and stamps
//   the anchor entity, no emits, so live-enumeration and snapshot agree.
//   Pin trace: Object.keys(liens) calls in one step drop by the sweep's call
//   (ensureVaelState's own normalization call remains).
//
// SKIPPED _tickWrits invoices.find per writ (was ~L1250) — once per open writ
//   per tick; live writs are capped at 1 (writMaxLive) over at most ~14
//   invoice rows. A per-tick Map would allocate more than the scan it
//   replaces. Already a once-per-decision lookup.
//
// SKIPPED _tickPatrols hail/mark invoices.some (was ~L1387/~L1399) — each
//   branch emits unconditionally when it runs (vael:patrolHail / vael:marked
//   + comms log), and a listener may pay/file invoices re-entrantly. The
//   per-patrol re-read is that callback fence; a tick cache invalidated after
//   every emit would save exactly zero scans (proven in the card analysis).
//
// SKIPPED _collectDebtor witness walk (was ~L1979) — cold: once per debtor
//   collection, an event, not a tick. The walk short-circuits on the first
//   Vael hull in reach and most rows fail the faction check first.
//
// SKIPPED _lienMassBodies fallback walk (was ~L892) and hasWork entityList
//   fallback (was ~L2178) — both are the stale/missing-index correctness
//   fence (lanes exclude corpses by design; these paths prove still-listed
//   clamped hulls). The fresh paths already ride the lanes.
//
// SKIPPED _tickAnchors riding Set (was ~L771) — built once per tick from the
//   same pass that consumes it, sized by live anchors (a handful); an array
//   would allocate comparably and trade O(1) has() for includes() scans.
//
// Honest seams: counts come from counting getters on real spawned rows and
// from temporarily wrapping Object.keys / Array.prototype.filter/concat and
// recording receivers, restored in finally (the night-r013 technique). No
// source-text assertions. Parity claims run through the live producers
// (sim.step, _postPatrol/_postDebtor/_postWrit, direct _tick* calls with the
// same arguments update() passes, as the expansion suite already does).

import assert from 'node:assert/strict';
import test from 'node:test';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { vaelLiens, ensureVaelState } from '../src/systems/faction_vael.js';

const SEED = 7341;
const HOME = 'sector_veil_nebula';
const FLAGS = ['vaelPatrol', 'vaelWrit', 'vaelWritTender', 'vaelLance', 'vaelDebtor',
  'vaelCrate', 'vaelRider', 'vaelDefaulter', 'vaelClauseDebtor', 'vaelGift'];

function boot({ sector = HOME, credits = 50000 } = {}) {
  const bus = createBus();
  const sim = createSimulation({ seed: SEED, bus, systems: [vaelLiens] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = sector;
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true, data: { name: 'PLAYER' },
  });
  state.playerId = player.id;
  state.player.credits = credits;
  state.factions = state.factions || {};
  state.factions.faction_vael = { rep: 0 };
  bus.on('economy:chargeCredits', (p) => {
    state.player.credits = Math.max(0, state.player.credits - (Number(p.amount) || 0));
  });
  bus.on('economy:grantCredits', (p) => {
    state.player.credits += Number(p.amount) || 0;
  });
  bus.on('faction:repDelta', (p) => {
    state.factions.faction_vael.rep += Number(p.delta) || 0;
  });
  const sys = sim.registry.get('vaelLiens');
  const collect = (name) => { const out = []; bus.on(name, (p) => out.push(p)); return out; };
  sim.step();
  const visit = ensureVaelState(state).visits[sector];
  return { sim, state, bus, player, sys, visit, collect };
}

function quiet(visit) {
  visit.nextPatrolAt = 1e12;
  visit.nextClauseAt = 1e12;
  visit.nextDebtorAt = 1e12;
}

// ── _scan: lane census replaces the full roster walk ─────────────────────────

test('_scan buckets the same hulls in list order without walking free hulls', () => {
  const { sim, state, visit, sys, player } = boot();
  try {
    quiet(visit);
    const spawn = (opts) => sim.spawn({
      radius: 10, mass: 10, hull: 50, hullMax: 50, collides: true,
      vel: { x: 0, z: 0 }, pos: { x: 9000, z: 9000 }, ...opts,
    });
    // Interleaved spawns: authored Vael ship (no ledger flag — the tag-lane
    // gap), free payloads, authored Vael station, ledger props.
    const free = [];
    const vaelShipA = spawn({ type: 'ship', team: 1, factionId: 'faction_vael', data: { name: 'A' } });
    for (let i = 0; i < 12; i++) free.push(spawn({ type: 'payload', team: 0, factionId: null, data: { name: `free${i}` } }));
    const vaelStation = spawn({ type: 'station', team: 1, factionId: 'faction_vael', data: { name: 'ST' } });
    const vaelShipB = spawn({ type: 'drone', team: 1, factionId: 'faction_vael', data: { name: 'B' } });
    for (let i = 12; i < 24; i++) free.push(spawn({ type: 'payload', team: 0, factionId: null, data: { name: `free${i}` } }));
    const crate = spawn({ type: 'payload', team: 0, factionId: 'faction_vael', data: { vaelCrate: true, name: 'crate' } });
    const defaulter = spawn({ type: 'ship', team: 1, factionId: null, data: { vaelDefaulter: true, name: 'def' } });
    const tender = spawn({ type: 'ship', team: 1, factionId: 'faction_vael', data: { vaelWrit: true, vaelWritTender: true, name: 'wt' } });
    const lance = spawn({ type: 'ship', team: 1, factionId: 'faction_vael', data: { vaelLance: true, vaelWrit: true, name: 'wl' } });
    const patrolRow = sys._postPatrol(state, HOME, sys._scan(state));
    const patrolEnt = state.entities.get(patrolRow.entityId);
    const debtorRow = sys._postDebtor(state);
    const debtorEnt = state.entities.get(debtorRow.entityId);
    const anchorEnt = state.entities.get(debtorRow.anchorId);
    assert.ok(anchorEnt && anchorEnt.data.lienAnchor === true, 'debtor carries its clamp');

    // Counting getters on the free payloads' ledger flags: the old walk read
    // vaelPatrol/vaelWritTender/vaelLance/vaelDebtor on every one of them.
    let freeReads = 0;
    for (const e of free) {
      for (const f of FLAGS) {
        let stored = e.data[f];
        Object.defineProperty(e.data, f, {
          enumerable: true, configurable: true,
          get() { freeReads++; return stored; },
          set(v) { stored = v; },
        });
      }
    }
    const scan = sys._scan(state);
    assert.equal(freeReads, 0,
      'lane census never reads a free hull (old walk: 4 reads x 24 hulls)');
    assert.equal(scan.player, player);
    // List order = spawn order, authored Vael hulls only (crate/defaulter out,
    // anchor in — Vael metal whether the desk filed it or not).
    assert.deepEqual(scan.authored.map((e) => e.id),
      [vaelShipA.id, vaelStation.id, vaelShipB.id, anchorEnt.id]);
    assert.deepEqual(scan.patrols.map((e) => e.id), [patrolEnt.id]);
    assert.deepEqual(scan.writTenders.map((e) => e.id), [tender.id]);
    assert.deepEqual(scan.writLances.map((e) => e.id), [lance.id]);
    assert.deepEqual(scan.debtors.map((e) => e.id), [debtorEnt.id]);
    assert.ok(!scan.authored.includes(crate) && !scan.authored.includes(defaulter));

    // Late foreign spawn: pushed straight into the roster with no index sync.
    // The queries fall back to their walks and the buckets stay exact.
    const lateShip = {
      id: 987654, type: 'ship', team: 1, factionId: 'faction_vael', alive: true,
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 10, mass: 10,
      data: { name: 'late' },
    };
    state.entityList.push(lateShip);
    state.entities.set(lateShip.id, lateShip);
    const scan2 = sys._scan(state);
    assert.deepEqual(scan2.authored.map((e) => e.id),
      [vaelShipA.id, vaelStation.id, vaelShipB.id, anchorEnt.id, lateShip.id],
      'stale-index fallback keeps the walk buckets');
  } finally {
    sim.dispose();
  }
});

// ── _tickWrits sweep: open writ ids collected once ───────────────────────────

test('_tickWrits sweep reads each writ state once and keeps the live wind-up', () => {
  const { sim, state, sys, player } = boot();
  try {
    const v = ensureVaelState(state);
    let stateReads = 0;
    const writRow = (id, st) => {
      let cur = st;
      const row = { id, invoiceId: `inv:${id}`, tenderId: 555000 + Number(id.slice(6)), tenderGen: null, lanceIds: [] };
      Object.defineProperty(row, 'state', {
        enumerable: true, configurable: true,
        get() { stateReads++; return cur; },
        set(x) { cur = x; },
      });
      return row;
    };
    v.writs = [writRow('writ:1', 'spent'), writRow('writ:2', 'recalled'), writRow('writ:3', 'broken')];
    v.writTelegraphs = {
      a: { writId: 'writ:9', fireAt: 10 },
      b: { writId: 'writ:2', fireAt: 10 },
      c: 'junk-row',
      d: { writId: 'writ:1', fireAt: 10 },
    };
    stateReads = 0;
    const origKeys = Object.keys;
    let keysCalls = 0;
    Object.keys = (o) => { if (o === v.writTelegraphs) keysCalls++; return origKeys(o); };
    try {
      sys._tickWrits(state, 1 / 60, { player: null, writLances: [] }, v);
    } finally {
      Object.keys = origKeys;
    }
    // Main loop reads each state once (3); the sweep must not re-read per
    // wind-up (old some(): 3 wind-ups x 3 writs = 9 more, total 12).
    assert.ok(stateReads <= 6, `writ state reads ${stateReads} <= 6 (old code: 12)`);
    assert.equal(keysCalls, 0, 'sweep enumerates the wind-ups without Object.keys');
    assert.deepEqual(Object.keys(v.writTelegraphs), [],
      'wind-ups for closed writs and malformed rows all die');

    // Retention: a real posted writ with a live tender keeps its wind-up
    // object untouched when the sweep runs.
    const inv = {
      id: 'inv:77', amount: 100, mass: 5, cause: 'test', issuedAt: 0, dueAt: 1e9,
      nextWritAt: 0, stage: 2, state: 'open', writId: null,
    };
    v.invoices = [inv];
    v.writs = [];
    const writ = sys._postWrit(state, inv);
    assert.ok(writ && writ.state === 'open');
    const tenderEnt = state.entities.get(writ.tenderId);
    tenderEnt.pos.x = player.pos.x + 50;
    tenderEnt.pos.z = player.pos.z;
    const tg = {
      tenderId: tenderEnt.id, targetId: player.id, writId: writ.id,
      fireAt: state.simTime + 100,
    };
    v.writTelegraphs = { [tenderEnt.id]: tg };
    sys._tickWrits(state, 1 / 60, sys._scan(state), v);
    assert.equal(v.writTelegraphs[tenderEnt.id], tg,
      'live wind-up retained, same object');
    assert.equal(writ.state, 'open');
  } finally {
    sim.dispose();
  }
});

// ── _tickPatrols: fused Reading count, no concat, no Object.keys(liens) ─────

test('_tickPatrols Reading fuses filter/concat away with identical totals', () => {
  const { sim, state, visit, sys, collect } = boot();
  try {
    quiet(visit);
    const v = ensureVaelState(state);
    const mkInv = (id, amount, st) => ({
      id, amount, mass: 1, cause: 'test', issuedAt: 0, dueAt: 1e9,
      nextWritAt: 0, stage: 0, state: st, writId: null,
    });
    v.invoices = [mkInv('inv:a', 500, 'open'), mkInv('inv:b', 999, 'paid'), mkInv('inv:c', 700, 'open')];
    const row = sys._postPatrol(state, HOME, sys._scan(state));
    const e = state.entities.get(row.entityId);
    e.pos.x = 100; e.pos.z = 0;
    visit.readAt = null;
    const readings = collect('vael:reading');
    const hullReads = collect('vael:hullScriptRead');
    const scan = sys._scan(state);
    const origFilter = Array.prototype.filter;
    const origConcat = Array.prototype.concat;
    const origKeys = Object.keys;
    let filterCalls = 0, concatCalls = 0, keysCalls = 0;
    Array.prototype.filter = function (fn, thisArg) {
      if (this === v.invoices) filterCalls++;
      return origFilter.call(this, fn, thisArg);
    };
    Array.prototype.concat = function (...args) {
      if (this === scan.authored) concatCalls++;
      return origConcat.apply(this, args);
    };
    Object.keys = (o) => { if (o === v.liens) keysCalls++; return origKeys(o); };
    try {
      sys._tickPatrols(state, 1 / 60, scan, visit, v);
    } finally {
      Array.prototype.filter = origFilter;
      Array.prototype.concat = origConcat;
      Object.keys = origKeys;
    }
    assert.equal(filterCalls, 0, 'Reading counts open bills without filter (old code: 1)');
    assert.equal(concatCalls, 0, 'Reading/hull walks fuse the concat (old code: 2)');
    assert.equal(keysCalls, 0, 'hasOpenVaelBusiness needs no Object.keys array');
    assert.equal(readings.length, 1, 'the Reading fires once');
    assert.equal(readings[0].entityId, e.id);
    assert.equal(readings[0].openInvoices, 2);
    assert.equal(readings[0].invoiceTotal, 1200);
    assert.equal(hullReads.length, 1, 'hull script still read on the patrol pass');
    assert.equal(hullReads[0].entityId, e.id);

    // Shuffled ledger order: same totals on the next visit's Reading.
    v.invoices = [v.invoices[2], v.invoices[1], v.invoices[0]];
    visit.readAt = null;
    sys._tickPatrols(state, 1 / 60, sys._scan(state), visit, v);
    assert.equal(readings.length, 2);
    assert.equal(readings[1].openInvoices, 2);
    assert.equal(readings[1].invoiceTotal, 1200);
  } finally {
    sim.dispose();
  }
});

// ── Patrol removal: splice keeps the ledger array identity ───────────────────

test('lost and withdrawn patrols splice out without replacing v.patrols', () => {
  const { sim, state, visit, sys, collect } = boot();
  try {
    quiet(visit);
    const filed = collect('vael:ledgerFiled');
    const withdrew = collect('vael:patrolWithdrew');
    const v = ensureVaelState(state);

    const lostRow = sys._postPatrol(state, HOME, sys._scan(state));
    const arrAfterPost = v.patrols;
    sys.helpers.removeEntity(lostRow.entityId, { reason: 'test_gone' });
    sim.step();
    assert.equal(v.patrols, arrAfterPost, 'lost patrol: same array object');
    assert.equal(v.patrols.length, 0);
    assert.equal(filed.filter((p) => p.kind === 'patrol_lost').length, 1);

    // Duplicate references to one row all leave with it, as filter did.
    const dupRow = sys._postPatrol(state, HOME, sys._scan(state));
    v.patrols.push(dupRow);
    const arrDup = v.patrols;
    sys.helpers.removeEntity(dupRow.entityId, { reason: 'test_gone' });
    sim.step();
    assert.equal(v.patrols, arrDup);
    assert.equal(v.patrols.length, 0, 'both duplicate entries removed');

    const farRow = sys._postPatrol(state, HOME, sys._scan(state));
    const farEnt = state.entities.get(farRow.entityId);
    farEnt.pos.x = 9000; farEnt.pos.z = 0;
    state.simTime += 2000;
    farRow.aloneAt = state.simTime - 1000;
    const arrFar = v.patrols;
    sim.step();
    assert.equal(v.patrols, arrFar, 'withdrawn patrol: same array object');
    assert.equal(v.patrols.length, 0);
    assert.equal(withdrew.length, 1);
    assert.equal(withdrew[0].patrolId, farRow.id);
  } finally {
    sim.dispose();
  }
});

// ── _tickAnchors liens sweep: for-in replaces the keys snapshot ──────────────

test('_tickAnchors sweeps stale lien rows without an Object.keys snapshot', () => {
  const { sim, state, visit, sys, player } = boot();
  try {
    quiet(visit);
    const v = ensureVaelState(state);
    const anchor = sys._clampLien(state, player, null, { mass: 10 });
    assert.ok(anchor, 'clamp lands on the pilot');
    const liveRow = v.liens[anchor.id];
    assert.ok(liveRow, 'live lien row filed');
    v.liens['999999'] = {
      anchorId: 999999, hostId: 424242, mass: 10, attachedAt: 0, attachedTick: 0,
    };
    const origKeys = Object.keys;
    let keysCalls = 0;
    Object.keys = (o) => { if (o === v.liens) keysCalls++; return origKeys(o); };
    try {
      sim.step();
    } finally {
      Object.keys = origKeys;
    }
    // ensureVaelState's own normalization reads the keys once per step; the
    // sweep's snapshot call is gone (old code: 2+ including _tickPatrols).
    assert.equal(keysCalls, 1, `Object.keys(liens) calls ${keysCalls} (old code: >= 2)`);
    assert.equal(v.liens['999999'], undefined, 'stale row swept');
    assert.equal(v.liens[anchor.id], liveRow, 'live row retained, same object');
  } finally {
    sim.dispose();
  }
});
