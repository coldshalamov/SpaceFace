import { reactiveHabitatFor } from '../data/reactiveMatter/habitats.js';
import { modelById } from '../data/reactiveMatter/models.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

const emptyReserve = Object.freeze([]);

function anchoredHabitatPlace(sectorId) {
  if (typeof sectorId !== 'string') return null;
  const habitat = reactiveHabitatFor(sectorId);
  const place = habitat?.bodies?.find(row => row.id === 'crane' && row.anchored === true
    && row.reactiveMachine && typeof row.placeId === 'string' && row.placeId.length > 0);
  const model = place && modelById(place.modelId);
  if (!model?.anchored || !Number.isFinite(model.radius) || model.radius <= 0) return null;
  return { habitat, place, model, key: `reactive:${sectorId}:${place.id}` };
}

/** Visual-only opening reserve. The native reactive system still creates the real body on its first step. */
export function adventureReactivePlaceReserveSpecs(sectorId) {
  const anchor = anchoredHabitatPlace(sectorId);
  if (!anchor) return emptyReserve;
  const { habitat, place, model, key } = anchor;
  const pos = sectorLocalToGlobalForSector({ x: habitat.x + place.x, z: habitat.z + place.z }, sectorId);
  return Object.freeze([Object.freeze({
    id: `adventure-place-reserve:${key}`,
    type: 'fx', isAdventurePlace: true, source: 'entity', alive: true,
    team: 0, factionId: null, collides: true, homeSectorId: sectorId,
    radius: model.radius, pos: Object.freeze({ x: pos.x, z: pos.z }),
    rot: 0, vel: Object.freeze({ x: 0, z: 0 }),
    data: Object.freeze({ placeId: place.placeId, homeSectorId: sectorId, reactivePlaceKey: key }),
  })]);
}

/** Recognize only a native named habitat owner. A restored fit still needs exact composition matching. */
export function adventureReactivePlaceKeyForEntity(entity) {
  const data = entity?.data;
  if (entity?.type !== 'fx' || entity.alive === false || entity.collides !== true
      || entity.physicsBody?.dynamic !== false || data?.persistenceOwner !== 'reactiveMatter'
      || data.reactiveMatter?.anchored !== true || data.reactiveMatter.runtime === true) return null;
  const anchor = anchoredHabitatPlace(data.homeSectorId);
  if (!anchor || data.reactiveMatter.key !== anchor.key || data.reactiveMachine?.key !== anchor.key
      || data.landmarkId !== anchor.key || data.reactiveMatter.modelId !== anchor.place.modelId
      || data.placeId !== anchor.place.placeId) return null;
  return anchor.key;
}
