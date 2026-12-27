// SHIFT-25/31/32 look finishes, through their live producers:
//  - SHIFT-25: a boss-tier kill lays its scorch along `presentation.direction` (sideways blow,
//    sideways long scratch); a missing direction keeps the deterministic angle, and the mark
//    keeps its table size and pool capacity.
//  - SHIFT-31: outlaw (raider-livery) authored hulls break the side stripe at the repaired
//    panel seam (kind 10); clean civil hulls and the player's own hull keep straight paint,
//    and the break never touches the nose-band mark.
//  - SHIFT-32: wear concentrates on the exposed flank and nose bands (band weight, baked
//    edge-polish rubs and edge-weighted seams); the recessed centre wears least.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  FLOOR_MARK_CAPACITY,
  FLOOR_MARK_KIND,
  FLOOR_MARK_SCORCH_BOSS_WU,
  FLOOR_MARK_SCORCH_FILL,
  createFloorMarksSystem,
  isBossScorchClass,
  paintFloorMarkKind,
  scorchDirectionAngle,
} from '../src/render/floorMarks.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import {
  HULL_LAYOUT_GLSL,
  HULL_LAYOUT_KIND_OUTLAW_PATCHED,
  HULL_LAYOUT_REPAIR_SEAM_LONG,
  hullLayoutForAsset,
  hullLayoutHasSeamBreak,
  repairSeamMask,
} from '../src/render/illustratedHullLayout.js';
import { ILLUSTRATED_LIVERIES, illustratedLiveryForAsset } from '../src/render/illustratedLivery.js';
import {
  WEAR_EDGE_POLISH_SEGMENTS,
  WEAR_RASH_EDGE_V,
  WEAR_RASH_NOSE_U,
  WEAR_SHEET,
  wearBandWeight,
  wearPlanFor,
  wearSheetPixels,
} from '../src/render/illustratedWear.js';

// ---- SHIFT-25: direction -> angle (pure) -------------------------------------------------------

test('SHIFT-25: scorchDirectionAngle maps a hit direction to the deck angle, fallback otherwise', () => {
  assert.equal(scorchDirectionAngle({ x: 1, z: 0 }), 0);
  assert.ok(Math.abs(scorchDirectionAngle({ x: 0, z: 1 }) - Math.PI / 2) < 1e-12, 'sideways blow -> sideways mark');
  assert.ok(Math.abs(scorchDirectionAngle({ x: 0, z: -3 }) + Math.PI / 2) < 1e-12);
  assert.ok(Math.abs(scorchDirectionAngle({ x: -2, z: 0 }) - Math.PI) < 1e-12);
  assert.ok(Math.abs(scorchDirectionAngle({ x: 3, z: 3 }) - Math.PI / 4) < 1e-12, 'magnitude does not matter');
  // Missing or unusable directions take the caller's fallback untouched.
  assert.equal(scorchDirectionAngle(null, 1.25), 1.25);
  assert.equal(scorchDirectionAngle(undefined, -0.5), -0.5);
  assert.equal(scorchDirectionAngle({}, 0.75), 0.75);
  assert.equal(scorchDirectionAngle({ x: 0, z: 0 }, 2), 2, 'a zero vector is no direction');
  assert.equal(scorchDirectionAngle({ x: NaN, z: 1 }, 3), 3);
  assert.equal(scorchDirectionAngle({ x: 1, z: Infinity }, 4), 4);
  assert.equal(scorchDirectionAngle(null), 0, 'default fallback is 0');
  assert.equal(scorchDirectionAngle(null, null), null, 'a null fallback stays null (caller keeps its angle)');
  assert.equal(isBossScorchClass('capital'), true);
  assert.equal(isBossScorchClass('boss'), true);
  assert.equal(isBossScorchClass('gunship'), false);
  assert.equal(isBossScorchClass('fighter'), false);
});

// ---- SHIFT-25: direction -> angle (live kill route) --------------------------------------------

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
      const listenersFor = listeners.get(event);
      if (!listenersFor) return;
      for (const fn of listenersFor.slice()) fn(payload);
    },
  };
}

const ship = (id, shipClass, radius) => ({
  id, alive: true, type: 'ship', radius, pos: { x: 0, z: 0 }, data: { shipClass },
});

function makeSystem(entities) {
  const fm = createFloorMarksSystem(new THREE.Scene());
  const bus = createMiniBus();
  const state = {
    entities: new Map(entities.map((e) => [e.id, e])),
    run: { arenaId: FOUNDRY_ARENA_ID },
  };
  fm.bindBus(bus, state);
  fm.update(0, { active: true, hallCenter: { x: 0, z: 0 }, lamps: [] });
  return { fm, bus };
}

function scorchSlots(fm) {
  const out = [];
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] === 1 && fm.ring.kind[i] === FLOOR_MARK_KIND.scorch) out.push(i);
  }
  return out.sort((a, b) => fm.ring.birthOrder[a] - fm.ring.birthOrder[b]);
}

test('SHIFT-25: a boss kill with a hit direction lays its scorch along the blow, same size and pool', () => {
  const { fm, bus } = makeSystem([ship(3, 'capital', 60), ship(1, 'fighter', 12)]);
  bus.emit('entity:killed', {
    id: 3, type: 'ship', victimClass: 'capital', killerId: 99, cause: 'kinetic',
    pos: { x: 100, z: 100 }, presentation: { direction: { x: 0, z: 1 } },
  });
  bus.emit('entity:killed', {
    id: 1, type: 'ship', victimClass: 'fighter', killerId: 99, cause: 'kinetic',
    pos: { x: 200, z: 100 }, presentation: { direction: { x: 0, z: 1 } },
  });
  const [boss, fighter] = scorchSlots(fm);
  assert.ok(Math.abs(fm.ring.angle[boss] - Math.PI / 2) < 1e-6,
    'sideways (+z) blow leaves a sideways boss scorch');
  assert.ok(Math.abs(fm.ring.sizeX[boss] * FLOOR_MARK_SCORCH_FILL - FLOOR_MARK_SCORCH_BOSS_WU) < 1e-3,
    'boss table size unchanged (28 WU visible)');
  assert.equal(fm.ring.capacity, FLOOR_MARK_CAPACITY, 'pool capacity unchanged');
  assert.equal(fm.ring.heat0[boss], 0, 'still cold soot');
  assert.ok(Math.abs(fm.ring.angle[fighter] - Math.PI / 2) > 1e-3,
    'a non-boss kill keeps its deterministic angle, direction or not');
  fm.dispose();
});

test('SHIFT-25: a boss kill with no direction keeps the deterministic angle, repeatably', () => {
  const angleOf = () => {
    const { fm, bus } = makeSystem([ship(3, 'capital', 60)]);
    bus.emit('entity:killed', {
      id: 3, type: 'ship', victimClass: 'capital', killerId: 99, cause: 'kinetic', pos: { x: 100, z: 100 },
    });
    const slot = scorchSlots(fm)[0];
    const angle = fm.ring.angle[slot];
    fm.dispose();
    return angle;
  };
  const first = angleOf();
  assert.ok(Number.isFinite(first));
  assert.equal(angleOf(), first, 'same kill, same fallback angle on a fresh floor (no 0-degree snap)');
});

// ---- SHIFT-25: the long scratch in the tile ------------------------------------------------------

test('SHIFT-25: every scorch tile variant carries a long scratch along its axis', () => {
  const tilePx = 64;
  const width = tilePx * 6;
  const data = new Uint8Array(width * tilePx * 4);
  paintFloorMarkKind(FLOOR_MARK_KIND.scorch, data, tilePx);
  const at = (variant, px, py) => data[(py * width + variant * tilePx + px) * 4];
  let xSum = 0;
  let ySum = 0;
  for (let variant = 0; variant < 6; variant++) {
    let xArm = 0;
    let yArm = 0;
    for (let py = 0; py < tilePx; py++) {
      for (let px = 0; px < tilePx; px++) {
        const dx = (px + 0.5) / tilePx * 2 - 1;
        const dy = (py + 0.5) / tilePx * 2 - 1;
        if (Math.abs(dx) >= 0.80 && Math.abs(dx) <= 0.96 && Math.abs(dy) <= 0.09) {
          xArm = Math.max(xArm, at(variant, px, py));
        }
        if (Math.abs(dy) >= 0.80 && Math.abs(dy) <= 0.96 && Math.abs(dx) <= 0.09) {
          yArm = Math.max(yArm, at(variant, px, py));
        }
      }
    }
    assert.ok(xArm > 120, `variant ${variant}: the scratch reaches past the halo along the axis (${xArm})`);
    xSum += xArm;
    ySum += yArm;
  }
  assert.ok(xSum > 3 * ySum, 'the long axis is the scratch axis, not the cross axis');
});

// ---- SHIFT-31: outlaw stripe break -----------------------------------------------------------------

test('SHIFT-31: the seam break is true only for outlaw-patched layouts', () => {
  const outlawAssets = ['SF_WHOLESHIP_HELIOS_SPAN_REACH_V1', 'ashline_rig_production_v1'];
  for (const assetId of outlawAssets) {
    assert.equal(illustratedLiveryForAsset(assetId), ILLUSTRATED_LIVERIES.raider,
      `${assetId} wears the raider (outlaw) palette`);
    const layout = hullLayoutForAsset(assetId);
    assert.equal(layout.kind, HULL_LAYOUT_KIND_OUTLAW_PATCHED);
    assert.equal(hullLayoutHasSeamBreak(layout), true, `${assetId} breaks the stripe at the repair seam`);
  }
  const cleanAssets = [
    'SF_WHOLESHIP_HELIOS_LARK', // civil helios: straight paint
    'SF_BASTION_PRODUCTION_V1', // patrol grammar
    'SF_K0_KESTREL_BORROWED_TIME_V4', // the player's own hull: never patched
    'SF_WHOLESHIP_YARD_TUG', // working craft
  ];
  for (const assetId of cleanAssets) {
    assert.notEqual(illustratedLiveryForAsset(assetId), ILLUSTRATED_LIVERIES.raider, assetId);
    assert.equal(hullLayoutHasSeamBreak(hullLayoutForAsset(assetId)), false, `${assetId} keeps straight paint`);
  }
  assert.equal(hullLayoutHasSeamBreak(null), false);
  assert.equal(hullLayoutHasSeamBreak({ kind: 1 }), false);
  assert.equal(hullLayoutHasSeamBreak({ kind: HULL_LAYOUT_KIND_OUTLAW_PATCHED }), true);
});

test('SHIFT-31: the repair seam sits on a panel seam, aft of the nose mark, and cuts only the stripe', () => {
  assert.equal(repairSeamMask(HULL_LAYOUT_REPAIR_SEAM_LONG), 1, 'full break on the seam');
  assert.equal(repairSeamMask(HULL_LAYOUT_REPAIR_SEAM_LONG + 0.1), 0, 'gone a panel away');
  assert.equal(repairSeamMask(0.26), 0, 'nothing at the nose band (0.22..0.30): the player mark is never covered');
  assert.equal(repairSeamMask(NaN), 0);
  // The seam is where the panel grid already draws one: (x + 0.51) * 7 is an integer there.
  assert.ok(Math.abs((HULL_LAYOUT_REPAIR_SEAM_LONG + 0.51) * 7 - 3) < 1e-9);
});

test('SHIFT-31: GLSL gates the break on the outlaw kind and applies it to sfStripe only', () => {
  assert.match(HULL_LAYOUT_GLSL, /float sfOutlaw = \(sfLayoutKind > 9\.5 && sfLayoutKind < 10\.5\) \? 1\.0 : 0\.0;/);
  assert.match(HULL_LAYOUT_GLSL, /sfStripe \*= 1\.0 - sfOutlaw \* sfRepairSeam \* 0\.92;/);
  assert.match(HULL_LAYOUT_GLSL, /float sfMark = sfNoseBand \* \(0\.32 \+ 0\.68 \* sfDeck\) \+ sfStripe \* 0\.5;/,
    'the nose-band mark enters sfMark unbroken');
  assert.ok(HULL_LAYOUT_GLSL.indexOf('sfStripe *=') < HULL_LAYOUT_GLSL.indexOf('float sfMark'),
    'the break is cut before sfMark is built, from the stripe term alone');
  assert.match(HULL_LAYOUT_GLSL, /sfLayoutKind > 9\.5 && sfLayoutKind < 10\.5\) \{\s*\/\/ Outlaw-patched/,
    'kind 10 keeps the generic-ship grammar in the branch chain');
});

// ---- SHIFT-32: wear bands ---------------------------------------------------------------------------

test('SHIFT-32: band weight is full on the flank and nose edges, zero in the recessed centre', () => {
  assert.equal(wearBandWeight(0.5, 0.5), 0, 'recessed centre');
  assert.equal(wearBandWeight(0.5, 0.2), 0, 'recessed flank paint');
  assert.ok(wearBandWeight(0.5, 0.01) > 0.9, 'port flank edge');
  assert.ok(wearBandWeight(0.5, 0.99) > 0.9, 'starboard flank edge');
  assert.ok(wearBandWeight(0.99, 0.5) > 0.9, 'nose edge');
  assert.ok(wearBandWeight(0.95, 0.5) > wearBandWeight(0.5, 0.5), 'nose band beats recessed');
  assert.ok(wearBandWeight(0.5, 0.02) > wearBandWeight(0.5, 0.05), 'weight falls off the flank edge inward');
  assert.equal(wearBandWeight(NaN, NaN), 0, 'non-finite reads recessed, never an edge');
});

test('SHIFT-32: every class bakes rim polish on the flank/nose bands and brighter seams at the edges', () => {
  for (const classId of ['hitch', 'raider-light', 'raider-medium', 'raider-heavy']) {
    const plan = wearPlanFor(classId);
    assert.equal(plan.edgePolish.length, WEAR_EDGE_POLISH_SEGMENTS, classId);
    for (const b of plan.edgePolish) {
      const onFlank = Math.min(b.v, 1 - (b.v + b.dv)) < WEAR_RASH_EDGE_V;
      const onNose = b.u > WEAR_RASH_NOSE_U;
      assert.ok(onFlank || onNose, `${classId}: polish segment sits on an exposed band (${JSON.stringify(b)})`);
    }
    assert.ok(plan.edgePolish.some((b) => b.u > WEAR_RASH_NOSE_U), `${classId}: nose-edge polish present`);
    assert.ok(plan.edgePolish.some((b) => b.v < WEAR_RASH_EDGE_V), `${classId}: port flank polish present`);
    assert.ok(plan.edgePolish.some((b) => b.v > 1 - WEAR_RASH_EDGE_V), `${classId}: starboard flank polish present`);
  }

  const classId = 'raider-medium';
  const plan = wearPlanFor(classId);
  const data = wearSheetPixels(classId);
  const N = WEAR_SHEET;
  const at = (u, v, ch) => data[
    (Math.min(N - 1, Math.floor(v * N)) * N + Math.min(N - 1, Math.floor(u * N))) * 4 + ch];
  // Rim polish is bright at every segment midpoint (channel B: the polished lit edge).
  for (const b of plan.edgePolish) {
    assert.ok(at(b.u + b.du / 2, b.v + b.dv / 2, 2) > 100, `polish midpoint bright at u=${b.u.toFixed(2)} v=${b.v.toFixed(2)}`);
  }
  // Seams read brighter where they meet the exposed flanks than across the recessed centre.
  const seamX = Math.round(plan.seams[2] * N);
  const seamAt = (y) => data[(y * N + seamX) * 4 + 3];
  assert.ok(seamAt(8) > seamAt(N / 2), `seam flank ${seamAt(8)} beats centre ${seamAt(N / 2)}`);
  assert.ok(seamAt(N / 2) > 0, 'the recessed seam is dimmer, not erased');
  // No polish rash appears away from the edges and raised runners.
  for (let y = 0; y < N; y += 7) {
    for (let x = 0; x < N; x += 7) {
      if (data[(y * N + x) * 4 + 2] > 0) {
        const u = x / N;
        const v = y / N;
        const onRail = plan.runs.some(([a, b, beam, width, skew]) =>
          u >= a - 1 / N && u <= b && Math.abs(v - beam - skew * (u - a) / (b - a)) <= (width + 4) / N);
        assert.ok(onRail || v < WEAR_RASH_EDGE_V || v > 1 - WEAR_RASH_EDGE_V || u > WEAR_RASH_NOSE_U,
          `rash off-band at u=${u.toFixed(3)} v=${v.toFixed(3)}`);
      }
    }
  }
});
