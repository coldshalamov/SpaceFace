// Adventure enemy senses — the first-hour readability of being seen.
//
// In the persistent world an ordinary ship is not born knowing where you are. It sits unaware
// on its post, grows suspicious when you cross its outer ring, engages when you close inside
// its perception (or when a wingman's call or your own gunfire gives you away), and — leashed
// too far from its post, wounded, or having lost you — turns for home and settles back down.
//
// Law: pure and deterministic on state.simTime only. No DOM, no Three.js, no rng, no writes
// into any serialized shape — per-state records live in a module-scoped WeakMap keyed by the
// state object, so saves never see them. Swarm and 47-A/scripted enemies are exempt: the
// arena owns its own aggression and scripted actors keep their authored behavior.

export const SENSE_STATE = Object.freeze({
  UNAWARE: 'unaware',
  SUSPICIOUS: 'suspicious',
  ENGAGED: 'engaged',
  RETURNING: 'returning',
});

export const DEFAULT_ADVENTURE_PERCEPTION_WU = 900;
export const SUSPICIOUS_RING_MULT = 1.35;
export const SUSPICIOUS_ALERT_S = 2.5;
export const EARSHOT_CALL_WU = 450;
export const ADVENTURE_LEASH_WU = 1800;
export const RETURN_WOUNDED_FRAC = 0.50;
export const LOST_PLAYER_RETURN_S = 8.0;

const recordsByState = new WeakMap();

function recordsFor(state) {
  let recs = recordsByState.get(state);
  if (!recs) {
    recs = new Map();
    recordsByState.set(state, recs);
  }
  return recs;
}

/** Drop every sense record for a state — sector transitions and tests. */
export function resetAdventureSenses(state) {
  if (state) recordsByState.delete(state);
}

/**
 * True only for an ordinary Adventure ship/drone: never the arena, never a scripted,
 * mission, boss, bounty or champion actor — those keep their authored behavior.
 */
export function isAdventureSensesActive(state, entity) {
  if (!state || !entity || entity.id == null) return false;
  if (state.run && state.run.kind === 'survival' && state.run.phase && state.run.phase !== 'inactive') return false;
  if (entity.type !== 'ship' && entity.type !== 'drone') return false;
  if (entity.id === state.playerId) return false;
  const d = entity.data || {};
  if (d.missionTag || d.storyTag || d.scenarioRole || d.encounterId || d.isBoss || d.bountyTarget || d.ambientRaidId || d.swarmChampion) return false;
  return true;
}

function cloakFactor(state, entity, target) {
  try {
    if (target && target.data && target.data.cloakActive === true) return 0.5;
    if (state && state.massline2 && state.massline2.cloak && state.massline2.cloak.active === true) return 0.5;
  } catch (_) { /* presentation probe only */ }
  return 1;
}

/**
 * Evaluate and advance one entity's sense state against a target. Returns a frozen readout;
 * the mutable record lives in the module WeakMap, never on the state.
 */
export function evaluateAdventureSense(state, entity, target, opts = {}) {
  const nowS = Number.isFinite(opts.nowS) ? opts.nowS
    : (Number.isFinite(state && state.simTime) ? state.simTime : 0);
  const recs = recordsFor(state);
  const key = String(entity.id);
  let rec = recs.get(key);
  if (!rec) {
    const home = entity.data && entity.data.ai && entity.data.ai.homePos;
    rec = {
      sense: SENSE_STATE.UNAWARE,
      postX: home && Number.isFinite(home.x) ? home.x : (entity.pos ? entity.pos.x : 0),
      postZ: home && Number.isFinite(home.z) ? home.z : (entity.pos ? entity.pos.z : 0),
      suspiciousSinceS: null,
      lastSeenS: -Infinity,
    };
    recs.set(key, rec);
  }

  const tx = target && target.pos ? target.pos.x : 0;
  const tz = target && target.pos ? target.pos.z : 0;
  const ex = entity.pos ? entity.pos.x : 0;
  const ez = entity.pos ? entity.pos.z : 0;
  const dist = Math.hypot(tx - ex, tz - ez);
  const distFromPost = Math.hypot(ex - rec.postX, ez - rec.postZ);

  let perception = Math.max(150, Number(entity.data && entity.data.ai && entity.data.ai.perceptionRange || entity.sensorRange) || DEFAULT_ADVENTURE_PERCEPTION_WU);
  const stealth = Number.isFinite(opts.stealthFactor) ? opts.stealthFactor : cloakFactor(state, entity, target);
  if (stealth < 1) perception *= Math.max(0.5, stealth);

  // Earshot: a wingman already fighting within call range is the alarm.
  let allyAlerted = opts.allyAlerted === true;
  if (!allyAlerted && state && state.entityList) {
    const team = entity.team;
    for (const other of state.entityList) {
      if (!other || other === entity || other.id == null) continue;
      if (team != null && other.team !== team) continue;
      if (other.type !== 'ship' && other.type !== 'drone') continue;
      if (!other.pos) continue;
      if (Math.hypot(other.pos.x - ex, other.pos.z - ez) > EARSHOT_CALL_WU) continue;
      const allyRec = recs.get(String(other.id));
      if (allyRec && allyRec.sense === SENSE_STATE.ENGAGED) { allyAlerted = true; break; }
    }
  }

  if (opts.recentlyDamaged || allyAlerted || dist <= perception) {
    rec.sense = SENSE_STATE.ENGAGED;
    rec.lastSeenS = nowS;
    rec.suspiciousSinceS = null;
  } else if (rec.sense === SENSE_STATE.ENGAGED) {
    if (distFromPost > ADVENTURE_LEASH_WU
      && ((entity.hullMax > 0 && entity.hull / entity.hullMax < RETURN_WOUNDED_FRAC)
        || (nowS - rec.lastSeenS) > LOST_PLAYER_RETURN_S)) {
      rec.sense = SENSE_STATE.RETURNING;
    }
  } else if (rec.sense === SENSE_STATE.RETURNING) {
    if (distFromPost <= 220) {
      rec.sense = SENSE_STATE.UNAWARE;
      rec.suspiciousSinceS = null;
    }
  } else if (rec.sense === SENSE_STATE.UNAWARE) {
    if (dist <= perception * SUSPICIOUS_RING_MULT) {
      rec.sense = SENSE_STATE.SUSPICIOUS;
      rec.suspiciousSinceS = nowS;
    }
  } else if (rec.sense === SENSE_STATE.SUSPICIOUS) {
    if (dist > perception * SUSPICIOUS_RING_MULT * 1.1) {
      rec.sense = SENSE_STATE.UNAWARE;
      rec.suspiciousSinceS = null;
    } else if ((nowS - rec.suspiciousSinceS) >= SUSPICIOUS_ALERT_S) {
      rec.sense = SENSE_STATE.ENGAGED;
      rec.lastSeenS = nowS;
    }
  }

  return Object.freeze({
    state: rec.sense,
    dist,
    perception,
    distFromPost,
  });
}

/**
 * The engagement-authority adapter: is this actor blocked from offending against the player
 * because its senses have not found them? Anything that is not an ordinary Adventure ship
 * eyeing the player is never blocked here.
 */
export function shouldBlockForAdventureSense(state, entity, target, opts = {}) {
  if (!isAdventureSensesActive(state, entity) || !target || target.id !== (state && state.playerId)) {
    return { blocked: false, sense: SENSE_STATE.ENGAGED };
  }
  const res = evaluateAdventureSense(state, entity, target, opts);
  return { blocked: res.state !== SENSE_STATE.ENGAGED, sense: res.state, detail: res };
}
