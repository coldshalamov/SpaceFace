// R036 (faction_verge roster + lookup sites) — exact-parity trials for the
// landed hunks; STOP-COLD sites are pinned at their original behaviour.
//
// Census (vergeCourt.update, schedule order 970, NEAR period 6, hasWork-gated;
// adventure always admitted, dormant survival only owes treatment):
//   _tickCheckpoints  1 full scan/admitted tick. Emits inside the scan
//                     (massWeighed, fines, scan chain, escort/pursuit) —
//                     listeners can spawn/kill/move rows mid-scan and the
//                     live iterator visits them. STOP-COLD (see T1).
//   _tickPermits      1 full scan/admitted tick after lapse emits. Greet and
//                     resolve emit; a later issuer sees the permit an earlier
//                     issuer just wrote. STOP-COLD (see T2).
//   _findReturnClaimant  called per unresolved return row (cap 16) — R x N
//                     full scans over a pure-read predicate. LANDED: one
//                     reduced candidate list per _tickReturnToPost reconcile
//                     (emit-free phase; base predicates static, dynamic flags
//                     re-read per row). See T4/T5/T9.
//   _tickReturnToPost drift loop  1 full scan/admitted tick, no emits. Its
//                     set (returnToPost rows incl. non-mobile cleanup) is NOT
//                     the claimant set; a snapshot build would cost the same
//                     scan it replaces. STOP-COLD (see T8).
//   _tickPursuit      crossed/submit branches: 1 scan in whichever branch
//                     runs, first-in-list ring wins (not nearest). Single
//                     scan; a cross-phase share would miss spawns from the
//                     emitting phases before it. STOP-COLD (see T3).
//   Published grid / typed lane for all of the above: INELIGIBLE. Eligibility
//   is data-keyed (flat machineKind or precursor kind, authored checkpoint /
//   permitIssuer flags; body type varies), authored radii are unbounded,
//   checkpoint/permit loops must visit far rows to clear exit/dwell state,
//   claimant rank 0/1 match at any distance, grid answers are id-ordered
//   where these loops are list-ordered, and no grid is published on
//   standalone/direct routes.
//
// Lookups:
//   _retirePassiveSurveyClaims  load-only; <=2 claims x <=16 passive rows.
//                     LANDED: build-once Map<machineId, gens[]> (NaN never
//                     strict-matches, never tabled). See T7.
//   _tickJury indexOf(false)  <=12 seats, per matched testimony. LANDED:
//                     monotonic first-false cursor (sole writer flips
//                     false->true only). See T6.
//
// Run: node --test test/night-r036.test.mjs  (parent runs; packet limit)

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { vergeCourt, ensureVergeState } from '../src/systems/faction_verge.js';
import { VERGE_MACHINE_BODIES } from '../src/data/factions/vergelayers.js';

const PASSIVE_SITE = 'helios_unanswered_survey';

function boot() {
  const bus = createBus();
  const sim = createSimulation({ seed: 4242, bus, systems: [vergeCourt] });
  const { state } = sim;
  state.mode = 'flight';
  state.world.currentSectorId = 'sector_veil_nebula';
  const player = sim.spawn({
    type: 'ship', team: 0, pos: { x: 60000, z: 60000 }, radius: 12, mass: 24,
    hull: 100, hullMax: 100, collides: true, data: { name: 'PLAYER' },
  });
  state.playerId = player.id;
  return { sim, state, bus, player, sys: sim.registry.get('vergeCourt') };
}

const machine = (sim, kind, x, z, extra = {}) => sim.spawn({
  type: 'machine', team: 1, factionId: 'faction_verge_layers',
  pos: { x, z }, radius: VERGE_MACHINE_BODIES[kind].radius, mass: 400,
  hull: VERGE_MACHINE_BODIES[kind].hull, hullMax: VERGE_MACHINE_BODIES[kind].hull,
  collides: true, data: { machineKind: kind, ...extra },
});

// Hand-built roster for direct method calls (the r008 fakeState pattern):
// verge reads entityList + entities.get only on these paths.
const fakePlayer = (x = 0, z = 0) => ({
  id: 1, type: 'ship', alive: true, pos: { x, z }, vel: { x: 0, z: 0 },
  mass: 24, radius: 12, data: {},
});
const fakeBody = (id, x, z, data = {}, extra = {}) => ({
  id, type: 'machine', alive: true, pos: { x, z }, mass: 100, radius: 10, data, ...extra,
});
function fakeState(rows = [], player = null) {
  const entities = new Map();
  const list = [];
  if (player) { entities.set(player.id, player); list.push(player); }
  for (const e of rows) {
    if (e && e.id != null) entities.set(e.id, e);
    list.push(e);
  }
  return {
    entities, entityList: list, playerId: player ? player.id : 0,
    simTime: 0, tick: 7, world: { currentSectorId: 's1' },
  };
}

test('R036 STOP-COLD checkpoints: a row appended by a weigh listener mid-scan is entered in the same scan, in list order', () => {
  const { sim, bus, sys } = boot();
  try {
    const player = fakePlayer(0, 0);
    const a = fakeBody(2, 0, 0, { machineKind: 'executor' });
    const b = fakeBody(3, 10, 0, { machineKind: 'executor' });
    const fake = fakeState([a], player);
    let appended = false;
    bus.on('verge:massWeighed', () => {
      if (appended) return;
      appended = true;
      fake.entityList.push(b);
      fake.entities.set(b.id, b);
    });
    const cleared = [];
    bus.on('verge:checkpointCleared', (p) => cleared.push(p.machineId));
    sys._tickCheckpoints(fake, 1 / 60);
    assert.equal(appended, true, 'listener appended B during A\'s enter emit');
    assert.deepEqual(cleared, [2, 3],
      'live iterator entered A then the late-appended B in the same tick — a phase snapshot would miss B');
    assert.equal(b.data.cpInside, true, 'B\'s retained ring state landed same-tick');
    assert.equal(player.data.weighedBy, 3, 'last weigh wins in list order');
  } finally { sim.dispose(); }
});

test('R036 STOP-COLD permits: a row appended by the greet log mid-scan is greeted and banked in the same scan', () => {
  const { sim, bus, sys } = boot();
  try {
    const player = fakePlayer(0, 0);
    const a = fakeBody(2, 0, 0, { machineKind: 'auditor' });
    const b = fakeBody(3, 0, 0, { machineKind: 'auditor' });
    const fake = fakeState([a], player);
    let appended = false;
    bus.on('comms:log', (p) => {
      if (appended || p.speaker !== 'Permit counter') return;
      appended = true;
      fake.entityList.push(b);
      fake.entities.set(b.id, b);
    });
    sys._tickPermits(fake, 1 / 60);
    assert.equal(appended, true, 'greet listener appended B mid-scan');
    assert.equal(a.data.permitGreeted, true);
    assert.equal(b.data.permitGreeted, true, 'B visited in the same scan, not next tick');
    assert.ok(Math.abs(b.data.permitDwell - 1 / 60) < 1e-12, 'B banked one dwell step');
  } finally { sim.dispose(); }
});

function pursuitFake(sys, rows, pursuit) {
  const player = fakePlayer(0, 0);
  const fake = fakeState(rows, player);
  const v = ensureVergeState(fake);
  v.pursuit = pursuit;
  return { fake, player };
}

test('R036 STOP-COLD pursuit crossed: first in-list ring inside its radius re-acquires, not the nearest', () => {
  const { sim, bus, sys } = boot();
  try {
    const prev = fakeBody(9, 6000, 0, { machineKind: 'executor', pursuitId: 40, vergeDriven: true });
    const first = fakeBody(4, 600, 0, { machineKind: 'executor' }); // in 700 ring, farther
    const near = fakeBody(5, 50, 0, { machineKind: 'executor' });   // nearer, later in list
    const { fake } = pursuitFake(sys, [prev, first, near], {
      id: 40, machineId: 9, gen: 0, status: 'crossed', sectorId: 's1',
      originX: 6000, originZ: 0, openedAt: 0, lastSeenAt: 0, crossedAt: 0, submitS: 0, fine: 100,
    });
    const resumed = [];
    bus.on('verge:pursuitResumed', (p) => resumed.push(p.machineId));
    sys._tickPursuit(fake, 1 / 60);
    assert.deepEqual(resumed, [4], 'list order wins over nearest-ring (id/lane order would pick 5)');
    assert.equal(fake.verge.pursuit.machineId, 4);
    assert.equal(prev.data.pursuitId, undefined, 'superseded warden mark lifted');
    assert.equal(prev.data.vergeDriven, undefined, 'superseded warden drive released');
    assert.equal(first.data.pursuitId, 40, 're-acquiring warden takes the mark');

    // A ring appended before this phase (spawned during an earlier emitting
    // phase of the same tick) is seen when the pursuit phase reads the list.
    const far = fakeBody(8, 6000, 0, { machineKind: 'executor' });
    const late = fakeBody(6, 0, 0, { machineKind: 'executor' });
    const second = pursuitFake(sys, [far], {
      id: 41, machineId: 8, gen: 0, status: 'crossed', sectorId: 's1',
      originX: 6000, originZ: 0, openedAt: 0, lastSeenAt: 0, crossedAt: 0, submitS: 0, fine: 100,
    });
    second.fake.entityList.push(late);
    second.fake.entities.set(late.id, late);
    resumed.length = 0;
    sys._tickPursuit(second.fake, 1 / 60);
    assert.deepEqual(resumed, [6], 'phase-fresh roster: the late ring re-acquires');
  } finally { sim.dispose(); }
});

test('R036 STOP-COLD pursuit submit: the first ring in list order takes the submission', () => {
  const { sim, bus, sys } = boot();
  try {
    const warden = fakeBody(9, 5000, 0, { machineKind: 'executor' });
    const firstRing = fakeBody(4, 300, 0, { machineKind: 'executor' });  // within submit radius, first
    const nearRing = fakeBody(5, 10, 0, { machineKind: 'executor' });    // nearer, later
    const { fake } = pursuitFake(sys, [firstRing, nearRing, warden], {
      id: 42, machineId: 9, gen: 0, status: 'hot', sectorId: 's1',
      originX: 0, originZ: 0, openedAt: 0, lastSeenAt: 0, crossedAt: 0, submitS: 2.9, fine: 100,
    });
    const submitted = [];
    bus.on('verge:pursuitSubmitted', (p) => submitted.push(p.machineId));
    sys._tickPursuit(fake, 0.2);
    assert.deepEqual(submitted, [4], 'first-in-list ring inside 320 filed the submission');
    assert.equal(fake.verge.pursuit, null, 'pursuit closed on submission');
  } finally { sim.dispose(); }
});

test('R036 roster landed: claimant reconcile visits fillers once to build + once for drift, claims in score order, claimed rows excluded next row', () => {
  const { sim, sys } = boot();
  try {
    const a = fakeBody(2, 0, 0, { machineKind: 'executor' }, { occupantGeneration: 5 });
    const b = fakeBody(3, 30, 0, { machineKind: 'executor' }, { occupantGeneration: 6 });
    let fillerReads = 0;
    const fillers = [];
    for (let i = 0; i < 40; i++) {
      const f = { id: 100 + i, type: 'ship', pos: { x: 5000 + i, z: 5000 }, mass: 5, radius: 8, data: {} };
      Object.defineProperty(f, 'alive', {
        configurable: true, enumerable: true,
        get() { fillerReads++; return true; },
      });
      fillers.push(f);
    }
    // Shuffled roster: B before A; claimant choice is by score, not order.
    const fake = fakeState([b, ...fillers, a]);
    const v = ensureVergeState(fake);
    const r1 = { machineId: 900, gen: 1, kind: 'executor', x: 0, z: 0, sectorId: 's1', key: '', siteId: '' };
    const r2 = { machineId: 901, gen: 1, kind: 'executor', x: 0, z: 0, sectorId: 's1', key: '', siteId: '' };
    const r3 = { machineId: 902, gen: 1, kind: 'executor', x: 0, z: 0, sectorId: 's1', key: '', siteId: '' };
    v.returns = [r1, r2, r3];
    fillerReads = 0;
    sys._tickReturnToPost(fake, 1 / 60);
    assert.equal(r1.machineId, 2, 'nearest anchor (A, dist 0) answered the first row');
    assert.equal(r1.gen, 5, 'row took the claimant occupant generation');
    assert.equal(r2.machineId, 3, 'A claimed by r1 is excluded for r2 (returnToPost re-read per row); B answers');
    assert.equal(r2.gen, 6);
    assert.equal(r3.machineId, 902, 'no claimant left: third row untouched');
    assert.equal(b.data.returnToPost, true, 'B still homeward after its drift step');
    assert.equal(a.data.returnToPost, undefined, 'A arrived at its post in the same tick and cleared');
    assert.equal(fillerReads, 80,
      'one build enumeration (40) + the unchanged drift enumeration (40); the old per-row walks would read 3x40+40=160');
  } finally { sim.dispose(); }
});

test('R036 roster parity: claimant tie keeps first in list, edge inclusive, large body by centre, keyed far claimant beats near nameless', () => {
  const { sim, sys } = boot();
  try {
    const row = () => ({
      machineId: 900, gen: 1, kind: 'executor', x: 0, z: 0, sectorId: 's1', key: '', siteId: '',
    });
    // Exact score tie: list order (not id, not spawn identity) decides.
    const p = fakeBody(2, 10, 0, { machineKind: 'executor' });
    const q = fakeBody(3, -10, 0, { machineKind: 'executor' });
    let fake = fakeState([p, q]);
    assert.equal(sys._findReturnClaimant(fake, ensureVergeState(fake), row()), p, 'tie to first listed');
    fake = fakeState([q, p]);
    assert.equal(sys._findReturnClaimant(fake, ensureVergeState(fake), row()), q, 'tie reverses with the list');

    // Edge: centre exactly at returnClaimR is eligible; one past is not,
    // even when the past-edge body has a huge radius (centre distance rules).
    const edge65 = fakeBody(4, 65, 0, { machineKind: 'executor' }, { radius: 999 });
    const edge64 = fakeBody(5, 64, 0, { machineKind: 'executor' });
    fake = fakeState([edge65, edge64]);
    assert.equal(sys._findReturnClaimant(fake, ensureVergeState(fake), row()), edge64,
      'boundary-inclusive; the 65-unit large body does not overlap in');
    fake = fakeState([edge65]);
    assert.equal(sys._findReturnClaimant(fake, ensureVergeState(fake), row()), null,
      'past the edge: no claimant (a disc around the post at any finite radius misses rank-0 too, below)');

    // Rank 0 (authored checkpoint key) matches at any distance and outranks
    // a nameless warden standing on the post.
    const keyed = fakeBody(6, 5000, 0, { machineKind: 'executor', checkpointId: 'site1' });
    const nameless = fakeBody(7, 5, 0, { machineKind: 'executor' });
    fake = fakeState([nameless, keyed]);
    const keyedRow = { ...row(), key: 'cp:site1', kind: '' };
    assert.equal(sys._findReturnClaimant(fake, ensureVergeState(fake), keyedRow), keyed,
      'authored site key anywhere in the sector wins over the near nameless body');
  } finally { sim.dispose(); }
});

test('R036 roster parity: a claimant spawned after an empty reconcile is claimed next tick (candidates are never cached)', () => {
  const { sim, sys } = boot();
  try {
    const fake = fakeState([]);
    const v = ensureVergeState(fake);
    const r = { machineId: 900, gen: 1, kind: 'executor', x: 100, z: 0, sectorId: 's1', key: '', siteId: '' };
    v.returns = [r];
    sys._tickReturnToPost(fake, 1 / 60);
    assert.equal(r.machineId, 900, 'empty roster: row untouched');
    const late = fakeBody(8, 100, 0, { machineKind: 'executor' }, { occupantGeneration: 2 });
    fake.entityList.push(late);
    fake.entities.set(late.id, late);
    sys._tickReturnToPost(fake, 1 / 60);
    assert.equal(r.machineId, 8, 'late spawn claimed on the next reconcile');
    assert.equal(r.gen, 2);
  } finally { sim.dispose(); }
});

test('R036 STOP-COLD drift loop: already-returning driven and non-mobile rows keep their original handling', () => {
  const { sim, sys } = boot();
  try {
    const driven = fakeBody(2, 1000, 0, {
      machineKind: 'executor', returnToPost: true, returnPostX: 0, returnPostZ: 0, vergeDriven: true,
    });
    const immobile = fakeBody(3, 0, 0, {
      machineKind: 'auditor', returnToPost: true, returnPostX: 10, returnPostZ: 0,
    });
    const fake = fakeState([driven, immobile]);
    ensureVergeState(fake); // returns: []
    sys._tickReturnToPost(fake, 1 / 60);
    assert.ok(driven.pos.x < 1000, 'driven warden (claimant-ineligible) still drifts home in loop 2');
    assert.equal(driven.data.returnToPost, true);
    assert.equal(immobile.data.returnToPost, undefined, 'non-mobile returner fields deleted, as before');
    assert.equal(immobile.data.returnPostX, undefined);
  } finally { sim.dispose(); }
});

test('R036 roster live route: late-spawned nearer warden claims the owed post by anchor score', () => {
  const { sim, state, sys } = boot();
  try {
    const v = ensureVergeState(state);
    const r = {
      machineId: 424242, gen: 3, kind: 'executor', x: 0, z: 0,
      sectorId: state.world.currentSectorId, key: '', siteId: '', at: 0,
    };
    v.returns = [r];
    sim.step();
    assert.equal(r.machineId, 424242, 'no warden alive: the debt waits');
    const farFirst = machine(sim, 'executor', 63, 0);
    const nearLate = machine(sim, 'executor', 60, 0);
    sim.step();
    assert.equal(r.machineId, nearLate.id, 'nearer anchor wins over earlier-listed farther warden');
    assert.equal(nearLate.data.returnToPost, true, 'claimant posted homeward on the live route');
    assert.equal(farFirst.data.returnToPost, undefined, 'farther warden not claimed');
    assert.ok(v.returns.includes(r), 'row retained while the drift is unfinished');
  } finally { sim.dispose(); }
});

test('R036 lookup landed (jury cursor): seats wake in first-false order, pre-awake seats skipped, all-awake breaks unconsumed', () => {
  const { sim, bus, sys } = boot();
  try {
    const jury = fakeBody(2, 0, 0, { machineKind: 'sleeping_jury' });
    const testimony = (id, x) => fakeBody(id, x, 0, { testimony: true, weighedMass: 10 }, { type: 'payload' });
    const t1 = testimony(3, 10);
    const t2 = testimony(4, 20);
    const t3 = testimony(5, 30);
    const fake = fakeState([jury, t1, t2, t3]);
    const v = ensureVergeState(fake);
    v.jurors = [true, false, true, false, true, false, true, false, true, false, true, false];
    const wokeSeats = [];
    bus.on('verge:jurorWoke', (p) => wokeSeats.push(p.juror));
    sys._tickJury(fake);
    assert.deepEqual(wokeSeats, [1, 3, 5], 'first-false seats in order, awake prefix never rescanned into a seat');
    assert.equal(v.jurorsAwake, 9, '6 pre-awake + 3 woken');
    assert.equal(t1.data.testimonyConsumed, true);
    assert.equal(t1.data.testimonyFor, 2);
    assert.equal(t3.data.testimonyFor, 2);

    // All awake: the next weighed testimony breaks the inner walk unconsumed.
    const t4 = testimony(6, 40);
    fake.entityList.push(t4);
    fake.entities.set(t4.id, t4);
    v.jurors.fill(true);
    wokeSeats.length = 0;
    sys._tickJury(fake);
    assert.deepEqual(wokeSeats, [], 'no seat, no wake');
    assert.equal(t4.data.testimonyConsumed, undefined, 'all-awake break leaves testimony spent-by-nobody');
    assert.equal(v.jurorsAwake, 12);
  } finally { sim.dispose(); }
});

test('R036 lookup landed (retire table): each passive row read once, non-matching claims kept, passive rows removed, survivors retained in order', () => {
  const { sim, sys } = boot();
  try {
    const fake = fakeState([]);
    const v = ensureVergeState(fake);
    let machineIdReads = 0;
    const passiveRow = (machineId) => {
      const row = { gen: 1, kind: 'surveyor_prism', siteId: PASSIVE_SITE, x: 0, z: 0 };
      Object.defineProperty(row, 'machineId', {
        configurable: true, enumerable: true,
        get() { machineIdReads++; return machineId; },
      });
      return row;
    };
    const passives = [];
    for (let i = 0; i < 16; i++) passives.push(passiveRow(100 + i));
    const np1 = { machineId: 200, gen: 1, kind: 'executor', siteId: 'other', x: 0, z: 0 };
    const np2 = { machineId: 201, gen: 1, kind: 'executor', siteId: 'other', x: 0, z: 0 };
    v.returns = [np1, ...passives, np2];
    const escort = { machineId: 999, gen: 1 };
    const pursuit = { machineId: 998, gen: 2 };
    v.escort = escort;
    v.pursuit = pursuit;
    machineIdReads = 0;
    sys._retirePassiveSurveyClaims(fake, v);
    assert.equal(machineIdReads, 16,
      'build-once table reads each passive row\'s machineId exactly once (per-claim .some would read 2x16)');
    assert.equal(v.escort, escort, 'no matching passive row: escort claim kept');
    assert.equal(v.pursuit, pursuit, 'no matching passive row: pursuit claim kept');
    assert.deepEqual(v.returns, [np1, np2], 'passive rows retired, survivors are the same objects in order');
  } finally { sim.dispose(); }
});

test('R036 lookup parity (retire): same-id respawn under a new gen does not match; matching gen retires; live passive machine retires drive', () => {
  const { sim, sys } = boot();
  try {
    const passive = (machineId, gen) => ({
      machineId, gen, kind: 'surveyor_prism', siteId: PASSIVE_SITE, x: 0, z: 0,
    });
    const fake = fakeState([]);
    const v = ensureVergeState(fake);
    v.returns = [passive(7, 1), passive(7, 1)]; // tied duplicate rows: existence wins once
    const respawned = { machineId: 7, gen: 2 };
    v.escort = respawned;
    v.pursuit = { machineId: 7, gen: 1, id: 9 };
    sys._retirePassiveSurveyClaims(fake, v);
    assert.equal(v.escort, respawned, 'same id, new occupant gen: claim survives the table');
    assert.equal(v.pursuit, null, 'id+gen match: pursuit retired');
    assert.deepEqual(v.returns, [], 'both tied passive rows retired from the ledger');

    const live = fakeBody(8, 0, 0, {
      machine: { kind: 'surveyor_prism', siteId: PASSIVE_SITE }, vergeDriven: true,
    });
    const fake2 = fakeState([live]);
    const v2 = ensureVergeState(fake2);
    v2.returns = [];
    v2.escort = { machineId: 8, gen: 0 };
    sys._retirePassiveSurveyClaims(fake2, v2);
    assert.equal(v2.escort, null, 'seat occupant is itself a passive survey: claim retired without the table');
    assert.equal(live.data.vergeDriven, undefined, 'drive released off the retired machine');
  } finally { sim.dispose(); }
});
