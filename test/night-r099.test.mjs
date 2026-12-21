// night-r099 — tallyho lookup / roster / alloc screen pins (reserve packet R099).
//
// Verdict for the packet: NO_CHANGE in src/systems/tallyho.js. Every listed
// site already is the once-per-decision first-match scan over a capped array
// (hunts <= 24 rows / 3 open, rivals <= 16 / 2 open, bounties <= 12), every
// slice guards a provable in-loop splice (_closeHunt -> _gcClosed, or a bus
// re-entry into ensureTallyhoState -> capRows), and both entityList walks are
// throttled beats (0.8 s scan; rival sweep only once a rival row exists)
// whose live-walk late-spawn / no-type-test semantics a snapshot lane would
// change. These pins lock the exact behaviour the screen relied on; each one
// names the mutant it kills in a comment.
//
// Rig: the plain fixture from test/tallyho.test.mjs (createTallyho + manual
// state), driven through sys.update / the real bus — no sim boot.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { hash32 } from '../src/core/rng.js';
import { TALLYHO } from '../src/data/tallyho.js';
import { ensureTallyhoState, createTallyho, TALLYHO_BOUNTY } from '../src/systems/tallyho.js';

const IN = { x: TALLYHO.post.x + 60, z: TALLYHO.post.z + 20 }; // inside crowdRadius
const FAR = { x: TALLYHO.post.x + 3000, z: TALLYHO.post.z }; // outside sight + escape

function fixture() {
  const bus = createBus();
  const popups = [];
  bus.on('comms:popup', (p) => popups.push(p));
  const player = {
    id: 7, alive: true, isPlayer: true, type: 'ship', team: 0,
    pos: { x: TALLYHO.post.x, z: TALLYHO.post.z }, vel: { x: 0, z: 0 },
    occupantGeneration: 0, data: { name: 'PLAYER' },
  };
  const state = {
    run: { kind: 'adventure' },
    world: { currentSectorId: TALLYHO.sectorId },
    story: { flags: {} },
    simTime: 100, tick: 0, mode: 'flight',
    playerId: player.id, player,
    entityList: [player],
    entities: new Map([[player.id, player]]),
  };
  const removals = [];
  const helpers = {
    spawnEntity(spec) {
      const e = { id: 900 + state.entityList.length, alive: true, occupantGeneration: 0, vel: { x: 0, z: 0 }, ...spec };
      state.entityList.push(e); state.entities.set(e.id, e); return e;
    },
    removeEntity(id, opts) {
      removals.push({ id, opts });
      const e = state.entities.get(id); if (e) e.alive = false;
    },
    sectorCookProviders: [],
  };
  const sys = createTallyho();
  sys.init({ state, bus, helpers });
  const step = (dt = 0.1) => { state.simTime += dt; state.tick += 1; sys.update(dt, state); };
  const addEnt = (e) => { state.entityList.push(e); state.entities.set(e.id, e); return e; };
  const hostile = (id, pos, data = {}) => addEnt({
    id, alive: true, type: 'ship', team: 1, pos, vel: { x: 0, z: 0 },
    radius: 14, mass: 36, occupantGeneration: 0,
    data: { name: 'Freebooter', ai: { pirate: true, hostile: true }, ...data },
  });
  const gun = (id, pos, data = {}) => addEnt({
    id, alive: true, type: 'ship', team: 2, pos, vel: { x: 0, z: 0 },
    radius: 13, mass: 30, occupantGeneration: 0,
    data: { tallyhoRival: true, holdT: 0, ...data },
  });
  return { bus, state, helpers, sys, popups, removals, step, addEnt, hostile, gun };
}

// A normalize-stable open hunt row: posted 99, expires +75, flees at +16.
const huntRow = (id, quarryId, over = {}) => ({
  id, quarryId, quarryGen: 0, mark: 'Mark', sectorId: null, bountyCr: 340,
  postedAt: 99, expiresAt: 174, fleeAt: 115, settledAt: 0,
  fleeing: false, wary: false, rivalTried: false, bet: 0, state: 'open', ...over,
});
const coldRow = (id, quarryId, mark = 'Stale') => huntRow(id, quarryId, {
  state: 'cold', mark, postedAt: 0, expiresAt: 10, fleeAt: 1,
});
const openQuarries = (state) => ensureTallyhoState(state).hunts
  .filter((h) => h.state === 'open').map((h) => h.quarryId).sort((a, b) => a - b);

test('night-r099 lookup: live tag skips, stale and mismatched tags clear and re-call', () => {
  const f = fixture();
  const b = f.hostile(601, IN, { name: 'Bee', tallyhoHuntId: 'hunt:live' });
  const live = huntRow('hunt:live', 601, { mark: 'Bee' });
  ensureTallyhoState(f.state).hunts.push(live);
  const a = f.hostile(602, IN, { name: 'Ay', tallyhoHuntId: 'hunt:stale' });
  // Tagged with a live call — but somebody else's quarry: mismatch must clear.
  const c = f.hostile(603, IN, { name: 'Cee', tallyhoHuntId: 'hunt:live' });

  f.step(1); // past the 0.8 s scan beat armed at init

  const t = ensureTallyhoState(f.state);
  assert.deepEqual(openQuarries(f.state), [601, 602, 603]);
  assert.equal(b.data.tallyhoHuntId, 'hunt:live', 'live tag keeps its call, no duplicate');
  assert.equal(t.hunts.filter((h) => h.id === 'hunt:live').length, 1);
  assert.notEqual(a.data.tallyhoHuntId, 'hunt:stale', 'stale tag cleared before re-call');
  assert.equal(a.data.tallyhoHuntId, t.hunts.find((h) => h.quarryId === 602).id);
  assert.notEqual(c.data.tallyhoHuntId, 'hunt:live', 'mismatched tag cleared (quarryId is part of the proof)');
  assert.equal(c.data.tallyhoHuntId, t.hunts.find((h) => h.quarryId === 603).id);
  assert.equal(t.huntsRun, 2, 'only the two cleared hulls were newly called');
});

test('night-r099 lookup: rival bound to a closed call retires and deships past the leave line', () => {
  const f = fixture();
  const g = f.gun(701, FAR, { tallyhoRivalId: 'rival:closed' });
  const t = ensureTallyhoState(f.state);
  t.hunts.push(coldRow('hunt:closed1', 999, 'Gone'));
  t.hunts[t.hunts.length - 1].state = 'poached';
  t.rivals.push({
    id: 'rival:closed', huntId: 'hunt:closed1', entityId: 701, gen: 0,
    postedAt: 99, settledAt: 0, state: 'open',
  });

  f.step(0.1);

  const row = ensureTallyhoState(f.state).rivals.find((r) => r.id === 'rival:closed');
  assert.equal(row.state, 'left', 'first-match hunt lookup finds the closed row; no chase');
  assert.equal(g.data.done, true);
  assert.equal(g.alive, false);
  assert.equal(f.removals.filter((r) => r.id === 701).length, 1, 'deshipped once, orphan sweep does not re-remove the dead');
});

test('night-r099 orphan sweep: owned hunter kept, row-less and recycled hunters deshipped once', () => {
  const f = fixture();
  const near = { x: TALLYHO.post.x + 10, z: TALLYHO.post.z };
  const owned = f.gun(711, near, { tallyhoRivalId: 'rival:owned' });
  const ghost = f.gun(712, near, { tallyhoRivalId: 'rival:ghost' });
  const recycled = f.gun(713, near, { tallyhoRivalId: 'rival:rec' });
  recycled.occupantGeneration = 1; // same id, new occupant — row gen 0 must not own it
  const t = ensureTallyhoState(f.state);
  t.rivals.push({ id: 'rival:owned', huntId: 'hunt:missing', entityId: 711, gen: 0, postedAt: 99, settledAt: 0, state: 'open' });
  t.rivals.push({ id: 'rival:rec', huntId: 'hunt:missing2', entityId: 713, gen: 0, postedAt: 99, settledAt: 0, state: 'open' });

  f.step(0.1);

  const after = ensureTallyhoState(f.state);
  assert.equal(owned.alive, true, 'open row owns the hull — sweep keeps it');
  assert.equal(f.removals.some((r) => r.id === 711), false);
  assert.equal(ghost.alive, false, 'tagged hull with no row is the rail litter the sweep exists for');
  assert.equal(ghost.data.done, true);
  assert.equal(ghost.data.tallyhoHuntId, null);
  assert.equal(ghost.data.holdT, 0);
  assert.equal(f.removals.filter((r) => r.id === 712).length, 1);
  assert.equal(after.rivals.find((r) => r.id === 'rival:rec').state, 'gone', 'gen mismatch settles the row first');
  assert.equal(recycled.alive, false, 'then the sweep deships the recycled hull');
  assert.equal(recycled.data.done, true);
  assert.equal(f.removals.filter((r) => r.id === 713).length, 1);
});

test('night-r099 roster: scan winner follows entityList order, not id order, and stops at the cap', () => {
  const run = (firstId, secondId) => {
    const f = fixture();
    const d1 = f.hostile(651, IN, { name: 'Dummy1', tallyhoHuntId: 'hunt:d1' });
    const d2 = f.hostile(652, IN, { name: 'Dummy2', tallyhoHuntId: 'hunt:d2' });
    ensureTallyhoState(f.state).hunts.push(
      huntRow('hunt:d1', 651, { mark: 'Dummy1' }), huntRow('hunt:d2', 652, { mark: 'Dummy2' }));
    const first = f.hostile(firstId, IN, { name: 'First' });
    const second = f.hostile(secondId, IN, { name: 'Second' });
    const far = f.hostile(653, FAR, { name: 'Far' });
    // Out-of-sight hostile sits ahead of both candidates in list order.
    const list = f.state.entityList;
    list.splice(list.indexOf(far), 1);
    list.splice(list.indexOf(first), 0, far);
    f.step(1); // one slot left (2 open of 3)
    return { f, first, second, far };
  };

  const a = run(661, 662);
  assert.deepEqual(openQuarries(a.f.state), [651, 652, 661]);
  assert.equal(a.second.data.tallyhoHuntId, undefined, 'cap reached at first candidate — second never hunted');
  assert.equal(a.far.data.tallyhoHuntId, undefined, 'out-of-sight hostile consumes no slot');

  const b = run(662, 661); // ids swapped, list positions kept
  assert.deepEqual(openQuarries(b.f.state), [651, 652, 662], 'position wins over the smaller id');
  assert.equal(b.second.data.tallyhoHuntId, undefined);
});

test('night-r099 roster: hull spawned by a huntPosted listener joins the same sweep', () => {
  // Pins the live entityList walk: a snapshot lane (queryLane scratch) would
  // miss the late spawn until the next 0.8 s beat — a verdict-timing change.
  const f = fixture();
  f.hostile(671, IN, { name: 'Dummy', tallyhoHuntId: 'hunt:d1' });
  ensureTallyhoState(f.state).hunts.push(huntRow('hunt:d1', 671, { mark: 'Dummy' }));
  f.hostile(672, IN, { name: 'Ay' });
  let late = null;
  f.bus.on('tallyho:huntPosted', () => {
    if (!late) late = f.hostile(673, IN, { name: 'Late' });
  });

  f.step(1);

  assert.ok(late, 'listener spawned during the sweep');
  assert.deepEqual(openQuarries(f.state), [671, 672, 673], 'late spawn called in the same beat, cap 3 respected');
});

test('night-r099 alloc: resolve pass settles every expired call despite closed-row GC splicing the live array', () => {
  // Mutant kill: iterating t.hunts live skips e2 — _closeHunt's _gcClosed
  // splices stale rows ahead of the cursor, shifting e2 out of the walk.
  const f = fixture();
  const q1 = f.hostile(681, IN, { name: 'Q1', tallyhoHuntId: 'hunt:e1' });
  const q2 = f.hostile(682, IN, { name: 'Q2', tallyhoHuntId: 'hunt:e2' });
  const stale = [];
  for (let i = 0; i < 16; i++) stale.push(coldRow(`hunt:stale${i}`, 800 + i, `Stale${i}`));
  const e1 = huntRow('hunt:e1', 681, { postedAt: 0, expiresAt: 75, fleeAt: 16, mark: 'Q1' });
  const e2 = huntRow('hunt:e2', 682, { postedAt: 0, expiresAt: 75, fleeAt: 16, mark: 'Q2' });
  ensureTallyhoState(f.state).hunts.push(...stale, e1, e2);

  f.step(0.1);

  assert.equal(e1.state, 'slipped');
  assert.equal(e2.state, 'slipped', 'second expired call not skipped by the first close GC');
  const after = ensureTallyhoState(f.state);
  assert.equal(after.hunts.length, 14, 'closed rows shrink to the keep count');
  assert.ok(after.hunts.includes(e1) && after.hunts.includes(e2), 'settled rows retained by identity');
  assert.ok(after.hunts.includes(stale[15]) && !after.hunts.includes(stale[0]), 'oldest closed evicted first');
  assert.equal(after.hunts.some((h) => h.state === 'open'), false);
  assert.equal(q1.data.tallyhoHuntId, null);
  assert.equal(q2.data.tallyhoHuntId, null);
});

test('night-r099 alloc: rival posting reaches later calls after a re-entrant kill splices hunts', () => {
  // Mutant kill: live iteration loses h3 when the rivalPosted listener's
  // kill wire closes h2 and _gcClosed splices the array behind the cursor.
  const f = fixture();
  const q1 = f.hostile(691, IN, { name: 'Q1', tallyhoHuntId: 'hunt:r1' });
  const q2 = f.hostile(692, IN, { name: 'Q2', tallyhoHuntId: 'hunt:r2' });
  const q3 = f.hostile(693, IN, { name: 'Q3', tallyhoHuntId: 'hunt:r3' });
  void q1; void q3;
  const stale = [];
  for (let i = 0; i < 15; i++) stale.push(coldRow(`hunt:rs${i}`, 850 + i));
  const aged = (id, quarryId, mark) => huntRow(id, quarryId, {
    postedAt: 70, expiresAt: 145, fleeAt: 86, mark,
  });
  const h1 = aged('hunt:r1', 691, 'Q1');
  const h2 = aged('hunt:r2', 692, 'Q2');
  const h3 = aged('hunt:r3', 693, 'Q3');
  ensureTallyhoState(f.state).hunts.push(...stale, h1, h2, h3);
  let fired = false;
  f.bus.on('tallyho:rivalPosted', () => {
    if (fired) return;
    fired = true;
    f.bus.emit('entity:killed', {
      id: 692, killerId: 7, type: 'ship', pos: { ...q2.pos }, targetHostileToPlayer: true,
    });
  });

  f.step(0.1);

  assert.equal(fired, true);
  assert.equal(h1.rivalTried, true);
  assert.equal(h2.state, 'paid', 're-entrant player kill paid the second call in-ring');
  assert.equal(h2.rivalTried, false, 'closed call fields no gun');
  assert.equal(h3.rivalTried, true, 'third call still reached after the splice');
  const after = ensureTallyhoState(f.state);
  assert.equal(after.rivals.filter((r) => r.state === 'open').length, 2);
  assert.ok(after.rivals.some((r) => r.huntId === 'hunt:r1'));
  assert.ok(after.rivals.some((r) => r.huntId === 'hunt:r3'));
  assert.equal(after.rivals.some((r) => r.huntId === 'hunt:r2'), false);
  assert.equal(f.state.entityList.filter((e) => e.data?.tallyhoRival).length, 2, 'exactly rivalCap guns spawned');
});

test('night-r099 alloc: poach re-entry does not skip the next rival row', () => {
  const f = fixture();
  const q = f.hostile(695, IN, { name: 'Quarry', tallyhoHuntId: 'hunt:p1' });
  const g1 = f.gun(711, { ...q.pos }, { tallyhoRivalId: 'rival:p1', holdT: 6 });
  const g2 = f.gun(712, { x: TALLYHO.post.x + 10, z: TALLYHO.post.z }, { tallyhoRivalId: 'rival:p2' });
  const t = ensureTallyhoState(f.state);
  const h = huntRow('hunt:p1', 695, { postedAt: 70, expiresAt: 145, fleeAt: 86, mark: 'Quarry' });
  t.hunts.push(h);
  t.rivals.push({ id: 'rival:p1', huntId: 'hunt:p1', entityId: 711, gen: 0, postedAt: 80, settledAt: 0, state: 'open' });
  t.rivals.push({ id: 'rival:p2', huntId: 'hunt:missing', entityId: 712, gen: 0, postedAt: 90, settledAt: 0, state: 'open' });

  f.step(0.1);

  const after = ensureTallyhoState(f.state);
  assert.equal(h.state, 'poached');
  assert.equal(after.rivals.find((r) => r.id === 'rival:p1').state, 'done');
  assert.equal(q.alive, false, 'poach routed the kill through the wire');
  assert.equal(g2.data.done, true, 'second row visited in the same tick despite the nested kill wire');
  assert.equal(after.rivals.find((r) => r.id === 'rival:p2').state, 'open', 'near-post gun not deshipped');
  assert.equal(g1.alive, true, 'retiring gun stays owned by its done row');
  assert.equal(after.rivals.length, 2, 'rival cap already met — no extra gun fielded');
});

test('night-r099 alloc: sector lapse closes every open call despite GC splicing', () => {
  // Mutant kill: live iteration leaves h2 open after h1's close GC splices
  // the stale rows ahead of the cursor.
  const f = fixture();
  f.gun(713, IN, { tallyhoRivalId: 'rival:l1' });
  const t = ensureTallyhoState(f.state);
  const stale = [];
  for (let i = 0; i < 15; i++) stale.push(coldRow(`hunt:ls${i}`, 870 + i));
  const h1 = huntRow('hunt:l1', 880, { postedAt: 70, expiresAt: 145, fleeAt: 86 });
  const h2 = huntRow('hunt:l2', 881, { postedAt: 70, expiresAt: 145, fleeAt: 86 });
  t.hunts.push(...stale, h1, h2);
  t.rivals.push({ id: 'rival:l1', huntId: 'hunt:l1', entityId: 713, gen: 0, postedAt: 90, settledAt: 0, state: 'open' });
  f.state.world.currentSectorId = 'sector_elsewhere';

  f.bus.emit('sector:enter', { sectorId: 'sector_elsewhere' });

  assert.equal(h1.state, 'cold');
  assert.equal(h2.state, 'cold', 'no open call survives the hop');
  const after = ensureTallyhoState(f.state);
  assert.equal(after.hunts.some((x) => x.state === 'open'), false);
  assert.equal(after.rivals.find((r) => r.id === 'rival:l1').state, 'left');
  assert.ok(f.removals.some((r) => r.id === 713), 'gun stood down with its call');
});

test('night-r099 capRows + dedupe: first id wins, closed evicted before open, all-open evicts oldest', () => {
  const raw = (id, state, mark) => ({
    id, quarryId: `${id}-q`, state, mark: mark || id,
    postedAt: 0, expiresAt: 10, fleeAt: 1, settledAt: 0, bountyCr: 1, bet: 0,
  });
  const open0 = raw('hunt:a', 'open', 'FirstA');
  const closed1 = raw('hunt:b', 'cold', 'ClosedB');
  const rows = [open0, closed1];
  for (let i = 0; i < 23; i++) rows.push(raw(`hunt:c${i}`, 'cold'));
  rows.push(raw('hunt:a', 'cold', 'DupA'));

  const t = ensureTallyhoState({ tallyho: { sightings: [], hunts: rows, rivals: [], bounties: [], log: [], paid: {} } });
  assert.equal(t.hunts.length, 24);
  assert.ok(t.hunts.includes(open0), 'open head retained');
  assert.equal(t.hunts.includes(closed1), false, 'first closed row evicted before any open row');
  assert.equal(t.hunts.find((h) => h.id === 'hunt:a').mark, 'FirstA', 'duplicate id: first row wins (find first-match)');
  assert.equal(t.hunts.some((h) => h.mark === 'DupA'), false);

  const rows2 = [];
  for (let i = 0; i < 25; i++) rows2.push(raw(`hunt:o${i}`, 'open'));
  const t2 = ensureTallyhoState({ tallyho: { sightings: [], hunts: rows2, rivals: [], bounties: [], log: [], paid: {} } });
  assert.equal(t2.hunts.length, 24);
  assert.equal(t2.hunts.includes(rows2[0]), false, 'all-open overflow evicts the oldest row');
  assert.ok(t2.hunts.includes(rows2[24]));
});

test('night-r099 lookup: open want excludes its mark; escape tie breaks by mark order', () => {
  // Mutant kill: dropping the open-mark exclusion lets Gamma (most escapes)
  // enter the pick; the searched seq makes that mutant land on Beta, not Alpha.
  const f = fixture();
  const t = ensureTallyhoState(f.state);
  t.sightings.push(
    { mark: 'Alpha', seen: 1, escaped: 2, killed: 0, poached: 0, wary: false, lastAt: 0 },
    { mark: 'Beta', seen: 1, escaped: 2, killed: 0, poached: 0, wary: false, lastAt: 0 },
    { mark: 'Gamma', seen: 1, escaped: 5, killed: 0, poached: 0, wary: true, lastAt: 0 });
  const gammaB = {
    id: 'bty:pre', mark: 'Gamma', bountyCr: 999,
    postedAt: 90, expiresAt: 570, settledAt: 0, state: 'open',
  };
  t.bounties.push(gammaB);
  const fr = (salt, s) => (hash32(salt, s) >>> 0) / 4294967296;
  let seq = t.seq;
  while (!(
    fr('bounty-pick', seq) < TALLYHO_BOUNTY.markedShare
    && hash32('bounty-mark', seq) % 2 === 0 // Alpha in the excluded pick
    && hash32('bounty-mark', seq) % 3 === 2 // Beta in the un-excluded mutant pick
  )) seq++;
  t.seq = seq;
  t.nextBountyAt = f.state.simTime; // due this tick

  f.step(0.1);

  const after = ensureTallyhoState(f.state);
  const posted = after.bounties.find((b) => b.id !== 'bty:pre');
  assert.ok(posted, 'a want posted on the due beat');
  assert.equal(posted.mark, 'Alpha', 'Gamma excluded by its open want; Alpha/Beta tie keeps mark order');
  assert.equal(posted.bountyCr, 480, 'base 300 + 2 escapes x 90 at tier x1.0');
  assert.equal(posted.state, 'open');
  assert.equal(gammaB.state, 'open', 'retained rows unchanged');
  assert.equal(gammaB.bountyCr, 999);
  assert.equal(after.bounties.filter((b) => b.state === 'open' && b.mark === 'Gamma').length, 1);
});
