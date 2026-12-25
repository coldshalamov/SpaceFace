// Bomb placement and target eligibility shared by flight and the aiming preview.
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import { BOMB_DRIFT } from '../data/bombs.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';

export const DAMAGE_TYPES = new Set(['ship', 'drone', 'station']);

// SFQ-B035 fauna eligibility, explicit on every axis a blast or bomb field touches (the target
// predicates used to omit fauna entirely — silence, not a decision):
//   damage  — YES, blast and field crush alike. Fauna are killable world actors (hull,
//             entity:killed -> the ecology's rupture/panic/harvest listeners). A blast that
//             kills a station kills a grazer; a well that crushes a ship crushes the fauna in it.
//   statuses— NO, deliberately craft-only, blast riders and field re-application alike (goo
//             wallow, ionized subsystems, pinned massScale, tumbling helm): every bomb status is
//             a craft-control verb; scheduling one on a fauna runtime the ecology drive never
//             reads would be the silent no-op the packet forbids. Organisms take the damage,
//             never the rider.
//   motion  — only with a real dynamic physics body (physics species: ram, glassback): the
//             blast shove, the singularity pull and goo drag all ride blastShoveEligible, so a
//             body that can be blasted can also be pulled into the well it stands in. Kinematic
//             fauna are motion-owned by the ecology drive; physicsAuthority would refuse them
//             anyway, so the predicate says so up front.
//   hitstun — none. _publishHitstun's ship/drone type gate exempts EVERY fauna, dynamic body
//             or not; the shove gate only decides who is moved. Entry spin stays craft law.
//   fuze    — craft only (unchanged, _findTriggerVictim): a drifting grazer must not cook the
//             player's own bay.
export const faunaBlastEligible = (e) => e?.type === 'fauna';

/**
 * SFQ-B032 — one verdict for every class the packet names. Machine is an explicit
 * no: precursor machines are scripted, physicsBody false, and authored to ignore
 * stray fire. Silence (not in the scan, not in a predicate) was the hole.
 * Blast damage does not team-filter — the packet sets ignoreFriendlyFire — so an
 * ally hull and the owner's own hull are damage-eligible. Proximity fuze is not:
 * the owner and the bomb's team never cook the bay.
 */
export function ordnanceClassVerdict(entity) {
  if (!entity || typeof entity !== 'object') {
    return { class: 'none', damage: false, shove: false, status: false, trigger: false, reason: 'missing' };
  }
  if (entity.type === 'machine') {
    return { class: 'machine', damage: false, shove: false, status: false, trigger: false, reason: 'scripted_kinematic' };
  }
  const cls = entity.type === 'ship' || entity.type === 'drone' ? 'craft'
    : entity.type === 'station' ? 'station'
    : entity.type === 'wreck' ? 'wreck'
    : entity.type === 'pickup' ? 'pickup'
    : entity.type === 'fauna' ? 'fauna'
    : entity.type === 'asteroid' ? 'asteroid'
    : entity.type || 'other';
  return {
    class: cls,
    damage: DAMAGE_TYPES.has(entity.type) || faunaBlastEligible(entity),
    shove: blastShoveEligible(entity),
    status: DAMAGE_TYPES.has(entity.type),
    trigger: craft(entity),
    reason: null,
  };
}

/**
 * Where a drift bomb is released and how it starts moving: behind the hull along the flight
 * heading (the nose when nearly still), at ship velocity. The drop and the held-key preview
 * (row 493) both read it.
 */
export function bombDropPlan(owner) {
  const vx = Number(owner.vel?.x) || 0, vz = Number(owner.vel?.z) || 0;
  const heading = Math.hypot(vx, vz) > 12 ? Math.atan2(vz, vx) : owner.rot || 0;
  const standoff = Math.max(0, owner.radius || 6) + BOMB_DRIFT.dropStandoffWu;
  const pos = { x: owner.pos.x - Math.cos(heading) * standoff, z: owner.pos.z - Math.sin(heading) * standoff };
  return { pos, vx, vz, heading };
}

/** Fuze law: craft only, never the dropper, never the bomb's own team. */
export function proximityTriggerEligible(victim, bomb, ownerId) {
  if (!victim || victim.alive === false || !craft(victim)) return false;
  if (ownerId != null && victim.id === ownerId) return false;
  if (bomb && bomb.team != null && victim.team != null && victim.team === bomb.team) return false;
  return true;
}

export const blastShoveEligible = (e) => !e?.flags?.docked && e?.physicsBody !== false && (isDynamicPhysicsBodyEntity(e) || isAnchoredPhysicalBody(e));

export const craft = e => e?.type === 'ship' || e?.type === 'drone';
