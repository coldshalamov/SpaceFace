// Shields and force-field SURFACES — the shield-response class's two named 2026-09-18 gaps.
//
// 1. "Shield idle shell is static while visible (B16 near-miss)". The shell had no clock at all:
//    every term was a function of the scalar charge, so while the shield was on screen the picture
//    was frozen and its only animation was its own brightness ramp. That is B16 sitting on B17.
// 2. "Shield hit is a gaussian contact ring on a shell+lattice". The contact record aged ONE
//    linear number and the shell derived both the ring's radius and its brightness from it, so a
//    hit could only ever be a circle growing at a constant rate while dimming at a constant rate.
//
// Plus the field-surface material pass: structural members and the machined cross-section must ride
// in already-reserved descriptor floats, must leave weapon-source descriptors neutral, and must not
// cost a strip, an attribute or a descriptor upload.
//
// Deliberately imports the owning modules directly rather than `src/render/vfx.js`: these are
// contracts of the shield and field surfaces themselves, and the whole-hub integration is already
// covered by test/vfx-field-lifecycle.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  SHIELD_HIT_LIFE, SHIELD_HIT_SLOTS,
  addShieldContact, ageShieldContacts, clearShieldContacts, hasShieldContact, readShieldContacts,
} from '../src/render/weapons/shieldContacts.js';
import {
  SHIELD_SHELL_FRAME_UNIFORMS, SHIELD_SHELL_GLSL, SHIELD_SHELL_TIME_UNIFORM,
  setShieldShellClock, shieldShellUniforms,
} from '../src/render/weapons/shieldShell.js';
import { FIELD_SIGNATURES, SURFACE_MATERIALS } from '../src/render/forceLanguage/catalog.js';
import { FieldForcePresentation } from '../src/render/forceLanguage/fieldForcePresentation.js';
import {
  SURFACE_FLOATS, SURFACE_VERTEX, SweptSurfaceBatch,
} from '../src/render/forceLanguage/sweptSurfaceBatch.js';

test('reduced motion freezes contact displacement without clearing the membrane clock', () => {
  const material = { uniforms: shieldShellUniforms() };
  setShieldShellClock(material, 2, false);
  setShieldShellClock(material, 3, true);
  assert.equal(material.uniforms.uShellFlex.value, 0);
  assert.equal(material.uniforms.uShellTime.value, 2);
  setShieldShellClock(material, 4, false);
  assert.equal(material.uniforms.uShellFlex.value, 1);
  assert.equal(material.uniforms.uShellTime.value, 4);
});

const STEP = 1 / 60;
const SCRATCH = new Float32Array(SHIELD_HIT_SLOTS * 4);

function contactTrace(id, frames) {
  const trace = [];
  for (let i = 0; i < frames; i++) {
    readShieldContacts(id, SCRATCH);
    trace.push({
      x: SCRATCH[0], y: SCRATCH[1], z: SCRATCH[2],
      reach: Math.hypot(SCRATCH[0], SCRATCH[1], SCRATCH[2]),
      radiance: SCRATCH[3],
    });
    ageShieldContacts(STEP);
  }
  return trace;
}

test('a shield contact carries propagation and radiance on SEPARATE channels', () => {
  clearShieldContacts();
  addShieldContact('hull', 0.5773502692, 0.5773502692, 0.5773502692, 1);
  const trace = contactTrace('hull', 15);

  assert.equal(trace[0].radiance, 1, 'the bite lands at full authored strength on the strike frame');
  assert.ok(Math.abs(trace[0].reach - 1) < 1e-6, 'the front has not travelled yet on the strike frame');

  const live = trace.filter((f) => f.radiance > 0);
  assert.ok(live.length > 8, 'the contact is readable for most of its life');

  // Propagation rises while radiance falls: two channels, not one number doing both jobs.
  for (let i = 1; i < live.length; i++) {
    assert.ok(live[i].reach >= live[i - 1].reach - 1e-9,
      `front never retreats (frame ${i}: ${live[i].reach} < ${live[i - 1].reach})`);
  }
  assert.ok(live[live.length - 1].reach > 1.8, 'the front does cross the shell within the contact life');

  // The front DECELERATES. A constant-rate ring is the gaussian-circle defect this replaces.
  const early = live[2].reach - live[1].reach;
  const late = live[live.length - 1].reach - live[live.length - 2].reach;
  assert.ok(early > late * 2,
    `the front must brake into the lattice (early ${early.toFixed(4)} vs late ${late.toFixed(4)})`);

  // Radiance is not a straight ramp: the lattice re-radiates as the front crosses panel rings,
  // which is exactly what stops brightness from being the only thing that moves.
  let rises = 0;
  for (let i = 1; i < live.length; i++) if (live[i].radiance > live[i - 1].radiance + 1e-9) rises++;
  assert.ok(rises >= 1, 'cooling has structure rather than being a monotone opacity ramp');

  // The strike point itself never moves — the incandescent bite belongs where the round landed.
  for (const frame of live) {
    const unit = [frame.x / frame.reach, frame.y / frame.reach, frame.z / frame.reach];
    for (const component of unit) {
      assert.ok(Math.abs(component - 0.5773502692) < 1e-5, 'the contact direction is stable');
    }
  }
  clearShieldContacts();
});

test('contacts retire on the authored life and keep the inbound-direction contract', () => {
  clearShieldContacts();
  addShieldContact('hull', -1, 0, 0, 1);
  const hits = readShieldContacts('hull');
  assert.ok(hits[0] < 0, 'contact direction faces the inbound hit');
  assert.equal(hits[3], 1, 'peak radiance is clamped into 0..1');

  // Sampled fine, so the answer is the retirement time and not the frame it was noticed on.
  const fine = 1 / 600;
  let elapsed = 0;
  while (hasShieldContact('hull') && elapsed < 2) { ageShieldContacts(fine); elapsed += fine; }
  assert.ok(elapsed <= SHIELD_HIT_LIFE + fine,
    `a contact never outlives SHIELD_HIT_LIFE (retired at ${elapsed.toFixed(4)}s)`);
  assert.ok(elapsed > SHIELD_HIT_LIFE * 0.9, 'and it uses nearly all of that window');
  assert.equal(readShieldContacts('hull'), null, 'the record is released once nothing is burning');

  // Weak contacts still present: the shell gate reads radiance, not a separate flag.
  addShieldContact('hull', 0, 1, 0, 0.05);
  assert.ok(Math.abs(readShieldContacts('hull')[3] - 0.35) < 1e-6, 'a weak hit is floored, not dropped');
  clearShieldContacts();
});

test('two contacts landing on one frame do not ring in lockstep', () => {
  clearShieldContacts();
  addShieldContact('hull', 1, 0, 0, 1);
  addShieldContact('hull', 0, 0, 1, 1);
  for (let i = 0; i < 6; i++) ageShieldContacts(STEP);
  readShieldContacts('hull', SCRATCH);
  const reachA = Math.hypot(SCRATCH[0], SCRATCH[1], SCRATCH[2]);
  const reachB = Math.hypot(SCRATCH[4], SCRATCH[5], SCRATCH[6]);
  assert.notEqual(reachA, reachB, 'the two fronts cross the lattice at different rates');
  assert.notEqual(SCRATCH[3], SCRATCH[7], 'and they re-radiate out of phase');
  assert.ok(Math.abs(reachA - reachB) < 0.25, 'but they remain the same event, not two unrelated cues');
  clearShieldContacts();
});

test('a glass interception lights a point and narrow fractures, leaving the struck pane open', () => {
  const hit = SHIELD_SHELL_GLSL.slice(SHIELD_SHELL_GLSL.indexOf('vec2 sfShieldContact('),
    SHIELD_SHELL_GLSL.indexOf('vec4 sfShieldShellResponse('));
  assert.match(SHIELD_SHELL_GLSL, /max\(width, fwidth\(distance\)\)/, 'filter fine edges at overhead size');
  assert.match(SHIELD_SHELL_GLSL, /coverage = max\(0\.0, 1\.0 - x \* x\)/, 'a stroke has a clear outside');
  assert.match(hit, /radius = sqrt\(2\.0 \* d\)/, 'width follows chord length, including at the pole');
  const width = (field) => Number(hit.match(new RegExp('sfShieldBand\\(' + field + ', ([0-9.]+)'))?.[1]);
  assert.ok(width('radius') <= 0.09, 'a normal strike occupies at most 9% of the projected radius');
  assert.ok(width('delta') <= 0.025, 'the travelling edge must not grow into a curtain');
  assert.ok(width('fissure') < width('delta'), 'fractures are finer than the pressure front');
  assert.doesNotMatch(hit, /impactVeil|exp\(|uShellTime|sfShieldWorkingFrame/,
    'no face wash or clock rotation of the incoming direction');
  assert.match(hit, /return vec2\(0\.0, edge \* w \* facing\)/, 'torn glass has no central flash');
});

test('the shell owns a clock, and it is the simulation clock', () => {
  assert.match(SHIELD_SHELL_GLSL, /uniform float uShellTime;/,
    'the shared construction declares its own clock, so both consumers compile with or without it');

  // The response must move on something other than the scalar charge. These are the three
  // structural channels the idle shell was missing; losing them is the B16 regression.
  for (const term of ['circulation', 'current', 'breath']) {
    assert.ok(SHIELD_SHELL_GLSL.includes(term), `shell keeps its ${term} channel`);
  }

  // The visible cage itself must turn, not merely have brightness run across a fixed cage. The
  // impact response stays in the unrotated physical direction while only the structural sampling
  // frame precesses, so hits do not skate around the hull as the shield spins.
  for (const term of [
    'sfShieldWorkingFrame', 'shellPulse', 'layerPulse',
    'innerFrame', 'outerFrame',
  ]) {
    assert.ok(SHIELD_SHELL_GLSL.includes(term), `shield keeps its ${term} channel`);
  }
  assert.deepEqual(SHIELD_SHELL_FRAME_UNIFORMS, ['uShellFrameX', 'uShellFrameY', 'uShellFrameZ']);
  for (const name of SHIELD_SHELL_FRAME_UNIFORMS) {
    assert.ok(SHIELD_SHELL_GLSL.includes(`uniform vec3 ${name};`), `shader declares ${name}`);
  }
  assert.equal(SHIELD_SHELL_GLSL.includes('precessAxis = normalize'), false,
    'precession trig is not paid per fragment');
  assert.match(SHIELD_SHELL_GLSL, /m2 > 1e-8 \? rotated \* inversesqrt\(m2\) : normalize\(dir\)/,
    'missing frame uniforms degrade to the identity frame instead of normalizing zero');
  assert.match(SHIELD_SHELL_GLSL, /dir = sfShieldWorkingFrame\(normalize\(dir\)\);/,
    'panel structure samples the slow precessing frame');
  const clockUses = SHIELD_SHELL_GLSL.split('clock').length - 1;
  assert.ok(clockUses >= 4, `the clock drives real structure, not one decorative term (${clockUses} uses)`);

  // Contact arrives on two channels, and a producer that still ships a unit direction is correct.
  assert.match(SHIELD_SHELL_GLSL, /spread\s*=\s*clamp\(len - 1\.0/, 'propagation is read from the encoded reach');
  assert.match(SHIELD_SHELL_GLSL, /age\s*=\s*spread > 0\.0005 \? spread : 1\.0 - w/,
    'a legacy unit-length record still resolves to the old age-from-strength read');

  // No backtick may enter a GLSL template literal: it terminates the JS string and breaks the file.
  assert.equal(SHIELD_SHELL_GLSL.includes('`'), false, 'no backtick inside the shader source');

  const material = { uniforms: shieldShellUniforms() };
  assert.ok(material.uniforms[SHIELD_SHELL_TIME_UNIFORM], 'the time uniform is present');
  for (const name of SHIELD_SHELL_FRAME_UNIFORMS) {
    assert.ok(material.uniforms[name]?.value instanceof Float32Array, `${name} is a zero-allocation vector uniform`);
  }
  assert.equal(setShieldShellClock(material, 0), 0, 'the clock follows simulation time');
  const frame0 = Array.from(material.uniforms.uShellFrameX.value);
  assert.equal(setShieldShellClock(material, 1.2), 1.2, 'the frame advances with simulation time');
  const frame1 = Array.from(material.uniforms.uShellFrameX.value);
  assert.notDeepEqual(frame1, frame0, 'the structural frame visibly turns during a post-hit tail');

  const axes = SHIELD_SHELL_FRAME_UNIFORMS.map((name) => material.uniforms[name].value);
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const length = (a) => Math.hypot(a[0], a[1], a[2]);
  for (const axis of axes) assert.ok(Math.abs(length(axis) - 1) < 2e-6, 'frame basis stays unit length');
  assert.ok(Math.abs(dot(axes[0], axes[1])) < 2e-6, 'frame X/Y stay orthogonal');
  assert.ok(Math.abs(dot(axes[0], axes[2])) < 2e-6, 'frame X/Z stay orthogonal');
  assert.ok(Math.abs(dot(axes[1], axes[2])) < 2e-6, 'frame Y/Z stay orthogonal');

  const held = Array.from(material.uniforms.uShellFrameX.value);
  assert.equal(setShieldShellClock(material, 40, true), 1.2, 'reduced motion holds the shell clock');
  assert.deepEqual(Array.from(material.uniforms.uShellFrameX.value), held,
    'reduced motion also holds the precomputed rotation basis');
  assert.equal(setShieldShellClock(material, Number.NaN), 1.2, 'a broken clock never poisons the uniform');
  assert.equal(setShieldShellClock(null, 1), 0, 'a material without the uniform is simply inert');
});

test('field surfaces carry authored member material in ALREADY-RESERVED floats', () => {
  assert.equal(SURFACE_FLOATS, 36, 'the descriptor did not grow');
  assert.deepEqual(SURFACE_MATERIALS.plain, { flex: 1, ribs: 0, heat: 1 },
    'the neutral member reproduces the previous surface exactly');

  // Weapon sources must be untouched: their 24-float descriptor never reaches the lifecycle branch,
  // and the shader reads the two material channels as neutral when it is not on that branch.
  assert.match(SURFACE_VERTEX, /vMaterial=vec4\(cycle \? iBehavior\.w : 1\.0, cycle \? floor\(iPivot\.z\) : 0\.0, cycle \? iPivot\.w : 1\.0, 0\.0\);/,
    'a legacy weapon strip resolves to a smooth, fully hot surface');
  assert.equal(SURFACE_VERTEX.includes('`'), false, 'no backtick inside the shader source');

  const batch = new SweptSurfaceBatch(new THREE.Scene(), { capacity: 2 });
  batch.begin(1);
  batch.add(new Float32Array(24));
  batch.end();
  assert.equal(batch.attributes[7].getW(0), 0, 'legacy flex float stays at its default');
  assert.equal(batch.attributes[8].getZ(0), 0, 'legacy rib float stays at its default');
  assert.equal(batch.attributes[8].getW(0), 0, 'legacy heat float stays at its default');
  for (const attribute of batch.attributes) {
    assert.ok(attribute.array.every(Number.isFinite), 'every instance float stays finite');
  }
  assert.equal(batch.attributes.length + 1 + 4, 14, 'still 14 of the portable 16 attribute slots');
  batch.dispose();
});

test('every powered tool is built from stiff hardware AND a working membrane, at no extra cost', () => {
  const field = (kind) => ({
    id: kind, kind, center: { x: 40, z: -25 }, radius: 80,
    dir: { x: 1, z: 0 }, halfAngleRad: 0.45, halfWidth: 30, engaged: false,
  });

  for (const [kind, signature] of Object.entries(FIELD_SIGNATURES)) {
    // Shove, Pull, Pin and Plow are drawn by the VFX kit (light, matter, true edges), not by
    // folded-cloth strips; only the folded presenter's remaining tools are checked here.
    if (signature.surfaces === 0) continue;
    const owner = new FieldForcePresentation(new THREE.Scene());
    const state = { simTime: 0, fields: { active: [field(kind)] }, settings: { video: {} } };
    owner.update(0, state);
    state.simTime = 0.5;
    owner.update(0.5, state);

    assert.equal(owner.mesh.count, signature.surfaces,
      `${kind}: the material pass costs no extra strip`);

    let rigid = 0;
    let ribbed = 0;
    let cool = 0;
    let hot = 0;
    let minFlex = Infinity;
    let maxFlex = -Infinity;
    for (let i = 0; i < owner.mesh.count; i++) {
      const flex = owner.batch.attributes[7].getW(i);
      const ribs = owner.batch.attributes[8].getZ(i);
      const heat = owner.batch.attributes[8].getW(i);
      assert.ok(Number.isFinite(flex) && flex >= 0 && flex <= 2, `${kind}: flex stays authored`);
      assert.ok(Number.isFinite(ribs) && ribs >= 0 && ribs <= 16, `${kind}: rib count stays authored`);
      assert.ok(Number.isFinite(heat) && heat >= 0 && heat <= 1, `${kind}: heat stays authored`);
      if (flex <= 0.4) rigid++;
      if (ribs >= 1) ribbed++;
      if (heat <= 0.7) cool++;
      if (heat > 0.9) hot++;
      minFlex = Math.min(minFlex, flex);
      maxFlex = Math.max(maxFlex, flex);
    }
    assert.ok(rigid > 0, `${kind}: has rigid structural members`);
    // Seed is all machined hardware and has no membrane, so the contract is stiffness CONTRAST
    // rather than a fixed membrane threshold — a tool whose every strip flexes alike is the
    // uniform jelly this pass exists to stop.
    assert.ok(maxFlex - minFlex >= 0.4,
      `${kind}: hardware and working surface differ in stiffness (${minFlex} .. ${maxFlex})`);
    assert.ok(ribbed > 0, `${kind}: has a machined cross-section somewhere`);
    assert.ok(cool > 0 && hot > 0, `${kind}: separates cool structure from the hot working surface`);

    // The whole point of putting this in retained descriptor floats: steady tools still sleep.
    const before = owner.batch.attributes.map((a) => a.version);
    state.simTime += STEP;
    owner.update(STEP, state);
    assert.deepEqual(owner.batch.attributes.map((a) => a.version), before,
      `${kind}: material channels are authored once, never republished per frame`);

    // Authority ends: boundary strips go immediately, and the body drains to nothing.
    state.fields.active = [];
    owner.update(0, state);
    for (let i = 0; i < owner.mesh.count; i++) {
      assert.notEqual(owner.batch.attributes[7].getY(i), 1, `${kind}: force boundary retired at once`);
    }
    state.simTime += 1.5;
    owner.update(1.5, state);
    assert.equal(owner.mesh.count, 0, `${kind}: mesh count reaches zero after release`);
    owner.dispose();
  }
});

import {
  clearShieldContactsForGeneration, submitShieldHit, readShieldContactMeta, shieldStrikeRecord, sampleShieldLoad, SHIELD_LOW_CHARGE,
  SHIELD_LOW_GAIN, SHIELD_RADIANCE_CAP,
} from '../src/render/weapons/shieldContacts.js';
import { SHIELD_FLEX_GLSL } from '../src/render/weapons/shieldShell.js';
import { swarmCombatShieldRadius } from '../src/render/weapons/shieldBubblePresentation.js';
import { resolveLatchShieldBite, resolveLineShieldSustain } from '../src/render/vfx/lineShieldBite.js';

test('FX-38 merges the loaded face, keeps opposing fronts and releases the old occupant', () => {
  const entityId = 'merge';
  const p = { entityId, occupantGeneration: 1, origin: [1,0,0], incident: [-1,0,2], absorbed: 8 };
  submitShieldHit(p);
  ageShieldContacts(.012);
  submitShieldHit({ ...p, origin: [1,.1,0], absorbed: 3, incident: [0,1,0] });
  const [seat] = readShieldContactMeta(entityId);
  assert.equal(seat.absorbed, 11);
  assert.ok(seat.origin.y > 0 && seat.origin.y < .05 && seat.tangent.z > .99);
  assert.equal(seat.age, 0);
  submitShieldHit({ ...p, origin: [-1,0,0] });
  assert.equal(shieldStrikeRecord(entityId).cursor, 2);
  assert.equal(readShieldContactMeta(entityId).length, 2);
  const wire = readShieldContacts(entityId);
  assert.equal(wire[3], SHIELD_RADIANCE_CAP);
  assert.equal(wire[7], SHIELD_RADIANCE_CAP);
  const mid = 1 - Math.cos(Math.PI/4);
  assert.ok(.035 + (wire[0]-1)*.62 < mid);
  ageShieldContacts(.1);
  assert.ok(.035 + (wire[0]-1)*.62 > mid && wire[0] !== -wire[4]);
  assert.ok(wire[3] < SHIELD_RADIANCE_CAP && wire[7] < SHIELD_RADIANCE_CAP);
  assert.equal(hasShieldContact(entityId, 2), false);
  assert.equal(readShieldContacts(entityId), null);
  submitShieldHit({ entityId, brokeShield: true });
  assert.equal(shieldStrikeRecord(entityId), null);
});

test('FX-38 low charge interrupts one azimuth, sparse bands keep the same tear geometry', () => {
  const p = { origin: [1,0,0], fraction: SHIELD_LOW_CHARGE/2 };
  submitShieldHit({ ...p, entityId: 'thin' });
  assert.ok(Math.abs(readShieldContacts('thin')[3]-SHIELD_LOW_GAIN) < 1e-6);
  for (const quality of ['low','high']) submitShieldHit({ ...p, entityId: quality, quality, brokeShield: true });
  assert.equal(readShieldContacts('low')[0]-16, readShieldContacts('high')[0]);
  ageShieldContacts(.07);
  assert.equal(readShieldContacts('low')[3], readShieldContacts('high')[3]);
  assert.match(SHIELD_SHELL_GLSL, /lowTank \* smoothstep\(-0\.3, 0\.2, azimuth\)/);
  assert.match(SHIELD_SHELL_GLSL, /if \(bands > 0\.5\) \{[^}]*float fork =/,
    'sparse contacts keep the primary front and skip secondary fractures');
  assert.match(SHIELD_SHELL_GLSL, /smoothstep\(0.0,0.14,1.0-d\)/);
  assert.match(SHIELD_FLEX_GLSL, /facing <= 0.0/);
  assert.match(SHIELD_FLEX_GLSL, /return 0.052\*opening/);
  assert.match(SHIELD_FLEX_GLSL, /-0.127\*bowl\*bowl\*recover/);
  assert.match(SHIELD_FLEX_GLSL, /1.0\+clamp\(load,-0.12,0.052\)/);
  assert.equal(swarmCombatShieldRadius(10), 4.2);
  assert.equal(swarmCombatShieldRadius(1), 1.5);
  clearShieldContacts();
});

test('FX-38 B1 double-submit same frame attributes absorbed to the merged seat', () => {
  // Ordinary bolt route: presenter handleHit and the VFX combat:damage branch both
  // submit through addShieldContact in the same frame. The merged seat's serial
  // advances twice; the charge delta must still land on it exactly once.
  clearShieldContacts();
  const run = (id, submits) => {
    const entity = { id, shield: 100, shieldMax: 100 };
    const data = {};
    sampleShieldLoad(entity, data, 100);
    for (let i = 0; i < submits; i++) addShieldContact(id, -1, 0.12, 0, 1);
    entity.shield = 50;
    sampleShieldLoad(entity, data, 100);
    const seats = readShieldContactMeta(id);
    assert.equal(seats.length, 1, `${id}: one merged seat`);
    return seats[0];
  };
  const dbl = run('dblbolt', 2);
  assert.equal(dbl.absorbed, 50, 'double-submit delta attributed to merged seat');
  assert.equal(dbl.overload, true, 'overload seams fire for ordinary bolts');
  assert.equal(dbl.fraction, 0.5);
  assert.equal(dbl.low, false);
  const sgl = run('sglbolt', 1);
  assert.equal(sgl.absorbed, 50, 'single-submit behaviour unchanged');
  assert.equal(sgl.overload, true);
  clearShieldContacts();
});

test('FX-38 Line latch and repeated live cadence hold one slot', () => {
  const target = { id: 'tow', pos: { x: 0, z: 0 }, shield: 80 };
  const bite = resolveLatchShieldBite(target, 5, 0);
  assert.ok(bite.tangent.y > .9);
  addShieldContact(target.id, bite.dirX, .12, bite.dirZ, bite.strength);
  for (let i = 1; i <= 3; i++) {
    ageShieldContacts(.22);
    const sustain = resolveLineShieldSustain(.23*i, .23*(i-1), .8, 0, true);
    assert.ok(sustain.refresh);
    addShieldContact(target.id, bite.dirX, .12, bite.dirZ, sustain.strength);
    const wire = readShieldContacts(target.id);
    assert.ok(Math.hypot(wire[0],wire[1],wire[2]) > 1.9, 'sustain never relaunches the wave');
    assert.equal(shieldStrikeRecord(target.id).cursor, 1);
    assert.equal(readShieldContactMeta(target.id).length, 1);
  }
  clearShieldContacts();
});

test('FX-38 an unstamped legacy seat cannot cross into a known generation', () => {
  const id = 'recycled';
  addShieldContact(id, 1, .12, 0, 1);
  assert.equal(readShieldContactMeta(id).length, 1);
  clearShieldContactsForGeneration(id, 4);
  assert.equal(readShieldContactMeta(id, 4).length, 0);
  assert.equal(shieldStrikeRecord(id).occupantGeneration, 4);
  clearShieldContacts(id);
});

test('FX-38 reduced-flash latch restarts the front while sustain carries it', () => {
  for (const refresh of [false, true]) {
    const target = { id: 'reduced', pos: { x: 0, z: 0 }, shield: 80, occupantGeneration: 3 };
    const bite = resolveLatchShieldBite(target, 5, 0);
    addShieldContact(target.id, bite.dirX, .12, bite.dirZ, bite.strength, bite);
    ageShieldContacts(.04); // within the merge window for both kinds of bite
    addShieldContact(target.id, bite.dirX, .12, bite.dirZ, .5, { ...bite, refresh });
    const seats = readShieldContactMeta(target.id, 3);
    assert.equal(seats.length, 1);
    assert.equal(seats[0].age, 0);
    if (refresh) assert.ok(seats[0].carriedSpread > 0);
    else assert.equal(seats[0].carriedSpread, 0);
    clearShieldContacts(target.id);
  }
});
