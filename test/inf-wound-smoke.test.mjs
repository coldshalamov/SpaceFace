// inf-wound-smoke — the smoke a wounded ship trails comes out of the wounds it actually has.
//
// The trail tick only ever read `hull / hullMax` and breathed a generic grey blob from the hull
// centre, while the scar book already held hull-local wound seats with severities, ages and the
// striking weapon's own colors. A ship hit twice on one flank smoked symmetrically; nothing on
// screen said WHERE it was hurt or WHICH gun opened it. Now the smoke rises from the hottest
// recorded wounds, the freshest hardest-hit flank smokes hardest, and a wound inside the vent
// window breathes a beat of the striking weapon's tinted vapor before it greys. Field/DoT damage
// with no contact scar keeps the legacy centre offsets.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  WOUND_METAL_HEAT_S,
  WOUND_SMOKE_MAX,
  WOUND_VENT_S,
  collectHullWounds,
  resolveWoundBeat,
  woundHeat,
  woundWorldPoint,
} from '../src/render/vfx/woundSmoke.js';

function bookWith(slots) {
  return { capacity: 24, slots, serial: slots.length + 1 };
}

function scar(hullId, born, severity, weapon = null) {
  return {
    hullId,
    lx: 2, lz: -1, ux: 0, uz: 1,
    severity,
    born,
    serial: 1,
    wr: weapon ? weapon[0] : null,
    wg: weapon ? weapon[1] : null,
    wb: weapon ? weapon[2] : null,
  };
}

// FX-39: a wound's weapon tint vents only once the wound is seated on a currently
// failed port. Seating goes through the real woundWorldPoint producer (which registers
// the host the beat then reads), with the scar placed inside the destroyed drive port's
// combat box (center x -0.58, half-extent 0.28 at radius 10 -> lx -8, lz 0).
function seatWound(slot) {
  const hull = { id: 'h1', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius: 10 };
  const runtime = {
    subsystems: {
      subsystem_drive: { health: 0, maxHealth: 45, destroyed: true, effectiveDisabled: true },
    },
  };
  return woundWorldPoint(slot, hull, {}, runtime);
}

const NOW = 100;

test('the hottest wounds come first and the plan caps at the emitter budget', () => {
  const book = bookWith([
    scar('h1', NOW - 10, 0.3),                 // old, light
    scar('h1', NOW - 0.2, 0.7),                // fresh, heavy — should lead
    scar('h1', NOW - 4, 0.5),                  // mid
    scar('h2', NOW - 1, 0.9),                  // another hull, never collected
    scar('h1', NOW - 6, 0.2),
    scar('h1', NOW - 2, 0.6),
    scar('h1', NOW - 3, 0.55),                 // would outrank if the cap leaked
  ]);
  const out = [];
  const wounds = collectHullWounds(book, 'h1', NOW, out);
  assert.equal(wounds.length, WOUND_SMOKE_MAX);
  assert.equal(wounds[0].slot.severity, 0.7, 'the fresh heavy wound leads the plan');
  // Sorted hottest first — the emitter round-robins a ranked damage map.
  for (let i = 1; i < wounds.length; i++) {
    assert.ok(wounds[i - 1].heat >= wounds[i].heat, 'plan is ordered by heat');
  }
  // Every slot belongs to the hull that was asked for.
  for (const row of wounds) assert.equal(row.slot.hullId, 'h1');
});

test('a fresh severe wound outranks an older one even at equal severity', () => {
  const fresh = scar('h1', NOW - 0.5, 0.5);
  const mid = scar('h1', NOW - 3, 0.5);
  const old = scar('h1', NOW - 40, 0.5);
  assert.ok(woundHeat(fresh, NOW) > woundHeat(old, NOW), 'fresh metal outranks ancient metal');
  assert.ok(woundHeat(fresh, NOW) > woundHeat(mid, NOW), 'fresh metal outranks older metal at equal severity');
  // Still true inside the window: an older scar still smokes, it just loses to fresh metal.
  assert.ok(woundHeat(mid, NOW) > 0, 'a wound inside the metal-heat window still smokes');
  // FX-39 contract change. Old rule: an old scar kept smoking indefinitely (heat > 0 at
  // any age, decaying). New rule: surface metal goes cold at age >= WOUND_METAL_HEAT_S
  // (4 s) and woundHeat is exactly 0 beyond it; only the port planner sustains leaks.
  assert.equal(woundHeat(old, NOW), 0, 'FX-39 new rule: woundHeat 0 once age >= 4 s (old rule: old scar still smoked > 0)');
  assert.equal(woundHeat(scar('h1', NOW - WOUND_METAL_HEAT_S, 0.5), NOW), 0,
    'FX-39 new rule: exactly at the metal-heat boundary the wound is cold');
  assert.ok(woundHeat(scar('h1', NOW - WOUND_METAL_HEAT_S + 0.1, 0.5), NOW) > 0,
    'just inside the metal-heat boundary the wound still smokes');
});

test('wounds convert from hull-local seats to the world the scar lines draw in', () => {
  const hull = { id: 'h1', alive: true, pos: { x: 500, z: -220 }, rot: Math.PI / 2 };
  const slot = scar('h1', NOW - 1, 0.6);
  slot.lx = 3; slot.lz = -2;
  const out = {};
  const point = woundWorldPoint(slot, hull, out);
  assert.equal(point, out);
  // rot 90°: world = pos + (c*lx - s*lz, s*lx + c*lz) = (500 - lz, 220... ) — check exact maths.
  const c = Math.cos(Math.PI / 2);
  const s = Math.sin(Math.PI / 2);
  assert.ok(Math.abs(out.x - (500 + c * 3 - s * -2)) < 1e-9);
  assert.ok(Math.abs(out.z - (-220 + s * 3 + c * -2)) < 1e-9);
});

test('a dead or unpositioned hull hosts no wound point', () => {
  const slot = scar('h1', NOW - 1, 0.6);
  assert.equal(woundWorldPoint(slot, { alive: false, pos: { x: 0, z: 0 }, rot: 0 }, {}), null);
  assert.equal(woundWorldPoint(slot, { alive: true, pos: null, rot: 0 }, {}), null);
  assert.equal(woundWorldPoint(null, { alive: true, pos: { x: 0, z: 0 }, rot: 0 }, {}), null);
});

test('a fresh named-weapon wound vents the weapon tint; it greys inside the vent window', () => {
  const plasma = [1.0, 0.42, 0.08];
  // FX-39 contract change. Old rule: the scar's recorded weapon color alone vented tint
  // inside the window. New rule: vent tint requires the wound seated on a currently
  // failed port — an unseated named wound greys even when fresh.
  const unseated = resolveWoundBeat(scar('h1', NOW - 0.3, 0.6, plasma), NOW, {});
  assert.equal(unseated.vent01, 0, 'FX-39 new rule: unseated named wound vents no tint (old rule: slot weapon color vented alone)');
  assert.equal(unseated.subsystemId, null, 'unseated wound names no port');
  assert.ok(unseated.r < 0.5, 'unseated wound stays grey');
  const slot = scar('h1', NOW - 0.3, 0.6, plasma);
  slot.lx = -8; slot.lz = 0;
  assert.equal(seatWound(slot).subsystemId, 'subsystem_drive', 'the wound seats on the destroyed drive port');
  const beat = resolveWoundBeat(slot, NOW, {});
  assert.equal(beat.subsystemId, 'subsystem_drive');
  assert.ok(beat.vent01 > 0 && beat.vent01 <= 1, 'inside the vent window');
  assert.ok(beat.r > 0.5, 'plasma red carries into the vapor');
  assert.ok(beat.b < 0.45, 'cool blue channels stay low');
  // Past the window the vent is over — the grey smoke keeps saying "hurt here".
  const cooledSlot = scar('h1', NOW - WOUND_VENT_S - 0.01, 0.6, plasma);
  cooledSlot.lx = -8; cooledSlot.lz = 0;
  seatWound(cooledSlot);
  const cooled = resolveWoundBeat(cooledSlot, NOW, {});
  assert.equal(cooled.subsystemId, 'subsystem_drive', 'still seated; the grey is the vent window closing, not seating loss');
  assert.equal(cooled.vent01, 0);
  assert.ok(cooled.r < 0.5);
});

test('collisions and unnamed legacy scars never vent a color they do not have', () => {
  const beat = resolveWoundBeat(scar('h1', NOW - 0.2, 0.6, null), NOW, {});
  assert.equal(beat.vent01, 0);
  // An unnamed wound still smokes.
  assert.ok(beat.heat > 0);
});

test('a reused beat scratch never carries a stale vent or tint', () => {
  const out = {};
  // FX-39: the venting first beat must be seated on a failed port (see seatWound) —
  // old rule: an unseated named scar vented on its recorded color alone.
  const slot = scar('h1', NOW - 0.2, 0.6, [1, 0.4, 0.1]);
  slot.lx = -8; slot.lz = 0;
  seatWound(slot);
  resolveWoundBeat(slot, NOW, out);
  assert.ok(out.vent01 > 0, 'seated fresh named wound vents');
  assert.ok(out.r > 0.5, 'seated fresh named wound carries its tint');
  resolveWoundBeat(scar('h1', NOW - 30, 0.2, null), NOW, out);
  assert.equal(out.vent01, 0);
  assert.equal(out.r, 0.24, 'the stale tint is cleared back to grey, never carried over');
});

test('absent books and hulls without wounds plan nothing', () => {
  assert.equal(collectHullWounds(null, 'h1', NOW, []).length, 0);
  assert.equal(collectHullWounds(bookWith([scar('h2', NOW, 0.9)]), 'h1', NOW, []).length, 0);
  assert.equal(collectHullWounds(bookWith([]), 'h1', NOW, []).length, 0);
});

test('the live owner is wired: the trail tick smokes the scar book, not the hull centre', () => {
  const vfx = readFileSync(new URL('../src/render/vfx/updates/trailUpdates.js', import.meta.url), 'utf8');
  // The import line may grow (later wound reads share the module); pin the symbols, not the set.
  assert.match(vfx, /import \{[^}]*collectHullWounds[^}]*\} from '\.\.\/woundSmoke\.js';/);
  assert.match(vfx, /import \{[^}]*resolveWoundBeat[^}]*\} from '\.\.\/woundSmoke\.js';/);
  assert.match(vfx, /collectHullWounds\(causeLayer\.scars, e\.id, vfx\._causeNow\(\)/,
    'the emitter reads the same scar book the scar lines draw from');
  assert.match(vfx, /beat\.vent01 > 0/, 'the fresh wound breathes its weapon tint');
  // The fallback stays: field/DoT damage with no scars still smokes from the hull.
  assert.match(vfx, /venting from multiple breaches/);
});
