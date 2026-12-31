// The light swarm on the page: rows from the render table's light group, no object per enemy.
//
// One InstancedMesh per hull, plus a few that every hull shares: floor warnings (one instance a mark), glow
// (engines, muzzles, fires, shields), short engine trails and shots. Bodies are drawn between the two published ticks the ships are
// posed from (snapshotFence's pair and alpha), paired by slot and generation. What must outlast a tick (hit
// flash, bank, engine glow) lives in typed arrays indexed by slot.
//
// Hulls (lightHulls.js) are centred, nose +X, +Y up, in units of the body's radius.

import * as THREE from 'three';
import { RENDER_LIGHT_STRIDE, RENDER_LIGHT_SHOT_STRIDE, RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY } from '../core/renderTable.js';
import { broodHullGeometry, broodDartGeometry, broodShadowStretch, broodLook, broodFlushWeight, broodPlatePose, BROOD_FLUSH_RGB } from './broodShapes.js';
import { createRowPublisher } from './dynamicBufferRanges.js';
import { LIGHT_SKIN_NAMES, LIGHT_SKIN, LIGHT_SKIN_BY_ENEMY } from '../data/lightSkins.js';
import { swarmCharacterFor } from '../data/swarmCharacter.js';
import { FLIGHT_PLATE_LIGHT } from './flightPlateLight.js';
import { createLightHulls, createLightHullMaterial } from './lightHulls.js';
import { BOLT_HUE_WARM, BOLT_HUE_COOL } from './weapons/boltHue.js';
import { shapeBuilder, buildJawGeometry, buildLaneGeometry, buildBladeGeometry, buildLobGeometry } from './floorWarningShapes.js';
import { drawnRowXZ, LIGHT_SNAP_DISTANCE, lightCopySeq, lightSwarmMood, previousLightTick } from './lightCrowd.js';
import { FOUNDRY_FLOOR_TOP_Y } from '../data/swarmArenaLayout.js';

/** Any one hull can be every row the table publishes: an enemy that can hurt must be seen. */
export const LIGHT_SKIN_CAPACITY = RENDER_LIGHT_CAPACITY;
export { LIGHT_SNAP_DISTANCE };
export const LIGHT_FLASH_SECONDS = 0.12;
const BODY_Y = 0.6;                      // the brood's flying height
const MARK_Y = 0.25;
const FILL_Y = 0.2;
// layout.blood: state = class + 8 * phase + 64 * pattern + flags
const CLASS_ENEMY = 1, CLASS_PIECE = 2, CLASS_MINE = 3;
const PHASE_WINDUP = 1, PHASE_STRIKE = 2, PHASE_LATCHED = 4;
const P_RAM = 1, P_GUN = 2, P_SPIT = 3, P_LATCH = 4, P_SNIPE = 5, P_MINES = 6, P_DETONATE = 7;
const STATE_TUMBLING = 1024, STATE_LINKED = 2048, STATE_COLD = 4096, STATE_JOINED = 8192;
// The last third of a sniper's warning holds still (attack.blood): that is the dodge, and it looks different.
export const SNIPE_LOCK = 2 / 3;
const STYLE_LOB = 2, STYLE_POOL = 3;
const P_BEAM = 8, P_SALVAGE = 9, PHASE_BURIED = 5;

// The game's warning colours (brood lanes and jaws, doctrine tells), linear.
const linear = (hex, gain = 1) => new THREE.Color(hex).multiplyScalar(gain).toArray();
export const LIGHT_MARK_RGB = Object.freeze({
  ram: linear(0xff7a2e), ramFrame: linear(0xff7a2e, 0.32),
  snipe: linear(0xffb35c, 0.55), snipeLocked: linear(0xff3b1f, 1.1),
  spit: linear(0x6cff9a), spitFill: linear(0x6cff9a, 0.22),
  blast: linear(0xff3b1f, 0.9), blastFill: linear(0xff3b1f, 0.12), blastLate: linear(0xffd23c, 0.2),
  latch: linear(0x39d0ff), weld: linear(0x6ae2ff), mineRun: linear(0xffd23c),
  aura: linear(0x7a7cff, 0.55),
});
const PLUME_RGB = linear(0xff8a3c, 1.3);
const MUZZLE_RGB = linear(BOLT_HUE_WARM.sheath, 1.5);
const FIRE_RGB = linear(0xff6a1c, 0.95);
const LINK_RGB = linear(0x2f8cff, 0.3);
// A wake is the last tenth of a second of travel: short and dim, so a crowd reads as motion and not as ropes.
const TRAIL_RGB = linear(0xff8a3c, 0.8);
export const LIGHT_TRAIL_SECONDS = 0.1;
export const LIGHT_TRAIL_MIN_SPEED = 60;
const TRAIL_MAX_RADII = 5;
const SEEN_RADII = 8; // room for the longest wake, the plume and the shadow of a body just outside the picture
const HULL_SEEN_SLACK = 0.05; // wu, over a hull's own ball: what float32 instance matrices can round away
const WHITE = [1, 1, 1];
// A Swarm run draws each enemy at its sheet scale (partsLibrary's swarmScaledDrawEntity). Light hulls follow, so a
// body grabbed into a full one keeps its size. Draw only: what is hit stays the row's radius.
const SWARM_DRAW_SCALE = LIGHT_SKIN_NAMES.map(() => 1);
for (const [enemy, skin] of Object.entries(LIGHT_SKIN_BY_ENEMY)) SWARM_DRAW_SCALE[skin] = swarmCharacterFor(enemy)?.scale || 1;

// What floorMarks lays contact shadows under: the Brood's drawn body batches, each with its stretch of the one
// dart, so one footprint serves them all.
const castersByScene = new WeakMap();
export const broodCastersForScene = (scene) => castersByScene.get(scene);

// ---- geometry the hulls share ------------------------------------------------------------------------------

/** A unit disc, solid in the middle and clear at the rim. It fades by alpha: fog would turn a black rim grey. */
function glowGeometry() {
  const { tri, build } = shapeBuilder(true);
  const rim = (i) => [Math.cos(i * Math.PI / 6), 0, Math.sin(i * Math.PI / 6), 1, 1, 1, 0];
  for (let i = 0; i < 12; i++) tri([0, 0, 0, 1, 1, 1, 1], rim(i), rim(i + 1));
  return build();
}

/** A wake: a thin wedge along +X, bright at the nose end (+0.5), gone at the tail (-0.5). */
function trailGeometry() {
  const { tri, build } = shapeBuilder(true);
  const head = [0.5, 0, 0, 1, 1, 1, 0.9], tail = [-0.5, 0, 0, 1, 1, 1, 0];
  tri(head, [0.35, 0, 0.5, 1, 1, 1, 0.5], tail);
  tri(head, tail, [0.35, 0, -0.5, 1, 1, 1, 0.5]);
  return build();
}

/** A thin bright rim on the unit circle with a soft inner lip: detonators, mines, the sniper's aim point. */
function ringGeometry() {
  const { tri, quad, build } = shapeBuilder(true);
  const at = (r, i, gain, alpha) => [r * Math.cos(i * Math.PI / 16), 0, r * Math.sin(i * Math.PI / 16), gain, gain, gain, alpha];
  for (let i = 0; i < 32; i++) {
    quad(at(0.86, i, 0.3, 0), at(0.965, i, 0.6, 0.4), at(0.965, i + 1, 0.6, 0.4), at(0.86, i + 1, 0.3, 0));
    quad(at(0.965, i, 1, 1), at(1, i, 1, 1), at(1, i + 1, 1, 1), at(0.965, i + 1, 1, 1));
    // Eight ticks outside the rim, so a ring still reads where many overlap.
    if (i % 4 === 0) tri(at(1, i - 0.25, 1, 1), at(1.05, i, 1, 1), at(1, i + 0.25, 1, 1));
  }
  return build();
}

/** The filling part of a warning: a flat unit disc, denser toward its edge. */
function discGeometry() {
  const { tri, build } = shapeBuilder(true);
  const rim = (i) => [Math.cos(i * Math.PI / 12), 0, Math.sin(i * Math.PI / 12), 1, 1, 1, 0.55];
  for (let i = 0; i < 24; i++) tri([0, 0, 0, 1, 1, 1, 0.18], rim(i), rim(i + 1));
  return build();
}

/** The bolt as it reads from above: a hot core in a coloured sheath, the tail dying behind. */
function boltGeometry(hue) {
  const { tri, build } = shapeBuilder(true);
  const colour = (hex, gain) => new THREE.Color(hex).multiplyScalar(gain).toArray();
  const layer = (nose, wide, tail, rgb, alpha, tailRgb, y) => {
    const head = [nose, y, 0, ...rgb, alpha];
    const left = [0.18, y, wide, ...rgb, alpha * 0.75], right = [0.18, y, -wide, ...rgb, alpha * 0.75];
    const end = [-tail, y, 0, ...tailRgb, 0];
    tri(head, left, right);
    tri(left, end, right);
  };
  layer(0.5, 0.5, 0.5, colour(hue.sheath, 1.4), 0.7, colour(hue.tail, 1), 0);
  layer(0.42, 0.2, 0.3, colour(hue.core, 2.6), 1, colour(hue.sheath, 1.2), 0.02);
  return build();
}

function fallbackGeometry() {
  const { tri, build } = shapeBuilder(false);
  const nose = [1, 0, 0, 1], left = [-0.8, 0, 0.7, 0.6], right = [-0.8, 0, -0.7, 0.6], top = [-0.3, 0.4, 0, 1];
  tri(nose, top, left); tri(nose, right, top); tri(left, top, right);
  return build();
}

// ---- hull life, in the shader --------------------------------------------------------------------------------

// Per instance: aLife = engine 0..1, hit flash 0..1, burn 0..1, frost 0..1.
// aShield = own shield 0..1, linker shield 0/1, a phase so fires do not flicker in step.
const LIFE_VERTEX = `attribute vec4 aLife;
attribute vec3 aShield;
varying vec4 vLife;
varying vec3 vShield;`;
const LIFE_FRAGMENT = `uniform float uLightTime;
varying vec4 vLife;
varying vec3 vShield;`;

/** Adds the life terms to lightHulls' material. The stern lamps follow the engine; the rest is paint and light. */
export function dressLightHullMaterial(material, time, plates = false) {
  const hull = material.onBeforeCompile;
  // The ships' material has its own varyings to hang these on; the plain one the Brood wear does not.
  material.onBeforeCompile = (shader, renderer) => {
    hull.call(material, shader, renderer);
    shader.uniforms.uLightTime = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <color_pars_vertex>', `#include <color_pars_vertex>\n${LIFE_VERTEX}`)
      // Only the lamps astern are engines: the hostile seams must not pulse with the throttle.
      .replace('vSurface = aSurface;', `vSurface = aSurface;
vLife = aLife;
vShield = aShield;
vGlow *= mix(1.0, 0.2 + 2.6 * aLife.x, 1.0 - smoothstep(-0.6, -0.35, position.x));`);
    if (!shader.vertexShader.includes('vLife = aLife;')) {
      shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
vLife = aLife;
vShield = aShield;`);
    }
    // A single signed weight per visible body uses the ordinary dirty-row
    // publisher. No per-skin 4096-row morph texture upload on every pulse.
    if (plates) shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float platePose;
attribute vec4 plateOpen, plateFold, plateNormals;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
vec2 flex = max(vec2(platePose, -platePose), 0.0);
vec3 plateOpenNormal = vec3(plateNormals.xy, plateOpen.w);
vec3 plateFoldNormal = vec3(plateNormals.zw, plateFold.w);
objectNormal += flex.x * plateOpenNormal + flex.y * plateFoldNormal;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
transformed += flex.x * plateOpen.xyz + flex.y * plateFold.xyz;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', `#include <color_pars_fragment>\n${LIFE_FRAGMENT}\n${FLIGHT_PLATE_LIGHT}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float lightTell = step(1.5, vShield.z); // a wind-up's glow is neither frozen nor charred out
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45, 0.72, 0.9), vLife.w * 0.65 * (1.0 - lightTell));
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03, 0.2, 0.75), max(vShield.x * 0.45, vShield.y * 0.75));
diffuseColor.rgb *= 1.0 - 0.5 * vLife.z * (1.0 - lightTell);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
float lightRim = 1.0 - abs(dot(normal, normalize(vViewPosition)));
lightRim *= lightRim;
float lightWreck = 1.0 - step(0.0, vShield.z);
float lightFlicker = 0.7 + 0.3 * sin(uLightTime * 23.0 + (vShield.z + 2.0 * lightWreck) * 40.0);
totalEmissiveRadiance += vLife.z * lightFlicker * vec3(1.9, 0.55, 0.06) * (0.2 + 1.6 * lightRim);
totalEmissiveRadiance += vLife.w * vec3(0.05, 0.16, 0.3) * (0.4 + lightRim);
totalEmissiveRadiance += (vShield.x * 0.6 + vShield.y) * vec3(0.04, 0.3, 1.1) * (0.25 + 2.2 * lightRim);
totalEmissiveRadiance += vLife.y * vec3(1.0, 0.86, 0.72) * (0.3 + 1.2 * lightRim);`)
      // Work on the reflected component only. Preserve the attack cue,
      // engine, shield and hit terms, including their reduced-motion timing.
      .replace('#include <opaque_fragment>', `
vec3 plateLight = totalDiffuse + totalSpecular;
float platePeak = max(plateLight.r, max(plateLight.g, plateLight.b));
outgoingLight += (1.0 - lightTell - lightWreck) * sfPlateBounce(plateLight, diffuseColor.rgb, platePeak, lightRim);
#include <opaque_fragment>`);
  };
  const key = material.customProgramCacheKey?.() ?? '';
  material.customProgramCacheKey = () => `${key}|sf-light-life-4${plates ? '|plates-2' : ''}`;
  return material;
}

// ---- instanced batches ---------------------------------------------------------------------------------------

function makeBatch(scene, name, geometry, material, capacity, { colored = true, order = 0 } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, capacity);
  mesh.name = name;
  mesh.frustumCulled = false; // instances move every frame; a stale bounding sphere would hide them
  mesh.renderOrder = order;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  if (colored) {
    // Present from the start so the program is compiled with instance colour.
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(1), 3);
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  }
  mesh.count = 0;
  mesh.visible = false;
  scene.add(mesh);
  return { mesh, count: 0, capacity, matrices: mesh.instanceMatrix.array, colors: mesh.instanceColor?.array ?? null,
    poses: createRowPublisher(mesh.instanceMatrix), tints: colored ? createRowPublisher(mesh.instanceColor) : null, extra: [] };
}

// One instance's cells, gathered here and compared with what the batch holds: only a changed row is sent again,
// and it stays queued until the driver takes it.
const cells = new Float32Array(16);
// Scratch for drawnRowXZ: one reused holder, never an object per row.
const drawnXY = { x: 0, z: 0 };
function put(publisher, array, i, size) {
  const at = i * size;
  for (let k = 0; k < size; k++) {
    if (array[at + k] === cells[k]) continue;
    for (; k < size; k++) array[at + k] = cells[k];
    publisher.mark(i);
  }
}
function putColor(batch, i, r, g, b) {
  cells[0] = r; cells[1] = g; cells[2] = b;
  put(batch.tints, batch.colors, i, 3);
}

/** Write one instance flat on the floor: position, unit facing (ux,uz), length along it, width across it. */
function flat(batch, x, y, z, ux, uz, length, width, rgb, stats) {
  if (batch.count >= batch.capacity) { stats.droppedMarks++; return; }
  cells[0] = ux * length; cells[1] = 0; cells[2] = uz * length; cells[3] = 0;
  cells[4] = 0; cells[5] = 1; cells[6] = 0; cells[7] = 0;
  cells[8] = -uz * width; cells[9] = 0; cells[10] = ux * width; cells[11] = 0;
  cells[12] = x; cells[13] = y; cells[14] = z; cells[15] = 1;
  put(batch.poses, batch.matrices, batch.count, 16);
  putColor(batch, batch.count, rgb[0], rgb[1], rgb[2]);
  batch.count++;
}

/** A strip from one point to another. */
function strip(batch, x, z, tx, tz, y, width, rgb, stats) {
  const dx = tx - x, dz = tz - z;
  const length = Math.sqrt(dx * dx + dz * dz);
  if (!(length > 1e-3)) return;
  const ux = dx / length, uz = dz / length;
  flat(batch, x + ux * length * 0.5, y, z + uz * length * 0.5, ux, uz, length, width, rgb, stats);
}

function upload(batch) {
  const { mesh, count } = batch;
  mesh.count = count;
  mesh.visible = count > 0;
  batch.poses.flush();
  batch.tints?.flush();
  for (let i = 0; i < batch.extra.length; i++) batch.extra[i].flush();
}

/**
 * `hullBytes` is the hull file; without it every body is a plain dart until setHulls. `prepare(mesh)` is
 * called for each mesh as it is built (a renderer rebuilt in flight has no loading screen to warm behind).
 */
export function createLightSwarm(scene, { hullBytes = null, prepare } = {}) {
  const time = { value: 0 };
  const own = new Set(); // geometries and materials this instance disposes
  const keep = (thing) => { own.add(thing); return thing; };
  const batchOf = (name, geometry, material, capacity, options) => makeBatch(scene, name, geometry, material, capacity, options);

  const dart = keep(fallbackGeometry());
  const dartMaterial = keep(new THREE.MeshStandardMaterial({ color: 0xc2603c, roughness: 0.62, metalness: 0.18, vertexColors: true, side: THREE.DoubleSide }));
  const broodMaterial = keep(dressLightHullMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62, metalness: 0.18,
    vertexColors: true, emissive: new THREE.Color(0.22, 0.05, 0.02), emissiveIntensity: 0.25, side: THREE.DoubleSide }), time, true));
  // Every mark, plume, wake and bolt is a flat sheet on the floor, wound upward. An eye ray goes up or down, never both,
  // so no pixel sees one sheet from above and another from below: one pass draws what two would, wherever Chase dives.
  // Drawn over, never added: in a crowd a hundred plumes and fires overlap, and added light burns to white.
  const sheetMaterial = keep(new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true }));
  const lobMaterial = keep(new THREE.MeshStandardMaterial({ color: 0x8affb0, emissive: new THREE.Color(0.15, 0.5, 0.2), emissiveIntensity: 0.9, vertexColors: true, roughness: 0.35 }));

  const mark = (name, geometry, capacity) => batchOf(`sf-light-mark-${name}`, keep(geometry), sheetMaterial, capacity, { order: 1 });
  // Fills first, so rims and lines are drawn over them.
  // Capacities are the worst case a full picture can ask for, so no warning is ever left out. B bodies, Q shots.
  const B = RENDER_LIGHT_CAPACITY, Q = RENDER_LIGHT_SHOT_CAPACITY;
  const marks = {
    disc: mark('disc', discGeometry(), 3 * B + Q),     // three dropping mines; a pool or a landing mark
    lane: mark('lane', buildLaneGeometry(), 2 * B),    // a ram's frame and fill; a beam's two edges
    jaws: mark('jaws', buildJawGeometry(), 2 * B + Q), // an aura and a clamp; a landing mark
    ring: mark('ring', ringGeometry(), B + Q),         // an aim or a blast; a pool
    blade: mark('blade', buildBladeGeometry(), 2 * B), // a link and an aim line
  };
  // A plume, a fire, a shield link and a muzzle.
  const glow = batchOf('sf-light-glow', keep(glowGeometry()), sheetMaterial, 4 * B, { order: 4 });
  const trails = batchOf('sf-light-trails', keep(trailGeometry()), sheetMaterial, RENDER_LIGHT_CAPACITY, { order: 4 });
  const bolts = [BOLT_HUE_COOL, BOLT_HUE_WARM].map((hue, team) => batchOf(`sf-light-bolts-${team ? 'warm' : 'cool'}`,
    keep(boltGeometry(hue)), sheetMaterial, RENDER_LIGHT_SHOT_CAPACITY, { order: 5 }));
  const lobs = batchOf('sf-light-lobs', keep(buildLobGeometry()), lobMaterial, Q, { colored: false, order: 3 });

  const casters = { geometry: keep(broodDartGeometry()), batches: [] };
  castersByScene.set(scene, casters);

  let hulls = null;
  const bodies = new Array(LIGHT_SKIN_NAMES.length).fill(null); // by skin number; 0 is never used
  const stats = { bodies: 0, shots: 0, marks: 0, glows: 0, trails: 0, unseen: 0, hidden: 0, droppedBodies: 0, droppedMarks: 0, badSkins: 0, snapped: 0 };
  const markBatches = [marks.disc, marks.lane, marks.jaws, marks.ring, marks.blade];
  const shared = [...markBatches, glow, trails, ...bolts, lobs];
  for (const batch of shared) prepare?.(batch.mesh);
  let warming = null;
  let scales = false;
  // What the camera can see this frame, or null when nobody said: then everything is drawn.
  const view = new THREE.Frustum(), clip = new THREE.Matrix4(), bound = new THREE.Sphere();
  const last = { clip: new THREE.Matrix4(), a: null, b: null, camera: null };
  let seen = null;
  let calm = false;

  // What must outlast a tick, by table slot. The generation says whether it is still the same body.
  const gen = new Int32Array(RENDER_LIGHT_CAPACITY).fill(-1);
  const health = new Float32Array(RENDER_LIGHT_CAPACITY);
  const seenTick = new Float64Array(RENDER_LIGHT_CAPACITY);
  const flashAt = new Float64Array(RENDER_LIGHT_CAPACITY);
  const bank = new Float32Array(RENDER_LIGHT_CAPACITY);
  const engine = new Float32Array(RENDER_LIGHT_CAPACITY);
  // Turns spun since this tumble began, and the last angle seen (NaN while flying true).
  const spun = new Float32Array(RENDER_LIGHT_CAPACITY);
  const lastTurned = new Float32Array(RENDER_LIGHT_CAPACITY);
  const platePose = new Float32Array(RENDER_LIGHT_CAPACITY);
  const plateTime = new Float64Array(RENDER_LIGHT_CAPACITY);
  let lastEpoch, lastGeneration;
  let lastTime = 0;

  function remove(batch) {
    scene.remove(batch.mesh);
    batch.mesh.dispose();
  }

  function bodyBatch(skin) {
    let batch = bodies[skin];
    if (batch) return batch;
    const hull = hulls?.get(LIGHT_SKIN_NAMES[skin]);
    const brood = hull ? null : broodHullGeometry(LIGHT_SKIN_NAMES[skin]);
    const capacity = LIGHT_SKIN_CAPACITY;
    const geometry = hull ? hull.geometry : keep(brood || dart.clone());
    const life = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const shield = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aLife', life);
    geometry.setAttribute('aShield', shield);
    batch = batchOf(`sf-light-${LIGHT_SKIN_NAMES[skin]}`, geometry, hull ? hull.material : brood ? broodMaterial : dartMaterial, capacity, { order: 2 });
    // Takes shadows, casts none, as the Brood's did: casting draws every hull twice, and nothing marks the scheduled
    // shadow map stale when only light rows move.
    batch.mesh.castShadow = false;
    batch.mesh.receiveShadow = true;
    batch.extra = [createRowPublisher(life), createRowPublisher(shield)];
    if (brood) {
      const pose = new THREE.InstancedBufferAttribute(new Float32Array(capacity), 1).setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('platePose', pose);
      batch.extra.push(createRowPublisher(pose));
      batch.plates = pose.array;
    }
    batch.life = life.array;
    batch.shield = shield.array;
    batch.look = broodLook(LIGHT_SKIN_NAMES[skin]);
    batch.stretch = hull ? null : broodShadowStretch(LIGHT_SKIN_NAMES[skin]);
    // Only a file hull is held to its own outline. It casts no shadow. The Brood's shapes lay floorMarks' contact
    // shadows from their instance list, which a body just off the picture still throws into it: they stay wide.
    batch.ball = hull ? hull.geometry.boundingSphere : null;
    if (batch.stretch) casters.batches.push(batch);
    prepare?.(batch.mesh);
    return (bodies[skin] = batch);
  }

  function clearBodies() {
    last.a = last.b = last.camera = null;
    casters.batches.length = 0;
    for (let skin = 0; skin < bodies.length; skin++) if (bodies[skin]) { remove(bodies[skin]); bodies[skin] = null; }
  }

  /** Dress the swarm in the real hulls and build every skin's mesh, so none is first built when first seen. */
  function setHulls(bytes) {
    if (hulls || !bytes) return;
    clearBodies();
    hulls = createLightHulls(bytes, dressLightHullMaterial(createLightHullMaterial(), time));
    for (let skin = 1; skin < LIGHT_SKIN_NAMES.length; skin++) bodyBatch(skin);
  }
  setHulls(hullBytes);

  const meshes = () => [...bodies.filter(Boolean), ...shared].map((batch) => batch.mesh);

  /**
   * Compile and upload every mesh behind the loading screen. `compile(mesh)` returns a promise. Each mesh holds
   * one far-off instance while it is admitted, because the renderer's residency pass refuses empty carriers.
   */
  async function warm(compile) {
    last.a = last.b = last.camera = null;
    const all = meshes();
    warming = all;
    for (const mesh of all) {
      mesh.instanceMatrix.array.set([1e-6, 0, 0, 0, 0, 1e-6, 0, 0, 0, 0, 1e-6, 0, 0, -1e7, 0, 1], 0);
      mesh.instanceMatrix.updateRanges.length = 0; // the far-off instance goes up with the whole buffer
      mesh.instanceMatrix.needsUpdate = true;
      mesh.count = 1;
      mesh.visible = true;
    }
    // All of them settle before any mesh is emptied: one failure must not pull the rest out from under admission.
    const results = await Promise.allSettled(all.map(async (mesh) => compile(mesh)));
    // A retry reuses the carriers. Only its own admission may hide them,
    // even if an older upload finishes after flight has already started.
    if (warming !== all) return false;
    for (const mesh of all) { mesh.count = 0; mesh.visible = false; }
    warming = null;
    const failed = results.find((result) => result.status === 'rejected');
    if (failed) throw failed.reason;
    return true;
  }

  /**
   * `pair` is the display fence's { slotA, slotB, alpha }; `origin` is the frame's {x,z}, subtracted from the
   * global position of everything; `swarmRun` picks the Swarm draw scales, `reducedMotion` stills the mood pulses.
   * With a `camera`, bodies outside its picture are left out; their warnings are not. A hull that cannot reach the
   * picture is left out too (stats.hidden), while its plume, wake, fire and link light are still drawn.
   * Returns true when anything is drawn.
   */
  function update(pair, origin, swarmRun = false, reducedMotion = false, camera = null, crowd = null) {
    if (warming) return false;
    const b = pair?.slotB, a = previousLightTick(pair?.slotA, b);
    const paired = !!a;
    const alpha = paired ? Math.max(0, Math.min(1, pair.alpha)) : 1;
    const ox = origin?.x || 0, oz = origin?.z || 0;
    const copyA = lightCopySeq(a), copyB = lightCopySeq(b);
    const reusable = copyB && (!paired || copyA);
    // The chase camera has moved since the last draw refreshed its matrices; the hull test has no margin to hide that.
    camera?.updateMatrixWorld();
    if (camera) clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    // A held picture already has the correct poses, warnings and upload ranges.
    // Comparing the tick alone would freeze interpolation or hide newly visible hulls.
    if (reusable && last.b === b && last.copyB === copyB && last.a === a && last.copyA === copyA &&
        last.alpha === alpha && last.ox === ox && last.oz === oz && scales === swarmRun && calm === reducedMotion &&
        last.camera === camera && (!camera || (last.system === camera.coordinateSystem &&
          last.reversed === camera.reversedDepth && last.clip.equals(clip)))) return last.drawn;
    last.a = last.b = last.camera = null;
    const faults = stats.badSkins + stats.droppedBodies + stats.droppedMarks;
    seen = camera && view.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
    scales = swarmRun;
    calm = reducedMotion;
    // Indexed loops here: a for..of made an iterator a loop, nearly all of this frame's garbage.
    for (let i = 0; i < bodies.length; i++) if (bodies[i]) bodies[i].count = 0;
    for (let i = 0; i < shared.length; i++) shared[i].count = 0;
    stats.snapped = 0;
    stats.unseen = 0;
    stats.hidden = 0;
    if (b && (b.lightCount || b.lightShotCount)) {
      const tick = paired ? b.simTime - a.simTime : 0;
      const now = b.simTime - tick * (1 - alpha);
      const frame = Math.max(0, Math.min(0.1, now - lastTime));
      if (now < lastTime - 1 || b.epoch !== lastEpoch || b.lifecycleGeneration !== lastGeneration) gen.fill(-1);
      lastEpoch = b.epoch;
      lastGeneration = b.lifecycleGeneration;
      lastTime = now;
      time.value = now % 1000;
      // The height latched riders are drawn at moves with their host, which is posed between the same ticks.
      const hostB = b.lightHostY || 0, hostA = paired ? a.lightHostY || 0 : hostB;
      drawBodies(a, b, paired, alpha, tick, now, frame, ox, oz, hostA + (hostB - hostA) * alpha, lightSwarmMood(b, crowd));
      // Shots have no lasting row (the list is compacted), so they are run back along their own velocity.
      drawShots(b, tick * (1 - alpha), ox, oz);
    }
    stats.bodies = 0;
    for (let i = 0; i < bodies.length; i++) {
      const batch = bodies[i];
      if (!batch) continue;
      stats.bodies += batch.count;
      upload(batch);
    }
    stats.shots = bolts[0].count + bolts[1].count + lobs.count;
    stats.marks = 0;
    for (let i = 0; i < markBatches.length; i++) stats.marks += markBatches[i].count;
    stats.glows = glow.count;
    stats.trails = trails.count;
    for (let i = 0; i < shared.length; i++) upload(shared[i]);
    const drawn = stats.bodies + stats.shots + stats.marks + stats.glows + stats.trails > 0;
    if (reusable && faults === stats.badSkins + stats.droppedBodies + stats.droppedMarks) {
      last.a = a; last.copyA = copyA; last.b = b; last.copyB = copyB;
      last.alpha = alpha; last.ox = ox; last.oz = oz; last.drawn = drawn;
      last.camera = camera;
      if (camera) {
        last.clip.copy(clip);
        last.system = camera.coordinateSystem;
        last.reversed = camera.reversedDepth;
      }
    }
    return drawn;
  }

  function drawBodies(a, b, paired, alpha, tick, now, frame, ox, oz, hostY, mood) {
    const rows = b.light, prior = paired ? a.light : null;
    const priorEnd = paired ? a.lightCount * RENDER_LIGHT_STRIDE : 0;
    const bx0 = b.lightOriginX - ox, bz0 = b.lightOriginZ - oz;
    const ax0 = paired ? a.lightOriginX - ox : 0, az0 = paired ? a.lightOriginZ - oz : 0;
    const ease = Math.min(1, frame * 14);
    let j = 0; // both ticks list bodies in slot order, so one walk pairs them
    for (let at = 0, end = b.lightCount * RENDER_LIGHT_STRIDE; at < end; at += RENDER_LIGHT_STRIDE) {
      const slot = rows[at];
      while (j < priorEnd && prior[j] < slot) j += RENDER_LIGHT_STRIDE;
      let match = j < priorEnd && prior[j] === slot && prior[j + 1] === rows[at + 1];
      let x = bx0 + rows[at + 2], z = bz0 + rows[at + 3];
      let hx = rows[at + 4], hz = rows[at + 5];
      const state = rows[at + 7];
      const kind = state & 7, phase = (state >> 3) & 7, pattern = (state >> 6) & 15;
      let warn = rows[at + 10], turned = rows[at + 13];
      let tx = bx0 + rows[at + 11], tz = bz0 + rows[at + 12];
      let turn = 0, forward = 0, vx = 0, vz = 0;
      if (match) {
        const px = ax0 + prior[j + 2], pz = az0 + prior[j + 3];
        const dx = x - px, dz = z - pz;
        if (!drawnRowXZ(drawnXY, px, pz, x, z, alpha, tick)) { match = false; stats.snapped++; }
        else {
          x = drawnXY.x;
          z = drawnXY.z;
          const ahx = prior[j + 4], ahz = prior[j + 5];
          if (tick > 1e-6) {
            turn = (ahx * hz - ahz * hx) / tick;
            forward = (dx * hx + dz * hz) / tick;
            vx = dx / tick;
            vz = dz / tick;
          }
          const fx = ahx + (hx - ahx) * alpha, fz = ahz + (hz - ahz) * alpha;
          const len = Math.sqrt(fx * fx + fz * fz);
          if (len > 1e-3) { hx = fx / len; hz = fz / len; }
          let step = turned - prior[j + 13];
          step -= Math.round(step); // the short way round the 0..1 circle
          turned = prior[j + 13] + step * alpha;
          // Same phase only: a new warning must not blend with the end of the last one.
          if (((prior[j + 7] >> 3) & 7) === phase) {
            warn = prior[j + 10] + (warn - prior[j + 10]) * alpha;
            const atx = ax0 + prior[j + 11], atz = az0 + prior[j + 12];
            tx = atx + (tx - atx) * alpha;
            tz = atz + (tz - atz) * alpha;
          }
        }
      }
      let skin = rows[at + 6];
      if (!(skin >= 0 && skin < LIGHT_SKIN_NAMES.length)) { stats.badSkins++; skin = 0; }
      if (skin === 0) skin = 1;
      else if (skin === LIGHT_SKIN.piece0) skin += slot % 3; // one piece kind, three lumps
      const radius = rows[at + 15];
      const hull = rows[at + 8], shield = rows[at + 9], burn = rows[at + 14], cold = rows[at + 18];
      const tumbling = (state & STATE_TUMBLING) !== 0;

      // Remembered per slot: flash on a lost chunk of hull or shield, bank into turns, engine glow.
      if (gen[slot] !== rows[at + 1]) {
        gen[slot] = rows[at + 1];
        health[slot] = hull + shield;
        seenTick[slot] = b.simTime;
        flashAt[slot] = -1;
        bank[slot] = 0;
        engine[slot] = 0;
        lastTurned[slot] = NaN;
        plateTime[slot] = -Infinity;
      } else if (seenTick[slot] !== b.simTime) {
        // A fire takes a sliver every tick; only a blow may flash a burning hull.
        if (health[slot] - (hull + shield) > (burn > 0 ? 0.05 : 0.005)) flashAt[slot] = now;
        health[slot] = hull + shield;
        seenTick[slot] = b.simTime;
      }
      const since = now - flashAt[slot];
      const flash = flashAt[slot] >= 0 && since >= 0 && since < LIGHT_FLASH_SECONDS ? 1 - since / LIGHT_FLASH_SECONDS : 0;

      // A ram's dash and a fused dart are flown by setting their speed, not by asking for thrust.
      const flatOut = (pattern === P_RAM && phase === PHASE_STRIKE) || (pattern === P_DETONATE && phase === PHASE_WINDUP);
      const throttle = tumbling || kind !== CLASS_ENEMY ? 0 : flatOut ? 1 : Math.max(rows[at + 16], Math.min(0.55, forward / 260));
      engine[slot] += (throttle - engine[slot]) * ease;
      const lean = tumbling ? 0 : Math.max(-0.6, Math.min(0.6, turn * 0.25));
      bank[slot] += (lean - bank[slot]) * Math.min(1, frame * 8);

      // A burrower is inside its rock until it breaks out.
      if (phase === PHASE_BURIED && kind === CLASS_ENEMY) continue;

      if (state & STATE_JOINED) strip(marks.blade, x, z, tx, tz, MARK_Y, 1.2, LINK_RGB, stats);

      const batch = bodyBatch(skin);
      const look = batch.look;
      drawMarks(kind, phase, pattern, x, z, hx, hz, tx, tz, warn, radius, rows[at + 17], look);
      if (look?.aura && kind === CLASS_ENEMY) flat(marks.jaws, x, MARK_Y, z, 1, 0, look.aura, look.aura, LIGHT_MARK_RGB.aura, stats);
      if (batch.count >= batch.capacity) { stats.droppedBodies++; continue; }
      let roll = bank[slot], pitch = 0, fx = hx, fz = hz;
      if (tumbling) {
        // Spin, roll and nod together, settling in the last quarter second. The table's angle keeps its value from
        // any earlier tumble, so only what it has turned since this one began is drawn.
        const settle = Math.min(1, rows[at + 19] * 4);
        const last = lastTurned[slot];
        if (Number.isNaN(last)) spun[slot] = 0;
        else {
          const step = turned - last;
          spun[slot] += step - Math.round(step);
        }
        lastTurned[slot] = turned;
        // Whole turns may only be dropped while the pose is drawn in full, or the hull would jump.
        if (settle >= 1) spun[slot] -= Math.round(spun[slot]);
        const angle = spun[slot] * Math.PI * 2 * settle;
        const c = Math.cos(angle), s = Math.sin(angle);
        fx = hx * c - hz * s;
        fz = hx * s + hz * c;
        roll = Math.sin(spun[slot] * Math.PI * 2) * 1.1 * settle;
        pitch = Math.sin(spun[slot] * Math.PI * 4) * 0.55 * settle;
      } else lastTurned[slot] = NaN;
      const seed = slot * 2.399963;
      const bob = batch.plates && !calm ? Math.sin(now * 5.1 + seed) * .35 : 0;
      const y = BODY_Y + bob + (kind === CLASS_ENEMY && phase === PHASE_LATCHED ? hostY : 0);
      if (seen) {
        bound.center.set(x, y, z);
        bound.radius = radius * SEEN_RADII;
        if (!seen.intersectsSphere(bound)) {
          if (!batch.stretch) { stats.unseen++; continue; }
          bound.center.y = FOUNDRY_FLOOR_TOP_Y;
          if (!seen.intersectsSphere(bound)) { stats.unseen++; continue; }
        }
      }
      // Basis: forward, up, right (right is (-fz, 0, fx) on the floor), rolled about forward, then pitched.
      const cr = Math.cos(roll), sr = Math.sin(roll);
      let ux = -fz * sr, uy = cr, uz = fx * sr;
      const rx = -fz * cr, ry = -sr, rz = fx * cr;
      let wx = fx, wy = 0, wz = fz;
      if (pitch !== 0) {
        const cp = Math.cos(pitch), sp = Math.sin(pitch);
        const nx = wx * cp + ux * sp, ny = uy * sp, nz = wz * cp + uz * sp;
        ux = ux * cp - wx * sp; uy = uy * cp; uz = uz * cp - wz * sp;
        wx = nx; wy = ny; wz = nz;
      }
      const size = scales ? radius * SWARM_DRAW_SCALE[skin] : radius;
      const linked = (state & STATE_LINKED) !== 0;
      // The hull's ball, carried through the same basis as its vertices: drawn size, off-centre shape, lean,
      // tumble, height and the between-ticks place are all in it.
      let shown = true;
      const ball = batch.ball;
      if (seen && ball) {
        const c = ball.center;
        bound.center.set(x + (wx * c.x + ux * c.y + rx * c.z) * size, y + (wy * c.x + uy * c.y + ry * c.z) * size,
          z + (wz * c.x + uz * c.y + rz * c.z) * size);
        // A heading that is not quite a unit long stretches the hull by its length.
        bound.radius = ball.radius * size * Math.max(1, Math.sqrt(fx * fx + fz * fz)) + HULL_SEEN_SLACK;
        shown = seen.intersectsSphere(bound);
      }
      if (!shown) stats.hidden++;
      else {
        const i = batch.count++;
        cells[0] = wx * size; cells[1] = wy * size; cells[2] = wz * size; cells[3] = 0;
        cells[4] = ux * size; cells[5] = uy * size; cells[6] = uz * size; cells[7] = 0;
        cells[8] = rx * size; cells[9] = ry * size; cells[10] = rz * size; cells[11] = 0;
        cells[12] = x; cells[13] = y; cells[14] = z; cells[15] = 1;
        put(batch.poses, batch.matrices, i, 16);
        // Instance colour is paint only: a hurt hull goes dull, its lamps stay lit. A wind-up glows at full.
        const tell = kind === CLASS_ENEMY && phase === PHASE_WINDUP ? look?.windup : null;
        const wound = tell ? 1 : 0.55 + 0.45 * hull;
        if (look) {
          const base = tell || look.rgb, flush = BROOD_FLUSH_RGB[mood];
          const w = flush ? broodFlushWeight(mood, now, (slot * 0.6180339887) % 1, calm) : 0;
          putColor(batch, i, (flush ? base[0] + (flush[0] - base[0]) * w : base[0]) * wound,
            (flush ? base[1] + (flush[1] - base[1]) * w : base[1]) * wound,
            (flush ? base[2] + (flush[2] - base[2]) * w : base[2]) * wound);
        } else putColor(batch, i, wound, wound, wound);
        const life = batch.life, sh = batch.shield;
        cells[0] = engine[slot];
        cells[1] = flash;
        cells[2] = burn;
        cells[3] = (state & STATE_COLD) ? Math.max(0.35, cold) : 0;
        put(batch.extra[0], life, i, 4);
        cells[0] = shield;
        cells[1] = linked ? 1 : 0;
        // The same wreck lump can leave the crowd when grabbed. Keep it as dark
        // as its ordinary mesh. The fractional part remains the flicker phase.
        cells[2] = (slot * 0.6180339887) % 1 + (tell ? 2 : kind === CLASS_PIECE ? -2 : 0);
        put(batch.extra[1], sh, i, 3);
        if (batch.plates) {
          const target = broodPlatePose(look, phase, warn, seed, now, calm);
          const dt = now - plateTime[slot];
          const blend = calm || dt < 0 || dt > .25 ? 1 : -Math.expm1(-dt * (phase === PHASE_STRIKE ? 42 : 17));
          const value = platePose[slot] + (target - platePose[slot]) * blend;
          plateTime[slot] = now;
          cells[0] = platePose[slot] = value;
          put(batch.extra[2], batch.plates, i, 1);
        }
      }

      if (engine[slot] > 0.06) {
        const long = radius * (0.3 + 0.9 * engine[slot]);
        const back = radius * 0.8 + long * 0.6;
        flat(glow, x - fx * back, y, z - fz * back, fx, fz, long, radius * 0.3, PLUME_RGB, stats);
      }
      // Only a body driving itself leaves a wake, and it lies along where the body has really been.
      if (engine[slot] > 0.06) {
        const speed = Math.sqrt(vx * vx + vz * vz);
        if (speed > LIGHT_TRAIL_MIN_SPEED) {
          const long = Math.min(speed * LIGHT_TRAIL_SECONDS, radius * TRAIL_MAX_RADII);
          const back = radius * 0.8 + long * 0.5, ux = vx / speed, uz = vz / speed;
          flat(trails, x - ux * back, y, z - uz * back, ux, uz, long, radius * 0.22, TRAIL_RGB, stats);
        }
      }
      if (burn > 0) {
        const size = radius * burn * (0.75 + 0.12 * Math.sin(now * 19 + slot));
        flat(glow, x - fx * radius * 0.2, y, z - fz * radius * 0.2, fx, fz, size, size * 0.8, FIRE_RGB, stats);
      }
      if (linked) flat(glow, x, FILL_Y, z, fx, fz, radius * 2, radius * 2, LINK_RGB, stats);
    }
  }

  /** The floor mark of the attack a body is warning of. Sizes are what will really be hit (row column 17). */
  function drawMarks(kind, phase, pattern, x, z, hx, hz, tx, tz, warn, radius, reach, look) {
    const windup = phase === PHASE_WINDUP;
    if (kind === CLASS_MINE) {
      // A mine's row carries no pattern: its class says what it is.
      if (windup) blastMark(x, z, reach, warn);
      return;
    }
    if (kind !== CLASS_ENEMY) return;
    const rgb = LIGHT_MARK_RGB;
    if (pattern === P_BEAM) {
      // While it takes aim, the two edges of the arc it will sweep; then the beam at the width that burns.
      if (windup) {
        const half = (look?.arc || 0) / 2, c = Math.cos(half), s = Math.sin(half), dx = tx - x, dz = tz - z;
        strip(marks.lane, x, z, x + dx * c - dz * s, z + dx * s + dz * c, MARK_Y, 1.2, rgb.snipe, stats);
        strip(marks.lane, x, z, x + dx * c + dz * s, z - dx * s + dz * c, MARK_Y, 1.2, rgb.snipe, stats);
      } else if (phase === PHASE_STRIKE) strip(marks.lane, x, z, tx, tz, MARK_Y, reach * 2, rgb.snipe, stats);
      return;
    }
    if (pattern === P_SALVAGE) {
      // Two pairs of teeth close along the span from welder to wreck: the pair is the work, never a blast radius.
      if (windup) {
        const dx = tx - x, dz = tz - z, span = Math.sqrt(dx * dx + dz * dz), apart = span > 0.1;
        // The teeth sit at 45 degrees, so this length puts their centres over each end.
        flat(marks.jaws, x + dx * 0.5, MARK_Y, z + dz * 0.5, apart ? dx / span : hx, apart ? dz / span : hz,
          Math.max(7, span * Math.SQRT1_2), 2 + 3 * (1 - warn), rgb.weld, stats);
      }
      return;
    }
    if (pattern === P_RAM) {
      // The whole lane at once, filling to the strike, then what is left of it while the dash runs.
      if (windup) {
        strip(marks.lane, x, z, tx, tz, FILL_Y, reach * 2, rgb.ramFrame, stats);
        strip(marks.lane, x, z, x + (tx - x) * warn, z + (tz - z) * warn, MARK_Y, reach * 2, rgb.ram, stats);
      } else if (phase === PHASE_STRIKE && (tx - x) * hx + (tz - z) * hz > 0) {
        strip(marks.lane, x, z, tx, tz, MARK_Y, reach * 2, rgb.ram, stats);
      }
    } else if (pattern === P_SNIPE && windup) {
      const locked = warn >= SNIPE_LOCK;
      const colour = locked ? rgb.snipeLocked : rgb.snipe;
      // Half as far again past the mark: the round does not stop where it was aimed.
      strip(marks.blade, x + hx * radius, z + hz * radius, tx + (tx - x) * 0.5, tz + (tz - z) * 0.5,
        MARK_Y, locked ? 4 : 1.5 + 1.5 * warn, colour, stats);
      const aim = locked ? 12 : 22 - 12 * warn;
      flat(marks.ring, tx, MARK_Y, tz, hx, hz, aim, aim, colour, stats);
    } else if (pattern === P_SPIT && windup) {
      spitMark(tx, tz, reach, warn);
    } else if (pattern === P_DETONATE && windup) {
      blastMark(x, z, reach, warn);
    } else if (pattern === P_GUN && (windup || phase === PHASE_STRIKE)) {
      const load = windup ? warn : 1;
      const size = radius * (0.2 + 0.3 * load);
      flat(glow, x + hx * radius * 1.05, BODY_Y + 0.3, z + hz * radius * 1.05, hx, hz, size * (1.3 + load * 0.5), size, MUZZLE_RGB, stats);
      if (windup) {
        const far = radius * (2 + 2.5 * warn);
        strip(marks.blade, x + hx * radius, z + hz * radius, x + hx * far, z + hz * far, MARK_Y, 4, rgb.snipe, stats);
      }
    } else if (pattern === P_LATCH && (windup || phase === PHASE_LATCHED)) {
      // Pincers closing on itself; tight and steady once it has hold.
      const grip = windup ? radius * (2.8 - 1.3 * warn) : radius * 1.5;
      flat(marks.jaws, x, MARK_Y, z, hx, hz, grip, grip, rgb.latch, stats);
    } else if (pattern === P_MINES && windup) {
      for (let n = 0; n < 3 && warn >= n / 3; n++) {
        const back = radius * (1.6 + n * 0.9);
        flat(marks.disc, x - hx * back, MARK_Y, z - hz * back, hx, hz, radius * 0.35, radius * 0.35, rgb.mineRun, stats);
      }
    }
  }

  function blastMark(x, z, reach, warn) {
    const rgb = LIGHT_MARK_RGB;
    flat(marks.ring, x, MARK_Y, z, 1, 0, reach, reach, rgb.blast, stats);
    flat(marks.disc, x, FILL_Y, z, 1, 0, reach * warn, reach * warn, warn > 0.75 ? rgb.blastLate : rgb.blastFill, stats);
  }

  function spitMark(x, z, reach, fill) {
    flat(marks.jaws, x, MARK_Y, z, 1, 0, reach, reach, LIGHT_MARK_RGB.spit, stats);
    flat(marks.disc, x, FILL_Y, z, 1, 0, reach * fill, reach * fill, LIGHT_MARK_RGB.spitFill, stats);
  }

  function drawShots(b, back, ox, oz) {
    const rows = b.lightShots;
    const x0 = b.lightOriginX - ox, z0 = b.lightOriginZ - oz;
    for (let at = 0, end = b.lightShotCount * RENDER_LIGHT_SHOT_STRIDE; at < end; at += RENDER_LIGHT_SHOT_STRIDE) {
      const vx = rows[at + 2], vz = rows[at + 3];
      const speed = Math.sqrt(vx * vx + vz * vz);
      const ux = speed > 1e-3 ? vx / speed : 1, uz = speed > 1e-3 ? vz / speed : 0;
      // A kind that states no round radius still has to be seen coming. A pool is drawn out to where it bites.
      const radius = rows[at + 5] === STYLE_POOL && rows[at + 8] > 0 ? rows[at + 8] : Math.max(2, rows[at + 7]);
      const x = x0 + rows[at] - vx * back, z = z0 + rows[at + 1] - vz * back;
      if (rows[at + 5] === STYLE_POOL) {
        flat(marks.disc, x, FILL_Y, z, 1, 0, radius, radius, LIGHT_MARK_RGB.spitFill, stats);
        flat(marks.ring, x, MARK_Y, z, 1, 0, radius, radius, LIGHT_MARK_RGB.spit, stats);
      } else if (rows[at + 5] === STYLE_LOB) {
        const left = rows[at + 6] + back, span = rows[at + 9];
        const along = span > 0 ? Math.max(0, Math.min(1, 1 - left / span)) : 1;
        // It flies straight at one speed, so where it lands is where it is plus what is left.
        if (rows[at + 4] !== 0 && rows[at + 8] > 0) spitMark(x + vx * left, z + vz * left, rows[at + 8], along);
        if (lobs.count >= lobs.capacity) { stats.droppedMarks++; continue; }
        const size = Math.max(1.5, radius * 0.8);
        const c = Math.cos(along * Math.PI * 2) * size, s = Math.sin(along * Math.PI * 2) * size;
        cells[0] = c; cells[1] = 0; cells[2] = s; cells[3] = 0;
        cells[4] = 0; cells[5] = size; cells[6] = 0; cells[7] = 0;
        cells[8] = -s; cells[9] = 0; cells[10] = c; cells[11] = 0;
        cells[12] = x; cells[13] = BODY_Y + Math.sin(Math.PI * along) * 22; cells[14] = z; cells[15] = 1;
        put(lobs.poses, lobs.matrices, lobs.count++, 16);
      } else {
        const length = Math.max(radius * 5, speed * 0.045);
        flat(bolts[rows[at + 4] === 0 ? 0 : 1], x - ux * length * 0.3, BODY_Y, z - uz * length * 0.3,
          ux, uz, length, radius * 2.4, WHITE, stats);
      }
    }
  }

  function dispose() {
    warming = null;
    if (castersByScene.get(scene) === casters) castersByScene.delete(scene);
    clearBodies();
    for (const batch of shared) remove(batch);
    for (const thing of own) thing.dispose();
    own.clear();
    hulls?.dispose();
    hulls = null;
  }

  return {
    setHulls, warm, update, dispose, stats, meshes,
    get dressed() { return hulls != null; },
    capacity: RENDER_LIGHT_CAPACITY, batches: { bodies, marks, glow, trails, bolts, lobs },
  };
}
