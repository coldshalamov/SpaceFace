// Solver contact receipts, structural give, tumble response and continuous collision detection.
import {
  POST_STRIDE, POST_P_DIRTY, POST_V_DIRTY, POST_W_DIRTY, POST_Q_DIRTY, POST_Q_READ, ROSTER_CCD,
} from '../physicsBodyTable.js';
import {
  BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION, PLANAR_QW, PLANAR_QX, PLANAR_QY, PLANAR_QZ, PLANAR_TX, PLANAR_TY, PLANAR_TZ, PLANAR_VX, PLANAR_VY,
  PLANAR_VZ, PLANAR_WX, PLANAR_WY, PLANAR_WZ, bodyTranslation, setBodyTranslation, setBodyRotation, setBodyLinvel, setBodyAngvel,
} from '../rapierBodyIO.js';
import { ColumnVec3 } from '../transformTable.js';
import { PHYSICS_MATERIALS } from '../../data/physicsMaterials.js';
import { oneFeelContact } from '../../data/swarmFeelProfile.js';
import { frameToGlobal } from '../coordinates.js';
import { resolveGovernedCombatSpeed } from '../flight/propulsionCatalog.js';
import {
  STEP_PLAYER, STEP_FLOOR, STEP_PREDICTED, STEP_TUMBLING, STEP_HELM_LOCKED, effectiveMass, yawFromQuat,
  positive, clamp, finite, SANE_MAX_YAW_RATE, _vecWriteScratch, _quatWriteScratch, _quatReadScratch,
  quatFromYawInto, invalidatePreStepYaw, vector3, compareIds, wrapAngle, floorBodyInertia,
} from './bodyRecord.js';

// Contact-force receipts are gameplay signals, not solver inputs. A zero threshold makes every
// resting hull pressure and compound-proxy scrape cross the WASM event queue even though the
// smallest routed gameplay impact is 50 impulse. At the production 60 Hz step this floor is only
// 1 impulse, so meaningful damage/mission/audio/VFX contacts remain far above it while contact
// response itself stays bit-for-bit inside Rapier.
export const SG02_CONTACT_FORCE_EVENT_THRESHOLD_N = 60;

// Contact-response materials, keyed by physicsBody.material (physicsAuthority.defaultMaterial).
// friction is 0 EVERYWHERE: hulls in vacuum have no grip, and — mechanically — contact friction
// on ball colliders is what converted every bump into huge yaw spin (tangential impulse × body
// radius over the yaw inertia) and then converted that spin back into linear velocity. Zero
// friction removes both failure modes at the source; hulls scrape and slide instead.
// Craft restitution is 0 with a Min combine rule so a ship glancing a rock scrapes instead of
// bouncing onto a new heading. Offset capsule contacts still try to yaw the hull; structural
// give strips leftover contact yaw so the nose stays where the pilot/AI pointed it. Weapon and
// Massline torque still land because they are queued before the contact baseline is captured.
// Rock keeps a harder edge for debris-on-debris. angularDamping models RCS on leftover spin
// from authored combat impulses; debris and wrecks keep tumbling.
// `ghost` colliders join no contact pairs at all: projectiles do their damage through the
// swept-segment tests in physics.js — a solver contact on top of that double-hit every target
// with real momentum (~20 wu/s per bullet), which is why combat shoved ships around at random.
// massline_sensor keeps a dynamic body available to the attachment authority while excluding
// the authored sensor payload from every solver/contact pair; world-site payloads spawn inside
// assemblies.
const CONTACT_MATERIALS = PHYSICS_MATERIALS;

// Structural give: contacts may not change a body's velocity by more than this per fixed tick
// beyond what its own commanded forces/impulses produced. Real plating flexes and crumples; a
// deep-penetration solver spike therefore lands as a firm shove, never a cannon launch. The
// commanded contribution is predicted exactly (impulses mutate linvel immediately; only
// continuous forces integrate inside world.step), so player/tether/AI physics pass through
// untouched — the clamp bites solver contact response alone.
const MAX_CONTACT_DV = 40;       // wu/s of contact-sourced linear delta-v per tick
// Both linear give bounds are at least MAX_CONTACT_DV. Stay a full unit below it so
// rounding cannot skip the exact norm and contact rules near the threshold.
const CONTACT_DV_NO_CORRECTION = MAX_CONTACT_DV - 1;
const MAX_CONTACT_DW = 2.0;      // rad/s of contact-sourced yaw-rate delta per tick (debris/rocks)
// Post-step pose sanity: every authorized motion source (commands, queued impulses, attachment
// springs) mutates the body BEFORE _captureExpectedKinematics, so expected.x/z is the complete
// no-contact prediction. A concentric-contact narrow-phase detonation resolves ~10^6 units of
// phantom penetration in one step — orders past any legitimate separation (deep overlap resolves
// single-digit-to-tens of WU) — while producing no contact receipt for the dv-budget repair to
// trip on (measured: a customs hull flung to -1.27 MWU at seed 8008, and the starter cutter to
// -0.45 MWU mid-approach). The dv clamps bound the fling velocity; this bound restores the pose.
const SANE_MAX_SOLVER_POSE_JUMP = 128; // WU — a solver may never move a body this far in one step
const CRAFT_CONTACT_YAW_EPS = 0.05;     // leftover contact spin; above damping/solver noise
// Hull-burst overhaul slice A, "pinging off of objects" (owner, 2026-09-29): a hull that has lost
// its helm (control mode 'tumbling') is a projectile, not a piloted craft.
// It gets a bouncy contact material (Max combine rule, so it beats the ship material's Min and any
// rock/hull it meets), contact may spin it (the helm-locked yaw strip is off), and the per-tick
// contact-sourced velocity bound is raised so a real rebound is not truncated to a 40 WU/s nudge.
// Controlled hulls and the player keep the scraping material above. Placeholders; nothing has
// tuned them (design doc §11.6).
const TUMBLE_RESTITUTION = 0.6;
const TUMBLE_MAX_CONTACT_DV = 160;
// The ship contact material's angularDamping (0.4/s) is documented as an RCS model of the hull's own
// attitude control. A hull that has lost its helm is not acted on by its own propulsion, so it
// carries only a token drag (a debris-like 0.05/s): a 6 rad/s entry spin keeps ~85% of itself over
// a 3 s stun instead of ~30%.
const TUMBLE_ANGULAR_DAMPING = 0.05;
// The solver alone does not ping a SPINNING hull off a rock: an off-centre capsule contact point
// moves faster than the approach (4 rad/s x the hull's length beats a 28 WU/s hit), so the impact
// turns into spin and the hull stops dead against the face (measured: a real Wasp at 28 WU/s
// rebounds 16.8 WU/s with no spin and ~0 with 4.3 rad/s). So the post-step contact pass also
// enforces the ricochet for a tumbling hull that meets a fixed body: the velocity leaving the
// surface is at least TUMBLE_RESTITUTION x the closing speed (bounded by TUMBLE_MAX_CONTACT_DV).
export const TUMBLE_RICOCHET_MIN_CLOSING = 6; // WU/s: a graze is not a ping
export const HELM_LOCKED_TYPES = new Set(['ship', 'drone']);

export const PLAYER_CONTACT_RESPONSE_FRACTION = 0.1;
export const PLAYER_CONTACT_MAX_CRUISE_FRACTION = 0.10;
// PQ-137.11 A. ONE contact episode gets ONE budget. The 10 % ceiling bounds how much a contact
// EVENT may take; this number is what makes an event an event. At 6 ticks a hull ground along a
// rock, or reeled past traffic on a live line, flickered contact on and off and opened a FRESH
// budget every few ticks — not one big shove but a stream of small legal ones (measured 2026-09-05:
// 10.0 ambient knocks/min in the Helios rope cell, against a budget of 2).
//
// The number is the measured flicker, not a number chosen to pass. Over the three worst Crucible
// cells at seed 4242, 204 re-contacts with the SAME other body: p50 14 ticks, p75 27, p90 55,
// p95 88 — and then a long tail (p99 582) that is plainly a separate encounter. 90 ticks (1.5 s)
// is the p95 of one contact's own flicker: a re-contact inside it continues the same event and
// draws on its REMAINING budget; past it, a new encounter has begun and gets a fresh one.
// Both benches import this constant so the rule and the instrument can never drift apart.
export const PLAYER_CONTACT_EVENT_BRIDGE_TICKS = 90;
export const PLAYER_CONTACT_ACTIVITY_EPSILON = 1e-3; // WU/s

// Rank-1 CCD gate (physics-spike diagnosis): CCD on every craft × dense static fields makes
// Rapier TOI work bursty/super-linear. Reserve CCD for genuine fast movers — projectiles
// always (mirrors legacy rapierCollisionWorld wantsCcd), boosting craft, and craft above the
// enable speed; hysteresis keeps the gate from flapping around the band. Idle-craft contacts
// are unchanged: below the gate a body moves < 2.5 wu/tick against ≥10 wu collider radii, so
// discrete collision sees the same contacts CCD would have caught.
const CCD_GATE_ENABLE_SPEED = 150;   // wu/s, above every authored cruise max (~147)
const CCD_GATE_DISABLE_SPEED = 120;  // hysteresis floor while enabled
const DIRECT_CONTACT_CAUSAL_EPSILON = 1e-6;

// Closing/causal cores over an already-normalized axis. The exported wrappers below
// normalize with the exact ops they always used; the capture drain normalizes once per
// event and shares the components between both cores. Same op sequence per result.
function closingSpeedFromUnit(aVx, aVz, bVx, bVz, normalX, normalZ) {
  const closing = (finite(aVx) - finite(bVx)) * normalX + (finite(aVz) - finite(bVz)) * normalZ;
  return closing > 0 ? closing : 0;
}

function causalActorFromUnit(aId, bId, aVx, aVz, bVx, bVz, normalX, normalZ) {
  const aNormalSpeed = finite(aVx) * normalX + finite(aVz) * normalZ;
  const bNormalSpeed = finite(bVx) * normalX + finite(bVz) * normalZ;
  const closureScale = Math.max(1, Math.abs(aNormalSpeed), Math.abs(bNormalSpeed));
  if (aNormalSpeed - bNormalSpeed <= DIRECT_CONTACT_CAUSAL_EPSILON * closureScale) return null;
  const aContribution = Math.max(0, aNormalSpeed);
  const bContribution = Math.max(0, -bNormalSpeed);
  const scale = Math.max(1, aContribution, bContribution);
  if (Math.abs(aContribution - bContribution) <= DIRECT_CONTACT_CAUSAL_EPSILON * scale) return null;
  return aContribution > bContribution ? aId : bId;
}

// Identify a direct-contact initiator from each body's pre-contact contribution toward the other.
// The contact normal must point from A to B. World-space tangential speed is irrelevant, and a
// degenerate/non-closing contact or numerical tie deliberately carries no actor. Positional scalar
// arguments keep this shared custom/Rapier seam allocation-free inside the physics hot loop.
export function directContactCausalActorId(aId, bId, aVx, aVz, bVx, bVz, nx, nz) {
  const normalLength = Math.hypot(finite(nx), finite(nz));
  if (!(normalLength > DIRECT_CONTACT_CAUSAL_EPSILON)) return null;
  return causalActorFromUnit(aId, bId, aVx, aVz, bVx, bVz,
    finite(nx) / normalLength, finite(nz) / normalLength);
}

// Pre-solve closing speed along an A-to-B separation or contact-normal axis. Static bodies pass 0 velocity.
// Separating and tangential pairs are 0; this is not total relative speed and never abs().
export function preSolveRadialClosingSpeed(aVx, aVz, bVx, bVz, nABx, nABz) {
  const normalLength = Math.hypot(finite(nABx), finite(nABz));
  if (!(normalLength > DIRECT_CONTACT_CAUSAL_EPSILON)) return 0;
  return closingSpeedFromUnit(aVx, aVz, bVx, bVz,
    finite(nABx) / normalLength, finite(nABz) / normalLength);
}


// S1 Swarm feel, widened by EC-G18 (one feel): every non-player ship, and every body stamped at
// Swarm wave materialization, resolves the profile's contact block — the bowling-pin rule holds
// in both doors. Rocks, pods and the player keep the shared constants below.
function swarmFeelContact(entity) {
  return oneFeelContact(entity);
}

// All primitives of a compound collider share the same mass and incoming
// motion during a synchronous drain. Reuse one numeric record for its life.
// Use a drain token, since a restore or retry can reuse the same solver tick.
function impactFactsFor(owner, drain, rec) {
  const facts = rec._impactFacts ??= {};
  if (facts.drain === drain) return facts;
  const dynamic = !!rec.spec?.dynamic;
  const expected = rec.expected;
  facts.dynamic = dynamic;
  facts.vx = dynamic ? finite(expected && expected.vx) : 0;
  facts.vz = dynamic ? finite(expected && expected.vz) : 0;
  facts.kinX = finite(owner._kinOf(rec, 'kinX'));
  facts.kinZ = finite(owner._kinOf(rec, 'kinZ'));
  facts.effMass = dynamic ? effectiveMass(rec) : Infinity;
  facts.contact = swarmFeelContact(rec.entity);
  facts.tumbling = rec._tumbling === true;
  facts.isPlayer = rec.entity?.isPlayer === true;
  facts.profile = null;
  facts.drain = drain;
  return facts;
}

// Nearby ships usually carry the same profile. A different victim recomputes
// this cheap predicate instead of minting a Map per participant per contact.
function projectileFor(response, facts, other, contact) {
  if (facts.profile !== contact) {
    facts.projectile = response.swarmProjectilePartner(other, contact);
    facts.profile = contact;
  }
  return facts.projectile;
}

function tumbleRestitutionFor(rec) {
  const contact = swarmFeelContact(rec && rec.entity);
  return contact ? contact.tumbleRestitution : TUMBLE_RESTITUTION;
}
function tumbleAngularDampingFor(rec) {
  const contact = swarmFeelContact(rec && rec.entity);
  return contact ? contact.tumbleAngularDamping : TUMBLE_ANGULAR_DAMPING;
}

const RESOLVED_CONTACT_MATERIALS = new WeakMap();

export function contactMaterialFor(entity, spec) {
  const base = CONTACT_MATERIALS[(spec && spec.material) || 'default'] || CONTACT_MATERIALS.default;
  const overrides = spec && spec.contact;
  if (!overrides) return base;
  let merged = RESOLVED_CONTACT_MATERIALS.get(spec);
  if (!merged) {
    merged = Object.freeze({ ...base, ...overrides });
    RESOLVED_CONTACT_MATERIALS.set(spec, merged);
  }
  return merged;
}

function craftKeepsHelmThroughContact(rec) {
  const type = rec && rec.entity && rec.entity.type;
  return HELM_LOCKED_TYPES.has(type);
}

export function contactAngularDamping(rec) {
  // The owner's own prediction of the spin the solver will damp; it must match the body's damping.
  if (rec && rec._tumbling === true) return tumbleAngularDampingFor(rec);
  return rec.baseAngularDamping;
}

export function applyColliderContactMaterial(R, colliderDesc, material) {
  if (!colliderDesc || !material) return colliderDesc;
  if (typeof colliderDesc.setFriction === 'function') colliderDesc.setFriction(material.friction);
  if (typeof colliderDesc.setRestitution === 'function') colliderDesc.setRestitution(material.restitution);
  if (material.restitutionCombine != null && typeof colliderDesc.setRestitutionCombineRule === 'function') {
    const rules = R && R.CoefficientCombineRule;
    const rule = rules && (material.restitutionCombine === 'min' ? rules.Min
      : material.restitutionCombine === 'max' ? rules.Max
      : material.restitutionCombine === 'average' ? rules.Average
      : null);
    if (rule != null) colliderDesc.setRestitutionCombineRule(rule);
  }
  return colliderDesc;
}

const COLLISION_GROUP_SOLID   = 0x0001; // stations, rocks
export const COLLISION_GROUP_CRAFT   = 0x0002; // ships, drones, pods
const COLLISION_GROUP_DEBRIS  = 0x0004; // wrecks, payloads
const COLLISION_GROUP_PICKUP  = 0x0008; // pickups (cargo, ore)
const COLLISION_GROUP_CHIP = 0x0080;

export function computeCollisionGroups(entity, spec, material) {
  if (material && material.ghost) return 0;
  if (entity?.data?.collisionTearOff === true) {
    return (COLLISION_GROUP_CHIP << 16) | (COLLISION_GROUP_SOLID | COLLISION_GROUP_CRAFT);
  }
  if (entity && entity.type === 'pickup') {
    // Pickups collide with solids and debris, but pass through craft for JS collection
    return (COLLISION_GROUP_PICKUP << 16) | (COLLISION_GROUP_SOLID | COLLISION_GROUP_DEBRIS);
  }
  if (entity && (entity.type === 'ship' || entity.type === 'drone')) {
    // Craft collide with solids, other craft, and debris, but exclude pickups (avoiding solver knock)
    return (COLLISION_GROUP_CRAFT << 16) | (COLLISION_GROUP_SOLID | COLLISION_GROUP_CRAFT | COLLISION_GROUP_DEBRIS | COLLISION_GROUP_CHIP);
  }
  if (entity && (entity.type === 'wreck' || entity.type === 'payload')) {
    // Debris/payloads collide with everything
    return (COLLISION_GROUP_DEBRIS << 16) | (COLLISION_GROUP_SOLID | COLLISION_GROUP_CRAFT | COLLISION_GROUP_DEBRIS | COLLISION_GROUP_PICKUP);
  }
  // Solids (stations, rocks, default) collide with everything
  return (COLLISION_GROUP_SOLID << 16) | (COLLISION_GROUP_SOLID | COLLISION_GROUP_CRAFT | COLLISION_GROUP_DEBRIS | COLLISION_GROUP_PICKUP | COLLISION_GROUP_CHIP);
}

export function configureContactEvents(R, colliderDesc, material) {
  if (!colliderDesc || material.ghost) return colliderDesc;
  if (typeof colliderDesc.setActiveEvents === 'function' && R.ActiveEvents) {
    colliderDesc.setActiveEvents(R.ActiveEvents.CONTACT_FORCE_EVENTS);
  }
  if (typeof colliderDesc.setContactForceEventThreshold === 'function') {
    colliderDesc.setContactForceEventThreshold(SG02_CONTACT_FORCE_EVENT_THRESHOLD_N);
  }
  return colliderDesc;
}

export function normalizePlanarDirection(value, out = {}) {
  const x = finite(value && value.x);
  const z = finite(value && value.z);
  const length = Math.hypot(x, z);
  if (length > 1e-9) { out.x = x / length; out.z = z / length; }
  else { out.x = 1; out.z = 0; }
  return out;
}

export class ContactResponse {
  constructor(owner) {
    this.owner = owner;
    this.touched = [];
  }

  // The solver gives us a stable ordered stream. Fan each reference out once.
  // A response then reads only that body's contacts, including repeated manifolds
  // in the original order. No scan of untouched bodies is needed on release.
  indexStep(receipts, table) {
    if (this.touched.length) this.clearStep();
    const { records, tick } = this.owner;
    for (let i = 0; i < receipts.length; ++i) {
      const hit = receipts[i];
      const a = records.get(hit.aId);
      const b = records.get(hit.bId);
      if (a) this.attach(a, b, hit, table, tick);
      if (b && b !== a) this.attach(b, a, hit, table, tick);
    }
  }

  attach(rec, partner, hit, table, tick) {
    const contacts = rec.stepContacts ??= [];
    if (!contacts.length) {
      this.touched.push(rec);
      if (table) {
        rec._hadContactTick = tick;
        table.activate(rec._row);
      }
    }
    contacts.push(hit);
    if (partner?._tumbling === true) rec.tumblingPartner = true;
  }

  clearStep() {
    const touched = this.touched;
    for (let i = 0; i < touched.length; ++i) {
      touched[i].stepContacts.length = 0;
      touched[i].tumblingPartner = false;
    }
    touched.length = 0;
  }

  needsStructuralGive(table, row, hasReceipts) {
    const flags = table.stepFlags[row];
    // A contact can wake a body that had no prediction before the solver ran.
    if ((flags & (STEP_FLOOR | STEP_PREDICTED)) !== STEP_PREDICTED) return false;
    if ((flags & STEP_PLAYER) || (hasReceipts && (flags & STEP_TUMBLING))) return true;

    const o = row * POST_STRIDE;
    const { post, pred } = table;
    const x = post[o + PLANAR_TX];
    const z = post[o + PLANAR_TZ];
    const dx = x - pred[o + PLANAR_TX];
    const dz = z - pred[o + PLANAR_TZ];
    const dvx = post[o + PLANAR_VX] - pred[o + PLANAR_VX];
    const dvz = post[o + PLANAR_VZ] - pred[o + PLANAR_VZ];
    const wy = -finite(post[o + PLANAR_WY]);
    const dw = wy - pred[o + PLANAR_WY];
    const yawLimit = flags & STEP_TUMBLING ? SANE_MAX_YAW_RATE
      : flags & STEP_HELM_LOCKED ? CRAFT_CONTACT_YAW_EPS : MAX_CONTACT_DW;
    return !Number.isFinite(x) || !Number.isFinite(z)
      || dx * dx + dz * dz > SANE_MAX_SOLVER_POSE_JUMP * SANE_MAX_SOLVER_POSE_JUMP
      || !(Math.abs(dvx) + Math.abs(dvz) <= CONTACT_DV_NO_CORRECTION)
      || Math.abs(dw) > yawLimit || Math.abs(wy) > SANE_MAX_YAW_RATE;
  }

  // S1/P2 — does a contact partner qualify as a projectile under the profile? Tumbling, or
  // carrying impulse provenance inside the thrown window (a queued impulse moved it recently).
  swarmProjectilePartner(other, contact, tick = this.owner.tick) {
    if (!other || !contact) return false;
    if (other._tumbling === true) return true;
    const stamp = other._impulseStampTick;
    return Number.isSafeInteger(stamp) && stamp <= tick
      && (tick - stamp) < Math.max(1, Math.round(contact.thrownProvenanceS * 60));
  }


  /** How much more speed a charging body (a queued `launch`) may still hand the pilot, or null when
   * none is touching them. Without this the pilot leaves at the charge's own speed and dies on the
   * next wall. */
  chargeShoveLeft(rec) {
    const charge = this.owner._charge;
    if (!charge || rec?.entity?.isPlayer !== true) return null;
    if (this.owner.tick > charge.until) { this.owner._charge = null; return null; }
    const own = rec.entity.id, other = charge.rec.entity?.id;
    if (!rec.stepContacts?.some((r) => (r.aId === own ? r.bId : r.aId) === other)) return null;
    const from = charge.rec.expected, speed = from ? Math.hypot(finite(from.vx), finite(from.vz)) : 0;
    if (!(speed > charge.shove)) return null;
    const along = (finite(rec.expected?.vx) * from.vx + finite(rec.expected?.vz) * from.vz) / speed;
    return Math.max(0, charge.shove - along);
  }

  // S1/P2 — the dv bound one body's own-contact response may carry. Adventure keeps the
  // tumble-or-40 law exactly. A stamped Swarm body keeps the full transfer bound when it is
  // tumbling itself, or when a contact partner this tick is a projectile AND the pair's
  // pre-solve closing is a real impact — the bowling-pin rule. Every other stamped contact
  // keeps the 40 cap, so deep-overlap spawn separation stays a shove, not a cannon.
  victimDvBound(rec) {
    const shove = this.chargeShoveLeft(rec);
    if (shove != null) return shove;
    const contact = swarmFeelContact(rec && rec.entity);
    if (!contact) return rec && rec._tumbling === true ? TUMBLE_MAX_CONTACT_DV : MAX_CONTACT_DV;
    if (rec._tumbling === true) return contact.impactTransferDv;
    const receipts = rec.stepContacts;
    if (receipts && receipts.length) {
      const own = rec.entity && rec.entity.id;
      for (let i = 0; i < receipts.length; i++) {
        const receipt = receipts[i];
        const otherId = receipt && (receipt.aId === own ? receipt.bId : (receipt.bId === own ? receipt.aId : null));
        if (otherId == null) continue;
        const other = this.owner.records.get(otherId);
        if (!this.swarmProjectilePartner(other, contact)) continue;
        if (!(finite(receipt.preSolveClosingSpeed, 0) >= contact.impactMinClosing)) continue;
        return contact.impactTransferDv;
      }
    }
    return MAX_CONTACT_DV;
  }

  contactResponseDvBudget(rec, victimBound = undefined) {
    const receipts = rec.stepContacts;
    if (!receipts || receipts.length === 0) return Infinity;
    const shove = this.chargeShoveLeft(rec);
    if (shove != null) return shove;
    const own = rec.entity && rec.entity.id;
    const e = rec.expected;
    const seen = this.owner._contactBudgetIds || (this.owner._contactBudgetIds = new Set());
    seen.clear();
    let slack = 0;
    let involved = false;
    for (let i = 0; i < receipts.length; i++) {
      const receipt = receipts[i];
      const otherId = receipt.aId === own ? receipt.bId : (receipt.bId === own ? receipt.aId : null);
      if (otherId == null || seen.has(otherId)) continue;
      seen.add(otherId);
      involved = true;
      const other = this.owner.records.get(otherId);
      const oe = other && other.expected;
      const ovx = oe ? finite(oe.vx) : 0;
      const ovz = oe ? finite(oe.vz) : 0;
      slack += 2 * Math.hypot(finite(e && e.vx) - ovx, finite(e && e.vz) - ovz);
    }
    if (!involved) return Infinity;
    // Callers that already resolved the bound for this solve pass it in: it is a pure
    // function of this tick's receipts and partner stamps, unchanged between the reads.
    return (victimBound === undefined ? this.victimDvBound(rec) : victimBound) + slack;
  }

  playerContactClosingFraction(rec) {
    const receipts = rec.stepContacts;
    if (!receipts || !receipts.length) return null;
    const own = rec.entity && rec.entity.id;
    let maxClosing = 0;
    let involved = false;
    for (let i = 0; i < receipts.length; i++) {
      const r = receipts[i];
      if (r.aId === own || r.bId === own) {
        involved = true;
        let closing = r.preSolveClosingSpeed;
        if (!Number.isFinite(closing)) {
          const other = this.owner.records.get(r.aId === own ? r.bId : r.aId);
          const e = rec.expected;
          const oe = other && other.expected;
          // Older/custom receipts can omit the measurement; use the same pre-solve
          // relative motion and body positions as the native contact recorder.
          closing = other ? preSolveRadialClosingSpeed(
            finite(e && e.vx), finite(e && e.vz),
            finite(oe && oe.vx), finite(oe && oe.vz),
            finite(this.owner._kinOf(other, 'kinX')) - finite(this.owner._kinOf(rec, 'kinX')),
            finite(this.owner._kinOf(other, 'kinZ')) - finite(this.owner._kinOf(rec, 'kinZ')),
          ) : 0;
        }
        if (closing > maxClosing) maxClosing = closing;
      }
    }
    if (!involved) return null;
    const incomingSpeed = Math.hypot(finite(rec.expected && rec.expected.vx), finite(rec.expected && rec.expected.vz));
    return incomingSpeed > 1e-3 ? maxClosing / incomingSpeed : 0;
  }

  // A compound fixed body can stop a hull on a surface whose normal is almost tangent to the
  // pair's centre-to-centre axis. The receipt's closing fraction is therefore a weak measure of
  // braking: it may stay below the ordinary-contact threshold even while Rapier has removed the
  // player's incoming normal velocity. Record only that normal stopping component; a simultaneous
  // dynamic shove remains subject to the ordinary give budget.
  playerHasNativeFixedContactBraking(rec) {
    const allowance = this.owner._playerFixedBrakingScratch;
    allowance.x = 0;
    allowance.z = 0;
    const receipts = rec.stepContacts;
    if (!receipts || !receipts.length) return false;
    const own = rec.entity && rec.entity.id;
    const e = rec.expected;
    const row = this.owner._ensureRow(rec);
    const ov = this.owner._postFields(rec, row, BODY_LINVEL);
    const postVx = finite(this.owner._bodyTable.post[ov + PLANAR_VX]);
    const postVz = finite(this.owner._bodyTable.post[ov + PLANAR_VZ]);
    for (let i = 0; i < receipts.length; i++) {
      const r = receipts[i];
      if (r.aId !== own && r.bId !== own) continue;
      const otherId = r.aId === own ? r.bId : r.aId;
      const other = this.owner.records.get(otherId);
      if (!other || !other.spec || other.spec.dynamic !== false) continue;
      if (typeof other.body.isFixed === 'function' && other.body.isFixed() !== true) continue;
      const preSolveNormal = r.preSolveClosingNormal || r.normal;
      let nx = finite(preSolveNormal && preSolveNormal.x);
      let nz = finite(preSolveNormal && preSolveNormal.z);
      const normalLength = Math.hypot(nx, nz);
      if (!(normalLength > DIRECT_CONTACT_CAUSAL_EPSILON)) continue;
      nx /= normalLength;
      nz /= normalLength;
      // Receipts are oriented aId -> bId. Convert that axis to the fixed body's outward normal
      // at the player: for player A, negate a->b; for player B, a->b already points outward.
      if (r.aId === own) {
        nx = -nx;
        nz = -nz;
      }
      const expectedNormal = finite(e && e.vx) * nx + finite(e && e.vz) * nz;
      const incoming = -expectedNormal;
      if (!(incoming > PLAYER_CONTACT_ACTIVITY_EPSILON)) continue;
      const postNormal = postVx * nx + postVz * nz;
      // A partial normal deflection is still a graze, not a wall stop. Exempt only
      // a stopped/rebounding normal component; otherwise its shove spends the give budget.
      if (postNormal < -PLAYER_CONTACT_ACTIVITY_EPSILON) continue;
      const nativeBraking = postNormal - expectedNormal;
      const cancellation = Math.min(Math.max(nativeBraking, 0), incoming);
      if (!(cancellation > PLAYER_CONTACT_ACTIVITY_EPSILON)) continue;
      allowance.x += cancellation * nx;
      allowance.z += cancellation * nz;
    }
    // A compound pair may merge several solver events with the same entity pair. Keep the
    // allowance inside the solver's actual per-axis delta so duplicate faces cannot manufacture
    // extra unbudgeted motion, and so a tangential shove cannot be reclassified as wall braking.
    const rawDvx = postVx - finite(e && e.vx);
    const rawDvz = postVz - finite(e && e.vz);
    if (Number.isFinite(rawDvx)) {
      if (allowance.x * rawDvx <= 0) allowance.x = 0;
      else allowance.x = Math.min(Math.abs(allowance.x), Math.abs(rawDvx)) * Math.sign(rawDvx);
    } else {
      allowance.x = 0;
    }
    if (Number.isFinite(rawDvz)) {
      if (allowance.z * rawDvz <= 0) allowance.z = 0;
      else allowance.z = Math.min(Math.abs(allowance.z), Math.abs(rawDvz)) * Math.sign(rawDvz);
    } else {
      allowance.z = 0;
    }
    return Math.hypot(allowance.x, allowance.z) > PLAYER_CONTACT_ACTIVITY_EPSILON;
  }

  // D234: outward normals of every live fixed-body contact manifold, straight from the narrow
  // phase. A sustained press on a compound hull earns no force receipts (the grind never
  // crosses the gameplay threshold) and the merged receipt normal under-represents splayed
  // faces — but the give pass must still never restore a velocity component that points INTO
  // a wall the pose is held against. Manifold normals are the ground truth of that geometry.
  // Writes {x,z} into `out`, returns the count (capped). Bounded to player colliders x live
  // pairs, and only consulted on the give rewrite path, so the no-contact tick costs nothing.
  liveFixedContactNormals(rec, out, cap = 8) {
    let count = 0;
    const colliders = rec && rec.colliders;
    const world = this.owner.world;
    if (!Array.isArray(colliders) || colliders.length === 0 || !world
        || typeof world.contactPairsWith !== 'function'
        || typeof world.contactPair !== 'function') return 0;
    for (let i = 0; i < colliders.length && count < cap; i++) {
      const collider = colliders[i];
      if (!collider || (typeof collider.isSensor === 'function' && collider.isSensor())) continue;
      world.contactPairsWith(collider, (other) => {
        if (count >= cap) return;
        const otherRec = this.owner._colliderOwners.get(other.handle)?.rec;
        if (!otherRec || otherRec === rec) return;
        if (!otherRec.spec || otherRec.spec.dynamic !== false) return;
        if (typeof otherRec.body.isFixed === 'function' && otherRec.body.isFixed() !== true) return;
        world.contactPair(collider, other, (manifold, flipped) => {
          if (count >= cap) return;
          const rawNormal = manifold.normal();
          const sign = flipped ? -1 : 1;
          // Manifold normal points player-collider -> fixed collider; negate to the fixed
          // body's outward normal at the player (receipt path convention).
          let nx = -sign * finite(rawNormal && rawNormal.x);
          let nz = -sign * finite(rawNormal && rawNormal.z);
          const len = Math.hypot(nx, nz);
          if (!(len > DIRECT_CONTACT_CAUSAL_EPSILON)) return;
          nx /= len;
          nz /= len;
          for (let j = 0; j < count; j++) {
            if (out[j].x * nx + out[j].z * nz > 0.9995) return;
          }
          const slot = out[count] || (out[count] = { x: 0, z: 0 });
          slot.x = nx;
          slot.z = nz;
          count++;
        });
      });
    }
    return count;
  }

  // Authoritative "is the player's hull actually touching anything" answer, straight from the
  // narrow phase. Contact-force receipts are a gameplay signal gated by a per-pair force
  // threshold; a light grind or a scrape distributed over compound colliders does contact
  // work without ever earning one. Pairs between the record's own colliders (a compound
  // hull's primitives pack tightly enough to neighbour each other) are self-contact, not
  // contact work. Consulted on unexplained delta-V, either to admit a dynamic
  // partner's solver response or classify receiptless contact work.
  playerInLiveContact(rec, dynamicOnly = false) {
    // Force receipts retain contacts that separated during the solve; the live
    // narrow phase below also covers light dynamic contact with no force receipt.
    if (dynamicOnly) {
      const own = rec.entity && rec.entity.id;
      for (const receipt of rec.stepContacts || []) {
        const otherId = receipt.aId === own ? receipt.bId : receipt.bId === own ? receipt.aId : null;
        const other = otherId == null ? null : this.owner.records.get(otherId);
        if (other && other !== rec && other.spec.dynamic === true && other.body.isDynamic()) return true;
      }
    }
    const colliders = rec && rec.colliders;
    const world = this.owner.world;
    if (!Array.isArray(colliders) || colliders.length === 0
        || !world || typeof world.contactPairsWith !== 'function') return false;
    for (let i = 0; i < colliders.length; i++) {
      let touching = false;
      try {
        world.contactPairsWith(colliders[i], (other) => {
          if (touching) return;
          const owned = this.owner._colliderOwners.get(other.handle);
          if (dynamicOnly && (!owned || owned.rec.spec.dynamic !== true
            || !owned.rec.body.isDynamic() || other.isSensor())) return;
          if (!owned || owned.rec !== rec) touching = true;
        });
      } catch (_) {
        touching = false;
      }
      if (touching) return true;
    }
    return false;
  }

  // Both give paths start with the solver's vectors. A yaw correction
  // needn't rewrite linear motion or vice versa. Only omit exact f32
  // matches on bodies that cannot sleep, preserving every wake request.
  writeContactVelocity(rec, row, x, z) {
    const table = this.owner._bodyTable, post = table.post, o = row * POST_STRIDE;
    const y = rec.depthBox != null ? finite(post[o + PLANAR_VY]) : 0;
    if (rec._createdCanSleep === false && rec._sleepAllowed === false && rec._postStepReadTick === this.owner.tick
        && Object.is(post[o + PLANAR_VX], Math.fround(x)) && Object.is(post[o + PLANAR_VY], y)
        && Object.is(post[o + PLANAR_VZ], Math.fround(z))) return;
    _vecWriteScratch.x = x;
    _vecWriteScratch.y = y;
    _vecWriteScratch.z = z;
    setBodyLinvel(rec.body, _vecWriteScratch, true);
    table.markPostDirty(row, POST_V_DIRTY);
  }

  writeContactSpin(rec, row, wy) {
    const table = this.owner._bodyTable, post = table.post, o = row * POST_STRIDE;
    if (rec._createdCanSleep === false && rec._sleepAllowed === false && rec._postStepReadTick === this.owner.tick
        && (table.postFlags[row] & POST_Q_READ) && Object.is(post[o + PLANAR_WX], 0) && Object.is(post[o + PLANAR_WY], Math.fround(-wy))
        && Object.is(post[o + PLANAR_WZ], 0)) return;
    _vecWriteScratch.x = 0;
    _vecWriteScratch.y = -wy;
    _vecWriteScratch.z = 0;
    setBodyAngvel(rec.body, _vecWriteScratch, true);
    table.markPostDirty(row, POST_W_DIRTY);
  }

  // PQ-137.11: player contact structural give.
  // The player is not ammunition: the solver's planar velocity response is REAL and passes
  // through untouched, but contact may never spin or kick the hull — yaw pose and rate restore
  // to the _captureExpectedKinematics() baseline, yaw-rate ceiling included.
  applyPlayerStructuralGive(rec) {
    const e = rec.expected;
    if (!e) return 0;
    const table = this.owner._bodyTable;
    const post = table.post;
    const row = this.owner._ensureRow(rec);
    const ov = this.owner._postFields(rec, row, BODY_LINVEL | BODY_ANGVEL | BODY_ROTATION);
    const vRawX = post[ov + PLANAR_VX];
    const vRawZ = post[ov + PLANAR_VZ];
    const vx = finite(vRawX);
    const vz = finite(vRawZ);

    // OWNER RECEIPTS (PQ-137.11 A). Before restoring anything, record what the SOLVER tried to do
    // to the player's heading and course. The rule's own answer is published beside it, so a
    // receipt can show both "what a rock tried to do to my nose" and "what I let through" instead
    // of only the second. Measured here and nowhere else: after the yaw restore below the evidence
    // is gone. Nothing on this path changes what the rule does.
    const wRawY = post[ov + PLANAR_WY];
    _quatReadScratch.x = post[ov + PLANAR_QX];
    _quatReadScratch.y = post[ov + PLANAR_QY];
    _quatReadScratch.z = post[ov + PLANAR_QZ];
    _quatReadScratch.w = post[ov + PLANAR_QW];
    const solverYaw = wrapAngle(yawFromQuat(_quatReadScratch));
    const solverHeadingKickRad = Number.isFinite(e.yaw) ? wrapAngle(solverYaw - e.yaw) : 0;
    const solverYawRateKick = -finite(wRawY) - finite(e.wy);
    const expectedSpeedForCourse = Math.hypot(e.vx, e.vz);
    const solverSpeed = Math.hypot(vx, vz);
    // A course is only defined when there is motion to have a direction. Two hulls at rest touching
    // have no course to change, and atan2(0, 0) would invent one.
    const solverCourseKickRad = (expectedSpeedForCourse > PLAYER_CONTACT_ACTIVITY_EPSILON
      && solverSpeed > PLAYER_CONTACT_ACTIVITY_EPSILON)
      ? wrapAngle(Math.atan2(vz, vx) - Math.atan2(e.vz, e.vx))
      : 0;

    const rawDvx = Number(vRawX) - e.vx;
    const rawDvz = Number(vRawZ) - e.vz;
    const rawDv = Math.hypot(rawDvx, rawDvz);
    const hasNativeFixedBraking = this.playerHasNativeFixedContactBraking(rec);
    const nativeFixedBrakingX = hasNativeFixedBraking ? this.owner._playerFixedBrakingScratch.x : 0;
    const nativeFixedBrakingZ = hasNativeFixedBraking ? this.owner._playerFixedBrakingScratch.z : 0;
    const residualDvx = rawDvx - nativeFixedBrakingX;
    const residualDvz = rawDvz - nativeFixedBrakingZ;
    const residualDv = Math.hypot(residualDvx, residualDvz);

    const closingFraction = this.playerContactClosingFraction(rec);
    const unexplained = rawDv > PLAYER_CONTACT_ACTIVITY_EPSILON;
    const hasDynamicContact = unexplained && this.playerInLiveContact(rec, true);
    // A contact-force receipt only exists for collider pairs that crossed the gameplay
    // threshold (SG02_CONTACT_FORCE_EVENT_THRESHOLD_N): a sustained light grind, or a
    // scrape spread across the primitives of compound colliders, stays receiptless while
    // still doing real contact work. Genuinely uncoupled delta-V — rope/joint constraint
    // work, island noise — leaves no receipt AND no live contact pair; only that carries
    // solver momentum the give pass must not rewrite.
    const receiptlessContact = closingFraction == null && unexplained
      && (hasDynamicContact || this.playerInLiveContact(rec));
    const isActive = unexplained && (closingFraction != null || receiptlessContact);
    const tickNow = Number.isFinite(this.owner._simTick) ? this.owner._simTick : this.owner.tick;
    if (isActive) {
      const lastTick = rec._playerContactLastTick;
      const gap = Number.isFinite(lastTick) ? tickNow - lastTick : Infinity;
      if (gap > PLAYER_CONTACT_EVENT_BRIDGE_TICKS) {
        rec._playerContactCumulativeDeltaV = 0;
      }
      rec._playerContactLastTick = tickNow;
    }

    const cumulative = rec._playerContactCumulativeDeltaV || 0;
    const preservesSolverResponse = rec._tumbling === true
      || !!rec._lines?.size
      // A dynamic partner keeps the opposite solver impulse. Restoring just the
      // player's graze velocity would create momentum/energy on every contact.
      || hasDynamicContact
      || closingFraction > 0.55
      || (closingFraction == null && !receiptlessContact);
    let eventBudget = 5;
    let remainingBudget = 0;
    if (!preservesSolverResponse || hasNativeFixedBraking) {
      const fallback = (rec.entity && (rec.entity.combatSpeed || rec.entity.maxSpeed)) || 0;
      const cruise = resolveGovernedCombatSpeed(rec.entity, null, fallback);
      eventBudget = (Number.isFinite(cruise) && cruise > 0)
        ? Math.min(5, PLAYER_CONTACT_MAX_CRUISE_FRACTION * cruise)
        : 5;
      remainingBudget = Math.max(0, eventBudget - cumulative);
    }
    // Native fixed-wall stopping is admitted componentwise below. Once the ordinary branch is
    // otherwise active, only the unrelated residual solver delta draws on the give budget.
    let clampedInwardX = 0;
    let clampedInwardZ = 0;
    const usesNativeFixedAllowance = hasNativeFixedBraking && !preservesSolverResponse;
    const budgetDvx = usesNativeFixedAllowance ? residualDvx : rawDvx;
    const budgetDvz = usesNativeFixedAllowance ? residualDvz : rawDvz;
    const budgetDv = Math.hypot(budgetDvx, budgetDvz);
    let contactDvBudget;
    let victimBound;
    if (preservesSolverResponse) {
      victimBound = this.victimDvBound(rec);
      contactDvBudget = (!Number.isFinite(rawDv) || rawDv > victimBound)
        ? this.contactResponseDvBudget(rec, victimBound)
        : Infinity;
    } else {
      contactDvBudget = (!Number.isFinite(budgetDv) || budgetDv > remainingBudget)
        ? remainingBudget
        : Infinity;
    }
    // A fixed-wall-only response may exceed MAX_CONTACT_DV while its unrelated remainder stays
    // inside one ordinary event budget. Preserve the solver's de-penetration pose in that case;
    // mixed contacts keep the budgeted post-solve pose path.
    const fixedWallPoseRewrite = usesNativeFixedAllowance
      && Number.isFinite(rawDv)
      && rawDv > (victimBound === undefined ? (victimBound = this.victimDvBound(rec)) : victimBound)
      && Number.isFinite(residualDv)
      && residualDv <= eventBudget;
    const preservesSolverPose = preservesSolverResponse || fixedWallPoseRewrite;
    let acceptedVx = vx;
    let acceptedVz = vz;
    const needsRewrite = !Number.isFinite(budgetDv) || budgetDv > contactDvBudget || fixedWallPoseRewrite;
    if (needsRewrite) {
      if (Number.isFinite(budgetDv) && budgetDv > 0 && contactDvBudget > 0) {
        // A fixed-wall pose rewrite can be requested even when the residual already fits the
        // event budget, whose sentinel is Infinity. Never let that sentinel turn a finite
        // residual into NaN/Infinity; a fitting residual passes through at scale one.
        const scale = Number.isFinite(contactDvBudget)
          ? Math.min(1, contactDvBudget / budgetDv) : 1;
        if (usesNativeFixedAllowance) {
          acceptedVx = e.vx + nativeFixedBrakingX + budgetDvx * scale;
          acceptedVz = e.vz + nativeFixedBrakingZ + budgetDvz * scale;
        } else {
          acceptedVx = e.vx + rawDvx * scale;
          acceptedVz = e.vz + rawDvz * scale;
        }
      } else {
        acceptedVx = e.vx + (usesNativeFixedAllowance ? nativeFixedBrakingX : 0);
        acceptedVz = e.vz + (usesNativeFixedAllowance ? nativeFixedBrakingZ : 0);
      }
      // D234: a wall the pose is held against also holds the velocity axis. A budget-capped
      // rewrite may restore most of the expected velocity (the graze rule is about momentum,
      // not tunneling), but it may never re-admit the inward component a live fixed contact
      // is actively stopping — otherwise sustained thrust reads as ~30-45 WU/s of flight
      // while the hull sits parked on the manifold. Tangential slide survives untouched.
      const scratch = this.owner._fixedContactNormalScratch || (this.owner._fixedContactNormalScratch = []);
      const normalCount = this.liveFixedContactNormals(rec, scratch);
      for (let i = 0; i < normalCount; i++) {
        const n = scratch[i];
        const inward = acceptedVx * n.x + acceptedVz * n.z;
        if (inward < 0) {
          acceptedVx -= inward * n.x;
          acceptedVz -= inward * n.z;
          clampedInwardX -= inward * n.x;
          clampedInwardZ -= inward * n.z;
        }
      }
      this.writeContactVelocity(rec, row, acceptedVx, acceptedVz);
      if (preservesSolverPose) {
        const predictedX = Number.isFinite(e.x)
          ? e.x : finite(this.owner._bodyPose(rec).x) + e.vx * this.owner.fixedDt;
        const predictedZ = Number.isFinite(e.z)
          ? e.z : finite(this.owner._bodyPose(rec).z) + e.vz * this.owner.fixedDt;
        _vecWriteScratch.x = predictedX + (acceptedVx - e.vx) * this.owner.fixedDt;
        _vecWriteScratch.y = rec.depthBox != null ? finite(post[this.owner._postFields(rec, row, BODY_TRANSLATION) + PLANAR_TY]) : 0;
        _vecWriteScratch.z = predictedZ + (acceptedVz - e.vz) * this.owner.fixedDt;
        setBodyTranslation(rec.body, _vecWriteScratch, true);
        this.owner._setBodyPose(rec, _vecWriteScratch.x, _vecWriteScratch.z);
        table.markPostDirty(row, POST_P_DIRTY);
      } else {
        // The episode ceiling bounds the kick, never the wall: the budgeted branch keeps the
        // solver's post-solve translation so contact de-penetration still carries the hull out
        // of solids — rewriting it to predicted + accepted·dt made ordinary contact tunnel.
        const op = this.owner._postFields(rec, row, BODY_TRANSLATION);
        this.owner._setBodyPose(rec, finite(post[op + PLANAR_TX]), finite(post[op + PLANAR_TZ]));
      }
    }

    // Only contact work draws on the cruise budget: receipted ordinary contact, and
    // receiptless pushes while a live pair proves the hull is touching. Uncoupled delta-V
    // carries earned solver momentum, not contact work. A live rope deliberately transfers
    // momentum through its constraint, including solid hull contact; keep that solver
    // response subject to the same numerical safety bound as a direct slam. The existing
    // attachment cache is refreshed before every solve, so no contact-time scan or
    // serialized entity metadata decides whether the player is physically coupled.
    const actualPlayerDeltaV = Math.hypot(acceptedVx - e.vx, acceptedVz - e.vz);
    if (isActive && !preservesSolverResponse) {
      // Inward components the live fixed-contact clamp removed are the wall's own braking —
      // admitted contact work like nativeFixedBraking, not knock drawing on the episode budget.
      const budgetedAppliedDeltaV = usesNativeFixedAllowance
        ? Math.hypot(acceptedVx - e.vx - nativeFixedBrakingX - clampedInwardX,
          acceptedVz - e.vz - nativeFixedBrakingZ - clampedInwardZ)
        : Math.hypot(acceptedVx - e.vx - clampedInwardX,
          acceptedVz - e.vz - clampedInwardZ);
      rec._playerContactCumulativeDeltaV = cumulative + budgetedAppliedDeltaV;
    }

    const yaw = Number.isFinite(e.yaw) ? e.yaw : 0;
    setBodyRotation(rec.body, quatFromYawInto(yaw, _quatWriteScratch), true);
    invalidatePreStepYaw(rec);
    table.markPostDirty(row, POST_Q_DIRTY);
    this.writeContactSpin(rec, row, finite(e.wy));

    rec._lastAppliedPlayerDeltaV = actualPlayerDeltaV;
    // What the solver asked for, and what the rule answered. Heading applied is ZERO BY
    // CONSTRUCTION — the pose is restored to the no-contact prediction — and it is published
    // anyway, because a number that is always zero because the rule holds is evidence, and a
    // number that is always zero because nobody measured it is not. Applied course is the
    // solver's real course: the velocity answer passed through whole.
    rec._lastSolverPlayerHeadingRad = solverHeadingKickRad;
    rec._lastSolverPlayerYawRateKick = solverYawRateKick;
    rec._lastSolverPlayerCourseRad = solverCourseKickRad;
    rec._lastAppliedPlayerHeadingRad = 0;
    const appliedSpeed = Math.hypot(acceptedVx, acceptedVz);
    rec._lastAppliedPlayerCourseRad = (expectedSpeedForCourse > PLAYER_CONTACT_ACTIVITY_EPSILON
      && appliedSpeed > PLAYER_CONTACT_ACTIVITY_EPSILON)
      ? wrapAngle(Math.atan2(acceptedVz, acceptedVx) - Math.atan2(e.vz, e.vx))
      : 0;
    return actualPlayerDeltaV;
  }

  distributeAppliedPlayerDeltaV(receipts, rec) {
    // The contact traversal already identified the player. Only look at
    // this solve's contacts, without copying rows or walking the body map.
    const id = rec.entity.id;
    const applied = rec._lastAppliedPlayerDeltaV || 0;
    let total = 0, count = 0, last = -1;
    for (let i = 0; i < receipts.length; i++) {
      const r = receipts[i];
      if (r.aId !== id && r.bId !== id) continue;
      total += finite(r.impulse, 0);
      count++;
      last = i;
    }
    let assigned = 0;
    for (let i = 0; i <= last; i++) {
      const r = receipts[i];
      if (r.aId !== id && r.bId !== id) continue;
      // Angles describe the whole tick. Only the velocity change is shared.
      r.solverPlayerHeadingRad = finite(rec._lastSolverPlayerHeadingRad, 0);
      r.solverPlayerYawRateKick = finite(rec._lastSolverPlayerYawRateKick, 0);
      r.solverPlayerCourseRad = finite(rec._lastSolverPlayerCourseRad, 0);
      r.appliedPlayerHeadingRad = finite(rec._lastAppliedPlayerHeadingRad, 0);
      r.appliedPlayerCourseRad = finite(rec._lastAppliedPlayerCourseRad, 0);
      const share = i === last ? applied - assigned
        : total > 0 ? (finite(r.impulse, 0) / total) * applied : applied / count;
      r.appliedPlayerDeltaV = share;
      assigned += share;
    }
  }

  // Clamp the solver-contact contribution to this tick's velocity change (see MAX_CONTACT_DV).
  // Angular damping also lands in the "excess" term but at ≤0.7% of the rate per tick it never
  // approaches the clamp. The absolute yaw ceiling is the final sanity net: nothing in the game
  // may leave a body spinning faster than SANE_MAX_YAW_RATE, contacts or otherwise.
  // Powered craft keep their helm: contact may shove them off a rock, but leftover contact
  // yaw is stripped so the nose stays on the pilot/AI heading. Combat/Massline torque is
  // already inside expected.wy, so authored tumbles still spin.
  // Restores the no-contact predicted pose when world.step left the body past the impossible
  // bound (SANE_MAX_SOLVER_POSE_JUMP). Runs before both give branches: the receiptless
  // detonation fails their dv-budget gate ("not involved" → Infinity), so without this a hull
  // teleported by the degenerate narrow phase kept the fling pose while its velocity was
  // clamped — stranding it megameters out on a slow drive home. The repair restores the pose
  // only; the ordinary dv clamps below still bound whatever velocity the detonation left.
  repairSolverPoseJump(rec, e) {
    if (!rec.body || typeof rec.body.translation !== 'function') return;
    const row = this.owner._ensureRow(rec);
    const op = this.owner._postFields(rec, row, BODY_TRANSLATION);
    const px = Number(this.owner._bodyTable.post[op + PLANAR_TX]);
    const pz = Number(this.owner._bodyTable.post[op + PLANAR_TZ]);
    if (!Number.isFinite(e.x) || !Number.isFinite(e.z)) return;
    const jx = Number.isFinite(px) ? px - e.x : SANE_MAX_SOLVER_POSE_JUMP * 2;
    const jz = Number.isFinite(pz) ? pz - e.z : SANE_MAX_SOLVER_POSE_JUMP * 2;
    if (jx * jx + jz * jz <= SANE_MAX_SOLVER_POSE_JUMP * SANE_MAX_SOLVER_POSE_JUMP) return;
    _vecWriteScratch.x = e.x;
    _vecWriteScratch.y = rec.depthBox != null ? finite(this.owner._bodyTable.post[op + PLANAR_TY]) : 0;
    _vecWriteScratch.z = e.z;
    setBodyTranslation(rec.body, _vecWriteScratch, true);
    this.owner._setBodyPose(rec, e.x, e.z);
    this.owner._bodyTable.markPostDirty(row, POST_P_DIRTY);
  }

  applyStructuralGive(rec, row) {
    const e = rec.expected;
    this.repairSolverPoseJump(rec, e);
    const table = this.owner._bodyTable;
    if (table.stepFlags[row] & STEP_PLAYER) {
      this.applyPlayerStructuralGive(rec);
      return;
    }
    const ov = this.owner._postFields(rec, row, BODY_LINVEL | BODY_ANGVEL);
    const vRawX = table.post[ov + PLANAR_VX];
    const vRawZ = table.post[ov + PLANAR_VZ];
    const wRawY = table.post[ov + PLANAR_WY];
    let vx = finite(vRawX);
    let vz = finite(vRawZ);
    let wy = -finite(wRawY) || 0;
    let touched = false;
    const rawDvx = Number(vRawX) - e.vx;
    const rawDvz = Number(vRawZ) - e.vz;
    // One bound per solve: victimDvBound reads only this tick's receipts and partner
    // stamps, which nothing in this pass mutates (body writes below touch the Rapier
    // body and dirty flags, never expected/stepContacts/stamps).
    let dvBound;
    if (!(Math.abs(rawDvx) + Math.abs(rawDvz) <= CONTACT_DV_NO_CORRECTION)) {
      const rawDv = Math.hypot(rawDvx, rawDvz);
      const rawDvFinite = Number.isFinite(rawDv);
      dvBound = this.victimDvBound(rec);
      const contactDvBudget = (!rawDvFinite || rawDv > dvBound)
        ? this.contactResponseDvBudget(rec, dvBound)
        : Infinity;
      if (!rawDvFinite || rawDv > contactDvBudget) {
        let acceptedDvx = 0;
        let acceptedDvz = 0;
        if (rawDvFinite && rawDv > 0) {
          const scale = contactDvBudget / rawDv;
          acceptedDvx = rawDvx * scale;
          acceptedDvz = rawDvz * scale;
        }
        const predictedX = Number.isFinite(e.x)
          ? e.x : finite(this.owner._bodyPose(rec).x) + e.vx * this.owner.fixedDt;
        const predictedZ = Number.isFinite(e.z)
          ? e.z : finite(this.owner._bodyPose(rec).z) + e.vz * this.owner.fixedDt;
        _vecWriteScratch.x = predictedX + acceptedDvx * this.owner.fixedDt;
        _vecWriteScratch.y = rec.depthBox != null ? finite(table.post[this.owner._postFields(rec, row, BODY_TRANSLATION) + PLANAR_TY]) : 0;
        _vecWriteScratch.z = predictedZ + acceptedDvz * this.owner.fixedDt;
        setBodyTranslation(rec.body, _vecWriteScratch, true);
        this.owner._setBodyPose(rec, _vecWriteScratch.x, _vecWriteScratch.z);
        table.markPostDirty(row, POST_P_DIRTY);
        if (!rawDvFinite) {
          vx = e.vx;
          vz = e.vz;
          touched = true;
        }
      }
    }
    const dvx = vx - e.vx;
    const dvz = vz - e.vz;
    if (Math.abs(dvx) + Math.abs(dvz) > CONTACT_DV_NO_CORRECTION) {
      const dv = Math.hypot(dvx, dvz);
      const closingDv = Math.hypot(e.vx, e.vz);
      const baseLimit = swarmFeelContact(rec && rec.entity)
        ? (dvBound === undefined ? (dvBound = this.victimDvBound(rec)) : dvBound)
        : (rec._tumbling === true || rec.tumblingPartner
          ? TUMBLE_MAX_CONTACT_DV : MAX_CONTACT_DV);
      const maxContactDv = Math.max(baseLimit, closingDv + baseLimit);
      if (dv > maxContactDv) {
        const scale = maxContactDv / dv;
        vx = e.vx + dvx * scale;
        vz = e.vz + dvz * scale;
        touched = true;
      }
    }
    const dw = wy - e.wy;
    const helmLocked = craftKeepsHelmThroughContact(rec) && rec._tumbling !== true;
    const contactYaw = helmLocked && Math.abs(dw) > CRAFT_CONTACT_YAW_EPS;
    const yawCap = helmLocked ? 0 : (rec._tumbling === true ? SANE_MAX_YAW_RATE : MAX_CONTACT_DW);
    if (Math.abs(dw) > (helmLocked ? CRAFT_CONTACT_YAW_EPS : yawCap)) {
      wy = e.wy + Math.sign(dw) * yawCap;
      touched = true;
    }
    if (contactYaw && Number.isFinite(e.yaw)) {
      setBodyRotation(rec.body, quatFromYawInto(e.yaw, _quatWriteScratch), true);
      invalidatePreStepYaw(rec);
      table.markPostDirty(row, POST_Q_DIRTY);
      touched = true;
    }
    if (Math.abs(wy) > SANE_MAX_YAW_RATE) {
      wy = clamp(wy, -SANE_MAX_YAW_RATE, SANE_MAX_YAW_RATE);
      touched = true;
    }
    if ((rec._tumbling || rec._carryBounceMaterial) && rec.stepContacts?.length) {
      const receipts = rec.stepContacts;
      const own = rec.entity.id;
      for (let i = 0; i < receipts.length; i++) {
        const receipt = receipts[i];
        const otherId = receipt.aId === own ? receipt.bId : (receipt.bId === own ? receipt.aId : null);
        if (otherId == null) continue;
        const other = this.owner.records.get(otherId);
        if (!other || other.spec.dynamic) continue; // hull-on-hull stays with the solver + raised bounds
        // The solver already oriented this face a -> b. A rail's centre can be a
        // long way down the tangent, so use the signed face itself for rebound.
        const side = receipt.aId === own ? -1 : 1;
        const nx = side * finite(receipt.normal && receipt.normal.x);
        const nz = side * finite(receipt.normal && receipt.normal.z);
        const closing = -(finite(e.vx) * nx + finite(e.vz) * nz);
        if (!(closing > TUMBLE_RICOCHET_MIN_CLOSING)) continue;
        // CCD can leave a fitted rock almost stationary against a fixed
        // wall. Return its earned normal speed while preserving the tangent.
        const bank = rec._carryBounceMaterial
          && this.owner._throwContacts.get(rec.entity.carry)?.hits.get(other.entity)?.struck === this.owner.tick;
        if (!bank && !rec._tumbling) continue;
        const wanted = (bank ? TUMBLE_RESTITUTION : tumbleRestitutionFor(rec)) * closing;
        const leaving = vx * nx + vz * nz;
        if (leaving < wanted) {
          const add = Math.min(wanted - leaving, bank ? TUMBLE_MAX_CONTACT_DV
            : (dvBound === undefined ? (dvBound = this.victimDvBound(rec)) : dvBound));
          vx += add * nx;
          vz += add * nz;
          touched = true;
        }
      }
    }
    if (!touched) return;
    this.writeContactVelocity(rec, row, vx, vz);
    this.writeContactSpin(rec, row, wy);
  }

  // A tumbling hull swaps to the projectile contact material and back. Rapier reads the collider's
  // restitution and combine rule at each contact, so the change lands on the next world.step().
  syncTumbleMaterial(rec, tumbling) {
    const R = this.owner.RAPIER;
    const rules = R && R.CoefficientCombineRule;
    rec._tumbleMaterial = tumbling;
    if (!rules || !Array.isArray(rec.colliders)) return;
    const base = contactMaterialFor(rec.entity, rec.spec);
    const restitution = tumbling ? (rec._carryBounceMaterial ? TUMBLE_RESTITUTION : tumbleRestitutionFor(rec)) : base.restitution;
    const rule = tumbling ? rules.Max : (base.restitutionCombine === 'min' ? rules.Min
      : base.restitutionCombine === 'max' ? rules.Max
      : rules.Average);
    if (rec.body && typeof rec.body.setAngularDamping === 'function') {
      const damping = tumbling ? tumbleAngularDampingFor(rec) : base.angularDamping;
      rec.body.setAngularDamping(rec.floorBody === true && this.owner._floorLaw ? Math.max(damping, this.owner._floorLaw.angularDamping) : damping);
    }
    for (const collider of rec.colliders) {
      if (typeof collider.setRestitution === 'function') collider.setRestitution(restitution);
      if (rule != null && typeof collider.setRestitutionCombineRule === 'function') collider.setRestitutionCombineRule(rule);
    }
  }

  // Rank-1 CCD gate: reevaluate CCD on every sync from live speed/boost state, body-level only.
  // spec.ccd authoring stays intact (no record rebuilds); authored ccd:false is never overridden.
  applyCcdGate(rec, entity, knownType = undefined) {
    if (!rec || !rec.spec.dynamic || !rec.spec.ccd) return;
    if (entity && entity.physicsSleeping === true) return;
    this.ccdGateDecide(rec, entity, knownType === undefined ? entity.type : knownType, entity && entity.flags);
  }

  // The gate's decision for an awake CCD-authored dynamic body; `flags` is entity.flags.
  // Sync saw a stationary mirror. Apply the same speed gate to the wake
  // impulse and tow response before the body can sweep through its target.
  gateWakeCcd(rec, vx, vy, vz) {
    _vecWriteScratch.x = vx;
    _vecWriteScratch.y = vy;
    _vecWriteScratch.z = vz;
    const e = rec.entity;
    this.ccdGateDecide(rec, e, e.type, e.flags, _vecWriteScratch);
  }

  ccdGateDecide(rec, entity, type, flags, velocity) {
    const desired = this.ccdWanted(entity, type, flags, rec.ccdEnabled, rec.floorBody === true, velocity);
    if (desired !== rec.ccdEnabled) this.setCcd(rec, desired);
  }

  setCcd(rec, desired) {
    if (typeof rec.body.enableCcd === 'function') rec.body.enableCcd(desired);
    rec.ccdEnabled = desired;
    const row = this.owner._rowOf(rec);
    if (row >= 0) {
      const flags = this.owner._bodyTable.rosterFlags;
      flags[row] = desired ? flags[row] | ROSTER_CCD : flags[row] & ~ROSTER_CCD;
    }
  }

  ccdWanted(entity, type, flags, enabled, floorBody, velocity) {
    const craft = type === 'ship' || type === 'drone' || type === 'payload';
    if (craft && flags?.boosting) return true;
    const vel = velocity || entity?.vel;
    if (!vel) return false;
    const depth = !craft && floorBody;
    const columns = ColumnVec3.tableOf(vel);
    const slot = columns === null ? -1 : ColumnVec3.slotOf(vel);
    const x = finite(columns === null ? vel.x : columns.vel.x[slot]);
    const z = finite(columns === null ? vel.z : columns.vel.z[slot]);
    const y = depth ? finite(columns === null ? vel.y : columns.vel.y[slot]) : 0;

    // A loose body sweeps at half a radius of travel, with hysteresis at a
    // third. Bound the norm first: only the threshold band needs Math.hypot.
    const dt = craft ? 1 : this.owner.fixedDt;
    const threshold = craft ? (enabled ? CCD_GATE_DISABLE_SPEED : CCD_GATE_ENABLE_SPEED)
      : Math.max(0.5, finite(entity?.radius, 1)) / (enabled ? 3 : 2);
    const max = Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) * dt;
    if (max * 2 < threshold) return false;
    if (max > threshold) return true;
    const travel = (craft ? Math.hypot(x, z) : Math.hypot(x, y, z)) * dt;
    return enabled ? travel >= threshold : travel > threshold;
  }

  captureContactImpacts() {
    if (!this.owner._eventQueue || typeof this.owner._eventQueue.drainContactForceEvents !== 'function') return [];
    const drain = {};
    const vector = this.owner._impactVectorScratch;
    const readDirection = this.owner._batchIO?.maxForceDirection;
    // Retained nested-map merge keyed by raw entity ids. A compound pair can emit many
    // collider events, but only its final accepted event contributes the receipt position.
    // Keep that event's ordered colliders and read their manifold after the merge.
    const merged = this.owner._impactMergeRows;
    for (const byB of merged.values()) {
      byB.clear();
      this.owner._impactByBPool.push(byB);
    }
    merged.clear();
    const receipts = this.owner._impactReceipts;
    receipts.length = 0;
    this.owner._eventQueue.drainContactForceEvents((event) => {
      const ownedA = this.owner._colliderOwners.get(event.collider1());
      const ownedB = this.owner._colliderOwners.get(event.collider2());
      if (!ownedA || !ownedB || ownedA.rec === ownedB.rec) return;
      const recA = ownedA.rec;
      const recB = ownedB.rec;
      const rawImpulse = Math.max(0, finite(event.totalForceMagnitude())) * this.owner.fixedDt;
      if (!(rawImpulse > 0)) return;
      // Scalar running min; identical to Math.min(...dynamicCaps) including NaN propagation.
      let cap = Infinity;
      const direction = readDirection ? readDirection(event, vector) : event.maxForceDirection();
      const aFirst = compareIds(recA.entity.id, recB.entity.id) <= 0;
      const a = aFirst ? recA : recB;
      const b = aFirst ? recB : recA;
      // Participant facts cannot change during the drain (impactFactsFor), so a compound
      // pair's later collider events reuse the first event's reads verbatim.
      const factsA = impactFactsFor(this.owner, drain, a);
      const factsB = impactFactsFor(this.owner, drain, b);
      const factsRecA = aFirst ? factsA : factsB;
      const factsRecB = aFirst ? factsB : factsA;
      const aVx = factsA.vx;
      const aVz = factsA.vz;
      const bVx = factsB.vx;
      const bVz = factsB.vz;
      const nABx = factsB.kinX - factsA.kinX;
      const nABz = factsB.kinZ - factsA.kinZ;
      const normal = normalizePlanarDirection(direction, vector);
      if (normal.x * nABx + normal.z * nABz < 0) {
        normal.x = -normal.x;
        normal.z = -normal.z;
      }
      // S1/P2: the pair's real impact speed — the same inputs the receipt reports below.
      // The receipt normal is normalized once here; closing and causal attribution share
      // the components (each wrapper used to re-derive the same length per event). The
      // second normalization of the already-unit normal is kept: it is part of the
      // published closing/causal arithmetic, rounding included.
      const normalLength = Math.hypot(finite(normal.x), finite(normal.z));
      const unitValid = normalLength > DIRECT_CONTACT_CAUSAL_EPSILON;
      const unitX = unitValid ? finite(normal.x) / normalLength : 0;
      const unitZ = unitValid ? finite(normal.z) / normalLength : 0;
      const pairClosing = unitValid
        ? closingSpeedFromUnit(aVx, aVz, bVx, bVz, unitX, unitZ) : 0;
      // A contact with a hull that has lost its helm is a projectile hit: the raised bound applies to
      // BOTH sides, or the struck hull's own 40 WU/s per-tick bound would truncate the knock.
      // The player's own record keeps the ordinary bound: its per-contact delta-V feeds the fragile-cargo
      // and camera-trauma receipts, and a fling must not raise what a hit on the player costs it.
      const tumbleContact = factsRecA.tumbling || factsRecB.tumbling;
      // S1/P2: unstamped bodies keep the legacy rule — any tumbling partner is a projectile
      // hit. A stamped Swarm victim needs MORE: a projectile partner (tumbling or
      // impulse-thrown) AND a real pre-solve impact, so a resting thrown body or a
      // slow-drifting tumble cannot inflate the receipt. Same bar as _victimDvBound.
      const contactA = factsRecA.contact;
      const contactB = factsRecB.contact;
      const raisedA = contactA
        ? (factsRecA.tumbling
          || (projectileFor(this, factsRecB, recB, contactA) && pairClosing >= contactA.impactMinClosing))
        : tumbleContact;
      const raisedB = contactB
        ? (factsRecB.tumbling
          || (projectileFor(this, factsRecA, recA, contactB) && pairClosing >= contactB.impactMinClosing))
        : tumbleContact;
      if (factsRecA.dynamic) {
        cap = Math.min(cap, factsRecA.effMass
          * (raisedA && !factsRecA.isPlayer ? TUMBLE_MAX_CONTACT_DV : MAX_CONTACT_DV));
      }
      if (factsRecB.dynamic) {
        cap = Math.min(cap, factsRecB.effMass
          * (raisedB && !factsRecB.isPlayer ? TUMBLE_MAX_CONTACT_DV : MAX_CONTACT_DV));
      }
      if (cap === Infinity) return;
      const boundedImpulse = Math.min(rawImpulse, cap);
      if (!(boundedImpulse > 0)) return;

      let byB = merged.get(a.entity.id);
      if (!byB) {
        byB = this.owner._impactByBPool.length ? this.owner._impactByBPool.pop() : new Map();
        merged.set(a.entity.id, byB);
      }
      const row = byB.get(b.entity.id);
      const existing = row?.receipt;
      const impulse = Math.min((existing && existing.impulse || 0) + boundedImpulse, cap);
      // SFQ-B183 — the receipt normal is published oriented aId→bId, the same convention the
      // custom backend's contactNormalInto already guarantees (and that hullScars.js and feel.js
      // document: "the solver pushes body b along +normal"). Rapier's maxForceDirection follows
      // the event's own collider order, which is unrelated to the sorted pair, so without this
      // re-orientation the sign is a solver-internal artifact and no consumer may sign a throw
      // against it. nAB (computed above from the pair kinematics) is the positional a→b axis;
      // the flip keeps the solver's true normal direction and fixes only which half it names.
      // A degenerate axis (co-located kinematics) stays unflipped — nothing honest to sign.
      // A compound hull's center can lie far along a face from the contact point. Use the
      // strongest closing contact's surface for both stopping response and causal attribution.
      const keepClosingContact = existing && pairClosing <= existing.preSolveClosingSpeed;
      const causalActorId = keepClosingContact ? existing.causalActorId
        : (unitValid
          ? causalActorFromUnit(a.entity.id, b.entity.id, aVx, aVz, bVx, bVz, unitX, unitZ)
          : null);
      const isPlayerReceipt = factsA.isPlayer || factsB.isPlayer;
      const receipt = existing || {
        schemaVersion: 1,
        tick: this.owner.tick + 1,
        aId: a.entity.id,
        bId: b.entity.id,
        // Capture lives before any contact listener can recycle an endpoint id.
        aGeneration: a.entity.occupantGeneration,
        bGeneration: b.entity.occupantGeneration,
        pos: null,
      };
      // The row stays private until this drain ends. Reuse its receipt for compound
      // contacts, keeping the prior strongest normal independent of the latest normal.
      receipt.impulse = impulse;
      if (!keepClosingContact) {
        const saved = receipt.normal ??= {};
        saved.x = normal.x;
        saved.z = normal.z;
      }
      receipt.causalActorId = causalActorId;
      if (!keepClosingContact) receipt.preSolveClosingSpeed = pairClosing;
      if (isPlayerReceipt) {
        // Compound pairs may report several force events in one step. Keep the normal beside
        // the largest closing measurement for the player braking classifier as well.
        if (!keepClosingContact) receipt.preSolveClosingNormal = receipt.normal;
        receipt.appliedPlayerDeltaV = 0;
        // Filled by distributeAppliedPlayerDeltaV. Present from birth so a reader can tell
        // "the rule reported nothing" from "the field does not exist on this build".
        receipt.solverPlayerHeadingRad = 0;
        receipt.solverPlayerYawRateKick = 0;
        receipt.solverPlayerCourseRad = 0;
        receipt.appliedPlayerHeadingRad = 0;
        receipt.appliedPlayerCourseRad = 0;
      }
      if (row) {
        if (!keepClosingContact) {
          row.ownedA = ownedA;
          row.ownedB = ownedB;
        }
      } else {
        byB.set(b.entity.id, { receipt, ownedA, ownedB });
      }
    });
    for (const byB of merged.values()) {
      for (const row of byB.values()) {
        row.receipt.pos = this.contactImpactPoint(row.ownedA, row.ownedB);
        row.solved = this.owner._contactPointScratch.solved;
        receipts.push(row.receipt);
      }
    }
    receipts.sort((a, b) => compareIds(a.aId, b.aId) || compareIds(a.bId, b.bId));
    return receipts;
  }

  contactImpactPoint(ownedA, ownedB) {
    const point = this.owner._contactPointScratch;
    point.solved = false;
    point.x = NaN;
    point.z = NaN;
    if (typeof this.owner.world.contactPair === 'function') {
      this.owner.world.contactPair(ownedA.collider, ownedB.collider, this.owner._contactManifoldCb);
    }
    // A solver point normally supplies both coordinates. For a missing coordinate only,
    // fall back to the midpoint of the native body centers.
    if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) {
      const a = ownedA.rec.mount || bodyTranslation(ownedA.rec.body);
      const b = ownedB.rec.mount || bodyTranslation(ownedB.rec.body);
      point.x = finite(point.x, (finite(a.x) + finite(b.x)) * 0.5);
      point.z = finite(point.z, (finite(a.z) + finite(b.z)) * 0.5);
    }
    const global = frameToGlobal(point, this.owner._frameOrigin, this.owner._globalScratch);
    return { x: finite(global.x), z: finite(global.z) };
  }

  applyBodyResponse(rec, response) {
    if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body
      || typeof rec.body.setAdditionalMassProperties !== 'function') return false;
    const massScale = positive(response && response.massScale, 1);
    const inertiaScale = positive(response && response.inertiaScale, massScale);
    if (rec.bodyResponseMassScale === massScale && rec.bodyResponseInertiaScale === inertiaScale) {
      return true;
    }
    const mass = rec.spec.mass * massScale;
    const inertiaY = rec.spec.inertiaY * inertiaScale;
    try {
      rec.body.setAdditionalMassProperties(
        mass,
        vector3(rec.spec.centerOfMass),
        rec.floorBody === true ? floorBodyInertia(rec.entity, rec.spec, inertiaScale) : { x: 1, y: inertiaY, z: 1 },
        { x: 0, y: 0, z: 0, w: 1 },
        true,
      );
      rec.body.recomputeMassPropertiesFromColliders();
      rec.effectiveMass = mass;
      rec.effectiveInertiaY = inertiaY;
      rec.bodyResponseMassScale = massScale;
      rec.bodyResponseInertiaScale = inertiaScale;
      return true;
    } catch (_) {
      return false;
    }
  }

  // The command's maxSpeed bounds what the body's OWN drive may produce. It never truncates
  // momentum the body was GIVEN — a shove, a rope throw, a well fling, a contact (design/VISION.md:
  // "light ships are ammunition"; "he becomes a projectile"). Before this, an NPC at cruise that took
  // a concussion hit had the whole hit deleted here one tick later. Split this tick's velocity into
  // the part the body had before its continuous control thrust integrated and the part that thrust
  // added; only the thrust-added part is subject to the cap. Impulses mutate linvel before the
  // step, so they land in the "before" part by construction (same split _captureExpectedKinematics
  // relies on).
  // Column kernel over the row's published velocity: stages the clamped linvel into table.staged
  // and returns BODY_LINVEL when it clamps, else 0. The caller writes the staged row.
  clampSpeed(rec, row) {
    if (!Number.isFinite(rec.maxSpeed)) return 0;
    const table = this.owner._bodyTable;
    const vx = table.kinVx[row];
    const vz = table.kinVz[row];
    const speed = Math.hypot(vx, vz);
    if (speed <= rec.maxSpeed || speed <= 1e-12) return 0;
    const mass = effectiveMass(rec);
    const dt = this.owner.fixedDt;
    const cx = Number.isFinite(mass) && mass > 0 ? rec.controlForce.x / mass * dt : 0;
    const cz = Number.isFinite(mass) && mass > 0 ? rec.controlForce.z / mass * dt : 0;
    const bx = vx - cx;
    const bz = vz - cz;
    const base = Math.hypot(bx, bz);
    let nextVx;
    let nextVz;
    if (base >= rec.maxSpeed && base > 1e-12) {
      // Already past the cap on given momentum: thrust may steer or brake, but may not add speed
      // along the velocity it already has.
      const ux = bx / base;
      const uz = bz / base;
      const along = cx * ux + cz * uz;
      if (!(along > 0)) return 0;
      nextVx = vx - along * ux;
      nextVz = vz - along * uz;
    } else {
      // Thrust carried the body over its cap this tick: it may reach the cap, not exceed it.
      const scale = rec.maxSpeed / speed;
      nextVx = vx * scale;
      nextVz = vz * scale;
    }
    const o = row * POST_STRIDE;
    table.staged[o + PLANAR_VX] = nextVx;
    table.staged[o + PLANAR_VY] = rec.depthBox != null ? rec.entity.vel.y : 0;
    table.staged[o + PLANAR_VZ] = nextVz;
    table.kinVx[row] = nextVx;
    table.kinVz[row] = nextVz;
    return BODY_LINVEL;
  }
}
