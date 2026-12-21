// R115 (run 20261219T000100Z, reserve packet) — faction_helix ordinary-route repeats.
// Changed sites pinned here:
//   * _tickPacks: grouping Map minted lazily (no masked pack → no alloc/tick) and
//     ONE members.map for the retained receipt + the flagsDropped payload (payload
//     is a copy, so listener mutation cannot rewrite the receipt).
//   * _tickNotices: openForDesk filter + openCount reduce fused into one pass.
//   * _tickWarrants: writCrew.filter().length replaced by an allocation-free count.
// Unchanged screened sites get behavior guards (pass before and after):
//   * _noticeKindFor's three notices.some lookups (dead paper clears, live paper
//     blocks, one pack filing) — notices are hard-capped at maxOpen+keepClosed=14
//     and the call happens only on a desk's notice beat (~130 s).
//   * _tickAudits' assessors.some (cap gate above it means it scans at most 1 row).
//   * helixPackRows roster order via the Map-fixture fallback the companions use.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ensureHelixState, factionHelix, HELIX_WARRANT } from '../src/systems/faction_helix.js';

function makeBus() {
  const events = [];
  return { events, emit(name, payload) { events.push({ name, payload }); } };
}

function makeState() {
  return {
    entities: new Map(), simTime: 0, tick: 0, player: null, playerId: 'player',
    world: { currentSectorId: 'here' },
  };
}

let seq = 0;
function spawn(state, spec) {
  const e = {
    id: spec.id || `e${++seq}`,
    alive: true,
    pos: { x: spec.x || 0, z: spec.z || 0 },
    vel: { x: spec.vx || 0, z: spec.vz || 0 },
    mass: spec.mass || 0,
    radius: spec.radius || 4,
    type: spec.type || 'ship',
    factionId: spec.factionId || null,
    data: spec.data || {},
  };
  if (spec.alive === false) e.alive = false;
  state.entities.set(e.id, e);
  return e;
}

function makeSys(state, bus) {
  const sys = { ...factionHelix };
  sys.init({ state, bus, helpers: {} });
  return sys;
}

function packRig() {
  const state = makeState(); const bus = makeBus();
  const sys = makeSys(state, bus);
  sys._onFlagsDropped = () => {}; // weighing-worksite pattern: receipt is the unit here
  const hx = ensureHelixState(state);
  return { state, bus, sys, hx };
}

// ── _tickPacks ───────────────────────────────────────────────────────────────────

test('r115 packs: one memberIds pass — receipt and payload equal but distinct arrays, roster order', () => {
  const { state, bus, sys, hx } = packRig();
  const slots = [{ dx: 130, dz: 0 }, { dx: 0, dz: 85 }, { dx: 0, dz: -85 }, { dx: -130, dz: 0 }];
  const pack = slots.map((s, i) => spawn(state, {
    id: `p${i}`, x: s.dx, z: s.dz, mass: 55, factionId: 'faction_reach',
    data: { helixFalseFlag: true, helixPack: 'pk1', helixSlot: s, ai: {} },
  }));
  sys._tickPacks(state, hx, [...state.entities.values()], 10);
  assert.equal(hx.droppedPacks.pk1, undefined, 'perfect geometry holds the flag');

  pack[2].pos.x += 300;
  sys._tickPacks(state, hx, [...state.entities.values()], 11);
  const receipt = hx.droppedPacks.pk1;
  assert.ok(receipt, 'receipt retained');
  assert.deepEqual(receipt.memberIds, ['p0', 'p1', 'p2', 'p3'], 'receipt in roster order');
  assert.equal(receipt.breakerId, 'p2');
  assert.equal(receipt.t, 11);

  const ev = bus.events.find((e) => e.name === 'helix:flagsDropped');
  assert.ok(ev, 'flagsDropped emitted');
  assert.deepEqual(ev.payload.memberIds, ['p0', 'p1', 'p2', 'p3'], 'payload carries the same ids');
  assert.notEqual(ev.payload.memberIds, receipt.memberIds,
    'payload is a copy — sharing one array would let a listener rewrite the receipt (mutant: drop .slice())');

  ev.payload.memberIds.push('mutant-listener');
  assert.equal(receipt.memberIds.length, 4, 'listener mutation cannot reach the retained receipt');
  receipt.memberIds.pop();
  assert.equal(ev.payload.memberIds[3], 'p3', 'later receipt mutation cannot shrink the emitted payload');
});

test('r115 packs: an exact tie keeps the first roster member as breaker; passed-array order rules', () => {
  const { state, sys, hx } = packRig();
  // Map insertion m1,m0; the passed entities array is the roster (m0,m1).
  const m1 = spawn(state, {
    id: 'm1', x: 250, z: 0, mass: 55,
    data: { helixFalseFlag: true, helixPack: 'tie', helixSlot: { dx: 50, dz: 0 }, ai: {} },
  });
  const m0 = spawn(state, {
    id: 'm0', x: -250, z: 0, mass: 55,
    data: { helixFalseFlag: true, helixPack: 'tie', helixSlot: { dx: -50, dz: 0 }, ai: {} },
  });
  sys._tickPacks(state, hx, [m0, m1], 5);
  assert.equal(hx.droppedPacks.tie.breakerId, 'm0',
    'strict > keeps the first of equals (mutant: >= picks m1)');
  assert.deepEqual(hx.droppedPacks.tie.memberIds, ['m0', 'm1'],
    'memberIds follow the passed roster, not Map order (mutant: walk the Map)');
});

test('r115 packs: no pack and lone/dead masked hulls stay quiet on the lazy path', () => {
  const { state, bus, sys, hx } = packRig();
  spawn(state, { id: 'plain', x: 0, z: 0 });
  const lone = spawn(state, {
    id: 'lone', x: 900, z: 0,
    data: { helixFalseFlag: true, helixPack: 'solo', helixSlot: { dx: 0, dz: 0 } },
  });
  spawn(state, {
    id: 'duo-live', x: 0, z: 0,
    data: { helixFalseFlag: true, helixPack: 'duo', helixSlot: { dx: 0, dz: 0 } },
  });
  spawn(state, {
    id: 'duo-dead', x: 900, z: 0, alive: false,
    data: { helixFalseFlag: true, helixPack: 'duo', helixSlot: { dx: 10, dz: 0 } },
  });
  for (let i = 0; i < 3; i++) sys._tickPacks(state, hx, [...state.entities.values()], 20 + i);
  assert.deepEqual(Object.keys(hx.droppedPacks), [], 'no pack of two live masked hulls ever drops');
  assert.equal(bus.events.filter((e) => e.name === 'helix:flagsDropped').length, 0);
  assert.equal(lone.data.helixFalseFlag, true, 'lone masked hull keeps its flag');
  assert.equal(lone.factionId, null);
});

// ── _tickNotices fused counts ────────────────────────────────────────────────────

function noticeRig(notices, extraDesks = {}) {
  const state = makeState(); const bus = makeBus();
  const sys = makeSys(state, bus);
  const hx = ensureHelixState(state);
  const rec = { key: 'deskA', sectorId: 'here', nextNoticeAt: 0, clerkId: 'clerk_ila_voss' };
  hx.desks = { deskA: rec, ...extraDesks };
  hx.notices = notices;
  const calls = { kindFor: 0, posts: [] };
  sys._liveDesks = () => [{ rec, ent: { id: 'deskEnt', pos: { x: 0, z: 0 } } }];
  sys._noticeKindFor = () => { calls.kindFor++; return { kind: 'manifest' }; };
  sys._postNotice = (s, h, r, kind) => { calls.posts.push(kind); return { id: 'ntc:new' }; };
  sys._deskEnt = () => null; // out-of-sector bodies: resolve pauses, never lapses
  return { state, sys, hx, rec, calls };
}

const openNotice = (id, deskKey) => ({
  id, kind: 'manifest', deskKey, state: 'open', pos: { x: 0, z: 0 }, expiresAt: 99999,
});

test('r115 notices: filings parked in another sector do not hold this sector slots', () => {
  const far = Object.fromEntries(['far1', 'far2', 'far3', 'far4'].map((k) => [k,
    { key: k, sectorId: 'elsewhere', nextNoticeAt: 0, clerkId: 'clerk_ila_voss' }]));
  const notices = ['far1', 'far2', 'far3', 'far4'].map((k, i) => openNotice(`ntc:${i}`, k));
  const { state, sys, hx, calls } = noticeRig(notices, far);
  sys._tickNotices(state, hx, [], 100, 1 / 60);
  assert.equal(calls.kindFor, 1, 'decision reached despite 4 open far-sector filings');
  assert.deepEqual(calls.posts, ['manifest']);
  // mutant trace: counting every open row toward maxOpen (4) blocks the post above.
});

test('r115 notices: a same-desk open filing blocks; closed rows never count', () => {
  const blocked = noticeRig([openNotice('ntc:0', 'deskA')]);
  blocked.sys._tickNotices(blocked.state, blocked.hx, [], 100, 1 / 60);
  assert.equal(blocked.calls.kindFor, 0, 'maxPerDesk=1 reached for this desk');
  assert.deepEqual(blocked.calls.posts, []);
  // mutant trace: ignoring deskKey in the fused pass posts a second filing here.

  const closed = noticeRig([
    { ...openNotice('ntc:1', 'deskA'), state: 'verified' },
    { ...openNotice('ntc:2', 'deskA'), state: 'lapsed' },
  ]);
  closed.sys._tickNotices(closed.state, closed.hx, [], 100, 1 / 60);
  assert.equal(closed.calls.kindFor, 1, 'closed rows are neither desk nor sector filings');
  assert.deepEqual(closed.calls.posts, ['manifest']);
});

// ── _tickWarrants allocation-free live count ─────────────────────────────────────

function warrantRig(matching, foreign) {
  const state = makeState(); const bus = makeBus();
  const sys = makeSys(state, bus);
  const hx = ensureHelixState(state);
  spawn(state, { id: 'player', x: 0, z: 0 });
  const crew = [];
  for (let i = 0; i < matching; i++) {
    spawn(state, { id: `cut-m${i}`, x: 500, z: 0, data: { helixWritId: 'war:1' } });
    crew.push({ entityId: `cut-m${i}`, gen: null, warrantId: 'war:1' });
  }
  for (let i = 0; i < foreign; i++) {
    spawn(state, { id: `cut-f${i}`, x: 600, z: 0, data: { helixWritId: 'war:other' } });
    crew.push({ entityId: `cut-f${i}`, gen: null, warrantId: 'war:other' });
  }
  hx.writCrew = crew;
  hx.variance = 0; // want = writMax
  hx.warrants = [{
    id: 'war:1', cause: 'desk_wrecked', state: 'open',
    heat: HELIX_WARRANT.serveHeat + 10, expiresAt: 99999, nextWritAt: 0, seized: 0,
  }];
  const calls = { spawns: 0 };
  sys._spawnWrit = () => { calls.spawns++; return null; };
  sys._steerTo = () => {};
  return { state, sys, hx, calls };
}

test('r115 warrants: spawn only below the per-warrant want; foreign crew never counts', () => {
  const under = warrantRig(1, 2);
  under.sys._tickWarrants(under.state, under.hx, [...under.state.entities.values()], 100, 1 / 60);
  assert.equal(under.calls.spawns, 1, 'one live cutter for war:1, want is writMax');
  // mutant trace: counting all writCrew rows (3) reaches want and spawns nothing.

  const full = warrantRig(HELIX_WARRANT.writMax, 1);
  full.sys._tickWarrants(full.state, full.hx, [...full.state.entities.values()], 100, 1 / 60);
  assert.equal(full.calls.spawns, 0, 'crew already at want — no spawn');
  // mutant trace: live <= want spawns at exactly want and fails here.
});

// ── Unchanged lookups: behavior guards ───────────────────────────────────────────

function kindRig() {
  const state = makeState(); const bus = makeBus();
  const sys = makeSys(state, bus);
  const hx = ensureHelixState(state);
  return { state, sys, hx, desk: { pos: { x: 0, z: 0 } } };
}

test('r115 guard _noticeKindFor: dead salvage paper clears and reposts; live paper blocks', () => {
  const dead = kindRig();
  const wreck = spawn(dead.state, {
    id: 'w1', x: 100, z: 0, type: 'wreck', data: { helixNoticeId: 'ntc:gone' },
  });
  const pickDead = dead.sys._noticeKindFor(
    dead.state, dead.hx, [...dead.state.entities.values()], dead.desk);
  assert.equal(pickDead.kind, 'salvage');
  assert.equal(pickDead.wreck, wreck);
  assert.equal(wreck.data.helixNoticeId, null, 'dead stamp cleared in the scan (L1204 some)');

  const live = kindRig();
  live.hx.notices = [{ ...openNotice('ntc:live', 'deskA'), kind: 'salvage' }];
  const held = spawn(live.state, {
    id: 'w2', x: 100, z: 0, type: 'wreck', data: { helixNoticeId: 'ntc:live' },
  });
  const pickLive = live.sys._noticeKindFor(
    live.state, live.hx, [...live.state.entities.values()], live.desk);
  assert.equal(pickLive.kind, 'manifest', 'live filing still holds the hulk');
  assert.equal(held.data.helixNoticeId, 'ntc:live', 'live stamp untouched');
});

test('r115 guard _noticeKindFor: one pack filing; lone masked hull is no filing', () => {
  const masked = (r, id, x, alive = true) => spawn(r.state, {
    id, x, z: 0, alive,
    data: { helixFalseFlag: true, helixPack: 'pk9', helixSlot: { dx: 0, dz: 0 } },
  });
  const open = kindRig();
  masked(open, 'a', -50); masked(open, 'b', 50);
  assert.deepEqual(
    open.sys._noticeKindFor(open.state, open.hx, [...open.state.entities.values()], open.desk),
    { kind: 'pack', packId: 'pk9' });

  const filed = kindRig();
  masked(filed, 'a', -50); masked(filed, 'b', 50);
  filed.hx.notices = [{ ...openNotice('ntc:p', 'deskA'), kind: 'pack', packId: 'pk9' }];
  assert.equal(
    filed.sys._noticeKindFor(filed.state, filed.hx, [...filed.state.entities.values()], filed.desk).kind,
    'manifest', 'open pack filing at L1182 some blocks a duplicate post');

  const lone = kindRig();
  masked(lone, 'a', -50); masked(lone, 'b', 50, false);
  assert.equal(
    lone.sys._noticeKindFor(lone.state, lone.hx, [...lone.state.entities.values()], lone.desk).kind,
    'manifest', 'one live masked hull is no formation');
});

test('r115 guard _tickAudits: a live assessor for the desk blocks a second spawn', () => {
  const rig = (rowDesk) => {
    const state = makeState(); const bus = makeBus();
    const sys = makeSys(state, bus);
    const hx = ensureHelixState(state);
    spawn(state, { id: 'player', x: 0, z: 0 });
    spawn(state, { id: 'a1', x: 500, z: 0, data: { helixAssessor: 'aud:1' } });
    hx.assessors = [{
      entityId: 'a1', auditId: 'aud:1', deskKey: rowDesk, gen: null,
      spawnedAt: 0, holdT: 0, beganRead: false,
    }];
    const rec = { key: 'deskA', nextAuditAt: 0 };
    const calls = { spawns: 0 };
    sys._liveDesks = () => [{ rec, ent: { id: 'deskEnt', pos: { x: 0, z: 0 } } }];
    sys._spawnAssessor = () => { calls.spawns++; };
    sys._steerTo = () => {};
    return { state, sys, hx, rec, calls };
  };

  const same = rig('deskA');
  same.sys._tickAudits(same.state, same.hx, [...same.state.entities.values()], 100, 1 / 60);
  assert.equal(same.calls.spawns, 0, 'desk already has a live assessor (L1711 some)');
  // mutant trace: dropping the some spawns a second assessor for deskA here.
  assert.equal(same.hx.assessors.length, 1, 'live assessor row untouched');
  assert.ok(same.rec.nextAuditAt > 100, 'audit clock still advances on the blocked beat');

  const other = rig('deskB');
  other.sys._tickAudits(other.state, other.hx, [...other.state.entities.values()], 100, 1 / 60);
  assert.equal(other.calls.spawns, 1, 'assessor for another desk does not block deskA');
});