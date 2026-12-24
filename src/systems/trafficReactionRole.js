// Reaction hooks share the same hull exclusions and role spelling. Only
// role strings are memoized. Damage, job ownership and cargo stay live.
export function reactionHull(e, state) {
  if (!e || e.alive === false || e.type !== 'ship' || !e.pos || (state && e.id === state.playerId)) return false;
  const d = e.data;
  return !d || !(d.playerOwned || d.wingman || d.isGate || d.isWormhole || d.disabled || d.derelict);
}

export const LOADED_HAULER_ROLES = Object.freeze(['hauler', 'ore_carrier', 'tanker', 'freighter', 'arclight']);
const CIVILIAN_ROLES = ['hauler', 'courier', 'miner', 'trader', 'tourist', 'tug',
  'ore_carrier', 'prospector', 'civilian'];
const SERVICE_ROLES = ['shuttle', 'salvor', 'tender', 'sweeper'];
const byRole = new Map();

export function reactionRole(data, rec, includeJob = false) {
  const key = String(rec?.role || data?.trafficRole || (includeJob && data?.jobKind)
    || data?.role || data?.ai?.role || data?.ai?.archetype || '');
  return classifyRole(key);
}

function classifyRole(key) {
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
    customs: role.includes('customs'),
    civilian: CIVILIAN_ROLES.some(name => role.includes(name)),
    service: SERVICE_ROLES.some(name => role.includes(name)),
  });
  if (byRole.size < 64) byRole.set(key, result);
  return result;
}

// An incident can recruit local service crews and excludes Customs. Road
// rage uses the narrower lane roster and only its original patrol exclusion.
function civilian(entity, incident) {
  if (!entity || entity.type !== 'ship' || entity.alive === false || entity.team === 1) return false;
  const data = entity.data || {};
  const ai = data.ai || {};
  if (ai.lawful === true || ai.hostile === true || data.isHostile === true) return false;
  const role = classifyRole(String(data.trafficRole || data.role || data.presentationRole || ai.role || ai.archetype || ''));
  if (role.patrol || (incident && role.customs)) return false;
  return entity.team === 2 || ai.spawnContext === 'convoy_civilian' || role.civilian || (incident && role.service);
}

export const isCivilianShip = entity => civilian(entity, true);
export const isRoadCivilian = entity => civilian(entity, false);
export const isSurvivalCohort = entity => entity?.data?.runCohort === 'survival';

export function isEntityDisabled(entity) {
  if (!entity || entity.alive === false) return true;
  const data = entity.data || {};
  if (data.disabled || data.derelict || data.engineDead || data.deadInWater || data.surrendered) return true;
  if (entity.flags && (entity.flags.disabled || entity.flags.derelict)) return true;
  return !!(data.hp != null && data.maxHp && data.hp <= data.maxHp * 0.25);
}

// Spill and wreck witnesses use only the entity flags above. Moving traffic
// also checks hull damage and, when a combat state is available, the drive.
export function isShipDisabled(entity, state = null) {
  if (!entity || entity.alive === false || entity.type !== 'ship') return false;
  if (isEntityDisabled(entity)) return true;
  if (entity.hull != null && entity.hullMax && entity.hull <= entity.hullMax * 0.25) return true;
  const drive = state?.combat?.entities?.[entity.id]?.subsystems?.subsystem_drive;
  return drive?.destroyed === true || drive?.effectiveDisabled === true;
}

export function stationIdentity(station) {
  if (!station) return null;
  const data = station.data || {};
  const id = data.stationId || data.id || station.id;
  return id == null ? null : String(id);
}
