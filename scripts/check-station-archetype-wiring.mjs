#!/usr/bin/env node
// Check authored station and gate selection through sector spawn, station restore and visual dispatch.
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

function makeStubCanvas() {
  const ctx = {
    canvas: { width: 256, height: 256 },
    fillRect() {}, strokeRect() {}, clearRect() {}, fillText() {}, strokeText() {},
    save() {}, restore() {}, translate() {}, rotate() {}, scale() {}, setTransform() {},
    beginPath() {}, closePath() {}, moveTo() {}, lineTo() {}, arc() {}, rect() {},
    bezierCurveTo() {}, quadraticCurveTo() {}, fill() {}, stroke() {},
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    createImageData(w, h) { return { data: new Uint8ClampedArray((w || 1) * (h || 1) * 4), width: w, height: h }; },
    getImageData(x, y, w, h) { return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h }; },
    putImageData() {}, drawImage() {}, measureText() { return { width: 10 }; },
    fillStyle: '', strokeStyle: '', font: '', lineWidth: 1, globalAlpha: 1,
  };
  return {
    width: 256, height: 256, getContext: () => ctx, style: {},
    toDataURL: () => 'data:,', addEventListener() {}, removeEventListener() {},
  };
}
globalThis.document = {
  createElement: (tag) => {
    if (tag === 'canvas') return makeStubCanvas();
    return { style: {}, appendChild: () => {}, addEventListener: () => {} };
  },
  getElementById: () => null,
  addEventListener: () => {},
};
globalThis.window = { addEventListener: () => {}, devicePixelRatio: 1 };

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const { SECTORS } = await import('../src/data/sectors.js');
const { allocateEntityId, makeEntity, stampOccupantGeneration } = await import('../src/core/entity.js');
const { world } = await import('../src/systems/world.js');
const { save } = await import('../src/save/saveSystem.js');
const { createCatalogStationRestore } = await import('../src/save/catalogStationRestore.js');
const {
  STATION_ARCHETYPE_PLACE_IDS,
  resolvePlaceFileForEntity,
  stationOverlayFileForEntity,
} = await import('../src/render/partsLibrary.js');
const { createVisualFactory } = await import('../src/render/visualFactory.js');
const { installVisualOverrides } = await import('../src/render/visualOverrides.js');

let ok = 0;
let fail = 0;
function check(label, cond, detail = '') {
  if (cond) ok++;
  else { fail++; console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`); }
}

// Run the real sector spawners and persistent station join in memory, without a game or save slot.
function spawnSector(sector, saved = null) {
  const state = { world: { sectors: {} }, entities: new Map(), entityList: [], nextEntityId: 1 };
  if (saved) {
    state.restoreInProgress = true;
    state.restoreEnvelopeStations = createCatalogStationRestore(saved);
  }
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = spec.id ?? allocateEntityId(state);
      stampOccupantGeneration(state, entity);
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const owner = Object.assign(Object.create(world), { state, helpers });
  const active = { stations: [], gates: [] };
  owner._spawnStations(sector, active, () => 0.5);
  if (!saved) owner._spawnGates(sector, active, () => 0.5);
  return state;
}

const vf = installVisualOverrides(createVisualFactory(), { releaseMode: true });
function checkVisual(label, entity, expected) {
  const file = resolvePlaceFileForEntity(entity);
  check(`${label}: exact model`, file === `places/${expected}.glb`, file);
  const visual = vf.build(entity);
  check(`${label}: authored boundary`, visual?.userData.kind === 'station'
    && visual.name.includes('AuthoredAssetBoundary'), visual?.name);
  check(`${label}: upgrade hook`, typeof visual?.userData?.requestAuthoredUpgrade === 'function');
  check(`${label}: archetype on visual`, visual?.userData?.archetypeGlb === expected
    && visual?.userData?.placeId === expected, visual?.userData?.archetypeGlb);
  check(`${label}: no generic station visible`,
    visual?.children.some(child => child.name.includes('Fallback') && !child.visible));
}

const archetypeIds = new Set();
for (const sector of SECTORS) {
  const fresh = spawnSector(sector);
  const gates = fresh.entityList.filter(e => e.data.isGate);
  check(`${sector.id}: gate count`, gates.length === sector.gates.length);
  for (const gate of sector.gates) {
    const entity = gates.find(e => e.data.gateTo === gate.to && e.data.isWormhole === !!gate.wormhole);
    const label = `${sector.id}/gate->${gate.to}`;
    const expected = gate.archetypeGlb || 'place_gate_jump_ring';
    check(`${label}: spawned gate`, entity?.data.archetypeGlb === expected);
    if (entity) checkVisual(label, entity, expected);
  }
  // A station with earned state is restored from its envelope rather than recreated from the catalog.
  for (const e of fresh.entityList) if (e.data.stationId) e.flags.persistent = true;
  const saved = save._serializeEntities.call({ state: fresh }).persistent;
  const restored = spawnSector(sector, saved);
  // Exercise the missing-tag case without changing the normal save or assuming a legacy version.
  const stripped = structuredClone(saved);
  for (const row of stripped) delete row.data.archetypeGlb;
  const untagged = spawnSector(sector, stripped);
  for (const st of sector.stations || []) {
    const label = `${sector.id}/${st.id}`;
    check(`${label}: archetypeGlb`, typeof st.archetypeGlb === 'string' && st.archetypeGlb.length > 0);
    check(`${label}: place in whitelist`, STATION_ARCHETYPE_PLACE_IDS.includes(st.archetypeGlb), st.archetypeGlb);
    archetypeIds.add(st.archetypeGlb);
    const entity = fresh.entityList.find(e => e.data.stationId === st.id);
    check(`${label}: spawn forwards model and type`, entity?.data.archetypeGlb === st.archetypeGlb
      && entity?.data.stationTypeId === st.type);
    if (!entity) continue;
    const { collisionRadius, dockRadius, placeScale } = entity.data;
    check(`${label}: separate collision and docking radii`, entity.radius === collisionRadius
      && collisionRadius > 0 && collisionRadius < dockRadius && placeScale === dockRadius / 14);
    checkVisual(label, entity, st.archetypeGlb);
    for (const [route, state] of [['Continue', restored], ['missing tag', untagged]]) {
      const carrier = state.restoreEnvelopeStations.get(st.id)?.entity;
      check(`${label}: ${route} restored saved station`, carrier?.id === entity.id && state.entities.get(entity.id) === carrier);
      if (!carrier) continue;
      checkVisual(`${label}/${route}`, carrier, st.archetypeGlb);
      check(`${label}: ${route} leaves saved model tag intact`,
        carrier.data.archetypeGlb === (state === restored ? st.archetypeGlb : undefined));
      check(`${label}: ${route} retains faction kit`, stationOverlayFileForEntity(carrier) === stationOverlayFileForEntity(entity));
    }
  }
}
check('distinct station archetypes >= 5', archetypeIds.size >= 5, `count=${archetypeIds.size}`);
checkVisual('bootstrap Helios', { type: 'station', id: 1, radius: 42,
  data: { stationId: 'station_helios', dockRadius: 72 } }, 'place_station_trade_hub');
checkVisual('untagged gate', { type: 'station', id: 2, radius: 32,
  data: { isGate: true, dockRadius: 70 } }, 'place_gate_jump_ring');
checkVisual('family only', { type: 'station', id: 3, radius: 34,
  data: { stationTypeId: 'refinery', dockRadius: 72 } }, 'place_station_refinery');
checkVisual('explicit body wins over catalog lookup', { type: 'station', id: 4, radius: 34,
  data: { stationId: 'station_nyx_march', archetypeGlb: 'place_station_military' } }, 'place_station_military');
for (const data of [{ isGate: true, precompileProbe: true }, { gateAuditScaffold: true }]) {
  const mesh = vf.build({ type: 'station', id: 5, radius: 32, pos: { x: 0, z: 0 }, data });
  check(`${Object.keys(data).join('/')}: no station package request`,
    mesh?.userData.kind === 'station' && !mesh.userData.requestAuthoredUpgrade);
}

const visualFactorySrc = readFileSync(resolve(ROOT, 'src/render/visualFactory.js'), 'utf8');
check('visualFactory has no station bubble shell meshes',
  !/stat:(?:haze|chromeshell|grimeshell)/.test(visualFactorySrc));

console.log(`\nstation-archetype-wiring: ${ok} ok, ${fail} fail`);
process.exit(fail ? 1 : 0);
