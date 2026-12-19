// X03 — target acquisition and fire clearance: gathering separated from scoring, one gather per
// decision reused inside that decision only, never across decisions or visibility policies.
// Counts are measured on the real producers: entityListWalkCount() deltas for targetSelect
// (a minimal unindexed state answers each collectSelectable with one full walk) and a counting
// iterable for fireDiscipline. Before X03: a Shift-Tab step-off gathered the roster twice per
// decision and assessOpticAttack stamped the flat optic corpus twice on a lane where both the
// splinter-return ruling and the bank planner consumed it (3 roster enumerations). After: 1
// gather / 2 enumerations, with identical selected ids and shot authorizations.
import test from 'node:test';
import assert from 'node:assert/strict';

import { selectTargets } from '../src/combat/attackTargeting.js';
import { selectNext, tickSelection, SELECT_CYCLE_WINDOW_S } from '../src/combat/targetSelect.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import {
  assessFriendlyFireLane,
  assessOpticAttack,
  assessOpticSplinterReturn,
  planOpticBankShot,
} from '../src/ai/fireDiscipline.js';

// ---- targetSelect world (minimal unindexed state, as in target-select.test.mjs) ----
function ship(id, x, z, extra = {}) {
  return { id, type: 'ship', team: 1, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass: 500,
    data: { ai: { archetype: 'pirate' }, combat: {} }, ...extra };
}
function rock(id, x, z, mass = 12) {
  return { id, type: 'asteroid', team: null, alive: true, pos: { x, z }, vel: { x: 0, z: 0 }, radius: 12, mass, collides: true, data: {} };
}
function world(contacts) {
  const player = { id: 1, type: 'ship', team: 0, alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, radius: 8, mass: 16, data: {} };
  const entityList = [player, ...contacts];
  return {
    mode: 'flight', simTime: 10, tick: 600, playerId: 1,
    player: { targetId: null },
    entities: new Map(entityList.map((e) => [e.id, e])), entityList,
    input: { selectEdges: [], aimWorld: { x: 0, z: 0 } },
  };
}
function step(state, edges = []) {
  state.input.selectEdges = edges;
  state.tick += 1; state.simTime += 1 / 60;
  tickSelection(state);
  state.input.selectEdges = [];
}

test('Shift-Tab step-off: one roster gather per decision (was two), same stepped id', () => {
  // Old route simulated with the public reads: fresh pick, then step-off re-gathered.
  const old = world([rock(20, 60, 0), rock(21, 90, 0)]);
  const beforeOld = entityListWalkCount();
  const fresh = selectNext(old, 'object', { x: 0, z: 0 }, null);
  const steppedOld = selectNext(old, 'object', { x: 0, z: 0 }, fresh.cycle);
  assert.equal(fresh.id, 20);
  assert.equal(steppedOld.id, 21, 'step-off walks past the current body');
  assert.equal(entityListWalkCount() - beforeOld, 2, 'before: two gathers for one decision');

  // Live route through tickSelection: lock 20, let the cycle expire, press Shift-Tab again —
  // the fresh pick is the body already locked, so the edge steps off it.
  const s = world([rock(20, 60, 0), rock(21, 90, 0)]);
  step(s, [{ kind: 'shiftTab', x: 0, z: 0 }]);
  assert.equal(s.player.targetId, 20);
  s.simTime += SELECT_CYCLE_WINDOW_S + 0.5;
  const beforeNew = entityListWalkCount();
  step(s, [{ kind: 'shiftTab', x: 0, z: 0 }]);
  assert.equal(s.player.targetId, 21, 'after: same stepped id as the two-gather route');
  assert.equal(entityListWalkCount() - beforeNew, 1, 'after: one gather for the whole decision');
});

test('tied targets keep the stable tie-break (distance, then id) on every gather', () => {
  const s = world([ship(11, 150, 30), ship(10, 150, 30)]);
  assert.equal(selectNext(s, 'hostile', { x: 150, z: 30 }, null).id, 10, 'equal cost breaks by id');
  step(s, [{ kind: 'tab', x: 150, z: 30 }]);
  assert.equal(s.player.targetId, 10, 'Tab takes the lower id of the tie');
  step(s, [{ kind: 'tab', x: 150, z: 30 }]);
  assert.equal(s.player.targetId, 11, 'the walk continues in that same order');
});

test('a dead target is dropped by the next decision; a revived target is seen again', () => {
  const dead = ship(40, 50, 0, { alive: false });
  const s = world([dead, ship(41, 100, 0)]);
  assert.equal(selectNext(s, 'hostile', { x: 50, z: 0 }, null).id, 41, 'the dead hull never wins a fresh gather');
  dead.alive = true; // revived between decisions: no cached candidate set may hide it
  assert.equal(selectNext(s, 'hostile', { x: 50, z: 0 }, null).id, 40, 'the revived hull is picked at once');

  const t = world([ship(10, 100, 0), ship(11, 200, 0), ship(12, 300, 0)]);
  step(t, [{ kind: 'tab', x: 100, z: 0 }]);
  assert.equal(t.player.targetId, 10);
  t.entities.get(10).alive = false; // dies between decisions
  step(t);
  assert.equal(t.player.targetId, 11, 'kill hand-off gathers fresh and skips the dead id');

  const anchor = rock(50, 60, 0, 99999); // anchor-sized: not a selectable object
  const o = world([anchor, rock(51, 90, 0)]);
  assert.equal(selectNext(o, 'object', { x: 0, z: 0 }, null).id, 51);
  anchor.mass = 12; // becomes throwable between decisions
  assert.equal(selectNext(o, 'object', { x: 0, z: 0 }, null).id, 50, 'newly valid body joins the next gather');
});

// ---- attackTargeting: pure per-call scoring, no memory between calls ----
test('selectTargets: tied order stable, invalid/visited filtered fresh each call', () => {
  const candidates = [
    { id: 'c', score: 1, pos: { x: 4, z: 0 } },
    { id: 'a', score: 2, pos: { x: 8, z: 0 } },
    { id: 'b', score: 2, pos: { x: 3, z: 0 } },
    { id: 'd', score: 2, pos: { x: 3, z: 0 } },
  ];
  const picked = selectTargets(candidates, { count: 3, sourcePos: { x: 0, z: 0 } });
  assert.deepEqual(picked.map((row) => row.id), ['b', 'd', 'a'], 'score, then distance, then id');

  const flip = { id: 'x', score: 5, pos: { x: 0, z: 0 }, valid: false };
  const other = { id: 'y', score: 1, pos: { x: 9, z: 9 } };
  assert.deepEqual(selectTargets([flip, other], { count: 2 }).map((r) => r.id), ['y']);
  flip.valid = true; // becomes valid again: the next call must see it (no cached verdict)
  assert.deepEqual(selectTargets([flip, other], { count: 2 }).map((r) => r.id), ['x', 'y']);
  assert.deepEqual(
    selectTargets([flip, other], { count: 2, visited: new Set(['x']) }).map((r) => r.id),
    ['y'], 'visited filtering is per call, from the caller-supplied set');
});

// ---- fireDiscipline: allied obstruction + tie-break, fresh each decision ----
function laneShip(id, x, z, team = 1, radius = 8) {
  return { id, type: 'ship', alive: true, team, radius, pos: { x, z }, vel: { x: 0, z: 0 } };
}

test('friendly lane: nearer ally blocks, ally past the target does not, equal-distance tie is stable', () => {
  const shooter = laneShip(1, 0, 0);
  const target = laneShip(2, 100, 0, 0);
  const ally = laneShip(3, 50, 0);
  const blocked = assessFriendlyFireLane({ shooter, target, aimAngle: 0, entities: [shooter, target, ally] });
  assert.deepEqual([blocked.clear, blocked.blockerId], [false, 3]);

  ally.pos.x = 150; // occluder moves beyond the target between decisions
  const past = assessFriendlyFireLane({ shooter, target, aimAngle: 0, entities: [shooter, target, ally] });
  assert.equal(past.clear, true, 'a fresh read sees the moved ally; no stale denial');

  const a5 = laneShip(5, 50, 0);
  const a3 = laneShip(3, 50, 0);
  for (const order of [[a5, a3], [a3, a5]]) {
    const tied = assessFriendlyFireLane({ shooter, target, aimAngle: 0, entities: [shooter, target, ...order] });
    assert.equal(tied.blockerId, 3, 'equal along-distance keeps the smaller stable id');
  }
});

// ---- fireDiscipline: optic clearance, nearer occluder, one corpus per decision ----
const ENERGY = [{ defId: 'wpn_pulse_laser_s', projSpeed: 320 }];
function opticShip(id, team, x, z) {
  return { id, type: 'ship', alive: true, team, radius: 12, collides: true, pos: { x, z }, vel: { x: 0, z: 0 } };
}
function opticBody(id, x, z, radius, material) {
  return { id, type: 'asteroid', alive: true, radius, collides: true, pos: { x, z }, vel: { x: 0, z: 0 },
    data: { opticMaterial: material } };
}
function countingEntities(list) {
  const box = { calls: 0, values() { box.calls += 1; return list[Symbol.iterator](); } };
  return box;
}

test('optic lane: prism first refuses, a nearer stone makes the same shot safe, moving it restores the refusal', () => {
  const shooter = opticShip(10, 1, 0, 0);
  const target = opticShip(20, 0, 400, 0);
  const diamond = opticBody(902, 100, 0, 13, 'diamond');
  const base = { shooter, target, aimAngle: 0, weapons: ENERGY };

  const refused = assessOpticAttack({ ...base, entities: [shooter, target, diamond] });
  assert.equal(refused.lane.clear, false, 'the ring returns through the shooter');
  assert.equal(refused.lane.blockerId, 902);
  assert.equal(refused.bank, null);

  const stone = opticBody(903, 50, 0, 34, 'stone'); // nearer occluder, first on the lane
  const sheltered = assessOpticAttack({ ...base, entities: [shooter, target, diamond, stone] });
  assert.equal(sheltered.lane.clear, true, 'the bolt dies in the stone before it can prism');

  stone.pos.z = 500; // occluder moves off the lane between decisions
  const exposed = assessOpticAttack({ ...base, entities: [shooter, target, diamond, stone] });
  assert.deepEqual([exposed.lane.clear, exposed.lane.blockerId], [false, 902], 'fresh read: refusal returns');

  stone.pos.z = 0;
  assert.equal(assessOpticAttack({ ...base, entities: [shooter, target, diamond, stone] }).lane.clear, true);
});

test('assessOpticAttack enumerates the roster twice when both rulings consume the corpus (was three)', () => {
  // Shooter sits 90 WU from the diamond on the 202.5-degree bearing (between splinter headings),
  // so the prism cascade is safe and the return ruling clears. A wide stone leans over the lane:
  // its entry distance beats the diamond's while its center sits past it, so the entry-ordered
  // bank planner also runs. Both rulings replay over the same flat corpus.
  const diamond = opticBody(901, 200, 0, 13, 'diamond');
  const bearing = Math.PI + Math.PI / 8;
  const shooter = opticShip(10, 1, 200 + Math.cos(bearing) * 90, Math.sin(bearing) * 90);
  const aim = Math.PI / 8;
  const target = opticShip(20, 0, 200 + Math.cos(aim) * 300, Math.sin(aim) * 300);
  const dirX = Math.cos(aim), dirZ = Math.sin(aim);
  const stone = opticBody(904,
    shooter.pos.x + 150 * dirX - 20 * dirZ,
    shooter.pos.z + 150 * dirZ + 20 * dirX, 80, 'stone');
  const list = [shooter, target, diamond, stone];
  const call = { shooter, target, aimAngle: aim, weapons: ENERGY };

  const combined = assessOpticAttack({ ...call, entities: list });
  assert.equal(combined.lane.clear, true);
  assert.equal(combined.bank, null, 'the stone shadows the only prism corridor');

  // Parity with the separate old-style rulings on the same inputs.
  const laneOnly = assessOpticSplinterReturn({ ...call, entities: list });
  assert.deepEqual(
    { clear: combined.lane.clear, blockerId: combined.lane.blockerId },
    { clear: laneOnly.clear, blockerId: laneOnly.blockerId });
  assert.deepEqual(combined.bank, planOpticBankShot({ ...call, entities: list }));

  const counted = countingEntities(list);
  const again = assessOpticAttack({ ...call, entities: counted });
  assert.equal(again.lane.clear, true);
  assert.equal(again.bank, null);
  assert.equal(counted.calls, 2, 'lane scan + one shared corpus; before X03 the corpus was stamped twice');
});
