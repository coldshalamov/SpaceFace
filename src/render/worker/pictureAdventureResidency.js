import { isFirstFlightCookEntity } from '../partsLibrary.js';
import {
  TABLE_BUILD_URGENT_SECONDS, TABLE_COLLECT_HORIZON_SECONDS, TABLE_REFERENCE_SPEED_WU,
  TABLE_RESIDENCY_PREFETCH_SECONDS, timeToEnterRadiusSeconds,
} from '../tabletopPolicy.js';
import {
  admissionVisualRadiusWu, entityIsOnReadableGlassScan, entityTimeToGlassSeconds,
  entityWithinPlayerRadiusScan, isFirstFlightProtectedEntity, isHoldExemptMeshBuildCore,
  makeHoldExemptScanContext, playerPlanarDistance, renderResidencyRadius, scanEnvPlayer,
} from '../runtime/residencyAdmissionQueries.js';

const vector = point => Number.isFinite(point?.x) && Number.isFinite(point?.z);
const positive = value => Number.isFinite(value) && value > 0;
const CONTACT_REACH_WU = 600;

function isSpatialLiveActor(actor) {
  return actor.fieldResident !== true && actor.farResident !== true
    && (actor.type === 'asteroid' || (actor.type === 'fx' && actor.data?.persistenceOwner === 'spectrum'));
}

export function pictureAdventureActorUsesSpatialResidency(actor, spatialLiveActors) {
  return actor.isAdventurePlace === true || (spatialLiveActors && isSpatialLiveActor(actor));
}

/** Choose which manifest and opted-in live bodies need roots at the selected camera. */
export function createPictureAdventureResidency(settings, spatialLiveActors = false) {
  return function select(residencyRoster, descriptor, frame, simTime, residentRootFor, mustDrawIds, {
    opening = false, targetId = null, playerMaxSpeed = null, visibleLiveActor = null,
  } = {}) {
    const player = residencyRoster?.byId?.get(descriptor?.playerId);
    const liveZoom = frame?.liveZoom ?? frame?.displayedZoom;
    const fov = frame?.fov ?? frame?.displayFov;
    if (!vector(player?.pos) || player.alive === false || !Array.isArray(residencyRoster.entities)
      || typeof descriptor?.sectorId !== 'string' || !Number.isFinite(simTime)
      || (descriptor.playerGeneration != null && player.occupantGeneration !== descriptor.playerGeneration)
      || (frame?.playerId != null && frame.playerId !== player.id)
      || (frame?.playerGeneration != null && frame.playerGeneration !== player.occupantGeneration)
      || (frame?.sectorId != null && frame.sectorId !== descriptor.sectorId)
      || (frame?.enterSerial != null && frame.enterSerial !== descriptor.enterSerial)
      || ![frame?.focusX, frame?.focusZ, frame?.frameOriginX, frame?.frameOriginZ, frame?.tilt].every(Number.isFinite)
      || !Number.isFinite(frame.focusX + frame.frameOriginX) || !Number.isFinite(frame.focusZ + frame.frameOriginZ)
      || !positive(frame.zoom) || !positive(liveZoom) || !positive(frame.aspect) || !positive(fov) || fov >= 180) return null;

    const selectedPlayer = positive(playerMaxSpeed) ? { ...player, maxSpeed: playerMaxSpeed } : player;
    const state = {
      settings, simTime, playerId: player.id,
      player: { targetId },
      entities: new Map([[player.id, selectedPlayer]]),
      mode: opening ? 'loading' : 'flight',
      world: { currentSectorId: descriptor.sectorId, frameOrigin: { x: frame.frameOriginX, z: frame.frameOriginZ } },
      camera: {
        focus: { x: frame.focusX, z: frame.focusZ },
        zoom: frame.zoom, liveZoom, composedZoom: frame.composedZoom, fov, aspect: frame.aspect, tilt: frame.tilt,
      },
    };
    const scan = makeHoldExemptScanContext(state);
    const playerEnv = scanEnvPlayer(state, scan);
    const liveSpeed = Math.hypot(scan.env.pvx, scan.env.pvz);
    const contactSpeed = Math.max(Number.isFinite(liveSpeed) ? liveSpeed : 0,
      positive(selectedPlayer.maxSpeed) ? selectedPlayer.maxSpeed : TABLE_REFERENCE_SPEED_WU);
    const evictRadius = renderResidencyRadius(state, 'evict');
    const required = new Set();
    const queued = [];
    const keep = new Set();
    const outsideGlass = () => false;
    const cameraAdmission = () => scan.env;
    const playerAdmission = () => playerEnv;

    for (const actor of residencyRoster.entities) {
      if (!pictureAdventureActorUsesSpatialResidency(actor, spatialLiveActors)
          || actor.alive === false || actor._noMesh === true) continue;
      const root = residentRootFor?.(actor.id, actor.occupantGeneration);
      const place = {
        ...actor,
        dressingResident: actor.dressingResident === true || actor.source === 'dressing',
        mesh: root ?? actor.mesh,
      };
      if (place.dressingResident && place.collides == null) place.collides = false;
      const playerDistance = playerPlanarDistance(place, state);
      const visualRadius = admissionVisualRadiusWu(place);
      const liveActor = spatialLiveActors && isSpatialLiveActor(actor);
      // The native pending boundary estimates the diagonal of a declared place
      // envelope. Apply that floor before a root exists to supply its bounds.
      place.radius = Math.max(place.radius, visualRadius);
      const readable = entityIsOnReadableGlassScan(place, state, scan)
        || (liveActor && visibleLiveActor?.(place, visualRadius));
      const contactGap = playerDistance - visualRadius - CONTACT_REACH_WU;
      const localContact = place.collides !== false && contactGap <= 0;
      const horizon = place.dressingResident ? TABLE_COLLECT_HORIZON_SECONDS : TABLE_RESIDENCY_PREFETCH_SECONDS;
      // Input can turn toward any solid place before the next sample. Grade its
      // earliest contact deadline even when the player is currently stationary.
      const incoming = liveActor && place.collides !== false
        && vector(place.vel) && vector(player.vel)
        ? timeToEnterRadiusSeconds(place.pos.x - player.pos.x, place.pos.z - player.pos.z,
          place.vel.x - player.vel.x, place.vel.z - player.vel.z, CONTACT_REACH_WU + visualRadius, horizon)
        : Infinity;
      const contactArrival = place.collides === false ? Infinity : Math.min(incoming, Math.max(0, contactGap) / contactSpeed);
      if (mustDrawIds?.has(actor.id) || readable || localContact || incoming <= TABLE_BUILD_URGENT_SECONDS
        || (opening && (isFirstFlightCookEntity(place, state) || isFirstFlightProtectedEntity(place)))) {
        required.add(actor.id);
      } else if (contactArrival <= horizon || entityWithinPlayerRadiusScan(place, state, scan.prefetchRadius, scan)
        || isHoldExemptMeshBuildCore(place, state, null, outsideGlass, cameraAdmission)
        || (playerEnv && isHoldExemptMeshBuildCore(place, state, null, outsideGlass, playerAdmission))) {
        const cameraArrival = entityTimeToGlassSeconds(place, scan.env, state, horizon);
        const playerArrival = playerEnv ? entityTimeToGlassSeconds(place, playerEnv, state, horizon) : Infinity;
        const cameraDistance = Math.hypot(place.pos.x - scan.lookOrigin.x, place.pos.z - scan.lookOrigin.z);
        queued.push({ id: actor.id, seconds: Math.min(cameraArrival, playerArrival, contactArrival),
          distance: Math.max(0, Math.min(cameraDistance, playerDistance) - visualRadius) });
      } else if (root && entityWithinPlayerRadiusScan(place, state, evictRadius, scan)) {
        // Static fx/props use normal eviction hysteresis. Native persistent
        // landmark retention is station/planet-only and lives in the live layer.
        keep.add(actor.id);
      }
    }
    queued.sort((a, b) => a.seconds === b.seconds ? a.distance - b.distance : a.seconds - b.seconds);
    return { required, prefetch: new Set(queued.map(({ id }) => id)), keep };
  };
}
