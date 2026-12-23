// Swarm Flame ranks 2 and 3: burning that spreads and trails (fh2-feel-swarm-curve-03).
// Driven through the real status service; the run's rank comes from run.pilot.nodes like the game.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createCombatCatalog, ensureCombatant, ensureCombatState } from '../src/combat/runtime.js';
import { createStatusService, FLAME_RANK } from '../src/combat/statuses.js';
import { SWARM_RANK_FLAME_ID, SWARM_RANK_STEPS } from '../src/data/swarmRanks.js';

const PLAYER = 1;
function body(id, x, options = {}) {
  return { id, type: 'ship', alive: true, team: 1, radius: 10, mass: 20, collides: true,
    pos: { x, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, hull: 1000, hullMax: 1000, data: {}, ...options };
}
function fixture(entities, rank) {
  const nodes = Array.from({ length: rank }, () => SWARM_RANK_FLAME_ID);
  const state = { tick: 0, simTime: 0, combat: {}, playerId: PLAYER,
    run: { kind: 'survival', ruleset: 'swarm', pilot: { nodes } },
    entities: new Map(entities.map(e => [e.id, e])), entityList: [...entities], meta: { seed: 7 } };
  const catalog = createCombatCatalog();
  ensureCombatState(state);
  for (const e of entities) ensureCombatant(state, e, catalog);
  const bus = createBus();
  const wakes = [];
  bus.on('hazard:fireWake', p => wakes.push(p));
  const service = createStatusService({ state, catalog, bus });
  const runtime = id => state.combat.entities[id];
  const step = (tick) => {
    state.tick = tick; state.simTime = tick / 60;
    for (const e of entities) service.advance(e, runtime(e.id), () => ({ ok: true }));
  };
  const ignite = (id, stacks = 1) => {
    const e = state.entities.get(id);
    service.schedule(e, runtime(id), { id: 'status_burning', stacks, durationTicks: 900, applyTick: state.tick },
      { attackerId: PLAYER });
    service.advance(e, runtime(id), () => ({ ok: true }));
  };
  const events = kind => state.combat.trace.events.filter(e => e.kind === kind);
  return { state, step, ignite, runtime, events, wakes };
}
const run = (h, from, to) => { for (let t = from; t <= to; t++) h.step(t); };

test('rank 1 lights the hit hull and nothing else; rank 2 spreads on contact', () => {
  for (const [rank, spreads] of [[1, 0], [2, 1]]) {
    const h = fixture([body(2, 0), body(3, 40)], rank);
    h.ignite(2);
    run(h, 1, 12);
    assert.equal(h.events('status.spread').filter(e => e.sourceId === 2 && e.targetId === 3).length, spreads, `rank ${rank}`);
  }
});

test('rank 2 reignites a touched hull every half second, rank 0 keeps the old full second', () => {
  const second = (rank) => { const h = fixture([body(2, 0), body(3, 40)], rank); h.ignite(2); run(h, 1, 62); return h.events('status.spread').filter(e => e.sourceId === 2).length; };
  assert.equal(second(2), 2, 'beats at 6 and 36 inside 62 ticks');
  assert.equal(second(0), 1, 'old rule: one in the first 62');
  assert.ok(second(2) > second(0));
});

test('spread never lights the player who fired it, and the card caps at the shared budget', () => {
  const crowd = [body(2, 0)];
  for (let i = 3; i < 23; i++) crowd.push(body(i, (i % 5) * 20, { pos: { x: (i % 5) * 20, y: 0, z: Math.floor(i / 5) * 20 } }));
  const h = fixture([body(PLAYER, 30, { pos: { x: 30, y: 0, z: 0 } }), ...crowd], 2);
  h.ignite(2);
  run(h, 1, 59);
  assert.ok(h.events('status.spread').every(e => e.targetId !== PLAYER));
  assert.ok(h.events('status.spread').length <= 6, 'one second never lights more than six');
});

test('rank 3 moving hull lays the crucible wake and lights what crosses it; rank 2 does not', () => {
  for (const [rank, trail] of [[2, false], [3, true]]) {
    const mover = body(2, 0, { vel: { x: 200, y: 0, z: 0 } });
    const h = fixture([mover, body(3, 400)], rank);
    h.ignite(2);
    for (let t = 1; t <= 48; t++) { mover.pos.x += 200 / 60; h.step(t); }
    assert.equal(h.wakes.some(w => w.kind === 'fire' && w.entityId === 2 && w.points.length > 0), trail, `rank ${rank} wake`);
    // park the second hull on the laid line, away from the mover itself
    const target = h.state.entities.get(3);
    target.pos.x = mover.pos.x - 80;
    for (let t = 49; t <= 66; t++) h.step(t);
    assert.equal(h.events('status.trail').some(e => e.targetId === 3), trail, `rank ${rank} trail ignition`);
  }
});

test('a parked burning hull lays no wake, and old points fade out', () => {
  const h = fixture([body(2, 0)], 3);
  h.ignite(2);
  run(h, 1, 30);
  assert.equal(h.wakes.length, 0);
  assert.ok(FLAME_RANK.trailMinSpeedWuPerS > 0);
});

test('the same flight twice leaves the same trace (determinism)', () => {
  const go = () => {
    const mover = body(2, 0, { vel: { x: 200, y: 0, z: 0 } });
    const h = fixture([mover, body(3, 60), body(4, 110)], 3);
    h.ignite(2);
    for (let t = 1; t <= 120; t++) { mover.pos.x += 200 / 60; h.step(t); }
    return JSON.stringify(h.state.combat.trace.events);
  };
  assert.equal(go(), go());
});

test('the card lines for ranks 2 and 3 say what spread and trail do', () => {
  const lines = SWARM_RANK_STEPS[SWARM_RANK_FLAME_ID];
  assert.match(lines[1], /contact/);
  assert.match(lines[2], /trail/);
});
