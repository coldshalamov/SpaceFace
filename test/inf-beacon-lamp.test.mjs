// inf-beacon-lamp — the buoy you paid 250 credits for says it is alive.
//
// World beacons carried authored motion life (mooring sway, claim lean, warn rock) but no
// light read at all (`strobeHz: 0`, no lamp anywhere): a claim beacon holding a safe zone on
// a 45-second lease read as a dark stick. Now a permanent buoy runs a calm running light, a
// working claim beacon pulses claim-green, and a lease nearly up switches to the fast
// anti-collision double-flash — slowed, never silenced, under reduced motion.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { buildSiteBankPlateVisual, buildSwarmFortifyVisual } from '../src/render/swarmFortifyVisuals.js';

import {
  BEACON_LAMP_CAP,
  BEACON_LAMP_COLORS,
  BEACON_LAMP_WARN_S,
  BEACON_RUNNING_FLOOR,
  BEACON_SAFE_STEADY_GLOW,
  BeaconLampLayer,
  beaconLampHeight,
  beaconLampSize,
  beaconLampPhase,
  isLampBeacon,
  resolveBeaconLampPlan,
} from '../src/render/beaconLampLife.js';

function buoy(overrides = {}) {
  return {
    id: 'beacon-1',
    type: 'beacon',
    alive: true,
    pos: { x: 120, z: -60 },
    radius: 5,
    data: { storyPropKind: 'claim_beacon', expireAt: 1000 },
    view: { root: null },
    ...overrides,
  };
}

const NOW = 995; // 5 s of lease left on the base buoy

test('Dione flag stays green then pulses red, including with reduced motion', () => {
  const flag = buoy({ data: { storyPropKind: 'dione_range_flag', rangeGreenUntil: 30 } });
  const green = resolveBeaconLampPlan(flag, 29, false, {});
  assert.equal(green.mode, 'range-green'); assert.equal(green.colorHex, BEACON_LAMP_COLORS.rangeGreen);
  assert.equal(green.glow01, 1);
  for (const reduced of [false, true]) {
    const a = resolveBeaconLampPlan(flag, 30, reduced, {});
    const b = resolveBeaconLampPlan(flag, 30.6, reduced, {});
    assert.equal(a.mode, 'range-red'); assert.equal(a.colorHex, BEACON_LAMP_COLORS.rangeRed);
    assert.notEqual(a.glow01, b.glow01); assert.ok(a.glow01 >= .45 && b.glow01 >= .45);
  }
});

test('a permanent buoy runs a light that breathes but never goes dark', () => {
  const lane = buoy({ data: {} });
  let minGlow = 2;
  for (let t = 0; t < 12; t += 0.05) {
    const plan = resolveBeaconLampPlan(lane, t, false, {});
    assert.equal(plan.mode, 'running');
    assert.equal(plan.colorHex, BEACON_LAMP_COLORS.running);
    assert.ok(plan.glow01 >= BEACON_RUNNING_FLOOR - 1e-9, 'a live lamp never reads as a dead one');
    minGlow = Math.min(minGlow, plan.glow01);
  }
  assert.ok(minGlow < 0.8, 'a running light breathes; it is not a steady floodlight');
});

test('a working claim beacon holds a steady green between warnings', () => {
  const claim = buoy({ data: { storyPropKind: 'claim_beacon', expireAt: NOW + 30 } });
  let peak = 0;
  let minGlow = 2;
  for (let t = 0; t < 8; t += 0.02) {
    const plan = resolveBeaconLampPlan(claim, NOW + t, false, {});
    assert.equal(plan.mode, 'working');
    assert.equal(plan.colorHex, BEACON_LAMP_COLORS.working);
    peak = Math.max(peak, plan.glow01);
    minGlow = Math.min(minGlow, plan.glow01);
  }
  assert.equal(peak, BEACON_SAFE_STEADY_GLOW);
  assert.equal(minGlow, peak);
});

test('a lease nearly up switches to the amber anti-collision double-flash', () => {
  const warn = buoy({ data: { storyPropKind: 'claim_beacon', expireAt: NOW + BEACON_LAMP_WARN_S - 0.1 } });
  let peaks = 0;
  let inPulse = false;
  for (let t = 0; t < 3; t += 0.005) {
    const plan = resolveBeaconLampPlan(warn, NOW + t, false, {});
    assert.equal(plan.mode, 'warn');
    assert.equal(plan.colorHex, BEACON_LAMP_COLORS.warn);
    const hot = plan.glow01 > 0.36;
    if (hot && !inPulse) { peaks++; inPulse = true; }
    if (!hot) inPulse = false;
  }
  // ~3.3 periods sampled; a double-flash yields two peaks per period.
  assert.ok(peaks >= 5, `the warn lamp flashes in pairs (saw ${peaks} peaks over 3 s)`);
});

test('reduced motion slows the blink; it never silences it', () => {
  const warn = buoy({ data: { storyPropKind: 'claim_beacon', expireAt: NOW + 3 } });
  const countPeaks = (reduced) => {
    let peaks = 0;
    let inPulse = false;
    for (let t = 0; t < 10; t += 0.01) {
      const hot = resolveBeaconLampPlan(warn, NOW + t, reduced, {}).glow01 > 0.36;
      if (hot && !inPulse) { peaks++; inPulse = true; }
      if (!hot) inPulse = false;
    }
    return peaks;
  };
  const full = countPeaks(false);
  const reduced = countPeaks(true);
  assert.ok(reduced < full / 2, `reduced stretches the period (full ${full} peaks, reduced ${reduced})`);
  assert.ok(reduced >= 4, 'slowed, never silenced — a dark lamp reads as a dead buoy');
  // Even the slower warning has a dark gap after the pair.
  let minGlow = 2;
  for (let t = 0; t < 2.7; t += 0.02) {
    minGlow = Math.min(minGlow, resolveBeaconLampPlan(warn, NOW + t, true, {}).glow01);
  }
  assert.ok(minGlow < 0.01);
});

test('dead, moved-away and non-beacon entities carry no lamp plan', () => {
  const out = {};
  assert.equal(resolveBeaconLampPlan(null, NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ alive: false }), NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ type: 'mine' }), NOW, false, out).live, false);
  assert.equal(resolveBeaconLampPlan(buoy({ pos: { x: NaN, z: 0 } }), NOW, false, out).live, false);
  assert.equal(out.glow01, 0);
  assert.equal(isLampBeacon(buoy({ id: null })), false);
});

test('lamp phase is deterministic per beacon and varies across beacons', () => {
  assert.equal(beaconLampPhase('beacon-7'), beaconLampPhase('beacon-7'));
  assert.notEqual(beaconLampPhase('beacon-7'), beaconLampPhase('beacon-8'));
  // Determinism off the id, never off the clock or a random source.
  const claim = buoy();
  const a = resolveBeaconLampPlan(claim, 42.5, false, {});
  const b = resolveBeaconLampPlan(claim, 42.5, false, {});
  assert.equal(a.glow01, b.glow01);
});

test('the layer mounts one bead per beacon on its view root and releases it with the buoy', () => {
  const layer = new BeaconLampLayer();
  const roots = new Map();
  const makeRoot = () => {
    const children = [];
    return {
      children,
      add(child) { children.push(child); },
      remove(child) { const i = children.indexOf(child); if (i >= 0) children.splice(i, 1); },
    };
  };
  const a = buoy({ id: 'b-a', view: { root: (roots.set('b-a', makeRoot()), roots.get('b-a')) } });
  const b = buoy({ id: 'b-b', view: { root: (roots.set('b-b', makeRoot()), roots.get('b-b')) } });
  layer.update([a, b], NOW, false);
  assert.equal(layer.slots.size, 2);
  assert.equal(roots.get('b-a').children.length, 1, 'one lamp bead on the buoy root');
  // Beacon b leaves the world: its bead is released, a stays lit.
  layer.update([a], NOW + 0.1, false);
  assert.equal(layer.slots.size, 1);
  assert.equal(roots.get('b-b').children.length, 0, 'a gone beacon takes its lamp with it');
  assert.equal(roots.get('b-a').children.length, 1);
  layer.dispose();
});

test('Fortify hardware and site mirrors keep their own power read and leave slots for real buoys', () => {
  const layer = new BeaconLampLayer();
  try {
    const lane = buoy({ data: {}, view: { root: new THREE.Group() } });
    layer.update([lane], NOW);
    assert.equal(lane.view.root.children.length, 1);
    const devices = ['gravity_beacon', 'repulsor_pylon', 'tesla_pair', 'kinetic_turret', 'reflector_fin'];
    const structures = devices.map(deviceId => buoy({
      id: deviceId, data: { swarmFortify: { deviceId, offline: deviceId === 'kinetic_turret' } },
    }));
    // The plate replaces a previous buoy with the same id.
    structures.push(buoy({ id: lane.id, shield: 1, data: { siteBankPlate: { machineId: 19 } } }));
    for (const actor of structures) {
      actor.view.root = buildSiteBankPlateVisual(actor) || buildSwarmFortifyVisual(actor);
      assert.equal(isLampBeacon(actor), false);
      assert.equal(resolveBeaconLampPlan(actor, NOW).live, false);
    }
    const claims = Array.from({ length: BEACON_LAMP_CAP }, (_, i) =>
      buoy({ id: 'claim-' + i, view: { root: new THREE.Group() } }));
    layer.update([...structures, ...claims], NOW + .1, true);
    assert.equal(lane.view.root.children.length, 0, 'free the previous buoy');
    for (const actor of structures) assert.equal(actor.view.root.children.length, 3, 'casing, fittings, emitter');
    for (const claim of claims) assert.ok(layer.slots.has(claim.id));
  } finally {
    layer.dispose();
  }
});

test('the running light sits on the caged buoy and its amber shutter blinks independently', async () => {
  const {createVisualFactory} = await import('../src/render/visualFactory.js');
  const factory = createVisualFactory();
  const entity = { id: 61, type:'beacon', radius:14, data:{ laneId:'lane_helios_tethys' } };
  const a = factory.build(entity), b = factory.build({ ...entity, id:71 });
  const mast = a.getObjectByName('RouteBuoy_mast');
  const optic = a.getObjectByName('RouteBuoy_optic');
  assert.ok(mast && optic);
  assert.equal(a.children.length, 2, 'mast, ballast and vanes share one rigid draw');
  assert.equal(mast.geometry, b.getObjectByName('RouteBuoy_mast').geometry);
  assert.equal(mast.material, b.getObjectByName('RouteBuoy_mast').material);
  assert.equal(mast.material.userData.spacefaceSharedMaterialRole, 'hull');
  assert.equal(mast.onBeforeRender, THREE.Mesh.prototype.onBeforeRender);
  assert.notEqual(optic.onBeforeRender, THREE.Mesh.prototype.onBeforeRender);
  assert.ok(mast.geometry.index.count / 3 <= 928);
  const pos = mast.geometry.getAttribute('position');
  for (let blade = 0; blade < 3; ++blade) {
    const a = blade * Math.PI * 2 / 3;
    let span = 0;
    for (let i = 0; i < pos.count; ++i) if (Math.abs(pos.getY(i)) < .35) {
      span = Math.max(span, pos.getX(i) * Math.cos(a) + pos.getZ(i) * Math.sin(a));
    }
    assert.ok(span > .49, 'the folded vanes keep their full span');
  }
  const { min, max } = mast.geometry.boundingBox;
  assert.ok(min.y < -.87 && max.y > 1);
  const service = new BeaconLampLayer();
  const lane = buoy({ ...entity, view:{root:a} });
  service.update([lane], NOW, false);
  const light = service.slots.get(entity.id)?.bead;
  assert.ok(light);
  const contact = new THREE.Box3().setFromObject(light).min.y;
  assert.ok(contact < max.y * a.scale.y && contact > .98 * a.scale.y);
  assert.ok(optic.geometry === b.getObjectByName('RouteBuoy_optic').geometry);
  assert.ok(optic.material !== b.getObjectByName('RouteBuoy_optic').material);
  assert.equal(optic.userData.spacefaceTags.vfxRole, 'navBlinker');
  service.dispose();
  const offline = factory.build({ ...entity, id:72, data:{ ...entity.data, laneBeaconDead:true } });
  assert.equal(offline.getObjectByName('RouteBuoy_optic').userData.blink, undefined);
  assert.equal(optic.position.y, .86);
  assert.ok(optic.geometry.boundingBox.max.y + optic.position.y < max.y);
});

test('a re-grafted view root keeps the bead on the live root', () => {
  const layer = new BeaconLampLayer();
  const oldRoot = { children: [], add(c) { this.children.push(c); }, remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } };
  const newRoot = { children: [], add(c) { this.children.push(c); }, remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } };
  const e = buoy({ view: { root: oldRoot } });
  layer.update([e], NOW, false);
  assert.equal(oldRoot.children.length, 1);
  e.view.root = newRoot; // authored views re-graft under retained roots
  layer.update([e], NOW + 0.1, false);
  assert.equal(newRoot.children.length, 1, 'the bead follows the live root');
  assert.equal(oldRoot.children.length, 0, 'the stale root lets go');
  layer.dispose();
});

test('lamp size and height remain in world units on a scaled procedural buoy', () => {
  const layer = new BeaconLampLayer();
  const root = new THREE.Group();
  root.scale.setScalar(14);
  const entity = buoy({ radius: 14, view: { root } });
  try {
    layer.update([entity], NOW, false);
    const bead = layer.slots.get(entity.id).bead;
    const position = bead.getWorldPosition(new THREE.Vector3());
    const size = new THREE.Box3().setFromObject(bead).getSize(new THREE.Vector3());
    assert.ok(Math.abs(position.y - beaconLampHeight(entity)) < 1e-6);
    assert.ok(size.x <= 2 * beaconLampSize(entity) + 1e-6);
    assert.ok(size.x > beaconLampSize(entity), 'the light stays visible');
  } finally { layer.dispose(); }
});

test('the handoff lens uses its mast, never the objective volume, and stays the same size as it pulses', t => {
  const layer = new BeaconLampLayer();
  t.after(() => layer.dispose());
  const actor = buoy({ radius: 80, view: { root: new THREE.Group() },
    data: { assetRef: 'asset.slice.kessler_handoff_beacon' } });
  layer.update([actor], NOW);
  const { bead } = layer.slots.get(actor.id);
  const size = bead.scale.clone();
  assert.ok(Math.abs(bead.position.y - 80 * .32 * 1.075) < .1);
  assert.ok(size.x < 2.5 && bead.geometry.attributes.color);
  layer.update([actor], NOW + 1);
  assert.ok(bead.scale.equals(size), 'glass stays fixed');
  actor.data.laneBeaconDead = true;
  layer.update([actor], NOW + 2);
  assert.equal(layer.slots.size, 0, 'an offline lane stays dark');
});

test('despawned beacon lamp materials recycle instead of disposing and evicting the shader program', () => {
  const layer = new BeaconLampLayer();
  const makeRoot = () => ({ children: [], add(c) { this.children.push(c); }, remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); } });
  const a = buoy({ id: 'b-rec-1', view: { root: makeRoot() } });
  const b = buoy({ id: 'b-rec-2', view: { root: makeRoot() } });
  layer.update([a], NOW, false);
  const firstMat = layer.slots.get('b-rec-1').material;
  let disposed = 0;
  const origDispose = firstMat.dispose.bind(firstMat);
  firstMat.dispose = () => { disposed++; origDispose(); };
  layer.update([], NOW + 0.1, false);
  assert.equal(disposed, 0, 'despawning a beacon must recycle rather than dispose its material');
  layer.update([b], NOW + 0.2, false);
  assert.equal(layer.slots.get('b-rec-2').material, firstMat, 'next beacon reuses the pooled material instance');
  layer.dispose();
  assert.equal(disposed, 1, 'layer.dispose() releases pooled and active materials');
});

test('the tracked set is bounded', () => {
  assert.ok(BEACON_LAMP_CAP >= 2, 'claim beacons cap at 2 active by sim design');
  assert.ok(BEACON_LAMP_CAP <= 24, 'the lamp set never becomes an unbounded crowd');
});

test('the live owner is wired: vfx updates the lamp layer with the presented sim time', () => {
  const worldCues = readFileSync(new URL('../src/render/vfx/worldCues.js', import.meta.url), 'utf8');
  assert.match(worldCues, /_updateBeaconLampLife\(\.\.\.a\) \{ return updateBeaconLampLife\(this, \.\.\.a\); \},/,
    'the world-cue delegate wires the lamp pass');
  // 1943335869 moved effect updaters onto the lean wake registry: the lamp layer is
  // walked by the 'beaconLamps' wake entry, not a direct call in the frame update.
  const wake = readFileSync(new URL('../src/render/vfx/vfxWakeRegistry.js', import.meta.url), 'utf8');
  assert.match(wake, /id: 'beaconLamps',[\s\S]*?run: \(host\) => host\._updateBeaconLampLife\(\) \|\| 0,/,
    'the wake registry walks the lamp layer');
  const worldUpdates = readFileSync(new URL('../src/render/vfx/updates/worldUpdates.js', import.meta.url), 'utf8');
  assert.match(worldUpdates, /indexedTypeScan\(vfx\.state, 'radarContacts'\)/,
    'beacons have no typed lane; the scan uses the radar bucket with its own predicate');
});
