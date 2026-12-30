// The Line's behaviour heads (§7.1): what the fitted mod_line_head_* does to the body on the Line.
// HEADS below is the one table of them. Four heads are run by the system whose machinery they
// borrow: the Coupler by tetherGameplay's hand-off, the Multi-latch by the twin bridle, the Index
// by faction_archive. The Choir answers the Bell's ring and the Frontier adds a lasting weld.
//
// Only the pilot fits a head: ships.js stamps it on holder.data.lineHeadId. Pushes go through the
// physics command queue, because the solver overwrites anything written to entity.vel.

import { clampNumber, finite } from '../core/math.js';
import { WRECK_COLLIDER_PROPORTIONS } from '../data/wreckClasses.js';
import { VAEL_OVERRIDE_HEAD } from '../data/factions/vael.js';
import { closingSpeedFromImpact, PHYSICAL_BREAKUP_LAW } from './hullFracture.js';
import { isHostileToPlayer } from './scannerReadModel.js';
import { isHostileForAI } from '../ai/engagementAuthority.js';
import { ownMassOf } from '../combat/haulState.js';
import { occupantGenerationOf } from '../core/entity.js';
import {
  entityIndexFresh, entityListPosition, queryLane, queryTagged, registerEntityTag, syncEntityTags,
} from '../core/entityQuery.js';
import { queuePhysicsImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import { gatherStepRadius, orderStepBodies, queryStepCandidates, STEP_MASK } from '../core/spatialQuery.js';

// BREAKER: a glance is not a slam, so the whip receipt's own bands gate the split.
const SLAM_RATINGS = new Set(['solid', 'crushing']);
// Bodies the split may consume. Ships follow hullFracture's own law; projectiles,
// shards, machines and vfx are never ammunition-grade rock.
const UNSPLITTABLE_TYPES = new Set(['ship', 'projectile', 'shard', 'machine', 'vfx', 'station']);
const CHUNK_TTL_S = PHYSICAL_BREAKUP_LAW.tearOffLifetimeS;
const CHUNK_FLING_MIN = 10;
const CHUNK_FLING_MAX = 46;

// BARB: a hooked ship is hauled in along the Line until it trails at BARB_TOW_WU.
const BARB_MAX_MASS_RATIO = 1.5;  // of the pilot's own hull: heavier ships shrug the hook off
const BARB_HOOK_TUG = 30;         // wu/s, once, when the hook bites
const BARB_TOW_WU = 120;
const BARB_CLOSE_PER_S = 1.4;     // closing speed wanted for each WU beyond the tow length
const BARB_CLOSE_MAX = 90;
const BARB_HAUL_GAIN = 0.09;      // share of the speed error made up each step
const BARB_HAUL_ACCEL = 240;
const BARB_PANIC_RADIUS_WU = 260;
const BARB_PANIC_KICK = 34;       // wu/s, once, at the hooked ship and fading to the radius

const STAPLE_DEFAULT_S = 2.0;     // EVIDENCE CLAMP: how long the pair must stay touching
const SEAL_STAMP_S = 60;

// SYMPATHY: the pair's speed difference drains as one equal and opposite push. It is slow and
// capped so a rock on the Line can still be swung and the pilot can still fly.
const SYMPATHY_PER_S = 1.5;
const SYMPATHY_ACCEL = 40;

const BELL_ARMED_S = 4;           // the same window a throw keeps its thrower
const BELL_SLAM_SPEED = 18;
const BELL_RADIUS_WU = 160;
const BELL_SHIELD_STRIP = 30;

const WELD_TTL_S = 12;
const WELD_MAX_TIES = 3;
const WELD_SKIN_WU = 2;
const WELD_STIFFNESS = 14;
const WELD_ACCEL = 30;

const MAGNET_RADIUS_WU = 190;
const MAGNET_MAX_PULLS = 6;
const MAGNET_PERIOD_S = 0.25;
const MAGNET_ACCEL = 24;

const SPORE_ROT_S = 5;
const SPORE_DRAG_PER_S = 0.35;

// ── Query tags ──────────────────────────────────────────────────────────────
// Each marker is a tag lane: the predicate is "marker present" only, and every live read stays
// at the read site, so a stale tag member can never change an answer. The markers are saved with
// their bodies, so a load that finds the Line gone still clears them.
export const LINE_HEAD_TAG = registerEntityTag('lineHead',
  (e) => !!(e.data && e.data.lineHeadId !== undefined));
export const HUSH_HELD_BY_TAG = registerEntityTag('hushHeldBy',
  (e) => !!(e.data && e.data.hushHeldBy != null));
export const STAPLED_TO_TAG = registerEntityTag('stapledTo',
  (e) => !!(e.data && e.data.stapledTo != null));
export const SEAL_HUNT_TAG = registerEntityTag('sealHunt',
  (e) => !!(e.data && e.data.sealHunt != null));

// The raw tag Set (dead-but-unswept members included) when the index describes the list, else
// null. Only the gate and the order-free release sweeps read it: those walks never skipped
// corpses, and a tagged member always still sits in entityList (index removal is list removal).
function rawTagMembers(state, tag) {
  if (!entityIndexFresh(state)) return null;
  const set = state.entityIndex.byTag.get(tag);
  return set instanceof Set ? set : null;
}

// Every list entity (corpses included) carrying `field`, for order-free sweeps. The copy keeps
// the visit set fixed while the sweep deletes markers (and so tag members).
function markedBodies(state, tag, field, out) {
  out.length = 0;
  const raw = rawTagMembers(state, tag);
  if (raw) {
    for (const e of raw) if (e && e.data && e.data[field] != null) out.push(e);
    return out;
  }
  const list = state.entityList;
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (e && e.data && e.data[field] != null) out.push(e);
  }
  return out;
}

const bodyScratch = [];
const sweepScratch = [];

function dist(a, b) {
  if (!a || !b || !a.pos || !b.pos) return Infinity;
  return Math.hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z);
}

function massOf(entity) {
  return Math.max(0, finite(entity.mass, finite(entity.physicsBody?.mass)));
}

function headPayload(holder) {
  return holder.data.derived?.lineHead || {};
}

function isCraft(entity) {
  return entity.type === 'ship' || entity.type === 'drone';
}

function isRockish(entity) {
  return /asteroid|rock|debris|chunk/.test(String(entity.type || ''));
}

/** Push a body by a change of velocity. */
function kick(entity, x, z, source) {
  const mass = massOf(entity);
  queuePhysicsImpulse(entity, { x: x * mass, y: 0, z: z * mass }, { source });
}

function chunkPhysicsBody(mass, radius) {
  return {
    schemaVersion: 1,
    shape: 'capsule',
    radius,
    mass,
    inertiaY: 0.5 * mass * radius * radius,
    dynamic: true,
    ccd: false,
    material: 'debris',
    revision: 0,
  };
}

function splittableHeldBody(entity) {
  if (!entity || entity.alive === false || !entity.pos) return false;
  if (UNSPLITTABLE_TYPES.has(entity.type)) return false;
  const data = entity.data;
  if (data && (data.breakerConsumed === true || data.collisionTearOff === true
    || data.breakerChunk === true)) return false;
  return true;
}

// ── Breaker: a slammed rock splits into throwable chunks ────────────────────
// Chunks follow the shared debris law (hullFracture's tear-off spec), not a second kind of corpse.
function splitRock(sys, holder, payload) {
  const state = sys.state;
  if (typeof sys.helpers?.spawnEntity !== 'function' || !SLAM_RATINGS.has(payload.rating)) return;
  const mass = state.entities.get(payload.targetId);
  if (!splittableHeldBody(mass)) return;

  const head = headPayload(holder);
  const chunkCount = Math.max(2, Math.min(6, Math.trunc(finite(head.chunkCount, 3))));
  const rng = typeof state.rng === 'function' ? state.rng : null;
  if (!rng) return;

  // Its own weight: a rock that carries a haul weighs in as all that hangs on it.
  const victimMass = Math.max(0.1, finite(ownMassOf(state, mass), 1));
  const victimRadius = Math.max(1, finite(mass.radius, 7));
  const n = payload.normal && Number.isFinite(payload.normal.x)
    ? { x: payload.normal.x, z: payload.normal.z }
    : { x: 0, z: -1 };
  const tx = -n.z, tz = n.x;
  const fling = Math.min(CHUNK_FLING_MAX,
    Math.max(CHUNK_FLING_MIN, CHUNK_FLING_MIN + finite(payload.relSpeed, 0) * 0.18));
  const sectorId = (state.world && state.world.currentSectorId) || null;
  const tick = Number.isFinite(payload.tick) ? Math.max(0, Math.trunc(payload.tick)) : null;

  const spawned = [];
  for (let i = 0; i < chunkCount; i++) {
    const ang = (i / chunkCount) * Math.PI * 2 + (rng() - 0.5) * 0.9;
    const side = i % 2 === 0 ? 1 : -1;
    const dir = {
      x: n.x * side * Math.abs(Math.cos(ang)) + tx * Math.sin(ang),
      z: n.z * side * Math.abs(Math.cos(ang)) + tz * Math.sin(ang),
    };
    const dLen = Math.hypot(dir.x, dir.z) || 1;
    dir.x /= dLen; dir.z /= dLen;
    const chunkMass = Math.max(0.4, victimMass / chunkCount * (0.6 + rng() * 0.8));
    const chunkRadius = Math.min(victimRadius * 0.7,
      Math.max(1.6, victimRadius * Math.cbrt(chunkMass / victimMass)));
    const entity = sys.helpers.spawnEntity({
      type: 'wreck',
      pos: { x: mass.pos.x + dir.x * (victimRadius + chunkRadius + 0.25),
             z: mass.pos.z + dir.z * (victimRadius + chunkRadius + 0.25) },
      vel: { x: (mass.vel ? finite(mass.vel.x) : 0) + dir.x * fling * (0.75 + rng() * 0.5),
             z: (mass.vel ? finite(mass.vel.z) : 0) + dir.z * fling * (0.75 + rng() * 0.5) },
      angVel: finite(mass.angVel) + (rng() - 0.5) * 2,
      radius: chunkRadius,
      mass: chunkMass,
      hull: 1,
      hullMax: 1,
      ttl: CHUNK_TTL_S,
      collides: true,
      physicsBody: chunkPhysicsBody(chunkMass, chunkRadius),
      data: {
        parentType: mass.type,
        kind: 'wreck',
        label: 'Breaker Chunk',
        scanLabel: 'Breaker Chunk',
        name: 'Breaker Chunk',
        breakerChunk: true,
        physicalBreakup: true,
        collisionTearOff: true,
        breakerChunkOf: mass.id,
        homeSectorId: sectorId,
        persistenceOwner: 'lineHeads',
        proportions: WRECK_COLLIDER_PROPORTIONS,
        wreckClass: 'battlefield',
        loot: [],
        salvagePool: { cmdty_scrap_metal: 1 },
        salvageTimeLeft: 6,
      },
    });
    if (entity) spawned.push(entity);
  }
  if (!spawned.length) return;

  // The slammed body is spent — the chunks carry its mass forward. One split
  // per body, and the dead target lets the tether cut itself on its own law.
  const md = mass.data || (mass.data = {});
  md.breakerConsumed = true;
  mass.alive = false;

  sys.bus.emit('lineHead:breakerSplit', {
    tick,
    holderId: holder.id,
    victimId: payload.victimId,
    parentId: mass.id,
    pieceIds: spawned.map((piece) => piece.id),
    pieceCount: spawned.length,
    pos: { x: mass.pos.x, z: mass.pos.z },
    rating: payload.rating,
  });
  sys._cue('sfx_hull_scrape', mass.pos, 0.55);
}

// ── Barb: hooks a light ship and drags it ───────────────────────────────────
function barbHolds(state, holder, target) {
  return isCraft(target) && ownMassOf(state, target) <= ownMassOf(state, holder) * BARB_MAX_MASS_RATIO;
}

function hookShip(sys, holder, payload) {
  const state = sys.state;
  const target = state.entities.get(payload.targetId);
  if (!target || target.alive === false || !barbHolds(state, holder, target)) return;
  const d = dist(holder, target) || 1;
  kick(target, (holder.pos.x - target.pos.x) / d * BARB_HOOK_TUG,
    (holder.pos.z - target.pos.z) / d * BARB_HOOK_TUG, 'lineHead:barb');
  sys._cue('sfx_hull_scrape', target.pos, 0.6);
  // Storied and up: the hooked enemy's wing scatters away from it.
  if (headPayload(holder).panicWingmen !== true || !isHostileToPlayer(target, holder.team, state)) return;
  for (const wing of queryLane(state, 'shipLike', bodyScratch)) {
    if (wing.alive === false || wing === target || !isCraft(wing)) continue;
    if (wing.team !== target.team && !(wing.factionId && wing.factionId === target.factionId)) continue;
    if (!isHostileToPlayer(wing, holder.team, state)) continue;
    const away = dist(wing, target);
    if (away > BARB_PANIC_RADIUS_WU || away < 1e-6) continue;
    const speed = BARB_PANIC_KICK * (1 - away / BARB_PANIC_RADIUS_WU) / away;
    kick(wing, (wing.pos.x - target.pos.x) * speed, (wing.pos.z - target.pos.z) * speed, 'lineHead:barbPanic');
  }
  bodyScratch.length = 0;
}

// Works along the Line only, and only beyond the tow length: a hooked ship still swings, and
// reeling it in closer is still the pilot's. It eases off as the ship comes in, because a rope
// cannot stop what it has already pulled and the prey would fly into the pilot.
function dragShip(sys, holder, held, dt) {
  if (!barbHolds(sys.state, holder, held)) return;
  const d = dist(holder, held);
  const over = d - Math.max(BARB_TOW_WU, finite(holder.radius) + finite(held.radius) + 8);
  if (!(over > 0)) return;
  const x = (holder.pos.x - held.pos.x) / d, z = (holder.pos.z - held.pos.z) / d;
  const closing = (held.vel.x - holder.vel.x) * x + (held.vel.z - holder.vel.z) * z;
  const missing = Math.min(BARB_CLOSE_MAX, over * BARB_CLOSE_PER_S) - closing;
  const dv = clampNumber(missing * BARB_HAUL_GAIN, -BARB_HAUL_ACCEL * dt, BARB_HAUL_ACCEL * dt);
  kick(held, x * dv, z * dv, 'lineHead:barb');
}

// ── Seal: a Directorate fine on an enemy you latch or slam ──────────────────
// The mark is the lawful ships' own security target, held for a minute and then handed back.
function sealLatched(sys, holder, payload) { sealShip(sys, holder, payload.targetId); }
function sealSlammed(sys, holder, payload) { sealShip(sys, holder, payload.victimId); }

function sealShip(sys, holder, victimId) {
  const state = sys.state;
  const victim = state.entities.get(victimId);
  if (!victim || victim.alive === false || !isCraft(victim) || !isHostileForAI(state, holder, victim)) return;
  const until = finite(state.simTime) + SEAL_STAMP_S;
  const gen = occupantGenerationOf(victim) ?? null;
  const known = (victim.data ||= {}).sealUntil > state.simTime;
  victim.data.sealUntil = until;
  for (const ship of queryLane(state, 'shipLike', bodyScratch)) {
    const ai = ship.data?.ai;
    if (ship.alive === false || ship === victim || ai?.lawful !== true) continue;
    const hunt = ship.data.sealHunt;
    const same = hunt?.id === victim.id && hunt.gen === gen && ai.securityTargetId === victim.id;
    if (ai.securityTargetId != null && !same) continue;
    ai.securityTargetId = victim.id;
    ship.data.sealHunt = { id: victim.id, gen, until };
    syncEntityTags(state, ship);
  }
  bodyScratch.length = 0;
  if (known) return;
  sys.bus.emit('comms:log', {
    text: 'DIRECTORATE SEAL POSTED — lawful hulls will answer the mark.',
    speaker: 'Seal head',
  });
}

function endSealHunts(state) {
  for (const ship of markedBodies(state, SEAL_HUNT_TAG, 'sealHunt', sweepScratch)) {
    const hunt = ship.data.sealHunt;
    const ai = ship.data.ai;
    const victim = state.entities.get(hunt.id);
    const mine = ai?.securityTargetId === hunt.id;
    if (mine && hunt.until > state.simTime && victim && victim.alive !== false
      && (occupantGenerationOf(victim) ?? null) === hunt.gen) continue;
    // A witnessed crime has its own claim on the patrol. Leave that one standing.
    if (mine && ai.witnessIncidentId == null) {
      if (ai.targetId === hunt.id) ai.targetId = null;
      ai.securityTargetId = null;
    }
    delete ship.data.sealHunt;
    syncEntityTags(state, ship);
  }
  sweepScratch.length = 0;
}

// ── Bell: the first thing a thrown body slams into, it rings ────────────────
function armBell(sys, holder, target) {
  target.data.bellArmedUntil = finite(sys.state.simTime) + BELL_ARMED_S;
}

function ringBell(sys, holder, payload) {
  const speed = closingSpeedFromImpact(payload);
  if (!(speed >= BELL_SLAM_SPEED)) return;
  const { state } = sys;
  const a = state.entities.get(payload.aId), b = state.entities.get(payload.bId);
  const armed = (body) => body?.data?.bellArmedUntil >= state.simTime;
  const thrown = armed(a) ? a : armed(b) ? b : null;
  const hit = thrown === a ? b : a;
  if (!thrown || !hit) return;
  delete thrown.data.bellArmedUntil;
  const pos = { x: thrown.pos.x, z: thrown.pos.z };
  const kernel = sys.registry?.get?.('combat')?.kernel;
  if (kernel) {
    // The list is settled before the first hit: a kill can spawn or remove bodies.
    const struck = orderStepBodies(state, gatherStepRadius(state, pos, BELL_RADIUS_WU, []))
      .filter(e => e !== thrown && e.alive !== false && e.shield > 0 && isHostileToPlayer(e, holder.team, state));
    const perShield = finite(kernel.catalog?.damageModel?.shieldMultipliers?.ion, 1) || 1;
    for (const e of struck) kernel.routeDamage({
      attackerId: holder.id, targetId: e.id,
      packet: { channels: { ion: Math.min(BELL_SHIELD_STRIP, e.shield) / perShield }, flags: { shieldOnly: true } },
      origin: { kind: 'line_head', id: 'head_bell' },
    });
  }
  sys.bus.emit('lineHead:bellRing', {
    holderId: holder.id, bodyId: thrown.id, hitId: hit.id, pos, radius: BELL_RADIUS_WU, tick: state.tick,
  });
  sys._cue('sfx_core_bell', pos, 0.6);
}

// ── Hush: customs scales do not register the mass you are holding ───────────
function hideMass(sys, holder, held) {
  const data = held.data || (held.data = {});
  if (data.signatureHidden === true) return;
  data.signatureHidden = true;
  data.hushHeldBy = holder.id;
  syncEntityTags(sys.state, held);
}

// Lift the veil the step the Line lets go: only the one this head set.
function liftVeils(state, holder, held) {
  for (const e of markedBodies(state, HUSH_HELD_BY_TAG, 'hushHeldBy', sweepScratch)) {
    if (e === held && holder.data.lineHeadId === 'head_hush') continue;
    delete e.data.signatureHidden;
    delete e.data.hushHeldBy;
    syncEntityTags(state, e);
  }
  sweepScratch.length = 0;
}

// ── Evidence Clamp: the held body staples to whatever it touches ────────────
function staplePair(sys, holder, held, dt) {
  const state = sys.state;
  const hd = held.data || (held.data = {});
  if (hd.stapledTo != null) return;
  // The joint is the FIRST touching body in entityList order: kept as the list walk (it
  // only runs while a clamp holds a body with no staple yet). A body whose centre is
  // beyond the touch reach on either axis cannot be touching, so it skips the hypot;
  // the slack keeps borderline bodies on the exact dist() test below, so the first
  // touching body (and every degenerate-reach verdict) is unchanged.
  let joint = null;
  const heldRadius = held.radius;
  for (const b of state.entityList) {
    if (!b || b.alive === false || b.id === held.id || b.id === holder.id) continue;
    if (b.type === 'shard' || b.type === 'vfx' || b.type === 'machine' || b.type === 'projectile') continue;
    const reach = heldRadius + b.radius + 0.5;
    if (reach >= 0 && b.pos && held.pos) {
      const dx = b.pos.x - held.pos.x;
      const dz = b.pos.z - held.pos.z;
      if (Number.isFinite(dx) && Number.isFinite(dz)) {
        const slack = reach * 1e-9 + 1e-9;
        if (dx > reach + slack || dx < -reach - slack) continue;
        if (dz > reach + slack || dz < -reach - slack) continue;
      }
    }
    if (dist(held, b) > reach) continue;
    joint = b; break;
  }
  if (!joint) { hd.stapleT = 0; hd.stapleJointId = undefined; return; }
  if (hd.stapleJointId != null && hd.stapleJointId !== joint.id) {
    hd.stapleT = 0;
  }
  hd.stapleJointId = joint.id;
  const stapleTimeS = finite(headPayload(holder).stapleTimeS, STAPLE_DEFAULT_S);
  hd.stapleT = (Number(hd.stapleT) || 0) + dt;
  if (hd.stapleT >= stapleTimeS) {
    // Pair bond: the lighter body rides the heavier — the staple survives
    // the Line. Only the rider takes stapledTo; the anchor gets a mirror
    // stamp or both bodies would ride each other and collapse the bond.
    const anchor = finite(joint.mass, 0) >= finite(held.mass, 0) ? joint : held;
    const rider = anchor === joint ? held : joint;
    const rd = rider.data || (rider.data = {});
    rd.stapledTo = anchor.id;
    rd.stapledGen = anchor.occupantGeneration ?? null;
    rd.stapleOffset = { dx: rider.pos.x - anchor.pos.x, dz: rider.pos.z - anchor.pos.z };
    syncEntityTags(state, rider);
    const ad = anchor.data || (anchor.data = {});
    ad.stapledAnchor = rider.id;
    ad.stapledAnchorGen = rider.occupantGeneration ?? null;
    hd.stapleT = 0; hd.stapleJointId = undefined;
    sys._cue('sfx_hitch_latch', joint.pos, 0.6);
  }
}

function rideStaples(state) {
  // Stapled riders keep their recorded offset — the bond outlives the Line. entityList order
  // (live riders only, as before): a rider can anchor another rider, so a chain settles in
  // the order the list walk moved it.
  const riders = queryTagged(state, STAPLED_TO_TAG, bodyScratch);
  for (let r = 0; r < riders.length; r++) {
    const e = riders[r];
    if (!e || e.alive === false || !e.data || e.data.stapledTo == null) continue;
    const anchor = state.entities.get(e.data.stapledTo);
    const sameBond = anchor && anchor.alive !== false
      && (e.data.stapledGen == null || anchor.occupantGeneration === e.data.stapledGen)
      && anchor.data && anchor.data.stapledAnchor === e.id;
    if (!sameBond) {
      delete e.data.stapledTo; delete e.data.stapledGen; delete e.data.stapleOffset;
      syncEntityTags(state, e);
      continue;
    }
    const off = e.data.stapleOffset || { dx: 0, dz: 0 };
    e.pos.x = anchor.pos.x + finite(off.dx);
    e.pos.z = anchor.pos.z + finite(off.dz);
    e.vel.x = anchor.vel.x; e.vel.z = anchor.vel.z;
  }
  bodyScratch.length = 0;
}

// ── Sympathy: shove one and the other feels the kick ────────────────────────
function shareMomentum(sys, holder, held, dt) {
  if (isAnchoredPhysicalBody(held) || !resolvePhysicsBodySpec(held)?.dynamic) return;
  const mine = massOf(holder), theirs = massOf(held);
  if (!(mine > 0) || !(theirs > 0)) return;
  const x = held.vel.x - holder.vel.x, z = held.vel.z - holder.vel.z;
  const speed = Math.hypot(x, z);
  if (!(speed > 1e-6)) return;
  const wanted = speed * Math.min(1, SYMPATHY_PER_S * dt) * mine * theirs / (mine + theirs);
  const push = Math.min(wanted, SYMPATHY_ACCEL * dt * Math.min(mine, theirs)) / speed;
  queuePhysicsImpulse(holder, { x: x * push, y: 0, z: z * push }, { source: 'lineHead:sympathy' });
  queuePhysicsImpulse(held, { x: -x * push, y: 0, z: -z * push }, { source: 'lineHead:sympathy' });
}

// ── Weld: the held body sticks where it touches ─────────────────────────────
function weldTies(state) {
  const combat = state.combat || (state.combat = {});
  return combat.lineHeadTies || (combat.lineHeadTies = []);
}

function weldOnTouch(sys, holder, held) {
  const state = sys.state;
  const ties = weldTies(state);
  if (ties.length >= WELD_MAX_TIES) return;
  // The gather is a box superset, so the exact summed-radii disc still decides, and the winner is
  // the first touching body in entityList order.
  const contacts = queryStepCandidates(state, held.pos, finite(held.radius) + WELD_SKIN_WU, [],
    STEP_MASK.ENTITIES | STEP_MASK.FOOTPRINT);
  let joint = null;
  let first = Infinity;
  for (const other of contacts) {
    if (other.id === held.id || other.id === holder.id) continue;
    if (!(dist(other, held) <= finite(held.radius) + finite(other.radius) + WELD_SKIN_WU)) continue;
    const at = entityListPosition(state.entityList, other);
    if (at >= 0 && at < first) { first = at; joint = other; }
  }
  if (!joint || ties.some((t) => (t.aId === held.id && t.bId === joint.id)
    || (t.aId === joint.id && t.bId === held.id))) return;
  ties.push({
    aId: held.id, bId: joint.id,
    restLength: Math.max(8, finite(held.radius) + finite(joint.radius) + 4),
    expiresAt: state.simTime + WELD_TTL_S,
  });
  sys._cue('sfx_hitch_latch', held.pos, 0.6);
}

// A weld outlives the Line and the head. A stretched one pulls both bodies in, equal and opposite.
function pullWelds(state, dt) {
  const ties = state.combat?.lineHeadTies;
  if (!ties?.length) return;
  for (let i = ties.length - 1; i >= 0; i--) {
    const a = state.entities.get(ties[i].aId), b = state.entities.get(ties[i].bId);
    if (ties[i].expiresAt <= state.simTime || !a || !b || a.alive === false || b.alive === false) ties.splice(i, 1);
  }
  for (const tie of ties) {
    const a = state.entities.get(tie.aId), b = state.entities.get(tie.bId);
    const d = dist(a, b);
    const stretch = d - tie.restLength;
    if (!(stretch > 0)) continue;
    const push = Math.min(stretch * WELD_STIFFNESS * dt, Math.min(massOf(a) || 1, massOf(b) || 1) * WELD_ACCEL * dt) / d;
    const x = (b.pos.x - a.pos.x) * push, z = (b.pos.z - a.pos.z) * push;
    queuePhysicsImpulse(a, { x, y: 0, z }, { source: 'lineHead:weld' });
    queuePhysicsImpulse(b, { x: -x, y: 0, z: -z }, { source: 'lineHead:weld' });
  }
}

// ── Override: your helm fires the held ship's thrusters ─────────────────────
// Both modes sell this head, so it lives here and not in the Vael desk, which never runs in Swarm.
function fireThrusters(sys, holder, held, dt) {
  const aim = Number(sys.state.input?.aimAngle) || 0;
  const push = VAEL_OVERRIDE_HEAD.thrustAccel * dt;
  kick(held, Math.cos(aim) * push, Math.sin(aim) * push, 'lineHead:override');
}

// ── Magnet: nearby junk drifts onto the held body ───────────────────────────
function pullJunk(sys, holder, held, dt) {
  const state = sys.state;
  const combat = state.combat || (state.combat = {});
  const magnet = combat.lineHeadMagnet || (combat.lineHeadMagnet = { lastAccreteAt: -1 });
  if (state.simTime - magnet.lastAccreteAt < MAGNET_PERIOD_S) return;
  magnet.lastAccreteAt = state.simTime;
  // The grid's disc is centre distance, the same reach the pull uses.
  const junk = queryStepCandidates(state, held.pos, MAGNET_RADIUS_WU, [], STEP_MASK.ENTITIES)
    .filter((e) => e.id !== held.id && e.id !== holder.id && isRockish(e))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .slice(0, MAGNET_MAX_PULLS);
  for (const e of junk) {
    const pull = MAGNET_ACCEL * dt / (dist(held, e) || 1);
    kick(e, (held.pos.x - e.pos.x) * pull, (held.pos.z - e.pos.z) * pull, 'lineHead:magnet');
  }
}

// ── Spore: the rot-skin bleeds off the held body's drift ────────────────────
function growRot(sys, holder, held, dt) {
  const data = held.data || (held.data = {});
  data.sporeRotUntil = finite(sys.state.simTime) + SPORE_ROT_S;
  if (held.vel) kick(held, -held.vel.x * SPORE_DRAG_PER_S * dt, -held.vel.z * SPORE_DRAG_PER_S * dt, 'lineHead:spore');
}

// latch: the Line took a body. release: the pilot let one go on purpose. whip: the body on the Line
// (or just off it) slammed something. impact: any solved contact. tick: every step with a held body.
const HEADS = Object.freeze({
  head_breaker: { whip: splitRock },
  head_barb: { latch: hookShip, tick: dragShip },
  head_weld: { tick: weldOnTouch },
  head_hush: { tick: hideMass },
  [VAEL_OVERRIDE_HEAD.id]: { tick: fireThrusters },
  head_bell: { release: armBell, impact: ringBell },
  head_spore: { tick: growRot },
  head_evidence_clamp: { tick: staplePair },
  head_magnet: { tick: pullJunk },
  head_seal: { latch: sealLatched, whip: sealSlammed },
  head_sympathy: { tick: shareMomentum },
});

export const lineHeads = {
  name: 'lineHeads',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._unsubs = [
      this.bus.on('tether:latched', (p) => this._onLatched(p)),
      this.bus.on('tether:releaseRated', (p) => this._onReleased(p)),
      this.bus.on('tether:whipImpact', (p) => this._run('whip', p)),
      this.bus.on('physics:impact', (p) => this._run('impact', p)),
    ];
  },

  destroy() {
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = null;
  },

  /** The pilot's live ship, whatever head it carries. */
  _holder() {
    const holder = this.state.entities?.get(this.state.playerId);
    return holder && holder.alive !== false && holder.data ? holder : null;
  },

  _run(moment, arg) {
    const holder = this._holder();
    const act = holder && HEADS[holder.data.lineHeadId]?.[moment];
    if (act && arg) act(this, holder, arg);
  },

  _onLatched(payload) {
    if (!payload || (payload.sourceId != null && payload.sourceId !== this.state.playerId)) return;
    const target = this.state.entities.get(payload.targetId);
    if (target?.data) delete target.data.bellArmedUntil;
    this._run('latch', payload);
  },

  _onReleased(payload) {
    if (!payload?.deliberate || (payload.sourceId != null && payload.sourceId !== this.state.playerId)) return;
    const target = this.state.entities.get(payload.targetId);
    if (!target || target.alive === false || (payload.targetGeneration != null
      && occupantGenerationOf(target) !== payload.targetGeneration)) return;
    delete (target.data ||= {}).bellArmedUntil;
    this._run('release', target);
  },

  _cue(id, pos, gain) {
    this.bus.emit('audio:cue', { id, position: { x: pos.x, z: pos.z }, gain });
  },

  update(dt, state) {
    if (!state || state.mode !== 'flight' || !state.entities || !state.entityList) return;
    pullWelds(state, dt);
    const holder = state.entities.get(state.playerId);
    const line = state.player?.tether;
    const tick = holder && holder.alive !== false && line?.active === true
      && HEADS[holder.data?.lineHeadId]?.tick;
    const body = tick ? state.entities.get(line.targetId) : null;
    const held = body && body.alive !== false && body.pos ? body : null;
    if (held) tick(this, holder, held, dt);
    // These outlive the Line, so they run with or without a head.
    liftVeils(state, holder, held);
    rideStaples(state);
    endSealHunts(state);
  },
};
