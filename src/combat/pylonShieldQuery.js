// Linked Shield Pylons — the state-reading side of the one geometric fact (packet 06).
//
// Every attack path that must respect the panel (projectile sweep, beam ray, blast occlusion, chain
// hop selection) asks THIS module, never its own geometry:
//
//   interceptSegment(state, kind, sourceId, x0,z0, x1,z1, radius, opts)  -> first blocking crossing | null
//   blastOccluded(state, job, center, body, sourceId, damage)             -> boolean
//   chainBlocked(state, from, to, sourceId, exemptId)                     -> boolean
//
// They read the runtime mirror `state.shieldPylons` that src/systems/shieldPylons.js publishes
// (plain JSON-safe data, ids and numbers only; never serialized). They do NOT debit energy: an
// accepted interception is recorded in `mirror.inbox`, and the shieldPylons system drains it once
// per tick — that system is the ONE owner of a pylon pair's energy and of its contact receipt.
//
// A towable Shield Bell (src/systems/hazardTotems.js) publishes its bubble in a second mirror,
// `state.shieldBells`, as a surface of the same shape: a capsule whose axis is closed to zero,
// which the same sweep reads as a disc. So there is ONE shield rule — this file's relation test
// against the pylon policy table and this one geometric sweep — and no attack path knows which
// surface answered. A bell carries its own `inbox`; its owner drains that, on the same shared law
// (combat/shieldSurface.js).
//
// Every entry point has an allocation-free early-out when no surface is blocking, so an idle sim
// (and the 47-A golden) never pays for or sees this feature.
//
// Relation policy (documented once): hostility is the engine's own oracle (`isHostileForAI`,
// injected by the system at init so this file stays a leaf), evaluated LIVE at contact time against
// the panel owner — a relation that changes while a round is in flight changes its fate at the next
// crossing. If the attack's source entity is gone (a shooter died after firing), the source's
// original firing team is used when its stamped occupant generation no longer matches; with no team the
// attack FAILS CLOSED (blocked) — it cannot be proven friendly.

import { occupantGenerationOf } from '../core/entity.js';
import {
  sweepDiscVsPanel, sweepDiscVsMovingPanel, segmentMayTouchBounds,
} from './pylonShieldGeometry.js';
import {
  PYLON_CONTACT, PYLON_RELATION, blocksContact, resolveRelation, contactEnergy,
} from './pylonShieldPolicy.js';
import { SHIELD_PYLON_DEF, PYLON_STATES } from '../data/shieldPylons.js';

const MIRROR_KEY = 'shieldPylons';
const BELL_MIRROR_KEY = 'shieldBells';
const HELD_MIRROR_KEY = 'heldShields';
const INBOX_CAP = 256;
const NO_INBOX = Object.freeze({ inbox: null });

let hostilityOracle = null;
/** The system registers the engine's hostility oracle (state, a, b) => boolean at init. */
export function setPylonHostilityOracle(fn) { hostilityOracle = typeof fn === 'function' ? fn : null; }

/** The runtime mirror, or null when no pylon was ever deployed this run. Never creates it. */
export function pylonMirror(state) {
  const m = state && state[MIRROR_KEY];
  return m && m.schemaVersion === 1 ? m : null;
}

/** The towable Shield Bells' mirror, or null when none stands in this run. Never creates it. */
export function bellMirror(state) {
  const m = state && state[BELL_MIRROR_KEY];
  return m && m.schemaVersion === 1 ? m : null;
}

/** The held bodies' mirror (SIM-HELD-BODY-BLOCKS), or null when nothing is held. Never creates it. */
export function heldMirror(state) {
  const m = state && state[HELD_MIRROR_KEY];
  return m && m.schemaVersion === 1 ? m : null;
}

/** Cheap early-out for every attack path: is any shield surface (a panel or a bubble) able to block? */
export function hasBlockingPanels(state) {
  return isBlocking(pylonMirror(state)) || isBlocking(bellMirror(state)) || isBlocking(heldMirror(state));
}

function isBlocking(mirror) {
  return !!mirror && mirror.blocking > 0;
}

const BLOCKING_STATES = new Set([PYLON_STATES.ACTIVE, PYLON_STATES.STRAINED]);

function endpointAlive(state, ref) {
  if (!ref) return false;
  const e = state.entities && state.entities.get(ref.id);
  if (!e || e.alive === false) return false;
  return occupantGenerationOf(e) === ref.life;
}

/** Can this pair stop an attack right now (state, remaining energy net of pending debits, live endpoints)? */
export function pairBlocking(state, pair) {
  if (!pair || !BLOCKING_STATES.has(pair.state)) return false;
  if (!(pair.energy - (pair.pending || 0) > 0)) return false;
  return endpointAlive(state, pair.a) && endpointAlive(state, pair.b);
}

/** Is `id` one of the pair's own endpoint bodies? (Endpoints are never occluded by their own panel.) */
export function isPairEndpoint(pair, id) {
  return !!pair && ((pair.a && pair.a.id === id) || (pair.b && pair.b.id === id));
}

const NO_ATTUNE = () => false;

function attunedPredicate(state, pair) {
  if (pair.ownerId !== state.playerId) return NO_ATTUNE;
  const tetherTarget = state.player && state.player.tether && state.player.tether.active
    ? state.player.tether.targetId : null;
  return (subject) => {
    const d = subject && subject.data;
    if (d && (d.gyreCore === true || d.gyreLaunched === true)) return true;
    return tetherTarget != null && subject.id === tetherTarget;
  };
}

const PSEUDO = { id: null, team: null, type: 'ship', data: null };

/**
 * Resolve at contact time, with a life token for delayed attacks. `undefined` is an immediate
 * live-source query; explicit null means a delayed source whose original life cannot be proven.
 * Do not cache by numeric id: it can be recycled, and allegiance can change within one tick.
 */
/**
 * The attack's source subject, resolved independently of any pair: the live occupant (life-checked),
 * else the team-only PSEUDO when a fallback team was stamped, else null. A sweep resolves this ONCE
 * and reuses it for every candidate surface — the resolution reads only the entities map and stamps
 * no state (PSEUDO aside, fully rewritten here), so sharing it across pairs cannot change a verdict.
 */
function resolveSourceSubject(state, sourceId, fallbackTeam = null, sourceLife = undefined) {
  let subject = sourceId != null && state.entities ? state.entities.get(sourceId) : null;
  if (subject && (subject.alive === false || (sourceLife !== undefined
    && (sourceLife == null || occupantGenerationOf(subject) !== sourceLife)))) subject = null;
  if (!subject && sourceId != null && fallbackTeam != null) {
    // A recycled id cannot inherit OWNER or tether-attuned permission from its new occupant.
    PSEUDO.id = null; PSEUDO.team = fallbackTeam; PSEUDO.data = null;
    subject = PSEUDO;
  }
  return subject;
}

/** Relation of an already-resolved source subject to one pair's (live) owner, evaluated now. */
function relationForSubject(state, pair, owner, subject) {
  let relation = PYLON_RELATION.UNKNOWN;
  if (subject) {
    relation = resolveRelation(subject, {
      owner,
      isHostile: hostilityOracle ? (o, s) => hostilityOracle(state, o, s) : null,
      isAttuned: attunedPredicate(state, pair),
    });
    // A team-only reconstruction proves same-side passage, but cannot prove civilian neutrality
    // once its real actor has gone. Keep unresolved non-allied attacks fail-closed.
    if (subject === PSEUDO && relation === PYLON_RELATION.NEUTRAL) relation = PYLON_RELATION.UNKNOWN;
    if (!hostilityOracle && relation !== PYLON_RELATION.OWNER && relation !== PYLON_RELATION.ALLY) {
      relation = PYLON_RELATION.UNKNOWN;
    }
  }
  return relation;
}

export function relationOfSource(state, pair, sourceId, fallbackTeam = null, sourceLife = undefined) {
  const owner = state.entities && state.entities.get(pair.ownerId);
  if (!owner || owner.alive === false) return PYLON_RELATION.UNKNOWN;
  return relationForSubject(state, pair, owner, resolveSourceSubject(state, sourceId, fallbackTeam, sourceLife));
}

/** Relation of a physical BODY (a hull or loose debris) to the pair's owner. */
export function relationOfBody(state, pair, body) {
  const owner = state.entities && state.entities.get(pair.ownerId);
  if (!owner || owner.alive === false) return PYLON_RELATION.UNKNOWN;
  return resolveRelation(body, {
    owner,
    isHostile: hostilityOracle ? (o, s) => hostilityOracle(state, o, s) : null,
    isAttuned: attunedPredicate(state, pair),
  });
}

/**
 * Record an accepted interception for the owner's single debit. Bounded; never throws. A pylon pair
 * drains through its mirror's inbox; a bell carries its own (`pair.inbox`).
 */
export function recordPanelContact(state, pair, kind, amount, point, normal, extra = null) {
  if (!pair) return false;
  const inbox = pair.inbox || (pylonMirror(state) || NO_INBOX).inbox;
  if (!inbox) return false;
  if (inbox.length >= INBOX_CAP) inbox.shift();
  const rec = {
    pairId: pair.id,
    kind,
    amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
    x: point ? point.x : 0,
    z: point ? point.z : 0,
    nx: normal ? normal.nx : 0,
    nz: normal ? normal.nz : 0,
    tick: state.tick | 0,
  };
  if (extra) {
    if (extra.sourceId != null) rec.sourceId = extra.sourceId;
    if (extra.bodyId != null) rec.bodyId = extra.bodyId;
  }
  inbox.push(rec);
  pair.pending = (pair.pending || 0) + rec.amount;
  return true;
}

const HIT = {
  pair: null, pairId: null, kind: '', t: 0, x: 0, z: 0, cx: 0, cz: 0, nx: 0, nz: 1,
  side: 0, part: '', startInside: false,
};
const SWEEP = { t: 0, cx: 0, cz: 0, x: 0, z: 0, nx: 0, nz: 1, side: 0, startInside: false, part: '' };

function sweepPair(pair, x0, z0, x1, z1, radius) {
  return pair.moving
    ? sweepDiscVsMovingPanel(SWEEP, pair.prevPanel, pair.panel, x0, z0, x1, z1, radius)
    : sweepDiscVsPanel(SWEEP, pair.panel, x0, z0, x1, z1, radius);
}

/**
 * The first blocking panel crossing along (x0,z0)->(x1,z1) for an attack of `kind` whose source is
 * `sourceId`. Returns a SHARED scratch record (valid until the next call) or null:
 *   { pair, pairId, kind, t, x, z, cx, cz, nx, nz, side, part }
 * `t` is the fraction along the path; (x,z) is the contact on the panel surface; (nx,nz) points
 * back at the attacker's side. `opts`: { fallbackTeam, sourceLife, exemptId, ignoreStartInside }.
 */
export function interceptSegment(state, kind, sourceId, x0, z0, x1, z1, radius = 0, opts = null) {
  const m = pylonMirror(state);
  const b = bellMirror(state);
  const h = heldMirror(state);
  if (!isBlocking(m) && !isBlocking(b) && !isBlocking(h)) return null;
  // The source subject is pair-independent, so one lazy resolution serves every candidate surface
  // in both lists; each pair's owner and hostility are still read live per pair below.
  const subjectBox = { done: false, subject: null };
  let found = false;
  if (isBlocking(m)) found = sweepSurfaces(state, m.pairs, kind, sourceId, x0, z0, x1, z1, radius, opts, found, subjectBox);
  if (isBlocking(b)) found = sweepSurfaces(state, b.bells, kind, sourceId, x0, z0, x1, z1, radius, opts, found, subjectBox);
  if (isBlocking(h)) found = sweepSurfaces(state, h.bells, kind, sourceId, x0, z0, x1, z1, radius, opts, found, subjectBox);
  return found ? HIT : null;
}

/**
 * The first blocking crossing along the path among `surfaces` (pylon pairs, or Shield Bell bubbles —
 * the same record). Keeps whichever crossing is nearest the attacker across every list it is handed.
 */
function sweepSurfaces(state, surfaces, kind, sourceId, x0, z0, x1, z1, radius, opts, found, subjectBox) {
  for (let i = 0; i < surfaces.length; i++) {
    const pair = surfaces[i];
    if (!pairBlocking(state, pair)) continue;
    if (!segmentMayTouchBounds(pair.bounds, x0, z0, x1, z1, radius)) continue;
    if (opts && opts.exemptId != null && isPairEndpoint(pair, opts.exemptId)) continue;
    if (!subjectBox.done) {
      subjectBox.done = true;
      subjectBox.subject = resolveSourceSubject(state, sourceId, opts ? opts.fallbackTeam : null, opts?.sourceLife);
    }
    const owner = state.entities && state.entities.get(pair.ownerId);
    const relation = !owner || owner.alive === false
      ? PYLON_RELATION.UNKNOWN
      : relationForSubject(state, pair, owner, subjectBox.subject);
    if (!blocksContact(kind, relation)) continue;
    if (!sweepPair(pair, x0, z0, x1, z1, radius)) continue;
    if (SWEEP.startInside && opts && opts.ignoreStartInside) continue;
    if (found && !(SWEEP.t < HIT.t)) continue;
    found = true;
    HIT.pair = pair; HIT.pairId = pair.id; HIT.kind = kind;
    HIT.t = SWEEP.t; HIT.x = SWEEP.x; HIT.z = SWEEP.z; HIT.cx = SWEEP.cx; HIT.cz = SWEEP.cz;
    HIT.nx = SWEEP.nx; HIT.nz = SWEEP.nz; HIT.side = SWEEP.side; HIT.part = SWEEP.part;
    HIT.startInside = SWEEP.startInside;
  }
  return found;
}

/**
 * Shield points an interception of `kind` should cost, from the attack's own facts. `info`:
 * { damage, baseImpulse, mass, dv }. Beams pay exactly their per-tick damage (no floor); every
 * discrete contact pays at least the minimum so a chip shot is never free.
 */
export function interceptEnergy(kind, info) {
  const e = contactEnergy(kind, info, SHIELD_PYLON_DEF);
  return e;
}

/** A projectile-style interception: record the single debit and return the contact for the caller. */
export function acceptIntercept(state, hit, kind, info, sourceId = null) {
  if (!hit || !hit.pair) return null;
  recordPanelContact(state, hit.pair, kind, interceptEnergy(kind, info),
    { x: hit.x, z: hit.z }, { nx: hit.nx, nz: hit.nz }, { sourceId });
  return hit;
}

/**
 * Is `body` shielded from a blast centred at `center` whose source is `sourceId`? True when the
 * straight path centre->body crosses a panel that blocks that source. A centre INSIDE a footprint
 * (an explosion on the wall) is not occluded by that wall, and a pair's own endpoints are never
 * occluded by their own panel. The first occlusion by each pair per blast job records ONE debit
 * (`job.pylonDebited`), however many bodies the blast would have reached.
 */
export function blastOccluded(state, job, center, body, sourceId, damage = 0, baseImpulse = 0) {
  if (!hasBlockingPanels(state) || !center || !body || !body.pos) return false;
  const bx = body.pos.x; const bz = body.pos.z;
  const hit = interceptSegment(state, PYLON_CONTACT.BLAST, sourceId, center.x, center.z, bx, bz, 0,
    { exemptId: body.id, ignoreStartInside: true, fallbackTeam: job?.sourceTeam ?? null, sourceLife: job?.sourceLife ?? null });
  if (!hit) return false;
  const debited = job && (job.pylonDebited || (job.pylonDebited = new Set()));
  if (!debited || !debited.has(hit.pairId)) {
    if (debited) debited.add(hit.pairId);
    recordPanelContact(state, hit.pair, PYLON_CONTACT.BLAST,
      interceptEnergy(PYLON_CONTACT.BLAST, { damage, baseImpulse }),
      { x: hit.x, z: hit.z }, { nx: hit.nx, nz: hit.nz }, { sourceId });
  }
  return true;
}

/** Would a chain/arc hop from `from` to `to` cross a panel that blocks `sourceId`? (selection filter; no debit) */
export function chainBlocked(state, from, to, sourceId, exemptId = null, fallbackTeam = null, sourceLife = undefined) {
  if (!hasBlockingPanels(state) || !from || !to) return false;
  return interceptSegment(state, PYLON_CONTACT.CHAIN, sourceId, from.x, from.z, to.x, to.z, 0,
    { exemptId, ignoreStartInside: true, fallbackTeam, sourceLife }) !== null;
}

/** Total damage a projectile carries (its packet channels, else the legacy scalar), for the energy debit. */
export function projectileDamageOf(proj) {
  const d = proj && proj.data;
  if (!d) return 0;
  const packet = d.damagePacket || d.packet;
  if (packet && packet.channels && typeof packet.channels === 'object') {
    let sum = 0;
    for (const key of Object.keys(packet.channels)) {
      const v = Number(packet.channels[key]);
      if (Number.isFinite(v) && v > 0) sum += v;
    }
    if (sum > 0) return sum;
  }
  const scalar = Number(d.damage);
  return Number.isFinite(scalar) && scalar > 0 ? scalar : 0;
}

export { PYLON_CONTACT, PYLON_RELATION };
