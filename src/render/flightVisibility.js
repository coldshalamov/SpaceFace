// A submitted picture, not a readiness request, is the unit the pilot sees.
// Share the renderer's compact entity frame and Three's colour lists. No scene
// walk, no extra cull pass and no per-draw JS hook on the raw flight path.
import { Vector3 } from 'three';
import { authoredOwnerDrawn } from './partsLibrary.js';

export function createDrawMisses() {
  return {
    popIn: 0, lateFirstDraw: 0, disappeared: 0, lodJump: 0,
    overflow: 0, lateBuild: 0, lateCompile: 0, hiddenAgain: 0,
  };
}

function miss(counts, kind) {
  counts[kind]++;
  counts.popIn++;
}

// Only compare pictures of the same life. A first picture, a real death,
// concealment and a crossing at the screen edge are not streaming holes.
export function createPopInMeter(counts) {
  const previous = new Map();
  let frame = 0, firstNewLife, nextLife;
  function begin(nextGeneration) {
    frame++;
    firstNewLife = nextLife;
    nextLife = nextGeneration;
  }

  function observe(id, life, drawn, inside, level, diameter, entity) {
    let row = previous.get(id);
    if (!row || row.life !== life) {
      const bornNow = firstNewLife != null && life >= firstNewLife && life < nextLife;
      if (frame > 1 && !row && drawn && inside && !bornNow) miss(counts, 'lateFirstDraw');
      row = { life, drawn, level, inside, seen: frame, entity, shown: drawn };
      previous.set(id, row);
    } else {
      if (inside && drawn && !row.shown) miss(counts, 'lateFirstDraw');
      if (inside && row.inside) {
        if (!drawn && row.drawn) miss(counts, 'disappeared');
        // A skipped tier replaces the silhouette. Adjacent, size-matched
        // detail bands retain it and are ordinary LOD transitions.
        if (drawn && row.drawn && level && row.level && level !== row.level
            && diameter >= 2 && ((level === 'lod0' && row.level === 'lod2')
              || (level === 'lod2' && row.level === 'lod0'))) {
          miss(counts, 'lodJump');
        }
      }
      row.seen = frame;
      row.entity = entity;
      row.drawn = drawn;
      row.shown ||= drawn;
      row.inside = inside;
      row.level = level;
    }
  }
  function end(stillInside) {
    for (const [id, row] of previous) {
      if (row.seen === frame) continue;
      if (row.inside && row.drawn && stillInside(id, row)) {
        miss(counts, 'disappeared');
        row.drawn = false;
        continue;
      }
      previous.delete(id);
    }
  }
  function clear() { previous.clear(); frame = 0; }
  return { begin, observe, end, clear };
}

function markParents(object, stamp) {
  while (object && !object.isScene && object.__sfColourFrame !== stamp) {
    object.__sfColourFrame = stamp;
    object = object.parent;
  }
}

function markList(list, stamp, residency, refused) {
  for (let i = 0; i < list.length; ++i) {
    const object = list[i].object;
    if (!object || (object.isInstancedMesh && !object.count) || object.userData?.sharedContactShadow
        || (object.isBatchedMesh && !object._multiDrawCount)
        || refused?.has(object) || residency?.refusedThisFrame?.(object)) continue;
    // Shared ancestors are visited just once, even on a many-part station.
    markParents(object, stamp);
  }
}

function slotDrawn(owned, stamp) {
  if (!owned) return false;
  const { bucket, record } = owned;
  return (bucket.mesh?.__sfColourFrame === stamp && bucket.submittedRecords[record.slot] === record)
    || (bucket.retiring?.mesh?.__sfColourFrame === stamp && bucket.retiring.submittedRecords.has(record));
}

function rockDrawn(pool, id, stamp) {
  if (!pool || pool.disposed) return false;
  if (slotDrawn(pool.byEntity.get(id), stamp)) return true;
  const keys = pool.byDetailOwner?.get(id);
  if (keys) for (const key of keys) if (slotDrawn(pool.byDetail.get(key), stamp)) return true;
  return false;
}

// Transient effects and shots intentionally appear and expire inside the view.
const WORLD_BODIES = new Set([
  'asteroid', 'ship', 'wreck', 'station', 'place', 'drone', 'beacon', 'cargo', 'pickup',
  'payload', 'fauna', 'planet', 'debris', 'mine', 'satellite', 'gate', 'prop', 'container', 'structure',
]);

export function createFlightVisibility(owner, counts) {
  const meter = createPopInMeter(counts);
  const position = new Vector3();
  let stamp = 0, camera, height, width, diameter, epoch;
  function markRigid(source, batch, index, visible) {
    if (!visible || batch.__sfColourFrame !== stamp) return;
    const ids = batch._indirectTexture?.image?.data;
    if (!ids) return;
    // Index the actual multi-draw once per cohort, including per-surface culling.
    if (batch.__sfSlotFrame !== stamp) {
      batch.__sfSlotFrame = stamp;
      if (!(batch.__sfSlots?.length >= ids.length)) batch.__sfSlots = new Uint32Array(ids.length);
      for (let i = 0; i < batch._multiDrawCount; ++i) batch.__sfSlots[ids[i]] = stamp;
    }
    if (batch.__sfSlots[index] === stamp) markParents(source, stamp);
  }
  function project(p, radius) {
    position.copy(p).applyMatrix4(camera.matrixWorldInverse);
    diameter = radius * camera.projectionMatrix.elements[5] * height / Math.max(1, -position.z);
    position.applyMatrix4(camera.projectionMatrix);
    if (position.z < -1 || position.z > 1) return -1;
    const margin = Math.min((1 - Math.abs(position.x)) * width, (1 - Math.abs(position.y)) * height);
    return margin < -diameter ? -1 : margin > diameter ? 1 : 0;
  }
  function stillInside(id, row) {
    const e = row.entity;
    if (!e?.pos || e.id !== id || e.occupantGeneration !== row.life || e.alive === false
        || e._noMesh || e.mesh?.userData?.presentationConcealed) return false;
    const origin = owner._frameMembrane?.origin;
    position.set(e.pos.x - (origin?.x || 0), 0, e.pos.z - (origin?.z || 0));
    return project(position, e.radius || 1) === 1;
  }
  return function present() {
    const { state, scene, renderer } = owner;
    camera = owner.cam?.obj;
    const records = owner._entityFrame?.records;
    if (state.mode !== 'flight' || !camera || !records || !renderer?.renderLists || !scene) {
      meter.clear();
      return;
    }
    if (epoch !== state.render.admissionRunGeneration) {
      epoch = state.render.admissionRunGeneration;
      meter.clear();
    }
    width = owner.viewport.width;
    height = owner.viewport.height;
    const list = renderer.renderLists.get(scene, 0);
    stamp++;
    markList(list.opaque, stamp, owner._residencyManager, list.refused);
    markList(list.transmissive, stamp, owner._residencyManager, list.refused);
    markList(list.transparent, stamp, owner._residencyManager, list.refused);
    owner._rigidOpaqueBatchController?.visitActiveSources(markRigid);
    meter.begin(state.nextOccupantGeneration);
    for (let i = 0; i < records.length; ++i) {
      const { entity, mesh } = records[i];
      const data = mesh.userData;
      if (entity.id === state.playerId || entity.alive === false || data.presentationConcealed
          || !WORLD_BODIES.has(entity.type)) continue;
      const pos = (data.asteroidInstanceBody && owner._rockTablePosition(entity.id, mesh)) || mesh.position;
      const location = project(pos, entity.radius || 1);
      if (location < 0) continue;
      const drawn = mesh.__sfColourFrame === stamp
        || (entity.type === 'asteroid' && rockDrawn(owner._asteroidInstancePool, entity.id, stamp))
        || authoredOwnerDrawn(scene, mesh, stamp)
        || owner._rebuildBridges?.get(entity.id)?.mesh?.__sfColourFrame === stamp;
      const level = data.wholeShipLodActiveLevel || data.inFileShipTierLevel || data.lod?.level;
      meter.observe(entity.id, entity.occupantGeneration, drawn, location === 1, level, diameter, entity);
    }
    meter.end(stillInside);
  };
}
