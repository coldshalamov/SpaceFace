// bt_collide, bt_move, bt_push and bt_reap (was build/M1/proof.mjs). Where M1 had a chase stand-in, bt_think steers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHIP_BY_ID } from '../../src/data/ships.js';
import { SWARM_PLATING_BLADE } from '../../src/data/swarmRanks.js';
import { createHash } from 'node:crypto';
import { open, crowd, rng, digest, checker, spawn, alive, nan, kindRow, L } from './sim.mjs';

const world = () => open();
const SET = { F_BOWL: 26, F_TUMBLE: 1.2, F_SHOVE: 46, F_SPREAD: 140, F_UNCAUSED: 0 };
const scene = (w, n, opts) => { crowd(w, n, opts); for (const [name, v] of Object.entries(SET)) w.f[L[name]] = v; return w; };
/** An empty room: player parked far away, no rocks, no walls unless asked. */
function room(w, { player = [-3000, -3000], walls = null } = {}) {
  scene(w, 0, { rocks: 0 });
  w.out.O_X[0] = player[0]; w.out.O_Z[0] = player[1];
  w.f[L.F_MINX] = walls ? -walls : 0; w.f[L.F_MAXX] = walls ?? 0; w.f[L.F_MINZ] = walls ? -walls : 0; w.f[L.F_MAXZ] = walls ?? 0;
  w.h[L.H_EN] = 0;
  return w;
}
function step(w, visit = () => {}, think = true) {
  w.f[L.F_AIMX] = w.out.O_X[0]; w.f[L.F_AIMZ] = w.out.O_Z[0]; w.f[L.F_AIMVX] = w.out.O_VX[0]; w.f[L.F_AIMVZ] = w.out.O_VZ[0];
  w.call.begin(); w.call.grid(); if (think) w.call.think();
  w.call.collide(); w.call.move(); w.call.reap(); w.call.grid();
  w.drain(visit);
}

// A straight run earns a hit at the blade alone. No boost or general ram
// credit here. A second hit still has to be made by the ship that leaves.
function bladePass({ blade = SHIP_BY_ID.get('ship_mule').signature.blade, mass = 16, speed = 200, dz = 0,
  vx = 0, secondRow = false, bits = 0, ward = false, shielded = false, friendly = false, yaw = 0,
  rolling = true, kick = 0, ram = 0, hull = 10, floor = 0.1 } = {}) {
  const w = room(world(), { player: [0, 0] });
  kindRow(w, 8, { HULL: hull, MASS: mass, RADIUS: 12, BOUNCE: 0.3, CRASHSPEED: 90, CRASHHURT: 0.12, SPEED: 500, BITS: bits });
  for (const [name, v] of Object.entries({ O_KIND: 1, O_INVM: 1 / 12, O_VX: speed, O_RAM: ram, O_CREDIT: ram,
    O_R: 12, O_KICK: kick, O_PLOUGH: ram ? 60 : 0, O_PLOUGHHULL: 100 })) w.out[name][0] = v;
  for (const [name, v] of Object.entries({ F_BOWROW: secondRow ? 2 : 1, F_BLADEMIN: blade.minClosing, F_BLADERUN: +rolling,
    F_BLADEX: Math.cos(yaw), F_BLADEZ: Math.sin(yaw), F_BLADEWIDTH: blade.halfWidth,
    F_BLADECENTRE: blade.centreShare, F_BLADECHEEK: blade.cheekDeg * Math.PI / 180, F_BLADEPEEL: blade.peelDeg * Math.PI / 180,
    F_BLADELIMIT: 1 / (12 * blade.maxMassRatio), F_BLADETHROW: blade.throwMult,
    F_BLADECOST: blade.speedCost / 12, F_BLADEFLOOR: floor })) w.f[L[name]] = v;
  const i = spawn(w, 20, dz, vx, 0, 8);
  w.mark.TEAM[i] = w.out.O_TEAM[0] + (friendly ? 0 : 1);
  if (ward) w.mark.WARD[i] |= 1 << L.C_CRASH;
  if (shielded) w.mark.FLAGS[i] |= L.FLAG_SHIELDED;
  const events = [];
  w.call.grid(); w.call.collide();
  w.drain((type, slot, gen, x, z, a, b, c) => events.push({ type, slot, a, b, c }));
  return { vx: w.body.VX[i], vz: w.body.VZ[i], credit: w.body.CREDIT[i], hull: w.body.HULL[i], tumble: w.body.TUMBLE[i],
    strikes: events.filter(e => e.type === L.E_BLADE), crashes: events.filter(e => e.type === L.E_CRASH),
    extra: events.filter(e => e.type === L.E_PILE || e.type === L.E_RELAY) };
}

test('a full-speed fitted blade throws a live fighter down the lane and peels each cheek outwards', () => {
  for (const opts of [{}, { kick: 40, ram: 1, rolling: false }]) {
    const hit = bladePass(opts);
    assert.deepEqual([hit.vx, hit.vz, hit.hull], [250, 0, 1]);
    assert.ok(hit.credit > 0 && hit.tumble > 0);
    assert.equal(hit.crashes.length, 1);
    assert.deepEqual(hit.strikes.map(e => [e.a, e.b, e.c]), [[0, 250, 16]]);
    assert.equal(hit.extra.length, 0, 'one throw even with Pile Driver on a lethal plough');
  }
  for (const side of [-1, 1]) {
    const hit = bladePass({ dz: 7 * side });
    assert.equal(hit.strikes[0]?.a, side);
    assert.ok(Math.abs(Math.hypot(hit.vx, hit.vz) - 250) < 0.001);
    assert.ok(Math.abs(Math.atan2(hit.vz, hit.vx) * 180 / Math.PI - side * 35) < 0.001);
  }
});

test('a plow with no floor breaks the fighter outright, whatever its hull', () => {
  const hit = bladePass({ hull: 5000, floor: 0 });
  assert.ok(hit.hull <= 0 && hit.credit > 0, `${hit.hull} hull left`);
  assert.equal(hit.strikes.length, 1);
  assert.ok(bladePass({ hull: 5000 }).hull > 0);
});

test('the blade belongs to the pilot nose, with the actual fitted limits and protections', () => {
  for (const miss of [{ secondRow: true }, { speed: 119 }, { vx: 81 }, { vx: -210 }, { mass: 18.01 },
    { yaw: Math.PI / 2 }, { dz: 12, yaw: -0.22 }, { bits: L.B_ROOTED }, { bits: L.B_BROOD }, { friendly: true },
    { ward: true }, { shielded: true }]) {
    const hit = bladePass(miss);
    assert.equal(hit.strikes.length, 0, JSON.stringify(miss));
    assert.equal(hit.credit, 0, 'a rolling miss earns no claim ' + JSON.stringify(miss));
  }
  assert.equal(bladePass({ mass: 18, speed: 120 }).strikes.length, 1);
  assert.equal(bladePass({ vx: 81, rolling: false }).strikes.length, 1, 'a charged blade can scoop a moving ship');
  const plated = { blade: SWARM_PLATING_BLADE, rolling: false, speed: 90 };
  assert.equal(bladePass({ ...plated, mass: 24 }).strikes.length, 1);
  assert.equal(bladePass({ ...plated, mass: 24.01 }).strikes.length, 0);
});

test('a tumbling hull coasts with its jets offline, then brakes and steers again', () => {
  const w = room(world());
  const b = w.body;
  kindRow(w, 1, { DRAG: 3, SPEED: 110, ACCEL: 80 });
  const hull = spawn(w, 0, 0, 80);
  const flying = spawn(w, 0, 100, 80);
  const piece = spawn(w, 0, 200, 80, 0, 1, L.PIECE);
  b.TUMBLE[hull] = b.TUMBLE[piece] = 0.25;
  const chase = () => { b.AX[hull] = -60; w.call.move(); };
  for (let i = 0; i < 12; i++) chase();
  assert.equal(b.VX[hull], 80);
  assert.equal(b.THRUST[hull], 0);
  assert.ok(b.VX[flying] < 50 && b.VX[flying] > 40, 'ordinary coasting still has drag');
  assert.equal(b.VX[piece], b.VX[flying], 'pieces keep their own drag');
  for (let i = 0; i < 6; i++) chase();
  assert.equal(b.TUMBLE[hull], 0);
  assert.ok(b.VX[hull] < 80 && b.THRUST[hull] > 0);
  b.AX[hull] = 0;
  const recovered = b.VX[hull];
  w.call.move();
  assert.ok(b.VX[hull] < recovered);
});

test('Adventure loose-body plough requires inward motion against the light hull', () => {
  const w = world();
  function brush(vx, vz, { ship = 0, owned = false, flung = false, brittle = false, swarm = false,
    tagged = false, kind = 3 } = {}) {
    room(w, { player: [-300, 0] });
    w.f[L.F_UNCAUSED] = swarm ? 0 : 1;
    kindRow(w, 1, { RADIUS: 12, CRASHSPEED: 30, HULL: 16, BITS: brittle ? L.B_BRITTLE : 0 });
    // One unit of overlap. The contact normal is +X, so Z only slides across the hull.
    const i = spawn(w, 71, 0, ship, 0);
    if (tagged) w.body.CREDIT[i] = 4;
    if (flung) { w.body.FLUNG[i] = 1; w.body.CREDIT[i] = 2; }
    w.h[L.H_ON] = 2;
    const rock = { KIND: kind, X: 0, Z: 0, R: 60, VX: vx, VZ: vz, INVM: 1 / 1600, RAM: 1,
      CREDIT: +owned, PLOUGH: 26, PLOUGHHULL: 20 };
    for (const [key, val] of Object.entries(rock)) w.out[`O_${key}`][1] = val;
    w.call.begin(); w.call.grid(); w.call.collide();
    let crashes = 0;
    w.drain(type => { if (type === L.E_CRASH) crashes++; });
    return { hull: w.body.HULL[i], cleared: w.body.X[i] >= 71.99, paid: w.body.CREDIT[i] > 0, crashes };
  }
  const safe = { hull: 16, cleared: true, paid: false, crashes: 0 };
  const kill = { hull: 0, cleared: false, paid: false, crashes: 1 };
  assert.deepEqual(brush(-39, 0), safe, 'rock moving away');
  assert.deepEqual(brush(0, 39), safe, 'tangent');
  assert.deepEqual(brush(39, 0, { ship: 100 }), safe, 'ship pulling away');
  assert.deepEqual(brush(1, 39), safe, 'grazing despite high total speed');
  assert.deepEqual(brush(26, 0), kill, 'head-on at the threshold');
  assert.deepEqual(brush(39, 0), kill, 'hard impact');
  const marked = { ...safe, paid: true };
  assert.deepEqual(brush(0, 39, { tagged: true }), marked, 'a previous hit does not turn a graze into a crush');
  assert.deepEqual(brush(-39, 0, { tagged: true }), marked, 'the rock is leaving a wounded hull');
  assert.deepEqual(brush(-39, 0, { flung: true, ship: 100 }), marked, 'separating even after a throw');
  assert.deepEqual(brush(39, 0, { tagged: true }), { ...kill, paid: true }, 'a true follow-up hit still pays');
  assert.deepEqual(brush(0, 39, { kind: 2 }), safe, 'a heavy allied ship slides past');
  assert.deepEqual(brush(39, 0, { kind: 2 }), kill, 'a heavy allied ship hits head-on');
  assert.deepEqual(brush(0, 39, { owned: true }), { ...kill, paid: true }, 'player throw');
  assert.deepEqual(brush(-39, 0, { ship: -100, flung: true }), { ...kill, paid: true }, 'flung ship');
  assert.deepEqual(brush(0, 39, { brittle: true }), kill, 'brittle Brood');
  assert.deepEqual(brush(0, 39, { swarm: true }), kill, 'Swarm contact law');
});

test('a loose chip cannot start a bowling chain in an Adventure raid', () => {
  const w = world();
  function chip({ owned = false, swarm = false } = {}) {
    room(w, { player: [-300, 0] });
    w.f[L.F_UNCAUSED] = swarm ? 0 : 1;
    kindRow(w, 1, { RADIUS: 12, MASS: 16, HULL: 16, CRASHSPEED: 30, CRASHHURT: 0.12 });
    const i = spawn(w, 16, 0);
    w.body.HULL[i] = 1;
    // A one-ton fragment. The host admits a player throw at any mass,
    // but no unclaimed debris below the plough mass.
    w.h[L.H_ON] = 2;
    const piece = { KIND: 3, X: 0, Z: 0, R: 5, VX: 150, VZ: 0, INVM: 1, RAM: 1,
      CREDIT: +owned, PLOUGH: owned ? 26 : 0, PLOUGHHULL: 20 };
    for (const [key, val] of Object.entries(piece)) w.out[`O_${key}`][1] = val;
    w.call.begin(); w.call.grid(); w.call.collide();
    return { hull: w.body.HULL[i], tumble: w.body.TUMBLE[i], vx: w.body.VX[i], paid: w.body.CREDIT[i] > 0 };
  }
  const loose = chip();
  assert.equal(loose.hull, 1, 'an ordinary chip cannot finish a wounded hull');
  assert.equal(loose.tumble, 0, 'no second-hand ball');
  assert.ok(loose.vx > 0, 'it still transfers momentum');
  const thrown = chip({ owned: true });
  assert.equal(thrown.hull, 0);
  assert.equal(thrown.paid, true, 'a player throw still carries its claim');
  assert.equal(chip({ swarm: true }).hull, 0, 'Swarm keeps its contact law');
});

test('move: collide, move, push, reap', async () => {
const check = checker();
const f1 = (v) => Number(v).toFixed(1);

// ---- 1. the same seed gives the same 3,000 steps with 500 enemies
async function long(seed) {
  const w = scene(world(), 500, { seed, ships: 4 }), R = rng(seed + 1), hash = createHash('sha256');
  const seen = {}; let bad = 0, worstDrop = 0, minEnemies = 1e9;
  for (let t = 0; t < 3000; t++) {
    const a = t / 240;
    w.out.O_X[0] = Math.cos(a) * 400; w.out.O_Z[0] = Math.sin(a) * 400; w.out.O_VX[0] = -Math.sin(a) * 100; w.out.O_VZ[0] = Math.cos(a) * 100;
    w.out.O_CREDIT[0] = 1;
    if (t % 10 === 0) { const live = alive(w); const i = live[(R() * live.length) | 0]; const d = R() * 6.283; w.call.push(i, Math.cos(d) * 600, Math.sin(d) * 600, 1, 4); }
    while (w.h[L.H_ENEMIES] < 500 && w.h[L.H_BLIVE] < 4000) { const d = R() * 6.283, r = 500 + R() * 700; spawn(w, Math.cos(d) * r, Math.sin(d) * r, 0, 0, 1 + ((R() * 7) | 0)); }
    step(w, (...ev) => { seen[ev[0]] = (seen[ev[0]] || 0) + 1; hash.update(new Float32Array(ev)); });
    if (t % 100 === 99 && nan(w)) bad++;
    minEnemies = Math.min(minEnemies, w.h[L.H_ENEMIES]);
  }
  return { state: await digest(w), events: hash.digest('hex').slice(0, 16), seen, bad, minEnemies, drop: w.h[L.H_EDROP] + w.h[L.H_REFUSED] + w.h[L.H_QDROP], nanEnd: nan(w) };
}
{
  const a = await long(7), b = await long(7), c = await long(8);
  check('3,000 steps repeat to the same state and event digest', a.state === b.state && a.events === b.events, `state ${a.state} events ${a.events}`);
  check('another seed gives another digest', a.state !== c.state, c.state);
  check('no NaN, no dropped events, no refused spawns or shots', !a.bad && !a.nanEnd && a.drop === 0, `drop+refused ${a.drop}`);
  check('the long run really exercised it', a.seen[L.E_DIED] > 500 && a.seen[L.E_CRASH] > 500 && a.seen[L.E_SHOVE] > 10,
    `died ${a.seen[L.E_DIED]} crash ${a.seen[L.E_CRASH]} shove ${a.seen[L.E_SHOVE]} born ${a.seen[L.E_BORN]} min enemies ${a.minEnemies}`);
}

// ---- 2. two bodies end apart
for (const [name, gap] of [['two overlapping bodies end apart', 10], ['two bodies on one exact point end apart', 0]]) {
  const w = room(world()), a = spawn(w, 0, 0), b = spawn(w, gap, 0);
  for (let t = 0; t < 30; t++) step(w, undefined, false);
  const d = Math.hypot(w.body.X[a] - w.body.X[b], w.body.Z[a] - w.body.Z[b]);
  check(name, d >= 23.9, `distance ${f1(d)} of 24`);
}

// ---- 3. momentum and bounce in a light-light hit (collide alone: drag and caps would hide an error)
{
  const w = room(world()); kindRow(w, 2, { MASS: 48, BOUNCE: 0.3, CRASHSPEED: 1e9 }); kindRow(w, 1, { MASS: 16, BOUNCE: 0.3, CRASHSPEED: 1e9 });
  const a = spawn(w, 0, 0, 100, 10, 1), b = spawn(w, 20, 4, -40, -5, 2);
  const mom = () => [a, b].reduce((s, i) => [s[0] + w.body.VX[i] / w.body.INVM[i], s[1] + w.body.VZ[i] / w.body.INVM[i]], [0, 0]);
  const rel = () => { const nx = w.body.X[b] - w.body.X[a], nz = w.body.Z[b] - w.body.Z[a], d = Math.hypot(nx, nz); return ((w.body.VX[b] - w.body.VX[a]) * nx + (w.body.VZ[b] - w.body.VZ[a]) * nz) / d; };
  const m0 = mom(), r0 = rel(); w.call.grid(); w.call.collide(); const m1 = mom(), r1 = rel();
  check('light-light bounce keeps momentum', Math.abs(m1[0] - m0[0]) < 0.01 && Math.abs(m1[1] - m0[1]) < 0.01, `before ${f1(m0[0])},${f1(m0[1])} after ${f1(m1[0])},${f1(m1[1])}`);
  check('and parts them at the bounce share of the closing speed', r0 < 0 && Math.abs(r1 + 0.3 * r0) < 0.5, `closing ${f1(-r0)} parting ${f1(r1)}`);
}

// ---- 4. 500 piled on one point spread out inside 3 seconds
{
  const w = room(world());
  for (let i = 0; i < 500; i++) spawn(w, 0, 0, 0, 0, 1 + (i % 7));
  let top = 0, hurts = 0;
  for (let t = 0; t < 180; t++) { step(w, (type) => { if (type === L.E_HURT) hurts++; }, false); for (const i of alive(w)) top = Math.max(top, Math.hypot(w.body.VX[i], w.body.VZ[i])); }
  const live = alive(w); let worst = 0, over = 0, reach = 0;
  for (const i of live) { reach = Math.max(reach, Math.hypot(w.body.X[i], w.body.Z[i])); for (const j of live) if (j > i) { const o = 24 - Math.hypot(w.body.X[i] - w.body.X[j], w.body.Z[i] - w.body.Z[j]); if (o > worst) worst = o; if (o > 6) over++; } }
  check('500 on one point spread out inside 3 s', live.length === 500 && !nan(w) && worst < 6, `worst overlap ${f1(worst)} of 24, pairs over 6: ${over}, pile radius ${f1(reach)}`);
  check('the pile never exceeds the speed cap and hurts nobody', top <= 140 * L.TOP + 1 && hurts === 0, `top speed ${f1(top)} hurts ${hurts}`);
}

{
  // The same pile with the chase on, so the speed cap has speeds to cap.
  const w = room(world(), { player: [2000, 0] });
  for (let i = 0; i < 500; i++) spawn(w, 0, 0, 0, 0, 1 + (i % 7));
  let top = 0;
  for (let t = 0; t < 180; t++) { step(w); for (const i of alive(w)) if (w.mark.CLASS[i] === L.ENEMY) top = Math.max(top, Math.hypot(w.body.VX[i], w.body.VZ[i])); }
  check('a chasing pile stays under the cap with no NaN', !nan(w) && top > 100 && top <= 140 * L.TOP + 0.01, `top speed ${f1(top)}`);
}

// ---- 5. a body flung at 600 into a pack
function bowl(credit) {
  const w = room(world());
  const ball = spawn(w, -80, 0);
  for (let i = 0; i < 6; i++) for (let j = -3; j <= 3; j++) spawn(w, i * 25, j * 25 + (i % 2) * 6);
  w.call.push(ball, 600, 0, 1, credit);
  const died = new Set(), tumbled = new Set(); let paid = 0, unpaid = 0;
  for (let t = 0; t < 90; t++) step(w, (type, slot, gen, x, z, a, b, c) => {
    if (type === L.E_CRASH && slot !== ball) tumbled.add(`${slot}:${gen}`);
    if (type !== L.E_DIED || c !== 1) return; // enemies only (kind 1): wreck pieces die too and must not pad the count
    if (slot !== ball) died.add(`${slot}:${gen}`);
    b ? paid++ : unpaid++;
  }, false);
  return { died: died.size, tumbled: tumbled.size, paid, unpaid, ballDead: w.mark.CLASS[ball] !== L.ENEMY };
}
{
  const r = bowl(4), n = bowl(0);
  check('a body flung at 600 into a pack kills or tumbles several and lives', r.tumbled >= 4 && r.died >= 2 && !r.ballDead, `tumbled ${r.tumbled} died ${r.died} of 42; thrower ${r.ballDead ? 'died' : 'lived'}`);
  check('every death from the throw is credited', r.unpaid === 0 && r.paid >= 2, `credited ${r.paid} uncredited ${r.unpaid}`);
  check('an unowned throw credits nothing', n.paid === 0 && n.unpaid >= 1, `credited ${n.paid} uncredited ${n.unpaid}`);
}

// ---- 6. the claim passes along a chain: C is only ever touched by B
{
  const w = room(world()); kindRow(w, 8, { HULL: 1000, MASS: 16, RADIUS: 12, BOUNCE: 0.3, CRASHSPEED: 90, CRASHHURT: 0.12, SPEED: 120 });
  const a = spawn(w, -30, 0, 0, 0, 8), b = spawn(w, 0, 0, 0, 0, 8), c = spawn(w, 200, 0, 0, 0, 8);
  w.call.push(a, 600, 0, 1, 4);
  let freed = false, cHurt = 0;
  for (let t = 0; t < 90; t++) { step(w, (type, slot) => { if (type === L.E_HURT && slot === c) cHurt++; }, false); if (!freed && w.body.VX[b] > 100) { w.call.free(a); freed = true; } }
  check('credit and the tumble reach a second-hand victim', freed && cHurt > 0 && w.body.CREDIT[c] > 0 && w.body.HULL[c] < 1000, `C credit ${f1(w.body.CREDIT[c])} hull lost ${f1(1000 - w.body.HULL[c])}`);
}

{
  // Nobody's throw still bowls on; and the player's wreckage is ammunition.
  const w = room(world()); kindRow(w, 8, { HULL: 1000, MASS: 16, RADIUS: 12, BOUNCE: 0.3, CRASHSPEED: 90, CRASHHURT: 0.12, SPEED: 120 });
  const a = spawn(w, -30, 0, 0, 0, 8), b = spawn(w, 0, 0, 0, 0, 8), c = spawn(w, 200, 0, 0, 0, 8);
  w.call.push(a, 600, 0, 1, 0);
  let freed = false;
  for (let t = 0; t < 90; t++) { step(w, undefined, false); if (!freed && w.body.VX[b] > 100) { w.call.free(a); freed = true; } }
  check('an unowned tumbling body hits a second victim, with no credit', freed && w.body.HULL[c] < 1000 && w.body.CREDIT[c] === 0, `C hull lost ${f1(1000 - w.body.HULL[c])}`);
  const shard = (credit) => { const v = room(world()); const s = spawn(v, 0, 0, 200, 0, 9, L.PIECE), e = spawn(v, 16, 0, 0, 0, 1); v.body.CREDIT[s] = credit; v.call.grid(); v.call.collide(); return { lost: 16 - v.body.HULL[e], credit: v.body.CREDIT[e] }; };
  const owned = shard(4), dead = shard(0);
  check('a credited wreck piece at speed hurts an enemy and passes the credit', owned.lost > 0 && owned.credit > 0 && dead.lost === 0, `owned ${f1(owned.lost)} unowned ${dead.lost}`);
}

// ---- 7. a wall slam hurts
{
  const w = room(world(), { walls: 500 }), a = spawn(w, 450, 0); w.call.push(a, 400, 0, 1, 2);
  let crash, hull = w.body.HULL[a], paid = -1;
  for (let t = 0; t < 20; t++) step(w, (type, slot, gen, x, z, p, q, r) => { if (type === L.E_CRASH && !crash) crash = { a: p, closing: q, lost: r }; if (type === L.E_DIED && slot === a) paid = q; }, false);
  check('a wall slam hurts, tells E_CRASH against -1 and kills the small', crash && crash.a === -1 && crash.lost >= hull - 0.1 && paid === 1, crash ? `closing ${f1(crash.closing)} lost ${f1(crash.lost)} of ${hull}` : 'no crash');
  const v = room(world(), { walls: 500 }), s = spawn(v, 470, 0, 80, 0); let n = 0;
  for (let t = 0; t < 40; t++) step(v, (type) => { if (type === L.E_CRASH) n++; }, false);
  check('a gentle touch on a wall does not, and keeps the body inside', n === 0 && v.body.X[s] <= 488.01, `x ${f1(v.body.X[s])}`);
}

// ---- 8. reap: dead rows told once, pieces carry momentum, births before frees
{
  const w = room(world()), ids = [];
  for (let i = 0; i < 100; i++) ids.push(spawn(w, i * 60, 0, 50, 20));
  step(w, undefined, false);
  for (const i of ids) { w.body.HULL[i] = 0; w.mark.FLAGS[i] = L.FLAG_DEAD; w.mark.CAUSE[i] = L.C_SHOT; w.body.CREDIT[i] = i % 2; }
  w.mark.CAUSE[ids[0]] = L.C_CLEAR;
  const told = new Map(); let born = 0, rightCause = 0;
  const visit = (type, slot, gen, x, z, a, b, c) => { if (type === L.E_DIED) { told.set(`${slot}:${gen}`, (told.get(`${slot}:${gen}`) || 0) + 1); if (a === L.C_SHOT && c === 1) rightCause++; if (b === 1 && !(slot % 2)) rightCause -= 1000; } if (type === L.E_BORN) born++; };
  w.call.reap(); w.drain(visit);
  const pieces = alive(w);
  const meanV = pieces.reduce((s, i) => [s[0] + w.body.VX[i] / pieces.length, s[1] + w.body.VZ[i] / pieces.length], [0, 0]);
  const owned = pieces.filter((i) => w.body.CREDIT[i] > 0).length;
  check('each dead row told once with cause and kind', told.size === 100 && [...told.values()].every((v) => v === 1) && rightCause === 99, `told ${told.size} right cause ${rightCause}`);
  check('three pieces each, none for a room clear, rows given back', born === 297 && pieces.length === 297 && ids.every((i) => !pieces.includes(i)) && w.h[L.H_ENEMIES] === 0 && w.h[L.H_BLIVE] === 297, `born ${born} live ${w.h[L.H_BLIVE]}`);
  check('pieces carry the body\'s momentum and claim', Math.abs(meanV[0] - 50 * Math.exp(-0.4 / 60)) < 20 && Math.abs(meanV[1] - 20) < 20 && owned === 150, `mean v ${f1(meanV[0])},${f1(meanV[1])} owned ${owned}`);
  told.clear(); born = 0;
  for (let t = 0; t < 60 * 8; t++) step(w, visit, false);
  check('pieces that run out are told once, make nothing and leave', told.size === 297 && [...told.values()].every((v) => v === 1) && born === 0 && w.h[L.H_BLIVE] === 0, `told ${told.size} born ${born} live ${w.h[L.H_BLIVE]}`);
  // A new piece that lands in a freed row must be told as born and survive the reap that made it.
  const v = room(world()), x = spawn(v, 0, 0), y = spawn(v, 100, 0); v.call.free(x);
  v.mark.FLAGS[y] = L.FLAG_DEAD; v.mark.CAUSE[y] = L.C_SHOT; kindRow(v, 9, { LIFE: 0 }); v.call.reap();
  check('a newborn in a low free row is not buried by the pass that made it', alive(v).length === 3 && alive(v).includes(x), `live ${alive(v).length}`);
}

// ---- 9. the player: never pinned, never launched
// The real mind holds a ring and rarely presses a parked pilot, so the cap is also proved under a forced rush: every
// body thrusting straight at the pilot, which is worse than anything bt_think does.
function rush(w) {
  for (const i of alive(w)) { if (w.mark.CLASS[i] !== L.ENEMY) continue; const dx = w.out.O_X[0] - w.body.X[i], dz = w.out.O_Z[0] - w.body.Z[i], d = Math.hypot(dx, dz) || 1, a = w.k[w.mark.KIND[i] * L.K_W + L.K_ACCEL]; w.body.AX[i] = dx / d * a; w.body.AZ[i] = dz / d * a; }
}
function pressed(thrust, swarm, forced = false) {
  const w = room(world(), { player: [0, 0] }); w.out.O_INVM[0] = 1 / 400;
  if (swarm) for (let i = 0; i < 300; i++) { const a = i * 2.4, r = 30 + Math.sqrt(i) * 14; spawn(w, Math.cos(a) * r, Math.sin(a) * r, 0, 0, 1); }
  let vx = 0, vz = 0, top = 0, most = 0, out = -1, shoves = 0;
  for (let t = 0; t < 600; t++) {
    w.out.O_VX[0] = vx; w.out.O_VZ[0] = vz;
    if (forced) rush(w);
    step(w, (type, s, g, x, z, a, jx, jz) => { if (type === L.E_SHOVE && a === 0) { const dv = Math.hypot(jx, jz) / 400; most = Math.max(most, dv); vx += jx / 400; vz += jz / 400; shoves++; } }, !forced);
    vx = Math.min(vx + thrust / 60, 150); w.out.O_X[0] += vx / 60; w.out.O_Z[0] += vz / 60;
    top = Math.max(top, Math.hypot(vx, vz)); if (out < 0 && w.out.O_X[0] >= 600) out = (t + 1) / 60;
  }
  return { top, most, out, shoves, x: w.out.O_X[0] };
}
{
  const rest = pressed(0, true, true), go = pressed(124, true, true), free = pressed(124, false), cap = SET.F_SHOVE / 60;
  const calm = pressed(0, true), pass = pressed(124, true);
  check('with the real mind: capped, not launched, not pinned', calm.most <= cap + 1e-4 && pass.most <= cap + 1e-4 && calm.top < 60 && pass.out > 0 && pass.out < free.out + 2.5, `rest ${f1(calm.top)} u/s, 600 units in ${pass.out.toFixed(2)} s`);
  check('the shove on the player is capped per step', rest.shoves > 0 && rest.most <= cap + 1e-4 && go.most <= cap + 1e-4, `most ${go.most.toFixed(3)} cap ${cap.toFixed(3)} shoves ${rest.shoves}/${go.shoves}`);
  check('a swarm cannot launch a resting player', rest.top < 60, `top speed ${f1(rest.top)} in 10 s`);
  check('a swarm cannot pin a thrusting player', go.out > 0 && go.out < free.out + 2.5, `600 units in ${go.out.toFixed(2)} s, ${free.out.toFixed(2)} s with nobody there`);
}

{
  // One side only, all at once: the case where hits do not cancel each other out.
  const w = room(world(), { player: [0, 0] }); w.out.O_INVM[0] = 1 / 400;
  for (let i = 0; i < 10; i++) for (let j = -5; j <= 5; j++) w.call.push(spawn(w, -40 - i * 25, j * 25), 600, 0, 1, 0);
  let vx = 0;
  for (let t = 0; t < 60; t++) { w.out.O_VX[0] = vx; step(w, (type, s, g, x, z, a, jx) => { if (type === L.E_SHOVE && a === 0) vx += jx / 400; }, false); }
  check('a charge from one side cannot launch the player', vx > 0 && vx <= SET.F_SHOVE + 0.01, `speed ${f1(vx)} after 110 bodies at 600`);
}

{
  // The crowd by itself, ten seconds of chasing a parked player: nobody may die of it.
  const w = scene(world(), 500); let died = 0, hurt = 0;
  for (let t = 0; t < 600; t++) step(w, (type) => { if (type === L.E_DIED) died++; if (type === L.E_HURT) hurt++; });
  check('an unprovoked chasing crowd does not hurt itself', died === 0 && hurt === 0 && w.h[L.H_ENEMIES] === 500, `died ${died} hurts ${hurt}`);
}

// ---- 10. outside bodies: ramming, thrown rocks, gentle contact, fixed rock, shove without moving them
function meet({ bowRow = 0, sideways = 0, protectedHull = false, friendly = false, kind = 1, invm = 1 / 400, speed = 0, ram = 1, credit = 0, mite = 0, radius = 12, flung = 0, uncaused = 0, bits = 0 }) {
  const w = room(world(), { player: [0, 0] }); kindRow(w, 8, { HULL: 1000, MASS: 16, RADIUS: 12, BOUNCE: 0.3, CRASHSPEED: 90, CRASHHURT: 0.12, SPEED: 500, BITS: bits });
  Object.entries({ O_KIND: kind, O_INVM: invm, O_VX: speed, O_RAM: ram, O_CREDIT: credit, O_R: radius }).forEach(([n, v]) => { w.out[n][0] = v; });
  w.f[L.F_BOWROW] = bowRow;
  w.out.O_VZ[0] = sideways;
  const i = spawn(w, radius + 11, 0, mite, 0, 8);
  if (bowRow) w.mark.TEAM[i] = friendly ? w.out.O_TEAM[0] : w.out.O_TEAM[0] + 1;
  if (protectedHull) w.mark.FLAGS[i] |= L.FLAG_SHIELDED;
  w.body.FLUNG[i] = flung; w.f[L.F_UNCAUSED] = uncaused; let shove = null, shoves = 0, crash = null;
  w.call.grid(); w.call.collide(); w.drain((type, s, g, x, z, a, b, c) => { if (type === L.E_SHOVE) { shove = { a, b, c }; shoves++; } if (type === L.E_CRASH) crash = { a, b, c }; });
  return { lost: 1000 - w.body.HULL[i], shove, shoves, crash, x: w.body.X[i], vx: w.body.VX[i], credit: w.body.CREDIT[i], tumble: w.body.TUMBLE[i], moved: w.out.O_X[0] };
}
{
  const straight = { speed: 200, credit: 1, invm: 1 / 20 };
  const before = meet(straight), carried = meet({ ...straight, bowRow: 1 });
  check('the pilot carries through a fighter and bowls it ahead without double damage',
    before.shoves === 1 && carried.shoves === 0 && carried.vx > straight.speed && carried.vx > before.vx
    && carried.lost === before.lost && carried.lost > 0 && carried.tumble > 0 && carried.credit > 0,
    JSON.stringify({ before, carried }));
  for (const override of [{ invm: 1 / 10 }, { bowRow: 2 }, { speed: 89 }, { sideways: 300 },
    { kind: 2 }, { friendly: true }, { protectedHull: true }, { credit: 0 }, { mite: -220 }, { bits: L.B_ROOTED }]) {
    const stopped = meet({ ...straight, bowRow: 1, ...override });
    check('no carry on ' + JSON.stringify(override), stopped.shoves === 1, JSON.stringify(stopped));
  }
  const one = meet({ speed: 200, ram: 1, credit: 1 }), two = meet({ speed: 200, ram: 2, credit: 1 });
  check('a player ram hurts and O_RAM multiplies it', one.lost > 20 && Math.abs(two.lost - 2 * one.lost) < 0.01 && one.crash?.a === 0, `ram 1 ${f1(one.lost)} ram 2 ${f1(two.lost)}`);
  check('the light body takes the whole correction, the outside one is not moved', one.x >= 23.99 && one.moved === 0 && one.shove?.a === 0 && one.shove.b < 0, `mite x ${f1(one.x)} impulse ${f1(one.shove?.b)}`);
  const ship = { kind: 2, invm: 1 / 60, mite: -200 }, shoved = meet({ ...ship, ram: 1 }), holding = meet({ ...ship, ram: 0 });
  check('a ship flying with the swarm is not moved by it and still sends it off', shoved.shoves === 1 && holding.shoves === 0 && holding.vx >= 0 && holding.x >= 23.99, `shoves ${shoved.shoves}/${holding.shoves} vx ${f1(holding.vx)}`);
  const light = meet({ mite: -200 }), brood = meet({ mite: -200, bits: L.B_BROOD });
  check('Brood milling round the pilot do not drag him, a light ship does push', light.shoves === 1 && brood.shoves === 0 && brood.vx >= 0, `shoves ${light.shoves}/${brood.shoves}`);
  const drift = meet({ mite: -60 });
  check('drifting gently into a parked player hurts nothing', drift.lost === 0 && drift.tumble === 0 && drift.vx >= 0, `lost ${drift.lost} vx ${f1(drift.vx)}`);
  const self = meet({ mite: -300, credit: 1 }), paidMode = meet({ mite: -300, credit: 1, uncaused: 0.5 });
  check('a mite flying into a parked player breaks nothing, unless the mode says bumps hurt', self.lost === 0 && self.tumble === 0 && !self.crash && paidMode.lost > 0, `free ${self.lost}, at share 0.5 ${f1(paidMode.lost)}`);
  const rock = meet({ kind: 3, invm: 1 / 200, speed: 70, credit: 1, radius: 40 }), idle = meet({ kind: 3, invm: 1 / 200, speed: 70, credit: 0, radius: 40 });
  check('a moving rock bowls below the crash speed; only the player\'s is credited', rock.lost > 0 && rock.credit > 0 && rock.tumble > 1 && idle.lost > 0 && idle.credit === 0, `thrown ${f1(rock.lost)} drifting ${f1(idle.lost)}`);
  const slow = meet({ kind: 3, invm: 1 / 200, speed: 15, radius: 40 }), ram60 = meet({ speed: 60, credit: 1 });
  check('a barely moving rock does nothing; a player ram at 60 hurts and is credited', slow.lost === 0 && ram60.lost > 0 && ram60.credit > 0, `slow ${slow.lost} ram60 ${f1(ram60.lost)}`);
  const wall = meet({ kind: 4, invm: 0, mite: -300, radius: 80, flung: 1 });
  check('a big fixed rock (big list) hurts, reflects and is never shoved', wall.lost > 0 && wall.vx > 0 && wall.shoves === 0 && wall.x >= 91.99, `lost ${f1(wall.lost)} vx ${f1(wall.vx)}`);
}
{
  const w = room(world(), { player: [0, 0] }), a = spawn(w, 5, 0); w.mark.PHASE[a] = L.LATCHED; w.call.grid(); w.call.collide();
  check('something latched on the player is not pushed off it', w.body.X[a] === 5, `x ${w.body.X[a]}`);
}

{
  // A ram into nine mites all touching at once: the two sides must be hurt alike and none may be skipped.
  const w = room(world(), { player: [0, 0] }); w.out.O_INVM[0] = 1 / 40; w.out.O_VX[0] = 200; w.out.O_CREDIT[0] = 1; w.out.O_RAM[0] = 1; w.out.O_R[0] = 60;
  const ids = [-4, -3, -2, -1, 0, 1, 2, 3, 4].map((k) => { const a = k * 25 / 71.5; return spawn(w, 71.5 * Math.cos(a), 71.5 * Math.sin(a)); });
  w.call.grid(); w.call.collide();
  const lost = ids.map((i) => 16 - w.body.HULL[i]), skew = Math.max(...lost.map((v, i) => Math.abs(v - lost[8 - i])));
  check('a ram hurts everything it meets, not just the first few in grid order', lost.every((v) => v > 0) && skew < 0.1, `hull lost ${lost.map((v) => v.toFixed(0)).join()}`);
  const s = room(world(), { player: [0, 0] }); s.out.O_INVM[0] = 1 / 400; s.out.O_VX[0] = 200; s.out.O_CREDIT[0] = 1; s.out.O_RAM[0] = 1;
  const g = spawn(s, 23, 0); s.mark.FLAGS[g] = L.FLAG_SHIELDED; s.call.grid(); s.call.collide();
  check('a shielded body knocked by a ram is still the player\'s ball', s.body.TUMBLE[g] > 1 && s.body.CREDIT[g] > 0 && s.body.HULL[g] === 16, `credit ${f1(s.body.CREDIT[g])}`);
  const d = room(world()), x = spawn(d, 0, 0, 100, 0); d.body.CREDIT[x] = 2; d.mark.FLAGS[x] = L.FLAG_DEAD; d.call.move();
  check('a dead row is left alone by move', d.body.X[x] === 0 && d.body.CREDIT[x] === 2, `x ${d.body.X[x]}`);
}

// ---- 11. move on its own
{
  const w = room(world());
  const walker = spawn(w, 0, 0, 0, 0, 2), flung = spawn(w, 0, 200), dash = spawn(w, 0, 400, 0, 0, 2), cold = spawn(w, 0, 600, 0, 0, 2), flown = spawn(w, 0, 800, 500, 0, 2), turner = spawn(w, 0, 1000), back = spawn(w, 0, 1200), coast = spawn(w, 0, 1400, 100, 0);
  w.call.push(flung, 600, 0, 0.5, 2); w.mark.PHASE[dash] = L.STRIKE; w.mark.FLAGS[flown] = L.FLAG_NOSTEER;
  w.body.SPIN[walker] = 1.7; let ax = 0;
  const drive = () => { for (const i of [walker, dash, cold, flown]) w.body.AX[i] = 5000; w.body.COLD[cold] = 0.5 + 1 / 60; w.body.WISHZ[turner] = 1; w.body.WISHX[turner] = 0; w.body.WISHX[back] = -1; w.body.WISHZ[back] = 0; };
  drive(); w.call.move(); const first = { hx: w.body.HX[turner], hz: w.body.HZ[turner], bx: w.body.HX[back], bz: w.body.HZ[back] };
  for (let t = 0; t < 14; t++) { drive(); w.call.move(); ax += w.body.AX[walker]; }
  const v = (i) => Math.hypot(w.body.VX[i], w.body.VZ[i]);
  check('speed caps: walk, dash, cold, flung and JavaScript-flown', Math.abs(v(walker) - 140 * L.TOP) < 0.01 && Math.abs(v(dash) - 260) < 0.01 && Math.abs(v(cold) - 140 * L.TOP * (0.5 - 1 / 60)) < 0.01 && v(flung) > 540 && v(flown) === 500,
    [walker, dash, cold, flung, flown].map((i) => f1(v(i))).join(' / '));
  check('thrust is zeroed after use and drag slows a coasting body', ax === 0 && v(coast) < 100 && v(coast) > 89, `coast ${f1(v(coast))}`);
  const turned = Math.atan2(first.hz, first.hx);
  check('facing turns at K_TURN and dead astern still turns', Math.abs(turned - 2.4 / 60) < 0.002 && first.bz !== 0 && Math.abs(Math.hypot(first.bx, first.bz) - 1) < 1e-5, `one step ${turned.toFixed(4)} rad`);
  for (let t = 0; t < 120; t++) { drive(); w.call.move(); }
  check('facing arrives and stays unit length', Math.abs(w.body.HZ[turner] - 1) < 1e-6 && Math.abs(w.body.HX[back] + 1) < 1e-6, `hz ${w.body.HZ[turner]}`);
  check('spin wraps 0..1 and countdowns end at zero', w.body.TURNED[walker] >= 0 && w.body.TURNED[walker] < 1 && w.body.TURNED[walker] > 0 && w.body.FLUNG[flung] === 0 && w.body.CREDIT[flung] === 0 && v(flung) <= 120 * L.TOP + 0.01, `turned ${w.body.TURNED[walker].toFixed(3)} flung speed after ${f1(v(flung))}`);
}
assert.deepEqual(check.bad, []);
});
