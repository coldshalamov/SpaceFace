import { stableEntityKeyOf } from '../../src/core/stableEntityIdentity.js';
import { isHostileToPlayer } from '../../src/systems/scannerReadModel.js';

// The reload lock is not a whole-world snapshot. Adventure saves intentionally regenerate the
// ambient sector; the comparable set is the stable-identity delta play can observe.
export function persistentEntityFacts(state, entity) {
  if (!entity || entity.isPlayer || entity.id === state.playerId) return null;
  const key = stableEntityKeyOf(entity);
  if (!key) return null;
  const data = entity.data || {};
  const flags = entity.flags || {};
  const player = state.entities && state.entities.get(state.playerId);
  const playerTeam = player ? player.team : 1;
  let engaged = false;
  if ((entity.type === 'ship' || entity.type === 'drone') && player && player.pos && entity.pos
    && isHostileToPlayer(entity, playerTeam, state)) {
    const combat = data.combat || {};
    const dx = entity.pos.x - player.pos.x;
    const dz = entity.pos.z - player.pos.z;
    engaged = combat.targetId === state.playerId || combat.lockTarget === state.playerId
      || dx * dx + dz * dz <= 1000 * 1000;
  }
  const resourceTouched = entity.type === 'asteroid' && !!(data.resourceBodyId || data.tethered
    || data.displaced || data.tracked || data.playerModified || data.missionOwned || data.authoredBoulderId);
  const durable = !!(data.worldRecordId || data.jobId || data.missionId || flags.persistent
    || flags.missionPinned || data.oneOffId || data.spawnedOnce);
  if (!durable && !resourceTouched && !engaged) return null;
  const facts = {
    type: entity.type,
    alive: entity.alive !== false,
    x: entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : null,
    z: entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : null,
    vx: entity.vel && Number.isFinite(entity.vel.x) ? entity.vel.x : null,
    vz: entity.vel && Number.isFinite(entity.vel.z) ? entity.vel.z : null,
    rot: Number.isFinite(entity.rot) ? entity.rot : null,
    angVel: Number.isFinite(entity.angVel) ? entity.angVel : null,
    hull: Number.isFinite(entity.hull) ? entity.hull : null,
    shield: Number.isFinite(entity.shield) ? entity.shield : null,
    jobId: data.jobId ?? null,
    missionId: data.missionId ?? null,
  };
  if (entity.type === 'asteroid') {
    facts.oreHp = Number.isFinite(data.oreHP) ? data.oreHP : (Number.isFinite(entity.oreHp) ? entity.oreHp : null);
    facts.oreHpMax = Number.isFinite(data.oreHPMax) ? data.oreHPMax : (Number.isFinite(entity.oreHpMax) ? entity.oreHpMax : null);
    facts.yieldU = Number.isFinite(data.yieldU) ? data.yieldU : (Number.isFinite(entity.yieldU) ? entity.yieldU : null);
    facts.resourceBodyId = data.resourceBodyId ?? null;
  }
  return [key, facts];
}

export function persistentSnapshot(state) {
  const out = {};
  for (const entity of state.entityList) {
    const row = persistentEntityFacts(state, entity);
    if (row) out[row[0]] = row[1];
  }
  return out;
}

export function comparePersistentSnapshots(main, rel) {
  const a = main && typeof main === 'object' ? main : null;
  const b = rel && typeof rel === 'object' ? rel : null;
  if (!a || !b) return { identical: false, differences: ['missing persistent-set snapshot'] };
  const differences = [];
  // The uninterrupted run defines the stable persistent set. Save serialization can itself
  // stamp/capture additional ambient bodies; those belong to regeneration unless they were
  // already stable in the run being interrupted.
  for (const key of Object.keys(a).sort()) {
    const av = a[key]; const bv = b[key];
    if (!av) differences.push(`${key}: absent in straight run, present after reload`);
    else if (!bv) differences.push(`${key}: present in straight run, absent after reload`);
    else {
      for (const field of [...new Set([...Object.keys(av), ...Object.keys(bv)])].sort()) {
        if (JSON.stringify(av[field]) !== JSON.stringify(bv[field])) {
          differences.push(`${key}.${field}: ${JSON.stringify(av[field])} -> ${JSON.stringify(bv[field])}`);
          break;
        }
      }
    }
    if (differences.length >= 8) break;
  }
  return { identical: differences.length === 0, differences };
}
