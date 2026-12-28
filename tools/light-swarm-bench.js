// The light swarm at play size, fed by the real wasm step through the real render table. Serve the repo with
// `node server.js` and open /tools/light-swarm-bench.html (?n=500&arcs for the photo of a full crowd with wakes and screen arcs). Keys: space freeze, 1 100 2 300 3 500 4 1000 bodies,
// wheel distance, a the choir screen's held arcs (the hairline boundary sheet).
// The lights and bloom here are stand-ins: judge shapes, marks and life, then confirm colour in the game.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createBattleCore } from '../src/core/battle/battleCore.js';
import * as L from '../src/core/battle/battleLayout.js';
import {
  createRenderTable, createRenderTableWriter, createRenderTableReader, fillLightPicture,
  RENDER_LIGHT_STRIDE, RENDER_LIGHT_SHOT_STRIDE,
} from '../src/core/renderTable.js';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { ensureLightHullBytes } from '../src/render/lightHulls.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { ForceSheetField, sheetSpec, SHEET_KIND } from '../src/render/vfx/kit/forceSheets.js';

const note = document.getElementById('note');
const fail = (text) => { note.textContent = text; throw new Error(text); };
if (L.P_W !== RENDER_LIGHT_STRIDE || L.PS_W !== RENDER_LIGHT_SHOT_STRIDE) {
  fail(`src/core/battle has picture rows ${L.P_W}/${L.PS_W}, the page reads ${RENDER_LIGHT_STRIDE}/${RENDER_LIGHT_SHOT_STRIDE}.\nRebuild it with node scripts/engine/build-battle.mjs.`);
}
const module = await WebAssembly.compile(await (await fetch('../src/core/battle/battle.wasm', { cache: 'no-store' })).arrayBuffer());
const world = createBattleCore(module);

// Stand-in kind rows until lightKinds.js has landed: one per attack pattern, with a piece and a mine.
const base = { HULL: 16, SPEED: 90, ACCEL: 96, TURN: 2.4, MASS: 16, RADIUS: 12, RING: 120, ORBIT: 0.6, GAP: 1.2, RANGE: 260, WINDUP: 1.4, STRIKE: 0.5,
  RECOVER: 0.8, COOLDOWN: 2.4, DAMAGE: 1, SHOTSPEED: 240, SHOTLIFE: 1, SHOTS: 3, PUSH: 0, CRASHSPEED: 90, CRASHHURT: 0.02, BURNS: 1, PIECES: 2,
  PIECEKIND: 9, MINEKIND: 10, SHOTR: 2.5, BOUNCE: 0.3, DASHSPEED: 220, DRAG: 0.4 };
const KINDS = {
  1: { ...base, PATTERN: L.P_GUN, SKIN: LIGHT_SKIN.wasp, RADIUS: 12 },
  2: { ...base, PATTERN: L.P_RAM, SKIN: LIGHT_SKIN.reaver, RADIUS: 18, RING: 170, STRIKE: 0.8 },
  3: { ...base, PATTERN: L.P_SPIT, SKIN: LIGHT_SKIN.choir, RING: 200, BLAST: 30, SHOTS: 1, SHOTSPEED: 150 },
  4: { ...base, PATTERN: L.P_LATCH, SKIN: LIGHT_SKIN.tug, RADIUS: 14, RING: 10 },
  5: { ...base, PATTERN: L.P_SNIPE, SKIN: LIGHT_SKIN.lancer, RADIUS: 14, RING: 230, RANGE: 380, WINDUP: 2, SHOTSPEED: 600, SHOTS: 1 },
  6: { ...base, PATTERN: L.P_MINES, SKIN: LIGHT_SKIN.jackal, RADIUS: 16, RING: 190, SHOTS: 2 },
  7: { ...base, PATTERN: L.P_DETONATE, SKIN: LIGHT_SKIN.dart, RADIUS: 10, RING: 80, RANGE: 140, BLAST: 70, DASHSPEED: 60 },
  8: { ...base, PATTERN: L.P_GUN, SKIN: LIGHT_SKIN.corsair, RADIUS: 18 },
  9: { HULL: 12, MASS: 4, RADIUS: 6, LIFE: 6, CRASHSPEED: 120, BOUNCE: 0.5, DRAG: 0.15, SKIN: LIGHT_SKIN.piece0, BURNS: 0.5 },
  10: { HULL: 4, MASS: 6, RADIUS: 5, LIFE: 20, COOLDOWN: 1, BLAST: 45, RANGE: 45, WINDUP: 1, SKIN: LIGHT_SKIN.mine, DRAG: 2 },
  11: { ...base, PATTERN: L.P_GUN, SKIN: LIGHT_SKIN.ghost, RADIUS: 13 },
};
const PICK = [1, 1, 1, 2, 3, 4, 5, 6, 7, 8, 11];
let want = Number(new URLSearchParams(location.search).get('n')) || 300, serial = 0;
const spawn = () => {
  const a = Math.random() * Math.PI * 2, d = 50 + Math.random() * 230;
  world.call.spawn(PICK[serial++ % PICK.length], L.ENEMY, Math.cos(a) * d * 1.5, Math.sin(a) * d * 0.85, 0, 0, 1, 0);
};
function restart() {
  world.call.reset(7);
  for (const [row, numbers] of Object.entries(KINDS)) for (const [name, value] of Object.entries(numbers)) world.k[row * L.K_W + L[`K_${name}`]] = value;
  const f = world.f;
  f[L.F_DT] = 1 / 60; f[L.F_GX] = f[L.F_GZ] = -L.CELL * world.caps.cols / 2; f[L.F_HUNT] = 1; f[L.F_AIMR] = 12;
  f[L.F_BOWL] = 26; f[L.F_TUMBLE] = 1.2; f[L.F_SHOVE] = 46; f[L.F_SPREAD] = 90; f[L.F_UNCAUSEDMAX] = 0.15; f[L.F_BLEED] = 420;
  Object.assign(f, { [L.F_FIRESECONDS]: 2, [L.F_FIREHEAT]: 8, [L.F_FIREEDGE]: 30, [L.F_FIREBEAT]: 0.1, [L.F_FIREWAIT]: 0.4, [L.F_FIREASH]: 6, [L.F_FIRETICK]: 0.5 });
  f[L.F_MINX] = -420; f[L.F_MAXX] = 420; f[L.F_MINZ] = -250; f[L.F_MAXZ] = 250;
  world.h[L.H_ON] = 1;
  world.out.O_R[0] = 12; world.out.O_INVM[0] = 1 / 40; world.out.O_KIND[0] = 1; world.out.O_RAM[0] = 0;
  for (let i = 0; i < want; i++) spawn();
}
restart();

// Keep the scene full of what has to be judged: warnings of every pattern, fires, tumbles, frost, shields.
function stage(tick) {
  const { body, mark } = world;
  let enemies = 0;
  for (let i = 0; i < world.h[L.H_BHIGH]; i++) {
    if (mark.CLASS[i] !== L.ENEMY) continue;
    enemies++;
    body.HULL[i] = Math.max(body.HULL[i], body.HULLMAX[i] * 0.5);
    if ((i + tick) % 97 === 0 && mark.PHASE[i] === L.IDLE) body.COOL[i] = 0;
    if ((i * 7 + tick) % 1900 === 0) { body.BURN[i] = 1.5; body.HEAT[i] = 8; }
    if ((i * 11 + tick) % 1700 === 0) { body.TUMBLE[i] = 2; body.SPIN[i] = 0.7; }
    if ((i * 13 + tick) % 2300 === 0) body.COLD[i] = 1;
    if (i % 29 === 0) body.SHIELD[i] = 4;
    if (i % 41 === 0) mark.FLAGS[i] |= L.FLAG_SHIELDED;
    if ((i * 17 + tick) % 900 === 0) body.HULL[i] = body.HULLMAX[i] * 0.55; // a visible hit
  }
  while (enemies++ < want) spawn();
}

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.enabled = true;
renderer.setClearColor(0x060912, 1);
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x060912, 700, 1600);
scene.add(new THREE.HemisphereLight(0x8fa8d0, 0x10131c, 1.4));
const sun = new THREE.DirectionalLight(0xfff0dc, 2.2);
sun.position.set(-220, 400, 140);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -450, right: 450, top: 300, bottom: -300, near: 50, far: 900 });
scene.add(sun);
const deck = new THREE.Mesh(new THREE.PlaneGeometry(900, 560).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x141a26, roughness: 0.9 }));
deck.position.y = -14;
deck.receiveShadow = true;
scene.add(deck);
// The pilot: the blue pointer, at the spot the swarm hunts.
const pointer = new THREE.Mesh(new THREE.ConeGeometry(7, 22, 3).rotateZ(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x3fb4ff }));
scene.add(pointer);

const swarm = createLightSwarm(scene, { hullBytes: await ensureLightHullBytes() });
// Three posts of the choir screen, as powerFx holds them: radius 28, orange, three short arcs each.
const sheets = new ForceSheetField(scene);
let arcsOn = new URLSearchParams(location.search).has('arcs');
const arc = Object.assign(sheetSpec(), { y0: 1.2, p2: 28, p3: 0.59, life: -1, w0: 2.2, height: 0, bow: 0,
  r0: 3, g0: 1.15, b0: 0.65, r1: 3, g1: 1.15, b1: 0.65, matter: 0, alpha: 0.9, seed: 0, speed: 0, ease: 0,
  kind: SHEET_KIND.BOUNDARY_ARC });
function holdArcs(time) {
  sheets.beginSustained();
  if (arcsOn) {
    for (const x of [-90, 0, 90]) {
      for (let i = 0; i < 3; i++) {
        arc.x0 = x; arc.z0 = 45; arc.birth = time;
        arc.p1 = -Math.PI / 2 + (i - 1) * 0.82 - arc.p3 / 2;
        sheets.emitSustained(arc);
      }
    }
  }
  sheets.update(time);
}
const camera = new THREE.PerspectiveCamera(50, 1, 1, 4000);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.55, 0.35, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let distance = 200; // the Swarm camera near enemies (SWARM_ZOOM.near)
function aim() {
  const tilt = THREE.MathUtils.degToRad(74); // the game's overhead tilt
  camera.position.set(0, distance * Math.sin(tilt), -distance * Math.cos(tilt)); // camera.js's side
  camera.lookAt(0, 0, 0);
}
function fit() {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener('resize', fit);
addEventListener('wheel', (event) => { distance = Math.max(120, Math.min(900, distance + Math.sign(event.deltaY) * 20)); aim(); });
let frozen = false;
addEventListener('keydown', (event) => {
  if (event.key === ' ') frozen = !frozen;
  if (event.key === 'a') arcsOn = !arcsOn;
  const n = { 1: 100, 2: 300, 3: 500, 4: 1000 }[event.key];
  if (n) { want = n; restart(); }
});
aim();
fit();

const table = createRenderTable({ capacity: 4, shared: false });
const writer = createRenderTableWriter(table, { groups: { light: fillLightPicture } });
const reader = createRenderTableReader(table);
const state = { tick: 0, simTime: 0, playerId: 1, entities: new Map(), battle: { world, originX: 0, originZ: 0 } };
const pair = {};
const STEPS = ['begin', 'grid', 'think', 'attack', 'zones', 'collide', 'move', 'shots', 'status', 'reap', 'grid'];
let owed = 0, last = performance.now(), cost = 0;
function step() {
  state.tick++;
  state.simTime = state.tick / 60;
  const a = state.simTime * 0.4, o = world.out, f = world.f;
  o.O_X[0] = f[L.F_AIMX] = Math.cos(a) * 60;
  o.O_Z[0] = f[L.F_AIMZ] = Math.sin(a) * 40;
  o.O_VX[0] = f[L.F_AIMVX] = -Math.sin(a) * 24;
  o.O_VZ[0] = f[L.F_AIMVZ] = Math.cos(a) * 16;
  stage(state.tick);
  for (const name of STEPS) world.call[name]();
  world.drain(() => {});
  writer.writeTick(state, state.tick, state.simTime, 0);
}
step();
step();
renderer.setAnimationLoop(() => {
  const now = performance.now();
  if (!frozen) owed = Math.min(owed + (now - last) / 1000, 0.1);
  last = now;
  while (owed >= 1 / 60) { step(); owed -= 1 / 60; }
  reader.bracket(state.simTime - 1 / 60 + owed, pair);
  const t0 = performance.now();
  swarm.update(pair, { x: 0, z: 0 }, true);
  cost = cost * 0.95 + (performance.now() - t0) * 0.05;
  pointer.position.set(world.out.O_X[0], 0.6, world.out.O_Z[0]);
  holdArcs(state.simTime);
  composer.render();
  const s = swarm.stats;
  globalThis.__swarmBench = { ...s, cost, calls: renderer.info.render.calls, frames: (globalThis.__swarmBench?.frames || 0) + 1 };
  note.textContent = `bodies ${s.bodies}  marks ${s.marks}  glows ${s.glows}  trails ${s.trails}  shots ${s.shots}  dropped ${s.droppedBodies + s.droppedMarks}\n`
    + `page update ${cost.toFixed(2)} ms  distance ${distance}  [space] freeze  [1-4] crowd  [a] screen arcs`;
});
