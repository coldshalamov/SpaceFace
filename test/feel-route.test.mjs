// The feel clip's pilot, flown against a small stand-in game: a ship that thrusts, turns and brakes,
// keys that arrive late, and a rope that swings what it caught. Nothing here opens the real game.
import assert from 'node:assert/strict';
import test from 'node:test';

import { clipTimes, createPilot, measure, STEPS } from '../scripts/capture-feel-route.mjs';

const TICK = 1 / 60;

function fly({ late = 3, every = 1, change = () => {}, seconds = 200 } = {}) {
  const pilot = createPilot();
  const ship = { x: 0, z: 0, vx: 0, vz: 0, rot: 0 }, bodies = {}, trace = [], presses = [], down = new Set(), coming = [];
  const game = { ship, bodies, rope: null, view: 'overhead', deaf: new Set(), places: true, trouble: null, t: 0 };
  let ids = 0, orbit = null, tick = 0;

  const passing = (body) => {
    const vx = ship.vx - body.vx, vz = ship.vz - body.vz, v = Math.hypot(vx, vz) || 1;
    return ((body.x - ship.x) * vx + (body.z - ship.z) * vz) / v;
  };
  function press(code) {
    if (game.deaf.has(code)) return;
    if (code === 'Backslash') game.view = game.view === 'racing' ? 'overhead' : 'racing';
    if (code !== 'KeyF') return;
    if (game.rope != null) { presses.push({ verb: 'let go', t: game.t }); game.rope = orbit = null; return; }
    const near = Object.values(bodies).sort((a, b) => Math.hypot(a.x - ship.x, a.z - ship.z) - Math.hypot(b.x - ship.x, b.z - ship.z))[0];
    if (!near) return;
    presses.push({ verb: 'catch', t: game.t, off: Math.abs(passing(near)), speed: Math.hypot(ship.vx, ship.vz), course: Math.atan2(ship.vz, ship.vx) });
    game.rope = near.id;
    orbit = { body: near, angle: Math.atan2(near.z - ship.z, near.x - ship.x), line: Math.hypot(near.x - ship.x, near.z - ship.z) };
  }
  function step() {
    const boost = down.has('ShiftLeft'), chase = game.view === 'racing';
    ship.rot += ((down.has('KeyD') ? 1 : 0) - (down.has('KeyA') ? 1 : 0)) * 2.4 * TICK;
    const drive = down.has('KeyW') || chase, speed = Math.hypot(ship.vx, ship.vz);
    if (down.has('KeyX')) {
      const left = Math.max(0, speed - 260 * TICK) / (speed || 1);
      ship.vx *= left; ship.vz *= left;
    } else if (drive) {
      const top = chase ? 130 : boost ? 390 : 195, k = Math.min(1, 3 * TICK);
      ship.vx += (Math.cos(ship.rot) * top - ship.vx) * k; ship.vz += (Math.sin(ship.rot) * top - ship.vz) * k;
    }
    ship.x += ship.vx * TICK; ship.z += ship.vz * TICK;
    if (orbit) {
      const rate = down.has('KeyA') ? -4 : 0, { body } = orbit;
      orbit.angle += rate * TICK;
      const x = ship.x + Math.cos(orbit.angle) * orbit.line, z = ship.z + Math.sin(orbit.angle) * orbit.line;
      body.vx = (x - body.x) / TICK; body.vz = (z - body.z) / TICK; body.x = x; body.z = z;
    } else for (const body of Object.values(bodies)) { body.x += body.vx * TICK; body.z += body.vz * TICK; }
  }

  const wanted = new Set();
  let answer = null, placed = null;
  for (; tick < seconds * 60; tick++) {
    game.t = tick * TICK;
    if (tick % every === 0) {
      change(game, answer);
      answer = pilot.tick({ t: game.t, ship: { ...ship }, rope: game.rope, view: game.view, trouble: game.trouble,
        bodies: Object.fromEntries(Object.entries(bodies).map(([name, b]) => [name, { ...b, drawn: true, inView: true }])) });
      trace.push({ t: game.t, wall: game.t * 1000, scale: 1, step: answer.step, ship: { ...ship },
        bodies: Object.fromEntries(Object.entries(bodies).map(([name, b]) => [name, { ...b }])) });
      if (answer.place) placed = answer.place;
      if (placed && game.places) {
        const { name, x, z } = placed;
        bodies[name] = { id: ++ids, x, z, vx: 0, vz: 0 };
        placed = null;
      }
      for (const code of [...wanted]) if (!answer.keys.has(code)) { wanted.delete(code); coming.push([tick + late, code, false]); }
      for (const code of answer.keys) if (!wanted.has(code)) { wanted.add(code); coming.push([tick + late, code, true]); }
      if (answer.done || answer.error) break;
    }
    while (coming.length && coming[0][0] <= tick) {
      const [, code, on] = coming.shift();
      if (on) { down.add(code); press(code); } else down.delete(code);
    }
    step();
  }
  return { ...answer, seconds: game.t, presses, trace, game, wanted };
}

test('the route is flown in order, in 55 to 80 seconds, and every key comes up', () => {
  const flight = fly();
  assert.equal(flight.error, null);
  assert.equal(flight.done, true);
  assert.deepEqual(flight.notes.filter((n) => n.what === 'start').map((n) => n.step), STEPS.map((s) => s.id));
  assert.ok(flight.seconds >= 55 && flight.seconds <= 80, `${flight.seconds} s`);
  assert.equal(flight.keys.size, 0);
  assert.equal(flight.wanted.size, 0);
  assert.equal(flight.presses.length, 10, 'five catches, five releases');
});

test('F lands within 5 units of the closest approach, whatever the delay on the keys', () => {
  for (const late of [1, 3, 6]) for (const every of [1, 2]) {
    const flight = fly({ late, every });
    assert.equal(flight.error, null, `late ${late}, every ${every}: ${flight.error?.message}`);
    const catches = flight.presses.filter((p) => p.verb === 'catch');
    assert.equal(catches.length, 5);
    for (const { off, speed } of catches) {
      // A key can only answer a picture. At thirty a second the ship covers more than 5 units between two.
      const allowed = every === 1 ? 5 : speed * TICK * every;
      assert.ok(off <= allowed, `late ${late}, every ${every}: ${off.toFixed(1)} units at speed ${speed.toFixed(0)}`);
    }
  }
});

test('every overhead pass runs up the picture, so the load at its closest is on the glass and clear of the panels', () => {
  for (const late of [1, 3, 6]) for (const every of [1, 2]) {
    const flight = fly({ late, every });
    for (const { course } of flight.presses.filter((p) => p.verb === 'catch').slice(0, 4)) {
      assert.ok(Math.sin(course) > 0.95, `late ${late}, every ${every}: the course is ${Math.round(course * 57.3)} degrees`);
    }
  }
});

test('F follows the pass and not a clock: a load that is slow to appear moves the press with it', () => {
  const first = (flight) => flight.presses.find((p) => p.verb === 'catch');
  const plain = fly();
  let since = null;
  const held = fly({ change(game, answer) {
    if (answer?.step === 'crate') since ??= game.t;
    game.places = since != null && game.t - since > 3;
  } });
  assert.equal(held.error, null);
  assert.ok(first(held).t - first(plain).t > 2.5);
  assert.ok(first(held).off <= 5);
});

test('a step that never arrives stops the run, says which and why, and lets every key go', () => {
  const cases = [
    [{ change: (game) => { game.places = false; } }, /Step 6 .*crate.* to appear/],
    [{ change: (game) => game.deaf.add('KeyF') }, /Step 6 .*F was pressed three times/],
    [{ change: (game) => game.deaf.add('Backslash') }, /Step 10 .*Backslash to change the view/],
    [{ change: (game) => { if (game.t > 9) game.trouble = 'the ship is gone'; } }, /^Step \d+: the ship is gone/],
    [{ change: (game, answer) => { if (answer?.step === 'heavy' && game.rope != null && answer.keys.has('KeyA')) game.rope = null; } },
      /Step 7 .*the rope let go of the heavy by itself/],
    [{ change: (game, answer) => { if (answer?.step === 'heavy' && game.rope != null) delete game.bodies.heavy; } },
      /Step 7 .*the heavy is gone from the game/],
  ];
  for (const [options, message] of cases) {
    const flight = fly(options);
    assert.equal(flight.done, false);
    assert.match(flight.error?.message ?? 'no error', message);
    assert.equal(flight.keys.size, 0);
    assert.equal(flight.wanted.size, 0);
  }
});

test('the numbers cover every step and carry the catch and the release', () => {
  const flight = fly();
  const lines = measure(flight.trace, flight.notes);
  assert.deepEqual(lines.map((line) => line.step), STEPS.map((s) => s.id));
  const crate = lines.find((line) => line.step === 'crate');
  assert.ok(crate.laps >= 1.5 && crate.laps < 1.7, `${crate.laps} laps`);
  assert.ok(Math.abs(crate.gameSpeed - 1) < 0.01);
  assert.ok(lines.find((line) => line.step === 'throw').rockMissedBy >= 0);
});

test('the clip keeps the game pace when filming was slow, and keeps slow motion slow', () => {
  // Ten game seconds filmed over twenty wall seconds, then one game second at half speed.
  const at = clipTimes([{ t: 0, wall: 0, scale: 1 }, { t: 10, wall: 20_000, scale: 1 }, { t: 11, wall: 24_000, scale: 0.5 }]);
  assert.equal(at(10_000), 5);
  assert.equal(at(20_000), 10);
  assert.equal(at(24_000), 12);
});
