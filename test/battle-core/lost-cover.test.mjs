// Lost cover rules (audit rows 102-119, 242): real stone stops the turret beam and the
// published reach is the clipped one. Master numbers from master/test/swarm-beam-cover.test.mjs
// (range 130, width 5, damage 22: hull 100 -> 78). Blood clips in br_beam (brood.blood:194)
// and puts the clipped end in TELE, which publish copies to the picture (show.blood:47):
// one reach for damage and drawing, tested at the pilot bearing. Rocks here are outside
// entries (broodNew writes KIND 4, INVM 0); rows that live in the JS outside writer
// (106, 112-119) run on the battle rig instead, one shared host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../../src/core/eventBus.js';
import { createRunState } from '../../src/core/runState.js';
import { battle } from '../../src/systems/battle.js';
import { preloadBattleCore } from '../../src/core/battle/battleCore.js';
import { resolvePhysicsBodySpec, markPhysicsBodyNativeFailure, clearPhysicsBodyNativeFailure, physicsBodyNativeReady } from '../../src/core/physicsAuthority.js';
import * as L from '../../src/core/battle/battleLayout.js';
import { newRoom, rowOf, kindOf, DT } from './broodNew.mjs';

await preloadBattleCore();
const near = (a, b, slack) => Math.abs(a - b) <= slack;

/** One sweep of turret i: reach (and picture reach) at the step its heading best faces the pilot. */
function beamSweep(r, i = r.slots[0]) {
  if (r.phase(i) === L.STRIKE) r.until(() => r.phase(i) !== L.STRIKE, 3); // a tail sample only sees the missed end of the arc
  assert.ok(r.until(() => r.phase(i) === L.STRIKE, 12) < 12, 'the turret strikes');
  let best = { dot: -2, dist: 0, pic: 0 };
  for (let n = 0; n < 70; n++) {
    const b = r.w.body, x = b.X[i], z = b.Z[i];
    let ax = r.pilot.x - x, az = r.pilot.z - z; const d = Math.hypot(ax, az) || 1; ax /= d; az /= d;
    const dot = b.HX[i] * ax + b.HZ[i] * az, dist = Math.hypot(b.TELEX[i] - x, b.TELEZ[i] - z);
    if (dot > best.dot) {
      let pic = dist; const p = r.w.p;
      for (let row = 0; row < r.w.h[L.H_PN]; row++) { const at = row * L.P_W; if (p[at] === i) { pic = Math.hypot(p[at + 11] - x, p[at + 12] - z); break; } }
      best = { dot, dist, pic };
    }
    r.step(DT);
  }
  return best;
}
const teleDist = (r, i = r.slots[0]) => Math.hypot(r.w.body.TELEX[i] - r.w.body.X[i], r.w.body.TELEZ[i] - r.w.body.Z[i]);

test('102 real stone stops the damaging edge and publishes that same clipped reach', () => {
  const open = newRoom('beam_turret', { at: [[80, 0]] });
  const full = beamSweep(open);
  assert.ok(open.hurts().length > 0, 'unclipped it burns'); assert.ok(near(full.dist, 130, 1), `authored reach ${full.dist}`);
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[40, 0, 14]] });
  assert.ok(r.until(() => r.phase() === L.WINDUP, 5) < 5); r.step(0.1);
  assert.ok(near(teleDist(r), 130, 1), 'the warning still draws the authored 130');
  const s = beamSweep(r);
  assert.equal(r.hurts().length, 0, 'the stone stops the burn');
  assert.ok(near(s.dist, 21, 2), `clipped at the stone surface (40-14-5): ${s.dist}`); // Blood pads the stone by beam width 5 (brood.blood:197)
  assert.ok(near(s.pic, s.dist, 0.01), 'the picture publishes the same clipped reach');
  assert.deepEqual([r.w.out.O_X[1], r.w.out.O_Z[1], r.w.out.O_R[1]], [40, 0, 14], 'the stone is unharmed');
});

test('104 cover protects the pack, but only beyond its first surface', () => {
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[40, 0, 14]] });
  const nearMite = r.spawn('mite', 65, 0), farMite = r.spawn('mite', 10, 0);
  beamSweep(r); r.step(1);
  assert.ok(!r.alive(nearMite), 'before the stone the sweep cuts it');
  const died = r.said(L.E_DIED).find((e) => e.slot === nearMite);
  assert.ok(died && died.b === 0, 'the room kill is environmental, unpaid');
  assert.ok(r.alive(farMite), 'beyond the stone it lives'); assert.equal(r.hurts().length, 0);
});

test('105 a fixed native stone is cover too', () => {
  for (const invm of [0, 1 / 50]) {
    const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[40, 0, 14]] });
    r.w.out.O_INVM[1] = invm; // broodNew writes every rock fixed; give it mass and it must still clip
    const s = beamSweep(r);
    assert.equal(r.hurts().length, 0, `invMass ${invm} still covers`);
    assert.ok(near(s.dist, 21, 2), `reach ${s.dist}`);
  }
});

test('107 the nearest real surface wins regardless of index order', () => {
  for (const rocks of [[[40, 0, 14], [55, 0, 7]], [[55, 0, 7], [40, 0, 14]]]) {
    const r = newRoom('beam_turret', { at: [[80, 0]], rocks });
    const s = beamSweep(r);
    assert.ok(near(s.dist, 13, 2), `near stone surface 25-7-5 wins: ${s.dist}`); assert.equal(r.hurts().length, 0);
  }
});

test('108 every live sweep in one tick shares a single cover pass over the stones', () => {
  // Outcome half only: Blood loops the stones per turret (brood.blood:195), so the master's
  // shared-walk read count has no equivalent to count; both edges clipping together is the rule.
  // Turrets 175 wu apart: a beam cuts the other turret's row if it crosses it (brood.blood:220), so keep each sweep clear of its neighbour.
  const r = newRoom('beam_turret', { at: [[80, 0], [-80, -60]], rocks: [[40, 0, 14], [-40, -30, 14]] });
  const a = beamSweep(r, r.slots[0]), b = beamSweep(r, r.slots[1]);
  assert.ok(near(a.dist, 21, 2), `first edge clipped: ${a.dist}`);
  assert.ok(near(b.dist, 31, 3), `second edge clipped at its stone (50-14-5): ${b.dist}`);
});

test('109 cover beyond the old 64-rock movement cache still stops the actual beam', () => {
  const remote = Array.from({ length: 70 }, (_, i) => [-1000 - i * 40, 1000, 8]);
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [...remote, [40, 0, 14]] });
  const s = beamSweep(r);
  assert.equal(r.hurts().length, 0); assert.ok(near(s.dist, 21, 2), `the 72nd stone still clips: ${s.dist}`);
});

test('110 moving the same rock out of the edge reopens its full reach without a new sweep', () => {
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[40, 0, 14]] });
  assert.ok(r.until(() => r.phase() === L.STRIKE, 10) < 10);
  r.w.out.O_Z[1] = 30; // the same stone leaves the lane mid-sweep
  let open = 0; for (let n = 0; n < 70 && !open; n++) { r.step(DT); if (r.hurts().length) open = teleDist(r); }
  assert.ok(open > 100, `the same sweep burns at full reach: ${open}`);
  r.w.out.O_Z[1] = 0; r.step(DT * 2);
  assert.ok(teleDist(r) < 40, `and putting it back reclips at once: ${teleDist(r)}`);
});

test('113 native pilot strafe and brake enter the stone shadow during the actual windup', () => {
  // Table form of the native beat: pilot parked out of shadow, steps in during windup and stops.
  const run = (rocks) => {
    const r = newRoom('beam_turret', { at: [[80, 0]], rocks });
    r.pilot.z = 40;
    assert.ok(r.until(() => r.phase() === L.WINDUP, 6) < 6);
    r.pilot.z = 5; r.pilot.vx = r.pilot.vz = 0; // strafe in, brake to a stop (|z| < 18 shadow)
    beamSweep(r);
    return r;
  };
  const covered = run([[40, 0, 12]]);
  assert.equal(covered.hurts().length, 0, 'in the shadow it is safe');
  assert.ok(Math.abs(covered.pilot.z) < 18 && covered.pilot.vx === 0);
  assert.deepEqual([covered.w.out.O_X[1], covered.w.out.O_Z[1]], [40, 0], 'the stone never moved');
  assert.ok(run([]).hurts().length > 0, 'the same step without cover burns');
});

test('116 an edge starting inside physical stone has zero reach and cannot burn the pilot', () => {
  const r = newRoom('beam_turret', { at: [[80, 0]], rocks: [[80, 0, 14]] });
  assert.ok(r.until(() => r.phase() === L.STRIKE, 10) < 10); r.step(DT); // the strike branch writes TELE on its first tick
  assert.ok(teleDist(r) < 0.01, `reach collapses to the muzzle: ${teleDist(r)}`); // circle_t starts-inside is 0 (sweep.blood:14)
  r.step(1.2); assert.equal(r.hurts().length, 0);
});

// ---- the battle rig: rows on the game's own outside writer (one shared host) ----
let nextId = 100;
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
  const step = (n = 1) => { for (let i = 0; i < n; i++) { state.tick++; state.simTime += DT; battle.update(DT, state); } };
  const rows = helpers.broodRows, table = () => helpers.lightTable();
  const add = (kind, x, z) => { const t = rows.spawn(kind, x, z, null); step(); return t; };
  const put = (entity) => {
    const e = { id: nextId++, alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 4, mass: 40, data: {}, ...entity };
    state.entities.set(e.id, e); state.entityList.push(e);
    const lane = { payload: 'payloads', asteroid: 'asteroids', wreck: 'wrecks' }[e.type];
    if (lane) state.entityIndex[lane].push(e); else state.entityIndex.shipLike.push(e);
    return e;
  };
  return { bus, state, run, player, helpers, rows, table, add, step, put, hurts };
}
const rockAt = (x, z, radius, extra = {}) => ({ type: 'asteroid', pos: { x, z }, radius, mass: 50,
  physicsBody: { schemaVersion: 1, dynamic: true, radius, mass: 50, material: 'rock' }, ...extra });
function rigSweep(r, t) {
  const w = r.table().world, o = r.table().origin; let best = null;
  for (let n = 0; n < 1600; n++) {
    r.step();
    if (r.rows.phase(t) === L.STRIKE) {
      const slot = t.slot, x = w.body.X[slot], z = w.body.Z[slot];
      let ax = r.player.pos.x - o.x - x, az = r.player.pos.z - o.z - z; const d = Math.hypot(ax, az) || 1; ax /= d; az /= d;
      const dot = w.body.HX[slot] * ax + w.body.HZ[slot] * az;
      if (!best || dot > best.dot) best = { dot, dist: Math.hypot(w.body.TELEX[slot] - x, w.body.TELEZ[slot] - z) };
    } else if (best) return best;
  }
  assert.ok(best, 'the turret struck'); return best;
}
const unput = (r, e) => { r.state.entities.delete(e.id);
  r.state.entityList.splice(r.state.entityList.indexOf(e), 1);
  for (const lane of ['asteroids', 'wrecks', 'payloads', 'stations', 'shipLike']) { const a = r.state.entityIndex[lane]; const i = a.indexOf(e); if (i >= 0) a.splice(i, 1); } };

test('106 cover uses the native body radius rather than the display or padded flock radius', { todo: 'Blood: clips at display radius 12 (reach 23), not native radius 18' }, () => {
  const r = rig(), t = r.add('beam_turret', 80, 0);
  r.put(rockAt(40, 0, 12, { physicsBody: { schemaVersion: 1, dynamic: true, radius: 18, mass: 50, material: 'rock' } }));
  const s = rigSweep(r, t);
  assert.ok(near(s.dist, 17, 2), `clip from the native radius 18 (40-18-5): ${s.dist}`); assert.equal(r.hurts.length, 0);
});

test('112 native registered turret sweep respects the original stone and its physical departure', () => {
  const r = rig(), t = r.add('beam_turret', 80, 0), rock = r.put(rockAt(40, 0, 14));
  rigSweep(r, t); assert.equal(r.hurts.length, 0, 'held stone covers the first sweep');
  rock.pos.z = 60; // the stone physically travels out of the lane (>20 wu, as the Rapier stone does)
  rigSweep(r, t);
  assert.ok(r.hurts.length > 0, 'after departure the same turret burns the pilot');
  assert.deepEqual([rock.pos.x, rock.pos.z], [40, 60], 'the sim moved nothing; only the departure did');
});

test('114 a reused native identity cannot leave invisible cover at the retired position', () => {
  const r = rig(), t = r.add('beam_turret', 80, 0), rock = r.put(rockAt(40, 0, 14));
  rigSweep(r, t); assert.equal(r.hurts.length, 0);
  unput(r, rock); r.put(rockAt(200, 200, 14)); // the identity is reused elsewhere; the old ground is empty
  rigSweep(r, t);
  assert.ok(r.hurts.length > 0, 'no ghost cover where the stone retired');
});

test('115 an unready type index fallback filters ordinary non-stone objects', { todo: 'Blood: a payload clips the beam like stone; no stone-only filter in the cover pass' }, () => {
  const r = rig(), t = r.add('beam_turret', 80, 0);
  r.put({ type: 'payload', pos: { x: 40, z: 0 }, radius: 20, mass: 200, collides: true,
    physicsBody: { schemaVersion: 1, dynamic: true, radius: 20, mass: 200, material: 'rock' } });
  rigSweep(r, t);
  assert.ok(r.hurts.length > 0, 'a payload in the lane is not stone cover');
});

test('117 a current-life failed native replacement cannot make ghost cover', { todo: 'Blood: the failed body is still written outside and clips; the pilot is not burned' }, () => {
  const r = rig(), t = r.add('beam_turret', 80, 0), rock = r.put(rockAt(40, 0, 14));
  resolvePhysicsBodySpec(rock); markPhysicsBodyNativeFailure(rock, 'test-native-owner');
  assert.equal(physicsBodyNativeReady(rock), false, 'precondition: replacement failed this life');
  rigSweep(r, t);
  assert.ok(r.hurts.length > 0, 'the failed body makes no cover');
});

test('118 the native owner can restore the same original cover with its matching recovery receipt', () => {
  const r = rig(), t = r.add('beam_turret', 80, 0), rock = r.put(rockAt(40, 0, 14));
  resolvePhysicsBodySpec(rock);
  const receipt = markPhysicsBodyNativeFailure(rock, 'test-native-owner');
  clearPhysicsBodyNativeFailure(rock, 'foreign-owner', receipt);
  assert.equal(physicsBodyNativeReady(rock), false, 'a foreign receipt restores nothing');
  clearPhysicsBodyNativeFailure(rock, 'test-native-owner', receipt);
  assert.equal(physicsBodyNativeReady(rock), true);
  const s = rigSweep(r, t);
  assert.equal(r.hurts.length, 0, 'restored, it covers again'); assert.ok(near(s.dist, 21, 2), `reach ${s.dist}`);
});

test('119 an old native failure does not poison a fresh occupant life', () => {
  const r = rig(), t = r.add('beam_turret', 80, 0), rock = r.put(rockAt(40, 0, 14));
  resolvePhysicsBodySpec(rock); markPhysicsBodyNativeFailure(rock, 'test-native-owner');
  unput(r, rock); r.put(rockAt(40, 0, 14)); // a fresh occupant life of the slot, native-ready
  rigSweep(r, t);
  assert.equal(r.hurts.length, 0, 'the fresh life covers normally');
});

test('242 acid keeps its landing mark in the air and its pool on the floor after the last spitter is dead', () => {
  const r = newRoom('spitter', { at: [[180, 0]] });
  const lob = () => { const q = r.w.shot, m = r.w.caps.shots;
    for (let s = 0; s < r.w.h[L.H_QN]; s++) if (q.Q_KIND[s] === kindOf('spitter')) return s; return -1; };
  assert.ok(r.until(() => lob() >= 0 && r.w.shot.Q_STYLE[lob()] === 2, 10) < 10, 'the lob is in the air');
  const s0 = lob(), tx = r.w.shot.Q_TX[s0], tz = r.w.shot.Q_TZ[s0];
  r.kill(L.C_BLAST); r.step(0.3);
  assert.equal(r.alive(), false); assert.equal(r.enemies().length, 0);
  assert.ok(lob() >= 0 && r.w.shot.Q_STYLE[lob()] === 2, 'the landing mark flies on without its spitter');
  assert.ok(r.until(() => r.w.shot.Q_STYLE[lob()] === 3, 6) < 6, 'and lies down as a pool');
  const s1 = lob();
  assert.ok(Math.hypot(r.w.shot.Q_X[s1] - tx, r.w.shot.Q_Z[s1] - tz) < 1, 'the pool sits on the marked place');
  assert.ok(r.w.shot.Q_LIFE[s1] > 0, 'with its floor life still to run');
});
