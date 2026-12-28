// Foundry scorch decals: a kill leaves soot sized by what died (wasp-class 6 WU, heavy 14 WU,
// capital/boss 28 WU), a hard hit on a wall leaves a half-moon at its base, and an old scorch
// settles at 55% (never zero, unless it is retiring — totem marks still fade out). Driven through
// the live producers: entity:killed (victimClass = the victim's shipClass) and physics:impact.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FLOOR_MARK_DENT_MIN_MOMENTUM,
  FLOOR_MARK_KIND,
  FLOOR_MARK_SCORCH_AGED_ALPHA,
  FLOOR_MARK_SCORCH_BOSS_WU,
  FLOOR_MARK_SCORCH_FADE_S,
  FLOOR_MARK_SCORCH_FILL,
  FLOOR_MARK_SCORCH_HEAVY_WU,
  FLOOR_MARK_SCORCH_SMALL_WU,
  FLOOR_MARK_WALL_SCORCH_RANGE_WU,
  FLOOR_MARK_WALL_SCORCH_SHARE,
  createFloorMarksSystem,
  knownScorchClassSize,
  scorchSizeForMass,
} from '../src/render/floorMarks.js';
import {
  FOUNDRY_HALL_HALF_X, FOUNDRY_HALL_HALF_Z, FOUNDRY_PARTITION_X, FOUNDRY_WALL_HALF_DEPTH,
} from '../src/data/foundryHall.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { LIGHT_COOKOFF } from '../src/combat/lightCookoff.js';

function createMiniBus() {
  const listeners = new Map();
  return {
    on(event, fn) {
      let arr = listeners.get(event);
      if (!arr) { arr = []; listeners.set(event, arr); }
      arr.push(fn);
      return () => {
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      };
    },
    emit(event, payload) {
      const arr = listeners.get(event);
      if (!arr) return;
      for (const fn of arr.slice()) fn(payload);
    },
  };
}

function makeSystem(entities = []) {
  const fm = createFloorMarksSystem(new THREE.Scene());
  const bus = createMiniBus();
  const state = {
    entities: new Map(entities.map((e) => [e.id, e])),
    run: { arenaId: FOUNDRY_ARENA_ID },
  };
  fm.bindBus(bus, state);
  fm.update(0, { active: true, hallCenter: { x: 0, z: 0 }, lamps: [] });
  return { fm, bus, state };
}

const ship = (id, shipClass, radius) => ({
  id, alive: true, type: 'ship', radius, pos: { x: 0, z: 0 }, data: { shipClass },
});
const wallEntity = (id) => ({
  id, alive: true, type: 'wall', radius: 24, pos: { x: 0, z: 0 }, data: { foundryHallPiece: 'wall' },
});

/** Active slots of one kind, oldest first. */
function slotsOf(fm, kind) {
  const out = [];
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] === 1 && fm.ring.kind[i] === kind) out.push(i);
  }
  return out.sort((a, b) => fm.ring.birthOrder[a] - fm.ring.birthOrder[b]);
}
const visibleOf = (fm, slot) => fm.ring.sizeX[slot] * FLOOR_MARK_SCORCH_FILL;

test('a fighter cook-off lightly chars its own footprint, leaving the dense kill mark and nearby grates visible', (t) => {
  const { fm, bus } = makeSystem();
  t.after(() => fm.dispose());
  const pos = { x: -230, z: 242 };
  bus.emit('entity:killed', { id: 340, type: 'ship', victimClass: 'fighter', radius: 12, pos });
  bus.emit('charge:detonated', { trigger: 'light_cookoff', hostId: 340, radius: LIGHT_COOKOFF.radius, pos });
  const ctx = { active: true, lamps: [] };
  fm.update(0, ctx);
  const { aMarkParams, aMarkRect } = fm.marksMesh.geometry.attributes;
  assert.equal(fm.ring.activeCount, 2);
  assert.equal(visibleOf(fm, 0), 6);
  assert.equal(aMarkParams.getW(0), 1);
  assert.ok(visibleOf(fm, 1) > 6 && visibleOf(fm, 1) <= 24);
  assert.ok(aMarkRect.getZ(1) < LIGHT_COOKOFF.radius, 'even the fringe stays inside the blast radius');
  const fresh = aMarkParams.getW(1);
  assert.ok(fresh > 0.35 && fresh < 0.65, 'the ragged halo is lighter than the centre');
  for (let i = 0; i < 20; i++) fm.update(0.1, ctx);
  const aged = aMarkParams.getW(1);
  assert.ok(aged < fresh && aged > fresh * 0.9);
  fm.update(0, { ...ctx, frameOrigin: { x: -12, z: 24 } });
  assert.equal(aMarkParams.getW(1), aged, 'a full upload does not restore opaque soot');
});

test('a sympathetic detonation paints once and overlapping full-size blast marks transmit deck detail', (t) => {
  const { fm, bus } = makeSystem();
  t.after(() => fm.dispose());
  const blast = { trigger: 'sympathetic', radius: 80, pos: { x: -230, z: 242 } };
  bus.emit('chain:detonated', { ...blast, sourceId: 12 });
  bus.emit('charge:detonated', { ...blast, hostId: 12 });
  assert.equal(fm.ring.activeCount, 1);
  for (let i = 0; i < 5; i++) bus.emit('bombs:detonated', { pos: blast.pos, blastRadius: 80 });
  fm.update(0, { active: true, lamps: [] });
  assert.equal(fm.ring.activeCount, 6);
  let transmission = 1;
  for (const i of slotsOf(fm, FLOOR_MARK_KIND.scorch)) {
    assert.equal(visibleOf(fm, i), 128);
    transmission *= 1 - 0.78 * fm.marksMesh.geometry.attributes.aMarkParams.getW(i);
  }
  assert.ok(transmission > 0.5 && transmission < 0.8, 'six overlapping burns still show the grate');
});

test('wreck chips breaking beside the pilot leave separate contact scars unless a blast is explicit', (t) => {
  const { fm, bus } = makeSystem();
  t.after(() => fm.dispose());
  for (const [id, radius, x, z] of [[228, 8.38, -147, 245], [229, 4.08, -143, 262],
    [242, 12, -148, 262], [244, 4.08, -142, 248]]) {
    bus.emit('entity:killed', { id, type: 'wreck', radius, pos: { x, z } });
  }
  bus.emit('entity:killed', { id: 245, type: 'wreck', radius: 12, blastRadius: 40, pos: { x: -30, z: 80 } });
  assert.deepEqual(slotsOf(fm, FLOOR_MARK_KIND.scorch).map(i => Math.round(visibleOf(fm, i) * 100) / 100),
    [8.38, 4.08, 12, 4.08, 64]);
});

test('scorchSizeForMass reads the enumerated ship classes, and defaults by radius', () => {
  // The shipClass strings live kills carry (src/data), wasp-class first.
  assert.equal(scorchSizeForMass('fighter', 12), FLOOR_MARK_SCORCH_SMALL_WU);
  assert.equal(scorchSizeForMass('drone', 10), FLOOR_MARK_SCORCH_SMALL_WU);
  assert.equal(scorchSizeForMass('gunship', 20), FLOOR_MARK_SCORCH_HEAVY_WU);
  assert.equal(scorchSizeForMass('frigate', 18), FLOOR_MARK_SCORCH_HEAVY_WU);
  assert.equal(scorchSizeForMass('guardian', 21), FLOOR_MARK_SCORCH_HEAVY_WU);
  assert.equal(scorchSizeForMass('freighter', 23), FLOOR_MARK_SCORCH_HEAVY_WU);
  assert.equal(scorchSizeForMass('capital', 60), FLOOR_MARK_SCORCH_BOSS_WU);
  assert.equal(knownScorchClassSize('capital'), FLOOR_MARK_SCORCH_BOSS_WU);
  // No class on record: as wide as the body itself (radius x 1.55 blast, x 0.8 across).
  assert.ok(Math.abs(scorchSizeForMass('ship', 12) - 12 * 1.55 * 0.8 * 2) < 1e-9);
  assert.ok(Math.abs(scorchSizeForMass(null, 14) - 14 * 1.55 * 0.8 * 2) < 1e-9);
});

test('kills through entity:killed lay scorches sized by the victim class, cold soot', () => {
  const { fm, bus } = makeSystem([
    ship(1, 'fighter', 12),
    ship(2, 'gunship', 20),
    ship(3, 'capital', 60),
    ship(4, 'drone', 10),
    ship(5, 'freighter', 23),
    ship(6, 'ship', 12),
  ]);
  // Live payload shapes: damage.js sends victimClass; one kill reads the class off the body.
  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, cause: 'kinetic', pos: { x: 100, z: 100 } });
  bus.emit('entity:killed', { id: 2, type: 'ship', killerId: 99, cause: 'kinetic', pos: { x: 200, z: 100 } });
  bus.emit('entity:killed', { id: 3, type: 'ship', victimClass: 'capital', killerId: 99, cause: 'kinetic', pos: { x: 300, z: 100 } });
  bus.emit('entity:killed', { id: 4, type: 'drone', victimClass: 'drone', killerId: 99, cause: 'kinetic', pos: { x: 400, z: 100 } });
  bus.emit('entity:killed', { id: 5, type: 'ship', victimClass: 'freighter', killerId: 99, cause: 'kinetic', pos: { x: 500, z: 100 } });
  bus.emit('entity:killed', { id: 6, type: 'ship', radius: 12, killerId: 99, cause: 'kinetic', pos: { x: 600, z: 100 } });

  const scorches = slotsOf(fm, FLOOR_MARK_KIND.scorch);
  assert.equal(scorches.length, 6, 'one scorch per kill');
  const sizes = scorches.map((s) => Math.round(visibleOf(fm, s) * 100) / 100);
  assert.deepEqual(sizes, [6, 14, 28, 6, 14, 29.76],
    'fighter 6, gunship(body class) 14, capital 28, drone 6, freighter 14, unclassed by radius');
  for (const slot of scorches) {
    assert.equal(fm.ring.heat0[slot], 0, 'laid cold: scorch is soot and never glows');
    const vis = {};
    fm.ring.computeSlotVisual(slot, vis);
    assert.equal(vis.heat, 0);
    assert.equal(vis.steelMix, 0);
    assert.equal(vis.alpha, 1);
  }
  fm.dispose();
});

test('a hard physics:impact near a wall crescents its base; below the gate or far from a wall it does not', () => {
  const { fm, bus } = makeSystem([ship(1, 'fighter', 12), ship(2, 'gunship', 20), wallEntity(99)]);
  const southFace = FOUNDRY_HALL_HALF_Z;
  const near = { x: 100, z: southFace - 10 };

  // 8,500 momentum (>= 6,000 heavy gate, under massive): dent at the blow, half-moon at the base.
  bus.emit('physics:impact', { aId: 1, bId: 99, dp: 8500, pos: near });
  let scorches = slotsOf(fm, FLOOR_MARK_KIND.scorch);
  assert.equal(scorches.length, 1, 'the wall blow lays one half-moon');
  const moon = scorches[0];
  assert.equal(fm.ring.worldX[moon], 100);
  assert.equal(fm.ring.worldZ[moon], southFace, 'centred on the wall base line, so the wall clips its far half');
  assert.ok(Math.abs(visibleOf(fm, moon) - FLOOR_MARK_SCORCH_SMALL_WU * FLOOR_MARK_WALL_SCORCH_SHARE) < 1e-3,
    '0.7 of the fighter table size');
  assert.ok(Math.abs(fm.ring.angle[moon] - Math.PI / 2) < 1e-3, 'angled facing the wall');
  assert.equal(slotsOf(fm, FLOOR_MARK_KIND.dent).length, 1, 'the dent is still recorded at the blow');

  // Below the heavy gate: nothing new.
  bus.emit('physics:impact', { aId: 1, bId: 99, dp: FLOOR_MARK_DENT_MIN_MOMENTUM - 1, pos: near });
  assert.equal(slotsOf(fm, FLOOR_MARK_KIND.scorch).length, 1, 'no half-moon under 6,000 momentum');

  // Hard, but far from any wall: dent only, no crescent.
  bus.emit('physics:impact', { aId: 2, bId: 99, dp: 8500, pos: { x: 100, z: 1000 } });
  assert.equal(slotsOf(fm, FLOOR_MARK_KIND.scorch).length, 1, 'no half-moon away from a wall');

  // A gunship mover against the west wall base: 0.7 of the heavy size, facing -x.
  const westFace = -FOUNDRY_HALL_HALF_X;
  bus.emit('physics:impact', { aId: 2, bId: 99, dp: 9000, pos: { x: westFace + 8, z: -500 } });
  scorches = slotsOf(fm, FLOOR_MARK_KIND.scorch);
  assert.equal(scorches.length, 2);
  const westMoon = scorches[1];
  assert.equal(fm.ring.worldX[westMoon], westFace);
  assert.equal(fm.ring.worldZ[westMoon], -500);
  assert.ok(Math.abs(visibleOf(fm, westMoon) - FLOOR_MARK_SCORCH_HEAVY_WU * FLOOR_MARK_WALL_SCORCH_SHARE) < 1e-3);
  assert.ok(Math.abs(Math.abs(fm.ring.angle[westMoon]) - Math.PI) < 1e-3, 'angled facing the west wall');

  // A partition face works the same way, on the side the blow came from.
  bus.emit('physics:impact', { aId: 1, bId: 99, dp: 9000, pos: { x: FOUNDRY_PARTITION_X - FOUNDRY_WALL_HALF_DEPTH - 10, z: 500 } });
  scorches = slotsOf(fm, FLOOR_MARK_KIND.scorch);
  assert.equal(scorches.length, 3, 'a partition blow crescents the partition base');
  assert.equal(fm.ring.worldX[scorches[2]], FOUNDRY_PARTITION_X - FOUNDRY_WALL_HALF_DEPTH);
  assert.equal(fm.ring.worldZ[scorches[2]], 500);

  // The east face of partition_e crescents on the east side too (its stored normal points west,
  // so the face must follow the blow, not the normal).
  bus.emit('physics:impact', { aId: 1, bId: 99, dp: 9000, pos: { x: FOUNDRY_PARTITION_X + FOUNDRY_WALL_HALF_DEPTH + 10, z: 500 } });
  scorches = slotsOf(fm, FLOOR_MARK_KIND.scorch);
  assert.equal(scorches.length, 4, 'an east-side partition blow crescents the east face');
  assert.equal(fm.ring.worldX[scorches[3]], FOUNDRY_PARTITION_X + FOUNDRY_WALL_HALF_DEPTH);
  assert.equal(fm.ring.worldZ[scorches[3]], 500);
  assert.ok(Math.abs(Math.abs(fm.ring.angle[scorches[3]]) - Math.PI) < 1e-3, 'angled facing the wall (-x from the east side)');
  fm.dispose();
});

test('no mark lands outside the hall', () => {
  const { fm, bus } = makeSystem([ship(1, 'fighter', 12), ship(3, 'capital', 60)]);
  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, pos: { x: FOUNDRY_HALL_HALF_X + 500, z: 0 } });
  bus.emit('entity:killed', { id: 3, type: 'ship', victimClass: 'capital', killerId: 99, pos: { x: 0, z: -FOUNDRY_HALL_HALF_Z - 500 } });
  assert.equal(fm.ring.activeCount, 0, 'deaths past the walls lay nothing on the deck');

  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, pos: { x: 10, z: 10 } });
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] !== 1) continue;
    assert.ok(Math.abs(fm.ring.worldX[i]) <= FOUNDRY_HALL_HALF_X && Math.abs(fm.ring.worldZ[i]) <= FOUNDRY_HALL_HALF_Z,
      `mark ${i} stays inside the hall`);
  }
  fm.dispose();
});

test('a settled scorch fades to 55% by 40 s, holds its floor, then retires at the pool max age; a retiring totem mark still reaches zero', () => {
  const { fm, bus } = makeSystem([ship(1, 'fighter', 12)]);
  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, pos: { x: 0, z: 0 } });
  const slot = slotsOf(fm, FLOOR_MARK_KIND.scorch)[0];
  const vis = {};
  fm.ring.computeSlotVisual(slot, vis);
  assert.equal(vis.alpha, 1, 'fresh soot is full strength');

  fm.ring.step(FLOOR_MARK_SCORCH_FADE_S / 2);
  fm.ring.computeSlotVisual(slot, vis);
  assert.ok(Math.abs(vis.alpha - (1 - (1 - FLOOR_MARK_SCORCH_AGED_ALPHA) * 0.5)) < 1e-6, 'halfway to the floor at 20 s');

  fm.ring.step(FLOOR_MARK_SCORCH_FADE_S / 2);
  fm.ring.computeSlotVisual(slot, vis);
  assert.equal(vis.alpha, FLOOR_MARK_SCORCH_AGED_ALPHA, 'settled at 55% by 40 s');

  fm.ring.step(17);
  fm.ring.computeSlotVisual(slot, vis);
  assert.equal(fm.ring.active[slot], 1, 'still there just before the pool max age');
  assert.equal(vis.alpha, FLOOR_MARK_SCORCH_AGED_ALPHA, 'never below the floor while settled');

  fm.ring.step(600);
  assert.equal(fm.ring.active[slot], 0, 'past the decal pool max age the settled mark retires');

  // The totem path shares KIND.scorch but retires to zero: the floor must not spare it.
  const totem = fm.addStrikeScorch(300, 300);
  assert.ok(totem >= 0);
  assert.equal(fm.ring.retireSlot(totem, 1), true);
  fm.ring.step(0.5);
  fm.ring.computeSlotVisual(totem, vis);
  const totemAged = 1 - (1 - FLOOR_MARK_SCORCH_AGED_ALPHA) * (0.5 / FLOOR_MARK_SCORCH_FADE_S);
  assert.ok(Math.abs(vis.alpha - 0.5 * totemAged) < 1e-3, 'a retiring mark fades through the floor line to zero');
  fm.ring.step(0.6);
  assert.equal(fm.ring.active[totem], 0, 'gone once its fade finishes');
  fm.dispose();
});

test('an aged scorch retires FROM its settled 55%: no flash back to full black', () => {
  const { fm, bus } = makeSystem([ship(1, 'fighter', 12)]);
  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, pos: { x: 0, z: 0 } });
  const slot = slotsOf(fm, FLOOR_MARK_KIND.scorch)[0];
  const vis = {};
  fm.ring.step(50);
  fm.ring.computeSlotVisual(slot, vis);
  assert.equal(vis.alpha, FLOOR_MARK_SCORCH_AGED_ALPHA, 'settled at the 55% floor');

  assert.equal(fm.ring.retireSlot(slot, 2), true);
  fm.ring.computeSlotVisual(slot, vis);
  assert.ok(Math.abs(vis.alpha - FLOOR_MARK_SCORCH_AGED_ALPHA) < 1e-3,
    'retirement begins at 0.55 (aged factor x retire fade), not a pop to 1.0');

  fm.ring.step(1);
  fm.ring.computeSlotVisual(slot, vis);
  assert.ok(Math.abs(vis.alpha - FLOOR_MARK_SCORCH_AGED_ALPHA * 0.5) < 1e-3, 'halfway through the retire fade');

  fm.ring.step(1.1);
  assert.equal(fm.ring.active[slot], 0, 'and it still reaches zero when the fade finishes');
  fm.dispose();
});

function scriptedStream() {
  const { fm, bus } = makeSystem([ship(1, 'fighter', 12), ship(2, 'gunship', 20), ship(3, 'capital', 60), wallEntity(99)]);
  bus.emit('entity:killed', { id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, pos: { x: 120, z: -240 } });
  bus.emit('entity:killed', { id: 2, type: 'ship', victimClass: 'gunship', killerId: 99, pos: { x: -480, z: 360 } });
  bus.emit('physics:impact', { aId: 2, bId: 99, dp: 8500, pos: { x: 200, z: FOUNDRY_HALL_HALF_Z - 10 } });
  bus.emit('entity:killed', { id: 3, type: 'ship', victimClass: 'capital', killerId: 99, pos: { x: 0, z: 0 } });
  const marks = [];
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] !== 1) continue;
    marks.push([
      fm.ring.kind[i], fm.ring.shape[i], fm.ring.worldX[i], fm.ring.worldZ[i],
      fm.ring.sizeX[i], fm.ring.sizeZ[i], fm.ring.angle[i], fm.ring.heat0[i],
    ]);
  }
  fm.dispose();
  return marks;
}

test('a fixed event stream lays identical marks on a fresh floor', () => {
  const first = scriptedStream();
  const second = scriptedStream();
  assert.ok(first.length >= 5, 'the stream laid kills, a dent and a half-moon');
  assert.deepEqual(second, first, 'same stream, same marks: sizes, places, angles and shapes');
});
