// Totem scorch and char share one cap of 120 marks hall-wide, live and fading counted together; the oldest
// past the live share fades out in a second, and kill and blast scorches are never evicted by them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLOOR_MARK_KIND, FLOOR_MARK_TOTEM_CAP, FLOOR_MARK_TOTEM_FADE_S, createFloorMarksSystem } from '../src/render/floorMarks.js';

function makeSystem() {
  const fm = createFloorMarksSystem(new THREE.Scene());
  fm.update(0, { active: true, state: { entities: new Map() } });
  return fm;
}

test('totem marks never exceed the 120 cap, and the oldest fades out in about a second', () => {
  const fm = makeSystem();
  const first = fm.addStrikeScorch(10, 10);
  assert.ok(first >= 0);
  for (let i = 1; i < FLOOR_MARK_TOTEM_CAP; i++) fm.addWakeChar(100 + i * 20, 5, 0.3);
  assert.equal(fm.ring.retiring[first], 1, 'near the cap the oldest has started fading');
  assert.equal(fm.ring.retireSpan[first], FLOOR_MARK_TOTEM_FADE_S);
  assert.ok(fm.ring.activeCount <= FLOOR_MARK_TOTEM_CAP, 'live and fading together stay within the cap');
  fm.ring.step(0.5);
  assert.equal(fm.ring.active[first], 1, 'still on the floor halfway through the fade');
  fm.ring.step(0.6);
  assert.equal(fm.ring.active[first], 0, 'gone once the fade has finished');
  for (let i = 0; i < 60; i++) fm.addWakeChar(-2000 + i * 20, -5, 0.3);
  assert.ok(fm.ring.activeCount <= FLOOR_MARK_TOTEM_CAP, 'a burst past the reserve still stays within the cap');
  fm.dispose();
});

test('a towed brazier and a charged coil for 60 s keep the totem marks at 120 and spare the blast scorches', () => {
  const fm = makeSystem();
  const BLASTS = 40;
  const blastSlots = [];
  for (let i = 0; i < BLASTS; i++) blastSlots.push(fm.add(FLOOR_MARK_KIND.scorch, -3000 + i * 150, 900, 30));
  assert.ok(blastSlots.every((s) => s >= 0));
  const baseActive = fm.ring.activeCount;
  const dt = 1 / 60;
  let worst = 0;
  let worstPending = 0;
  for (let tick = 0; tick < 60 * 60; tick++) {
    // Brazier: one wake sample every 6 ticks, one char per three samples (hazardFireVfx).
    if (tick % 18 === 0) fm.addWakeChar(tick * 1.3, 200 + (tick % 7), 0.2);
    // Charged coil: a strike scorch about twice a second.
    if (tick % 30 === 0) fm.addStrikeScorch(500 + (tick % 211) * 3, -300 + (tick % 97) * 4);
    // A kill scorch now and then, from the ordinary route.
    if (tick % 600 === 0) assert.ok(fm.add(FLOOR_MARK_KIND.scorch, -100 + tick, -900, 30) >= 0);
    fm.ring.step(dt);
    worst = Math.max(worst, fm.ring.activeCount - baseActive - Math.floor(tick / 600) - (tick % 600 === 0 ? 1 : 0));
    worstPending = Math.max(worstPending, fm.ring._pendCount);
  }
  assert.ok(worst <= FLOOR_MARK_TOTEM_CAP, `totem marks, fading included, peaked at ${worst}`);
  for (const slot of blastSlots) assert.equal(fm.ring.active[slot], 1, 'a blast scorch is never evicted by totem marks');
  assert.equal(worstPending, 0, 'the pending queue never filled');
  fm.dispose();
});

test('a brazier laying 10 chars a second for 60 s, the old rate, still holds the cap and never queues', () => {
  const fm = makeSystem();
  const blast = fm.add(FLOOR_MARK_KIND.scorch, 3000, 3000, 30);
  let worstPending = 0;
  let worst = 0;
  for (let tick = 0; tick < 60 * 60; tick++) {
    if (tick % 6 === 0) fm.addWakeChar(tick * 1.1, 40, 0.2);
    fm.ring.step(1 / 60);
    worst = Math.max(worst, fm.ring.activeCount - 1);
    worstPending = Math.max(worstPending, fm.ring._pendCount);
  }
  assert.ok(worst <= FLOOR_MARK_TOTEM_CAP, `peaked at ${worst}`);
  assert.equal(fm.ring.active[blast], 1);
  assert.equal(worstPending, 0);
  fm.dispose();
});

function countChars(fm) {
  let n = 0;
  for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] === 1 && fm.ring.kind[i] === FLOOR_MARK_KIND.scorch && fm.ring.sizeZ[i] < fm.ring.sizeX[i] * 0.7) n++;
  return n;
}

test('a full floor still lays the totem mark (returns a slot) without queueing', () => {
  const fm = makeSystem();
  for (let i = 0; i < fm.ring.capacity; i++) fm.add(FLOOR_MARK_KIND.scorch, i * 40, 0, 20);
  assert.ok(fm.addWakeChar(1, 1, 0) >= 0);
  assert.ok(fm.addStrikeScorch(500, 500) >= 0);
  assert.equal(fm.ring._pendCount, 0);
  assert.ok(fm.ring.activeCount <= fm.ring.capacity);
  fm.dispose();
});

test('a brazier towed for 30 s on an already full floor still leaves its char trail', () => {
  const fm = makeSystem();
  for (let i = 0; i < fm.ring.capacity; i++) fm.add(FLOOR_MARK_KIND.scorch, i * 40, 0, 20);
  for (let tick = 0; tick < 30 * 60; tick++) {
    if (tick % 18 === 0) fm.addWakeChar(tick * 1.3, 200, 0.2);
    fm.ring.step(1 / 60);
  }
  const chars = countChars(fm);
  console.log('chars on a full floor after 30 s:', chars);
  assert.ok(chars >= 100, `only ${chars} chars on the floor`);
  assert.equal(fm.ring._pendCount, 0);
  fm.dispose();
});

test('a floor that fills during a hard tow keeps the char trail steady for 180 s', () => {
  const fm = makeSystem();
  let slotX = 0;
  let worstLate = Infinity;
  for (let tick = 0; tick < 180 * 60; tick++) {
    if (tick % 18 === 0) fm.addWakeChar(tick * 2, 200, 0.2);
    // The rope's glow trail and other marks fill the floor, about 6 a second.
    if (tick % 10 === 0) fm.add(FLOOR_MARK_KIND.scorch, -5000 + (slotX++) * 30, -900, 20);
    fm.ring.step(1 / 60);
    if (tick >= 60 * 60 && tick % 600 === 0) worstLate = Math.min(worstLate, countChars(fm));
  }
  console.log('fewest chars after the floor filled:', worstLate);
  assert.ok(worstLate >= 100, `chars fell to ${worstLate}`);
  fm.dispose();
});

test('a fast tow stretches each char over the ground since the last one', () => {
  const fm = makeSystem();
  const slow = fm.addWakeChar(0, 0, 0, 0);
  const fast = fm.addWakeChar(100, 0, 0, 40);
  assert.ok(fm.ring.sizeX[fast] > fm.ring.sizeX[slow] * 2, 'the fast tow char is longer');
  assert.ok(fm.ring.sizeX[fast] * 0.8 >= 40, 'its length covers the gap towed');
  fm.dispose();
});

test('a full floor with a fade under way ends that fade early and never pops a steady mark', () => {
  const fm = makeSystem();
  const slots = [];
  for (let i = 0; i < fm.ring.capacity; i++) slots.push(fm.add(FLOOR_MARK_KIND.scorch, i * 40, 0, 20));
  // One far-faded and one fresh fade on the floor.
  assert.ok(fm.ring.retireSlot(slots[5], 2));
  assert.ok(fm.ring.retireSlot(slots[9], 2));
  fm.ring.retireElapsed[slots[5]] = 1.6;
  fm.ring.retireElapsed[slots[9]] = 0.2;
  const steady = slots.filter((s) => s !== slots[5] && s !== slots[9]);
  const got = fm.addWakeChar(1, 1, 0);
  assert.ok(got >= 0);
  assert.equal(got, slots[5], 'the most-faded fading slot is the one reused');
  assert.equal(fm.ring.retiring[slots[9]], 1, 'the fresher fade carries on');
  assert.ok(steady.every((s) => fm.ring.active[s] === 1 && fm.ring.retiring[s] === 0), 'no steady mark popped');
  fm.dispose();
});
