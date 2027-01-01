const BERTH = 'station_helios';
const PARTS = ['mod_hull_patch_kit_s', 'mod_shield_liner_s', 'mod_veil_step'];
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const offset = (p, x, z) => ({ x: p.x + x, z: p.z + z });
const find = (state, role) => state.entityList.find(e => e.alive && e.data?.hourRole === role);
const port = state => state.entityList.find(e => e.alive && e.data?.stationId === BERTH && e.type === 'station');

// The lean is a bearing, never a waypoint override. Charting a detour keeps it.
export function hourLean(state) {
  const h = state.onboarding?.hour;
  if (!h) return null;
  switch (h.beat) {
    case 'lean': case 'meal': return find(state, 'engine')?.pos || h.first;
    case 'tin': return find(state, 'tin')?.pos;
    case 'job': return find(state, 'load')?.pos;
    case 'raid': return find(state, 'raider')?.pos;
    case 'feed': return h.core;
    case 'wall': return find(state, PARTS[1])?.pos;
    case 'beyond': return find(state, 'next')?.pos || state.entityList.find(e => e.alive && e.data?.isGate)?.pos;
    default: return port(state)?.pos;
  }
}

export { BERTH, PARTS, distance, offset, find, port };
