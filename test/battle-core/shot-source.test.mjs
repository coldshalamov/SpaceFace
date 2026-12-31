import test from 'node:test';
import assert from 'node:assert/strict';
import { L, open, room, enemy, player, step, kindRow, shoot } from './sim.mjs';

test('a straight round carries the firing life through its flight and a recycled slot', () => {
  const w = room(open(), { at: [0, 0] });
  kindRow(w, 1, { SHOTR: 2, COOLDOWN: 99 });
  enemy(w, 1, 1800, 1800);
  const slot = enemy(w, 1, 150, 0);
  w.mark.GEN[slot] = 37;
  let fired, hit;
  for (let tick = 0; tick < 240 && !hit; tick++) {
    player(w, 0, 0);
    for (const e of step(w)) {
      if (!fired && e[0] === L.E_FIRED && e[1] === slot) {
        fired = e;
        w.body.TUMBLE[slot] = 5; // no later shots from this burst
        w.mark.GEN[slot]++; // the next occupant must not become the shooter
      }
      if (e[0] === L.E_SHOTHIT && e[5] === 0) hit = e;
    }
  }
  assert.ok(fired && hit);
  assert.deepEqual(fired.slice(1, 3), [slot, 37]);
  assert.deepEqual(hit.slice(1, 3), [slot, 37]);
  assert.notEqual(hit[2], w.mark.GEN[slot]);
});

test('an unattributed round cannot borrow slot zero', () => {
  const w = room(open(), { at: [0, 0] });
  shoot(w, { X: 15, Z: 0, VX: -400, DAMAGE: 8, TEAM: 1, R: 2, LIFE: 1 });
  const hit = step(w).find(row => row[0] === L.E_SHOTHIT);
  assert.ok(hit);
  assert.deepEqual(hit.slice(1, 3), [-1, 0]);
});
