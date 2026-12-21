export const HELIOS_SECTOR_ID = 'sector_helios_prime';
export const HELIOS_STATION_ID = 'station_helios';
export const HELIOS_ARRIVAL_PLANET_SCREEN_X = 0.29;

/** The renderer calls this after snapping to the pilot on a live sector entry. */
export function heliosArrivalFraming(state, { sectorId, enterEpoch }, camera) {
  const render = state.render;
  if (sectorId !== HELIOS_SECTOR_ID || state.run?.kind !== 'adventure'
    || !render || render.heliosArrival || enterEpoch !== state.world?.enterSerial
    || (Number.isSafeInteger(render.continueRestoreLoadingGeneration)
      && render.continueRestoreLoadingGeneration === render.admissionRunGeneration)) return false;

  const station = state.entityList.find((entity) =>
    entity.type === 'station' && entity.alive !== false && entity.data?.stationId === HELIOS_STATION_ID);
  if (!station) return false;
  if (!camera.requestLook({
    kind: 'framing',
    subject: {
      pos: { x: station.pos.x, z: station.pos.z },
      screenX: 0.35,
      focusZOffset: -38,
      distance: 390,
      inputSequence: state.input?._activitySeq ?? 0,
    },
  })) return false;

  render.heliosArrival = { enterEpoch, lightStartS: null, planetPlaced: false };
  return true;
}

export function pilotInterruptsHeliosArrival(input, inputSequence) {
  if (!input || input.blocked) return false;
  if ((input._activitySeq ?? 0) !== inputSequence || input.aimIntentActive
    || input.fire || input.boost || input.brake || input.manualFlightInput
    || input.moveX || input.moveZ || (input.turnIntent && !input.turnIntentFromAim)) return true;
  for (const action in input.actions) {
    const value = input.actions[action];
    if (value === true || value?.pressed || value?.held) return true;
  }
  return !!input.actions?.reelDelta;
}

export const VESTA_SECTOR_ID = 'sector_vesta_forge';
export const CROWN_POI_ID = 'poi_vesta_furnace_crown';
// The Crown's authored visual radius (sectorAnchors poi_vesta_furnace_crown): the beat
// distance keeps the whole 440 WU crown inside a 16:9 frame with margin, verified by
// projection in test/vesta-crown-arrival-frame.test.mjs.
export const CROWN_ARRIVAL_DISTANCE_WU = 620;
// The ~3300 WU ride home after the hold gets its own slow swoop instead of the framing
// kind's 0.35 s settle, which would whip across the sector.
export const CROWN_ARRIVAL_RETURN_S = 1.6;

/**
 * Furnace Crown arrival reveal: a Helios gate arrival seats the pilot ~3300 WU from the
 * Crown (world.js stamps state.render.vestaCrownGateArrivalEpoch for exactly this enter),
 * so the ordinary chase framing never shows it. Hold one framing look centred on the
 * Crown, then return to ordinary flight camera. The renderer tail calls this once, after
 * the player snap; the look is the same director framing kind as the Helios arrival,
 * pilot input cancels it the same way, and each later gate arrival earns its own beat.
 */
export function vestaCrownArrivalFraming(state, { sectorId, enterEpoch }, camera) {
  const render = state.render;
  if (sectorId !== VESTA_SECTOR_ID || state.run?.kind !== 'adventure'
    || !render || render.vestaCrownGateArrivalEpoch !== enterEpoch
    || enterEpoch !== state.world?.enterSerial
    || render.vestaCrownArrival?.enterEpoch === enterEpoch
    || (Number.isSafeInteger(render.continueRestoreLoadingGeneration)
      && render.continueRestoreLoadingGeneration === render.admissionRunGeneration)) return false;

  const crown = state.entityList.find((entity) =>
    entity.alive !== false && entity.data?.poiId === CROWN_POI_ID
    && entity.data?.sectorId === VESTA_SECTOR_ID && entity.pos
    && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z));
  if (!crown) return false;
  if (!camera.requestLook({
    kind: 'framing',
    returnS: CROWN_ARRIVAL_RETURN_S,
    subject: {
      pos: { x: crown.pos.x, z: crown.pos.z },
      screenX: 0.5,
      focusZOffset: 0,
      distance: CROWN_ARRIVAL_DISTANCE_WU,
      inputSequence: state.input?._activitySeq ?? 0,
    },
  })) return false;

  render.vestaCrownArrival = { enterEpoch };
  return true;
}
