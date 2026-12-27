// ?bigSwarm=1: the big light swarm for this launch only. It has a key of its own because the player's
// profile carries gameplay.lightSwarm and must not learn a value from a web address.
export function applyBigSwarmFlag(state, search, write = null) {
  if (new URLSearchParams(search || '').get('bigSwarm') !== '1') return false;
  const gameplay = state?.settings?.gameplay;
  if (!gameplay) return false;
  gameplay.bigSwarmLaunch = true;
  // The sim worker keeps its own copy of the settings.
  write?.(state, 'settings.gameplay.bigSwarmLaunch', true);
  return true;
}

/** Is the big swarm on: chosen in Settings, or asked for by this launch. */
export function bigSwarmOn(settings) {
  const g = settings?.gameplay;
  return g?.lightSwarm === true || g?.bigSwarmLaunch === true;
}
