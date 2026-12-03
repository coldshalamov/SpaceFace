// CX-182 — Unit & performance tests for src/render/floorMarks.js
// Covers: 512-mark ring (reuse, 2 s fade, zero pop over a 10-minute run), the 6x6 mark atlas and
// what each kind must read as, cooling timelines, the light seam (CX-181 field -> hall lamps -> key
// light), laid shadows (eligibility, own-mesh footprint, one draw per kind, sweep, tumble, throw),
// event wiring, steady buffer identity, optional retained heap, and the reported 0.3 ms CPU target.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  FLOOR_MARK_CAPACITY,
  FLOOR_MARK_DENT_FILL,
  FLOOR_MARK_DENT_MASSIVE_MOMENTUM,
  FLOOR_MARK_DENT_MAX_SIZE_WU,
  FLOOR_MARK_DENT_MIN_MOMENTUM,
  FLOOR_MARK_DENT_MIN_SIZE_WU,
  FLOOR_MARK_GLOW_TRAIL_S,
  FLOOR_MARK_KIND,
  FLOOR_MARK_KIND_COUNT,
  FLOOR_MARK_PRESS_FILL,
  FLOOR_MARK_PRESS_GLOW_S,
  FLOOR_MARK_RETIRE_FADE_S,
  FLOOR_MARK_SCORCH_FILL,
  FLOOR_MARK_SLAG_FILL,
  FLOOR_MARK_SLAG_SIZE_WU,
  FLOOR_MARK_SLAG_COOL_S,
  FLOOR_MARK_SHADOW_COLOR_HEX,
  FLOOR_MARK_SHADOW_MAX_DARKNESS,
  FLOOR_MARK_SHADOW_MAX_LEN_MULT,
  FLOOR_MARK_SHADOW_MAX_SHEAR,
  FLOOR_MARK_SHADOW_MAX_VEL_STRETCH,
  FLOOR_MARK_SHADOW_MIN_SHEAR,
  FLOOR_MARK_SHAPES_PER_KIND,
  FLOOR_MARK_SLAG_COOL_S as SLAG_COOL,
  FOUNDRY_FLOOR_LAMPS,
  FOUNDRY_FLOOR_OBSTACLES,
  FOUNDRY_FLOOR_THROATS,
  SHADOW_FOOTPRINT_ATLAS_PX,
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
  return {
    bx: [arr[o], arr[o + 2]], bz: [arr[o + 8], arr[o + 10]],
    sweep: [arr[o + 4], arr[o + 5]],
    squash: [arr[o + 3], arr[o + 13]],
    throwDir: [arr[o + 9], arr[o + 1]],
    stretch: arr[o + 6],
    strength: arr[o + 11],
    t: [arr[o + 12], arr[o + 14]],
    margin: arr[o + 7],
  };
}

function tilePixel(data, kind, variant, fx, fy) {
  // fx, fy run -1..1 across the tile (fy up is +1).
  const px = Math.min(TILE - 1, Math.max(0, Math.round((fx + 1) * 0.5 * TILE - 0.5)));
  const py = Math.min(TILE - 1, Math.max(0, Math.round((fy + 1) * 0.5 * TILE - 0.5)));
  const o = ((kind * TILE + py) * (TILE * FLOOR_MARK_SHAPES_PER_KIND) + variant * TILE + px) * 4;
  return [data[o] / 255, data[o + 1] / 255, data[o + 2] / 255, data[o + 3] / 255];
}

test('the 6x6 mark atlas bakes deterministically, and each kind reads as what it is', () => {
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
  // heart, ragged and asymmetric at the edge, as wide on the deck as the table says, and its
  // embers are flecks in the soot, never a fill.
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
    let ember = 0;
    let covered = 0;
    for (let py = 0; py < TILE; py++) {
      for (let px = 0; px < TILE; px++) {
        const [r, , b, al] = tilePixel(d, FLOOR_MARK_KIND.scorch, variant, (px + 0.5) / TILE * 2 - 1, (py + 0.5) / TILE * 2 - 1);
        if (al <= 0.5 || r <= 0.5) continue;
        covered += 1;
        if (b > 0.3) ember += 1;
      }
    }
    assert.ok(ember / covered > 0.01 && ember / covered < 0.22, `scorch ${variant} embers are flecks in the soot (${(ember / covered).toFixed(3)})`);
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

  // Glow trail: a hot core that is narrow across its path.
  assert.ok(tilePixel(d, FLOOR_MARK_KIND.glowTrail, 0, 0, 0)[2] > 0.85, 'glow trail core is hot');
  assert.ok(tilePixel(d, FLOOR_MARK_KIND.glowTrail, 0, 0, 0.88)[2] < 0.05, 'the trail has a faint fringe at its nominal edge');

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

test('512-mark ring: fills to 512, oldest fades smoothly over 2 s before reuse, nothing pops across a 10-minute run', () => {
  const ring = new FloorMarkRing(FLOOR_MARK_CAPACITY);
  assert.equal(ring.capacity, 512);

  for (let i = 0; i < 512; i++) {
    const slot = ring.add('scorch', i * 10, i * -5, 24, i * 0.3, 0.5);
    assert.equal(slot, i);
  }
  assert.equal(ring.activeCount, 512);

  const vis = {};
  ring.computeSlotVisual(0, vis);
  assert.equal(vis.active, true);
  assert.equal(vis.alpha, 1.0);
  assert.equal(vis.retiring, false);

  // Insert mark 513: slot 0 begins retiring over 2.0 s instead of popping out.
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
  const prevAlpha = new Float32Array(512);
  const prevBirth = new Uint32Array(512);
  for (let i = 0; i < 512; i++) {
    ring.computeSlotVisual(i, vis);
    prevAlpha[i] = vis.alpha;
    prevBirth[i] = ring.birthOrder[i];
  }

  let totalAdded = 513;
  let maxDropOnLiveSlot = 0;
  let popsDetected = 0;
  const maxAllowedFadeStep = (dt / FLOOR_MARK_RETIRE_FADE_S) + 0.015;

  for (let tick = 0; tick < 600 * 60; tick++) {
    if (tick % 17 === 0) {
      ring.add(tick % FLOOR_MARK_KIND_COUNT, (tick * 13) % 2000 - 1000, (tick * 29) % 1600 - 800, 26, (tick % 628) / 100, 0.9);
      totalAdded += 1;
    }
    ring.step(dt);

    for (let i = 0; i < 512; i++) {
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
  assert.equal(ring.activeCount, 512, 'ring holds steady at 512 capacity');
  assert.ok(ring.reusedCount > 1500, `reused ${ring.reusedCount} slots over 10 minutes`);
  assert.equal(popsDetected, 0, 'zero slots popped before reaching 0 opacity');
  assert.ok(maxDropOnLiveSlot <= maxAllowedFadeStep,
    `retiring fade step ${maxDropOnLiveSlot.toFixed(4)} stayed within the 2 s ramp`);
});

test('mark cooling timelines and the dent momentum scale match the CX-182 and CX-018 tables', () => {
  const ring = new FloorMarkRing(32);
  const vis = {};

  // Glow trail: 1.2 s orange-white -> dull red, then stays alive as a faint bare-metal scrape.
  const gSlot = ring.add('glowTrail', 0, 0, 20, 0, 1.0, 10);
  ring.computeSlotVisual(gSlot, vis);
  assert.equal(vis.heat, 1.0);
  ring.step(FLOOR_MARK_GLOW_TRAIL_S * 0.5);
  ring.computeSlotVisual(gSlot, vis);
  assert.ok(vis.heat > 0.1 && vis.heat < 0.8, 'glow trail cools mid-life');
  const alphaHot = vis.alpha;
  ring.step(FLOOR_MARK_GLOW_TRAIL_S);
  ring.computeSlotVisual(gSlot, vis);
  assert.equal(vis.active, true, 'glow trail remains alive as a faint scrape');
  assert.equal(vis.heat, 0, 'glow trail heat reaches 0 after 1.2 s');
  assert.ok(vis.steelMix > 0.2 && vis.alpha > 0.3, 'cooled glow trail reads as a faint scrape');
  assert.ok(alphaHot - vis.alpha < 0.5, 'the change from hot smear to faint scrape is a fade, not a pop');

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
  const hearthLamps = [hearth];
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
  sampleLightDirectionField(hearthField, 120, 0, KEY_LIGHT, light, FOUNDRY_FLOOR_LAMPS);
  assert.ok(Math.abs(light.awayX) < 1e-6 && Math.abs(light.awayZ - 1) < 1e-6, 'direction from the field');
  assert.ok(Math.abs(light.strength - 0.5) < 1e-6, 'strength from the field');
  assert.ok(light.shear > FLOOR_MARK_SHADOW_MIN_SHEAR + 2, 'reach from the low fire');
  assert.ok(light.lamp > 0.3 && light.lamp <= 1, 'an owned sample also learns how lit the floor is');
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
      draws++;
      if (failRender) throw drawError;
    },
  };
  const baker = createFootprintBaker(renderer);
  const geometry = new THREE.BoxGeometry(4, 2, 4);
  const box = shadowBoxForGeometry(geometry);
  const previousTarget = new THREE.WebGLRenderTarget(320, 240);
  const previousViewport = [31, 37, 251, 177];
  const previousScissor = [17, 19, 229, 153];
  previousTarget.viewport.fromArray(previousViewport);
  previousTarget.scissor.fromArray(previousScissor);
  previousTarget.scissorTest = true;

  function assertAtlasTile() {
    assert.equal(activeTarget.texture, baker.texture);
    assert.deepEqual(activeViewport.toArray(), expectedTile, 'atlas viewport is in device pixels');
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
  } finally {
    baker.dispose();
    geometry.dispose();
    previousTarget.dispose();
  }
});

test('laid shadows: who casts, the footprint from the body own mesh, one draw per kind, sweep, tumble and throw', () => {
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

  // One quad per body: the sweep runs from under the body to hover x shear, capped at 3x its length.
  const flat = { span: 14 * 1.1, cx: 0, cz: 0, minY: -2 };
  const still = new THREE.Matrix4().makeTranslation(300, 0, 200);
  const out = new Float32Array(16);
  const light = { awayX: 0.6, awayZ: 0.8, shear: 1.2, strength: 1 };
  assert.equal(computeShadowInstance(still.elements, flat, 0, 0, light, FOUNDRY_FLOOR_TOP_Y, out), true);
  const hover = 22;
  const reach = hover * 1.2;
  const d = decodeInstance(out, 0);
  assert.ok(Math.abs(Math.hypot(d.t[0] - 300, d.t[1] - 200) - reach / 2) < 1e-4, 'the quad is centred on the swept shadow');
  assert.ok(d.t[0] > 300 && d.t[1] > 200, 'and it runs away from the light');
  assert.deepEqual(d.squash, [1, 1], 'an upright hull is not foreshortened');
  assert.equal(d.stretch, 0, 'a resting body does not stretch');
  assert.equal(d.strength, 1);
  // Long reach is capped by the body's own length.
  const lowFire = { awayX: 0.6, awayZ: 0.8, shear: 6, strength: 1 };
  computeShadowInstance(still.elements, flat, 0, 0, lowFire, FOUNDRY_FLOOR_TOP_Y, out);
  const far = decodeInstance(out, 0);
  assert.ok(Math.abs(Math.hypot(far.t[0] - 300, far.t[1] - 200) * 2 - 14 * 1.1 * FLOOR_MARK_SHADOW_MAX_LEN_MULT) < 1e-4,
    'no shadow is laid longer than three times its body');
  // A thrown body stretches up to +40% along its throw, at full strength from 440 WU/s.
  computeShadowInstance(still.elements, flat, 0, 500, light, FOUNDRY_FLOOR_TOP_Y, out);
  const thrown = decodeInstance(out, 0);
  assert.ok(Math.abs(thrown.stretch - FLOOR_MARK_SHADOW_MAX_VEL_STRETCH) < 1e-6, 'stretches +40%');
  assert.ok(Math.abs(thrown.throwDir[0]) < 1e-6 && Math.abs(Math.abs(thrown.throwDir[1]) - 1) < 1e-6, 'along the throw');
  computeShadowInstance(still.elements, flat, 100, 0, light, FOUNDRY_FLOOR_TOP_Y, out);
  assert.equal(decodeInstance(out, 0).stretch, 0, 'a drift under 110 WU/s does not stretch');
  // A nearly edge-on hull still submits a thin footprint and the full world-space sweep.
  const edgeOn = new THREE.Matrix4().makeRotationZ(Math.PI / 2 - 0.0001).setPosition(0, 0, 200);
  assert.equal(computeShadowInstance(edgeOn.elements, flat, 0, 0, light, FOUNDRY_FLOOR_TOP_Y, out), true);
  const edge = decodeInstance(out, 0);
  assert.ok(edge.squash[0] > 0 && edge.squash[0] < 0.001 && Math.abs(edge.squash[1] - 1) < 1e-6, 'the hull plan shortens to a sliver across its pitch');
  assert.ok(Math.abs(edge.t[0] - reach * light.awayX / 2) < 1e-4 && Math.abs(edge.t[1] - (200 + reach * light.awayZ / 2)) < 1e-4, 'the sweep still runs away from the light');
});

test('laid shadows in the system: ships of one kind share one footprint and one draw, the pool casts too, the opening plan stays complete', () => {
  const scene = new THREE.Scene();
  const baker = makeStubBaker(4);
  const fm = createFloorMarksSystem(scene, { footprintBaker: baker });
  const warm = fm.shadowMaterial;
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
  assert.equal(fm.stats.shadowDraws, 3, 'one extra instanced draw per body kind');
  assert.equal(fm.bucketList.length, 3);
  assert.equal(baker.baked.length, 3, 'a kind is baked once');

  const waspBucket = fm.bucketList.find(bucket => bucket.key.startsWith('ship:wasp#'));
  const bruiserBucket = fm.bucketList.find(bucket => bucket.key.startsWith('ship:bruiser#'));
  assert.equal(waspBucket.mesh.count, 10);
  assert.equal(bruiserBucket.mesh.count, 3);
  assert.ok(waspBucket.mesh !== bruiserBucket.mesh);
  assert.equal(fm.bucketList.find(bucket => bucket.key.startsWith('pool#')).mesh.count, 2);
  assert.equal(waspBucket.mesh.material.uniforms.uFootprints, bruiserBucket.mesh.material.uniforms.uFootprints,
    'every kind reads one shared footprint atlas');
  assert.notEqual(waspBucket.mesh.material.uniforms.uSlot, bruiserBucket.mesh.material.uniforms.uSlot, 'each kind reads its own slot');
  assert.ok(waspBucket.mesh.renderOrder > fm.marksMesh.renderOrder, 'marks first, then shadows over them');
  assert.equal(waspBucket.mesh.instanceMatrix.usage, THREE.DynamicDrawUsage);

  // Instance 0 is the tumbling, thrown Wasp: foreshortened by its real rotation, stretched +40%.
  const arr = waspBucket.mesh.instanceMatrix.array;
  const tumbling = decodeInstance(arr, 0);
  const resting = decodeInstance(arr, 1);
  assert.ok(Math.abs(tumbling.squash[0] - 0.678) < 0.01 && Math.abs(tumbling.squash[1] - 0.825) < 0.01,
    `the footprint follows the hull real pitch and roll (${tumbling.squash.map(v => v.toFixed(3))})`);
  assert.ok(Math.abs(tumbling.stretch - FLOOR_MARK_SHADOW_MAX_VEL_STRETCH) < 1e-6, 'thrown at 500 WU/s: +40%');
  assert.equal(resting.stretch, 0);
  assert.deepEqual(resting.squash, [1, 1]);
  // The hull's own axes on the deck are rotated by its real pose (not axis-aligned any more).
  const bxLen = Math.hypot(...tumbling.bx);
  assert.ok(Math.abs(tumbling.bx[1] / bxLen - 0.743) < 0.01, 'the shadow outline turns with the hull');
  const restingSpan = Math.hypot(...resting.bx) * 2 / (1 + Math.abs(resting.sweep[0]) + 2 * resting.margin);
  assert.ok(Math.abs(restingSpan - 14 * 1.1) < 1e-4, 'the padded sweep preserves the resting hull footprint');

  // The pool's rock casts from the pool matrix, at the rock's own position.
  const poolShadow = fm.bucketList.find(bucket => bucket.key.startsWith('pool#')).mesh.instanceMatrix.array;
  assert.ok(Math.abs(decodeInstance(poolShadow, 0).t[0] - 700) < 20 && Math.abs(decodeInstance(poolShadow, 0).t[1] - 300) < 20,
    'the rock shadow sits under the pooled rock');

  // A new run has empty marks. Their shader warms, and only the live shadows enter the draw plan.
  const subjects = fm.getCompileSubjects().filter(mesh => mesh.visible);
  assert.equal(subjects.length, 3, 'the opening draws the three laid-shadow kinds');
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
  for (let i = 0; i < FLOOR_MARK_CAPACITY; i++) {
    const x = hallCenter.x + (i % 2 === 0 ? -60 : 60);
    fm.add(i % FLOOR_MARK_KIND_COUNT, x, hallCenter.z + i % 14, 30, 0, 0.65);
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
  const instances = fm.bucketList[0].mesh.instanceMatrix.array;
  assert.equal(decodeInstance(instances, 0).t[0], 100);
  assert.equal(decodeInstance(instances, 1).t[0], 700);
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

  // The slice the game runs between frames: it measures, then bakes what it measured.
  await new Promise(resolve => setTimeout(resolve, 15));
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
  // 4) A room kill by fire -> a 60 WU slag splash.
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

  // 8) A tumbling body over 60 WU/s lays a scrape every 40 WU; a loaded swing lays a glow trail.
  fm.update(1 / 60, { active: true, state, lamps: [] });
  wasp.pos.x += 45;
  fm.update(1 / 60, { active: true, state, lamps: [] });
  let sawGlow = false;
  let scrapeCount = 0;
  for (let i = 0; i < fm.ring.capacity; i++) {
    if (fm.ring.active[i] === 0) continue;
    if (fm.ring.kind[i] === FLOOR_MARK_KIND.glowTrail) sawGlow = true;
    if (fm.ring.kind[i] === FLOOR_MARK_KIND.scrape) scrapeCount += 1;
  }
  assert.equal(sawGlow, true, 'a loaded swing (load >= 0.6) lays a glow trail');
  assert.ok(scrapeCount >= 2, 'a tumbling fast body lays a scrape segment every 40 WU');

  // 10) A body the jaws close on is crushed, not burned: it leaves the press print and no scorch.
  state.run = { arenaId: 'helios_core' };
  const countKind = (kind) => {
    let n = 0;
    for (let i = 0; i < fm.ring.capacity; i++) if (fm.ring.active[i] === 1 && fm.ring.kind[i] === kind) n += 1;
    return n;
  };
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

  // 9) Marks persist until a run boundary, then clear cleanly.
  bus.emit('run:started', {});
  assert.equal(fm.ring.activeCount, 0);
  fm.dispose();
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
  const towed = ships[4];
  function step(frame) {
    ships[frame % ships.length].position.x += 0.6;
    towed.position.z = frame % 2 === 0 ? 20 : 42;
    fm.update(1 / 60, ctx);
  }
  for (let i = 0; i < 150; i++) step(i);
  const bucketsAfterWarm = fm.buckets.size;
  const markAttributes = ['aMarkRect', 'aMarkParams', 'aMarkState'].map(name => fm.marksMesh.geometry.getAttribute(name));
  const markBuffers = markAttributes.map(attribute => attribute.array);
  const markStateVersion = markAttributes[2].version;
  const shadowBuffers = fm.bucketList.map(bucket => bucket.mesh.instanceMatrix.array);
  assert.equal(fm.stats.shadowBodies, 40, 'all warmed casters submit');
  assert.deepEqual(fm.bucketList.map(bucket => bucket.mesh.count).sort((a, b) => a - b), [10, 30]);
  assert.equal(fm.stats.shadowDraws, 2, '40 ships of 2 kinds draw in 2 shadow calls');
  assert.equal(fm.stats.marksDraws, 1, '512 marks draw in 1 call');

  const frames = 900;
  const cpuStart = process.threadCpuUsage?.();
  const t0 = performance.now();
  for (let i = 0; i < frames; i++) step(i + 150);
  const avgMs = (performance.now() - t0) / frames;
  const cpuTime = cpuStart ? process.threadCpuUsage(cpuStart) : null;
  assert.equal(fm.buckets.size, bucketsAfterWarm, 'steady-state frames allocate no new shadow buckets');
  assert.equal(fm.stats.shadowBodies, 40);
  assert.equal(fm.stats.shadowDraws, 2);
  assert.equal(fm.stats.marksDraws, 1);
  assert.equal(fm.stats.marksActive, FLOOR_MARK_CAPACITY, 'the ring stays full while marks keep coming');
  assert.equal(markAttributes[2].version - markStateVersion, frames, 'the hot trail refreshes the marks every measured frame');
  markAttributes.forEach((attribute, i) => assert.equal(attribute.array, markBuffers[i], 'mark buffers are retained'));
  fm.bucketList.forEach((bucket, i) => assert.equal(bucket.mesh.instanceMatrix.array, shadowBuffers[i], 'shadow buffers are retained'));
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
  assert.equal(FLOOR_MARK_GLOW_TRAIL_S, 1.2);
  assert.equal(FLOOR_MARK_RETIRE_FADE_S, 2.0);
  assert.equal(FLOOR_MARK_CAPACITY, 512);
  assert.equal(FLOOR_MARK_KIND_COUNT, 6);
});
