// W04 point-defense screen policy — pure functions, no world root.
//
// Protection geometry: a defended radius around the escorted charge (ward).
// Target policy: prioritize threats that have entered the screen.
// Saturation: a two-charge acquisition budget with deterministic recovery over sim ticks.
//
// Honest v1: shipped weapons do not consume weapon.intercepts for projectile
// kill/divert at runtime (data-only flag). This module implements
// priority-targeting + recovery-charge cap + doctrine distinction. Projectile
// contacts, when present in the sensor frame, score highest inside the screen.

import { ContactKind, distance2, finite, stableId } from './contracts.js';
import { pairRadius } from '../data/aiBehaviours.js';
import { indexedShipLikeScan } from '../world/livingWorldViews.js';
import { isHostileForAI } from './engagementAuthority.js';

export const PD_SCREEN_DEFAULT_RADIUS = 320;
export const PD_SCREEN_MAX_INTERCEPTS = 2;
export const PD_SCREEN_RECOVERY_TICKS = 45;
export const PD_ROLE_IDS = Object.freeze(new Set(['pd_screen_escort']));

/**
 * True when this actor should run PD screen policy (archetype / loot table / flag).
 */
export function isPdScreenActor(entityOrSelf) {
  if (!entityOrSelf) return false;
  if (entityOrSelf.pdScreen === true) return true;
  const data = entityOrSelf.data || null;
  if (data && data.pdScreen === true) return true;
  const role = String(
    (data && (data.lootTableId || data.enemyTypeId || data.role))
    || entityOrSelf.lootTableId
    || entityOrSelf.role
    || '',
  );
  if (PD_ROLE_IDS.has(role)) return true;
  const tags = data && Array.isArray(data.tags) ? data.tags : null;
  if (tags && tags.includes('pd_screen')) return true;
  return false;
}

/**
 * Resolve the escorted charge (ward) for a PD actor.
 * Prefer explicit escortTargetId / activity.targetId / squad leader.
 */
export function resolvePdCharge(self, state, perception = null) {
  // An incident can make two coarse-team/squad peers enemies. Revalidate every ward
  // source through the same live relation that chooses threats before protecting it.
  const eligible = (entity) => entity && entity.alive !== false && entity !== self
    && !isHostileForAI(state, self, entity);
  const data = (self && self.data) || {};
  const ai = data.ai || {};
  const guard = data.swarmSpecialist?.kind === 'warden' ? data.swarmSpecialist : null;
  const linked = guard ? guard.targetId ?? guard.wardCandidateId : null;
  const explicit = linked != null ? linked : ai.escortTargetId != null ? ai.escortTargetId
    : (ai.activity && ai.activity.targetId != null ? ai.activity.targetId : null);
  if (explicit != null && state && state.entities && state.entities.get) {
    const ent = state.entities.get(explicit);
    if (eligible(ent)) return ent;
  }
  // One roster pass serves both ward rules on the identical snapshot: squad precedence
  // (first leader, else first member) outranks the best-ally score, as the former two walks did.
  const squadId = ai.squadId;
  const wantSquad = squadId != null && state;
  const wantAlly = !!(state && self && self.team != null);
  if (state && (wantSquad || wantAlly)) {
    let squadLeader = null;
    let squadMember = null;
    let bestAlly = null;
    let bestScore = -Infinity;
    for (const e of indexedShipLikeScan(state)) {
      if (!eligible(e)) continue;
      const eData = e.data || {};
      const eAi = eData.ai || null;
      if (wantSquad && eAi && eAi.squadId === squadId) {
        if (eAi.encounterRole === 'leader' || eAi.role === 'leader') {
          if (!squadLeader) squadLeader = e;
        }
        if (!squadMember) squadMember = e;
      }
      if (wantAlly && e.team === self.team) {
        let score = 0;
        if (eAi && (eAi.encounterRole === 'leader' || eAi.role === 'leader')) score += 1000;
        if (eData.shipClass === 'capital') score += 500;
        const mass = Number(e.mass) || Number(eData.derived?.mass) || 0;
        score += mass;
        if (score > bestScore) {
          bestScore = score;
          bestAlly = e;
        }
      }
    }
    if (squadLeader) return squadLeader;
    if (squadMember) return squadMember;
    if (bestAlly) return bestAlly;
  }
  // Perception self formation slot as soft anchor is not an entity; fall back to self (screen self).
  if (perception && perception.self && perception.self.escortTargetId != null) {
    const ent = state && state.entities && state.entities.get(perception.self.escortTargetId);
    if (eligible(ent)) return ent;
  }
  return self;
}

/**
 * Compute the ideal screen position between the escorted charge (ward) and the incoming threat.
 */
export function pdScreenPosition(charge, threat, screenDistance = 240, out = {}) {
  if (!charge?.pos) return null;
  out.x = charge.pos.x;
  out.z = charge.pos.z;
  if (threat?.pos) {
    const dx = threat.pos.x - out.x;
    const dz = threat.pos.z - out.z;
    const len = Math.hypot(dx, dz);
    if (len > 1e-4) {
      out.x += (dx / len) * screenDistance;
      out.z += (dz / len) * screenDistance;
    }
  }
  return out;
}

// A guard swings round the pilot to its ward's side; it never cuts straight through him.
const GLASS_SWING_RAD = 0.6;
// It stays this far in front of a ward that comes in close, but never nearer him than this share of the line.
const GLASS_WARD_GAP_WU = 30, GLASS_NEAREST = 0.45;

/** In a Swarm the guard stands on the pilot's side of its ward, at most `share` of the way out to the pair's line. */
export function pdGlassPosition(self, charge, tx, tz, pair, share, out = {}) {
  const from = Math.atan2(self.pos.z - tz, self.pos.x - tx);
  let turn = Math.atan2(charge.pos.z - tz, charge.pos.x - tx) - from;
  if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
  const at = from + Math.max(-GLASS_SWING_RAD, Math.min(GLASS_SWING_RAD, turn));
  const ux = Math.cos(at), uz = Math.sin(at), line = pairRadius(ux, uz, pair);
  const ward = Math.hypot(charge.pos.x - tx, charge.pos.z - tz);
  const stand = Math.min(share * line, Math.max(GLASS_NEAREST * line, ward - GLASS_WARD_GAP_WU));
  out.x = tx + ux * stand;
  out.z = tz + uz * stand;
  return out;
}

/**
 * Score a contact for PD interception. Higher = more urgent.
 * Inside-screen threats beat outside; projectiles beat ships inside the screen.
 */
export function scorePdThreat(contact, chargePos, screenRadius, selfPos) {
  if (!contact || contact.alive === false || contact.valid === false) return -Infinity;
  if (contact.hostile === false) return -Infinity;
  if (contact.hostile !== true && contact.kind !== ContactKind.PROJECTILE) return -Infinity;
  // Projectiles from friendlies are not threats (owner team handled by hostile flag when present).
  const pos = contact.pos;
  if (!pos || !chargePos) return -Infinity;
  const distCharge = distance2(pos, chargePos);
  const inside = distCharge <= screenRadius;
  const distSelf = selfPos ? distance2(pos, selfPos) : distCharge;
  let score = 0;
  if (contact.kind === ContactKind.PROJECTILE) {
    score = inside ? 1000 - distCharge * 0.1 : 200 - distCharge * 0.05;
  } else if (contact.kind === ContactKind.SHIP) {
    if (contact.hostile !== true) return -Infinity;
    score = inside ? 500 - distCharge * 0.1 : 50 - distCharge * 0.02;
    score += finite(contact.threat, 0) * 20;
  } else {
    return -Infinity;
  }
  // Prefer nearer to self among equal urgency (engagement feasibility).
  score -= distSelf * 0.01;
  return score;
}

/**
 * Select the best intercept target under saturation.
 * @returns {{ targetId: *, score: number, inside: boolean, kind: string } | null}
 */
export function selectPdInterceptTarget({
  self,
  charge,
  contacts,
  screenRadius = PD_SCREEN_DEFAULT_RADIUS,
  saturation = null,
  tick = 0,
} = {}) {
  if (!self || !Array.isArray(contacts)) return null;
  const chargePos = (charge && charge.pos) || self.pos;
  const selfPos = self.pos;
  const radius = Number.isFinite(screenRadius) ? screenRadius : PD_SCREEN_DEFAULT_RADIUS;

  // Saturation: block new target acquisitions while every recovery charge is spent.
  if (saturation && !pdSaturationAllows(saturation, tick)) return null;

  let best = null;
  let bestScore = -Infinity;
  for (const contact of contacts) {
    if (!contact || contact.id === self.id) continue;
    if (charge && contact.id === charge.id) continue;
    const score = scorePdThreat(contact, chargePos, radius, selfPos);
    if (score <= bestScore) {
      if (score === bestScore && best && stableId(contact.id) < stableId(best.targetId)) {
        // stable tie-break already prefer lower id when scores equal via replacement rule below
      } else {
        continue;
      }
    }
    if (score > bestScore || (score === bestScore && best && stableId(contact.id) < stableId(best.targetId))) {
      bestScore = score;
      const distCharge = distance2(contact.pos, chargePos);
      best = {
        targetId: contact.id,
        score: bestScore,
        inside: distCharge <= radius,
        kind: contact.kind,
      };
    }
  }
  return best;
}

/** Mutable saturation ledger on entity.data.pdScreenRuntime. */
export function ensurePdSaturation(entity) {
  const data = entity.data || (entity.data = {});
  if (!data.pdScreenRuntime) {
    data.pdScreenRuntime = {
      activeIntercepts: 0,
      lastReleaseTick: -Infinity,
      maxIntercepts: PD_SCREEN_MAX_INTERCEPTS,
      recoveryTicks: PD_SCREEN_RECOVERY_TICKS,
      saturationModel: 'recovery_charges',
    };
  }
  return data.pdScreenRuntime;
}

export function pdSaturationAllows(sat, tick) {
  if (!sat) return true;
  const max = Number.isFinite(sat.maxIntercepts) ? sat.maxIntercepts : PD_SCREEN_MAX_INTERCEPTS;
  recoverPdSaturation(sat, tick);
  return (sat.activeIntercepts || 0) < max;
}

export function recoverPdSaturation(sat, tick) {
  if (!sat) return;
  const recovery = Number.isFinite(sat.recoveryTicks) ? sat.recoveryTicks : PD_SCREEN_RECOVERY_TICKS;
  const last = Number.isFinite(sat.lastReleaseTick) ? sat.lastReleaseTick : -Infinity;
  if (!(sat.activeIntercepts > 0)) return;
  if (!Number.isInteger(tick) || tick - last < recovery) return;
  // Recover one slot per recovery window.
  const steps = Math.floor((tick - last) / recovery);
  if (steps <= 0) return;
  sat.activeIntercepts = Math.max(0, (sat.activeIntercepts || 0) - steps);
  sat.lastReleaseTick = last + steps * recovery;
}

export function beginPdIntercept(sat, tick) {
  if (!sat) return false;
  if (!pdSaturationAllows(sat, tick)) return false;
  sat.activeIntercepts = (sat.activeIntercepts || 0) + 1;
  if (!Number.isFinite(sat.lastReleaseTick) || sat.lastReleaseTick < 0) sat.lastReleaseTick = tick;
  return true;
}

/** Free one spent charge early when an authoritative intercept-lifecycle receipt exists. */
export function releasePdIntercept(sat, tick) {
  if (!sat) return;
  sat.activeIntercepts = Math.max(0, (sat.activeIntercepts || 0) - 1);
  sat.lastReleaseTick = tick;
}
