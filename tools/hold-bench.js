// The seven wreck holds with the game's own walls, models, light, chase camera and bloom, and no game behind them.
//   SF_LOCK_ROOM_WAIT_S=1200 node scripts/fleet/game-lock.mjs run -- node scripts/foundry-bench.mjs --page=hold-bench --out=<folder>
// Every hold gives two pictures: `<name>` from the ordinary overhead view and `<name>-dive` in Chase below the deck.
import * as THREE from 'three';
import { applyQualityPreset, chooseFirstRunPreset, detectGpu } from '../src/core/videoSettingsDefaults.js';
import { createGameState } from '../src/core/gameState.js';
import { passagePoint } from '../src/data/flightPassages.js';
import { resolveLookLighting, resolveLookMoodId, resolveLookPost } from '../src/data/lookMoods.js';
import { loadModelTruthCensus } from '../src/data/modelTruth.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTOR_BY_ID } from '../src/data/sectors.js';
import { resolveSectorVisualProfile } from '../src/data/sectorVisualProfiles.js';
import { VAULT_BY_SECTOR } from '../src/data/wreckVaults.js';
import { createChaseCamera } from '../src/render/camera.js';
import { createPassageView } from '../src/render/flightPassageView.js';
import { loadFoundryIblTexture } from '../src/render/foundryEnvironment.js';
import { HeroRig } from '../src/render/heroRig.js';
import { requestAuthoredUpgrade } from '../src/render/load/warmShared.js';
import { beginLookMood, updateLook } from '../src/render/look.js';
import { NocturneRuntime } from '../src/render/nocturne/runtime.js';
import { preloadAuthoredPartLibrary, publishPreparedAuthoredBoundary } from '../src/render/partsLibrary.js';
import { SpaceRenderGraph } from '../src/render/post/spaceRenderGraph.js';
import { updatePresentedSceneMatrices } from '../src/render/presentedSceneMatrices.js';
import { flightProgramFactory } from '../src/render/programTable.js';
import { reflectionTarget } from '../src/render/reflectionAtlas.js';
import { createSectorPostTransition, rendererSectorPost } from '../src/render/rendererSectorPost.js';
import { advanceSectorPalette, createSectorPaletteRig, mountSectorLights, retargetSectorPalette } from '../src/render/sectorPaletteRig.js';
import { createVisualFactory, setEnvMapForShips } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';
import { makeShipEntitySpec } from '../src/systems/shipSpec.js';
import { passageBarSpec } from '../src/world/flightPassageLayout.js';

const W = 1280, H = 720;
/** What the game shows here and this page does not. The runner prints it with every run. */
export const STAND_INS = ['no sky plates, planets, stars, rocks, traffic, HUD or engine plume',
  'the reflections are the Foundry\'s, not the sector\'s', 'the loose freight is left out'];
/** `over` and `dive`: [x, z, heading in degrees] in the hold's own frame, where the charted way in is at -z and heading 90 is straight in. */
export const VIEWS = {
  'lockjaw-quarry': { sector: 'sector_pallas_drift', over: [-60, -20, 90], dive: [-112, -150, 80] },
  'ward-nine': { sector: 'sector_io_reach', over: [0, -30, 90], dive: [20, -170, 62] },
  'bonded-rows': { sector: 'sector_sker_haven', over: [0, 10, 90], dive: [0, -178, 90] },
  'shadow-orrery': { sector: 'sector_orcus_shadow', over: [0, 0, 90], dive: [-20, -150, 122] },
  'signal-house': { sector: 'sector_nereid_shoal', over: [0, 60, 90], dive: [-40, -170, 72] },
  'dead-letter': { sector: 'sector_eunomia_gulf', over: [0, 0, 90], dive: [30, -160, 118] },
  blowhole: { sector: 'sector_veil_nebula', over: [0, 40, 90], dive: [-60, 10, 60] },
};
const DIVE_Y = -56;

const note = document.getElementById('note');
const bench = globalThis.__foundryBench = { ready: false, error: null, names: Object.keys(VIEWS), standIns: STAND_INS, models: { done: 0, all: 0 }, failedBodies: [], shoot };
await loadModelTruthCensus();
const asked = new URLSearchParams(location.search), wanted = (asked.get('view') ?? '').split(',').filter(Boolean);
for (const name of wanted) if (!VIEWS[name]) throw new Error(`No view called ${name}. There are: ${bench.names.join(', ')}`);
bench.order = wanted.length ? wanted : bench.names;

const canvas = document.getElementById('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.spacefaceProgramFactory = flightProgramFactory;
renderer.setPixelRatio(1);
renderer.setSize(W, H, false);
renderer.setClearColor(0x05070d, 1);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;
const found = detectGpu(renderer);
const gpu = found.software ? { ...found, software: false, tier: 'integrated' } : found;
const waited = (ms) => new Promise((done) => setTimeout(done, ms, { status: `waited ${Math.round(ms / 1000)} s` }));
const patience = () => (found.software ? Math.max(5_000, 240_000 - performance.now()) : 20_000);

const state = createGameState(4242);
applyQualityPreset(state.settings, chooseFirstRunPreset(gpu, navigator.hardwareConcurrency, navigator.deviceMemory));
bench.machine = { gpu: found.renderer, software: found.software, tier: gpu.tier, preset: state.settings.video.qualityPreset };
state.mode = 'flight';
state.run = { kind: 'adventure' };
state.playerId = 1;
state.camera.tilt = 60;
const pilot = { id: 1, alive: true, flags: {}, vel: { x: 0, z: 0 }, ...makeShipEntitySpec('ship_kestrel', { isPlayer: true }) };
pilot.data ??= {};
state.entities.set(1, pilot);

const scene = new THREE.Scene();
scene.matrixWorldAutoUpdate = scene.matrixAutoUpdate = false;
const camera = new THREE.PerspectiveCamera(state.settings.video.fov || 50, W / H, 1, 14000);
scene.add(camera);
const first = SECTOR_BY_ID.sector_io_reach ?? SECTOR_BY_ID.get('sector_io_reach');
const lights = mountSectorLights(scene, first.palette);
const heroRig = new HeroRig(scene);
const nocturne = new NocturneRuntime({ scene, renderer, state, gpu, bus: { on: () => () => {}, off() {}, emit() {} } });
Object.assign(state.render, { gpu, renderer, camera, scene, nocturne });
const rig = createSectorPaletteRig(scene, lights.ambient, lights.key, lights.rim, lights.fill, lights.hemisphere);
const environment = await loadFoundryIblTexture(THREE).catch(() => null);
const reflection = environment && reflectionTarget(THREE, environment, (texture) => renderer.initTexture(texture));
if (reflection) { scene.environment = reflection.texture; setEnvMapForShips(reflection.texture); }
const post = Object.assign({ state, renderer, _nocturne: nocturne, _sectorPostTransition: createSectorPostTransition() }, rendererSectorPost);
const factory = createVisualFactory({ renderer });
installVisualOverrides(factory, { directAuthoredMount: true });
const meshes = new Map(), membrane = { origin: { x: 0, z: 0 }, toLocal(p, out = {}) { out.x = p.x - this.origin.x; out.z = p.z - this.origin.z; return out; } };
const passage = createPassageView(scene, state, { _nocturne: nocturne, _meshes: meshes });
let graph = null, clock = 0;

async function body(entity) {
  bench.models.all++;
  const root = factory.build(entity);
  entity.mesh = root;
  scene.add(root);
  meshes.set(entity.id, root);
  for (let turn = 0; turn < 2; turn++) {
    const got = await Promise.race([requestAuthoredUpgrade(root, renderer, scene, {
      admissionVisible: true, overlapAuthoredPipelineCompile: false, yieldBetweenGpuStages: false,
      prepareAuthoredPipelines: (part) => { renderer.compile(part, camera, scene); return { ok: true }; },
    }), waited(patience())]);
    if (root.userData.authoredAssetState === 'authored-prepared') publishPreparedAuthoredBoundary(root);
    if ([undefined, 'authored', 'procedural-settled'].includes(root.userData.authoredAssetState)) break;
    if (turn) bench.failedBodies.push(`${entity.data?.placeId ?? entity.type}: ${root.userData.authoredAssetState}, ${got?.status ?? ''}`);
    else await Promise.race([preloadAuthoredPartLibrary(renderer).catch(() => null), waited(patience())]);
  }
  bench.models.done++;
  return root;
}
let bars = [];
async function enter(sectorId) {
  for (const { id, root } of bars) { root.removeFromParent(); meshes.delete(id); state.entities.delete(id); }
  const sector = SECTOR_BY_ID[sectorId] ?? SECTOR_BY_ID.get(sectorId), vault = VAULT_BY_SECTOR[sectorId];
  state.world.currentSectorId = sectorId;
  const look = resolveSectorVisualProfile(sector), lighting = resolveLookLighting(look), mood = resolveLookMoodId(look);
  heroRig.setSectorRake(mood, lighting, 0);
  beginLookMood(mood, 0);
  retargetSectorPalette(rig, sector.palette, lighting, null, false);
  advanceSectorPalette(rig, null, 60);
  post.setSectorPostProfile(resolveLookPost(look));
  if (!graph) {
    graph = post._renderGraph = new SpaceRenderGraph(renderer, { enabled: true, renderScale: 1, ...post._worldGraphOptions() });
    graph.setSize(W, H);
    nocturne.attachPost(graph);
  }
  post._syncPostOptions(true);
  const at = sectorLocalToGlobalForSector(passagePoint(vault, 0, 0), sectorId);
  membrane.origin = state.world.frameOrigin = { x: at.x, z: at.z };
  bars = await Promise.all(vault.bars.map(async (_, i) => {
    const entity = { id: 100 + i, type: 'fx', alive: true, flags: {}, vel: { x: 0, z: 0 }, ...passageBarSpec(vault, i) };
    entity.pos.y = 0;
    state.entities.set(entity.id, entity);
    const root = await body(entity);
    root.position.set(entity.pos.x - at.x, 0, entity.pos.z - at.z);
    root.rotation.set(0, -entity.rot, 0);
    // A packed model is parked with its matrices once it is ready. Without this it stays in the middle of the hold.
    root.updateMatrix();
    return { id: entity.id, root };
  }));
  return vault;
}
/** The pilot's place in the galaxy, and in the drawn world, which has its middle at the hold. */
function seat(vault, [x, z, heading], y) {
  const at = sectorLocalToGlobalForSector(passagePoint(vault, x, z), vault.sectorId);
  Object.assign(pilot.pos, { x: at.x, y, z: at.z });
  pilot.rot = vault.rot + heading * Math.PI / 180;
  return { x: at.x - membrane.origin.x, y, z: at.z - membrane.origin.z };
}
function stand(vault, where, y, chase) {
  const drawn = seat(vault, where, y);
  const root = meshes.get(1);
  root.position.set(drawn.x, y, drawn.z);
  root.rotation.set(0, -pilot.rot, 0);
  Object.assign(state.settings.gameplay, { steeringView: chase ? 'racing' : 'overhead', steeringViewChosen: true });
  Object.assign(state.camera, { zoom: 144, zoomView: chase ? 'racing' : 'overhead' });
  const rigCam = createChaseCamera(state, { innerWidth: W, innerHeight: H }, camera);
  rigCam.snapToPlayer();
  beginWorldFrame({ presentedS: clock, jumped: true });
  for (let i = 0; i < 150; i++) {
    clock += 1 / 60;
    state.tick++;
    state.simTime = clock;
    const history = { count: 1, ticks: [{ tick: state.tick, simTime: clock, rate: 1 }] };
    rigCam.follow(beginWorldFrame({ wallDt: 1 / 60, presentedS: clock, history }), 1, drawn);
    passage.frame();
    updateLook(1 / 60, rig, state.camera.focus ?? pilot.pos, membrane.origin, null, 1);
    heroRig.update(state, 1 / 60, membrane, meshes, null);
    nocturne.prepare(1 / 60, camera, membrane, meshes, true, true);
  }
  camera.updateMatrixWorld(true);
}
function draw() {
  updatePresentedSceneMatrices(scene);
  nocturne.prepare(0, camera, membrane, meshes, true, true);
  nocturne.flush(camera);
  renderer.setRenderTarget(null);
  graph.render(scene, camera, { time: clock });
}
/** Nothing in front of the lens is a fault of the page, and used to pass for a picture. */
const glance = Object.assign(document.createElement('canvas'), { width: 64, height: 36 }).getContext('2d', { willReadFrequently: true });
function empty() {
  glance.drawImage(canvas, 0, 0, 64, 36);
  const { data } = glance.getImageData(0, 0, 64, 36);
  let most = 0, least = 765;
  for (let i = 0; i < data.length; i += 4) { const sum = data[i] + data[i + 1] + data[i + 2]; most = Math.max(most, sum); least = Math.min(least, sum); }
  return most - least < 90;
}
async function shoot(name) {
  const { sector, over, dive } = VIEWS[name], vault = await enter(sector);
  const png = asked.has('png'), out = [];
  // The walls are only put up around a pilot who is there.
  seat(vault, over, 0);
  passage.frame();
  const hold = scene.getObjectByName('Wreck lower decks');
  for (let i = 0; i < 100 && hold?.material[0].map?.isDataTexture; i++) await waited(50);
  for (const [tail, seat, y, chase] of [['', over, 0, false], ['-dive', dive, DIVE_Y, true]]) {
    stand(vault, seat, y, chase);
    draw(); draw();
    if (empty()) console.error(`${name + tail}: an empty picture`);
    out.push({ file: name + tail + (png ? '.png' : '.jpg'), t: clock, triangles: hold.geometry.index.count / 3, draws: hold.geometry.groups.length, url: canvas.toDataURL(png ? 'image/png' : 'image/jpeg', .92) });
  }
  bench.programs = renderer.info.programs.length;
  return out;
}
try {
  await body(pilot);
  bench.ready = true;
  note.textContent = '';
  if (wanted.length === 1 && !asked.has('script')) await shoot(wanted[0]);
} catch (error) { bench.error = String(error.stack ?? error); note.textContent = bench.error; }
