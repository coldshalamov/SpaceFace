// The Look: one authored source for the picture's vibe (src/data/lookMoods.js), one runtime
// owner (src/render/look.js). These tests protect the wiring, not the taste: every value a
// shader reads must exist, every sector must wear a real mood, and a mood change must reach
// the shared uniforms.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  DEFAULT_LOOK_MOOD,
  LOOK_BASE,
  resolveLookEmissiveGain,
  LOOK_MOODS,
  resolveLookLighting,
  resolveLookMood,
  resolveLookMoodId,
  resolveLookPost,
} from '../src/data/lookMoods.js';
import { SECTOR_VISUAL_PROFILES, resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import {
  beginLookMood,
  currentLookMoodId,
  LOOK_FIELDS,
  LOOK_POST_UNIFORMS,
  LOOK_SURFACE_UNIFORMS,
  tuneLook,
  updateLook,
} from '../src/render/look.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { SPACE_POST_PRESENTATION_GLSL } from '../src/render/post/postPresentation.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { createChaseCamera } from '../src/render/camera.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { bindNocturneScene, unbindNocturneScene } from '../src/render/nocturne/bridge.js';
import { NocturneContent } from '../src/render/nocturne/content.js';
import { NocturneRegistry } from '../src/render/nocturne/registry.js';
import { sampleNocturneDiffuseProbe } from '../src/render/nocturne/probes.js';
import { heliosArrivalFraming, HELIOS_ARRIVAL_PLANET_SCREEN_X, HELIOS_SECTOR_ID } from '../src/runtime/adventureArrival.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { world } from '../src/systems/world.js';
import { input } from '../src/systems/input.js';

const isColor = (value) => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

// Exercise the real arrival, sector selection, camera and presentation graph.
// Only GPU baking and texture I/O are absent in this headless projection check.
class ArrivalSky extends SpaceBackground {
  _bakeLayer() {}
  _bakeFlareAtlas() { return null; }
  _createComet() {}
  _createStars() {}
  _createFlares() {}
}

for (const [innerWidth, innerHeight] of [[1280, 720], [844, 390]]) {
  test(`Helios first control frame at ${innerWidth}x${innerHeight} holds the giant, Tower and traffic`, t => {
    const runtime = createAuthoritativeRuntime({ seed: 73311, systems: [input, world, flightV3] });
    const { state, bus } = runtime;
    state.mode = 'loading';
    const player = runtime.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
    state.playerId = player.id;
    const camera = createChaseCamera(state, { innerWidth, innerHeight });
    const scene = new THREE.Scene();
    const owner = { content: new NocturneContent(new NocturneRegistry()) };
    bindNocturneScene(scene, owner);
    const textures = [];
    const sky = new ArrivalSky(scene, state, { camera: camera.obj,
      textureLoader: { load(url, ready) {
        const texture = new THREE.Texture();
        textures.push(() => ready(texture));
        return texture;
      } } });
    t.after(() => {
      sky.dispose();
      unbindNocturneScene(scene, owner);
      owner.content.dispose();
      runtime.dispose();
    });
    bus.on('sector:enter', event => {
      camera.snapToPlayer();
      heliosArrivalFraming(state, event, camera);
      const sector = SECTOR_BY_ID.get(event.sectorId);
      sky.onSectorEnter(sector, resolveSectorVisualProfile(sector));
    });
    runtime.getSystem('world').enterSector(HELIOS_SECTOR_ID, { opening: true });
    camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
    assert.equal(camera.lookState().active?.kind, 'framing');
    assert.ok(sky.placeSignaturePlanet(camera.obj, HELIOS_ARRIVAL_PLANET_SCREEN_X));
    for (const ready of textures) ready();
    sky.deepSkyPlates.pump({ beforeFlight: true });
    sky.deepSkyBases.pump({ beforeFlight: true });
    assert.equal(sky.completeOpeningSky(), 'ready');
    const uniforms = sky.layerMaterial.uniforms;
    const lift = uniforms.uSkyBaseLift.value;
    assert.ok(lift.z > lift.y && lift.y > 0);
    assert.ok(uniforms.uPaintedSkyStrength.value > 0);
    const frame = { gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60, lifecycleGeneration: 1 };
    state.mode = 'flight';
    const harbour = sky._harbourUnderlay;
    const { mesh, rows, traffic, mirror, field } = harbour.details;
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    assert.ok(shader.uniforms.sfNocturneProbeCenter === owner.content.probes.uniforms.sfNocturneProbeCenter,
      'the Tower glass receives the same probe as the illustrated solids');
    const project = i => new THREE.Vector3().setFromMatrixPosition(
      new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, i * 16)).add(harbour.group.position).project(camera.obj);
    for (const time of [0, 1]) {
      if (time) for (let i = 0; i < 60; i++) camera.follow(frame);
      sky.update(frame.wallDt, time, camera.obj.position);
      scene.updateMatrixWorld(true);
      const { sprite, mat } = sky.planets[0];
      const planet = sprite.getWorldPosition(new THREE.Vector3()).project(camera.obj);
      assert.ok(planet.x < -0.32 && planet.x > -0.55 && planet.y > 0.45 && planet.y < 0.7,
        `giant at ${planet.x}, ${planet.y}`);
      const depth = -sprite.getWorldPosition(new THREE.Vector3()).applyMatrix4(camera.obj.matrixWorldInverse).z;
      const diameter = sprite.scale.x * mat.map.userData.paintedBodyDiameter * camera.obj.projectionMatrix.elements[5] / (2 * depth);
      assert.ok(diameter > 0.32 && diameter < 0.41, `body height ${diameter}`);
      assert.equal(mat.userData.sfPlanetStyle.uPBandPhase.value > 0, time > 0);
      for (const part of [rows[0], rows.at(-1), mirror, ...traffic]) {
        const p = project(part.first);
        assert.ok(Math.abs(p.x) < 0.94 && Math.abs(p.y) < 0.90, `part ${part.first} projects to ${p.x}, ${p.y}`);
      }
    }
    const row = rows[6];
    const desk = new THREE.Vector3().setFromMatrixPosition(
      new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, row.first * 16)).add(harbour.group.position);
    const brightness = () => mesh.instanceColor.getX(row.first);
    assert.ok(brightness() > 0.5);
    const offShift = rows.find(r => mesh.instanceColor.getX(r.first) === 0);
    assert.ok(offShift);
    const lit = () => sampleNocturneDiffuseProbe(desk, mesh.up, field.center, field.radii, field.profile, new THREE.Color()).r;
    owner.content.update(state, 0, null, { camera: camera.obj });
    assert.ok(owner.content.probes.count > 0);
    assert.ok(Math.abs(owner.content.probes.uniforms.sfNocturneProbeCenter.value[0] - field.center.x) < 0.01);
    assert.ok(lit() > 1);
    // Pass alongside the glass, clear of even the widest fins and the Hawser's
    // full collision radius. Use the actual projected row at the flight plane.
    const lastDesk = new THREE.Vector3().setFromMatrixPosition(
      new THREE.Matrix4().fromArray(mesh.instanceMatrix.array, (row.first + row.desks - 1) * 16));
    const axis = (desk.x + harbour.group.position.x + lastDesk.x) * 0.5;
    const visitor = runtime.spawn(makeShipEntitySpec('ship_hawser', { pos: {
      x: axis - 42 + state.world.frameOrigin.x, z: desk.z + state.world.frameOrigin.z,
    } }));
    assert.ok(42 > 17.75 + visitor.radius, 'the ship clears the spire');
    assert.ok(Math.abs(row.z + harbour.group.position.z - desk.z) < 1e-4, 'ledger follows the pitched glass');
    sky.update(0.1, 1.2, camera.obj.position);
    assert.equal(brightness(), 0, 'a passing ship darkens the nearest occupied desks');
    assert.ok(mesh.instanceColor.getX(rows[12].first) > 0, 'other floors keep working');
    sky.update(0.1, 10, camera.obj.position);
    assert.equal(lit(), 0, 'the soft band has passed');
    assert.ok(mesh.instanceColor.getX(offShift.first) > 0, 'a new shift occupies the dark floor');
    sky.update(0.1, 91, camera.obj.position);
    assert.ok(lit() > 1, 'the mirror returns once per 90 seconds');
    const planet = sky.planets[0];
    const arrival = planet.spec.arrival;
    const controls = runtime.getSystem('input');
    const boost = innerWidth === 1280;
    if (boost) {
      for (const code of ['KeyW', 'ShiftLeft']) controls.ingestLaneDomEvent(flightKeyDownDescriptor(state, { code }));
    } else {
      camera.applyZoomCommand({ delta: 250 - state.camera.zoom });
    }
    for (let i = 1; i <= 180; i++) {
      if (boost) {
        controls.update(frame.gameDt, state);
        runtime.getSystem('flight').update(frame.gameDt, state);
      }
      camera.follow(frame);
      sky.update(frame.wallDt, 91 + i / 60, camera.obj.position);
    }
    assert.equal(camera.lookState().active, null);
    if (boost) {
      assert.ok(player.flags.boosting && state.camera.displayedZoom > state.camera.zoom + 5, 'boost still widens chase');
    } else {
      assert.equal(state.camera.zoom, 250);
      assert.ok(state.camera.displayedZoom >= 249, 'manual zoom stays wide');
    }
    assert.ok(sky.planets[0] === planet && !planet.spec.arrival, 'the giant completes its dolly while zoomed out');
    assert.equal(planet.spec.bx, arrival.bx - arrival.dx);
    assert.equal(planet.spec.bz, arrival.bz - arrival.dz);
    assert.equal(planet.sprite.scale.x, arrival.chase / planet.mat.map.userData.paintedPlanetDiameter);
    runtime.getSystem('world').enterSector('sector_ceres_belt');
    assert.equal(owner.content.sectorProbe, null);
  });
}

test('every mood resolves a complete, finite look', () => {
  for (const id of Object.keys(LOOK_MOODS)) {
    const mood = resolveLookMood(id);
    assert.equal(mood.id, id);
    for (const key of LOOK_FIELDS.surfaceScalars) assert.ok(Number.isFinite(mood.surface[key]), `${id} surface.${key}`);
    for (const key of LOOK_FIELDS.surfaceColors) assert.ok(isColor(mood.surface[key]), `${id} surface.${key}`);
    for (const key of LOOK_FIELDS.postScalars) assert.ok(Number.isFinite(mood.post[key]), `${id} post.${key}`);
    for (const key of LOOK_FIELDS.postColors) assert.ok(isColor(mood.post[key]), `${id} post.${key}`);
    for (const key of ['grade', 'vignette']) {
      assert.ok(mood.post[key] >= 0 && mood.post[key] <= 1, `${id} post.${key} is a 0..1 amount`);
    }
    for (const key of ['keyHex', 'rimHex', 'fillHex', 'ambientHex']) {
      assert.ok(Number.isInteger(mood.rig[key]) && mood.rig[key] >= 0 && mood.rig[key] <= 0xffffff, `${id} rig.${key}`);
    }
    assert.equal(Object.isFrozen(mood), true);
  }
  assert.equal(resolveLookMood('no-such-mood').id, DEFAULT_LOOK_MOOD, 'an unknown mood falls back');
});

test('a mood only restates base keys, so a typo cannot silently do nothing', () => {
  for (const [id, mood] of Object.entries(LOOK_MOODS)) {
    for (const block of ['surface', 'post', 'rig']) {
      for (const key of Object.keys(mood[block] || {})) {
        assert.ok(key in LOOK_BASE[block], `${id}.${block}.${key} is not a Look value`);
      }
    }
  }
});

test('paint never emits: the pigment ceiling sits under the bloom knee in every mood', () => {
  // post/postPresentation.js: threshold 1.0, knee 0.10 (owner 2026-10-27 bloom discipline) -> spill starts at
  // 0.90 scene-linear luminance. The 0.75 bound below is kept as a conservative floor, so paint
  // stays clear of the knee even if a later pass widens it again.
  for (const id of Object.keys(LOOK_MOODS)) {
    assert.ok(resolveLookMood(id).surface.paintCeiling <= 0.75, `${id} paint ceiling`);
    // A coat-tint channel above 1 could push glints past the bloom threshold: paint never emits.
    assert.ok(Math.max(...resolveLookMood(id).surface.coatTint) <= 1.0, `${id} coat tint`);
  }
  assert.ok(resolveLookEmissiveGain('signal', 'glow_cyan') > 2 && resolveLookEmissiveGain('drive', 'glow_drive') > 1,
    'lamps are lifted above paint');
  assert.ok(resolveLookEmissiveGain('signal', 'glow_warm.deck') < resolveLookEmissiveGain('signal', 'glow_red'),
    'window rows are lifted less than point lamps');
  assert.equal(resolveLookEmissiveGain('hull', 'paint'), 1, 'paint is never lifted');
});

test('every sector visual profile wears a real mood, its rig colours and its post amounts', () => {
  for (const profile of Object.values(SECTOR_VISUAL_PROFILES)) {
    const moodId = resolveLookMoodId(profile);
    assert.ok(Object.prototype.hasOwnProperty.call(LOOK_MOODS, moodId), `${profile.id} -> ${moodId}`);
    const mood = resolveLookMood(moodId);
    const lighting = resolveLookLighting(profile);
    assert.equal(lighting.key, profile.lighting.key, `${profile.id} keeps its authored key intensity`);
    assert.equal(lighting.rimColor, Number.isFinite(profile.lighting.rimColor) ? profile.lighting.rimColor : mood.rig.rimHex);
    assert.equal(lighting.keyColor, Number.isFinite(profile.lighting.keyColor) ? profile.lighting.keyColor : mood.rig.keyHex,
      `${profile.id} explicit key tint wins over the mood`);
    assert.equal(resolveLookLighting(profile), lighting, 'one rig object per profile (the renderer guards by identity)');
    const post = resolveLookPost(profile);
    assert.equal(post.exposure, profile.post.exposure);
    assert.equal(post.grade, mood.post.grade);
    assert.equal(post.vignette, mood.post.vignette);
    assert.equal(resolveLookPost(profile), post);
  }
  assert.equal(resolveLookPost(null), null);
});

test('the surface shader declares exactly the Look uniforms the runtime provides', () => {
  const material = new THREE.MeshStandardMaterial();
  installIllustratedSurface(material);
  const shader = {
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    uniforms: {},
  };
  material.onBeforeCompile(shader, {});
  const declared = new Set([...shader.fragmentShader.matchAll(/uniform\s+\w+\s+(sf(?:Look|HeatCore)\w+)\s*;/g)].map((m) => m[1]));
  assert.deepEqual([...declared].sort(), Object.keys(LOOK_SURFACE_UNIFORMS).sort());
  for (const name of declared) {
    assert.equal(shader.uniforms[name], LOOK_SURFACE_UNIFORMS[name], `${name} is the shared object, not a copy`);
  }
});

test('the post block declares exactly the Look uniforms the runtime provides', () => {
  const declared = new Set([...SPACE_POST_PRESENTATION_GLSL.matchAll(/uniform\s+\w+\s+(uLook\w+)\s*;/g)].map((m) => m[1]));
  assert.deepEqual([...declared].sort(), Object.keys(LOOK_POST_UNIFORMS).sort());
});

test('a mood change reaches the shared uniforms: snap, lerp, and bench patch', () => {
  beginLookMood('arcade', 0);
  assert.equal(currentLookMoodId(), 'arcade');
  const arcade = resolveLookMood('arcade');
  const noir = resolveLookMood('neon_noir');
  assert.equal(LOOK_SURFACE_UNIFORMS.sfLookContour.value, arcade.surface.contour);
  assert.deepEqual(LOOK_POST_UNIFORMS.uLookShadowTint.value.toArray(), arcade.post.shadowTint);

  beginLookMood('neon_noir', 2);
  assert.equal(LOOK_SURFACE_UNIFORMS.sfLookContour.value, arcade.surface.contour, 'a lerp starts from the current look');
  assert.equal(updateLook(1), true);
  const mid = LOOK_SURFACE_UNIFORMS.sfLookContour.value;
  assert.ok(mid > Math.min(arcade.surface.contour, noir.surface.contour)
    && mid < Math.max(arcade.surface.contour, noir.surface.contour), 'midway is between the two moods');
  updateLook(5);
  assert.equal(LOOK_SURFACE_UNIFORMS.sfLookContour.value, noir.surface.contour);
  assert.deepEqual(LOOK_SURFACE_UNIFORMS.sfLookRim.value.toArray(), noir.surface.rim);
  assert.equal(updateLook(1), false, 'an idle look costs nothing');

  tuneLook({ surface: { coat: 0.25, rim: [0, 1, 0] }, post: { ink: 0 } });
  assert.equal(LOOK_SURFACE_UNIFORMS.sfLookCoat.value, 0.25);
  assert.deepEqual(LOOK_SURFACE_UNIFORMS.sfLookRim.value.toArray(), [0, 1, 0]);
  assert.equal(LOOK_POST_UNIFORMS.uLookInk.value, 0);
  beginLookMood('neon_noir', 0);
  assert.equal(LOOK_SURFACE_UNIFORMS.sfLookCoat.value, noir.surface.coat, 'a snap clears a bench patch');
  beginLookMood('arcade', 0);
});
