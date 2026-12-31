// The page module without a GPU: hulls, pairing, hull life, floor warnings, shots, loading and disposal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drawLightSwarm, ensureLightSwarm, readFrameCrowd, warmLightSwarmBehindShell } from '../src/render/lightSwarmHost.js';
import * as THREE from 'three';
import { createLightSwarm, LIGHT_SKIN_CAPACITY, SNIPE_LOCK } from '../src/render/lightSwarm.js';
import { createLightHulls, ensureLightHullBytes, lightHullBytes } from '../src/render/lightHulls.js';
import { RENDER_LIGHT_STRIDE as S, RENDER_LIGHT_SHOT_STRIDE as SS, RENDER_LIGHT_CAPACITY } from '../src/core/renderTable.js';
import { LIGHT_SKIN, LIGHT_SKIN_NAMES, LIGHT_SKIN_BY_ENEMY } from '../src/data/lightSkins.js';
import * as L from '../src/core/battle/battleLayout.js';

const bytes = await ensureLightHullBytes();
const body = ({ slot = 0, gen = 0, x = 0, z = 0, hx = 1, hz = 0, skin = 1, kind = 1, phase = 0, pattern = 0, flags = 0,
  hull = 1, shield = 0, warn = 0, tx = 0, tz = 0, turned = 0, burn = 0, radius = 10, thrust = 0, reach = 0, cold = 0, tumble = 0 } = {}) =>
  [slot, gen, x, z, hx, hz, skin, kind + 8 * phase + 64 * pattern + flags, hull, shield, warn, tx, tz, turned, burn, radius, thrust, reach, cold, tumble];
const shot = ({ x = 0, z = 0, vx = 0, vz = 0, team = 1, style = 0, life = 1, radius = 2, reach = 0, span = 1 } = {}) =>
  [x, z, vx, vz, team, style, life, radius, reach, span];
const tickOf = (simTime, bodies, shots = [], { ox = 0, oz = 0, epoch = 1 } = {}) => {
  assert.ok(bodies.every((r) => r.length === S) && shots.every((r) => r.length === SS), 'row width');
  return { simTime, epoch, lifecycleGeneration: 1, lightOriginX: ox, lightOriginZ: oz, lightCount: bodies.length, lightShotCount: shots.length,
    light: new Float32Array(bodies.flat()), lightShots: new Float32Array(shots.flat()) };
};
const ORIGIN = { x: 0, z: 0 };
const make = () => createLightSwarm(new THREE.Scene(), { hullBytes: bytes });
const still = (swarm, rows, shots, time = 1) => { const t = tickOf(time, rows, shots); swarm.update({ slotA: t, slotB: t, alpha: 1 }, ORIGIN); return swarm; };
const two = (swarm, a, b, { alpha = 1, t = 1, dt = 1 / 60 } = {}) => swarm.update({ slotA: tickOf(t, a), slotB: tickOf(t + dt, b), alpha }, ORIGIN);
const column = (batch, i, c) => [0, 1, 2].map((k) => batch.matrices[i * 16 + c * 4 + k]);
const near = (a, b, why, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${why}: ${a} not ${b}`);
const of = (swarm, name) => swarm.batches.bodies[LIGHT_SKIN[name]];
const life = (batch, i = 0) => Array.from(batch.life.subarray(i * 4, i * 4 + 4));
// A mark instance as { x, z, length, width, rgb }.
const marksIn = (batch) => Array.from({ length: batch.count }, (_, i) => ({
  x: batch.matrices[i * 16 + 12], z: batch.matrices[i * 16 + 14],
  length: Math.hypot(...column(batch, i, 0)), width: Math.hypot(...column(batch, i, 2)),
  rgb: Array.from(batch.colors.subarray(i * 3, i * 3 + 3)),
}));
const hot = ([r, g, b]) => r > g && r > b;

test('one skin table: every name is a hull, and the numbers are the ones the simulation sends', () => {
  const hulls = createLightHulls(bytes);
  assert.deepEqual([...hulls.names].sort(), LIGHT_SKIN_NAMES.filter((name) => name && !name.startsWith('brood:')).sort());
  assert.deepEqual(Object.values(LIGHT_SKIN_BY_ENEMY), [1, 2, 3, 4, 5, 6, 7, 8, 9], 'lightKinds.js numbers enemies in this order');
  assert.equal(LIGHT_SKIN.mine, 10);
  assert.equal(new Set(LIGHT_SKIN_NAMES).size, LIGHT_SKIN_NAMES.length);
  hulls.dispose();
});

test('every hull mesh is built with its instance data before anything is seen', () => {
  const swarm = make();
  for (let skin = 1; skin < LIGHT_SKIN_NAMES.length; skin++) {
    const mesh = swarm.batches.bodies[skin].mesh;
    // The Brood are shaped in code (render/broodShapes.js), not read from the hull file.
    const brood = LIGHT_SKIN_NAMES[skin].startsWith('brood:');
    if (!brood) assert.equal(mesh.geometry.name, `LightHull_${LIGHT_SKIN_NAMES[skin]}`);
    for (const name of brood ? ['position', 'color', 'aLife', 'aShield'] : ['position', 'color', 'aGlow', 'aLife', 'aShield']) assert.ok(mesh.geometry.getAttribute(name), `${name} on ${mesh.name}`);
    assert.ok(mesh.instanceColor && !mesh.castShadow && mesh.receiveShadow && mesh.material.fog);
  }
  assert.equal(swarm.meshes().length, LIGHT_SKIN_NAMES.length - 1 + 10);
  assert.equal(lightHullBytes(), bytes, 'decoded once: a rebuilt renderer dresses at once');
  swarm.dispose();
});

test('the hull shader still finds every place it edits in this three', () => {
  const swarm = make();
  const material = of(swarm, 'wasp').mesh.material;
  const shader = { uniforms: {}, vertexShader: THREE.ShaderLib.standard.vertexShader, fragmentShader: THREE.ShaderLib.standard.fragmentShader };
  material.onBeforeCompile(shader);
  for (const needle of ['attribute vec4 aLife;', 'vLife = aLife;', 'vGlow *= mix(']) assert.ok(shader.vertexShader.includes(needle), needle);
  for (const needle of ['uniform float uLightTime;', 'vLife.w * 0.65', 'lightRim *= lightRim;', 'totalEmissiveRadiance += vGlow;']) {
    assert.ok(shader.fragmentShader.includes(needle), needle);
  }
  assert.ok(shader.uniforms.uLightTime);
  assert.ok(shader.fragmentShader.includes('vec3 sfPlateBounce('));
  assert.ok(shader.fragmentShader.includes('outgoingLight += (1.0 - lightTell - lightWreck) * sfPlateBounce('));
  assert.match(material.customProgramCacheKey(), /sf-light-hull.*sf-light-life/);
  swarm.dispose();
});

test('loading: each mesh holds one instance while admitted, a frame cannot empty it, and failure restores', async () => {
  const swarm = make();
  const seen = [];
  let release;
  const gate = new Promise((done) => { release = done; });
  const warmed = swarm.warm((mesh) => { seen.push([mesh.name, mesh.count, mesh.visible]); return gate; });
  assert.equal(swarm.update(undefined, ORIGIN), false);
  assert.ok(swarm.meshes().every((mesh) => mesh.count === 1 && mesh.visible));
  release();
  await warmed;
  assert.equal(seen.length, swarm.meshes().length);
  assert.ok(seen.every(([, count, visible]) => count === 1 && visible));
  assert.ok(swarm.meshes().every((mesh) => mesh.count === 0 && !mesh.visible));
  await assert.rejects(swarm.warm(() => Promise.reject(new Error('no link'))), /no link/);
  still(swarm, [body()]);
  assert.equal(of(swarm, 'wasp').mesh.count, 1, 'drawing works after a failed warm');
  swarm.dispose();
});

test('dispose leaves nothing, and a new swarm draws again; without hulls a dart stands in until they come', () => {
  const scene = new THREE.Scene();
  const first = createLightSwarm(scene, { hullBytes: bytes });
  first.dispose();
  assert.equal(scene.children.length, 0);
  const prepared = [];
  const swarm = createLightSwarm(scene, { prepare: (mesh) => prepared.push(mesh.name) });
  still(swarm, [body()]);
  assert.equal(of(swarm, 'wasp').mesh.count, 1);
  assert.equal(swarm.dressed, false);
  swarm.setHulls(bytes);
  assert.equal(of(swarm, 'wasp').mesh.geometry.name, 'LightHull_wasp');
  assert.ok(prepared.includes('sf-light-mine'));
  swarm.dispose();
  assert.equal(scene.children.length, 0);
});

test('bodies pair by slot and generation, interpolate, snap, and sit relative to the frame origin', () => {
  const swarm = make();
  const a = tickOf(1, [body({ slot: 2 }), body({ slot: 3 }), body({ slot: 5, gen: 1 }), body({ slot: 9 })], [], { ox: 100 });
  const b = tickOf(1 + 1 / 60, [body({ slot: 2, x: 2 }), body({ slot: 5, gen: 2, x: 2 }), body({ slot: 9, x: 90 }), body({ slot: 11, x: 4 })], [], { ox: 108 });
  swarm.update({ slotA: a, slotB: b, alpha: 0.5 }, { x: 100, z: 0 });
  const m = of(swarm, 'wasp').matrices;
  [5, 10, 98, 12].forEach((x, i) => near(m[i * 16 + 12], x, `body ${i}`));
  assert.equal(swarm.stats.snapped, 1);
  swarm.update({ slotA: a, slotB: tickOf(2, [body({ slot: 2, x: 10 })], [], { epoch: 2 }), alpha: 0 }, ORIGIN);
  near(of(swarm, 'wasp').matrices[12], 10, 'another epoch pairs nothing');
  swarm.dispose();
});

test('skins: three lumps share the piece number, an unknown number is counted, a full batch is counted', () => {
  const swarm = still(make(), [0, 1, 2].map((slot) => body({ slot, kind: 2, skin: LIGHT_SKIN.piece0 })).concat([body({ slot: 3, skin: 99 })]));
  for (const name of ['piece0', 'piece1', 'piece2', 'wasp']) assert.equal(of(swarm, name).count, 1, name);
  for (const name of ['piece0', 'piece1', 'piece2']) assert.ok(of(swarm, name).shield[2] < 0);
  assert.ok(of(swarm, 'wasp').shield[2] >= 0);
  assert.equal(swarm.stats.badSkins, 1);
  still(swarm, Array.from({ length: LIGHT_SKIN_CAPACITY + 3 }, (_, slot) => body({ slot })), [], 2);
  assert.equal(of(swarm, 'wasp').count, LIGHT_SKIN_CAPACITY);
  assert.equal(swarm.stats.droppedBodies, 3);
  swarm.dispose();
});

test('a picture full of any one enemy draws every one of them and every warning', () => {
  // The most the table publishes, all of one Brood body, each with the dearest warning its pattern has.
  for (const [pattern, phase] of [[L.P_RAM, L.WINDUP], [L.P_MINES, L.WINDUP], [L.P_SNIPE, L.WINDUP], [L.P_LATCH, L.LATCHED]]) {
    const swarm = still(make(), Array.from({ length: RENDER_LIGHT_CAPACITY }, (_, slot) => body({ slot,
      skin: LIGHT_SKIN['brood:charger'], pattern, phase, warn: 1, burn: 1, x: slot % 64, z: slot >> 6 })));
    assert.equal(of(swarm, 'brood:charger').count, RENDER_LIGHT_CAPACITY, `pattern ${pattern}`);
    assert.equal(swarm.stats.droppedBodies, 0);
    assert.equal(swarm.stats.droppedMarks, 0, `pattern ${pattern}`);
    swarm.dispose();
  }
});

test('a hull faces its heading and banks into the turn', () => {
  const swarm = still(make(), [body({ hx: 0, hz: 1 })]);
  const batch = of(swarm, 'wasp');
  assert.deepEqual(column(batch, 0, 0).map(Math.round), [0, 0, 10], 'nose along +z, scaled by radius');
  // Turning from +x toward +z, the ship's right side (+z when facing +x) must dip.
  for (let n = 0; n < 40; n++) {
    const t = 2 + n / 60, c = Math.cos(0.03), s = Math.sin(0.03);
    two(swarm, [body({ slot: 4 })], [body({ slot: 4, hx: c, hz: s })], { t });
  }
  const up = column(batch, 0, 1), right = column(batch, 0, 2);
  assert.ok(right[1] < -2, `right wing low: ${right}`);
  assert.ok(up[1] > 5, 'still the right way up');
  swarm.dispose();
});

test('tumbling rolls and nods, keeps a rigid hull, and passes the 0/1 wrap without a jump', () => {
  const swarm = make(), batch = () => of(swarm, 'wasp');
  const rows = (turned) => [body({ flags: 1024, turned, tumble: 2, thrust: 1 })];
  let last = null, out = 0;
  for (let n = 0; n <= 120; n++) {
    still(swarm, rows((0.9 + n * 0.002) % 1), [], 1 + n / 60);
    const basis = [0, 1, 2].map((c) => column(batch(), 0, c).map((v) => v / 10));
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) near(basis[i].reduce((sum, v, k) => sum + v * basis[j][k], 0), i === j ? 1 : 0, 'rigid', 1e-4);
    if (last) assert.ok(Math.max(...basis.flat().map((v, i) => Math.abs(v - last[i]))) < 0.1, `jump at step ${n}`);
    last = basis.flat();
    out = Math.max(out, Math.abs(basis[0][1]));
  }
  assert.ok(out > 0.3, 'nose out of the plane');
  assert.equal(life(batch())[0], 0, 'engines dead while tumbling');
  swarm.dispose();
});

test('engine glow follows the thrust column, and runs flat out on a dash or a lit fuse', () => {
  const settle = (row) => {
    const swarm = make();
    for (let n = 0; n < 60; n++) still(swarm, [body(row)], [], 1 + n / 60);
    const out = { engine: life(of(swarm, 'wasp'))[0], glows: swarm.batches.glow.count };
    swarm.dispose();
    return out;
  };
  near(settle({ thrust: 0.5 }).engine, 0.5, 'half throttle', 0.01);
  assert.equal(settle({}).glows, 0, 'no plume when idle');
  near(settle({ pattern: 1, phase: 2 }).engine, 1, 'ram dash', 0.01);
  near(settle({ pattern: 7, phase: 1, reach: 80 }).engine, 1, 'fused dart', 0.01);
  assert.equal(settle({ kind: 2, thrust: 1 }).engine, 0, 'a wreck piece has no engine');
});

test('hit flash: on a lost chunk, across skipped ticks, not on a new body or a burning sliver', () => {
  const swarm = make(), flash = () => life(of(swarm, 'wasp'))[1];
  still(swarm, [body({ hull: 1 })], [], 1);
  assert.equal(flash(), 0);
  still(swarm, [body({ hull: 0.6 })], [], 1.2);
  near(flash(), 1, 'hit');
  still(swarm, [body({ hull: 0.6 })], [], 1.26);
  near(flash(), 0.5, 'fading');
  still(swarm, [body({ hull: 0.6 })], [], 1.5);
  assert.equal(flash(), 0);
  still(swarm, [body({ gen: 1, hull: 0.2 })], [], 1.6);
  assert.equal(flash(), 0, 'slot reused');
  still(swarm, [body({ gen: 1, hull: 0.19, burn: 1 })], [], 1.62);
  assert.equal(flash(), 0, 'fire ticking');
  still(swarm, [body({ gen: 1, hull: 0.19, shield: 0.5 })], [], 1.7);
  still(swarm, [body({ gen: 1, hull: 0.19, shield: 0.1 })], [], 1.72);
  near(flash(), 1, 'shield hit');
  swarm.dispose();
});

test('burn, frost, shields and wounds reach the instance data', () => {
  const swarm = still(make(), [body({ burn: 1, flags: 4096, cold: 0.8, hull: 0 }), body({ slot: 1, shield: 0.5 }), body({ slot: 2, flags: 2048 })]);
  const batch = of(swarm, 'wasp');
  assert.equal(life(batch, 0)[2], 1);
  near(life(batch, 0)[3], 0.8, 'frost');
  near(batch.colors[0], 0.55, 'wounded paint');
  near(batch.shield[3], 0.5, 'own shield');
  assert.equal(batch.shield[7], 1, 'linked');
  assert.equal(swarm.stats.glows, 2, 'a fire and a linker halo');
  swarm.dispose();
});

test('ram: the lane shows whole, fills with the warning, and stays through the dash', () => {
  const swarm = still(make(), [body({ pattern: 1, phase: 1, warn: 0.25, tx: 200, reach: 16 })]);
  let [frame, fill] = marksIn(swarm.batches.marks.lane);
  near(frame.length, 200, 'whole'); near(fill.length, 50, 'filled'); near(fill.width, 32, 'two radii');
  assert.ok(fill.rgb[0] > frame.rgb[0] * 2);
  still(swarm, [body({ x: 80, pattern: 1, phase: 2, tx: 200, reach: 16 })], [], 2);
  const [rest] = marksIn(swarm.batches.marks.lane);
  near(rest.length, 120, 'what is left');
  still(swarm, [body({ x: 230, pattern: 1, phase: 2, tx: 200, reach: 16 })], [], 3);
  assert.equal(swarm.batches.marks.lane.count, 0, 'past the mark');
  swarm.dispose();
});

test('sniper: the line follows thin, then locks red and thick', () => {
  const swarm = still(make(), [body({ pattern: 5, phase: 1, warn: 0.3, tx: 100 })]);
  const [thin] = marksIn(swarm.batches.marks.blade);
  near(thin.length, 140, 'muzzle to past the mark');
  still(swarm, [body({ pattern: 5, phase: 1, warn: SNIPE_LOCK + 0.01, tx: 100 })], [], 2);
  const [locked] = marksIn(swarm.batches.marks.blade);
  assert.ok(locked.width > 2 * thin.width && locked.rgb[0] / locked.rgb[1] > 3 * thin.rgb[0] / thin.rgb[1]);
  assert.equal(swarm.batches.marks.ring.count, 1);
  // The aim point moves smoothly between ticks while it tracks.
  two(swarm, [body({ pattern: 5, phase: 1, warn: 0.3, tx: 100 })], [body({ pattern: 5, phase: 1, warn: 0.32, tx: 120 })], { t: 3, alpha: 0.5 });
  near(marksIn(swarm.batches.marks.ring)[0].x, 110, 'interpolated aim');
  swarm.dispose();
});

test('spit: a circle while winding up and until the lob lands, at the place it lands', () => {
  const swarm = still(make(), [body({ pattern: 3, phase: 1, warn: 0.5, tx: 150, reach: 42 })]);
  let [jaws] = marksIn(swarm.batches.marks.jaws);
  near(jaws.x, 150, 'at the mark'); near(jaws.length, 42, 'true size');
  near(marksIn(swarm.batches.marks.disc)[0].length, 21, 'filling');
  still(swarm, [body({ pattern: 3, phase: 3 })], [shot({ x: 60, vx: 180, style: 2, life: 0.5, span: 1, reach: 42 })], 2);
  [jaws] = marksIn(swarm.batches.marks.jaws);
  near(jaws.x, 150, 'x + vx * life'); near(jaws.length, 42, 'true size');
  assert.equal(swarm.batches.lobs.count, 1);
  near(swarm.batches.lobs.matrices[13], 0.6 + 22, 'top of the arc');
  still(swarm, [], [shot({ x: 60, vx: 180, team: 0, style: 2, life: 0.5, reach: 42 })], 3);
  assert.equal(swarm.batches.marks.jaws.count, 0, 'a lob turned to our side marks nothing');
  still(swarm, [], [], 4);
  assert.equal(swarm.batches.marks.jaws.count + swarm.batches.lobs.count, 0);
  swarm.dispose();
});

test('detonator and mine rings are the hurt radius, filling; a mine is known by its class', () => {
  for (const row of [{ pattern: 7 }, { kind: 3, skin: LIGHT_SKIN.mine }]) {
    const swarm = still(make(), [body({ ...row, x: 30, phase: 1, warn: 0.5, reach: 108 })]);
    const [ring] = marksIn(swarm.batches.marks.ring), [fill] = marksIn(swarm.batches.marks.disc);
    near(ring.length, 108, 'radius'); near(ring.x, 30, 'on the body'); near(fill.length, 54, 'half full');
    assert.ok(hot(ring.rgb));
    swarm.dispose();
  }
  const idle = still(make(), [body({ kind: 3, reach: 108 })]);
  assert.equal(idle.stats.marks, 0);
  idle.dispose();
});

test('gun muzzle glows; latch pincers close; a jackal lights its stern in three steps', () => {
  const swarm = still(make(), [body({ pattern: 2, phase: 1, warn: 0.5 })]);
  assert.equal(swarm.batches.glow.count, 1);
  near(swarm.batches.glow.matrices[12], 10.5, 'at the nose');
  assert.equal(swarm.batches.marks.blade.count, 1);
  still(swarm, [body({ pattern: 4, phase: 1, warn: 0.1 })], [], 2);
  const open = marksIn(swarm.batches.marks.jaws)[0].length;
  still(swarm, [body({ pattern: 4, phase: 4 })], [], 3);
  assert.ok(marksIn(swarm.batches.marks.jaws)[0].length < open);
  for (const [warn, lit] of [[0.1, 1], [0.5, 2], [0.9, 3]]) {
    still(swarm, [body({ pattern: 6, phase: 1, warn })], [], 4 + warn);
    assert.equal(swarm.batches.marks.disc.count, lit);
    assert.ok(marksIn(swarm.batches.marks.disc).every((m) => m.x < -10), 'astern');
  }
  swarm.dispose();
});

test('a new warning does not blend with the end of the last one', () => {
  const swarm = make();
  two(swarm, [body({ pattern: 7, phase: 3, warn: 0, tx: 900, reach: 50 })], [body({ pattern: 7, phase: 1, warn: 0.02, reach: 50 })], { alpha: 0.5 });
  near(marksIn(swarm.batches.marks.disc)[0].length, 1, 'newest tick');
  swarm.dispose();
});

test('100 bodies warning at once lose no mark, and shots split by side and run back along their path', () => {
  const rows = Array.from({ length: 100 }, (_, slot) => body({ slot, pattern: 1 + (slot % 7), phase: 1, warn: 0.8, tx: 100, reach: 30 }));
  const swarm = make();
  swarm.update({ slotA: tickOf(1, rows), slotB: tickOf(1.1, rows, [shot({ x: 10, vx: 100 }), shot({ x: 10, vx: -100, team: 0 })]), alpha: 0.5 }, ORIGIN);
  assert.equal(swarm.stats.droppedMarks, 0);
  assert.ok(swarm.stats.marks > 100);
  const [cool, warm] = swarm.batches.bolts;
  assert.equal(cool.count, 1); assert.equal(warm.count, 1);
  const length = Math.hypot(...column(warm, 0, 0));
  near(warm.matrices[12], 5 - length * 0.3, 'half a tick back, tail behind');
  swarm.dispose();
});

test('a Swarm run draws each hull at its sheet scale; marks and Adventure keep the true radius', () => {
  const swarm = make();
  const tick = tickOf(1, [body({ skin: LIGHT_SKIN.lancer }), body({ slot: 1, skin: LIGHT_SKIN.dart })]);
  const lengths = () => [of(swarm, 'lancer'), of(swarm, 'dart')].map((batch) => Math.hypot(...column(batch, 0, 0)));
  swarm.update({ slotA: tick, slotB: tick, alpha: 1 }, ORIGIN, true);
  lengths().forEach((got, i) => near(got, [13, 8][i], 'swarm'));
  swarm.update({ slotA: tick, slotB: tick, alpha: 1 }, ORIGIN, false);
  lengths().forEach((got) => near(got, 10, 'adventure'));
  swarm.dispose();
});

test('a tumble that settles across half a turn does not snap, and a later one starts from the heading', () => {
  const swarm = make(), batch = () => of(swarm, 'wasp');
  const pose = () => [0, 1, 2].flatMap((c) => column(batch(), 0, c).map((v) => v / 10));
  let time = 1, last = null;
  const frame = (turned, tumble) => {
    still(swarm, [body({ flags: tumble > 0 ? 1024 : 0, turned, tumble })], [], (time += 1 / 60));
    const now = pose();
    if (last) assert.ok(Math.max(...now.map((v, i) => Math.abs(v - last[i]))) < 0.35, `jump at turned ${turned} tumble ${tumble}`);
    last = now;
  };
  // Starts at an angle left over from an earlier tumble, spins past half a turn, then settles.
  for (let n = 0; n <= 60; n++) frame((0.7 + n * 0.01) % 1, 1);
  for (let n = 1; n <= 25; n++) frame((1.3 + n * 0.005) % 1, 0.25 - n / 100);
  near(column(batch(), 0, 0)[0], 10, 'back on its heading');
  frame(0.425, 1);
  near(column(batch(), 0, 0)[0], 10, 'a new tumble begins where the hull is');
  swarm.dispose();
});

// The renderer's side of it.
function rendererSide({ compile }) {
  const warnings = [], warn = (key) => warnings.push(key);
  const owner = { scene: new THREE.Scene(), state: { mode: 'flight', settings: { gameplay: {} }, render: { compileObjectPipelines: compile } } };
  return { owner, warnings, warn };
}

test('a superseded Swarm warmup cannot empty the next launch or a live enemy batch', async t => {
  const swarm = make();
  t.after(() => swarm.dispose());
  function hold() {
    let release;
    const ready = new Promise(resolve => { release = resolve; });
    const done = swarm.warm(() => ready);
    return () => { release(); return done; };
  }
  const first = hold(), second = hold(), last = hold();
  await first();
  assert.ok(swarm.meshes().every(mesh => mesh.count === 1 && mesh.visible));
  await last();
  still(swarm, [body()]);
  const wasp = of(swarm, 'wasp').mesh;
  assert.equal(wasp.count, 1);
  await second();
  assert.equal(wasp.count, 1);
  assert.equal(wasp.visible, true);
});

test('a retired loading screen cannot start a wreck upload on a replacement renderer', async t => {
  let ready;
  const firstUpload = new Promise(resolve => { ready = resolve; });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const { owner, warnings, warn } = rendererSide({ compile() { ready(); return pending; } });
  owner.state.mode = 'loading';
  owner.state.run = { kind: 'survival' };
  const warm = warmLightSwarmBehindShell(owner, undefined, warn);
  await firstUpload;
  t.after(() => owner._lightSwarm.dispose());
  const late = [];
  owner.state.render = { compileObjectPipelines: mesh => late.push(mesh.name) };
  release();
  await warm;
  assert.deepEqual(late, []);
  assert.deepEqual(warnings, []);
});

test('renderer: a mesh refused in flight is a warning, never an unhandled rejection', async () => {
  const unheard = [];
  const hear = (reason) => unheard.push(reason);
  process.on('unhandledRejection', hear);
  const { owner, warnings, warn } = rendererSide({ compile: () => Promise.reject(new Error('empty carrier')) });
  ensureLightSwarm(owner, warn);
  await new Promise((done) => setTimeout(done, 20));
  process.off('unhandledRejection', hear);
  assert.equal(unheard.length, 0);
  assert.ok(warnings.includes('light-swarm-compile-failed'));
  assert.equal(owner.state.render.lightSwarm, owner._lightSwarm);
});

test('a retired in-flight compile cannot use up the next swarm warning', async t => {
  let fail;
  const pending = new Promise((_, reject) => { fail = reject; });
  const { owner, warnings, warn } = rendererSide({ compile: () => pending });
  const old = ensureLightSwarm(owner, warn);
  t.after(() => old.dispose());
  owner._lightSwarm = null;
  owner.state.render = {};
  fail(new Error('retired carrier'));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(warnings, []);
});

test('renderer: the loading screen warms every mesh, and only when the big swarm is on', async () => {
  const seen = [];
  const { owner, warnings, warn } = rendererSide({ compile: async (mesh, options) => { assert.equal(options.openingRequired, true); seen.push(mesh.name); } });
  owner.state.mode = 'loading';
  await warmLightSwarmBehindShell(owner, undefined, warn);
  assert.equal(owner._lightSwarm, undefined, 'switch off: nothing built');
  owner.state.settings.gameplay.lightSwarm = true;
  await warmLightSwarmBehindShell(owner, undefined, warn);
  assert.deepEqual(warnings, []);
  // Every swarm mesh, and the one a grabbed wreck piece is drawn with.
  assert.equal(seen.length, owner._lightSwarm.meshes().length + 1);
  assert.ok(seen.includes('sf-light-grabbed-piece'));
  for (const name of LIGHT_SKIN_NAMES.filter(Boolean)) assert.ok(seen.includes(`sf-light-${name}`), name);
});

// Count a stable field, not milliseconds. The cache must also distinguish a
// slot whose arrays the reader has filled again from a fresh reader's slot.
function countedSlot(tick, copySeq) {
  let bodies = 0, shots = 0;
  tick.light = new Proxy(tick.light, { get(rows, key) {
    if (typeof key === 'string' && Number(key) % S === 7) bodies++;
    return rows[key];
  } });
  tick.lightShots = new Proxy(tick.lightShots, { get(rows, key) {
    if (typeof key === 'string' && Number(key) % SS === 0) shots++;
    return rows[key];
  } });
  return Object.assign(tick, { valid: true, copySeq, reads: () => [bodies, shots] });
}

test('camera, HUD and swarm share one mood census and reuse only matching private samples', t => {
  const swarm = make();
  t.after(() => swarm.dispose());
  const pilot = { pos: { x: 0, z: 0 }, radius: 12 };
  const rows = Array.from({ length: 500 }, (_, slot) => body({ slot, x: slot + 2 }));
  const sample = countedSlot(tickOf(1, rows, Array.from({ length: 100 }, () => shot())), 1);
  const pair = { slotA: sample, slotB: sample, alpha: 1 };
  const state = { render: {}, entities: new Map([[1, pilot]]), playerId: 1 };
  const owner = { state, _lightSwarm: swarm, _snapshotFence: { pair } };
  function present() { readFrameCrowd(owner); drawLightSwarm(owner, assert.fail); }
  present();
  assert.deepEqual(sample.reads(), [1000, 100], 'one HUD pass and one body pass, no separate mood walk');
  const crowd = state.render.lightCrowd;
  assert.equal(crowd.nearest, 2);
  present();
  assert.deepEqual(sample.reads(), [1000, 100], 'a held picture touches no row or shot');
  pilot.pos.x++;
  present();
  assert.equal(crowd.nearest, 1);
  pilot.radius++;
  present();
  crowd.view.left = 120;
  present();
  assert.deepEqual(sample.reads(), [2500, 100], 'pilot and view changes re-evaluate only the HUD');
  sample.light[2] = 3;
  sample.copySeq += 8;
  present();
  assert.equal(crowd.nearest, 2);
  assert.equal(swarm.batches.bodies[1].matrices[12], 3);
  assert.deepEqual(sample.reads(), [3500, 200]);
  const next = countedSlot(tickOf(1, [body({ x: 14 })]), sample.copySeq);
  pair.slotA = pair.slotB = next;
  present();
  assert.equal(crowd.total, 1);
  assert.equal(swarm.batches.bodies[1].matrices[12], 14, 'reader replacement can restart the same sequence');
  pair.slotA = pair.slotB = null;
  present();
  assert.equal(crowd.total + swarm.stats.bodies, 0);
  pair.slotA = pair.slotB = next;
  present();
  assert.deepEqual(next.reads(), [4, 0], 'a cleared picture must repopulate both views');
});

test('the shared census preserves the sharpest mood across all rows and never colors a later sample', t => {
  const swarm = make();
  t.after(() => swarm.dispose());
  const skin = LIGHT_SKIN['brood:charger'];
  const rows = [body({ skin, flags: 3 << 14 }), body({ slot: 1, flags: 2 << 14 }), body({ slot: 2, kind: 2, flags: 1 << 14 })];
  const sample = countedSlot(tickOf(1, rows), 1), pair = { slotB: sample };
  const state = { render: {}, playerId: 7, entities: new Map([[7, { pos: ORIGIN }]]) };
  const owner = { state, _lightSwarm: swarm, _snapshotFence: { pair } };
  const tint = () => swarm.batches.bodies[skin].colors.slice(0, 3);
  still(swarm, [body({ skin, flags: 1 << 14 })]);
  const panic = tint();
  still(swarm, [body({ skin, flags: 3 << 14 })]);
  const grief = tint();
  assert.notDeepEqual(panic, grief);
  readFrameCrowd(owner);
  drawLightSwarm(owner, assert.fail);
  assert.deepEqual(tint(), panic, 'a piece still contributes to the pack mood');
  sample.lightCount = 1;
  sample.copySeq++;
  drawLightSwarm(owner, assert.fail);
  assert.deepEqual(tint(), grief, 'no HUD reading for this tick');
});

test('the draw key includes both samples, blend, rebase, motion policy and carrier lifetime', async t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  const a = countedSlot(tickOf(1, [body()]), 1);
  const b = countedSlot(tickOf(1.05, [body({ x: 8 })]), 2);
  const pair = { slotA: a, slotB: b, alpha: .25 };
  const origin = { ...ORIGIN };
  const draw = (...options) => {
    assert.equal(swarm.update(pair, origin, ...options), true);
    return swarm.batches.bodies[1].matrices[12];
  };
  assert.equal(draw(), 2);
  const reads = b.reads();
  assert.equal(draw(), 2);
  assert.deepEqual(b.reads(), reads);
  pair.alpha = .75;
  assert.equal(draw(), 6);
  a.light[2] = 4; a.copySeq++;
  assert.equal(draw(), 7);
  origin.x = 1;
  assert.equal(draw(), 6);
  pair.alpha = 1;
  assert.equal(draw(), 7);
  const atEnd = b.reads();
  pair.alpha = 1.2;
  draw();
  assert.deepEqual(b.reads(), atEnd, 'the renderer clamps overrun to the newer tick');
  draw(true);
  const scaled = b.reads()[0];
  assert.ok(scaled > atEnd[0]);
  draw(true, true);
  assert.ok(b.reads()[0] > scaled);
  swarm.setHulls(bytes);
  assert.equal(draw(true, true), 7);
  await swarm.warm(async () => {});
  assert.equal(swarm.batches.bodies[1].mesh.count, 0);
  assert.equal(draw(true, true), 7);
  assert.equal(swarm.batches.bodies[1].mesh.count, 1);
  b.valid = false;
  b.light[2] = 12;
  assert.equal(draw(true, true), 11, 'an unvalidated slot never takes the reuse path');
});

test('a body outside the picture is not drawn, but its warning still is, and it comes back as it was', () => {
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 2000);
  camera.position.set(0, 200, 0);
  camera.up.set(0, 0, -1);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const rows = [body({ slot: 1, x: 0 }), body({ slot: 2, x: 900, phase: 1, pattern: 1, tx: 20, warn: 0.5 })];
  const t = countedSlot(tickOf(1, rows), 1);
  const swarm = make();
  const draw = (cam) => swarm.update({ slotA: t, slotB: t, alpha: 1 }, ORIGIN, false, false, cam);
  draw(null);
  const all = swarm.stats.bodies, marks = swarm.stats.marks;
  assert.equal(all, 2);
  assert.ok(marks > 0, 'the far one is winding up');
  draw(camera);
  assert.deepEqual([swarm.stats.bodies, swarm.stats.unseen, swarm.stats.marks], [1, 1, marks]);
  const reads = t.reads();
  draw(camera);
  assert.deepEqual(t.reads(), reads);
  camera.position.x = 900;
  camera.updateMatrixWorld();
  draw(camera);
  assert.ok(t.reads()[0] > reads[0], 'a moving camera still reculls a held tick');
  assert.deepEqual([swarm.stats.bodies, swarm.stats.unseen], [1, 1]);
  swarm.dispose();
});

// One pass is the same picture as two only while no instance shows a second face to a ray: every triangle of every
// see-through batch stays level and wound upward, whatever it is turned or stretched to.
test('every see-through batch is level sheets wound upward, so one pass draws them', () => {
  const swarm = make();
  const headings = [[1, 0], [0, 1], [-1, 0], [0.6, -0.8]];
  const rows = (step) => headings.map(([hx, hz], slot) => body({ slot, hx, hz, x: slot * 80 + hx * step * 4, z: hz * step * 4,
    thrust: 1, burn: 0.7, flags: 2048 | 8192, pattern: 2, phase: 1, warn: 0.5, tx: 40, tz: 25 }));
  const shots = [0, 1].flatMap((team) => headings.map(([hx, hz]) => shot({ vx: hx * 200, vz: hz * 200, team })));
  for (let step = 0; step < 8; step++) {
    swarm.update({ slotA: tickOf(1 + step / 20, rows(step), shots), slotB: tickOf(1.05 + step / 20, rows(step + 1), shots), alpha: 0.5 }, ORIGIN);
  }
  const { glow, trails, bolts, marks } = swarm.batches;
  const corner = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  for (const batch of [glow, trails, ...bolts, ...Object.values(marks)]) {
    const { mesh } = batch, position = mesh.geometry.getAttribute('position');
    assert.equal(mesh.material.forceSinglePass, true, mesh.name);
    if (batch === glow || batch === trails || bolts.includes(batch)) assert.ok(batch.count > 0, `${mesh.name} drawn`);
    for (let i = 0; i < batch.count; i++) {
      mesh.getMatrixAt(i, matrix);
      for (let v = 0; v < position.count; v += 3) {
        for (const [n, out] of [a, b, c].entries()) out.copy(corner.fromBufferAttribute(position, v + n).applyMatrix4(matrix));
        assert.ok(Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.y - c.y) < 1e-6, `${mesh.name} level`);
        assert.ok(b.sub(a).cross(c.sub(a)).y > 0, `${mesh.name} faces up`);
      }
    }
  }
  swarm.dispose();
});
