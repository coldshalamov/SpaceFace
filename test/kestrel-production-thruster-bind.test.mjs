import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import { validateRecipe } from '../src/render/thruster/recipes/validate.js';
import {
  KESTREL_MAIN_PLUME_RECIPE,
  KESTREL_RCS_RECIPE,
} from '../src/render/thruster/recipes/kestrelRecipes.js';
import { ContinuousPlumeSystem } from '../src/render/thruster/systems/continuousPlume.js';
import { RcsImpulseSystem, assertRcsStructurallyDistinct } from '../src/render/thruster/systems/rcsImpulse.js';
import {
  FLOW_FLIPBOOK_VERTEX,
  FLOW_FLIPBOOK_FRAGMENT,
  computeLayerRadiance,
} from '../src/render/thruster/materials/flowFlipbookMaterial.js';
import { createBus } from '../src/core/eventBus.js';
import { createVfxPrecompileSalvo, vfx } from '../src/render/vfx.js';

const vfxSource = readFileSync(new URL('../src/render/vfx/updates/trailUpdates.js', import.meta.url), 'utf8');
const captureSource = readFileSync(new URL('../scripts/capture-thruster-acceptance.mjs', import.meta.url), 'utf8');

test('accepted Kestrel recipes construct the real batched runtime systems', () => {
  assert.equal(validateRecipe(KESTREL_MAIN_PLUME_RECIPE).ok, true);
  assert.equal(validateRecipe(KESTREL_RCS_RECIPE).ok, true);
  assert.equal(assertRcsStructurallyDistinct(KESTREL_MAIN_PLUME_RECIPE, KESTREL_RCS_RECIPE).ok, true);

  const plume = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  const rcs = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  assert.equal(plume.assertLayerBindings().ok, true);
  assert.equal(rcs.assertLayerBindings().ok, true);
  assert.ok(plume.group.children.every((child) => child.isInstancedMesh));
  assert.ok(rcs.group.children.every((child) => child.isInstancedMesh));
  assert.ok(rcs.layerBatches.every((batch) => batch.material.userData.usesSharedAxialEnvelope === true));
  assert.ok(rcs.layerBatches.every((batch) => batch.material.uniforms.uImpulseJet.value === 1));
  assert.ok(rcs.layerBatches.every((batch) => batch.material.userData.impulseJet === true));
  assert.ok(plume.layerBatches.every((batch) => batch.material.uniforms.uCoreWhitenessCap.value
    === KESTREL_MAIN_PLUME_RECIPE.accessibility.reducedFlash.coreWhitenessCap));
  assert.ok(rcs.layerBatches.every((batch) => batch.material.uniforms.uCoreWhitenessCap.value
    === KESTREL_RCS_RECIPE.accessibility.reducedFlash.coreWhitenessCap));
  plume.dispose();
  rcs.dispose();
});

test('recipe validation owns role-specific readability and turbo-structure bounds', () => {
  const badWidth = structuredClone(KESTREL_MAIN_PLUME_RECIPE);
  badWidth.accessibility.reducedMotion.roleWidthScale.core = 0.1;
  const widthResult = validateRecipe(badWidth);
  assert.equal(widthResult.ok, false);
  assert.ok(widthResult.errors.some((issue) => issue.path
    === 'accessibility.reducedMotion.roleWidthScale.core'));

  const badBoost = structuredClone(KESTREL_MAIN_PLUME_RECIPE);
  badBoost.identity.layeringCharacter.boostStructuralDrive = 2;
  const boostResult = validateRecipe(badBoost);
  assert.equal(boostResult.ok, false);
  assert.ok(boostResult.errors.some((issue) => issue.path
    === 'identity.layeringCharacter.boostStructuralDrive'));
});

test('live Kestrel seam suppresses the legacy bead trail and generic boost burst', () => {
  assert.match(vfxSource, /_usesProductionThruster\(e\)/);
  const system = Object.create(vfx);
  system._scene = {};
  system.state = { playerId: 'player' };
  system._trailSpawnScratch = { particles: 8, streaks: 8 };
  let fallbackSpawns = 0;
  system._spawnTrailStreak = () => { fallbackSpawns++; };
  const result = system._emitEngineTrail(
    { id: 'player', type: 'ship' }, 1, 1 / 60, system._trailSpawnScratch,
  );
  assert.equal(result, system._trailSpawnScratch,
    'production suppression retains the allocation-free scratch result');
  assert.deepEqual(result, { particles: 0, streaks: 0 });
  assert.equal(fallbackSpawns, 0, 'production Kestrel cannot layer the legacy fallback streak');
  assert.match(vfxSource, /if \(vfx\._usesProductionThruster\(e\)\) return result;/,
    'event-driven thrust/boost paths must not layer generic sprites over the production plume');
  // Production owners: fleet constructs ContinuousPlumeSystem + RcsImpulseSystem per family.
  assert.match(vfxSource, /FamilyProductionFleet/);
  assert.match(vfxSource, /new FamilyProductionFleet\(/);
  const fleetSource = readFileSync(new URL('../src/render/thruster/systems/familyFleet.js', import.meta.url), 'utf8');
  assert.match(fleetSource, /new ContinuousPlumeSystem\(/);
  assert.match(fleetSource, /new RcsImpulseSystem\(/);
});

test('live Kestrel plume remains visible when the legacy HDR-energy toggle is off', () => {
  const scene = new THREE.Scene();
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
    rot: 0,
    radius: 4,
    data: { defId: 'ship_kestrel' },
  };
  const state = {
    playerId: 1,
    player: {},
    entities: new Map([[1, player]]),
    entityList: [player],
    input: { moveZ: 1, turnIntent: 0 },
    settings: {
      video: {
        particleQuality: 'medium',
        engineTrails: true,
        energyMaterials: false,
        motionReduce: false,
        bloom: false,
      },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: {} });

  assert.equal(system._updateEnergy(1 / 60), true,
    'the production exhaust is an engine-trail visual, not an optional Massline/HDR experiment');
  // The player hero exhaust is the unified plasma stream; the continuous card family keeps
  // zero sockets for the player by design, so visibility lives on plasmaStream, not plumeSystem.
  const plasma = system._energy && system._energy.plasmaStream;
  assert.ok(plasma && plasma.group && plasma.group.visible,
    'normal forward thrust must publish a visible production plume');
  assert.ok(plasma._throat.visible && plasma._throat.count > 0,
    'at least one plume element must reach the live draw list');

  system._disposeEnergy();
});

test('production thruster pose tracks the nozzle every display frame at high speed', () => {
  // Regression: a 30 Hz cadence left thruster VFX one frame behind the hull at high speed.
  // Player hero is the unified plasma stream; path live head must advance every update().
  assert.doesNotMatch(vfxSource, /VFX_ENERGY_PLUME_HZ/,
    'production plume must not be cadence-gated behind a reduced-Hz constant');
  assert.doesNotMatch(vfxSource, /_cadenceEnergyPlume/,
    'production plume must not use the optional subsystem cadence accumulator');

  const scene = new THREE.Scene();
  const player = {
    id: 1,
    type: 'ship',
    alive: true,
    pos: { x: 0, z: 0 },
    vel: { x: 255, z: 0 },
    rot: 0,
    radius: 4,
    maxSpeed: 120,
    data: { defId: 'ship_kestrel' },
    flags: {},
  };
  const state = {
    playerId: 1,
    player: {},
    entities: new Map([[1, player]]),
    entityList: [player],
    input: { moveZ: 1, turnIntent: 0 },
    settings: {
      video: {
        particleQuality: 'high',
        engineTrails: true,
        energyMaterials: false,
        motionReduce: false,
        bloom: false,
      },
      accessibility: { flashReduce: false },
    },
    render: { scene },
  };
  const system = Object.create(vfx);
  system.init({ state, bus: createBus(), helpers: {} });

  const dt = 1 / 60;
  const nozzleX = [];
  for (let i = 0; i < 4; i++) {
    player.pos.x = i * 255 * dt;
    assert.equal(system._updateEnergy(dt), true, `frame ${i} must keep the production thruster active`);
    const plasma = system._energy.plasmaStream;
    assert.ok(plasma, `frame ${i} must own the unified plasma stream`);
    const path = plasma.inspect().path;
    assert.ok(path.hasLive, `frame ${i} plasma path must have a live nozzle head`);
    nozzleX.push(path.liveX);
  }

  for (let i = 1; i < nozzleX.length; i++) {
    const step = nozzleX[i] - nozzleX[i - 1];
    assert.ok(step > 255 * dt * 0.85,
      `nozzle pose must advance ~full frame distance at SPD 255 (step=${step.toFixed(3)} on frame ${i})`);
  }

  system._disposeEnergy();
});

test('startup VFX precompile salvo contains the production plume shader family', () => {
  const salvo = createVfxPrecompileSalvo();
  const plumeRoles = [];
  salvo.traverse((object) => {
    if (object.material?.userData?.thrusterMaterial) {
      plumeRoles.push(object.material.userData.layerRole);
    }
  });
  assert.ok(plumeRoles.includes('core') && plumeRoles.includes('vapor'),
    `precompile must warm both the hot core and vapor shader paths; found ${plumeRoles.join(', ')}`);
});

test('reduced flash preserves useful continuous plume radiance with one intensity scale', () => {
  const normal = computeLayerRadiance(1, 1, 1, false);
  const reduced = computeLayerRadiance(1, 0.68, 1, true);
  assert.ok(Math.abs((reduced / normal) - 0.68) < 1e-9,
    'the accessibility recipe scale must be applied once, not squared by the shader');
  assert.ok(reduced >= normal * 0.65,
    'reduced flash must retain constant propulsion feedback while limiting flashes');
  assert.doesNotMatch(FLOW_FLIPBOOK_FRAGMENT, /uIntensity[^;]*mix\(1\.0,\s*0\.55,\s*uReducedFlash\)/,
    'the fragment shader must not reapply the recipe intensity scale');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /uCoreWhitenessCap,\s*uReducedFlash/,
    'reduced flash must continue to cap hot-core whiteness');
});

test('main and RCS reduced-motion flow scales are applied exactly once', () => {
  const sockets = [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }];
  const plume = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  plume.update(1, 1, sockets, { a11y: { reducedMotion: false } });
  const plumeNormal = plume.layerBatches.find((batch) => batch.role === 'inner').material.uniforms.uFlowSpeed.value;
  plume.reset();
  plume.update(1, 1, sockets, { a11y: { reducedMotion: true } });
  const plumeReduced = plume.layerBatches.find((batch) => batch.role === 'inner').material.uniforms.uFlowSpeed.value;
  assert.ok(Math.abs((plumeReduced / plumeNormal) - 0.12) < 1e-6,
    'main flow uses the authored 0.12 reduced-motion scale once');

  const rcs = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  rcs.fire([0, 0, 0], [0, 0, 1], 1);
  rcs.update(0.04, { reducedMotion: false });
  const rcsNormal = rcs.layerBatches.find((batch) => batch.role === 'inner').material.uniforms.uFlowSpeed.value;
  rcs.reset();
  rcs.fire([0, 0, 0], [0, 0, 1], 1);
  rcs.update(0.04, { reducedMotion: true });
  const rcsReduced = rcs.layerBatches.find((batch) => batch.role === 'inner').material.uniforms.uFlowSpeed.value;
  assert.ok(Math.abs((rcsReduced / rcsNormal) - 0.08) < 1e-6,
    'RCS flow uses the authored 0.08 reduced-motion scale once');
  assert.doesNotMatch(FLOW_FLIPBOOK_FRAGMENT, /mix\(uFlowSpeed,\s*uFlowSpeed\s*\*\s*0\.12/,
    'the fragment shader must not square the CPU accessibility scale');
  plume.dispose();
  rcs.dispose();
});

test('reduced settings preserve a shorter attached main core and directional inner jet', () => {
  const sockets = [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }];
  const normal = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  const reduced = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  normal.update(1, 1, sockets, { a11y: { reducedMotion: false, reducedFlash: false } });
  reduced.update(1, 1, sockets, { a11y: { reducedMotion: true, reducedFlash: true } });

  const normalSlots = Object.fromEntries(normal.pool.slots.slice(0, normal.pool.activeCount)
    .map((slot) => [slot.layerRole, slot]));
  const reducedSlots = Object.fromEntries(reduced.pool.slots.slice(0, reduced.pool.activeCount)
    .map((slot) => [slot.layerRole, slot]));
  assert.ok(reducedSlots.vapor.length < normalSlots.vapor.length * 0.8,
    'reduced motion must shorten the diffuse tail instead of leaving a static full-length smudge');
  assert.ok(reducedSlots.sheath.width < normalSlots.sheath.width,
    'reduced motion must tighten the outer sheath');
  assert.ok(reducedSlots.core.width > normalSlots.core.width,
    'the attached white-hot core gets a minification-safe width under reduced settings');
  assert.ok(reducedSlots.inner.length > reducedSlots.core.length * 2,
    'the calmer presentation still retains a directional inner jet beyond the compact core');

  const normalCore = normal.layerBatches.find((batch) => batch.role === 'core');
  const normalInner = normal.layerBatches.find((batch) => batch.role === 'inner');
  const reducedCore = reduced.layerBatches.find((batch) => batch.role === 'core');
  const reducedInner = reduced.layerBatches.find((batch) => batch.role === 'inner');
  assert.ok(reducedCore.material.uniforms.uIntensity.value
    >= normalCore.material.uniforms.uIntensity.value * 0.94,
  'continuous core feedback stays close to normal while flash whiteness/event light remain capped');
  assert.ok(reducedInner.material.uniforms.uIntensity.value
    >= normalInner.material.uniforms.uIntensity.value * 0.84,
  'reduced settings cannot erase the directional inner jet');
  assert.ok(reducedCore.material.uniforms.uOpacity.value >= normalCore.material.uniforms.uOpacity.value);
  assert.ok(reducedInner.material.uniforms.uOpacity.value >= normalInner.material.uniforms.uOpacity.value);

  normal.dispose();
  reduced.dispose();
});

test('RCS accessibility keeps one geometric envelope and a minimum readable hot-root shape', () => {
  const normal = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  const reducedFlash = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  const reducedMotion = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  for (const system of [normal, reducedFlash, reducedMotion]) system.fire([0, 0, 0], [0, 0, 1], 1);
  // Read the held shape (0.12 s: past the press ramp, still inside the sustain). A control jet is now
  // born from a stub over ~0.09 s (slice 1b, RCS lifecycle), so the old single 0.04 s step sampled
  // the middle of the ramp instead of the shape this test is about.
  for (let i = 0; i < 3; i++) {
    normal.update(0.04, { reducedMotion: false, reducedFlash: false });
    reducedFlash.update(0.04, { reducedMotion: false, reducedFlash: true });
    reducedMotion.update(0.04, { reducedMotion: true, reducedFlash: true });
  }

  const slot = (system, role) => system.pool.slots.slice(0, system.pool.activeSlotCount)
    .find((entry) => entry.layerRole === role);
  assert.equal(reducedFlash.pool._presentation.intensityScale, KESTREL_RCS_RECIPE.accessibility.reducedFlash.intensityScale);
  assert.ok(Math.abs(slot(reducedFlash, 'core').envelope - slot(normal, 'core').envelope) < 1e-6,
    'reduced flash must not damp the impulse twice through its geometric envelope');
  assert.ok(slot(reducedMotion, 'core').width > slot(normal, 'core').width,
    'reduced-motion RCS keeps a wider root-biased core at the gameplay camera');
  assert.ok(slot(reducedMotion, 'vapor').length < slot(normal, 'vapor').length * 0.75,
    'the reduced RCS tail dissipates quickly instead of posing as a miniature main engine');
  assert.ok(slot(reducedMotion, 'core').width >= 1.0 && slot(reducedMotion, 'core').length >= 1.8,
    'RCS core geometry must stay above the minimum readable world-space shape');

  const normalCore = normal.layerBatches.find((batch) => batch.role === 'core');
  const reducedCore = reducedMotion.layerBatches.find((batch) => batch.role === 'core');
  assert.ok(reducedCore.material.uniforms.uIntensity.value
    >= normalCore.material.uniforms.uIntensity.value * 0.89,
  'reduced RCS retains its attached hot root while separately constraining event light and whiteness');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float impulseCoreWindow/,
    'the impulse family keeps its own root-biased hot zone');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /coreWindow = mix\(mainCoreWindow, impulseCoreWindow, uImpulseJet\)/,
    'impulse jets must select the impulse core window, not the main window');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /coreRole \* 0\.62 \+ innerRole \* 0\.30/);

  normal.dispose();
  reducedFlash.dispose();
  reducedMotion.dispose();
});

test('turbo changes plume length, axial structure, and shear without using opacity as identity', () => {
  const sockets = [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }];
  const cruise = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  const turbo = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, { distortionEnabled: false });
  cruise.update(1, 1, sockets, { boost: 0, a11y: {} });
  turbo.update(1, 1, sockets, { boost: 1, a11y: {} });
  const slot = (system, role) => system.pool.slots.slice(0, system.pool.activeCount)
    .find((entry) => entry.layerRole === role);
  assert.ok(slot(turbo, 'sheath').length > slot(cruise, 'sheath').length * 1.8);
  assert.ok(slot(turbo, 'vapor').length > slot(cruise, 'vapor').length * 2);
  assert.ok(slot(turbo, 'sheath').throttle > slot(cruise, 'sheath').throttle,
    'turbo contributes a bounded structural drive beyond ordinary throttle');
  const cruiseSheath = cruise.layerBatches.find((batch) => batch.role === 'sheath');
  const turboSheath = turbo.layerBatches.find((batch) => batch.role === 'sheath');
  assert.equal(turboSheath.material.uniforms.uOpacity.value, cruiseSheath.material.uniforms.uOpacity.value,
    'cruise/turbo identity cannot be an opacity swap');
  assert.ok(turboSheath.material.uniforms.uBoostBlend.value > 0.95);
  // Per-instance dynBoost (from instanceDynamics / params.w) owns multi-entity continuum;
  // uBoostBlend remains as a single-writer fallback uniform.
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /dynBoost \* 2\.4/,
    'turbo changes axial breakup frequency');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /along \* uFoldPitch/,
    'outer layers carry attached directional shear filaments running along the flow axis');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /uFoldBreak \* smoothstep\(0\.22, 0\.92, along\)/,
    'outer-layer breakup remains elongated along the flow axis');

  cruise.dispose();
  turbo.dispose();
});

test('outer plume terminates as attached unequal shear tongues rather than soft bulbs', () => {
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float tongueCenter = exp/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float tongueUpper = exp/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float tongueLower = exp/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float rootBridge = \(1\.0 - smoothstep\(0\.12, 0\.38, vAlong\)\) \* sideFall/,
    'all distal notches must remain connected by an analytic nozzle bridge');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float attachedTongues = max\(tongueMask, rootBridge\)/);
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /0\.18 \+ 0\.82 \* attachedTongues/,
    'tongue breakup keeps a nonzero floor and cannot form detached beads');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float sheathWrap = mix\(sideFall, sheathRim, mix\(0\.22, 0\.46, breakupDrive\)\)/,
    'low-throttle sheath must stay center-connected instead of resolving into two rim bulbs');
});

test('oblique core and RCS cards emerge toward the camera while retaining depth occlusion', () => {
  assert.match(FLOW_FLIPBOOK_VERTEX, /dot\(binormalW, cameraPosition - worldNozzle\) < 0\.0/,
    'billboard lift basis must face the camera in both ordinary and fallback branches');
  assert.match(FLOW_FLIPBOOK_VERTEX, /float rootEscape = smoothstep\(0\.035, 0\.2, uv\.x\)/);
  assert.match(FLOW_FLIPBOOK_VERTEX, /coreRoleV \* 0\.035 \+ uImpulseJet \* 0\.13/,
    'the compact core and RCS body receive bounded depth-safe emergence, not broad glow');

  const rcs = new RcsImpulseSystem(THREE, KESTREL_RCS_RECIPE);
  rcs.fire([-2, 0, 0], [0, 0, 1], 1);
  rcs.fire([2, 0, 0], [0, 0, -1], 1);
  rcs.update(0.04, { reducedMotion: true, reducedFlash: true });
  const core = rcs.layerBatches.find((batch) => batch.role === 'core');
  assert.equal(core.mesh.count, 2, 'both commanded RCS jets must reach the instanced draw batch');
  assert.equal(core.material.depthTest, true, 'camera emergence cannot disable hull occlusion');
  assert.equal(core.material.depthWrite, false, 'transparent jets must not create a depth shell');
  assert.equal(core.material.uniforms.uImpulseJet.value, 1);
  rcs.dispose();
});

test('layered pressure zones remain structurally separated at the game-facing pool seam', () => {
  const plume = new ContinuousPlumeSystem(null, KESTREL_MAIN_PLUME_RECIPE);
  const result = plume.update(1, 1, [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }], null);
  const byRole = Object.fromEntries(plume.pool.slots.slice(0, result.activeCount).map((slot) => [slot.layerRole, slot]));
  assert.ok(byRole.core.length < byRole.inner.length && byRole.inner.length < byRole.sheath.length);
  assert.ok(byRole.core.width < byRole.inner.width && byRole.inner.width < byRole.sheath.width);
  assert.ok(byRole.vapor.width > byRole.sheath.width,
    'dissipation must own the broadest silhouette rather than collapsing into the inner wisp');
  assert.equal(result.frameAllocations, 0);
});

test('main sheath has attached throttle-responsive breakup and backdrop-safe temperature zones', () => {
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float attachedBreakup = 0\.38 \+ 0\.62/,
    'attached turbulence keeps a non-zero silhouette floor instead of producing beads');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /mix\(0\.42, 0\.94, breakupDrive\)/,
    'sheath breakup depth must change continuously with throttle');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /float localWidth = 1\.0 \+ broadRole \* breakupDrive/,
    'the outer silhouette itself must vary instead of remaining a smooth axial wisp');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /vec3 coreTemp[\s\S]*vec3 innerTemp[\s\S]*vec3 sheathTemp[\s\S]*vec3 vaporTemp/,
    'temperature/value separation must be encoded structurally, not delegated to bloom');
  const core = KESTREL_MAIN_PLUME_RECIPE.layers.find((layer) => layer.role === 'core');
  const inner = KESTREL_MAIN_PLUME_RECIPE.layers.find((layer) => layer.role === 'inner');
  const sheath = KESTREL_MAIN_PLUME_RECIPE.layers.find((layer) => layer.role === 'sheath');
  const vapor = KESTREL_MAIN_PLUME_RECIPE.layers.find((layer) => layer.role === 'vapor');
  assert.ok(core.widthScale < inner.widthScale && inner.widthScale < sheath.widthScale);
  assert.ok(core.intensity > inner.intensity && inner.intensity > sheath.intensity && sheath.intensity > vapor.intensity);
  assert.equal(vapor.blend, 'alpha', 'cool dissipation must retain backdrop contrast without bloom');
});

test('RCS is a root-biased impulse with asymmetric downstream dissipation', () => {
  const byRole = Object.fromEntries(KESTREL_RCS_RECIPE.layers.map((layer) => [layer.role, layer]));
  assert.ok(byRole.core.lengthScale < byRole.inner.lengthScale);
  assert.ok(byRole.inner.lengthScale < byRole.sheath.lengthScale);
  assert.ok(byRole.sheath.lengthScale < byRole.vapor.lengthScale,
    'RCS must progress from a compact hot root into a longer dissipation tail');
  assert.ok(byRole.core.widthScale < byRole.inner.widthScale && byRole.inner.widthScale < byRole.sheath.widthScale);
  assert.ok(KESTREL_RCS_RECIPE.timing.attack <= 0.025 && KESTREL_RCS_RECIPE.timing.sustain <= 0.06,
    'the root impulse must be sharp rather than a soft main-engine hold');
  assert.match(FLOW_FLIPBOOK_FRAGMENT, /centerDrift \+= uImpulseJet \* downstream/,
    'downstream RCS release must bend asymmetrically instead of forming a circular puff');
});

test('normal-route acceptance rejects draw-count-only and legacy-profile false positives', () => {
  assert.match(captureSource, /energyMaterials = false/,
    'capture must exercise the persisted-profile route that previously erased the replacement plume');
  assert.match(captureSource, /measurePlumePixels\(/,
    'capture must inspect rendered pixels, not merely accept an instanced draw count');
  assert.match(captureSource, /projectedPlume\.lengthPx < 35/,
    'capture must reject a technically drawn plume that collapses below game-camera scale');
  assert.match(captureSource, /cyanPixels[^\n]*< 24/,
    'capture must reject an empty/black shader result even when the batch is live');
  assert.match(captureSource, /layerPixelEvidence/,
    'capture must inspect core, inner, sheath, and vapor separately');
  assert.match(captureSource, /trimGameplayVideo/,
    'motion evidence must trim the boot sequence and begin on the live route');
});

test('legacy NPC engine fallback cannot emit moving particle beads', () => {
  const system = Object.create(vfx);
  system._scene = {};
  system.state = { playerId: 'player', player: {}, settings: { video: { engineTrails: true } } };
  system._trailSpawnScratch = { particles: 0, streaks: 0 };
  system._productionOwnedIds = null;
  system._productionOwnedCount = 0;
  system._trailFrameIndex = 0;
  system._c0 = new THREE.Color();
  system._cFaction = new THREE.Color();
  system._ctmp = new THREE.Color();
  system._engineProfile = () => ({ coreColor: '#88aaff', streakLenMul: 1 });
  system._engineColor = () => '#88aaff';
  system._trailSocketWorldPose = () => null;
  let particleSpawns = 0;
  let streakSpawns = 0;
  system._spawnParticle = () => { particleSpawns++; };
  system._spawnTrailStreak = () => { streakSpawns++; };
  const result = system._emitEngineTrail({
    id: 'npc', type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 4, z: 0 },
    rot: 0, radius: 4, maxSpeed: 40, flags: {},
  }, 0.8, 1 / 60, system._trailSpawnScratch);
  assert.equal(particleSpawns, 0,
    'engine fallback must not spray moving particles');
  assert.equal(streakSpawns, 0,
    'overflow drive must not fall back to a camera-facing streak');
  assert.deepEqual(result, { particles: 0, streaks: 0 });
});

test('low-tier ContinuousPlumeSystem is readable core+inner GPU feedback', () => {
  const LOW = {
    reducedMotion: false,
    reducedFlash: false,
    lowQuality: true,
    qualityTier: 'low',
  };
  assert.deepEqual(KESTREL_MAIN_PLUME_RECIPE.accessibility.lowQuality.preferRoles, ['core', 'inner']);
  assert.deepEqual(KESTREL_MAIN_PLUME_RECIPE.quality.low.layers, ['core', 'inner']);

  const plume = new ContinuousPlumeSystem(THREE, KESTREL_MAIN_PLUME_RECIPE, {
    distortionEnabled: false,
    qualityTier: 'low',
  });
  const before = plume.pool._allocCount;
  const result = plume.update(1 / 60, 1, [{ x: 0, y: 0, z: 0, ax: -1, ay: 0, az: 0 }], {
    boost: 0.85,
    a11y: LOW,
  });
  assert.equal(result.frameAllocations, 0, 'low-tier update allocates nothing');
  assert.equal(plume.pool._allocCount, before, 'pool identity stable after update');
  assert.equal(result.roleCount, 2, 'exactly two active roles');
  assert.deepEqual(
    result.roles.slice(0, result.roleCount),
    ['core', 'inner'],
    'compact roles must be core+inner (not core+sheath)',
  );

  const activeRoles = plume.pool.slots
    .slice(0, plume.pool.activeCount)
    .map((s) => s.layerRole)
    .sort();
  assert.deepEqual(activeRoles, ['core', 'inner'], 'pool slots must be exactly core+inner');

  const core = plume.pool.slots.slice(0, plume.pool.activeCount).find((s) => s.layerRole === 'core');
  const inner = plume.pool.slots.slice(0, plume.pool.activeCount).find((s) => s.layerRole === 'inner');
  assert.ok(core && inner, 'core and inner slots present');
  assert.ok(inner.length >= core.length * 2,
    `inner length ${inner.length} must be ≥2× core ${core.length}`);
  assert.ok(inner.intensity >= 4,
    `inner intensity ${inner.intensity} must be ≥4 (readable stream, not dark sheath)`);
  assert.ok(inner.opacity >= 0.5,
    `inner opacity ${inner.opacity} must be ≥0.5`);

  const coreBatch = plume.layerBatches.find((b) => b.role === 'core');
  const innerBatch = plume.layerBatches.find((b) => b.role === 'inner');
  assert.ok(coreBatch && innerBatch, 'GPU batches exist');
  assert.equal(coreBatch.writeCount, 1, 'core batch writeCount');
  assert.equal(innerBatch.writeCount, 1, 'inner batch writeCount');
  assert.equal(coreBatch.mesh.count, 1, 'core mesh.count');
  assert.equal(innerBatch.mesh.count, 1, 'inner mesh.count');
  assert.equal(coreBatch.mesh.visible, true, 'core mesh visible');
  assert.equal(innerBatch.mesh.visible, true, 'inner mesh visible');

  for (const role of ['sheath', 'vapor', 'distortion']) {
    const batch = plume.layerBatches.find((b) => b.role === role);
    if (!batch) continue;
    assert.equal(batch.writeCount, 0, `${role} must be inactive at low tier`);
    assert.equal(batch.mesh.count, 0, `${role} mesh.count must be 0`);
  }

  plume.dispose();
});
