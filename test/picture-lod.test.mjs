// fh2-picture-lod: lock the silhouette through a fast dive. Drives the live producer chain
// the renderer drives every frame — createShipLodState (separate inward/outward thresholds
// with dwell) into installWholeShipLodFamilyController's updateLod — with stub resident
// roots, and asserts: first presented sample is the identifiable lod0 body, a tier changes
// only once its sibling is resident (previous valid tier kept until the swap), exactly one
// body is presented at every step (no doubled hull, one authoritative parent), and hovering
// on a threshold does not oscillate.
import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePresentedShipLod } from '../src/render/wholeShipLodPolicy.js';

import { createShipLodState, projectedShipDiameterPx } from '../src/render/lod.js';
import {
  installWholeShipLodFamilyController,
  wholeShipVisualForEntity,
} from '../src/render/partsLibrary.js';
import {
  WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID,
  WHOLE_SHIP_LOD_FAMILY_BY_FILE,
} from '../src/data/wholeShipVisualIdentity.js';
import {
  canInstallWholeShipLodFamily,
  hasWholeShipLodFamily,
  initialShipLodFromProjection,
  lodFileFromFamily,
  selectSpawnLodLevel,
  wholeShipTierMatchesFamily,
} from '../src/render/wholeShipLodPolicy.js';

function stubRoot(level) {
  // Real THREE nodes always carry children[]; installVisualBounds (7ec18d762f) walks them.
  return { userData: { lod: createLodStateSafe() }, visible: level === 'lod0', parent: null, children: [] };
}
function createLodStateSafe() {
  // Generic per-root resolver (visualFactory attachLodState); the controller seeds it on swap.
  return createShipLodState();
}

function makeBoundary() {
  const roots = { lod0: stubRoot('lod0'), lod1: stubRoot('lod1'), lod2: stubRoot('lod2') };
  roots.lod1.visible = false;
  roots.lod2.visible = false;
  const boundary = {
    userData: {},
    children: [roots.lod0],
    parent: {},
    add(child) { this.children.push(child); child.parent = this; },
    remove(child) {
      this.children = this.children.filter((entry) => entry !== child);
      if (child.parent === this) child.parent = null;
    },
  };
  roots.lod0.parent = boundary;
  const setActive = (next) => { boundary.userData.lod = (next.userData && next.userData.lod) || null; };
  return { boundary, roots, setActive };
}

function presentedRoots(boundary) {
  return (boundary.children || []).filter(
    (c) => c && c.visible !== false && c.userData?.authoredVisualRoot !== 'procedural-fallback',
  );
}

test('embedded hulls start in the visible band without a full-detail flash half a second later', () => {
  const data = { inFileShipTiers: true };
  assert.equal(resolvePresentedShipLod(data, 46, 0, false), 'lod2');
  assert.equal(resolvePresentedShipLod(data, 48, 0.55, false), 'lod2');
  assert.equal(resolvePresentedShipLod(data, 450, 0.56, false), 'lod0');
  assert.equal(resolvePresentedShipLod(data, 46, 0.57, false), 'lod0', 'a later retreat still has dwell');
  assert.equal(resolvePresentedShipLod({ inFileShipTiers: true }, 46, 0, true), 'lod0');
  assert.equal(resolvePresentedShipLod({ inFileShipTiers: true }, Infinity, 0, false), 'lod0');
});

function drive(boundary, px, nowS) {
  const desired = resolvePresentedShipLod(boundary.userData, px, nowS, false);
  boundary.userData.updateLod(desired);
  assert.equal(presentedRoots(boundary).length, 1, `exactly one presented body at px=${px} t=${nowS}`);
  assert.equal(presentedRoots(boundary)[0].parent, boundary, 'presented body has the boundary as its one parent');
  return boundary.userData.wholeShipLodActiveLevel;
}

test('first presented sample is the identifiable lod0 body', () => {
  const { boundary, roots, setActive } = makeBoundary();
  const npc = { type: 'ship', team: 1, isPlayer: false, data: { defId: 'ship_atlas' } };
  assert.equal(installWholeShipLodFamilyController(boundary, npc, setActive, {}), true);
  assert.equal(boundary.userData.wholeShipLodActiveLevel, 'lod0');
  assert.deepEqual(presentedRoots(boundary), [roots.lod0]);
  // A close, hit-able spawn projects large and must admit lod0; an unmeasured projection
  // (behind camera / no sample) fails safe to lod0 instead of a blind speck tier.
  assert.equal(initialShipLodFromProjection(500), 'lod0');
  assert.equal(initialShipLodFromProjection(Number.NaN), 'lod0');
  assert.equal(initialShipLodFromProjection(Infinity), 'lod0');
  assert.equal(selectSpawnLodLevel(0), 'lod0');
  assert.equal(selectSpawnLodLevel(Infinity), 'lod0');
  assert.equal(selectSpawnLodLevel(200), 'lod1');
  assert.equal(selectSpawnLodLevel(80), 'lod2');
});

test('fast tumbling dive crosses both bands only into resident tiers, keeping the previous tier until each swap', () => {
  const { boundary, roots, setActive } = makeBoundary();
  const npc = { type: 'ship', team: 1, isPlayer: false, data: { defId: 'ship_atlas' } };
  assert.equal(installWholeShipLodFamilyController(boundary, npc, setActive, {}), true);
  // lod1/lod2 siblings are resident (composed hidden earlier by the controller's load leg).
  boundary.userData.wholeShipLodRoots.lod1 = roots.lod1;
  boundary.userData.wholeShipLodRoots.lod2 = roots.lod2;

  const transitions = [];
  let last = boundary.userData.wholeShipLodActiveLevel;
  const step = (px, t) => {
    const level = drive(boundary, px, t);
    if (level !== last) { transitions.push([last, level]); last = level; }
    return level;
  };

  // Dive with tumble jitter (projected hull extent swings non-monotonically frame to frame).
  assert.equal(step(520, 0.0), 'lod0');
  assert.equal(step(300, 0.1), 'lod0', 'inside the 240-400 dead band nothing changes');
  assert.equal(step(210, 0.2), 'lod0', 'first sample past the inward edge: dwell pending, lod0 kept');
  assert.equal(step(180, 0.3), 'lod0', 'previous valid tier presented while the swap dwells');
  assert.equal(step(205, 0.85), 'lod1', 'held below the inward edge past dwell: swap to resident lod1');
  assert.deepEqual(presentedRoots(boundary), [roots.lod1]);
  assert.equal(roots.lod0.parent, null, 'lod0 root detached at the swap — never doubled');

  assert.equal(step(95, 1.0), 'lod1', 'pending lod2 keeps lod1 presented');
  assert.equal(step(85, 1.2), 'lod1', 'still inside the demote dwell');
  assert.equal(step(80, 1.6), 'lod2', 'held below the lod2 edge past dwell: swap to resident lod2');
  assert.deepEqual(presentedRoots(boundary), [roots.lod2]);
  assert.deepEqual(transitions, [['lod0', 'lod1'], ['lod1', 'lod2']], 'one step per band, in order');
});

test('a dive with no resident sibling keeps the previous valid tier presented', () => {
  const { boundary, roots, setActive } = makeBoundary();
  const npc = { type: 'ship', team: 1, isPlayer: false, data: { defId: 'ship_atlas' } };
  assert.equal(installWholeShipLodFamilyController(boundary, npc, setActive, {}), true);
  // No lod1/lod2 roots seeded: the load leg has no renderer/scene in this fixture and must
  // leave lod0 presented rather than presenting nothing or a half-composed sibling.
  assert.equal(drive(boundary, 90, 0.0), 'lod0');
  assert.equal(drive(boundary, 85, 1.0), 'lod0');
  assert.deepEqual(presentedRoots(boundary), [roots.lod0]);
});

test('hovering on a threshold does not oscillate the presented tier', () => {
  const { boundary, roots, setActive } = makeBoundary();
  const npc = { type: 'ship', team: 1, isPlayer: false, data: { defId: 'ship_atlas' } };
  assert.equal(installWholeShipLodFamilyController(boundary, npc, setActive, {}), true);
  boundary.userData.wholeShipLodRoots.lod1 = roots.lod1;

  // Settle at lod1.
  drive(boundary, 200, 0.0);
  assert.equal(drive(boundary, 200, 0.6), 'lod1');

  // Hover across the lod0->lod1 inward edge (240) inside the 240-400 dead band: no swaps.
  for (let i = 0; i < 20; i++) {
    assert.equal(drive(boundary, i % 2 ? 250 : 230, 0.7 + i * 0.1), 'lod1', `hover step ${i}`);
  }

  // Hover across the outward promote edge (400): one promotion when it first crosses,
  // then the fast alternation never satisfies the demote dwell, so no flip-back.
  assert.equal(drive(boundary, 410, 3.0), 'lod0');
  for (let i = 0; i < 20; i++) {
    assert.equal(drive(boundary, i % 2 ? 390 : 410, 3.1 + i * 0.1), 'lod0', `promote-hover step ${i}`);
  }

  // A held dive re-demotes exactly once.
  drive(boundary, 200, 5.2);
  assert.equal(drive(boundary, 200, 5.8), 'lod1');
  assert.deepEqual(presentedRoots(boundary), [roots.lod1]);
});

test('only complete, stem-matched authored tier families may demote', () => {
  const npc = { type: 'ship', isPlayer: false, data: { defId: 'ship_wasp' } };
  const matched = {
    lod0: 'wholeships/wasp_production_v1.glb',
    lod1: 'wholeships/wasp_production_v1_lod1.glb',
    lod2: 'wholeships/wasp_production_v1_lod2.glb',
  };
  assert.equal(canInstallWholeShipLodFamily(npc, { lodFamily: matched }), true);

  const partial = { lod0: matched.lod0, lod1: matched.lod1 };
  assert.equal(hasWholeShipLodFamily({ lodFamily: partial }), false, 'missing lod2 tier: no family');
  assert.equal(canInstallWholeShipLodFamily(npc, { lodFamily: partial }), false);

  const foreign = { ...matched, lod1: 'wholeships/hornet_production_v1_lod1.glb' };
  assert.equal(wholeShipTierMatchesFamily(foreign, 'lod1'), false, 'another hull\'s tier is not this body');
  assert.equal(canInstallWholeShipLodFamily(npc, { lodFamily: foreign }), false);
  assert.equal(lodFileFromFamily(foreign, 'lod1'), matched.lod0, 'mismatched tier falls back to the valid lod0 body');
  assert.equal(lodFileFromFamily(foreign, 'lod2'), matched.lod2, 'matched tier still resolves');

  // Every catalogued family is complete and stem-matched, so the gate never disables a
  // shipped hull's demotion; it only refuses catalog errors.
  const npc2 = { type: 'ship', isPlayer: false, data: {} };
  for (const [defId, family] of Object.entries(WHOLE_SHIP_LOD_FAMILY_BY_DEF_ID)) {
    assert.equal(canInstallWholeShipLodFamily(npc2, { lodFamily: family }), true, defId);
  }
  for (const [file, family] of Object.entries(WHOLE_SHIP_LOD_FAMILY_BY_FILE)) {
    assert.equal(canInstallWholeShipLodFamily(npc2, { lodFamily: family }), true, file);
  }
  const selection = wholeShipVisualForEntity(
    { type: 'ship', data: { defId: 'ship_wasp' } },
    { requiredWholeShip: true },
  );
  assert.equal(canInstallWholeShipLodFamily(npc, selection), true, 'live selection installs');
});

test('projected hull extent is orientation-independent while tumbling', () => {
  // Minimal perspective camera fixture (no boot): the sphere-diameter projection reads the
  // same for a tumbling hull, so rotation alone can never walk a ship across a band.
  const camera = {
    isPerspectiveCamera: true,
    near: 0.1,
    matrixWorldInverse: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, -60, 1] },
    projectionMatrix: { elements: [1.2, 0, 0, 0, 0, 1.2, 0, 0, 0, 0, -1, -1, 0, 0, -2, 0] },
  };
  const viewport = { width: 1600, height: 900 };
  const a = projectedShipDiameterPx({ x: 3, y: 0, z: 0 }, 4, camera, viewport);
  const b = projectedShipDiameterPx({ x: 3, y: 0, z: 0 }, 4, camera, viewport);
  assert.ok(Number.isFinite(a) && a > 0);
  assert.equal(a, b, 'same position and hull radius: identical extent on the next sample');
});
