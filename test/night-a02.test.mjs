import test from 'node:test';
import assert from 'node:assert/strict';

// NIGHT-2 A02 (SIM-12): share already-gathered candidates across repeated perception
// checks for the same observer and unchanged input snapshot, keeping the exact range,
// cloak and earshot predicates per consumer, on indexed and cold worlds alike.
//
// Failing-before evidence: the scan-count test below. On the unshared code every
// evaluateAdventureSense call re-scans the full candidate list in heardEngagedWingman
// (one pos read per candidate per call, ~328 reads for 8 calls over 42 candidates).
// The shared engaged subset reads each candidate's pos once at fill time and then only
// the engaged members per call (~104), so the <200 bound fails before and passes after.
// The remaining tests are equivalence guards that must hold before and after: cloak
// toggles, observer moves, same-simTime wingman chains, candidate removal, the
// update-pass earshot chain, and frozen-snapshot contact order.

import {
  evaluateAdventureSense, adventureSenseFor, updateAdventureSenses,
  resetAdventureSenses, SENSE_STATE,
} from '../src/ai/adventureSenses.js';
import { PerceptionMemory } from '../src/ai/perception.js';
import { stableId } from '../src/ai/contracts.js';

function makeWorld(indexed) {
  const state = {
    simTime: 0, tick: 0, playerId: 1,
    entityList: [], entities: new Map(), combat: { entities: {} },
  };
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, data: {} };
  state.entities.set(1, player);
  state.entityList.push(player);
  let version = 0;
  const refreshIndex = () => {
    if (!indexed) return;
    state.entityIndex = {
      __spacefaceEntityIndexV1: true, ready: true, version: ++version,
      shipLike: state.entityList.filter((e) => e.type === 'ship' || e.type === 'drone'),
      _sourceList: state.entityList, _sourceLength: state.entityList.length,
    };
  };
  refreshIndex();
  const ship = (id, team, x, z) => {
    const e = {
      id, type: 'ship', alive: true, team, hull: 100, hullMax: 100,
      pos: { x, z }, data: { ai: { perceptionRange: 900, homePos: { x, z } } },
    };
    state.entities.set(id, e);
    state.entityList.push(e);
    refreshIndex();
    return e;
  };
  return { state, player, ship, refreshIndex };
}

test('indexed: repeated checks for one observer share the engaged subset (scan count)', () => {
  const { state, player, ship } = makeWorld(true);
  const fillers = [];
  for (let i = 0; i < 38; i++) fillers.push(ship(100 + i, 1, 9000 + i * 100, 9000));
  const w1 = ship(200, 1, 5300, 200);
  const w2 = ship(201, 1, 4700, -200);
  const observer = ship(9, 1, 5000, 0);
  const counter = { n: 0 };
  for (const e of [...fillers, w1, w2]) {
    const p = e.pos;
    Object.defineProperty(e, 'pos', { configurable: true, get() { counter.n++; return p; } });
  }
  // Wingmen engage by damage (their own checks short-circuit before any wingman scan).
  assert.equal(evaluateAdventureSense(state, w1, player, { nowS: 0, recentlyDamaged: true }).state, SENSE_STATE.ENGAGED);
  assert.equal(evaluateAdventureSense(state, w2, player, { nowS: 0, recentlyDamaged: true }).state, SENSE_STATE.ENGAGED);
  counter.n = 0;
  for (let i = 1; i <= 8; i++) {
    const r = evaluateAdventureSense(state, observer, player, { nowS: i });
    assert.equal(r.state, SENSE_STATE.ENGAGED, `call ${i}: observer hears an engaged wingman`);
  }
  assert.ok(counter.n < 200,
    `shared subset should keep candidate pos reads far below the unshared ~328, got ${counter.n}`);
});

for (const indexed of [true, false]) {
  test(`cloak toggle, observer move and same-simTime chain agree (${indexed ? 'indexed' : 'cold'})`, () => {
    const { state, player, ship } = makeWorld(indexed);
    const observer = ship(9, 1, 2000, 0);
    const wingman = ship(10, 1, 2300, 0); // 300 from observer, 2300 from player
    // Before the wingman is engaged the far observer stays unaware.
    assert.equal(evaluateAdventureSense(state, observer, player, { nowS: 0 }).state, SENSE_STATE.UNAWARE);
    // Wingman engages at the same simTime; the next observer check must hear it
    // (indexed: sense-epoch refill; cold: fresh full scan).
    evaluateAdventureSense(state, wingman, player, { nowS: 0, recentlyDamaged: true });
    assert.equal(evaluateAdventureSense(state, observer, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);

    // Cloak predicate is evaluated per call, never cached with the candidates:
    // 800 WU is inside 900 perception uncloaked, outside the halved ring cloaked.
    resetAdventureSenses(state);
    const cloaked = ship(11, 1, 800, 0);
    assert.equal(evaluateAdventureSense(state, cloaked, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);
    resetAdventureSenses(state);
    player.data.cloakActive = true;
    assert.equal(evaluateAdventureSense(state, cloaked, player, { nowS: 0 }).state, SENSE_STATE.UNAWARE,
      'cloaked player at 800 WU is outside halved perception and its suspicious ring');
    player.data.cloakActive = false;
    assert.equal(evaluateAdventureSense(state, cloaked, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);

    // Observer position predicate is per call: 600 from an engaged wingman is out of
    // earshot, moving to 300 is inside it.
    resetAdventureSenses(state);
    evaluateAdventureSense(state, wingman, player, { nowS: 0, recentlyDamaged: true });
    const mover = ship(12, 1, 2900, 0);
    assert.equal(evaluateAdventureSense(state, mover, player, { nowS: 0 }).state, SENSE_STATE.UNAWARE);
    mover.pos.x = 2600;
    assert.equal(evaluateAdventureSense(state, mover, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);
  });

  test(`removed candidate stops alerting (${indexed ? 'indexed' : 'cold'})`, () => {
    const { state, player, ship } = makeWorld(indexed);
    const wingman = ship(10, 1, 2300, 0);
    const observer = ship(9, 1, 2000, 0);
    evaluateAdventureSense(state, wingman, player, { nowS: 0, recentlyDamaged: true });
    assert.equal(evaluateAdventureSense(state, observer, player, { nowS: 0 }).state, SENSE_STATE.ENGAGED);
    // Removal leaves the entity alive with an engaged record: only the membership
    // snapshot (index version / candidate list) can stop it alerting.
    state.entityList.splice(state.entityList.indexOf(wingman), 1);
    if (indexed) {
      const index = state.entityIndex;
      index.shipLike = index.shipLike.filter((e) => e !== wingman);
      index.version++;
      index._sourceLength = state.entityList.length;
    }
    // Witness sits 300 from the removed wingman's post (a stale subset would alert it)
    // but 600 from the still-engaged observer and 2600 from the player — outside every
    // remaining candidate's earshot and outside perception, so 'unaware' can only come
    // from the wingman truly leaving the candidate source. (At the observer's own post
    // the witness would legitimately hear the observer, in old and new code alike.)
    const fresh = ship(13, 1, 2600, 0);
    assert.equal(evaluateAdventureSense(state, fresh, player, { nowS: 0 }).state, SENSE_STATE.UNAWARE,
      'removed wingman must not alert through a stale shared subset');
    assert.equal(adventureSenseFor(state, observer)?.state, SENSE_STATE.ENGAGED,
      'the earlier observer record is untouched by the removal');
  });

  test(`update pass earshot chain and order unchanged (${indexed ? 'indexed' : 'cold'})`, () => {
    const { state, ship } = makeWorld(indexed);
    ship(9, 1, 850, 0);
    ship(10, 1, 850, 400);
    ship(11, 1, 850, 800);
    const events = [];
    const bus = { emit: (n, p) => events.push([n, p]) };
    state.simTime = 0;
    updateAdventureSenses(state, bus);
    const engaged = events.filter(([n, p]) => n === 'ai:senseTransition' && p.to === 'engaged');
    assert.deepEqual(engaged.map(([, p]) => p.entityId), [9, 10, 11]);
  });
}

test('perception snapshot order is the stable key order in frozen and live modes', () => {
  const contacts = [
    { kind: 'ship', id: 5000 }, { kind: 'ship', id: 4 }, { kind: 'ship', id: 10 },
    { kind: 'ship', id: 2 }, { kind: 'ship', id: 4096 }, { kind: 'ship', id: 1 },
    { kind: 'ship', id: -3 }, { kind: 'ship', id: 'a1' }, { kind: 'ship', id: 12 },
    { kind: 'lock', id: 4 },
  ];
  const keyOf = (c) => `${c.kind}|${stableId(c.id)}`;
  const expected = [...contacts]
    .sort((a, b) => (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0))
    .map((c) => `${c.kind}:${c.id}`);
  const frame = () => ({
    self: { id: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } },
    contacts: contacts.map((c) => ({ ...c, pos: { x: 10, z: 0 }, vel: { x: 0, z: 0 } })),
  });

  const frozen = new PerceptionMemory();
  const snap = frozen.observe(1, frame(), 0);
  assert.deepEqual(snap.contacts.map((c) => `${c.kind}:${c.id}`), expected);
  assert.deepEqual(frozen.snapshot(1, 0).contacts.map((c) => `${c.kind}:${c.id}`), expected,
    'repeated snapshot at the same tick keeps the same order');
  assert.deepEqual(frozen.snapshot(1, 150).contacts.map((c) => `${c.kind}:${c.id}`), expected,
    'aged snapshot (confidence still above floor) keeps the same order');

  const live = new PerceptionMemory({ freezeResults: false });
  assert.deepEqual(live.observe(1, frame(), 0).contacts.map((c) => `${c.kind}:${c.id}`), expected);
  assert.deepEqual(live.observe(1, frame(), 1).contacts.map((c) => `${c.kind}:${c.id}`), expected);
});
