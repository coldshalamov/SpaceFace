// Nothing that happened may be lost or moved: waiting events across a floating-origin
// shift, a death whose E_DIED does not fit, a turned lob's pool, shots outliving the
// last body row, and more zone areas than usual.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore, BATTLE_CAPS } from '../../src/core/battle/battleCore.js';
import { createLightTable } from '../../src/core/battle/lightTable.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { load } from './host.mjs';
import { WASM, room } from './sim.mjs';
import { DT } from './broodNew.mjs';

await preloadBattleCore();

test('1: a wound told between steps still says where it happened after follow() shifts the origin', () => {
  const table = createLightTable({ kinds: { rows: [] }, seed: 1 });
  const w = table.world;
  table.follow(0, 0);
  const i = table.spawn(0, L.ENEMY, 10, 20);
  w.body.HULL[i] = w.body.HULLMAX[i] = 100;
  w.body.RAD[i] = 8;
  w.drain(() => {}); // the E_BORN; the wound below is the one left waiting
  table.hit(i, 5, L.C_SHOT, true);
  table.follow(4097, 0);
  const events = [];
  w.drain((...row) => events.push(row));
  const hurt = events.find((e) => e[0] === L.E_HURT);
  assert.ok(hurt, 'the waiting E_HURT is still there');
  assert.equal(hurt[3] + table.origin.x, 10, 'world x of the waiting event');
  assert.equal(hurt[4] + table.origin.z, 20, 'world z of the waiting event');
  assert.equal(table.x(i), 10, 'the body itself moved with the origin too');
});

test('2: a full event list defers the burial, never loses the death', () => {
  const w = load(WASM, { ...BATTLE_CAPS, events: 1 });
  room(w);
  const slot = w.call.spawn(1, L.ENEMY, 10, 20, 0, 0, 1, 0);
  const gen = w.mark.GEN[slot];
  w.drain(() => {}); // E_BORN out; the lethal wound below fills the one slot
  assert.equal(w.call.hit(slot, gen, 999, L.C_SHOT, 1), 16, 'the wound lands');
  assert.ok((w.mark.FLAGS[slot] & L.FLAG_DEAD) !== 0, 'marked dead');
  w.call.reap(); // E_DIED does not fit beside the wound
  assert.equal(w.mark.CLASS[slot], L.ENEMY, 'not freed while its death is untold');
  assert.equal(w.h[L.H_BLIVE], 1, 'no pieces, no free: the row is simply not buried');
  const first = [];
  w.drain((...row) => first.push(row));
  assert.deepEqual(first.map((e) => e[0]), [L.E_HURT], 'only the wound is told so far');
  assert.equal(w.call.hit(slot, gen, 999, L.C_SHOT, 1), 0, 'a dead row cannot be hit again');
  w.call.grid(); w.call.think(); w.call.attack(); w.call.move();
  assert.deepEqual([w.body.X[slot], w.body.Z[slot]], [10, 20], 'a dead row does not act');
  w.call.reap(); // room now: told once, paid once, buried
  const second = [];
  w.drain((...row) => second.push(row));
  const died = second.filter((e) => e[0] === L.E_DIED);
  assert.equal(died.length, 1, 'E_DIED told exactly once');
  assert.deepEqual([died[0][1], died[0][2], died[0][6]], [slot, gen, 1], 'same row, credited');
  assert.equal(w.mark.CLASS[slot], 0, 'buried by the later reap');
  w.call.reap();
  const third = [];
  w.drain((...row) => third.push(row));
  assert.equal(third.filter((e) => e[0] === L.E_DIED).length, 0, 'never told twice');
});

// ---- the battle rig: the game's own stepping (one shared host) ----
function rig() {
  battle.destroy();
  const bus = createBus();
  const player = { id: 1, type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, flags: {}, data: {} };
  const run = Object.assign(createRunState({ kind: 'survival', ruleset: 'swarm', seed: 5 }), { phase: 'active', wave: 3 });
  const state = { mode: 'flight', simTime: 1, tick: 60, playerId: 1, player: {}, meta: { seed: 7 }, run,
    entities: new Map([[1, player]]), entityList: [player], settings: { gameplay: {} },
    entityIndex: { __spacefaceEntityIndexV1: true, ready: true, shipLike: [player], asteroids: [], wrecks: [], payloads: [], stations: [] } };
  const hurts = [], helpers = { routeCombatDamage: (r) => hurts.push(r) };
  const registry = { get: (n) => (n === 'swarmChain' ? { livePayMultiplier: () => 1 } : null) };
  battle.init({ state, bus, helpers, registry });
  const step = (n = 1) => { for (let k = 0; k < n; k++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const until = (fn, max = 1500) => { for (let k = 0; k < max; k++) { step(); if (fn()) return true; } return false; };
  return { state, player, helpers, hurts, rows: helpers.broodRows, step, until, table: () => helpers.lightTable() };
}
const spitterKind = () => battle.kinds().broodIndexOf('spitter');
const lobAt = (t) => { const q = t.world.shot, h = t.world.h;
  for (let s = 0; s < h[L.H_QN]; s++) if (q.Q_STYLE[s] === 2 && q.Q_KIND[s] === spitterKind()) return s; return -1; };
const poolAt = (t) => { const q = t.world.shot, h = t.world.h;
  for (let s = 0; s < h[L.H_QN]; s++) if (q.Q_STYLE[s] === 3) return s; return -1; };
const lobWorld = (t, s) => ({ x: t.world.shot.Q_X[s] + t.origin.x, z: t.world.shot.Q_Z[s] + t.origin.z });

test('3: a turned lob leaves no pool and hurts nobody; a genuine pool still bites', () => {
  const r = rig();
  r.rows.spawn('spitter', 180, 0, null);
  r.step();
  assert.ok(r.until(() => lobAt(r.table()) >= 0), 'the spitter lobs');
  const t = r.table(), s = lobAt(t), at = lobWorld(t, s);
  const out = [];
  r.helpers.pack.turnLobs(at, 5, 200, false, out);
  assert.equal(t.world.shot.Q_DAMAGE[s], 0, 'turned: the lob now hurts nobody');
  assert.equal(out.length, 1, 'its landing is told');
  r.player.pos.x = out[0].x; r.player.pos.z = out[0].z; // stand where it lands
  const before = r.hurts.length;
  r.step(90);
  assert.equal(poolAt(r.table()), -1, 'no acid pool from a turned lob');
  assert.equal(r.hurts.length, before, 'no strike where the turned lob lands');

  const g = rig();
  g.rows.spawn('spitter', 180, 0, null);
  g.step();
  assert.ok(g.until(() => lobAt(g.table()) >= 0), 'the spitter lobs again');
  assert.ok(g.until(() => poolAt(g.table()) >= 0), 'the genuine lob lands as a pool');
  const atPool = g.hurts.length;
  g.step(60);
  assert.ok(g.hurts.length > atPool, 'the genuine pool still hurts the pilot standing in it');
});

test('4: shots outlive the last body: the lob still turns, and a round clear still removes it', () => {
  const r = rig();
  const ticket = r.rows.spawn('spitter', 180, 0, null);
  r.step();
  assert.ok(r.until(() => lobAt(r.table()) >= 0), 'a lob is in the air');
  r.rows.kill(ticket);
  r.step(3);
  const t = r.table();
  assert.equal(t.rows(), 0, 'the last body is buried');
  const s = lobAt(t);
  assert.ok(s >= 0, 'the lob flies on without its spitter');
  const out = [];
  r.helpers.pack.turnLobs(lobWorld(t, s), 5, 200, false, out);
  assert.equal(t.world.shot.Q_DAMAGE[s], 0, 'the lob can still be turned with no body row');
  assert.equal(out.length, 1, 'its new landing is told');
  r.rows.clear();
  assert.equal(lobAt(t), -1, 'a deliberate round clear removes the lob');
});

test('5: 129 areas in one step all count, and one past the table is said to be lost', () => {
  const r = rig();
  const ticket = r.rows.spawn('mite', 60, 0, null);
  r.step();
  const t = r.table(), slot = ticket.slot, hull = () => t.world.body.HULL[slot];
  let fill = 128;
  r.helpers.lightAreas.set('test', (put) => {
    for (let k = 0; k < fill; k++) put({ x: 5000, z: 5000, r: 10 });
    put({ x: t.x(slot), z: t.z(slot), r: 40, hurt: 5 });
  });
  const before = hull();
  r.step(20);
  assert.ok(hull() < before, 'the 129th area hurts the enemy in it');
  assert.equal(r.state.battle?.lost, undefined, 'nothing was lost');
  fill = t.world.caps.zones;
  r.step();
  assert.equal(battle._lost?.areas, 1, 'an area with no room is counted, never dropped in silence');
});
