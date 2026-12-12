// fh2-metal-shield-scar-seat-read — shield pressure clusters where the fire actually lands.
//
// Four round-robin contact slots decayed in lockstep, so a hull held under one-sided fire read
// as rotating rings plus a generic flash, never as pressure building on the struck side. Shield
// strikes now seat like hull scars (scarSeats.js): inside a seat they reinforce it, outside they
// open a new one, and contacts landing in a hot seat snap toward the seat point and hold bright
// while the seat is hot. Points clamp to the authored shell radius; the book is preallocated and
// filled in place, and the quiet latch still skips untouched bubbles entirely.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  SHIELD_SCAR_SEAT_SLOTS,
  clampShieldScarPoint,
  clearShieldScarSeats,
  createShieldScarSeats,
  decayShieldScarSeats,
  findShieldScarSeat,
  noteShieldScarStrike,
} from '../src/render/weapons/scarSeats.js';
import {
  setShieldBubbleQuietLatchForBench,
  updateEntityShieldBubblePresentation,
} from '../src/render/weapons/shieldBubblePresentation.js';
import {
  addShieldContact, ageShieldContacts, clearShieldContacts, readShieldContacts,
} from '../src/render/weapons/shieldContacts.js';

const DT = 1 / 60;

function makeBubble(shield = 100, shellTime = 0) {
  return {
    visible: false,
    scale: { x: 12, y: 12, z: 12 },
    material: {
      uniforms: {
        uFlash: { value: 0 },
        uShellTime: { value: shellTime },
      },
    },
    userData: {},
  };
}

function maxContactW(id) {
  const live = readShieldContacts(id);
  if (!live) return 0;
  let best = 0;
  for (let i = 0; i < 4; i++) best = Math.max(best, live[i * 4 + 3]);
  return best;
}

function contactDirDot(id, dir) {
  const live = readShieldContacts(id);
  if (!live) return -1;
  const inv = 1 / Math.hypot(dir[0], dir[1], dir[2]);
  let best = -1;
  for (let i = 0; i < 4; i++) {
    const o = i * 4;
    if (!(live[o + 3] > 0.01)) continue;
    const len = Math.hypot(live[o], live[o + 1], live[o + 2]) || 1;
    const dot = (live[o] / len) * dir[0] * inv
      + (live[o + 1] / len) * dir[1] * inv
      + (live[o + 2] / len) * dir[2] * inv;
    if (dot > best) best = dot;
  }
  return best;
}

// One-sided fire on `id` (three strikes on one bearing at frames 0/3/6), a single-strike
// control on `controlId` at frame 6, then 9 more frames of ageing — the same ageing the
// weapon presenter applies. Presentation runs only for the worked hull.
function runOneSidedFire(id, controlId, motionReduce) {
  clearShieldContacts(id);
  clearShieldContacts(controlId);
  const entity = { id, shield: 100, radius: 12 };
  const bubble = makeBubble(100, motionReduce ? 7 : 0);
  let now = 1000;
  let sim = 100;
  const pump = (frames) => {
    for (let f = 0; f < frames; f++) {
      ageShieldContacts(DT);
      now += DT; sim += DT;
      updateEntityShieldBubblePresentation(entity, bubble, now, sim, motionReduce, DT);
    }
  };
  addShieldContact(id, 1, 0.12, 0.15, 1);
  pump(3);
  addShieldContact(id, 1, 0.12, -0.2, 1);
  pump(3);
  addShieldContact(id, 0.9, 0.12, 0.35, 1);
  addShieldContact(controlId, 1, 0.12, 0.15, 1);
  pump(1);
  pump(8);
  return { entity, bubble, workedW: maxContactW(id), controlW: maxContactW(controlId) };
}

test('shell points clamp to the authored radius, inside points pass through', () => {
  const out = new Float32Array(3);
  const clampedLen = clampShieldScarPoint(30, 0, 0, 12, out);
  assert.equal(clampedLen, 12);
  assert.deepEqual([...out], [12, 0, 0], 'an outside point seats on the nearest shell point');
  assert.equal(clampShieldScarPoint(3, 4, 0, 12, out), 5);
  assert.deepEqual([...out], [3, 4, 0], 'an inside point is untouched');
  assert.equal(clampShieldScarPoint(0, 0, 0, 12, out), 0, 'a degenerate origin seats nowhere');
});

test('same-side strikes reinforce one seat; opposite fire opens its own', () => {
  const book = createShieldScarSeats();
  assert.equal(book.length, SHIELD_SCAR_SEAT_SLOTS);
  const first = noteShieldScarStrike(book, 7, 'bk-a', 12, 1.4, 1.8, 12);
  assert.ok(first >= 0);
  assert.deepEqual(
    [book[first].localX, book[first].localZ].map((v) => Math.round(v * 100) / 100),
    [11.79, 1.77], 'the strike seated on the shell (radius 12), not at its raw length');
  const widthAfterFirst = book[first].width;
  const second = noteShieldScarStrike(book, 7, 'bk-a', 11.4, 1.2, -1.2, 12);
  assert.equal(second, first, 'a strike inside the seat is absorbed by it');
  assert.ok(book[first].width > widthAfterFirst, 'the seat widens under repeated fire');
  assert.equal(book[first].heat, 1, 'and reheats to full');
  const opposite = noteShieldScarStrike(book, 7, 'bk-a', -12, 1.4, 0, 12);
  assert.ok(opposite >= 0 && opposite !== first, 'fire from the other side opens a new seat');
  const foreign = noteShieldScarStrike(book, 7, 'bk-b', 12, 1.4, 1.8, 12);
  assert.ok(foreign >= 0 && foreign !== first && foreign !== opposite,
    'a replacement hull (new binding) does not inherit the old seats');
  assert.equal(noteShieldScarStrike(book, 7, 'bk-a', 0, 0, 0, 12), -1, 'origin strikes seat nowhere');
});

test('a full book replaces the coldest seat instead of growing', () => {
  const book = createShieldScarSeats();
  const bearings = [[12, 0, 0], [-12, 0, 0], [0, 0, 12], [0, 0, -12]];
  for (const [x, y, z] of bearings) noteShieldScarStrike(book, 9, 'bk', x, y, z, 12);
  assert.equal(book.filter((s) => s.alive === 1).length, SHIELD_SCAR_SEAT_SLOTS);
  book[1].heat = 0.05; // the coldest seat
  const idx = noteShieldScarStrike(book, 9, 'bk', 8.5, 8.5, 0, 12);
  assert.equal(idx, 1, 'the fifth bearing evicts the coldest seat in place');
  assert.equal(book.filter((s) => s.alive === 1).length, SHIELD_SCAR_SEAT_SLOTS, 'the book never grows');
});

test('seat heat cools and retires; clearing empties the book', () => {
  const book = createShieldScarSeats();
  const idx = noteShieldScarStrike(book, 3, 'bk', 12, 0, 0, 12);
  decayShieldScarSeats(book, 0.1, 1.4);
  assert.ok(book[idx].heat > 0.8 && book[idx].heat < 1, 'a short lull only cools the seat a little');
  decayShieldScarSeats(book, 5, 1.4);
  assert.equal(book[idx].alive, 0, 'a long lull retires the seat to the free pool');
  noteShieldScarStrike(book, 3, 'bk', 12, 0, 0, 12);
  clearShieldScarSeats(book);
  assert.ok(book.every((s) => s.alive === 0 && s.heat === 0), 'clearing retires every seat');
  assert.equal(findShieldScarSeat(book, 3, 'bk', 12, 0, 0), -1);
});

test('held one-sided fire leaves a bright scar on the struck side (live producer)', () => {
  setShieldBubbleQuietLatchForBench(true);
  const { bubble, workedW, controlW } = runOneSidedFire(9101, 9102, false);
  assert.ok(workedW > 0.3, `the worked side still burns hot (${workedW.toFixed(3)})`);
  assert.ok(workedW > controlW * 1.3,
    `hotter than a single same-age strike (${workedW.toFixed(3)} vs ${controlW.toFixed(3)})`);
  assert.ok(contactDirDot(9101, [0.9, 0.12, 0.35]) > 0.9,
    'the brightest contact sits on the bearing the fire came from');
  const seats = bubble.userData._sfShieldScarSeats;
  assert.ok(Array.isArray(seats), 'the presenter seated the strikes');
  const alive = seats.filter((s) => s.alive === 1);
  assert.ok(alive.length >= 1 && alive.length <= 2, `one-sided fire clusters (${alive.length} seat)`);
  for (const seat of alive) {
    const len = Math.hypot(seat.localX, seat.localY, seat.localZ);
    assert.ok(len <= 12 + 1e-6 && len > 10, `seat point clamped to the shell (${len.toFixed(2)})`);
    assert.ok(seat.localX > 8, 'the seat is on the struck side');
  }
  clearShieldContacts();
});

test('reduced motion keeps the scar legible without moving the shell clock', () => {
  setShieldBubbleQuietLatchForBench(true);
  const { bubble, workedW, controlW } = runOneSidedFire(9201, 9202, true);
  assert.equal(bubble.material.uniforms.uShellTime.value, 7,
    'reduced motion holds the shell clock still');
  assert.ok(workedW > controlW * 1.3,
    `the static scar still reads (${workedW.toFixed(3)} vs ${controlW.toFixed(3)})`);
  assert.ok(workedW > 0.3, 'steady brightness, not a pulse, carries the cue');
  clearShieldContacts();
});

test('the fallback shield lane draws the same seated contacts', async () => {
  setShieldBubbleQuietLatchForBench(true);
  const { createShieldBubble } = await import('../src/render/ships/shipKit.js');
  clearShieldContacts();
  const entity = { id: 9301, shield: 100, radius: 12 };
  const bubble = createShieldBubble('#5fd0ff', 12);
  let now = 2000;
  let sim = 200;
  const pump = (frames) => {
    for (let f = 0; f < frames; f++) {
      ageShieldContacts(DT);
      now += DT; sim += DT;
      updateEntityShieldBubblePresentation(entity, bubble, now, sim, false, DT);
    }
  };
  addShieldContact(entity.id, 1, 0.12, 0.1, 1);
  pump(3);
  addShieldContact(entity.id, 1, 0.12, 0.3, 1);
  pump(4);
  const live = readShieldContacts(entity.id);
  const uniforms = bubble.material.uniforms;
  let mirrored = 0;
  for (let i = 0; i < 4; i++) {
    const v = uniforms[`uHit${i}`].value;
    assert.ok(Math.abs(v.w - live[i * 4 + 3]) < 1e-6,
      `fallback hit ${i} mirrors the seated live record (${v.w} vs ${live[i * 4 + 3]})`);
    if (v.w > 0.01) mirrored++;
  }
  assert.ok(mirrored >= 1, 'at least one struck-bearing contact reached the fallback shader');
  clearShieldContacts();
});

test('an untouched bubble allocates no seat book and still quiet-latches', () => {
  setShieldBubbleQuietLatchForBench(true);
  clearShieldContacts();
  const entity = { id: 9401, shield: 80 };
  const bubble = makeBubble(80);
  bubble.userData._prevShield = 80;
  bubble.material.uniforms.uFlash.value = 1;
  let now = 1000;
  let sim = 100;
  for (let i = 0; i < 400; i++) {
    now += 0.016; sim += 0.016;
    updateEntityShieldBubblePresentation(entity, bubble, now, sim, false);
  }
  assert.equal(bubble.userData._sfShieldQuietLatched, true, 'quiet latch arms as before');
  assert.equal(bubble.userData._sfShieldScarSeats, undefined,
    'no seat book is allocated for a hull that was never struck');
  const skipped = updateEntityShieldBubblePresentation(entity, bubble, now + 0.016, sim + 0.016, false);
  assert.equal(skipped, true, 'unchanged frames still take the latch skip');
});

test('a repeated presentation of the same shield frame cannot compound a scar', () => {
  const { entity, bubble } = runOneSidedFire(9301, 9302, false);
  const before = readShieldContacts(entity.id).slice();
  updateEntityShieldBubblePresentation(entity, bubble, 1001, 101, false, DT);
  assert.deepEqual(readShieldContacts(entity.id), before);
  clearShieldContacts();
});
