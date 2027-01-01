import test from 'node:test';
import assert from 'node:assert/strict';
import { enterTare, leaveTare, tickTare } from '../src/features/tare/runtime.js';
import { distance, drive, speed } from '../src/features/tare/bodies.js';
import { hearth, contacts } from '../src/features/tare/well.js';
import { openingQuiet } from '../src/onboarding/openingQuiet.js';

function run(s, frames, input = {}) {
  for (let i = 0; i < frames; i++) tickTare(s, { ...s.state.input, aimWorld: { x: 0, z: -400 }, ...input });
}

function meet() {
  const s = enterTare('well');
  run(s, 100, { moveZ: -1 });
  const start = { ...s.pilot.pos };
  assert.equal(s.guards.filter(g => g.tied).length, 6);
  run(s, 60, { moveZ: -1 });
  assert.ok(distance(start, s.pilot.pos) < 0.01);
  run(s, 1, { shove: true });
  assert.ok(!s.guards.some(g => g.tied));
  return { s, start };
}

test('612 takes the blow on the heel, but can also dodge the drum', () => {
  const { s, start } = meet();
  assert.equal(openingQuiet(s.state), false);
  assert.equal(s.pilot.mass, 1899);
  assert.equal(speed(s.heads[0]).toFixed(1), '25.0');
  run(s, 300);
  const give = distance(start, s.pilot.pos);
  assert.ok(s.fist.impulse > 11000 && give > 0.3 && give < 0.8, String(give));
  assert.equal(speed(s.heads[0]), 0);
  const dodge = meet().s;
  run(dodge, 20, { moveX: 1 });
  run(dodge, 300);
  assert.equal(dodge.fist.impulse, 0);
  assert.equal(dodge.heads[0].pos.y, -3);
});

function tear() {
  const { s } = meet();
  run(s, 300);
  const h = s.heads[0];
  run(s, 1, { aimWorld: h.pos, rope: true });
  for (let i = 1; i <= 3; i++) {
    run(s, 45, { fire: true });
    assert.equal(h.pulls, i);
    assert.equal(h.fixed, i < 3);
    run(s, 30);
  }
  return s;
}

test('forward thrust pays out a fixed catch and a shove moves the arm', () => {
  const { s } = meet();
  run(s,300);
  const h = s.heads[0];
  run(s,1,{rope:true,aimWorld:h.pos});
  const start = s.pilot.pos.z;
  run(s,1,{shove:true,moveZ:-1});
  run(s,20,{moveZ:-1});
  assert.ok(s.pilot.pos.z < start-10);
  assert.ok(h.give > .5);
  assert.ok(h.fixed);
  leaveTare(s);
});

test('three distinct pulls, a full turn at each speed and a pass through a patrol', () => {
  const s = tear(), p = s.pilot, h = s.heads[0];
  let a = -Math.PI / 2;
  for (const v of [90, 140]) {
    for (let frame = 0; frame < 360; frame++) {
      a += v / 70 / 60;
      run(s, 1, { boost: v === 140, brake: true,
        aimWorld: { x: p.pos.x + 100 * Math.cos(a), z: p.pos.z + 100 * Math.sin(a) } });
    }
    assert.ok(Math.abs(speed(h) - v) < 3, String(speed(h)));
    assert.ok(Math.abs(distance(h.pos, p.pos) - 70) < 1);
  }
  const guard = s.guards.find(g => !g.broken);
  const v = speed(h);
  guard.pos.set(h.pos.x + h.vel.x / v * 12, 0, h.pos.z + h.vel.z / v * 12);
  drive(guard, 0, 0);
  contacts(s, 1 / 60);
  assert.ok(guard.broken && speed(h) > v * 0.9);
  assert.ok([...s.state.entities.values()].some(b => b.kind === 'pod'));
  assert.equal(s.lines[0].b, h);
  leaveTare(s);
  assert.equal(s.state.entities.size, 0);
});

test('throw a head, cut the pot, or pile 800 tonnes into the mouth', () => {
  const s = tear();
  run(s, 120, { aimWorld: hearth, brake: true });
  run(s, 1, { rope: true, aimWorld: hearth });
  run(s, 60);
  assert.equal(s.method, 'drain');
  const pot = enterTare('well');
  run(pot, 1, { fire: true, aimWorld: pot.pot.pos });
  run(pot, 90);
  assert.equal(pot.method, 'boil');
  const fill = enterTare('well');
  run(fill, 180, { pull: true, aimWorld: hearth });
  assert.equal(fill.method, 'bury');
  assert.ok(fill.buried >= 800);
});

test('a second knuckle gives two opposed loads and neither line parts during a long swing', () => {
  const s = tear(), [first, other] = s.heads;
  run(s, 1, { aimWorld: other.pos, rope: true });
  for (let n = 0; n < 3; n++) {
    run(s, 36, { fire: true, brake: true });
    run(s, 30, { brake: true });
  }
  assert.equal(other.fixed, false);
  for (let i = 0; i < 1800; i++) {
    const a = 80 * i / (60 * 70);
    run(s, 1, { brake: true, boost: true,
      aimWorld: { x: s.pilot.pos.x + Math.cos(a) * 120, z: s.pilot.pos.z + Math.sin(a) * 120 } });
  }
  assert.ok(distance(first.pos, other.pos) > 135);
  assert.equal(s.lines.length, 2);
});

test('a premature breach pulls you back, a cold Hearth lets you go', () => {
  for (const cold of [false, true]) {
    const { s } = meet();
    run(s, 300);
    if (cold) run(s, 90, { fire: true, aimWorld: s.pot.pos });
    run(s, 78, { moveZ: -1 });
    assert.ok(s.doors[2].broken);
    run(s, 80);
    assert.equal(s.beat.id, cold ? 'haulway' : 'well');
    if (!cold) assert.ok(s.pilot.pos.z > -375);
  }
});

test('the third shutter takes momentum from the drum at sixty but holds at fifty-nine', () => {
  for (const v of [59, 60]) {
    const s = enterTare('well');
    const h = s.heads[1];
    h.fixed = false;
    h.pos.set(0, 0, -472.5);
    drive(h, 0, -v);
    run(s, 1);
    const door = s.doors[2];
    assert.equal(!!door.broken, v === 60);
    if (door.broken) {
      assert.equal(door.panel.mass, 700);
      assert.ok(Math.abs(h.mass * h.vel.z + door.panel.mass * door.panel.vel.z + 640 * v) < 0.01);
    } else assert.ok(h.vel.z > 0);
  }
});
