export const HELIOS_SECTOR_ID = 'sector_helios_prime';
export const HELIOS_STATION_ID = 'station_helios';
export const HELIOS_ARRIVAL_PLANET_SCREEN_X = 0.62;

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
