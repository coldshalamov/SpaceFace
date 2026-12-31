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
  resolveLookSkyAngle,
  tuneLook,
  updateLook,
} from '../src/render/look.js';
import { installIllustratedSurface } from '../src/render/illustratedSurface.js';
import { SPACE_POST_PRESENTATION_GLSL } from '../src/render/post/postPresentation.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { createChaseCamera } from '../src/render/camera.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { heliosArrivalFraming, HELIOS_SECTOR_ID } from '../src/runtime/adventureArrival.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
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
  test(`Helios first control frame at ${innerWidth}x${innerHeight} holds the station, the freight line and its light`, t => {
    const runtime = createAuthoritativeRuntime({ seed: 73311, systems: [input, world, flightV3] });
    const { state, bus } = runtime;
    state.mode = 'loading';
    const player = runtime.spawn(makeShipEntitySpec('ship_hawser', { isPlayer: true, player: state.player }));
    state.playerId = player.id;
    const camera = createChaseCamera(state, { innerWidth, innerHeight });
    const scene = new THREE.Scene();
    const textures = [], urls = [];
    const sky = new ArrivalSky(scene, state, { camera: camera.obj,
      textureLoader: { load(url, ready) {
        const texture = new THREE.Texture();
        urls.push(url); textures.push(() => ready(texture));
        return texture;
      } } });
    t.after(() => { sky.dispose(); runtime.dispose(); });
    bus.on('sector:enter', event => {
      camera.snapToPlayer();
      heliosArrivalFraming(state, event, camera);
      const sector = SECTOR_BY_ID.get(event.sectorId);
      sky.onSectorEnter(sector, resolveSectorVisualProfile(sector));
    });
    runtime.getSystem('world').enterSector(HELIOS_SECTOR_ID, { opening: true });
    camera.follow({ gameDt: 0, steerDt: 0, wallDt: 0 });
    assert.equal(camera.lookState().active?.kind, 'framing');
    assert.deepEqual(urls.filter(url => url.includes('sky')), ['/assets/background/deep-sky/sky-helios-sundered-orbit.png'],
      'one painting is the whole sky');
    for (const ready of textures) ready();
    sky.deepSkyBases.pump({ beforeFlight: true });
    assert.equal(sky.completeOpeningSky(), 'ready');
    assert.equal(sky.layerMaterial.uniforms.uSkyBaseStrength.value, 1);
    state.mode = 'flight';
    const frame = { gameDt: 1 / 60, wallDt: 1 / 60, steerDt: 1 / 60, lifecycleGeneration: 1 };
    const yard = sky._underlay.harbour;
    assert.equal(yard.group.parent, scene);
    assert.equal(yard.group.visible, true);
    const inFrame = ({ first, end }, mesh) => {
      const p = new THREE.Vector3(), m = new THREE.Matrix4();
      for (let i = first; i < end; i++) {
        mesh.getMatrixAt(i, m);
        p.setFromMatrixPosition(m).add(yard.group.position).project(camera.obj);
        if (Math.abs(p.x) < 0.95 && Math.abs(p.y) < 0.95) return true;
      }
      return false;
    };
    const check = (time, label) => {
      sky.update(frame.wallDt, time, camera.obj.position);
      scene.updateMatrixWorld(true);
      const { ring, trains, cranes, barges } = yard.bodies;
      assert.ok(inFrame(ring, yard.live), `${label}: the counting wheel`);
      const others = [...trains, ...barges, ...cranes.map(c => c.frame)].filter(body => inFrame(body, yard.live));
      assert.ok(others.length >= 2, `${label}: ${others.length} other moving bodies in view`);
    };
    check(0, 'first frame');
    const station = new THREE.Vector3(1280 - state.world.frameOrigin.x, 0, -420 - state.world.frameOrigin.z).project(camera.obj);
    assert.ok(Math.abs(station.x) < 0.8 && Math.abs(station.y) < 0.8, 'the arrival look holds the station');
    // The painted star is upper right, so the key light comes from there too.
    const angle = resolveLookSkyAngle(resolveSectorVisualProfile(SECTOR_BY_ID.get(HELIOS_SECTOR_ID)));
    assert.ok(Math.cos(angle) > 0.4 && Math.sin(angle) > 0.4, `key from ${angle}`);
    // Loose freight stands beside the seat: real bodies, one Rope's reach away, on a new game only.
    const freight = state.entityList.filter(e => e.data?.jettisonedCargo && /^Loose /.test(e.data.name));
    assert.equal(freight.length, 3);
    for (const pod of freight) {
      const gap = Math.hypot(pod.pos.x - player.pos.x, pod.pos.z - player.pos.z);
      assert.ok(gap > 40 && gap < 90, `${pod.data.name} is ${gap} away`);
      // Clear of the straight first burn: ahead of the nose it must sit off the track by
      // more than hull + pod radii (provisions moved to 1346,-494 in e013d9dc4cd, 54 to port).
      const fwdX = Math.cos(player.rot), fwdZ = Math.sin(player.rot);
      const relX = pod.pos.x - player.pos.x, relZ = pod.pos.z - player.pos.z;
      const ahead = relX * fwdX + relZ * fwdZ;
      const lateral = Math.abs(relX * fwdZ - relZ * fwdX);
      assert.ok(ahead < 0 || lateral > player.radius + (pod.radius || 0), `${pod.data.name} blocks the first burn`);
      assert.ok(pod.collides !== false && pod.mass > 0 && pod.data.packagedPropFile);
    }
    for (let i = 1; i <= 300; i++) {
      camera.follow(frame);
      sky.update(frame.wallDt, i / 60, camera.obj.position);
    }
    assert.equal(camera.lookState().active, null, 'the look settles on the pilot');
    runtime.getSystem('world').enterSector('sector_ceres_belt');
    assert.equal(yard.group.parent, null, 'the freight line leaves with Helios');
    assert.equal(sky._underlay.harbour, null, 'Ceres has its own mine underlay');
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

test('night rock fill leaves room for a lamp without losing the collision silhouette', () => {
  // Neutral, dark stone below the pigment floor, in the absence of direct light.
  function shadow(id) {
    const { rockFill, rockFloor, shadowTint: [r, g, b] } = resolveLookMood(id).surface;
    return rockFloor * rockFill * (.2126*r + .7152*g + .0722*b);
  }
  const daylight = shadow('arcade');
  for (const id of ['sodium_yard', 'neon_noir', 'void_signal']) {
    assert.ok(shadow(id) < daylight, id);
    assert.ok(shadow(id) > shadow('foundry'), id);
  }
  assert.ok(shadow('void_signal') < shadow('sodium_yard'));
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
