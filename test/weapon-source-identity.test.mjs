// Acceptance tests for the weapon SOURCE / CARRIED-PROJECTILE lane.
//
// The bar this file defends is the one that is easy to claim and hard to keep: a weapon family
// must be recognisable from SHAPE, MOTION and TIMING with every colour removed and bloom off.
// So every structural assertion below is deliberately computed from colour-free channels, and the
// two channels that would let a lane cheat - the per-strip RGB and the bolt tint - are dropped
// before anything is compared.
//
// It also holds the lane's two boundaries: a sustained beam may open into a restrained work face
// at its authoritative contact, but it must not invent a detached impact sprite or a projectile's
// damage radius.

import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { WeaponDischargePool } from '../src/render/forceLanguage/weaponDischargePool.js';
import { weaponSignature } from '../src/render/forceLanguage/catalog.js';
import { PersistentCombatBeamPool } from '../src/render/combat/persistentBeams.js';
import { globalProjectileMotion } from '../src/render/projectileMotionPresentation.js';
import {
  EnergyBoltPool,
  BOLT_VARIANT,
  FLIGHT_MODE,
  RIBBON_PROFILE,
  WeaponRibbonPool,
  listWeaponRecipes,
} from '../src/render/weapons/index.js';

// src/systems/weapons.js spawns projectiles with radius 0.7 (1.6 for the guided ordnance body).
const PROJECTILE_COLLISION_RADIUS = 0.7;

const POSE = { x: 0, y: 0.4, z: 0, ax: 1, ay: 0, az: 0 };
const FLASH = { life: 0.12, size0: 1.6, size1: 2.4, opacity0: 1 };

/** Replace the swept batch with a collector so one shot's geometry can be read back exactly. */
function collectingPool() {
  const pool = new WeaponDischargePool(null, { capacity: 4 });
  const frames = [];
  let current = null;
  pool.batch.dispose();
  pool.batch = {
    attributes: [],
    begin() { current = []; frames.push(current); },
    add(values) { current.push(Float32Array.from(values)); return true; },
    end() {},
    reproject() {},
    dispose() {},
  };
  pool.frames = frames;
  return pool;
}

/**
 * Colour-free structural fingerprint of one source beat.
 *
 * Descriptor layout (see WeaponDischargePool._strip): 0..2 origin, 3 angle, 4 path type,
 * 5..6 start/end angle, 7..8 start/end radius, 9 width, 10 lift, 12..14 RGB, 15 opacity,
 * 17 phase, 18 front mode, 19 material style, 23 pitch. Indices 12..15 are deliberately NOT
 * read: a family that only differs by tint must fail these tests.
 */
function grayscaleFingerprint(strips, width) {
  const round = (v) => Math.round(v * 1000) / 1000;
  return strips.map((d) => [
    round(d[4]), // path type: polar ring vs linear blade
    round(d[5]), round(d[6]), // angular placement / sweep
    round(d[7] / width), round(d[8] / width), // radial extents, normalised out of flash size
    round(d[9] / width), // strip width
    round(d[10] / width), // lift out of the plane
    round(d[18]), // travelling front mode
    round(d[19]), // material style
  ].join(':')).join('|');
}

function fireOnce(pool, variant, ownerId = 'ship', flash = FLASH) {
  pool.spawn({ variant }, POSE, ownerId, flash, 1);
}

const RECIPES = listWeaponRecipes();
const VARIANTS = Object.keys(RECIPES);

test('every weapon family emits source geometry whose identity survives grayscale', () => {
  const byVariant = new Map();
  for (const variant of VARIANTS) {
    const pool = collectingPool();
    fireOnce(pool, variant);
    pool.update(0.0001, null, null);
    const slot = pool.slots.find((s) => s.alive);
    const strips = pool.frames[pool.frames.length - 1];
    assert.ok(strips.length > 0, `${variant} must ignite a swept source`);
    byVariant.set(variant, {
      fingerprint: grayscaleFingerprint(strips, slot.width),
      strips: strips.length,
      source: slot.source,
    });
    pool.dispose();
  }

  // One source signature may legitimately be shared by more than one variant (flak and the
  // autocannon are both machined bursts). What may NOT happen is two DIFFERENT authored sources
  // producing the same colour-free geometry.
  const bySource = new Map();
  for (const [variant, record] of byVariant) {
    const signature = weaponSignature(variant);
    const source = signature ? signature.source : record.source;
    const seen = bySource.get(record.fingerprint);
    assert.ok(
      seen === undefined || seen === source,
      `${variant} (${source}) is geometrically identical to ${seen} with colour removed`,
    );
    bySource.set(record.fingerprint, source);
  }
  assert.ok(bySource.size >= 8, `expected at least 8 distinct source geometries, got ${bySource.size}`);

  // Named cross-family separations, so a future edit cannot quietly converge them.
  const kinetic = byVariant.get('autocannon');
  const coherent = byVariant.get('pulse-bolt');
  const induction = byVariant.get('disruptor');
  const propulsion = byVariant.get('thermal-bolt');
  assert.notEqual(kinetic.fingerprint, coherent.fingerprint);
  assert.notEqual(kinetic.fingerprint, induction.fingerprint);
  assert.notEqual(coherent.fingerprint, induction.fingerprint);
  assert.notEqual(propulsion.fingerprint, coherent.fingerprint);
});

test('ballistic sources run a real breech cycle; coherent sources align before they release', () => {
  // A machined impulse is a mechanism: the carrier rides back on ignition and returns. That axial
  // travel is what makes it a breech event rather than a flash pinned to a socket.
  const ballistic = collectingPool();
  fireOnce(ballistic, 'autocannon');
  ballistic.update(0.0001, null, null);
  const ignition = ballistic.frames[0];
  ballistic.update(0.1, null, null);
  const settled = ballistic.frames[1];
  const axialAt = (strips) => Math.min(...strips.map((d) => d[0]));
  assert.ok(axialAt(ignition) < -0.05, 'the carrier must ride back behind the bore on ignition');
  assert.ok(axialAt(settled) > axialAt(ignition), 'and return before the next round');
  ballistic.dispose();

  // A coherent aperture is an alignment: the jaws start apart and close onto the axis, so the
  // collimated core is released by a mechanism that found its line.
  const coherent = collectingPool();
  coherent.spawn({ variant: 'continuous-beam' }, POSE, 'ship', { ...FLASH, life: 0.2 }, 1);
  coherent.update(0.0001, null, null);
  const opening = coherent.frames[0];
  coherent.update(0.15, null, null);
  const latched = coherent.frames[1];
  // Measure the jaw stand-off in units of its own strip width, so the shared lifecycle envelope
  // (which scales every source down as it cools) cannot be mistaken for the alignment stroke.
  const jawSpread = (strips) => Math.max(...strips.map((d) => Math.abs(d[2]) / Math.max(d[9], 1e-6)));
  assert.ok(jawSpread(opening) > jawSpread(latched) * 1.2,
    `coherent jaws must converge onto the axis: ${jawSpread(opening)} -> ${jawSpread(latched)}`);
  const coreReach = (strips) => Math.max(...strips.map((d) => d[8]));
  assert.ok(coreReach(latched) > coreReach(opening), 'the collimated core opens after alignment');
  coherent.dispose();
});

test('electrical branches bridge a real junction and extinguish together', () => {
  const pool = collectingPool();
  fireOnce(pool, 'disruptor');
  pool.update(0.0001, null, null);
  const strips = pool.frames[0];
  // circuit-fork emits limb pairs: an inner limb rooted at the aperture and an outer limb that
  // must START inside the inner limb's reach. A gap there is a branch dangling in empty space.
  assert.equal(strips.length % 2, 0, 'branches come in rooted pairs');
  for (let i = 0; i < strips.length; i += 2) {
    const inner = strips[i];
    const outer = strips[i + 1];
    assert.ok(inner[7] <= 0.2, 'the inner limb is rooted at the aperture');
    assert.ok(outer[7] < inner[8], 'the outer limb starts inside the inner limb: a real junction');
    assert.ok(outer[8] > outer[7], 'and reaches beyond it');
  }
  // Every limb belongs to one slot with one envelope, so they can only die together.
  const live = pool.slots.filter((s) => s.alive);
  assert.equal(live.length, 1);
  pool.update(0.2, null, null);
  assert.equal(pool.slots.filter((s) => s.alive).length, 0, 'the whole discharge extinguishes as one');
  pool.dispose();
});

test('maximum-rate fire keeps a beat and never accumulates a second source', () => {
  const pool = collectingPool();
  const shapes = [];
  for (let shot = 0; shot < 8; shot++) {
    fireOnce(pool, 'autocannon');
    assert.equal(pool.slots.filter((s) => s.alive).length, 1,
      'rapid same-owner fire coalesces; it must never stack a second glowing source');
    pool.update(0.0001, null, null);
    const slot = pool.slots.find((s) => s.alive);
    shapes.push(grayscaleFingerprint(pool.frames[pool.frames.length - 1], slot.width));
    pool.update(0.012, null, null); // ~80 rounds/second, well inside the flash life
  }
  for (let i = 1; i < shapes.length; i++) {
    assert.notEqual(shapes[i], shapes[i - 1], `shot ${i} must not repeat shot ${i - 1} exactly`);
  }
  for (let i = 2; i < shapes.length; i++) {
    assert.equal(shapes[i], shapes[i - 2], 'the breech alternates on a two-stroke cycle');
  }

  // A stream must also not integrate into an opaque blob: the coalesced peak sits below the
  // isolated shot's peak, and there is still exactly one source object.
  const rapidOpacity = pool.slots.find((s) => s.alive).opacity;
  pool.dispose();
  const single = collectingPool();
  fireOnce(single, 'autocannon');
  const soloOpacity = single.slots.find((s) => s.alive).opacity;
  single.dispose();
  assert.ok(rapidOpacity < soloOpacity, `rapid ${rapidOpacity} must sit under solo ${soloOpacity}`);
});

test('weapon wakes occupy depth in a world-anchored cross-section', () => {
  const build = (camera) => {
    const pool = new WeaponRibbonPool(null, { capacity: 4, segments: 8 });
    pool.spawn({ entityId: 1, x: 0, y: 0.3, z: 0, width: 0.6, colorHead: '#fff', colorTail: '#08f', linger: 0.2 });
    for (let i = 1; i < 8; i++) pool.pushHead(1, -i * 5, 0.3, 0);
    pool.update(1 / 60, camera);
    const n = new THREE.Vector3().fromBufferAttribute(pool.geometry.attributes.aRibNormal, 0).normalize();
    const p0 = new THREE.Vector3().fromBufferAttribute(pool.geometry.attributes.position, 0);
    pool.dispose();
    return { n, p0 };
  };

  // Two cameras at the same elevation and range, 45 degrees apart in azimuth. A camera-facing
  // cross-frame has normal == view direction by construction, so its |n . up| would be sin(20deg)
  // ~= 0.35 and the two normals would sit 45 degrees apart.
  const a = build({ x: 0, y: 55, z: -144 });
  const b = build({ x: -102, y: 55, z: -102 });
  const up = new THREE.Vector3(0, 1, 0);
  assert.ok(Math.abs(a.n.dot(up)) > 0.9, `wake must lie in the flight plane, got ${a.n.dot(up)}`);
  assert.ok(Math.abs(b.n.dot(up)) > 0.9, `wake must lie in the flight plane, got ${b.n.dot(up)}`);
  assert.ok(a.n.dot(b.n) > 0.97, 'moving only the camera must not re-roll the sheet');
  assert.ok(a.p0.distanceTo(b.p0) < 0.25, 'nor rebuild its vertices around the new view');

  // Closed sections remain visible in the flight plane without rolling toward the camera.
  const grazing = build({ x: 0, y: 0.5, z: -144 });
  assert.ok(Math.abs(grazing.n.dot(up)) > 0.9, 'the world frame survives a grazing view');
  const volume = new WeaponRibbonPool(null, { capacity: 1, segments: 8 });
  volume.spawn({ entityId: 1, x: 0, y: 0, z: 0, width: 1, profile: RIBBON_PROFILE.BRAID });
  volume.pushHead(1, 5, 0, 0);
  volume.update(0.016, { x: 0, y: 55, z: -144 });
  const positions = () => {
    const attr = volume.geometry.attributes.position;
    const out = [];
    for (let i = 0; i < attr.count; ++i) out.push(attr.getX(i), attr.getY(i), attr.getZ(i));
    return out;
  };
  const first = positions().slice(0, volume.sectionVertices * 3);
  const ys = first.filter((_, i) => i % 3 === 1);
  const zs = first.filter((_, i) => i % 3 === 2);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 1, 'plasma has actual vertical thickness');
  assert.ok(Math.max(...zs) - Math.min(...zs) > 2, 'plasma has a substantial broad body');
  volume.update(0.05, { x: 0, y: 55, z: -144 });
  assert.notDeepEqual(positions().slice(0, volume.sectionVertices * 3), first,
    'cross-section transports while its recorded centreline remains fixed');
  const paused = positions();
  volume.update(0, { x: 0, y: 55, z: -144 });
  assert.deepEqual(positions(), paused, 'pause freezes material transport');
  volume.dispose();
});

test('wake cross-sections are authored per family and phased on distance, not on a clock', () => {
  for (const [variant, recipe] of Object.entries(RECIPES)) {
    assert.ok(Number.isFinite(recipe.flight.ribbonProfile), `${variant} needs an authored wake profile`);
  }
  const drawn = new Set(
    Object.values(RECIPES).filter((r) => r.flight.ribbon).map((r) => r.flight.ribbonProfile),
  );
  assert.ok(drawn.size >= 4,
    `wake-drawing families must span at least 4 cross-sections, got ${[...drawn].join(',')}`);
  assert.equal(RECIPES.autocannon.flight.ribbonProfile, RIBBON_PROFILE.CORD);
  assert.equal(RECIPES.disruptor.flight.ribbonProfile, RIBBON_PROFILE.FORK);
  assert.equal(RECIPES['pulse-bolt'].flight.ribbonProfile, RIBBON_PROFILE.FILAMENT);
  assert.equal(RECIPES['thermal-bolt'].flight.ribbonProfile, RIBBON_PROFILE.BRAID);

  const pool = new WeaponRibbonPool(null, { capacity: 2, segments: 4 });
  // No clock in the wake at all: its internal structure rides world arc length, so a positive
  // display dt cannot advance it while the simulation clock is paused.
  assert.deepEqual(Object.keys(pool.material.uniforms).sort(), ['uGrazeGain', 'uIntensity', 'uModulation']);
  assert.doesNotMatch(pool.material.fragmentShader, /uTime|uSfTime|uBoltTime/);
  // Each profile owns a different lateral density expression, not a different tint.
  for (const marker of [/CORD/, /BRAID/, /FORK/, /SHEET/, /FILAMENT/]) {
    assert.match(pool.material.fragmentShader, marker);
  }
  assert.match(pool.material.fragmentShader, /float facing = clamp\(abs\(dot\(N, V\)\)/,
    'the sheet must carry a view-dependent term (B7)');
  pool.dispose();
});

test('a released wake unravels from the head, and idle slots stop re-uploading', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 64, segments: 8 });
  const publish = () => {
    pool.stream.clearUpdateRanges();
    pool.stream.onUploadCallback();
  };
  pool.spawn({ entityId: 1, x: 0, y: 0.3, z: 0, width: 0.6, colorHead: '#fff', colorTail: '#08f', linger: 0.2 });
  pool.spawn({ entityId: 2, x: 0, y: 0.3, z: 9, width: 0.6, colorHead: '#fff', colorTail: '#08f', linger: 0.2 });
  for (let i = 1; i < 8; i++) {
    pool.pushHead(1, -i * 5, 0.3, 0);
    pool.pushHead(2, -i * 5, 0.3, 9);
  }
  pool.update(1 / 60, { x: 0, y: 55, z: -144 });

  // Two live wakes in a 64-slot pool publish two slots, not the whole buffer.
  const liveBytes = pool.uploadedBytesLastFrame;
  const { position, aAlpha } = pool.geometry.attributes;
  assert.equal(position.data, aAlpha.data);
  assert.deepEqual(position.data.updateRanges, [{ start: 0, count: 2 * 8 * pool.sectionVertices * 14 }]);
  assert.ok(liveBytes / pool.fullUploadBytes < 0.05,
    `two of 64 wakes must not cost a full buffer: ${liveBytes}/${pool.fullUploadBytes}`);
  publish();

  pool.update(0, { x: 0, y: 55, z: -144 });
  assert.equal(pool.uploadedBytesLastFrame, 0, 'settled wake vertices stay resident during hitstop');
  // While the round is still feeding it, the wake is brightest at the head.
  assert.ok(aAlpha.getX(0) > aAlpha.getX(5 * pool.sectionVertices), 'a live wake is densest at the round');

  // Termination: the head goes first, because the round feeding it is gone.
  pool.release(1);
  pool.release(2);
  pool.update(0.1, { x: 0, y: 55, z: -144 });
  const head = aAlpha.getX(0);
  const body = aAlpha.getX(5 * pool.sectionVertices);
  assert.ok(body > 0, 'the far wake is still hanging in space');
  assert.ok(head < body, `head ${head} must unravel before the body ${body}`);
  publish();

  pool.update(0.2, { x: 0, y: 55, z: -144 });
  assert.equal(pool.live, 0);
  assert.equal(aAlpha.getX(0), 0, 'the frame a wake dies still clears its slot');
  assert.equal(pool.geometry.drawRange.count, 0);
  assert.equal(pool.uploadedBytesLastFrame, 0, 'retired rows never reach the driver');
  publish();

  pool.update(1 / 60, { x: 0, y: 55, z: -144 });
  assert.equal(pool.uploadedBytesLastFrame, 0, 'an idle pool must publish nothing at all');
  pool.dispose();
});

test('moving rounds show travel in their sweep or a separate wake behind a rigid body', () => {
  for (const [variant, recipe] of Object.entries(RECIPES)) {
    if (recipe.flight.mode !== FLIGHT_MODE.ENERGY_CARD) continue;
    const { dashLength, width } = recipe.flight;
    if (recipe.flight.boltVariant >= BOLT_VARIANT.DISC) {
      // Discs, glaives and carried payloads keep a rigid head. Their
      // separate wake must carry direction even on a slow frame.
      assert.ok(recipe.flight.ribbon && recipe.flight.ribbonWidth < width
        && recipe.flight.ribbonWidth > 0 && recipe.flight.ribbonLinger > 0, variant);
    } else {
      assert.ok(dashLength / Math.max(width, 1e-6) >= 2,
        `${variant} must stay an elongated moving body (${dashLength} x ${width})`);
    }
    assert.ok(dashLength > PROJECTILE_COLLISION_RADIUS * 4,
      `${variant} dash ${dashLength} must not sit at the collision radius and read as its reach`);
  }
  const pool = new EnergyBoltPool(null, { capacity: 2 });
  const shader = pool.material.vertexShader;
  // Axial extent grows with the distance actually travelled this frame (the swept segment); lateral
  // extent never does. That asymmetry keeps the envelope a motion cue instead of a hazard boundary.
  assert.match(shader, /float swept = length\(axis\);/);
  assert.match(shader, /if \(aBoltSize\.w > 9\.5\)[^]*?dash = width;[^]*?mid = curr - axis/);
  assert.match(shader, /float dash = max\(head, swept\);/);
  assert.doesNotMatch(shader, /float width = [^;]*swept/);
  assert.match(shader, /never a hazard boundary/);
  // Bodies are shaped in the VELOCITY frame; no dialect may fall back to a camera-facing frame.
  assert.match(shader, /no camera-facing billboarding/);
  assert.doesNotMatch(shader, /billboard\s*\(/);
  pool.dispose();
});

test('every bolt dialect has its own silhouette, including siege and ordnance motors', () => {
  const pool = new EnergyBoltPool(null, { capacity: 2 });
  const shader = pool.material.vertexShader;
  // One branch per variant band. Before this lane, kinetic, rail and flak shared the unshaped
  // default, so three of seven dialects were the same object at three widths.
  for (const branch of [
    /aBoltSize\.w < 0\.5/,
    /aBoltSize\.w < 1\.5/,
    /aBoltSize\.w >= 1\.5 && aBoltSize\.w < 2\.5/,
    /aBoltSize\.w >= 2\.5 && aBoltSize\.w < 3\.5/,
    /aBoltSize\.w >= 3\.5 && aBoltSize\.w < 4\.5/,
    /aBoltSize\.w >= 4\.5 && aBoltSize\.w < 5\.5/,
    /aBoltSize\.w >= 5\.5/,
    /aBoltSize\.w > 6\.5/,
    /aBoltSize\.w > 7\.5/,
  ]) assert.match(shader, branch);
  // Every branch must move geometry (shaped.*), not only tint - tint lives in the fragment stage.
  const bodies = shader.split(/} else if \(aBoltSize\.w/).slice(1);
  assert.equal(bodies.length, 9);
  const recipes = listWeaponRecipes();
  const bodiesInFlight = ['ricochet-disc','return-glaive','tumbler-bolt','sticky-charge','singularity-mortar']
    .map(id => recipes[id].flight.boltVariant);
  assert.equal(new Set(bodiesInFlight).size, 5);
  assert.ok(bodiesInFlight.every(id => id > 9));
  assert.match(shader, /aBoltSize.w > 9.5/);
  for (const body of bodies) {
    assert.match(body.split('}')[0] + body.split('}')[1], /shaped\.(x|y|z|yz)/);
  }
  pool.dispose();
});

test('a sustained beam loads into a restrained work face at its authoritative contact', () => {
  const beams = new PersistentCombatBeamPool(THREE, { maxBeams: 2 });
  const sources = [];
  for (const material of [beams.coreMaterial, beams.haloMaterial]) {
    const shader = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <color_fragment>' };
    material.onBeforeCompile(shader);
    sources.push(shader.fragmentShader);
  }
  for (const source of sources) {
    // The far terminal (uv.x -> 1) is the authoritative contact. The beam owns a broad, moving
    // work face there; a detached primary flash would still compete with the impacts lane.
    assert.match(source, /sfContactBand = smoothstep\(0\.\d+, 0\.\d+, vSfBeam\.x\)/,
      'beam must carry a bounded contact band');
    assert.match(source, /sfWorkFace/, 'beam contact must have animated internal work structure');
    // The aperture (uv.x = 0) keeps a distinct source lip: a bounded muzzle term that is full
    // strength at the origin and dies inside the first quarter of the beam, either smoothstep spelling.
    const muzzle = source.match(
      /sfMuzzle\s*=\s*(?:1\.0\s*-\s*smoothstep\(\s*0\.0\s*,\s*(0\.\d+)\s*,\s*vSfBeam\.x\s*\)|smoothstep\(\s*(0\.\d+)\s*,\s*0\.0\s*,\s*vSfBeam\.x\s*\))/,
    );
    assert.ok(muzzle, 'the aperture still has a distinct source lip');
    assert.ok(Number(muzzle[1] ?? muzzle[2]) <= 0.25, 'the aperture still has a distinct source lip');
    assert.match(source, /sfCooling/, 'beam must expose a cooling phase after release');
    // Travelling packets ride world distance, so a moving target cannot stretch them.
    assert.match(source, /sin\(vSfAxial \* [\d.]+ - uSfTime \* [\d.]+\)/);
    assert.doesNotMatch(source, /sin\(vSfBeam\.x \*/, 'uv-phased packets squash with beam length');
  }
  beams.dispose();

  // The carried-projectile pools expose no contact API at all.
  const ribbons = new WeaponRibbonPool(null, { capacity: 1, segments: 4 });
  const bolts = new EnergyBoltPool(null, { capacity: 1 });
  for (const pool of [ribbons, bolts]) {
    for (const name of ['spawnImpact', 'handleHit', 'spawnContact', 'impact']) {
      assert.equal(typeof pool[name], 'undefined', `${pool.constructor.name}.${name} must not exist`);
    }
  }
  ribbons.dispose();
  bolts.dispose();
});

test('an arming warhead stays legible under reduced flash without strobing', () => {
  const warhead = {
    name: 'ProjectileMissileWarhead',
    material: { emissive: { value: null, set(v) { this.value = v; } }, emissiveIntensity: 0 },
  };
  const mesh = { rotation: { x: 0, y: 0, z: 0 }, userData: { warhead }, getObjectByName: () => warhead };
  const entity = { id: 7, spawnTime: 0, data: { weaponId: 'wpn_torpedo_l' } };
  const sample = (a11y) => {
    const seen = [];
    for (let i = 0; i < 40; i++) {
      globalProjectileMotion.updateProjectileMotion(entity, mesh, 1 + i * 0.02, 0.02, a11y);
      seen.push(warhead.material.emissiveIntensity);
    }
    return seen;
  };

  const normal = sample({ reducedMotion: false, reducedFlash: false });
  const spread = Math.max(...normal) - Math.min(...normal);
  assert.ok(spread > 2, `the arming heartbeat must be visible normally, spread ${spread}`);

  const damped = sample({ reducedMotion: false, reducedFlash: true });
  const dampedSpread = Math.max(...damped) - Math.min(...damped);
  assert.ok(dampedSpread < 0.35, `reduced flash must not receive a 2-9 Hz strobe, spread ${dampedSpread}`);
  assert.ok(Math.min(...damped) > 0.5, 'but the warhead must still read as live and arming');
  assert.equal(warhead.material.emissive.value, '#ff3300', 'and it holds the hot arming colour');
});

test('a sustained beam can follow a moving socket without inventing its contact point', () => {
  const pool = new PersistentCombatBeamPool(THREE, { maxBeams: 2, timeoutS: 1 });
  const local = (x, z, out) => { out.x = x; out.z = z; return out; };
  pool.upsert({
    beamKey: 'ship:0', ownerId: 'ship', weaponId: 'beam',
    from: { x: 0, z: 0 }, to: { x: 60, z: 0 },
  }, 1, { coreColor: '#ffffff', accentColor: '#55ccff' });
  pool.update(1, local);
  const entry = pool._byKey.get('ship:0');
  const contactBefore = entry.toX;

  // The ship turns between simulation ticks; the aperture follows at display rate.
  const planeBefore = entry.y;
  pool.update(1.008, local, null, 0, () => ({ x: 4, y: 0.82, z: -3 }));
  assert.equal(entry.fromX, 4);
  assert.equal(entry.fromZ, -3);
  assert.equal(entry.toX, contactBefore, 'the resolver must never move the simulated contact');
  // XZ only. SOCKET_Weapon_Front sits at y 0.0 on some hulls and 0.82 on the Kestrel, but the beam
  // quad carries one y for all four corners, so taking the socket height would lift the far end
  // clean off the contact point and out of the plane the impact owner draws in.
  assert.equal(entry.y, planeBefore, 'the beam must stay in the combat plane');

  // A resolver that cannot find the socket leaves the last authoritative origin alone.
  pool.update(1.016, local, null, 0, () => null);
  assert.equal(entry.fromX, 4);

  // The world axial coordinate tracks the real beam length, which is what keeps packets stable.
  const axial = pool.geometry.attributes.aSfAxial;
  const length = Math.hypot(entry.toX - entry.fromX, entry.toZ - entry.fromZ);
  assert.equal(axial.getX(entry.slot * 4), 0, 'the aperture vertex sits at axial zero');
  assert.ok(Math.abs(axial.getX(entry.slot * 4 + 2) - length) < 1e-3,
    `contact vertex carries the world length (${axial.getX(entry.slot * 4 + 2)} vs ${length})`);
  pool.dispose();
});
