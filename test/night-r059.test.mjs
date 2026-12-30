// R059: the Evidence Clamp staple scan keeps its exact first-touching-in-list
// joint while far bodies stop paying a hypot each. The joint verdicts below
// (list order over nearness/id, ties, late spawns, diagonal and degenerate
// reaches) held before the change; the hypot counts are the excess work the
// change removes — far bodies once cost one Math.hypot per body per tick.
import assert from 'node:assert/strict';
import test from 'node:test';

import { lineHeads } from '../src/systems/lineHeads.js';

function makeClampHarness() {
  const entities = new Map();
  const list = [];
  const add = (e) => { entities.set(e.id, e); list.push(e); return e; };
  add({
    id: 1, type: 'ship', alive: true,
    pos: { x: -100, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 12, mass: 40,
    data: { lineHeadId: 'head_evidence_clamp' },
  });
  const held = add({
    id: 42, type: 'asteroid', alive: true,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, radius: 10, mass: 5, data: {},
  });
  const state = {
    playerId: 1, entities, entityList: list, player: { tether: { active: true, targetId: 42 } },
    rng: () => 0.5, simTime: 0, tick: 0, mode: 'flight',
    world: { currentSectorId: 'sector_test' },
  };
  const sys = Object.create(lineHeads);
  sys.init({
    state,
    bus: { on: () => () => {}, emit: () => {} },
    helpers: { spawnEntity: (spec) => add({ id: 9000 + list.length, alive: true, ...spec }) },
  });
  return { sys, state, held, add, list, entities };
}

function body(id, x, z, over = {}) {
  return {
    id, type: 'asteroid', alive: true,
    pos: { x, y: 0, z }, vel: { x: 0, y: 0, z: 0 }, radius: 5, mass: 10, data: {},
    ...over,
  };
}

// Count Math.hypot calls (what dist() spends per far body) across one update.
function updateCountingHypots(sys, state) {
  const orig = Math.hypot;
  let calls = 0;
  Math.hypot = (...args) => { calls++; return orig(...args); };
  try {
    sys.update(1 / 60, state);
  } finally {
    Math.hypot = orig;
  }
  return calls;
}

test('R059: staple joint is first touching in list order — shuffled roster, ties, late spawn', () => {
  const { sys, state, held, add, list, entities } = makeClampHarness();
  // Excluded and invisible rows ahead of every real candidate.
  add(body(300, 5, 0, { type: 'projectile' }));
  add(body(301, 5, 0, { alive: false }));
  const noPos = body(302, 0, 0);
  delete noPos.pos;
  add(noPos);
  // Far field: sixty bodies the scan must pass without a hypot each.
  for (let i = 0; i < 60; i++) {
    add(body(400 + i, 1000 + i * 37, (i % 2 ? -1 : 1) * (500 + i * 13)));
  }
  // Diagonal borderline: inside the axis reach, outside the touch reach
  // (dist ~16.97 > 10 + 5 + 0.5) — only the exact dist() test may reject it.
  add(body(303, 12, 12));
  // First touching body in list order: dist 15, high id. It beats the nearer
  // lower-id body behind it and wins the dist-15 tie against the one after.
  add(body(901, 0, -15));
  add(body(7, 14, 0));
  add(body(900, -15, 0));

  const calls = updateCountingHypots(sys, state);
  assert.equal(held.data.stapleJointId, 901, 'first touching in list order is the joint');
  assert.equal(held.data.stapledTo, undefined, 'channel still running under the 2 s default');
  assert.ok(calls <= 2, `far bodies skip the hypot (got ${calls}, was 62)`);

  // Late spawn at the tail of the roster is covered by the scan but does not
  // displace the earlier touching joint.
  const late = body(2, 0, 14);
  list.push(late);
  entities.set(2, late);
  sys.update(1 / 60, state);
  assert.equal(held.data.stapleJointId, 901, 'late spawn joins the scan in list order');
});

test('R059: no touch anywhere — zero hypots on far bodies, late touching spawn becomes the joint', () => {
  const { sys, state, held, add, list, entities } = makeClampHarness();
  for (let i = 0; i < 40; i++) {
    add(body(500 + i, 2000 + i * 41, (i % 2 ? 1 : -1) * (700 + i * 17)));
  }
  const calls = updateCountingHypots(sys, state);
  assert.equal(held.data.stapleJointId, undefined, 'nothing touches, so no joint');
  assert.equal(held.data.stapleT, 0);
  assert.ok(calls <= 1, `no far body pays a hypot (got ${calls}, was 40)`);

  const late = body(77, 13, 0);
  list.push(late);
  entities.set(77, late);
  sys.update(1 / 60, state);
  assert.equal(held.data.stapleJointId, 77, 'the late spawn is seen the tick it lands');
});

test('R059: degenerate reach keeps the old verdict — an undefined radius still wins by dist()', () => {
  const { sys, state, held, add } = makeClampHarness();
  add(body(400, 2000, 0));
  const weird = body(555, 5000, 0);
  delete weird.radius;
  add(weird);
  add(body(556, 10, 0));
  sys.update(1 / 60, state);
  // reach is NaN, dist() > NaN is false, so this body was the joint before
  // the axis pre-reject existed and must remain so.
  assert.equal(held.data.stapleJointId, 555);
});

test('R059: a NaN-component body ahead in list order stays the joint — both orientations', () => {
  // dist() over a NaN component is NaN, and NaN > reach is false, so such a
  // body was the joint before the axis pre-reject existed. A far finite axis
  // must not pre-reject it ahead of the later finite candidate, on either
  // axis: only a both-finite body may be axis-rejected.
  for (const [nanId, x, z, bx, bz] of [[600, 100, NaN, 14, 0], [601, NaN, 100, 0, 14]]) {
    const { sys, state, held, add } = makeClampHarness();
    add(body(nanId, x, z));
    add(body(602, bx, bz));
    sys.update(1 / 60, state);
    assert.equal(held.data.stapleJointId, nanId,
      `NaN-component body ${nanId} at (${x}, ${z}) remains the joint`);
  }
});
