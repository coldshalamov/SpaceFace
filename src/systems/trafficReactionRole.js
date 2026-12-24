// Reaction hooks share the same hull exclusions and role spelling. Only
// role strings are memoized. Damage, job ownership and cargo stay live.
export function reactionHull(e, state) {
  if (!e || e.alive === false || e.type !== 'ship' || !e.pos || (state && e.id === state.playerId)) return false;
  const d = e.data;
  return !d || !(d.playerOwned || d.wingman || d.isGate || d.isWormhole || d.disabled || d.derelict);
}

export const LOADED_HAULER_ROLES = Object.freeze(['hauler', 'ore_carrier', 'tanker', 'freighter', 'arclight']);
const byRole = new Map();

export function reactionRole(data, rec, includeJob = false) {
  const key = String(rec?.role || data?.trafficRole || (includeJob && data?.jobKind)
    || data?.role || data?.ai?.role || data?.ai?.archetype || '');
  const cached = byRole.get(key);
  if (cached) return cached;
  const role = key.toLowerCase();
  const hauler = role.includes('hauler') || role.includes('freighter');
  const freight = hauler || role.includes('tanker');
  const result = Object.freeze({
    freight,
    tug: role.includes('tug'),
    yank: hauler || role.includes('tug'),
    oncoming: freight || role.includes('ore_carrier') || role.includes('cargo'),
    tailgater: LOADED_HAULER_ROLES.some(name => role.includes(name)),
    patrol: role.includes('patrol') || role.includes('police') || role.includes('security'),
    miner: role.includes('miner') || role.includes('prospector'),
  });
  if (byRole.size < 64) byRole.set(key, result);
  return result;
}
