import {
  ASTEROID_FIELD_CELL, fieldRockPresentationLife, queryAsteroidField,
} from '../world/asteroidField.js';
import {
  ledgerAwarePos, presentationCollectRadius, presentationGlassCorner,
} from '../world/presentationSources.js';
import {
  TABLE_COLLECT_HORIZON_SECONDS, tableLookAtOrigin, tableTravelSpeed, timeToEnterRadiusSeconds,
} from '../render/tabletopPolicy.js';
import { isIntactMawWorksiteBody } from '../missions/mawWorksite.js';

const ROCK_VISUAL_FIELDS = [
  'typeId', 'variant', 'material', 'materialVariant', 'substance', 'tint',
  'fieldId', 'asteroidSlotId', 'authoredBoulderId', 'opticMaterial', 'opticStructureId',
  'placeId', 'placeTargetRadius', 'authoredGeologySkin', 'oreHP', 'oreHPMax',
];

const unavailable = reason => Object.freeze({ status: 'unavailable', reason });
const finite = value => Number.isFinite(value) ? value : 0;
const sameVisualData = (left, right) => ROCK_VISUAL_FIELDS.every(key => left[key] === right[key]);

function rockSnapshot(row, life, cached) {
  const data = row.data ?? {};
  if (data.storyPropKind || data.packagedPropFile || data.authoredPayloadAssetId
    || data.landmarkGlb || data.archetypeGlb || data.veilNurseryRib != null
    || isIntactMawWorksiteBody(row) || data.ruckusPart || data.ruudPart || data.ravelPart
    || data.bracketPart || data.solsticePart || data.rubricPart) return null;
  if (data.authoredGeologySkin === true) {
    if (typeof data.placeId !== 'string' || !data.placeId || data.placeTargetRadius !== row.radius) return null;
  } else if (data.placeId != null || data.placeTargetRadius != null) return null;
  if (![row.id, life].every(value => Number.isSafeInteger(value) && value > 0)
    || ![row.pos.x, row.pos.z, row.vel?.x, row.vel?.z, row.rot, row.angVel, row.radius, row.lastExactT]
      .every(Number.isFinite)
    || row.radius <= 0) return null;

  if (cached?.fieldRockLife === life && cached.pos.x === row.pos.x && cached.pos.z === row.pos.z
    && cached.vel.x === row.vel.x && cached.vel.z === row.vel.z
    && cached.rot === row.rot && cached.angVel === row.angVel
    && cached.radius === row.radius && cached.lastExactT === row.lastExactT
    && sameVisualData(cached.data, data)) return cached;

  const appearance = {};
  for (const key of ROCK_VISUAL_FIELDS) {
    const value = data[key];
    if (value === undefined) continue;
    if (value !== null && typeof value !== 'boolean' && typeof value !== 'string'
      && !Number.isFinite(value)) return null;
    appearance[key] = value;
  }
  // Named boulders, including 47-A's marked rock, use their original field
  // procedural body. Their authored slot and reserved id both survive the wire.
  return Object.freeze({
    id: row.id,
    type: 'asteroid',
    alive: true,
    fieldResident: true,
    fieldRockLife: life,
    fieldRockSourceLife: life,
    pos: Object.freeze({ x: row.pos.x, z: row.pos.z }),
    vel: Object.freeze({ x: row.vel.x, z: row.vel.z }),
    rot: row.rot,
    angVel: row.angVel,
    radius: row.radius,
    lastExactT: row.lastExactT,
    data: Object.freeze(appearance),
  });
}

function matchingFieldCamera(state, player) {
  const frame = state.camera?.fieldRunwayFrame;
  if (frame && Number.isSafeInteger(frame.playerGeneration) && frame.playerGeneration > 0
    && frame.playerId === player.id && frame.playerGeneration === player.occupantGeneration
    && typeof frame.sectorId === 'string' && frame.sectorId === state.world?.currentSectorId
    && Number.isSafeInteger(frame.enterSerial) && frame.enterSerial === state.world.enterSerial
    && [frame.focusX, frame.focusZ, frame.frameOriginX, frame.frameOriginZ,
      frame.focusX + frame.frameOriginX, frame.focusZ + frame.frameOriginZ].every(Number.isFinite)) {
    return frame;
  }
  return null;
}

function containsWalk(walk, field, center, radius) {
  return walk.field === field && walk.version === field?.version
    && Math.hypot(center.x - walk.x, center.z - walk.z) + radius <= walk.radius;
}

function refreshWalk(walk, state, field, center, radius) {
  if (containsWalk(walk, field, center, radius)) return;
  walk.field = field;
  walk.version = field?.version;
  walk.x = center.x;
  walk.z = center.z;
  walk.radius = radius + ASTEROID_FIELD_CELL;
  queryAsteroidField(state, center, walk.radius, walk.candidates);
}

function reachesRunway(pos, center, vx, vz, radiusSquared, glassRadius) {
  const dx = pos.x - center.x;
  const dz = pos.z - center.z;
  return dx * dx + dz * dz <= radiusSquared
    || timeToEnterRadiusSeconds(dx, dz, vx, vz, glassRadius,
      TABLE_COLLECT_HORIZON_SECONDS) <= TABLE_COLLECT_HORIZON_SECONDS;
}

/** Publish the native camera and player collect runways from the authority field. */
export function createAdventureFieldPictureCollector() {
  const playerWalk = { candidates: [] };
  const cameraWalk = { candidates: [] };
  const cameraCenter = { x: 0, z: 0 };
  const transportedEnvelope = {};
  const snapshots = new WeakMap();
  const included = new Set();
  let previous;

  return function collect(state) {
    const player = state?.entities?.get(state.playerId);
    if (!player?.pos || player.alive === false
      || !Number.isFinite(player.pos.x) || !Number.isFinite(player.pos.z)) {
      return unavailable('Adventure field requires the authority player pose');
    }
    const field = state.world?.asteroidField;
    if (field && (!(field.byId instanceof Map) || !(field.grid instanceof Map)
      || !Number.isFinite(field.maxRockSpeed))) {
      return unavailable('Adventure field index is unavailable');
    }

    const cameraFrame = matchingFieldCamera(state, player);
    if (cameraFrame) {
      // Convert using the presented frame's origin, which may predate a sim rebase.
      cameraCenter.x = cameraFrame.focusX + cameraFrame.frameOriginX;
      cameraCenter.z = cameraFrame.focusZ + cameraFrame.frameOriginZ;
    } else {
      tableLookAtOrigin(state, player.pos, cameraCenter);
    }
    const hasCameraLeg = cameraCenter.x !== player.pos.x || cameraCenter.z !== player.pos.z;
    let envelope = state;
    if (cameraFrame) {
      transportedEnvelope.camera = cameraFrame;
      transportedEnvelope.settings = state.settings;
      transportedEnvelope.entities = state.entities;
      transportedEnvelope.playerId = player.id;
      envelope = transportedEnvelope;
    }
    const radius = presentationCollectRadius(envelope);
    const radiusSquared = radius * radius;
    const glass = presentationGlassCorner(envelope);
    const simTime = Number.isFinite(state.simTime) ? state.simTime : finite(state.tick) / 60;
    const rockSpeed = field?.maxRockSpeed ?? 0;
    const oldest = Number.isFinite(field?.minDriftRockLastExactT) ? field.minDriftRockLastExactT : simTime;
    const shelfDrift = rockSpeed * Math.max(0, simTime - oldest);
    const scanRadius = Math.max(radius, glass + (tableTravelSpeed(state) + rockSpeed)
      * TABLE_COLLECT_HORIZON_SECONDS) + shelfDrift + ASTEROID_FIELD_CELL;
    // Cache only the broadphase superset. Exact runway and current ownership are
    // evaluated on each collect. Separate walks avoid scanning the gap during
    // a long camera offset, and overlapping walks still produce one source row.
    refreshWalk(playerWalk, state, field, player.pos, scanRadius);
    const needsCameraWalk = hasCameraLeg && !containsWalk(playerWalk, field, cameraCenter, scanRadius);
    if (needsCameraWalk) refreshWalk(cameraWalk, state, field, cameraCenter, scanRadius);

    const rocks = [];
    included.clear();
    const pvx = finite(player.vel?.x);
    const pvz = finite(player.vel?.z);
    const walks = needsCameraWalk ? [playerWalk, cameraWalk] : [playerWalk];
    for (const { candidates } of walks) {
      for (const row of candidates) {
        if (row.alive === false || row.liveEntityId != null || row._noMesh === true
          || field.byId.get(row.id) !== row || (needsCameraWalk && included.has(row.id))) continue;
        const pose = ledgerAwarePos(row, state);
        const vx = finite(row.vel?.x) - pvx;
        const vz = finite(row.vel?.z) - pvz;
        const glassRadius = glass + row.radius;
        if (!reachesRunway(pose, player.pos, vx, vz, radiusSquared, glassRadius)
          && !(hasCameraLeg && reachesRunway(pose, cameraCenter, vx, vz, radiusSquared, glassRadius))) continue;

        const life = fieldRockPresentationLife(row);
        const live = state.entities.get(row.id);
        if (live && live.alive !== false) continue;
        const snapshot = rockSnapshot(row, life, snapshots.get(row));
        if (!snapshot) return unavailable(`Adventure field rock ${row.id} requires a native visual owner`);
        snapshots.set(row, snapshot);
        if (needsCameraWalk) included.add(row.id);
        rocks.push(snapshot);
      }
    }

    rocks.sort((a, b) => a.id - b.id);
    if (previous?.rocks.length === rocks.length && rocks.every((row, index) => row === previous.rocks[index])) {
      return previous;
    }
    previous = Object.freeze({ status: 'ready', rocks: Object.freeze(rocks) });
    return previous;
  };
}
