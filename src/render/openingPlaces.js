// Match the first live place mounts while the opening scene is still hidden.
import { yieldForLoadWork as yieldToBrowser } from '../core/pacedSlice.js';
import { isCeresWorkfleetPlace } from './ceresWorkfleetVisuals.js';
import { isCeresShipbreakSection, CERES_SHIPBREAK_FILES } from './ceresShipbreakVisuals.js';
import { CERES_WORKFLEET_CONTRACT } from '../data/ceresWorkfleet.js';
import { ASTEROIDS } from '../data/mining.js';
import { rockSubstanceForSlot, ROCK_PLACE_SUBSTANCES, ROCK_SIZE_CLASSES } from '../data/rockSubstances.js';
import * as THREE from 'three';
import { departureReach } from './runtime/residencyAdmissionQueries.js';
import { optimizeStaticBatchesForRoot } from './visualFactory.js';
import {
  buildPlacePropRootSteps, disposeDetachedObject, disposeDetachedObjectSteps,
  residentAuthoredRecordForFile, resolvePlaceFileForEntity, queuePacedDetachedTeardown,
} from './partsLibrary.js';
import { loadAuthoredPart } from './assetLoader.js';
import { canonicalizeObjectSurfaceProgramKeys } from './illustratedSurface.js';
import { getLoadSession } from '../core/loadSession.js';
import { rehydrateDetachedGeometries, retainPackageGeometryCpu } from './packageCpuDetach.js';

const definitions = new Map(ASTEROIDS.map(def => [def.id, def]));

// Ceres hardware and scatter rocks are born as loading ends, after the live census.
// Mirror the mount's part, scale and faction so it reuses the exact program.
function addCeres(files) {
  const ids = Object.keys(CERES_SHIPBREAK_FILES);
  ids.sort((a, b) => Number(a === 'place_ceres_second_measure') - Number(b === 'place_ceres_second_measure'));
  for (const placeId of ids) {
    files.set(CERES_SHIPBREAK_FILES[placeId], {
      id: `warm:${placeId}`, type: 'wreck', data: { placeId, worldSiteStructural: true },
    });
  }
  for (const role of ['cradle', 'cutterHead']) {
    const asset = CERES_WORKFLEET_CONTRACT.assets?.[role];
    if (asset?.file) files.set(asset.file, {
      id: `warm:${role}`, type: 'wreck', team: 2, factionId: 'faction_free',
      data: { ceresWorkfleetRole: role, worldRecordId: CERES_WORKFLEET_CONTRACT.identities?.[role], placeId: asset.id },
    });
  }
}

function addGeology(files, state) {
  const world = state.world;
  const sector = world?.sectors?.[world.currentSectorId] || world?.currentSector;
  for (const field of sector?.fields || []) {
    const def = field && definitions.get(field.type);
    if (!def?.authoredPlaceId) continue;
    const substance = rockSubstanceForSlot(state.meta?.seed, field.id, 0);
    if (!ROCK_PLACE_SUBSTANCES.includes(substance)) continue;
    const [low, high] = def.sizeRange || [6, 14];
    // Match authoredRockPlaceId's two radius boundaries.
    const add = size => {
      const placeId = `place_rock_${substance}_${size}`;
      const file = `places/${placeId}.glb`;
      if (files.has(file)) return;
      const radius = ROCK_SIZE_CLASSES[size].radius;
      files.set(file, { id: `warm:geo:${placeId}`, type: 'asteroid', radius, placeTargetRadius: radius,
        data: { authoredGeologySkin: true, placeId, placeTargetRadius: radius } });
    };
    if (low < 14) add('pebble');
    if (low < 24 && high >= 14) add('boulder');
    if (high >= 24) add('monolith');
  }
}

function planPlaces(owner, state) {
  const first = new Map(), rest = new Map();
  if (state.world?.currentSectorId === CERES_WORKFLEET_CONTRACT.sectorId) addCeres(first);
  addGeology(first, state);
  // The deferred queue contains ledger rows absent from entityList. Keep mount
  // order within each priority, with early Ceres machinery ahead of ordinary props.
  const reachable = departureReach(state, getLoadSession(state).roster.liveSectorFirstFlightIds);
  const offer = entity => {
    if (entity?.id == null || entity.alive === false || owner._meshes.has(entity.id) || !reachable(entity)) return;
    let file;
    try { file = resolvePlaceFileForEntity(entity); } catch { return; }
    if (!file || first.has(file) || rest.has(file)) return;
    const urgent = isCeresWorkfleetPlace(entity) || isCeresShipbreakSection(entity);
    (urgent ? first : rest).set(file, entity);
  };
  const queue = owner._meshBuildQueue;
  for (let i = owner._meshBuildQueueHead | 0; i < (queue?.length || 0); i++) offer(state.entities?.get?.(queue[i]));
  for (const entity of state.entities?.values?.() || []) offer(entity);
  return [...first, ...rest].slice(0, 22);
}

async function compose(scene, specimen, entity, record, active) {
  const geometries = (record.primitives || []).map(p => p.geometry);
  const release = retainPackageGeometryCpu(geometries);
  let steps;
  try {
    await rehydrateDetachedGeometries(geometries);
    if (!active()) return null;
    steps = buildPlacePropRootSteps(entity, record, scene, specimen, { layoutEntity: entity });
    while (active()) {
      const step = steps.next();
      if (step.done) return step.value?.root;
      await yieldToBrowser();
    }
    return null;
  } finally {
    try { steps?.return?.(); } finally { release(); }
  }
}

function revealAndCollectPairs(root) {
  const pairs = [], seen = new Set();
  root.traverse(node => {
    // Hidden LODs must be visible during compilation, with the actual scene environment.
    if (node.visible === false) node.visible = true;
    if (!node.isMesh || !node.geometry || !node.material || Array.isArray(node.material)) return;
    const key = `${node.geometry.uuid}:${node.material.uuid}`;
    if (seen.has(key)) return;
    seen.add(key);
    pairs.push({ geometry: node.geometry, material: node.material,
      castShadow: node.castShadow === true, receiveShadow: node.receiveShadow === true });
  });
  return pairs;
}

async function compile(owner, state, specimen, root, active) {
  if (root !== specimen && !root.parent) specimen.add(root);
  const target = root.parent === specimen ? specimen : root;
  optimizeStaticBatchesForRoot(target);
  canonicalizeObjectSurfaceProgramKeys(target);
  const pairs = revealAndCollectPairs(target);
  specimen.position.set(0, -1e9, 0);
  specimen.updateMatrixWorld(true);
  owner.scene.add(specimen);
  await Promise.allSettled([
    owner._runKeyedAsteroidSpecimenWarm?.(pairs, { isActive: active, compileActive: active }),
    state.render.compileObjectPipelines(target, {
      explicit: true, joinOutstanding: true, openingRequired: state.mode === 'loading',
      debugBy: 'place-prop-specimen', isActive: active,
    }),
  ]);
}

function retire(specimen, state) {
  specimen.removeFromParent();
  if (!queuePacedDetachedTeardown(specimen, disposeDetachedObjectSteps(specimen, state))) {
    disposeDetachedObject(specimen, state);
  }
}

export async function warmOpeningPlaces(owner, state, active) {
  // Start decodes together. Issue compiles in priority order without waiting for
  // the preceding link. Each specimen stays alive through both of its draws.
  const plans = planPlaces(owner, state).map(([file, entity]) => ({
    entity, decode: Promise.resolve().then(() => residentAuthoredRecordForFile(file, { renderer: owner.renderer })
      || loadAuthoredPart(`assets/ships/release/parts/${file}`, { renderer: owner.renderer, slot: 'place', optional: true }))
      .catch(() => null),
  }));
  const pending = [];
  for (const { entity, decode } of plans) {
    if (!active()) break;
    const record = await decode;
    if (!active()) break;
    if (!record) continue;
    const specimen = new THREE.Group();
    specimen.name = 'SF_PlacePropSpecimenWarm';
    let root;
    try { root = await compose(owner.scene, specimen, entity, record, active); }
    catch { /* A missing optional specimen leaves the real mount in charge. */ }
    if (!active() || !root?.isObject3D) {
      if (root?.isObject3D && !root.parent) specimen.add(root);
      retire(specimen, state);
      continue;
    }
    pending.push(compile(owner, state, specimen, root, active)
      .finally(() => retire(specimen, state)).catch(() => {}));
  }
  await Promise.all(pending);
}
