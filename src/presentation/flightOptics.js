// The projected lock, flight instruments and round plate change over
// together, halfway through the actual camera blend.
export function pilotViewMix(state) {
  const mix = state?.camera?.viewMix;
  return Number.isFinite(mix) ? Math.min(1, Math.max(0, mix)) : state?.camera?.viewKind === 'racing' ? 1 : 0;
}

/** Adventure keeps the swarm from the pilot until the first encounter. */
export function pointerAsleep(state) {
  const bond = state?.player?.pointerBond;
  return !!bond && bond.awake !== true && (state.run?.kind ?? 'adventure') === 'adventure';
}

export function flightOptics(state) {
  return pilotViewMix(state) >= 0.5 || pointerAsleep(state) ? 'pilot' : 'companion';
}
