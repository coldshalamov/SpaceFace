// Height (H1-H13, H16) and real walls (S1-S6) for the Blood battle table.
// Small worlds like the other files here: sim.mjs for the generic kinds, broodNew.mjs (fresh world per
// case) for the Brood families. Height is written into O_Y[0] (the mark); steering stays flat, so each
// pair runs the same flat geometry at y = 0 (touch lands) and above the formula limit (touch misses).
// Against base/ the new columns do not exist and are ignored, so the misses become hits and walls stay discs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { open, room, enemy, kindRow, player, step, L, DT } from './sim.mjs';
import { newRoom, rowOf } from './broodNew.mjs';
import { battle } from '../../src/systems/battle.js';
import * as BL from '../../src/core/battle/battleLayout.js';

const setY = (w, i, y) => { if (w.out.O_Y) w.out.O_Y[i] = y; };
const setBox = (w, i, x, z, hx, hz, cos = 1, sin = 0, kind = 4) => {
  w.out.O_X[i] = x; w.out.O_Z[i] = z; w.out.O_R[i] = Math.hypot(hx, hz); w.out.O_BEAM[i] = 1; // a steel wall stops beams
  w.out.O_VX[i] = 0; w.out.O_VZ[i] = 0; w.out.O_INVM[i] = 0; w.out.O_KIND[i] = kind; w.out.O_TEAM[i] = 0;
  if (w.out.O_HX) { w.out.O_HX[i] = hx; w.out.O_HZ[i] = hz; w.out.O_COS[i] = cos; w.out.O_SIN[i] = sin; }
  setY(w, i, 0);
};
const setDisc = (w, i, x, z, r, kind = 4, team = 0) => {
  w.out.O_X[i] = x; w.out.O_Z[i] = z; w.out.O_R[i] = r;
  w.out.O_VX[i] = 0; w.out.O_VZ[i] = 0; w.out.O_INVM[i] = 0; w.out.O_KIND[i] = kind; w.out.O_TEAM[i] = team;
  if (w.out.O_HX) { w.out.O_HX[i] = 0; w.out.O_HZ[i] = 0; w.out.O_COS[i] = 1; w.out.O_SIN[i] = 0; }
  setY(w, i, 0);
};
/** A fresh generic room (testKinds rows 1..10, pilot radius 12 parked at `at`). */
function generic(at = [0, 0]) {
  const w = open();
  room(w, { at, seed: 7 });
  setY(w, 0, 0);
  return w;
}
/** Run `seconds` of full steps, returning every event row seen. */
function run(w, seconds, visit = () => {}) {
  const events = [];
  for (let s = 0; s < Math.round(seconds / DT); s++) events.push(...step(w, visit));
  return events;
}
const strikesOn = (events, a = 0) => events.filter((e) => e[0] === L.E_STRIKE && e[5] === a);
const broodStrikesOn = (r, a = 0) => r.said(L.E_STRIKE).filter((e) => e.a === a && e.b > 0);

test('H1: a dash only touches at deck height (limit: body radius + mark radius)', () => {
  const dashRun = (y) => {
    const w = generic([0, 0]);
    setY(w, 0, y);
    enemy(w, 2, 100, 0, -1, 0); // P_RAM, radius 12, mark radius 12: limit 24
    return strikesOn(run(w, 2.5)).length;
  };
  assert.ok(dashRun(0) > 0, 'hits at y 0');
  assert.equal(dashRun(60), 0, 'misses at y 60 > 24');
});

test('H2: a latcher only clamps within 3D reach (limit: radius sum 24)', () => {
  const latchRun = (y) => {
    const w = generic([0, 0]);
    setY(w, 0, y);
    const i = enemy(w, 4, 30, 0, -1, 0); // P_LATCH, radius 12
    let latched = false;
    for (let s = 0; s < 150 && !latched; s++) {
      step(w);
      if (w.mark.PHASE[i] === L.LATCHED) latched = true;
    }
    return latched;
  };
  assert.equal(latchRun(0), true, 'clamps at y 0');
  assert.equal(latchRun(50), false, 'never clamps at y 50 > 24');
});

test('H3: a coil only arms within 3D reach (limit: wrapRange floored at radius + mark + 4)', () => {
  const row = rowOf('wake_eel');
  const limit = Math.max(row.RANGE, row.RADIUS + 6 + 4);
  const armRun = (y) => {
    const r = newRoom('wake_eel', { at: [[10, 0]], world: open() });
    r.w.body.COOL[r.slots[0]] = 0;
    setY(r.w, 0, y);
    let armed = false;
    for (let s = 0; s < 120 && !armed; s++) {
      r.step();
      if (r.phase() === L.WINDUP || r.phase() === L.LATCHED) armed = true;
    }
    return armed;
  };
  assert.equal(armRun(0), true, 'arms at y 0 (flat distance 10 < ' + limit.toFixed(1) + ')');
  assert.equal(armRun(20), false, 'does not arm at y 20 (3D distance over the limit)');
});

test('H4: climbing out during the coil warning makes it whiff (limit: same floored reach)', () => {
  const row = rowOf('wake_eel');
  const limit = Math.max(row.CANCEL, row.RADIUS + 6 + 4);
  const holdRun = (climb) => {
    const r = newRoom('wake_eel', { at: [[10, 0]], world: open() });
    r.w.body.COOL[r.slots[0]] = 0;
    setY(r.w, 0, 0);
    r.until(() => r.phase() === L.WINDUP, 3);
    assert.equal(r.phase(), L.WINDUP, 'coil warned');
    if (climb) setY(r.w, 0, limit + 20);
    let latched = false, dropped = false;
    for (let s = 0; s < 180; s++) {
      r.step();
      if (r.phase() === L.LATCHED) latched = true;
      if (r.phase() === L.IDLE) dropped = true;
    }
    return { latched, dropped, phase: r.phase() };
  };
  const climbed = holdRun(true);
  assert.equal(climbed.latched, false, 'climbed: never wraps');
  assert.equal(climbed.dropped, true, 'climbed: warning called off');
  const stayed = holdRun(false);
  assert.equal(stayed.dropped, false, 'at deck height the warning stands');
});

test('H5: climbing out of a beam band dodges it (limit: beam width + mark radius)', () => {
  const width = rowOf('beam_turret').BLAST;
  const beamRun = (y) => {
    const r = newRoom('beam_turret', { at: [[80, 0]], world: open() });
    setY(r.w, 0, y);
    r.step(8);
    return r.hurts().length;
  };
  assert.ok(beamRun(0) > 0, 'burns at y 0');
  assert.equal(beamRun(width + 6 + 30), 0, 'misses above width + radius');
});

test('H6: splash reaches in 3D only (battle.js): at the pilot, above the splash radius it misses', () => {
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, radius: 6, mass: 400, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 } };
  const splashRun = (y) => {
    pilot.pos.y = y;
    const got = [];
    battle.state = { entities: new Map([[1, pilot]]), playerId: 1, tick: 0, mode: 'flight', run: { kind: 'survival', phase: 'active' } };
    battle.packs = { adventure: () => false };
    battle.helpers = { routeCombatDamage: (req) => got.push(req) };
    battle._outside = [pilot];
    battle._how = new Map();
    battle.bus = { emit() {} };
    const spitter = battle.kinds().broodIndexOf('spitter');
    const table = { world: { drain: (cb) => cb(BL.E_BLAST, -1, 0, 0, 0, 26, 10, 0, spitter, 0, 0, 1) }, origin: { x: 0, z: 0 } };
    battle._drain(table);
    return got.length;
  };
  // Splash radius 26 + ship radius 6 = 32: y 0 lands, y 50 is out.
  assert.equal(splashRun(0), 1, 'splash lands at y 0');
  assert.equal(splashRun(50), 0, 'splash misses at y 50 > 32');
});

function poolRoom(pilotY, allyY = null) {
  const r = newRoom('spitter', { at: [[120, 0]], world: open() });
  let ally = -1;
  if (allyY !== null) {
    ally = r.w.h[L.H_ON];
    setDisc(r.w, ally, 4, 0, 3, 2, 0);
    r.w.out.O_INVM[ally] = 0.01;
    r.w.h[L.H_ON] = ally + 1;
  }
  setY(r.w, 0, pilotY);
  if (allyY !== null) setY(r.w, ally, allyY);
  for (let s = 0; s < 900; s++) {
    r.step();
    let pooled = false;
    for (let q = 0; q < r.w.caps.shots; q++) if (r.w.shot.Q_STYLE[q] === 3) { pooled = true; break; }
    if (pooled) break;
  }
  return { r, ally };
}

test('H7: a lingering puddle only burns a hull touching the deck (|y| <= mark radius)', () => {
  const poolStrikes = (r, a) => r.said(L.E_STRIKE).filter((e) => e.slot === -1 && e.a === a && e.b > 0).length;
  {
    const { r } = poolRoom(0);
    r.step(1.5);
    assert.ok(poolStrikes(r, 0) > 0, 'burns at y 0');
  }
  {
    const { r } = poolRoom(7); // mark radius 6: one past the limit
    r.step(1.5);
    assert.equal(poolStrikes(r, 0), 0, 'no burn at y 7 > 6');
  }
});

test('H8: allied ships in a puddle are spared by height too (|y| <= ship radius)', () => {
  const poolStrikes = (r, a) => r.said(L.E_STRIKE).filter((e) => e.slot === -1 && e.a === a && e.b > 0).length;
  {
    const { r, ally } = poolRoom(0, 0);
    r.step(1.5);
    assert.ok(poolStrikes(r, ally) > 0, 'ally burns at y 0');
  }
  {
    const { r, ally } = poolRoom(0, 4); // ally radius 3: one past the limit
    r.step(1.5);
    assert.equal(poolStrikes(r, ally), 0, 'ally spared at y 4 > 3');
  }
});

test('H9: flying high leaves the slow cloud (limit: cloud radius 26)', () => {
  const slowRun = (y) => {
    const r = newRoom('spore_drift', { at: [[13, 0]], world: open() });
    r.pilot.vx = 50;
    setY(r.w, 0, y);
    r.step(1);
    return r.shoved();
  };
  assert.ok(slowRun(0) > 0, 'dragged at y 0');
  assert.equal(slowRun(40), 0, 'clear at y 40 (3D distance over 26)');
});

test('H10: a tendril segment only stings at deck height (limit: segment + mark radius)', () => {
  const reach = rowOf('tendril').RADIUS + 6;
  const stingRun = (y) => {
    const r = newRoom('tendril', { at: [[reach - 2, 0]], world: open() });
    r.w.body.COOL[r.slots[0]] = 0;
    setY(r.w, 0, y);
    r.step(0.5);
    return broodStrikesOn(r).length;
  };
  assert.ok(stingRun(0) > 0, 'stings at y 0');
  assert.equal(stingRun(reach + 20), 0, 'misses above the reach');
});

test('H11: a sawblade only bites at its height (limit: blade + mark radius + 1.5)', () => {
  const reach = rowOf('sawblade').RADIUS + 6 + 1.5;
  const biteRun = (y) => {
    const r = newRoom('sawblade', { at: [[reach - 3, 0]], world: open() });
    r.w.body.COOL[r.slots[0]] = 0;
    setY(r.w, 0, y);
    r.step(0.5);
    return broodStrikesOn(r).length;
  };
  assert.ok(biteRun(0) > 0, 'bites at y 0');
  assert.equal(biteRun(reach + 20), 0, 'misses above the reach');
});

test('H12: a burst only hurts within 3D blast reach (limit: blast radius 46)', () => {
  const burst = rowOf('mite:volatile').BURSTR;
  const burstRun = (y) => {
    const r = newRoom('mite:volatile', { at: [[30, 0]], world: open() });
    setY(r.w, 0, y);
    r.kill(L.C_SHOT);
    r.step(0.2);
    return broodStrikesOn(r).length;
  };
  assert.ok(burstRun(0) > 0, 'hurts at y 0');
  assert.equal(burstRun(burst + 20), 0, 'misses above the blast radius');
});

test('H13: a burst shove fades with height (limit: blast radius 46)', () => {
  const burst = rowOf('mite:volatile').BURSTR;
  const shoveRun = (y) => {
    const r = newRoom('mite:volatile', { at: [[30, 0]], world: open() });
    setY(r.w, 0, y);
    r.kill(L.C_SHOT);
    r.step(0.2);
    return r.said(L.E_SHOVE).filter((e) => e.a === 0).length;
  };
  assert.ok(shoveRun(0) > 0, 'shoves at y 0');
  assert.equal(shoveRun(burst + 20), 0, 'no shove above the blast radius');
});

test('a light body shot meets height on any outside body, not only the pilot', () => {
  const shotRun = (y) => {
    const w = generic([-300, 0]);
    const i = enemy(w, 1, 0, 0, 1, 0); // P_GUN
    setDisc(w, 1, 80, 0, 10, 2, 0); // a ship of the other side, no owner index yet
    w.out.O_INVM[1] = 1 / 60;
    w.h[L.H_ON] = 2;
    setY(w, 1, y);
    w.mark.OWNERID[i] = 2; // told to hunt outside index 1
    const events = run(w, 3);
    return events.filter((e) => e[0] === L.E_SHOTHIT && e[5] === 1).length;
  };
  assert.ok(shotRun(0) > 0, 'shot lands on the ship at y 0');
  assert.equal(shotRun(50), 0, 'shot passes under it at y 50 (reach 13)');
});

test('crowd pushing passes over a high hull: no push, no plough, no ram', () => {
  const pushRun = (y) => {
    const w = generic([0, 0]);
    setDisc(w, 1, 30, 0, 12, 2, 0);
    w.out.O_INVM[1] = 1 / 60;
    w.out.O_RAM[1] = 1;
    w.h[L.H_ON] = 2;
    setY(w, 1, y);
    const i = enemy(w, 1, 60, 0, -1, 0);
    w.body.VX[i] = -300; // fast enough to cross the hull's disc before steering turns it back
    let minX = Infinity;
    const events = [];
    for (let s = 0; s < 30; s++) {
      events.push(...step(w));
      minX = Math.min(minX, w.body.X[i]);
    }
    return { minX, shoved: events.some((e) => e[0] === L.E_SHOVE && e[5] === 1) };
  };
  const low = pushRun(0);
  assert.ok(low.minX > 45, 'deck-height hull blocks the body (min x ' + low.minX.toFixed(1) + ')');
  const high = pushRun(50); // over ship radius 12 + body radius 12
  assert.ok(high.minX < 35, 'high hull is overflown (min x ' + high.minX.toFixed(1) + ')');
  assert.equal(high.shoved, false, 'and pushes nothing');
});

test('H16: the mark height is published beside the origin as hostY', () => {
  battle._table = null;
  battle._queue = [];
  battle.bodies = { heldEnemies: () => 0 };
  battle.state = {};
  battle._outside = [{ pos: { y: 33 } }];
  battle._publish();
  assert.equal(battle.state.battle.hostY, 33);
  battle._outside = [{ pos: {} }];
  battle._publish();
  assert.equal(battle.state.battle.hostY, 0, 'missing y publishes 0');
});

test('S1: a live stone between turret and pilot stops the beam', () => {
  const stoneRun = (rocks) => {
    const r = newRoom('beam_turret', { at: [[80, 0]], rocks, world: open() });
    r.step(8);
    return r.hurts().length;
  };
  assert.ok(stoneRun([]) > 0, 'in the open it hurts');
  assert.equal(stoneRun([[40, 0, 14]]), 0, 'stone at the beam stops it');
});

test('S2: a beam stops at a wall box, and passes the air beside its long face', () => {
  const beamWallRun = (turret, pilot, wall) => {
    const r = newRoom('beam_turret', { at: [turret], world: open() });
    r.pilot.x = pilot[0]; r.pilot.z = pilot[1];
    if (wall) {
      setBox(r.w, 1, wall[0], wall[1], wall[2], wall[3]);
      r.w.h[L.H_ON] = 2;
    }
    r.step(8);
    return r.hurts().length;
  };
  // Long thin wall along x at the origin; a disc of its bounding radius (50) would cover the beam at z 24.
  assert.ok(beamWallRun([70, 24], [-70, 24], [0, 0, 50, 4]) > 0, 'beam passes over the long face');
  assert.equal(beamWallRun([0, 80], [0, -80], [0, 0, 50, 4]), 0, 'beam stops at the wall face');
});

function diveRun({ slam, credit }) {
  const w = generic([0, 0]);
  const i = enemy(w, 2, 90, 0, -1, 0); // P_RAM, dash 260, radius 12
  kindRow(w, 2, { SLAM: slam });
  w.body.CREDIT[i] = credit ? 5 : 0;
  setBox(w, 1, 40, 0, 4, 60); // wall face at x 44; contact centre x 56
  w.h[L.H_ON] = 2;
  const events = [];
  let recoverAt = null, died = null, minX = Infinity;
  for (let s = 0; s < 180; s++) {
    events.push(...step(w));
    minX = Math.min(minX, w.body.X[i]);
    if (recoverAt === null && w.mark.PHASE[i] === L.RECOVER) {
      recoverAt = { x: w.body.X[i], speed: Math.hypot(w.body.VX[i], w.body.VZ[i]) };
    }
    for (const e of events) if (e[0] === L.E_DIED && e[1] === i) died = e;
    if (died && s > 5) break;
  }
  return { strikes: strikesOn(events).length, recoverAt, died, minX, phase: w.mark.PHASE[i] };
}

test('S3: a committed dive stops at steel before it can land its shove', () => {
  const r = diveRun({ slam: 1000, credit: false });
  assert.equal(r.strikes, 0, 'no strike through the wall');
  assert.ok(r.recoverAt, 'stopped into recover');
  assert.ok(r.recoverAt.x > 54 && r.recoverAt.x < 58, 'stopped at the face (x ' + r.recoverAt?.x.toFixed(1) + ')');
  assert.ok(r.minX >= 54, 'never crossed the face');
});

test('S4: a dive at slam speed dies on steel, credited only if already credited', () => {
  const paid = diveRun({ slam: 100, credit: true });
  assert.ok(paid.died, 'dies at dash 260 >= slam 100');
  assert.ok(paid.died[3] > 54 && paid.died[3] < 58, 'dies at the steel face (x ' + paid.died[3].toFixed(1) + ')');
  assert.equal(paid.died[5], L.C_CRASH, 'terrain cause');
  assert.equal(paid.died[6], 1, 'credited death pays');
  assert.equal(paid.strikes, 0, 'and still lands no shove');
  const free = diveRun({ slam: 100, credit: false });
  assert.ok(free.died, 'uncredited dive also dies');
  assert.equal(free.died[6], 0, 'but is not credited');
});

test('S5: after meeting steel the diver stops dead and recovers', () => {
  const r = diveRun({ slam: 1000, credit: false });
  assert.ok(r.recoverAt, 'went to recover');
  assert.ok(r.recoverAt.speed < 1, 'velocity zeroed (speed ' + r.recoverAt.speed.toFixed(2) + ')');
});

test('a ward can save the diver at slam speed, but the wall still ends the dash on contact', () => {
  const w = generic([0, 0]);
  const i = enemy(w, 2, 58, 0, -1, 0);
  kindRow(w, 2, { SLAM: 100 });
  w.mark.WARD[i] = 1 << L.C_CRASH;
  w.mark.PHASE[i] = L.STRIKE;
  w.body.CLOCK[i] = w.body.PLAN[i] = 0.5;
  setBox(w, 1, 40, 0, 4, 60); // Face x 44, diver radius 12. A 260 wu/s step crosses x 56.
  w.h[L.H_ON] = 2;
  const events = step(w);
  assert.equal(w.mark.CLASS[i], L.ENEMY);
  assert.ok(Math.abs(w.body.X[i] - 56) < 0.01, 'stopped at the near face');
  assert.equal(w.mark.PHASE[i], L.RECOVER, 'no strike left to land');
  assert.equal(Math.hypot(w.body.VX[i], w.body.VZ[i]), 0);
  assert.ok(w.body.CLOCK[i] > 0);
  assert.equal(events.some(e => e[0] === L.E_DIED || e[0] === L.E_STRIKE), false);
});

test('S6: a sawblade reflects off steel and keeps its cruise', () => {
  const rad = rowOf('sawblade').RADIUS;
  const r = newRoom('sawblade', { at: [[90, 0]], world: open() });
  const i = r.slots[0];
  r.w.body.VX[i] = -120;
  r.w.body.COOL[i] = 0;
  setBox(r.w, 1, 40, 0, 4, 60); // face x 44, contact centre 44 + rad
  r.w.h[L.H_ON] = 2;
  let minX = Infinity, reflected = false;
  for (let s = 0; s < 180; s++) {
    r.step();
    if (s > 0) minX = Math.min(minX, r.w.body.X[i]);
    if (r.w.body.VX[i] > 0) reflected = true;
  }
  assert.ok(r.alive(i), 'still flying');
  assert.ok(reflected, 'bounced back off the steel');
  assert.ok(minX < 60, 'reached the face (min x ' + minX.toFixed(1) + ')');
  assert.ok(minX >= 44 + rad - 1.5, 'never crossed the face');
  assert.equal(broodStrikesOn(r).length, 0, 'and bit nobody through the wall');
});

test('a fast body cannot step across a thin wall in one step', () => {
  const w = generic([-100, 0]);
  const i = enemy(w, 2, 20, 0, -1, 0);
  kindRow(w, 2, { DASHSPEED: 2000, SLAM: 100000 });
  w.mark.PHASE[i] = L.STRIKE;
  w.body.CLOCK[i] = 5; w.body.PLAN[i] = 5;
  setBox(w, 1, 0, 0, 2, 60); // 4 thick; one step at 2000 u/s is 33 long
  w.h[L.H_ON] = 2;
  let minX = Infinity, recovered = false;
  const events = [];
  for (let s = 0; s < 45; s++) {
    events.push(...step(w));
    minX = Math.min(minX, w.body.X[i]);
    if (w.mark.PHASE[i] === L.RECOVER) recovered = true;
  }
  assert.ok(minX >= 12.5, 'stopped at the near face (min x ' + minX.toFixed(1) + ')');
  assert.ok(recovered, 'and recovered there');
  assert.equal(strikesOn(events).length, 0, 'pilot behind the wall untouched');
});

// One wall, gap 60 wide, as _writeOutside writes it on this build: two box rows here, one bounding
// disc on base (the doorway closed). Bodies start on the spawn side, the mark on the other.
function doorwayRun(angle) {
  const w = generic([0, 0]);
  const N = [Math.cos(angle), Math.sin(angle)]; // spawn side -> mark side
  const T = [-N[1], N[0]];                      // along the wall
  player(w, N[0] * 300, N[1] * 300);
  const gapHalf = 30, hz = 370, off = gapHalf + hz;
  if (w.out.O_HX) {
    setBox(w, 1, T[0] * -off, T[1] * -off, 6, hz, N[0], N[1]);
    setBox(w, 2, T[0] * off, T[1] * off, 6, hz, N[0], N[1]);
    w.h[L.H_ON] = 3;
  } else {
    setDisc(w, 1, 0, 0, Math.hypot(6, off + hz));
    w.h[L.H_ON] = 2;
  }
  const slots = [];
  for (let k = 0; k < 60; k++) {
    const along = -216 + (k % 12) * 36;
    const back = 150 + Math.floor(k / 12) * 30;
    slots.push(w.call.spawn(1, L.ENEMY, T[0] * along - N[0] * back, T[1] * along - N[1] * back, 0, 0, N[0], N[1]));
  }
  const bodyRad = 12;
  let maxOverlap = 0;
  const overlapOf = (x, z) => {
    const u = x * N[0] + z * N[1];
    const v = x * T[0] + z * T[1];
    let worst = -Infinity;
    for (const vc of [-off, off]) {
      const du = Math.max(Math.abs(u) - 6, 0);
      const dv = Math.max(Math.abs(v - vc) - hz, 0);
      const d = du || dv ? Math.hypot(du, dv) : -Math.min(6 - Math.abs(u), hz - Math.abs(v - vc));
      worst = Math.max(worst, bodyRad - d);
    }
    return worst;
  };
  const crossed = new Set();
  const prevU = new Map(slots.map((i) => [i, -1]));
  for (let s = 0; s < 1200; s++) {
    step(w);
    for (const i of slots) {
      if (!w.mark.CLASS[i]) continue;
      maxOverlap = Math.max(maxOverlap, overlapOf(w.body.X[i], w.body.Z[i]));
      const u = w.body.X[i] * N[0] + w.body.Z[i] * N[1];
      const v = w.body.X[i] * T[0] + w.body.Z[i] * T[1];
      if (prevU.get(i) <= 0 && u > 0 && Math.abs(v) <= gapHalf) crossed.add(i);
      prevU.set(i, u);
    }
  }
  return { through: crossed.size, maxOverlap, wallRadius: Math.hypot(6, hz) };
}

test('a crowd flows through an open doorway (60 bodies, gap 60, mark beyond)', () => {
  const r = doorwayRun(0);
  console.log('doorway: through', r.through, 'max overlap', r.maxOverlap.toFixed(2));
  assert.ok(r.through >= 40, 'at least 40 through in 20 s (got ' + r.through + ')');
  assert.ok(r.maxOverlap <= 0.1 * r.wallRadius, 'none overlapped the wall by over a tenth of its radius');
});

test('the same wall turned: the crowd still flows through the gap', () => {
  const r = doorwayRun(0.6);
  console.log('rotated doorway: through', r.through, 'max overlap', r.maxOverlap.toFixed(2));
  assert.ok(r.through >= 40, 'at least 40 through in 20 s (got ' + r.through + ')');
  assert.ok(r.maxOverlap <= 0.1 * r.wallRadius, 'none overlapped the wall by over a tenth of its radius');
});

test('JS: _writeOutside writes one row per wall primitive, none for a dead piece', () => {
  const stride = 64;
  const names = Object.keys(BL).filter((n) => /^O_(?!COLS)/.test(n));
  const block = new Float32Array(BL.O_COLS * stride);
  const out = Object.fromEntries(names.map((n) => [n, block.subarray(BL[n] * stride, (BL[n] + 1) * stride)]));
  const pilot = { id: 1, type: 'ship', team: 0, alive: true, radius: 6, mass: 400, pos: { x: 0, y: 17, z: 0 }, vel: { x: 0, z: 0 } };
  const prim = (z) => ({ kind: 'obb', id: 'seg', x: 0, z, angleDeg: 0, hx: 0.04, hz: 3.4 });
  const wall = {
    id: 2, type: 'station', team: 0, alive: true, collides: true, rot: 0, radius: 100, mass: 9999,
    pos: { x: 100, y: 0, z: 0 }, vel: { x: 0, z: 0 },
    physicsBody: { dynamic: false, material: 'station', radius: 100,
      collisionProxyManifest: { schemaVersion: 1, id: 'test:door-wall', referenceRadius: 'radius',
        primitives: [prim(-3.7), prim(3.7)] } },
    data: { foundryHallBox: { hx: 4, hz: 710 } },
  };
  const state = { playerId: 1, entities: new Map([[1, pilot], [2, wall]]), entityList: [pilot, wall], entityIndex: null, tick: 0 };
  const table = { world: { out, h: new Uint32Array(BL.H_LEN), caps: { outside: stride } }, origin: { x: 0, z: 0 } };
  battle.state = state;
  battle._outside = [];
  battle._writeOutside(table, state, pilot, pilot);
  assert.equal(table.world.h[BL.H_ON], 3, 'pilot plus two wall primitives (gap 60 at z 0)');
  assert.ok(out.O_HX[1] > 0 && out.O_HX[2] > 0, 'wall rows are boxes');
  assert.ok(Math.abs(out.O_HZ[1] - 340) < 0.01, 'half depth 340 world units');
  assert.equal(out.O_Y[0], 17, 'mark height written to O_Y');
  wall.alive = false;
  battle._writeOutside(table, state, pilot, pilot);
  assert.equal(table.world.h[BL.H_ON], 1, 'a dead piece gives no row: the wall opens');
  wall.alive = true; wall.collides = false;
  battle._writeOutside(table, state, pilot, pilot);
  assert.equal(table.world.h[BL.H_ON], 1, 'a non-colliding piece gives no row either');
});
