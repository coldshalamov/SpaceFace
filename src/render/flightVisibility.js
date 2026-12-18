// A submitted picture, not a readiness request, is the unit the pilot sees.
// Share the renderer's compact entity frame and Three's colour lists. No scene
// walk, no extra cull pass and no per-draw JS hook on the raw flight path.
import { Matrix4, Vector3 } from 'three';
import { SF_DEV } from '../core/devMode.js';
import { authoredCompileOwner, authoredOwnerDrawn } from './partsLibrary.js';
import { createPropulsionVisibility } from './instanceLayer/propulsionVisibility.js';
import { submitResidentPicture } from './instanceLayer/residentPicture.js';
import { materializeBoundaryResolvingMarker } from './visualOverrides.js';
import { representativeActorForId, structuralActorIsSuperseded } from './representativeCombatActors.js';

export function createDrawMisses() {
  return {
    popIn: 0, lateFirstDraw: 0, disappeared: 0, lodJump: 0,
    overflow: 0, lateBuild: 0, lateCompile: 0, hiddenAgain: 0,
    plumeFrames: 0, plumeWithoutHull: 0, standInDraws: 0, retainedDraws: 0,
  };
}

// The last submitted life at each ID is the authority for bridging a missing
// publication. Diagnostics can annotate these rows, never authorize a draw.
function createSubmittedPictures(classifier) {
  const previous = new Map();
  let frame = 0, seen = 0;
  function begin(nextGeneration) {
    frame++;
    seen = 0;
    classifier?.begin(nextGeneration);
  }
  function observe(id, life, drawn, inside, level, diameter, entity, crossing, cause, mesh) {
    const prior = previous.get(id);
    if (prior?.seen !== frame) seen++;
    let row = prior;
    if (!row || row.life !== life) {
      row = { life, drawn, seen: frame, entity, mesh };
      previous.set(id, row);
    }
    classifier?.observe(prior, row, frame, drawn, inside, level, diameter, entity, crossing, cause);
    row.seen = frame;
    row.entity = entity;
    if (drawn) row.mesh = mesh;
    row.drawn = drawn;
  }
  function end(stillInside) {
    // A stable submitted set needs no retirement walk.
    if (seen === previous.size) return;
    for (const [id, row] of previous) {
      if (row.seen === frame) continue;
      // A missed picture is never eligible for another carry. A classifier
      // can retain its undrawn row for the next disappearance comparison.
      if (classifier?.missing(id, row, stillInside)) row.drawn = false;
      else previous.delete(id);
    }
  }
  function clear() { previous.clear(); frame = 0; }
  return { begin, observe, end, clear, has: id => previous.has(id), previous };
}

// Only compare pictures of the same life. A first picture, a real death,
// concealment and a crossing at the screen edge are not streaming holes.
function createMissClassifier(counts, record) {
  let firstNewLife, nextLife;
  function miss(event, entity, cause) {
    counts[event]++;
    counts.popIn++;
    record?.(event, entity, cause);
  }
  function begin(nextGeneration) {
    firstNewLife = nextLife;
    nextLife = nextGeneration;
  }

  function observe(prior, row, frame, drawn, inside, level, diameter, entity, crossing, cause) {
    if (row !== prior) {
      const bornNow = firstNewLife != null && row.life >= firstNewLife && row.life < nextLife;
      if (frame > 1 && !prior && drawn && inside && !bornNow && !crossing) miss('lateFirstDraw', entity, 'late build');
    } else {
      if (inside && drawn && !row.shown) miss('lateFirstDraw', entity, row.cause || 'late build');
      if (inside && row.inside) {
        if (!drawn && row.drawn) miss('disappeared', entity, cause || 'handoff');
        // A skipped tier replaces the silhouette. Adjacent, size-matched
        // detail bands retain it and are ordinary LOD transitions.
        if (drawn && row.drawn && level && row.level && level !== row.level
            && diameter >= 2 && ((level === 'lod0' && row.level === 'lod2')
              || (level === 'lod2' && row.level === 'lod0'))) {
          miss('lodJump', entity, 'handoff');
        }
      }
    }
    row.shown ||= drawn;
    row.inside = inside;
    row.level = level;
    row.cause = cause;
  }
  function missing(id, row, stillInside) {
    if (!row.inside || !row.drawn || !stillInside(id, row)) return false;
    miss('disappeared', row.entity, row.entity.mesh ? 'handoff' : 'eviction');
    return true;
  }
  return { begin, observe, missing };
}

export function createPopInMeter(counts, record) {
  return createSubmittedPictures(createMissClassifier(counts, record));
}

function markParents(object, stamp) {
  while (object && !object.isScene && object.__sfColourFrame !== stamp) {
    object.__sfColourFrame = stamp;
    object = object.parent;
  }
}

// Transient effects and shots intentionally appear and expire inside the view.
const WORLD_BODIES = new Set([
  'asteroid', 'ship', 'freighter', 'wreck', 'station', 'place', 'drone', 'beacon', 'cargo', 'pickup',
  'payload', 'fauna', 'planet', 'debris', 'mine', 'satellite', 'gate', 'prop', 'container', 'structure',
]);

function bodyKind(type) {
  switch (type) {
    case 'ship': case 'freighter': case 'drone': return 'ship';
    case 'asteroid': return 'rock';
    case 'wreck': return 'wreck';
    case 'pickup': case 'cargo': case 'payload': case 'container': return 'cargo';
    case 'station': case 'structure': return 'station part';
    default: return WORLD_BODIES.has(type) ? 'prop' : 'effect';
  }
}

function pendingCause(mesh, stamp) {
  const data = mesh.userData;
  if (mesh.__sfRejectedFrame === stamp) return mesh.__sfRejectedCause;
  if (data.geometryPending) return 'late upload';
  if (data.pipelinesPending) return 'late compile';
  if (data.asteroidInstanceBody || data.resolvingMarker) return 'handoff';
  return 'late build';
}

export function createFlightVisibility(owner, counters) {
  const counts = SF_DEV ? counters : null;
  // Only faults allocate. Keep plain snapshots, never retain a mesh or a worker facade.
  const events = owner.state.render.drawEvents = counts ? [] : null;
  const point = counts ? new Vector3() : null;
  function record(event, entity, cause, program, key, root) {
    const { state, viewport } = owner;
    const view = owner.cam?.obj;
    const origin = owner._frameMembrane?.origin;
    const data = entity?.data, info = (root || entity?.mesh)?.userData;
    const id = entity?.id ?? info?.presentationEntityId ?? info?.entityId;
    const type = entity?.type || info?.presentationEntityType;
    const asset = info?.presentationShipDefId || data?.defId || data?.placeId || data?.commodityId
      || data?.hulkOfDefId || data?.sourceDefId || data?.packagedPropFile || data?.payloadType || data?.typeId || data?.enemyId
      || entity?.visualRecipe?.key || info?.assetId || info?.authoredAssetId || info?.combatCargoFile
      || entity?.mesh?.userData?.authoredPackageUrl || data?.kind || root?.name || root?.material?.name || program || type || 'effect';
    let distance = 0;
    if (view && (entity?.pos || (root && (id != null || info?.presentationEntityType)))) {
      if (entity?.pos) point.set(entity.pos.x - (origin?.x || 0), entity.pos.y || 0, entity.pos.z - (origin?.z || 0));
      else point.copy(root.position);
      point.applyMatrix4(view.matrixWorldInverse);
      distance = Math.round(point.length() * 10) / 10;
      point.applyMatrix4(view.projectionMatrix);
    } else point.set(0, 0, 0); // fullscreen pass
    if (events.length === 512) { events.shift(); counts.overflow++; }
    events.push({
      event, cause, id: id ?? 'effect:' + (root?.id ?? asset), life: entity?.occupantGeneration,
      kind: bodyKind(type), asset: String(asset), sector: state.world?.currentSectorId,
      frame: state.render.worldSubmittedFrames, simTime: state.simTime, distance,
      x: Math.round((1 + point.x) * (viewport?.width || 0) / 2),
      y: Math.round((1 - point.y) * (viewport?.height || 0) / 2),
      program, key: key && String(key).slice(0, 192),
    });
  }
  owner.renderer.sfRecordFlightLink = counts ? (name, key, object) => {
    let root = object;
    while (root?.parent && !root.parent.isScene && root.userData?.presentationEntityId == null
        && !authoredCompileOwner(root)) root = root.parent;
    const data = root?.userData;
    const id = data?.presentationEntityId ?? data?.entityId;
    const entity = authoredCompileOwner(root) || owner.state.entities?.get(id)
      || owner.state.render.combatActors?.entities?.get(id)
      || data?.admissionEntity;
    const material = object?.material;
    const label = object?.name || material?.name || (material?.uniforms
      ? Object.keys(material.uniforms).slice(0, 6).join(',') : material?.type);
    record('lateCompile', entity, 'late compile', label || name, key, root);
  } : null;
  const pictures = createSubmittedPictures(counts ? createMissClassifier(counts, record) : null);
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
  function project(p, radius, view = camera.matrixWorldInverse, projection = camera.projectionMatrix) {
    position.copy(p).applyMatrix4(view);
    diameter = radius * projection.elements[5] * height / Math.max(1, -position.z);
    position.applyMatrix4(projection);
    if (position.z < -1 || position.z > 1) return -1;
    const margin = Math.min((1 - Math.abs(position.x)) * width, (1 - Math.abs(position.y)) * height);
    return margin < -diameter ? -1 : margin > diameter ? 1 : 0;
  }
  const priorView = counts ? new Matrix4() : null, priorProjection = counts ? new Matrix4() : null;
  const priorOrigin = counts ? new Vector3() : null;
  const tableRoots = new Map();
  // Actual extra submissions for the one beat between the packet and the
  // structural owner. Most frames never use these maps.
  const carried = new Map(), carriedRows = new Map();
  let captured = false, priorTime;
  function markCrowd(root, batch) {
    if (batch?.__sfColourFrame === stamp) markParents(root, stamp);
  }
  function markList(list, refused) {
    const residency = owner._residencyManager, pool = owner._asteroidInstancePool;
    for (let i = 0; i < list.length; i++) {
      const object = list[i].object;
      if (!object || (object.isInstancedMesh && !object.count) || object.userData?.sharedContactShadow
          || (object.isBatchedMesh && !object._multiDrawCount)) continue;
      if (refused?.has(object) || residency?.refusedThisFrame?.(object)) {
        if (!counts) continue;
        const reason = object.__sfResidencyRefusalReason;
        const cause = !reason || /program|pipeline|link/.test(reason) ? 'late compile' : 'late upload';
        for (let n = object; n && !n.isScene; n = n.parent) {
          n.__sfRejectedFrame = stamp;
          n.__sfRejectedCause = cause;
        }
        continue;
      }
      if (object.__sfColourFrame === stamp) continue;
      markParents(object, stamp);
      // Dormant field rows are real pictures before promotion into the
      // simulation. Visit just the slots in the current colour draw.
      const data = object.userData;
      if (!data?.asteroidInstancePool || !pool || pool.disposed) continue;
      const bucket = data.asteroidInstanceBucket || pool.variants[data.asteroidInstanceVariant | 0];
      const rows = bucket?.mesh === object ? bucket.submittedRecords
        : bucket?.retiring?.mesh === object ? bucket.retiring.instanceRecords : null;
      if (rows) for (let slot = 0; slot < object.count; slot++) {
        const record = rows[slot];
        if (!record?.ownerRoot) continue;
        markParents(record.ownerRoot, stamp);
        // The slot can precede a presentation-world binding, so its owner
        // identity comes from the submitted range itself.
        tableRoots.set(record.entityId, record.ownerRoot);
      }
    }
  }
  function submitted(mesh) {
    return !!mesh && (mesh.__sfColourFrame === stamp || authoredOwnerDrawn(owner.scene, mesh, stamp));
  }
  function hasHull(id, life) {
    if (id == null) return false;
    const mesh = owner._meshes?.get(id);
    const current = mesh?.userData?.presentationOccupantGeneration;
    if (life != null && current != null && life !== current) return false;
    return submitted(mesh) || submitted(owner._rebuildBridges?.get(id)?.mesh) || submitted(carried.get(id));
  }
  const engines = createPropulsionVisibility(hasHull, counts, () => owner.state.entities?.get(owner.state.playerId));
  function startColour(list, crowd) {
    stamp++;
    tableRoots.clear();
    carried.clear();
    carriedRows.clear();
    markList(list.opaque, list.refused);
    markList(list.transmissive, list.refused);
    crowd?.visitSubmitted?.(markCrowd);
    owner._rigidOpaqueBatchController?.visitActiveSources?.(markRigid);
  }
  function coverHandoffs(draw) {
    const bridges = owner._rebuildBridges;
    if (!bridges?.size) return;
    for (const [id, slot] of bridges) {
      if (!slot.waitForDraw || slot.epoch !== owner.state.world?.enterSerial || slot.retirement) continue;
      const current = owner._meshes.get(id);
      if (submitted(current) || tableRoots.has(id)) {
        slot.drawnReplacement = current;
        continue;
      }
      const e = owner.state.entities?.get(id) || owner.state.render.combatActors?.entities?.get(id);
      if (!e || e.alive === false || e.occupantGeneration !== slot.generation
          || current?.userData.presentationConcealed) continue;
      const previous = slot.mesh;
      if (current && !slot.packetCargo) {
        previous.position.copy(current.position);
        previous.quaternion.copy(current.quaternion);
        if (!previous.matrixAutoUpdate) previous.updateMatrix();
      }
      if (project(previous.position, e.radius || 1) < 0) continue;
      if (submitResidentPicture(owner, previous, draw)) {
        markParents(previous, stamp);
        if (counts) counts.retainedDraws++;
      }
    }
  }
  // Membership survives a missed pose. Only this frame's classifications may claim
  // a colour submission, so the normal carry path can pick up a replacement root.
  function coverArrivals(draw) {
    const records = owner._entityFrame?.records;
    if (!records) return;
    for (let i = 0; i < records.length; ++i) {
      if (records[i].seenFrame !== owner._entityFrame.frameId) continue;
      const { entity, mesh } = records[i];
      const data = mesh.userData;
      mesh.__sfCandidateFrame = stamp;
      const loan = mesh.__sfResidentLoan;
      if (loan && submitted(mesh)) {
        mesh.__sfResidentLoan = null;
        owner._assetResidency?.releaseOwner(loan, 'replacement-submitted');
        continue;
      }
      if (mesh.__sfColourFrame === stamp || entity.alive === false || data.presentationConcealed
          // A placed prop can publish its pose before its pooled root is
          // switched on. The first opaque silhouette is already available.
          || (!mesh.visible && !loan && !data.asteroidInstanceBody && !data.resolvingMarker
            && !data.wantsBoundaryResolvingMarker && !(entity.type === 'beacon' && entity.data?.placeId))
          || !WORLD_BODIES.has(entity.type) || tableRoots.has(entity.id) || hasHull(entity.id)) continue;
      const pos = (data.asteroidInstanceBody && owner._rockTablePosition?.(entity.id, mesh)) || mesh.position;
      if (project(pos, entity.radius || 1) < 0) continue;
      // A child sphere can fall just outside the frustum even when the
      // owner's envelope straddles the edge. Submit its resident geometry
      // directly in that case. The GPU clips to the original view.
      const picture = loan || data.asteroidInstanceBody || data.resolvingMarker
        || materializeBoundaryResolvingMarker(mesh) || mesh;
      if (pos !== mesh.position) {
        mesh.position.copy(pos);
        if (!mesh.matrixAutoUpdate) mesh.updateMatrix();
      }
      if (submitResidentPicture(owner, picture, draw, picture === mesh ? null : mesh)) {
        markParents(mesh, stamp);
        if (counts) {
          if (picture === mesh) counts.retainedDraws++;
          else counts.standInDraws++;
        }
      }
    }
  }
  function carryBoundary(id, entity, mesh, draw) {
    if (!mesh || !entity || entity.alive === false || entity._noMesh || mesh.userData.presentationConcealed
        || mesh.__sfCandidateFrame === stamp || tableRoots.has(id) || carried.has(id)) return;
    const leaf = mesh.userData.asteroidInstanceBody;
    const pos = (leaf && owner._rockTablePosition?.(id, mesh)) || mesh.position;
    if (project(pos, entity.radius || 1) < 0) return;
    if (!submitted(mesh) && !submitted(owner._rebuildBridges?.get(id)?.mesh)) {
      const picture = leaf || mesh.__sfResidentLoan || mesh.userData.resolvingMarker || mesh;
      if (pos !== mesh.position) {
        mesh.position.copy(pos);
        if (!mesh.matrixAutoUpdate) mesh.updateMatrix();
      }
      if (!submitResidentPicture(owner, picture, draw, picture === mesh ? null : mesh)) return;
      markParents(mesh, stamp);
      if (counts) counts.retainedDraws++;
    }
    carried.set(id, mesh);
    carriedRows.set(id, entity);
  }
  function coverPublications(draw) {
    // Reuse the contact query's swept set: a fast crossing can reach the
    // screen in between two compact pose publications.
    const world = owner._presentationWorld;
    if (world && owner._contactHorizonIds) for (const id of owner._contactHorizonIds) {
      const slot = world.getSlotForEntityId(id);
      if (slot < 0 || world.doomed[slot]) continue;
      carryBoundary(id, world.entityRefs[slot], world.meshRefs[slot], draw);
    }
    if (epoch !== owner.state.render.admissionRunGeneration) return;
    for (const [id, row] of pictures.previous) {
      if (!row.drawn || !row.mesh || row.mesh.__sfCandidateFrame === stamp
          || tableRoots.has(id) || carried.has(id) || !stillInside(id, row)) continue;
      const current = owner._meshes?.get(id);
      if (current?.__sfCandidateFrame === stamp) continue;
      carryBoundary(id, row.entity, current || row.mesh, draw);
    }
  }
  function afterOpaque(scene, view, list, draw, attributes, target) {
    if (scene !== owner.scene || view !== owner.cam?.obj || scene.overrideMaterial
        || owner.state.mode !== 'flight' || owner.renderer.__sfExactTargetTouch
        || owner.renderer.getRenderTarget() !== owner._renderGraph?.sceneTarget) return null;
    startColour(list, owner._crowdDraw);
    camera = view;
    width = owner.viewport.width;
    height = owner.viewport.height;
    coverHandoffs(draw);
    coverArrivals(draw);
    coverPublications(draw);
    return engines.select(list.transparent, attributes, target);
  }
  function afterTransparent(items, refused) {
    engines.finish(items, refused);
    markList(items, refused);
    captured = true;
  }
  owner.renderer.sfFlightColour = { afterOpaque, afterTransparent };
  function capture(crowd) {
    const { renderer, scene, state } = owner;
    if (captured || state.mode !== 'flight' || !renderer?.renderLists || !scene) return;
    const list = renderer.renderLists.get(scene, 0);
    startColour(list, crowd);
    markList(list.transparent, list.refused);
    captured = true;
  }
  function stillInside(id, row) {
    const e = row.entity;
    if (!e?.pos || e.id !== id || e.occupantGeneration !== row.life || e.alive === false
        || e._noMesh || e.mesh?.userData?.presentationConcealed) return false;
    const { state } = owner;
    // In worker flight the previous facade can outlive its removed body.
    const field = state.world?.asteroidField?.byId?.get(id);
    // A completed worker retirement supersedes an old structural mirror.
    // A field handback still owns a physical rock, even without a live row.
    const actor = representativeActorForId(state, id);
    const structural = state.entities?.get(id);
    const live = actor || field || state.world?.dressing?.byId?.get(id)
      || (!structuralActorIsSuperseded(state, structural) && structural);
    if (state.entities && (!live || live.alive === false || (live.occupantGeneration != null
        && row.life != null && live.occupantGeneration !== row.life))) return false;
    const origin = owner._frameMembrane?.origin;
    position.set(e.pos.x - (origin?.x || 0), 0, e.pos.z - (origin?.z || 0));
    return project(position, e.radius || 1) === 1;
  }
  function observe(entity, mesh) {
    const data = mesh.userData;
    if (entity.id === owner.state.playerId || entity.alive === false || data.presentationConcealed
        || !WORLD_BODIES.has(entity.type)) return;
    const drawn = submitted(mesh) || submitted(owner._rebuildBridges?.get(entity.id)?.mesh)
      || (entity.type === 'asteroid' && tableRoots.has(entity.id));
    if (!drawn && !counts) return;
    const pos = (data.asteroidInstanceBody && owner._rockTablePosition?.(entity.id, mesh)) || mesh.position;
    const location = project(pos, entity.radius || 1);
    if (location < 0) {
      if (!counts) return;
      // A turn or collision can invalidate reverse velocity extrapolation.
      // Prefer the actual preceding picture for an already tracked body.
      mesh.__sfOutsideFrame = stamp;
      mesh.__sfOutsideLife = entity.occupantGeneration;
      return;
    }
    if (!counts) {
      pictures.observe(entity.id, entity.occupantGeneration, true, location === 1, null, diameter, entity, false, null, mesh);
      return;
    }
    const level = data.wholeShipLodActiveLevel || data.inFileShipTierLevel || data.lod?.level;
    let crossing = mesh.__sfOutsideFrame === stamp - 1 && mesh.__sfOutsideLife === entity.occupantGeneration;
    if (!crossing && drawn && location === 1 && priorTime != null && !pictures.has(entity.id)) {
      // At speed an edge can cross the whole silhouette between submissions.
      // Count the first draw as late only if the prior view could see it.
      const origin = owner._frameMembrane?.origin;
      const dt = Math.max(0, owner.state.simTime - priorTime);
      position.set(pos.x + (origin?.x || 0) - priorOrigin.x - dt * (entity.vel?.x || 0), pos.y,
        pos.z + (origin?.z || 0) - priorOrigin.z - dt * (entity.vel?.z || 0));
      const size = diameter;
      crossing = project(position, entity.radius || 1, priorView, priorProjection) < 0;
      diameter = size;
    }
    pictures.observe(entity.id, entity.occupantGeneration, drawn, location === 1, level, diameter, entity, crossing,
      drawn ? undefined : pendingCause(mesh, stamp), mesh);
  }
  function present() {
    const { state, scene, renderer } = owner;
    camera = owner.cam?.obj;
    const records = owner._entityFrame?.records;
    if (state.mode !== 'flight' || !camera || !records || !renderer?.renderLists || !scene) {
      pictures.clear();
      captured = false;
      priorTime = null;
      return;
    }
    if (epoch !== state.render.admissionRunGeneration) {
      epoch = state.render.admissionRunGeneration;
      pictures.clear();
      priorTime = null;
    }
    width = owner.viewport.width;
    height = owner.viewport.height;
    if (!captured) capture();
    captured = false;
    pictures.begin(counts && Math.max(state.nextOccupantGeneration || 0, owner._presentationWorld?.nextOccupantGeneration || 0));
    for (let i = 0; i < records.length; ++i) {
      if (records[i].seenFrame !== owner._entityFrame.frameId) continue;
      const { entity, mesh } = records[i];
      observe(entity, mesh);
      if (entity.type === 'asteroid') tableRoots.delete(entity.id);
    }
    const field = state.world?.asteroidField;
    for (const [id, mesh] of tableRoots) {
      const row = field?.byId?.get(id);
      // Promotion can publish the live row one beat before its new pose
      // reaches the compact frame. The field slot still drew that same rock.
      const entity = row?.liveEntityId == null ? row : state.entities?.get(row.liveEntityId);
      if (entity) observe(entity, mesh);
    }
    for (const [id, mesh] of carried) observe(carriedRows.get(id), mesh);
    pictures.end(stillInside);
    if (!counts) return;
    priorView.copy(camera.matrixWorldInverse);
    priorProjection.copy(camera.projectionMatrix);
    const origin = owner._frameMembrane?.origin;
    priorOrigin.set(origin?.x || 0, 0, origin?.z || 0);
    priorTime = state.simTime;
  }
  present.capture = capture;
  return present;
}
