// CX-182 — Unit & performance tests for src/render/floorMarks.js
// Covers: 512-mark ring (reuse, 2 s fade, zero pop over a 10-minute run), the 6x6 mark atlas and
// what each kind must read as, cooling timelines, the light seam (CX-181 field -> hall lamps -> key
// light), laid shadows (eligibility, own-mesh footprint, one draw across kinds, sweep, tumble, throw),
// event wiring, steady buffer identity, optional retained heap, and the reported 0.3 ms CPU target.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  FLOOR_MARK_BURNING_MAX_LIFE_S,
  FLOOR_MARK_CAPACITY,
  FLOOR_MARK_COLORS,
  FLOOR_MARK_DENT_FILL,
  FLOOR_MARK_DENT_MASSIVE_MOMENTUM,
  FLOOR_MARK_DENT_MAX_SIZE_WU,
  FLOOR_MARK_DENT_MIN_MOMENTUM,
  FLOOR_MARK_DENT_MIN_SIZE_WU,
  FLOOR_MARK_KIND,
  FLOOR_MARK_KIND_COUNT,
  FLOOR_MARKS_FRAGMENT_SHADER,
  FLOOR_MARK_PRESS_FILL,
  FLOOR_MARK_PRESS_GLOW_S,
  FLOOR_MARK_RETIRE_FADE_S,
  FLOOR_MARK_SCORCH_FILL,
  FLOOR_MARK_SLAG_FILL,
  FLOOR_MARK_SLAG_SIZE_WU,
  FLOOR_MARK_SLAG_COOL_S,
  FLOOR_MARK_SHADOW_COLOR_HEX,
  FLOOR_MARK_SHADOW_EDGE_TIP_WU,
  FLOOR_MARK_SHADOW_MAX_DARKNESS,
  SHIP_CONTACT_STRENGTH,
  SHIP_SHADOW_MIN_STRENGTH,
  FLOOR_MARK_SHADOW_MAX_LEN_MULT,
  FLOOR_MARK_SHADOW_MAX_SHEAR,
  FLOOR_MARK_SHADOW_MAX_VEL_STRETCH,
  FLOOR_MARK_SHADOW_MIN_SHEAR,
  FLOOR_MARK_SHAPES_PER_KIND,
  FLOOR_MARK_SLAG_COOL_S as SLAG_COOL,
  FOUNDRY_FLOOR_LAMPS,
  FOUNDRY_FLOOR_OBSTACLES,
  FOUNDRY_FLOOR_THROATS,
  SHADOW_APPEAR_S,
  SHADOW_FOOTPRINT_ATLAS_PX,
  SHADOW_FOOTPRINT_PX,
  SHADOW_FOOTPRINT_SLOT_PX,
  FloorMarkRing,
  collectShadowLeaves,
  computeShadowInstance,
  createFloorMarkAtlasData,
  createFloorMarksSystem,
  createFootprintBaker,
  dentSizeForMomentum,
  isShadowCasterEntity,
  sampleLightDirectionField,
  shadowBoxForGeometry,
} from '../src/render/floorMarks.js';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { BROOD_FAMILIES } from '../src/data/broodKinds.js';
import { lightBody, drawRows } from './helpers/lightRows.mjs';
import { FOUNDRY_FLOOR_TOP_Y } from '../src/data/foundryHall.js';
import { createFoundryStoredLightDirection } from '../src/render/arenaSets/foundryStoredLightDirection.js';
import {
  combineOpeningProducerCensuses, createOpeningProducerCensus, createOpeningSubmissionPlan,
} from '../src/render/openingSubmissionPlan.js';

const TILE = 64;
const KEY_LIGHT = { x: -195, y: 425, z: -316 };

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

/** A Wasp-shaped model: an opaque hull body, a transparent plume, an additive glow, under a hull pivot. */
function makeShipMesh(id, variant = 0) {
  const root = new THREE.Group();
  const hull = new THREE.Group();
  hull.name = 'HullPivot';
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(14 + variant * 6, 4, 8),
    new THREE.MeshLambertMaterial({ color: 0x8899aa }),
  );
  body.name = 'HullBody';
  hull.add(body);
  const plume = new THREE.Mesh(
    new THREE.ConeGeometry(2, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0x44ccff, transparent: true, opacity: 0.6 }),
  );
  plume.name = 'ThrusterPlume';
  hull.add(plume);
  const glow = new THREE.Mesh(
    new THREE.SphereGeometry(3, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true }),
  );
  glow.name = 'ShieldGlow';
  hull.add(glow);
  root.add(hull);
  root.userData.hull = hull;
  root.userData.shipId = id;
  return root;
}

function cloneShipMesh(template) {
  const root = new THREE.Group();
  const hull = template.userData.hull.clone(true);
  root.add(hull);
  root.userData.hull = hull;
  root.userData.shipId = template.userData.shipId;
  return root;
}

/** Stands in for the GPU bake: records what would be drawn and hands out slots. */
function makeStubBaker(slotCount = 63) {
  const baked = [];
  const free = Array.from({ length: slotCount }, (_, i) => slotCount - 1 - i);
  const released = [];
  return {
    baked,
    released,
    texture: null,
    slotCount,
    acquireSlot() { return free.pop() ?? -1; },
    releaseSlot(slot) { released.push(slot); free.push(slot); },
    slotUniform(slot) { return [(slot % 8) / 8, Math.floor(slot / 8) / 8, 112 / 1024, 112 / 1024]; },
    bake(box, slot) { baked.push({ slot, leaves: box.leaves.length, span: box.span, minY: box.minY, cx: box.cx, cz: box.cz }); return true; },
    warm() {},
    dispose() {},
  };
}

function decodeInstance(arr, i) {
  const o = i * 16;
  const bx = [arr[o], arr[o + 2]], bz = [arr[o + 8], arr[o + 10]];
  const worldSweep = [arr[o + 4], arr[o + 5]];
  const body = [arr[o + 12], arr[o + 14]];
  return {
    bx, bz, worldSweep, body,
    t: [body[0] + worldSweep[0], body[1] + worldSweep[1]],
    tileX: Math.hypot(...bx), tileZ: Math.hypot(...bz),
    throwDir: [arr[o + 9], arr[o + 1]],
    stretch: arr[o + 6], strength: arr[o + 11],
    penumbra: arr[o + 7], spanWu: arr[o + 15],
  };
}

function tilePixel(data, kind, variant, fx, fy) {
  // fx, fy run -1..1 across the tile (fy up is +1).
  const px = Math.min(TILE - 1, Math.max(0, Math.round((fx + 1) * 0.5 * TILE - 0.5)));
  const py = Math.min(TILE - 1, Math.max(0, Math.round((fy + 1) * 0.5 * TILE - 0.5)));
  const o = ((kind * TILE + py) * (TILE * FLOOR_MARK_SHAPES_PER_KIND) + variant * TILE + px) * 4;
  return [data[o] / 255, data[o + 1] / 255, data[o + 2] / 255, data[o + 3] / 255];
}

test('the floor-mark atlas bakes deterministically, and each kind reads as what it is', () => {
  const a = createFloorMarkAtlasData();
  const b = createFloorMarkAtlasData();
  assert.equal(a.width, TILE * FLOOR_MARK_SHAPES_PER_KIND);
  assert.equal(a.height, TILE * FLOOR_MARK_KIND_COUNT);
  assert.deepEqual(a.data, b.data, 'atlas bake is deterministic');
  const d = a.data;

  for (let kind = 0; kind < FLOOR_MARK_KIND_COUNT; kind++) {
    const sums = [];
    for (let variant = 0; variant < FLOOR_MARK_SHAPES_PER_KIND; variant++) {
      let alpha = 0;
      let r = 0;
      let g = 0;
      let bl = 0;
      for (let py = 0; py < TILE; py++) {
        for (let px = 0; px < TILE; px++) {
          const o = ((kind * TILE + py) * a.width + (variant * TILE + px)) * 4;
          r += d[o];
          g += d[o + 1];
          bl += d[o + 2];
          alpha += d[o + 3];
        }
      }
      assert.ok(alpha > 15000, `tile (${kind},${variant}) has visible coverage`);
      sums.push(alpha + r * 3 + g * 5 + bl * 7);
    }
    assert.ok(new Set(sums).size >= 5, `kind ${kind} produces distinct shape variants`);
  }

  // Scorch: a filled burn, never an asterisk and never a stamped star. Dense and dark in its
  // heart, ragged and asymmetric at the edge, as wide on the deck as the table says, and cold:
  // nothing it lays may outshine the lamp pool (only slag and the press rim may).
  for (let variant = 0; variant < FLOOR_MARK_SHAPES_PER_KIND; variant++) {
    let heartAlpha = 0;
    let heartR = 0;
    let n = 0;
    for (let i = 0; i < 400; i++) {
      const ang = i * 2.39996;
      const dist = 0.14 * Math.sqrt((i % 20) / 20);
      const [r, , , al] = tilePixel(d, FLOOR_MARK_KIND.scorch, variant, Math.cos(ang) * dist, Math.sin(ang) * dist);
      heartAlpha += al;
      heartR += r;
      n += 1;
    }
    assert.ok(heartAlpha / n > 0.98, `scorch ${variant} heart is filled (${(heartAlpha / n).toFixed(3)})`);
    assert.ok(heartR / n > 0.85, `scorch ${variant} heart is dense and dark (${(heartR / n).toFixed(3)})`);
    const radii = [];
    for (let k = 0; k < 24; k++) {
      const ang = (k / 24) * Math.PI * 2;
      let edge = 0;
      for (let s = 1; s <= 100; s++) {
        const dist = s / 100;
        if (tilePixel(d, FLOOR_MARK_KIND.scorch, variant, Math.cos(ang) * dist, Math.sin(ang) * dist)[3] > 0.5) edge = dist;
      }
      radii.push(edge);
    }
    const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
    assert.ok(Math.max(...radii) - Math.min(...radii) > 0.18, `scorch ${variant} edge is ragged (${(Math.max(...radii) - Math.min(...radii)).toFixed(3)})`);
    assert.ok(mean / FLOOR_MARK_SCORCH_FILL > 0.9 && mean / FLOOR_MARK_SCORCH_FILL < 1.1,
      `scorch ${variant} burns as wide as blast radius x 0.8 (${(mean / FLOOR_MARK_SCORCH_FILL).toFixed(2)})`);
    let hot = 0;
    for (let py = 0; py < TILE; py++) {
      for (let px = 0; px < TILE; px++) {
        hot += tilePixel(d, FLOOR_MARK_KIND.scorch, variant, (px + 0.5) / TILE * 2 - 1, (py + 0.5) / TILE * 2 - 1)[2];
      }
    }
    assert.equal(hot, 0, `scorch ${variant} carries no heat: a burn is soot, never lit`);
  }

  // Scrape: thin bare-steel lines in a faint haze, never a solid bar.
  for (let variant = 0; variant < FLOOR_MARK_SHAPES_PER_KIND; variant++) {
    let steel = 0;
    let runs = 0;
    let wasSteel = false;
    let runWidth = 0;
    for (let py = 0; py < TILE; py++) {
      for (let px = 0; px < TILE; px++) {
        const o = ((FLOOR_MARK_KIND.scrape * TILE + py) * a.width + (variant * TILE + px)) * 4;
        const isSteel = d[o + 1] > 110;
        if (isSteel) steel += 1;
        if (px === TILE >> 1) {
          if (isSteel && !wasSteel) runs += 1;
          if (isSteel) runWidth += 1;
          wasSteel = isSteel;
        }
      }
    }
    assert.ok(steel / (TILE * TILE) > 0.05 && steel / (TILE * TILE) < 0.30, `scrape ${variant} steel covers ${((steel / (TILE * TILE)) * 100).toFixed(1)}% of its band`);
    assert.ok(runs > 0 && runs <= 3, `scrape ${variant} centre column crosses ${runs} scratches`);
    assert.ok(runWidth / runs / (TILE / 2) <= 0.24, `scrape ${variant} scratches are thin`);
  }
  assert.ok(tilePixel(d, FLOOR_MARK_KIND.scrape, 0, 0, 0)[3] > 0, 'scrape has coverage where a scratch runs');
  // ...and straight: each mark is one segment of a body's path along the deck.
  for (let variant = 0; variant < FLOOR_MARK_SHAPES_PER_KIND; variant++) {
    let lo = Infinity;
    let hi = -Infinity;
    for (let px = 13; px < TILE - 13; px++) {
      const dx = ((px + 0.5) / TILE) * 2 - 1;
      // Where the middle scratch's steel sits in this column (its centre of weight).
      let weight = 0;
      let moment = 0;
      for (let py = 22; py < 42; py++) {
        const dy = ((py + 0.5) / TILE) * 2 - 1;
        const s = tilePixel(d, FLOOR_MARK_KIND.scrape, variant, dx, dy)[1];
        weight += s;
        moment += s * dy;
      }
      // A scratch is interrupted: where it is worn through, there is no line to follow.
      if (weight < 0.45 * 255) continue;
      const centre = moment / weight;
      lo = Math.min(lo, centre);
      hi = Math.max(hi, centre);
    }
    assert.ok(hi - lo < 0.09, `scrape ${variant} runs straight (${(hi - lo).toFixed(3)})`);
  }

  // Dent: dark on the side toward the light (local -45 degrees), one bright lip away from it.
  const dentToward = tilePixel(d, FLOOR_MARK_KIND.dent, 0, -0.4, -0.4);
  const dentAcross = tilePixel(d, FLOOR_MARK_KIND.dent, 0, 0.4, 0.4);
  const dentAway = tilePixel(d, FLOOR_MARK_KIND.dent, 0, 0.62, 0.62);
  assert.ok(dentToward[0] > 0.35 && dentToward[1] < 0.2, 'dent is shaded toward the light');
  assert.ok(dentToward[0] > dentAcross[0] + 0.2, 'the dish is darker on the light-facing side');
  assert.ok(dentAway[1] > 0.45, 'dent keeps a bright lip away from the light');

  // Slag: a wide splash, hottest at the heart.
  const slagCentre = tilePixel(d, FLOOR_MARK_KIND.slagSplash, 0, 0, 0);
  assert.ok(slagCentre[3] > 0.95 && slagCentre[2] > 0.8, 'slag heart is molten');
  const slagFringe = Array.from({ length: 12 }, (_, i) => {
    const theta = i * Math.PI / 6;
    return tilePixel(d, FLOOR_MARK_KIND.slagSplash, 0, Math.cos(theta) * 0.6, Math.sin(theta) * 0.6)[3];
  });
  assert.ok(slagFringe.filter(alpha => alpha > 0.5).length >= 3, 'several lobes reach the splash fringe');
  assert.ok(slagFringe.some(alpha => alpha < 0.2), 'the fringe retains gaps between lobes');

  // Press print: a dull pressed plate with one thin rim, never a hollow window frame.
  const pressCentre = tilePixel(d, FLOOR_MARK_KIND.pressPrint, 0, 0.05, 0.05);
  const pressRim = tilePixel(d, FLOOR_MARK_KIND.pressPrint, 0, 0.88, 0.0);
  assert.ok(pressCentre[0] > 0.4 && pressCentre[0] < 0.72, `press plate is a subtle dark (${pressCentre[0].toFixed(2)})`);
  assert.ok(pressCentre[1] < 0.1, 'press plate interior carries no rim');
  assert.ok(pressRim[1] > 0.5, 'press rim is a thin bright line at the throat edge');
});

test('120-mark ring: fills to the shared cap, oldest fades smoothly over 2 s before reuse, nothing pops across a 10-minute run', () => {
  const ring = new FloorMarkRing(FLOOR_MARK_CAPACITY);
  assert.equal(ring.capacity, 120);

  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    const slot = ring.add('scorch', i * 10, i * -5, 24, i * 0.3, 0.5);
    assert.equal(slot, i);
  }
  assert.equal(ring.activeCount, FLOOR_MARK_CAPACITY);

  const vis = {};
  ring.computeSlotVisual(0, vis);
  assert.equal(vis.active, true);
  assert.equal(vis.alpha, 1.0);
  assert.equal(vis.retiring, false);

  // Insert one more mark: slot 0 begins retiring over 2.0 s instead of popping out.
  ring.add('dent', 9999, -9999, 36, 1.2, 0);
  ring.computeSlotVisual(0, vis);
  assert.equal(vis.retiring, true, 'oldest slot enters 2 s retire fade');
  assert.equal(vis.alpha, 1.0, 'oldest slot does not snap down on frame 0');

  const dt = 1 / 60;
  for (let f = 0; f < 60; f++) ring.step(dt);
  ring.computeSlotVisual(0, vis);
  assert.equal(vis.retiring, true);
  assert.ok(Math.abs(vis.alpha - 0.5) < 0.02, `expected ~0.5 alpha at 1.0 s, got ${vis.alpha}`);

  for (let f = 0; f < 61; f++) ring.step(dt);
  ring.computeSlotVisual(0, vis);
  assert.equal(vis.active, true);
  assert.equal(vis.retiring, false);
  assert.equal(vis.kind, FLOOR_MARK_KIND.dent);
  assert.equal(vis.worldX, 9999);
  assert.equal(vis.worldZ, -9999);
  assert.equal(ring.reusedCount, 1);

  // A full 10-minute run (600 s at 60 Hz = 36,000 ticks; 3.5 marks/s = ~2,100 marks).
  const prevAlpha = new Float32Array(FLOOR_MARK_CAPACITY);
  const prevBirth = new Uint32Array(FLOOR_MARK_CAPACITY);
  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    ring.computeSlotVisual(i, vis);
    prevAlpha[i] = vis.alpha;
    prevBirth[i] = ring.birthOrder[i];
  }

  let totalAdded = FLOOR_MARK_CAPACITY + 1;
  let maxDropOnLiveSlot = 0;
  let popsDetected = 0;
  const maxAllowedFadeStep = (dt / FLOOR_MARK_RETIRE_FADE_S) + 0.015;

  for (let tick = 0; tick < 600 * 60; tick++) {
    if (tick % 17 === 0) {
      ring.add(tick % FLOOR_MARK_KIND_COUNT, (tick * 13) % 2000 - 1000, (tick * 29) % 1600 - 800, 26, (tick % 628) / 100, 0.9);
      totalAdded += 1;
    }
    ring.step(dt);

    for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
      ring.computeSlotVisual(i, vis);
      const curBirth = ring.birthOrder[i];
      if (curBirth !== prevBirth[i]) {
        if (prevAlpha[i] > 0.03) popsDetected += 1;
      } else if (vis.active && ring.retiring[i] === 1) {
        const drop = prevAlpha[i] - vis.alpha;
        if (drop > maxDropOnLiveSlot) maxDropOnLiveSlot = drop;
      }
      prevAlpha[i] = vis.alpha;
      prevBirth[i] = curBirth;
    }
  }

  assert.ok(totalAdded > 2000, `simulated ${totalAdded} marks across 10 minutes`);
  assert.ok(ring.activeCount <= FLOOR_MARK_CAPACITY, 'ring stays within the shared cap');
  assert.ok(ring.reusedCount > 1500, `reused ${ring.reusedCount} slots over 10 minutes`);
  assert.equal(popsDetected, 0, 'zero slots popped before reaching 0 opacity');
  assert.ok(maxDropOnLiveSlot <= maxAllowedFadeStep,
    `retiring fade step ${maxDropOnLiveSlot.toFixed(4)} stayed within the 2 s ramp`);
});

test('mark cooling timelines and the dent momentum scale match the CX-182 and CX-018 tables', () => {
  const ring = new FloorMarkRing(32);
  const vis = {};

  // Slag splash: cools over 4.0 s, remains as a black stain for the run.
  const sSlot = ring.add('slagSplash', 40, 40, 60, 0, 1.0);
  ring.step(2.0);
  ring.computeSlotVisual(sSlot, vis);
  assert.ok(vis.heat > 0.15, 'slag splash still glowing at 2 s');
  ring.step(2.5);
  ring.computeSlotVisual(sSlot, vis);
  assert.equal(vis.active, true, 'cooled slag splash stays as a black stain');
  assert.equal(vis.heat, 0, 'slag splash cools to black by 4 s');
  assert.equal(vis.alpha, 1.0);

  // Press print: 2.0 s of rim glow, remains for the run.
  const pSlot = ring.add('pressPrint', -40, 40, 92, 0, 1.0, 48);
  ring.step(1.0);
  ring.computeSlotVisual(pSlot, vis);
  assert.ok(vis.heat > 0.15, 'press print still glowing at 1 s');
  ring.step(1.5);
  ring.computeSlotVisual(pSlot, vis);
  assert.equal(vis.active, true);
  assert.equal(vis.heat, 0, 'press print glow finishes by 2 s');

  // Scorch: soot from the first frame. However hot the event that laid it, it never glows: only
  // slag and the press rim may outshine a lamp pool.
  const cSlot = ring.add('scorch', -40, -40, 40, 0, 1.0);
  ring.computeSlotVisual(cSlot, vis);
  assert.equal(vis.heat, 0, 'a scorch carries no heat when laid');
  assert.equal(ring.step(0.5), false, 'and a scorch never changes its look, so it never re-syncs the ring');

  assert.equal(dentSizeForMomentum(5999), 0);
  assert.equal(dentSizeForMomentum(FLOOR_MARK_DENT_MIN_MOMENTUM), FLOOR_MARK_DENT_MIN_SIZE_WU);
  assert.equal(dentSizeForMomentum(FLOOR_MARK_DENT_MASSIVE_MOMENTUM), FLOOR_MARK_DENT_MAX_SIZE_WU);
  assert.equal(dentSizeForMomentum(45000), FLOOR_MARK_DENT_MAX_SIZE_WU);
});

test('light seam: the stored field decides direction and strength, a low fire decides reach, then the key light', () => {
  const out = {};
  // No field, no lamps: the Balanced key light lays the shadow away from itself.
  sampleLightDirectionField(null, 0, 0, { x: -200, y: 100, z: 0 }, out, []);
  assert.deepEqual(Object.keys(out).sort(), ['awayX', 'awayZ', 'shear', 'strength'], 'a caller-owned sample gains no fields');
  assert.ok(Math.abs(out.awayX - 1) < 1e-5 && Math.abs(out.awayZ) < 1e-5, 'shadow lays away from key light');
  assert.ok(Math.abs(out.shear - 2.0) < 1e-5, 'shear equals horiz/y clamped to [1.2, 6.0]');
  assert.equal(out.strength, 1.0);

  // A grid field (CX-181 §4.3 shape): low fire toward (-0.6, 0.8), strength 0.35, shear 5.2.
  const w = 260;
  const h = 200;
  const data = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([-0.6, 0.8, 0.35, 5.2], i * 4);
  const field = { width: w, height: h, minX: -2600, maxX: 2600, minZ: -2000, maxZ: 2000, data };
  sampleLightDirectionField(field, 120, 260, null, out, []);
  assert.ok(Math.abs(out.awayX + 0.6) < 1e-5);
  assert.ok(Math.abs(out.awayZ - 0.8) < 1e-5);
  assert.ok(Math.abs(out.strength - 0.35) < 1e-5);
  assert.ok(Math.abs(out.shear - 5.2) < 1e-5);

  // An invalid texel lays no shadow and never falls through to the key light.
  const sampleField = {
    sample(x, z, o) { o.awayX = 0; o.awayZ = 0; o.strength = x < 0 ? 0 : 0.6; o.shear = 0; return o; },
  };
  sampleLightDirectionField(sampleField, -5, 0, null, out, []);
  assert.equal(out.strength, 0, 'invalid texel keeps strength 0');
  sampleLightDirectionField(sampleField, 5, 0, null, out, []);
  assert.ok(Math.abs(out.strength - 0.6) < 1e-6, 'the field strength is kept as painted');

  // The hall's real lamps, taken from the light bake's own spec.
  assert.ok(FOUNDRY_FLOOR_LAMPS.length > 80, 'lamps come from the Foundry light bake spec');
  const hearth = FOUNDRY_FLOOR_LAMPS.find(lamp => lamp.fire && lamp.x === 0 && lamp.z === 0);
  assert.ok(hearth, 'the hearth is one of them');
  const light = { awayX: 0, awayZ: 0, shear: 0, strength: 0, lamp: 0 };
  // One nearby flood dominates the key direction and keeps the shadow short.
  const flood = { x: 0, z: 0, radius: 120, strength: 1, fire: false };
  sampleLightDirectionField(null, 12, 0, KEY_LIGHT, light, [flood]);
  assert.ok(light.awayX > 0.99 && light.awayZ > 0 && light.awayZ < 0.03, 'the flood dominates with a small contribution from the key');
  assert.ok(Math.abs(light.shear - FLOOR_MARK_SHADOW_MIN_SHEAR) < 1e-6, 'a flood lays 1.2');
  assert.ok(light.strength > 0.8, 'strong beside a lamp');
  // Near the hearth it points straight out from the fire and is laid far.
  // A wide fire at the hearth's seat: the hall's own is tuned for looks.
  const hearthLamps = [{ ...hearth, radius: 275, strength: 1 }];
  const hearthKey = { x: -200, y: 100, z: 0 };
  sampleLightDirectionField(null, 120, 0, hearthKey, light, hearthLamps);
  assert.ok(Math.abs(light.awayX - 1) < 1e-6 && Math.abs(light.awayZ) < 1e-6, 'points away from the hearth');
  assert.ok(light.shear >= FLOOR_MARK_SHADOW_MAX_SHEAR - 1e-6, `a low fire lays up to 6 (got ${light.shear.toFixed(2)})`);
  // The reach grows continuously with distance from the fire: no pop when a body crosses a boundary.
  let prev = FLOOR_MARK_SHADOW_MIN_SHEAR;
  for (let x = 10; x <= 150; x += 2) {
    sampleLightDirectionField(null, x, 0, hearthKey, light, hearthLamps);
    assert.ok(light.shear >= prev - 1e-9, 'reach never jumps back toward the fire');
    assert.ok(light.shear - prev < 0.6, 'reach changes smoothly');
    prev = light.shear;
  }
  // With the field present the field decides direction and strength; the fire only lengthens.
  const hearthField = { sample(x, z, o) { o.awayX = 0; o.awayZ = 1; o.strength = 0.5; o.shear = 0; return o; } };
  sampleLightDirectionField(hearthField, 120, 0, KEY_LIGHT, light, hearthLamps);
  assert.ok(Math.abs(light.awayX) < 1e-6 && Math.abs(light.awayZ - 1) < 1e-6, 'direction from the field');
  assert.ok(Math.abs(light.strength - 0.5) < 1e-6, 'strength from the field');
  assert.ok(light.shear > FLOOR_MARK_SHADOW_MIN_SHEAR + 2, 'reach from the low fire');
  assert.ok(light.lamp > 0.3 && light.lamp <= 1, 'an owned sample also learns how lit the floor is');
  // ...and with the field answering, no flood is visited any more: it has had its say. The fires
  // still are, because only they know how far a shadow should be laid.
  let floodVisits = 0;
  let fireVisits = 0;
  const countedLamps = FOUNDRY_FLOOR_LAMPS.map(lamp => ({
    ...lamp,
    get x() { if (lamp.fire) fireVisits += 1; else floodVisits += 1; return lamp.x; },
  }));
  const fireCount = FOUNDRY_FLOOR_LAMPS.filter(lamp => lamp.fire).length;
  sampleLightDirectionField(hearthField, 120, 0, KEY_LIGHT, light, countedLamps);
  assert.equal(floodVisits, 0, 'the stored field answers: no flood is visited');
  assert.equal(fireVisits, fireCount, 'every fire is visited, for reach');
  floodVisits = 0;
  sampleLightDirectionField(null, 120, 0, KEY_LIGHT, light, countedLamps);
  assert.equal(floodVisits, FOUNDRY_FLOOR_LAMPS.length - fireCount, 'with no field the floods decide again');
});

test('indexed Foundry lighting matches a live full scan across deck seams, overlaps and dark space', () => {
  const live = FOUNDRY_FLOOR_LAMPS.slice();
  const stored = { sample(x, z, o) { o.awayX = 3; o.awayZ = -4; o.strength = .5; o.shear = 0; } };
  const indexed = { lamp: 0 }, scanned = { lamp: 0 };
  function compare(x, z) {
    for (const field of [null, stored]) {
      sampleLightDirectionField(field, x, z, KEY_LIGHT, indexed, FOUNDRY_FLOOR_LAMPS);
      sampleLightDirectionField(field, x, z, KEY_LIGHT, scanned, live);
      assert.deepEqual(indexed, scanned, `deck (${x}, ${z}), stored=${!!field}`);
    }
  }
  for (let i = 0; i < live.length; i += 13) {
    const { x, z, radius } = live[i];
    compare(x, z);
    compare(x + radius * .6, z - radius * .3);
    compare(x - radius + 1e-6, z);
  }
  for (let i = -20; i <= 20; i++) {
    compare(i * 128, 0);
    compare(i * 128 - 1e-7, -128);
  }
  compare(1e6, -1e6);
});

test('footprint bakes preserve canvas and offscreen rectangles at fractional DPR, including a failed draw', () => {
  const dpr = 1.25;
  const viewport = new THREE.Vector4(8, 16, 1012, 560);
  const scissor = new THREE.Vector4(12, 24, 992, 536);
  const canvasViewport = viewport.toArray();
  const canvasScissor = scissor.toArray();
  const activeViewport = new THREE.Vector4();
  const activeScissor = new THREE.Vector4();
  const clearColor = new THREE.Color(0x123456);
  const clearAlpha = 0.75;
  let alpha = clearAlpha;
  let scissorTest = false;
  let activeScissorTest;
  let activeTarget;
  let expectedTile;
  let draws = 0;
  let clears = 0;
  let failRender = false;
  const drawError = new Error('footprint draw failed');

  // Three's global viewport/scissor getters return logical pixels. A render target stores
  // device pixels and is copied directly to the active state when bound.
  const renderer = {
    autoClear: true,
    getPixelRatio: () => dpr,
    getRenderTarget: () => activeTarget,
    getViewport: (out) => out.copy(viewport),
    getScissor: (out) => out.copy(scissor),
    getScissorTest: () => scissorTest,
    getClearColor: (out) => out.copy(clearColor),
    getClearAlpha: () => alpha,
    setViewport(x, y, width, height) {
      activeViewport.copy(viewport.set(x, y, width, height)).multiplyScalar(dpr).round();
    },
    setScissor(x, y, width, height) {
      activeScissor.copy(scissor.set(x, y, width, height)).multiplyScalar(dpr).round();
    },
    setScissorTest(enabled) { activeScissorTest = scissorTest = enabled; },
    setClearColor(color, opacity) { clearColor.set(color); alpha = opacity; },
    setRenderTarget(target) {
      activeTarget = target;
      if (target) {
        activeViewport.copy(target.viewport);
        activeScissor.copy(target.scissor);
        activeScissorTest = target.scissorTest;
      } else {
        activeViewport.copy(viewport).multiplyScalar(dpr).floor();
        activeScissor.copy(scissor).multiplyScalar(dpr).floor();
        activeScissorTest = scissorTest;
      }
    },
    clear(...buffers) {
      assert.deepEqual(buffers, [true, false, false]);
      assertAtlasTile();
      clears++;
    },
    render() {
      assertAtlasTile();
      mipUpdates.push(activeTarget.texture.generateMipmaps);
      draws++;
      if (failRender) throw drawError;
    },
  };
  const baker = createFootprintBaker(renderer);
  const geometry = new THREE.BoxGeometry(4, 2, 4);
  const box = shadowBoxForGeometry(geometry);
  const previousTarget = new THREE.WebGLRenderTarget(320, 240);
  const mipUpdates = [];
  const previousViewport = [31, 37, 251, 177];
  const previousScissor = [17, 19, 229, 153];
  previousTarget.viewport.fromArray(previousViewport);
  previousTarget.scissor.fromArray(previousScissor);
  previousTarget.scissorTest = true;

  function assertAtlasTile() {
    assert.equal(activeTarget.texture, baker.texture);
    assert.equal(baker.texture.format, THREE.RedFormat);
    const guard = (SHADOW_FOOTPRINT_SLOT_PX - SHADOW_FOOTPRINT_PX) / 2;
    assert.deepEqual(activeViewport.toArray(), [expectedTile[0] + guard, expectedTile[1] + guard,
      SHADOW_FOOTPRINT_PX, SHADOW_FOOTPRINT_PX], 'the authored span maps exactly to the interior texels');
    assert.deepEqual(activeScissor.toArray(), expectedTile, 'clear and draw are clipped to the slot');
    assert.equal(activeScissorTest, true);
    assert.equal(renderer.autoClear, false);
    assert.equal(clearColor.getHex(), 0);
    assert.equal(alpha, 0);
  }

  function prepareSlot() {
    const slot = baker.acquireSlot();
    assert.ok(slot >= 0);
    const size = SHADOW_FOOTPRINT_SLOT_PX;
    const columns = SHADOW_FOOTPRINT_ATLAS_PX / size;
    expectedTile = [slot % columns * size, Math.floor(slot / columns) * size, size, size];
    return slot;
  }

  function assertRestored(target) {
    assert.equal(renderer.getRenderTarget(), target);
    assert.deepEqual(viewport.toArray(), canvasViewport, 'canvas viewport stays in logical pixels');
    assert.deepEqual(scissor.toArray(), canvasScissor, 'canvas scissor stays in logical pixels');
    assert.equal(scissorTest, false);
    assert.deepEqual(activeViewport.toArray(), target ? previousViewport : canvasViewport.map((v) => v * dpr));
    assert.deepEqual(activeScissor.toArray(), target ? previousScissor : canvasScissor.map((v) => v * dpr));
    assert.equal(activeScissorTest, !!target);
    assert.equal(renderer.autoClear, true);
    assert.equal(clearColor.getHex(), 0x123456);
    assert.equal(alpha, clearAlpha);
  }

  try {
    renderer.setRenderTarget(null);
    for (let i = 0; i < 24; i++) assert.equal(baker.bake(box, prepareSlot()), true);
    assertRestored(null);

    renderer.setRenderTarget(previousTarget);
    assert.equal(baker.bake(box, prepareSlot()), true);
    assertRestored(previousTarget);

    failRender = true;
    const slot = prepareSlot();
    assert.throws(() => baker.bake(box, slot), (error) => error === drawError);
    assertRestored(previousTarget);
    assert.deepEqual(previousTarget.viewport.toArray(), previousViewport);
    assert.deepEqual(previousTarget.scissor.toArray(), previousScissor);
    assert.equal(previousTarget.scissorTest, true);
    renderer.setRenderTarget(null);
    assertRestored(null);
    assert.equal(draws, 26);
    assert.equal(clears, draws);
    failRender = false;
    const partial = { ...box, leaves: [box.leaves[0], box.leaves[0], box.leaves[0]] };
    const tile = prepareSlot();
    for (let part = 0; part < 3; part++) {
      assert.equal(baker.bake(partial, tile, part, 1), true);
      assertRestored(null);
      assert.equal(baker.texture.generateMipmaps, true, 'the texture state survives the slice');
    }
    assert.deepEqual(mipUpdates.slice(-3), [false, false, true]);
    assert.equal(clears, 27, 'a new tile clears once, keeping every earlier part');
  } finally {
    baker.dispose();
    geometry.dispose();
    previousTarget.dispose();
  }
});

test('laid shadows: who casts, the footprint from the body own mesh, one draw across kinds, sweep, tumble and throw', () => {
  assert.equal(isShadowCasterEntity({ alive: true, type: 'ship', radius: 12 }), true);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'asteroid', radius: 16 }), true);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'wreck', radius: 14 }), true);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'debris', radius: 2.0 }), true, 'chunk diameter 4 > 3 WU gets a shadow');
  assert.equal(isShadowCasterEntity({ alive: true, type: 'debris', radius: 1.5 }), false, 'chunk diameter 3 <= 3 WU is skipped');
  assert.equal(isShadowCasterEntity({ alive: true, type: 'container', radius: 10 }), true);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'pickup', radius: 3 }), true);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'projectile', radius: 2 }), false);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'station', radius: 80 }), false);
  assert.equal(isShadowCasterEntity({ alive: true, type: 'prop', data: { foundryHallPiece: 'obstacle' } }), false);

  // The footprint reads the hull body only: not the transparent plume, not the additive glow.
  const sample = makeShipMesh('wasp');
  sample.position.set(0, 0, 200);
  sample.updateMatrixWorld(true);
  const box = collectShadowLeaves(sample.userData.hull);
  assert.equal(box.leaves.length, 1, 'only the opaque hull body casts');
  assert.equal(box.minY, -2, 'the lowest point of the hull, in the pose frame');
  assert.ok(Math.abs(box.span - 14 * 1.1) < 1e-6, 'a square box with a small guard around the hull');
  assert.equal(typeof box.fingerprint, 'string');
  const other = makeShipMesh('bruiser', 1);
  other.position.set(500, 0, 500);
  other.updateMatrixWorld(true);
  assert.notEqual(collectShadowLeaves(other.userData.hull).fingerprint, box.fingerprint, 'a different model is a different kind');
  assert.equal(collectShadowLeaves(cloneShipMesh(sample).userData.hull).fingerprint, box.fingerprint, 'clones of the same model share a footprint');

  // Geometry whose CPU arrays were released after upload still yields its box.
  const detached = new THREE.BoxGeometry(10, 6, 4);
  detached.computeBoundingBox();
  detached.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3));
  const poolBox = shadowBoxForGeometry(detached);
  assert.ok(poolBox && Math.abs(poolBox.span - 11) < 1e-6 && poolBox.minY === -3, 'pool geometry boxes come from the bounding box');

  // One quad per body: the footprint is laid at the body's own size, and the sweep runs from under
  // the body to hover x shear, capped at 3x its length.
  const flat = { span: 14 * 1.1, cx: 0, cz: 0, minY: -2 };
  const still = new THREE.Matrix4().makeTranslation(300, 0, 200);
  const out = new Float32Array(16);
  const light = { awayX: 0.6, awayZ: 0.8, shear: 1.2, strength: 1 };
  assert.equal(computeShadowInstance(still.elements, flat, 0, 0, light, FOUNDRY_FLOOR_TOP_Y, out), true);
  const hover = 22;
  const reach = hover * 1.2;
  const d = decodeInstance(out, 0);
  assert.ok(Math.abs(d.body[0] - 300) < 1e-4 && Math.abs(d.body[1] - 200) < 1e-4, 'the footprint sits under the body');
  assert.ok(Math.abs(Math.hypot(...d.worldSweep) - reach) < 1e-4, 'the sweep is hover height x shear, in world units');
  assert.ok(Math.abs(d.worldSweep[0] - reach * light.awayX) < 1e-4 && Math.abs(d.worldSweep[1] - reach * light.awayZ) < 1e-4,
    'and it runs away from the light');
  assert.ok(Math.abs(Math.hypot(d.t[0] - 300, d.t[1] - 200) - reach) < 1e-4, 'the lamp casts a separate, displaced silhouette');
  assert.ok(Math.abs(d.tileX - flat.span) < 1e-6 && Math.abs(d.tileZ - flat.span) < 1e-6,
    'the footprint tile is laid at the body\'s own size on the deck');
  const low = still.clone().setPosition(300, FOUNDRY_FLOOR_TOP_Y + 2, 200);
  computeShadowInstance(low.elements, flat, 0, 0, light, FOUNDRY_FLOOR_TOP_Y, out);
  const grounded = decodeInstance(out, 0);
  assert.deepEqual(grounded.body, grounded.t, 'the cast meets the keel on landing');
  assert.ok(grounded.penumbra < d.penumbra && d.penumbra <= FLOOR_MARK_SHADOW_EDGE_TIP_WU);
  assert.equal(d.stretch, 0, 'a resting body does not stretch');
  assert.equal(d.strength, 1);
  // Long reach is capped by the body's own length.
  const lowFire = { awayX: 0.6, awayZ: 0.8, shear: 6, strength: 1 };
  computeShadowInstance(still.elements, flat, 0, 0, lowFire, FOUNDRY_FLOOR_TOP_Y, out);
  const far = decodeInstance(out, 0);
  assert.ok(Math.abs(Math.hypot(...far.worldSweep) - flat.span * FLOOR_MARK_SHADOW_MAX_LEN_MULT) < 1e-4,
    'no shadow is laid longer than three times its body');
  // A thrown body stretches up to +40% along its throw, at full strength from 440 WU/s.
  computeShadowInstance(still.elements, flat, 0, 500, light, FOUNDRY_FLOOR_TOP_Y, out);
  const thrown = decodeInstance(out, 0);
  assert.ok(Math.abs(thrown.stretch - FLOOR_MARK_SHADOW_MAX_VEL_STRETCH) < 1e-6, 'stretches +40%');
  assert.ok(Math.abs(thrown.throwDir[0]) < 1e-6 && Math.abs(Math.abs(thrown.throwDir[1]) - 1) < 1e-6, 'along the throw');
  computeShadowInstance(still.elements, flat, 100, 0, light, FOUNDRY_FLOOR_TOP_Y, out);
  assert.equal(decodeInstance(out, 0).stretch, 0, 'a drift under 110 WU/s does not stretch');
  // A thrown and banked ship gets both layers from one projection.
  const banked = new THREE.Matrix4().makeRotationX(0.72).setPosition(340, 9, -12);
  const pair = new Float32Array(32);
  const reference = new Float32Array(32);
  const contactLight = { ...lowFire, strength: 0.23, shear: 0.12 };
  computeShadowInstance(banked.elements, flat, 360, -277, lowFire, FOUNDRY_FLOOR_TOP_Y, pair, 0, 0, contactLight.strength);
  computeShadowInstance(banked.elements, flat, 360, -277, lowFire, FOUNDRY_FLOOR_TOP_Y, reference);
  computeShadowInstance(banked.elements, flat, 360, -277, contactLight, FOUNDRY_FLOOR_TOP_Y, reference, 16);
  assert.deepEqual(pair, reference);
  // A hull seen edge-on lays a sliver of its footprint, still at its full length, and the full sweep.
  const edgeOn = new THREE.Matrix4().makeRotationZ(Math.PI / 2 - 0.0001).setPosition(0, 0, 200);
  assert.equal(computeShadowInstance(edgeOn.elements, flat, 0, 0, light, FOUNDRY_FLOOR_TOP_Y, out), true);
  const edge = decodeInstance(out, 0);
  assert.ok(edge.tileX > 0 && edge.tileX <= 0.08 * flat.span + 1e-6, `the hull plan shortens to a sliver across its pitch (${edge.tileX.toFixed(3)} WU)`);
  assert.ok(Math.abs(edge.tileZ - flat.span) < 1e-6, 'and keeps its length along it');
  assert.ok(Math.abs(edge.body[0]) < 1e-4 && Math.abs(edge.body[1] - 200) < 1e-4
    && Math.abs(Math.hypot(...edge.worldSweep) - reach) < 1e-4, 'the sweep still runs from under the hull, away from the light');
});

test('laid shadows in the system: ships and pooled rocks share a draw with distinct footprint tiles, the opening plan stays complete', () => {
  const scene = new THREE.Scene();
  const baker = makeStubBaker(4);
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  const warm = fm.shadowMaterial;
  assert.doesNotMatch(warm.vertexShader, /\b\d+\.\d+\.\d+\b/, 'the warm shader emits valid decimal literals');
  assert.equal((warm.fragmentShader.match(/textureLod\(/g) || []).length, 1);
  assert.doesNotMatch(warm.fragmentShader, /for\s*\(/, 'one filtered silhouette per shaded point');
  assert.match(warm.vertexShader, /vec2 deck = c3\.xz \+ c1\.xy/, 'the shadow starts at the projected position');
  assert.equal(warm.depthTest, true);
  assert.equal(warm.depthWrite, false);
  assert.equal(warm.blending, THREE.MultiplyBlending);
  assert.equal(warm.uniforms.uMaxDarkness.value, FLOOR_MARK_SHADOW_MAX_DARKNESS);
  assert.equal(warm.uniforms.uShadowColor.value.getHex(), FLOOR_MARK_SHADOW_COLOR_HEX);

  // Ten Wasps and three Bruisers share their respective model geometry.
  const wasp = makeShipMesh('wasp');
  const bruiser = makeShipMesh('bruiser', 1);
  const records = [];
  for (let i = 0; i < 13; i++) {
    const kind = i < 10 ? 'wasp' : 'bruiser';
    const mesh = cloneShipMesh(i < 10 ? wasp : bruiser);
    mesh.position.set(i * 30, 0, 200);
    if (i === 0) {
      // A tumbling Wasp: pitch and roll on the hull pivot, thrown at 500 WU/s.
      mesh.userData.hull.rotation.z = 1.1;
      mesh.userData.hull.rotation.x = 0.6;
    }
    scene.add(mesh);
    records.push({
      visible: true,
      viewCulled: false,
      entity: {
        id: i + 1, alive: true, type: 'ship', shipId: kind, radius: 10,
        pos: { x: i * 30, y: 0, z: 200 }, vel: i === 0 ? { x: 500, z: 0 } : { x: 0, z: 0 },
      },
      mesh,
    });
  }
  // An off-screen body and a non-body do not cast.
  records.push({ visible: true, viewCulled: true, entity: { id: 90, alive: true, type: 'ship', shipId: 'wasp' }, mesh: makeShipMesh('wasp') });
  records.push({ visible: true, viewCulled: false, entity: { id: 91, alive: true, type: 'projectile' }, mesh: makeShipMesh('wasp') });

  // The hall's instanced rock pool casts from the pool's own matrices; detail leaves do not.
  const rockGeometry = new THREE.IcosahedronGeometry(9, 1);
  const rockMesh = new THREE.InstancedMesh(rockGeometry, new THREE.MeshLambertMaterial(), 8);
  const rockMatrix = new THREE.Matrix4().makeTranslation(700, -10, 300);
  rockMesh.setMatrixAt(0, rockMatrix);
  rockMesh.setMatrixAt(1, rockMatrix.clone().setPosition(740, -10, 300));
  rockMesh.setMatrixAt(2, rockMatrix.clone().setPosition(780, -10, 300));
  rockMesh.count = 3;
  rockMesh.visible = true;
  const rock = (id) => ({ id, alive: true, type: 'asteroid', radius: 9, pos: { x: 700, y: -10, z: 300 }, vel: { x: 0, z: 0 } });
  const poolBucket = {
    geometry: rockGeometry, capacity: 8, mesh: rockMesh,
    submittedRecords: [{ entity: rock(50) }, { entity: { ...rock(51) }, detailKey: '51#vein' }, { entity: rock(52) }],
  };
  const asteroidPool = { variants: [poolBucket], keyed: new Map(), byEntity: new Map(), disposed: false };

  const ctx = {
    active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records }, asteroidPool,
    keyLightOffset: KEY_LIGHT, lamps: [],
  };
  fm.update(1 / 60, ctx);
  // A kind is never baked on a presented frame: the first frame casts nothing for a new kind.
  assert.equal(fm.stats.shadowBodies, 0, 'nothing is baked on the frame a kind first appears');
  assert.equal(baker.baked.length, 0, 'the bake waits for the idle slice');
  fm.flushPendingFootprints();
  assert.equal(baker.baked.length, 2, 'one idle slice bakes two kinds');
  assert.equal(fm.stats.shadowPending, 1, 'the remaining kind still waits off-frame');
  fm.flushPendingFootprints();
  assert.equal(baker.baked.length, 3, 'two ship kinds and the rock pool were baked between frames');
  assert.ok(baker.baked.every(item => item.leaves === 1), 'only opaque hull and rock bodies contribute to footprints');

  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 15, '10 Wasps + 3 Bruisers + 2 rocks (the third is a detail leaf)');
  assert.equal(fm.stats.shadowDraws, 1, 'one instanced draw across all body kinds');
  assert.equal(fm.bucketList.length, 3);
  assert.equal(baker.baked.length, 3, 'a kind is baked once');

  const waspBucket = fm.bucketList.find(bucket => bucket.key.startsWith('ship:wasp#'));
  const bruiserBucket = fm.bucketList.find(bucket => bucket.key.startsWith('ship:bruiser#'));
  const shadows = fm.shadowMesh;
  assert.equal(shadows.count, 28, 'every craft also lays its contact shadow, in the same draw');
  assert.equal(shadows.material, warm);
  assert.ok(shadows.renderOrder > fm.marksMesh.renderOrder, 'marks first, then shadows over them');
  assert.equal(shadows.instanceMatrix.usage, THREE.DynamicDrawUsage);
  assert.deepEqual(shadows.instanceMatrix.updateRanges, [{ start: 0, count: 28 * 16 }]);

  // The pool writes its two rocks first, then the ships in presentation order: thrown shadow, then contact.
  const arr = shadows.instanceMatrix.array;
  const tile = i => [arr[i * 16 + 3], arr[i * 16 + 13]];
  const pool = fm.bucketList.find(bucket => bucket.key.startsWith('pool#'));
  assert.deepEqual(tile(0), baker.slotUniform(pool.slot).slice(0, 2));
  assert.deepEqual(tile(2), baker.slotUniform(waspBucket.slot).slice(0, 2));
  assert.deepEqual(tile(21), tile(2));
  assert.deepEqual(tile(22), baker.slotUniform(bruiserBucket.slot).slice(0, 2));
  assert.notDeepEqual(tile(2), tile(22));
  const tumbling = decodeInstance(arr, 2);
  const resting = decodeInstance(arr, 4);
  const contact = decodeInstance(arr, 5);
  assert.ok(contact.strength > 0 && contact.strength <= SHIP_CONTACT_STRENGTH);
  assert.ok(Math.hypot(arr[5 * 16 + 4], arr[5 * 16 + 5]) < 0.5 * Math.hypot(arr[4 * 16 + 4], arr[4 * 16 + 5]),
    'the contact stays under the hull; the thrown shadow leaves it');
  const pose = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.6, 0, 1.1));
  const planShare = (i0, i1, i2) => Math.hypot(pose.elements[i0], pose.elements[i2])
    / Math.hypot(pose.elements[i0], pose.elements[i1], pose.elements[i2]);
  const shareX = planShare(0, 1, 2);
  const shareZ = planShare(8, 9, 10);
  assert.ok(Math.abs(tumbling.tileX - shareX * 14 * 1.1) < 1e-4 && Math.abs(tumbling.tileZ - shareZ * 14 * 1.1) < 1e-4,
    `the footprint keeps only the share of each hull axis the deck sees (${shareX.toFixed(3)}, ${shareZ.toFixed(3)})`);
  assert.ok(Math.abs(tumbling.stretch - FLOOR_MARK_SHADOW_MAX_VEL_STRETCH) < 1e-6, 'thrown at 500 WU/s: +40%');
  assert.equal(resting.stretch, 0);
  assert.ok(Math.abs(resting.tileX - 14 * 1.1) < 1e-4 && Math.abs(resting.tileZ - 14 * 1.1) < 1e-4,
    'a resting hull\'s footprint is its own size on the deck');
  // The hull's own axes on the deck are rotated by its real pose (not axis-aligned any more).
  const bxLen = Math.hypot(...tumbling.bx);
  assert.ok(Math.abs(tumbling.bx[1] / bxLen - 0.743) < 0.01, 'the shadow outline turns with the hull');

  // The pool's rock casts from the pool matrix, with its footprint under the rock itself.
  const rockShadow = decodeInstance(arr, 0);
  assert.ok(Math.abs(rockShadow.body[0] - 700) < 1e-4 && Math.abs(rockShadow.body[1] - 300) < 1e-4,
    'the rock\'s footprint sits under the pooled rock');
  assert.ok(Math.abs(rockShadow.tileX - fm.bucketList.find(bucket => bucket.key.startsWith('pool#')).box.span) < 1e-4,
    'at the rock geometry\'s own size');

  // A new run has empty marks. Their shader warms, and only the live shadows enter the draw plan.
  const subjects = fm.getCompileSubjects().filter(mesh => mesh.visible);
  assert.deepEqual(subjects, [shadows], 'all three kinds use the opening shadow carrier');
  assert.equal(fm.marksMesh.visible, false, 'a clean floor has no mark draw at the opening');
  assert.ok(fm.getCompileSubjects().includes(fm.marksMesh));
  const producerCensus = combineOpeningProducerCensuses(subjects.map(root => createOpeningProducerCensus(root)));
  const opening = createOpeningSubmissionPlan({
    candidates: subjects.map(root => ({ root, role: 'firstFrameDerivedPool', blocking: true })),
    scene,
    flightReady: true,
    openingProgramKeys: producerCensus.openingProgramKeys,
    globalProgramKeys: producerCensus.globalProgramKeys,
    requiredContentHashes: producerCensus.requiredContentHashes,
    producerCensus,
    producerResourceIdentitySets: producerCensus.resourceIdentitySets,
  });
  assert.equal(opening.uncoveredProgramLeaf, null);
  assert.equal(opening.complete, true, 'live floor leaves have verified owners in the opening plan');

  fm.add(FLOOR_MARK_KIND.scrape, 100, 220, 40, 0, 0, 8);
  // The game paints the atlas in idle slices long before any deck appears; a test finishes it now.
  // Until it is painted a mark waits (nothing bakes inside a presented frame).
  fm.update(1 / 60, ctx);
  assert.equal(fm.marksMesh.visible, false, 'no mark draws before its atlas is painted');
  fm.ensureAtlas();
  fm.update(1 / 60, ctx);
  assert.equal(fm.marksMesh.visible, true, 'a new scrape appears after opening');
  assert.equal(fm.stats.marksDraws, 1);

  // A small atlas makes it possible to exercise retirement and slot reuse with two waves.
  records.length = 0;
  ctx.asteroidPool = null;
  for (let k = 0; k < 3; k++) {
    const mesh = makeShipMesh(`kind${k}`, 2 + k);
    mesh.position.set(1000 + k * 40, 0, 1000);
    scene.add(mesh);
    records.push({ visible: true, viewCulled: false, entity: { id: 1000 + k, alive: true, type: 'ship', shipId: `kind${k}` }, mesh });
  }
  fm.update(1 / 60, ctx);
  fm.flushPendingFootprints();
  fm.flushPendingFootprints();
  fm.update(1 / 60, ctx);
  assert.equal(fm.bucketList.length, 3, 'only the current kinds keep slots in the small atlas');
  assert.equal(baker.released.length, 3, 'retired kinds return their slots');
  assert.equal(fm.stats.shadowBodies, 3, 'every new body casts');
  assert.equal(baker.baked.length, 6, 'each of the two waves baked three footprints');
  assert.ok(baker.baked.slice(3).every(item => baker.released.includes(item.slot)), 'new kinds reuse the released slots');
  fm.dispose();
});

test('stored light preserves the mark state buffer and skips all lamp visits', (t) => {
  const fm = createFloorMarksSystem(new THREE.Scene());
  t.after(() => fm.dispose());
  const hallCenter = { x: 900, z: -450 };
  const settledKinds = Object.values(FLOOR_MARK_KIND).filter((kind) => kind !== FLOOR_MARK_KIND.frost);
  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    const x = hallCenter.x + (i % 2 === 0 ? -60 : 60);
    fm.add(settledKinds[i % settledKinds.length], x, hallCenter.z + i % 14, 30, 0, 0.65);
  }
  const bounds = { minX: -80, maxX: 80, minZ: -80, maxZ: 80 };
  const direction = new Uint8Array([128, 255, 128, 0, 127, 255, 64, 255]);
  const baked = createFoundryStoredLightDirection({ ...bounds, direction, directionWidth: 2, directionHeight: 1 });
  const grid = { ...bounds, data: direction, width: 2, height: 1 };
  const floatGrid = { ...grid, data: new Float32Array([0, 1, Infinity, 1.2, 0, 1, NaN, 1.2]) };
  let visits = 0;
  const lamps = FOUNDRY_FLOOR_LAMPS.map(lamp => ({
    ...lamp, get x() { visits++; return lamp.x; },
  }));
  const geometry = fm.marksMesh.geometry;
  const actual = geometry.getAttribute('aMarkState').array;
  const expected = new Float32Array(actual.length);
  const vis = {};
  const sample = { lamp: 0 };
  for (const [name, field, fallback, expectedVisits] of [
    ['baked field', baked, lamps, 0],
    ['byte grid', grid, lamps, 0],
    ['float grid', floatGrid, lamps, 0],
    ['invalid field', { ...grid, data: null }, lamps, FLOOR_MARK_CAPACITY * lamps.length],
    ['lamp fallback', null, lamps, FLOOR_MARK_CAPACITY * lamps.length],
    ['key fallback', null, [], 0],
  ]) {
    fm.setLightDirectionField(field);
    fm.ring.dirty = true;
    visits = 0;
    fm.update(0, { active: true, hallCenter, keyLightOffset: KEY_LIGHT, lamps: fallback });
    assert.equal(geometry.instanceCount, FLOOR_MARK_CAPACITY);
    assert.equal(fm.stats.marksDraws, 1);
    const referenceLamps = fallback.length ? FOUNDRY_FLOOR_LAMPS : fallback;
    for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
      fm.ring.computeSlotVisual(i, vis);
      const light = sampleLightDirectionField(field, vis.worldX - hallCenter.x, vis.worldZ - hallCenter.z, KEY_LIGHT, sample, referenceLamps);
      expected[i * 3] = vis.heat;
      expected[i * 3 + 1] = vis.steelMix;
      expected[i * 3 + 2] = light.lamp;
    }
    assert.deepEqual(actual, expected, name + ' state buffer');
    assert.equal(visits, expectedVisits, name + ' lamp visits');
  }
});

test('cooling changes only heat until the deck lighting changes', (t) => {
  const fm = createFloorMarksSystem(new THREE.Scene(), { footprintBaker: makeStubBaker() });
  t.after(() => fm.dispose());
  let samples = 0;
  const field = { sample(x, z, out) { samples++; out.strength = x > 0 ? 1 : 0; } };
  fm.setLightDirectionField(field);
  fm.add(FLOOR_MARK_KIND.slagSplash, 20, 10, 30, 0, 0.9);
  fm.update(0, { active: true });
  const geo = fm.marksMesh.geometry;
  const { aMarkRect: rect, aMarkParams: params, aMarkState: state } = geo.attributes;
  assert.equal(geo.instanceCount, 1, 'only the occupied prefix reaches the driver');
  const versions = [rect.version, params.version, state.version];
  const initialHeat = state.getX(0);
  assert.equal(state.getZ(0), 1);
  fm.update(0.1, { active: true });
  assert.equal(samples, 1);
  assert.deepEqual([rect.version, params.version, state.version], [versions[0], versions[1], versions[2] + 1]);
  assert.ok(state.getX(0) < initialHeat);
  fm.update(0, { active: true, hallCenter: { x: 100, z: 0 } });
  assert.equal(samples, 2);
  assert.equal(state.getZ(0), Math.fround(0.3));
  fm.clear();
  fm.update(0, { active: true });
  assert.equal(geo.instanceCount, 0);
});

test('a frame of laid shadows under the stored field visits only the hall\u2019s fires', (t) => {
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  t.after(() => fm.dispose());
  fm.setActive(true);
  fm.setLightDirectionField(createFoundryStoredLightDirection({
    direction: new Uint8Array([196, 236, 175, 255]), directionWidth: 1, directionHeight: 1,
    minX: -2600, maxX: 2600, minZ: -2000, maxZ: 2000,
  }));
  const visits = { floods: 0, fires: 0 };
  const countedLamps = FOUNDRY_FLOOR_LAMPS.map(lamp => ({
    ...lamp,
    get x() { if (lamp.fire) visits.fires += 1; else visits.floods += 1; return lamp.x; },
  }));
  const fireCount = FOUNDRY_FLOOR_LAMPS.filter(lamp => lamp.fire).length;
  const records = [];
  for (let i = 0; i < 3; i++) {
    const mesh = makeShipMesh('wasp');
    mesh.position.set(200 + i * 60, 0, 150);
    scene.add(mesh);
    records.push({ visible: true, viewCulled: false, entity: { id: i + 1, alive: true, type: 'ship', shipId: 'wasp', radius: 10, pos: mesh.position, vel: { x: 0, z: 0 } }, mesh });
  }
  const ctx = { active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records }, keyLightOffset: KEY_LIGHT };
  fm.update(1 / 60, ctx);
  // Each mesh here has its own geometry, so each bakes its own footprint: two per flush.
  for (let i = 0; i < 4 && fm.stats.shadowPending > 0; i++) fm.flushPendingFootprints();
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 3);

  visits.floods = 0;
  visits.fires = 0;
  fm.setLamps(countedLamps);
  fm.update(1 / 60, ctx);
  assert.equal(visits.floods, 0, 'the field answers: no flood is visited for any body');
  assert.equal(visits.fires, 3 * fireCount, 'each body still visits every fire, for the reach of a low one');

  // Without the field the floods decide the direction again, so they are back in the walk.
  fm.setLightDirectionField(null);
  visits.floods = 0;
  visits.fires = 0;
  fm.update(1 / 60, ctx);
  assert.equal(visits.floods, 3 * (FOUNDRY_FLOOR_LAMPS.length - fireCount), 'with no field every flood is visited');
});

test('a floor of marks costs its newest mark per frame: only changed slots are rewritten', (t) => {
  const fm = createFloorMarksSystem(new THREE.Scene());
  t.after(() => fm.dispose());
  fm.setActive(true);
  fm.ensureAtlas();
  const params = fm.marksMesh.geometry.getAttribute('aMarkParams').array;
  const state = fm.marksMesh.geometry.getAttribute('aMarkState').array;
  const stepFrame = () => fm.update(1 / 60, { active: true, lamps: [] });

  for (let i = 0; i < 40; i++) fm.add(FLOOR_MARK_KIND.scorch, i * 30, 0, 20, 0, 0);
  stepFrame();
  assert.equal(fm.stats.marksActive, 40);
  assert.equal(fm.stats.marksDraws, 1, 'still one draw');
  let written = 0;
  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) if (params[i * 4 + 3] > 0) written += 1;
  assert.equal(written, 40, 'instance i is ring slot i: exactly the live marks are written');

  // A cold floor is left alone. Lay one more mark: only its own slot is written. (The sentinels
  // are exact in Float32, so what comes back is compared as written.)
  params[5 * 4 + 3] = 0.75;
  fm.add(FLOOR_MARK_KIND.scrape, 500, 500, 40, 0, 0, 8);
  stepFrame();
  assert.equal(params[5 * 4 + 3], 0.75, 'a cold mark keeps the instance it already has');
  assert.equal(params[40 * 4 + 3], 1, 'the new mark is written into its own slot');
  assert.equal(fm.stats.marksActive, 41);
  assert.equal(fm.stats.marksDraws, 1);

  // A hot mark is rewritten while it cools, and its neighbours are not.
  const slag = fm.add(FLOOR_MARK_KIND.slagSplash, -500, 500, 60, 0, 1.0);
  stepFrame();
  assert.ok(state[slag * 3] > 0.5 && state[slag * 3] < 1, `the slag cools on the GPU buffer (${state[slag * 3].toFixed(3)})`);
  params[5 * 4 + 3] = 0.5;
  stepFrame();
  assert.equal(params[5 * 4 + 3], 0.5, 'cooling one mark leaves the cold ones alone');
  for (let i = 0; i < 300; i++) stepFrame();
  assert.equal(state[slag * 3], 0, 'cold at last');

  // Nothing changing: no slot is visited at all.
  params[slag * 4 + 3] = 0.25;
  stepFrame();
  assert.equal(params[slag * 4 + 3], 0.25, 'a floor where nothing changes is not rewritten');

  // From outside, `dirty` still asks for every slot to be written (tools scrub ages by hand).
  fm.ring.dirty = true;
  stepFrame();
  assert.equal(params[slag * 4 + 3], 1, 'a full sync rewrites every slot');
  // A scorch is no longer written at alpha 1 once it has lived a moment: by the 55% long-term
  // rule it eases from 1 toward 0.55 over 40 s (1 - 0.45 * age / 40), so the planted scorch in
  // slot 5 comes back at its aged alpha — the full sync rewrote it, at the settled-soot value.
  const agedAlpha = 1 - (1 - 0.55) * Math.min(1, fm.ring.age[5] / 40);
  assert.ok(Math.abs(params[5 * 4 + 3] - agedAlpha) < 1e-3,
    `including the ones that were planted (slot 5 at its aged alpha ${agedAlpha.toFixed(4)}, not 1)`);
});

test('pooled rocks cast from their own submitted matrices', (t) => {
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  t.after(() => fm.dispose());
  const geometry = new THREE.BoxGeometry(10, 8, 12);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshLambertMaterial(), 2);
  mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(100, 0, 200));
  mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(700, 0, 320));
  const poolBucket = {
    geometry, mesh, capacity: 2,
    submittedRecords: [
      { entity: { id: 1, alive: true, type: 'asteroid', radius: 8 } },
      { entity: { id: 2, alive: true, type: 'asteroid', radius: 8 } },
    ],
  };
  const context = {
    active: true,
    floorY: FOUNDRY_FLOOR_TOP_Y,
    asteroidPool: { variants: [poolBucket] },
    keyLightOffset: { x: 0, y: 100, z: -100 },
    lamps: [],
  };
  fm.update(1 / 60, context);
  fm.flushPendingFootprints();
  fm.update(1 / 60, context);

  assert.equal(fm.stats.shadowDraws, 1);
  assert.equal(fm.stats.shadowBodies, 2);
  const instances = fm.shadowMesh.instanceMatrix.array;
  assert.ok(Math.abs(decodeInstance(instances, 0).body[0] - 100) < 1e-6 && Math.abs(decodeInstance(instances, 0).body[1] - 200) < 1e-6,
    'the first rock\'s footprint sits under the rock');
  assert.ok(Math.abs(decodeInstance(instances, 1).body[0] - 700) < 1e-6 && Math.abs(decodeInstance(instances, 1).body[1] - 320) < 1e-6,
    'and the second\'s under it');
});

test('a kind is measured between frames, never on the frame it first appears', async () => {
  const scene = new THREE.Scene();
  const baker = makeStubBaker(4);
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  const makeCaster = (id, shipId, variant) => {
    const mesh = cloneShipMesh(makeShipMesh(shipId, variant));
    scene.add(mesh);
    return { visible: true, viewCulled: false, entity: { id, alive: true, type: 'ship', shipId, radius: 10, pos: mesh.position }, mesh };
  };
  const records = [makeCaster(1, 'wasp', 0), makeCaster(2, 'bruiser', 1)];
  const ctx = { active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records }, keyLightOffset: KEY_LIGHT };

  // Measuring a model is the first read of its leaves' bounds. Count those reads.
  let measured = 0;
  const countReads = (record) => record.mesh.userData.hull.traverse((node) => {
    const geometry = node.geometry;
    if (!geometry) return;
    geometry.boundingBox = null;
    const compute = geometry.computeBoundingBox;
    geometry.computeBoundingBox = function counted(...args) { measured += 1; return compute.apply(this, args); };
  });
  records.forEach(countReads);

  fm.update(1 / 60, ctx);
  assert.equal(measured, 0, 'nothing is measured on the frame a kind first appears');
  assert.equal(fm.stats.shadowPending, 2, 'both kinds wait for the slice between frames');
  assert.equal(baker.baked.length, 0);

  // The slices the game runs between frames: they measure, then bake what they measured, in as many
  // slices as their budgets need. Wait for the work, never for a clock: on a slow or coarsely timed
  // machine (a Windows timer tick is up to 15.6 ms) the first slice can end after one footprint.
  for (let i = 0; i < 200 && fm.stats.shadowPending > 0; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(measured >= 1, 'the slice between frames read the bounds');
  assert.equal(baker.baked.length, 2, 'and baked both footprints');
  assert.equal(fm.stats.shadowPending, 0);
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 2, 'from then on every body of the kind casts');

  // A third kind, then a flush (tools, tests, the opening): measured and baked in one call.
  const third = makeCaster(3, 'bruiser', 2);
  countReads(third);
  records.push(third);
  const readsBefore = measured;
  fm.update(1 / 60, ctx);
  assert.equal(measured, readsBefore, 'the new kind is still not measured on its first frame');
  assert.equal(fm.stats.shadowPending, 1);
  fm.flushPendingFootprints();
  assert.equal(measured, readsBefore + 1, 'the flush read the new kind bounds once');
  assert.equal(fm.stats.shadowPending, 0, 'a flush leaves nothing waiting');
  assert.equal(baker.baked.length, 3);
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 3);
  fm.dispose();
});

test('solid cargo keeps its side area through a roll and loses deck contact as it is hoisted', t => {
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker(4) });
  t.after(() => fm.dispose());
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial());
  scene.add(mesh);
  const entity = { id: 1, type: 'prop', alive: true, radius: 10, pos: mesh.position };
  const ctx = { active: true, floorY: -24, entityFrame: { records: [{ visible: true, mesh, entity }] } };
  let lamp = 0;
  fm.setLightDirectionField({ sample(x, z, o) { o.awayX = 1; o.awayZ = 0; o.strength = lamp; o.shear = 1.2; } });
  mesh.position.set(0, -14, 0);
  fm.update(1 / 60, ctx);
  fm.flushPendingFootprints();
  const pose = (roll, gap) => {
    mesh.rotation.z = roll;
    mesh.position.y = -14 + gap;
    fm.update(1 / 60, ctx);
    assert.equal(fm.shadowMesh.count, 1);
    return decodeInstance(fm.shadowMesh.instanceMatrix.array, 0);
  };
  for (let i = 0; i < 12; i++) pose(0, 0);
  const landed = pose(0, 0);
  assert.ok(landed.strength > 0.5);
  const lifted = pose(Math.PI / 2, 10);
  assert.ok(Math.abs(lifted.tileX - landed.tileX) < 1e-4);
  assert.deepEqual(lifted.body, lifted.t);
  const high = pose(1.9, 40);
  assert.ok(landed.strength > lifted.strength && lifted.strength > high.strength && high.strength < 0.06);
  lamp = 1;
  assert.ok(pose(1.9, 40).worldSweep[0] > 40, 'under a work light the cast remains directional');
});

test("a kind's shadows fade in over 0.15 s once its footprint is published; in the dark a wreck lays none and a ship still lays its own", async (t) => {
  const scene = new THREE.Scene();
  const baker = makeStubBaker(4);
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  t.after(() => fm.dispose());
  // Two bodies of one kind: they share a template, so one footprint and one draw.
  const template = makeShipMesh('wasp', 0);
  const makeCaster = (id, x, type = 'ship') => {
    const mesh = cloneShipMesh(template);
    mesh.position.set(x, 0, 0);
    scene.add(mesh);
    return { visible: true, viewCulled: false, entity: { id, alive: true, type, shipId: 'wasp', radius: 10, pos: mesh.position }, mesh };
  };
  // The stored light: full east of the hall's centre, none west of it.
  const field = (strengthAt) => ({ sample(x, z, o) { o.awayX = 0; o.awayZ = 1; o.shear = 0; o.strength = strengthAt(x); return o; } });
  fm.setLightDirectionField(field((x) => (x < 0 ? 0 : 1)));
  const lit = makeCaster(1, 300);
  const dark = makeCaster(2, -300, 'wreck');
  const ctx = { active: true, floorY: FOUNDRY_FLOOR_TOP_Y, hallCenter: { x: 0, z: 0 }, entityFrame: { records: [lit, dark] }, keyLightOffset: KEY_LIGHT };
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 0, 'a kind casts nothing before its footprint is baked');

  fm.flushPendingFootprints();
  const strengthOf = () => decodeInstance(fm.shadowMesh.instanceMatrix.array, 0).strength;
  fm.update(1 / 60, ctx);
  assert.ok(strengthOf() > 0 && strengthOf() < 0.2, `the first frame after the bake starts a fade, not a pop (${strengthOf().toFixed(3)})`);
  assert.equal(fm.stats.shadowBodies, 1, 'the body no light reaches lays no quad');
  for (let i = 0; i < 4; i++) fm.update(1 / 60, ctx);
  assert.ok(strengthOf() > 0.5 && strengthOf() < 1, `the fade is under way (${strengthOf().toFixed(3)})`);
  for (let i = 0; i < 30; i++) fm.update(1 / 60, ctx);
  assert.equal(strengthOf(), 1, `full strength ${SHADOW_APPEAR_S} s after the bake`);

  // A new run starts the run clock over: the kind fades in again, it does not stay faded out.
  const bus = createMiniBus();
  fm.bindBus(bus, {});
  for (let i = 0; i < 600; i++) fm.update(1 / 60, ctx);
  bus.emit('run:started', {});
  fm.update(1 / 60, ctx);
  assert.ok(strengthOf() > 0 && strengthOf() < 0.2, `a new run fades its shadows in again (${strengthOf().toFixed(3)})`);
  for (let i = 0; i < 30; i++) fm.update(1 / 60, ctx);
  assert.equal(strengthOf(), 1, 'and they come back');

  // A ship over the same dark deck keeps its shadow.
  const darkShip = makeCaster(3, -300);
  const alone = { ...ctx, entityFrame: { records: [darkShip] } };
  fm.update(1 / 60, alone);
  fm.flushPendingFootprints();
  for (let i = 0; i < 30; i++) fm.update(1 / 60, alone);
  assert.ok(Math.abs(strengthOf() - SHIP_SHADOW_MIN_STRENGTH) < 1e-6, `a ship in the dark lays ${strengthOf()}`);

  // The same body, with light under it, casts.
  fm.setLightDirectionField(field(() => 1));
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 2, 'with light under it the second body casts too');
});

test('a cold mark is soot on the deck: its colours are linear-light values, darker than the deck they lie on', () => {
  // The deck runs from about 17 to 68 of 255 under the Foundry's stored light, and the house curve
  // passes its shadows through linearly, so a linear value shows as its sRGB encoding. Written
  // raw into the shader, the old "brown-black" (0.075, 0.036, 0.016) showed as rust at 77 of 255,
  // about twice the deck: every scorch brightened the floor it lay on.
  const shown = (v) => Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  assert.ok(shown(0.075) > 68, 'a raw 0.075 is brighter than the whole deck: the bug this stands against');
  for (const name of ['scorchHeart', 'scorchSoot', 'scrapeGrime', 'dentDish', 'slagStain', 'pressPlate']) {
    const brightest = Math.max(...FLOOR_MARK_COLORS[name].map(shown));
    assert.ok(brightest <= 17, `${name} shows as ${brightest} of 255: never lighter than the deck's darkest plate`);
  }
  // The shader takes every colour from that table.
  for (const [name, rgb] of Object.entries(FLOOR_MARK_COLORS)) {
    assert.ok(FLOOR_MARKS_FRAGMENT_SHADER.includes(`vec3(${rgb.map((v) => v.toFixed(5)).join(', ')})`), `${name} is the shader's colour`);
  }
  // Bare steel is a reflectance, not a light: at full lamplight it shows about as bright as a lamp pool.
  const steel = Math.max(...FLOOR_MARK_COLORS.steel.map(shown));
  assert.ok(steel >= 90 && steel <= 140, `bare steel shows as ${steel} of 255 at full light`);
});

test('a big model is bound to the bake program one leaf per draw, between frames, and drawn whole at the end', async (t) => {
  const draws = [];
  const free = [3, 2, 1, 0];
  // Five of the fifty parts are heavy to bind (3 ms each), as one of a ship's big parts is. The
  // clock is the real one, so each draw is charged what it really took.
  const heavy = new Set([0, 1, 2, 3, 4]);
  const HEAVY_MS = 3;
  const baker = {
    texture: null, slotCount: 4, released: [],
    acquireSlot() { return free.pop() ?? -1; },
    releaseSlot(slot) { free.push(slot); },
    slotUniform(slot) { return [(slot % 8) / 8, Math.floor(slot / 8) / 8, 0.1, 0.1]; },
    bake(box, slot, first = 0, count = box.leaves.length) {
      const started = performance.now();
      draws.push({ slot, first, count, leaves: box.leaves.length, slice: fm.stats.idleSlices });
      for (let i = first; i < first + count; i++) {
        if (heavy.has(i)) while (performance.now() - started < HEAVY_MS * (i - first + 1));
      }
      return true;
    },
    warm() {}, dispose() {},
  };
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  t.after(() => fm.dispose());
  fm.setActive(true);
  // One ship with fifty opaque parts, like a real hull: the first binding of each of its
  // geometries to the bake program is the costly step, and it must not land in one frame.
  const mesh = makeShipMesh('big');
  const hull = mesh.userData.hull;
  const parts = [hull.children.find((child) => child.name === 'HullBody')];
  for (let i = 0; i < 49; i++) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5 + (i % 7) * 0.1), new THREE.MeshLambertMaterial());
    part.position.set((i % 10) * 0.4 - 2, 0.3, Math.floor(i / 10) * 0.4 - 1);
    hull.add(part);
    parts.push(part);
  }
  mesh.position.set(300, 0, 200);
  scene.add(mesh);
  const records = [{ visible: true, viewCulled: false, entity: { id: 7, alive: true, type: 'ship', shipId: 'big', radius: 12, pos: mesh.position, vel: { x: 0, z: 0 } }, mesh }];
  const ctx = { active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records }, keyLightOffset: KEY_LIGHT, lamps: [] };
  fm.update(1 / 60, ctx);
  assert.equal(draws.length, 0, 'nothing is drawn on the frame the kind appears');

  // The idle slices come one at a time.
  for (let i = 0; i < 40 && fm.stats.shadowPending > 0; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  const leaves = draws.length ? draws[0].leaves : 0;
  assert.equal(leaves, 50, 'every opaque part is a leaf');
  const binding = draws;
  assert.equal(binding.length, leaves, 'publishing reuses the accumulated footprint');
  assert.deepEqual(binding.map((draw) => draw.count), binding.map(() => 1), 'one leaf per draw');
  assert.deepEqual(binding.map((draw) => draw.first), binding.map((_, i) => i), 'each draw takes the next leaf');
  // The five heavy leaves are spread so that no slice holds more than two of them (the 4 ms budget
  // ends a slice at the second), which takes at least three slices.
  const slices = new Map();
  for (const draw of binding) if (heavy.has(draw.first)) slices.set(draw.slice, (slices.get(draw.slice) || 0) + 1);
  assert.ok(slices.size >= 3, `the heavy leaves were spread over ${slices.size} slices`);
  assert.ok([...slices.values()].every((n) => n <= 2), `heavy leaves per slice: ${[...slices.values()]}`);
  assert.ok(fm.stats.maxDrawMs >= HEAVY_MS, 'the heaviest single leaf draw is on record');
  const heaviest = /^ship:big#[^#]+#(\d+)$/.exec(fm.stats.maxDrawKey);
  assert.ok(heaviest && heavy.has(Number(heaviest[1])), `the heaviest leaf draw is one of the heavy ones: ${fm.stats.maxDrawKey}`);
  const last = draws[draws.length - 1];
  assert.equal(last.first, leaves - 1, 'the last leaf finishes the tile');
  assert.equal(last.count, 1);
  assert.equal(fm.stats.shadowPending, 0);
  assert.equal(fm.stats.shadowKinds, 1);
  assert.equal(new Set(draws.map((draw) => draw.slot)).size, 1, 'all of it into one atlas slot');

  // Every leaf is drawn through a view that holds positions only and shares the game's own
  // buffer, so every kind's bake is one and the same program (no normals, no morphs, no fog).
  const positions = new Set(parts.map((part) => part.geometry.getAttribute('position')));
  const box = fm.bucketList[0].box;
  assert.equal(box.leaves.length, 50);
  for (const leaf of box.leaves) {
    assert.deepEqual(Object.keys(leaf.geometry.attributes), ['position'], 'a footprint view carries positions only');
    assert.ok(positions.has(leaf.geometry.getAttribute('position')), 'and it is the part\u2019s own buffer');
    assert.notEqual(leaf.geometry, parts[box.leaves.indexOf(leaf)].geometry, 'the part\u2019s geometry itself is left as it was');
  }
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 1, 'and the body casts from it');
});

test('a bake never spends the last of a frame\u2019s idle time: the slice ends when the next frame is nearly due', async (t) => {
  // A frame that has idle time when the slice begins and none left after its first draw.
  let spare = 6;
  const nativeIdle = globalThis.requestIdleCallback;
  globalThis.requestIdleCallback = (fn) => setTimeout(() => {
    spare = 6;
    fn({ timeRemaining: () => spare, didTimeout: false });
  }, 0);
  t.after(() => {
    if (nativeIdle) globalThis.requestIdleCallback = nativeIdle;
    else delete globalThis.requestIdleCallback;
  });
  const draws = [];
  const free = [1, 0];
  const baker = {
    texture: null, slotCount: 2, released: [],
    acquireSlot() { return free.pop() ?? -1; },
    releaseSlot(slot) { free.push(slot); },
    slotUniform() { return [0, 0, 0.1, 0.1]; },
    bake(box, slot, first = 0, count = box.leaves.length) {
      draws.push({ slot, first, count, leaves: box.leaves.length, slice: fm.stats.idleSlices });
      spare = 0.4;
      return true;
    },
    warm() {}, dispose() {},
  };
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  t.after(() => fm.dispose());
  fm.ensureAtlas();
  fm.setActive(true);
  const mesh = makeShipMesh('big');
  const hull = mesh.userData.hull;
  for (let i = 0; i < 19; i++) {
    const part = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), new THREE.MeshLambertMaterial());
    part.position.set((i % 10) * 0.4 - 2, 0.3, Math.floor(i / 10) * 0.4 - 1);
    hull.add(part);
  }
  mesh.position.set(300, 0, 200);
  scene.add(mesh);
  const records = [{ visible: true, viewCulled: false, entity: { id: 7, alive: true, type: 'ship', shipId: 'big', radius: 12, pos: mesh.position, vel: { x: 0, z: 0 } }, mesh }];
  const ctx = { active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records }, keyLightOffset: KEY_LIGHT, lamps: [] };
  fm.update(1 / 60, ctx);

  // The idle slices come one at a time.
  for (let i = 0; i < 300 && fm.stats.shadowPending > 0; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  assert.equal(fm.stats.shadowPending, 0);
  assert.equal(draws[0].leaves, 20);
  const binding = draws;
  assert.equal(binding.length, 20, 'every leaf is drawn once on its own');
  // The first ten for certain (a kind that has waited 300 ms is baked whatever the frame has left,
  // and a loaded machine can take that long to run ten idle callbacks).
  assert.equal(new Set(binding.slice(0, 10).map((draw) => draw.slice)).size, 10, 'one leaf per slice: each draw used up the frame\u2019s idle time');
  const last = draws[draws.length - 1];
  assert.equal(last.first, 19);
  assert.equal(last.count, 1, 'the last slice never redraws earlier parts');
  fm.update(1 / 60, ctx);
  assert.equal(fm.stats.shadowBodies, 1, 'and the body casts from it');
});

test('event wiring lays real marks at real positions and clears on run start', () => {
  const scene = new THREE.Scene();
  const bus = createMiniBus();
  const wasp = { id: 10, alive: true, type: 'ship', radius: 12, mass: 20, pos: { x: 100, z: 200 }, vel: { x: 180, z: 0 } };
  const wall = { id: 99, alive: true, type: 'wall', data: { foundryHallPiece: 'wall' }, pos: { x: 200, z: 200 } };
  const state = {
    entities: new Map([[10, wasp], [99, wall]]),
    combat: { tumble: { 10: { mode: 'tumbling' } } },
    player: { tether: { active: true, targetId: 10, load: 0.75 } },
  };
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  fm.bindBus(bus, state);
  fm.update(0, { active: true, lamps: [] });

  // 1) A ship death -> a scorch of its blast radius x 0.8.
  bus.emit('entity:killed', { id: 10, type: 'ship', radius: 12, pos: { x: 10, z: 20 } });
  // 2) A stone death leaves no burn.
  bus.emit('entity:killed', { id: 77, type: 'asteroid', pos: { x: 10, z: 20 } });
  // 3) A Heavy blow against a wall (>= 6,000) -> a dent, its bright lip away from the light.
  bus.emit('physics:impact', { aId: 10, bId: 99, dp: 8500, pos: { x: 50, z: 60 } });
  // 4) A room kill by fire, as the Adventure room killers report it -> a 60 WU slag splash. (The
  //    Foundry's own fire kills arrive another way: see 4b.)
  bus.emit('stageKiller:kill', { killerId: 'smelter', damageType: 'fire', pos: { x: -80, z: 40 } });
  // 5) A press kill -> the press throat's own rectangle (CX-181 §1: the start press is at
  // hall-local (0, 430), so the body is crushed at that throat). This one crushed a body that
  // did not die in the same instant as the ship above.
  const throat = FOUNDRY_FLOOR_THROATS.find(t => t.id === 'foundry_start_press');
  bus.emit('combat:crushed', { victimId: 11, pos: { x: throat.x, z: throat.z } });
  // 6) A throw leaving the Line -> a scrape.
  bus.emit('massline:throw', { payloadId: 10, payloadSpeed: 220, exitAngle: 0 });
  // 7) A blast -> a scorch of its radius x 0.8.
  bus.emit('bombs:detonated', { pos: { x: -300, z: -100 }, blastRadius: 50 });

  assert.equal(fm.ring.activeCount, 6);
  assert.equal(fm.ring.kind[0], FLOOR_MARK_KIND.scorch);
  assert.equal(fm.ring.kind[1], FLOOR_MARK_KIND.dent);
  assert.ok(Math.abs(fm.ring.sizeX[1] * FLOOR_MARK_DENT_FILL - dentSizeForMomentum(8500)) < 1e-3, 'the dent is 20..50 WU by momentum');
  const away = Math.atan2(0.851, 0.525);
  assert.ok(Math.abs(fm.ring.angle[1] - (away - Math.PI / 4)) < 0.01, 'the dent bright lip faces away from the light');
  assert.equal(fm.ring.kind[2], FLOOR_MARK_KIND.slagSplash);
  assert.ok(Math.abs(fm.ring.sizeX[2] * FLOOR_MARK_SLAG_FILL - FLOOR_MARK_SLAG_SIZE_WU) < 1e-3, 'the slag splash is 60 WU');
  assert.equal(fm.ring.kind[3], FLOOR_MARK_KIND.pressPrint);
  assert.ok(throat && Math.abs(fm.ring.worldX[3] - throat.x) < 1e-6 && Math.abs(fm.ring.worldZ[3] - throat.z) < 1e-6,
    'the press print sits on the throat that did the killing');
  assert.ok(Math.abs(fm.ring.sizeX[3] * FLOOR_MARK_PRESS_FILL - throat.hx * 2) < 1e-3
    && Math.abs(fm.ring.sizeZ[3] * FLOOR_MARK_PRESS_FILL - throat.hz * 2) < 1e-3, 'and is exactly the throat rectangle');
  assert.equal(fm.ring.kind[4], FLOOR_MARK_KIND.scrape);
  assert.equal(fm.ring.kind[5], FLOOR_MARK_KIND.scorch);
  assert.ok(Math.abs(fm.ring.sizeX[5] * FLOOR_MARK_SCORCH_FILL - 50 * 0.8 * 2) < 1e-3, 'a scorch is the blast radius x 0.8');
  assert.ok(FOUNDRY_FLOOR_OBSTACLES.length > 200, 'the deck solid feet are known for the towed-body scrape');

  // 4b) The Foundry's kill by fire, as the sim reports it. The hearth puts Burning on a body; the
  //     body dies through that status, and its kill event carries `cause: 'wasted'`, the label of
  //     every damage-over-time end (killEndLabelFor). It was on fire, so it burned: one slag
  //     splash where it died and no scorch, whoever is credited with the kill.
  const countOf = (kind) => {
    let n = 0;
    for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] === 1 && fm.ring.kind[i] === kind) n += 1;
    return n;
  };
  const newestOf = (kind) => {
    let best = -1;
    for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] === 1 && fm.ring.kind[i] === kind && (best < 0 || fm.ring.birthOrder[i] > fm.ring.birthOrder[best])) best = i;
    return best;
  };
  let slag = countOf(FLOOR_MARK_KIND.slagSplash);
  let soot = countOf(FLOOR_MARK_KIND.scorch);
  bus.emit('combat:statusApplied', { attackerId: 'helios_core', targetId: 31, statusId: 'status_burning', stacks: 1, expiresTick: 900 });
  bus.emit('entity:killed', { id: 31, type: 'ship', killerId: 1, cause: 'wasted', pos: { x: -40, z: 90 } });
  assert.equal(countOf(FLOOR_MARK_KIND.slagSplash), slag + 1, 'a hull that was on fire when it died leaves one slag splash');
  assert.equal(countOf(FLOOR_MARK_KIND.scorch), soot, 'and no scorch: it did not merely blow up');
  const burned = newestOf(FLOOR_MARK_KIND.slagSplash);
  assert.ok(Math.abs(fm.ring.worldX[burned] + 40) < 1e-6 && Math.abs(fm.ring.worldZ[burned] - 90) < 1e-6, 'the slag lies where it burned');
  assert.ok(Math.abs(fm.ring.sizeX[burned] * FLOOR_MARK_SLAG_FILL - FLOOR_MARK_SLAG_SIZE_WU) < 1e-3, 'and is 60 WU');
  assert.equal(fm.ring.heat0[burned], 1, 'molten when laid');
  //     The same `wasted` end on a body that was not on fire is not a burn: soot, not slag.
  bus.emit('entity:killed', { id: 32, type: 'ship', killerId: 1, cause: 'wasted', pos: { x: 60, z: 90 } });
  assert.equal(countOf(FLOOR_MARK_KIND.scorch), soot + 1, 'a damage-over-time end of a body that was not on fire is a scorch');
  assert.equal(countOf(FLOOR_MARK_KIND.slagSplash), slag + 1);
  //     Cryo puts a fire out (the sim clears Burning without a word): what dies after it did not burn.
  bus.emit('combat:statusApplied', { targetId: 33, statusId: 'status_burning' });
  bus.emit('combat:statusApplied', { targetId: 33, statusId: 'status_cryo_lock' });
  bus.emit('entity:killed', { id: 33, type: 'ship', cause: 'wasted', pos: { x: 80, z: 90 } });
  assert.equal(countOf(FLOOR_MARK_KIND.scorch), soot + 2, 'after Cryo the body is no longer on fire');
  //     An expired burn is over too...
  bus.emit('combat:statusApplied', { targetId: 35, statusId: 'status_burning' });
  bus.emit('combat:statusExpired', { targetId: 35, statusId: 'status_burning' });
  bus.emit('entity:killed', { id: 35, type: 'ship', cause: 'wasted', pos: { x: 80, z: 90 } });
  assert.equal(countOf(FLOOR_MARK_KIND.scorch), soot + 3, 'an expired burn is over');
  //     ...and so is one older than any Burning can last.
  bus.emit('combat:statusApplied', { targetId: 34, statusId: 'status_burning' });
  for (let i = 0; i < Math.ceil(FLOOR_MARK_BURNING_MAX_LIFE_S * 60) + 2; i++) fm.update(1 / 60, { active: true, state, lamps: [] });
  bus.emit('entity:killed', { id: 34, type: 'ship', cause: 'wasted', pos: { x: 80, z: 90 } });
  assert.equal(countOf(FLOOR_MARK_KIND.scorch), soot + 4, 'a burn older than any Burning lasts is over');
  assert.equal(countOf(FLOOR_MARK_KIND.slagSplash), slag + 1, 'one slag splash for the one body that burned');
  //     Stone never burns, on fire or not.
  bus.emit('combat:statusApplied', { targetId: 36, statusId: 'status_burning' });
  const marksBeforeStone = fm.ring.activeCount;
  bus.emit('entity:killed', { id: 36, type: 'asteroid', cause: 'wasted', pos: { x: 80, z: 90 } });
  assert.equal(fm.ring.activeCount, marksBeforeStone, 'mineral rock shatters; on fire or not it leaves nothing');
  // 4c) The sim's kill event carries no radius. A death is as wide as the body that died: the
  //     body is still in the state at the instant it dies.
  const giant = { id: 40, alive: false, type: 'ship', radius: 30, pos: { x: 0, z: 0 } };
  state.entities.set(40, giant);
  bus.emit('entity:killed', { id: 40, type: 'ship', killerId: 1, cause: 'kinetic', pos: { x: -60, z: -60 } });
  const giantsBurn = newestOf(FLOOR_MARK_KIND.scorch);
  assert.ok(Math.abs(fm.ring.sizeX[giantsBurn] * FLOOR_MARK_SCORCH_FILL - 30 * 1.55 * 0.8 * 2) < 1e-3, 'a 30 WU body scorch spans its own blast radius x 0.8');
  assert.ok(Math.abs(fm.ring.worldX[giantsBurn] + 60) < 1e-6, 'laid at the death, not where the husk drifted');

  // 8) A tumbling body over 60 WU/s lays a scrape every 40 WU.
  fm.update(1 / 60, { active: true, state, lamps: [] });
  wasp.pos.x += 45;
  fm.update(1 / 60, { active: true, state, lamps: [] });
  let scrapeCount = 0;
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] === 0) continue;
    if (fm.ring.kind[i] === FLOOR_MARK_KIND.scrape) scrapeCount += 1;
  }
  assert.ok(scrapeCount >= 2, 'a tumbling fast body lays a scrape segment every 40 WU');

  const countKind = (kind) => {
    let n = 0;
    for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] === 1 && fm.ring.kind[i] === kind) n += 1;
    return n;
  };

  // 10) A body the jaws close on is crushed, not burned: it leaves the press print and no scorch.
  state.run = { arenaId: 'helios_core' };
  const throat2 = FOUNDRY_FLOOR_THROATS[1] || throat;
  // a) The room takes the credit itself (no pilot's shove): the death lays nothing.
  const scorchBefore = countKind(FLOOR_MARK_KIND.scorch);
  const pressBefore = countKind(FLOOR_MARK_KIND.pressPrint);
  bus.emit('entity:killed', { id: 21, type: 'ship', killerId: 'helios_core', pos: { x: throat2.x, z: throat2.z } });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorchBefore, 'a kill the room credits to itself lays no scorch');
  bus.emit('combat:crushed', { victimId: 21, pos: { x: throat2.x, z: throat2.z } });
  // b) The pilot's shove gets the credit: the death lays its scorch, and the crush event that
  //    follows at once takes it back.
  bus.emit('entity:killed', { id: 22, type: 'ship', killerId: 1, pos: { x: throat2.x, z: throat2.z } });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorchBefore + 1, 'a pilot-credited death lays its scorch first');
  const activeAtDeath = fm.ring.activeCount;
  bus.emit('combat:crushed', { victimId: 22, pos: { x: throat2.x, z: throat2.z } });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorchBefore, 'the crush takes it back: nothing burned');
  assert.equal(fm.ring.activeCount, activeAtDeath - 1 + 1, 'one scorch out, one print in');
  assert.equal(countKind(FLOOR_MARK_KIND.pressPrint), pressBefore + 2, 'each crush leaves its press print');
  // c) A death from an earlier instant keeps its scorch: a later crush is not what killed it.
  bus.emit('entity:killed', { id: 23, type: 'ship', killerId: 1, pos: { x: 130, z: 70 } });
  fm.update(1 / 60, { active: true, state, lamps: [] });
  bus.emit('combat:crushed', { victimId: 23, pos: { x: 140, z: 70 } });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorchBefore + 1, 'an older death keeps its scorch');
  assert.equal(fm.ring.release(0), false, 'a mark that has been shown is never taken back');

  // 8c) The haul: a small black mark under each slam, one big scorch where a throw went off, and none
  //     where it only came apart.
  const scorches = countKind(FLOOR_MARK_KIND.scorch);
  const newestSize = () => fm.ring.sizeX[newestOf(FLOOR_MARK_KIND.scorch)] * FLOOR_MARK_SCORCH_FILL;
  bus.emit('haul:grew', { x: 12, z: 40, radius: 12 });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorches + 1);
  assert.ok(Math.abs(newestSize() - 12) < 1e-3, 'as wide as the wreck\'s radius');
  bus.emit('haul:burst', { x: 30, z: 40, count: 6, struck: 1, reason: 'ship' });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorches + 2, 'one burst lays one mark');
  assert.ok(Math.abs(newestSize() - (34 + 4 * 6) * 0.8 * 2) < 1e-3);
  bus.emit('haul:burst', { x: 60, z: 40, count: 6, struck: 0, reason: 'time' });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorches + 2);
  fm.setActive(false);
  bus.emit('haul:grew', { x: 12, z: 40, radius: 12 });
  assert.equal(countKind(FLOOR_MARK_KIND.scorch), scorches + 2, 'and none in a room without this deck');
  fm.setActive(true);

  // 9) Marks persist until a run boundary, then clear cleanly.
  bus.emit('run:started', {});
  assert.equal(fm.ring.activeCount, 0);
  fm.dispose();
});

test('a hull returning above the deck casts from its current pose before a scene draw', (t) => {
  const scene = new THREE.Scene();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  t.after(() => fm.dispose());
  const mesh = makeShipMesh('wasp');
  scene.add(mesh);
  mesh.position.y = FOUNDRY_FLOOR_TOP_Y - 20;
  scene.updateMatrixWorld(true);
  const entity = { id: 1, alive: true, type: 'ship', shipId: 'wasp', pos: mesh.position };
  const ctx = { active: true, entityFrame: { records: [{ visible: true, entity, mesh }] } };
  mesh.position.y = 0;
  fm.update(0, ctx);
  fm.flushPendingFootprints();
  fm.update(0.1, ctx);
  assert.equal(fm.shadowMesh.count, 2);
  mesh.position.y = FOUNDRY_FLOOR_TOP_Y - 20;
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 0);
});

test('packed flyers darken bright decking through their own wing shapes in the existing draw', async (t) => {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 500);
  camera.position.y = 150;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  const swarm = createLightSwarm(scene, { hullBytes: await ensureLightHullBytes() });
  t.after(() => { fm.dispose(); swarm.dispose(); });
  const ctx = { active: true, state: { render: { camera } }, entityFrame: { records: [] } };
  const rows = ['wasp', 'ghost', 'mine', 'piece0', 'brood:mite', 'wasp'].map((name, slot) =>
    lightBody({ slot, skin: LIGHT_SKIN[name], x: slot === 5 ? 5000 : -60 + slot * 25 }));
  drawRows(swarm, rows);
  fm.update(0, ctx);
  fm.flushPendingFootprints(3);
  fm.update(.1, ctx);
  fm.update(.1, ctx);
  assert.equal(fm.shadowMesh.count, 3, 'two ships and one mite, no loose pieces, mines or offscreen ships');
  assert.equal(fm.stats.shadowDraws, 1);
  const matrix = fm.shadowMesh.instanceMatrix;
  const tiles = new Set();
  for (let i = 0; i < 3; i++) {
    tiles.add(matrix.array[16 * i + 3] + ',' + matrix.array[16 * i + 13]);
    assert.ok(matrix.array[16 * i + 11] <= SHIP_CONTACT_STRENGTH + 1e-6);
  }
  assert.equal(tiles.size, 3, 'a Wasp, a Ghost and a mite each use their own outline');
  const version = matrix.version;
  fm.update(0, ctx);
  assert.equal(matrix.version, version);
  drawRows(swarm, [rows[4]], 2);
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 1, 'only the mite remains');
});

test('brood shadows follow visible body poses, fade with a climbing host and retire with the batch', (t) => {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 500);
  camera.position.y = 150;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  t.after(() => fm.dispose());
  const brood = createLightSwarm(scene);
  const radius = BROOD_FAMILIES[0].radius;
  const draw = () => drawRows(brood, view.px.map((x, slot) => lightBody({ slot, x, z: view.pz[slot], radius,
    skin: LIGHT_SKIN['brood:mite'], phase: view.phase[slot], pattern: view.phase[slot] === 4 ? 4 : 0 })),
    1, { lightHostY: view.victimY });
  const view = { phase: [0, 0], px: [20, 10000], pz: [5, 0], victimY: 0 };
  const ctx = { active: true, state: { render: { camera } }, entityFrame: { records: [] } };
  draw();
  fm.update(0, ctx);
  fm.flushPendingFootprints();
  fm.update(0.1, ctx);
  fm.update(0.1, ctx);
  assert.equal(fm.shadowMesh.count, 1, 'only the in-view patch receives a single contact');
  assert.equal(fm.stats.shadowDraws, 1);
  const rows = fm.shadowMesh.instanceMatrix;
  const x = rows.array[12], strength = rows.array[11], version = rows.version;
  fm.update(0, ctx);
  assert.equal(rows.version, version, 'a stationary batch does not upload again');
  view.px[0] += 15;
  view.phase[0] = 4;
  view.victimY = 12;
  draw();
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 1);
  assert.ok(Math.abs(rows.array[12] - x - 15) < 1e-4);
  assert.ok(rows.array[11] < strength);
  view.victimY = 10000;
  draw();
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 0);
  view.victimY = 0;
  draw();
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 1);
  brood.dispose();
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 0);
});

test('brood warnings lay no shadow, and a body far below the deck lays none', (t) => {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-100, 100, 100, -100, 1, 500);
  camera.position.y = 150;
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const fm = createFloorMarksSystem(scene, { footprintBaker: makeStubBaker() });
  const brood = createLightSwarm(scene);
  t.after(() => { fm.dispose(); brood.dispose(); });
  const ctx = { active: true, state: { render: { camera } }, entityFrame: { records: [] } };
  const spitter = lightBody({ skin: LIGHT_SKIN['brood:spitter'], pattern: 3, phase: 1, warn: 0.5, tx: 30, tz: 0, reach: 12 });
  drawRows(brood, [spitter]);
  assert.ok(brood.stats.marks > 0);
  fm.update(0, ctx);
  fm.flushPendingFootprints();
  fm.update(0.1, ctx);
  fm.update(0.1, ctx);
  assert.equal(fm.shadowMesh.count, 1, 'the body casts, its jaws and pool do not');
  fm.setFloorY(100);
  fm.update(0, ctx);
  assert.equal(fm.shadowMesh.count, 0);
});

test('40 shadow casters and 512 marks reuse their buffers through a sustained workload', (t) => {
  const scene = new THREE.Scene();
  const baker = makeStubBaker();
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  t.after(() => fm.dispose());
  fm.setActive(true);
  fm.setLightDirectionField(createFoundryStoredLightDirection({
    direction: new Uint8Array([196, 236, 175, 255]), directionWidth: 1, directionHeight: 1,
    minX: -2600, maxX: 2600, minZ: -2000, maxZ: 2000,
  }));

  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    fm.add(i % FLOOR_MARK_KIND_COUNT, (i % 32) * 30 - 480, Math.floor(i / 32) * 30 - 240, 26, i * 0.1, 0.4);
  }
  const records = [];
  const ships = [];
  const wasp = makeShipMesh('wasp');
  const bruiser = makeShipMesh('bruiser', 1);
  for (let i = 0; i < 40; i++) {
    const mesh = cloneShipMesh(i < 30 ? wasp : bruiser);
    mesh.position.set((i % 8) * 40, 0, Math.floor(i / 8) * 40);
    scene.add(mesh);
    ships.push(mesh);
    records.push({
      visible: true,
      viewCulled: false,
      entity: { id: i + 1, alive: true, type: 'ship', shipId: i < 30 ? 'wasp' : 'bruiser', radius: 10, pos: mesh.position, vel: { x: 180, z: 40 } },
      mesh,
    });
  }
  // A hot mix: marks cooling and retiring keep the mark buffer rewriting every frame.
  const state = {
    entities: new Map(records.map((r) => [r.entity.id, r.entity])),
    combat: { tumble: { 3: { mode: 'tumbling' } } },
    player: { tether: { active: true, targetId: 5, load: 0.8 } },
  };
  const ctx = {
    active: true, floorY: FOUNDRY_FLOOR_TOP_Y, entityFrame: { records },
    keyLightOffset: KEY_LIGHT, state,
  };
  fm.update(1 / 60, ctx);
  fm.flushPendingFootprints();
  assert.equal(fm.stats.shadowPending, 0, 'both footprints are ready before timing');
  assert.equal(baker.baked.length, 2);

  // Warm up: buckets exist, V8 has compiled the hot loops.
  const tumbling = ships[2];
  function step(frame) {
    ships[frame % ships.length].position.x += 0.6;
    tumbling.position.z = frame % 2 === 0 ? 0 : 45;
    fm.update(1 / 60, ctx);
  }
  for (let i = 0; i < 150; i++) step(i);
  const bucketsAfterWarm = fm.buckets.size;
  const markAttributes = ['aMarkRect', 'aMarkParams', 'aMarkState'].map(name => fm.marksMesh.geometry.getAttribute(name));
  const markBuffers = markAttributes.map(attribute => attribute.array);
  const markStateVersion = markAttributes[2].version;
  const shadowBuffer = fm.shadowMesh.instanceMatrix.array;
  assert.equal(fm.stats.shadowBodies, 40, 'all warmed casters submit');
  assert.equal(fm.shadowMesh.count, 80, 'a thrown shadow and a contact each');
  assert.equal(fm.stats.shadowDraws, 1, '40 ships of 2 kinds draw in 1 shadow call');
  assert.equal(fm.stats.marksDraws, 1, '512 marks draw in 1 call');

  const frames = 900;
  const cpuStart = process.threadCpuUsage?.();
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) step(i + 150);
  const avgMs = (performance.now() - t0) / frames;
  const cpuTime = cpuStart ? process.threadCpuUsage(cpuStart) : null;
  assert.equal(fm.buckets.size, bucketsAfterWarm, 'steady-state frames allocate no new shadow buckets');
  assert.equal(fm.stats.shadowBodies, 40);
  assert.equal(fm.stats.shadowDraws, 1);
  assert.equal(fm.stats.marksDraws, 1);
  assert.equal(fm.stats.marksActive, FLOOR_MARK_CAPACITY, 'the ring stays full while marks keep coming');
  assert.ok(markAttributes[2].version > markStateVersion, 'the scraping body keeps the marks changing');
  markAttributes.forEach((attribute, i) => assert.equal(attribute.array, markBuffers[i], 'mark buffers are retained'));
  assert.equal(fm.shadowMesh.instanceMatrix.array, shadowBuffer, 'the shadow buffer is retained');
  t.diagnostic(`Local wall mean ${avgMs.toFixed(4)} ms for ${frames} frames against the 0.3 ms target`);
  if (cpuTime) {
    const avgThreadMs = (cpuTime.user + cpuTime.system) / (1000 * frames);
    t.diagnostic(`Local main-thread CPU mean ${avgThreadMs.toFixed(4)} ms against the same target`);
  }

  if (typeof global.gc === 'function') {
    const heap = () => { global.gc(); global.gc(); return process.memoryUsage().heapUsed; };
    for (let i = 0; i < 60; i++) step(i);
    const before = heap();
    for (let i = 0; i < 3000; i++) step(i + 60);
    const retained = heap() - before;
    assert.ok(retained < 64 * 1024,
      `steady state retains ${(retained / 3000).toFixed(1)} B/frame over 3000 frames (${retained} B total)`);
  } else {
    t.diagnostic('The optional retained-heap check requires --expose-gc');
  }
});

test('cooling constants are the decided ones', () => {
  assert.equal(FLOOR_MARK_SLAG_COOL_S, 4.0);
  assert.equal(SLAG_COOL, 4.0);
  assert.equal(FLOOR_MARK_PRESS_GLOW_S, 2.0);
  assert.equal(FLOOR_MARK_RETIRE_FADE_S, 2.0);
  assert.equal(FLOOR_MARK_CAPACITY, 120);
  assert.equal(FLOOR_MARK_KIND_COUNT, 6);
});
