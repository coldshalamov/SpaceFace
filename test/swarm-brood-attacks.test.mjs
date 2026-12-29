// What each Brood family does to the pilot and to the room, and what the room does back: rules of the old Brood
// engine, held against rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newRoom, family, rowOf, kindOf, DT, L } from './battle-core/broodNew.mjs';

const tells = (r) => r.said(L.E_TELL).length;
const hurtTimes = (r) => r.hurts().length;
const born = (r, id) => r.enemies().filter((i) => r.w.mark.KIND[i] === r.w.mark.KIND[id]).length;

test('a spitter marks where it will land, leading a moving pilot, and the splash is only for standing there', () => {
  const marked = (vz) => {
    const r = newRoom('spitter', { at: [[180, 0]] });
    r.pilot.vz = vz;
    assert.ok(r.until(() => r.phase() === L.WINDUP, 8) < 8);
    return { r, z: r.w.body.TELEZ[r.slots[0]] - r.pilot.z };
  };
  assert.ok(Math.abs(marked(0).z) < 5);
  assert.ok(marked(40).z > 40, 'the mark leads');
  const stand = marked(0).r;
  stand.step(5);
  assert.ok(stand.hurts().some((h) => h.damage === rowOf('spitter').DAMAGE), 'standing on it');
  const gone = marked(0).r;
  gone.pilot.z = 90;
  gone.step(3);
  assert.equal(hurtTimes(gone), 0, 'stepped off it');
});

test("a spitter's splash and pool spare its own flock", () => {
  const r = newRoom('spitter', { at: [[150, 0]] });
  const mite = r.spawn('mite', 0, 0);
  const full = () => r.w.body.HULL[mite];
  r.step();
  const hull = full();
  for (let i = 0; i < 600; i++) {
    r.w.body.X[mite] = r.pilot.x; r.w.body.Z[mite] = r.pilot.z; r.w.body.VX[mite] = r.w.body.VZ[mite] = 0;
    r.step();
  }
  assert.ok(r.hurts().length > 0, 'the splash did land there');
  assert.ok(r.alive(mite) && full() === hull, `${full()} of ${hull}`);
});

test('a charger shows its line, dashes, lands once and recovers; a rock on the pass ends it', () => {
  const r = newRoom('charger', { at: [[180, 0]] });
  assert.ok(r.until(() => r.phase() === L.WINDUP, 6) < 6);
  assert.equal(tells(r), 1);
  r.until(() => r.phase() === L.RECOVER, 3);
  assert.equal(hurtTimes(r), 1, 'once a pass');
  assert.equal(r.said(L.E_STRIKE)[0].b, rowOf('charger').DAMAGE);
  const rock = newRoom('charger', { at: [[180, 0]], rocks: [[90, 0, 12]] });
  rock.step(8);
  assert.ok(!rock.alive(), 'it dies on the stone');
  assert.equal(hurtTimes(rock), 0);
});

test('a leech latches and drags, and scraping a wall sheds it', () => {
  const latched = (opt) => {
    const r = newRoom('leecher', { at: [[60, 0]], ...opt });
    assert.ok(r.until(() => r.phase() === L.LATCHED, 8) < 8);
    return r;
  };
  const r = latched();
  r.pilot.vx = 40;
  r.events.length = 0;
  r.step(0.5);
  assert.ok(r.shoved() > 5, `braked ${r.shoved()}`);
  const wall = latched();
  wall.pilot.vx = 60;
  const n = wall.w.h[L.H_ON];
  wall.w.out.O_X[n] = 18; wall.w.out.O_Z[n] = 0; wall.w.out.O_R[n] = 12; wall.w.out.O_KIND[n] = 4;
  wall.w.h[L.H_ON] = n + 1;
  wall.step(DT * 2);
  assert.ok(!wall.alive());
});

test('three leeches cannot turn the pilot back', () => {
  const r = newRoom('leecher', { at: [[40, 0], [-40, 0], [0, 40], [0, -40], [30, 30]] });
  r.until(() => r.slots.every((i) => r.phase(i) === L.LATCHED), 10);
  r.pilot.vx = 1;
  r.events.length = 0;
  r.step(DT);
  assert.ok(r.shoved() <= 1 + 1e-3, `takes at most the speed there is: ${r.shoved()}`);
});

test('the eel coils with one line, rides a bounded time, whiffs when left, and drops its body when killed', () => {
  const coil = () => {
    const r = newRoom('wake_eel', { at: [[40, 0]] });
    assert.ok(r.until(() => r.phase() === L.WINDUP, 10) < 10);
    return r;
  };
  const r = coil();
  assert.ok(tells(r) === 1 && r.dist() < 30, 'speaks as it closes');
  r.until(() => r.phase() === L.LATCHED, family('wake_eel').wrapS + 1);
  const held = r.until(() => r.phase() !== L.LATCHED, 10);
  assert.ok(held > 1 && held < 3, `rides ${held} s`);
  const whiff = coil();
  whiff.pilot.x = -200;
  whiff.step(DT * 2);
  assert.equal(whiff.phase(), L.IDLE);
  const far = newRoom('wake_eel', { at: [[400, 0]] });
  far.step(1);
  assert.ok(far.phase() === L.IDLE && tells(far) === 0, 'outside its range it never coils');
  const dead = coil();
  dead.kill(L.C_BLAST);
  dead.step(DT);
  assert.ok(!dead.alive());
  assert.ok(dead.said(L.E_BORN).some((e) => e.a === L.PIECE), 'its body is left lying');
});

test('a burrower waits in its rock, warns, then bursts out', () => {
  const r = newRoom('burrower', { at: [[40, 0]], rocks: [[40, 0, 14]] });
  assert.equal(r.phase(), L.BURIED);
  r.until(() => tells(r) === 1, 2);
  assert.equal(r.phase(), L.BURIED, 'the warning comes first');
  const t = r.until(() => r.phase() !== L.BURIED, 3);
  assert.ok(t >= family('burrower').windupS - 2 * DT, `${t}`);
  const out = newRoom('burrower', { at: [[300, 0]], rocks: [[300, 0, 14]] });
  out.step(3);
  assert.ok(out.phase() === L.BURIED && tells(out) === 0, 'out of its range it stays in');
});

test('a mother walks her tide out, and it dies with her', () => {
  const tide = (killAt) => {
    const r = newRoom('brood_mother', { at: [[400, 0]] });
    if (killAt) { r.step(killAt); r.kill(L.C_BLAST); }
    r.step(8);
    return r.said(L.E_BORN).length;
  };
  assert.equal(tide(0), family('brood_mother').birthBudget);
  assert.equal(tide(family('brood_mother').birthEveryS + 2 * DT), 1, 'the unspent rest never comes');
});

test('the poxsac births on her own beat, speaks once, and only a blast stops her', () => {
  const r = newRoom('poxsac', { at: [[400, 0]] });
  for (const cause of [L.C_SHOT, L.C_CRASH]) r.kill(cause);
  r.step(family('poxsac').birthBudget * family('poxsac').birthEveryS + 2);
  assert.ok(r.alive(), 'guns and walls ping off');
  assert.equal(r.said(L.E_BORN).length, family('poxsac').birthBudget);
  assert.equal(tells(r), 1);
  r.kill(L.C_BLAST); r.step();
  assert.ok(!r.alive());
});

test('the mirebulb brakes the pilot, then its fuse pops it', () => {
  const r = newRoom('mirebulb', { at: [[40, 0]] });
  r.pilot.vx = 60;
  r.step(0.5);
  assert.ok(r.shoved() > 5, 'the drag bites');
  r.pilot.vx = 0;
  r.step(family('mirebulb').primeS + 1);
  assert.ok(!r.alive() && r.said(L.E_BLAST).length === 1);
});

test('the egg only cracks under mass, and lets out its three', () => {
  const r = newRoom('clutchstone', { at: [[300, 0]] });
  r.kill(L.C_SHOT); r.kill(L.C_BLAST); r.step();
  assert.ok(r.alive());
  r.kill(L.C_CRASH); r.step();
  assert.ok(!r.alive());
  assert.equal(r.enemies().length, 3);
});

test('a warning is spoken once per wind-up; the mite and the armoured say nothing', () => {
  for (const id of ['mite', 'glassback', 'keelback']) {
    const r = newRoom(id, { at: [[150, 0]] });
    r.step(8);
    assert.equal(tells(r), 0, id);
  }
  const lantern = newRoom('lantern_cyst', { at: [[60, 0]] });
  lantern.until(() => tells(lantern) === 1, 3);
  lantern.pilot.x = -300;
  lantern.step(0.2);
  assert.equal(lantern.phase(), L.IDLE, 'called off when left');
  lantern.pilot.x = lantern.w.body.X[lantern.slots[0]] - 50;
  lantern.until(() => tells(lantern) === 2, 3);
  assert.equal(tells(lantern), 2, 'a fresh approach arms it again');
});

test('formation drones fly six seats as one squad, whatever was born between them, and peel into dives', () => {
  const spread = (tagged) => {
    const r = newRoom(null);
    const squad = [];
    for (let n = 0; n < 6; n++) {
      const i = r.spawn('formation_drone', 300 + n * 8, 0);
      if (tagged) r.w.mark.SQUAD[i] = n + 1;
      squad.push(i);
      for (let m = 0; m < 4; m++) r.spawn('mite', -600, n * 20 + m * 5);
    }
    r.step(3);
    const xs = squad.map((i) => r.w.body.X[i]), zs = squad.map((i) => r.w.body.Z[i]);
    return Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
  };
  const together = spread(true);
  assert.ok(together < 70, `one squad is ${together.toFixed(0)} wu across`);
  assert.ok(spread(false) > together * 1.5, 'by birth order alone they split');
  const dive = newRoom('formation_drone', { at: [[120, 0]] });
  assert.ok(dive.until(() => dive.phase() === L.STRIKE, 20) < 20);
});

test('a planted sentry stays put and eats a shot that would have flown past', () => {
  const r = newRoom('magnet_sentry', { at: [[100, 0]] });
  r.step(2);
  assert.ok(r.w.body.X[r.slots[0]] === 100 && r.speed() === 0);
  const hull = () => r.w.body.HULL[r.slots[0]];
  const shot = (z) => {
    const q = r.w.shot, s = r.w.h[L.H_QN]++;
    q.Q_X[s] = 40; q.Q_Z[s] = z; q.Q_VX[s] = 300; q.Q_VZ[s] = 0; q.Q_LIFE[s] = 0.5; q.Q_DAMAGE[s] = 5; q.Q_R[s] = 1; q.Q_TEAM[s] = 0;
    r.step(0.5);
  };
  const before = hull();
  shot(family('magnet_sentry').magnetRadius - 4);
  assert.ok(hull() < before);
});

test("a blade holds its cruise and cuts the pilot, then rests", () => {
  const r = newRoom('sawblade', { at: [[60, 0]] });
  r.w.body.VX[r.slots[0]] = -60;
  r.step(3);
  assert.ok(hurtTimes(r) >= 1);
  assert.ok(r.speed() >= family('sawblade').bounceSpeed * 0.9);
  const [a, b] = r.said(L.E_STRIKE);
  if (b) assert.ok(b.t - a.t >= family('sawblade').contactCooldownS - DT);
});

test('a welder takes a remain and makes a body from it', () => {
  const r = newRoom('repair_drone', { at: [[100, 0]] });
  const scrap = r.spawn('remain:scrap_plate', 106, 0);
  r.until(() => r.enemies().length === 2, 12);
  assert.ok(!r.alive(scrap));
  assert.deepEqual(r.enemies().map((i) => r.w.mark.KIND[i]), [r.w.mark.KIND[r.slots[0]], kindOf('formation_drone')]);
});

test('an assembler with only part of its cluster left spends nothing and makes nothing', () => {
  const r = newRoom('assembler', { at: [[0, -500]] });
  const first = r.spawn('remain:scrap_plate', 6, -500), second = r.spawn('remain:scrap_plate', 12, -500);
  r.until(() => r.w.mark.PHASE[r.slots[0]] === L.WINDUP, 12);
  r.w.mark.FLAGS[second] |= L.FLAG_DEAD;
  r.step(8);
  assert.ok(r.alive(first));
  assert.equal(r.enemies().length, 1);
});

test("a second linker's charge keeps its shield when the first linker dies; a thrown body breaks a beam", () => {
  const r = newRoom('shield_linker', { at: [[100, 0], [100, 300]] });
  const a = r.spawn('mite', 120, 0), b = r.spawn('mite', 120, 300);
  r.step(0.2);
  const shielded = (i) => !!(r.w.mark.FLAGS[i] & L.FLAG_SHIELDED);
  assert.ok(shielded(a) && shielded(b));
  r.kill(L.C_BLAST, r.slots[0]); r.step();
  assert.ok(!shielded(a) && shielded(b));
  const [lx, mx] = [r.w.body.X[r.slots[1]], r.w.body.X[b]], mz = (r.w.body.Z[r.slots[1]] + r.w.body.Z[b]) / 2;
  const n = r.w.h[L.H_ON];
  r.w.out.O_X[n] = (lx + mx) / 2; r.w.out.O_Z[n] = mz; r.w.out.O_R[n] = 4; r.w.out.O_VX[n] = 0; r.w.out.O_VZ[n] = 90; r.w.out.O_KIND[n] = 3; r.w.out.O_INVM[n] = 0.05;
  r.w.h[L.H_ON] = n + 1;
  r.step(DT);
  assert.ok(!shielded(b));
});

test('a body steering into still stone slides along it; thrown at it, it dies unpaid unless the pilot threw it', () => {
  const r = newRoom('mite', { at: [[120, 0]], rocks: [[60, 0, 18]] });
  r.step(8);
  assert.ok(r.alive(), 'finds its way round');
  const slam = (credit) => {
    const s = newRoom('mite', { at: [[100, 0]], rocks: [[60, 0, 18]] });
    s.w.call.push(s.slots[0], -200, 0, 1, credit);
    s.step(0.5);
    return s.said(L.E_DIED)[0];
  };
  assert.equal(slam(0).b, 0);
  assert.equal(slam(5).b, 1);
});

test('parked, the pilot spares the flock; a slow cruise through it pays nothing', () => {
  const run = (vx) => {
    const r = newRoom('mite', { at: [[0, 6]] });
    r.w.out.O_PLOUGH[0] = 28; r.w.out.O_PLOUGHHULL[0] = 0; r.w.out.O_RAM[0] = 0; r.w.out.O_CREDIT[0] = 0;
    r.pilot.vx = vx;
    r.step(DT * 3);
    return r.said(L.E_DIED);
  };
  assert.equal(run(0).length, 0);
  assert.ok(run(60).every((e) => e.b === 0));
});

test('every family leaves what its data says, where it fell, or nothing', () => {
  const leavers = ['mite', 'spitter', 'charger', 'leecher', 'glassback', 'wake_eel', 'burrower', 'sawblade', 'beam_turret'];
  for (const id of [...leavers, 'spore_drift', 'ashwisp', 'undertow', 'bellows', 'lantern_cyst']) {
    const r = newRoom(id, { at: [[300, 0]], rocks: id === 'burrower' ? [[300, 0, 14]] : [] });
    if (id === 'burrower') r.w.mark.PHASE[r.slots[0]] = L.IDLE;
    r.w.body.VX[r.slots[0]] = 0;
    r.kill(id === 'glassback' ? L.C_CRASH : L.C_BLAST);
    r.events.length = 0;
    r.step();
    const pieces = r.said(L.E_BORN).filter((e) => e.a === L.PIECE);
    assert.equal(pieces.length, leavers.includes(id) ? 1 : 0, id);
    assert.equal(!!family(id).remains, leavers.includes(id), `${id} data`);
    if (pieces.length) assert.ok(Math.abs(pieces[0].x - 300) < 20, `${id} where it fell`);
    const again = r.said(L.E_BORN).length;
    r.step(0.5);
    assert.equal(r.said(L.E_BORN).length, again, `${id} only once`);
  }
});

test('the same seed flies the same, a different seed differently', () => {
  const run = (seed) => {
    const r = newRoom(null, { seed });
    const all = ['mite', 'mite', 'spitter', 'charger', 'brood_mother'].map((id, n) => r.spawn(id, 200 + n * 9, n * 30));
    r.step(10);
    return all.map((i) => [r.w.body.X[i], r.w.body.Z[i]]);
  };
  assert.deepEqual(run(5), run(5));
  assert.notDeepEqual(run(5), run(6));
});

test('nothing warns in its first moment on the field', () => {
  for (const id of ['spitter', 'charger', 'wake_eel']) {
    const r = newRoom(id, { at: [[40, 0]] });
    r.step(1.2);
    assert.equal(tells(r), 0, `${id} warned on arrival`);
    r.step(3);
    assert.ok(tells(r) > 0, `${id} never warned`);
  }
});

test('the families that bite without a lane still say so: fuses, grips and drags', () => {
  for (const id of ['lantern_cyst', 'remora', 'ashwisp', 'spore_drift', 'undertow', 'mirebulb']) {
    assert.ok(family(id).telegraph?.line, `${id} has a line`);
    const r = newRoom(id, { at: [[30, 0]] });
    if (id === 'spore_drift' || id === 'undertow') {
      // The drags tell when they cling, and they cling only to a moving hull (their law in both engines):
      // parked, they drift in to their ring; the pilot then flies, and the bite speaks.
      r.step(3);
      r.pilot.vx = 40;
      r.step(3);
    } else r.step(6);
    assert.ok(tells(r) > 0, `${id} said nothing`);
  }
});

test('scraping a wall sheds a coiled eel too', () => {
  const r = newRoom('wake_eel', { at: [[40, 0]] });
  assert.ok(r.until(() => r.phase() === L.LATCHED, 14) < 14);
  r.pilot.vx = 60;
  const n = r.w.h[L.H_ON];
  r.w.out.O_X[n] = 18; r.w.out.O_Z[n] = 0; r.w.out.O_R[n] = 12; r.w.out.O_KIND[n] = 4;
  r.w.h[L.H_ON] = n + 1;
  r.step(DT * 2);
  assert.ok(!r.alive());
});

test('a link killed in the middle of the Tendril frees the tail to hunt on its own', () => {
  const r = newRoom('tendril', { at: [[120, 0], [140, 0], [160, 0]] });
  const [head, mid, tail] = r.slots, { CHAN, CHANSER, TELEX, TELEZ, X, Z } = r.w.body;
  CHAN[head] = -1; TELEX[head] = 120; TELEZ[head] = 200;
  for (const [i, lead] of [[mid, head], [tail, mid]]) { CHAN[i] = lead + 1; CHANSER[i] = r.w.mark.SERIAL[lead]; }
  r.step(0.5);
  assert.ok(Math.hypot(X[tail] - X[mid], Z[tail] - Z[mid]) < 10, 'it trails its lead');
  r.kill(L.C_CRASH, mid);
  r.step(2 * DT);
  assert.ok(r.alive(head) && r.alive(tail) && !r.alive(mid));
  assert.equal(CHAN[tail], 0);
  const was = r.dist(tail);
  r.step(0.5);
  assert.ok(r.dist(tail) < was - 15, `${was} to ${r.dist(tail)}`);
});
