// Totem scorch and char share one cap of 120 live marks hall-wide; the oldest past it fades slowly.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FLOOR_MARK_TOTEM_CAP, FLOOR_MARK_TOTEM_FADE_S, createFloorMarksSystem } from '../src/render/floorMarks.js';

test('totem marks are capped at 120 and the oldest fades over 40 s', () => {
  const fm = createFloorMarksSystem(new THREE.Scene());
  fm.update(0, { active: true, state: { entities: new Map() } });
  const first = fm.addStrikeScorch(10, 10);
  assert.ok(first >= 0);
  for (let i = 1; i < FLOOR_MARK_TOTEM_CAP; i++) fm.addWakeChar(100 + i * 20, 5, 0.3);
  assert.equal(fm.ring.retiring[first], 0, 'at the cap nothing fades yet');
  fm.addStrikeScorch(-50, -50);
  assert.equal(fm.ring.retiring[first], 1, 'the 121st mark starts the oldest fading');
  assert.equal(fm.ring.retireSpan[first], FLOOR_MARK_TOTEM_FADE_S);
  fm.ring.step(20);
  assert.equal(fm.ring.active[first], 1, 'still on the floor halfway through the fade');
  fm.ring.step(21);
  fm.dispose();
});
