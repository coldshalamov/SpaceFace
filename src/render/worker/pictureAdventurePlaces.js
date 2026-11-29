import { ADVENTURE_PLACE_PICTURE_LIMIT } from '../../runtime/adventurePlacePicture.js';

// The combined roster is local to the draw worker. This recipe marker never
// enters the packet codec, and its appearance revision owns native asset changes.
const placeRecipe = Object.freeze({ key: Number.MAX_SAFE_INTEGER });
const fieldRecipe = Object.freeze({ key: Number.MAX_SAFE_INTEGER - 1 });
const farRecipe = Object.freeze({ key: Number.MAX_SAFE_INTEGER - 2 });

export function createPictureAdventureRoster() {
  let lastPlace;
  let lastField;
  let lastFar;
  let epoch;
  let supplemental = new Map();
  let appearanceRevision = 0;
  const byId = new Map();
  const entities = [];
  const offSectorStations = [];
  const view = { byId, entities, active: true, coverageTick: 0, epoch: 0 };

  return function combine(actors, scene) {
    const { placePicture: place, fieldPicture: field, farPicture: far } = scene;
    if (place?.status !== 'ready' || !Array.isArray(place.places) || place.places.length > ADVENTURE_PLACE_PICTURE_LIMIT
      || field?.status !== 'ready' || !Array.isArray(field.rocks)
      || far?.status !== 'ready' || !Array.isArray(far.actors) || actors?.active !== true) return null;
    if (place !== lastPlace || field !== lastField || far !== lastFar || actors.epoch !== epoch) {
      const next = new Map();
      for (const [rows, recipe] of [[place.places, placeRecipe], [field.rocks, fieldRecipe], [far.actors, farRecipe]]) {
        for (const row of rows) {
          if (!row) return null;
          const { source, id, occupantGeneration, pos, rot, radius, type, data,
            factionId, team, placeTargetRadius, fieldRockLife } = row;
          const sameEpoch = epoch === actors.epoch;
          const prior = sameEpoch ? supplemental.get(id) : null;
          if (!Number.isSafeInteger(id) || id <= 0 || next.has(id) || row.alive !== true || !data
            || !Number.isFinite(pos?.x) || !Number.isFinite(pos?.z) || !Number.isFinite(rot)
            || !(radius > 0 && Number.isFinite(radius))) return null;
          if (recipe === placeRecipe && ((source !== 'entity' && source !== 'dressing')
            || (type !== 'fx' && type !== 'prop') || (source === 'entity' && occupantGeneration == null))) return null;
          if (recipe === fieldRecipe && (type !== 'asteroid' || row.fieldResident !== true || fieldRockLife == null)) return null;
          if (recipe === farRecipe && (source !== 'far' || row.farResident !== true
            || (type !== 'ship' && type !== 'drone' && type !== 'wreck'))) return null;
          const generation = fieldRockLife ?? occupantGeneration ?? 1;
          if (!Number.isSafeInteger(generation) || generation <= 0) return null;
          if (prior?.row === row && prior.actor.visualRecipe === recipe) {
            next.set(id, prior);
            continue;
          }
          const { worldSitePresentation, ...visualData } = data;
          const siteVisual = worldSitePresentation && [worldSitePresentation.stageId,
            worldSitePresentation.fixtures, worldSitePresentation.animations];
          const identity = JSON.stringify([source, type, radius, factionId, team, row.hullDefId,
            row.trafficRole, placeTargetRadius, visualData, siteVisual]);
          const revision = prior?.identity === identity && prior.actor.occupantGeneration === generation
            && prior.actor.visualRecipe === recipe ? prior.actor.appearanceRevision : ++appearanceRevision;
          next.set(id, { row, identity, actor: { ...row, isAdventurePlace: recipe === placeRecipe,
            worldEpoch: actors.epoch, occupantGeneration: generation, birthTick: 0, visualRecipe: recipe,
            appearanceRevision: revision } });
        }
      }
      supplemental = next;
      lastPlace = place;
      lastField = field;
      lastFar = far;
      epoch = actors.epoch;
    }

    entities.length = 0;
    offSectorStations.length = 0;
    byId.clear();
    for (const actor of actors.entities) {
      if (supplemental.has(actor.id) || actors.byId.get(actor.id) !== actor) return null;
      byId.set(actor.id, actor);
      const homeSectorId = actor.homeSectorId ?? actor.data?.homeSectorId;
      // The authority preloads neighboring station and gate lives into the
      // packet before travel. Each picture owns the active sector's roots.
      if (actor.type === 'station' && (actor.data?.stationId || actor.data?.isGate === true)
          && homeSectorId && homeSectorId !== scene.sectorId) offSectorStations.push(actor.id);
      else entities.push(actor);
    }
    if (actors.byId.size !== byId.size) return null;
    for (const id of offSectorStations) byId.delete(id);
    for (const { id, occupantGeneration } of scene.requiredPlaces ?? []) {
      if (byId.get(id)?.occupantGeneration !== occupantGeneration) return null;
    }
    for (const { actor } of supplemental.values()) {
      byId.set(actor.id, actor);
      entities.push(actor);
    }
    view.coverageTick = actors.coverageTick;
    view.epoch = actors.epoch;
    return view;
  };
}
