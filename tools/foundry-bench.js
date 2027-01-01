// The staged Foundry's own set, light, camera angle and bloom, with no game behind them. scripts/foundry-bench.mjs takes the
// pictures; by hand, serve the repo with `node server.js` and open /tools/foundry-bench.html?view=fuel-live.
// Walls, train, crane and bodies stand where the real rules put them (foundry-bench-states.json, recorded from a played
// journey). Every view replays that record from the start, so moving parts are caught at the same instant each time.
import * as THREE from 'three';
import { ADAPTIVE_QUALITY_TIERS, applyQualityPreset, chooseFirstRunPreset, detectGpu, poolCoverBudgetForPreset } from '../src/core/videoSettingsDefaults.js';
import { defaultSettings } from '../src/core/defaultSettings.js';
import { OVERHEAD_TILT_DEG } from '../src/data/cameraFraming.js';
import { FOUNDRY_LIGHT, resolveLookLighting, resolveLookMoodId, resolveLookPost } from '../src/data/lookMoods.js';
import { loadModelTruthCensus } from '../src/data/modelTruth.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { createFoundrySet } from '../src/render/arenaSets/foundrySet.js';
import { createInstancedSpriteBuckets, flipbookSheetTexture } from '../src/render/combat/instancedSpritePool.js';
import { arenaFloorShadowY } from '../src/render/contactShadowReceivers.js';
import { createFloorMarksSystem } from '../src/render/floorMarks.js';
import { loadFoundryIblTexture } from '../src/render/foundryEnvironment.js';
import { HeroRig } from '../src/render/heroRig.js';
import { requestAuthoredUpgrade } from '../src/render/load/warmShared.js';
import { beginLookMood, foundryLookProfile, updateLook } from '../src/render/look.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';
import { flightProgramFactory } from '../src/render/programTable.js';
import { reflectionTarget } from '../src/render/reflectionAtlas.js';
import { createSectorPostTransition, rendererSectorPost } from '../src/render/rendererSectorPost.js';
import { preloadRockSurfaceLibrary } from '../src/render/rockSurfaceLibrary.js';
import { preloadRockTriplanarLibrary } from '../src/render/rockTriplanar.js';
import { advanceSectorPalette, createSectorPaletteRig, mountSectorLights, retargetSectorPalette } from '../src/render/sectorPaletteRig.js';
import { SWARM_ZOOM } from '../src/render/tabletopPolicy.js';
import { createGpuParticlePool } from '../src/render/vfx/gpuParticlePool.js';
import { installHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { createVisualFactory, setEnvMapForShips } from '../src/render/visualFactory.js';
import { preloadAuthoredPartLibrary, publishPreparedAuthoredBoundary } from '../src/render/partsLibrary.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

const W = 1280, H = 720, DT = 1 / 60;
/** What the game shows here and this page does not, or shows differently. The script prints it with every run. */
export const STAND_INS = [
  'no enemy ships, shots, explosions, ropes, HUD or speech',
  'the camera has the game\'s tilt, lens and distances, but looks at the place named in the view, not where the chase camera would lead',
  'the pilot hovers level: no bank, no engine plume',
  'rocks, crates and wrecks are drawn one by one, not through the instanced pools; far detail levels are not chosen',
  'the induction crucible and other hazard props do not run their own effects',
];
/**
 * `at`: the recorded moments, one picture each (more than one makes a strip); `t` moves them by seconds.
 * `look`: the middle of the picture in the hall's own coordinates (+x is left, +z is up). `zoom`: the play distance.
 */
const { rest, near, open } = SWARM_ZOOM;
export const VIEWS = {
  'hall-start': { at: ['01-hall-start'], look: [-20, 290], zoom: near },
  'fuel-asleep': { at: ['02-fuel-asleep'], look: [-540, 780], zoom: near },
  'fuel-live': { at: ['03-fuel-live'], look: [-540, 780], zoom: near },
  'fuel-breaks': { at: ['04-fuel-a', '05-fuel-b', '06-fuel-c', 'r3-fuel-falls-1'], look: [-560, 785], zoom: open, closer: [-630, 785] },
  'fuel-open': { at: ['r3-fuel-falls-3'], look: [-560, 785], zoom: open, closer: [-630, 785] },
  'train-berth': { at: ['r1-berth'], look: [-1100, 790], zoom: near, closer: [-1160, 800] },
  'door-3-straps': { at: ['08-door-3-straps'], look: [-1070, 785], zoom: near, closer: [-1140, 800] },
  'door-2-straps': { at: ['09-door-2-straps'], look: [-1070, 785], zoom: near, closer: [-1140, 800] },
  'door-1-strap': { at: ['10-door-1-strap'], look: [-1070, 785], zoom: near, closer: [-1140, 800] },
  'door-falls': { at: ['11-door-falls-a', '12-door-falls-b', '13-door-falls-c', 'r4-lamp-flare-1'], look: [-1070, 785], zoom: open, closer: [-1140, 800] },
  'white-deck': { at: ['14-lamp-through-gap'], look: [-1010, 770], zoom: near, closer: [-1130, 800] },
  'train-out': { at: ['r4-train-out-1', 'r4-train-out-2', 'r4-train-out-3', 'r4-train-out-4'], look: [-1010, 780], zoom: open, closer: [-1080, 795] },
  'gate-lamp': { at: ['r1-lamp-2'], look: [-215, 380], zoom: near, closer: [-256, 360] },
  'hot-loads': { at: ['r4-hot-load'], look: [190, 280], zoom: near, closer: [170, 280], beside: true },
  'cab-red': { at: ['r4-cab-red'], look: [120, 450], zoom: near, closer: [52, 470] },
  'cab-blue': { at: ['r4-cab-blue'], look: [120, 450], zoom: near, closer: [52, 470] },
  // The Gravity Core at its berth, and where a load has since knocked it, turned and under the other light.
  'gravity-core': { at: ['r4-cab-red'], look: [165, 414], zoom: near },
  'gravity-core-knocked': { at: ['r4-wedge'], look: [82, 387], zoom: near },
  'near-drop': { at: ['r4-second-load-3'], look: [190, 490], zoom: near, closer: [150, 500] },
  'room-pads': { at: ['r4-pads'], look: [-1350, 690], zoom: near, closer: [-1350, 645] },
  'shutter-open': { at: ['r4-shutter-down-1'], t: -0.4, look: [-1410, 780], zoom: near, closer: [-1490, 800] },
  'shutter-falls': { at: ['r4-shutter-down-1', 'r4-shutter-down-2', 'r4-shutter-down-3', 'r4-shutter-down-4'], look: [-1410, 780], zoom: near, closer: [-1490, 800] },
  'shutter-shut': { at: ['r4-room'], look: [-1410, 780], zoom: near, closer: [-1490, 800] },
  'shutter-lifts': { at: ['r4-shutter-up-1', 'r4-shutter-up-2', 'r4-shutter-up-3', 'r4-shutter-up-4'], look: [-1450, 790], zoom: near, closer: [-1490, 800] },
  'dead-door': { at: ['r4-retired-door'], look: [-1215, 620], zoom: near, closer: [-1174, 600] },
  // Two models no other GitHub picture reaches, on the open deck beside the Hornet.
  visitors: { at: ['01-hall-start'], look: [20, 280], zoom: near, closer: [42, 268],
    guests: [['salvage-cutter', 58, 296, -2.4, 0], ['lane-signal', 26, 236, -1.1, 0]] },
};
/** Models that are not part of the hall. A view stands them where it wants them: [name, x, z, turn, height]. */
const GUESTS = {
  'salvage-cutter': { id: 9001, type: 'ship', radius: 14, mass: 40, data: { defId: 'ship_mule', trafficRole: 'salvor' } },
  // Without the story prop mark an fx body gets no model at all.
  'lane-signal': { id: 9002, type: 'fx', radius: 8, mass: 40, data: { parentType: 'story_prop', placeId: 'place_traffic_signal', everydaySpaceKit: true } },
};
/** The second picture of every view: nearer than play ever is (play rests at 160), to see what a thing is made of. */
const CLOSER = 105;

const note = document.getElementById('note');
const bench = globalThis.__foundryBench = { ready: false, error: null, names: Object.keys(VIEWS), standIns: STAND_INS, models: { done: 0, all: 0 }, shoot };
// The visual factory resolves each recorded body against the model census synchronously.
const [S] = await Promise.all([
  fetch(new URL('./foundry-bench-states.json', import.meta.url), { cache: 'no-store' }).then(response => response.json()),
  loadModelTruthCensus(),
]);
Object.assign(S.specs, GUESTS);
const asked = new URLSearchParams(location.search), wanted = (asked.get('view') ?? '').split(',').filter(Boolean);
for (const name of wanted) if (!VIEWS[name]) throw new Error(`No view called ${name}. There are: ${bench.names.join(', ')}`);

// ---- the renderer, as the game sets it up ----
const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.spacefaceProgramFactory = flightProgramFactory;
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.setClearColor(0x060912, 1);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const found = detectGpu(renderer), settings = defaultSettings();
// Without a graphics chip (GitHub draws on the processor) the game would step down to its emergency look. The hall is judged
// as a laptop with built-in graphics shows it, so it is set up as one: slower to draw, the same picture.
const gpu = found.software ? { ...found, software: false, tier: 'integrated' } : found;
/** Seconds a model may take. The models queue behind one another, and on the processor the whole queue takes minutes. */
const patience = () => (found.software ? Math.max(5_000, 270_000 - performance.now()) : 20_000);
const waited = (ms) => new Promise((done) => setTimeout(done, ms, { status: `waited ${Math.round(ms / 1000)} s` }));
applyQualityPreset(settings, chooseFirstRunPreset(gpu, navigator.hardwareConcurrency, navigator.deviceMemory));
bench.machine = { gpu: found.renderer, software: found.software, tier: gpu.tier, preset: settings.video.qualityPreset, known: Object.keys(ADAPTIVE_QUALITY_TIERS) };

const scene = new THREE.Scene();
scene.matrixWorldAutoUpdate = scene.matrixAutoUpdate = false;
const camera = new THREE.PerspectiveCamera(settings.video.fov || 50, W / H, 1, 14000);
scene.add(camera);
const bus = { on: () => () => {}, off() {}, emit() {} };
const state = {
  mode: 'loading', simTime: 0, settings, entities: new Map(), entityList: [], playerId: 1, player: {}, ui: {},
  camera: { tilt: OVERHEAD_TILT_DEG, zoom: near, focus: new THREE.Vector3() }, world: { currentSectorId: 'sector_helios_prime' },
  run: { kind: 'survival', arenaId: FOUNDRY_ARENA_ID, wave: 1 }, render: { gpu, renderer, camera, scene },
};
/** The hall stands at the middle of the drawn world, so that hall coordinates are the picture's too. */
const membrane = { origin: { x: S.hall.x, z: S.hall.z }, toLocal(p, out = {}) { out.x = p.x - S.hall.x; out.z = p.z - S.hall.z; return out; } };

const sector = SECTOR_BY_ID.sector_helios_prime ?? SECTOR_BY_ID.get?.('sector_helios_prime');
const lights = mountSectorLights(scene, sector.palette);
const heroRig = new HeroRig(scene);
const nocturne = new NocturneRuntime({ scene, renderer, state, gpu, bus });
state.render.nocturne = nocturne;
const rig = createSectorPaletteRig(scene, lights.ambient, lights.key, lights.rim, lights.fill, lights.hemisphere);
const look = foundryLookProfile(resolveSectorVisualProfile(sector)), lighting = resolveLookLighting(look), mood = resolveLookMoodId(look);
heroRig.setSectorRake(mood, lighting, 0);
beginLookMood(mood, 0);
retargetSectorPalette(rig, sector.palette, lighting, null, false);
advanceSectorPalette(rig, null, 60);
const { keyOffset } = FOUNDRY_LIGHT;
lights.key.position.set(keyOffset.x, keyOffset.y, keyOffset.z);

const environment = await loadFoundryIblTexture(THREE).catch(() => null);
const reflection = environment && reflectionTarget(THREE, environment, (texture) => renderer.initTexture(texture));
if (reflection) { scene.environment = reflection.texture; setEnvMapForShips(reflection.texture); }

// ---- the things in it ----
const sprites = createInstancedSpriteBuckets(scene, 4), smokeSheet = flipbookSheetTexture(sprites, 'smoke');
const particles = createGpuParticlePool(scene, {
  smokeSheet, smokeFlow: sprites.flip?.smoke.mesh.material.uniforms.uFlow.value ?? null, coverBudget: poolCoverBudgetForPreset(settings.video.qualityPreset),
});
const set = createFoundrySet(scene, { renderer, gpu, nocturne, shadows: settings.video.shadows !== false, stagedWalls: true });
set.anchorHall(S.hall);
const marks = createFloorMarksSystem(scene, { renderer });
marks.setLightDirectionField(set.lightDirectionField ?? null);
const factory = createVisualFactory({ renderer });
installVisualOverrides(factory, { directAuthoredMount: true });
installHazardTotemVisuals(factory);

const post = Object.assign({ state, renderer, _nocturne: nocturne, _foundrySet: set, _sectorPostTransition: createSectorPostTransition() }, rendererSectorPost);
post.setSectorPostProfile(resolveLookPost(look));
const graph = post._renderGraph = new SpaceRenderGraph(renderer, { enabled: true, renderScale: 1, ...post._worldGraphOptions() });
graph.setSize(W, H);
nocturne.attachPost(graph);
post._syncPostOptions(true);
bench.post = post._worldGraphOptions();
state.mode = 'flight';

await Promise.all([set.ready, preloadRockSurfaceLibrary(renderer), preloadRockTriplanarLibrary(renderer, { isCurrent: () => true })]);

// ---- the record ----
/** Where a body on a recorded path is at `t`, or null when it is not there. */
function onPath(path, t) {
  if (t < path[0][0] - 0.06 || t > path.at(-1)[0] + 0.06) return null;
  let i = path.findIndex((row) => row[0] > t);
  if (i < 0) return path.at(-1).slice(1);
  if (i === 0) return path[0].slice(1);
  const a = path[i - 1], b = path[i], f = (t - a[0]) / (b[0] - a[0]);
  return [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * f);
}
const bodies = new Map();
function body(key) {
  let found = bodies.get(key);
  if (!found) {
    const spec = S.specs[key];
    const entity = { ...spec, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, hull: 1, hullMax: 1, flags: {} };
    found = { entity, root: null };
    bodies.set(key, found);
  }
  return found;
}
/** The hall draws its own solids; only loose things need a body here. */
const drawn = (spec) => spec.type !== 'station' || !spec.data.foundryHallPiece;
const failed = bench.failedBodies = [];
/** The real model put on a body, by the same request the ship pictures in the menus make. */
async function upgrade(root) {
  for (let turn = 0; ; turn++) {
    const got = await Promise.race([requestAuthoredUpgrade(root, renderer, scene, {
      admissionVisible: true, overlapAuthoredPipelineCompile: false, yieldBetweenGpuStages: false,
      prepareAuthoredPipelines: (part) => { renderer.compile(part, camera, scene); return { ok: true }; },
    }), waited(patience())]);
    if (root.userData.authoredAssetState === 'authored-prepared') publishPreparedAuthoredBoundary(root);
    if (turn || [undefined, 'authored', 'procedural-settled'].includes(root.userData.authoredAssetState)) return got;
    const library = preloadAuthoredPartLibrary(renderer).catch(() => null);
    await (found.software ? Promise.race([library, waited(patience())]) : library);
  }
}
async function build(key) {
  const it = body(key);
  if (it.root || !drawn(it.entity)) return;
  bench.models.all++;
  try {
    it.root = factory.build(it.entity);
    it.entity.mesh = it.root;
    it.root.visible = false;
    scene.add(it.root);
    const got = await upgrade(it.root);
    const now = it.root.userData.authoredAssetState;
    if (now && now !== 'authored' && now !== 'procedural-settled') failed.push(`${key} ${it.entity.type} ${it.entity.data.propRole ?? it.entity.data.kind ?? ''}: ${now}, ${got?.status ?? ''}`);
  } catch (error) { failed.push(`${key} ${it.entity.type}: ${error.message}`); }
  bench.models.done++;
}
function pose(it, [x, z, rot, y], quat) {
  const { entity, root } = it;
  entity.pos.x = x + S.hall.x; entity.pos.z = z + S.hall.z; entity.pos.y = y; entity.rot = rot;
  if (!root) return;
  root.position.set(x, y, z);
  if (quat) root.quaternion.set(...quat); else root.rotation.set(0, -rot, 0);
}
const FEED = {
  'survivalArena:installed': (p) => set.installArenaToys(p.toySpecs, p.installedAtSim, p.foundryMachineStartedAt, p.fieldSpecs),
  'foundry:machineClock': (p) => (Number.isFinite(p.trapTellS) && Number.isFinite(p.machineStartedAt)
    ? set.trapMachineClock(p.startedAt, p.trapTellS, p.trapSurgeS, p.machineStartedAt, p.pressId) : set.startMachines(p.startedAt)),
  'audio:foundryPress': (p) => set.pressSpoke(p.id),
  'foundry:wall': (p) => set.changeInnerWall(p),
  'foundry:strap': (p) => set.snapDoorStrap(p),
  'freight:train': (p) => set.trainTold(p),
  'foundry:craneLoad': (p) => set.craneLoad(p),
  'foundry:craneWarning': (p) => set.warnCrane(p),
  'foundry:craneRelease': (p) => set.releaseCrane(p),
  'foundry:billetReclaimed': (p) => set.reclaimBillet(p),
  'run:wavePlanned': (p) => { state.run.wave = p.wave; set.updateTally(p.wave, p.plan.swarm.killTarget); },
};
let clock = 0, fed = 0;
const paths = Object.entries(S.paths), meshes = new Map(), records = [], options = { membrane, camera, motionReduce: false, flashReduce: false };
const marksContext = { active: true, floorY: arenaFloorShadowY(state) ?? -24, hallCenter: set.center, frameOrigin: membrane.origin, keyLightOffset: keyOffset, keyLight: lights.key, state, entityFrame: { records }, asteroidPool: null };
set.setInnerWalls(S.walls);

/** Everything told up to `t`, everybody where he was at `t`, and one frame of the set. At a recorded moment the loose things are there too. */
function step(t, moment = null) {
  const dt = Math.max(0, t - clock);
  clock = state.simTime = t;
  while (fed < S.events.length && S.events[fed].t <= t + 1e-6) { const { n, p } = S.events[fed++]; FEED[n](p); }
  for (const it of bodies.values()) if (it.root) it.root.visible = false;
  meshes.clear(); state.entities.clear(); records.length = state.entityList.length = 0;
  const show = (it, row, quat) => {
    pose(it, row, quat);
    const { entity, root } = it;
    state.entityList.push(entity); state.entities.set(entity.id, entity);
    if (root) { root.visible = true; root.updateMatrixWorld(true); meshes.set(entity.id, root); records.push({ entity, mesh: root, visible: true }); }
  };
  for (const [key, path] of paths) { const row = key === moment?.pilot[0] ? moment.pilot.slice(1) : onPath(path, t); if (row) show(body(key), row); }
  for (const [key, x, z, rot, y, quat] of moment?.bodies ?? []) show(body(key), [x, z, rot, y], quat);
  options.simTime = options.presentedTimeS = t;
  options.entities = state.entityList;
  set.installBanks(state.entityList, state.run.wave);
  set.tintBodies(records, null, scene);
  set.frame(dt, membrane, options);
  updateLook(dt, rig, state.camera.focus, membrane.origin, null, 1);
  advanceSectorPalette(rig, null, dt);
  heroRig.update(state, dt, membrane, meshes, set);
  nocturne.prepare(dt, camera, membrane, meshes, true, true);
  marksContext.shadowLift = set.shadowLift;
  marks.update(dt, marksContext);
  particles.advance(dt);
  particles.commit();
}
function aim([x, z], distance) {
  const tilt = THREE.MathUtils.degToRad(OVERHEAD_TILT_DEG);
  camera.position.set(x, distance * Math.sin(tilt), z - distance * Math.cos(tilt));
  camera.lookAt(x, 0, z);
  camera.updateMatrixWorld(true);
  Object.assign(state.camera, { zoom: distance, liveZoom: distance }); state.camera.focus.set(x, 0, z);
  particles.setCoverFrame?.(H / (2 * distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))), W * H);
}
const pilotAt = new THREE.Vector3();
function draw() {
  nocturne.flush(camera);
  updatePresentedSceneMatrices(scene);
  const pilot = meshes.get(state.playerId);
  set.applyStaticSectorVisibility(camera, pilot ? pilot.getWorldPosition(pilotAt) : null, meshes, state.player);
  renderer.setRenderTarget(null);
  graph.sceneTarget?.viewport?.set(0, 0, graph.sceneTarget.width, graph.sceneTarget.height);
  graph.render(scene, camera, { time: clock });
}

/** All the bodies one view needs, built and with their real models on. */
async function prepare(names) {
  const keys = new Set();
  for (const name of names) for (const at of VIEWS[name].at) {
    const { t, pilot, bodies: near } = S.views[at];
    keys.add(pilot[0]);
    for (const [key] of VIEWS[name].guests ?? []) keys.add(key);
    for (const [key] of near) keys.add(key);
    for (const [key, path] of paths) { const row = onPath(path, t); if (row && Math.hypot(row[0] - pilot[1], row[1] - pilot[2]) < 700) keys.add(key); }
  }
  if (names.some((name) => VIEWS[name].beside)) keys.add(orange());
  await Promise.all([...keys].map(build));
}
/** An ordinary load of an earlier round. No recorded moment has one beside a white-hot one. */
function orange() { return Object.keys(S.paths).find((key) => S.specs[key].data.propRole === 'billet' && !S.specs[key].data.burnsThrough); }

/** One view: a list of pictures `{ file, url, t }`. Views must be asked for in the order of their time. */
async function shoot(name) {
  const view = VIEWS[name], sheets = view.at.length > 1 ? [document.createElement('canvas'), document.createElement('canvas')] : null;
  sheets?.forEach((sheet) => { sheet.width = W * 2; sheet.height = H * 2; });
  const out = [], picture = (from, quality) => (asked.has('png') ? from.toDataURL('image/png') : from.toDataURL('image/jpeg', quality));
  const ending = asked.has('png') ? 'png' : 'jpg';
  for (const [i, at] of view.at.entries()) {
    const { guests = [] } = view, plain = S.views[at], t = plain.t + (view.t ?? 0);
    const moment = guests.length ? { ...plain, bodies: [...plain.bodies, ...guests] } : plain;
    if (t < clock - 1e-6) throw new Error(`${name} is at ${t.toFixed(2)} s and the hall is already at ${clock.toFixed(2)} s`);
    // A glance at the seconds nobody looks at, then the last three at the game's own rate, so that smoke and lamps are where they would be.
    aim(view.look, view.zoom);
    while (t - clock > 3.5) step(Math.min(clock + 0.25, t - 3));
    while (t - clock > DT) step(clock + DT);
    step(t, moment);
    if (view.beside) {
      const white = state.entityList.find((e) => e.data.burnsThrough), it = body(orange());
      pose(it, [white.pos.x - S.hall.x + 95, white.pos.z - S.hall.z, white.rot, white.pos.y]);
      it.root.visible = true; it.root.updateMatrixWorld(true);
      records.push({ entity: it.entity, mesh: it.root, visible: true });
      set.tintBodies(records, null, scene);
      marks.update(0, marksContext);
    }
    for (const [j, [focus, distance, tail]] of [[view.look, view.zoom, ''], [view.closer ?? view.look, CLOSER, '-near']].entries()) {
      aim(focus, distance);
      // The lights are seated for the camera, and an instant that sprays only sprays once: no time passes between the two.
      nocturne.prepare(0, camera, membrane, meshes, true, true);
      draw();
      if (sheets) sheets[j].getContext('2d').drawImage(canvas, (i % 2) * W, (i >> 1) * H);
      else out.push({ file: `${name}${tail}.${ending}`, t, url: picture(canvas, 0.92) });
    }
  }
  sheets?.forEach((sheet, j) => out.push({ file: `${name}${j ? '-near' : ''}.${ending}`, strip: true, t: S.views[view.at[0]].t, url: picture(sheet, 0.9) }));
  bench.programs = renderer.info.programs.length;
  return out;
}

try {
  bench.order = (wanted.length ? wanted : bench.names).slice().sort((a, b) => S.views[VIEWS[a].at[0]].t - S.views[VIEWS[b].at[0]].t);
  await prepare(bench.order);
  // The first draw covers the whole hall, as the game's does behind its loading picture.
  aim([0, 0], near); step(0); updatePresentedSceneMatrices(scene); set.applyStaticSectorVisibility(null);
  bench.states = S.from;
  bench.ready = true;
  note.textContent = '';
  if (wanted.length === 1 && !asked.has('script')) await shoot(wanted[0]);
} catch (error) { bench.error = String(error.stack ?? error); note.textContent = bench.error; }
