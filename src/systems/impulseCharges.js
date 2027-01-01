import { deliverPhysicalImpulseDetailed, schedulePhysicalBlast } from '../combat/physicalEffects.js';
import { PLOUGH_MIN_SPEED } from '../combat/ploughFlight.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { stampThrownCarry } from './collisionConsequences.js';
import { foundryLift, liftContact } from './foundryGateCover.js';
// Impulse charges system (GDD §4.4 "blast plates", BUILD_PLAN WS-D2 / GROK-1).
//
// Sticky radial impulse bombs: lob from the player nose, adhere to hulls/asteroids, detonate on R.
// armTimeS is the throw cooldown — charges arm instantly on stick. Friendly-fire on.
//
// Input contract (read-only): state.input.actions.chargeThrow / chargeDetonate (edge bools).
// Cargo: one cmdty_impulse_charge consumed per throw via removeCargo (src/systems/cargo.js).
// Impulse: routed through the physics authority's applyImpulse (helpers.combatPhysics, same port
// as combat/actions.js + combat/damage.js) — never a direct entity.vel write (ARCHITECTURE §3:
// under rapier-dynamic the backend owns body state; direct mutation desyncs the rigid body).
// Damage via combat routeDamage / scalarHitToDamagePacket.
// PQ-137.09 "Chains go off" (the second half of this file).
// A hull carrying an armed plate detonates when it SLAMS — the same slam the collision
// consequence kernel already calls a helm-taker (COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV) — and
// every detonation primes whatever it knocks past the stun threshold, judged by the one hitstun
// law (resolveHitstunLaw), for CHAIN_REACTION.primeWindowS. A primed hull with no plate left
// cooks off at a reduced yield when IT slams. Wells prime on grind through `well:grind`.
// This system is the SINGLE WRITER of primed state; fields.js only reports the grind.
import { CHAIN_REACTION, IMPULSE_CHARGES, MASSLINE_COMBOS } from '../data/impulseCharges.js';
import { LIGHT_COOKOFF, lightCookoffEligible, lightCookoffHits, resolveLightCookoffChain } from '../combat/lightCookoff.js';
import { addCargo, removeCargo } from './cargo.js';
import { redirectLiveBomb, bombBatch, finishBombBatch } from './bombs.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  ASSIST_CHAIN_MAX_HOPS,
  COLLISION_CONSEQUENCE_LIMITS,
  isPlayerOwnedActor,
  propagateAssistChain,
  publishHitstunImpulse,
  readPlayerAssistChain,
  recordImpulseProvenance,
  resolveHitstunLaw,
  signedHitSide,
  stampAssistChain,
} from '../combat/impulseKernel.js';
import { resolveGovernedCombatSpeed } from '../core/flight/propulsionCatalog.js';
import { occupantGenerationOf } from '../core/entity.js';
import { hasStepSpatialQuery, queryNearbyEntities, queryStepCandidates, queryStepCraft, STEP_MASK } from '../core/spatialQuery.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { lightGrabOf } from '../core/battle/lightGrab.js';
import {
  appendProximityHullSupplements, DETONATOR_TAG, queryTagMembers, watchProximityHullSpawns,
} from '../core/entityQuery.js';
import { hullPhysicsPartitionEpoch } from '../world/activityAdmission.js';
import { isSwarmRun } from '../core/runState.js';
import { collidesFlipEpoch, indexedTypeScan } from '../world/livingWorldViews.js';
import { MODULE_BY_ID } from '../data/modules.js';
import { isRedBarrel } from '../data/redBarrel.js';
import { swarmPilotHasActed } from './swarmSafety.js';
import { swarmFieldCooldownScale, swarmFieldRadiusScale } from './runModifierReads.js';
import {
  powerContact, powerOutcome, chargeCombo, chargeLoad, chargeHostEligible, chargeHostGap,
  PILOT_ECHO_DELAY_S,
  PILOT_ECHO_STRENGTH,
  pilotHas,
  pilotPowerCooldownScale,
  pilotPowerDepthScale,
  pilotPowerReachScale,
} from './powerVerbs.js';
import {
  activePlayerFittings, bombCommand, BOMB_PROPULSION_DIALS, bombPropulsionAvailable, chargeCableEnd, chargeLaunchPose, chargeThrowPlan,
  repulsionTrapFitted, resolveImpulseChargeCapacity,
} from '../data/impulseChargeReadModel.js';

// Compatibility exports retain the single canonical helper bindings for existing callers.
export {
  BOMB_PROPULSION_DIALS, bombPropulsionAvailable, chargeThrowPlan,
  repulsionTrapFitted, resolveImpulseChargeCapacity,
};

/** How many killed darts can wait their turn: one goes off a step. */
const DART_QUEUE_MAX = 16;
const CHARGE_COMMODITY = 'cmdty_impulse_charge';

/**
 * An eligibility rejection does not debit. A throw that already paid (a deliberate miss)
 * is not charged again. Only a newly accepted throw spends one charge.
 */
export function ordnanceChargeDebit(stock, request) {
  const have = Math.max(0, Math.floor(Number(stock) || 0));
  if (!request || request.accepted !== true) return have;
  if (request.alreadyPaid === true) return have;
  if (!(have >= 1)) return have;
  return have - 1;
}
const DETONATOR_LINE_REARM_TICKS = 15; // 0.25 s at the authoritative 60 Hz.
const DETONATOR_LINE_DEFS = new Set([
  'tether_standard', 'attachment_massline', 'attachment_twin_bridle',
]);

const BLAST_DAMAGE_TYPES = new Set(['ship', 'station', 'drone']);
const CHARGE_BY_ID = new Map(Object.entries(IMPULSE_CHARGES));
// Bounded causal blast payload for presentation. A radial mine may shove many hulls; VFX may
// only illustrate the strongest real directions, never one invented global axis.
export const IMPULSE_CHARGE_SHOVE_CAP = 8;

function chargeDef(id) {
  return CHARGE_BY_ID.get(id) || CHARGE_BY_ID.get('charge_standard');
}

/** Sim clock, never wall time (root AGENTS.md §2/§6). */
function simNow(state) {
  if (!state) return 0;
  return Number.isFinite(state.simTime) ? state.simTime : (state.tick || 0) / 60;
}

/** Solver mass, authored body first — the same read the hitstun law and the fields owner use. */
function massOf(entity, fallback = 1) {
  const body = entity && entity.physicsBody;
  const m = body && Number(body.mass) > 0 ? Number(body.mass) : Number(entity && entity.mass);
  return Number.isFinite(m) && m > 0 ? m : fallback;
}

function ensurePlayerRuntime(player) {
  const d = player.data || (player.data = {});
  if (!d.impulseCharges) d.impulseCharges = { throwCdT: 0 };
  return d.impulseCharges;
}

function considerImpulseShove(shoves, id, dirX, dirZ, mag) {
  const shove = { id, dx: dirX, dz: dirZ, mag };
  if (shoves.length < IMPULSE_CHARGE_SHOVE_CAP) {
    shoves.push(shove);
    return;
  }
  let weakest = 0;
  for (let i = 1; i < shoves.length; i++) {
    if (shoves[i].mag < shoves[weakest].mag) weakest = i;
  }
  if (mag > shoves[weakest].mag) shoves[weakest] = shove;
}

function freezeImpulseShoves(shoves) {
  const out = new Array(shoves.length);
  for (let i = 0; i < shoves.length; i++) {
    const row = shoves[i];
    out[i] = Object.freeze({ id: row.id, dx: row.dx, dz: row.dz, mag: row.mag });
  }
  return Object.freeze(out);
}

// Planar v1 saves use the same zero-height default as old live charges.
function chargeVector(v) {
  const out = { x: Number(v?.x) || 0, z: Number(v?.z) || 0 };
  if (Number.isFinite(v?.y) && v.y) out.y = v.y;
  return out;
}

function worldOffset(host, local, charge) {
  const cos = Math.cos(host.rot || 0), sin = Math.sin(host.rot || 0);
  charge.pos.x = host.pos.x + local.x * cos - local.z * sin;
  charge.pos.z = host.pos.z + local.x * sin + local.z * cos;
  charge.vel.x = host.vel.x;
  charge.vel.z = host.vel.z;
  if (charge.pos.y != null || host.pos.y || local.y) charge.pos.y = (host.pos.y || 0) + (local.y || 0);
  if (charge.vel.y != null || host.vel.y) charge.vel.y = host.vel.y || 0;
}

function toLocalOffset(host, pos) {
  const dx = pos.x - host.pos.x, dz = pos.z - host.pos.z;
  const cos = Math.cos(-(host.rot || 0)), sin = Math.sin(-(host.rot || 0));
  const local = { x: dx * cos - dz * sin, z: dx * sin + dz * cos };
  if (pos.y || host.pos.y) local.y = (pos.y || 0) - (host.pos.y || 0);
  return local;
}

function normalizeAngle(angle) {
  const tau = Math.PI * 2;
  let value = Number.isFinite(angle) ? angle : 0;
  value = ((value + Math.PI) % tau + tau) % tau - Math.PI;
  return value;
}

function liveChargeList(state) {
  return indexedTypeScan(state, 'charges');
}

// Saves carry durable IDs. In flight bind a plate to the life it actually
// touched, including when the entity pool reuses both the ID and object.
const STICKY_HOSTS = new WeakMap();
function bindHost(data, host) {
  STICKY_HOSTS.set(data, { host, id: host.id, generation: occupantGenerationOf(host) });
}

function attachedHost(state, data) {
  if (data.hostId == null) return null;
  const host = state.entities.get(data.hostId);
  if (!host?.alive) return null;
  const bound = STICKY_HOSTS.get(data);
  if (!bound) bindHost(data, host); // legacy plate with a resolved durable ID
  else if (host !== bound.host || occupantGenerationOf(host) !== bound.generation) return null;
  return host;
}

// FB-015 — saved entity ids only ever refer to bodies combat persistence can name: the player
// and flags.persistent actors. The restore's sessionEntityIdRemap carries their new ids; a
// non-persistent endpoint is honestly gone (no id recycling across the boundary).
function resolveSavedEntityId(state, savedId) {
  if (savedId == null) return null;
  const remap = state && state.sessionEntityIdRemap;
  if (remap && typeof remap.get === 'function') {
    const mapped = remap.get(String(savedId));
    return mapped == null ? null : mapped;
  }
  // Harness restores that never opened a remap keep numeric ids verbatim; save ids are
  // String()-ified, so coerce back to the map's key shape.
  const key = Number.isFinite(Number(savedId)) ? Number(savedId) : savedId;
  const direct = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(key)
    : null;
  return direct && direct.alive !== false ? key : null;
}

// A saved ref may only name durable bodies — the player or a flags.persistent hull; anything
// else is honestly gone across the boundary and serializes as null.
function durableSaveId(state, entityId) {
  if (entityId == null || !state) return null;
  if (entityId === state.playerId) return String(entityId);
  const e = state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(entityId)
    : null;
  return e && e.flags && e.flags.persistent ? String(entityId) : null;
}

function activeCharges(state, ownerId) {
  const out = [];
  for (const e of liveChargeList(state)) {
    if (!e.alive || e.type !== 'charge') continue;
    const d = e.data;
    if (!d || d.ownerId !== ownerId) continue;
    out.push(e);
  }
  out.sort((a, b) => (a.data.spawnedAt || 0) - (b.data.spawnedAt || 0));
  return out;
}

// AE-124 (G10) — a fitted Heat Lure Beacon turns the same charge throw into bait: the
// ecology layer registers a burn-flag at the throw point that predators prefer.
export function heatLureFitted(state) {
  return activePlayerFittings(state).some(id => MODULE_BY_ID.get(id)?.mods?.heatLure);
}

function stickCandidatesNear(state, pos, radius, out) {
  const index = state && state.entityIndex;
  const fallback = entityIndexMarked(index) && Array.isArray(index.collidables)
    ? index.collidables
    : (state && state.entityList);
  return queryNearbyEntities(state, pos, radius, out, fallback);
}

export const impulseCharges = {
  name: 'impulseCharges',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers;
    this.registry = ctx.registry;
    this._stickScratch = [];
    watchProximityHullSpawns(this.state, this.bus);
    this._blastScratch = [];
    this._resetChainState();
    if (this.bus && typeof this.bus.on === 'function') {
      this._chainUnsubs = [
        // COLLECT in the handler, ACT in update(). A detonation queues impulses and damage; doing
        // that from inside another system's tick would put a blast in the middle of the physics
        // owner's own contact pass.
        this.bus.on('physics:impact', (p) => this._onPhysicsImpact(p)),
        this.bus.on('tether:attached', (p) => this._onDetonatorLineAttached(p)),
        this.bus.on('tether:broken', (p) => this._onDetonatorLineBroken(p)),
        this.bus.on('tether:rebound', p => this._rebindLineDarts(p)),
        this.bus.on('well:grind', (p) => this._onWellGrind(p)),
        this.bus.on('entity:killed', p => this._onHullDeath(p)),
        this.bus.on('game:new', () => this._resetChainState()),
        this.bus.on('save:loaded', () => this._onSaveLoaded()),
        this.bus.on('sector:exit', () => this._resetChainState()),
        // SIM-BOMB-WORTH-A-KEY: a Bomb riding a haul that bursts is fused six ticks out, so
        // the pieces clear the core before the blast takes what they were thrown at.
        this.bus.on('haul:burst', () => {
          const state = this.state;
          if (!state) return;
          for (const e of liveChargeList(state)) {
            if (!e.alive || e.type !== 'charge') continue;
            const d = e.data;
            if (!d?.armed || d.ownerId !== state.playerId) continue;
            if (d.haulTick === state.tick || d.haulTick === state.tick - 1) d.burstAt = state.tick + 6;
          }
        }),
      ];
    }
  },

  destroy() {
    for (const off of this._chainUnsubs || []) { if (typeof off === 'function') off(); }
    this._chainUnsubs = [];
    this._resetChainState();
  },

  newGame() {
    this._resetChainState();
  },

  // The next throw still spends one charge and keeps the same-tick debit guard.
  finishRecharge() {
    const rt = this.state.entities.get(this.state.playerId)?.data?.impulseCharges;
    if (rt) rt.throwCdT = 0;
  },

  update(dt, state) {
    if (state.mode !== 'flight') return;
    // The chain is not the player's verb — it is what the room does to itself once the player has
    // acted — so it ticks before (and independently of) the throw/detonate verbs below.
    const command = bombCommand(state);
    this._tickChain(state);

    const player = state.entities.get(state.playerId);
    if (!player || !player.alive) return;

    const rt = ensurePlayerRuntime(player);
    if (rt.throwCdT > 0) rt.throwCdT = Math.max(0, rt.throwCdT - dt);

    this._tickCharges(dt, state);
    this._handleThrow(player, rt, state);
    this._drainPilotEcho(state, player, rt);
    if (command) {
      const batch = bombBatch(command, state);
      this._handleDetonate(player, state, command.charges, batch);
      batch.closed = true;
      finishBombBatch(batch, this.bus, state);
    }
  },

  // ── PQ-137.09: primed state (single writer) ────────────────────────────────────────────────

  _resetChainState() {
    // Rope is released on load. Only the plate's world pose and velocity persist.
    this._cableCharges = new WeakMap();
    this._primed = new WeakMap();
    this._primedBodies = new Set();
    this._pendingSlams = [];
    this._pendingGrinds = [];
    this._pendingDeaths = [];
    this._pendingCookoffs = [];
    this._spentHulls = new WeakMap();
    this._pendingDetonations = [];
    this._lineDartFuses = new Map();
    this._lineDartContactScratch = [];
    this._detonatorScratch = [];
    this._trapRequests = [];
    this._trapRequestByCharge = new Map();
    this._trapBatchList = [];
    this._trapCandidateScratch = [];
    // Entity-object keyed, not id keyed: core recycles ids into freeIds the same step a body
    // dies, so an id-keyed once-gate would mark the NEXT dart dealt that id as spent forever.
    this._detonatedEnts = new WeakSet();
    // OVH-01c2 — a pending conjurer_echo throw never crosses a run/sector boundary.
    this._pilotEcho = [];
    this._cookoffDepth = 0;
    this._slamScratch = [];
    // A staged save record dies with the chain it describes — init/game:new/sector:exit all
    // route through here, so a half-restored apply can never leak into the next boundary.
    this._pendingRestoredChain = null;
  },

  // ── FB-015: deployables survive a save ────────────────────────────────────────────────────
  // Live charge entities and the primed chain are a player investment: the plate network the
  // pilot laid is still owed on load. Entity ids never persist — charge records carry poses
  // and ids re-resolve through the restore's sessionEntityIdRemap (persistent refs only).
  serialize() {
    const state = this.state;
    const charges = [];
    if (state) {
      for (const e of liveChargeList(state)) {
        if (!e || e.alive === false || e.type !== 'charge') continue;
        const d = e.data;
        if (!d || typeof d !== 'object') continue;
        charges.push({
          pos: chargeVector(e.pos),
          vel: chargeVector(e.vel),
          rot: Number.isFinite(e.rot) ? e.rot : 0,
          radius: e.radius,
          mass: e.mass,
          team: e.team,
          data: {
            ...d,
            // Endpoint refs serialize as durable save ids — a plate stuck on a transient hull
            // honestly records hostId:null and falls off at the boundary.
            ownerId: durableSaveId(state, d.ownerId),
            hostId: durableSaveId(state, attachedHost(state, d)?.id ?? null),
            localOffset: d.localOffset ? chargeVector(d.localOffset) : null,
            spawnPos: d.spawnPos ? chargeVector(d.spawnPos) : null,
          },
        });
      }
    }
    const primed = [];
    if (this._primedBodies) {
      for (const entity of this._primedBodies) {
        if (!entity || entity.alive === false) continue;
        // Only persistent hulls can re-resolve after load — a primed sector NPC is honestly gone.
        if (!(entity.flags && entity.flags.persistent)) continue;
        const rec = this._primed.get(entity);
        if (!rec) continue;
        primed.push({
          saveId: String(entity.id),
          until: rec.until,
          // The attribution ref follows the same durable-body rule as the host: a transient
          // initiator serializes as null rather than naming a dead id after load.
          byId: durableSaveId(state, rec.byId),
          reason: rec.reason,
          link: rec.link,
          primedTick: rec.primedTick,
        });
      }
    }
    return { version: 1, charges, primed };
  },

  deserialize(d) {
    const payload = d && typeof d === 'object' ? d : {};
    const charges = Array.isArray(payload.charges)
      ? payload.charges
        .filter((c) => c && c.pos && c.data && typeof c.data === 'object')
        .map((c) => ({
          pos: chargeVector(c.pos),
          vel: chargeVector(c.vel),
          rot: Number.isFinite(c.rot) ? c.rot : 0,
          radius: Number.isFinite(c.radius) ? c.radius : 1.2,
          mass: Number.isFinite(c.mass) ? c.mass : 0.5,
          team: c.team,
          data: { ...c.data },
        }))
      : [];
    const primed = Array.isArray(payload.primed)
      ? payload.primed
        .filter((rec) => rec && rec.saveId != null && Number.isFinite(rec.until))
      : [];
    this._pendingRestoredChain = { charges, primed };
  },

  // The pending record applies AT save:loaded — the same boundary that used to wipe the chain —
  // so a live session's stale maps die and only the loaded ledger survives.
  _onSaveLoaded() {
    const saved = this._pendingRestoredChain;
    this._pendingRestoredChain = null;
    this._resetChainState();
    for (const attachment of Object.values(this.state?.combat?.attachments?.byId || {})) {
      this._restoreDartEnds(attachment);
    }
    // The entity snapshot carries this optional field only for bodies it actually saves. The
    // restored simulation tick gives the same remaining grace and the new entity gives the life.
    for (const dart of this.state?.entityList || []) {
      const release = dart?.data?.detonatorLineRelease;
      if (!dart?.alive || !dart.data?.detonator || release == null) continue;
      if (!Number.isSafeInteger(release.armAtTick) || release.armAtTick < 0
          || release.armAtTick > this.state.tick + DETONATOR_LINE_REARM_TICKS
          || typeof release.playerReleased !== 'boolean') {
        delete dart.data.detonatorLineRelease;
        continue;
      }
      this._lineDartFuses.set(dart.id, { ent: dart, attachments: new Set(), impact: null });
      this._lineDartCue(dart, release.armAtTick);
    }
    if (!saved) return;
    this._applyRestoredChain(saved);
  },

  _applyRestoredChain(saved) {
    const state = this.state;
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (state && typeof spawn === 'function') {
      for (const c of saved.charges) {
        const data = { ...c.data };
        data.ownerId = resolveSavedEntityId(state, data.ownerId);
        data.hostId = resolveSavedEntityId(state, data.hostId);
        if (data.hostId != null) attachedHost(state, data);
        spawn({
          type: 'charge',
          pos: chargeVector(c.pos),
          vel: chargeVector(c.vel),
          rot: c.rot,
          radius: c.radius,
          mass: c.mass,
          collides: false,
          physicsBody: false,
          team: c.team,
          ownerId: data.ownerId,
          data,
        });
      }
    }
    if (!state || !state.entities) return;
    for (const rec of saved.primed) {
      const id = resolveSavedEntityId(state, rec.saveId);
      const entity = id != null ? state.entities.get(id) : null;
      if (!entity || entity.alive === false) continue;
      this._primed.set(entity, {
        until: rec.until,
        byId: resolveSavedEntityId(state, rec.byId),
        reason: rec.reason,
        link: rec.link,
        primedTick: rec.primedTick,
      });
      this._primedBodies.add(entity);
    }
  },

  /** Read-only view of a hull's primed state, for the HUD, the bench and tests. */
  primeState(entity) {
    if (!entity || !this._primed) return null;
    const rec = this._primed.get(entity);
    return rec
      ? Object.freeze({ until: rec.until, byId: rec.byId, reason: rec.reason, link: rec.link, primedTick: rec.primedTick })
      : null;
  },

  /** True while `entity` would cook off on its next slam. */
  isPrimed(entity, state = this.state) {
    const rec = this._primed && this._primed.get(entity);
    if (!rec) return false;
    return simNow(state) < rec.until;
  },

  /**
   * WHAT COUNTS AS A SLAM, and why it is the PRE-SOLVE CLOSING SPEED and not the consequence
   * receipt's per-tick deltaV.
   *
   * The threshold is the one the game already uses to take a helm: COLLISION_CONSEQUENCE_LIMITS
   * .tumbleDeltaV. The INPUT is the speed the two bodies were closing at before the solver
   * answered, exactly as PQ-137.06 established for terrain damage — "the solver bound stays a
   * rate limit and never the damage input".
   *
   * MEASURED, 2026-09-05, seed 4242: a wasp shoved into another wasp at 57.5 WU/s produces a
   * contact the soft solver spreads across twelve ticks (impulse 173 -> 107 -> 67 -> 42 -> ...),
   * so the consequence receipt's first-tick deltaV is 10.8 and the pair cooldown suppresses the
   * rest. Reading that number, a 57.5 WU/s slam is a scrape and nothing ever goes off. The
   * pre-solve closing speed on the same contact reads 57.5 — the speed a player watched the ship
   * arrive at.
   */
  _onPhysicsImpact(payload) {
    if (!payload || payload.aId == null || payload.bId == null) return;
    if (this._lineDartFuses.size) {
      this._noteLineDartImpact(payload.aId, payload.aGeneration, payload);
      this._noteLineDartImpact(payload.bId, payload.bGeneration, payload);
    }
    const closing = Number.isFinite(payload.preSolveClosingSpeed)
      ? Math.max(0, payload.preSolveClosingSpeed)
      : 0;
    if (!(closing >= COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV)) return;
    const tick = Number.isFinite(payload.tick) ? payload.tick : 0;
    this._queueSlam(payload.aId, payload.bId, closing, tick);
    this._queueSlam(payload.bId, payload.aId, closing, tick);
  },

  _queueSlam(targetId, otherId, closing, tick) {
    const pending = this._pendingSlams;
    if (!pending) return;
    for (let i = 0; i < pending.length; i++) {
      // One entry per hull per drain: the same contact is republished every tick it persists, and
      // the hardest reading of it is the one that describes the arrival.
      if (pending[i].targetId !== targetId) continue;
      if (closing > pending[i].deltaV) { pending[i].deltaV = closing; pending[i].otherId = otherId; }
      return;
    }
    if (pending.length >= CHAIN_REACTION.maxSlamsPerTick) return;
    pending.push({ targetId, otherId, deltaV: closing, surface: null, tick });
  },

  _onWellGrind(payload) {
    if (!payload || !this._pendingGrinds) return;
    if (this._pendingGrinds.length >= CHAIN_REACTION.maxSlamsPerTick) return;
    this._pendingGrinds.push({
      aId: payload.aId,
      bId: payload.bId,
      fieldId: payload.fieldId == null ? null : payload.fieldId,
      ownerId: payload.ownerId == null ? null : payload.ownerId,
    });
  },

  _tickChain(state) {
    this._resolveDetonatorDeaths(state);
    this._resolveLineDartContacts(state);
    this._tickDetonatorFuses(state);
    this._resolveLightCookoffs(state);
    this._resolvePrimedDeaths(state);
    this._expirePrimes(state);
    this._resolveGrinds(state);
    this._resolveSlams(state);
  },

  isLineDart(body) {
    return this._lineDartFuses.get(body.id)?.ent === body;
  },

  _restoreDartEnds(line) {
    if (line?.state !== 'active') return;
    this._onDetonatorLineAttached({
      attachmentDefId: line.defId, attachmentId: line.id, controlMode: line.controlMode,
      actorId: line.ownerId, ownerGeneration: line.ownerGeneration,
      targetId: line.targetId, targetGeneration: line.targetGeneration,
    });
  },

  _rebindLineDarts(p) {
    const line = this.state.combat?.attachments?.byId?.[p.attachmentId];
    if (!line || line.state !== 'active') return;
    // A Coupler swaps ends on the same constraint. Never briefly arm a retained end.
    for (const id of [p.previousOwnerId, p.previousTargetId]) {
      if (id === line.ownerId || id === line.targetId) continue;
      const old = this._lineDartFuses.get(id);
      if (old) this._releaseDetonatorEnd(id, occupantGenerationOf(old.ent), line.id, p.actorId === this.state.playerId);
    }
    this._restoreDartEnds(line);
  },

  _onDetonatorLineAttached(payload) {
    if (payload?.attachmentId == null) return;
    const web = payload.attachmentDefId === 'attachment_snarl'
      && (payload.controlMode === 'coupler' || payload.controlMode === 'staple');
    if (!web && !DETONATOR_LINE_DEFS.has(payload.attachmentDefId)) return;
    this._attachDetonatorEnd(payload.targetId, payload.targetGeneration, payload.attachmentId);
    this._attachDetonatorEnd(payload.actorId, payload.ownerGeneration, payload.attachmentId);
  },

  _attachDetonatorEnd(id, generation, attachmentId) {
    const ent = this.state.entities.get(id);
    if (!ent?.alive || !ent.data?.detonator || occupantGenerationOf(ent) !== (generation ?? null)) return;
    let fuse = this._lineDartFuses.get(id);
    if (fuse?.ent !== ent) {
      fuse = { ent, attachments: new Set(), impact: null };
      this._lineDartFuses.set(id, fuse);
    }
    if (!fuse.attachments.size) this._lineDartCue(ent, null);
    fuse.attachments.add(attachmentId);
    delete ent.data.detonatorLineRelease;
    fuse.impact = null;
  },

  _onDetonatorLineBroken(payload) {
    if (payload?.attachmentId == null || !this._lineDartFuses.size) return;
    const playerId = this.state.playerId;
    const playerReleased = playerId != null && (payload.ownerId === playerId || payload.controllerId === playerId);
    this._releaseDetonatorEnd(payload.targetId, payload.targetGeneration, payload.attachmentId, playerReleased);
    this._releaseDetonatorEnd(payload.ownerId, payload.ownerGeneration, payload.attachmentId, playerReleased);
  },

  _releaseDetonatorEnd(id, generation, attachmentId, playerReleased) {
    const fuse = this._lineDartFuses.get(id);
    if (!fuse || occupantGenerationOf(fuse.ent) !== (generation ?? null)
        || !fuse.attachments.delete(attachmentId) || fuse.attachments.size) return;
    fuse.ent.data.detonatorLineRelease = {
      armAtTick: this.state.tick + DETONATOR_LINE_REARM_TICKS,
      playerReleased,
    };
    this._lineDartCue(fuse.ent, fuse.ent.data.detonatorLineRelease.armAtTick);
  },

  _lineDartCue(dart, armAtTick) {
    this.bus.emit('detonator:lineFuse', { entityId: dart.id, sourceGeneration: occupantGenerationOf(dart),
      tick: this.state.tick, armAtTick });
  },

  _noteLineDartImpact(id, generation, payload) {
    const fuse = this._lineDartFuses.get(id);
    const release = fuse?.ent.data.detonatorLineRelease;
    if (!release || !(payload.tick >= release.armAtTick) || !(payload.dp > 0)
        || (payload.backend === 'rapier-dynamic' && occupantGenerationOf(fuse.ent) !== generation)
        || (fuse.impact && fuse.impact.tick <= payload.tick)) return;
    // The impact payload is pooled. Preserve the contact before another pair reuses its record.
    fuse.impact = { tick: payload.tick, x: payload.pos?.x, z: payload.pos?.z };
  },

  _resolveLineDartContacts(state) {
    for (const [id, fuse] of this._lineDartFuses) {
      const dart = fuse.ent;
      if (state.entities.get(id) !== dart || this.isDetonatorSpent(dart)
          || (!dart.alive && !fuse.impact)) {
        this._lineDartFuses.delete(id);
        continue;
      }
      const release = dart.data.detonatorLineRelease;
      if (!release || !(state.tick >= release.armAtTick)
          || (dart.data.runCohort === 'survival' && !swarmPilotHasActed(state))) continue;
      let point = fuse.impact;
      if (!point) {
        // Native force receipts miss low-force touches. The physics owner can read the current
        // solved manifold for this one armed Dart without changing any global contact threshold.
        const contacts = this.helpers?.combatPhysics?.sampleSolidContacts?.(id, { out: this._lineDartContactScratch });
        const contact = contacts?.find((row) => row.tick === state.tick && row.sourceLife === occupantGenerationOf(dart));
        point = contact?.sourcePoint;
        this._lineDartContactScratch.length = 0;
      }
      if (!point) continue;
      this._detonatorBlast(state, {
        id, ent: dart, spec: dart.data.detonator,
        pos: Number.isFinite(point.x) && Number.isFinite(point.z) ? point : dart.pos,
      }, 'line_contact', release.playerReleased ? state.playerId : null, dart);
      delete dart.data.detonatorLineRelease;
      this._lineDartFuses.delete(id);
    }
  },

  /**
   * entity:killed COLLECT for the kamikaze fuse. Like the primed-death handler, this only queues;
   * the blast itself runs in update() through _tickChain, never inside the kill path's own frame.
   * The once-gate keys on the entity OBJECT — ids recycle, so a stale receipt resolving to a
   * recycled (live) hull is refused on alive, and a duplicated receipt for the same corpse
   * dedupes on the same object.
   */
  _onDetonatorDeath(payload) {
    if (!payload || payload.id == null || !this._detonatedEnts) return;
    const state = this.state;
    const victim = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.id)
      : null;
    const spec = victim && victim.data && victim.data.detonator;
    if (!victim || !spec) return;
    // Every entity:killed emitter fires after alive=false; a live lookup means the receipt's id
    // was recycled onto a new hull and this is a stale or duplicated receipt, not a death.
    if (victim.alive !== false) return;
    if (this._detonatedEnts.has(victim)) return;
    // A caught Dart has a contact fuse only. Gunfire and deaths during the arming delay are inert.
    if (this._lineDartFuses.get(victim.id)?.ent === victim) return;
    if (!this._pendingDetonations) this._pendingDetonations = [];
    if (this._pendingDetonations.length >= DART_QUEUE_MAX) return;
    // A duplicated kill receipt for a corpse still awaiting its blast used to queue a second
    // pending record harmlessly (the blast's once-gate refused it) — but the commit beat now
    // publishes at queue time, so the once-gate must live here too, on the same object key.
    if (this._pendingDetonations.some((r) => r.ent === victim)) return;
    // Snapshot the corpse's position AND object — the id may be dealt to a new hull before
    // update() runs; the object identity cannot be.
    const pos = { x: Number(victim.pos && victim.pos.x) || 0, z: Number(victim.pos && victim.pos.z) || 0 };
    const killerId = payload.killerId == null ? null : payload.killerId;
    const assistChain = resolveLightCookoffChain(state, victim, killerId);
    this._pendingDetonations.push({
      id: victim.id,
      ent: victim,
      pos,
      spec,
      killerId,
      assistChain,
      trigger: 'death',
    });
    // The commit beat fires here, at queue time — not at blast time. The blast resolves on the
    // next tick, after the orchestrator's own entity:killed handler has already cleared the
    // dart's doctrine cycle. This nested emit reaches _onCombatFire while the cycle still
    // exists because impulseCharges' entity:killed subscription precedes it (registry order).
    if (victim.data && victim.data.ai && victim.data.ai.combatDoctrineId === 'detonator_run') {
      this._emitDetonatorCommit(victim.id, pos, 'death');
    }
  },

  _resolveDetonatorDeaths(state) {
    const queued = this._pendingDetonations || [];
    if (!queued.length) return;
    // Kill receipts first, same travelling beat as primed deaths: a dart killed inside another
    // dart's blast queues for next tick, so a chain of darts reads as links, not a white frame.
    // Darts that die together go off one a step, oldest first, for the same reason: each blast
    // can kill twenty hulls, and eight at once stopped the whole game for forty milliseconds.
    this._pendingDetonations = queued.slice(1);
    for (const rec of queued.slice(0, 1)) {
      if (rec.trigger === 'iron_maw_mouth') {
        if (state.entities.get(rec.id) !== rec.ent) continue;
        const fuse = this._lineDartFuses.get(rec.id);
        if (fuse?.ent === rec.ent && !(state.tick >= rec.ent.data.detonatorLineRelease?.armAtTick)) continue;
      }
      this._detonatorBlast(state, rec, rec.trigger, rec.killerId, null);
    }
  },

  isDetonatorSpent(dart) {
    return this._detonatedEnts?.has(dart) === true;
  },

  queueMawDetonator(dart, blastPoint, playerId) {
    const pending = this._pendingDetonations;
    if (!dart?.alive || !dart.data?.detonator || this.state.entities.get(dart.id) !== dart
        || this.isDetonatorSpent(dart) || !pending || pending.length >= 8
        || pending.some((record) => record.ent === dart)) return false;
    const fuse = this._lineDartFuses.get(dart.id);
    if (fuse?.ent === dart && !(this.state.tick >= dart.data.detonatorLineRelease?.armAtTick)) return false;
    pending.push({
      id: dart.id, ent: dart, spec: dart.data.detonator,
      pos: { x: blastPoint.x, z: blastPoint.z }, killerId: playerId, trigger: 'iron_maw_mouth',
    });
    return true;
  },

  /**
   * Proximity fuse. An armed dart pops when any hull NOT on its own team crosses the trigger
   * ring — the fuse only knows team, so a dart swung back into its own pack never early-pops on
   * a wingman (the slam that kills it pops it instead). This runs inside _tickChain: the pop is
   * room physics, not a weapon fire, and it belongs to the same lane the cook-offs use.
   */
  _tickDetonatorFuses(state) {
    const darts = queryTagMembers(state, DETONATOR_TAG, this._detonatorScratch || (this._detonatorScratch = []));
    for (const dart of darts) {
      if (!dart || dart.alive === false || !dart.pos) continue;
      const spec = dart.data && dart.data.detonator;
      if (!spec) continue;
      if (this._lineDartFuses.get(dart.id)?.ent === dart) continue;
      // Do not spend the staged fuse while damage admission is waiting on the pilot.
      // The dart keeps moving and the same live fuse resumes after the first act.
      if (dart.data.runCohort === 'survival' && !swarmPilotHasActed(state)) continue;
      if (this._detonatedEnts && this._detonatedEnts.has(dart)) continue;
      const triggerRange = Math.max(0, Number(spec.triggerRange) || 56);
      const aiData = dart.data.ai || {};
      // A doctrine-armed dart's fuse is written for the hull it is running. Ambush lanes route
      // the named prey straight past bystanders (the player flies the same corridor), and a
      // team-only fuse pops on whichever hull the run brushes first — the Ceres dart kept dying
      // on the player ~156 WU short of its hauler. While the doctrine names a target (the same
      // chain aiPorts uses to name the fight), that hull is the only fuse; a doctrineless dart
      // or a dart whose target is lost keeps the indiscriminate ring.
      const fuseTargetId = aiData.combatDoctrineId === 'detonator_run'
        ? ((dart.data.combat && dart.data.combat.targetId)
          ?? (aiData.activity && aiData.activity.targetId)
          ?? aiData.retaliationTargetId)
        : null;
      // An unpublished step grid otherwise falls back to the complete collidables lane,
      // including every bolt. Only live collidable hulls can trip this fuse.
      const cold = entityIndexMarked(state.entityIndex) && !hasStepSpatialQuery(state);
      const near = cold
        ? queryStepCraft(state, dart.pos, triggerRange, this._stickScratch)
        : stickCandidatesNear(state, dart.pos, triggerRange, this._stickScratch);
      // A dart still waiting in the Ceres ambush is for the pilot. It used to go off on the ore convoy passing by.
      const waiting = aiData.ceresActivityAmbushPhase === 'armed';
      let hostile = null;
      for (const cand of near) {
        if (!cand || cand.id === dart.id || cand.alive === false || !cand.pos) continue;
        if (waiting && cand.id !== state.playerId) continue;
        if ((cold && !cand.collides) || cand.team === dart.team) continue;
        if (cand.type !== 'ship' && cand.type !== 'drone') continue;
        if (fuseTargetId != null && cand.id !== fuseTargetId) continue;
        // stickCandidatesNear degrades to the whole entityList when no spatial hash is live —
        // the ring is the fuse's contract, so the radius is enforced here, not by the query.
        const dx = cand.pos.x - dart.pos.x, dz = cand.pos.z - dart.pos.z;
        if (dx * dx + dz * dz > triggerRange * triggerRange) continue;
        hostile = cand;
        break;
      }
      if (hostile) {
        this._detonatorBlast(state, {
          id: dart.id,
          pos: { x: Number(dart.pos.x) || 0, z: Number(dart.pos.z) || 0 },
          spec,
        }, 'proximity', null, dart);
      }
    }
  },

  /**
   * THE dart's pop: one blast through _blastVictims — the same falloff, impulse, hitstun/prime
   * law and damage router every other explosion uses, never a second blast implementation.
   * Attribution mirrors light cook-off: a dart the PLAYER put down pops with player credit (the
   * kill chain counts it as their counterplay); a dart that flew its own fuse attributes to
   * itself. A live dart then pays its own hull through the same damage router, so a proximity
   * pop produces a canonical kill receipt rather than a scripted removal.
   */
  _detonatorBlast(state, rec, trigger, killerId, liveEntity) {
    if (!rec || rec.id == null || !this._detonatedEnts) return null;
    const ent = liveEntity || rec.ent || null;
    if (ent && this._detonatedEnts.has(ent)) return null;
    if (ent) this._detonatedEnts.add(ent);
    const spec = rec.spec || {};
    const radius = Math.max(0, Number(spec.blastRadius) || 96);
    const damage = Math.max(0, Number(spec.damage) || 0);
    const impulse = Math.max(0, Number(spec.impulse) || 0);
    const pos = {
      x: Number(rec.pos && rec.pos.x) || 0,
      z: Number(rec.pos && rec.pos.z) || 0,
    };
    const now = simNow(state);
    let assistChain = rec.assistChain || null;
    if (!assistChain && trigger !== 'proximity') {
      if (ent) assistChain = readPlayerAssistChain(ent, state, { observeOnly: true });
      if (!assistChain && isPlayerOwnedActor(state, killerId)) {
        assistChain = Object.freeze({
          rootActorId: state.playerId,
          rootVerb: trigger === 'iron_maw_mouth' || trigger === 'line_contact' ? 'tether_throw' : 'weapon_hit',
          startedAt: now,
          startedTick: state.tick | 0,
          hasSimTime: Number.isFinite(state.simTime),
          hops: 0,
        });
      }
    }
    const playerRooted = trigger !== 'proximity' && assistChain != null
      && isPlayerOwnedActor(state, assistChain.rootActorId);
    const creditId = playerRooted ? state.playerId : rec.id;
    // The doctrine's commit beat precedes the victims' damage receipts: _blastVictims routes
    // combat:damage that completes the cycle into aftermath, so the action cue must already be
    // queued or the four-beat order inverts. Death-triggered blasts already committed when the
    // kill was queued — the cycle is gone by blast time.
    if ((trigger === 'proximity' || trigger === 'line_contact') && ent && ent.data && ent.data.ai
      && ent.data.ai.combatDoctrineId === 'detonator_run') {
      this._emitDetonatorCommit(rec.id, pos, trigger);
    }
    // SWARM-TRUTH-1: detonator_dart chains only propagate from a player-rooted chain.
    // An unrooted proximity pop or NPC death still hurts hostile targets (e.g. the player)
    // and kills the dart itself, without friendly-firing or priming its own enemy pack.
    const dartTeam = ent && ent.team != null ? ent.team : null;
    const canChain = playerRooted && assistChain.hops < ASSIST_CHAIN_MAX_HOPS;
    const nextChain = canChain ? Object.freeze({
      ...assistChain,
      hops: assistChain.hops + 1,
    }) : null;
    const result = this._blastVictims(state, {
      pos,
      ownerId: creditId,
      radius,
      impulse,
      damage,
      impulseMult: 1,
      damageMult: 1,
      chargeId: 'detonator_dart',
      excludeId: rec.id,
      excludeTeam: playerRooted ? null : dartTeam,
      ignoreFriendlyFire: playerRooted,
      allowPrime: canChain,
      assistChain: nextChain,
      originId: rec.id,
      // The dart's own light hull is the mass the hitstun law weighs victims against — a shove
      // that launches a 20-ton warhead into you reads differently than a thrown plate.
      sourceId: rec.id,
      trigger,
      link: 1,
    });
    this.bus.emit('detonator:detonated', {
      entityId: rec.id,
      pos,
      radius,
      trigger,
      killerId: creditId,
      hits: result.hits,
      shoves: result.shoves,
      tick: state.tick | 0,
      occupantGeneration: ent?.occupantGeneration,
    });
    // The shared blast receipt: explosion VFX, audio and kill-credit chains already listen here.
    this.bus.emit('charge:detonated', {
      pos,
      hits: result.hits,
      radius,
      shoves: result.shoves,
      trigger: 'detonator_dart',
      ownerId: creditId,
      hostId: rec.id,
    });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: pos, gain: 0.8 });
    const live = liveEntity && liveEntity.alive !== false ? liveEntity
      : (rec.ent && rec.ent.alive !== false ? rec.ent : null);
    if (live && live.alive !== false) {
      const packet = scalarHitToDamagePacket({
        // Enough to clear its own hull/armor/shield stack deterministically — a fuse that
        // fizzled on a ward screen would leave a dud kamikaze orbiting forever.
        damage: Math.max(60, (Number(live.hull) || 0) * 2 + (Number(live.armorHp) || 0) * 2 + (Number(live.shield) || 0) * 2 + 8),
        damageType: 'explosive',
        pos,
        source: { kind: 'detonator_dart', chargeId: 'detonator_dart' },
      });
      packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
      this._routeDamage({
        attackerId: rec.id,
        targetId: rec.id,
        packet,
        origin: { kind: 'detonator_dart', id: rec.id },
      });
    }
    return result;
  },

  /**
   * The detonator_run doctrine's commit beat. The choreography grammar names the detonation
   * itself as the doctrine's action, and the orchestrator's only action ingress for a
   * weaponless hull is combat:fire — the vocabulary weapons.js already uses for deployed
   * ordnance (deploy: true). The dart reports its commit through that channel, carrying its
   * doctrine id so the audio signature resolves to the authored fuse register instead of a
   * bare charge voice. Callers gate on data.ai.combatDoctrineId so a player-dropped dart (no
   * doctrine) stays a plain detonation receipt, never a doctrine row.
   */
  _emitDetonatorCommit(dartId, pos, trigger) {
    this.bus.emit('combat:fire', {
      ownerId: dartId,
      sourceId: dartId,
      weaponId: 'detonator_dart',
      doctrineId: 'detonator_run',
      actionId: 'commit',
      origin: pos ? { x: pos.x, z: pos.z } : null,
      pos: pos ? { x: pos.x, z: pos.z } : null,
      deploy: true,
      detonation: true,
      trigger,
    });
  },

  _onHullDeath(payload) {
    const state = this.state;
    const victim = state?.entities?.get(payload?.id);
    if (!victim || victim.alive !== false) return;
    if (victim.data?.detonator) return this._onDetonatorDeath(payload);
    if (victim.type !== 'ship' && victim.type !== 'drone') return;
    // The drive can cook off once. A duplicate receipt after clearing a
    // prime must not buy a second, generic burst from the same wreck.
    const life = occupantGenerationOf(victim);
    if (this._spentHulls.get(victim) === life) return;
    this._spentHulls.set(victim, life);
    const rec = this._primed.get(victim);
    if (rec && simNow(state) < rec.until && rec.link <= CHAIN_REACTION.maxLinks) {
      if (this._pendingDeaths.length >= CHAIN_REACTION.maxSlamsPerTick) return;
      // Keep the stronger shove and the next link of a primed hull, even
      // when another ship is dealt its id before the blast resolves.
      this._pendingDeaths.push({ entity: { id: victim.id, pos: { ...victim.pos } }, rec: { ...rec } });
      this._clearPrime(victim, 'destroyed');
      return;
    }
    if (this._cookoffDepth || !lightCookoffEligible(state, victim)) return;
    // SWARM-TRUTH-1: light_cookoff only propagates from a player-rooted chain within the hop ceiling.
    const killerId = payload && (payload.killerId ?? payload.provenance?.actorId);
    const assistChain = resolveLightCookoffChain(state, victim, killerId);
    if (!assistChain) return;
    if (!this._pendingCookoffs) this._pendingCookoffs = [];
    if (this._pendingCookoffs.length >= 8) return;
    this._pendingCookoffs.push({
      id: victim.id,
      pos: { x: victim.pos.x, z: victim.pos.z },
      killerId: state.playerId,
      assistChain,
    });
  },

  _resolveLightCookoffs(state) {
    const pending = this._pendingCookoffs || [];
    if (pending.length === 0) return;
    this._pendingCookoffs = [];
    this._cookoffDepth = 1;
    const lift = foundryLift(state);
    try {
      for (const origin of pending) {
        const neighbors = stickCandidatesNear(state, origin.pos, LIGHT_COOKOFF.radius, this._blastScratch);
        const hits = lightCookoffHits(origin, neighbors, { playerId: state.playerId });
        const creditId = state.playerId != null && origin.assistChain
          && isPlayerOwnedActor(state, origin.assistChain.rootActorId)
          ? state.playerId : origin.id;
        const rows = this.helpers?.pack?.blast({ pos: origin.pos, radius: LIGHT_COOKOFF.radius, edge: 0,
          damage: LIGHT_COOKOFF.damage, dv: Math.min(90, LIGHT_COOKOFF.impulse / 10), ownerId: creditId });
        if (!hits.length && !rows?.hits) continue;
        const hitIds = [];
        const shoves = [];
        for (const hit of hits) {
          const ent = state.entities && typeof state.entities.get === 'function'
            ? state.entities.get(hit.id)
            : null;
          if (ent) {
            if (lift && liftContact(lift, origin.pos, ent.pos)) continue;
            // Use the receiving hull's link. The source's zero-hop stamp
            // would erase a direct Shove and reset the chain on every hop.
            const carried = propagateAssistChain(origin.assistChain, ent);
            this._applyBlastImpulse(ent, hit.dirX * hit.impulse, hit.dirZ * hit.impulse, state, creditId, 'light_cookoff');
            this._publishBlastHitstun(state, ent, {
              dirX: hit.dirX, dirZ: hit.dirZ, magnitude: hit.impulse, ownerId: creditId, attackerMass: 16,
              chargeId: 'light_cookoff', trigger: 'light_cookoff', link: 0, hitPos: origin.pos,
              assistChain: carried, allowPrime: false,
            });
          }
          const packet = scalarHitToDamagePacket({
            damage: hit.damage,
            damageType: 'explosive',
            pos: origin.pos,
            source: { kind: 'light_cookoff', chargeId: 'light_cookoff' },
          });
          packet.flags = { ignoreFriendlyFire: true, allowAnyTarget: true };
          this._routeDamage({
            attackerId: creditId,
            targetId: hit.id,
            packet,
            origin: { kind: 'light_cookoff', id: origin.id },
          });
          hitIds.push(hit.id);
          considerImpulseShove(shoves, hit.id, hit.dirX, hit.dirZ, hit.impulse);
        }
        if (!hitIds.length && !rows?.hits) continue;
        this.bus.emit('charge:detonated', {
          pos: origin.pos,
          hits: hitIds,
          radius: LIGHT_COOKOFF.radius,
          shoves: freezeImpulseShoves(shoves),
          ownerId: creditId,
          trigger: 'light_cookoff',
          hostId: origin.id,
        });
        this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: origin.pos, gain: 0.55 });
      }
    } finally {
      this._cookoffDepth = 0;
    }
  },

  _resolvePrimedDeaths(state) {
    if (!this._pendingDeaths.length) return;
    // New deaths generated by these blasts wait until the next tick. A chain has a
    // visible travelling beat and the same link/yield limits as a collision cook-off.
    const deaths = this._pendingDeaths;
    this._pendingDeaths = [];
    for (const { entity, rec } of deaths) this._sympatheticDetonation(entity, rec, state);
  },

  _expirePrimes(state) {
    if (!this._primedBodies || this._primedBodies.size === 0) return;
    const now = simNow(state);
    let expired = null;
    for (const entity of this._primedBodies) {
      const rec = this._primed.get(entity);
      if (!rec) { (expired || (expired = [])).push([entity, 'lost']); continue; }
      if (entity.alive === false) { (expired || (expired = [])).push([entity, 'destroyed']); continue; }
      if (now >= rec.until) (expired || (expired = [])).push([entity, 'expired']);
    }
    if (!expired) return;
    for (const [entity, reason] of expired) this._clearPrime(entity, reason);
  },

  _resolveGrinds(state) {
    const pending = this._pendingGrinds;
    if (!pending || pending.length === 0) return;
    const now = simNow(state);
    for (let i = 0; i < pending.length; i++) {
      const grind = pending[i];
      let ownerId = grind.ownerId;
      if (ownerId == null && grind.fieldId != null && state.fields && state.fields.deployed) {
        const dep = state.fields.deployed[grind.fieldId];
        if (dep && dep.ownerId != null) ownerId = dep.ownerId;
      }
      // SWARM-TRUTH-1: well:grind priming only from player-owned fields.
      if (!isPlayerOwnedActor(state, ownerId)) continue;
      const a = state.entities.get(grind.aId);
      const b = state.entities.get(grind.bId);
      const chain = Object.freeze({
        rootActorId: state.playerId,
        rootVerb: 'power_field',
        startedAt: now,
        startedTick: state.tick | 0,
        hasSimTime: Number.isFinite(state.simTime),
        hops: 0,
      });
      if (a && a.id !== state.playerId) stampAssistChain(a, chain);
      if (b && b.id !== state.playerId) stampAssistChain(b, chain);
      // Both ends, because a grind is a thing two hulls do to each other. `_prime` refuses the
      // player and anything that is not craft, so this cannot cook the player's hull.
      this._prime(a, state, { byId: state.playerId, reason: 'well_grind', assistChain: chain });
      this._prime(b, state, { byId: state.playerId, reason: 'well_grind', assistChain: chain });
    }
    pending.length = 0;
  },

  _resolveSlams(state) {
    const pending = this._pendingSlams;
    if (!pending || pending.length === 0) return;
    // Drain into scratch first: a detonation below routes damage, which can kill, which can emit
    // further receipts. Those belong to the NEXT tick's queue, not to the list being walked.
    const slams = this._slamScratch;
    slams.length = 0;
    for (let i = 0; i < pending.length; i++) slams.push(pending[i]);
    pending.length = 0;

    const now = simNow(state);
    for (let i = 0; i < slams.length; i++) {
      const slam = slams[i];
      const victim = state.entities.get(slam.targetId);
      if (!victim || victim.alive === false) continue;
      if (victim.id === state.playerId) continue;
      if (victim.type !== 'ship' && victim.type !== 'drone') continue;

      const charge = this._armedChargeOn(state, victim.id);
      // SIM-BOMB-WORTH-A-KEY (Swarm only): a knock never spends a Bomb riding the pilot's
      // Rope or haul — the first ship swung into would spend it. The cook-off below still runs.
      const haulProtected = !!charge && isSwarmRun(state.run)
        && ((state.player?.tether?.active && state.player.tether.targetId === victim.id) || !!victim._haul);
      if (charge && !haulProtected) {
        this.bus.emit('chain:slam', {
          schemaVersion: 1,
          victimId: victim.id,
          otherId: slam.otherId == null ? null : slam.otherId,
          deltaV: slam.deltaV,
          surface: slam.surface || null,
          kind: 'charge',
          tick: state.tick | 0,
        });
        this._detonateOne(charge, charge.data, charge.data.ownerId, state, 'slam');
        continue;
      }

      const rec = this._primed.get(victim);
      if (!rec || now >= rec.until) continue;
      // A prime must PREDATE the slam that sets it off. Both ends of one contact are queued
      // together, so without this a hull cooked by the blast that just went off next to it would
      // cook off in the same drain, off the same contact — one slam producing two detonations and
      // a chain that skips a beat. A link is a slam, and a slam is a tick.
      if (!(rec.primedTick < (state.tick | 0))) continue;
      this.bus.emit('chain:slam', {
        schemaVersion: 1,
        victimId: victim.id,
        otherId: slam.otherId == null ? null : slam.otherId,
        deltaV: slam.deltaV,
        surface: slam.surface || null,
        kind: 'sympathetic',
        tick: state.tick | 0,
      });
      this._clearPrime(victim, 'detonated');
      this._sympatheticDetonation(victim, rec, state);
    }
    slams.length = 0;
  },

  /** The armed plate stuck to `hostId`, or null. Bounded by the deployment cap (<= 8 charges). */
  _armedChargeOn(state, hostId) {
    for (const e of liveChargeList(state)) {
      if (!e.alive || e.type !== 'charge') continue;
      const d = e.data;
      if (!d || !d.armed || d.hostId !== hostId || !attachedHost(state, d)) continue;
      return e;
    }
    return null;
  },

  _prime(entity, state, { byId = null, reason = 'blast', deltaV = 0, durationS = 0, link = 1, assistChain = null } = {}) {
    if (!entity || entity.alive === false) return false;
    // The player is never a bomb. B13: "the player is never knocked around" — and never cooked.
    if (entity.id === state.playerId) return false;
    if (entity.type !== 'ship' && entity.type !== 'drone') return false;
    // SWARM-TRUTH-1: sympathetic primes only propagate from a player-rooted chain within the hop cap.
    const chain = assistChain || readPlayerAssistChain(entity, state, { observeOnly: true });
    const playerRooted = (chain && isPlayerOwnedActor(state, chain.rootActorId))
      || isPlayerOwnedActor(state, byId);
    if (state.playerId != null && !playerRooted) return false;
    const hops = chain ? chain.hops : 0;
    if (hops >= ASSIST_CHAIN_MAX_HOPS) return false;
    const effectiveChain = chain || (state.playerId != null ? Object.freeze({
      rootActorId: state.playerId,
      rootVerb: reason === 'well_grind' ? 'power_field' : 'player_charge',
      startedAt: simNow(state),
      startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime),
      hops: 0,
    }) : null);
    const existing = this._primed.get(entity);
    if (!existing && this._primedBodies.size >= CHAIN_REACTION.maxPrimedBodies) return false;
    // Tick-quantized so a prime never straddles a frame and two replays of a seed agree exactly.
    const windowS = Math.max(1, Math.round(CHAIN_REACTION.primeWindowS * 60)) / 60;
    const until = simNow(state) + windowS;
    if (existing) {
      if (until > existing.until) existing.until = until;
      return false; // already cooked; extending is not a second consequence
    }
    this._primed.set(entity, {
      until,
      byId: state.playerId != null && playerRooted ? state.playerId : byId,
      reason,
      link: Math.max(1, Math.trunc(link) || 1),
      primedTick: state.tick | 0,
      assistChain: effectiveChain,
    });
    this._primedBodies.add(entity);
    this.bus.emit('chain:primed', {
      schemaVersion: 1,
      victimId: entity.id,
      byId: state.playerId != null && playerRooted ? state.playerId : byId,
      reason,
      deltaV,
      durationS,
      until,
      windowS,
      link: Math.max(1, Math.trunc(link) || 1),
      tick: state.tick | 0,
    });
    // NO PRESENTATION CUE HERE, deliberately. PQ-137's non-goals: "No VFX/audio (that is PQ-139)".
    // `chain:primed` above is the receipt the impact layer consumes when it gets its own leaf; a
    // cue published from here paints a generic ring, which the impulse-cone grammar forbids
    // (test/vfx-impulse-cone.test.mjs: "declared families stay cone/sheet/ribbon, not rings").
    return true;
  },

  _clearPrime(entity, reason) {
    if (!entity) return;
    this._primed.delete(entity);
    this._primedBodies.delete(entity);
    this.bus.emit('chain:primeEnded', {
      schemaVersion: 1,
      victimId: entity.id,
      reason,
      tick: this.state ? (this.state.tick | 0) : 0,
    });
  },

  /**
   * A primed hull with no plate left cooks off: its own drive and ordnance answer the slam at
   * CHAIN_REACTION.sympatheticYield of a plate, raised to the link depth. Decaying yield is what
   * makes a chain FINITE without a clamp anywhere — three links is a spectacle, thirty is a bug —
   * and CHAIN_REACTION.maxLinks is the hard stop. Nothing here scripts a death: the cook-off is a
   * blast, and whether the hull survives is decided by the damage it and the slam did.
   */
  _sympatheticDetonation(entity, rec, state) {
    const link = Math.max(1, Math.trunc(Number(rec && rec.link) || 1));
    if (link > CHAIN_REACTION.maxLinks) return null;
    // SWARM-TRUTH-1: sympathetic detonation only propagates from a player-rooted chain within hops <= 3.
    const recChain = (rec && rec.assistChain) || readPlayerAssistChain(entity, state, { observeOnly: true });
    const playerRooted = (recChain && isPlayerOwnedActor(state, recChain.rootActorId))
      || isPlayerOwnedActor(state, rec && rec.byId);
    if (state.playerId != null && !playerRooted) return null;
    const baseChain = recChain || (state.playerId != null ? Object.freeze({
      rootActorId: state.playerId,
      rootVerb: 'player_charge',
      startedAt: simNow(state),
      startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime),
      hops: Math.max(0, link - 1),
    }) : null);
    if (baseChain && baseChain.hops >= ASSIST_CHAIN_MAX_HOPS) return null;
    const nextChain = baseChain ? Object.freeze({ ...baseChain, hops: baseChain.hops + 1 }) : null;
    const def = CHAIN_REACTION.cookoffBase;
    const yieldSpec = CHAIN_REACTION.sympatheticYield;
    const decay = Math.pow(yieldSpec.impulse, link);
    const damageDecay = Math.pow(yieldSpec.damage, link);
    const radius = def.radius * yieldSpec.radius;
    const pos = { x: entity.pos.x, z: entity.pos.z };
    const ownerId = playerRooted && state.playerId != null
      ? state.playerId
      : (rec && rec.byId != null ? rec.byId : entity.id);
    const result = this._blastVictims(state, {
      pos,
      ownerId,
      radius,
      impulse: def.impulse * decay,
      damage: def.damage * damageDecay,
      chargeId: null,
      excludeId: entity.id,
      sourceId: entity.id,
      assistChain: nextChain,
      allowPrime: !nextChain || nextChain.hops < ASSIST_CHAIN_MAX_HOPS,
      trigger: 'sympathetic',
      link: link + 1,
    });
    this.bus.emit('chain:detonated', {
      schemaVersion: 1,
      sourceId: entity.id,
      byId: ownerId,
      pos,
      hits: result.hits,
      radius,
      link,
      trigger: 'sympathetic',
      tick: state.tick | 0,
    });
    // The same presentation receipt a plate publishes, so a cook-off is never an invisible event.
    this.bus.emit('charge:detonated', {
      pos,
      hits: result.hits,
      radius,
      shoves: result.shoves,
      ownerId,
      trigger: 'sympathetic',
      hostId: entity.id,
    });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: pos, gain: 0.65 });
    return result;
  },

  /**
   * OVH-01c2 conjurer_combo — the Bomb's blast at 60 % strength at one body, credited to the
   * player: the standard plate's impulse and damage × 0.6 through the SAME blast primitive every
   * other detonation here uses (fields.js owns the two-power touch ledger and calls this; the
   * receipt keeps the blast player-owned and visible like any plate).
   */
  comboBlast(state, pos, playerId, opts = {}) {
    if (!state || !pos || playerId == null) return null;
    const def = chargeDef('charge_standard');
    const blastPos = { x: pos.x, z: pos.z };
    const assistChain = isPlayerOwnedActor(state, playerId) ? Object.freeze({
      rootActorId: state.playerId,
      rootVerb: 'power_field',
      startedAt: simNow(state),
      startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime),
      hops: 0,
    }) : null;
    const result = this._blastVictims(state, {
      pos: blastPos,
      ownerId: playerId,
      radius: def.radius,
      impulse: def.impulse * 0.6,
      damage: def.damage * 0.6,
      chargeId: null,
      // PT-FIX-C item 3 — the player's own combination never blasts the player: Pull+Shove at
      // close range used to self-launch and self-damage through the excludeId hole.
      excludeId: playerId,
      sourceId: null,
      assistChain,
      allowPrime: !!assistChain,
      trigger: opts.trigger || 'pilot_combo',
      daisyGen: opts.daisyGen,
      link: 1,
    });
    this.bus.emit('charge:detonated', {
      pos: blastPos,
      hits: result.hits,
      radius: def.radius,
      shoves: result.shoves,
      ownerId: playerId,
      trigger: opts.trigger || 'pilot_combo',
      hostId: null,
    });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: blastPos, gain: 0.5 });
    return result;
  },

  _tickCharges(dt, state) {
    const charges = liveChargeList(state);
    const trapDef = chargeDef('charge_repulsion_trap');
    const now = simNow(state);
    const trapCandidates = this._gatherRepulsionTraps(state, charges, trapDef, now);
    for (const e of charges) {
      if (!e.alive || e.type !== 'charge') continue;
      const d = e.data;
      if (!d) continue;

      if (d.chargeId === 'charge_repulsion_trap') {
        const age = now - d.spawnedAt;
        if (age >= trapDef.lifetimeS) { e.alive = false; continue; }
        if (!d.armed && age >= trapDef.armingDelayS) {
          d.armed = true;
          this.bus.emit('charge:armed', { chargeId: e.id, pos: chargeVector(e.pos) });
        }
        if (d.armed) {
          const request = trapCandidates?.get(e);
          const scratch = this._trapCandidateScratch || (this._trapCandidateScratch = []);
          const candidates = request ? request.out : queryNearbyEntities(state, e.pos, trapDef.triggerRadius, scratch);
          // The published batch was already supplemented and collider-filtered in
          // _gatherRepulsionTraps, before any detonation. Only the cold scratch
          // still receives supplements here, exactly as the legacy fallback did.
          if (!request && candidates === scratch) {
            appendProximityHullSupplements(state, candidates, hullPhysicsPartitionEpoch(), collidesFlipEpoch());
          }
          if (this._repulsionTrapIntruded(e, d.ownerId, trapDef, candidates)
            || this._rowAtTrap(state, e, d.ownerId, trapDef)) {
            this._detonateOne(e, d, d.ownerId, state, 'proximity');
          }
        }
        continue;
      }

      // SIM-BOMB-WORTH-A-KEY: stamp a Bomb riding a haul each tick, and fire the burst fuse
      // six ticks after the haul bursts (set in the haul:burst handler in init).
      if (d.armed && d.ownerId === state.playerId && d.hostId != null) {
        const host = attachedHost(state, d);
        if (host && host._haul) d.haulTick = state.tick;
      }
      if (d.burstAt != null && state.tick >= d.burstAt) {
        this._detonateOne(e, d, d.ownerId, state, 'haul_burst');
        continue;
      }

      if (d.hostId != null) {
        const host = attachedHost(state, d);
        if (!host) {
          // Losing the carrier releases the paid plate; it does not erase the player's
          // follow-up. Its last inherited motion and armed state survive, so the same
          // free-flight/stick path below can catch another body or answer manual detonation.
          d.hostId = null;
          d.localOffset = null;
          d.localRot = null;
        } else {
          worldOffset(host, d.localOffset || { x: 0, z: 0 }, e);
          if (!Number.isFinite(d.localRot)) {
            // Old sticky saves preserve their visible pose on the first tick, then follow the host.
            d.localRot = normalizeAngle((e.rot || 0) - (host.rot || 0));
          }
          e.rot = normalizeAngle((host.rot || 0) + d.localRot);
          d.armed = true;
          continue;
        }
      }

      const ride = this._cableCharges?.get(d);
      const pilot = ride && state.entities.get(d.ownerId);
      const end = ride && chargeCableEnd(state, pilot, ride);
      if (end) {
        // Advance along the material of a moving line. Its local velocity
        // stays with the plate if the pilot lets go mid-swing.
        const dx = end.pos.x - pilot.pos.x, dz = end.pos.z - pilot.pos.z;
        const dy = (end.pos.y || 0) - (pilot.pos.y || 0);
        const rate = chargeDef(d.chargeId).throwSpeed / (Math.hypot(dx, dy, dz) || 1);
        const t = ride.fraction = Math.min(1, ride.fraction + dt * rate);
        e.pos.x = pilot.pos.x + t * dx;
        e.pos.z = pilot.pos.z + t * dz;
        e.pos.y = (pilot.pos.y || 0) + t * dy;
        e.vel.x = pilot.vel.x + t * (end.vel.x - pilot.vel.x) + rate * dx;
        e.vel.z = pilot.vel.z + t * (end.vel.z - pilot.vel.z) + rate * dz;
        e.vel.y = (1 - t) * (pilot.vel.y || 0) + t * (end.vel.y || 0) + rate * dy;
        e.rot = Math.atan2(dz, dx);
      } else {
        e.pos.x += e.vel.x * dt;
        if (e.vel.y) e.pos.y = (e.pos.y || 0) + e.vel.y * dt;
        e.pos.z += e.vel.z * dt;
      }
      this._tryStick(e, d, state);
      if (ride && (!end || ride.fraction >= 1 || d.hostId != null)) this._cableCharges.delete(d);
    }
    // Requests are pooled, but their entity references are needed only during this pass.
    if (trapCandidates) {
      for (const request of this._trapBatchList) request.out.length = 0;
      trapCandidates.clear();
    }
    if (this._trapCandidateScratch) this._trapCandidateScratch.length = 0;
  },

  // Gather once, then test and detonate in charge order against the current live candidates.
  // An earlier blast can kill the only intruder before a later trap checks its fuse.
  // The published path populates EVERY request output before the first resolution, so a
  // detonation's knockback/kill cannot change which hulls a later trap in the same batch
  // gathered. Each request keeps its own reusable out (retained via byCharge until the
  // resolution pass clears the batch) — no shared scratch is overwritten between requests.
  _gatherRepulsionTraps(state, charges, def, now) {
    if (!hasStepSpatialQuery(state)) return null;
    const requests = this._trapRequests || (this._trapRequests = []);
    const batch = this._trapBatchList || (this._trapBatchList = []);
    const byCharge = this._trapRequestByCharge || (this._trapRequestByCharge = new Map());
    batch.length = 0;
    byCharge.clear();
    for (const charge of charges) {
      const data = charge.data;
      if (!charge.alive || charge.type !== 'charge' || data?.chargeId !== 'charge_repulsion_trap') continue;
      const age = now - data.spawnedAt;
      if (age >= def.lifetimeS || (!data.armed && !(age >= def.armingDelayS))) continue;
      const i = batch.length;
      const request = requests[i] || (requests[i] = { x: 0, z: 0, r: 0, out: [] });
      request.x = charge.pos.x;
      request.z = charge.pos.z;
      // FOOTPRINT membership covers the hull's extent, so the gather needs only the trap radius.
      request.r = def.triggerRadius;
      batch.push(request);
      byCharge.set(charge, request);
    }
    // Supplements include unpartitioned and recently spawned hulls anywhere
    // in the world. Give them the same initial footprint as grid candidates.
    // Otherwise the first blast can knock a distant supplement into a later
    // trap that had no candidate in range when its batch was gathered.
    for (const request of batch) {
      queryStepCandidates(state, request, request.r, request.out,
        STEP_MASK.CRAFT | STEP_MASK.FOOTPRINT);
      const gridCount = request.out.length;
      appendProximityHullSupplements(state, request.out, hullPhysicsPartitionEpoch(), collidesFlipEpoch());
      let write = 0;
      for (let i = 0; i < request.out.length; i++) {
        const candidate = request.out[i];
        if (!candidate?.alive || !candidate.collides || !candidate.pos) continue;
        if (i >= gridCount && Math.hypot(candidate.pos.x - request.x, candidate.pos.z - request.z)
          > request.r + (candidate.radius || 0)) continue;
        request.out[write++] = candidate;
      }
      request.out.length = write;
    }
    return byCharge;
  },

  /** A light enemy inside the pilot's side's trap. Rows are the other side. */
  _rowAtTrap(state, charge, ownerId, def) {
    if (!this.helpers?.pack?.any()) return false;
    if (ownerId !== state.playerId && charge.team !== state.entities.get(state.playerId)?.team) return false;
    return !!this.helpers.pack.rowIn(charge.pos, def.triggerRadius);
  },

  _repulsionTrapIntruded(charge, ownerId, def, candidates) {
    for (const target of candidates) {
      if (target && target.alive && target.pos && target.id !== ownerId
        && (target.type === 'ship' || target.type === 'drone') && target.team !== charge.team
        && Math.hypot(target.pos.x - charge.pos.x, target.pos.z - charge.pos.z, (target.pos.y || 0) - (charge.pos.y || 0))
          <= def.triggerRadius + (target.radius || 0)) {
        return true;
      }
    }
    return false;
  },

  hasStickyCharge(host) {
    for (const e of liveChargeList(this.state)) {
      if (e.alive && e.type === 'charge' && e.data?.hostId === host.id && attachedHost(this.state, e.data) === host) return true;
    }
    return false;
  },

  _tryStick(charge, d, state) {
    const def = chargeDef(d.chargeId);
    const r = def.stickRadius;
    let candidates = stickCandidatesNear(state, charge.pos, r + (charge.radius || 1), this._stickScratch);
    const last = STICKY_HOSTS.get(d);
    let best = null, bestDist = Infinity;
    // SIM-BOMB-WORTH-A-KEY: a dead ship aboard a haul has no body of its own, so the near
    // search never returns it. Test each ship aboard by its own pos and radius first; a hit
    // sticks the Bomb to the core at that point.
    for (const haul of [state.haul, state.haulFlying]) {
      if (best || !haul || haul.coreId == null || !Array.isArray(haul.ships)) continue;
      const core = state.entities.get(haul.coreId);
      if (!core || core.alive === false) continue;
      if (last && core.id === last.id && (core !== last.host || occupantGenerationOf(core) !== last.generation)) continue;
      for (const ship of haul.ships) {
        const body = state.entities.get(ship.id);
        if (!body || body.alive === false || !body.pos) continue;
        if (chargeHostGap(body, charge.pos.x, charge.pos.z, charge.pos.y) <= (charge.radius || 1) + r) {
          best = core; break;
        }
      }
    }
    const rows = lightGrabOf(state);
    if (!best && rows) {
      const touching = rows.near(charge.pos, r + (charge.radius || 1), [], { limit: Infinity });
      if (touching.length) candidates = candidates.concat(touching);
    }
    if (!best) for (const host of candidates) {
      if (!host.alive || host.id === charge.id) continue;
      if (last && host.id === last.id && (host !== last.host || occupantGenerationOf(host) !== last.generation)) continue;
      if (!chargeHostEligible(state, host, d.ownerId, state.simTime - (d.spawnedAt || 0))) continue;
      const gap = chargeHostGap(host, charge.pos.x, charge.pos.z, charge.pos.y);
      if (gap > (charge.radius || 1) + r) continue;
      if (gap < bestDist) { bestDist = gap; best = host; }
    }
    if (best?.lightRow) best = rows.take(best.id);
    // A Bomb that found a ship aboard through the near search rides the core, same as one
    // that found it through the aboard test above.
    if (best && best._haul === 'aboard') {
      for (const haul of [state.haul, state.haulFlying]) {
        if (haul && haul.coreId != null && Array.isArray(haul.ships)
          && haul.ships.some(ship => ship.id === best.id)) {
          const core = state.entities.get(haul.coreId);
          if (core && core.alive !== false) best = core;
          break;
        }
      }
    }
    if (!best) return;

    d.hostId = best.id;
    bindHost(d, best);
    d.localOffset = toLocalOffset(best, charge.pos);
    d.localRot = normalizeAngle((charge.rot || 0) - (best.rot || 0));
    d.armed = true;
    worldOffset(best, d.localOffset, charge);
    this.bus.emit('charge:stuck', { chargeId: charge.id, hostId: best.id, pos: chargeVector(charge.pos) });
  },

  _handleThrow(player, rt, state) {
    const actions = state.input && state.input.actions;
    if (!actions?.chargeThrow) return;
    actions.chargeThrow = false;

    // The arming gap between throws was a silent no-op; say why instead of eating the press.
    if (rt.throwCdT > 0) {
      powerOutcome(this.bus, state, 'bomb', 'cooldown', { readyAt: simNow(state) + rt.throwCdT });
      return;
    }
    if (player.flags && player.flags.docked) return;
    if (state.ui && state.ui.screenStack && state.ui.screenStack.length > 0) return;

    // The shortage answer needs nothing spatial — check stock before planning the throw so a
    // bare press can never die on the hull's motion shape.
    const have = Number(state.player && state.player.cargo && state.player.cargo.items
      && state.player.cargo.items[CHARGE_COMMODITY]) || 0;
    const alreadyPaid = rt.debitedThrowTick === state.tick;
    const nextStock = ordnanceChargeDebit(have, { accepted: true, alreadyPaid });
    if (alreadyPaid || nextStock === have) {
      if (!alreadyPaid) powerOutcome(this.bus, state, 'bomb', 'empty');
      return;
    }
    const consumed = removeCargo(state, CHARGE_COMMODITY, 1);
    if (consumed <= 0) {
      powerOutcome(this.bus, state, 'bomb', 'empty');
      return;
    }
    rt.debitedThrowTick = state.tick;

    // A fitted Repulsion Trap adds a verb: a plain throw is still the aimed sticky plate, and
    // throwing while braking lays the trap on the wake. Capacity, debit and arming are shared.
    const plan = chargeThrowPlan(state, player);
    const { trap, chargeId, def, aftDrop, dir, cf, sf, spawnDistance, throwSpeed } = plan;

    const active = activeCharges(state, player.id);
    const capacity = resolveImpulseChargeCapacity(state);
    while (active.length >= capacity) {
      const oldest = active.shift();
      if (oldest) oldest.alive = false;
    }

    const charge = this.helpers.spawnEntity({
      type: 'charge',
      pos: plan.pos,
      vel: plan.vel,
      rot: dir,
      radius: 1.2,
      mass: 0.5,
      collides: false,
      // _tickCharges alone integrates the plate and seats it on contact.
      // collides:false by itself still admits a solid body to the solver.
      physicsBody: false,
      team: player.team,
      ownerId: player.id,
      data: {
        kind: 'impulse_charge',
        chargeId,
        ownerId: player.id,
        hostId: null,
        localOffset: null,
        localRot: null,
        armed: !trap && aftDrop,
        // A01-05 Wide Bore: the thrower's blast reach, stamped at the throw (player only).
        // OVH-01c2: the pilot record's own reach (conjurer_wide_bore ×1.4) and depth
        // (conjurer_deep_cast — the detonation reads the stamp below) ride the same stamps.
        radiusScale: swarmFieldRadiusScale(state) * pilotPowerReachScale(state),
        strengthScale: pilotPowerDepthScale(state, 'bomb'),
        aftDrop,
        propulsionImpulseMult: !trap && aftDrop ? BOMB_PROPULSION_DIALS.selfImpulseMult : 1,
        spawnedAt: state.simTime,
        spawnPos: chargeVector(plan.pos),
      },
    });

    if (!charge) {
      addCargo(state, CHARGE_COMMODITY, consumed);
      rt.debitedThrowTick = -1;
      powerOutcome(this.bus, state, 'bomb', 'full');
      return;
    }

    if (plan.cable) this._cableCharges.set(charge.data, plan.cable);
    rt.throwCdT = def.armTimeS * swarmFieldCooldownScale(state) * pilotPowerCooldownScale(state, 'charge');
    powerOutcome(this.bus, state, 'bomb', 'thrown', { target: charge, readyAt: simNow(state) + rt.throwCdT });
    this.bus.emit('charge:thrown', { chargeId: charge.id, ownerId: player.id, pos: chargeVector(charge.pos) });
    // AE-124: the lure is registered at the throw point — where the charge leaves the hull.
    if (heatLureFitted(state)) {
      this.bus.emit('alienEcology:lureDropped', {
        x: charge.pos.x, z: charge.pos.z,
        sectorId: state.world && state.world.currentSectorId,
        chargeId: charge.id,
        burnS: 60,
      });
    }
    if (aftDrop) {
      const root = state.massline2 || (state.massline2 = {});
      root.bombPropulsion = { lastDropTick: state.tick, chargeId: charge.id, standoff: spawnDistance };
      this.bus.emit('charge:aftDropped', {
        chargeId: charge.id, ownerId: player.id, pos: chargeVector(charge.pos),
        standoff: spawnDistance,
      });
      this.bus.emit('audio:cue', { id: 'massline.bombDrop', position: chargeVector(charge.pos) });
    }
    // OVH-01c2 conjurer_echo — the plain aimed throw fires twice: the second charge leaves 0.5 s
    // of sim time later along the same aim at half strength (drained in update; the trap and the
    // aft-drop are alternate verbs of the same key and stay single-shot).
    if (!trap && !aftDrop && pilotHas(state, 'conjurer_echo')) {
      const queue = this._pilotEcho || (this._pilotEcho = []);
      if (queue.length >= 4) queue.shift();
      queue.push({ at: simNow(state), cf, sf, rise: plan.rise, dir, spawnDistance, throwSpeed });
    }
  },

  /**
   * conjurer_echo — the Bomb key's second fire: one charge along the remembered aim, at half
   * strength, with no second cargo debit.
   */
  _drainPilotEcho(state, player, rt) {
    const queue = this._pilotEcho;
    if (!queue || queue.length === 0) return;
    const now = simNow(state);
    for (let i = queue.length - 1; i >= 0; i--) {
      const rec = queue[i];
      if (rec.at + PILOT_ECHO_DELAY_S > now) continue;
      queue.splice(i, 1);
      if (!player || player.alive === false || (player.flags && player.flags.docked)) continue;
      if (state.ui && state.ui.screenStack && state.ui.screenStack.length > 0) continue;
      // PT-FIX-C item 5 — the echo is the power firing again, not the pilot paying again: no
      // second cargo charge (a player holding ONE charge still gets their echo, matching the
      // free Pull/Shove echoes). The live-charge capacity cap still bounds the field.
      const active = activeCharges(state, player.id);
      const capacity = resolveImpulseChargeCapacity(state);
      while (active.length >= capacity) {
        const oldest = active.shift();
        if (oldest) oldest.alive = false;
      }
      const { pos, vel } = chargeLaunchPose(player, rec);
      const charge = this.helpers.spawnEntity({
        type: 'charge',
        pos, vel,
        rot: rec.dir,
        radius: 1.2,
        mass: 0.5,
        collides: false,
        physicsBody: false,
        team: player.team,
        ownerId: player.id,
        data: {
          kind: 'impulse_charge',
          chargeId: 'charge_standard',
          ownerId: player.id,
          hostId: null,
          localOffset: null,
          localRot: null,
          armed: false,
          radiusScale: swarmFieldRadiusScale(state) * pilotPowerReachScale(state),
          strengthScale: PILOT_ECHO_STRENGTH,
          aftDrop: false,
          propulsionImpulseMult: 1,
          spawnedAt: state.simTime,
          spawnPos: chargeVector(pos),
          pilotEcho: true,
        },
      });
      if (!charge) continue;
      this.bus.emit('charge:thrown', {
        chargeId: charge.id, ownerId: player.id, pos: chargeVector(charge.pos), echo: true,
      });
    }
  },

  _detectCombo: chargeCombo,

  _handleDetonate(player, state, charges = bombCommand(state)?.charges, batch = { contacts: [] }) {
    const actions = state.input && state.input.actions;
    if (!actions?.chargeDetonate) return;
    actions.chargeDetonate = false;

    let detonated = 0;
    for (const charge of charges) {
      if (!charge.alive || charge.type !== 'charge') continue;
      const d = charge.data;
      if (!d?.armed || d.ownerId !== player.id || state.entities.get(charge.id) !== charge) continue;
      batch.pos ??= { ...charge.pos };
      this._detonateOne(charge, d, player.id, state, 'manual', batch.contacts);
      detonated += 1;
    }

    // Rung 16 — tailPop: cut + detonate on the same tick while tethered is the escape move. We
    // only READ actions.tetherCut (tetherGameplay runs after us in UPDATE_ORDER and performs the
    // actual cut from the same press); the burst is a backward player impulse along the line,
    // away from the anchor, through the physics authority like every other impulse here.
    if (detonated > 0 && actions.tetherCut) {
      const tether = state.player && state.player.tether;
      if (tether && tether.active && tether.targetId != null) {
        const anchor = state.entities.get(tether.targetId);
        let dirX, dirZ;
        if (anchor && anchor.pos) {
          const dx = player.pos.x - anchor.pos.x, dz = player.pos.z - anchor.pos.z;
          const len = Math.hypot(dx, dz);
          if (len > 1e-4) { dirX = dx / len; dirZ = dz / len; }
        }
        if (dirX == null) { // anchor gone this tick: burst straight astern instead
          dirX = -Math.cos(player.rot || 0);
          dirZ = -Math.sin(player.rot || 0);
        }
        const magnitude = MASSLINE_COMBOS.tailPop.impulse;
        this._applyBlastImpulse(player, dirX * magnitude, dirZ * magnitude, state, state.playerId, undefined, true);
        this.bus.emit('charge:combo', {
          combo: 'tailPop',
          ownerId: player.id,
          targetId: tether.targetId,
          impulse: magnitude,
        });
      }
    }
  },

  _detonateOne(charge, d, ownerId, state, trigger = 'manual', contacts = null) {
    const def = chargeDef(d.chargeId);
    // Presentation reads the carrying body's pre-blast footprint and momentum.
    const host = attachedHost(state, d);
    const pos = chargeVector(charge.pos);
    const hostRadius = Math.max(0, Number(host?.radius) || 0);
    const hostVelocity = chargeVector(host?.vel);
    if (pos.y || hostVelocity.y || charge.vel?.y || host?._chaseFlight || state.entities?.get(state.playerId)?._chaseFlight) {
      pos.y ??= 0;
      hostVelocity.y ??= 0;
    }

    // Rung 16 — massline combo for THIS charge. slingBomb amplifies the whole blast; anchorKick
    // channels the anchor's share of it along the tether line instead of the radial direction.
    // A burst fuse can beat the dead-host release by one tick. Only a
    // verified host can channel the blast. A free plate can still sling.
    const combo = this._detectCombo(host ? d : { hostId: null }, ownerId, state);
    const blastRadius = def.radius * (Number(d.radiusScale) > 0 ? Number(d.radiusScale) : 1);
    const assistChain = isPlayerOwnedActor(state, ownerId) ? Object.freeze({
      rootActorId: state.playerId,
      rootVerb: 'player_charge',
      startedAt: simNow(state),
      startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime),
      hops: 0,
    }) : null;
    const result = this._blastVictims(state, {
      pos,
      ownerId,
      radius: blastRadius, contacts, spatial: true,
      fullRadius: (def.fullDamageRadius || 0) * (Number(d.radiusScale) > 0 ? Number(d.radiusScale) : 1),
      impulse: def.impulse,
      damage: def.damage,
      // OVH-01c2 conjurer_deep_cast / conjurer_echo — the throw stamped the pilot's depth (a held
      // Bomb key) or the echo's half strength; it folds into the SAME mults the massline combo
      // uses, so one blast budget stays the single writer.
      impulseMult: (combo && combo.combo === 'slingBomb' ? combo.def.impulseMult : 1)
        * (Number(d.strengthScale) > 0 ? Number(d.strengthScale) : 1),
      damageMult: (combo && combo.combo === 'slingBomb' ? combo.def.damageMult : 1)
        * (Number(d.strengthScale) > 0 ? Number(d.strengthScale) : 1),
      chargeId: d.chargeId,
      excludeId: charge.id,
      originId: charge.id,
      // The plate's host hull is the body that "carried" the bomb: it is the attacker the one
      // hitstun law weighs against each victim's mass, and it is never primed by its own plate.
      sourceId: host?.id ?? null,
      carryHost: host && d.armed && ownerId === state.playerId && d.ownerId === ownerId
        && host.id !== ownerId ? STICKY_HOSTS.get(d) : null,
      assistChain,
      allowPrime: !!assistChain,
      aftDrop: !!d.aftDrop,
      propulsionImpulseMult: d.propulsionImpulseMult,
      combo,
      trigger,
      link: 1,
    });

    charge.alive = false;
    if (combo) {
      this.bus.emit('charge:combo', {
        combo: combo.combo,
        chargeId: charge.id,
        ownerId,
        anchorId: combo.anchorId,
        pos,
      });
    }
    this.bus.emit('charge:detonated', {
      id: charge.id,
      pos,
      hostRadius,
      hostVelocity,
      hits: result.hits,
      radius: blastRadius,
      shoves: result.shoves,
      ownerId,
      trigger,
      hostId: host?.id ?? null,
    });
    this.bus.emit('audio:cue', { id: 'sfx_explosion_small', position: pos, gain: 0.65 });
  },

  /** Something else in the world went up (a red barrel): the same blast, in the name of whoever set it off. */
  blastAt(state, { pos, ownerId = null, originId = null, weaponId, radius, fullRadius, impulse, damage, ownDamageCap, pilotDamageCap }) {
    const assistChain = isPlayerOwnedActor(state, ownerId) ? Object.freeze({
      rootActorId: state.playerId, rootVerb: 'player_charge', startedAt: simNow(state), startedTick: state.tick | 0,
      hasSimTime: Number.isFinite(state.simTime), hops: 0 }) : null;
    return this._blastVictims(state, { pos, ownerId, originId, excludeId: originId, chargeId: weaponId, radius, fullRadius,
      impulse, damage, ownDamageCap, pilotDamageCap, assistChain, allowPrime: !!assistChain, trigger: 'environment' });
  },

  /**
   * ONE blast body. A thrown plate, a slam-triggered plate and a hull cooking off all shove and
   * hurt through this single loop, so a chain link is the same physics as the verb that started
   * it — never a second blast implementation with its own falloff.
   *
   * PQ-137.09 adds two things the plate always should have had:
   *   • the fling is published to the ONE hitstun law (`publishHitstunImpulse`), so a mine that
   *     throws a hull takes its helm exactly as a gun, a rope throw or a rock does (B11). It was
   *     the only impulse source in the game that never published one.
   *   • whatever the blast knocks past that law's stun threshold is PRIMED — judged by
   *     `resolveHitstunLaw`, the same pure function tumbleStates evaluates, so "past the stun
   *     threshold" cannot drift into meaning something else here.
   */
  _blastVictims(state, opts) {
    const pos = opts.pos;
    const ownerId = opts.ownerId;
    const radius = Math.max(0, Number(opts.radius) || 0);
    const impulse = Math.max(0, Number(opts.impulse) || 0);
    const damage = Math.max(0, Number(opts.damage) || 0);
    const impulseMult = Number.isFinite(opts.impulseMult) ? opts.impulseMult : 1;
    const damageMult = Number.isFinite(opts.damageMult) ? opts.damageMult : 1;
    const combo = opts.combo || null;
    const link = Math.max(1, Math.trunc(Number(opts.link) || 1));
    const player = state.entities.get(state.playerId);
    const sourceEntity = opts.sourceId != null && state.entities && state.entities.get
      ? state.entities.get(opts.sourceId)
      : null;
    const attackerMass = massOf(sourceEntity, massOf(player, 1));
    const hits = [];
    const shoves = [];

    // Aft plates are outside the owner's hull. Spatial hashes index centers, so enlarge this one
    // query by the owner radius and use surface distance for the owner below. Other blast victims
    // retain the established center-distance falloff and therefore cannot gain accidental range.
    const blastQueryRadius = radius + (opts.aftDrop && player ? (player.radius || 0) : 0);
    const applyBody = ent => {
      if (!ent.alive) return;
      if (opts.excludeId != null && ent.id === opts.excludeId) return;
      if (opts.excludeTeam != null && ent.team != null && ent.team === opts.excludeTeam
        && (ent.type === 'ship' || ent.type === 'drone')) return;
      const load = chargeLoad(ent, pos, player, { radius, impulse, impulseMult, combo, spatial: opts.spatial === true,
        ownerId, aftDrop: opts.aftDrop, propulsionImpulseMult: opts.propulsionImpulseMult });
      if (!load) return;
      const { dirX, dirZ, falloff, propulsionOwner } = load;
      let { magnitude } = load;
      // A drift bomb is not a rigid body and is not ropeable. The bomb owner applies the
      // shove on its own kinematic velocity. A rejected bomb spends no extra charge.
      if (ent.type === 'bomb') {
        const redirected = redirectLiveBomb(
          ent,
          { x: dirX * magnitude, z: dirZ * magnitude },
          ownerId,
          state.tick,
        );
        if (redirected.ok) {
          hits.push(ent.id);
          considerImpulseShove(shoves, ent.id, dirX, dirZ, magnitude);
        }
        return;
      }
      // Rung 15: the blast is an impulse REQUEST to the physics authority, applied at the
      // blast-facing surface point (center minus the radial, times the hull radius). Magnitude
      // impulse × falloff is the old per-entity Δv × mass — same physics, different owner of
      // the mutation. A rejected request (no rigid body / no port) is skipped, never forced
      // with a direct vel write.
      // Preserve earned anchor/swing amplification on scenery too. A fixed
      // reference impulse erased the combo before the body ever felt it.
      const environmentImpulse = impulse > 0 ? 1280 * magnitude / impulse : 0;
      // 1f864d1ea budgets hostile shoves so a swarm cannot take the helm. An owned
      // charge that shoves its owner is the same deliberate launch as an aft-drop
      // (Kickstart / Leave With It); it stays outside that budget.
      const selfLaunch = ent.id === ownerId && ent.id === state.playerId;
      // The plate's contact is the skin facing the blast, not a fabricated +z lever. On the
      // radial the point's own cross is zero, so signedHitSide reads the hull heading.
      const surfaceR = Math.max(0, Number(ent.radius) || 0);
      const hitPos = Object.freeze({ x: ent.pos.x - dirX * surfaceR, z: ent.pos.z - dirZ * surfaceR });
      const delivery = this._applyBlastImpulse(ent, dirX * magnitude, dirZ * magnitude, state, ownerId, opts.chargeId, propulsionOwner || selfLaunch, environmentImpulse, hitPos);
      if (delivery.accepted) {
        opts.contacts?.push(powerContact(ent, dirX * delivery.deltaV, dirZ * delivery.deltaV));
        magnitude = Math.hypot(delivery.impulse.x, delivery.impulse.z);
        hits.push(ent.id);
        considerImpulseShove(shoves, ent.id, dirX, dirZ, magnitude);
        if (opts.assistChain && ent.id !== state.playerId) {
          stampAssistChain(ent, opts.assistChain);
        }
        const craft = this._publishBlastHitstun(state, ent, {
          dirX, dirZ, magnitude, ownerId, attackerMass, chargeId: opts.chargeId,
          sourceId: opts.sourceId, trigger: opts.trigger, link, hitPos,
          assistChain: opts.assistChain || null,
          allowPrime: opts.allowPrime !== false,
        });
        // One stamp rides the accepted shove of the actual host. Splash,
        // sympathetic blasts and a fixed rock's spring recoil never qualify.
        const bound = opts.carryHost;
        if (bound && ent === bound.host && occupantGenerationOf(ent) === bound.generation
          && delivery.deltaV >= PLOUGH_MIN_SPEED && isDynamicPhysicsBodyEntity(ent)
          && ent.alive && state.entities.get(bound.id) === ent) {
          stampThrownCarry(state, ent);
          // Craft already recorded this impulse in the hitstun publisher.
          if (!craft) recordImpulseProvenance(ent, {
            actorId: ownerId, weaponId: opts.chargeId, tag: 'impulse_charge_blast',
            appliedTick: state.tick | 0, magnitude, assistChain: opts.assistChain,
          });
        }
      }

      if ((BLAST_DAMAGE_TYPES.has(ent.type) || isRedBarrel(ent)) && damage > 0) {
        if (!delivery.accepted && opts.assistChain && ent.id !== state.playerId) {
          stampAssistChain(ent, opts.assistChain);
        }
        const damageFalloff = opts.fullRadius > 0 && radius > opts.fullRadius
          ? Math.min(1, falloff * radius / (radius - opts.fullRadius)) : falloff;
        let packetDamage = damage * damageFalloff * damageMult;
        // SIM-BOMB-WORTH-A-KEY: your own Bomb can hurt you by at most 10. The push is not reduced.
        // A long tow protects the pilot even when an enemy landed the
        // finishing shot. Neither the blast owner nor the shove changes.
        if (ent.id === state.playerId && Number.isFinite(opts.pilotDamageCap)) {
          packetDamage = Math.min(packetDamage, Math.max(0, opts.pilotDamageCap));
        } else if (ent.id === state.playerId && ownerId === state.playerId) {
          packetDamage = Math.min(opts.ownDamageCap ?? (opts.chargeId === 'charge_standard' ? 10 : Infinity), packetDamage);
        }
        const packet = scalarHitToDamagePacket({
          damage: packetDamage,
          damageType: 'explosive',
          pos,
          source: { kind: 'impulse_charge', chargeId: opts.chargeId },
        });
        packet.flags = { ignoreFriendlyFire: opts.ignoreFriendlyFire !== false, allowAnyTarget: true };
        this._routeDamage({
          attackerId: ownerId,
          targetId: ent.id,
          packet,
          // The charge id rides the origin too: the combat:damage receipt carries the origin
          // alone, and a Detonator Dart blast must stay named in the hit history.
          origin: { kind: 'impulse_charge', id: opts.originId != null ? opts.originId : opts.sourceId, chargeId: opts.chargeId,
            ...(opts.chargeId === 'detonator_dart' && opts.assistChain ? { rootVerb: opts.assistChain.rootVerb } : null),
            ...(opts.daisyGen ? { daisyGen: opts.daisyGen } : null) },
        });
      }
    };
    schedulePhysicalBlast(state, { center: pos, radius: blastQueryRadius, helpers: this.helpers, excludeId: opts.excludeId,
      daisyGen: ownerId === state.playerId ? (opts.chargeId === 'charge_standard' ? 1 : opts.daisyGen) : 0,
      payload: { kind: 'impulse_charge', sourceId: ownerId, weaponId: opts.chargeId, baseImpulse: impulse * impulseMult, referenceVelocity: 80, damage: damage * damageMult, damageType: 'explosive' },
      // An unrooted dart spares its own side's hulls; the light enemies are that side.
      sparesRows: opts.excludeTeam != null, fullRadius: opts.fullRadius, onBody: applyBody });

    return { hits, shoves: freezeImpulseShoves(shoves) };
  },

  /**
   * The blast's fling, handed to the one hitstun law — and the prime decision, which IS that law's
   * verdict. `resolveHitstunLaw(...).durationS > 0` is exactly the test tumbleStates applies
   * before it takes a helm, so "primes what it knocks past the stun threshold" is not a number
   * this file owns.
   */
  _publishBlastHitstun(state, victim, input) {
    if (!victim || victim.alive === false) return false;
    if (victim.type !== 'ship' && victim.type !== 'drone') return false;
    // The player is never stunned and never cooked; publishing for them would be noise (B13).
    if (victim.id === state.playerId) return false;
    const victimMass = massOf(victim, 1);
    const deltaV = input.magnitude / victimMass;
    if (!(deltaV > 0)) return false;
    const attackerMass = Math.max(0.1, Number(input.attackerMass) || 1);
    const hitSide = signedHitSide(victim, { x: input.dirX, z: input.dirZ }, {
      pos: input.hitPos || { x: Number(victim.pos && victim.pos.x) || 0, z: Number(victim.pos && victim.pos.z) || 0 },
    }, victim.id);
    const provenance = Object.freeze({
      schemaVersion: 1,
      kind: 'impulse_charge',
      source: input.trigger || 'manual',
      tag: 'impulse_charge_blast',
      chargeId: input.chargeId == null ? null : String(input.chargeId),
    });
    // Attribute the shove on the victim so a hull thrown by a blast into another hull reads as a
    // combat contact, not as "environment" — the same rule weapons.js applies to a gun shove.
    recordImpulseProvenance(victim, {
      actorId: input.ownerId == null ? null : input.ownerId,
      weaponId: input.chargeId == null ? null : input.chargeId,
      tag: 'impulse_charge_blast',
      appliedTick: state.tick | 0,
      magnitude: input.magnitude,
      ...(input.assistChain ? { assistChain: input.assistChain } : {}),
    });
    publishHitstunImpulse(this.bus, {
      source: 'impulse_charge',
      victimId: victim.id,
      attackerId: input.ownerId == null ? null : input.ownerId,
      attackerMass,
      victimMass,
      deltaV,
      dirX: input.dirX,
      dirZ: input.dirZ,
      hitSide,
      provenance,
      tick: state.tick,
    });
    const law = resolveHitstunLaw({
      deltaV,
      victimCruise: resolveGovernedCombatSpeed(victim, state, 0),
      attackerMass,
      victimMass,
    });
    // The hull that CARRIED the plate still eats its own blast (that is the anchorKick), but it is
    // never primed by it — a bomb does not cook the ship it was already stuck to. Past the link
    // ceiling nothing is primed either: a prime that can never answer is a receipt for an event
    // that will not happen.
    // SWARM-TRUTH-1: only player-rooted chains prime hulls.
    const primeAllowed = input.allowPrime !== false
      && (input.assistChain != null || isPlayerOwnedActor(state, input.ownerId));
    if (primeAllowed && law.durationS > 0 && victim.id !== input.sourceId && input.link <= CHAIN_REACTION.maxLinks) {
      this._prime(victim, state, {
        byId: input.ownerId != null ? input.ownerId : input.sourceId,
        reason: 'blast',
        deltaV,
        durationS: law.durationS,
        link: input.link,
        assistChain: input.assistChain || null,
      });
    }
    return true;
  },

  // Physics-authority impulse (rung 15). Same port + call shape as combat/actions.js:185 and
  // combat/damage.js:201: helpers.combatPhysics.applyImpulse({entityId, impulse, point, reason,
  // tick}). The shared delivery reports the actual accepted momentum and delta-v.
  _applyBlastImpulse(ent, impulseX, impulseZ, state, ownerId, chargeId, deliberate = false, referenceImpulse = undefined, hitPos = null) {
    const evidence = { tick: state.tick, reason: 'impulse_charge', motionIntent: deliberate ? 'player_maneuver' : undefined,
      point: hitPos || null,
      provenance: { actorId: ownerId, weaponId: chargeId ?? 'impulse_charge', tag: 'impulse_charge_blast' } };
    return deliverPhysicalImpulseDetailed(state, ent, { x: impulseX, z: impulseZ }, evidence,
      { port: this.helpers?.combatPhysics, referenceImpulse });
  },

  _routeDamage(request) {
    const helpers = this.helpers;
    if (helpers && typeof helpers.routeCombatDamage === 'function') {
      return helpers.routeCombatDamage(request);
    }
    const combatSys = this.registry && this.registry.get && this.registry.get('combat');
    if (combatSys && typeof combatSys.ensureKernel === 'function') {
      return combatSys.ensureKernel().routeDamage(request);
    }
    this.bus.emit('combat:routeDamage', request);
    return null;
  },
};
